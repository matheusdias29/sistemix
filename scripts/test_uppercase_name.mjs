import { initializeApp } from 'firebase/app';
import { initializeFirestore, collection, query, where, orderBy, limit, getDocs } from 'firebase/firestore';
import { getAuth, signInAnonymously } from 'firebase/auth';

const firebaseConfig = {
  apiKey: "AIzaSyDm61fcXbemFSUIiTEATy47SBD5PvsCpaI",
  authDomain: "sixtemix.firebaseapp.com",
  projectId: "sixtemix",
  storageBucket: "sixtemix.firebasestorage.app",
  messagingSenderId: "322849102175",
  appId: "1:322849102175:web:a3aef88707c94ff257beea",
};

async function testUppercaseName() {
  if (!getApps().length) initializeApp(firebaseConfig);
  const db = initializeFirestore(getApp(), { ignoreUndefinedProperties: true }, 'sistemix');
  const auth = getAuth();
  await signInAnonymously(auth);

  const colRef = collection(db, 'clients');

  // Normalize term: lowercased and spaces removed (matches nameSearchable format)
  const rawTerm = 'teste de informacoes';
  const normalizedTerm = rawTerm.toLowerCase().replace(/\s+/g, '');

  // Query for nameSearchable between normalizedTerm and normalizedTerm + 0xF8FF
  const q = query(
    colRef,
    where('nameSearchable', '>=', normalizedTerm),
    where('nameSearchable', '<=', normalizedTerm + String.fromCharCode(0xF8FF)),
    limit(20)
  );

  try {
    const snap = await getDocs(q);
    console.log('Results for "TESTE DE INFORMAÇÕES" (normalized):', snap.size);
    snap.docs.forEach((doc, i) => {
      const data = doc.data();
      console.log(`  ${i + 1}. ${data.name} | nameSearchable: ${data.nameSearchable}`);
    });
  } catch (e) {
    console.error('Error searching:', e.message);
  }
}

testUppercaseName();
process.exit(0);