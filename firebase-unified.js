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

const LOCAL_STORAGE_KEY = "wadi_bina_system_data_v1";
const QUEUE_STORAGE_KEY = "wadi_bina_pending_queue_v1";
const DB_ROOT_PATH = "wadi_bina_system";

// قراءة البيانات من LocalStorage
export function getLocalData() {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (err) {
    console.error("خطأ في قراءة LocalStorage:", err);
    return null;
  }
}

// حفظ البيانات في LocalStorage
export function saveLocalData(data) {
  try {
    const payload = {
      ...data,
      _lastUpdated: Date.now()
    };
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(payload));
    return payload;
  } catch (err) {
    console.error("خطأ في حفظ LocalStorage:", err);
    return data;
  }
}

// إضافة عملية إلى طابور الانتظار عند انقطاع الإنترنت
function enqueueWrite(path, value) {
  const queue = JSON.parse(localStorage.getItem(QUEUE_STORAGE_KEY) || "[]");
  queue.push({
    path,
    value,
    queuedAt: Date.now()
  });
  localStorage.setItem(QUEUE_STORAGE_KEY, JSON.stringify(queue));
}

// تفريغ طابور الانتظار عند عودة الاتصال
export async function flushPendingQueue() {
  if (!navigator.onLine) return;
  const queue = JSON.parse(localStorage.getItem(QUEUE_STORAGE_KEY) || "[]");
  if (!queue.length) return;

  const remaining = [];
  for (const item of queue) {
    try {
      await set(ref(db, `${DB_ROOT_PATH}/${item.path}`), item.value);
    } catch (err) {
      console.warn("تعذر مزامنة عنصر من الطابور:", item.path, err);
      remaining.push(item);
    }
  }
  localStorage.setItem(QUEUE_STORAGE_KEY, JSON.stringify(remaining));
}

// حفظ أو تحديث مسار معين (مثل: cargo/224 أو buses/0 أو كامل البيانات)
export async function syncDataToFirebase(subPath, dataObject) {
  const timestamp = Date.now();
  const dataWithTime =
    typeof dataObject === "object" && dataObject !== null && !Array.isArray(dataObject)
      ? { ...dataObject, _lastUpdated: timestamp }
      : dataObject;

  // تحديث النسخة المحلية فوراً
  const currentLocal = getLocalData() || {};
  if (!subPath) {
    saveLocalData(dataWithTime);
  } else {
    const keys = subPath.split("/");
    let target = currentLocal;
    for (let i = 0; i < keys.length - 1; i++) {
      if (!target[keys[i]]) target[keys[i]] = {};
      target = target[keys[i]];
    }
    target[keys[keys.length - 1]] = dataWithTime;
    currentLocal._lastUpdated = timestamp;
    saveLocalData(currentLocal);
  }

  const targetPath = subPath ? `${DB_ROOT_PATH}/${subPath}` : DB_ROOT_PATH;

  if (!navigator.onLine) {
    enqueueWrite(subPath || "", dataWithTime);
    return { offlineQueued: true };
  }

  try {
    await set(ref(db, targetPath), dataWithTime);
    await update(ref(db, DB_ROOT_PATH), { _lastUpdated: timestamp });
    return { synced: true };
  } catch (err) {
    console.error("فشل الرفع إلى Firebase، تمت الإضافة للطابور:", err);
    enqueueWrite(subPath || "", dataWithTime);
    return { offlineQueued: true, error: err };
  }
}

// الاستماع للتحديثات اللحظية من Firebase وتحديث الواجهة
export function subscribeToSystemData(onDataCallback) {
  const rootRef = ref(db, DB_ROOT_PATH);

  // تحميل البيانات المحلية أولاً لسرعة الاستجابة
  const cached = getLocalData();
  if (cached && typeof onDataCallback === "function") {
    onDataCallback(cached, { source: "local" });
  }

  return onValue(rootRef, (snapshot) => {
    if (snapshot.exists()) {
      const remoteData = snapshot.val();
      const localData = getLocalData();

      // تجنب الكتابة فوق التعديلات المحلية الأحدث إذا لم ترفع بعد
      if (!localData || (remoteData._lastUpdated || 0) >= (localData._lastUpdated || 0)) {
        saveLocalData(remoteData);
        if (typeof onDataCallback === "function") {
          onDataCallback(remoteData, { source: "firebase" });
        }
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

// تشغيل المزامنة تلقائياً عند عودة الإنترنت
window.addEventListener("online", () => {
  flushPendingQueue();
});

export { app, db };
