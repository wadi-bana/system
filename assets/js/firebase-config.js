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
const OFFLINE_QUEUE_KEY = "WADI_BINA_RTDB_QUEUE_V1";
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

function readQueue() {
  try {
    const raw = JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || "[]");
    if (!Array.isArray(raw) || raw.some(op =>
      !op || typeof op.uid !== "string" || typeof op.path !== "string"
    )) {
      throw new Error("صيغة طابور المزامنة المحلي غير صالحة.");
    }
    return raw;
  } catch (error) {
    console.error("تعذر قراءة طابور المزامنة المحلي:", error);
    throw error;
  }
}

function writeQueue(queue) {
  try {
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue));
  } catch (err) {
    console.error("تعذر حفظ طابور المزامنة المحلي:", err);
    throw err;
  }
}

function enqueueOperation(op) {
  const queue = readQueue();
  queue.push({ ...op, queuedAt: Date.now() });
  writeQueue(queue);
}

async function applyRemoteOperation(op) {
  if (!auth.currentUser || auth.currentUser.uid !== op.uid) {
    throw new Error("تعذر تنفيذ عملية مؤجلة: يجب تسجيل الدخول بالحساب نفسه.");
  }

  const targetRef = ref(db, op.path);
  if (op.type === "remove") {
    await remove(targetRef);
  } else if (op.type === "update") {
    await update(targetRef, op.payload);
  } else {
    await set(targetRef, op.payload);
  }
}

async function writeDbPath(path, payload, type = "set") {
  const cleanPath = String(path || "").replace(/^\/+|\/+$/g, "");
  const uid = auth.currentUser?.uid;
  if (!cleanPath && type !== "update") throw new Error("مسار قاعدة البيانات غير صالح");
  if (!uid) throw new Error("يجب تسجيل الدخول قبل حفظ البيانات.");

  const operation = { uid, path: cleanPath, payload, type };
  if (!navigator.onLine) {
    enqueueOperation(operation);
    window.dispatchEvent(new CustomEvent("rtdb-write-queued"));
    return { queued: true };
  }

  try {
    await applyRemoteOperation(operation);
    return { queued: false };
  } catch (err) {
    window.dispatchEvent(new CustomEvent("rtdb-write-error", { detail: err }));
    throw err;
  }
}

async function flushOfflineQueue() {
  if (!navigator.onLine || !auth.currentUser) return;

  const uid = auth.currentUser.uid;
  const queue = readQueue();
  if (!queue.length) return;

  const remaining = [];
  for (const op of queue) {
    if (op.uid !== uid) {
      remaining.push(op);
      continue;
    }
    try {
      await applyRemoteOperation(op);
    } catch (err) {
      remaining.push(op);
      window.dispatchEvent(new CustomEvent("rtdb-write-error", { detail: err }));
      break;
    }
  }
  writeQueue(remaining);
}

function getPendingWriteCount() {
  return readQueue().length;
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

function watchAuthState(callback, onError) {
  return onAuthStateChanged(auth, callback, onError);
}

async function signOutCurrentUser() {
  if (auth.currentUser) await signOut(auth);
}

window.addEventListener("online", () => {
  flushOfflineQueue().catch(err => {
    console.error("تعذر إرسال العمليات المؤجلة:", err);
  });
});

export {
  app,
  auth,
  changeOwnPassword,
  cleanupProvisionedAuthAccount,
  createAuthAccount,
  db,
  fetchOnceDbPath,
  finishProvisioning,
  flushOfflineQueue,
  getPendingWriteCount,
  signInWithUsername,
  signOutCurrentUser,
  subscribeDbPath,
  watchAuthState,
  writeDbPath
};
