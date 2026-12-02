import { initializeApp } from "https://www.gstatic.com/firebasejs/13.2.0/firebase-app.js";
import { getDatabase, ref, set, push, onValue } from "https://www.gstatic.com/firebasejs/13.2.0/firebase-database.js";

const firebaseConfig = {
  apiKey: "AIzaSyAf0hEf8l4CnAxqegxKwvGU2SDFHSJzLec",
  authDomain: "wadi-bana-b585b.firebaseapp.com",
  databaseURL: "https://wadi-bana-b585b-default-rtdb.firebaseio.com",
  projectId: "wadi-bana-b585b",
  appId: "1:57806694102:web:bc6ee14ddc817a5a290b77"
};

const app = initializeApp(firebaseConfig);
const db = getDatabase(app);
export const systemRef = ref(db, "system");

// مثال لحفظ سجل جديد داخل قسم system
export async function addsystemRecord(data) {
  const newRef = push(systemRef);
  await set(newRef, data);
  return newRef.key;
}

// مثال للاستماع للتحديثات الفورية داخل قسم system
export function listensystem(callback) {
  return onValue(systemRef, (snapshot) => {
    callback(snapshot.val());
  });
}