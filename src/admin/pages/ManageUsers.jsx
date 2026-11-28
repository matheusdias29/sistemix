import React, { useState, useEffect, useMemo } from 'react'
import {
  Users,
  Plus,
  Search,
  Loader2,
  Mail,
  Phone,
  Store,
  Calendar,
  Edit2,
  Trash2,
  Check,
  Copy,
  X,
  AlertTriangle,
  UserCheck,
  Clock,
  ShieldCheck,
  LayoutGrid,
  List,
  ExternalLink,
  MessageCircle,
  Power,
  FileText,
  Filter,
} from 'lucide-react'
import { listenUsers, addUser, deleteUser, updateUser } from '../../services/users'
import { listenAllStores } from '../../services/stores'
import CreateUserModal from '../components/CreateUserModal'
import UserInvoicesDrawer from '../components/UserInvoices'

export default function ManageUsers() {
  const [users, setUsers] = useState([])
  const [stores, setStores] = useState([])
  const [loading, setLoading] = useState(true)
  const [showModal, setShowModal] = useState(false)
  const [editingUser, setEditingUser] = useState(null)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all') // 'all' | 'active' | 'inactive' | 'trial'
  const [viewMode, setViewMode] = useState('grid') // 'grid' | 'table'
  const [copiedId, setCopiedId] = useState(null)
  const [showInvoicesDrawer, setShowInvoicesDrawer] = useState(false)
  const [invoicesUserId, setInvoicesUserId] = useState(null)
  const [invoicesUserName, setInvoicesUserName] = useState('')

  // Delete modal state
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [deleting, setDeleting] = useState(false)

  // Quick toggle status loading
  const [togglingStatusId, setTogglingStatusId] = useState(null)
  const [togglingExemptId, setTogglingExemptId] = useState(null)

  useEffect(() => {
    const unsubUsers = listenUsers((data) => {
      setUsers(data || [])
      setLoading(false)
    })

    const unsubStores = listenAllStores((data) => {
      setStores(data || [])
    })

    return () => {
      unsubUsers()
      unsubStores()
    }
  }, [])

  // Agrupamento de lojas por ownerId
  const userStoresMap = useMemo(() => {
    const map = {}
    stores.forEach((s) => {
      if (s.ownerId) {
        if (!map[s.ownerId]) map[s.ownerId] = []
        map[s.ownerId].push(s)
      }
    })
    return map
  }, [stores])

  // Estatísticas dos usuários
  const stats = useMemo(() => {
    const total = users.length
    const active = users.filter((u) => u.active !== false).length
    const exempt = users.filter((u) => !!(u.isentoMensalidade || u.isento)).length
    const trials = users.filter((u) => u.trial || u.trialValidUntil).length
    const storeOwners = users.filter((u) => (userStoresMap[u.id] || []).length > 0).length
    const activePercent = total > 0 ? Math.round((active / total) * 100) : 0

    return {
      total,
      active,
      exempt,
      trials,
      storeOwners,
      activePercent,
    }
  }, [users, userStoresMap])

  // Usuários filtrados
  const filteredUsers = useMemo(() => {
    return users.filter((u) => {
      const q = search.toLowerCase().trim()
      const matchesSearch =
        !q ||
        u.name?.toLowerCase().includes(q) ||
        u.email?.toLowerCase().includes(q) ||
        (u.whatsapp || '').toLowerCase().includes(q)

      let matchesStatus = true
      if (statusFilter === 'active') matchesStatus = u.active !== false
      else if (statusFilter === 'inactive') matchesStatus = u.active === false
      else if (statusFilter === 'trial') matchesStatus = !!u.trial || !!u.trialValidUntil

      return matchesSearch && matchesStatus
    })
  }, [users, search, statusFilter])

  const copyUserId = (e, id) => {
    e.stopPropagation()
    navigator.clipboard.writeText(id)
    setCopiedId(id)
    setTimeout(() => setCopiedId(null), 2000)
  }

  const handleCreateUser = async (userData) => {
    try {
      await addUser(userData)
      setShowModal(false)
    } catch (error) {
      console.error('Erro ao criar usuário:', error)
      const msg = [error?.code, error?.message].filter(Boolean).join(' — ')
      alert(`Erro ao criar usuário${msg ? `: ${msg}` : ''}`)
    }
  }

  const handleUpdateUser = async (formData) => {
    if (!editingUser?.id) return
    try {
      const partial = {
        name: formData.name,
        email: formData.email,
        whatsapp: formData.whatsapp,
        active: formData.active,
        isentoMensalidade: !!formData.isentoMensalidade,
      }
      if (formData.password && formData.password.trim()) {
        partial.password = formData.password.trim()
      }
      await updateUser(editingUser.id, partial)
      setEditingUser(null)
    } catch (error) {
      console.error('Erro ao atualizar usuário:', error)
      const msg = [error?.code, error?.message].filter(Boolean).join(' — ')
      alert(`Erro ao salvar alterações${msg ? `: ${msg}` : ''}`)
    }
  }

  const handleToggleStatus = async (e, user) => {
    e.stopPropagation()
    try {
      setTogglingStatusId(user.id)
      const currentActive = user.active !== false
      await updateUser(user.id, { active: !currentActive })
    } catch (error) {
      console.error('Erro ao alternar status:', error)
      alert('Erro ao alterar status do usuário')
    } finally {
      setTogglingStatusId(null)
    }
  }

  const handleToggleExempt = async (e, user) => {
    e.stopPropagation()
    try {
      setTogglingExemptId(user.id)
      const currentExempt = !!(user.isentoMensalidade || user.isento)
      await updateUser(user.id, { isentoMensalidade: !currentExempt, isento: !currentExempt })
    } catch (error) {
      console.error('Erro ao alternar isenção:', error)
      alert('Erro ao alterar isenção de mensalidade')
    } finally {
      setTogglingExemptId(null)
    }
  }

  const confirmDelete = async () => {
    if (!deleteTarget) return
    try {
      setDeleting(true)
      await deleteUser(deleteTarget.id)
      setDeleteTarget(null)
    } catch (error) {
      console.error('Erro ao excluir usuário:', error)
      const msg = [error?.code, error?.message].filter(Boolean).join(' — ')
      alert(`Erro ao excluir usuário${msg ? `: ${msg}` : ''}`)
    } finally {
      setDeleting(false)
    }
  }

  const formatDate = (val) => {
    if (!val) return '—'
    try {
      if (typeof val?.toDate === 'function') return val.toDate().toLocaleDateString('pt-BR')
      if (typeof val?.seconds === 'number') return new Date(val.seconds * 1000).toLocaleDateString('pt-BR')
      const d = new Date(val)
      return isNaN(d.getTime()) ? '—' : d.toLocaleDateString('pt-BR')
    } catch {
      return '—'
    }
  }

  const formatWhatsApp = (num) => {
    if (!num) return null
    const clean = String(num).replace(/\D/g, '')
    if (clean.length === 11) {
      return `(${clean.slice(0, 2)}) ${clean.slice(2, 7)}-${clean.slice(7)}`
    }
    if (clean.length === 10) {
      return `(${clean.slice(0, 2)}) ${clean.slice(2, 6)}-${clean.slice(6)}`
    }
    return num
  }

  const getCleanWhatsAppLink = (num) => {
    if (!num) return null
    let clean = String(num).replace(/\D/g, '')
    if (clean.length === 10 || clean.length === 11) {
      clean = '55' + clean
    }
    return `https://wa.me/${clean}`
  }

  const getUserInitials = (name) => {
    if (!name) return 'US'
    return name
      .split(' ')
      .map((n) => n[0])
      .join('')
      .toUpperCase()
      .slice(0, 2)
  }

  return (
    <div className="space-y-6">
      {/* Cabeçalho */}
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-gray-900 dark:text-white">
            Gestão de Usuários
          </h1>
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300">
            {users.length} {users.length === 1 ? 'usuário' : 'usuários'}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {showInvoicesDrawer && (
            <button
              type="button"
              onClick={() => setShowInvoicesDrawer(false)}
              className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold text-gray-600 dark:text-gray-300 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
            >
              <X size={16} /> Voltar à lista de usuários
            </button>
          )}
        </div>
      </div>

      {showInvoicesDrawer && (
        <UserInvoicesDrawer
          open={showInvoicesDrawer}
          onClose={() => setShowInvoicesDrawer(false)}
          ownerId={invoicesUserId}
          ownerName={invoicesUserName}
        />
      )}

      {!showInvoicesDrawer && (
        <div className="space-y-3 sm:space-y-5">
          {/* 1. Estatísticas */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div className="rounded-xl p-4 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 shadow-sm">
              <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500">Total</p>
              <p className="text-2xl font-bold text-gray-900 dark:text-white mt-0.5">{stats.total}</p>
            </div>
            <div className="rounded-xl p-4 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 shadow-sm">
              <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500">Ativos</p>
              <p className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">{stats.active}</p>
            </div>
            <div className="rounded-xl p-4 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 shadow-sm">
              <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500">Trial</p>
              <p className="text-2xl font-bold text-amber-600 dark:text-amber-400 mt-0.5">{stats.trials}</p>
            </div>
            <div className="rounded-xl p-4 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 shadow-sm">
              <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500">Isentos</p>
              <p className="text-2xl font-bold text-gray-600 dark:text-gray-400 mt-0.5">{stats.exempt}</p>
            </div>
          </div>

          {/* 2. Filtros e Ação */}
          <div className="flex flex-wrap items-end gap-2 sm:gap-3">
            <div className="flex items-center gap-2 shrink-0">
              <Search size={16} className="text-gray-400" />
              <input
                type="text"
                placeholder="Buscar nome, e-mail ou CPF..."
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
                <option value="all">Todos</option>
                <option value="active">Ativos</option>
                <option value="inactive">Inativos</option>
                <option value="trial">Trial</option>
              </select>
            </div>
            <button
              type="button"
              onClick={() => setViewMode(viewMode === 'grid' ? 'table' : 'grid')}
              className="p-1.5 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors"
            >
              {viewMode === 'grid' ? <LayoutGrid size={16} /> : <List size={16} />}
            </button>
            <button
              type="button"
              onClick={() => setShowModal(true)}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl font-medium text-sm text-white bg-blue-600 hover:bg-blue-700 shadow-md shadow-blue-500/20"
            >
              <Plus size={16} /> Novo usuário
            </button>
          </div>

          {/* 3. Lista Vazia */}
          {filteredUsers.length === 0 && (
            <div className="p-12 text-center rounded-2xl bg-white dark:bg-gray-900 border border-gray-200/80 dark:border-gray-800 shadow-sm">
              <div className="h-16 w-16 mx-auto rounded-2xl bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 flex items-center justify-center mb-4">
                <Users size={32} />
              </div>
              <h3 className="text-base font-bold text-gray-900 dark:text-white mb-1">
                Nenhum usuário encontrado
              </h3>
              <p className="text-sm text-gray-500 dark:text-gray-400 max-w-md mx-auto mb-6">
                {search || statusFilter !== 'all'
                  ? 'Tente ajustar os filtros ou o termo de busca para encontrar o que procura.'
                  : 'Ainda não há usuários cadastrados na plataforma Sistemix.'}
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearch('')
                  setStatusFilter('all')
                }}
                className="px-4 py-2 text-sm font-medium text-blue-600 dark:text-blue-400 hover:underline"
              >
                Limpar filtros
              </button>
            </div>
          )}

          {/* 4. Lista ou Grade de Usuários */}
          {filteredUsers.length > 0 && (
            <div className="rounded-xl overflow-hidden bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 shadow-sm">
              {viewMode === 'grid' ? (
                // Visualização em Grade (Cards Modernos)
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5 p-3">
                  {filteredUsers.map((user) => {
                    const initials = getUserInitials(user.name)
                    const userStores = userStoresMap[user.id] || []
                    const isActive = user.active !== false
                    const isTrial = user.trial || user.trialValidUntil
                    const formattedPhone = formatWhatsApp(user.whatsapp)
                    const waLink = getCleanWhatsAppLink(user.whatsapp)

                    return (
                      <div
                        key={user.id}
                        className="group relative flex flex-col justify-between rounded-2xl p-5 bg-white dark:bg-gray-900 border border-gray-200/80 dark:border-gray-800 shadow-xs hover:shadow-lg hover:border-blue-500/40 dark:hover:border-blue-500/40 transition-all duration-200 cursor-pointer"
                        onClick={() => setEditingUser(user)}
                      >
                        <div>
                          {/* Topo do Card: Avatar, Nome e Badges */}
                          <div className="flex items-start justify-between gap-3 mb-4">
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="h-12 w-12 shrink-0 rounded-2xl bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center text-white font-bold text-sm shadow-md shadow-blue-500/20 group-hover:scale-105 transition-transform">
                                {initials}
                              </div>
                              <div className="min-w-0">
                                <h3 className="font-bold text-base text-gray-900 dark:text-white truncate group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                                  {user.name || 'Sem nome'}
                                </h3>
                                <div className="flex items-center gap-1.5 mt-0.5">
                                  <button
                                    type="button"
                                    onClick={(e) => copyUserId(e, user.id)}
                                    className="inline-flex items-center gap-1 text-[11px] font-mono text-gray-400 dark:text-gray-500 hover:text-gray-700 dark:hover:text-gray-300 transition-colors"
                                    title="Copiar ID"
                                  >
                                    <Copy size={13} /> ID
                                  </button>
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  setInvoicesUserId(user.id)
                                  setInvoicesUserName(user.name || 'Sem nome')
                                  setShowInvoicesDrawer(true)
                                }}
                                className="p-1.5 text-gray-400 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded-lg transition-colors"
                                title="Gerenciar Faturas"
                              >
                                <FileText size={15} />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  setDeleteTarget(user)
                                }}
                                className="p-1.5 text-gray-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg transition-colors"
                                title="Excluir Usuário"
                              >
                                <Trash2 size={15} />
                              </button>
                            </div>
                          </div>

                          {/* E-mail */}
                          <div className="flex items-center gap-2.5 text-xs mb-3">
                            <div className="h-6 w-6 rounded-full bg-gray-100 dark:bg-gray-800 flex items-center justify-center text-gray-500 dark:text-gray-400 shrink-0">
                              <Mail size={12} />
                            </div>
                            <div className="min-w-0 flex-1 truncate font-medium text-gray-700 dark:text-gray-300">
                              {user.email || 'Sem e-mail'}
                            </div>
                          </div>

                          {/* WhatsApp */}
                          {formattedPhone && (
                            <div className="flex items-center gap-2.5 text-xs mb-3">
                              <div className="h-6 w-6 rounded-full bg-gray-100 dark:bg-gray-800 flex items-center justify-center text-gray-500 dark:text-gray-400 shrink-0">
                                <Phone size={12} />
                              </div>
                              <a
                                href={waLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline truncate max-w-xs"
                              >
                                {formattedPhone}
                              </a>
                            </div>
                          )}

                          {/* Badges de Status */}
                          <div className="flex flex-wrap gap-2 mb-3">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-bold border ${
                                isActive
                                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400 border-emerald-200/50 dark:border-emerald-700/40'
                                  : 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400 border border-gray-200 dark:border-gray-700'
                              }`}
                            >
                              <span className={`h-1.5 w-1.5 rounded-full ${isActive ? 'bg-emerald-500' : 'bg-gray-400'}`} />
                              {isActive ? 'Ativo' : 'Inativo'}
                            </span>
                            {!!(user.isentoMensalidade || user.isento) && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700">
                                <ShieldCheck size={10} /> Isento
                              </span>
                            )}
                            {isTrial && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[9px] font-semibold bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400 border border-amber-200/40 dark:border-amber-800/40">
                                Trial
                              </span>
                            )}
                          </div>

                          {/* Info adicional */}
                          <div className="flex items-center justify-between text-xs text-gray-500 dark:text-gray-400 mb-3">
                            <div className="flex items-center gap-1.5">
                              <Store size={13} />
                              <span>{userStores.length} {userStores.length === 1 ? 'loja' : 'lojas'}</span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <Calendar size={13} />
                              <span>{formatDate(user.createdAt)}</span>
                            </div>
                          </div>
                        </div>

                        {/* Ações Rápidas */}
                        <div className="mt-4 pt-4 border-t border-gray-100 dark:border-gray-800/50 flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={(e) => handleToggleExempt(e, user)}
                            disabled={togglingExemptId === user.id}
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                              isActive
                                ? 'text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/30 hover:bg-amber-100 dark:hover:bg-amber-950/50'
                                : 'text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/30 hover:bg-emerald-100 dark:hover:bg-emerald-950/50'
                            }`}
                            title={isActive ? 'Desativar usuário' : 'Ativar usuário'}
                          >
                            {togglingStatusId === user.id ? (
                              <Loader2 size={12} className="animate-spin" />
                            ) : (
                              <Power size={12} />
                            )}
                            <span>{isActive ? 'Desativar' : 'Ativar'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={(e) => setEditingUser(user)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/30 hover:bg-blue-100 dark:hover:bg-blue-900/50 transition-colors"
                            title="Editar usuário"
                          >
                            <Edit2 size={13} />
                            <span>Editar</span>
                          </button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              ) : (
                // Visualização em Tabela Corporativa (Table View)
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm text-gray-700 dark:text-gray-300">
                    <thead className="bg-gray-50/80 dark:bg-gray-800/50 border-b border-gray-200 dark:border-gray-800 text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                      <tr>
                        <th className="px-5 py-3.5 whitespace-nowrap">Usuário</th>
                        <th className="px-5 py-3.5 whitespace-nowrap">E-mail</th>
                        <th className="px-5 py-3.5 whitespace-nowrap">WhatsApp</th>
                        <th className="px-5 py-3.5 whitespace-nowrap">Lojas</th>
                        <th className="px-5 py-3.5 whitespace-nowrap">Mensalidade</th>
                        <th className="px-5 py-3.5 whitespace-nowrap">Status</th>
                        <th className="px-5 py-3.5 whitespace-nowrap text-right">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                      {filteredUsers.map((user) => {
                        const userStores = userStoresMap[user.id] || []
                        const isActive = user.active !== false
                        const isTrial = user.trial || user.trialValidUntil
                        const formattedPhone = formatWhatsApp(user.whatsapp)

                        return (
                          <tr key={user.id} className="hover:bg-gray-50 dark:hover:bg-gray-800/40 transition-colors">
                            <td className="px-5 py-3.5 whitespace-nowrap">
                              <div className="flex items-center gap-3">
                                <div className="h-10 w-10 shrink-0 rounded-2xl bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center text-white font-bold text-xs shadow-sm shadow-blue-500/20">
                                  {getUserInitials(user.name)}
                                </div>
                                <div className="min-w-0">
                                  <h4 className="font-semibold text-gray-900 dark:text-white truncate">{user.name || 'Sem nome'}</h4>
                                  {copiedId === user.id && (
                                    <span className="text-[10px] text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                                      <Check size={11} /> Copiado
                                    </span>
                                  )}
                                </div>
                              </div>
                            </td>
                            <td className="px-5 py-3.5 whitespace-nowrap text-gray-600 dark:text-gray-300 truncate max-w-xs">
                              {user.email || '—'}
                            </td>
                            <td className="px-5 py-3.5 whitespace-nowrap text-gray-600 dark:text-gray-300">
                              {formattedPhone || <span className="text-gray-400">—</span>}
                            </td>
                            <td className="px-5 py-3.5 whitespace-nowrap">
                              <span
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium ${
                                  userStores.length > 0
                                    ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300'
                                    : 'bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400'
                                }`}
                              >
                                <Store size={13} />
                                <span>{userStores.length} {userStores.length === 1 ? 'loja' : 'lojas'}</span>
                              </span>
                            </td>
                            <td className="px-5 py-3.5 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                              <button
                                type="button"
                                onClick={(e) => handleToggleExempt(e, user)}
                                disabled={togglingExemptId === user.id}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium transition-colors"
                              >
                                {togglingExemptId === user.id ? (
                                  <Loader2 size={12} className="animate-spin" />
                                ) : (
                                  <ShieldCheck size={12} className={(user.isentoMensalidade || user.isento) ? 'text-emerald-600 dark:text-emerald-400' : 'text-gray-400'} />
                                )}
                                <span>{(user.isentoMensalidade || user.isento) ? 'Isento' : 'Normal'}</span>
                              </button>
                            </td>
                            <td className="px-5 py-3.5 whitespace-nowrap">
                              <span
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold ${
                                  isActive
                                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400 border border-emerald-200/50 dark:border-emerald-800/40'
                                    : 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400 border border-gray-200 dark:border-gray-700'
                                }`}
                              >
                                <span className={`h-1.5 w-1.5 rounded-full ${isActive ? 'bg-emerald-500' : 'bg-gray-400'}`} />
                                {isActive ? 'Ativo' : 'Inativo'}
                              </span>
                              {isTrial && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[9px] font-bold bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400 border border-amber-200/40 dark:border-amber-800/40 ml-1">
                                  Trial
                                </span>
                              )}
                            </td>
                            <td className="px-5 py-3.5 whitespace-nowrap text-right">
                              <div className="inline-flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                                <button
                                  type="button"
                                  onClick={() => setEditingUser(user)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/30 hover:bg-blue-100 dark:hover:bg-blue-900/50 transition-colors"
                                  title="Editar usuário"
                                >
                                  <Edit2 size={13} />
                                  <span>Editar</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => handleToggleStatus(e, user)}
                                  disabled={togglingStatusId === user.id}
                                  className="p-1.5 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-lg transition-colors"
                                  title={isActive ? 'Desativar usuário' : 'Ativar usuário'}
                                >
                                  {togglingStatusId === user.id ? (
                                    <Loader2 size={12} className="animate-spin" />
                                  ) : (
                                    <Power size={12} />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    setDeleteTarget(user)
                                  }}
                                  className="p-1.5 text-gray-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg transition-colors"
                                  title="Excluir Usuário"
                                >
                                  <Trash2 size={15} />
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    setInvoicesUserId(user.id)
                                  setInvoicesUserName(user.name || 'Sem nome')
                                  setShowInvoicesDrawer(true)
                                  }}
                                  className="p-1.5 text-gray-400 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded-lg transition-colors"
                                  title="Gerenciar Faturas"
                                >
                                  <FileText size={13} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 5. Modal de Criação / Edição de Usuário */}
      {showModal && (
        <CreateUserModal
          onClose={() => setShowModal(false)}
          onSave={handleCreateUser}
          mode="create"
        />
      )}

      {editingUser && (
        <CreateUserModal
          initialData={editingUser}
          onClose={() => setEditingUser(null)}
          onSave={handleUpdateUser}
          mode="edit"
        />
      )}

      {/* 6. Modal de Confirmação de Exclusão Modernizado */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 shadow-2xl p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="h-12 w-12 rounded-2xl bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
                <AlertTriangle size={24} />
              </div>
              <div>
                <h3 className="text-lg font-bold text-gray-900 dark:text-white">Excluir Usuário?</h3>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  Esta ação não poderá ser desfeita. O acesso de "{deleteTarget.name}" será revogado imediatamente.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-gray-100 dark:border-gray-800">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2.5 rounded-xl text-sm font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={confirmDelete}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 shadow-md shadow-red-600/20 transition-all cursor-pointer"
              >
                {deleting && <Loader2 size={16} className="animate-spin" />}
                <span>{deleting ? 'Excluindo...' : 'Sim, Excluir Usuário'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
