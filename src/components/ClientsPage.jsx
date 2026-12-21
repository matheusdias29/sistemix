import React, { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { getClientsByPage, searchClientsByPage, getTotalClientsCount, getTotalActiveClientsCount, removeClient, getAllClients, getActiveClients, getClientsPageCursor, bulkSyncAllClientsToOwnerStores, listOtherStoresOfOwner, syncClientToTargetStore, isClientSyncEnabled } from '../services/clients'
import { getStoreById, updateStore } from '../services/stores'
import { getClientOrderHistory } from '../services/orders'
import NewClientModal from './NewClientModal'
import ClientsFilterModal from './ClientsFilterModal'
import SaveSpinner from './SaveSpinner'

// ===========================================================================
// CONFIGURAÇÃO CENTRAL DE CACHE PERSISTENTE
// ===========================================================================
// --- CONFIG CENTRAL DO SMART CACHE PERSISTENTE ---
// Para VOLTAR ao comportamento original (cache só em memória, sem disco):
// 1. Mude a linha abaixo para: false
// 2. Salve o arquivo. Fim! Nenhuma outra alteração é necessária.
const PERSISTENT_CACHE_ENABLED = false

// Versão de schema do cache: altere este número para 3, 4, etc. SEMPRE que mudar
// a estrutura de dados dos clientes (ex: novo campo, mudança no tipo). Todo cache
// com VERSÃO DIFERENTE é APAGADO imediatamente, sem validação.
// Atual p/ 2: corrige bug "82/22k clientes" (orderBy __name__, requer totalCount salvo)
// Atual p/ 3: Estratégia "só ativos no cache inicial". Novo campo includesInactive.
const CACHE_SCHEMA_VERSION = 3

// Tempo que o cache salvo no disco é considerado "fresco" antes de recarregar
const CACHE_TTL_MS = 60 * 60 * 1000 // 1 hora

// Tamanho máximo para usar localStorage; acima disso, tenta IndexedDB
const LOCALSTORAGE_MAX_BYTES = 4 * 1024 * 1024 // 4 MB

// Prefixo único da chave por (USUÁRIO + loja) — evita cache compartilhado entre contas
// Importante: usuário A NÃO PODE ver o cache do usuário B, mesmo na mesma loja (permissões diferentes, segurança).

// ==================================================================
// INSTRUMENTAÇÃO (dev) do disparo automático de ~30s
// Buffer em nível de MÓDULO (sobrevive a desmontagens) para medir a
// cadência de (re)montagem da página Clientes. Se a página está sendo
// re-montada por um componente pai a cada ~30s, os timestamps abaixo
// revelam o intervalo exato. Tag [Clientes][debug] — remover após diagnóstico.
// ==================================================================
const __mountLog = [] // { at, seq, formOpenAtTeardown }
let __mountSeq = 0
const cacheKey = (storeId, userId) => `sistemix:clients:u${String(userId || 'anon')}:s${String(storeId || 'default')}`

// Helper GLOBAL para limpar TODO o cache de clientes de um usuário (usado no logout / troca de conta)
// Basta importar { clearAllClientsCacheForUser } de './ClientsPage.jsx' onde tiver o botão Sair
const CLIENT_CACHE_KEY_REGEX = /^sistemix:clients:u([^:]+):s(.+)$/
export const clearAllClientsCacheForUser = async (userId) => {
  const uid = String(userId || 'anon')
  // 1. Limpa localStorage
  try {
    const keysToRemove = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (!k) continue
      if (k.startsWith(`sistemix:clients:u${uid}:`)) keysToRemove.push(k)
      // Chaves antigas (sem userId) — limpeza migração: remove tudo
      if (k.startsWith('sistemix:clients:') && !k.includes(':u')) keysToRemove.push(k)
    }
    keysToRemove.forEach(k => localStorage.removeItem(k))
  } catch {}
  // 2. Limpa IndexedDB (pode haver entradas grandes lá)
  try {
    if (typeof indexedDB !== 'undefined') {
      const req = indexedDB.open('sistemix_cache', 1)
      req.onupgradeneeded = () => { try { req.result.createObjectStore('kv') } catch {} }
      req.onsuccess = () => {
        const db = req.result
        try {
          const tx = db.transaction('kv', 'readwrite')
          const store = tx.objectStore('kv')
          const cursorReq = store.openCursor()
          cursorReq.onsuccess = () => {
            const cursor = cursorReq.result
            if (!cursor) return
            const k = String(cursor.key || '')
            const matchOld = k.startsWith('sistemix:clients:') && !k.includes(':u')
            const matchUid = k.startsWith(`sistemix:clients:u${uid}:`)
            if (matchOld || matchUid) cursor.delete()
            cursor.continue()
          }
        } catch {}
      }
    }
  } catch {}
  console.log(`[Clientes] Cache de clientes limpo para usuário ${uid} (logout / troca de conta).`)
  return true
}

// Helper: remove 1 única chave de cache (storeId + userId) — usado ao trocar de loja
const clearOneClientsCache = async (storeId, userId) => {
  const k = cacheKey(storeId, userId)
  try { localStorage.removeItem(k) } catch {}
  try {
    if (typeof indexedDB !== 'undefined') {
      const db = await openIDB()
      return new Promise((resolve) => {
        try {
          const tx = db.transaction('kv', 'readwrite')
          const req = tx.objectStore('kv').delete(k)
          tx.oncomplete = () => resolve(true)
          req.onerror = () => resolve(false)
        } catch { resolve(false) }
      })
    }
  } catch { return false }
}

// ---- Wrapper de Storage (localStorage → IndexedDB fallback, auto) ----
// IndexedDB super-simples inline (NÃO PRECISA INSTALAR NENHUMA LIB)
let __idbPromise = null
const openIDB = () => {
  if (__idbPromise) return __idbPromise
  __idbPromise = new Promise((resolve, reject) => {
    try {
      const req = indexedDB.open('sistemix_cache', 1)
      req.onupgradeneeded = () => {
        try { req.result.createObjectStore('kv') } catch {}
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    } catch (e) { reject(e) }
  })
  return __idbPromise
}
const idbGet = async (key) => {
  try {
    const db = await openIDB()
    return new Promise((resolve, reject) => {
      const tx = db.transaction('kv', 'readonly')
      const req = tx.objectStore('kv').get(key)
      req.onsuccess = () => resolve(req.result ?? null)
      req.onerror = () => reject(req.error)
    })
  } catch { return null }
}
const idbSet = async (key, value) => {
  try {
    const db = await openIDB()
    return new Promise((resolve) => {
      const tx = db.transaction('kv', 'readwrite')
      tx.objectStore('kv').put(value, key)
      tx.oncomplete = () => resolve(true)
      tx.onerror = () => resolve(false)
    })
  } catch { return false }
}
const storageSet = async (k, value) => {
  try {
    const json = JSON.stringify(value)
    if (json.length < LOCALSTORAGE_MAX_BYTES / 2) {
      localStorage.setItem(k, json)
      return true
    }
  } catch {}
  return idbSet(k, value)
}
const storageGet = async (k) => {
  try {
    const raw = localStorage.getItem(k)
    if (raw) return JSON.parse(raw)
  } catch {}
  return idbGet(k)
}

export default function ClientsPage({ storeId, addNewSignal, user }){
  const isOwner = !user?.memberId
  const perms = user?.permissions || {}

  if (!isOwner && !perms.clients?.view && !perms.clients?.create && !perms.clients?.edit && !perms.clients?.delete) {
    return (
        <div className="flex flex-col items-center justify-center h-full text-gray-500 dark:text-gray-400">
            <div className="text-6xl mb-4">🚫</div>
            <h2 className="text-xl font-bold mb-2">Acesso Negado</h2>
            <p>Você não tem permissão para visualizar clientes.</p>
        </div>
    )
  }

  const [clients, setClients] = useState([])
  const [query, setQuery] = useState('')
  const [modalOpen, setModalOpen] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [editingClient, setEditingClient] = useState(null)
  
  // Smart Cache
  const [cachedClients, setCachedClients] = useState(null)
  const [isCaching, setIsCaching] = useState(false)
  // Contador que força a re-aplicação visual da lista quando ela foi adiada
  // porque o formulário de cadastro/edição estava aberto (update silencioso).
  const [syncTick, setSyncTick] = useState(0)

  // Cache Persistente UI state
  const [cacheLoadedFromDisk, setCacheLoadedFromDisk] = useState(false)
  const [cacheSyncing, setCacheSyncing] = useState(false)
  const [cacheLastUpdate, setCacheLastUpdate] = useState(null) // Date | null
  const [cacheForceMissNonce, setCacheForceMissNonce] = useState(0) // +1 = invalida tudo
  const [cacheIncludesInactive, setCacheIncludesInactive] = useState(false) // true = cache tem inativos (todos baixados); false = SÓ ATIVOS (estratégia padrão, economia)

  // (Sem cache global; carregamento ocorre somente dentro da página)
  
  // Paginação
  const PAGE_SIZE = 50
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(true)
  const cursorRef = useRef(null)  // cursor do servidor (DocumentSnapshot) para paginação por cursor
  const [loading, setLoading] = useState(false)
  const [totalResults, setTotalResults] = useState(0)  // total de resultados filtrados (mostrado no header)
  const [totalClientes, setTotalClientes] = useState(0) // total geral de clientes ativos (caixinha acima, só muda ao add/remover)
  
  // Menu e Ações
  const [openMenuId, setOpenMenuId] = useState(null)
  // Âncora do menu (posição em tela, via Portal) — o menu é renderizado no
  // document.body com position:fixed, escapando de qualquer overflow/scroll.
  const [menuAnchor, setMenuAnchor] = useState(null)
  const [confirmRemoveOpen, setConfirmRemoveOpen] = useState(false)
  const [confirmRemoveClient, setConfirmRemoveClient] = useState(null)
  const [savingAction, setSavingAction] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyClient, setHistoryClient] = useState(null)
  const [historyItems, setHistoryItems] = useState([])

  // Dropdown "Opções" topbar + Modal de sincronia entre lojas
  const [optionsOpen, setOptionsOpen] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [syncOpen, setSyncOpen] = useState(false)
  const [syncState, setSyncState] = useState({ running:false, step:0, total:0, copied:0, updated:0, skipped:0, errors:0, done:false, currentClientName:'', error:'' })

  // Sincronização individual de cliente (menu de 3 pontinhos)
  const [otherStores, setOtherStores] = useState([])
  // Opção desta loja: sincronizar clientes com as outras lojas do dono
  // (syncClientsEnabled; ausência = ligado). Fica em Opções, junto da ação
  // de sincronizar, igual ao padrão de Produtos.
  const [syncClientsEnabled, setSyncClientsEnabled] = useState(true)
  const [savingSyncClients, setSavingSyncClients] = useState(false)
  const [syncClientTarget, setSyncClientTarget] = useState(null)
  const [syncClientStoreId, setSyncClientStoreId] = useState('')
  const [syncingClient, setSyncingClient] = useState(false)
  
  // Filtros
  const [filterOpen, setFilterOpen] = useState(false)
  const [filters, setFilters] = useState({}) // { status: 'active'|'inactive', credit: 'allowed'|'denied', birthday: boolean }

  const initialAddSignal = useRef(addNewSignal)
  const uid = user?.id || user?.uid || user?.memberId || 'anon'
  const prevContextRef = useRef(null) // { storeId, uid } — contexto anterior para invalidar cache

  // ==================================================================
  // GUARDA-CHUVE DO FORMULÁRIO (cadastro/edição de cliente)
  //
  // Enquanto o modal de "Novo Cliente" (modalOpen) ou "Editar Cliente"
  // (editOpen) estiver aberto, QUALQUER atualização de fundo da lista
  // deve ser: SILENCIOSA (sem skeleton, sem zerar lista/total), NÃO
  // destrutiva e com a aplicação visual ADIADA até o modal fechar.
  // Isso impede que o disparo automático (~30s) interrompa o cadastro
  // em QUALQUER intervalo (não é "aumentar o intervalo").
  // ==================================================================
  const clientFormOpenRef = useRef(false)          // espelho de (modalOpen || editOpen)
  const lastModalCloseRef = useRef({ at: 0, reason: 'initial' })
  // Marca para re-aplicar a atualização adiada quando o formulário fecha.
  const applyBgOnFormCloseRef = useRef(false)

  const draftKey = `sistemix:client-draft:${uid}:${storeId || ''}`
  const editDraftKey = `sistemix:client-edit-draft:${uid}:${storeId || ''}`

  const hasFormContent = (data) => Boolean(
    (data?.name && data.name.trim()) ||
    (data?.whatsapp && data.whatsapp.trim()) ||
    (data?.phone && data.phone.trim()) ||
    (data?.cpf && data.cpf.trim()) ||
    (data?.cnpj && data.cnpj.trim()) ||
    (data?.address && data.address.trim())
  )

  const saveDraft = (data) => {
    if (!hasFormContent(data)) {
      clearDraft()
      return
    }
    try { sessionStorage.setItem(draftKey, JSON.stringify({ at: Date.now(), ...data })) } catch {}
  }
  const readDraft = () => {
    try { const raw = sessionStorage.getItem(draftKey); return raw ? JSON.parse(raw) : null } catch { return null }
  }
  const clearDraft = () => { try { sessionStorage.removeItem(draftKey) } catch {} }

  const saveEditDraft = (clientData, formData) => {
    if (!clientData?.id || !hasFormContent(formData)) {
      clearEditDraft()
      return
    }
    try {
      sessionStorage.setItem(editDraftKey, JSON.stringify({
        at: Date.now(),
        client: clientData,
        formData
      }))
    } catch {}
  }
  const readEditDraft = () => {
    try { const raw = sessionStorage.getItem(editDraftKey); return raw ? JSON.parse(raw) : null } catch { return null }
  }
  const clearEditDraft = () => { try { sessionStorage.removeItem(editDraftKey) } catch {} }

  // Instrumentação para identificar o disparo automático de ~30s:
  //  - cada MONTAGEM/DIDESMONTAGEM da página (com a data de quando o
  //    formulário estava aberto no momento da desmontagem)
  //  - cada FECHAMENTO do modal que NÃO foi pedido pelo usuário
  //  - cada SKELETON que aparece com o formulário aberto
  // Tag [Clientes][debug] — manter para evidência dos testes.
  // Espelho em ref do estado do formulário para o cleanup de unmount abaixo
  const modalOpenRef = useRef(modalOpen)
  const editOpenRef = useRef(editOpen)
  useEffect(() => {
    modalOpenRef.current = modalOpen
    editOpenRef.current = editOpen
    clientFormOpenRef.current = !!(modalOpen || editOpen)
  }, [modalOpen, editOpen])

  // (Re)montagem: mede a cadência de desmontagem/re-montagem da página
  // (evidência do disparo automático ~30s) e restaura o rascunho de
  // "novo cliente" ou "edição de cliente" para que o cadastro não se
  // perca caso ocorra qualquer desmontagem cíclica da página.
  useEffect(() => {
    __mountSeq += 1
    const now = Date.now()
    const prev = __mountLog[__mountLog.length - 1] || null
    const gapMs = prev ? now - prev.at : null
    __mountLog.push({ at: now, seq: __mountSeq, gapMs, formOpen: false })
    if (__mountLog.length > 40) __mountLog.shift()
    if (prev) {
      console.warn(`[Clientes][debug] MONTAGEM nº ${__mountSeq} após ${gapMs}ms. ${prev.formOpen ? '⚠️ HAVIA FORMULÁRIO ABERTO NA DESMONTAGEM → risco de perda de cadastro evitado pelo rascunho' : ''} (se gap≈30000ms, o disparo está confirmado)` )
    }
    // Restaura rascunho de "novo cliente"
    const d = readDraft()
    if (d && !modalOpenRef.current && !editOpenRef.current) {
      setModalOpen(true)
      console.log(`[Clientes][debug] rascunho de novo cliente restaurado ao reabrir a página`)
    } else {
      // Restaura rascunho de "edição de cliente"
      const ed = readEditDraft()
      if (ed && ed.client && !modalOpenRef.current && !editOpenRef.current) {
        setEditingClient(ed.client)
        setEditOpen(true)
        console.log(`[Clientes][debug] rascunho de EDIÇÃO restaurado ao reabrir a página (cliente=${ed.client.name || ed.client.id})`)
      }
    }
    return () => {
      const last = __mountLog[__mountLog.length - 1]
      if (last) last.formOpen = !!(modalOpenRef.current || editOpenRef.current)
    }
  }, [])

  // Detecção de fechamento não-licitado (auto-close): se o modal era aberto
  // e ficou fechado sem o Salvar/Cancelar ter sido o responsável, marca o motivo.
  useEffect(() => {
    if (!modalOpen && !editOpen && lastModalCloseRef.current.at && Date.now() - lastModalCloseRef.current.at < 60000) {
      console.warn(`[Clientes][debug] modal fechado sozinha? motivo=${lastModalCloseRef.current.reason} (verifique se foi Salvar/Cancelar)`)
    }
  }, [modalOpen, editOpen])

  // Refs para evitar que useEffect de on-demand (baixar inativos) dispare
  // PREMATURAMENTE (antes de ler o disco / terminar boot).
  // Bug que estava acontecendo:
  //   - filters.status inicial = 'active' (padrao) OU ja vem 'inactive'/'' do
  //     estado salvo de sessao anterior.
  //   - cacheIncludesInactive inicial = false (padrao) / cachedClients = null
  //   - useEffect on-demand RODA ANTES do boot ler o disco e setar os valores.
  //   - Resultado: baixava TUDO (incluindo inativos) VOLTANDO DE OUTRA PAGINA,
  //     mostrava chip "Sincronizando" sem usuario ter clicado em NADA.
  const prevFilterStatusRef = useRef(null) // null = ainda nao temos valor valido apos boot
  const bootFinishedRef = useRef(false) // true = boot principal (B) terminou (hit ou miss)

  // ============================================================
  // HELPER: SALVA CACHE ATUALIZADO NO DISCO (IMEDIATAMENTE APÓS CRUD)
  // Responde a pergunta do usuário: "ao fazer alteração envia automaticamente p/ banco? SIM,
  // Firestore SIM sempre. E AGORA o cache persistente no DISCO também é atualizado na hora,
  // para não perder a alteração ao recarregar a página antes do background sync (1h/10min)."
  // ============================================================
  const persistCacheToDisk = (newData, includesInactiveNow) => {
    if (!PERSISTENT_CACHE_ENABLED) return
    if (!Array.isArray(newData)) return
    try {
      const k = cacheKey(storeId, uid)
      const entry = {
        schemaVersion: CACHE_SCHEMA_VERSION,
        data: newData,
        savedAt: Date.now(),
        totalCount: newData.length,
        includesInactive: includesInactiveNow === true,
      }
      // Fire and forget: não await (não bloqueia a UI). Disco salva em ~1ms.
      storageSet(k, entry).then(() => {
        setCacheLastUpdate(new Date())
      })
    } catch {}
  }

  // ============================================================
  // INVALIDAÇÃO AUTOMÁTICA DE CACHE AO TROCAR CONTA / LOJA
  // ============================================================
  // Observa quando user.id OU storeId mudar (ex: saiu da conta e entrou em outra,
  // ou trocou de loja no seletor) e:
  //  - reseta TODOS os estados de cache na tela (cachedClients, totalResults...)
  //  - apaga do localStorage/indexedDB o cache do CONTEXTO ANTERIOR
  //  - o próximo useEffect de boot() vai carregar tudo NOVAMENTE do zero
  useEffect(() => {
    if (!PERSISTENT_CACHE_ENABLED) return
    const currentCtx = { storeId: String(storeId || ''), uid: String(uid || '') }
    const prev = prevContextRef.current
    prevContextRef.current = currentCtx

    // Primeira renderização — não limpa nada
    if (!prev) return

    // Troca de usuário OU troca de loja → limpa estado + cache do contexto anterior
    if (prev.uid !== currentCtx.uid || prev.storeId !== currentCtx.storeId) {
      console.log(`[Clientes] Contexto alterado ${prev.uid}@${prev.storeId} → ${currentCtx.uid}@${currentCtx.storeId}. Invalidando cache.`)
      // Reseta estado em memória imediatamente (evita mostrar dados antigos na tela)
      setCachedClients(null)
      setClients([])
      setTotalResults(0)
      setCacheLoadedFromDisk(false)
      setCacheSyncing(false)
      setCacheLastUpdate(null)
      setCacheIncludesInactive(false) // Ao trocar contexto, SÓ ATIVOS no primeiro boot
      setPage(1)
      setLoading(false)
      // Reseta refs de proteção on-demand para o NOVO contexto (nova loja/usuario)
      bootFinishedRef.current = false
      prevFilterStatusRef.current = null
      // Limpa armazenamento em disco do contexto ANTERIOR (async, não trava UI)
      clearOneClientsCache(prev.storeId, prev.uid).catch(() => {})
    }
  }, [storeId, uid])

  const handleClearAllPersistentCache = async () => {
    try {
      await clearOneClientsCache(storeId, uid)
      console.log('[Clientes] Botão: cache apagado manualmente.')
      // Reseta estado em memória
      setCachedClients(null)
      setClients([])
      setTotalResults(0)
      setCacheLoadedFromDisk(false)
      setCacheLastUpdate(null)
      setPage(1)
    } catch (e) {
      console.error('[Clientes] Erro ao apagar cache manualmente:', e)
    }
    // Incrementa nonce: força o useEffect boot a rodar MESMO que storeId/uid sejam iguais
    setCacheForceMissNonce(n => n + 1)
  }

  const handleForceRefresh = () => {
    const includeInactive = cacheIncludesInactive === true
    refreshCacheFromServer(false, null, includeInactive).catch(() => {})
  }

  // ============================================================
  // Carrega OUTRAS lojas do mesmo dono (para o seletor de sync individual).
  // Se a conta tiver apenas 1 loja, a lista fica vazia e o botão NÃO aparece.
  // ============================================================
  useEffect(() => {
    let active = true
    listOtherStoresOfOwner(storeId)
      .then(list => { if (active) setOtherStores(Array.isArray(list) ? list : []) })
      .catch(() => { if (active) setOtherStores([]) })
    getStoreById(storeId)
      .then(store => { if (active) setSyncClientsEnabled(isClientSyncEnabled(store)) })
      .catch(() => {})
    return () => { active = false }
  }, [storeId])

  // ============================================================
  // Handler: abre/fecha o menu de ações da linha (via Portal)
  // ============================================================
  const toggleRowMenu = (e, c, isLast) => {
    e.stopPropagation()
    if (openMenuId === c.id) {
      setOpenMenuId(null)
      setMenuAnchor(null)
      return
    }
    const btn = e.currentTarget
    const r = btn.getBoundingClientRect()
    const MENU_W = 280   // ~ w-64 (256px) + folga
    const MENU_H = 150   // altura estimada (até 4-5 itens)
    const margin = 8
    // Abre para cima se o botão estiver perto da BORDA INFERIOR da tela
    const openUp = r.bottom + MENU_H > window.innerHeight - margin
    // Abre para baixo se o botão estiver perto da BORDA SUPERIOR
    const openDown = r.top - MENU_H < margin
    let top
    if (openUp || (isLast && openUp)) {
      top = r.top - 4                       // menu sobe (bottom alinhado ao topo do botão)
      top = Math.max(margin, top)
    } else {
      top = r.bottom + 4
      // se não couber para baixo, sobe para cima
      if (top + MENU_H > window.innerHeight - margin) top = r.top - MENU_H - 4
    }
    let left = r.right - MENU_W
    left = Math.max(margin, Math.min(left, window.innerWidth - MENU_W - margin))
    setOpenMenuId(c.id)
    setMenuAnchor({ client: c, top, left, openUp })
  }

  // Fecha o menu quando a janela muda de tamanho/rolagem (a âncora fica defasada)
  useEffect(() => {
    if (!openMenuId) return
    const onReflow = () => { setOpenMenuId(null); setMenuAnchor(null) }
    window.addEventListener('scroll', onReflow, true)
    window.addEventListener('resize', onReflow)
    return () => {
      window.removeEventListener('scroll', onReflow, true)
      window.removeEventListener('resize', onReflow)
    }
  }, [openMenuId])

  // ============================================================
  // Handler: Sincronizar 1 cliente -> 1 loja selecionada do dono
  // ============================================================
  const handleToggleSyncClients = async () => {
    if (savingSyncClients || !isOwner) return
    const next = !syncClientsEnabled
    setSyncClientsEnabled(next)
    setSavingSyncClients(true)
    try {
      await updateStore(storeId, { syncClientsEnabled: next })
    } catch (e) {
      console.error(e)
      setSyncClientsEnabled(!next)
      alert('Não foi possível salvar a opção de sincronização de clientes.')
    } finally {
      setSavingSyncClients(false)
    }
  }

  const openSyncClient = (c) => {
    setOpenMenuId(null)
    setSyncClientTarget(c)
    setSyncClientStoreId(otherStores.length === 1 ? otherStores[0].id : '')
  }

  const closeSyncClient = () => {
    if (syncingClient) return
    setSyncClientTarget(null)
    setSyncClientStoreId('')
  }

  const runSyncClient = async () => {
    if (!syncClientTarget || !syncClientStoreId) return
    setSyncingClient(true)
    const storeName = otherStores.find(s => String(s.id) === String(syncClientStoreId))?.name || 'loja selecionada'
    try {
      const res = await syncClientToTargetStore(syncClientTarget, storeId, syncClientStoreId)
      if (res?.syncDisabled) {
        alert('A sincronização de clientes está desligada nesta loja. Ligue em Clientes > Opções > Sincronizar clientes para enviar.')
      } else if (res?.disabledTargets > 0) {
        alert(`A sincronização de clientes está desligada na loja "${storeName}". Nada foi enviado para ela.`)
      } else if (res?.error === 'owner') {
        alert('Não foi possível identificar o dono da loja.')
      } else if (res?.alreadyExists) {
        alert(`Cliente atualizado em "${storeName}". Nada foi duplicado.`)
      } else if (res?.copied > 0) {
        alert(`Cliente sincronizado para "${storeName}" com sucesso.`)
      } else {
        alert('Não foi possível sincronizar o cliente.')
      }
      setSyncClientTarget(null)
      setSyncClientStoreId('')
    } catch (e) {
      console.error(e)
      alert('Erro ao sincronizar cliente.')
    } finally {
      setSyncingClient(false)
    }
  }

  // ============================================================
  // Handler: Sincronizar TODOS clientes -> outras lojas do DONO
  // (Botão Opções > Sincronizar clientes entre lojas)
  // ============================================================
  const handleRunSyncAll = async () => {
    setSyncState({ running:true, step:0, total:0, copied:0, updated:0, skipped:0, errors:0, done:false, currentClientName:'Iniciando...', error:'' })
    try {
      const result = await bulkSyncAllClientsToOwnerStores(storeId, (progress) => {
        setSyncState(s => ({ ...s, ...progress }))
      })
      if (result?.noOwner) {
        setSyncState(s => ({ ...s, running:false, done:true, error:'Não foi possível identificar o dono da loja.' }))
        return
      }
      if (result?.syncDisabled) {
        setSyncState(s => ({ ...s, running:false, done:true, error:'A sincronização de clientes está desligada nesta loja. Ligue em Clientes > Opções > Sincronizar clientes para sincronizar.' }))
        return
      }
      if (result?.noEnabledStores) {
        setSyncState(s => ({ ...s, running:false, done:true, error:'Todas as outras lojas estão com a sincronização de clientes desligada. Nada foi enviado.' }))
        return
      }
      if (result?.noOtherStores) {
        setSyncState(s => ({ ...s, running:false, done:true, error:'Sua conta só tem 1 loja. Não há outras lojas para sincronizar os clientes.' }))
        return
      }
      setSyncState(s => ({ ...s, running:false, done:true }))
      // Invalida cache (força recarregar se os clientes sincronizados forem da outra loja)
      setTimeout(() => refreshCacheFromServer(false, null, cacheIncludesInactive).catch(() => {}), 800)
    } catch (e) {
      setSyncState(s => ({ ...s, running:false, done:true, error:e?.message || 'Erro inesperado ao sincronizar.' }))
    }
  }
  const openSyncModal = () => {
    setSyncState({ running:false, step:0, total:0, copied:0, updated:0, skipped:0, errors:0, done:false, currentClientName:'', error:'' })
    setOptionsOpen(false)
    setSyncOpen(true)
  }

  // includeInactive:
  //   false (padrão) => baixa SÓ CLIENTES ATIVOS via getActiveClients() — economia de leitura.
  //   true => baixa TODOS os clientes (incluindo inativos) via getAllClients() — só se o usuário
  //           explicitamente clicar em Filtros e pedir status=inactive/todos.
  const refreshCacheFromServer = async (silent = true, knownTotal = null, includeInactive = false) => {
    try {
      if (!silent) setCacheSyncing(true)
      setIsCaching(true)
      // setCacheIncludesInactive será chamado DEPOIS do download (evita exibir count errado antes)
      // Se ainda não sabemos o total real, busca 1 vez ANTES de baixar tudo
      // (usado para validação de integridade do cache depois)
      let totalCountServer = knownTotal
      if (typeof totalCountServer !== 'number') {
        try {
          totalCountServer = includeInactive
            ? await getTotalClientsCount(storeId)
            : await getTotalActiveClientsCount(storeId)
        } catch { totalCountServer = null }
      }

      const all = includeInactive
        ? await getAllClients(storeId)
        : await getActiveClients(storeId)

      const savedAt = Date.now()
      const downloaded = all.length

      // 1) Validação de INTEGRIDADE: se sabemos o total real do servidor
      //    e veio MENOS que o esperado → NÃO SALVAMOS cache incompleto (evita bug 81 vs 22k!)
      if (typeof totalCountServer === 'number' && downloaded < totalCountServer * 0.995) {
        const pct = Math.round((downloaded / totalCountServer) * 100)
        console.warn(`[Clientes] Cache incompleto! includeInactive=${includeInactive} Downloaded=${downloaded} vs ServerTotal=${totalCountServer} (${pct}%). Tentando 2x...`)
        const all2 = includeInactive ? await getAllClients(storeId) : await getActiveClients(storeId)
        if (all2.length >= downloaded && all2.length >= totalCountServer * 0.995) {
          const cacheEntry = { schemaVersion: CACHE_SCHEMA_VERSION, includesInactive: !!includeInactive, data: all2, savedAt, totalCount: totalCountServer }
          await storageSet(cacheKey(storeId, uid), cacheEntry)
          setCachedClients(all2)
          // CORREÇÃO: só atualiza totalClientes se NÃO for includeInactive (caixinha mostra ATIVOS)
          if (!includeInactive) setTotalClientes(all2.length)
          setCacheLastUpdate(new Date(savedAt))
          setCacheIncludesInactive(!!includeInactive)
          console.log(`[Clientes] 2ª tentativa OK: ${all2.length} (includesInactive=${includeInactive}). Salvando cache schema=${CACHE_SCHEMA_VERSION}.`)
        } else {
          const finalData = all2.length > downloaded ? all2 : all
          setCachedClients(finalData)
          // CORREÇÃO: só atualiza totalClientes se NÃO for includeInactive (caixinha mostra ATIVOS)
          if (!includeInactive) setTotalClientes(finalData.length)
          setCacheLastUpdate(new Date(savedAt))
          setCacheIncludesInactive(!!includeInactive)
          console.warn(`[Clientes] Mesmo na 2ª tentativa ficou incompleto (${all2.length > downloaded ? all2.length : downloaded}). Mostrando em memória, SEM salvar em disco.`)
        }
        return
      }

      // 2) Cache íntegro → salva normalmente
      const cacheEntry = {
        schemaVersion: CACHE_SCHEMA_VERSION,
        includesInactive: !!includeInactive,
        data: all,
        savedAt,
        totalCount: typeof totalCountServer === 'number' ? totalCountServer : downloaded
      }
      await storageSet(cacheKey(storeId, uid), cacheEntry)
      setCachedClients(all)
      // CORREÇÃO: só atualiza totalClientes se NÃO for includeInactive (caixinha mostra ATIVOS)
      if (!includeInactive) setTotalClientes(all.length)
      setCacheLastUpdate(new Date(savedAt))
      setCacheIncludesInactive(!!includeInactive)
      if (typeof totalCountServer === 'number') {
        console.log(`[Clientes] Cache salvo OK: ${downloaded}/${totalCountServer} (schema=${CACHE_SCHEMA_VERSION}, includesInactive=${includeInactive}).`)
      } else {
        console.log(`[Clientes] Cache salvo OK: ${downloaded} (schema=${CACHE_SCHEMA_VERSION}, includesInactive=${includeInactive}).`)
      }
    } catch (err) {
      console.error('Erro ao recarregar cache do servidor:', err)
    } finally {
      setIsCaching(false)
      setCacheSyncing(false)
    }
  }

  // Carrega contagem total inicial e inicia Cache Inteligente
  // ESTRATÉGIA (NOVO, schema 3):
  //  - BOOT INICIAL: baixa SÓ CLIENTES ATIVOS (getActiveClients, includeInactive=false)
  //     economia TOTAL de reads em clientes inativos (que quase ninguém usa)
  //  - SÓ BAIXA INATIVOS: se o usuário EXPLICITAMENTE abrir Filtros e selecionar
  //     status="inactive" ou status="" (todos). (controlado por OUTRO useEffect)
  // BOOT PRINCIPAL do Smart Cache: LER DISCO PRIMEIRO (0ms), servidor PARALELO (background)
  //
  // CORREÇÃO CRÍTICA: ClientsPage é DESMONTADO ao navegar p/ outra página (Produtos/Vendas)
  // e REMONTADO ao voltar. cachedClients = null no remontar.
  // ANTES: Ordem = 1) AWAIT getTotalActiveClientsCount (servidor 200-500ms)
  //                  2) storageGet (disco 0ms)
  //        Resultado: ao voltar da página, usuário via "Carregando..." por ~300ms
  //                   até ler o disco.
  // AGORA: Ordem = 1) storageGet (disco 0ms) → EXIBE NA TELA IMEDIATAMENTE
  //                2) Servidor consulta em PARALELO → atualiza no background se precisar.
  //        Resultado: UI INSTANTÂNEA ao voltar (não carrega de novo, lê do disco!).
  useEffect(() => {
    if (!storeId) return
    let cancelled = false

    if (!PERSISTENT_CACHE_ENABLED) {
      // --- COMPORTAMENTO ORIGINAL (cache só em memória) ---
      // Default: só ativos (economia). Se filtro pedir inativo/todos, o outro useEffect baixa.
      getTotalActiveClientsCount(storeId).then(count => {
        if (cancelled) return
        setTotalClientes(count)  // total geral de clientes ativos (caixinha acima)
      }).catch(console.error)

      if (!cachedClients && !isCaching) {
        setIsCaching(true)
        setCacheIncludesInactive(false)
        console.log('[Clientes] Smart Cache (memória) iniciando SÓ PRIMEIRA PÁGINA (economia de reads)...')
        getClientsPageCursor(storeId, PAGE_SIZE, null, true, 'nameLower', 'asc').then(({ clients: fetched, total, hasMore: more }) => {
          if (cancelled) return
          console.log(`[Clientes] Smart Cache memória OK (primeira página): ${fetched.length} clientes, total=${total}, hasMore=${more}.`)
          setCachedClients(fetched)
          if (!clientFormOpenRef.current) {
            setClients(fetched)
            setTotalResults(total)  // total de resultados (não itens da página)
            cursorRef.current = null
            setHasMore(more !== false)
            setPage(1)
          } else {
            applyBgOnFormCloseRef.current = true
          }
          setIsCaching(false)
          setCacheLastUpdate(new Date())
        }).catch(err => {
          console.error('Erro no Smart Cache clientes ativos:', err)
          if (!cancelled) setIsCaching(false)
        })
      }
      return
    }

    // --- NOVO COMPORTAMENTO (CACHE PERSISTENTE) ---
    const boot = async () => {
      if (cachedClients || isCaching) return

      // ============================================================
      // 0) LER DISCO PRIMEIRO (0ms!) — ANTES DE TUDO, ATÉ ANTES DO
      //    isCaching=true!
      //
      //    ESTRATÉGIA ECONOMIA TOTAL (solicitação do usuário):
      //    SE cache VÁLIDO (schema certo + array dados), EXIBE NA TELA
      //    AGORA E NÃO FAZ NENHUMA CHAMADA AO FIRESTORE NESSE BOOT.
      //
      //    SÓ CHAMAMOS O SERVIDOR EM 4 CASOS EXPLÍCITOS:
      //      a) Cache vazio / schema diferente (MISS do zero)
      //      b) Cache tem MAIS DE 1 HORA (TTL) → baixa tudo
      //      c) Cache tem ENTRE 10min e 1h → 1 getCountFromServer leve
      //         (0 reads cobrados, só 1 req HTTP) só para VER se mudou
      //         contagem > 1%; se não mudou, 0 downloads.
      //      d) Usuário clicou no botão 🔄 Atualizar (force miss).
      // ============================================================
      const key = cacheKey(storeId, uid)
      let hit = null
      try { hit = await storageGet(key) } catch (e) { hit = null; console.warn('[Clientes] storageGet falhou:', e) }

      const now = Date.now()
      const ageMs = hit ? (now - Number(hit?.savedAt || 0)) : Infinity
      const dataLen = Array.isArray(hit?.data) ? hit.data.length : 0
      const hasSchemaVersion = typeof hit?.schemaVersion === 'number'
      const schemaValid = hasSchemaVersion && hit.schemaVersion === CACHE_SCHEMA_VERSION
      const hitIncludesInactive = hit?.includesInactive === true
      const discoTemDadosValidos = (hit && Array.isArray(hit.data) && schemaValid)

      // ====================================================================
      // CASO 1: DISCO VÁLIDO (schema bate). Exibe NA HORA e decide servidor.
      // ====================================================================
      if (discoTemDadosValidos) {
        const ageMin = Math.round(ageMs / 60000)
        const fresh10m = ageMs < 10 * 60 * 1000   // <10min: ZERO chamadas!
        const expired1h = ageMs >= CACHE_TTL_MS    // >=1h: TTL → baixa tudo

        // ✅ EXIBE NA TELA AGORA (0ms). NÃO SETA isCaching=true →
        //    "Carregando..." NUNCA APARECE nesse fluxo!
        console.log(`[Clientes] ✅ DISCO VÁLIDO: ${dataLen} clientes, salvo há ${ageMin}min (schema=${hit.schemaVersion}, includesInactive=${hitIncludesInactive}). Exibindo NA HORA.`)
        if (!cancelled) {
          setCachedClients(hit.data)
          // CORREÇÃO: só atualiza totalClientes se NÃO for includeInactive (caixinha mostra ATIVOS)
          if (!hitIncludesInactive) setTotalClientes(dataLen)
          setCacheLastUpdate(new Date(Number(hit.savedAt)))
          setCacheLoadedFromDisk(true)
          setCacheIncludesInactive(!!hitIncludesInactive)
          setIsCaching(false)
        }
        // Boot (B) CASO 1 concluído: marca como finalizado + memoriza status atual do filtro.
        bootFinishedRef.current = true
        prevFilterStatusRef.current = (filters && 'status' in filters) ? String(filters.status) : '__unset__'

        // Força miss = botão 🔄 Atualizar clicado. SEMPRE baixa do zero.
        if (cacheForceMissNonce > 0) {
          console.log(`[Clientes] Forçando refresh via botão (nonce=${cacheForceMissNonce}). Apagando cache...`)
          try { await clearOneClientsCache(storeId, uid) } catch {}
          setCachedClients(null)
          setIsCaching(true)
          setCacheSyncing(true)
          setCacheLoadedFromDisk(false)
          setCacheIncludesInactive(false)
          const totalServer = await getTotalActiveClientsCount(storeId).catch(() => null)
          await refreshCacheFromServer(true, totalServer, false)
          return
        }

        // ECONOMIA TOTAL: < 10 min → NENHUMA chamada ao Firestore!
        if (fresh10m) {
          console.log(`[Clientes] ⏱️ Cache tem ${ageMin}min (<10min). NENHUMA CHAMADA AO FIRESTORE (economia total!)`)
          return
        }

        // ============================================================
        // Chegamos aqui: >= 10 min (entre 10 e 60, ou >= 60)
        // ============================================================
        if (expired1h) {
          console.log(`[Clientes] ⏰ Cache TEM MAIS DE 1 HORA (TTL expirado). Baixando do servidor para garantir integridade...`)
          setCacheSyncing(true)
          setIsCaching(true)
          let totalServer = null
          try {
            totalServer = hitIncludesInactive
              ? await getTotalClientsCount(storeId)
              : await getTotalActiveClientsCount(storeId)
          } catch {}
          await refreshCacheFromServer(true, totalServer, hitIncludesInactive)
          return
        }

        // Entre 10 e 60 minutos: 1 chamada leve getCount (verifica mudou >1%)
        setCacheSyncing(true)
        let totalServer = null
        try {
          totalServer = hitIncludesInactive
            ? await getTotalClientsCount(storeId)
            : await getTotalActiveClientsCount(storeId)
          console.log(`[Clientes] Checagem 10min: servidor=${totalServer}, disco=${dataLen}.`)
        } catch (e) {
          console.warn('[Clientes] Erro pegando contagem do servidor 10min:', e)
          setCacheSyncing(false)
          return
        }

        const serverChanged = typeof totalServer === 'number' && Math.abs(totalServer - dataLen) > Math.max(3, dataLen * 0.01)
        if (serverChanged) {
          console.log(`[Clientes] ⚠️ Contagem mudou > 1%. Atualizando cache em background...`)
          setIsCaching(true)
          await refreshCacheFromServer(true, totalServer, hitIncludesInactive)
        } else {
          console.log(`[Clientes] ✔️ Contagem igual no servidor. Tudo atualizado, sem download!`)
          setCacheSyncing(false)
        }
        return
      }

      // CASO 2: MISS (sem cache / corrompido / schema diferente)
      //         AQUI SIM setamos isCaching=true e baixamos do servidor.
      // ====================================================================
      setIsCaching(true)
      setCacheLoadedFromDisk(false)
      setCacheIncludesInactive(false)
      const reasonMiss = !hit ? 'cache vazio / nunca carregou antes' :
                         (!Array.isArray(hit.data)) ? 'data não é array (corrompido)' :
                         `schema INVALIDO (esperado=${CACHE_SCHEMA_VERSION}, atual=${hasSchemaVersion ? hit.schemaVersion : 'ausente'})`
      console.log(`[Clientes] MISS: ${reasonMiss}. Baixando SÓ ATIVOS do servidor (economia default)...`)
      if (hit) { try { await clearOneClientsCache(storeId, uid) } catch {} }
      setCacheSyncing(true)
      let totalServer = null
      try { totalServer = await getTotalActiveClientsCount(storeId) } catch {}
      await refreshCacheFromServer(true, totalServer, false)
      // Boot (B) CASO 2 concluído: marca como finalizado + memoriza status do filtro.
      bootFinishedRef.current = true
      prevFilterStatusRef.current = (filters && 'status' in filters) ? String(filters.status) : '__unset__'
    }
    boot().catch(err => console.error('[Clientes] BOOT falhou:', err)).finally(() => {
      if (!cancelled) { setIsCaching(false); setCacheSyncing(false) }
    })

    return () => { cancelled = true }
  }, [storeId, uid, cacheForceMissNonce])

  // ==========================================================================
  // ESTRATÉGIA SMART DE DOWNLOAD DE INATIVOS (ON-DEMAND):
  // Monitora filters.status. POR PADRÃO, o cache baixa SÓ ATIVOS (includesInactive=false).
  //
  // REGRAS ESTRITAS (para NÃO baixar inativos sem o usuário realmente pedir):
  //   1) BOOT PRINCIPAL (B) deve ter TERMINADO (bootFinishedRef.current === true).
  //      → NÃO roda antes de ler o disco / antes da tela aparecer. (BUG FIX!)
  //   2) O status do filtro DEVE ter MUDADO de (ativo) → (inativo/todos) APÓS O BOOT.
  //      → Não dispara se filters.status já veio "inativo"/"" de sessão anterior/salvo.
  //   3) E cacheIncludesInactive ainda é false (ainda não baixamos tudo).
  //
  // SÓ QUANDO TODAS AS 3 CONDIÇÕES ACONTECEM, dispara download COMPLETO
  // (getAllClients) agora, salva no cache com includesInactive=true.
  // Isso evita baixar milhares de inativos que o usuário quase nunca consulta.
  // ==========================================================================
  useEffect(() => {
    if (!storeId) return

    // 1) ESPERA O BOOT PRINCIPAL TERMINAR (ler disco OU miss com download concluído)
    if (!bootFinishedRef.current) return

    const statusFilter = filters?.status
    const normalizedStatus = ('status' in (filters || {})) ? String(statusFilter ?? '') : '__unset__'
    const prevStatus = prevFilterStatusRef.current

    // 2) SÓ DISPARA SE STATUS MUDOU DEPOIS DO BOOT
    //    prevFilterStatusRef começa como null no boot, e é preenchido com o valor atual
    //    do filtro após o boot. Quando o usuário muda para 'inativo' ou '' (todos),
    //    e o valor anterior era 'active', DISPARA o download de inativos.
    //    IMPORTANTE: se prevStatus === null, é a primeira execução (boot), NÃO dispara download.
    if (prevStatus === null) {
      // Primeira execução do effect: apenas memoriza o status atual, não baixa nada
      prevFilterStatusRef.current = normalizedStatus
      return
    }
    if (prevStatus === normalizedStatus) {
      // Não mudou desde a última vez, não faz nada
      return
    }
    prevFilterStatusRef.current = normalizedStatus

    const wantsAll = statusFilter === '' || statusFilter == null
    const wantsInactive = statusFilter === 'inactive'
    const needsInactiveData = wantsAll || wantsInactive
    if (!needsInactiveData) return

    if (cacheIncludesInactive === true) {
      // Cache JÁ tem inativos (tudo baixado). Nada a fazer, filtro local cuida do resto.
      return
    }

    if (isCaching || cacheSyncing) return // não roda duplo

    // Usuário MUDOU o filtro DEPOIS do boot para status que pede inativos.
  console.log(`[Clientes] ⚙️ Usuário MUDOU filtro status='${statusFilter}'. Cache SÓ tem ativos (${cachedClients?.length ?? 0}). Baixando TODOS (incluindo inativos)...`)
    const run = async () => {
      setCacheSyncing(true)
      setIsCaching(true)
      let totalCountServer = null
      try { totalCountServer = await getTotalClientsCount(storeId) } catch {}
      await refreshCacheFromServer(true, totalCountServer, true)
      console.log(`[Clientes] Concluído on-demand: agora cache tem todos os clientes (includesInactive=true).`)
      setCacheSyncing(false)
      setIsCaching(false)
    }
    run().catch(err => { console.error('Erro ao baixar inativos on-demand:', err); setCacheSyncing(false); setIsCaching(false) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters?.status, isCaching, cacheSyncing])

  // Lógica principal de exibição (Híbrida: Servidor ou Cache Local)
  useEffect(() => {
    let isMounted = true

    const load = async () => {
      // ===== GUARDA SILENCIOSA DO FORMULÁRIO DE CADASTRO/EDIÇÃO =====
      // Enquanto o modal de "Novo"/"Editar" estiver ABERTO, nenhuma atualização
      // de fundo pode mostrar skeleton, zerar lista/total ou puxar foco/rolagem.
      // Se já existe conteúdo exibido, PENCAMOS o fetch/skeleton (não tocamos a
      // lista). Quando o modal fecha, syncTick sobe e esta função re-roda com o
      // formulário fechado — como já há dados, aplica SILENCIOSAMENTE.
      // Isso impede o disparo automático (~30s) de interromper o cadastro em
      // QUALQUER intervalo (não é "aumentar o intervalo").
      if (clientFormOpenRef.current) {
        const nothingLoadedYet = !cachedClients && clients.length === 0 && totalResults === 0
        if (!nothingLoadedYet) {
          applyBgOnFormCloseRef.current = true
          console.log(`[Clientes] atualização de fundo PAUSADA (formulário de cliente aberto, syncTick=${syncTick})`)
          return
        }
        // Primeira execução ainda sem conteúdo → segue para exibir (abaixo).
      }

      const userWantsInactiveOrAll = filters?.status === 'inactive' || !filters?.status

      // Só usa cache local quando:
      //  - Não há pesquisa (query vazio), E
      //  - O usuário quer só ativos (cache aquecido tem só ativos), OU
      //  - O usuário quer inativos/todos E o cache já foi carregado com inativos (cacheIncludesInactive === true)
      // Caso contrário (pesquisa numérica, filtro inativo/todos com cache só-ativos),
      // ir direto para o servidor — o cache parcial (50 ativos) não tem os dados certos.
      const hasCache = cachedClients && cachedClients.length > 0
      const hasQuery = !!query.trim()
      const canUseCache = !hasQuery
        && hasCache
        && (filters?.status === 'active'
            || (userWantsInactiveOrAll && cacheIncludesInactive === true))

      if (canUseCache) {
          // Filtra localmente (cache tem os dados que o usuário precisa)
          let result = cachedClients

          // Aplica filtro de status do usuário (active/inactive/todos)
          if (filters?.status === 'active') {
              result = result.filter(c => c.active !== false)
          } else if (filters?.status === 'inactive') {
              result = result.filter(c => c.active === false)
          }

          // ORDENAÇÃO LOCAL OBRIGATÓRIA (nameLower ASC)
          result.sort((a, b) => {
              const na = a.nameLower || a.name?.toLowerCase() || ''
              const nb = b.nameLower || b.name?.toLowerCase() || ''
              if (na < nb) return -1
              if (na > nb) return 1
              return 0
          })

          if (isMounted) setTotalResults(result.length)
          if (isMounted) setHasMore(page * PAGE_SIZE < result.length)

          const start = (page - 1) * PAGE_SIZE
          const end = start + PAGE_SIZE
          const pageData = result.slice(start, end)

          if (isMounted) {
              setClients(pageData)
              setLoading(false)
          }
          return
      }

      // Se tiver termo de busca mas cache disponível, filtra localmente pelo nome
      if (hasQuery && hasCache) {
          const normalizedTerm = query.trim().toLowerCase().replace(/[̀-ͯ]/g,'').replace(/\s+/g,'')
          let filtered = cachedClients.filter(c => {
              const nameLower = (c.nameLower || c.name || '').toLowerCase().replace(/\s+/g,'')
              const nameSearchable = (c.nameSearchable || '').toLowerCase()
              return nameLower.includes(normalizedTerm) || nameSearchable.includes(normalizedTerm)
          })

          // Aplica filtro de status também
          if (filters?.status === 'active') {
              filtered = filtered.filter(c => c.active !== false)
          } else if (filters?.status === 'inactive') {
              filtered = filtered.filter(c => c.active === false)
          }

          filtered.sort((a, b) => {
              const na = a.nameLower || a.name?.toLowerCase() || ''
              const nb = b.nameLower || b.name?.toLowerCase() || ''
              if (na < nb) return -1
              if (na > nb) return 1
              return 0
          })

          if (isMounted) setTotalResults(filtered.length)
          if (isMounted) setHasMore(page * PAGE_SIZE < filtered.length)

          const start = (page - 1) * PAGE_SIZE
          const end = start + PAGE_SIZE
          const pageData = filtered.slice(start, end)

          if (isMounted) {
              setClients(pageData)
              setLoading(false)
          }

          // Se o cache local não tem nenhum resultado para este termo,
          // busca no servidor para garantir que encontramos clientes
          // que não estão nos primeiros 50 do cache.
          if (filtered.length === 0 && isMounted) {
              setLoading(true)
              try {
                 const filterActive = filters?.status === 'active' ? true
                                   : filters?.status === 'inactive' ? false
                                   : null
                 const { clients: newClients, total } = await searchClientsByPage(storeId, query, page, PAGE_SIZE, filterActive)
                 if(isMounted) {
                   setClients(newClients)
                   setTotalResults(total ?? newClients.length)
                   setHasMore(page * PAGE_SIZE < (total ?? newClients.length))
                   setLoading(false)
                 }
              } catch (err) {
                 console.error('[search local fallback] error:', err?.message || err)
                 if(isMounted) setLoading(false)
              }
              return
          }

          return
      }

      // Modo paginação por servidor (primeira página ou páginas seguintes).
      // Usa cursor (startAfter) para ler apenas PAGE_SIZE documentos por requisição.
      // Carregamento INICIAL (ainda sem dados) mostra skeleton; atualização em
      // SEGUNDO PLANO (já há dados) é SILENCIOSA — sem skeleton e sem zerar a lista.
      const firstLoad = clients.length === 0 && totalResults === 0 && !cachedClients
      if (firstLoad) setLoading(true)
      try {
        if (query.trim()) {
           // Respeita o filtro de status do usuário na pesquisa também
           const filterActive = filters?.status === 'active' ? true
                             : filters?.status === 'inactive' ? false
                             : null
           const { clients: newClients, total } = await searchClientsByPage(storeId, query, page, PAGE_SIZE, filterActive)
           if(isMounted) {
             setClients(newClients)
             setTotalResults(total ?? newClients.length)
             setHasMore(page * PAGE_SIZE < (total ?? newClients.length))
           }
        } else {
           // Página 1: sem cursor. Páginas > 1: usa cursorRef (não dispara re-render nem loop).
           const cursor = page === 1 ? null : cursorRef.current
           const filterActive = filters?.status === 'active' ? true
                             : filters?.status === 'inactive' ? false
                             : null
           const res = await getClientsPageCursor(storeId, PAGE_SIZE, cursor, filterActive, 'nameLower', 'asc')

           if(isMounted) {
             setClients(res.clients)
             if (res.lastDoc) cursorRef.current = res.lastDoc
             setHasMore(res.hasMore !== false)
             // Atualiza total: usa o valor do servidor se disponível, senão estima pela página atual
             setTotalResults(res.total ?? res.clients.length)
           }
        }
      } catch (err) {
        console.error('[search] error:', err?.message || err)
      } finally {
        if(isMounted) setLoading(false)
      }
    }

    // Debounce apenas se for busca no servidor (sem cache)
    // Com cache é instantâneo, mas um pequeno debounce de 50ms evita travamento na digitação se tiver 50k items
    const delay = (cachedClients) ? 50 : (query.trim() ? 300 : 0)

    const timeoutId = setTimeout(() => {
        load()
    }, delay)

    return () => {
      isMounted = false
      clearTimeout(timeoutId)
    }
  }, [storeId, page, query, cachedClients, filters?.status, cacheIncludesInactive, syncTick]) // Re-roda quando filtro de status mudar, cache de inativos baixado, ou sync adiada pelo modal fechar

  // Reset paginação ao mudar query ou filtro de status
  useEffect(() => {
     setPage(1)
  }, [storeId, query, filters?.status])

  // Abre modal de novo cliente somente quando o sinal mudar (ignora montagem inicial)
  useEffect(() => {
    if (addNewSignal !== initialAddSignal.current) {
      setModalOpen(true)
    }
  }, [addNewSignal])

  const filtered = useMemo(() => {
    // A filtragem principal agora é feita no useEffect (load),
    // mas mantemos filtros de status/crédito no cliente sobre a página atual
    const arr = clients.filter(c => {
      // Filtro de Status
      if(filters.status === 'active' && c.active === false) return false
      if(filters.status === 'inactive' && c.active !== false) return false

      // Filtro de Crédito
      if(filters.credit === 'allowed' && !c.allowCredit) return false
      if(filters.credit === 'denied' && c.allowCredit) return false

      // Filtro de Aniversariantes
      if(filters.birthday) {
        if(!c.birthDate) return false
        const today = new Date()
        const currentMonth = today.getMonth() + 1 // 1-12
        const [_, month] = c.birthDate.split('-') // YYYY-MM-DD
        if(parseInt(month) !== currentMonth) return false
      }

      return true
    })
    return arr.slice().sort((a,b)=> (a.name||'').localeCompare(b.name||'', 'pt-BR', { sensitivity:'base' }))
  }, [clients, filters])

  const startEdit = async (c) => {
    if(!isOwner && !perms.clients?.edit) return
    try {
      const mod = await (async () => {
        const m = await import('../services/clients')
        return m
      })()
      const full = await mod.getClientById(c.id)
      setEditingClient(full || c)
    } catch {
      setEditingClient(c)
    }
    setEditOpen(true)
    setOpenMenuId(null)
  }

  const openConfirmRemove = (c) => {
    if(!isOwner && !perms.clients?.delete) return
    setConfirmRemoveClient(c)
    setConfirmRemoveOpen(true)
    setOpenMenuId(null)
  }

  const openHistory = async (client) => {
    setHistoryClient(client)
    setHistoryItems([])
    setHistoryLoading(true)
    setHistoryOpen(true)
    setOpenMenuId(null)
    try {
      const items = await getClientOrderHistory(storeId, client)
      setHistoryItems(items)
    } catch (e) {
      console.error(e)
      alert('Erro ao carregar histórico do cliente.')
      setHistoryOpen(false)
    } finally {
      setHistoryLoading(false)
    }
  }

  const closeHistory = () => {
    setHistoryOpen(false)
    setHistoryLoading(false)
    setHistoryClient(null)
    setHistoryItems([])
  }

  const confirmRemove = async () => {
    if(!confirmRemoveClient) return
    setSavingAction(true)
    try {
      await removeClient(confirmRemoveClient.id)
      setConfirmRemoveOpen(false)
      setConfirmRemoveClient(null)
      
      // Atualiza Cache Local se existir
      if (cachedClients) {
          const newCache = cachedClients.filter(c => c.id !== confirmRemoveClient.id)
          setCachedClients(newCache)
          setTotalClientes(prev => Math.max(0, prev - 1))
          // ✅ NOVO: Persiste imediatamente no DISCO (não espera background sync)
          persistCacheToDisk(newCache, cacheIncludesInactive)
      } else {
          // Recarrega do servidor
          const newClients = await getClientsByPage(storeId, page, PAGE_SIZE)
          setClients(newClients)
          getTotalClientsCount(storeId).then(setTotalClientes)
      }
    } catch(e) {
      console.error(e)
      alert('Erro ao remover cliente')
    } finally {
      setSavingAction(false)
    }
  }

  // Helper para atualizar cache após Edição/Criação
  const handleClientSave = (clientData) => {
    if (cachedClients) {
      const index = cachedClients.findIndex(c => c.id === clientData.id)
      let newCache
      if (index !== -1) {
        // Update
        newCache = [...cachedClients]
        newCache[index] = { ...newCache[index], ...clientData }
      } else {
        // New
        newCache = [clientData, ...cachedClients]
        setTotalClientes(prevTotal => prevTotal + 1)
      }
      setCachedClients(newCache)
      // ✅ NOVO: Persiste imediatamente no DISCO (não espera background sync 1h/10min)
      persistCacheToDisk(newCache, cacheIncludesInactive)
    } else {
      // Se não tem cache, recarrega a página atual
      getTotalClientsCount(storeId).then(setTotalClientes)
      getClientsByPage(storeId, page, PAGE_SIZE).then(setClients)
    }
  }

  const formatDateTime = (value) => {
    if (!value) return '—'
    const date = value?.seconds ? new Date(value.seconds * 1000) : new Date(value)
    if (Number.isNaN(date.getTime())) return '—'
    return date.toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    })
  }

  // Componente de Paginação Numérica
  const Pagination = () => {
    const totalPages = Math.ceil(totalResults / PAGE_SIZE) || 1
    if (totalPages <= 1) return null

    const renderPageNumbers = () => {
        const pages = []
        const maxVisible = 5 // Quantos números mostrar
        
        // Sempre mostra página 1
        pages.push(
            <button
                key={1}
                onClick={() => setPage(1)}
                className={`w-8 h-8 rounded-full text-sm font-medium transition-colors ${
                    page === 1 
                    ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' 
                    : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700'
                }`}
            >
                1
            </button>
        )

        // Lógica para intervalo intermediário
        let start = Math.max(2, page - 1)
        let end = Math.min(totalPages - 1, page + 1)
        
        // Ajuste para mostrar mais se estiver perto do início ou fim
        if (page <= 3) {
            end = Math.min(totalPages - 1, 4)
        }
        if (page >= totalPages - 2) {
            start = Math.max(2, totalPages - 3)
        }

        if (start > 2) {
            pages.push(<span key="dots1" className="text-gray-400 px-1">...</span>)
        }

        for (let i = start; i <= end; i++) {
            pages.push(
                <button
                    key={i}
                    onClick={() => setPage(i)}
                    className={`w-8 h-8 rounded-full text-sm font-medium transition-colors ${
                        page === i 
                        ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' 
                        : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700'
                    }`}
                >
                    {i}
                </button>
            )
        }

        if (end < totalPages - 1) {
            pages.push(<span key="dots2" className="text-gray-400 px-1">...</span>)
        }

        // Sempre mostra última página se > 1
        if (totalPages > 1) {
            pages.push(
                <button
                    key={totalPages}
                    onClick={() => setPage(totalPages)}
                    className={`w-8 h-8 rounded-full text-sm font-medium transition-colors ${
                        page === totalPages 
                        ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' 
                        : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700'
                    }`}
                >
                    {totalPages}
                </button>
            )
        }

        return pages
    }

    return (
        <div className="flex items-center justify-center gap-2 py-4">
            <button 
                onClick={() => setPage(p => Math.max(1, p - 1))}
                disabled={page === 1}
                className="p-2 text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 disabled:opacity-30"
            >
                &lt;
            </button>
            
            <div className="flex items-center gap-1">
                {renderPageNumbers()}
            </div>

            <button 
                onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                disabled={page === totalPages}
                className="p-2 text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 disabled:opacity-30"
            >
                &gt;
            </button>
        </div>
    )
  }


  // Exportar TODOS os clientes da loja em .xlsx (Excel) — pedido MT 20/12.
  const handleExportClients = async () => {
    if (exporting) return
    setOptionsOpen(false)
    setExporting(true)
    try {
      const [XLSX, all] = await Promise.all([import('xlsx'), getAllClients(storeId)])
      const toDate = (d) => {
        if (!d) return null
        if (typeof d === 'string') { const dt = new Date(d.includes('T') ? d : d + 'T12:00:00'); return isNaN(dt) ? null : dt }
        if (d?.toDate) return d.toDate()
        if (d?.seconds) return new Date(d.seconds * 1000)
        return null
      }
      const rows = [...all]
        .sort((a,b) => String(a.name||'').localeCompare(String(b.name||''), 'pt-BR'))
        .map(c => ({
          'Código': c.code ?? '',
          'Nome': c.name || '',
          'CPF': c.cpf || '',
          'CNPJ': c.cnpj || '',
          'WhatsApp': c.whatsapp || '',
          'Telefone': c.phone || '',
          'Email': c.email || '',
          'CEP': c.cep || '',
          'Endereço': [c.address, c.number, c.complement].filter(Boolean).join(', '),
          'Bairro': c.neighborhood || '',
          'Cidade': c.city || '',
          'UF': c.state || '',
          'Nascimento': toDate(c.birthDate),
          'Ativo': (c.active ?? true) ? 'Sim' : 'Não',
          'Observações': c.notes || '',
        }))
      const ws = XLSX.utils.json_to_sheet(rows, { cellDates: true })
      ws['!cols'] = [
        { wch: 10 }, { wch: 34 }, { wch: 16 }, { wch: 20 }, { wch: 17 }, { wch: 17 },
        { wch: 28 }, { wch: 11 }, { wch: 36 }, { wch: 20 }, { wch: 22 }, { wch: 6 },
        { wch: 13 }, { wch: 8 }, { wch: 36 },
      ]
      const range = XLSX.utils.decode_range(ws['!ref'])
      for (let r = range.s.r + 1; r <= range.e.r; r++) {
        const cell = ws[XLSX.utils.encode_cell({ r, c: 12 })]
        if (cell) cell.z = 'dd/mm/yyyy'
      }
      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, ws, 'Clientes')
      const hoje = new Date()
      const pad = (n) => String(n).padStart(2, '0')
      XLSX.writeFile(wb, `clientes-${hoje.getFullYear()}-${pad(hoje.getMonth()+1)}-${pad(hoje.getDate())}.xlsx`)
    } catch (error) {
      console.error(error)
      alert('Erro ao exportar os clientes.')
    } finally {
      setExporting(false)
    }
  }

  return (
    <div>
      {/* Overlay para fechar menu ao clicar fora */}
      {openMenuId && (
        <div
          className="fixed inset-0 z-40"
          onClick={()=>{ setOpenMenuId(null); setMenuAnchor(null) }}
        ></div>
      )}

      {/* Menu de ações da linha (⋯) via PORTAL em document.body.
          Renderiza FORA da tabela/lista, com position:fixed e z-50, então
          nenhum overflow, scroll ou linha vizinha consegue cobrir ou cortar.
          A posição (menuAnchor) é calculada a partir do botão ao abrir. */}
      {menuAnchor && createPortal(
        <div
          className="fixed z-50 w-60 bg-white dark:bg-gray-800 rounded-md shadow-2xl border dark:border-gray-700 py-1 text-left"
          style={{ top: menuAnchor.top, left: menuAnchor.left }}
        >
          <button type="button" className="w-full px-4 py-2 text-left text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-2" onClick={()=> openHistory(menuAnchor.client)}>
            <span>🕘</span>
            <span>Historico</span>
          </button>
          {otherStores.length > 0 && (
          <button type="button" className="w-full px-4 py-2 text-left text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-2" onClick={()=> openSyncClient(menuAnchor.client)}>
            <span>🔁</span>
            <span>Sincronizar cliente</span>
          </button>
          )}
          {(isOwner || perms.clients?.edit) && (
          <button type="button" className="w-full px-4 py-2 text-left text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-2" onClick={()=> startEdit(menuAnchor.client)}>
            <span>✏️</span>
            <span>Editar</span>
          </button>
          )}
          {(isOwner || perms.clients?.delete) && (
          <button type="button" className="w-full px-4 py-2 text-left text-sm hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-2 text-red-600 dark:text-red-400" onClick={()=> openConfirmRemove(menuAnchor.client)}>
            <span>🗑️</span>
            <span>Remover cliente</span>
          </button>
          )}
        </div>,
        document.body
      )}

      {/* Caixinha com total de clientes (acima da pesquisa) */}
      <div className="bg-white dark:bg-gray-800 rounded-lg p-4 shadow mb-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-green-600 dark:text-green-400"><circle cx="12" cy="12" r="10"/><path d="M12 2a10 10 0 0 0-9.95 9.95l10 10a10 10 0 0 0 9.95-9.95z"/></svg>
          <span className="text-sm font-medium text-gray-700 dark:text-gray-300">Total de clientes</span>
        </div>
        <div className="text-right">
          <div className="text-xl font-bold text-gray-900 dark:text-white">{totalClientes}</div>
          <div className="text-xs text-gray-500 dark:text-gray-400">somente muda ao adicionar ou remover cliente</div>
        </div>
      </div>

      {/* Header */}
      <div className="bg-white dark:bg-gray-800 rounded-lg p-4 shadow mb-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
           {/* Esquerda: Pesquisa + Filtros */}
           <div className="flex items-center gap-2 flex-1 max-w-2xl">
              <div className="relative flex-1 max-w-md">
                 <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">🔍</span>
                 <input
                   value={query}
                   onChange={e=>setQuery(e.target.value)}
                   placeholder="Pesquisar nome, telefone..."
                   className="w-full pl-9 pr-3 py-2 border dark:border-gray-700 rounded-md text-sm bg-gray-50 dark:bg-gray-700 dark:text-white focus:bg-white dark:focus:bg-gray-600 focus:ring-1 focus:ring-green-500 outline-none"
                 />
              </div>
              <button 
                onClick={()=>setFilterOpen(true)} 
                className="px-4 py-2 bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200 rounded-md text-sm font-medium flex items-center gap-2"
              >
                <span>⚙️</span> Filtros
              </button>
           </div>

           {/* Direita: Opções + Novo */}
           <div className="flex items-center gap-3 flex-wrap justify-end">
              {PERSISTENT_CACHE_ENABLED && (
                <div className="flex items-center gap-2 flex-wrap justify-end">
                  {cacheSyncing || isCaching ? (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 text-[11px] font-medium">
                      <span className="inline-block h-3 w-3 rounded-full border-2 border-current border-t-transparent animate-spin"></span>
                      {cacheLoadedFromDisk ? 'Sincronizando…' : 'Baixando clientes…'}
                    </span>
                  ) : cacheLoadedFromDisk ? (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-green-50 dark:bg-green-900/30 text-green-700 dark:text-green-300 text-[11px] font-medium">
                      <span>●</span>
                      Cache local
                      {cacheLastUpdate && (
                        <span className="opacity-80 ml-0.5">
                          · Atualizado {cacheLastUpdate.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      )}
                    </span>
                  ) : cachedClients ? (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 text-[11px] font-medium">
                      <span>●</span>
                      Carregado
                    </span>
                  ) : null}

                  {PERSISTENT_CACHE_ENABLED && (
                    <button
                      onClick={handleClearAllPersistentCache}
                      disabled={cacheSyncing || isCaching}
                      title="Apaga todo o cache salvo no dispositivo e baixa tudo do zero (Limpar Cache)"
                      className="inline-flex items-center justify-center gap-1.5 px-2 py-1.5 sm:px-2.5 sm:py-1 rounded-md border border-red-200 dark:border-red-900/50 text-red-600 dark:text-red-300 bg-white dark:bg-gray-700 hover:bg-red-50 dark:hover:bg-red-900/20 text-[11px] font-medium disabled:opacity-60 disabled:cursor-not-allowed transition-colors shrink-0"
                    >
                      <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="shrink-0"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                      <span className="hidden sm:inline">Limpar Cache</span>
                    </button>
                  )}
                  {PERSISTENT_CACHE_ENABLED && (
                    <button
                      onClick={handleForceRefresh}
                      disabled={cacheSyncing || isCaching}
                      title="Forçar atualização do servidor (Atualizar)"
                      className="inline-flex items-center justify-center gap-1.5 px-2 py-1.5 sm:px-2.5 sm:py-1 rounded-md border border-gray-200 dark:border-gray-600 text-gray-600 dark:text-gray-300 bg-white dark:bg-gray-700 hover:bg-gray-100 dark:hover:bg-gray-600 text-[11px] font-medium disabled:opacity-60 disabled:cursor-not-allowed transition-colors shrink-0"
                    >
                      <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="shrink-0"><path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/></svg>
                      <span className="hidden sm:inline">Atualizar</span>
                    </button>
                  )}
                </div>
              )}

              {loading && (
                <div className="flex items-center gap-2 text-gray-500 dark:text-gray-300 text-sm">
                  <span className="inline-block h-4 w-4 rounded-full border-2 border-current border-t-transparent animate-spin"></span>
                  <span>Carregando…</span>
                </div>
              )}
              {/* Botão Opções: visível para dono e membros com permissão suficiente */}
              {(isOwner || perms.clients?.edit) && (
                <div className="relative z-20">
                  <button
                    onClick={() => setOptionsOpen(v => !v)}
                    className="inline-flex items-center gap-2 px-3 sm:px-4 py-2 border border-green-600 text-green-600 dark:text-green-400 dark:border-green-400 rounded-md text-sm font-medium hover:bg-green-50 dark:hover:bg-green-900/30"
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
                    <span className="hidden sm:inline">{exporting ? 'Exportando...' : 'Opções'}</span>
                  </button>
                  {optionsOpen && (
                    <>
                      <div className="fixed inset-0 z-10" onClick={() => setOptionsOpen(false)} />
                      <div className="absolute right-0 mt-2 w-72 rounded-lg border dark:border-gray-700 bg-white dark:bg-gray-800 shadow-xl z-30 py-1 text-sm overflow-hidden">
                        <button
                          onClick={openSyncModal}
                          className="w-full text-left px-3.5 py-2.5 hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-3"
                        >
                          <div className="w-8 h-8 rounded-md bg-green-100 dark:bg-green-900/40 text-green-700 dark:text-green-400 flex items-center justify-center shrink-0">
                            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 1l4 4-4 4"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><path d="M7 23l-4-4 4-4"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>
                          </div>
                          <div className="flex flex-col min-w-0">
                            <span className="font-medium text-gray-800 dark:text-gray-100">Sincronizar com outras lojas</span>
                            <span className="text-xs text-gray-500 dark:text-gray-400 truncate">Replica clientes em todas lojas do dono</span>
                          </div>
                        </button>
                        <div
                          className={`px-3.5 py-2.5 flex items-center justify-between gap-3 ${isOwner && !savingSyncClients ? 'hover:bg-gray-50 dark:hover:bg-gray-700 cursor-pointer' : 'opacity-70'}`}
                          onClick={handleToggleSyncClients}
                          title={isOwner ? 'Liga/desliga a sincronização de clientes desta loja com as outras lojas do dono' : 'Só o dono da loja pode mudar esta opção'}
                        >
                          <div className="flex flex-col min-w-0">
                            <span className="font-medium text-gray-800 dark:text-gray-100">Sincronizar clientes</span>
                            <span className="text-xs text-gray-500 dark:text-gray-400">Nesta loja: envia e recebe clientes</span>
                          </div>
                          {savingSyncClients ? <SaveSpinner /> : (
                            <div className={`w-9 h-5 shrink-0 flex items-center rounded-full p-0.5 duration-300 ease-in-out ${syncClientsEnabled ? 'bg-green-500' : 'bg-gray-300 dark:bg-gray-600'}`}>
                              <div className={`bg-white w-4 h-4 rounded-full shadow-md transform duration-300 ease-in-out ${syncClientsEnabled ? 'translate-x-4' : ''}`}></div>
                            </div>
                          )}
                        </div>
                        <div className="h-px bg-gray-100 dark:bg-gray-700 my-1" />
                        <button
                          onClick={() => { setOptionsOpen(false); setFilterOpen(true) }}
                          className="w-full text-left px-3.5 py-2 hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-3 text-gray-700 dark:text-gray-200"
                        >
                          <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/></svg>
                          Filtros avançados
                        </button>
                        <button
                          onClick={handleExportClients}
                          disabled={exporting}
                          className="w-full text-left px-3.5 py-2 hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-3 text-gray-700 dark:text-gray-200 disabled:opacity-60"
                        >
                          {exporting ? <SaveSpinner /> : (
                            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                          )}
                          {exporting ? 'Exportando...' : 'Exportar (Excel)'}
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}
              {(isOwner || perms.clients?.create) && (
              <button onClick={()=>setModalOpen(true)} className="px-4 py-2 bg-green-600 hover:bg-green-700 text-white rounded-md text-sm font-medium flex items-center gap-1">
                <span>+</span> Novo
              </button>
              )}
           </div>
        </div>
      </div>

      {/* Lista */}
      <div className="bg-white dark:bg-gray-800 rounded-lg shadow overflow-visible">
        {/* Cabeçalho (apenas desktop) */}
        <div className="hidden md:grid grid-cols-[1fr_6rem_5.5rem_3.5rem_1fr_12rem_6rem_2rem] gap-x-4 items-center px-4 py-3 text-sm text-gray-600 dark:text-gray-600 font-bold border-b dark:border-gray-700 bg-gray-50 dark:bg-gray-700/50">
          <div>Clientes ({totalResults})</div>
          <div>Código</div>
          <div className="text-center">Atualizado</div>
          <div className="text-center">Hora</div>
          <div className="text-center">Funcionário</div>
          <div className="text-left">Whatsapp</div>
          <div className="text-right">Status</div>
          <div></div>
        </div>

        {filtered.map((c, index) => {
          // Só abre para cima se estiver no final da lista E não for um dos primeiros itens (para não cortar no topo)
          const isLast = index >= 2 && index >= filtered.length - 2
          return (
          <React.Fragment key={c.id}>
            {/* Linha mobile: apenas código + nome */}
            <div
              className="md:hidden px-4 py-3 border-b dark:border-gray-700 last:border-0"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="text-sm font-medium flex items-center gap-2 truncate text-gray-800 dark:text-gray-100">
                  <span className="truncate">{c.name}</span>
                  {c.code ? (<span className="text-gray-500 text-xs shrink-0">#{c.code}</span>) : null}
                </div>
                
                <div className="relative">
                   <button
                     className="p-1 rounded-full hover:bg-gray-100 dark:hover:bg-gray-700 relative z-20"
                     onClick={(e)=> toggleRowMenu(e, c, isLast)}
                     aria-label="Ações do cliente"
                   >
                     <span className="text-gray-500 text-lg font-bold px-2">⋯</span>
                   </button>
                </div>
              </div>
            </div>

            {/* Linha desktop completa */}
            <div className="hidden md:grid grid-cols-[1fr_6rem_5.5rem_3.5rem_1fr_12rem_6rem_2rem] gap-x-4 items-center px-4 py-3 border-b dark:border-gray-700 last:border-0 hover:bg-gray-50 dark:hover:bg-gray-700/30 transition-colors">
              <div className="text-sm text-gray-800 dark:text-gray-200">
                <div className="uppercase">
                  {c.name}
                </div>
              </div>
              <div className="text-sm text-gray-500 dark:text-gray-400">
                {c.code || '-'}
              </div>
              <div className="text-center text-sm text-gray-500 dark:text-gray-400">
                {(() => {
                  if (!c.updatedAt) return '—';
                  const d = c.updatedAt.seconds ? new Date(c.updatedAt.seconds * 1000) : new Date(c.updatedAt);
                  return isNaN(d.getTime()) ? '—' : d.toLocaleDateString('pt-BR');
                })()}
              </div>
              <div className="text-center text-sm text-gray-500 dark:text-gray-400">
                {(() => {
                  if (!c.updatedAt) return '—';
                  const d = c.updatedAt.seconds ? new Date(c.updatedAt.seconds * 1000) : new Date(c.updatedAt);
                  return isNaN(d.getTime()) ? '—' : d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
                })()}
              </div>
              <div className="text-center text-sm text-gray-500 dark:text-gray-400 truncate px-2" title={c.lastEditedBy || c.createdBy || ''}>
                {c.lastEditedBy || c.createdBy || '—'}
              </div>
              <div className="text-left text-sm text-gray-500 dark:text-gray-400">
                {c.whatsapp ? (
                  (() => {
                    const raw = String(c.whatsapp || '')
                    const digits = raw.replace(/\D/g, '')
                    const withCountry = digits.startsWith('55') ? digits : `55${digits}`
                    const url = `https://wa.me/${withCountry}`
                    return (
                      <a
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-green-600 dark:text-green-400 hover:underline"
                        title="Abrir conversa no WhatsApp"
                        onClick={(e)=> e.stopPropagation()}
                      >
                        {c.whatsapp}
                      </a>
                    )
                  })()
                ) : (
                  (c.phone || '-')
                )}
              </div>
              <div className="text-right">
                <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${c.active !== false ? 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400' : 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400'}`}>
                  {c.active !== false ? 'Ativo' : 'Inativo'}
                </span>
              </div>
              <div className="relative text-right">
                   <button
                     className="p-1 rounded-full hover:bg-gray-100 dark:hover:bg-gray-700 relative z-20"
                     onClick={(e)=> toggleRowMenu(e, c, isLast)}
                     aria-label="Ações do cliente"
                   >
                     <span className="text-gray-500 text-lg font-bold px-2">⋯</span>
                   </button>
              </div>
            </div>
          </React.Fragment>
          )
        })}

        {/* Loading Skeleton */}
        {loading && (
          <div className="divide-y dark:divide-gray-700">
            {Array.from({length: 8}).map((_, i) => (
              <div key={`cli-sk-${i}`} className="px-4 py-3 animate-pulse">
                <div className="hidden md:grid grid-cols-[1fr_6rem_5.5rem_3.5rem_1fr_12rem_6rem_2rem] gap-x-4 items-center">
                  <div className="h-3 bg-gray-200 dark:bg-gray-700 rounded w-2/3"></div>
                  <div className="h-3 bg-gray-200 dark:bg-gray-700 rounded w-12"></div>
                  <div className="h-3 bg-gray-200 dark:bg-gray-700 rounded w-16 justify-self-center"></div>
                  <div className="h-3 bg-gray-200 dark:bg-gray-700 rounded w-10 justify-self-center"></div>
                  <div className="h-3 bg-gray-200 dark:bg-gray-700 rounded w-32"></div>
                  <div className="h-3 bg-gray-200 dark:bg-gray-700 rounded w-28"></div>
                  <div className="h-5 bg-gray-200 dark:bg-gray-700 rounded w-16 justify-self-end"></div>
                  <div className="h-5 w-5 bg-gray-200 dark:bg-gray-700 rounded-full justify-self-end"></div>
                </div>
                <div className="md:hidden flex items-center justify-between">
                  <div className="space-y-2 w-2/3">
                    <div className="h-3 bg-gray-200 dark:bg-gray-700 rounded w-3/4"></div>
                    <div className="h-3 bg-gray-200 dark:bg-gray-700 rounded w-1/2"></div>
                  </div>
                  <div className="h-6 w-6 bg-gray-200 dark:bg-gray-700 rounded-full"></div>
                </div>
              </div>
            ))}
          </div>
        )}
        
        {!loading && filtered.length === 0 && (
            <div className="p-8 text-center text-gray-500">
                Nenhum cliente encontrado.
            </div>
        )}
        
        {/* Paginação Numérica */}
        <Pagination />

      </div>

      {/* ================================================================= */}
      {/* Modal de Sincronização de Clientes entre lojas do DONO           */}
      {/* ================================================================= */}
      {syncOpen && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white dark:bg-gray-800 rounded-t-lg sm:rounded-lg shadow-2xl w-full max-w-lg max-h-[92vh] overflow-y-auto">
            <div className="flex items-start justify-between p-4 sm:p-5 border-b dark:border-gray-700 sticky top-0 bg-white dark:bg-gray-800 z-10 rounded-t-lg">
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-10 h-10 shrink-0 rounded-lg bg-gradient-to-br from-green-500 to-emerald-600 text-white flex items-center justify-center shadow-md">
                  <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 1l4 4-4 4"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><path d="M7 23l-4-4 4-4"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>
                </div>
                <div className="min-w-0">
                  <h3 className="text-lg font-bold text-gray-900 dark:text-white">Sincronizar Clientes</h3>
                  <p className="text-xs sm:text-sm text-gray-500 dark:text-gray-400 mt-0.5">
                    Replica os clientes desta loja nas outras lojas do mesmo dono. Nenhum cliente duplicado é criado.
                  </p>
                </div>
              </div>
              <button
                onClick={() => setSyncOpen(false)}
                disabled={syncState.running}
                className="p-1.5 -mr-1 rounded-md hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-500 dark:text-gray-300 disabled:opacity-50 shrink-0"
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </button>
            </div>

            <div className="p-4 sm:p-5 space-y-4">
              {/* Antes de iniciar */}
              {!syncState.running && !syncState.done && !syncState.error && (
                <>
                  <div className="flex items-start gap-3 p-3 rounded-lg border border-blue-100 bg-blue-50 dark:border-blue-900/50 dark:bg-blue-950/40">
                    <div className="w-8 h-8 rounded-md bg-white dark:bg-blue-900/60 text-blue-600 dark:text-blue-300 flex items-center justify-center shrink-0">
                      <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>
                    </div>
                    <div className="text-sm text-blue-900 dark:text-blue-200 leading-relaxed">
                      <div className="font-semibold mb-1">Como funciona?</div>
                      Cada cliente recebe um <b>ID ÚNICO separado</b> em cada loja — não há conflito de IDs. Se uma pessoa já existir na outra loja (mesmo CPF, CNPJ ou WhatsApp), o cadastro dela é atualizado e NÃO é duplicado.
                    </div>
                  </div>
                  <ul className="text-sm text-gray-700 dark:text-gray-300 space-y-2">
                    <li className="flex gap-2"><span className="text-green-600 dark:text-green-400">✓</span> Clientes novos aparecem em todas as lojas do dono automaticamente.</li>
                    <li className="flex gap-2"><span className="text-green-600 dark:text-green-400">✓</span> Cliente já existente é atualizado, nunca duplicado. Excluir continua sendo só nesta loja.</li>
                    <li className="flex gap-2"><span className="text-green-600 dark:text-green-400">✓</span> Pode levar alguns minutos dependendo da quantidade.</li>
                  </ul>
                </>
              )}

              {/* Em progresso */}
              {syncState.running && (
                <div className="space-y-4">
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <div className="text-sm font-medium text-gray-800 dark:text-gray-100 truncate">
                        {syncState.currentClientName || 'Processando...'}
                      </div>
                      <div className="text-xs font-semibold text-gray-500 dark:text-gray-400 shrink-0 ml-2">
                        {syncState.total > 0
                          ? `${Math.round((syncState.step / syncState.total) * 100)}%`
                          : '0%'}
                      </div>
                    </div>
                    <div className="h-2 w-full bg-gray-100 dark:bg-gray-700 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-green-500 to-emerald-500 transition-all duration-300"
                        style={{ width: `${syncState.total > 0 ? Math.min(100, Math.round((syncState.step / syncState.total) * 100)) : 0}%` }}
                      />
                    </div>
                    <div className="mt-2 text-xs text-gray-500 dark:text-gray-400">
                      {syncState.step.toLocaleString('pt-BR')} de {syncState.total.toLocaleString('pt-BR')} clientes
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs sm:text-sm">
                    <div className="p-2.5 rounded-md bg-green-50 dark:bg-green-900/30 border border-green-200 dark:border-green-900/60">
                      <div className="text-green-700 dark:text-green-400 font-semibold">{syncState.copied.toLocaleString('pt-BR')}</div>
                      <div className="text-green-700/80 dark:text-green-400/80">Copiados</div>
                    </div>
                    <div className="p-2.5 rounded-md bg-gray-50 dark:bg-gray-700/60 border border-gray-200 dark:border-gray-700">
                      <div className="text-gray-700 dark:text-gray-200 font-semibold">{(syncState.updated || 0).toLocaleString('pt-BR')}</div>
                      <div className="text-gray-700/80 dark:text-gray-300/80">Atualizados</div>
                    </div>
                  </div>
                </div>
              )}

              {/* Erro / mensagem informativa */}
              {syncState.error && !syncState.running && (
                <div className="flex items-start gap-3 p-3 rounded-lg border border-amber-200 bg-amber-50 dark:border-amber-900/60 dark:bg-amber-950/40">
                  <div className="w-8 h-8 rounded-md bg-white dark:bg-amber-900/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                  </div>
                  <div className="text-sm text-amber-900 dark:text-amber-200">{syncState.error}</div>
                </div>
              )}

              {/* Concluído com sucesso */}
              {syncState.done && !syncState.error && syncState.total > 0 && (
                <>
                  <div className="flex items-start gap-3 p-3 rounded-lg border border-green-200 bg-green-50 dark:border-green-900/50 dark:bg-green-950/30">
                    <div className="w-8 h-8 rounded-md bg-white dark:bg-green-900/60 text-green-600 dark:text-green-400 flex items-center justify-center shrink-0">
                      <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                    </div>
                    <div className="text-sm text-green-900 dark:text-green-200">
                      <div className="font-semibold mb-0.5">Sincronização concluída!</div>
                      <div className="text-green-800/90 dark:text-green-300/90">
                        {syncState.total.toLocaleString('pt-BR')} clientes verificados.
                      </div>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-xs sm:text-sm">
                    <div className="p-3 rounded-md bg-green-50 dark:bg-green-900/30 border border-green-200 dark:border-green-900/60 text-center">
                      <div className="text-green-700 dark:text-green-400 font-bold text-lg">{syncState.copied.toLocaleString('pt-BR')}</div>
                      <div className="text-green-700/80 dark:text-green-400/80 mt-0.5">Novos</div>
                    </div>
                    <div className="p-3 rounded-md bg-gray-50 dark:bg-gray-700/60 border border-gray-200 dark:border-gray-700 text-center">
                      <div className="text-gray-700 dark:text-gray-200 font-bold text-lg">{(syncState.updated || 0).toLocaleString('pt-BR')}</div>
                      <div className="text-gray-700/80 dark:text-gray-300/80 mt-0.5">Atualizados</div>
                    </div>
                    <div className="p-3 rounded-md bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-900/50 text-center">
                      <div className="text-red-700 dark:text-red-400 font-bold text-lg">{syncState.errors.toLocaleString('pt-BR')}</div>
                      <div className="text-red-700/80 dark:text-red-400/80 mt-0.5">Erros</div>
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Botões rodapé */}
            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 sm:gap-3 p-4 sm:p-5 border-t dark:border-gray-700 pt-3 sm:pt-4">
              <button
                onClick={() => setSyncOpen(false)}
                disabled={syncState.running}
                className="w-full sm:w-auto px-4 py-2.5 sm:py-2 rounded-md border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50 font-medium"
              >
                {syncState.done || syncState.error ? 'Fechar' : 'Cancelar'}
              </button>
              {(!syncState.running && !syncState.done && !syncState.error) && (
                <button
                  onClick={handleRunSyncAll}
                  className="w-full sm:w-auto px-4 py-2.5 sm:py-2 rounded-md bg-gradient-to-r from-green-600 to-emerald-600 text-white hover:from-green-700 hover:to-emerald-700 disabled:opacity-60 font-semibold shadow-md shadow-green-500/20"
                >
                  Iniciar sincronização
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* Modal de Sincronização INDIVIDUAL de cliente (1 cliente -> 1 loja) */}
      {/* ================================================================= */}
      {syncClientTarget && (
        <div className="fixed inset-0 bg-black/50 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white dark:bg-gray-800 rounded-t-lg sm:rounded-lg shadow-2xl w-full max-w-md max-h-[92vh] overflow-y-auto">
            <div className="px-4 py-3 border-b dark:border-gray-700 flex items-center justify-between">
              <h3 className="text-base font-bold text-gray-900 dark:text-white">Sincronizar cliente</h3>
              <button onClick={closeSyncClient} disabled={syncingClient} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 disabled:opacity-50">✕</button>
            </div>
            <div className="p-4 space-y-4">
              <div className="text-sm text-gray-600 dark:text-gray-300">
                Enviar <span className="font-semibold text-gray-900 dark:text-white">{syncClientTarget.name}</span> para outra loja do mesmo dono.
              </div>
              <div>
                <label className="text-xs text-gray-600 dark:text-gray-400">Loja de destino</label>
                <select
                  value={syncClientStoreId}
                  onChange={e => setSyncClientStoreId(e.target.value)}
                  disabled={syncingClient}
                  className="mt-1 w-full border dark:border-gray-600 rounded px-3 py-2 text-sm bg-white dark:bg-gray-700 dark:text-white focus:outline-none focus:ring-1 focus:ring-green-500 disabled:opacity-60"
                >
                  <option value="">Selecione a loja...</option>
                  {otherStores.map(s => (
                    <option key={s.id} value={s.id}>{s.name || s.id}{isClientSyncEnabled(s) ? '' : ' (sincronização desligada)'}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="px-4 py-3 border-t dark:border-gray-700 flex justify-end gap-2">
              <button
                onClick={closeSyncClient}
                disabled={syncingClient}
                className="px-3 py-2 border dark:border-gray-600 rounded text-sm hover:bg-gray-50 dark:hover:bg-gray-700 dark:text-gray-200 disabled:opacity-60"
              >
                Cancelar
              </button>
              <button
                onClick={runSyncClient}
                disabled={!syncClientStoreId || syncingClient}
                className="px-3 py-2 rounded text-sm bg-green-600 text-white hover:bg-green-700 disabled:opacity-60"
              >
                {syncingClient ? 'Sincronizando...' : 'Sincronizar'}
              </button>
            </div>
          </div>
        </div>
      )}

      <NewClientModal
        open={modalOpen}
        onClose={()=>{ lastModalCloseRef.current = { at: Date.now(), reason: 'cancel' }; clearDraft(); setModalOpen(false) }}
        storeId={storeId}
        user={user}
        saveDraft={saveDraft}
        initialValues={readDraft()}
        onSuccess={(newClient) => {
            lastModalCloseRef.current = { at: Date.now(), reason: 'saved' }
            clearDraft()
            setModalOpen(false)
            handleClientSave(newClient)
        }}
      />

      {editOpen && editingClient && (
        <NewClientModal
          open={editOpen}
          onClose={()=>{ lastModalCloseRef.current = { at: Date.now(), reason: 'cancel' }; clearEditDraft(); setEditOpen(false); setEditingClient(null) }}
          storeId={storeId}
          isEdit={true}
          client={editingClient}
          initialValues={readEditDraft()?.formData}
          saveDraft={(form) => saveEditDraft(editingClient, form)}
          user={user}
          onSuccess={(updatedClient) => {
              lastModalCloseRef.current = { at: Date.now(), reason: 'saved' }
              clearEditDraft()
              setEditOpen(false)
              setEditingClient(null)
              handleClientSave(updatedClient)
          }}
        />
      )}

      {/* Modal Filtros */}
      <ClientsFilterModal
        open={filterOpen}
        onClose={()=>setFilterOpen(false)}
        initialFilters={filters}
        onApply={setFilters}
      />

      {historyOpen && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-gray-800 rounded-lg w-full max-w-4xl shadow-xl max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b dark:border-gray-700 flex items-start justify-between gap-4">
              <div>
                <h3 className="text-lg font-bold text-gray-900 dark:text-white">Historico do cliente</h3>
                <p className="text-sm text-gray-500 dark:text-gray-400">
                  {historyClient?.name || 'Cliente'} - compras em vendas e O.S
                </p>
              </div>
              <button
                type="button"
                onClick={closeHistory}
                className="px-3 py-1.5 rounded border border-gray-200 dark:border-gray-600 text-sm text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700"
              >
                Fechar
              </button>
            </div>

            <div className="p-5 overflow-auto">
              {historyLoading ? (
                <div className="py-12 text-center text-gray-500 dark:text-gray-400">Carregando historico...</div>
              ) : historyItems.length === 0 ? (
                <div className="py-12 text-center text-gray-500 dark:text-gray-400">
                  Nenhuma compra encontrada para este cliente.
                </div>
              ) : (
                <div className="space-y-3">
                  {historyItems.map(item => {
                    const isSale = item.type === 'sale'
                    const primaryDate = item.createdAt || item.updatedAt || item.dateIn
                    return (
                      <div key={item.id} className="rounded-lg border border-gray-200 dark:border-gray-700 p-4 bg-gray-50 dark:bg-gray-900/20">
                        <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-3">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${isSale ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' : 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300'}`}>
                                {isSale ? 'Venda' : 'O.S'}
                              </span>
                              <span className="text-sm font-semibold text-gray-900 dark:text-white">
                                {item.number || 'Sem numero'}
                              </span>
                              {item.status ? (
                                <span className="text-xs text-gray-500 dark:text-gray-400">
                                  Status: {item.status}
                                </span>
                              ) : null}
                            </div>
                            <div className="text-sm text-gray-600 dark:text-gray-300">
                              Data: {formatDateTime(primaryDate)}
                            </div>
                            <div className="text-sm text-gray-600 dark:text-gray-300">
                              {isSale ? `Vendedor: ${item.attendant || '—'}` : `Atendente: ${item.attendant || '—'} | Tecnico: ${item.technician || '—'}`}
                            </div>
                            <div className="text-sm text-gray-600 dark:text-gray-300">
                              {isSale ? `Itens: ${item.productsCount}` : `Produtos: ${item.productsCount} | Servicos: ${item.servicesCount}`}
                            </div>
                          </div>
                          <div className="text-left md:text-right">
                            <div className="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400">Total</div>
                            <div className="text-lg font-bold text-gray-900 dark:text-white">
                              {Number(item.total || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                            </div>
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal Confirmação Remoção */}
      {confirmRemoveOpen && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-gray-800 rounded-lg p-6 max-w-sm w-full shadow-xl">
            <h3 className="text-lg font-bold mb-2 dark:text-white">Remover Cliente</h3>
            <p className="text-gray-600 dark:text-gray-300 mb-6">
              Tem certeza que deseja remover <b>{confirmRemoveClient?.name}</b>?
            </p>
            <div className="flex justify-end gap-3">
              <button 
                onClick={()=>setConfirmRemoveOpen(false)}
                className="px-4 py-2 text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700 rounded"
                disabled={savingAction}
              >
                Cancelar
              </button>
              <button 
                onClick={confirmRemove}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded flex items-center gap-2"
                disabled={savingAction}
              >
                {savingAction && <SaveSpinner />}{savingAction ? 'Removendo...' : 'Remover'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
