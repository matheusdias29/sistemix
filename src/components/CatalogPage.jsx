import React, { useEffect, useMemo, useRef, useState } from 'react'
import { updateStore, ensureUniqueSlug } from '../services/stores'
import SaveSpinner from './SaveSpinner'

const toSlug = (v) => String(v || '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase()
  .replace(/[^a-z0-9\s-]/g, '')
  .trim()
  .replace(/\s+/g, '-')
  .replace(/-+/g, '-')
  .replace(/^-+|-+$/g, '')

// Slugs que colidem com rotas internas (admin*, comprovantes/*) nunca abrem o catálogo
const isReservedSlug = (s) => s === 'comprovantes' || s.startsWith('admin')

export default function CatalogPage({ storeId, store, onNavigate }) {
  const [catalogEnabled, setCatalogEnabled] = useState(!!(store?.catalogEnabled))
  const [slug, setSlug] = useState(store?.catalogSlug || '')
  const [outOfStock, setOutOfStock] = useState(store?.catalogOutOfStock || 'show')
  const [banners, setBanners] = useState(Array.isArray(store?.catalogBanners) ? store.catalogBanners.slice(0,10) : [])
  const [openingHours, setOpeningHours] = useState(store?.catalogOpeningHours || '')
  const [openingDays, setOpeningDays] = useState(store?.catalogOpeningDays || '')
  const [catalogWhatsapp, setCatalogWhatsapp] = useState(store?.catalogWhatsapp || '')
  const [catalogMessage, setCatalogMessage] = useState(store?.catalogMessage || '')
  const [showWarranty, setShowWarranty] = useState(!!(store?.catalogShowWarranty))
  const [showCondition, setShowCondition] = useState(!!(store?.catalogShowCondition))
  const [copyFeedback, setCopyFeedback] = useState('')
  const [saving, setSaving] = useState(false)
  const slugDirtyRef = useRef(false)
  const slugTimerRef = useRef(null)
  const slugSeqRef = useRef(0)

  useEffect(() => {
    setCatalogEnabled(!!(store?.catalogEnabled))
    if (!slugDirtyRef.current) setSlug(store?.catalogSlug || '')
    setOutOfStock(store?.catalogOutOfStock || 'show')
    setBanners(Array.isArray(store?.catalogBanners) ? store.catalogBanners.slice(0,10) : [])
    setOpeningHours(store?.catalogOpeningHours || '')
    setOpeningDays(store?.catalogOpeningDays || '')
    setCatalogWhatsapp(store?.catalogWhatsapp || '')
    setCatalogMessage(store?.catalogMessage || '')
    setShowWarranty(!!(store?.catalogShowWarranty))
    setShowCondition(!!(store?.catalogShowCondition))
  }, [store?.id, store?.catalogSlug])

  const displaySlug = useMemo(() => {
    const baseName = toSlug(store?.name || '')
    const base = slug && slug.trim() ? toSlug(slug) : baseName
    return base
  }, [slug, store?.name])

  const catalogLink = `https://sistemixcomercio.app.br/${displaySlug || ''}`

  const save = async (partial) => {
    if (!storeId) return
    await updateStore(storeId, partial)
  }

  // Garante que o slug EXIBIDO exista no banco (antes o link era derivado do
  // nome da loja, nunca salvo, e abria "Loja não encontrada").
  const ensurePersistedSlug = async () => {
    const base = displaySlug
    if (!base) return slug || ''
    const candidate = isReservedSlug(base) ? `${base}-loja` : base
    const unique = await ensureUniqueSlug(candidate, storeId)
    if (unique && unique !== slug) setSlug(unique)
    return unique || candidate
  }

  const onToggleEnabled = async () => {
    const next = !catalogEnabled
    setCatalogEnabled(next)
    try {
      if (next) {
        const unique = await ensurePersistedSlug()
        await save({ catalogEnabled: next, ...(unique ? { catalogSlug: unique } : {}) })
      } else {
        await save({ catalogEnabled: next })
      }
    } catch {
      setCatalogEnabled(!next)
      window.alert('Erro ao salvar o catálogo. Tente novamente.')
    }
  }

  const onChangeSlug = (v) => {
    const s = toSlug(v)
    slugDirtyRef.current = true
    setSlug(s)
    const seq = ++slugSeqRef.current
    if (slugTimerRef.current) clearTimeout(slugTimerRef.current)
    slugTimerRef.current = setTimeout(async () => {
      try {
        const candidate = isReservedSlug(s) ? `${s}-loja` : s
        const unique = candidate ? await ensureUniqueSlug(candidate, storeId) : ''
        if (seq !== slugSeqRef.current) return // resposta fora de ordem: ignora
        setSlug(unique)
        slugDirtyRef.current = false
        if (unique) await save({ catalogSlug: unique })
      } catch {
        if (seq === slugSeqRef.current) slugDirtyRef.current = false
      }
    }, 600)
  }

  const onCopyLink = async () => {
    try {
      const unique = await ensurePersistedSlug()
      if (unique) await save({ catalogSlug: unique })
      const link = `https://sistemixcomercio.app.br/${unique || displaySlug}`
      let copied = false
      try {
        await navigator.clipboard.writeText(link)
        copied = true
      } catch {
        const ta = document.createElement('textarea')
        ta.value = link
        ta.style.position = 'fixed'
        ta.style.opacity = '0'
        document.body.appendChild(ta)
        ta.select()
        copied = document.execCommand('copy')
        document.body.removeChild(ta)
      }
      setCopyFeedback(copied ? 'Link copiado!' : 'Não foi possível copiar. Copie o link manualmente.')
    } catch {
      setCopyFeedback('Erro ao gerar o link. Tente novamente.')
    }
    setTimeout(() => setCopyFeedback(''), 3000)
  }

  const onChangeOutOfStock = async (v) => {
    setOutOfStock(v)
    await save({ catalogOutOfStock: v })
  }

  const onChangeOpeningHours = async (v) => {
    setOpeningHours(v)
    await save({ catalogOpeningHours: v })
  }

  const onChangeOpeningDays = async (v) => {
    setOpeningDays(v)
    await save({ catalogOpeningDays: v })
  }

  const onChangeCatalogWhatsapp = async (v) => {
    setCatalogWhatsapp(v)
    await save({ catalogWhatsapp: v })
  }

  const onChangeCatalogMessage = async (v) => {
    setCatalogMessage(v)
    await save({ catalogMessage: v })
  }

  const onChangeShowWarranty = async () => {
    const next = !showWarranty
    setShowWarranty(next)
    await save({ catalogShowWarranty: next })
  }

  const onChangeShowCondition = async () => {
    const next = !showCondition
    setShowCondition(next)
    await save({ catalogShowCondition: next })
  }

  const onAddBanner = async (file) => {
    if (!file) return
    const reader = new FileReader()
    reader.onload = async () => {
      const dataUrl = reader.result
      const next = [...banners, { url: dataUrl }]
      const sliced = next.slice(0,10)
      setBanners(sliced)
      await save({ catalogBanners: sliced })
    }
    reader.readAsDataURL(file)
  }

  const onRemoveBanner = async (idx) => {
    const next = banners.filter((_, i) => i !== idx)
    setBanners(next)
    await save({ catalogBanners: next })
  }

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-lg shadow p-4">
        <div className="flex items-start justify-between">
          <div>
            <div className="text-sm font-semibold">Dados da empresa</div>
            <div className="text-xs text-gray-600 mt-1">Complete as informações da sua empresa para que seu catálogo online fique completo</div>
          </div>
          <button
            className="px-4 py-2 rounded bg-green-600 text-white text-sm font-medium"
            onClick={() => onNavigate && onNavigate('dadosEmpresa')}
          >
            Completar Dados Da Empresa
          </button>
        </div>
      </div>

      <div className="bg-white rounded-lg shadow p-4">
        <div className="text-sm font-semibold">Link do catálogo online</div>
        <div className="mt-2 grid grid-cols-1 md:grid-cols-[1fr_auto] items-center gap-2">
          <input
            value={displaySlug}
            onChange={e => onChangeSlug(e.target.value)}
            placeholder="sistemixcomercio.app.br/seuslug"
            className="w-full border rounded px-3 py-2 text-sm"
          />
          <button
            className={`px-3 py-2 rounded text-sm ${catalogEnabled ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-700'}`}
            onClick={onToggleEnabled}
          >
            {catalogEnabled ? 'Ativado' : 'Ativar Catálogo Online'}
          </button>
        </div>
        <div className="mt-2 flex items-center gap-3 text-sm">
          <a className="text-green-700 hover:underline" href={catalogLink} target="_blank" rel="noreferrer">{catalogLink}</a>
          <button className="text-green-700 hover:underline" onClick={onCopyLink}>Copiar Link</button>
          {copyFeedback && <span className="text-xs text-gray-600">{copyFeedback}</span>}
        </div>
      </div>

      <div className="bg-white rounded-lg shadow p-4">
        <div className="text-sm font-semibold">Produtos sem estoque</div>
        <div className="mt-2">
          <select
            value={outOfStock}
            onChange={e => onChangeOutOfStock(e.target.value)}
            className="w-full md:w-64 border rounded px-3 py-2 text-sm"
          >
            <option value="show">Exibir normalmente</option>
            <option value="hide">Ocultar do catálogo</option>
            <option value="disabled">Mostrar como indisponível</option>
          </select>
        </div>
      </div>

      <div className="bg-white rounded-lg shadow p-4">
        <div className="text-sm font-semibold">Horário de funcionamento</div>
        <div className="text-xs text-gray-600 mt-1">Configure os dias e horários que aparecerão no catálogo</div>
        <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">Dias de funcionamento</label>
            <input
              value={openingDays}
              onChange={e => onChangeOpeningDays(e.target.value)}
              placeholder="Ex: Seg à Sex"
              className="w-full border rounded px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">Horário</label>
            <input
              value={openingHours}
              onChange={e => onChangeOpeningHours(e.target.value)}
              placeholder="Ex: 08h - 18h"
              className="w-full border rounded px-3 py-2 text-sm"
            />
          </div>
        </div>
      </div>

      <div className="bg-white rounded-lg shadow p-4">
        <div className="text-sm font-semibold">WhatsApp para pedidos</div>
        <div className="text-xs text-gray-600 mt-1">Número que receberá as mensagens quando o cliente clicar em comprar</div>
        <div className="mt-3">
          <label className="block text-xs font-medium text-gray-700 mb-1">Número do WhatsApp (apenas números)</label>
          <input
            value={catalogWhatsapp}
            onChange={e => onChangeCatalogWhatsapp(e.target.value)}
            placeholder="Ex: 11999999999"
            className="w-full border rounded px-3 py-2 text-sm"
          />
        </div>
        <div className="mt-4">
          <label className="block text-xs font-medium text-gray-700 mb-1">Mensagem padrão ao clicar em comprar</label>
          <div className="text-[10px] text-gray-500 mb-1">Use <b>{'{produto}'}</b> onde quiser que apareça o nome do produto.</div>
          <textarea
            value={catalogMessage}
            onChange={e => onChangeCatalogMessage(e.target.value)}
            placeholder="Ex: Olá, tenho interesse no produto: {produto}"
            className="w-full border rounded px-3 py-2 text-sm h-20 resize-none"
          />
        </div>
      </div>

      <div className="bg-white rounded-lg shadow p-4">
        <div className="text-sm font-semibold">Informações exibidas no catálogo</div>
        <div className="text-xs text-gray-600 mt-1">Marque quais informações do produto você quer que apareçam no card do catálogo</div>
        <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
          <label className="flex items-center justify-between gap-3 p-3 border rounded-md">
            <div>
              <div className="text-sm font-medium text-gray-800">Tempo de garantia</div>
              <div className="text-xs text-gray-500 mt-0.5">Mostra a quantidade de meses de garantia do produto</div>
            </div>
            <button
              type="button"
              onClick={onChangeShowWarranty}
              className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${showWarranty ? 'bg-green-500' : 'bg-gray-300'}`}
            >
              <span className={`inline-block h-5 w-5 transform rounded-full bg-white transition-transform ${showWarranty ? 'translate-x-5' : 'translate-x-0.5'}`}></span>
            </button>
          </label>
          <label className="flex items-center justify-between gap-3 p-3 border rounded-md">
            <div>
              <div className="text-sm font-medium text-gray-800">Condição do produto</div>
              <div className="text-xs text-gray-500 mt-0.5">Mostra se o produto é novo, seminovo, usado, etc.</div>
            </div>
            <button
              type="button"
              onClick={onChangeShowCondition}
              className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${showCondition ? 'bg-green-500' : 'bg-gray-300'}`}
            >
              <span className={`inline-block h-5 w-5 transform rounded-full bg-white transition-transform ${showCondition ? 'translate-x-5' : 'translate-x-0.5'}`}></span>
            </button>
          </label>
        </div>
      </div>

      <div className="bg-white rounded-lg shadow p-4">
        <div className="text-sm font-semibold">Banners da loja</div>
        <div className="text-xs text-gray-600 mt-1">Adicione até 10 banners. Tamanho recomendado: <b>1280x250px</b>. Mantenha o conteúdo principal centralizado.</div>
        <div className="mt-3 grid grid-cols-2 md:grid-cols-5 gap-3">
          {banners.map((b, idx) => (
            <div key={idx} className="relative border rounded overflow-hidden h-28 bg-gray-100">
              {b?.url ? <img src={b.url} alt="" className="w-full h-full object-cover" /> : null}
              <button type="button" className="absolute top-1 right-1 bg-white rounded px-2 text-xs border" onClick={() => onRemoveBanner(idx)}>Remover</button>
            </div>
          ))}
          {banners.length < 10 && (
            <label className="border rounded flex items-center justify-center h-28 cursor-pointer bg-gray-50">
              <input type="file" className="hidden" accept="image/*" onChange={e => onAddBanner(e.target.files?.[0])} />
              <div className="text-xs text-gray-600">Adicionar imagem</div>
            </label>
          )}
        </div>
      </div>
      <div className="bg-white rounded-lg shadow p-4 mt-6">
        <div className="text-sm font-semibold">Salvar alterações</div>
        <div className="mt-3">
          <button
            className="w-full py-2 rounded bg-green-600 text-white text-sm inline-flex items-center justify-center gap-2 disabled:opacity-60"
            disabled={saving}
            onClick={async () => {
              if (saving) return
              if (window.confirm('Tem certeza que deseja salvar as alterações do catálogo online?')) {
                if (storeId) {
                  setSaving(true)
                  try {
                    const unique = await ensurePersistedSlug()
                    const partial = {
                      catalogEnabled: catalogEnabled,
                      ...(unique ? { catalogSlug: unique } : {}),
                      catalogOutOfStock: outOfStock,
                      catalogBanners: banners.length > 0 ? banners : undefined,
                      catalogOpeningHours: openingHours,
                      catalogOpeningDays: openingDays,
                      catalogWhatsapp: catalogWhatsapp,
                      catalogMessage: catalogMessage,
                      catalogShowWarranty: showWarranty,
                      catalogShowCondition: showCondition,
                    }
                    await save(partial)
                    window.alert('Alterações salvas com sucesso!')
                  } catch {
                    window.alert('Erro ao salvar alterações. Tente novamente.')
                  } finally {
                    setSaving(false)
                  }
                }
              }
            }}
          >
            {saving && <SaveSpinner />}{saving ? 'Salvando...' : 'Salvar alterações'}
          </button>
        </div>
      </div>
    </div>
  )
}
