import { NavLink, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Users,
  Store,
  CreditCard,
  FileText,
  UserCheck,
  Clock,
  Settings,
  LogOut,
  ChevronLeft,
  ChevronRight,
  ShieldAlert,
} from 'lucide-react';
import { cn } from '../../utils';
import { useState } from 'react';
import { auth } from '../../../firebase/config';
import { signOut } from 'firebase/auth';

const NAV_ITEMS = [
  {
    section: 'Visão Geral',
    items: [
      { label: 'Dashboard', path: '/admin/dashboard', icon: LayoutDashboard },
    ],
  },
  {
    section: 'Gestão',
    items: [
      { label: 'Usuários', path: '/admin/users', icon: Users },
      { label: 'Lojas', path: '/admin/stores', icon: Store },
      { label: 'Planos', path: '/admin/plans', icon: FileText },
    ],
  },
  {
    section: 'Financeiro',
    items: [
      { label: 'Pagamentos', path: '/admin/payments', icon: CreditCard },
      { label: 'Solicitações Trial', path: '/admin/trial-requests', icon: Clock },
      { label: 'Usuários Trial', path: '/admin/trial-users', icon: UserCheck },
    ],
  },
  {
    section: 'Sistema',
    items: [
      { label: 'Configurações Loja', path: '/admin/store-settings', icon: Settings },
    ],
  },
];

export default function AdminSidebar({ className }) {
  const [collapsed, setCollapsed] = useState(false);
  const navigate = useNavigate();

  const handleLogout = async () => {
    try {
      await signOut(auth);
      navigate('/login');
    } catch (err) {
      console.error('Erro ao sair:', err);
    }
  };

  return (
    <aside
      className={cn(
        'relative flex flex-col border-r border-gray-200 bg-white transition-all duration-300 dark:border-gray-800 dark:bg-gray-900 z-30',
        collapsed ? 'w-16' : 'w-64',
        className
      )}
    >
      {/* Brand / Logo */}
      <div className="flex h-16 items-center justify-between border-b border-gray-200 px-4 dark:border-gray-800">
        {!collapsed && (
          <div className="flex items-center gap-2 overflow-hidden">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#00a65a] text-white font-bold text-sm shadow-sm flex-shrink-0">
              SX
            </div>
            <span className="truncate font-bold tracking-tight text-gray-900 dark:text-gray-100 text-sm">
              SISTEMIX Admin
            </span>
          </div>
        )}
        {collapsed && (
          <div className="mx-auto flex h-8 w-8 items-center justify-center rounded-lg bg-[#00a65a] text-white font-bold text-sm shadow-sm">
            SX
          </div>
        )}
      </div>

      {/* Nav List */}
      <nav className="flex-1 space-y-6 overflow-y-auto p-3">
        {NAV_ITEMS.map((group) => (
          <div key={group.section} className="space-y-1">
            {!collapsed && (
              <p className="px-3 text-[10px] font-semibold uppercase tracking-wider text-gray-400 dark:text-gray-500">
                {group.section}
              </p>
            )}
            {group.items.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.path}
                  to={item.path}
                  className={({ isActive }) =>
                    cn(
                      'flex items-center gap-3 rounded-lg px-3 py-2 text-xs font-medium transition-colors',
                      isActive
                        ? 'bg-[#e8f5ee] text-[#00a65a] font-semibold dark:bg-[#00a65a]/20 dark:text-[#00a65a]'
                        : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-gray-200',
                      collapsed && 'justify-center px-2'
                    )
                  }
                  title={collapsed ? item.label : undefined}
                >
                  <Icon className="h-4 w-4 flex-shrink-0" />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </NavLink>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Footer Actions */}
      <div className="border-t border-gray-200 p-2 dark:border-gray-800 space-y-1">
        <button
          type="button"
          onClick={() => setCollapsed(!collapsed)}
          className="flex w-full items-center justify-center gap-2 rounded-lg py-2 text-xs text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800"
          title={collapsed ? 'Expandir' : 'Recolher'}
        >
          {collapsed ? <ChevronRight className="h-4 w-4" /> : (
            <>
              <ChevronLeft className="h-4 w-4" />
              <span className="text-xs">Recolher</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={handleLogout}
          className={cn(
            'flex w-full items-center gap-3 rounded-lg px-3 py-2 text-xs font-medium text-red-600 transition-colors hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/30',
            collapsed && 'justify-center px-2'
          )}
          title="Sair"
        >
          <LogOut className="h-4 w-4 flex-shrink-0" />
          {!collapsed && <span>Sair</span>}
        </button>
      </div>
    </aside>
  );
}
