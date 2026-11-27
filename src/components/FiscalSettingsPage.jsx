import React, { useEffect, useState } from 'react'
import { getFiscalSettings, saveFiscalSettings, replicateCertificateToStores } from '../services/fiscal'
import { getStoreById, updateStore, listStoresByOwner } from '../services/stores'
import { httpsCallable } from 'firebase/functions'
import { functions } from '../lib/firebase'
import {
  ShieldCheck,
  FileText,
  Building2,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Key,
  Share2,
  Store,
  Download,
  Check
} from 'lucide-react'

export default function FiscalSettingsPage({ storeId, store, user, onBack }) {
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [testingConnection, setTestingConnection] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  // Ambiente
  const [environment, setEnvironment] = useState('producao') // 'homologacao' | 'producao'

  // Certificado
  const [certificateFile, setCertificateFile] = useState(null)
  const [certificateFileName, setCertificateFileName] = useState('')
  const [certificateBase64, setCertificateBase64] = useState('')
  const [certificatePassword, setCertificatePassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [certificateStatus, setCertificateStatus] = useState('')

  // Multi-lojas (compartilhamento de certificado)
  const [otherStores, setOtherStores] = useState([])
  const [loadingStores, setLoadingStores] = useState(false)
  const [sharingStoreId, setSharingStoreId] = useState(null)
  const [syncWithAllStores, setSyncWithAllStores] = useState(true)
  const [shareSuccess, setShareSuccess] = useState('')

  // NF-e (Mod. 55)
  const [nfeSerie, setNfeSerie] = useState('1')
  const [nfeNextNumber, setNfeNextNumber] = useState(1)
  const [naturezaOperacao, setNaturezaOperacao] = useState('Venda de mercadoria')
  const [defaultCfop, setDefaultCfop] = useState('5102')

  // NFC-e (Mod. 65)
  const [nfceSerie, setNfceSerie] = useState('1')
  const [nfceNextNumber, setNfceNextNumber] = useState(1)
  const [cscId, setCscId] = useState('')
  const [cscToken, setCscToken] = useState('')

  // Dados da Empresa (Emitente)
  const [cnpj, setCnpj] = useState('')
  const [razaoSocial, setRazaoSocial] = useState('')
  const [nomeFantasia, setNomeFantasia] = useState('')
  const [inscricaoEstadual, setInscricaoEstadual] = useState('')
  const [inscricaoMunicipal, setInscricaoMunicipal] = useState('')
  const [regimeTributario, setRegimeTributario] = useState('1') // 1: Simples Nacional
  const [cep, setCep] = useState('')
  const [endereco, setEndereco] = useState('')
  const [numero, setNumero] = useState('')
  const [bairro, setBairro] = useState('')
  const [cidade, setCidade] = useState('')
  const [estado, setEstado] = useState('')

  useEffect(() => {
    async function load() {
      if (!storeId) return
      try {
        setLoading(true)
        setError('')
        const [settings, storeData] = await Promise.all([
          getFiscalSettings(storeId),
          getStoreById(storeId)
        ])

        if (settings) {
          setEnvironment(settings.environment || 'producao')
          setCertificateFileName(settings.certificateFileName || '')
          setCertificatePassword(settings.certificatePassword || '')
          setCertificateBase64(settings.certificateBase64 || '')
          setCertificateStatus(settings.certificateStatus || '')
          setNfeSerie(settings.nfeSerie || '1')
          setNfeNextNumber(settings.nfeNextNumber || 1)
          setNaturezaOperacao(settings.naturezaOperacao || 'Venda de mercadoria')
          setDefaultCfop(settings.defaultCfop || '5102')
          setNfceSerie(settings.nfceSerie || '1')
          setNfceNextNumber(settings.nfceNextNumber || 1)
          setCscId(settings.cscId || '')
          setCscToken(settings.cscToken || '')
        }

        if (storeData) {
          const rawRegime = String(storeData.regimeTributario || settings?.regimeTributario || '1').toLowerCase()
          const initialRegime = rawRegime === '3' || rawRegime.includes('normal') ? '3' : (rawRegime === '2' ? '2' : '1')

          setCnpj(storeData.cnpj || settings?.cnpj || '')
          setRazaoSocial(storeData.razaoSocial || settings?.razaoSocial || '')
          setNomeFantasia(storeData.fantasyName || storeData.name || settings?.nomeFantasia || '')
          setInscricaoEstadual(storeData.ie || storeData.inscricaoEstadual || settings?.inscricaoEstadual || '')
          setInscricaoMunicipal(storeData.im || storeData.inscricaoMunicipal || settings?.inscricaoMunicipal || '')
          setRegimeTributario(initialRegime)
          setCep(storeData.cep || storeData.zip || '')
          setEndereco(storeData.endereco || storeData.address || '')
          setNumero(storeData.numero || storeData.addressNumber || '')
          setBairro(storeData.bairro || storeData.neighborhood || '')
          setCidade(storeData.cidade || storeData.city || '')
          setEstado(storeData.estado || storeData.state || '')
        }

        // Carrega as outras lojas do mesmo dono para permitir compartilhamento do certificado
        const ownerLookupId = user?.memberId ? (user?.ownerId || user?.id) : user?.id
        if (ownerLookupId) {
          try {
            setLoadingStores(true)
            const storesList = await listStoresByOwner(ownerLookupId)
            const others = (storesList || []).filter(s => s.id !== storeId)
            const detailed = await Promise.all(
              others.map(async (s) => {
                try {
                  const fs = await getFiscalSettings(s.id)
                  return {
                    ...s,
                    hasCertificate: !!(fs?.certificateBase64 && fs?.certificatePassword),
                    certFileName: fs?.certificateFileName || '',
                    fiscalSettings: fs
                  }
                } catch {
                  return { ...s, hasCertificate: false }
                }
              })
            )
            setOtherStores(detailed)
          } catch (errStores) {
            console.warn('Erro ao carregar outras lojas do dono:', errStores)
          } finally {
            setLoadingStores(false)
          }
        }
      } catch (e) {
        console.error('Erro ao carregar configurações fiscais:', e)
        setError('Não foi possível carregar as configurações fiscais.')
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [storeId, user?.id, user?.ownerId, user?.memberId])

  const handleFileChange = (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    const isPfx = file.name.toLowerCase().endsWith('.pfx') || file.name.toLowerCase().endsWith('.p12')
    if (!isPfx) {
      alert('Por favor, selecione um arquivo de Certificado Digital A1 no formato .pfx ou .p12.')
      return
    }
    setCertificateFile(file)
    setCertificateFileName(file.name)

    // Converte o arquivo para Base64 para envio à API da Focus NFe
    const reader = new FileReader()
    reader.onload = () => {
      const b64 = reader.result.split(',')[1] || ''
      setCertificateBase64(b64)
    }
    reader.readAsDataURL(file)
  }

  const handleCepBlur = async () => {
    const clean = cep.replace(/\D/g, '')
    if (clean.length === 8) {
      try {
        const res = await fetch(`https://viacep.com.br/ws/${clean}/json/`)
        const data = await res.json()
        if (!data.erro) {
          if (data.logradouro) setEndereco(data.logradouro)
          if (data.bairro) setBairro(data.bairro)
          if (data.localidade) setCidade(data.localidade)
          if (data.uf) setEstado(data.uf)
        }
      } catch (err) {
        console.warn('Erro ao consultar ViaCEP:', err)
      }
    }
  }

  // Compartilha o certificado da loja atual com uma loja específica do dono
  const handleShareCertificateToStore = async (targetStore) => {
    if (!certificateBase64 || !certificatePassword) {
      alert('Selecione o arquivo do certificado e preencha a senha antes de compartilhar com outra loja.')
      return
    }

    try {
      setSharingStoreId(targetStore.id)
      setError('')
      setShareSuccess('')

      await replicateCertificateToStores({
        sourceStoreId: storeId,
        targetStoreIds: [targetStore.id],
        certificateBase64,
        certificatePassword,
        certificateFileName
      })

      // Sincroniza a empresa da outra loja na Focus NFe caso ela tenha CNPJ configurado
      try {
        const syncFn = httpsCallable(functions, 'focusSyncCompany')
        await syncFn({ storeId: targetStore.id })
      } catch (eSync) {
        console.warn('Aviso ao sincronizar na Focus para a outra loja:', eSync)
      }

      setShareSuccess(`Certificado A1 compartilhado e vinculado com sucesso na loja "${targetStore.name}"!`)

      // Atualiza o estado local das lojas
      setOtherStores(prev => prev.map(s => s.id === targetStore.id ? { ...s, hasCertificate: true, certFileName: certificateFileName } : s))
    } catch (err) {
      console.error('Erro ao compartilhar certificado:', err)
      setError(`Falha ao compartilhar certificado com a loja ${targetStore.name}: ${err.message}`)
    } finally {
      setSharingStoreId(null)
    }
  }

  // Puxa o certificado já configurado em outra loja para a loja atual
  const handleImportCertificateFromStore = async (sourceStore) => {
    try {
      setError('')
      setShareSuccess('')
      const fs = sourceStore.fiscalSettings || await getFiscalSettings(sourceStore.id)
      if (!fs?.certificateBase64 || !fs?.certificatePassword) {
        alert(`A loja "${sourceStore.name}" não possui certificado digital configurado para importação.`)
        return
      }

      setCertificateBase64(fs.certificateBase64)
      setCertificatePassword(fs.certificatePassword)
      setCertificateFileName(fs.certificateFileName || 'Certificado_Importado.pfx')
      setCertificateStatus('configured')
      setShareSuccess(`Certificado A1 importado com sucesso da loja "${sourceStore.name}"! Clique em "Salvar Configurações" para confirmar.`)
    } catch (err) {
      console.error('Erro ao importar certificado:', err)
      setError(`Falha ao importar certificado da loja ${sourceStore.name}: ${err.message}`)
    }
  }

  const handleSave = async (e) => {
    e?.preventDefault?.()
    try {
      setSaving(true)
      setError('')
      setSuccess('')
      setShareSuccess('')

      const cleanCnpj = cnpj.replace(/\D/g, '')
      if (cleanCnpj && cleanCnpj.length !== 14) {
        setError('O CNPJ da empresa deve conter 14 dígitos.')
        setSaving(false)
        return
      }

      const fiscalPayload = {
        environment,
        certificateFileName: certificateFileName || '',
        certificatePassword: certificatePassword || '',
        certificateBase64: certificateBase64 || '',
        certificateStatus: certificateBase64 ? 'configured' : (certificateFileName ? 'configured' : 'none'),
        nfeSerie: String(nfeSerie || '1'),
        nfeNextNumber: Number(nfeNextNumber || 1),
        naturezaOperacao: naturezaOperacao || 'Venda de mercadoria',
        defaultCfop: String(defaultCfop || '5102'),
        nfceSerie: String(nfceSerie || '1'),
        nfceNextNumber: Number(nfceNextNumber || 1),
        cscId: String(cscId || ''),
        cscToken: String(cscToken || ''),
        cnpj: cleanCnpj,
        razaoSocial,
        nomeFantasia,
        inscricaoEstadual,
        inscricaoMunicipal,
        regimeTributario,
        cep,
        endereco,
        numero,
        bairro,
        cidade,
        estado
      }

      await saveFiscalSettings(storeId, fiscalPayload)

      // Atualiza também os dados cadastrais da loja
      await updateStore(storeId, {
        cnpj: cleanCnpj,
        razaoSocial,
        ie: inscricaoEstadual,
        im: inscricaoMunicipal,
        regimeTributario,
        fantasyName: nomeFantasia,
        cep,
        address: endereco,
        addressNumber: numero,
        neighborhood: bairro,
        city: cidade,
        state: estado
      })

      // Sincroniza a empresa e o certificado diretamente na Focus NFe se CNPJ preenchido
      let syncMessage = ''
      if (cleanCnpj && cleanCnpj.length === 14) {
        try {
          const syncFn = httpsCallable(functions, 'focusSyncCompany')
          const syncRes = await syncFn({ storeId })
          if (syncRes?.data?.ok) {
            syncMessage = ' Empresa e Certificado sincronizados com a Focus NFe!'
          }
        } catch (syncErr) {
          console.warn('Aviso na sincronização da Focus NFe:', syncErr)
          syncMessage = ` (Aviso Focus NFe: ${syncErr.message || 'Verifique se o token corresponde ao ambiente selecionado'})`
        }
      }

      // Se a opção de manter sincronizado com todas as lojas estiver ativa, replica o certificado
      if (syncWithAllStores && otherStores.length > 0 && certificateBase64 && certificatePassword) {
        try {
          await replicateCertificateToStores({
            sourceStoreId: storeId,
            targetStoreIds: otherStores.map(s => s.id),
            certificateBase64,
            certificatePassword,
            certificateFileName
          })
          syncMessage += ` Certificado também compartilhado com as outras ${otherStores.length} loja(s) do dono!`
        } catch (repErr) {
          console.warn('Aviso ao sincronizar certificado com as outras lojas:', repErr)
        }
      }

      setSuccess(`Configurações fiscais salvas com sucesso!${syncMessage}`)
    } catch (err) {
      console.error('Erro ao salvar configurações fiscais:', err)
      setError('Erro ao salvar configurações fiscais. Verifique os dados e tente novamente.')
    } finally {
      setSaving(false)
    }
  }

  const handleTestConnection = async () => {
    try {
      setTestingConnection(true)
      setError('')
      setSuccess('')
      const testFn = httpsCallable(functions, 'focusTestConnection')
      const res = await testFn({
        environment
      })
      if (res.data?.ok) {
        setSuccess(`Conexão com a Focus NFe (${environment === 'homologacao' ? 'Homologação' : 'Produção'}) realizada com sucesso!`)
      } else {
        setError(`Falha ao conectar: ${res.data?.message || 'Token inválido ou erro na API Focus NFe.'}`)
      }
    } catch (e) {
      console.error('Erro ao testar conexão:', e)
      setError(`Erro ao conectar com a Focus NFe: ${e.message || 'Verifique sua conexão.'}`)
    } finally {
      setTestingConnection(false)
    }
  }

  return (
    <div className="rounded-lg bg-white dark:bg-gray-800 p-6 shadow space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b dark:border-gray-700 gap-3">
        <div>
          <h2 className="text-xl font-bold text-gray-800 dark:text-white flex items-center gap-2">
            <FileText className="text-green-600 dark:text-green-400" size={24} />
            Configurações Fiscais (NF-e / NFC-e)
          </h2>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            Configure o certificado digital e a integração da Focus NFe para emissão de notas fiscais da sua loja.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="px-4 py-2 border dark:border-gray-600 rounded text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700 font-medium"
            >
              ← Voltar
            </button>
          )}
          <button
            disabled={saving}
            onClick={handleSave}
            className="px-5 py-2 rounded text-sm bg-green-600 hover:bg-green-700 text-white font-semibold disabled:opacity-50 transition-colors shadow-sm"
          >
            {saving ? 'Salvando...' : 'Salvar Configurações'}
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 rounded-lg text-sm flex items-center gap-2">
          <AlertTriangle size={18} className="flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {success && (
        <div className="p-4 bg-green-50 dark:bg-green-900/30 border border-green-200 dark:border-green-800 text-green-700 dark:text-green-300 rounded-lg text-sm flex items-center gap-2">
          <CheckCircle2 size={18} className="flex-shrink-0" />
          <span>{success}</span>
        </div>
      )}

      {loading ? (
        <div className="py-12 text-center text-gray-500">Carregando configurações fiscais...</div>
      ) : (
        <form onSubmit={handleSave} className="space-y-8">
          {/* 1. AMBIENTE E API FOCUS NFE */}
          <div className="bg-gray-50 dark:bg-gray-700/50 p-5 rounded-lg border dark:border-gray-700 space-y-4">
            <div className="flex items-center gap-2">
              <Key className="text-green-600 dark:text-green-400" size={20} />
              <h3 className="font-semibold text-base text-gray-800 dark:text-white">1. Provedor de Emissão (Focus NFe)</h3>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-gray-600 dark:text-gray-300 mb-1">
                  Ambiente de Emissão
                </label>
                <select
                  value={environment}
                  onChange={(e) => setEnvironment(e.target.value)}
                  className="w-full border dark:border-gray-600 rounded px-3 py-2 text-sm bg-white dark:bg-gray-800 dark:text-white font-medium"
                >
                  <option value="homologacao">Homologação (Ambiente de Testes - Sem valor fiscal)</option>
                  <option value="producao">Produção (SEFAZ Oficial - Notas válidas)</option>
                </select>
                <p className="text-xs text-gray-500 mt-1">
                  {environment === 'homologacao' ? (
                    <span className="text-amber-600 dark:text-amber-400 font-medium">
                      ⚠️ Se o token configurado no backend for de <strong>Produção</strong>, a Focus NFe em homologação rejeitará o acesso. Para emitir com token de produção, selecione <strong>Produção</strong>.
                    </span>
                  ) : (
                    <span className="text-green-600 dark:text-green-400 font-medium">
                      ✓ Modo Produção ativo: as notas emitidas serão transmitidas oficialmente para a SEFAZ.
                    </span>
                  )}
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-gray-600 dark:text-gray-300 mb-1">
                  Status do Servidor Fiscal
                </label>
                <div className="flex gap-2">
                  <span
                    className={`px-2 py-1 rounded text-xs font-medium ${
                      testingConnection ? 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-300' :
                      'bg-gray-200 dark:bg-gray-600 text-gray-800 dark:text-gray-100'
                    }`}
                  >
                    {testingConnection ? 'Testando...' : 'Servidor conectado via backend'}
                  </span>
                </div>
                <div className="mt-1 flex items-center justify-between text-xs text-gray-500">
                  <span>Token protegido e gerenciado exclusivamente pelo backend (`.env`)</span>
                </div>
              </div>
            </div>
          </div>

          {/* 2. CERTIFICADO DIGITAL A1 */}
          <div className="bg-gray-50 dark:bg-gray-700/50 p-5 rounded-lg border dark:border-gray-700 space-y-4">
            <div className="flex items-center gap-2">
              <ShieldCheck className="text-green-600 dark:text-green-400" size={20} />
              <h3 className="font-semibold text-base text-gray-800 dark:text-white">2. Certificado Digital A1 (.pfx ou .p12)</h3>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-gray-600 dark:text-gray-300 mb-1">
                  Arquivo do Certificado (.pfx / .p12)
                </label>
                <input
                  type="file"
                  accept=".pfx,.p12"
                  onChange={handleFileChange}
                  className="w-full text-sm text-gray-600 dark:text-gray-300 file:mr-4 file:py-2 file:px-4 file:rounded file:border-0 file:text-sm file:font-semibold file:bg-green-50 file:text-green-700 hover:file:bg-green-100 dark:file:bg-green-900/30 dark:file:text-green-300 border dark:border-gray-600 rounded p-1 bg-white dark:bg-gray-800"
                />
                {certificateFileName && (
                  <p className="text-xs text-green-600 dark:text-green-400 font-medium mt-1 flex items-center gap-1">
                    ✓ Certificado selecionado: {certificateFileName}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-gray-600 dark:text-gray-300 mb-1">
                  Senha do Certificado
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    placeholder="Digite a senha do certificado A1"
                    value={certificatePassword}
                    onChange={(e) => setCertificatePassword(e.target.value)}
                    className="w-full border dark:border-gray-600 rounded px-3 py-2 text-sm bg-white dark:bg-gray-800 dark:text-white pr-20"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-gray-500 hover:text-gray-700 dark:text-gray-400 px-2 py-1"
                  >
                    {showPassword ? 'Ocultar' : 'Exibir'}
                  </button>
                </div>
                <p className="text-xs text-gray-500 mt-1">
                  A senha é necessária para assinar as notas junto à SEFAZ.
                </p>
              </div>
            </div>

            {/* SEÇÃO MULTI-LOJAS: COMPARTILHAMENTO DE CERTIFICADO */}
            {otherStores.length > 0 && (
              <div className="mt-4 pt-4 border-t dark:border-gray-600/80 bg-emerald-50/70 dark:bg-emerald-950/20 p-4 rounded-lg border border-emerald-200 dark:border-emerald-800 space-y-3">
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-2">
                    <Share2 className="text-emerald-600 dark:text-emerald-400" size={18} />
                    <h4 className="font-bold text-sm text-emerald-900 dark:text-emerald-200">
                      Uso Compartilhado do Certificado A1 nas Lojas do Proprietário
                    </h4>
                  </div>
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300">
                    {otherStores.length} outra(s) loja(s) encontrada(s)
                  </span>
                </div>

                <p className="text-xs text-emerald-800 dark:text-emerald-300/90 leading-relaxed">
                  Você possui mais de uma loja vinculada ao mesmo proprietário. Você pode vincular e utilizar este mesmo Certificado Digital A1 (.pfx e senha) em ambas as lojas para emissão fiscal simplificada.
                </p>

                {shareSuccess && (
                  <div className="p-2.5 bg-emerald-100 dark:bg-emerald-900/50 border border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200 rounded text-xs font-semibold flex items-center gap-2">
                    <CheckCircle2 size={15} className="flex-shrink-0" />
                    <span>{shareSuccess}</span>
                  </div>
                )}

                <div className="flex items-center gap-2 bg-white dark:bg-gray-800 p-2.5 rounded border border-emerald-200 dark:border-emerald-800/60">
                  <input
                    type="checkbox"
                    id="syncWithAllStores"
                    checked={syncWithAllStores}
                    onChange={(e) => setSyncWithAllStores(e.target.checked)}
                    className="w-4 h-4 text-emerald-600 rounded border-gray-300 focus:ring-emerald-500 cursor-pointer"
                  />
                  <label htmlFor="syncWithAllStores" className="text-xs font-medium text-gray-800 dark:text-gray-200 cursor-pointer">
                    Sincronizar automaticamente este certificado com todas as minhas outras lojas ao salvar
                  </label>
                </div>

                {/* Lista das outras lojas para replicação rápida */}
                <div className="space-y-2 pt-1">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-900 dark:text-emerald-300 block">
                    Ações por Loja:
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {otherStores.map((s) => (
                      <div
                        key={s.id}
                        className="bg-white dark:bg-gray-800 p-3 rounded border border-emerald-200 dark:border-gray-700 flex flex-col justify-between gap-2 shadow-xs"
                      >
                        <div className="flex items-center gap-2">
                          <Store size={16} className="text-emerald-600 dark:text-emerald-400 flex-shrink-0" />
                          <div className="min-w-0 flex-1">
                            <span className="font-bold text-xs text-gray-900 dark:text-white truncate block">
                              {s.name}
                            </span>
                            <span className="text-[10px] text-gray-500 dark:text-gray-400 block truncate">
                              {s.hasCertificate
                                ? `✓ Certificado A1 ativo (${s.certFileName || 'Configurado'})`
                                : 'Sem certificado cadastrado'}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 pt-1.5 border-t dark:border-gray-700">
                          <button
                            type="button"
                            disabled={sharingStoreId === s.id || (!certificateBase64 && !certificateFileName)}
                            onClick={() => handleShareCertificateToStore(s)}
                            className="flex-1 px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors disabled:opacity-50"
                            title="Replicar o certificado e a senha desta loja para a outra loja"
                          >
                            {sharingStoreId === s.id ? (
                              <>
                                <RefreshCw size={11} className="animate-spin" />
                                Replicando...
                              </>
                            ) : (
                              <>
                                <Share2 size={11} />
                                Usar Certificado Nela
                              </>
                            )}
                          </button>

                          {s.hasCertificate && (
                            <button
                              type="button"
                              onClick={() => handleImportCertificateFromStore(s)}
                              className="px-2 py-1 bg-gray-100 hover:bg-gray-200 dark:bg-gray-700 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200 rounded text-[11px] font-semibold flex items-center gap-1"
                              title="Puxar o certificado já cadastrado nessa loja para esta"
                            >
                              <Download size={11} />
                              Importar
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 3. DADOS FISCAIS DA EMPRESA (EMITENTE) */}
          <div className="bg-gray-50 dark:bg-gray-700/50 p-5 rounded-lg border dark:border-gray-700 space-y-4">
            <div className="flex items-center gap-2">
              <Building2 className="text-green-600 dark:text-green-400" size={20} />
              <h3 className="font-semibold text-base text-gray-800 dark:text-white">3. Dados do Emitente (Lokatell Manutenções)</h3>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-gray-600 dark:text-gray-300 mb-1">
                  CNPJ
                </label>
                <input
                  type="text"
                  placeholder="00.000.000/0000-00"
                  value={cnpj}
                  onChange={(e) => setCnpj(e.target.value)}
                  className="w-full border dark:border-gray-600 rounded px-3 py-2 text-sm bg-white dark:bg-gray-800 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-gray-600 dark:text-gray-300 mb-1">
                  Inscrição Estadual (IE)
                </label>
                <input
                  type="text"
                  placeholder="Somente números ou ISENTO"
                  value={inscricaoEstadual}
                  onChange={(e) => setInscricaoEstadual(e.target.value)}
                  className="w-full border dark:border-gray-600 rounded px-3 py-2 text-sm bg-white dark:bg-gray-800 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-gray-600 dark:text-gray-300 mb-1">
                  Regime Tributário
                </label>
                <select
                  value={regimeTributario}
                  onChange={(e) => setRegimeTributario(e.target.value)}
                  className="w-full border dark:border-gray-600 rounded px-3 py-2 text-sm bg-white dark:bg-gray-800 dark:text-white"
                >
                  <option value="1">1 - Simples Nacional (Mais comum)</option>
                  <option value="2">2 - Simples Nacional (Excesso sublimite)</option>
                  <option value="3">3 - Regime Normal (Lucro Presumido / Real)</option>
                </select>
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs font-semibold uppercase tracking-wider text-gray-600 dark:text-gray-300 mb-1">
                  Razão Social (Nome Oficial na Receita Federal)
                </label>
                <input
                  type="text"
                  placeholder="Ex: LOKATELL MANUTENCOES E SERVICOS LTDA"
                  value={razaoSocial}
                  onChange={(e) => setRazaoSocial(e.target.value)}
                  className="w-full border dark:border-gray-600 rounded px-3 py-2 text-sm bg-white dark:bg-gray-800 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-gray-600 dark:text-gray-300 mb-1">
                  Nome Fantasia
                </label>
                <input
                  type="text"
                  placeholder="Ex: Lokatell Manutenções"
                  value={nomeFantasia}
                  onChange={(e) => setNomeFantasia(e.target.value)}
                  className="w-full border dark:border-gray-600 rounded px-3 py-2 text-sm bg-white dark:bg-gray-800 dark:text-white"
                />
              </div>

              {/* Endereço Fiscal (Exigido pela SEFAZ / Focus NFe) */}
              <div className="md:col-span-3 pt-3 border-t dark:border-gray-600">
                <span className="text-xs font-bold uppercase tracking-wider text-gray-700 dark:text-gray-200 block mb-2">
                  Endereço Fiscal do Emitente (Exigido pela SEFAZ)
                </span>
                <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs text-gray-600 dark:text-gray-300 mb-1">CEP</label>
                    <input
                      type="text"
                      placeholder="00000-000"
                      value={cep}
                      onChange={(e) => setCep(e.target.value)}
                      onBlur={handleCepBlur}
                      className="w-full border dark:border-gray-600 rounded px-3 py-2 text-sm bg-white dark:bg-gray-800 dark:text-white"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-xs text-gray-600 dark:text-gray-300 mb-1">Rua / Logradouro</label>
                    <input
                      type="text"
                      placeholder="Ex: Rua das Flores"
                      value={endereco}
                      onChange={(e) => setEndereco(e.target.value)}
                      className="w-full border dark:border-gray-600 rounded px-3 py-2 text-sm bg-white dark:bg-gray-800 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-gray-600 dark:text-gray-300 mb-1">Número</label>
                    <input
                      type="text"
                      placeholder="Ex: 123 ou S/N"
                      value={numero}
                      onChange={(e) => setNumero(e.target.value)}
                      className="w-full border dark:border-gray-600 rounded px-3 py-2 text-sm bg-white dark:bg-gray-800 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-gray-600 dark:text-gray-300 mb-1">Bairro</label>
                    <input
                      type="text"
                      placeholder="Ex: Centro"
                      value={bairro}
                      onChange={(e) => setBairro(e.target.value)}
                      className="w-full border dark:border-gray-600 rounded px-3 py-2 text-sm bg-white dark:bg-gray-800 dark:text-white"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-xs text-gray-600 dark:text-gray-300 mb-1">Cidade / Município</label>
                    <input
                      type="text"
                      placeholder="Ex: São Paulo"
                      value={cidade}
                      onChange={(e) => setCidade(e.target.value)}
                      className="w-full border dark:border-gray-600 rounded px-3 py-2 text-sm bg-white dark:bg-gray-800 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-gray-600 dark:text-gray-300 mb-1">Estado (UF)</label>
                    <input
                      type="text"
                      placeholder="Ex: SP"
                      maxLength={2}
                      value={estado}
                      onChange={(e) => setEstado(e.target.value.toUpperCase())}
                      className="w-full border dark:border-gray-600 rounded px-3 py-2 text-sm bg-white dark:bg-gray-800 dark:text-white uppercase"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* 4. CONFIGURAÇÕES NF-E E NFC-E */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Bloco NF-e (Modelo 55) */}
            <div className="bg-gray-50 dark:bg-gray-700/50 p-5 rounded-lg border dark:border-gray-700 space-y-4">
              <h3 className="font-semibold text-base text-gray-800 dark:text-white">4. NF-e (Modelo 55 - Nota Grande)</h3>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1">Série NF-e</label>
                  <input
                    type="text"
                    value={nfeSerie}
                    onChange={(e) => setNfeSerie(e.target.value)}
                    className="w-full border dark:border-gray-600 rounded px-3 py-2 text-sm bg-white dark:bg-gray-800 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1">Próximo Número</label>
                  <input
                    type="number"
                    min="1"
                    value={nfeNextNumber}
                    onChange={(e) => setNfeNextNumber(e.target.value)}
                    className="w-full border dark:border-gray-600 rounded px-3 py-2 text-sm bg-white dark:bg-gray-800 dark:text-white"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1">Natureza de Operação</label>
                  <input
                    type="text"
                    value={naturezaOperacao}
                    onChange={(e) => setNaturezaOperacao(e.target.value)}
                    className="w-full border dark:border-gray-600 rounded px-3 py-2 text-sm bg-white dark:bg-gray-800 dark:text-white"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1">CFOP Padrão de Venda Interna</label>
                  <input
                    type="text"
                    value={defaultCfop}
                    onChange={(e) => setDefaultCfop(e.target.value)}
                    placeholder="Ex: 5102 (Mercadoria) ou 5405 (Substituição Tributária)"
                    className="w-full border dark:border-gray-600 rounded px-3 py-2 text-sm bg-white dark:bg-gray-800 dark:text-white"
                  />
                </div>
              </div>
            </div>

            {/* Bloco NFC-e (Modelo 65 - Cupom de Balcão) */}
            <div className="bg-gray-50 dark:bg-gray-700/50 p-5 rounded-lg border dark:border-gray-700 space-y-4">
              <h3 className="font-semibold text-base text-gray-800 dark:text-white">5. NFC-e (Modelo 65 - Cupom Balcão)</h3>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1">Série NFC-e</label>
                  <input
                    type="text"
                    value={nfceSerie}
                    onChange={(e) => setNfceSerie(e.target.value)}
                    className="w-full border dark:border-gray-600 rounded px-3 py-2 text-sm bg-white dark:bg-gray-800 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1">Próximo Número</label>
                  <input
                    type="number"
                    min="1"
                    value={nfceNextNumber}
                    onChange={(e) => setNfceNextNumber(e.target.value)}
                    className="w-full border dark:border-gray-600 rounded px-3 py-2 text-sm bg-white dark:bg-gray-800 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1">ID do Token CSC</label>
                  <input
                    type="text"
                    placeholder="Ex: 1 ou 000001"
                    value={cscId}
                    onChange={(e) => setCscId(e.target.value)}
                    className="w-full border dark:border-gray-600 rounded px-3 py-2 text-sm bg-white dark:bg-gray-800 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1">Código CSC (SEFAZ)</label>
                  <input
                    type="password"
                    placeholder="Código alfanumérico do CSC"
                    value={cscToken}
                    onChange={(e) => setCscToken(e.target.value)}
                    className="w-full border dark:border-gray-600 rounded px-3 py-2 text-sm bg-white dark:bg-gray-800 dark:text-white"
                  />
                </div>
                <div className="col-span-2">
                  <p className="text-xs text-gray-500">
                    O CSC é necessário para gerar o QR Code no rodapé do cupom NFC-e exigido pelos órgãos fiscais.
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="flex justify-end pt-4 border-t dark:border-gray-700">
            <button
              type="submit"
              disabled={saving}
              className="px-6 py-2.5 bg-green-600 hover:bg-green-700 text-white font-semibold rounded shadow-md transition-colors disabled:opacity-50"
            >
              {saving ? 'Salvando...' : 'Salvar Todas as Configurações'}
            </button>
          </div>
        </form>
      )}
    </div>
  )
}