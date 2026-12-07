const admin = require('firebase-admin');
const path = require('path');

// Caminho para o arquivo de chave de serviço (ajuste se necessário)
const serviceAccountPath = path.join(__dirname, '..', 'serviceAccountKey.json');
const serviceAccount = require(serviceAccountPath);

admin.initializeApp({
  credential: admin.credential.cert(serviceAccount),
  databaseURL: 'https://<YOUR_PROJECT_ID>.firebaseio.com' // substitua pelo ID do seu projeto Firebase
});

const db = admin.firestore();

async function setClientsToActive() {
  const clientsRef = db.collection('clients');
  const snapshot = await clientsRef.get();

  let updatedCount = 0;
  const failed = [];

  snapshot.forEach(doc => {
    const data = doc.data();
    // Só altera se o status ainda não for "active"
    if (data.status !== 'active') {
      clientsRef.doc(doc.id).update({ status: 'active' })
        .then(() => {
          console.log(`✅ Cliente ${doc.id} → status = active`);
          updatedCount++;
        })
        .catch(err => {
          console.error(`❌ Falha ao atualizar cliente ${doc.id}:`, err);
          failed.push({ id: doc.id, error: err });
        });
    }
  });

  console.log(`\nResumo:`);
  console.log(`- Clientes atualizados: ${updatedCount}`);
  if (failed.length) {
    console.log(`- Falhas: ${failed.length}`);
    failed.forEach(f => console.log(`  • ${f.id}: ${f.error.message}`));
  }
}

// Executar
setClientsToActive()
  .then(() => process.exit(0))
  .catch(err => {
    console.error('Erro inesperado:', err);
    process.exit(1);
  });