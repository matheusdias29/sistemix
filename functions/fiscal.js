const admin = require('firebase-admin')
const { onCall, HttpsError } = require('firebase-functions/v2/https')
const { getFirestore } = require('firebase-admin/firestore')
const crypto = require('crypto')

function getFocusBaseUrl(environment) {
  return String(environment || '').toLowerCase() === 'producao'
    ? 'https://api.focusnfe.com.br/v2'
    : 'https://homologacao.focusnfe.com.br/v2'
}

function getBasicAuthHeader(token) {
  const clean = String(token || '').trim()
  const b64 = Buffer.from(`${clean}:`).toString('base64')
  return `Basic ${b64}`
}

function normalizeRegime(regime) {
  const r = String(regime || '').toLowerCase().trim()
  if (r === '3' || r.includes('normal') || r.includes('presumido') || r.includes('real')) return '3'
  if (r === '2' || r.includes('excesso') || r.includes('sublimite')) return '2'
  return '1' // Padrão absoluto: Simples Nacional (CRT 1)
}

/**
 * 1. Testa a conexão com a API da Focus NFe usando o Token informado.
 */
exports.focusTestConnection = onCall(async (req) => {
  const token = String(req?.data?.token || process.env.FOCUS_NFE_TOKEN || '').trim()
  const environment = String(req?.data?.environment || process.env.FOCUS_NFE_ENVIRONMENT || 'producao').toLowerCase()

  if (!token) {
    throw new HttpsError('invalid-argument', 'O Token da Focus NFe é obrigatório.')
  }

  const baseUrl = getFocusBaseUrl(environment)
  try {
    const res = await fetch(`${baseUrl}/empresas`, {
      method: 'GET',
      headers: {
        Authorization: getBasicAuthHeader(token),
        'Content-Type': 'application/json'
      }
    })

    if (res.status === 401 || res.status === 403) {
      return { ok: false, message: 'Token de autenticação inválido ou não autorizado na Focus NFe.' }
    }

    if (res.ok || res.status === 404) {
      return { ok: true, environment, message: 'Conexão estabelecida com sucesso.' }
    }

    const errorData = await res.json().catch(() => ({}))
    return { ok: false, message: errorData?.mensagem || `Erro ${res.status} ao conectar com Focus NFe.` }
  } catch (err) {
    console.error('Erro em focusTestConnection:', err)
    return { ok: false, message: err.message || 'Erro de rede ao conectar com a Focus NFe.' }
  }
})

/**
 * 2. Cadastra ou atualiza os dados da Empresa (e certificado A1) na Focus NFe.
 */
exports.focusSyncCompany = onCall(async (req) => {
  if (!storeId) throw new HttpsError('invalid-argument', 'storeId é obrigatório.')

  const db = getFirestore('sistemix')
  const settingsSnap = await db.collection('fiscal_settings').doc(storeId).get()
  if (!settingsSnap.exists) {
    throw new HttpsError('not-found', 'Configurações fiscais não encontradas.')
  }

  const settings = settingsSnap.data() || {}
  const token = String(settings.focusNfeToken || process.env.FOCUS_NFE_TOKEN || '').trim()
  if (!token) throw new HttpsError('failed-precondition', 'Token da Focus NFe não configurado.')

  const baseUrl = getFocusBaseUrl(settings.environment || process.env.FOCUS_NFE_ENVIRONMENT || 'producao')
  const cleanCnpj = String(settings.cnpj || '').replace(/\D/g, '')
  if (!cleanCnpj || cleanCnpj.length !== 14) {
    throw new HttpsError('failed-precondition', 'CNPJ da empresa deve conter 14 dígitos.')
  }

  // Prepara o payload para Focus NFe
  const companyPayload = {
    nome: settings.razaoSocial || settings.nomeFantasia || 'Empresa',
    nome_fantasia: settings.nomeFantasia || settings.razaoSocial || 'Empresa',
    cnpj: cleanCnpj,
    inscricao_estadual: settings.inscricaoEstadual || 'ISENTO',
    inscricao_municipal: settings.inscricaoMunicipal || '',
    regime_tributario: normalizeRegime(settings.regimeTributario),
    enviar_email_destinatario: false
  }

  if (settings.logradouro || settings.endereco) companyPayload.logradouro = settings.logradouro || settings.endereco
  if (settings.numero) companyPayload.numero = String(settings.numero)
  if (settings.bairro) companyPayload.bairro = settings.bairro
  if (settings.municipio || settings.cidade) companyPayload.municipio = settings.municipio || settings.cidade
  if (settings.uf || settings.estado) companyPayload.uf = String(settings.uf || settings.estado).slice(0, 2).toUpperCase()
  if (settings.cep) companyPayload.cep = String(settings.cep).replace(/\D/g, '')

  // Se houver certificado A1 em Base64
  if (settings.certificateBase64 && settings.certificatePassword) {
    companyPayload.arquivo_certificado_base64 = settings.certificateBase64
    companyPayload.senha_certificado = settings.certificatePassword
  }

  // Se houver CSC para NFC-e
  if (settings.cscToken && settings.cscId) {
    if (settings.environment === 'producao') {
      companyPayload.csc_nfce_producao = settings.cscToken
      companyPayload.id_token_csc_nfce_producao = settings.cscId
    } else {
      companyPayload.csc_nfce_homologacao = settings.cscToken
      companyPayload.id_token_csc_nfce_homologacao = settings.cscId
    }
  }

  try {
    // Tenta atualizar via PUT ou criar via POST
    let res = await fetch(`${baseUrl}/empresas/${cleanCnpj}`, {
      method: 'PUT',
      headers: {
        Authorization: getBasicAuthHeader(token),
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(companyPayload)
    })

    if (res.status === 404) {
      // Criação inicial
      res = await fetch(`${baseUrl}/empresas`, {
        method: 'POST',
        headers: {
          Authorization: getBasicAuthHeader(token),
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(companyPayload)
      })
    }

    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      let errorMsg = data?.mensagem || 'Falha ao sincronizar empresa com a Focus NFe.'
      if (data?.erros) {
        if (Array.isArray(data.erros)) {
          const detail = data.erros.map(e => typeof e === 'object' ? `${e.campo || ''}: ${e.mensagem || JSON.stringify(e)}` : String(e)).join(', ')
          if (detail) errorMsg += ` (${detail})`
        } else if (typeof data.erros === 'object') {
          const detail = Object.entries(data.erros).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join('; ') : v}`).join(', ')
          if (detail) errorMsg += ` (${detail})`
        }
      }
      throw new HttpsError('internal', errorMsg)
    }

    await db.collection('fiscal_settings').doc(storeId).update({
      focusSyncedAt: admin.firestore.FieldValue.serverTimestamp(),
      certificateStatus: settings.certificateBase64 ? 'synced' : 'none',
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    })

    return { ok: true, data }
  } catch (err) {
    console.error('Erro em focusSyncCompany:', err)
    if (err instanceof HttpsError) throw err
    throw new HttpsError('internal', err.message || 'Erro ao sincronizar empresa com Focus NFe.')
  }
})

/**
 * 3. Emite NF-e (Mod. 55) ou NFC-e (Mod. 65) via Focus NFe.
 */
exports.focusEmitNote = onCall(async (req) => {
  const { storeId, saleId, type, noteData } = req.data || {}

  if (!storeId) throw new HttpsError('invalid-argument', 'storeId é obrigatório.')
  const isNfce = String(type || '').toLowerCase() === 'nfce'
  const endpoint = isNfce ? 'nfce' : 'nfe'

  const db = getFirestore('sistemix')
  const settingsSnap = await db.collection('fiscal_settings').doc(storeId).get()
  if (!settingsSnap.exists) {
    throw new HttpsError('not-found', 'Configure as opções fiscais antes de emitir nota.')
  }

  const settings = settingsSnap.data() || {}
  const token = String(settings.focusNfeToken || process.env.FOCUS_NFE_TOKEN || '').trim()
  if (!token) throw new HttpsError('failed-precondition', 'Token da Focus NFe não configurado.')

  const baseUrl = getFocusBaseUrl(settings.environment || process.env.FOCUS_NFE_ENVIRONMENT || 'producao')
  const cleanCnpj = String(settings.cnpj || '').replace(/\D/g, '')

  // Referência única da nota no sistema
  const timestamp = Date.now()
  const reference = `sistemix_${storeId}_${saleId ? saleId.slice(-6) : 'manual'}_${timestamp}`

  // Carrega a venda se fornecido o ID
  let sale = null
  if (saleId) {
    const saleSnap = await db.collection('orders').doc(saleId).get()
    if (saleSnap.exists) sale = { id: saleSnap.id, ...saleSnap.data() }
  }

  // Prepara itens da nota
  const sourceProducts = noteData?.products || sale?.products || []
  if (!sourceProducts.length) {
    throw new HttpsError('failed-precondition', 'A nota deve conter pelo menos um produto.')
  }

  // O item da venda salvo no Firestore normalmente NÃO guarda o NCM, o que fazia
  // a nota sair com o NCM padrão fixo (85171231) em vez do NCM real do produto.
  // Aqui buscamos o NCM cadastrado na coleção 'products' para os itens sem NCM.
  const ncmLookupIds = [...new Set(
    sourceProducts
      .filter(p => String(p.ncm || '').replace(/\D/g, '').length < 8)
      .map(p => String(p.productId || p.originalId || p.id || '').trim())
      .filter(Boolean)
  )]
  const productNcmById = {}
  if (ncmLookupIds.length) {
    try {
      const refs = ncmLookupIds.map(id => db.collection('products').doc(id))
      const snaps = await db.getAll(...refs)
      snaps.forEach(snap => {
        if (snap.exists) {
          const data = snap.data() || {}
          const digits = String(data.ncm || '').replace(/\D/g, '')
          if (digits.length >= 8) productNcmById[snap.id] = digits.slice(0, 8)
        }
      })
    } catch (err) {
      console.warn('Falha ao buscar NCM dos produtos:', err?.message || err)
    }
  }

  const items = sourceProducts.map((p, index) => {
    const qty = Number(p.quantity || 1)
    const unitPrice = Number(p.price || p.unitPrice || 0)
    const totalItem = Number(p.total || (qty * unitPrice))
    const lookupId = String(p.productId || p.originalId || p.id || '').trim()
    const rawNcm = String(p.ncm || productNcmById[lookupId] || '').replace(/\D/g, '')
    const ncm = rawNcm.length >= 8 ? rawNcm.slice(0, 8) : ''

    const itemObj = {
      numero_item: index + 1,
      codigo_produto: String(p.id || p.code || index + 1),
      descricao: String(p.name || p.descricao || 'Produto').slice(0, 120),
      codigo_ncm: ncm,
      cfop: String(p.cfop || settings.defaultCfop || '5102'),
      unidade_comercial: 'UN',
      quantidade_comercial: qty,
      valor_unitario_comercial: unitPrice.toFixed(2),
      valor_total_bruto: totalItem.toFixed(2),
      unidade_tributavel: 'UN',
      quantidade_tributavel: qty,
      valor_unitario_tributavel: unitPrice.toFixed(2),
      icms_origem: '0', // Focus NFe exige icms_origem (0 = Nacional)
      inclui_no_total: '1'
    }

    // Regime Tributário: Lokatell é CRT 1 (Simples Nacional)
    // No Simples Nacional usa-se CSOSN 102 (Tributada pelo Simples Nacional sem permissão de crédito)
    const regime = normalizeRegime(settings.regimeTributario)
    if (regime === '1' || regime === '2') {
      itemObj.icms_situacao_tributaria = '102'
      itemObj.pis_situacao_tributaria = '07'
      itemObj.cofins_situacao_tributaria = '07'
    } else {
      itemObj.icms_situacao_tributaria = '00'
      itemObj.modalidade_base_calculo = '3' // 3 = Valor da Operação (obrigatório se for CST 00)
      itemObj.valor_base_calculo_icms = totalItem.toFixed(2)
      itemObj.icms_aliquota = '18.00'
      itemObj.valor_icms = (totalItem * 0.18).toFixed(2)
      itemObj.pis_situacao_tributaria = '01'
      itemObj.pis_aliquota_porcentual = '1.65'
      itemObj.cofins_situacao_tributaria = '01'
      itemObj.cofins_aliquota_porcentual = '7.60'
    }

    return itemObj
  })

  // NCM é obrigatório na NF-e/NFC-e. Se algum item ficou sem NCM (nem no item da
  // venda, nem no cadastro do produto), aborta com mensagem clara em vez de
  // enviar um NCM padrão errado para a SEFAZ.
  const semNcm = items.filter(i => !i.codigo_ncm).map(i => i.descricao)
  if (semNcm.length) {
    throw new HttpsError(
      'failed-precondition',
      `Não foi possível emitir: produto(s) sem NCM cadastrado: ${semNcm.join(', ')}. Cadastre o NCM no cadastro do produto e tente novamente.`
    )
  }

  // Prepara forma de pagamento
  const sourcePayments = noteData?.payments || sale?.payments || []
  const totalValue = Number(noteData?.total || sale?.total || sale?.valor || items.reduce((s, i) => s + Number(i.valor_total_bruto), 0))

  const paymentCodeMap = {
    cash: '01', // Dinheiro
    dinheiro: '01',
    cheque: '02',
    cartao_credito: '03',
    cartao_debito: '04',
    credito: '03',
    debito: '04',
    pix: '17',
    transferencia: '16',
    default: '99' // Outros
  }

  const formasPagamento = sourcePayments.length > 0
    ? sourcePayments.map(p => {
        const method = String(p.methodCode || p.method || '').toLowerCase()
        const code = paymentCodeMap[method] || '99'
        return {
          forma_pagamento: code,
          valor_pagamento: Number(p.amount || 0).toFixed(2)
        }
      })
    : [{ forma_pagamento: '01', valor_pagamento: totalValue.toFixed(2) }]

  // Dados do cliente/destinatário
  const clientCpfCnpj = String(noteData?.recipientCpfCnpj || sale?.clientCpf || sale?.clientCnpj || '').replace(/\D/g, '')
  const clientName = String(noteData?.recipientName || sale?.client || 'Consumidor Final').trim()

  const payload = {
    natureza_operacao: settings.naturezaOperacao || 'Venda de mercadoria',
    data_emissao: new Date().toISOString(),
    tipo_documento: '1', // 1: Saída
    finalidade_emissao: '1', // 1: Normal
    consumidor_final: '1', // 1: Consumidor final
    presenca_comprador: isNfce ? '1' : '1', // 1: Operação presencial
    local_destino: '1', // 1: Operação interna (dentro de SP) - Evita rejeição por idDest 2
    modalidade_frete: '9', // 9: Sem frete - OBRIGATÓRIO na NF-e Mod 55 para gerar o grupo <transp> antes do <pag>
    cnpj_emitente: cleanCnpj,
    items,
    formas_pagamento: formasPagamento
  }

  if (clientCpfCnpj) {
    if (clientCpfCnpj.length === 11) {
      payload.cpf_destinatario = clientCpfCnpj
    } else if (clientCpfCnpj.length === 14) {
      payload.cnpj_destinatario = clientCpfCnpj
    }
    payload.nome_destinatario = clientName || 'Consumidor'
  } else if (!isNfce) {
    // Para NF-e (Modelo 55), a SEFAZ-SP rejeita sem destinatário (cStat 719).
    // Se não houver CPF/CNPJ informado para NF-e, lança erro explicativo amigável.
    throw new HttpsError(
      'failed-precondition',
      'A SEFAZ exige CPF ou CNPJ do cliente para emitir NF-e (Modelo 55). Para vendas sem CPF do cliente, emita como NFC-e (Cupom Fiscal).'
    )
  }

  try {
    const res = await fetch(`${baseUrl}/${endpoint}?ref=${reference}`, {
      method: 'POST',
      headers: {
        Authorization: getBasicAuthHeader(token),
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    })

    const data = await res.json().catch(() => ({}))

    const noteStatus = data.status || 'processando'
    const accessKey = data.chave_nfe || data.chave || ''
    const number = data.numero || (isNfce ? settings.nfceNextNumber : settings.nfeNextNumber) || 1
    const series = data.serie || (isNfce ? settings.nfceSerie : settings.nfeSerie) || '1'
    const danfeUrl = data.caminho_danfe ? `https://api.focusnfe.com.br${data.caminho_danfe}` : ''
    const xmlUrl = data.caminho_xml_nota_fiscal ? `https://api.focusnfe.com.br${data.caminho_xml_nota_fiscal}` : ''
    const sefazMessage = data.mensagem_sefaz || ''

    // Salva no Firestore - captura tanto sucesso quanto erro para aparecer no painel
    const fiscalNoteRef = await db.collection('fiscal_notes').add({
      storeId,
      saleId: saleId || null,
      type: isNfce ? 'nfce' : 'nfe',
      reference,
      number: Number(number),
      series: String(series),
      // Se a API retornou erro ou rejeição, salva com status 'erro' ou 'rejeitado'
      status: (!res.ok || noteStatus === 'erro_autorizacao' || noteStatus === 'rejeitado')
        ? (noteStatus === 'erro_autorizacao' || noteStatus === 'rejeitado' ? noteStatus : 'erro')
        : (noteStatus === 'autorizado' ? 'autorizado' : 'processando'),
      accessKey,
      protocol: data.protocolo || '',
      recipientName: clientName,
      recipientCpfCnpj: clientCpfCnpj,
      totalValue,
      itemsCount: items.length,
      danfeUrl,
      xmlUrl,
      sefazMessage,
      environment: settings.environment,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    })

    // Incrementa o número da próxima nota
    if (isNfce) {
      await db.collection('fiscal_settings').doc(storeId).update({
        nfceNextNumber: admin.firestore.FieldValue.increment(1)
      })
    } else {
      await db.collection('fiscal_settings').doc(storeId).update({
        nfeNextNumber: admin.firestore.FieldValue.increment(1)
      })
    }

    // Se estiver vinculada a uma venda, anota nela
    if (saleId) {
      await db.collection('orders').doc(saleId).update({
        fiscalNoteId: fiscalNoteRef.id,
        fiscalNoteRef: reference,
        fiscalStatus: noteStatus,
        fiscalType: isNfce ? 'NFC-e' : 'NF-e',
        fiscalDanfeUrl: danfeUrl || null,
        fiscalKey: accessKey || null
      })
    }

    if (!res.ok) {
      // Retorna o dado salvo mas sinaliza erro para o frontend
      return {
        ok: false,
        noteId: fiscalNoteRef.id,
        reference,
        number,
        status: noteStatus === 'erro' ? 'erro' : (noteStatus === 'rejeitado' ? 'rejeitado' : 'processando'),
        accessKey,
        danfeUrl,
        xmlUrl,
        data,
        sefazMessage,
        error: true,
        message: data?.mensagem || data?.erros?.[0] || 'Falha ao autorizar nota na Focus NFe.'
      }
    }

    return {
      ok: true,
      noteId: fiscalNoteRef.id,
      reference,
      number,
      status: noteStatus,
      accessKey,
      danfeUrl,
      xmlUrl,
      data
    }
  } catch (err) {
    console.error('Erro em focusEmitNote:', err)
    if (err instanceof HttpsError) throw err
    throw new HttpsError('internal', err.message || 'Erro ao processar emissão de nota fiscal.')
  }
})

/**
 * 4. Consulta status de uma nota fiscal na Focus NFe.
 */
exports.focusCheckNoteStatus = onCall(async (req) => {
  const { storeId, reference, type, noteId } = req.data || {}

  if (!storeId || !reference) {
    throw new HttpsError('invalid-argument', 'storeId e reference são obrigatórios.')
  }

  const isNfce = String(type || '').toLowerCase() === 'nfce'
  const endpoint = isNfce ? 'nfce' : 'nfe'

  const db = getFirestore('sistemix')
  const settingsSnap = await db.collection('fiscal_settings').doc(storeId).get()
  const settings = settingsSnap.exists ? settingsSnap.data() : {}
  const token = String(settings.focusNfeToken || process.env.FOCUS_NFE_TOKEN || '').trim()
  if (!token) throw new HttpsError('failed-precondition', 'Token da Focus NFe não configurado.')

  const baseUrl = getFocusBaseUrl(settings.environment || process.env.FOCUS_NFE_ENVIRONMENT || 'producao')

  try {
    const res = await fetch(`${baseUrl}/${endpoint}/${reference}?completa=1`, {
      method: 'GET',
      headers: {
        Authorization: getBasicAuthHeader(token),
        'Content-Type': 'application/json'
      }
    })

    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      throw new HttpsError('internal', data?.mensagem || 'Erro ao consultar nota na Focus NFe.')
    }

    const rawStatus = String(data.status || '').toLowerCase()
    const sefazMsg = String(data.mensagem_sefaz || '').toLowerCase()
    let mappedStatus = 'processando'
    if (rawStatus === 'cancelado' || sefazMsg.includes('cancelamento homologado') || sefazMsg.includes('cancelamento de nf-e homologado')) {
      mappedStatus = 'cancelado'
    } else if (rawStatus === 'processando_cancelamento') {
      mappedStatus = 'processando_cancelamento'
    } else if (rawStatus === 'erro_cancelamento') {
      mappedStatus = 'erro_cancelamento'
    } else if (rawStatus === 'autorizado' || sefazMsg.includes('autorizado o uso')) {
      mappedStatus = 'autorizado'
    } else if (
      rawStatus.includes('erro') ||
      rawStatus.includes('rejeitad') ||
      rawStatus === 'erro_autorizacao' ||
      sefazMsg.includes('rejeição') ||
      sefazMsg.includes('rejeicao') ||
      sefazMsg.includes('duplicidade') ||
      sefazMsg.includes('inexistente') ||
      sefazMsg.includes('denegada') ||
      (sefazMsg && !sefazMsg.includes('processando') && !sefazMsg.includes('aguardando'))
    ) {
      mappedStatus = 'rejeitado'
    }

    const danfeUrl = data.caminho_danfe ? `https://api.focusnfe.com.br${data.caminho_danfe}` : ''
    const xmlUrl = data.caminho_xml_nota_fiscal ? `https://api.focusnfe.com.br${data.caminho_xml_nota_fiscal}` : ''

    const updatePayload = {
      status: mappedStatus,
      rawStatus: data.status,
      accessKey: data.chave_nfe || data.chave || '',
      protocol: data.protocolo || '',
      sefazMessage: data.mensagem_sefaz || '',
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    }
    if (danfeUrl) updatePayload.danfeUrl = danfeUrl
    if (xmlUrl) updatePayload.xmlUrl = xmlUrl

    if (noteId) {
      await db.collection('fiscal_notes').doc(noteId).update(updatePayload)
    }

    return { ok: true, status: mappedStatus, data, danfeUrl, xmlUrl }
  } catch (err) {
    console.error('Erro em focusCheckNoteStatus:', err)
    if (err instanceof HttpsError) throw err
    throw new HttpsError('internal', err.message || 'Erro ao consultar status da nota fiscal.')
  }
})

/**
 * 5. Cancela uma nota fiscal autorizada junto à SEFAZ via Focus NFe.
 */
exports.focusCancelNote = onCall(async (req) => {
  const { storeId, reference, type, noteId, reason } = req.data || {}

  if (!storeId || !reference) {
    throw new HttpsError('invalid-argument', 'storeId e reference são obrigatórios.')
  }

  const cleanReason = String(reason || 'Cancelamento de venda solicitado pelo cliente').trim()
  if (cleanReason.length < 15) {
    throw new HttpsError('invalid-argument', 'A justificativa de cancelamento deve ter pelo menos 15 caracteres.')
  }

  const isNfce = String(type || '').toLowerCase() === 'nfce'
  const endpoint = isNfce ? 'nfce' : 'nfe'

  const db = getFirestore('sistemix')
  const settingsSnap = await db.collection('fiscal_settings').doc(storeId).get()
  const settings = settingsSnap.exists ? settingsSnap.data() : {}
  const token = String(settings.focusNfeToken || process.env.FOCUS_NFE_TOKEN || '').trim()
  if (!token) throw new HttpsError('failed-precondition', 'Token da Focus NFe não configurado.')

  const baseUrl = getFocusBaseUrl(settings.environment || process.env.FOCUS_NFE_ENVIRONMENT || 'producao')

  try {
    const res = await fetch(`${baseUrl}/${endpoint}/${reference}`, {
      method: 'DELETE',
      headers: {
        Authorization: getBasicAuthHeader(token),
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ justificativa: cleanReason })
    })

    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      throw new HttpsError('internal', data?.mensagem || 'Falha ao solicitar cancelamento da nota na SEFAZ.')
    }

    const cancelStatus = String(data.status || '').toLowerCase()
    const sefazMsg = data.mensagem_sefaz || data.mensagem || ''
    const cancelProtocol = data.protocolo_cancelamento || data.protocolo || ''
    const cancelXmlUrl = data.caminho_xml_cancelamento ? `https://api.focusnfe.com.br${data.caminho_xml_cancelamento}` : ''

    if (cancelStatus === 'erro_cancelamento' || cancelStatus.includes('rejeit') || cancelStatus.includes('erro')) {
      if (noteId) {
        await db.collection('fiscal_notes').doc(noteId).update({
          sefazMessage: sefazMsg || 'Cancelamento recusado pela SEFAZ',
          updatedAt: admin.firestore.FieldValue.serverTimestamp()
        })
      }
      throw new HttpsError('failed-precondition', `A SEFAZ recusou o cancelamento: ${sefazMsg || 'Verifique as regras e prazos legais de cancelamento.'}`)
    }

    const finalStatus = cancelStatus === 'processando_cancelamento' ? 'processando_cancelamento' : 'cancelado'

    if (noteId) {
      const updateData = {
        status: finalStatus,
        cancellationReason: cleanReason,
        cancellationProtocol: cancelProtocol,
        updatedAt: admin.firestore.FieldValue.serverTimestamp()
      }
      if (cancelXmlUrl) updateData.cancellationXmlUrl = cancelXmlUrl
      if (sefazMsg) updateData.sefazMessage = sefazMsg
      await db.collection('fiscal_notes').doc(noteId).update(updateData)
    }

    return { ok: true, status: finalStatus, data, message: sefazMsg }
  } catch (err) {
    console.error('Erro em focusCancelNote:', err)
    if (err instanceof HttpsError) throw err
    throw new HttpsError('internal', err.message || 'Erro ao cancelar nota fiscal.')
  }
})

/**
 * 6. Obtém a DANFE em PDF codificada em Base64 para impressão e download no frontend
 * sem problemas de CORS ou página em branco do navegador.
 */
exports.focusGetDanfePdf = onCall(async (req) => {
  const { storeId, danfeUrl } = req.data || {}

  let urlToFetch = danfeUrl
  if (!urlToFetch) {
    throw new HttpsError('invalid-argument', 'danfeUrl é obrigatório.')
  }

  if (urlToFetch.startsWith('/')) {
    urlToFetch = `https://api.focusnfe.com.br${urlToFetch}`
  }

  const db = getFirestore('sistemix')
  let token = process.env.FOCUS_NFE_TOKEN || ''
  if (storeId) {
    try {
      const settingsSnap = await db.collection('fiscal_settings').doc(storeId).get()
      if (settingsSnap.exists) {
        const settings = settingsSnap.data()
        if (settings.focusNfeToken) token = settings.focusNfeToken
      }
    } catch (e) {
      console.warn('Aviso ao consultar fiscal_settings para token:', e)
    }
  }

  try {
    const headers = {}
    if (token) {
      headers['Authorization'] = getBasicAuthHeader(token)
    }

    const res = await fetch(urlToFetch, { method: 'GET', headers })
    if (!res.ok) {
      throw new HttpsError('unavailable', `Falha ao obter arquivo da Focus NFe: status ${res.status}`)
    }

    const contentType = res.headers.get('content-type') || ''
    const isHtml = contentType.includes('text/html') || urlToFetch.toLowerCase().endsWith('.html')

    if (isHtml) {
      const html = await res.text()
      return {
        ok: true,
        isHtml: true,
        contentType: 'text/html',
        html
      }
    } else {
      const arrayBuffer = await res.arrayBuffer()
      const base64 = Buffer.from(arrayBuffer).toString('base64')

      return {
        ok: true,
        base64,
        dataUri: `data:application/pdf;base64,${base64}`
      }
    }
  } catch (err) {
    console.error('Erro em focusGetDanfePdf:', err)
    if (err instanceof HttpsError) throw err
    throw new HttpsError('internal', err.message || 'Erro ao obter DANFE da Focus NFe.')
  }
})

