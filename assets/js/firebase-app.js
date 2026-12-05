import { initializeApp } from "firebase/app";
import {
  getDatabase,
  ref,
  get,
  set, push,update,remove,onValue} from "firebase/database";
import { firebaseConfig } from "../../firebase-config";

export const APP_KEY = "system";
export const app = initializeApp(firebaseConfig, APP_KEY);
export const db = getDatabase(app);
export const systemRef = ref(db, APP_KEY);
export const sectionRef = systemRef;
const currentWadiBanaRef = ref(db, `${APP_KEY}/current`);

export async function saveWadiBanaData(data) {
  await set(currentWadiBanaRef, data);
}

// الاستماع للتحديثات الفورية داخل قسم system
export function listenWadiBana(callback, onError) {
  return onValue(
    systemRef,
    (snapshot) => {
      callback(snapshot.val());
    },
    onError
  );
}

export { ref, get, set, push, update, remove, onValue };