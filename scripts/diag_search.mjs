
import { initializeApp } from 'firebase/app';
import { initializeFirestore, collection, getDocs, query, where, limit } from 'firebase/firestore';
import { getAuth, signInAnonymously } from 'firebase/auth';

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
const db = initializeFirestore(app, { ignoreUndefinedProperties: true }, 'sistemix');
const auth = getAuth(app);

async function main() {
  await signInAnonymously(auth);
  const snap = await getDocs(query(collection(db, 'products'), limit(10)));
  console.log(`Total de produtos lidos na amostra: ${snap.size}`);
  snap.forEach(d => {
    const data = d.data();
    if (data.name && data.name.toUpperCase().includes('TESTE')) {
      console.log('--- PRODUTO ENCONTRADO ---');
      console.log('ID:', d.id);
      console.log('Nome:', data.name);
      console.log('searchWords:', data.searchWords);
    }
  });
  process.exit(0);
}
main().catch(console.error);
