// Testa diretamente se há clientes no Firestore e como ficam os campos de busca
import { initializeApp, getApps } from 'firebase/app'
import {
  initializeFirestore,
  collection,
  getDocs,
  query,
  where,
  orderBy,
  limit,
} from 'firebase/firestore'
import { getAuth, signInAnonymously } from 'firebase/auth'

const firebaseConfig = {
  apiKey: "AIzaSyDm61fcXbemFSUIiTEATy47SBD5PvsCpaI",
  authDomain: "sixtemix.firebaseapp.com",
  projectId: "sixtemix",
  storageBucket: "sixtemix.firebasestorage.app",
  messagingSenderId: "322849102175",
  appId: "1:322849102175:web:a3aef88707c94ff257beea",
  measurementId: "G-W3XDS34DZ8"
}

async function main() {
  if (!getApps().length) initializeApp(firebaseConfig)
  const db = initializeFirestore(getApp(), { ignoreUndefinedProperties: true }, 'sistemix')
  const auth = getAuth()
  await signInAnonymously(auth)

  console.log('Auth UID:', auth.currentUser?.uid)

  // Listar stores disponíveis
  const storesSnap = await getDocs(collection(db, 'stores'))
  console.log('Stores count:', storesSnap.size)
  const storeIds = storesSnap.docs.map(d => ({ id: d.id, ...d.data() }))
  storeIds.forEach(s => console.log('Store:', s.id, JSON.stringify({ name: s.name, active: s.active }).slice(0, 120)))

  const sampleStoreId = storeIds[0]?.id || 'DEFAULT_STORE_ID'

  // Contagem total de clientes por store
  const colRef = collection(db, 'clients')
  for (const sid of [sampleStoreId]) {
    const q1 = query(colRef, where('storeId', '==', sid))
    const snap1 = await getDocs(q1)
    console.log(`\n--- Clients para store ${sid} ---`)
    console.log('Total docs:', snap1.size)
    const sample = []
    snap1.docs.slice(0, 3).forEach(d => {
      const raw = d.data()
      sample.push({ id: d.id, name: raw.name, nameLower: raw.nameLower, nameSearchable: raw.nameSearchable, active: raw.active })
    })
    console.log('Amostra:', JSON.stringify(sample, null, 2).slice(0, 1000))

    // Testar pesquisa por nameLower
    try {
      const qNameLower = query(colRef, where('storeId', '==', sid), orderBy('nameLower'), where('nameLower', '>=', 'teste'), where('nameLower', '<=', 'teste\x{f8ff}'), limit(10))
      const snapNameLower = await getDocs(qNameLower)
      console.log('nameLower "teste":', snapNameLower.size, 'docs')
    } catch(e) {
      console.error('nameLower erro:', e.code, e.message)
    }

    // Testar pesquisa por nameSearchable
    try {
      const qNameSearchable = query(colRef, where('storeId', '==', sid), orderBy('nameSearchable'), where('nameSearchable', '>=', 'teste'), where('nameSearchable', '<=', 'teste\x{f8ff}'), limit(10))
      const snapNameSearchable = await getDocs(qNameSearchable)
      console.log('nameSearchable "teste":', snapNameSearchable.size, 'docs')
    } catch(e) {
      console.error('nameSearchable erro:', e.code, e.message)
    }
  }
  process.exit(0)
}

import { getApp } from 'firebase/app'
main().catch(err => {
  console.error('CRITICAL ERROR:', err?.code, err?.message)
  process.exit(1)
})
