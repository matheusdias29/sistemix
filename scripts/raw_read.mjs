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

async function rawRead() {
  if (!getApps().length) initializeApp(firebaseConfig);
  const db = initializeFirestore(getApp(), { ignoreUndefinedProperties: true }, 'sistemix');
  const auth = getAuth();
  await signInAnonymously(auth);

  const colRef = collection(db, 'clients');

  try {
    const snap = await getDocs(colRef, limit(1));
    if (snap.docs.length > 0) {
      const data = snap.docs[0].data();
      console.log('Client data sample:');
      console.log('  name:', data.name);
      console.log('  nameSearchable:', data.nameSearchable);
      console.log('  has nameSearchable field:', typeof data.nameSearchable !== 'undefined');
    } else {
      console.log('No client documents found');
    }
  } catch (error) {
    console.error('Error reading clients:', error.message);
  }
}

rawRead();
process.exit(0);