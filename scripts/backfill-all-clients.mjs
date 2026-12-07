import { initializeApp, getApps, getApp } from 'firebase/app';
import { initializeFirestore, collection, getDocs, doc, writeBatch, query, where, orderBy, limit, startAfter } from 'firebase/firestore';
import { getAuth, signInAnonymously } from 'firebase/auth';

const firebaseConfig = {
  apiKey: "AIzaSyDm61fcXbemFSUIiTEATy47SBD5PvsCpaI",
  authDomain: "sixtemix.firebaseapp.com",
  projectId: "sixtemix",
  storageBucket: "sixtemix.firebasestorage.app",
  messagingSenderId: "322849102175",
  appId: "1:322849102175:web:a3aef88707c94ff257beea",
};

function normalizeNS(name) {
  return String(name || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, '')
    .trim();
}

async function main() {
  if (!getApps().length) initializeApp(firebaseConfig);
  const db = initializeFirestore(getApp(), { ignoreUndefinedProperties: true }, 'sistemix');
  const auth = getAuth();
  await signInAnonymously(auth);

  const storesSnap = await getDocs(collection(db, 'stores'));
  const allStores = storesSnap.docs.map(d => ({ id: d.id, name: d.data().name }));
  console.log('Total stores:', allStores.length);

  let grandTotalUpdated = 0;

  for (const s of allStores) {
    console.log(`\nStore: ${s.name} (${s.id})`);
    let batch = null;
    let count = 0;
    let updated = 0;
    let lastDoc = null;
    const colRef = collection(db, 'clients');

    while (true) {
      let snap;
      try {
        if (lastDoc) {
          snap = await getDocs(query(
            colRef,
            where('storeId', '==', s.id),
            orderBy('nameLower'),
            startAfter(lastDoc),
            limit(500)
          ));
        } else {
          snap = await getDocs(query(
            colRef,
            where('storeId', '==', s.id),
            orderBy('nameLower'),
            limit(500)
          ));
        }
      } catch (e) {
        console.error('Query error:', e.message);
        break;
      }
      if (!snap || snap.empty) break;

      lastDoc = snap.docs[snap.docs.length - 1];

      for (const d of snap.docs) {
        const r = d.data();
        if (!r.nameSearchable && r.name) {
          if (!batch) batch = writeBatch(db);
          batch.update(doc(db, 'clients', d.id), { nameSearchable: normalizeNS(r.name) });
          updated++;
        }
        count++;
      }

      if (batch && updated % 5000 === 0) {
        await batch.commit();
        batch = null;
        console.log(`  committed at ${updated}`);
      }

      if (snap.docs.length < 500) break;
    }

    if (batch) {
      await batch.commit();
      console.log('  final commit');
    }

    console.log(`Scanned: ${count} | Updated: ${updated}`);
    grandTotalUpdated += updated;
  }

  console.log(`\nGrand total updated: ${grandTotalUpdated}`);
  process.exit(0);
}

main().catch(err => {
  console.error('CRITICAL:', err.code, err.message);
  process.exit(1);
});
