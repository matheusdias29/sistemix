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

async function verifyTestDeInformacoes() {
  if (!getApps().length) initializeApp(firebaseConfig);
  const db = initializeFirestore(getApp(), { ignoreUndefinedProperties: true }, 'sistemix');
  const auth = getAuth();
  await signInAnonymously(auth);

  const colRef = collection(db, 'clients');

  // Normalize term: lowercased and spaces removed
  const term = 'teste de informacoes';
  const normalizedTerm = term.toLowerCase().replace(/\s+/g, '');

  // Query for nameSearchable containing the normalized term
  const q = query(
    colRef,
    where('nameSearchable', '>=', normalizedTerm),
    where('nameSearchable', '<=', normalizedTerm + String.fromCharCode(0xF8FF)),
    limit(50)
  );

  try {
    const snap = await getDocs(q);
    console.log(`Results for "${term}" (normalized: "${normalizedTerm}"):`, snap.size);

    snap.docs.forEach((doc, i) => {
      const data = doc.data();
      console.log(`  ${i + 1}. ${data.name} | nameSearchable: ${data.nameSearchable}`);
      if (data.name && data.name.toUpperCase().includes('TESTE DE INFORMAÇÕES')) {
        console.log('    ✅ FOUND TESTE DE INFORMAÇÕES CLIENT!');
      }
    });

    if (snap.size === 0) {
      console.log('❌ No clients found for "TESTE DE INFORMAÇÕES" search');
    }
  } catch (error) {
    console.error('Error during search:', error.message);
  }
}

verifyTestDeInformacoes();
process.exit(0);