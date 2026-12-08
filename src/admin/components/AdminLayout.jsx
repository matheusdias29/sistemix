import React, { useState } from 'react'
import {
  LayoutDashboard,
  Store,
  Users,
  Bell,
  CreditCard,
  UserCheck,
  DollarSign,
  LogOut,
  Menu,
  ChevronRight,
  X,
  FileText,
  Clipboard,
} from 'lucide-react'

const NAV_ITEMS = [
  { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, description: 'Indicadores e faturamento' },
  { key: 'stores', label: 'Lojas', icon: Store, description: 'Lojas cadastradas' },
  { key: 'users', label: 'Usuários', icon: Users, description: 'Contas e acessos' },
  { key: 'plans', label: 'Planos', icon: CreditCard, description: 'Assinaturas e preços' },
  { key: 'trials', label: 'Em teste', icon: UserCheck, description: 'Período de avaliação' },
  { key: 'payments', label: 'Pagamentos', icon: DollarSign, description: 'Gateway e faturas' },
  { key: 'billing', label: 'Faturamento', icon: Clipboard, description: 'Relatórios e análises de faturamento' },
  { key: 'notifications', label: 'Notificações', icon: Bell, description: 'Avisos às lojas' },
]

export default function AdminLayout({ user, currentView, onViewChange, onLogout, children }) {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const current = NAV_ITEMS.find((item) => item.key === currentView) || NAV_ITEMS[0]

  const handleLogout = () => {
    if (onLogout) onLogout()
    setSidebarOpen(false)
  }

  return (
    <div className="flex h-screen w-full overflow-hidden bg-gray-50 dark:bg-gray-950 text-gray-900 dark:text-gray-100 font-sans">
      {/* Overlay mobile */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 backdrop-blur-sm md:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar - Design e estrutura da sidebar interna com todas as funcionalidades */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-64 bg-white dark:bg-gray-900 border-r border-gray-200 dark:border-gray-800 flex flex-col h-full shadow-xl md:shadow-none transition-transform duration-300 ease-in-out md:static md:translate-x-0 shrink-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
        aria-label="Navegação principal"
      >
        {/* Header da Sidebar */}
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
          <button
            type="button"
            aria-label="Fechar menu"
            onClick={() => setSidebarOpen(false)}
            className="md:hidden p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-lg transition-colors"
          >
            <X size={20} />
          </button>
        </div>

        {/* Navegação */}
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon
            const isActive = currentView === item.key
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  onViewChange(item.key)
                  setSidebarOpen(false)
                }}
                className={`flex items-center gap-3 w-full px-4 py-3 rounded-xl text-left transition-all ${
                  isActive
                    ? 'bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 shadow-sm shadow-blue-900/10 font-medium'
                    : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800/50 hover:text-gray-900 dark:hover:text-white'
                }`}
              >
                <Icon size={18} className={isActive ? 'text-blue-600 dark:text-blue-400 shrink-0' : 'text-gray-400 dark:text-gray-500 shrink-0'} />
                <div className="flex-1 min-w-0">
                  <div className={`text-sm ${isActive ? 'font-semibold text-blue-600 dark:text-blue-400' : 'font-medium text-gray-900 dark:text-white'}`}>
                    {item.label}
                  </div>
                  <div className="text-[10px] text-gray-400 dark:text-gray-500 truncate">{item.description}</div>
                </div>
                {isActive && <ChevronRight size={14} className="text-blue-500 shrink-0" />}
              </button>
            )
          })}
        </nav>

        {/* Rodapé com usuário e logout */}
        <div className="p-4 border-t border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-gray-900/50 space-y-3">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 shrink-0 rounded-xl bg-gradient-to-r from-blue-500 to-indigo-600 flex items-center justify-center text-white font-medium shadow-lg shadow-blue-900/20">
              {user?.name ? user.name.slice(0, 2).toUpperCase() : 'AD'}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium text-gray-900 dark:text-white truncate">
                {user?.name || 'Administrador'}
              </div>
              <div className="text-[10px] text-gray-400 dark:text-gray-500 truncate">
                {user?.email || 'admin@sistemix.com'}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-3 px-4 py-3 text-sm font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-xl transition-colors"
          >
            <LogOut size={18} className="text-red-600 dark:text-red-400" />
            <span>Sair</span>
          </button>
        </div>
      </aside>

      {/* Conteúdo Principal */}
      <div className="flex-1 min-w-0 flex flex-col h-full overflow-hidden">
        {/* Header superior */}
        <header className="sticky top-0 z-30 border-b border-gray-200/80 dark:border-gray-800 bg-white/80 dark:bg-gray-900/80 backdrop-blur-md shrink-0">
          <div className="flex min-h-[64px] items-center gap-3 px-4 sm:px-6 py-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="md:hidden p-2 text-gray-500 hover:text-gray-700 dark:hover:text-gray-300 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800"
              aria-label="Abrir menu"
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

        {/* Scrollable Main */}
        <main className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">
          {children}
        </main>
      </div>
    </div>
  )
}
