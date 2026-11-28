import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ShieldCheck } from 'lucide-react'
import { listenSubscription, upsertPlan, computeStatusWithInvoices } from '../services/subscriptions'
import { listenInvoices, generateInvoicesBatch, requestInfinitePayCheckout } from '../services/invoices'
import { addInvoice } from '../services/invoices'
import { updateUser } from '../services/users'
import { createMercadoPagoPixForInvoice, syncMercadoPagoInvoicePayment } from '../services/mercadopago'
import { listenPlans, DEFAULT_PLANS } from '../services/plans'

// Planos vêm da coleção `plans` (gerenciada em /admin → Planos).
// Enquanto a coleção estiver vazia ou inacessível, usamos os planos padrão.
const toUiPlan = (p) => ({
  ...p,
  cycles: (p.cycles || []).filter(c => c.enabled !== false && Number(c.price) > 0),
  details: p.features || [],
})

function usePlans() {
  const [plans, setPlans] = useState(() => DEFAULT_PLANS.map(toUiPlan))
  useEffect(() => {
    const stop = listenPlans(
      (list) => {
        const visible = list.filter(p => p.active).map(toUiPlan).filter(p => p.cycles.length > 0)
        setPlans(list.length ? visible : DEFAULT_PLANS.map(toUiPlan))
      },
      () => setPlans(DEFAULT_PLANS.map(toUiPlan))
    )
    return () => stop && stop()
  }, [])
  return plans
}

export default function SubscriptionPage({ user, store, onBack }) {
  const ownerId = user?.memberId ? user?.ownerId : user?.id
  const isOwner = !user?.memberId
  const PLANS = usePlans()
  const [sub, setSub] = useState(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [payingId, setPayingId] = useState('')
  const [pixModal, setPixModal] = useState({ open: false, invoiceId: '', loading: false, error: '', qrBase64: '', qrCode: '', ticketUrl: '' })
  const [syncingPayment, setSyncingPayment] = useState(false)
  const [pixPaidBanner, setPixPaidBanner] = useState(false)
  const autoSyncIntervalRef = useRef(null)
  const autoCloseTimeoutRef = useRef(null)
  const lastSyncAtRef = useRef(0)
  const [optionsOpen, setOptionsOpen] = useState(false)
  const [choosePlanOpen, setChoosePlanOpen] = useState(false)
  const [invoices, setInvoices] = useState([])
  const [filters, setFilters] = useState({ status: 'all', start: '', end: '', min: '', max: '', search: '' })
  const [batchLog, setBatchLog] = useState({ open: false, text: '' })

  const isExempt = !!(store?.isentoMensalidade || store?.isento || sub?.isentoMensalidade || sub?.isento)

  // Bloqueio de acesso a faturas para funcionários (não donos)
  if (!isOwner) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white dark:bg-gray-800 rounded-2xl shadow-lg p-8 text-center border border-gray-200 dark:border-gray-700">
          <ShieldCheck size={48} className="mx-auto mb-4 text-gray-400 dark:text-gray-500" />
          <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-2">Acesso restrito</h2>
          <p className="text-gray-600 dark:text-gray-300 mb-6">
            A gestão de faturas e assinaturas está disponível apenas para o proprietário da conta.
          </p>
          <button
            type="button"
            onClick={() => onBack?.()}
            className="w-full px-4 py-2 rounded-xl bg-blue-600 text-white font-medium hover:bg-blue-700 transition-colors"
          >
            Voltar ao painel
          </button>
        </div>
      </div>
    )
  }

  // Conta isenta de mensalidade: não exibe faturas
  if (isExempt) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white dark:bg-gray-800 rounded-2xl shadow-lg p-8 text-center border border-gray-200 dark:border-gray-700">
          <ShieldCheck size={48} className="mx-auto mb-4 text-emerald-500 dark:text-emerald-400" />
          <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-2">Conta isenta</h2>
          <p className="text-gray-600 dark:text-gray-300 mb-6">
            Esta loja está isenta de mensalidades e não possui faturas para pagamento.
          </p>
          <button
            type="button"
            onClick={() => onBack?.()}
            className="w-full px-4 py-2 rounded-xl bg-emerald-600 text-white font-medium hover:bg-emerald-700 transition-colors"
          >
            Voltar ao painel
          </button>
        </div>
      </div>
    )
  }

  useEffect(() => {
    if (!ownerId) return
    const stop = listenSubscription(ownerId, setSub)
    return () => stop && stop()
  }, [ownerId])

  useEffect(() => {
    if (!ownerId) return
    const stop = listenInvoices(ownerId, setInvoices)
    return () => stop && stop()
  }, [ownerId])

  const statusLabel = useMemo(() => {
    const now = new Date()
    try {
      const trialEnd = sub?.trialEnd?.toDate ? sub.trialEnd.toDate() : (sub?.trialEnd ? new Date(sub.trialEnd) : null)
      if (trialEnd && trialEnd.getTime && trialEnd.getTime() >= now.getTime()) {
        return { text: 'Em teste', className: 'bg-blue-100 text-blue-700' }
      }
    } catch {}
    const st = computeStatusWithInvoices(sub, invoices)
    if (st === 'cancelado') return { text: 'Cancelado', className: 'bg-red-100 text-red-700' }
    if (st === 'em_atraso') return { text: 'Em atraso', className: 'bg-amber-100 text-amber-700' }
    return { text: 'Ativo', className: 'bg-green-100 text-green-700' }
  }, [sub, invoices])

  const formatDate = (d) => {
    if (!d) return '-'
    try {
      if (typeof d?.toDate === 'function') return d.toDate().toLocaleDateString()
      if (typeof d?.seconds === 'number') return new Date(d.seconds * 1000).toLocaleDateString()
      return new Date(d).toLocaleDateString()
    } catch { return '-' }
  }
  const parseDate = (d) => {
    try {
      if (typeof d?.toDate === 'function') return d.toDate()
      if (typeof d?.seconds === 'number') return new Date(d.seconds * 1000)
      return new Date(d)
    } catch { return null }
  }
  const isPixValid = (inv) => {
    const exp = parseDate(inv?.pixExpiresAt)
    if (!exp || Number.isNaN(exp.getTime())) return true
    return exp.getTime() > Date.now()
  }
  const startOfToday = () => {
    const t = new Date()
    t.setHours(0, 0, 0, 0)
    return t
  }

  const toDateOnly = (d) => {
    if (!d) return null
    const dt = new Date(d)
    if (Number.isNaN(dt.getTime())) return null
    dt.setHours(0, 0, 0, 0)
    return dt
  }

  const dateKey = (d) => {
    const dt = toDateOnly(d)
    if (!dt) return ''
    const y = dt.getFullYear()
    const m = String(dt.getMonth() + 1).padStart(2, '0')
    const day = String(dt.getDate()).padStart(2, '0')
    return `${y}-${m}-${day}`
  }

  const addMonthsWithFebRule = (base, months) => {
    const dt = toDateOnly(base)
    if (!dt) return null
    const day = dt.getDate()
    const baseMonth = dt.getMonth()
    const baseYear = dt.getFullYear()
    const total = baseMonth + Number(months || 0)
    const year = baseYear + Math.floor(total / 12)
    const month = ((total % 12) + 12) % 12
    if (month === 1 && day >= 29) {
      const m1 = new Date(year, 2, 1)
      m1.setHours(0, 0, 0, 0)
      return m1
    }
    const candidate = new Date(year, month, day)
    candidate.setHours(0, 0, 0, 0)
    return candidate
  }
  const invoiceComputedStatus = (inv) => {
    const raw = String(inv?.status || '').toLowerCase()
    const payRaw = String(inv?.paymentStatus || '').toLowerCase()
    if (raw === 'paid' || payRaw === 'paid') return 'paid'
    const due = parseDate(inv?.dueDate)
    const today = startOfToday()
    if (due && new Date(due).getFullYear() < 2000) return 'pending'
    if (due && due < today) return 'overdue'
    return 'pending'
  }
  const daysOverdue = (due) => {
    const dd = parseDate(due)
    if (!dd) return 0
    if (dd.getFullYear() < 2000) return 0
    const today = new Date()
    const diff = Math.floor((today.setHours(0,0,0,0) - dd.setHours(0,0,0,0)) / (1000*60*60*24))
    return diff > 0 ? diff : 0
  }

  const sortedInvoices = useMemo(() => {
    return [...(invoices || [])]
      .filter(i => {
        const d = parseDate(i?.dueDate)
        return d && d.getFullYear() >= 2000
      })
      .sort((a, b) => {
      const da = parseDate(a.dueDate)?.getTime() || 0
      const db = parseDate(b.dueDate)?.getTime() || 0
      return da - db
    })
  }, [invoices])

  const primaryInvoice = useMemo(() => {
    const unpaid = sortedInvoices.filter(i => invoiceComputedStatus(i) !== 'paid')
    return unpaid.length ? unpaid[0] : null
  }, [sortedInvoices])

  const nextInvoice = useMemo(() => {
    if (!sortedInvoices.length) return null
    if (!primaryInvoice) {
      const upcoming = sortedInvoices.filter(i => invoiceComputedStatus(i) !== 'paid')
      return upcoming.length ? upcoming[0] : null
    }
    const primaryDue = parseDate(primaryInvoice.dueDate)?.getTime() || 0
    const rest = sortedInvoices.filter(i => i.id !== primaryInvoice.id)
    const nextUnpaid = rest.filter(i => invoiceComputedStatus(i) !== 'paid' && ((parseDate(i.dueDate)?.getTime() || 0) >= primaryDue))
    return nextUnpaid.length ? nextUnpaid[0] : null
  }, [sortedInvoices, primaryInvoice])

  const invoiceTopStatus = useMemo(() => {
    if (!primaryInvoice) return { text: 'Em dia', className: 'bg-green-100 text-green-700' }
    const st = invoiceComputedStatus(primaryInvoice)
    if (st === 'overdue') return { text: 'Em atraso', className: 'bg-amber-100 text-amber-700' }
    return { text: 'Pendente', className: 'bg-gray-100 text-gray-700' }
  }, [primaryInvoice])

  const isLocalhost = () => {
    const h = String(window?.location?.hostname || '')
    return h === 'localhost' || h === '127.0.0.1' || h === '0.0.0.0'
  }

  const generatePixForInvoice = async (invoiceId) => {
    if (!invoiceId) return
    setPixModal(prev => ({ ...prev, open: true, invoiceId, loading: true, error: '' }))
    try {
      await createMercadoPagoPixForInvoice(invoiceId)
      setPixModal(prev => ({ ...prev, open: true, invoiceId, loading: true, error: '' }))
    } catch (e) {
      const msg = String(e?.message || e || '')
      setPixModal(prev => ({
        ...prev,
        open: true,
        invoiceId,
        loading: false,
        error: msg || 'Falha ao gerar PIX',
      }))
    }
  }

  useEffect(() => {
    if (!pixModal.open || !pixModal.invoiceId) return
    const inv = (invoices || []).find(i => i.id === pixModal.invoiceId)
    if (!inv) return
    const paid = String(inv.status || '').toLowerCase() === 'paid' || String(inv.paymentStatus || '').toLowerCase() === 'paid'
    if (paid) {
      if (autoSyncIntervalRef.current) {
        clearInterval(autoSyncIntervalRef.current)
        autoSyncIntervalRef.current = null
      }
      setPixPaidBanner(true)
      if (autoCloseTimeoutRef.current) clearTimeout(autoCloseTimeoutRef.current)
      autoCloseTimeoutRef.current = setTimeout(() => {
        setPixPaidBanner(false)
        setPixModal({ open: false, invoiceId: '', loading: false, error: '', qrBase64: '', qrCode: '', ticketUrl: '' })
      }, 1200)
      return
    }
    const existingQr = inv.pixQrCodeBase64 || inv.qrCodeBase64 || ''
    const existingCode = inv.pixCopyPaste || inv.qrCode || ''
    const existingTicket = inv.ticketUrl || inv.paymentUrl || ''
    if ((existingQr || existingCode) && isPixValid(inv)) {
      setPixModal(prev => ({
        ...prev,
        open: true,
        loading: false,
        error: '',
        qrBase64: existingQr,
        qrCode: existingCode,
        ticketUrl: existingTicket,
      }))
    } else if ((existingQr || existingCode) && !isPixValid(inv)) {
      setPixModal(prev => ({
        ...prev,
        open: true,
        loading: false,
        error: 'PIX expirado. Gere um novo.',
        qrBase64: '',
        qrCode: '',
        ticketUrl: existingTicket,
      }))
    } else if (pixModal.loading) {
      const status = String(inv.paymentStatus || inv.status || '').toLowerCase()
      if (status === 'error') {
        setPixModal(prev => ({ ...prev, open: true, loading: false, error: 'Falha ao gerar PIX' }))
      }
    }
  }, [pixModal.open, pixModal.invoiceId, pixModal.loading, invoices])

  const triggerPaymentSync = useCallback(async (invoiceId) => {
    const id = String(invoiceId || '').trim()
    if (!id) return
    const now = Date.now()
    if (now - lastSyncAtRef.current < 6000) return
    lastSyncAtRef.current = now
    setSyncingPayment(true)
    try {
      await syncMercadoPagoInvoicePayment(id)
    } finally {
      setSyncingPayment(false)
    }
  }, [])

  useEffect(() => {
    if (!pixModal.open || !pixModal.invoiceId) return
    if (!pixModal.qrBase64 && !pixModal.qrCode) return
    if (pixPaidBanner) return

    if (!autoSyncIntervalRef.current) {
      triggerPaymentSync(pixModal.invoiceId).catch(() => {})
      autoSyncIntervalRef.current = setInterval(() => {
        triggerPaymentSync(pixModal.invoiceId).catch(() => {})
      }, 8000)
    }

    return () => {
      if (autoSyncIntervalRef.current) {
        clearInterval(autoSyncIntervalRef.current)
        autoSyncIntervalRef.current = null
      }
    }
  }, [pixModal.open, pixModal.invoiceId, pixModal.qrBase64, pixModal.qrCode, pixPaidBanner, triggerPaymentSync])

  useEffect(() => {
    return () => {
      if (autoSyncIntervalRef.current) clearInterval(autoSyncIntervalRef.current)
      if (autoCloseTimeoutRef.current) clearTimeout(autoCloseTimeoutRef.current)
    }
  }, [])

  const printPix = () => {
    const qrBase64 = pixModal.qrBase64 || ''
    const qrCode = pixModal.qrCode || ''
    const ticketUrl = pixModal.ticketUrl || ''
    const win = window.open('', '_blank', 'noopener,noreferrer,width=800,height=900')
    if (!win) return
    const html = `
      <!doctype html>
      <html>
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <title>Pagamento PIX</title>
          <style>
            body { font-family: Arial, sans-serif; padding: 24px; color: #111; }
            .wrap { max-width: 520px; margin: 0 auto; }
            h1 { font-size: 18px; margin: 0 0 8px; }
            p { font-size: 12px; color: #444; margin: 0 0 16px; }
            .qr { display: flex; justify-content: center; margin: 16px 0; }
            img { width: 260px; height: 260px; border: 1px solid #e5e7eb; border-radius: 12px; }
            .label { font-size: 11px; font-weight: 700; color: #555; margin: 12px 0 6px; text-transform: uppercase; letter-spacing: .04em; }
            .code { font-size: 11px; background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 12px; padding: 12px; word-break: break-all; white-space: pre-wrap; }
            .link { font-size: 11px; margin-top: 10px; color: #111; word-break: break-all; }
            .footer { margin-top: 18px; font-size: 10px; color: #666; }
          </style>
        </head>
        <body>
          <div class="wrap">
            <h1>Pagamento via PIX</h1>
            <p>Escaneie o QR Code ou utilize o PIX Copia e Cola.</p>
            ${qrBase64 ? `<div class="qr"><img src="data:image/png;base64,${qrBase64}" alt="QR Code PIX" /></div>` : ''}
            ${qrCode ? `<div class="label">PIX Copia e Cola</div><div class="code">${qrCode}</div>` : ''}
            ${ticketUrl ? `<div class="link">Link: ${ticketUrl}</div>` : ''}
            <div class="footer">Gerado pelo SistemaMix</div>
          </div>
          <script>
            setTimeout(() => { window.print(); }, 200);
          </script>
        </body>
      </html>
    `
    win.document.open()
    win.document.write(html)
    win.document.close()
  }

  const openPaymentForInvoice = async (inv) => {
    if (!inv?.id) return
    setError('')
    setPayingId(inv.id)
    try {
      const pm = String(inv.paymentMethod || '').toUpperCase()
      const provider = String(inv.paymentProvider || '').toLowerCase()
      const existingQr = inv.pixQrCodeBase64 || inv.qrCodeBase64 || ''
      const existingCode = inv.pixCopyPaste || inv.qrCode || ''
      const existingTicket = inv.ticketUrl || inv.paymentUrl || ''

      if (provider === 'mercadopago' && (existingQr || existingCode) && isPixValid(inv)) {
        setPixModal({ open: true, invoiceId: inv.id, loading: false, error: '', qrBase64: existingQr, qrCode: existingCode, ticketUrl: existingTicket })
        return
      }

      if (pm === 'PIX') {
        setPixModal({ open: true, invoiceId: inv.id, loading: false, error: '', qrBase64: '', qrCode: '', ticketUrl: existingTicket })
        await generatePixForInvoice(inv.id)
        return
      }

      let url = inv.paymentUrl || ''
      if (!url) {
        const res = await requestInfinitePayCheckout(inv.id)
        url = res?.paymentUrl || ''
      }
      if (!url) throw new Error('Link de pagamento indisponível.')
      window.open(url, '_blank', 'noopener,noreferrer')
    } catch (e) {
      const msg = String(e?.message || e || 'Erro ao abrir pagamento')
      if (msg.includes('CORS') || msg.includes('Failed to fetch') || msg.includes('cloudfunctions.net') || msg.includes('404')) {
        setError('Pagamento PIX indisponível no momento. Publicar a Cloud Function mpCreatePixForInvoice e configurar o segredo MERCADOPAGO_ACCESS_TOKEN no Firebase.')
      } else {
        setError(msg)
      }
    } finally {
      setPayingId('')
    }
  }

  const handleChoosePlan = async (plan) => {
    if (!ownerId) return
    setSaving(true)
    setError('')
    try {
      await upsertPlan(ownerId, plan)
      await updateUser(ownerId, { trial: false, trialValidUntil: null })
      setChoosePlanOpen(false)
    } catch (e) {
      setError('Erro ao salvar plano')
    } finally {
      setSaving(false)
    }
  }

  const [firstInvoiceMethod] = useState('PIX')
  const needsFirstInvoice = false

  const runBatchGeneration = async () => {
    setSaving(true)
    setError('')
    try {
      const res = await generateInvoicesBatch({})
      setBatchLog({ open: true, text: `Geradas: ${res.generated}` })
    } catch (e) {
      console.error('generateInvoicesBatch error:', e)
      setError(`Erro ao gerar faturas automaticamente: ${e?.message || 'sem detalhes'}`)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="rounded-2xl bg-gradient-to-br from-slate-900 to-slate-800 p-6 text-white shadow-lg">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-2xl font-bold">Assinatura</div>
            <div className="text-sm text-slate-300 mt-1">Escolha o melhor plano para seu negócio</div>
          </div>
          {onBack && (
            <button onClick={onBack} className="px-3 py-2 rounded bg-white/10 hover:bg-white/20 text-sm">
              Voltar
            </button>
          )}
        </div>
        {isExempt ? (
          <div className="mt-4 flex items-center gap-2.5 px-4 py-2.5 rounded-xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-sm">
            <span className="font-bold">🛡️ Loja Isenta:</span>
            <span>Esta loja possui isenção permanente de mensalidade concedida pelo administrador. Não há cobranças pendentes.</span>
          </div>
        ) : sub?.planName && (
          <div className="mt-4 inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-white/10 text-sm">
            <span>Plano atual:</span>
            <span className="font-semibold">{sub.planName}</span>
            {sub?.billingCycle && <span className="uppercase text-xs px-2 py-0.5 rounded bg-white/10">{sub.billingCycle === 'monthly' ? 'Mensal' : sub.billingCycle === 'semiannual' ? 'Semestral' : 'Anual'}</span>}
            {sub?.price && <span className="font-semibold">R$ {Number(sub.price).toFixed(2)}</span>}
          </div>
        )}
      </div>

      <div className="flex items-center justify-between">
        <div className="text-lg font-semibold text-gray-800">Planos 2026</div>
        <div className="relative">
          <button
            type="button"
            onClick={() => setOptionsOpen(v => !v)}
            className="px-3 py-2 rounded border text-sm text-gray-700 border-gray-300 hover:bg-gray-50"
          >
            Opções
          </button>
          {optionsOpen && (
            <div className="absolute right-0 mt-2 w-40 bg-white border border-gray-200 rounded-md shadow-lg z-10">
              <button
                className="w-full px-4 py-2 text-sm text-gray-700 hover:bg-gray-50 text-left"
                onClick={() => { setChoosePlanOpen(true); setOptionsOpen(false) }}
              >
                Trocar plano
              </button>
            </div>
          )}
        </div>
      </div>

      {(!sub?.planId || choosePlanOpen) && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {PLANS.length === 0 && (
            <div className="md:col-span-3 rounded-2xl border border-dashed border-gray-200 dark:border-gray-700 p-8 text-center text-sm text-gray-500 dark:text-gray-400">
              Nenhum plano disponível no momento. Entre em contato com o suporte.
            </div>
          )}
          {PLANS.map(p => (
            <div
              key={p.id}
              className={`rounded-2xl border p-6 bg-white dark:bg-gray-800 shadow-sm hover:shadow-md transition-all ${
                p.highlight
                  ? 'border-blue-500 ring-1 ring-blue-500/20'
                  : 'border-gray-100 dark:border-gray-700'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="text-lg font-bold text-gray-900 dark:text-white">{p.name}</div>
                {p.highlight && (
                  <span className="shrink-0 px-2 py-1 rounded text-xs bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400">{p.badge || 'Recomendado'}</span>
                )}
              </div>
              {p.description && (
                <div className="mt-1 text-sm text-gray-500 dark:text-gray-400">{p.description}</div>
              )}
              <div className="mt-4 grid grid-cols-1 gap-3">
                {p.cycles.map(cycle => (
                  <button
                    key={cycle.id}
                    type="button"
                    disabled={saving}
                    onClick={() => handleChoosePlan({
                      id: p.id,
                      name: p.name,
                      price: cycle.price,
                      billingCycle: cycle.id,
                      graceDays: p.graceDays
                    })}
                    className="flex items-center justify-between px-4 py-3 rounded-lg border text-sm transition-colors bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700/50"
                  >
                    <span>{cycle.label}</span>
                    <span className="font-semibold">R$ {Number(cycle.price || 0).toFixed(2)}</span>
                  </button>
                ))}
              </div>
              <div className="mt-3 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900/50 p-4 space-y-2">
                {p.details.map((t, idx) => (
                  <div key={idx} className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
                    <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4 text-green-600 dark:text-green-500 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7"/>
                    </svg>
                    <span>{t}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="rounded-2xl bg-white dark:bg-gray-800 p-6 shadow border border-gray-100 dark:border-gray-700">
          <div className="text-base font-semibold text-gray-800 dark:text-white">Status atual</div>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <span className={`px-3 py-1 rounded-full text-xs font-medium ${statusLabel.className}`}>
              {statusLabel.text}
            </span>
            <span className="text-sm text-gray-600 dark:text-gray-400">
              Plano: {sub?.planName || '—'}
              {sub?.billingCycle ? ` • ${sub.billingCycle === 'monthly' ? 'Mensal' : sub.billingCycle === 'semiannual' ? 'Semestral' : 'Anual'}` : ''}
              {sub?.price ? ` • R$ ${Number(sub.price).toFixed(2)}` : ''}
            </span>
            <span className="text-sm text-gray-600 dark:text-gray-400">Próx. vencimento: {formatDate(sub?.nextDueDate)}</span>
            {sub?.trialEnd && (
              <span className="text-sm text-blue-700 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/20 px-2 py-1 rounded">
                Teste expira em: {formatDate(sub.trialEnd)}
              </span>
            )}
          </div>
          {error && <div className="mt-3 text-sm text-red-600 dark:text-red-400">{error}</div>}
        </div>

        <div className="rounded-2xl bg-white dark:bg-gray-800 p-6 shadow border border-gray-100 dark:border-gray-700">
          <div className="text-base font-semibold text-gray-800 dark:text-white">Fatura</div>
          <div className="mt-3 flex items-center gap-3">
            <span className={`px-3 py-1 rounded-full text-xs font-medium ${invoiceTopStatus.className}`}>
              {invoiceTopStatus.text}
            </span>
            {primaryInvoice ? (
              <span className="text-sm text-gray-600 dark:text-gray-400">Vencimento: {formatDate(primaryInvoice.dueDate)}</span>
            ) : (
              <span className="text-sm text-gray-600 dark:text-gray-400">Nenhuma fatura pendente.</span>
            )}
          </div>
          {primaryInvoice ? (
            <div className="mt-2 text-sm text-gray-700 dark:text-gray-300">
              Valor: <span className="font-semibold">R$ {Number(primaryInvoice.amount || 0).toFixed(2)}</span>
            </div>
          ) : null}
          <div className="mt-4 flex flex-col sm:flex-row gap-2">
            {primaryInvoice ? (
              <button
                type="button"
                onClick={() => openPaymentForInvoice(primaryInvoice)}
                disabled={!!payingId}
                className="px-3 py-2 rounded bg-blue-600 text-white text-sm hover:bg-blue-700 disabled:opacity-60"
              >
                {payingId === primaryInvoice.id ? 'Abrindo...' : 'Pagar'}
              </button>
            ) : null}
          </div>
          <div className="mt-4 pt-4 border-t dark:border-gray-700">
            <div className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide">Próxima</div>
            {nextInvoice ? (
              <div className="mt-2 flex items-center justify-between gap-3">
                <div className="text-sm text-gray-700 dark:text-gray-300">
                  {formatDate(nextInvoice.dueDate)} • R$ {Number(nextInvoice.amount || 0).toFixed(2)}
                </div>
                <span className={`px-2 py-1 rounded text-xs ${
                  invoiceComputedStatus(nextInvoice) === 'paid'
                    ? 'bg-green-100 dark:bg-green-900/20 text-green-700 dark:text-green-400'
                    : invoiceComputedStatus(nextInvoice) === 'overdue'
                      ? 'bg-amber-100 dark:bg-amber-900/20 text-amber-700 dark:text-amber-400'
                      : 'bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300'
                }`}>
                  {invoiceComputedStatus(nextInvoice) === 'paid' ? 'Em dia' : invoiceComputedStatus(nextInvoice) === 'overdue' ? 'Em atraso' : 'Pendente'}
                </span>
              </div>
            ) : (
              <div className="mt-2 text-sm text-gray-600 dark:text-gray-400">Próxima fatura ainda não gerada.</div>
            )}
          </div>
        </div>

        {needsFirstInvoice ? null : null}
      </div>

      <div className="rounded-2xl bg-white dark:bg-gray-800 p-6 shadow border border-gray-100 dark:border-gray-700">
        <div className="flex items-center justify-between">
          <div className="text-base font-semibold text-gray-800 dark:text-white">Faturas</div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={runBatchGeneration}
              className="px-3 py-2 rounded bg-gray-900 dark:bg-gray-700 text-white text-sm hover:bg-black dark:hover:bg-gray-600 disabled:opacity-60"
            >
              Gerar automaticamente
            </button>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <select
            value={filters.status}
            onChange={e => setFilters(prev => ({ ...prev, status: e.target.value }))}
            className="px-3 py-2 border rounded text-sm bg-white dark:bg-gray-800 border-gray-300 dark:border-gray-700 text-gray-700 dark:text-gray-200"
          >
            <option value="all">Todos</option>
            <option value="pending">Pendentes</option>
            <option value="overdue">Em atraso</option>
            <option value="paid">Pagas</option>
          </select>
          <input
            type="date"
            value={filters.start}
            onChange={e => setFilters(prev => ({ ...prev, start: e.target.value }))}
            className="px-3 py-2 border rounded text-sm bg-white dark:bg-gray-800 border-gray-300 dark:border-gray-700 text-gray-700 dark:text-gray-200"
            placeholder="Início"
          />
          <input
            type="date"
            value={filters.end}
            onChange={e => setFilters(prev => ({ ...prev, end: e.target.value }))}
            className="px-3 py-2 border rounded text-sm bg-white dark:bg-gray-800 border-gray-300 dark:border-gray-700 text-gray-700 dark:text-gray-200"
            placeholder="Fim"
          />
          <input
            type="text"
            value={filters.search}
            onChange={e => setFilters(prev => ({ ...prev, search: e.target.value }))}
            className="px-3 py-2 border rounded text-sm bg-white dark:bg-gray-800 border-gray-300 dark:border-gray-700 text-gray-700 dark:text-gray-200"
            placeholder="Buscar cliente/descrição"
          />
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead>
              <tr className="text-left text-gray-600 dark:text-gray-400">
                <th className="px-3 py-2">Nº</th>
                <th className="px-3 py-2">Cliente</th>
                <th className="px-3 py-2 text-right">Valor</th>
                <th className="px-3 py-2">Vencimento</th>
                <th className="px-3 py-2">Dias em atraso</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
              {invoices
                .filter(i => {
                  const due = parseDate(i?.dueDate)
                  if (!due || due.getFullYear() < 2000) return false
                  const st = invoiceComputedStatus(i)
                  if (filters.status !== 'all' && st !== filters.status) return false
                  if (filters.start) {
                    const s = new Date(filters.start + 'T00:00:00')
                    const d = parseDate(i.dueDate)
                    if (!d || d < s) return false
                  }
                  if (filters.end) {
                    const e = new Date(filters.end + 'T23:59:59')
                    const d = parseDate(i.dueDate)
                    if (!d || d > e) return false
                  }
                  if (filters.search) {
                    const s = filters.search.toLowerCase()
                    const name = (i.clientName || '').toLowerCase()
                    const desc = (i.description || '').toLowerCase()
                    if (!(name.includes(s) || desc.includes(s))) return false
                  }
                  return true
                })
                .sort((a, b) => {
                  const da = parseDate(a.dueDate)?.getTime() || 0
                  const db = parseDate(b.dueDate)?.getTime() || 0
                  return da - db
                })
                .map(i => (
                  <tr key={i.id} className="hover:bg-gray-50/50 dark:hover:bg-gray-700/30 transition-colors">
                    <td className="px-3 py-2 dark:text-gray-300">{i.number || '-'}</td>
                    <td className="px-3 py-2 dark:text-gray-300">{i.clientName || 'Assinatura'}</td>
                    <td className="px-3 py-2 text-right dark:text-gray-300 font-medium">R$ {Number(i.amount||0).toFixed(2)}</td>
                    <td className="px-3 py-2 dark:text-gray-300">{formatDate(i.dueDate)}</td>
                    <td className="px-3 py-2 dark:text-gray-300">{invoiceComputedStatus(i)==='overdue' ? daysOverdue(i.dueDate) : 0}</td>
                    <td className="px-3 py-2">
                      <span className={`px-2 py-1 rounded text-xs font-medium ${
                        invoiceComputedStatus(i)==='paid' 
                          ? 'bg-green-100 dark:bg-green-900/20 text-green-700 dark:text-green-400' 
                          : invoiceComputedStatus(i)==='overdue' 
                            ? 'bg-amber-100 dark:bg-amber-900/20 text-amber-700 dark:text-amber-400' 
                            : 'bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300'
                      }`}>
                        {invoiceComputedStatus(i)==='paid' ? 'Paga' : invoiceComputedStatus(i)==='overdue' ? 'Em atraso' : 'Pendente'}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right">
                      {invoiceComputedStatus(i)==='paid' ? (
                        <button type="button" disabled className="px-3 py-1.5 rounded border border-gray-200 dark:border-gray-700 text-xs text-gray-400 dark:text-gray-500">
                          Pago
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => openPaymentForInvoice(i)}
                          disabled={!!payingId}
                          className="px-3 py-1.5 rounded border border-gray-300 dark:border-gray-600 text-xs text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-60"
                        >
                          {payingId === i.id ? 'Abrindo...' : 'Pagar'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              {invoices.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-3 py-4 text-gray-600 dark:text-gray-400">Nenhuma fatura encontrada.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {batchLog.open && (
          <div className="mt-3 text-xs text-gray-600 dark:text-gray-400">Resultado: {batchLog.text}</div>
        )}
      </div>

      {pixModal.open && (
        <div className="fixed inset-0 z-[300] bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl overflow-hidden">
            <div className="p-5 border-b flex items-center justify-between">
              <div>
                <div className="text-lg font-bold text-gray-900">Pagamento via PIX</div>
                <div className="text-xs text-gray-500 mt-1">Copie o código ou escaneie o QR Code.</div>
              </div>
              <button
                type="button"
                className="p-2 rounded-full hover:bg-gray-100 text-gray-600"
                onClick={() => {
                  if (autoSyncIntervalRef.current) {
                    clearInterval(autoSyncIntervalRef.current)
                    autoSyncIntervalRef.current = null
                  }
                  if (autoCloseTimeoutRef.current) {
                    clearTimeout(autoCloseTimeoutRef.current)
                    autoCloseTimeoutRef.current = null
                  }
                  setPixPaidBanner(false)
                  setPixModal({ open: false, invoiceId: '', loading: false, error: '', qrBase64: '', qrCode: '', ticketUrl: '' })
                }}
              >
                ×
              </button>
            </div>

            <div className="p-5 space-y-4">
              {pixPaidBanner && (
                <div className="rounded-xl border border-green-200 bg-green-50 p-3 text-sm text-green-800 font-semibold">
                  Pago
                </div>
              )}

              {!pixModal.qrBase64 && !pixModal.qrCode && (
                <div className="rounded-xl border bg-gray-50 p-4 text-sm text-gray-700">
                  <div className="font-semibold text-gray-900">Gerar PIX</div>
                  <div className="text-xs text-gray-600 mt-1">
                    Se a integração ainda não estiver publicada, o QR Code não será gerado. Você pode publicar a function e tentar novamente.
                  </div>
                  {pixModal.error ? (
                    <div className="mt-3 text-xs text-red-600 font-semibold">{pixModal.error}</div>
                  ) : null}
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      disabled={pixModal.loading}
                      className="px-3 py-2 rounded-xl bg-blue-600 text-white text-sm hover:bg-blue-700 disabled:opacity-60"
                      onClick={() => generatePixForInvoice(pixModal.invoiceId)}
                    >
                      {pixModal.loading ? 'Gerando...' : 'Gerar QR Code'}
                    </button>
                    {pixModal.ticketUrl ? (
                      <button
                        type="button"
                        className="px-3 py-2 rounded-xl border text-sm hover:bg-gray-50"
                        onClick={() => window.open(pixModal.ticketUrl, '_blank', 'noopener,noreferrer')}
                      >
                        Abrir link
                      </button>
                    ) : null}
                  </div>
                </div>
              )}

              {pixModal.qrBase64 ? (
                <div className="flex items-center justify-center">
                  <img
                    alt="QR Code PIX"
                    className="w-56 h-56 rounded-xl border"
                    src={`data:image/png;base64,${pixModal.qrBase64}`}
                  />
                </div>
              ) : null}

              {pixModal.qrCode ? (
                <div>
                  <div className="flex items-center justify-between gap-3 mb-2">
                    <div className="text-xs font-semibold text-gray-600">PIX Copia e Cola</div>
                    <div className="flex items-center gap-2 text-[11px] text-gray-500 font-semibold">
                      <span className={`inline-block w-3 h-3 rounded-full border-2 border-gray-300 ${syncingPayment ? 'border-t-blue-600' : 'border-t-gray-500'} animate-spin`}></span>
                      <span>{syncingPayment ? 'Verificando pagamento...' : 'Aguardando pagamento...'}</span>
                    </div>
                  </div>
                  <div className="p-3 rounded-xl border bg-gray-50 text-xs text-gray-700 break-all">
                    {pixModal.qrCode}
                  </div>
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      className="px-3 py-2 rounded-xl bg-gray-900 text-white text-sm hover:bg-black"
                      onClick={async () => {
                        try { await navigator.clipboard.writeText(pixModal.qrCode) } catch {}
                      }}
                    >
                      Copiar código
                    </button>
                    <button
                      type="button"
                      className="px-3 py-2 rounded-xl border text-sm hover:bg-gray-50"
                      onClick={printPix}
                    >
                      Imprimir
                    </button>
                    {pixModal.ticketUrl ? (
                      <button
                        type="button"
                        className="px-3 py-2 rounded-xl border text-sm hover:bg-gray-50"
                        onClick={() => window.open(pixModal.ticketUrl, '_blank', 'noopener,noreferrer')}
                      >
                        Abrir link
                      </button>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
