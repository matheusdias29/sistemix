import { initializeApp } from 'firebase/app'
import { initializeFirestore, collection, getDocs } from 'firebase/firestore'
import { getAuth, signInAnonymously } from 'firebase/auth'

const firebaseConfig = {
  apiKey: "AIzaSyDm61fcXbemFSUIiTEATy47SBD5PvsCpaI",
  authDomain: "sixtemix.firebaseapp.com",
  projectId: "sixtemix",
  storageBucket: "sixtemix.firebasestorage.app",
  messagingSenderId: "322849102175",
  appId: "1:322849102175:web:a3aef88707c94ff257beea"
}

const app = initializeApp(firebaseConfig)
const db = initializeFirestore(app, { experimentalForceLongPolling: true }, "sistemix")
const auth = getAuth(app)

async function run() {
  await signInAnonymously(auth)
  const colRef = collection(db, 'clients')
  const snap = await getDocs(colRef)

  let found = 0
  snap.docs.forEach(doc => {
    const data = doc.data()
    const nameStr = String(data.name || '').toLowerCase()
    if (nameStr.includes('zavaneli')) {
      found++
      console.log('==================================================')
      console.log(`[ZAVANELI ENCONTRADO] ID: ${doc.id}`)
      console.log(`  Nome:     ${data.name}`)
      console.log(`  StoreId:  ${data.storeId}`)
      console.log(`  Ativo?:   ${data.active}`)
      console.log(`  Telefone: ${data.phone || data.whatsapp || 'N/D'}`)
      console.log(`  CPF/CNPJ: ${data.cpf || data.cnpj || 'N/D'}`)
      console.log(`  Código:   ${data.code || 'N/D'}`)
    }
  })
  console.log('==================================================')
  console.log(`Total encontrado para Zavaneli: ${found}`)
  process.exit(0)
}

run().catch(err => {
  console.error(err)
  process.exit(1)
})
