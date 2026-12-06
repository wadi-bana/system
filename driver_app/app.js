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

const state = { uid: null, profile: null, lookups: {}, expenses: {}, markers: {}, operations: {}, selectedRecord: null, unsubscribers: [] };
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

function setFeedback(message, isError = false) {
  const box = $("driverFeedback");
  if (!box) return;
  box.textContent = message;
  box.classList.toggle("visible", Boolean(message));
  box.classList.toggle("error", Boolean(isError));
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

async function write(path, payload, mode = "set") {
  if (!navigator.onLine) throw new Error("لا يوجد اتصال بالإنترنت. لم يتم حفظ التغيير.");
  const target = ref(db, path);
  if (mode === "update") await update(target, payload);
  else await set(target, payload);
}

async function handleLogin(event) {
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
  state.unsubscribers.splice(0).forEach(unsubscribe => unsubscribe());
  const uid = state.uid;
  state.unsubscribers.push(onValue(ref(db, `${root}/driverOperations/${uid}/lookups`), snap => {
    state.lookups = snap.exists() ? snap.val() : {};
    renderLookups();
  }, error => setConnection(false, "تعذر تحميل البيانات المصرح بها.")));
  state.unsubscribers.push(onValue(ref(db, `${root}/driverOperations/${uid}/expenses`), snap => {
    state.expenses = snap.exists() ? snap.val() : {};
    renderExpenses();
  }, error => setConnection(false, "تعذر تحميل المصروفات.")));
  state.unsubscribers.push(onValue(ref(db, `${root}/driverOperations/${uid}/admin/processed`), snap => {
    state.markers = snap.exists() ? snap.val() : {};
    renderRecent();
    renderExpenses();
  }, error => setConnection(false, "تعذر تحميل حالة المزامنة.")));
  for (const kind of ["tickets", "cargoInvoices", "debtInvoices", "collections", "paymentReceipts"]) {
    state.unsubscribers.push(onValue(ref(db, `${root}/driverOperations/${uid}/${kind}`), snap => {
      state.operations[kind] = snap.exists() ? snap.val() : {};
      renderRecent();
    }));
  }
  state.unsubscribers.push(onValue(ref(db, ".info/connected"), snap => setConnection(snap.val() === true)));
}

function tripEntries() {
  return Object.entries(state.lookups.trips || {}).map(([id, trip]) => ({ id, ...trip }));
}

function currentTrip() {
  const trips = tripEntries().filter(trip => trip.editable === true && trip.status !== "غادرت الرحلة");
  trips.sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
  return trips[0] || null;
}

function currentTripOutstanding(tripId) {
  const balances = [
    ...Object.values(state.lookups.passengers || {}),
    ...Object.values(state.lookups.cargo || {}),
    ...Object.values(state.lookups.debtInvoices || {})
  ];
  return balances
    .filter(record => String(record.tripId || "") === String(tripId))
    .reduce((sum, record) => sum + Math.max(0, number(record.balance)), 0);
}

function renderLookups() {
  const trip = currentTrip();
  $("currentTripTitle").textContent = trip ? `${trip.route || "رحلة"} — ${trip.date || "-"}` : "لا توجد رحلة حالية";
  $("currentTripBranch").textContent = state.profile?.branch || "الفرع";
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
  $("tripDue").textContent = trip ? `${currentTripOutstanding(tripId)} AED` : "—";
  renderExpenses();
}

function fillTripSelects(selectedId) {
  const options = tripEntries().filter(trip => trip.editable === true)
    .map(trip => `<option value="${escapeHtml(trip.id)}">${escapeHtml(trip.date || "-")} — ${escapeHtml(trip.route || trip.id)}</option>`).join("");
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
    const marker = state.markers[id];
    const editable = Boolean(trip && String(e.tripId) === String(trip.id) && marker?.state !== "processing");
    const tripLabel = tripEntries().find(t => String(t.id) === String(e.tripId));
    const stateLabel = editable ? (marker?.state === "complete" ? "مزامن · قابل للتعديل" : "قيد المزامنة · قابل للتعديل") : "سجل سابق · للقراءة فقط";
    return `<div class="operation-row"><span>${escapeHtml(e.desc || "مصروف")}<br><small>${escapeHtml(tripLabel?.route || e.tripId)}</small><br><small>${escapeHtml(e.note || "")}</small></span><b>${number(e.amount)} AED</b><span class="${editable ? "unpaid" : "paid"}">${stateLabel}</span>${editable ? `<button type="button" data-edit-expense="${escapeHtml(id)}">تعديل</button>` : ""}</div>`;
  }).join("") : "لا توجد مصروفات مسجلة.";
  const currentExpenses = Object.values(state.expenses).filter(e => trip && e.tripId === trip.id);
  $("tripExpenses").textContent = `${currentExpenses.reduce((sum, e) => sum + number(e.amount), 0)} AED`;
  $("tripDue").textContent = trip ? `${currentTripOutstanding(trip.id)} AED` : "—";
  const expenseTrip = $("expenseTrip");
  if (expenseTrip) {
    expenseTrip.disabled = !trip;
    if (trip) expenseTrip.value = trip.id;
  }
}

function renderRecent() {
  const rows = [];
  for (const kind of ["tickets", "cargoInvoices", "debtInvoices", "collections", "paymentReceipts"]) {
    const records = state.operations[kind] || {};
    if (kind === "collections" || kind === "paymentReceipts") {
      for (const [sourceType, sourceRecords] of Object.entries(records)) {
        for (const [sourceId, item] of Object.entries(sourceRecords || {})) {
          rows.push({ id: `collections_${sourceType}_${sourceId}`, kind, item });
        }
      }
    } else {
      for (const [id, item] of Object.entries(records)) rows.push({ id, kind, item });
    }
  }
  rows.sort((a, b) => number(b.item.createdAt || b.item.timestamp) - number(a.item.createdAt || a.item.timestamp));
  $("recentOperations").innerHTML = rows.length ? rows.slice(0, 8).map(({ kind, item }) => {
    const label = kind === "collections" ? "تحصيل" : kind === "paymentReceipts" ? "إيصال" : kind === "tickets" ? "تذكرة" : kind === "cargoInvoices" ? "شحن" : "فاتورة آجلة";
    const marker = state.markers[id];
    const status = marker?.state === "complete" ? "تمت المزامنة" : marker?.state === "rejected" ? "مرفوضة للمراجعة" : "بانتظار المزامنة";
    return `<div class="operation-row"><span>${label} #${escapeHtml(item.record?.id || item.sourceId || "")}</span><span class="${status === "تمت المزامنة" ? "paid" : "unpaid"}">${status}</span></div>`;
  }).join("") : "لا توجد عمليات بعد.";
}

async function createOperation(kind, payload) {
  const operationId = `${kind}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  await write(`${root}/driverOperations/${state.uid}/${kind}/${operationId}`, payload);
  return operationId;
}

function validRecordId(value) {
  return /^[A-Za-z0-9_-]{1,48}$/.test(String(value || ""));
}

async function submitTicket(event) {
  event.preventDefault();
  const tripId = $("ticketTrip").value;
  if (!tripId) throw new Error("اختر الرحلة الحالية.");
  const id = $("ticketId").value.trim();
  if (!validRecordId(id)) throw new Error("رقم التذكرة يجب أن يحتوي أرقاماً أو أحرفاً إنجليزية أو شرطة فقط.");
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
  setFeedback(`تم إرسال التذكرة #${id}. تظهر في الإدارة بعد اعتماد المزامنة.`);
  return `تم إرسال التذكرة #${id}.`;
}

async function submitCargo(event) {
  event.preventDefault();
  const tripId = $("cargoTrip").value;
  const id = $("cargoId").value.trim();
  if (!validRecordId(id)) throw new Error("رقم الفاتورة غير صالح.");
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
  setFeedback(`تم إرسال فاتورة الشحن #${id} للإدارة.`);
  return `تم إرسال فاتورة الشحن #${id}.`;
}

async function submitDebt(event) {
  event.preventDefault();
  const id = $("debtId").value.trim();
  if (!validRecordId(id)) throw new Error("رقم الفاتورة غير صالح.");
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
  setFeedback(`تم إرسال الفاتورة الآجلة #${id} للإدارة.`);
  return `تم إرسال الفاتورة الآجلة #${id}.`;
}

async function submitExpense(event) {
  event.preventDefault();
  const trip = currentTrip();
  if (!trip || $("expenseTrip").value !== trip.id) throw new Error("يمكن إضافة المصروفات للرحلة الحالية فقط.");
  const operationId = $("expenseOperationId").value || "";
  const prior = operationId ? state.expenses[operationId] : null;
  const payload = {
    uid: state.uid,
    kind: "expense",
    tripId: trip.id,
    branch: state.profile.branch || "فرع عجمان",
    desc: $("expenseDesc").value.trim(),
    amount: number($("expenseAmount").value),
    note: $("expenseNote").value.trim(),
    createdAt: prior ? Number(prior.createdAt) : Date.now(),
    updatedAt: Date.now()
  };
  if (!payload.desc || payload.amount <= 0) throw new Error("أدخل بنداً ومبلغاً أكبر من صفر.");
  if (operationId) await write(`${root}/driverOperations/${state.uid}/expenses/${operationId}`, payload);
  else await createOperation("expenses", payload);
  event.target.reset();
  $("expenseOperationId").value = "";
  $("expenseSubmit").textContent = "إضافة مصروف للرحلة الحالية";
  $("expenseCancelEdit").classList.add("hidden");
  setFeedback(operationId ? "تم إرسال تعديل المصروف للمزامنة." : "تمت إضافة المصروف للرحلة الحالية.");
  return operationId ? "تم تحديث المصروف." : "تمت إضافة المصروف.";
}

function editExpense(id) {
  const expense = state.expenses[id];
  const trip = currentTrip();
  const marker = state.markers[id];
  if (!expense || !trip || String(expense.tripId) !== String(trip.id) || marker?.state === "processing") {
    setFeedback("هذا السجل غير قابل للتعديل؛ المصروفات التاريخية للقراءة فقط.", true);
    return;
  }
  $("expenseOperationId").value = id;
  $("expenseTrip").value = trip.id;
  $("expenseDesc").value = expense.desc || "";
  $("expenseAmount").value = number(expense.amount);
  $("expenseNote").value = expense.note || "";
  $("expenseSubmit").textContent = "حفظ تعديل المصروف";
  $("expenseCancelEdit").classList.remove("hidden");
  showPage("expensesPage");
  $("expenseDesc").focus();
  setFeedback("تعديل مصروف الرحلة الحالية. ستبقى الرحلات السابقة للقراءة فقط.");
}

function cancelExpenseEdit() {
  $("expenseForm").reset();
  $("expenseOperationId").value = "";
  $("expenseSubmit").textContent = "إضافة مصروف للرحلة الحالية";
  $("expenseCancelEdit").classList.add("hidden");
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
  const sourceType = record.type === "ticket" ? "ticket" : record.type === "cargo" ? "cargo" : "debt";
  if (!validRecordId(record.id)) throw new Error("رقم السجل غير صالح للتحصيل.");
  const operationId = `${sourceType}_${record.id}`;
  const timestamp = Date.now();
  const receiptId = operationId;
  await update(ref(db, `${root}/driverOperations/${state.uid}`), {
    [`collections/${sourceType}/${record.id}`]: { uid: state.uid, kind: "collection", sourceType, sourceId: record.id, amount, status: "confirmed", createdAt: timestamp },
    [`paymentReceipts/${sourceType}/${record.id}`]: { uid: state.uid, kind: "paymentReceipt", sourceType, sourceId: record.id, amount, timestamp }
  });
  $("confirmCollection").classList.add("hidden");
  $("scanResult").innerHTML = `<strong class="paid">تم تأكيد التحصيل وإرسال الإيصال</strong><p>رقم الإيصال: ${receiptId}</p>`;
  setFeedback(`تم تسجيل التحصيل ${amount} AED وإرسال الإيصال #${receiptId}.`);
}

async function startScanner() {
  if (!("mediaDevices" in navigator)) {
    setFeedback("الكاميرا غير مدعومة على هذا الجهاز. أدخل الرقم يدويًا.", true);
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
      setFeedback("أدخل الرقم يدويًا؛ قارئ الباركود التلقائي غير متاح في هذا المتصفح.", true);
    }
  } catch {
    setFeedback("تعذر تشغيل الكاميرا. تحقق من إذن الكاميرا أو أدخل الرقم يدويًا.", true);
  }
}

async function submitWithFeedback(event, action) {
  event.preventDefault();
  const button = event.currentTarget.querySelector('[type="submit"]');
  const original = button?.textContent || "";
  if (button) {
    button.disabled = true;
    button.textContent = "جارٍ الإرسال…";
  }
  setFeedback("جارٍ حفظ العملية في قاعدة البيانات…");
  try {
    const message = await action(event);
    if (message) setFeedback(message);
  } catch (error) {
    console.error("Driver operation was not saved:", error);
    setFeedback(error.message || "تعذر حفظ العملية. تحقق من الاتصال والصلاحيات.", true);
  } finally {
    if (button) {
      button.disabled = false;
      button.textContent = original;
      if (event.currentTarget.id === "expenseForm" && !$("expenseOperationId").value) {
        button.textContent = "إضافة مصروف للرحلة الحالية";
      }
    }
  }
}

$("loginForm").addEventListener("submit", handleLogin);
$("logoutBtn").addEventListener("click", () => signOut(auth));
$("ticketForm").addEventListener("submit", event => submitWithFeedback(event, submitTicket));
$("cargoForm").addEventListener("submit", event => submitWithFeedback(event, submitCargo));
$("debtForm").addEventListener("submit", event => submitWithFeedback(event, submitDebt));
$("expenseForm").addEventListener("submit", event => submitWithFeedback(event, submitExpense));
$("expenseCancelEdit").addEventListener("click", cancelExpenseEdit);
$("expenseList").addEventListener("click", event => {
  const button = event.target.closest("[data-edit-expense]");
  if (button) editExpense(button.dataset.editExpense);
});
$("lookupBtn").addEventListener("click", lookupRecord);
$("confirmCollection").addEventListener("click", async () => {
  try {
    await confirmCollection();
  } catch (error) {
    setFeedback(error.message || "تعذر تسجيل التحصيل.", true);
  }
});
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
    state.unsubscribers.splice(0).forEach(unsubscribe => unsubscribe());
    state.uid = null;
    $("driverView").classList.add("hidden");
    $("loginView").classList.remove("hidden");
    setFeedback("");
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
