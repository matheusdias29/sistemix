import React, { useEffect, useState, useMemo, useCallback } from 'react'
import {
  FileText, Clock, CheckCircle, AlertTriangle, Eye, ChevronRight,
  Trash2, RefreshCw, Plus, Edit2, Download, Calendar, Tag, ShieldCheck,
  Loader2, X, Search, Filter, ChevronDown, RotateCcw, LayoutList,
} from 'lucide-react'
import {
  listenInvoices, addInvoice, deleteInvoice, updateInvoice, updateInvoiceStatus,
} from '../../services/invoices'

const STATUS_LABELS = {
  pending: 'Pendente',
  paid: 'Paga',
  overdue: 'Em atraso',
  canceled: 'Cancelada',
}

const STATUS_COLOR = {
  pending: 'bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400 border-amber-200/50 dark:border-amber-700/40',
  paid: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400 border-emerald-200/50 dark:border-emerald-700/40',
  overdue: 'bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-400 border-red-200/50 dark:border-red-700/40',
  canceled: 'bg-gray-100 text-gray-600 dark:bg-gray-800/30 dark:text-gray-400 border-gray-200/50 dark:border-gray-700/40',
}

const formatMoney = (v) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v || 0)
const formatDateBR = (d) => {
  if (!d) return '—'
  try {
    const x = typeof d?.toDate === 'function' ? d.toDate() : new Date(d)
    if (Number.isNaN(x.getTime())) return '—'
    const pad = (n) => String(n).padStart(2, '0')
    return `${pad(x.getDate())}/${pad(x.getMonth() + 1)}/${x.getFullYear()}`
  } catch { return '—' }
}
const toInputDate = (d) => {
  if (!d) return ''
  try {
    const x = typeof d?.toDate === 'function' ? d.toDate() : new Date(d)
    if (Number.isNaN(x.getTime())) return ''
    const pad = (n) => String(n).padStart(2, '0')
    return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`
  } catch { return '' }
}

// Painel lateral (drawer) de faturas de um usuário. Aparece dentro da página de usuários.
export default function UserInvoicesDrawer({ open, onClose, ownerId, ownerName }) {
  const [invoices, setInvoices] = useState([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(null)
  const [feedback, setFeedback] = useState(null)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [modalOpen, setModalOpen] = useState(false)
  const [modalMode, setModalMode] = useState('create') // 'create' | 'auto30' | 'edit' | 'view'
  const [modalInvoice, setModalInvoice] = useState(null)
  const [form, setForm] = useState({
    amount: '',
    dueDate: '',
    description: '',
    paymentMethod: '',
  })

  useEffect(() => {
    if (!ownerId || !open) { setLoading(false); return }
    let mounted = true
    const unsub = listenInvoices(ownerId, (list) => {
      if (mounted) { setInvoices(list || []); setLoading(false) }
    })
    return () => { mounted = false; unsub && unsub() }
  }, [ownerId, open])

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim()
    return (invoices || []).filter(inv => {
      const matchesSearch = !q ||
        inv.description.toLowerCase().includes(q) ||
        inv.id.toLowerCase().includes(q) ||
        String(inv.number || '').toLowerCase().includes(q)
      const paid = String(inv.status || inv.paymentStatus || '').toLowerCase() === 'paid'
      let status = inv.status || 'pending'
      if (paid) status = 'paid'
      else {
        const due = inv.dueDate ? new Date(inv.dueDate) : null
        if (due && new Date() > due) status = 'overdue'
      }
      const matchesStatus = statusFilter === 'all' || status === statusFilter
      return matchesSearch && matchesStatus
    })
  }, [invoices, search, statusFilter])

  const stats = useMemo(() => {
    const now = new Date()
    return {
      total: invoices.length,
      pending: invoices.filter(i => {
        const paid = String(i.status || i.paymentStatus || '').toLowerCase() === 'paid'
        if (paid) return false
        const due = i.dueDate ? new Date(i.dueDate) : null
        return !due || now <= due
      }).length,
      overdue: invoices.filter(i => {
        const paid = String(i.status || i.paymentStatus || '').toLowerCase() === 'paid'
        if (paid) return false
        const due = i.dueDate ? new Date(i.dueDate) : null
        return !!due && now > due
      }).length,
      paid: invoices.filter(i => String(i.status || i.paymentStatus || '').toLowerCase() === 'paid').length,
      totalAmount: invoices.reduce((a, i) => a + Number(i.amount || 0), 0),
    }
  }, [invoices])

  const handleFeedback = (type, message) => {
    setFeedback({ type, message })
    setTimeout(() => setFeedback(null), 5000)
  }

  const handleMarkPaid = async (id) => {
    setSaving(true)
    try {
      await updateInvoiceStatus(id, { status: 'paid', paymentStatus: 'paid', paymentDate: new Date().toISOString() })
      handleFeedback('success', 'Fatura marcada como paga.')
    } catch (e) {
      handleFeedback('error', 'Erro ao marcar como paga: ' + (e?.message || 'Tente novamente.'))
    } finally {
      setSaving(false)
    }
  }

  const handleMarkPending = async (id) => {
    setSaving(true)
    try {
      await updateInvoiceStatus(id, { status: 'pending', paymentStatus: 'pending', paymentDate: null })
      handleFeedback('success', 'Fatura reaberta como pendente.')
    } catch (e) {
      handleFeedback('error', 'Erro ao reabrir fatura: ' + (e?.message || 'Tente novamente.'))
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (id) => {
    if (!window.confirm('Tem certeza que deseja excluir esta fatura? Esta ação não pode ser desfeita.')) return
    setDeleting(id)
    try {
      await deleteInvoice(id)
      handleFeedback('success', 'Fatura excluída.')
    } catch (e) {
      handleFeedback('error', 'Erro ao excluir fatura: ' + (e?.message || 'Tente novamente.'))
    } finally {
      setDeleting(null)
    }
  }

  const handleGenerate = async () => {
    const { amount, dueDate, description, paymentMethod } = form
    if (!amount || !dueDate) {
      handleFeedback('error', 'Preencha valor e vencimento.')
      return
    }
    setSaving(true)
    try {
      await addInvoice({ ownerId, amount: Number(amount), dueDate, paymentMethod: paymentMethod || '', clientRef: ownerId, description: description || 'Mensalidade' })
      setForm({ amount: '', dueDate: '', description: '', paymentMethod: '' })
      setModalOpen(false)
      handleFeedback('success', 'Fatura gerada com sucesso.')
    } catch (e) {
      handleFeedback('error', 'Erro ao gerar fatura: ' + (e?.message || 'Tente novamente.'))
    } finally {
      setSaving(false)
    }
  }

  const handleGenerateAuto30 = async () => {
    const { amount, description, paymentMethod } = form
    if (!amount) {
      handleFeedback('error', 'Informe o valor.')
      return
    }
    const dueDate = toInputDate(new Date(Date.now() + 30 * 24 * 60 * 60 * 1000))
    setSaving(true)
    try {
      await addInvoice({ ownerId, amount: Number(amount), dueDate, paymentMethod: paymentMethod || '', clientRef: ownerId, description: description || 'Mensalidade automática (30 dias)' })
      setForm({ amount: '', dueDate: '', description: '', paymentMethod: '' })
      setModalOpen(false)
      handleFeedback('success', 'Fatura automática gerada com vencimento em 30 dias.')
    } catch (e) {
      handleFeedback('error', 'Erro ao gerar fatura automática: ' + (e?.message || 'Tente novamente.'))
    } finally {
      setSaving(false)
    }
  }

  const handleUpdate = async () => {
    if (!modalInvoice?.id) return
    const { amount, dueDate, description, paymentMethod } = form
    if (!amount || !dueDate) {
      handleFeedback('error', 'Preencha valor e vencimento.')
      return
    }
    setSaving(true)
    try {
      await updateInvoice(modalInvoice.id, {
        amount: Number(amount),
        dueDate,
        description: description || '',
        paymentMethod: paymentMethod || '',
      })
      setModalOpen(false)
      handleFeedback('success', 'Fatura atualizada.')
    } catch (e) {
      handleFeedback('error', 'Erro ao atualizar fatura: ' + (e?.message || 'Tente novamente.'))
    } finally {
      setSaving(false)
    }
  }

  const handleView = (inv) => {
    setModalInvoice(inv)
    setModalMode('view')
    setForm({ amount: String(inv.amount || ''), dueDate: inv.dueDate || '', description: inv.description || '', paymentMethod: inv.paymentMethod || '' })
    setModalOpen(true)
  }

  const handleEdit = (inv) => {
    setModalInvoice(inv)
    setModalMode('edit')
    setForm({ amount: String(inv.amount || ''), dueDate: inv.dueDate || '', description: inv.description || '', paymentMethod: inv.paymentMethod || '' })
    setModalOpen(true)
  }

  const handleCreate = () => {
    setModalInvoice(null)
    setModalMode('create')
    setForm({ amount: '', dueDate: '', description: '', paymentMethod: '' })
    setModalOpen(true)
  }

  const handleCreateAuto30 = () => {
    setModalInvoice(null)
    setModalMode('auto30')
    setForm({ amount: '', dueDate: '', description: '', paymentMethod: '' })
    setModalOpen(true)
  }

  const handleRegenerate = async (inv) => {
    if (!window.confirm('Gerar uma nova fatura com os mesmos dados desta?')) return
    setSaving(true)
    try {
      await addInvoice({ ownerId, amount: Number(inv.amount || 0), dueDate: inv.dueDate || '', paymentMethod: inv.paymentMethod || '', clientRef: ownerId, description: inv.description || 'Mensalidade' })
      handleFeedback('success', 'Fatura recriada com sucesso.')
    } catch (e) {
      handleFeedback('error', 'Erro ao recriar fatura: ' + (e?.message || 'Tente novamente.'))
    } finally {
      setSaving(false)
    }
  }

  if (!open) return null

  return (
    <>
      <div className="fixed inset-0 z-50 flex" onClick={onClose}>
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={(e) => e.stopPropagation()} />
      <div className="relative w-full max-w-2xl h-full bg-white dark:bg-gray-900 border-l border-gray-200 dark:border-gray-800 shadow-2xl flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-gray-800/50 shrink-0">
          <div className="flex items-center gap-3">
            <FileText size={20} className="text-blue-600 dark:text-blue-400" />
            <div>
              <h2 className="text-lg font-bold text-gray-900 dark:text-white">Faturas de {ownerName}</h2>
              <p className="text-xs text-gray-500 dark:text-gray-400">Gerencie faturas deste cliente</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => { setModalOpen(false); onClose() }}
              className="rounded p-1.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 transition-colors"
              title="Fechar"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        <div className="p-6 overflow-y-auto flex-1">
          {feedback && (
            <div className={`rounded-xl p-3 flex items-center gap-3 border mb-4 ${
              feedback.type === 'success' ? 'border-emerald-200 bg-emerald-50/50 text-emerald-800 dark:text-emerald-400' :
              'border-red-200 bg-red-50/50 text-red-800 dark:text-red-400'
            }`}>
              <div className={`shrink-0 ${feedback.type === 'success' ? 'text-emerald-500' : 'text-red-500'}`}>
                {feedback.type === 'success' ? <CheckCircle size={18} /> : <AlertTriangle size={18} />}
              </div>
              <span className="text-sm">{feedback.message}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 mb-6">
            <div className="rounded-xl p-4 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 shadow-sm">
              <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500">Total</p>
              <p className="text-2xl font-bold text-gray-900 dark:text-white mt-0.5">{stats.total}</p>
              <p className="text-[10px] text-gray-500 dark:text-gray-400 mt-1">{formatMoney(stats.totalAmount)}</p>
            </div>
            <div className="rounded-xl p-4 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 shadow-sm">
              <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500">Pendentes</p>
              <p className="text-2xl font-bold text-amber-600 dark:text-amber-400 mt-0.5">{stats.pending}</p>
            </div>
            <div className="rounded-xl p-4 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 shadow-sm">
              <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500">Em atraso</p>
              <p className="text-2xl font-bold text-red-600 dark:text-red-400 mt-0.5">{stats.overdue}</p>
            </div>
            <div className="rounded-xl p-4 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 shadow-sm">
              <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500">Pagas</p>
              <p className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">{stats.paid}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-end gap-3 mb-4">
            <div className="flex items-center gap-2 shrink-0">
              <Search size={16} className="text-gray-400" />
              <input
                type="text"
                placeholder="Buscar descrição, ID ou número"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="bg-transparent border-b border-gray-300 dark:border-gray-600 focus:border-blue-500 dark:focus:border-blue-400 outline-none text-sm px-1 py-1.5 transition-colors"
              />
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Filter size={16} className="text-gray-400" />
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg text-xs px-2 py-1.5 text-gray-700 dark:text-gray-200 focus:ring-1 focus:ring-blue-500 outline-none"
              >
                <option value="all">Todos status</option>
                <option value="pending">Pendente</option>
                <option value="paid">Paga</option>
                <option value="overdue">Em atraso</option>
                <option value="canceled">Cancelada</option>
              </select>
            </div>
            <div className="ml-auto flex items-center gap-2">
              <button
                type="button"
                onClick={handleCreateAuto30}
                disabled={loading || saving}
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-md shadow-indigo-500/20 hover:bg-indigo-700 disabled:opacity-60 transition-all"
              >
                <RotateCcw size={14} /> Automática (30 dias)
              </button>
              <button
                type="button"
                onClick={handleCreate}
                disabled={loading || saving}
                className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-md shadow-blue-500/20 hover:bg-blue-700 disabled:opacity-60 transition-all"
              >
                <Plus size={14} /> Nova fatura
              </button>
            </div>
          </div>

          <div className="rounded-xl overflow-hidden bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-gray-50/80 dark:bg-gray-900/50 border-b border-gray-200 dark:border-gray-700 text-[10px] font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                  <tr>
                    <th className="px-4 py-3 whitespace-nowrap">Nº</th>
                    <th className="px-4 py-3 whitespace-nowrap">Descrição</th>
                    <th className="px-4 py-3 whitespace-nowrap">Valor</th>
                    <th className="px-4 py-3 whitespace-nowrap">Vencimento</th>
                    <th className="px-4 py-3 whitespace-nowrap">Status</th>
                    <th className="px-4 py-3 whitespace-nowrap text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                  {loading ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-gray-500 dark:text-gray-400">
                        <Loader2 size={20} className="animate-spin shrink-0 mb-2" /> Carregando faturas...
                      </td>
                    </tr>
                  ) : filtered.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-gray-500 dark:text-gray-400">
                        Nenhuma fatura encontrada para este cliente.
                      </td>
                    </tr>
                  ) : (
                    filtered.map(inv => {
                      const paid = String(inv.status || inv.paymentStatus || '').toLowerCase() === 'paid'
                      let status = inv.status || 'pending'
                      if (paid) status = 'paid'
                      else {
                        const due = inv.dueDate ? new Date(inv.dueDate) : null
                        if (due && new Date() > due) status = 'overdue'
                      }
                      return (
                        <tr key={inv.id} className={`hover:bg-gray-50 dark:hover:bg-gray-700/30 transition-colors ${paid ? 'bg-emerald-50/40 dark:bg-emerald-900/10' : ''}`}>
                          <td className="px-4 py-3 whitespace-nowrap font-mono text-xs text-gray-500 dark:text-gray-400">
                            #{inv.number || inv.id.slice(0, 6)}
                          </td>
                          <td className="px-4 py-3 text-xs text-gray-600 dark:text-gray-300">{inv.description || 'Sem descrição'}</td>
                          <td className="px-4 py-3 font-medium text-gray-900 dark:text-white">{formatMoney(inv.amount)}</td>
                          <td className="px-4 py-3 whitespace-nowrap text-xs">
                            <div className={`flex items-center gap-1 ${status === 'overdue' ? 'text-red-600 dark:text-red-400 font-bold' : 'text-gray-600 dark:text-gray-400'}`}>
                              {formatDateBR(inv.dueDate)}
                              {status === 'overdue' && (
                                <span className="text-[10px] bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300 px-1.5 py-0.5 rounded ml-1">atrasada</span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${STATUS_COLOR[status]}`}>
                              {STATUS_LABELS[status]}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleView(inv)}
                                className="p-1.5 rounded text-gray-400 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                                title="Ver detalhes"
                              >
                                <Eye size={14} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleEdit(inv)}
                                className="p-1.5 rounded text-gray-400 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                                title="Editar fatura"
                              >
                                <Edit2 size={14} />
                              </button>
                              {paid ? (
                                <button
                                  type="button"
                                  onClick={() => handleMarkPending(inv.id)}
                                  disabled={saving}
                                  className="p-1.5 rounded text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/20 hover:bg-amber-100 dark:hover:bg-amber-900/40 border border-amber-200/50 dark:border-amber-700/40 transition-colors"
                                  title="Reabrir como pendente"
                                >
                                  <AlertTriangle size={14} />
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleMarkPaid(inv.id)}
                                  disabled={saving}
                                  className="p-1.5 rounded text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-900/20 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 border border-emerald-200/50 dark:border-emerald-700/40 transition-colors"
                                  title="Marcar como paga"
                                >
                                  <CheckCircle size={14} />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleDelete(inv.id)}
                                disabled={deleting === inv.id}
                                className="p-1.5 rounded text-gray-400 hover:text-red-600 dark:hover:text-red-400 transition-colors"
                                title="Excluir fatura"
                              >
                                <Trash2 size={14} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRegenerate(inv)}
                                disabled={saving}
                                className="p-1.5 rounded text-gray-400 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                                title="Recriar fatura"
                              >
                                <RefreshCw size={14} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div className="px-6 py-4 border-t border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-gray-800/50 shrink-0">
          <div className="flex items-center justify-between">
            <span className="text-xs text-gray-500 dark:text-gray-400">{filtered.length} fatura(s) · {formatMoney(filtered.reduce((a, i) => a + Number(i.amount || 0), 0))}</span>
            <button
              type="button"
              onClick={() => { setModalOpen(false); onClose() }}
              className="rounded-lg px-3 py-2 text-sm font-semibold text-gray-600 dark:text-gray-300 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
            >
              Fechar painel
            </button>
          </div>
        </div>
      </div>
    </div>

    {/* Modal de fatura (criar / editar / visualizar / automática 30 dias) */}
    {modalOpen && (
      <div className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-sm flex items-center justify-center" onClick={() => setModalOpen(false)}>
        <div className="bg-white dark:bg-gray-900 rounded-2xl shadow-2xl w-full max-w-md mx-4 max-h-[90vh] flex flex-col border border-gray-200 dark:border-gray-800" onClick={(e) => e.stopPropagation()}>
          <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 dark:border-gray-800">
            <h3 className="text-base font-bold text-gray-900 dark:text-white">
              {modalMode === 'create' ? 'Nova fatura' : modalMode === 'auto30' ? 'Fatura automática (30 dias)' : modalMode === 'edit' ? 'Editar fatura' : 'Detalhes da fatura'}
            </h3>
            <button type="button" onClick={() => setModalOpen(false)} className="rounded p-1.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 transition-colors">
              <X size={20} />
            </button>
          </div>
          <div className="p-6 overflow-y-auto max-h-[70vh]">
            {modalMode === 'view' && modalInvoice && (
              <>
                <div className="space-y-3 mb-6">
                  <div className="flex items-center justify-between p-3 rounded-lg bg-gray-50 dark:bg-gray-800/50 border border-gray-200 dark:border-gray-800/50">
                    <span className="text-sm text-gray-600 dark:text-gray-300">Número</span>
                    <span className="text-sm font-bold text-gray-900 dark:text-white">#{modalInvoice.number || modalInvoice.id.slice(0, 6)}</span>
                  </div>
                  <div className="flex items-center justify-between p-3 rounded-lg bg-gray-50 dark:bg-gray-800/50 border border-gray-200 dark:border-gray-800/50">
                    <span className="text-sm text-gray-600 dark:text-gray-300">Cliente</span>
                    <span className="text-sm font-bold text-gray-900 dark:text-white">{ownerName}</span>
                  </div>
                  <div className="flex items-center justify-between p-3 rounded-lg bg-gray-50 dark:bg-gray-800/50 border border-gray-200 dark:border-gray-800/50">
                    <span className="text-sm text-gray-600 dark:text-gray-300">Valor</span>
                    <span className="text-sm font-bold text-gray-900 dark:text-white">{formatMoney(modalInvoice.amount)}</span>
                  </div>
                  <div className="flex items-center justify-between p-3 rounded-lg bg-gray-50 dark:bg-gray-800/50 border border-gray-200 dark:border-gray-800/50">
                    <span className="text-sm text-gray-600 dark:text-gray-300">Vencimento</span>
                    <span className="text-sm font-bold text-gray-900 dark:text-white">{formatDateBR(modalInvoice.dueDate)}</span>
                  </div>
                  <div className="flex items-center justify-between p-3 rounded-lg bg-gray-50 dark:bg-gray-800/50 border border-gray-200 dark:border-gray-800/50">
                    <span className="text-sm text-gray-600 dark:text-gray-300">Método de pagamento</span>
                    <span className="text-sm text-gray-900 dark:text-white capitalize">{modalInvoice.paymentMethod || 'Não informado'}</span>
                  </div>
                  <div className="flex items-center justify-between p-3 rounded-lg bg-gray-50 dark:bg-gray-800/50 border border-gray-200 dark:border-gray-800/50">
                    <span className="text-sm text-gray-600 dark:text-gray-300">Descrição</span>
                    <span className="text-sm text-gray-900 dark:text-white truncate max-w-xs">{modalInvoice.description || 'Sem descrição'}</span>
                  </div>
                  <div className="flex items-center justify-between p-3 rounded-lg bg-gray-50 dark:bg-gray-800/50 border border-gray-200 dark:border-gray-800/50">
                    <span className="text-sm text-gray-600 dark:text-gray-300">Status</span>
                    <span className={`text-sm font-bold ${STATUS_COLOR[modalInvoice.status || 'pending']}`}>
                      {STATUS_LABELS[modalInvoice.status || 'pending']}
                    </span>
                  </div>
                </div>
                <div className="pt-4 border-t border-gray-200 dark:border-gray-800/50 flex gap-2">
                  <button
                    type="button"
                    onClick={() => { handleMarkPaid(modalInvoice.id); setModalOpen(false) }}
                    disabled={saving}
                    className="flex-1 flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white shadow-md shadow-emerald-500/20 hover:bg-emerald-700 disabled:opacity-60 transition-all"
                  >
                    {saving ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle size={16} />}
                    <span>Marcar como paga</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => { handleEdit(modalInvoice); setModalOpen(false); setModalOpen(true) }}
                    className="flex-1 flex items-center justify-center gap-2 rounded-xl bg-white dark:bg-gray-800 px-4 py-3 text-sm font-semibold text-gray-700 dark:text-gray-200 border border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700/60 transition-colors"
                  >
                    <Edit2 size={16} /> <span>Editar</span>
                  </button>
                </div>
              </>
            )}
            {(modalMode === 'create' || modalMode === 'edit' || modalMode === 'auto30') && (
              <form onSubmit={(e) => { e.preventDefault(); if (modalMode === 'auto30') handleGenerateAuto30(); else if (modalMode === 'create') handleGenerate(); else handleUpdate() }} className="space-y-4">
                {modalMode === 'auto30' && (
                  <div className="rounded-lg bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800/50 p-3 mb-2">
                    <div className="flex items-start gap-2">
                      <Clock size={14} className="text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                      <div className="text-sm text-blue-800 dark:text-blue-300">
                        <p className="font-semibold">Vencimento automático em 30 dias</p>
                        <p className="text-[10px] text-blue-600 dark:text-blue-400">A fatura será criada com vencimento daqui a 30 dias a partir de hoje.</p>
                      </div>
                    </div>
                  </div>
                )}
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-2">Valor (R$)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={form.amount}
                    onChange={(e) => setForm({ ...form, amount: e.target.value })}
                    placeholder="99,90"
                    className="w-full rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                </div>
                {modalMode !== 'auto30' && (
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-2">Vencimento</label>
                    <input
                      type="date"
                      value={form.dueDate}
                      onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
                      className="w-full rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-2">Descrição</label>
                  <input
                    type="text"
                    value={form.description}
                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                    placeholder={modalMode === 'auto30' ? 'Mensalidade automática (30 dias)' : 'Mensalidade'}
                    className="w-full rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-2">Método de pagamento</label>
                  <select
                    value={form.paymentMethod}
                    onChange={(e) => setForm({ ...form, paymentMethod: e.target.value })}
                    className="w-full rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none"
                  >
                    <option value="">Não informado</option>
                    <option value="pix">PIX</option>
                    <option value="boleto">Boleto</option>
                    <option value="cartao">Cartão de crédito</option>
                  </select>
                </div>
                <div className="pt-4 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="px-4 py-2 rounded-lg text-sm font-semibold text-gray-600 dark:text-gray-300 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={saving || (modalMode !== 'auto30' && !form.dueDate) || !form.amount}
                    className="px-4 py-2 rounded-lg text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 disabled:cursor-not-allowed transition-all"
                  >
                    {saving ? 'Salvando...' : modalMode === 'create' ? 'Gerar fatura' : modalMode === 'auto30' ? 'Gerar automática (30 dias)' : 'Salvar alterações'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    )}
    </>
  )
}
