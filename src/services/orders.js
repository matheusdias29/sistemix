import { collection, addDoc, updateDoc, deleteDoc, doc, onSnapshot, query, orderBy, serverTimestamp, getDocs, where, getDoc, setDoc, increment, limit } from 'firebase/firestore'
import { db } from '../lib/firebase'

const colRef = collection(db, 'orders')

function normalizeClientText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
}

// Calcula o maior número já usado (usado apenas para inicializar o contador e como fallback)
async function computeMaxOrderNumber(storeId, type){
  const q = query(colRef, where('storeId','==',storeId))
  const snap = await getDocs(q)
  let max = 0
  snap.docs.forEach(d => {
    const data = d.data()
    const dType = data.type
    const isMatch = (type === 'sale')
      ? (dType === 'sale')
      : (dType === 'service_order' || !dType)
    if (isMatch) {
      const n = parseInt(String(data.number || '').replace(/^#/, ''), 10)
      if (!isNaN(n) && n > max) max = n
    }
  })
  return max
}

// Gera número sequencial de 6 dígitos no formato #000001
// Usa contador atômico em stores/{storeId}/counters/order_{type}, evitando
// full scan a cada criação e números duplicados em concorrência.
async function getNextOrderNumber(storeId, type){
  if (!storeId) return `#${String(1).padStart(6, '0')}`
  const key = type === 'sale' ? 'sales' : 'orders'
  const counterRef = doc(db, 'stores', storeId, 'counters', `order_${key}`)
  try {
    const counterSnap = await getDoc(counterRef)
    if (!counterSnap.exists()) {
      // Inicializa o contador a partir do maior número existente (executa uma única vez)
      const max = await computeMaxOrderNumber(storeId, type)
      await setDoc(counterRef, { current: max }, { merge: true })
    }
    await setDoc(counterRef, { current: increment(1) }, { merge: true })
    const after = await getDoc(counterRef)
    const next = after.exists() ? Number(after.data().current || 1) : 1
    return `#${String(next).padStart(6, '0')}`
  } catch (e) {
    console.error('getNextOrderNumber error:', e)
    try {
      const max = await computeMaxOrderNumber(storeId, type)
      return `#${String(max + 1).padStart(6, '0')}`
    } catch {
      return `#${String(1).padStart(6, '0')}`
    }
  }
}

export function listenOrders(callback, storeId, maxItems = 5000){
  if (!storeId) return () => {}

  // O Firestore rejeita limit > 10000 (invalid-argument). Sem esse teto,
  // a query inteira falha silenciosamente e a tela mostra dados zerados.
  if (maxItems && maxItems > 10000) maxItems = 10000

  const constraints = [where('storeId','==',storeId), orderBy('__name__', 'desc')]
  if (maxItems && maxItems > 0) constraints.push(limit(maxItems))
  const q = query(colRef, ...constraints)

  let cancelled = false

  const run = (attempt) => {
    if (cancelled) return
    getDocs(q).then(snap => {
      if (cancelled) return
      const items = snap.docs
        .map(d => ({ id: d.id, ...d.data() }))
        .sort((a,b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0))
      callback(items)
    }).catch(err => {
      if (cancelled) return
      if (attempt < 5 && (err?.code === 'failed-precondition' || err?.code === 'unauthenticated' || err?.message?.includes('permission'))) {
        // Token do Firebase Auth ainda não está pronto no primeiro mount;
        // tenta novamente com atraso antes de desistir e deixar o onSnapshot
        // assumir quando a sessão estiver estabelecida.
        setTimeout(() => run(attempt + 1), 600 * attempt)
      } else {
        console.warn('[listenOrders] getDocs falhou após tentativas:', err?.code || err?.message, '| detalhe:', err?.message, '| stack:', err?.stack)
      }
    })
  }
  run(1)

  const unsub = onSnapshot(q, (snap) => {
    const items = snap.docs
      .map(d => ({ id: d.id, ...d.data() }))
      .sort((a,b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0))
    callback(items)
  }, (err) => {
    console.warn('[listenOrders] listener erro:', err?.code || err?.message, '| detalhe:', err?.message)
  })

  return () => { cancelled = true; unsub() }
}

export async function addOrder(order, storeId){
  if (!storeId) throw new Error('storeId é obrigatório ao criar OS')
  const type = order.type || 'service_order'
  const number = await getNextOrderNumber(storeId, type)
  const data = {
    storeId,
    type,
    // Identificação
    client: order.client || '',
    clientId: order.clientId || null,
    attendant: order.attendant || '',
    technician: order.technician || '',
    // Datas
    dateIn: order.dateIn || null,
    expectedDate: order.expectedDate || null,
    // Equipamento
    brand: order.brand || '',
    model: order.model || '',
    serialNumber: order.serialNumber || '',
    imei1: order.imei1 || '',
    imei2: order.imei2 || '',
    equipment: order.equipment || '',
    problem: order.problem || '',
    // Observações
    receiptNotes: order.receiptNotes || '',
    internalNotes: order.internalNotes || '',
    observations: order.observations || '',
    warrantyInfo: order.warrantyInfo || '',
    // Outros
    password: order.password || '',
    checklist: Array.isArray(order.checklist) ? order.checklist : [],
    files: Array.isArray(order.files) ? order.files : [],
    // Itens
    services: Array.isArray(order.services) ? order.services : [],
    products: Array.isArray(order.products) ? order.products : [],
    // Totais
    totalServices: Number(order.totalServices || 0),
    totalProducts: Number(order.totalProducts || 0),
    feesApplied: Array.isArray(order.feesApplied) ? order.feesApplied : [],
    discount: (order.discount && typeof order.discount === 'object') ? order.discount : Number(order.discount || 0),
    total: Number(order.total || 0),
    // Pagamentos
    payments: Array.isArray(order.payments) ? order.payments : [],
    plannedPayments: Array.isArray(order.plannedPayments) ? order.plannedPayments : [],
    plannedPayment: (order.plannedPayment && typeof order.plannedPayment === 'object') ? order.plannedPayment : null,
    paymentInfo: order.paymentInfo || '',
    preEstablishedPayment: order.preEstablishedPayment || '',
    // Status
    status: order.status || 'Iniciado',
    valor: Number(order.total || 0),
    // Número sequencial
    number,
    // Timestamps
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    updatedBy: order.updatedBy || '',
  }
  const res = await addDoc(colRef, data)
  return { id: res.id, number }
}

export async function getOrderById(id){
  if (!id) return null
  const ref = doc(db, 'orders', id)
  const snap = await getDoc(ref)
  if (!snap.exists()) return null
  return { id: snap.id, ...snap.data() }
}

export async function getClientOrderHistory(storeId, client){
  if (!storeId || !client) return []

  const clientId = String(client.id || '').trim()
  const clientName = normalizeClientText(client.name)

  if (!clientId && !clientName) return []

  // Evita índice composto: filtra por storeId e casa o cliente em memória.
  // LIMITE: usa ordenação por __name__ (sempre existe) + teto para não varrer
  // a loja inteira (risco de cota). Traz os registros mais recentes.
  const q = query(colRef, where('storeId','==',storeId), orderBy('__name__','desc'), firestoreLimit(1000))
  const snap = await getDocs(q)

  return snap.docs
    .map(d => ({ id: d.id, ...d.data() }))
    .filter(order => {
      const type = order.type || 'service_order'
      if (type !== 'sale' && type !== 'service_order') return false

      const matchesClientId = clientId && String(order.clientId || '').trim() === clientId
      const matchesClientName = clientName && normalizeClientText(order.client) === clientName

      return matchesClientId || matchesClientName
    })
    .map(order => ({
      id: order.id,
      type: order.type || 'service_order',
      number: order.number || '',
      client: order.client || '',
      status: order.status || '',
      total: Number(order.total ?? order.valor ?? 0),
      attendant: order.attendant || '',
      technician: order.technician || '',
      productsCount: Array.isArray(order.products) ? order.products.length : 0,
      servicesCount: Array.isArray(order.services) ? order.services.length : 0,
      createdAt: order.createdAt || null,
      updatedAt: order.updatedAt || null,
      dateIn: order.dateIn || null,
    }))
    .sort((a, b) => {
      const getTime = (item) =>
        item.createdAt?.toMillis?.() ||
        item.updatedAt?.toMillis?.() ||
        item.dateIn?.toMillis?.() ||
        (item.createdAt ? new Date(item.createdAt).getTime() : 0) ||
        (item.updatedAt ? new Date(item.updatedAt).getTime() : 0) ||
        (item.dateIn ? new Date(item.dateIn).getTime() : 0) ||
        0

      return getTime(b) - getTime(a)
    })
}

export async function updateOrder(id, data){
  if (!id) throw new Error('id é obrigatório para atualizar ordem')
  const ref = doc(db, 'orders', id)
  const updateData = {
    ...data,
    updatedAt: serverTimestamp(),
  }
  await setDoc(ref, updateData, { merge: true })
  return { id }
}

export async function deleteOrder(id){
  if (!id) throw new Error('id é obrigatório para excluir ordem')
  await deleteDoc(doc(db, 'orders', id))
  return { id }
}

export async function getOrdersPageCursor(storeId, page, pageSize, lastDoc = null) {
  let orders = []
  let cursor = lastDoc

  if (!cursor && page > 1) {
    for (let p = 1; p < page; p++) {
      const constraints = [
        where('storeId', '==', storeId),
        orderBy('__name__', 'desc'),
        firestoreLimit(pageSize)
      ]
      if (cursor) constraints.push(startAfter(cursor))
      const q = query(colRef, ...constraints)
      const snap = await getDocs(q)
      const docs = snap.docs
      if (docs.length === 0) break
      cursor = docs[docs.length - 1]
    }
  }

  const constraints = [
    where('storeId', '==', storeId),
    orderBy('__name__', 'desc')
  ]
  if (cursor) {
    constraints.push(startAfter(cursor))
  }
  constraints.push(firestoreLimit(pageSize + 1))

  const q = query(colRef, ...constraints)
  const snap = await getDocs(q)
  const docs = snap.docs

  let hasMore = false
  let rawDocs = docs
  let nextCursor = null

  if (docs.length > pageSize) {
    hasMore = true
    rawDocs = docs.slice(0, pageSize)
    nextCursor = docs[pageSize - 1]
  } else if (docs.length > 0) {
    nextCursor = docs[docs.length - 1]
  }

  orders = rawDocs.map(d => ({ id: d.id, ...d.data() }))

  return {
    orders,
    lastDoc: nextCursor,
    hasMore
  }
}

export async function searchOrders(storeId, searchTerm) {
  const normalizedTerm = normalizeClientText(searchTerm).replace(/\s+/g, '');
  if (!normalizedTerm) return [];
  const q = query(colRef, where('storeId', '==', storeId), orderBy('__name__', 'desc'), firestoreLimit(1000));
  const snap = await getDocs(q);
  const all = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  return all.filter(o => {
    const clientNameNorm = normalizeClientText(o.client || '');
    const numberNorm = normalizeClientText(o.number || '');
    const phoneDigitsNorm = normalizeClientText(o.clientPhone || o.phone || '');
    const cpfNorm = normalizeClientText(o.clientCpf || o.cpf || '');
    const imeiNorm = normalizeClientText(o.imei1 || o.imei2 || o.serialNumber || '');

    if (clientNameNorm.includes(normalizedTerm)) return true;
    if (numberNorm.includes(normalizedTerm)) return true;
    if (phoneDigitsNorm.includes(normalizedTerm)) return true;
    if (cpfNorm.includes(normalizedTerm)) return true;
    if (imeiNorm.includes(normalizedTerm)) return true;
    return false;
  });
}

