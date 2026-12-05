import { initializeApp } from "firebase/app";
import {
  getDatabase,
  ref,
  get,
  set, push,update,remove,onValue} from "firebase/database";
import { firebaseConfig } from "../../firebase-config";

export const APP_KEY = "wadi bana";
export const app = initializeApp(firebaseConfig, APP_KEY);
export const db = getDatabase(app);
export const wadiBanaRef = ref(db, APP_KEY);
export const sectionRef = wadiBanaRef;
const currentWadiBanaRef = ref(db, `${APP_KEY}/current`);

export async function saveWadiBanaData(data) {
  await set(currentWadiBanaRef, data);
}

// الاستماع للتحديثات الفورية داخل قسم wadi bana
export function listenWadiBana(callback, onError) {
  return onValue(
    wadiBanaRef,
    (snapshot) => {
      callback(snapshot.val());
    },
    onError
  );
}

export { ref, get, set, push, update, remove, onValue };