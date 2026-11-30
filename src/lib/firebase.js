import { initializeApp } from 'firebase/app'
import { initializeFirestore } from 'firebase/firestore'
import { getStorage } from 'firebase/storage'
import { getAuth, signInAnonymously, onAuthStateChanged, signOut } from 'firebase/auth'
import { getFunctions } from 'firebase/functions'

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MSG_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID,
  databaseURL: import.meta.env.VITE_FIREBASE_DATABASE_URL,
}

const app = initializeApp(firebaseConfig)
export const db = initializeFirestore(app, {
  experimentalForceLongPolling: false,
  useFetchStreams: true,
  ignoreUndefinedProperties: true,
}, "sistemix")
export const storage = getStorage(app)
export const functions = getFunctions(app)

// Auth: realiza login anônimo automático para cumprir regras que exigem request.auth
export const auth = getAuth(app)

/**
 * Renova a sessão anônima do Firebase para obter um ID token fresco.
 * Chame após o login do app (email/senha próprio) para garantir que o
 * Firestore tenha auth válida para os dados da loja.
 */
export async function ensureFreshToken() {
  try {
    await signOut(auth)
  } catch {}
  // signInAnonymously resolve com um UserCredential — o User está em .user
  const cred = await signInAnonymously(auth)
  const fbUser = cred.user
  await fbUser.getIdToken()
  return fbUser
}

/**
 * Aguarda o Firebase Auth estar com um usuário autenticado e o token de ID
 * disponível, para que as requisições ao Firestore sejam autenticadas.
 * Resolve imediatamente se já houver usuário com token pronto; caso contrário,
 * aguarda a próxima mudança de estado de auth.
 */
export async function waitForAuthToken() {
  const user = auth.currentUser
  if (user) {
    try {
      await user.getIdToken()
      return
    } catch {}
  }
  return new Promise((resolve) => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (fbUser) {
        try {
          await fbUser.getIdToken()
        } catch {}
        unsub()
        resolve()
      }
    })
  })
}

// Inicializa o login anônimo (não bloqueia o app)
try {
  signInAnonymously(auth)
    .then((cred) => cred.user.getIdToken())
    .then(() => {
      console.info('Autenticação anônima ativa')
    })
    .catch((err) => {
      console.warn('Falha no login anônimo:', err?.code || err?.message)
    })
} catch (e) {
  console.warn('Erro inesperado ao iniciar login anônimo:', e?.message)
}
