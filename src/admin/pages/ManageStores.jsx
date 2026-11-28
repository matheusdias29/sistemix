import React, { useState, useEffect, useMemo } from 'react'
import {
  Store,
  Plus,
  Search,
  Loader2,
  MapPin,
  Users,
  Calendar,
  Settings,
  Trash2,
  ExternalLink,
  LayoutGrid,
  List,
  Copy,
  Check,
  X,
  AlertTriangle,
  Building2,
  ShieldCheck,
  Sparkles,
  ArrowUpRight,
  SlidersHorizontal,
} from 'lucide-react'
import { listenAllStores, addStore, deleteStore } from '../../services/stores'
import { listenUsers } from '../../services/users'
import CreateStoreModal from '../components/CreateStoreModal'

export default function ManageStores({ onManageStore, onOpenSettings }) {
  const [stores, setStores] = useState([])
  const [users, setUsers] = useState([])
  const [loading, setLoading] = useState(true)
  const [showModal, setShowModal] = useState(false)
  const [search, setSearch] = useState('')
  const [selectedCity, setSelectedCity] = useState('all')
  const [viewMode, setViewMode] = useState('grid') // 'grid' | 'table'
  const [copiedId, setCopiedId] = useState(null)

  // Delete modal state
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [deleting, setDeleting] = useState(false)

  useEffect(() => {
    const unsubStores = listenAllStores((data) => {
      setStores(data || [])
      setLoading(false)
    })

    const unsubUsers = listenUsers((data) => {
      setUsers(data || [])
    })

    return () => {
      unsubStores()
      unsubUsers()
    }
  }, [])

  // Mapa de usuários para lookup rápido
  const usersMap = useMemo(() => {
    const map = {}
    users.forEach((u) => {
      if (u?.id) map[u.id] = u
    })
    return map
  }, [users])

  // Cidades únicas disponíveis
  const availableCities = useMemo(() => {
    const set = new Set()
    stores.forEach((s) => {
      if (s.city && s.city.trim()) {
        set.add(s.city.trim())
      }
    })
    return Array.from(set).sort((a, b) => a.localeCompare(b))
  }, [stores])

  // Estatísticas calculadas
  const stats = useMemo(() => {
    const totalStores = stores.length
    const uniqueOwners = new Set(stores.map((s) => s.ownerId).filter(Boolean)).size
    const uniqueCities = availableCities.length
    return {
      totalStores,
      uniqueOwners,
      uniqueCities,
    }
  }, [stores, availableCities])

  // Lojas filtradas por busca e cidade
  const filteredStores = useMemo(() => {
    return stores.filter((store) => {
      const q = search.toLowerCase().trim()
      const owner = usersMap[store.ownerId]

      const matchesSearch =
        !q ||
        store.name?.toLowerCase().includes(q) ||
        store.id?.toLowerCase().includes(q) ||
        store.city?.toLowerCase().includes(q) ||
        store.state?.toLowerCase().includes(q) ||
        owner?.name?.toLowerCase().includes(q) ||
        owner?.email?.toLowerCase().includes(q)

      const matchesCity = selectedCity === 'all' || store.city?.trim() === selectedCity

      return matchesSearch && matchesCity
    })
  }, [stores, search, selectedCity, usersMap])

  const copyStoreId = (e, id) => {
    e.stopPropagation()
    navigator.clipboard.writeText(id)
    setCopiedId(id)
    setTimeout(() => setCopiedId(null), 2000)
  }

  const handleCreateStore = async (storeData) => {
    try {
      await addStore(storeData)
      setShowModal(false)
    } catch (error) {
      console.error('Erro ao criar loja:', error)
      alert('Erro ao criar loja: ' + (error?.message || 'Tente novamente'))
    }
  }

  const handleDeleteStore = (e, store) => {
    e.stopPropagation()
    setDeleteTarget(store)
    setConfirmDeleteOpen(true)
  }

  const confirmDelete = async () => {
    if (!deleteTarget) return
    try {
      setDeleting(true)
      await deleteStore(deleteTarget.id)
      setDeleting(false)
      setConfirmDeleteOpen(false)
      setDeleteTarget(null)
    } catch (error) {
      setDeleting(false)
      console.error('Erro ao excluir loja:', error)
      alert('Erro ao excluir loja: ' + (error?.message || 'Tente novamente'))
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

  const getStoreInitials = (name) => {
    if (!name) return 'LJ'
    const parts = name.trim().split(/\s+/)
    if (parts.length >= 2) {
      return (parts[0][0] + parts[1][0]).toUpperCase()
    }
    return name.slice(0, 2).toUpperCase()
  }

  return (
    <div className="space-y-6">
      {/* 1. Header com Título e Ação Primária */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-gray-900 dark:text-white">Gestão de Lojas</h1>
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300">
              {stores.length} {stores.length === 1 ? 'loja' : 'lojas'}
            </span>
          </div>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            Controle de lojas físicas e online cadastradas na plataforma Sistemix
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowModal(true)}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl font-medium text-sm text-white bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 shadow-md shadow-blue-500/20 hover:shadow-lg hover:shadow-blue-500/30 transition-all cursor-pointer"
        >
          <Plus size={18} />
          <span>Cadastrar Nova Loja</span>
        </button>
      </div>

      {/* 2. Cards de Estatísticas / Métricas Rápidas */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {/* Card 1: Total de Lojas */}
        <div className="relative overflow-hidden rounded-2xl p-5 bg-white dark:bg-gray-900 border border-gray-200/80 dark:border-gray-800 shadow-sm transition-all hover:shadow-md">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">Total de Lojas</p>
              <h3 className="text-3xl font-extrabold text-gray-900 dark:text-white mt-1">{stats.totalStores}</h3>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">Lojas ativas na plataforma</p>
            </div>
            <div className="h-12 w-12 rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center text-white shadow-md shadow-blue-500/20">
              <Store size={22} />
            </div>
          </div>
        </div>

        {/* Card 2: Proprietários Cadastrados */}
        <div className="relative overflow-hidden rounded-2xl p-5 bg-white dark:bg-gray-900 border border-gray-200/80 dark:border-gray-800 shadow-sm transition-all hover:shadow-md">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">Proprietários Únicos</p>
              <h3 className="text-3xl font-extrabold text-gray-900 dark:text-white mt-1">{stats.uniqueOwners}</h3>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">Contas vinculadas às lojas</p>
            </div>
            <div className="h-12 w-12 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center text-white shadow-md shadow-emerald-500/20">
              <Users size={22} />
            </div>
          </div>
        </div>

        {/* Card 3: Cidades Atendidas */}
        <div className="relative overflow-hidden rounded-2xl p-5 bg-white dark:bg-gray-900 border border-gray-200/80 dark:border-gray-800 shadow-sm transition-all hover:shadow-md sm:col-span-2 lg:col-span-1">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">Cidades com Presença</p>
              <h3 className="text-3xl font-extrabold text-gray-900 dark:text-white mt-1">{stats.uniqueCities}</h3>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">Municípios atendidos</p>
            </div>
            <div className="h-12 w-12 rounded-xl bg-gradient-to-br from-purple-500 to-indigo-600 flex items-center justify-center text-white shadow-md shadow-purple-500/20">
              <MapPin size={22} />
            </div>
          </div>
        </div>
      </div>

      {/* 3. Barra de Filtros, Busca e Alternância de Visualização */}
      <div className="p-4 rounded-2xl bg-white dark:bg-gray-900 border border-gray-200/80 dark:border-gray-800 shadow-sm space-y-3 sm:space-y-0 sm:flex sm:items-center sm:justify-between gap-4">
        {/* Campo de Busca */}
        <div className="relative flex-1 max-w-md">
          <Search size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nome, dono, cidade, ID..."
            className="w-full pl-10 pr-9 py-2.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 text-sm text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white dark:focus:bg-gray-900 transition-all"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
            >
              <X size={16} />
            </button>
          )}
        </div>

        {/* Filtros à Direita */}
        <div className="flex items-center gap-3">
          {/* Filtro por Cidade */}
          {availableCities.length > 0 && (
            <select
              value={selectedCity}
              onChange={(e) => setSelectedCity(e.target.value)}
              className="px-3 py-2.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 text-xs sm:text-sm text-gray-700 dark:text-gray-300 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="all">Todas as Cidades ({stores.length})</option>
              {availableCities.map((city) => (
                <option key={city} value={city}>
                  {city}
                </option>
              ))}
            </select>
          )}

          {/* Toggle Grade / Tabela */}
          <div className="inline-flex rounded-xl p-1 bg-gray-100 dark:bg-gray-800 border border-gray-200/60 dark:border-gray-700/60">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={`p-1.5 rounded-lg transition-all ${
                viewMode === 'grid'
                  ? 'bg-white dark:bg-gray-700 text-blue-600 dark:text-blue-400 shadow-xs'
                  : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
              }`}
              title="Visualização em Grade"
            >
              <LayoutGrid size={18} />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`p-1.5 rounded-lg transition-all ${
                viewMode === 'table'
                  ? 'bg-white dark:bg-gray-700 text-blue-600 dark:text-blue-400 shadow-xs'
                  : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
              }`}
              title="Visualização em Lista"
            >
              <List size={18} />
            </button>
          </div>
        </div>
      </div>

      {/* 4. Lista ou Grade de Lojas */}
      {loading ? (
        <div className="flex flex-col items-center justify-center p-16 rounded-2xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 text-center">
          <Loader2 className="animate-spin text-blue-600 mb-3" size={36} />
          <p className="text-sm font-medium text-gray-600 dark:text-gray-400">Carregando lojas...</p>
        </div>
      ) : filteredStores.length === 0 ? (
        <div className="p-12 text-center rounded-2xl bg-white dark:bg-gray-900 border border-gray-200/80 dark:border-gray-800 shadow-sm">
          <div className="h-16 w-16 mx-auto rounded-2xl bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 flex items-center justify-center mb-4">
            <Store size={32} />
          </div>
          <h3 className="text-base font-bold text-gray-900 dark:text-white mb-1">Nenhuma loja encontrada</h3>
          <p className="text-sm text-gray-500 dark:text-gray-400 max-w-md mx-auto mb-6">
            {search || selectedCity !== 'all'
              ? 'Tente ajustar os filtros ou termo de busca para encontrar o que procura.'
              : 'Ainda não há nenhuma loja cadastrada na plataforma Sistemix.'}
          </p>
          {search || selectedCity !== 'all' ? (
            <button
              type="button"
              onClick={() => {
                setSearch('')
                setSelectedCity('all')
              }}
              className="px-4 py-2 text-sm font-medium text-blue-600 dark:text-blue-400 hover:underline"
            >
              Limpar filtros
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setShowModal(true)}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl font-medium text-sm text-white bg-blue-600 hover:bg-blue-700 shadow-md shadow-blue-500/20"
            >
              <Plus size={18} />
              <span>Cadastrar Primeira Loja</span>
            </button>
          )}
        </div>
      ) : viewMode === 'grid' ? (
        /* Visualização em Grade (Cards Modernos) */
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {filteredStores.map((store) => {
            const owner = usersMap[store.ownerId]
            const initials = getStoreInitials(store.name)

            return (
              <div
                key={store.id}
                onClick={() => onOpenSettings && onOpenSettings(store.id)}
                className="group relative flex flex-col justify-between rounded-2xl p-5 bg-white dark:bg-gray-900 border border-gray-200/80 dark:border-gray-800 shadow-xs hover:shadow-lg hover:border-blue-500/40 dark:hover:border-blue-500/40 transition-all duration-200 cursor-pointer"
              >
                <div>
                  {/* Topo do Card: Avatar, Nome e Badge */}
                  <div className="flex items-start justify-between gap-3 mb-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="h-12 w-12 shrink-0 rounded-2xl bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center text-white font-bold text-sm shadow-md shadow-blue-500/20 group-hover:scale-105 transition-transform">
                        {initials}
                      </div>
                      <div className="min-w-0">
                        <h3 className="font-bold text-base text-gray-900 dark:text-white truncate group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                          {store.name || 'Loja sem nome'}
                        </h3>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <button
                            type="button"
                            onClick={(e) => copyStoreId(e, store.id)}
                            className="inline-flex items-center gap-1 text-[11px] font-mono text-gray-400 dark:text-gray-500 hover:text-gray-700 dark:hover:text-gray-300"
                            title="Copiar ID da loja"
                          >
                            <span>ID: {store.id.slice(0, 8)}...</span>
                            {copiedId === store.id ? <Check size={12} className="text-emerald-500" /> : <Copy size={12} />}
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {!!(owner?.isentoMensalidade || owner?.isento || store.isentoMensalidade || store.isento) && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                          <ShieldCheck size={10} /> {(owner?.isentoMensalidade || owner?.isento) ? 'Usuário Isento' : 'Isenta'}
                        </span>
                      )}
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400 border border-emerald-200/40 dark:border-emerald-800/40">
                        Ativa
                      </span>
                    </div>
                  </div>

                  {/* Informações Centrais: Proprietário e Localização */}
                  <div className="space-y-2.5 py-3 border-y border-gray-100 dark:border-gray-800/60 my-2">
                    {/* Dono */}
                    <div className="flex items-center gap-2.5 text-xs">
                      <div className="h-6 w-6 rounded-full bg-gray-100 dark:bg-gray-800 flex items-center justify-center text-gray-600 dark:text-gray-300 font-semibold text-[10px] shrink-0">
                        {owner?.name ? owner.name.slice(0, 1).toUpperCase() : 'U'}
                      </div>
                      <div className="min-w-0 flex-1">
                        <span className="text-gray-400 dark:text-gray-500 text-[11px]">Dono: </span>
                        <span className="font-medium text-gray-800 dark:text-gray-200 truncate">
                          {owner?.name || 'Não vinculado'}
                        </span>
                      </div>
                    </div>

                    {/* Localização */}
                    <div className="flex items-center gap-2.5 text-xs text-gray-600 dark:text-gray-400">
                      <div className="h-6 w-6 rounded-full bg-gray-100 dark:bg-gray-800 flex items-center justify-center text-gray-500 dark:text-gray-400 shrink-0">
                        <MapPin size={12} />
                      </div>
                      <div className="min-w-0 flex-1 truncate">
                        <span className="text-gray-400 dark:text-gray-500 text-[11px]">Local: </span>
                        <span className="font-medium text-gray-800 dark:text-gray-200">
                          {store.city ? `${store.city}${store.state ? ` - ${store.state}` : ''}` : 'Não informada'}
                        </span>
                      </div>
                    </div>

                    {/* Data de Cadastro */}
                    <div className="flex items-center gap-2.5 text-xs text-gray-600 dark:text-gray-400">
                      <div className="h-6 w-6 rounded-full bg-gray-100 dark:bg-gray-800 flex items-center justify-center text-gray-500 dark:text-gray-400 shrink-0">
                        <Calendar size={12} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <span className="text-gray-400 dark:text-gray-500 text-[11px]">Criada em: </span>
                        <span className="font-medium text-gray-700 dark:text-gray-300">{formatDate(store.createdAt)}</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Rodapé de Ações do Card */}
                <div className="pt-3 flex items-center justify-between gap-2 mt-2">
                  <div className="flex items-center gap-2">
                    {/* Botão Acessar / Entrar na Loja */}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        onManageStore && onManageStore(store.id)
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/30 hover:bg-blue-100 dark:hover:bg-blue-900/50 transition-colors"
                      title="Entrar no PDV / painel da loja"
                    >
                      <ExternalLink size={13} />
                      <span>Acessar</span>
                    </button>

                    {/* Botão Módulos e Ajustes */}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        onOpenSettings && onOpenSettings(store.id)
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
                      title="Configurar páginas permitidas e módulos"
                    >
                      <SlidersHorizontal size={13} />
                      <span>Módulos</span>
                    </button>
                  </div>

                  {/* Botão Excluir */}
                  <button
                    type="button"
                    onClick={(e) => handleDeleteStore(e, store)}
                    className="p-1.5 text-gray-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg transition-colors"
                    title="Excluir Loja"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      ) : (
        /* Visualização em Tabela (Table / List View) */
        <div className="rounded-2xl overflow-hidden bg-white dark:bg-gray-900 border border-gray-200/80 dark:border-gray-800 shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-gray-700 dark:text-gray-300">
              <thead className="bg-gray-50/80 dark:bg-gray-800/50 border-b border-gray-200 dark:border-gray-800 text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                <tr>
                  <th className="px-6 py-3.5">Loja</th>
                  <th className="px-6 py-3.5">Proprietário</th>
                  <th className="px-6 py-3.5">Localização</th>
                  <th className="px-6 py-3.5">Data de Cadastro</th>
                  <th className="px-6 py-3.5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                {filteredStores.map((store) => {
                  const owner = usersMap[store.ownerId]
                  const initials = getStoreInitials(store.name)

                  return (
                    <tr
                      key={store.id}
                      onClick={() => onOpenSettings && onOpenSettings(store.id)}
                      className="hover:bg-gray-50/80 dark:hover:bg-gray-800/40 transition-colors cursor-pointer"
                    >
                      {/* Loja */}
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-3">
                          <div className="h-10 w-10 shrink-0 rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center text-white font-bold text-xs shadow-xs">
                            {initials}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-semibold text-gray-900 dark:text-white truncate">{store.name}</span>
                              {!!(owner?.isentoMensalidade || owner?.isento || store.isentoMensalidade || store.isento) && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300">
                                  <ShieldCheck size={9} /> {(owner?.isentoMensalidade || owner?.isento) ? 'Usuário Isento' : 'Isenta'}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] font-mono text-gray-400 dark:text-gray-500 truncate">
                              ID: {store.id}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Proprietário */}
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-2">
                          <div className="h-7 w-7 rounded-full bg-gray-100 dark:bg-gray-800 flex items-center justify-center text-gray-600 dark:text-gray-300 font-semibold text-[11px] shrink-0">
                            {owner?.name ? owner.name.slice(0, 1).toUpperCase() : 'U'}
                          </div>
                          <div className="min-w-0">
                            <div className="font-medium text-gray-900 dark:text-white truncate">
                              {owner?.name || 'Não vinculado'}
                            </div>
                            {owner?.email && (
                              <div className="text-xs text-gray-400 dark:text-gray-500 truncate">{owner.email}</div>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Localização */}
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-1.5 text-xs text-gray-600 dark:text-gray-300">
                          <MapPin size={14} className="text-gray-400 shrink-0" />
                          <span>{store.city ? `${store.city}${store.state ? `, ${store.state}` : ''}` : '—'}</span>
                        </div>
                      </td>

                      {/* Data de Cadastro */}
                      <td className="px-6 py-4 text-xs text-gray-500 dark:text-gray-400">
                        {formatDate(store.createdAt)}
                      </td>

                      {/* Ações */}
                      <td className="px-6 py-4 text-right">
                        <div className="inline-flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => onManageStore && onManageStore(store.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/30 hover:bg-blue-100 dark:hover:bg-blue-900/50 transition-colors"
                            title="Acessar painel da loja"
                          >
                            <ExternalLink size={13} />
                            <span>Acessar</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenSettings && onOpenSettings(store.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
                            title="Configurar módulos"
                          >
                            <SlidersHorizontal size={13} />
                            <span>Módulos</span>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => handleDeleteStore(e, store)}
                            className="p-1.5 text-gray-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg transition-colors"
                            title="Excluir Loja"
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 5. Modal de Criação de Loja */}
      {showModal && (
        <CreateStoreModal
          users={users}
          onClose={() => setShowModal(false)}
          onSave={handleCreateStore}
        />
      )}

      {/* 6. Modal de Confirmação de Exclusão Modernizado */}
      {confirmDeleteOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 shadow-2xl p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="h-12 w-12 rounded-2xl bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
                <AlertTriangle size={24} />
              </div>
              <div>
                <h3 className="text-lg font-bold text-gray-900 dark:text-white">Excluir Loja?</h3>
                <p className="text-xs text-gray-500 dark:text-gray-400">Esta ação não poderá ser desfeita.</p>
              </div>
            </div>

            <p className="text-sm text-gray-600 dark:text-gray-300">
              Você tem certeza de que deseja excluir permanentemente a loja{' '}
              <strong className="text-gray-900 dark:text-white font-semibold">"{deleteTarget?.name}"</strong>?
              Todos os dados, configurações e produtos vinculados a ela serão removidos.
            </p>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-gray-100 dark:border-gray-800">
              <button
                type="button"
                disabled={deleting}
                onClick={() => {
                  setConfirmDeleteOpen(false)
                  setDeleteTarget(null)
                }}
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
                <span>{deleting ? 'Excluindo...' : 'Sim, Excluir Loja'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
