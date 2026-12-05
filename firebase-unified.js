// Firebase Configuration - وادي بناء للنقل البري
export const firebaseConfig = Object.freeze({
  apiKey: "AIzaSyDn_hCdQCHygTCC9J-Ra53vEDbk365efzo",
  authDomain: "wadi-bina-f9a77.firebaseapp.com",
  databaseURL: "https://wadi-bina-f9a77-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "wadi-bina-f9a77",
  storageBucket: "wadi-bina-f9a77.firebasestorage.app",
  messagingSenderId: "933371493325",
  appId: "1:933371493325:web:f91655d07d11a31f47e284",
  measurementId: "G-207GHD6EPH"
});

import { initializeApp } from "https://www.gstatic.com/firebasejs/13.2.0/firebase-app.js";
import {
  getDatabase,
  ref,
  set,
  update,
  onValue,
  get
} from "https://www.gstatic.com/firebasejs/13.2.0/firebase-database.js";

// تهيئة التطبيق وقاعدة البيانات
const app = initializeApp(firebaseConfig);
const db = getDatabase(app);

const DB_ROOT_PATH = "wadi_bina_system";

// حفظ أو تحديث مسار معين (مثل: cargo/224 أو buses/0 أو كامل البيانات)
export async function syncDataToFirebase(subPath, dataObject) {
  const timestamp = Date.now();
  const dataWithTime =
    typeof dataObject === "object" && dataObject !== null && !Array.isArray(dataObject)
      ? { ...dataObject, _lastUpdated: timestamp }
      : dataObject;
  const targetPath = subPath ? `${DB_ROOT_PATH}/${subPath}` : DB_ROOT_PATH;
  try {
    await set(ref(db, targetPath), dataWithTime);
    await update(ref(db, DB_ROOT_PATH), { _lastUpdated: timestamp });
    return { synced: true };
  } catch (err) {
    console.error("فشل الرفع إلى Firebase:", err);
    return { synced: false, error: err };
  }
}

// الاستماع للتحديثات اللحظية من Firebase وتحديث الواجهة
export function subscribeToSystemData(onDataCallback) {
  const rootRef = ref(db, DB_ROOT_PATH);

  return onValue(rootRef, (snapshot) => {
    if (snapshot.exists()) {
      const remoteData = snapshot.val();
      if (typeof onDataCallback === "function") {
        onDataCallback(remoteData, { source: "firebase" });
      }
    }
  });
}

// جلب لقطة واحدة من Firebase
export async function fetchOnceFromFirebase(subPath = "") {
  const path = subPath ? `${DB_ROOT_PATH}/${subPath}` : DB_ROOT_PATH;
  const snap = await get(ref(db, path));
  return snap.exists() ? snap.val() : null;
}

export { app, db };
