
import { initializeApp } from 'firebase/app';
import { initializeFirestore, collection, getDocs, doc, writeBatch, query, where, limit, startAfter } from 'firebase/firestore';
import readline from 'readline';

// Configuração do Firebase (mesma config dos outros scripts)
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

// ---- idêntica à normalizeDiacritics em src/services/clients.js ----
function normalizeNameSearchable(name) {
  return String(name || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, '')
    .trim()
}
// -----------------------------------------------------------------

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const question = (q) => new Promise((resolve) => rl.question(q, resolve));

async function main() {
  console.log("=== Backfill de nameSearchable em Clientes ===");
  console.log("Este script irá adicionar o campo 'nameSearchable' em todos os clientes.");

  // Listar Lojas
  console.log("\nBuscando lojas...");
  const storesSnapshot = await getDocs(collection(db, "stores"));
  const stores = [];
  storesSnapshot.forEach(doc => {
    stores.push({ id: doc.id, ...doc.data() });
  });

  if (stores.length === 0) {
    console.log("Nenhuma loja encontrada.");
    process.exit(1);
  }

  console.log("\nLojas disponíveis:");
  stores.forEach((store, index) => {
    console.log(`${index + 1}. ${store.name} (ID: ${store.id})`);
  });

  const storeIndex = await question("\nSelecione o número da loja para corrigir (ou 0 para todas): ");
  const idx = parseInt(storeIndex);

  const targetStoreIds = idx === 0 ? stores.map(s => s.id) : [stores[idx - 1]?.id];
  if (targetStoreIds.some(id => !id)) {
    console.log("Loja inválida.");
    process.exit(1);
  }

  for (const storeId of targetStoreIds) {
    console.log(`\nProcessando loja: ${storeId}`);

    const colRef = collection(db, 'clients');
    let lastDoc = null;
    let totalProcessed = 0;
    let totalUpdated = 0;
    let hasMore = true;
    const BATCH_SIZE = 500;

    while (hasMore) {
      let q = query(colRef, where('storeId', '==', storeId), limit(BATCH_SIZE));
      if (lastDoc) {
        q = query(q, startAfter(lastDoc));
      }

      process.stdout.write(`Buscando lote... `);
      const snapshot = await getDocs(q);

      if (snapshot.empty) {
        console.log("Fim da lista de clientes.");
        hasMore = false;
        break;
      }

      lastDoc = snapshot.docs[snapshot.docs.length - 1];

      const batch = writeBatch(db);
      let batchCount = 0;

      for (const docSnap of snapshot.docs) {
        const data = docSnap.data();
        const name = data.name || '';

        if (!name) continue;

        const expectedSearchable = normalizeNameSearchable(name);

        // Se não tem nameSearchable OU se o valor está incorreto
        if (!data.nameSearchable || data.nameSearchable !== expectedSearchable) {
          const ref = doc(db, 'clients', docSnap.id);
          batch.update(ref, { nameSearchable: expectedSearchable });
          batchCount++;
          totalUpdated++;
        }
        totalProcessed++;
      }

      if (batchCount > 0) {
        process.stdout.write(`${batchCount} atualizações em batch... `);
        try {
          await batch.commit();
          console.log(`✅ Batch commitado.`);
        } catch (err) {
          console.error(`❌ Erro ao commitar batch:`, err.message);
          // Continua mesmo com erro no batch
        }
      } else {
        console.log("Nenhuma atualização necessária neste lote.");
      }

      // Pause entre lotes
      await new Promise(r => setTimeout(r, 100));
    }

    console.log(`Loja ${storeId}: ${totalProcessed} clientes processados, ${totalUpdated} atualizados.`);
  }

  console.log("\n✅ Backfill concluído!");
  rl.close();
}

main().catch(err => {
  console.error("Erro fatal:", err);
  process.exit(1);
});
