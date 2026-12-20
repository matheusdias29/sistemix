import { collection, onSnapshot, query, where, addDoc, serverTimestamp, getCountFromServer, doc, getDocs, getDoc, updateDoc, deleteDoc, setDoc } from 'firebase/firestore'
import { db } from '../lib/firebase'
import { getPaymentSettings } from './paymentSettings'

const colRef = collection(db, 'invoices')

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

// Geração automática de fatura NÃO mora mais no front (motor único no
// backend: functions/billingEngine.js, agendado todo dia). Aqui ficam só
// leitura, exibição, cobrança e a criação MANUAL pelo admin (addInvoice).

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
