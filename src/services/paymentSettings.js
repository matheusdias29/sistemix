import {
  doc,
  getDoc,
  setDoc,
  onSnapshot,
  serverTimestamp,
} from 'firebase/firestore'
import { db } from '../lib/firebase'

/**
 * Coleção `settings` — documento `payments` guarda a configuração do
 * gateway de pagamento (Mercado Pago) exclusivo para a Sistemix receber
 * as mensalidades de suas lojas clientes (não acessível pelos lojistas).
 *
 * Schema (doc: settings/payments):
 *  - provider: 'mercadopago'
 *  - mpAccessToken: string           Access Token de Produção do Mercado Pago
 *  - mpPublicKey: string             Public Key do Mercado Pago
 *  - mpWebhookSecret: string         Chave secreta para validação de webhooks (X-Signature)
 *  - mpStatementDescriptor: string   Nome na fatura (ex.: SISTEMIX)
 *  - updatedAt: Timestamp
 */

const ref = doc(db, 'settings', 'payments')

export const DEFAULT_PAYMENT_SETTINGS = {
  provider: 'mercadopago',
  mpAccessToken: '',
  mpPublicKey: '',
  mpWebhookSecret: '',
  mpStatementDescriptor: 'SISTEMIX',
}

export async function getPaymentSettings() {
  const snap = await getDoc(ref)
  if (!snap.exists()) return { ...DEFAULT_PAYMENT_SETTINGS }
  return { ...DEFAULT_PAYMENT_SETTINGS, ...snap.data() }
}

export function listenPaymentSettings(cb) {
  return onSnapshot(ref, (snap) => {
    const data = snap.exists()
      ? { ...DEFAULT_PAYMENT_SETTINGS, ...snap.data() }
      : { ...DEFAULT_PAYMENT_SETTINGS }
    cb(data)
  })
}

export async function savePaymentSettings(data) {
  await setDoc(
    ref,
    {
      ...data,
      provider: 'mercadopago',
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  )
}
