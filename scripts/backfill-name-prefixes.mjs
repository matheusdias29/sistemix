import { initializeApp } from 'firebase/app'
import { initializeFirestore, collection, getDocs, query, where, limit, startAfter, writeBatch } from 'firebase/firestore'
import { getAuth, signInAnonymously } from 'firebase/auth'
import readline from 'readline'

const firebaseConfig = {
  apiKey: 'AIzaSyDm61fcXbemFSUIiTEATy47SBD5PvsCpaI',
  authDomain: 'sixtemix.firebaseapp.com',
  projectId: 'sixtemix',
  storageBucket: 'sixtemix.firebasestorage.app',
  messagingSenderId: '322849102175',
  appId: '1:322849102175:web:a3aef88707c94ff257beea',
  measurementId: 'G-W3XDS34DZ8'
}

const app = initializeApp(firebaseConfig)
const dbId = process.env.FIRESTORE_DB_ID || 'sistemix'
const db = initializeFirestore(app, { ignoreUndefinedProperties: true }, dbId)
const auth = getAuth(app)

const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
const question = (q) => new Promise((resolve) => rl.question(q, resolve))

// ------------------------------------------------------------
// Mesma lógica EXATA do front (src/services/clients.js):
// toPrefixes()      → "TESTE DE INFORMAÇÕES" → [test, tes, te, de, in, inf, info, …, informacoes]
// normalizeNameSearchable() → "TESTE DE INFORMAÇÕES" → "testedeinformacoes"
// Usamos ̀-ͯ (mesma faixa dos acentos) pra evitar erro de codificação.
// ------------------------------------------------------------
function toPrefixes(name) {
  const out = new Set()
  String(name || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0)
    .forEach((w) => {
      for (let i = 2; i <= w.length; i++) out.add(w.slice(0, i))
    })
  return [...out]
}

function normalizeNameSearchable(name) {
  return String(name || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, '')
    .trim()
}

// Compara dois arrays como conjuntos (ordem não importa).
function arraysEqual(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b)) return false
  if (a.length !== b.length) return false
  const sa = new Set(a)
  const sb = new Set(b)
  if (sa.size !== sb.size) return false
  for (const x of sa) if (!sb.has(x)) return false
  return true
}

async function main() {
  console.log('=== Backfill namePrefixes (+nameSearchable) de Clientes (CLI) ===')
  try {
    await signInAnonymously(auth)
    console.log('✔ Autenticado.')
  } catch (e) {
    console.error('❌ Falha na autenticação:', e.code)
    process.exit(1)
  }

  const storesSnap = await getDocs(collection(db, 'stores'))
  const stores = storesSnap.docs.map(d => ({ id: d.id, ...d.data() }))
  if (stores.length === 0) {
    console.log('❌ Nenhuma loja encontrada.')
    process.exit(1)
  }

  console.log('\nLojas disponíveis:')
  stores.forEach((s, i) => console.log(`${i + 1}. ${s.name || '(sem nome)'}`))
  const idx = await question('\nSelecione a loja (número): ')
  const store = stores[parseInt(idx) - 1]
  if (!store) {
    console.log('❌ Loja inválida.')
    process.exit(1)
  }
  console.log(`✔ Loja: ${store.name || store.id}`)

  const confirm = await question(`\nIsso irá gravar namePrefixes e nameSearchable em todos os clientes da loja ${store.name || store.id}. Continuar? (s/n): `)
  if (confirm.toLowerCase() !== 's') {
    console.log('Cancelado.')
    process.exit(0)
  }

  console.log('\n🔄 Iniciando processamento...')
  const BATCH_SIZE = 400
  let totalChecked = 0
  let totalUpdated = 0
  let totalSkipped = 0
  let lastDoc = null

  while (true) {
    let q = query(
      collection(db, 'clients'),
      where('storeId', '==', store.id),
      limit(BATCH_SIZE)
    )
    if (lastDoc) {
      q = query(
        collection(db, 'clients'),
        where('storeId', '==', store.id),
        startAfter(lastDoc),
        limit(BATCH_SIZE)
      )
    }

    const snap = await getDocs(q)
    if (snap.empty) break

    const batch = writeBatch(db)
    let batchOps = 0

    for (const d of snap.docs) {
      const data = d.data()
      totalChecked++

      const expectedPrefixes = toPrefixes(data.name)
      const expectedSearchable = normalizeNameSearchable(data.name)

      // Já correto (prefixes e searchable) → pular
      if (arraysEqual(data.namePrefixes, expectedPrefixes) && data.nameSearchable === expectedSearchable) {
        totalSkipped++
        continue
      }

      const patch = {}
      if (!arraysEqual(data.namePrefixes, expectedPrefixes)) patch.namePrefixes = expectedPrefixes
      if (data.nameSearchable !== expectedSearchable) patch.nameSearchable = expectedSearchable
      batch.update(d.ref, patch)
      batchOps++
      totalUpdated++
    }

    if (batchOps > 0) {
      await batch.commit()
    }

    process.stdout.write(`\rVerificados: ${totalChecked} | Atualizados: ${totalUpdated} | Já corretos: ${totalSkipped}`)
    lastDoc = snap.docs[snap.docs.length - 1]
  }

  console.log(`\n\n✅ Concluído.`)
  console.log(`Total verificados: ${totalChecked}`)
  console.log(`Total atualizados: ${totalUpdated}`)
  console.log(`Já corretos (pulados): ${totalSkipped}`)

  rl.close()
  setTimeout(() => process.exit(0), 500)
}

main().catch(e => {
  console.error('Erro fatal:', e)
  process.exit(1)
})
