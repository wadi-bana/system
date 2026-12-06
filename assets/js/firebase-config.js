import { initializeApp, getApps } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import {
  EmailAuthProvider,
  browserLocalPersistence,
  createUserWithEmailAndPassword,
  deleteUser as deleteFirebaseAuthUser,
  getAuth,
  initializeAuth,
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
  runTransaction,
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
const auth = initializeAuth(app, { persistence: browserLocalPersistence });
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
      await deleteFirebaseAuthUser(secondaryAuth.currentUser);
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

async function claimDriverOperation(uid, operationId, version, now = Date.now()) {
  const markerRef = ref(db, `wadi_bina_system/driverOperations/${uid}/admin/processed/${operationId}`);
  const claimToken = crypto.randomUUID();
  const result = await runTransaction(markerRef, current => {
    if (["complete", "rejected"].includes(current?.state) && Number(current.version) >= Number(version)) return;
    if (current?.state === "processing" && now - Number(current.claimedAt || 0) < 120000) return;
    return {
      state: "processing",
      version: Number(version) || 0,
      claimToken,
      claimedAt: now
    };
  }, { applyLocally: false });
  return result.committed ? { token: claimToken, marker: result.snapshot.val() } : null;
}

async function finishDriverOperationClaim(uid, operationId, claimToken, state, details = {}) {
  const markerRef = ref(db, `wadi_bina_system/driverOperations/${uid}/admin/processed/${operationId}`);
  const result = await runTransaction(markerRef, current => {
    if (!current || current.claimToken !== claimToken) return;
    return {
      ...current,
      ...details,
      state,
      completedAt: Date.now(),
      claimToken: null
    };
  }, { applyLocally: false });
  return result.committed;
}

async function claimDriverCollection(sourceType, sourceId, operationId, now = Date.now()) {
  const markerRef = ref(db, `wadi_bina_system/driverOperationClaims/${sourceType}/${sourceId}`);
  const claimToken = crypto.randomUUID();
  const result = await runTransaction(markerRef, current => {
    if (["complete", "rejected"].includes(current?.state)) return;
    if (current?.state === "processing" && now - Number(current.claimedAt || 0) < 120000) return;
    return {
      state: "processing",
      operationId,
      uid: auth.currentUser?.uid || "",
      claimToken,
      claimedAt: now
    };
  }, { applyLocally: false });
  return {
    claim: result.committed ? { token: claimToken, marker: result.snapshot.val() } : null,
    current: result.snapshot.exists() ? result.snapshot.val() : null
  };
}

async function finishDriverCollectionClaim(sourceType, sourceId, claimToken, state, details = {}) {
  const markerRef = ref(db, `wadi_bina_system/driverOperationClaims/${sourceType}/${sourceId}`);
  const result = await runTransaction(markerRef, current => {
    if (!current || current.claimToken !== claimToken) return;
    return {
      ...current,
      ...details,
      state,
      completedAt: Date.now(),
      claimToken: null
    };
  }, { applyLocally: false });
  return result.committed;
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
  claimDriverOperation,
  claimDriverCollection,
  db,
  fetchOnceDbPath,
  finishProvisioning,
  finishDriverOperationClaim,
  finishDriverCollectionClaim,
  signInWithUsername,
  signOutCurrentUser,
  subscribeDbPath,
  waitForDatabaseConnection,
  watchAuthState,
  writeDbPath
};
const DB_ROOT = "wadi_bina_system";
const LOCAL_DB_KEY = "WADI_BINA_RTDB_CACHE_V2";

const COLLECTIONS = [
  "users",
  "buses",
  "trips",
  "passengers",
  "cargo",
  "drivers",
  "employees",
  "vouchers",
  "debtInvoices",
  "transitVisas",
  "meta"
];

const STANDARD_DRIVER_ITEMS = [
  "العهده",
  "ديزل",
  "رسوم عبور",
  "رسوم مخلص جمارك",
  "رسوم متفرقة",
  "استلام امانات",
  "تسليم امانات",
  "ركاب عمان/العين",
  "ركاب اليمن",
  "متفرقات",
  "صيانة",
  "متبقي حساب"
];

const CARGO_DELIVERY_STATUSES = [
  "جديد",
  "تم الشحن",
  "في مكتب عدن",
  "في مكتب عجمان",
  "في مكتب بني ياس"
];

const state = {
  currentUser: null,
  currentLang: "ar",
  currentTab: "dashboard",
  invoiceMode: "tickets",
  cargoAttachments: [],
  previewTicket: null,
  previewCargo: null,
  previewDebt: null,
  financeOverrideDepartedTripId: null,
  activeTripModalId: null,
  activeTripModalMode: "ops",
  forcedDeviceMode: "auto",
  unsubscribers: [],
  data: createEmptyData()
};

function createEmptyData() {
  return {
    users: {},
    buses: {},
    trips: {},
    passengers: {},
    cargo: {},
    drivers: {},
    employees: {},
    vouchers: {},
    debtInvoices: {},
    transitVisas: {},
    meta: {
      nextTicketNo: 115,
      nextCargoNo: 158,
      nextDebtInvNo: 1,
      nextTransitNo: 1
    }
  };
}

function loadCache() {
  try {
    const raw = JSON.parse(localStorage.getItem(LOCAL_DB_KEY) || "null");
    if (!raw || typeof raw !== "object") return createEmptyData();
    const clean = createEmptyData();
    for (const col of COLLECTIONS) {
      if (col !== "users" && raw[col] && typeof raw[col] === "object") {
        clean[col] = raw[col];
      }
    }
    return clean;
  } catch {
    return createEmptyData();
  }
}

function saveCache() {
  try {
    const cache = { ...state.data, users: {} };
    localStorage.setItem(LOCAL_DB_KEY, JSON.stringify(cache));
  } catch (err) {
    console.warn("تعذر حفظ الكاش المحلي:", err);
  }
}

function listFromCol(col) {
  const obj = state.data[col];
  if (!obj || typeof obj !== "object") return [];
  return Object.entries(obj).map(([key, val]) => ({
    ...(val && typeof val === "object" ? val : {}),
    id: val && val.id !== undefined && val.id !== "" ? String(val.id) : String(key)
  }));
}

function getNowStr() {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const min = String(d.getMinutes()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
}

function getTodayStr() {
  return new Date().toISOString().split("T")[0];
}

function getUserName() {
  return state.currentUser?.username || "النظام";
}

function showMessage(msg, isError = true) {
  const el = document.getElementById("appMessage");
  if (!el) return;
  el.textContent = msg;
  el.classList.remove("hidden", "text-red-400", "text-emerald-400");
  el.classList.add(isError ? "text-red-400" : "text-emerald-400");
}

function hideMessage() {
  const el = document.getElementById("appMessage");
  if (el) el.classList.add("hidden");
}

function escapeHtml(val) {
  return String(val ?? "").replace(/[&<>"']/g, ch => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[ch]));
}

function compareIdsDesc(a, b) {
  const idA = String(a?.id ?? a ?? "").trim();
  const idB = String(b?.id ?? b ?? "").trim();
  const numA = Number(idA);
  const numB = Number(idB);
  if (!Number.isNaN(numA) && !Number.isNaN(numB) && idA !== "" && idB !== "") {
    return numB - numA;
  }
  return idB.localeCompare(idA, ["ar", "en"], { numeric: true, sensitivity: "base" });
}

// ================= الصلاحيات =================
function isOwner() {
  return Boolean(state.currentUser && state.currentUser.role === "مالك");
}

function isOwnerOrGM() {
  return Boolean(state.currentUser && ["مالك", "مدير عام"].includes(state.currentUser.role));
}

function canFinance() {
  if (!state.currentUser) return false;
  return (
    isOwnerOrGM() ||
    ["محاسب", "محاسب رئيسي", "محاسب فرع", "مدير فرع ومحاسب"].includes(state.currentUser.role)
  );
}

function canManageUsers() {
  return isOwnerOrGM();
}

function isAtTripDestination(trip) {
  if (!state.currentUser || !trip) return false;
  const b = state.currentUser.branch || "";
  const r = trip.route || "";
  if (r.includes("لليمن") && !r.startsWith("من اليمن")) return b === "فرع اليمن";
  if (r.includes("للامارات")) return b === "فرع عجمان" || b === "فرع ابوظبي";
  if (r.includes("لعمان")) return b === "فرع عمان";
  return false;
}

function filterByScope(list) {
  if (!Array.isArray(list) || !state.currentUser) return list || [];
  const trips = listFromCol("trips");
  if (!canFinance() && !["مدير", "مدير فرع"].includes(state.currentUser.role)) {
    const userBranch = state.currentUser.branch || "فرع عجمان";
    return list.filter(item => {
      if (item.tripId) {
        const trip = trips.find(t => String(t.id) === String(item.tripId));
        if (trip && trip.status === "غادرت الرحلة" && isAtTripDestination(trip)) return true;
      }
      return (item.branch || "فرع عجمان") === userBranch;
    });
  }
  const selBranch = document.getElementById("selectedManagerBranch")?.value || "ALL";
  if (selBranch === "ALL") return list;
  return list.filter(item => (item.branch || "فرع عجمان") === selBranch);
}

// ================= المزامنة اللحظية مع Firebase Realtime Database =================
function stopListeners() {
  while (state.unsubscribers.length) {
    const fn = state.unsubscribers.pop();
    if (typeof fn === "function") fn();
  }
}

function startListeners() {
  stopListeners();
  for (const col of COLLECTIONS) {
    if (col === "users") {
      const currentUid = state.currentUser?.uid;
      if (!currentUid) continue;

      const usersPath = canManageUsers()
        ? `${DB_ROOT}/users`
        : `${DB_ROOT}/users/${currentUid}`;
      const unsub = subscribeDbPath(usersPath, val => {
        state.data.users = canManageUsers()
          ? val && typeof val === "object" ? val : {}
          : val && typeof val === "object" ? { [currentUid]: val } : {};

        const profile = state.data.users[currentUid];
        if (!profile || profile.active === false) {
          showMessage("الحساب غير مفعل. تواصل مع مدير النظام.");
          handleLogout();
          return;
        }

        state.currentUser = {
          uid: currentUid,
          username: profile.username,
          role: profile.role || "موظف",
          branch: profile.branch || "فرع عجمان"
        };
        saveCache();
        refreshUI();
      }, handleRealtimeError);
      state.unsubscribers.push(unsub);
      continue;
    }

    if (["drivers", "employees", "vouchers", "debtInvoices"].includes(col) && !canFinance()) {
      state.data[col] = {};
      continue;
    }

    const unsub = subscribeDbPath(`${DB_ROOT}/${col}`, val => {
      if (col === "meta") {
        state.data.meta = {
          ...createEmptyData().meta,
          ...(val && typeof val === "object" ? val : {})
        };
      } else {
        state.data[col] = val && typeof val === "object" ? val : {};
      }
      saveCache();
      refreshUI();
    }, handleRealtimeError);
    state.unsubscribers.push(unsub);
  }
}

function handleRealtimeError(err) {
  console.error("فشل الاتصال بقاعدة البيانات:", err);
  showMessage("تعذر الوصول إلى البيانات. تحقق من صلاحيات الحساب والاتصال.");
}

async function saveItem(col, id, payload, type = "set") {
  const safeId = String(id ?? `rec_${Date.now()}`);
  const actor = getUserName();
  const nowStr = getNowStr();
  const branch =
    payload?.branch ||
    (state.currentUser?.branch && state.currentUser.branch !== "جميع الفروع"
      ? state.currentUser.branch
      : "فرع عجمان");

  if (type === "remove") {
    const previous = state.data[col]?.[safeId];
    if (state.data[col] && safeId in state.data[col]) {
      delete state.data[col][safeId];
    }
    saveCache();
    refreshUI();
    try {
      return await writeDbPath(`${DB_ROOT}/${col}/${safeId}`, null, "remove");
    } catch (err) {
      if (previous !== undefined) state.data[col][safeId] = previous;
      saveCache();
      refreshUI();
      throw err;
    }
  }

  const existing = state.data[col]?.[safeId] || {};
  const isNew = !existing.createdAt;
  const prevAudit = Array.isArray(existing.auditLog) ? existing.auditLog : [];
  const nextAudit = [
    ...prevAudit,
    {
      action: isNew ? "إنشاء سجل" : "تعديل سجل",
      user: actor,
      time: nowStr
    }
  ];

  const record = {
    ...existing,
    ...payload,
    id: safeId,
    branch,
    createdBy: existing.createdBy || actor,
    createdAt: existing.createdAt || nowStr,
    updatedBy: actor,
    updatedAt: nowStr,
    auditLog: nextAudit
  };

  if (!state.data[col]) state.data[col] = {};
  state.data[col][safeId] = record;
  saveCache();
  refreshUI();
  try {
    return await writeDbPath(`${DB_ROOT}/${col}/${safeId}`, record, type);
  } catch (err) {
    if (existing.createdAt) {
      state.data[col][safeId] = existing;
    } else {
      delete state.data[col][safeId];
    }
    saveCache();
    refreshUI();
    throw err;
  }
}

function renderAuditInto(auditLog, createdBy, createdAt, containerId) {
  const box = document.getElementById(containerId);
  if (!box) return;
  if (Array.isArray(auditLog) && auditLog.length > 0) {
    box.innerHTML = auditLog
      .map(
        l =>
          `<div>• <strong>${escapeHtml(l.action)}</strong> بواسطة (<span class="text-gold">${escapeHtml(l.user)}</span>) في <span class="text-amber-300 font-bold">${escapeHtml(l.time)}</span></div>`
      )
      .join("");
  } else {
    box.innerHTML = `<div>• تم الإنشاء بواسطة (<span class="text-gold">${escapeHtml(createdBy || "النظام")}</span>) في ${escapeHtml(createdAt || "غير محدد")}</div>`;
  }
}

// ================= تسجيل الدخول والمستخدمين =================
async function handleLogin(event) {
  event?.preventDefault();
  hideMessage();

  const username = (document.getElementById("loginUser")?.value || "").trim();
  const password = document.getElementById("loginPass")?.value || "";
  const btn = document.getElementById("lgBtn");

  if (!username || !password) {
    showMessage("أدخل اسم المستخدم وكلمة المرور.");
    return;
  }

  if (btn) btn.disabled = true;
  try {
    await signInWithUsername(username, password);
    if (document.getElementById("loginPass")) document.getElementById("loginPass").value = "";
  } catch (err) {
    console.error("فشل تسجيل الدخول:", err);
    if (err?.code === "auth/invalid-credential" || err?.code === "auth/user-not-found") {
      showMessage("اسم المستخدم أو كلمة المرور غير صحيحة.");
    } else if (err?.code === "auth/too-many-requests") {
      showMessage("تم إيقاف محاولات الدخول مؤقتاً. حاول لاحقاً.");
    } else if (err?.code === "auth/network-request-failed") {
      showMessage("تعذر الاتصال بخدمة تسجيل الدخول.");
    } else {
      showMessage("تعذر تسجيل الدخول. تحقق من إعدادات Firebase Authentication.");
    }
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function handleLogout() {
  stopListeners();
  state.currentUser = null;
  state.data = createEmptyData();
  localStorage.removeItem(LOCAL_DB_KEY);
  updateUserBadge();
  try {
    await signOutCurrentUser();
  } catch (err) {
    console.error("تعذر تسجيل الخروج من Firebase:", err);
    showMessage("تعذر إنهاء جلسة Firebase. أعد تحميل الصفحة.");
  }
}

async function changeCurrentPassword() {
  if (!state.currentUser) return;
  const currentPassword = prompt("أدخل كلمة المرور الحالية:");
  if (currentPassword === null) return;
  const newPassword = prompt("أدخل كلمة المرور الجديدة (6 أحرف على الأقل):");
  if (newPassword === null) return;
  const confirmation = prompt("أعد إدخال كلمة المرور الجديدة:");
  if (confirmation === null) return;
  if (newPassword.length < 6) {
    alert("كلمة المرور الجديدة يجب أن تتكون من 6 أحرف على الأقل.");
    return;
  }
  if (newPassword !== confirmation) {
    alert("كلمتا المرور غير متطابقتين.");
    return;
  }

  try {
    await updateOwnPassword(currentPassword, newPassword);
    alert("تم تغيير كلمة المرور.");
  } catch (err) {
    console.error("تعذر تغيير كلمة المرور:", err);
    alert(err?.code === "auth/wrong-password" || err?.code === "auth/invalid-credential"
      ? "كلمة المرور الحالية غير صحيحة."
      : "تعذر تغيير كلمة المرور. أعد تسجيل الدخول ثم حاول مرة أخرى.");
  }
}

function updateUserBadge() {
  const badge = document.getElementById("userInfoBadge");
  const overlay = document.getElementById("loginOverlay");
  if (!state.currentUser) {
    if (badge) badge.textContent = "غير مسجل الدخول";
    overlay?.classList.remove("hidden");
    return;
  }

  overlay?.classList.add("hidden");
  if (badge) {
    badge.textContent = `${state.currentUser.username} (${state.currentUser.role} - ${state.currentUser.branch || "فرع عجمان"})`;
  }

  const priv = canFinance();
  ["tab-drivers", "tab-financials", "tab-salaries"].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.classList.toggle("hidden", !priv);
  });

  const usersTab = document.getElementById("tab-users");
  if (usersTab) usersTab.classList.toggle("hidden", !canManageUsers());

  const branchFilterBox = document.getElementById("managerBranchFilterContainer");
  if (branchFilterBox) {
    const showBranchFilter = priv || ["مدير", "مدير فرع"].includes(state.currentUser.role);
    branchFilterBox.classList.toggle("hidden", !showBranchFilter);
  }

  const tripForm = document.getElementById("tripForm");
  const tripCard = tripForm?.closest(".bg-cardbg");
  if (tripCard) tripCard.classList.toggle("hidden", !isOwnerOrGM());

  if (!canManageUsers() && state.currentTab === "users") switchTab("dashboard");
  if (!priv && ["drivers", "financials", "salaries"].includes(state.currentTab)) switchTab("dashboard");
}

async function handleSaveUser(e) {
  e.preventDefault();
  if (!canManageUsers()) {
    alert("إدارة المستخدمين مخصصة للمالك والمدير العام.");
    return;
  }
  const uid = (document.getElementById("userEditOriginalName")?.value || "").trim();
  const username = (document.getElementById("manageUsername")?.value || "").trim();
  const passInput = document.getElementById("managePassword")?.value || "";
  const role = document.getElementById("manageRole")?.value || "موظف";
  const branch = document.getElementById("manageBranch")?.value || "فرع عجمان";

  if (!username) {
    alert("أدخل اسم المستخدم.");
    return;
  }

  const existing = uid ? state.data.users?.[uid] : null;
  const duplicate = Object.values(state.data.users || {}).some(user =>
    user &&
    user.uid !== uid &&
    String(user.username || "").trim().toLowerCase() === username.toLowerCase()
  );
  if (duplicate) {
    alert("اسم المستخدم مستخدم بالفعل.");
    return;
  }

  if (uid) {
    if (!existing) {
      alert("تعذر العثور على المستخدم.");
      return;
    }
    if (username.toLowerCase() !== String(existing.username || "").toLowerCase()) {
      alert("لا يمكن تغيير اسم المستخدم المرتبط بحساب Firebase.");
      return;
    }
    try {
      await saveItem("users", uid, { username: existing.username, role, branch });
      resetUserForm();
      alert("تم تحديث صلاحيات المستخدم.");
    } catch (err) {
      console.error("تعذر تحديث المستخدم:", err);
      alert("تعذر تحديث المستخدم. تحقق من صلاحيات الحساب والاتصال.");
    }
    return;
  }

  if (passInput.length < 6) {
    alert("كلمة المرور الأولية يجب أن تتكون من 6 أحرف على الأقل.");
    return;
  }

  let credential = null;
  let profileSaved = false;
  try {
    credential = await createAuthAccount(username, passInput);
    await saveItem("users", credential.user.uid, {
      uid: credential.user.uid,
      username,
      role,
      branch,
      active: true,
      hidden: false
    });
    profileSaved = true;
    resetUserForm();
    alert("تم إنشاء حساب المستخدم وصلاحياته.");
  } catch (err) {
    console.error("تعذر إنشاء حساب المستخدم:", err);
    if (credential && !profileSaved) {
      try {
        await cleanupProvisionedAuthAccount(credential.user);
      } catch (cleanupError) {
        console.error("تعذر حذف حساب Firebase غير المكتمل:", cleanupError);
      }
    }
    alert(err?.code === "auth/email-already-in-use"
      ? "اسم المستخدم مرتبط بحساب موجود مسبقاً."
      : "تعذر إنشاء الحساب. تحقق من كلمة المرور وصلاحيات المدير.");
  } finally {
    try {
      await finishProvisioning();
    } catch (err) {
      console.error("تعذر إنهاء جلسة إنشاء المستخدم:", err);
    }
  }
}

function editUser(uid) {
  if (!canManageUsers()) return;
  const u = state.data.users?.[uid];
  if (!u) return;
  document.getElementById("userEditOriginalName").value = uid;
  document.getElementById("manageUsername").value = u.username;
  document.getElementById("manageUsername").disabled = true;
  document.getElementById("managePassword").value = "";
  document.getElementById("managePassword").disabled = true;
  document.getElementById("managePassword").required = false;
  document.getElementById("managePassword").placeholder = "يغيّرها المستخدم بنفسه";
  document.getElementById("manageRole").value = u.role || "موظف";
  document.getElementById("manageBranch").value = u.branch || "فرع عجمان";
  if (document.getElementById("userSubmitBtn")) {
    document.getElementById("userSubmitBtn").innerText = "حفظ التعديلات";
  }
}

async function toggleUserActive(username) {
  if (!canManageUsers()) return;
  if (username === state.currentUser?.username) {
    alert("لا يمكنك إيقاف حسابك النشط حالياً.");
    return;
  }
  const entry = Object.entries(state.data.users || {}).find(([, u]) => u.username === username);
  if (!entry) return;
  const [uid, u] = entry;
  try {
    await saveItem("users", uid, { ...u, active: u.active === false });
  } catch (err) {
    console.error("تعذر تغيير حالة المستخدم:", err);
    alert("تعذر تغيير حالة المستخدم.");
  }
}

async function deleteUser(username) {
  if (!canManageUsers()) return;
  if (username === state.currentUser?.username) {
    alert("لا يمكنك حذف حسابك النشط حالياً.");
    return;
  }
  const entry = Object.entries(state.data.users || {}).find(([, u]) => u.username === username);
  if (!entry) return;
  const [uid, user] = entry;
  if (!confirm(`سيتم تعطيل دخول ${username} مع الاحتفاظ بسجل الحساب. متابعة؟`)) return;
  try {
    await saveItem("users", uid, {
      ...user,
      active: false,
      disabledAt: getNowStr(),
      disabledBy: getUserName()
    });
  } catch (err) {
    console.error("تعذر تعطيل المستخدم:", err);
    alert("تعذر تعطيل المستخدم.");
  }
}

function resetUserForm() {
  document.getElementById("userForm")?.reset();
  if (document.getElementById("userEditOriginalName")) document.getElementById("userEditOriginalName").value = "";
  const usernameInput = document.getElementById("manageUsername");
  if (usernameInput) usernameInput.disabled = false;
  const passwordInput = document.getElementById("managePassword");
  if (passwordInput) {
    passwordInput.disabled = false;
    passwordInput.required = true;
    passwordInput.placeholder = "كلمة المرور الأولية";
  }
  if (document.getElementById("userSubmitBtn")) document.getElementById("userSubmitBtn").innerText = "حفظ ملف المستخدم";
}

function renderUsersTable() {
  const tbody = document.querySelector("#usersTable tbody");
  if (!tbody || !canManageUsers()) return;
  tbody.innerHTML = "";
  Object.values(state.data.users || {}).forEach(u => {
    if (!u || (u.hidden && !isOwner())) return;
    const uid = u.uid || u.id;
    const uidArg = JSON.stringify(uid);
    const usernameArg = JSON.stringify(u.username);
    tbody.insertRow().innerHTML = `
      <td><strong>${escapeHtml(u.username)}</strong></td>
      <td><span class="bg-amber-950 text-gold px-2 py-0.5 rounded text-xs font-bold">${escapeHtml(u.role)}</span></td>
      <td><span class="bg-indigo-950 text-indigo-300 px-2 py-0.5 rounded text-xs font-bold">${escapeHtml(u.branch || "فرع عجمان")}</span></td>
      <td><span class="${u.active === false ? "text-red-400" : "text-emerald-400"} font-bold">${u.active === false ? "موقوف" : "نشط"}</span></td>
      <td class="space-x-1 space-x-reverse">
        <button onclick='editUser(${uidArg})' class="bg-amber-600 text-black px-2 py-1 rounded text-xs font-bold"><i class="fa-solid fa-pen"></i> تعديل</button>
        <button onclick='toggleUserActive(${usernameArg})' class="bg-zinc-700 text-zinc-100 px-2 py-1 rounded text-xs font-bold">${u.active === false ? "تفعيل" : "إيقاف"}</button>
        <button onclick='deleteUser(${usernameArg})' class="bg-red-900 text-white px-2 py-1 rounded text-xs"><i class="fa-solid fa-user-slash"></i> تعطيل</button>
      </td>
    `;
  });
}

// ================= الأرقام التسلسلية والتنقل =================
function calculateNextSequenceNumbers() {
  const passengers = listFromCol("passengers");
  const cargo = listFromCol("cargo");
  const debts = listFromCol("debtInvoices");
  const transit = listFromCol("transitVisas");

  let maxTkt = 0;
  passengers.forEach(p => {
    const n = parseInt(p.id, 10) || 0;
    if (n > maxTkt) maxTkt = n;
    (p.extraPassengers || []).forEach(ex => {
      const en = parseInt(ex.ticketNo, 10) || 0;
      if (en > maxTkt) maxTkt = en;
    });
  });
  const nextTicketNo = maxTkt >= 115 ? maxTkt + 1 : 115;

  let maxCargo = 0;
  cargo.forEach(c => {
    const n = parseInt(c.id, 10) || 0;
    if (n > maxCargo) maxCargo = n;
  });
  const nextCargoNo = maxCargo >= 158 ? maxCargo + 1 : 158;

  const maxDebt = debts.reduce((m, d) => Math.max(m, parseInt(d.id, 10) || 0), 0);
  const nextDebtInvNo = maxDebt + 1;

  const maxTransit = transit.reduce((m, t) => Math.max(m, parseInt(t.id, 10) || 0), 0);
  const nextTransitNo = maxTransit + 1;

  state.data.meta = { nextTicketNo, nextCargoNo, nextDebtInvNo, nextTransitNo };

  const tktInp = document.getElementById("passTicketNo");
  if (tktInp && !document.getElementById("passEditId")?.value) tktInp.value = nextTicketNo;

  const cargoInp = document.getElementById("cargoInvNo");
  if (cargoInp && !document.getElementById("cargoEditId")?.value) cargoInp.value = nextCargoNo;

  const debtInp = document.getElementById("debtInvNo");
  if (debtInp) debtInp.value = nextDebtInvNo;

  const transitInp = document.getElementById("transitInvNo");
  if (transitInp && !document.getElementById("transitEditId")?.value) transitInp.value = nextTransitNo;
}

function switchTab(tabId) {
  if (tabId !== "barcode" && typeof stopTicketScanner === "function") stopTicketScanner();
  if (tabId === "users" && !canManageUsers()) {
    alert("عذراً، إدارة المستخدمين مخصصة للمالك والمدير العام فقط.");
    return;
  }
  if (["drivers", "financials", "salaries"].includes(tabId) && !canFinance()) {
    alert("عذراً، هذا القسم مخصص للإدارة المالية والمدير العام فقط.");
    return;
  }
  state.currentTab = tabId;
  document.querySelectorAll(".tab-content").forEach(el => el.classList.add("hidden"));
  document.getElementById(`module-${tabId}`)?.classList.remove("hidden");

  document.querySelectorAll(".tab-btn").forEach(btn => {
    const isHidden = btn.classList.contains("hidden");
    btn.className = `tab-btn w-full flex items-center gap-3 px-3.5 py-3 rounded-xl text-xs font-bold transition bg-zinc-800/80 text-zinc-300 hover:text-gold hover:bg-zinc-800 text-right ${isHidden ? "hidden" : ""}`;
  });
  const activeBtn = document.getElementById(`tab-${tabId}`);
  if (activeBtn) {
    activeBtn.className = "tab-btn w-full flex items-center gap-3 px-3.5 py-3 rounded-xl text-xs font-bold transition gold-gradient-bg text-black shadow text-right";
  }

  const sidebar = document.getElementById("appSidebar");
  const overlay = document.getElementById("sidebarOverlay");
  if (window.innerWidth < 1024 && sidebar?.classList.contains("mobile-open")) {
    sidebar.classList.remove("mobile-open");
    overlay?.classList.add("hidden");
  }

  refreshUI();
}

function switchFinancialSubTab(subId) {
  if (!canFinance()) return;
  const isCreate = subId === "create-debt-inv";
  if (isCreate) calculateNextSequenceNumbers();
  document.getElementById("fin-sub-debts")?.classList.toggle("hidden", isCreate);
  document.getElementById("fin-sub-create-debt-inv")?.classList.toggle("hidden", !isCreate);
}

function toggleSidebar() {
  const sidebar = document.getElementById("appSidebar");
  const wrapper = document.getElementById("mainContentWrapper");
  const overlay = document.getElementById("sidebarOverlay");
  if (!sidebar || !wrapper) return;

  if (window.innerWidth >= 1024) {
    sidebar.classList.toggle("collapsed");
    wrapper.style.marginRight = sidebar.classList.contains("collapsed") ? "0px" : "256px";
  } else {
    sidebar.classList.toggle("mobile-open");
    overlay?.classList.toggle("hidden", !sidebar.classList.contains("mobile-open"));
  }
}

function detectAndApplyDeviceLayout() {
  const root = document.getElementById("htmlRoot");
  const label = document.getElementById("deviceModeLabel");
  const btn = document.getElementById("deviceModeBtn");
  if (!root) return;
  const isMobileUA = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
  const useMobile =
    state.forcedDeviceMode === "mobile" ||
    (state.forcedDeviceMode === "auto" && (isMobileUA || window.innerWidth <= 820));
  root.classList.toggle("device-mobile", useMobile);
  root.classList.toggle("device-desktop", !useMobile);
  if (label) label.innerText = useMobile ? "وضع الأندرويد" : "وضع الديسك توب";
  if (btn) {
    btn.innerHTML = `<i class="fa-solid ${useMobile ? "fa-mobile-screen" : "fa-desktop"}"></i> <span id="deviceModeLabel">${useMobile ? "وضع الأندرويد" : "وضع الديسك توب"}</span>`;
  }
}

function toggleDeviceLayoutMode() {
  const root = document.getElementById("htmlRoot");
  state.forcedDeviceMode = root?.classList.contains("device-mobile") ? "desktop" : "mobile";
  detectAndApplyDeviceLayout();
}

function toggleLanguage() {
  state.currentLang = state.currentLang === "ar" ? "en" : "ar";
  const isEn = state.currentLang === "en";
  const htmlRoot = document.getElementById("htmlRoot");
  if (htmlRoot) {
    htmlRoot.setAttribute("dir", isEn ? "ltr" : "rtl");
    htmlRoot.setAttribute("lang", isEn ? "en" : "ar");
  }
  const langBtn = document.getElementById("langToggleBtn");
  if (langBtn) langBtn.innerHTML = `<i class="fa-solid fa-globe"></i> ${isEn ? "العربية" : "English"}`;
  refreshUI();
}

// ================= لوحة التحكم والرسوم البيانية =================
let barChart = null;
let pieChart = null;

function renderDashboardData() {
  const pass = filterByScope(listFromCol("passengers"));
  const cargo = filterByScope(listFromCol("cargo"));
  const vouchers = filterByScope(listFromCol("vouchers"));
  const drivers = filterByScope(listFromCol("drivers"));
  const transit = filterByScope(listFromCol("transitVisas"));

  const tktRev = pass.filter(p => p.payMethod === "مدفوع").reduce((s, p) => s + (Number(p.fare) || 0), 0);
  const cargoRev = cargo.filter(c => c.paymentStatus === "مدفوع").reduce((s, c) => s + (Number(c.grandTotal) || 0), 0);
  const transitRev = transit.filter(t => t.paymentStatus === "تم الدفع والاصدار").reduce((s, t) => s + (Number(t.amount) || 0), 0);
  const vRec = vouchers.filter(v => v.type === "قبض").reduce((s, v) => s + (Number(v.amount) || 0), 0);

  const drvExp = drivers.reduce((s, d) => s + (Number(d.totalExpenses) || 0), 0);
  const vExp = vouchers.filter(v => v.type === "صرف").reduce((s, v) => s + (Number(v.amount) || 0), 0);
  const totalExp = drvExp + vExp;
  const netBox = tktRev + cargoRev + transitRev + vRec - totalExp;

  const setText = (id, v) => {
    const el = document.getElementById(id);
    if (el) el.innerText = v;
  };
  setText("dashTotalPassengers", pass.length);
  setText("dashTotalDriversExp", `${drvExp} AED`);
  setText("dashTotalExpenses", `${totalExp} AED`);
  setText("dashNetProfit", `${netBox} AED`);

  const ctxBar = document.getElementById("financialBarChart");
  if (ctxBar && typeof Chart !== "undefined") {
    if (barChart) barChart.destroy();
    barChart = new Chart(ctxBar.getContext("2d"), {
      type: "bar",
      data: {
        labels: ["تذاكر مدفوعة", "شحن مدفوع", "المصروفات", "الصندوق"],
        datasets: [
          {
            label: "المبلغ (درهم)",
            data: [tktRev, cargoRev, totalExp, netBox],
            backgroundColor: ["#D4AF37", "#10b981", "#ef4444", "#f59e0b"],
            borderRadius: 8
          }
        ]
      },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } }
    });
  }

  const paidCnt =
    pass.filter(p => p.payMethod === "مدفوع").length +
    cargo.filter(c => c.paymentStatus === "مدفوع").length;
  const unpaidCnt = pass.length + cargo.length - paidCnt;
  const ctxPie = document.getElementById("paymentStatusPieChart");
  if (ctxPie && typeof Chart !== "undefined") {
    if (pieChart) pieChart.destroy();
    pieChart = new Chart(ctxPie.getContext("2d"), {
      type: "doughnut",
      data: {
        labels: ["مدفوع", "آجل / غير مدفوع"],
        datasets: [{ data: [paidCnt, unpaidCnt], backgroundColor: ["#10b981", "#f59e0b"], borderWidth: 0 }]
      },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: "bottom" } } }
    });
  }
}

// ================= الباصات والرحلات =================
function onBusColorSelectChange() {
  const sel = document.getElementById("busColorSelect");
  const inp = document.getElementById("busColor");
  if (!sel || !inp) return;
  if (sel.value === "custom") {
    inp.value = "";
    inp.focus();
  } else {
    inp.value = sel.value;
  }
}

function populateBusDriversDropdown() {
  const sel = document.getElementById("busDriverSelect");
  if (!sel) return;
  const cur = sel.value;
  sel.innerHTML = `<option value="">-- اختر السائق الموكل --</option>`;
  const emps = listFromCol("employees");
  emps
    .filter(e => e.roleType === "سائق")
    .forEach(d => {
      const opt = document.createElement("option");
      opt.value = d.id;
      opt.textContent = `${d.name} (${d.branch || "فرع عجمان"})`;
      sel.appendChild(opt);
    });
  emps
    .filter(e => e.roleType !== "سائق")
    .forEach(e => {
      const opt = document.createElement("option");
      opt.value = e.id;
      opt.textContent = `${e.name} - ${e.roleType}`;
      sel.appendChild(opt);
    });
  if (cur) sel.value = cur;
}

async function handleSaveBus(e) {
  e.preventDefault();
  const editId = document.getElementById("busEditId")?.value || `bus_${Date.now()}`;
  const plateNo = (document.getElementById("busPlateNo")?.value || "").trim();
  const color = (document.getElementById("busColor")?.value || "").trim();
  const driverId = document.getElementById("busDriverSelect")?.value || "";
  if (!plateNo || !color || !driverId) {
    alert("أدخل رقم اللوحة واللون واختر السائق.");
    return;
  }
  const emp = listFromCol("employees").find(x => String(x.id) === String(driverId));
  const driverName = emp ? emp.name : "غير محدد";
  await saveItem("buses", editId, { plateNo, color, driverId, driverName });
  resetBusForm();
  alert("تم حفظ بيانات الباص ومزامنتها.");
}

function editBus(id) {
  const bus = listFromCol("buses").find(b => String(b.id) === String(id));
  if (!bus) return;
  document.getElementById("busEditId").value = bus.id;
  document.getElementById("busPlateNo").value = bus.plateNo || "";
  document.getElementById("busColor").value = bus.color || "";
  populateBusDriversDropdown();
  document.getElementById("busDriverSelect").value = bus.driverId || "";
  if (document.getElementById("busFormTitle")) {
    document.getElementById("busFormTitle").innerText = `تعديل الباص (${bus.plateNo})`;
  }
  document.getElementById("cancelEditBusBtn")?.classList.remove("hidden");
  document.getElementById("busEditAuditBox")?.classList.remove("hidden");
  renderAuditInto(bus.auditLog, bus.createdBy, bus.createdAt, "busEditAuditList");
}

function resetBusForm() {
  document.getElementById("busForm")?.reset();
  if (document.getElementById("busEditId")) document.getElementById("busEditId").value = "";
  if (document.getElementById("busFormTitle")) document.getElementById("busFormTitle").innerText = "إضافة / تعديل باص";
  document.getElementById("cancelEditBusBtn")?.classList.add("hidden");
  document.getElementById("busEditAuditBox")?.classList.add("hidden");
}

async function deleteBus(id) {
  if (!isOwnerOrGM()) {
    alert("الحذف متاح للمدير العام أو المالك فقط.");
    return;
  }
  await saveItem("buses", id, null, "remove");
}

function renderBusesTable() {
  const tbody = document.querySelector("#busesTable tbody");
  if (!tbody) return;
  tbody.innerHTML = "";
  const buses = listFromCol("buses");
  const trips = listFromCol("trips");
  if (!buses.length) {
    tbody.innerHTML = `<tr><td colspan="7" class="text-center text-zinc-500 py-5">لا توجد باصات مسجلة حالياً.</td></tr>`;
    return;
  }
  buses.forEach((bus, idx) => {
    const cnt = trips.filter(t => String(t.busId) === String(bus.id)).length;
    tbody.insertRow().innerHTML = `
      <td><strong>#${buses.length - idx}</strong></td>
      <td><span class="bg-amber-950/70 border border-gold/40 text-gold px-2.5 py-1 rounded-lg font-black text-xs">${escapeHtml(bus.plateNo)}</span></td>
      <td>${escapeHtml(bus.color)}</td>
      <td><strong class="text-emerald-400">${escapeHtml(bus.driverName || "غير محدد")}</strong></td>
      <td><span class="bg-indigo-950 text-indigo-300 px-2.5 py-1 rounded-full text-xs font-bold">${cnt} رحلات</span></td>
      <td>${escapeHtml(bus.branch || "فرع عجمان")}</td>
      <td class="space-x-1 space-x-reverse">
        <button onclick="editBus('${bus.id}')" class="bg-amber-600 text-black px-2 py-1 rounded text-xs font-bold"><i class="fa-solid fa-pen"></i></button>
        <button onclick="deleteBus('${bus.id}')" class="bg-red-900 text-white px-2 py-1 rounded text-xs"><i class="fa-solid fa-trash"></i></button>
      </td>
    `;
  });
}

function populateTripBusesDropdown() {
  const sel = document.getElementById("tripBusSelect");
  if (!sel) return;
  const cur = sel.value;
  sel.innerHTML = `<option value="">-- اختر من الباصات المسجلة (اختياري) --</option>`;
  listFromCol("buses").forEach(b => {
    const opt = document.createElement("option");
    opt.value = b.id;
    opt.textContent = `لوحة: ${b.plateNo} | اللون: ${b.color} | السائق: ${b.driverName || "غير محدد"}`;
    sel.appendChild(opt);
  });
  if (cur) sel.value = cur;
}

function onBusSelectedForTrip() {
  const busId = document.getElementById("tripBusSelect")?.value;
  const infoInp = document.getElementById("tripBusInfo");
  if (!busId || !infoInp) return;
  const b = listFromCol("buses").find(x => String(x.id) === String(busId));
  if (b) infoInp.value = `لوحة: ${b.plateNo} | اللون: ${b.color} | السائق: ${b.driverName || "غير محدد"}`;
}

async function handleSaveTrip(e) {
  e.preventDefault();
  if (!isOwnerOrGM()) {
    alert("إنشاء أو تعديل الرحلات متاح للمدير العام أو المالك فقط.");
    return;
  }
  const editId = document.getElementById("tripEditId")?.value || `trip_${Date.now()}`;
  const date = document.getElementById("tripDate")?.value || "-";
  const route = document.getElementById("tripRoute")?.value || "";
  const busId = document.getElementById("tripBusSelect")?.value || "";
  const busInfo = document.getElementById("tripBusInfo")?.value || "";
  const status = document.getElementById("tripStatus")?.value || "مجدولة";

  await saveItem("trips", editId, { date, route, busId, busInfo, status });
  resetTripForm();
  alert("تم حفظ الرحلة ومزامنتها.");
}

function editTrip(id) {
  if (!isOwnerOrGM()) return;
  const trip = listFromCol("trips").find(t => String(t.id) === String(id));
  if (!trip) return;
  document.getElementById("tripEditId").value = trip.id;
  document.getElementById("tripDate").value = trip.date !== "-" ? trip.date : "";
  document.getElementById("tripRoute").value = trip.route || "";
  populateTripBusesDropdown();
  if (document.getElementById("tripBusSelect")) document.getElementById("tripBusSelect").value = trip.busId || "";
  document.getElementById("tripBusInfo").value = trip.busInfo || "";
  document.getElementById("tripStatus").value = trip.status || "مجدولة";
  if (document.getElementById("tripFormTitle")) document.getElementById("tripFormTitle").innerText = "تعديل بيانات الرحلة";
  document.getElementById("cancelEditTripBtn")?.classList.remove("hidden");
}

async function markTripDeparted(id) {
  if (!isOwnerOrGM()) return;
  const trip = listFromCol("trips").find(t => String(t.id) === String(id));
  if (!trip) return;
  await saveItem("trips", id, { ...trip, status: "غادرت الرحلة" });
}

function resetTripForm() {
  document.getElementById("tripForm")?.reset();
  if (document.getElementById("tripEditId")) document.getElementById("tripEditId").value = "";
  if (document.getElementById("tripFormTitle")) document.getElementById("tripFormTitle").innerText = "إنشاء / تعديل رحلة";
  document.getElementById("cancelEditTripBtn")?.classList.add("hidden");
}

async function deleteTrip(id) {
  if (!isOwnerOrGM()) return;
  await saveItem("trips", id, null, "remove");
}

function openTripDetailsModal(tripId, mode = "ops") {
  state.activeTripModalId = String(tripId);
  state.activeTripModalMode = mode;
  const trip = listFromCol("trips").find(t => String(t.id) === String(tripId));
  if (!trip) return;

  const titleEl = document.getElementById("tripDetailsModalTitle");
  const subEl = document.getElementById("tripDetailsModalSub");
  const bodyEl = document.getElementById("tripDetailsModalBody");
  if (titleEl) titleEl.innerText = `تفاصيل الرحلة (${trip.route || ""})`;
  if (subEl) subEl.innerText = `التاريخ: ${trip.date || "-"} | الباص: ${trip.busInfo || "-"} | الحالة: ${trip.status || ""}`;

  const pass = listFromCol("passengers").filter(p => String(p.tripId) === String(tripId));
  const cargo = listFromCol("cargo").filter(c => String(c.tripId) === String(tripId));

  if (bodyEl) {
    bodyEl.innerHTML = `
      <div class="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
        <div class="bg-zinc-900/90 border border-zinc-800 rounded-xl p-3">
          <h4 class="font-bold text-gold mb-2">الركاب (${pass.length})</h4>
          ${
            pass.length
              ? pass
                  .map(
                    p =>
                      `<div class="py-1.5 border-b border-zinc-800/70 flex justify-between"><span>#${escapeHtml(p.id)} - <strong>${escapeHtml(p.name)}</strong> (${escapeHtml(p.origin)} ➔ ${escapeHtml(p.destination)})</span><span class="text-emerald-400 font-bold">${Number(p.fare) || 0} AED (${escapeHtml(p.payMethod)})</span></div>`
                  )
                  .join("")
              : `<div class="text-zinc-500">لا يوجد ركاب مسجلون في هذه الرحلة.</div>`
          }
        </div>
        <div class="bg-zinc-900/90 border border-zinc-800 rounded-xl p-3">
          <h4 class="font-bold text-emerald-400 mb-2">الشحن والأمتعة (${cargo.length})</h4>
          ${
            cargo.length
              ? cargo
                  .map(
                    c =>
                      `<div class="py-1.5 border-b border-zinc-800/70 flex justify-between"><span>#${escapeHtml(c.id)} - <strong>${escapeHtml(c.sender)}</strong> ➔ ${escapeHtml(c.receiver)}</span><span class="text-gold font-bold">${Number(c.grandTotal) || 0} AED (${escapeHtml(c.paymentStatus)})</span></div>`
                  )
                  .join("")
              : `<div class="text-zinc-500">لا توجد شحنات مسجلة في هذه الرحلة.</div>`
          }
        </div>
      </div>
    `;
  }

  document.getElementById("tripDetailsModal")?.classList.remove("hidden");
}

function renderTripsTable() {
  const tbody = document.querySelector("#tripsTable tbody");
  if (!tbody) return;
  tbody.innerHTML = "";
  const trips = listFromCol("trips").sort((a, b) => String(b.id).localeCompare(String(a.id)));
  const pass = listFromCol("passengers");
  const allowMod = isOwnerOrGM();
  const finOk = canFinance();

  trips.forEach((trip, idx) => {
    const cnt = pass.filter(p => String(p.tripId) === String(trip.id)).length;
    const isDep = trip.status === "غادرت الرحلة";
    const badge = isDep
      ? `<span class="bg-indigo-900 text-indigo-200 px-2 py-1 rounded text-xs font-bold">غادرت الرحلة</span>`
      : `<span class="bg-amber-950 text-amber-300 px-2 py-1 rounded text-xs font-bold">${escapeHtml(trip.status || "مجدولة")}</span>`;

    const viewBtn = !isDep
      ? `<button onclick="openTripDetailsModal('${trip.id}', 'ops')" class="bg-sky-600 text-white px-2.5 py-1 rounded text-xs font-bold">عرض</button>`
      : finOk
        ? `<button onclick="switchTab('financials'); openTripDetailsModal('${trip.id}', 'finance');" class="bg-indigo-700 text-white px-2.5 py-1 rounded text-xs font-bold">المالية</button>`
        : `<span class="text-[11px] text-zinc-500">مغادرة</span>`;

    tbody.insertRow().innerHTML = `
      <td><strong>#${trips.length - idx}</strong></td>
      <td><strong class="text-gold">${escapeHtml(trip.date)}</strong></td>
      <td>${escapeHtml(trip.route)}</td>
      <td>${escapeHtml(trip.busInfo)}</td>
      <td>${badge}</td>
      <td><span class="bg-indigo-950 text-indigo-300 px-2.5 py-1 rounded-full text-xs font-bold">${cnt} تذاكر</span></td>
      <td class="space-x-1 space-x-reverse">
        ${viewBtn}
        ${allowMod && !isDep ? `<button onclick="markTripDeparted('${trip.id}')" class="bg-indigo-600 text-white px-2 py-1 rounded text-xs font-bold">مغادرة</button>` : ""}
        ${allowMod ? `<button onclick="editTrip('${trip.id}')" class="bg-amber-600 text-black px-2 py-1 rounded text-xs font-bold"><i class="fa-solid fa-pen"></i></button>` : ""}
        ${allowMod ? `<button onclick="deleteTrip('${trip.id}')" class="bg-red-900 text-white px-2 py-1 rounded text-xs"><i class="fa-solid fa-trash"></i></button>` : ""}
      </td>
    `;
  });
}

function populateTripsDropdown() {
  const passSel = document.getElementById("passTripSelect");
  const cargoSel = document.getElementById("cargoTripSelect");
  const pCur = passSel?.value || "";
  const cCur = cargoSel?.value || "";
  if (passSel) passSel.innerHTML = `<option value="">-- اختر الرحلة أولاً --</option>`;
  if (cargoSel) cargoSel.innerHTML = `<option value="">-- اختر الرحلة المرتبطة (اختياري) --</option>`;

  listFromCol("trips")
    .sort((a, b) => String(b.id).localeCompare(String(a.id)))
    .forEach(trip => {
      const isDep = trip.status === "غادرت الرحلة";
      const allowDep =
        state.financeOverrideDepartedTripId && String(state.financeOverrideDepartedTripId) === String(trip.id);
      const label = `${trip.date !== "-" ? trip.date : "بدون تاريخ"} (${trip.route}) - ${trip.busInfo} [${trip.status || "مجدولة"}]`;
      [passSel, cargoSel].forEach(sel => {
        if (!sel) return;
        const opt = document.createElement("option");
        opt.value = trip.id;
        opt.textContent = label;
        if (isDep && !allowDep) opt.disabled = true;
        sel.appendChild(opt);
      });
    });

  if (passSel && pCur) passSel.value = pCur;
  if (cargoSel && cCur) cargoSel.value = cCur;
}

// ================= التذاكر والركاب =================
function updateReportingTimeAutomatically() {
  const origin = document.getElementById("passOrigin")?.value;
  const dateStr = document.getElementById("passDate")?.value;
  const timeInp = document.getElementById("passReportingTime");
  if (!timeInp) return;
  let isWed = false;
  if (dateStr) {
    const [y, m, d] = dateStr.split("-").map(Number);
    if (y && m && d && new Date(y, m - 1, d).getDay() === 3) isWed = true;
  }
  const map = {
    عجمان: "4:00 عصراً",
    "بني ياس": isWed ? "6:00 مساءً" : "5:30 مساءً",
    العين: "7:00 مساءً",
    عبري: "9:00 مساءً",
    شحن: "7:00 صباحاً",
    المكلا: "1:30 ظهراً",
    القيضة: "4:00 عصراً",
    عدن: "6:00 صباحاً"
  };
  if (map[origin]) timeInp.value = map[origin];
}

function onPassengerCountChanged() {
  const count = parseInt(document.getElementById("passCount")?.value || "1", 10);
  const box = document.getElementById("extraPassengersContainer");
  const rows = document.getElementById("extraPassengersRows");
  if (!box || !rows) return;
  rows.innerHTML = "";
  const baseNo = parseInt(document.getElementById("passTicketNo")?.value || state.data.meta.nextTicketNo || 115, 10);
  if (count > 1) {
    box.classList.remove("hidden");
    for (let i = 1; i < count; i++) {
      const subNo = baseNo + i;
      rows.innerHTML += `
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-2 bg-zinc-900 p-2 rounded border border-zinc-800 items-center">
          <div class="flex items-center gap-1.5">
            <span class="bg-amber-950 text-gold border border-gold/40 px-2 py-1 rounded text-[11px] font-black">#${subNo}</span>
            <input type="hidden" class="extra-ticket-no" value="${subNo}">
            <input type="text" placeholder="اسم المرافق ${i}" class="extra-name w-full bg-darkbg border border-zinc-700 rounded p-2 text-xs text-zinc-200" required>
          </div>
          <input type="text" placeholder="جواز / هوية المرافق ${i}" class="extra-passport bg-darkbg border border-zinc-700 rounded p-2 text-xs text-zinc-200" required>
          <input type="tel" placeholder="هاتف المرافق ${i} (اختياري)" class="extra-phone bg-darkbg border border-zinc-700 rounded p-2 text-xs text-zinc-200">
        </div>
      `;
    }
  } else {
    box.classList.add("hidden");
  }
}

async function handleSavePassenger(e) {
  e.preventDefault();
  const editId = document.getElementById("passEditId")?.value || "";
  const tktId = (document.getElementById("passTicketNo")?.value || "").trim();
  const tripId = document.getElementById("passTripSelect")?.value || "";
  if (!tripId) {
    alert("اختر الرحلة أولاً.");
    return;
  }

  const count = parseInt(document.getElementById("passCount")?.value || "1", 10);
  const extraPassengers = [];
  if (count > 1) {
    const names = document.querySelectorAll(".extra-name");
    const passes = document.querySelectorAll(".extra-passport");
    const phones = document.querySelectorAll(".extra-phone");
    const nos = document.querySelectorAll(".extra-ticket-no");
    const base = parseInt(tktId, 10) || 115;
    names.forEach((el, i) => {
      extraPassengers.push({
        ticketNo: nos[i]?.value?.trim() || String(base + i + 1),
        name: el.value,
        passport: passes[i]?.value || "",
        phone: phones[i]?.value || ""
      });
    });
  }

  const payMethod = document.getElementById("passPayMethod")?.value || "مدفوع";
  const existing = editId ? listFromCol("passengers").find(x => String(x.id) === String(editId)) : null;
  if (existing && existing.payMethod !== payMethod && !canFinance()) {
    alert("تغيير حالة السداد متاح للإدارة المالية فقط.");
    return;
  }

  const record = {
    id: tktId,
    tripId,
    agent: document.getElementById("passAgent")?.value || "النظام",
    name: document.getElementById("passName")?.value || "",
    phone: document.getElementById("passPhone")?.value || "",
    passport: document.getElementById("passPassport")?.value || "",
    passengerCount: count,
    extraPassengers,
    origin: document.getElementById("passOrigin")?.value || "",
    destination: document.getElementById("passDestination")?.value || "",
    date: document.getElementById("passDate")?.value || getTodayStr(),
    reportingTime: document.getElementById("passReportingTime")?.value || "",
    fare: parseFloat(document.getElementById("passManualTotal")?.value || "0") || 0,
    payMethod,
    notes: (document.getElementById("passNotes")?.value || "").trim()
  };

  await saveItem("passengers", tktId, record);
  state.previewTicket = record;
  state.financeOverrideDepartedTripId = null;
  resetPassengerForm();
  alert("تم حفظ التذكرة ومزامنتها مع Realtime Database.");
}

function editPassenger(id) {
  const p = listFromCol("passengers").find(x => String(x.id) === String(id));
  if (!p) return;
  document.getElementById("passEditId").value = p.id;
  document.getElementById("passTicketNo").value = p.id;
  populateTripsDropdown();
  document.getElementById("passTripSelect").value = p.tripId || "";
  document.getElementById("passAgent").value = p.agent || "النظام";
  document.getElementById("passDate").value = p.date || getTodayStr();
  document.getElementById("passManualTotal").value = p.fare || 0;
  document.getElementById("passCount").value = p.passengerCount || 1;
  onPassengerCountChanged();
  document.getElementById("passName").value = p.name || "";
  document.getElementById("passPhone").value = p.phone || "";
  document.getElementById("passPassport").value = p.passport || "";
  document.getElementById("passOrigin").value = p.origin || "";
  document.getElementById("passDestination").value = p.destination || "";
  document.getElementById("passPayMethod").value = p.payMethod || "مدفوع";
  document.getElementById("passReportingTime").value = p.reportingTime || "";
  if (document.getElementById("passNotes")) document.getElementById("passNotes").value = p.notes || "";
  if (document.getElementById("passFormTitle")) document.getElementById("passFormTitle").innerText = `تعديل التذكرة #${p.id}`;
  document.getElementById("cancelEditPassBtn")?.classList.remove("hidden");
  document.getElementById("passEditAuditBox")?.classList.remove("hidden");
  renderAuditInto(p.auditLog, p.createdBy, p.createdAt, "passEditAuditList");
}

function resetPassengerForm() {
  document.getElementById("passengerForm")?.reset();
  if (document.getElementById("passEditId")) document.getElementById("passEditId").value = "";
  if (document.getElementById("passDate")) document.getElementById("passDate").value = getTodayStr();
  if (document.getElementById("passManualTotal")) document.getElementById("passManualTotal").value = 350;
  document.getElementById("extraPassengersContainer")?.classList.add("hidden");
  if (document.getElementById("passFormTitle")) document.getElementById("passFormTitle").innerText = "إصدار تذكرة سفر جديدة";
  document.getElementById("cancelEditPassBtn")?.classList.add("hidden");
  document.getElementById("passEditAuditBox")?.classList.add("hidden");
  updateReportingTimeAutomatically();
  calculateNextSequenceNumbers();
}

// ================= فواتير الشحن =================
function addCargoItemRow(descVal = "", qtyVal = 1, priceVal = "") {
  const tbody = document.getElementById("cargoItemsRowsContainer");
  if (!tbody) return;
  const tr = document.createElement("tr");
  tr.className = "border-b border-zinc-800/60";
  tr.innerHTML = `
    <td class="p-1.5"><input type="text" value="${escapeHtml(descVal)}" placeholder="وصف الصنف..." class="cargo-item-desc w-full bg-zinc-900 border border-zinc-700 rounded p-2 text-xs text-zinc-200" required></td>
    <td class="p-1.5"><input type="number" step="any" min="0.01" value="${qtyVal}" class="cargo-item-qty w-full bg-zinc-900 border border-zinc-700 rounded p-2 text-xs text-center text-zinc-200" required></td>
    <td class="p-1.5"><input type="number" step="any" min="0" value="${priceVal}" placeholder="0.00" oninput="calculateCargoTotal()" class="cargo-item-price w-full bg-zinc-900 border border-gold rounded p-2 text-xs text-gold font-bold" required></td>
    <td class="p-1.5 text-center"><button type="button" onclick="this.closest('tr').remove(); calculateCargoTotal();" class="text-red-400"><i class="fa-solid fa-trash"></i></button></td>
  `;
  tbody.appendChild(tr);
  calculateCargoTotal();
}

function calculateCargoTotal() {
  let sum = 0;
  document.querySelectorAll(".cargo-item-price").forEach(inp => {
    sum += parseFloat(inp.value) || 0;
  });
  const totalInp = document.getElementById("cargoManualTotal");
  if (totalInp) totalInp.value = Math.round(sum * 100) / 100;
}

async function handleSaveCargo(e) {
  e.preventDefault();
  const editId = document.getElementById("cargoEditId")?.value || "";
  const cId = (document.getElementById("cargoInvNo")?.value || "").trim();
  const items = [];
  document.querySelectorAll("#cargoItemsRowsContainer tr").forEach(tr => {
    items.push({
      desc: tr.querySelector(".cargo-item-desc")?.value || "",
      qty: parseFloat(tr.querySelector(".cargo-item-qty")?.value || "1") || 1,
      price: parseFloat(tr.querySelector(".cargo-item-price")?.value || "0") || 0
    });
  });

  const payStatus = document.getElementById("cargoPaymentStatus")?.value || "مدفوع";
  const existing = editId ? listFromCol("cargo").find(x => String(x.id) === String(editId)) : null;
  if (existing && existing.paymentStatus !== payStatus && !canFinance()) {
    alert("تغيير حالة السداد متاح للإدارة المالية فقط.");
    return;
  }

  const record = {
    id: cId,
    tripId: document.getElementById("cargoTripSelect")?.value || "",
    date: document.getElementById("cargoDate")?.value || getTodayStr(),
    sender: document.getElementById("cargoSenderName")?.value || "",
    senderPhone: document.getElementById("cargoSenderPhone")?.value || "",
    senderAddress: document.getElementById("cargoSenderAddress")?.value || "",
    receiver: document.getElementById("cargoReceiverName")?.value || "",
    receiverPhone: document.getElementById("cargoReceiverPhone")?.value || "",
    receiverAddress: document.getElementById("cargoReceiverAddress")?.value || "",
    items,
    grandTotal: parseFloat(document.getElementById("cargoManualTotal")?.value || "0") || 0,
    paymentStatus: payStatus,
    deliveryStatus: existing?.deliveryStatus || CARGO_DELIVERY_STATUSES[0],
    notes: (document.getElementById("cargoNotes")?.value || "").trim()
  };

  await saveItem("cargo", cId, record);
  state.previewCargo = record;
  state.financeOverrideDepartedTripId = null;
  resetCargoForm();
  alert("تم حفظ فاتورة الشحن ومزامنتها.");
}

function editCargo(id) {
  const c = listFromCol("cargo").find(x => String(x.id) === String(id));
  if (!c) return;
  document.getElementById("cargoEditId").value = c.id;
  document.getElementById("cargoInvNo").value = c.id;
  populateTripsDropdown();
  if (document.getElementById("cargoTripSelect")) document.getElementById("cargoTripSelect").value = c.tripId || "";
  document.getElementById("cargoDate").value = c.date || getTodayStr();
  document.getElementById("cargoSenderName").value = c.sender || "";
  document.getElementById("cargoSenderPhone").value = c.senderPhone || "";
  document.getElementById("cargoSenderAddress").value = c.senderAddress || "";
  document.getElementById("cargoReceiverName").value = c.receiver || "";
  document.getElementById("cargoReceiverPhone").value = c.receiverPhone || "";
  document.getElementById("cargoReceiverAddress").value = c.receiverAddress || "";
  document.getElementById("cargoPaymentStatus").value = c.paymentStatus || "مدفوع";
  if (document.getElementById("cargoNotes")) document.getElementById("cargoNotes").value = c.notes || "";

  const rowsBox = document.getElementById("cargoItemsRowsContainer");
  if (rowsBox) {
    rowsBox.innerHTML = "";
    if (Array.isArray(c.items) && c.items.length) c.items.forEach(it => addCargoItemRow(it.desc, it.qty, it.price));
    else addCargoItemRow();
  }
  document.getElementById("cargoManualTotal").value = c.grandTotal || 0;
  if (document.getElementById("cargoFormTitle")) document.getElementById("cargoFormTitle").innerText = `تعديل فاتورة الشحن #${c.id}`;
  document.getElementById("cancelEditCargoBtn")?.classList.remove("hidden");
  document.getElementById("cargoEditAuditBox")?.classList.remove("hidden");
  renderAuditInto(c.auditLog, c.createdBy, c.createdAt, "cargoEditAuditList");
}

function resetCargoForm() {
  document.getElementById("cargoForm")?.reset();
  if (document.getElementById("cargoEditId")) document.getElementById("cargoEditId").value = "";
  const rowsBox = document.getElementById("cargoItemsRowsContainer");
  if (rowsBox) {
    rowsBox.innerHTML = "";
    addCargoItemRow();
  }
  if (document.getElementById("cargoFormTitle")) document.getElementById("cargoFormTitle").innerText = "فاتورة أمتعة وبضائع";
  document.getElementById("cancelEditCargoBtn")?.classList.add("hidden");
  document.getElementById("cargoEditAuditBox")?.classList.add("hidden");
  calculateNextSequenceNumbers();
}

// ================= السندات والفواتير الآجلة والرواتب والسائقين =================
async function handleSaveVoucher(e) {
  e.preventDefault();
  if (!canFinance()) {
    alert("غير مصرح لك.");
    return;
  }
  const id = `vch_${Date.now()}`;
  await saveItem("vouchers", id, {
    id,
    type: document.getElementById("vType")?.value || "قبض",
    date: document.getElementById("vDate")?.value || getTodayStr(),
    amount: parseFloat(document.getElementById("vAmount")?.value || "0") || 0,
    receiver: (document.getElementById("vReceiver")?.value || "").trim(),
    desc: document.getElementById("vDesc")?.value || ""
  });
  document.getElementById("voucherForm")?.reset();
  if (document.getElementById("vDate")) document.getElementById("vDate").value = getTodayStr();
}

function renderVouchersTable() {
  const tbody = document.querySelector("#vouchersTable tbody");
  if (!tbody) return;
  tbody.innerHTML = "";
  filterByScope(listFromCol("vouchers")).forEach(v => {
    const badge =
      v.type === "قبض"
        ? `<span class="bg-emerald-950 text-emerald-400 px-2 py-0.5 rounded font-bold">سند قبض</span>`
        : `<span class="bg-red-950 text-red-400 px-2 py-0.5 rounded font-bold">سند صرف</span>`;
    tbody.insertRow().innerHTML = `
      <td>${badge}</td>
      <td>${escapeHtml(v.date)}</td>
      <td><strong>${escapeHtml(v.receiver || "-")}</strong></td>
      <td>${escapeHtml(v.desc || "")}</td>
      <td class="font-bold">${Number(v.amount) || 0} AED</td>
      <td>${escapeHtml(v.branch || "فرع عجمان")}</td>
      <td><button onclick="deleteRecord('vouchers', '${v.id}')" class="text-red-400"><i class="fa-solid fa-trash"></i></button></td>
    `;
  });
}

async function handleSaveDebtInvoice(e) {
  e.preventDefault();
  if (!canFinance()) {
    alert("غير مصرح لك.");
    return;
  }
  const subTotal = parseFloat(document.getElementById("debtInvSubTotal")?.value || "0") || 0;
  const paid = parseFloat(document.getElementById("debtInvPaidAmount")?.value || "0") || 0;
  const remaining =
    parseFloat(document.getElementById("debtInvNetTotal")?.value || "0") || subTotal - paid;
  const id = (document.getElementById("debtInvNo")?.value || "").trim() || String(Date.now());
  await saveItem("debtInvoices", id, {
    id,
    date: document.getElementById("debtInvDate")?.value || getTodayStr(),
    customerName: document.getElementById("debtInvCustomerName")?.value || "",
    customerPhone: document.getElementById("debtInvCustomerPhone")?.value || "",
    customerAddress: document.getElementById("debtInvCustomerAddress")?.value || "",
    subTotal,
    paid,
    remaining
  });
  document.getElementById("debtInvoiceForm")?.reset();
  switchFinancialSubTab("debts");
}

function renderDebtInvoicesTable() {
  const tbody = document.querySelector("#debtInvoicesTable tbody");
  if (!tbody) return;
  tbody.innerHTML = "";
  filterByScope(listFromCol("debtInvoices"))
    .sort(compareIdsDesc)
    .forEach(d => {
      tbody.insertRow().innerHTML = `
      <td><strong class="text-gold">#${escapeHtml(d.id)}</strong></td>
      <td>${escapeHtml(d.date)}</td>
      <td>${escapeHtml(d.customerName)}</td>
      <td>${escapeHtml(d.customerPhone)}</td>
      <td>${Number(d.subTotal) || 0} AED</td>
      <td class="text-emerald-400">${Number(d.paid) || 0} AED</td>
      <td class="text-amber-400 font-bold">${Number(d.remaining) || 0} AED</td>
      <td>${escapeHtml(d.branch || "فرع عجمان")}</td>
      <td><button onclick="deleteRecord('debtInvoices', '${d.id}')" class="bg-red-900 text-white px-2 py-1 rounded text-xs"><i class="fa-solid fa-trash"></i></button></td>
    `;
    });
}

function buildDriverItemsRows(existingItems = null) {
  const box = document.getElementById("driverItemsRowsContainer");
  if (!box) return;
  box.innerHTML = "";
  STANDARD_DRIVER_ITEMS.forEach((desc, idx) => {
    const it = existingItems?.[idx] || {};
    box.insertAdjacentHTML(
      "beforeend",
      `
      <tr class="border-b border-zinc-800/60">
        <td class="p-2 font-bold text-zinc-200 driver-item-desc">${escapeHtml(desc)}</td>
        <td class="p-2"><input type="number" step="any" value="${it.roha || 0}" class="drv-roha w-full bg-darkbg border border-zinc-700 rounded p-1.5 text-xs text-center text-zinc-200" oninput="calculateDriverNet()"></td>
        <td class="p-2"><input type="number" step="any" value="${it.rajah || 0}" class="drv-rajah w-full bg-darkbg border border-zinc-700 rounded p-1.5 text-xs text-center text-zinc-200" oninput="calculateDriverNet()"></td>
        <td class="p-2"><input type="text" value="${escapeHtml(it.note || "")}" placeholder="ملاحظات..." class="drv-note w-full bg-darkbg border border-zinc-700 rounded p-1.5 text-xs text-zinc-200"></td>
      </tr>
    `
    );
  });
  calculateDriverNet();
}

function calculateDriverNet() {
  let rohaSum = 0;
  let rajahSum = 0;
  document.querySelectorAll("#driverItemsRowsContainer tr").forEach(tr => {
    rohaSum += parseFloat(tr.querySelector(".drv-roha")?.value || "0") || 0;
    rajahSum += parseFloat(tr.querySelector(".drv-rajah")?.value || "0") || 0;
  });
  const elR = document.getElementById("formTotalRoha");
  const elJ = document.getElementById("formTotalRajah");
  if (elR) elR.innerText = rohaSum;
  if (elJ) elJ.innerText = rajahSum;
  const due = parseFloat(document.getElementById("drvTripDue")?.value || "0") || 0;
  const rem = parseFloat(document.getElementById("drvRemaining")?.value || "0") || 0;
  const netInp = document.getElementById("drvNetDue");
  if (netInp) netInp.value = `${due - rem} AED`;
}

async function handleSaveDriverAccount(e) {
  e.preventDefault();
  if (!canFinance()) {
    alert("غير مصرح لك.");
    return;
  }
  const id = document.getElementById("driverEditId")?.value || `drv_${Date.now()}`;
  const items = [];
  let totalExpenses = 0;
  document.querySelectorAll("#driverItemsRowsContainer tr").forEach(tr => {
    const roha = parseFloat(tr.querySelector(".drv-roha")?.value || "0") || 0;
    const rajah = parseFloat(tr.querySelector(".drv-rajah")?.value || "0") || 0;
    totalExpenses += roha + rajah;
    items.push({
      desc: tr.querySelector(".driver-item-desc")?.innerText || "",
      roha,
      rajah,
      note: tr.querySelector(".drv-note")?.value || "-"
    });
  });
  const tripDue = parseFloat(document.getElementById("drvTripDue")?.value || "0") || 0;
  const remaining = parseFloat(document.getElementById("drvRemaining")?.value || "0") || 0;

  await saveItem("drivers", id, {
    id,
    date: document.getElementById("drvDate")?.value || getTodayStr(),
    busNo: document.getElementById("drvBusNo")?.value || "",
    driverName: document.getElementById("drvName")?.value || "",
    items,
    totalExpenses,
    tripDue,
    remaining,
    netDue: tripDue - remaining
  });
  resetDriverForm();
  alert("تم حفظ حساب السائق ومزامنته.");
}

function resetDriverForm() {
  document.getElementById("driverForm")?.reset();
  if (document.getElementById("driverEditId")) document.getElementById("driverEditId").value = "";
  if (document.getElementById("drvDate")) document.getElementById("drvDate").value = getTodayStr();
  buildDriverItemsRows();
  document.getElementById("cancelEditDriverBtn")?.classList.add("hidden");
  document.getElementById("driverEditAuditBox")?.classList.add("hidden");
}

function renderDriversTable() {
  const tbody = document.querySelector("#driversTable tbody");
  if (!tbody) return;
  tbody.innerHTML = "";
  const list = filterByScope(listFromCol("drivers")).sort((a, b) => String(b.id).localeCompare(String(a.id)));
  list.forEach((d, idx) => {
    tbody.insertRow().innerHTML = `
      <td><strong>#${list.length - idx}</strong></td>
      <td><strong class="text-gold">${escapeHtml(d.date)}</strong></td>
      <td>${escapeHtml(d.busNo)}</td>
      <td><strong>${escapeHtml(d.driverName)}</strong></td>
      <td class="text-red-400 font-bold">${Number(d.totalExpenses) || 0} AED</td>
      <td class="text-emerald-400 font-bold">${Number(d.netDue) || 0} AED</td>
      <td><button onclick="deleteRecord('drivers', '${d.id}')" class="bg-red-900 text-white px-2 py-1 rounded text-xs"><i class="fa-solid fa-trash"></i></button></td>
    `;
  });
}

async function handleSaveEmployee(e) {
  e.preventDefault();
  if (!canFinance()) {
    alert("غير مصرح لك.");
    return;
  }
  const id = document.getElementById("empEditId")?.value || `emp_${Date.now()}`;
  const existing = listFromCol("employees").find(x => String(x.id) === String(id));
  await saveItem("employees", id, {
    id,
    name: (document.getElementById("empName")?.value || "").trim(),
    roleType: document.getElementById("empRoleType")?.value || "موظف",
    baseRate: parseFloat(document.getElementById("empBaseRate")?.value || "0") || 0,
    workUnits: parseFloat(document.getElementById("empWorkUnits")?.value || "0") || 0,
    advances: existing?.advances || 0
  });
  resetEmployeeForm();
}

function resetEmployeeForm() {
  document.getElementById("employeeForm")?.reset();
  if (document.getElementById("empEditId")) document.getElementById("empEditId").value = "";
  document.getElementById("cancelEditEmpBtn")?.classList.add("hidden");
  document.getElementById("empEditAuditBox")?.classList.add("hidden");
}

function populateAdvanceEmployeesDropdown() {
  const sel = document.getElementById("advEmpSelect");
  if (!sel) return;
  const cur = sel.value;
  sel.innerHTML = `<option value="">-- اختر الموظف أو السائق --</option>`;
  filterByScope(listFromCol("employees")).forEach(emp => {
    const opt = document.createElement("option");
    opt.value = emp.id;
    opt.textContent = `${emp.name} (${emp.roleType})`;
    sel.appendChild(opt);
  });
  if (cur) sel.value = cur;
}

async function handleSaveAdvance(e) {
  e.preventDefault();
  if (!canFinance()) {
    alert("غير مصرح لك.");
    return;
  }
  const empId = document.getElementById("advEmpSelect")?.value;
  const amount = parseFloat(document.getElementById("advAmount")?.value || "0") || 0;
  const date = document.getElementById("advDate")?.value || getTodayStr();
  const note = (document.getElementById("advNote")?.value || "").trim();
  const emp = listFromCol("employees").find(x => String(x.id) === String(empId));
  if (!emp || amount <= 0) {
    alert("اختر الموظف وأدخل مبلغاً صحيحاً.");
    return;
  }

  await saveItem("employees", emp.id, { ...emp, advances: (Number(emp.advances) || 0) + amount });
  const vId = `vch_${Date.now()}`;
  await saveItem("vouchers", vId, {
    id: vId,
    type: "صرف",
    date,
    amount,
    receiver: emp.name,
    desc: `سند سلفة (${emp.roleType}) ${note ? "- " + note : ""}`,
    branch: emp.branch
  });
  document.getElementById("advanceForm")?.reset();
  if (document.getElementById("advDate")) document.getElementById("advDate").value = getTodayStr();
}

function renderEmployeesSalaryTable() {
  const tbody = document.querySelector("#employeesSalaryTable tbody");
  if (!tbody) return;
  tbody.innerHTML = "";
  filterByScope(listFromCol("employees")).forEach(emp => {
    const gross = (Number(emp.baseRate) || 0) * (Number(emp.workUnits) || 0);
    const adv = Number(emp.advances) || 0;
    const net = gross - adv;
    tbody.insertRow().innerHTML = `
      <td><strong>${escapeHtml(emp.name)}</strong></td>
      <td>${escapeHtml(emp.roleType)}</td>
      <td>${Number(emp.baseRate) || 0} AED</td>
      <td>${Number(emp.workUnits) || 0}</td>
      <td>${gross} AED</td>
      <td class="text-red-400">-${adv} AED</td>
      <td class="font-black ${net >= 0 ? "text-emerald-400" : "text-red-500"}">${net} AED</td>
      <td>${escapeHtml(emp.branch || "فرع عجمان")}</td>
      <td><button onclick="deleteRecord('employees', '${emp.id}')" class="bg-red-900 text-white px-2 py-1 rounded text-xs"><i class="fa-solid fa-trash"></i></button></td>
    `;
  });
}

// ================= البحث والجداول والحذف والنسخ الاحتياطي =================
async function deleteRecord(col, idOrIdx) {
  if (["passengers", "cargo"].includes(col) && !isOwnerOrGM()) {
    alert("الحذف متاح للمدير العام أو المالك فقط.");
    return;
  }
  if (["vouchers", "debtInvoices"].includes(col) && !canFinance()) {
    alert("الحذف متاح للإدارة المالية فقط.");
    return;
  }
  let targetId = idOrIdx;
  if (typeof idOrIdx === "number") {
    const list = listFromCol(col);
    if (!list[idOrIdx]) return;
    targetId = list[idOrIdx].id;
  }
  await saveItem(col, targetId, null, "remove");
}

function handleGlobalSearch() {
  const query = (document.getElementById("globalSearchInput")?.value || "").toLowerCase().trim();
  const type = document.getElementById("globalSearchType")?.value || "all";
  const advPay = document.getElementById("advFilterPayment")?.value || "all";
  const advOrig = document.getElementById("advFilterOrigin")?.value || "all";
  const advDest = document.getElementById("advFilterDestination")?.value || "all";
  const canDel = isOwnerOrGM();

  const departedIds = new Set(
    listFromCol("trips")
      .filter(t => t.status === "غادرت الرحلة")
      .map(t => String(t.id))
  );

  const pBody = document.querySelector("#passengersTable tbody");
  if (pBody) {
    pBody.innerHTML = "";
    let pList = filterByScope(listFromCol("passengers")).filter(
      p => !(p.tripId && departedIds.has(String(p.tripId)))
    );
    if (advPay !== "all") pList = pList.filter(p => p.payMethod === advPay);
    if (advOrig !== "all") pList = pList.filter(p => p.origin === advOrig);
    if (advDest !== "all") pList = pList.filter(p => p.destination === advDest);
    if (query && (type === "all" || type === "ticket")) {
      pList = pList.filter(
        p =>
          String(p.id).toLowerCase().includes(query) ||
          String(p.name || "").toLowerCase().includes(query) ||
          String(p.phone || "").includes(query) ||
          String(p.passport || "").toLowerCase().includes(query)
      );
    }
    pList.sort(compareIdsDesc);
    let rev = 0;
    pList.forEach(p => {
      rev += Number(p.fare) || 0;
      const extras = (p.extraPassengers || []).map(x => `#${x.ticketNo} ${x.name}`).join("، ") || "-";
      pBody.insertRow().innerHTML = `
        <td><strong class="text-gold">#${escapeHtml(p.id)}</strong></td>
        <td>${escapeHtml(p.agent || "-")}</td>
        <td><strong>${escapeHtml(p.name)}</strong> (${p.passengerCount || 1})</td>
        <td class="text-xs text-amber-300">${escapeHtml(extras)}</td>
        <td>${escapeHtml(p.phone)}</td>
        <td>${escapeHtml(p.origin)} ➔ ${escapeHtml(p.destination)}</td>
        <td><strong class="text-gold">${escapeHtml(p.date)}</strong></td>
        <td><strong>${Number(p.fare) || 0} AED</strong></td>
        <td class="text-xs">${escapeHtml(p.notes || "-")}</td>
        <td><span class="bg-amber-950 text-amber-300 px-2 py-0.5 rounded text-xs font-bold">${escapeHtml(p.payMethod)}</span></td>
        <td>${escapeHtml(p.branch || "فرع عجمان")}</td>
        <td class="space-x-1 space-x-reverse">
          <button onclick="editPassenger('${p.id}')" class="bg-amber-600 text-black px-2 py-1 rounded text-xs font-bold"><i class="fa-solid fa-pen"></i></button>
          ${canDel ? `<button onclick="deleteRecord('passengers', '${p.id}')" class="bg-red-900 text-white px-2 py-1 rounded text-xs"><i class="fa-solid fa-trash"></i></button>` : ""}
        </td>
      `;
    });
    if (document.getElementById("statTicketCount")) document.getElementById("statTicketCount").innerText = pList.length;
    if (document.getElementById("statTicketRevenue")) document.getElementById("statTicketRevenue").innerText = `${rev} AED`;
  }

  const cBody = document.querySelector("#cargoTable tbody");
  if (cBody) {
    cBody.innerHTML = "";
    let cList = filterByScope(listFromCol("cargo")).filter(
      c => !(c.tripId && departedIds.has(String(c.tripId)))
    );
    if (advPay !== "all") cList = cList.filter(c => c.paymentStatus === advPay);
    if (query && (type === "all" || type === "cargo")) {
      cList = cList.filter(
        c =>
          String(c.id).toLowerCase().includes(query) ||
          String(c.sender || "").toLowerCase().includes(query) ||
          String(c.receiver || "").toLowerCase().includes(query)
      );
    }
    cList.sort(compareIdsDesc);
    cList.forEach(c => {
      const itemsCount = Array.isArray(c.items) ? c.items.length : 0;
      cBody.insertRow().innerHTML = `
        <td><strong class="text-gold">#${escapeHtml(c.id)}</strong></td>
        <td>${escapeHtml(c.date)}</td>
        <td>${escapeHtml(c.sender)}</td>
        <td>${escapeHtml(c.receiver)} (${escapeHtml(c.receiverAddress || "-")})</td>
        <td>-</td>
        <td><span class="bg-zinc-800 px-2 py-0.5 rounded text-xs text-gold">${itemsCount}</span></td>
        <td class="text-emerald-400 font-bold">${Number(c.grandTotal) || 0} AED</td>
        <td class="text-xs">${escapeHtml(c.notes || "-")}</td>
        <td><span class="bg-indigo-950 text-indigo-300 px-2 py-0.5 rounded text-xs">${escapeHtml(c.paymentStatus)}</span></td>
        <td>${escapeHtml(c.branch || "فرع عجمان")}</td>
        <td class="space-x-1 space-x-reverse">
          <button onclick="editCargo('${c.id}')" class="bg-amber-600 text-black px-2 py-1 rounded text-xs font-bold"><i class="fa-solid fa-pen"></i></button>
          ${canDel ? `<button onclick="deleteRecord('cargo', '${c.id}')" class="bg-red-900 text-white px-2 py-1 rounded text-xs"><i class="fa-solid fa-trash"></i></button>` : ""}
        </td>
      `;
    });
  }
}

function resetGlobalSearch() {
  if (document.getElementById("globalSearchInput")) document.getElementById("globalSearchInput").value = "";
  if (document.getElementById("globalSearchType")) document.getElementById("globalSearchType").value = "all";
  if (document.getElementById("advFilterPayment")) document.getElementById("advFilterPayment").value = "all";
  if (document.getElementById("advFilterOrigin")) document.getElementById("advFilterOrigin").value = "all";
  if (document.getElementById("advFilterDestination")) document.getElementById("advFilterDestination").value = "all";
  handleGlobalSearch();
}

function renderFinancials() {
  const pass = filterByScope(listFromCol("passengers"));
  const cargo = filterByScope(listFromCol("cargo"));
  const vouchers = filterByScope(listFromCol("vouchers"));
  const drivers = filterByScope(listFromCol("drivers"));
  const transit = filterByScope(listFromCol("transitVisas"));

  const rev =
    pass.filter(p => p.payMethod === "مدفوع").reduce((s, p) => s + (Number(p.fare) || 0), 0) +
    cargo.filter(c => c.paymentStatus === "مدفوع").reduce((s, c) => s + (Number(c.grandTotal) || 0), 0) +
    transit.filter(t => t.paymentStatus === "تم الدفع والاصدار").reduce((s, t) => s + (Number(t.amount) || 0), 0);

  const drvExp = drivers.reduce((s, d) => s + (Number(d.totalExpenses) || 0), 0);
  const vExp = vouchers.filter(v => v.type === "صرف").reduce((s, v) => s + (Number(v.amount) || 0), 0);
  const vRec = vouchers.filter(v => v.type === "قبض").reduce((s, v) => s + (Number(v.amount) || 0), 0);

  const setText = (id, v) => {
    const el = document.getElementById(id);
    if (el) el.innerText = v;
  };
  setText("finRevSum", `${rev} AED`);
  setText("finDriverExpSum", `${drvExp} AED`);
  setText("finExpensesSum", `${vExp} AED`);
  setText("finNetBoxSum", `${rev + vRec - (drvExp + vExp)} AED`);
}

function refreshUI() {
  updateUserBadge();
  calculateNextSequenceNumbers();
  handleGlobalSearch();
  renderDashboardData();
  populateBusDriversDropdown();
  renderBusesTable();
  populateTripBusesDropdown();
  renderTripsTable();
  populateTripsDropdown();
  renderDriversTable();
  renderEmployeesSalaryTable();
  populateAdvanceEmployeesDropdown();
  if (state.currentTab === "financials") {
    renderFinancials();
    renderVouchersTable();
    renderDebtInvoicesTable();
  }
  if (state.currentTab === "users" && canManageUsers()) {
    renderUsersTable();
  }
}

function exportBackupJSON() {
  const backup = { ...state.data, users: {} };
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `WadiBina_RTDB_Backup_${Date.now()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

async function importBackupJSON(e) {
  if (!isOwnerOrGM()) {
    alert("استرجاع النسخ الاحتياطية متاح للمدير العام أو المالك فقط.");
    return;
  }
  const file = e.target.files?.[0];
  if (!file) return;

  let parsed;
  try {
    parsed = JSON.parse(await file.text());
  } catch {
    alert("ملف النسخة الاحتياطية غير صالح.");
    e.target.value = "";
    return;
  }

  try {
    for (const col of COLLECTIONS) {
      if (col !== "users" && parsed[col] && typeof parsed[col] === "object") {
        await writeDbPath(`${DB_ROOT}/${col}`, parsed[col], "set");
      }
    }
    alert("تم استرجاع بيانات النظام ومزامنتها. تُدار حسابات الدخول بشكل منفصل.");
  } catch (err) {
    console.error("تعذر استرجاع النسخة الاحتياطية:", err);
    alert("تعذر استرجاع البيانات. تحقق من صلاحيات الحساب والاتصال.");
  } finally {
    e.target.value = "";
  }
}

function exportExcel(type) {
  if (typeof XLSX === "undefined") return;
  const ws = XLSX.utils.json_to_sheet(filterByScope(listFromCol(type)));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, type);
  XLSX.writeFile(wb, `WadiBina_${type}_${Date.now()}.xlsx`);
}

function printCurrentSection() {
  window.print();
}

function closeModal(id) {
  document.getElementById(id)?.classList.add("hidden");
}

let authStateRevision = 0;

async function handleAuthStateChanged(firebaseUser) {
  const revision = ++authStateRevision;
  stopListeners();

  if (!firebaseUser) {
    state.currentUser = null;
    state.data = createEmptyData();
    localStorage.removeItem(LOCAL_DB_KEY);
    updateUserBadge();
    return;
  }

  state.data = loadCache();
  saveCache();
  try {
    const profile = await fetchOnceDbPath(`${DB_ROOT}/users/${firebaseUser.uid}`);
    if (revision !== authStateRevision) return;
    if (!profile || profile.active === false) {
      showMessage("هذا الحساب غير مفعّل في النظام. تواصل مع مدير النظام.");
      await signOutCurrentUser();
      return;
    }

    state.currentUser = {
      uid: firebaseUser.uid,
      username: profile.username,
      role: profile.role || "موظف",
      branch: profile.branch || "فرع عجمان"
    };
    state.data.users = { [firebaseUser.uid]: profile };
    startListeners();
    updateUserBadge();
    refreshUI();
  } catch (err) {
    if (revision !== authStateRevision) return;
    console.error("تعذر تحميل ملف المستخدم من قاعدة البيانات:", err);
    showMessage("تعذر التحقق من صلاحيات الحساب في قاعدة البيانات.");
    await signOutCurrentUser();
  }
}

async function initApp() {
  state.data = createEmptyData();
  detectAndApplyDeviceLayout();
  const today = getTodayStr();
  ["passDate", "drvDate", "vDate", "debtInvDate", "advDate", "dailyCloseDate"].forEach(id => {
    const el = document.getElementById(id);
    if (el && !el.value) el.value = today;
  });

  addCargoItemRow();
  buildDriverItemsRows();
  updateReportingTimeAutomatically();
  onPassengerCountChanged();
  updateUserBadge();
  watchAuthState(
    firebaseUser => handleAuthStateChanged(firebaseUser),
    err => {
      console.error("تعذر استعادة جلسة Firebase Authentication:", err);
      showMessage("تعذر التحقق من جلسة الدخول.");
    }
  );
}
