'use strict'

// E-mails de cobrança da Sistemix (pedido do MT, 21/12/2026).
// Avisos para o dono da loja: fatura gerada, vencendo em 3 dias, vencida
// (a partir de 1 dia após o vencimento) e pagamento confirmado.
//
// Regras:
// - Um aviso de cada tipo por fatura, para sempre: flag com data na fatura
//   (emailGeneratedSentAt etc.) marcada SÓ depois do envio dar certo.
//   Falhou o envio, a flag não marca e o motor diário tenta de novo.
// - Nunca envia para isento de mensalidade, fatura cancelada, valor zero
//   ou dono sem e-mail válido.
// - Falha de e-mail nunca quebra geração de fatura nem pagamento:
//   tudo aqui é try/catch com log.
// - "Fatura gerada" só para fatura emitida nos últimos 3 dias, para o
//   primeiro dia desta função não disparar aviso de fatura antiga.

const {
  dateKeyInSaoPaulo,
  todayKeyInSaoPaulo,
  invoiceDueKey,
  isPaidInvoice,
  isCancelledInvoice,
} = require('./billingEngine')

const SYSTEM_URL = 'https://sistemixcomercio.app.br/'
const DUE_SOON_DAYS = 3
const GENERATED_WINDOW_DAYS = 3

const NOTICE_FLAGS = {
  generated: 'emailGeneratedSentAt',
  dueSoon: 'emailDueSoonSentAt',
  overdue: 'emailOverdueSentAt',
  paid: 'emailPaidSentAt',
}

function isExemptFlags(obj) {
  return !!(obj?.isentoMensalidade || obj?.isento || obj?.exemptMonthly)
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim())
}

function formatBRL(value) {
  return Number(value || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

function formatDueDate(dueKey) {
  const m = String(dueKey || '').match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!m) return ''
  return `${m[3]}/${m[2]}/${m[1]}`
}

// Diferença em dias entre duas chaves YYYY-MM-DD (b - a).
function diffDays(aKey, bKey) {
  const toUtc = (k) => {
    const m = String(k || '').match(/^(\d{4})-(\d{2})-(\d{2})$/)
    return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : NaN
  }
  const diff = toUtc(bKey) - toUtc(aKey)
  return Number.isNaN(diff) ? NaN : Math.round(diff / 86400000)
}

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

// Seleção pura (testável sem Firestore/rede): quais avisos vencem hoje.
// Um aviso por fatura por rodada, prioridade: vencida > vencendo > gerada.
function selectBillingNotices({ invoices = [], todayKey = todayKeyInSaoPaulo(), exempt = false } = {}) {
  if (exempt) return []
  const notices = []
  for (const inv of Array.isArray(invoices) ? invoices : []) {
    if (!inv || isPaidInvoice(inv) || isCancelledInvoice(inv)) continue
    if (!(Number(inv.amount) > 0)) continue
    const dueKey = invoiceDueKey(inv)
    if (!dueKey) continue
    const daysToDue = diffDays(todayKey, dueKey)
    if (Number.isNaN(daysToDue)) continue

    if (daysToDue < 0 && !inv[NOTICE_FLAGS.overdue]) {
      notices.push({ invoice: inv, type: 'overdue' })
    } else if (daysToDue >= 0 && daysToDue <= DUE_SOON_DAYS && !inv[NOTICE_FLAGS.dueSoon]) {
      notices.push({ invoice: inv, type: 'dueSoon' })
    } else if (!inv[NOTICE_FLAGS.generated]) {
      const issuedKey = dateKeyInSaoPaulo(inv.issuedAt || inv.createdAt)
      const age = issuedKey ? diffDays(issuedKey, todayKey) : NaN
      if (!Number.isNaN(age) && age >= 0 && age <= GENERATED_WINDOW_DAYS) {
        notices.push({ invoice: inv, type: 'generated' })
      }
    }
  }
  return notices
}

function buildBillingEmail({ type, invoice, ownerName = '', storeName = '' } = {}) {
  const amount = formatBRL(invoice?.amount)
  const due = formatDueDate(invoiceDueKey(invoice))
  const greetingName = String(ownerName || storeName || '').trim()
  const hello = greetingName ? `Olá, ${greetingName}!` : 'Olá!'
  const payLine =
    `Para pagar, entre no sistema Sistemix (${SYSTEM_URL}), abra a tela Assinatura ` +
    'e pague a fatura via Pix. Se já pagou, pode ignorar este e-mail.'

  const content = {
    generated: {
      subject: `Sistemix: sua fatura de ${amount} vence em ${due}`,
      lines: [
        hello,
        `Sua fatura da Sistemix no valor de ${amount} foi gerada e vence em ${due}.`,
        payLine,
      ],
    },
    dueSoon: {
      subject: `Sistemix: sua fatura de ${amount} vence em ${due}`,
      lines: [
        hello,
        `Passando para lembrar: sua fatura da Sistemix no valor de ${amount} vence em ${due}.`,
        payLine,
      ],
    },
    overdue: {
      subject: `Sistemix: fatura de ${amount} vencida em ${due}`,
      lines: [
        hello,
        `Sua fatura da Sistemix no valor de ${amount} venceu em ${due} e ainda consta em aberto.`,
        'Para manter seu acesso funcionando sem interrupção, faça o pagamento o quanto antes.',
        payLine,
      ],
    },
    paid: {
      subject: `Sistemix: pagamento de ${amount} confirmado`,
      lines: [
        hello,
        `Recebemos o pagamento da sua fatura da Sistemix no valor de ${amount}, com vencimento em ${due}.`,
        'Está tudo certo, obrigado! Seu acesso segue ativo normalmente.',
      ],
    },
  }[type]
  if (!content) return null

  const text = content.lines.join('\n\n') + '\n\nEquipe Sistemix'
  const html = `
    <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e5e7eb; border-radius: 8px;">
      <h2 style="color: #111827; text-align: center;">Sistemix</h2>
      ${content.lines
        .map((l) => `<p style="color: #4b5563; font-size: 16px; line-height: 1.5;">${escapeHtml(l)}</p>`)
        .join('')}
      <hr style="border: 0; border-top: 1px solid #e5e7eb; margin: 30px 0;" />
      <p style="color: #9ca3af; font-size: 12px; text-align: center;">Equipe Sistemix</p>
    </div>`
  return { subject: content.subject, text, html }
}

// Remetente padrão via Resend, mesmo padrão dos códigos de cadastro/senha:
// chave e remetente vêm do ambiente, nunca do código.
function createResendSender() {
  return async ({ to, subject, text, html }) => {
    const apiKey = process.env.RESEND_API_KEY
    if (!apiKey) throw new Error('RESEND_API_KEY ausente no ambiente')
    const { Resend } = require('resend')
    const resend = new Resend(apiKey)
    const from = process.env.RESEND_SENDER_EMAIL || 'contato@sistemixcomercio.app.br'
    const result = await resend.emails.send({ from, to, subject, text, html })
    if (result?.error) {
      throw new Error(result.error.message || 'Resend recusou o envio')
    }
    return result
  }
}

// Dono da loja (ownerId -> users), igual ao painel de Faturamento.
// Isenção pode estar no usuário, na assinatura ou numa loja do dono.
async function loadOwnerContext(db, ownerId) {
  const ctx = { email: '', ownerName: '', storeName: '', exempt: false }
  try {
    const userSnap = await db.collection('users').doc(ownerId).get()
    if (userSnap.exists) {
      const u = userSnap.data() || {}
      ctx.email = String(u.email || '').trim().toLowerCase()
      ctx.ownerName = String(u.name || u.nome || '').trim()
      if (isExemptFlags(u)) ctx.exempt = true
    }
  } catch (e) {
    console.error('billingEmails: ler usuário', ownerId, e)
  }
  try {
    const subSnap = await db.collection('subscriptions').doc(ownerId).get()
    if (subSnap.exists && isExemptFlags(subSnap.data())) ctx.exempt = true
  } catch (e) {
    console.error('billingEmails: ler assinatura', ownerId, e)
  }
  try {
    const storesSnap = await db.collection('stores').where('ownerId', '==', ownerId).get()
    for (const d of storesSnap.docs) {
      const s = d.data() || {}
      if (isExemptFlags(s)) ctx.exempt = true
      if (!ctx.storeName) ctx.storeName = String(s.name || s.nome || s.companyName || '').trim()
    }
  } catch (e) {
    console.error('billingEmails: ler lojas', ownerId, e)
  }
  return ctx
}

// Envia um aviso e marca a flag só em caso de sucesso. Nunca lança.
async function sendBillingNotice({ db, invoice, type, sendEmail, serverTimestamp, ownerContext } = {}) {
  const flag = NOTICE_FLAGS[type]
  if (!db || !invoice?.id || !flag) return { sent: false, reason: 'dados_invalidos' }
  if (invoice[flag]) return { sent: false, reason: 'ja_enviado' }
  if (isCancelledInvoice(invoice)) return { sent: false, reason: 'cancelada' }
  if (!(Number(invoice.amount) > 0)) return { sent: false, reason: 'valor_zero' }
  if (type !== 'paid' && isPaidInvoice(invoice)) return { sent: false, reason: 'ja_paga' }

  const ownerId = String(invoice.ownerId || '').trim()
  if (!ownerId) return { sent: false, reason: 'sem_dono' }

  try {
    const ctx = ownerContext || (await loadOwnerContext(db, ownerId))
    if (ctx.exempt) return { sent: false, reason: 'isento' }
    if (!isValidEmail(ctx.email)) return { sent: false, reason: 'sem_email' }

    const email = buildBillingEmail({
      type,
      invoice,
      ownerName: ctx.ownerName,
      storeName: ctx.storeName,
    })
    if (!email) return { sent: false, reason: 'tipo_invalido' }

    const sender = sendEmail || createResendSender()
    await sender({ to: ctx.email, ...email })

    await db.collection('invoices').doc(invoice.id).update({
      [flag]: serverTimestamp ? serverTimestamp() : new Date(),
      updatedAt: serverTimestamp ? serverTimestamp() : new Date(),
    })
    return { sent: true, type, invoiceId: invoice.id }
  } catch (e) {
    // Sem flag marcada: o motor diário tenta de novo amanhã (avisos de
    // vencimento). Pagamento confirmado não tem retry automático.
    console.error('billingEmails: falha ao enviar', type, invoice.id, e)
    return { sent: false, reason: 'erro_envio' }
  }
}

// Varredura do motor diário: gerada / vencendo em 3 dias / vencida.
// Roda depois da geração, então fatura criada hoje já entra no aviso.
async function runBillingEmailSweep({ db, sendEmail, serverTimestamp, todayKey = todayKeyInSaoPaulo() } = {}) {
  const result = { sent: 0, skipped: 0, errors: 0 }
  if (!db) return result
  let invoices = []
  try {
    const snap = await db.collection('invoices').get()
    invoices = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
  } catch (e) {
    console.error('billingEmails: ler faturas', e)
    result.errors += 1
    return result
  }

  const byOwner = new Map()
  for (const inv of invoices) {
    const ownerId = String(inv.ownerId || '').trim()
    if (!ownerId) continue
    if (!byOwner.has(ownerId)) byOwner.set(ownerId, [])
    byOwner.get(ownerId).push(inv)
  }

  for (const [ownerId, ownerInvoices] of byOwner) {
    try {
      const ctx = await loadOwnerContext(db, ownerId)
      const notices = selectBillingNotices({ invoices: ownerInvoices, todayKey, exempt: ctx.exempt })
      for (const { invoice, type } of notices) {
        const res = await sendBillingNotice({
          db,
          invoice,
          type,
          sendEmail,
          serverTimestamp,
          ownerContext: ctx,
        })
        if (res.sent) result.sent += 1
        else if (res.reason === 'erro_envio') result.errors += 1
        else result.skipped += 1
      }
    } catch (e) {
      console.error('billingEmails: varredura dono', ownerId, e)
      result.errors += 1
    }
  }
  return result
}

module.exports = {
  NOTICE_FLAGS,
  DUE_SOON_DAYS,
  isValidEmail,
  formatBRL,
  formatDueDate,
  diffDays,
  selectBillingNotices,
  buildBillingEmail,
  createResendSender,
  loadOwnerContext,
  sendBillingNotice,
  runBillingEmailSweep,
}
