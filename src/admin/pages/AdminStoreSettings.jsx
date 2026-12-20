import React, { useEffect, useState, useMemo } from 'react'
import {
  ArrowLeft,
  Check,
  Copy,
  Loader2,
  Save,
  Search,
  SlidersHorizontal,
  Home,
  FileText,
  Users,
  Package,
  ShoppingBag,
  ShoppingCart,
  Banknote,
  Receipt,
  Wrench,
  ArrowDownCircle,
  ArrowUpCircle,
  BarChart2,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  RotateCcw,
} from 'lucide-react'
import { getStoreById, updateStore } from '../../services/stores'
import { getOwner, updateUser } from '../../services/users'

/**
 * Módulos correspondem exatamente às páginas da sidebar do lojista (src/components/Sidebar.jsx).
 * O status de cada página é salvo em `store.sidebarPages` (e replicado em `allowedPages`).
 */
const MODULE_DEFINITIONS = [
  {
    key: 'inicio',
    label: 'Início',
    desc: 'Visão inicial da loja com resumo rápido de vendas, pedidos e atalhos rápidos.',
    icon: Home,
    category: 'Geral',
  },
  {
    key: 'termos',
    label: 'Termos e Condições',
    desc: 'Gerenciador de termos de garantia, recibos e condições de serviço da loja.',
    icon: FileText,
    category: 'Cadastros & Loja',
  },
  {
    key: 'clientes',
    label: 'Clientes',
    desc: 'Base completa de clientes cadastrados, histórico de compras e contatos.',
    icon: Users,
    category: 'Cadastros & Loja',
  },
  {
    key: 'produtos',
    label: 'Produtos',
    desc: 'Catálogo de itens da loja, controle de estoque, variações e preços.',
    icon: Package,
    category: 'Catálogo & Produtos',
  },
  {
    key: 'catalogo',
    label: 'Catálogo Digital',
    desc: 'Página pública do catálogo para pedidos via WhatsApp e link da loja.',
    icon: ShoppingBag,
    category: 'Catálogo & Produtos',
  },
  {
    key: 'vendas',
    label: 'Vendas',
    desc: 'Histórico de pedidos faturados, cancelamentos e detalhes de vendas.',
    icon: ShoppingCart,
    category: 'Vendas & PDV',
  },
  {
    key: 'caixa',
    label: 'Caixa / PDV',
    desc: 'Frente de caixa rápido, sangrias, suprimentos e fechamento de turno.',
    icon: Banknote,
    category: 'Vendas & PDV',
  },
  {
    key: 'notas',
    label: 'Notas Fiscais',
    desc: 'Módulo fiscal para emissão de NFC-e (Mod. 65) e NF-e (Mod. 55) via SEFAZ.',
    icon: Receipt,
    category: 'Fiscal & Tributário',
  },
  {
    key: 'os',
    label: 'Ordem de Serviço (O.S.)',
    desc: 'Gestão de ordens de serviço para assistência técnica, orçamentos e laudos.',
    icon: Wrench,
    category: 'Serviços & Assistência',
  },
  {
    key: 'areaTecnico',
    label: 'Área do Técnico',
    desc: 'Painel simplificado exclusivo para os técnicos executarem os reparos.',
    icon: Wrench,
    category: 'Serviços & Assistência',
  },
  {
    key: 'cpagar',
    label: 'Contas a Pagar',
    desc: 'Gestão de despesas, contas fixas, fornecedores e controle de saída.',
    icon: ArrowDownCircle,
    category: 'Financeiro',
  },
  {
    key: 'creceber',
    label: 'Contas a Receber',
    desc: 'Gestão de recebimentos, vendas a prazo, crediário próprio e cobranças.',
    icon: ArrowUpCircle,
    category: 'Financeiro',
  },
  {
    key: 'estatisticas',
    label: 'Estatísticas',
    desc: 'Métricas gerenciais, curva ABC de vendas e gráficos de lucratividade.',
    icon: BarChart2,
    category: 'Gestão',
  },
  {
    key: 'marketplace',
    label: 'Marketplace',
    desc: 'Integrações com Mercado Livre, Shopee, Amazon e Magazine Luiza.',
    icon: ShoppingBag,
    category: 'Vendas & PDV',
  },
]

export default function AdminStoreSettings({ storeId, onExit, onBack }) {
  const [store, setStore] = useState(null)
  const [owner, setOwner] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)
  const [allowed, setAllowed] = useState({})
  const [isentoMensalidade, setIsentoMensalidade] = useState(false)
  const [saving, setSaving] = useState(false)
  const [feedback, setFeedback] = useState(null)
  const [search, setSearch] = useState('')
  const [selectedCategory, setSelectedCategory] = useState('all')
  const [copiedId, setCopiedId] = useState(false)

  const handleBack = onExit || onBack

  useEffect(() => {
    let active = true
    setLoading(true)
    setLoadError(null)
    setStore(null)
    ;(async () => {
      try {
        if (!storeId) throw new Error('Loja não informada.')
        const s = await getStoreById(storeId)
        // Loja inexistente: sem isso a tela abria com tudo liberado e
        // isento=false, e Salvar apagava restrições/isenção de verdade.
        if (!s) throw new Error('Loja não encontrada. Ela pode ter sido excluída.')
        if (active) {
          setStore(s)
          let ownerData = null
          if (s?.ownerId) {
            try {
              ownerData = await getOwner(s.ownerId)
            } catch (errOwner) {
              console.warn('Erro ao carregar proprietário da loja:', errOwner)
            }
          }
          if (active) setOwner(ownerData)

          // A isenção é vinculada prioritariamente ao usuário proprietário
          const isUserExempt = !!(ownerData?.isentoMensalidade || ownerData?.isento || s?.isentoMensalidade || s?.isento)
          setIsentoMensalidade(isUserExempt)

          // Lê de sidebarPages (fonte da sidebar do lojista) ou de allowedPages
          const current = (s && (s.sidebarPages || s.allowedPages)) || {}
          const initial = {}
          MODULE_DEFINITIONS.forEach((opt) => {
            initial[opt.key] = current[opt.key] !== false
          })
          setAllowed(initial)
        }
      } catch (e) {
        console.error('Erro ao carregar loja:', e)
        if (active) {
          setStore(null)
          setLoadError(e?.message || 'Não foi possível carregar esta loja.')
        }
      } finally {
        if (active) setLoading(false)
      }
    })()

    return () => {
      active = false
    }
  }, [storeId])

  const toggle = (key) => {
    setAllowed((prev) => ({ ...prev, [key]: !prev[key] }))
    if (feedback) setFeedback(null)
  }

  const setAllModules = (status) => {
    const updated = {}
    MODULE_DEFINITIONS.forEach((mod) => {
      updated[mod.key] = status
    })
    setAllowed(updated)
    if (feedback) setFeedback(null)
  }

  const save = async () => {
    // Nunca salva sem a loja ter carregado: salvaria o estado padrão
    // (tudo liberado, sem isenção) por cima das configurações reais.
    if (loading || loadError || !store) return
    setSaving(true)
    setFeedback(null)
    try {
      // Salva tanto em sidebarPages (lido na Sidebar da loja) quanto em allowedPages (compatibilidade)
      await updateStore(storeId, {
        sidebarPages: allowed,
        allowedPages: allowed,
        isentoMensalidade: !!isentoMensalidade,
        isento: !!isentoMensalidade,
      })

      // Se a loja tiver proprietário, atualiza a isenção diretamente na conta do usuário (proprietário)
      if (store?.ownerId) {
        try {
          await updateUser(store.ownerId, {
            isentoMensalidade: !!isentoMensalidade,
            isento: !!isentoMensalidade,
          })
        } catch (errUser) {
          console.warn('Erro ao atualizar isenção no usuário:', errUser)
        }
      }

      setFeedback({ type: 'success', message: 'Configurações e isenção do usuário/loja salvas com sucesso!' })
      setTimeout(() => setFeedback(null), 4000)
    } catch (e) {
      console.error('Erro ao salvar permissões:', e)
      setFeedback({ type: 'error', message: 'Erro ao salvar alterações: ' + (e?.message || 'Tente novamente.') })
    } finally {
      setSaving(false)
    }
  }

  const copyStoreId = () => {
    if (!storeId) return
    navigator.clipboard.writeText(storeId)
    setCopiedId(true)
    setTimeout(() => setCopiedId(false), 2000)
  }

  // Categorias disponíveis
  const categories = useMemo(() => {
    const set = new Set()
    MODULE_DEFINITIONS.forEach((m) => set.add(m.category))
    return ['all', ...Array.from(set)]
  }, [])

  // Estatísticas de módulos
  const stats = useMemo(() => {
    const total = MODULE_DEFINITIONS.length
    const active = MODULE_DEFINITIONS.filter((m) => allowed[m.key] !== false).length
    const inactive = total - active
    return { total, active, inactive }
  }, [allowed])

  // Módulos filtrados por busca e categoria
  const filteredModules = useMemo(() => {
    return MODULE_DEFINITIONS.filter((mod) => {
      const q = search.toLowerCase().trim()
      const matchesSearch =
        !q ||
        mod.label.toLowerCase().includes(q) ||
        mod.key.toLowerCase().includes(q) ||
        mod.desc.toLowerCase().includes(q) ||
        mod.category.toLowerCase().includes(q)

      const matchesCat = selectedCategory === 'all' || mod.category === selectedCategory

      return matchesSearch && matchesCat
    })
  }, [search, selectedCategory])

  return (
    <div className="space-y-6">
      {/* 1. Barra Superior com Navegação de Volta e Ações */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          {handleBack && (
            <button
              type="button"
              onClick={handleBack}
              className="inline-flex items-center justify-center h-10 w-10 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white hover:bg-gray-50 dark:hover:bg-gray-800 shadow-xs transition-all cursor-pointer"
              title="Voltar para lista de lojas"
            >
              <ArrowLeft size={18} />
            </button>
          )}
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold tracking-tight text-gray-900 dark:text-white">
                Módulos da Loja (Sidebar)
              </h1>
              {store?.name && (
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300">
                  {store.name}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500 dark:text-gray-400 mt-1">
              <span>Gerencie quais páginas aparecem na barra lateral do painel deste lojista</span>
              <span className="hidden sm:inline">•</span>
              <button
                type="button"
                onClick={copyStoreId}
                className="inline-flex items-center gap-1 font-mono text-[11px] text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200 px-1.5 py-0.5 rounded bg-gray-100 dark:bg-gray-800"
                title="Copiar ID da loja"
              >
                <span>ID: {storeId}</span>
                {copiedId ? <Check size={12} className="text-emerald-500" /> : <Copy size={12} />}
              </button>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {handleBack && (
            <button
              type="button"
              onClick={handleBack}
              className="px-4 py-2.5 rounded-xl text-sm font-medium text-gray-700 dark:text-gray-300 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
            >
              Voltar
            </button>
          )}
          <button
            type="button"
            onClick={save}
            disabled={saving || loading || !!loadError || !store}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl font-semibold text-sm text-white bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 shadow-md shadow-blue-500/20 hover:shadow-lg transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
            <span>{saving ? 'Salvando...' : 'Salvar Alterações'}</span>
          </button>
        </div>
      </div>

      {/* Alerta de Feedback (Sucesso / Erro) */}
      {feedback && (
        <div
          className={`flex items-center gap-3 p-4 rounded-xl border text-sm font-medium animate-in fade-in duration-200 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
              : 'bg-red-50 text-red-800 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 size={18} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
          ) : (
            <AlertTriangle size={18} className="text-red-600 dark:text-red-400 shrink-0" />
          )}
          <span className="flex-1">{feedback.message}</span>
        </div>
      )}

      {/* Loja não carregou: avisa e bloqueia salvar por cima do padrão */}
      {!loading && loadError && (
        <div className="flex items-start gap-3 p-4 rounded-xl border text-sm font-medium bg-red-50 text-red-800 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800">
          <AlertTriangle size={18} className="text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Não consegui carregar esta loja.</p>
            <p className="mt-0.5 font-normal">{loadError} Nada foi alterado — o botão Salvar fica desativado para não apagar as restrições e a isenção atuais. Volte para a lista de lojas e tente de novo.</p>
          </div>
        </div>
      )}

      {/* Isenção de Mensalidade por Usuário */}
      <div className="rounded-2xl p-5 bg-white dark:bg-gray-900 border border-emerald-200/80 dark:border-emerald-800/60 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className={`h-11 w-11 rounded-xl flex items-center justify-center shrink-0 ${isentoMensalidade ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400' : 'bg-gray-100 dark:bg-gray-800 text-gray-500 dark:text-gray-400'}`}>
            <ShieldCheck size={24} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-base font-bold text-gray-900 dark:text-white">Isenção de Mensalidade por Usuário</h3>
              <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider ${isentoMensalidade ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300' : 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400'}`}>
                {isentoMensalidade ? 'Usuário Isento' : 'Cobrança Normal'}
              </span>
            </div>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 max-w-2xl">
              {owner ? (
                <span>
                  Proprietário: <strong className="text-gray-900 dark:text-white font-semibold">{owner.name || owner.email}</strong>.
                  A isenção é concedida por conta de usuário — todas as lojas deste proprietário têm acesso livre ao sistema sem cobranças ou bloqueios.
                </span>
              ) : (
                <span>
                  Quando ativado, o usuário proprietário desta loja fica isento de mensalidade, e todas as suas lojas têm acesso liberado sem cobranças.
                </span>
              )}
            </p>
          </div>
        </div>

        <label className="relative inline-flex items-center cursor-pointer shrink-0 self-start md:self-center">
          <input
            type="checkbox"
            disabled={loading || !!loadError || !store}
            checked={isentoMensalidade}
            onChange={(e) => {
              setIsentoMensalidade(e.target.checked)
              if (feedback) setFeedback(null)
            }}
            className="sr-only peer"
          />
          <div className="w-14 h-7 bg-gray-200 peer-focus:outline-none rounded-full peer dark:bg-gray-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[4px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-6 after:w-6 after:transition-all dark:border-gray-600 peer-checked:bg-emerald-600"></div>
          <span className="ml-3 text-sm font-semibold text-gray-700 dark:text-gray-300">
            {isentoMensalidade ? 'Isento' : 'Cobrar'}
          </span>
        </label>
      </div>

      {/* 2. Cards de Métricas e Status dos Módulos */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {/* Total de Páginas */}
        <div className="rounded-2xl p-4 bg-white dark:bg-gray-900 border border-gray-200/80 dark:border-gray-800 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">Total de Páginas</p>
            <h3 className="text-2xl font-extrabold text-gray-900 dark:text-white mt-0.5">{stats.total} módulos</h3>
            <p className="text-[11px] text-gray-400 dark:text-gray-500">Itens existentes na sidebar da loja</p>
          </div>
          <div className="h-10 w-10 rounded-xl bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 flex items-center justify-center">
            <SlidersHorizontal size={20} />
          </div>
        </div>

        {/* Habilitados na Sidebar */}
        <div className="rounded-2xl p-4 bg-white dark:bg-gray-900 border border-gray-200/80 dark:border-gray-800 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">Visíveis na Sidebar</p>
            <h3 className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-0.5">{stats.active} ativos</h3>
            <p className="text-[11px] text-gray-400 dark:text-gray-500">Acessíveis pelo lojista</p>
          </div>
          <div className="h-10 w-10 rounded-xl bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
            <CheckCircle2 size={20} />
          </div>
        </div>

        {/* Ocultos da Loja */}
        <div className="rounded-2xl p-4 bg-white dark:bg-gray-900 border border-gray-200/80 dark:border-gray-800 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">Ocultos / Desativados</p>
            <h3 className="text-2xl font-extrabold text-gray-700 dark:text-gray-300 mt-0.5">{stats.inactive} ocultos</h3>
            <p className="text-[11px] text-gray-400 dark:text-gray-500">Sem acesso pelo lojista</p>
          </div>
          <div className="h-10 w-10 rounded-xl bg-gray-100 dark:bg-gray-800 text-gray-500 dark:text-gray-400 flex items-center justify-center">
            <ShieldCheck size={20} />
          </div>
        </div>
      </div>

      {/* 3. Barra de Busca, Filtro de Categoria e Ações Rápidas */}
      <div className="p-4 rounded-2xl bg-white dark:bg-gray-900 border border-gray-200/80 dark:border-gray-800 shadow-sm space-y-3 sm:space-y-0 sm:flex sm:items-center sm:justify-between gap-4">
        {/* Campo de Busca */}
        <div className="relative flex-1 max-w-md">
          <Search size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar página da sidebar..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 text-sm text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-blue-500 transition-all"
          />
        </div>

        {/* Filtros e Ações Rápidas */}
        <div className="flex items-center gap-2.5 flex-wrap">
          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="px-3 py-2.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 text-xs sm:text-sm text-gray-700 dark:text-gray-300 focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="all">Todas as Categorias</option>
            {categories
              .filter((c) => c !== 'all')
              .map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
          </select>

          {/* Botões Ativar Todos / Desativar Todos */}
          <button
            type="button"
            onClick={() => setAllModules(true)}
            className="px-3 py-2 text-xs font-semibold rounded-xl text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition-colors cursor-pointer"
          >
            Habilitar Todos
          </button>
          <button
            type="button"
            onClick={() => setAllModules(false)}
            className="px-3 py-2 text-xs font-medium rounded-xl text-gray-600 dark:text-gray-400 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors cursor-pointer"
          >
            Desabilitar Todos
          </button>
        </div>
      </div>

      {/* 4. Grade de Módulos (Cards Interativos) */}
      {loading ? (
        <div className="flex flex-col items-center justify-center p-16 rounded-2xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 text-center">
          <Loader2 className="animate-spin text-blue-600 mb-3" size={36} />
          <p className="text-sm font-medium text-gray-600 dark:text-gray-400">Carregando permissões da loja...</p>
        </div>
      ) : loadError || !store ? (
        <div className="p-12 text-center rounded-2xl bg-white dark:bg-gray-900 border border-red-200 dark:border-red-800 shadow-sm">
          <AlertTriangle className="mx-auto mb-3 text-red-500" size={32} />
          <p className="text-sm font-semibold text-gray-900 dark:text-white">Loja não carregada</p>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">As permissões não são mostradas para não confundir com o padrão. Volte e abra a loja de novo.</p>
        </div>
      ) : filteredModules.length === 0 ? (
        <div className="p-12 text-center rounded-2xl bg-white dark:bg-gray-900 border border-gray-200/80 dark:border-gray-800 shadow-sm">
          <p className="text-sm text-gray-500 dark:text-gray-400">Nenhuma página encontrada para os filtros selecionados.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredModules.map((mod) => {
            const Icon = mod.icon
            const isActive = allowed[mod.key] !== false

            return (
              <div
                key={mod.key}
                onClick={() => toggle(mod.key)}
                className={`relative flex items-start justify-between gap-4 p-4 rounded-2xl border transition-all cursor-pointer ${
                  isActive
                    ? 'bg-white dark:bg-gray-900 border-gray-200/90 dark:border-gray-800 shadow-xs hover:border-emerald-500/50 dark:hover:border-emerald-500/50'
                    : 'bg-gray-50/60 dark:bg-gray-900/40 border-gray-200/50 dark:border-gray-800/50 opacity-75 hover:opacity-100'
                }`}
              >
                <div className="flex items-start gap-3.5 min-w-0 flex-1">
                  <div
                    className={`h-11 w-11 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                      isActive
                        ? 'bg-gradient-to-br from-blue-500 to-indigo-600 text-white shadow-xs'
                        : 'bg-gray-100 dark:bg-gray-800 text-gray-400'
                    }`}
                  >
                    <Icon size={20} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h4 className="text-sm font-bold text-gray-900 dark:text-white leading-tight">
                        {mod.label}
                      </h4>
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-medium bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400 shrink-0">
                        {mod.category}
                      </span>
                      {mod.key === 'notas' && (
                        <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300">
                          SEFAZ
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 leading-relaxed">
                      {mod.desc}
                    </p>
                  </div>
                </div>

                {/* Switch Toggle */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    toggle(mod.key)
                  }}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-emerald-500/40 ${
                    isActive ? 'bg-emerald-500' : 'bg-gray-300 dark:bg-gray-700'
                  }`}
                  aria-pressed={isActive}
                >
                  <span
                    className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform ${
                      isActive ? 'translate-x-5' : 'translate-x-0.5'
                    }`}
                  />
                </button>
              </div>
            )
          })}
        </div>
      )}

      {/* 5. Barra Inferior de Ação */}
      <div className="flex items-center justify-between p-4 rounded-2xl bg-white dark:bg-gray-900 border border-gray-200/80 dark:border-gray-800 shadow-sm">
        <div className="text-xs text-gray-500 dark:text-gray-400">
          As alterações em <strong>sidebarPages</strong> entram em vigor imediatamente na barra lateral e nas telas da loja.
        </div>
        <div className="flex items-center gap-3">
          {handleBack && (
            <button
              type="button"
              onClick={handleBack}
              className="px-4 py-2 rounded-xl text-xs font-medium text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors cursor-pointer"
            >
              Voltar
            </button>
          )}
          <button
            type="button"
            onClick={save}
            disabled={saving || loading || !!loadError || !store}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl font-semibold text-sm text-white bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 shadow-md shadow-blue-500/20 transition-all disabled:opacity-50 cursor-pointer"
          >
            {saving && <Loader2 size={16} className="animate-spin" />}
            <span>{saving ? 'Salvando...' : 'Salvar Alterações'}</span>
          </button>
        </div>
      </div>
    </div>
  )
}
