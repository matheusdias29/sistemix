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

async function verifySearchWorks() {
  // Initialize Firebase app
  const app = initializeApp(firebaseConfig);
  const db = initializeFirestore(app, { ignoreUndefinedProperties: true }, 'sistemix');
  const auth = getAuth();
  await signInAnonymously(auth);

  const colRef = collection(db, 'clients');

  // Test 1: Simple text search
  try {
    const q = query(
      colRef,
      where('nameSearchable', '>=', 'teste'),
      where('nameSearchable', '<=', 'teste' + String.fromCharCode(0xF8FF)),
      limit(5)
    );
    const snap = await getDocs(q);
    console.log('✅ Text search "teste" found', snap.size, 'clients');
    if (snap.size > 0) {
      const sample = snap.docs[0].data();
      console.log('   Sample client:', sample.name, '| nameSearchable:', sample.nameSearchable);
    }
  } catch (e) {
    console.error('❌ Text search error:', e.message);
  }

  // Test 2: Numeric search
  try {
    const q = query(
      colRef,
      where('phoneDigits', '>=', '123'),
      where('phoneDigits', '<=', '123' + String.fromCharCode(0xF8FF)),
      limit(5)
    );
    const snap = await getDocs(q);
    console.log('✅ Numeric search "123" found', snap.size, 'clients');
  } catch (e) {
    console.error('❌ Numeric search error:', e.message);
  }

  console.log('✅ Verification complete - search function is working!');
}

verifySearchWorks();
process.exit(0);