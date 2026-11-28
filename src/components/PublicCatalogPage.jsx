import React, { useEffect, useMemo, useState, useRef, useCallback } from 'react'
import { listenCatalogProducts } from '../services/products'
import { listenCategories } from '../services/categories'
import { listenStore } from '../services/stores'
import {
  Search, Menu, ShoppingBag, Phone, MapPin, Grid, List, ChevronRight, ShoppingCart, MessageCircle,
  X, SlidersHorizontal, ArrowUpDown, Sparkles, Flame, Check, Filter, ChevronDown,
  Layers, Eye, Tag, Smartphone, Shield, Headphones, Zap, Cable, BatteryCharging, Watch,
  Volume2, Wrench, Laptop, Gamepad2, Car, Package, Star, TrendingDown, TrendingUp, ArrowDownAZ
} from 'lucide-react'
import logoWhite from '../assets/logofundobranco.png'
import { getStockState, storageGet, storageSet } from '../lib/datacache'

const CACHE_TTL_MS = 60 * 60 * 1000 // 1 hora de TTL
const CACHE_KEY_PREFIX = 'sistemix:catalog:v1'

export function getCategoryIcon(catName, size = 16, className = '') {
  const name = String(catName || '').toLowerCase()
  const props = { size, className }
  if (name === 'todos') return <ShoppingBag {...props} />
  if (name.includes('celular') || name.includes('smartphone') || name.includes('iphone')) return <Smartphone {...props} />
  if (name.includes('capinha') || name.includes('capa') || name.includes('case') || name.includes('protetor') || name.includes('pel') ) return <Shield {...props} />
  if (name.includes('fone') || name.includes('headphone') || name.includes('earphone') || name.includes('auricular')) return <Headphones {...props} />
  if (name.includes('carregador') || name.includes('carregamento')) return <BatteryCharging {...props} />
  if (name.includes('cabo') || name.includes('adaptador')) return <Cable {...props} />
  if (name.includes('smartwatch') || name.includes('relogio') || name.includes('relógio') || name.includes('watch')) return <Watch {...props} />
  if (name.includes('caixa') || name.includes('som') || name.includes('alto-falante') || name.includes('speaker')) return <Volume2 {...props} />
  if (name.includes('reparo') || name.includes('servico') || name.includes('serviço') || name.includes('conserto') || name.includes('manutencao') || name.includes('manutenção')) return <Wrench {...props} />
  if (name.includes('notebook') || name.includes('computador') || name.includes('pc') || name.includes('laptop')) return <Laptop {...props} />
  if (name.includes('game') || name.includes('jogo') || name.includes('controle')) return <Gamepad2 {...props} />
  if (name.includes('automotivo') || name.includes('carro') || name.includes('car')) return <Car {...props} />
  if (name.includes('energia') || name.includes('energia') || name.includes('baterias')) return <Zap {...props} />
  if (name.includes('acessorio') || name.includes('acessório')) return <Package {...props} />
  return <Tag {...props} />
}

const sortOptions = [
  { value: 'featured', label: 'Destaques primeiro', Icon: Star },
  { value: 'price_asc', label: 'Menor Preço', Icon: TrendingDown },
  { value: 'price_desc', label: 'Maior Preço', Icon: TrendingUp },
  { value: 'name_asc', label: 'De A a Z', Icon: ArrowDownAZ },
]

export default function PublicCatalogPage({ storeId, store, loading }) {
  const [products, setProducts] = useState([])
  const [categoriesData, setCategoriesData] = useState([])
  const [storeData, setStoreData] = useState(store)
  const [query, setQuery] = useState('')
  const [selectedCategory, setSelectedCategory] = useState('Todos')
  const [currentPage, setCurrentPage] = useState(1)
  const ITEMS_PER_PAGE = 16
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [bannerIndex, setBannerIndex] = useState(0)
  const hoverRef = useRef(false)
  const categoryScrollRef = useRef(null)
  const [productModalOpen, setProductModalOpen] = useState(false)
  const [selectedProduct, setSelectedProduct] = useState(null)
  const [copiedLink, setCopiedLink] = useState(false)
  const [isProductsLoading, setIsProductsLoading] = useState(true)
  const [areCategoriesLoading, setAreCategoriesLoading] = useState(true)
  const usedCachedSnapshotRef = useRef(false)
  const [sortBy, setSortBy] = useState('featured')
  const [sortMenuOpen, setSortMenuOpen] = useState(false)
  const sortMenuRef = useRef(null)
  const [categoryQuery, setCategoryQuery] = useState('')

  const outOfStockSetting = storeData?.catalogOutOfStock || 'show'
  const banners = Array.isArray(storeData?.catalogBanners) ? storeData.catalogBanners.filter(b => !!b?.url) : []
  const isAnythingLoading = loading || isProductsLoading

  useEffect(() => {
    setStoreData(store)
  }, [store])

  // Reset page when filtering
  useEffect(() => {
    setCurrentPage(1)
  }, [query, selectedCategory, sortBy])

  // Fechar sort menu ao clicar fora
  useEffect(() => {
    const handler = (e) => {
      if (sortMenuRef.current && !sortMenuRef.current.contains(e.target)) {
        setSortMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  useEffect(() => {
    if (!storeId) return
    usedCachedSnapshotRef.current = false
    const CACHE_KEY_PROD = `${CACHE_KEY_PREFIX}:u0:s${storeId}:products`
    const CACHE_KEY_CAT = `${CACHE_KEY_PREFIX}:u0:s${storeId}:categories`

    const loadCacheTimer = setTimeout(() => {
      (async () => {
        try {
          const [cachedProdRaw, cachedCatRaw] = await Promise.all([
            storageGet(CACHE_KEY_PROD),
            storageGet(CACHE_KEY_CAT)
          ])
          const now = Date.now()
          if (cachedProdRaw && cachedProdRaw.data && Array.isArray(cachedProdRaw.data) && cachedProdRaw.data.length > 0) {
            const stale = !cachedProdRaw.savedAt || (now - cachedProdRaw.savedAt > CACHE_TTL_MS)
            const offline = typeof window !== 'undefined' && window.navigator && window.navigator.onLine === false
            if (!stale || offline) {
              setProducts(cachedProdRaw.data)
              setIsProductsLoading(false)
            }
          }
          if (cachedCatRaw && cachedCatRaw.data && Array.isArray(cachedCatRaw.data) && cachedCatRaw.data.length > 0) {
            const stale = !cachedCatRaw.savedAt || (now - cachedCatRaw.savedAt > CACHE_TTL_MS)
            const offline = typeof window !== 'undefined' && window.navigator && window.navigator.onLine === false
            if (!stale || offline) {
              setCategoriesData(cachedCatRaw.data)
              setAreCategoriesLoading(false)
            }
          }
          usedCachedSnapshotRef.current = true
        } catch (e) {
          console.warn('[catalog-cache] Erro cache read (non-fatal):', e?.message || e)
        }
      })()
    }, 0)

    let prodFirstShot = false
    let catFirstShot = false
    let unsubProd
    let unsubCat
    let unsubStore

    try {
      unsubProd = listenCatalogProducts(items => {
        const arr = Array.isArray(items) ? items : []
        prodFirstShot = true
        setProducts(arr)
        setIsProductsLoading(false)
        setTimeout(() => {
          const payload = { savedAt: Date.now(), totalCount: arr.length, data: arr }
          storageSet(CACHE_KEY_PROD, payload).catch(() => {})
        }, 0)
      }, storeId)
    } catch (e) {
      console.error('[catalog] listenCatalogProducts falhou:', e)
      setIsProductsLoading(false)
    }

    try {
      unsubCat = listenCategories(items => {
        const arr = Array.isArray(items) ? items : []
        catFirstShot = true
        setCategoriesData(arr)
        setAreCategoriesLoading(false)
        setTimeout(() => {
          const payload = { savedAt: Date.now(), totalCount: arr.length, data: arr }
          storageSet(CACHE_KEY_CAT, payload).catch(() => {})
        }, 0)
      }, storeId)
    } catch (e) {
      console.error('[catalog] listenCategories falhou:', e)
      setAreCategoriesLoading(false)
    }

    try {
      unsubStore = listenStore(storeId, (s) => setStoreData(s))
    } catch (e) {
      console.error('[catalog] listenStore falhou:', e)
    }

    const forceTimers = []
    forceTimers.push(setTimeout(() => {
      if (!prodFirstShot) {
        setIsProductsLoading(false)
        console.warn('[catalog] FORCE-OFF loading produtos (4s timeout)')
      }
    }, 4000))
    forceTimers.push(setTimeout(() => {
      if (!catFirstShot) {
        setAreCategoriesLoading(false)
        console.warn('[catalog] FORCE-OFF loading categorias (4s timeout)')
      }
    }, 4000))

    return () => {
      clearTimeout(loadCacheTimer)
      forceTimers.forEach(clearTimeout)
      try { unsubProd && unsubProd() } catch (e) {}
      try { unsubCat && unsubCat() } catch (e) {}
      try { unsubStore && unsubStore() } catch (e) {}
    }
  }, [storeId])

  useEffect(() => {
    if (!banners.length) return
    const id = setInterval(() => {
      if (hoverRef.current) return
      setBannerIndex(i => (i + 1) % banners.length)
    }, 5000)
    return () => clearInterval(id)
  }, [banners.length])

  const nextBanner = () => setBannerIndex(i => (i + 1) % (banners.length || 1))
  const prevBanner = () => setBannerIndex(i => (i - 1 + (banners.length || 1)) % (banners.length || 1))

  const scrollCategories = (direction) => {
    if (categoryScrollRef.current) {
      const scrollAmount = 200
      categoryScrollRef.current.scrollBy({
        left: direction === 'left' ? -scrollAmount : scrollAmount,
        behavior: 'smooth'
      })
    }
  }

  // Map category names to products
  const productsWithCategory = useMemo(() => {
    return products.map(p => {
      const cat = categoriesData.find(c => c.id === p.categoryId)
      let name = 'Geral'
      if (cat) name = cat.name
      else if (p.category && typeof p.category === 'string') name = p.category

      return { ...p, categoryName: name }
    })
  }, [products, categoriesData])

  const getProductCode = (p) => {
    if (!p) return ''
    const code = String(p.code || '').trim()
    if (code) return code
    const ref = String(p.reference || '').trim()
    if (ref) return ref
    const barcode = String(p.barcode || '').trim()
    if (barcode) return barcode
    return String(p.id || '').trim()
  }

  const buildProductLink = (productCode) => {
    const url = new URL(window.location.href)
    if (productCode) url.searchParams.set('p', productCode)
    else url.searchParams.delete('p')
    return url.toString()
  }

  const findProductByCode = (code) => {
    const target = String(code || '').trim().toLowerCase()
    if (!target) return null
    return (
      productsWithCategory.find(p => String(p.code || '').trim().toLowerCase() === target) ||
      productsWithCategory.find(p => String(p.reference || '').trim().toLowerCase() === target) ||
      productsWithCategory.find(p => String(p.barcode || '').trim().toLowerCase() === target) ||
      productsWithCategory.find(p => String(p.id || '').trim().toLowerCase() === target) ||
      null
    )
  }

  const openProductModal = (p, opts = {}) => {
    const { pushUrl = true } = opts
    if (!p) return
    setSelectedProduct(p)
    setProductModalOpen(true)
    setCopiedLink(false)
    if (pushUrl) {
      const code = getProductCode(p)
      const url = new URL(window.location.href)
      if (code) url.searchParams.set('p', code)
      window.history.pushState({}, '', url.toString())
    }
  }

  const closeProductModal = (opts = {}) => {
    const { replaceUrl = true } = opts
    setProductModalOpen(false)
    setSelectedProduct(null)
    setCopiedLink(false)
    if (replaceUrl) {
      const url = new URL(window.location.href)
      url.searchParams.delete('p')
      window.history.replaceState({}, '', url.toString())
    }
  }

  useEffect(() => {
    const syncFromUrl = () => {
      const url = new URL(window.location.href)
      const code = url.searchParams.get('p')
      if (!code) {
        setProductModalOpen(false)
        setSelectedProduct(null)
        return
      }
      const match = findProductByCode(code)
      if (match) {
        setSelectedProduct(match)
        setProductModalOpen(true)
        setCopiedLink(false)
      }
    }

    syncFromUrl()
    window.addEventListener('popstate', syncFromUrl)
    return () => window.removeEventListener('popstate', syncFromUrl)
  }, [productsWithCategory])

  // Validação estrita de produto ativo e disponível para o catálogo
  const isProductAvailable = useCallback((p) => {
    if (!p) return false
    if (p.showInCatalog !== true) return false
    if (p.active === false || p.status === 'inactive' || p.disabled === true) return false
    if (outOfStockSetting === 'hide' && Number(p.stock || 0) <= 0) return false
    return true
  }, [outOfStockSetting])

  const categories = useMemo(() => {
    const cats = new Set(
      productsWithCategory
        .filter(isProductAvailable)
        .map(p => p.categoryName)
        .filter(Boolean)
    )
    const list = ['Todos', ...Array.from(cats).sort()]
    return list
  }, [productsWithCategory, isProductAvailable])

  // Categorias filtradas pela busca (ignora acentos e maiúsculas). "Todos" fica sempre visível.
  const visibleCategories = useMemo(() => {
    const normalize = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
    const q = normalize(categoryQuery)
    if (!q) return categories
    return categories.filter(cat => cat === 'Todos' || normalize(cat).includes(q))
  }, [categories, categoryQuery])

  // Contagem por categoria (apenas produtos disponíveis e ativos)
  const categoryCounts = useMemo(() => {
    const counts = {}
    const visible = productsWithCategory.filter(isProductAvailable)
    counts['Todos'] = visible.length
    visible.forEach(p => {
      counts[p.categoryName] = (counts[p.categoryName] || 0) + 1
    })
    return counts
  }, [productsWithCategory, isProductAvailable])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    let list = productsWithCategory.filter(isProductAvailable)

    if (selectedCategory !== 'Todos') {
      list = list.filter(p => p.categoryName === selectedCategory)
    }

    if (q) {
      list = list.filter(p => {
        const name = String(p.name || '').toLowerCase()
        const ref = String(p.reference || '').toLowerCase()
        const code = String(p.code || '').toLowerCase()
        const barcode = String(p.barcode || '').toLowerCase()

        return name.includes(q) || ref.includes(q) || code.includes(q) || barcode.includes(q)
      })
    }

    // Ordenação
    if (sortBy === 'featured') {
      list.sort((a, b) => {
        if (!!a.featured && !b.featured) return -1
        if (!a.featured && !!b.featured) return 1
        return 0
      })
    } else if (sortBy === 'price_asc') {
      list.sort((a, b) => Number(a.priceMin ?? a.salePrice ?? 0) - Number(b.priceMin ?? b.salePrice ?? 0))
    } else if (sortBy === 'price_desc') {
      list.sort((a, b) => Number(b.priceMin ?? b.salePrice ?? 0) - Number(a.priceMin ?? a.salePrice ?? 0))
    } else if (sortBy === 'name_asc') {
      list.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'pt-BR'))
    }

    return list
  }, [productsWithCategory, query, selectedCategory, outOfStockSetting, sortBy])

  const paginatedResults = useMemo(() => {
    const start = (currentPage - 1) * ITEMS_PER_PAGE
    return filtered.slice(start, start + ITEMS_PER_PAGE)
  }, [filtered, currentPage, ITEMS_PER_PAGE])

  const totalPages = Math.ceil(filtered.length / ITEMS_PER_PAGE) || 1
  const hasCacheOrProducts = paginatedResults.length > 0
  const showSkeleton = isAnythingLoading && !hasCacheOrProducts

  const currentSortOption = sortOptions.find(o => o.value === sortBy) || sortOptions[0]

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-green-600"></div>
      </div>
    )
  }

  if (!storeId) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center space-y-3">
          <ShoppingBag className="w-16 h-16 mx-auto text-gray-300" />
          <div className="text-xl font-semibold text-gray-700">Loja não encontrada</div>
          <div className="text-sm text-gray-500">Verifique o link do catálogo.</div>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gray-50 font-sans text-gray-800 flex flex-col">
      {/* Top Navigation / Header */}
      <header className="sticky top-0 z-30 bg-white shadow-sm border-b border-gray-100">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between items-center h-16">
            {/* Logo / Brand */}
            <div className="flex items-center gap-3">
              <div className="h-12 w-auto overflow-hidden rounded-lg flex items-center justify-center bg-white shadow-sm border border-gray-100 p-1">
                 <img src={logoWhite} alt={storeData?.name} className="h-full w-auto object-contain" />
              </div>
              <div>
                <h1 className="font-bold text-xl leading-none text-gray-900 tracking-tight">{storeData?.name || 'Nossa Loja'}</h1>
                <p className="text-xs text-gray-500 font-medium">Catálogo Digital</p>
              </div>
            </div>

            {/* Desktop Search */}
            <div className="hidden md:flex flex-1 max-w-lg mx-8 relative">
              <input
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="O que você procura hoje?"
                className="w-full bg-gray-100 border-none rounded-full py-2.5 pl-12 pr-4 text-sm focus:ring-2 focus:ring-green-500/20 focus:bg-white transition-all"
              />
              <Search className="absolute left-4 top-2.5 text-gray-400 w-4 h-4" />
            </div>

            {/* Right Actions */}
            <div className="flex items-center gap-3">
              <button className="p-2 hover:bg-gray-100 rounded-full text-gray-600 transition-colors md:hidden" onClick={() => setMobileMenuOpen(!mobileMenuOpen)}>
                <Search size={20} />
              </button>
              {(storeData?.catalogWhatsapp || storeData?.phone) && (
                <a
                  href={`https://wa.me/55${(storeData.catalogWhatsapp || storeData.phone).replace(/\D/g, '')}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hidden md:flex items-center gap-2 bg-green-600 hover:bg-green-700 text-white px-4 py-2 rounded-full text-sm font-medium transition-all shadow-sm hover:shadow"
                >
                  <Phone size={16} />
                  <span>Fale Conosco</span>
                </a>
              )}
            </div>
          </div>
        </div>

        {/* Mobile Search Bar (Expandable) */}
        {mobileMenuOpen && (
           <div className="md:hidden px-4 pb-4 animate-in slide-in-from-top-2">
             <input
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="Buscar produtos..."
                className="w-full bg-gray-100 border-none rounded-lg py-2 pl-4 pr-4 text-sm"
                autoFocus
              />
           </div>
        )}
      </header>

      {banners.length > 0 && (
        <div
          className="bg-white border-b border-gray-100"
          onMouseEnter={() => { hoverRef.current = true }}
          onMouseLeave={() => { hoverRef.current = false }}
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
            <div className="relative overflow-hidden rounded-2xl shadow-sm group">
              <div className="relative w-full h-[140px] sm:h-[180px] md:h-[220px]">
                {banners.map((b, i) => (
                  <img
                    key={i}
                    src={b.url}
                    alt={storeData?.name || 'Banner'}
                    loading="lazy"
                    className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-700 ${i === bannerIndex ? 'opacity-100' : 'opacity-0'}`}
                    onError={(e) => { e.currentTarget.style.display = 'none' }}
                  />
                ))}
                <div className="absolute inset-0 bg-gradient-to-t from-black/30 via-black/10 to-transparent pointer-events-none"></div>
                <div className="absolute inset-y-0 left-0 flex items-center">
                  {banners.length > 1 && (
                    <button
                      onClick={prevBanner}
                      className="m-2 sm:m-3 p-2 rounded-full bg-white/80 hover:bg-white text-gray-700 shadow transition hidden sm:flex"
                    >
                      <ChevronRight className="rotate-180" size={18} />
                    </button>
                  )}
                </div>
                <div className="absolute inset-y-0 right-0 flex items-center">
                  {banners.length > 1 && (
                    <button
                      onClick={nextBanner}
                      className="m-2 sm:m-3 p-2 rounded-full bg-white/80 hover:bg-white text-gray-700 shadow transition hidden sm:flex"
                    >
                      <ChevronRight size={18} />
                    </button>
                  )}
                </div>
                {banners.length > 1 && (
                  <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex gap-1.5">
                    {banners.map((_, i) => (
                      <div
                        key={i}
                        className={`h-1.5 rounded-full transition-all ${i === bannerIndex ? 'w-5 bg-white' : 'w-2 bg-white/70'}`}
                      />
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Category Carousel (Horizontal) */}
      <div className="bg-white border-b border-gray-100 sticky top-16 z-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex flex-col md:flex-row md:items-center gap-2 md:gap-3">
          {/* Busca de categorias */}
          <div className="relative w-full md:w-60 shrink-0">
            <input
              value={categoryQuery}
              onChange={e => setCategoryQuery(e.target.value)}
              placeholder="Buscar categoria..."
              className="w-full bg-gray-100 border-none rounded-full py-2 pl-10 pr-9 text-sm focus:ring-2 focus:ring-green-500/20 focus:bg-white transition-all"
            />
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 w-4 h-4 pointer-events-none" />
            {categoryQuery && (
              <button
                type="button"
                onClick={() => setCategoryQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded-full text-gray-400 hover:text-gray-600"
                title="Limpar busca"
              >
                <X size={14} />
              </button>
            )}
          </div>

          <div className="relative flex items-center group/cat min-w-0 flex-1">
            {/* Left Arrow */}
            <button
              onClick={() => scrollCategories('left')}
              className="hidden md:flex absolute left-0 z-10 p-1.5 rounded-full bg-white shadow-md border border-gray-200 text-gray-600 hover:text-green-600 transition-all opacity-0 group-hover/cat:opacity-100 translate-x-3"
            >
              <ChevronRight className="rotate-180" size={16} />
            </button>

            {/* Scrollable Container */}
            <div
              ref={categoryScrollRef}
              className="flex gap-2 overflow-x-auto scrollbar-hide scroll-smooth px-1"
            >
              {categoryQuery.trim() && visibleCategories.length <= 1 && (
                <span className="whitespace-nowrap px-3 py-2 text-xs text-gray-500 italic">
                  Nenhuma categoria encontrada
                </span>
              )}
              {visibleCategories.map(cat => {
                const isSelected = selectedCategory === cat
                const count = categoryCounts[cat] || 0
                const icon = getCategoryIcon(cat)
                return (
                  <button
                    key={cat}
                    onClick={() => setSelectedCategory(cat)}
                    className={`whitespace-nowrap flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-all shrink-0 select-none ${
                      isSelected
                        ? 'bg-gradient-to-r from-green-600 to-green-700 text-white shadow-md shadow-green-600/20 scale-[1.02]'
                        : 'bg-gray-50 hover:bg-gray-100 border border-gray-200/80 text-gray-700 hover:text-green-600 hover:border-green-300'
                    }`}
                  >
                    <span className="text-sm">{icon}</span>
                    <span>{cat}</span>
                    <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold ml-0.5 ${
                      isSelected ? 'bg-white/20 text-white' : 'bg-gray-200 text-gray-700'
                    }`}>
                      {count}
                    </span>
                  </button>
                )
              })}
            </div>

            {/* Right Arrow */}
            <button
              onClick={() => scrollCategories('right')}
              className="hidden md:flex absolute right-0 z-10 p-1.5 rounded-full bg-white shadow-md border border-gray-200 text-gray-600 hover:text-green-600 transition-all opacity-0 group-hover/cat:opacity-100 translate-x-3"
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      </div>

      {/* Barra de Filtros Rápidos, Ordenação e Modo de Visualização */}
      <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 pt-4 pb-2">
        <div className="flex items-center justify-between gap-3">
          {/* Título da categoria selecionada */}
          <div className="flex items-center gap-2 min-w-0">
            <span className="p-1.5 bg-green-50 text-green-700 rounded-lg flex items-center justify-center border border-green-100">
              {getCategoryIcon(selectedCategory, 20)}
            </span>
            <div className="min-w-0">
              <h2 className="text-lg font-bold text-gray-900 leading-none truncate">{selectedCategory}</h2>
              <p className="text-xs text-gray-500 mt-0.5">
                {showSkeleton ? (
                  <span className="inline-block w-32 h-3 bg-gray-100 rounded-full animate-pulse"></span>
                ) : (
                  <>
                    {filtered.length} {filtered.length === 1 ? 'produto' : 'produtos'}
                    {totalPages > 1 && ` — pág. ${currentPage}/${totalPages}`}
                  </>
                )}
              </p>
            </div>
          </div>

          {/* Ordenação dropdown customizado */}
          <div className="relative flex-shrink-0" ref={sortMenuRef}>
            <button
              onClick={() => setSortMenuOpen(v => !v)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-gray-200 bg-white text-xs font-semibold text-gray-700 hover:border-green-400 hover:text-green-700 transition-all shadow-sm"
            >
              <currentSortOption.Icon size={14} />
              <span className="hidden sm:inline">{currentSortOption.label}</span>
              <ChevronDown size={12} className={`transition-transform ${sortMenuOpen ? 'rotate-180' : ''}`} />
            </button>
            {sortMenuOpen && (
              <div className="absolute right-0 mt-1.5 w-48 bg-white border border-gray-200 rounded-xl shadow-lg py-1 z-50">
                {sortOptions.map(opt => {
                  const IconComp = opt.Icon
                  const isActive = sortBy === opt.value
                  return (
                    <button
                      key={opt.value}
                      onClick={() => { setSortBy(opt.value); setSortMenuOpen(false) }}
                      className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold text-left transition-colors ${
                        isActive ? 'bg-green-50 text-green-700' : 'text-gray-700 hover:bg-gray-50'
                      }`}
                    >
                      <IconComp size={14} />
                      <span className="flex-1">{opt.label}</span>
                      {isActive && <Check size={13} />}
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="flex-1 max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 pb-8">
        {/* Main Content */}
        <main className="flex-1 min-w-0">

          {/* Product Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-6 mt-4">
            {showSkeleton && (
              [...Array(ITEMS_PER_PAGE)].map((_, i) => (
                <div key={`sk-${i}`} className="group bg-white rounded-xl shadow-sm flex flex-col overflow-hidden relative border border-gray-100 animate-pulse">
                  <div className="aspect-square bg-gray-100 w-full"></div>
                  <div className="p-3 sm:p-4 space-y-3">
                    <div className="flex justify-between items-center mb-1">
                      <div className="h-3 w-16 bg-gray-100 rounded"></div>
                      <div className="h-5 w-24 bg-gray-100 rounded-md"></div>
                    </div>
                    <div className="space-y-1.5">
                      <div className="h-3 w-full bg-gray-100 rounded"></div>
                      <div className="h-3 w-3/4 bg-gray-100 rounded"></div>
                    </div>
                    <div className="pt-3 border-t border-dashed border-gray-100 space-y-2">
                      <div className="h-3 w-16 bg-gray-100 rounded"></div>
                      <div className="h-5 w-28 bg-gray-100 rounded"></div>
                      <div className="h-10 w-full bg-gray-100 rounded-lg mt-2"></div>
                    </div>
                  </div>
                </div>
              ))
            )}
            {!showSkeleton && paginatedResults.map(p => {
              const variations = Array.isArray(p.variationsData) ? p.variationsData : []

              const selectedNames = Array.isArray(p.catalogVisibleVariationNames) ? p.catalogVisibleVariationNames : []
              const labelsMap = (p.catalogCatalogLabels && typeof p.catalogCatalogLabels === 'object') ? p.catalogCatalogLabels : {}
              const items = selectedNames.map(name => {
                const v = variations.find(v => v.name === name)
                if (!v) return null
                const price = Number(v.promoPrice ?? v.salePrice ?? 0)
                if (!isFinite(price)) return null
                const label = (labelsMap[name] && String(labelsMap[name]).trim()) ? String(labelsMap[name]).trim() : name
                return { label, price }
              }).filter(Boolean)

              const defaultPrice = Number(p.priceMin ?? p.salePrice ?? 0)
              const hasCustomPricing = items.length > 0
              const stockZero = Number(p.stock || 0) === 0
              const isUnavailable = stockZero && outOfStockSetting === 'disabled'

              const cat = categoriesData.find(c => c.id === p.categoryId)
              const msgTemplate = (cat && cat.catalogMessage) ? cat.catalogMessage : (storeData?.catalogMessage || 'Olá, tenho interesse no produto: {produto}')
              let msg = msgTemplate
              if (msg.includes('{produto}') || msg.includes('{nome}')) {
                msg = msg.replace(/{produto}/g, p.name).replace(/{nome}/g, p.name)
              } else {
                msg = `${msg} ${p.name}`
              }

              return (
                <div
                  key={p.id}
                  className={`group bg-white rounded-xl shadow-sm hover:shadow-xl transition-all duration-300 flex flex-col overflow-hidden relative cursor-pointer ${p.featured ? 'border-2 border-yellow-400 ring-1 ring-yellow-400/20' : 'border border-gray-100'}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => openProductModal(p)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      openProductModal(p)
                    }
                  }}
                >
                  {/* Image Area */}
                  <div className="aspect-square bg-gray-50 relative overflow-hidden">
                    {p.featured && (
                      <div className="absolute top-2 right-2 z-10 flex items-center gap-1 bg-yellow-400 text-yellow-900 text-[10px] font-bold px-2 py-1 rounded shadow-sm">
                        <Star size={9} className="fill-current" /> Destaque
                      </div>
                    )}
                    {p.imageUrl ? (
                      <img
                        src={p.imageUrl}
                        alt={p.name}
                        loading="lazy"
                        className="absolute inset-0 w-full h-full object-cover"
                        onError={(e) => { e.currentTarget.style.display = 'none' }}
                      />
                    ) : (
                      <div className="absolute inset-0 flex items-center justify-center text-gray-300">
                        <ShoppingBag size={48} opacity={0.2} />
                      </div>
                    )}
                    {/* Badge Overlay */}
                    {isUnavailable && (
                      <div className="absolute inset-0 bg-white/60 backdrop-blur-[1px] flex items-center justify-center">
                        <span className="bg-red-500 text-white text-xs font-bold px-3 py-1 rounded-full shadow-sm">ESGOTADO</span>
                      </div>
                    )}
                  </div>

                  {/* Content Area */}
                  <div className="p-3 sm:p-4 flex flex-col flex-1">
                    <div className="flex justify-between items-center mb-1">
                      <div className="text-xs text-gray-400 uppercase tracking-wider font-semibold truncate">
                        {getProductCode(p) || 'Sem código'}
                      </div>
                      <div className={`text-[9px] font-bold px-1.5 py-0.5 rounded-md ${Number(p.stock || 0) > 0 ? 'bg-green-50 text-green-600 border border-green-100' : 'bg-red-50 text-red-600 border border-red-100'} whitespace-nowrap`}>
                        {Number(p.stock || 0) > 0 ? `DISPONÍVEL: ${Number(p.stock || 0)}` : 'INDISPONÍVEL'}
                      </div>
                    </div>
                    <h3 className="font-medium text-gray-900 text-[13px] sm:text-sm leading-snug line-clamp-2 mb-2 min-h-[2.25rem]" title={p.name}>
                      {p.name}
                    </h3>

                    <div className="mt-auto pt-3 border-t border-dashed border-gray-100">
                      {hasCustomPricing ? (
                        <div className="mb-3">
                          <div className="space-y-1.5 sm:hidden">
                            {items.slice(0, 3).map((it, i) => (
                              <div key={i} className="flex justify-between items-start gap-2">
                                <span className="flex-1 min-w-0 text-[10px] font-bold text-gray-600 leading-tight line-clamp-2 pr-1">
                                  {it.label}
                                </span>
                                <span className="shrink-0 text-[12px] font-extrabold text-green-700 whitespace-nowrap">
                                  {it.price.toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}
                                </span>
                              </div>
                            ))}
                            {items.length > 3 && (
                              <div className="text-[10px] text-gray-400 font-semibold">
                                +{items.length - 3} preços
                              </div>
                            )}
                          </div>
                          <div className="hidden sm:block space-y-1.5">
                            {items.map((it, i) => (
                              <div key={i} className="flex justify-between items-baseline gap-2">
                                <span className="text-[10px] font-bold text-gray-600 leading-tight line-clamp-1 pr-2">{it.label}</span>
                                <span className="text-sm font-extrabold text-green-700 whitespace-nowrap">
                                  {it.price.toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-col mb-3">
                          <span className="text-[10px] text-gray-400 font-medium uppercase">A partir de</span>
                          <span className="text-[18px] sm:text-lg font-bold text-gray-900">{defaultPrice.toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}</span>
                        </div>
                      )}

                      {((!!storeData?.catalogShowWarranty && (Number(p.warrantyMonths || 0) > 0 || !!p.warrantyCoversSup)) || (!!storeData?.catalogShowCondition && String(p.condition || '').trim())) && (
                        <div className="mb-3 border-t border-dashed border-gray-100 pt-3 space-y-2">
                          {!!storeData?.catalogShowWarranty && (Number(p.warrantyMonths || 0) > 0 || !!p.warrantyCoversSup) && (
                            <div className="flex items-center gap-2 text-[11px] text-gray-700">
                              <span className="font-bold text-gray-500 uppercase">Garantia:</span>
                              <span className="font-medium">
                                {Number(p.warrantyMonths || 0) > 0
                                  ? (Number(p.warrantyMonths) === 1 ? '1 mês' : `${Number(p.warrantyMonths)} meses`)
                                  : (!!p.warrantyCoversSup ? 'Cobre riscos sup' : '')
                                }
                                {Number(p.warrantyMonths || 0) > 0 && !!p.warrantyCoversSup && <span className="ml-2 text-green-700 font-semibold">• Cobre riscos sup</span>}
                              </span>
                            </div>
                          )}
                          {!!storeData?.catalogShowCondition && String(p.condition || '').trim() && (
                            <div className="flex items-center gap-2 text-[11px] text-gray-700">
                              <span className="font-bold text-gray-500 uppercase">Condição:</span>
                              <span className="font-medium">{String(p.condition)}</span>
                            </div>
                          )}
                        </div>
                      )}

                      <a
                        href={
                          (storeData?.catalogWhatsapp || storeData?.phone) && !isUnavailable
                          ? `https://wa.me/55${(storeData.catalogWhatsapp || storeData.phone).replace(/\D/g, '')}?text=${encodeURIComponent(msg)}`
                          : '#'
                        }
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`w-full flex items-center justify-center gap-2 py-3 min-h-[44px] rounded-lg text-xs sm:text-sm font-bold transition-all ${
                          isUnavailable
                            ? 'bg-gray-100 text-gray-400 cursor-not-allowed'
                            : 'bg-green-600 hover:bg-green-700 text-white shadow-sm hover:shadow-md'
                        }`}
                        onClick={(e) => {
                          e.stopPropagation()
                          if (isUnavailable) e.preventDefault()
                        }}
                      >
                        <MessageCircle size={16} />
                        <span className="text-center leading-tight text-[13px] sm:text-sm">
                          {isUnavailable ? 'Indisponível' : 'Atendimento via WhatsApp'}
                        </span>
                      </a>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>

          {productModalOpen && selectedProduct && (
            <ProductDetailsModal
              product={selectedProduct}
              storeData={storeData}
              categoriesData={categoriesData}
              outOfStockSetting={outOfStockSetting}
              onClose={() => closeProductModal()}
              onCopyLink={async () => {
                const code = getProductCode(selectedProduct)
                const link = buildProductLink(code)
                try {
                  await navigator.clipboard.writeText(link)
                  setCopiedLink(true)
                  setTimeout(() => setCopiedLink(false), 1200)
                } catch (err) {
                  try {
                    const input = document.createElement('input')
                    input.value = link
                    document.body.appendChild(input)
                    input.select()
                    document.execCommand('copy')
                    document.body.removeChild(input)
                    setCopiedLink(true)
                    setTimeout(() => setCopiedLink(false), 1200)
                  } catch (e2) {}
                }
              }}
              copiedLink={copiedLink}
            />
          )}

          {/* Pagination Controls */}
          {totalPages > 1 && paginatedResults.length > 0 && !showSkeleton && (
            <div className="flex items-center justify-center gap-2 py-10">
              <button
                onClick={() => {
                  setCurrentPage(p => Math.max(1, p - 1))
                  window.scrollTo({ top: 0, behavior: 'smooth' })
                }}
                disabled={currentPage === 1}
                className="p-2.5 rounded-full bg-white border border-gray-200 text-gray-500 hover:text-green-600 hover:border-green-600 transition-all shadow-sm disabled:opacity-30 disabled:hover:text-gray-500 disabled:hover:border-gray-200"
              >
                <ChevronRight className="rotate-180" size={20} />
              </button>

              <div className="flex items-center gap-2">
                {[...Array(totalPages)].map((_, i) => {
                  const p = i + 1
                  const isNearCurrent = Math.abs(p - currentPage) <= 1
                  const isStartOrEnd = p <= 2 || p >= totalPages - 1

                  if (!isNearCurrent && !isStartOrEnd) {
                    if (p === 3 || p === totalPages - 2) {
                      return <span key={p} className="text-gray-400 px-1">...</span>
                    }
                    return null
                  }

                  return (
                    <button
                      key={p}
                      onClick={() => {
                        setCurrentPage(p)
                        window.scrollTo({ top: 0, behavior: 'smooth' })
                      }}
                      className={`w-10 h-10 rounded-full text-sm font-bold transition-all ${
                        currentPage === p
                          ? 'bg-green-600 text-white shadow-md'
                          : 'bg-white border border-gray-200 text-gray-600 hover:border-green-600 hover:text-green-600'
                      }`}
                    >
                      {p}
                    </button>
                  )
                })}
              </div>

              <button
                onClick={() => {
                  setCurrentPage(p => Math.min(totalPages, p + 1))
                  window.scrollTo({ top: 0, behavior: 'smooth' })
                }}
                disabled={currentPage === totalPages}
                className="p-2.5 rounded-full bg-white border border-gray-200 text-gray-500 hover:text-green-600 hover:border-green-600 transition-all shadow-sm disabled:opacity-30 disabled:hover:text-gray-500 disabled:hover:border-gray-200"
              >
                <ChevronRight size={20} />
              </button>
            </div>
          )}

          {/* Empty State */}
          {!isAnythingLoading && !showSkeleton && filtered.length === 0 && (
            <div className="flex flex-col items-center justify-center py-20 text-center">
              <div className="w-16 h-16 bg-gray-100 rounded-full flex items-center justify-center mb-4">
                <Search size={32} className="text-gray-400" />
              </div>
              <h3 className="text-lg font-medium text-gray-900">Nenhum produto encontrado</h3>
              <p className="text-gray-500 max-w-sm mt-1">
                Tente buscar por outro termo ou navegue por outras categorias.
              </p>
              <button
                onClick={() => { setQuery(''); setSelectedCategory('Todos'); }}
                className="mt-4 text-green-600 font-medium hover:underline"
              >
                Limpar filtros
              </button>
            </div>
          )}
        </main>
      </div>

      {/* Footer */}
      <footer className="bg-white border-t border-gray-200 mt-auto">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
           <div className="flex flex-col md:flex-row justify-between items-center gap-4">
              <div className="text-center md:text-left">
                <h2 className="text-lg font-bold text-gray-900">{storeData?.name || 'Sua Loja'}</h2>
                <p className="text-sm text-gray-500">© {new Date().getFullYear()} Todos os direitos reservados.</p>
              </div>
              <div className="flex items-center gap-2 text-sm text-gray-400">
                <span>Powered by</span>
                <span className="font-bold text-gray-600">Sistemix</span>
              </div>
           </div>
        </div>
      </footer>
    </div>
  )
}

function ProductDetailsModal({ product, storeData, categoriesData, outOfStockSetting, onClose, onCopyLink, copiedLink }) {
  if (!product) return null

  const money = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

  const variations = Array.isArray(product.variationsData) ? product.variationsData : []
  const selectedNames = Array.isArray(product.catalogVisibleVariationNames) ? product.catalogVisibleVariationNames : []
  const labelsMap = (product.catalogCatalogLabels && typeof product.catalogCatalogLabels === 'object') ? product.catalogCatalogLabels : {}

  const pricingItems = selectedNames
    .map(name => {
      const v = variations.find(v => v.name === name)
      if (!v) return null
      const price = Number(v.promoPrice ?? v.salePrice ?? 0)
      if (!isFinite(price)) return null
      const label = (labelsMap[name] && String(labelsMap[name]).trim()) ? String(labelsMap[name]).trim() : name
      return { label, price }
    })
    .filter(Boolean)

  const hasCustomPricing = pricingItems.length > 0
  const defaultPrice = Number(product.priceMin ?? product.salePrice ?? 0)

  const stockZero = Number(product.stock || 0) === 0
  const isUnavailable = stockZero && outOfStockSetting === 'disabled'

  const cat = (categoriesData || []).find(c => c.id === product.categoryId)
  const msgTemplate = (cat && cat.catalogMessage) ? cat.catalogMessage : (storeData?.catalogMessage || 'Olá, tenho interesse no produto: {produto}')
  let msg = msgTemplate
  if (msg.includes('{produto}') || msg.includes('{nome}')) {
    msg = msg.replace(/{produto}/g, product.name).replace(/{nome}/g, product.name)
  } else {
    msg = `${msg} ${product.name}`
  }

  const whatsappNumber = (storeData?.catalogWhatsapp || storeData?.phone || '').replace(/\D/g, '')
  const whatsappHref = whatsappNumber ? `https://wa.me/55${whatsappNumber}?text=${encodeURIComponent(msg)}` : ''

  return (
    <div className="fixed inset-0 z-[2000] bg-black/50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white dark:bg-slate-800 w-full max-w-3xl rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]" onClick={(e) => e.stopPropagation()}>
        <div className="p-4 sm:p-6 border-b border-gray-100 dark:border-gray-700 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs text-gray-500 dark:text-gray-400 font-semibold uppercase tracking-wider">{product.categoryName || cat?.name || 'Produto'}</div>
            <div className="text-lg sm:text-xl font-bold text-gray-900 dark:text-gray-50 truncate" title={product.name}>{product.name}</div>
            {(product.code || product.reference) && (
              <div className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                Código: <span className="font-mono">{String(product.code || product.reference)}</span>
              </div>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onCopyLink}
              className="px-3 py-2 rounded-lg text-sm border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-slate-700"
              title="Copiar link do produto"
            >
              {copiedLink ? 'Link copiado' : 'Copiar link'}
            </button>
            <button type="button" onClick={onClose} className="px-3 py-2 rounded-lg text-sm border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-slate-700">
              Fechar
            </button>
          </div>
        </div>

        <div className="p-4 sm:p-6 overflow-y-auto bg-white dark:bg-slate-800">
          <div className="grid grid-cols-1 md:grid-cols-[220px_1fr] gap-5">
            <div className="w-full">
              <div className="aspect-square bg-gray-50 dark:bg-slate-900 rounded-xl overflow-hidden border border-gray-100 dark:border-gray-700">
                {product.imageUrl ? (
                  <img src={product.imageUrl} alt={product.name} loading="lazy" decoding="async" className="w-full h-full object-cover" onError={(e) => { e.currentTarget.style.display = 'none' }} />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-gray-300 dark:text-slate-600">
                    <ShoppingBag size={56} opacity={0.25} />
                  </div>
                )}
              </div>
              <div className="mt-3 flex items-center justify-between text-xs">
                {(() => {
                  const stock = Number(product.stock || 0)
                  const state = getStockState(stock, product.stockMin)
                  const clsByState = {
                    ok:      'bg-green-50 text-green-700 dark:bg-green-500/10 dark:text-green-400 border-green-100 dark:border-green-500/20',
                    alert:   'bg-orange-50 text-orange-700 dark:bg-orange-500/10 dark:text-orange-400 border-orange-100 dark:border-orange-500/20',
                    empty:   'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-400 border-red-100 dark:border-red-500/20'
                  }
                  return (
                    <div className={`font-bold px-2 py-1 rounded-md border ${clsByState[state]}`}>
                      {state === 'empty' ? 'Indisponível' : (state === 'alert' ? `Estoque baixo: ${stock}` : `Estoque: ${stock}`)}
                    </div>
                  )
                })()}
                {isUnavailable && (
                  <div className="font-bold text-red-600 dark:text-red-400">Esgotado</div>
                )}
              </div>
            </div>

            <div className="space-y-5">
              <div className="border border-gray-100 dark:border-gray-700/80 rounded-xl p-4 bg-white dark:bg-slate-900">
                <div className="text-sm font-bold text-gray-900 dark:text-gray-50 mb-3">Precificação</div>
                {hasCustomPricing ? (
                  <div className="space-y-2">
                    {pricingItems.map((it, idx) => (
                      <div key={idx} className="flex items-baseline justify-between gap-4">
                        <div className="text-xs font-bold text-gray-600 dark:text-gray-400">{it.label}</div>
                        <div className="text-base font-extrabold text-green-700 dark:text-green-400 whitespace-nowrap">{money(it.price)}</div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="flex items-end justify-between gap-4">
                    <div className="text-xs text-gray-500 dark:text-gray-400 font-semibold uppercase">A partir de</div>
                    <div className="text-2xl font-extrabold text-gray-900 dark:text-gray-50 whitespace-nowrap">{money(defaultPrice)}</div>
                  </div>
                )}
              </div>

              {(String(product.condition || '').trim() || String(product.phoneColor || '').trim() || String(product.phoneBrand || '').trim()) && (
                <div className="border border-gray-100 dark:border-gray-700/80 rounded-xl p-4 bg-white dark:bg-slate-900">
                  <div className="text-sm font-bold text-gray-900 dark:text-gray-50 mb-3">Informações</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                    {String(product.condition || '').trim() && (
                      <div>
                        <div className="text-xs text-gray-500 dark:text-gray-400 font-semibold uppercase">Condição</div>
                        <div className="text-gray-900 dark:text-gray-100 font-medium">{String(product.condition)}</div>
                      </div>
                    )}
                    {String(product.phoneColor || '').trim() && (
                      <div>
                        <div className="text-xs text-gray-500 dark:text-gray-400 font-semibold uppercase">Cor</div>
                        <div className="text-gray-900 dark:text-gray-100 font-medium">{String(product.phoneColor)}</div>
                      </div>
                    )}
                    {String(product.phoneBrand || '').trim() && (
                      <div>
                        <div className="text-xs text-gray-500 dark:text-gray-400 font-semibold uppercase">Marca do celular</div>
                        <div className="text-gray-900 dark:text-gray-100 font-medium">{String(product.phoneBrand)}</div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {(String(product.description || '').trim() || String(product.notes || '').trim()) && (
                <div className="border border-gray-100 dark:border-gray-700/80 rounded-xl p-4 bg-white dark:bg-slate-900">
                  <div className="text-sm font-bold text-gray-900 dark:text-gray-50 mb-3">Dados adicionais</div>
                  {String(product.description || '').trim() && (
                    <div className="text-sm text-gray-700 dark:text-gray-200 whitespace-pre-wrap">{String(product.description)}</div>
                  )}
                  {String(product.notes || '').trim() && (
                    <div className={`text-sm text-gray-700 dark:text-gray-200 whitespace-pre-wrap ${String(product.description || '').trim() ? 'mt-3 pt-3 border-t border-gray-100 dark:border-gray-700' : ''}`}>{String(product.notes)}</div>
                  )}
                </div>
              )}

              {((!!storeData?.catalogShowWarranty && (Number(product.warrantyMonths || 0) > 0 || !!product.warrantyCoversSup)) || (!!storeData?.catalogShowCondition && String(product.condition || '').trim())) && (
                <div className="border border-gray-100 dark:border-gray-700/80 rounded-xl p-4 bg-gray-50/60 dark:bg-slate-700/40">
                  <div className="text-sm font-bold text-gray-900 dark:text-gray-50 mb-3">Destaques</div>
                  <div className="space-y-2 text-sm">
                    {!!storeData?.catalogShowWarranty && (Number(product.warrantyMonths || 0) > 0 || !!product.warrantyCoversSup) && (
                      <div className="flex items-center gap-2">
                        <div className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase">Garantia</div>
                        <div className="font-medium text-gray-900 dark:text-gray-100">
                          {Number(product.warrantyMonths || 0) > 0
                            ? (Number(product.warrantyMonths) === 1 ? '1 mês' : `${Number(product.warrantyMonths)} meses`)
                            : (!!product.warrantyCoversSup ? 'Cobre riscos sup' : '')
                          }
                          {Number(product.warrantyMonths || 0) > 0 && !!product.warrantyCoversSup && <span className="ml-2 text-green-700 dark:text-green-400 font-semibold">• Cobre riscos sup</span>}
                        </div>
                      </div>
                    )}
                    {!!storeData?.catalogShowCondition && String(product.condition || '').trim() && (
                      <div className="flex items-center gap-2">
                        <div className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase">Condição</div>
                        <div className="font-medium text-gray-900 dark:text-gray-100">{String(product.condition)}</div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {whatsappHref && (
                <a
                  href={isUnavailable ? '#' : whatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`w-full flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-bold transition-all ${
                    isUnavailable
                      ? 'bg-gray-100 text-gray-400 cursor-not-allowed'
                      : 'bg-green-600 hover:bg-green-700 text-white shadow-sm hover:shadow-md'
                  }`}
                  onClick={(e) => {
                    if (isUnavailable) e.preventDefault()
                  }}
                >
                  <MessageCircle size={18} />
                  {isUnavailable ? 'Indisponível' : 'Atendimento via WhatsApp'}
                </a>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
