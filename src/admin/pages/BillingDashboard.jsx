import React, { useState, useEffect, useMemo } from 'react'
import {
  LayoutDashboard,
  Clipboard,
  DollarSign,
  ClipboardCheck,
  Loader2,
  X,
  AlertTriangle,
  Clock,
  Calendar,
  FileText,
  Users,
  Building2,
  Shield,
} from 'lucide-react'
import {
  listenAllStores,
} from '../../services/stores'
import {
  listenUsers,
} from '../../services/users'
import {
  listenInvoices,
  getInvoicesByOwner,
} from '../../services/invoices'
import {
  computeStatusWithInvoices,
  getSubscriptionBillingInfo,
} from '../../services/subscriptions'
import { getOwner } from '../../services/users'
import { getSubscription } from '../../services/subscriptions'

const formatMoney = (v) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v || 0)
const toDate = (d) => {
  if (!d) return null
  try {
    if (typeof d?.toDate === 'function') return d.toDate()
    if (typeof d?.seconds === 'number') return new Date(d.seconds * 1000)
    const x = new Date(d)
    return isNaN(x.getTime()) ? null : x
  } catch {
    return null
  }
}

const STATUS_COLORS = {
  pendente: 'border-amber-200/50 dark:border-amber-700/40 bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400',
  pago: 'border-emerald-200/50 dark:border-emerald-700/40 bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400',
  'em_atraso': 'border-red-200/50 dark:border-red-700/40 bg-red-50 dark:bg-red-900/30 text-red-700 dark:text-red-400',
  'em_tolerancia': 'border-yellow-200/50 dark:border-yellow-700/40 bg-yellow-50 dark:bg-yellow-900/30 text-yellow-700 dark:text-yellow-400',
  cancelado: 'border-gray-200/50 dark:border-gray-700/40 bg-gray-100 dark:bg-gray-800/30 text-gray-600 dark:text-gray-400',
}

const STATUS_LABELS = {
  pendente: 'Pendente',
  pago: 'Pago',
  'em_atraso': 'Em Atraso',
  'em_tolerancia': 'Em Tolerância',
  cancelado: 'Cancelado',
}

export default function BillingDashboard() {
  const [stores, setStores] = useState([])
  const [users, setUsers] = useState([])
  const [invoices, setInvoices] = useState([])
  const [billingData, setBillingData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [filterStatus, setFilterStatus] = useState('all')
  const [searchQuery, setSearchQuery] = useState('')

  // Load all data
  useEffect(() => {
    const unsubStores = listenAllStores((data) => setStores(data || []))
    const unsubUsers = listenUsers((data) => setUsers(data || []))

    // Load invoices - this listens to all invoices across stores
    const unsubInvoices = listenInvoices(null, (data) => {
      setInvoices(data || [])
    })

    return () => {
      unsubStores()
      unsubUsers()
      unsubInvoices()
    }
  }, [])

  // Compute billing summary for each store/user
  useEffect(() => {
    if (!stores.length || !users.length || !invoices.length) return

    const summary = []

    stores.forEach((store) => {
      const storeUsers = users.filter((u) => u.storeId === store.id || u.store === store.id)
      const storeInvoices = invoices.filter((inv) => inv.ownerId === store.id)

      // Get subscription for this store
      const storeInvoicesPaid = storeInvoices.filter(
        (inv) => String(inv.status || inv.paymentStatus || '').toLowerCase() === 'paid'
      )
      const storeInvoicesPending = storeInvoices.filter(
        (inv) => String(inv.status || inv.paymentStatus || '').toLowerCase() !== 'paid'
          && !String(inv.status || inv.paymentStatus || '').toLowerCase().includes('cancel')
      )
      const storeInvoicesOverdue = storeInvoices.filter(
        (inv) => {
          const due = toDate(inv.dueDate)
          const now = new Date()
          if (!due) return false
          return now > due && !storeInvoicesPaid.some((p) => p.id === inv.id)
        }
      )

      summary.push({
        storeId: store.id,
        storeName: store.name || store.nome || 'Loja sem nome',
        userCount: storeUsers.length,
        totalInvoices: storeInvoices.length,
        paidInvoices: storeInvoicesPaid.length,
        pendingInvoices: storeInvoicesPending.length,
        overdueInvoices: storeInvoicesOverdue.length,
        totalRevenue: storeInvoices.reduce(
          (sum, inv) => sum + (typeof inv.amount === 'number' ? inv.amount : 0),
          0
        ),
        paidRevenue: storeInvoicesPaid.reduce(
          (sum, inv) => sum + (typeof inv.amount === 'number' ? inv.amount : 0),
          0
        ),
      })
    })

    setBillingData(summary)
  }, [stores, users, invoices])

  // Filtered data
  const filteredData = useMemo(() => {
    if (!billingData) return []

    return billingData.filter((item) => {
      // Apply status filter
      if (filterStatus !== 'all') {
        const hasPending = item.pendingInvoices > 0
        const hasOverdue = item.overdueInvoices > 0
        const hasPaid = item.paidInvoices > 0

        let matches = false
        switch (filterStatus) {
          case 'pendente':
            matches = hasPending && !hasOverdue
            break
          case 'pago':
            matches = hasPaid > 0
            break
          case 'atraso':
            matches = hasOverdue
            break
          case 'tolerancia':
            // Would need tolerance logic
            matches = false
            break
          case 'cancelado':
            // Not directly available, skip
            matches = false
            break
          default:
            matches = true
        }

        if (!matches) return false
      }

      // Apply search filter
      if (searchQuery && searchQuery.trim()) {
        const lower = searchQuery.trim().toLowerCase()
        const matches = item.storeName.toLowerCase().includes(lower) ||
          item.storeId.toLowerCase().includes(lower)
        if (!matches) return false
      }

      return true
    })
  }, [billingData, filterStatus, searchQuery])

  const stats = useMemo(() => {
    if (!billingData || billingData.length === 0) {
      return {
        totalRevenue: 0,
        paidRevenue: 0,
        totalPending: 0,
        totalOverdue: 0,
        totalStores: 0,
        totalUsers: 0,
        pendingRate: 0,
        collectionRate: 0,
      }
    }

    const totalRevenue = billingData.reduce((sum, item) => sum + item.totalRevenue, 0)
    const paidRevenue = billingData.reduce((sum, item) => sum + item.paidRevenue, 0)
    const totalPending = billingData.reduce((sum, item) => sum + item.pendingInvoices, 0)
    const totalOverdue = billingData.reduce((sum, item) => sum + item.overdueInvoices, 0)
    const totalStores = billingData.length
    const totalUsers = billingData.reduce((sum, item) => sum + item.userCount, 0)

    return {
      totalRevenue,
      paidRevenue,
      totalPending,
      totalOverdue,
      totalStores,
      totalUsers,
      pendingRate: totalRevenue > 0 ? ((totalPending / totalRevenue) * 100).toFixed(1) : 0,
      collectionRate: totalRevenue > 0 ? ((paidRevenue / totalRevenue) * 100).toFixed(1) : 0,
    }
  }, [billingData])

  return (
    <div className="space-y-4">
      {/* Summary Stats */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <div className="rounded-xl border p-4 bg-white dark:bg-gray-800">
          <div className="flex items-center justify-between mb-2">
            <span className="text-sm text-gray-500 dark:text-gray-400">Faturamento Total</span>
            <span className="text-xl font-bold text-green-600">${stats.totalRevenue
              .toFixed(2)}</span>
          </div>
          <p className="text-sm text-gray-400 dark:text-gray-500">R$ {stats.paidRevenue.toFixed(2)} pagos</p>
        </div>

        <div className="rounded-xl border p-4 bg-white dark:bg-gray-800">
          <div className="flex items-center justify-between mb-2">
            <span className="text-sm text-gray-500 dark:text-gray-400">Total Pendente</span>
            <span className="text-xl font-bold text-amber-600">${stats.totalPending
              .toFixed(2)}</span>
          </div>
          <p className="text-sm text-gray-400 dark:text-gray-500">({stats.totalStores} lojas)</p>
        </div>

        <div className="rounded-xl border p-4 bg-white dark:bg-gray-800">
          <div className="flex items-center justify-between mb-2">
            <span className="text-sm text-gray-500 dark:text-gray-400">Em Atraso</span>
            <span className="text-xl font-bold text-red-600">${stats.totalOverdue
              .toFixed(2)}</span>
          </div>
          <p className="text-sm text-gray-400 dark:text-gray-500">({Math.round(stats.pendingRate)}% de pendência)</p>
        </div>

        <div className="rounded-xl border p-4 bg-white dark:bg-gray-800">
          <div className="flex items-center justify-between mb-2">
            <span className="text-sm text-gray-500 dark:text-gray-400">Taxa de Coleta</span>
            <span className="text-xl font-bold text-emerald-600">{stats.collectionRate}%</span>
          </div>
          <p className="text-sm text-gray-400 dark:text-gray-500">({stats.paidRevenue}/${stats.totalRevenue})</p>
        </div>

        <div className="rounded-xl border p-4 bg-white dark:bg-gray-800">
          <div className="flex items-center justify-between mb-2">
            <span className="text-sm text-gray-500 dark:text-gray-400">Total de Usuários</span>
            <span className="text-xl font-bold text-blue-600">{stats.totalUsers}</span>
          </div>
          <p className="text-sm text-gray-400 dark:text-gray-500">({stats.totalStores} lojas)</p>
        </div>
      </div>

      {/* Filters */}
      <div className="rounded-xl border p-4 bg-white dark:bg-gray-800 margin-top-4">
        <div className="flex flex-wrap gap-2">
          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="rounded border px-3 py-2 dark:bg-gray-700 dark:text-white"
          >
            <option value="all">Todos</option>
            <option value="pendente">Pendente</option>
            <option value="pago">Pago</option>
            <option value="atraso">Em Atraso</option>
            <option value="tolerancia">Em Tolerância</option>
            <option value="cancelado">Cancelado</option>
          </select>

          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Pesquisar loja/usuário..."
            className="rounded border px-3 py-2 dark:bg-gray-700 dark:text-white flex-1"
          />
        </div>
      </div>

      {/* Invoices Table */}
      {loading ? (
        <div className="py-8 text-center">
          <Loader2 className="inline-block mr-2 animate-spin" />
          Carregando dados de faturamento...
        </div>
      ) : !billingData || billingData.length === 0 ? (
        <div className="py-8 text-center text-gray-500 dark:text-gray-400">
          <X className="inline-block mr-2 h-5 w-5" />
          <span>Nenhum dado de faturamento encontrado.</span>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border dark:border-gray-700">
          <table className="min-w-full">
            <thead>
              <tr className="border-b dark:border-gray-700">
                <th className="p-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  Loja
                </th>
                <th className="p-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  Usuário
                </th>
                <th className="p-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  Total Faturas
                </th>
                <th className="p-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  Pagas
                </th>
                <th className="p-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  Pendentes
                </th>
                <th className="p-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  Em Atraso
                </th>
                <th className="p-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                    Faturamento (R$)
                </th>
                <th className="p-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                  Ação
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredData.map((item) => (
                <tr key={item.storeId} className="border-b dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-900">
                  <td className="p-3 font-medium text-gray-900 dark:text-gray-100">
                    {item.storeName.substring(0, 20)}
                  </td>
                  <td className="p-3 text-gray-600 dark:text-gray-300">
                    {item.userCount} usuário(s)
                  </td>
                  <td className="p-3 text-gray-600 dark:text-gray-300">
                    {item.totalInvoices}
                  </td>
                  <td className="p-3">
                    <span className={STATUS_COLORS.pago}>
                      {item.paidInvoices}
                    </span>
                  </td>
                  <td className="p-3">
                    <span className={STATUS_COLORS.pendente}>
                      {item.pendingInvoices}
                    </span>
                  </td>
                  <td className="p-3">
                    <span className={STATUS_COLORS['em_atraso']}>
                      {item.overdueInvoices}
                    </span>
                  </td>
                  <td className="p-3 font-medium text-gray-900 dark:text-gray-100">
                    R$ {item.totalRevenue.toFixed(2)}
                  </td>
                  <td className="p-3">
                    <button
                      onClick={() => window.open(`/admin/store/${item.storeId}/billing`, '_blank')}
                      className="text-blue-600 dark:text-blue-400 underline underline-offset-2"
                    >
                      Ver Detalhes
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}