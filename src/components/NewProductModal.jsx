import React, { useState, useEffect, useRef } from 'react'
import { addProduct, updateProduct, getNextProductReference, getAvailableProductReference, syncUnifiedStockAcrossStores, editProductManualStockDeltaTransactionally } from '../services/products'
import { getStoreById, listStoresByOwner } from '../services/stores'
import { addCategory } from '../services/categories'
import { addSupplier, updateSupplier, removeSupplier } from '../services/suppliers'
import { collection, query, where, getDocs } from 'firebase/firestore'
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage'
import { db, storage } from '../lib/firebase'
import VariationsModal from './VariationsModal'
import NewCategoryModal from './NewCategoryModal'
import NewSupplierModal from './NewSupplierModal'
import SelectCategoryModal from './SelectCategoryModal'
import SelectSupplierModal from './SelectSupplierModal'
import { applyProductsPatchesToDiskCache, upsertProductsToDiskCache, getStockTextColorClass } from '../lib/datacache'
import SaveSpinner from './SaveSpinner'

export const ensureSupplierInStore = async (supplierData, targetStoreId) => {
  if (!supplierData || !supplierData.name) return
  try {
    console.log(`[Sync] Verificando fornecedor "${supplierData.name}" na loja ${targetStoreId}...`)
    const supCol = collection(db, 'suppliers')
    // Busca na loja de destino pelo nome do fornecedor original identificado
    const supQuery = query(supCol, where('storeId', '==', targetStoreId), where('name', '==', supplierData.name))
    const supSnap = await getDocs(supQuery)

    if (supSnap.empty) {
      console.log(`[Sync] Fornecedor não encontrado na loja ${targetStoreId}. Criando...`)
      
      // Preparar objeto limpo para criação
      const supplierToCreate = {
        name: supplierData.name,
        whatsapp: supplierData.whatsapp ?? '',
        phone: supplierData.phone ?? '',
        cnpj: supplierData.cnpj ?? '',
        isCompany: supplierData.isCompany ?? false,
        cep: supplierData.cep ?? '',
        address: supplierData.address ?? '',
        number: supplierData.number ?? '',
        complement: supplierData.complement ?? '',
        neighborhood: supplierData.neighborhood ?? '',
        city: supplierData.city ?? '',
        state: supplierData.state ?? '',
        code: supplierData.code ?? '',
        stateRegistration: supplierData.stateRegistration ?? '',
        email: supplierData.email ?? '',
        notes: supplierData.notes ?? '',
        active: true // Forçar ativo na sincronização
      }

      // Não existe na loja de destino, criar cópia
      const newSupId = await addSupplier(supplierToCreate, targetStoreId)
      console.log(`[Sync] Fornecedor criado com sucesso na loja ${targetStoreId}. ID: ${newSupId}`)
    } else {
      console.log(`[Sync] Fornecedor já existe na loja ${targetStoreId}. ID: ${supSnap.docs[0].id}`)
    }
  } catch (supErr) {
    console.error(`[Sync] Erro ao sincronizar fornecedor para loja ${targetStoreId}:`, supErr)
  }
}

// Redimensiona e comprime a imagem no navegador antes do upload.
// Fotos de celular costumam ter 3-10MB; isso reduz para ~100KB-300KB,
// acelerando drasticamente o carregamento nas listagens.
const compressImage = (file, maxSize = 1000, quality = 0.8) => {
  return new Promise((resolve) => {
    if (!file || !file.type?.startsWith('image/')) {
      resolve(file)
      return
    }
    try {
      const img = new Image()
      const objectUrl = URL.createObjectURL(file)
      img.onload = () => {
        try {
          let { width, height } = img
          if (width > maxSize || height > maxSize) {
            if (width >= height) {
              height = Math.round((height * maxSize) / width)
              width = maxSize
            } else {
              width = Math.round((width * maxSize) / height)
              height = maxSize
            }
          }
          const canvas = document.createElement('canvas')
          canvas.width = width
          canvas.height = height
          const ctx = canvas.getContext('2d')
          // Fundo branco (evita áreas pretas ao converter PNG transparente p/ JPEG)
          ctx.fillStyle = '#ffffff'
          ctx.fillRect(0, 0, width, height)
          ctx.drawImage(img, 0, 0, width, height)
          canvas.toBlob(
            (blob) => {
              URL.revokeObjectURL(objectUrl)
              if (blob && blob.size < file.size) {
                const baseName = (file.name || 'imagem').replace(/\.[^.]+$/, '')
                resolve(new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' }))
              } else {
                resolve(file)
              }
            },
            'image/jpeg',
            quality
          )
        } catch (e) {
          URL.revokeObjectURL(objectUrl)
          resolve(file)
        }
      }
      img.onerror = () => {
        URL.revokeObjectURL(objectUrl)
        resolve(file)
      }
      img.src = objectUrl
    } catch (e) {
      resolve(file)
    }
  })
}

export default function NewProductModal({ open, onClose, isEdit=false, product=null, categories=[], suppliers=[], storeId, user, syncProducts=false, syncStockTogether=false, canCreateCategory=true, canCreateSupplier=true, onSuccess }){
  // ==================================================================
  // REFs de snapshot ORIGINAL (exatamente o que apareceu para o usuário
  // no momento em que ele ABRIU o modal em modo edição). Usado para
  // calcular DELTA transacional no servidor: delta = novo - original
  // Nunca mais "último que salvar vence" = PC1 0→3 + PC2 0→5 = 8 soma.
  // ==================================================================
  const originalStockRef = useRef(null)       // Number ou null
  const originalStockInitialRef = useRef(null) // Number ou null
  const originalStockMinRef = useRef(null)   // Number ou null
  const originalVariationsRef = useRef(null) // Array cópia profunda ou null

  const [name, setName] = useState('')
  const [priceMin, setPriceMin] = useState('0')
  const [priceMax, setPriceMax] = useState('0')
  const [stock, setStock] = useState('0')
  const [variations, setVariations] = useState('0')
  // Imagem
  const [imageFile, setImageFile] = useState(null)
  const [imageUrl, setImageUrl] = useState('')
  const [uploading, setUploading] = useState(false)
  
  // Novos campos do pop-up
  const [tab, setTab] = useState('cadastro')
  const [categoryId, setCategoryId] = useState('')
  const [supplier, setSupplier] = useState('')
  const [editingSupplier, setEditingSupplier] = useState(null)
  const [cost, setCost] = useState('0')
  const [salePrice, setSalePrice] = useState('0')
  const [promoPrice, setPromoPrice] = useState('')
  const [barcode, setBarcode] = useState('')
  const [reference, setReference] = useState('')
  const [validityDate, setValidityDate] = useState('')
  const [controlStock, setControlStock] = useState(true)
  const [stockMin, setStockMin] = useState('0')
  const [showInCatalog, setShowInCatalog] = useState(false)
  const [featured, setFeatured] = useState(false)
  const [description, setDescription] = useState('')
  const [commissionPercent, setCommissionPercent] = useState('0')
  const [unit, setUnit] = useState('Unidade')
  const [allowFraction, setAllowFraction] = useState(false)
  const [notes, setNotes] = useState('')
  const [origin, setOrigin] = useState('')
  const [ncm, setNcm] = useState('')
  const [cest, setCest] = useState('')
  const [variationsData, setVariationsData] = useState([])
  const [varModalOpen, setVarModalOpen] = useState(false)
  const [catalogConfigOpen, setCatalogConfigOpen] = useState(false)
  const [catalogConfigSelection, setCatalogConfigSelection] = useState([])
  const [catalogVisibleVariationNames, setCatalogVisibleVariationNames] = useState([])
  const [catalogCatalogLabels, setCatalogCatalogLabels] = useState({})
  const [active, setActive] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [catSelectOpen, setCatSelectOpen] = useState(false)
  const [newCatOpen, setNewCatOpen] = useState(false)
  // Fornecedor: estados do seletor e modal
  const [supSelectOpen, setSupSelectOpen] = useState(false)
  const [newSupOpen, setNewSupOpen] = useState(false)
  const [isSmartphone, setIsSmartphone] = useState(false)
  const [phoneBrand, setPhoneBrand] = useState('')
  const [phoneColor, setPhoneColor] = useState('')
  const [imei1, setImei1] = useState('')
  const [imei2, setImei2] = useState('')
  const [serialNumber, setSerialNumber] = useState('')
  const [condition, setCondition] = useState('')
  const [warrantyMonths, setWarrantyMonths] = useState(null)
  const [warrantyCoversSup, setWarrantyCoversSup] = useState(false)

  const buildSyncedVariations = (incomingVariations, stockData) => {
    if (!Array.isArray(incomingVariations) || incomingVariations.length === 0) return incomingVariations
    return incomingVariations.map(variation => ({
      ...variation,
      stock: Number(stockData.stock ?? 0),
      stockInitial: Number(stockData.stockInitial ?? 0),
      stockMin: Number(stockData.stockMin ?? 0),
    }))
  }
  
  // Novos tipos
  const [isParts, setIsParts] = useState(false)
  const [isAccessories, setIsAccessories] = useState(false)
  const [isSundries, setIsSundries] = useState(false)

  const isOwner = !user?.memberId
  const perms = user?.permissions || {}
  const canViewCost = isOwner || perms.products?.viewCost

  // Variation Config
  const [variationMode, setVariationMode] = useState('4P')
  const [pricingConfig, setPricingConfig] = useState({ groups: [] })
  const [activePricingGroupIdx, setActivePricingGroupIdx] = useState(0)
  const VAR_NAMES_3P = [
    '1 - PREÇO P/ CLIENTE FINAL',
    '2 - PREÇO PARCELADO CARTAO CREDITO 7X ATÉ 12X',
    '3 - PREÇO P/ LOJISTA LEVAR',
    '4 - PREÇO MAO DE OBRA P/ INSTALAR NA LOJA'
  ]
  const VAR_NAMES_4P = [
    '1 - PREÇO P/ CLIENTE FINAL',
    '2 - PREÇO CARTÃO CREDITO 7X ATÉ 12X',
    '3 - PREÇO CARTÃO CREDITO 13X ATÉ 18X',
    '4 - PREÇO P/LOJISTA LEVAR Á VISTA'
  ]
  const VAR_NAMES_5P = [
    ...VAR_NAMES_4P,
    '5 - PREÇO P/ LOJISTA INSTALAR NA LOJA'
  ]

  const generateFromLabels = (labels = [], currentVars = []) => {
    const names = Array.isArray(labels) ? labels : []
    return names.map((name, idx) => {
      let existing = currentVars.find(v => v.name === name)
      if (existing) return existing
      return {
        name,
        cost: Number(currentVars[idx]?.cost ?? 0),
        salePrice: Number(currentVars[idx]?.salePrice ?? 0),
        promoPrice: currentVars[idx]?.promoPrice ?? null,
        reference: currentVars[idx]?.reference ?? '',
        validityDate: currentVars[idx]?.validityDate ?? null,
        stockInitial: Number(currentVars[idx]?.stockInitial ?? 0),
        stockMin: Number(currentVars[idx]?.stockMin ?? 0),
        stock: Number(currentVars[idx]?.stock ?? 0),
        active: currentVars[idx]?.active ?? true,
      }
    })
  }

  const generateVariations = (mode, currentVars = []) => {
    let targetNames = VAR_NAMES_4P
    if (mode === '5P') targetNames = VAR_NAMES_5P
    else if (mode === '3P') targetNames = VAR_NAMES_3P
    
    const altNameMap = {
      '2 - PREÇO CARTÃO CREDITO 7X ATÉ 12X': [
        '2 - PREÇO PARCELADO CARTAO CREDITO 7X ATÉ 12X',
        '2 - PREÇO PARCELADO 7X ATÉ 12X CARTÃO CREDITO'
      ],
      '3 - PREÇO CARTÃO CREDITO 13X ATÉ 18X': [
        '3 - PREÇO PARCELADO 13X ATÉ 18X CARTÃO CREDITO'
      ],
      '5 - PREÇO P/ LOJISTA INSTALAR NA LOJA': [
        '5 - PREÇO MAO DE OBRA P/INSTALAR NA LOJA',
        '5-PREÇO P/INSTALAR NA LOJA',
        '5-VALOR P/INSTALAR NA LOJA'
      ]
    }

    return targetNames.map(name => {
      // Try to find exact match
      let existing = currentVars.find(v => v.name === name)
      
      // Handle specific rename for item 1 in 4P/5P
      if (!existing && name === '1 - PREÇO P/ CLIENTE FINAL') {
         const possibleOldNames = ['1- PREÇO DO PRODUTO', '1- VALOR DO PRODUTO']
         const oldVar = currentVars.find(v => possibleOldNames.includes(v.name))
         if (oldVar) {
             existing = { ...oldVar, name: name }
         }
      }

      // If not found, try alternative names configured for this slot
      if (!existing && altNameMap[name]) {
        const candidates = altNameMap[name]
        const old = currentVars.find(v => candidates.includes(v.name))
        if (old) {
          existing = { ...old, name }
        }
      }

      // If still not found, try to find legacy "VALOR" name and migrate it
      if (!existing && name.includes('PREÇO')) {
        const legacyName = name.replace('PREÇO', 'VALOR')
        const legacy = currentVars.find(v => v.name === legacyName)
        if (legacy) {
          existing = { ...legacy, name: name }
        }
      }
      
      // Also check by index if possible (fragile but helpful for simple renames)
      // Actually, let's just stick to name matching for now.
      
      if (existing) return existing
      return {
        name,
        cost: 0,
        salePrice: 0,
        promoPrice: null,
        barcode: '',
        reference: '',
        validityDate: null,
        stockInitial: 0,
        stockMin: 0,
        stock: 0,
        active: true
      }
    })
  }

  useEffect(() => {
    async function loadPricing() {
      if (!storeId) return
      try {
        const store = await getStoreById(storeId)
        const cfg = store?.pricingConfig
        if (cfg?.groups && Array.isArray(cfg.groups) && cfg.groups.length > 0) {
          setPricingConfig({ groups: cfg.groups })
          setActivePricingGroupIdx(0)
        }
      } catch (e) {
        console.error('Erro ao carregar pricingConfig na modal de produto', e)
      }
    }
    loadPricing()
  }, [storeId])

  
  useEffect(() => {
    if (!open) return
    if (!(pricingConfig.groups && pricingConfig.groups.length)) return
    if (isEdit && product?.pricingGroupKey) {
      const idx = pricingConfig.groups.findIndex(g => (g.key || '') === product.pricingGroupKey)
      if (idx >= 0) setActivePricingGroupIdx(idx)
    }
    // 🔧 CORREÇÃO ESTABILIDADE: dependemos de product.id, não do objeto inteiro.
    //    Assim o useEffect NÃO DISPARA NOVAMENTE quando o onSuccess atualiza
    //    cachedProducts do ProductsPage (passa novo objeto com mesmo id).
    //    Antes estava "setStock(product.stock)" de volta para o valor original
    //    no meio da edição — por isso o usuário precisava salvar 2 vezes.
  }, [open, isEdit, product?.id, pricingConfig])

  // Pré-carregar dados ao editar um produto
  useEffect(() => {
    if(open){
      if(isEdit && product){
        // ------------------------------------------------------------
        // GUARDAR SNAPSHOT ORIGINAL do estoque no momento em que o
        // usuário ABRIU o modal. Isso é O QUE ELE VIU na tela antes de
        // começar a editar — será usado pro cálculo de DELTA
        // transacional: delta = (valor novo digitado) - (valor original)
        // ------------------------------------------------------------
        const initStock         = Number(product.stock ?? 0)
        const initStockInitial  = Number(product.stockInitial ?? product.stock ?? 0)
        const initStockMin      = Number(product.stockMin ?? 0)
        const initVars          = (Array.isArray(product.variationsData) ? product.variationsData : [])
                                   .map(v => ({ ...v,
                                     stock: Number(v.stock ?? initStock),
                                     stockInitial: Number(v.stockInitial ?? initStockInitial),
                                     stockMin: Number(v.stockMin ?? initStockMin),
                                   }))
        originalStockRef.current          = initStock
        originalStockInitialRef.current   = initStockInitial
        originalStockMinRef.current       = initStockMin
        originalVariationsRef.current     = initVars

        setTab('cadastro')
        setName(product.name || '')
        setCategoryId(product.categoryId || '')
        setSupplier(product.supplier || '')
        setCost(String(product.cost ?? 0))
        setSalePrice(String(product.salePrice ?? 0))
        setPromoPrice(product.promoPrice != null ? String(product.promoPrice) : '')
        setBarcode(product.barcode || '')
        setReference(product.reference || '')
        setValidityDate(product.validityDate || '')
        setControlStock(!!product.controlStock)
        setStock(String(product.stock ?? 0))
        setStockMin(String(product.stockMin ?? 0))
        setShowInCatalog(!!product.showInCatalog)
        setFeatured(!!product.featured)
        setImageUrl(product.imageUrl || '')
        setVariations(String(product.variations ?? 0))
        
        const vData = Array.isArray(product.variationsData) ? product.variationsData : []
        // Detecção do modo baseado nos nomes das variações
        const has5th = vData.some(v => [
          '5 - PREÇO P/ LOJISTA INSTALAR NA LOJA',
          '5 - PREÇO MAO DE OBRA P/INSTALAR NA LOJA',
          '5-PREÇO P/INSTALAR NA LOJA',
          '5-VALOR P/INSTALAR NA LOJA'
        ].includes(v.name))
        const has3rd = vData.some(v => v.name === '3 - PREÇO P/ LOJISTA INSTALADA NA LOJA')
        
        let initialMode = '4P'
        if (has5th) initialMode = '5P'
        else if (has3rd) initialMode = '3P'
        
        setVariationMode(initialMode)
        setVariationsData(vData)

        setDescription(product.description || '')
        setCommissionPercent(String(product.commissionPercent ?? 0))
        setUnit(product.unit || 'Unidade')
        setAllowFraction(!!product.allowFraction)
        setNotes(product.notes || '')
        setOrigin(product.origin || '')
        setNcm(product.ncm || '')
        setCest(product.cest || '')
        setActive(!!product.active)
        setError('')
        setIsSmartphone(!!product.isSmartphone)
        setPhoneBrand(product.phoneBrand || '')
        setPhoneColor(product.phoneColor || '')
        setImei1(product.imei1 || '')
        setImei2(product.imei2 || '')
        setSerialNumber(product.serialNumber || '')
        setCondition(product.condition || '')
        setWarrantyMonths(product.warrantyMonths ?? null)
        setWarrantyCoversSup(!!product.warrantyCoversSup)
        setIsParts(!!product.isParts)
        setIsAccessories(!!product.isAccessories)
        setIsSundries(!!product.isSundries)
        const currentCatalogNames = Array.isArray(product.catalogVisibleVariationNames) ? product.catalogVisibleVariationNames : []
        setCatalogVisibleVariationNames(currentCatalogNames)
        const currentCatalogLabels = (product.catalogCatalogLabels && typeof product.catalogCatalogLabels === 'object') ? product.catalogCatalogLabels : {}
        setCatalogCatalogLabels(currentCatalogLabels)
      } else {
        // Modo Novo Produto — resetar refs (não temos nada para calcular delta anterior)
        originalStockRef.current          = null
        originalStockInitialRef.current   = null
        originalStockMinRef.current       = null
        originalVariationsRef.current     = null

        if (pricingConfig.groups && pricingConfig.groups.length > 0) {
          const labels = pricingConfig.groups[activePricingGroupIdx]?.labels || []
          setVariationsData(generateFromLabels(labels, []))
        } else {
          setVariationMode('4P')
          setVariationsData(generateVariations('4P', []))
        }
        
        if (storeId) {
          getNextProductReference(storeId).then(ref => {
            if(ref) setReference(ref)
          })
        }
      }
    }
    // 🔧 CORREÇÃO ESTABILIDADE: dependemos de product.id, não do objeto product.
    //    Elimina re-disparos acidentais quando o produto do prop recebe novos
    //    campos pelo onSuccess do save (voltava o valor original sem querer).
  }, [open, isEdit, product?.id, storeId])

  const makeVarFromProduct = () => ({
    name: 'var 1',
    cost: parseFloat(cost) || 0,
    salePrice: parseFloat(salePrice) || 0,
    promoPrice: promoPrice ? (parseFloat(promoPrice) || 0) : null,
    barcode: barcode.trim(),
    reference: reference.trim(),
    validityDate: validityDate || null,
    stockInitial: parseInt(stock, 10) || 0,
    stockMin: parseInt(stockMin, 10) || 0,
    stock: parseInt(stock, 10) || 0,
    active: !!active,
  })

  if(!open) return null

  const close = () => {
    if (saving) return
    onClose && onClose()
    // Reset refs de snapshot original (estabilidade entre aberturas)
    originalStockRef.current = null
    originalStockInitialRef.current = null
    originalStockMinRef.current = null
    originalVariationsRef.current = null
    // reset state when closing
    setTab('cadastro')
    setName('')
    setCategoryId('')
    setSupplier('')
    setCost('0')
    setSalePrice('0')
    setPromoPrice('')
    setBarcode('')
    setReference('')
    setValidityDate('')
    setControlStock(true)
    setStock('0')
    setStockMin('0')
    setShowInCatalog(false)
    setFeatured(false)
    setVariations('0')
    setVariationsData([])
    setImageFile(null)
    setImageUrl('')
    setUploading(false)
    setDescription('')
    setCommissionPercent('0')
    setUnit('Unidade')
    setAllowFraction(false)
    setNotes('')
    setOrigin('')
    setNcm('')
    setCest('')
    setActive(true)
    setError('')
    setCatSelectOpen(false)
    setNewCatOpen(false)
    setSupSelectOpen(false)
    setNewSupOpen(false)
    setIsSmartphone(false)
    setPhoneBrand('')
    setPhoneColor('')
    setImei1('')
    setImei2('')
    setSerialNumber('')
    setCondition('')
    setWarrantyMonths(null)
    setIsParts(false)
    setIsAccessories(false)
    setIsSundries(false)
    setCatalogConfigOpen(false)
    setCatalogConfigSelection([])
    setCatalogVisibleVariationNames([])
    setCatalogCatalogLabels({})
  }

  const handleImageChange = (e) => {
    if (e.target.files[0]) {
      const file = e.target.files[0]
      setImageFile(file)
      setImageUrl(URL.createObjectURL(file))
    }
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    if(!name.trim()){
      setError('Informe o nome do produto.')
      return
    }
    setSaving(true)
    try{
      let finalImageUrl = imageUrl
      if (imageFile) {
        setUploading(true)
        try {
          // Comprime a imagem antes de enviar (evita subir fotos de 5MB+)
          const fileToUpload = await compressImage(imageFile)
          const safeName = (fileToUpload.name || 'imagem.jpg').replace(/[^\w.\-]/g, '_')
          const storageRef = ref(storage, `products/${storeId}/${Date.now()}_${safeName}`)
          const snapshot = await uploadBytes(storageRef, fileToUpload)
          finalImageUrl = await getDownloadURL(snapshot.ref)
        } catch (err) {
          console.error("Erro ao fazer upload da imagem", err)
          alert('Erro ao fazer upload da imagem. O produto será salvo sem a nova imagem.')
        } finally {
          setUploading(false)
        }
      }

      let finalReference = reference.trim()
      if (!finalReference) {
        finalReference = await getNextProductReference(storeId)
      }

      const sale = parseFloat(salePrice) || 0
      const promo = promoPrice ? (parseFloat(promoPrice) || 0) : null

      // Com 1 precificação, a tela mostra o campo principal "Preço de venda";
      // sem sincronizar nela, o salvamento usava o preço antigo da variação
      // e a edição de preço "não pegava".
      const effectiveVariationsData = variationsData.length === 1
        ? [{ ...variationsData[0], cost: parseFloat(cost) || 0, salePrice: sale, promoPrice: promo, priceMin: promo ?? sale, priceMax: sale }]
        : variationsData
      const hasVars = effectiveVariationsData.length > 0
      const priceCandidates = hasVars
        ? effectiveVariationsData.map(v => (v.promoPrice != null ? (parseFloat(v.promoPrice) || 0) : (parseFloat(v.salePrice) || 0)))
        : [promo ?? sale]
      const salePrices = hasVars
        ? effectiveVariationsData.map(v => parseFloat(v.salePrice) || 0)
        : [sale]
      const priceMinAgg = Math.min(...priceCandidates)
      const priceMaxAgg = Math.max(...salePrices)

      // Estoque agora é único para o produto, independente de variações.
      const finalStock = parseInt(stock, 10) || 0
      const finalStockMin = parseInt(stockMin, 10) || 0

      const variationsCount = hasVars ? effectiveVariationsData.length : (parseInt(variations) || 0)

      // Sincroniza o estoque em todas as variações para consistência interna
      // e normaliza priceMin/priceMax de cada precificação a partir do preço editado
      const syncedVariationsData = hasVars
        ? effectiveVariationsData.map(v => {
            const vSale = parseFloat(v.salePrice) || 0
            const vPromo = v.promoPrice != null ? (parseFloat(v.promoPrice) || 0) : null
            return { ...v, salePrice: vSale, promoPrice: vPromo, priceMin: vPromo ?? vSale, priceMax: vSale, stock: finalStock, stockInitial: finalStock, stockMin: finalStockMin }
          })
        : []

      const allVarNames = hasVars ? syncedVariationsData.map((v, idx) => (v.name || `Precificação ${idx+1}`)) : []
      let finalCatalogNames = catalogVisibleVariationNames
      let finalCatalogLabels = { ...(catalogCatalogLabels || {}) }
      if (showInCatalog) {
        if (!finalCatalogNames || finalCatalogNames.length === 0) {
          finalCatalogNames = allVarNames
        } else {
          finalCatalogNames = finalCatalogNames.filter(n => allVarNames.includes(n))
        }
        const cleanedLabels = {}
        allVarNames.forEach(name => {
          if (finalCatalogLabels[name] && typeof finalCatalogLabels[name] === 'string' && finalCatalogLabels[name].trim()) {
            cleanedLabels[name] = finalCatalogLabels[name].trim()
          }
        })
        finalCatalogLabels = cleanedLabels
      } else {
        finalCatalogNames = []
        finalCatalogLabels = {}
      }

      const data = {
        name: name.trim(),
        imageUrl: finalImageUrl,
        categoryId: categoryId || null,
        supplier: supplier.trim(),
        cost: parseFloat(cost) || 0,
        salePrice: hasVars ? priceMaxAgg : sale,
        promoPrice: hasVars ? null : promo,
        priceMin: hasVars ? priceMinAgg : (promo ?? sale),
        priceMax: hasVars ? priceMaxAgg : sale,
        reference: finalReference,
        validityDate: validityDate || null,
        controlStock: !!controlStock,
        showInCatalog: !!showInCatalog,
        featured: !!featured,
        variations: variationsCount,
        catalogVisibleVariationNames: finalCatalogNames,
        catalogCatalogLabels: finalCatalogLabels,
        description: description.trim(),
        commissionPercent: parseFloat(commissionPercent) || 0,
        unit,
        allowFraction: !!allowFraction,
        notes: notes.trim(),
        origin,
        ncm: ncm.trim(),
        cest: cest.trim(),
        active: !!active,
        isSmartphone: !!isSmartphone,
        phoneBrand: phoneBrand.trim(),
        phoneColor: phoneColor.trim(),
        imei1: imei1.trim(),
        imei2: imei2.trim(),
        serialNumber: serialNumber.trim(),
        condition: condition || '',
        warrantyMonths: warrantyMonths != null ? Number(warrantyMonths) : null,
        warrantyCoversSup: !!warrantyCoversSup,
        isParts: !!isParts,
        isAccessories: !!isAccessories,
        isSundries: !!isSundries,
        lastEditedBy: user?.name || 'Sistema',
        rootId: product?.rootId || crypto.randomUUID(),
        pricingGroupKey: (pricingConfig.groups && pricingConfig.groups[activePricingGroupIdx]?.key) || null,
      }

      // ==================================================================
      // CALCULAR DELTAS de estoque (edição manual)
      // ==================================================================
      // Estratégia: nunca gravar stock/stockMin/stockInitial como valor
      // absoluto em edição. Calcular delta = (novo digitado) - (o que o
      // usuário VIU quando abriu o modal). Aplicar DELTA em runTransaction
      // no servidor. Assim PC1 0→3 + PC2 0→5 somam 8 corretamente.
      // ==================================================================
      const originalSnapStock        = originalStockRef.current
      const originalSnapStockInitial = originalStockInitialRef.current
      const originalSnapStockMin     = originalStockMinRef.current
      const originalSnapVariations   = Array.isArray(originalVariationsRef.current) ? originalVariationsRef.current : []

      const deltaStock         = (originalSnapStock        !== null) ? (finalStock - Number(originalSnapStock)) : 0
      const deltaStockInitial  = (originalSnapStockInitial !== null) ? (finalStock - Number(originalSnapStockInitial)) : 0
      const deltaStockMin      = (originalSnapStockMin     !== null) ? (finalStockMin - Number(originalSnapStockMin)) : 0

      // Deltas por variação (por idx e por nome para fallback)
      const variationsDeltas = []
      if (originalSnapVariations.length > 0 && hasVars) {
        const syncedVarsForOrigMatch = hasVars ? variationsData : []
        originalSnapVariations.forEach((origV, idx) => {
          // Buscar correspondente pelo mesmo idx, depois por nome.
          let match = syncedVarsForOrigMatch[idx]
          if (!match && origV.name) {
            match = syncedVarsForOrigMatch.find(v => (v.name || '') === (origV.name || ''))
          }
          if (!match) return
          const nStock        = finalStock      // estoque unificado
          const nStockInit    = finalStock      // stockInit = stock unificado
          const nStockMin     = finalStockMin
          const oStock        = Number(origV.stock ?? originalSnapStock ?? 0)
          const oStockInit    = Number(origV.stockInitial ?? originalSnapStockInitial ?? 0)
          const oStockMin     = Number(origV.stockMin ?? originalSnapStockMin ?? 0)
          variationsDeltas.push({
            idx,
            name: origV.name || null,
            stock:         nStock    - oStock,
            stockInitial:  nStockInit- oStockInit,
            stockMin:      nStockMin - oStockMin,
          })
        })
      }

      const userIdForCache = user?.id || user?.uid || user?.memberId || user?.sub || null
      const patchesForCacheDisk = []

      if(isEdit && product?.id){
        // ================================================================
        // [1] EDIÇÃO: estoque = DELTA transacional. OUTROS CAMPOS = absolutos.
        //      🔧 CORREÇÃO GARANTIDA: transação roda, depois SEMPRE gravamos
        //      os valores FINAIS via updateProduct também. Firestore é
        //      idempotente (gravar os mesmos valores 2x não tem problema).
        //      Isso elimina 100% os casos onde "transaction rodou mas
        //      atualização do cache/tela ficou pelo caminho".
        // ================================================================
        // ----------------------------------------------------------------
        // GARANTIA EXTRA: se o useEffect que preenche as refs ainda não
        // rodou por qualquer motivo (ex: usuário digitou e salvou em 5ms
        // antes do useEffect inicializar), inicializamos as refs AGORA
        // mesmo (antes do cálculo), usando os valores atuais de product
        // que vieram por prop. Assim nunca teremos deltaStock=0 acidental
        // por refs nulas.
        // ----------------------------------------------------------------
        if (originalStockRef.current === null && product?.stock !== undefined) {
          originalStockRef.current = Number(product.stock ?? 0)
        }
        if (originalStockInitialRef.current === null) {
          originalStockInitialRef.current = Number(product.stockInitial ?? product.stock ?? 0)
        }
        if (originalStockMinRef.current === null) {
          originalStockMinRef.current = Number(product.stockMin ?? 0)
        }
        if (!Array.isArray(originalVariationsRef.current) && Array.isArray(product.variationsData)) {
          originalVariationsRef.current = product.variationsData.map(v => ({ ...v }))
        }

        // ----------------------------------------------------------------
        // Recalculamos deltas com garantia que refs estão preenchidas:
        // ----------------------------------------------------------------
        const oStock        = originalStockRef.current
        const oStockInit    = originalStockInitialRef.current
        const oStockMin     = originalStockMinRef.current
        const finalDeltaStock         = (oStock     !== null) ? (finalStock     - Number(oStock))     : 0
        const finalDeltaStockInitial  = (oStockInit !== null) ? (finalStock     - Number(oStockInit)) : 0
        const finalDeltaStockMin      = (oStockMin  !== null) ? (finalStockMin  - Number(oStockMin))  : 0

        // Recalcula variationsDeltas também com as refs agora preenchidas:
        const origVarsForced = Array.isArray(originalVariationsRef.current) ? originalVariationsRef.current : []
        const variationsDeltasForced = []
        if (origVarsForced.length > 0 && hasVars) {
          origVarsForced.forEach((origV, idx) => {
            let match = variationsData[idx]
            if (!match && origV.name) {
              match = variationsData.find(v => (v.name || '') === (origV.name || ''))
            }
            if (!match) return
            const nStock    = finalStock
            const nStockInit = finalStock
            const nStockMin  = finalStockMin
            const ovStock    = Number(origV.stock        ?? oStock     ?? 0)
            const ovStockInit = Number(origV.stockInitial ?? oStockInit ?? 0)
            const ovStockMin  = Number(origV.stockMin     ?? oStockMin  ?? 0)
            variationsDeltasForced.push({
              idx,
              name: origV.name || null,
              stock:         nStock     - ovStock,
              stockInitial:  nStockInit - ovStockInit,
              stockMin:      nStockMin  - ovStockMin,
            })
          })
        }

        let finalPatchFromTx = null
        try {
          const txResult = await editProductManualStockDeltaTransactionally(product.id, {
            stock: finalDeltaStock,
            stockInitial: finalDeltaStockInitial,
            stockMin: finalDeltaStockMin,
            variations: variationsDeltasForced,
          })
          if (txResult && txResult.patch) finalPatchFromTx = txResult.patch
          // NÃO empurrar o patch da transação pro cache em disco: ele carrega
          // precificações antigas e, sem ordem garantida vs. o upsert completo
          // abaixo, poderia pousar depois e ressuscitar o preço velho na tela.
        } catch (txErr) {
          console.warn('[NewProductModal] Transação delta falhou. Usando fallback direto no updateProduct (ainda sim funciona):', txErr)
        }

        // ----------------------------------------------------------------
        // Unifica: se transaction retornou patch, usamos os valores
        // REAIS dela (já somou todos deltas concorrentes do servidor).
        // Se não, usamos o que o usuário digitou localmente.
        // ----------------------------------------------------------------
        const stockToMerge = finalPatchFromTx
          ? {
              stock: Number(finalPatchFromTx.stock ?? finalStock),
              stockInitial: Number(finalPatchFromTx.stockInitial ?? finalStock),
              stockMin: Number(finalPatchFromTx.stockMin ?? finalStockMin),
              // BUG corrigido: finalPatchFromTx.variationsData vem do servidor
              // (preços ANTIGOS, só estoque ajustado). Usá-lo aqui apagava a
              // edição de preço sempre que a transação de estoque rodava.
              // Mantemos as precificações editadas e só aplicamos o estoque final.
              variationsData: hasVars
                ? syncedVariationsData.map(v => ({
                    ...v,
                    stock: Number(finalPatchFromTx.stock ?? finalStock),
                    stockInitial: Number(finalPatchFromTx.stockInitial ?? finalStock),
                    stockMin: Number(finalPatchFromTx.stockMin ?? finalStockMin),
                  }))
                : undefined,
            }
          : {
              stock: finalStock,
              stockInitial: finalStock,
              stockMin: finalStockMin,
              variationsData: hasVars ? syncedVariationsData : undefined,
            }

        // dataWithoutStock: deleta os 4 campos do data base para não ter
        // duplicação (não machuca, mas deixa mais limpo)
        const dataWithoutStock = { ...data }
        delete dataWithoutStock.stock
        delete dataWithoutStock.stockInitial
        delete dataWithoutStock.stockMin
        delete dataWithoutStock.variationsData

        // 🔧 SEMPRE enviamos stockToMerge (estoque FINAIS) no updateProduct.
        //    Mesmo que a transação já tenha salvo os mesmos valores.
        //    Isso é a CAMADA DE GARANTIA DEFINITIVA que "não grava" NUNCA
        //    mais vai acontecer.
        const payloadForUpdate = {
          ...dataWithoutStock,
          ...stockToMerge,
        }
        const updatedProduct = await updateProduct(product.id, payloadForUpdate)
        const mergedFinal = { ...dataWithoutStock, ...stockToMerge, ...updatedProduct, id: product.id }

        // 🔧 LOG DE DEBUG para o usuário apertar F12 → Console e ver se salvou:
        console.log('%c[NewProductModal SALVOU EDIÇÃO ✅]', 'color: #16a34a; font-weight: bold;', {
          productId: product.id,
          nomeDigitado: name,
          digitou_estoque_no_modal: finalStock,
          valor_original_refs: {
            stock: Number(originalStockRef.current ?? null),
            stockInit: Number(originalStockInitialRef.current ?? null),
          },
          delta_calculado_transaction: {
            dStock: finalDeltaStock,
            dStockInit: finalDeltaStockInitial,
          },
          transaction_rodou_e_retornou_patch: !!finalPatchFromTx,
          estoque_no_patch_da_transaction: Number(finalPatchFromTx?.stock ?? null),
          estoque_final_gravado_no_updateProduct: Number(stockToMerge.stock ?? null),
          mergedFinal_estoque_enviado_para_onSuccess_ProductsPage: Number(mergedFinal.stock ?? null),
        })
        if (hasVars) {
          console.log('%c[NewProductModal] Variações (PREÇO 1/PREÇO 2) após unificação:', 'color: #0ea5e9; font-weight: 600;',
            stockToMerge.variationsData?.map?.(v => ({ name: v.name, stock: Number(v.stock ?? 0) })) ?? null
          )
        }

        // syncUnifiedStockAcrossStores: recebe os valores FINAIS (do patch da
        // transaction, não o que o usuário digitou localmente).
        await syncUnifiedStockAcrossStores(mergedFinal, storeId, {
          stock: stockToMerge.stock,
          stockInitial: stockToMerge.stockInitial,
          stockMin: stockToMerge.stockMin,
          variationsData: stockToMerge.variationsData,
        })

        // Atualiza cache em disco NA HORA.
        // Duas etapas para garantir 100% visualização em ProductsPage imediatamente:
        // 1) Patch de estoque (se transação rodou) — garantia extra
        if (patchesForCacheDisk.length > 0 && userIdForCache) {
          applyProductsPatchesToDiskCache(storeId, userIdForCache, patchesForCacheDisk).catch(e => console.warn(e))
        }
        // 2) Upsert do PRODUTO COMPLETO (nome, preço, imagem, categoria, descrição, estoque FINAL etc)
        //    Isso é o principal para edição — pois se usuário só alterou o nome/preço,
        //    o patchesForCacheDisk (passo 1) até pode estar vazio. Sem este passo, a ProductsPage
        //    só mostraria a alteração após 10min/TTL (ou clique no refresh).
        if (userIdForCache) {
          upsertProductsToDiskCache(storeId, userIdForCache, [mergedFinal]).catch(e => console.warn(e))
        }

        if (onSuccess) onSuccess(mergedFinal)

        // Sincronização na edição
        if (syncProducts) {
          try {
            const currentStore = await getStoreById(storeId)
            if (currentStore && currentStore.ownerId) {
              const allStores = await listStoresByOwner(currentStore.ownerId)
              const otherStores = allStores.filter(s => s.id !== storeId)
              
              if (otherStores.length > 0) {
                console.log(`[Sync] Sincronizando atualização para mais ${otherStores.length} lojas...`)
                
                // Preparar dados de Categoria e Fornecedor
                const sourceCategory = categories.find(c => c.id === categoryId)
                let sourceSupplierFull = null
                if (supplier && supplier.trim()) {
                  const cleanSupplier = supplier.trim()
                  sourceSupplierFull = suppliers.find(s => s.name === cleanSupplier)
                  if (!sourceSupplierFull) {
                    sourceSupplierFull = suppliers.find(s => s.name.toLowerCase() === cleanSupplier.toLowerCase())
                  }
                  
                // 3. Se ainda não achou, busca no banco da loja de origem
                  if (!sourceSupplierFull) {
                    try {
                      const supCol = collection(db, 'suppliers')
                      const sourceSupQuery = query(supCol, where('storeId', '==', storeId), where('name', '==', cleanSupplier))
                      const sourceSupSnap = await getDocs(sourceSupQuery)
                      if (!sourceSupSnap.empty) {
                        sourceSupplierFull = sourceSupSnap.docs[0].data()
                      }
                    } catch (e) {
                      console.error('Erro ao buscar fornecedor original para cópia:', e)
                    }
                  }

                  if (!sourceSupplierFull) {
                     sourceSupplierFull = { name: cleanSupplier }
                  }
                }

                const sourceStockData = {
                  stock: Number(finalPatchFromTx?.stock ?? finalStock),
                  stockInitial: Number(finalPatchFromTx?.stockInitial ?? finalStock),
                  stockMin: Number(finalPatchFromTx?.stockMin ?? finalStockMin),
                }

                for (const store of otherStores) {
                  try {
                    // Tentar encontrar o produto correspondente na outra loja
                    const prodCol = collection(db, 'products')
                    
                    // Estratégia de busca: RootID -> Reference -> Name
                    let targetProduct = null

                    // 0. Busca por RootID (Identificador Único Global)
                    if (data.rootId) {
                      console.log(`[Sync] Buscando por rootId "${data.rootId}" na loja ${store.id}`)
                      const qRoot = query(prodCol, where('storeId', '==', store.id), where('rootId', '==', data.rootId))
                      const snapRoot = await getDocs(qRoot)
                      if (!snapRoot.empty) {
                        targetProduct = { id: snapRoot.docs[0].id, ...snapRoot.docs[0].data() }
                        console.log(`[Sync] Produto encontrado por rootId.`)
                      }
                    }
                    
                    // 1. Tenta por Reference Original (se houver)
                    if (!targetProduct && product.reference && product.reference.trim()) {
                      const refToSearch = product.reference.trim()
                      console.log(`[Sync] Buscando por referência original "${refToSearch}" na loja ${store.id}`)
                      const qRef = query(prodCol, where('storeId', '==', store.id), where('reference', '==', refToSearch))
                      const snapRef = await getDocs(qRef)
                      if (!snapRef.empty) targetProduct = { id: snapRef.docs[0].id, ...snapRef.docs[0].data() }
                    }

                    // 2. Se não achou, tenta por Nome Original
                    if (!targetProduct && product.name) {
                      console.log(`[Sync] Buscando por nome original "${product.name}" na loja ${store.id}`)
                      let qName = query(prodCol, where('storeId', '==', store.id), where('name', '==', product.name))
                      let snapName = await getDocs(qName)
                      if (!snapName.empty) {
                        targetProduct = { id: snapName.docs[0].id, ...snapName.docs[0].data() }
                      } else {
                        // Tentativa extra: Nome Trimmed (sem espaços extras nas pontas)
                        const trimmedName = product.name.trim()
                        if (trimmedName !== product.name) {
                            console.log(`[Sync] Buscando por nome trimmed "${trimmedName}" na loja ${store.id}`)
                            qName = query(prodCol, where('storeId', '==', store.id), where('name', '==', trimmedName))
                            snapName = await getDocs(qName)
                            if (!snapName.empty) targetProduct = { id: snapName.docs[0].id, ...snapName.docs[0].data() }
                        }
                      }
                    }

                    // 3. Fallback: Se não achou pelo original, tenta pela referência NOVA
                    // (Útil se o usuário adicionou um código agora e quer vincular a um produto que já tem esse código lá)
                    if (!targetProduct && data.reference && data.reference !== product.reference) {
                       console.log(`[Sync] Buscando por nova referência "${data.reference}" na loja ${store.id}`)
                       const qRefNew = query(prodCol, where('storeId', '==', store.id), where('reference', '==', data.reference))
                       const snapRefNew = await getDocs(qRefNew)
                       if (!snapRefNew.empty) targetProduct = { id: snapRefNew.docs[0].id, ...snapRefNew.docs[0].data() }
                    }

                    if (targetProduct) {
                      console.log(`[Sync] Produto encontrado na loja ${store.id} (ID: ${targetProduct.id}). Atualizando...`)
                      
                      // Resolver Categoria na loja destino
                      let targetCategoryId = null
                      if (sourceCategory) {
                        const catCol = collection(db, 'categories')
                        const catQuery = query(catCol, where('storeId', '==', store.id), where('name', '==', sourceCategory.name))
                        const catSnap = await getDocs(catQuery)
                        if (!catSnap.empty) {
                          targetCategoryId = catSnap.docs[0].id
                        } else {
                          targetCategoryId = await addCategory({ name: sourceCategory.name, active: true }, store.id)
                        }
                      }

                      // Resolver Fornecedor na loja destino
                      if (sourceSupplierFull) {
                         await ensureSupplierInStore(sourceSupplierFull, store.id)
                      }

                      // Preparar dados de update
                      // Preservar estoque original da loja destino
                      const updatePayload = {
                        ...data,
                        createdBy: targetProduct.createdBy || data.createdBy || user?.name || 'Sistema',
                        storeId: store.id,
                        categoryId: targetCategoryId,
                        createdAt: targetProduct.createdAt // Preserva data criação
                      }
                      
                      // Preservar reference (código) original da loja destino, se existir
                      if (targetProduct.reference) {
                        updatePayload.reference = targetProduct.reference
                      }

                      // NÃO escrevemos stock/stockMin/stockInit/variationsData via updateProduct.
                      // 2 casos:
                      //   syncStockTogether = true: aplicar DELTA transacional (mesmo delta que
                      //     usuário aplicou no produto ORIGINAL).
                      //   syncStockTogether = false: manter estoque DESTA loja (não alterar).
                      delete updatePayload.stock
                      delete updatePayload.stockInitial
                      delete updatePayload.stockMin
                      delete updatePayload.variationsData

                      if (syncStockTogether) {
                        // Aplicar DELTA na loja destino também (mesmos deltas do produto fonte).
                        // Se houver concorrência aqui (2 pessoas sync ao mesmo tempo),
                        // a transaction soma corretamente.
                        try {
                          const txRes = await editProductManualStockDeltaTransactionally(targetProduct.id, {
                            stock: deltaStock,
                            stockInitial: deltaStockInitial,
                            stockMin: deltaStockMin,
                            variations: variationsDeltas,
                          })
                          if (txRes && txRes.patch) {
                            Object.assign(updatePayload, {
                              stock: txRes.patch.stock,
                              stockInitial: txRes.patch.stockInitial,
                              stockMin: txRes.patch.stockMin,
                              // preços editados + só estoque do patch (idem loja origem)
                              variationsData: syncedVariationsData.map(v => ({ ...v, stock: Number(txRes.patch.stock ?? v.stock ?? 0), stockInitial: Number(txRes.patch.stockInitial ?? v.stock ?? 0), stockMin: Number(txRes.patch.stockMin ?? v.stockMin ?? 0) })),
                            })
                            patchesForCacheDisk.push({ productId: targetProduct.id, patch: txRes.patch })
                          } else {
                            Object.assign(updatePayload, {
                              stock: sourceStockData.stock,
                              stockInitial: sourceStockData.stockInitial,
                              stockMin: sourceStockData.stockMin,
                              variationsData: buildSyncedVariations(syncedVariationsData, sourceStockData),
                            })
                          }
                        } catch (txErr2) {
                          console.warn('[Sync] Transação destino falhou, fallback absoluto:', txErr2)
                          Object.assign(updatePayload, {
                            stock: sourceStockData.stock,
                            stockInitial: sourceStockData.stockInitial,
                            stockMin: sourceStockData.stockMin,
                            variationsData: buildSyncedVariations(syncedVariationsData, sourceStockData),
                          })
                        }
                      } else {
                        // Não sync estoque: manter como ESTAVA na outra loja (ler do targetProduct).
                        const fallbackVars = Array.isArray(targetProduct.variationsData) ? targetProduct.variationsData : []
                        Object.assign(updatePayload, {
                          stock: Number(targetProduct.stock ?? 0),
                          stockInitial: Number(targetProduct.stockInitial ?? 0),
                          stockMin: Number(targetProduct.stockMin ?? 0),
                          // preços novos, estoque preservado da loja destino
                          variationsData: syncedVariationsData.length > 0
                            ? syncedVariationsData.map((v, idx) => ({
                                ...v,
                                stock: Number(fallbackVars[idx]?.stock ?? targetProduct.stock ?? 0),
                                stockInitial: Number(fallbackVars[idx]?.stockInitial ?? targetProduct.stockInitial ?? 0),
                                stockMin: Number(fallbackVars[idx]?.stockMin ?? targetProduct.stockMin ?? 0),
                              }))
                            : []
                        })
                      }

                      await updateProduct(targetProduct.id, updatePayload)
                      console.log(`[Sync] Produto atualizado na loja ${store.id}`)
                    } else {
                      console.log(`[Sync] Produto correspondente não encontrado na loja ${store.id}. Criando...`)

                      const createPayload = {
                        ...data,
                        variationsData: syncedVariationsData,
                        createdBy: user?.name || 'Sistema',
                        storeId: store.id,
                        categoryId: targetCategoryId
                      }

                      if (createPayload.reference) {
                        createPayload.reference = await getAvailableProductReference(store.id, createPayload.reference)
                      }

                      if (syncStockTogether) {
                        createPayload.stock = sourceStockData.stock
                        createPayload.stockInitial = sourceStockData.stockInitial
                        createPayload.stockMin = sourceStockData.stockMin
                        createPayload.variationsData = buildSyncedVariations(createPayload.variationsData, sourceStockData)
                      } else {
                        createPayload.stock = 0
                        createPayload.stockInitial = 0
                        createPayload.variationsData = buildSyncedVariations(createPayload.variationsData, {
                          stock: 0,
                          stockInitial: 0,
                          stockMin: Number(createPayload.stockMin ?? 0)
                        })
                      }

                      await addProduct(createPayload, store.id)
                      console.log(`[Sync] Produto criado na loja ${store.id}`)
                    }

                  } catch (errLoop) {
                    console.error(`[Sync] Erro ao atualizar loja ${store.id}:`, errLoop)
                  }
                }
              }
            }
          } catch (syncErr) {
            console.error('[Sync] Erro geral na sincronização de edição:', syncErr)
          }
        }

      } else {
        data.createdBy = user?.name || 'Sistema'
        // Produto NOVO = nenhuma concorrência anterior ainda. Valor absoluto normal.
        data.stock         = finalStock
        data.stockInitial  = finalStock
        data.stockMin      = finalStockMin
        data.variationsData = syncedVariationsData
        const result = await addProduct(data, storeId)

        // Atualizar cache em disco: produto novo
        if (userIdForCache) {
          patchesForCacheDisk.push({
            productId: result?.id || null,
            patch: {
              stock: data.stock,
              stockInitial: data.stockInitial,
              stockMin: data.stockMin,
              variationsData: data.variationsData,
            }
          })
          if (patchesForCacheDisk.some(p => p.productId)) {
            applyProductsPatchesToDiskCache(storeId, userIdForCache, patchesForCacheDisk.filter(p => p.productId)).catch(e => console.warn(e))
          }
          // Também insere o produto COMPLETO (nome/preço etc) — para aparecer
          // na ProductsPage sem esperar 10min/TTL.
          if (result?.id) {
            const fullCreated = { ...data, ...result, id: result.id }
            upsertProductsToDiskCache(storeId, userIdForCache, [fullCreated]).catch(e => console.warn(e))
          }
        }
        if (onSuccess) onSuccess(result)

        // Sincronização entre lojas (somente na criação)
        if (syncProducts) {
          try {
            // Obter dados da loja atual para saber o ownerId
            // Se o usuário for owner, user.uid pode ser usado, mas melhor garantir via store
            const currentStore = await getStoreById(storeId)
            if (currentStore && currentStore.ownerId) {
              const allStores = await listStoresByOwner(currentStore.ownerId)
              const otherStores = allStores.filter(s => s.id !== storeId)
              
              if (otherStores.length > 0) {
                console.log(`Sincronizando produto para mais ${otherStores.length} lojas...`)
                const sourceCategory = categories.find(c => c.id === categoryId)

                // Preparar dados do fornecedor original UMA VEZ antes do loop
                let sourceSupplierFull = null
                if (supplier && supplier.trim()) {
                  const cleanSupplier = supplier.trim()
                  // 1. Tenta encontrar na lista local (props)
                  sourceSupplierFull = suppliers.find(s => s.name === cleanSupplier)
                  
                  // 2. Tenta case-insensitive
                  if (!sourceSupplierFull) {
                    sourceSupplierFull = suppliers.find(s => s.name.toLowerCase() === cleanSupplier.toLowerCase())
                  }

                  // 3. Se ainda não achou, busca no banco da loja de origem
                  if (!sourceSupplierFull) {
                    try {
                      const supCol = collection(db, 'suppliers')
                      const sourceSupQuery = query(supCol, where('storeId', '==', storeId), where('name', '==', cleanSupplier))
                      const sourceSupSnap = await getDocs(sourceSupQuery)
                      if (!sourceSupSnap.empty) {
                        sourceSupplierFull = sourceSupSnap.docs[0].data()
                      }
                    } catch (e) {
                      console.error('Erro ao buscar fornecedor original para cópia:', e)
                    }
                  }

                  // Fallback apenas com o nome se realmente não encontrar nada
                  if (!sourceSupplierFull) {
                    sourceSupplierFull = { name: cleanSupplier }
                  }
                }

                const sourceStockData = {
                  stock: Number(data.stock ?? 0),
                  stockInitial: Number(data.stockInitial ?? 0),
                  stockMin: Number(data.stockMin ?? 0)
                }

                const syncData = {
                  ...data,
                  // Campos específicos para sincronização simplificada
                  storeId: null, // Será setado no loop
                  stock: syncStockTogether ? sourceStockData.stock : 0,
                  stockInitial: syncStockTogether ? sourceStockData.stockInitial : 0,
                  // Mantemos stockMin, preços, variações e outros dados "idênticos"
                  // Apenas zeramos o estoque físico atual
                  
                  // Limpar referências que podem não existir em outras lojas (serão recalculadas)
                  categoryId: null, 
                }

                syncData.variationsData = buildSyncedVariations(syncData.variationsData, syncStockTogether
                  ? sourceStockData
                  : { stock: 0, stockInitial: 0, stockMin: Number(syncData.stockMin ?? 0) })

                for (const store of otherStores) {
                  let targetCategoryId = null
                  
                  // Verificar e criar categoria se necessário
                  if (sourceCategory) {
                    try {
                      const catCol = collection(db, 'categories')
                      const catQuery = query(catCol, where('storeId', '==', store.id), where('name', '==', sourceCategory.name))
                      const catSnap = await getDocs(catQuery)
                      
                      if (!catSnap.empty) {
                        targetCategoryId = catSnap.docs[0].id
                      } else {
                        // Criar categoria na loja de destino
                        targetCategoryId = await addCategory({ 
                          name: sourceCategory.name, 
                          active: sourceCategory.active ?? true 
                        }, store.id)
                      }
                    } catch (catErr) {
                      console.error(`Erro ao sincronizar categoria para loja ${store.id}:`, catErr)
                    }
                  }

                  // Verificar e criar fornecedor se necessário
                  if (sourceSupplierFull) {
                    await ensureSupplierInStore(sourceSupplierFull, store.id)
                  }

                  const payload = { 
                    ...syncData, 
                    storeId: store.id,
                    categoryId: targetCategoryId
                  }
                  if (payload.reference) {
                    payload.reference = await getAvailableProductReference(store.id, payload.reference)
                  }
                  await addProduct(payload, store.id)
                }
              }
            }
          } catch (syncErr) {
            console.error('Erro na sincronização de produtos:', syncErr)
            // Não impede o fluxo principal, apenas loga erro
          }
        }
      }
      close()
    }catch(err){
      console.error(err)
      const code = err?.code || 'unknown'
      const msg = err?.message || 'Sem detalhes.'
      setError(`Erro ao salvar: ${code}. ${msg}`)
    }finally{
      setSaving(false)
    }
  }


  return (
    <div className="fixed inset-0 bg-black/30 flex items-center justify-center z-50">
      <div className="bg-white dark:bg-gray-800 rounded-lg shadow-lg w-[980px] max-w-[98vw] max-h-[95vh] overflow-hidden flex flex-col">
        <div className="flex items-center justify-between p-4 border-b dark:border-gray-700">
          <h3 className="font-semibold text-lg dark:text-white">{isEdit ? 'Editar produto' : 'Novo produto'}</h3>
          <button onClick={close} className="text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200">✕</button>
        </div>
        <div className="px-4 pt-3 border-b dark:border-gray-700 flex items-center gap-6 text-sm">
          <button onClick={()=>setTab('cadastro')} className={`pb-2 ${tab==='cadastro' ? 'text-green-600 border-b-2 border-green-600 dark:text-green-400 dark:border-green-400 font-semibold' : 'text-gray-600 dark:text-gray-400'}`}>Cadastro</button>
          <button onClick={()=>setTab('estoque')} className={`pb-2 ${tab==='estoque' ? 'text-green-600 border-b-2 border-green-600 dark:text-green-400 dark:border-green-400 font-semibold' : 'text-gray-600 dark:text-gray-400'}`}>Estoque</button>
        </div>
        <form onSubmit={handleSubmit} className="flex-1 flex flex-col min-h-0">
          <div className="p-4 flex-1 min-h-0 overflow-y-auto space-y-4 pr-1">
          {error && <div className="text-sm text-red-600 dark:text-red-400">{error}</div>}

{tab==='cadastro' ? (
  <>
    <div>
      <div className="font-semibold mb-2 dark:text-white">Dados do produto</div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="md:col-span-2 order-2 md:order-none">
          <input value={name} onChange={e=>setName(e.target.value)} className="w-full border dark:border-gray-600 rounded px-3 py-2 text-sm dark:bg-gray-700 dark:text-white" placeholder="Nome do produto" />
          <div className="mt-3 grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-gray-600 dark:text-gray-300">Categoria</label>
              <button type="button" onClick={()=>setCatSelectOpen(true)} className="mt-1 w-full border dark:border-gray-600 rounded px-3 py-2 text-sm text-left dark:bg-gray-700 dark:text-white">
                {categories.find(c=>c.id===categoryId)?.name || 'Selecionar categoria'}
              </button>
            </div>
            <div>
              <label className="text-xs text-gray-600 dark:text-gray-300">Fornecedor</label>
              <button type="button" onClick={()=>setSupSelectOpen(true)} className="mt-1 w-full border dark:border-gray-600 rounded px-3 py-2 text-sm text-left dark:bg-gray-700 dark:text-white">
                {supplier || 'Selecionar fornecedor'}
              </button>
            </div>
          </div>
          <div className="mt-3">
            <div className="grid grid-cols-2 gap-3 w-full md:flex md:flex-wrap md:items-center md:gap-6">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs md:text-sm dark:text-gray-300">Smartphone</span>
                <button type="button" onClick={()=>setIsSmartphone(v=>!v)} className={`relative inline-flex h-4 w-8 md:h-5 md:w-9 items-center rounded-full ${isSmartphone ? 'bg-green-500' : 'bg-gray-300 dark:bg-gray-600'}`}>
                  <span className={`inline-block h-3 w-3 md:h-4 md:w-4 transform rounded-full bg-white transition ${isSmartphone ? 'translate-x-4' : 'translate-x-1'}`}></span>
                </button>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs md:text-sm dark:text-gray-300">Peças</span>
                <button type="button" onClick={()=>setIsParts(v=>!v)} className={`relative inline-flex h-4 w-8 md:h-5 md:w-9 items-center rounded-full ${isParts ? 'bg-green-500' : 'bg-gray-300 dark:bg-gray-600'}`}>
                  <span className={`inline-block h-3 w-3 md:h-4 md:w-4 transform rounded-full bg-white transition ${isParts ? 'translate-x-4' : 'translate-x-1'}`}></span>
                </button>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs md:text-sm dark:text-gray-300">Acessórios</span>
                <button type="button" onClick={()=>setIsAccessories(v=>!v)} className={`relative inline-flex h-4 w-8 md:h-5 md:w-9 items-center rounded-full ${isAccessories ? 'bg-green-500' : 'bg-gray-300 dark:bg-gray-600'}`}>
                  <span className={`inline-block h-3 w-3 md:h-4 md:w-4 transform rounded-full bg-white transition ${isAccessories ? 'translate-x-4' : 'translate-x-1'}`}></span>
                </button>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs md:text-sm dark:text-gray-300">Diversos</span>
                <button type="button" onClick={()=>setIsSundries(v=>!v)} className={`relative inline-flex h-4 w-8 md:h-5 md:w-9 items-center rounded-full ${isSundries ? 'bg-green-500' : 'bg-gray-300 dark:bg-gray-600'}`}>
                  <span className={`inline-block h-3 w-3 md:h-4 md:w-4 transform rounded-full bg-white transition ${isSundries ? 'translate-x-4' : 'translate-x-1'}`}></span>
                </button>
              </div>
            </div>
            {(isSmartphone || isParts || isAccessories || isSundries) && (
              <div className="mt-3 space-y-3">
                {isSmartphone && (
                  <>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <div>
                        <label className="text-xs text-gray-600 dark:text-gray-300">Marca do celular</label>
                        <input value={phoneBrand} onChange={e=>setPhoneBrand(e.target.value)} className="mt-1 w-full border dark:border-gray-600 rounded px-3 py-2 text-sm dark:bg-gray-700 dark:text-white" placeholder="Ex.: Samsung" />
                      </div>
                      <div>
                        <label className="text-xs text-gray-600 dark:text-gray-300">Cor</label>
                        <input value={phoneColor} onChange={e=>setPhoneColor(e.target.value)} className="mt-1 w-full border dark:border-gray-600 rounded px-3 py-2 text-sm dark:bg-gray-700 dark:text-white" placeholder="Ex.: Preto" />
                      </div>
                      <div>
                        <label className="text-xs text-gray-600 dark:text-gray-300">Número de série</label>
                        <input value={serialNumber} onChange={e=>setSerialNumber(e.target.value)} className="mt-1 w-full border dark:border-gray-600 rounded px-3 py-2 text-sm dark:bg-gray-700 dark:text-white" />
                      </div>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="text-xs text-gray-600 dark:text-gray-300">IMEI 1</label>
                        <input value={imei1} onChange={e=>setImei1(e.target.value)} className="mt-1 w-full border dark:border-gray-600 rounded px-3 py-2 text-sm dark:bg-gray-700 dark:text-white" />
                      </div>
                      <div>
                        <label className="text-xs text-gray-600 dark:text-gray-300">IMEI 2</label>
                        <input value={imei2} onChange={e=>setImei2(e.target.value)} className="mt-1 w-full border dark:border-gray-600 rounded px-3 py-2 text-sm dark:bg-gray-700 dark:text-white" />
                      </div>
                    </div>
                  </>
                )}
                <div>
                  <div className="text-xs text-gray-600 dark:text-gray-300 mb-1">Condição</div>
                  <div className="flex items-center gap-4 text-sm dark:text-gray-300">
                    <label className="flex items-center gap-2">
                      <input type="radio" name="condicao" checked={condition==='novo'} onChange={()=>setCondition('novo')} className="dark:bg-gray-700 dark:border-gray-600" />
                      <span>Novo</span>
                    </label>
                    <label className="flex items-center gap-2">
                      <input type="radio" name="condicao" checked={condition==='vitrine'} onChange={()=>setCondition('vitrine')} className="dark:bg-gray-700 dark:border-gray-600" />
                      <span>Vitrine</span>
                    </label>
                    <label className="flex items-center gap-2">
                      <input type="radio" name="condicao" checked={condition==='usado'} onChange={()=>setCondition('usado')} className="dark:bg-gray-700 dark:border-gray-600" />
                      <span>Usado</span>
                    </label>
                  </div>
                </div>
                <div>
                  <div className="text-xs text-gray-600 dark:text-gray-300 mb-1">Garantia</div>
                  <div className="flex items-center gap-4 flex-wrap text-sm dark:text-gray-300">
                    <label className="flex items-center gap-2">
                      <input
                        type="radio"
                        name="garantia"
                        checked={!warrantyCoversSup && warrantyMonths===3}
                        onChange={()=>{ setWarrantyMonths(3); setWarrantyCoversSup(false); }}
                        className="dark:bg-gray-700 dark:border-gray-600"
                      />
                      <span>3m</span>
                    </label>
                    <label className="flex items-center gap-2">
                      <input
                        type="radio"
                        name="garantia"
                        checked={!warrantyCoversSup && warrantyMonths===6}
                        onChange={()=>{ setWarrantyMonths(6); setWarrantyCoversSup(false); }}
                        className="dark:bg-gray-700 dark:border-gray-600"
                      />
                      <span>6m</span>
                    </label>
                    <label className="flex items-center gap-2">
                      <input
                        type="radio"
                        name="garantia"
                        checked={!warrantyCoversSup && warrantyMonths===12}
                        onChange={()=>{ setWarrantyMonths(12); setWarrantyCoversSup(false); }}
                        className="dark:bg-gray-700 dark:border-gray-600"
                      />
                      <span>12m</span>
                    </label>
                    <label className="flex items-center gap-2 ml-2">
                      <input
                        type="radio"
                        name="garantia"
                        checked={!!warrantyCoversSup}
                        onChange={()=>{ setWarrantyCoversSup(true); setWarrantyMonths(null); }}
                        className="dark:bg-gray-700 dark:border-gray-600"
                      />
                      <span>Cobre riscos sup</span>
                    </label>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
        <div className="order-first md:order-none">
          <div className="w-full h-40 border-2 border-dashed border-gray-300 dark:border-gray-600 rounded-lg flex items-center justify-center overflow-hidden bg-gray-50 dark:bg-gray-800 relative">
            {uploading ? (
              <div className="flex flex-col items-center">
                <div className="w-6 h-6 border-2 border-green-500 border-t-transparent rounded-full animate-spin mb-2"></div>
                <span className="text-xs text-gray-500 dark:text-gray-400">Enviando...</span>
              </div>
            ) : imageUrl ? (
                <img src={imageUrl} alt="Preview" className="w-full h-full object-contain" />
            ) : (
                <span className="text-gray-400 dark:text-gray-500 text-xs text-center p-2">Clique para adicionar imagem</span>
            )}
             <input 
                type="file" 
                accept="image/*"
                onChange={handleImageChange} 
                disabled={uploading}
                className="absolute inset-0 opacity-0 cursor-pointer disabled:cursor-not-allowed"
            />
          </div>
          {imageUrl && (
            <button 
              type="button" 
              onClick={(e) => { e.preventDefault(); setImageUrl(''); setImageFile(null); }}
              className="mt-2 text-xs text-red-500 hover:text-red-700 underline w-full text-center"
            >
              Remover imagem
            </button>
          )}
        </div>
      </div>
    </div>

    <div className="space-y-4">
      <div className={`${variationsData.length >= 2 ? 'hidden' : ''}`}>
        <div className="font-semibold mb-2">Preço</div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            {canViewCost && (
              <>
                <label className="text-xs text-gray-600">Custo</label>
                <input type="number" step="0.01" value={cost} onChange={e=>setCost(e.target.value)} className="mt-1 w-full border rounded px-3 py-2 text-sm" />
              </>
            )}
          </div>
          <div>
            <label className="text-xs text-gray-600">Preço de venda</label>
            <input type="number" step="0.01" value={salePrice} onChange={e=>setSalePrice(e.target.value)} className="mt-1 w-full border rounded px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="text-xs text-gray-600">Preço promocional</label>
            <input type="number" step="0.01" value={promoPrice} onChange={e=>setPromoPrice(e.target.value)} className="mt-1 w-full border rounded px-3 py-2 text-sm" />
          </div>
        </div>
        <div className="mt-2">
          {canViewCost && (
            <button type="button" onClick={()=>{ const c=parseFloat(cost)||0; const com=parseFloat(commissionPercent)||0; const r=c*(1+(com/100)); setSalePrice(String(r.toFixed(2))); }} className="text-xs text-green-700">Calcular preço de venda</button>
          )}
        </div>
      </div>

      <div className="font-semibold mb-2">Código e estoque</div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label className="text-xs text-gray-600">Código do produto</label>
          <input value={reference} onChange={e=>setReference(e.target.value)} className="mt-1 w-full border dark:border-gray-600 rounded px-3 py-2 text-sm dark:bg-gray-700 dark:text-white" placeholder="Automático se vazio" />
        </div>
        <div>
          <label className="text-xs text-gray-600">Validade</label>
          <input type="date" value={validityDate} onChange={e=>setValidityDate(e.target.value)} className="mt-1 w-full border dark:border-gray-600 rounded px-3 py-2 text-sm dark:bg-gray-700 dark:text-white" />
        </div>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div>
          <label className="text-xs text-gray-600">Estoque inicial</label>
          <input type="number" value={stock} onChange={e=>setStock(e.target.value)} className="mt-1 w-full border rounded px-3 py-2 text-sm" />
        </div>
        <div>
          <label className="text-xs text-gray-600">Estoque mínimo (alerta)</label>
          <input type="number" value={stockMin} onChange={e=>setStockMin(e.target.value)} className="mt-1 w-full border rounded px-3 py-2 text-sm" />
        </div>
        <div className="flex items-end">
          <label className="flex items-center gap-2 text-sm mt-1">
            <span>Cadastro Ativo</span>
            <button type="button" onClick={()=>setActive(v=>!v)} className={`relative inline-flex h-5 w-9 items-center rounded-full ${active ? 'bg-green-500' : 'bg-gray-300'}`}>
              <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${active ? 'translate-x-4' : 'translate-x-1'}`}></span>
            </button>
          </label>
        </div>
      </div>
      <div className="flex flex-col md:flex-row gap-4 md:gap-8 text-sm pb-4">
        <div className="flex items-center gap-2">
          <span>Controlar estoque</span>
          <button type="button" onClick={()=>setControlStock(v=>!v)} className={`relative inline-flex h-5 w-9 items-center rounded-full ${controlStock ? 'bg-green-500' : 'bg-gray-300'}`}>
            <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${controlStock ? 'translate-x-4' : 'translate-x-1'}`}></span>
          </button>
        </div>
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <span>Exibir no catálogo</span>
            <button
              type="button"
              onClick={()=>setShowInCatalog(v=>!v)}
              className={`relative inline-flex h-5 w-9 items-center rounded-full ${showInCatalog ? 'bg-green-500' : 'bg-gray-300'}`}
            >
              <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${showInCatalog ? 'translate-x-4' : 'translate-x-1'}`}></span>
            </button>
          </div>
          {showInCatalog && (
            <button
              type="button"
              onClick={() => {
                const names = (variationsData && variationsData.length ? variationsData : []).map((v, idx) => (v.name || `Precificação ${idx+1}`))
                const base = (catalogVisibleVariationNames && catalogVisibleVariationNames.length) ? catalogVisibleVariationNames : names
                const filtered = base.filter(n => names.includes(n))
                setCatalogConfigSelection(filtered)
                setCatalogConfigOpen(true)
              }}
              className="self-start text-xs text-green-700 hover:text-green-900 underline mt-0.5"
            >
              Configurações
            </button>
          )}
        </div>
        <div className="flex items-center gap-2">
          <span>Destacar produto</span>
          <button type="button" onClick={()=>setFeatured(v=>!v)} className={`relative inline-flex h-5 w-9 items-center rounded-full ${featured ? 'bg-green-500' : 'bg-gray-300'}`}>
            <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${featured ? 'translate-x-4' : 'translate-x-1'}`}></span>
          </button>
        </div>
      </div>
    </div>

    <div>
      <div className="flex items-center gap-4 mb-3">
        <span className="text-sm font-medium text-gray-700 dark:text-gray-300">Precificações:</span>
        {pricingConfig.groups && pricingConfig.groups.length > 0 ? (
          <div className="flex items-center bg-gray-100 dark:bg-gray-700 rounded-lg p-1 border dark:border-gray-600">
            {pricingConfig.groups.map((g, idx) => (
              <button
                key={g.key || idx}
                type="button"
                onClick={() => { 
                  setActivePricingGroupIdx(idx)
                  setVariationsData(generateFromLabels(g.labels || [], variationsData))
                }}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${activePricingGroupIdx === idx ? 'bg-white text-green-700 shadow-sm border border-gray-200 dark:bg-gray-800 dark:text-green-400 dark:border-gray-600' : 'text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200'}`}
              >
                {g.key || `P${idx+1}`}
              </button>
            ))}
          </div>
        ) : (
          <div className="flex items-center bg-gray-100 dark:bg-gray-700 rounded-lg p-1 border dark:border-gray-600">
            <button 
              type="button" 
              onClick={() => { setVariationMode('4P'); setVariationsData(generateVariations('4P', variationsData)); }}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${variationMode === '4P' ? 'bg-white text-green-700 shadow-sm border border-gray-200 dark:bg-gray-800 dark:text-green-400 dark:border-gray-600' : 'text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200'}`}
            >
              P1
            </button>
            <button 
              type="button" 
              onClick={() => { setVariationMode('5P'); setVariationsData(generateVariations('5P', variationsData)); }}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${variationMode === '5P' ? 'bg-white text-green-700 shadow-sm border border-gray-200 dark:bg-gray-800 dark:text-green-400 dark:border-gray-600' : 'text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200'}`}
            >
              P2
            </button>
          </div>
        )}
      </div>
      <div className="flex items-center justify-between mb-2">
        <div className="font-semibold dark:text-white">Precificações</div>
        <button type="button" onClick={()=> setVarModalOpen(true)} className="px-3 py-2 border dark:border-gray-600 rounded text-sm dark:text-gray-300 dark:hover:bg-gray-700">Gerenciar precificações</button>
      </div>
      {/* Mobile list */}
      <div className="md:hidden">
        <div className="text-xs text-gray-600 dark:text-gray-400">{variationsData.length} precificações</div>
        <div className="mt-2 border dark:border-gray-600 rounded overflow-hidden">
          {variationsData.map((v, idx) => (
            <div key={idx} className="px-3 py-3 border-b dark:border-gray-700 last:border-0">
              <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-start gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium leading-tight truncate dark:text-white" title={v.name}>{v.name || '-'}</div>
                  <div className="mt-1 text-xs text-gray-600 dark:text-gray-400">
                    <span>Estoque: <span className={getStockTextColorClass(v.stock, v.stockMin, { light: true })}>{v.stock ?? 0}</span></span>
                  </div>
                </div>
                <div className="text-xs text-gray-500 dark:text-gray-400 pt-[1px] max-w-[6rem] truncate">{(reference || '').trim() ? reference : ''}</div>
                <div className="text-right">
                  <div className="text-base font-semibold leading-tight dark:text-white">{((v.promoPrice ?? v.salePrice) ?? 0).toLocaleString('pt-BR', {style:'currency', currency:'BRL'})}</div>
                  {canViewCost && <div className="text-xs text-gray-600 dark:text-gray-400">Custo: {(v.cost ?? 0).toLocaleString('pt-BR', {style:'currency', currency:'BRL'})}</div>}
                </div>
              </div>
            </div>
          ))}
          {variationsData.length === 0 && (
            <div className="px-3 py-6 text-sm text-gray-500 dark:text-gray-400">Nenhuma variação adicionada ainda.</div>
          )}
        </div>
      </div>

      {/* Desktop table */}
      <div className="hidden md:block">
        <div className="text-xs text-gray-600 dark:text-gray-400">{variationsData.length} precificações</div>
        <div className="mt-2 border dark:border-gray-600 rounded overflow-hidden">
          <div className={`grid px-3 py-2 text-xs text-gray-500 dark:text-gray-400 border-b dark:border-gray-700 bg-gray-50 dark:bg-gray-900 ${canViewCost ? 'grid-cols-[2fr_1fr_1fr_1fr_1fr]' : 'grid-cols-[2fr_1fr_1fr_1fr]'}`}>
            <div>Nome</div>
            {canViewCost && <div className="text-right">Custo</div>}
            <div className="text-right">Preço</div>
            <div className="text-right">Estoque Min.</div>
            <div className="text-right">Estoque</div>
          </div>
          {variationsData.map((v, idx) => (
            <div key={idx} className={`grid px-3 py-2 border-b dark:border-gray-700 last:border-0 text-sm ${canViewCost ? 'grid-cols-[2fr_1fr_1fr_1fr_1fr]' : 'grid-cols-[2fr_1fr_1fr_1fr]'}`}>
              <div className="truncate dark:text-white" title={v.name}>{v.name || '-'}</div>
              {canViewCost && <div className="text-right dark:text-gray-300">{(v.cost ?? 0).toLocaleString('pt-BR', {style:'currency', currency:'BRL'})}</div>}
              <div className="text-right dark:text-gray-300">{(v.salePrice ?? 0).toLocaleString('pt-BR', {style:'currency', currency:'BRL'})}</div>
              <div className="text-right dark:text-gray-300">{v.stockMin ?? 0}</div>
              <div className={`text-right ${(v.stock ?? 0) > 0 ? 'dark:text-gray-300' : 'text-red-600 dark:text-red-400'}`}>{v.stock ?? 0}</div>
            </div>
          ))}
          {variationsData.length === 0 && (
            <div className="px-3 py-6 text-sm text-gray-500 dark:text-gray-400">Nenhuma variação adicionada ainda.</div>
          )}
        </div>
      </div>

      <div className="font-semibold mb-2 dark:text-white">Dados adicionais</div>
      <textarea value={description} onChange={e=>setDescription(e.target.value)} className="w-full border dark:border-gray-600 rounded px-3 py-2 text-sm dark:bg-gray-700 dark:text-white" placeholder="Descrição do produto" rows={3} />
      <div className="mt-3 grid grid-cols-1 md:grid-cols-4 gap-4">
        <div>
          <label className="text-xs text-gray-600 dark:text-gray-300">Código</label>
          <input value={reference} onChange={e=>setReference(e.target.value)} className="mt-1 w-full border dark:border-gray-600 rounded px-3 py-2 text-sm dark:bg-gray-700 dark:text-white" />
        </div>
        <div>
          <label className="text-xs text-gray-600 dark:text-gray-300">Comissão (%)</label>
          <input type="number" step="0.01" value={commissionPercent} onChange={e=>setCommissionPercent(e.target.value)} className="mt-1 w-full border dark:border-gray-600 rounded px-3 py-2 text-sm dark:bg-gray-700 dark:text-white" />
        </div>
        <div>
          <label className="text-xs text-gray-600 dark:text-gray-300">Unidade de venda</label>
          <select value={unit} onChange={e=>setUnit(e.target.value)} className="mt-1 w-full border dark:border-gray-600 rounded px-3 py-2 text-sm dark:bg-gray-700 dark:text-white">
            <option>Unidade</option>
            <option>Caixa</option>
            <option>Pacote</option>
            <option>Metro</option>
          </select>
        </div>
        <div className="flex items-end">
          {/* Switch: Permite vender fracionado */}
          <div className="flex items-center gap-2 text-sm dark:text-gray-300">
            <span>Permite vender fracionado</span>
            <button type="button" onClick={()=>setAllowFraction(v=>!v)} className={`relative inline-flex h-5 w-9 items-center rounded-full ${allowFraction ? 'bg-green-500' : 'bg-gray-300 dark:bg-gray-600'}`}>
              <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${allowFraction ? 'translate-x-4' : 'translate-x-1'}`}></span>
            </button>
          </div>
        </div>
      </div>
      <div className="mt-3">
        <label className="text-xs text-gray-600 dark:text-gray-300">Observações internas</label>
        <textarea value={notes} onChange={e=>setNotes(e.target.value)} className="mt-1 w-full border dark:border-gray-600 rounded px-3 py-2 text-sm dark:bg-gray-700 dark:text-white" rows={2} />
      </div>
      <div className="mt-3">
        <div className="font-semibold mb-2 dark:text-white">Dados Fiscais</div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="text-xs text-gray-600 dark:text-gray-300">Origem da mercadoria</label>
            <select value={origin} onChange={e=>setOrigin(e.target.value)} className="mt-1 w-full border dark:border-gray-600 rounded px-3 py-2 text-sm dark:bg-gray-700 dark:text-white">
              <option value="">Selecionar...</option>
              <option value="0">0 - Nacional, exceto as indicadas nos códigos 3, 4, 5 e 8;</option>
              <option value="1">1 - Estrangeira - Importação direta, exceto a indicada no código 6;</option>
              <option value="2">2 - Estrangeira - Adquirida no mercado interno, exceto a indicada no código 7;</option>
              <option value="3">3 - Nacional, mercadoria ou bem com Conteúdo de Importação &gt; 40% e ≤ 70%;</option>
              <option value="4">4 - Nacional, produção feita conforme Processos Produtivos Básicos (PPB);</option>
              <option value="5">5 - Nacional, mercadoria ou bem com Conteúdo de Importação ≤ 40%;</option>
              <option value="6">6 - Estrangeira - Importação direta, sem similar nacional, lista CAMEX; gás natural;</option>
              <option value="7">7 - Estrangeira - Adquirida no mercado interno, sem similar nacional, lista CAMEX; gás natural;</option>
              <option value="8">8 - Nacional, mercadoria ou bem com Conteúdo de Importação &gt; 70%;</option>
            </select>
          </div>
          <div>
            <label className="text-xs text-gray-600 dark:text-gray-300">NCM</label>
            <input value={ncm} onChange={e=>setNcm(e.target.value)} className="mt-1 w-full border dark:border-gray-600 rounded px-3 py-2 text-sm dark:bg-gray-700 dark:text-white" />
          </div>
          <div>
            <label className="text-xs text-gray-600 dark:text-gray-300">CEST</label>
            <input value={cest} onChange={e=>setCest(e.target.value)} className="mt-1 w-full border dark:border-gray-600 rounded px-3 py-2 text-sm dark:bg-gray-700 dark:text-white" />
          </div>
        </div>
      </div>
    </div>
  </>
) : (
  <>
    <div className="font-semibold mb-2 dark:text-white">Estoque</div>
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      <div>
        <label className="text-xs text-gray-600 dark:text-gray-300">Estoque inicial</label>
        <input type="number" value={stock} onChange={e=>setStock(e.target.value)} className="mt-1 w-full border dark:border-gray-600 rounded px-3 py-2 text-sm dark:bg-gray-700 dark:text-white" />
      </div>
      <div>
        <label className="text-xs text-gray-600 dark:text-gray-300">Estoque mínimo (alerta)</label>
        <input type="number" value={stockMin} onChange={e=>setStockMin(e.target.value)} className="mt-1 w-full border dark:border-gray-600 rounded px-3 py-2 text-sm dark:bg-gray-700 dark:text-white" />
      </div>
    </div>
      <div className="mt-3 flex flex-col gap-3 text-sm dark:text-gray-300">
      <div className="flex items-center gap-2">
        <span>Controlar estoque</span>
        <button type="button" onClick={()=>setControlStock(v=>!v)} className={`relative inline-flex h-5 w-9 items-center rounded-full ${controlStock ? 'bg-green-500' : 'bg-gray-300 dark:bg-gray-600'}`}>
          <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${controlStock ? 'translate-x-4' : 'translate-x-1'}`}></span>
        </button>
      </div>
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <span>Exibir no catálogo</span>
          <button type="button" onClick={()=>setShowInCatalog(v=>!v)} className={`relative inline-flex h-5 w-9 items-center rounded-full ${showInCatalog ? 'bg-green-500' : 'bg-gray-300 dark:bg-gray-600'}`}>
            <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${showInCatalog ? 'translate-x-4' : 'translate-x-1'}`}></span>
          </button>
        </div>
        {showInCatalog && (
          <button
            type="button"
            onClick={() => {
              const names = (variationsData && variationsData.length ? variationsData : []).map((v, idx) => (v.name || `Precificação ${idx+1}`))
              const base = (catalogVisibleVariationNames && catalogVisibleVariationNames.length) ? catalogVisibleVariationNames : []
              const filtered = base.filter(n => names.includes(n))
              setCatalogConfigSelection(filtered)
              setCatalogConfigOpen(true)
            }}
            className="self-start text-xs text-green-400 hover:text-green-200 underline mt-0.5"
          >
            Configurações
          </button>
        )}
      </div>
    </div>
  </>
)}
</div>

<div className="border-t dark:border-gray-700 px-4 md:px-6 py-3 bg-white dark:bg-gray-800 shrink-0">
  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
    <div className="flex items-center justify-between gap-3">
      <span className="text-xs md:text-sm dark:text-gray-300">Cadastro Ativo</span>
      <button type="button" onClick={()=>setActive(v=>!v)} className={`relative inline-flex h-4 w-8 md:h-5 md:w-9 items-center rounded-full ${active ? 'bg-green-500' : 'bg-gray-300 dark:bg-gray-600'}`}>
        <span className={`inline-block h-3 w-3 md:h-4 md:w-4 transform rounded-full bg-white transition ${active ? 'translate-x-4' : 'translate-x-1'}`}></span>
      </button>
    </div>
    
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs md:text-sm dark:text-gray-300">Exibir no catálogo</span>
        <button type="button" onClick={()=>setShowInCatalog(v=>!v)} className={`relative inline-flex h-4 w-8 md:h-5 md:w-9 items-center rounded-full ${showInCatalog ? 'bg-green-500' : 'bg-gray-300 dark:bg-gray-600'}`}>
          <span className={`inline-block h-3 w-3 md:h-4 md:w-4 transform rounded-full bg-white transition ${showInCatalog ? 'translate-x-4' : 'translate-x-1'}`}></span>
        </button>
      </div>
      {showInCatalog && (
        <button
          type="button"
          onClick={() => {
            const names = (variationsData && variationsData.length ? variationsData : []).map((v, idx) => (v.name || `Precificação ${idx+1}`))
            const base = (catalogVisibleVariationNames && catalogVisibleVariationNames.length) ? catalogVisibleVariationNames : []
            const filtered = base.filter(n => names.includes(n))
            setCatalogConfigSelection(filtered)
            setCatalogConfigOpen(true)
          }}
          className="self-start text-xs text-green-600 dark:text-green-400 hover:text-green-800 dark:hover:text-green-200 underline"
        >
          Configurações
        </button>
      )}
    </div>
    
    <div className="flex items-center justify-between gap-3">
      <span className="text-xs md:text-sm dark:text-gray-300">Destacar Produto</span>
      <button type="button" onClick={()=>setFeatured(v=>!v)} className={`relative inline-flex h-4 w-8 md:h-5 md:w-9 items-center rounded-full ${featured ? 'bg-green-500' : 'bg-gray-300 dark:bg-gray-600'}`}>
        <span className={`inline-block h-3 w-3 md:h-4 md:w-4 transform rounded-full bg-white transition ${featured ? 'translate-x-4' : 'translate-x-1'}`}></span>
      </button>
    </div>
  </div>

  <div className="mt-3 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-3">
    <button type="button" onClick={close} className="w-full sm:w-auto px-3 py-2 border dark:border-gray-600 rounded text-sm dark:text-gray-300 dark:hover:bg-gray-700">Cancelar</button>
    <button disabled={saving} type="submit" className="w-full sm:w-auto px-3 py-2 rounded text-sm bg-green-600 text-white disabled:opacity-60 inline-flex items-center justify-center gap-2">{saving && <SaveSpinner />}{saving ? 'Salvando...' : 'Confirmar'}</button>
  </div>
</div>
        </form>
        {catalogConfigOpen && (
          <div className="fixed inset-0 z-[75] bg-black/40 flex items-center justify-center">
            <div className="bg-white dark:bg-gray-800 rounded-lg shadow-lg w-[720px] max-w-[95vw]">
              <div className="flex items-center justify-between px-5 py-3 border-b dark:border-gray-700">
                <div className="text-sm font-semibold text-gray-800 dark:text-gray-100">
                  Configurar como as precificações aparecem no catálogo
                </div>
                <button
                  type="button"
                  onClick={() => setCatalogConfigOpen(false)}
                  className="text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
                >
                  ✕
                </button>
              </div>
              <div className="px-5 py-4 max-h-[70vh] overflow-y-auto text-sm">
                {(!variationsData || variationsData.length === 0) && (
                  <div className="text-xs text-gray-600 dark:text-gray-300">
                    Nenhuma precificação cadastrada para este produto.
                  </div>
                )}
                {variationsData && variationsData.length > 0 && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-[1.6fr_1.6fr_auto] gap-3 text-[11px] font-medium text-gray-500 dark:text-gray-400 mb-1 px-1">
                      <div>Nome da precificação</div>
                      <div>Nome que será exibido no catálogo</div>
                      <div className="text-center">Mostrar no catálogo</div>
                    </div>
                    {variationsData.map((v, idx) => {
                      const name = v.name || `Precificação ${idx+1}`
                      const selected = catalogConfigSelection.includes(name)
                      const label = catalogCatalogLabels?.[name] ?? ''
                      return (
                        <div
                          key={idx}
                          className="grid grid-cols-[1.6fr_1.6fr_auto] gap-3 items-center px-3 py-2 rounded border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800"
                        >
                          <div className="text-xs text-gray-800 dark:text-gray-100 truncate" title={name}>
                            {name}
                          </div>
                          <div>
                            <input
                              type="text"
                              value={label}
                              onChange={e => {
                                const value = e.target.value
                                setCatalogCatalogLabels(prev => ({
                                  ...(prev || {}),
                                  [name]: value
                                }))
                              }}
                              placeholder={name}
                              className="w-full border border-gray-300 dark:border-gray-600 rounded px-2 py-1 text-xs bg-white dark:bg-gray-900 text-gray-800 dark:text-gray-100"
                            />
                          </div>
                          <div className="flex justify-center">
                            <button
                              type="button"
                              onClick={() => {
                                setCatalogConfigSelection(prev => {
                                  if (prev.includes(name)) {
                                    return prev.filter(n => n !== name)
                                  }
                                  return [...prev, name]
                                })
                              }}
                              className={`inline-flex h-5 w-9 items-center rounded-full ${selected ? 'bg-green-500' : 'bg-gray-300 dark:bg-gray-600'}`}
                            >
                              <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${selected ? 'translate-x-4' : 'translate-x-1'}`}></span>
                            </button>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
              <div className="px-5 py-3 border-t dark:border-gray-700 flex items-center justify-between">
                <div className="flex items-center gap-4">
                  <button
                    type="button"
                    onClick={() => {
                      const names = (variationsData && variationsData.length ? variationsData : []).map((v, idx) => (v.name || `Precificação ${idx+1}`))
                      setCatalogConfigSelection(names)
                    }}
                    className="text-xs text-gray-600 dark:text-gray-300 hover:text-gray-800 dark:hover:text-white"
                  >
                    Selecionar todas
                  </button>

                  <label className="flex items-center gap-2 text-xs text-gray-600 dark:text-gray-300 cursor-pointer">
                    <span>Destacar Produto</span>
                    <button type="button" onClick={()=>setFeatured(v=>!v)} className={`relative inline-flex h-5 w-9 items-center rounded-full ${featured ? 'bg-green-500' : 'bg-gray-300 dark:bg-gray-600'}`}>
                      <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${featured ? 'translate-x-4' : 'translate-x-1'}`}></span>
                    </button>
                  </label>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCatalogConfigOpen(false)}
                    className="px-3 py-1.5 text-xs rounded border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCatalogVisibleVariationNames(catalogConfigSelection)
                      setCatalogConfigOpen(false)
                    }}
                    className="px-3 py-1.5 text-xs rounded bg-green-600 text-white hover:bg-green-700"
                  >
                    Confirmar
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
        {varModalOpen && (
            <VariationsModal
              open={varModalOpen}
              user={user}
              commissionPercent={commissionPercent}
              initialItems={variationsData.length ? variationsData : [makeVarFromProduct()]}
              defaultMarkups={(function(){
                const cat = categories.find(c => c.id === categoryId)
                if (!cat) return null
                const g = (pricingConfig.groups && pricingConfig.groups[activePricingGroupIdx]) || null
                const key = g?.key || null
                if (key && cat.defaultMarkupsByGroup && cat.defaultMarkupsByGroup[key]) {
                  const arr = cat.defaultMarkupsByGroup[key]
                  const obj = {}
                  arr.forEach((v, i) => { obj[`p${i+1}`] = parseFloat(v) || 0 })
                  return obj
                }
                return cat.defaultMarkups || null
              })()}
              defaultMarkupModes={(function(){
                const cat = categories.find(c => c.id === categoryId)
                if (!cat) return null
                const g = (pricingConfig.groups && pricingConfig.groups[activePricingGroupIdx]) || null
                const key = g?.key || null
                if (key && cat.defaultMarkupModesByGroup && cat.defaultMarkupModesByGroup[key]) {
                  const arr = cat.defaultMarkupModesByGroup[key]
                  const obj = {}
                  arr.forEach((v, i) => { obj[`p${i+1}`] = (v === 'value' ? 'value' : 'percent') })
                  return obj
                }
                return null
              })()}
              defaultMarkupAddCost={(function(){
                const cat = categories.find(c => c.id === categoryId)
                if (!cat) return null
                const g = (pricingConfig.groups && pricingConfig.groups[activePricingGroupIdx]) || null
                const key = g?.key || null
                if (key && cat.defaultMarkupAddCostByGroup && cat.defaultMarkupAddCostByGroup[key]) {
                  const arr = cat.defaultMarkupAddCostByGroup[key]
                  const obj = {}
                  arr.forEach((v, i) => { obj[`p${i+1}`] = (v === false ? false : true) })
                  return obj
                }
                return null
              })()}
              onClose={()=> setVarModalOpen(false)}
              onConfirm={(items) => {
                setVariationsData(items)
                setVariations(String(items.length))
                if(items.length >= 1){
                  const v1 = items[0]
                  setCost(String(v1.cost ?? 0))
                  setSalePrice(String(v1.salePrice ?? 0))
                  setPromoPrice(v1.promoPrice != null ? String(v1.promoPrice) : '')
                  setBarcode(v1.barcode ?? '')
                  // O estoque e validade agora são unificados e não devem ser sobrescritos pelas variações
                  setActive(!!v1.active)
                }
                setVarModalOpen(false)
              }}
            />
          )}
          {catSelectOpen && (
            <SelectCategoryModal
              open={catSelectOpen}
              onClose={() => setCatSelectOpen(false)}
              onSelect={(c) => { 
                setCategoryId(c ? c.id : ''); 
                setCatSelectOpen(false); 
              }}
              categories={categories}
              onNew={canCreateCategory ? () => setNewCatOpen(true) : null}
            />
          )}
          {newCatOpen && (
            <NewCategoryModal
              open={newCatOpen}
              onClose={()=> setNewCatOpen(false)}
              storeId={storeId}
            />
          )}
          {supSelectOpen && (
            <SelectSupplierModal
              open={supSelectOpen}
              onClose={() => setSupSelectOpen(false)}
              onSelect={(s) => { 
                setSupplier(s ? (s.name || '') : ''); 
                setSupSelectOpen(false); 
              }}
              suppliers={suppliers}
              onNew={canCreateSupplier ? () => { 
                setEditingSupplier(null);
                setSupSelectOpen(false); 
                setNewSupOpen(true) 
              } : null}
              onEdit={canCreateSupplier ? (s) => {
                setEditingSupplier(s);
                setSupSelectOpen(false);
                setNewSupOpen(true);
              } : null}
              onDelete={async (s) => {
                if (!window.confirm(`Deseja realmente excluir o fornecedor "${s.name}"?`)) return
                try {
                  await removeSupplier(s.id)
                  if (supplier === s.name) setSupplier('')
                } catch (error) {
                  console.error(error)
                  alert('Erro ao excluir fornecedor')
                }
              }}
            />
          )}
          {newSupOpen && (
            <NewSupplierModal
              open={newSupOpen}
              onClose={()=> setNewSupOpen(false)}
              storeId={storeId}
              isEdit={!!editingSupplier}
              supplier={editingSupplier}
            />
          )}
      </div>
    </div>
  )
}
