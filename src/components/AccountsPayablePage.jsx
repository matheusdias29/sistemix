import React, { useState, useEffect, useMemo } from 'react'
import { todayLocalKey } from '../lib/finance'
import FinancialCategoriesTab from './FinancialCategoriesTab'
import SaveSpinner from './SaveSpinner'
import NewAccountPayableModal from './NewAccountPayableModal'
import SalesDateFilterModal from './SalesDateFilterModal'
import AccountsPayableFilterModal from './AccountsPayableFilterModal'
import { listenAccountsPayable, addAccountPayable, updateAccountPayable, removeAccountPayable } from '../services/accountsPayable'
import PrettyCheckbox from './PrettyCheckbox'
// import { getOpenCashRegister, addCashTransaction } from '../services/cash' // Removido por solicitação

const money = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const dateStr = (d) => {
  if (!d) return '-'
  // Se for string YYYY-MM-DD
  if (typeof d === 'string' && d.includes('-')) {
    const [y, m, day] = d.split('-')
    return `${day}/${m}/${y}`
  }
  // Se for timestamp
  if (d?.toDate) return d.toDate().toLocaleDateString('pt-BR')
  return '-'
}

export default function AccountsPayablePage({ storeId, user, store }) {
  const isOwner = !user?.memberId
  const perms = user?.permissions || {}
  const [activeTab, setActiveTab] = useState('accounts') // 'accounts' or 'categories'
  const [accounts, setAccounts] = useState([])
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('pending') // 'pending' (A Pagar), 'paid' (Pago), 'cancelled' (Cancelado)
  
  // Date Filter
  const [dateFilterLabel, setDateFilterLabel] = useState('Todos')
  const [dateFilterStart, setDateFilterStart] = useState(null)
  const [dateFilterEnd, setDateFilterEnd] = useState(null)
  const [isDateFilterOpen, setIsDateFilterOpen] = useState(false)

  const [sortBy, setSortBy] = useState('dueDate')
  const [isSortOpen, setIsSortOpen] = useState(false)

  // Advanced Filters
  const [filterSupplierId, setFilterSupplierId] = useState('')
  const [filterCategoryId, setFilterCategoryId] = useState('')
  const [isFilterModalOpen, setIsFilterModalOpen] = useState(false)

  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editingAccount, setEditingAccount] = useState(null)
  const [isLoading, setIsLoading] = useState(false)
  const [exporting, setExporting] = useState(false)

  // Seleção
  const [selectedIds, setSelectedIds] = useState(new Set())
  const [openMenuId, setOpenMenuId] = useState(null)
  const [menuPos, setMenuPos] = useState({ top: 0, left: 0 })

  // Modal Visualização
  const [viewingAccount, setViewingAccount] = useState(null)
  const [isViewModalOpen, setIsViewModalOpen] = useState(false)

  // Modal Pagamento (individual ou em lote)
  const [isPayModalOpen, setIsPayModalOpen] = useState(false)
  const [payTargets, setPayTargets] = useState([]) // array de contas a pagar
  const [payAmounts, setPayAmounts] = useState({}) // { [accId]: 'valor como string' }
  const [payError, setPayError] = useState('')

  useEffect(() => {
    const handleClose = () => setOpenMenuId(null)
    window.addEventListener('scroll', handleClose, true)
    window.addEventListener('click', handleClose)
    return () => {
      window.removeEventListener('scroll', handleClose, true)
      window.removeEventListener('click', handleClose)
    }
  }, [])

  useEffect(() => {
    if (!storeId) return
    const unsub = listenAccountsPayable((items) => {
      setAccounts(items)
    }, storeId)
    return () => unsub()
  }, [storeId])

  const filtered = useMemo(() => {
    return accounts.filter(acc => {
      // Filtro de status
      if (statusFilter === 'pending' && acc.status !== 'pending') return false
      if (statusFilter === 'paid' && acc.status !== 'paid') return false
      if (statusFilter === 'cancelled' && acc.status !== 'cancelled') return false
      
      // Filtro de data
      if (dateFilterStart && dateFilterEnd) {
        if (!acc.dueDate) return false
        let d = null
        if (typeof acc.dueDate === 'string') {
           // YYYY-MM-DD
           d = new Date(acc.dueDate + 'T12:00:00') 
        } else if (acc.dueDate?.toDate) {
           d = acc.dueDate.toDate()
        }
        
        if (!d) return false
        // Zera horas para comparação segura se necessário, mas o filtro já manda 00:00 e 23:59
        if (d < dateFilterStart || d > dateFilterEnd) return false
      }

      // Filtro Avançado (Fornecedor e Categoria)
      if (filterSupplierId && acc.supplierId !== filterSupplierId) return false
      if (filterCategoryId && acc.categoryId !== filterCategoryId) return false

      // Busca
      const s = search.toLowerCase()
      const match = (
        (acc.description && acc.description.toLowerCase().includes(s)) ||
        (acc.supplierName && acc.supplierName.toLowerCase().includes(s)) ||
        (acc.categoryName && acc.categoryName.toLowerCase().includes(s))
      )
      return match
    })
  }, [accounts, search, statusFilter, dateFilterStart, dateFilterEnd, filterSupplierId, filterCategoryId])

  const totalValue = useMemo(() => {
    return filtered.reduce((acc, curr) => {
      if (statusFilter === 'paid') {
        return acc + (Number(curr.paidValue) || 0)
      } else if (statusFilter === 'cancelled') {
        return acc + (Number(curr.originalValue) || 0)
      }
      return acc + (Number(curr.remainingValue) || 0)
    }, 0)
  }, [filtered, statusFilter])

  const selectedTotal = useMemo(() => {
    return filtered
      .filter(f => selectedIds.has(f.id))
      .reduce((acc, curr) => {
        if (statusFilter === 'paid') {
          return acc + (Number(curr.paidValue) || 0)
        } else if (statusFilter === 'cancelled') {
          return acc + (Number(curr.originalValue) || 0)
        }
        return acc + (Number(curr.remainingValue) || 0)
      }, 0)
  }, [filtered, selectedIds, statusFilter])

  const sorted = useMemo(() => {
    const getDateValue = (d) => {
      if (!d) return 0
      if (typeof d === 'string' && d.includes('-')) {
        return new Date(d + 'T00:00:00').getTime()
      }
      if (d?.toDate) {
        return d.toDate().getTime()
      }
      return 0
    }

    const copy = [...filtered]

    if (sortBy === 'createdAt') {
      copy.sort((a, b) => getDateValue(a.createdAt) - getDateValue(b.createdAt))
    } else {
      copy.sort((a, b) => getDateValue(a.dueDate) - getDateValue(b.dueDate))
    }

    return copy
  }, [filtered, sortBy])

  const handleSave = async (data) => {
    try {
      setIsLoading(true)
      
      if (data.id) {
        // Atualizar
        const existingAccount = accounts.find(a => a.id === data.id)
        const newOriginalValue = Number(data.value || 0)
        const paidValue = existingAccount ? existingAccount.paidValue : 0
        const newRemainingValue = newOriginalValue - paidValue

        const updateData = {
          supplierId: data.supplierId,
          supplierName: data.supplierName,
          description: data.description,
          categoryId: data.categoryId,
          categoryName: data.categoryName,
          details: data.details,
          isRecurring: data.isRecurring,
          originalValue: newOriginalValue,
          remainingValue: newRemainingValue,
          dueDate: data.dueDate
        }

        await updateAccountPayable(data.id, updateData)
      } else {
        // Criar (pode ser um array ou um objeto único)
        if (Array.isArray(data)) {
          // Processar array de parcelas
          await Promise.all(data.map(item => addAccountPayable(item, storeId)))
        } else {
          // Processar item único
          await addAccountPayable(data, storeId)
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

  const handleDelete = async (id) => {
    if (!isOwner && !perms.payables?.delete) {
      alert('Sem permissão para excluir contas a pagar.')
      return
    }

    try {
      setIsLoading(true)
      await removeAccountPayable(id)
      setIsModalOpen(false)
      setEditingAccount(null)
      const next = new Set(selectedIds)
      next.delete(id)
      setSelectedIds(next)
    } catch (error) {
      console.error(error)
      alert('Erro ao excluir conta')
    } finally {
      setIsLoading(false)
    }
  }

  const handleDeleteSelected = async () => {
    if (!isOwner && !perms.payables?.delete) {
      alert('Sem permissão para excluir contas a pagar.')
      return
    }
    const n = selectedIds.size
    if (n === 0) return
    if (!window.confirm(`Confirma a exclusão de ${n} conta(s) a pagar selecionada(s)?`)) return
    try {
      setIsLoading(true)
      const ids = Array.from(selectedIds)
      await Promise.all(ids.map(id => removeAccountPayable(id)))
      setSelectedIds(new Set())
    } catch (error) {
      console.error(error)
      alert('Erro ao excluir contas')
    } finally {
      setIsLoading(false)
    }
  }

  const canDelete = isOwner || !!perms.payables?.delete

  const handleEdit = (account) => {
    setEditingAccount(account)
    setIsModalOpen(true)
  }

  const handleCloseModal = () => {
    setIsModalOpen(false)
    setEditingAccount(null)
  }

  // === Modal Visualização ===
  const handleView = (account) => {
    setViewingAccount(account)
    setIsViewModalOpen(true)
  }
  const closeViewModal = () => {
    setIsViewModalOpen(false)
    setViewingAccount(null)
  }

  // === Pagamento ===
  const parseMoney = (str) => {
    if (!str) return 0
    const cleaned = String(str).replace(/[^\d,]/g, '').replace(',', '.')
    const n = parseFloat(cleaned)
    return isNaN(n) ? 0 : n
  }
  const formatMoneyInput = (val) => {
    const n = Math.round(parseMoney(val) * 100) / 100
    return n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  }

  const openPaySingle = (acc) => {
    const targets = [acc]
    const amounts = {}
    amounts[acc.id] = formatMoneyInput(Number(acc.remainingValue || 0))
    setPayTargets(targets)
    setPayAmounts(amounts)
    setPayError('')
    setIsPayModalOpen(true)
  }

  const openPaySelected = () => {
    if (selectedIds.size === 0) return
    const targets = []
    const amounts = {}
    for (const id of selectedIds) {
      const acc = accounts.find(a => a.id === id)
      if (acc && acc.status === 'pending') {
        targets.push(acc)
        amounts[acc.id] = formatMoneyInput(Number(acc.remainingValue || 0))
      }
    }
    if (targets.length === 0) {
      alert('Nenhuma conta pendente selecionada para pagamento.')
      return
    }
    setPayTargets(targets)
    setPayAmounts(amounts)
    setPayError('')
    setIsPayModalOpen(true)
  }

  const closePayModal = () => {
    setIsPayModalOpen(false)
    setPayTargets([])
    setPayAmounts({})
    setPayError('')
  }

  const totalPay = payTargets.reduce((s, a) => s + parseMoney(payAmounts[a.id] || 0), 0)
  const totalRemaining = payTargets.reduce((s, a) => {
    const original = Number(a.remainingValue || 0)
    const pay = parseMoney(payAmounts[a.id] || 0)
    const left = Math.max(0, original - pay)
    return s + left
  }, 0)

  const confirmPayments = async () => {
    setPayError('')
    if (payTargets.length === 0) return

    let hasValid = false
    for (const acc of payTargets) {
      const pay = parseMoney(payAmounts[acc.id] || 0)
      const max = Number(acc.remainingValue || 0)
      if (Math.round(pay * 100) <= 0) {
        setPayError(`Informe um valor válido para "${acc.supplierName || acc.description || 'Conta'}".`)
        return
      }
      if (Math.round(pay * 100) > Math.round(max * 100)) {
        setPayError(`Valor pago não pode exceder o saldo de "${acc.supplierName || acc.description || 'Conta'}" (${money(max)}).`)
        return
      }
      hasValid = true
    }
    if (!hasValid) { setPayError('Nenhum pagamento válido informado.'); return }

    try {
      setIsLoading(true)
      await Promise.all(payTargets.map(async (acc) => {
        const payAmount = parseMoney(payAmounts[acc.id] || 0)
        const previousPaid = Number(acc.paidValue || 0)
        const original = Number(acc.originalValue || 0)
        const newPaid = previousPaid + payAmount
        let newRemaining = Math.max(0, original - newPaid)
        const isFullyPaid = Math.round(newRemaining * 100) <= 0

        const patch = {
          paidValue: newPaid,
          remainingValue: newRemaining
        }
        if (isFullyPaid) {
          patch.status = 'paid'
          patch.paymentDate = todayLocalKey()
        } else {
          patch.status = 'pending'
        }
        await updateAccountPayable(acc.id, patch)
      }))

      const paidIds = new Set(payTargets.map(a => a.id))
      setSelectedIds(prev => {
        const next = new Set(prev)
        paidIds.forEach(id => next.delete(id))
        return next
      })
      closePayModal()
      alert('Pagamento(s) registrado(s) com sucesso!')
    } catch (err) {
      console.error(err)
      alert('Erro ao registrar pagamento.')
    } finally {
      setIsLoading(false)
    }
  }

  const escapeHtml = (str) => {
    if (!str) return ''
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;')
  }

  const handlePrintPayable = (acc) => {
    if (!acc) return

    const iframe = document.createElement('iframe')
    iframe.style.position = 'absolute'
    iframe.style.width = '0'
    iframe.style.height = '0'
    iframe.style.border = 'none'
    document.body.appendChild(iframe)

    const doc = iframe.contentWindow.document
    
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

    const statusText = acc.status === 'paid' ? 'PAGO' : (acc.status === 'pending' ? 'A PAGAR' : 'CANCELADO')
    const statusColor = acc.status === 'paid' ? '#16a34a' : (acc.status === 'pending' ? '#dc2626' : '#6b7280')

    const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <title>Comprovante de Conta a Pagar - ${escapeHtml(acc.supplierName)}</title>
        <style>
          @page { margin: 1cm; }
          body { font-family: sans-serif; font-size: 12px; color: #333; line-height: 1.4; margin: 0; padding: 0; }
          .header { text-align: center; margin-bottom: 20px; border-bottom: 1px solid #eee; padding-bottom: 10px; }
          .logo { max-height: 60px; margin-bottom: 10px; }
          .store-name { font-size: 18px; font-weight: bold; margin-bottom: 2px; text-transform: uppercase; }
          .store-info { font-size: 10px; color: #666; margin-bottom: 2px; }
          
          .report-title { font-size: 16px; font-weight: bold; margin: 20px 0 10px 0; text-align: center; text-transform: uppercase; }
          
          .info-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-bottom: 20px; }
          .info-box { background: #f9fafb; border: 1px solid #e5e7eb; padding: 10px; border-radius: 4px; }
          .info-label { font-size: 10px; color: #6b7280; text-transform: uppercase; font-weight: bold; margin-bottom: 2px; }
          .info-value { font-size: 13px; font-weight: bold; color: #111827; }

          .details-table { width: 100%; border-collapse: collapse; margin-top: 10px; }
          .details-table td { padding: 10px 5px; border-bottom: 1px solid #eee; }
          .details-table .label { font-weight: bold; color: #666; width: 150px; text-transform: uppercase; font-size: 10px; }
          
          .status-badge { display: inline-block; padding: 4px 12px; border-radius: 20px; color: white; font-weight: bold; font-size: 10px; text-transform: uppercase; }
          
          .footer { margin-top: 60px; text-align: center; font-size: 10px; color: #9ca3af; border-top: 1px solid #eee; padding-top: 10px; }
          .signature-box { margin-top: 40px; border-top: 1px solid #333; width: 250px; margin-left: auto; margin-right: auto; padding-top: 5px; font-size: 10px; }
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

        <div class="report-title">Comprovante de Conta a Pagar</div>

        <div class="info-grid">
          <div class="info-box">
            <div class="info-label">Fornecedor</div>
            <div class="info-value">${escapeHtml(acc.supplierName || 'N/A')}</div>
          </div>
          <div class="info-box">
            <div class="info-label">Status</div>
            <div class="info-value"><span style="color: ${statusColor}">${statusText}</span></div>
          </div>
        </div>

        <table class="details-table">
          <tr>
            <td class="label">Descrição</td>
            <td>${escapeHtml(acc.description || '-')}</td>
          </tr>
          <tr>
            <td class="label">Categoria</td>
            <td>${escapeHtml(acc.categoryName || '-')}</td>
          </tr>
          <tr>
            <td class="label">Data de Vencimento</td>
            <td>${dateStr(acc.dueDate)}</td>
          </tr>
          <tr>
            <td class="label">Data de Pagamento</td>
            <td>${dateStr(acc.paymentDate)}</td>
          </tr>
          <tr>
            <td class="label">Valor Original</td>
            <td><strong>${money(acc.originalValue)}</strong></td>
          </tr>
          <tr>
            <td class="label">Valor Pago</td>
            <td><strong>${money(acc.paidValue)}</strong></td>
          </tr>
          <tr>
            <td class="label">Saldo Restante</td>
            <td><strong>${money(acc.remainingValue)}</strong></td>
          </tr>
          ${acc.details ? `
          <tr>
            <td class="label">Observações</td>
            <td>${escapeHtml(acc.details)}</td>
          </tr>` : ''}
        </table>

        <div class="signature-box">
          Assinatura Responsável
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

  const handlePaySelected = async () => {
    if (selectedIds.size === 0) return
    if (!window.confirm(`Confirma o pagamento de ${selectedIds.size} conta(s) no total de ${money(selectedTotal)}?`)) return

    try {
      setIsLoading(true)
      const ids = Array.from(selectedIds)
      
      // Busca caixa aberto (Removido: não lançar mais no caixa)
      // const openCash = await getOpenCashRegister(storeId)

      // Processa pagamentos em paralelo
      await Promise.all(ids.map(async (id) => {
        const acc = accounts.find(a => a.id === id)
        if (!acc) return
        
        // const payAmount = Number(acc.remainingValue ?? acc.originalValue ?? 0)

        await updateAccountPayable(id, {
          status: 'paid',
          paidValue: acc.originalValue, // Assume pagamento total por enquanto
          remainingValue: 0,
          paymentDate: todayLocalKey() // Data de hoje YYYY-MM-DD
        })

        // Lança no caixa (Removido por solicitação)
        /*
        if (openCash && payAmount > 0) {
          await addCashTransaction(openCash.id, {
            type: 'account_payable',
            value: -payAmount, 
            description: `Pagamento Conta: ${acc.description || ''} (${acc.supplierName || 'Fornecedor'})`,
            categoryId: acc.categoryId || null,
            categoryName: acc.categoryName || null,
            paymentMethod: 'Dinheiro', 
            date: new Date()
          })
        }
        */
      }))

      setSelectedIds(new Set()) // Limpa seleção
      alert('Pagamentos realizados com sucesso!')
    } catch (error) {
      console.error(error)
      alert('Erro ao processar pagamentos')
    } finally {
      setIsLoading(false)
    }
  }

  const toggleSelect = (id) => {
    const newSet = new Set(selectedIds)
    if (newSet.has(id)) newSet.delete(id)
    else newSet.add(id)
    setSelectedIds(newSet)
  }

  const toggleSelectAll = () => {
    if (selectedIds.size === filtered.length) {
      setSelectedIds(new Set())
    } else {
      setSelectedIds(new Set(filtered.map(f => f.id)))
    }
  }


  // Exportar TODAS as contas a pagar da loja em .xlsx (Excel) — pedido MT 20/12.
  // Antes o botão não tinha onClick nenhum (botão morto).
  const handleExport = async () => {
    if (exporting) return
    setExporting(true)
    try {
      const XLSX = await import('xlsx')
      const toDate = (d) => {
        if (!d) return null
        if (typeof d === 'string') {
          const dt = new Date(d.includes('T') ? d : d + 'T12:00:00')
          return isNaN(dt) ? null : dt
        }
        if (d?.toDate) return d.toDate()
        if (d instanceof Date) return d
        return null
      }
      const statusLabel = { pending: 'A Pagar', paid: 'Pago', cancelled: 'Cancelado' }
      const rows = [...accounts]
        .sort((a, b) => String(a.dueDate || '').localeCompare(String(b.dueDate || '')))
        .map(acc => ({
          'Descrição': acc.description || '',
          'Fornecedor': acc.supplierName || '',
          'Categoria': acc.categoryName || '',
          'Vencimento': toDate(acc.dueDate),
          'Pagamento': toDate(acc.paymentDate),
          'Valor': Number(acc.originalValue || 0),
          'Valor Pago': Number(acc.paidValue || 0),
          'Valor Restante': Number(acc.remainingValue ?? Math.max(0, Number(acc.originalValue || 0) - Number(acc.paidValue || 0))),
          'Status': statusLabel[acc.status] || acc.status || '',
          'Observações': acc.details || '',
        }))
      const ws = XLSX.utils.json_to_sheet(rows, { cellDates: true })
      ws['!cols'] = [
        { wch: 36 }, { wch: 24 }, { wch: 20 }, { wch: 13 }, { wch: 13 },
        { wch: 14 }, { wch: 14 }, { wch: 15 }, { wch: 12 }, { wch: 36 },
      ]
      // Datas como data e valores como moeda no Excel
      const range = XLSX.utils.decode_range(ws['!ref'])
      for (let r = range.s.r + 1; r <= range.e.r; r++) {
        for (const c of [3, 4]) {
          const cell = ws[XLSX.utils.encode_cell({ r, c })]
          if (cell) cell.z = 'dd/mm/yyyy'
        }
        for (const c of [5, 6, 7]) {
          const cell = ws[XLSX.utils.encode_cell({ r, c })]
          if (cell) cell.z = '"R$" #,##0.00'
        }
      }
      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, ws, 'Contas a Pagar')
      XLSX.writeFile(wb, `contas-a-pagar-${todayLocalKey()}.xlsx`)
    } catch (error) {
      console.error(error)
      alert('Erro ao exportar as contas a pagar.')
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="w-full">
      {/* Header / Tabs */}
      <div className="mb-6">
        
        <div className="flex gap-6 border-b border-gray-200 dark:border-gray-700">
          <button
            onClick={() => setActiveTab('accounts')}
            className={`pb-3 px-1 text-sm font-medium transition-colors relative ${
              activeTab === 'accounts'
                ? 'text-green-600 dark:text-green-400 border-b-2 border-green-600 dark:border-green-400'
                : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
            }`}
          >
            Contas A Pagar
          </button>
          <button
            onClick={() => setActiveTab('categories')}
            className={`pb-3 px-1 text-sm font-medium transition-colors relative ${
              activeTab === 'categories'
                ? 'text-green-600 dark:text-green-400 border-b-2 border-green-600 dark:border-green-400'
                : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
            }`}
          >
            Categorias
          </button>
        </div>
      </div>

      {/* Content */}
      <div className="mt-4">
        {activeTab === 'accounts' ? (
          <div className="animate-fade-in space-y-4">
            
            {/* Toolbar */}
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
              <div className="flex flex-col md:flex-row gap-3 w-full md:w-auto flex-1">
                {/* Search */}
                <div className="relative w-full md:max-w-xs bg-gray-100 dark:bg-gray-700 rounded-lg">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                    <span className="text-gray-400">🔍</span>
                  </div>
                  <input
                    type="text"
                    className="block w-full pl-10 pr-3 py-2 bg-transparent border-none focus:ring-0 text-sm placeholder-gray-400 dark:text-white"
                    placeholder="Pesquisar..."
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                  />
                </div>

                {/* Filtros Botões */}
                <div className="flex flex-wrap gap-2 w-full">
                   <button 
                     onClick={() => setIsDateFilterOpen(true)}
                     className={`flex-1 min-w-[140px] px-3 py-2 border rounded-lg text-sm font-medium shadow-sm flex items-center justify-center gap-2 ${
                       dateFilterLabel !== 'Todos' 
                         ? 'bg-green-50 dark:bg-green-900/30 text-green-700 dark:text-green-400 border-green-200 dark:border-green-700' 
                         : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700'
                     }`}
                   >
                     📄 {dateFilterLabel !== 'Todos' ? dateFilterLabel : 'Filtrar Vencimento'}
                   </button>
                   <button 
                     onClick={() => setIsFilterModalOpen(true)}
                     className={`flex-1 min-w-[140px] px-3 py-2 border rounded-lg text-sm font-medium shadow-sm flex items-center justify-center gap-2 ${
                       (filterSupplierId || filterCategoryId)
                         ? 'bg-green-50 dark:bg-green-900/30 text-green-700 dark:text-green-400 border-green-200 dark:border-green-700' 
                         : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700'
                     }`}
                   >
                     ⚙ Filtros {(filterSupplierId || filterCategoryId) ? '(Ativo)' : ''}
                   </button>
                   <div className="relative">
                     <button
                       type="button"
                       onClick={() => setIsSortOpen(prev => !prev)}
                       className="px-3 py-2 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-600 rounded-lg text-sm text-gray-600 dark:text-gray-300 font-medium hover:bg-gray-50 dark:hover:bg-gray-700 shadow-sm flex items-center gap-2"
                     >
                       ⇅
                     </button>
                     {isSortOpen && (
                       <div className="absolute right-0 mt-2 w-44 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg shadow-lg z-20">
                         <button
                           type="button"
                           onClick={() => {
                             setSortBy('dueDate')
                             setIsSortOpen(false)
                           }}
                           className={`w-full text-left px-3 py-2 text-xs ${
                             sortBy === 'dueDate'
                               ? 'bg-green-50 dark:bg-green-900/30 text-green-700 dark:text-green-400'
                               : 'text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'
                           }`}
                         >
                           Data de Vencimento
                         </button>
                         <button
                           type="button"
                           onClick={() => {
                             setSortBy('createdAt')
                             setIsSortOpen(false)
                           }}
                           className={`w-full text-left px-3 py-2 text-xs border-t border-gray-100 dark:border-gray-700 ${
                             sortBy === 'createdAt'
                               ? 'bg-green-50 dark:bg-green-900/30 text-green-700 dark:text-green-400'
                               : 'text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'
                           }`}
                         >
                           Data de Criação
                         </button>
                       </div>
                     )}
                   </div>
                </div>
              </div>

              <div className="flex gap-3 w-full md:w-auto justify-end">
                <button
                  type="button"
                  onClick={handleExport}
                  disabled={exporting}
                  className="flex-1 md:flex-none px-4 py-2 bg-white dark:bg-gray-800 border border-green-600 dark:border-green-500 text-green-600 dark:text-green-500 rounded-lg text-sm font-medium hover:bg-green-50 dark:hover:bg-green-900/20 shadow-sm disabled:opacity-60 inline-flex items-center justify-center gap-2"
                >
                  {exporting && <SaveSpinner />}{exporting ? 'Exportando...' : 'Exportar'}
                </button>
                {(isOwner || perms.payables?.create) && (
                  <button 
                    onClick={() => setIsModalOpen(true)}
                    className="flex-1 md:flex-none px-4 py-2 bg-green-600 text-white rounded-lg text-sm font-medium hover:bg-green-700 shadow-sm flex items-center gap-2 justify-center"
                  >
                    + Novo
                  </button>
                )}
              </div>
            </div>

            {/* Tabs Status */}
            <div className="flex gap-2 border-b border-transparent">
              <button 
                onClick={() => setStatusFilter('pending')}
                className={`px-4 py-1 rounded-full text-xs font-bold transition-colors border ${statusFilter === 'pending' ? 'bg-orange-100 text-orange-600 border-orange-200 dark:bg-orange-900/30 dark:text-orange-400 dark:border-orange-800' : 'bg-gray-100 text-gray-500 border-transparent hover:bg-gray-200 dark:bg-gray-700 dark:text-gray-400 dark:hover:bg-gray-600'}`}
              >
                ✓ A Pagar
              </button>
              <button 
                onClick={() => setStatusFilter('paid')}
                className={`px-4 py-1 rounded-full text-xs font-bold transition-colors border ${statusFilter === 'paid' ? 'bg-green-100 text-green-600 border-green-200 dark:bg-green-900/30 dark:text-green-400 dark:border-green-800' : 'bg-gray-100 text-gray-500 border-transparent hover:bg-gray-200 dark:bg-gray-700 dark:text-gray-400 dark:hover:bg-gray-600'}`}
              >
                ✓ Pago
              </button>
              <button 
                onClick={() => setStatusFilter('cancelled')}
                className={`px-4 py-1 rounded-full text-xs font-bold transition-colors border ${statusFilter === 'cancelled' ? 'bg-red-100 text-red-600 border-red-200 dark:bg-red-900/30 dark:text-red-400 dark:border-red-800' : 'bg-gray-100 text-gray-500 border-transparent hover:bg-gray-200 dark:bg-gray-700 dark:text-gray-400 dark:hover:bg-gray-600'}`}
              >
                Cancelado
              </button>
            </div>

            {/* Total Bar */}
            <div className="bg-gray-50 dark:bg-gray-800 rounded-lg p-4 flex flex-col md:flex-row justify-between items-start md:items-center gap-3 border border-gray-100 dark:border-gray-700">
               <div>
                 <span className="text-xs text-gray-500 dark:text-gray-400 font-medium block mb-1">
                   {statusFilter === 'pending'
                     ? 'Total a Pagar'
                     : statusFilter === 'paid'
                       ? 'Total Pago'
                       : 'Total Cancelado'}
                 </span>
                 <span className={`text-xl font-bold ${
                   statusFilter === 'pending'
                     ? 'text-green-600 dark:text-green-400'
                     : statusFilter === 'paid'
                       ? 'text-green-700 dark:text-green-500'
                       : 'text-red-700 dark:text-red-500'
                 }`}>
                   {money(totalValue)}
                 </span>
               </div>
               
               {selectedIds.size > 0 ? (
                 <div className="flex flex-wrap items-center gap-3 animate-fade-in w-full md:w-auto justify-end">
                   {statusFilter === 'pending' && (
                     <>
                       <span className="text-sm text-gray-600 dark:text-gray-300">
                         Valor a pagar: <span className="font-bold text-gray-800 dark:text-white">{money(selectedTotal)}</span>
                       </span>
                       <button 
                         onClick={openPaySelected}
                         disabled={isLoading}
                         className="px-4 py-2 bg-green-600 hover:bg-green-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-bold rounded shadow-sm transition-colors"
                       >
                         Pagar
                       </button>
                     </>
                   )}
                   {canDelete && (
                     <button
                       onClick={handleDeleteSelected}
                       disabled={isLoading}
                       className="px-4 py-2 bg-red-600 hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-bold rounded shadow-sm transition-colors flex items-center gap-2"
                     >
                       <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-2 14a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
                       Excluir ({selectedIds.size})
                     </button>
                   )}
                 </div>
               ) : (
                 <span className="text-xs text-gray-400 dark:text-gray-500">
                   {canDelete ? 'Selecione as contas que deseja pagar ou excluir' : 'Selecione as contas que deseja pagar'}
                 </span>
               )}
            </div>

            {/* Cards (mobile) + Table (desktop) */}
            <div className="space-y-3 md:hidden">
              {filtered.length === 0 ? (
                <div className="px-6 py-10 text-center text-gray-500 dark:text-gray-400 text-sm bg-white dark:bg-gray-800 rounded-lg">
                  Nenhuma conta encontrada.
                </div>
              ) : (
                sorted.map((acc) => {
                  const statusColor =
                    acc.status === 'pending' ? 'bg-orange-100 text-orange-600 dark:bg-orange-900/30 dark:text-orange-400' :
                    acc.status === 'paid'    ? 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400' :
                                               'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400'
                  const statusLabel =
                    acc.status === 'pending' ? 'A Pagar' :
                    acc.status === 'paid'    ? 'Pago'    : 'Cancelado'
                  const isChecked = selectedIds.has(acc.id)
                  return (
                    <div
                      key={acc.id}
                      className={`bg-white dark:bg-gray-800 rounded-lg shadow-sm border transition-colors ${isChecked ? 'border-green-300 dark:border-green-700 bg-green-50/40 dark:bg-green-900/10' : 'border-gray-100 dark:border-gray-700'}`}
                      onClick={(e) => {
                        if (e.target.type === 'checkbox') return
                        handleView(acc)
                      }}
                    >
                      {/* Linha topo: checkbox | status | menu */}
                      <div className="flex items-start justify-between gap-3 p-3">
                        <label className="flex items-start gap-3 flex-1 cursor-pointer select-none" onClick={(e) => e.stopPropagation()}>
                          <PrettyCheckbox className="-mt-0.5"
                            checked={isChecked}
                            onChange={() => toggleSelect(acc.id)}
                          />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 justify-between">
                              <div className="text-sm font-semibold text-gray-900 dark:text-white uppercase truncate pr-2">
                                {acc.supplierName || 'Fornecedor Desconhecido'}
                              </div>
                              <span className={`shrink-0 px-2 py-0.5 text-[10px] font-bold rounded-full ${statusColor}`}>
                                {statusLabel}
                              </span>
                            </div>
                            <div className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5 line-clamp-2">
                              {acc.description || 'Sem descrição'}
                              {(acc.categoryName && acc.categoryName !== '-') ? ` • ${acc.categoryName}` : ''}
                            </div>
                          </div>
                        </label>
                        <div className="relative" onClick={(e) => e.stopPropagation()}>
                          <button
                            onClick={(e) => {
                              e.stopPropagation()
                              if (openMenuId === acc.id) {
                                setOpenMenuId(null)
                              } else {
                                const rect = e.currentTarget.getBoundingClientRect()
                                setMenuPos({ top: rect.bottom + window.scrollY, left: rect.left - 100 + window.scrollX })
                                setOpenMenuId(acc.id)
                              }
                            }}
                            className="p-1.5 -mr-1 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 rounded-md"
                          >
                            ⋮
                          </button>
                        </div>
                      </div>

                      {/* Valores */}
                      <div className="px-3 pb-3 grid grid-cols-3 gap-2 text-center border-t border-gray-100 dark:border-gray-700/70 pt-2">
                        <div>
                          <div className="text-[10px] uppercase tracking-wide text-gray-400 dark:text-gray-500 font-semibold mb-0.5">Original</div>
                          <div className="text-xs font-semibold text-gray-700 dark:text-gray-200">{money(acc.originalValue)}</div>
                        </div>
                        <div>
                          <div className="text-[10px] uppercase tracking-wide text-gray-400 dark:text-gray-500 font-semibold mb-0.5">Pago</div>
                          <div className="text-xs font-semibold text-green-600 dark:text-green-400">{money(acc.paidValue)}</div>
                        </div>
                        <div>
                          <div className="text-[10px] uppercase tracking-wide text-gray-400 dark:text-gray-500 font-semibold mb-0.5">A Pagar</div>
                          <div className={`text-xs font-bold ${acc.status === 'pending' && Number(acc.remainingValue||0) > 0 ? 'text-red-500 dark:text-red-400' : 'text-gray-800 dark:text-white'}`}>{money(acc.remainingValue)}</div>
                        </div>
                      </div>

                      {/* Datas */}
                      <div className="px-3 pb-3 grid grid-cols-2 gap-2 text-xs border-t border-gray-100 dark:border-gray-700/70 pt-2">
                        <div>
                          <div className="text-[10px] uppercase tracking-wide text-gray-400 dark:text-gray-500 font-semibold mb-0.5">Vencimento</div>
                          <div className={`text-[12px] font-semibold ${acc.status === 'pending' ? 'text-red-500 dark:text-red-400' : 'text-gray-500 dark:text-gray-400'}`}>
                            {dateStr(acc.dueDate) || '-'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] uppercase tracking-wide text-gray-400 dark:text-gray-500 font-semibold mb-0.5">Pagamento</div>
                          <div className="text-[12px] font-semibold text-gray-500 dark:text-gray-400">
                            {dateStr(acc.paymentDate) || '-'}
                          </div>
                        </div>
                      </div>

                      {openMenuId === acc.id && (
                        <div
                          className="fixed bg-white dark:bg-gray-700 rounded-md shadow-lg border border-gray-100 dark:border-gray-600 z-[100] py-1 w-36"
                          style={{ top: menuPos.top, left: menuPos.left }}
                          onClick={(e) => e.stopPropagation()}
                        >
                          {acc.status === 'pending' && (
                            <button onClick={(e) => { e.stopPropagation(); openPaySingle(acc); setOpenMenuId(null); }}
                              className="w-full text-left px-4 py-2 text-sm text-green-700 dark:text-green-400 hover:bg-green-50 dark:hover:bg-green-900/20 flex items-center gap-2">
                              <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 12V8H6a2 2 0 0 1-2-2c0-1.1.9-2 2-2h12v4"/><path d="M4 6v12c0 1.1.9 2 2 2h14v-4"/><path d="M18 12a2 2 0 0 0 0 4h4v-4Z"/></svg>
                              Pagar
                            </button>
                          )}
                          <button onClick={(e) => { e.stopPropagation(); handlePrintPayable(acc); setOpenMenuId(null); }}
                            className="w-full text-left px-4 py-2 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-600 flex items-center gap-2">
                            <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
                            Imprimir
                          </button>
                          <button onClick={(e) => { e.stopPropagation(); handleEdit(acc); setOpenMenuId(null); }}
                            className="w-full text-left px-4 py-2 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-600 flex items-center gap-2">
                            <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/></svg>
                            Editar
                          </button>
                          {canDelete && (
                            <button onClick={(e) => {
                              e.stopPropagation()
                              if (window.confirm('Tem certeza que deseja excluir esta conta a pagar?')) handleDelete(acc.id)
                              setOpenMenuId(null)
                            }}
                              className="w-full text-left px-4 py-2 text-sm text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 flex items-center gap-2">
                              <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-2 14a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
                              Excluir
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )
                })
              )}
            </div>

            {/* Table (somente md+) */}
            <div className="hidden md:block bg-white dark:bg-gray-800 rounded-lg shadow overflow-x-auto">
              <table className="min-w-full divide-y divide-gray-100 dark:divide-gray-700">
                <thead className="bg-gray-50 dark:bg-gray-700/50">
                  <tr>
                    <th scope="col" className="px-4 py-3 text-left w-10">
                      <PrettyCheckbox
                        checked={filtered.length > 0 && selectedIds.size === filtered.length}
                        onChange={toggleSelectAll}
                      />
                    </th>
                    <th scope="col" className="px-4 py-3 text-left text-sm font-bold text-gray-600 dark:text-gray-300">Conta</th>
                    <th scope="col" className="px-4 py-3 text-right text-sm font-bold text-gray-600 dark:text-gray-300">Valor Original</th>
                    <th scope="col" className="px-4 py-3 text-right text-sm font-bold text-gray-600 dark:text-gray-300">Valor Pago</th>
                    <th scope="col" className="px-4 py-3 text-right text-sm font-bold text-gray-600 dark:text-gray-300">A Pagar</th>
                    <th scope="col" className="px-4 py-3 text-center text-sm font-bold text-gray-600 dark:text-gray-300">Vencimento</th>
                    <th scope="col" className="px-4 py-3 text-center text-sm font-bold text-gray-600 dark:text-gray-300">Data de Pagamento</th>
                    <th scope="col" className="px-4 py-3 text-center text-sm font-bold text-gray-600 dark:text-gray-300">Status</th>
                    <th scope="col" className="px-4 py-3 w-10"></th>
                  </tr>
                </thead>
                <tbody className="bg-white dark:bg-gray-800 divide-y divide-gray-100 dark:divide-gray-700">
                  {filtered.length === 0 ? (
                    <tr>
                      <td colSpan="9" className="px-6 py-10 text-center text-gray-500 dark:text-gray-400 text-sm">
                        Nenhuma conta encontrada.
                      </td>
                    </tr>
                  ) : (
                    sorted.map((acc) => (
                      <tr 
                        key={acc.id} 
                        className="hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors cursor-pointer"
                        onClick={(e) => {
                          if (e.target.type === 'checkbox') return
                          handleView(acc)
                        }}
                      >
                        <td className="px-4 py-4 whitespace-nowrap">
                           <PrettyCheckbox
                             checked={selectedIds.has(acc.id)}
                             onChange={() => toggleSelect(acc.id)}
                           />
                        </td>
                        <td className="px-4 py-4">
                          <div className="flex flex-col">
                            <span className="text-sm text-gray-900 dark:text-white uppercase">{acc.supplierName || 'Fornecedor Desconhecido'}</span>
                            <span className="text-xs text-gray-500 dark:text-gray-400">{acc.description} | {acc.categoryName}</span>
                          </div>
                        </td>
                        <td className="px-4 py-4 whitespace-nowrap text-right text-sm text-gray-900 dark:text-white">
                          {money(acc.originalValue)}
                        </td>
                        <td className="px-4 py-4 whitespace-nowrap text-right text-sm text-gray-900 dark:text-white">
                          {money(acc.paidValue)}
                        </td>
                        <td className="px-4 py-4 whitespace-nowrap text-right text-sm text-gray-900 dark:text-white">
                          {money(acc.remainingValue)}
                        </td>
                        <td className={`px-4 py-4 whitespace-nowrap text-center text-sm ${acc.status === 'pending' ? 'text-red-500 dark:text-red-400' : 'text-gray-500 dark:text-gray-400'}`}>
                          {dateStr(acc.dueDate)}
                        </td>
                        <td className="px-4 py-4 whitespace-nowrap text-center text-sm text-gray-500 dark:text-gray-400">
                          {dateStr(acc.paymentDate)}
                        </td>
                        <td className="px-4 py-4 whitespace-nowrap text-center">
                          <span className={`px-3 py-1 inline-flex text-xs leading-5 font-semibold rounded-full ${
                            acc.status === 'pending' ? 'bg-orange-100 text-orange-600 dark:bg-orange-900/30 dark:text-orange-400' :
                            acc.status === 'paid' ? 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400' :
                            'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400'
                          }`}>
                            {acc.status === 'pending' ? 'A Pagar' : acc.status === 'paid' ? 'Pago' : 'Cancelado'}
                          </span>
                        </td>
                        <td className="px-4 py-4 text-center text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 cursor-pointer relative">
                          <button
                            onClick={(e) => {
                              e.stopPropagation()
                              if (openMenuId === acc.id) {
                                setOpenMenuId(null)
                              } else {
                                const rect = e.currentTarget.getBoundingClientRect()
                                setMenuPos({ top: rect.bottom + window.scrollY, left: rect.left - 100 + window.scrollX })
                                setOpenMenuId(acc.id)
                              }
                            }}
                            className="p-1"
                          >
                            ⋮
                          </button>
                          
                          {openMenuId === acc.id && (
                            <div 
                              className="fixed bg-white dark:bg-gray-700 rounded-md shadow-lg border border-gray-100 dark:border-gray-600 z-[100] py-1 w-36"
                              style={{ top: menuPos.top, left: menuPos.left }}
                              onClick={(e) => e.stopPropagation()}
                            >
                              {acc.status === 'pending' && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    openPaySingle(acc)
                                    setOpenMenuId(null)
                                  }}
                                  className="w-full text-left px-4 py-2 text-sm text-green-700 dark:text-green-400 hover:bg-green-50 dark:hover:bg-green-900/20 flex items-center gap-2"
                                >
                                  <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 12V8H6a2 2 0 0 1-2-2c0-1.1.9-2 2-2h12v4"/><path d="M4 6v12c0 1.1.9 2 2 2h14v-4"/><path d="M18 12a2 2 0 0 0 0 4h4v-4Z"/></svg>
                                  Pagar
                                </button>
                              )}
                              <button
                                onClick={(e) => {
                                  e.stopPropagation()
                                  handlePrintPayable(acc)
                                  setOpenMenuId(null)
                                }}
                                className="w-full text-left px-4 py-2 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-600 flex items-center gap-2"
                              >
                                <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
                                Imprimir
                              </button>
                              
                              <button
                                onClick={(e) => {
                                  e.stopPropagation()
                                  handleEdit(acc)
                                  setOpenMenuId(null)
                                }}
                                className="w-full text-left px-4 py-2 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-600 flex items-center gap-2"
                              >
                                <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/></svg>
                                Editar
                              </button>
                              
                              {canDelete && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    if (window.confirm('Tem certeza que deseja excluir esta conta a pagar?')) {
                                      handleDelete(acc.id)
                                    }
                                    setOpenMenuId(null)
                                  }}
                                  className="w-full text-left px-4 py-2 text-sm text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 flex items-center gap-2"
                                >
                                  <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-2 14a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
                                  Excluir
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

          </div>
        ) : (
          <FinancialCategoriesTab storeId={storeId} />
        )}
      </div>

      <SalesDateFilterModal
        open={isDateFilterOpen}
        onClose={() => setIsDateFilterOpen(false)}
        currentLabel={dateFilterLabel}
        onApply={({ label, start, end }) => {
          setDateFilterLabel(label)
          setDateFilterStart(start)
          setDateFilterEnd(end)
        }}
      />

      <AccountsPayableFilterModal
        open={isFilterModalOpen}
        onClose={() => setIsFilterModalOpen(false)}
        storeId={storeId}
        initialSupplierId={filterSupplierId}
        initialCategoryId={filterCategoryId}
        onApply={({ supplierId, categoryId }) => {
          setFilterSupplierId(supplierId)
          setFilterCategoryId(categoryId)
        }}
      />

      {isModalOpen && (
        <NewAccountPayableModal
          storeId={storeId}
          initialData={editingAccount}
          onClose={handleCloseModal}
          onSave={handleSave}
          onDelete={handleDelete}
          isLoading={isLoading}
        />
      )}

      {/* Modal Visualização */}
      {isViewModalOpen && viewingAccount && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 p-4"
          onClick={closeViewModal}
        >
          <div
            className="bg-white dark:bg-gray-800 rounded-xl shadow-2xl w-full max-w-md flex flex-col max-h-[90vh] animate-in fade-in zoom-in duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-5 py-4 border-b border-gray-100 dark:border-gray-700 flex items-start justify-between shrink-0">
              <div className="flex-1 min-w-0">
                <div className="text-xs text-gray-400 dark:text-gray-500 font-semibold uppercase tracking-wide mb-1">Conta a Pagar</div>
                <h3 className="text-lg font-bold text-gray-900 dark:text-white uppercase truncate">
                  {viewingAccount.supplierName || 'Fornecedor Desconhecido'}
                </h3>
                {(viewingAccount.description || viewingAccount.categoryName) && (
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5 line-clamp-2">
                    {viewingAccount.description}
                    {viewingAccount.categoryName ? ` • ${viewingAccount.categoryName}` : ''}
                  </p>
                )}
              </div>
              <button
                onClick={closeViewModal}
                className="ml-3 p-1.5 -mr-1 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 rounded-md hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
              </button>
            </div>

            {/* Body */}
            <div className="px-5 py-4 space-y-4 overflow-y-auto">
              {/* Status */}
              <div className="flex justify-center">
                {(() => {
                  const sc =
                    viewingAccount.status === 'pending' ? 'bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400 border-orange-200 dark:border-orange-800' :
                    viewingAccount.status === 'paid'    ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400 border-green-200 dark:border-green-800' :
                                                           'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400 border-red-200 dark:border-red-800'
                  const sl = viewingAccount.status === 'pending' ? 'A Pagar' : viewingAccount.status === 'paid' ? 'Pago' : 'Cancelado'
                  return (
                    <span className={`px-3 py-1 text-xs font-bold rounded-full border ${sc}`}>{sl}</span>
                  )
                })()}
              </div>

              {/* Valores */}
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="p-3 rounded-lg bg-gray-50 dark:bg-gray-700/50">
                  <div className="text-[10px] uppercase tracking-wide text-gray-400 dark:text-gray-500 font-bold mb-1">Original</div>
                  <div className="text-sm font-bold text-gray-800 dark:text-white">{money(viewingAccount.originalValue)}</div>
                </div>
                <div className="p-3 rounded-lg bg-green-50 dark:bg-green-900/20">
                  <div className="text-[10px] uppercase tracking-wide text-green-600 dark:text-green-400 font-bold mb-1">Pago</div>
                  <div className="text-sm font-bold text-green-700 dark:text-green-400">{money(viewingAccount.paidValue)}</div>
                </div>
                <div className={`p-3 rounded-lg ${viewingAccount.status === 'pending' && Number(viewingAccount.remainingValue || 0) > 0 ? 'bg-red-50 dark:bg-red-900/20' : 'bg-gray-50 dark:bg-gray-700/50'}`}>
                  <div className={`text-[10px] uppercase tracking-wide font-bold mb-1 ${viewingAccount.status === 'pending' && Number(viewingAccount.remainingValue || 0) > 0 ? 'text-red-500 dark:text-red-400' : 'text-gray-400 dark:text-gray-500'}`}>A Pagar</div>
                  <div className={`text-sm font-bold ${viewingAccount.status === 'pending' && Number(viewingAccount.remainingValue || 0) > 0 ? 'text-red-600 dark:text-red-400' : 'text-gray-800 dark:text-white'}`}>{money(viewingAccount.remainingValue)}</div>
                </div>
              </div>

              {/* Datas */}
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 rounded-lg border border-gray-100 dark:border-gray-700">
                  <div className="text-[10px] uppercase tracking-wide text-gray-400 dark:text-gray-500 font-bold mb-1">Vencimento</div>
                  <div className={`text-sm font-bold ${viewingAccount.status === 'pending' ? 'text-red-600 dark:text-red-400' : 'text-gray-700 dark:text-gray-300'}`}>
                    {dateStr(viewingAccount.dueDate) || '-'}
                  </div>
                </div>
                <div className="p-3 rounded-lg border border-gray-100 dark:border-gray-700">
                  <div className="text-[10px] uppercase tracking-wide text-gray-400 dark:text-gray-500 font-bold mb-1">Pagamento</div>
                  <div className="text-sm font-bold text-gray-700 dark:text-gray-300">
                    {dateStr(viewingAccount.paymentDate) || '-'}
                  </div>
                </div>
              </div>
            </div>

            {/* Footer Ações */}
            <div className="px-5 py-4 border-t border-gray-100 dark:border-gray-700 flex flex-col sm:flex-row gap-2 justify-end shrink-0 bg-gray-50/50 dark:bg-gray-800/50 rounded-b-xl">
              <button
                onClick={closeViewModal}
                className="px-4 py-2 text-sm font-semibold text-gray-700 dark:text-gray-300 bg-white dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-600 transition-colors"
              >
                Fechar
              </button>
              <div className="flex gap-2 justify-end flex-1">
                <button
                  onClick={() => { closeViewModal(); handleEdit(viewingAccount) }}
                  className="px-4 py-2 text-sm font-semibold text-gray-700 dark:text-gray-200 bg-white dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-600 transition-colors flex items-center justify-center gap-1.5"
                >
                  <svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/></svg>
                  Editar
                </button>
                {viewingAccount.status === 'pending' && (
                  <button
                    onClick={() => { closeViewModal(); openPaySingle(viewingAccount) }}
                    className="px-4 py-2 text-sm font-semibold text-white bg-green-600 rounded-lg hover:bg-green-700 transition-colors flex items-center justify-center gap-1.5 shadow-sm"
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 12V8H6a2 2 0 0 1-2-2c0-1.1.9-2 2-2h12v4"/><path d="M4 6v12c0 1.1.9 2 2 2h14v-4"/><path d="M18 12a2 2 0 0 0 0 4h4v-4Z"/></svg>
                    Pagar
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Pagamento */}
      {isPayModalOpen && (
        <div
          className="fixed inset-0 z-[85] flex items-center justify-center bg-black/40 p-4"
          onClick={() => !isLoading && closePayModal()}
        >
          <div
            className="bg-white dark:bg-gray-800 rounded-xl shadow-2xl w-full max-w-md flex flex-col max-h-[90vh] animate-in fade-in zoom-in duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-5 py-4 border-b border-gray-100 dark:border-gray-700 flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-lg font-bold text-gray-900 dark:text-white">Registrar Pagamento</h3>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                  {payTargets.length === 1 ? '1 conta selecionada' : `${payTargets.length} contas selecionadas`}
                </p>
              </div>
              <button
                onClick={closePayModal}
                disabled={isLoading}
                className="p-1.5 -mr-1 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 rounded-md hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors disabled:opacity-50"
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
              </button>
            </div>

            {/* Body */}
            <div className="px-5 py-4 space-y-4 overflow-y-auto">
              {payError && (
                <div className="p-3 rounded-lg bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 text-sm text-red-700 dark:text-red-400 font-medium flex items-start gap-2">
                  <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="mt-0.5 shrink-0"><circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/></svg>
                  {payError}
                </div>
              )}

              {/* Lista de contas */}
              <div className="space-y-3">
                {payTargets.map((acc) => {
                  const remaining = Number(acc.remainingValue || 0)
                  const paying = parseMoney(payAmounts[acc.id] || 0)
                  const after = Math.max(0, remaining - paying)
                  return (
                    <div key={acc.id} className="p-3 rounded-lg border border-gray-100 dark:border-gray-700 space-y-3 bg-gray-50/50 dark:bg-gray-700/30">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex-1 min-w-0">
                          <div className="text-sm font-bold text-gray-900 dark:text-white uppercase truncate">
                            {acc.supplierName || 'Fornecedor'}
                          </div>
                          {(acc.description || acc.categoryName) && (
                            <div className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5 line-clamp-1">
                              {acc.description || ''}{acc.categoryName ? ` • ${acc.categoryName}` : ''}
                            </div>
                          )}
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-[10px] uppercase tracking-wide text-gray-400 dark:text-gray-500 font-bold">Saldo</div>
                          <div className="text-sm font-bold text-red-600 dark:text-red-400">{money(remaining)}</div>
                        </div>
                      </div>

                      {/* Input valor */}
                      <div>
                        <label className="block text-[11px] uppercase tracking-wide text-gray-500 dark:text-gray-400 font-bold mb-1">Valor a pagar</label>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            inputMode="decimal"
                            value={payAmounts[acc.id] || ''}
                            onChange={(e) => {
                              setPayAmounts(prev => ({ ...prev, [acc.id]: e.target.value }))
                              setPayError('')
                            }}
                            onBlur={(e) => {
                              const formatted = formatMoneyInput(e.target.value)
                              setPayAmounts(prev => ({ ...prev, [acc.id]: formatted }))
                            }}
                            className="flex-1 px-3 py-2 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-600 rounded-lg text-sm font-bold text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-green-500 transition-all"
                            placeholder="0,00"
                            disabled={isLoading}
                          />
                          <button
                            onClick={() => {
                              setPayAmounts(prev => ({ ...prev, [acc.id]: formatMoneyInput(remaining) }))
                              setPayError('')
                            }}
                            type="button"
                            disabled={isLoading}
                            className="px-3 py-2 text-xs font-bold bg-green-50 dark:bg-green-900/30 text-green-700 dark:text-green-400 border border-green-200 dark:border-green-800 rounded-lg hover:bg-green-100 dark:hover:bg-green-900/50 transition-colors whitespace-nowrap disabled:opacity-50"
                          >
                            Total
                          </button>
                        </div>
                        {paying > 0 && (
                          <div className="mt-2 flex items-center justify-between text-[11px]">
                            <span className="text-gray-500 dark:text-gray-400">
                              Restará a quitar:
                            </span>
                            <span className={`font-bold ${Math.round(after * 100) <= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                              {Math.round(after * 100) <= 0 ? '✓ Saldo quitado' : money(after)}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>

              {/* Resumo */}
              <div className="pt-3 border-t border-gray-100 dark:border-gray-700 space-y-2">
                <div className="flex justify-between items-center text-sm">
                  <span className="text-gray-600 dark:text-gray-400 font-medium">Total pago nesta operação:</span>
                  <span className="font-bold text-gray-900 dark:text-white text-lg">{money(totalPay)}</span>
                </div>
                <div className="flex justify-between items-center text-sm">
                  <span className="text-gray-600 dark:text-gray-400 font-medium">Saldo remanescente após:</span>
                  <span className={`font-bold text-base ${Math.round(totalRemaining * 100) <= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                    {money(totalRemaining)}
                  </span>
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="px-5 py-4 border-t border-gray-100 dark:border-gray-700 flex gap-2 justify-end shrink-0 bg-gray-50/50 dark:bg-gray-800/50 rounded-b-xl">
              <button
                onClick={closePayModal}
                disabled={isLoading}
                className="px-4 py-2 text-sm font-semibold text-gray-700 dark:text-gray-300 bg-white dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-600 transition-colors disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                onClick={confirmPayments}
                disabled={isLoading || Math.round(totalPay * 100) <= 0}
                className="px-5 py-2 text-sm font-bold text-white bg-green-600 rounded-lg hover:bg-green-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed shadow-sm flex items-center gap-2"
              >
                {isLoading && <SaveSpinner />}
                {isLoading ? 'Processando...' : 'Confirmar Pagamento'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
