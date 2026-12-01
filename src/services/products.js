import { collection, addDoc, updateDoc, doc, onSnapshot, query, orderBy, serverTimestamp, where, deleteDoc, getDocs, getCountFromServer, limit, getDoc, setDoc, increment, runTransaction, startAfter } from 'firebase/firestore'
import { db } from '../lib/firebase'
import { getStoreById, listStoresByOwner } from './stores'

const colRef = collection(db, 'products')

export function listenProducts(callback, storeId){
  // CORREÇÃO CRÍTICA (igual clientes): orderBy('__name__') (ID do documento) NÃO orderBy('createdAt')
  // Motivo: produtos antigos NÃO TEM createdAt → orderBy(createdAt) IGNORA eles completamente!
  // __name__ sempre existe → retorna 100% dos docs da loja
  // Sem limit() para garantir que TODOS os produtos da loja sejam carregados
  // e a busca por nome/código/reference encontre qualquer produto, não apenas os 50 primeiros.
  const q = storeId
    ? query(colRef, where('storeId','==',storeId), orderBy('__name__', 'desc'))
    : query(colRef, orderBy('__name__', 'desc'))
  return onSnapshot(q, (snap) => {
    const items = snap.docs
      .map(d => ({ id: d.id, ...d.data() }))
    callback(items)
  }, (err) => {
    console.error('listenProducts error', err)
  })
}

export function listenCatalogProducts(callback, storeId){
  if (!storeId) return () => {}
  // Removido o filtro where('showInCatalog','==', true) e o limite
  // para garantir que TODOS os produtos da loja sejam carregados e filtrados no cliente.
  // Isso resolve problemas onde produtos novos ou específicos ficavam fora do limite inicial.
  const q = query(
    colRef, 
    where('storeId', '==', storeId)
  )
  return onSnapshot(q, (snap) => {
    const items = snap.docs
      .map(d => ({ id: d.id, ...d.data() }))
      .filter(p => p.showInCatalog === true && p.active !== false && p.status !== 'inactive' && p.disabled !== true) // Apenas produtos ativos e disponíveis para o catálogo
    callback(items)
  }, (err) => {
    console.error('listenCatalogProducts error', err)
  })
}

export async function getTotalProductsCount(storeId) {
  const q = query(colRef, where('storeId', '==', storeId))
  const snap = await getCountFromServer(q)
  return snap.data().count
}

// Retorna contagem TOTAL de PRODUTOS ATIVOS (0 reads cobrados — só metadados getCountFromServer)
// CORREÇÃO CRÍTICA (igual clientes): 99% dos produtos ANTIGOS não tem o campo 'active' gravado.
// Firestore IGNORA COMPLETAMENTE docs undefined em where('active','==',true).
// Portanto, consideramos TODOS os produtos (menos active===false) como ativos.
export async function getTotalActiveProductsCount(storeId) {
  const q = query(colRef, where('storeId', '==', storeId))
  const snap = await getCountFromServer(q)
  return snap.data().count
}

// Retorna APENAS PRODUTOS ATIVOS (paginação cursor 1k em 1k)
// ESTRATÉGIA SMART CACHE: primeiro carregamento SÓ ativos (economiza inativos).
// Inativos SÓ baixados se o usuário abrir filtros e marcar filterInactive=true.
//
// CORREÇÃO CRÍTICA (igual clientes): não usamos where('active','==',true).
//   Motivo: 99% dos produtos ANTIGOS não tem o campo active (undefined) → Firestore os IGNORA.
//   SOLUÇÃO: baixamos TUDO (cursor 1k/pg orderBy __name__) e FILTRAMOS LOCALMENTE
//   removendo apenas active===false. Undefined/null = CONSIDERADO ATIVO (padrão default).
export async function getActiveProducts(storeId) {
  const PAGE_SIZE = 1000
  const all = []
  let lastDoc = null
  let page = 0
  console.log(`[getActiveProducts] Iniciando paginação produtos loja ${storeId} (ordem __name__ DESC, ${PAGE_SIZE}/página).`)
  console.log(`[getActiveProducts] Filtrando LOCALMENTE: remove active===false. Undefined/null = ATIVO.`)
  try {
    while (true) {
      page++
      let q
      if (!lastDoc) {
        q = query(colRef, where('storeId', '==', storeId), orderBy('__name__', 'desc'), limit(PAGE_SIZE))
      } else {
        q = query(colRef, where('storeId', '==', storeId), orderBy('__name__', 'desc'), startAfter(lastDoc), limit(PAGE_SIZE))
      }
      const snap = await getDocs(q)
      if (snap.empty) {
        console.log(`[getActiveProducts] Pg ${page}: VAZIA. Total bruto=${all.length}`)
        break
      }
      snap.docs.forEach(d => all.push({ id: d.id, ...d.data() }))
      console.log(`[getActiveProducts] Pg ${page}: +${snap.docs.length} total bruto=${all.length}`)
      if (snap.docs.length < PAGE_SIZE) break
      lastDoc = snap.docs[snap.docs.length - 1]
      if (page >= 100) {
        console.warn(`[getActiveProducts] Limite 100 pág (${all.length}). Parando.`)
        break
      }
    }
  } catch (err) {
    console.error('Erro em getActiveProducts:', err)
  }
  const activeOnly = all.filter(p => p.active !== false)
  console.log(`[getActiveProducts] Concluído: ${all.length} bruto → ${activeOnly.length} ATIVOS em ${page} página(s).`)
  return activeOnly
}

// Retorna TODOS os produtos da loja com PAGINAÇÃO POR CURSOR de 1000 em 1000
// (evita limite implícito do firestore 81/500 docs)
// CORREÇÃO CRÍTICA: orderBy('__name__') SEMPRE → produtos SEM createdAt não são ignorados.
export async function getAllProducts(storeId) {
  const PAGE_SIZE = 1000
  const all = []
  let lastDoc = null
  let page = 0
  console.log(`[getAllProducts] Iniciando paginação produtos loja ${storeId} (ordem __name__ DESC, ${PAGE_SIZE}/página)`)
  try {
    while (true) {
      page++
      let q
      if (!lastDoc) {
        q = query(colRef, where('storeId', '==', storeId), orderBy('__name__', 'desc'), limit(PAGE_SIZE))
      } else {
        q = query(colRef, where('storeId', '==', storeId), orderBy('__name__', 'desc'), startAfter(lastDoc), limit(PAGE_SIZE))
      }
      const snap = await getDocs(q)
      if (snap.empty) {
        console.log(`[getAllProducts] Página ${page}: VAZIA. Finalizando. Total=${all.length}`)
        break
      }
      snap.docs.forEach(d => all.push({ id: d.id, ...d.data() }))
      console.log(`[getAllProducts] Pg ${page}: +${snap.docs.length} total=${all.length}`)
      if (snap.docs.length < PAGE_SIZE) break
      lastDoc = snap.docs[snap.docs.length - 1]
      if (page >= 100) {
        console.warn(`[getAllProducts] Limite 100 páginas (${all.length} produtos). Parando.`)
        break
      }
    }
  } catch (err) {
    console.error('Erro em getAllProducts:', err)
  }
  console.log(`[getAllProducts] Concluído: ${all.length} produtos em ${page} página(s).`)
  return all
}

export async function getProductsByPage(storeId, page, pageSize) {
  // CORREÇÃO: orderBy('__name__') não createdAt (garante 100% docs, sem ignorar velhos)
  const targetIndex = (page - 1) * pageSize
  const qBig = query(colRef, where('storeId', '==', storeId), orderBy('__name__', 'desc'), limit(targetIndex + pageSize))
  const snap = await getDocs(qBig)
  const allDocs = snap.docs
  const pageDocs = allDocs.slice(targetIndex, targetIndex + pageSize)
  console.log(`[getProductsByPage] p=${page} sz=${pageSize} all=${allDocs.length} retornados=${pageDocs.length} (orderBy __name__)`)
  return pageDocs.map(d => ({ id: d.id, ...d.data() }))
}

export async function getProductById(id) {
  const ref = doc(db, 'products', id)
  const snap = await getDoc(ref)
  if (!snap.exists()) return null
  return { id: snap.id, ...snap.data() }
}

/**
 * Paginação por cursor (startAfter) para produtos — lê apenas pageSize docs
 * do servidor, independente da página. Espelha getClientsPageCursor.
 *
 * @param {string} storeId
 * @param {number} pageSize — quantos docs por página (ex: 50)
 * @param {DocumentSnapshot|null} lastDoc — cursor (último doc da pág. anterior). null = 1ª página.
 * @param {boolean|null} filterActive — null = todos, true = ativos, false = inativos
 * @param {string} orderField — campo de ordenação (padrão 'nameLower')
 * @param {'asc'|'desc'} orderDir
 * @returns {{ products: Array, lastDoc: DocumentSnapshot|null, total: number|null, hasMore: boolean }}
 */
// Fim do intervalo p/ "começa com" (prefixo): p/ um prefixo P, o intervalo
// [P, P++) cobre exatamente as strings que começam com P. PUpper = P com o
// último caractere incrementado em 1.
const prefixUpper = (p) => {
  const s = String(p)
  return s.slice(0, -1) + String.fromCharCode(s.charCodeAt(s.length - 1) + 1)
}

export async function getProductsPageCursor(storeId, pageSize = 50, lastDoc = null, filterActive = null, orderField = 'nameLower', orderDir = 'asc', filterCategory = null, filterNcm = null, filterCest = null) {
  if (!storeId) return { products: [], lastDoc: null, total: null, hasMore: false }
  const hasActive = filterActive !== null
  const hasCat = filterCategory != null && filterCategory !== ''
  const ncmP = (filterNcm != null && filterNcm !== '') ? String(filterNcm) : null
  const cestP = (filterCest != null && filterCest !== '') ? String(filterCest) : null

  const buildQuery = (o) => {
    const c = [where('storeId', '==', storeId), orderBy(orderField, orderDir)]
    if (o.cat && hasCat) c.push(where('categoryId', '==', filterCategory))
    if (o.ncm && ncmP) { c.push(where('ncm', '>=', ncmP)); c.push(where('ncm', '<', prefixUpper(ncmP))) }
    if (o.cest && cestP) { c.push(where('cest', '>=', cestP)); c.push(where('cest', '<', prefixUpper(cestP))) }
    if (o.active && hasActive) c.push(where('active', '==', filterActive))
    if (lastDoc) c.push(startAfter(lastDoc))
    c.push(limit(pageSize + 1)) // 1 extra p/ detectar hasMore
    return query(colRef, ...c)
  }

  // Tenta a query completa; se faltar índice composto, degrada em degraus (solta
  // na ordem: active → categoria → CEST → NCM) até o índice base storeId+nameLower
  // (sempre existe) → nunca deixa a tela vazia.
  const base = { active: hasActive, cat: hasCat, ncm: ncmP != null, cest: cestP != null }
  const attempts = [
    base,
    { ...base, active: false },
    { ...base, active: false, cat: false },
    { ...base, active: false, cat: false, cest: false },
    { ...base, active: false, cat: false, cest: false, ncm: false },
  ]
  let snap = null
  let used = null
  for (const o of attempts) {
    try {
      snap = await getDocs(buildQuery(o))
      used = o
      // Só avisa se realmente descartamos um filtro que o usuário pediu
      // (índice composto não pronto → a query ficou sem active/categoria/etc).
      if ((hasActive && !o.active) || (hasCat && !o.cat) || (ncmP && !o.ncm) || (cestP && !o.cest)) {
        console.warn(`[getProductsPageCursor] índice indisponível, degradando (usa active=${o.active}, categoria=${o.cat}, ncm=${o.ncm}, cest=${o.cest})`)
      }
      break
    } catch (e) {
      console.warn('[getProductsPageCursor] índice composto indisponível, tentando sem esse filtro:', e?.message)
    }
  }
  if (!snap) return { products: [], lastDoc: null, total: null, hasMore: false }
  const docs = snap.docs

  let hasMore = false
  let products = docs
  let cursor = null

  if (docs.length > pageSize) {
    hasMore = true
    products = docs.slice(0, pageSize)
    cursor = docs[pageSize - 1]
  } else if (docs.length > 0) {
    cursor = docs[docs.length - 1]
  }

  // Total leve via getCountFromServer (0 reads, só 1 req HTTP). Best-effort:
  // se faltar o índice de contagem, vira null e a UI usa a estimativa da página.
  let total = null
  try {
    const countConstraints = [where('storeId', '==', storeId)]
    if (used && used.active && hasActive) countConstraints.push(where('active', '==', filterActive))
    if (used && used.cat && hasCat) countConstraints.push(where('categoryId', '==', filterCategory))
    if (used && used.ncm && ncmP) { countConstraints.push(where('ncm', '>=', ncmP)); countConstraints.push(where('ncm', '<', prefixUpper(ncmP))) }
    if (used && used.cest && cestP) { countConstraints.push(where('cest', '>=', cestP)); countConstraints.push(where('cest', '<', prefixUpper(cestP))) }
    const countSnap = await getCountFromServer(query(colRef, ...countConstraints))
    total = countSnap.data().count
  } catch {
    total = null
  }

  return {
    products: products.map(d => ({ id: d.id, ...d.data() })),
    lastDoc: cursor,
    total,
    hasMore,
  }
}

// Tokeniza o termo em palavras — usado pela busca "por palavra" (casa a palavra
// inteira em qualquer posição, ex.: 'teste' dentro de 'Produto Teste').
const tokenizeTerm = (term) =>
  String(term || '').toLowerCase().split(/[^a-z0-9à-öø-ÿ]+/).map(w => w.trim()).filter(Boolean)

/**
 * Busca paginada por PALAVRA (barata): array-contains no campo `searchWords`.
 * Casa a palavra em QUALQUER posição e em todos os campos pesquisáveis
 * (nome, referência, código, barra, NCM, CEST), SEM baixar a loja.
 * Firestore só aceita 1 array-contains por campo → usamos a 1ª palavra do termo.
 * Exige o índice composto `storeId + searchWords` (em firestore.indexes.json).
 * Se o índice ainda não está pronto, degrada para a busca por prefixo.
 */
export async function searchProductsCursor(storeId, term = '', pageSize = 50, page = 1) {
  const cleanTerm = String(term || '').trim().toLowerCase()
  if (!storeId || !cleanTerm) return { products: [], lastDoc: null, total: 0, hasMore: false }

  const words = tokenizeTerm(cleanTerm)
  const token = words[0] || cleanTerm
  if (!token) return { products: [], lastDoc: null, total: 0, hasMore: false }

  // array-contains não combina bem com cursor/orderBy, então buscamos um teto
  // (SEARCH_FETCH_CAP) de casamentos em uma query e fatiamos a página localmente.
  // Custo é bounded (máx SEARCH_FETCH_CAP reads) e o total vem do count (leve).
  const SEARCH_FETCH_CAP = 500

  let snap
  try {
    snap = await getDocs(query(
      colRef,
      where('storeId', '==', storeId),
      where('searchWords', 'array-contains', token),
      limit(SEARCH_FETCH_CAP),
    ))
  } catch (e) {
    // Índice array-contains ainda não pronto → degrada p/ prefixo (nunca zera).
    console.warn('[searchProductsCursor] índice array-contains indisponível, degradando p/ prefixo:', e?.message)
    return await searchProductsCursorPrefix(storeId, cleanTerm, pageSize, page)
  }

  let total = null
  try {
    const countSnap = await getCountFromServer(
      query(colRef, where('storeId', '==', storeId), where('searchWords', 'array-contains', token))
    )
    total = countSnap.data().count
  } catch {
    total = null
  }

  // Fasia a página pedida do resultado (ordenado pelo servidor p/ consistência).
  const all = snap.docs.map(d => ({ id: d.id, ...d.data() }))
  const start = Math.max(0, (page - 1) * pageSize)
  const products = all.slice(start, start + pageSize)
  const reachable = Math.min(all.length, total ?? all.length)
  const hasMore = start + pageSize < reachable

  return {
    products,
    lastDoc: null,
    total: total ?? all.length,
    hasMore,
  }
}

// Fallback p/ quando o índice de palavras não existe ainda: o antigo "começa com"
// em um campo só (nome por texto, barra por numérico). Só página 1 de verdade;
// é o modo degradado então a navegação além da pág 1 fica limitada.
// Fallback p/ quando o índice de palavras não existe ainda: o antigo "começa com"
// em um campo só (nome por texto, barra por numérico). Busca um teto e fatiamos a
// página localmente (é modo degradado, limitado ao teto de leitura).
async function searchProductsCursorPrefix(storeId, term = '', pageSize = 50, page = 1) {
  const cleanTerm = String(term || '').trim()
  if (!cleanTerm) return { products: [], lastDoc: null, total: 0, hasMore: false }
  const isNumeric = /^\d+$/.test(cleanTerm)
  const orderField = isNumeric ? 'barcode' : 'nameLower'
  const termVal = isNumeric ? cleanTerm : cleanTerm.toLowerCase()
  const highBound = termVal + '￿' // sentinel: cobre qualquer prefixo do termo

  const SEARCH_FETCH_CAP = 500
  let snap
  try {
    snap = await getDocs(query(
      colRef,
      where('storeId', '==', storeId),
      orderBy(orderField, 'asc'),
      where(orderField, '>=', termVal),
      where(orderField, '<=', highBound),
      limit(SEARCH_FETCH_CAP),
    ))
  } catch (e) {
    console.warn('[searchProductsCursorPrefix] erro (índice?):', e?.message)
    return { products: [], lastDoc: null, total: 0, hasMore: false }
  }
  const docs = snap.docs
  let total = null
  try {
    const countSnap = await getCountFromServer(
      query(colRef, where('storeId', '==', storeId), where(orderField, '>=', termVal), where(orderField, '<=', highBound))
    )
    total = countSnap.data().count
  } catch {
    total = null
  }
  const all = docs.map(d => ({ id: d.id, ...d.data() }))
  const start = Math.max(0, (page - 1) * pageSize)
  const products = all.slice(start, start + pageSize)
  const reachable = Math.min(all.length, total ?? all.length)
  const hasMore = start + pageSize < reachable
  return {
    products,
    lastDoc: null,
    total: total ?? all.length,
    hasMore,
  }
}

// Busca rápida de produtos para PDV, Modal de Nova Venda, Ordens de Serviço, etc.
// Executa queries indexadas no Firestore com limite pequeno (ex: 30) em milissegundos
// SEM carregar milhares de produtos na memória!
export async function searchProductsQuick({ storeId, term = '', maxResults = 30 }) {
  if (!storeId) return []
  const cleanTerm = String(term || '').trim()
  const lower = cleanTerm.toLowerCase()
  const isNumeric = /^\d+$/.test(cleanTerm)

  // Se busca vazia, retorna os primeiros N produtos da loja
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
      // Fallback para ordenação padrão se índice composto não responder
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

  // 1. Se for numérico, prioriza código de barras (barcode)
  if (isNumeric && cleanTerm.length >= 1) {
    // 1.1 Match exato de código de barras
    try {
      const qExactBarcode = query(
        colRef,
        where('storeId', '==', storeId),
        where('barcode', '==', cleanTerm),
        limit(5)
      )
      const snapExact = await getDocs(qExactBarcode)
      snapExact.docs.forEach(d => resultsMap.set(d.id, { id: d.id, ...d.data() }))
    } catch {}

    // 1.2 Prefix range no barcode
    if (resultsMap.size < maxResults) {
      try {
        const qBarcodeRange = query(
          colRef,
          where('storeId', '==', storeId),
          orderBy('barcode'),
          startAt(cleanTerm),
          endAt(cleanTerm + ''),
          limit(maxResults - resultsMap.size)
        )
        const snapRange = await getDocs(qBarcodeRange)
        snapRange.docs.forEach(d => resultsMap.set(d.id, { id: d.id, ...d.data() }))
      } catch {}
    }
  }

  // 2. Busca por nameLower com prefix range
  if (lower.length >= 1 && resultsMap.size < maxResults) {
    try {
      const qName = query(
        colRef,
        where('storeId', '==', storeId),
        orderBy('nameLower'),
        startAt(lower),
        endAt(lower + ''),
        limit(maxResults - resultsMap.size)
      )
      const snapName = await getDocs(qName)
      snapName.docs.forEach(d => resultsMap.set(d.id, { id: d.id, ...d.data() }))
    } catch (e) {
      console.warn('[searchProductsQuick] Erro busca nameLower:', e)
    }
  }

  // 3. Busca por referência (reference)
  if (cleanTerm.length >= 1 && resultsMap.size < maxResults) {
    try {
      const qRef = query(
        colRef,
        where('storeId', '==', storeId),
        where('reference', '==', cleanTerm),
        limit(5)
      )
      const snapRef = await getDocs(qRef)
      snapRef.docs.forEach(d => resultsMap.set(d.id, { id: d.id, ...d.data() }))
    } catch {}
  }

  return Array.from(resultsMap.values()).slice(0, maxResults)
}

export async function searchProductsByPage(storeId, searchTerm, page, pageSize) {
  const term = searchTerm.trim()
  if (!term) return { products: [], total: 0 }
  
  const lower = term.toLowerCase()
  const isNumeric = /^\d+$/.test(term)
  
  try {
    let total = 0
    let qCount
    
    if (isNumeric) {
      qCount = query(
        colRef,
        where('storeId', '==', storeId),
        where('barcode', '>=', term),
        where('barcode', '<=', term + '\uf8ff')
      )
    } else {
      // Tenta busca pelo nameLower
      // IMPORTANTE: Isso exige índice composto (storeId, nameLower). 
      // Se falhar (catch), tentaremos um fallback mais simples.
      qCount = query(
        colRef,
        where('storeId', '==', storeId),
        orderBy('nameLower'),
        startAt(lower),
        endAt(lower + '\uf8ff')
      )
    }

    const snapCount = await getCountFromServer(qCount)
    total = snapCount.data().count
    
    const targetIndex = (page - 1) * pageSize
    let qData = query(qCount, limit(targetIndex + pageSize))
    
    const snap = await getDocs(qData)
    const allDocs = snap.docs
    const pageDocs = allDocs.slice(targetIndex, targetIndex + pageSize)
    const products = pageDocs.map(d => ({ id: d.id, ...d.data() }))
    
    return { products, total }
  } catch (err) {
    console.error('Erro na busca servidor (provável falta de índice):', err)
    // Fallback: Retorna vazio para forçar o uso do Smart Cache no frontend
    // sem travar a interface com erro de índice do Firestore.
    return { products: [], total: 0 }
  }
}

// Helper para garantir nameLower em novos produtos/atualizações
function normalizeProductData(product) {
  return {
    ...product,
    nameLower: (product.name || '').toLowerCase()
  }
}

// Busca por PALAVRA: guarda as palavras e prefixos dos campos pesquisáveis do produto
// em um array (searchWords). O índice de array-contains do Firestore permite
// casar a palavra inteira ou pedaços do código/referência em QUALQUER posição,
// sem baixar a loja.
function buildSearchWords(product) {
  const MAX_WORDS = 80
  const MAX_WORD = 40
  const raw = [product.name, product.reference, product.barcode, product.ncm, product.cest]
  const words = new Set()

  raw.forEach(v => {
    if (v == null || v === '') return
    const str = String(v).toLowerCase()

    // Palavras normais (separadas por espaço/pontuação)
    str.split(/[^a-z0-9à-öø-ÿ]+/i).forEach(w => {
      w = w.trim()
      if (w.length === 0) return
      words.add(w.slice(0, MAX_WORD))

      // Se for código/número/referência, adiciona prefixos progressivos (ex: "15151a" -> "1", "15", "151", ...)
      // para permitir busca parcial por pedaço do código.
      if (/^[a-z0-9]+$/i.test(w) && w.length <= 15) {
        for (let i = 1; i <= w.length; i++) {
          words.add(w.slice(0, i))
        }
      }
    })
  })

  return [...words].slice(0, MAX_WORDS)
}

export async function addProduct(product, storeId){
  if (!storeId) throw new Error('storeId é obrigatório ao criar produto')
  const baseData = {
    // Identificação da loja
    storeId,

    // Básico
    name: product.name ?? 'Novo Produto',
    nameLower: (product.name ?? 'Novo Produto').toLowerCase(),
    searchWords: buildSearchWords(product),
    active: product.active === false ? false : true,

    // Classificação
    categoryId: product.categoryId ?? null,
    supplier: product.supplier ?? '',

    // Preço e estoque
    cost: product.cost ?? 0,
    salePrice: product.salePrice ?? 0,
    promoPrice: product.promoPrice ?? null,
    priceMin: product.priceMin ?? product.promoPrice ?? product.salePrice ?? 0,
    priceMax: product.priceMax ?? product.salePrice ?? 0,
    barcode: product.barcode ?? '',
    reference: product.reference ?? '',
    validityDate: product.validityDate ?? null, // yyyy-mm-dd

    controlStock: product.controlStock ?? true,
    stockInitial: product.stockInitial ?? 0,
    stockMin: product.stockMin ?? 0,
    stock: product.stock ?? product.stockInitial ?? 0,

    showInCatalog: product.showInCatalog ?? false,
    featured: product.featured ?? false,

    // Variações
    variations: product.variations ?? 0, // manter compatível com listagem
    variationsData: product.variationsData ?? [],

    // Dados adicionais
    description: product.description ?? '',
    commissionPercent: product.commissionPercent ?? 0,
    unit: product.unit ?? 'Unidade',
    allowFraction: product.allowFraction ?? false,
    notes: product.notes ?? '',
    mlQuery: product.mlQuery ?? '',

    // Dados fiscais
    origin: product.origin ?? '',
    ncm: product.ncm ?? '',
    cest: product.cest ?? '',

    // Smartphone
    isSmartphone: !!product.isSmartphone,
    phoneBrand: product.phoneBrand ?? '',
    phoneColor: product.phoneColor ?? '',
    imei1: product.imei1 ?? '',
    imei2: product.imei2 ?? '',
    serialNumber: product.serialNumber ?? '',
    condition: product.condition ?? '',
    warrantyMonths: product.warrantyMonths ?? null,

    // Sincronização
    rootId: product.rootId ?? crypto.randomUUID(),

    // Mídia (desabilitado por enquanto)
    imageUrl: product.imageUrl ?? null,

    createdBy: product.createdBy ?? '',
    lastEditedBy: product.lastEditedBy ?? '',

    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }
  const res = await addDoc(colRef, baseData)
  return { id: res.id, ...baseData, createdAt: new Date(), updatedAt: new Date() }
}

export async function updateProduct(id, partial){
  const ref = doc(db, 'products', id)
  const data = { ...partial, updatedAt: serverTimestamp() }
  if (partial.name) {
    data.nameLower = partial.name.toLowerCase()
  }
  // Reindexa a busca por palavra quando muda qualquer campo pesquisável.
  const SEARCHABLE = ['name', 'reference', 'barcode', 'ncm', 'cest']
  if (SEARCHABLE.some(k => k in partial)) {
    // Puxa o doc atual p/ mesclar os campos que o parcial não trouxe.
    const cur = (await getDoc(ref)).data() || {}
    data.searchWords = buildSearchWords({ ...cur, ...partial })
  }
  // CORREÇÃO: active SEMPRE gravado como boolean (nunca undefined/null)
  if ('active' in data) {
    data.active = data.active === false ? false : true
  }
  await updateDoc(ref, data)
  const out = { ...data, updatedAt: new Date() }
  if ('active' in out) out.active = out.active === false ? false : true
  return out
}

export async function removeProduct(id){
  const ref = doc(db, 'products', id)
  await deleteDoc(ref)
}

function buildUnifiedVariationsForTarget(targetProduct, sourceProduct, partial = {}) {
  const targetVariations = Array.isArray(targetProduct?.variationsData) ? targetProduct.variationsData : []
  const sourceVariations = Array.isArray(sourceProduct?.variationsData) ? sourceProduct.variationsData : []
  const baseVariations = targetVariations.length > 0 ? targetVariations : sourceVariations

  if (baseVariations.length === 0) {
    return partial.variationsData
  }

  const fallbackStock = partial.stock !== undefined
    ? Number(partial.stock ?? 0)
    : Number(sourceProduct?.stock ?? targetProduct?.stock ?? 0)

  const fallbackStockInitial = partial.stockInitial !== undefined
    ? Number(partial.stockInitial ?? 0)
    : undefined

  const fallbackStockMin = partial.stockMin !== undefined
    ? Number(partial.stockMin ?? 0)
    : undefined

  return baseVariations.map((variation, index) => {
    const sourceVariation = sourceVariations[index] || sourceVariations.find(v => v?.name === variation?.name) || {}
    const nextVariation = { ...variation }

    nextVariation.stock = Number(sourceVariation?.stock ?? fallbackStock ?? 0)

    if (fallbackStockInitial !== undefined || sourceVariation?.stockInitial !== undefined) {
      nextVariation.stockInitial = Number(sourceVariation?.stockInitial ?? fallbackStockInitial ?? 0)
    }

    if (fallbackStockMin !== undefined || sourceVariation?.stockMin !== undefined) {
      nextVariation.stockMin = Number(sourceVariation?.stockMin ?? fallbackStockMin ?? 0)
    }

    return nextVariation
  })
}

export function findEquivalentProductInList(sourceProduct, candidateProducts = [], excludedProductId = null) {
  const candidates = Array.isArray(candidateProducts) ? candidateProducts : []
  const activeRootId = String(sourceProduct?.rootId || '').trim()
  if (activeRootId) {
    const matchByRoot = candidates.find(product => product?.id !== excludedProductId && String(product?.rootId || '').trim() === activeRootId)
    if (matchByRoot) return matchByRoot
  }

  const reference = String(sourceProduct?.reference || '').trim()
  if (reference) {
    const matchByReference = candidates.find(product => product?.id !== excludedProductId && String(product?.reference || '').trim() === reference)
    if (matchByReference) return matchByReference
  }

  const name = String(sourceProduct?.name || '').trim()
  if (name) {
    const matchByName = candidates.find(product => product?.id !== excludedProductId && String(product?.name || '').trim() === name)
    if (matchByName) return matchByName
  }

  return null
}

async function findMatchingProductInStore(storeId, { rootId, reference, name }, excludedProductId = null) {
  if (!storeId) return null

  if (rootId) {
    const qRoot = query(colRef, where('storeId', '==', storeId), where('rootId', '==', rootId))
    const snapRoot = await getDocs(qRoot)
    const match = snapRoot.docs.find(d => d.id !== excludedProductId)
    if (match) return { id: match.id, ...match.data() }
  }

  const trimmedReference = String(reference || '').trim()
  if (trimmedReference) {
    const qRef = query(colRef, where('storeId', '==', storeId), where('reference', '==', trimmedReference))
    const snapRef = await getDocs(qRef)
    const match = snapRef.docs.find(d => d.id !== excludedProductId)
    if (match) return { id: match.id, ...match.data() }
  }

  const trimmedName = String(name || '').trim()
  if (trimmedName) {
    const qName = query(colRef, where('storeId', '==', storeId), where('name', '==', trimmedName))
    const snapName = await getDocs(qName)
    const match = snapName.docs.find(d => d.id !== excludedProductId)
    if (match) return { id: match.id, ...match.data() }
  }

  return null
}

export async function syncUnifiedStockAcrossStores(sourceProduct, storeId, partial = {}) {
  if (!sourceProduct?.id || !storeId) return { synced: false, updatedStores: 0 }

  const currentStore = await getStoreById(storeId)
  if (!currentStore?.ownerId || !currentStore?.syncStockTogether) {
    return { synced: false, updatedStores: 0 }
  }

  let activeRootId = sourceProduct.rootId
  if (!activeRootId) {
    activeRootId = crypto.randomUUID()
    await updateProduct(sourceProduct.id, { rootId: activeRootId })
  }

  const allStores = await listStoresByOwner(currentStore.ownerId)
  const otherStores = allStores.filter(store => store.id !== storeId)
  if (otherStores.length === 0) {
    return { synced: false, updatedStores: 0 }
  }

  const sourceWithRootId = { ...sourceProduct, ...partial, rootId: activeRootId }
  let updatedStores = 0

  for (const store of otherStores) {
    const targetProduct = await findMatchingProductInStore(store.id, {
      rootId: activeRootId,
      reference: sourceProduct.reference,
      name: sourceProduct.name
    }, sourceProduct.id)

    if (!targetProduct) continue

    const targetRef = doc(db, 'products', targetProduct.id)

    try {
      // Transação: relê o doc fresco e grava atomicamente, evitando sobrescrever
      // estoque alterado concorrentemente em outra loja (race condition).
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(targetRef)
        if (!snap.exists()) return
        const freshTarget = { id: snap.id, ...snap.data() }

        const syncPayload = { rootId: activeRootId, updatedAt: serverTimestamp() }

        if (partial.stock !== undefined) {
          syncPayload.stock = Number(partial.stock ?? 0)
        }
        if (partial.stockInitial !== undefined) {
          syncPayload.stockInitial = Number(partial.stockInitial ?? 0)
        }
        if (partial.stockMin !== undefined) {
          syncPayload.stockMin = Number(partial.stockMin ?? 0)
        }

        if (partial.variationsData !== undefined || Array.isArray(freshTarget?.variationsData)) {
          syncPayload.variationsData = buildUnifiedVariationsForTarget(freshTarget, sourceWithRootId, partial)
        }

        tx.update(targetRef, syncPayload)
      })
      updatedStores += 1
    } catch (e) {
      console.warn('syncUnifiedStockAcrossStores: falha ao atualizar loja', store.id, e)
    }
  }

  return { synced: updatedStores > 0, updatedStores }
}

export async function getAvailableProductReference(storeId, desiredReference, excludedProductId = null) {
  const baseReference = String(desiredReference || '').trim()
  if (!storeId || !baseReference) return baseReference

  const allProducts = await getAllProducts(storeId)
  const existingReferences = new Set(
    allProducts
      .filter(product => product.id !== excludedProductId)
      .map(product => String(product.reference || '').trim())
      .filter(Boolean)
  )

  if (!existingReferences.has(baseReference)) {
    return baseReference
  }

  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'

  for (let round = 0; round < 100; round += 1) {
    for (const letter of alphabet) {
      const prefix = round === 0 ? letter : `${letter}${round}`
      const candidate = `${prefix}${baseReference}`
      if (!existingReferences.has(candidate)) {
        return candidate
      }
    }
  }

  return `${Date.now()}${baseReference}`
}

// Calcula a maior referência já usada (usada apenas para inicializar o contador e como fallback)
async function computeMaxProductReference(storeId) {
  const q = query(colRef, where('storeId', '==', storeId))
  const snapshot = await getDocs(q)
  let maxRef = 0
  snapshot.docs.forEach(doc => {
    const data = doc.data()
    if (data.reference) {
      const num = parseInt(data.reference, 10)
      if (!isNaN(num) && num > maxRef) maxRef = num
    }
  })
  return maxRef
}

// Gera a próxima referência sequencial usando contador atômico em
// stores/{storeId}/counters/product_reference, evitando full scan e referências duplicadas.
export async function getNextProductReference(storeId) {
  if (!storeId) return '1'
  const counterRef = doc(db, 'stores', storeId, 'counters', 'product_reference')
  try {
    const counterSnap = await getDoc(counterRef)
    if (!counterSnap.exists()) {
      // Inicializa a partir da maior referência existente (executa uma única vez)
      const max = await computeMaxProductReference(storeId)
      await setDoc(counterRef, { current: max }, { merge: true })
    }
    await setDoc(counterRef, { current: increment(1) }, { merge: true })
    const after = await getDoc(counterRef)
    const next = after.exists() ? Number(after.data().current || 1) : 1
    return next.toString()
  } catch (error) {
    console.error("Error getting next reference:", error)
    try {
      const max = await computeMaxProductReference(storeId)
      return (max + 1).toString()
    } catch {
      return '1'
    }
  }
}

// ======================================================================
// 💠 FUNÇÃO CENTRAL DE AJUSTE DE ESTOQUE (SEM RACE CONDITION!)
// ======================================================================
//
// Problema anterior: NewSaleModal, ServiceOrdersPage e SaleDetailModal
// faziam:
//   const cur = Number(realProduct.stock || 0)   ← VALOR DE CACHE LOCAL
//   await updateProduct(pId, { stock: cur - qty }) ← SEM TRANSACTION
// Resultado: 2 usuários ao mesmo tempo vendendo produto com stock=10
//            → AMBOS gravam stock=5 → FICA 5, deveria ser 0.
//            Perda de estoque / overselling.
//
// Solução (abaixo): usa runTransaction nativo do Firestore (atomicidade,
// lock otimista). DENTRO da transaction, o stock é LIDO DIRETAMENTE
// do servidor em tempo REAL (não de cache local). Se 2 transactions
// tentarem escrever ao mesmo tempo, Firestore re-executa automaticamente
// a transação perdedora com o valor novo do servidor — garantindo
// resultado CORRETO (sem corrida, sem overselling, sem perda de estoque).
//
// Parâmetros:
//   productId         : string (obrigatório)
//   delta             : number — +N = adicionar estoque (estorno/cancelamento/entrada)
//                                 -N = remover estoque (venda/OS/baixa)
//   opts.variationName: string opcional — nome da variação (se for produto com variações)
//   opts.allowNegative: bool — default false (não permite estoque negativo).
//
// Retorna: Promise<{
//   productId, ok: true,
//   finalStock: number,            — estoque final do produto principal
//   finalVariationsData?: any[],   — se houver variações, array final atualizado
//   patch: { stock, variationsData? }
// }>
export async function adjustProductStockTransactionally(productId, delta, opts = {}) {
  if (!productId) throw new Error('productId é obrigatório (adjustProductStockTransactionally)')
  const d = Number(delta || 0)
  if (d === 0) {
    return { productId, ok: true, finalStock: 0, delta: 0, patch: {} }
  }
  const variationName = opts?.variationName || null
  const allowNegative = !!opts?.allowNegative

  const ref = doc(db, 'products', productId)

  const result = await runTransaction(db, async (txn) => {
    const snap = await txn.get(ref)
    if (!snap.exists()) {
      throw new Error(`Produto ${productId} não encontrado no Firestore`)
    }
    const data = snap.data() || {}
    const hasVars = Array.isArray(data.variationsData) && data.variationsData.length > 0

    // ------------------------------------------------------------
    // 1) Lê estoque REAL do servidor (não de cache!)
    // ------------------------------------------------------------
    let currentStock = Number(data.stock ?? (Number(data.stockInitial ?? 0)))
    let variationsData = hasVars ? data.variationsData.map(v => ({ ...v })) : null

    // ------------------------------------------------------------
    // 2) Aplica delta
    // ------------------------------------------------------------
    let newStock = currentStock + d
    let newVars = variationsData
    let finalStock = newStock

    if (hasVars) {
      if (variationName) {
        // Produto com variações + operação específica de uma variação
        const idx = newVars.findIndex(v => String(v?.name) === String(variationName))
        if (idx < 0) {
          // Variação não existe → joga no estoque geral e grava warning
          console.warn(`[adjustStock] variação "${variationName}" não encontrada no produto ${productId}. Ajustando estoque geral.`)
        } else {
          // Variação existe: ajusta estoque DELA e também do produto principal.
          const v = newVars[idx]
          // Variação tem PRÓPRIO controle de estoque? (usa stock/v.stock se tiver)
          const vCurrent = Number(v.stock ?? (Number(v.stockInitial ?? Number(currentStock))))
          let vNext = vCurrent + d
          if (!allowNegative && vNext < 0) vNext = 0
          newVars = newVars.map((vv, i) => i === idx ? { ...vv, stock: vNext } : vv)
        }
      } else {
        // Produto com variações, mas sem nome de variação (ajuste geral):
        // Atualiza TODAS as variações para o mesmo valor final newStock (comportamento
        // antigo do sistema, para manter compatibilidade).
        if (!allowNegative && newStock < 0) newStock = 0
        finalStock = newStock
        newVars = newVars.map(vv => ({ ...vv, stock: finalStock }))
      }
    }

    if (!allowNegative && newStock < 0) newStock = 0
    finalStock = newStock

    // ------------------------------------------------------------
    // 3) Escreve atomicamente no Firestore (transaction.update)
    // ------------------------------------------------------------
    const patch = {
      stock: finalStock,
      updatedAt: serverTimestamp(),
    }
    if (newVars) patch.variationsData = newVars
    if ('active' in data) patch.active = data.active === false ? false : true

    txn.update(ref, patch)

    return {
      ok: true,
      productId,
      delta: d,
      finalStock,
      finalVariationsData: newVars,
      patch,
    }
  })

  return result
}

// ====================================================================
// editProductManualStockDeltaTransactionally
// ====================================================================
// Usado SOMENTE quando o usuário EDITA um produto EXISTENTE na tela
// de cadastro (NewProductModal modo edição).
//
// A diferença entre ela e adjustProductStockTransactionally é que aqui
// nós aplicamos DELTAS baseados no que o USUÁRIO VIU QUANDO ABRIU O
// MODAL, gravados em refs. Se 2 pessoas abrem o mesmo produto com
// estoque 0, e uma digita 3 (delta +3) e outra digita 5 (delta +5),
// no servidor fica 0 + 3 + 5 = 8. Nunca mais "último que salvar vence".
//
// Entrada:
//   productId  : string
//   deltas     : {
//     stock          : number (delta = novo digitado - original que apareceu)
//     stockInitial   : number delta
//     stockMin       : number delta
//     variations     : Array<{ idx?: number, name?: string, stock, stockInitial, stockMin }>
//                      (idx preferencial, usa name como fallback de match)
//   }
//   opts       : { allowNegative?: boolean = false }
//
// Retorna: Promise<{ ok, finalStock, finalStockInitial, finalStockMin,
//                    finalVariationsData, patch }>
// ====================================================================
export async function editProductManualStockDeltaTransactionally(productId, deltas = {}, opts = {}) {
  if (!productId) throw new Error('productId obrigatório (editProductManualStockDeltaTransactionally)')
  const allowNegative = !!opts?.allowNegative

  const dStock         = Number(deltas?.stock ?? 0)
  const dStockInitial  = Number(deltas?.stockInitial ?? 0)
  const dStockMin      = Number(deltas?.stockMin ?? 0)
  const varDeltas      = Array.isArray(deltas?.variations) ? deltas.variations : []

  // Se não tem absolutamente nenhum delta para aplicar, sair rápido
  if (
    dStock === 0 && dStockInitial === 0 && dStockMin === 0 &&
    varDeltas.every(v => (Number(v?.stock||0) === 0 && Number(v?.stockInitial||0) === 0 && Number(v?.stockMin||0) === 0))
  ) {
    return { ok: true, skipped: true, patch: {} }
  }

  const ref = doc(db, 'products', productId)

  const result = await runTransaction(db, async (txn) => {
    const snap = await txn.get(ref)
    if (!snap.exists()) throw new Error(`Produto ${productId} não existe no servidor`)
    const data = snap.data() || {}

    // ----------------------------------------------------------------
    // 1) Lê valores REAIS do servidor (não de cache!)
    // ----------------------------------------------------------------
    const hasVars = Array.isArray(data.variationsData) && data.variationsData.length > 0
    let curStock        = Number(data.stock ?? 0)
    let curStockInitial = Number(data.stockInitial ?? 0)
    let curStockMin     = Number(data.stockMin ?? 0)
    let variationsData  = hasVars ? data.variationsData.map(v => ({ ...v })) : []

    // ----------------------------------------------------------------
    // 2) Aplica deltas no estoque principal
    // ----------------------------------------------------------------
    let newStock        = curStock + dStock
    let newStockInitial = curStockInitial + dStockInitial
    let newStockMin     = curStockMin + dStockMin
    if (!allowNegative) {
      newStock        = Math.max(0, newStock)
      newStockInitial = Math.max(0, newStockInitial)
      newStockMin     = Math.max(0, newStockMin)
    }

    // ----------------------------------------------------------------
    // 3) Aplica deltas nas variações (se existirem)
    //    🚨 CORREÇÃO CRÍTICA: Se hasVars = true, SEMPRE inicializamos newVars
    //    com os dados atuais das variações (mesmo que varDeltas = [] vazio).
    //    Assim, no passo 4, podemos propagar o estoque unificado para todas,
    //    evitando valores órfãos (ex: produto principal 111 e vars ainda 155).
    // ----------------------------------------------------------------
    let newVars = hasVars ? variationsData.map(v => ({ ...v })) : null // ← ANTES: let newVars = null; agora inicializa com cópia se houver vars
    if (hasVars && varDeltas.length > 0) {
      varDeltas.forEach(vd => {
        // Prioridade de match: idx exato > nome exato
        let matchIdx = -1
        if (typeof vd.idx === 'number' && vd.idx >= 0 && vd.idx < newVars.length) {
          matchIdx = vd.idx
        } else if (vd.name) {
          matchIdx = newVars.findIndex(vv => vv.name === vd.name)
        }
        if (matchIdx < 0) return
        const target = newVars[matchIdx]
        const nVs = Number(target.stock ?? 0) + Number(vd.stock ?? 0)
        const nVi = Number(target.stockInitial ?? 0) + Number(vd.stockInitial ?? 0)
        const nVm = Number(target.stockMin ?? 0) + Number(vd.stockMin ?? 0)
        target.stock = allowNegative ? nVs : Math.max(0, nVs)
        target.stockInitial = allowNegative ? nVi : Math.max(0, nVi)
        target.stockMin = allowNegative ? nVm : Math.max(0, nVm)
      })
    }

    // ----------------------------------------------------------------
    // 4) Estratégia: ESTOQUE UNIFICADO (nunca separado). Após deltas,
    //    propagar stock principal para TODAS as variações, e vice-
    //    versa (maior valor = referência).
    //    🚨 CORREÇÃO: Agora sempre entra aqui se hasVars, pois newVars
    //    é inicializado no passo 3 mesmo sem varDeltas individuais.
    // ----------------------------------------------------------------
    if (hasVars && newVars) {
      const varMaxStock = Math.max(...newVars.map(v => Number(v?.stock ?? 0)), newStock)
      const varMaxInit  = Math.max(...newVars.map(v => Number(v?.stockInitial ?? 0)), newStockInitial)
      const varMaxMin   = Math.max(...newVars.map(v => Number(v?.stockMin ?? 0)), newStockMin)
      newStock        = varMaxStock
      newStockInitial = varMaxInit
      newStockMin     = varMaxMin
      newVars = newVars.map(vv => ({
        ...vv,
        stock: newStock,
        stockInitial: newStockInitial,
        stockMin: newStockMin,
      }))
    }

    // ----------------------------------------------------------------
    // 5) Monta patch final + grava atomicamente na transaction
    // ----------------------------------------------------------------
    const patch = {
      stock: newStock,
      stockInitial: newStockInitial,
      stockMin: newStockMin,
      updatedAt: serverTimestamp(),
    }
    if (newVars) patch.variationsData = newVars
    if ('active' in data) patch.active = data.active === false ? false : true

    txn.update(ref, patch)

    return {
      ok: true,
      productId,
      finalStock: newStock,
      finalStockInitial: newStockInitial,
      finalStockMin: newStockMin,
      finalVariationsData: newVars,
      patch,
    }
  })

  return result
}
