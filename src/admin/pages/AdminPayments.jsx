import React, { useEffect, useState } from 'react'
import {
  CreditCard, Save, Loader2, CheckCircle2, AlertTriangle, Eye, EyeOff,
  ExternalLink, Info,
} from 'lucide-react'
import {
  listenPaymentSettings,
  savePaymentSettings,
  DEFAULT_PAYMENT_SETTINGS,
} from '../../services/paymentSettings'

const emptyState = {
  ...DEFAULT_PAYMENT_SETTINGS,
  infinitepayApiKey: '',
}

export default function AdminPayments() {
  const [form, setForm] = useState(emptyState)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [showToken, setShowToken] = useState(false)

  useEffect(() => {
    const unsub = listenPaymentSettings((data) => {
      setForm({ ...emptyState, ...data })
      setLoading(false)
    })
    return unsub
  }, [])

  const set = (patch) => {
    setForm(f => ({ ...f, ...patch }))
    setSuccess('')
    setError('')
  }

  const handleSave = async () => {
    setError('')
    setSuccess('')
    const handle = form.infinitepayHandle?.trim()
    const endpoint = form.infinitepayCheckoutUrl?.trim()
    if (!handle) return setError('Informe o handle da loja no InfinitePay.')
    if (!endpoint) return setError('Informe a URL do checkout InfinitePay.')
    if (endpoint && !/^https?:\/\//i.test(endpoint)) return setError('A URL do checkout deve começar com https://')
    setSaving(true)
    try {
      await savePaymentSettings({
        provider: 'infinitepay',
        infinitepayHandle: handle,
        infinitepayCheckoutUrl: endpoint,
        infinitepayApiKey: form.infinitepayApiKey?.trim() || '',
        infinitepayRedirectUrl: form.infinitepayRedirectUrl?.trim() || '',
        infinitepayWebhookUrl: form.infinitepayWebhookUrl?.trim() || '',
      })
      setSuccess('Configuração salva com sucesso. O checkout já usa os novos valores.')
    } catch (e) {
      setError(e?.message || 'Não foi possível salvar a configuração.')
    } finally {
      setSaving(false)
    }
  }

  const inputCls = 'w-full rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-3 py-2.5 text-sm text-gray-900 dark:text-gray-100 placeholder:text-gray-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20'
  const labelCls = 'mb-1.5 block text-xs font-semibold text-gray-600 dark:text-gray-300'

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="rounded-xl bg-gradient-to-br from-violet-500 to-purple-600 p-2.5 text-white shadow-lg shadow-purple-500/20">
            <CreditCard size={22} />
          </div>
          <div>
            <h1 className="text-xl font-bold text-gray-900 dark:text-white">Pagamentos</h1>
            <p className="text-sm text-gray-500 dark:text-gray-400">
              Configuração do gateway de pagamento usado no checkout das assinaturas.
            </p>
          </div>
        </div>
      </div>

      {/* Status callout */}
      <div className="flex items-start gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-300">
        <Info size={18} className="mt-0.5 shrink-0" />
        <div>
          Estes valores substituem as variáveis de ambiente do deploy e são lidos em tempo real pelo checkout,
          sem precisar redesployar. Se um campo ficar vazio, o sistema usa o valor padrão/variação de ambiente.
        </div>
      </div>

      {loading && (
        <div className="flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm text-gray-500 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-400">
          <Loader2 size={16} className="animate-spin" /> Carregando configuração...
        </div>
      )}

      {!loading && (
        <>
          {error && (
            <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
              <AlertTriangle size={16} /> {error}
            </div>
          )}
          {success && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">
              <CheckCircle2 size={16} /> {success}
            </div>
          )}

          <div className="space-y-5 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-800 dark:bg-gray-900">
            {/* Provider badge */}
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="rounded-lg bg-purple-100 px-2.5 py-1 text-xs font-bold text-purple-700 dark:bg-purple-500/15 dark:text-purple-300">
                  InfinitePay
                </span>
                <span className="text-xs text-gray-500 dark:text-gray-400">Gateway ativo</span>
              </div>
            </div>

            {/* Handle */}
            <div>
              <label className={labelCls} htmlFor="inf-handle">Handle da loja (InfinitePay)</label>
              <input
                id="inf-handle"
                className={inputCls}
                value={form.infinitepayHandle || ''}
                onChange={e => set({ infinitepayHandle: e.target.value })}
                placeholder="ex.: sistemix-comercio"
              />
              <p className="mt-1.5 text-xs text-gray-500 dark:text-gray-400">
                Identificador da sua conta no InfinitePay, enviado como <code className="rounded bg-gray-100 px-1 dark:bg-gray-800">handle</code> no checkout.
              </p>
            </div>

            {/* Checkout URL */}
            <div>
              <label className={labelCls} htmlFor="inf-checkout">URL do checkout (API)</label>
              <input
                id="inf-checkout"
                className={inputCls}
                value={form.infinitepayCheckoutUrl || ''}
                onChange={e => set({ infinitepayCheckoutUrl: e.target.value })}
                placeholder="https://api.infinitepay.io/checkout"
              />
              <p className="mt-1.5 text-xs text-gray-500 dark:text-gray-400">
                Endpoint chamado pelo sistema para gerar o link de pagamento. Era <code className="rounded bg-gray-100 px-1 dark:bg-gray-800">VITE_INFINITEPAY_CHECKOUT_URL</code>.
              </p>
            </div>

            {/* API Key / Token */}
            <div>
              <label className={labelCls} htmlFor="inf-token">Token de acesso (API key)</label>
              <div className="relative">
                <input
                  id="inf-token"
                  type={showToken ? 'text' : 'password'}
                  className={inputCls + ' pr-10 font-mono'}
                  value={form.infinitepayApiKey || ''}
                  onChange={e => set({ infinitepayApiKey: e.target.value })}
                  placeholder="cole aqui o token gerado no painel do InfinitePay"
                  autoComplete="off"
                />
                <button
                  type="button"
                  onClick={() => setShowToken(s => !s)}
                  className="absolute inset-y-0 right-0 flex items-center px-3 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
                  aria-label={showToken ? 'Ocultar token' : 'Mostrar token'}
                >
                  {showToken ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
              <p className="mt-1.5 text-xs text-gray-500 dark:text-gray-400">
                Enviado no header <code className="rounded bg-gray-100 px-1 dark:bg-gray-800">Authorization: Bearer …</code>. Opcional dependendo da sua integração InfinitePay.
              </p>
            </div>

            {/* Redirect URL */}
            <div>
              <label className={labelCls} htmlFor="inf-redirect">URL de retorno (redirect)</label>
              <input
                id="inf-redirect"
                className={inputCls}
                value={form.infinitepayRedirectUrl || ''}
                onChange={e => set({ infinitepayRedirectUrl: e.target.value })}
                placeholder="https://sistemixcomercio.app.br/"
              />
            </div>

            {/* Webhook URL */}
            <div>
              <label className={labelCls} htmlFor="inf-webhook">URL de webhook (notificações)</label>
              <input
                id="inf-webhook"
                className={inputCls}
                value={form.infinitepayWebhookUrl || ''}
                onChange={e => set({ infinitepayWebhookUrl: e.target.value })}
                placeholder="https://sistemixcomercio.app.br/"
              />
            </div>

            {/* Save */}
            <div className="flex items-center justify-end gap-3 border-t border-gray-200 pt-4 dark:border-gray-800">
              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                {saving ? 'Salvando...' : 'Salvar configuração'}
              </button>
            </div>
          </div>

          <p className="flex items-center gap-1.5 text-xs text-gray-400 dark:text-gray-500">
            <ExternalLink size={12} />
            Gere o token no painel do InfinitePay, em Integrações → API.
          </p>
        </>
      )}
    </div>
  )
}
