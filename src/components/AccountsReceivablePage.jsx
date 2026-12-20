import React, { useState, useEffect, useMemo } from 'react'
import { todayLocalKey } from '../lib/finance'
import { listenAccountsReceivable, addAccountReceivable, updateAccountReceivable, removeAccountReceivable } from '../services/accountsReceivable'
import NewAccountReceivableModal from './NewAccountReceivableModal'
import SalesDateFilterModal from './SalesDateFilterModal'
import { PaymentMethodsModal, PaymentAmountModal } from './PaymentModals'
import { listenCurrentCash, addCashTransaction } from '../services/cash'
import { listenClients } from '../services/clients'
import SaveSpinner from './SaveSpinner'

const money = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const dateStr = (d) => {
  if (!d) return '-'
  if (typeof d === 'string' && d.includes('-')) {
    const [y, m, day] = d.split('-')
    return `${day}/${m}/${y}`
  }
  if (d?.toDate) {
    try {
      const dt = d.toDate()
      const yy = String(dt.getFullYear())
      const mm = String(dt.getMonth() + 1).padStart(2, '0')
      const dd = String(dt.getDate()).padStart(2, '0')
      return `${dd}/${mm}/${yy}`
    } catch {
      return '-'
    }
  }
  if (d instanceof Date) {
    const yy = String(d.getFullYear())
    const mm = String(d.getMonth() + 1).padStart(2, '0')
    const dd = String(d.getDate()).padStart(2, '0')
    return `${dd}/${mm}/${yy}`
  }
  return '-'
}
const dueDateToTimestamp = (d) => {
  if (!d) return Number.MAX_SAFE_INTEGER
  if (typeof d === 'string' && d.includes('-')) {
    const t = new Date(d + 'T12:00:00').getTime()
    return isNaN(t) ? Number.MAX_SAFE_INTEGER : t
  }
  if (d?.toDate) {
    try { return d.toDate().getTime() } catch { return Number.MAX_SAFE_INTEGER }
  }
  if (d instanceof Date) return d.getTime()
  return Number.MAX_SAFE_INTEGER
}

export default function AccountsReceivablePage({ storeId, user, store }) {
  const isOwner = !user?.memberId
  const perms = user?.permissions || {}
  const [accounts, setAccounts] = useState([])
  const [search, setSearch] = useState('')
  const [filterType, setFilterType] = useState('pending') // 'pending' (A Receber), 'all' (Todos)
  
  const [dateFilterOpen, setDateFilterOpen] = useState(false)
  const [dateRange, setDateRange] = useState({ label: 'Todos', start: null, end: null })

  const [isModalOpen, setIsModalOpen] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [editingAccount, setEditingAccount] = useState(null)
  const [modalPrefillData, setModalPrefillData] = useState(null)
  const [modalMode, setModalMode] = useState('create')
  const [modalTitleOverride, setModalTitleOverride] = useState('')
  const [clients, setClients] = useState([])
  
  // Dropdown e Modal Type
  const [isDropdownOpen, setIsDropdownOpen] = useState(false)
  const [modalType, setModalType] = useState('receivable') // 'receivable' or 'credit'
  const [detailGroup, setDetailGroup] = useState(null)
  const [detailTab, setDetailTab] = useState('receivable')
  const [selectedDetailIds, setSelectedDetailIds] = useState(new Set())
  const [detailMenuOpenId, setDetailMenuOpenId] = useState(null)
  const [detailMenuPos, setDetailMenuPos] = useState(null)
  const [printMenuOpen, setPrintMenuOpen] = useState(false)
  const [currentCash, setCurrentCash] = useState(null)
  const [receiveTargetAccounts, setReceiveTargetAccounts] = useState([])
  const [receivePayments, setReceivePayments] = useState([])
  const [receiveInfoOpen, setReceiveInfoOpen] = useState(false)
  const [receivePayMethodsOpen, setReceivePayMethodsOpen] = useState(false)
  const [receiveSelectedMethod, setReceiveSelectedMethod] = useState(null)
  const [receivePayAmountOpen, setReceivePayAmountOpen] = useState(false)
  const [receivePayAmountInput, setReceivePayAmountInput] = useState('')
  const [receivePayError, setReceivePayError] = useState('')
  const [receiveTotal, setReceiveTotal] = useState(0)

  useEffect(() => {
    const unsub = listenAccountsReceivable((items) => {
      setAccounts(items)
    }, storeId)
    return () => unsub()
  }, [storeId])

  useEffect(() => {
    const unsub = listenCurrentCash(storeId, (cash) => {
      setCurrentCash(cash)
    })
    return () => unsub && unsub()
  }, [storeId])

  useEffect(() => {
    if (!storeId) return
    const unsub = listenClients((items) => {
      setClients(items)
    }, storeId)
    return () => unsub && unsub()
  }, [storeId])

  useEffect(() => {
    setSelectedDetailIds(new Set())
    setDetailMenuOpenId(null)
    setDetailMenuPos(null)
  }, [detailGroup, detailTab])

  useEffect(() => {
    if (!detailMenuOpenId) return
    const close = () => {
      setDetailMenuOpenId(null)
      setDetailMenuPos(null)
    }
    const onKeyDown = (e) => {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [detailMenuOpenId])

  const escapeHtml = (str) => {
    if (!str) return ''
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;')
  }

  const clientsById = useMemo(() => {
    const map = new Map()
    ;(clients || []).forEach(client => {
      const id = String(client?.id || '').trim()
      if (!id) return
      map.set(id, client)
    })
    return map
  }, [clients])

  const getResolvedClientName = (item) => {
    const clientId = String(item?.clientId || '').trim()
    if (clientId) {
      const client = clientsById.get(clientId)
      if (client?.name) return client.name
    }
    return String(item?.clientName || '').trim() || 'Cliente Sem Nome'
  }

  const getClientGroupKey = (item) => {
    const clientId = String(item?.clientId || '').trim()
    if (clientId) return `id:${clientId}`
    return `name:${String(item?.clientName || '').trim() || 'Cliente Sem Nome'}`
  }

  const openCreateModal = (type) => {
    setModalType(type)
    setModalMode('create')
    setModalTitleOverride('')
    setModalPrefillData(null)
    setEditingAccount(null)
    setIsModalOpen(true)
  }

  const openEditModal = (acc) => {
    setModalType(acc.type || 'receivable')
    setModalMode('edit')
    setModalTitleOverride('')
    setModalPrefillData(null)
    setEditingAccount(acc)
    setIsModalOpen(true)
  }

  const openAddInstallmentModal = (acc) => {
    if (!acc) return
    setModalType(acc.type || 'receivable')
    setModalMode('create')
    setModalTitleOverride('Adicionar Parcela')
    setEditingAccount(null)
    setModalPrefillData({
      clientId: acc.clientId || null,
      clientName: getResolvedClientName(acc),
      description: acc.description || 'Conta a Receber',
      details: acc.details || '',
      dueDate: acc.dueDate || '',
      value: acc.remainingValue ?? acc.value ?? ''
    })
    setIsModalOpen(true)
  }

  const handlePrintReceivables = () => {
    if (!detailGroup) return

    const iframe = document.createElement('iframe')
    iframe.style.position = 'absolute'
    iframe.style.width = '0'
    iframe.style.height = '0'
    iframe.style.border = 'none'
    document.body.appendChild(iframe)

    const doc = iframe.contentWindow.document
    const clientName = getResolvedClientName(detailGroup)
    
    // Sort items by due date
    const sortedItems = [...detailItems].sort((a, b) => {
      if (!a.dueDate) return 1
      if (!b.dueDate) return -1
      return a.dueDate.localeCompare(b.dueDate)
    })

    const rowsHtml = sortedItems.map(acc => {
      const remaining = acc.remainingValue ?? (acc.value - (acc.paidValue || 0))
      const isOverdue = acc.status === 'pending' && acc.dueDate && acc.dueDate < detailToday
      const statusText = acc.status === 'paid' ? 'RECEBIDO' : (isOverdue ? 'VENCIDO' : 'A RECEBER')
      const statusColor = acc.status === 'paid' ? '#16a34a' : (isOverdue ? '#dc2626' : '#ea580c')

      return `
        <tr>
          <td>${escapeHtml(acc.description || acc.id)}</td>
          <td class="text-right">${money(acc.value)}</td>
          <td class="text-right">${money(acc.paidValue || 0)}</td>
          <td class="text-right">${money(remaining)}</td>
          <td class="text-center">${dateStr(acc.dueDate)}</td>
          <td class="text-center"><span style="color: ${statusColor}; font-weight: bold;">${statusText}</span></td>
        </tr>
      `
    }).join('')

    const logoUrl = store?.logoUrl || ''
    const storeName = store?.name || 'SistemiX'
    const storeCnpj = store?.cnpj || ''
    const storePhone = store?.phone || ''
    const storeEmail = store?.email || ''
    const storeAddress = [
      store?.address?.street,
      store?.address?.number,
      store?.address?.neighborhood,
      store?.address?.city,
      store?.address?.state
    ].filter(Boolean).join(', ')

    const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <title>Relatório de Contas - ${escapeHtml(clientName)}</title>
        <style>
          @page { margin: 1cm; }
          body { font-family: sans-serif; font-size: 12px; color: #333; line-height: 1.4; margin: 0; padding: 0; }
          .header { text-align: center; margin-bottom: 20px; border-bottom: 1px solid #eee; padding-bottom: 10px; }
          .logo { max-height: 60px; margin-bottom: 10px; }
          .store-name { font-size: 18px; font-weight: bold; margin-bottom: 2px; text-transform: uppercase; }
          .store-info { font-size: 10px; color: #666; margin-bottom: 2px; }
          
          .report-title { font-size: 16px; font-weight: bold; margin: 20px 0 10px 0; text-align: center; text-transform: uppercase; }
          .client-box { background: #f9fafb; border: 1px solid #e5e7eb; padding: 10px; border-radius: 4px; margin-bottom: 20px; }
          .client-label { font-size: 10px; color: #6b7280; text-transform: uppercase; font-weight: bold; margin-bottom: 2px; }
          .client-name { font-size: 14px; font-weight: bold; color: #111827; }

          table { width: 100%; border-collapse: collapse; margin-bottom: 20px; }
          th { background: #f3f4f6; color: #374151; font-weight: bold; text-align: left; padding: 8px 4px; border-bottom: 2px solid #e5e7eb; text-transform: uppercase; font-size: 10px; }
          td { padding: 8px 4px; border-bottom: 1px solid #f3f4f6; vertical-align: top; }
          .text-right { text-align: right; }
          .text-center { text-align: center; }
          
          .totals-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-top: 20px; border-top: 2px solid #333; padding-top: 10px; }
          .total-item { text-align: center; }
          .total-label { font-size: 10px; color: #6b7280; text-transform: uppercase; font-weight: bold; margin-bottom: 2px; }
          .total-value { font-size: 14px; font-weight: bold; }
          .val-green { color: #16a34a; }
          .val-red { color: #dc2626; }
          
          .footer { margin-top: 40px; text-align: center; font-size: 10px; color: #9ca3af; border-top: 1px solid #eee; padding-top: 10px; }
        </style>
      </head>
      <body>
        <div class="header">
          ${logoUrl ? `<img src="${logoUrl}" class="logo" />` : ''}
          <div class="store-name">${escapeHtml(storeName)}</div>
          ${storeCnpj ? `<div class="store-info">CNPJ: ${escapeHtml(storeCnpj)}</div>` : ''}
          ${(storePhone || storeEmail) ? `<div class="store-info">${escapeHtml([storePhone, storeEmail].filter(Boolean).join(' | '))}</div>` : ''}
          ${storeAddress ? `<div class="store-info">${escapeHtml(storeAddress)}</div>` : ''}
        </div>

        <div class="report-title">Extrato de Contas a Receber</div>

        <div class="client-box">
          <div class="client-label">Cliente</div>
          <div class="client-name">${escapeHtml(clientName)}</div>
        </div>

        <table>
          <thead>
            <tr>
              <th>Conta / Descrição</th>
              <th class="text-right">Vlr. Original</th>
              <th class="text-right">Vlr. Pago</th>
              <th class="text-right">A Receber</th>
              <th class="text-center">Vencimento</th>
              <th class="text-center">Status</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>

        <div class="totals-grid">
          <div class="total-item">
            <div class="total-label">Total Pago</div>
            <div class="total-value">${money(detailTotalPaid)}</div>
          </div>
          <div class="total-item">
            <div class="total-label">Total Vencido</div>
            <div class="total-value val-red">${money(detailTotalOverdue)}</div>
          </div>
          <div class="total-item">
            <div class="total-label">Total Créditos</div>
            <div class="total-value val-green">${money(detailTotalCredits)}</div>
          </div>
          <div class="total-item">
            <div class="total-label">Saldo devedor</div>
            <div class="total-value val-red">${money(detailTotalReceivable)}</div>
          </div>
        </div>

        <div class="footer">
          Gerado em ${new Date().toLocaleString('pt-BR')} por SistemiX
        </div>

        <script>
          window.onload = () => {
            window.print();
            setTimeout(() => {
              window.frameElement.parentElement.removeChild(window.frameElement);
            }, 1000);
          }
        </script>
      </body>
      </html>
    `

    doc.open()
    doc.write(html)
    doc.close()
  }

  const handlePrintPromissory = (acc) => {
    if (!acc) return

    const iframe = document.createElement('iframe')
    iframe.style.position = 'absolute'
    iframe.style.width = '0'
    iframe.style.height = '0'
    iframe.style.border = 'none'
    document.body.appendChild(iframe)

    const doc = iframe.contentWindow.document
    const clientName = getResolvedClientName(acc)
    const value = Number(acc.remainingValue ?? acc.value ?? 0)
    const dueDate = dateStr(acc.dueDate)
    const storeName = store?.name || 'SistemiX'
    const storeCnpj = store?.cnpj || ''
    const storeAddress = [
      store?.address?.street,
      store?.address?.number,
      store?.address?.neighborhood,
      store?.address?.city,
      store?.address?.state
    ].filter(Boolean).join(', ')

    const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <title>Nota Promissória - ${escapeHtml(clientName)}</title>
        <style>
          @page { size: auto; margin: 0.5cm; }
          body { font-family: 'Courier New', Courier, monospace; font-size: 12px; color: #000; line-height: 1.2; margin: 0; padding: 0; display: flex; justify-content: center; }
          .border-box { border: 1px dashed #000; padding: 15px; width: 80mm; background: #fff; }
          .header { text-align: center; font-weight: bold; font-size: 14px; margin-bottom: 10px; border-bottom: 1px solid #000; padding-bottom: 5px; }
          .row { margin-bottom: 5px; display: flex; justify-content: space-between; }
          .label { font-weight: bold; }
          .value { text-decoration: underline; }
          .content { margin: 15px 0; text-align: justify; font-size: 11px; }
          .signature { margin-top: 30px; border-top: 1px solid #000; text-align: center; padding-top: 5px; font-size: 10px; }
          .footer { margin-top: 10px; text-align: center; font-size: 9px; border-top: 1px dashed #ccc; padding-top: 5px; }
          @media print { .no-print { display: none; } }
        </style>
      </head>
      <body>
        <div class="border-box">
          <div class="header">NOTA PROMISSÓRIA</div>
          <div class="row">
            <span class="label">VENCIMENTO:</span>
            <span class="value">${dueDate}</span>
          </div>
          <div class="row">
            <span class="label">VALOR:</span>
            <span class="value">${money(value)}</span>
          </div>
          
          <div class="content">
            Pagarei por esta única via de NOTA PROMISSÓRIA a <strong>${escapeHtml(storeName)}</strong>, 
            inscrita no CNPJ <strong>${escapeHtml(storeCnpj)}</strong>, ou à sua ordem, a quantia de 
            <strong>${money(value)}</strong> em moeda corrente deste país, pagável em 
            <strong>${escapeHtml(store?.address?.city || 'sua praça')}</strong>.
          </div>

          <div class="row" style="margin-top: 10px;">
            <span class="label">EMITENTE:</span>
            <span class="value">${escapeHtml(clientName)}</span>
          </div>
          ${acc.clientCpf ? `<div class="row"><span class="label">CPF/CNPJ:</span><span class="value">${escapeHtml(acc.clientCpf)}</span></div>` : ''}

          <div class="signature">
            ASSINATURA DO EMITENTE
          </div>
          
          <div class="footer">
            ${escapeHtml(storeName)}<br/>
            ${escapeHtml(storeAddress)}<br/>
            Gerado em ${new Date().toLocaleString('pt-BR')}
          </div>
        </div>

        <script>
          window.onload = () => {
            window.print();
            setTimeout(() => {
              window.frameElement.parentElement.removeChild(window.frameElement);
            }, 1000);
          }
        </script>
      </body>
      </html>
    `

    doc.open()
    doc.write(html)
    doc.close()
  }

  // Agrupar por Cliente
  const { grouped, totalReceivable, totalOverdue, totalCredits } = useMemo(() => {
    const today = todayLocalKey()
    
    let tReceivable = 0
    let tOverdue = 0
    let tCredits = 0

    const groups = {}

    accounts.forEach(acc => {
      // Filtros básicos
      if (filterType === 'pending' && acc.status !== 'pending') return
      
      // Filtro de Data (Vencimento)
      if (dateRange.start && dateRange.end) {
         if (!acc.dueDate) return
         const [y, m, d] = acc.dueDate.split('-').map(Number)
         const accDate = new Date(y, m - 1, d, 12, 0, 0) // noon to avoid timezone edge cases
         if (accDate < dateRange.start || accDate > dateRange.end) return
      }

      // Busca
      const s = search.toLowerCase()
      const resolvedClientName = getResolvedClientName(acc)
      const match = (
        (resolvedClientName && resolvedClientName.toLowerCase().includes(s)) ||
        (acc.description && acc.description.toLowerCase().includes(s)) ||
        (acc.receivedBy && acc.receivedBy.toLowerCase().includes(s))
      )
      if (search && !match) return

      // Identificar tipo
      const isCredit = acc.type === 'credit'

      // Totais globais
      if (acc.status === 'pending') {
        if (isCredit) {
          tCredits += acc.remainingValue
        } else {
          tReceivable += acc.remainingValue
          if (acc.dueDate && acc.dueDate < today) {
            tOverdue += acc.remainingValue
          }
        }
      }

      // Agrupamento por cliente
      const key = getClientGroupKey(acc)
      if (!groups[key]) {
        groups[key] = {
          clientId: acc.clientId || null,
          clientName: resolvedClientName,
          groupKey: key,
          items: [],
          totalDebit: 0,
          totalOverdue: 0,
          totalCredit: 0, // Total de créditos desse cliente
          countReceivable: 0,
          countOverdue: 0,
          countCredit: 0,
          latestCreatedAt: 0,
          nextDueDateTs: Number.MAX_SAFE_INTEGER,
          nextDueDateRaw: null,
          nextOverdueTs: Number.MAX_SAFE_INTEGER,
          nextOverdueRaw: null,
        }
      }

      groups[key].items.push(acc)
      
      if (acc.status === 'pending') {
        if (isCredit) {
          groups[key].totalCredit += acc.remainingValue
          groups[key].countCredit++
        } else {
          groups[key].totalDebit += acc.remainingValue
          if (acc.dueDate && acc.dueDate < today) {
            groups[key].totalOverdue += acc.remainingValue
            groups[key].countOverdue++
            const ovTs = dueDateToTimestamp(acc.dueDate)
            if (ovTs < groups[key].nextOverdueTs) {
              groups[key].nextOverdueTs = ovTs
              groups[key].nextOverdueRaw = acc.dueDate
            }
          } else {
            groups[key].countReceivable++
            const ndt = dueDateToTimestamp(acc.dueDate)
            if (ndt < groups[key].nextDueDateTs) {
              groups[key].nextDueDateTs = ndt
              groups[key].nextDueDateRaw = acc.dueDate
            }
          }
        }
      }

      const createdAt = acc.createdAt
      let ts = 0
      if (createdAt?.toDate) {
        ts = createdAt.toDate().getTime()
      } else if (typeof createdAt === 'string') {
        const t = Date.parse(createdAt)
        ts = isNaN(t) ? 0 : t
      }
      if (ts > groups[key].latestCreatedAt) {
        groups[key].latestCreatedAt = ts
      }
    })

    return {
      grouped: Object.values(groups).sort((a, b) => b.latestCreatedAt - a.latestCreatedAt),
      totalReceivable: tReceivable,
      totalOverdue: tOverdue,
      totalCredits: tCredits
    }
  }, [accounts, search, filterType, dateRange, clientsById])

  const detailItems = useMemo(() => {
    if (!detailGroup) return []
    const detailClientId = String(detailGroup.clientId || '').trim()
    if (detailClientId) {
      return accounts.filter(acc => String(acc.clientId || '').trim() === detailClientId)
    }
    const key = detailGroup.clientName || 'Cliente Sem Nome'
    return accounts.filter(acc => getResolvedClientName(acc) === key)
  }, [accounts, detailGroup, clientsById])
  const detailToday = todayLocalKey()

  let detailTotalReceivable = 0
  let detailTotalPaid = 0
  let detailTotalOverdue = 0
  let detailTotalCredits = 0

  detailItems.forEach(acc => {
    const isCredit = acc.type === 'credit'
    const remaining = Number(acc.remainingValue ?? acc.value ?? 0)
    const paid = Number(acc.paidValue ?? 0)

    if (acc.status === 'pending') {
      if (isCredit) {
        detailTotalCredits += remaining
      } else {
        detailTotalReceivable += remaining
        if (acc.dueDate && acc.dueDate < detailToday) {
          detailTotalOverdue += remaining
        }
      }
    } else if (acc.status === 'paid') {
      detailTotalPaid += paid || acc.value || 0
    }
  })

  const filteredDetailItems = detailItems.filter(acc => {
    if (detailTab === 'receivable') return acc.status === 'pending'
    if (detailTab === 'received') return acc.status === 'paid'
    return true
  })

  const selectedDetailTotal = detailTab === 'receivable'
    ? filteredDetailItems.reduce((sum, acc) => {
        if (!selectedDetailIds.has(acc.id)) return sum
        if (acc.type === 'credit') return sum
        if (acc.status !== 'pending') return sum
        const remaining = Number(acc.remainingValue ?? acc.value ?? 0)
        return sum + remaining
      }, 0)
    : 0

  const receiveRemaining = Math.max(
    receiveTotal - receivePayments.reduce((sum, p) => {
      // Se for valor negativo ou vale, somamos o valor absoluto para abater da dívida
      if (p.methodCode === 'valor_negativo' || p.methodCode === 'vale') return sum + Math.abs(Number(p.amount || 0))
      return sum + Number(p.amount || 0)
    }, 0),
    0
  )

  const handleReceiveSelected = () => {
    if (selectedDetailIds.size === 0) return

    const selectedAccounts = filteredDetailItems.filter(acc => {
      if (!selectedDetailIds.has(acc.id)) return false
      if (acc.type === 'credit') return false
      return acc.status === 'pending'
    })

    if (selectedAccounts.length === 0) return

    const total = selectedAccounts.reduce((sum, acc) => {
      const remaining = Number(acc.remainingValue ?? acc.value ?? 0)
      return sum + remaining
    }, 0)

    setReceiveTargetAccounts(selectedAccounts)
    setReceivePayments([])
    setReceiveSelectedMethod(null)
    setReceivePayAmountInput(total > 0 ? String(total.toFixed(2)) : '')
    setReceivePayError('')
    setReceiveTotal(total)
    setReceiveInfoOpen(true)
    setReceivePayMethodsOpen(false)
    setReceivePayAmountOpen(false)
  }

  const finalizeReceivePayments = async () => {
    if (isLoading) return
    if (!receiveTargetAccounts.length) {
      setReceivePayMethodsOpen(false)
      return
    }
    if (receiveRemaining > 0.01) {
      return
    }

    const todayStr = todayLocalKey()

    const paymentsToSave = receivePayments.map(p => ({
      method: p.method,
      methodCode: p.methodCode,
      amount: Number(p.amount || 0),
      subtractFromCash: p.subtractFromCash !== false,
      date: p.date || new Date()
    }))

    try {
      setIsLoading(true)

      await Promise.all(
        receiveTargetAccounts.map(async acc => {
          const remaining = Number(acc.remainingValue ?? acc.value ?? 0)
          const paid = Number(acc.paidValue ?? 0)

          const updateData = {
            status: 'paid',
            paidValue: paid + remaining,
            remainingValue: 0,
            paymentDate: todayStr,
            receivedBy: user?.name || acc.receivedBy || 'Sistema'
          }

          if (paymentsToSave.length > 0) {
            updateData.payments = paymentsToSave
          }

          await updateAccountReceivable(acc.id, updateData)
        })
      )

      if (currentCash && paymentsToSave.length > 0) {
        const totalValue = paymentsToSave.reduce(
          (sum, p) => {
            // Se subtractFromCash for false, o valor não deve afetar o caixa
            if (p.subtractFromCash === false) return sum
            return sum + Number(p.amount || 0)
          },
          0
        )
        const mainMethod =
          paymentsToSave.length === 1 ? paymentsToSave[0] : null

        const description = 'Recebimento de contas'
        const notes = receiveTargetAccounts
          .map(acc => {
            const name = getResolvedClientName(acc) || 'Cliente'
            const desc = acc.description || ''
            return `${name} - ${desc}`
          })
          .join(' | ')

        await addCashTransaction(currentCash.id, {
          description,
          notes,
          value: totalValue,
          type: 'in',
          method: mainMethod ? mainMethod.methodCode : 'multiple',
          methodCode: mainMethod ? mainMethod.methodCode : 'multiple',
          methodLabel: mainMethod ? mainMethod.method : 'Múltiplos métodos',
          date: new Date(),
          userId: user?.id,
          userName: user?.name,
          originalOrder: {
            id: receiveTargetAccounts[0]?.id,
            type: 'accounts_receivable',
            accounts: receiveTargetAccounts.map(acc => ({
              id: acc.id,
              clientId: acc.clientId,
              clientName: acc.clientName,
              description: acc.description,
              value: acc.value,
              remainingValue: acc.remainingValue,
              paidValueBefore: acc.paidValue
            }))
          }
        })
      }

      setSelectedDetailIds(new Set())
      setReceiveTargetAccounts([])
      setReceivePayments([])
      setReceivePayMethodsOpen(false)
      setReceiveSelectedMethod(null)
      setReceiveTotal(0)
    } catch (error) {
      console.error(error)
    } finally {
      setIsLoading(false)
    }
  }

  const handleSave = async (data) => {
    try {
      setIsLoading(true)
      
      if (Array.isArray(data)) {
        // Create multiple (installments)
        const promises = data.map(item => addAccountReceivable(item, storeId))
        await Promise.all(promises)
      } else {
        // Single item (create or edit)
        if (data.id) {
          // Edit
          const previousAccount =
            editingAccount && editingAccount.id === data.id ? editingAccount : null
          const paidValue = Number(previousAccount?.paidValue ?? 0)
          const nextValue = Number(data.value ?? 0)
          const nextRemainingValue = Math.max(0, nextValue - paidValue)
          const nextStatus =
            nextRemainingValue <= 0
              ? 'paid'
              : previousAccount?.status === 'cancelled'
                ? 'cancelled'
                : 'pending'

          const updateData = {
              clientId: data.clientId,
              clientName: data.clientName,
              description: data.description,
              details: data.details,
              value: nextValue,
              remainingValue: nextRemainingValue,
              status: nextStatus,
              dueDate: data.dueDate || null,
              type: data.type
          }

          if (nextStatus !== 'paid') {
            updateData.paymentDate = null
          }

          await updateAccountReceivable(data.id, updateData)
        } else {
          // Create
          await addAccountReceivable({ ...data, receivedBy: user?.name || 'Sistema' }, storeId)
        }
      }
      
      setIsModalOpen(false)
      setEditingAccount(null)
    } catch (error) {
      console.error(error)
      alert('Erro ao salvar conta')
    } finally {
      setIsLoading(false)
    }
  }

  const handleDeleteSelectedDetail = async () => {
    if (!isOwner && !perms.receivables?.delete) {
      alert('Sem permissão para excluir contas a receber.')
      return
    }
    const targets = filteredDetailItems.filter(acc => selectedDetailIds.has(acc.id))
    if (targets.length === 0) return
    const total = targets.reduce((sum, acc) => sum + Number(acc.remainingValue ?? acc.value ?? 0), 0)
    const ok = window.confirm(`Excluir ${targets.length} parcela(s) selecionada(s), no total de ${money(total)}? Esta ação não pode ser desfeita.`)
    if (!ok) return
    try {
      setIsLoading(true)
      for (const acc of targets) {
        await removeAccountReceivable(acc.id)
      }
      setSelectedDetailIds(new Set())
    } catch (error) {
      console.error(error)
      alert('Erro ao excluir parcelas selecionadas')
    } finally {
      setIsLoading(false)
    }
  }

  const handleDelete = async (id) => {
    if (!isOwner && !perms.receivables?.delete) {
      alert('Sem permissão para excluir contas a receber.')
      return
    }

    try {
      setIsLoading(true)
      await removeAccountReceivable(id)
      setIsModalOpen(false)
      setEditingAccount(null)
    } catch (error) {
      console.error(error)
      alert('Erro ao excluir conta')
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <div className="w-full" onClick={() => setIsDropdownOpen(false)}>
      <div className="flex flex-col gap-6">
        {/* Toolbar */}
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mt-6">
          <div className="flex flex-wrap gap-3 w-full md:w-auto flex-1 items-center">
             {/* Search Bar */}
             <div className="relative w-full md:max-w-xs bg-gray-100 dark:bg-gray-700 rounded-lg flex-1 min-w-[200px]">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <span className="text-gray-400 dark:text-gray-500">🔍</span>
                </div>
                <input
                  type="text"
                  className="block w-full pl-10 pr-3 py-2 bg-transparent border-none focus:ring-0 text-gray-700 dark:text-gray-200 placeholder-gray-400 dark:placeholder-gray-500 text-base"
                  placeholder="Pesquisar..."
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                />
              </div>

              {/* Date Filter */}
              <button 
                onClick={() => setDateFilterOpen(true)}
                className={`flex-1 min-w-[160px] flex items-center justify-center gap-2 px-3 py-2 border rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                  dateRange.label !== 'Todos' 
                    ? 'bg-green-50 text-green-700 border-green-200 dark:bg-green-900/20 dark:text-green-300 dark:border-green-800' 
                    : 'bg-white text-gray-600 border-gray-300 hover:bg-gray-50 dark:bg-gray-700 dark:text-gray-200 dark:border-gray-600 dark:hover:bg-gray-600'
                }`}
              >
                <span>📅</span> {dateRange.label === 'Todos' ? 'Filtrar Vencimento' : dateRange.label}
              </button>
          </div>

          {/* Action Buttons */}
          <div className="flex gap-3 w-full md:w-auto justify-end items-center relative">
             <button className="flex-1 md:flex-none px-4 py-2 bg-white border border-gray-300 text-gray-700 rounded-lg text-sm font-medium hover:bg-gray-50 dark:bg-gray-700 dark:text-gray-200 dark:border-gray-600 dark:hover:bg-gray-600 flex items-center justify-center">
               Opções
             </button>
             
             {/* Dropdown Button */}
             <div className="relative flex-1 md:flex-none" onClick={e => e.stopPropagation()}>
               <button 
                 onClick={() => setIsDropdownOpen(!isDropdownOpen)}
                 className="w-full md:w-auto px-4 py-2 bg-green-600 text-white rounded-lg text-sm font-medium hover:bg-green-700 shadow-sm flex items-center justify-center gap-2"
               >
                 + Novo
               </button>

               {/* Dropdown Menu */}
               {isDropdownOpen && (
                 <div className="absolute right-0 mt-2 w-56 bg-white dark:bg-gray-800 rounded-lg shadow-xl border border-gray-100 dark:border-gray-700 z-20 overflow-hidden animate-in fade-in zoom-in duration-200">
                   <button 
                     onClick={() => {
                       openCreateModal('receivable')
                       setIsDropdownOpen(false)
                     }}
                     className="w-full text-left px-4 py-3 hover:bg-gray-50 dark:hover:bg-gray-700/50 flex items-center gap-3 border-b border-gray-50 dark:border-gray-700 transition-colors"
                   >
                     <span className="text-green-600 font-bold text-lg">↓$</span>
                     <span className="text-sm font-medium text-gray-700 dark:text-gray-200">Conta a receber</span>
                   </button>
                   <button 
                     onClick={() => {
                       openCreateModal('credit')
                       setIsDropdownOpen(false)
                     }}
                     className="w-full text-left px-4 py-3 hover:bg-gray-50 dark:hover:bg-gray-700/50 flex items-center gap-3 transition-colors"
                   >
                     <span className="text-green-600 font-bold text-lg">+$</span>
                     <span className="text-sm font-medium text-gray-700 dark:text-gray-200">Crédito ao cliente</span>
                   </button>
                 </div>
               )}
             </div>
          </div>
        </div>

        {/* Status Filters */}
        <div className="flex flex-wrap items-center gap-4">
           <div className="flex bg-gray-200 dark:bg-gray-700 rounded-full p-1">
              <button 
                onClick={() => setFilterType('pending')}
                className={`px-4 py-1 rounded-full text-sm font-medium transition-colors ${filterType === 'pending' ? 'bg-green-100 text-green-700 shadow-sm dark:bg-green-900/30 dark:text-green-300' : 'text-gray-600 hover:text-gray-800 dark:text-gray-300 dark:hover:text-white'}`}
              >
                ✓ A Receber
              </button>
              <button 
                onClick={() => setFilterType('all')}
                className={`px-4 py-1 rounded-full text-sm font-medium transition-colors ${filterType === 'all' ? 'bg-white text-gray-800 shadow-sm dark:bg-gray-600 dark:text-white' : 'text-gray-600 hover:text-gray-800 dark:text-gray-300 dark:hover:text-white'}`}
              >
                Todos
              </button>
           </div>
        </div>

        {/* Totals Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
           <div>
             <span className="text-sm text-gray-500 dark:text-gray-400 font-medium block mb-1">Total A Receber</span>
             <span className="text-2xl font-bold text-green-600 dark:text-green-400">{money(totalReceivable)}</span>
           </div>
           <div>
             <span className="text-sm text-gray-500 dark:text-gray-400 font-medium block mb-1">Total Vencido</span>
             <span className="text-2xl font-bold text-red-500 dark:text-red-400">{money(totalOverdue)}</span>
           </div>
           <div>
             <span className="text-sm text-gray-500 dark:text-gray-400 font-medium block mb-1">Total Créditos</span>
             <span className="text-2xl font-bold text-green-600 dark:text-green-400">{money(totalCredits)}</span>
           </div>
        </div>

        {/* Cards (mobile) + Table (desktop) */}
        <div className="space-y-3 md:hidden">
          {grouped.length === 0 ? (
            <div className="px-6 py-10 text-center text-gray-500 dark:text-gray-400 text-sm bg-white dark:bg-gray-800 rounded-lg">
              Nenhuma conta encontrada.
            </div>
          ) : (
            grouped.map((group, idx) => {
              const groupKey = group.groupKey || idx
              const showOverdue = group.nextOverdueRaw != null
              const showNext = group.nextDueDateRaw != null
              const dueRaw = showOverdue ? group.nextOverdueRaw : (showNext ? group.nextDueDateRaw : null)
              const dueLabel = showOverdue ? 'Vencido' : 'A vencer'
              return (
                <div
                  key={groupKey}
                  className="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-100 dark:border-gray-700 cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors"
                  onClick={() => {
                    setDetailGroup(group)
                    setDetailTab('receivable')
                  }}
                >
                  {/* Topo: Cliente + badges status */}
                  <div className="p-3">
                    <div className="flex items-start justify-between gap-2 mb-2">
                      <div className="text-sm font-semibold text-gray-900 dark:text-white uppercase truncate pr-2">
                        {group.clientName || 'Cliente Desconhecido'}
                      </div>
                    </div>
                    {dueRaw && (
                      <div className="mb-3 pb-3 border-b border-gray-100 dark:border-gray-700/70 flex flex-col gap-0.5">
                        <span className={`text-sm font-semibold ${showOverdue ? 'text-red-600 dark:text-red-400' : 'text-orange-600 dark:text-orange-400'}`}>
                          {dateStr(dueRaw)}
                        </span>
                        <span className={`text-[10px] uppercase tracking-wide ${showOverdue ? 'text-red-500 dark:text-red-500/80' : 'text-orange-500 dark:text-orange-500/80'}`}>
                          {dueLabel}
                        </span>
                      </div>
                    )}
                    {/* Valores grid */}
                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div>
                        <div className="text-[10px] uppercase tracking-wide text-gray-400 dark:text-gray-500 font-semibold mb-0.5">Débito</div>
                        <div className="text-xs font-semibold text-red-500 dark:text-red-400">{money(group.totalDebit)}</div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase tracking-wide text-gray-400 dark:text-gray-500 font-semibold mb-0.5">Vencido</div>
                        <div className={`text-xs font-semibold ${group.totalOverdue > 0 ? 'text-red-500' : 'text-gray-400 dark:text-gray-500'}`}>{group.totalOverdue > 0 ? money(group.totalOverdue) : '-'}</div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase tracking-wide text-gray-400 dark:text-gray-500 font-semibold mb-0.5">Crédito</div>
                        <div className={`text-xs font-semibold ${group.totalCredit > 0 ? 'text-green-600' : 'text-gray-400 dark:text-gray-500'}`}>{group.totalCredit > 0 ? money(group.totalCredit) : '-'}</div>
                      </div>
                    </div>
                    {/* Badges status */}
                    {(group.countOverdue > 0 || group.countReceivable > 0 || group.countCredit > 0) && (
                      <div className="flex flex-wrap gap-2 justify-center pt-3 mt-3 border-t border-gray-100 dark:border-gray-700/70">
                        {group.countOverdue > 0 && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-red-100 text-red-800">
                            Vencido <span className="ml-1 bg-red-200 text-red-800 rounded-full w-4 h-4 flex items-center justify-center text-[10px]">{group.countOverdue}</span>
                          </span>
                        )}
                        {group.countReceivable > 0 && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-orange-100 text-orange-800">
                            A Receber <span className="ml-1 bg-orange-200 text-orange-800 rounded-full w-4 h-4 flex items-center justify-center text-[10px]">{group.countReceivable}</span>
                          </span>
                        )}
                        {group.countCredit > 0 && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-green-100 text-green-800">
                            Crédito <span className="ml-1 bg-green-200 text-green-800 rounded-full w-4 h-4 flex items-center justify-center text-[10px]">{group.countCredit}</span>
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )
            })
          )}
        </div>

        {/* Table (desktop) */}
        <div className="hidden md:block bg-white dark:bg-gray-800 rounded-lg shadow overflow-hidden">
           <table className="min-w-full divide-y divide-gray-100 dark:divide-gray-700">
             <thead className="bg-gray-50 dark:bg-gray-700/50">
               <tr>
                 <th scope="col" className="px-6 py-3 text-left text-sm font-bold text-gray-600 dark:text-gray-300">Cliente / Descrição</th>
                 <th scope="col" className="px-6 py-3 text-center text-sm font-bold text-gray-600 dark:text-gray-300">Vencimento</th>
                 <th scope="col" className="px-6 py-3 text-right text-sm font-bold text-gray-600 dark:text-gray-300">Valor Débito</th>
                 <th scope="col" className="px-6 py-3 text-right text-sm font-bold text-gray-600 dark:text-gray-300">Valor Vencido</th>
                 <th scope="col" className="px-6 py-3 text-right text-sm font-bold text-gray-600 dark:text-gray-300">Valor Crédito</th>
                 <th scope="col" className="px-6 py-3 text-right text-sm font-bold text-gray-600 dark:text-gray-300">Status</th>
               </tr>
             </thead>
             <tbody className="bg-white dark:bg-gray-800 divide-y divide-gray-100 dark:divide-gray-700">
               {grouped.length === 0 ? (
                 <tr>
                   <td colSpan="6" className="px-6 py-10 text-center text-gray-500 dark:text-gray-400">
                     Nenhuma conta encontrada.
                   </td>
                 </tr>
               ) : (
                 grouped.map((group, idx) => {
                   const groupKey = group.groupKey || idx
                   const showOverdue = group.nextOverdueRaw != null
                   const showNext = group.nextDueDateRaw != null
                   const dueRaw = showOverdue ? group.nextOverdueRaw : (showNext ? group.nextDueDateRaw : null)
                   const dueLabel = showOverdue ? 'Vencido' : 'A vencer'
                   return (
                     <tr
                       key={groupKey}
                       className="hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors cursor-pointer group"
                       onClick={() => {
                         setDetailGroup(group)
                         setDetailTab('receivable')
                       }}
                     >
                       <td className="px-6 py-4 whitespace-nowrap">
                         <div className="text-sm text-gray-700 dark:text-gray-200">{group.clientName}</div>
                       </td>
                       <td className="px-6 py-4 whitespace-nowrap text-center">
                         {dueRaw ? (
                           <div className="flex flex-col items-center gap-0.5">
                             <span className={`text-sm font-semibold ${showOverdue ? 'text-red-600 dark:text-red-400' : 'text-orange-600 dark:text-orange-400'}`}>
                               {dateStr(dueRaw)}
                             </span>
                             <span className={`text-[10px] uppercase tracking-wide ${showOverdue ? 'text-red-500 dark:text-red-500/80' : 'text-orange-500 dark:text-orange-500/80'}`}>
                               {dueLabel}
                             </span>
                           </div>
                         ) : (
                           <span className="text-sm text-gray-400 dark:text-gray-500">-</span>
                         )}
                       </td>
                       <td className="px-6 py-4 whitespace-nowrap text-right">
                         <div className="text-sm text-red-500 dark:text-red-400">{money(group.totalDebit)}</div>
                       </td>
                       <td className="px-6 py-4 whitespace-nowrap text-right">
                         <div className="text-sm text-red-500">{group.totalOverdue > 0 ? money(group.totalOverdue) : '-'}</div>
                       </td>
                       <td className="px-6 py-4 whitespace-nowrap text-right">
                         <div className="text-sm text-green-600">{group.totalCredit > 0 ? money(group.totalCredit) : '-'}</div>
                       </td>
                       <td className="px-6 py-4 whitespace-nowrap text-right">
                         <div className="flex gap-2 justify-end">
                           {group.countOverdue > 0 && (
                             <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-red-100 text-red-800">
                               Vencido <span className="ml-1 bg-red-200 text-red-800 rounded-full w-5 h-5 flex items-center justify-center text-[10px]">{group.countOverdue}</span>
                             </span>
                           )}
                           {group.countReceivable > 0 && (
                             <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-orange-100 text-orange-800">
                               A Receber <span className="ml-1 bg-orange-200 text-orange-800 rounded-full w-5 h-5 flex items-center justify-center text-[10px]">{group.countReceivable}</span>
                             </span>
                           )}
                           {group.countCredit > 0 && (
                             <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-800">
                               Crédito <span className="ml-1 bg-green-200 text-green-800 rounded-full w-5 h-5 flex items-center justify-center text-[10px]">{group.countCredit}</span>
                             </span>
                           )}
                         </div>
                       </td>
                     </tr>
                   )
                 })
               )}
             </tbody>
           </table>
        </div>
      </div>

      {detailGroup && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40"
          onClick={() => {
            setDetailMenuOpenId(null)
            setDetailMenuPos(null)
          }}
        >
          <div
            className="bg-white rounded-lg shadow-xl w-full max-w-5xl flex flex-col max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b flex items-center justify-between shrink-0">
              <div className="text-sm font-semibold text-gray-800">Contas a receber</div>
              <button
                className="text-sm text-gray-500 hover:text-gray-700"
                onClick={() => setDetailGroup(null)}
              >
                Voltar
              </button>
            </div>

            <div className="px-6 border-b flex items-center justify-between mt-2 shrink-0">
              <div className="flex gap-4">
                <button
                  className={`pb-2 text-sm font-medium ${
                    detailTab === 'receivable'
                      ? 'text-green-600 border-b-2 border-green-600'
                      : 'text-gray-500'
                  }`}
                  onClick={() => setDetailTab('receivable')}
                >
                  A Receber
                </button>
                <button
                  className={`pb-2 text-sm font-medium ${
                    detailTab === 'received'
                      ? 'text-green-600 border-b-2 border-green-600'
                      : 'text-gray-500'
                  }`}
                  onClick={() => setDetailTab('received')}
                >
                  Recebido
                </button>
              </div>

              <div className="relative">
                <button
                  onClick={() => setPrintMenuOpen(!printMenuOpen)}
                  className="p-2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 transition-colors"
                  title="Opções"
                >
                  <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/></svg>
                </button>
                
                {printMenuOpen && (
                  <>
                    <div 
                      className="fixed inset-0 z-[80]" 
                      onClick={() => setPrintMenuOpen(false)}
                    />
                    <div className="absolute right-0 mt-1 w-48 bg-white dark:bg-gray-800 rounded-md shadow-lg border dark:border-gray-700 py-1 z-[81]">
                      <button
                        onClick={() => {
                          setPrintMenuOpen(false)
                          handlePrintReceivables()
                        }}
                        className="w-full text-left px-4 py-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700/50 flex items-center gap-2"
                      >
                        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
                        Imprimir Contas
                      </button>
                      {(isOwner || perms.receivables?.create) && (
                        <button
                          onClick={() => {
                            setPrintMenuOpen(false)
                            const baseAcc = detailItems.find(acc => acc.type === 'receivable') || detailItems[0] || detailGroup
                            if (baseAcc) openAddInstallmentModal(baseAcc)
                          }}
                          className="w-full text-left px-4 py-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700/50"
                        >
                          Adicionar parcela
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>

            <div className="px-6 py-4 space-y-4 overflow-y-auto">
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div>
                  <div className="text-xs text-gray-500">Total a receber</div>
                  <div className="text-base font-bold text-green-600">
                    {money(detailTotalReceivable)}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-gray-500">Total pago</div>
                  <div className="text-base font-bold text-gray-800">
                    {money(detailTotalPaid)}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-gray-500">Total vencido</div>
                  <div className="text-base font-bold text-red-500">
                    {money(detailTotalOverdue)}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-gray-500">Total créditos</div>
                  <div className="text-base font-bold text-green-600">
                    {money(detailTotalCredits)}
                  </div>
                </div>
              </div>

              {selectedDetailIds.size > 0 && (isOwner || perms.receivables?.delete) && (
                <div className="flex items-center justify-end">
                  <button
                    onClick={handleDeleteSelectedDetail}
                    disabled={isLoading}
                    className="px-4 py-2 rounded-lg text-sm font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    <span className="inline-flex items-center gap-2">{isLoading && <SaveSpinner />}{isLoading ? 'Excluindo...' : `Excluir selecionadas (${selectedDetailIds.size})`}</span>
                  </button>
                </div>
              )}

              {detailTab === 'receivable' && selectedDetailTotal > 0 && (
                <div className="flex items-center justify-end">
                  <span className="text-sm text-gray-700 mr-3">
                    Valor a receber:{' '}
                    <span className="font-semibold">
                      {money(selectedDetailTotal)}
                    </span>
                  </span>
                  <button
                    onClick={handleReceiveSelected}
                    disabled={isLoading}
                    className="px-4 py-2 rounded-lg text-sm font-semibold text-white bg-green-600 hover:bg-green-700 disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    <span className="inline-flex items-center gap-2">{isLoading && <SaveSpinner />}{isLoading ? 'Recebendo...' : 'Receber'}</span>
                  </button>
                </div>
              )}

              <div className="border rounded-lg overflow-hidden pr-1">
                <table className="min-w-full divide-y divide-gray-100">
                  <thead className="bg-gray-50">
                    <tr>
                      {(
                        <th className="px-4 py-2 w-10 text-center">
                          <input
                            type="checkbox"
                            className="h-4 w-4 rounded border-gray-300 text-green-600 focus:ring-green-500"
                            checked={
                              filteredDetailItems.length > 0 &&
                              filteredDetailItems.every(acc => selectedDetailIds.has(acc.id))
                            }
                            onChange={e => {
                              if (e.target.checked) {
                                const all = new Set(filteredDetailItems.map(acc => acc.id))
                                setSelectedDetailIds(all)
                              } else {
                                setSelectedDetailIds(new Set())
                              }
                            }}
                          />
                        </th>
                      )}
                      <th className="px-4 py-2 text-left text-xs font-bold text-gray-600">
                        Conta
                      </th>
                      <th className="px-4 py-2 text-right text-xs font-bold text-gray-600">
                        Valor original
                      </th>
                      <th className="px-4 py-2 text-right text-xs font-bold text-gray-600">
                        Valor pago
                      </th>
                      <th className="px-4 py-2 text-right text-xs font-bold text-gray-600">
                        Disponível/A receber
                      </th>
                      <th className="px-4 py-2 text-center text-xs font-bold text-gray-600">
                        Vencimento
                      </th>
                      <th className="px-4 py-2 text-center text-xs font-bold text-gray-600">
                        Status
                      </th>
                      <th className="px-4 py-2 w-14"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50">
                    {filteredDetailItems.length === 0 ? (
                      <tr>
                        <td
                          colSpan={8}
                          className="px-4 py-6 text-center text-sm text-gray-500"
                        >
                          Nenhuma conta encontrada.
                        </td>
                      </tr>
                    ) : (
                      filteredDetailItems.map(acc => {
                        const isSelected = selectedDetailIds.has(acc.id)

                        return (
                          <tr
                            key={acc.id}
                            className="hover:bg-gray-50 cursor-pointer"
                            onClick={() => {
                              if (acc.status !== 'pending') return
                              if (!isOwner && !perms.receivables?.edit) return
                              openEditModal(acc)
                            }}
                          >
                            {(
                              <td className="px-4 py-2 text-center">
                                <input
                                  type="checkbox"
                                  className="h-4 w-4 rounded border-gray-300 text-green-600 focus:ring-green-500"
                                  checked={isSelected}
                                  onClick={e => e.stopPropagation()}
                                  onChange={e => {
                                    const next = new Set(selectedDetailIds)
                                    if (e.target.checked) {
                                      next.add(acc.id)
                                    } else {
                                      next.delete(acc.id)
                                    }
                                    setSelectedDetailIds(next)
                                  }}
                                />
                              </td>
                            )}
                            <td className="px-4 py-2 text-sm text-gray-700">
                              <div className="font-medium">
                                {getResolvedClientName(acc)}
                              </div>
                              <div className="text-xs text-gray-500">
                                {acc.description}
                              </div>
                            </td>
                            <td className="px-4 py-2 text-right text-sm text-gray-900">
                              {money(acc.value)}
                            </td>
                            <td className="px-4 py-2 text-right text-sm text-gray-900">
                              {money(acc.paidValue)}
                            </td>
                            <td className="px-4 py-2 text-right text-sm text-gray-900">
                              {money(acc.remainingValue)}
                            </td>
                            <td className="px-4 py-2 text-center text-sm text-gray-600">
                              {dateStr(acc.dueDate)}
                            </td>
                            <td className="px-4 py-2 text-center text-sm">
                              {acc.status === 'pending' ? (
                                acc.type === 'credit' ? (
                                  <span className="text-xs font-semibold text-green-600">
                                    Disponível
                                  </span>
                                ) : acc.dueDate && acc.dueDate < detailToday ? (
                                  <span className="text-xs font-semibold text-red-600">
                                    Vencido
                                  </span>
                                ) : (
                                  <span className="text-xs font-semibold text-orange-600">
                                    A receber
                                  </span>
                                )
                              ) : (
                                <span className="text-xs font-semibold text-green-600">
                                  Recebido
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-2 text-right relative">
                              <button
                                className="inline-flex items-center justify-center w-8 h-8 rounded-full hover:bg-gray-100 text-gray-500"
                                onClick={e => {
                                  e.stopPropagation()
                                  const rect = e.currentTarget.getBoundingClientRect()
                                  const nextOpen = detailMenuOpenId === acc.id ? null : acc.id
                                  if (!nextOpen) {
                                    setDetailMenuOpenId(null)
                                    setDetailMenuPos(null)
                                    return
                                  }
                                  setDetailMenuOpenId(nextOpen)
                                  setDetailMenuPos({
                                    top: rect.bottom + 6,
                                    left: rect.right,
                                  })
                                }}
                              >
                                <span className="text-lg leading-none">⋮</span>
                              </button>
                            </td>
                          </tr>
                        )
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {detailMenuOpenId && detailMenuPos && (
            <div
              className="fixed z-[1000] w-36 bg-white rounded-md shadow-lg border border-gray-100"
              style={{
                top: `${detailMenuPos.top}px`,
                left: `${detailMenuPos.left}px`,
                transform: 'translateX(-100%)',
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <button
                className="w-full text-left px-3 py-2 text-xs text-gray-700 hover:bg-gray-50"
                onClick={() => {
                  const acc = filteredDetailItems.find(i => i.id === detailMenuOpenId)
                  setDetailMenuOpenId(null)
                  setDetailMenuPos(null)
                  if (acc) handlePrintPromissory(acc)
                }}
              >
                Promissória
              </button>
              <button
                className="w-full text-left px-3 py-2 text-xs text-gray-700 hover:bg-gray-50"
                onClick={() => {
                  setDetailMenuOpenId(null)
                  setDetailMenuPos(null)
                }}
              >
                Pagamentos
              </button>
              {(isOwner || perms.receivables?.delete) && (
                <button
                  className="w-full text-left px-3 py-2 text-xs text-red-600 hover:bg-red-50"
                  onClick={async () => {
                    const targetId = detailMenuOpenId
                    setDetailMenuOpenId(null)
                    setDetailMenuPos(null)
                    if (!targetId) return
                    const ok = window.confirm('Excluir esta parcela?')
                    if (!ok) return
                    await handleDelete(targetId)
                  }}
                >
                  Excluir
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {receiveInfoOpen && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-4xl">
            <div className="px-6 pt-4 border-b flex items-center justify-between">
              <div className="text-base font-semibold text-gray-800">
                Informações do Pagamento
              </div>
              <button
                className="text-sm text-gray-500 hover:text-gray-700"
                onClick={() => {
                  setReceiveInfoOpen(false)
                  setReceiveTargetAccounts([])
                }}
              >
                Voltar
              </button>
            </div>

            <div className="px-6 py-4 space-y-4">
              <div className="text-sm font-semibold text-red-500">
                ↓ Débitos
              </div>

              <div className="border rounded-lg overflow-hidden">
                <table className="min-w-full divide-y divide-gray-100">
                  <thead className="bg-gray-50">
                    <tr>
                      <th className="px-4 py-2 text-left text-xs font-bold text-gray-600">
                        Conta
                      </th>
                      <th className="px-4 py-2 text-center text-xs font-bold text-gray-600">
                        Vencimento
                      </th>
                      <th className="px-4 py-2 text-right text-xs font-bold text-gray-600">
                        Valor original
                      </th>
                      <th className="px-4 py-2 text-right text-xs font-bold text-gray-600">
                        Em aberto
                      </th>
                      <th className="px-4 py-2 text-right text-xs font-bold text-gray-600">
                        Pagamento
                      </th>
                      <th className="px-4 py-2 text-right text-xs font-bold text-gray-600">
                        Valor pago
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50">
                    {receiveTargetAccounts.length === 0 ? (
                      <tr>
                        <td
                          colSpan={6}
                          className="px-4 py-6 text-center text-sm text-gray-500"
                        >
                          Nenhuma conta selecionada.
                        </td>
                      </tr>
                    ) : (
                      receiveTargetAccounts.map(acc => {
                        const original = Number(acc.value || 0)
                        const remaining = Number(
                          acc.remainingValue ?? acc.value ?? 0
                        )
                        const paid = Number(acc.paidValue ?? 0)
                        const paymentNow = remaining

                        return (
                          <tr key={acc.id}>
                            <td className="px-4 py-2 text-sm text-gray-700">
                              <div className="font-medium">
                                {getResolvedClientName(acc)}
                              </div>
                              <div className="text-xs text-gray-500">
                                {acc.description}
                              </div>
                            </td>
                            <td className="px-4 py-2 text-center text-sm text-gray-700">
                              {dateStr(acc.dueDate)}
                            </td>
                            <td className="px-4 py-2 text-right text-sm text-gray-900">
                              {money(original)}
                            </td>
                            <td className="px-4 py-2 text-right text-sm text-gray-900">
                              {money(remaining)}
                            </td>
                            <td className="px-4 py-2 text-right text-sm text-gray-900">
                              {money(paymentNow)}
                            </td>
                            <td className="px-4 py-2 text-right text-sm text-gray-900">
                              {money(paid)}
                            </td>
                          </tr>
                        )
                      })
                    )}
                  </tbody>
                </table>
              </div>

              <div className="flex items-center justify-between pt-2 border-t">
                <div className="text-sm text-gray-600"></div>
                <div className="text-sm text-gray-700">
                  Total a receber:{' '}
                  <span className="font-semibold">
                    {money(receiveTotal)}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  className="px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-100 rounded"
                  onClick={() => {
                    setReceiveInfoOpen(false)
                    setReceiveTargetAccounts([])
                  }}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  className="px-4 py-2 text-sm font-semibold text-white bg-green-600 hover:bg-green-700 rounded"
                  onClick={() => {
                    if (receiveTargetAccounts.length === 0) {
                      setReceiveInfoOpen(false)
                      return
                    }
                    setReceiveInfoOpen(false)
                    setReceivePayMethodsOpen(true)
                  }}
                >
                  Receber
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {isModalOpen && (
        <NewAccountReceivableModal
          storeId={storeId}
          user={user}
          onClose={() => {
            setIsModalOpen(false)
            setEditingAccount(null)
            setModalPrefillData(null)
            setModalMode('create')
            setModalTitleOverride('')
          }}
          onSave={handleSave}
          onDelete={handleDelete}
          isLoading={isLoading}
          initialData={editingAccount}
          prefillData={modalPrefillData}
          mode={modalMode}
          titleOverride={modalTitleOverride}
          defaultType={modalType}
        />
      )}

      <SalesDateFilterModal 
        open={dateFilterOpen}
        onClose={() => setDateFilterOpen(false)}
        onApply={setDateRange}
        currentLabel={dateRange.label}
      />

      {receivePayMethodsOpen && (
        <PaymentMethodsModal
          storeId={storeId}
          open={receivePayMethodsOpen}
          onClose={() => {
            setReceivePayMethodsOpen(false)
            setReceivePayments([])
            setReceiveSelectedMethod(null)
          }}
          remaining={receiveRemaining}
          payments={receivePayments}
          onRemovePayment={idx =>
            setReceivePayments(prev =>
              prev.filter((_, i) => i !== idx)
            )
          }
          onChooseMethod={m => {
            if (!receiveRemaining || receiveRemaining <= 0) return
            setReceiveSelectedMethod(m)
            setReceivePayAmountInput(
              String(receiveRemaining.toFixed(2))
            )
            setReceivePayError('')
            setReceivePayAmountOpen(true)
          }}
          onConfirm={finalizeReceivePayments}
        />
      )}

      {receivePayAmountOpen && (
        <PaymentAmountModal
          open={receivePayAmountOpen}
          onClose={() => setReceivePayAmountOpen(false)}
          method={receiveSelectedMethod}
          remaining={receiveRemaining}
          amount={receivePayAmountInput}
          setAmount={setReceivePayAmountInput}
          error={receivePayError}
          setError={setReceivePayError}
          onConfirm={() => {
            const amt = parseFloat(receivePayAmountInput) || 0
            if (!receiveSelectedMethod) return
            const remaining = receiveRemaining
            const applied = amt
            if (applied <= 0) {
              setReceivePayError('Valor deve ser maior que zero')
              return
            }
            
            // Se for valor negativo ou vale, salvamos como negativo para subtrair do caixa
            const finalAmount = (receiveSelectedMethod.code === 'valor_negativo' || receiveSelectedMethod.code === 'vale') ? -applied : applied
            
            const newPayment = {
              method: receiveSelectedMethod.label,
              methodCode: receiveSelectedMethod.code,
              amount: finalAmount,
              subtractFromCash: receiveSelectedMethod.subtractFromCash !== false,
              date: new Date()
            }
            setReceivePayments(prev => [...prev, newPayment])
            setReceivePayAmountOpen(false)
          }}
        />
      )}
    </div>
  )
}
