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

async function testSearchTerms() {
  if (!getApps().length) initializeApp(firebaseConfig);
  const db = initializeFirestore(getApp(), { ignoreUndefinedProperties: true }, 'sistemix');
  const auth = getAuth();
  await signInAnonymously(auth);

  const colRef = collection(db, 'clients');

  // Test terms the user mentioned
  const terms = ['INFORMAÇÕES', 'TESTE', 'DE', 'teste', 'Teste', 'teste de', 'teste de informacoes', 'de', 'informacoes'];

  console.log('Testing search terms:');
  for (const term of terms) {
    try {
      // Normalize term for search
      const normalizedTerm = term.toLowerCase().trim();

      // For text search, we need to check if there's a client with name containing the term
      // Since we have nameSearchable field, we'll search for it
      const q = query(
        colRef,
        where('nameSearchable', '>=', normalizedTerm),
        where('nameSearchable', '<=', normalizedTerm + String.fromCharCode(0xF8FF)),
        limit(10)
      );

      const snap = await getDocs(q);
      console.log(`  "${term}" → ${snap.size} results`);

      // Check if any result contains "TESTE DE INFORMAÇÕES" in the name
      for (const doc of snap.docs) {
        const data = doc.data();
        if (data.name && data.name.toUpperCase().includes('TESTE DE INFORMAÇÕES')) {
          console.log(`    ✅ FOUND: ${data.name}`);
          break;
        }
      }

    } catch (error) {
      console.log(`  "${term}" → ERROR: ${error.message}`);
    }
  }

  console.log('✅ Search term testing completed!');
}

testSearchTerms();
process.exit(0);