import { initializeApp } from 'firebase/app'
import { initializeFirestore, collection, getDocs, doc, updateDoc, writeBatch } from 'firebase/firestore'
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

function normalize(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
}

async function run() {
  console.log('=== INICIANDO SCRIPT DE CORREÇÃO E SANITIZAÇÃO DE CLIENTES ===')
  await signInAnonymously(auth)
  console.log('Autenticado com sucesso no Firebase.')

  const colRef = collection(db, 'clients')
  const snap = await getDocs(colRef)
  console.log(`Total de clientes na coleção: ${snap.docs.length}`)

  const storeClientsMap = new Map()

  snap.docs.forEach(document => {
    const data = document.data()
    const storeId = data.storeId || 'default'
    if (!storeClientsMap.has(storeId)) {
      storeClientsMap.set(storeId, [])
    }
    storeClientsMap.get(storeId).push({ id: document.id, ...data })
  })

  console.log(`Total de lojas encontradas: ${storeClientsMap.size}`)

  let totalUpdated = 0

  for (const [storeId, clients] of storeClientsMap.entries()) {
    console.log(`\nProcessando loja: ${storeId} (${clients.length} clientes)`)

    const usedCodes = new Set()
    clients.forEach(c => {
      const codeStr = String(c.code || '').trim()
      if (codeStr && !isNaN(codeStr)) {
        usedCodes.add(parseInt(codeStr, 10))
      }
    })

    let nextAvailableCode = 1
    const getNextCode = () => {
      while (usedCodes.has(nextAvailableCode)) {
        nextAvailableCode++
      }
      usedCodes.add(nextAvailableCode)
      return String(nextAvailableCode)
    }

    let batch = writeBatch(db)
    let batchCount = 0

    for (const client of clients) {
      let needsUpdate = false
      const updates = {}

      if (client.active === undefined || client.active === null) {
        updates.active = true
        needsUpdate = true
      }

      const currentCode = String(client.code || '').trim()
      if (!currentCode || currentCode.toUpperCase() === 'N/D') {
        const newCode = getNextCode()
        updates.code = newCode
        updates.codeLower = normalize(newCode)
        needsUpdate = true
      } else {
        const expectedCodeLower = normalize(currentCode)
        if (client.codeLower !== expectedCodeLower) {
          updates.codeLower = expectedCodeLower
          needsUpdate = true
        }
      }

      if (client.name && !client.nameLower) {
        updates.nameLower = normalize(client.name)
        needsUpdate = true
      }

      if (needsUpdate) {
        const docRef = doc(db, 'clients', client.id)
        batch.update(docRef, updates)
        batchCount++
        totalUpdated++

        if (batchCount >= 400) {
          await batch.commit()
          console.log(` -> Lote de 400 atualizações gravado com sucesso...`)
          batch = writeBatch(db)
          batchCount = 0
        }
      }
    }

    if (batchCount > 0) {
      await batch.commit()
    }
    console.log(`Loja ${storeId} processada com sucesso.`)
  }

  console.log('\n==================================================')
  console.log(`SUCESSO TOTAL! Total de clientes atualizados/sanitizados: ${totalUpdated}`)
  console.log('==================================================')
  process.exit(0)
}

run().catch(err => {
  console.error('Erro fatal no script de migração:', err)
  process.exit(1)
})
