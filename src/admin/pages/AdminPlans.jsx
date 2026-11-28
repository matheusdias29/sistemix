import React, { useEffect, useMemo, useState } from 'react'
import {
  Plus, Pencil, Copy, Trash2, Eye, EyeOff, Star, Check, X, Users, Clock,
  Layers, CheckCircle2, AlertTriangle, Sparkles, DownloadCloud, GripVertical, Loader2, Search,
} from 'lucide-react'
import {
  listenPlans, savePlan, deletePlan, duplicatePlan, setPlanActive, seedDefaultPlans,
  validatePlan, CYCLE_OPTIONS, cycleLabel,
} from '../../services/plans'
import { listenAllSubscriptions } from '../../services/subscriptions'
import { listenUsers } from '../../services/users'

const fmtBRL = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

const emptyPlan = (order = 0) => ({
  name: '',
  description: '',
  cycles: CYCLE_OPTIONS.map(c => ({ id: c.id, label: c.label, price: '', enabled: c.id === 'monthly' })),
  graceDays: 3,
  maxUsers: 3,
  features: [],
  highlight: false,
  badge: '',
  order,
  active: true,
})

function StatCard({ icon: Icon, label, value, hint, tone = 'blue' }) {
  const tones = {
    blue: 'from-blue-500/15 to-blue-500/5 text-blue-600 dark:text-blue-400',
    green: 'from-emerald-500/15 to-emerald-500/5 text-emerald-600 dark:text-emerald-400',
    violet: 'from-violet-500/15 to-violet-500/5 text-violet-600 dark:text-violet-400',
    amber: 'from-amber-500/15 to-amber-500/5 text-amber-600 dark:text-amber-400',
  }
  return (
    <div className="rounded-2xl border border-gray-200/80 dark:border-gray-800 bg-white dark:bg-gray-900 p-4 sm:p-5 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">{label}</div>
          <div className="mt-1.5 text-2xl font-bold text-gray-900 dark:text-white truncate">{value}</div>
          {hint && <div className="mt-1 text-xs text-gray-500 dark:text-gray-400 truncate">{hint}</div>}
        </div>
        <div className={`h-11 w-11 shrink-0 rounded-xl bg-gradient-to-br flex items-center justify-center ${tones[tone]}`}>
          <Icon size={20} />
        </div>
      </div>
    </div>
  )
}

function Toggle({ checked, onChange, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
        checked ? 'bg-blue-600' : 'bg-gray-300 dark:bg-gray-700'
      }`}
    >
      <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transform transition-transform ${checked ? 'translate-x-5' : 'translate-x-0.5'}`} />
    </button>
  )
}

function PlanCard({ plan, subscribers, onEdit, onDuplicate, onDelete, onToggleActive }) {
  const enabledCycles = plan.cycles.filter(c => c.enabled)
  const monthly = plan.cycles.find(c => c.id === 'monthly' && c.enabled)
  const headline = monthly || enabledCycles[0]

  return (
    <div
      className={`group relative flex flex-col rounded-2xl border bg-white dark:bg-gray-900 shadow-sm transition-all hover:shadow-lg ${
        plan.highlight
          ? 'border-blue-500/70 ring-1 ring-blue-500/30'
          : 'border-gray-200/80 dark:border-gray-800'
      } ${plan.active ? '' : 'opacity-70'}`}
    >
      {plan.highlight && (
        <div className="absolute -top-3 left-5 inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-blue-600 to-indigo-600 px-3 py-1 text-[11px] font-semibold text-white shadow">
          <Star size={12} className="fill-white" /> {plan.badge || 'Recomendado'}
        </div>
      )}

      <div className="p-5 pb-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-base font-bold text-gray-900 dark:text-white truncate" title={plan.name}>{plan.name}</h3>
            {plan.description && <p className="mt-1 text-xs text-gray-500 dark:text-gray-400 line-clamp-2">{plan.description}</p>}
          </div>
          <span
            className={`shrink-0 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
              plan.active
                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400'
                : 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400'
            }`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${plan.active ? 'bg-emerald-500' : 'bg-gray-400'}`} />
            {plan.active ? 'Ativo' : 'Oculto'}
          </span>
        </div>

        <div className="mt-4 flex items-baseline gap-1">
          <span className="text-3xl font-extrabold tracking-tight text-gray-900 dark:text-white">
            {headline ? fmtBRL(headline.price) : '—'}
          </span>
          {headline && <span className="text-sm text-gray-500 dark:text-gray-400">/{cycleLabel(headline.id).toLowerCase()}</span>}
        </div>

        <div className="mt-3 flex flex-wrap gap-1.5">
          {plan.cycles.map(c => (
            <span
              key={c.id}
              className={`rounded-lg px-2 py-1 text-[11px] font-medium border ${
                c.enabled
                  ? 'border-gray-200 bg-gray-50 text-gray-700 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200'
                  : 'border-dashed border-gray-200 text-gray-400 line-through dark:border-gray-700 dark:text-gray-500'
              }`}
            >
              {c.label} {c.enabled ? `· ${fmtBRL(c.price)}` : ''}
            </span>
          ))}
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-gray-50 dark:bg-gray-800/60 py-2">
            <div className="text-sm font-bold text-gray-900 dark:text-white">{subscribers}</div>
            <div className="text-[10px] uppercase tracking-wide text-gray-500 dark:text-gray-400">Usuários</div>
          </div>
          <div className="rounded-xl bg-gray-50 dark:bg-gray-800/60 py-2">
            <div className="text-sm font-bold text-gray-900 dark:text-white">{plan.maxUsers ? plan.maxUsers : '∞'}</div>
            <div className="text-[10px] uppercase tracking-wide text-gray-500 dark:text-gray-400">Lim. Usuários</div>
          </div>
          <div className="rounded-xl bg-gray-50 dark:bg-gray-800/60 py-2">
            <div className="text-sm font-bold text-gray-900 dark:text-white">{plan.graceDays}d</div>
            <div className="text-[10px] uppercase tracking-wide text-gray-500 dark:text-gray-400">Tolerância</div>
          </div>
        </div>
      </div>

      <div className="flex-1 border-t border-gray-100 dark:border-gray-800 px-5 py-4">
        <ul className="space-y-2">
          {plan.features.slice(0, 6).map((f, i) => (
            <li key={i} className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
              <Check size={16} className="mt-0.5 shrink-0 text-emerald-500" />
              <span className="leading-snug">{f}</span>
            </li>
          ))}
          {plan.features.length > 6 && (
            <li className="text-xs font-medium text-blue-600 dark:text-blue-400 pl-6">+ {plan.features.length - 6} recursos</li>
          )}
          {plan.features.length === 0 && <li className="text-xs italic text-gray-400">Nenhum recurso cadastrado</li>}
        </ul>
      </div>

      <div className="flex items-center gap-1 border-t border-gray-100 dark:border-gray-800 p-2">
        <button
          type="button"
          onClick={onEdit}
          className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold text-blue-600 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-500/10 transition-colors"
        >
          <Pencil size={15} /> Editar
        </button>
        <button type="button" onClick={onToggleActive} title={plan.active ? 'Ocultar dos clientes' : 'Exibir para clientes'}
          className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 hover:text-gray-800 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-gray-100 transition-colors">
          {plan.active ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
        <button type="button" onClick={onDuplicate} title="Duplicar"
          className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 hover:text-gray-800 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-gray-100 transition-colors">
          <Copy size={16} />
        </button>
        <button type="button" onClick={onDelete} title="Excluir"
          className="rounded-lg p-2 text-gray-500 hover:bg-red-50 hover:text-red-600 dark:text-gray-400 dark:hover:bg-red-500/10 dark:hover:text-red-400 transition-colors">
          <Trash2 size={16} />
        </button>
      </div>
    </div>
  )
}

function PlanEditor({ initial, onClose, onSaved }) {
  const [form, setForm] = useState(initial)
  const [featureInput, setFeatureInput] = useState('')
  const [saving, setSaving] = useState(false)
  const [errors, setErrors] = useState([])
  const isEdit = !!initial.id

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !saving) onClose() }
    window.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = '' }
  }, [onClose, saving])

  const set = (patch) => setForm(f => ({ ...f, ...patch }))
  const setCycle = (id, patch) => set({ cycles: form.cycles.map(c => (c.id === id ? { ...c, ...patch } : c)) })

  const addFeature = () => {
    const parts = featureInput.split('\n').map(s => s.trim()).filter(Boolean)
    if (!parts.length) return
    set({ features: [...form.features, ...parts] })
    setFeatureInput('')
  }
  const removeFeature = (i) => set({ features: form.features.filter((_, idx) => idx !== i) })
  const moveFeature = (i, dir) => {
    const j = i + dir
    if (j < 0 || j >= form.features.length) return
    const arr = [...form.features]
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
    set({ features: arr })
  }

  const monthlyPrice = Number(String(form.cycles.find(c => c.id === 'monthly')?.price || '').replace(',', '.')) || 0
  const discountFor = (c) => {
    const opt = CYCLE_OPTIONS.find(o => o.id === c.id)
    const price = Number(String(c.price || '').replace(',', '.')) || 0
    if (!monthlyPrice || !price || !opt || opt.months === 1) return null
    const full = monthlyPrice * opt.months
    const pct = Math.round((1 - price / full) * 100)
    return pct > 0 ? pct : null
  }

  const handleSave = async () => {
    const payload = { ...form, graceDays: Number(form.graceDays), maxUsers: Number(form.maxUsers), order: Number(form.order) }
    const errs = validatePlan(payload)
    setErrors(errs)
    if (errs.length) return
    setSaving(true)
    try {
      await savePlan(payload)
      onSaved(isEdit ? 'Plano atualizado com sucesso.' : 'Plano criado com sucesso.')
    } catch (e) {
      setErrors([e?.message || 'Não foi possível salvar o plano.'])
    } finally {
      setSaving(false)
    }
  }

  const inputCls = 'w-full rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-3 py-2.5 text-sm text-gray-900 dark:text-gray-100 placeholder:text-gray-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20'
  const labelCls = 'mb-1.5 block text-xs font-semibold text-gray-600 dark:text-gray-300'

  return (
    <div className="fixed inset-0 z-[60] flex justify-end">
      <div className="absolute inset-0 bg-slate-950/60 backdrop-blur-sm" onClick={() => !saving && onClose()} />
      <div className="relative flex h-full w-full max-w-2xl flex-col bg-gray-50 dark:bg-gray-950 shadow-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 px-5 py-4">
          <div>
            <h3 className="text-lg font-bold text-gray-900 dark:text-white">{isEdit ? 'Editar plano' : 'Novo plano'}</h3>
            <p className="text-xs text-gray-500 dark:text-gray-400">As alterações aparecem imediatamente para os clientes.</p>
          </div>
          <button type="button" onClick={onClose} disabled={saving}
            className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800" aria-label="Fechar">
            <X size={20} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
          {errors.length > 0 && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
              <div className="flex items-center gap-2 font-semibold"><AlertTriangle size={16} /> Corrija os campos abaixo</div>
              <ul className="mt-1.5 list-disc pl-6 space-y-0.5">{errors.map((e, i) => <li key={i}>{e}</li>)}</ul>
            </div>
          )}

          <section className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-4 sm:p-5">
            <h4 className="mb-4 text-sm font-bold text-gray-900 dark:text-white">Informações gerais</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className={labelCls}>Nome do plano *</label>
                <input className={inputCls} value={form.name} onChange={e => set({ name: e.target.value })} placeholder="Ex.: PLANO - PREMIUM 2026" />
              </div>
              <div className="sm:col-span-2">
                <label className={labelCls}>Descrição curta</label>
                <input className={inputCls} value={form.description} onChange={e => set({ description: e.target.value })} placeholder="Ex.: Gestão completa para lojas em crescimento." />
              </div>
              <div>
                <label className={labelCls}>Limite de usuários <span className="font-normal text-gray-400">(0 = ilimitado)</span></label>
                <input type="number" min="0" className={inputCls} value={form.maxUsers} onChange={e => set({ maxUsers: e.target.value })} />
              </div>
              <div>
                <label className={labelCls}>Tolerância após vencimento (dias)</label>
                <input type="number" min="0" max="60" className={inputCls} value={form.graceDays} onChange={e => set({ graceDays: e.target.value })} />
              </div>
              <div>
                <label className={labelCls}>Ordem de exibição</label>
                <input type="number" className={inputCls} value={form.order} onChange={e => set({ order: e.target.value })} />
              </div>
              <div className="flex items-end">
                <div className="flex w-full items-center justify-between rounded-xl border border-gray-200 dark:border-gray-700 px-3 py-2.5">
                  <span className="text-sm text-gray-700 dark:text-gray-200">Visível para clientes</span>
                  <Toggle checked={form.active} onChange={v => set({ active: v })} label="Visível para clientes" />
                </div>
              </div>
            </div>
          </section>

          <section className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-4 sm:p-5">
            <h4 className="mb-1 text-sm font-bold text-gray-900 dark:text-white">Ciclos e preços</h4>
            <p className="mb-4 text-xs text-gray-500 dark:text-gray-400">Ative os ciclos que o cliente poderá contratar.</p>
            <div className="space-y-3">
              {form.cycles.map(c => {
                const disc = c.enabled ? discountFor(c) : null
                return (
                  <div key={c.id} className={`flex flex-wrap items-center gap-3 rounded-xl border px-3 py-3 transition-colors ${
                    c.enabled ? 'border-blue-200 bg-blue-50/40 dark:border-blue-500/30 dark:bg-blue-500/5' : 'border-gray-200 dark:border-gray-700'
                  }`}>
                    <Toggle checked={c.enabled} onChange={v => setCycle(c.id, { enabled: v })} label={`Ativar ${c.label}`} />
                    <span className="w-24 text-sm font-semibold text-gray-800 dark:text-gray-100">{c.label}</span>
                    <div className="relative flex-1 min-w-[140px]">
                      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-gray-400">R$</span>
                      <input
                        inputMode="decimal"
                        disabled={!c.enabled}
                        className={`${inputCls} pl-9 disabled:opacity-50`}
                        value={c.price}
                        onChange={e => setCycle(c.id, { price: e.target.value.replace(/[^0-9.,]/g, '') })}
                        placeholder="0,00"
                      />
                    </div>
                    {disc ? (
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400">
                        -{disc}% vs mensal
                      </span>
                    ) : null}
                  </div>
                )
              })}
            </div>
          </section>

          <section className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-4 sm:p-5">
            <h4 className="mb-1 text-sm font-bold text-gray-900 dark:text-white">Recursos incluídos</h4>
            <p className="mb-4 text-xs text-gray-500 dark:text-gray-400">Pressione Enter para adicionar. Cole várias linhas para adicionar em lote.</p>
            <div className="flex gap-2">
              <input
                className={inputCls}
                value={featureInput}
                onChange={e => setFeatureInput(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addFeature() } }}
                onPaste={e => {
                  const text = e.clipboardData.getData('text')
                  if (text.includes('\n')) {
                    e.preventDefault()
                    const parts = text.split('\n').map(s => s.trim()).filter(Boolean)
                    set({ features: [...form.features, ...parts] })
                  }
                }}
                placeholder="Ex.: Controle de estoque"
              />
              <button type="button" onClick={addFeature}
                className="shrink-0 inline-flex items-center gap-1 rounded-xl bg-gray-900 px-4 text-sm font-semibold text-white hover:bg-gray-800 dark:bg-white dark:text-gray-900 dark:hover:bg-gray-200">
                <Plus size={16} /> Adicionar
              </button>
            </div>
            <ul className="mt-3 space-y-1.5">
              {form.features.map((f, i) => (
                <li key={`${i}-${f}`} className="group flex items-center gap-2 rounded-lg border border-gray-100 dark:border-gray-800 bg-gray-50 dark:bg-gray-800/50 px-2 py-1.5">
                  <div className="flex flex-col">
                    <button type="button" onClick={() => moveFeature(i, -1)} disabled={i === 0} className="text-gray-400 hover:text-gray-700 disabled:opacity-30 leading-none text-[10px]" aria-label="Mover para cima">▲</button>
                    <button type="button" onClick={() => moveFeature(i, 1)} disabled={i === form.features.length - 1} className="text-gray-400 hover:text-gray-700 disabled:opacity-30 leading-none text-[10px]" aria-label="Mover para baixo">▼</button>
                  </div>
                  <GripVertical size={14} className="text-gray-300 dark:text-gray-600" />
                  <Check size={14} className="shrink-0 text-emerald-500" />
                  <span className="flex-1 text-sm text-gray-700 dark:text-gray-200">{f}</span>
                  <button type="button" onClick={() => removeFeature(i)} className="rounded p-1 text-gray-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/10" aria-label="Remover recurso">
                    <X size={14} />
                  </button>
                </li>
              ))}
              {form.features.length === 0 && (
                <li className="rounded-lg border border-dashed border-gray-200 dark:border-gray-700 px-3 py-4 text-center text-xs text-gray-400">Nenhum recurso adicionado ainda</li>
              )}
            </ul>
          </section>

          <section className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-4 sm:p-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h4 className="text-sm font-bold text-gray-900 dark:text-white">Destacar plano</h4>
                <p className="text-xs text-gray-500 dark:text-gray-400">Exibe um selo e borda em destaque na página de assinatura.</p>
              </div>
              <Toggle checked={form.highlight} onChange={v => set({ highlight: v })} label="Destacar plano" />
            </div>
            {form.highlight && (
              <div className="mt-4">
                <label className={labelCls}>Texto do selo</label>
                <input className={inputCls} value={form.badge} onChange={e => set({ badge: e.target.value })} placeholder="Recomendado" maxLength={24} />
              </div>
            )}
          </section>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 px-5 py-4">
          <button type="button" onClick={onClose} disabled={saving}
            className="rounded-xl border border-gray-200 dark:border-gray-700 px-4 py-2.5 text-sm font-semibold text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800">
            Cancelar
          </button>
          <button type="button" onClick={handleSave} disabled={saving}
            className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm shadow-blue-600/30 hover:bg-blue-700 disabled:opacity-60">
            {saving ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}
            {isEdit ? 'Salvar alterações' : 'Criar plano'}
          </button>
        </div>
      </div>
    </div>
  )
}

function ConfirmDialog({ title, message, confirmLabel, danger, onConfirm, onCancel, busy }) {
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-slate-950/60 backdrop-blur-sm" onClick={() => !busy && onCancel()} />
      <div className="relative w-full max-w-md rounded-2xl bg-white dark:bg-gray-900 p-6 shadow-2xl">
        <div className={`mb-4 flex h-12 w-12 items-center justify-center rounded-full ${danger ? 'bg-red-100 text-red-600 dark:bg-red-500/15 dark:text-red-400' : 'bg-blue-100 text-blue-600'}`}>
          <AlertTriangle size={22} />
        </div>
        <h3 className="text-lg font-bold text-gray-900 dark:text-white">{title}</h3>
        <p className="mt-2 text-sm text-gray-600 dark:text-gray-300 whitespace-pre-line">{message}</p>
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" onClick={onCancel} disabled={busy}
            className="rounded-xl border border-gray-200 dark:border-gray-700 px-4 py-2.5 text-sm font-semibold text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800">
            Cancelar
          </button>
          <button type="button" onClick={onConfirm} disabled={busy}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-white ${danger ? 'bg-red-600 hover:bg-red-700' : 'bg-blue-600 hover:bg-blue-700'} disabled:opacity-60`}>
            {busy && <Loader2 size={16} className="animate-spin" />}
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}

export default function AdminPlans() {
  const [plans, setPlans] = useState([])
  const [subs, setSubs] = useState([])
  const [users, setUsers] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [editor, setEditor] = useState(null)
  const [confirm, setConfirm] = useState(null)
  const [busy, setBusy] = useState(false)
  const [toast, setToast] = useState(null)
  const [filter, setFilter] = useState('all')
  const [search, setSearch] = useState('')

  useEffect(() => {
    const stopPlans = listenPlans(
      (list) => { setPlans(list); setLoading(false); setLoadError('') },
      (err) => { setLoading(false); setLoadError(err?.message || 'Falha ao carregar planos.') }
    )
    const stopSubs = listenAllSubscriptions(setSubs)
    const stopUsers = listenUsers((list) => setUsers(list || []))
    return () => {
      stopPlans && stopPlans()
      stopSubs && stopSubs()
      stopUsers && stopUsers()
    }
  }, [])

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 3500)
    return () => clearTimeout(t)
  }, [toast])

  const notify = (message, type = 'success') => setToast({ message, type })

  // Agrupamento estrito por usuário real: filtra apenas usuários existentes na plataforma
  const { subsByPlan, totalUsers, mrr } = useMemo(() => {
    const map = {}
    const userSubsMap = new Map()
    const validUserIds = new Set(users.map(u => u.id))

    subs.forEach(s => {
      if (!s?.planId) return
      const userId = s.ownerId || s.id
      if (!userId) return

      // Se a lista de usuários da plataforma estiver carregada, ignora assinaturas órfãs/deletadas
      if (users.length > 0 && !validUserIds.has(userId)) return

      // Mantém um único registro por usuário (1 usuário = 1 assinatura, mesmo com múltiplas lojas)
      if (!userSubsMap.has(userId)) {
        userSubsMap.set(userId, s)
      }
    })

    let mrrTotal = 0
    userSubsMap.forEach(s => {
      map[s.planId] = (map[s.planId] || 0) + 1
      const months = CYCLE_OPTIONS.find(c => c.id === s.billingCycle)?.months || 1
      mrrTotal += Number(s.price || 0) / months
    })

    return {
      subsByPlan: map,
      totalUsers: userSubsMap.size,
      mrr: mrrTotal
    }
  }, [subs, users])

  const stats = useMemo(() => {
    const active = plans.filter(p => p.active).length
    const top = [...plans].sort((a, b) => (subsByPlan[b.id] || 0) - (subsByPlan[a.id] || 0))[0]
    return { active, totalUsers, mrr, top: top && subsByPlan[top.id] ? top.name : '—' }
  }, [plans, subsByPlan, totalUsers, mrr])

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    return plans.filter(p => {
      if (filter === 'active' && !p.active) return false
      if (filter === 'hidden' && p.active) return false
      if (q && !p.name.toLowerCase().includes(q) && !p.features.some(f => f.toLowerCase().includes(q))) return false
      return true
    })
  }, [plans, filter, search])

  const openNew = () => setEditor(emptyPlan((plans[plans.length - 1]?.order || 0) + 1))
  const openEdit = (p) => setEditor({
    ...p,
    cycles: p.cycles.map(c => ({ ...c, price: c.price ? String(c.price).replace('.', ',') : '' })),
  })

  const handleSeed = async () => {
    setBusy(true)
    try {
      const n = await seedDefaultPlans()
      notify(n ? `${n} plano(s) padrão importado(s).` : 'Os planos padrão já existem.')
    } catch (e) {
      notify(e?.message || 'Falha ao importar planos.', 'error')
    } finally {
      setBusy(false)
    }
  }

  const runConfirm = async () => {
    if (!confirm) return
    setBusy(true)
    try {
      await confirm.action()
      notify(confirm.success)
      setConfirm(null)
    } catch (e) {
      notify(e?.message || 'Operação não concluída.', 'error')
    } finally {
      setBusy(false)
    }
  }

  const askDelete = (p) => {
    const count = subsByPlan[p.id] || 0
    setConfirm({
      title: 'Excluir plano?',
      message: count
        ? `"${p.name}" possui ${count} usuário(s) assinante(s). As assinaturas atuais continuam com o preço contratado, mas o plano deixará de aparecer para novos clientes.\n\nSe preferir, apenas oculte o plano.`
        : `"${p.name}" será removido permanentemente.`,
      confirmLabel: 'Excluir',
      danger: true,
      success: 'Plano excluído.',
      action: () => deletePlan(p.id),
    })
  }

  const handleToggle = async (p) => {
    try {
      await setPlanActive(p.id, !p.active)
      notify(p.active ? 'Plano ocultado dos clientes.' : 'Plano visível para clientes.')
    } catch (e) {
      notify(e?.message || 'Falha ao atualizar plano.', 'error')
    }
  }

  const handleDuplicate = async (p) => {
    try {
      await duplicatePlan(p)
      notify('Plano duplicado como oculto. Edite e ative quando quiser.')
    } catch (e) {
      notify(e?.message || 'Falha ao duplicar plano.', 'error')
    }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      {/* Cabeçalho */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-slate-900 via-slate-800 to-blue-900 p-6 sm:p-8 text-white shadow-lg">
        <div className="absolute -right-16 -top-16 h-56 w-56 rounded-full bg-blue-500/20 blur-3xl" />
        <div className="absolute -bottom-20 right-1/3 h-48 w-48 rounded-full bg-indigo-500/20 blur-3xl" />
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-blue-100 ring-1 ring-white/15">
              <Sparkles size={13} /> Catálogo de assinaturas
            </div>
            <h2 className="mt-3 text-2xl sm:text-3xl font-bold tracking-tight">Gestão de Planos</h2>
            <p className="mt-1 max-w-xl text-sm text-slate-300">
              Crie, ajuste preços e controle quais planos aparecem para seus clientes na página de assinatura.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {plans.length === 0 && !loading && (
              <button type="button" onClick={handleSeed} disabled={busy}
                className="inline-flex items-center gap-2 rounded-xl bg-white/10 px-4 py-2.5 text-sm font-semibold text-white ring-1 ring-white/20 hover:bg-white/20 disabled:opacity-60">
                <DownloadCloud size={16} /> Importar planos atuais
              </button>
            )}
            <button type="button" onClick={openNew}
              className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-slate-900 shadow hover:bg-blue-50">
              <Plus size={16} /> Novo plano
            </button>
          </div>
        </div>
      </div>

      {/* Métricas */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatCard icon={Layers} label="Planos ativos" value={`${stats.active}/${plans.length}`} hint="Visíveis aos clientes" tone="blue" />
        <StatCard icon={Users} label="Usuários Assinantes" value={stats.totalUsers} hint={users.length > 0 ? `${stats.totalUsers} de ${users.length} usuários da plataforma` : 'Usuários com plano contratado'} tone="violet" />
        <StatCard icon={CheckCircle2} label="Receita mensal (MRR)" value={fmtBRL(stats.mrr)} hint="Estimada pelos ciclos" tone="green" />
        <StatCard icon={Star} label="Mais contratado" value={stats.top} tone="amber" />
      </div>

      {/* Filtros */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-1">
          {[
            { id: 'all', label: 'Todos' },
            { id: 'active', label: 'Ativos' },
            { id: 'hidden', label: 'Ocultos' },
          ].map(f => (
            <button key={f.id} type="button" onClick={() => setFilter(f.id)}
              className={`rounded-lg px-4 py-1.5 text-sm font-semibold transition-colors ${
                filter === f.id ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : 'text-gray-600 hover:text-gray-900 dark:text-gray-300 dark:hover:text-white'
              }`}>
              {f.label}
            </button>
          ))}
        </div>
        <div className="relative w-full sm:w-72">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Buscar plano ou recurso..."
            className="w-full rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 py-2.5 pl-9 pr-3 text-sm text-gray-900 dark:text-gray-100 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
          />
        </div>
      </div>

      {/* Conteúdo */}
      {loadError && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
          {loadError}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {[0, 1, 2].map(i => (
            <div key={i} className="h-96 animate-pulse rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900" />
          ))}
        </div>
      ) : plans.length === 0 ? (
        <div className="rounded-2xl border-2 border-dashed border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 px-6 py-16 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-400">
            <Layers size={26} />
          </div>
          <h3 className="mt-4 text-lg font-bold text-gray-900 dark:text-white">Nenhum plano cadastrado</h3>
          <p className="mx-auto mt-1 max-w-md text-sm text-gray-500 dark:text-gray-400">
            Enquanto não houver planos aqui, os clientes veem os planos padrão (Start, Premium e Gold). Importe-os para começar a editá-los.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <button type="button" onClick={handleSeed} disabled={busy}
              className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60">
              {busy ? <Loader2 size={16} className="animate-spin" /> : <DownloadCloud size={16} />} Importar planos atuais
            </button>
            <button type="button" onClick={openNew}
              className="inline-flex items-center gap-2 rounded-xl border border-gray-200 dark:border-gray-700 px-5 py-2.5 text-sm font-semibold text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800">
              <Plus size={16} /> Criar do zero
            </button>
          </div>
        </div>
      ) : visible.length === 0 ? (
        <div className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 px-6 py-12 text-center text-sm text-gray-500 dark:text-gray-400">
          Nenhum plano corresponde aos filtros.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5 pt-2">
          {visible.map(p => (
            <PlanCard
              key={p.id}
              plan={p}
              subscribers={subsByPlan[p.id] || 0}
              onEdit={() => openEdit(p)}
              onDuplicate={() => handleDuplicate(p)}
              onDelete={() => askDelete(p)}
              onToggleActive={() => handleToggle(p)}
            />
          ))}
        </div>
      )}

      <div className="flex items-start gap-2 rounded-xl bg-blue-50 px-4 py-3 text-xs text-blue-800 dark:bg-blue-500/10 dark:text-blue-300">
        <Clock size={14} className="mt-0.5 shrink-0" />
        Alterar o preço de um plano vale para novas contratações. Assinantes atuais mantêm o valor contratado até trocarem de plano.
      </div>

      {editor && (
        <PlanEditor
          initial={editor}
          onClose={() => setEditor(null)}
          onSaved={(msg) => { setEditor(null); notify(msg) }}
        />
      )}

      {confirm && (
        <ConfirmDialog {...confirm} busy={busy} onConfirm={runConfirm} onCancel={() => setConfirm(null)} />
      )}

      {toast && (
        <div className="fixed bottom-5 right-5 z-[80] max-w-sm">
          <div className={`flex items-start gap-2 rounded-xl px-4 py-3 text-sm font-medium text-white shadow-xl ${toast.type === 'error' ? 'bg-red-600' : 'bg-slate-900 dark:bg-gray-800'}`}>
            {toast.type === 'error' ? <AlertTriangle size={16} className="mt-0.5 shrink-0" /> : <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-400" />}
            <span>{toast.message}</span>
          </div>
        </div>
      )}
    </div>
  )
}
