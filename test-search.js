const admin = require('firebase-admin');
const { getFirestore, collection, query, where, orderBy, getDocs } = require('firebase-admin/firestore');
admin.initializeApp();
const db = getFirestore();

async function test() {
  // List active stores
  const storesSnap = await db.collection('stores').where('active', '==', true).get();
  console.log('Active stores:', storesSnap.size);
  storesSnap.forEach(d => console.log('  Store:', d.id, '| name:', d.data().name));

  if (storesSnap.empty) { console.log('No active stores!'); return; }

  const storeId = storesSnap.docs[0].id;
  console.log('\nTesting store:', storeId);

  // Sample clients
  const snap = await db.collection('clients')
    .where('storeId', '==', storeId)
    .limit(5)
    .get();
  console.log('First 5 clients:');
  snap.forEach(doc => {
    const data = doc.data();
    console.log('  name:', data.name, '| nameSearchable:', data.nameSearchable ? 'YES' : 'NO/MISSING');
  });

  // Search for TESTE DE INFORMACOES
  try {
    const q = query(
      collection(db, 'clients'),
      where('storeId', '==', storeId),
      orderBy('nameSearchable'),
      startAt('teste'),
      endAt('teste'),
      limit(10)
    );
    const res = await getDocs(q);
    console.log('\nSearch "teste":', res.size, 'results');
    res.forEach(doc => console.log('  ', doc.data().name));
  } catch(e) {
    console.log('SEARCH ERROR:', e.message);
  }
}

test().catch(console.error);
