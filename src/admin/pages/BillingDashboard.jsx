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
    const startTime = Date.now()

    // Load stores
    const unsubStores = listenAllStores((data) => setStores(data || []))

    // Load users
    const unsubUsers = listenUsers((data) => setUsers(data || []))

    // Load all invoices
    const loadAllInvoices = async () => {
      const allInvoices = []

      // Get invoices for each store
      for (const store of stores) {
        const storeId = store.id || store.storeId
        if (!storeId) continue

        try {
          const storeInvoices = await getInvoicesByOwner(storeId)
          allInvoices.push(...storeInvoices)
        } catch (error) {
          console.error(`Error loading invoices for store ${storeId}:`, error)
        }
      }

      setInvoices(allInvoices)
      setLoading(false)  // Set loading to false after all data is loaded
    }

    // Run after stores and users are loaded
    const checkReady = setInterval(() => {
      if (stores.length > 0 && users.length > 0) {
        clearInterval(checkReady)
        loadAllInvoices()
      } else if (Date.now() - startTime > 5000) {  // 5 second timeout
        clearInterval(checkReady)
        console.warn("Timeout waiting for stores/users to load, proceeding with available data")
        loadAllInvoices()
      }
    }, 100)

    // Cleanup
    return () => {
      unsubStores()
      unsubUsers()
      clearInterval(checkReady)
    }
  }, [stores, users])

  // Compute billing summary for each store/user
  useEffect(() => {
    if (!stores.length || !users.length || !invoices.length) return

    const summary = []

    stores.forEach((store) => {
      const storeUsers = users.filter((u) => u.storeId === store.id || u.store === store.id)
      const storeInvoices = invoices.filter((inv) => inv.ownerId === store.id || inv.store === store.id)

      // Get subscription for this store
      const storeInvoicesPaid = storeInvoices.filter(
        (inv) => String(inv.status || inv.paymentStatus || '').toLowerCase() === 'paid'
      )
      const storeInvoicesPending = storeInvoices.filter(
        (inv) => String(inv.status || inv.paymentStatus || '').toLowerCase() !== 'paid'
          && !String(inv.status || inv.paymentStatus || '').toLowerCase().includes('cancel')
      )
      const storeInvoicesOverdue = storeInvoices.filter((inv) => {
        const due = toDate(inv.dueDate)
        const now = new Date()
        if (!due) return false
        return now > due && !storeInvoicesPaid.some((p) => p.id === inv.id)
      })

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

  // Calculate summaries for display
  const totalRevenue = billingData
    ? billingData.reduce((sum, item) => sum + item.totalRevenue, 0)
    : 0
  const paidRevenue = billingData
    ? billingData.reduce((sum, item) => sum + item.paidRevenue, 0)
    : 0
  const totalPending = billingData
    ? billingData.reduce((sum, item) => sum + item.pendingInvoices, 0)
    : 0
  const totalOverdue = billingData
    ? billingData.reduce((sum, item) => sum + item.totalOverdue, 0)
    : 0
  const totalStores = billingData ? billingData.length : 0
  const totalUsers = billingData
    ? billingData.reduce((sum, item) => sum + item.totalUsers, 0)
    : 0
  const pendingRate = totalRevenue > 0 ? ((totalPending / totalRevenue) * 100).toFixed(1) : 0
  const collectionRate = totalRevenue > 0 ? ((paidRevenue / totalRevenue) * 100).toFixed(1) : 0

  if (loading) {
    return (
      <div className="py-8 text-center">
        <Loader2 className="inline-block mr-2 animate-spin h-8 w-8" />
        <span>Carregando dados de faturamento...</span>
      </div>
    )
  }

  if (!store) {
    return (
      <div className="py-8 text-center">
        <Loader2 className="inline-block mr-2 animate-spin h-8 w-8" />
        <span>Selecionando loja...</span>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {/* Store Header */}
      <div className="rounded-xl border p-6 bg-white dark:bg-gray-800">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h1 className="text-xl font-bold text-gray-900 dark:text-gray-100">
              Faturamento - {store?.name || store?.nome || 'Loja'}
            </h1>
            <p className="text-sm text-gray-500 dark:text-gray-400">
              ID: {store?.id || 'N/A'}
            </p>
          </div>
          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="rounded border px-3 py-2 dark:bg-gray-700 dark:text-white"
          >
            <option value="all">Todos</option>
            <option value="pago">Pago</option>
            <option value="pendente">Pendente</option>
            <option value="atraso">Em Atraso</option>
            <option value="tolerancia">Em Tolerância</option>
          </select>
        </div>

        {/* Summary Stats */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-xl border p-3 bg-gray-50 dark:bg-gray-800">
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm text-gray-500 dark:text-gray-400">Faturamento Total</span>
              <span className="text-xl font-bold text-green-600">${totalRevenue.toFixed(2)}</span>
            </div>
            <div className="text-sm text-gray-400 dark:text-gray-500">R$ {paidRevenue.toFixed(2)} pagos</div>
          </div>

          <div className="rounded-xl border p-3 bg-gray-50 dark:bg-gray-800">
            <div className="text-amber-600 font-medium">Total Pendente</div>
            <div className="text-2xl font-bold text-amber-600">${totalPending.toFixed(2)}</div>
            <div className="text-sm text-gray-400 dark:text-gray-500">({store?.totalStores || 'N/A'} lojas)</div>
          </div>

          <div className="rounded-xl border p-4 bg-white dark:bg-gray-800">
            <div className="text-amber-600 font-medium">Em Atraso</div>
            <div className="text-2xl font-bold text-red-600">${totalOverdue.toFixed(2)}</div>
            <div className="text-sm text-gray-400 dark:text-gray-500">({Math.round(pendingRate)}% de pendência)</div>
          </div>

          <div className="rounded-xl border p-4 bg-white dark:bg-gray-800">
            <div className="text-green-600 font-medium">Coletado</div>
            <div className="text-2xl font-bold text-green-700">R$ {collectionRate > 0 ? collectionRate : '0,0'}%</div>
            <div className="text-xs text-gray-500">R$</div>
          </div>
        </div>
      </div>

      {/* Invoices Table */}
      <div className="overflow-x-auto rounded-lg border dark:border-gray-700">
        <table className="min-w-full">
          <thead>
            <tr className="border-b dark:border-gray-700">
              <th className="p-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                ID Fatura
              </th>
              <th className="p-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                Usuário
              </th>
              <th className="p-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                Status
              </th>
              <th className="p-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                Data Vencimento
              </th>
              <th className="p-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                Valor (R$)
              </th>
              <th className="p-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                Ação
              </th>
            </tr>
          </thead>
          <tbody>
            {invoices.map((inv) => {
              const paid = String(inv.status || inv.paymentStatus || '').toLowerCase() === 'paid'
              const due = toDate(inv.dueDate)
              const now = new Date()
              const isOverdue = !paid && due && now > due

              const statusClass =
                paid
                  ? 'bg-green-100 dark:bg-green-900 text-green-800'
                  : isOverdue
                    ? 'bg-red-100 dark:bg-red-900 text-red-800'
                    : 'bg-yellow-100 dark:bg-yellow-900 text-yellow-800'

              const statusText =
                paid ? 'Pago' : isOverdue ? 'Em Atraso' : 'Pendente'

              return (
                <tr
                  key={inv.id}
                  className={`border-b dark:border-gray-700 ${statusClass}`}
                >
                  <td className="p-3 font-medium text-gray-900 dark:text-gray-100">
                    {inv.id?.substring(0, 8) || 'N/A'}
                  </td>
                  <td className="p-3 text-gray-600 dark:text-gray-300">
                    {inv.clientName || inv.userName || 'N/A'}
                  </td>
                  <td className="p-3">
                    <span className={statusClass}>
                      {statusText}
                    </span>
                  </td>
                  <td className="p-3 text-gray-500 dark:text-gray-400 text-sm">
                    {due ? `${due.getDate()}/${due.getMonth() + 1}/${due.getFullYear()}` : 'N/A'}
                  </td>
                  <td className="p-3 font-medium text-gray-900 dark:text-gray-100">
                    R$ {formatMoney(inv.amount || 0)}
                  </td>
                  <td className="p-3">
                    <button
                      onClick={() => window.open(`/admin/billing/${store?.id}/details/${inv.id}`, '_blank')}
                      className="text-blue-600 dark:text-blue-400 underline underline-offset-2 text-sm"
                    >
                      Ver Mais
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}