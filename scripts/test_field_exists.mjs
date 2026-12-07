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

async function testFieldExists() {
  if (!getApps().length) initializeApp(firebaseConfig);
  const db = initializeFirestore(getApp(), { ignoreUndefinedProperties: true }, 'sistemix');
  const auth = getAuth();
  await signInAnonymously(auth);

  const colRef = collection(db, 'clients');

  // Get a sample of clients to check if nameSearchable exists
  try {
    const snap = await getDocs(colRef, limit(5));
    console.log('Checking first 5 clients for nameSearchable field:');

    snap.docs.forEach((doc, i) => {
      const data = doc.data();
      console.log(`Client ${i+1}:`);
      console.log(`  name: ${data.name || 'N/A'}`);
      console.log(`  nameSearchable exists: ${typeof data.nameSearchable !== 'undefined'}`);
      if (typeof data.nameSearchable !== 'undefined') {
        console.log(`  nameSearchable value: ${data.nameSearchable}`);
      }
    });
  } catch (error) {
    console.error('Error accessing client data:', error.message);
  }
}

testFieldExists();
process.exit(0);