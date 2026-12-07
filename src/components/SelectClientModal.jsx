import React, { useMemo, useState, useEffect, useRef } from 'react'
import { searchClientsQuick, normalizeNameSearchable } from '../services/clients'

export default function SelectClientModal({
  open,
  onClose,
  clients = [],
  storeId = null,
  onChoose,
  onNew,
  title = 'Selecionar cliente',
  newItemLabel = 'Novo Cliente',
  searchPlaceholder = 'Pesquisar por nome, código, CPF, telefone...',
  emptyLabel = 'Nenhum cliente encontrado',
  syncing = false,
  cacheLoadedFromDisk = null,
  cacheLastUpdate = null
}){
  const [query, setQuery] = useState('')
  const [serverClients, setServerClients] = useState([])
  const [loading, setLoading] = useState(false)
  const debounceRef = useRef(null)

  const isServerMode = Boolean(storeId)

  // Carrega clientes iniciais quando o modal abre
  useEffect(() => {
    if (open) {
      setQuery('')
      if (isServerMode) {
        setLoading(true)
        searchClientsQuick({ storeId, term: '', maxResults: 40 })
          .then(res => setServerClients(res || []))
          .catch(err => console.error('Erro ao buscar clientes iniciais:', err))
          .finally(() => setLoading(false))
      }
    }
  }, [open, storeId, isServerMode])

  // Busca debounced no servidor quando a query muda
  useEffect(() => {
    if (!open || !isServerMode) return

    if (debounceRef.current) clearTimeout(debounceRef.current)

    debounceRef.current = setTimeout(() => {
      setLoading(true)
      searchClientsQuick({ storeId, term: query, maxResults: 50 })
        .then(res => setServerClients(res || []))
        .catch(err => console.error('Erro na busca de clientes:', err))
        .finally(() => setLoading(false))
    }, 300)

    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current)
    }
  }, [query, open, storeId, isServerMode])

  // Se não estiver no modo servidor, filtra o array recebido via props
  const localFiltered = useMemo(() => {
    if (isServerMode || !open) return []
    const q = query.trim().toLowerCase()
    const qSearchable = normalizeNameSearchable(query)
    const qDigits = q.replace(/\D/g, '')

    return (clients || []).filter(c => {
      const name = String(c.name || '').toLowerCase()
      const nameSearchable = normalizeNameSearchable(c.name)
      const code = String(c.code || '').toLowerCase()
      const reference = String(c.reference || '').toLowerCase()
      const phone = String(c.phone || '').toLowerCase()
      const phoneDigits = String(c.phoneDigits || '').replace(/\D/g, '')
      const cpf = String(c.cpf || '').toLowerCase()
      const cnpj = String(c.cnpj || '').toLowerCase()
      const cpfCnpj = String(c.cpfCnpj || '').toLowerCase()
      const cpfCnpjDigits = String(c.cpfCnpj || c.cpf || c.cnpj || '').replace(/\D/g, '')
      const email = String(c.email || '').toLowerCase()

      if (name.includes(q)) return true
      if (qSearchable && nameSearchable.includes(qSearchable)) return true
      if (code.includes(q)) return true
      if (reference.includes(q)) return true
      if (email.includes(q)) return true
      if (phone.includes(q)) return true
      if (cpf.includes(q) || cnpj.includes(q) || cpfCnpj.includes(q)) return true

      if (qDigits) {
        if (phoneDigits && phoneDigits.includes(qDigits)) return true
        if (cpfCnpjDigits && cpfCnpjDigits.includes(qDigits)) return true
      }
      return false
    })
  }, [clients, query, open, isServerMode])

  const displayedList = isServerMode ? serverClients : localFiltered

  if (!open) return null

  return (
    <div className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center z-[70] p-4">
      <div className="bg-white dark:bg-gray-800 rounded-lg shadow-2xl w-full max-w-2xl flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b dark:border-gray-700 shrink-0">
          <h3 className="font-semibold text-lg text-gray-800 dark:text-white">{title}</h3>
          {onNew && (
            <button
              onClick={onNew}
              className="px-3 py-1.5 rounded text-sm font-medium bg-green-600 text-white hover:bg-green-700 transition-colors flex items-center gap-1"
            >
              <span>+</span> {newItemLabel}
            </button>
          )}
        </div>

        {/* Search */}
        <div className="p-4 border-b dark:border-gray-700 bg-gray-50 dark:bg-gray-900/50 shrink-0">
          <div className="relative">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">🔍</span>
            <input
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder={searchPlaceholder}
              className="w-full border dark:border-gray-600 rounded-lg pl-9 pr-4 py-2.5 text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent transition-all shadow-sm"
              autoFocus
            />
          </div>
          <div className="mt-2 text-xs text-gray-500 dark:text-gray-400 flex justify-between items-center gap-3 flex-wrap">
            <div className="flex items-center gap-3 flex-wrap">
              <span className="font-medium tabular-nums">{displayedList.length} encontrados</span>
              {loading && (
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-400">
                  <span className="w-2 h-2 rounded-full bg-blue-500 animate-pulse"></span>
                  Buscando no servidor…
                </span>
              )}
              {syncing && (
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-400">
                  <span className="w-2 h-2 rounded-full bg-green-500 dark:bg-green-400 animate-pulse"></span>
                  Sincronizando…
                </span>
              )}
            </div>
          </div>
        </div>

        {/* List */}
        <div className="flex-1 overflow-y-auto p-2 scrollbar-thin scrollbar-thumb-gray-300 dark:scrollbar-thumb-gray-600">
          {displayedList.length > 0 ? (
            <div className="space-y-1">
              {displayedList.map(c => {
                const metaBits = []
                if (c.code) metaBits.push(`Cód. ${c.code}`)
                if (c.reference) metaBits.push(`Ref. ${c.reference}`)
                if (c.cpfCnpj || c.cpf || c.cnpj) metaBits.push(`CPF/CNPJ: ${c.cpfCnpj || c.cpf || c.cnpj}`)
                if (c.phone) metaBits.push(`📞 ${c.phone}`)
                if (c.email) metaBits.push(`✉ ${c.email}`)
                return (
                  <div
                    key={c.id}
                    onClick={() => onChoose && onChoose(c)}
                    className="group flex items-center justify-between p-3 rounded-lg hover:bg-green-50 dark:hover:bg-green-900/20 border border-transparent hover:border-green-200 dark:hover:border-green-800 cursor-pointer transition-all"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-8 h-8 rounded-full bg-gray-100 dark:bg-gray-700 flex items-center justify-center text-gray-500 dark:text-gray-400 font-medium text-xs group-hover:bg-green-100 dark:group-hover:bg-green-800 group-hover:text-green-700 dark:group-hover:text-green-300 transition-colors shrink-0">
                        {(c.name || 'C').charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="font-medium text-gray-800 dark:text-gray-200 group-hover:text-green-700 dark:group-hover:text-green-400 transition-colors truncate">{c.name}</div>
                        {metaBits.length > 0 && (
                          <div className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5 truncate">
                            {metaBits.join(' • ')}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="text-gray-400 group-hover:text-green-600 dark:group-hover:text-green-400 transition-colors shrink-0 ml-2">
                      ›
                    </div>
                  </div>
                )
              })}
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center h-40 text-gray-500 dark:text-gray-400">
              <span className="text-4xl mb-2">{loading ? '⏳' : '👥'}</span>
              <p>{loading ? 'Consultando clientes...' : emptyLabel}</p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t dark:border-gray-700 bg-gray-50 dark:bg-gray-900/50 shrink-0 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 border dark:border-gray-600 rounded-lg text-sm font-medium text-gray-700 dark:text-gray-300 hover:bg-white dark:hover:bg-gray-700 hover:text-red-600 dark:hover:text-red-400 transition-all shadow-sm"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  )
}
