import { initializeApp } from 'firebase/app';
import { getApps } from 'firebase/app';
import { initializeFirestore, collection, getDocs, limit } from 'firebase/firestore';
import { getAuth, signInAnonymously } from 'firebase/auth';

const firebaseConfig = {
  apiKey: "AIzaSyDm61fcXbemFSUIiTEATy47SBD5PvsCpaI",
  authDomain: "sixtemix.firebaseapp.com",
  projectId: "sixtemix",
  storageBucket: "sixtemix.firebasestorage.app",
  messagingSenderId: "322849102175",
  appId: "1:322849102175:web:a3aef88707c94ff257beea",
};

async function checkNameFields() {
  if (!getApps().length) initializeApp(firebaseConfig);
  const app = getApp(); // get the app instance
  const db = initializeFirestore(app, { ignoreUndefinedProperties: true }, 'sistemix');
  const auth = getAuth();
  await signInAnonymously(auth);

  const colRef = collection(db, 'clients');

  // Get first 10 clients
  const snap = await getDocs(colRef, limit(10));
  console.log('Primeiros 10 clientes:');
  snap.docs.forEach((doc, i) => {
    const data = doc.data();
    console.log(`Cliente ${i + 1}:`);
    console.log(`  name: ${data.name || 'N/A'}`);
    console.log(`  nameSearchable: ${data.nameSearchable || 'N/A'}`);
    console.log(`  tem nameSearchable? ${typeof data.nameSearchable !== 'undefined'}`);
  });
}

checkNameFields().catch(console.error);