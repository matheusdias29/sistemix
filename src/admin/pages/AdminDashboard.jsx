import React, { useState, useEffect, useMemo } from 'react'
import { listenUsers, updateUser } from '../../services/users'
import { listenAllStores, updateStore } from '../../services/stores'
import { listenAllSubscriptions, updateSubscription } from '../../services/subscriptions'
import { deleteInvoice, getInvoicesByOwner } from '../../services/invoices'
import {
  Users, Store, User, Clock, Ban, X, ChevronDown, ChevronRight, MoreVertical,
  DollarSign, Activity, TrendingUp, AlertCircle, CheckCircle, Mail, Package,
  LayoutDashboard, Menu, LogOut, Search, UserCheck
} from 'lucide-react'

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
const toDateInputValue = (d) => {
  const x = toDate(d); if (!x) return ''
  const pad = (n) => String(n).padStart(2, '0')
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`
}

export default function AdminDashboard() {
  const [users, setUsers] = useState([])
  const [stores, setStores] = useState([])
  const [loading, setLoading] = useState(true)
  const [expandedUsers, setExpandedUsers] = useState({})
  const [openMenuUserId, setOpenMenuUserId] = useState(null)
  const [statusModalUser, setStatusModalUser] = useState(null)
  const [selectedStatus, setSelectedStatus] = useState('ativo')
  const [savingStatus, setSavingStatus] = useState(false)
  const [subs, setSubs] = useState([])
  const [editModalUser, setEditModalUser] = useState(null)
  const [editInvoices, setEditInvoices] = useState([])
  const [editLoading, setEditLoading] = useState(false)
  const [storeDateEdits, setStoreDateEdits] = useState({})
  const [savingStoreDate, setSavingStoreDate] = useState({})
  const [expiryEdit, setExpiryEdit] = useState('')
  const [savingExpiry, setSavingExpiry] = useState(false)

  useEffect(() => {
    const unsubUsers = listenUsers((list) => { setUsers(list); setLoading(false) })
    const unsubStores = listenAllStores((list) => setStores(list))
    const unsubSubs = listenAllSubscriptions((list) => setSubs(list))
    return () => { unsubUsers && unsubUsers(); unsubStores && unsubStores(); unsubSubs && unsubSubs() }
  }, [])

  const subsMap = useMemo(() => {
    const m = {}; ;(subs || []).forEach(s => { if (s?.id) m[s.ownerId || s.id] = s })
    return m
  }, [subs])

  const stats = useMemo(() => {
    const now = new Date()
    const totalUsers = users.length
    const activeUsers = users.filter(u => !u.trial && u.status === 'ativo').length
    const trialUsers = users.filter(u => u.trial || !!subsMap[u.id]?.trialEnd).length
    const totalStores = stores.length
    const activeStores = stores.filter(s => s.status === 'ativo').length
    const totalRevenue = users.reduce((acc, u) => acc + (Number(u.monthlyPrice || 0) || 0), 0)
    const growth = totalUsers > 0 ? Math.round((activeUsers / totalUsers) * 100) : 0
    return { totalUsers, activeUsers, trialUsers, totalStores, activeStores, totalRevenue, growth }
  }, [users, stores, subsMap])

  const recentActivity = useMemo(() => {
    const items = []
    ;(stores || []).slice(0, 5).forEach(s => {
      items.push({ icon: Store, color: 'text-blue-500', title: 'Nova loja cadastrada', subtitle: s.name || s.storeName || 'Loja', time: 'Hoje' })
    })
    ;(users || []).slice(0, 5).forEach(u => {
      items.push({ icon: User, color: 'text-indigo-500', title: 'Novo usuário', subtitle: u.name || u.email, time: 'Hoje' })
    })
    return items.slice(0, 6)
  }, [users, stores])

  const userStatusLabel = (status) => {
    const labels = { ativo: 'Ativo', inativo: 'Inativo', bloqueado: 'Bloqueado', pendente: 'Pendente' }
    return labels[status] || status
  }
  const statusColor = (status) => {
    const map = { ativo: 'text-green-600 bg-green-50 dark:bg-green-900/20 dark:text-green-400 border-green-200 dark:border-green-800',
      inativo: 'text-yellow-600 bg-yellow-50 dark:bg-yellow-900/20 dark:text-yellow-400 border-yellow-200 dark:border-yellow-800',
      bloqueado: 'text-red-600 bg-red-50 dark:bg-red-900/20 dark:text-red-400 border-red-200 dark:border-red-800',
      pendente: 'text-blue-600 bg-blue-50 dark:bg-blue-900/20 dark:text-blue-400 border-blue-200 dark:border-blue-800' }
    return map[status] || map.ativo
  }

  const handleOpenStatusModal = (user) => { setStatusModalUser(user); setSelectedStatus(user.status || 'ativo') }
  const handleCloseStatusModal = () => setStatusModalUser(null)
  const handleSaveStatus = async () => {
    if (!statusModalUser) return
    setSavingStatus(true)
    try {
      await updateUser(statusModalUser.id, { status: selectedStatus })
      handleCloseStatusModal()
    } catch (e) { alert('Erro ao atualizar status') }
    finally { setSavingStatus(false) }
  }

  const openEditModal = async (user) => {
    const sub = subsMap[user.id]
    const trialEnd = normalizeDate(sub?.trialEnd) || (user.trialValidUntil ? normalizeDate(user.trialValidUntil) : null)
    const nextDue = normalizeDate(sub?.nextDueDate)
    const refDate = trialEnd || nextDue
    setExpiryEdit(toDateInputValue(refDate))
    setEditModalUser(user)
    setEditInvoices([])
    setEditLoading(true)
    try {
      const invs = await getInvoicesByOwner(user.id)
      setEditInvoices(invs || [])
    } catch { setEditInvoices([]) }
    finally { setEditLoading(false) }
  }
  const closeEditModal = () => setEditModalUser(null)
  const handleSaveExpiry = async () => {
    if (!editModalUser) return
    setSavingExpiry(true)
    try {
      const updates = { trialValidUntil: expiryEdit || null }
      await updateUser(editModalUser.id, updates)
      closeEditModal()
    } catch { alert('Erro ao salvar validade') }
    finally { setSavingExpiry(false) }
  }

  const handleDeleteUser = async (userId) => {
    if (!window.confirm('Tem certeza que deseja excluir este usuário?')) return
    try { await deleteUser(userId) } catch { alert('Erro ao excluir usuário') }
  }

  const normalizeDate = (d) => {
    const x = toDate(d); if (!x) return null
    const pad = (n) => String(n).padStart(2, '0')
    return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`
  }

  const statCards = [
    { label: 'Usuários totais', value: stats.totalUsers, icon: Users, color: 'from-blue-500 to-blue-600', sub: 'Contas cadastradas', trend: '+12%' },
    { label: 'Ativos', value: stats.activeUsers, icon: UserCheck, color: 'from-green-500 to-green-600', sub: 'Sem restrições', trend: stats.growth + '% ativos' },
    { label: 'Em teste', value: stats.trialUsers, icon: Clock, color: 'from-amber-400 to-amber-500', sub: 'Período de avaliação', trend: 'Acompanhar' },
    { label: 'Lojas', value: stats.totalStores, icon: Store, color: 'from-indigo-500 to-indigo-600', sub: 'Lojas na plataforma', trend: stats.activeStores + ' ativas' },
    { label: 'Receita mensal', value: formatMoney(stats.totalRevenue), icon: DollarSign, color: 'from-emerald-500 to-emerald-600', sub: 'Faturamento estimado', trend: '+8% mês' },
    { label: 'Pagamentos', icon: Activity, color: 'from-rose-500 to-rose-600', sub: 'Gateway ativo', trend: 'Sem atrasos' },
  ]

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-950 text-gray-900 dark:text-gray-100">
      <div className="flex flex-col lg:flex-row h-screen overflow-hidden">
        {/* Sidebar */}
        <aside className="fixed lg:relative lg:w-64 bg-white dark:bg-gray-900 border-r border-gray-200 dark:border-gray-800 z-20 flex flex-col h-full shadow-lg lg:shadow-none">
          <div className="flex items-center justify-between px-6 py-6 border-b border-gray-200 dark:border-gray-800">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 shrink-0 rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 shadow-lg shadow-blue-900/30 flex items-center justify-center">
                <LayoutDashboard size={20} className="text-white" />
              </div>
              <div>
                <div className="text-sm font-bold tracking-tight text-gray-900 dark:text-white">Sistemix</div>
                <div className="text-[10px] font-medium uppercase tracking-widest text-gray-400 dark:text-gray-500">Painel Admin</div>
              </div>
            </div>
            <button type="button" aria-label="Fechar menu" className="lg:hidden p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg transition-colors">
              <X size={20} />
            </button>
          </div>

          <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
            {[
              { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, description: 'Indicadores e faturamento' },
              { id: 'stores', label: 'Lojas', icon: Store, description: 'Lojas cadastradas' },
              { id: 'users', label: 'Usuários', icon: Users, description: 'Contas e acessos' },
              { id: 'plans', label: 'Planos', icon: LayoutDashboard, description: 'Assinaturas e preços' },
              { id: 'trials', label: 'Em teste', icon: Clock, description: 'Período de avaliação' },
              { id: 'payments', label: 'Pagamentos', icon: DollarSign, description: 'Gateway e faturas' },
              { id: 'notifications', label: 'Notificações', icon: Mail, description: 'Avisos às lojas' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                className={`flex items-center gap-3 w-full px-4 py-3 rounded-xl text-left transition-all ${
                  'bg-gray-100 text-blue-600 shadow-sm shadow-blue-900/20'
                }`}
              >
                <item.icon size={18} className="text-blue-600" />
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-gray-900 dark:text-white">{item.label}</div>
                  <div className="text-[10px] text-gray-400 dark:text-gray-500">{item.description}</div>
                </div>
              </button>
            ))}
          </nav>

          <div className="p-4 border-t border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-gray-900/50">
            <button type="button" className="w-full flex items-center gap-3 px-4 py-3 text-sm font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-xl transition-colors">
              <LogOut size={18} className="text-red-600 dark:text-red-400" />
              Sair
            </button>
          </div>
        </aside>

        {/* Conteúdo principal */}
        <main className="flex-1 overflow-y-auto bg-gray-50 dark:bg-gray-950 p-6 lg:p-8">
          {/* Header */}
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 mb-8">
            <div>
              <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Dashboard</h1>
              <p className="text-gray-500 dark:text-gray-400 text-sm">Visão geral da plataforma Sistemix</p>
            </div>
            <div className="flex items-center gap-3">
              <div className="relative">
                <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="text"
                  placeholder="Buscar usuários, lojas..."
                  className="pl-10 pr-4 py-2.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-sm text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all"
                />
              </div>
              <div className="h-10 w-10 rounded-full bg-gradient-to-r from-blue-500 to-indigo-600 flex items-center justify-center text-white font-medium shadow-lg shadow-blue-900/30">
                AD
              </div>
            </div>
          </div>

          {/* Cards de estatísticas */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 mb-8">
            {statCards.map((card, i) => (
              <div key={card.label} className="rounded-2xl p-5 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 shadow-sm hover:shadow-md transition-shadow relative overflow-hidden group">
                <div className="absolute right-4 top-4 opacity-0 group-hover:opacity-100 transition-opacity">
                  <card.icon size={20} className={card.color === 'from-blue-500 to-blue-600' ? 'text-blue-400' : card.color === 'from-green-500 to-green-600' ? 'text-green-400' : card.color === 'from-amber-400 to-amber-500' ? 'text-amber-400' : card.color === 'from-indigo-500 to-indigo-600' ? 'text-indigo-400' : card.color === 'from-emerald-500 to-emerald-600' ? 'text-emerald-400' : card.color === 'from-rose-500 to-rose-600' ? 'text-rose-400' : 'text-gray-400'} />
                </div>
                <div className="flex items-center justify-between mb-2">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-gray-400 dark:text-gray-500">{card.label}</div>
                </div>
                <div className="text-2xl font-bold text-gray-900 dark:text-white mb-1">{card.value}</div>
                <div className="text-[11px] text-gray-400 dark:text-gray-500">{card.sub}</div>
                <div className="mt-3 pt-2 border-t border-gray-100 dark:border-gray-800">
                  <div className="flex items-center gap-1">
                    <TrendingUp size={12} className="text-emerald-500" />
                    <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">{card.trend}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Gráfico de atividade resumido + lista */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 rounded-2xl p-5 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 shadow-sm">
              <div className="flex items-center justify-between mb-5">
                <div>
                  <h2 className="text-lg font-bold text-gray-900 dark:text-white">Atividade recente</h2>
                  <p className="text-gray-500 dark:text-gray-400 text-sm">Últimos movimentos na plataforma</p>
                </div>
                <button type="button" className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:text-blue-500">Ver tudo</button>
              </div>
              <div className="space-y-3">
                {recentActivity.map((item, i) => (
                  <div key={i} className="flex items-center gap-4 p-3 rounded-xl bg-gray-50 dark:bg-gray-900/50 border border-transparent hover:border-gray-200 dark:hover:border-gray-800 transition-colors">
                    <div className="h-10 w-10 rounded-xl flex items-center justify-center bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400">
                      <item.icon size={18} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium text-gray-900 dark:text-white">{item.title}</div>
                      <div className="text-xs text-gray-400 dark:text-gray-500">{item.subtitle}</div>
                    </div>
                    <div className="text-[10px] text-gray-400 dark:text-gray-500">{item.time}</div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-2xl p-5 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 shadow-sm">
              <div className="flex items-center justify-between mb-5">
                <div>
                  <h2 className="text-lg font-bold text-gray-900 dark:text-white">Ações rápidas</h2>
                  <p className="text-gray-500 dark:text-gray-400 text-sm">Atalhos para tarefas comuns</p>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3">
                {[ { label: 'Cadastrar loja', icon: Store, action: 'Cadastre uma nova loja na plataforma' },
                  { label: 'Convidar usuário', icon: UserPlusIcon, action: 'Adicione um novo usuário ao sistema' },
                  { label: 'Ver planos', icon: LayoutDashboard, action: 'Gerencie planos e preços de assinatura' },
                  { label: 'Pagamentos', icon: DollarSign, action: 'Acompanhe faturas e pagamentos pendentes' },
                ].map((a, i) => (
                  <button key={a.label} type="button" className="flex items-center gap-3 px-4 py-3 rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 text-gray-900 dark:text-white hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors text-left w-full">
                    <a.icon size={18} className="text-gray-400" />
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium">{a.label}</div>
                      <div className="text-[11px] text-gray-400 dark:text-gray-500">{a.action}</div>
                    </div>
                    <ChevronRight size={14} className="text-gray-400" />
                  </button>
                ))}
              </div>
            </div>
          </div>
        </main>
      </div>

      {/* Modal de status */}
      {statusModalUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-gray-900 rounded-2xl border border-gray-200 dark:border-gray-800 shadow-xl w-full max-w-sm p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold text-gray-900 dark:text-white">Status do usuário</h2>
              <button type="button" onClick={handleCloseStatusModal} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 transition-colors">
                <X size={20} />
              </button>
            </div>
            <p className="text-gray-600 dark:text-gray-300 text-sm mb-6">{statusModalUser.name || statusModalUser.email}</p>
            <div className="space-y-3">
              {['ativo', 'inativo', 'bloqueado', 'pendente'].map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSelectedStatus(s)}
                  className={`w-full px-4 py-3 rounded-xl text-left transition-all border ${
                    selectedStatus === s
                      ? 'bg-blue-50 dark:bg-blue-900/30 border-blue-500 dark:border-blue-500 text-blue-600 dark:text-blue-400 font-medium shadow-sm'
                      : 'bg-transparent border-transparent text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span>{userStatusLabel(s)}</span>
                    {selectedStatus === s && <CheckCircle size={16} className="text-blue-500" />}
                  </div>
                </button>
              ))}
            </div>
            <div className="mt-6 flex items-center gap-3">
              <button type="button" onClick={handleCloseStatusModal} disabled={savingStatus} className="flex-1 px-4 py-2.5 rounded-xl bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 font-medium disabled:opacity-50 transition-colors">
                Cancelar
              </button>
              <button type="button" onClick={handleSaveStatus} disabled={savingStatus} className="px-4 py-2.5 rounded-xl bg-blue-600 text-white font-medium disabled:opacity-50 transition-colors hover:bg-blue-700">
                Salvar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de validade / edição */}
      {editModalUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-gray-900 rounded-2xl border border-gray-200 dark:border-gray-800 shadow-xl w-full max-w-md p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold text-gray-900 dark:text-white">Editar usuário</h2>
              <button type="button" onClick={closeEditModal} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 transition-colors">
                <X size={20} />
              </button>
            </div>
            <p className="text-gray-600 dark:text-gray-300 text-sm mb-6">{editModalUser.name || editModalUser.email}</p>
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 uppercase mb-1">Data de validade do teste</label>
                <input
                  type="date"
                  value={expiryEdit}
                  onChange={(e) => setExpiryEdit(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-sm text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  disabled={savingExpiry}
                />
              </div>
              {editLoading && <div className="text-xs text-gray-400 dark:text-gray-500">Carregando faturas...</div>}
              {!editLoading && editInvoices.length > 0 && (
                <div>
                  <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 uppercase mb-2">Faturas recentes</label>
                  <div className="space-y-2">
                    {editInvoices.slice(0, 5).map((inv, i) => (
                      <div key={i} className="flex items-center justify-between px-3 py-2 rounded-lg bg-gray-50 dark:bg-gray-800/50 text-sm">
                        <span className="text-gray-700 dark:text-gray-300">{inv.description || 'Fatura'}</span>
                        <span className="font-medium text-gray-900 dark:text-white">{formatMoney(inv.amount || 0)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <div className="mt-6 flex items-center gap-3">
              <button type="button" onClick={closeEditModal} disabled={savingExpiry} className="flex-1 px-4 py-2.5 rounded-xl bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 font-medium disabled:opacity-50 transition-colors">
                Cancelar
              </button>
              <button type="button" onClick={handleSaveExpiry} disabled={savingExpiry || !expiryEdit} className="px-4 py-2.5 rounded-xl bg-indigo-600 text-white font-medium disabled:opacity-50 transition-colors hover:bg-indigo-700">
                Salvar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function UserPlusIcon({ className }) { return <Users size={20} className={className} /> }