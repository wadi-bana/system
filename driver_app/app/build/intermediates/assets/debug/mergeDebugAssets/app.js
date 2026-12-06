import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import { getAuth, signInWithEmailAndPassword, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import { getDatabase, ref, get, set, update, onValue } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js";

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
const root = "wadi_bina_system";

const state = { uid: null, profile: null, lookups: {}, expenses: {}, operations: {}, selectedRecord: null };
const $ = id => document.getElementById(id);
const number = value => Number(value) || 0;

async function usernameEmail(username) {
  const normalized = String(username).trim().toLowerCase();
  const bytes = new TextEncoder().encode(normalized);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const local = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
  return `wb-${local}@system-1-3c69a.firebaseapp.com`;
}

function showPage(id) {
  document.querySelectorAll(".page").forEach(page => page.classList.toggle("hidden", page.id !== id));
  document.querySelectorAll(".bottom-nav button").forEach(button => button.classList.toggle("active", button.dataset.page === id));
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function setConnection(online, message) {
  const el = $("connectionState");
  el.textContent = message || (online ? "متصل بقاعدة البيانات" : "لا يوجد اتصال — لم يتم تأكيد الحفظ");
  el.classList.toggle("offline", !online);
}

async function write(path, payload, mode = "set") {
  if (!navigator.onLine) throw new Error("لا يوجد اتصال بالإنترنت. لم يتم حفظ التغيير.");
  const target = ref(db, path);
  if (mode === "update") await update(target, payload);
  else await set(target, payload);
}

async function handleLogin(event) {
  event.preventEvent?.();
  event.preventDefault();
  $("loginError").textContent = "";
  try {
    const email = await usernameEmail($("loginUsername").value);
    await signInWithEmailAndPassword(auth, email, $("loginPassword").value);
  } catch (error) {
    $("loginError").textContent = "تعذر تسجيل الدخول. تحقق من اسم المستخدم وكلمة المرور.";
  }
}

async function loadProfile(user) {
  const snap = await get(ref(db, `${root}/users/${user.uid}`));
  if (!snap.exists()) throw new Error("ملف المستخدم غير موجود.");
  const profile = snap.val();
  if (profile.active !== true || !["سائق", "driver"].includes(profile.role)) throw new Error("الحساب غير نشط أو ليس حساب سائق.");
  state.uid = user.uid;
  state.profile = profile;
  $("loginView").classList.add("hidden");
  $("driverView").classList.remove("hidden");
  $("profileName").textContent = profile.username || "السائق";
  $("profileBranch").textContent = profile.branch || "فرع";
  startSubscriptions();
}

function startSubscriptions() {
  const uid = state.uid;
  onValue(ref(db, `${root}/driverOperations/${uid}/lookups`), snap => {
    state.lookups = snap.exists() ? snap.val() : {};
    renderLookups();
  }, error => setConnection(false, "تعذر تحميل البيانات المصرح بها."));
  onValue(ref(db, `${root}/driverOperations/${uid}/expenses`), snap => {
    state.expenses = snap.exists() ? snap.val() : {};
    renderExpenses();
  }, error => setConnection(false, "تعذر تحميل المصروفات."));
  for (const kind of ["tickets", "cargoInvoices", "debtInvoices", "collections", "paymentReceipts"]) {
    onValue(ref(db, `${root}/driverOperations/${uid}/${kind}`), snap => {
      state.operations[kind] = snap.exists() ? snap.val() : {};
      renderRecent();
    });
  }
  onValue(ref(db, ".info/connected"), snap => setConnection(snap.val() === true));
}

function tripEntries() {
  return Object.entries(state.lookups.trips || {}).map(([id, trip]) => ({ id, ...trip }));
}

function currentTrip() {
  const trips = tripEntries().filter(trip => trip.status !== "غادرت الرحلة");
  trips.sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
  return trips[0] || null;
}

function renderLookups() {
  const trip = currentTrip();
  $("currentTripTitle").textContent = trip ? `${trip.route || "رحلة"} — ${trip.date || "-"}` : "لا توجد رحلة حالية";
  fillTripSelects(trip?.id);
  if (!$("ticketId").dataset.initialized) {
    $("ticketId").value = state.lookups.meta?.nextTicketNo || "";
    $("ticketId").dataset.initialized = "true";
  }
  if (!$("cargoId").dataset.initialized) {
    $("cargoId").value = state.lookups.meta?.nextCargoNo || "";
    $("cargoId").dataset.initialized = "true";
  }
  if (!$("debtId").dataset.initialized) {
    $("debtId").value = state.lookups.meta?.nextDebtInvNo || "";
    $("debtId").dataset.initialized = "true";
  }
  const tripId = trip?.id;
  const expenses = Object.values(state.expenses).filter(e => e.tripId === tripId);
  const total = expenses.reduce((sum, e) => sum + number(e.amount), 0);
  $("tripExpenses").textContent = `${total} AED`;
  renderExpenses();
}

function fillTripSelects(selectedId) {
  const options = tripEntries().map(trip => `<option value="${trip.id}">${trip.date || "-"} — ${trip.route || trip.id}</option>`).join("");
  for (const id of ["ticketTrip", "cargoTrip", "expenseTrip"]) {
    const select = $(id);
    if (select) {
      select.innerHTML = options;
      if (selectedId) select.value = selectedId;
    }
  }
}

function renderExpenses() {
  const trip = currentTrip();
  const rows = Object.entries(state.expenses).sort((a, b) => number(b[1].createdAt) - number(a[1].createdAt));
  $("expenseList").innerHTML = rows.length ? rows.map(([id, e]) => {
    const editable = trip && e.tripId === trip.id && e.status !== "processed";
    return `<div class="operation-row"><span>${e.desc || "مصروف"}<br><small>${tripEntries().find(t => t.id === e.tripId)?.route || e.tripId}</small></span><b>${number(e.amount)} AED</b><span class="${editable ? "unpaid" : "paid"}">${editable ? "قابل للإضافة للرحلة الحالية" : "سجل سابق للقراءة"}</span></div>`;
  }).join("") : "لا توجد مصروفات مسجلة.";
  const currentExpenses = Object.values(state.expenses).filter(e => trip && e.tripId === trip.id);
  $("tripExpenses").textContent = `${currentExpenses.reduce((sum, e) => sum + number(e.amount), 0)} AED`;
  $("tripDue").textContent = `${currentExpenses.reduce((sum, e) => sum + number(e.amount), 0)} AED`;
}

function renderRecent() {
  const rows = [];
  for (const kind of ["tickets", "cargoInvoices", "debtInvoices", "collections", "paymentReceipts"]) {
    for (const [id, item] of Object.entries(state.operations[kind] || {})) {
      rows.push({ id, kind, item });
    }
  }
  rows.sort((a, b) => number(b.item.createdAt || b.item.timestamp) - number(a.item.createdAt || a.item.timestamp));
  $("recentOperations").innerHTML = rows.length ? rows.slice(0, 8).map(({ kind, item }) => {
    const label = kind === "collections" ? "تحصيل" : kind === "paymentReceipts" ? "إيصال" : kind === "tickets" ? "تذكرة" : kind === "cargoInvoices" ? "شحن" : "فاتورة آجلة";
    const status = item.status === "processed" ? "تمت المزامنة" : "بانتظار المزامنة";
    return `<div class="operation-row"><span>${label} #${item.record?.id || item.sourceId || ""}</span><span class="${status === "تمت المزامنة" ? "paid" : "unpaid"}">${status}</span></div>`;
  }).join("") : "لا توجد عمليات بعد.";
}

async function createOperation(kind, payload) {
  const operationId = `${kind}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  await write(`${root}/driverOperations/${state.uid}/${kind}/${operationId}`, payload);
  return operationId;
}

async function submitTicket(event) {
  event.preventDefault();
  const tripId = $("ticketTrip").value;
  if (!tripId) throw new Error("اختر الرحلة الحالية.");
  const id = $("ticketId").value.trim();
  const record = {
    id,
    tripId,
    agent: state.profile.username || "سائق",
    name: $("ticketName").value.trim(),
    phone: $("ticketPhone").value.trim(),
    passport: $("ticketPassport").value.trim(),
    passengerCount: 1,
    extraPassengers: [],
    origin: $("ticketOrigin").value.trim(),
    destination: $("ticketDestination").value.trim(),
    date: new Date().toISOString().slice(0, 10),
    fare: number($("ticketFare").value),
    payMethod: $("ticketPayment").value,
    branch: state.profile.branch || "فرع عجمان",
    notes: "من تطبيق السائق"
  };
  await createOperation("tickets", { uid: state.uid, kind: "ticket", status: "pending", tripId, branch: record.branch, record, createdAt: Date.now() });
  event.target.reset();
  $("ticketId").value = Number(id) + 1;
  alert("تم إرسال التذكرة للإدارة ومزامنتها عند قبولها.");
}

async function submitCargo(event) {
  event.preventDefault();
  const tripId = $("cargoTrip").value;
  const id = $("cargoId").value.trim();
  const record = {
    id,
    tripId,
    date: new Date().toISOString().slice(0, 10),
    sender: $("cargoSender").value.trim(),
    receiver: $("cargoReceiver").value.trim(),
    receiverPhone: $("cargoPhone").value.trim(),
    items: [{ desc: "فاتورة شحن من السائق", qty: 1, price: number($("cargoTotal").value) }],
    grandTotal: number($("cargoTotal").value),
    paymentStatus: "غير مدفوع",
    deliveryStatus: "جديد",
    branch: state.profile.branch || "فرع عجمان",
    notes: "من تطبيق السائق"
  };
  await createOperation("cargoInvoices", { uid: state.uid, kind: "cargoInvoice", status: "pending", tripId, branch: record.branch, record, createdAt: Date.now() });
  event.target.reset();
  $("cargoId").value = Number(id) + 1;
  alert("تم إرسال فاتورة الشحن للإدارة.");
}

async function submitDebt(event) {
  event.preventDefault();
  const id = $("debtId").value.trim();
  const subTotal = number($("debtTotal").value);
  const paid = number($("debtPaid").value);
  const tripId = currentTrip()?.id || "";
  const record = {
    id,
    tripId,
    date: new Date().toISOString().slice(0, 10),
    customerName: $("debtName").value.trim(),
    customerPhone: $("debtPhone").value.trim(),
    subTotal,
    paid,
    remaining: subTotal - paid,
    branch: state.profile.branch || "فرع عجمان"
  };
  await createOperation("debtInvoices", { uid: state.uid, kind: "debtInvoice", status: "pending", tripId, branch: record.branch, record, createdAt: Date.now() });
  event.target.reset();
  $("debtId").value = Number(id) + 1;
  alert("تم إرسال الفاتورة الآجلة للإدارة.");
}

async function submitExpense(event) {
  event.preventDefault();
  const trip = currentTrip();
  if (!trip || $("expenseTrip").value !== trip.id) throw new Error("يمكن إضافة المصروفات للرحلة الحالية فقط.");
  await createOperation("expenses", {
    uid: state.uid,
    kind: "expense",
    tripId: trip.id,
    branch: state.profile.branch || "فرع عجمان",
    desc: $("expenseDesc").value.trim(),
    amount: number($("expenseAmount").value),
    note: $("expenseNote").value.trim(),
    createdAt: Date.now()
  });
  event.target.reset();
  alert("تم إرسال المصروف للإدارة.");
}

function lookupRecord() {
  const code = $("scanCode").value.trim();
  if (!code) return;
  const record =
    state.lookups.passengers?.[code] ||
    state.lookups.cargo?.[code] ||
    state.lookups.debtInvoices?.[code];
  state.selectedRecord = record ? { ...record, id: code } : null;
  if (!record) {
    $("scanResult").innerHTML = `<strong>السجل غير موجود</strong><p>تأكد من الرقم وانتظر تحديث بيانات الإدارة.</p>`;
    $("confirmCollection").classList.add("hidden");
    return;
  }
  const balance = number(record.balance);
  $("scanResult").innerHTML = `<strong>#${record.id} — ${record.name || "بدون اسم"}</strong><p>الرصيد غير المدفوع: <b>${balance} AED</b></p><p>الحالة: <b class="${balance <= 0 ? "paid" : "unpaid"}">${record.status}</b></p>`;
  $("confirmCollection").classList.toggle("hidden", balance <= 0);
}

async function confirmCollection() {
  const record = state.selectedRecord;
  if (!record) return;
  if (!confirm("تأكيد تحصيل كامل الرصيد وإنشاء إيصال غير قابل للتعديل؟")) return;
  const amount = number(record.balance);
  if (amount <= 0) return;
  const operationId = `collection_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const receiptId = `receipt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const timestamp = Date.now();
  const sourceType = record.type === "ticket" ? "ticket" : record.type === "cargo" ? "cargo" : "debt";
  await update(ref(db, `${root}/driverOperations/${state.uid}`), {
    [`collections/${operationId}`]: { uid: state.uid, kind: "collection", sourceType, sourceId: record.id, amount, status: "confirmed", createdAt: timestamp },
    [`paymentReceipts/${receiptId}`]: { uid: state.uid, kind: "paymentReceipt", sourceType, sourceId: record.id, amount, timestamp }
  });
  $("confirmCollection").classList.add("hidden");
  $("scanResult").innerHTML = `<strong class="paid">تم تأكيد التحصيل وإرسال الإيصال</strong><p>رقم الإيصال: ${receiptId}</p>`;
}

async function startScanner() {
  if (!("mediaDevices" in navigator)) {
    alert("الكاميرا غير مدعومة على هذا الجهاز. أدخل الرقم يدويًا.");
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
    $("scannerVideo").srcObject = stream;
    await $("scannerVideo").play();
    if ("BarcodeDetector" in window) {
      const detector = new BarcodeDetector({ formats: ["qr_code", "ean_13", "code_128"] });
      const scan = async () => {
        if ($("scannerVideo").readyState < 2) return requestAnimationFrame(scan);
        try {
          const codes = await detector.detect($("scannerVideo"));
          if (codes[0]?.rawValue) {
            $("scanCode").value = codes[0].rawValue.replace(/^\D*#?/, "");
            lookupRecord();
            stream.getTracks().forEach(track => track.stop());
            return;
          }
        } catch {}
        requestAnimationFrame(scan);
      };
      requestAnimationFrame(scan);
    } else {
      alert("أدخل الرقم يدويًا؛ قارئ الباركود التلقائي غير متاح في هذا المتصفح.");
    }
  } catch {
    alert("تعذر تشغيل الكاميرا. تحقق من إذن الكاميرا أو أدخل الرقم يدويًا.");
  }
}

$("loginForm").addEventListener("submit", handleLogin);
$("logoutBtn").addEventListener("click", () => signOut(auth));
$("ticketForm").addEventListener("submit", submitTicket);
$("cargoForm").addEventListener("submit", submitCargo);
$("debtForm").addEventListener("submit", submitDebt);
$("expenseForm").addEventListener("submit", submitExpense);
$("lookupBtn").addEventListener("click", lookupRecord);
$("confirmCollection").addEventListener("click", confirmCollection);
$("startScanner").addEventListener("click", startScanner);
document.querySelectorAll("[data-page]").forEach(button => button.addEventListener("click", () => showPage(button.dataset.page)));
document.querySelectorAll("[data-invoice]").forEach(button => button.addEventListener("click", () => {
  document.querySelectorAll("[data-invoice]").forEach(b => b.classList.toggle("active", b === button));
  $("cargoForm").classList.toggle("hidden", button.dataset.invoice !== "cargo");
  $("debtForm").classList.toggle("hidden", button.dataset.invoice !== "debt");
}));
window.addEventListener("offline", () => setConnection(false));
window.addEventListener("online", () => setConnection(true));

onAuthStateChanged(auth, async user => {
  if (!user) {
    state.uid = null;
    $("driverView").classList.add("hidden");
    $("loginView").classList.remove("hidden");
    return;
  }
  try {
    await loadProfile(user);
  } catch (error) {
    $("loginView").classList.remove("hidden");
    $("driverView").classList.add("hidden");
    $("loginError").textContent = error.message;
    await signOut(auth);
  }
});
