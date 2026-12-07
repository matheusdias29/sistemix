import { initializeApp } from 'firebase/app';
import { initializeFirestore, collection, getDocs } from 'firebase/firestore';
import { getAuth, signInAnonymously } from 'firebase/auth';

const firebaseConfig = {
  apiKey: "AIzaSyDm61fcXbemFSUIiTEATy47SBD5PvsCpaI",
  authDomain: "sixtemix.firebaseapp.com",
  projectId: "sixtemix",
  storageBucket: "sixtemix.firebasestorage.app",
  messagingSenderId: "322849102175",
  appId: "1:322849102175:web:a3aef88707c94ff257beea",
};

async function sampleClients() {
  if (!getApps().length) initializeApp(firebaseConfig);
  const db = initializeFirestore(getApp(), { ignoreUndefinedProperties: true }, 'sistemix');
  const auth = getAuth();
  await signInAnonymously(auth);

  const colRef = collection(db, 'clients');

  // Get first 10 clients
  const snap = await getDocs(colRef, limit(10));
  console.log('Sample clients (first 10):');
  snap.docs.forEach((doc, i) => {
    const data = doc.data();
    console.log(`Client ${i + 1}:`);
    console.log(`  name: ${data.name || 'N/A'}`);
    console.log(`  nameSearchable: ${data.nameSearchable || 'N/A'}`);
    console.log(`  has nameSearchable: ${typeof data.nameSearchable !== 'undefined'}`);
  });
}

sampleClients();
process.exit(0);