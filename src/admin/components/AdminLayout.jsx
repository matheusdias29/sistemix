import React, { useEffect, useState } from 'react'
import { LayoutDashboard, Users, Store, LogOut, Bell, Menu, X, Layers, FlaskConical, ShieldCheck, CreditCard } from 'lucide-react'
import { listenUsers } from '../../services/users'
import { listenAllSubscriptions } from '../../services/subscriptions'

const MENU_SECTIONS = [
  {
    title: 'Visão geral',
    items: [
      { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, description: 'Indicadores e faturamento' },
    ],
  },
  {
    title: 'Gestão',
    items: [
      { id: 'stores', label: 'Lojas', icon: Store, description: 'Lojas cadastradas na plataforma' },
      { id: 'users', label: 'Usuários', icon: Users, description: 'Contas e acessos' },
      { id: 'plans', label: 'Planos', icon: Layers, description: 'Planos de assinatura e preços' },
      { id: 'trials', label: 'Em teste', icon: FlaskConical, description: 'Contas em período de avaliação', badgeKey: 'trials' },
      { id: 'payments', label: 'Pagamentos', icon: CreditCard, description: 'Gateway de pagamento e tokens', badgeKey: 'payments' },
    ],
  },
  {
    title: 'Comunicação',
    items: [
      { id: 'notifications', label: 'Notificações', icon: Bell, description: 'Avisos enviados às lojas' },
    ],
  },
]

const ALL_ITEMS = MENU_SECTIONS.flatMap(s => s.items)

const initialsOf = (name) =>
  String(name || 'Admin')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(p => p[0]?.toUpperCase())
    .join('') || 'A'

export default function AdminLayout({ children, user, onViewChange, currentView, onLogout }) {
  const [trialUsersCount, setTrialUsersCount] = useState(0)
  const [users, setUsers] = useState([])
  const [subs, setSubs] = useState([])
  const [sidebarOpen, setSidebarOpen] = useState(false)

  const toDate = (d) => {
    if (!d) return null
    try {
      if (typeof d?.toDate === 'function') return d.toDate()
      if (typeof d?.seconds === 'number') return new Date(d.seconds * 1000)
      const x = new Date(d)
      return Number.isNaN(x.getTime()) ? null : x
    } catch {
      return null
    }
  }

  useEffect(() => {
    const unsubUsers = listenUsers((list) => setUsers(list))
    const unsubSubs = listenAllSubscriptions((list) => setSubs(list))
    return () => { unsubUsers && unsubUsers(); unsubSubs && unsubSubs() }
  }, [])

  useEffect(() => {
    const now = new Date()
    const subsByOwner = {}
    ;(subs || []).forEach(s => { if (s?.id) subsByOwner[s.id] = s })

    const count = (users || []).filter(u => {
      if (!u) return false
      if (u.trial) return true
      const sub = subsByOwner[u.id]
      const trialEnd = toDate(sub?.trialEnd)
      return !!trialEnd && trialEnd.getTime() >= now.getTime()
    }).length

    setTrialUsersCount(count)
  }, [users, subs])

  useEffect(() => {
    if (!sidebarOpen) return
    const onKey = (e) => { if (e.key === 'Escape') setSidebarOpen(false) }
    window.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [sidebarOpen])

  // badge 'payments' fica sem contagem (baseline 0) — apenas visual no futuro
  const badges = { trials: trialUsersCount, payments: 0 }
  const current = ALL_ITEMS.find(i => i.id === currentView) || ALL_ITEMS[0]

  const closeSidebarAndGo = (id) => {
    onViewChange(id)
    setSidebarOpen(false)
  }

  const renderSidebar = () => (
    <>
      <div className="flex items-center justify-between gap-3 px-5 pt-6 pb-5">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 shadow-lg shadow-blue-900/40">
            <ShieldCheck size={20} className="text-white" />
          </div>
          <div className="min-w-0">
            <div className="text-[15px] font-bold tracking-tight text-white">Sistemix</div>
            <div className="text-[11px] font-medium uppercase tracking-widest text-slate-400">Painel Admin</div>
          </div>
        </div>
        <button
          type="button"
          aria-label="Fechar menu"
          onClick={() => setSidebarOpen(false)}
          className="md:hidden rounded-lg p-1.5 text-slate-400 hover:bg-white/5 hover:text-white transition-colors"
        >
          <X size={20} />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 pb-4">
        {MENU_SECTIONS.map(section => (
          <div key={section.title} className="mt-4 first:mt-0">
            <div className="px-3 pb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">{section.title}</div>
            <div className="space-y-1">
              {section.items.map(item => {
                const Icon = item.icon
                const isActive = currentView === item.id
                const badge = item.badgeKey ? badges[item.badgeKey] : 0
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => closeSidebarAndGo(item.id)}
                    className={`group relative flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all ${
                      isActive
                        ? 'bg-gradient-to-r from-blue-600/90 to-indigo-600/80 text-white shadow-lg shadow-blue-950/50'
                        : 'text-slate-300 hover:bg-white/5 hover:text-white'
                    }`}
                  >
                    <Icon size={18} className={isActive ? 'text-white' : 'text-slate-400 group-hover:text-white'} />
                    <span className="flex-1 text-left">{item.label}</span>
                    {badge > 0 && (
                      <span className={`min-w-[22px] rounded-full px-1.5 py-0.5 text-center text-[11px] font-bold ${
                        isActive ? 'bg-white/20 text-white' : 'bg-amber-500/15 text-amber-400'
                      }`}>
                        {badge}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="border-t border-white/5 p-3">
        <div className="flex items-center gap-3 rounded-xl bg-white/[0.03] px-3 py-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-slate-600 to-slate-700 text-xs font-bold text-white ring-2 ring-white/10">
            {initialsOf(user?.name)}
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-semibold text-white">{user?.name || 'Administrador'}</div>
            <div className="truncate text-[11px] text-slate-400">{user?.email || 'Administrador'}</div>
          </div>
          <button
            type="button"
            onClick={() => { onLogout?.(); setSidebarOpen(false) }}
            title="Sair"
            aria-label="Sair"
            className="rounded-lg p-2 text-slate-400 hover:bg-red-500/10 hover:text-red-400 transition-colors"
          >
            <LogOut size={17} />
          </button>
        </div>
      </div>
    </>
  )

  return (
    <div className="flex min-h-screen md:h-screen w-full bg-slate-50 dark:bg-gray-950 text-gray-900 dark:text-gray-100">
      {/* Sidebar desktop */}
      <aside className="hidden md:flex w-[264px] shrink-0 flex-col bg-slate-950 border-r border-white/5">
        {renderSidebar()}
      </aside>

      {/* Sidebar mobile */}
      {sidebarOpen && (
        <div
          className="md:hidden fixed inset-0 z-40 bg-black/60 backdrop-blur-sm"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}
      <aside
        className={`md:hidden fixed top-0 left-0 z-50 flex h-full w-72 flex-col bg-slate-950 shadow-2xl transition-transform duration-200 ease-out ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
        aria-hidden={!sidebarOpen}
      >
        {renderSidebar()}
      </aside>

      {/* Conteúdo */}
      <main className="flex-1 min-w-0 w-full md:overflow-y-auto">
        <header className="sticky top-0 z-30 border-b border-gray-200/80 dark:border-gray-800 bg-white/80 dark:bg-gray-900/80 backdrop-blur-md">
          <div className="flex min-h-[64px] items-center gap-3 px-3 sm:px-6 py-3">
            <button
              type="button"
              aria-label="Abrir menu"
              onClick={() => setSidebarOpen(true)}
              className="md:hidden inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 bg-white dark:bg-gray-800 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
            >
              <Menu size={20} />
            </button>
            <div className="min-w-0 flex-1">
              <div className="hidden sm:flex items-center gap-1.5 text-[11px] font-medium text-gray-400 dark:text-gray-500">
                <span>Admin</span>
                <span>/</span>
                <span className="text-gray-600 dark:text-gray-300">{current.label}</span>
              </div>
              <h2 className="truncate text-base sm:text-lg font-bold text-gray-900 dark:text-white">{current.label}</h2>
            </div>
            <div className="hidden lg:block text-right">
              <div className="text-xs text-gray-500 dark:text-gray-400">{current.description}</div>
              <div className="text-[11px] font-medium text-gray-400 dark:text-gray-500 capitalize">
                {new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' })}
              </div>
            </div>
          </div>
        </header>
        <div className="p-3 sm:p-5 md:p-8">
          {children}
        </div>
      </main>
    </div>
  )
}
