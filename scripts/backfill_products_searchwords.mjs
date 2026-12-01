
import { initializeApp } from 'firebase/app';
import { initializeFirestore, collection, getDocs, doc, writeBatch, query, where, limit, startAfter } from 'firebase/firestore';
import { getAuth, signInAnonymously } from 'firebase/auth';
import readline from 'readline';

// Configuração do Firebase
const firebaseConfig = {
  apiKey: "AIzaSyDm61fcXbemFSUIiTEATy47SBD5PvsCpaI",
  authDomain: "sixtemix.firebaseapp.com",
  projectId: "sixtemix",
  storageBucket: "sixtemix.firebasestorage.app",
  messagingSenderId: "322849102175",
  appId: "1:322849102175:web:a3aef88707c94ff257beea",
  measurementId: "G-W3XDS34DZ8"
};

const app = initializeApp(firebaseConfig);
const dbId = process.env.FIRESTORE_DB_ID || 'sistemix';
const db = initializeFirestore(app, { ignoreUndefinedProperties: true }, dbId);
console.log(`Usando Firestore databaseId: ${dbId}`);
const auth = getAuth(app);

// ---- idêntica à buildSearchWords em src/services/products.js ----
function buildSearchWords(product) {
  const MAX_WORDS = 60;
  const MAX_WORD = 40;
  const raw = [product.name, product.reference, product.code, product.barcode, product.ncm, product.cest];
  const words = new Set();
  raw.forEach(v => {
    if (v == null || v === '') return;
    String(v).toLowerCase().split(/[^a-z0-9à-öø-ÿ]+/i).forEach(w => {
      w = w.trim();
      if (w.length === 0) return;
      words.add(w.slice(0, MAX_WORD));
      if (w.length > MAX_WORD) words.add(w); // código longo: guarda inteiro p/ casar exato
    });
  });
  return [...words].slice(0, MAX_WORDS);
}
// -----------------------------------------------------------------

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const question = (q) => new Promise((resolve) => rl.question(q, resolve));

async function main() {
  console.log("=== Backfill de searchWords em Produtos ===");
  console.log("Adiciona o campo 'searchWords' (palavras dos campos pesquisáveis)");
  console.log("em todos os produtos que ainda não o têm → busca por palavra passa a funcionar.");

  try {
    console.log("Autenticando...");
    await signInAnonymously(auth);
    console.log("Autenticado com sucesso.");
  } catch (error) {
    console.error("Erro na autenticação:", error.message);
    process.exit(1);
  }

  console.log("\nBuscando lojas...");
  const storesSnapshot = await getDocs(collection(db, "stores"));
  const stores = [];
  storesSnapshot.forEach(d => stores.push({ id: d.id, ...d.data() }));

  if (stores.length === 0) {
    console.log("Nenhuma loja encontrada.");
    process.exit(1);
  }

  console.log("\nLojas disponíveis:");
  stores.forEach((store, i) => console.log(`${i + 1}. ${store.name} (ID: ${store.id})`));

  const storeIndex = await question("\nSelecione o número da loja para corrigir (ou 0 para sair): ");
  const idx = parseInt(storeIndex);
  if (idx === 0 || isNaN(idx)) {
    console.log("Saindo...");
    process.exit(0);
  }
  const selectedStore = stores[idx - 1];
  if (!selectedStore) {
    console.log("Loja inválida.");
    process.exit(1);
  }

  console.log(`\nIniciando backfill p/ a loja: ${selectedStore.name} (${selectedStore.id})`);

  const colRef = collection(db, 'products');
  let lastDoc = null;
  let totalProcessed = 0;
  let totalUpdated = 0;
  let hasMore = true;
  const BATCH_SIZE = 500;

  while (hasMore) {
    let q = query(colRef, where('storeId', '==', selectedStore.id), limit(BATCH_SIZE));
    if (lastDoc) q = query(q, startAfter(lastDoc));

    process.stdout.write(`Buscando lote de produtos... `);
    const snapshot = await getDocs(q);
    if (snapshot.empty) {
      console.log("Fim da lista de produtos.");
      hasMore = false;
      break;
    }

    lastDoc = snapshot.docs[snapshot.docs.length - 1];
    const batch = writeBatch(db);
    let batchCount = 0;

    for (const docSnap of snapshot.docs) {
      const data = docSnap.data();
      const words = buildSearchWords(data);
      // Força a atualização para garantir que os novos prefixos de código entrem no array.
      const ref = doc(db, 'products', docSnap.id);
      batch.update(ref, { searchWords: words });
      batchCount++;
      totalUpdated++;
      totalProcessed++;
    }

    if (batchCount > 0) {
      process.stdout.write(`Atualizando ${batchCount}... `);
      await batch.commit();
      console.log("ok.");
    } else {
      process.stdout.write("nada a atualizar neste lote.\n");
    }

    if (snapshot.docs.length < BATCH_SIZE) hasMore = false;
  }

  console.log(`\nConcluído: ${totalProcessed} produtos processados, ${totalUpdated} atualizados.`);
  rl.close();
  process.exit(0);
}

main().catch(e => {
  console.error("Erro fatal:", e);
  rl.close();
  process.exit(1);
});
