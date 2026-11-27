import React, { useEffect, useMemo, useState } from 'react'
import {
  listenFiscalNotes,
  formatAccessKey,
  getFiscalStatusBadge,
  printDanfePdf,
  downloadDanfePdf,
  downloadXmlFile
} from '../services/fiscal'
import { httpsCallable } from 'firebase/functions'
import { functions } from '../lib/firebase'
import {
  FileText,
  Search,
  RefreshCw,
  Printer,
  Download,
  XCircle,
  Settings,
  AlertCircle,
  ExternalLink,
  Copy,
  Check,
  Calendar,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Ban,
  HelpCircle,
  Info,
  FileDown,
  Eye
} from 'lucide-react'

/**
 * Traduz e analisa mensagens de erro comuns da SEFAZ para orientar o lojista em português claro.
 */
function explainSefazError(msg) {
  const m = String(msg || '').toLowerCase()
  if (!m) return null

  if (m.includes('719') || m.includes('identificação do destinatário') || m.includes('destinatario')) {
    return {
      codigo: 'Rejeição 719',
      titulo: 'Falta CPF ou CNPJ do Cliente',
      explicacao: 'A SEFAZ exige obrigatoriamente a identificação do cliente com CPF ou CNPJ válido para emissão de NF-e (Modelo 55).',
      solucao: 'Para vendas no balcão sem CPF, emita como NFC-e (Cupom Fiscal). Para emitir NF-e grande, informe o CPF/CNPJ do destinatário.'
    }
  }

  if (m.includes('csc') || m.includes('token') || m.includes('qr-code')) {
    return {
      codigo: 'Erro CSC / QR-Code',
      titulo: 'Código CSC de NFC-e Inválido ou Ausente',
      explicacao: 'A SEFAZ exige o Código de Segurança do Contribuinte (CSC) e o ID do Token para gerar o QR-Code obrigatório no cupom fiscal.',
      solucao: 'Acesse "Configurações Fiscais", verifique o ID do Token (ex: 000002) e o código alfanumérico do CSC gerado no portal da SEFAZ.'
    }
  }

  if (m.includes('ncm') || m.includes('8517') || m.includes('tabela')) {
    return {
      codigo: 'Rejeição NCM',
      titulo: 'Código NCM Inválido no Produto',
      explicacao: 'O código NCM (Nomenclatura Comum do Mercosul) de um ou mais produtos não existe na tabela oficial da Receita Federal.',
      solucao: 'Edite o produto e preencha um código NCM válido com 8 dígitos numéricos (ex: 85171300 para smartphones).'
    }
  }

  if (m.includes('regime') || m.includes('csosn') || m.includes('cst') || m.includes('modbc') || m.includes('vbc')) {
    return {
      codigo: 'Incompatibilidade Tributária',
      explicacao: 'A SEFAZ detectou divergência entre o Regime Tributário da empresa e a tributação dos itens.',
      titulo: 'Regime Tributário (Simples Nacional vs Normal)',
      solucao: 'Para empresas do Simples Nacional (CRT 1), as notas devem utilizar CSOSN 102 sem destaque de base de cálculo de ICMS.'
    }
  }

  if (m.includes('duplicidade') || m.includes('204') || m.includes('539')) {
    return {
      codigo: 'Rejeição 204 / 539',
      titulo: 'Duplicidade de Número de Nota Fiscal',
      explicacao: 'A SEFAZ informou que uma nota com essa mesma série e número já foi transmitida anteriormente.',
      solucao: 'Acesse "Configurações Fiscais" e aumente o "Próximo Número" para um valor superior ao último emitido.'
    }
  }

  if (m.includes('certificado') || m.includes('senha') || m.includes('assinatura') || m.includes('vencido')) {
    return {
      codigo: 'Falha de Certificado',
      titulo: 'Certificado Digital A1 ou Senha',
      explicacao: 'A SEFAZ não conseguiu validar a assinatura digital da nota.',
      solucao: 'Verifique se o arquivo .pfx e a senha do certificado estão corretos e válidos nas Configurações Fiscais.'
    }
  }

  if (m.includes('habilitada') || m.includes('credenciada')) {
    return {
      codigo: 'Empresa Não Credenciada',
      titulo: 'Empresa Não Habilitada na SEFAZ',
      explicacao: 'A empresa ainda não possui credenciamento liberado para emissão no ambiente de produção da SEFAZ.',
      solucao: 'Verifique com o suporte da Focus NFe ou com o seu contador o credenciamento de produção da empresa na SEFAZ estadual.'
    }
  }

  return {
    codigo: 'Aviso SEFAZ',
    titulo: 'Rejeição Retornada pela SEFAZ',
    explicacao: msg,
    solucao: 'Verifique os dados transmitidos ou consulte o contador da empresa com a mensagem de erro acima.'
  }
}

export default function FiscalNotesPage({ storeId, store, onNavigate }) {
  const [notes, setNotes] = useState([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all') // 'all' | 'autorizado' | 'processando' | 'cancelado' | 'rejeitado' | 'erro'
  const [typeFilter, setTypeFilter] = useState('all') // 'all' | 'nfe' | 'nfce'
  const [checkingId, setCheckingId] = useState(null)
  const [copiedKey, setCopiedKey] = useState(null)

  // Modal de Detalhes do Erro SEFAZ
  const [selectedErrorNote, setSelectedErrorNote] = useState(null)

  // Cancel Modal State
  const [cancelModalNote, setCancelModalNote] = useState(null)
  const [cancelReason, setCancelReason] = useState('')
  const [canceling, setCanceling] = useState(false)
  const [actionError, setActionError] = useState('')
  const [actionSuccess, setActionSuccess] = useState('')

  useEffect(() => {
    if (!storeId) {
      setLoading(false)
      return
    }

    setLoading(true)
    const unsubscribe = listenFiscalNotes(storeId, (data) => {
      setNotes(data || [])
      setLoading(false)
    })

    return () => unsubscribe && unsubscribe()
  }, [storeId])

  const money = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

  const formatDate = (ts) => {
    if (!ts) return '-'
    const d = ts.toDate ? ts.toDate() : new Date(ts)
    return d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
  }

  // Filtragem com suporte a todos os status
  const filtered = useMemo(() => {
    return notes.filter((n) => {
      // Filtro de Status com normalização usando status resolvido
      const badge = getFiscalStatusBadge(n)
      const effectiveStatus = badge.label.toLowerCase()

      if (statusFilter !== 'all') {
        if (statusFilter === 'autorizado' && !(effectiveStatus === 'pronto / autorizado' || effectiveStatus.includes('autorizado'))) return false
        if (statusFilter === 'processando' && !(effectiveStatus === 'processando')) return false
        if (statusFilter === 'cancelado' && !(effectiveStatus === 'cancelado')) return false
        if (statusFilter === 'rejeitado' && !(effectiveStatus.includes('rejeitado') || effectiveStatus.includes('recusado'))) return false
        if (statusFilter === 'erro' && !(effectiveStatus.includes('erro'))) return false
      }

      // Filtro de Tipo
      if (typeFilter !== 'all' && n.type !== typeFilter) return false

      // Busca texto
      const q = search.trim().toLowerCase()
      if (!q) return true

      const recipient = String(n.recipientName || '').toLowerCase()
      const doc = String(n.recipientCpfCnpj || '').toLowerCase()
      const number = String(n.number || '')
      const key = String(n.accessKey || '').toLowerCase()
      const ref = String(n.reference || '').toLowerCase()
      const msg = String(n.sefazMessage || '').toLowerCase()

      return recipient.includes(q) || doc.includes(q) || number.includes(q) || key.includes(q) || ref.includes(q) || msg.includes(q)
    })
  }, [notes, search, statusFilter, typeFilter])

  // Totais separados por categoria visual
  const totals = useMemo(() => {
    const resolvedNotes = notes.map((n) => ({
      ...n,
      effectiveStatus: getFiscalStatusBadge(n).label
    }))

    const autorizadas = resolvedNotes.filter((n) => {
      return n.effectiveStatus === 'Pronto / Autorizado' || n.effectiveStatus.includes('Autorizado')
    })
    const processando = resolvedNotes.filter((n) => {
      return n.effectiveStatus === 'Processando'
    })
    const canceladas = resolvedNotes.filter((n) => {
      return n.effectiveStatus === 'Cancelado'
    })
    const rejeitadas = resolvedNotes.filter((n) => {
      return n.effectiveStatus === 'Recusado / Rejeitado' || n.effectiveStatus === 'Rejeitado'
    })
    const erros = resolvedNotes.filter((n) => {
      return n.effectiveStatus === 'Erro na Emissão'
    })

    return {
      autorizadas: {
        count: autorizadas.length,
        value: autorizadas.reduce((s, n) => s + Number(n.totalValue || 0), 0)
      },
      processando: {
        count: processando.length,
        value: processando.reduce((s, n) => s + Number(n.totalValue || 0), 0)
      },
      canceladas: {
        count: canceladas.length,
        value: canceladas.reduce((s, n) => s + Number(n.totalValue || 0), 0)
      },
      rejeitadas: {
        count: rejeitadas.length,
        value: rejeitadas.reduce((s, n) => s + Number(n.totalValue || 0), 0)
      },
      erros: {
        count: erros.length,
        value: erros.reduce((s, n) => s + Number(n.totalValue || 0), 0)
      }
    }
  }, [notes])

  // Consulta status junto à SEFAZ
  const handleCheckStatus = async (note) => {
    try {
      setCheckingId(note.id)
      setActionError('')
      setActionSuccess('')

      const checkFn = httpsCallable(functions, 'focusCheckNoteStatus')
      const res = await checkFn({
        storeId,
        reference: note.reference,
        type: note.type,
        noteId: note.id
      })

      const status = res?.data?.status || 'desconhecido'
      const sefazMsg = res?.data?.data?.mensagem_sefaz || ''
      let msg = `Status da nota atualizado com sucesso: ${status.toUpperCase()}`
      if (sefazMsg) msg += ` - ${sefazMsg}`
      setActionSuccess(msg)
    } catch (err) {
      console.error('Erro ao consultar status:', err)
      setActionError(`Erro ao consultar SEFAZ: ${err.message || 'Verifique sua conexão.'}`)
    } finally {
      setCheckingId(null)
    }
  }

  // Cancelamento de Nota Fiscal
  const handleCancelNote = async () => {
    if (!cancelModalNote) return
    const cleanReason = cancelReason.trim()
    if (cleanReason.length < 15) {
      alert('A justificativa de cancelamento deve ter pelo menos 15 caracteres conforme exigido pela SEFAZ.')
      return
    }

    try {
      setCanceling(true)
      setActionError('')
      setActionSuccess('')

      const cancelFn = httpsCallable(functions, 'focusCancelNote')
      const res = await cancelFn({
        storeId,
        reference: cancelModalNote.reference,
        type: cancelModalNote.type,
        noteId: cancelModalNote.id,
        reason: cleanReason
      })

      if (res.data?.ok) {
        setActionSuccess(`Nota fiscal nº ${cancelModalNote.number} cancelada com sucesso junto à SEFAZ!`)
        setCancelModalNote(null)
        setCancelReason('')
      } else {
        setActionError(`Não foi possível cancelar: ${res.data?.message || 'Erro SEFAZ'}`)
      }
    } catch (err) {
      console.error('Erro ao cancelar nota:', err)
      setActionError(`Erro ao cancelar nota: ${err.message || 'Verifique os prazos de cancelamento da SEFAZ.'}`)
    } finally {
      setCanceling(false)
    }
  }

  const copyToClipboard = (text, id) => {
    if (!text) return
    navigator.clipboard.writeText(text)
    setCopiedKey(id)
    setTimeout(() => setCopiedKey(null), 2000)
  }

  // Impressão da DANFE sem tela em branco (via blob local ou janela de visualização)
  const handleDirectPrint = async (danfeUrl, note) => {
    if (!danfeUrl) return
    try {
      await printDanfePdf({ danfeUrl, storeId: note?.storeId || storeId })
    } catch (e) {
      console.warn('Fallback impressão direta:', e)
      window.open(danfeUrl, '_blank')
    }
  }

  // Baixa o arquivo PDF do DANFE diretamente para a máquina do usuário
  const handleDownloadPdf = async (note) => {
    if (!note?.danfeUrl) return
    try {
      const fileName = `DANFE_${note.type ? String(note.type).toUpperCase() : 'NFE'}_${note.number || note.id}.pdf`
      await downloadDanfePdf({
        danfeUrl: note.danfeUrl,
        storeId: note.storeId || storeId,
        fileName
      })
      setActionSuccess(`Download do DANFE (PDF) iniciado: ${fileName}`)
      setTimeout(() => setActionSuccess(''), 4000)
    } catch (e) {
      console.error('Erro ao baixar DANFE PDF:', e)
      setActionError(`Falha ao baixar DANFE: ${e.message}`)
    }
  }

  // Baixa o XML oficial da SEFAZ
  const handleDownloadXml = (note) => {
    if (!note?.xmlUrl) return
    try {
      const fileName = `NFe_${note.number || note.id}.xml`
      downloadXmlFile({ xmlUrl: note.xmlUrl, fileName })
      setActionSuccess(`Download do XML iniciado: ${fileName}`)
      setTimeout(() => setActionSuccess(''), 4000)
    } catch (e) {
      console.error('Erro ao baixar XML:', e)
    }
  }

  return (
    <div className="w-full space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white dark:bg-gray-800 p-6 rounded-lg shadow">
        <div>
          <h2 className="text-xl font-bold text-gray-800 dark:text-white flex items-center gap-2">
            <FileText className="text-green-600 dark:text-green-400" size={24} />
            Gerenciador de Notas Fiscais (NF-e / NFC-e)
          </h2>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            Consulte o status na SEFAZ, veja o motivo detalhado de rejeições, imprima DANFE e baixe XMLs oficiais.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {onNavigate && (
            <button
              onClick={() => onNavigate('configuracoesFiscais')}
              className="px-4 py-2 bg-gray-100 hover:bg-gray-200 dark:bg-gray-700 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200 rounded text-sm font-medium flex items-center gap-1.5 transition-colors"
            >
              <Settings size={16} />
              Configurações Fiscais
            </button>
          )}
        </div>
      </div>

      {actionError && (
        <div className="p-4 bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 rounded-lg text-sm flex items-center gap-2">
          <AlertCircle size={18} className="flex-shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {actionSuccess && (
        <div className="p-4 bg-green-50 dark:bg-green-900/30 border border-green-200 dark:border-green-800 text-green-700 dark:text-green-300 rounded-lg text-sm flex items-center gap-2">
          <Check size={18} className="flex-shrink-0" />
          <span>{actionSuccess}</span>
        </div>
      )}

      {/* Cards de Resumo com cores para cada Status */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {/* 1. PRONTO / AUTORIZADAS (VERDE) */}
        <div
          onClick={() => setStatusFilter(statusFilter === 'autorizado' ? 'all' : 'autorizado')}
          className={`p-3.5 rounded-lg border cursor-pointer transition-all ${
            statusFilter === 'autorizado'
              ? 'bg-emerald-50 border-emerald-500 dark:bg-emerald-950/40 dark:border-emerald-600 shadow'
              : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 hover:border-emerald-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              Pronto / Autorizadas
            </span>
            <CheckCircle2 size={16} className="text-emerald-600" />
          </div>
          <div className="text-2xl font-black text-gray-900 dark:text-white mt-1">
            {totals.autorizadas.count}
          </div>
          <div className="text-xs text-gray-500 mt-0.5 font-medium">
            {money(totals.autorizadas.value)}
          </div>
        </div>

        {/* 2. PROCESSANDO (AMARELO / ÂMBAR) */}
        <div
          onClick={() => setStatusFilter(statusFilter === 'processando' ? 'all' : 'processando')}
          className={`p-3.5 rounded-lg border cursor-pointer transition-all ${
            statusFilter === 'processando'
              ? 'bg-amber-50 border-amber-500 dark:bg-amber-950/40 dark:border-amber-600 shadow'
              : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 hover:border-amber-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
              Processando
            </span>
            <Clock size={16} className="text-amber-600" />
          </div>
          <div className="text-2xl font-black text-gray-900 dark:text-white mt-1">
            {totals.processando.count}
          </div>
          <div className="text-xs text-gray-500 mt-0.5 font-medium">
            {money(totals.processando.value)}
          </div>
        </div>

        {/* 3. RECUSADAS / REJEITADAS (VERMELHO CARMIM) */}
        <div
          onClick={() => setStatusFilter(statusFilter === 'rejeitado' ? 'all' : 'rejeitado')}
          className={`p-3.5 rounded-lg border cursor-pointer transition-all ${
            statusFilter === 'rejeitado'
              ? 'bg-rose-50 border-rose-500 dark:bg-rose-950/40 dark:border-rose-600 shadow'
              : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 hover:border-rose-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-rose-700 dark:text-rose-400">
              Recusadas (SEFAZ)
            </span>
            <XCircle size={16} className="text-rose-600" />
          </div>
          <div className="text-2xl font-black text-gray-900 dark:text-white mt-1">
            {totals.rejeitadas.count}
          </div>
          <div className="text-xs text-gray-500 mt-0.5 font-medium">
            {money(totals.rejeitadas.value)}
          </div>
        </div>

        {/* 4. ERROS DE EMISSÃO (LARANJA / VERMELHO) */}
        <div
          onClick={() => setStatusFilter(statusFilter === 'erro' ? 'all' : 'erro')}
          className={`p-3.5 rounded-lg border cursor-pointer transition-all ${
            statusFilter === 'erro'
              ? 'bg-red-50 border-red-500 dark:bg-red-950/40 dark:border-red-600 shadow'
              : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 hover:border-red-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-red-700 dark:text-red-400">
              Erros na Emissão
            </span>
            <AlertTriangle size={16} className="text-red-600" />
          </div>
          <div className="text-2xl font-black text-gray-900 dark:text-white mt-1">
            {totals.erros.count}
          </div>
          <div className="text-xs text-gray-500 mt-0.5 font-medium">
            {money(totals.erros.value)}
          </div>
        </div>

        {/* 5. CANCELADAS (CINZA) */}
        <div
          onClick={() => setStatusFilter(statusFilter === 'cancelado' ? 'all' : 'cancelado')}
          className={`p-3.5 rounded-lg border cursor-pointer transition-all ${
            statusFilter === 'cancelado'
              ? 'bg-gray-100 border-gray-500 dark:bg-gray-700/60 dark:border-gray-500 shadow'
              : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 hover:border-gray-400'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-gray-700 dark:text-gray-400">
              Canceladas
            </span>
            <Ban size={16} className="text-gray-500" />
          </div>
          <div className="text-2xl font-black text-gray-900 dark:text-white mt-1">
            {totals.canceladas.count}
          </div>
          <div className="text-xs text-gray-500 mt-0.5 font-medium">
            {money(totals.canceladas.value)}
          </div>
        </div>
      </div>

      {/* Barra de Filtros e Busca */}
      <div className="bg-white dark:bg-gray-800 p-4 rounded-lg shadow flex flex-col sm:flex-row gap-3 items-center justify-between">
        <div className="w-full sm:w-96 relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nº, cliente, CPF/CNPJ, erro, chave..."
            className="w-full pl-9 pr-3 py-2 rounded border bg-gray-50 dark:bg-gray-700 border-gray-300 dark:border-gray-600 text-sm text-gray-800 dark:text-white"
          />
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          {/* Filtro de Tipo */}
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="border dark:border-gray-600 rounded px-3 py-2 text-sm bg-white dark:bg-gray-700 text-gray-700 dark:text-gray-200 font-medium"
          >
            <option value="all">Todos os Tipos (NF-e e NFC-e)</option>
            <option value="nfe">NF-e (Mod. 55 - Nota Grande)</option>
            <option value="nfce">NFC-e (Mod. 65 - Cupom Balcão)</option>
          </select>

          {/* Filtro de Status */}
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="border dark:border-gray-600 rounded px-3 py-2 text-sm bg-white dark:bg-gray-700 text-gray-700 dark:text-gray-200 font-medium"
          >
            <option value="all">Todos os Status SEFAZ</option>
            <option value="autorizado">Pronto / Autorizadas</option>
            <option value="processando">Em Processamento</option>
            <option value="rejeitado">Recusadas / Rejeitadas</option>
            <option value="erro">Erros na Emissão</option>
            <option value="cancelado">Canceladas</option>
          </select>
        </div>
      </div>

      {/* Tabela de Notas Fiscais */}
      <div className="bg-white dark:bg-gray-800 rounded-lg shadow overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-gray-500">Carregando notas fiscais...</div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center text-gray-500">
            Nenhuma nota fiscal encontrada com os filtros selecionados.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead className="bg-gray-50 dark:bg-gray-700 text-gray-600 dark:text-gray-300 text-xs uppercase font-semibold border-b dark:border-gray-600">
                <tr>
                  <th className="p-4">Tipo / Nº</th>
                  <th className="p-4">Data Emissão</th>
                  <th className="p-4">Destinatário</th>
                  <th className="p-4">Valor</th>
                  <th className="p-4">Status SEFAZ</th>
                  <th className="p-4">Chave de Acesso</th>
                  <th className="p-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y dark:divide-gray-700 text-gray-800 dark:text-gray-200">
                {filtered.map((note) => {
                  const badge = getFiscalStatusBadge(note)
                  const effectiveStatus = badge.label
                  const isAuthorized = effectiveStatus === 'Pronto / Autorizado' || effectiveStatus.includes('Autorizado')
                  const isProcessing = effectiveStatus === 'Processando'
                  const isCancelled = effectiveStatus === 'Cancelado'
                  // Use badge.type for rejection status - resolveNoteStatus is embedded in getFiscalStatusBadge
                  // but we use badge.type which already respects the authorization rules

                  return (
                    <tr key={note.id} className="hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors">
                      {/* Tipo / Nº */}
                      <td className="p-4 whitespace-nowrap">
                        <div className="font-bold flex items-center gap-1.5">
                          <span
                            className={`px-2 py-0.5 rounded text-xs uppercase font-bold ${
                              note.type === 'nfce'
                                ? 'bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300'
                                : 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300'
                            }`}
                          >
                            {note.type === 'nfce' ? 'NFC-e' : 'NF-e'}
                          </span>
                          <span>Nº {note.number}</span>
                        </div>
                        <div className="text-xs text-gray-400 mt-0.5">Série {note.series || '1'}</div>
                      </td>

                      {/* Data Emissão */}
                      <td className="p-4 whitespace-nowrap text-gray-600 dark:text-gray-400">
                        {formatDate(note.createdAt)}
                      </td>

                      {/* Destinatário */}
                      <td className="p-4">
                        <div className="font-medium text-gray-900 dark:text-white truncate max-w-xs">
                          {note.recipientName || 'Consumidor Final'}
                        </div>
                        {note.recipientCpfCnpj && (
                          <div className="text-xs text-gray-400 font-mono">{note.recipientCpfCnpj}</div>
                        )}
                      </td>

                      {/* Valor */}
                      <td className="p-4 font-bold whitespace-nowrap">
                        {money(note.totalValue)}
                      </td>

                      {/* Status SEFAZ com Cores Bem Distintas */}
                      <td className="p-4">
                        <div className="flex flex-col gap-1 items-start">
                          <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border shadow-sm ${badge.color}`}>
                            {badge.type === 'success' && <CheckCircle2 size={13} className="text-emerald-600 dark:text-emerald-400 flex-shrink-0" />}
                            {badge.type === 'warning' && <RefreshCw size={13} className="text-amber-600 dark:text-amber-400 animate-spin flex-shrink-0" />}
                            {badge.type === 'rejected' && <XCircle size={13} className="text-rose-600 dark:text-rose-400 flex-shrink-0" />}
                            {badge.type === 'error' && <AlertTriangle size={13} className="text-red-600 dark:text-red-400 flex-shrink-0" />}
                            {badge.type === 'neutral' && <Ban size={13} className="text-gray-500 dark:text-gray-400 flex-shrink-0" />}
                            <span>{badge.label}</span>
                          </span>

                          {note.environment === 'homologacao' && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] bg-yellow-100 text-yellow-800 dark:bg-yellow-900/40 dark:text-yellow-300 font-mono font-medium">
                              HOMOLOGAÇÃO
                            </span>
                          )}

                          {/* Se houver mensagem de erro ou status de rejeição, exibe o aviso com link para abrir os detalhes */}
                          {badge.type === 'rejected' || badge.type === 'error' && (
                            <button
                              type="button"
                              onClick={() => setSelectedErrorNote(note)}
                              className="mt-1 flex items-center gap-1 text-[11px] font-medium text-red-700 hover:text-red-900 dark:text-red-300 dark:hover:text-red-100 bg-red-50 hover:bg-red-100 dark:bg-red-950/40 dark:hover:bg-red-900/60 border border-red-200 dark:border-red-800 px-2 py-0.5 rounded transition-colors text-left"
                              title="Clique para ver o motivo completo da rejeição pela SEFAZ"
                            >
                              <AlertTriangle size={12} className="flex-shrink-0 text-red-600 dark:text-red-400" />
                              <span className="truncate max-w-[200px]">
                                {note.sefazMessage || 'Ver motivo do erro'}
                              </span>
                            </button>
                          )}
                        </div>
                      </td>

                      {/* Chave de Acesso */}
                      <td className="p-4 font-mono text-xs">
                        {note.accessKey ? (
                          <div className="flex items-center gap-1">
                            <span title={note.accessKey} className="truncate max-w-[140px]">
                              {formatAccessKey(note.accessKey)}
                            </span>
                            <button
                              onClick={() => copyToClipboard(note.accessKey, note.id)}
                              className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
                              title="Copiar chave de acesso"
                            >
                              {copiedKey === note.id ? <Check size={14} className="text-green-600" /> : <Copy size={14} />}
                            </button>
                          </div>
                        ) : (
                          <span className="text-gray-400 italic">
                            {badge.type === 'rejected' || badge.type === 'error' ? 'Não gerada' : 'Aguardando SEFAZ'}
                          </span>
                        )}
                      </td>

                      {/* Ações */}
                      <td className="p-4 whitespace-nowrap text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {/* Botão Ver Erro (quando rejeitado/erro) */}
                          {(badge.type === 'rejected' || badge.type === 'error') && (
                            <button
                              onClick={() => setSelectedErrorNote(note)}
                              title="Ver Detalhes do Erro SEFAZ"
                              className="p-1.5 text-red-600 hover:text-red-800 dark:text-red-400 dark:hover:text-red-200 hover:bg-red-50 dark:hover:bg-red-900/30 rounded"
                            >
                              <AlertTriangle size={16} />
                            </button>
                          )}

                          {/* DANFE PDF - Impressão Direta (sem página em branco) */}
                          {note.danfeUrl && (
                            <button
                              onClick={() => handleDirectPrint(note.danfeUrl, note)}
                              title="Imprimir DANFE diretamente"
                              className="p-1.5 text-emerald-600 hover:text-emerald-800 dark:text-emerald-400 dark:hover:text-emerald-200 hover:bg-emerald-50 dark:hover:bg-emerald-900/30 rounded"
                            >
                              <Printer size={16} />
                            </button>
                          )}

                          {/* Visualizar DANFE (Abre PDF em nova aba) */}
                          {note.danfeUrl && (
                            <a
                              href={note.danfeUrl}
                              target="_blank"
                              rel="noreferrer"
                              title="Visualizar DANFE (PDF em nova aba)"
                              className="p-1.5 text-violet-600 hover:text-violet-800 dark:text-violet-400 dark:hover:text-violet-200 hover:bg-violet-50 dark:hover:bg-violet-900/30 rounded"
                            >
                              <Eye size={16} />
                            </a>
                          )}

                          {/* Baixar DANFE em Arquivo PDF */}
                          {note.danfeUrl && (
                            <button
                              type="button"
                              onClick={() => handleDownloadPdf(note)}
                              title="Baixar arquivo PDF da DANFE"
                              className="p-1.5 text-amber-600 hover:text-amber-800 dark:text-amber-400 dark:hover:text-amber-200 hover:bg-amber-50 dark:hover:bg-amber-900/30 rounded"
                            >
                              <FileDown size={16} />
                            </button>
                          )}

                          {/* Baixar XML Oficial da SEFAZ */}
                          {note.xmlUrl && (
                            <button
                              type="button"
                              onClick={() => handleDownloadXml(note)}
                              title="Baixar XML Oficial da SEFAZ"
                              className="p-1.5 text-blue-600 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-200 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded"
                            >
                              <Download size={16} />
                            </button>
                          )}

                          {/* Consultar Status na SEFAZ */}
                          <button
                            disabled={checkingId === note.id}
                            onClick={() => handleCheckStatus(note)}
                            title="Atualizar status na SEFAZ"
                            className="p-1.5 text-gray-600 hover:text-amber-600 dark:text-gray-300 dark:hover:text-amber-400 hover:bg-gray-100 dark:hover:bg-gray-600 rounded disabled:opacity-50"
                          >
                            <RefreshCw size={16} className={checkingId === note.id ? 'animate-spin' : ''} />
                          </button>

                          {/* Cancelar Nota (quando autorizada) */}
                          {isAuthorized && !isCancelled && (
                            <button
                              onClick={() => {
                                setCancelModalNote(note)
                                setCancelReason('')
                              }}
                              title="Cancelar Nota Fiscal na SEFAZ"
                              className="p-1.5 text-gray-600 hover:text-red-600 dark:text-gray-300 dark:hover:text-red-400 hover:bg-gray-100 dark:hover:bg-gray-600 rounded"
                            >
                              <XCircle size={16} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* MODAL DE DETALHES DO ERRO / REJEIÇÃO SEFAZ */}
      {selectedErrorNote && (() => {
        const expl = explainSefazError(selectedErrorNote.sefazMessage)
        const noteBadge = getFiscalStatusBadge(selectedErrorNote.status)

        return (
          <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
            <div className="bg-white dark:bg-gray-800 rounded-xl max-w-2ln w-full p-6 shadow-2xl space-y-5 border border-red-200 dark:border-red-900/60 max-h-[90vh] overflow-y-auto">
              {/* Header do Erro */}
              <div className="flex items-start justify-between pb-4 border-b dark:border-gray-700">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-red-100 dark:bg-red-900/40 text-red-600 dark:text-red-400 flex items-center justify-center flex-shrink-0">
                    <AlertTriangle size={22} />
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-gray-900 dark:text-white">
                      Motivo da Rejeição / Erro SEFAZ
                    </h3>
                    <p className="text-xs text-gray-500 dark:text-gray-400">
                      {selectedErrorNote.type === 'nfce' ? 'NFC-e (Cupom Fiscal)' : 'NF-e (Nota Grande)'} Nº {selectedErrorNote.number} • Série {selectedErrorNote.series || '1'}
                    </p>
                  </div>
                </div>

                <span className={`px-2.5 py-1 rounded text-xs font-bold border ${noteBadge.color}`}>
                  {noteBadge.label}
                </span>
              </div>

              {/* Mensagem Oficial SEFAZ */}
              <div className="space-y-2">
                <label className="text-xs font-bold uppercase tracking-wider text-red-700 dark:text-red-400 flex items-center gap-1.5">
                  <AlertCircle size={14} />
                  Mensagem Oficial Retornada pela SEFAZ / Focus NFe:
                </label>
                <div className="p-3.5 bg-red-50/80 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-lg text-sm font-mono text-red-900 dark:text-red-200 break-words select-all">
                  {selectedErrorNote.sefazMessage || 'A SEFAZ ou a Focus NFe não retornou uma mensagem textual detalhada para esta tentativa.'}
                </div>
              </div>

              {/* Explicação Inteligente em Português Claro */}
              {expl && (
                <div className="p-4 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 rounded-lg space-y-2">
                  <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300 font-bold text-sm">
                    <HelpCircle size={16} />
                    <span>{expl.titulo}</span>
                  </div>
                  <p className="text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
                    <strong>O que significa:</strong> {expl.explicacao}
                  </p>
                  <p className="text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
                    <strong>Como resolver:</strong> {expl.solucao}
                  </p>
                </div>
              )}

              {/* Informações Técnicas da Nota */}
              <div className="grid grid-cols-2 gap-3 p-3 bg-gray-50 dark:bg-gray-700/50 rounded-lg text-xs text-gray-600 dark:text-gray-300">
                <div>
                  <span className="font-semibold block text-gray-400">Referência do Sistema:</span>
                  <span className="font-mono">{selectedErrorNote.reference || '-'}</span>
                </div>
                <div>
                  <span className="font-semibold block text-gray-400">Data da Transmissão:</span>
                  <span>{formatDate(selectedErrorNote.createdAt)}</span>
                </div>
                <div>
                  <span className="font-semibold block text-gray-400">Destinatário:</span>
                  <span>{selectedErrorNote.recipientName || 'Consumidor Final'} {selectedErrorNote.recipientCpfCnpj ? `(${selectedErrorNote.recipientCpfCnpj})` : ''}</span>
                </div>
                <div>
                  <span className="font-semibold block text-gray-400">Valor da Operação:</span>
                  <span className="font-bold text-gray-900 dark:text-white">{money(selectedErrorNote.totalValue)}</span>
                </div>
              </div>

              {/* Botões do Rodapé */}
              <div className="flex flex-col sm:flex-row justify-between items-center gap-2 pt-3 border-t dark:border-gray-700">
                <button
                  type="button"
                  onClick={() => {
                    const fullText = `Erro SEFAZ Nota ${selectedErrorNote.number}:\n${selectedErrorNote.sefazMessage || 'Sem mensagem'}\nRef: ${selectedErrorNote.reference}`
                    navigator.clipboard.writeText(fullText)
                    alert('Detalhes do erro copiados para a área de transferência!')
                  }}
                  className="px-3 py-1.5 border dark:border-gray-600 hover:bg-gray-100 dark:hover:bg-gray-700 rounded text-xs text-gray-700 dark:text-gray-300 font-medium flex items-center gap-1.5 w-full sm:w-auto justify-center"
                >
                  <Copy size={14} />
                  Copiar Mensagem do Erro
                </button>

                <div className="flex items-center gap-2 w-full sm:w-auto">
                  <button
                    type="button"
                    disabled={checkingId === selectedErrorNote.id}
                    onClick={async () => {
                      await handleCheckStatus(selectedErrorNote)
                      setSelectedErrorNote(null)
                    }}
                    className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded text-xs font-semibold flex items-center gap-1.5 w-full sm:w-auto justify-center shadow-sm disabled:opacity-50"
                  >
                    <RefreshCw size={14} className={checkingId === selectedErrorNote.id ? 'animate-spin' : ''} />
                    Consultar SEFAZ Novamente
                  </button>

                  <button
                    type="button"
                    onClick={() => setSelectedErrorNote(null)}
                    className="px-4 py-2 bg-gray-200 hover:bg-gray-300 dark:bg-gray-700 dark:hover:bg-gray-600 text-gray-800 dark:text-white rounded text-xs font-semibold w-full sm:w-auto justify-center"
                  >
                    Fechar
                  </button>
                </div>
              </div>
            </div>
          </div>
        )
      })()}

      {/* Modal de Cancelamento de Nota */}
      {cancelModalNote && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-gray-800 rounded-lg max-w-lg w-full p-6 shadow-xl space-y-4">
            <div className="flex items-center gap-2 text-red-600">
              <XCircle size={24} />
              <h3 className="text-lg font-bold">Cancelar Nota Fiscal na SEFAZ</h3>
            </div>

            <p className="text-sm text-gray-600 dark:text-gray-300">
              Você está solicitando o cancelamento oficial da nota{' '}
              <strong>
                {cancelModalNote.type === 'nfce' ? 'NFC-e' : 'NF-e'} nº {cancelModalNote.number}
              </strong>{' '}
              no valor de <strong>{money(cancelModalNote.totalValue)}</strong>.
            </p>

            <div>
              <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
                Justificativa do Cancelamento (Mínimo de 15 caracteres exigido pela SEFAZ):
              </label>
              <textarea
                rows={3}
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Exemplo: Cancelamento de venda solicitado pelo cliente devido à desistência da compra."
                className="w-full border dark:border-gray-600 rounded p-2.5 text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
              />
              <div className="text-xs text-gray-400 mt-1 flex justify-between">
                <span>Mínimo 15 caracteres</span>
                <span className={cancelReason.trim().length >= 15 ? 'text-green-600' : 'text-red-500'}>
                  {cancelReason.trim().length}/15 caracteres
                </span>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t dark:border-gray-700">
              <button
                type="button"
                disabled={canceling}
                onClick={() => setCancelModalNote(null)}
                className="px-4 py-2 border dark:border-gray-600 rounded text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700"
              >
                Voltar
              </button>
              <button
                type="button"
                disabled={canceling || cancelReason.trim().length < 15}
                onClick={handleCancelNote}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white font-semibold rounded text-sm disabled:opacity-50 transition-colors shadow-sm"
              >
                {canceling ? 'Cancelando na SEFAZ...' : 'Confirmar Cancelamento'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}