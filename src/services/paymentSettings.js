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
 * gateway de pagamento (InfinitePay) editável pelo admin em /admin,
 * sem precisar redeployar a aplicação.
 *
 * Schema (doc: settings/payments):
 *  - provider: 'infinitepay'
 *  - infinitepayHandle: string       Handle da loja no InfinitePay
 *  - infinitepayCheckoutUrl: string  Endpoint do checkout (API)
 *  - infinitepayApiKey: string       Token / API key (Bearer)
 *  - infinitepayRedirectUrl: string  URL de retorno após o pagamento
 *  - infinitepayWebhookUrl: string   URL de webhook/notificações
 *  - updatedAt: Timestamp
 */

const ref = doc(db, 'settings', 'payments')

export const DEFAULT_PAYMENT_SETTINGS = {
  provider: 'infinitepay',
  infinitepayHandle: 'sistemix-comercio',
  infinitepayCheckoutUrl: 'https://api.infinitepay.io/checkout',
  infinitepayApiKey: '',
  infinitepayRedirectUrl: 'https://sistemixcomercio.app.br/',
  infinitepayWebhookUrl: 'https://sistemixcomercio.app.br/',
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

export async function savePaymentSettings(values) {
  await setDoc(ref, {
    ...DEFAULT_PAYMENT_SETTINGS,
    ...values,
    updatedAt: serverTimestamp(),
  }, { merge: true })
}
