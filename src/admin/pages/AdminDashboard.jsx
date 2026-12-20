import React, { useState, useEffect, useMemo } from 'react'
import { listenUsers, updateUser, deleteUser, addUser } from '../../services/users'
import { listenAllStores, updateStore, addStore } from '../../services/stores'
import { listenAllSubscriptions, updateSubscription } from '../../services/subscriptions'
import { deleteInvoice, getInvoicesByOwner } from '../../services/invoices'
import CreateStoreModal from '../components/CreateStoreModal'
import CreateUserModal from '../components/CreateUserModal'
import {
  Users, Store, User, Clock, X, ChevronDown, ChevronRight, MoreVertical,
  DollarSign, Activity, TrendingUp, AlertCircle, CheckCircle,
  LayoutDashboard, Search, UserCheck, UserPlus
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

export default function AdminDashboard({ onNavigate }) {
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
  const [createStoreOpen, setCreateStoreOpen] = useState(false)
  const [createUserOpen, setCreateUserOpen] = useState(false)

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

  const handleCreateStore = async (storeData) => {
    try {
      await addStore(storeData)
      setCreateStoreOpen(false)
    } catch (error) {
      console.error('Erro ao criar loja:', error)
      alert('Erro ao criar loja: ' + (error?.message || 'Tente novamente'))
    }
  }

  const handleCreateUser = async (userData) => {
    try {
      await addUser(userData)
      setCreateUserOpen(false)
    } catch (error) {
      console.error('Erro ao criar usuário:', error)
      const msg = [error?.code, error?.message].filter(Boolean).join(' — ')
      alert(`Erro ao criar usuário${msg ? `: ${msg}` : ''}`)
    }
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
    { label: 'Usuários totais', value: stats.totalUsers, icon: Users, color: 'from-blue-500 to-blue-600', sub: 'Contas cadastradas', trend: '+12%', view: 'users' },
    { label: 'Ativos', value: stats.activeUsers, icon: UserCheck, color: 'from-green-500 to-green-600', sub: 'Sem restrições', trend: stats.growth + '% ativos', view: 'users' },
    { label: 'Em teste', value: stats.trialUsers, icon: Clock, color: 'from-amber-400 to-amber-500', sub: 'Período de avaliação', trend: 'Acompanhar', view: 'trials' },
    { label: 'Lojas', value: stats.totalStores, icon: Store, color: 'from-indigo-500 to-indigo-600', sub: 'Lojas na plataforma', trend: stats.activeStores + ' ativas', view: 'stores' },
    { label: 'Receita mensal', value: formatMoney(stats.totalRevenue), icon: DollarSign, color: 'from-emerald-500 to-emerald-600', sub: 'Faturamento estimado', trend: '+8% mês', view: 'payments' },
    { label: 'Pagamentos', icon: Activity, color: 'from-rose-500 to-rose-600', sub: 'Gateway ativo', trend: 'Mercado Pago', view: 'payments' },
  ]

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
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
              <button
                key={card.label}
                type="button"
                onClick={() => card.view && onNavigate?.(card.view)}
                className="rounded-2xl p-5 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 shadow-sm hover:shadow-md hover:border-blue-400 dark:hover:border-blue-600 transition-all relative overflow-hidden group text-left cursor-pointer"
              >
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
              </button>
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
                <button
                  type="button"
                  onClick={() => onNavigate?.('stores')}
                  className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:text-blue-500 cursor-pointer"
                >
                  Ver tudo
                </button>
              </div>
              <div className="space-y-3">
                {recentActivity.map((item, i) => (
                  <div
                    key={i}
                    onClick={() => onNavigate?.('stores')}
                    className="flex items-center gap-4 p-3 rounded-xl bg-gray-50 dark:bg-gray-900/50 border border-transparent hover:border-gray-200 dark:hover:border-gray-800 transition-colors cursor-pointer"
                  >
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
                {[
                  {
                    label: 'Cadastrar loja',
                    icon: Store,
                    action: 'Cadastre uma nova loja na plataforma',
                    onClick: () => setCreateStoreOpen(true),
                  },
                  {
                    label: 'Cadastrar usuário',
                    icon: UserPlus,
                    action: 'Adicione um novo usuário ao sistema',
                    onClick: () => setCreateUserOpen(true),
                  },
                  {
                    label: 'Ver planos',
                    icon: LayoutDashboard,
                    action: 'Gerencie planos e preços de assinatura',
                    onClick: () => onNavigate?.('plans'),
                  },
                  {
                    label: 'Pagamentos & Cobrança',
                    icon: DollarSign,
                    action: 'Gateway Mercado Pago e mensalidades',
                    onClick: () => onNavigate?.('payments'),
                  },
                  {
                    label: 'Usuários em teste',
                    icon: Clock,
                    action: 'Acompanhar prazos e avaliações',
                    onClick: () => onNavigate?.('trials'),
                  },
                ].map((a, i) => (
                  <button
                    key={a.label}
                    type="button"
                    onClick={a.onClick}
                    className="flex items-center gap-3 px-4 py-3 rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 text-gray-900 dark:text-white hover:bg-gray-100 dark:hover:bg-gray-800 hover:border-blue-400 dark:hover:border-blue-600 transition-all text-left w-full cursor-pointer group"
                  >
                    <a.icon size={18} className="text-blue-500 group-hover:scale-110 transition-transform" />
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-semibold">{a.label}</div>
                      <div className="text-[11px] text-gray-400 dark:text-gray-500">{a.action}</div>
                    </div>
                    <ChevronRight size={14} className="text-gray-400 group-hover:translate-x-1 transition-transform" />
                  </button>
                ))}
              </div>
            </div>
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

      {/* Modal Criar Loja */}
      {createStoreOpen && (
        <CreateStoreModal open={createStoreOpen} users={users} onClose={() => setCreateStoreOpen(false)} onSave={handleCreateStore} />
      )}

      {/* Modal Criar Usuário */}
      {createUserOpen && (
        <CreateUserModal open={createUserOpen} onClose={() => setCreateUserOpen(false)} onSave={handleCreateUser} />
      )}
    </div>
  )
}

function UserPlusIcon({ className }) { return <Users size={20} className={className} /> }