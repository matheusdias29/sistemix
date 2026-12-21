import React, { useMemo, useState, useEffect, useRef } from 'react'
import { listenOrders, addOrder, updateOrder, deleteOrder } from '../services/orders'
import { recordStockMovement } from '../services/stockMovements'
import { listenProducts, updateProduct, getAllProducts, getProductById, syncUnifiedStockAcrossStores, adjustProductStockTransactionally } from '../services/products'
import { applyProductsPatchesToDiskCache, storageGet, storageSet } from '../lib/datacache'
import NewProductModal from './NewProductModal'
import { listenCategories } from '../services/categories'
import { listenSuppliers } from '../services/suppliers'
import NewClientModal from './NewClientModal'
import SelectClientModal from './SelectClientModal'
import { normalizeNameSearchable } from '../services/clients'
import SelectVariationModal from './SelectVariationModal'
import { PaymentMethodsModal, PaymentAmountModal, AboveAmountConfirmModal, PaymentRemainingModal, AfterAboveAdjustedModal } from './PaymentModals'
import { listenSubUsers, getOwner } from '../services/users'
import SalesDateFilterModal from './SalesDateFilterModal'
import SelectColumnsModal from './SelectColumnsModal'
import { listenCurrentCash, addCashTransaction, removeCashTransactionsByOrder } from '../services/cash'
import pixIcon from '../assets/pix.svg'
import { parseLocalDate, paymentsTotal, todayLocalKey } from '../lib/finance'
import SaveSpinner from './SaveSpinner'
import { getCleanItemName } from '../lib/productNameUtils'

const CLIENTS_CACHE_SCHEMA_VERSION = 3
const CLIENTS_CACHE_TTL_MS = 60 * 60 * 1000
const clientsCacheKey = (storeId, userId) =>
  `sistemix:clients:u${String(userId || 'anon')}:s${String(storeId || 'default')}`

const optimizeClient = (c) => ({
  id: c.id,
  name: c.name,
  code: c.code,
  reference: c.reference,
  phone: c.phone,
  phoneDigits: c.phoneDigits,
  cpf: c.cpf,
  cnpj: c.cnpj,
  cpfCnpj: c.cpfCnpj,
  email: c.email
})
import { listenStore, listenFees, updateStore } from '../services/stores'
import { listenServices, addService, updateService } from '../services/services'
import PrettyCheckbox from './PrettyCheckbox'
import ChooseFinalStatusModal from './ChooseFinalStatusModal'
import ShareOrderModal from './ShareOrderModal'
import ServiceOrderSettingsModal from './ServiceOrderSettingsModal'
import SelectChecklistModal from './SelectChecklistModal'
import ChecklistQuestionsModal from './ChecklistQuestionsModal'
import { useDarkMode } from '../hooks/useDarkMode'
import ServiceOrderPrintModal from './ServiceOrderPrintModal'
import { ref, uploadBytes, getDownloadURL, deleteObject } from 'firebase/storage'
import { storage } from '../lib/firebase'

const darkenColor = (hex, percent) => {
  let r = 0, g = 0, b = 0;
  if (!hex) return '#000000';
  if (hex.length === 4) {
    r = parseInt("0x" + hex[1] + hex[1]);
    g = parseInt("0x" + hex[2] + hex[2]);
    b = parseInt("0x" + hex[3] + hex[3]);
  } else if (hex.length === 7) {
    r = parseInt("0x" + hex[1] + hex[2]);
    g = parseInt("0x" + hex[3] + hex[4]);
    b = parseInt("0x" + hex[5] + hex[6]);
  } else {
    return hex;
  }
  r = Math.floor(r * (100 - percent) / 100);
  g = Math.floor(g * (100 - percent) / 100);
  b = Math.floor(b * (100 - percent) / 100);
  return "rgb(" + r + "," + g + "," + b + ")";
}

const lightenColor = (hex, percent) => {
  let r = 0, g = 0, b = 0;
  if (!hex) return '#ffffff';
  if (hex.length === 4) {
    r = parseInt("0x" + hex[1] + hex[1]);
    g = parseInt("0x" + hex[2] + hex[2]);
    b = parseInt("0x" + hex[3] + hex[3]);
  } else if (hex.length === 7) {
    r = parseInt("0x" + hex[1] + hex[2]);
    g = parseInt("0x" + hex[3] + hex[4]);
    b = parseInt("0x" + hex[5] + hex[6]);
  } else {
    return hex;
  }
  r = Math.min(255, Math.floor(r + (255 - r) * percent / 100));
  g = Math.min(255, Math.floor(g + (255 - g) * percent / 100));
  b = Math.min(255, Math.floor(b + (255 - b) * percent / 100));
  return "rgb(" + r + "," + g + "," + b + ")";
}

const getUnifiedProductStock = (product) => {
  if (!product) return 0
  const productStock = Number(product.stock ?? product.stockInitial)
  if (Number.isFinite(productStock)) return productStock

  const baseVariation = Array.isArray(product.variationsData) ? product.variationsData[0] : null
  const variationStock = Number(baseVariation?.stock ?? baseVariation?.stockInitial ?? 0)
  return Number.isFinite(variationStock) ? variationStock : 0
}

const DEFAULT_WARRANTY = `Garantia de produtos e serviços. 
90 dias para defeito de fabricação. 
Não cobre aparelho ou produto com sinais de humidade. 
Não cobre produto quebrado . 
Não cobre riscos na tela. 
Não cobre trincos na tela. 
Não cobre manchas ,listras trincos internos 
Ou externos na peça . 
Não cobre selo ou lacre rompido. 
Fica ciente que cliente em caso de defetio 
deve Retornar A empresa,No prazo estabelecido. 
Em caso de insatisfação cliente tem 7 dias 
Para pedir estorno... E a empresa não tem responsabilidade 
de colocar a peça velha no lugar, pois sao descartadas diariamente. 
Visando e focanda na qualidade! 
todos os produto são testados na loja antes da saída para o cliente da loja e testado junto ao cliente. 
Sendo assim cliente ciente e de acordo 
Com todos os termos acima, citado.`

const DEFAULT_STATUSES = [
  'Iniciado',
  'Finalizado',
  'Os Faturada Cliente Final',
  'Cancelado',
  'Serviço Aprovado Em Procedimento Com Tecnico',
  'Os Faturada Cliente lojista',
  'Serviço Realizado Pronto Na Gaveta',
  'Serviço Não Aprovado P/cliente Devolução Na Gaveta',
  'Garantia De Peça E Serviço Cliente lojista',
  'Devolução Cliente Lojista Já Na Gaveta',
  'Peça Para Troca E Devolução Ao Fornecedor',
  'Serviço Aguardando Peça Na Gaveta',
  'Devolução Cliente Final Já Na Gaveta',
  'Garantia De Peça E Serviço Cliente Final',
  'Serviço Não Realizado Devolução Na Gaveta',
  'Serviço Em Orçamento Com Tecnico',
  'Os Já Devolvida Ao Lojista - Sem Conserto',
  'Os Já Devolvido Ao Cliente Final - Sem Conserto',
  'Devolução Já Entregue Ao Cliente',
  'APARELHO LIBERADO AGUARDANDO PAGAMENTO'
]

export default function ServiceOrdersPage({ storeId, store, ownerId, user, addNewSignal, viewParams, setViewParams, techAreaMode = false }){
  const uid = user?.id || user?.uid || user?.memberId || 'anon'
  const isOwner = !user?.memberId
  const perms = user?.permissions || {}
  const isDark = useDarkMode()
  const [currentStore, setCurrentStore] = useState(store)
  const activeStore = currentStore || store

  const availableStatuses = useMemo(() => {
    if (activeStore?.serviceOrderSettings?.statuses?.length > 0) {
      return activeStore.serviceOrderSettings.statuses
        .filter(s => s.active !== false)
        .map(s => s.name)
    }
    return DEFAULT_STATUSES
  }, [activeStore])

  const statusColorMap = useMemo(() => {
    const map = {}
    if (activeStore?.serviceOrderSettings?.statuses?.length > 0) {
      activeStore.serviceOrderSettings.statuses.forEach(st => {
        if (st.color) map[st.name] = st.color
      })
    }
    return map
  }, [activeStore])

  useEffect(() => {
    if(storeId) {
      return listenStore(storeId, (s) => setCurrentStore(s))
    }
  }, [storeId])

  const [view, setView] = useState('list') // 'list' | 'new' | 'edit'
  const [listTab, setListTab] = useState('os') // 'os' | 'services'
  const [query, setQuery] = useState('')
  const [periodOpen, setPeriodOpen] = useState(false)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [dateFilterOpen, setDateFilterOpen] = useState(false)
  const [filterClient, setFilterClient] = useState('')
  const [filterTechnician, setFilterTechnician] = useState(() => (techAreaMode ? (user?.name || '') : ''))
  const [filterAttendant, setFilterAttendant] = useState('')
  const [filterStatuses, setFilterStatuses] = useState([])
  const [filterClientSelectOpen, setFilterClientSelectOpen] = useState(false)
  const [filterTechSelectOpen, setFilterTechSelectOpen] = useState(false)
  const [filterAttendantSelectOpen, setFilterAttendantSelectOpen] = useState(false)

  useEffect(() => {
    if (techAreaMode && listTab !== 'os') setListTab('os')
  }, [techAreaMode, listTab])

  // Alert Modal State
  const [alertModalOpen, setAlertModalOpen] = useState(false)
  const [optionsMenuOpen, setOptionsMenuOpen] = useState(false)
  const [exportingOS, setExportingOS] = useState(false)
  const [reportOpen, setReportOpen] = useState(false)
  const [reportType, setReportType] = useState('summary') // 'summary' | 'detailed'
  const reportContentRef = useRef(null)
  const [reportFormat, setReportFormat] = useState('A4')
  const [settingsModalOpen, setSettingsModalOpen] = useState(false)
  const [printSettingsOpen, setPrintSettingsOpen] = useState(false)
  const [alertMessage, setAlertMessage] = useState('')

  const DEFAULT_OS_PRINT_CONFIG = {
    company: {
      showLogo: true,
      showName: true,
      showCnpj: true,
      showEmail: true,
      showWhatsapp: true,
      showAddress: true,
    },
    order: {
      showTitle: true,
      showNumber: true,
      showDate: true,
      showAttendant: true,
      showTechnician: true,
    },
    client: {
      showSection: true,
      showName: true,
      showCode: true,
      showCpf: true,
      showCnpj: true,
      showPhone: true,
      showWhatsapp: true,
      showEmail: true,
      showCep: true,
      showAddress: true,
      showNumber: true,
      showComplement: true,
      showNeighborhood: true,
      showCity: true,
      showState: true,
      showIdentity: true,
      showStateRegistrationIndicator: true,
      showMotherName: true,
      showBirthDate: true,
      showNotes: true,
    },
    device: {
      showSection: true,
      showEquipment: true,
      showBrand: true,
      showModel: true,
      showSerial: true,
      showImei1: true,
      showImei2: true,
      showPassword: true,
      showProblem: true,
    },
    checklist: {
      showSection: true,
    },
    items: {
      showSection: true,
      showQty: true,
      showTotal: true,
      showUnitPrice: true,
      showProducts: true,
      showServices: true,
    },
    observations: {
      showSection: true,
    },
    totals: {
      showSection: true,
      showDiscount: true,
      showAddition: true,
      showTotal: true,
    },
    payments: {
      showSection: true,
    },
    signatures: {
      showClient: true,
    },
    warranty: {
      showSection: true,
    },
  }

  const deepMerge = (base, override) => {
    if (!override || typeof override !== 'object') return base
    const out = Array.isArray(base) ? [...base] : { ...base }
    for (const k of Object.keys(override)) {
      const bv = base?.[k]
      const ov = override[k]
      if (bv && typeof bv === 'object' && !Array.isArray(bv) && ov && typeof ov === 'object' && !Array.isArray(ov)) {
        out[k] = deepMerge(bv, ov)
      } else {
        out[k] = ov
      }
    }
    return out
  }

  const [osPrintConfig, setOsPrintConfig] = useState(DEFAULT_OS_PRINT_CONFIG)
  const [osPrintSaving, setOsPrintSaving] = useState(false)
  const [osPrintError, setOsPrintError] = useState('')

  useEffect(() => {
    if (!printSettingsOpen) return
    setOsPrintConfig(deepMerge(DEFAULT_OS_PRINT_CONFIG, activeStore?.serviceOrderPrintConfig || {}))
    setOsPrintError('')
  }, [printSettingsOpen, activeStore])

  const Toggle = ({ label, checked, onChange }) => (
    <div className="flex items-center justify-between">
      <span className="text-sm text-gray-700 dark:text-gray-300">{label}</span>
      <button
        type="button"
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${checked ? 'bg-green-500' : 'bg-gray-300 dark:bg-gray-600'}`}
      >
        <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${checked ? 'translate-x-4' : 'translate-x-1'}`} />
      </button>
    </div>
  )

  const showAlert = (msg) => {
    setAlertMessage(msg)
    setAlertModalOpen(true)
  }

  const [dateRange, setDateRange] = useState(() => {
    const now = new Date()
    return {
      label: 'Este Mês',
      start: new Date(now.getFullYear(), now.getMonth(), 1),
      end: new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999)
    }
  })

  const [orders, setOrders] = useState([])

  // Exportar TODAS as ordens de serviço da loja em .xlsx (Excel) — pedido MT 20/12.
  // Antes o item "Exportar serviços" só fechava o menu (botão morto).
  const handleExportOS = async () => {
    if (exportingOS) return
    setExportingOS(true)
    try {
      const XLSX = await import('xlsx')
      const onlyOS = (orders || []).filter(o => {
        if (o.type === 'sale') return false
        if (!o.type) {
          const s = (o.status || '').toLowerCase()
          if (['venda', 'pedido', 'condicional', 'orçamento', 'pago'].some(st => s === st)) return false
        }
        return true
      })
      const rows = [...onlyOS]
        .sort((a, b) => {
          const da = parseLocalDate(a.dateIn ?? a.createdAt)
          const db = parseLocalDate(b.dateIn ?? b.createdAt)
          return (da?.getTime() || 0) - (db?.getTime() || 0)
        })
        .map(o => {
          const valor = Number(o.total ?? o.valor ?? 0)
          const pago = paymentsTotal(o)
          return {
            'Número': o.number ?? '',
            'Cliente': o.client || '',
            'Marca': o.brand || '',
            'Modelo': o.model || '',
            'Defeito': o.problem || '',
            'Status': o.status || '',
            'Entrada': parseLocalDate(o.dateIn ?? o.createdAt),
            'Previsão': parseLocalDate(o.expectedDate),
            'Valor': valor,
            'Valor Pago': pago,
            'Valor Restante': Math.max(0, valor - pago),
            'Técnico': o.technician || '',
            'Atendente': o.attendant || o.attendantName || '',
            'Observações': o.observations || '',
          }
        })
      const ws = XLSX.utils.json_to_sheet(rows, { cellDates: true })
      ws['!cols'] = [
        { wch: 10 }, { wch: 28 }, { wch: 16 }, { wch: 22 }, { wch: 36 },
        { wch: 18 }, { wch: 13 }, { wch: 13 }, { wch: 14 }, { wch: 14 },
        { wch: 15 }, { wch: 20 }, { wch: 20 }, { wch: 36 },
      ]
      if (ws['!ref']) {
        const range = XLSX.utils.decode_range(ws['!ref'])
        for (let r = range.s.r + 1; r <= range.e.r; r++) {
          for (const c of [6, 7]) {
            const cell = ws[XLSX.utils.encode_cell({ r, c })]
            if (cell) cell.z = 'dd/mm/yyyy'
          }
          for (const c of [8, 9, 10]) {
            const cell = ws[XLSX.utils.encode_cell({ r, c })]
            if (cell) cell.z = '"R$" #,##0.00'
          }
        }
      }
      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, ws, 'Ordens de Serviço')
      XLSX.writeFile(wb, `ordens-de-servico-${todayLocalKey()}.xlsx`)
    } catch (error) {
      console.error(error)
      alert('Erro ao exportar as ordens de serviço.')
    } finally {
      setExportingOS(false)
    }
  }


  // Paginação
  const [page, setPage] = useState(1)
  const pageSize = 50

  // Carrega todas as ordens da loja (listenOrders cuida do realtime)
  useEffect(() => {
    if (!storeId) return
    const unsub = listenOrders(
      items => setOrders(items),
      storeId,
      10000
    )
    return () => unsub && unsub()
  }, [storeId])

  // Reset para página 1 quando filtros mudam
  useEffect(() => {
    setPage(1)
  }, [query, dateRange, filterClient, filterTechnician, filterAttendant, filterStatuses])

  // Abrir formulário Nova OS somente quando o sinal mudar (ignora montagem inicial)
  const initialAddSignal = useRef(addNewSignal)

  const toDate = (ts) => ts?.toDate?.() ? ts.toDate() : (ts ? new Date(ts) : null)
  const filtered = useMemo(() => {
    const normalize = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
    const onlyOS = orders.filter(o => {
      if (o.type === 'sale') return false
      if (!o.type) {
         const s = (o.status || '').toLowerCase()
         if (['venda', 'pedido', 'condicional', 'orçamento', 'pago'].some(st => s === st)) return false
      }
      return true
    })
    const q = query.trim().toLowerCase()
    let base = onlyOS
    if (techAreaMode) {
      const sel = normalize(user?.name)
      if (!sel) return []
      base = base.filter(o => {
        const t = normalize(o.technician)
        return t === sel || t.includes(sel)
      })
    }
    if (dateRange.start || dateRange.end) {
      base = base.filter(o => {
        const d = toDate(o.dateIn ?? o.createdAt)
        if (!d) return false
        if (dateRange.start && d < dateRange.start) return false
        if (dateRange.end && d > dateRange.end) return false
        return true
      })
    }
    if (filterClient) {
      const sel = normalize(filterClient)
      const selSearchable = normalizeNameSearchable(filterClient)
      base = base.filter(o => {
        const cNorm = normalize(o.client)
        const cSearchable = normalizeNameSearchable(o.client)
        return cNorm.includes(sel) || (selSearchable && cSearchable.includes(selSearchable))
      })
    }
    if (filterTechnician) {
      const sel = normalize(filterTechnician)
      base = base.filter(o => normalize(o.technician).includes(sel))
    }
    if (filterAttendant) {
      const sel = normalize(filterAttendant)
      base = base.filter(o => normalize(o.attendant).includes(sel))
    }
    if (Array.isArray(filterStatuses) && filterStatuses.length > 0) {
      const sels = filterStatuses.map(s => normalize(s))
      base = base.filter(o => {
        const os = normalize(o.status)
        return sels.some(s => os.includes(s))
      })
    }
    if(!q) return base
    const qSearchable = normalizeNameSearchable(q)
    return base.filter(o => {
      const idstr = String(o.id || '').toLowerCase()
      const client = String(o.client || '').toLowerCase()
      const clientSearchable = normalizeNameSearchable(o.client)
      const tech = String(o.technician || '').toLowerCase()
      const model = String(o.model || '').toLowerCase()
      const numDigits = String(o.number || '').replace(/\D/g, '')
      const qDigits = q.replace(/\D/g, '')
      const formattedNum = (() => {
        if (numDigits) {
          const n = parseInt(numDigits, 10)
          return `o.s:${String(n).padStart(4, '0')}`
        }
        const tail = String(o.id || '').slice(-4)
        return `o.s:${tail}`
      })().toLowerCase()
      return (
        idstr.includes(q) ||
        client.includes(q) ||
        (qSearchable && clientSearchable.includes(qSearchable)) ||
        tech.includes(q) ||
        model.includes(q) ||
        formattedNum.includes(q) ||
        (qDigits ? numDigits.includes(qDigits) : false)
      )
    })
  }, [orders, query, dateRange, filterClient, filterTechnician, filterAttendant, filterStatuses, techAreaMode, user?.name])

  const osRealizadas = useMemo(() => {
    const list = Array.isArray(filtered) ? filtered : []
    return list.filter(o => {
      const s = String(o.status || '').toLowerCase()
      if (!s) return false
      if (s.includes('cancelad')) return false
      if (s.includes('faturad')) return true
      if (s.includes('finaliz')) return true
      if (s.trim() === 'cliente final') return true
      if (s.trim() === 'cliente lojista') return true
      return false
    })
  }, [filtered])

  const totalFinalizadas = useMemo(() => {
    return osRealizadas.reduce((sum, o) => sum + Number(o.total ?? o.valor ?? 0), 0)
  }, [osRealizadas])
  const qtdFinalizadas = useMemo(() => {
    return osRealizadas.length
  }, [osRealizadas])
  const ticketMedio = useMemo(() => {
    return qtdFinalizadas > 0 ? (totalFinalizadas / qtdFinalizadas) : 0
  }, [qtdFinalizadas, totalFinalizadas])

  

  const osDefaultColumns = [
    { id: 'number', label: 'O.S.', width: '0.5fr', visible: true, align: 'left' },
    { id: 'client', label: 'Cliente', width: '2.5fr', visible: true, align: 'left' },
    { id: 'payment', label: 'Pgto.', width: '5.5rem', visible: true, align: 'center' },
    { id: 'attendant', label: 'Atendente', width: '1fr', visible: true, align: 'left' },
    { id: 'technician', label: 'Técnico', width: '1fr', visible: true, align: 'left' },
    { id: 'model', label: 'Modelo', width: '1fr', visible: true, align: 'left' },
    { id: 'updatedDate', label: 'Atualizado', width: '0.8fr', visible: true, align: 'left' },
    { id: 'updatedTime', label: 'Hora', width: '0.6fr', visible: true, align: 'left' },
    { id: 'updatedBy', label: 'Funcionário', width: '0.8fr', visible: true, align: 'left' },
    { id: 'value', label: 'Valor', width: '0.8fr', visible: true, align: 'right' },
    { id: 'status', label: 'Status', width: '1fr', visible: true, align: 'left' },
  ]
  const [osColumns, setOsColumns] = useState(osDefaultColumns)
  const [selectColumnsOpen, setSelectColumnsOpen] = useState(false)
  const [rowMenuOpenId, setRowMenuOpenId] = useState(null)
  const [rowMenuPos, setRowMenuPos] = useState({ left: 0, top: 0, bottom: 'auto' })
  const [statusTargetOrder, setStatusTargetOrder] = useState(null)
  const [printModalOpen, setPrintModalOpen] = useState(false)
  const [printTargetOrder, setPrintTargetOrder] = useState(null)
  // Estado do formulário Nova OS
  const [client, setClient] = useState('')
  const [clientSelectOpen, setClientSelectOpen] = useState(false)
  const [newClientOpen, setNewClientOpen] = useState(false)
  const [clientsAll, setClientsAll] = useState([])
  const [cachedClients, setCachedClients] = useState(null)
  const [cacheSyncing, setCacheSyncing] = useState(false)
  const [cacheLoadedFromDisk, setCacheLoadedFromDisk] = useState(null)
  const [cacheLastUpdate, setCacheLastUpdate] = useState(null)
  const cachingClientsRef = useRef(false)
  const clientCacheNonceRef = useRef(0)
  const [technician, setTechnician] = useState('')
  const [attendant, setAttendant] = useState('')
  const [subUsers, setSubUsers] = useState([])
  const [ownerUser, setOwnerUser] = useState(null)
  const members = useMemo(() => {
    const list = [...subUsers]
    if (ownerUser) {
      list.unshift({ ...ownerUser, isTech: true, isSeller: true })
    }
    return list
  }, [subUsers, ownerUser])
  const [techSelectOpen, setTechSelectOpen] = useState(false)
  const [attendantSelectOpen, setAttendantSelectOpen] = useState(false)
  const [dateIn, setDateIn] = useState('')
  const [expectedDate, setExpectedDate] = useState('')
  const [brand, setBrand] = useState('')
  const [model, setModel] = useState('')
  const [serialNumber, setSerialNumber] = useState('')
  const [imei1, setImei1] = useState('')
  const [imei2, setImei2] = useState('')
  const [equipment, setEquipment] = useState('')
  const [problem, setProblem] = useState('')
  const [receiptNotes, setReceiptNotes] = useState('')
  const [internalNotes, setInternalNotes] = useState('')
  const [observations, setObservations] = useState('')
  const [warrantyInfo, setWarrantyInfo] = useState(activeStore?.serviceOrderSettings?.warrantyText || DEFAULT_WARRANTY)
  const [saving, setSaving] = useState(false)
  const [unlockType, setUnlockType] = useState(null)
  const [unlockPattern, setUnlockPattern] = useState([])
  const [unlockPin, setUnlockPin] = useState('')
  const [unlockPassword, setUnlockPassword] = useState('')
  const [paymentInfo, setPaymentInfo] = useState([])
  const [checklistSelectOpen, setChecklistSelectOpen] = useState(false)
  const [selectedChecklist, setSelectedChecklist] = useState(null)
  const [checklistQuestionsOpen, setChecklistQuestionsOpen] = useState(false)
  const [checklistAnswers, setChecklistAnswers] = useState({})
  const [unlockTypeOpen, setUnlockTypeOpen] = useState(false)
  const [patternModalOpen, setPatternModalOpen] = useState(false)
  const [textUnlockOpen, setTextUnlockOpen] = useState(false)
  
  // Adicionais e Descontos
  const [discount, setDiscount] = useState('')
  const [addition, setAddition] = useState('')
  const [availableFees, setAvailableFees] = useState([])
  const [appliedFees, setAppliedFees] = useState([])
  const [feesModalOpen, setFeesModalOpen] = useState(false)
  
  useEffect(() => {
    if (!rowMenuOpenId) return
    const onScroll = () => setRowMenuOpenId(null)
    const onResize = () => setRowMenuOpenId(null)
    const onDocClick = () => setRowMenuOpenId(null)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onResize)
    document.addEventListener('click', onDocClick)
    return () => {
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onResize)
      document.removeEventListener('click', onDocClick)
    }
  }, [rowMenuOpenId])

  // Status da OS
  const [status, setStatus] = useState('Iniciado')
  const [chooseFinalStatusOpen, setChooseFinalStatusOpen] = useState(false)
  const [finalStatusTarget, setFinalStatusTarget] = useState(null)

  const paginatedOrders = useMemo(() => {
    const start = (page - 1) * pageSize
    return filtered.slice(start, start + pageSize)
  }, [filtered, page])

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))

  const Pagination = () => {
    if (totalPages <= 1) return null

    const renderPageNumbers = () => {
        const pages = []
        
        // Sempre mostra página 1
        pages.push(
            <button
                key={1}
                onClick={() => setPage(1)}
                className={`w-8 h-8 rounded-full text-sm font-medium transition-colors ${
                    page === 1 
                    ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' 
                    : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700'
                }`}
            >
                1
            </button>
        )

        // Lógica para intervalo intermediário
        let start = Math.max(2, page - 1)
        let end = Math.min(totalPages - 1, page + 1)
        
        // Ajuste para mostrar mais se estiver perto do início ou fim
        if (page <= 3) {
            end = Math.min(totalPages - 1, 4)
        }
        if (page >= totalPages - 2) {
            start = Math.max(2, totalPages - 3)
        }

        if (start > 2) {
            pages.push(<span key="dots1" className="text-gray-400 px-1">...</span>)
        }

        for (let i = start; i <= end; i++) {
            pages.push(
                <button
                    key={i}
                    onClick={() => setPage(i)}
                    className={`w-8 h-8 rounded-full text-sm font-medium transition-colors ${
                        page === i 
                        ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' 
                        : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700'
                    }`}
                >
                    {i}
                </button>
            )
        }

        if (end < totalPages - 1) {
            pages.push(<span key="dots2" className="text-gray-400 px-1">...</span>)
        }

        // Sempre mostra última página se > 1
        if (totalPages > 1) {
            pages.push(
                <button
                    key={totalPages}
                    onClick={() => setPage(totalPages)}
                    className={`w-8 h-8 rounded-full text-sm font-medium transition-colors ${
                        page === totalPages 
                        ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' 
                        : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700'
                    }`}
                >
                    {totalPages}
                </button>
            )
        }

        return pages
    }

    return (
        <div className="flex items-center justify-center gap-2 py-4">
            <button 
                onClick={() => setPage(p => Math.max(1, p - 1))}
                disabled={page === 1}
                className="p-2 text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 disabled:opacity-30"
            >
                &lt;
            </button>
            
            <div className="flex items-center gap-1">
                {renderPageNumbers()}
            </div>

            <button 
                onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                disabled={page === totalPages}
                className="p-2 text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 disabled:opacity-30"
            >
                &gt;
            </button>
        </div>
    )
  }

  useEffect(() => {
    setPage(1)
  }, [query, dateRange, filterClient, filterTechnician, filterAttendant, filterStatuses])
  const [statusModalOpen, setStatusModalOpen] = useState(false)
  const [shareModalOpen, setShareModalOpen] = useState(false)
  const [shareTargetOrder, setShareTargetOrder] = useState(null)
  // Produtos na OS e modais
  const [osProducts, setOsProducts] = useState([])
  const [originalOsProducts, setOriginalOsProducts] = useState([])
  const [osServices, setOsServices] = useState([])
  const [serviceSelectOpen, setServiceSelectOpen] = useState(false)
  const [addProdOpen, setAddProdOpen] = useState(false)
  const [editingProductIndex, setEditingProductIndex] = useState(null)
  const [prodSelectOpen, setProdSelectOpen] = useState(false)
  const [newProductOpen, setNewProductOpen] = useState(false)
  const [selectedProduct, setSelectedProduct] = useState(null)
  const [qtyInput, setQtyInput] = useState(1)
  const [priceInput, setPriceInput] = useState('0')
  const [productsAll, setProductsAll] = useState([])
  const [cachedProducts, setCachedProducts] = useState(null)
  const [isCaching, setIsCaching] = useState(false)
  const [servicesAll, setServicesAll] = useState([])
  const [categories, setCategories] = useState([])
  const [suppliers, setSuppliers] = useState([])
  // Estados para variações
  const [varSelectOpen, setVarSelectOpen] = useState(false)
  const [selectedVariation, setSelectedVariation] = useState(null)
  const [serviceModalOpen, setServiceModalOpen] = useState(false)
  const [serviceEditTarget, setServiceEditTarget] = useState(null)
// Edição
const [editingOrderId, setEditingOrderId] = useState(null)
const [editingOrderNumber, setEditingOrderNumber] = useState('')

const canView = isOwner || perms.serviceOrders?.view
const canCreate = isOwner || perms.serviceOrders?.create
const canEdit = editingOrderId ? (isOwner || perms.serviceOrders?.edit) : canCreate
const canDelete = isOwner || perms.serviceOrders?.delete
const canChangeStatus = isOwner || perms.serviceOrders?.changeStatus
const [osFiles, setOsFiles] = useState([])
const fileInputRef = useRef(null)
const [pendingImageFiles, setPendingImageFiles] = useState([])
const skipNextProductPriceAutofillRef = useRef(false)
const canChangeValues = isOwner || perms.serviceOrders?.changeValues
const canCreateService = isOwner || perms.services?.create
const canEditService = isOwner || perms.services?.edit
  useEffect(()=>{
    if (skipNextProductPriceAutofillRef.current) {
      skipNextProductPriceAutofillRef.current = false
      return
    }
    if(selectedProduct){
      let base = selectedProduct.salePrice ?? selectedProduct.priceMin ?? 0
      if(selectedVariation){
        base = selectedVariation.promoPrice ?? selectedVariation.salePrice ?? base
      }
      setPriceInput(String(base))
    }
  }, [selectedProduct, selectedVariation])

  useEffect(() => {
    if (ownerId) {
      getOwner(ownerId).then(u => setOwnerUser(u))
    } else {
      setOwnerUser(null)
    }
  }, [ownerId])

  useEffect(() => {
    const unsubP = listenProducts(items => setProductsAll(items), storeId)
    const unsubSv = listenServices(items => setServicesAll(items), storeId)
    const unsubC = listenCategories(items => setCategories(items), storeId)
    const unsubS = listenSuppliers(items => setSuppliers(items), storeId)
    let unsubMembers
    if (ownerId) {
      unsubMembers = listenSubUsers(ownerId, (list) => setSubUsers(list.filter(u => (u.active ?? true))))
    }
    const unsubFees = listenFees(storeId, (rows) => {
      setAvailableFees(rows.filter(r => r.active))
    })
    return () => { unsubP && unsubP(); unsubSv && unsubSv(); unsubC && unsubC(); unsubS && unsubS(); unsubMembers && unsubMembers(); unsubFees && unsubFees() }
  }, [storeId, ownerId])

  // listenProducts (no useEffect acima) já carrega todos os produtos da loja em
  // tempo real. O getAllProducts aqui era um download duplicado e pesado
  // (paginação de 1000/1000) que atrasava o carregamento inicial sem trazer
  // benefício: todos os usos de cachedProducts já fazem fallback para productsAll (||).
  // Mantido apenas o estado para não quebrar referências; fica null.

  const totalProductsAgg = useMemo(() => {
    return osProducts.reduce((s, p) => s + ((parseFloat(p.price)||0) * (parseFloat(p.quantity)||0)), 0)
  }, [osProducts])
  const pendingReservedProducts = useMemo(() => {
    const keyOf = (it) => `${String(it.productId || '').trim()}_${String(it.variationName || '').trim()}`
    const sumMap = (list) => {
      const map = new Map()
      const items = Array.isArray(list) ? list : []
      for (const it of items) {
        const k = keyOf(it)
        const qty = Math.max(0, parseFloat(it.quantity) || 0)
        map.set(k, (map.get(k) || 0) + qty)
      }
      return map
    }
    const curMap = sumMap(osProducts)
    const origMap = sumMap(originalOsProducts)

    const out = []
    for (const [k, curQty] of curMap.entries()) {
      const [productId, variationName] = String(k).split('_')
      const origQty = origMap.get(k) || 0
      const delta = Math.max(0, Number(curQty) - Number(origQty))
      if (delta > 0) {
        out.push({
          productId,
          variationName: variationName ? variationName : null,
          quantity: delta
        })
      }
    }
    return out
  }, [osProducts, originalOsProducts])
  const totalServicesAgg = useMemo(() => {
    return osServices.reduce((s, sv) => s + ((parseFloat(sv.price)||0) * (parseFloat(sv.quantity)||0)), 0)
  }, [osServices])

  const totalFeesAgg = useMemo(() => {
    const base = totalProductsAgg + totalServicesAgg
    return appliedFees.reduce((acc, f) => {
      if (f.type === 'percent') return acc + (base * (Number(f.value || 0) / 100))
      return acc + Number(f.value || 0)
    }, 0)
  }, [totalProductsAgg, totalServicesAgg, appliedFees])

  const [osPayments, setOsPayments] = useState([])
  const [payMethodsOpen, setPayMethodsOpen] = useState(false)
  const [payAmountOpen, setPayAmountOpen] = useState(false)
  const [selectedPayMethod, setSelectedPayMethod] = useState(null)
  const [payAmountInput, setPayAmountInput] = useState('')
  const [payError, setPayError] = useState('')
  const [payAboveConfirmOpen, setPayAboveConfirmOpen] = useState(false)
  const [afterAboveAdjustedOpen, setAfterAboveAdjustedOpen] = useState(false)
  const [remainingInfoOpen, setRemainingInfoOpen] = useState(false)
  const [remainingSnapshot, setRemainingSnapshot] = useState(0)
  const [currentCash, setCurrentCash] = useState(null)
  const [cashTargetOrder, setCashTargetOrder] = useState(null)
  const printAfterSaveRef = useRef(false)

  const totalPaidAgg = useMemo(() => {
    return osPayments.reduce((s, p) => {
      // Se for valor negativo ou vale, somamos o valor absoluto para abater da dívida
      if (p.methodCode === 'valor_negativo' || p.methodCode === 'vale') return s + Math.abs(parseFloat(p.amount) || 0)
      return s + (parseFloat(p.amount)||0)
    }, 0)
  }, [osPayments])
  const formTotalOS = useMemo(() => {
    return Math.max(0, (parseFloat(totalProductsAgg)||0) + (parseFloat(totalServicesAgg)||0) + (parseFloat(totalFeesAgg)||0) + (parseFloat(addition||0)) - (parseFloat(discount||0)))
  }, [totalProductsAgg, totalServicesAgg, totalFeesAgg, addition, discount])

  const remainingToPay = useMemo(() => {
    const r = formTotalOS - (parseFloat(totalPaidAgg)||0)
    return r > 0 ? r : 0
  }, [formTotalOS, totalPaidAgg])
  const osLaunchRemaining = useMemo(() => {
    if (!cashTargetOrder) return remainingToPay
    const total = Number(
      cashTargetOrder.total ??
      cashTargetOrder.totalProducts ??
      cashTargetOrder.valor ??
      (Array.isArray(cashTargetOrder.products)
        ? cashTargetOrder.products.reduce((s,p)=> s + ((parseFloat(p.price)||0)*(parseFloat(p.quantity)||0)), 0)
        : 0)
    ) || 0
    const paid = osPayments.reduce((s,p)=> {
      // Se for valor negativo ou vale, somamos o valor absoluto para abater da dívida (subtrair do total a pagar)
      if (p.methodCode === 'valor_negativo' || p.methodCode === 'vale') return s + Math.abs(parseFloat(p.amount) || 0)
      return s + (parseFloat(p.amount)||0)
    }, 0)
    return Math.max(0, total - paid)
  }, [cashTargetOrder, osPayments, remainingToPay])

  const techniciansList = useMemo(() => {
    return members.filter(u => (u.isTech ?? false) || /t[eé]cnico/i.test(String(u.name||'')))
  }, [members])
  const attendantsList = useMemo(() => {
    const role = (u) => String(u.role || '').toLowerCase()
    return members.filter(u => (u.isSeller ?? false) || /atendente|vendedor/i.test(String(u.name||'')) || role(u).includes('attendant') || role(u).includes('seller'))
  }, [members])

  const resetForm = () => {
    setClient(''); 
    
    // Auto-preenchimento para novo usuário
    const isTech = !!user?.isTech
    const isSeller = !!user?.isSeller || !user?.memberId // Dono ou vendedor
    
    setTechnician(isTech ? (user?.name || '') : ''); 
    setAttendant(isSeller ? (user?.name || '') : ''); 

    setDateIn(''); setExpectedDate(''); setBrand(''); setModel(''); setSerialNumber(''); setImei1(''); setImei2(''); setEquipment(''); setProblem(''); setReceiptNotes(''); setInternalNotes(''); setObservations(''); setWarrantyInfo(activeStore?.serviceOrderSettings?.warrantyText || DEFAULT_WARRANTY)
    setOsProducts([])
    setOriginalOsProducts([])
    setOsServices([])
    setOsPayments([])
    setPaymentInfo([])
    setDiscount(''); setAddition('')
    setAppliedFees([])
    setEditingOrderId(null)
    setEditingOrderNumber('')
    setEditingProductIndex(null)
    setAddProdOpen(false)
    setSelectedProduct(null)
    setSelectedVariation(null)
    setQtyInput(1)
    setPriceInput('0')
    setStatus('Iniciado')
    setUnlockType(null); setUnlockPattern([]); setUnlockPin(''); setUnlockPassword('')
    setSelectedChecklist(null); setChecklistAnswers({})
  }

  useEffect(() => {
    // Ignora o primeiro render para não abrir automaticamente ao acessar a página
    if (initialAddSignal.current === addNewSignal) return
    resetForm()
    setView('new')
    initialAddSignal.current = addNewSignal
  }, [addNewSignal])

  const toInputDateTime = (v) => {
    if (!v) return ''
    const d = v?.seconds ? new Date(v.seconds * 1000) : new Date(v)
    const pad = (n) => String(n).padStart(2, '0')
    const yyyy = d.getFullYear()
    const mm = pad(d.getMonth() + 1)
    const dd = pad(d.getDate())
    const hh = pad(d.getHours())
    const mi = pad(d.getMinutes())
    return `${yyyy}-${mm}-${dd}T${hh}:${mi}`
  }

  const openEdit = (o) => {
    setClient(o.client || '')
    setTechnician(o.technician || '')
    setAttendant(o.attendant || '')
    setDateIn(toInputDateTime(o.dateIn) || '')
    setExpectedDate(toInputDateTime(o.expectedDate) || '')
    setBrand(o.brand || '')
    setModel(o.model || '')
    setSerialNumber(o.serialNumber || '')
    setImei1(o.imei1 || '')
    setImei2(o.imei2 || '')
    setEquipment(o.equipment || '')
    setProblem(o.problem || '')
    setReceiptNotes(o.receiptNotes || '')
    setInternalNotes(o.internalNotes || '')
    setObservations(o.observations || '')
    setWarrantyInfo(o.warrantyInfo || activeStore?.serviceOrderSettings?.warrantyText || DEFAULT_WARRANTY)
    setOsProducts(Array.isArray(o.products) ? o.products : [])
    setOriginalOsProducts(Array.isArray(o.products) ? o.products : [])
    setOsServices(Array.isArray(o.services) ? o.services : [])
    setOsPayments(Array.isArray(o.payments) ? o.payments : [])
    setPaymentInfo(Array.isArray(o.paymentInfo) ? o.paymentInfo : (o.paymentInfo ? [o.paymentInfo] : []))
    setDiscount(o.discount ? String(o.discount) : '')
    setAddition(o.addition ? String(o.addition) : '')
    setAppliedFees(Array.isArray(o.feesApplied) ? o.feesApplied : [])
    setEditingOrderId(o.id)
    setEditingOrderNumber(o.number || o.id)
    setStatus(o.status || 'Iniciado')
    setOsFiles(Array.isArray(o.files) ? o.files : [])
    const pw = o.password
    if (pw && typeof pw === 'object') {
      setUnlockType(pw.type || null)
      setUnlockPattern(Array.isArray(pw.pattern) ? pw.pattern : [])
      setUnlockPin(pw.type==='pin' ? (pw.value||'') : '')
      setUnlockPassword(pw.type==='password' ? (pw.value||'') : '')
    } else {
      setUnlockType(null); setUnlockPattern([]); setUnlockPin(''); setUnlockPassword('')
    }
    if (o.checklist) {
      setSelectedChecklist({ id: o.checklist.id, name: o.checklist.name, questions: o.checklist.questions || [] })
      const answers = {}
      ;(o.checklist.questions || []).forEach(q => {
        if (q.checked) answers[q.id] = true
      })
      setChecklistAnswers(answers)
    } else {
      setSelectedChecklist(null); setChecklistAnswers({})
    }
    setView('edit')
  }

  useEffect(() => {
    if (viewParams && viewParams.id && viewParams.type === 'os' && orders.length > 0) {
      const order = orders.find(o => o.id === viewParams.id)
      if (order) {
        openEdit(order)
        if (setViewParams) setViewParams({})
      }
    }
  }, [viewParams, orders])
  
  useEffect(() => {
    const unsub = listenCurrentCash(storeId, (c)=>setCurrentCash(c))
    return () => unsub && unsub()
  }, [storeId])

  const handleSave = async (customStatus = null, paymentsOverride = null) => {
    if (saving) return
    if (editingOrderId) {
      if (isOrderLocked) {
        showAlert('Esta O.S. está faturada/finalizada e não pode ser alterada. Para editar, antes cancele o faturamento / movimento de caixa dessa O.S.')
        return
      }
      if (!isOwner && !perms.serviceOrders?.edit) {
        alert('Sem permissão para editar ordens de serviço.')
        return
      }
    } else {
      if (!isOwner && !perms.serviceOrders?.create) {
        alert('Sem permissão para criar ordens de serviço.')
        return
      }
    }
    setSaving(true)
    try {
      // Calculate Commission
      const commSettings = store?.commissionsSettings || {}
      const osTechnicianPercent = Number(commSettings.osTechnicianPercent || 0)
      const osAttendantPercent = Number(commSettings.osAttendantPercent || 0)

      const totalOS = formTotalOS
      const technicianValue = osTechnicianPercent > 0 ? (totalOS * (osTechnicianPercent / 100)) : 0
      const attendantValue = osAttendantPercent > 0 ? (totalOS * (osAttendantPercent / 100)) : 0

      const statusToUse = customStatus || status || 'Iniciado'
      const paymentsToUse = paymentsOverride || osPayments
      const isStatusBilled = String(statusToUse).toLowerCase().includes('faturad') || String(statusToUse).toLowerCase().includes('finaliz')
      const cashLaunchedToUse = isStatusBilled && Boolean(currentCash?.id)
      const cashLaunchCashIdToUse = cashLaunchedToUse ? currentCash.id : null

      const basePayload = {
        type: 'service_order',
        client,
        technician,
        attendant,
        commissions: {
          osTechnicianPercent,
          osTechnicianValue: technicianValue,
          osAttendantPercent,
          osAttendantValue: attendantValue
        },
        dateIn: dateIn ? parseLocalDate(dateIn) : null,
        expectedDate: expectedDate ? parseLocalDate(expectedDate) : null,
        brand,
        model,
        imei1,
        imei2,
        serialNumber,
        equipment,
        problem,
        receiptNotes,
        internalNotes,
        observations,
        warrantyInfo,
        services: osServices,
        products: osProducts,
        totalServices: totalServicesAgg,
        totalProducts: totalProductsAgg,
        feesApplied: appliedFees,
        discount: parseFloat(discount || 0),
        addition: parseFloat(addition || 0),
        total: totalOS,
        valor: totalOS,
        payments: paymentsToUse,
        paymentInfo,
        cashLaunched: cashLaunchedToUse,
        cashLaunchCashId: cashLaunchCashIdToUse,
        password: unlockType === 'pattern' 
          ? { type: 'pattern', pattern: unlockPattern }
          : unlockType === 'pin'
          ? { type: 'pin', value: unlockPin }
          : unlockType === 'password'
          ? { type: 'password', value: unlockPassword }
          : '',
        checklist: selectedChecklist ? {
          id: selectedChecklist.id,
          name: selectedChecklist.name,
          questions: (selectedChecklist.questions||[]).map(q => ({
            id: q.id,
            text: q.text,
            checked: !!checklistAnswers[q.id]
          }))
        } : null,
        files: Array.isArray(osFiles) ? osFiles.filter(f => !f.preview) : [],
        // Status escolhido no faturamento (customStatus), não o estado antigo:
        // gravar `status` fazia OS faturada nascer "Iniciado" e sumir do DRE/caixa.
        status: statusToUse,
        updatedAt: new Date(),
        updatedBy: user?.name || attendant || 'Sistema'
      }

      const productCache = new Map()
      const resolveProduct = async (productId) => {
        const id = String(productId || '').trim()
        if (!id) return null
        if (productCache.has(id)) return productCache.get(id)
        const mem =
          (productsAll || []).find(pr => pr.id === id) ||
          (cachedProducts || []).find(pr => pr.id === id)
        if (mem) {
          productCache.set(id, mem)
          return mem
        }
        const fetched = await getProductById(id).catch(() => null)
        if (fetched) productCache.set(id, fetched)
        return fetched
      }

      if (editingOrderId) {
        const originalOrder = orders.find(o => o.id === editingOrderId)
        if (Array.isArray(originalOsProducts)) {
          const keyOf = (it) => `${String(it.productId || '').trim()}_${String(it.variationName || '').trim()}`
          const sumMap = (list) => {
            const m = new Map()
            const items = Array.isArray(list) ? list : []
            for (const it of items) {
              const k = keyOf(it)
              const qty = Math.max(0, parseFloat(it.quantity) || 0)
              if (qty <= 0) continue
              m.set(k, (m.get(k) || 0) + qty)
            }
            return m
          }

          const origMap = sumMap(originalOsProducts)
          const newMap = sumMap(osProducts)

          const totalsByProduct = (map) => {
            const totals = new Map()
            for (const [k, qty] of map.entries()) {
              const [pid] = String(k).split('_')
              totals.set(pid, (totals.get(pid) || 0) + Number(qty || 0))
            }
            return totals
          }

          const origTotals = totalsByProduct(origMap)
          const newTotals = totalsByProduct(newMap)
          const affectedProducts = new Set([...origTotals.keys(), ...newTotals.keys()])
          const formattedNumber = (() => {
            if (originalOrder?.number) {
              const digits = String(originalOrder.number).replace(/\D/g, '')
              const n = parseInt(digits, 10)
              return `O.S:${String(n).padStart(4, '0')}`
            }
            return `O.S:${String(editingOrderId).slice(-4)}`
          })()

          for (const productId of affectedProducts) {
            const originalQty = Number(origTotals.get(productId) || 0)
            const newQty = Number(newTotals.get(productId) || 0)
            const delta = newQty - originalQty
            if (delta === 0) continue

            const p = await resolveProduct(productId)
            if (!p) continue

            let adjustResult = null
            try {
              // delta > 0 = usuário ADICIONOU quantidade na OS (tirar mais estoque)
              // delta < 0 = usuário REMOVEU quantidade na OS (devolver ao estoque)
              // Ambos sem race condition: sempre via runTransaction no servidor REAL.
              const txDelta = -delta
              adjustResult = await adjustProductStockTransactionally(p.id, txDelta)
            } catch (txErr) {
              console.error('Erro transação OS edição estoque produto', p.id, txErr)
              try {
                // Fallback compat (getDoc + update fora transaction):
                const fb = (await getProductById(p.id).catch(() => null)) || p
                const cur = Number(fb.stock ?? fb.stockInitial ?? 0)
                const type = -delta > 0 ? 'out' : 'in'
                const movedQty = Math.abs(delta)
                const next = type === 'in' ? (cur + movedQty) : Math.max(0, cur - movedQty)
                let updateData = { stock: next }
                if (Array.isArray(fb.variationsData) && fb.variationsData.length > 0) {
                  updateData.variationsData = fb.variationsData.map(v => ({ ...v, stock: next }))
                }
                await updateProduct(fb.id, updateData)
                await syncUnifiedStockAcrossStores(fb, storeId, updateData)
              } catch (fallbackErr) { console.error('Fallback edição OS falhou:', fallbackErr) }
            }

            const type = delta > 0 ? 'out' : 'in'
            const movedQty = Math.abs(delta)
            const patch = adjustResult?.patch
            if (patch) {
              try { await syncUnifiedStockAcrossStores(p, storeId, patch) } catch (e) { console.warn('syncUnified OS edit falhou (nao-fatal):', e) }
              applyProductsPatchesToDiskCache(storeId, uid, [{ productId: p.id, patch }]).catch(() => {})
            }

            await recordStockMovement({
              storeId,
              productId: p.id,
              productName: p.name,
              type,
              quantity: movedQty,
              reason: 'service_order',
              referenceId: editingOrderId,
              referenceNumber: formattedNumber,
              description: type === 'in'
                ? `Remoção de item na edição da OS ${originalOrder?.number || editingOrderId}`
                : `Adição de item na edição da OS ${originalOrder?.number || editingOrderId}`,
              userId: ownerId
            })
          }
        }
        await updateOrder(editingOrderId, basePayload)
        const shouldPrint = printAfterSaveRef.current
        printAfterSaveRef.current = false
        const savedOrder = { id: editingOrderId, number: editingOrderNumber, ...basePayload }
        resetForm()
        setView('list')
        if (shouldPrint) {
          setPrintTargetOrder(savedOrder)
          setPrintModalOpen(true)
        }
        return
      } else {
        const { id: newOsId, number: newOsNumber } = await addOrder({ ...basePayload }, storeId)
        const formattedNumber = (() => {
          const digits = String(newOsNumber).replace(/\D/g, '')
          const n = parseInt(digits, 10)
          return `O.S:${String(n).padStart(4, '0')}`
        })()

        if (pendingImageFiles.length > 0) {
          const list = []
          for (const f of pendingImageFiles) {
            if (!f || !String(f.type||'').startsWith('image/')) continue
            const path = `stores/${storeId}/orders/${newOsId}/${Date.now()}_${Math.random().toString(36).slice(2)}_${f.name}`
            const r = ref(storage, path)
            await uploadBytes(r, f)
            const url = await getDownloadURL(r)
            list.push({ url, name: f.name, type: f.type, size: f.size, uploadedAt: new Date() })
          }
          await updateOrder(newOsId, { files: list })
          setOsFiles(list)
          setPendingImageFiles([])
        }
        const items = Array.isArray(osProducts) ? osProducts : []
        
        // Agrupar por produto (e, internamente, por variação) para descontar corretamente mesmo com linhas duplicadas
        const byProduct = new Map()
        for (const it of items) {
          const pid = it.productId
          const qty = Math.max(0, parseFloat(it.quantity) || 0)
          const vname = String(it.variationName || '').trim()
          if (!byProduct.has(pid)) byProduct.set(pid, [])
          byProduct.get(pid).push({ vname, qty, name: it.name })
        }

        for (const [productId, entries] of byProduct.entries()) {
          const p = await resolveProduct(productId)
          if (!p) continue

          const totalQty = entries.reduce((s, e) => s + e.qty, 0)
          if (totalQty > 0) {
            let adjustResult = null
            try {
              adjustResult = await adjustProductStockTransactionally(p.id, -totalQty)
            } catch (txErr) {
              console.error('Erro transação OS nova baixa estoque produto', p.id, txErr)
              try {
                const fb = (await getProductById(p.id).catch(() => null)) || p
                const cur = Number(fb.stock ?? 0)
                const next = Math.max(0, cur - totalQty)
                let updateData = { stock: next }
                if (Array.isArray(fb.variationsData) && fb.variationsData.length > 0) {
                  updateData.variationsData = fb.variationsData.map(v => ({ ...v, stock: next }))
                }
                await updateProduct(fb.id, updateData)
                await syncUnifiedStockAcrossStores(fb, storeId, updateData)
              } catch (fallbackErr) { console.error('Fallback OS nova falhou:', fallbackErr) }
            }

            const patch = adjustResult?.patch
            if (patch) {
              try { await syncUnifiedStockAcrossStores(p, storeId, patch) } catch (e) { console.warn('syncUnified OS nova falhou (nao-fatal):', e) }
              applyProductsPatchesToDiskCache(storeId, uid, [{ productId: p.id, patch }]).catch(() => {})
            }

            await recordStockMovement({
              storeId,
              productId: p.id,
              productName: p.name,
              type: 'out',
              quantity: totalQty,
              reason: 'service_order',
              referenceId: newOsId,
              referenceNumber: formattedNumber,
              description: `OS para ${client}`,
              userId: ownerId,
              userName: attendant
            })
          }
        }
        const shouldPrint = printAfterSaveRef.current
        printAfterSaveRef.current = false
        const savedOrder = { id: newOsId, number: newOsNumber, ...basePayload }
        resetForm()
        setView('list')
        if (shouldPrint) {
          setPrintTargetOrder(savedOrder)
          setPrintModalOpen(true)
        }
      }
    } catch (e) {
      console.error('Erro ao salvar OS', e)
      alert('Erro ao salvar OS. Verifique o console.')
    } finally {
      setSaving(false)
    }
  }

  const handleSaveAttempt = (shouldPrint = false) => {
    printAfterSaveRef.current = shouldPrint
    const promptPayment = !editingOrderId && activeStore?.serviceOrderSettings?.promptPaymentOnCreate
    if (promptPayment && formTotalOS > 0) {
      if (!currentCash) {
        showAlert('Nenhum caixa aberto no momento. Abra o caixa para faturar a O.S. com pagamento, ou salve sem pagamento.')
        return
      }
      setCashTargetOrder(null)
      setPayMethodsOpen(true)
      return
    }
    handleSave()
  }

  const openAddProduct = () => {
    setEditingProductIndex(null)
    setSelectedProduct(null)
    setSelectedVariation(null)
    setQtyInput(1)
    setPriceInput('0')
    setAddProdOpen(true)
  }
  const openEditProduct = (idx) => {
    const item = osProducts[idx]
    if (!item) return
    const sourceList = cachedProducts || productsAll
    const matchedProduct = sourceList.find(p => p.id === item.productId)
    const matchedVariation = matchedProduct?.variationsData?.find(v => (v.name || v.label) === item.variationName) || null

    setEditingProductIndex(idx)
    skipNextProductPriceAutofillRef.current = true
    setSelectedProduct(matchedProduct || {
      id: item.productId,
      name: item.name,
      variations: item.variationName ? 1 : 0,
      variationsData: matchedVariation ? [matchedVariation] : []
    })
    setSelectedVariation(matchedVariation)
    setQtyInput(String(item.quantity ?? 1))
    setPriceInput(String(item.price ?? 0))
    setAddProdOpen(true)
  }
  const closeAddProductModal = () => {
    setAddProdOpen(false)
    setEditingProductIndex(null)
    setSelectedProduct(null)
    setSelectedVariation(null)
    setQtyInput(1)
    setPriceInput('0')
  }
  const removeProduct = (idx) => {
    setOsProducts(prev => prev.filter((_, i) => i !== idx))
  }
  const removeService = (idx) => {
    setOsServices(prev => prev.filter((_, i) => i !== idx))
  }

  const formatOSNumber = (order) => {
    if (order.number) {
      const digits = String(order.number).replace(/\D/g, '')
      const n = parseInt(digits, 10)
      return `O.S:${String(n).padStart(4, '0')}`
    }
    return `O.S:${String(order.id).slice(-4)}`
  }

  // ========================================================================
  // 📳 Ícones de Forma de Pagamento (idêntico à página de Vendas)
  // ========================================================================
  const paymentIcon = (label) => {
    const m = String(label || '').toLowerCase()
    if (m.includes('pix')) {
      return <img src={pixIcon} alt="PIX" className="w-4 h-4 inline-block" />
    }
    if (m.includes('dinheiro')) {
      return <span className="inline-block">💵</span>
    }
    if (m.includes('débito') || m.includes('debito') || m.includes('crédito') || m.includes('credito')) {
      return (
        <svg className="w-4 h-4 text-gray-700 inline-block" viewBox="0 0 24 24" fill="currentColor">
          <path d="M20,4H4A2,2 0 0,0 2,6V18A2,2 0 0,0 4,20H20A2,2 0 0,0 22,18V6A2,2 0 0,0 20,4M20,8H4V6H20V8Z"/>
        </svg>
      )
    }
    if (m.includes('boleto')) return <span className="inline-block">🧾</span>
    if (m.includes('transfer')) return <span className="inline-block">🏦</span>
    if (m.includes('voucher')) return <span className="inline-block">🏷️</span>
    return (
      <svg className="w-4 h-4 text-gray-700 inline-block" viewBox="0 0 24 24" fill="currentColor">
        <path d="M20,4H4A2,2 0 0,0 2,6V18A2,2 0 0,0 4,20H20A2,2 0 0,0 22,18V6A2,2 0 0,0 20,4M20,8H4V6H20V8Z"/>
      </svg>
    )
  }

  const isOrderLocked = useMemo(() => {
    const s = String(status || '').toLowerCase()
    return s.includes('faturada') || s.includes('finalizada') || s.includes('finalizado')
  }, [status])

  const canEditSafe = canEdit && !isOrderLocked

  const handleDeleteOrder = async (order) => {
    setRowMenuOpenId(null)
    
    if (!isOwner && !perms.serviceOrders?.delete) {
      showAlert('Você não tem permissão para excluir ordens de serviço.')
      return
    }
    // Validar se pode excluir
    const s = String(order.status || '').toLowerCase()
    
    // Agora só permite excluir se estiver CANCELADO
    if (!s.includes('cancelad')) {
      showAlert('A O.S. só pode ser excluída se estiver com status Cancelado.')
      return
    }

    if (order.cashLaunched) {
      showAlert('Não é possível excluir uma O.S. faturada no caixa. Cancele o movimento de caixa primeiro.')
      return
    }

    if (window.confirm(`Tem certeza que deseja excluir a ${formatOSNumber(order)}? Esta ação não pode ser desfeita.`)) {
      try {
        await deleteOrder(order.id)
      } catch (e) {
        console.error('Erro ao excluir OS', e)
        showAlert('Erro ao excluir O.S.')
      }
    }
  }

  return (
    <div>
      {reportOpen && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/40 p-4">
          <div className="bg-white dark:bg-gray-800 rounded-lg shadow-xl w-full max-w-5xl overflow-hidden">
            <div className="p-4 border-b dark:border-gray-700 flex items-center justify-between">
              <div className="text-lg font-semibold text-gray-800 dark:text-white">
                {reportType === 'summary' ? 'Relatório Resumido - O.S.' : 'Relatório Detalhado - O.S.'}
              </div>
              <div className="flex items-center gap-3">
                <button
                  onClick={() => setDateFilterOpen(true)}
                  className="px-3 py-2 rounded text-sm border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-600 transition-colors"
                  title="Selecionar período"
                >
                  📅 {dateRange.label}
                </button>
                <div className="text-sm text-gray-600 dark:text-gray-300 flex items-center gap-2">
                  <span>Formato:</span>
                  <select value={reportFormat} onChange={e => setReportFormat(e.target.value)} className="border rounded px-2 py-1 text-sm bg-white dark:bg-gray-700 dark:text-gray-100 dark:border-gray-600">
                    <option value="A4">A4</option>
                    <option value="Térmica 80mm">Térmica 80mm</option>
                    <option value="Térmica 58mm">Térmica 58mm</option>
                  </select>
                </div>
                <button
                  onClick={() => {
                    const content = reportContentRef.current
                    if (!content) return
                    const iframe = document.createElement('iframe')
                    iframe.style.position = 'fixed'
                    iframe.style.right = '0'
                    iframe.style.bottom = '0'
                    iframe.style.width = '0'
                    iframe.style.height = '0'
                    iframe.style.border = '0'
                    document.body.appendChild(iframe)
                    const isThermal = String(reportFormat || '').startsWith('Térmica')
                    const thermalWidth = String(reportFormat || '').includes('58') ? '58mm' : '80mm'
                    const width = isThermal ? thermalWidth : '210mm'
                    const doc = iframe.contentWindow.document
                    const printStyles = `
                      @page { size: ${isThermal ? `${thermalWidth} auto` : 'A4'}; margin: ${isThermal ? '0' : '10mm'}; }
                      body { font-family: Arial, sans-serif; color: #000; margin: 0; padding: 0; }
                      .sheet { width: ${width}; margin: 0 auto; }
                      h1 { font-size: 18px; margin: 0 0 8px 0; }
                      .subtitle { font-size: 12px; color: #555; margin-bottom: 10px; }
                      .right { text-align: right; }
                      .section { margin: ${isThermal ? '6mm' : '8mm'} 0; }
                      .total { font-weight: 700; color: #065f46; }
                      .muted { color: #6b7280; }
                      .sale-card { border: 1px solid #e5e7eb; border-radius: 10px; padding: ${isThermal ? '10px' : '12px'}; margin: 0 0 10px 0; }
                      .sale-head { display: flex; justify-content: space-between; gap: 10px; align-items: flex-start; margin-bottom: 6px; }
                      .sale-title { font-weight: 800; font-size: 13px; }
                      .sale-meta { font-size: 11px; color: #6b7280; margin-top: 2px; }
                      .sale-meta strong { color: #111827; font-weight: 700; }
                      .status-pill { display: inline-block; padding: 2px 8px; border-radius: 999px; font-weight: 800; font-size: 11px; border: 1px solid transparent; white-space: nowrap; }
                      .status-pill.status-final { background: #dcfce7; color: #15803d; border-color: #bbf7d0; }
                      .status-pill.status-progress { background: #dbeafe; color: #1d4ed8; border-color: #bfdbfe; }
                      .status-pill.status-pending { background: #fef9c3; color: #a16207; border-color: #fde68a; }
                      .status-pill.status-cancel { background: #fee2e2; color: #b91c1c; border-color: #fecaca; }
                      .status-pill.status-other { background: #e5e7eb; color: #374151; border-color: #d1d5db; }
                      .items { margin-top: 10px; border-top: 1px dashed #e5e7eb; padding-top: 8px; }
                      .items-head { display: grid; grid-template-columns: 1fr auto; gap: 8px; font-size: 11px; color: #6b7280; font-weight: 700; padding: 0 0 6px 0; }
                      .item-row { display: grid; grid-template-columns: 1fr auto; gap: 8px; padding: 6px 0; border-bottom: 1px solid #f3f4f6; }
                      .item-row:last-child { border-bottom: 0; }
                      .item-left { min-width: 0; font-size: 12px; }
                      .item-qty { font-weight: 800; color: #111827; white-space: nowrap; margin-right: 6px; }
                      .item-name { color: #111827; overflow-wrap: anywhere; word-break: break-word; }
                      .item-right { font-weight: 800; font-size: 12px; white-space: nowrap; text-align: right; }
                      .sale-footer { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; margin-top: 10px; padding-top: 8px; border-top: 1px solid #e5e7eb; }
                      .sale-footer .label { color: #6b7280; font-size: 11px; }
                      .sale-footer .value { font-weight: 900; font-size: 13px; color: #065f46; white-space: nowrap; }
                    `
                    doc.open()
                    doc.write(`
                      <html>
                        <head>
                          <meta charset="utf-8" />
                          <meta name="viewport" content="width=device-width,initial-scale=1" />
                          <title>Relatório</title>
                          <style>${printStyles}</style>
                        </head>
                        <body><div class="sheet">${content.innerHTML}</div>
                          <script>
                            var __didPrint = false;
                            function __tryPrint(){ if(__didPrint) return; __didPrint = true; try{window.focus()}catch(e){} try{window.print()}catch(e){} }
                            window.onload = function(){ setTimeout(__tryPrint, 300) };
                            setTimeout(__tryPrint, 1200);
                            window.onafterprint = function(){ setTimeout(function(){ try{ if(window.frameElement) window.frameElement.remove() }catch(e){} }, 50) };
                          <\/script>
                        </body>
                      </html>
                    `)
                    doc.close()
                  }}
                  className="px-3 py-2 rounded text-sm bg-green-600 text-white hover:bg-green-700 shadow-sm transition-all"
                >
                  Imprimir
                </button>
                <button onClick={() => setReportOpen(false)} className="text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200">✕</button>
              </div>
            </div>
            <div className="p-4 max-h-[70vh] overflow-y-auto bg-gray-50">
              <div ref={reportContentRef} className="bg-white rounded-lg border border-gray-200 p-4 mx-auto w-full">
                {reportType === 'summary' && (
                  <div>
                    <h1>Relatório Resumido - O.S.</h1>
                    <div className="subtitle">{dateRange.label}</div>
                    <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                      <thead>
                        <tr>
                          <th style={{ textAlign: 'left', padding: '6px 8px' }}>O.S.</th>
                          <th style={{ textAlign: 'left', padding: '6px 8px' }}>Data</th>
                          <th style={{ textAlign: 'left', padding: '6px 8px' }}>Técnico</th>
                          <th style={{ textAlign: 'left', padding: '6px 8px' }}>Vendedor</th>
                          <th style={{ textAlign: 'left', padding: '6px 8px' }}>Cliente</th>
                          <th style={{ textAlign: 'right', padding: '6px 8px' }}>Total</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filtered.map(o => {
                          const d = toDate(o.dateIn ?? o.createdAt)
                          const dateStr = d ? d.toLocaleDateString('pt-BR') + ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : ''
                          const numDigits = String(o.number || '').replace(/\D/g, '')
                          const idLabel = numDigits ? `O.S:${String(parseInt(numDigits || '0', 10)).toString().padStart(4,'0')}` : (String(o.id || '').slice(-6))
                          return (
                            <tr key={o.id}>
                              <td style={{ padding: '6px 8px' }}>{idLabel}</td>
                              <td style={{ padding: '6px 8px' }}>{dateStr}</td>
                              <td style={{ padding: '6px 8px' }}>{o.technician || '—'}</td>
                              <td style={{ padding: '6px 8px' }}>{o.attendant || o.attendantName || '—'}</td>
                              <td style={{ padding: '6px 8px' }}>{o.client || '—'}</td>
                              <td style={{ padding: '6px 8px', textAlign: 'right' }}>{Number(o.total || o.valor || 0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}</td>
                            </tr>
                          )
                        })}
                        <tr>
                          <td colSpan={5} style={{ textAlign: 'right', padding: '8px 8px', fontWeight: 700, color: '#065f46' }}>Total</td>
                          <td style={{ textAlign: 'right', padding: '8px 8px', fontWeight: 700, color: '#065f46' }}>{Number(filtered.reduce((s,o)=> s+ Number(o.total||o.valor||0),0)).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                )}
                {reportType === 'detailed' && (
                  <div>
                    <h1>Relatório Detalhado - O.S.</h1>
                    <div className="subtitle">{dateRange.label}</div>
                    {filtered.map(o => {
                      const d = toDate(o.dateIn ?? o.createdAt)
                      const dateStr = d ? d.toLocaleDateString('pt-BR') + ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : ''
                      const items = [...(Array.isArray(o.products)?o.products:[]), ...(Array.isArray(o.services)?o.services:[])]
                      const numDigits = String(o.number || '').replace(/\D/g, '')
                      const idLabel = numDigits ? `O.S:${String(parseInt(numDigits || '0', 10)).toString().padStart(4,'0')}` : (String(o.id || '').slice(-6))
                      const st = String(o.status || '').toLowerCase()
                      const statusKey =
                        st.includes('cancel') ? 'cancel'
                        : st.includes('final') || st.includes('entreg') || st.includes('fatur') ? 'final'
                        : st.includes('inici') || st.includes('andament') || st.includes('execut') ? 'progress'
                        : st.includes('aguard') || st.includes('orç') || st.includes('orc') ? 'pending'
                        : 'other'
                      const statusClass =
                        statusKey === 'final'
                          ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300'
                          : statusKey === 'progress'
                          ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300'
                          : statusKey === 'pending'
                          ? 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-300'
                          : statusKey === 'cancel'
                          ? 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300'
                          : 'bg-gray-200 text-gray-700 dark:bg-gray-700 dark:text-gray-300'
                      const payments = Array.isArray(o.payments) ? o.payments : []
                      const showPayment = statusKey !== 'cancel' && payments.length > 0
                      const paymentText = showPayment ? payments.filter(p => (p?.method||'').trim()).map(p => `${p.method}${p?.amount?` (${Number(p.amount||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})})`:''}`).join(' • ') : ''
                      return (
                        <div key={o.id} className="sale-card border border-gray-200 rounded-lg p-3 mb-3 bg-white">
                          <div className="sale-head flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="sale-title text-sm font-extrabold text-gray-900 truncate">O.S. {idLabel}</div>
                              <div className="sale-meta text-xs text-gray-500 mt-0.5">
                                {dateStr} • <strong>{o.technician || '—'}</strong>
                                {o.attendant ? ` • ${o.attendant}` : ''}
                                {o.client ? ` • ${o.client}` : ''}
                              </div>
                              {showPayment && (
                                <div className="sale-meta text-xs text-gray-500 mt-1">
                                  Pagamento: <strong>{paymentText}</strong>
                                </div>
                              )}
                            </div>
                            <div className={`status-pill status-${statusKey} px-2 py-0.5 rounded text-[11px] font-extrabold ${statusClass}`}>
                              {o.status || 'Indef.'}
                            </div>
                          </div>
                          <div className="items mt-3 pt-2 border-t border-dashed border-gray-200">
                            <div className="items-head flex items-center justify-between text-xs text-gray-500 font-semibold pb-1">
                              <span>Item</span>
                              <span>Total</span>
                            </div>
                            {items.map((p, i) => {
                              const qty = Number(p.quantity || 1)
                              const lineTotal = Number(p.total || p.price || 0) * qty
                              return (
                                <div key={i} className="item-row flex items-start justify-between gap-3 py-1.5 border-b last:border-b-0 border-gray-100">
                                  <div className="item-left min-w-0 text-sm text-gray-900">
                                    <span className="item-qty font-extrabold">{qty}x</span>{' '}
                                    <span className="item-name break-words">{getCleanItemName(p, productsAll, store) || '—'}</span>
                                  </div>
                                  <div className="item-right text-sm font-extrabold text-gray-900 whitespace-nowrap">
                                    {lineTotal.toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}
                                  </div>
                                </div>
                              )
                            })}
                          </div>
                          <div className="sale-footer mt-3 pt-2 border-t border-gray-200 flex items-baseline justify-between">
                            <div className="label text-xs text-gray-500">Total da O.S.</div>
                            <div className="value text-sm font-extrabold text-green-700">
                              {Number(o.total || o.valor || 0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}
                            </div>
                          </div>
                        </div>
                      )
                    })}
                    <div className="section total right">
                      Total geral: {Number(filtered.reduce((s,o)=> s+ Number(o.total||o.valor||0),0)).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
      {statusModalOpen && (
        <UpdateStatusModal
          open={statusModalOpen}
          statuses={availableStatuses}
          onClose={()=>setStatusModalOpen(false)}
          initialDate={statusTargetOrder ? (statusTargetOrder.dateIn || '') : dateIn}
          initialStatus={statusTargetOrder ? (statusTargetOrder.status || 'Iniciado') : status}
          internalNotes={statusTargetOrder ? (statusTargetOrder.internalNotes || '') : internalNotes}
          receiptNotes={statusTargetOrder ? (statusTargetOrder.receiptNotes || '') : receiptNotes}
          onConfirm={async (v)=>{
            if (statusTargetOrder) {
              const formattedNumber = (() => {
                if (statusTargetOrder.number) {
                  const digits = String(statusTargetOrder.number).replace(/\D/g, '')
                  const n = parseInt(digits, 10)
                  return `O.S:${String(n).padStart(4, '0')}`
                }
                return `O.S:${String(statusTargetOrder.id).slice(-4)}`
              })()

              // Lógica de retorno de estoque ao cancelar
              const newStatus = String(v.status || '').toLowerCase()
              const oldStatus = String(statusTargetOrder.status || '').toLowerCase()
              
              if (newStatus.includes('cancelad') && !oldStatus.includes('cancelad')) {
                // ⚠️ IDEMPOTÊNCIA: Se estoque já foi devolvido anteriormente (por cancelamento de Venda/PV associada ou cancelamento duplicado),
                // NÃO devolver NOVAMENTE para não gerar entradas falsas e inflar o estoque.
                const alreadyReturned =
                  statusTargetOrder.stockReturned === true ||
                  statusTargetOrder.stockReversed === true

                if (!alreadyReturned) {
                  const items = Array.isArray(statusTargetOrder.products) ? statusTargetOrder.products : []
                  const byProduct = new Map()
                  for (const it of items) {
                    const pid = String(it.productId || '').trim()
                    if (!pid) continue
                    const vname = String(it.variationName || '').trim()
                    const qty = Math.max(0, parseFloat(it.quantity) || 0)
                    if (qty <= 0) continue
                    if (!byProduct.has(pid)) byProduct.set(pid, new Map())
                    const m = byProduct.get(pid)
                    m.set(vname, (m.get(vname) || 0) + qty)
                  }

                  const patchesForCache = []
                  for (const [productId, vmap] of byProduct.entries()) {
                    const p =
                      (await getProductById(productId).catch(() => null)) ||
                      (cachedProducts || productsAll).find(pr => pr.id === productId)
                    if (!p) continue

                    const totalQty = Array.from(vmap.values()).reduce((s, q) => s + q, 0)

                    let adjustResult = null
                    try {
                      adjustResult = await adjustProductStockTransactionally(p.id, +totalQty)
                    } catch (txErr) {
                      console.error('Erro transação cancelamento OS produto', p.id, txErr)
                      try {
                        const fb = (await getProductById(p.id).catch(() => null)) || p
                        const cur = Number(fb.stock ?? 0)
                        const next = cur + totalQty
                        const updateData = { stock: next }
                        if (Array.isArray(fb.variationsData) && fb.variationsData.length > 0) {
                          updateData.variationsData = fb.variationsData.map(v => ({ ...v, stock: next }))
                        }
                        await updateProduct(fb.id, updateData)
                        await syncUnifiedStockAcrossStores(fb, storeId, updateData)
                        patchesForCache.push({ productId: p.id, patch: updateData })
                      } catch (fallbackErr) { console.error('Fallback cancelamento OS falhou:', fallbackErr) }
                    }

                    const patch = adjustResult?.patch
                    if (patch) {
                      try { await syncUnifiedStockAcrossStores(p, storeId, patch) } catch (e) { console.warn('syncUnified cancel OS falhou (nao-fatal):', e) }
                      patchesForCache.push({ productId: p.id, patch })
                    }

                    await recordStockMovement({
                      storeId,
                      productId: p.id,
                      productName: p.name,
                      type: 'in',
                      quantity: totalQty,
                      reason: 'cancel',
                      referenceId: statusTargetOrder.id,
                      referenceNumber: formattedNumber,
                      description: `Cancelamento OS ${statusTargetOrder.number || statusTargetOrder.id}`,
                      userId: ownerId
                    })
                  }
                  if (patchesForCache.length > 0) {
                    applyProductsPatchesToDiskCache(storeId, uid, patchesForCache).catch(() => {})
                  }
                } else {
                  console.warn(`[idempotencia-OS-cancel] Estoque já estornado anteriormente para OS ${statusTargetOrder.number || statusTargetOrder.id}. Ignorando devolução duplicada.`)
                }

                if (currentCash) {
                  await removeCashTransactionsByOrder(currentCash.id, statusTargetOrder.id)
                  await updateOrder(statusTargetOrder.id, {
                    cashLaunched: false,
                    cashLaunchCashId: null,
                    payments: [],
                    stockReturned: true,
                    stockReversed: true,
                    updatedAt: new Date(),
                    updatedBy: user?.name || attendant || 'Sistema'
                  })
                } else {
                  await updateOrder(statusTargetOrder.id, {
                    stockReturned: true,
                    stockReversed: true
                  })
                }

                // ⚠️ PROPAGAÇÃO INVERSA O.S. → P.V.:
                // Ao cancelar uma O.S., propagar stockReturned=true para TODAS as
                // Vendas (PV) vinculadas (campos de ligação: originalOrderId,
                // serviceOrderId ou orderId apontando para a O.S.).
                // Evita cenário: cancelou O.S. devolve 1 -> depois cancelou P.V.
                // devolve 1 OUTRA VEZ (duplicado).
                try {
                  const osId = String(statusTargetOrder.id).trim()
                  const linkedSales = (orders || []).filter(o => {
                    if (!o || o.type !== 'sale') return false
                    const orig = String(o.originalOrderId || '').trim()
                    const svc = String(o.serviceOrderId || '').trim()
                    const ord = String(o.orderId || '').trim()
                    return orig === osId || svc === osId || ord === osId
                  })
                  for (const pv of linkedSales) {
                    try {
                      // Atualiza apenas se já não estiver marcado (reduz writes).
                      if (pv.stockReturned !== true || pv.stockReversed !== true) {
                        await updateOrder(pv.id, {
                          stockReturned: true,
                          stockReversed: true,
                          updatedAt: new Date(),
                          updatedBy: user?.name || attendant || 'Sistema'
                        })
                        console.warn(`[idempotencia-OS→PV] O.S. ${statusTargetOrder.number || osId} cancelada → propagado stockReturned=true para P.V. ${pv.number || pv.id}`)
                      }
                    } catch (pvErr) {
                      console.warn(`[idempotencia-OS→PV] Falha ao atualizar P.V. ${pv.id} (nao-fatal):`, pvErr)
                    }
                  }
                } catch (propagErr) {
                  console.warn('[idempotencia-OS→PV] Falha geral na propagação OS→PV (nao-fatal):', propagErr)
                }
              } else if (oldStatus.includes('cancelad') && !newStatus.includes('cancelad')) {
                // Lógica inversa: Cancelado -> status ativo (baixa no estoque novamente)
                const items = Array.isArray(statusTargetOrder.products) ? statusTargetOrder.products : []
                const byProduct = new Map()
                for (const it of items) {
                  const pid = String(it.productId || '').trim()
                  if (!pid) continue
                  const vname = String(it.variationName || '').trim()
                  const qty = Math.max(0, parseFloat(it.quantity) || 0)
                  if (qty <= 0) continue
                  if (!byProduct.has(pid)) byProduct.set(pid, new Map())
                  const m = byProduct.get(pid)
                  m.set(vname, (m.get(vname) || 0) + qty)
                }

                const patchesForCache = []
                for (const [productId, vmap] of byProduct.entries()) {
                  const p =
                    (await getProductById(productId).catch(() => null)) ||
                    (productsAll || []).find(pr => pr.id === productId) ||
                    (cachedProducts || []).find(pr => pr.id === productId)
                  if (!p) continue

                  const totalQty = Array.from(vmap.values()).reduce((s, q) => s + q, 0)

                  let adjustResult = null
                  try {
                    adjustResult = await adjustProductStockTransactionally(p.id, -totalQty)
                  } catch (txErr) {
                    console.error('Erro transação reabertura OS produto', p.id, txErr)
                    try {
                      const fb = (await getProductById(p.id).catch(() => null)) || p
                      const cur = Number(fb.stock ?? 0)
                      const next = Math.max(0, cur - totalQty)
                      const updateData = { stock: next }
                      if (Array.isArray(fb.variationsData) && fb.variationsData.length > 0) {
                        updateData.variationsData = fb.variationsData.map(v => ({ ...v, stock: next }))
                      }
                      await updateProduct(fb.id, updateData)
                      await syncUnifiedStockAcrossStores(fb, storeId, updateData)
                      patchesForCache.push({ productId: p.id, patch: updateData })
                    } catch (fallbackErr) { console.error('Fallback reabertura OS falhou:', fallbackErr) }
                  }

                  const patch = adjustResult?.patch
                  if (patch) {
                    try { await syncUnifiedStockAcrossStores(p, storeId, patch) } catch (e) { console.warn('syncUnified reabrir OS falhou (nao-fatal):', e) }
                    patchesForCache.push({ productId: p.id, patch })
                  }

                  await recordStockMovement({
                    storeId,
                    productId: p.id,
                    productName: p.name,
                    type: 'out',
                    quantity: totalQty,
                    reason: 'service_order',
                    referenceId: statusTargetOrder.id,
                    referenceNumber: formattedNumber,
                    description: `Reabertura OS ${statusTargetOrder.number || statusTargetOrder.id}`,
                    userId: ownerId
                  })
                }
                if (patchesForCache.length > 0) {
                  applyProductsPatchesToDiskCache(storeId, uid, patchesForCache).catch(() => {})
                }
                // Resetar flag pois reabriu a OS (estoque foi baixado novamente, se cancelar de novo precisa estornar)
                try {
                  await updateOrder(statusTargetOrder.id, { stockReturned: false, stockReversed: false })
                } catch (e) { console.warn('updateOrder stockReturned=false falhou (nao-fatal):', e) }

                // ⚠️ PROPAGAÇÃO INVERSA (reabertura): resetar flags nas PVs vinculadas
                // também (senão elas pensam que estoque já voltou mesmo após reabertura).
                try {
                  const osId = String(statusTargetOrder.id).trim()
                  const linkedSales = (orders || []).filter(o => {
                    if (!o || o.type !== 'sale') return false
                    const orig = String(o.originalOrderId || '').trim()
                    const svc = String(o.serviceOrderId || '').trim()
                    const ord = String(o.orderId || '').trim()
                    return orig === osId || svc === osId || ord === osId
                  })
                  for (const pv of linkedSales) {
                    try {
                      if (pv.stockReturned !== false || pv.stockReversed !== false) {
                        await updateOrder(pv.id, {
                          stockReturned: false,
                          stockReversed: false,
                          updatedAt: new Date(),
                          updatedBy: user?.name || attendant || 'Sistema'
                        })
                        console.warn(`[idempotencia-OS→PV-reabrir] O.S. ${statusTargetOrder.number || osId} REABERTA → reset flags em P.V. ${pv.number || pv.id}`)
                      }
                    } catch (pvErr) {
                      console.warn(`[idempotencia-OS→PV-reabrir] Falha PV ${pv.id} (nao-fatal):`, pvErr)
                    }
                  }
                } catch (propagErr) {
                  console.warn('[idempotencia-OS→PV-reabrir] Falha geral (nao-fatal):', propagErr)
                }
              }

              if (editingOrderId === statusTargetOrder.id) {
                setStatus(v.status)
                if(v.dateIn) setDateIn(v.dateIn)
                if(v.internalNotes) setInternalNotes(v.internalNotes)
                if(v.receiptNotes) setReceiptNotes(v.receiptNotes)
              }

              try {
                await updateOrder(statusTargetOrder.id, {
                  status: v.status,
                  dateIn: v.dateIn ? new Date(v.dateIn) : (statusTargetOrder.dateIn || null),
                  internalNotes: v.internalNotes,
                  receiptNotes: v.receiptNotes,
                  updatedAt: new Date(),
                  updatedBy: user?.name || attendant || 'Sistema'
                })
                setStatusTargetOrder(null)
                setStatusModalOpen(false)
              } catch (e) {
                console.error('Erro ao atualizar status da O.S.', e)
                showAlert('Erro ao atualizar o status da O.S.')
              }
            } else {
              setStatus(v.status)
              setDateIn(v.dateIn)
              setInternalNotes(v.internalNotes)
              setReceiptNotes(v.receiptNotes)
              setStatusModalOpen(false)
            }
          }}
        />
      )}
      {payMethodsOpen && (
        <PaymentMethodsModal
          storeId={storeId}
          open={payMethodsOpen}
          onClose={()=>setPayMethodsOpen(false)}
          remaining={osLaunchRemaining}
          payments={osPayments}
          onRemovePayment={(idx)=>setOsPayments(prev=>prev.filter((_,i)=>i!==idx))}
          onChooseMethod={(m)=>{
            setSelectedPayMethod(m)
            setPayAmountInput(String(osLaunchRemaining))
            setPayError('')
            setPayAmountOpen(true)
          }}
          onConfirm={() => {
            setPayMethodsOpen(false)
            if (osLaunchRemaining <= 0.01) {
              if (cashTargetOrder && currentCash) {
                setFinalStatusTarget({ orderId: cashTargetOrder.id, cashId: currentCash.id, payments: osPayments })
                setChooseFinalStatusOpen(true)
              } else if (!cashTargetOrder) {
                setFinalStatusTarget({ isNewOrder: true, cashId: currentCash?.id || null, payments: osPayments })
                setChooseFinalStatusOpen(true)
              }
            }
          }}
        />
      )}
      {payAmountOpen && (
        <PaymentAmountModal
          open={payAmountOpen}
          onClose={()=>setPayAmountOpen(false)}
          method={selectedPayMethod}
          remaining={osLaunchRemaining}
          amount={payAmountInput}
          setAmount={setPayAmountInput}
          error={payError}
          setError={setPayError}
          onConfirm={()=>{
            const amt = parseFloat(payAmountInput)||0
            if(!selectedPayMethod) return
            const remaining = osLaunchRemaining
            if(selectedPayMethod.code === 'cash'){
              const applied = Math.min(amt, remaining)
              const change = Math.max(amt - remaining, 0)
              const newRemaining = Math.max(remaining - applied, 0)
              const newPayment = { method: selectedPayMethod.label, methodCode: selectedPayMethod.code, amount: applied, change, date: new Date() }
              const newPaymentsList = [...osPayments, newPayment]
              setOsPayments(newPaymentsList)

              // Persist payments immediately
              if (cashTargetOrder) {
                 updateOrder(cashTargetOrder.id, {
                    payments: newPaymentsList,
                    updatedAt: new Date(),
                    updatedBy: user?.name || attendant || 'Sistema'
                 }).catch(()=>{})
              }

              setPayAmountOpen(false) // Close amount modal

              if(newRemaining > 0){
                setRemainingInfoOpen(true)
              } else {
                setPayMethodsOpen(false)
                if (cashTargetOrder && currentCash) {
                  // Antes de atualizar, abre modal para escolher o status final
                  setFinalStatusTarget({ orderId: cashTargetOrder.id, cashId: currentCash.id, payments: newPaymentsList })
                  setChooseFinalStatusOpen(true)
                } else if (!cashTargetOrder) {
                  setFinalStatusTarget({ isNewOrder: true, cashId: currentCash?.id || null, payments: newPaymentsList })
                  setChooseFinalStatusOpen(true)
                }
                setCashTargetOrder(null)
              }
            } else if (selectedPayMethod.code === 'valor_negativo' || selectedPayMethod.code === 'vale') {
              const applied = amt
              const newRemaining = Math.max(remaining - applied, 0)
              const newPayment = {
                method: selectedPayMethod.label,
                methodCode: selectedPayMethod.code,
                amount: -applied,
                subtractFromCash: selectedPayMethod.subtractFromCash !== false,
                date: new Date()
              }
              const newPaymentsList = [...osPayments, newPayment]
              setOsPayments(newPaymentsList)

              if (cashTargetOrder) {
                 updateOrder(cashTargetOrder.id, {
                   payments: newPaymentsList,
                   updatedAt: new Date(),
                   updatedBy: user?.name || attendant || 'Sistema'
                 }).catch(()=>{})
              }

              setPayAmountOpen(false)
              setRemainingSnapshot(newRemaining)
              if(newRemaining > 0){
                setRemainingInfoOpen(true)
              } else {
                setPayMethodsOpen(false)
                if (cashTargetOrder && currentCash) {
                  setFinalStatusTarget({ orderId: cashTargetOrder.id, cashId: currentCash.id, payments: newPaymentsList })
                  setChooseFinalStatusOpen(true)
                } else if (!cashTargetOrder) {
                  setFinalStatusTarget({ isNewOrder: true, cashId: currentCash?.id || null, payments: newPaymentsList })
                  setChooseFinalStatusOpen(true)
                }
                setCashTargetOrder(null)
              }
            } else {
              if(amt > remaining){
                setPayAmountOpen(false)
                setPayAboveConfirmOpen(true)
                return
              }
              const newRemaining = Math.max(remaining - amt, 0)
              const newPayment = { method: selectedPayMethod.label, methodCode: selectedPayMethod.code, amount: amt, date: new Date() }
              const newPaymentsList = [...osPayments, newPayment]
              setOsPayments(newPaymentsList)

              // Persist payments immediately
              if (cashTargetOrder) {
                 updateOrder(cashTargetOrder.id, {
                   payments: newPaymentsList,
                   updatedAt: new Date(),
                   updatedBy: user?.name || attendant || 'Sistema'
                 }).catch(()=>{})
              }

              setPayAmountOpen(false)
              setRemainingSnapshot(newRemaining)
              if(newRemaining > 0){
                setRemainingInfoOpen(true)
              } else {
                setPayMethodsOpen(false)
                if (cashTargetOrder && currentCash) {
                  // Antes de atualizar, abre modal para escolher o status final
                  setFinalStatusTarget({ orderId: cashTargetOrder.id, cashId: currentCash.id, payments: newPaymentsList })
                  setChooseFinalStatusOpen(true)
                } else if (!cashTargetOrder) {
                  setFinalStatusTarget({ isNewOrder: true, cashId: currentCash?.id || null, payments: newPaymentsList })
                  setChooseFinalStatusOpen(true)
                }
                setCashTargetOrder(null)
              }
            }
          }}
        />
      )}
      {payAboveConfirmOpen && (
        <AboveAmountConfirmModal
          open={payAboveConfirmOpen}
          amount={parseFloat(payAmountInput)||0}
          remaining={osLaunchRemaining}
          method={selectedPayMethod}
          onCancel={()=>{ setPayAboveConfirmOpen(false); setPayAmountOpen(true) }}
          onConfirm={()=>{
            const amt = parseFloat(payAmountInput)||0
            const applied = Math.min(amt, osLaunchRemaining)
            const newRemaining = Math.max(osLaunchRemaining - applied, 0)
            const newPayment = { method: selectedPayMethod?.label, methodCode: selectedPayMethod?.code, amount: applied, date: new Date() }
            const newPaymentsList = [...osPayments, newPayment]
            setOsPayments(newPaymentsList)

            // Persist payments immediately
            if (cashTargetOrder) {
                updateOrder(cashTargetOrder.id, {
                  payments: newPaymentsList,
                  updatedAt: new Date(),
                  updatedBy: user?.name || attendant || 'Sistema'
                }).catch(()=>{})
            }

            setPayAboveConfirmOpen(false)
            setAfterAboveAdjustedOpen(true)
            setRemainingSnapshot(newRemaining)
            if(newRemaining > 0){
              setRemainingInfoOpen(true)
            } else {
              setPayMethodsOpen(false)
              if (cashTargetOrder && currentCash) {
                setFinalStatusTarget({ orderId: cashTargetOrder.id, cashId: currentCash.id, payments: newPaymentsList })
                setChooseFinalStatusOpen(true)
              } else if (!cashTargetOrder) {
                setFinalStatusTarget({ isNewOrder: true, cashId: currentCash?.id || null, payments: newPaymentsList })
                setChooseFinalStatusOpen(true)
              }
              setCashTargetOrder(null)
            }
          }}
        />
      )}
      {remainingInfoOpen && (
        <PaymentRemainingModal
          open={remainingInfoOpen}
          remaining={osLaunchRemaining}
          onClose={()=>setRemainingInfoOpen(false)}
          onAddMore={()=>{ setRemainingInfoOpen(false); setPayMethodsOpen(true) }}
        />
      )}
      {afterAboveAdjustedOpen && (
        <AfterAboveAdjustedModal
          open={afterAboveAdjustedOpen}
          method={selectedPayMethod}
          remaining={osLaunchRemaining}
          onClose={()=>setAfterAboveAdjustedOpen(false)}
        />
      )}
      {serviceModalOpen && (
        <NewServiceModal
          open={serviceModalOpen}
          onClose={()=>setServiceModalOpen(false)}
          initial={serviceEditTarget}
          onConfirm={async (data)=>{
            try{
              if (serviceEditTarget?.id) {
                await updateService(serviceEditTarget.id, data)
              } else {
                await addService(data, storeId)
              }
              setServiceEditTarget(null)
              setServiceModalOpen(false)
            }catch(e){
              console.error('Erro ao salvar serviço', e)
              alert('Erro ao salvar serviço')
            }
          }}
        />
      )}
      {view === 'list' ? (
        <>
          {/* Cabeçalho e controles */}
          <div className="bg-white rounded-lg p-4 shadow">
            <div className="flex items-center gap-6 text-sm">
              <button onClick={()=>setListTab('os')} className={`pb-2 ${listTab==='os' ? 'text-green-600 border-b-2 border-green-600 font-semibold' : 'text-gray-600'}`}>Ordens De Serviço</button>
              {!techAreaMode && (
                <button onClick={()=>setListTab('services')} className={`pb-2 ${listTab==='services' ? 'text-green-600 border-b-2 border-green-600 font-semibold' : 'text-gray-600'}`}>Serviços</button>
              )}
            </div>
            {listTab==='os' ? (
              <div className="mt-4 flex items-center gap-3">
                {canView && (
                <div className="flex-1 flex items-center gap-2">
                  <input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Pesquisar..." className="flex-1 border rounded px-3 py-2 text-sm" />
                  <button type="button" onClick={()=>setDateFilterOpen(true)}
                    className="h-9 w-9 border rounded flex items-center justify-center md:h-auto md:w-auto md:px-3 md:py-2 text-sm"
                    aria-label="Período"
                    title="Período">
                    <span className="md:hidden">Período</span>
                    <span className="hidden md:inline">{dateRange.label}</span>
                  </button>
                  <button type="button" onClick={()=>setFiltersOpen(v=>!v)}
                    className="h-9 w-9 border rounded flex items-center justify-center md:h-auto md:w-auto md:px-3 md:py-2 text-sm"
                    aria-label="Filtros"
                    title="Filtros">
                    <span className="md:hidden">Filtros</span>
                    <span className="hidden md:inline">Filtros</span>
                  </button>
                </div>
                )}
                {canView && <div className="hidden md:block flex-1"></div>}
                {canView && !techAreaMode && (
                <div className="hidden md:block relative">
                  <button 
                    onClick={() => setOptionsMenuOpen(!optionsMenuOpen)} 
                    className={`px-3 py-2 border rounded text-sm transition-colors ${optionsMenuOpen ? 'bg-green-50 text-green-700 border-green-200' : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'}`}
                  >
                    {exportingOS ? <span className="flex items-center gap-2"><SaveSpinner />Exportando...</span> : 'Opções'}
                  </button>
                  {optionsMenuOpen && (
                    <div className="absolute top-full mt-1 right-0 w-48 bg-white rounded-md shadow-lg z-50 ring-1 ring-black ring-opacity-5 py-1 text-left">
                      <button 
                        className="block w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-100"
                        onClick={() => { setOptionsMenuOpen(false); setSettingsModalOpen(true) }}
                      >
                        Configuração
                      </button>
                      <button
                        className="block w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-100"
                        onClick={() => { setOptionsMenuOpen(false); setPrintSettingsOpen(true) }}
                      >
                        Impressão
                      </button>
                      <button
                        className="flex w-full items-center gap-2 text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-100 disabled:opacity-60"
                        disabled={exportingOS}
                        onClick={() => { setOptionsMenuOpen(false); handleExportOS() }}
                      >
                        {exportingOS && <SaveSpinner />}{exportingOS ? 'Exportando...' : 'Exportar serviços'}
                      </button>
                      <div className="my-1 h-px bg-gray-100"></div>
                      <button
                        className="block w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-100"
                        onClick={() => { setOptionsMenuOpen(false); setReportType('summary'); setReportOpen(true) }}
                      >
                        Relatório Resumido
                      </button>
                      <button
                        className="block w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-gray-100"
                        onClick={() => { setOptionsMenuOpen(false); setReportType('detailed'); setReportOpen(true) }}
                      >
                        Relatório Detalhado
                      </button>
                    </div>
                  )}
                </div>
                )}
                {canCreate && (
                <button onClick={()=>{ 
                  resetForm(); setView('new') 
                }} className="hidden md:inline-block px-3 py-2 rounded text-sm bg-green-600 text-white hover:bg-green-700">+ Nova</button>
                )}
              </div>
            ) : (
              <div className="mt-4 flex items-center gap-3">
                <div className="flex-1 flex items-center gap-2">
                  <input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Pesquisar..." className="flex-1 border border-gray-200 dark:border-gray-700 rounded px-3 py-2 text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 focus:ring-2 focus:ring-green-500 dark:focus:ring-green-600 focus:border-transparent outline-none transition-all" />
                  <button type="button" className="px-2 py-1 text-xs rounded border bg-green-50 text-green-700 dark:bg-green-900/30 dark:text-green-400 dark:border-green-800">Ativo</button>
                  <button type="button" className="px-2 py-1 text-xs rounded border dark:border-gray-700 dark:text-gray-300">Inativo</button>
                </div>
                <div className="hidden md:block flex-1"></div>
                {canCreateService && (
                <button onClick={()=>{ setServiceEditTarget(null); setServiceModalOpen(true) }} className="hidden md:inline-block px-3 py-2 rounded text-sm bg-green-600 text-white hover:bg-green-700 dark:bg-green-600 dark:hover:bg-green-700">+ Novo</button>
                )}
              </div>
            )}
          </div>
          {/* Lista */}
          {listTab==='os' ? (
              !canView ? (
                <div className="mt-8 text-center text-gray-500 dark:text-gray-400">
                  <div className="text-4xl mb-2">📄</div>
                  <div>Você não tem permissão para visualizar ordens de serviço.</div>
                </div>
              ) : (
              <>
              {/* Cards de resumo */}
              
              </>
              ))
            : (
              <div className="mt-4 bg-white dark:bg-gray-800 rounded shadow overflow-x-auto">
              <div className="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
                <div className="grid grid-cols-[2fr_1fr_0.8fr_0.3fr] items-center px-2 py-2 text-xs font-medium text-gray-600 dark:text-gray-400 bg-gray-50 dark:bg-gray-700/50 gap-1">
                  <div>Serviço</div>
                  <div className="text-right">Preço</div>
                  <div>Status</div>
                  <div></div>
                </div>
                {(servicesAll||[]).filter(sv => {
                  const ql = query.trim().toLowerCase()
                  return (sv.name||'').toLowerCase().includes(ql)
                }).map(sv => (
                  <div key={sv.id} className="grid grid-cols-[2fr_1fr_0.8fr_0.3fr] items-center px-2 py-2 text-xs hover:bg-gray-50 dark:hover:bg-gray-700/50 gap-1 text-gray-900 dark:text-gray-100">
                    <div className="">{sv.name}</div>
                    <div className="text-right">{Number(sv.price||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}</div>
                    <div><span className={`inline-block px-2 py-1 rounded border ${sv.active ? 'bg-green-50 text-green-700 border-green-100 dark:bg-green-900/30 dark:text-green-400 dark:border-green-800' : 'bg-gray-50 text-gray-700 border-gray-100 dark:bg-gray-700 dark:text-gray-300 dark:border-gray-600'}`}>{sv.active ? 'Ativo' : 'Inativo'}</span></div>
                    {canEditService && (
                    <button type="button" title="Editar serviço" aria-label="Editar serviço" onClick={()=>{ setServiceEditTarget(sv); setServiceModalOpen(true) }} className="text-lg leading-none text-gray-500 dark:text-gray-400 hover:text-green-600 dark:hover:text-green-400">⋮</button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

        {listTab==='os' && canView && (
          <>
        <SalesDateFilterModal  
          open={dateFilterOpen} 
          onClose={()=>setDateFilterOpen(false)} 
          onApply={setDateRange}
          currentLabel={dateRange.label}
        />

        {filtersOpen && (
          <FiltersModal
            open={filtersOpen}
            availableStatuses={availableStatuses}
            onClose={()=>setFiltersOpen(false)}
            clientName={filterClient}
            technicianName={filterTechnician}
            attendantName={filterAttendant}
            statuses={filterStatuses}
            onChooseClient={() => { setFiltersOpen(false); setFilterClientSelectOpen(true) }}
            onChooseTechnician={() => { setFiltersOpen(false); setFilterTechSelectOpen(true) }}
            onChooseAttendant={() => { setFiltersOpen(false); setFilterAttendantSelectOpen(true) }}
            onToggleStatus={(s)=>{
              setFilterStatuses(prev => prev.includes(s) ? prev.filter(x=>x!==s) : [...prev, s])
            }}
            onClear={()=>{ setFilterClient(''); setFilterTechnician(''); setFilterAttendant(''); setFilterStatuses([]) }}
            onApply={()=>setFiltersOpen(false)}
          />
        )}

        {filterClientSelectOpen && (
          <SelectClientModal
            open={filterClientSelectOpen}
            onClose={()=>{ setFilterClientSelectOpen(false); setFiltersOpen(true) }}
            storeId={storeId}
            onChoose={(c)=>{ setFilterClient(c.name||''); setFilterClientSelectOpen(false); setFiltersOpen(true) }}
          />
        )}
        {filterTechSelectOpen && (
          <SelectClientModal
            open={filterTechSelectOpen}
            onClose={()=>{ setFilterTechSelectOpen(false); setFiltersOpen(true) }}
            title="Selecionar técnico"
            newItemLabel=""
            emptyLabel="Nenhum técnico encontrado"
            clients={techniciansList}
            onChoose={(u)=>{ setFilterTechnician(u.name||''); setFilterTechSelectOpen(false); setFiltersOpen(true) }}
          />
        )}
        {filterAttendantSelectOpen && (
          <SelectClientModal
            open={filterAttendantSelectOpen}
            onClose={()=>{ setFilterAttendantSelectOpen(false); setFiltersOpen(true) }}
            title="Selecionar atendente"
            newItemLabel=""
            emptyLabel="Nenhum atendente encontrado"
            clients={attendantsList}
            onChoose={(u)=>{ setFilterAttendant(u.name||''); setFilterAttendantSelectOpen(false); setFiltersOpen(true) }}
          />
        )}

        {/* Cards de resumo */}
        <div className="mt-4 grid grid-cols-2 md:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
          <div className="bg-white dark:bg-gray-800 p-3 sm:p-4 rounded shadow dark:shadow-none border dark:border-gray-700">
            <div className="text-[11px] sm:text-xs text-gray-500 dark:text-gray-400">Total</div>
            <div className="text-green-700 dark:text-green-500 font-semibold text-sm sm:text-base break-words">
              {totalFinalizadas.toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}
            </div>
          </div>
          <div className="bg-white dark:bg-gray-800 p-3 sm:p-4 rounded shadow dark:shadow-none border dark:border-gray-700">
            <div className="text-[11px] sm:text-xs text-gray-500 dark:text-gray-400">OS's realizadas</div>
            <div className="font-semibold text-gray-900 dark:text-gray-100 text-sm sm:text-base">{qtdFinalizadas}</div>
          </div>
          <div className="bg-white dark:bg-gray-800 p-3 sm:p-4 rounded shadow dark:shadow-none border dark:border-gray-700 col-span-2 md:col-span-1">
            <div className="text-[11px] sm:text-xs text-gray-500 dark:text-gray-400">Ticket Médio</div>
            <div className="font-semibold text-gray-900 dark:text-gray-100 text-sm sm:text-base break-words">
              {ticketMedio.toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}
            </div>
          </div>
        </div>

        {/* Tabela de OS */}
        <div className="mt-4 bg-white dark:bg-gray-800 rounded-lg shadow dark:shadow-none border dark:border-gray-700 overflow-visible">
          {/* Versão desktop (tabela horizontal) */}
          <div className="hidden md:block overflow-x-auto">
          <div
            className="min-w-full grid items-center px-2 py-2 text-xs text-gray-600 dark:text-gray-300 font-bold bg-gray-50 dark:bg-gray-900/50 border-b dark:border-gray-700 gap-1"
            style={{ gridTemplateColumns: `${osColumns.filter(c=>c.visible).map(c=>c.width).join(' ')} 3rem` }}
          >
            {osColumns.filter(c=>c.visible).map(col => (
              <div key={col.id} className={`text-${col.align === 'right' ? 'right' : (col.align === 'center' ? 'center' : 'left')}`}>
                {col.label}
              </div>
            ))}
            <div className="flex justify-center">
              <button 
                onClick={(e) => { e.stopPropagation(); setSelectColumnsOpen(true) }}
                className="p-1 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-full text-gray-400 dark:text-gray-500 hover:text-gray-600 dark:hover:text-gray-300 transition-colors"
                title="Configurar colunas"
              >
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                  </svg>
                </button>
              </div>
            </div>
            <div className="min-w-full divide-y divide-gray-200">
              {paginatedOrders.length === 0 && (
                <div className="py-12 text-center text-sm text-gray-500 dark:text-gray-400">
                  Nenhuma O.S. encontrada no período/filtros.
                </div>
              )}
              {paginatedOrders.map(o => (
                <div
                  key={o.id}
                  onClick={()=>openEdit(o)}
                  className="grid items-center px-2 py-2 text-xs cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-700/50 gap-1 text-gray-900 dark:text-gray-100"
                  style={{ gridTemplateColumns: `${osColumns.filter(c=>c.visible).map(c=>c.width).join(' ')} 3rem` }}
                >
                  {osColumns.filter(c=>c.visible).map(col => {
                    switch(col.id){
                      case 'number': return <div key={`${o.id}-number`}>{formatOSNumber(o)}</div>
                      case 'client': return (
                        <div key={`${o.id}-client`} className="leading-tight">
                          <div className="">{o.client}</div>
                        </div>
                      )
                      case 'payment': {
                        const isFaturada = String(o.status || '').toLowerCase().includes('faturada') ||
                                           String(o.status || '').toLowerCase().includes('finalizada') ||
                                           String(o.status || '').toLowerCase().includes('finalizado')
                        const payments = Array.isArray(o.payments) ? o.payments : []
                        const showPay = isFaturada && payments.length > 0
                        const icons = showPay
                          ? payments.map((p, idx) => (
                              <span key={`${o.id}-pay-${idx}`} className="mx-0.5">{paymentIcon(p.method)}</span>
                            ))
                          : null
                        return <div key={`${o.id}-payment`} className="text-center">{icons || '-'}</div>
                      }
                      case 'attendant': return <div key={`${o.id}-attendant`}>{o.attendant}</div>
                      case 'technician': return <div key={`${o.id}-technician`}>{o.technician}</div>
                      case 'model': return <div key={`${o.id}-model`}>{o.model}</div>
                      case 'updatedDate': {
                        const d = o.updatedAt ? new Date(o.updatedAt.seconds ? o.updatedAt.seconds*1000 : o.updatedAt) : (o.dateIn ? new Date(o.dateIn.seconds ? o.dateIn.seconds*1000 : o.dateIn) : null)
                        return <div key={`${o.id}-updatedDate`}>{d ? d.toLocaleDateString('pt-BR') : '-'}</div>
                      }
                      case 'updatedTime': {
                        const d = o.updatedAt ? new Date(o.updatedAt.seconds ? o.updatedAt.seconds*1000 : o.updatedAt) : (o.dateIn ? new Date(o.dateIn.seconds ? o.dateIn.seconds*1000 : o.dateIn) : null)
                        return <div key={`${o.id}-updatedTime`}>{d ? d.toLocaleTimeString('pt-BR', {hour: '2-digit', minute:'2-digit'}) : '-'}</div>
                      }
                      case 'updatedBy': return <div key={`${o.id}-updatedBy`}>{o.updatedBy || o.attendant || '-'}</div>
                      case 'value': return <div key={`${o.id}-value`} className="text-right">{((o.total ?? o.totalProducts ?? o.valor ?? ((Array.isArray(o.products) ? o.products.reduce((s,p)=> s + ((parseFloat(p.price)||0)*(parseFloat(p.quantity)||0)), 0) : 0)))).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}</div>
                      case 'status': return (
          <div key={`${o.id}-status`}>
            {(() => {
              const s = String(o.status||'').trim()
              const color = statusColorMap[s]
              if (color) {
                // Apenas o texto colorido (sem fundo/sombra) — usa a cor exata
                // configurada, igual ao comportamento das Vendas.
                return <span className="text-xs font-medium" style={{ color }}>{s || '-'}</span>
              }

              const l = s.toLowerCase()
              let cls = 'text-gray-700 dark:text-gray-300'

              if (l.includes('cliente lojista') && (l.includes('faturada') || l.includes('finalizada'))) cls = 'text-blue-700 dark:text-blue-300'
              else if (l.includes('finaliz') || l.includes('faturada')) cls = 'text-green-700 dark:text-green-300'
              else if (l.includes('cancel')) cls = 'text-red-700 dark:text-red-300'
              else if (l.includes('garantia')) cls = 'text-purple-700 dark:text-purple-300'
              else if (l.includes('aguardando') || l.includes('peça')) cls = 'text-amber-700 dark:text-amber-300'
              else cls = 'text-gray-700 dark:text-gray-300'

              return <span className={`text-xs font-medium ${cls}`}>{s || '-'}</span>
            })()}
          </div>
        )
                      default: return null
                    }
                  })}
                  <div className="flex justify-center">
                    <button
                      onClick={(e)=>{ 
                        e.stopPropagation()
                        const rect = e.currentTarget.getBoundingClientRect()
                        const windowHeight = window.innerHeight
                        const spaceBelow = windowHeight - rect.bottom
                        const menuHeight = 320 // Altura aproximada do menu com todas as opções
                        
                        const left = Math.max(8, rect.right - 180)
                        let top = rect.bottom + 4
                        let bottom = 'auto'

                        if (spaceBelow < menuHeight) {
                          top = 'auto'
                          bottom = windowHeight - rect.top + 4
                        }

                        setRowMenuPos({ left, top, bottom })
                        setRowMenuOpenId(rowMenuOpenId===o.id ? null : o.id)
                      }}
                      className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
                      title="Ações"
                    >
                      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6a2 2 0 110-4 2 2 0 010 4zm0 8a2 2 0 110-4 2 2 0 010 4zm0 8a2 2 0 110-4 2 2 0 010 4z" />
                      </svg>
                    </button>
                    {rowMenuOpenId === o.id && (
                      <div 
                        className="fixed bg-white dark:bg-gray-800 border dark:border-gray-700 rounded shadow-lg text-sm z-[1000] min-w-[180px]"
                        style={{ left: rowMenuPos.left, top: rowMenuPos.top, bottom: rowMenuPos.bottom }}
                        onClick={(e)=>e.stopPropagation()}
                      >
                        <button 
                          className="w-full text-left px-3 py-2 hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200"
                          onClick={()=>{
                            setShareTargetOrder(o)
                            setShareModalOpen(true)
                            setRowMenuOpenId(null)
                          }}
                        >Compartilhar</button>
                        {(isOwner || perms.serviceOrders?.view) && (
                        <button className="w-full text-left px-3 py-2 hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200" onClick={()=>{
                          setPrintTargetOrder(o)
                          setPrintModalOpen(true)
                          setRowMenuOpenId(null)
                        }}>Imprimir</button>
                        )}
                        {(isOwner || perms.serviceOrders?.changeStatus) && (
                        <button className="w-full text-left px-3 py-2 hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200" onClick={()=>{ 
                          if (o.status && o.status.toLowerCase().includes('faturada')) {
                            showAlert('Não é possível mudar o status de uma O.S. já faturada. Realize o cancelamento do movimento para alterar o status novamente.')
                            setRowMenuOpenId(null)
                            return
                          }
                          setStatusTargetOrder(o); setStatusModalOpen(true); setRowMenuOpenId(null) 
                        }}>Alterar Status</button>
                        )}
                        {(isOwner || perms.serviceOrders?.delete) && (
                        <button 
                          className="w-full text-left px-3 py-2 hover:bg-gray-50 dark:hover:bg-gray-700 text-red-600 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300"
                          onClick={() => handleDeleteOrder(o)}
                        >
                          Excluir O.S.
                        </button>
                        )}
                        {o.cashLaunched ? (
                          (isOwner || perms.serviceOrders?.invoice) && (
                          <button
                            className="w-full text-left px-3 py-2 hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200"
                            onClick={()=>{
                              if(!currentCash){ alert('Nenhum caixa aberto.'); return }
                              removeCashTransactionsByOrder(currentCash.id, o.id)
                                .then(()=>updateOrder(o.id, { cashLaunched: false, cashLaunchCashId: null, status: 'Iniciado', payments: [] }))
                                .finally(()=>setRowMenuOpenId(null))
                            }}
                          >Cancelar mov. caixa</button>
                          )
                        ) : (
                          (isOwner || perms.serviceOrders?.invoice) && (
                          <button 
                            className="w-full text-left px-3 py-2 hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200"
                            onClick={()=>{
                              if(!currentCash){ alert('Nenhum caixa aberto. Abra o caixa para lançar.'); return }
                              setCashTargetOrder(o)
                              setOsPayments([])
                              setRowMenuOpenId(null)
                              setPayMethodsOpen(true)
                            }}
                          >Faturar no caixa</button>
                          )
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
            
            {/* Paginação (desktop) */}
            <Pagination />
            </div>
          </div>

          {/* Versão mobile (cards empilhados) */}
          <div className="md:hidden divide-y divide-gray-100 dark:divide-gray-700">
            {paginatedOrders.length === 0 && (
              <div className="py-8 text-center text-xs text-gray-500 dark:text-gray-400">
                Nenhuma O.S. encontrada no período/filtros.
              </div>
            )}
            {paginatedOrders.map(o => {
              const dateField = o.updatedAt ? new Date(o.updatedAt.seconds ? o.updatedAt.seconds*1000 : o.updatedAt) : (o.dateIn ? new Date(o.dateIn.seconds ? o.dateIn.seconds*1000 : o.dateIn) : null)
              const statusS = String(o.status||'').trim()
              const color = statusColorMap[statusS]
              let statusEl = null
              if (color) {
                statusEl = <span className="text-[10px] font-medium" style={{ color }}>{statusS || '-'}</span>
              } else {
                const l = statusS.toLowerCase()
                let cls = 'text-gray-700 dark:text-gray-300'
                if (l.includes('cliente lojista') && (l.includes('faturada') || l.includes('finalizada'))) cls = 'text-blue-700 dark:text-blue-300'
                else if (l.includes('finaliz') || l.includes('faturada')) cls = 'text-green-700 dark:text-green-300'
                else if (l.includes('cancel')) cls = 'text-red-700 dark:text-red-300'
                else if (l.includes('garantia')) cls = 'text-purple-700 dark:text-purple-300'
                else if (l.includes('aguardando') || l.includes('peça')) cls = 'text-amber-700 dark:text-amber-300'
                statusEl = <span className={`text-[10px] font-medium ${cls}`}>{statusS || '-'}</span>
              }
              const osTotal = (o.total ?? o.totalProducts ?? o.valor ?? ((Array.isArray(o.products) ? o.products.reduce((s,p)=> s + ((parseFloat(p.price)||0)*(parseFloat(p.quantity)||0)), 0) : 0)))
              return (
                <div key={o.id}>
                  <div
                    onClick={()=>openEdit(o)}
                    className="px-3 py-3 cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-700/50 text-gray-900 dark:text-gray-100 text-xs space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-bold text-[11px] text-green-700 dark:text-green-500 shrink-0">{formatOSNumber(o)}</span>
                        <span className="font-semibold text-[11px] text-gray-800 dark:text-gray-100 break-all">{o.client || '-'}</span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {(() => {
                          const isFaturada = String(o.status || '').toLowerCase().includes('faturada') ||
                                             String(o.status || '').toLowerCase().includes('finalizada') ||
                                             String(o.status || '').toLowerCase().includes('finalizado')
                          const payments = Array.isArray(o.payments) ? o.payments : []
                          if (!isFaturada || payments.length === 0) return null
                          const icons = payments.slice(0, 3).map((p, idx) => (
                            <span key={`${o.id}-mpay-${idx}`} className="inline-flex items-center">{paymentIcon(p.method)}</span>
                          ))
                          const extra = payments.length > 3 ? `+${payments.length - 3}` : null
                          return (
                            <span className="inline-flex items-center gap-0.5 text-[11px] text-gray-600 dark:text-gray-300" title={payments.map(p => p.method).filter(Boolean).join(', ')}>
                              {icons}{extra && <span className="text-[10px] ml-0.5">{extra}</span>}
                            </span>
                          )
                        })()}
                        <span className="font-bold text-[11px] text-green-700 dark:text-green-500 whitespace-nowrap">
                          {osTotal.toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}
                        </span>
                        <button
                          onClick={(e)=>{ e.stopPropagation(); setRowMenuOpenId(r => r === o.id ? null : o.id); }}
                          className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
                          aria-label="Ações"
                        >
                          <svg className="w-4 h-4 text-gray-500 dark:text-gray-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}><circle cx="12" cy="5" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="12" cy="19" r="1.2"/></svg>
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-x-3 gap-y-1">
                      <div>
                        <div className="text-[9px] uppercase text-gray-500 dark:text-gray-400">Atendente</div>
                        <div className="text-[11px] break-all">{o.attendant || '-'}</div>
                      </div>
                      <div>
                        <div className="text-[9px] uppercase text-gray-500 dark:text-gray-400">Técnico</div>
                        <div className="text-[11px] break-all">{o.technician || '-'}</div>
                      </div>
                      <div>
                        <div className="text-[9px] uppercase text-gray-500 dark:text-gray-400">Modelo</div>
                        <div className="text-[11px] break-all">{o.model || '-'}</div>
                      </div>
                      <div>
                        <div className="text-[9px] uppercase text-gray-500 dark:text-gray-400">Atualizado</div>
                        <div className="text-[11px] whitespace-nowrap">
                          {dateField ? `${dateField.toLocaleDateString('pt-BR')} ${dateField.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})}` : '-'}
                        </div>
                      </div>
                      <div className="col-span-2 pt-1 flex items-center justify-between gap-2">
                        <div className="min-w-0">{statusEl}</div>
                        <div className="text-[10px] text-gray-500 dark:text-gray-400 whitespace-nowrap truncate">
                          <span className="font-medium">Por:</span> {o.updatedBy || o.attendant || '-'}
                        </div>
                      </div>
                    </div>
                  </div>
                  {rowMenuOpenId === o.id && (
                    <div onClick={(e)=>e.stopPropagation()} className="relative z-50 px-3 pb-3">
                      <div className="border dark:border-gray-700 rounded-md shadow bg-white dark:bg-gray-800 py-1 text-xs">
                        {(isOwner || perms.serviceOrders?.edit) && (
                        <button className="w-full text-left px-3 py-2 hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200" onClick={()=>{ openEdit(o); setRowMenuOpenId(null)}}>Editar</button>
                        )}
                        <button className="w-full text-left px-3 py-2 hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200" onClick={()=>{ setShareTargetOrder(o); setShareModalOpen(true); setRowMenuOpenId(null) }}>Compartilhar</button>
                        {(isOwner || perms.serviceOrders?.view) && (
                        <button className="w-full text-left px-3 py-2 hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200" onClick={()=>{ setPrintTargetOrder(o); setPrintModalOpen(true); setRowMenuOpenId(null) }}>Imprimir</button>
                        )}
                        {(isOwner || perms.serviceOrders?.changeStatus) && (
                        <button className="w-full text-left px-3 py-2 hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200" onClick={()=>{ if (o.status && o.status.toLowerCase().includes('faturada')) { showAlert('Não é possível mudar o status de uma O.S. já faturada. Realize o cancelamento do movimento para alterar o status novamente.'); setRowMenuOpenId(null); return; } setStatusTargetOrder(o); setStatusModalOpen(true); setRowMenuOpenId(null) }}>Alterar Status</button>
                        )}
                        {(isOwner || perms.serviceOrders?.delete) && (
                        <button className="w-full text-left px-3 py-2 hover:bg-gray-50 dark:hover:bg-gray-700 text-red-600 dark:text-red-400" onClick={()=>{ handleDeleteOrder(o) }}>Excluir O.S.</button>
                        )}
                        {o.cashLaunched ? (
                          (isOwner || perms.serviceOrders?.invoice) && (
                          <button className="w-full text-left px-3 py-2 hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200" onClick={()=>{ if(!currentCash){ alert('Nenhum caixa aberto.'); return; } removeCashTransactionsByOrder(currentCash.id, o.id).then(()=>updateOrder(o.id, { cashLaunched: false, cashLaunchCashId: null, status: 'Iniciado', payments: [] })).finally(()=>setRowMenuOpenId(null)) }}>Cancelar mov. caixa</button>
                          )
                        ) : (
                          (isOwner || perms.serviceOrders?.invoice) && (
                          <button className="w-full text-left px-3 py-2 hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200" onClick={()=>{ if(!currentCash){ alert('Nenhum caixa aberto. Abra o caixa para lançar.'); return; } setCashTargetOrder(o); setOsPayments([]); setRowMenuOpenId(null); setPayMethodsOpen(true) }}>Faturar no caixa</button>
                          )
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
            {/* Paginação (mobile) */}
            <div className="py-3">
              <Pagination />
            </div>
          </div>

          </>)}
        </>
      ) : (
        // Formulário Nova OS
        <div className="mt-2">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-3">
              <button onClick={()=>setView('list')} className="px-3 py-2 border rounded text-sm text-gray-700 dark:text-gray-200 border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700">← Voltar</button>
            </div>
            <div className="flex items-center gap-2">
              {canChangeStatus && (
              <button 
                type="button" 
                onClick={()=>{ 
                  if (status && status.toLowerCase().includes('faturada')) {
                    showAlert('Não é possível mudar o status de uma O.S. já faturada. Realize o cancelamento do movimento para alterar o status novamente.')
                    return
                  }
                  const t = editingOrderId ? orders.find(o => o.id === editingOrderId) : null
                  setStatusTargetOrder(t || null)
                  setStatusModalOpen(true)
                }} 
                className="px-3 py-2 border rounded text-sm hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200 border-gray-300 dark:border-gray-600"
              >
                Alterar Status
              </button>
              )}
              {(() => {
                const s = String(status||'').trim()
                const l = s.toLowerCase()
                let cls = 'bg-gray-200 text-gray-700 dark:bg-gray-700 dark:text-gray-300'
                
                if (l.includes('cliente lojista') && (l.includes('faturada') || l.includes('finalizada'))) cls = 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300'
                else if (l.includes('finaliz') || l.includes('faturada')) cls = 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300'
                else if (l.includes('cancel')) cls = 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300'
                else if (l.includes('garantia')) cls = 'bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300'
                else if (l.includes('aguardando') || l.includes('peça')) cls = 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'
                
                return <span className={`px-3 py-2 rounded text-sm font-medium ${cls}`}>{s || 'Iniciado'}</span>
              })()}
              {canCreate && (
              <button onClick={()=>{ resetForm(); setView('new') }} className="px-3 py-2 rounded text-sm bg-green-600 text-white hover:bg-green-700 dark:bg-green-600 dark:hover:bg-green-700">+ Nova</button>
              )}
            </div>
          </div>

          {/* Layout responsivo: 1 coluna no mobile, 2 colunas no desktop */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Coluna esquerda */}
            <div className="space-y-6">
              <div className="rounded-lg bg-white dark:bg-gray-800 p-6 shadow dark:shadow-none border dark:border-gray-700">
                <div className="font-semibold text-lg text-gray-900 dark:text-white">Dados Gerais</div>
                <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="text-xs text-gray-600 dark:text-gray-400">Cliente</label>
                    <input disabled={!canEditSafe} readOnly value={client} onClick={()=>{ if (!canEditSafe) return; setClientSelectOpen(true) }} className={`mt-1 w-full border rounded px-3 py-2 text-sm bg-gray-50 dark:bg-gray-700 border-gray-300 dark:border-gray-600 text-gray-900 dark:text-gray-100 placeholder-gray-500 dark:placeholder-gray-400 ${canEditSafe ? 'cursor-pointer hover:bg-white dark:hover:bg-gray-600' : 'opacity-80 cursor-not-allowed'}`} placeholder="Selecionar cliente" />
                  </div>
                  <div>
                    <label className="text-xs text-gray-600 dark:text-gray-400">Técnico</label>
                    <input disabled={!canEditSafe} readOnly value={technician} onClick={()=>{ if (!canEditSafe) return; setTechSelectOpen(true) }} className={`mt-1 w-full border rounded px-3 py-2 text-sm bg-gray-50 dark:bg-gray-700 border-gray-300 dark:border-gray-600 text-gray-900 dark:text-gray-100 placeholder-gray-500 dark:placeholder-gray-400 ${canEditSafe ? 'cursor-pointer hover:bg-white dark:hover:bg-gray-600' : 'opacity-80 cursor-not-allowed'}`} placeholder="Selecionar técnico" />
                  </div>
                  <div>
                    <label className="text-xs text-gray-600 dark:text-gray-400">Atendente</label>
                    <input disabled={!canEditSafe} readOnly value={attendant} onClick={()=>{ if (!canEditSafe) return; setAttendantSelectOpen(true) }} className={`mt-1 w-full border rounded px-3 py-2 text-sm bg-gray-50 dark:bg-gray-700 border-gray-300 dark:border-gray-600 text-gray-900 dark:text-gray-100 placeholder-gray-500 dark:placeholder-gray-400 ${canEditSafe ? 'cursor-pointer hover:bg-white dark:hover:bg-gray-600' : 'opacity-80 cursor-not-allowed'}`} placeholder="Selecionar atendente" />
                  </div>
                  <div>
                    <label className="text-xs text-gray-600 dark:text-gray-400">Data Entrada</label>
                    <input disabled={!canEditSafe} type="datetime-local" value={dateIn} onChange={e=>setDateIn(e.target.value)} className="mt-1 w-full border rounded px-3 py-2 text-sm bg-white dark:bg-gray-700 border-gray-300 dark:border-gray-600 text-gray-900 dark:text-gray-100" />
                  </div>
                  <div>
                    <label className="text-xs text-gray-600 dark:text-gray-400">Previsão de entrega</label>
                    <input disabled={!canEditSafe} type="datetime-local" value={expectedDate} onChange={e=>setExpectedDate(e.target.value)} className="mt-1 w-full border rounded px-3 py-2 text-sm bg-white dark:bg-gray-700 border-gray-300 dark:border-gray-600 text-gray-900 dark:text-gray-100" />
                  </div>
                  <div>
                    <label className="text-xs text-gray-600 dark:text-gray-400">Marca</label>
                    <input disabled={!canEditSafe} value={brand} onChange={e=>setBrand(e.target.value)} className="mt-1 w-full border rounded px-3 py-2 text-sm bg-white dark:bg-gray-700 border-gray-300 dark:border-gray-600 text-gray-900 dark:text-gray-100" />
                  </div>
                  <div>
                    <label className="text-xs text-gray-600 dark:text-gray-400">Modelo</label>
                    <input disabled={!canEditSafe} value={model} onChange={e=>setModel(e.target.value)} className="mt-1 w-full border rounded px-3 py-2 text-sm bg-white dark:bg-gray-700 border-gray-300 dark:border-gray-600 text-gray-900 dark:text-gray-100" />
                  </div>
                  <div>
                    <label className="text-xs text-gray-600 dark:text-gray-400">Número de série</label>
                    <input disabled={!canEditSafe} value={serialNumber} onChange={e=>setSerialNumber(e.target.value)} className="mt-1 w-full border rounded px-3 py-2 text-sm bg-white dark:bg-gray-700 border-gray-300 dark:border-gray-600 text-gray-900 dark:text-gray-100" />
                  </div>
                  <div>
                    <label className="text-xs text-gray-600 dark:text-gray-400">IMEI 1</label>
                    <input disabled={!canEditSafe} value={imei1} onChange={e=>setImei1(e.target.value)} className="mt-1 w-full border rounded px-3 py-2 text-sm bg-white dark:bg-gray-700 border-gray-300 dark:border-gray-600 text-gray-900 dark:text-gray-100" />
                  </div>
                  <div>
                    <label className="text-xs text-gray-600 dark:text-gray-400">IMEI 2</label>
                    <input disabled={!canEditSafe} value={imei2} onChange={e=>setImei2(e.target.value)} className="mt-1 w-full border rounded px-3 py-2 text-sm bg-white dark:bg-gray-700 border-gray-300 dark:border-gray-600 text-gray-900 dark:text-gray-100" />
                  </div>
                </div>
                <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="text-xs text-gray-600 dark:text-gray-400">Equipamento</label>
                    <textarea disabled={!canEditSafe} value={equipment} onChange={e=>setEquipment(e.target.value)} rows={4} className="mt-1 w-full border rounded px-3 py-2 text-sm bg-white dark:bg-gray-700 border-gray-300 dark:border-gray-600 text-gray-900 dark:text-gray-100" />
                  </div>
                  <div>
                    <label className="text-xs text-gray-600 dark:text-gray-400">Problema</label>
                    <textarea disabled={!canEditSafe} value={problem} onChange={e=>setProblem(e.target.value)} rows={4} className="mt-1 w-full border rounded px-3 py-2 text-sm bg-white dark:bg-gray-700 border-gray-300 dark:border-gray-600 text-gray-900 dark:text-gray-100" />
                  </div>
                </div>
                <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="text-xs text-gray-600 dark:text-gray-400">Obs entrada</label>
                    <textarea disabled={!canEditSafe} value={receiptNotes} onChange={e=>setReceiptNotes(e.target.value)} rows={4} className="mt-1 w-full border rounded px-3 py-2 text-sm bg-white dark:bg-gray-700 border-gray-300 dark:border-gray-600 text-gray-900 dark:text-gray-100" />
                  </div>
                  <div>
                    <label className="text-xs text-gray-600 dark:text-gray-400">Observações internas</label>
                    <textarea disabled={!canEditSafe} value={internalNotes} onChange={e=>setInternalNotes(e.target.value)} rows={4} className="mt-1 w-full border rounded px-3 py-2 text-sm bg-white dark:bg-gray-700 border-gray-300 dark:border-gray-600 text-gray-900 dark:text-gray-100" />
                  </div>
                </div>
              </div>

              <div className="rounded-lg bg-white dark:bg-gray-800 p-6 shadow dark:shadow-none border dark:border-gray-700">
                <div className="font-semibold text-lg text-gray-900 dark:text-white">Outros</div>
                {canEditSafe && (
                <div className="mt-4 flex gap-3 flex-wrap">
                  <button type="button" onClick={()=>setUnlockTypeOpen(true)} className="px-3 py-2 border rounded text-sm text-gray-700 dark:text-gray-200 border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700">Adicionar Senha</button>
                  {!selectedChecklist && (
                    <button type="button" onClick={()=>setChecklistSelectOpen(true)} className="px-3 py-2 border rounded text-sm text-gray-700 dark:text-gray-200 border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700">Adicionar Checklist</button>
                  )}
                  <button type="button" onClick={()=>fileInputRef.current && fileInputRef.current.click()} className="px-3 py-2 border rounded text-sm text-gray-700 dark:text-gray-200 border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700">Adicionar Arquivo</button>
                  <input ref={fileInputRef} type="file" accept="image/*" multiple className="hidden" onChange={async (e)=>{
                    const files = Array.from(e.target.files || [])
                    if (editingOrderId) {
                      const cur = Array.isArray(osFiles) ? [...osFiles] : []
                      const toAdd = []
                      for (const f of files) {
                        if (!f || !String(f.type||'').startsWith('image/')) continue
                        const path = `stores/${storeId}/orders/${editingOrderId}/${Date.now()}_${Math.random().toString(36).slice(2)}_${f.name}`
                        const r = ref(storage, path)
                        await uploadBytes(r, f)
                        const url = await getDownloadURL(r)
                        toAdd.push({ url, name: f.name, type: f.type, size: f.size, uploadedAt: new Date() })
                      }
                      const final = [...cur, ...toAdd]
                      await updateOrder(editingOrderId, { files: final })
                      setOsFiles(final)
                    } else {
                      setPendingImageFiles(prev => [...prev, ...files])
                      const previews = files
                        .filter(f => String(f.type||'').startsWith('image/'))
                        .map(f => ({ url: URL.createObjectURL(f), name: f.name, type: f.type, size: f.size, uploadedAt: new Date(), preview: true }))
                      setOsFiles(prev => [...prev, ...previews])
                    }
                    e.target.value = ''
                  }} />
                </div>
                )}
                {osFiles.length > 0 && (
                  <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                    {osFiles.map((f, idx) => (
                      <div key={idx} className="border rounded overflow-hidden bg-white dark:bg-gray-800 relative group">
                        <div className="aspect-video bg-gray-100 dark:bg-gray-700 flex items-center justify-center overflow-hidden">
                          <img src={f.url} alt={f.name} className="w-full h-full object-cover" />
                        </div>
                        <div className="px-2 py-1 text-xs text-gray-700 dark:text-gray-300 truncate">{f.name}</div>
                        {canEditSafe && (
                          <button
                            type="button"
                            onClick={async ()=>{
                              if (f.preview) {
                                setOsFiles(prev => prev.filter((_,i)=>i!==idx))
                                setPendingImageFiles(prev => prev.filter(p => !(p.name===f.name && p.size===f.size)))
                                return
                              }
                              if (editingOrderId) {
                                try {
                                  const r = ref(storage, f.url)
                                  await deleteObject(r)
                                } catch {}
                                const next = osFiles.filter((_,i)=>i!==idx)
                                try { await updateOrder(editingOrderId, { files: next }) } catch {}
                                setOsFiles(next)
                              } else {
                                setOsFiles(prev => prev.filter((_,i)=>i!==idx))
                                setPendingImageFiles(prev => prev.filter(p => !(p.name===f.name && p.size===f.size)))
                              }
                            }}
                            className="absolute top-2 right-2 px-2 py-1 rounded text-xs bg-red-600 text-white opacity-90 hover:bg-red-700"
                          >
                            Excluir
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {selectedChecklist && (
                <div>
                  <div className="font-semibold text-lg mb-2 text-gray-900 dark:text-white">Checklist</div>
                  <div className="bg-gray-50 dark:bg-gray-700/50 p-4 rounded-lg mb-3">
                    <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
                      {(selectedChecklist.questions || []).map((q, idx) => {
                        const isChecked = !!checklistAnswers[q.id]
                        return (
                          <div key={q.id} className="flex items-center gap-1">
                            {isChecked ? (
                              <span className="text-green-500 font-bold">✓</span>
                            ) : (
                              <span className="text-gray-400 font-bold">✕</span>
                            )}
                            <span className={isChecked ? 'text-green-700 dark:text-green-400' : 'text-gray-500 dark:text-gray-400'}>{q.text}</span>
                            {idx < (selectedChecklist.questions || []).length - 1 && (
                              <span className="text-gray-300 dark:text-gray-600 ml-3">|</span>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  </div>
                  {canEditSafe && (
                  <div className="flex gap-3 flex-wrap">
                    <button 
                      type="button" 
                      onClick={()=>setChecklistQuestionsOpen(true)} 
                      className="px-4 py-2 border border-green-500 text-green-600 dark:text-green-400 rounded text-sm hover:bg-green-50 dark:hover:bg-green-900/30 font-medium"
                    >
                      Editar Checklist
                    </button>
                    <button 
                      type="button" 
                      onClick={()=>{
                        setSelectedChecklist(null)
                        setChecklistAnswers({})
                      }} 
                      className="px-4 py-2 border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 rounded text-sm hover:bg-gray-50 dark:hover:bg-gray-700"
                    >
                      Remover Checklist
                    </button>
                  </div>
                  )}
                </div>
              )}

              {unlockType && (
                <div className="rounded-lg bg-white dark:bg-gray-800 p-6 shadow dark:shadow-none border dark:border-gray-700">
                  <div className="font-semibold text-lg text-gray-900 dark:text-white">Senha</div>
                  {unlockType === 'pattern' ? (
                    <div className="mt-3">
                      <PatternPreview pattern={unlockPattern} />
                      {canEditSafe && <div className="mt-3"><button type="button" onClick={()=>setUnlockPattern([])} className="px-3 py-2 border rounded text-sm text-gray-700 dark:text-gray-200 border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700">Redefinir</button></div>}
                    </div>
                  ) : (
                    <div className="mt-3">
                      <div className="text-sm text-gray-700 dark:text-gray-300">{unlockType === 'pin' ? `PIN: ${unlockPin}` : `Senha: ${unlockPassword}`}</div>
                    </div>
                  )}
                  {canEditSafe && <div className="mt-3"><button type="button" onClick={()=>setUnlockTypeOpen(true)} className="px-3 py-2 border rounded text-sm text-gray-700 dark:text-gray-200 border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700">Editar Senha</button></div>}
                </div>
              )}

              <div className="rounded-lg bg-white dark:bg-gray-800 p-6 shadow dark:shadow-none border dark:border-gray-700">
                <div className="font-semibold text-lg text-gray-900 dark:text-white">Serviços</div>
                {osServices.length === 0 ? (
                  <div className="mt-3 text-sm text-gray-600 dark:text-gray-400">Nenhum serviço adicionado...</div>
                ) : (
                  <div className="mt-3">
                    {osServices.map((sv, idx) => (
                      <div key={idx} className="grid grid-cols-[1fr_8rem_2rem] items-center gap-3 py-2 border-b dark:border-gray-700 last:border-0 text-sm text-gray-900 dark:text-gray-100">
                        <div>
                          <div className="font-medium">{sv.name}</div>
                        </div>
                        <div className="text-right">{(sv.price * (sv.quantity||1)).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}</div>
                        {canEditSafe ? (
                          <button type="button" onClick={()=>removeService(idx)} className="text-red-500 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300 font-bold px-1 text-base leading-none" title="Remover serviço">✕</button>
                        ) : <span aria-hidden />}
                      </div>
                    ))}
                  </div>
                )}
                {canEditSafe && (
                  <div className="mt-3"><button type="button" onClick={()=>setServiceSelectOpen(true)} className="px-3 py-2 border rounded text-sm text-gray-700 dark:text-gray-200 border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700">Adicionar Serviço</button></div>
                )}
              </div>

              <div className="rounded-lg bg-white dark:bg-gray-800 p-6 shadow dark:shadow-none border dark:border-gray-700">
                <div className="font-semibold text-lg text-gray-900 dark:text-white">Produtos</div>
                {osProducts.length === 0 ? (
                  <div className="mt-3 text-sm text-gray-600 dark:text-gray-400">Nenhum produto adicionado...</div>
                ) : (
                  <div className="mt-3">
                    {osProducts.map((p, idx) => (
                      <div key={idx} className="grid grid-cols-[1fr_6rem_8rem_auto] items-center gap-3 py-2 border-b dark:border-gray-700 last:border-0 text-sm text-gray-900 dark:text-gray-100">
                        <div>
                          <div className="font-medium">{p.name}</div>
                          {p.variationName && <div className="text-xs text-gray-600 dark:text-gray-400">• {p.variationName}</div>}
                        </div>
                        <div className="text-right">{p.quantity}</div>
                        <div className="text-right">{(p.price * p.quantity).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}</div>
                        {canEditSafe && (
                          <div className="flex items-center justify-end gap-3">
                            <button type="button" onClick={()=>openEditProduct(idx)} className="text-xs font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300">Editar</button>
                            <button type="button" onClick={()=>removeProduct(idx)} className="text-red-500 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300 font-bold px-1" title="Remover produto">✕</button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
                {canEditSafe && (
                  <div className="mt-3"><button type="button" onClick={openAddProduct} className="px-3 py-2 border rounded text-sm text-gray-700 dark:text-gray-200 border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700">Adicionar Produto</button></div>
                )}
              </div>

              <div className="rounded-lg bg-white dark:bg-gray-800 p-6 shadow dark:shadow-none border dark:border-gray-700">
                <div className="font-semibold text-lg text-gray-900 dark:text-white">Adicionais</div>
                <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="text-xs text-gray-600 dark:text-gray-400">Acréscimo (R$)</label>
                    <input 
                      type="number" 
                      min="0" 
                      step="0.01" 
                      value={addition} 
                      onChange={e => setAddition(e.target.value)} 
                      className="mt-1 w-full border rounded px-3 py-2 text-sm bg-white dark:bg-gray-700 border-gray-300 dark:border-gray-600 text-gray-900 dark:text-gray-100" 
                      placeholder="0,00"
                      disabled={isOrderLocked || (!isOwner && !perms.serviceOrders?.changeValues)}
                    />
                  </div>
                  <div>
                    <label className="text-xs text-gray-600 dark:text-gray-400">Desconto (R$)</label>
                    <input 
                      type="number" 
                      min="0" 
                      step="0.01" 
                      value={discount} 
                      onChange={e => setDiscount(e.target.value)} 
                      className="mt-1 w-full border rounded px-3 py-2 text-sm bg-white dark:bg-gray-700 border-gray-300 dark:border-gray-600 text-gray-900 dark:text-gray-100" 
                      placeholder="0,00"
                      disabled={isOrderLocked || (!isOwner && !perms.serviceOrders?.changeValues)}
                    />
                  </div>
                </div>
                {canEditSafe && canChangeValues && (
                  <div className="mt-4">
                    <button  
                      type="button" 
                      onClick={()=>setFeesModalOpen(true)}
                      className="flex items-center gap-2 text-sm text-green-600 hover:text-green-800 font-medium"
                    >
                      <span>💳</span>Adicionar Taxa
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Coluna direita */}
            <div className="space-y-6">
              <div className="rounded-lg bg-white dark:bg-gray-800 p-6 shadow dark:shadow-none border dark:border-gray-700">
                <div className="font-semibold text-lg text-gray-900 dark:text-white">Total</div>
                <div className="mt-4 grid grid-cols-2 md:grid-cols-4 gap-4">
                  <div className="p-3 border dark:border-gray-700 rounded">
                    <div className="text-xs text-gray-500 dark:text-gray-400">Total de serviços</div>
                    <div className="text-right text-gray-900 dark:text-gray-100">{(totalServicesAgg).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}</div>
                  </div>
                  <div className="p-3 border dark:border-gray-700 rounded">
                    <div className="text-xs text-gray-500 dark:text-gray-400">Total de produtos</div>
                    <div className="text-right text-gray-900 dark:text-gray-100">{(totalProductsAgg).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}</div>
                  </div>
                  <div className="p-3 border dark:border-gray-700 rounded">
                    <div className="text-xs text-gray-500 dark:text-gray-400">Taxas</div>
                    <div className="text-right text-gray-900 dark:text-gray-100">{(totalFeesAgg).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}</div>
                  </div>
                  <div className="p-3 border dark:border-gray-700 rounded">
                    <div className="text-xs text-gray-500 dark:text-gray-400">Desconto</div>
                    <div className="text-right text-gray-900 dark:text-gray-100">{(parseFloat(discount||0)).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}</div>
                  </div>
                  <div className="p-3 border dark:border-gray-700 rounded col-span-2 md:col-span-4 bg-gray-50 dark:bg-gray-700/50">
                    <div className="text-xs text-gray-500 dark:text-gray-400 font-bold">Total da OS</div>
                    <div className="text-right font-bold text-lg text-green-600 dark:text-green-400">{(totalProductsAgg + totalServicesAgg + totalFeesAgg + parseFloat(addition||0) - parseFloat(discount||0)).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}</div>
                  </div>
                </div>
                {appliedFees.length > 0 && (
                  <div className="mt-3 px-3 py-2 bg-gray-50 dark:bg-gray-700/50 rounded text-sm space-y-1">
                    <div className="text-xs text-gray-500 dark:text-gray-400 mb-1">Taxas aplicadas:</div>
                    {appliedFees.map((f, idx) => {
                       const val = f.type==='percent' ? ((totalProductsAgg+totalServicesAgg) * (Number(f.value||0)/100)) : Number(f.value||0)
                       return (
                         <div key={idx} className="flex justify-between items-center text-gray-700 dark:text-gray-300">
                           <span>{f.name} {f.type==='percent' ? `(${Number(f.value)}%)` : ''}</span>
                           <div className="flex items-center gap-3">
                             <span>{val.toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}</span>
                             {!isOrderLocked && (
                               <button type="button" onClick={()=>setAppliedFees(prev => prev.filter((_,i)=>i!==idx))} className="text-red-500 hover:text-red-700 dark:text-red-400 dark:hover:text-red-300">✕</button>
                             )}
                           </div>
                         </div>
                       )
                    })}
                  </div>
                )}
              </div>

              <div className="rounded-lg bg-white dark:bg-gray-800 p-6 shadow dark:shadow-none border dark:border-gray-700">
                <div className="font-semibold text-lg text-gray-900 dark:text-white">Pagamento</div>
                <div className="mt-4">
                  <label className="text-sm text-gray-600 dark:text-gray-400 block mb-2">Método de pagamento pré estabelecido com cliente</label>
                  <div className="flex flex-wrap gap-2">
                    {['Dinheiro', 'Cartão', 'Pix'].map(method => {
                      const isSelected = Array.isArray(paymentInfo) && paymentInfo.includes(method)
                      return (
                        <button
                          key={method}
                          type="button"
                          disabled={!canEditSafe}
                          onClick={() => {
                            if (!canEditSafe) return
                            setPaymentInfo(prev => {
                              const arr = Array.isArray(prev) ? prev : []
                              if (arr.includes(method)) {
                                return arr.filter(m => m !== method)
                              } else {
                                return [...arr, method]
                              }
                            })
                          }}
                          className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors border ${
                            isSelected
                              ? 'bg-green-600 text-white border-green-600 shadow-sm'
                              : 'bg-white dark:bg-gray-700 text-gray-700 dark:text-gray-200 border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-600'
                          } ${!canEditSafe ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}
                        >
                          {method === 'Dinheiro' && '💵 '}
                          {method === 'Cartão' && '💳 '}
                          {method === 'Pix' && '💠 '}
                          {method}
                        </button>
                      )
                    })}
                  </div>
                </div>
              </div>

              <div className="rounded-lg bg-white dark:bg-gray-800 p-6 shadow dark:shadow-none border dark:border-gray-700">
                <div className="font-semibold text-lg text-gray-900 dark:text-white">Obs saída</div>
                <textarea
                  rows={3}
                  disabled={!canEditSafe}
                  value={observations}
                  onChange={e => setObservations(e.target.value)}
                  className="mt-3 w-full border rounded px-3 py-2 text-sm bg-white dark:bg-gray-700 border-gray-300 dark:border-gray-600 text-gray-900 dark:text-gray-100 placeholder-gray-500 dark:placeholder-gray-400"
                  placeholder="Obs saída"
                />
                <div className="mt-6">
                  <div className="text-sm text-gray-600 dark:text-gray-400">Informações de garantia</div>
                  <textarea rows={6} value={warrantyInfo} onChange={e=>setWarrantyInfo(e.target.value)} disabled={!canEditSafe} className="mt-2 w-full border rounded px-3 py-2 text-sm bg-white dark:bg-gray-700 border-gray-300 dark:border-gray-600 text-gray-900 dark:text-gray-100 placeholder-gray-500 dark:placeholder-gray-400" />
                </div>
                <div className="mt-6 flex items-center justify-end gap-3 flex-wrap">
                  {canEditSafe && (
                    <>
                      <button disabled={saving} type="button" className="px-3 py-2 border rounded text-sm text-gray-700 dark:text-gray-200 border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-60 inline-flex items-center gap-2" onClick={()=>handleSaveAttempt(true)}>{saving && <SaveSpinner />}{saving ? 'Salvando...' : 'Salvar e Imprimir'}</button>
                      <button disabled={saving} type="button" onClick={()=>handleSaveAttempt(false)} className="px-3 py-2 rounded text-sm bg-green-600 text-white hover:bg-green-700 dark:bg-green-600 dark:hover:bg-green-700 disabled:opacity-60 inline-flex items-center gap-2">{saving && <SaveSpinner />}{saving ? 'Salvando...' : 'Salvar'}</button>
                    </>
                  )}
                  {isOrderLocked && editingOrderId && (
                    <div className="flex-1 text-right">
                      <div className="inline-flex items-center gap-2 px-4 py-2 rounded bg-amber-50 dark:bg-amber-900/30 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-sm font-medium">
                        <span>📄</span>
                        <span>O.S. faturada/finalizada. Para editar, antes cancele o faturamento / movimento de caixa.</span>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Modais */}
          {addProdOpen && (
            <AddProductModal
              open={addProdOpen}
              onClose={closeAddProductModal}
              product={selectedProduct}
              variation={selectedVariation}
              isEditing={editingProductIndex !== null}
              canChangeValues={canChangeValues}
              onOpenSelect={()=>{
                setProdSelectOpen(true)
              }}
              onOpenVariation={()=>{
                if(selectedProduct && selectedProduct.variations > 0 && selectedProduct.variationsData && selectedProduct.variationsData.length > 0){
                  setVarSelectOpen(true)
                }
              }}
              qty={qtyInput}
              setQty={setQtyInput}
              price={priceInput}
              setPrice={setPriceInput}
              onConfirm={()=>{
                if(!selectedProduct) return;

                const q = parseFloat(qtyInput)||1
                const isEditingProduct = editingProductIndex !== null
                const currentVariationName = selectedVariation ? (selectedVariation.name || selectedVariation.label) : null
                
                const currentInList = osProducts
                  .filter((p, index) => index !== editingProductIndex && p.productId === selectedProduct.id && p.variationName === currentVariationName)
                  .reduce((acc, p) => acc + (parseFloat(p.quantity) || 0), 0)

                // Na edição, o estoque atual do banco já está sem a reserva original desta O.S.
                // Por isso, a validação deve considerar apenas o quanto o total final ultrapassa
                // o que já existia originalmente salvo para esse mesmo produto/variação.
                const originalReservedTotal = originalOsProducts
                  .filter((p) => p.productId === selectedProduct.id && p.variationName === currentVariationName)
                  .reduce((acc, p) => acc + (parseFloat(p.quantity) || 0), 0)

                const finalRequestedTotal = Number(currentInList) + Number(q)
                const pendingInList = Math.max(0, Number(finalRequestedTotal) - Number(originalReservedTotal))

                const maxStock = getUnifiedProductStock(selectedProduct)

                if (pendingInList > maxStock) {
                   showAlert(`Estoque insuficiente para adicionar essa quantidade. Você já tem ${currentInList} na lista e o total adicional disponível é ${maxStock}.`)
                   return
                }

                const unitCost = parseFloat(selectedVariation?.cost ?? selectedVariation?.purchasePrice ?? selectedProduct?.cost ?? selectedProduct?.purchasePrice ?? 0) || 0
                const item = {
                  productId: selectedProduct.id,
                  name: selectedProduct.name,
                  variationName: currentVariationName,
                  price: parseFloat(priceInput)||0,
                  quantity: q,
                  cost: unitCost,
                  costTotal: unitCost * q,
                }
                if (isEditingProduct) {
                  setOsProducts(prev => prev.map((existing, index) => index === editingProductIndex ? item : existing))
                } else {
                  setOsProducts(prev=>[...prev, item])
                }
                closeAddProductModal()
              }}
            />
          )}
          {prodSelectOpen && (
            <SelectProductModal
              open={prodSelectOpen}
              onClose={()=>setProdSelectOpen(false)}
              products={cachedProducts || productsAll}
              priceIndex={activeStore?.serviceOrderSettings?.defaultPriceIndex || 0}
              showStock={activeStore?.serviceOrderSettings?.showStockInSelection || false}
              reservedList={pendingReservedProducts}
              onChoose={(p)=>{
                const defIdx = activeStore?.serviceOrderSettings?.defaultPriceIndex || 0
                const reservedQty = pendingReservedProducts
                  .filter(it => it.productId === p.id)
                  .reduce((s, it) => s + (parseFloat(it.quantity) || 0), 0)
                
                // Sempre que o usuário escolhe um produto NOVO (mesmo no modo edição),
                // desliga o flag de "skip autofill" para preço ser atualizado corretamente
                // e reseta quantidade para 1 (comportamento padrão igual ao adicionar)
                skipNextProductPriceAutofillRef.current = false
                if (editingProductIndex !== null) {
                  setQtyInput(1)
                }

                // Tentativa de auto-seleção baseada na configuração
                if (defIdx > 0 && p.variationsData && p.variationsData[defIdx]) {
                  const variation = p.variationsData[defIdx]
                  let effectiveStock = getUnifiedProductStock(p)
                  effectiveStock = Math.max(0, effectiveStock - reservedQty)

                  // Verificar se a variação está ativa e tem estoque
                  if (variation.active !== false && effectiveStock > 0) {
                    setSelectedProduct(p)
                    setSelectedVariation({ ...variation, stock: effectiveStock, stockInitial: effectiveStock })

                    // Atualiza o preço explicitamente para evitar delay/flicker
                    const price = variation.promoPrice ?? variation.salePrice ?? variation.price ?? 0
                    setPriceInput(String(price))

                    setProdSelectOpen(false)
                    setAddProdOpen(true)
                    return
                  }
                }

                setSelectedProduct(p)
                setSelectedVariation(null)
                setProdSelectOpen(false)
                // Verificar se o produto tem variações
                if(p.variations > 0 && p.variationsData && p.variationsData.length > 0){
                  setVarSelectOpen(true)
                } else {
                  const currentStock = Math.max(0, getUnifiedProductStock(p) - reservedQty)
                  if (currentStock <= 0) {
                    showAlert('Produto com estoque zerado. Não é possível adicionar.')
                    return
                  }
                  setAddProdOpen(true)
                }
              }}
              onNew={()=>{ setProdSelectOpen(false); setNewProductOpen(true) }}
            />
          )}
          {varSelectOpen && (
            <SelectVariationModal
              open={varSelectOpen}
              onClose={()=>setVarSelectOpen(false)}
              product={selectedProduct}
              reservedList={pendingReservedProducts}
              onChoose={(variation)=>{
                // Reseta flag de skip autofill quando escolhe nova variação (mesmo no modo edição)
                skipNextProductPriceAutofillRef.current = false
                let effectiveStock = getUnifiedProductStock(selectedProduct)
                const reservedQty = pendingReservedProducts
                  .filter(it => it.productId === selectedProduct?.id)
                  .reduce((s, it) => s + (parseFloat(it.quantity) || 0), 0)
                effectiveStock = Math.max(0, effectiveStock - reservedQty)

                if (effectiveStock <= 0) {
                  showAlert('Variação com estoque zerado. Não é possível adicionar.')
                  return
                }
                setSelectedVariation({ ...variation, stock: effectiveStock, stockInitial: effectiveStock })
                setVarSelectOpen(false)
                setAddProdOpen(true)
              }}
            />
          )}
          <NewProductModal 
            open={newProductOpen} 
            onClose={()=>setNewProductOpen(false)} 
            categories={categories} 
            suppliers={suppliers} 
            storeId={storeId} 
            canCreateCategory={isOwner || perms.categories?.create}
            canCreateSupplier={isOwner || perms.suppliers?.create}
          />
          {clientSelectOpen && (
            <SelectClientModal
              open={clientSelectOpen}
              onClose={()=>setClientSelectOpen(false)}
              storeId={storeId}
              onChoose={(c)=>{ setClient(c.name||''); setClientSelectOpen(false) }}
              onNew={(isOwner || perms.clients?.create) ? ()=>{ setClientSelectOpen(false); setNewClientOpen(true) } : undefined}
            />
          )}
          <NewClientModal
            open={newClientOpen}
            onClose={()=>setNewClientOpen(false)}
            storeId={storeId}
            user={user}
            onSuccess={async (newC) => {
              setClient(newC.name || '')
              setNewClientOpen(false)
            }}
          />
          {techSelectOpen && (
            <SelectClientModal
              open={techSelectOpen}
              onClose={()=>setTechSelectOpen(false)}
              clients={techniciansList}
              onChoose={(u)=>{ setTechnician(u.name||''); setTechSelectOpen(false) }}
              title="Selecionar Técnico"
              emptyLabel="Nenhum técnico encontrado"
              searchPlaceholder="Pesquisar técnico..."
            />
          )}
          {attendantSelectOpen && (
            <SelectClientModal
              open={attendantSelectOpen}
              onClose={()=>setAttendantSelectOpen(false)}
              clients={attendantsList}
              onChoose={(u)=>{ setAttendant(u.name||''); setAttendantSelectOpen(false) }}
              title="Selecionar Atendente"
              emptyLabel="Nenhum atendente encontrado"
              searchPlaceholder="Pesquisar atendente..."
            />
          )}
          {unlockTypeOpen && (
            <UnlockTypeModal
              open={unlockTypeOpen}
              onClose={()=>setUnlockTypeOpen(false)}
              onChoose={(t)=>{
                setUnlockType(t)
                setUnlockTypeOpen(false)
                if (t === 'pattern') setPatternModalOpen(true)
                else { setTextUnlockOpen(true) }
              }}
            />
          )}
          {patternModalOpen && (
            <DrawPatternModal
              open={patternModalOpen}
              onClose={()=>setPatternModalOpen(false)}
              initial={unlockPattern}
              onConfirm={(p)=>{ setUnlockPattern(p); setPatternModalOpen(false) }}
            />
          )}
          {textUnlockOpen && (
            <TextUnlockModal
              open={textUnlockOpen}
              type={unlockType}
              initialValue={unlockType==='pin' ? unlockPin : unlockPassword}
              onClose={()=>setTextUnlockOpen(false)}
              onConfirm={(v)=>{
                if (unlockType==='pin') setUnlockPin(v)
                else setUnlockPassword(v)
                setTextUnlockOpen(false)
              }}
            />
          )}
          {serviceSelectOpen && (
            <SelectServiceModal
              open={serviceSelectOpen}
              onClose={()=>setServiceSelectOpen(false)}
              services={servicesAll.filter(sv => sv.active)}
              onChoose={(sv)=>{
                const unitCost = Number(sv.cost || 0)
                const qty = 1
                setOsServices(prev => [...prev, {
                  serviceId: sv.id,
                  name: sv.name,
                  price: Number(sv.price||0),
                  quantity: qty,
                  cost: unitCost,
                  unitCost: unitCost,
                  purchasePrice: unitCost,
                  costPrice: unitCost,
                  precoCusto: unitCost,
                  custo: unitCost,
                  costTotal: unitCost * qty,
                }])
                setServiceSelectOpen(false)
              }}
            />
          )}
          {checklistSelectOpen && (
            <SelectChecklistModal
              open={checklistSelectOpen}
              onClose={()=>setChecklistSelectOpen(false)}
              checklists={activeStore?.serviceOrderSettings?.checklists || []}
              onChoose={(cl)=>{
                 setSelectedChecklist(cl)
                 setChecklistAnswers({})
                 setChecklistSelectOpen(false)
                 setChecklistQuestionsOpen(true)
               }}
             />
           )}
           {checklistQuestionsOpen && (
             <ChecklistQuestionsModal
               open={checklistQuestionsOpen}
               onClose={()=>setChecklistQuestionsOpen(false)}
               checklist={selectedChecklist}
               initialAnswers={checklistAnswers}
               onConfirm={(answers) => {
                 setChecklistAnswers(answers)
                 setChecklistQuestionsOpen(false)
               }}
             />
           )}
         </div>
       )}
      <SelectColumnsModal
        open={selectColumnsOpen}
        onClose={()=>setSelectColumnsOpen(false)}
        columns={osColumns}
        onSave={(cols)=>{ setOsColumns(cols); setSelectColumnsOpen(false) }}
        onReset={()=>setOsColumns(osDefaultColumns)}
      />
      <ChooseFinalStatusModal
        open={chooseFinalStatusOpen}
        onClose={() => {
          setChooseFinalStatusOpen(false)
          setFinalStatusTarget(null)
          setCashTargetOrder(null)
        }}
        onChoose={async (statusChosen) => {
          // Close immediately for better UX
          setChooseFinalStatusOpen(false)

          if (!finalStatusTarget) return

          try {
            if (finalStatusTarget.isNewOrder) {
              await handleSave(statusChosen, finalStatusTarget.payments)
            } else if (finalStatusTarget.orderId) {
              const { orderId, cashId, payments } = finalStatusTarget
              const order = orders.find(o => o.id === orderId)
              const orderNumber = order ? (order.osNumber || order.number || 'OS') : 'OS'

              // Atualizar status da OS (os pagamentos já foram persistidos no documento da OS)
              await updateOrder(orderId, {
                status: statusChosen,
                cashLaunched: true,
                cashLaunchCashId: cashId,
                payments: Array.isArray(payments) ? payments : [],
                updatedAt: new Date(),
                updatedBy: user?.name || attendant || 'Sistema'
              })
            }
          } catch (e) {
            console.error(e)
            alert('Erro ao finalizar faturamento da OS')
          } finally {
            setFinalStatusTarget(null)
            setCashTargetOrder(null)
          }
        }}
      />
      {alertModalOpen && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 backdrop-blur-sm">
          <div className="bg-white dark:bg-gray-800 rounded-lg shadow-xl w-full max-w-sm p-6 relative animate-in fade-in zoom-in duration-200 border dark:border-gray-700">
            <div className="flex flex-col items-center text-center">
              <div className="w-16 h-16 bg-red-50 dark:bg-red-900/20 rounded-full flex items-center justify-center mb-4">
                <span className="text-3xl text-red-500 dark:text-red-400">⚠️</span>
              </div>
              <h3 className="text-lg font-semibold text-gray-800 dark:text-white mb-2">Atenção</h3>
              <p className="text-gray-600 dark:text-gray-300 mb-6">{alertMessage}</p>
              <button 
                onClick={() => setAlertModalOpen(false)}
                className="w-full py-2.5 bg-gray-800 hover:bg-gray-900 dark:bg-gray-700 dark:hover:bg-gray-600 text-white rounded font-medium transition-colors"
              >
                Entendi
              </button>
            </div>
          </div>
        </div>
      )}
      {feesModalOpen && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40">
          <div className="bg-white dark:bg-gray-800 rounded-lg shadow-xl w-full max-w-md">
            <div className="p-4 border-b dark:border-gray-700">
              <div className="text-lg font-semibold text-gray-800 dark:text-white text-center">Adicionar taxas</div>
            </div>
            <div className="p-4 space-y-2">
              {availableFees.map(f => {
                const selected = appliedFees.some(af => af.id === f.id)
                return (
                  <button
                    key={f.id}
                    onClick={() => {
                      if (selected) {
                        setAppliedFees(prev => prev.filter(af => af.id !== f.id))
                      } else {
                        setAppliedFees(prev => [...prev, { id: f.id, name: f.name, type: f.type, value: Number(f.value||0) }])
                      }
                    }}
                    className={`w-full px-4 py-3 rounded text-sm flex items-center justify-between ${selected ? 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400' : 'bg-gray-100 text-gray-800 hover:bg-gray-200 dark:bg-gray-700 dark:text-gray-200 dark:hover:bg-gray-600'}`}
                  >
                    <span className="truncate">{f.name}</span>
                    <span className="shrink-0">{f.type==='percent' ? `${Number(f.value||0)}%` : Number(f.value||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}</span>
                  </button>
                )
              })}
              {availableFees.length === 0 && (
                <div className="text-sm text-gray-500 dark:text-gray-400">Nenhuma taxa configurada (Configurações → Taxas adicionais).</div>
              )}
            </div>
            <div className="p-4 border-t dark:border-gray-700 bg-gray-50 dark:bg-gray-700/50 flex items-center gap-3">
              <button
                onClick={() => setFeesModalOpen(false)}
                className="flex-1 py-2 text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-700 rounded text-sm font-medium"
              >
                ← Voltar
              </button>
              <button
                onClick={() => setFeesModalOpen(false)}
                className="flex-1 py-2 bg-green-600 text-white rounded text-sm font-medium hover:bg-green-700 dark:bg-green-600 dark:hover:bg-green-700"
              >
                Salvar
              </button>
            </div>
          </div>
        </div>
      )}
      <ShareOrderModal
        open={shareModalOpen}
        onClose={()=>setShareModalOpen(false)}
        order={shareTargetOrder}
        store={store}
      />
      {settingsModalOpen && (
        <ServiceOrderSettingsModal 
          store={activeStore} 
          onClose={() => setSettingsModalOpen(false)} 
        />
      )}
      {printSettingsOpen && (
        <div className="fixed inset-0 z-[1200] flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white dark:bg-gray-800 w-full max-w-3xl max-h-[90vh] rounded-lg shadow-2xl overflow-hidden border dark:border-gray-700 flex flex-col">
            <div className="p-4 border-b dark:border-gray-700 flex items-center justify-between">
              <div className="text-lg font-semibold text-gray-900 dark:text-white">Impressão</div>
              <button
                onClick={() => setPrintSettingsOpen(false)}
                className="p-2 text-gray-500 hover:text-gray-700 rounded hover:bg-gray-100 dark:text-gray-400 dark:hover:text-gray-200 dark:hover:bg-gray-700"
              >
                ✕
              </button>
            </div>

            <div className="p-4 overflow-auto">
              {osPrintError && (
                <div className="mb-4 p-3 rounded border border-red-200 bg-red-50 text-sm text-red-700 dark:border-red-900/40 dark:bg-red-900/20 dark:text-red-300">
                  {osPrintError}
                </div>
              )}

              <div className="space-y-6">
                <div className="border dark:border-gray-700 rounded-lg p-4">
                  <div className="text-sm font-semibold text-gray-900 dark:text-white">Empresa</div>
                  <div className="mt-3 space-y-3">
                    <Toggle label="Mostrar logo" checked={!!osPrintConfig.company.showLogo} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, company: { ...prev.company, showLogo: v } }))} />
                    <Toggle label="Mostrar nome" checked={!!osPrintConfig.company.showName} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, company: { ...prev.company, showName: v } }))} />
                    <Toggle label="Mostrar CNPJ" checked={!!osPrintConfig.company.showCnpj} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, company: { ...prev.company, showCnpj: v } }))} />
                    <Toggle label="Mostrar e-mail" checked={!!osPrintConfig.company.showEmail} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, company: { ...prev.company, showEmail: v } }))} />
                    <Toggle label="Mostrar telefone/WhatsApp" checked={!!osPrintConfig.company.showWhatsapp} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, company: { ...prev.company, showWhatsapp: v } }))} />
                    <Toggle label="Mostrar endereço" checked={!!osPrintConfig.company.showAddress} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, company: { ...prev.company, showAddress: v } }))} />
                  </div>
                </div>

                <div className="border dark:border-gray-700 rounded-lg p-4">
                  <div className="text-sm font-semibold text-gray-900 dark:text-white">Ordem de Serviço</div>
                  <div className="mt-3 space-y-3">
                    <Toggle label="Mostrar título" checked={!!osPrintConfig.order.showTitle} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, order: { ...prev.order, showTitle: v } }))} />
                    <Toggle label="Mostrar número" checked={!!osPrintConfig.order.showNumber} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, order: { ...prev.order, showNumber: v } }))} />
                    <Toggle label="Mostrar data" checked={!!osPrintConfig.order.showDate} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, order: { ...prev.order, showDate: v } }))} />
                    <Toggle label="Mostrar atendente" checked={!!osPrintConfig.order.showAttendant} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, order: { ...prev.order, showAttendant: v } }))} />
                    <Toggle label="Mostrar técnico" checked={!!osPrintConfig.order.showTechnician} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, order: { ...prev.order, showTechnician: v } }))} />
                  </div>
                </div>

                <div className="border dark:border-gray-700 rounded-lg p-4">
                  <div className="text-sm font-semibold text-gray-900 dark:text-white">Cliente</div>
                  <div className="mt-3 space-y-3">
                    <Toggle label="Mostrar seção do cliente" checked={!!osPrintConfig.client.showSection} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, client: { ...prev.client, showSection: v } }))} />
                    <Toggle label="Mostrar nome" checked={!!osPrintConfig.client.showName} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, client: { ...prev.client, showName: v } }))} />
                    <Toggle label="Mostrar código" checked={!!osPrintConfig.client.showCode} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, client: { ...prev.client, showCode: v } }))} />
                    <Toggle label="Mostrar CPF" checked={!!osPrintConfig.client.showCpf} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, client: { ...prev.client, showCpf: v } }))} />
                    <Toggle label="Mostrar CNPJ" checked={!!osPrintConfig.client.showCnpj} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, client: { ...prev.client, showCnpj: v } }))} />
                    <Toggle label="Mostrar telefone" checked={!!osPrintConfig.client.showPhone} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, client: { ...prev.client, showPhone: v } }))} />
                    <Toggle label="Mostrar WhatsApp" checked={!!osPrintConfig.client.showWhatsapp} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, client: { ...prev.client, showWhatsapp: v } }))} />
                    <Toggle label="Mostrar e-mail" checked={!!osPrintConfig.client.showEmail} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, client: { ...prev.client, showEmail: v } }))} />
                    <Toggle label="Mostrar CEP" checked={!!osPrintConfig.client.showCep} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, client: { ...prev.client, showCep: v } }))} />
                    <Toggle label="Mostrar endereço" checked={!!osPrintConfig.client.showAddress} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, client: { ...prev.client, showAddress: v } }))} />
                    <Toggle label="Mostrar número" checked={!!osPrintConfig.client.showNumber} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, client: { ...prev.client, showNumber: v } }))} />
                    <Toggle label="Mostrar complemento" checked={!!osPrintConfig.client.showComplement} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, client: { ...prev.client, showComplement: v } }))} />
                    <Toggle label="Mostrar bairro" checked={!!osPrintConfig.client.showNeighborhood} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, client: { ...prev.client, showNeighborhood: v } }))} />
                    <Toggle label="Mostrar cidade" checked={!!osPrintConfig.client.showCity} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, client: { ...prev.client, showCity: v } }))} />
                    <Toggle label="Mostrar estado" checked={!!osPrintConfig.client.showState} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, client: { ...prev.client, showState: v } }))} />
                    <Toggle label="Mostrar identidade/RG" checked={!!osPrintConfig.client.showIdentity} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, client: { ...prev.client, showIdentity: v } }))} />
                    <Toggle label="Mostrar indicador IE" checked={!!osPrintConfig.client.showStateRegistrationIndicator} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, client: { ...prev.client, showStateRegistrationIndicator: v } }))} />
                    <Toggle label="Mostrar nome da mãe" checked={!!osPrintConfig.client.showMotherName} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, client: { ...prev.client, showMotherName: v } }))} />
                    <Toggle label="Mostrar data de nascimento" checked={!!osPrintConfig.client.showBirthDate} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, client: { ...prev.client, showBirthDate: v } }))} />
                    <Toggle label="Mostrar observações do cliente" checked={!!osPrintConfig.client.showNotes} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, client: { ...prev.client, showNotes: v } }))} />
                  </div>
                </div>

                <div className="border dark:border-gray-700 rounded-lg p-4">
                  <div className="text-sm font-semibold text-gray-900 dark:text-white">Aparelho</div>
                  <div className="mt-3 space-y-3">
                    <Toggle label="Mostrar seção do aparelho" checked={!!osPrintConfig.device.showSection} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, device: { ...prev.device, showSection: v } }))} />
                    <Toggle label="Mostrar aparelho" checked={!!osPrintConfig.device.showEquipment} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, device: { ...prev.device, showEquipment: v } }))} />
                    <Toggle label="Mostrar marca" checked={!!osPrintConfig.device.showBrand} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, device: { ...prev.device, showBrand: v } }))} />
                    <Toggle label="Mostrar modelo" checked={!!osPrintConfig.device.showModel} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, device: { ...prev.device, showModel: v } }))} />
                    <Toggle label="Mostrar serial" checked={!!osPrintConfig.device.showSerial} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, device: { ...prev.device, showSerial: v } }))} />
                    <Toggle label="Mostrar IMEI 1" checked={!!osPrintConfig.device.showImei1} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, device: { ...prev.device, showImei1: v } }))} />
                    <Toggle label="Mostrar IMEI 2" checked={!!osPrintConfig.device.showImei2} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, device: { ...prev.device, showImei2: v } }))} />
                    <Toggle label="Mostrar senha" checked={!!osPrintConfig.device.showPassword} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, device: { ...prev.device, showPassword: v } }))} />
                    <Toggle label="Mostrar defeito" checked={!!osPrintConfig.device.showProblem} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, device: { ...prev.device, showProblem: v } }))} />
                  </div>
                </div>

                <div className="border dark:border-gray-700 rounded-lg p-4">
                  <div className="text-sm font-semibold text-gray-900 dark:text-white">Checklist</div>
                  <div className="mt-3 space-y-3">
                    <Toggle label="Mostrar checklist" checked={!!osPrintConfig.checklist.showSection} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, checklist: { ...prev.checklist, showSection: v } }))} />
                  </div>
                </div>

                <div className="border dark:border-gray-700 rounded-lg p-4">
                  <div className="text-sm font-semibold text-gray-900 dark:text-white">Produtos / Serviços</div>
                  <div className="mt-3 space-y-3">
                    <Toggle label="Mostrar produtos/serviços" checked={!!osPrintConfig.items.showSection} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, items: { ...prev.items, showSection: v } }))} />
                    <Toggle label="Mostrar produtos" checked={!!osPrintConfig.items.showProducts} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, items: { ...prev.items, showProducts: v } }))} />
                    <Toggle label="Mostrar serviços" checked={!!osPrintConfig.items.showServices} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, items: { ...prev.items, showServices: v } }))} />
                    <Toggle label="Mostrar quantidade" checked={!!osPrintConfig.items.showQty} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, items: { ...prev.items, showQty: v } }))} />
                    <Toggle label="Mostrar valor un." checked={!!osPrintConfig.items.showUnitPrice} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, items: { ...prev.items, showUnitPrice: v } }))} />
                    <Toggle label="Mostrar total" checked={!!osPrintConfig.items.showTotal} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, items: { ...prev.items, showTotal: v } }))} />
                  </div>
                </div>

                <div className="border dark:border-gray-700 rounded-lg p-4">
                  <div className="text-sm font-semibold text-gray-900 dark:text-white">Observações</div>
                  <div className="mt-3 space-y-3">
                    <Toggle label="Mostrar observações" checked={!!osPrintConfig.observations.showSection} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, observations: { ...prev.observations, showSection: v } }))} />
                  </div>
                </div>

                <div className="border dark:border-gray-700 rounded-lg p-4">
                  <div className="text-sm font-semibold text-gray-900 dark:text-white">Totais</div>
                  <div className="mt-3 space-y-3">
                    <Toggle label="Mostrar totais" checked={!!osPrintConfig.totals.showSection} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, totals: { ...prev.totals, showSection: v } }))} />
                    <Toggle label="Mostrar desconto" checked={!!osPrintConfig.totals.showDiscount} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, totals: { ...prev.totals, showDiscount: v } }))} />
                    <Toggle label="Mostrar acréscimo" checked={!!osPrintConfig.totals.showAddition} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, totals: { ...prev.totals, showAddition: v } }))} />
                    <Toggle label="Mostrar total" checked={!!osPrintConfig.totals.showTotal} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, totals: { ...prev.totals, showTotal: v } }))} />
                  </div>
                </div>

                <div className="border dark:border-gray-700 rounded-lg p-4">
                  <div className="text-sm font-semibold text-gray-900 dark:text-white">Pagamentos</div>
                  <div className="mt-3 space-y-3">
                    <Toggle label="Mostrar pagamentos" checked={!!osPrintConfig.payments.showSection} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, payments: { ...prev.payments, showSection: v } }))} />
                  </div>
                </div>

                <div className="border dark:border-gray-700 rounded-lg p-4">
                  <div className="text-sm font-semibold text-gray-900 dark:text-white">Assinaturas</div>
                  <div className="mt-3 space-y-3">
                    <Toggle label="Mostrar assinatura do cliente" checked={!!osPrintConfig.signatures.showClient} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, signatures: { ...prev.signatures, showClient: v } }))} />
                  </div>
                </div>

                <div className="border dark:border-gray-700 rounded-lg p-4">
                  <div className="text-sm font-semibold text-gray-900 dark:text-white">Termo de garantia</div>
                  <div className="mt-3 space-y-3">
                    <Toggle label="Mostrar termo de garantia" checked={!!osPrintConfig.warranty.showSection} onChange={(v) => setOsPrintConfig(prev => ({ ...prev, warranty: { ...prev.warranty, showSection: v } }))} />
                  </div>
                </div>
              </div>
            </div>

            <div className="p-4 border-t dark:border-gray-700 bg-gray-50 dark:bg-gray-700/50 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setOsPrintConfig(DEFAULT_OS_PRINT_CONFIG)}
                className="px-3 py-2 border rounded text-sm text-gray-700 dark:text-gray-200 border-gray-300 dark:border-gray-600 hover:bg-gray-100 dark:hover:bg-gray-700"
                disabled={osPrintSaving}
              >
                Restaurar padrão
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPrintSettingsOpen(false)}
                  className="px-3 py-2 border rounded text-sm text-gray-700 dark:text-gray-200 border-gray-300 dark:border-gray-600 hover:bg-gray-100 dark:hover:bg-gray-700"
                  disabled={osPrintSaving}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const sid = storeId || activeStore?.id
                    if (!sid) {
                      setOsPrintError('Loja não encontrada para salvar as configurações.')
                      return
                    }
                    setOsPrintSaving(true)
                    setOsPrintError('')
                    try {
                      await updateStore(sid, { serviceOrderPrintConfig: osPrintConfig })
                      setPrintSettingsOpen(false)
                    } catch (e) {
                      setOsPrintError('Erro ao salvar as configurações de impressão.')
                    } finally {
                      setOsPrintSaving(false)
                    }
                  }}
                  className="px-4 py-2 rounded text-sm bg-green-600 text-white hover:bg-green-700 disabled:opacity-60 inline-flex items-center gap-2"
                  disabled={osPrintSaving}
                >
                  {osPrintSaving && <SaveSpinner />}{osPrintSaving ? 'Salvando...' : 'Salvar'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {printModalOpen && (
        <ServiceOrderPrintModal
          open={printModalOpen}
          onClose={() => setPrintModalOpen(false)}
          order={printTargetOrder}
          store={activeStore}
          products={cachedProducts || productsAll}
        />
      )}
    </div>
  )
}

function FiltersModal({ open, onClose, clientName, technicianName, attendantName, statuses, availableStatuses, onChooseClient, onChooseTechnician, onChooseAttendant, onToggleStatus, onClear, onApply }){
  if (!open) return null
  const allStatuses = availableStatuses || DEFAULT_STATUSES
  return (
    <div className="fixed inset-0 bg-black/30 flex items-center justify-center z-[2000]">
      <div className="bg-white dark:bg-gray-800 rounded-lg shadow-lg w-[640px] max-w-[95vw]">
        <div className="flex items-center justify-between p-4 border-b dark:border-gray-700">
          <h3 className="font-semibold text-lg text-gray-900 dark:text-white">Filtrar</h3>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200">✕</button>
        </div>
        <div className="p-4 space-y-4">
          <div>
            <label className="text-xs text-gray-600 dark:text-gray-400">Cliente</label>
            <button type="button" onClick={onChooseClient} className="mt-1 w-full border dark:border-gray-600 rounded px-3 py-2 text-sm text-left flex items-center justify-between bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100">
              <span>{clientName ? clientName : 'Selecionar'}</span>
              <span>›</span>
            </button>
          </div>
          <div>
            <label className="text-xs text-gray-600 dark:text-gray-400">Técnico</label>
            <button type="button" onClick={onChooseTechnician} className="mt-1 w-full border dark:border-gray-600 rounded px-3 py-2 text-sm text-left flex items-center justify-between bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100">
              <span>{technicianName ? technicianName : 'Selecionar'}</span>
              <span>›</span>
            </button>
          </div>
          <div>
            <label className="text-xs text-gray-600 dark:text-gray-400">Atendente</label>
            <button type="button" onClick={onChooseAttendant} className="mt-1 w-full border dark:border-gray-600 rounded px-3 py-2 text-sm text-left flex items-center justify-between bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100">
              <span>{attendantName ? attendantName : 'Selecionar'}</span>
              <span>›</span>
            </button>
          </div>
          <div>
            <div className="text-xs text-gray-600 dark:text-gray-400 mb-2">Status:</div>
            <div className="flex flex-wrap gap-2">
              {allStatuses.map(s => {
                const selected = (statuses || []).includes(s)
                return (
                  <button
                    key={s}
                    type="button"
                    onClick={()=>onToggleStatus && onToggleStatus(s)}
                    className={`px-3 py-1 rounded-full text-xs border ${selected ? 'bg-green-100 text-green-700 border-green-200 dark:bg-green-900/30 dark:text-green-300 dark:border-green-800' : 'bg-gray-100 text-gray-700 border-gray-200 dark:bg-gray-700 dark:text-gray-300 dark:border-gray-600'}`}
                  >
                    {s}
                  </button>
                )
              })}
            </div>
            <div className="mt-3">
              <button type="button" onClick={onClear} className="text-sm text-green-600 dark:text-green-400">Limpar Filtros</button>
            </div>
          </div>
        </div>
        <div className="p-4 border-t dark:border-gray-700 flex items-center justify-end gap-2">
          <button type="button" onClick={onClose} className="px-3 py-2 border dark:border-gray-600 rounded text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700">Cancelar</button>
          <button type="button" onClick={onApply} className="px-3 py-2 rounded text-sm bg-green-600 text-white hover:bg-green-700 dark:bg-green-600 dark:hover:bg-green-700">Filtrar</button>
        </div>
      </div>
    </div>
  )
}

function UpdateStatusModal({ open, onClose, statuses: propStatuses, initialDate, initialStatus, internalNotes, receiptNotes, onConfirm }){
  const [date, setDate] = useState(initialDate || '')
  const [statusSel, setStatusSel] = useState(initialStatus || 'Iniciado')
  const [internal, setInternal] = useState(internalNotes || '')
  const [receipt, setReceipt] = useState(receiptNotes || '')
  if (!open) return null

  const statuses = propStatuses || DEFAULT_STATUSES

  return (
    <div className="fixed inset-0 bg-black/30 flex items-center justify-center z-50">
      <div className="bg-white dark:bg-gray-800 rounded-lg shadow-lg w-[640px] max-w-[95vw]">
        <div className="flex items-center justify-between p-4 border-b dark:border-gray-700">
          <h3 className="font-semibold text-lg text-gray-900 dark:text-white">Atualizar Status</h3>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200">✕</button>
        </div>
        <div className="p-4 space-y-4">
          <div>
            <label className="text-xs text-gray-600 dark:text-gray-400">Data de Entrada</label>
            <input type="datetime-local" value={date} onChange={e=>setDate(e.target.value)} className="mt-1 w-full border dark:border-gray-600 rounded px-3 py-2 text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100" />
          </div>
          <div>
            <label className="text-xs text-gray-600 dark:text-gray-400">Status</label>
            <select value={statusSel} onChange={e=>setStatusSel(e.target.value)} className="mt-1 w-full border dark:border-gray-600 rounded px-3 py-2 text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100">
              {statuses.map(s => (<option key={s} value={s}>{s}</option>))}
            </select>
          </div>
          <div>
            <label className="text-xs text-gray-600 dark:text-gray-400">Observações Internas</label>
            <textarea rows={3} value={internal} onChange={e=>setInternal(e.target.value)} className="mt-1 w-full border dark:border-gray-600 rounded px-3 py-2 text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 placeholder-gray-500 dark:placeholder-gray-400" />
          </div>
          <div>
            <label className="text-xs text-gray-600 dark:text-gray-400">Observações para o cliente</label>
            <textarea rows={3} value={receipt} onChange={e=>setReceipt(e.target.value)} className="mt-1 w-full border dark:border-gray-600 rounded px-3 py-2 text-sm bg-white dark:bg-gray-700 border-gray-300 dark:border-gray-600 text-gray-900 dark:text-gray-100 placeholder-gray-500 dark:placeholder-gray-400" />
          </div>
          <div className="text-xs text-gray-600 dark:text-gray-400">* As informações acima serão atualizadas após confirmar.</div>
        </div>
        <div className="p-4 border-t dark:border-gray-700 flex items-center justify-end gap-2">
          <button type="button" onClick={onClose} className="px-3 py-2 border dark:border-gray-600 rounded text-sm text-gray-700 dark:text-gray-200 border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700">Cancelar</button>
          <button
            type="button"
            onClick={()=>onConfirm && onConfirm({
              status: statusSel,
              dateIn: date || '',
              internalNotes: internal,
              receiptNotes: receipt,
            })}
            className="px-3 py-2 rounded text-sm bg-green-600 text-white hover:bg-green-700 dark:bg-green-600 dark:hover:bg-green-700"
          >Confirmar</button>
        </div>
      </div>
    </div>
  )
}

function UnlockTypeModal({ open, onClose, onChoose }){
  if (!open) return null
  return (
    <div className="fixed inset-0 bg-black/30 flex items-center justify-center z-50">
      <div className="bg-white dark:bg-gray-800 rounded-lg shadow-lg w-[420px] max-w-[95vw]">
        <div className="flex items-center justify-between p-4 border-b dark:border-gray-700">
          <h3 className="font-semibold text-lg text-gray-900 dark:text-white">Adicionar Senha</h3>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200">✕</button>
        </div>
        <div className="p-4 grid grid-cols-1 gap-3">
          <button className="px-3 py-2 border rounded text-sm text-gray-700 dark:text-gray-200 border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700" onClick={()=>onChoose && onChoose('pattern')}>Padrão</button>
          <button className="px-3 py-2 border rounded text-sm text-gray-700 dark:text-gray-200 border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700" onClick={()=>onChoose && onChoose('pin')}>PIN</button>
          <button className="px-3 py-2 border rounded text-sm text-gray-700 dark:text-gray-200 border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700" onClick={()=>onChoose && onChoose('password')}>Senha</button>
        </div>
        <div className="p-4 border-t dark:border-gray-700 flex items-center justify-end">
          <button type="button" onClick={onClose} className="px-3 py-2 border rounded text-sm text-gray-700 dark:text-gray-200 border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700">Cancelar</button>
        </div>
      </div>
    </div>
  )
}

function DrawPatternModal({ open, onClose, initial, onConfirm }){
  const ref = React.useRef(null)
  const [points, setPoints] = useState([])
  const [centers, setCenters] = useState({})
  const [drawing, setDrawing] = useState(false)
  useEffect(()=>{ setPoints(Array.isArray(initial)?initial:[]) },[initial])
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const w = rect.width
    const h = rect.height
    const gapX = w/4
    const gapY = h/4
    const map = {}
    let idx = 1
    for(let r=1;r<=3;r++){
      for(let c=1;c<=3;c++){
        map[idx] = { x: gapX*c, y: gapY*r }
        idx++
      }
    }
    setCenters(map)
  }, [ref.current])
  const addPoint = (i) => {
    if (!drawing) return
    setPoints(prev => prev.includes(i) ? prev : [...prev, i])
  }
  if (!open) return null
  return (
    <div className="fixed inset-0 bg-black/30 flex items-center justify-center z-50">
      <div className="bg-white dark:bg-gray-800 rounded-lg shadow-lg w-[520px] max-w-[95vw]">
        <div className="flex items-center justify-between p-4 border-b dark:border-gray-700">
          <h3 className="font-semibold text-lg text-gray-900 dark:text-white">Desenhe o padrão de desbloqueio</h3>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200">✕</button>
        </div>
        <div className="p-6 flex items-center justify-center">
          <div
            ref={ref}
            className="relative w-[300px] h-[300px] select-none"
            onMouseDown={()=>setDrawing(true)}
            onMouseUp={()=>setDrawing(false)}
            onMouseLeave={()=>setDrawing(false)}
            onTouchStart={()=>setDrawing(true)}
            onTouchEnd={()=>setDrawing(false)}
          >
            <svg className="absolute inset-0 w-full h-full pointer-events-none">
              {points.map((p, idx) => {
                const a = centers[p]
                const b = centers[points[idx+1]]
                if (!a || !b) return null
                return <line key={`${p}-${idx}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#16a34a" strokeWidth="6" />
              })}
            </svg>
            {[...Array(9)].map((_, i) => {
              const id = i+1
              const c = centers[id] || { x: 0, y: 0 }
              const active = points.includes(id)
              return (
                <button
                  key={id}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 w-8 h-8 rounded-full ${active ? 'bg-green-600' : 'bg-green-100 dark:bg-green-900/30'}`}
                  style={{ left: c.x, top: c.y }}
                  onMouseEnter={()=>addPoint(id)}
                  onTouchMove={(e)=>{
                    const t = e.changedTouches?.[0]
                    if (!t || !drawing) return
                    const rect = ref.current.getBoundingClientRect()
                    const x = t.clientX - rect.left
                    const y = t.clientY - rect.top
                    let near = null
                    Object.entries(centers).forEach(([k, v]) => {
                      const dx = v.x - x
                      const dy = v.y - y
                      const d = Math.sqrt(dx*dx + dy*dy)
                      if (d < 24) near = parseInt(k,10)
                    })
                    if (near) addPoint(near)
                  }}
                  onMouseDown={()=>{ setDrawing(true); addPoint(id) }}
                >
                  {active && (
                    <span className="text-white text-xs font-semibold">{points.indexOf(id)+1}</span>
                  )}
                </button>
              )
            })}
          </div>
        </div>
        <div className="p-4 border-t dark:border-gray-700 flex items-center justify-end gap-2">
          <button type="button" onClick={onClose} className="px-3 py-2 border rounded text-sm text-gray-700 dark:text-gray-200 border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700">Cancelar</button>
          <button type="button" onClick={()=>onConfirm && onConfirm(points)} className="px-3 py-2 rounded text-sm bg-green-600 text-white hover:bg-green-700 dark:bg-green-600 dark:hover:bg-green-700">Confirmar</button>
        </div>
      </div>
    </div>
  )
}

function TextUnlockModal({ open, onClose, type, initialValue, onConfirm }){
  const [val, setVal] = useState(initialValue || '')
  if (!open) return null
  return (
    <div className="fixed inset-0 bg-black/30 flex items-center justify-center z-50">
      <div className="bg-white dark:bg-gray-800 rounded-lg shadow-lg w-[520px] max-w-[95vw]">
        <div className="flex items-center justify-between p-4 border-b dark:border-gray-700">
          <h3 className="font-semibold text-lg text-gray-900 dark:text-white">{type==='pin' ? 'Digite o PIN' : 'Digite a senha'}</h3>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200">✕</button>
        </div>
        <div className="p-6">
          <input
            value={val}
            onChange={e=>setVal(e.target.value)}
            className="w-full border rounded px-3 py-2 text-sm bg-white dark:bg-gray-700 border-gray-300 dark:border-gray-600 text-gray-900 dark:text-gray-100 placeholder-gray-500 dark:placeholder-gray-400"
            placeholder={type==='pin' ? 'PIN do aparelho' : 'Senha do aparelho'}
            inputMode={type==='pin' ? 'numeric' : 'text'}
          />
        </div>
        <div className="p-4 border-t dark:border-gray-700 flex items-center justify-end gap-2">
          <button type="button" onClick={onClose} className="px-3 py-2 border rounded text-sm text-gray-700 dark:text-gray-200 border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700">Cancelar</button>
          <button type="button" onClick={()=>onConfirm && onConfirm(val)} className="px-3 py-2 rounded text-sm bg-green-600 text-white hover:bg-green-700 dark:bg-green-600 dark:hover:bg-green-700">Confirmar</button>
        </div>
      </div>
    </div>
  )
}

function PatternPreview({ pattern }){
  const ref = React.useRef(null)
  const [centers, setCenters] = useState({})
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const w = rect.width
    const h = rect.height
    const gapX = w/4
    const gapY = h/4
    const map = {}
    let idx = 1
    for(let r=1;r<=3;r++){
      for(let c=1;c<=3;c++){
        map[idx] = { x: gapX*c, y: gapY*r }
        idx++
      }
    }
    setCenters(map)
  }, [ref.current])
  return (
    <div className="relative w-[220px] h-[220px]" ref={ref}>
      <svg className="absolute inset-0 w-full h-full">
        {pattern.map((p, idx) => {
          const a = centers[p]
          const b = centers[pattern[idx+1]]
          if (!a || !b) return null
          return <line key={`${p}-${idx}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#16a34a" strokeWidth="6" />
        })}
      </svg>
      {[...Array(9)].map((_, i) => {
        const id = i+1
        const c = centers[id] || { x: 0, y: 0 }
        const active = pattern.includes(id)
        return (
          <div
            key={id}
            className={`absolute -translate-x-1/2 -translate-y-1/2 w-8 h-8 rounded-full ${active ? 'bg-green-600' : 'bg-green-100 dark:bg-green-900/30'} flex items-center justify-center`}
            style={{ left: c.x, top: c.y }}
          >
            {active && <span className="text-white text-xs font-semibold">{pattern.indexOf(id)+1}</span>}
          </div>
        )
      })}
    </div>
  )
}

function NewServiceModal({ open, onClose, initial, onConfirm }){
  const [name, setName] = useState(initial?.name || '')
  const [cost, setCost] = useState(String(initial?.cost ?? 0))
  const [price, setPrice] = useState(String(initial?.price ?? 0))
  const [active, setActive] = useState(initial?.active ?? true)
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    setName(initial?.name || '')
    setCost(String(initial?.cost ?? 0))
    setPrice(String(initial?.price ?? 0))
    setActive(initial?.active ?? true)
    setSaving(false)
  }, [initial])
  if (!open) return null
  return (
    <div className="fixed inset-0 bg-black/30 flex items-center justify-center z-50">
      <div className="bg-white dark:bg-gray-800 rounded-lg shadow-lg w-[520px] max-w-[95vw]">
        <div className="flex items-center justify-between p-4 border-b dark:border-gray-700">
          <h3 className="font-semibold text-lg text-gray-900 dark:text-white">Serviço</h3>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200">✕</button>
        </div>
        <div className="p-4 space-y-4">
          <div>
            <label className="text-xs text-gray-600 dark:text-gray-400">Nome</label>
            <input value={name} onChange={e=>setName(e.target.value)} className="mt-1 w-full border rounded px-3 py-2 text-sm bg-white dark:bg-gray-700 border-gray-300 dark:border-gray-600 text-gray-900 dark:text-gray-100 placeholder-gray-500 dark:placeholder-gray-400" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-gray-600 dark:text-gray-400">Custo do serviço</label>
              <input value={cost} onChange={e=>setCost(e.target.value)} className="mt-1 w-full border rounded px-3 py-2 text-sm bg-white dark:bg-gray-700 border-gray-300 dark:border-gray-600 text-gray-900 dark:text-gray-100 placeholder-gray-500 dark:placeholder-gray-400" />
            </div>
            <div>
              <label className="text-xs text-gray-600 dark:text-gray-400">Preço</label>
              <input value={price} onChange={e=>setPrice(e.target.value)} className="mt-1 w-full border rounded px-3 py-2 text-sm bg-white dark:bg-gray-700 border-gray-300 dark:border-gray-600 text-gray-900 dark:text-gray-100 placeholder-gray-500 dark:placeholder-gray-400" />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <PrettyCheckbox id="sv-active" checked={active} onChange={e=>setActive(e.target.checked)} />
            <label htmlFor="sv-active" className="text-sm leading-none text-gray-700 dark:text-gray-300">Ativo</label>
          </div>
        </div>
        <div className="p-4 border-t dark:border-gray-700 flex items-center justify-end gap-2">
          <button type="button" onClick={onClose} className="px-3 py-2 border rounded text-sm text-gray-700 dark:text-gray-200 border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700">Cancelar</button>
          <button
            type="button"
            disabled={saving}
            onClick={async ()=>{
              if (saving || !onConfirm) return
              setSaving(true)
              try {
                await onConfirm({ name: name.trim(), cost: parseFloat(cost)||0, price: parseFloat(price)||0, active })
              } finally {
                setSaving(false)
              }
            }}
            className="px-3 py-2 rounded text-sm bg-green-600 text-white hover:bg-green-700 dark:bg-green-600 dark:hover:bg-green-700 disabled:opacity-60 inline-flex items-center gap-2"
          >{saving && <SaveSpinner />}{saving ? 'Salvando...' : 'Confirmar'}</button>
        </div>
      </div>
    </div>
  )
}

function SelectServiceModal({ open, onClose, services, onChoose }){
  const [query, setQuery] = useState('')
  if (!open) return null
  const filtered = (services||[]).filter(sv => (sv.name||'').toLowerCase().includes(query.trim().toLowerCase()))
  return (
    <div className="fixed inset-0 bg-black/30 flex items-center justify-center z-50">
      <div className="bg-white dark:bg-gray-800 rounded-lg shadow-lg w-[680px] max-w-[95vw]">
        <div className="flex items-center justify-between p-4 border-b dark:border-gray-700">
          <h3 className="font-semibold text-lg text-gray-900 dark:text-white">Selecionar Serviço</h3>
          <button onClick={()=>onClose && onClose()} className="text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200">✕</button>
        </div>
        <div className="p-4">
          <input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Pesquisar..." className="w-full border rounded px-3 py-2 text-sm bg-white dark:bg-gray-700 border-gray-300 dark:border-gray-600 text-gray-900 dark:text-gray-100 placeholder-gray-500 dark:placeholder-gray-400" />
          <div className="mt-3 max-h-[60vh] overflow-y-auto custom-scrollbar">
            {filtered.map(sv => (
              <div key={sv.id} className="grid grid-cols-[1fr_8rem] items-center gap-3 px-2 py-3 border-b dark:border-gray-700 last:border-0 text-sm cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-700/50 text-gray-900 dark:text-gray-100" onClick={()=>onChoose && onChoose(sv)}>
                <div>
                  <div className="font-medium">{sv.name}</div>
                </div>
                <div className="text-right">{Number(sv.price||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}</div>
              </div>
            ))}
            {filtered.length===0 && (<div className="text-sm text-gray-600 dark:text-gray-400 px-2 py-3">Nenhum serviço encontrado.</div>)}
          </div>
        </div>
        <div className="p-4 border-t dark:border-gray-700 flex items-center justify-end">
          <button type="button" onClick={onClose} className="px-3 py-2 border rounded text-sm text-gray-700 dark:text-gray-200 border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700">Voltar</button>
        </div>
      </div>
    </div>
  )
}

function AddProductModal({ open, onClose, product, variation, onOpenSelect, onOpenVariation, qty, setQty, price, setPrice, onConfirm, canChangeValues, isEditing = false }){
  if(!open) return null
  
  const hasVariations = product && product.variations > 0 && product.variationsData && product.variationsData.length > 0
  
  return (
    <div className="fixed inset-0 bg-black/30 flex items-center justify-center z-50">
      <div className="bg-white dark:bg-gray-800 rounded-lg shadow-lg w-[640px] max-w-[95vw]">
        <div className="flex items-center justify-between p-4 border-b dark:border-gray-700">
          <h3 className="font-semibold text-lg text-gray-900 dark:text-white">{isEditing ? 'Editar Produto' : 'Adicionar Produto'}</h3>
          <button onClick={onClose} className="text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200">✕</button>
        </div>
        <div className="p-4 space-y-4">
          <div>
            <label className="text-xs text-gray-600 dark:text-gray-400">Produto</label>
            <button type="button" onClick={onOpenSelect} className="mt-1 w-full border dark:border-gray-600 rounded px-3 py-2 text-sm text-left flex items-center justify-between bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 hover:bg-gray-50 dark:hover:bg-gray-600/50 transition-colors">
              <span className="truncate pr-2">{product ? product.name : 'Selecionar produto'}</span>
              <span className="text-gray-400 dark:text-gray-300 shrink-0">›</span>
            </button>
          </div>
          {hasVariations && (
            <div>
              <label className="text-xs text-gray-600 dark:text-gray-400">Variação</label>
              <button 
                type="button" 
                onClick={onOpenVariation} 
                className="mt-1 w-full border dark:border-gray-600 rounded px-3 py-2 text-sm text-left flex items-center justify-between bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 hover:bg-gray-50 dark:hover:bg-gray-600/50 transition-colors"
              >
                <span className="truncate pr-2">{variation ? (variation.name || variation.label) : 'Selecionar variação'}</span>
                <span className="text-gray-400 dark:text-gray-300 shrink-0">›</span>
              </button>
            </div>
          )}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-xs text-gray-600 dark:text-gray-400">Quantidade</label>
              <input type="number" min="1" step="1" value={qty} onChange={e=>setQty(e.target.value)} className="mt-1 w-full border dark:border-gray-600 rounded px-3 py-2 text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100" />
            </div>
            <div>
              <label className="text-xs text-gray-600 dark:text-gray-400">Preço</label>
              <input type="number" step="0.01" value={price} onChange={e=>setPrice(e.target.value)} className="mt-1 w-full border dark:border-gray-600 rounded px-3 py-2 text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100" disabled={!canChangeValues} />
            </div>
          </div>
        </div>
        <div className="p-4 border-t dark:border-gray-700 flex items-center justify-end gap-2">
          <button type="button" onClick={onClose} className="px-3 py-2 border dark:border-gray-600 rounded text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700">Cancelar</button>
          <button type="button" onClick={onConfirm} className="px-3 py-2 rounded text-sm bg-green-600 text-white hover:bg-green-700 dark:bg-green-600 dark:hover:bg-green-700">{isEditing ? 'Salvar' : 'Confirmar'}</button>
        </div>
      </div>
    </div>
  )
}

function SelectProductModal({ open, onClose, products, onChoose, onNew, priceIndex = 0, showStock = false, reservedList = [] }){
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(20)

  useEffect(() => {
    if (open) {
      setLimit(20)
      setQuery('')
    }
  }, [open])

  if(!open) return null
  
  const q = query.trim().toLowerCase()
  const filtered = (products||[]).filter(p => {
    if (p.active === false) return false
    if (!q) return true
    const name = String(p.name || '').toLowerCase()
    const code = String(p.code || '').toLowerCase()
    const reference = String(p.reference || '').toLowerCase()
    const barcode = String(p.barcode || '').toLowerCase()
    return (
      name.includes(q) ||
      code.includes(q) ||
      reference.includes(q) ||
      barcode.includes(q)
    )
  })
  const displayed = filtered.slice(0, limit)
  const hasMore = filtered.length > limit

  const getPrice = (p) => {
    // Se tiver variação correspondente ao índice
    if (priceIndex > 0 && p.variationsData && p.variationsData[priceIndex]) {
      const v = p.variationsData[priceIndex]
      return v.salePrice ?? v.price ?? 0
    }
    // Fallback padrão
    return p.priceMin ?? p.salePrice ?? 0
  }

  const getReservedQty = (p) => {
    if (!Array.isArray(reservedList) || reservedList.length === 0) return 0
    return reservedList
      .filter(it => it.productId === p.id)
      .reduce((s, it) => s + (parseFloat(it.quantity) || 0), 0)
  }

  const getStock = (p) => {
    const raw = getUnifiedProductStock(p)
    const reserved = getReservedQty(p)
    return Math.max(0, raw - reserved)
  }

  return (
    <div className="fixed inset-0 bg-black/30 flex items-center justify-center z-50">
      <div className="bg-white dark:bg-gray-800 rounded-lg shadow-lg w-[680px] max-w-[95vw]">
        <div className="flex items-center justify-between p-4 border-b dark:border-gray-700">
          <h3 className="font-semibold text-lg text-gray-900 dark:text-white">Selecionar Produto</h3>
          <button onClick={onNew} className="px-3 py-1 rounded text-xs bg-green-600 text-white hover:bg-green-700">+ Novo</button>
        </div>
        <div className="p-4">
          <input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Pesquisar por nome, código, referência ou EAN..." className="w-full border dark:border-gray-600 rounded px-3 py-2 text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 placeholder-gray-500 dark:placeholder-gray-400" />
          <div className="mt-3 max-h-[60vh] overflow-y-auto">
            {displayed.map(p => {
              const metaBits = []
              if (p.reference) metaBits.push(`Ref. ${p.reference}`)
              if (p.code) metaBits.push(`Cód. ${p.code}`)
              if (p.barcode) metaBits.push(p.barcode)
              return (
                <div key={p.id} className="grid grid-cols-[1fr_auto] items-center gap-3 px-2 py-3 border-b dark:border-gray-700 last:border-0 text-sm cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-900 dark:text-gray-100" onClick={()=>onChoose(p)}>
                  <div>
                    <div className="font-medium">{p.name}</div>
                    {metaBits.length > 0 && (
                      <div className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5 font-mono tracking-tight">
                        {metaBits.join(' • ')}
                      </div>
                    )}
                  </div>
                  <div className="text-right flex flex-col items-end">
                    <div>{Number(getPrice(p)).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}</div>
                    {showStock && (
                      <div className={`text-xs ${getStock(p) > 0 ? 'text-green-600 dark:text-green-400' : 'text-red-500'}`}>
                        {getStock(p)} un.
                      </div>
                    )}
                  </div>
                </div>
              )
            })}
            {hasMore && (
              <button 
                onClick={() => setLimit(l => l + 20)}
                className="w-full py-3 text-sm text-center text-green-600 dark:text-green-400 hover:bg-green-50 dark:hover:bg-green-900/20 rounded-lg font-medium transition-colors mt-2"
              >
                Carregar mais...
              </button>
            )}
            {filtered.length===0 && (<div className="text-sm text-gray-600 dark:text-gray-400 px-2 py-3">Nenhum produto encontrado.</div>)}
          </div>
        </div>
        <div className="p-4 border-t dark:border-gray-700 flex items-center justify-end">
          <button type="button" onClick={onClose} className="px-3 py-2 border dark:border-gray-600 rounded text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700">Voltar</button>
        </div>
      </div>
    </div>
  )
}
