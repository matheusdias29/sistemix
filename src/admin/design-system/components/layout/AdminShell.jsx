import { Bell, Moon, Sun, Search, User } from 'lucide-react';
import { useState, useEffect } from 'react';
import AdminSidebar from './AdminSidebar';
import { cn } from '../../utils';

export default function AdminShell({ children, breadcrumbs, headerActions }) {
  const [darkMode, setDarkMode] = useState(() => {
    return document.documentElement.classList.contains('dark');
  });

  const toggleDarkMode = () => {
    const isDark = document.documentElement.classList.toggle('dark');
    setDarkMode(isDark);
    localStorage.setItem('theme', isDark ? 'dark' : 'light');
  };

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-gray-50 text-gray-900 dark:bg-gray-950 dark:text-gray-100 font-sans">
      {/* Sidebar */}
      <AdminSidebar />

      {/* Main Container */}
      <div className="flex flex-1 flex-col overflow-hidden">
        {/* Top Header */}
        <header className="flex h-16 items-center justify-between border-b border-gray-200 bg-white px-6 dark:border-gray-800 dark:bg-gray-900 z-20">
          {/* Breadcrumbs or Title */}
          <div className="flex items-center gap-4">
            {breadcrumbs}
          </div>

          {/* Actions & Profile */}
          <div className="flex items-center gap-3">
            {headerActions}

            {/* Dark Mode Toggle */}
            <button
              type="button"
              onClick={toggleDarkMode}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-gray-200 text-gray-600 transition-colors hover:bg-gray-100 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800"
              aria-label="Alternar tema"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            {/* User Avatar Placeholder */}
            <div className="flex items-center gap-2 border-l border-gray-200 pl-3 dark:border-gray-800">
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300 font-semibold text-xs border border-gray-200 dark:border-gray-700">
                AD
              </div>
              <div className="hidden sm:block text-left">
                <p className="text-xs font-semibold leading-tight text-gray-900 dark:text-gray-100">Admin</p>
                <p className="text-[10px] text-gray-500 dark:text-gray-400">Administrador</p>
              </div>
            </div>
          </div>
        </header>

        {/* Scrollable Content Body */}
        <main className="flex-1 overflow-y-auto p-6 lg:p-8">
          <div className="mx-auto max-w-7xl space-y-6">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
