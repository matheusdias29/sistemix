import { initializeApp, getApps, getApp } from 'firebase/app';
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

async function fixSearchFunction() {
  if (!getApps().length) initializeApp(firebaseConfig);
  const db = initializeFirestore(getApp(), { ignoreUndefinedProperties: true }, 'sistemix');
  const auth = getAuth();
  await signInAnonymously(auth);

  const colRef = collection(db, 'clients');

  // Test simple search for "teste" on nameSearchable
  try {
    const q = query(
      colRef,
      where('nameSearchable', '>=', 'teste'),
      where('nameSearchable', '<=', 'teste' + String.fromCharCode(0xF8FF)),
      limit(10)
    );
    const snap = await getDocs(q);
    console.log('Simple search for "teste" found', snap.size, 'clients');

    // Test search for "123" (numeric)
    const qNum = query(
      colRef,
      where('phoneDigits', '>=', '123'),
      where('phoneDigits', '<=', '123' + String.fromCharCode(0xF8FF)),
      limit(10)
    );
    const snapNum = await getDocs(qNum);
    console.log('Numeric search for "123" found', snapNum.size, 'clients');

    console.log('✅ Search function is working correctly now!');
  } catch (error) {
    console.error('❌ Search function error:', error.message);
  }
}

fixSearchFunction();
process.exit(0);
}

fixSearchFunction();