import React, { useState, useEffect, useCallback } from 'react'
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
  Shield,
  TrendingUp,
} from 'lucide-react'
import {
  listenAllStores,
} from '../../services/stores'
import {
  listenUsers,
  getOwner,
} from '../../services/users'
import {
  listenInvoices,
  getInvoicesByOwner,
} from '../../services/invoices'
import { computeStatusWithInvoices, getSubscriptionBillingInfo } from '../../services/subscriptions'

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

export default function BillingDetails({ match }) {
  const [storeId, setStoreId] = useState(match?.params?.storeId || '')
  const [store, setStore] = useState(null)
  const [users, setUsers] = useState([])
  const [invoices, setInvoices] = useState([])
  const [billingInfo, setBillingInfo] = useState(null)
  const [loading, setLoading] = useState(true)
  const [filterStatus, setFilterStatus] = useState('all')

  // Compute billing info function (defined with useCallback for stability)
  const computeBillingInfo = useCallback(async () => {
    if (!store || !invoices.length) {
      setBillingInfo(null)
      return
    }

    try {
      // Get subscription
      const subscriptionModule = await import('../../services/subscriptions')
      const { getSubscription } = subscriptionModule
      const sub = await getSubscription(storeId)

      const status = await computeStatusWithInvoices(sub, invoices, store, null)
      setBillingInfo(status)
    } catch (error) {
      console.error('Error computing billing info:', error)
      setBillingInfo({
        status: 'erro',
        isExempt: false,
        inTolerance: false,
        isBlocked: false,
        graceDays: 0,
        daysLeftInGrace: 0,
        pendingInvoice: null,
      })
    }
  }, [store, invoices, storeId])

  // Load store data - using async/await properly in IIFE
  useEffect(() => {
    if (!storeId) return

    ;(async () => {
      try {
        // Load store
        const storeModule = await import('../../services/stores')
        const { getStoreById } = storeModule
        const storeData = await getStoreById(storeId)
        setStore(storeData)

        // Load users for this store
        const usersModule = await import('../../services/users')
        const { listenUsers: listenUsersFn } = usersModule
        const unsubscribeUsers = listenUsersFn((data) => {
          const storeUsers = data?.filter(
            (u) => u.storeId === storeId || u.store === storeId
          )
          setUsers(storeUsers)
        })

        // Load invoices for this store
        const invoicesModule = await import('../../services/invoices')
        const { listenInvoices: listenInvoicesFn } = invoicesModule
        const unsubscribeInvoices = listenInvoicesFn(storeId, (data) => {
          setInvoices(data || [])
        })

        setLoading(false)

        // Cleanup
        return () => {
          unsubscribeUsers()
          unsubscribeInvoices()
        }
      } catch (error) {
        console.error('Error loading billing details:', error)
        setLoading(false)
      }
    })()
  }, [storeId])

  // Compute billing info when store and invoices are ready
  useEffect(() => {
    if (store && invoices.length > 0) {
      computeBillingInfo()
    }
  }, [store, invoices, computeBillingInfo])

  // Calculate summaries for display
  const paidInvoices = invoices.filter(
    (inv) => String(inv.status || inv.paymentStatus || '').toLowerCase() === 'paid'
  )
  const pendingInvoices = invoices.filter(
    (inv) =>
      String(inv.status || inv.paymentStatus || '').toLowerCase() !== 'paid'
        && !String(inv.status || inv.paymentStatus || '').toLowerCase().includes('cancel')
  )
  const overdueInvoices = invoices.filter((inv) => {
    const due = toDate(inv.dueDate)
    const now = new Date()
    if (!due) return false
    return now > due && !paidInvoices.some((p) => p.id === inv.id)
  })

  const totalRevenue = invoices.reduce(
    (sum, inv) => sum + (typeof inv.amount === 'number' ? inv.amount : 0),
    0
  )
  const paidRevenue = paidInvoices.reduce(
    (sum, inv) => sum + (typeof inv.amount === 'number' ? inv.amount : 0),
    0
  )
  const pendingRevenue = pendingInvoices.reduce(
    (sum, inv) => sum + (typeof inv.amount === 'number' ? inv.amount : 0),
    0
  )
  const overdueRevenue = overdueInvoices.reduce(
    (sum, inv) => sum + (typeof inv.amount === 'number' ? inv.amount : 0),
    0
  )

  // Status colors
  const STATUS_COLORS = {
    pendente: 'border-amber-200/50 dark:border-amber-700/40 bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400',
    pago: 'border-emerald-200/50 dark:border-emerald-700/40 bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400',
    'em_atraso': 'border-red-200/50 dark:border-red-700/40 bg-red-50 dark:bg-red-900/30 text-red-700 dark:text-red-400',
    'em_tolerancia': 'border-yellow-200/50 dark:border-yellow-700/40 bg-yellow-50 dark:bg-yellow-900/30 text-yellow-700 dark:text-yellow-400',
    cancelado: 'border-gray-200/50 dark:border-gray-700/40 bg-gray-100 dark:bg-gray-800/30 text-gray-600 dark:text-gray-400',
  }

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
        <div className="grid grid-cols-2 gap-4 mb-6">
          <div className="rounded-xl border p-3 bg-gray-50 dark:bg-gray-800">
            <div className="text-amber-600 font-medium">Faturamento Total</div>
            <div className="text-2xl font-bold">R$ {totalRevenue.toFixed(2)}</div>
            <div className="text-xs text-gray-500">R$</div>
          </div>
          <div className="rounded-xl border p-3 bg-gray-50 dark:bg-gray-800">
            <div className="text-emerald-600 font-medium">Pago</div>
            <div className="text-2xl font-bold text-emerald-700">R$ {paidRevenue.toFixed(2)}</div>
            <div className="text-xs text-gray-500">R$</div>
          </div>
          <div className="rounded-xl border p-3 bg-gray-50 dark:bg-gray-800">
            <div className="text-amber-600 font-medium">Pendente</div>
            <div className="text-2xl font-bold text-amber-700">R$ {pendingRevenue.toFixed(2)}</div>
            <div className="text-xs text-gray-500">R$</div>
          </div>
          <div className="rounded-xl border p-3 bg-gray-50 dark:bg-gray-800">
            <div className="text-red-600 font-medium">Em Atraso</div>
            <div className="text-2xl font-bold text-red-700">R$ {overdueRevenue.toFixed(2)}</div>
            <div className="text-xs text-gray-500">R$</div>
          </div>
        </div>

        {/* Billing Status Info */}
        {billingInfo && (
          <div className="mt-4 p-4 rounded-xl" style={{ borderColor: billingInfo.isBlocked ? 'red' : 'green' }}>
            <p className="font-medium">
              {billingInfo.status === 'bloqueado'
                ? '⚠️ Loja BLOQUEADA - Tolerância expirada'
                : billingInfo.status === 'em_tolerancia'
                  ? '⏳ Loja em tolerância'
                  : billingInfo.status === 'ativo'
                    ? '✅ Loja ativa'
                    : 'Status desconhecido'}
            </p>
            {billingInfo.pendingInvoice && (
              <p className="text-sm mt-1">
                Próxima fatura pendente: R$ {billingInfo.pendingInvoice.amount || 0}
                {billingInfo.daysLeftInGrace > 0 && (
                  ` (${billingInfo.daysLeftInGrace} dia(s) de tolerância)`
                )}
              </p>
            )}
            {billingInfo.isExempt && <p className="text-sm mt-1 text-green-600">Usuário isento de mensalidade.</p>}
          </div>
        )}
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
                      onClick={() => window.open(`/admin/billing/${storeId}/details/${inv.id}`, '_blank')}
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