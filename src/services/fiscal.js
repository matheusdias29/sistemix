import {
  collection,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  addDoc,
  query,
  where,
  orderBy,
  onSnapshot,
  serverTimestamp
} from 'firebase/firestore'
import { db, functions } from '../lib/firebase'
import { httpsCallable } from 'firebase/functions'

const fiscalSettingsCol = collection(db, 'fiscal_settings')
const fiscalNotesCol = collection(db, 'fiscal_notes')

/**
 * Carrega as configurações fiscais de uma loja específica.
 */
export async function getFiscalSettings(storeId) {
  if (!storeId) return null
  const ref = doc(db, 'fiscal_settings', storeId)
  const snap = await getDoc(ref)
  if (!snap.exists()) {
    // Configurações padrão
    return {
      storeId,
      environment: 'homologacao', // 'homologacao' | 'producao'
      focusNfeToken: '',
      cnpj: '',
      razaoSocial: '',
      nomeFantasia: '',
      inscricaoEstadual: '',
      inscricaoMunicipal: '',
      regimeTributario: '1', // 1: Simples Nacional, 3: Regime Normal
      nfeSerie: '1',
      nfeNextNumber: 1,
      nfceSerie: '1',
      nfceNextNumber: 1,
      cscId: '',
      cscToken: '',
      defaultCfop: '5102',
      naturezaOperacao: 'Venda de mercadoria',
      certificateFileName: '',
      certificateUploadedAt: null,
      certificateBase64: '',
      certificatePassword: '',
      active: true
    }
  }
  return { id: snap.id, ...snap.data() }
}

/**
 * Escuta em tempo real as configurações fiscais da loja.
 */
export function listenFiscalSettings(storeId, callback) {
  if (!storeId) return () => {}
  const ref = doc(db, 'fiscal_settings', storeId)
  return onSnapshot(ref, (snap) => {
    if (snap.exists()) {
      callback({ id: snap.id, ...snap.data() })
    } else {
      callback({
        storeId,
        environment: 'homologacao',
        focusNfeToken: '',
        regimeTributario: '1',
        nfeSerie: '1',
        nfeNextNumber: 1,
        nfceSerie: '1',
        nfceNextNumber: 1,
        defaultCfop: '5102',
        naturezaOperacao: 'Venda de mercadoria'
      })
    }
  }, (err) => {
    console.error('listenFiscalSettings error:', err)
  })
}

/**
 * Salva ou atualiza as configurações fiscais de uma loja.
 */
export async function saveFiscalSettings(storeId, data) {
  if (!storeId) throw new Error('storeId é obrigatório')
  const ref = doc(db, 'fiscal_settings', storeId)
  const payload = {
    ...data,
    storeId,
    updatedAt: serverTimestamp()
  }
  await setDoc(ref, payload, { merge: true })
}

/**
 * Escuta as notas fiscais emitidas de uma loja em tempo real.
 * Nota: removido orderBy('createdAt', 'desc') da query Firestore para evitar
 * a necessidade de índice composto. Os itens são ordenados client-side
 * por createdAt de forma decrescente após a captura.
 */
export function listenFiscalNotes(storeId, callback) {
  if (!storeId) return () => {}
  const q = query(fiscalNotesCol, where('storeId', '==', storeId))
  return onSnapshot(q, (snap) => {
    let items = snap.docs.map(d => ({ id: d.id, ...d.data() }))
    // Ordenar client-side por createdAt decrescente (mais recentes primeiro)
    items.sort((a, b) => {
      const aTime = a.createdAt ? new Date(a.createdAt).getTime() : 0
      const bTime = b.createdAt ? new Date(b.createdAt).getTime() : 0
      return bTime - aTime
    })
    callback(items)
  }, (err) => {
    console.error('listenFiscalNotes error:', err)
  })
}

/**
 * Registra uma nova nota fiscal no Firestore.
 */
export async function addFiscalNote(data) {
  if (!data?.storeId) throw new Error('storeId é obrigatório')
  const docData = {
    ...data,
    status: data.status || 'processando', // 'autorizado', 'processando', 'rejeitado', 'cancelado'
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  }
  const res = await addDoc(fiscalNotesCol, docData)
  return res.id
}

/**
 * Atualiza o status/dados de uma nota fiscal.
 */
export async function updateFiscalNote(noteId, data) {
  if (!noteId) throw new Error('noteId é obrigatório')
  const ref = doc(db, 'fiscal_notes', noteId)
  await updateDoc(ref, {
    ...data,
    updatedAt: serverTimestamp()
  })
}

/**
 * Formata chave de acesso em blocos de 4 dígitos para leitura legível.
 */
export function formatAccessKey(key) {
  if (!key) return ''
  const clean = String(key).replace(/\D/g, '')
  return clean.replace(/(\d{4})(?=\d)/g, '$1 ')
}

/**
 * Determina o status real da nota fiscal com base no status cadastrado
 * e nas mensagens retornadas pela SEFAZ / Focus NFe.
 *
 * Regras cruciais:
 * - Se a nota tiver mensagem de rejeição ou erro da SEFAZ, NUNCA deve permanecer em "Processando".
 * - Se a nota tiver sido autorizada, mensagens de sucesso como "Autorizado o uso da NF-e" NUNCA devem ser tratadas como erro.
 */
export function resolveNoteStatus(noteOrStatus, maybeMessage) {
  let s = ''
  let msg = ''

  if (typeof noteOrStatus === 'object' && noteOrStatus !== null) {
    s = String(noteOrStatus.status || '').toLowerCase().trim()
    msg = String(noteOrStatus.sefazMessage || '').toLowerCase().trim()
  } else {
    s = String(noteOrStatus || '').toLowerCase().trim()
    msg = String(maybeMessage || '').toLowerCase().trim()
  }

  // 1. Cancelamento
  if (s === 'cancelado' || s === 'cancelada' || msg.includes('cancelamento homologado') || msg.includes('cancelamento de nf-e homologado')) {
    return 'cancelado'
  }
  if (s === 'processando_cancelamento') {
    return 'processando_cancelamento'
  }
  if (s === 'erro_cancelamento') {
    return 'erro_cancelamento'
  }

  // 2. Autorizado (apenas se for autorizado e NÃO houver rejeição explícita)
  if (s === 'autorizado' || s === 'autorizada' || s === 'pronto') {
    return 'autorizado'
  }
  if (msg.includes('autorizado o uso') && !msg.includes('não autorizado') && !msg.includes('rejeição') && !msg.includes('rejeicao') && !msg.includes('erro')) {
    return 'autorizado'
  }

  // 3. Rejeitado / Recusado pela SEFAZ
  if (
    s === 'rejeitado' || s === 'rejeitada' || s === 'recusado' || s === 'recusada' ||
    s === 'erro_autorizacao' ||
    msg.includes('rejeição') || msg.includes('rejeicao') || msg.includes('rejeitado') ||
    msg.includes('duplicidade') || msg.includes('denegada') || msg.includes('inexistente') ||
    msg.includes('sem a identificação') || msg.includes('código de hash')
  ) {
    return 'rejeitado'
  }

  // 4. Erro técnico ou de validação
  if (s === 'erro' || s === 'falha' || msg.includes('erro') || msg.includes('falha') || msg.includes('inválido') || msg.includes('invalido')) {
    return 'erro'
  }

  // 5. Se houver mensagem SEFAZ que não seja de processamento/aguardando, é rejeição
  if (msg && !msg.includes('processando') && !msg.includes('aguardando') && !msg.includes('em processamento')) {
    return 'rejeitado'
  }

  // 6. Processando real
  if (s === 'processando' || s === 'enviado' || s === 'aguardando') {
    return 'processando'
  }

  return s || 'processando'
}

/**
 * Retorna as propriedades visuais de cada status da nota fiscal.
 * Suporta objeto da nota completo ou string de status + sefazMessage opcional.
 */
export function getFiscalStatusBadge(noteOrStatus, maybeMessage) {
  const resolved = resolveNoteStatus(noteOrStatus, maybeMessage)

  switch (resolved) {
    case 'autorizado':
      return {
        label: 'Pronto / Autorizado',
        shortLabel: 'Autorizado',
        color: 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
        dotColor: 'bg-emerald-500',
        textColor: 'text-emerald-700 dark:text-emerald-400',
        type: 'success'
      }
    case 'processando':
      return {
        label: 'Processando',
        shortLabel: 'Processando',
        color: 'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
        dotColor: 'bg-amber-500 animate-pulse',
        textColor: 'text-amber-700 dark:text-amber-400',
        type: 'warning'
      }
    case 'rejeitado':
      return {
        label: 'Recusado / Rejeitado',
        shortLabel: 'Rejeitado',
        color: 'bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800',
        dotColor: 'bg-rose-500',
        textColor: 'text-rose-700 dark:text-rose-400',
        type: 'rejected'
      }
    case 'erro':
      return {
        label: 'Erro na Emissão',
        shortLabel: 'Erro',
        color: 'bg-red-100 text-red-800 border-red-300 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800',
        dotColor: 'bg-red-500',
        textColor: 'text-red-700 dark:text-red-400',
        type: 'error'
      }
    case 'cancelado':
      return {
        label: 'Cancelado',
        shortLabel: 'Cancelado',
        color: 'bg-gray-100 text-gray-700 border-gray-300 dark:bg-gray-800 dark:text-gray-300 dark:border-gray-700',
        dotColor: 'bg-gray-400',
        textColor: 'text-gray-600 dark:text-gray-400',
        type: 'neutral'
      }
    case 'processando_cancelamento':
      return {
        label: 'Cancelamento em Processamento',
        shortLabel: 'Cancelando...',
        color: 'bg-orange-100 text-orange-800 border-orange-300 dark:bg-orange-950/60 dark:text-orange-300 dark:border-orange-800',
        dotColor: 'bg-orange-500 animate-pulse',
        textColor: 'text-orange-700 dark:text-orange-400',
        type: 'warning'
      }
    case 'erro_cancelamento':
      return {
        label: 'Erro no Cancelamento',
        shortLabel: 'Erro Cancelar',
        color: 'bg-red-100 text-red-800 border-red-300 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800',
        dotColor: 'bg-red-500',
        textColor: 'text-red-700 dark:text-red-400',
        type: 'error'
      }
    default:
      return {
        label: resolved ? resolved.toUpperCase() : 'Pendente',
        shortLabel: resolved || 'Pendente',
        color: 'bg-gray-100 text-gray-700 border-gray-300 dark:bg-gray-800 dark:text-gray-300 dark:border-gray-700',
        dotColor: 'bg-gray-400',
        textColor: 'text-gray-600 dark:text-gray-400',
        type: 'neutral'
      }
  }
}

/**
 * Replica/copia o certificado digital de uma loja de origem para lojas de destino do mesmo dono.
 */
export async function replicateCertificateToStores({
  sourceStoreId,
  targetStoreIds,
  certificateBase64,
  certificatePassword,
  certificateFileName
}) {
  if (!targetStoreIds || !targetStoreIds.length) return
  if (!certificateBase64 || !certificatePassword) throw new Error('Certificado e senha são obrigatórios.')

  const promises = targetStoreIds.map(async (targetId) => {
    if (targetId === sourceStoreId) return
    const ref = doc(db, 'fiscal_settings', targetId)
    await setDoc(ref, {
      certificateBase64,
      certificatePassword,
      certificateFileName,
      certificateStatus: 'configured',
      certificateSharedFrom: sourceStoreId,
      updatedAt: serverTimestamp()
    }, { merge: true })
  })

  await Promise.all(promises)
}

/**
 * Converte string base64 para URL de Blob local (mesma origem).
 */
export function base64ToBlobUrl(base64, mimeType = 'application/pdf') {
  const byteCharacters = atob(base64)
  const byteNumbers = new Array(byteCharacters.length)
  for (let i = 0; i < byteCharacters.length; i++) {
    byteNumbers[i] = byteCharacters.charCodeAt(i)
  }
  const byteArray = new Uint8Array(byteNumbers)
  const blob = new Blob([byteArray], { type: mimeType })
  return URL.createObjectURL(blob)
}

/**
 * Baixa o arquivo DANFE para a máquina do usuário.
 * Suporta HTML (NFC-e) e PDF (NF-e). Para HTML: cria blob text/html.
 * Para PDF: cria blob application/pdf. Baixa sem abrir página em branco.
 */
export async function downloadDanfePdf({ danfeUrl, storeId, fileName = 'DANFE.pdf' }) {
  if (!danfeUrl) throw new Error('URL do DANFE não encontrada.')

  try {
    // 1. Tenta obter o conteúdo via Cloud Function
    const getPdfFn = httpsCallable(functions, 'focusGetDanfePdf')
    const res = await getPdfFn({ danfeUrl, storeId })

    if (res?.data?.isHtml || res?.data?.html) {
      // NFC-e (Modelo 65) retorna HTML - baixar como arquivo .html
      const htmlContent = res.data.html || ''
      const blob = new Blob([htmlContent], { type: 'text/html;charset=utf-8' })
      const blobUrl = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = blobUrl
      // Substituir .pdf por .html se o fileName terminar em .pdf
      const downloadName = fileName.endsWith('.pdf') ? fileName.replace(/\.pdf$/i, '.html') : `${fileName}.html`
      a.download = downloadName
      document.body.appendChild(a)
      a.click()
      // Limpeza após curto período
      setTimeout(() => {
        document.body.removeChild(a)
        URL.revokeObjectURL(blobUrl)
      }, 2000)
      return
    }

    if (res?.data?.base64) {
      // NF-e (Modelo 55) retorna PDF em Base64
      const blobUrl = base64ToBlobUrl(res.data.base64, 'application/pdf')
      const a = document.createElement('a')
      a.href = blobUrl
      const downloadName = fileName.endsWith('.pdf') ? fileName : `${fileName}.pdf`
      a.download = downloadName
      document.body.appendChild(a)
      a.click()
      setTimeout(() => {
        document.body.removeChild(a)
        URL.revokeObjectURL(blobUrl)
      }, 2000)
      return
    }
  } catch (err) {
    console.warn('Falha ao obter DANFE via Cloud Function, tentando download direto:', err)
  }

  // Fallback: abrir a URL diretamente para o navegador tentar download
  const a = document.createElement('a')
  a.href = danfeUrl
  a.target = '_blank'
  const downloadName = fileName.endsWith('.pdf') ? fileName : `${fileName}.pdf`
  a.download = downloadName
  document.body.appendChild(a)
  a.click()
  setTimeout(() => document.body.removeChild(a), 500)
}

/**
 * Imprime o DANFE diretamente com fallback seguro para visualização.
 * Para NFC-e (HTML): usa iframe com document.write() + print().
 * Para NF-e (PDF): usa blob + iframe para impressão segura.
 */
export async function printDanfePdf({ danfeUrl, storeId }) {
  if (!danfeUrl) return

  try {
    // Tenta obter o conteúdo via Cloud Function
    const getPdfFn = httpsCallable(functions, 'focusGetDanfePdf')
    const res = await getPdfFn({ danfeUrl, storeId })

    if (res?.data?.isHtml || res?.data?.html) {
      // NFC-e (Modelo 65) retorna HTML - imprimir via iframe com document.write
      const htmlContent = res.data.html || ''
      const iframe = document.createElement('iframe')
      iframe.style.position = 'fixed'
      iframe.style.right = '0'
      iframe.style.bottom = '0'
      iframe.style.width = '0'
      iframe.style.height = '0'
      iframe.style.border = '0'
      document.body.appendChild(iframe)
      const doc = iframe.contentWindow.document
      doc.open()
      doc.write(htmlContent)
      doc.close()
      setTimeout(() => {
        try {
          iframe.contentWindow.focus()
          iframe.contentWindow.print()
          setTimeout(() => {
            try { document.body.removeChild(iframe) } catch (e) {}
          }, 120000)
        } catch (e) {
          try { document.body.removeChild(iframe) } catch (e2) {}
        }
      }, 400)
      return
    }

    if (res?.data?.base64) {
      // NF-e (Modelo 55) retorna PDF em Base64 - usar blob + iframe
      const blobUrl = base64ToBlobUrl(res.data.base64, 'application/pdf')

      const iframe = document.createElement('iframe')
      iframe.style.position = 'fixed'
      iframe.style.right = '0'
      iframe.style.bottom = '0'
      iframe.style.width = '0'
      iframe.style.height = '0'
      iframe.style.border = '0'
      document.body.appendChild(iframe)
      iframe.src = blobUrl

      iframe.onload = () => {
        setTimeout(() => {
          try {
            iframe.contentWindow.focus()
            iframe.contentWindow.print()
          } catch (e) {
            window.open(blobUrl, '_blank')
          }
        }, 800)
      }

      setTimeout(() => {
        try {
          document.body.removeChild(iframe)
          URL.revokeObjectURL(blobUrl)
        } catch (err) {}
      }, 60000)
      return
    }
  } catch (e) {
    console.warn('Aviso: focusGetDanfePdf falhou, usando janela de impressão direta:', e)
  }

  // Fallback direto: abre em nova aba/janela
  const w = window.open(danfeUrl, '_blank')
  if (w) w.focus()
}

/**
 * Baixa o XML oficial da NF-e / NFC-e diretamente.
 */
export function downloadXmlFile({ xmlUrl, fileName = 'nota_fiscal.xml' }) {
  if (!xmlUrl) return
  const a = document.createElement('a')
  a.href = xmlUrl
  a.target = '_blank'
  a.download = fileName.endsWith('.xml') ? fileName : `${fileName}.xml`
  document.body.appendChild(a)
  a.click()
  setTimeout(() => document.body.removeChild(a), 500)
}

