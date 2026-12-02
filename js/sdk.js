// Pin one official modular SDK version across all app instances. No bundler is used.
export { initializeApp, getApps, getApp } from 'https://www.gstatic.com/firebasejs/12.0.0/firebase-app.js';
export {
  getAuth, initializeAuth, inMemoryPersistence, browserSessionPersistence, setPersistence,
  onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  signOut, deleteUser, sendPasswordResetEmail
} from 'https://www.gstatic.com/firebasejs/12.0.0/firebase-auth.js';
export {
  initializeFirestore, memoryLocalCache, collection, doc, query, where, onSnapshot,
  getDocFromServer, getDocsFromServer, runTransaction, serverTimestamp, Timestamp,
  setDoc, updateDoc, deleteDoc, writeBatch
} from 'https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js';
