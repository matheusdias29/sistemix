import React, { useEffect, useState } from 'react'
import {
  CreditCard,
  Save,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  Eye,
  EyeOff,
  ExternalLink,
  Info,
  ShieldCheck,
  Zap,
} from 'lucide-react'
import {
  listenPaymentSettings,
  savePaymentSettings,
  DEFAULT_PAYMENT_SETTINGS,
} from '../../services/paymentSettings'

export default function AdminPayments() {
  const [form, setForm] = useState(DEFAULT_PAYMENT_SETTINGS)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [showToken, setShowToken] = useState(false)
  const [showSecret, setShowSecret] = useState(false)

  useEffect(() => {
    const unsub = listenPaymentSettings((data) => {
      setForm({ ...DEFAULT_PAYMENT_SETTINGS, ...data })
      setLoading(false)
    })
    return unsub
  }, [])

  const set = (patch) => {
    setForm((f) => ({ ...f, ...patch }))
    setSuccess('')
    setError('')
  }

  const handleSave = async () => {
    setError('')
    setSuccess('')

    try {
      setSaving(true)
      await savePaymentSettings({
        provider: 'mercadopago',
        mpAccessToken: form.mpAccessToken?.trim() || '',
        mpPublicKey: form.mpPublicKey?.trim() || '',
        mpWebhookSecret: form.mpWebhookSecret?.trim() || '',
        mpStatementDescriptor: form.mpStatementDescriptor?.trim() || 'SISTEMIX',
      })
      setSuccess('Configuração do Mercado Pago salva com sucesso! Cobranças das mensalidades sincronizadas.')
    } catch (e) {
      setError(e?.message || 'Não foi possível salvar a configuração.')
    } finally {
      setSaving(false)
    }
  }

  const inputCls =
    'w-full rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-3 py-2.5 text-sm text-gray-900 dark:text-gray-100 placeholder:text-gray-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20'
  const labelCls = 'mb-1.5 block text-xs font-semibold text-gray-700 dark:text-gray-300'

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 p-2.5 text-white shadow-lg shadow-blue-500/20">
            <CreditCard size={22} />
          </div>
          <div>
            <h1 className="text-xl font-bold text-gray-900 dark:text-white">Pagamentos & Cobrança (Sistemix)</h1>
            <p className="text-sm text-gray-500 dark:text-gray-400">
              Gateway Mercado Pago exclusivo para cobrança das mensalidades dos clientes da Sistemix.
            </p>
          </div>
        </div>
      </div>

      {/* Status callout informativo */}
      <div className="flex items-start gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800 dark:border-blue-900/50 dark:bg-blue-950/40 dark:text-blue-200">
        <ShieldCheck size={18} className="mt-0.5 shrink-0 text-blue-600 dark:text-blue-400" />
        <div className="space-y-1">
          <p className="font-semibold">Exclusivo para Mensalidades da Sistemix</p>
          <p className="text-xs text-blue-700 dark:text-blue-300">
            Este gateway é utilizado <strong>exclusivamente pela Sistemix</strong> para emitir cobranças (PIX e cartão) aos lojistas cadastrados na plataforma. Os clientes das lojas não têm acesso a essas credenciais.
          </p>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-12 text-gray-500">
          <Loader2 className="mr-2 h-5 w-5 animate-spin text-blue-600" />
          <span>Carregando configurações...</span>
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            handleSave()
          }}
          className="space-y-5"
        >
          {error && (
            <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
              <AlertTriangle size={16} className="shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {success && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300">
              <CheckCircle2 size={16} className="shrink-0" />
              <span>{success}</span>
            </div>
          )}

          <div className="space-y-5 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-800 dark:bg-gray-900">
            {/* Provider badge */}
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="rounded-lg bg-blue-100 px-2.5 py-1 text-xs font-bold text-blue-700 dark:bg-blue-500/15 dark:text-blue-300">
                  Mercado Pago
                </span>
                <span className="text-xs text-gray-500 dark:text-gray-400">Gateway Oficial Ativo</span>
              </div>
              <a
                href="https://www.mercadopago.com.br/developers/panel/app"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-xs text-blue-600 hover:text-blue-700 dark:text-blue-400"
              >
                Painel do Desenvolvedor MP <ExternalLink size={12} />
              </a>
            </div>

            {/* Access Token */}
            <div>
              <label className={labelCls} htmlFor="mp-token">
                Access Token (Produção)
              </label>
              <div className="relative">
                <input
                  id="mp-token"
                  type={showToken ? 'text' : 'password'}
                  className={`${inputCls} pr-10 font-mono text-xs`}
                  value={form.mpAccessToken || ''}
                  onChange={(e) => set({ mpAccessToken: e.target.value })}
                  placeholder="APP_USR-..."
                />
                <button
                  type="button"
                  onClick={() => setShowToken((s) => !s)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
                  tabIndex={-1}
                >
                  {showToken ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
              <p className="mt-1.5 text-xs text-gray-500 dark:text-gray-400">
                Token de acesso da sua aplicação no Mercado Pago para gerar cobranças PIX automáticas.
              </p>
            </div>

            {/* Public Key */}
            <div>
              <label className={labelCls} htmlFor="mp-public-key">
                Public Key
              </label>
              <input
                id="mp-public-key"
                className={`${inputCls} font-mono text-xs`}
                value={form.mpPublicKey || ''}
                onChange={(e) => set({ mpPublicKey: e.target.value })}
                placeholder="APP_USR-..."
              />
              <p className="mt-1.5 text-xs text-gray-500 dark:text-gray-400">
                Chave pública para inicialização de componentes seguros no checkout.
              </p>
            </div>

            {/* Webhook Secret */}
            <div>
              <label className={labelCls} htmlFor="mp-secret">
                Webhook Secret (Assinatura X-Signature)
              </label>
              <div className="relative">
                <input
                  id="mp-secret"
                  type={showSecret ? 'text' : 'password'}
                  className={`${inputCls} pr-10 font-mono text-xs`}
                  value={form.mpWebhookSecret || ''}
                  onChange={(e) => set({ mpWebhookSecret: e.target.value })}
                  placeholder="Chave secreta de validação do webhook..."
                />
                <button
                  type="button"
                  onClick={() => setShowSecret((s) => !s)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
                  tabIndex={-1}
                >
                  {showSecret ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
              <p className="mt-1.5 text-xs text-gray-500 dark:text-gray-400">
                Utilizado para verificar a autenticidade das notificações de pagamento de assinaturas recebidas.
              </p>
            </div>

            {/* Statement Descriptor */}
            <div>
              <label className={labelCls} htmlFor="mp-descriptor">
                Nome na Fatura (Statement Descriptor)
              </label>
              <input
                id="mp-descriptor"
                className={inputCls}
                maxLength={13}
                value={form.mpStatementDescriptor || ''}
                onChange={(e) => set({ mpStatementDescriptor: e.target.value })}
                placeholder="SISTEMIX"
              />
              <p className="mt-1.5 text-xs text-gray-500 dark:text-gray-400">
                Texto que aparecerá na fatura do cartão do lojista (máximo 13 caracteres).
              </p>
            </div>
          </div>

          {/* Footer Actions */}
          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-blue-500/20 hover:bg-blue-700 disabled:opacity-50 transition-all cursor-pointer"
            >
              {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
              <span>{saving ? 'Salvando...' : 'Salvar Configuração'}</span>
            </button>
          </div>
        </form>
      )}
    </div>
  )
}
