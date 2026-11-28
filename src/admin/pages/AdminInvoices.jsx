import React, { useEffect, useState, useMemo } from 'react'
import {
  FileText, Search, Filter, Clock, CheckCircle, AlertTriangle,
  Eye, Plus, Trash2, RefreshCw, ChevronDown, X, Loader2,
} from 'lucide-react'
import {
  listenInvoices, getInvoicesByOwner, addInvoice, deleteInvoice,
} from '../../services/invoices'
import { listenUsers as listenAllUsers } from '../../services/users'
import { listenAllStores as listenStores } from '../../services/stores'
import { listenAllSubscriptions } from '../../services/subscriptions'
import { updateDoc, doc, serverTimestamp } from 'firebase/firestore'
import { db } from '../../lib/firebase'

const STATUS_LABELS = {
  pending: 'Pendente',
  paid: 'Paga',
  overdue: 'Em atraso',
  canceled: 'Cancelada',
}

const STATUS_COLOR = {
  pending: 'border-amber-200/50 dark:border-amber-700/40 bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400',
  paid: 'border-emerald-200/50 dark:border-emerald-700/40 bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400',
  overdue: 'border-red-200/50 dark:border-red-700/40 bg-red-50 dark:bg-red-900/30 text-red-700 dark:text-red-400',
  canceled: 'border-gray-200/50 dark:border-gray-700/40 bg-gray-100 dark:bg-gray-800/30 text-gray-600 dark:text-gray-400',
}

const formatMoney = (v) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v || 0)
const toDate = (d) => {
  if (!d) return null
  try {
    if (typeof d?.toDate === 'function') return d.toDate()
    if (typeof d?.seconds === 'number') return new Date(d.seconds * 1000)
    const x = new Date(d)
    return Number.isNaN(x.getTime()) ? null : x
  } catch { return null }
}
const formatDateBR = (d) => {
  const x = toDate(d); if (!x) return '-'
  const pad = (n) => String(n).padStart(2, '0')
  return `${pad(x.getDate())}/${pad(x.getMonth() + 1)}/${x.getFullYear()}`
}

async function updateInvoiceStatus(invoiceId, partial){
  if (!invoiceId) throw new Error('invoiceId é obrigatório')
  const ref = doc(db.collection('invoices'), invoiceId)
  await updateDoc(ref, { ...(partial || {}), updatedAt: serverTimestamp() })
}

export default function AdminInvoices() {
  const [invoices, setInvoices] = useState([])
  const [users, setUsers] = useState([])
  const [stores, setStores] = useState([])
  const [subs, setSubs] = useState([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(null)
  const [feedback, setFeedback] = useState(null)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [ownerFilter, setOwnerFilter] = useState('all')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [modalOpen, setModalOpen] = useState(false)
  const [modalMode, setModalMode] = useState('create')
  const [modalInvoice, setModalInvoice] = useState(null)
  const [form, setForm] = useState({
    ownerId: '',
    amount: '',
    dueDate: '',
    description: 'Assinatura',
    paymentMethod: '',
  })
  const [activeTab, setActiveTab] = useState('all')

  useEffect(() => {
    let mounted = true
    const unsubInv = listenInvoices(null, (list) => {
      if (mounted) { setInvoices(list || []); setLoading(false) }
    })
    const unsubUsers = listenAllUsers((list) => { if (mounted) setUsers(list || []) })
    const unsubStores = listenStores((list) => { if (mounted) setStores(list || []) })
    const unsubSubs = listenAllSubscriptions((list) => { if (mounted) setSubs(list || []) })
    return () => { mounted = false; unsubInv && unsubInv(); unsubUsers && unsubUsers(); unsubStores && unsubStores(); unsubSubs && unsubSubs() }
  }, [])

  const usersMap = useMemo(() => {
    const m = {}
    ;(users || []).forEach(u => { if (u?.id) m[u.id] = u })
    return m
  }, [users])

  const storesMap = useMemo(() => {
    const m = {}
    ;(stores || []).forEach(s => { if (s?.id) m[s.id] = s })
    return m
  }, [stores])

  const subsMap = useMemo(() => {
    const m = {}
    ;(subs || []).forEach(s => { if (s?.id) m[s.ownerId || s.id] = s })
    return m
  }, [subs])

  const enriched = useMemo(() => {
    return (invoices || []).map(inv => {
      const ownerId = inv.clientRef || inv.ownerId
      const user = usersMap[ownerId]
      const store = ownerId ? Object.values(storesMap).find(s => s.ownerId === ownerId) : null
      const sub = subsMap[ownerId]
      const paid = String(inv.status || inv.paymentStatus || '').toLowerCase() === 'paid'
      let status = inv.status || 'pending'
      if (paid) status = 'paid'
      else {
        const due = toDate(inv.dueDate)
        if (due && new Date() > due) status = 'overdue'
      }
      return {
        ...inv,
        _ownerId: ownerId,
        _ownerName: user?.name || user?.email || ownerId,
        _ownerEmail: user?.email || '',
        _storeName: store?.name || '-',
        _subPlan: sub?.planName || '-',
        _status: status,
      }
    })
  }, [invoices, usersMap, storesMap, subsMap])

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim()
    return enriched.filter(inv => {
      const matchesSearch = !q ||
        inv._ownerName.toLowerCase().includes(q) ||
        inv._ownerEmail.toLowerCase().includes(q) ||
        inv._storeName.toLowerCase().includes(q) ||
        inv.id.toLowerCase().includes(q) ||
        String(inv.number || '').toLowerCase().includes(q) ||
        inv.description.toLowerCase().includes(q)
      const matchesStatus = statusFilter === 'all' || inv._status === statusFilter
      const matchesTab = activeTab === 'all' || inv._status === activeTab
      const matchesOwner = ownerFilter === 'all' || inv._ownerId === ownerFilter
      const dFrom = dateFrom ? new Date(dateFrom) : null
      const dTo = dateTo ? new Date(dateTo) : null
      const due = toDate(inv.dueDate)
      const matchesDate = (!dFrom || !due || due >= dFrom) && (!dTo || !due || due <= dTo)
      return matchesSearch && matchesStatus && matchesTab && matchesOwner && matchesDate
    })
  }, [enriched, search, statusFilter, ownerFilter, dateFrom, dateTo, activeTab])

  const stats = useMemo(() => {
    const list = enriched
    const now = new Date()
    return {
      total: list.length,
      pending: list.filter(i => i._status === 'pending' && (!toDate(i.dueDate) || now <= toDate(i.dueDate))).length,
      overdue: list.filter(i => i._status === 'overdue').length,
      paid: list.filter(i => i._status === 'paid').length,
      totalAmount: list.reduce((acc, i) => acc + Number(i.amount || 0), 0),
      pendingAmount: list.filter(i => i._status !== 'paid').reduce((acc, i) => acc + Number(i.amount || 0), 0),
    }
  }, [enriched])

  const ownerOptions = useMemo(() => {
    const seen = new Set()
    const opts = []
    enriched.forEach(inv => {
      if (inv._ownerId && !seen.has(inv._ownerId)) {
        seen.add(inv._ownerId)
        opts.push({ id: inv._ownerId, label: inv._ownerName })
      }
    })
    return opts
  }, [enriched])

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
      handleFeedback('error', 'Erro ao marcar fatura como paga: ' + (e?.message || 'Tente novamente.'))
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (id) => {
    if (!window.confirm('Tem certeza que deseja excluir esta fatura?')) return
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
    setSaving(true)
    try {
      const ownerId = form.ownerId
      const amount = Number(form.amount || 0)
      const dueDate = form.dueDate
      const description = form.description || 'Assinatura'
      const paymentMethod = form.paymentMethod || ''
      if (!ownerId || !amount || !dueDate) {
        handleFeedback('error', 'Preencha cliente, valor e vencimento.')
        return
      }
      await addInvoice({ ownerId, amount, dueDate, paymentMethod, clientRef: ownerId, description })
      setForm({ ownerId: '', amount: '', dueDate: '', description: 'Assinatura', paymentMethod: '' })
      setModalOpen(false)
      handleFeedback('success', 'Fatura gerada com sucesso.')
    } catch (e) {
      handleFeedback('error', 'Erro ao gerar fatura: ' + (e?.message || 'Tente novamente.'))
    } finally {
      setSaving(false)
    }
  }

  const handleView = (inv) => {
    setModalInvoice(inv)
    setModalMode('view')
    setModalOpen(true)
  }

  const handleCreate = () => {
    setModalInvoice(null)
    setModalMode('create')
    setForm({ ownerId: '', amount: '', dueDate: '', description: 'Assinatura', paymentMethod: '' })
    setModalOpen(true)
  }

  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-2">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 shrink-0 rounded-xl bg-blue-600 flex items-center justify-center text-white shadow-lg shadow-blue-500/30">
            <FileText size={22} />
          </div>
          <div>
            <h1 className="text-lg font-bold text-gray-900 dark:text-white">Faturas</h1>
            <p className="text-xs text-gray-500 dark:text-gray-400">Gerencie faturas, vencimentos e pagamentos de todos os clientes.</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 sm:flex-nowrap sm:justify-end">
          <button
            type="button"
            onClick={handleCreate}
            disabled={loading || saving}
            className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-md shadow-blue-500/20 hover:bg-blue-700 disabled:opacity-60 transition-all"
          >
            <Plus size={14} /> Nova fatura
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-xl bg-white dark:bg-gray-800 px-4 py-2 text-sm font-semibold text-gray-700 dark:text-gray-200 border border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-all disabled:opacity-60"
          >
            <RefreshCw size={14} /> Atualizar
          </button>
        </div>
      </div>

      {feedback && (
        <div className={`rounded-xl p-3 flex items-center gap-3 border ${
          feedback.type === 'success' ? 'border-emerald-200 bg-emerald-50/50 text-emerald-800 dark:text-emerald-400' :
          'border-red-200 bg-red-50/50 text-red-800 dark:text-red-400'
        }`}>
          <div className={`shrink-0 ${feedback.type === 'success' ? 'text-emerald-500' : 'text-red-500'}`}>
            {feedback.type === 'success' ? <CheckCircle size={18} /> : <AlertTriangle size={18} />}
          </div>
          <span className="text-sm">{feedback.message}</span>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard title="Total" value={stats.total} sub={formatMoney(stats.totalAmount)} icon={<FileText size={20} className="text-gray-400 dark:text-gray-500" />} />
        <StatCard title="Pendentes" value={stats.pending} sub={formatMoney(stats.pendingAmount)} icon={<Clock size={20} className="text-amber-500" />} />
        <StatCard title="Em atraso" value={stats.overdue} sub="Requer atenção" icon={<AlertTriangle size={20} className="text-red-500" />} />
        <StatCard title="Pagas" value={stats.paid} sub="Recebido" icon={<CheckCircle size={20} className="text-emerald-500" />} />
      </div>

      <div className="rounded-xl p-4 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 shadow-sm">
        <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="flex items-center gap-2">
            <Search size={16} className="text-gray-400 shrink-0" />
            <input
              type="text"
              placeholder="Buscar cliente, loja, descrição ou ID"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="flex-1 bg-transparent border-b border-gray-300 dark:border-gray-600 focus:border-blue-500 dark:focus:border-blue-400 outline-none text-sm px-1 py-2 transition-colors"
            />
          </div>
          <div>
            <label className="block text-[10px] uppercase font-bold text-gray-400 mb-1">Status</label>
            <select
              value={statusFilter}
              onChange={(e) => { setStatusFilter(e.target.value); setActiveTab('all') }}
              className="w-full bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg text-xs px-2 py-1.5 text-gray-700 dark:text-gray-200 focus:ring-1 focus:ring-blue-500 outline-none"
            >
              <option value="all">Todos</option>
              <option value="pending">Pendente</option>
              <option value="paid">Paga</option>
              <option value="overdue">Em atraso</option>
              <option value="canceled">Cancelada</option>
            </select>
          </div>
          <div>
            <label className="block text-[10px] uppercase font-bold text-gray-400 mb-1">Cliente</label>
            <select
              value={ownerFilter}
              onChange={(e) => { setOwnerFilter(e.target.value); setActiveTab('all') }}
              className="w-full bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg text-xs px-2 py-1.5 text-gray-700 dark:text-gray-200 focus:ring-1 focus:ring-blue-500 outline-none"
            >
              <option value="all">Todos os clientes</option>
              {ownerOptions.map(o => (
                <option key={o.id} value={o.id}>{o.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[10px] uppercase font-bold text-gray-400 mb-1">Vencimento de</label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="w-full bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg text-xs px-2 py-1.5 text-gray-700 dark:text-gray-200 focus:ring-1 focus:ring-blue-500 outline-none"
            />
          </div>
          <div>
            <label className="block text-[10px] uppercase font-bold text-gray-400 mb-1">até</label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="w-full bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg text-xs px-2 py-1.5 text-gray-700 dark:text-gray-200 focus:ring-1 focus:ring-blue-500 outline-none"
            />
          </div>
          <div className="flex items-end">
            <button
              type="button"
              onClick={() => { setSearch(''); setStatusFilter('all'); setOwnerFilter('all'); setDateFrom(''); setDateTo(''); setActiveTab('all') }}
              className="text-xs font-semibold text-red-500 hover:text-red-700 dark:hover:text-red-400 px-2 py-1.5"
            >
              Limpar filtros
            </button>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap gap-1">
          {[['all', 'Todos'], ['pending', 'Pendentes'], ['paid', 'Pagas'], ['overdue', 'Atrasadas']].map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => { setActiveTab(key); setStatusFilter(key === 'all' ? 'all' : key) }}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-all ${
                activeTab === key
                  ? 'bg-blue-600 text-white border-blue-600 shadow-sm shadow-blue-500/20'
                  : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700/60'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-xl overflow-hidden bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-gray-50/80 dark:bg-gray-800/50 border-b border-gray-200 dark:border-gray-800 text-[10px] font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
              <tr>
                <th className="px-4 py-3 whitespace-nowrap">Nº</th>
                <th className="px-4 py-3 whitespace-nowrap">Cliente</th>
                <th className="px-4 py-3 whitespace-nowrap">Loja</th>
                <th className="px-4 py-3 whitespace-nowrap">Valor</th>
                <th className="px-4 py-3 whitespace-nowrap">Vencimento</th>
                <th className="px-4 py-3 whitespace-nowrap">Status</th>
                <th className="px-4 py-3 whitespace-nowrap text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-gray-500 dark:text-gray-400">
                    <Loader2 size={20} className="animate-spin shrink-0 mb-2" /> Carregando faturas...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-gray-500 dark:text-gray-400">
                    Nenhuma fatura encontrada com os filtros aplicados.
                  </td>
                </tr>
              ) : (
                filtered.map(inv => {
                  const paid = inv._status === 'paid'
                  const overdue = inv._status === 'overdue'
                  return (
                    <tr key={inv.id} className={`hover:bg-gray-50 dark:hover:bg-gray-800/40 transition-colors ${paid ? 'bg-emerald-50/40 dark:bg-emerald-900/10' : ''}`}>
                      <td className="px-4 py-3 whitespace-nowrap font-mono text-xs text-gray-500 dark:text-gray-400">
                        #{inv.number || inv.id.slice(0, 6)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <div className="h-7 w-7 shrink-0 rounded-full bg-gray-100 dark:bg-gray-800 flex items-center justify-center text-[10px] font-bold text-gray-600 dark:text-gray-300">
                            {inv._ownerName?.charAt(0)?.toUpperCase() || 'U'}
                          </div>
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-gray-900 dark:text-white truncate">{inv._ownerName}</div>
                            <div className="text-[10px] text-gray-400 dark:text-gray-500 truncate">{inv._ownerEmail}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-gray-600 dark:text-gray-300">
                        {inv._storeName}
                        {inv._subPlan && inv._subPlan !== '-' && (
                          <div className="text-[10px] text-gray-500 dark:text-gray-400 mt-0.5">{inv._subPlan}</div>
                        )}
                      </td>
                      <td className="px-4 py-3 font-medium text-gray-900 dark:text-white">{formatMoney(inv.amount)}</td>
                      <td className="px-4 py-3 whitespace-nowrap text-xs">
                        <div className={`flex items-center gap-1 ${overdue ? 'text-red-600 dark:text-red-400 font-bold' : 'text-gray-600 dark:text-gray-400'}`}>
                          {formatDateBR(inv.dueDate)}
                          {overdue && <span className="text-[10px] bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300 px-1.5 py-0.5 rounded ml-1">atrasada</span>}
                        </div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${STATUS_COLOR[inv._status]}`}>
                          {STATUS_LABELS[inv._status]}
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
                          {!paid && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleMarkPaid(inv.id)}
                                disabled={saving}
                                className={`p-1.5 rounded text-xs font-bold transition-all ${
                                  saving ? 'opacity-50 cursor-not-allowed' :
                                  'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-900/20 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 border border-emerald-200/50 dark:border-emerald-700/40'
                                }`}
                                title="Marcar como paga"
                              >
                                <CheckCircle size={14} />
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDelete(inv.id)}
                            disabled={deleting === inv.id}
                            className="p-1.5 rounded text-gray-400 hover:text-red-600 dark:hover:text-red-400 transition-colors"
                            title="Excluir"
                          >
                            <Trash2 size={14} />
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
        {filtered.length > 0 && (
          <div className="px-4 py-3 border-t border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-gray-800/50 flex items-center justify-between">
            <span className="text-xs text-gray-500 dark:text-gray-400">
              {filtered.length} de {enriched.length} fatura(s)
            </span>
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-gray-700 dark:text-gray-200">Total exibido:</span>
              <span className="text-xs font-bold text-gray-900 dark:text-white">{formatMoney(filtered.reduce((a, i) => a + Number(i.amount || 0), 0))}</span>
            </div>
          </div>
        )}
      </div>

      <div
        className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center"
        onClick={() => setModalOpen(false)}
      >
        <div className="bg-white dark:bg-gray-900 rounded-2xl shadow-2xl w-full max-w-lg mx-4 max-h-[90vh] flex flex-col border border-gray-200 dark:border-gray-800" onClick={(e) => e.stopPropagation()}>
          <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 dark:border-gray-800">
            <h3 className="text-base font-bold text-gray-900 dark:text-white">
              {modalMode === 'create' ? 'Gerar nova fatura' : 'Detalhes da fatura'}
            </h3>
            <button type="button" onClick={() => setModalOpen(false)} className="rounded p-1.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 transition-colors">
              <X size={20} />
            </button>
          </div>
          <div className="p-6 overflow-y-auto max-h-[70vh]">
            {modalMode === 'view' && modalInvoice && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6">
                  <InfoCard label="Número" value={`#${modalInvoice.number || modalInvoice.id.slice(0, 6)}`} />
                  <InfoCard label="Cliente" value={modalInvoice._ownerName} />
                  <InfoCard label="Loja" value={modalInvoice._storeName} />
                  <InfoCard label="Plano" value={modalInvoice._subPlan} />
                </div>
                <div className="space-y-3 mb-6">
                  <div className="flex items-center justify-between p-3 rounded-lg bg-gray-50 dark:bg-gray-800/50 border border-gray-200 dark:border-gray-800/50">
                    <span className="text-sm text-gray-600 dark:text-gray-300">Valor</span>
                    <span className="text-sm font-bold text-gray-900 dark:text-white">{formatMoney(modalInvoice.amount)}</span>
                  </div>
                  <div className="flex items-center justify-between p-3 rounded-lg bg-gray-50 dark:bg-gray-800/50 border border-gray-200 dark:border-gray-800/50">
                    <span className="text-sm text-gray-600 dark:text-gray-300">Vencimento</span>
                    <span className="text-sm font-bold text-gray-900 dark:text-white">{formatDateBR(modalInvoice.dueDate)}</span>
                  </div>
                  <div className="flex items-center justify-between p-3 rounded-lg bg-gray-50 dark:bg-gray-800/50 border border-gray-200 dark:border-gray-800/50">
                    <span className="text-sm text-gray-600 dark:text-gray-300">Status</span>
                    <span className={`text-sm font-bold ${STATUS_COLOR[modalInvoice._status]}`}>{STATUS_LABELS[modalInvoice._status]}</span>
                  </div>
                  {modalInvoice.description && (
                    <div className="flex items-center justify-between p-3 rounded-lg bg-gray-50 dark:bg-gray-800/50 border border-gray-200 dark:border-gray-800/50">
                      <span className="text-sm text-gray-600 dark:text-gray-300">Descrição</span>
                      <span className="text-sm text-gray-900 dark:text-white truncate max-w-xs">{modalInvoice.description}</span>
                    </div>
                  )}
                </div>
                {modalInvoice._status !== 'paid' && (
                  <div className="pt-4 border-t border-gray-200 dark:border-gray-800/50">
                    <button
                      type="button"
                      onClick={() => { handleMarkPaid(modalInvoice.id); setModalOpen(false) }}
                      disabled={saving}
                      className="w-full flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white shadow-md shadow-emerald-500/20 hover:bg-emerald-700 disabled:opacity-60 transition-all"
                    >
                      {saving ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle size={16} />}
                      <span>Marcar como paga</span>
                    </button>
                  </div>
                )}
              </>
            )}
            {modalMode === 'create' && (
              <form onSubmit={(e) => { e.preventDefault(); handleGenerate() }} className="space-y-4">
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-2">Cliente (dono)</label>
                  <select
                    value={form.ownerId}
                    onChange={(e) => setForm({ ...form, ownerId: e.target.value })}
                    required
                    className="w-full rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none"
                  >
                    <option value="">Selecione um cliente</option>
                    {ownerOptions.map(o => (
                      <option key={o.id} value={o.id}>{o.label}</option>
                    ))}
                  </select>
                </div>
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
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-2">Vencimento</label>
                  <input
                    type="date"
                    value={form.dueDate}
                    onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
                    className="w-full rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-2">Descrição</label>
                  <input
                    type="text"
                    value={form.description}
                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                    placeholder="Assinatura mensal"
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
                    disabled={saving || !form.ownerId || !form.amount || !form.dueDate}
                    className="px-4 py-2 rounded-lg text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 disabled:cursor-not-allowed transition-all"
                  >
                    {saving ? 'Gerando...' : 'Gerar fatura'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

function StatCard({ title, value, sub, icon }) {
  return (
    <div className="rounded-xl p-4 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 shadow-sm">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500">{title}</p>
          <p className="text-2xl font-bold text-gray-900 dark:text-white mt-0.5">{value}</p>
          <p className="text-[10px] text-gray-500 dark:text-gray-400 mt-1">{sub}</p>
        </div>
        <div className="p-2 rounded-lg bg-gray-100 dark:bg-gray-800 text-gray-500 dark:text-gray-400">{icon}</div>
      </div>
    </div>
  )
}

function InfoCard({ label, value }) {
  return (
    <div className="p-3 rounded-lg bg-gray-50 dark:bg-gray-800/50 border border-gray-200 dark:border-gray-800/50">
      <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500 mb-1">{label}</p>
      <p className="text-sm font-medium text-gray-900 dark:text-white">{value}</p>
    </div>
  )
}
