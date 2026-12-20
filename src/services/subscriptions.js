import { collection, doc, setDoc, onSnapshot, serverTimestamp, getDoc, updateDoc, deleteDoc } from 'firebase/firestore'
import { db } from '../lib/firebase'

const colRef = collection(db, 'subscriptions')

export async function deleteSubscription(ownerId) {
  if (!ownerId) return
  const ref = doc(db, 'subscriptions', ownerId)
  await deleteDoc(ref)
}

export function listenAllSubscriptions(cb, onError) {
  return onSnapshot(colRef, (snap) => {
    const items = snap.docs.map(d => ({ id: d.id, ...d.data() }))
    cb(items)
  }, (err) => {
    console.error('listenAllSubscriptions error', err)
    if (onError) onError(err)
  })
}

export function listenSubscription(ownerId, cb) {
  if (!ownerId) return () => {}
  const ref = doc(db, 'subscriptions', ownerId)
  return onSnapshot(ref, (snap) => {
    if (snap.exists()) {
      cb({ id: snap.id, ...snap.data() })
    } else {
      cb(null)
    }
  })
}

export async function getSubscription(ownerId) {
  if (!ownerId) return null
  const ref = doc(db, 'subscriptions', ownerId)
  const snap = await getDoc(ref)
  return snap.exists() ? { id: snap.id, ...snap.data() } : null
}

export async function upsertPlan(ownerId, plan) {
  if (!ownerId) throw new Error('ownerId obrigatório')
  const ref = doc(db, 'subscriptions', ownerId)
  const base = {
    ownerId,
    planId: plan.id,
    planName: plan.name,
    price: Number(plan.price || 0),
    billingCycle: plan.billingCycle || 'monthly',
    graceDays: plan.graceDays ?? 3,
    updatedAt: serverTimestamp(),
  }
  const current = await getSubscription(ownerId)
  if (!current) {
    const nextDue = new Date()
    nextDue.setDate(nextDue.getDate() + 30)
    await setDoc(ref, {
      ...base,
      nextDueDate: nextDue,
      trialStart: null,
      trialEnd: null,
      canceledAt: null,
      computedStatus: 'ativo',
      computedAt: serverTimestamp(),
      createdAt: serverTimestamp(),
    }, { merge: true })
  } else {
    const nextDue = new Date()
    nextDue.setHours(0, 0, 0, 0)
    await setDoc(ref, {
      ...base,
      trialStart: null,
      trialEnd: null,
      canceledAt: null,
      nextDueDate: nextDue,
      computedStatus: 'ativo',
      computedAt: serverTimestamp(),
    }, { merge: true })
  }
}

export async function setNextDueDate(ownerId, date) {
  const ref = doc(db, 'subscriptions', ownerId)
  await updateDoc(ref, { nextDueDate: date, updatedAt: serverTimestamp() })
}

export async function updateSubscription(ownerId, partial) {
  if (!ownerId) throw new Error('ownerId obrigatório')
  const ref = doc(db, 'subscriptions', ownerId)
  await updateDoc(ref, { ...(partial || {}), updatedAt: serverTimestamp() })
}

export function computeStatus(sub) {
  const now = new Date()
  if (sub?.canceledAt) return 'cancelado'
  if (sub?.trialEnd && now <= new Date(sub.trialEnd)) return 'ativo'
  if (!sub?.nextDueDate) return 'em_atraso'
  const due = new Date(sub.nextDueDate)
  const grace = Number(sub.graceDays || 0)
  const graceLimit = new Date(due.getTime() + grace * 24 * 60 * 60 * 1000)
  if (now <= due) return 'ativo'
  if (now <= graceLimit) return 'em_atraso'
  return 'cancelado'
}

export async function startTrial(ownerId, days = 7) {
  if (!ownerId) throw new Error('ownerId obrigatório')
  const ref = doc(db, 'subscriptions', ownerId)
  const start = new Date()
  const end = new Date(Date.now() + days*24*60*60*1000)
  await setDoc(ref, {
    ownerId,
    trialStart: start,
    trialEnd: end,
    computedStatus: 'ativo',
    computedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    createdAt: serverTimestamp(),
  }, { merge: true })
}

function normalizeDate(d) {
  if (!d) return null
  try {
    if (typeof d?.toDate === 'function') return d.toDate()
    if (typeof d?.seconds === 'number') return new Date(d.seconds * 1000)
    return new Date(d)
  } catch {
    return null
  }
}

function sameDay(a, b) {
  if (!a || !b) return false
  return a.getFullYear() === b.getFullYear() &&
         a.getMonth() === b.getMonth() &&
         a.getDate() === b.getDate()
}

export function getSubscriptionBillingInfo(sub, invoices, store = null, user = null) {
  if (
    user?.isentoMensalidade || user?.isento ||
    store?.isentoMensalidade || store?.isento || store?.exemptMonthly ||
    sub?.isentoMensalidade || sub?.isento
  ) {
    return {
      status: 'ativo',
      isExempt: true,
      inTolerance: false,
      isBlocked: false,
      graceDays: 0,
      daysLeftInGrace: 0,
      pendingInvoice: null,
    }
  }

  const now = new Date()
  if (sub?.canceledAt) {
    return {
      status: 'cancelado',
      isExempt: false,
      inTolerance: false,
      isBlocked: true,
      graceDays: 0,
      daysLeftInGrace: 0,
      pendingInvoice: null,
    }
  }

  const trialEnd = normalizeDate(sub?.trialEnd)
  if (trialEnd && now <= trialEnd) {
    return {
      status: 'ativo',
      isExempt: false,
      inTolerance: false,
      isBlocked: false,
      graceDays: 0,
      daysLeftInGrace: 0,
      pendingInvoice: null,
    }
  }

  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const graceDays = Number(sub?.graceDays ?? 3)

  const unpaidInvoices = (Array.isArray(invoices) ? invoices : [])
    .filter(i => {
      const paid = String(i?.status || '').toLowerCase() === 'paid' || String(i?.paymentStatus || '').toLowerCase() === 'paid'
      return !paid
    })
    .sort((a, b) => {
      const da = a.dueDate ? new Date(a.dueDate).getTime() : 0
      const db = b.dueDate ? new Date(b.dueDate).getTime() : 0
      return da - db
    })

  let hasBlocked = false
  let hasTolerance = false
  let primaryPending = null
  let daysLeftInGrace = 0

  for (const inv of unpaidInvoices) {
    const due = normalizeDate(inv.dueDate)
    if (!due) continue
    const d0 = new Date(due)
    d0.setHours(0, 0, 0, 0)
    if (d0.getFullYear() < 2000) continue

    if (today > d0) {
      // Data de vencimento ultrapassada
      const graceLimit = new Date(d0.getTime() + graceDays * 24 * 60 * 60 * 1000)
      graceLimit.setHours(23, 59, 59, 999)

      if (now.getTime() > graceLimit.getTime()) {
        // Passou da tolerância -> BLOQUEADO
        hasBlocked = true
        primaryPending = inv
        break
      } else {
        // Dentro do período de tolerância -> EM TOLERÂNCIA
        hasTolerance = true
        if (!primaryPending) {
          primaryPending = inv
          const msLeft = graceLimit.getTime() - now.getTime()
          daysLeftInGrace = Math.max(1, Math.ceil(msLeft / (1000 * 60 * 60 * 24)))
        }
      }
    }
  }

  if (hasBlocked) {
    return {
      status: 'bloqueado',
      isExempt: false,
      inTolerance: false,
      isBlocked: true,
      graceDays,
      daysLeftInGrace: 0,
      pendingInvoice: primaryPending,
    }
  }

  if (hasTolerance) {
    return {
      status: 'em_tolerancia',
      isExempt: false,
      inTolerance: true,
      isBlocked: false,
      graceDays,
      daysLeftInGrace,
      pendingInvoice: primaryPending,
    }
  }

  // Se não houver faturas cadastradas mas o período de teste (trialEnd) já expirou
  if (trialEnd && now > trialEnd && unpaidInvoices.length === 0) {
    const graceLimit = new Date(trialEnd.getTime() + graceDays * 24 * 60 * 60 * 1000)
    graceLimit.setHours(23, 59, 59, 999)
    if (now.getTime() > graceLimit.getTime()) {
      return {
        status: 'bloqueado',
        isExempt: false,
        inTolerance: false,
        isBlocked: true,
        graceDays,
        daysLeftInGrace: 0,
        pendingInvoice: null,
      }
    } else {
      const msLeft = graceLimit.getTime() - now.getTime()
      return {
        status: 'em_tolerancia',
        isExempt: false,
        inTolerance: true,
        isBlocked: false,
        graceDays,
        daysLeftInGrace: Math.max(1, Math.ceil(msLeft / (1000 * 60 * 60 * 24))),
        pendingInvoice: null,
      }
    }
  }

  return {
    status: 'ativo',
    isExempt: false,
    inTolerance: false,
    isBlocked: false,
    graceDays,
    daysLeftInGrace: 0,
    pendingInvoice: null,
  }
}

export function computeStatusWithInvoices(sub, invoices, store = null, user = null) {
  const info = getSubscriptionBillingInfo(sub, invoices, store, user)
  return info.status
}
