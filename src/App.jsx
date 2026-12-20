import React, { useEffect, useRef, useState } from 'react'
import Sidebar from './components/Sidebar'
import Header from './components/Header'
import ClientsPage from './components/ClientsPage'
import ProductsPage from './components/ProductsPage'
import SalesPage from './components/SalesPage'
import HomePage from './components/HomePage'
import GoalsPage from './components/GoalsPage'
import ServiceOrdersPage from './components/ServiceOrdersPage'
import SettingsPage from './components/SettingsPage'
import CompanyPage from './components/CompanyPage'
import AdditionalFeesPage from './components/AdditionalFeesPage'
import SelectStorePage from './components/SelectStorePage'
import UsersPage from './components/UsersPage'
import LoginPage from './components/LoginPage'
import UserDataPage from './components/UserDataPage'
import POSPage from './components/POSPage'
import AccountsPayablePage from './components/AccountsPayablePage'
import AccountsReceivablePage from './components/AccountsReceivablePage'
import CatalogPage from './components/CatalogPage'
import CatalogPreviewPage from './components/CatalogPreviewPage'
import PublicCatalogPage from './components/PublicCatalogPage'
import OrderTrackingPage from './components/OrderTrackingPage'
import FiscalNotesPage from './components/FiscalNotesPage'
import FiscalSettingsPage from './components/FiscalSettingsPage'
import TermsPage from './components/TermsPage'
import Calculator from './components/Calculator'
import PaymentMethodsPage from './components/PaymentMethodsPage'
import ChatWidget from './components/ChatWidget'
import { getStoreBySlug, listenStore } from './services/stores'
import StatisticsPage from './components/StatisticsPage'
import CommissionsPage from './components/CommissionsPage'
import MarketplacePage from './components/MarketplacePage'
import { updateUserPresence, listenUser, updateUser } from './services/users'
import SubscriptionPage from './components/SubscriptionPage'
import { AlertTriangle } from 'lucide-react'
import { listenSubscription, computeStatusWithInvoices, getSubscriptionBillingInfo } from './services/subscriptions'
import { listenInvoices, ensureOwnerInvoices } from './services/invoices'
import { isPageAllowed, getFirstAllowedPage } from './lib/permissions'
import { waitForAuthToken, ensureFreshToken } from './lib/firebase'

const labels = {
  inicio: 'Início',
  comissoes: 'Comissões',
  clientes: 'Clientes',
  produtos: 'Produtos',
  catalogo: 'Catálogo',
  catalogoPreview: 'Catálogo',
  vendas: 'Vendas',
  os: 'Ordem de Serviço',
  notas: 'Notas Fiscais',
  cpagar: 'Contas a Pagar',
  creceber: 'Contas a Receber',
  estatisticas: 'Estatísticas',
  marketplace: 'Marketplace',
  'marketplace-amazon': 'Amazon Marketplace',
  'marketplace-magalu': 'Magalu Marketplace',
  'marketplace-mercadolivre': 'Mercado Livre Marketplace',
  'marketplace-shopee': 'Shopee Marketplace',
  configuracoes: 'Configurações',
  configuracoesFiscais: 'Configurações Fiscais',
  usuarios: 'Usuários',
  taxas: 'Taxas adicionais',
  metas: 'Metas',
  dadosUsuario: 'Dados do usuário',
  termos: 'Termos e Condições',
  areaTecnico: 'Área do técnico',
}

// Persistência de sessão e timeout de inatividade (60 min)
const INACTIVITY_LIMIT_MS = 60 * 60 * 1000

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { hasError: false, error: null }
  }
  static getDerivedStateFromError(error) {
    return { hasError: true, error }
  }
  componentDidCatch(error, errorInfo) {
    console.error('[ErrorBoundary capturou erro]:', error, errorInfo)
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="rounded-xl bg-white dark:bg-gray-800 p-6 shadow-lg border border-red-200 dark:border-red-900/50 mt-6 max-w-2xl mx-auto">
          <div className="flex items-center gap-3 text-red-600 dark:text-red-400 font-bold text-lg mb-2">
            <span>⚠️</span> Ocorreu um problema ao carregar esta tela
          </div>
          <p className="text-sm text-gray-600 dark:text-gray-300 mb-4">
            {this.state.error?.message || 'Erro inesperado na renderização.'}
          </p>
          <div className="flex gap-3">
            <button
              onClick={() => this.setState({ hasError: false, error: null })}
              className="px-4 py-2 bg-green-600 hover:bg-green-700 text-white rounded-lg text-sm font-medium transition-colors"
            >
              Tentar novamente
            </button>
            <button
              onClick={() => window.location.reload()}
              className="px-4 py-2 bg-gray-100 hover:bg-gray-200 dark:bg-gray-700 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200 rounded-lg text-sm font-medium transition-colors"
            >
              Recarregar página
            </button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

function readSessionFromLocalStorage() {
  try {
    const raw = localStorage.getItem('session')
    if (!raw) return null
    const { user: savedUser, store: savedStore, lastActivity, view: savedView, viewParams: savedViewParams } = JSON.parse(raw)
    const now = Date.now()
    if (savedUser && typeof lastActivity === 'number' && (now - lastActivity) < INACTIVITY_LIMIT_MS) {
      return { user: savedUser, store: savedStore, lastActivity, view: savedView, viewParams: savedViewParams }
    }
    localStorage.removeItem('session')
    return null
  } catch {
    localStorage.removeItem('session')
    return null
  }
}

// Serialização determinística com chaves ordenadas para comparação imutável
function stableSerialize(obj, seen = new WeakSet()) {
  if (obj === null || typeof obj !== 'object') return obj
  // Referências circulares (ex.: DocumentReference/Timestamp do Firestore
  // dentro do doc da loja) estouravam a pilha e deixavam a tela azul vazia.
  if (seen.has(obj)) return '[circular]'
  if (obj instanceof Date) return obj.toISOString()
  if (typeof obj.toMillis === 'function') {
    try { return obj.toMillis() } catch { /* segue genérico */ }
  }
  seen.add(obj)
  if (Array.isArray(obj)) return obj.map((item) => stableSerialize(item, seen))
  const proto = Object.getPrototypeOf(obj)
  if (proto !== Object.prototype && proto !== null) {
    // Objeto de classe (Firestore etc.): compara pela representação segura,
    // sem recursão nos internos.
    try { return String(obj) } catch { return '[objeto]' }
  }
  const sorted = {}
  for (const key of Object.keys(obj).sort()) {
    if (obj[key] !== undefined) {
      sorted[key] = stableSerialize(obj[key], seen)
    }
  }
  return sorted
}

export default function App(){
  const [view, setView] = useState('inicio')
  const [viewParams, setViewParams] = useState({})
  // Inicialização preguiçosa síncrona a partir do localStorage para evitar
  // brechas onde um recarregamento de aba (Chrome Memory Saver) reescreve
  // user/store como null antes da restauração completa da sessão.
  const [user, setUser] = useState(() => {
    const sess = readSessionFromLocalStorage()
    return sess?.user ?? null
  })
  const [store, setStore] = useState(() => {
    const sess = readSessionFromLocalStorage()
    return sess?.store ?? null
  })
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false)
  const [addNewSignal, setAddNewSignal] = useState(0)
  const [openNewSaleSignal, setOpenNewSaleSignal] = useState(0)
  const [addNewOrderSignal, setAddNewOrderSignal] = useState(0)
  const [addNewClientSignal, setAddNewClientSignal] = useState(0)
  const [salesDayFilter, setSalesDayFilter] = useState(null)
  const [loadingStore, setLoadingStore] = useState(false)
  const [darkMode, setDarkMode] = useState(() => {
    try { return localStorage.getItem('darkMode') === '1' } catch { return false }
  })
  const [publicMode, setPublicMode] = useState(false)
  const [invoiceReminderOpen, setInvoiceReminderOpen] = useState(false)
  const [subscriptionState, setSubscriptionState] = useState(null)
  const [ownerInvoices, setOwnerInvoices] = useState([])
  const [billingStatus, setBillingStatus] = useState('ativo')
  const [overduePromptOpen, setOverduePromptOpen] = useState(false)
  const [overdueRedirected, setOverdueRedirected] = useState(false)
  const [toleranceNoticeOpen, setToleranceNoticeOpen] = useState(false)
  const [calculatorOpen, setCalculatorOpen] = useState(false)
  const [chatOpen, setChatOpen] = useState(false)
  const [chatUnreadCount, setChatUnreadCount] = useState(0)
  // Firebase Auth demora alguns instantes para restaurar a sessão no
  // carregamento da página e também após o login. Montar as telas antes
  // disso fazia os listeners do Firestore serem criados sem autenticação
  // (dados zerados no Início), corrigindo só ao trocar de aba (remontagem).
  const [authReadyState, setAuthReadyState] = useState(false)
  const isOwner = user && !user.memberId
  const perms = user?.permissions || {}

  // Aguarda o token de ID do Firebase antes de montar as telas pela primeira vez.
  // Evita que os listeners do Firestore sejam criados sem auth válida (dados zerados).
  // NÃO reseta authReadyState para false caso já esteja pronto, prevenindo desmontagens
  // de tela que causavam recarregamentos cíclicos (ex.: página de Clientes para funcionários).
  useEffect(() => {
    let cancelled = false
    waitForAuthToken().then(() => { if (!cancelled) setAuthReadyState(true) })
    return () => { cancelled = true }
  }, [user?.id, user?.memberId, store?.id])

  // Wrapper para onLoggedIn (chamado pelo LoginPage): aguarda o Firebase Auth
  // estar com token de ID pronto antes de definir o usuário.
  const handleLoggedIn = async (nextUser) => {
    await ensureFreshToken() // renova o token anônimo do Firebase para auth válida no Firestore
    setUser(nextUser)
  }

  const billingInfo = React.useMemo(() => {
    return getSubscriptionBillingInfo(subscriptionState, ownerInvoices, store, user)
  }, [subscriptionState, ownerInvoices, store, user])

  const isExempt = !!billingInfo.isExempt
  const isOverdue = !isExempt && !!(store && user && (billingInfo.isBlocked || billingStatus === 'bloqueado' || billingStatus === 'em_atraso' || user.status === 'em_atraso'))
  const isInTolerance = !isExempt && !isOverdue && !!(store && user && (billingInfo.inTolerance || billingStatus === 'em_tolerancia'))

  // Sync Dark Mode with DOM and LocalStorage
  useEffect(() => {
    const root = document.documentElement
    
    // Persist preference
    if (darkMode) {
      localStorage.setItem('darkMode', '1')
    } else {
      localStorage.setItem('darkMode', '0')
    }

    // Apply visual class ONLY if not in Login or SelectStore pages
    // Login: (!user)
    // SelectStore: (user && !store)
    // PublicMode: (publicMode) - assume we want dark mode if enabled
    // Authenticated: (user && store) - assume we want dark mode if enabled
    
    const shouldApplyDark = darkMode && (!!store || publicMode)

    if (shouldApplyDark) {
      root.classList.add('dark')
    } else {
      root.classList.remove('dark')
    }
  }, [darkMode, store, publicMode])

  // Restaura sessão se ainda estiver dentro da janela de inatividade
  useEffect(() => {
    try {
      const raw = localStorage.getItem('session')
      if (!raw) return
      const { user: savedUser, store: savedStore, lastActivity, view: savedView, viewParams: savedViewParams } = JSON.parse(raw)
      const now = Date.now()
      if (savedUser && typeof lastActivity === 'number' && (now - lastActivity) < INACTIVITY_LIMIT_MS) {
        setUser(savedUser)
        setStore(savedStore || null)
        // Restaura a última página acessada para que um recarregamento (F5/HMR)
        // não devolva o usuário ao Início do nada.
        if (savedStore && typeof savedView === 'string' && savedView) {
          setView(savedView)
          setViewParams(savedViewParams && typeof savedViewParams === 'object' ? savedViewParams : {})
        }
      } else {
        localStorage.removeItem('session')
      }
    } catch {}
  }, [])

  // Sincroniza no localStorage sempre que usuário/loja/página mudarem.
  // NÃO remove a sessão quando `user` ainda é null (primeiro render), senão
  // apagaria a sessão antes de restaurá-la. O logout é quem limpa a sessão.
  useEffect(() => {
    if (!user) return
    const raw = localStorage.getItem('session')
    let sess = {}
    try { sess = raw ? JSON.parse(raw) : {} } catch {}
    try {
      localStorage.setItem('session', JSON.stringify({ ...sess, user, store, view, viewParams, lastActivity: Date.now() }))
    } catch {}
  }, [user, store, view, viewParams])

  // =========================================================================
  // VALIDAÇÃO DE ACESSO A LOJA (Segurança extra para funcionários)
  // Se for funcionário (memberId) e a loja selecionada NÃO estiver liberada
  // → reseta store=null (volta para SelectStorePage automaticamente)
  // FALLBACK DEFENSIVO: se storesAllAccess e storesAccess forem indefinidos
  // (membros legados pré-dating a feature de permissão por loja), trata-se
  // como acesso irrestrito para não bloquear cadastros antigos.
  // =========================================================================
  useEffect(() => {
    if (!user || !store) return
    if (!user.memberId) return // dono pode acessar qualquer loja sua
    // Fallback defensivo: membros sem storesAllAccess/storesAccess têm acesso total
    if (user.storesAllAccess === undefined && user.storesAccess === undefined) return
    const allAccess = user.storesAllAccess === true
    if (allAccess) return
    const allowedIds = Array.isArray(user.storesAccess) ? user.storesAccess : []
    const canAccess = allowedIds.includes(store.id)
    if (!canAccess) {
      console.warn(`[App] Acesso BLOQUEADO à loja ${store.id} para member ${user.memberId} (não está em storesAccess). Voltando para SelectStore.`)
      setStore(null)
      // Limpa a sessão também (não fica gravada a loja inválida)
      try {
        const raw = localStorage.getItem('session')
        let sess = raw ? JSON.parse(raw) : {}
        sess.store = null
        localStorage.setItem('session', JSON.stringify({ ...sess, lastActivity: Date.now() }))
      } catch {}
    }
  }, [user?.id, user?.memberId, user?.storesAllAccess, user?.storesAccess, store?.id])

  // Mantém loja atualizada em tempo real
  useEffect(() => {
    if (!store?.id) return
    const unsub = listenStore(store.id, (updated) => {
      setStore(prev => {
        if (!prev || !updated) return updated
        const relevant = (s) => {
          if (!s) return ''
          const { updatedAt, createdAt, ...rest } = s
          return JSON.stringify(stableSerialize(rest))
        }
        if (relevant(prev) === relevant(updated)) return prev
        return { ...prev, ...updated }
      })
    })
    return () => unsub()
  }, [store?.id])

  // Mantém dados do usuário atualizados em tempo real (permissões, etc)
  useEffect(() => {
    if (!user) return
    // Usa listenUser para ouvir mudanças no doc do usuário (dono ou membro)
    const unsub = listenUser(user, (updated) => {
      setUser(prev => {
        if (!prev || !updated) return updated
        // Ignora mudanças voláteis de presença (lastSeen, lastActivity, lastPresenceUpdate)
        // e timestamps do Firestore (updatedAt, createdAt) gravadas periodicamente.
        // Sem isso, o app inteiro e o componente de Clientes sofriam re-renders cíclicos.
        const relevant = (u) => {
          if (!u) return ''
          const {
            lastSeen,
            lastActivity,
            lastPresenceUpdate,
            updatedAt,
            createdAt,
            ...meaningful
          } = u
          return JSON.stringify(stableSerialize(meaningful))
        }
        if (relevant(prev) === relevant(updated)) return prev
        return { ...prev, ...updated }
      })
    })
    return () => unsub()
  }, [user?.id, user?.memberId]) // Recria listener apenas se mudar a identidade do usuário

  // Página inicial do funcionário (aplicada uma vez por login, após escolher a loja):
  //  1) Técnicos abrem direto na Área do técnico.
  //  2) Sem acesso ao Início → primeira página que ele realmente pode acessar.
  //  3) Caso contrário, mantém o Início.
  const landingRef = useRef(null)
  useEffect(() => {
    if (!user) { landingRef.current = null; return }
    if (isOwner) return
    if (!store) return
    const uid = user.memberId || user.id
    if (landingRef.current === uid) return // já definiu a página inicial deste login

    if (user.isTech && isPageAllowed(user, 'areaTecnico', store.sidebarPages)) {
      landingRef.current = uid
      if (view !== 'areaTecnico') setView('areaTecnico')
      return
    }
    if (!isPageAllowed(user, 'inicio', store.sidebarPages)) {
      landingRef.current = uid
      setView(getFirstAllowedPage(user, store.sidebarPages))
      return
    }
    landingRef.current = uid
  }, [user, isOwner, store, view])

  // Lembrete de fatura próxima ao vencimento (sempre ao entrar no app)
  useEffect(() => {
    const ownerId = user?.memberId ? user?.ownerId : user?.id
    if (!ownerId) return
    const stopSub = listenSubscription(ownerId, (sub) => {
      setSubscriptionState(sub || null)
    })
    const stopInv = listenInvoices(ownerId, (list) => {
      setOwnerInvoices(list || [])
    })
    return () => {
      stopSub && stopSub()
      stopInv && stopInv()
    }
  }, [user?.id, user?.memberId])

  // Verificação e geração automática de faturas de 30 dias ao entrar na loja (Item 7)
  useEffect(() => {
    if (!store?.id || !user) return
    const ownerId = user?.memberId ? user?.ownerId : user?.id
    if (!ownerId || isExempt) return
    // Sem assinatura carregada (ou sem plano/preço) não gera fatura:
    // subscriptionState começa null e isso criava fatura de R$ 0.
    if (!subscriptionState?.planId || !(Number(subscriptionState.price) > 0)) return
    ensureOwnerInvoices(ownerId, subscriptionState, store).catch((e) => {
      console.warn('Erro ao verificar faturas automáticas:', e)
    })
  }, [store?.id, user?.id, isExempt, subscriptionState])

  useEffect(() => {
    const status = isExempt ? 'ativo' : (subscriptionState ? computeStatusWithInvoices(subscriptionState, ownerInvoices, store) : 'ativo')
    setBillingStatus(status)
    setInvoiceReminderOpen(false)
    if (user) {
      const ownerId = user?.memberId ? user?.ownerId : user?.id
      if (ownerId) {
        if ((status === 'bloqueado' || status === 'em_atraso') && user.status !== 'em_atraso') {
          updateUser(ownerId, { status: 'em_atraso', active: true }).catch(() => {})
        } else if (status === 'ativo' && user.status === 'em_atraso') {
          updateUser(ownerId, { status: 'ativo', active: true }).catch(() => {})
        }
      }
    }
  }, [subscriptionState, ownerInvoices, user, isExempt, store])

  // Mostrar notificação de pagamento pendente sempre que entrar na loja e estiver no período de tolerância (Item 9)
  useEffect(() => {
    if (store && isInTolerance) {
      setToleranceNoticeOpen(true)
    } else {
      setToleranceNoticeOpen(false)
    }
  }, [store?.id, isInTolerance])

  // Bloqueio após passar o período de tolerância (Item 8)
  useEffect(() => {
    if (!store || !user) {
      setOverduePromptOpen(false)
      setOverdueRedirected(false)
      return
    }
    if (!isOverdue) {
      setOverduePromptOpen(false)
      setOverdueRedirected(false)
      return
    }
    if (!overdueRedirected) {
      setOverduePromptOpen(true)
    }
  }, [billingStatus, user?.status, store, user, isOverdue, overdueRedirected])

  useEffect(() => {
    if (isOverdue && overdueRedirected && view !== 'assinatura') {
      setView('assinatura')
      setViewParams({})
    }
  }, [isOverdue, overdueRedirected, view])

  // Tema escuro: restaura preferência e aplica classe global
  useEffect(() => {
    try {
      const saved = localStorage.getItem('darkMode')
      const enabled = saved === '1'
      setDarkMode(enabled)
      const root = document.documentElement
      if (enabled) root.classList.add('dark')
      else root.classList.remove('dark')
    } catch {}
  }, [])

  useEffect(() => {
    try {
      const rawPath = typeof window !== 'undefined' ? window.location.pathname : '/'
      
      // Check for OS tracking path
      const trackingMatch = rawPath.match(/^\/comprovantes\/ordem-servico\/(.+)$/)
      if (trackingMatch) {
        setPublicMode(true)
        setStore(null)
        setView('orderTracking')
        setViewParams({ id: trackingMatch[1] })
        return
      }

      // Check for Sale tracking path
      const saleMatch = rawPath.match(/^\/comprovantes\/venda\/(.+)$/)
      if (saleMatch) {
        setPublicMode(true)
        setStore(null)
        setView('saleTracking')
        setViewParams({ id: saleMatch[1] })
        return
      }

      const path = String(rawPath || '/').replace(/^\/+|\/+$/g, '')
      if (path) {
        setPublicMode(true)
        setStore(null)
        setLoadingStore(true)
        setView('publicCatalog')
        getStoreBySlug(path).then(found => {
          if (found) {
            setStore(found)
          }
        }).catch(()=>{})
        .finally(()=>setLoadingStore(false))
      }
    } catch {}
  }, [])



  // Monitora atividade do usuário e aplica logout após 60 min sem interação
  useEffect(() => {
    if (!user) return

    const markActivity = () => {
      try {
        const now = Date.now()

        // Grava a atividade no máximo a cada 10s. Antes, cada mousemove/scroll
        // fazia um read+write síncrono de todo o objeto da sessão no
        // localStorage — o que engasgava a página em telas pesadas (ex.: O.S.).
        const lastWrite = Number(sessionStorage.getItem('lastActivityWrite') || 0)
        if (now - lastWrite >= 10000) {
          sessionStorage.setItem('lastActivityWrite', String(now))
          const raw = localStorage.getItem('session')
          const sess = raw ? JSON.parse(raw) : {}
          sess.lastActivity = now
          if (user) sess.user = user
          if (store) sess.store = store
          localStorage.setItem('session', JSON.stringify(sess))
        }

        // Update presence (debounce 60s)
        const lastPresence = sessionStorage.getItem('lastPresenceUpdate')
        if (!lastPresence || now - Number(lastPresence) > 60000) {
           sessionStorage.setItem('lastPresenceUpdate', String(now))
           const isMember = !!user.memberId
           const uid = user.memberId || user.id
           updateUserPresence(uid, user.ownerId || user.id, isMember)
        }
      } catch {}
    }

    const events = ['mousemove','mousedown','keydown','touchstart','scroll']
    events.forEach(ev => document.addEventListener(ev, markActivity, { passive: true }))

    const interval = setInterval(() => {
      const raw = localStorage.getItem('session')
      let last = 0
      try {
        const sess = raw ? JSON.parse(raw) : {}
        last = sess.lastActivity || 0
      } catch {}
      if (Date.now() - last >= INACTIVITY_LIMIT_MS) {
        handleLogout()
      }
    }, 60 * 1000)

    return () => {
      events.forEach(ev => document.removeEventListener(ev, markActivity))
      clearInterval(interval)
    }
  }, [user, store])

  // Fluxo público (Catálogo ou Rastreamento de OS)
  if (publicMode) {
    if (view === 'orderTracking') {
      return <OrderTrackingPage orderId={viewParams.id} />
    }
    if (view === 'saleTracking') {
      return <OrderTrackingPage orderId={viewParams.id} isSale={true} />
    }
    return (
      <PublicCatalogPage storeId={store?.id} store={store} loading={loadingStore} />
    )
  }

  // Fluxo original: Login -> Selecionar Loja
  if (!user) {
    return <LoginPage onLoggedIn={handleLoggedIn} />
  }

  if (!store) {
    return <SelectStorePage user={user} onSelect={(s) => setStore(s)} />
  }

  // Aguarda o Firebase Auth restaurar a sessão antes de montar as telas que
  // criam listeners do Firestore (Início, etc). Evita o bug dos dados zerados.
  if (!authReadyState) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f7faf9] dark:bg-[#0b1320]">
        <div className="flex flex-col items-center gap-3">
          <div className="h-10 w-10 rounded-full border-4 border-green-600 border-t-transparent animate-spin" aria-hidden />
          <span className="text-sm text-gray-500 dark:text-gray-400">Carregando…</span>
        </div>
      </div>
    )
  }

  function onNavigate(next, params){
    if (isOverdue && next !== 'assinatura') return
    if (isOverdue && next === 'assinatura') {
      setOverdueRedirected(true)
      setOverduePromptOpen(false)
    }
    setView(next)
    setViewParams(params || {})
    setMobileSidebarOpen(false) // fecha sidebar no mobile ao navegar
  }

  function handleOpenNewSale() {
    if (isOverdue) return
    setView('vendas')
    setOpenNewSaleSignal(s => s + 1)
    setMobileSidebarOpen(false)
  }

  function handleLogout(){
    // Limpa estado de autenticação e volta ao login
    localStorage.removeItem('session')
    setStore(null)
    setUser(null)
    setView('inicio')
  }

  const headerUser = { name: `${user.name} — ${store?.name || ''}`.trim() }

  return (
    <div className="min-h-screen bg-[#f7faf9] dark:bg-[#0b1320] overflow-x-hidden">
      <div className="md:flex">
        {/* Sidebar desktop + drawer mobile */}
        <Sidebar
          onNavigate={onNavigate}
          active={view}
          onLogout={handleLogout}
          mobileOpen={mobileSidebarOpen}
          onMobileClose={() => setMobileSidebarOpen(false)}
          darkMode={darkMode}
          onOpenNewSale={handleOpenNewSale}
          user={user}
          allowedPages={store?.sidebarPages}
          locked={isOverdue}
        />
        {/* Overlay para mobile */}
        {mobileSidebarOpen ? (
          <div
            className="fixed inset-0 bg-black/40 md:hidden"
            aria-hidden="true"
            onClick={() => setMobileSidebarOpen(false)}
          />
        ) : null}

        <div className="flex-1 p-4 md:p-6 w-full max-w-full overflow-x-hidden md:ml-64">
          <Header
            user={headerUser}
            userData={user}
            storeData={store}
            title={labels[view] || 'Início'}
            onUserClick={() => setStore(null)}
            onStoreSelect={(s) => setStore(s)}
            onToggleChat={() => setChatOpen(v => !v)}
            onToggleCalculator={() => setCalculatorOpen(v => !v)}
            darkMode={darkMode}
            onToggleDarkMode={() => setDarkMode(v => !v)}
            chatUnreadCount={chatUnreadCount}
            chatOpen={chatOpen}
            calculatorOpen={calculatorOpen}
            mobileControls={{
              open: () => setMobileSidebarOpen(true),
              close: () => setMobileSidebarOpen(false),
              toggle: () => setMobileSidebarOpen(v => !v),
              isOpen: mobileSidebarOpen,
            }}
            rightAction={view==='os' ? (
              <button
                className="md:hidden h-9 px-3 rounded bg-green-600 text-white text-sm flex items-center gap-2 shadow-sm active:scale-[0.98]"
                onClick={() => setAddNewOrderSignal(s => s + 1)}
                aria-label="Nova OS"
                title="Nova OS"
              >
                <span>+ Nova</span>
              </button>
            ) : view==='areaTecnico' ? (
              <button
                className="md:hidden h-9 px-3 rounded bg-green-600 text-white text-sm flex items-center gap-2 shadow-sm active:scale-[0.98]"
                onClick={() => setAddNewOrderSignal(s => s + 1)}
                aria-label="Nova OS"
                title="Nova OS"
              >
                <span>+ Nova</span>
              </button>
            ) : view==='clientes' ? (
              <button
                className="md:hidden h-9 px-3 rounded bg-green-600 text-white text-sm flex items-center gap-2 shadow-sm active:scale-[0.98]"
                onClick={() => setAddNewClientSignal(s => s + 1)}
                aria-label="Novo cliente"
                title="Novo cliente"
              >
                <span>+ Novo</span>
              </button>
            ) : null}
          />

          {/* Banner de Aviso de Tolerância */}
          {isInTolerance && (
            <div className="mt-3 mb-1 rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 text-amber-900 dark:text-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
              <div className="flex items-center gap-2">
                <AlertTriangle size={16} className="text-amber-600 dark:text-amber-400 shrink-0" />
                <span>
                  <strong>Aviso de Pagamento:</strong> Sua fatura está pendente ({billingInfo.daysLeftInGrace > 0 ? `${billingInfo.daysLeftInGrace} dia(s) de tolerância restantes` : 'tolerância encerrando hoje'}). Regularize para evitar o bloqueio automático dos recursos da loja.
                </span>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('assinatura')}
                className="self-start sm:self-center px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs shrink-0 transition-colors shadow-xs"
              >
                Pagar Fatura
              </button>
            </div>
          )}

          <ErrorBoundary key={view}>
          {view === 'inicio' ? (
            <div className="mt-4 md:mt-6">
              <HomePage
                storeId={store?.id}
                user={user}
                onNavigate={onNavigate}
                onOpenSalesDay={(d) => { setSalesDayFilter(d); onNavigate('vendas') }}
              />
            </div>
          ) : view === 'comissoes' ? (
            <div className="mt-4 md:mt-6"><CommissionsPage storeId={store?.id} store={store} onNavigate={onNavigate} /></div>
          ) : view === 'vendas' ? (
            <div className="mt-4 md:mt-6"><SalesPage initialDayFilter={salesDayFilter} storeId={store?.id} store={store} user={user} openNewSaleSignal={openNewSaleSignal} /></div>
          ) : view === 'produtos' ? (
            <div className="mt-4 md:mt-6"><ProductsPage storeId={store?.id} addNewSignal={addNewSignal} user={user} /></div>
          ) : view === 'termos' ? (
            <div className="mt-4 md:mt-6"><TermsPage storeId={store?.id} user={user} /></div>
          ) : view === 'catalogo' ? (
            <div className="mt-4 md:mt-6"><CatalogPage storeId={store?.id} store={store} onNavigate={onNavigate} /></div>
          ) : view === 'catalogoPreview' ? (
            <div className="mt-4 md:mt-6"><CatalogPreviewPage storeId={store?.id} store={store} /></div>
          ) : view === 'os' ? (
            <div className="mt-4 md:mt-6"><ServiceOrdersPage storeId={store?.id} store={store} ownerId={user?.id} user={user} addNewSignal={addNewOrderSignal} viewParams={viewParams} setViewParams={setViewParams} /></div>
          ) : (view === 'areaTecnico' && (isOwner || user?.isTech)) ? (
            <div className="mt-4 md:mt-6"><ServiceOrdersPage storeId={store?.id} store={store} ownerId={user?.id} user={user} addNewSignal={addNewOrderSignal} viewParams={viewParams} setViewParams={setViewParams} techAreaMode /></div>
          ) : view === 'clientes' ? (
            <div className="mt-4 md:mt-6"><ClientsPage storeId={store?.id} addNewSignal={addNewClientSignal} user={user} /></div>
          ) : view === 'notas' ? (
            <div className="mt-4 md:mt-6"><FiscalNotesPage storeId={store?.id} store={store} onNavigate={onNavigate} /></div>
          ) : view === 'configuracoes' ? (
            <div className="mt-4 md:mt-6"><SettingsPage user={user} store={store} onNavigate={onNavigate} onLogout={handleLogout} darkMode={darkMode} onToggleDark={()=>setDarkMode(v=>!v)} /></div>
          ) : view === 'assinatura' ? (
            <div className="mt-4 md:mt-6"><SubscriptionPage user={user} store={store} onBack={isOverdue ? null : () => onNavigate('configuracoes')} /></div>
          ) : view === 'dadosEmpresa' ? (
            <div className="mt-4 md:mt-6"><CompanyPage storeId={store?.id} onBack={() => onNavigate('configuracoes')} /></div>
          ) : view === 'configuracoesFiscais' ? (
            <div className="mt-4 md:mt-6"><FiscalSettingsPage storeId={store?.id} store={store} user={user} onBack={() => onNavigate('configuracoes')} /></div>
          ) : view === 'taxas' ? (
            <div className="mt-4 md:mt-6"><AdditionalFeesPage storeId={store?.id} onBack={() => onNavigate('configuracoes')} /></div>
          ) : view === 'formasPagamento' ? (
            <div className="mt-4 md:mt-6"><PaymentMethodsPage storeId={store?.id} onBack={() => onNavigate('configuracoes')} /></div>
          ) : view === 'usuarios' ? (
            <div className="mt-4 md:mt-6"><UsersPage owner={user} /></div>
          ) : view === 'metas' ? (
            <div className="mt-4 md:mt-6"><GoalsPage storeId={store?.id} owner={user} viewParams={viewParams} /></div>
          ) : view === 'dadosUsuario' ? (
            <div className="mt-4 md:mt-6"><UserDataPage user={user} onBack={() => onNavigate('configuracoes')} /></div>
          ) : view === 'caixa' ? (
            <div className="mt-4 md:mt-6"><POSPage storeId={store?.id} user={user} onView={onNavigate} setViewParams={setViewParams} /></div>
          ) : view === 'cpagar' ? (
            <div className="mt-4 md:mt-6"><AccountsPayablePage storeId={store?.id} user={user} store={store} /></div>
          ) : view === 'creceber' ? (
            <div className="mt-4 md:mt-6"><AccountsReceivablePage storeId={store?.id} user={user} store={store} /></div>
          ) : view === 'estatisticas' ? (
            <div className="mt-4 md:mt-6"><StatisticsPage storeId={store?.id} user={user} /></div>
          ) : view === 'marketplace' || view.startsWith('marketplace-') ? (
            <div className="mt-4 md:mt-6"><MarketplacePage /></div>
          ) : (
            <div className="rounded-lg bg-white p-6 shadow mt-6">
              <p className="text-sm text-gray-600">Página em construção.</p>
            </div>
          )}
          </ErrorBoundary>
        </div>
      </div>
      {/* Modal de Notificação: Período de Tolerância (Item 9) */}
      {toleranceNoticeOpen && (
        <div className="fixed inset-0 z-[190] bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-gray-900 shadow-2xl overflow-hidden border border-amber-200 dark:border-amber-900/50">
            <div className="p-5 border-b border-amber-100 dark:border-amber-900/30 bg-amber-50 dark:bg-amber-950/30 flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                <AlertTriangle size={22} />
              </div>
              <div>
                <h3 className="text-lg font-bold text-gray-900 dark:text-white">Pagamento Pendente</h3>
                <p className="text-xs text-amber-700 dark:text-amber-300 font-medium">
                  Sua loja está no período de tolerância de pagamento
                </p>
              </div>
            </div>
            <div className="p-5 space-y-3 text-sm text-gray-700 dark:text-gray-300">
              <div className="rounded-xl bg-amber-50/60 dark:bg-amber-950/20 border border-amber-200/60 dark:border-amber-800/40 p-4">
                <div className="font-semibold text-gray-900 dark:text-white">
                  {billingInfo.daysLeftInGrace > 0
                    ? `Restam aproximadamente ${billingInfo.daysLeftInGrace} dia(s) de tolerância antes do bloqueio.`
                    : 'O período de tolerância está no último dia!'}
                </div>
                <div className="text-xs text-gray-600 dark:text-gray-400 mt-1.5 leading-relaxed">
                  Identificamos uma fatura de mensalidade com vencimento pendente. Seu acesso continua liberado temporariamente, mas para evitar o bloqueio automático dos recursos da loja ({store?.name}), realize o pagamento da fatura.
                </div>
              </div>
              {billingInfo.pendingInvoice && (
                <div className="flex items-center justify-between text-xs py-2 px-3 bg-gray-50 dark:bg-gray-800 rounded-lg">
                  <span className="text-gray-500 dark:text-gray-400">Valor da Fatura:</span>
                  <span className="font-bold text-gray-900 dark:text-white">
                    {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(billingInfo.pendingInvoice.amount || 0)}
                  </span>
                </div>
              )}
            </div>
            <div className="p-4 bg-gray-50 dark:bg-gray-800/50 border-t border-gray-100 dark:border-gray-800 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setToleranceNoticeOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
              >
                Continuar na Loja
              </button>
              <button
                type="button"
                onClick={() => {
                  setToleranceNoticeOpen(false)
                  onNavigate('assinatura')
                }}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 shadow-md shadow-amber-600/20 transition-all flex items-center gap-1.5"
              >
                <span>Pagar Fatura Agora</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Bloqueio por Tolerância Expirada (Item 8) */}
      {overduePromptOpen && (
        <div className="fixed inset-0 z-[200] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-gray-900 shadow-2xl overflow-hidden border border-red-200 dark:border-red-900/50">
            <div className="p-5 border-b border-red-100 dark:border-red-900/30 bg-red-50 dark:bg-red-950/30 flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-red-500/20 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
                <AlertTriangle size={22} />
              </div>
              <div>
                <h3 className="text-lg font-bold text-gray-900 dark:text-white">Loja Bloqueada por Atraso</h3>
                <p className="text-xs text-red-700 dark:text-red-300 font-medium">
                  O período de tolerância de pagamento expirou
                </p>
              </div>
            </div>
            <div className="p-5 space-y-3 text-sm text-gray-700 dark:text-gray-300">
              <div className="rounded-xl bg-red-50/60 dark:bg-red-950/20 border border-red-200/60 dark:border-red-800/40 p-4">
                <div className="font-semibold text-gray-900 dark:text-white">Acesso temporariamente bloqueado</div>
                <div className="text-xs text-gray-600 dark:text-gray-400 mt-1 leading-relaxed">
                  O prazo limite de tolerância para quitação da sua fatura expirou. Para desbloquear a loja e voltar a realizar vendas e cadastros, realize o pagamento da sua fatura pendente.
                </div>
              </div>
              <div className="flex items-center justify-between text-xs text-gray-500 dark:text-gray-400">
                <span>Loja bloqueada:</span>
                <span className="font-semibold text-gray-700 dark:text-gray-200">{store?.name || '—'}</span>
              </div>
            </div>
            <div className="p-4 bg-gray-50 dark:bg-gray-800/50 border-t border-gray-100 dark:border-gray-800 flex flex-col sm:flex-row gap-3 sm:justify-end">
              <button
                onClick={handleLogout}
                className="px-4 py-2 rounded-xl border border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800 font-semibold text-xs text-gray-700 dark:text-gray-300"
              >
                Sair
              </button>
              <button
                onClick={() => {
                  setOverduePromptOpen(false)
                  setOverdueRedirected(true)
                  setView('assinatura')
                  setViewParams({})
                }}
                className="px-5 py-2.5 rounded-xl font-bold text-xs text-white bg-red-600 hover:bg-red-700 shadow-lg shadow-red-600/20 transition-all"
              >
                Ir para Pagamento da Assinatura
              </button>
            </div>
          </div>
        </div>
      )}
      <Calculator open={calculatorOpen} onOpenChange={setCalculatorOpen} hideLauncher />
      {user && <ChatWidget user={user} open={chatOpen} onOpenChange={setChatOpen} hideLauncher onUnreadChange={setChatUnreadCount} />}
      {invoiceReminderOpen && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-md mx-4">
            <div className="p-5 border-b">
              <h3 className="text-lg font-semibold text-gray-800">Fatura próxima do vencimento</h3>
            </div>
            <div className="p-5 text-sm text-gray-700 space-y-2">
              <p>Sua assinatura está próxima do vencimento. Verifique suas opções de pagamento para evitar interrupções.</p>
            </div>
            <div className="p-4 border-t flex justify-end gap-3">
              <button
                onClick={() => setInvoiceReminderOpen(false)}
                className="px-4 py-2 rounded border"
              >
                Fechar
              </button>
              <button
                onClick={() => { setInvoiceReminderOpen(false); onNavigate('assinatura') }}
                className="px-4 py-2 rounded bg-blue-600 text-white hover:bg-blue-700"
              >
                Ver fatura
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
