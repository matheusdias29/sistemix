import React, { useMemo, useState, useEffect, useRef } from 'react'
import { getProductsByPage, searchProductsByPage, getTotalProductsCount, getTotalActiveProductsCount, updateProduct, addProduct, removeProduct, getAllProducts, getActiveProducts, getAvailableProductReference, syncUnifiedStockAcrossStores, findEquivalentProductInList, adjustProductStockTransactionally, getProductsPageCursor, searchProductsCursor } from '../services/products'
import NewProductModal, { ensureSupplierInStore } from './NewProductModal'
import { listenCategories, updateCategory, addCategory, removeCategory } from '../services/categories'
import NewCategoryModal from './NewCategoryModal'
import { listenSuppliers, updateSupplier, addSupplier, removeSupplier } from '../services/suppliers'
import NewSupplierModal from './NewSupplierModal'
import ProductsFilterModal from './ProductsFilterModal'
import SaveSpinner from './SaveSpinner'
import PrettyCheckbox from './PrettyCheckbox'
import ProductLabelsPage from './ProductLabelsPage'
import { listenOrders } from '../services/orders'
import { recordStockMovement, listenStockMovementsByStore } from '../services/stockMovements'
import StockMovementsModal, { getMovementReasonLabel, formatMovementDate } from './StockMovementsModal'
import { getStoreById, listStoresByOwner, updateStore, listenStore } from '../services/stores'
import { collection, query as firestoreQuery, where, getDocs, doc, getDoc } from 'firebase/firestore'
import { db } from '../lib/firebase'
import { applyProductsPatchesToDiskCache, getStockTextColorClass, getStockDotClass } from '../lib/datacache'

// ===========================================================================
// CONFIGURAÇÃO CENTRAL DE CACHE PERSISTENTE (PRODUTOS)
// ===========================================================================
// Para VOLTAR ao comportamento original (cache só em memória, sem disco):
// 1. Mude a linha abaixo para: false
// 2. Salve o arquivo. Fim! Nenhuma outra alteração é necessária.
const PERSISTENT_CACHE_ENABLED = false

// Versão de schema do cache: altere este número SEMPRE que mudar a estrutura.
// Qualquer cache com VERSÃO DIFERENTE é APAGADO automaticamente no boot.
// Atual p/ 4: Simplificação — SEMPRE baixa TUDO (ativos + inativos) no primeiro boot
// (usuário pediu: nao queria ficar sincronizando toda hora por causa do on-demand).
const CACHE_SCHEMA_VERSION = 4
const CACHE_TTL_MS = 60 * 60 * 1000 // 1 hora
const LOCALSTORAGE_MAX_BYTES = 4 * 1024 * 1024 // 4 MB

// Chave única por (USUÁRIO + loja) — evita cache compartilhado entre contas/lojas
const cacheKey = (storeId, userId) => `sistemix:products:u${String(userId || 'anon')}:s${String(storeId || 'default')}`

// Helper GLOBAL para limpar TODO o cache de produtos de um usuário (usado no logout / troca de conta)
const PRODUCT_CACHE_KEY_REGEX = /^sistemix:products:u([^:]+):s(.+)$/
export const clearAllProductsCacheForUser = async (userId) => {
  const uid = String(userId || 'anon')
  try {
    const keysToRemove = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (!k) continue
      if (k.startsWith(`sistemix:products:u${uid}:`)) keysToRemove.push(k)
      if (k.startsWith('sistemix:products:') && !k.includes(':u')) keysToRemove.push(k)
    }
    keysToRemove.forEach(k => localStorage.removeItem(k))
  } catch {}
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
            const matchOld = k.startsWith('sistemix:products:') && !k.includes(':u')
            const matchUid = k.startsWith(`sistemix:products:u${uid}:`)
            if (matchOld || matchUid) cursor.delete()
            cursor.continue()
          }
        } catch {}
      }
    }
  } catch {}
  console.log(`[Produtos] Cache de produtos limpo para usuário ${uid} (logout / troca de conta).`)
  return true
}

const clearOneProductsCache = async (storeId, userId) => {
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

// Wrapper de Storage: localStorage < 4MB → IndexedDB fallback (inline, SEM lib)
let __idbPromise = null
const openIDB = () => {
  if (__idbPromise) return __idbPromise
  __idbPromise = new Promise((resolve, reject) => {
    try {
      const req = indexedDB.open('sistemix_cache', 1)
      req.onupgradeneeded = () => { try { req.result.createObjectStore('kv') } catch {} }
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
      try {
        const tx = db.transaction('kv', 'readonly')
        const req = tx.objectStore('kv').get(key)
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
      } catch (e) { reject(e) }
    })
  } catch { return null }
}
const idbSet = async (key, value) => {
  try {
    const db = await openIDB()
    return new Promise((resolve, reject) => {
      try {
        const tx = db.transaction('kv', 'readwrite')
        tx.objectStore('kv').put(value, key)
        tx.oncomplete = () => resolve(true)
        tx.onerror = () => reject(tx.error)
      } catch (e) { reject(e) }
    })
  } catch { return false }
}
const storageGet = async (key) => {
  if (typeof window === 'undefined') return null
  try {
    const raw = localStorage.getItem(key)
    if (raw != null) {
      try { return JSON.parse(raw) } catch {}
    }
  } catch {}
  try { return await idbGet(key) } catch { return null }
}
const storageSet = async (key, value) => {
  if (typeof window === 'undefined') return false
  try {
    const serialized = JSON.stringify(value)
    if (serialized.length <= LOCALSTORAGE_MAX_BYTES * 2) {
      try { localStorage.setItem(key, serialized); return true } catch {}
    }
  } catch {}
  return await idbSet(key, value)
}

export default function ProductsPage({ storeId, addNewSignal, user }){
  const isOwner = !user?.memberId
  const perms = user?.permissions || {}

  const tabs = useMemo(() => {
    const t = [
      { key: 'produto', label: 'Produto' },
      { key: 'categorias', label: 'Categorias' },
      { key: 'movestoque', label: 'Movimento De Estoque' },
      { key: 'fornecedores', label: 'Fornecedores' },
    ]
    if (isOwner) return t
    return t.filter(item => {
      if (item.key === 'categorias') return true
      if (item.key === 'movestoque') return perms.products?.edit || perms.products?.create
      if (item.key === 'fornecedores') return perms.suppliers?.view
      return true
    })
  }, [isOwner, perms])

  const [tab, setTab] = useState('produto')
  const [products, setProducts] = useState([])
  const [selected, setSelected] = useState(() => new Set())
  const [query, setQuery] = useState('')
  const [viewMode, setViewMode] = useState(() => {
    if (typeof window !== 'undefined') return localStorage.getItem('sistemix_view_mode') || 'list'
    return 'list'
  })

  useEffect(() => {
    if (typeof window !== 'undefined') localStorage.setItem('sistemix_view_mode', viewMode)
  }, [viewMode])

  // Pagination & Smart Cache
  const PAGE_SIZE = 50
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(false)
  const [totalResults, setTotalResults] = useState(0)
  const [cachedProducts, setCachedProducts] = useState(null)
  const [isCaching, setIsCaching] = useState(false)

  // --- Paginação por cursor (espelha Clients) ---
  // Usada APENAS em modo cursor (sem busca, sem filtro avançado). Em modo
  // "download total" (filtro avançado ativo) o cache cheio assume e estes
  // cursores não são consultados.
  const cursorStackRef = useRef([])   // cursorStack[p] = startAfter p/ VAI p/ página p+1
  const pageDataRef = useRef({})      // pageData[p] = array dos produtos da página p (back instantâneo)
  const searchCursorRef = useRef(null) // cursor da página atual da busca (nome/barcode)
  const loadContextRef = useRef(null) // chave do contexto p/ qual os cursores são válidos
  const [cursorHasMore, setCursorHasMore] = useState(false)

  // --- NOVO: Smart Cache Persistente (igual clientes) ---
  const uid = user?.id || user?.uid || user?.memberId || 'anon'
  const prevContextRef = useRef(null) // {storeId, uid} — para invalidar ao trocar
  const [cacheForceMissNonce, setCacheForceMissNonce] = useState(0)
  const [cacheLoadedFromDisk, setCacheLoadedFromDisk] = useState(false)
  const [cacheSyncing, setCacheSyncing] = useState(false)
  const [cacheLastUpdate, setCacheLastUpdate] = useState(null)
  const [cacheIncludesInactive, setCacheIncludesInactive] = useState(true) // true = SEMPRE baixa todos (ativos + inativos). Simplificação pedido usuário: parar de sincronizar toda hora.

  // Refs para evitar que o useEffect de on-demand (baixar inativos) dispare
  // no PRIMEIRO CARREGAMENTO / REMONTAGEM DO COMPONENTE:
  //   - cacheIncludesInactive inicial = false (padrao)
  //   - activeFilters.filterInactive pode já vir TRUE (se usuário marcou antes
  //     e salvou o filtro como padrão, ou defaults do modal setados cedo demais)
  // Sem esses refs, ele baixaria TUDO (incluindo inativos) ANTES de ler o disco!
  const prevFilterInactiveRef = useRef(false) // ultimo valor valido apos boot
  const bootFinishedRef = useRef(false) // seta true apos boot (B) terminar (HIT ou MISS)

  // ============================================================
  // HELPER: SALVA CACHE ATUALIZADO NO DISCO (IMEDIATAMENTE APÓS CRUD)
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

  // Handler: forçar atualização
  const handleForceRefresh = () => {
    setCacheForceMissNonce(n => n + 1)
    setCachedProducts(null)
    setIsCaching(false)
    setCacheLoadedFromDisk(false)
    // Boot sempre baixa TODOS (ativos + inativos).
    setCacheIncludesInactive(true)
  }

  // Handler: limpar TUDO do disco + reset
  const handleClearAllPersistentCache = async () => {
    try { await clearOneProductsCache(storeId, uid) } catch {}
    setCacheForceMissNonce(n => n + 1)
    setCachedProducts(null)
    setIsCaching(false)
    setCacheLoadedFromDisk(false)
    setCacheLastUpdate(null)
    setCacheIncludesInactive(true)
    console.log(`[Produtos] Cache persistente apagado manualmente (loja=${storeId}, uid=${uid}).`)
  }

  // Função de refresh: baixa (SÓ ATIVOS por padrão OU TODOS se includeInactive=true),
  // valida integridade, salva no disco.
  //
  // ESTRATÉGIA SMART CACHE (igual Clientes):
  //   - includeInactive=false (DEFAULT, BOOT e refresh comum): baixa SOMENTE ativos
  //     (getActiveProducts — baixa tudo cursor 1k + filtra local active!==false).
  //     Usuário quase nunca consulta inativos → economia de leitura.
  //   - includeInactive=true (on-demand): usuário EXPLICITAMENTE marcou filterInactive=true
  //     nos filtros → baixa TUDO e salva includesInactive=true. Nas próximas, o filtro
  //     inativo já vem do disco, instantâneo.
  const refreshCacheFromServer = async (silent, knownTotal, includeInactive) => {
    const includeAll = includeInactive === true
    if (!storeId) return
    try {
      if (!silent) setIsCaching(true)
      setCacheSyncing(true)

      // 0) Escolhe a contagem CERTA e a função de download CERTA
      let totalCountServer = typeof knownTotal === 'number' ? knownTotal : null
      if (totalCountServer === null) {
        try {
          totalCountServer = includeAll
            ? await getTotalProductsCount(storeId)
            : await getTotalActiveProductsCount(storeId)
        } catch { totalCountServer = null }
      }

      const all = includeAll
        ? await getAllProducts(storeId)           // TODOS (incluindo inativos explicitamente marcados)
        : await getActiveProducts(storeId)        // SÓ ATIVOS (active === undefined / true)
      const savedAt = Date.now()
      const downloaded = all.length

      // 1) Validação de INTEGRIDADE: se sabemos o total real do servidor
      if (typeof totalCountServer === 'number' && downloaded < totalCountServer * 0.995) {
        const pct = Math.round((downloaded / totalCountServer) * 100)
        console.warn(`[Produtos] Cache incompleto! Downloaded=${downloaded} vs ServerTotal=${totalCountServer} (${pct}%). includeAll=${includeAll}. Tentando 2x...`)
        const all2 = includeAll ? await getAllProducts(storeId) : await getActiveProducts(storeId)
        if (all2.length >= downloaded && all2.length >= totalCountServer * 0.995) {
          const cacheEntry = {
            schemaVersion: CACHE_SCHEMA_VERSION,
            data: all2,
            savedAt,
            totalCount: totalCountServer,
            includesInactive: includeAll,
          }
          await storageSet(cacheKey(storeId, uid), cacheEntry)
          setCachedProducts(all2)
          setTotalResults(all2.length)
          setCacheLastUpdate(new Date(savedAt))
          setCacheIncludesInactive(includeAll)
          console.log(`[Produtos] 2ª tentativa OK: ${all2.length} produtos (includeAll=${includeAll}). Salvando cache (schema=${CACHE_SCHEMA_VERSION}, includesInactive=${includeAll}).`)
        } else {
          const best = all2.length > downloaded ? all2 : all
          setCachedProducts(best)
          setTotalResults(best.length)
          setCacheLastUpdate(new Date(savedAt))
          setCacheIncludesInactive(includeAll)
          console.warn(`[Produtos] Ainda incompleto. Mostrando ${best.length} em memória, SEM salvar.`)
        }
        return
      }

      // 2) Cache íntegro → salva normalmente
      const cacheEntry = {
        schemaVersion: CACHE_SCHEMA_VERSION,
        data: all,
        savedAt,
        totalCount: typeof totalCountServer === 'number' ? totalCountServer : downloaded,
        includesInactive: includeAll,
      }
      await storageSet(cacheKey(storeId, uid), cacheEntry)
      setCachedProducts(all)
      setTotalResults(all.length)
      setCacheLastUpdate(new Date(savedAt))
      setCacheIncludesInactive(includeAll)
      if (typeof totalCountServer === 'number') {
        console.log(`[Produtos] Cache salvo: ${downloaded}/${totalCountServer} (schema=${CACHE_SCHEMA_VERSION}, includesInactive=${includeAll}).`)
      } else {
        console.log(`[Produtos] Cache salvo: ${downloaded} (schema=${CACHE_SCHEMA_VERSION}, includesInactive=${includeAll}).`)
      }
    } catch (err) {
      console.error('Erro ao recarregar cache de produtos:', err)
    } finally {
      setIsCaching(false)
      setCacheSyncing(false)
    }
  }

  const [showFilters, setShowFilters] = useState(false)
  const [activeFilters, setActiveFilters] = useState({})

  // Filtros avançados exigem a loja inteira em memória → força download total.
  // (o status ativo/inativo é "básico" e entra no modo cursor, não conta aqui)
  const ADVANCED_FILTER_KEYS = ['categoryId', 'supplier', 'origin', 'ncm', 'cest', 'validityStart', 'validityEnd', 'lowStock', 'noStock']
  const hasAdvancedFilter = ADVANCED_FILTER_KEYS.some(k => activeFilters[k] !== undefined && activeFilters[k] !== null && activeFilters[k] !== '')
  // Resolvidos NO SERVIDOR (índices próprios) → não baixam a loja inteira:
  //   categoria  → índice storeId+categoryId+nameLower (igualdade)
  //   ncm / cest → índice storeId+<campo>+nameLower (busca por PREFIXO)
  // Só os demais avançados (fornecedor/origem/validade/estoque) exigem download.
  const SERVER_FILTER_KEYS = ['categoryId', 'ncm', 'cest']
  const hasSearchQuery = !!(query && query.trim().length > 0)
  const needsFullDownload = hasSearchQuery || ADVANCED_FILTER_KEYS
    .filter(k => !SERVER_FILTER_KEYS.includes(k))
    .some(k => activeFilters[k] !== undefined && activeFilters[k] !== null && activeFilters[k] !== '')
  const hasAnyStatusFilter = !!(activeFilters.filterActive !== undefined || activeFilters.filterInactive !== undefined)

  const [modalOpen, setModalOpen] = useState(false)
  const [editModalOpen, setEditModalOpen] = useState(false)
  const [editingProduct, setEditingProduct] = useState(null)
  const [syncingProduct, setSyncingProduct] = useState(null)
  const BULK_SYNC_KEY = '__bulk_sync__'
  // Mobile: controle de sanfona por linha (produtos abertos)
  const [mobileOpenRows, setMobileOpenRows] = useState(() => new Set())
  // Grade com ícones: controle de sanfona para exibir precificações por card
  const [gridOpenRows, setGridOpenRows] = useState(() => new Set())
  const [openMenuId, setOpenMenuId] = useState(null)
  const [menuPos, setMenuPos] = useState({ top: 0, left: 0 })
  const [stockModalOpen, setStockModalOpen] = useState(false)
  const [stockTargetProduct, setStockTargetProduct] = useState(null)
  const [selectedVarIdx, setSelectedVarIdx] = useState(0)
  const [stockType, setStockType] = useState('entrada')
  const [stockQty, setStockQty] = useState('0')
  const [stockDesc, setStockDesc] = useState('')
  const [savingAction, setSavingAction] = useState(false)
  const [confirmRemoveOpen, setConfirmRemoveOpen] = useState(false)
  const [confirmRemoveProduct, setConfirmRemoveProduct] = useState(null)
  const [showPermissionModal, setShowPermissionModal] = useState(false)
  const [reservedOpen, setReservedOpen] = useState(false)
  const [reservedProduct, setReservedProduct] = useState(null)
  
  // Estado para feedback de sincronização (substitui alerts)
  const [syncFeedback, setSyncFeedback] = useState({ 
    open: false, 
    loading: false, 
    logs: [], 
    finished: false,
    successCount: 0,
    errorCount: 0,
    processedCount: 0,
    totalCount: 0,
    mode: 'single'
  })

  // Modal de Confirmação de Match
  const [syncConfirm, setSyncConfirm] = useState({
    open: false,
    source: null,
    target: null,
    targetCategoryName: '',
    storeName: '',
    resolver: null
  })

  const requestSyncConfirmation = (source, target, targetCategoryName, storeName) => {
    return new Promise((resolve) => {
      setSyncConfirm({
        open: true,
        source,
        target,
        targetCategoryName,
        storeName,
        resolver: resolve
      })
    })
  }

  const handleConfirmSync = (result) => {
    if (syncConfirm.resolver) {
      syncConfirm.resolver(result)
    }
    setSyncConfirm(prev => ({ ...prev, open: false, resolver: null }))
  }

  const buildSyncedVariations = (variationsData, stockData) => {
    if (!Array.isArray(variationsData) || variationsData.length === 0) return variationsData
    return variationsData.map(variation => ({
      ...variation,
      stock: Number(stockData.stock ?? 0),
      stockInitial: Number(stockData.stockInitial ?? 0),
      stockMin: Number(stockData.stockMin ?? 0)
    }))
  }

  const appendSyncLog = (message) => {
    setSyncFeedback(prev => ({
      ...prev,
      logs: [...prev.logs, message]
    }))
  }

  const resolveSourceSupplierFull = async (supplierName, addLog = null) => {
    const cleanSupplier = String(supplierName || '').trim()
    if (!cleanSupplier) return null

    let sourceSupplierFull = suppliers.find(s => s.name === cleanSupplier)
    if (!sourceSupplierFull) {
      sourceSupplierFull = suppliers.find(s => String(s?.name || '').toLowerCase() === cleanSupplier.toLowerCase())
    }

    if (!sourceSupplierFull) {
      try {
        const supCol = collection(db, 'suppliers')
        const sourceSupQuery = firestoreQuery(supCol, where('storeId', '==', storeId), where('name', '==', cleanSupplier))
        const sourceSupSnap = await getDocs(sourceSupQuery)
        if (!sourceSupSnap.empty) {
          sourceSupplierFull = sourceSupSnap.docs[0].data()
        }
      } catch (error) {
        if (addLog) {
          addLog(`Aviso ao buscar fornecedor da origem: ${error.message}`)
        }
      }
    }

    return sourceSupplierFull || { name: cleanSupplier }
  }

  const resolveTargetCategoryId = async (sourceCategory, targetStoreId, addLog = null) => {
    if (!sourceCategory) return null

    const catCol = collection(db, 'categories')
    const catQuery = firestoreQuery(catCol, where('storeId', '==', targetStoreId), where('name', '==', sourceCategory.name))
    const catSnap = await getDocs(catQuery)

    if (!catSnap.empty) {
      return catSnap.docs[0].id
    }

    const targetCategoryId = await addCategory({ name: sourceCategory.name, active: true }, targetStoreId)
    if (addLog) {
      addLog(`Categoria "${sourceCategory.name}" criada.`)
    }
    return targetCategoryId
  }

  const findTargetProductInStore = async (product, activeRootId, targetStoreId, addLog = null) => {
    const prodCol = collection(db, 'products')
    let targetProduct = null

    if (activeRootId) {
      if (addLog) addLog('Buscando por ID global...')
      const qRoot = firestoreQuery(prodCol, where('storeId', '==', targetStoreId), where('rootId', '==', activeRootId))
      const snapRoot = await getDocs(qRoot)
      if (!snapRoot.empty) {
        targetProduct = { id: snapRoot.docs[0].id, ...snapRoot.docs[0].data() }
        if (addLog) addLog('Produto encontrado pelo ID global.')
      }
    }

    if (!targetProduct && product.reference && String(product.reference).trim()) {
      const refToSearch = String(product.reference).trim()
      if (addLog) addLog(`Buscando por código (fallback): "${refToSearch}"`)
      const qRef = firestoreQuery(prodCol, where('storeId', '==', targetStoreId), where('reference', '==', refToSearch))
      const snapRef = await getDocs(qRef)
      if (!snapRef.empty) {
        targetProduct = { id: snapRef.docs[0].id, ...snapRef.docs[0].data() }
        if (addLog) addLog('Produto encontrado pelo código.')
      }
    }

    if (!targetProduct && product.name) {
      if (addLog) addLog(`Buscando por nome (fallback): "${product.name}"`)
      const qName = firestoreQuery(prodCol, where('storeId', '==', targetStoreId), where('name', '==', product.name))
      const snapName = await getDocs(qName)
      if (!snapName.empty) {
        targetProduct = { id: snapName.docs[0].id, ...snapName.docs[0].data() }
        if (addLog) addLog('Produto encontrado pelo nome.')
      }
    }

    return targetProduct
  }

  const getCategoryNameById = async (categoryId) => {
    if (!categoryId) return 'Sem Categoria'
    try {
      const catDocRef = doc(db, 'categories', categoryId)
      const catDocSnap = await getDoc(catDocRef)
      if (catDocSnap.exists()) {
        return catDocSnap.data().name || 'Sem Categoria'
      }
    } catch (error) {
      console.error('Erro ao carregar categoria da loja destino:', error)
    }
    return 'Sem Categoria'
  }

  const syncProductToPartnerStores = async ({ product, otherStores, addLog, askConfirmation = true }) => {
    let activeRootId = product.rootId
    if (!activeRootId) {
      activeRootId = crypto.randomUUID()
      await updateProduct(product.id, { rootId: activeRootId })
      addLog('Gerado ID único de sincronização.')
    }

    const sourceCategory = categories.find(c => c.id === product.categoryId)
    const sourceSupplierFull = await resolveSourceSupplierFull(product.supplier || '', addLog)
    const sourceStockData = {
      stock: Number(product.stock ?? 0),
      stockInitial: Number(product.stockInitial ?? 0),
      stockMin: Number(product.stockMin ?? 0)
    }

    let syncedStores = 0
    let failedStores = 0

    for (const store of otherStores) {
      try {
        addLog('--------------------------------')
        addLog(`Processando loja: ${store.name || store.id}...`)

        const targetCategoryId = await resolveTargetCategoryId(sourceCategory, store.id, addLog)

        if (sourceSupplierFull) {
          await ensureSupplierInStore(sourceSupplierFull, store.id)
        }

        let targetProduct = await findTargetProductInStore(product, activeRootId, store.id, addLog)

        if (targetProduct && askConfirmation) {
          const targetCategoryName = await getCategoryNameById(targetProduct.categoryId)
          const confirmed = await requestSyncConfirmation(product, targetProduct, targetCategoryName, store.name)
          if (!confirmed) {
            addLog('Conflito confirmado pelo usuário. Vou criar uma cópia com outro código.')
            targetProduct = null
          }
        }

        const dataToSync = { ...product, rootId: activeRootId }
        delete dataToSync.id
        delete dataToSync.storeId
        delete dataToSync.createdAt
        delete dataToSync.updatedAt
        delete dataToSync.lastEditedBy

        dataToSync.storeId = store.id
        dataToSync.categoryId = targetCategoryId
        dataToSync.lastEditedBy = user?.name || 'Sincronização Manual'

        if (targetProduct) {
          dataToSync.createdBy = targetProduct.createdBy

          if (targetProduct.reference) {
            dataToSync.reference = targetProduct.reference
          }

          if (syncStockTogether) {
            dataToSync.stock = sourceStockData.stock
            dataToSync.stockInitial = sourceStockData.stockInitial
            dataToSync.stockMin = sourceStockData.stockMin
            dataToSync.variationsData = buildSyncedVariations(dataToSync.variationsData, sourceStockData)
          } else {
            dataToSync.stock = Number(targetProduct.stock ?? 0)
            dataToSync.stockInitial = Number(targetProduct.stockInitial ?? 0)
            dataToSync.stockMin = Number(targetProduct.stockMin ?? 0)
            dataToSync.variationsData = buildSyncedVariations(dataToSync.variationsData, targetProduct)
          }

          await updateProduct(targetProduct.id, dataToSync)
          addLog(`Produto ATUALIZADO com sucesso${syncStockTogether ? ' e com estoque sincronizado' : ''}.`)
        } else {
          dataToSync.createdBy = user?.name || 'Sincronização Manual'

          if (dataToSync.reference) {
            const desiredReference = dataToSync.reference
            const availableReference = await getAvailableProductReference(store.id, desiredReference)
            if (availableReference !== desiredReference) {
              dataToSync.reference = availableReference
              addLog(`Conflito de código resolvido. Novo código na loja destino: "${availableReference}".`)
            }
          }

          if (syncStockTogether) {
            dataToSync.stock = sourceStockData.stock
            dataToSync.stockInitial = sourceStockData.stockInitial
            dataToSync.stockMin = sourceStockData.stockMin
            dataToSync.variationsData = buildSyncedVariations(dataToSync.variationsData, sourceStockData)
          } else {
            dataToSync.stock = 0
            dataToSync.stockInitial = 0
            dataToSync.variationsData = buildSyncedVariations(dataToSync.variationsData, {
              stock: 0,
              stockInitial: 0,
              stockMin: Number(dataToSync.stockMin ?? 0)
            })
          }

          await addProduct(dataToSync, store.id)
          addLog(`Produto CRIADO com sucesso${syncStockTogether ? ' e com estoque sincronizado' : ''}.`)
        }

        syncedStores += 1
      } catch (errStore) {
        failedStores += 1
        console.error(`Erro na loja ${store.id}:`, errStore)
        addLog(`ERRO na loja ${store.name}: ${errStore.message}`)
      }
    }

    return { syncedStores, failedStores, activeRootId }
  }

  const [gridCols, setGridCols] = useState(null)
  const [showExtras, setShowExtras] = useState(true)

  useEffect(() => {
    function handleResize() {
      const w = window.innerWidth
      const canViewCost = isOwner || perms.products?.viewCost
      if (w < 768) {
        setGridCols(null) // mobile default via class
        setShowExtras(false)
      } else {
        // Desktop/Tablet - Show columns with more espaço para o nome do produto
        // Checkbox | Produto | Custo (Condicional) | Código | Atualizado | Hora | Funcionário | Preço | Estoque | Status | Actions
        // Aumenta largura do Produto e compacta Código/Atualizado/Hora
        if (canViewCost) {
           setGridCols('1.5rem minmax(0, 2fr) 6rem 4.75rem 4.5rem 3rem minmax(0, 0.8fr) 8rem 5rem 5.5rem 2rem')
        } else {
           setGridCols('1.5rem minmax(0, 2fr) 4.75rem 4.5rem 3rem minmax(0, 0.8fr) 8rem 5rem 5.5rem 2rem')
        }
        setShowExtras(true)
      }
    }
    handleResize()
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [isOwner, perms.products?.viewCost])

  const [movementsModalOpen, setMovementsModalOpen] = useState(false)
  const [movementsTargetProduct, setMovementsTargetProduct] = useState(null)
  const [allOrders, setAllOrders] = useState([])

  // Aba "Movimento De Estoque": todas as movimentações de estoque da loja
  const [storeMovements, setStoreMovements] = useState([])
  const [storeMovementsLoading, setStoreMovementsLoading] = useState(false)
  const [movementsSearch, setMovementsSearch] = useState('')
  const [movementsTypeFilter, setMovementsTypeFilter] = useState('all')

  useEffect(() => {
    if (tab !== 'movestoque' || !storeId) return
    setStoreMovementsLoading(true)
    const unsub = listenStockMovementsByStore(storeId, (items) => {
      setStoreMovements(items)
      setStoreMovementsLoading(false)
    })
    return () => unsub && unsub()
  }, [tab, storeId])

  const filteredStoreMovements = useMemo(() => {
    const term = movementsSearch.trim().toLowerCase()
    return storeMovements.filter((m) => {
      if (movementsTypeFilter !== 'all' && m.type !== movementsTypeFilter) return false
      if (!term) return true
      return (
        String(m.productName || '').toLowerCase().includes(term) ||
        String(m.description || '').toLowerCase().includes(term) ||
        String(m.referenceNumber || '').toLowerCase().includes(term) ||
        String(m.userName || '').toLowerCase().includes(term)
      )
    })
  }, [storeMovements, movementsSearch, movementsTypeFilter])

  // Categorias
  const [categories, setCategories] = useState([])
  const [catSelected, setCatSelected] = useState(() => new Set())
  const [catShowActive, setCatShowActive] = useState(true)
  const [catShowInactive, setCatShowInactive] = useState(false)
  const [catModalOpen, setCatModalOpen] = useState(false)
  const [catEditOpen, setCatEditOpen] = useState(false)
  const [editingCategory, setEditingCategory] = useState(null)
  const [confirmRemoveCategoryOpen, setConfirmRemoveCategoryOpen] = useState(false)
  const [confirmBulkRemoveCategoriesOpen, setConfirmBulkRemoveCategoriesOpen] = useState(false)
  const [categoryToRemove, setCategoryToRemove] = useState(null)

  // Fornecedores
  const [suppliers, setSuppliers] = useState([])
  const [supplierModalOpen, setSupplierModalOpen] = useState(false)
  const [supplierEditOpen, setSupplierEditOpen] = useState(false)
  const [editingSupplier, setEditingSupplier] = useState(null)
  const [supSelected, setSupSelected] = useState(() => new Set())
  const [supplierMenuId, setSupplierMenuId] = useState(null)
  const [confirmRemoveSupplierOpen, setConfirmRemoveSupplierOpen] = useState(false)
  const [confirmBulkRemoveSuppliersOpen, setConfirmBulkRemoveSuppliersOpen] = useState(false)
  const [supplierToRemove, setSupplierToRemove] = useState(null)
  
  // Sincronização
  const [syncProducts, setSyncProducts] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('sistemix_sync_products') === 'true'
    }
    return false
  })
  const [syncStockTogether, setSyncStockTogether] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('sistemix_sync_stock_together') === 'true'
    }
    return false
  })
  const [stockSyncModal, setStockSyncModal] = useState({
    open: false,
    loading: false,
    phase: 'idle',
    logs: [],
    missingItems: [],
    processedCount: 0,
    totalCount: 0,
    successCount: 0,
    errorCount: 0,
    sourceStoreName: '',
    partnerStoreNames: []
  })

  useEffect(() => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('sistemix_sync_products', String(syncProducts))
    }
  }, [syncProducts])

  useEffect(() => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('sistemix_sync_stock_together', String(syncStockTogether))
    }
  }, [syncStockTogether])

  const appendStockSyncLog = (message) => {
    setStockSyncModal(prev => ({
      ...prev,
      logs: [...prev.logs, message]
    }))
  }

  const closeStockSyncModal = () => {
    if (stockSyncModal.loading) return
    setStockSyncModal({
      open: false,
      loading: false,
      phase: 'idle',
      logs: [],
      missingItems: [],
      processedCount: 0,
      totalCount: 0,
      successCount: 0,
      errorCount: 0,
      sourceStoreName: '',
      partnerStoreNames: []
    })
  }

  // Opções menu — um botão Opções INDIVIDUAL por aba (pedido MT 20/12):
  // Produto usa optionsOpen; Categorias e Fornecedores têm estado próprio,
  // nunca compartilhado entre abas.
  const [optionsOpen, setOptionsOpen] = useState(false)
  const [catOptionsOpen, setCatOptionsOpen] = useState(false)
  const [supOptionsOpen, setSupOptionsOpen] = useState(false)
  const [showLabelsScreen, setShowLabelsScreen] = useState(false)
  const [categoryMenuId, setCategoryMenuId] = useState(null)
  const [pricingModalOpen, setPricingModalOpen] = useState(false)
  const [reportOpen, setReportOpen] = useState(false)
  const [reportFormat, setReportFormat] = useState('A4')
  const reportContentRef = useRef(null)

  const initialReportFilters = {
    status: 'all',     // 'all' | 'active' | 'inactive'
    categoryId: null,  // id categoria | null = todas
    supplier: null,    // nome fornecedor | null = todos
    stock: 'all',      // 'all' | 'with' | 'none'
    promo: 'all',      // 'all' | 'yes' | 'no'
    search: '',        // texto busca por nome/ref
  }
  const [reportFilters, setReportFilters] = useState(initialReportFilters)
  const setRf = (patch) => setReportFilters(prev => ({ ...prev, ...patch }))
  const resetReportFilters = () => setReportFilters(initialReportFilters)
  const [pricingConfig, setPricingConfig] = useState({ groups: [] })
  const [activePricingGroupIdx, setActivePricingGroupIdx] = useState(0)
  const [bulkCategory, setBulkCategory] = useState(null)
  const [bulkModalOpen, setBulkModalOpen] = useState(false)
  const [bulkType, setBulkType] = useState('add')
  const [bulkField, setBulkField] = useState('sale') // 'sale' | 'cost'
  const [bulkAmount, setBulkAmount] = useState('')
  const [bulkPercent, setBulkPercent] = useState('')
  const [bulkSaving, setBulkSaving] = useState(false)
  const [bulkReviewOpen, setBulkReviewOpen] = useState(false)
  const [bulkCandidateIds, setBulkCandidateIds] = useState([])
  const [bulkSelectedIds, setBulkSelectedIds] = useState(() => new Set())
  const [bulkSelectedSlots, setBulkSelectedSlots] = useState([true, true, true, true, true])
  const [bulkConfig, setBulkConfig] = useState(null)
  const [bulkReviewQuery, setBulkReviewQuery] = useState('')
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false)
  const [bulkFeaturedOpen, setBulkFeaturedOpen] = useState(false)
  const [bulkFeaturedAction, setBulkFeaturedAction] = useState('on') // 'on' | 'off' | 'off-all'
  const [bulkFeaturedLoading, setBulkFeaturedLoading] = useState(false)

  const openReport = async () => {
    setOptionsOpen(false)
    resetReportFilters()
    setReportOpen(true)
    if (!storeId) return
    if (cachedProducts || isCaching) return
    try {
      setIsCaching(true)
      const all = await getAllProducts(storeId)
      setCachedProducts(all)
      if (!query.trim()) setTotalResults(all.length)
    } catch (err) {
      console.error(err)
    } finally {
      setIsCaching(false)
    }
  }

  const categoriesById = useMemo(() => {
    const out = {}
    ;(categories || []).forEach(c => { if (c?.id) out[c.id] = c.name || '' })
    return out
  }, [categories])

  const uniqueSuppliers = useMemo(() => {
    const s = new Set()
    ;(cachedProducts || []).forEach(p => {
      const v = String(p?.supplier || '').trim()
      if (v) s.add(v)
    })
    return [...s].sort((a, b) => a.localeCompare(b, 'pt-BR'))
  }, [cachedProducts])

  const reportProducts = useMemo(() => {
    const list = (cachedProducts && cachedProducts.length) ? cachedProducts : []
    const { status, categoryId, supplier, stock, promo, search } = reportFilters
    const q = String(search || '').trim().toLowerCase()
    const filtered = list.filter(p => {
      // 1) Status
      const isActive = p?.active !== false
      if (status === 'active' && !isActive) return false
      if (status === 'inactive' && isActive) return false
      // 2) Categoria
      if (categoryId && p?.categoryId !== categoryId) return false
      // 3) Fornecedor
      if (supplier && String(p?.supplier || '').trim() !== supplier) return false
      // 4) Estoque
      const stk = Number(p?.stock || 0)
      if (stock === 'with' && !(stk > 0)) return false
      if (stock === 'none' && !(stk <= 0)) return false
      // 5) Promoção
      const hasPromo = p?.promoPrice != null && !isNaN(Number(p.promoPrice))
      if (promo === 'yes' && !hasPromo) return false
      if (promo === 'no' && hasPromo) return false
      // 6) Busca por nome / referência / código / barras
      if (q) {
        const hay = [
          p?.name,
          p?.reference,
          p?.code,
          p?.barcode,
          p?.id
        ].map(x => String(x || '').toLowerCase()).join(' ')
        if (!hay.includes(q)) return false
      }
      return true
    })
    return [...filtered].sort((a, b) => String(a?.name || '').localeCompare(String(b?.name || ''), 'pt-BR'))
  }, [cachedProducts, reportFilters])

  const reportSummary = useMemo(() => {
    const total = reportProducts.length
    const active = reportProducts.filter(p => p?.active !== false).length
    const inactive = total - active
    const withStock = reportProducts.filter(p => Number(p?.stock || 0) > 0).length
    const noStock = total - withStock
    const stockCost = reportProducts.reduce((sum, p) => sum + (Number(p?.cost || 0) * Math.max(0, Number(p?.stock || 0))), 0)
    const stockSaleValue = reportProducts.reduce((sum, p) => sum + (Number(p?.salePrice ?? p?.priceMin ?? 0) * Math.max(0, Number(p?.stock || 0))), 0)
    return { total, active, inactive, withStock, noStock, stockCost, stockSaleValue }
  }, [reportProducts])

  const money = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

  const handlePrintReport = () => {
    const content = reportContentRef.current
    if (!content) return

    const iframe = document.createElement('iframe')
    iframe.style.position = 'fixed'
    iframe.style.right = '0'
    iframe.style.bottom = '0'
    iframe.style.width = '0'
    iframe.style.height = '0'
    iframe.style.border = '0'
    document.body.appendChild(iframe)

    const docRef = iframe.contentWindow.document
    const isThermal = String(reportFormat || '').startsWith('Térmica')
    const thermalWidth = String(reportFormat || '').includes('58') ? '58mm' : '80mm'
    const width = isThermal ? thermalWidth : '210mm'

    const printStyles = `
      @page { size: ${isThermal ? `${thermalWidth} auto` : 'A4'}; margin: ${isThermal ? '0' : '10mm'}; }
      body { font-family: Arial, sans-serif; color: #000; margin: 0; padding: 0; }
      .sheet { width: ${width}; margin: 0 auto; }
      h1 { font-size: 18px; margin: 0 0 6px 0; }
      .subtitle { font-size: 12px; color: #444; margin-bottom: 10px; }
      .meta { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 10px; }
      .chip { border: 1px solid #e5e7eb; border-radius: 10px; padding: 8px; font-size: 12px; }
      .chip strong { display: block; font-size: 13px; margin-top: 2px; }
      table { width: 100%; border-collapse: collapse; table-layout: fixed; }
      th, td { border: 1px solid #e5e7eb; padding: 6px; font-size: 11px; vertical-align: top; word-break: break-word; }
      th { background: #f3f4f6; text-align: left; }
      .right { text-align: right; white-space: nowrap; }
      .center { text-align: center; }
      .status { font-weight: 700; }
      .status.active { color: #15803d; }
      .status.inactive { color: #b91c1c; }
    `

    docRef.open()
    docRef.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width,initial-scale=1" />
          <title>Relatório de Produtos</title>
          <style>${printStyles}</style>
        </head>
        <body>
          <div class="sheet">
            ${content.innerHTML}
          </div>
          <script>
            var __didPrint = false;
            function __tryPrint(){ if(__didPrint) return; __didPrint = true; try{window.focus()}catch(e){} try{window.print()}catch(e){} }
            window.onload = function(){ setTimeout(__tryPrint, 300) };
            setTimeout(__tryPrint, 1200);
            window.onafterprint = function(){ setTimeout(function(){ try{ if(window.frameElement) window.frameElement.remove() }catch(e){} }, 50) };
          </script>
        </body>
      </html>
    `)
    docRef.close()
    iframe.contentWindow.focus()
  }

  useEffect(() => {
    // Categories and Suppliers (Listeners)
    const unsubCat = listenCategories(items => setCategories(items), storeId)
    const unsubSup = listenSuppliers(items => setSuppliers(items), storeId)
    return () => {
      unsubCat && unsubCat()
      unsubSup && unsubSup()
    }
  }, [storeId])

  // Load and subscribe Pricing Config (store-level)
  useEffect(() => {
    if (!storeId) return
    const unsub = listenStore(storeId, (store) => {
      const cfg = store?.pricingConfig
      if (cfg && Array.isArray(cfg.groups)) {
        setPricingConfig({ groups: cfg.groups })
      } else {
        setPricingConfig({ groups: [] })
      }
      if (typeof store?.syncStockTogether === 'boolean') {
        setSyncStockTogether(store.syncStockTogether)
      }
      setActivePricingGroupIdx(0)
    })
    return () => { unsub && unsub() }
  }, [storeId])

  const handleToggleSyncStockTogether = async () => {
    const nextValue = !syncStockTogether
    setSyncStockTogether(nextValue)
    setOptionsOpen(false)

    try {
      const currentStore = await getStoreById(storeId)
      if (!currentStore?.ownerId) {
        throw new Error('Loja atual sem proprietário vinculado.')
      }

      const stores = await listStoresByOwner(currentStore.ownerId)
      await Promise.all(stores.map(store => updateStore(store.id, { syncStockTogether: nextValue })))
    } catch (error) {
      console.error('Erro ao salvar configuração de sincronização de estoque:', error)
      setSyncStockTogether(!nextValue)
      alert(`Não foi possível salvar a sincronização de estoque: ${error.message}`)
    }
  }

  const handleRunStockSync = async () => {
    if (!syncStockTogether || stockSyncModal.loading) return

    setOptionsOpen(false)
    setStockSyncModal({
      open: true,
      loading: true,
      phase: 'validating',
      logs: ['Iniciando validação completa dos itens de estoque entre as lojas...'],
      missingItems: [],
      processedCount: 0,
      totalCount: 0,
      successCount: 0,
      errorCount: 0,
      sourceStoreName: '',
      partnerStoreNames: []
    })

    try {
      const currentStore = await getStoreById(storeId)
      if (!currentStore?.ownerId) {
        throw new Error('Loja atual sem proprietário vinculado.')
      }

      const allStores = await listStoresByOwner(currentStore.ownerId)
      const otherStores = allStores.filter(store => store.id !== storeId)

      if (otherStores.length === 0) {
        setStockSyncModal(prev => ({
          ...prev,
          loading: false,
          phase: 'error',
          logs: [...prev.logs, 'Nenhuma loja parceira encontrada para sincronização de estoque.'],
          errorCount: 1,
          sourceStoreName: currentStore.name || 'Loja atual',
          partnerStoreNames: []
        }))
        return
      }

      setStockSyncModal(prev => ({
        ...prev,
        sourceStoreName: currentStore.name || 'Loja atual',
        partnerStoreNames: otherStores.map(store => store.name || store.id)
      }))

      appendStockSyncLog(`Loja de origem: ${currentStore.name || 'Loja atual'}.`)
      appendStockSyncLog(`Lojas parceiras encontradas: ${otherStores.map(store => store.name || store.id).join(', ')}.`)

      const sourceProducts = await getAllProducts(storeId)
      const partnerInventories = await Promise.all(
        otherStores.map(async store => ({
          store,
          products: await getAllProducts(store.id)
        }))
      )

      const missingItems = []
      const sourceName = currentStore.name || 'Loja atual'

      for (const { store, products: targetProducts } of partnerInventories) {
        const targetName = store.name || store.id

        sourceProducts.forEach(product => {
          const found = findEquivalentProductInList(product, targetProducts)
          if (!found) {
            missingItems.push({
              storeName: targetName,
              direction: 'missing_in_partner',
              productName: product.name || 'Produto sem nome',
              reference: String(product.reference || '').trim() || '-'
            })
          }
        })

        targetProducts.forEach(product => {
          const found = findEquivalentProductInList(product, sourceProducts)
          if (!found) {
            missingItems.push({
              storeName: sourceName,
              direction: 'missing_in_source',
              productName: product.name || 'Produto sem nome',
              reference: String(product.reference || '').trim() || '-',
              extraStoreName: targetName
            })
          }
        })
      }

      if (missingItems.length > 0) {
        appendStockSyncLog('Validação interrompida: existem itens ausentes entre as lojas.')
        setStockSyncModal(prev => ({
          ...prev,
          loading: false,
          phase: 'validation_failed',
          missingItems,
          errorCount: missingItems.length
        }))
        return
      }

      appendStockSyncLog('Validação concluída com sucesso. Todos os itens existem nas lojas envolvidas.')
      appendStockSyncLog('Iniciando sincronização automática dos níveis de estoque...')

      let processedCount = 0
      let successCount = 0
      let errorCount = 0
      const totalCount = sourceProducts.length

      setStockSyncModal(prev => ({
        ...prev,
        phase: 'syncing',
        totalCount
      }))

      await Promise.allSettled(
        sourceProducts.map(async (product, index) => {
          const label = `[${index + 1}/${totalCount}] ${product.name || 'Produto sem nome'}`
          try {
            appendStockSyncLog(`${label}: sincronizando saldo...`)
            await syncUnifiedStockAcrossStores(product, storeId, {
              stock: Number(product.stock ?? 0),
              stockInitial: Number(product.stockInitial ?? 0),
              stockMin: Number(product.stockMin ?? 0),
              variationsData: Array.isArray(product.variationsData) ? product.variationsData : []
            })
            successCount += 1
            appendStockSyncLog(`${label}: sincronizado com sucesso.`)
          } catch (error) {
            errorCount += 1
            appendStockSyncLog(`${label}: falha ao sincronizar. ${error.message}`)
          } finally {
            processedCount += 1
            setStockSyncModal(prev => ({
              ...prev,
              processedCount,
              successCount,
              errorCount
            }))
          }
        })
      )

      setStockSyncModal(prev => ({
        ...prev,
        loading: false,
        phase: errorCount > 0 ? 'done_with_errors' : 'done',
        logs: [
          ...prev.logs,
          errorCount > 0
            ? `Sincronização concluída com falhas. ${successCount} item(ns) sincronizado(s) e ${errorCount} com erro.`
            : `Sincronização concluída com sucesso. ${successCount} item(ns) com estoque alinhado entre as lojas.`
        ]
      }))
    } catch (error) {
      console.error('Erro ao sincronizar estoque:', error)
      setStockSyncModal(prev => ({
        ...prev,
        loading: false,
        phase: 'error',
        errorCount: Math.max(prev.errorCount, 1),
        logs: [...prev.logs, `Erro fatal: ${error.message}`]
      }))
    }
  }
  // ==========================================================================
  // NOVA LÓGICA DE CACHE (igual ClientesPage)
  // ==========================================================================

  // (A) Invalidação por troca de loja / troca de usuário (sempre apaga cache do contexto anterior)
  useEffect(() => {
    const prev = prevContextRef.current
    const cur = { storeId: String(storeId || ''), uid: String(uid || '') }
    if (prev && (prev.storeId !== cur.storeId || prev.uid !== cur.uid)) {
      console.log(`[Produtos] Contexto mudou (${prev.storeId}/${prev.uid} → ${cur.storeId}/${cur.uid}). Resetando TUDO + apagando cache anterior.`)
      // Apaga cache da LOJA/USUÁRIO ANTERIORES (evita mistura de dados!)
      try { clearOneProductsCache(prev.storeId, prev.uid).catch(() => {}) } catch {}
      setCachedProducts(null)
      setProducts([])
      setIsCaching(false)
      setCacheLoadedFromDisk(false)
      setCacheSyncing(false)
      setCacheLastUpdate(null)
      setCacheIncludesInactive(true) // Troca contexto: sempre baixa tudo primeiro.
      setPage(1)
      setQuery('')
      // Reseta refs de proteção on-demand para o NOVO contexto (nova loja/usuario)
      bootFinishedRef.current = false
      prevFilterInactiveRef.current = false
    }
    prevContextRef.current = cur
  }, [storeId, uid])

  // (B) BOOT PRINCIPAL: LER DISCO PRIMEIRO (0ms), depois servidor (background)
  //
  // CORREÇÃO CRÍTICA: ProductsPage é DESMONTADO quando usuário navega para outra
  // página (Clientes/Vendas/Início/etc) e REMONTADO ao voltar.
  // ANTES: Ordem era: 1) AWAIT getTotalActiveProductsCount (servidor ~200-500ms)
  //                        → 2) storageGet (disco 0ms).
  //                   Resultado: ao voltar da outra página, usuário via "Carregando..."
  //                   durante ~300ms até o cache ser lido do disco.
  // AGORA:  Ordem é: 1) LER DISCO PRIMEIRO e EXIBIR NA TELA (0ms → UI instantânea)
  //                   2) EM PARALELO: consultar servidor para contagem e background sync
  //                   (em segundo plano, sem bloquear a UI).
  useEffect(() => {
    if (!storeId) return
    let cancelled = false

    if (!PERSISTENT_CACHE_ENABLED) {
      // --- MODO MEMÓRIA (atual) ---
      // O boot de dados agora é delegado a dois efeitos dedicados:
      //   · cursor (sem filtro avançado) → o useEffect de load() baixa a 1ª página
      //   · download total (filtro avançado) → o efeito híbrido abaixo
      // Este efeito não baixa nada em memória, evitando fetch duplicado.
      return
    }

    // --- CACHE PERSISTENTE ---
    const boot = async () => {
      if (cachedProducts || isCaching) return

      // ============================================================
      // 0) LER DISCO PRIMEIRO (0ms!) — FAZEMOS ISSO ANTES DE TUDO,
      //    ATÉ ANTES DE DEFINIR isCaching=true!
      //
      //    ESTRATÉGIA DE ECONOMIA TOTAL (solicitação do usuário):
      //    SE existe um cache VÁLIDO (schema certo + array de dados),
      //    NÓS EXIBIMOS NA TELA IMEDIATAMENTE E NÃO FAZEMOS NENHUMA
      //    CHAMADA AO FIRESTORE (nem getCountFromServer, nem getDocs).
      //
      //    SÓ CHAMAMOS O SERVIDOR SE (condições EXPLÍCITAS):
      //      a) Cache não existe / vazio / schema antigo (MISS)
      //      b) Cache tem MAIS DE 1 HORA (TTL total expirado) → baixa tudo
      //      c) Cache tem ENTRE 10 MIN E 1 HORA → chama getCountFromServer
      //         (0 reads cobrados, mas gasta 1 requisição) para CHECAR se
      //         contagem mudou > 1%. Só baixa tudo se mudou muito.
      //      d) Usuário clicou no botão 🔄 Atualizar (cacheForceMissNonce > 0)
      // ============================================================
      const key = cacheKey(storeId, uid)
      let hit = null
      try { hit = await storageGet(key) } catch (e) { hit = null; console.warn('[Produtos] storageGet falhou:', e) }

      const now = Date.now()
      const ageMs = hit ? (now - Number(hit?.savedAt || 0)) : Infinity
      const dataLen = Array.isArray(hit?.data) ? hit.data.length : 0
      const hasSchemaVersion = typeof hit?.schemaVersion === 'number'
      const schemaValid = hasSchemaVersion && hit.schemaVersion === CACHE_SCHEMA_VERSION
      // Pedido usuário: SEMPRE baixa TUDO (incluindo inativos) para parar de sincronizar toda hora
      const hitIncludesInactive = true
      const discoTemDadosValidos = (hit && Array.isArray(hit.data) && schemaValid)

      // ====================================================================
      // CASO 1: DISCO VÁLIDO (schema bate).
      // → Mostramos NA TELA AGORA.
      // → SÓ consulta servidor SE tiver >= 10 minutos OU force miss.
      // ====================================================================
      if (discoTemDadosValidos) {
        const ageMin = Math.round(ageMs / 60000)
        const fresh10m = ageMs < 10 * 60 * 1000  // <10min: NÃO FAZ NENHUMA CHAMADA!
        const expired1h = ageMs >= CACHE_TTL_MS // >=1h: expirado → baixa tudo

        // ✅ EXIBE NA TELA AGORA (0ms). NÃO setamos isCaching=true em
        //    nenhum momento desse fluxo → "Carregando..." NUNCA APARECE!
        console.log(`[Produtos] ✅ DISCO VÁLIDO: ${dataLen} produtos, salvo há ${ageMin}min (schema=${hit.schemaVersion}, includesInactive=${hitIncludesInactive}). Exibindo NA HORA.`)
        if (!cancelled) {
          setCachedProducts(hit.data)
          setTotalResults(dataLen)
          setCacheLastUpdate(new Date(Number(hit.savedAt)))
          setCacheLoadedFromDisk(true)
          setCacheIncludesInactive(true)
          setIsCaching(false)
        }
        // Boot (B) CASO 1 concluído: marca como finalizado.
        bootFinishedRef.current = true
        prevFilterInactiveRef.current = !!(activeFilters?.filterInactive === true)

        // Force miss = botão 🔄 Atualizar. SEMPRE baixa do servidor (TODOS).
        if (cacheForceMissNonce > 0) {
          console.log(`[Produtos] Forçando refresh via botão (nonce=${cacheForceMissNonce}). Apagando cache + baixando TODOS (incluindo inativos)...`)
          try { await clearOneProductsCache(storeId, uid) } catch {}
          setCachedProducts(null)
          setIsCaching(true)
          setCacheSyncing(true)
          setCacheLoadedFromDisk(false)
          setCacheIncludesInactive(true)
          const totalServer = await getTotalProductsCount(storeId).catch(() => null)
          await refreshCacheFromServer(true, totalServer, true)
          return
        }

        // Regra ECONÔMICA: < 10 min → ZERO requisições ao servidor!
        if (fresh10m) {
          console.log(`[Produtos] ⏱️ Cache tem ${ageMin}min (<10min). NENHUMA CHAMADA AO FIRESTORE (economia total!)`)
          return
        }

        // ============================================================
        // Chegamos aqui: cache tem ENTRE 10 min e 1h OU >=1h.
        // Nesse caso SIM, fazemos 1 requisição leve (getCountFromServer)
        // para checar se contagem mudou, e só baixa tudo se realmente precisa.
        // ============================================================
        if (expired1h) {
          console.log(`[Produtos] ⏰ Cache TEM MAIS DE 1 HORA (TTL expirado). Baixando TODOS do servidor...`)
          setCacheSyncing(true)
          setIsCaching(true)
          let totalServer = null
          try { totalServer = await getTotalProductsCount(storeId) } catch {}
          await refreshCacheFromServer(true, totalServer, true)
          return
        }

        // Entre 10 e 60 minutos: chama getCount TOTAL (leve) para ver se mudou >1%
        setCacheSyncing(true)
        let totalServer = null
        try {
          totalServer = await getTotalProductsCount(storeId)
          console.log(`[Produtos] Checagem 10min: servidor=${totalServer}, disco=${dataLen}.`)
        } catch (e) {
          console.warn('[Produtos] Erro pegando contagem do servidor 10min:', e)
          setCacheSyncing(false)
          return
        }

        const serverChanged = typeof totalServer === 'number' && Math.abs(totalServer - dataLen) > Math.max(3, dataLen * 0.01)
        if (serverChanged) {
          console.log(`[Produtos] ⚠️ Contagem mudou > 1%. Atualizando cache em background (TODOS os produtos)...`)
          setIsCaching(true)
          await refreshCacheFromServer(true, totalServer, true)
        } else {
          console.log(`[Produtos] ✔️ Contagem igual no servidor. Tudo atualizado, sem download!`)
          setCacheSyncing(false)
        }
        return
      }

      // ====================================================================
      // CASO 2: MISS (sem cache / cache inválido / schema diferente)
      // → Baixamos TUDO do servidor (ativos + inativos) de primeira
      //    (pedido do usuário: "deixe baixar os inativos mesmo, pelo menos funciona")
      // ====================================================================
      setIsCaching(true)
      setCacheLoadedFromDisk(false)
      setCacheIncludesInactive(true)
      const reasonMiss = !hit ? 'cache vazio / nunca carregou antes' :
                         (!Array.isArray(hit.data)) ? 'data não é array (corrompido)' :
                         `schema INVALIDO (esperado=${CACHE_SCHEMA_VERSION}, atual=${hasSchemaVersion ? hit.schemaVersion : 'ausente'})`
      console.log(`[Produtos] MISS: ${reasonMiss}. Baixando TODOS (ativos + inativos) do servidor...`)
      if (hit) { try { await clearOneProductsCache(storeId, uid) } catch {} }
      setCacheSyncing(true)
      let totalServer = null
      try { totalServer = await getTotalProductsCount(storeId) } catch {}
      await refreshCacheFromServer(true, totalServer, true)
      // Boot (B) CASO 2 concluído: marca como finalizado.
      bootFinishedRef.current = true
      prevFilterInactiveRef.current = !!(activeFilters?.filterInactive === true)
    }
    boot().catch(err => console.error('[Produtos] BOOT falhou:', err)).finally(() => {
      if (!cancelled) { setIsCaching(false); setCacheSyncing(false) }
    })
    return () => { cancelled = true }
  }, [storeId, uid, cacheForceMissNonce])

  // ==========================================================================
  // (C) DOWNLOAD ON-DEMAND INATIVOS — DESATIVADO (sempre baixa tudo no boot).
  // Pedido do usuário: "deixe baixar os inativos mesmo, pelo menos funciona".
  // Evita ficar "sincronizando toda hora" ao mudar de página.
  // ==========================================================================
  useEffect(() => {
    // DESATIVADO. Todos os produtos (incluindo inativos) são baixados no
    // boot principal (B). Nenhum download on-demand é necessário.
  }, [])

  // ==========================================================================
  // FIM NOVA LÓGICA
  // ==========================================================================

  useEffect(() => {
    let isMounted = true

    // Chave do contexto p/ o qual a pilha de cursores é válida. Se mudo
    // (trocar loja / busca / status), reinicio os cursores ANTES de buscar,
    // para não caminhar com cursor velho (dados errados).
    const fActive = activeFilters.filterActive ?? true
    const fInactive = activeFilters.filterInactive ?? false
    const fCat = activeFilters.categoryId ?? null
    const fNcm = activeFilters.ncm ?? null
    const fCest = activeFilters.cest ?? null
    const ctxKey = `${storeId}|${query}|${fActive}|${fInactive}|${fCat}|${fNcm}|${fCest}`
    if (loadContextRef.current !== ctxKey) {
      cursorStackRef.current = [null]
      pageDataRef.current = {}
      searchCursorRef.current = null
      setCursorHasMore(false)
      loadContextRef.current = ctxKey
    }

    // Parâmetro de status p/ o modo cursor:
    // · SEM botão de status apertado → null (mostra todos) → usa o índice
    //   existente storeId+nameLower (nunca falha por falta de índice).
    // · Ativo / Inativo → true / false → usa índice composto storeId+active+nameLower.
    let statusParam = null
    if (hasAnyStatusFilter) {
      if (fActive && !fInactive) statusParam = true
      else if (!fActive && fInactive) statusParam = false
      else statusParam = null // ambos = todos
    }

    // Categoria, NCM e CEST rodam no servidor (índices próprios) → não baixam a
    // loja inteira. Quando um filtro "local" (fornecedor/validade/estoque) está
    // ativo, needsFullDownload é true e esses vão pro download total + filtro local.
    const categoryParam = needsFullDownload ? null : (fCat ?? null)
    const ncmParam = needsFullDownload ? null : (fNcm != null && fNcm !== '' ? String(fNcm) : null)
    const cestParam = needsFullDownload ? null : (fCest != null && fCest !== '' ? String(fCest) : null)

    // "Frontier" = maior página já baixada (voltar é instantâneo; à frente, caminha)
    const getMaxFetched = () => {
      const keys = Object.keys(pageDataRef.current).map(Number)
      return keys.length ? Math.max(...keys) : 0
    }

    // Caminha a pilha de cursores até a página alvo. Se já tem a página em
    // memória, volta instantaneamente; senão busca à frente um a um.
    const walkToPage = async (target) => {
      const maxP = getMaxFetched()
      if (target <= maxP && pageDataRef.current[target]) {
        setProducts(pageDataRef.current[target])
        return
      }
      let cursor = cursorStackRef.current[maxP] // cursor p/ buscar a página maxP+1
      for (let p = maxP + 1; p <= target; p++) {
        const { products: batch, lastDoc, total, hasMore } = await getProductsPageCursor(
          storeId, PAGE_SIZE, cursor, statusParam, 'nameLower', 'asc', categoryParam
        )
        if (!isMounted) return
        pageDataRef.current[p] = batch
        cursorStackRef.current[p] = lastDoc // cursor p/ buscar a página p+1
        cursor = lastDoc
        if (p === target) {
          setProducts(batch)
          setTotalResults(total ?? batch.length)
          setCursorHasMore(hasMore)
        }
        if (!hasMore) break // não tem mais páginas
      }
    }

    const load = async () => {
      // Full-download mode (filtro avançado NÃO-resolvido-no-servidor ativo): a
      // filtragem roda local sobre o cache cheio → não buscamos por cursor.
      // Só categoria é resolvida no servidor (índice) → cai no cursor abaixo.
      if (needsFullDownload) {
        setLoading(false)
        return
      }

      setLoading(true)
      try {
        if (query.trim()) {
           // Busca por PALAVRA (array-contains em searchWords), paginada por skip.
           // A página 4º arg é a própria `page` → p/ qualquer página é só um offset.
           const { products: newProducts, total, hasMore } = await searchProductsCursor(
             storeId, query, PAGE_SIZE, page
           )
           if(isMounted) {
             setProducts(newProducts)
             setTotalResults(total ?? newProducts.length)
             setCursorHasMore(hasMore)
           }
        } else {
           // Navegação por cursor (sem busca): vai direto à página pedida
           await walkToPage(page)
        }
      } catch (err) {
        console.error('Erro carregando produtos por página:', err)
      } finally {
        if(isMounted) setLoading(false)
      }
    }

    const delay = query.trim() ? 300 : 0
    const timeoutId = setTimeout(() => {
        load()
    }, delay)

    return () => {
      isMounted = false
      clearTimeout(timeoutId)
    }
  }, [storeId, page, query, cachedProducts, activeFilters])

  // Reset page on query or filter change
  useEffect(() => {
     setPage(1)
  }, [storeId, query, activeFilters])

  // Reinicia a pilha de cursores ao trocar de loja / busca / filtros,
  // para navegação recomeçar da 1ª página sem cursor velho.
  useEffect(() => {
     cursorStackRef.current = [null]
     pageDataRef.current = {}
     searchCursorRef.current = null
     setCursorHasMore(false)
  }, [storeId, query, activeFilters])

  // HÍBRIDO: filtro avançado que SÓ roda local ATIVADO → baixa a loja inteira
  // 1× para filtrar localmente. DESLIGADO → volta ao modo cursor (limpa cache).
  // Categoria NÃO entra aqui: ela é resolvida no servidor, então sozinha não
  // dispara download.
  useEffect(() => {
    if (needsFullDownload && !cachedProducts && !isCaching) {
      setIsCaching(true)
      console.log('[Produtos] Filtro avançado (local) ativo → baixando TODOS os produtos (1×)...')
      getAllProducts(storeId).then(all => {
        if (!all) return
        console.log(`[Produtos] Smart Cache memória OK: ${all.length} produtos.`)
        setCachedProducts(all)
        setTotalResults(all.length)
        setCacheLastUpdate(new Date())
      }).catch(err => {
        console.error('Erro baixar todos (filtro avançado):', err)
      }).finally(() => setIsCaching(false))
      return
    }
    // Mantém o cache em memória para buscas futuras ficarem instantâneas
    // (só limpa se houver troca de loja).
  }, [needsFullDownload, cachedProducts, isCaching, storeId])

  useEffect(() => {
    if (!storeId) return
    const unsub = listenOrders(items => setAllOrders(items), storeId)
    return () => { unsub && unsub() }
  }, [storeId])

  const reservedMap = useMemo(() => {
    const map = {}
    allOrders.forEach(o => {
      const st = (o.status || '').toLowerCase()
      // Status que não reservam (liberam a reserva)
      const isFree = 
        st.includes('faturada') || 
        st.includes('cancelado') || 
        st.includes('sem conserto') ||
        st.includes('devolução') ||
        st.includes('devolucao') ||
        st === 'finalizado'

      if (!isFree) {
        if (Array.isArray(o.products)) {
          o.products.forEach(p => {
             if (p.productId) {
               const qty = Number(p.quantity || 0)
               map[p.productId] = (map[p.productId] || 0) + qty
             }
          })
        }
      }
    })
    return map
  }, [allOrders])

  // Lógica de filtragem (usando cache se disponível)
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    console.log('[DEBUG BUSCA]', { q, hasCache: !!cachedProducts, cacheSize: cachedProducts?.length });

    // Se temos cache, filtramos sobre TUDO (Busca Global)
    if (cachedProducts) {
      const arr = cachedProducts.filter(p => {
        const nameMatch = (p.name || '').toLowerCase().includes(q)
        const refMatch = (p.reference || '').toLowerCase().includes(q)
        const codeMatch = (p.code || '').toLowerCase().includes(q)
        const barcodeMatch = (p.barcode || '').toLowerCase().includes(q)
        const nameLowerMatch = (p.nameLower || '').includes(q)
        
        // Filtros adicionais
        const categoryMatch = !activeFilters.categoryId || p.categoryId === activeFilters.categoryId
        const supplierMatch = !activeFilters.supplier || p.supplier === activeFilters.supplier
        const originMatch = !activeFilters.origin || String(p.origin) === String(activeFilters.origin)
        const ncmMatch = !activeFilters.ncm || (p.ncm || '').includes(activeFilters.ncm)
        const cestMatch = !activeFilters.cest || (p.cest || '').includes(activeFilters.cest)
        
        // Validade
        let validityMatch = true
        if (activeFilters.validityStart && (!p.validityDate || p.validityDate < activeFilters.validityStart)) validityMatch = false
        if (activeFilters.validityEnd && (!p.validityDate || p.validityDate > activeFilters.validityEnd)) validityMatch = false
        
        // Estoque
        let stockMatch = true
        if (activeFilters.lowStock) {
          const s = Number(p.stock || 0)
          const m = Number(p.stockMin || 0)
          stockMatch = s <= m
        }
        if (activeFilters.noStock) {
          stockMatch = Number(p.stock || 0) === 0
        }

        const matchesSearch = nameMatch || refMatch || codeMatch || barcodeMatch || nameLowerMatch
        // Se há termo de busca digitado, priorizamos o texto/código digitado.
        const matchesFilters = q ? true : (categoryMatch && supplierMatch && originMatch && ncmMatch && cestMatch && validityMatch && stockMatch)
        
        // Status filter
        let statusMatch = true
        const fActive = activeFilters.filterActive ?? true
        const fInactive = activeFilters.filterInactive ?? false
        
        if (fActive && !fInactive) statusMatch = (p.active !== false)
        else if (!fActive && fInactive) statusMatch = (p.active === false)
        else if (!fActive && !fInactive) statusMatch = false

        return (q ? matchesSearch : true) && matchesFilters && statusMatch
      })
      return arr.slice().sort((a,b)=> (a.name||'').localeCompare(b.name||'', 'pt-BR', { sensitivity:'base' }))
    }

    const arr = products
    return arr.slice().sort((a,b)=> (a.name||'').localeCompare(b.name||'', 'pt-BR', { sensitivity:'base' }))
  }, [products, query, activeFilters, cachedProducts])

  // Paginação inteligente
  const paginatedResults = useMemo(() => {
    // Se temos cache, a filtragem é global, então precisamos paginar o array 'filtered' localmente
    if (cachedProducts) {
        const start = (page - 1) * PAGE_SIZE
        return filtered.slice(start, start + PAGE_SIZE)
    }
    // Se não temos cache, os 'products' (e portanto 'filtered') já representam a página correta vinda do servidor
    return filtered
  }, [filtered, page, cachedProducts])

  // Sincronização do total de resultados para o componente de Paginação
  useEffect(() => {
    if (cachedProducts) {
        // Se estamos usando cache, o total é o tamanho do array filtrado globalmente
        setTotalResults(filtered.length)
    }
  }, [filtered.length, cachedProducts])

  const filteredCategories = useMemo(() => {
    const q = query.trim().toLowerCase()
    return categories
      .filter(c => (c.name || '').toLowerCase().includes(q))
      .filter(c => (c.active ?? true) ? catShowActive : catShowInactive)
  }, [categories, query, catShowActive, catShowInactive])

  const bulkCandidates = useMemo(() => {
    if (!bulkCategory) return []
    if (!Array.isArray(bulkCandidateIds) || bulkCandidateIds.length === 0) return []
    const ids = new Set(bulkCandidateIds)
    const source = cachedProducts && cachedProducts.length ? cachedProducts : products
    return source.filter(p => ids.has(p.id))
  }, [products, cachedProducts, bulkCategory, bulkCandidateIds])

  const bulkFilteredCandidates = useMemo(() => {
    const list = bulkCandidates
    const q = bulkReviewQuery.trim().toLowerCase()
    if (!q) return list
    return list.filter(p => {
      const name = (p.name || '').toLowerCase()
      const ref = (p.reference || '').toLowerCase()
      return name.includes(q) || ref.includes(q)
    })
  }, [bulkCandidates, bulkReviewQuery])

  const bulkMaxSlots = useMemo(() => {
    if (!bulkCategory) return 0
    if (!bulkCandidates.length) return 0
    const selectedIds = bulkSelectedIds && bulkSelectedIds.size > 0 ? bulkSelectedIds : null
    const source = selectedIds
      ? bulkCandidates.filter(p => selectedIds.has(p.id))
      : bulkCandidates
    if (!source.length) return 0
    const max = Math.max(
      ...source.map(p =>
        Array.isArray(p.variationsData) ? p.variationsData.length : 0
      )
    )
    if (!max) return 0
    return Math.min(max, bulkSelectedSlots.length)
  }, [bulkCategory, bulkCandidates, bulkSelectedIds, bulkSelectedSlots])

  const getClientFinalPrice = (p) => {
    if (Array.isArray(p.variationsData) && p.variationsData.length > 0) {
      const targetNames = [
        '1 - PREÇO P/ CLIENTE FINAL',
        '1- PREÇO DO PRODUTO',
        '1- VALOR DO PRODUTO'
      ]
      let v = p.variationsData.find(x => targetNames.includes(x.name))
      if (!v) v = p.variationsData[0]
      const promo = v.promoPrice != null ? Number(v.promoPrice) : null
      const sale = Number(v.salePrice ?? 0)
      if (promo && !isNaN(promo)) return promo
      if (sale && !isNaN(sale)) return sale
    }
    const promo = p.promoPrice != null ? Number(p.promoPrice) : null
    const sale = Number(p.salePrice ?? 0)
    const min = Number(p.priceMin ?? 0)
    if (promo && !isNaN(promo)) return promo
    if (sale && !isNaN(sale)) return sale
    if (min && !isNaN(min)) return min
    return 0
  }

  const toggleSelect = (id) => {
    const next = new Set(selected)
    if(next.has(id)) next.delete(id); else next.add(id)
    setSelected(next)
  }

  // 🔗 Selecionar TODOS os produtos visíveis (lista após busca + filtros + paginação)
  // Tríplice estado: nenhum = vazio | parcial = indeterminado | todos = marcado
  const selectAllCheckboxRef = useRef(null)
  const visibleSelection = useMemo(() => {
    const list = paginatedResults || []
    const ids = list.map(p => String(p.id))
    const totalVisible = ids.length
    let selectedCount = 0
    for (const id of ids) if (selected.has(id)) selectedCount++
    const allVisible = totalVisible > 0 && selectedCount === totalVisible
    const noneVisible = selectedCount === 0
    return {
      totalVisible,
      selectedCount,
      allVisible,
      noneVisible,
      indeterminate: totalVisible > 0 && !allVisible && !noneVisible,
      ids
    }
  }, [paginatedResults, selected])

  useEffect(() => {
    // Atualiza estado nativo "indeterminate" (React não suporta via atributo declarativo)
    if (selectAllCheckboxRef.current) {
      selectAllCheckboxRef.current.indeterminate = visibleSelection.indeterminate
    }
  }, [visibleSelection.indeterminate])

  const toggleSelectAllVisible = () => {
    const { ids, allVisible } = visibleSelection
    if (ids.length === 0) return
    const next = new Set(selected)
    if (allVisible) {
      // Todos marcados → desmarca SÓ os visíveis (mantém seleções de outras páginas/aba)
      for (const id of ids) next.delete(id)
    } else {
      // Parcial ou nenhum → marca todos visíveis
      for (const id of ids) next.add(id)
    }
    setSelected(next)
  }

  const toggleMobileRow = (id) => {
    const next = new Set(mobileOpenRows)
    if(next.has(id)) next.delete(id); else next.add(id)
    setMobileOpenRows(next)
  }

  const toggleGridRow = (id) => {
    const next = new Set(gridOpenRows)
    if(next.has(id)) next.delete(id); else next.add(id)
    setGridOpenRows(next)
  }

  const toggleCatSelect = (id) => {
    const next = new Set(catSelected)
    if(next.has(id)) next.delete(id); else next.add(id)
    setCatSelected(next)
  }

  const toggleSupSelect = (id) => {
    const next = new Set(supSelected)
    if(next.has(id)) next.delete(id); else next.add(id)
    setSupSelected(next)
  }

  // Selecionar todas as visíveis (categorias/fornecedores), mesmo padrão da aba Produtos
  const toggleSelectAllVisibleGeneric = (visibleIds, selectedSet, setSelectedSet) => {
    if (!visibleIds.length) return
    const allVisible = visibleIds.every(id => selectedSet.has(id))
    const next = new Set(selectedSet)
    if (allVisible) visibleIds.forEach(id => next.delete(id))
    else visibleIds.forEach(id => next.add(id))
    setSelectedSet(next)
  }

  const handleBulkRemoveCategories = async () => {
    if(!isOwner && !perms.categories?.delete) return
    const ids = Array.from(catSelected)
    if (!ids.length) { setConfirmBulkRemoveCategoriesOpen(false); return }
    try {
      setSavingAction(true)
      for (const id of ids) await removeCategory(id)
      setCatSelected(new Set())
      setConfirmBulkRemoveCategoriesOpen(false)
    } finally {
      setSavingAction(false)
    }
  }

  const handleBulkRemoveSuppliers = async () => {
    if (!isOwner && !perms.suppliers?.delete) return
    const ids = Array.from(supSelected)
    if (!ids.length) { setConfirmBulkRemoveSuppliersOpen(false); return }
    try {
      setSavingAction(true)
      for (const id of ids) await removeSupplier(id)
      setSupSelected(new Set())
      setConfirmBulkRemoveSuppliersOpen(false)
    } finally {
      setSavingAction(false)
    }
  }

  // Destaque em massa (campo novo `featured`; doc antigo sem o campo = não destacado)
  const handleBulkFeaturedCategories = async (value) => {
    if (!isOwner && !perms.categories?.edit) return
    const ids = Array.from(catSelected)
    if (!ids.length) return
    try {
      setSavingAction(true)
      for (const id of ids) await updateCategory(id, { featured: value })
    } finally {
      setSavingAction(false)
    }
  }

  const handleBulkFeaturedSuppliers = async (value) => {
    if (!isOwner && !perms.suppliers?.edit) return
    const ids = Array.from(supSelected)
    if (!ids.length) return
    try {
      setSavingAction(true)
      for (const id of ids) await updateSupplier(id, { featured: value })
    } finally {
      setSavingAction(false)
    }
  }

  const toggleCategoryActive = async (id) => {
    const c = categories.find(x=>x.id===id)
    if(!c) return
    await updateCategory(id, { active: !c.active })
  }

  const openConfirmRemoveCategory = (category) => {
    setCategoryToRemove(category)
    setConfirmRemoveCategoryOpen(true)
    setCategoryMenuId(null)
  }

  const openConfirmRemoveSupplier = (supplier) => {
    if (!isOwner && !perms.suppliers?.delete) return
    setSupplierToRemove(supplier)
    setConfirmRemoveSupplierOpen(true)
    setSupplierMenuId(null)
  }

  const handleRemoveCategory = async () => {
    if(!isOwner && !perms.categories?.delete) return
    if (!categoryToRemove) return
    try {
      setSavingAction(true)
      await removeCategory(categoryToRemove.id)
      setConfirmRemoveCategoryOpen(false)
      setCategoryToRemove(null)
    } finally {
      setSavingAction(false)
    }
  }

  const handleRemoveSupplier = async () => {
    if (!isOwner && !perms.suppliers?.delete) return
    if (!supplierToRemove) return
    try {
      setSavingAction(true)
      await removeSupplier(supplierToRemove.id)
      setConfirmRemoveSupplierOpen(false)
      setSupplierToRemove(null)
    } finally {
      setSavingAction(false)
    }
  }

  const addNew = () => {
    if(tab === 'categorias'){
      if(!isOwner && !perms.categories?.create) return setShowPermissionModal(true)
      setCatModalOpen(true)
    } else if (tab === 'fornecedores'){
      if(!isOwner && !perms.suppliers?.create) return setShowPermissionModal(true)
      setSupplierModalOpen(true)
    } else {
      if(!isOwner && !perms.products?.create) return setShowPermissionModal(true)
      setModalOpen(true)
    }
  }

  // Disparo pelo Header: quando o sinal muda, abre o modal apropriado
  useEffect(() => {
    if (typeof addNewSignal === 'number' && addNewSignal > 0) {
      // evita executar no mount inicial (state começa em 0)
      addNew()
    }
  }, [addNewSignal])

  const startEdit = async (product) => {
    if(!isOwner && !perms.products?.edit) return
    try {
      // Busca detalhes completos sob demanda
      const mod = await (async ()=>{
        const m = await import('../services/products')
        return m
      })()
      const full = await mod.getProductById(product.id)
      setEditingProduct(full || product)
    } catch {
      setEditingProduct(product)
    }
    setEditModalOpen(true)
  }

  const handleClone = async (product) => {
    if(!isOwner && !perms.products?.create) return
    if (!storeId) return
    try {
      setSavingAction(true)
      const { id, createdAt, updatedAt, number, rootId, ...rest } = product || {}
      
      // Lógica de sufixo alfabético (A, B, C...)
      let newCode = String(product.reference || '').trim()
      const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'

      // Encontrar todos os produtos que começam com o mesmo código base
      // Ex: se o código é 12345, procura por 12345, 12345A, 12345B...
      // Se o código já for 12345A, a base é 12345
      
      // Regex para identificar base e sufixo
      // Captura grupo 1: parte numérica ou texto base
      // Captura grupo 2: letra final opcional
      const match = newCode.match(/^(.*)([A-Z])$/)
      let baseCode = newCode
      if (match) {
        // Se já termina com letra (ex: 54860A), a base é 54860
        baseCode = match[1]
      }

      // Filtrar produtos que tenham o código começando com a base
      // Usa cachedProducts (todos) quando disponível, senão products (página atual)
      const allProductsForClone = cachedProducts && cachedProducts.length ? cachedProducts : products
      const similarProducts = allProductsForClone.filter(p => {
        const c = String(p.reference || '').trim()
        // Deve começar com a base E ter tamanho compatível (base + 0 ou 1 char)
        return c.startsWith(baseCode)
      })

      // Encontrar o próximo sufixo disponível
      let nextSuffix = 'A'
      
      // Coletar todos os sufixos existentes para essa base
      const existingSuffixes = new Set()
      similarProducts.forEach(p => {
        const c = String(p.reference || '').trim()
        
        // Se for exatamente a base (ex: 54860), não tem sufixo
        if (c === baseCode) return 

        // Se tiver tamanho diferente de base + 1, ignora (ex: 54860123 não conta)
        if (c.length !== baseCode.length + 1) return

        const suffix = c.slice(baseCode.length)
        if (alphabet.includes(suffix)) {
          existingSuffixes.add(suffix)
        }
      })

      // Procurar a primeira letra livre
      for (let i = 0; i < alphabet.length; i++) {
        if (!existingSuffixes.has(alphabet[i])) {
          nextSuffix = alphabet[i]
          break
        }
      }

      const finalCode = `${baseCode}${nextSuffix}`

      const data = { 
        ...rest, 
        name: product?.name || 'Produto',
        reference: finalCode,
        stock: 0 // Zera o estoque ao clonar, por segurança/padrão
      }
      
      if (data.variationsData && Array.isArray(data.variationsData)) {
        data.variationsData = data.variationsData.map(v => ({ ...v, stock: 0 }))
      }

      const newProd = await addProduct(data, storeId)
      handleProductSave(newProd)
      setOpenMenuId(null)
    } finally {
      setSavingAction(false)
    }
  }

  const handleToggleActive = async (product) => {
    if(!isOwner && !perms.products?.edit) return
    try {
      setSavingAction(true)
      const next = !(product.active ?? true)
      const updateResult = await updateProduct(product.id, { active: next })
      
      // Atualiza o cache e o estado local para refletir na UI imediatamente
      const newCached = cachedProducts
        ? cachedProducts.map(p => p.id === product.id ? { ...p, active: next, updatedAt: updateResult.updatedAt } : p)
        : null
      const newProducts = products.map(p => p.id === product.id ? { ...p, active: next, updatedAt: updateResult.updatedAt } : p)
      if (newCached) {
        setCachedProducts(newCached)
        persistCacheToDisk(newCached, cacheIncludesInactive)
      }
      setProducts(newProducts)

      setOpenMenuId(null)
    } finally {
      setSavingAction(false)
    }
  }

  const handleToggleFeatured = async (product) => {
    if(!isOwner && !perms.products?.edit) return
    try {
      setSavingAction(true)
      const next = !(product.featured === true)
      const updateResult = await updateProduct(product.id, { featured: next })

      const newCached = cachedProducts
        ? cachedProducts.map(p => p.id === product.id ? { ...p, featured: next, updatedAt: updateResult.updatedAt } : p)
        : null
      const newProducts = products.map(p => p.id === product.id ? { ...p, featured: next, updatedAt: updateResult.updatedAt } : p)
      if (newCached) {
        setCachedProducts(newCached)
        persistCacheToDisk(newCached, cacheIncludesInactive)
      }
      setProducts(newProducts)

      setOpenMenuId(null)
    } finally {
      setSavingAction(false)
    }
  }

  const openBulkFeatured = (action) => {
    if (!isOwner && !perms.products?.edit) return
    if (action !== 'off-all' && (!selected || selected.size === 0)) {
      alert('Selecione pelo menos um produto.')
      setOptionsOpen(false)
      return
    }
    setOptionsOpen(false)
    setBulkFeaturedAction(action)
    setBulkFeaturedOpen(true)
  }

  const confirmBulkFeatured = async () => {
    if (!isOwner && !perms.products?.edit) {
      setBulkFeaturedOpen(false)
      return
    }
    try {
      setBulkFeaturedLoading(true)
      const action = bulkFeaturedAction
      const source = (cachedProducts && cachedProducts.length) ? cachedProducts : products

      const targetIds = action === 'off-all'
        ? source.filter(p => p.storeId === storeId).map(p => p.id)
        : Array.from(selected || [])

      if (targetIds.length === 0) {
        setBulkFeaturedOpen(false)
        return
      }

      const nextValue = action === 'on'

      let done = 0
      const CHUNK = 100
      for (let i = 0; i < targetIds.length; i += CHUNK) {
        const chunk = targetIds.slice(i, i + CHUNK)
        await Promise.all(chunk.map(id => updateProduct(id, { featured: nextValue })))
        done += chunk.length
      }

      const valueMap = {}
      for (const id of targetIds) valueMap[id] = nextValue

      const newCached = cachedProducts
        ? cachedProducts.map(p => valueMap[p.id] !== undefined ? { ...p, featured: valueMap[p.id], updatedAt: new Date() } : p)
        : null
      const newProducts = products.map(p => valueMap[p.id] !== undefined ? { ...p, featured: valueMap[p.id], updatedAt: new Date() } : p)
      if (newCached) {
        setCachedProducts(newCached)
        persistCacheToDisk(newCached, cacheIncludesInactive)
      }
      setProducts(newProducts)

      if (action !== 'off-all') {
        setSelected(new Set())
      }

      setBulkFeaturedOpen(false)
    } finally {
      setBulkFeaturedLoading(false)
    }
  }

  const handleProductSave = (productData) => {
    if (!productData || !productData.id) return

    let newCached = null
    if (cachedProducts) {
      const index = cachedProducts.findIndex(p => p.id === productData.id)
      if (index !== -1) {
        newCached = [...cachedProducts]
        newCached[index] = { ...newCached[index], ...productData }
      } else {
        setTotalResults(prev => prev + 1)
        newCached = [productData, ...cachedProducts]
      }
      setCachedProducts(newCached)
      persistCacheToDisk(newCached, cacheIncludesInactive)
    }

    // Sempre atualiza o estado de products também para garantir exibição imediata se o cache ainda não estiver pronto
    setProducts(prev => {
      const index = prev.findIndex(p => p.id === productData.id)
      if (index !== -1) {
        const next = [...prev]
        next[index] = { ...next[index], ...productData }
        return next
      } else {
        return [productData, ...prev]
      }
    })
    
    // Se não estiver usando cache (ainda carregando), o useEffect de load() cuidará disso
    // ou o usuário verá ao mudar de página/pesquisa.
    
    // Fecha os modais
    setModalOpen(false)
    setEditModalOpen(false)
  }

  const openBulkDeleteSelected = () => {
    if (!isOwner && !perms.products?.delete) return
    if (!selected || selected.size === 0) {
      setOptionsOpen(false)
      return
    }
    setOptionsOpen(false)
    setBulkDeleteOpen(true)
  }

  const confirmBulkDeleteSelected = async () => {
    if (!isOwner && !perms.products?.delete) return
    if (!selected || selected.size === 0) {
      setBulkDeleteOpen(false)
      return
    }
    try {
      setSavingAction(true)
      const ids = Array.from(selected)
      for (const id of ids) {
        await removeProduct(id)
      }
      if (cachedProducts) {
        const newCached = cachedProducts.filter(p => !selected.has(p.id))
        setCachedProducts(newCached)
        persistCacheToDisk(newCached, cacheIncludesInactive)
        setTotalResults(prev => Math.max(0, prev - selected.size))
      } else {
        setPage(1)
      }
      setSelected(new Set())
      setBulkDeleteOpen(false)
    } finally {
      setSavingAction(false)
    }
  }

  const openStockModal = (product) => {
    setStockTargetProduct(product)
    const hasVars = Array.isArray(product?.variationsData) && product.variationsData.length > 0
    setSelectedVarIdx(hasVars ? 0 : -1)
    setStockType('entrada')
    setStockQty('0')
    setStockDesc('')
    setStockModalOpen(true)
    setOpenMenuId(null)
  }

  const openMovementsModal = (product) => {
    setMovementsTargetProduct(product)
    setMovementsModalOpen(true)
    setOpenMenuId(null)
  }

  const openConfirmRemove = (product) => {
    if (!isOwner && !perms.products?.delete) return
    setConfirmRemoveProduct(product)
    setConfirmRemoveOpen(true)
    setOpenMenuId(null)
  }

  const confirmRemoveFromCatalog = async () => {
    if (!isOwner && !perms.products?.delete) return
    const p = confirmRemoveProduct
    if (!p) return setConfirmRemoveOpen(false)
    try {
      setSavingAction(true)
      await removeProduct(p.id)
      
      // Atualiza o cache se disponível
      if (cachedProducts) {
        const newCached = cachedProducts.filter(item => item.id !== p.id)
        setCachedProducts(newCached)
        persistCacheToDisk(newCached, cacheIncludesInactive)
        setTotalResults(prev => Math.max(0, prev - 1))
      }

      setConfirmRemoveOpen(false)
    } finally {
      setSavingAction(false)
    }
  }

  const confirmStockAdjust = async () => {
    const p = stockTargetProduct
    if (!p) return setStockModalOpen(false)
    const q = Math.max(0, parseInt(String(stockQty), 10) || 0)
    const delta = stockType === 'entrada' ? q : -q
    try {
      setSavingAction(true)

      // ==================================================================
      // DELTA TRANSACIONAL (igual Venda/OS).
      // - No servidor: lê estoque REAL (não cache local)
      // - Aplica delta (PC1 +3, PC2 +5 = 8 correto, somam)
      // - Atomic: nenhum write concorrente perdido.
      // ==================================================================
      let txResult = null
      try {
        txResult = await adjustProductStockTransactionally(p.id, delta, {
          allowNegative: stockType === 'entrada' ? true : false, // baixa nunca deixa negativo
        })
      } catch (txErr) {
        console.warn('[ProductsPage] confirmStockAdjust transação falhou, fallback:', txErr)
      }

      // Dados finais: se transaction deu certo → patch final dela.
      // Se falhou → fallback antigo (cur + delta em memória) — não deixa o usuário na mão.
      let finalUpdate = null
      if (txResult && txResult.patch) {
        finalUpdate = { ...txResult.patch }
      } else {
        const cur = Number(p.stock ?? 0)
        const next = Math.max(0, cur + delta)
        finalUpdate = { stock: next }
        if (Array.isArray(p.variationsData) && p.variationsData.length > 0) {
          finalUpdate.variationsData = p.variationsData.map(v => ({ ...v, stock: next }))
        }
        await updateProduct(p.id, finalUpdate)
      }

      await syncUnifiedStockAcrossStores(p, storeId, finalUpdate)

      await recordStockMovement({
        storeId,
        productId: p.id,
        productName: p.name,
        type: stockType === 'entrada' ? 'in' : 'out',
        quantity: q,
        reason: 'manual_adjust',
        description: stockDesc,
        userId: user?.uid,
        userName: user?.name
      })

      // ==================================================================
      // Cache em memória + cache em DISCO atualizados NA HORA (ProductsPage
      // não precisa esperar 10min/1h para mostrar valor novo — inclusive
      // para outros PCs via storage event cross-tabs)
      // ==================================================================
      const userIdForCache = user?.id || user?.uid || user?.memberId || user?.sub || null
      if (txResult && txResult.patch && userIdForCache) {
        applyProductsPatchesToDiskCache(storeId, userIdForCache, [{ productId: p.id, patch: txResult.patch }])
          .catch(e => console.warn(e))
      }

      // Atualiza o cache e o estado local para refletir na UI imediatamente
      const newCached = cachedProducts
        ? cachedProducts.map(item => item.id === p.id ? { ...item, ...finalUpdate, updatedAt: new Date() } : item)
        : null
      const newProducts = products.map(item => item.id === p.id ? { ...item, ...finalUpdate, updatedAt: new Date() } : item)
      if (newCached) {
        setCachedProducts(newCached)
        persistCacheToDisk(newCached, cacheIncludesInactive)
      }
      setProducts(newProducts)

      setStockModalOpen(false)
    } finally {
      setSavingAction(false)
    }
  }

  const handleSyncProduct = async (product) => {
    if(!isOwner && !perms.products?.create) return
    if (!product || !storeId || syncingProduct) return
    
    // Iniciar modal de feedback
    setSyncFeedback({
      open: true,
      loading: true,
      logs: [
        `Iniciando sincronização para: ${product.name}...`,
        syncStockTogether
          ? 'Modo de estoque: sincronizar o saldo entre as lojas.'
          : 'Modo de estoque: manter saldo separado em cada loja.'
      ],
      finished: false,
      successCount: 0,
      errorCount: 0,
      processedCount: 0,
      totalCount: 1,
      mode: 'single'
    })
    setSyncingProduct(product.id)
    const addLog = appendSyncLog

    try {
        const currentStore = await getStoreById(storeId)
        if (!currentStore || !currentStore.ownerId) {
            addLog('Erro: Loja atual ou proprietário não identificados.')
            setSyncFeedback(prev => ({ ...prev, loading: false, finished: true, errorCount: 1, processedCount: 1 }))
            return
        }

        addLog(`Buscando lojas do proprietário...`)
        const allStores = await listStoresByOwner(currentStore.ownerId)
        const otherStores = allStores.filter(s => s.id !== storeId)
        
        if (otherStores.length === 0) {
            addLog('Nenhuma outra loja encontrada para sincronizar.')
            setSyncFeedback(prev => ({ ...prev, loading: false, finished: true, errorCount: 1, processedCount: 1 }))
            return
        }

        addLog(`Encontradas ${otherStores.length} outras lojas.`)
        const result = await syncProductToPartnerStores({
          product,
          otherStores,
          addLog,
          askConfirmation: true
        })

        setSyncFeedback(prev => ({
          ...prev,
          processedCount: 1,
          successCount: result.failedStores === 0 ? 1 : 0,
          errorCount: result.failedStores > 0 ? 1 : 0,
          finished: true,
          loading: false
        }))

    } catch (err) {
        console.error('Erro na sincronização manual:', err)
        addLog(`Erro fatal: ${err.message}`)
        setSyncFeedback(prev => ({ ...prev, finished: true, loading: false, errorCount: 1, processedCount: 1 }))
    } finally {
        setSyncingProduct(null)
        setOpenMenuId(null)
    }
  }

  const handleSyncAllProducts = async () => {
    if (!isOwner && !perms.products?.create) return
    if (!storeId || syncingProduct || syncFeedback.loading) return

    setOptionsOpen(false)
    setSyncingProduct(BULK_SYNC_KEY)
    setSyncFeedback({
      open: true,
      loading: true,
      logs: [
        'Preparando sincronização em massa de todos os produtos existentes...',
        syncStockTogether
          ? 'Modo de estoque: sincronizar o saldo entre as lojas.'
          : 'Modo de estoque: manter saldo separado em cada loja.'
      ],
      finished: false,
      successCount: 0,
      errorCount: 0,
      processedCount: 0,
      totalCount: 0,
      mode: 'bulk'
    })

    let processedCount = 0
    let successCount = 0
    let errorCount = 0
    const addLog = appendSyncLog

    try {
      const currentStore = await getStoreById(storeId)
      if (!currentStore || !currentStore.ownerId) {
        addLog('Falha: loja atual ou proprietário não identificados.')
        setSyncFeedback(prev => ({ ...prev, loading: false, finished: true, errorCount: 1 }))
        return
      }

      addLog('Buscando lojas parceiras do mesmo proprietário...')
      const allStores = await listStoresByOwner(currentStore.ownerId)
      const otherStores = allStores.filter(store => store.id !== storeId)

      if (otherStores.length === 0) {
        addLog('Falha: nenhuma loja parceira encontrada para sincronizar os registros.')
        setSyncFeedback(prev => ({ ...prev, loading: false, finished: true, errorCount: 1 }))
        return
      }

      const allProducts = await getAllProducts(storeId)
      setSyncFeedback(prev => ({ ...prev, totalCount: allProducts.length }))
      addLog(`Total de produtos encontrados para envio: ${allProducts.length}.`)

      if (allProducts.length === 0) {
        addLog('Nenhum produto encontrado para sincronizar.')
        setSyncFeedback(prev => ({ ...prev, loading: false, finished: true }))
        return
      }

      await Promise.allSettled(
        allProducts.map(async (product, index) => {
          const prefix = `[${index + 1}/${allProducts.length}] ${product.name || 'Produto sem nome'}: `
          try {
            addLog(`${prefix}iniciando envio...`)
            const result = await syncProductToPartnerStores({
              product,
              otherStores,
              addLog: (message) => addLog(`${prefix}${message}`),
              askConfirmation: false
            })

            processedCount += 1
            if (result.failedStores > 0) {
              errorCount += 1
              addLog(`${prefix}concluído com falhas.`)
            } else {
              successCount += 1
              addLog(`${prefix}concluído com sucesso.`)
            }
          } catch (error) {
            processedCount += 1
            errorCount += 1
            addLog(`${prefix}falha fatal: ${error.message}`)
          } finally {
            setSyncFeedback(prev => ({
              ...prev,
              processedCount,
              successCount,
              errorCount
            }))
          }
        })
      )

      addLog(
        errorCount > 0
          ? `Sincronização finalizada com falhas. ${successCount} registro(s) concluído(s) e ${errorCount} com erro.`
          : `Sincronização finalizada com sucesso. ${successCount} registro(s) enviado(s) integralmente.`
      )

      setSyncFeedback(prev => ({
        ...prev,
        loading: false,
        finished: true
      }))
    } catch (error) {
      console.error('Erro na sincronização em massa:', error)
      addLog(`Falha geral na sincronização em massa: ${error.message}`)
      setSyncFeedback(prev => ({
        ...prev,
        loading: false,
        finished: true,
        errorCount: Math.max(prev.errorCount, 1)
      }))
    } finally {
      setSyncingProduct(null)
    }
  }

  const startCategoryEdit = (category) => {
    if(!isOwner && !perms.categories?.edit) return
    setEditingCategory(category)
    setCatEditOpen(true)
  }

  const startSupplierEdit = (supplier) => {
    if(!isOwner && !perms.suppliers?.edit) return
    setEditingSupplier(supplier)
    setSupplierEditOpen(true)
  }

  const openBulkPricing = (category) => {
    if(!isOwner && !perms.categories?.bulkPricing) return
    setBulkCategory(category)
    setBulkType('add')
    setBulkField('sale')
    setBulkAmount('')
    setBulkPercent('')
    setBulkModalOpen(true)
    setCategoryMenuId(null)
  }

  const handleCloneCategory = async (category) => {
    if (!isOwner && !perms.categories?.create) return
    if (!storeId || !category) return
    try {
      setSavingAction(true)
      const baseName = (category.name || 'Categoria').trim()
      let newName = `${baseName} (cópia)`
      let suffix = 2
      while (categories.some(c => c.name === newName)) {
        newName = `${baseName} (cópia ${suffix})`
        suffix++
      }
      const payload = {
        name: newName,
        commissionRate: category.commissionRate ?? 0,
        active: category.active ?? true,
        imageUrl: category.imageUrl ?? null,
        defaultMarkups: category.defaultMarkups ?? null,
        defaultMarkupsByGroup: category.defaultMarkupsByGroup ?? null,
        defaultMarkupModesByGroup: category.defaultMarkupModesByGroup ?? null,
        defaultMarkupAddCostByGroup: category.defaultMarkupAddCostByGroup ?? null,
      }
      await addCategory(payload, storeId)
      setCategoryMenuId(null)
    } finally {
      setSavingAction(false)
    }
  }

  const confirmBulkPricing = async () => {
    if (!bulkCategory || !storeId) {
      setBulkModalOpen(false)
      return
    }
    const amountValue = (() => {
      const raw = String(bulkAmount || '').trim()
      if (!raw) return 0
      const normalized = raw.replace(/\./g, '').replace(',', '.').replace(/[^\d.-]/g, '')
      const num = parseFloat(normalized)
      return isNaN(num) ? 0 : num
    })()
    const percentValue = (() => {
      const num = parseFloat(String(bulkPercent || '').replace(',', '.'))
      return isNaN(num) ? 0 : num
    })()
    if (!amountValue && !percentValue) {
      return
    }
    const source = (cachedProducts && cachedProducts.length) ? cachedProducts : products
    const affected = source.filter(p => p.categoryId === bulkCategory.id)
    if (!affected.length) {
      setBulkModalOpen(false)
      return
    }
    const type = bulkType === 'remove' ? -1 : 1
    setBulkConfig({ amountValue, percentValue, type, field: bulkField })
    setBulkCandidateIds(affected.map(p => p.id))
    setBulkSelectedIds(new Set())
    setBulkSelectedSlots([true, true, true, true, true])
    setBulkReviewQuery('')
    setBulkModalOpen(false)
    setBulkReviewOpen(true)
  }

  const applyBulkPricing = async () => {
    if (!bulkCategory || !storeId || !bulkConfig) {
      setBulkReviewOpen(false)
      return
    }
    const { amountValue, percentValue, type, field } = bulkConfig
    if (!amountValue && !percentValue) {
      setBulkReviewOpen(false)
      return
    }
    if (!bulkSelectedIds || bulkSelectedIds.size === 0) {
      setBulkReviewOpen(false)
      return
    }
    const source = (cachedProducts && cachedProducts.length) ? cachedProducts : products
    const affected = source.filter(p => p.categoryId === bulkCategory.id && bulkSelectedIds.has(p.id))
    if (!affected.length) {
      setBulkReviewOpen(false)
      return
    }
    try {
      setBulkSaving(true)
      for (const p of affected) {
        const applyAmount = (value, amount) => {
          const next = value + type * amount
          return next < 0 ? 0 : Number(next.toFixed(2))
        }
        const applyPercent = (value, percent) => {
          const factor = 1 + type * (percent / 100)
          const next = value * factor
          return next < 0 ? 0 : Number(next.toFixed(2))
        }
        const payload = {}

        if (field === 'cost') {
          const hasBaseCost = p.cost != null
          const baseCost = Number(p.cost ?? 0)
          const hasVars = Array.isArray(p.variationsData) && p.variationsData.length > 0
          const slot0Selected = bulkSelectedSlots && bulkSelectedSlots.length > 0 ? !!bulkSelectedSlots[0] : true
          let nextCost = baseCost
          if (amountValue) nextCost = applyAmount(nextCost, amountValue)
          if (percentValue) nextCost = applyPercent(nextCost, percentValue)
          if (hasBaseCost && (!hasVars || slot0Selected)) payload.cost = nextCost

          if (hasVars) {
            const items = p.variationsData.map((v, idx) => {
              const slotSelected =
                bulkMaxSlots > 0 &&
                idx < bulkMaxSlots &&
                idx < bulkSelectedSlots.length &&
                bulkSelectedSlots[idx]
              if (!slotSelected) return v
              if (v.cost == null) return v
              const base = Number(v.cost ?? 0)
              let next = base
              if (amountValue) next = applyAmount(next, amountValue)
              if (percentValue) next = applyPercent(next, percentValue)
              return { ...v, cost: next }
            })
            payload.variationsData = items
          }
        } else {
          const hasBaseSale = p.salePrice != null
          const hasBaseMin = p.priceMin != null
          const hasBaseMax = p.priceMax != null
          const baseSale = Number(p.salePrice ?? 0)
          const baseMin = Number(p.priceMin ?? baseSale)
          const baseMax = Number(p.priceMax ?? (baseSale || baseMin))
          let nextSale = baseSale
          let nextMin = baseMin
          let nextMax = baseMax
          if (amountValue) {
            nextSale = applyAmount(nextSale, amountValue)
            nextMin = applyAmount(nextMin, amountValue)
            nextMax = applyAmount(nextMax, amountValue)
          }
          if (percentValue) {
            nextSale = applyPercent(nextSale, percentValue)
            nextMin = applyPercent(nextMin, percentValue)
            nextMax = applyPercent(nextMax, percentValue)
          }
          if (hasBaseSale) payload.salePrice = nextSale
          if (hasBaseMin) payload.priceMin = nextMin
          if (hasBaseMax) payload.priceMax = nextMax

          if (Array.isArray(p.variationsData) && p.variationsData.length > 0) {
            const items = p.variationsData.map((v, idx) => {
              const slotSelected =
                bulkMaxSlots > 0 &&
                idx < bulkMaxSlots &&
                idx < bulkSelectedSlots.length &&
                bulkSelectedSlots[idx]
              if (!slotSelected) {
                return v
              }
              const vHasSale = v.salePrice != null
              const vHasMin = v.priceMin != null
              const vHasMax = v.priceMax != null
              const vSaleBase = Number(v.salePrice ?? 0)
              const vMinBase = Number(v.priceMin ?? vSaleBase)
              const vMaxBase = Number(v.priceMax ?? (vSaleBase || vMinBase))
              let vSale = vSaleBase
              let vMin = vMinBase
              let vMax = vMaxBase
              if (amountValue) {
                vSale = applyAmount(vSale, amountValue)
                vMin = applyAmount(vMin, amountValue)
                vMax = applyAmount(vMax, amountValue)
              }
              if (percentValue) {
                vSale = applyPercent(vSale, percentValue)
                vMin = applyPercent(vMin, percentValue)
                vMax = applyPercent(vMax, percentValue)
              }
              return {
                ...v,
                salePrice: vHasSale ? vSale : v.salePrice,
                priceMin: vHasMin ? vMin : v.priceMin,
                priceMax: vHasMax ? vMax : v.priceMax,
              }
            })
            payload.variationsData = items
          }
        }
        // Registrar responsável e momento da precificação em massa
        payload.lastEditedBy = (user && (user.name || user.email || user.id)) || 'Sistema'
        if (Object.keys(payload).length > 0) {
          await updateProduct(p.id, payload)
        }
      }
      setBulkReviewOpen(false)
      setBulkConfig(null)
      setBulkCandidateIds([])
      setBulkSelectedIds(new Set())
    } finally {
      setBulkSaving(false)
    }
  }

  const Pagination = () => {
    const totalPages = Math.ceil(totalResults / PAGE_SIZE) || 1
    if (totalPages <= 1) return null

    const renderPageNumbers = () => {
        const pages = []
        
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

  if (showLabelsScreen) {
    return (
      <ProductLabelsPage 
        products={(cachedProducts && cachedProducts.length) ? cachedProducts : products}
        categories={categories}
        suppliers={suppliers}
        onBack={() => setShowLabelsScreen(false)}
        storeId={storeId}
      />
    )
  }


  // Exportar TODOS os produtos da loja em .xlsx (Excel) — pedido MT 20/12.
  // Antes o item Exportar do Opções era só um TODO (não fazia nada).
  // Uma linha por produto; precificações viram colunas (Custo/Preço por nome).
  const handleExportProducts = async () => {
    if (savingAction) return
    setOptionsOpen(false)
    setSavingAction(true)
    try {
      const [XLSX, all] = await Promise.all([import('xlsx'), getAllProducts(storeId)])
      const varNames = []
      for (const prod of all) {
        for (const v of (Array.isArray(prod.variationsData) ? prod.variationsData : [])) {
          const n = v.name || 'Precificação'
          if (!varNames.includes(n)) varNames.push(n)
        }
      }
      const rows = [...all]
        .sort((a,b) => String(a.name||'').localeCompare(String(b.name||''), 'pt-BR'))
        .map(prod => {
          const row = {
            'Código': prod.reference ?? prod.code ?? '',
            'Nome': prod.name || '',
            'Categoria': categoriesById[prod.categoryId] || '',
            'Fornecedor': prod.supplier || '',
          }
          const vars = Array.isArray(prod.variationsData) ? prod.variationsData : []
          if (varNames.length === 0) {
            row['Custo'] = Number(prod.cost || 0)
            row['Preço'] = Number(prod.salePrice || 0)
          } else {
            for (const n of varNames) {
              const v = vars.find(x => (x.name || 'Precificação') === n)
              row[`Custo ${n}`] = v ? Number(v.cost || 0) : null
              row[`Preço ${n}`] = v ? Number(v.salePrice ?? v.price ?? 0) : null
            }
          }
          row['Estoque'] = Number(prod.stock || 0)
          row['Estoque Mínimo'] = Number(prod.stockMin || 0)
          row['Ativo'] = (prod.active ?? true) ? 'Sim' : 'Não'
          row['Exibir no Catálogo'] = prod.showInCatalog ? 'Sim' : 'Não'
          row['Destaque'] = prod.featured ? 'Sim' : 'Não'
          return row
        })
      const ws = XLSX.utils.json_to_sheet(rows)
      ws['!cols'] = Object.keys(rows[0] || {}).map(k => ({ wch: Math.max(12, Math.min(38, k.length + 8)) }))
      const range = XLSX.utils.decode_range(ws['!ref'])
      for (let r = range.s.r + 1; r <= range.e.r; r++) {
        for (let c = range.s.c; c <= range.e.c; c++) {
          const cell = ws[XLSX.utils.encode_cell({ r, c })]
          const header = ws[XLSX.utils.encode_cell({ r: range.s.r, c })]?.v || ''
          if (cell && typeof cell.v === 'number' && /^(Custo|Preço)/.test(String(header))) cell.z = '"R$" #,##0.00'
        }
      }
      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, ws, 'Produtos')
      const hoje = new Date()
      const pad = (n) => String(n).padStart(2, '0')
      XLSX.writeFile(wb, `produtos-${hoje.getFullYear()}-${pad(hoje.getMonth()+1)}-${pad(hoje.getDate())}.xlsx`)
    } catch (error) {
      console.error(error)
      alert('Erro ao exportar os produtos.')
    } finally {
      setSavingAction(false)
    }
  }

  return (
    <div>
      {/* Modal de Aviso de Permissão */}
      {showPermissionModal && (
        <div className="fixed inset-0 z-[100] bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-gray-800 rounded-lg shadow-xl max-w-sm w-full p-6 animate-fade-in">
            <div className="flex flex-col items-center text-center">
              <div className="w-12 h-12 rounded-full bg-red-100 dark:bg-red-900/30 flex items-center justify-center mb-4">
                <svg className="w-6 h-6 text-red-600 dark:text-red-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                </svg>
              </div>
              <h3 className="text-lg font-medium text-gray-900 dark:text-white mb-2">Acesso Negado</h3>
              <p className="text-sm text-gray-500 dark:text-gray-400 mb-6">
                Você não tem permissão para realizar esta ação. Contate o administrador do sistema.
              </p>
              <button
                onClick={() => setShowPermissionModal(false)}
                className="w-full px-4 py-2 bg-gray-100 hover:bg-gray-200 dark:bg-gray-700 dark:hover:bg-gray-600 text-gray-900 dark:text-white rounded-lg text-sm font-medium transition-colors"
              >
                Entendi
              </button>
            </div>
          </div>
        </div>
      )}

      {reportOpen && (
        <div className="fixed inset-0 z-[120] bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-gray-800 rounded-lg shadow-xl w-full max-w-6xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="p-4 border-b dark:border-gray-700 flex items-center justify-between gap-3">
              <div className="text-lg font-semibold text-gray-800 dark:text-white">Relatório de Produtos</div>
              <div className="flex items-center gap-3">
                <div className="text-sm text-gray-600 dark:text-gray-300 flex items-center gap-2">
                  <span>Formato:</span>
                  <select value={reportFormat} onChange={e => setReportFormat(e.target.value)} className="border rounded px-2 py-1 text-sm bg-white dark:bg-gray-700 dark:text-gray-100 dark:border-gray-600">
                    <option value="A4">A4</option>
                    <option value="Térmica 80mm">Térmica 80mm</option>
                    <option value="Térmica 58mm">Térmica 58mm</option>
                  </select>
                </div>
                <button onClick={handlePrintReport} className="px-3 py-2 rounded text-sm bg-green-600 text-white hover:bg-green-700 shadow-sm transition-all">
                  Imprimir
                </button>
                <button onClick={() => setReportOpen(false)} className="text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200">✕</button>
              </div>
            </div>

            <div className="p-4 overflow-y-auto bg-gray-50 dark:bg-gray-900/30">
              {/* Barra de Filtros do Relatório */}
              <div className="mb-4 p-4 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800">
                <div className="flex items-center justify-between mb-3 gap-3 flex-wrap">
                  <div className="text-sm font-semibold text-gray-800 dark:text-white flex items-center gap-2">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className="text-green-600 dark:text-green-400 shrink-0">
                      <path d="M3 5h18M6 12h12M10 19h4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                    </svg>
                    Filtros do Relatório
                  </div>
                  <button
                    onClick={resetReportFilters}
                    className="text-xs font-medium px-3 py-1.5 rounded border border-gray-200 dark:border-gray-600 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors shrink-0"
                  >
                    Limpar filtros
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
                  {/* Busca */}
                  <div className="lg:col-span-2">
                    <label className="block text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400 mb-1">
                      Buscar produto
                    </label>
                    <input
                      value={reportFilters.search}
                      onChange={e => setRf({ search: e.target.value })}
                      placeholder="Nome, referência, código, barras…"
                      className="w-full text-sm border rounded px-3 py-2 bg-gray-50 dark:bg-gray-700 border-gray-200 dark:border-gray-600 text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-1 focus:ring-green-500"
                    />
                  </div>

                  {/* Status */}
                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400 mb-1">
                      Status
                    </label>
                    <select
                      value={reportFilters.status}
                      onChange={e => setRf({ status: e.target.value })}
                      className="w-full text-sm border rounded px-3 py-2 bg-gray-50 dark:bg-gray-700 border-gray-200 dark:border-gray-600 text-gray-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-green-500"
                    >
                      <option value="all">Todos</option>
                      <option value="active">Somente Ativos</option>
                      <option value="inactive">Somente Inativos</option>
                    </select>
                  </div>

                  {/* Categoria */}
                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400 mb-1">
                      Categoria
                    </label>
                    <select
                      value={reportFilters.categoryId || ''}
                      onChange={e => setRf({ categoryId: e.target.value || null })}
                      className="w-full text-sm border rounded px-3 py-2 bg-gray-50 dark:bg-gray-700 border-gray-200 dark:border-gray-600 text-gray-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-green-500"
                    >
                      <option value="">Todas as categorias</option>
                      {(categories || [])
                        .filter(c => c?.id)
                        .sort((a, b) => String(a?.name || '').localeCompare(String(b?.name || ''), 'pt-BR'))
                        .map(c => (
                          <option key={c.id} value={c.id}>{c.name || c.id}</option>
                        ))}
                    </select>
                  </div>

                  {/* Fornecedor */}
                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400 mb-1">
                      Fornecedor
                    </label>
                    <select
                      value={reportFilters.supplier || ''}
                      onChange={e => setRf({ supplier: e.target.value || null })}
                      className="w-full text-sm border rounded px-3 py-2 bg-gray-50 dark:bg-gray-700 border-gray-200 dark:border-gray-600 text-gray-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-green-500"
                    >
                      <option value="">Todos os fornecedores</option>
                      {uniqueSuppliers.map(s => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  </div>

                  {/* Estoque */}
                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400 mb-1">
                      Estoque
                    </label>
                    <select
                      value={reportFilters.stock}
                      onChange={e => setRf({ stock: e.target.value })}
                      className="w-full text-sm border rounded px-3 py-2 bg-gray-50 dark:bg-gray-700 border-gray-200 dark:border-gray-600 text-gray-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-green-500"
                    >
                      <option value="all">Todos</option>
                      <option value="with">Com estoque</option>
                      <option value="none">Sem estoque</option>
                    </select>
                  </div>

                  {/* Promoção */}
                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400 mb-1">
                      Em promoção
                    </label>
                    <select
                      value={reportFilters.promo}
                      onChange={e => setRf({ promo: e.target.value })}
                      className="w-full text-sm border rounded px-3 py-2 bg-gray-50 dark:bg-gray-700 border-gray-200 dark:border-gray-600 text-gray-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-green-500"
                    >
                      <option value="all">Todos</option>
                      <option value="yes">Somente com promoção</option>
                      <option value="no">Sem promoção</option>
                    </select>
                  </div>
                </div>

                {/* Resumo filtros ativos */}
                {(reportFilters.status !== 'all' || reportFilters.categoryId || reportFilters.supplier || reportFilters.stock !== 'all' || reportFilters.promo !== 'all' || reportFilters.search.trim()) && (
                  <div className="mt-3 pt-3 border-t border-gray-100 dark:border-gray-700 flex flex-wrap gap-2 text-[11px]">
                    <span className="text-gray-500 dark:text-gray-400 font-medium shrink-0">Filtros ativos:</span>
                    {reportFilters.search.trim() && (
                      <span className="px-2 py-1 rounded bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 font-medium">
                        Busca: "{reportFilters.search}"
                      </span>
                    )}
                    {reportFilters.status !== 'all' && (
                      <span className="px-2 py-1 rounded bg-green-50 dark:bg-green-900/30 text-green-700 dark:text-green-300 font-medium">
                        {reportFilters.status === 'active' ? 'Apenas ativos' : 'Apenas inativos'}
                      </span>
                    )}
                    {reportFilters.categoryId && (
                      <span className="px-2 py-1 rounded bg-purple-50 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300 font-medium">
                        Categoria: {categoriesById[reportFilters.categoryId] || reportFilters.categoryId}
                      </span>
                    )}
                    {reportFilters.supplier && (
                      <span className="px-2 py-1 rounded bg-yellow-50 dark:bg-yellow-900/30 text-yellow-800 dark:text-yellow-300 font-medium">
                        Fornecedor: {reportFilters.supplier}
                      </span>
                    )}
                    {reportFilters.stock !== 'all' && (
                      <span className="px-2 py-1 rounded bg-pink-50 dark:bg-pink-900/30 text-pink-700 dark:text-pink-300 font-medium">
                        {reportFilters.stock === 'with' ? 'Com estoque' : 'Sem estoque'}
                      </span>
                    )}
                    {reportFilters.promo !== 'all' && (
                      <span className="px-2 py-1 rounded bg-orange-50 dark:bg-orange-900/30 text-orange-700 dark:text-orange-300 font-medium">
                        {reportFilters.promo === 'yes' ? 'Em promoção' : 'Sem promoção'}
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div ref={reportContentRef} className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-4">
                <h1 className="text-xl font-bold text-gray-900 dark:text-white">Relatório de Produtos</h1>
                <div className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                  Gerado em {new Date().toLocaleString('pt-BR')}
                </div>

                <div className={`mt-4 grid grid-cols-2 ${((isOwner || perms.products?.viewCost) ? 'sm:grid-cols-7' : 'sm:grid-cols-6')} gap-2`}>
                  <div className="rounded-lg border border-gray-200 dark:border-gray-700 p-3">
                    <div className="text-[10px] text-gray-500 dark:text-gray-400 font-semibold uppercase">Total</div>
                    <div className="text-lg font-bold text-gray-900 dark:text-white">{reportSummary.total}</div>
                  </div>
                  <div className="rounded-lg border border-gray-200 dark:border-gray-700 p-3">
                    <div className="text-[10px] text-gray-500 dark:text-gray-400 font-semibold uppercase">Ativos</div>
                    <div className="text-lg font-bold text-green-700 dark:text-green-400">{reportSummary.active}</div>
                  </div>
                  <div className="rounded-lg border border-gray-200 dark:border-gray-700 p-3">
                    <div className="text-[10px] text-gray-500 dark:text-gray-400 font-semibold uppercase">Inativos</div>
                    <div className="text-lg font-bold text-red-700 dark:text-red-400">{reportSummary.inactive}</div>
                  </div>
                  <div className="rounded-lg border border-gray-200 dark:border-gray-700 p-3">
                    <div className="text-[10px] text-gray-500 dark:text-gray-400 font-semibold uppercase">Com estoque</div>
                    <div className="text-lg font-bold text-gray-900 dark:text-white">{reportSummary.withStock}</div>
                  </div>
                  <div className="rounded-lg border border-gray-200 dark:border-gray-700 p-3">
                    <div className="text-[10px] text-gray-500 dark:text-gray-400 font-semibold uppercase">Sem estoque</div>
                    <div className="text-lg font-bold text-gray-900 dark:text-white">{reportSummary.noStock}</div>
                  </div>
                  {(isOwner || perms.products?.viewCost) && (
                    <div className="rounded-lg border border-gray-200 dark:border-gray-700 p-3">
                      <div className="text-[10px] text-gray-500 dark:text-gray-400 font-semibold uppercase">Custo estoque</div>
                      <div className="text-lg font-bold text-gray-900 dark:text-white">{money(reportSummary.stockCost || 0)}</div>
                    </div>
                  )}
                  <div className="rounded-lg border border-gray-200 dark:border-gray-700 p-3">
                    <div className="text-[10px] text-gray-500 dark:text-gray-400 font-semibold uppercase">Valor venda</div>
                    <div className="text-lg font-bold text-gray-900 dark:text-white">{money(reportSummary.stockSaleValue || 0)}</div>
                  </div>
                </div>

                <div className="mt-4 overflow-x-auto">
                  {isCaching && reportProducts.length === 0 ? (
                    <div className="text-sm text-gray-600 dark:text-gray-400 py-6">Carregando todos os produtos…</div>
                  ) : reportProducts.length === 0 ? (
                    <div className="text-sm text-gray-600 dark:text-gray-400 py-6">Nenhum produto encontrado.</div>
                  ) : (
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="bg-gray-100 dark:bg-gray-700/50 text-gray-700 dark:text-gray-200">
                          <th className="border border-gray-200 dark:border-gray-700 p-2 text-left">Produto</th>
                          <th className="border border-gray-200 dark:border-gray-700 p-2 text-left">Categoria</th>
                          <th className="border border-gray-200 dark:border-gray-700 p-2 text-left">Fornecedor</th>
                          <th className="border border-gray-200 dark:border-gray-700 p-2 text-left">Código</th>
                          {(isOwner || perms.products?.viewCost) && <th className="border border-gray-200 dark:border-gray-700 p-2 text-right">Custo</th>}
                          <th className="border border-gray-200 dark:border-gray-700 p-2 text-right">Preço</th>
                          <th className="border border-gray-200 dark:border-gray-700 p-2 text-right">Promo</th>
                          <th className="border border-gray-200 dark:border-gray-700 p-2 text-center">Variações</th>
                          <th className="border border-gray-200 dark:border-gray-700 p-2 text-right">Estoque</th>
                          <th className="border border-gray-200 dark:border-gray-700 p-2 text-center">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {reportProducts.map(p => {
                          const statusActive = p?.active !== false
                          const categoryName = categoriesById[p?.categoryId] || '—'
                          const supplierName = String(p?.supplier || '').trim() ? String(p.supplier) : '—'
                          const code = String(p?.reference || p?.code || p?.barcode || '').trim() || '—'
                          const variationsCount = Number(p?.variations || (Array.isArray(p?.variationsData) ? p.variationsData.length : 0) || 0)
                          return (
                            <tr key={p.id} className="text-gray-800 dark:text-gray-100">
                              <td className="border border-gray-200 dark:border-gray-700 p-2">
                                <div className="font-semibold">{p.name || '—'}</div>
                                {String(p?.reference || '').trim() ? (
                                  <div className="text-[10px] text-gray-500 dark:text-gray-400">Ref: {p.reference}</div>
                                ) : null}
                              </td>
                              <td className="border border-gray-200 dark:border-gray-700 p-2">{categoryName}</td>
                              <td className="border border-gray-200 dark:border-gray-700 p-2">{supplierName}</td>
                              <td className="border border-gray-200 dark:border-gray-700 p-2">{code}</td>
                              {(isOwner || perms.products?.viewCost) && <td className="border border-gray-200 dark:border-gray-700 p-2 text-right">{money(p.cost || 0)}</td>}
                              <td className="border border-gray-200 dark:border-gray-700 p-2 text-right">{money(p.salePrice ?? p.priceMin ?? 0)}</td>
                              <td className="border border-gray-200 dark:border-gray-700 p-2 text-right">{p.promoPrice != null ? money(p.promoPrice) : '—'}</td>
                              <td className="border border-gray-200 dark:border-gray-700 p-2 text-center">{variationsCount}</td>
                              <td className={`border border-gray-200 dark:border-gray-700 p-2 text-right ${getStockTextColorClass(p.stock, p.stockMin)}`}>{Number(p.stock || 0)}</td>
                              <td className="border border-gray-200 dark:border-gray-700 p-2 text-center">
                                <span className={statusActive ? 'text-green-700 dark:text-green-400 font-semibold' : 'text-red-700 dark:text-red-400 font-semibold'}>
                                  {statusActive ? 'Ativo' : 'Inativo'}
                                </span>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tabs no topo: rolável no mobile */}
      <div className="mb-3">
        <div className="flex items-center gap-3 text-sm overflow-x-auto whitespace-nowrap md:overflow-visible scrollbar-none -mx-2 px-2">
          {tabs.map(t => (
            <button
              key={t.key}
              className={`shrink-0 inline-flex px-2 py-1 ${tab===t.key ? 'text-green-700 dark:text-green-400 font-medium border-b-2 border-green-600 dark:border-green-500' : 'text-gray-600 dark:text-gray-400'}`}
              onClick={()=>{ setTab(t.key); setOptionsOpen(false); setCatOptionsOpen(false); setSupOptionsOpen(false) }}
            >{t.label}</button>
          ))}
        </div>
      </div>

      {['produto', 'categorias', 'fornecedores'].includes(tab) && (
        <div className="md:hidden mb-2">
          <button
            className="w-full px-4 py-2 rounded bg-green-600 text-white text-sm font-medium hover:bg-green-700"
            onClick={addNew}
          >
            + Novo
          </button>
        </div>
      )}

      {/* Toolbar de busca com botões à direita */}
      <div className="flex flex-col md:flex-row justify-between items-center gap-2">
        <div className="flex items-center gap-2 w-full md:w-auto">
          <div className="relative w-full md:w-64">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
              <svg className="h-4 w-4 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
            </div>
            <input 
              value={query} 
              onChange={e=>setQuery(e.target.value)} 
              placeholder="Pesquisar..." 
              className="pl-10 pr-3 py-2 border rounded w-full bg-gray-100 dark:bg-gray-700 text-sm focus:outline-none focus:ring-1 focus:ring-green-500 border-gray-200 dark:border-gray-600 text-gray-900 dark:text-white placeholder-gray-500 dark:placeholder-gray-400" 
            />
          </div>

          {/* Filtros */}
          <button
            className="md:hidden h-9 w-9 shrink-0 rounded border flex items-center justify-center bg-gray-50 dark:bg-gray-700 border-gray-200 dark:border-gray-600 text-gray-500 dark:text-gray-400"
            aria-label="Filtros"
            title="Filtros"
            onClick={()=>setShowFilters(x=>!x)}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
              <path d="M3 5h18M6 12h12M10 19h4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </button>
          <button className="hidden md:inline-flex items-center gap-2 px-3 py-2 rounded border text-sm font-medium text-gray-700 dark:text-gray-200 bg-gray-50 dark:bg-gray-700 hover:bg-gray-100 dark:hover:bg-gray-600 border-gray-200 dark:border-gray-600" onClick={()=>setShowFilters(x=>!x)}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M3 5h18M6 12h12M10 19h4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
            Filtros
          </button>

          {/* Alternador de visualização */}
          <button 
            className="px-3 py-2 rounded border text-sm text-gray-500 dark:text-gray-400 bg-gray-50 dark:bg-gray-700 hover:bg-gray-100 dark:hover:bg-gray-600 border-gray-200 dark:border-gray-600 transition-colors" 
            onClick={()=>setViewMode(viewMode==='list'?'grid':'list')}
            title={viewMode === 'list' ? "Visualizar em Grade" : "Visualizar em Lista"}
          >
            {viewMode === 'list' ? (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="3" width="7" height="7"></rect>
                <rect x="14" y="3" width="7" height="7"></rect>
                <rect x="14" y="14" width="7" height="7"></rect>
                <rect x="3" y="14" width="7" height="7"></rect>
              </svg>
            ) : (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="8" y1="6" x2="21" y2="6"></line>
                <line x1="8" y1="12" x2="21" y2="12"></line>
                <line x1="8" y1="18" x2="21" y2="18"></line>
                <line x1="3" y1="6" x2="3.01" y2="6"></line>
                <line x1="3" y1="12" x2="3.01" y2="12"></line>
                <line x1="3" y1="18" x2="3.01" y2="18"></line>
              </svg>
            )}
          </button>
        </div>

        <div className="flex items-center gap-3 flex-wrap justify-end">
          {PERSISTENT_CACHE_ENABLED && tab === 'produto' && (
            <div className="flex items-center gap-2 flex-wrap justify-end">
              {cacheSyncing || isCaching ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 text-[11px] font-medium">
                  <span className="inline-block h-3 w-3 rounded-full border-2 border-current border-t-transparent animate-spin"></span>
                  {cacheLoadedFromDisk ? 'Sincronizando…' : 'Baixando produtos…'}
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
              ) : cachedProducts ? (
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
            <div className="hidden md:flex items-center gap-2 text-gray-500 dark:text-gray-300 text-sm">
              <span className="inline-block h-4 w-4 rounded-full border-2 border-current border-t-transparent animate-spin"></span>
              <span>Carregando…</span>
            </div>
          )}
          {/* Opções — somente aba Produto (cada aba tem a sua) */}
          {tab === 'produto' && (
          <div className="relative hidden md:inline-block">
            <button 
              className="px-4 py-2 rounded border border-green-500 text-green-600 dark:text-green-400 text-sm font-medium hover:bg-green-50 dark:hover:bg-green-900/30"
              onClick={() => setOptionsOpen(!optionsOpen)}
            >
              <span className="inline-flex items-center gap-2">{savingAction && <SaveSpinner />}{savingAction ? 'Processando...' : 'Opções'}</span>
            </button>
            {optionsOpen && (
              <div className="absolute top-full left-0 mt-1 w-40 bg-white dark:bg-gray-800 rounded-lg shadow-xl border dark:border-gray-700 z-50 py-1">
                 {(isOwner || perms.products?.view) && (
                 <button 
                  className="w-full text-left px-4 py-2 hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-2 text-sm text-gray-700 dark:text-gray-200"
                  onClick={() => { setOptionsOpen(false); setShowLabelsScreen(true); }}
                >
                  <svg className="w-4 h-4 text-gray-500 dark:text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                     <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A1.994 1.994 0 013 12V7a4 4 0 014-4z" />
                   </svg>
                   Etiquetas
                 </button>
                 )}
                 {(isOwner || perms.products?.edit) && (
                 <button 
                   className="w-full text-left px-4 py-2 hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-2 text-sm text-gray-700 dark:text-gray-200"
                   onClick={() => { setOptionsOpen(false); setPricingModalOpen(true); }}
                 >
                   <svg className="w-4 h-4 text-gray-500 dark:text-gray-400" viewBox="0 0 24 24" fill="none" stroke="currentColor">
                     <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 6v12m6-6H6" />
                   </svg>
                   Precificações
                 </button>
                 )}
                 {(isOwner || perms.products?.view) && (
                 <button 
                   className="w-full text-left px-4 py-2 hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-2 text-sm text-gray-700 dark:text-gray-200"
                   onClick={openReport}
                 >
                   <svg className="w-4 h-4 text-gray-500 dark:text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                     <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 17v-2m3 2v-6m3 6V7m4 14H5a2 2 0 01-2-2V5a2 2 0 012-2h14a2 2 0 012 2v14a2 2 0 01-2 2z" />
                   </svg>
                   Relatório
                 </button>
                 )}
                 {(isOwner || perms.products?.edit) && (
                 <button
                   className="w-full text-left px-4 py-2 hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-2 text-sm text-gray-700 dark:text-gray-200 disabled:opacity-40 disabled:cursor-not-allowed"
                   onClick={() => openBulkFeatured('on')}
                   disabled={!selected || selected.size === 0 || savingAction}
                 >
                   <span>⭐</span>
                   Destacar selecionados
                 </button>
                 )}
                 {(isOwner || perms.products?.edit) && (
                 <button
                   className="w-full text-left px-4 py-2 hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-2 text-sm text-gray-700 dark:text-gray-200 disabled:opacity-40 disabled:cursor-not-allowed"
                   onClick={() => openBulkFeatured('off')}
                   disabled={!selected || selected.size === 0 || savingAction}
                 >
                   <span>⭕</span>
                   Remover destaque dos selecionados
                 </button>
                 )}
                 {(isOwner || perms.products?.edit) && (
                 <button
                   className="w-full text-left px-4 py-2 hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-2 text-sm text-gray-700 dark:text-gray-200 disabled:opacity-40 disabled:cursor-not-allowed"
                   onClick={() => openBulkFeatured('off-all')}
                   disabled={savingAction}
                 >
                   <span>✨</span>
                   Remover destaque de TODOS os produtos
                 </button>
                 )}
                 {(isOwner || perms.products?.delete) && (
                 <button 
                   className="w-full text-left px-4 py-2 hover:bg-red-50 dark:hover:bg-red-900/40 flex items-center gap-2 text-sm text-red-600 dark:text-red-400 disabled:opacity-40 disabled:cursor-not-allowed"
                   onClick={openBulkDeleteSelected}
                   disabled={!selected || selected.size === 0 || savingAction}
                 >
                   <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                     <polyline points="3 6 5 6 21 6"></polyline>
                     <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path>
                     <path d="M10 11v6"></path>
                     <path d="M14 11v6"></path>
                     <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"></path>
                   </svg>
                   Excluir selecionados
                 </button>
                 )}
                 {isOwner && (
                 <button 
                    className="w-full text-left px-4 py-2 hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-2 text-sm text-gray-700 dark:text-gray-200"
                    onClick={handleExportProducts}
                    disabled={savingAction}
                  >
                    <svg className="w-4 h-4 text-gray-500 dark:text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                    </svg>
                    Exportar
                  </button>
                  )}

                  {isOwner && (
                  <>
                  <div className="border-t border-gray-100 dark:border-gray-700 my-1"></div>
                  <button
                    type="button"
                    className="w-full text-left px-4 py-2 hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-2 text-sm text-gray-700 dark:text-gray-200 disabled:opacity-50 disabled:cursor-not-allowed"
                    onClick={handleSyncAllProducts}
                    disabled={syncingProduct === BULK_SYNC_KEY || syncFeedback.loading}
                  >
                    <span>{syncingProduct === BULK_SYNC_KEY ? '⏳' : '🚀'}</span>
                    <span>{syncingProduct === BULK_SYNC_KEY ? 'Sincronizando todos os registros...' : 'Sincronizar todos os registros'}</span>
                  </button>
                  <div className="px-4 py-2 flex items-center justify-between hover:bg-gray-50 dark:hover:bg-gray-700 cursor-pointer" onClick={() => setSyncProducts(!syncProducts)}>
                    <span className="text-sm text-gray-700 dark:text-gray-200">Sincronizar produtos</span>
                    <div className={`w-8 h-4 flex items-center rounded-full p-1 duration-300 ease-in-out ${syncProducts ? 'bg-green-500' : 'bg-gray-300 dark:bg-gray-600'}`}>
                      <div className={`bg-white w-3 h-3 rounded-full shadow-md transform duration-300 ease-in-out ${syncProducts ? 'translate-x-3' : ''}`}></div>
                    </div>
                  </div>
                  <div className="px-4 py-2 flex items-center justify-between hover:bg-gray-50 dark:hover:bg-gray-700 cursor-pointer" onClick={handleToggleSyncStockTogether}>
                    <span className="text-sm text-gray-700 dark:text-gray-200">Sincronizar estoque</span>
                    <div className={`w-8 h-4 flex items-center rounded-full p-1 duration-300 ease-in-out ${syncStockTogether ? 'bg-green-500' : 'bg-gray-300 dark:bg-gray-600'}`}>
                      <div className={`bg-white w-3 h-3 rounded-full shadow-md transform duration-300 ease-in-out ${syncStockTogether ? 'translate-x-3' : ''}`}></div>
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`w-full text-left px-4 py-2 flex items-center gap-2 text-sm ${
                      syncStockTogether
                        ? 'text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700'
                        : 'text-gray-400 dark:text-gray-500 cursor-not-allowed'
                    } disabled:opacity-60 disabled:cursor-not-allowed`}
                    onClick={handleRunStockSync}
                    disabled={!syncStockTogether || stockSyncModal.loading}
                    title={!syncStockTogether ? 'Ative a opção "Sincronizar estoque" para liberar esta ação.' : 'Sincronizar estoque agora'}
                  >
                    <span>{stockSyncModal.loading ? '⏳' : '📦'}</span>
                    <span>{stockSyncModal.loading ? 'Validando e sincronizando estoque...' : 'Sincronizar estoque agora'}</span>
                  </button>
                  </>
                  )}
              </div>
            )}
          </div>
          )}

          {/* + Novo */}
          {['produto', 'categorias', 'fornecedores'].includes(tab) && (
            <button className="hidden md:inline-flex px-4 py-2 rounded bg-green-500 text-white text-sm font-medium hover:bg-green-600" onClick={addNew}>
              + Novo
            </button>
          )}
        </div>
      </div>

      {/* Barra fina de cabeçalho da listagem (oculta no mobile quando tab=produto) */}
      <div className={`mt-2 px-2 py-2 border-b bg-gray-50 dark:bg-gray-700 text-xs lg:text-sm text-gray-600 dark:text-gray-300 font-bold overflow-x-auto border-gray-200 dark:border-gray-600 ${tab==='produto' ? (viewMode === 'list' ? 'hidden md:block' : 'hidden') : ''}`}>
        {tab==='produto' && (isOwner || perms.products?.view) && (
          <div 
            className="grid gap-x-2 min-w-full"
            style={gridCols ? { gridTemplateColumns: gridCols } : {}}
          >
            <div className="flex items-center gap-2 select-none">
              <PrettyCheckbox
                disabled={visibleSelection.totalVisible === 0}
                checked={visibleSelection.totalVisible > 0 && visibleSelection.allVisible}
                indeterminate={visibleSelection.indeterminate}
                onChange={toggleSelectAllVisible}
                ariaLabel="Selecionar todos os produtos visíveis"
                title={(() => {
                  const { totalVisible, selectedCount } = visibleSelection
                  if (totalVisible === 0) return 'Sem produtos visíveis'
                  if (selectedCount === totalVisible) return `Desmarcar ${totalVisible} produto(s) visíveis (filtro atual + página)`
                  if (selectedCount === 0) return `Selecionar todos os ${totalVisible} produto(s) visíveis (filtro atual + página)`
                  return `Selecionar ${totalVisible - selectedCount} produto(s) restante(s) do filtro atual (já marcado ${selectedCount}/${totalVisible})`
                })()}
              />
            </div>
            <div className="flex items-center gap-2">
              <span>Produto ({totalResults})</span>
              {visibleSelection.totalVisible > 0 && (
                <span className="text-[11px] font-medium text-gray-500 dark:text-gray-400 px-2 py-0.5 rounded bg-gray-100 dark:bg-gray-700/50 whitespace-nowrap">
                  {(() => {
                    const { selectedCount, totalVisible } = visibleSelection
                    const globalSelected = selected.size
                    if (globalSelected === 0 || globalSelected === selectedCount) {
                      return `${selectedCount}/${totalVisible} pág.`
                    }
                    return `${selectedCount}/${totalVisible} pág. · ${globalSelected} total`
                  })()}
                </span>
              )}
            </div>
          {showExtras && (isOwner || perms.products?.viewCost) && <div className="text-right pr-2">Custo</div>}
          {showExtras && <div>Código</div>}
          {showExtras && <div className="text-center">Atualizado </div>}
            {showExtras && <div className="text-center">Hora</div>}
            {showExtras && <div className="text-center">Funcionário</div>}
            <div className="text-right">Preço</div>
            <div className="text-right">Estoque</div>
            <div className="text-right">Status</div>
            <div></div>
          </div>
        )}
        {tab==='categorias' && (
          <div className="grid grid-cols-[1fr_8rem_6rem]">
            <div>Categorias ({filteredCategories.length})</div>
            <div className="text-right">Status</div>
            <div></div>
          </div>
        )}
        {tab==='fornecedores' && (
          <div className="grid grid-cols-[1fr_8rem_6rem]">
            <div>Fornecedores ({suppliers.length})</div>
            <div className="text-right">Status</div>
            <div></div>
          </div>
        )}
      </div>

      <div className="mt-4">
        {(tab==='produto' && (isOwner || perms.products?.view)) ? (
          <>
          {viewMode === 'grid' ? (
             <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
               {loading && paginatedResults.length === 0 && Array.from({length: 12}).map((_,i)=>(
                 <div key={`sk-${i}`} className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-3 animate-pulse">
                   <div className="aspect-square mb-2 bg-gray-100 dark:bg-gray-700 rounded-md"></div>
                   <div className="h-3 bg-gray-200 dark:bg-gray-600 rounded w-3/4 mb-2"></div>
                   <div className="h-3 bg-gray-200 dark:bg-gray-600 rounded w-1/3"></div>
                 </div>
               ))}
               {!loading && paginatedResults.map(p => {
                 const clientFinal = getClientFinalPrice(p)
                 const priceText = clientFinal.toLocaleString('pt-BR',{style:'currency',currency:'BRL'})
                 const stock = Number(p.stock ?? 0)
                 const stockBadge = getStockTextColorClass(stock, p.stockMin, { light: true })
                 return (
                   <div 
                     key={p.id}
                     className="relative bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 hover:shadow-md transition-all p-3 flex flex-col h-full cursor-pointer group animate-fade-in"
                     onClick={() => (isOwner || perms.products?.edit) && startEdit(p)}
                   >
                     {/* Imagem */}
                     <div className="relative aspect-square mb-2 bg-gray-100 dark:bg-gray-700 rounded-md overflow-hidden flex items-center justify-center">
                       {p.imageUrl ? (
                         <img src={p.imageUrl} alt={p.name} loading="lazy" decoding="async" className="object-cover w-full h-full" />
                       ) : (
                         <svg className="w-10 h-10 text-gray-300 dark:text-gray-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                           <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                         </svg>
                       )}
                       {/* Star Icon (Top Left) */}
                      {p.featured && (
                      <div className="absolute top-1 left-1">
                         <svg className="w-5 h-5 text-yellow-400 drop-shadow-sm" fill="currentColor" viewBox="0 0 20 20">
                           <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
                         </svg>
                      </div>
                      )}
                    </div>

                    {/* Nome */}
                    <h3 className="text-xs font-medium text-gray-900 dark:text-white line-clamp-2 leading-tight mb-1" title={p.name}>
                       {p.name}
                     </h3>

                    {/* Estoque (único, 1 vez por produto) */}
                    <div className={`text-[11px] mb-1 font-medium whitespace-nowrap ${stockBadge}`}>
                      Estoque: {stock.toLocaleString('pt-BR')}
                    </div>

                    {/* Footer (Preço e Ações) */}
                    <div className="mt-auto pt-2 flex items-end justify-between gap-2">
                      <div className="font-bold text-gray-900 dark:text-white whitespace-nowrap">
                        {priceText}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {/* Tag Icon */}
                        <svg className="w-4 h-4 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A1.994 1.994 0 013 12V7a4 4 0 014-4z" />
                        </svg>
                        {/* Botão de precificações (só aparece se tiver variações) */}
                        {(Array.isArray(p.variationsData) && p.variationsData.length > 0) && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              toggleGridRow(p.id)
                            }}
                            aria-label={gridOpenRows.has(p.id) ? 'Fechar precificações' : 'Abrir precificações'}
                            title={gridOpenRows.has(p.id) ? 'Fechar precificações' : 'Abrir precificações'}
                            className="inline-flex h-6 w-6 items-center justify-center rounded border bg-white dark:bg-gray-700 hover:bg-gray-50 dark:hover:bg-gray-600 border-gray-200 dark:border-gray-600 text-gray-500 dark:text-gray-400 transition-all"
                          >
                            <svg
                              className={`${gridOpenRows.has(p.id) ? '' : 'rotate-180'} transition-transform`}
                              width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
                            >
                              <polyline points="18 15 12 9 6 15"></polyline>
                            </svg>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Painel de precificações expandido no card de grade (com animação) */}
                    {(Array.isArray(p.variationsData) && p.variationsData.length > 0) && gridOpenRows.has(p.id) && (
                      <div className="mt-2 -mx-3 -mb-3">
                        <div className={`overflow-hidden transition-all duration-200 ease-in-out ${gridOpenRows.has(p.id) ? 'max-h-[520px] opacity-100' : 'max-h-0 opacity-0'} border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900/40`}>
                          <div className="px-3 py-3 space-y-2">
                            {p.variationsData.map((v, idx) => {
                              const sale = Number(v?.salePrice ?? 0)
                              const promo = v?.promoPrice != null ? Number(v.promoPrice) : null
                              const price = promo != null ? promo : sale
                              return (
                                <div key={idx} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 text-xs text-gray-700 dark:text-gray-200">
                                  <div className="min-w-0">
                                    <div className="truncate font-medium" title={v?.name || v?.label || `Variação ${idx+1}`}>
                                      {v?.name || v?.label || `Variação ${idx+1}`}
                                    </div>
                                    {(v.reference) && (
                                      <div className="mt-0.5 flex flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-gray-500 dark:text-gray-400">
                                        <span className="truncate max-w-[10rem]">Cód: {v.reference}</span>
                                      </div>
                                    )}
                                  </div>
                                  <div className="text-right whitespace-nowrap pt-[1px] tabular-nums font-semibold">
                                    {promo != null && promo < sale ? (
                                      <div className="flex flex-col items-end">
                                        <span className="text-[10px] text-gray-400 dark:text-gray-500 line-through">
                                          {sale.toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}
                                        </span>
                                        <span className="text-green-600 dark:text-green-400">
                                          {price.toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}
                                        </span>
                                      </div>
                                    ) : (
                                      <span className="text-gray-900 dark:text-white">
                                        {price.toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              )
                            })}
                          </div>
                        </div>
                      </div>
                    )}

                  </div>
                )})}
              </div>
          ) : (
          <div className="bg-white dark:bg-gray-800 rounded-lg shadow overflow-x-auto">
            {loading && paginatedResults.length === 0 && (
              <div className="divide-y dark:divide-gray-700">
                {Array.from({length: 8}).map((_,i)=>(
                  <div key={`row-sk-${i}`} className="grid grid-cols-[1.5rem_1fr_auto_auto] md:grid-cols-none gap-x-2 items-center px-2 py-3 animate-pulse">
                    <div className="h-4 w-4 bg-gray-200 dark:bg-gray-700 rounded"></div>
                    <div className="h-3 bg-gray-200 dark:bg-gray-700 rounded w-2/3"></div>
                    <div className="hidden md:block h-3 bg-gray-200 dark:bg-gray-700 rounded w-24"></div>
                    <div className="hidden md:block h-3 bg-gray-200 dark:bg-gray-700 rounded w-16"></div>
                    <div className="hidden md:block h-3 bg-gray-200 dark:bg-gray-700 rounded w-32"></div>
                    <div className="hidden md:block h-3 bg-gray-200 dark:bg-gray-700 rounded w-10"></div>
                  </div>
                ))}
              </div>
            )}
            {!loading && paginatedResults.map(p => {
              const clientFinal = getClientFinalPrice(p)
              const priceText = clientFinal.toLocaleString('pt-BR',{style:'currency',currency:'BRL'})
              const stock = Number(p.stock ?? 0)
              const reserved = reservedMap[p.id] || 0
              const stockDotClass = getStockDotClass(stock, p.stockMin)
              return (
                <>
                <div 
                  key={p.id} 
                  className="relative grid grid-cols-[1.5rem_1fr_auto_auto] md:grid-cols-none gap-x-2 items-center px-2 py-2 border-b last:border-0 min-w-full hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors dark:border-gray-700 cursor-pointer"
                  style={gridCols ? { gridTemplateColumns: gridCols } : {}}
                  onClick={() => toggleSelect(p.id)}
                >
                  <div onClick={e => e.stopPropagation()}>
                    <PrettyCheckbox ariaLabel={`Selecionar produto ${p.name || ''}`} checked={selected.has(p.id)} onChange={()=>toggleSelect(p.id)} />
                  </div>
                  <div className="text-xs overflow-hidden">
                    <div className="truncate text-gray-900 dark:text-white flex items-center gap-1" title={p.name}>
                      {p.featured && (
                        <span className="text-yellow-400 text-base">★</span>
                      )}
                      {p.name}
                    </div>
                    <div className="md:hidden text-xs text-gray-500 dark:text-gray-400 flex items-center gap-1 mt-1">
                      Estoque: <span className={getStockTextColorClass(stock, p.stockMin, { light: true })}>{stock.toLocaleString('pt-BR')}</span>
                      <span className={stockDotClass} />
                    </div>
                  </div>
                  {showExtras && (isOwner || perms.products?.viewCost) && (
                    <div className="hidden md:block text-right pr-2 text-xs lg:text-sm text-gray-700 dark:text-gray-300">
                      {(Number(p.cost || 0)).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}
                    </div>
                  )}
                  {showExtras && (
                    <div className="hidden md:block text-xs lg:text-sm text-gray-500 dark:text-gray-400 font-mono">
                      {p.reference || '-'}
                    </div>
                  )}
                  {/* Data de atualização (substituindo prévia de variações) */}
                  {showExtras && (
                    <div className="hidden md:flex text-xs lg:text-sm text-gray-700 dark:text-gray-300 justify-center items-center whitespace-nowrap">
                       {(() => {
                         if (!p.updatedAt) return '—';
                         const d = p.updatedAt.seconds ? new Date(p.updatedAt.seconds * 1000) : new Date(p.updatedAt);
                         return isNaN(d.getTime()) ? '—' : d.toLocaleDateString('pt-BR');
                       })()}
                    </div>
                  )}
                  {showExtras && (
                    <div className="hidden md:flex text-xs lg:text-sm text-gray-700 dark:text-gray-300 justify-center items-center whitespace-nowrap">
                       {(() => {
                         if (!p.updatedAt) return '—';
                         const d = p.updatedAt.seconds ? new Date(p.updatedAt.seconds * 1000) : new Date(p.updatedAt);
                         return isNaN(d.getTime()) ? '—' : d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
                       })()}
                    </div>
                  )}
                  {showExtras && (
                    <div className="hidden md:flex text-xs lg:text-sm text-gray-700 dark:text-gray-300 justify-center items-center truncate px-2" title={p.lastEditedBy || p.createdBy || ''}>
                       {p.lastEditedBy || p.createdBy || '—'}
                    </div>
                  )}
                  <div className="text-right whitespace-nowrap md:whitespace-normal md:text-right md:pl-0 pl-4 justify-self-end flex flex-col items-end justify-center">
                    <div className="text-xs lg:text-sm whitespace-nowrap text-gray-900 dark:text-white">{priceText}</div>
                    {/* Botão sanfona (mobile e desktop) abaixo do preço */}
                    {(Array.isArray(p.variationsData) && p.variationsData.length > 0) && (
                      <div className="mt-1" onClick={e => e.stopPropagation()}>
                        <button
                          type="button"
                          aria-label="Abrir precificações"
                          title="Abrir precificações"
                          className="inline-flex h-6 w-6 items-center justify-center rounded border bg-white dark:bg-gray-700 hover:bg-gray-50 dark:hover:bg-gray-600 border-gray-200 dark:border-gray-600 text-gray-500 dark:text-gray-400"
                          onClick={()=>toggleMobileRow(p.id)}
                        >
                          <svg
                            className={`${mobileOpenRows.has(p.id) ? '' : 'rotate-180'} transition-transform`}
                            width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
                          >
                            <polyline points="18 15 12 9 6 15"></polyline>
                          </svg>
                        </button>
                      </div>
                    )}
                  </div>
                  {/* Div anterior do botão sanfona removida/esvaziada para manter grid, ou ajustada */}
                  <div className="md:hidden text-right hidden"></div>
                  <div className={`hidden md:block text-right text-xs lg:text-sm whitespace-nowrap ${getStockTextColorClass(stock, p.stockMin)}`}>{stock.toLocaleString('pt-BR')}</div>
                  <div className="hidden md:block text-right text-xs lg:text-sm">
                    <div className={`inline-block px-2 py-0.5 rounded text-xs lg:text-sm font-semibold border ${(p.active ?? true) ? 'bg-green-50 text-green-700 border-green-200 dark:bg-green-900/30 dark:text-green-300 dark:border-green-900/50' : 'bg-red-50 text-red-700 border-red-200 dark:bg-red-900/30 dark:text-red-300 dark:border-red-900/50'}`}>{(p.active ?? true) ? 'Ativo' : 'Inativo'}</div>
                  </div>
                  <div className="text-right text-sm relative" onClick={e => e.stopPropagation()}>
                    <button
                      type="button"
                      aria-label="Mais ações"
                      title="Mais ações"
                      className="inline-flex h-8 w-8 items-center justify-center rounded border bg-white dark:bg-gray-700 border-gray-200 dark:border-gray-600 text-gray-500 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-600"
                      onClick={(e) => {
                        e.stopPropagation()
                        const rect = e.currentTarget.getBoundingClientRect()
                        const spaceBelow = window.innerHeight - rect.bottom
                        // Se tiver pouco espaço embaixo (ex: < 320px), abre para cima
                        if (spaceBelow < 320) {
                          setMenuPos({ bottom: window.innerHeight - rect.top + 4, left: rect.right - 224, top: 'auto' })
                        } else {
                          setMenuPos({ top: rect.bottom + 2, left: rect.right - 224, bottom: 'auto' })
                        }
                        setOpenMenuId(openMenuId === p.id ? null : p.id)
                      }}
                    >
                      ⋯
                    </button>
                    {openMenuId === p.id && (
                      <div 
                        className="fixed z-[9999] w-56 bg-white dark:bg-gray-800 border dark:border-gray-700 rounded-lg shadow-lg"
                        style={{ top: menuPos.top, bottom: menuPos.bottom, left: menuPos.left }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="py-2">
                          {(isOwner || perms.products?.edit) && (
                          <button type="button" className="w-full px-3 py-2 text-left text-sm hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-2 text-gray-700 dark:text-gray-200" onClick={()=> { startEdit(p); setOpenMenuId(null); }}>
                            <span>✏️</span>
                            <span>Editar</span>
                          </button>
                          )}
                          {(isOwner || perms.products?.create) && (
                          <button type="button" className="w-full px-3 py-2 text-left text-sm hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-2 text-gray-700 dark:text-gray-200" onClick={()=> handleClone(p)}>
                            <span>📄</span>
                            <span>Clonar</span>
                          </button>
                          )}
                          {(isOwner || perms.products?.edit) && (
                          <button type="button" className="w-full px-3 py-2 text-left text-sm hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-2 text-gray-700 dark:text-gray-200" onClick={()=> handleToggleActive(p)}>
                            <span>{(p.active ?? true) ? '✖️' : '✔️'}</span>
                            <span>{(p.active ?? true) ? 'Inativar' : 'Ativar'}</span>
                          </button>
                          )}
                        {(isOwner || perms.products?.edit) && (
                        <button type="button" className="w-full px-3 py-2 text-left text-sm hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-2 text-gray-700 dark:text-gray-200" onClick={()=> openStockModal(p)}>
                          <span>📦</span>
                          <span>Alterar estoque</span>
                        </button>
                          )}
                          {(isOwner || perms.products?.view || perms.products?.edit) && (
                        <button type="button" className="w-full px-3 py-2 text-left text-sm hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-2 text-gray-700 dark:text-gray-200" onClick={()=> openMovementsModal(p)}>
                          <span>📊</span>
                          <span>Movimentações</span>
                        </button>
                          )}
                        {(isOwner || perms.sales?.viewAll) && (
                        <button type="button" className="w-full px-3 py-2 text-left text-sm hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-2 text-gray-700 dark:text-gray-200" onClick={()=>{ setReservedProduct(p); setReservedOpen(true); setOpenMenuId(null) }}>
                          <span>🔖</span>
                          <span>Reservados</span>
                        </button>
                        )}
                        {(isOwner || perms.products?.edit) && (
                        <button type="button" className="w-full px-3 py-2 text-left text-sm hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-2 text-gray-700 dark:text-gray-200" onClick={()=> handleToggleFeatured(p)}>
                          <span>{(p.featured === true) ? '⭕' : '⭐'}</span>
                          <span>{(p.featured === true) ? 'Remover destaque' : 'Destacar'}</span>
                        </button>
                        )}
                        {(isOwner || perms.products?.delete) && (
                        <button type="button" className="w-full px-3 py-2 text-left text-sm hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-2 text-gray-700 dark:text-gray-200" onClick={()=> openConfirmRemove(p)}>
                          <span>🗂️</span>
                          <span>Excluir do catálogo</span>
                        </button>
                        )}
                        {(isOwner || perms.products?.create) && (
                        <button type="button" className="w-full px-3 py-2 text-left text-sm hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-2 text-gray-700 dark:text-gray-200" onClick={()=> handleSyncProduct(p)} disabled={syncingProduct === p.id}>
                          <span>{syncingProduct === p.id ? '⏳' : '🔁'}</span>
                          <span>{syncingProduct === p.id ? 'Sincronizando...' : 'Sincronizar entre empresas'}</span>
                        </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
                </div>
                  {/* Painel sanfona com variações (somente mobile) com animação */}
                    <div className={`md:hidden px-4 ${mobileOpenRows.has(p.id) ? 'py-2 bg-gray-50 dark:bg-gray-700/50 border-b dark:border-gray-700' : 'py-0'} last:border-0`}>
                      <div className={`overflow-hidden transition-all duration-200 ease-in-out ${mobileOpenRows.has(p.id) ? 'max-h-[480px] opacity-100' : 'max-h-0 opacity-0'}`}>
                        {Array.isArray(p.variationsData) && p.variationsData.length > 0 ? (
                          <div className="space-y-2">
                            {p.variationsData.map((v, idx) => {
                              const sale = Number(v?.salePrice ?? 0)
                              const promo = v?.promoPrice != null ? Number(v.promoPrice) : null
                              const price = promo != null ? promo : sale
                              return (
                                <div key={idx} className="grid grid-cols-[minmax(0,1fr)_6rem] items-center gap-2 text-xs text-gray-700 dark:text-gray-200">
                                  <div className="min-w-0">
                                    <div className="truncate font-medium" title={v?.name || v?.label || `Variação ${idx+1}`}>
                                      {v?.name || v?.label || `Variação ${idx+1}`}
                                    </div>
                                    {v.reference ? (
                                      <div className="mt-0.5 flex flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-gray-500 dark:text-gray-400">
                                        <span className="truncate max-w-[10rem]">Cód: {v.reference}</span>
                                      </div>
                                    ) : null}
                                  </div>
                                  <div className="text-right whitespace-nowrap pt-[1px] tabular-nums font-semibold">
                                    {promo != null && promo < sale ? (
                                      <div className="flex flex-col items-end">
                                        <span className="text-[10px] text-gray-400 dark:text-gray-500 line-through">
                                          {sale.toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}
                                        </span>
                                        <span className="text-green-600 dark:text-green-400">
                                          {price.toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}
                                        </span>
                                      </div>
                                    ) : (
                                      <span className="text-gray-900 dark:text-white">
                                        {price.toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              )
                            })}
                          </div>
                        ) : (
                          <div className="text-xs text-gray-600 dark:text-gray-400 py-2">Sem variações cadastradas</div>
                        )}
                      </div>
                    </div>
                  {/* Painel sanfona com variações (somente desktop) com animação */}
                  <div className={`hidden md:block px-4 ${mobileOpenRows.has(p.id) ? 'py-2 bg-gray-50 border-b' : 'py-0'} last:border-0`}>
                    <div className={`overflow-hidden transition-all duration-200 ease-in-out ${mobileOpenRows.has(p.id) ? 'max-h-[480px] opacity-100' : 'max-h-0 opacity-0'}`}>
                      {Array.isArray(p.variationsData) && p.variationsData.length > 0 ? (
                        <div className="space-y-2">
                          {p.variationsData.map((v, idx) => {
                            const sale = Number(v?.salePrice ?? 0)
                            const promo = v?.promoPrice != null ? Number(v.promoPrice) : null
                            const price = promo != null ? promo : sale
                            return (
                              <div 
                                key={idx} 
                                className="grid gap-x-4 items-center text-xs min-w-full"
                                style={gridCols ? { gridTemplateColumns: gridCols } : {}}
                              >
                                <div></div>
                                <div className={`${showExtras ? 'col-span-5' : 'col-span-2'} truncate`} title={v?.name || v?.label || `Variação ${idx+1}`}>
                                  <span className="font-medium text-gray-700 dark:text-gray-200">{v?.name || v?.label || `Variação ${idx+1}`}</span>
                                  {v.reference ? (<span className="ml-1 text-gray-500 dark:text-gray-400">({v.reference})</span>) : null}
                                </div>
                                <div className="text-right whitespace-nowrap tabular-nums font-semibold">
                                  {promo != null && promo < sale ? (
                                    <span className="text-green-600 dark:text-green-400">
                                      {price.toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}
                                      <span className="ml-2 text-[10px] text-gray-400 dark:text-gray-500 line-through font-normal">
                                        {sale.toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}
                                      </span>
                                    </span>
                                  ) : (
                                    <span className="text-gray-900 dark:text-white">
                                      {price.toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}
                                    </span>
                                  )}
                                </div>
                                <div></div>
                                <div></div>
                              </div>
                            )
                          })}
                        </div>
                      ) : (
                        <div className="text-sm text-gray-600 py-2">Sem variações cadastradas</div>
                      )}
                    </div>
                  </div>
                </>
              )
            })}
          </div>
          )
          }
          <Pagination />
          </>
        ) : (
          tab==='categorias' ? (
            <div className="bg-white dark:bg-gray-800 rounded-lg shadow overflow-hidden">
              {/* Mantém listagem de categorias */}
              <div className="grid grid-cols-[1.5rem_1fr_8rem_2rem] items-center px-4 py-3 text-xs text-gray-500 dark:text-gray-400 border-b dark:border-gray-700">
                <div className="flex items-center leading-none">
                  <PrettyCheckbox
                    ariaLabel="Selecionar todas as categorias visíveis"
                    title="Selecionar todas as categorias visíveis"
                    disabled={filteredCategories.length === 0}
                    checked={filteredCategories.length > 0 && filteredCategories.every(c => catSelected.has(c.id))}
                    indeterminate={catSelected.size > 0 && !filteredCategories.every(c => catSelected.has(c.id)) && filteredCategories.some(c => catSelected.has(c.id))}
                    onChange={() => toggleSelectAllVisibleGeneric(filteredCategories.map(c => c.id), catSelected, setCatSelected)}
                  />
                </div>
                <div className="flex items-center gap-3">
                  <span className="leading-none">Nome</span>
                  {(isOwner || perms.categories?.delete || perms.categories?.edit) && (
                    <div className="relative z-50">
                      <button
                        type="button"
                        onClick={() => setCatOptionsOpen(v => !v)}
                        className="px-3 py-1 rounded border border-green-500 text-green-600 dark:text-green-400 text-xs font-medium hover:bg-green-50 dark:hover:bg-green-900/30"
                      >
                        <span className="inline-flex items-center gap-2">{savingAction && <SaveSpinner />}{savingAction ? 'Processando...' : 'Opções'}</span>
                      </button>
                      {catOptionsOpen && (
                        <div className="absolute top-full left-0 mt-1 w-64 bg-white dark:bg-gray-800 rounded-lg shadow-xl border dark:border-gray-700 z-50 py-1">
                          {(isOwner || perms.categories?.edit) && (
                          <>
                          <button
                            type="button"
                            disabled={catSelected.size === 0 || savingAction}
                            onClick={() => { setCatOptionsOpen(false); handleBulkFeaturedCategories(true) }}
                            className="w-full text-left px-4 py-2 hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-2 text-sm text-gray-700 dark:text-gray-200 disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <span>⭐</span>
                            <span>Destacar selecionadas ({catSelected.size})</span>
                          </button>
                          <button
                            type="button"
                            disabled={catSelected.size === 0 || savingAction}
                            onClick={() => { setCatOptionsOpen(false); handleBulkFeaturedCategories(false) }}
                            className="w-full text-left px-4 py-2 hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-2 text-sm text-gray-700 dark:text-gray-200 disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <span>⭕</span>
                            <span>Remover destaque ({catSelected.size})</span>
                          </button>
                          </>
                          )}
                          {(isOwner || perms.categories?.delete) && (
                          <button
                            type="button"
                            disabled={catSelected.size === 0 || savingAction}
                            onClick={() => { setCatOptionsOpen(false); setConfirmBulkRemoveCategoriesOpen(true) }}
                            className="w-full text-left px-4 py-2 hover:bg-red-50 dark:hover:bg-red-900/40 flex items-center gap-2 text-sm text-red-600 dark:text-red-400 disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <span>🗑️</span>
                            <span>Excluir selecionadas ({catSelected.size})</span>
                          </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
                <div className="text-right">Status</div>
                <div></div>
              </div>
              {filteredCategories.map(c => (
                <div key={c.id} className="grid grid-cols-[1.5rem_1fr_8rem_2rem] items-center px-4 py-3 border-b dark:border-gray-700 last:border-0">
                  <div className="flex items-center leading-none">
                    <PrettyCheckbox ariaLabel={`Selecionar categoria ${c.name || ''}`} checked={catSelected.has(c.id)} onChange={() => toggleCatSelect(c.id)} />
                  </div>
                  <div className="text-sm text-gray-900 dark:text-white">
                    <div className="font-medium cursor-pointer flex items-center gap-2 leading-none" onClick={()=> (isOwner || perms.categories?.edit) && startCategoryEdit(c)}>
                      <span className="leading-none">{c.name}</span>
                      {c.featured && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-yellow-100 text-yellow-800 border border-yellow-300 dark:bg-yellow-900/40 dark:text-yellow-300 dark:border-yellow-700">⭐ Destaque</span>
                      )}
                    </div>
                  </div>
                  <div className="hidden md:block text-sm text-right">
                    <div className={`inline-block px-2 py-0.5 rounded text-xs font-semibold border ${(c.active ?? true) ? 'bg-green-50 text-green-700 border-green-200 dark:bg-green-900/30 dark:text-green-400 dark:border-green-800' : 'bg-red-50 text-red-700 border-red-200 dark:bg-red-900/30 dark:text-red-400 dark:border-red-800'}`}>
                      {(c.active ?? true) ? 'Ativo' : 'Inativo'}
                    </div>
                  </div>
                  <div className="text-right text-sm relative">
                    <button
                      type="button"
                      aria-label="Mais ações de categoria"
                      title="Mais ações"
                      className="inline-flex h-8 w-8 items-center justify-center rounded border dark:border-gray-600 text-gray-500 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-700"
                      onClick={(e) => {
                        e.stopPropagation()
                        const rect = e.currentTarget.getBoundingClientRect()
                        const spaceBelow = window.innerHeight - rect.bottom
                        if (spaceBelow < 250) {
                          setMenuPos({ bottom: window.innerHeight - rect.top + 4, left: rect.right - 224, top: 'auto' })
                        } else {
                          setMenuPos({ top: rect.bottom + 2, left: rect.right - 224, bottom: 'auto' })
                        }
                        setCategoryMenuId(categoryMenuId === c.id ? null : c.id)
                      }}
                    >
                      ⋯
                    </button>
                    {categoryMenuId === c.id && (
                      <div 
                        className="fixed z-[9999] w-56 bg-white dark:bg-gray-800 border dark:border-gray-700 rounded-lg shadow-lg"
                        style={{ top: menuPos.top, bottom: menuPos.bottom, left: menuPos.left }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="py-2">
                          {(isOwner || perms.categories?.bulkPricing) && (
                          <button
                            type="button"
                            className="w-full px-3 py-2 text-left text-sm hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-2 text-gray-700 dark:text-gray-200"
                            onClick={() => openBulkPricing(c)}
                          >
                            <span>⚙️</span>
                            <span>Precificações em massa</span>
                          </button>
                          )}
                          {(isOwner || perms.categories?.create) && (
                          <button
                            type="button"
                            className="w-full px-3 py-2 text-left text-sm hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-2 text-gray-700 dark:text-gray-200"
                            onClick={() => handleCloneCategory(c)}
                          >
                            <span>📄</span>
                            <span>Clonar</span>
                          </button>
                          )}
                          {(isOwner || perms.categories?.delete) && (
                          <button
                            type="button"
                            className="w-full px-3 py-2 text-left text-sm hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-2 text-red-600 dark:text-red-400"
                            onClick={() => openConfirmRemoveCategory(c)}
                          >
                            <span>🗑️</span>
                            <span>Excluir</span>
                          </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : tab==='fornecedores' ? (
            <div className="bg-white dark:bg-gray-800 rounded-lg shadow overflow-hidden">
              <div className="grid grid-cols-[1.5rem_1fr_8rem_2rem] items-center px-4 py-3 text-xs text-gray-500 dark:text-gray-400 border-b dark:border-gray-700">
                <div className="flex items-center leading-none">
                  <PrettyCheckbox
                    ariaLabel="Selecionar todos os fornecedores visíveis"
                    title="Selecionar todos os fornecedores visíveis"
                    disabled={suppliers.length === 0}
                    checked={suppliers.length > 0 && suppliers.every(s => supSelected.has(s.id))}
                    indeterminate={supSelected.size > 0 && !suppliers.every(s => supSelected.has(s.id)) && suppliers.some(s => supSelected.has(s.id))}
                    onChange={() => toggleSelectAllVisibleGeneric(suppliers.map(s => s.id), supSelected, setSupSelected)}
                  />
                </div>
                <div className="flex items-center gap-3">
                  <span className="leading-none">Fornecedor ({suppliers.length})</span>
                  {(isOwner || perms.suppliers?.delete || perms.suppliers?.edit) && (
                    <div className="relative z-50">
                      <button
                        type="button"
                        onClick={() => setSupOptionsOpen(v => !v)}
                        className="px-3 py-1 rounded border border-green-500 text-green-600 dark:text-green-400 text-xs font-medium hover:bg-green-50 dark:hover:bg-green-900/30"
                      >
                        <span className="inline-flex items-center gap-2">{savingAction && <SaveSpinner />}{savingAction ? 'Processando...' : 'Opções'}</span>
                      </button>
                      {supOptionsOpen && (
                        <div className="absolute top-full left-0 mt-1 w-64 bg-white dark:bg-gray-800 rounded-lg shadow-xl border dark:border-gray-700 z-50 py-1">
                          {(isOwner || perms.suppliers?.edit) && (
                          <>
                          <button
                            type="button"
                            disabled={supSelected.size === 0 || savingAction}
                            onClick={() => { setSupOptionsOpen(false); handleBulkFeaturedSuppliers(true) }}
                            className="w-full text-left px-4 py-2 hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-2 text-sm text-gray-700 dark:text-gray-200 disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <span>⭐</span>
                            <span>Destacar selecionados ({supSelected.size})</span>
                          </button>
                          <button
                            type="button"
                            disabled={supSelected.size === 0 || savingAction}
                            onClick={() => { setSupOptionsOpen(false); handleBulkFeaturedSuppliers(false) }}
                            className="w-full text-left px-4 py-2 hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-2 text-sm text-gray-700 dark:text-gray-200 disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <span>⭕</span>
                            <span>Remover destaque ({supSelected.size})</span>
                          </button>
                          </>
                          )}
                          {(isOwner || perms.suppliers?.delete) && (
                          <button
                            type="button"
                            disabled={supSelected.size === 0 || savingAction}
                            onClick={() => { setSupOptionsOpen(false); setConfirmBulkRemoveSuppliersOpen(true) }}
                            className="w-full text-left px-4 py-2 hover:bg-red-50 dark:hover:bg-red-900/40 flex items-center gap-2 text-sm text-red-600 dark:text-red-400 disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <span>🗑️</span>
                            <span>Excluir selecionados ({supSelected.size})</span>
                          </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
                <div className="text-right">Status</div>
                <div></div>
              </div>
              {suppliers.map(s => (
                <div key={s.id} className="grid grid-cols-[1.5rem_1fr_8rem_2rem] items-center px-4 py-3 border-b dark:border-gray-700 last:border-0">
                  <div className="flex items-center leading-none">
                    <PrettyCheckbox ariaLabel={`Selecionar fornecedor ${s.name || ''}`} checked={supSelected.has(s.id)} onChange={() => toggleSupSelect(s.id)} />
                  </div>
                  <div className="text-sm text-gray-900 dark:text-white">
                    <div className="font-medium cursor-pointer flex items-center gap-2 leading-none" onClick={()=> (isOwner || perms.suppliers?.edit) && startSupplierEdit(s)}>
                      <span className="leading-none">{s.name}</span>
                      {s.featured && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-yellow-100 text-yellow-800 border border-yellow-300 dark:bg-yellow-900/40 dark:text-yellow-300 dark:border-yellow-700">⭐ Destaque</span>
                      )}
                    </div>
                  </div>
                  <div className="hidden md:block text-sm text-right">
                    <div className={`px-2 py-1 rounded text-xs ${(s.active ?? true) ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' : 'bg-gray-200 text-gray-700 dark:bg-gray-700 dark:text-gray-400'}`}>{(s.active ?? true) ? 'Ativo' : 'Inativo'}</div>
                  </div>
                  <div className="text-right text-sm relative">
                    <button
                      type="button"
                      aria-label="Mais ações de fornecedor"
                      title="Mais ações"
                      className="inline-flex h-8 w-8 items-center justify-center rounded border dark:border-gray-600 text-gray-500 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-700"
                      onClick={(e) => {
                        e.stopPropagation()
                        const rect = e.currentTarget.getBoundingClientRect()
                        const spaceBelow = window.innerHeight - rect.bottom
                        if (spaceBelow < 250) {
                          setMenuPos({ bottom: window.innerHeight - rect.top + 4, left: rect.right - 224, top: 'auto' })
                        } else {
                          setMenuPos({ top: rect.bottom + 2, left: rect.right - 224, bottom: 'auto' })
                        }
                        setSupplierMenuId(supplierMenuId === s.id ? null : s.id)
                      }}
                    >
                      ⋯
                    </button>
                    {supplierMenuId === s.id && (
                      <div 
                        className="fixed z-[9999] w-56 bg-white dark:bg-gray-800 border dark:border-gray-700 rounded-lg shadow-lg"
                        style={{ top: menuPos.top, bottom: menuPos.bottom, left: menuPos.left }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="py-2">
                          {(isOwner || perms.suppliers?.delete) && (
                          <button
                            type="button"
                            className="w-full px-3 py-2 text-left text-sm hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-2 text-red-600 dark:text-red-400"
                            onClick={() => openConfirmRemoveSupplier(s)}
                          >
                            <span>🗑️</span>
                            <span>Excluir</span>
                          </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : tab === 'movestoque' ? (
            <div className="bg-white dark:bg-gray-800 rounded-lg shadow overflow-hidden">
              <div className="px-4 py-3 border-b dark:border-gray-700 flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-medium text-gray-900 dark:text-white">
                  Movimentações de Estoque ({filteredStoreMovements.length})
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={movementsSearch}
                    onChange={(e) => setMovementsSearch(e.target.value)}
                    placeholder="Buscar produto, obs ou nº..."
                    className="h-9 w-44 sm:w-64 px-3 rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm text-gray-900 dark:text-white"
                  />
                  <select
                    value={movementsTypeFilter}
                    onChange={(e) => setMovementsTypeFilter(e.target.value)}
                    className="h-9 px-2 rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm text-gray-900 dark:text-white"
                  >
                    <option value="all">Todos</option>
                    <option value="in">Entradas</option>
                    <option value="out">Saídas</option>
                  </select>
                </div>
              </div>

              {storeMovementsLoading ? (
                <div className="px-4 py-10 text-center text-sm text-gray-500 dark:text-gray-400">Carregando...</div>
              ) : filteredStoreMovements.length === 0 ? (
                <div className="px-4 py-10 text-center text-sm text-gray-500 dark:text-gray-400">
                  {storeMovements.length === 0 ? 'Nenhuma movimentação registrada.' : 'Nenhuma movimentação encontrada para o filtro.'}
                </div>
              ) : (
                <div>
                  {/* Cabeçalho (desktop) */}
                  <div className="hidden md:grid grid-cols-[9rem_1.3fr_4.5rem_4.5rem_9.5rem_7.5rem_1.3fr] gap-x-3 items-center px-4 py-3 text-xs text-gray-500 dark:text-gray-400 border-b dark:border-gray-700">
                    <div>Data</div>
                    <div className="min-w-0">Produto</div>
                    <div>Tipo</div>
                    <div className="text-right pr-2">Qtd</div>
                    <div className="min-w-0">Motivo</div>
                    <div className="min-w-0">Usuário</div>
                    <div className="min-w-0">Obs</div>
                  </div>
                  {filteredStoreMovements.map((mov) => (
                    <div
                      key={mov.id}
                      className="md:grid md:grid-cols-[9rem_1.3fr_4.5rem_4.5rem_9.5rem_7.5rem_1.3fr] md:gap-x-3 md:items-center px-4 py-3 border-b dark:border-gray-700 last:border-0 text-sm"
                    >
                      <div className="flex items-center justify-between gap-2 md:block">
                        <span className="text-xs text-gray-500 dark:text-gray-400 md:hidden">Data</span>
                        <span className="text-gray-600 dark:text-gray-300 whitespace-nowrap">{formatMovementDate(mov.createdAt || mov.date)}</span>
                      </div>
                      <div className="mt-1 flex items-center justify-between gap-2 md:mt-0 md:block min-w-0 overflow-hidden">
                        <span className="text-xs text-gray-500 dark:text-gray-400 md:hidden">Produto</span>
                        <span className="font-medium text-gray-900 dark:text-white text-right md:text-left truncate" title={mov.productName}>{mov.productName || '-'}</span>
                      </div>
                      <div className="mt-1 flex items-center justify-between gap-2 md:mt-0 md:block">
                        <span className="text-xs text-gray-500 dark:text-gray-400 md:hidden">Tipo</span>
                        <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold border ${mov.type === 'in' ? 'bg-green-50 text-green-700 border-green-200 dark:bg-green-900/30 dark:text-green-400 dark:border-green-800' : 'bg-red-50 text-red-700 border-red-200 dark:bg-red-900/30 dark:text-red-400 dark:border-red-800'}`}>
                          {mov.type === 'in' ? 'Entrada' : 'Saída'}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center justify-between gap-2 md:mt-0 md:block md:text-right">
                        <span className="text-xs text-gray-500 dark:text-gray-400 md:hidden">Qtd</span>
                        <span className="font-semibold text-gray-900 dark:text-white">{mov.quantity}</span>
                      </div>
                      <div className="mt-1 flex items-center justify-between gap-2 md:mt-0 md:block min-w-0 overflow-hidden">
                        <span className="text-xs text-gray-500 dark:text-gray-400 md:hidden">Motivo</span>
                        <span className="text-gray-700 dark:text-gray-300 font-medium truncate" title={getMovementReasonLabel(mov)}>{getMovementReasonLabel(mov)}</span>
                      </div>
                      <div className="mt-1 flex items-center justify-between gap-2 md:mt-0 md:block min-w-0 overflow-hidden">
                        <span className="text-xs text-gray-500 dark:text-gray-400 md:hidden">Usuário</span>
                        <span className="text-gray-500 dark:text-gray-400 truncate">{mov.userName || 'Automático / Sistema'}</span>
                      </div>
                      <div className="mt-1 flex items-center justify-between gap-2 md:mt-0 md:block min-w-0 overflow-hidden">
                        <span className="text-xs text-gray-500 dark:text-gray-400 md:hidden">Obs</span>
                        <span className="text-gray-500 dark:text-gray-400 truncate" title={mov.description}>{mov.description || '-'}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : null)
        }
      </div>
      {(openMenuId || categoryMenuId || supplierMenuId || catOptionsOpen || supOptionsOpen) && (
        <div
          className="fixed inset-0 z-40"
          onClick={() => {
            setOpenMenuId(null)
            setCategoryMenuId(null)
            setSupplierMenuId(null)
            setCatOptionsOpen(false)
            setSupOptionsOpen(false)
          }}
        />
      )}
      
      {/* Modal de Feedback de Sincronização */}
      {syncFeedback.open && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black bg-opacity-50 backdrop-blur-sm">
          <div className="bg-white dark:bg-gray-800 rounded-lg shadow-xl w-full max-w-lg p-6 relative flex flex-col max-h-[90vh]">
            <h3 className="text-lg font-bold mb-4 flex items-center gap-2 text-gray-900 dark:text-white">
              {syncFeedback.loading ? <span className="animate-spin">⏳</span> : (syncFeedback.errorCount > 0 ? '⚠️' : '✅')}
              {syncFeedback.loading ? 'Sincronizando registros...' : (syncFeedback.errorCount > 0 ? 'Concluído com falhas' : 'Concluído')}
            </h3>

            <div className="mb-4 rounded-lg border border-gray-200 dark:border-gray-700 p-3 bg-gray-50 dark:bg-gray-900/40">
              <div className="flex items-center justify-between text-sm text-gray-700 dark:text-gray-200">
                <span>
                  {syncFeedback.mode === 'bulk' ? 'Sincronização em massa' : 'Sincronização individual'}
                </span>
                <span>
                  {syncFeedback.processedCount}/{syncFeedback.totalCount || 0}
                </span>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-gray-200 dark:bg-gray-700">
                <div
                  className={`h-full rounded-full transition-all ${syncFeedback.errorCount > 0 && !syncFeedback.loading ? 'bg-amber-500' : 'bg-blue-600'}`}
                  style={{
                    width: `${syncFeedback.totalCount > 0 ? Math.min(100, (syncFeedback.processedCount / syncFeedback.totalCount) * 100) : 0}%`
                  }}
                />
              </div>
              <div className="mt-2 flex items-center justify-between text-xs text-gray-500 dark:text-gray-400">
                <span>Concluídos: {syncFeedback.successCount}</span>
                <span>Falhas: {syncFeedback.errorCount}</span>
              </div>
            </div>
            
            <div className="bg-gray-100 dark:bg-gray-900 p-3 rounded flex-1 overflow-y-auto mb-4 text-xs font-mono border dark:border-gray-700 min-h-[200px] text-gray-800 dark:text-gray-200">
              {syncFeedback.logs.map((log, idx) => (
                <div key={idx} className="mb-1 border-b border-gray-200 dark:border-gray-700 last:border-0 pb-1 break-words">
                  {log}
                </div>
              ))}
              {syncFeedback.loading && (
                 <div className="animate-pulse text-blue-600 dark:text-blue-400 font-bold mt-2">Processando e enviando registros em tempo real...</div>
              )}
            </div>

            <div className="flex justify-end gap-2">
               {!syncFeedback.loading && (
                  <button 
                    onClick={() => setSyncFeedback(prev => ({ ...prev, open: false }))}
                    className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 transition-colors"
                  >
                    Pronto
                  </button>
               )}
            </div>
          </div>
        </div>
      )}

      {stockSyncModal.open && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black bg-opacity-55 backdrop-blur-sm">
          <div className="bg-white dark:bg-gray-800 rounded-lg shadow-xl w-full max-w-2xl p-6 relative flex flex-col max-h-[90vh]">
            <h3 className="text-lg font-bold mb-4 flex items-center gap-2 text-gray-900 dark:text-white">
              {stockSyncModal.loading ? <span className="animate-spin">⏳</span> : (stockSyncModal.phase === 'done' ? '✅' : '⚠️')}
              {stockSyncModal.loading
                ? stockSyncModal.phase === 'validating'
                  ? 'Validando estoque entre as lojas...'
                  : 'Sincronizando estoque...'
                : stockSyncModal.phase === 'done'
                  ? 'Concluído'
                  : stockSyncModal.phase === 'validation_failed'
                    ? 'Validação bloqueou a sincronização'
                    : 'Sincronização com pendências'}
            </h3>

            <div className="mb-4 rounded-lg border border-gray-200 dark:border-gray-700 p-3 bg-gray-50 dark:bg-gray-900/40">
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-gray-700 dark:text-gray-200">
                <span>Origem: {stockSyncModal.sourceStoreName || 'Loja atual'}</span>
                <span>Parceiras: {stockSyncModal.partnerStoreNames.join(', ') || '-'}</span>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-gray-200 dark:bg-gray-700">
                <div
                  className={`h-full rounded-full transition-all ${
                    stockSyncModal.phase === 'validation_failed' || stockSyncModal.phase === 'done_with_errors' || stockSyncModal.phase === 'error'
                      ? 'bg-amber-500'
                      : 'bg-blue-600'
                  }`}
                  style={{
                    width: `${stockSyncModal.totalCount > 0 ? Math.min(100, (stockSyncModal.processedCount / stockSyncModal.totalCount) * 100) : 0}%`
                  }}
                />
              </div>
              <div className="mt-2 flex items-center justify-between text-xs text-gray-500 dark:text-gray-400">
                <span>Processados: {stockSyncModal.processedCount}/{stockSyncModal.totalCount || 0}</span>
                <span>Sucesso: {stockSyncModal.successCount}</span>
                <span>Falhas: {stockSyncModal.errorCount}</span>
              </div>
            </div>

            {stockSyncModal.missingItems.length > 0 && (
              <div className="mb-4 rounded-lg border border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-900/20 p-3">
                <div className="text-sm font-semibold text-amber-800 dark:text-amber-300 mb-2">
                  Itens ausentes encontrados na validação
                </div>
                <div className="max-h-44 overflow-y-auto space-y-2 text-xs text-amber-900 dark:text-amber-200">
                  {stockSyncModal.missingItems.map((item, idx) => (
                    <div key={`${item.storeName}-${item.productName}-${idx}`} className="border-b border-amber-200 dark:border-amber-800 pb-2 last:border-0 last:pb-0">
                      {item.direction === 'missing_in_partner'
                        ? `Falta na loja ${item.storeName}: ${item.productName} (código ${item.reference}).`
                        : `Falta na loja ${item.storeName}: ${item.productName} (código ${item.reference}), existente apenas em ${item.extraStoreName}.`}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="bg-gray-100 dark:bg-gray-900 p-3 rounded flex-1 overflow-y-auto mb-4 text-xs font-mono border dark:border-gray-700 min-h-[220px] text-gray-800 dark:text-gray-200">
              {stockSyncModal.logs.map((log, idx) => (
                <div key={idx} className="mb-1 border-b border-gray-200 dark:border-gray-700 last:border-0 pb-1 break-words">
                  {log}
                </div>
              ))}
              {stockSyncModal.loading && (
                <div className="animate-pulse text-blue-600 dark:text-blue-400 font-bold mt-2">
                  {stockSyncModal.phase === 'validating'
                    ? 'Verificando a existência dos itens nas duas lojas...'
                    : 'Alinhando os saldos de estoque entre as lojas...'}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2">
              {!stockSyncModal.loading && (
                <button
                  onClick={closeStockSyncModal}
                  className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 transition-colors"
                >
                  Pronto
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal de Confirmação de Sync */}
      {syncConfirm.open && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black bg-opacity-60 backdrop-blur-sm">
          <div className="bg-white dark:bg-gray-800 rounded-lg shadow-2xl w-full max-w-2xl p-6 relative flex flex-col animate-fade-in">
            <h3 className="text-xl font-bold mb-4 text-gray-800 dark:text-white border-b dark:border-gray-700 pb-2">
              Confirmar Sincronização
            </h3>
            
            <p className="mb-4 text-gray-600 dark:text-gray-300">
              Um produto similar foi encontrado na loja <strong className="text-blue-600 dark:text-blue-400">{syncConfirm.storeName}</strong>.
              Confira se trata-se do mesmo item antes de prosseguir.
            </p>

            <div className="grid grid-cols-2 gap-4 mb-6">
              <div className="bg-blue-50 dark:bg-blue-900/20 p-4 rounded border border-blue-100 dark:border-blue-800">
                <h4 className="font-bold text-blue-800 dark:text-blue-300 mb-2 text-sm uppercase">Produto de Origem (Esta Loja)</h4>
                <div className="text-sm space-y-1 text-gray-700 dark:text-gray-300">
                  <p><span className="font-semibold">Nome:</span> {syncConfirm.source?.name}</p>
                  <p><span className="font-semibold">Ref:</span> {syncConfirm.source?.reference || '-'}</p>
                  <p><span className="font-semibold">Fornecedor:</span> {syncConfirm.source?.supplier || '-'}</p>
                </div>
              </div>

              <div className="bg-yellow-50 dark:bg-yellow-900/20 p-4 rounded border border-yellow-100 dark:border-yellow-800">
                <h4 className="font-bold text-yellow-800 dark:text-yellow-300 mb-2 text-sm uppercase">Produto Encontrado (Destino)</h4>
                <div className="text-sm space-y-1 text-gray-700 dark:text-gray-300">
                  <p><span className="font-semibold">Nome:</span> {syncConfirm.target?.name}</p>
                  <p><span className="font-semibold">Ref:</span> {syncConfirm.target?.reference || '-'}</p>
                  <p><span className="font-semibold">Fornecedor:</span> {syncConfirm.target?.supplier || '-'}</p>
                  <p><span className="font-semibold">Categoria:</span> {syncConfirm.targetCategoryName || '-'}</p>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-3 mt-auto pt-4 border-t dark:border-gray-700">
               <button 
                 onClick={() => handleConfirmSync(false)}
                 className="px-5 py-2 bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-200 rounded hover:bg-gray-300 dark:hover:bg-gray-600 font-medium transition-colors"
               >
                 Não, é diferente (Pular)
               </button>
               <button 
                 onClick={() => handleConfirmSync(true)}
                 className="px-5 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 font-medium shadow-lg hover:shadow-xl transition-all"
               >
                 Sim, é o mesmo (Sincronizar)
               </button>
            </div>
          </div>
        </div>
      )}

      <NewProductModal 
        open={modalOpen}  
        onClose={()=>setModalOpen(false)} 
        categories={categories} 
        suppliers={suppliers} 
        storeId={storeId} 
        user={user} 
        syncProducts={syncProducts}
        syncStockTogether={syncStockTogether}
        canCreateCategory={isOwner || perms.categories?.create}
        canCreateSupplier={isOwner || perms.suppliers?.create}
        onSuccess={handleProductSave}
      />
      <NewProductModal 
        open={editModalOpen} 
        onClose={()=>setEditModalOpen(false)} 
        isEdit={true} 
        product={editingProduct} 
        categories={categories} 
        suppliers={suppliers} 
        storeId={storeId} 
        user={user}
        syncProducts={syncProducts}
        syncStockTogether={syncStockTogether}
        canCreateCategory={isOwner || perms.categories?.create}
        canCreateSupplier={isOwner || perms.suppliers?.create}
        onSuccess={handleProductSave}
      />
      <NewCategoryModal open={catModalOpen} onClose={()=>setCatModalOpen(false)} storeId={storeId} />
      <NewCategoryModal open={catEditOpen} onClose={()=>setCatEditOpen(false)} isEdit={true} category={editingCategory} storeId={storeId} />
      <NewSupplierModal open={supplierModalOpen} onClose={()=>setSupplierModalOpen(false)} storeId={storeId} />
      <NewSupplierModal open={supplierEditOpen} onClose={()=>setSupplierEditOpen(false)} isEdit={true} supplier={editingSupplier} storeId={storeId} />
      
      <StockMovementsModal 
        open={movementsModalOpen} 
        onClose={() => setMovementsModalOpen(false)} 
        product={movementsTargetProduct} 
      />

      {bulkDeleteOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="absolute inset-0 bg-black/40" onClick={() => !savingAction && setBulkDeleteOpen(false)} />
          <div className="relative bg-white dark:bg-gray-800 rounded-lg shadow-lg w-[95vw] max-w-[520px]">
            <div className="px-4 py-3 border-b dark:border-gray-700 flex items-center justify-between">
              <h3 className="text-base font-medium text-gray-900 dark:text-white">
                Excluir produtos selecionados
              </h3>
            </div>
            <div className="p-4 space-y-3 text-sm text-gray-700 dark:text-gray-300">
              <div className="flex items-center gap-2">
                <div className="flex h-9 w-9 items-center justify-center rounded-full bg-red-100 text-red-600 dark:bg-red-900/40 dark:text-red-300 text-lg">
                  !
                </div>
                <div>
                  <div className="font-semibold text-red-700 dark:text-red-300">
                    Esta ação é irreversível.
                  </div>
                  <div className="text-xs text-gray-500 dark:text-gray-400">
                    Os produtos serão removidos definitivamente do catálogo e do sistema.
                  </div>
                </div>
              </div>
              <div>
                Serão excluídos{' '}
                <span className="font-semibold">
                  {selected ? selected.size : 0} produto(s)
                </span>{' '}
                selecionado(s).
              </div>
            </div>
            <div className="px-4 py-3 border-t dark:border-gray-700 flex items-center justify-end gap-2">
              <button
                type="button"
                className="px-3 py-2 text-sm rounded border dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700"
                onClick={() => setBulkDeleteOpen(false)}
                disabled={savingAction}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="px-3 py-2 text-sm rounded bg-red-600 text-white hover:bg-red-700 disabled:opacity-60"
                onClick={confirmBulkDeleteSelected}
                disabled={savingAction}
              >
                <span className="inline-flex items-center gap-2">{savingAction && <SaveSpinner />}{savingAction ? 'Excluindo...' : 'Excluir'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {bulkFeaturedOpen && (() => {
        const action = bulkFeaturedAction
        let title = 'Destaque em massa'
        let desc = ''
        let count = 0
        let confirmLabel = 'Confirmar'
        const source = (cachedProducts && cachedProducts.length) ? cachedProducts : products
        if (action === 'on') {
          title = 'Destacar produtos selecionados'
          count = selected ? selected.size : 0
          desc = `Marcar como destaque ${count} produto(s) selecionado(s).`
          confirmLabel = 'Destacar'
        } else if (action === 'off') {
          title = 'Remover destaque dos selecionados'
          count = selected ? selected.size : 0
          desc = `Remover o destaque de ${count} produto(s) selecionado(s).`
          confirmLabel = 'Remover destaque'
        } else {
          title = 'Remover destaque de TODOS os produtos'
          count = source.filter(p => p.storeId === storeId).length
          desc = `Esta ação irá remover o destaque de todos os ${count} produto(s) da loja atual.`
          confirmLabel = 'Remover todos'
        }
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center">
            <div className="absolute inset-0 bg-black/40" onClick={() => !bulkFeaturedLoading && setBulkFeaturedOpen(false)} />
            <div className="relative bg-white dark:bg-gray-800 rounded-lg shadow-lg w-[95vw] max-w-[520px]">
              <div className="px-4 py-3 border-b dark:border-gray-700 flex items-center justify-between">
                <h3 className="text-base font-medium text-gray-900 dark:text-white">{title}</h3>
              </div>
              <div className="p-4 space-y-3 text-sm text-gray-700 dark:text-gray-300">
                <div className="flex items-center gap-2">
                  <div className="flex h-9 w-9 items-center justify-center rounded-full bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-300 text-lg">
                    ⭐
                  </div>
                  <div>
                    <div className="font-semibold text-gray-900 dark:text-white">
                      Ação em massa de destaque
                    </div>
                    <div className="text-xs text-gray-500 dark:text-gray-400">
                      {desc}
                    </div>
                  </div>
                </div>
              </div>
              <div className="px-4 py-3 border-t dark:border-gray-700 flex items-center justify-end gap-2">
                <button
                  type="button"
                  className="px-3 py-2 text-sm rounded border dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700"
                  onClick={() => setBulkFeaturedOpen(false)}
                  disabled={bulkFeaturedLoading}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  className={`px-3 py-2 text-sm rounded text-white hover:brightness-110 disabled:opacity-60 ${action === 'on' ? 'bg-yellow-500' : 'bg-purple-600'}`}
                  onClick={confirmBulkFeatured}
                  disabled={bulkFeaturedLoading || count === 0}
                >
                  <span className="inline-flex items-center gap-2">{bulkFeaturedLoading && <SaveSpinner />}{bulkFeaturedLoading ? 'Processando...' : confirmLabel}</span>
                </button>
              </div>
            </div>
          </div>
        )
      })()}

      {confirmRemoveOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="absolute inset-0 bg-black/40" onClick={()=>setConfirmRemoveOpen(false)} />
          <div className="relative bg-white dark:bg-gray-800 rounded-lg shadow-lg w-[95vw] max-w-[520px]">
            <div className="px-4 py-3 border-b dark:border-gray-700">
              <h3 className="text-base font-medium text-gray-900 dark:text-white">Excluir do catálogo</h3>
            </div>
            <div className="p-4 space-y-3 text-sm text-gray-700 dark:text-gray-300">
              <div>
                Tem certeza que deseja excluir “{confirmRemoveProduct?.name}” do catálogo?
              </div>
              <div>
                Esta ação também zera o estoque do produto{Array.isArray(confirmRemoveProduct?.variationsData) && (confirmRemoveProduct?.variationsData?.length||0) > 0 ? ' e de todas as variações' : ''}.
              </div>
            </div>
            <div className="px-4 py-3 border-t dark:border-gray-700 flex items-center justify-end gap-2">
              <button className="px-3 py-2 text-sm rounded border dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700" onClick={()=>setConfirmRemoveOpen(false)} disabled={savingAction}>Cancelar</button>
              <button className="px-3 py-2 text-sm rounded bg-red-600 text-white hover:bg-red-700" onClick={confirmRemoveFromCatalog} disabled={savingAction}><span className="inline-flex items-center gap-2">{savingAction && <SaveSpinner />}{savingAction ? 'Excluindo...' : 'Excluir'}</span></button>
            </div>
          </div>
        </div>
      )}

      {confirmRemoveCategoryOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="absolute inset-0 bg-black/40" onClick={()=>setConfirmRemoveCategoryOpen(false)} />
          <div className="relative bg-white dark:bg-gray-800 rounded-lg shadow-lg w-[95vw] max-w-[520px]">
            <div className="px-4 py-3 border-b dark:border-gray-700">
              <h3 className="text-base font-medium text-gray-900 dark:text-white">Excluir categoria</h3>
            </div>
            <div className="p-4 space-y-3 text-sm text-gray-700 dark:text-gray-300">
              <div>
                Tem certeza que deseja excluir a categoria “{categoryToRemove?.name}”?
              </div>
              <div className="text-gray-500 dark:text-gray-400">
                Isso não excluirá os produtos, mas eles ficarão sem categoria.
              </div>
            </div>
            <div className="px-4 py-3 border-t dark:border-gray-700 flex items-center justify-end gap-2">
              <button className="px-3 py-2 text-sm rounded border dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700" onClick={()=>setConfirmRemoveCategoryOpen(false)} disabled={savingAction}>Cancelar</button>
              <button className="px-3 py-2 text-sm rounded bg-red-600 text-white hover:bg-red-700" onClick={handleRemoveCategory} disabled={savingAction}><span className="inline-flex items-center gap-2">{savingAction && <SaveSpinner />}{savingAction ? 'Excluindo...' : 'Excluir'}</span></button>
            </div>
          </div>
        </div>
      )}

      {confirmRemoveSupplierOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="absolute inset-0 bg-black/40" onClick={()=>setConfirmRemoveSupplierOpen(false)} />
          <div className="relative bg-white dark:bg-gray-800 rounded-lg shadow-lg w-[95vw] max-w-[520px]">
            <div className="px-4 py-3 border-b dark:border-gray-700">
              <h3 className="text-base font-medium text-gray-900 dark:text-white">Excluir fornecedor</h3>
            </div>
            <div className="p-4 space-y-3 text-sm text-gray-700 dark:text-gray-300">
              <div>
                Tem certeza que deseja excluir o fornecedor “{supplierToRemove?.name}”?
              </div>
              <div className="text-gray-500 dark:text-gray-400">
                Isso não excluirá os produtos vinculados, mas eles ficarão sem fornecedor.
              </div>
            </div>
            <div className="px-4 py-3 border-t dark:border-gray-700 flex items-center justify-end gap-2">
              <button className="px-3 py-2 text-sm rounded border dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700" onClick={()=>setConfirmRemoveSupplierOpen(false)} disabled={savingAction}>Cancelar</button>
              <button className="px-3 py-2 text-sm rounded bg-red-600 text-white hover:bg-red-700" onClick={handleRemoveSupplier} disabled={savingAction}><span className="inline-flex items-center gap-2">{savingAction && <SaveSpinner />}{savingAction ? 'Excluindo...' : 'Excluir'}</span></button>
            </div>
          </div>
        </div>
      )}
      {confirmBulkRemoveCategoriesOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="absolute inset-0 bg-black/40" onClick={()=>setConfirmBulkRemoveCategoriesOpen(false)} />
          <div className="relative bg-white dark:bg-gray-800 rounded-lg shadow-lg w-[95vw] max-w-[520px]">
            <div className="px-4 py-3 border-b dark:border-gray-700">
              <h3 className="text-base font-medium text-gray-900 dark:text-white">Excluir categorias selecionadas</h3>
            </div>
            <div className="p-4 space-y-3 text-sm text-gray-700 dark:text-gray-300">
              <div>Tem certeza que deseja excluir {catSelected.size} categoria(s) selecionada(s)?</div>
              <div className="text-gray-500 dark:text-gray-400">Isso não excluirá os produtos, mas eles ficarão sem categoria.</div>
            </div>
            <div className="px-4 py-3 border-t dark:border-gray-700 flex items-center justify-end gap-2">
              <button className="px-3 py-2 text-sm rounded border dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700" onClick={()=>setConfirmBulkRemoveCategoriesOpen(false)} disabled={savingAction}>Cancelar</button>
              <button className="px-3 py-2 text-sm rounded bg-red-600 text-white hover:bg-red-700 disabled:opacity-50" onClick={handleBulkRemoveCategories} disabled={savingAction}><span className="inline-flex items-center gap-2">{savingAction && <SaveSpinner />}{savingAction ? 'Excluindo...' : `Excluir ${catSelected.size}`}</span></button>
            </div>
          </div>
        </div>
      )}

      {confirmBulkRemoveSuppliersOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="absolute inset-0 bg-black/40" onClick={()=>setConfirmBulkRemoveSuppliersOpen(false)} />
          <div className="relative bg-white dark:bg-gray-800 rounded-lg shadow-lg w-[95vw] max-w-[520px]">
            <div className="px-4 py-3 border-b dark:border-gray-700">
              <h3 className="text-base font-medium text-gray-900 dark:text-white">Excluir fornecedores selecionados</h3>
            </div>
            <div className="p-4 space-y-3 text-sm text-gray-700 dark:text-gray-300">
              <div>Tem certeza que deseja excluir {supSelected.size} fornecedor(es) selecionado(s)?</div>
              <div className="text-gray-500 dark:text-gray-400">Isso não excluirá os produtos vinculados, mas eles ficarão sem fornecedor.</div>
            </div>
            <div className="px-4 py-3 border-t dark:border-gray-700 flex items-center justify-end gap-2">
              <button className="px-3 py-2 text-sm rounded border dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700" onClick={()=>setConfirmBulkRemoveSuppliersOpen(false)} disabled={savingAction}>Cancelar</button>
              <button className="px-3 py-2 text-sm rounded bg-red-600 text-white hover:bg-red-700 disabled:opacity-50" onClick={handleBulkRemoveSuppliers} disabled={savingAction}><span className="inline-flex items-center gap-2">{savingAction && <SaveSpinner />}{savingAction ? 'Excluindo...' : `Excluir ${supSelected.size}`}</span></button>
            </div>
          </div>
        </div>
      )}
      {stockModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="absolute inset-0 bg-black/40" onClick={()=>setStockModalOpen(false)} />
          <div className="relative bg-white dark:bg-gray-800 rounded-lg shadow-lg w-[95vw] max-w-[560px]">
            <div className="px-4 py-3 border-b dark:border-gray-700">
              <h3 className="text-base font-medium text-gray-900 dark:text-white">Adicionar / Remover Estoque</h3>
            </div>
            <div className="p-4 space-y-4">
              <div>
                <div className="text-xs text-gray-600 dark:text-gray-400 mb-1">Tipo</div>
                <div className="flex items-center gap-2">
                  <button type="button" className={`px-3 py-1 rounded border text-sm ${stockType==='entrada' ? 'bg-green-50 border-green-300 text-green-700 dark:bg-green-900/30 dark:border-green-800 dark:text-green-400' : 'dark:border-gray-600 dark:text-gray-300'}`} onClick={()=>setStockType('entrada')}>Entrada</button>
                  <button type="button" className={`px-3 py-1 rounded border text-sm ${stockType==='saida' ? 'bg-red-50 border-red-300 text-red-700 dark:bg-red-900/30 dark:border-red-800 dark:text-red-400' : 'dark:border-gray-600 dark:text-gray-300'}`} onClick={()=>setStockType('saida')}>Saida</button>
                </div>
              </div>
              <div className="text-sm text-gray-800 dark:text-gray-200">
                {stockTargetProduct?.name}
              </div>
              <div>
                <div className="text-xs text-gray-600 dark:text-gray-400 mb-1">Quantidade</div>
                <input type="number" value={stockQty} onChange={e=>setStockQty(e.target.value)} className="mt-1 w-full border rounded px-3 py-2 text-sm dark:bg-gray-700 dark:border-gray-600 dark:text-white" />
              </div>
              <div className="text-sm text-gray-700 dark:text-gray-300">
                {(() => {
                  const base = Number(stockTargetProduct?.stock ?? 0)
                  const qty = Math.max(0, parseInt(String(stockQty), 10) || 0)
                  const sign = stockType==='entrada' ? '+' : '-'
                  const total = Math.max(0, base + (stockType==='entrada' ? qty : -qty))
                  return `Estoque: ${base} ${sign} ${qty} = ${total}`
                })()}
              </div>
              <div>
                <div className="text-xs text-gray-600 dark:text-gray-400 mb-1">Descrição (opcional)</div>
                <input value={stockDesc} onChange={e=>setStockDesc(e.target.value)} className="mt-1 w-full border rounded px-3 py-2 text-sm dark:bg-gray-700 dark:border-gray-600 dark:text-white" />
              </div>
            </div>
            <div className="px-4 py-3 border-t dark:border-gray-700 flex items-center justify-end gap-2">
              <button className="px-3 py-2 text-sm rounded border dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700" onClick={()=>setStockModalOpen(false)} disabled={savingAction}>Cancelar</button>
              <button className="px-3 py-2 text-sm rounded bg-green-600 text-white hover:bg-green-700" onClick={confirmStockAdjust} disabled={savingAction}><span className="inline-flex items-center gap-2">{savingAction && <SaveSpinner />}{savingAction ? 'Salvando...' : 'Confirmar'}</span></button>
            </div>
          </div>
        </div>
      )}
      {reservedOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="absolute inset-0 bg-black/40" onClick={()=>setReservedOpen(false)} />
          <div className="relative bg-white dark:bg-gray-800 rounded-lg shadow-lg w-[95vw] max-w-[640px]">
            <div className="px-4 py-3 border-b dark:border-gray-700">
              <h3 className="text-base font-medium text-gray-900 dark:text-white">Reservados</h3>
            </div>
            <div className="p-4">
              {(() => {
                const baseId = String(reservedProduct?.id || '')
                const list = (allOrders || []).filter(o => {
                  const type = String(o.type || '').toLowerCase()
                  const st = String(o.status || '').toLowerCase().trim()

                  // Regra 1: Vendas (PV) somente com status 'pedido'
                  // Vendas geralmente têm type='sale'
                  // Se não tiver type, assumimos venda se status for 'pedido', 'pago', etc.
                  const isSaleType = type === 'sale'
                  const isSaleStatus = ['pedido', 'venda', 'pago', 'finalizado'].includes(st)
                  
                  // Consideramos Venda se for type='sale' OU (sem type e status de venda)
                  // Mas a regra específica do usuário é mostrar APENAS status 'pedido' para vendas
                  const isSaleCandidate = isSaleType || (!type && isSaleStatus)
                  
                  // Aplicando o filtro específico: Venda deve ser 'pedido'
                  const showSale = isSaleCandidate && st === 'pedido'
                  
                  // Regra 2: Ordens de Serviço (OS) somente com status 'Iniciado'
                  // OS geralmente têm type='service_order' ou type='os'
                  // Se não tiver type, assumimos OS se status NÃO for de venda e não for 'sale'
                  const isOSType = type === 'os' || type === 'service_order'
                  const isOSStatus = !isSaleStatus // Se não é status de venda, provável OS (ex: iniciado, aguardando, etc)
                  
                  const isOSCandidate = isOSType || (!type && isOSStatus)
                  
                  // Aplicando o filtro específico: OS deve ser 'Iniciado'
                  const showOS = isOSCandidate && st === 'iniciado'

                  // Se não atender a nenhum dos critérios de exibição, ignora
                  if (!showSale && !showOS) return false

                  const prods = Array.isArray(o.products) ? o.products : []
                  return prods.some(op => {
                    const opId = String(op.id || op.productId || '')
                    return opId === baseId || opId.startsWith(baseId + '-')
                  })
                })
                
                return (
                  <div className="space-y-2">
                    {list.map(o => {
                      const qty = (Array.isArray(o.products) ? o.products : []).filter(op => {
                        const opId = String(op.id || op.productId || '')
                        return opId === baseId || opId.startsWith(baseId + '-')
                      }).reduce((s, op) => s + (Number(op.quantity || 0)), 0)
                      
                      const d = o.createdAt?.seconds ? new Date(o.createdAt.seconds * 1000) : (o.createdAt ? new Date(o.createdAt) : null)
                      const ds = d ? d.toLocaleDateString('pt-BR') : '-'
                      
                      const digits = String(o.number || '').replace(/\D/g, '')
                      const n = parseInt(digits, 10)
                      const ref = isNaN(n) ? String(o.id).slice(-4) : String(n).padStart(4, '0')
                      
                      // Define label
                      // Recalcula se é OS para definir o label correto
                      const type = String(o.type || '').toLowerCase()
                      const st = String(o.status || '').toLowerCase().trim()
                      const isSaleStatus = ['pedido', 'venda', 'pago', 'finalizado'].includes(st)
                      const isOSCandidate = (type === 'os' || type === 'service_order') || (!type && !isSaleStatus)
                      
                      const label = isOSCandidate ? `O.S:${ref}` : `PV:${ref}`

                      return (
                        <div key={o.id} className="grid grid-cols-[6rem_1fr_6rem] items-center gap-3 text-sm border-b dark:border-gray-700 last:border-0 px-2 py-2 text-gray-700 dark:text-gray-300">
                          <div className="font-bold text-gray-900 dark:text-white">{label}</div>
                          <div className="leading-tight">
                            <div className="font-medium text-gray-900 dark:text-white">{o.client || 'Consumidor Final'}</div>
                            <div className="text-xs text-gray-500 dark:text-gray-400">{ds} • {o.status || (isOSCandidate ? 'Iniciado' : 'Pedido')}</div>
                          </div>
                          <div className="text-right font-mono">{qty}</div>
                        </div>
                      )
                    })}
                    {list.length === 0 && <div className="text-sm text-gray-600 dark:text-gray-400">Nenhum pedido ou ordem de serviço encontrado reservando este item.</div>}
                  </div>
                )
              })()}
            </div>
            <div className="px-4 py-3 border-t dark:border-gray-700 flex items-center justify-end">
              <button type="button" className="px-3 py-2 border rounded text-sm dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700" onClick={()=>setReservedOpen(false)}>Fechar</button>
            </div>
          </div>
        </div>
      )}
      {bulkModalOpen && bulkCategory && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="absolute inset-0 bg-black/40" onClick={()=>setBulkModalOpen(false)} />
          <div className="relative bg-white dark:bg-gray-800 rounded-lg shadow-lg w-[95vw] max-w-[520px]">
            <div className="px-4 py-3 border-b dark:border-gray-700 flex items-center justify-between">
              <div>
                <h3 className="text-base font-medium dark:text-white">Precificação em massa</h3>
                <div className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                  Categoria: {bulkCategory.name}
                </div>
              </div>
            </div>
            <div className="p-4 space-y-4">
              <div className="flex items-center gap-2 text-sm">
                <span className="text-gray-600 dark:text-gray-300">Tipo:</span>
                <div className="inline-flex rounded border dark:border-gray-600 overflow-hidden">
                  <button
                    type="button"
                    className={`px-3 py-1 text-sm ${bulkType === 'add' ? 'bg-green-50 text-green-700 dark:bg-green-900/30 dark:text-green-400' : 'bg-white text-gray-700 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700'}`}
                    onClick={()=>setBulkType('add')}
                  >
                    Adicionar
                  </button>
                  <button
                    type="button"
                    className={`px-3 py-1 text-sm border-l dark:border-gray-600 ${bulkType === 'remove' ? 'bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-400' : 'bg-white text-gray-700 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700'}`}
                    onClick={()=>setBulkType('remove')}
                  >
                    Remover
                  </button>
                </div>
              </div>
              <div>
                <div className="text-xs text-gray-600 dark:text-gray-400 mb-1">Aplicar em</div>
                <select
                  value={bulkField}
                  onChange={e => setBulkField(e.target.value)}
                  className="w-full border dark:border-gray-600 rounded px-3 py-2 text-sm bg-white dark:bg-gray-700 dark:text-white"
                >
                  <option value="sale">Valor de venda</option>
                  <option value="cost">Custo</option>
                </select>
              </div>
              <div>
                <div className="text-xs text-gray-600 dark:text-gray-400 mb-1">Ajuste R$</div>
                <input
                  type="text"
                  value={bulkAmount}
                  onChange={e=>setBulkAmount(e.target.value)}
                  placeholder="0,00"
                  className="w-full border dark:border-gray-600 rounded px-3 py-2 text-sm dark:bg-gray-700 dark:text-white"
                />
              </div>
              <div>
                <div className="text-xs text-gray-600 dark:text-gray-400 mb-1">Ajuste (%)</div>
                <input
                  type="number"
                  value={bulkPercent}
                  onChange={e=>setBulkPercent(e.target.value)}
                  className="w-full border dark:border-gray-600 rounded px-3 py-2 text-sm dark:bg-gray-700 dark:text-white"
                />
                <div className="flex items-center gap-2 mt-2">
                  {[5,10,15,20].map(v => (
                    <button
                      key={v}
                      type="button"
                      className="flex-1 border dark:border-gray-600 rounded px-2 py-1 text-xs text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700"
                      onClick={()=>setBulkPercent(String(v))}
                    >
                      {v}%
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <div className="px-4 py-3 border-t dark:border-gray-700 flex items-center justify-end gap-2">
              <button
                type="button"
                className="px-3 py-2 text-sm rounded border dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-700"
                onClick={()=>setBulkModalOpen(false)}
                disabled={bulkSaving}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="px-3 py-2 text-sm rounded bg-green-600 text-white hover:bg-green-700"
                onClick={confirmBulkPricing}
                disabled={bulkSaving}
              >
                <span className="inline-flex items-center gap-2">{bulkSaving && <SaveSpinner />}{bulkSaving ? 'Salvando...' : 'Confirmar'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
      {bulkReviewOpen && bulkCategory && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className="absolute inset-0 bg-black/40" onClick={()=>setBulkReviewOpen(false)} />
          <div className="relative bg-white dark:bg-gray-800 rounded-lg shadow-lg w-[95vw] max-w-[900px]">
            <div className="px-4 py-3 border-b dark:border-gray-700 flex items-center justify-between">
              <div>
                <h3 className="text-base font-medium dark:text-white">Aplicar ajuste em massa</h3>
                <div className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                  Categoria: {bulkCategory.name} • {bulkCandidates.length} produtos encontrados
                </div>
              </div>
            </div>
            <div className="p-4 space-y-4">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2 text-xs text-gray-600 dark:text-gray-300">
                    <PrettyCheckbox
                      ariaLabel="Selecionar todos os listados"
                      checked={
                        bulkFilteredCandidates.length > 0 &&
                        bulkFilteredCandidates.every(p => bulkSelectedIds.has(p.id))
                      }
                      onChange={(e) => {
                        const checked = e.target.checked
                        if (!checked) {
                          setBulkSelectedIds(new Set())
                        } else {
                          const next = new Set(bulkSelectedIds)
                          bulkFilteredCandidates.forEach(p => next.add(p.id))
                          setBulkSelectedIds(next)
                        }
                      }}
                    />
                    <span>Selecionar todos os listados</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-gray-600 dark:text-gray-300">Buscar:</span>
                    <input
                      value={bulkReviewQuery}
                      onChange={e => setBulkReviewQuery(e.target.value)}
                      placeholder="Nome ou código"
                      className="border dark:border-gray-600 rounded px-2 py-1 text-xs w-48 dark:bg-gray-700 dark:text-white"
                    />
                  </div>
                </div>
                <div className="max-h-80 overflow-auto border dark:border-gray-700 rounded bg-gray-50/60 dark:bg-gray-900/30">
                  {bulkCandidates.length === 0 && (
                    <div className="px-3 py-2 text-sm text-gray-600 dark:text-gray-400">
                      Nenhum produto encontrado nesta categoria.
                    </div>
                  )}
                  {bulkCandidates.length > 0 && bulkFilteredCandidates.length === 0 && (
                    <div className="px-3 py-2 text-sm text-gray-600 dark:text-gray-400">
                      Nenhum produto encontrado para a busca.
                    </div>
                  )}
                  {bulkFilteredCandidates.map(p => (
                    <label
                      key={p.id}
                      className={`flex items-start gap-3 px-4 py-3 border-b dark:border-gray-700 last:border-0 text-sm bg-white dark:bg-gray-800 transition-colors ${
                        bulkSelectedIds.has(p.id) ? 'bg-green-50/60 dark:bg-green-900/20' : ''
                      }`}
                    >
                      <PrettyCheckbox
                        ariaLabel={`Selecionar produto ${p.name || ''}`}
                        checked={bulkSelectedIds.has(p.id)}
                        onChange={() => {
                          const next = new Set(bulkSelectedIds)
                          if (next.has(p.id)) next.delete(p.id); else next.add(p.id)
                          setBulkSelectedIds(next)
                        }}
                      />
                      <div className="flex-1">
                        <div className="flex items-center justify-between gap-3">
                          <div>
                            <div className="font-medium truncate dark:text-white">{p.name}</div>
                            <div className="text-xs text-gray-500 dark:text-gray-400">
                              {p.reference || ''}
                            </div>
                          </div>
                          {Array.isArray(p.variationsData) && p.variationsData.length > 0 && (
                            <div className="flex items-center gap-1">
                              {p.variationsData
                                .slice(0, Math.min(p.variationsData.length, bulkSelectedSlots.length))
                                .map((_, idx) => {
                                const slotActiveGlobal =
                                  bulkMaxSlots > 0 &&
                                  idx < bulkMaxSlots &&
                                  idx < bulkSelectedSlots.length &&
                                  bulkSelectedSlots[idx]
                                const active = bulkSelectedIds.has(p.id) && slotActiveGlobal
                                return (
                                  <span
                                    key={idx}
                                    className={`h-6 w-6 inline-flex items-center justify-center rounded-full border text-xs font-semibold ${
                                      active
                                        ? 'bg-green-600 border-green-600 text-white'
                                        : 'bg-white border-gray-300 text-gray-700 dark:bg-gray-700 dark:border-gray-600 dark:text-gray-300'
                                    }`}
                                  >
                                    {idx+1}
                                  </span>
                                )
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                    </label>
                  ))}
                </div>
              </div>
              <div>
                <div className="text-xs text-gray-600 dark:text-gray-300 mb-1">Quais precificações ajustar</div>
                {bulkMaxSlots === 0 ? (
                  <div className="text-xs text-gray-500 dark:text-gray-400">
                    Os produtos selecionados não possuem precificações cadastradas.
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap gap-2">
                      {Array.from({ length: bulkMaxSlots }).map((_, idx) => {
                        const active = idx < bulkSelectedSlots.length ? bulkSelectedSlots[idx] : false
                        return (
                          <button
                            key={idx}
                            type="button"
                            className={`px-4 py-2 rounded-lg border text-xs font-medium min-w-[44px] ${
                              active
                                ? 'bg-green-600 border-green-600 text-white'
                                : 'bg-white border-gray-300 text-gray-700 dark:bg-gray-700 dark:border-gray-600 dark:text-gray-300'
                            }`}
                            onClick={() => {
                              setBulkSelectedSlots(prev => prev.map((v, i) => i === idx ? !v : v))
                            }}
                          >
                            {idx+1}
                          </button>
                        )
                      })}
                    </div>
                    <div className="mt-1 text-[11px] text-gray-500 dark:text-gray-400">
                      Se nenhuma precificação for marcada, apenas o preço principal será ajustado.
                    </div>
                  </>
                )}
              </div>
            </div>
            <div className="px-4 py-3 border-t dark:border-gray-700 flex items-center justify-end gap-2">
              <button
                type="button"
                className="px-3 py-2 text-sm rounded border dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-700"
                onClick={()=>setBulkReviewOpen(false)}
                disabled={bulkSaving}
              >
                Voltar
              </button>
              <button
                type="button"
                className="px-3 py-2 text-sm rounded bg-green-600 text-white hover:bg-green-700"
                onClick={applyBulkPricing}
                disabled={bulkSaving || !bulkSelectedIds || bulkSelectedIds.size === 0}
              >
                <span className="inline-flex items-center gap-2">{bulkSaving && <SaveSpinner />}{bulkSaving ? 'Aplicando...' : 'Aplicar ajuste'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Modal: Gerenciar Precificações (Store-level) */}
      {pricingModalOpen && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center">
          <div className="absolute inset-0 bg-black/40" onClick={() => setPricingModalOpen(false)} />
          <div className="relative bg-white dark:bg-gray-800 rounded-lg shadow-2xl w-[95vw] max-w-[900px]">
            <div className="px-4 py-3 border-b dark:border-gray-700 flex items-center justify-between">
              <div>
                <h3 className="text-base font-medium text-gray-900 dark:text-white">Gerenciar precificações</h3>
                <div className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                  Defina quantas precificações existirão por conjunto (P1, P2, P3...) e os nomes de cada.
                </div>
              </div>
              <button onClick={() => setPricingModalOpen(false)} className="text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200">✕</button>
            </div>
            <div className="p-4 space-y-4">
              <div className="flex items-center gap-2">
                <div className="text-xs text-gray-600 dark:text-gray-300">Precificações:</div>
                <div className="flex flex-wrap gap-2">
                  {pricingConfig.groups.map((g, idx) => (
                    <button
                      key={g.key || idx}
                      type="button"
                      className={`px-3 py-1 rounded-lg border text-xs font-medium ${activePricingGroupIdx === idx ? 'bg-green-600 border-green-600 text-white' : 'bg-white border-gray-300 text-gray-700 dark:bg-gray-700 dark:border-gray-600 dark:text-gray-300'}`}
                      onClick={() => setActivePricingGroupIdx(idx)}
                    >
                      {g.key || `P${idx+1}`}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="px-3 py-1 rounded-lg border text-xs font-medium bg-white border-gray-300 text-gray-700 dark:bg-gray-700 dark:border-gray-600 dark:text-gray-300"
                    onClick={() => {
                      setPricingConfig(prev => ({
                        groups: [...prev.groups, { key: `P${prev.groups.length+1}`, labels: [] }]
                      }))
                      setActivePricingGroupIdx(pricingConfig.groups.length)
                    }}
                  >
                    + Adicionar
                  </button>
                </div>
              </div>
              
              {pricingConfig.groups[activePricingGroupIdx] && (
                <div className="rounded-lg border dark:border-gray-700">
                  <div className="px-4 py-2 border-b dark:border-gray-700 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <input
                        className="px-3 py-2 border rounded text-sm dark:bg-gray-700 dark:border-gray-600 dark:text-gray-100"
                        value={pricingConfig.groups[activePricingGroupIdx].key || `P${activePricingGroupIdx+1}`}
                        onChange={e => {
                          const val = e.target.value || ''
                          setPricingConfig(prev => {
                            const groups = prev.groups.map((g,i) => i===activePricingGroupIdx ? { ...g, key: val } : g)
                            return { groups }
                          })
                        }}
                      />
                      <div className="text-xs text-gray-500 dark:text-gray-400">ID do conjunto (ex.: P1)</div>
                    </div>
                    {pricingConfig.groups.length > 1 && (
                      <button
                        className="px-3 py-2 text-sm rounded border bg-red-50 text-red-700 hover:bg-red-100 dark:bg-red-900/30 dark:text-red-300 dark:border-red-800"
                        onClick={() => {
                          setPricingConfig(prev => {
                            const groups = prev.groups.filter((_,i)=> i!==activePricingGroupIdx)
                            return { groups }
                          })
                          setActivePricingGroupIdx(0)
                        }}
                      >
                        Remover conjunto
                      </button>
                    )}
                  </div>
                  <div className="p-4 space-y-3">
                    <div className="text-xs text-gray-600 dark:text-gray-300">Precificações deste conjunto</div>
                    <div className="space-y-2">
                      {(pricingConfig.groups[activePricingGroupIdx].labels || []).map((label, idx) => (
                        <div key={idx} className="flex items-center gap-2">
                          <div className="text-xs w-6 text-gray-500">{idx+1}.</div>
                          <input
                            className="flex-1 px-3 py-2 border rounded text-sm dark:bg-gray-700 dark:border-gray-600 dark:text-gray-100"
                            value={label}
                            onChange={e => {
                              const val = e.target.value
                              setPricingConfig(prev => {
                                const groups = prev.groups.map((g,i) => {
                                  if (i === activePricingGroupIdx) {
                                    const labels = (g.labels || []).map((l,li) => li===idx ? val : l)
                                    return { ...g, labels }
                                  }
                                  return g
                                })
                                return { groups }
                              })
                            }}
                            placeholder={`Nome da precificação ${idx+1}`}
                          />
                          <button
                            className="px-2 py-1 text-xs rounded border bg-red-50 text-red-700 hover:bg-red-100 dark:bg-red-900/30 dark:text-red-300 dark:border-red-800"
                            onClick={() => {
                              setPricingConfig(prev => {
                                const groups = prev.groups.map((g,i) => {
                                  if (i === activePricingGroupIdx) {
                                    const labels = (g.labels || []).filter((_,li) => li !== idx)
                                    return { ...g, labels }
                                  }
                                  return g
                                })
                                return { groups }
                              })
                            }}
                          >
                            Remover
                          </button>
                        </div>
                      ))}
                      <div>
                        <button
                          className="px-3 py-2 text-sm rounded border bg-white text-gray-700 hover:bg-gray-50 dark:bg-gray-700 dark:text-gray-200 dark:border-gray-600"
                          onClick={() => {
                            setPricingConfig(prev => {
                              const groups = prev.groups.map((g,i) => {
                                if (i === activePricingGroupIdx) {
                                  const labels = [...(g.labels || []), `PREÇO ${g.labels?.length ? g.labels.length+1 : 1}`]
                                  return { ...g, labels }
                                }
                                return g
                              })
                              return { groups }
                            })
                          }}
                        >
                          + Adicionar precificação
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
            <div className="px-4 py-3 border-t dark:border-gray-700 flex items-center justify-end gap-2">
              <button
                type="button"
                className="px-4 py-2 text-sm rounded border text-gray-700 hover:bg-gray-50 dark:text-gray-200 dark:border-gray-600 dark:hover:bg-gray-700"
                onClick={() => setPricingModalOpen(false)}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="px-4 py-2 text-sm rounded bg-green-600 text-white hover:bg-green-700"
                onClick={async () => {
                  try {
                    await updateStore(storeId, { pricingConfig })
                    setPricingConfig(pricingConfig)
                    setPricingModalOpen(false)
                  } catch (e) {
                    console.error('Erro ao salvar pricingConfig', e)
                  }
                }}
              >
                Salvar
              </button>
            </div>
          </div>
        </div>
      )}
      <ProductsFilterModal 
        open={showFilters} 
        onClose={()=>setShowFilters(false)} 
        onFilter={(filters) => { setActiveFilters(filters); }}
        categories={categories}
        suppliers={suppliers}
        initialFilters={activeFilters}
      />
    </div>
  )
}
