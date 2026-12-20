import { collection, onSnapshot, query, where, orderBy, addDoc, serverTimestamp, getCountFromServer, doc, getDocs, writeBatch, getDoc, updateDoc, deleteDoc, setDoc } from 'firebase/firestore'
import { db } from '../lib/firebase'
import { getPaymentSettings } from './paymentSettings'

const colRef = collection(db, 'invoices')
const subRef = collection(db, 'subscriptions')

// dueDate pode ser Timestamp do Firestore, Date, número ou string.
// String 'YYYY-MM-DD' é dia LOCAL (new Date('2026-12-20') seria meia-noite
// UTC e voltaria um dia no fuso do Brasil). Timestamp não pode ir direto
// para new Date() — vira Invalid Date e quebra a ordenação.
export function parseInvoiceDate(value) {
  if (!value) return null
  try {
    if (typeof value?.toDate === 'function') {
      const d = value.toDate()
      return Number.isNaN(d.getTime()) ? null : d
    }
    if (typeof value?.seconds === 'number') {
      const ms = value.seconds * 1000 + Math.floor((value.nanoseconds || 0) / 1e6)
      const d = new Date(ms)
      return Number.isNaN(d.getTime()) ? null : d
    }
    if (value instanceof Date) {
      return Number.isNaN(value.getTime()) ? null : value
    }
    if (typeof value === 'string') {
      const m = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/)
      if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
    }
    const d = new Date(value)
    return Number.isNaN(d.getTime()) ? null : d
  } catch {
    return null
  }
}

function sortByDueDate(items) {
  // Sem vencimento válido vai para o fim, não para o começo.
  return items.sort((a, b) => {
    const da = parseInvoiceDate(a.dueDate)?.getTime() ?? Infinity
    const dbt = parseInvoiceDate(b.dueDate)?.getTime() ?? Infinity
    return da - dbt
  })
}

export function listenInvoices(ownerId, cb, onError) {
  if (!ownerId) return () => {}
  const q = query(colRef, where('ownerId', '==', ownerId))
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map(d => ({ id: d.id, ...d.data() }))
      cb(sortByDueDate(items))
    },
    (err) => {
      console.error('listenInvoices error', err)
      if (onError) onError(err)
    }
  )
}

// Todas as faturas de todos os clientes (painel de faturamento do /admin).
// Fatura é do DONO (ownerId), não da loja.
export function listenAllInvoices(cb, onError) {
  return onSnapshot(
    colRef,
    (snap) => {
      const items = snap.docs.map(d => ({ id: d.id, ...d.data() }))
      cb(sortByDueDate(items))
    },
    (err) => {
      console.error('listenAllInvoices error', err)
      if (onError) onError(err)
    }
  )
}

export async function getInvoicesByOwner(ownerId) {
  if (!ownerId) return []
  const q = query(colRef, where('ownerId', '==', ownerId))
  const snap = await getDocs(q)
  return snap.docs.map(d => ({ id: d.id, ...d.data() }))
}

async function nextSequentialNumber(ownerId){
  const q = query(colRef, where('ownerId','==',ownerId))
  const c = await getCountFromServer(q)
  return (c.data().count || 0) + 1
}

function dueKeyFromDate(d) {
  try {
    const dt = d?.toDate ? d.toDate() : new Date(d)
    if (Number.isNaN(dt.getTime())) return ''
    const x = new Date(dt)
    x.setHours(0, 0, 0, 0)
    return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`
  } catch {
    return ''
  }
}

export async function addInvoice({ ownerId, amount, dueDate, paymentMethod, clientRef, description }) {
  if (!ownerId) throw new Error('ownerId é obrigatório')
  const dueKey = dueKeyFromDate(dueDate)
  const deterministicId = dueKey ? `${ownerId}_${dueKey}` : ''
  if (deterministicId) {
    const ref = doc(colRef, deterministicId)
    const snap = await getDoc(ref)
    if (snap.exists()) return ref.id
    const seq = await nextSequentialNumber(ownerId)
    const payload = {
      ownerId,
      amount: Number(amount || 0),
      status: 'pending',
      dueDate,
      dueKey,
      paymentMethod: paymentMethod || '',
      clientRef: clientRef || ownerId,
      description: description || '',
      number: seq,
      orderNsu: String(seq),
      paymentStatus: 'pending',
      paymentUrl: '',
      issuedAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      history: [
        { type: 'created', at: new Date().toISOString(), by: 'system' }
      ],
    }
    await setDoc(ref, payload)
    return ref.id
  }
  const seq = await nextSequentialNumber(ownerId)
  const payload = {
    ownerId,
    amount: Number(amount || 0),
    status: 'pending',
    dueDate,
    dueKey: '',
    paymentMethod: paymentMethod || '',
    clientRef: clientRef || ownerId,
    description: description || '',
    number: seq,
    orderNsu: String(seq),
    paymentStatus: 'pending',
    paymentUrl: '',
    issuedAt: serverTimestamp(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    history: [
      { type: 'created', at: new Date().toISOString(), by: 'system' }
    ],
  }
  const res = await addDoc(colRef, payload)
  return res.id
}

export async function updateInvoice(invoiceId, partial){
  if (!invoiceId) throw new Error('invoiceId é obrigatório')
  const ref = doc(colRef, invoiceId)
  await updateDoc(ref, { ...(partial || {}), updatedAt: serverTimestamp() })
}

export async function updateInvoiceStatus(invoiceId, partial){
  if (!invoiceId) throw new Error('invoiceId é obrigatório')
  const ref = doc(colRef, invoiceId)
  await updateDoc(ref, { ...(partial || {}), updatedAt: serverTimestamp() })
}

function cycleDays(billingCycle){
  if (billingCycle === 'monthly') return 30
  if (billingCycle === 'bimestral') return 60
  if (billingCycle === 'trimestral') return 90
  if (billingCycle === 'semiannual') return 180
  if (billingCycle === 'annual') return 365
  return 30
}

export async function generateInvoicesBatch({ now = new Date() } = {}){
  const subsSnap = await getDocs(subRef)
  const subs = subsSnap.docs.map(d => ({ id: d.id, ...d.data() }))
  const batch = writeBatch(db)
  const results = []

  const normalizeDate = (d) => {
    if (!d) return null
    try {
      if (typeof d?.toDate === 'function') return d.toDate()
      if (typeof d?.seconds === 'number') return new Date(d.seconds * 1000)
      return new Date(d)
    } catch {
      return null
    }
  }

  // Conta o total atual de faturas por owner uma única vez, para que
  // cada fatura gerada neste lote receba um número sequencial único e crescente.
  const seqByOwner = {}
  for (const sub of subs){
    const ownerId = sub.ownerId || sub.id
    if (!ownerId) continue
    if (!(ownerId in seqByOwner)) {
      seqByOwner[ownerId] = await nextSequentialNumber(ownerId) - 1
    }
    if (sub.isentoMensalidade || sub.isento) continue
    const cycle = sub.billingCycle || 'monthly'
    const dueRaw = sub.nextDueDate || sub.trialEnd
    const due = normalizeDate(dueRaw)
    const graceDays = sub.graceDays ?? 0
    const baseAmount = Number(sub.price || 0)
    if (!due) continue
    const today = new Date(now)
    today.setHours(0,0,0,0)
    const dueOnly = new Date(due)
    dueOnly.setHours(0,0,0,0)
    // Sempre garantir fatura do vencimento configurado (mesmo futuro)
    const key1 = dueKeyFromDate(dueOnly)
    const id1 = key1 ? `${ownerId}_${key1}` : ''
    const ref1 = id1 ? doc(colRef, id1) : doc(colRef)
    const existingSnap = id1 ? await getDoc(ref1) : null
    if (!id1 ? true : !existingSnap.exists()) {
      seqByOwner[ownerId] += 1
      const seq = seqByOwner[ownerId]
      const payload = {
        ownerId,
        amount: baseAmount,
        status: 'pending',
        dueDate: dueOnly,
        dueKey: key1 || '',
        paymentMethod: '',
        clientRef: ownerId,
        description: sub.planName || 'Assinatura',
        number: seq,
        orderNsu: String(seq),
        paymentStatus: 'pending',
        paymentUrl: '',
        issuedAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        history: [
          { type: 'created', at: new Date().toISOString(), by: 'auto' }
        ],
      }
      batch.set(ref1, payload)
      results.push({ ownerId, number: seq })
    }
    // Também garantir a próxima fatura já criada
    const next = new Date(dueOnly)
    next.setDate(next.getDate() + cycleDays(cycle))
    const key2 = dueKeyFromDate(next)
    const id2 = key2 ? `${ownerId}_${key2}` : ''
    const ref2 = id2 ? doc(colRef, id2) : doc(colRef)
    const nextSnap = id2 ? await getDoc(ref2) : null
    if (!id2 ? true : !nextSnap.exists()) {
      seqByOwner[ownerId] += 1
      const nextSeq = seqByOwner[ownerId]
      const nextPayload = {
        ownerId,
        amount: baseAmount,
        status: 'pending',
        dueDate: next,
        dueKey: key2 || '',
        paymentMethod: '',
        clientRef: ownerId,
        description: sub.planName || 'Assinatura',
        number: nextSeq,
        orderNsu: String(nextSeq),
        paymentStatus: 'pending',
        paymentUrl: '',
        issuedAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        history: [
          { type: 'created', at: new Date().toISOString(), by: 'auto' }
        ],
      }
      batch.set(ref2, nextPayload)
      results.push({ ownerId, number: nextSeq })
    }
  }
  if (results.length){
    await batch.commit()
  }
  return { generated: results.length, items: results }
}

/**
 * Garante automaticamente que as faturas da loja/proprietário existam para o ciclo de 30 dias.
 * Chamado automaticamente na inicialização da loja.
 */
export async function ensureOwnerInvoices(ownerId, sub, store = null) {
  if (!ownerId) return { generated: 0 }
  if (store?.isentoMensalidade || store?.isento || sub?.isentoMensalidade || sub?.isento) {
    return { generated: 0, isExempt: true }
  }

  const normalizeDate = (d) => {
    if (!d) return null
    try {
      if (typeof d?.toDate === 'function') return d.toDate()
      if (typeof d?.seconds === 'number') return new Date(d.seconds * 1000)
      return new Date(d)
    } catch {
      return null
    }
  }

  const cycle = sub?.billingCycle || 'monthly'
  const daysInCycle = cycleDays(cycle) // 30 dias padrão
  const baseAmount = Number(sub?.price || 0)

  // Data base de vencimento
  let due = normalizeDate(sub?.nextDueDate) || normalizeDate(sub?.trialEnd)
  if (!due) {
    const now = new Date()
    now.setHours(0, 0, 0, 0)
    due = now
  }

  const dueOnly = new Date(due)
  dueOnly.setHours(0, 0, 0, 0)

  const key1 = dueKeyFromDate(dueOnly)
  const id1 = key1 ? `${ownerId}_${key1}` : ''
  if (!id1) return { generated: 0 }

  let generated = 0
  const ref1 = doc(colRef, id1)
  const snap1 = await getDoc(ref1)

  if (!snap1.exists()) {
    const seq = await nextSequentialNumber(ownerId)
    const payload = {
      ownerId,
      amount: baseAmount,
      status: 'pending',
      dueDate: dueOnly,
      dueKey: key1,
      paymentMethod: '',
      clientRef: ownerId,
      description: sub?.planName || 'Assinatura Sistemix',
      number: seq,
      orderNsu: String(seq),
      paymentStatus: 'pending',
      paymentUrl: '',
      issuedAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      history: [
        { type: 'created', at: new Date().toISOString(), by: 'auto-system' }
      ],
    }
    await setDoc(ref1, payload)
    generated++
  }

  // Garantir a fatura do próximo ciclo de 30 dias
  const nextDate = new Date(dueOnly)
  nextDate.setDate(nextDate.getDate() + daysInCycle)
  const key2 = dueKeyFromDate(nextDate)
  const id2 = key2 ? `${ownerId}_${key2}` : ''

  if (id2) {
    const ref2 = doc(colRef, id2)
    const snap2 = await getDoc(ref2)
    if (!snap2.exists()) {
      const seq2 = await nextSequentialNumber(ownerId)
      const payload2 = {
        ownerId,
        amount: baseAmount,
        status: 'pending',
        dueDate: nextDate,
        dueKey: key2,
        paymentMethod: '',
        clientRef: ownerId,
        description: sub?.planName || 'Assinatura Sistemix',
        number: seq2,
        orderNsu: String(seq2),
        paymentStatus: 'pending',
        paymentUrl: '',
        issuedAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        history: [
          { type: 'created', at: new Date().toISOString(), by: 'auto-cycle-30d' }
        ],
      }
      await setDoc(ref2, payload2)
      generated++
    }
  }

  return { generated }
}

export async function requestInfinitePayCheckout(invoiceId) {
  if (!invoiceId) throw new Error('invoiceId é obrigatório')
  const ref = doc(colRef, invoiceId)
  const snap = await getDoc(ref)
  if (!snap.exists()) throw new Error('Fatura não encontrada')
  const invoice = { id: snap.id, ...snap.data() }

  // Configuração vinda de /admin (settings/payments), com fallback para env vars
  let cfg
  try {
    cfg = await getPaymentSettings()
  } catch {
    cfg = null
  }
  const handle =
    cfg?.infinitepayHandle ||
    import.meta.env.VITE_INFINITEPAY_HANDLE ||
    'sistemix-comercio'
  const endpoint =
    cfg?.infinitepayCheckoutUrl ||
    import.meta.env.VITE_INFINITEPAY_CHECKOUT_URL ||
    ''
  if (!endpoint || !handle) throw new Error('Configuração InfinitePay ausente')

  const baseAmount = Number(invoice.amount || 0)
  const priceCents = Math.round(baseAmount * 100)
  const orderNsu = String(invoice.orderNsu || invoice.number || invoice.id)
  const description = invoice.description || invoice.planName || 'Assinatura Sistemix'

  const body = {
    handle,
    redirect_url:
      cfg?.infinitepayRedirectUrl || 'https://sistemixcomercio.app.br/',
    webhook_url:
      cfg?.infinitepayWebhookUrl || 'https://sistemixcomercio.app.br/',
    order_nsu: orderNsu,
    items: [
      {
        quantity: 1,
        price: priceCents,
        description,
      },
    ],
  }

  const apiKey = cfg?.infinitepayApiKey || import.meta.env.VITE_INFINITEPAY_API_KEY
  const headers = { 'Content-Type': 'application/json' }
  if (apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    throw new Error('Falha ao criar pagamento InfinitePay')
  }
  const data = await res.json()
  const paymentUrl = data?.url || data?.checkout_url || data?.payment_url || ''
  const returnedNsu = data?.order_nsu || orderNsu

  await updateDoc(ref, {
    orderNsu: returnedNsu,
    paymentUrl,
    paymentStatus: 'pending',
    updatedAt: serverTimestamp(),
  })

  return { paymentUrl, orderNsu: returnedNsu }
}

export async function deleteInvoice(invoiceId) {
  if (!invoiceId) throw new Error('invoiceId é obrigatório')
  const ref = doc(colRef, invoiceId)
  await deleteDoc(ref)
  return true
}
