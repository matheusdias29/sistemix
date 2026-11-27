import {
  collection,
  doc,
  setDoc,
  getDoc,
  getDocs,
  deleteDoc,
  onSnapshot,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore'
import { db } from '../lib/firebase'

/**
 * Coleção `plans` — cada documento é um plano de assinatura vendido aos lojistas.
 *
 * Schema:
 *  - name: string                     Nome exibido (ex.: "PLANO - START 2026")
 *  - description: string              Frase curta abaixo do nome
 *  - cycles: [{ id, label, price, enabled }]
 *        id ∈ 'monthly' | 'semiannual' | 'annual' (mesmos ids usados em invoices.js)
 *  - graceDays: number                Dias de tolerância após o vencimento
 *  - maxUsers: number                 Limite de usuários (0 = ilimitado)
 *  - features: string[]               Lista de recursos exibida ao cliente
 *  - highlight: boolean               Destacar como "recomendado"
 *  - badge: string                    Texto do selo (ex.: "Mais vendido")
 *  - order: number                    Ordem de exibição
 *  - active: boolean                  Visível para os clientes
 *  - createdAt / updatedAt: Timestamp
 */

const colRef = collection(db, 'plans')

export const CYCLE_OPTIONS = [
  { id: 'monthly', label: 'Mensal', months: 1 },
  { id: 'semiannual', label: 'Semestral', months: 6 },
  { id: 'annual', label: 'Anual', months: 12 },
]

export const cycleLabel = (id) => CYCLE_OPTIONS.find(c => c.id === id)?.label || id || '—'

/** Planos usados antes da coleção existir; também servem de seed. */
export const DEFAULT_PLANS = [
  {
    id: 'start-2026',
    name: 'PLANO - START 2026',
    description: 'O essencial para organizar sua loja.',
    cycles: [
      { id: 'monthly', label: 'Mensal', price: 99.9, enabled: true },
      { id: 'semiannual', label: 'Semestral', price: 499.9, enabled: true },
      { id: 'annual', label: 'Anual', price: 999.9, enabled: true },
    ],
    graceDays: 3,
    maxUsers: 3,
    features: [
      'Até 3 usuários',
      'Cadastro de produtos, clientes e fornecedores',
      'Controle de estoque',
      'Controle de crediário',
      'PDV completo (computador e celular)',
      'Formas de pagamento',
      'Recibos digitais',
      'Catálogo online básico',
    ],
    highlight: false,
    badge: '',
    order: 1,
    active: true,
  },
  {
    id: 'premium-2026',
    name: 'PLANO - PREMIUM 2026',
    description: 'Gestão completa para lojas em crescimento.',
    cycles: [
      { id: 'monthly', label: 'Mensal', price: 149.9, enabled: true },
      { id: 'semiannual', label: 'Semestral', price: 699.9, enabled: true },
      { id: 'annual', label: 'Anual', price: 1499.9, enabled: true },
    ],
    graceDays: 5,
    maxUsers: 5,
    features: [
      'Tudo do plano Essencial',
      'Até 5 usuários',
      'Controle de contas a pagar',
      'Cadastro de compras',
      'Importação de compras por XML',
      'Controle de taxas',
      'Controle de comissão',
      'Anexos em Ordens de Serviço',
      'Link de acompanhamento de OS',
      'Relatórios automáticos por e-mail',
    ],
    highlight: true,
    badge: 'Recomendado',
    order: 2,
    active: true,
  },
  {
    id: 'gold-2026',
    name: 'PLANO - GOLD 2026',
    description: 'Máximo desempenho com IA e suporte prioritário.',
    cycles: [
      { id: 'monthly', label: 'Mensal', price: 189.9, enabled: true },
      { id: 'semiannual', label: 'Semestral', price: 899.9, enabled: true },
      { id: 'annual', label: 'Anual', price: 1899.9, enabled: true },
    ],
    graceDays: 7,
    maxUsers: 15,
    features: [
      'Tudo do plano Profissional',
      'Até 15 usuários',
      'Controle de metas de vendas',
      'Avaliação de atendimento no recibo',
      'Relatório DRE',
      'Assistente inteligente com IA',
      'Suporte prioritário',
    ],
    highlight: false,
    badge: '',
    order: 3,
    active: true,
  },
]

const slugify = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)

const toMoney = (v) => {
  const n = typeof v === 'string' ? Number(v.replace(/\./g, '').replace(',', '.')) : Number(v)
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN
}

/** Normaliza um documento vindo do Firestore para o formato usado na UI. */
export function normalizePlan(raw) {
  if (!raw) return null
  const cyclesIn = Array.isArray(raw.cycles) ? raw.cycles : []
  const cycles = CYCLE_OPTIONS.map(opt => {
    const found = cyclesIn.find(c => c?.id === opt.id)
    return {
      id: opt.id,
      label: found?.label || opt.label,
      price: Number(found?.price || 0),
      enabled: found ? found.enabled !== false && Number(found.price) > 0 : false,
    }
  })
  return {
    id: raw.id,
    name: String(raw.name || ''),
    description: String(raw.description || ''),
    cycles,
    graceDays: Number.isFinite(Number(raw.graceDays)) ? Number(raw.graceDays) : 3,
    maxUsers: Number(raw.maxUsers || 0),
    features: Array.isArray(raw.features) ? raw.features.filter(Boolean).map(String) : [],
    highlight: !!raw.highlight,
    badge: String(raw.badge || ''),
    order: Number.isFinite(Number(raw.order)) ? Number(raw.order) : 0,
    active: raw.active !== false,
    createdAt: raw.createdAt || null,
    updatedAt: raw.updatedAt || null,
  }
}

const sortPlans = (list) =>
  [...list].sort((a, b) => (a.order - b.order) || a.name.localeCompare(b.name))

/** Valida os dados de um plano. Retorna lista de mensagens de erro (vazia = ok). */
export function validatePlan(data) {
  const errors = []
  const name = String(data?.name || '').trim()
  if (name.length < 3) errors.push('Informe um nome com pelo menos 3 caracteres.')

  const cycles = Array.isArray(data?.cycles) ? data.cycles : []
  const enabled = cycles.filter(c => c.enabled)
  if (enabled.length === 0) errors.push('Ative pelo menos um ciclo de cobrança.')
  enabled.forEach(c => {
    const price = toMoney(c.price)
    if (!Number.isFinite(price) || price <= 0) errors.push(`Preço inválido no ciclo ${cycleLabel(c.id)}.`)
  })

  const grace = Number(data?.graceDays)
  if (!Number.isInteger(grace) || grace < 0 || grace > 60) errors.push('Dias de tolerância devem ser um inteiro entre 0 e 60.')

  const maxUsers = Number(data?.maxUsers || 0)
  if (!Number.isInteger(maxUsers) || maxUsers < 0) errors.push('Limite de usuários deve ser um inteiro ≥ 0.')

  return errors
}

const toFirestore = (data) => ({
  name: String(data.name || '').trim(),
  description: String(data.description || '').trim(),
  cycles: CYCLE_OPTIONS.map(opt => {
    const c = (data.cycles || []).find(x => x.id === opt.id) || {}
    const price = toMoney(c.price)
    return {
      id: opt.id,
      label: opt.label,
      price: Number.isFinite(price) ? price : 0,
      enabled: !!c.enabled && Number.isFinite(price) && price > 0,
    }
  }),
  graceDays: Number(data.graceDays) || 0,
  maxUsers: Number(data.maxUsers) || 0,
  features: (data.features || []).map(f => String(f).trim()).filter(Boolean),
  highlight: !!data.highlight,
  badge: String(data.badge || '').trim(),
  order: Number(data.order) || 0,
  active: data.active !== false,
})

/** Escuta todos os planos em tempo real (ordenados). */
export function listenPlans(cb, onError) {
  return onSnapshot(
    colRef,
    (snap) => cb(sortPlans(snap.docs.map(d => normalizePlan({ id: d.id, ...d.data() })))),
    (err) => {
      console.error('Erro ao escutar planos:', err)
      onError?.(err)
    }
  )
}

/** Lista os planos uma vez. `onlyActive` filtra os visíveis ao cliente. */
export async function listPlans({ onlyActive = false } = {}) {
  const snap = await getDocs(colRef)
  const list = sortPlans(snap.docs.map(d => normalizePlan({ id: d.id, ...d.data() })))
  return onlyActive ? list.filter(p => p.active) : list
}

export async function getPlan(id) {
  if (!id) return null
  const snap = await getDoc(doc(db, 'plans', id))
  return snap.exists() ? normalizePlan({ id: snap.id, ...snap.data() }) : null
}

/** Cria (sem id) ou atualiza (com id) um plano. Lança Error com as mensagens de validação. */
export async function savePlan(data) {
  const errors = validatePlan(data)
  if (errors.length) throw new Error(errors.join('\n'))

  const payload = toFirestore(data)
  if (data.id) {
    await setDoc(doc(db, 'plans', data.id), { ...payload, updatedAt: serverTimestamp() }, { merge: true })
    return data.id
  }

  let id = slugify(payload.name) || `plano-${Date.now()}`
  const exists = await getDoc(doc(db, 'plans', id))
  if (exists.exists()) id = `${id}-${Date.now().toString(36)}`
  await setDoc(doc(db, 'plans', id), { ...payload, createdAt: serverTimestamp(), updatedAt: serverTimestamp() })
  return id
}

export async function setPlanActive(id, active) {
  if (!id) return
  await setDoc(doc(db, 'plans', id), { active: !!active, updatedAt: serverTimestamp() }, { merge: true })
}

export async function deletePlan(id) {
  if (!id) return
  await deleteDoc(doc(db, 'plans', id))
}

/** Duplica um plano existente como rascunho inativo. */
export async function duplicatePlan(plan) {
  if (!plan) return null
  const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = plan
  return savePlan({ ...rest, name: `${plan.name} (cópia)`, active: false, highlight: false, order: (plan.order || 0) + 1 })
}

/** Grava os planos padrão (apenas os que ainda não existem). Retorna quantos foram criados. */
export async function seedDefaultPlans() {
  const snap = await getDocs(colRef)
  const existing = new Set(snap.docs.map(d => d.id))
  const batch = writeBatch(db)
  let created = 0
  DEFAULT_PLANS.forEach(p => {
    if (existing.has(p.id)) return
    const { id, ...rest } = p
    batch.set(doc(db, 'plans', id), { ...toFirestore(rest), createdAt: serverTimestamp(), updatedAt: serverTimestamp() })
    created++
  })
  if (created) await batch.commit()
  return created
}
