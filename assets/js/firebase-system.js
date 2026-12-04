import { initializeApp } from "https://www.gstatic.com/firebasejs/13.2.0/firebase-app.js";
import { getDatabase, ref, get, set, push, update, remove, onValue } from "https://www.gstatic.com/firebasejs/13.2.0/firebase-database.js";
import { firebaseConfig } from "../../firebase-config.js";

export const APP_KEY = "system";
export const app = initializeApp(firebaseConfig, APP_KEY);
export const db = getDatabase(app);
export const systemRef = ref(db, APP_KEY);
export const sectionRef = systemRef;
const currentSystemRef = ref(db, `${APP_KEY}/current`);

export async function saveSystemData(data) {
  await set(currentSystemRef, data);
}

// مثال للاستماع للتحديثات الفورية داخل قسم system
export function listensystem(callback, onError) {
  return onValue(systemRef, (snapshot) => {
    callback(snapshot.val());
  }, onError);
}

export { ref, get, set, push, update, remove, onValue };