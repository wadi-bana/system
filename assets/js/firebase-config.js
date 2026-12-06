import { initializeApp, getApps } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import {
  EmailAuthProvider,
  createUserWithEmailAndPassword,
  deleteUser,
  getAuth,
  onAuthStateChanged,
  reauthenticateWithCredential,
  signInWithEmailAndPassword,
  signOut,
  updatePassword
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import {
  get,
  getDatabase,
  onValue,
  ref,
  remove,
  set,
  update
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js";

const firebaseConfig = {
  apiKey: "AIzaSyB54yLr01ivy4mYJ-mtD2zNYnpFYKHqTcU",
  authDomain: "system-1-3c69a.firebaseapp.com",
  databaseURL: "https://system-1-3c69a-default-rtdb.firebaseio.com/",
  projectId: "system-1-3c69a",
  storageBucket: "system-1-3c69a.firebasestorage.app",
  messagingSenderId: "152300173375",
  appId: "1:152300173375:web:e087e30f096ff31302608a"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getDatabase(app);
const PROVISIONING_APP_NAME = "user-provisioning";
let provisioningAuth = null;

function getProvisioningAuth() {
  if (!provisioningAuth) {
    const secondaryApp =
      getApps().find(candidate => candidate.name === PROVISIONING_APP_NAME) ||
      initializeApp(firebaseConfig, PROVISIONING_APP_NAME);
    provisioningAuth = getAuth(secondaryApp);
  }
  return provisioningAuth;
}

async function authEmailForUsername(username) {
  const normalized = String(username || "").trim().toLowerCase();
  if (!normalized) throw new Error("اسم المستخدم غير صالح");

  const bytes = new TextEncoder().encode(normalized);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const localPart = Array.from(new Uint8Array(digest), byte =>
    byte.toString(16).padStart(2, "0")
  ).join("");
  return `wb-${localPart}@system-1-3c69a.firebaseapp.com`;
}

async function signInWithUsername(username, password) {
  const email = await authEmailForUsername(username);
  return signInWithEmailAndPassword(auth, email, password);
}

async function createAuthAccount(username, password) {
  const email = await authEmailForUsername(username);
  return createUserWithEmailAndPassword(getProvisioningAuth(), email, password);
}

async function cleanupProvisionedAuthAccount(user) {
  const secondaryAuth = getProvisioningAuth();
  try {
    if (secondaryAuth.currentUser?.uid === user.uid) {
      await deleteUser(secondaryAuth.currentUser);
    }
  } finally {
    if (secondaryAuth.currentUser) await signOut(secondaryAuth);
  }
}

async function finishProvisioning() {
  const secondaryAuth = getProvisioningAuth();
  if (secondaryAuth.currentUser) await signOut(secondaryAuth);
}

async function changeOwnPassword(currentPassword, newPassword) {
  const user = auth.currentUser;
  if (!user?.email) throw new Error("يجب تسجيل الدخول أولاً");

  const credential = EmailAuthProvider.credential(user.email, currentPassword);
  await reauthenticateWithCredential(user, credential);
  await updatePassword(user, newPassword);
}

async function writeDbPath(path, payload, type = "set") {
  const cleanPath = String(path || "").replace(/^\/+|\/+$/g, "");
  if (!cleanPath && type !== "update") throw new Error("مسار قاعدة البيانات غير صالح");
  if (!auth.currentUser) throw new Error("يجب تسجيل الدخول قبل حفظ البيانات.");
  if (!navigator.onLine) {
    const error = new Error("لا يوجد اتصال بالإنترنت. لم يتم حفظ التغيير.");
    window.dispatchEvent(new CustomEvent("rtdb-write-error", { detail: error }));
    throw error;
  }

  try {
    await waitForDatabaseConnection();
    const targetRef = ref(db, cleanPath);
    if (type === "remove") {
      await remove(targetRef);
    } else if (type === "update") {
      await update(targetRef, payload);
    } else {
      await set(targetRef, payload);
    }
  } catch (err) {
    window.dispatchEvent(new CustomEvent("rtdb-write-error", { detail: err }));
    throw err;
  }
}

function subscribeDbPath(path, callback, onError = console.error) {
  const cleanPath = String(path || "").replace(/^\/+|\/+$/g, "");
  return onValue(
    ref(db, cleanPath),
    snapshot => callback(snapshot.exists() ? snapshot.val() : null),
    onError
  );
}

async function fetchOnceDbPath(path) {
  const cleanPath = String(path || "").replace(/^\/+|\/+$/g, "");
  const snap = await get(ref(db, cleanPath));
  return snap.exists() ? snap.val() : null;
}

function waitForDatabaseConnection(timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    let unsubscribe = () => {};
    const timeoutId = window.setTimeout(() => {
      unsubscribe();
      reject(new Error("تعذر الاتصال المباشر بقاعدة البيانات."));
    }, timeoutMs);

    unsubscribe = onValue(
      ref(db, ".info/connected"),
      snapshot => {
        if (snapshot.val() !== true) return;
        window.clearTimeout(timeoutId);
        unsubscribe();
        resolve();
      },
      error => {
        window.clearTimeout(timeoutId);
        unsubscribe();
        reject(error);
      }
    );
  });
}

function watchAuthState(callback, onError) {
  return onAuthStateChanged(auth, callback, onError);
}

async function signOutCurrentUser() {
  if (auth.currentUser) await signOut(auth);
}

export {
  app,
  auth,
  changeOwnPassword,
  cleanupProvisionedAuthAccount,
  createAuthAccount,
  db,
  fetchOnceDbPath,
  finishProvisioning,
  signInWithUsername,
  signOutCurrentUser,
  subscribeDbPath,
  waitForDatabaseConnection,
  watchAuthState,
  writeDbPath
};
