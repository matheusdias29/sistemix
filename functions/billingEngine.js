'use strict'

// Motor ÚNICO de geração automática de faturas (decisão do MT, 20/12/2026).
// Antes havia dois motores brigando: o app gerava ao entrar na loja (ciclo de
// 30/180/365 dias fixos, âncora nunca avançava) e o backend mantinha 2
// pendentes por mês de calendário. Agora só o backend gera — agendado todo
// dia + gatilhos de assinatura/fatura paga chamando esta mesma função
// idempotente. O front só lê, exibe e cobra.
//
// Regra do ciclo (mês de calendário, a partir da âncora da assinatura):
// - Mantém 2 faturas pendentes à frente (desenho que já existia no backend).
// - Vencimento anda de mês em mês no mesmo dia da âncora (31/01 -> 28/02 ->
//   31/03; fevereiro encurta, março volta pro dia da âncora).
// - Ao gerar, avança `nextInvoiceDueDate` (próximo vencimento a gerar) e
//   mantém `nextDueDate` no vencimento pendente mais próximo — é esse campo
//   que as telas de status leem, então ele NÃO pode pular pra frente da
//   fatura que o cliente ainda deve.
// - Idempotente: ID determinístico dono_vencimento; rodar 2x não duplica.
// - Fatura cancelada não conta como pendente e não bloqueia: gera outra no
//   mesmo vencimento com sufixo _r1, _r2...
// - Não gera para isento, sem plano, preço <= 0 ou assinatura cancelada/inativa.
// - Tolerância (graceDays) não é tocada aqui: quem decide bloqueio é a
//   leitura de status, como antes.

const PENDING_AHEAD = 2
const TIME_ZONE = 'America/Sao_Paulo'

function cycleMonths(cycle) {
  const c = String(cycle || '').toLowerCase()
  if (c === 'annual' || c === 'anual') return 12
  if (c === 'semiannual' || c === 'semestral') return 6
  if (c === 'trimestral' || c === 'quarterly') return 3
  if (c === 'bimestral' || c === 'bimonthly') return 2
  return 1 // monthly e qualquer outro: mensal
}

function pad2(n) {
  return String(n).padStart(2, '0')
}

function keyOf(y, m, d) {
  return `${y}-${pad2(m)}-${pad2(d)}`
}

function parseKey(key) {
  const m = String(key || '').match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!m) return null
  return { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) }
}

function isValidKey(key) {
  const p = parseKey(key)
  return !!p && p.y >= 2000 && p.m >= 1 && p.m <= 12 && p.d >= 1 && p.d <= 31
}

// Dia (YYYY-MM-DD) de um valor de data no fuso de Brasília. Timestamp do
// Firestore gravado à meia-noite UTC cai na noite anterior no Brasil; usar
// Intl com o fuso certo evita o vencimento "voltar um dia".
function dateKeyInSaoPaulo(value) {
  if (!value) return ''
  if (typeof value === 'string') {
    const s = value.trim()
    if (isValidKey(s)) return s
  }
  let dt = null
  try {
    if (typeof value?.toDate === 'function') dt = value.toDate()
    else if (typeof value?.seconds === 'number') dt = new Date(value.seconds * 1000)
    else dt = new Date(value)
  } catch {
    return ''
  }
  if (!dt || Number.isNaN(dt.getTime())) return ''
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(dt)
  const get = (t) => parts.find((p) => p.type === t)?.value || ''
  const key = keyOf(Number(get('year')), Number(get('month')), Number(get('day')))
  return isValidKey(key) ? key : ''
}

function todayKeyInSaoPaulo(now = new Date()) {
  return dateKeyInSaoPaulo(now)
}

// Meia-dia UTC = manhã no Brasil, mesmo dia em qualquer fuso do país:
// o vencimento gravado nunca muda de dia na leitura.
function dateFromKey(key) {
  const p = parseKey(key)
  if (!p) return null
  return new Date(Date.UTC(p.y, p.m - 1, p.d, 12, 0, 0, 0))
}

function lastDayOfMonth(y, m) {
  return new Date(Date.UTC(y, m, 0)).getUTCDate()
}

function addMonthsToKey(key, months, anchorDay) {
  const p = parseKey(key)
  if (!p) return ''
  const total = p.y * 12 + (p.m - 1) + Number(months || 0)
  const y = Math.floor(total / 12)
  const m = (total % 12) + 1
  const wanted = Number(anchorDay) > 0 ? Number(anchorDay) : p.d
  const d = Math.min(wanted, lastDayOfMonth(y, m))
  return keyOf(y, m, d)
}

function invoiceDueKey(inv) {
  if (isValidKey(inv?.dueKey)) return inv.dueKey
  return dateKeyInSaoPaulo(inv?.dueDate)
}

function isPaidInvoice(inv) {
  const s = String(inv?.status || '').toLowerCase()
  const ps = String(inv?.paymentStatus || '').toLowerCase()
  return s === 'paid' || s === 'pago' || ps === 'paid' || ps === 'pago'
}

function isCancelledInvoice(inv) {
  const s = String(inv?.status || '').toLowerCase()
  const ps = String(inv?.paymentStatus || '').toLowerCase()
  return (
    s === 'cancelled' || s === 'canceled' || s === 'cancelado' || s === 'cancelada' ||
    ps === 'cancelled' || ps === 'canceled' || ps === 'cancelado' || ps === 'cancelada'
  )
}

function isExemptFlags(obj) {
  return !!(obj?.isentoMensalidade || obj?.isento || obj?.exemptMonthly)
}

function isInactiveSubscription(sub) {
  if (sub?.canceledAt || sub?.cancelledAt) return true
  const s = String(sub?.status || sub?.computedStatus || '').toLowerCase()
  return ['cancelado', 'cancelada', 'cancelled', 'canceled', 'inativo', 'inativa', 'inactive'].includes(s)
}

// Planejamento puro (testável sem Firestore): decide quais vencimentos gerar.
function planInvoiceGeneration({ sub, invoices = [], exempt = false, todayKey = todayKeyInSaoPaulo() } = {}) {
  const none = (reason) => ({ reason, createDueKeys: [], pendingDueKeys: [], nextDueKey: '', nextInvoiceDueKey: '', anchorDay: 0 })
  if (!sub) return none('sem_assinatura')
  if (exempt || isExemptFlags(sub)) return none('isento')
  if (!sub.planId) return none('sem_plano')
  if (!(Number(sub.price) > 0)) return none('preco_zero')
  if (isInactiveSubscription(sub)) return none('assinatura_inativa')

  const months = cycleMonths(sub.billingCycle)
  const valid = (Array.isArray(invoices) ? invoices : [])
    .map((inv) => ({ inv, key: invoiceDueKey(inv) }))
    .filter((x) => isValidKey(x.key))
  const active = valid.filter((x) => !isCancelledInvoice(x.inv))
  const pendingKeys = active
    .filter((x) => !isPaidInvoice(x.inv))
    .map((x) => x.key)
    .sort()
  const activeKeys = new Set(active.map((x) => x.key))

  const anchorKey =
    dateKeyInSaoPaulo(sub.nextInvoiceDueDate) ||
    dateKeyInSaoPaulo(sub.nextDueDate) ||
    dateKeyInSaoPaulo(sub.trialEnd) ||
    todayKey
  const anchorDay = Number(sub.billingAnchorDay) > 0
    ? Number(sub.billingAnchorDay)
    : (parseKey(anchorKey)?.d || 1)

  // Sequência de vencimentos a partir do último já existente (ou da âncora).
  const lastActiveKey = active.length ? active.map((x) => x.key).sort().slice(-1)[0] : ''
  let candidate = lastActiveKey ? addMonthsToKey(lastActiveKey, months, anchorDay) : anchorKey
  // Âncora antiga com faturas já pagas à frente: anda até passar do que existe.
  let guard = 0
  while (activeKeys.has(candidate) && guard < 240) {
    candidate = addMonthsToKey(candidate, months, anchorDay)
    guard += 1
  }

  const createDueKeys = []
  let pendingCount = pendingKeys.length
  guard = 0
  while (pendingCount < PENDING_AHEAD && guard < 240) {
    if (!activeKeys.has(candidate)) {
      createDueKeys.push(candidate)
      activeKeys.add(candidate)
      pendingCount += 1
    }
    candidate = addMonthsToKey(candidate, months, anchorDay)
    guard += 1
  }

  const allPending = pendingKeys.concat(createDueKeys).sort()
  return {
    reason: createDueKeys.length ? 'gerar' : 'ja_tem_pendentes',
    createDueKeys,
    pendingDueKeys: allPending,
    // Vencimento pendente mais próximo (o que as telas de status leem).
    nextDueKey: allPending[0] || candidate,
    // Próximo vencimento a gerar no futuro (âncora avança a cada geração).
    nextInvoiceDueKey: candidate,
    anchorDay,
  }
}

// Executa o plano no Firestore. `db` e `serverTimestamp` são injetados para
// permitir teste com mock sem firebase-admin.
async function ensurePendingInvoices({ db, ownerId, serverTimestamp, todayKey } = {}) {
  if (!db || !ownerId) return { created: 0, reason: 'sem_dono' }
  const subRef = db.collection('subscriptions').doc(ownerId)
  const subSnap = await subRef.get()
  if (!subSnap.exists) return { created: 0, reason: 'sem_assinatura' }
  const sub = { id: subSnap.id, ...subSnap.data() }

  // Isenção pode estar no usuário ou numa loja do dono, não só na assinatura.
  let exempt = isExemptFlags(sub)
  if (!exempt) {
    try {
      const userSnap = await db.collection('users').doc(ownerId).get()
      if (userSnap.exists && isExemptFlags(userSnap.data())) exempt = true
    } catch { /* leitura de isenção não pode travar o motor */ }
  }
  if (!exempt) {
    try {
      const storesSnap = await db.collection('stores').where('ownerId', '==', ownerId).get()
      if (storesSnap.docs.some((d) => isExemptFlags(d.data()))) exempt = true
    } catch { /* idem */ }
  }

  const invSnap = await db.collection('invoices').where('ownerId', '==', ownerId).get()
  const invoices = invSnap.docs.map((d) => ({ id: d.id, ...d.data() }))
  const plan = planInvoiceGeneration({ sub, invoices, exempt, todayKey })
  if (!plan.createDueKeys.length) return { created: 0, reason: plan.reason }

  const amount = Number(sub.price || 0)
  let seq = invoices.length
  let created = 0
  for (const dueKey of plan.createDueKeys) {
    // Cancelada no mesmo vencimento não bloqueia: sufixo _r1, _r2...
    const cancelledSameDue = invoices.filter(
      (i) => invoiceDueKey(i) === dueKey && isCancelledInvoice(i)
    ).length
    const docId = cancelledSameDue
      ? `${ownerId}_${dueKey}_r${cancelledSameDue}`
      : `${ownerId}_${dueKey}`
    seq += 1
    try {
      await db.collection('invoices').doc(docId).create({
        ownerId,
        amount,
        status: 'pending',
        dueDate: dateFromKey(dueKey),
        dueKey,
        paymentMethod: 'PIX',
        clientRef: ownerId,
        description: sub.planName || 'Assinatura',
        number: seq,
        orderNsu: String(seq),
        paymentStatus: 'pending',
        paymentUrl: '',
        issuedAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        history: [{ type: 'created', at: new Date().toISOString(), by: 'auto-backend' }],
      })
      created += 1
    } catch {
      // Já existe (outro disparo gerou primeiro): idempotente, segue o jogo.
    }
  }

  // Avança a âncora só quando algo mudou — senão o gatilho de escrita da
  // assinatura chamaria o motor em loop.
  const patch = {}
  if (dateKeyInSaoPaulo(sub.nextDueDate) !== plan.nextDueKey) {
    patch.nextDueDate = dateFromKey(plan.nextDueKey)
  }
  if (dateKeyInSaoPaulo(sub.nextInvoiceDueDate) !== plan.nextInvoiceDueKey) {
    patch.nextInvoiceDueDate = dateFromKey(plan.nextInvoiceDueKey)
  }
  if (Number(sub.billingAnchorDay) !== plan.anchorDay) {
    patch.billingAnchorDay = plan.anchorDay
  }
  if (Object.keys(patch).length) {
    patch.updatedAt = serverTimestamp()
    await subRef.update(patch)
  }

  return { created, reason: plan.reason, nextDueKey: plan.nextDueKey, nextInvoiceDueKey: plan.nextInvoiceDueKey }
}

module.exports = {
  PENDING_AHEAD,
  cycleMonths,
  dateKeyInSaoPaulo,
  todayKeyInSaoPaulo,
  dateFromKey,
  addMonthsToKey,
  invoiceDueKey,
  isPaidInvoice,
  isCancelledInvoice,
  planInvoiceGeneration,
  ensurePendingInvoices,
}
