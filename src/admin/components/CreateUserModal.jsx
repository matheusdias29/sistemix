import React, { useEffect, useState } from 'react'
import { X, User, Mail, Lock, Phone, ShieldCheck, Loader2, Check } from 'lucide-react'

export default function CreateUserModal({ open = true, onClose, onSave, initialData = null, mode = 'create' }) {
  if (open === false) return null
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    password: '',
    whatsapp: '',
    active: true,
    isentoMensalidade: false,
  })
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (initialData) {
      setFormData({
        name: initialData.name || '',
        email: initialData.email || '',
        password: '',
        whatsapp: initialData.whatsapp || '',
        active: initialData.active !== false,
        isentoMensalidade: !!(initialData.isentoMensalidade || initialData.isento),
      })
    }
  }, [initialData])

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true)
    try {
      const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 20000))
      await Promise.race([onSave(formData), timeout])
    } catch (err) {
      alert(mode === 'edit' ? 'Erro ao salvar alterações' : 'Erro ao criar usuário')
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
              <User size={20} />
            </div>
            <div>
              <h3 className="font-bold text-lg text-gray-900 dark:text-white leading-tight">
                {mode === 'edit' ? 'Editar Usuário' : 'Novo Usuário'}
              </h3>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                {mode === 'edit' ? 'Atualize as credenciais e status' : 'Cadastre uma nova conta na plataforma'}
              </p>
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

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {/* Nome Completo */}
          <div>
            <label className={labelClasses}>
              <span className="inline-flex items-center gap-1">
                <User size={12} /> Nome Completo
              </span>
            </label>
            <input
              type="text"
              required
              placeholder="Ex.: João da Silva"
              className={inputClasses}
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
            />
          </div>

          {/* Email */}
          <div>
            <label className={labelClasses}>
              <span className="inline-flex items-center gap-1">
                <Mail size={12} /> E-mail
              </span>
            </label>
            <input
              type="email"
              required
              placeholder="Ex.: joao@empresa.com"
              className={inputClasses}
              value={formData.email}
              onChange={(e) => setFormData({ ...formData, email: e.target.value })}
            />
          </div>

          {/* Senha */}
          <div>
            <label className={labelClasses}>
              <span className="inline-flex items-center gap-1">
                <Lock size={12} /> {mode === 'edit' ? 'Nova Senha (Opcional)' : 'Senha Inicial'}
              </span>
            </label>
            <input
              type="password"
              placeholder={mode === 'edit' ? 'Deixe em branco para manter a atual' : '••••••••'}
              required={mode !== 'edit'}
              autoComplete="new-password"
              className={inputClasses}
              value={formData.password}
              onChange={(e) => setFormData({ ...formData, password: e.target.value })}
            />
            <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">
              {mode === 'edit' ? 'Preencha apenas se desejar redefinir a senha.' : 'O usuário poderá alterar após o primeiro login.'}
            </p>
          </div>

          {/* WhatsApp */}
          <div>
            <label className={labelClasses}>
              <span className="inline-flex items-center gap-1">
                <Phone size={12} /> WhatsApp (com DDD)
              </span>
            </label>
            <input
              type="text"
              placeholder="(11) 99999-9999"
              className={inputClasses}
              value={formData.whatsapp}
              onChange={(e) => setFormData({ ...formData, whatsapp: e.target.value })}
            />
          </div>

          {/* Status Ativo / Inativo */}
          <div className="pt-2">
            <label className="flex items-center gap-3 p-3 rounded-xl border border-gray-200 dark:border-gray-800 bg-gray-50/60 dark:bg-gray-800/40 cursor-pointer hover:bg-gray-100/60 dark:hover:bg-gray-800/60 transition-colors">
              <input
                type="checkbox"
                checked={formData.active}
                onChange={(e) => setFormData({ ...formData, active: e.target.checked })}
                className="h-4 w-4 rounded text-blue-600 focus:ring-blue-500 border-gray-300 dark:border-gray-700"
              />
              <div className="text-xs">
                <span className="font-semibold text-gray-900 dark:text-white block">Conta Ativa</span>
                <span className="text-gray-500 dark:text-gray-400">
                  {formData.active ? 'O usuário pode efetuar login e acessar suas lojas.' : 'Acesso bloqueado temporariamente.'}
                </span>
              </div>
            </label>
          </div>

          {/* Isenção de Mensalidade por Usuário */}
          <div className="pt-1">
            <label className="flex items-start gap-3 p-3 rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/50 dark:bg-emerald-950/20 cursor-pointer hover:bg-emerald-100/50 dark:hover:bg-emerald-900/30 transition-colors">
              <input
                type="checkbox"
                checked={formData.isentoMensalidade}
                onChange={(e) => setFormData({ ...formData, isentoMensalidade: e.target.checked })}
                className="mt-0.5 h-4 w-4 rounded text-emerald-600 focus:ring-emerald-500 border-emerald-300 dark:border-emerald-700"
              />
              <div className="text-xs">
                <span className="font-semibold text-emerald-900 dark:text-emerald-300 flex items-center gap-1.5">
                  <ShieldCheck size={14} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                  Isenção de Mensalidade
                </span>
                <span className="text-emerald-700/80 dark:text-emerald-400/80 block mt-0.5">
                  {formData.isentoMensalidade
                    ? 'Usuário isento: este usuário e todas as suas lojas têm acesso livre ao sistema sem cobranças ou bloqueios de mensalidade.'
                    : 'Cobrança padrão: o usuário e suas lojas seguem o fluxo normal de faturamento do plano contratado.'}
                </span>
              </div>
            </label>
          </div>

          {/* Botões de Ação */}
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
              <span>
                {loading
                  ? mode === 'edit'
                    ? 'Salvando...'
                    : 'Criando...'
                  : mode === 'edit'
                  ? 'Salvar Alterações'
                  : 'Criar Usuário'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
