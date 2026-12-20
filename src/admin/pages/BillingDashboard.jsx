import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  Clock,
  DollarSign,
  FileText,
  Loader2,
  Search,
  UserCheck,
  Users,
  X,
} from 'lucide-react'
import { listenAllStores } from '../../services/stores'
import { listenUsers } from '../../services/users'
import { listenAllInvoices, parseInvoiceDate, updateInvoiceStatus } from '../../services/invoices'
import SaveSpinner from '../../components/SaveSpinner'
import { listenAllSubscriptions } from '../../services/subscriptions'

// Painel de faturamento do /admin.
//
// Fatura é do DONO (invoices.ownerId), não da loja — a versão antiga
// buscava fatura por id da loja, não achava nenhuma e ficava presa no
// "carregando". Aqui é um listener por coleção, tudo agrupado por dono,
// e o carregando sempre desliga: quando faturas+usuários chegam, quando
// dá erro, ou no máximo em 8 segundos (mostrando o que chegou).

const formatMoney = (v) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
    Number.isFinite(Number(v)) ? Number(v) : 0
  )

const startOfDay = (d) => {
  const x = new Date(d)
  x.setHours(0, 0, 0, 0)
  return x
}

// Diferença em dias inteiros (b - a), sem tropeçar em horário de verão.
const diffDays = (a, b) =>
  Math.round((startOfDay(b).getTime() - startOfDay(a).getTime()) / 86400000)

const formatDate = (d) =>
  d ? d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—'

const amountOf = (inv) => {
  const n = Number(inv?.amount)
  return Number.isFinite(n) ? n : 0
}

const statusText = (inv) =>
  `${String(inv?.status || '').toLowerCase()} ${String(inv?.paymentStatus || '').toLowerCase()}`

// 'paid' em qualquer um dos dois campos = pago.
const isPaid = (inv) =>
  String(inv?.status || '').toLowerCase() === 'paid' ||
  String(inv?.paymentStatus || '').toLowerCase() === 'paid'

const isCanceled = (inv) => !isPaid(inv) && statusText(inv).includes('cancel')

// Status de UMA fatura para o modal "Faturas" do cliente.
const invoiceDisplayStatus = (inv) => {
  if (isPaid(inv)) return { key: 'paga', label: 'Paga', classes: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800' }
  if (isCanceled(inv)) return { key: 'cancelada', label: 'Cancelada', classes: 'bg-gray-100 text-gray-600 border-gray-200 dark:bg-gray-800 dark:text-gray-300 dark:border-gray-700' }
  const due = parseInvoiceDate(inv?.dueDate)
  if (due && startOfDay(due) < startOfDay(new Date()))
    return { key: 'vencida', label: 'Vencida', classes: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800' }
  return { key: 'pendente', label: 'Pendente', classes: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800' }
}

// Como a fatura foi paga: baixa manual do admin (dinheiro em mãos) ou
// Mercado Pago (webhook/sync grava mpPaymentId/mpStatus). paymentMethod
// antigo, quando preenchido na criação, aparece como está.
const paymentMethodLabel = (inv) => {
  const method = String(inv?.paymentMethod || '').toLowerCase()
  if (method === 'manual' || inv?.paidManually) return 'Manual (em mãos)'
  if (inv?.mpPaymentId || inv?.mpStatus) return 'Mercado Pago'
  if (inv?.paymentMethod) return inv.paymentMethod
  return ''
}

const normalizeText = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()

const STATUS = {
  atraso: {
    label: 'Em atraso',
    classes:
      'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800',
  },
  vencendo: {
    label: 'Vencendo em até 7 dias',
    classes:
      'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800',
  },
  em_dia: {
    label: 'Em dia',
    classes:
      'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800',
  },
  isento: {
    label: 'Isento de mensalidade',
    classes:
      'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/40 dark:text-teal-300 dark:border-teal-800',
  },
  inativo: {
    label: 'Inativo',
    classes:
      'bg-gray-100 text-gray-600 border-gray-200 dark:bg-gray-800 dark:text-gray-300 dark:border-gray-700',
  },
}

function SummaryCard({ label, value, sub, icon: Icon, iconClasses, valueClasses = '' }) {
  return (
    <div className="rounded-xl border border-gray-200 dark:border-gray-700 p-4 bg-white dark:bg-gray-800">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
            {label}
          </p>
          <p className={`mt-1 text-2xl font-extrabold break-words text-gray-900 dark:text-gray-100 ${valueClasses}`}>
            {value}
          </p>
          {sub && <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{sub}</p>}
        </div>
        <div className={`h-10 w-10 shrink-0 rounded-xl flex items-center justify-center ${iconClasses}`}>
          <Icon size={20} />
        </div>
      </div>
    </div>
  )
}

export default function BillingDashboard() {
  const [stores, setStores] = useState([])
  const [users, setUsers] = useState([])
  const [invoices, setInvoices] = useState([])
  const [subs, setSubs] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)
  const [search, setSearch] = useState('')
  const [filterStatus, setFilterStatus] = useState('all')
  // Modal "Faturas" do cliente (pedido MT 20/12): guarda só o id e lê o
  // cliente da lista viva, então marcar como paga atualiza o modal
  // sozinho quando o listener traz a fatura nova.
  const [invoicesClientId, setInvoicesClientId] = useState(null)
  const [confirmInvoice, setConfirmInvoice] = useState(null)
  const [markingPaidId, setMarkingPaidId] = useState(null)
  const [markError, setMarkError] = useState('')

  // Um listener por coleção, uma vez só (deps []). A versão antiga tinha
  // [stores, users] nas dependências: cada chegada de dados destruía e
  // recriava os listeners, em loop, e o carregando nunca desligava.
  useEffect(() => {
    const arrived = { invoices: false, users: false }
    const maybeReady = () => {
      if (arrived.invoices && arrived.users) setLoading(false)
    }
    const onError = (label) => (err) => {
      console.error(`BillingDashboard: erro ao carregar ${label}`, err)
      setLoadError(
        (prev) =>
          prev ||
          `Não consegui carregar ${label}. Os números abaixo podem estar incompletos — recarregue a página para tentar de novo.`
      )
      setLoading(false)
    }

    const unsubs = [
      listenAllStores((data) => setStores(data || []), onError('as lojas')),
      listenUsers(
        (data) => {
          setUsers(data || [])
          arrived.users = true
          maybeReady()
        },
        onError('os usuários')
      ),
      listenAllInvoices(
        (data) => {
          setInvoices(data || [])
          arrived.invoices = true
          maybeReady()
        },
        onError('as faturas')
      ),
      listenAllSubscriptions((data) => setSubs(data || []), onError('os planos')),
    ]

    // Nunca fica em "carregando" para sempre.
    const timeout = setTimeout(() => {
      setLoading(false)
      if (!arrived.invoices || !arrived.users) {
        setLoadError(
          (prev) =>
            prev ||
            'Demorou para carregar tudo. Mostrando o que chegou até agora — recarregue a página se faltar alguma coisa.'
        )
      }
    }, 8000)

    return () => {
      clearTimeout(timeout)
      unsubs.forEach((unsub) => {
        try {
          unsub && unsub()
        } catch {}
      })
    }
  }, [])

  const { clients, totals } = useMemo(() => {
    const today = startOfDay(new Date())
    const byOwner = new Map()
    const ensure = (id) => {
      if (!byOwner.has(id)) {
        byOwner.set(id, { id, user: null, stores: [], sub: null, invoices: [] })
      }
      return byOwner.get(id)
    }

    // Cliente aqui é SÓ dono de loja existente (com ou sem assinatura),
    // pedido do MT: funcionário/membro não conta, e assinatura/fatura
    // órfã de cadastro já excluído não conta nem aparece. Loja sem
    // ownerId fica fora do painel (não inventa cliente).
    ;(stores || []).forEach((store) => {
      if (!store?.ownerId) return
      ensure(store.ownerId).stores.push(store)
    })
    ;(users || []).forEach((u) => {
      if (u?.id && byOwner.has(u.id)) byOwner.get(u.id).user = u
    })
    ;(subs || []).forEach((s) => {
      const ownerId = s?.ownerId || s?.id
      if (ownerId && byOwner.has(ownerId)) byOwner.get(ownerId).sub = s
    })
    ;(invoices || []).forEach((inv) => {
      if (inv?.ownerId && byOwner.has(inv.ownerId)) byOwner.get(inv.ownerId).invoices.push(inv)
    })

    const list = [...byOwner.values()].map((entry) => {
      const { user, sub } = entry
      const storeNames = entry.stores.map((s) => s?.name).filter(Boolean)
      const isInactive = user?.active === false || !!sub?.canceledAt
      const isExempt = !!(
        user?.isentoMensalidade ||
        user?.isento ||
        sub?.isentoMensalidade ||
        sub?.isento ||
        entry.stores.some((s) => s?.isentoMensalidade || s?.isento)
      )

      const paid = entry.invoices.filter(isPaid)
      const open = entry.invoices
        .filter((inv) => !isPaid(inv) && !isCanceled(inv))
        .map((inv) => ({ inv, due: parseInvoiceDate(inv.dueDate) }))
        .sort((a, b) => (a.due?.getTime() ?? Infinity) - (b.due?.getTime() ?? Infinity))

      // Dia do vencimento NÃO é atraso: só vence quem passou de hoje.
      const overdue = open.filter((o) => o.due && startOfDay(o.due) < today)
      const upcoming = open.filter((o) => o.due && startOfDay(o.due) >= today)

      const overdueAmount = overdue.reduce((sum, o) => sum + amountOf(o.inv), 0)
      const oldestOverdue = overdue[0] || null

      // Próximo vencimento: a próxima fatura em aberto; se não houver,
      // a data do plano (vencimento ou fim do teste), se ainda for futura.
      let nextDue = upcoming[0]
        ? { date: upcoming[0].due, amount: amountOf(upcoming[0].inv) }
        : null
      if (!nextDue && sub) {
        const planDate =
          parseInvoiceDate(sub.nextDueDate) || parseInvoiceDate(sub.trialEnd)
        if (planDate && startOfDay(planDate) >= today) {
          nextDue = { date: planDate, amount: Number(sub.price) || 0 }
        }
      }

      const daysToNext = nextDue ? diffDays(today, nextDue.date) : null
      // Isento de mensalidade (pedido do MT): status próprio com
      // prioridade sobre atraso/vencendo/em dia e também sobre
      // inativo — isento não deve nada, então não mostra atraso
      // nem valor nenhum na linha.
      const status = isExempt
        ? 'isento'
        : isInactive
          ? 'inativo'
          : overdue.length > 0
            ? 'atraso'
            : daysToNext !== null && daysToNext <= 7
              ? 'vencendo'
              : 'em_dia'

      return {
        id: entry.id,
        name: user?.name || storeNames[0] || user?.email || 'Cliente sem nome',
        email: user?.email || '',
        storeNames,
        planName: sub?.planName || '',
        planPrice: Number(sub?.price) || 0,
        isInactive,
        isExempt,
        status,
        paidAmount: paid.reduce((sum, inv) => sum + amountOf(inv), 0),
        paidCount: paid.length,
        overdueAmount: isExempt ? 0 : overdueAmount,
        overdueCount: isExempt ? 0 : overdue.length,
        oldestOverdueDue: isExempt ? null : oldestOverdue?.due || null,
        daysOverdue: !isExempt && oldestOverdue ? diffDays(oldestOverdue.due, today) : 0,
        invoices: [...entry.invoices].sort(
          (a, b) =>
            (parseInvoiceDate(a.dueDate)?.getTime() ?? Infinity) -
            (parseInvoiceDate(b.dueDate)?.getTime() ?? Infinity)
        ),
        nextDue: isExempt ? null : nextDue,
        daysToNext: isExempt ? null : daysToNext,
      }
    })

    // Atraso primeiro (quem deve há mais tempo na frente), depois quem
    // vence logo, em dia, e inativo sem dívida por último.
    const rank = (c) =>
      c.status === 'atraso' ? 0 : c.status === 'vencendo' ? 1 : c.status === 'em_dia' ? 2 : c.status === 'isento' ? 3 : 4
    list.sort((a, b) => {
      if (rank(a) !== rank(b)) return rank(a) - rank(b)
      if (rank(a) === 0) {
        const byAge =
          (a.oldestOverdueDue?.getTime() ?? Infinity) - (b.oldestOverdueDue?.getTime() ?? Infinity)
        if (byAge !== 0) return byAge
        return b.overdueAmount - a.overdueAmount
      }
      if (rank(a) === 1) return (a.daysToNext ?? Infinity) - (b.daysToNext ?? Infinity)
      return a.name.localeCompare(b.name, 'pt-BR')
    })

    // Totais só das faturas dos donos de loja acima (órfã fica fora).
    const inactiveIds = new Set(list.filter((c) => c.isInactive).map((c) => c.id))
    const exemptIds = new Set(list.filter((c) => c.isExempt).map((c) => c.id))
    const t = {
      paidAmount: 0,
      paidCount: 0,
      receivableAmount: 0,
      receivableCount: 0,
      overdueAmount: 0,
      overdueCount: 0,
      overdueActiveAmount: 0,
      overdueActiveClients: new Set(),
      overdueInactiveAmount: 0,
      canceledCount: 0,
      noDueDateCount: 0,
      totalInvoices: 0,
    }
    ;(invoices || []).forEach((inv) => {
      if (!inv?.ownerId || !byOwner.has(inv.ownerId)) return
      if (isPaid(inv)) {
        // Pago de isento é dinheiro que entrou de verdade: fica no
        // "Já faturou". Só o em aberto de isento sai dos totais.
        t.totalInvoices += 1
        t.paidAmount += amountOf(inv)
        t.paidCount += 1
        return
      }
      // Isento não deve: fatura em aberto dele não entra em vencido,
      // a receber nem na contagem de faturas do resumo.
      if (exemptIds.has(inv.ownerId)) return
      t.totalInvoices += 1
      if (isCanceled(inv)) {
        t.canceledCount += 1
        return
      }
      const due = parseInvoiceDate(inv.dueDate)
      if (!due) {
        t.noDueDateCount += 1
        return
      }
      if (startOfDay(due) < today) {
        t.overdueAmount += amountOf(inv)
        t.overdueCount += 1
        if (inv.ownerId && inactiveIds.has(inv.ownerId)) {
          t.overdueInactiveAmount += amountOf(inv)
        } else {
          t.overdueActiveAmount += amountOf(inv)
          if (inv.ownerId) t.overdueActiveClients.add(inv.ownerId)
        }
      } else {
        t.receivableAmount += amountOf(inv)
        t.receivableCount += 1
      }
    })

    return {
      clients: list,
      totals: {
        ...t,
        overdueActiveClients: t.overdueActiveClients.size,
        activeClients: list.filter((c) => !c.isInactive).length,
        inactiveClients: list.filter((c) => c.isInactive).length,
        exemptClients: list.filter((c) => c.isExempt).length,
        clientsInArrears: list.filter((c) => c.overdueCount > 0).length,
        clientsDueSoon: list.filter((c) => c.status === 'vencendo').length,
        clientsUpToDate: list.filter((c) => c.status === 'em_dia').length,
      },
    }
  }, [stores, users, invoices, subs])

  const visibleClients = useMemo(() => {
    const q = normalizeText(search)
    return clients.filter((c) => {
      if (filterStatus !== 'all' && c.status !== filterStatus) return false
      if (!q) return true
      const haystack = normalizeText(
        [c.name, c.email, c.planName, ...c.storeNames].join(' ')
      )
      return haystack.includes(q)
    })
  }, [clients, search, filterStatus])

  const invoicesClient = clients.find((c) => c.id === invoicesClientId) || null

  // Baixa manual (cliente pagou em mãos): grava o MESMO status que o
  // resto do sistema espera — status/paymentStatus 'paid' + paidAt,
  // igual ao webhook do Mercado Pago — mais paymentMethod 'manual' e
  // paidManually para saber que foi baixa do admin. paymentDate em ISO
  // acompanha porque telas antigas leem esse campo.
  const handleMarkPaid = async () => {
    if (!confirmInvoice || markingPaidId) return
    setMarkingPaidId(confirmInvoice.id)
    setMarkError('')
    try {
      const now = new Date()
      await updateInvoiceStatus(confirmInvoice.id, {
        status: 'paid',
        paymentStatus: 'paid',
        paidAt: now,
        paymentDate: now.toISOString(),
        paymentMethod: 'manual',
        paidManually: true,
      })
      setConfirmInvoice(null)
    } catch (err) {
      console.error('BillingDashboard: erro ao marcar fatura como paga', err)
      setMarkError('Não consegui marcar como paga. Confira a conexão e tente de novo.')
    } finally {
      setMarkingPaidId(null)
    }
  }

  if (loading) {
    return (
      <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 py-16 text-center">
        <Loader2 className="mx-auto mb-3 h-8 w-8 animate-spin text-blue-600 dark:text-blue-400" />
        <p className="text-sm font-medium text-gray-600 dark:text-gray-300">
          Carregando dados de faturamento...
        </p>
      </div>
    )
  }

  const openAmount = totals.receivableAmount + totals.overdueAmount

  return (
    <div className="space-y-4">
      {/* Cabeçalho */}
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-gray-900 dark:text-gray-100">
          Faturamento
        </h1>
        <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
          Quanto já entrou, quanto falta receber e quem está em atraso. Conta só dono de loja.
        </p>
      </div>

      {loadError && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
          <AlertTriangle size={18} className="mt-0.5 shrink-0" />
          <span>{loadError}</span>
        </div>
      )}

      {/* Cards principais */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <SummaryCard
          label="Já faturou"
          value={formatMoney(totals.paidAmount)}
          sub={`${totals.paidCount} ${totals.paidCount === 1 ? 'fatura paga' : 'faturas pagas'}`}
          icon={DollarSign}
          iconClasses="bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400"
          valueClasses="text-emerald-600 dark:text-emerald-400"
        />
        <SummaryCard
          label="A receber em dia"
          value={formatMoney(totals.receivableAmount)}
          sub={`${totals.receivableCount} ${totals.receivableCount === 1 ? 'fatura' : 'faturas'} ainda no prazo (inclui as de hoje)`}
          icon={Clock}
          iconClasses="bg-blue-50 text-blue-600 dark:bg-blue-950/40 dark:text-blue-400"
        />
        <SummaryCard
          label="Vencido / em atraso"
          value={formatMoney(totals.overdueAmount)}
          sub={
            totals.overdueAmount > 0
              ? `${formatMoney(totals.overdueActiveAmount)} é de ${totals.overdueActiveClients} ${
                  totals.overdueActiveClients === 1 ? 'cliente ativo' : 'clientes ativos'
                } em atraso${
                  totals.overdueInactiveAmount > 0
                    ? ` · ${formatMoney(totals.overdueInactiveAmount)} de clientes inativos`
                    : ''
                }`
              : 'Nenhuma fatura vencida. 🎉'
          }
          icon={AlertTriangle}
          iconClasses="bg-red-50 text-red-600 dark:bg-red-950/40 dark:text-red-400"
          valueClasses={totals.overdueAmount > 0 ? 'text-red-600 dark:text-red-400' : ''}
        />
        <SummaryCard
          label="Clientes ativos"
          value={totals.activeClients}
          sub={`${clients.length} ${clients.length === 1 ? 'cliente' : 'clientes'} no total${
            totals.exemptClients > 0 ? ` · ${totals.exemptClients} isento(s) de mensalidade` : ''
          }`}
          icon={UserCheck}
          iconClasses="bg-indigo-50 text-indigo-600 dark:bg-indigo-950/40 dark:text-indigo-400"
        />
        <SummaryCard
          label="Clientes inativos"
          value={totals.inactiveClients}
          sub="Conta desativada ou plano cancelado"
          icon={Users}
          iconClasses="bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-300"
        />
      </div>

      {/* Resumo completo */}
      <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4">
        <h2 className="text-sm font-bold text-gray-900 dark:text-gray-100">Resumo completo</h2>
        <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 md:grid-cols-4">
          {[
            ['Total em aberto', formatMoney(openAmount)],
            ['Já entrou (pago)', formatMoney(totals.paidAmount)],
            ['A receber no prazo', formatMoney(totals.receivableAmount)],
            ['Vencido', formatMoney(totals.overdueAmount)],
            [
              'Faturas',
              `${totals.totalInvoices} no total · ${totals.paidCount} pagas · ${
                totals.receivableCount + totals.overdueCount
              } em aberto${totals.canceledCount ? ` · ${totals.canceledCount} canceladas` : ''}`,
            ],
            ['Clientes em atraso', String(totals.clientsInArrears)],
            ['Vencendo em até 7 dias', String(totals.clientsDueSoon)],
            ['Em dia / inativos', `${totals.clientsUpToDate} / ${totals.inactiveClients}`],
          ].map(([label, value]) => (
            <div key={label}>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                {label}
              </p>
              <p className="mt-0.5 text-sm font-semibold text-gray-900 dark:text-gray-100">{value}</p>
            </div>
          ))}
        </div>
        {totals.noDueDateCount > 0 && (
          <p className="mt-3 text-xs text-amber-600 dark:text-amber-400">
            Atenção: {totals.noDueDateCount}{' '}
            {totals.noDueDateCount === 1 ? 'fatura em aberto está' : 'faturas em aberto estão'} sem
            data de vencimento válida e não entrou nos valores acima.
          </p>
        )}
      </div>

      {/* Sem nenhuma fatura */}
      {totals.totalInvoices === 0 && (
        <div className="rounded-xl border border-dashed border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 p-8 text-center">
          <FileText className="mx-auto mb-3 text-gray-400" size={36} />
          <p className="font-semibold text-gray-900 dark:text-gray-100">
            Nenhuma fatura encontrada ainda
          </p>
          <p className="mx-auto mt-1 max-w-md text-sm text-gray-500 dark:text-gray-400">
            Os valores acima estão zerados porque ainda não há fatura gerada para nenhum cliente.
            Assim que a primeira fatura existir, ela aparece aqui automaticamente.
          </p>
        </div>
      )}

      {/* Busca e filtro */}
      <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-bold text-gray-900 dark:text-gray-100">
              Clientes ({visibleClients.length}
              {visibleClients.length !== clients.length ? ` de ${clients.length}` : ''})
            </h2>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Quem está em atraso aparece primeiro.
            </p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative">
              <Search
                size={16}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
              />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar cliente, loja ou e-mail..."
                className="w-full rounded-xl border border-gray-200 bg-gray-50 py-2.5 pl-9 pr-3 text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:border-gray-700 dark:bg-gray-700/60 dark:text-gray-100 sm:w-64"
              />
            </div>
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="rounded-xl border border-gray-200 bg-gray-50 px-3 py-2.5 text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:border-gray-700 dark:bg-gray-700/60 dark:text-gray-200"
            >
              <option value="all">Todos os status</option>
              <option value="atraso">Em atraso</option>
              <option value="vencendo">Vencendo em até 7 dias</option>
              <option value="em_dia">Em dia</option>
              <option value="isento">Isentos de mensalidade</option>
              <option value="inativo">Inativo</option>
            </select>
          </div>
        </div>

        {/* Lista por cliente */}
        {clients.length === 0 ? (
          <div className="py-12 text-center">
            <Users className="mx-auto mb-3 text-gray-400" size={36} />
            <p className="font-semibold text-gray-900 dark:text-gray-100">Nenhum cliente ainda</p>
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
              Quando houver loja cadastrada, o dono dela aparece aqui com o resumo.
            </p>
          </div>
        ) : visibleClients.length === 0 ? (
          <div className="py-12 text-center">
            <Search className="mx-auto mb-3 text-gray-400" size={32} />
            <p className="font-semibold text-gray-900 dark:text-gray-100">
              Nenhum cliente encontrado
            </p>
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
              Ninguém bate com essa busca/filtro.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearch('')
                setFilterStatus('all')
              }}
              className="mt-3 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
            >
              Limpar busca e filtro
            </button>
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead>
                <tr className="border-b border-gray-200 dark:border-gray-700">
                  {['Cliente', 'Status', 'Próximo vencimento', 'Em atraso', 'Já pagou', 'Ações'].map(
                    (h) => (
                      <th
                        key={h}
                        className="px-3 py-2.5 text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400"
                      >
                        {h}
                      </th>
                    )
                  )}
                </tr>
              </thead>
              <tbody>
                {visibleClients.map((c) => (
                  <tr
                    key={c.id}
                    className="border-b border-gray-100 align-top last:border-0 hover:bg-gray-50 dark:border-gray-700/60 dark:hover:bg-gray-700/40"
                  >
                    <td className="px-3 py-3">
                      <p className="font-semibold text-gray-900 dark:text-gray-100">{c.name}</p>
                      <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                        {[
                          c.storeNames.join(', '),
                          c.planName
                            ? `${c.planName}${
                                !c.isExempt && c.planPrice > 0
                                  ? ` · ${formatMoney(c.planPrice)}`
                                  : ''
                              }`
                            : '',
                          c.email,
                        ]
                          .filter(Boolean)
                          .join(' · ') || 'Sem loja/plano cadastrado'}
                      </p>
                    </td>
                    <td className="px-3 py-3">
                      <span
                        className={`inline-flex whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-semibold ${STATUS[c.status].classes}`}
                      >
                        {STATUS[c.status].label}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-gray-700 dark:text-gray-200">
                      {c.nextDue ? (
                        <>
                          <p className="font-medium">{formatDate(c.nextDue.date)}</p>
                          <p className="text-xs text-gray-500 dark:text-gray-400">
                            {formatMoney(c.nextDue.amount)}
                            {c.daysToNext === 0
                              ? ' · vence hoje'
                              : c.daysToNext === 1
                                ? ' · vence amanhã'
                                : ` · em ${c.daysToNext} dias`}
                          </p>
                        </>
                      ) : (
                        <span className="text-gray-400 dark:text-gray-500">—</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3">
                      {c.isExempt ? (
                        <span className="text-gray-500 dark:text-gray-400">
                          Isento de mensalidade
                        </span>
                      ) : c.overdueCount > 0 ? (
                        <>
                          <p className="font-bold text-red-600 dark:text-red-400">
                            {formatMoney(c.overdueAmount)}
                          </p>
                          <p className="text-xs text-gray-500 dark:text-gray-400">
                            {c.overdueCount}{' '}
                            {c.overdueCount === 1 ? 'fatura vencida' : 'faturas vencidas'} · desde{' '}
                            {formatDate(c.oldestOverdueDue)} ({c.daysOverdue}{' '}
                            {c.daysOverdue === 1 ? 'dia' : 'dias'} de atraso)
                          </p>
                        </>
                      ) : (
                        <span className="text-gray-400 dark:text-gray-500">Nada vencido</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-gray-700 dark:text-gray-200">
                      {c.isExempt ? (
                        <span className="text-gray-400 dark:text-gray-500">—</span>
                      ) : (
                        <>
                          <p className="font-medium">{formatMoney(c.paidAmount)}</p>
                          <p className="text-xs text-gray-500 dark:text-gray-400">
                            {c.paidCount} {c.paidCount === 1 ? 'fatura paga' : 'faturas pagas'}
                          </p>
                        </>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3">
                      <button
                        type="button"
                        onClick={() => {
                          setMarkError('')
                          setConfirmInvoice(null)
                          setInvoicesClientId(c.id)
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-300 dark:hover:bg-blue-950"
                      >
                        <FileText size={14} />
                        Faturas
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal: todas as faturas do cliente + baixa manual (em mãos) */}
      {invoicesClient && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="flex max-h-[92vh] w-full max-w-2xl flex-col rounded-2xl bg-white shadow-xl dark:bg-gray-800">
            <div className="flex items-start justify-between gap-3 border-b border-gray-200 p-4 dark:border-gray-700">
              <div className="min-w-0">
                <h3 className="truncate text-lg font-bold text-gray-900 dark:text-gray-100">
                  Faturas de {invoicesClient.name}
                </h3>
                <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                  {invoicesClient.invoices.length}{' '}
                  {invoicesClient.invoices.length === 1 ? 'fatura' : 'faturas'} · pagas,
                  pendentes, vencidas e futuras, por vencimento
                </p>
                {invoicesClient.isExempt && (
                  <span className={`mt-2 inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold ${STATUS.isento.classes}`}>
                    Isento de mensalidade
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setInvoicesClientId(null)}
                className="shrink-0 rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 hover:text-gray-700 dark:text-gray-400 dark:hover:bg-gray-700"
                aria-label="Fechar"
              >
                <X size={20} />
              </button>
            </div>

            <div className="overflow-y-auto p-4">
              {markError && (
                <div className="mb-3 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300">
                  <AlertTriangle size={16} className="mt-0.5 shrink-0" />
                  <span>{markError}</span>
                </div>
              )}
              {invoicesClient.invoices.length === 0 ? (
                <div className="py-10 text-center">
                  <FileText className="mx-auto mb-3 text-gray-400" size={32} />
                  <p className="font-semibold text-gray-900 dark:text-gray-100">
                    Nenhuma fatura deste cliente ainda
                  </p>
                  <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                    Quando a primeira fatura for gerada, ela aparece aqui.
                  </p>
                </div>
              ) : (
                <ul className="divide-y divide-gray-100 dark:divide-gray-700/60">
                  {invoicesClient.invoices.map((inv) => {
                    const st = invoiceDisplayStatus(inv)
                    const due = parseInvoiceDate(inv.dueDate)
                    const paidDate = parseInvoiceDate(inv.paidAt || inv.paymentDate)
                    const method = paymentMethodLabel(inv)
                    const canMarkPaid = st.key === 'pendente' || st.key === 'vencida'
                    return (
                      <li key={inv.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
                        <div className="min-w-[130px]">
                          <p className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                            Vencimento
                          </p>
                          <p className="font-semibold text-gray-900 dark:text-gray-100">
                            {formatDate(due)}
                          </p>
                        </div>
                        <div className="min-w-[110px]">
                          <p className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                            Valor
                          </p>
                          <p className="font-semibold text-gray-900 dark:text-gray-100">
                            {formatMoney(amountOf(inv))}
                          </p>
                        </div>
                        <span className={`inline-flex whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-semibold ${st.classes}`}>
                          {st.label}
                        </span>
                        {st.key === 'paga' && (
                          <p className="text-xs text-gray-500 dark:text-gray-400">
                            {paidDate ? `Paga em ${formatDate(paidDate)}` : 'Paga'}
                            {method ? ` · ${method}` : ''}
                          </p>
                        )}
                        {canMarkPaid && (
                          <button
                            type="button"
                            disabled={!!markingPaidId}
                            onClick={() => {
                              setMarkError('')
                              setConfirmInvoice(inv)
                            }}
                            className="ml-auto rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                          >
                            Marcar como paga
                          </button>
                        )}
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>

            <div className="border-t border-gray-200 p-4 dark:border-gray-700">
              <button
                type="button"
                onClick={() => setInvoicesClientId(null)}
                className="w-full rounded-xl border border-gray-200 px-4 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-200 dark:hover:bg-gray-700/60 sm:w-auto"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmação da baixa manual */}
      {invoicesClient && confirmInvoice && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl dark:bg-gray-800">
            <h3 className="text-lg font-bold text-gray-900 dark:text-gray-100">
              Marcar fatura como paga?
            </h3>
            <p className="mt-2 text-sm text-gray-600 dark:text-gray-300">
              Cliente <strong>{invoicesClient.name}</strong>, vencimento{' '}
              <strong>{formatDate(parseInvoiceDate(confirmInvoice.dueDate))}</strong>, valor{' '}
              <strong>{formatMoney(amountOf(confirmInvoice))}</strong>. Use quando o cliente
              pagou em mãos (dinheiro), fora do Mercado Pago.
            </p>
            {markError && (
              <div className="mt-3 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300">
                <AlertTriangle size={16} className="mt-0.5 shrink-0" />
                <span>{markError}</span>
              </div>
            )}
            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={!!markingPaidId}
                onClick={() => setConfirmInvoice(null)}
                className="rounded-xl border border-gray-200 px-4 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-60 dark:border-gray-700 dark:text-gray-200 dark:hover:bg-gray-700/60"
              >
                Voltar
              </button>
              <button
                type="button"
                disabled={!!markingPaidId}
                onClick={handleMarkPaid}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                {markingPaidId ? (
                  <>
                    <SaveSpinner />
                    Salvando...
                  </>
                ) : (
                  'Sim, marcar como paga'
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
