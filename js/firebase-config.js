import { initializeApp, getApps, getApp, getAuth, initializeAuth, inMemoryPersistence, browserSessionPersistence, setPersistence, initializeFirestore, memoryLocalCache } from './sdk.js';

// Paste your Firebase Console > Project settings > Your apps > Web configuration here.
// This browser configuration is public by design. NEVER put a service-account key here.
export const firebaseConfig = {
  apiKey: '',
  authDomain: '',
  projectId: '',
  appId: ''
};

export const isConfigured = ['apiKey', 'authDomain', 'projectId', 'appId'].every(k => typeof firebaseConfig[k] === 'string' && firebaseConfig[k].trim());
export let app = null;
export let auth = null;
export let db = null;

export async function initializeFirebase() {
  if (!isConfigured) return false;
  app = getApps().some(a => a.name === '[DEFAULT]') ? getApp() : initializeApp(firebaseConfig);
  auth = getAuth(app);
  // Sessions end when the browser tab/session closes; financial data is never persisted to IndexedDB.
  await setPersistence(auth, browserSessionPersistence);
  db = initializeFirestore(app, { localCache: memoryLocalCache() });
  return true;
}

let secondaryAuth = null;
export function getStaffCreatorAuth() {
  if (!secondaryAuth) {
    const secondary = getApps().find(a => a.name === 'StaffCreatorApp') || initializeApp(firebaseConfig, 'StaffCreatorApp');
    secondaryAuth = initializeAuth(secondary, { persistence: inMemoryPersistence });
  }
  return secondaryAuth;
}
