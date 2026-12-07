import { initializeApp } from 'firebase/app'
import { initializeFirestore, collection, getDocs, getCountFromServer, query, where, orderBy, limit as fLimit } from 'firebase/firestore'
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

const norm = (v) =>
  String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase()

async function main() {
  console.log('=== Diagnóstico do histórico de clientes ===')
  await signInAnonymously(auth).then(() => console.log('✔ Autenticado.')).catch((e) => {
    console.error('❌ Auth falhou:', e.code)
    process.exit(1)
  })

  const storesSnap = await getDocs(collection(db, 'stores'))
  const stores = storesSnap.docs.map((d) => ({ id: d.id, ...d.data() }))
  if (!stores.length) { console.log('❌ Nenhuma loja.'); process.exit(1) }
  console.log('\nLojas:')
  stores.forEach((s, i) => console.log(`${i + 1}. ${s.name || s.id}`))
  const idx = parseInt(await question('\nSelecione a loja (número): ')) - 1
  const store = stores[idx]
  if (!store) { console.log('❌ Loja inválida.'); process.exit(1) }

  // Total de orders na loja (sem limit) → testa a hipótese da janela de 1000
  const countSnap = await getCountFromServer(query(collection(db, 'orders'), where('storeId', '==', store.id)))
  const totalOrders = countSnap.data().count || 0
  console.log(`\nTotal de orders na loja: ${totalOrders}`)
  if (totalOrders > 1000) {
    console.log(`⚠️ A loja tem ${totalOrders} orders; o histórico só olha os ÚLTIMOS 1000.`)
  }

  // Pega os últimos 1000 (mesma janela da função atual) e o "total" (via páginas de 1000) pra casa
  // Aqui: apenas pega os últimos 1000 (igual à função) e conta quantos têm clientId / nome
  const recent = await getDocs(
    query(collection(db, 'orders'), where('storeId', '==', store.id), orderBy('__name__', 'desc'), fLimit(1000))
  )
  const recentOrders = recent.docs.map((d) => ({ id: d.id, ...d.data() }))
  const withClientId = recentOrders.filter((o) => o.clientId && String(o.clientId).trim() !== '').length
  const withName = recentOrders.filter((o) => o.client && String(o.client).trim() !== '').length
  const isSale = recentOrders.filter((o) => (o.type || 'service_order') === 'sale').length
  const isOS = recentOrders.filter((o) => (o.type || 'service_order') === 'service_order').length
  console.log(`Últimos 1000 orders: vendas=${isSale}, O.S.=${isOS}`)
  console.log(`  - com clientId preenchido: ${withClientId}`)
  console.log(`  - com nome (client) preenchido: ${withName}`)

  // Mostra 3 amostras pra inspecionar o formato
  console.log('\n--- 3 amostras de orders (id, type, client, clientId) ---')
  recentOrders.slice(0, 3).forEach((o) => {
    console.log(`  ${o.id.slice(0,8)}… type=${o.type || 'service_order'} | client="${o.client}" | clientId=${o.clientId ?? '∅'}`)
  })

  // Pede um cliente e mostra quantos orders casam (clientId ou nome) entre os últimos 1000
  const clientName = await question('\nDigite o NOME (ou parte) de um cliente para testar: ').trim()
  if (clientName) {
    const cn = norm(clientName)
    const matches = recentOrders.filter((o) => {
      const type = o.type || 'service_order'
      if (type !== 'sale' && type !== 'service_order') return false
      return norm(o.client).includes(cn)
    })
    console.log(`\nOrders casando com "${clientName}" (nos últimos 1000): ${matches.length}`)
    matches.slice(0, 10).forEach((o) => console.log(`  ${o.id.slice(0,8)}… ${o.type} #${o.number} client="${o.client}" status=${o.status}`))
    if (matches.length === 0 && totalOrders > 1000) {
      console.log('  ⚠️ 0 aqui, mas a loja tem mais de 1000 orders — o match pode estar FORA da janela de 1000.')
    }
  }

  rl.close()
  setTimeout(() => process.exit(0), 300)
}

main().catch((e) => {
  console.error('Erro fatal:', e)
  process.exit(1)
})
