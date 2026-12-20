// Regras financeiras compartilhadas (DRE, caixa, dashboard).
// Fonte única para: valor do desconto, status faturado e datas locais.
// Datas de calendário são sempre no fuso local do navegador
// (America/Sao_Paulo para as lojas): nunca derivar o dia via UTC,
// senão registros após as 21h caem no dia seguinte.

export function normalizeStatus(s) {
  return String(s || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

const NOT_BILLED = ['cancelad', 'pedido', 'orcamento', 'condicional', 'iniciado', 'aberto', 'pendente']

// Venda faturada: status final de venda (inclui os gravados pelo PDV:
// Venda, Cliente Final, Cliente Lojista, Finalizado, Pago, Faturada...).
export function isBilledSaleStatus(rawStatus) {
  const s = normalizeStatus(rawStatus)
  if (!s) return false
  if (NOT_BILLED.some((x) => s.includes(x))) return false
  if (s.includes('os ') || s.startsWith('os')) return false
  return (
    s === 'venda' ||
    s === 'finalizado' ||
    s === 'pago' ||
    s.includes('cliente final') ||
    s.includes('cliente lojista') ||
    s.includes('cliente logista') ||
    s.includes('faturad')
  )
}

// OS faturada: finalizada/faturada (qualquer variação com cliente ou não).
export function isBilledOSStatus(rawStatus) {
  const s = normalizeStatus(rawStatus)
  if (!s) return false
  if (s.includes('cancelad')) return false
  return s.includes('faturad') || s.includes('finalizad')
}

// Valor monetário do desconto gravado no pedido.
// Venda grava objeto { type: 'fixed'|'percent', value } e o total já
// vem líquido; OS grava número. Number(objeto) = NaN era a causa do
// DRE zerado. Para percentual sem base conhecida, usa o total líquido
// para recompor: desconto = total * p / (100 - p).
export function discountAmount(order) {
  const d = order?.discount
  if (d == null) return 0
  if (typeof d === 'number') return Number.isFinite(d) ? d : 0
  if (typeof d === 'object') {
    const value = Number(d.value || 0)
    if (!Number.isFinite(value) || value <= 0) return 0
    if (d.type === 'fixed') return value
    if (d.type === 'percent') {
      const base = Number(order.totalProducts ?? order.subtotal ?? 0)
      if (base > 0) return Math.round(base * (value / 100) * 100) / 100
      const total = Number(order.total || order.valor || 0)
      if (total > 0 && value < 100) return Math.round((total * value) / (100 - value) * 100) / 100
      return 0
    }
    return 0
  }
  const n = Number(d)
  return Number.isFinite(n) ? n : 0
}

// Soma dos pagamentos recebidos (o que entra no caixa).
export function paymentsTotal(order) {
  const pays = Array.isArray(order?.payments) ? order.payments : []
  return pays.reduce((acc, p) => {
    if (p?.subtractFromCash === false) return acc
    const amount = Number(p?.amount || 0)
    if (p?.methodCode === 'valor_negativo' || p?.methodCode === 'vale') return acc - Math.abs(amount)
    return acc + amount
  }, 0)
}

// 'YYYY-MM-DD' do dia local (nunca UTC).
export function localDateKey(date) {
  const d = date instanceof Date ? date : parseLocalDate(date)
  if (!d) return ''
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function todayLocalKey() {
  return localDateKey(new Date())
}

// Converte qualquer formato gravado em Date local.
// String só-data 'YYYY-MM-DD' é meia-noite LOCAL (new Date(str) seria
// UTC e voltaria um dia no Brasil). Timestamp/ISO com hora mantém o instante.
export function parseLocalDate(raw) {
  if (!raw) return null
  if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? null : raw
  if (typeof raw.toDate === 'function') {
    const d = raw.toDate()
    return d && !Number.isNaN(d.getTime()) ? d : null
  }
  if (typeof raw === 'number') {
    const d = new Date(raw)
    return Number.isNaN(d.getTime()) ? null : d
  }
  if (typeof raw === 'string') {
    const s = raw.trim()
    const onlyDate = s.match(/^(\d{4})-(\d{2})-(\d{2})$/)
    if (onlyDate) return new Date(Number(onlyDate[1]), Number(onlyDate[2]) - 1, Number(onlyDate[3]))
    const br = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/)
    if (br) return new Date(Number(br[3]), Number(br[2]) - 1, Number(br[1]))
    const d = new Date(s)
    return Number.isNaN(d.getTime()) ? null : d
  }
  return null
}
