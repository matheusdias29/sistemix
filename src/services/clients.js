import { collection, addDoc, updateDoc, doc, onSnapshot, query, orderBy, serverTimestamp, where, getDocs, limit, startAfter, endAt, startAt, getDoc, getCountFromServer, deleteDoc, writeBatch, setDoc, increment } from 'firebase/firestore'
import { db } from '../lib/firebase'
import { getStoreById, listStoresByOwner } from './stores'

const colRef = collection(db, 'clients')

function normalize(val) {
  return String(val || '').trim().toLowerCase()
}
function digits(val) {
  return String(val || '').replace(/\D/g, '')
}

// Remove acentos e espaços para busca flexível por qualquer parte do nome.
// Ex.: "TESTE DE INFORMAÇÕES" → "testedeinformacoes"
function normalizeDiacritics(val) {
  return String(val || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, '')
    .trim()
}
export function normalizeNameSearchable(name) {
  return normalizeDiacritics(name)
}

// Extrai os tokens (palavras) individuais de um nome, normalizados (sem acento, minúsculas).
// Ex: "TESTE DE INFORMAÇÕES" → ["teste", "de", "informacoes"]
export function extractNameTokens(name) {
  if (!name) return []
  return String(name || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .filter(t => t.length > 0)
}

// Gera os "começos" (prefixos) de cada palavra do nome, separado por espaço.
// Ex.: "EDNILSON DOS SANTOS" →
//   [ed, edn, edni, ednil, ednils, ednilso, ednilson, do, dos, sa, san, sant, santo, santos]
// A busca casa se o termo digitado (normalizado) está nesse array.
// Como o array é indexado, a query é instantânea e NÃO baixa a loja inteira.
export function toPrefixes(name) {
  const out = new Set()
  String(name || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .filter(w => w.length > 0)
    .forEach(w => {
      // prefixos a partir de 2 letras (evita ruído de 1 letra) até a palavra inteira
      for (let i = 2; i <= w.length; i++) out.add(w.slice(0, i))
    })
  return [...out]
}

// Normaliza o TERMO DIGITADO por palavra (tira acento, minúsculas, separa por espaço),
// no MESMO formato que toPrefixes() grava no array. Assim "INFORMAÇÕES" → "informacoes"
// e casa com o prefixo guardado; e "EDNILSON SANTOS" → ["ednilson","santos"] casa por palavra.
export function normalizeSearchTermWords(term) {
  return String(term || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .filter(w => w.length > 0)
}

// ============================================================
// SINCRONIZAÇÃO CLIENTES ENTRE LOJAS DO MESMO DONO
// ============================================================
// Chave determinística para identificar a MESMA PESSOA entre lojas diferentes.
// Baseada em CPF/CNPJ (melhor), depois WhatsApp/telefone (2º melhor), depois nome.
// SEMPRE igual para a mesma pessoa, nunca aleatória → não cria duplicatas.
export function buildOwnerClientKey(clientData) {
  const c = clientData || {}
  const cpf = digits(c.cpf)
  const cnpj = digits(c.cnpj)
  const wa = digits(c.whatsapp)
  const ph = digits(c.phone)
  const nm = normalize(c.name)
  // Prioridade: documento > whatsapp > telefone > nome
  const parts = [
    cpf || cnpj || '',
    wa || ph || '',
    !cpf && !cnpj && !wa && !ph ? nm : '',
  ].filter(Boolean)
  if (parts.length === 0) return ''
  return `cli:${parts.join('|')}`
}

// Deduplicação em outra loja: existe cliente com MESMO ownerClientKey OU MESMO CPF/WhatsApp igual?
async function findExistingClientInStore({ storeId, ownerId, ownerClientKey, cpf, cnpj, whatsapp, phone }) {
  if (!storeId) return null
  const cpfD = digits(cpf)
  const cnpjD = digits(cnpj)
  const waD = digits(whatsapp)
  const phD = digits(phone)

  const hasOwnerKey = ownerClientKey && ownerId
  if (hasOwnerKey) {
    // Primeiro: procura exato por ownerId + ownerClientKey (match garantido)
    try {
      const q1 = query(
        colRef,
        where('ownerId', '==', ownerId),
        where('ownerClientKey', '==', ownerClientKey),
        where('storeId', '==', storeId),
        limit(1)
      )
      const snap1 = await getDocs(q1)
      if (!snap1.empty) return { id: snap1.docs[0].id, ...snap1.docs[0].data() }
    } catch {
      // índice composto não existe ainda — fallback para queries individuais
    }
  }

  // Fallback: procura por CPF/CNPJ/WhatsApp individualmente (queries já existem sem índice)
  const ors = []
  if (cpfD) ors.push({ field: 'cpfDigits', value: cpfD })
  if (cnpjD) ors.push({ field: 'cnpjDigits', value: cnpjD })
  if (waD) ors.push({ field: 'whatsappDigits', value: waD })
  if (phD) ors.push({ field: 'phoneDigits', value: phD })

  for (const c of ors) {
    try {
      const q = query(colRef, where('storeId', '==', storeId), where(c.field, '==', c.value), limit(1))
      const snap = await getDocs(q)
      if (!snap.empty) return { id: snap.docs[0].id, ...snap.docs[0].data() }
    } catch { /* continue */ }
  }
  return null
}

// Verifica se já existe cliente com o MESMO CPF/CNPJ na loja (evita cadastro duplicado).
// Retorna o cliente encontrado ou null.
export async function findClientByDocument({ storeId, cpf, cnpj }) {
  if (!storeId) return null
  const checks = []
  const cpfD = digits(cpf)
  const cnpjD = digits(cnpj)
  if (cpfD) checks.push({ field: 'cpfDigits', value: cpfD })
  if (cnpjD) checks.push({ field: 'cnpjDigits', value: cnpjD })

  for (const c of checks) {
    try {
      const q = query(colRef, where('storeId', '==', storeId), where(c.field, '==', c.value), limit(1))
      const snap = await getDocs(q)
      if (!snap.empty) return { id: snap.docs[0].id, ...snap.docs[0].data() }
    } catch { /* índice ainda não existe — ignora */ }
  }
  return null
}

export function listenClients(callback, storeId, maxDocs = 100){
  if (!storeId) return () => {}

  const q = query(colRef, where('storeId','==',storeId), orderBy('__name__', 'desc'), limit(maxDocs))

  // Primeira leitura via getDocs garante que os clientes carreguem logo na
  // entrada, mesmo que o listener em tempo real demore a estabelecer auth.
  let cancelled = false
  getDocs(q).then(snap => {
    if (cancelled) return
    const items = snap.docs.map(d => ({ id: d.id, ...d.data() }))
    callback(items)
  }).catch(err => {
    if (cancelled) return
    console.warn('[listenClients] getDocs inicial falhou:', err?.code || err?.message)
  })

  const unsub = onSnapshot(q, (snap) => {
    const items = snap.docs.map(d => ({ id: d.id, ...d.data() }))
    callback(items)
  }, (err) => {
    console.warn('[listenClients] listener erro:', err?.code || err?.message)
  })

  return () => { cancelled = true; unsub() }
}

// Retorna contagem total de clientes da loja
export async function getTotalClientsCount(storeId) {
  const q = query(colRef, where('storeId', '==', storeId))
  const snap = await getCountFromServer(q)
  return snap.data().count
}

// Retorna contagem TOTAL de CLIENTES ATIVOS (0 reads cobrados, são só metadados via getCountFromServer)
// Usado para a estratégia Smart Cache: só baixa inativos se o usuário realmente pedir via filtro.
// CORREÇÃO CRÍTICA (clientes antigos SEM campo 'active' → são CONSIDERADOS ATIVOS por padrão,
// pois 99% dos docs do usuário não tem o campo gravado. A query where('active','==',true) IGNORA
// completamente docs undefined → voltava só 120/22859 ativos. Não há query Firestore para
// "active != false" incluindo undefined, então CONTAMOS TODOS (já que só marcados explicitamente
// active=false são inativos; o restante (undefined/true) são ativos por regra de negócio).
export async function getTotalActiveClientsCount(storeId) {
  const q = query(colRef, where('storeId', '==', storeId))
  const snap = await getCountFromServer(q)
  return snap.data().count
}

// Retorna APENAS CLIENTES ATIVOS (paginação cursor 1k em 1k)
// ESTRATÉGIA Smart Cache de clientes: primeiro carregamento baixa SÓ ativos
// (economiza leituras de inativos que o usuário quase nunca consulta).
// Inativos SÓ são baixados se o usuário clicar em Filtros e mudar status para Inativo/Todos.
//
// CORREÇÃO CRÍTICA (igual a contagem): não usamos where('active','==',true).
//   Motivo: 99% dos clientes ANTIGOS NÃO TEM o campo 'active' gravado no Firestore (undefined).
//   Firestore IGNORA COMPLETAMENTE esses docs em queries com where('active','==',true).
//   Resultado: de 22.859 clientes, só voltavam ~120 que realmente tem active=true no doc.
//   SOLUÇÃO: baixamos TODOS (igual getAllClients, cursor 1k em 1k com orderBy(__name__))
//   e FILTRAMOS LOCALMENTE removendo APENAS os que tem active === false (explicitamente marcados).
//   Clientes com active undefined/null são CONSIDERADOS ATIVOS (padrão default).
export async function getActiveClients(storeId) {
  const PAGE_SIZE = 1000
  const all = []
  let lastDoc = null
  let page = 0
  console.log(`[getActiveClients] Iniciando paginação (loja ${storeId}, ordem __name__ DESC, ${PAGE_SIZE}/página).`)
  console.log(`[getActiveClients] Filtrando LOCALMENTE: remove active===false. Undefined/null = ATIVO (padrão).`)
  while (true) {
    page++
    let q
    if (!lastDoc) {
      q = query(
        colRef,
        where('storeId', '==', storeId),
        orderBy('__name__', 'desc'),
        limit(PAGE_SIZE)
      )
    } else {
      q = query(
        colRef,
        where('storeId', '==', storeId),
        orderBy('__name__', 'desc'),
        startAfter(lastDoc),
        limit(PAGE_SIZE)
      )
    }
    const snap = await getDocs(q)
    if (snap.empty) {
      console.log(`[getActiveClients] Pg ${page}: VAZIA. Total bruto=${all.length}`)
      break
    }
    const docs = snap.docs
    for (let i = 0; i < docs.length; i++) all.push({ id: docs[i].id, ...docs[i].data() })
    console.log(`[getActiveClients] Pg ${page}: +${docs.length} total bruto=${all.length}`)
    lastDoc = docs[docs.length - 1]
    if (docs.length < PAGE_SIZE) break
    if (page >= 100) { console.warn(`[getActiveClients] Limite 100 pág ${all.length}.`); break }
  }
  const activeOnly = all.filter(c => c.active !== false)
  console.log(`[getActiveClients] Concluído: ${all.length} bruto → ${activeOnly.length} ATIVOS (filtrado active!==false) em ${page} página(s).`)
  return activeOnly
}

// Carrega TODOS os clientes de uma loja (independe do status active)
// Usado na busca por nome com substring local.
export async function getAllStoreClients(storeId) {
  const BATCH = 1000
  const all = []
  let lastDoc = null
  while (true) {
    const q = lastDoc
      ? query(colRef, where('storeId', '==', storeId), orderBy('__name__', 'asc'), startAfter(lastDoc), limit(BATCH))
      : query(colRef, where('storeId', '==', storeId), orderBy('__name__', 'asc'), limit(BATCH))
    const snap = await getDocs(q)
    snap.docs.forEach(d => all.push({ id: d.id, ...d.data() }))
    if (snap.docs.length < BATCH) break
    lastDoc = snap.docs[snap.docs.length - 1]
    if (all.length >= 100000) { console.warn('[getAllStoreClients] Limite de 100k atingido'); break }
  }
  return all
}

export async function getClientsByPage(storeId, page, pageSize, lastDoc = null) {
  // CORREÇÃO CRÍTICA: orderBy('__name__') (ID do documento) ao invés de orderBy('createdAt')
  // Motivo: clientes antigos (99% dos 22k) NÃO TEM o campo createdAt (null), e o Firestore
  // SIMPLESMENTE IGNORA esses docs em queries com orderBy. Resultado: só 82 clientes voltavam.
  // 'orderBy(__name__)' existe SEMPRE em TODO documento, não tem exceção → retorna 100% dos docs.
  //
  // NOTA: Firebase JS SDK NÃO tem offset(). Usamos cursor-based pagination (startAfter).
  // Se lastDoc for fornecido, usa cursor direto (eficiente). Se não, busca sequencialmente
  // até a página desejada (mantém compatibilidade com interface numérica).

  let clients = []
  let cursor = lastDoc

  // Se não tem cursor mas tem número da página > 1, busca páginas anteriores sequencialmente
  if (!cursor && page > 1) {
    for (let p = 1; p < page; p++) {
      const constraints = [
        where('storeId', '==', storeId),
        orderBy('__name__', 'desc'),
        limit(pageSize)
      ]
      if (cursor) constraints.push(startAfter(cursor))

      const q = query(colRef, ...constraints)
      const snap = await getDocs(q)
      const docs = snap.docs

      if (docs.length === 0) break // não há mais dados
      cursor = docs[docs.length - 1] // último doc desta página vira cursor para a próxima
    }
  }

  // Busca a página solicitada
  const constraints = [
    where('storeId', '==', storeId),
    orderBy('__name__', 'desc'),
    limit(pageSize)
  ]
  if (cursor) constraints.push(startAfter(cursor))

  const q = query(colRef, ...constraints)
  const snap = await getDocs(q)
  clients = snap.docs.map(d => ({ id: d.id, ...d.data() }))

  console.log(`[getClientsByPage] page=${page}, pageSize=${pageSize}, retornados=${clients.length} (orderBy __name__ + cursor)`)
  return clients
}

/**
 * Paginação por cursor (startAfter) — lê apenas pageSize documentos do servidor,
 * independentemente de qual página está sendo solicitada.
 *
 * Requer índice composto: storeId + active (se filtrar) + nameLower (ou outro campo de ordenação).
 *
 * @param {string} storeId
 * @param {number} pageSize — quantos documentos retornar (ex: 50)
 * @param {DocumentSnapshot|null} lastDoc — último doc da página anterior (cursor). null = primeira página.
 * @param {boolean|null} filterActive — null = todos, true = só ativos, false = só inativos
 * @param {string} orderField — campo para ordenar (padrão 'nameLower')
 * @param {'asc'|'desc'} orderDir — direção da ordenação
 * @returns {{ clients: Array, lastDoc: DocumentSnapshot|null, total: number|null, hasMore: boolean }}
 */
export async function getClientsPageCursor(storeId, pageSize = 50, lastDoc = null, filterActive = null, orderField = 'nameLower', orderDir = 'asc') {
  if (!storeId) return { clients: [], lastDoc: null, total: null, hasMore: false }

  const constraints = [
    where('storeId', '==', storeId),
    orderBy(orderField, orderDir),
  ]

  // Filtro opcional por active — exige índice storeId + active + orderField
  if (filterActive !== null) {
    constraints.push(where('active', '==', filterActive))
  }

  // Cursor: pular para depois do último doc da página anterior
  if (lastDoc) {
    constraints.push(startAfter(lastDoc))
  }

  constraints.push(limit(pageSize + 1)) // pega 1 a mais para saber se tem próxima página

  const q = query(colRef, ...constraints)
  const snap = await getDocs(q)
  const docs = snap.docs

  let hasMore = false
  let rawClients = docs
  let cursor = null

  if (docs.length > pageSize) {
    hasMore = true
    rawClients = docs.slice(0, pageSize) // descarta o extra
    cursor = docs[pageSize - 1]      // último da página real
  } else if (docs.length > 0) {
    cursor = docs[docs.length - 1]
  }

  const clients = rawClients.map(d => ({
    id: d.id,
    ...d.data(),
    active: d.data().active === false ? false : true
  }))

  // Total leve via getCountFromServer (0 reads cobrados, só 1 req HTTP)
  let total = null
  try {
    const countConstraints = [where('storeId', '==', storeId)]
    if (filterActive !== null) countConstraints.push(where('active', '==', filterActive))
    const countSnap = await getCountFromServer(query(colRef, ...countConstraints))
    total = countSnap.data().count
  } catch {
    total = null
  }

  return {
    clients,
    lastDoc: cursor,
    total,
    hasMore,
  }
}

// Busca rápida de clientes para modais e seleçõessob demanda (SelectClientModal, NewSaleModal, etc.)
// Executa buscas com prefixo indexado (nameLower, phoneDigits, cpfDigits, codeLower) com limite pequeno (ex: 30)
// SEM carregar 23.000 clientes na memória!
export async function searchClientsQuick({ storeId, term = '', maxResults = 30 }) {
  if (!storeId) return []
  const cleanTerm = String(term || '').trim()
  const lower = cleanTerm.toLowerCase()
  const digitsVal = cleanTerm.replace(/\D/g, '')

  // Se busca vazia, retorna os primeiros N clientes da loja
  if (!cleanTerm) {
    try {
      const q = query(
        colRef,
        where('storeId', '==', storeId),
        orderBy('nameLower', 'asc'),
        limit(maxResults)
      )
      const snap = await getDocs(q)
      if (!snap.empty) {
        return snap.docs.map(d => ({ id: d.id, ...d.data() }))
      }
    } catch {
      // Fallback para ordenação padrão se índice não existir
      const qFallback = query(
        colRef,
        where('storeId', '==', storeId),
        orderBy('__name__', 'desc'),
        limit(maxResults)
      )
      const snap = await getDocs(qFallback)
      return snap.docs.map(d => ({ id: d.id, ...d.data() }))
    }
  }

  const resultsMap = new Map()

  // 1. Busca por nome usando namePrefixes (mesmo comportamento da página de Clientes)
  const termWords = normalizeSearchTermWords(cleanTerm)
  if (termWords.length > 0) {
    try {
      const qPrefix = query(
        colRef,
        where('storeId', '==', storeId),
        where('namePrefixes', 'array-contains-any', termWords),
        limit(Math.max(maxResults * 2, 50))
      )
      const snapPrefix = await getDocs(qPrefix)
      const phrase = normalizeNameSearchable(cleanTerm)
      snapPrefix.forEach(d => {
        const clientData = d.data()
        const clientSearchable = normalizeNameSearchable(clientData.name)
        if (!phrase || clientSearchable.includes(phrase)) {
          if (!resultsMap.has(d.id) && resultsMap.size < maxResults) {
            resultsMap.set(d.id, { id: d.id, ...clientData })
          }
        }
      })
    } catch (e) {
      console.warn('[searchClientsQuick] busca namePrefixes falhou:', e?.message)
    }
  }

  // 2. Se tiver dígitos, busca por telefone, CPF ou CNPJ
  if (digitsVal.length >= 2 && resultsMap.size < maxResults) {
    // 2.1 Telefone prefix
    try {
      const qPhone = query(
        colRef,
        where('storeId', '==', storeId),
        orderBy('phoneDigits'),
        startAt(digitsVal),
        endAt(digitsVal + ''),
        limit(maxResults - resultsMap.size)
      )
      const snapPhone = await getDocs(qPhone)
      snapPhone.docs.forEach(d => resultsMap.set(d.id, { id: d.id, ...d.data() }))
    } catch {}

    // 2.2 CPF exato (se tiver 11 dígitos ou mais)
    if (digitsVal.length >= 11 && resultsMap.size < maxResults) {
      try {
        const qCpf = query(
          colRef,
          where('storeId', '==', storeId),
          where('cpfDigits', '==', digitsVal),
          limit(5)
        )
        const snapCpf = await getDocs(qCpf)
        snapCpf.docs.forEach(d => resultsMap.set(d.id, { id: d.id, ...d.data() }))
      } catch {}
    }
  }

  // 3. Busca por código (codeLower)
  if (lower.length >= 1 && resultsMap.size < maxResults) {
    try {
      const qCode = query(
        colRef,
        where('storeId', '==', storeId),
        where('code', '==', cleanTerm),
        limit(5)
      )
      const snapCode = await getDocs(qCode)
      snapCode.docs.forEach(d => resultsMap.set(d.id, { id: d.id, ...d.data() }))
    } catch {}
  }

  return Array.from(resultsMap.values()).slice(0, maxResults)
}

// Busca rápida com paginação numérica
export async function searchClientsByPage(storeId, searchTerm, page, pageSize, filterActive = null) {
  const term = searchTerm.trim()
  if (!term) return { clients: [], total: 0 }
  
  const lower = term.toLowerCase()
  const digitsVal = term.replace(/\D/g, '')
  // É numérico se conseguiu extrair algum dígito e o termo original
  // contém apenas dígitos (ou está vazio após remover não-dígitos)
  const isNumeric = digitsVal.length > 0 && digitsVal !== ''
  
  // 1. Contagem Total (rápida)
  let total = 0
  let qCount
  // Constraints base com filtro de active (opcional)
  const baseConstraints = [where('storeId', '==', storeId)]
  if (filterActive !== null) baseConstraints.push(where('active', '==', filterActive))
  if (isNumeric) {
    // Pesquisa por n\u00famero: telefone E WhatsApp E CPF (tr\u00eas queries separadas)
    // Firestore n\u00e3o permite OR em range queries, ent\u00e3o fazemos 3 queries.
    const qPhone = query(
      colRef,
      ...baseConstraints,
      orderBy('phoneDigits'),
      startAt(digitsVal),
      endAt(digitsVal + '\uf8ff')
    )
    const qWhatsapp = query(
      colRef,
      ...baseConstraints,
      orderBy('whatsappDigits'),
      startAt(digitsVal),
      endAt(digitsVal + '\uf8ff')
    )
    const qCpf = query(
      colRef,
      ...baseConstraints,
      orderBy('cpfDigits'),
      startAt(digitsVal),
      endAt(digitsVal + '\uf8ff')
    )
    // Busca documentos limitados para contar únicos sem duplicatas
    // getCountFromServer não suporta desduplicação, então buscamos IDs reais
    const [snapPhoneIds, snapWhatsappIds, snapCpfIds, snapCodeIds] = await Promise.all([
      getDocs(query(colRef, ...baseConstraints, orderBy('phoneDigits'), startAt(digitsVal), endAt(digitsVal + ''), limit(10000))),
      getDocs(query(colRef, ...baseConstraints, orderBy('whatsappDigits'), startAt(digitsVal), endAt(digitsVal + ''), limit(10000))),
      getDocs(query(colRef, ...baseConstraints, orderBy('cpfDigits'), startAt(digitsVal), endAt(digitsVal + ''), limit(10000))),
      getDocs(query(colRef, ...baseConstraints, where('code', '==', term), limit(50))).catch(() => ({ docs: [] }))
    ])
    // Une IDs únicos (Set para desduplicar)
    const uniqueIds = new Set([...snapPhoneIds.docs.map(d => d.id), ...snapWhatsappIds.docs.map(d => d.id), ...snapCpfIds.docs.map(d => d.id), ...snapCodeIds.docs.map(d => d.id)])
    total = uniqueIds.size

    // 2. Busca dos dados da p\u00e1gina (telefone + whatsapp + cpf)
    const targetIndex = (page - 1) * pageSize
    const qPhoneData = query(
      colRef,
      ...baseConstraints,
      orderBy('phoneDigits'),
      startAt(digitsVal),
      endAt(digitsVal + '\uf8ff'),
      limit(targetIndex + pageSize)
    )
    const qWhatsappData = query(
      colRef,
      ...baseConstraints,
      orderBy('whatsappDigits'),
      startAt(digitsVal),
      endAt(digitsVal + '\uf8ff'),
      limit(targetIndex + pageSize)
    )
    const qCpfData = query(
      colRef,
      ...baseConstraints,
      orderBy('cpfDigits'),
      startAt(digitsVal),
      endAt(digitsVal + '\uf8ff'),
      limit(targetIndex + pageSize)
    )
    const qCodeData = query(
      colRef,
      ...baseConstraints,
      where('code', '==', term),
      limit(50)
    )
    const [snapPhoneData, snapWhatsappData, snapCpfData, snapCodeData] = await Promise.all([
      getDocs(qPhoneData),
      getDocs(qWhatsappData),
      getDocs(qCpfData),
      getDocs(qCodeData)
    ])

    // Combina e remove duplicados (mesmo cliente pode aparecer em v\u00e1rios campos)
    const byId = new Map()
    snapPhoneData.docs.forEach(d => { if (!byId.has(d.id)) byId.set(d.id, { id: d.id, ...d.data() }) })
    snapWhatsappData.docs.forEach(d => { if (!byId.has(d.id)) byId.set(d.id, { id: d.id, ...d.data() }) })
    snapCpfData.docs.forEach(d => { if (!byId.has(d.id)) byId.set(d.id, { id: d.id, ...d.data() }) })
    snapCodeData.docs.forEach(d => { if (!byId.has(d.id)) byId.set(d.id, { id: d.id, ...d.data() }) })
    const allDocs = Array.from(byId.values())
    const pageDocs = allDocs.slice(targetIndex, targetIndex + pageSize)
    const clients = pageDocs

    return { clients, total }
  } else {
    // Pré-filtro INDEXADO por namePrefixes ("começo de cada palavra").
    // "pedro jose" → palavras [pedro, jose]. Usamos array-contains-any (qualquer
    // palavra) porque é o único campo indexado que faz prefix-match; depois
    // refinamos localmente pela frase contígua (abaixo).
    const termWords = normalizeSearchTermWords(term)
    if (termWords.length === 0) return { clients: [], total: 0 }

    // FRASE CONTÍGUA: nome colado (sem acento/espaço). "pedro jose" → "pedrojose".
    // Com 2+ palavras queremos a SEQUÊNCIA ("PEDRO JOSE …"), não "pedro OU jose".
    const phrase = normalizeNameSearchable(term)
    const isPhrase = termWords.length > 1 && !!phrase

    // Contagem TOTAL no servidor, só para busca de PALAVRA ÚNICA (caso simples em
    // que o pré-filtro é exato). Para FRASE, o total é calculado localmente
    // a seguir — porque "pedro OU jose" (pré-filtro) ≠ "pedro jose" (frase exata).
    let serverTotal = null
    if (!isPhrase) {
      try {
        const countConstraints = [
          where('storeId', '==', storeId),
          where('namePrefixes', 'array-contains-any', termWords),
        ]
        if (filterActive !== null) countConstraints.push(where('active', '==', filterActive))
        const countSnap = await getCountFromServer(query(colRef, ...countConstraints))
        serverTotal = countSnap.data().count
      } catch (e) {
        console.warn('[searchClientsByPage] count namePrefixes falhou (falta índice composto?):', e?.message)
        serverTotal = null
      }
    }

    const targetIndex = (page - 1) * pageSize

    let allClients
    if (isPhrase) {
      // Busca de FRASE: o pré-filtro (array-contains-any) é "pedro OU jose", um
      // SUPERCONJUNTO de "pedro jose". Para NÃO cortar candidatos (ex.: "PEDRO
      // JOSE SCHNEIDER" fica além do 50º match), trazemos TODOS os candidatos
      // (sem limit, ordenados por nameSearchable) e refinamos em memória pela
      // frase contígua. Nome que casa com "pedro OU jose" é pequeno na prática;
      // o refino final é exato. Se o pré-filtro falhar, cai no total da loja.
      try {
        const snap = await getDocs(
          query(
            colRef,
            where('storeId', '==', storeId),
            where('namePrefixes', 'array-contains-any', termWords),
            orderBy('nameSearchable'),
          )
        )
        allClients = snap.docs.map(d => ({ id: d.id, ...d.data() }))
      } catch (e) {
        console.warn('[searchClientsByPage] pré-filtro namePrefixes falhou, tentando total:', e?.message)
        try {
          const snapAll = await getDocs(query(colRef, where('storeId', '==', storeId), orderBy('nameSearchable')))
          allClients = snapAll.docs.map(d => ({ id: d.id, ...d.data() }))
        } catch (e2) {
          console.error('[searchClientsByPage] busca total falhou:', e2?.message)
          allClients = []
        }
      }
      // Refino exato: mantém só quem tem a frase colada contígua (usa c.name,
      // robusto mesmo em cliente antigo sem o campo nameSearchable).
      allClients = allClients.filter(c => normalizeNameSearchable(c.name).includes(phrase))
    } else {
      // Busca de PALAVRA ÚNICA: pré-filtro exato + paginação por limit.
      const dataConstraints = [
        where('storeId', '==', storeId),
        where('namePrefixes', 'array-contains-any', termWords),
      ]
      const dataFetchSize = Math.min(pageSize * page, 10000)
      try {
        const snap = await getDocs(query(colRef, ...dataConstraints, limit(dataFetchSize)))
        allClients = snap.docs.map(d => ({ id: d.id, ...d.data() }))
      } catch (e) {
        console.error('[searchClientsByPage] busca namePrefixes falhou:', e?.message)
        allClients = []
      }
    }

    // Filtra status localmente (resultado já é pequeno por causa do nome)
    if (filterActive === true) {
      allClients = allClients.filter(c => c.active !== false)
    } else if (filterActive === false) {
      allClients = allClients.filter(c => c.active === false)
    }

    // Total p/ paginação:
    // - frase (2+ palavras): total local exato (conjunto contíguo).
    // - palavra única: total do servidor (contagem exata), fallback local.
    total = isPhrase ? allClients.length : (serverTotal !== null ? serverTotal : allClients.length)

    const pageClients = allClients.slice(targetIndex, targetIndex + pageSize)
    const clients = pageClients.map(c => ({ id: c.id, ...c }))
    return { clients, total }
  }
}

export async function addClient(client, storeId, opts = {}){
  if (!storeId) throw new Error('storeId é obrigatório ao criar cliente')
  // Resolve ownerId: pode ser passado via opts.ownerId ou buscar na loja
  let ownerId = opts.ownerId || client.ownerId || ''
  if (!ownerId) {
    try {
      const store = await getStoreById(storeId)
      ownerId = store?.ownerId || ''
    } catch {}
  }
  const ownerClientKey = buildOwnerClientKey(client)

  let finalCode = String(client.code || '').trim()
  if (!finalCode) {
    try {
      finalCode = await getNextClientCode(storeId)
    } catch {
      finalCode = ''
    }
  }

  const data = {
    storeId,
    ownerId: ownerId || '',
    ownerClientKey: ownerClientKey || '',
    name: client.name ?? 'Novo Cliente',
    whatsapp: client.whatsapp ?? '',
    phone: client.phone ?? '',
    cpf: client.cpf ?? '',
    cnpj: client.cnpj ?? '',
    allowCredit: client.allowCredit ?? false,
    isCompany: client.isCompany ?? false,
    cep: client.cep ?? '',
    address: client.address ?? '',
    number: client.number ?? '',
    complement: client.complement ?? '',
    neighborhood: client.neighborhood ?? '',
    city: client.city ?? '',
    state: client.state ?? '',
    email: client.email ?? '',
    notes: client.notes ?? '',
    code: finalCode,
    identity: client.identity ?? '',
    stateRegistrationIndicator: client.stateRegistrationIndicator ?? '',
    motherName: client.motherName ?? '',
    birthDate: client.birthDate ?? '',
    active: client.active === false ? false : true,
    createdBy: client.createdBy ?? client.lastEditedBy ?? 'Admin',
    lastEditedBy: client.lastEditedBy ?? client.createdBy ?? 'Admin',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }
  data.nameLower = normalize(data.name)
  data.codeLower = normalize(data.code)
  data.phoneDigits = digits(data.phone)
  data.whatsappDigits = digits(data.whatsapp)
  data.cpfDigits = digits(data.cpf)
  data.cnpjDigits = digits(data.cnpj)
  data.nameSearchable = normalizeNameSearchable(data.name)
  data.namePrefixes = toPrefixes(data.name)
  const res = await addDoc(colRef, data)
  const createdClient = { id: res.id, ...data, createdAt: new Date(), updatedAt: new Date() }

  // ----------------------------------------------------------
  // AUTO-SYNC: espelha cliente nas outras lojas do MESMO DONO
  // (background sem await no caller — retorna void Promise)
  // ----------------------------------------------------------
  if (ownerId && opts.autoSync !== false) {
    // Fire-and-forget: não bloqueia fluxo de criação do cliente
    syncClientToOwnerStores(createdClient, storeId, ownerId, { isNew: true }).catch(() => {})
  }
  return createdClient
}

// ============================================================
// SINCRONIZA 1 CLIENTE INDIVIDUAL -> OUTRAS LOJAS DO DONO
// (usa ownerId + ownerClientKey para não duplicar / conflitar IDs)
// Retorna: { copied: 0, skipped: 0, targetStores: [...] }
// ============================================================
export async function syncClientToOwnerStores(client, currentStoreId, ownerId, opts = {}) {
  if (!client || !ownerId) return { copied: 0, skipped: 0, targetStores: [] }
  const ownerKey = client.ownerClientKey || buildOwnerClientKey(client)
  const stores = await listStoresByOwner(ownerId).catch(() => [])
  let otherStores = stores.filter(s => String(s.id) !== String(currentStoreId))
  // Filtro opcional: sincronizar apenas para lojas específicas (ex: sincronização individual)
  if (Array.isArray(opts.targetStoreIds) && opts.targetStoreIds.length > 0) {
    const wanted = new Set(opts.targetStoreIds.map(String))
    otherStores = otherStores.filter(s => wanted.has(String(s.id)))
  }
  if (otherStores.length === 0) return { copied: 0, skipped: 0, targetStores: [] }

  let copied = 0
  let skipped = 0

  for (const other of otherStores) {
    // Verifica se já existe cliente com mesmo ownerClientKey/CPF/WhatsApp na outra loja
    // (não copia 2x — evita conflito e duplicação)
    const existing = await findExistingClientInStore({
      storeId: other.id,
      ownerId,
      ownerClientKey: ownerKey,
      cpf: client.cpf,
      cnpj: client.cnpj,
      whatsapp: client.whatsapp,
      phone: client.phone,
    })
    if (existing) { skipped++; continue }

    try {
      // Cria novo documento com PRÓPRIO ID (addDoc gera aleatório novo) — NÃO conflita com o master.
      // Os 2 documentos compartilham o MESMO ownerId + ownerClientKey.
      const nextCode = opts.isNew ? (client.code || '') : client.code
      const copyData = {
        storeId: other.id,
        ownerId,
        ownerClientKey: ownerKey,
        name: client.name ?? 'Novo Cliente',
        whatsapp: client.whatsapp ?? '',
        phone: client.phone ?? '',
        cpf: client.cpf ?? '',
        cnpj: client.cnpj ?? '',
        allowCredit: !!client.allowCredit,
        isCompany: !!client.isCompany,
        cep: client.cep ?? '',
        address: client.address ?? '',
        number: client.number ?? '',
        complement: client.complement ?? '',
        neighborhood: client.neighborhood ?? '',
        city: client.city ?? '',
        state: client.state ?? '',
        email: client.email ?? '',
        notes: client.notes ?? '',
        code: nextCode,
        identity: client.identity ?? '',
        stateRegistrationIndicator: client.stateRegistrationIndicator ?? '',
        motherName: client.motherName ?? '',
        birthDate: client.birthDate ?? '',
        active: client.active === false ? false : true,
        createdBy: client.createdBy || '',
        lastEditedBy: client.lastEditedBy || '',
        syncedFromStoreId: String(currentStoreId || ''),
        syncedFromClientId: String(client.id || ''),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }
      copyData.nameLower = normalize(copyData.name)
      copyData.codeLower = normalize(copyData.code)
      copyData.phoneDigits = digits(copyData.phone)
      copyData.whatsappDigits = digits(copyData.whatsapp)
      copyData.cpfDigits = digits(copyData.cpf)
      copyData.cnpjDigits = digits(copyData.cnpj)
      copyData.nameSearchable = normalizeNameSearchable(copyData.name)
      copyData.namePrefixes = toPrefixes(copyData.name)
      await addDoc(colRef, copyData)
      copied++
    } catch { skipped++ }
  }
  return { copied, skipped, targetStores: otherStores.map(s => s.id) }
}

// ============================================================
// LISTA OUTRAS LOJAS DO MESMO DONO (para o seletor de sync individual)
// ============================================================
export async function listOtherStoresOfOwner(currentStoreId) {
  if (!currentStoreId) return []
  let ownerId = ''
  try {
    const store = await getStoreById(currentStoreId)
    ownerId = store?.ownerId || ''
  } catch {}
  if (!ownerId) return []
  const all = await listStoresByOwner(ownerId).catch(() => [])
  return all.filter(s => String(s.id) !== String(currentStoreId))
}

// ============================================================
// SINCRONIZA 1 CLIENTE PARA 1 LOJA ESPECÍFICA DO MESMO DONO
// (botão "Sincronizar cliente" no menu de 3 pontinhos)
// Retorna: { ok, copied, skipped, alreadyExists, targetStore, error }
// ============================================================
export async function syncClientToTargetStore(client, currentStoreId, targetStoreId) {
  if (!client || !targetStoreId) return { ok: false, copied: 0, skipped: 0 }
  let ownerId = ''
  try {
    const store = await getStoreById(currentStoreId)
    ownerId = store?.ownerId || ''
  } catch {}
  if (!ownerId) return { ok: false, copied: 0, skipped: 0, error: 'owner' }

  const res = await syncClientToOwnerStores(client, currentStoreId, ownerId, {
    isNew: true,
    targetStoreIds: [targetStoreId],
  })
  return {
    ok: true,
    copied: res.copied,
    skipped: res.skipped,
    alreadyExists: res.copied === 0 && res.skipped > 0,
    targetStore: targetStoreId,
  }
}

// ============================================================
// SINCRONIZAÇÃO EM LOTE (botão Opções -> Sincronizar Clientes)
// Percorre TODOS os clientes da loja atual e replica nas outras do mesmo dono
// onProgress({ step, total, copied, skipped, currentClientName })
// Retorna: { total, copied, skipped, errors }
// ============================================================
export async function bulkSyncAllClientsToOwnerStores(currentStoreId, onProgress) {
  if (!currentStoreId) return { total: 0, copied: 0, skipped: 0, errors: 0 }

  // 1. Resolve ownerId
  let ownerId = ''
  try {
    const store = await getStoreById(currentStoreId)
    ownerId = store?.ownerId || ''
  } catch {}
  if (!ownerId) return { total: 0, copied: 0, skipped: 0, errors: 0, noOwner: true }

  // 2. Outras lojas do mesmo dono
  const allStores = await listStoresByOwner(ownerId).catch(() => [])
  const otherStores = allStores.filter(s => String(s.id) !== String(currentStoreId))
  if (otherStores.length === 0) return { total: 0, copied: 0, skipped: 0, errors: 0, noOtherStores: true }

  // 3. Carrega TODOS clientes da loja atual
  const allCurrentClients = await getAllClients(currentStoreId).catch(() => [])
  const total = allCurrentClients.length
  let copied = 0, skipped = 0, errors = 0

  // 4. Processa em lotes de 50 (writeBatch + pausas para não estourar limites Firestore)
  const BATCH_SIZE = 50
  for (let i = 0; i < total; i += BATCH_SIZE) {
    const batch = allCurrentClients.slice(i, i + BATCH_SIZE)
    for (let j = 0; j < batch.length; j++) {
      const cli = batch[j]
      const globalIdx = i + j + 1
      onProgress && onProgress({
        step: globalIdx,
        total,
        copied,
        skipped,
        errors,
        currentClientName: cli.name || 'Cliente',
      })
      try {
        // Para cada outra loja: verifica duplicata, cria cópia se faltar
        for (const other of otherStores) {
          const ownerKey = cli.ownerClientKey || buildOwnerClientKey(cli)
          const existing = await findExistingClientInStore({
            storeId: other.id,
            ownerId,
            ownerClientKey: ownerKey,
            cpf: cli.cpf,
            cnpj: cli.cnpj,
            whatsapp: cli.whatsapp,
            phone: cli.phone,
          })
          if (existing) { skipped++; continue }
          try {
            const copyData = {
              storeId: other.id,
              ownerId,
              ownerClientKey: ownerKey,
              name: cli.name ?? 'Novo Cliente',
              whatsapp: cli.whatsapp ?? '',
              phone: cli.phone ?? '',
              cpf: cli.cpf ?? '',
              cnpj: cli.cnpj ?? '',
              allowCredit: !!cli.allowCredit,
              isCompany: !!cli.isCompany,
              cep: cli.cep ?? '',
              address: cli.address ?? '',
              number: cli.number ?? '',
              complement: cli.complement ?? '',
              neighborhood: cli.neighborhood ?? '',
              city: cli.city ?? '',
              state: cli.state ?? '',
              email: cli.email ?? '',
              notes: cli.notes ?? '',
              code: cli.code || '',
              identity: cli.identity ?? '',
              stateRegistrationIndicator: cli.stateRegistrationIndicator ?? '',
              motherName: cli.motherName ?? '',
              birthDate: cli.birthDate ?? '',
              active: cli.active === false ? false : true,
              createdBy: cli.createdBy || '',
              lastEditedBy: cli.lastEditedBy || '',
              syncedFromStoreId: String(currentStoreId || ''),
              syncedFromClientId: String(cli.id || ''),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            }
            copyData.nameLower = normalize(copyData.name)
            copyData.codeLower = normalize(copyData.code)
            copyData.phoneDigits = digits(copyData.phone)
            copyData.whatsappDigits = digits(copyData.whatsapp)
            copyData.cpfDigits = digits(copyData.cpf)
            copyData.cnpjDigits = digits(copyData.cnpj)
            copyData.nameSearchable = normalizeNameSearchable(copyData.name)
            copyData.namePrefixes = toPrefixes(copyData.name)
            await addDoc(colRef, copyData)
            copied++
          } catch { errors++ }
        }
      } catch { errors++ }
    }
    // pausa 30ms entre lotes para não saturar
    await new Promise(r => setTimeout(r, 30))
  }
  onProgress && onProgress({ step: total, total, copied, skipped, errors, done: true })
  return { total, copied, skipped, errors, otherStoresCount: otherStores.length }
}

export async function updateClient(id, partial){
  const ref = doc(db, 'clients', id)
  let normalized = {}
  try {
    const snap = await getDoc(ref)
    const cur = snap.exists() ? snap.data() : {}
    const merged = { ...cur, ...partial }
    // CORREÇÃO: 'active' SEMPRE gravado como boolean (nunca undefined).
    // Se o cliente antigo não tem o campo (undefined), default = true (considerado ativo).
    const finalPartial = { ...partial }
    if ('active' in finalPartial) {
      finalPartial.active = finalPartial.active === false ? false : true
    }
    normalized = {
      nameLower: normalize(merged.name),
      codeLower: normalize(merged.code),
      phoneDigits: digits(merged.phone),
      whatsappDigits: digits(merged.whatsapp),
      cpfDigits: digits(merged.cpf),
      cnpjDigits: digits(merged.cnpj),
      nameSearchable: normalizeNameSearchable(merged.name),
      namePrefixes: toPrefixes(merged.name),
    }
    await updateDoc(ref, { ...finalPartial, ...normalized, updatedAt: serverTimestamp() })
  } catch {
    const finalPartial = { ...partial, updatedAt: serverTimestamp() }
    if ('active' in finalPartial) finalPartial.active = finalPartial.active === false ? false : true
    await updateDoc(ref, finalPartial)
  }
  const finalOut = { ...partial, ...normalized, updatedAt: new Date() }
  if ('active' in finalOut) finalOut.active = finalOut.active === false ? false : true
  return finalOut
}

export async function removeClient(id){
  const ref = doc(db, 'clients', id)
  await deleteDoc(ref)
}

// Calcula o maior código já usado (usado apenas para inicializar o contador e como fallback)
async function computeMaxClientCode(storeId) {
  const q = query(colRef, where('storeId', '==', storeId))
  const snapshot = await getDocs(q)
  let maxCode = 0
  snapshot.docs.forEach(doc => {
    const data = doc.data()
    if (data.code) {
      const num = parseInt(data.code, 10)
      if (!isNaN(num) && num > maxCode) maxCode = num
    }
  })
  return maxCode
}

// Gera o próximo código sequencial usando contador atômico em
// stores/{storeId}/counters/client_code, evitando full scan e códigos duplicados.
export async function getNextClientCode(storeId) {
  if (!storeId) return '1'
  const counterRef = doc(db, 'stores', storeId, 'counters', 'client_code')
  try {
    const counterSnap = await getDoc(counterRef)
    if (!counterSnap.exists()) {
      // Inicializa a partir do maior código existente (executa uma única vez)
      const max = await computeMaxClientCode(storeId)
      await setDoc(counterRef, { current: max }, { merge: true })
    }
    await setDoc(counterRef, { current: increment(1) }, { merge: true })
    const after = await getDoc(counterRef)
    const next = after.exists() ? Number(after.data().current || 1) : 1
    return next.toString()
  } catch (error) {
    console.error('Erro ao gerar próximo código de cliente:', error)
    try {
      const max = await computeMaxClientCode(storeId)
      return (max + 1).toString()
    } catch {
      return '1'
    }
  }
}

// Retorna TODOS os clientes de uma loja (para Smart Cache)
// CORREÇÃO: usa PAGINAÇÃO POR CURSOR de 1000 em 1000 para não cair no limite
// implícito do Firestore.
// CORREÇÃO CRÍTICA 2: orderBy('__name__') (ID do doc) NÃO orderBy('createdAt')
//   Motivo: 99% dos clientes antigos NÃO TEM o campo createdAt (null).
//   O Firestore IGNORA COMPLETAMENTE documentos que não possuem o campo do orderBy
//   (não retorna nem no final como null). Resultado: de 22k clientes, 82 voltavam.
//   __name__ = ID do documento → SEMPRE existe, SEMPRE não nulo → 22k completos.
export async function getAllClients(storeId) {
  const PAGE_SIZE = 1000
  const all = []
  let lastDoc = null
  let page = 0
  console.log(`[getAllClients] Iniciando paginação de clientes da loja ${storeId} (ordem por __name__ DESC, ${PAGE_SIZE} docs por página)`)
  while (true) {
    page++
    let q
    if (!lastDoc) {
      q = query(
        colRef,
        where('storeId', '==', storeId),
        orderBy('__name__', 'desc'),
        limit(PAGE_SIZE)
      )
    } else {
      q = query(
        colRef,
        where('storeId', '==', storeId),
        orderBy('__name__', 'desc'),
        startAfter(lastDoc),
        limit(PAGE_SIZE)
      )
    }
    const snap = await getDocs(q)
    if (snap.empty) {
      console.log(`[getAllClients] Página ${page}: VAZIA. Finalizando. Total=${all.length}`)
      break
    }
    const docs = snap.docs
    for (let i = 0; i < docs.length; i++) {
      const d = docs[i]
      all.push({ id: d.id, ...d.data() })
    }
    console.log(`[getAllClients] Página ${page}: +${docs.length} docs. Total acumulado=${all.length}`)
    lastDoc = docs[docs.length - 1]
    if (docs.length < PAGE_SIZE) break
    // Segurança extra: evita loop infinito (teórico), max 100 páginas = 100k clientes
    if (page >= 100) {
      console.warn(`[getAllClients] Atingiu limite de 100 páginas (${all.length} clientes). Interrompendo paginação.`)
      break
    }
  }
  console.log(`[getAllClients] Concluído: ${all.length} clientes carregados em ${page} página(s).`)
  return all
}
