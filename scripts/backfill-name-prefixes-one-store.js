#!/usr/bin/env node
/**
 * BACKILL (backfill) de namePrefixes para UMA loja só.
 *
 * Serve pra TESTAR a nova busca por "começo de cada palavra" em uma loja
 * antes de rodar em todas. Preenche o campo `namePrefixes` (array de começos
 * das palavras do nome) em todos os clientes da loja escolhida.
 *
 * COMO USAR
 * ----------
 * 1) Autentique o firebase-admin. Escolha UM destes:
 *
 *    (a) Chave de service account (mais comum):
 *        - Baixe a chave no console do Firebase (Configurações → Contas do
 *          projeto → Credenciais → Service account → Gerar nova chave privada)
 *        - Salve em algo como  C:\\...\\sistemix\\serviceAccountKey.json
 *        - Rode com a variável apontando pra ela:
 *            $env:GOOGLE_APPLICATION_CREDENTIALS = "C:\\...\\sistemix\\serviceAccountKey.json"
 *            node scripts\backfill-name-prefixes-one-store.js
 *
 *    (b) Application Default Credentials (se já rodou `gcloud auth application-default login`):
 *            node scripts\backfill-name-prefixes-one-store.js
 *
 * 2) Escolha a loja:
 *      - Interação: o script lista as lojas com um número; você digita o número.
 *      - Ou passe o storeId direto:
 *            node scripts\backfill-name-prefixes-one-store.js --store <STORE_ID>
 *
 * 3) MODO SEGURO (recomendado pra testar primeiro): nada é gravado, só mostra
 *    o que seria feito:
 *            node scripts\backfill-name-prefixes-one-store.js --dry-run
 *
 * 4) Gravar de verdade (após o dry-run parecer certo):
 *            node scripts\backfill-name-prefixes-one-store.js
 */

const fs = require('fs')
const admin = require('firebase-admin')
const { getFirestore } = require('firebase-admin/firestore')
const readline = require('readline')
const path = require('path')

const DB = 'sistemix'
const BATCH_SIZE = 500 // limite de gravações por batch do Firestore
// Project Id do Firebase (mesmo do .env → VITE_FIREBASE_PROJECT_ID).
// Passado explicitamente no initializeApp, pois o gcloud não deduz sozinho.
function readProjectIdFromEnvFile() {
  for (const fname of ['.env.local', '.env']) {
    try {
      const p = path.join(__dirname, '..', fname)
      if (fs.existsSync(p)) {
        const m = fs
          .readFileSync(p, 'utf8')
          .match(/^\s*VITE_FIREBASE_PROJECT_ID\s*=\s*(\S+)/m)
        if (m && m[1]) return m[1]
      }
    } catch {}
  }
  return null
}
const FIREBASE_PROJECT_ID =
  process.env.FIREBASE_PROJECT_ID || readProjectIdFromEnvFile() || 'sixtemix'

// ------------------------------------------------------------
// Inicialização do firebase-admin (tenta service account → ADC)
// ------------------------------------------------------------
function initAdmin() {
  const keyFile =
    process.env.SERVICE_ACCOUNT_KEY ||
    process.env.GOOGLE_APPLICATION_CREDENTIALS ||
    path.join(__dirname, '..', 'serviceAccountKey.json')

  if (fs.existsSync(keyFile)) {
    admin.initializeApp({
      projectId: FIREBASE_PROJECT_ID,
      credential: admin.cert(require(keyFile)),
    })
    console.log(`[init] Usando service account: ${keyFile} (projeto ${FIREBASE_PROJECT_ID})`)
  } else {
    // fallback: Application Default Credentials (gcloud auth application-default login)
    admin.initializeApp({
      projectId: FIREBASE_PROJECT_ID,
      credential: admin.applicationDefault(),
    })
    console.log(`[init] Usando Application Default Credentials (gcloud), projeto ${FIREBASE_PROJECT_ID}.`)
  }
}

// ------------------------------------------------------------
// Mesma lógica do front (src/services/clients.js → toPrefixes)
// Corta o nome por espaço e guarda os começos (≥2 letras) de cada palavra.
// ------------------------------------------------------------
function toPrefixes(name) {
  if (!name || typeof name !== 'string') return []
  const out = new Set()
  name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0)
    .forEach((w) => {
      for (let i = 2; i <= w.length; i++) out.add(w.slice(0, i))
    })
  return Array.from(out)
}

function arraysEqual(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b)) return false
  if (a.length !== b.length) return false
  const sa = new Set(a)
  const sb = new Set(b)
  if (sa.size !== sb.size) return false
  for (const x of sa) if (!sb.has(x)) return false
  return true
}

// ------------------------------------------------------------
// Listagem de lojas
// ------------------------------------------------------------
async function listStores(db) {
  const snap = await db.collection('stores').get()
  const stores = snap.docs.map((d) => ({
    id: d.id,
    name: d.data().name || d.data().title || '(sem nome)',
  }))
  return stores
}

async function pickStoreInteractively(stores) {
  console.log('\n=== Lojas encontradas ===')
  stores.forEach((s, i) => console.log(`  ${i + 1}. ${s.name}  (id: ${s.id})`))
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
  const ans = await new Promise((resolve) =>
    rl.question(`Qual loja? (número ${1}–${stores.length}): `, (a) => {
      rl.close()
      resolve(a.trim())
    })
  )
  const n = parseInt(ans, 10)
  if (!n || n < 1 || n > stores.length) {
    console.error(`Número inválido. Use ${1}–${stores.length}.`)
    process.exit(1)
  }
  return stores[n - 1]
}

// ------------------------------------------------------------
// Backfill de UMA loja
// ------------------------------------------------------------
async function backfillStore(db, store, dryRun) {
  console.log(
    `\n>>> Backfill "${store.name}" (id ${store.id}) ${dryRun ? '[DRY-RUN: nada será gravado]' : '[VAI GRAVAR]'}`
  )

  let lastDoc = null
  let scanned = 0
  let updated = 0
  let alreadyOk = 0
  let errors = 0
  let samples = []
  let loop = 0

  while (true) {
    loop++
    let q = db
      .collection('clients')
      .where('storeId', '==', store.id)
      .limit(BATCH_SIZE)
    if (lastDoc) q = q.startAfter(lastDoc)

    const snap = await q.get()
    if (snap.empty) break
    lastDoc = snap.docs[snap.docs.length - 1]

    const batch = db.batch()
    let inBatch = 0
    for (const doc of snap.docs) {
      scanned++
      const data = doc.data()
      if (!data.name) continue
      const expected = toPrefixes(data.name)
      if (arraysEqual(data.namePrefixes, expected)) {
        alreadyOk++
        continue
      }
      if (samples.length < 5) {
        samples.push({
          id: doc.id,
          name: data.name,
          had: Array.isArray(data.namePrefixes) ? data.namePrefixes.length : 0,
          will: expected.length,
          sample: expected.slice(0, 6),
        })
      }
      batch.update(doc.ref, { namePrefixes: expected })
      inBatch++
      updated++
    }

    if (inBatch > 0) {
      if (dryRun) {
        // dry-run: não grava, só conta
      } else {
        try {
          await batch.commit()
        } catch (err) {
          console.error(`[erro lote] ${err.message} — ${inBatch} docs deste lote não gravados`)
          errors += inBatch
        }
      }
    } else if (!dryRun) {
      // sem nada pra gravar → fim
      break
    }

    if (dryRun && snap.docs.length < BATCH_SIZE) break
    if (!dryRun) await new Promise((r) => setTimeout(r, 30))
  }

  console.log(`\n=== Resultado — loja "${store.name}" ===`)
  console.log(`  Documentos escaneados : ${scanned}`)
  console.log(`  Já corretos (pulado)  : ${alreadyOk}`)
  console.log(`  A ser/atualizados     : ${updated}${dryRun ? '  (dry-run, não gravado)' : ''}`)
  if (errors) console.log(`  Erros de gravação   : ${errors}`)
  console.log(`  Loops (batches)       : ${loop}`)

  if (samples.length) {
    console.log('\n  Exemplos (nome → prefixos que serão criados):')
    samples.forEach((s) =>
      console.log(`    ${s.name}  → ${s.sample.join(', ')} …  (total ${s.will} prefixos, tinha ${s.had})`)
    )
  }

  return { scanned, updated, alreadyOk, errors }
}

// ------------------------------------------------------------
// main
// ------------------------------------------------------------
;(async () => {
  const args = process.argv.slice(2)
  const dryRun = args.includes('--dry-run')
  const storeArgIdx = args.indexOf('--store')
  const storeIdArg = storeArgIdx !== -1 ? args[storeArgIdx + 1] : null

  initAdmin()
  const firestore = getFirestore(DB)

  const stores = await listStores(firestore)
  if (!stores.length) {
    console.error('Nenhuma loja encontrada na coleção "stores".')
    process.exit(1)
  }

  let store
  if (storeIdArg) {
    store = stores.find((s) => s.id === storeIdArg)
    if (!store) {
      console.error(`StoreId não encontrado: ${storeIdArg}`)
      process.exit(1)
    }
  } else {
    store = await pickStoreInteractively(stores)
  }

  await backfillStore(firestore, store, dryRun)

  console.log('\n[feito]')
  console.log(dryRun
    ? '  → Foi só um teste (dry-run). Rode SEM --dry-run para gravar de verdade.'
    : '  → Gravado. Agora a busca por "começo de cada palavra" funciona nessa loja.'
  )
  console.log('  → Para rodar nas demais lojas, execute esta linha:')
  console.log('      curl -H "X-Admin-Key: backfill-admin" "https://us-central1-sixtemix.cloudfunctions.net/backfillClientNamePrefixes"')
})().catch((e) => {
  console.error('\n[erro fatal]')
  console.error(e.message || e)
  if (e.message && /credential|permission|auth/i.test(e.message)) {
    console.error(
      '\n  Parece ser credencial. Defina a chave de service account:\n' +
        '    $env:GOOGLE_APPLICATION_CREDENTIALS = "C:\\...\\sistemix\\serviceAccountKey.json"\n' +
        '  (baixe a chave em: Console do Firebase → Configurações do projeto → Contas do projeto → Credenciais)\n' +
        '  ...ou rode: gcloud auth application-default login'
    )
  }
  process.exit(1)
})
