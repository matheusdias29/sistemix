import React, { useEffect, useState } from 'react'
import { X, Store, MapPin, User, Loader2, Building2 } from 'lucide-react'

export default function CreateStoreModal({ open = true, users = [], onClose, onSave }) {
  if (open === false) return null

  const [formData, setFormData] = useState({
    name: '',
    ownerId: '',
    city: '',
    state: ''
  })
  const [loading, setLoading] = useState(false)
  const [internalUsers, setInternalUsers] = useState([])

  useEffect(() => {
    // Sem a lista de donos vinda de quem abriu o modal, busca direto:
    // antes chamava getUsers, que não existe, e o select ficava vazio.
    if (users && users.length > 0) return
    let unsub = null
    let cancelled = false
    import('../../services/users').then(({ listenUsers }) => {
      if (cancelled) return
      unsub = listenUsers((u) => setInternalUsers(u || []))
    }).catch(() => {})
    return () => {
      cancelled = true
      if (unsub) unsub()
    }
  }, [users])

  const userList = (users && users.length > 0) ? users : internalUsers

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!formData.ownerId) {
      alert('Selecione um dono para a loja')
      return
    }
    setLoading(true)
    try {
      if (onSave) {
        await onSave(formData)
      } else {
        const { addStore } = await import('../../services/stores')
        await addStore(formData)
      }
      onClose && onClose()
    } catch (err) {
      alert('Erro ao criar loja: ' + (err?.message || 'Tente novamente.'))
    } finally {
      setLoading(false)
    }
  }

  const inputClasses =
    'w-full px-3.5 py-2.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/60 text-sm text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent focus:bg-white dark:focus:bg-gray-900 transition-all'
  const labelClasses =
    'block text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-1.5'

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center z-50 p-0 sm:p-4">
      <div className="bg-white dark:bg-gray-900 rounded-t-2xl sm:rounded-2xl shadow-2xl border border-gray-200 dark:border-gray-800 w-full max-w-md max-h-[92vh] overflow-y-auto">
        {/* Header do Modal */}
        <div className="flex justify-between items-start p-5 border-b border-gray-100 dark:border-gray-800 sticky top-0 bg-white dark:bg-gray-900 rounded-t-2xl z-10">
          <div className="flex items-center gap-3">
            <div className="h-11 w-11 rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center text-white shadow-md shadow-blue-500/20">
              <Store size={20} />
            </div>
            <div>
              <h3 className="font-bold text-lg text-gray-900 dark:text-white leading-tight">Nova Loja</h3>
              <p className="text-xs text-gray-500 dark:text-gray-400">Cadastre uma loja na plataforma</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 p-1.5 -mr-1 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
          >
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-5">
          {/* Nome da Loja */}
          <div>
            <label className={labelClasses}>
              <span className="inline-flex items-center gap-1">
                <Building2 size={12} /> Nome da Loja
              </span>
            </label>
            <input
              type="text"
              required
              placeholder="Ex.: Padaria Central"
              className={inputClasses}
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
            />
          </div>

          {/* Dono */}
          <div>
            <label className={labelClasses}>
              <span className="inline-flex items-center gap-1">
                <User size={12} /> Dono (Usuário)
              </span>
            </label>
            <select
              required
              className={inputClasses}
              value={formData.ownerId}
              onChange={(e) => setFormData({ ...formData, ownerId: e.target.value })}
            >
              <option value="">Selecione um usuário...</option>
              {userList.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({u.email})
                </option>
              ))}
            </select>
            <p className="text-xs text-gray-400 dark:text-gray-500 mt-1.5">
              O usuário selecionado terá acesso total a esta loja.
            </p>
          </div>

          {/* Localização */}
          <div>
            <label className={labelClasses}>
              <span className="inline-flex items-center gap-1">
                <MapPin size={12} /> Localização
              </span>
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <input
                  type="text"
                  placeholder="Cidade"
                  className={inputClasses}
                  value={formData.city}
                  onChange={(e) => setFormData({ ...formData, city: e.target.value })}
                />
              </div>
              <input
                type="text"
                placeholder="UF"
                maxLength={2}
                className={`${inputClasses} uppercase`}
                value={formData.state}
                onChange={(e) => setFormData({ ...formData, state: e.target.value.toUpperCase() })}
              />
            </div>
          </div>

          {/* Ações */}
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-4 border-t border-gray-100 dark:border-gray-800">
            <button
              type="button"
              onClick={onClose}
              className="w-full sm:w-auto px-4 py-2.5 rounded-xl text-sm font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={loading}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold text-white bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 shadow-md shadow-blue-500/20 hover:shadow-lg transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {loading && <Loader2 size={16} className="animate-spin" />}
              {loading ? 'Criando...' : 'Criar Loja'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
