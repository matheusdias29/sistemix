import { addDoc, collection, serverTimestamp } from 'firebase/firestore'
import { db } from '../lib/firebase'

/**
 * Cria um job no fila para gerar cobrança PIX.
 * O frontend pode consultar o status via `syncMercadoPagoInvoicePayment`.
 * @param {string} invoiceId - ID da fatura/assinatura
 * @returns {Object} { jobId }
 */
export async function createMercadoPagoPixForInvoice(invoiceId) {
  if (!invoiceId) throw new Error('invoiceId é obrigatório')
  const colRef = collection(db, 'mp_pix_jobs')
  const res = await addDoc(colRef, {
    invoiceId,
    status: 'queued',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  })
  return { jobId: res.id }
}

/**
 * Adiciona um job na fila de sincronização de pagamento PIX.
 * @param {string} invoiceId - ID da fatura/assinatura
 * @returns {Object} { jobId }
 */
export async function syncMercadoPagoInvoicePayment(invoiceId) {
  if (!invoiceId) throw new Error('invoiceId é obrigatório')
  const colRef = collection(db, 'mp_payment_sync_jobs')
  const res = await addDoc(colRef, {
    invoiceId,
    status: 'queued',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  })
  return { jobId: res.id }
}

/**
 * Cria um cliente no Mercado Pago (para uso com cartão e PIX).
 * Armazena o clientId no documento da assinatura para futuras chamadas.
 * @param {string} ownerId - ID do dono da assinatura
 * @param {string} email - E-mail do cliente
 * @returns {Object} { clientId }
 */
export async function createMercadoPagoCustomer(ownerId, email) {
  if (!ownerId) throw new Error('ownerId é obrigatório')
  if (!email) throw new Error('email é obrigatório')
  const colRef = collection(db, 'mp_customers')
  const res = await addDoc(colRef, {
    ownerId,
    email,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  })
  return { clientId: res.id }
}

/**
 * Salva os dados do cartão no Mercado Pago (tokenização client-side).
 * NOTE: A integração completa com o SDK do Mercado Pago requer o uso do
 * `mp.loadCardToken()` no frontend. Esta função persiste o resultado
 * após o frontend gerar o token via `mp.createCardToken()`.
 * @param {string} clientId - ID do cliente criado no MP
 * @param {object} cardToken - Token gerado pelo SDK do Mercado Pago
 * @returns {Object} { paymentId }
 */
export async function saveMercadoPagoCardToken(clientId, cardToken) {
  if (!clientId) throw new Error('clientId é obrigatório')
  if (!cardToken) throw new Error('cardToken é obrigatório')
  const colRef = collection(db, 'mp_card_tokens')
  const res = await addDoc(colRef, {
    clientId,
    token: cardToken,
    status: 'active',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  })
  return { paymentId: res.id }
}

/**
 * Registra um pagamento de cartão associado a uma fatura/assinatura.
 * @param {string} invoiceId - ID da fatura/assinatura
 * @param {string} paymentId - ID do registro do token de cartão
 * @param {number} amount - Valor cobrado
 * @param {string} currency - Moeda (padrão: BRL)
 * @param {number} installments - Quantidade de parcelas
 * @returns {Object} { status }
 */
export async function recordMercadoPagoCardPayment({
  invoiceId,
  paymentId,
  amount,
  currency = 'BRL',
  installments = 1,
}) {
  if (!invoiceId) throw new Error('invoiceId é obrigatório')
  if (!paymentId) throw new Error('paymentId é obrigatório')
  if (amount <= 0) throw new Error('amount deve ser > 0')
  const colRef = collection(db, 'mp_card_payments')
  const res = await addDoc(colRef, {
    invoiceId,
    paymentId,
    amount,
    currency,
    installments,
    status: 'pending',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  })
  return { status: 'registered', id: res.id }
}