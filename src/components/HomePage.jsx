import React, { useEffect, useMemo, useState } from 'react'
import { listenOrders } from '../services/orders'
import { listenClients } from '../services/clients'
import { listenStore, updateStore } from '../services/stores'
import { listenCurrentCash } from '../services/cash'
import { listenSubUsers, getOwner } from '../services/users'
import CommissionsModal from './CommissionsModal'
import pixIcon from '../assets/pix.svg'
import { 
  Receipt, 
  Eye, 
  EyeOff, 
  ShoppingCart, 
  Wrench, 
  Info, 
  Calendar, 
  ChevronRight, 
  ChevronDown,
  ChevronUp,
  TrendingUp, 
  BarChart2,
  Users,
  Briefcase,
  User,
  Cake,
  Settings,
  MessageCircle
} from 'lucide-react'

// Mensagem padrão de parabéns (usada quando o usuário ainda não personalizou)
const DEFAULT_BIRTHDAY_MESSAGE = 'Olá {nome}, feliz aniversário! A equipe da {loja} deseja a você muitas felicidades, saúde e sucesso!'

export default function HomePage({ storeId, onNavigate, onOpenSalesDay, user }){
  const isOwner = !user?.memberId
  const perms = user?.permissions || {}


  const [orders, setOrders] = useState([])
  const [clients, setClients] = useState([])
  const [hideValues, setHideValues] = useState(false)
  const [goals, setGoals] = useState([])
  const [showCommissions, setShowCommissions] = useState(false)
  const [store, setStore] = useState(null)
  const [showAllTeamGoals, setShowAllTeamGoals] = useState(false)
  const [currentCash, setCurrentCash] = useState(null)
  const [teamMembers, setTeamMembers] = useState([])
  const [birthdayMsgOpen, setBirthdayMsgOpen] = useState(false)
  const [birthdayMsgDraft, setBirthdayMsgDraft] = useState('')
  const [savingBirthdayMsg, setSavingBirthdayMsg] = useState(false)

  // Mensagem personalizada salva na loja (fallback para o texto padrão)
  const birthdayTemplate = (store?.birthdayMessage && String(store.birthdayMessage).trim()) || DEFAULT_BIRTHDAY_MESSAGE
  const canEditBirthdayMsg = isOwner || !!perms.clients?.edit || !!perms.storeSettings?.edit

  // Monta a mensagem final substituindo os marcadores {nome} e {loja}
  const buildBirthdayMessage = (clientName) => {
    return String(birthdayTemplate)
      .replace(/\{nome\}/gi, clientName || '')
      .replace(/\{loja\}/gi, store?.name || '')
  }

  // Gera o link do WhatsApp com a mensagem já preenchida
  const buildBirthdayWhatsUrl = (whatsapp, clientName) => {
    const digits = String(whatsapp || '').replace(/\D/g, '')
    if (!digits) return null
    const withCountry = digits.startsWith('55') ? digits : `55${digits}`
    return `https://wa.me/${withCountry}?text=${encodeURIComponent(buildBirthdayMessage(clientName))}`
  }

  const openBirthdayMsgEditor = () => {
    setBirthdayMsgDraft(birthdayTemplate)
    setBirthdayMsgOpen(true)
  }

  const handleSaveBirthdayMsg = async () => {
    if (!storeId) return
    setSavingBirthdayMsg(true)
    try {
      await updateStore(storeId, { birthdayMessage: String(birthdayMsgDraft).trim() })
      setBirthdayMsgOpen(false)
    } catch (err) {
      console.error(err)
      alert('Erro ao salvar a mensagem de parabéns.')
    } finally {
      setSavingBirthdayMsg(false)
    }
  }

  const today = new Date()

  const birthDayBoys = useMemo(() => {
    const currentMonth = today.getMonth() // 0-11
    return clients.filter(c => {
      if (!c.birthDate) return false
      // Aceita 2 formatos: (a) YYYY-MM-DD (padrão ISO / campo Firestore) OU (b) DD/MM/YYYY (digitado manualmente)
      let monthNum = null
      const s = String(c.birthDate || '').trim()
      if (s.includes('-')) {
        const [year, month, day] = s.split('-').map(Number)
        monthNum = month - 1
      } else if (s.includes('/')) {
        const [day, month, year] = s.split('/').map(Number)
        monthNum = month - 1
      }
      return monthNum === currentMonth
    }).sort((a, b) => {
      // Extrai dia do birthDate para ordenação
      const getDay = (x) => {
        const s = String(x.birthDate || '').trim()
        if (s.includes('-')) return Number(s.split('-')[2])
        if (s.includes('/')) return Number(s.split('/')[0])
        return 31
      }
      return getDay(a) - getDay(b)
    })
  }, [clients, today])

  useEffect(() => {
    // Pequeno atraso para garantir que o token de ID do Firebase esteja
    // completamente propagado após o login/restauração de sessão. Sem isso,
    // os listeners do Firestore são criados sem auth válida e retornam dados zerados.
    const timer = setTimeout(() => {
      const unsub = listenOrders(items => setOrders(items), storeId, 20000)
      const unsubClients = listenClients(items => setClients(items), storeId)
      let unsubStore = null
      let unsubCash = null
      let unsubTeam = null

      if (storeId) {
          unsubStore = listenStore(storeId, (data) => setStore(data))
          unsubCash = listenCurrentCash(storeId, (data) => setCurrentCash(data))
      }

      // Carregar membros da equipe (sub-usuários) e o dono para verificar aniversariantes
      if (user?.ownerId || user?.id) {
        const ownerId = user.ownerId || user.id

        // 1. Escutar sub-usuários
        unsubTeam = listenSubUsers(ownerId, (members) => {
          // 2. Buscar dados do dono para incluir na lista de aniversariantes
          getOwner(ownerId).then(ownerData => {
            const all = []
            if (ownerData) all.push({ ...ownerData, isOwner: true })
            all.push(...members)
            setTeamMembers(all)
          })
        })
      }
      // lazy import para evitar dependência circular
      let unsubGoals = null
      import('../services/goals').then(({ listenGoals }) => {
        unsubGoals = listenGoals(items => setGoals(items), storeId)
      }).catch(() => {})
      return () => {
        unsub && unsub();
        unsubClients && unsubClients();
        unsubGoals && unsubGoals();
        unsubStore && unsubStore();
        unsubCash && unsubCash();
        unsubTeam && unsubTeam();
      }
    }, 800)

    return () => clearTimeout(timer)
  }, [storeId, user?.id, user?.ownerId])

  const toDate = (ts) => {
    if (!ts) return null
    if (ts?.toDate && typeof ts.toDate === 'function') return ts.toDate()
    if (typeof ts === 'string') {
      if (ts.includes('/')) {
        const [d, m, y] = ts.split('/')
        return new Date(Number(y), Number(m) - 1, Number(d))
      }
      const parsed = new Date(ts)
      return isNaN(parsed.getTime()) ? null : parsed
    }
    if (typeof ts === 'number') return new Date(ts)
    if (ts instanceof Date) return isNaN(ts.getTime()) ? null : ts
    return null
  }
  const isSameDay = (a, b) => (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  )

  const getOrderStatusFlags = (o) => {
    const s = (o?.status || '').toLowerCase()
    const isSale = s === 'venda' || s === 'cliente final' || s === 'cliente lojista'
      || s.includes('pedido') || s.includes('condicional') || s.includes('orçamento')
    const isOS = isOsFinalizadaFaturada(o?.status)
    const isBilled = (isSale || isOS) && !s.includes('cancelad')
    return { s, isSale, isOS, isBilled }
  }

  const getBillingDate = (o) => {
    if (!o) return null
    const pays = Array.isArray(o.payments) && o.payments.filter(p => Number(p?.amount||0) > 0)
    if (pays && pays.length) {
      const lastPay = pays[pays.length - 1]
      const dt = toDate(lastPay.date)
      if (dt) return dt
    }
    const u = toDate(o.updatedAt)
    if (u) return u
    const c = toDate(o.createdAt)
    if (c) return c
    return toDate(o.date)
  }

  const isBilledInSameMonth = (o, refDate) => {
    if (!refDate) return false
    const { isBilled } = getOrderStatusFlags(o)
    if (!isBilled) return false
    const d = getBillingDate(o)
    if (!d) return false
    return d.getFullYear() === refDate.getFullYear() && d.getMonth() === refDate.getMonth()
  }

  const orderPaymentsOnDay = (o, day) => {
    const pays = Array.isArray(o?.payments) ? o.payments : []
    if (!pays.length) return 0
    return pays.reduce((acc, p) => {
      const amount = Number(p?.amount || 0)
      const date = toDate(p?.date) || toDate(o?.updatedAt) || toDate(o?.createdAt)
      if (!date) return acc
      if (!isSameDay(date, day)) return acc
      if (p?.subtractFromCash === false) return acc
      if (p?.methodCode === 'valor_negativo' || p?.methodCode === 'vale') return acc - Math.abs(amount)
      return acc + amount
    }, 0)
  }

  const orderHasPaymentOnDay = (o, day) => orderPaymentsOnDay(o, day) !== 0

  const vendasHoje = useMemo(() => orders.filter(o => {
    const s = (o.status || '').toLowerCase()
    const isVenda = s === 'venda' || s === 'cliente final' || s === 'cliente lojista'
    if (!isVenda) return false
    return orderHasPaymentOnDay(o, today)
  }), [orders, today])
  function isOsFinalizadaFaturada(status){
    const s = (status || '').toLowerCase()
    // Aceita status que indicam finalização ou faturamento
    if (s.includes('faturada') || s.includes('faturado')) return true
    if (s.includes('finalizada') || s.includes('finalizado')) return true
    
    // Fallback para lógica antiga (caso haja status muito específicos que não caíram acima)
    const exacts = [
      'os finalizada e faturada cliente final',
      'os finalizada e faturada cliente logista',
      'os faturada cliente final',
      'os faturada cliente lojista'
    ]
    if (exacts.includes(s)) return true
    return false
  }
  const osFinalizadasHoje = useMemo(() => orders.filter(o => {
    if (!isOsFinalizadaFaturada(o.status)) return false
    return orderHasPaymentOnDay(o, today)
  }), [orders, today])

  const totalVendasHoje = useMemo(() => vendasHoje.reduce((acc, o) => acc + orderPaymentsOnDay(o, today), 0), [vendasHoje, today])
  const ticketMedioVendasHoje = useMemo(() => vendasHoje.length ? totalVendasHoje / vendasHoje.length : 0, [vendasHoje, totalVendasHoje])

  const totalOsHoje = useMemo(() => osFinalizadasHoje.reduce((acc, o) => acc + orderPaymentsOnDay(o, today), 0), [osFinalizadasHoje, today])
  const ticketMedioOsHoje = useMemo(() => osFinalizadasHoje.length ? totalOsHoje / osFinalizadasHoje.length : 0, [osFinalizadasHoje, totalOsHoje])

  const formatCurrency = (n) => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
  const currencyOrHidden = (n) => hideValues ? '—' : formatCurrency(n)
  const formatLongDate = (d) => d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' })

  const lastDays = useMemo(() => {
    // Últimos 5 dias (inclui ontem até 5 dias atrás)
    const days = []
    for (let i = 1; i <= 5; i++) {
      const d = new Date(today)
      d.setDate(today.getDate() - i)
      const vendasNoDia = orders.filter(o => {
        const s = (o.status || '').toLowerCase()
        const isVenda = s === 'venda' || s === 'cliente final' || s === 'cliente lojista'
        const isOs = isOsFinalizadaFaturada(o.status)
        if (!(isVenda || isOs)) return false
        return orderHasPaymentOnDay(o, d)
      })
      const totalNoDia = vendasNoDia.reduce((acc, o) => acc + orderPaymentsOnDay(o, d), 0)
      days.push({ date: d, total: totalNoDia })
    }
    return days
  }, [orders, today])

  function handleOpenDay(day){
    if (typeof onOpenSalesDay === 'function') {
      onOpenSalesDay(day)
    } else if (typeof onNavigate === 'function') {
      onNavigate('vendas')
    }
  }

  // Metas do mês (separadas por tipo)
  const currentMonthStr = `${String(today.getMonth()+1).padStart(2,'0')}/${today.getFullYear()}`
  
  const monthOrders = useMemo(() => orders.filter(o => isBilledInSameMonth(o, today)), [orders, today])

  const monthSalesValue = useMemo(() => monthOrders
    .filter(o => {
      const s = (o.status||'').toLowerCase()
      return s==='venda'||s==='cliente final'||s==='cliente lojista'
    })
    .reduce((acc, o) => acc + Number(o.valor || o.total || 0), 0), [monthOrders])

  const monthOsValue = useMemo(() => monthOrders
    .filter(o => isOsFinalizadaFaturada(o.status))
    .reduce((acc, o) => acc + Number(o.total || o.valor || 0), 0), [monthOrders])

  // Meta Vendas
  const monthGoalSales = useMemo(() => goals.find(g => g.monthYear === currentMonthStr && !g.sellerId && g.includeSale && !g.includeServiceOrder), [goals, currentMonthStr])
  const monthGoalSalesTarget = monthGoalSales ? Number(monthGoalSales.target || 0) : 0
  const monthGoalSalesPct = monthGoalSalesTarget ? Math.min(100, Math.round((monthSalesValue / monthGoalSalesTarget) * 100)) : 0

  // Meta OS
  const monthGoalOS = useMemo(() => goals.find(g => g.monthYear === currentMonthStr && !g.sellerId && g.includeServiceOrder && !g.includeSale), [goals, currentMonthStr])
  const monthGoalOSTarget = monthGoalOS ? Number(monthGoalOS.target || 0) : 0
  const monthGoalOSPct = monthGoalOSTarget ? Math.min(100, Math.round((monthOsValue / monthGoalOSTarget) * 100)) : 0

  const clientTypeSummary = useMemo(() => {
    const res = {
      sales: { final: 0, company: 0 },
      os: { final: 0, company: 0 }
    }

    monthOrders.forEach(o => {
      const status = (o.status || '').toLowerCase()
      if (status.includes('cancelad')) return

      const isSale = status === 'venda' || status === 'cliente final' || status === 'cliente lojista'
        || status.includes('pedido') || status.includes('condicional') || status.includes('orçamento')
      const isOS = isOsFinalizadaFaturada(o.status)

      if (!isSale && !isOS) return

      let type = 'final'
      if (status.includes('lojista')) type = 'company'
      else if (status.includes('final')) type = 'final'
      else if (o.clientId) {
        const c = clients.find(x => x.id === o.clientId)
        if (c && c.isCompany) type = 'company'
      }

      const val = Number(o.total || o.valor || 0)

      if (isSale) {
        res.sales[type] += val
      } else if (isOS) {
        res.os[type] += val
      }
    })

    return res
  }, [monthOrders, clients])

  const performanceSummary = useMemo(() => {
    const attendantMap = {}
    const techMap = {}

    monthOrders.forEach(o => {
      const status = (o.status || '').toLowerCase()
      if (status.includes('cancelad')) return

      const isSale = status === 'venda' || status === 'cliente final' || status === 'cliente lojista'
        || status.includes('pedido') || status.includes('condicional') || status.includes('orçamento')
      const isOS = isOsFinalizadaFaturada(o.status)

      if (isSale && (o.attendantName || o.attendant)) {
        const key = o.attendantId || o.attendant || o.attendantName
        const name = o.attendant || o.attendantName
        if (!attendantMap[key]) attendantMap[key] = { name: name, total: 0 }
        attendantMap[key].total += Number(o.total || o.valor || 0)
      } else if (isOS && (o.technicianName || o.technician)) {
        const key = o.technicianId || o.technician || o.technicianName
        const name = o.technician || o.technicianName
        if (!techMap[key]) techMap[key] = { name: name, total: 0 }
        techMap[key].total += Number(o.total || o.valor || 0)
      }
    })

    const attendants = Object.values(attendantMap).sort((a, b) => b.total - a.total)
    const technicians = Object.values(techMap).sort((a, b) => b.total - a.total)

    return { attendants, technicians }
  }, [monthOrders])

  const [showAllPerformance, setShowAllPerformance] = useState(false)

  // Vendas x Lucro (últimos 5 dias)
  const formatCompactCurrency = (n) => {
    try {
      return new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 }).format(Number(n||0))
    } catch (_) {
      const v = Number(n||0)
      if (v >= 1000000) return `${(v/1000000).toFixed(1)} mi`
      if (v >= 1000) return `${(v/1000).toFixed(1)} mil`
      return String(v.toFixed(0))
    }
  }
  const getOrderRevenue = (o) => Number(o.valor || o.total || 0)
  const getOrderCost = (o) => {
    const items = Array.isArray(o.products) ? o.products : []
    const costFromItems = items.reduce((s,p)=> s + ((parseFloat(p.cost)||0) * (parseFloat(p.quantity)||0)), 0)
    if (costFromItems > 0) return costFromItems
    // Fallback: assume custo médio de 65% do valor quando não há custo nos itens
    return getOrderRevenue(o) * 0.65
  }
  const last5DaysSalesProfit = useMemo(() => {
    const days = []
    for (let i = 1; i <= 5; i++) {
      const d = new Date(today)
      d.setDate(today.getDate() - i)
      const daySales = orders.filter(o => {
        const { isSale, isOS } = getOrderStatusFlags(o)
        if (!(isSale || isOS)) return false
        const billing = getBillingDate(o)
        return !!billing && isSameDay(billing, d)
      })
      const sales = daySales.reduce((acc, o) => acc + getOrderRevenue(o), 0)
      const profit = daySales.reduce((acc, o) => acc + Math.max(0, getOrderRevenue(o) - getOrderCost(o)), 0)
      days.push({ date: d, sales, profit })
    }
    return days
  }, [orders, today])
  const maxBarValue = useMemo(() => {
    const all = last5DaysSalesProfit.flatMap(d => [d.sales, d.profit])
    const m = Math.max(0, ...all)
    return m || 1
  }, [last5DaysSalesProfit])

  // Metas da Equipe (Agrupadas por vendedor)
  const teamGoals = useMemo(() => {
    const relevant = goals.filter(g => g.monthYear === currentMonthStr && g.sellerId)
    const grouped = {}

    relevant.forEach(g => {
      const target = Number(g.target || 0)
      
      const currentVal = monthOrders.reduce((acc, o) => {
        const status = (o.status || '').toLowerCase()
        const isSale = status === 'venda' || status === 'cliente final' || status === 'cliente lojista'
        || status.includes('pedido') || status.includes('condicional') || status.includes('orçamento')
        const isOS = isOsFinalizadaFaturada(o.status)
        
        if (!isSale && !isOS) return acc

        let match = false
        const attName = String(o.attendant || o.attendantName || '').trim()
        const targetSellerName = String(g.sellerName || '').trim()

        if (g.includeSale && isSale) {
           if (o.attendantId && o.attendantId === g.sellerId) match = true
           else if (attName && targetSellerName && attName.toLowerCase() === targetSellerName.toLowerCase()) match = true
        }
        if (g.includeServiceOrder && isOS) {
           // Para metas de O.S. por vendedor, contabilizar pela pessoa no campo Atendente
           if (o.attendantId && o.attendantId === g.sellerId) match = true
           else if (attName && targetSellerName && attName.toLowerCase() === targetSellerName.toLowerCase()) match = true
        }

        if (match) return acc + Number(o.total || o.valor || 0)
        return acc
      }, 0)

      const pct = target ? Math.min(100, Math.round((currentVal / target) * 100)) : 0
      
      if (!grouped[g.sellerId]) {
        grouped[g.sellerId] = {
          sellerId: g.sellerId,
          sellerName: g.sellerName,
          sales: null,
          os: null
        }
      }

      const goalData = { ...g, current: currentVal, pct }

      if (g.includeSale && !g.includeServiceOrder) {
        grouped[g.sellerId].sales = goalData
      } else if (g.includeServiceOrder && !g.includeSale) {
        grouped[g.sellerId].os = goalData
      } else {
        // Se for misto (incomum com a nova logica, mas suportado), define como Sales por padrao ou ambos se duplicar lógica
        // Assumindo separação estrita conforme memória do projeto
        if (g.includeSale) grouped[g.sellerId].sales = goalData
        else grouped[g.sellerId].os = goalData
      }
    })

    return Object.values(grouped)
  }, [goals, currentMonthStr, monthOrders])

  // Meios de Pagamento (Caixa Atual)
  const paymentMethodsData = useMemo(() => {
    if (!currentCash || !currentCash.openedAt) return []

    const openTime = currentCash.openedAt?.toDate ? currentCash.openedAt.toDate().getTime() : (currentCash.openedAt ? new Date(currentCash.openedAt).getTime() : 0)
    const closeTime = Date.now() 

    const methodsMap = {}
    let total = 0

    orders.forEach(o => {
      if (o.status && o.status.toLowerCase().includes('cancelad')) return
      
      if (o.payments && Array.isArray(o.payments)) {
        o.payments.forEach(p => {
            let pTime = 0
            if (p.date) {
              pTime = p.date.toDate ? p.date.toDate().getTime() : new Date(p.date).getTime()
            } else {
              const d = o.createdAt?.toDate ? o.createdAt.toDate() : new Date(o.createdAt || 0)
              pTime = d.getTime()
            }

            if (pTime >= openTime) {
                const amount = Number(p.amount || 0)
                if (amount > 0) {
                    let label = p.method || 'Outros'
                    const lower = label.toLowerCase()
                    if (lower === 'dinheiro' || p.methodCode === 'cash') label = 'Dinheiro'
                    else if (lower.includes('pix')) label = 'Pix'
                    else if (lower.includes('crédito') || lower.includes('credito')) label = 'Cartão de Crédito'
                    else if (lower.includes('débito') || lower.includes('debito')) label = 'Cartão de Débito'
                    
                    if (!methodsMap[label]) methodsMap[label] = { label, value: 0 }
                    methodsMap[label].value += amount
                    total += amount
                }
            }
        })
      }
    })

    const colors = [
      '#10B981', '#34D399', '#059669', '#6EE7B7', '#047857', '#A7F3D0', '#065F46', '#D1FAE5'
    ]

    return Object.values(methodsMap)
      .sort((a, b) => b.value - a.value)
      .map((m, index) => ({
        ...m,
        color: colors[index % colors.length],
        percent: total ? (m.value / total) * 100 : 0
      }))
  }, [orders, currentCash])

  const getInitials = (name) => name ? name.split(' ').map(n=>n[0]).slice(0,2).join('').toUpperCase() : '?'

  return (
    <div className="space-y-6">
      {/* Resumo do Dia */}
      {(isOwner || perms.sales?.viewAll || perms.sales?.view || perms.serviceOrders?.view) && (
      <section className="rounded-xl bg-white dark:bg-gray-800 p-5 md:p-8 shadow-sm border border-gray-100 dark:border-gray-700">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-green-50 text-green-600 dark:bg-green-900/20 dark:text-green-400">
              <Receipt size={24} />
            </div>
            <h2 className="text-xl md:text-2xl font-bold text-gray-900 dark:text-white tracking-tight">Resumo do Dia</h2>
          </div>
          <button
            className="h-10 w-10 rounded-full hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center justify-center text-gray-500 dark:text-gray-400 transition-colors"
            onClick={() => setHideValues(v => !v)}
            aria-label={hideValues ? 'Mostrar valores' : 'Ocultar valores'}
            title={hideValues ? 'Mostrar valores' : 'Ocultar valores'}
          >
            {hideValues ? <EyeOff size={20} /> : <Eye size={20} />}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Card Total de Venda */}
            {(isOwner || perms.sales?.viewAll || perms.sales?.view) && (
            <button
              onClick={() => onNavigate && onNavigate('vendas')}
              className="text-left p-6 border border-gray-100 dark:border-gray-700 rounded-xl bg-gray-50/50 dark:bg-gray-700/50 hover:bg-white dark:hover:bg-gray-700 hover:shadow-md hover:border-green-100 dark:hover:border-green-900 transition-all group"
            >
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2.5">
                  <div className="p-1.5 rounded-md bg-white dark:bg-gray-800 shadow-sm text-green-600 dark:text-green-400">
                    <ShoppingCart size={18} />
                  </div>
                  <span className="text-sm font-semibold text-gray-600 dark:text-gray-300 uppercase tracking-wide">Total de Vendas ({vendasHoje.length})</span>
                </div>
                <ChevronRight size={18} className="text-gray-300 dark:text-gray-500 group-hover:text-green-500 dark:group-hover:text-green-400 transition-colors" />
              </div>
              <div className="text-3xl md:text-4xl font-extrabold text-gray-900 dark:text-white tracking-tight mb-4">
                {currencyOrHidden(totalVendasHoje)}
              </div>
              <div className="flex items-center justify-between pt-4 border-t border-gray-100 dark:border-gray-600">
                <div className="flex items-center gap-1.5 text-sm font-medium text-gray-500 dark:text-gray-400">
                  <span>Ticket Médio</span>
                  <Info size={14} className="text-gray-400 dark:text-gray-500" />
                </div>
                <div className="text-base font-bold text-green-600 dark:text-green-400">{currencyOrHidden(ticketMedioVendasHoje)}</div>
              </div>
            </button>
            )}

            {/* Card OS Finalizada */}
            {(isOwner || perms.serviceOrders?.view) && (
            <button
              onClick={() => onNavigate && onNavigate('os')}
              className="text-left p-6 border border-gray-100 dark:border-gray-700 rounded-xl bg-gray-50/50 dark:bg-gray-700/50 hover:bg-white dark:hover:bg-gray-700 hover:shadow-md hover:border-green-100 dark:hover:border-green-900 transition-all group"
            >
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2.5">
                  <div className="p-1.5 rounded-md bg-white dark:bg-gray-800 shadow-sm text-green-600 dark:text-green-400">
                    <Wrench size={18} />
                  </div>
                  <span className="text-sm font-semibold text-gray-600 dark:text-gray-300 uppercase tracking-wide">OS Finalizadas ({osFinalizadasHoje.length})</span>
                </div>
                <ChevronRight size={18} className="text-gray-300 dark:text-gray-500 group-hover:text-green-500 dark:group-hover:text-green-400 transition-colors" />
              </div>
              <div className="text-3xl md:text-4xl font-extrabold text-gray-900 dark:text-white tracking-tight mb-4">
                {currencyOrHidden(totalOsHoje)}
              </div>
              <div className="flex items-center justify-between pt-4 border-t border-gray-100 dark:border-gray-600">
                <div className="flex items-center gap-1.5 text-sm font-medium text-gray-500 dark:text-gray-400">
                  <span>Ticket Médio</span>
                  <Info size={14} className="text-gray-400 dark:text-gray-500" />
                </div>
                <div className="text-base font-bold text-green-600 dark:text-green-400">{currencyOrHidden(ticketMedioOsHoje)}</div>
              </div>
            </button>
            )}
        </div>
      </section>
      )}

      {/* Últimos dias */}
      {(isOwner || perms.sales?.viewAll || perms.sales?.view || perms.serviceOrders?.view) && (
      <section className="rounded-xl bg-white dark:bg-gray-800 p-5 md:p-8 shadow-sm border border-gray-100 dark:border-gray-700">
        <div className="flex items-center gap-3 mb-6">
          <div className="p-2 rounded-lg bg-green-50 text-green-600 dark:bg-green-900/20 dark:text-green-400">
            <Calendar size={24} />
          </div>
          <h3 className="text-xl md:text-2xl font-bold text-gray-900 dark:text-white tracking-tight">Últimos dias</h3>
        </div>

        <div className="divide-y divide-gray-100 dark:divide-gray-700">
          {lastDays.map((it, idx) => (
            <button
              key={idx}
              onClick={() => handleOpenDay(it.date)}
              className="w-full text-left py-5 hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors group px-2 rounded-lg"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-4">
                  <div className="p-2 rounded-full bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-400 group-hover:bg-white dark:group-hover:bg-gray-600 group-hover:text-green-600 dark:group-hover:text-green-400 transition-colors shadow-sm">
                    <Calendar size={20} />
                  </div>
                  <div>
                    <div className="text-base md:text-lg font-bold text-gray-900 dark:text-white">{formatLongDate(it.date)}</div>
                    <div className="text-sm font-medium text-gray-500 dark:text-gray-400">Ver vendas deste dia</div>
                  </div>
                </div>
                <div className="flex items-center gap-4">
                  <div className="text-base md:text-lg font-extrabold text-green-600 dark:text-green-400 tracking-tight">{currencyOrHidden(it.total)}</div>
                  <ChevronRight size={20} className="text-gray-300 dark:text-gray-500 group-hover:text-green-500 dark:group-hover:text-green-400 transition-colors" />
                </div>
              </div>
            </button>
          ))}
        </div>
      </section>
      )}

      {/* Resumo por Tipo de Cliente */}
      {(isOwner || perms.sales?.viewAll) && (
      <section className="rounded-xl bg-white dark:bg-gray-800 p-5 md:p-8 shadow-sm border border-gray-100 dark:border-gray-700">
        <div className="flex items-center gap-3 mb-6">
          <div className="p-2 rounded-lg bg-indigo-50 text-indigo-600 dark:bg-indigo-900/20 dark:text-indigo-400">
            <Briefcase size={24} />
          </div>
          <h3 className="text-xl md:text-2xl font-bold text-gray-900 dark:text-white tracking-tight">Vendas por Cliente (Mês)</h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            {/* Vendas */}
            <div>
                <h4 className="text-sm font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-3 flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-green-500"></span>
                  Vendas
                </h4>
                <div className="space-y-3">
                    <div className="flex items-center justify-between p-3 bg-gray-50/50 dark:bg-gray-700/30 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors border border-transparent hover:border-gray-100 dark:hover:border-gray-600">
                        <div className="flex items-center gap-3">
                            <div className="p-2 rounded-full bg-white dark:bg-gray-800 text-green-700 dark:text-green-400 shadow-sm border border-green-100 dark:border-green-900/50">
                                <User size={16} />
                            </div>
                            <span className="font-medium text-gray-900 dark:text-white">Consumidor Final</span>
                        </div>
                        <span className="font-bold text-green-600 dark:text-green-400">{currencyOrHidden(clientTypeSummary.sales.final)}</span>
                    </div>
                    <div className="flex items-center justify-between p-3 bg-gray-50/50 dark:bg-gray-700/30 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors border border-transparent hover:border-gray-100 dark:hover:border-gray-600">
                        <div className="flex items-center gap-3">
                            <div className="p-2 rounded-full bg-white dark:bg-gray-800 text-blue-700 dark:text-blue-400 shadow-sm border border-blue-100 dark:border-blue-900/50">
                                <Briefcase size={16} />
                            </div>
                            <span className="font-medium text-gray-900 dark:text-white">Lojista</span>
                        </div>
                        <span className="font-bold text-green-600 dark:text-green-400">{currencyOrHidden(clientTypeSummary.sales.company)}</span>
                    </div>
                </div>
            </div>

            {/* OS */}
            <div>
                <h4 className="text-sm font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-3 flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-blue-500"></span>
                  Ordens de Serviço
                </h4>
                <div className="space-y-3">
                    <div className="flex items-center justify-between p-3 bg-gray-50/50 dark:bg-gray-700/30 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors border border-transparent hover:border-gray-100 dark:hover:border-gray-600">
                        <div className="flex items-center gap-3">
                            <div className="p-2 rounded-full bg-white dark:bg-gray-800 text-green-700 dark:text-green-400 shadow-sm border border-green-100 dark:border-green-900/50">
                                <User size={16} />
                            </div>
                            <span className="font-medium text-gray-900 dark:text-white">Consumidor Final</span>
                        </div>
                        <span className="font-bold text-blue-600 dark:text-blue-400">{currencyOrHidden(clientTypeSummary.os.final)}</span>
                    </div>
                    <div className="flex items-center justify-between p-3 bg-gray-50/50 dark:bg-gray-700/30 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors border border-transparent hover:border-gray-100 dark:hover:border-gray-600">
                        <div className="flex items-center gap-3">
                            <div className="p-2 rounded-full bg-white dark:bg-gray-800 text-blue-700 dark:text-blue-400 shadow-sm border border-blue-100 dark:border-blue-900/50">
                                <Briefcase size={16} />
                            </div>
                            <span className="font-medium text-gray-900 dark:text-white">Lojista</span>
                        </div>
                        <span className="font-bold text-blue-600 dark:text-blue-400">{currencyOrHidden(clientTypeSummary.os.company)}</span>
                    </div>
                </div>
            </div>
        </div>
      </section>
      )}

      {/* Performance da Equipe */}
      {(isOwner || perms.sales?.viewAll) && (
      <section className="rounded-xl bg-white dark:bg-gray-800 p-5 md:p-8 shadow-sm border border-gray-100 dark:border-gray-700">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-6">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 rounded-lg bg-green-50 text-green-600 dark:bg-green-900/20 dark:text-green-400">
              <Users size={24} />
            </div>
            <h3 className="text-xl md:text-2xl font-bold text-gray-900 dark:text-white tracking-tight truncate">Performance da Equipe</h3>
          </div>
          <div className="flex flex-wrap items-center gap-2 justify-start sm:justify-end">
            <button 
              className="h-9 md:h-10 px-3 md:px-4 rounded-lg bg-gray-50 text-green-600 font-bold text-xs md:text-sm hover:bg-green-100 dark:bg-gray-700 dark:text-green-400 dark:hover:bg-gray-600 transition-colors whitespace-nowrap" 
              onClick={() => onNavigate && onNavigate('comissoes')}
            >
              Ver comissões
            </button>
            <button 
              className="h-9 md:h-10 px-3 md:px-4 rounded-lg bg-gray-50 text-gray-600 font-bold text-xs md:text-sm hover:bg-gray-100 dark:bg-gray-700 dark:text-gray-300 dark:hover:bg-gray-600 transition-colors flex items-center gap-2 whitespace-nowrap" 
              onClick={() => setShowAllPerformance(!showAllPerformance)}
            >
              {showAllPerformance ? (
                <>
                  <span>Ver menos</span>
                  <ChevronUp size={16} />
                </>
              ) : (
                <>
                  <span>Ver todos</span>
                  <ChevronDown size={16} />
                </>
              )}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            {/* Vendas */}
            <div>
                <h4 className="text-sm font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-3 flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-green-500"></span>
                  Vendas {showAllPerformance ? '(Todos)' : '(Top 3)'}
                </h4>
                <div className="space-y-3">
                    {performanceSummary.attendants.length === 0 ? (
                        <p className="text-sm text-gray-400 italic">Nenhuma venda registrada.</p>
                    ) : (
                        (showAllPerformance ? performanceSummary.attendants : performanceSummary.attendants.slice(0, 3)).map((a, i) => (
                            <div key={i} className="flex items-center justify-between p-3 bg-gray-50/50 dark:bg-gray-700/30 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors border border-transparent hover:border-gray-100 dark:hover:border-gray-600 animate-in fade-in slide-in-from-top-1">
                                <div className="flex items-center gap-3">
                                    <div className="w-6 h-6 rounded-full bg-white dark:bg-gray-800 text-green-700 dark:text-green-400 shadow-sm flex items-center justify-center text-xs font-bold border border-green-100 dark:border-green-900/50">
                                        {i + 1}
                                    </div>
                                    <span className="font-medium text-gray-900 dark:text-white">{a.name}</span>
                                </div>
                                <span className="font-bold text-green-600 dark:text-green-400">{currencyOrHidden(a.total)}</span>
                            </div>
                        ))
                    )}
                </div>
            </div>

            {/* OS */}
            <div>
                <h4 className="text-sm font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-3 flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-blue-500"></span>
                  O.S. {showAllPerformance ? '(Todos)' : '(Top 3)'}
                </h4>
                <div className="space-y-3">
                    {performanceSummary.technicians.length === 0 ? (
                        <p className="text-sm text-gray-400 italic">Nenhuma O.S. finalizada.</p>
                    ) : (
                        (showAllPerformance ? performanceSummary.technicians : performanceSummary.technicians.slice(0, 3)).map((t, i) => (
                            <div key={i} className="flex items-center justify-between p-3 bg-gray-50/50 dark:bg-gray-700/30 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors border border-transparent hover:border-gray-100 dark:hover:border-gray-600 animate-in fade-in slide-in-from-top-1">
                                <div className="flex items-center gap-3">
                                    <div className="w-6 h-6 rounded-full bg-white dark:bg-gray-800 text-blue-700 dark:text-blue-400 shadow-sm flex items-center justify-center text-xs font-bold border border-blue-100 dark:border-blue-900/50">
                                        {i + 1}
                                    </div>
                                    <span className="font-medium text-gray-900 dark:text-white">{t.name}</span>
                                </div>
                                <span className="font-bold text-blue-600 dark:text-blue-400">{currencyOrHidden(t.total)}</span>
                            </div>
                        ))
                    )}
                </div>
            </div>
        </div>
      </section>
      )}

      {/* Metas da Equipe */}
      <section className="rounded-xl bg-white dark:bg-gray-800 p-5 md:p-8 shadow-sm border border-gray-100 dark:border-gray-700">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-indigo-50 text-indigo-600 dark:bg-indigo-900/20 dark:text-indigo-400">
              <Users size={24} />
            </div>
            <h3 className="text-xl md:text-2xl font-bold text-gray-900 dark:text-white tracking-tight">Metas da Equipe</h3>
          </div>
          <button 
             className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 hover:underline"
             onClick={() => onNavigate && onNavigate('metas')}
          >
              Gerenciar
          </button>
        </div>

        {teamGoals.length === 0 ? (
          <div className="text-center py-6 text-gray-500 dark:text-gray-400 text-sm">
            Nenhuma meta de equipe definida para este mês.
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {(showAllTeamGoals ? teamGoals : teamGoals.slice(0, 2)).map(group => (
              <div key={group.sellerId} className="p-4 rounded-lg bg-gray-50 dark:bg-gray-700/30 border border-gray-100 dark:border-gray-700">
                 <div className="flex items-center gap-3 mb-3">
                    <div className="w-10 h-10 rounded-full flex items-center justify-center text-sm font-bold shadow-sm bg-gray-200 text-gray-700 dark:bg-gray-600 dark:text-gray-200">
                        {getInitials(group.sellerName)}
                    </div>
                    <div>
                        <h4 className="text-sm font-bold text-gray-900 dark:text-white">{group.sellerName || 'Vendedor'}</h4>
                    </div>
                 </div>

                 <div className="space-y-4">
                    {/* Barra de Vendas */}
                    {group.sales && (
                      <div>
                        <div className="flex justify-between items-end mb-1">
                          <span className="text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wide flex items-center gap-1.5">
                            <span className="w-1.5 h-1.5 rounded-full bg-green-500"></span>
                            Vendas
                          </span>
                          <div className="text-right">
                             <span className="text-sm font-extrabold text-gray-900 dark:text-white mr-1">{currencyOrHidden(group.sales.current)}</span>
                             <span className="text-[10px] text-gray-400 dark:text-gray-500 font-medium">/ {currencyOrHidden(group.sales.target)}</span>
                          </div>
                        </div>
                        <div className="w-full bg-gray-200 dark:bg-gray-700 rounded-full h-2 overflow-hidden relative">
                           <div 
                             className="h-full rounded-full transition-all duration-500 bg-green-500"
                             style={{ width: `${group.sales.pct}%` }} 
                           />
                        </div>
                        <div className="mt-0.5 text-right">
                          <span className="text-[10px] font-bold text-green-600 dark:text-green-400">{group.sales.pct}%</span>
                        </div>
                      </div>
                    )}

                    {/* Barra de OS */}
                    {group.os && (
                      <div>
                        <div className="flex justify-between items-end mb-1">
                          <span className="text-xs font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wide flex items-center gap-1.5">
                            <span className="w-1.5 h-1.5 rounded-full bg-blue-500"></span>
                            OS
                          </span>
                          <div className="text-right">
                             <span className="text-sm font-extrabold text-gray-900 dark:text-white mr-1">{currencyOrHidden(group.os.current)}</span>
                             <span className="text-[10px] text-gray-400 dark:text-gray-500 font-medium">/ {currencyOrHidden(group.os.target)}</span>
                          </div>
                        </div>
                        <div className="w-full bg-gray-200 dark:bg-gray-700 rounded-full h-2 overflow-hidden relative">
                           <div 
                             className="h-full rounded-full transition-all duration-500 bg-blue-500"
                             style={{ width: `${group.os.pct}%` }} 
                           />
                        </div>
                        <div className="mt-0.5 text-right">
                           <span className="text-[10px] font-bold text-blue-600 dark:text-blue-400">{group.os.pct}%</span>
                        </div>
                      </div>
                    )}
                 </div>
              </div>
            ))}
            
            {teamGoals.length > 2 && (
              <button 
                onClick={() => setShowAllTeamGoals(prev => !prev)}
                className="w-full py-2 flex items-center justify-center gap-2 text-sm text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700 rounded-lg transition-colors border border-dashed border-gray-200 dark:border-gray-700"
              >
                {showAllTeamGoals ? (
                  <>
                    <span>Ver menos</span>
                    <ChevronUp size={16} />
                  </>
                ) : (
                  <>
                    <span>Ver todos ({teamGoals.length})</span>
                    <ChevronDown size={16} />
                  </>
                )}
              </button>
            )}
          </div>
        )}
      </section>

      {/* Metas do Mês */}
      <section className="rounded-xl bg-white dark:bg-gray-800 p-5 md:p-8 shadow-sm border border-gray-100 dark:border-gray-700">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-green-50 text-green-600 dark:bg-green-900/20 dark:text-green-400">
              <TrendingUp size={24} />
            </div>
            <h3 className="text-xl md:text-2xl font-bold text-gray-900 dark:text-white tracking-tight">Metas do Mês</h3>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
            {/* Meta Vendas */}
            <div>
                 <div className="flex items-center justify-between mb-4">
                    <h4 className="text-sm font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wide flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-green-500"></span>
                      Vendas
                    </h4>
                    <button 
                        className="text-xs font-bold text-green-600 dark:text-green-400 hover:text-green-700 dark:hover:text-green-300 hover:underline"
                        onClick={() => onNavigate && onNavigate('metas', { type: 'sale' })}
                    >
                        Ver detalhes
                    </button>
                 </div>
                 
                 {/* Progress Bar & Values */}
                 <div className="mt-4 flex items-end gap-2 text-gray-900 dark:text-white">
                    <span className="text-2xl font-extrabold tracking-tight">{currencyOrHidden(monthSalesValue)}</span>
                    <span className="text-lg font-medium text-gray-400 dark:text-gray-500 mb-1">/</span>
                    <span className="text-lg font-bold text-gray-500 dark:text-gray-400 mb-1">{monthGoalSalesTarget ? currencyOrHidden(monthGoalSalesTarget) : 'Definir'}</span>
                 </div>
                 <div className="mt-4 h-3 rounded-full bg-gray-100 dark:bg-gray-700 overflow-hidden">
                    <div className="h-full bg-green-500 dark:bg-green-600 rounded-full" style={{ width: `${monthGoalSalesPct}%` }} />
                 </div>
                 <div className="mt-2 text-right text-sm font-bold text-gray-500 dark:text-gray-400">{monthGoalSalesPct}%</div>
            </div>

            {/* Meta OS */}
            <div>
                 <div className="flex items-center justify-between mb-4">
                    <h4 className="text-sm font-bold text-gray-500 dark:text-gray-400 uppercase tracking-wide flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-blue-500"></span>
                      Ordens de Serviço
                    </h4>
                    <button 
                        className="text-xs font-bold text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 hover:underline"
                        onClick={() => onNavigate && onNavigate('metas', { type: 'os' })}
                    >
                        Ver detalhes
                    </button>
                 </div>

                 {/* Progress Bar & Values */}
                 <div className="mt-4 flex items-end gap-2 text-gray-900 dark:text-white">
                    <span className="text-2xl font-extrabold tracking-tight">{currencyOrHidden(monthOsValue)}</span>
                    <span className="text-lg font-medium text-gray-400 dark:text-gray-500 mb-1">/</span>
                    <span className="text-lg font-bold text-gray-500 dark:text-gray-400 mb-1">{monthGoalOSTarget ? currencyOrHidden(monthGoalOSTarget) : 'Definir'}</span>
                 </div>
                 <div className="mt-4 h-3 rounded-full bg-gray-100 dark:bg-gray-900/50 overflow-hidden">
                    <div className="h-full bg-blue-500 dark:bg-blue-600 rounded-full" style={{ width: `${monthGoalOSPct}%` }} />
                 </div>
                 <div className="mt-2 text-right text-sm font-bold text-gray-500 dark:text-gray-400">{monthGoalOSPct}%</div>
            </div>
        </div>
      </section>

      {/* Aniversariantes do Mês */}
      <section className="rounded-xl bg-white dark:bg-gray-800 p-5 md:p-8 shadow-sm border border-gray-100 dark:border-gray-700">
        <div className="flex items-center justify-between mb-6 gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-pink-50 text-pink-600 dark:bg-pink-900/20 dark:text-pink-400">
              <Cake size={24} />
            </div>
            <h3 className="text-xl md:text-2xl font-bold text-gray-900 dark:text-white tracking-tight">Aniversariantes do Mês</h3>
          </div>
          {canEditBirthdayMsg && (
            <button
              type="button"
              onClick={openBirthdayMsgEditor}
              title="Editar mensagem de parabéns"
              className="p-2 rounded-lg text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
            >
              <Settings size={20} />
            </button>
          )}
        </div>

        {birthDayBoys.length === 0 ? (
          <div className="text-center py-6 text-gray-500 dark:text-gray-400 text-sm">
            Nenhum cliente faz aniversário este mês.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {birthDayBoys.map((m, i) => {
              // Extrai dia/mês com suporte a YYYY-MM-DD e DD/MM/YYYY
              const s = String(m.birthDate || '').trim()
              let day = '01'
              let month = '01'
              if (s.includes('-')) {
                const [y, mm, dd] = s.split('-')
                day = dd; month = mm
              } else if (s.includes('/')) {
                const [dd, mm, y] = s.split('/')
                day = dd; month = mm
              }
              const isToday = today.getDate() === Number(day) && today.getMonth() === (Number(month) - 1)
              
              return (
                <div 
                  key={i} 
                  className={`p-4 rounded-lg border flex items-center gap-4 transition-all ${
                    isToday 
                    ? 'bg-pink-50 border-pink-200 dark:bg-pink-900/10 dark:border-pink-900/50 shadow-sm' 
                    : 'bg-gray-50 border-gray-100 dark:bg-gray-700/30 dark:border-gray-700 hover:border-pink-100 dark:hover:border-pink-900/30'
                  }`}
                >
                  <div className={`w-12 h-12 rounded-full flex items-center justify-center text-sm font-bold shadow-sm ${
                    isToday 
                    ? 'bg-pink-500 text-white' 
                    : 'bg-white text-gray-700 dark:bg-gray-600 dark:text-gray-200'
                  }`}>
                    {getInitials(m.name)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5">
                      <h4 className="text-sm font-bold text-gray-900 dark:text-white truncate">{m.name}</h4>
                      {isToday && <span className="text-xs">🎂</span>}
                    </div>
                    <div className="text-xs font-medium text-gray-500 dark:text-gray-400 flex items-center gap-1">
                      <span>{day}/{month}</span>
                      {isToday && <span className="text-pink-600 dark:text-pink-400 font-bold ml-1">Parabéns!</span>}
                    </div>
                  </div>
                  {buildBirthdayWhatsUrl(m.whatsapp, m.name) && (
                    <a
                      href={buildBirthdayWhatsUrl(m.whatsapp, m.name)}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Enviar mensagem de aniversário no WhatsApp"
                      className="flex-shrink-0 p-2 rounded-full bg-green-500 text-white hover:bg-green-600 transition-colors shadow-sm"
                    >
                      <MessageCircle size={18} />
                    </a>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </section>

      {/* Vendas x Lucro */}
      {(isOwner || perms.sales?.viewAll) && (
      <section className="rounded-xl bg-white dark:bg-gray-800 p-5 md:p-8 shadow-sm border border-gray-100 dark:border-gray-700">
        <div className="flex items-center gap-3 mb-6">
          <div className="p-2 rounded-lg bg-green-50 text-green-600 dark:bg-green-900/20 dark:text-green-400">
            <BarChart2 size={24} />
          </div>
          <h3 className="text-xl md:text-2xl font-bold text-gray-900 dark:text-white tracking-tight">Vendas x Lucro</h3>
        </div>
        <div className="mt-6">
          <div className="grid grid-cols-5 gap-2 md:gap-8 items-end h-64">
            {[...last5DaysSalesProfit].reverse().map((d, idx) => {
              const salesH = Math.round((d.sales / maxBarValue) * 100)
              const profitH = Math.round((d.profit / maxBarValue) * 100)
              const dd = String(d.date.getDate()).padStart(2,'0')
              const mm = String(d.date.getMonth()+1).padStart(2,'0')
              const yyyy = d.date.getFullYear()
              return (
                <div key={idx} className="flex flex-col items-center justify-end h-full group">
                  {/* valores compactos acima das barras */}
                  <div className="mb-2 text-[10px] md:text-xs font-bold flex items-center gap-1 opacity-80 group-hover:opacity-100 transition-opacity">
                    <span className="text-green-600 dark:text-green-400 bg-green-50 dark:bg-green-900/30 px-1.5 py-0.5 rounded">{formatCompactCurrency(d.sales)}</span>
                    <span className="text-green-800 dark:text-green-300 bg-green-100 dark:bg-green-900/50 px-1.5 py-0.5 rounded">{formatCompactCurrency(d.profit)}</span>
                  </div>
                  
                  {/* Container das barras com altura fixa para o percentual funcionar */}
                  <div className="flex items-end gap-1 md:gap-2 w-full justify-center h-40">
                    <div className="w-5 md:w-12 bg-green-300 dark:bg-green-500/70 rounded-t-sm hover:bg-green-400 dark:hover:bg-green-400 transition-colors relative group/bar" style={{ height: `${salesH}%` }} title={`Vendas: ${formatCurrency(d.sales)}`}>
                    </div>
                    <div className="w-5 md:w-12 bg-green-600 dark:bg-green-600 rounded-t-sm hover:bg-green-700 dark:hover:bg-green-500 transition-colors relative group/bar" style={{ height: `${profitH}%` }} title={`Lucro: ${formatCurrency(d.profit)}`}>
                    </div>
                  </div>

                  <div className="mt-2 text-[10px] md:text-xs font-bold text-gray-400 dark:text-gray-500 uppercase tracking-wide">
                    {dd}/{mm}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </section>
      )}

      {/* Meios de Pagamento (Caixa Atual) */}
      {(isOwner || perms.cash?.view) && paymentMethodsData.length > 0 && (
      <section className="rounded-xl bg-white dark:bg-gray-800 p-5 md:p-8 shadow-sm border border-gray-100 dark:border-gray-700">
        <div className="flex items-center gap-3 mb-6">
           <div className="p-2 rounded-lg bg-green-50 text-green-600 dark:bg-green-900/20 dark:text-green-400">
             <div className="relative w-6 h-6">
               <div className="absolute inset-0 rounded-full border-2 border-green-600 opacity-20"></div>
               <div className="absolute inset-0 rounded-full border-2 border-green-600 border-l-transparent -rotate-45"></div>
             </div>
           </div>
           <h3 className="text-xl md:text-2xl font-bold text-gray-900 dark:text-white tracking-tight">Meios de pagamento</h3>
        </div>

        <div className="flex flex-col md:flex-row items-center justify-between gap-8 md:gap-16">
           {/* Donut Chart */}
           <div className="relative w-48 h-48 md:w-64 md:h-64 flex-shrink-0">
              <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90">
                {paymentMethodsData.map((m, i) => {
                   const radius = 40
                   const circumference = 2 * Math.PI * radius
                   const strokeDasharray = `${(m.percent / 100) * circumference} ${circumference}`
                   const prevPercent = paymentMethodsData.slice(0, i).reduce((acc, curr) => acc + curr.percent, 0)
                   const strokeDashoffset = -((prevPercent / 100) * circumference)
                   
                   return (
                     <circle
                       key={i}
                       cx="50"
                       cy="50"
                       r={radius}
                       fill="transparent"
                       stroke={m.color}
                       strokeWidth="15"
                       strokeDasharray={strokeDasharray}
                       strokeDashoffset={strokeDashoffset}
                       className="transition-all duration-500 hover:opacity-90"
                     />
                   )
                })}
              </svg>
           </div>

           {/* List */}
           <div className="flex-1 w-full space-y-4">
              {paymentMethodsData.map((m, i) => (
                <div key={i} className="flex items-center justify-between group p-2 hover:bg-gray-50 dark:hover:bg-gray-700/30 rounded-lg transition-colors">
                  <div className="flex items-center gap-3">
                    <div className="text-gray-500 dark:text-gray-400">
                      {m.label === 'Dinheiro' && <div className="w-5 h-5">💵</div>}
                      {m.label === 'Pix' && <img src={pixIcon} className="w-5 h-5 opacity-70 grayscale group-hover:grayscale-0 transition-all" alt="Pix" />}
                      {(m.label !== 'Dinheiro' && m.label !== 'Pix') && <div className="w-5 h-5">💳</div>}
                    </div>
                    <span className="text-base font-medium text-gray-700 dark:text-gray-300">{m.label}</span>
                  </div>
                  <div className="text-right">
                    <div className="text-base font-bold text-green-600 dark:text-green-400">{currencyOrHidden(m.value)}</div>
                    <div className="text-xs text-gray-400 dark:text-gray-500">Taxas: R$ 0,00</div>
                  </div>
                </div>
              ))}
              
              <div className="pt-4 mt-4 border-t border-gray-100 dark:border-gray-700 flex justify-between items-center px-2">
                 <span className="font-medium text-gray-600 dark:text-gray-400">Total de taxas</span>
                 <span className="font-medium text-gray-500 dark:text-gray-400">R$ 0,00</span>
              </div>
           </div>
        </div>
      </section>
      )}

      {/* MODAL: editar mensagem de parabéns */}
      {birthdayMsgOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-gray-800 rounded-lg shadow-xl w-full max-w-lg overflow-hidden">
            <div className="p-5 border-b border-gray-100 dark:border-gray-700 flex items-center justify-between">
              <h2 className="text-lg font-semibold text-gray-800 dark:text-white">Mensagem de parabéns</h2>
              <button
                type="button"
                onClick={() => setBirthdayMsgOpen(false)}
                className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 text-xl leading-none"
              >
                ×
              </button>
            </div>

            <div className="p-5">
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-3">
                Use <span className="font-semibold">{'{nome}'}</span> para o nome do cliente e <span className="font-semibold">{'{loja}'}</span> para o nome da loja.
              </p>
              <textarea
                rows={4}
                value={birthdayMsgDraft}
                onChange={(e) => setBirthdayMsgDraft(e.target.value)}
                placeholder={DEFAULT_BIRTHDAY_MESSAGE}
                className="w-full border border-gray-300 dark:border-gray-600 rounded-lg p-3 text-sm bg-gray-50 dark:bg-gray-700 text-gray-800 dark:text-gray-100 focus:ring-1 focus:ring-pink-500 outline-none resize-none"
              />

              <div className="mt-4">
                <div className="text-xs font-semibold text-gray-500 dark:text-gray-400 mb-1">Pré-visualização</div>
                <div className="p-3 rounded-lg bg-gray-50 dark:bg-gray-700/50 border border-gray-100 dark:border-gray-700 text-sm text-gray-700 dark:text-gray-200 whitespace-pre-wrap break-words">
                  {String(birthdayMsgDraft || DEFAULT_BIRTHDAY_MESSAGE)
                    .replace(/\{nome\}/gi, 'Maria')
                    .replace(/\{loja\}/gi, store?.name || 'sua loja')}
                </div>
              </div>
            </div>

            <div className="p-4 border-t border-gray-100 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setBirthdayMsgDraft(DEFAULT_BIRTHDAY_MESSAGE)}
                className="text-xs font-medium text-gray-500 dark:text-gray-400 hover:text-pink-600 dark:hover:text-pink-400 transition-colors"
              >
                Restaurar padrão
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setBirthdayMsgOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 rounded transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleSaveBirthdayMsg}
                  disabled={savingBirthdayMsg}
                  className="px-5 py-2 bg-pink-500 hover:bg-pink-600 disabled:opacity-60 text-white rounded text-sm font-medium shadow-sm transition-colors"
                >
                  {savingBirthdayMsg ? 'Salvando...' : 'Salvar'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <CommissionsModal 
        open={showCommissions} 
        onClose={() => setShowCommissions(false)} 
        orders={monthOrders}
        store={store}
      />
    </div>
  )
}
