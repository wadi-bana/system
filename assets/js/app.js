import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.2.0/firebase-app.js';
import { getDatabase, ref, set, onValue } from 'https://www.gstatic.com/firebasejs/13.2.0/firebase-database.js';

const firebaseConfig = Object.freeze({
    apiKey: 'AIzaSyDn_hCdQCHygTCC9J-Ra53vEDbk365efzo',
    authDomain: 'wadi-bina-f9a77.firebaseapp.com',
    databaseURL: 'https://wadi-bina-f9a77-default-rtdb.asia-southeast1.firebasedatabase.app',
    projectId: 'wadi-bina-f9a77',
    storageBucket: 'wadi-bina-f9a77.firebasestorage.app',
    messagingSenderId: '933371493325',
    appId: '1:933371493325:web:f91655d07d11a31f47e284',
    measurementId: 'G-207GHD6EPH'
});
const firebaseApp = initializeApp(firebaseConfig, 'system');
const firebaseDatabase = getDatabase(firebaseApp);
const firebaseSystemRef = ref(firebaseDatabase, 'system');
const currentSystemRef = ref(firebaseDatabase, 'system/current');

async function saveSystemData(data) {
    await set(currentSystemRef, data);
}

function listensystem(callback, onError) {
    return onValue(firebaseSystemRef, snapshot => callback(snapshot.val()), onError);
}

const { jsPDF } = window.jspdf;
const DB_STORAGE_KEY = 'WADI_BINA_UNIFIED_DB';
const USERS_STORAGE_KEY = 'WADI_BINA_AUTH_USERS';
const USERS_ACCOUNTS_VERSION = '2026-12-04-v1';
const USERS_ACCOUNTS_VERSION_KEY = 'WADI_BINA_AUTH_ACCOUNTS_VERSION';
const AUDIT_STORAGE_KEY = 'WADI_BINA_AUTH_AUDIT';

let currentUser = null;
let activeAuthUid = null;
let currentLang = 'ar';
let systemUsers = [];
let systemUsersLoaded = false;
let invoiceManagementMode = 'tickets';
let currentCargoAttachments = [];
let currentTab = 'dashboard';
let currentPreviewTicket = null;
let currentPreviewCargo = null;
let currentPreviewDebt = null;
let financeOverrideDepartedTripId = null;
let isApplyingRemoteSystemData = false;
let hasInitializedSystemSync = false;

async function loadBundledSystemData() {
    try {
        const stored = JSON.parse(localStorage.getItem(DB_STORAGE_KEY) || 'null');
        if (stored && typeof stored === 'object') return;

        const response = await fetch('./data.json', { cache: 'no-store' });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);

        const bundled = await response.json();
        if (!bundled || typeof bundled !== 'object') {
            throw new Error('بنية بيانات JSON غير صالحة');
        }

        db = {
            ...db,
            ...bundled,
            buses: Array.isArray(bundled.buses) ? bundled.buses : [],
            trips: Array.isArray(bundled.trips) ? bundled.trips : [],
            drivers: Array.isArray(bundled.drivers) ? bundled.drivers : [],
            employees: Array.isArray(bundled.employees) ? bundled.employees : [],
            passengers: Array.isArray(bundled.passengers) ? bundled.passengers : [],
            cargo: Array.isArray(bundled.cargo) ? bundled.cargo : [],
            vouchers: Array.isArray(bundled.vouchers) ? bundled.vouchers : [],
            debtInvoices: Array.isArray(bundled.debtInvoices) ? bundled.debtInvoices : [],
            transitVisas: Array.isArray(bundled.transitVisas) ? bundled.transitVisas : []
        };
        validateAndRepairDB();
        localStorage.setItem(DB_STORAGE_KEY, JSON.stringify(db));
    } catch (error) {
        console.warn('تعذر تحميل بيانات data.json الأولية:', error);
    }
}

function persistSystemDBToFirebase() {
    saveSystemData(db).catch(error => {
        console.error('تعذر مزامنة بيانات النظام مع Firebase:', error);
        showAppMessage('تعذر مزامنة البيانات مع Firebase. ستبقى البيانات محفوظة محلياً.');
    });
}

function applyRemoteSystemData(records) {
    if (!records || typeof records !== 'object' || Object.keys(records).length === 0) {
        if (!hasInitializedSystemSync) {
            hasInitializedSystemSync = true;
            persistSystemDBToFirebase();
        }
        return;
    }

    hasInitializedSystemSync = true;
    const latestRecord = records.current && typeof records.current === 'object'
        ? records.current
        : (Array.isArray(records.buses) || Object.prototype.hasOwnProperty.call(records, '_lastUpdated')
            ? records
            : Object.values(records).reduce((latest, record) => {
                if (!record || typeof record !== 'object') return latest;
                return !latest || (Number(record._lastUpdated) || 0) >= (Number(latest._lastUpdated) || 0)
                    ? record
                    : latest;
            }, null));
    if (!latestRecord) return;

    const localUpdatedAt = Number(db._lastUpdated) || 0;
    const remoteUpdatedAt = Number(latestRecord._lastUpdated) || 0;
    if (localUpdatedAt > remoteUpdatedAt) {
        persistSystemDBToFirebase();
        return;
    }

    isApplyingRemoteSystemData = true;
    try {
        db = {
            ...db,
            ...latestRecord,
            buses: normalizeArray(latestRecord.buses),
            trips: normalizeArray(latestRecord.trips),
            drivers: normalizeArray(latestRecord.drivers),
            employees: normalizeArray(latestRecord.employees),
            passengers: normalizeArray(latestRecord.passengers),
            cargo: normalizeArray(latestRecord.cargo),
            vouchers: normalizeArray(latestRecord.vouchers),
            debtInvoices: normalizeArray(latestRecord.debtInvoices),
            transitVisas: normalizeArray(latestRecord.transitVisas)
        };
        validateAndRepairDB();
        localStorage.setItem(DB_STORAGE_KEY, JSON.stringify(db));
        refreshUI();
        checkAutoDownloadFromUrl();
    } catch (error) {
        console.error('تعذر تحميل بيانات النظام من Firebase:', error);
        showAppMessage('تعذر تحميل البيانات من Firebase.');
    } finally {
        isApplyingRemoteSystemData = false;
    }
}

// دوال توليد أسماء ملفات التذاكر والفواتير حسب النوع والرقم
function getTicketFileName(ticketObj = null) {
    const t = ticketObj || currentPreviewTicket;
    const num = t && t.id ? String(t.id).trim() : (document.getElementById('imgTicketCode')?.innerText.replace('#', '').trim() || Date.now());
    return `تذكرة ${num}`;
}

function getCargoFileName(cargoObj = null) {
    const c = cargoObj || currentPreviewCargo;
    const num = c && c.id ? String(c.id).trim() : (document.getElementById('imgCargoCode')?.innerText.replace('#', '').trim() || Date.now());
    return `فاتورة ${num}`;
}

function getDebtFileName(debtObj = null) {
    const d = debtObj || currentPreviewDebt;
    const num = d && d.id ? String(d.id).trim() : (document.getElementById('imgDebtInvCode')?.innerText.replace('#', '').trim() || Date.now());
    return `فاتورة ${num}`;
}

// دالة موحدة لترتيب أرقام الفواتير والتذاكر تنازلياً (من الأكبر للأصغر) مع دعم الأرقام والحروف أبجدياً
function compareInvoiceIdsDesc(a, b) {
    const idA = String(a && a.id !== undefined ? a.id : (a || '')).trim();
    const idB = String(b && b.id !== undefined ? b.id : (b || '')).trim();
    const numA = Number(idA);
    const numB = Number(idB);
    if (!isNaN(numA) && !isNaN(numB) && idA !== '' && idB !== '') {
        return numB - numA;
    }
    return idB.localeCompare(idA, ['ar', 'en'], { numeric: true, sensitivity: 'base' });
}

const ROLE_LABELS = {
    owner: 'مالك',
    gm: 'مدير عام',
    chief_accountant: 'محاسب رئيسي',
    branch_manager_accountant: 'مدير فرع ومحاسب',
    branch_manager: 'مدير فرع',
    branch_accountant: 'محاسب فرع',
    employee: 'موظف'
};
const BRANCH_LABELS = {
    all: 'جميع الفروع',
    ajman: 'فرع عجمان',
    abudhabi: 'فرع ابوظبي',
    yemen: 'فرع اليمن',
    muscat: 'فرع عمان',
    oman: 'فرع عمان',
    ain: 'فرع العين',
    mukalla: 'فرع اليمن',
    aden: 'فرع اليمن'
};
const BRANCH_CODES = {
    'جميع الفروع': 'all',
    'فرع عجمان': 'ajman',
    'فرع ابوظبي': 'abudhabi',
    'فرع اليمن': 'yemen',
    'فرع عمان': 'muscat'
};
const ROLE_CODES = Object.fromEntries(
    Object.entries(ROLE_LABELS).map(([key, value]) => [value, key])
);
ROLE_CODES['محاسب'] = 'chief_accountant';

function normalizeUserProfile(profile, uid) {
    const role = profile.role || 'employee';
    return {
        ...profile,
        uid,
        username: profile.username || profile.fullName || profile.name || uid,
        fullName: profile.fullName || profile.name || profile.username || '',
        role: ROLE_LABELS[role] || role,
        branch: BRANCH_LABELS[profile.branchId || profile.branch]
            || profile.branch
            || profile.branchId
            || 'فرع عجمان',
        active: profile.active === true,
        hidden: profile.hidden === true
    };
}

function serializeUserProfile(profile) {
    const branchCode = BRANCH_CODES[profile.branch]
        || (BRANCH_LABELS[profile.branchId] ? profile.branchId : null)
        || 'ajman';
    return {
        fullName: String(profile.fullName || profile.username || '').trim(),
        username: String(profile.username || '').trim(),
        role: ROLE_CODES[profile.role] || profile.role,
        branchId: branchCode,
        active: profile.active !== false,
        hidden: profile.hidden === true,
        phone: String(profile.phone || '').trim(),
        passwordHash: profile.passwordHash || null
    };
}

async function hashPassword(password) {
    const bytes = new TextEncoder().encode(password);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
        .map(byte => byte.toString(16).padStart(2, '0'))
        .join('');
}

const INITIAL_ACCOUNTS = [
    { uid: 'khaled', username: 'خالد', fullName: 'خالد', passwordHash: '565699a978ccd96c3414123f607975aeeaa051b7780d8e387f4195324fb59e03', role: 'gm', branchId: 'all', active: true, hidden: false },
    { uid: 'waleed', username: 'وليد السيد', fullName: 'وليد السيد', passwordHash: 'b7c3dcf3bb9a9eeefec921a03819e07c9bad0ce8dd371e530261c03cf7150869', role: 'gm', branchId: 'all', active: true, hidden: false },
    { uid: 'yusef', username: 'يوسف', fullName: 'يوسف', passwordHash: 'f5dfd31b60d8dc4679de7826a5439b063611e4092bdd97cde54da57fa74c2adf', role: 'gm', branchId: 'yemen', active: true, hidden: false },
    { uid: 'mahmoud', username: 'محمود', fullName: 'محمود', passwordHash: 'a76b7f25b6ba5ec51bd9fa42f4143b63c2495996e783baa4d9f8459d314f6ad2', role: 'gm', branchId: 'ajman', active: true, hidden: false }
];

async function loadLocalUsers() {
    let stored = null;
    try { stored = JSON.parse(localStorage.getItem(USERS_STORAGE_KEY) || 'null'); }
    catch (error) { console.warn('تعذر قراءة الحسابات المحفوظة:', error); }

    const accountsVersion = localStorage.getItem(USERS_ACCOUNTS_VERSION_KEY);
    systemUsers = accountsVersion === USERS_ACCOUNTS_VERSION && Array.isArray(stored) && stored.length
        ? stored.map((profile, index) => normalizeUserProfile(profile, profile.uid || `local_${index}`))
        : INITIAL_ACCOUNTS.map(profile => normalizeUserProfile(profile, profile.uid));

    try {
        const response = await fetch('./data.json', { cache: 'no-store' });
        if (response.ok) {
            const bundled = await response.json();
            if (bundled && Array.isArray(bundled.users)) {
                for (const [index, sourceUser] of bundled.users.entries()) {
                    const username = String(sourceUser.username || '').trim();
                    if (!username) continue;

                    const existing = systemUsers.find(profile =>
                        String(profile.username || '').trim().toLocaleLowerCase('ar') === username.toLocaleLowerCase('ar')
                    );
                    if (existing) continue;

                    const passwordHash = await hashPassword(String(sourceUser.password || ''));
                    const uid = `bundled_${username.toLocaleLowerCase('ar').replace(/[^a-z0-9\u0600-\u06ff]+/gi, '_')}_${index}`;
                    systemUsers.push(normalizeUserProfile({
                        uid,
                        username,
                        fullName: username,
                        role: sourceUser.role || 'موظف',
                        branch: sourceUser.branch || 'فرع عجمان',
                        active: true,
                        hidden: false,
                        passwordHash
                    }, uid));
                }
            }
        }
    } catch (error) {
        console.warn('تعذر تحميل المستخدمين من data.json:', error);
    }

    try {
        localStorage.setItem(USERS_ACCOUNTS_VERSION_KEY, USERS_ACCOUNTS_VERSION);
        localStorage.setItem(USERS_STORAGE_KEY, JSON.stringify(
            systemUsers.map(user => ({ uid: user.uid, ...serializeUserProfile(user) }))
        ));
    } catch (error) {
        console.warn('تعذر حفظ الحسابات الداخلية:', error);
    }
    systemUsersLoaded = true;
}
const standardDriverItems = [
    "العهده", "ديزل", "رسوم عبور", "رسوم مخلص جمارك", "رسوم متفرقة",
    "استلام امانات", "تسليم امانات", "ركاب عمان/العين", "ركاب اليمن", "متفرقات", "صيانة", "متبقي حساب"
];

let db = {
    buses: [],
    trips: [
        { id: "trip_1794143414766", date: "2026-11-11", route: "من الامارات لليمن", busInfo: "باص الرحلة الأساسي (الأربعاء)", status: "مجدولة", createdBy: "محمود" }
    ],
    drivers: [],
    employees: [],
    passengers: [
        { id: "140", tripId: "trip_1794143414766", agent: "النظام", name: "محسن فيصل احمد", phone: "0508200749", passport: "12605475", passengerCount: 1, extraPassengers: [], origin: "عجمان", destination: "عدن", date: "2026-11-11", reportingTime: "4:00 عصراً", fare: 350, payMethod: "مدفوع", branch: "فرع عجمان", createdBy: "محمود", createdAt: "2026-11-11 10:00", auditLog: [{ action: "إنشاء التذكرة", user: "محمود", time: "2026-11-11 10:00" }] }
    ],
    cargo: [
        {
            "id": "150",
            "tripId": "trip_1794143414766",
            "date": "2026-11-11",
            "sender": "احمد منصور",
            "senderPhone": "0505030704",
            "senderAddress": "عجمان",
            "receiver": "عيسى رياض",
            "receiverPhone": "779883337-783256789",
            "receiverAddress": "عدن",
            "items": [
                { "desc": "كيس فيه فلتر سيارة", "qty": 1, "price": 50 }
            ],
            "grandTotal": 50,
            "paymentStatus": "مدفوع",
            "branch": "فرع عجمان",
            "createdBy": "محمود",
            "createdAt": "2026-11-11 09:00",
            "auditLog": [{ "action": "إنشاء الفاتورة", "user": "محمود", "time": "2026-11-11 09:00" }]
        }
    ],
    vouchers: [],
    debtInvoices: [],
    transitVisas: [],
    nextTicketNo: 141,
    nextCargoNo: 158,
    nextDebtInvNo: 2,
    nextTransitNo: 1
};

const translations = {
    ar: {
        htmlDir: 'rtl', htmlLang: 'ar',
        pageTitle: 'شركة وادي بناء للنقل الدولي | لوحة التحكم والنظام الموحد',
        lgTitle: 'تسجيل الدخول للنظام الموحد',
        lgSub: 'أدخل بيانات الحساب المعتمدة للوصول للوحة التحكم',
        lgUserLbl: 'اسم المستخدم', loginUser: 'اسم المستخدم', lgPassLbl: 'كلمة المرور', lgBtn: 'دخول النظام',
        headTitle: 'شركة وادي بناء للنقل الدولي', headSub: 'النظام الموحد الشامل',
        btnBackup: 'نسخة JSON', btnBackupPDF: 'نسخة احتياطية PDF', btnRestore: 'استرجاع JSON', btnRestorePDF: 'استعادة من PDF',
        tDashboard: 'لوحة التحكم', tPassengers: 'التذاكر والركاب', tCargo: 'فواتير الشحن', tFin: 'الإدارة المالية',
        tInvoiceManagement: 'إدارة التذاكر والفواتير',
        invoiceManagementHeader: 'إدارة التذاكر وفواتير الشحن',
        invoiceManagementSubtitle: 'تابع السجلات المنشأة وابحث عنها وحدّث حالة الشحن من مكان واحد.',
        invoiceModeTicketsLabel: 'إدارة التذاكر', invoiceModeCargoLabel: 'إدارة فواتير الشحن',
        invoiceStatCountLabel: 'إجمالي السجلات', invoiceStatAmountLabel: 'إجمالي المبالغ', invoiceStatStateLabel: 'الحالة النشطة',
        invoiceTicketFiltersTitle: 'تصفية التذاكر', invoiceCargoFiltersTitle: 'تصفية فواتير الشحن',
        invoiceFiltersResetLabel: 'مسح الفلاتر', invoiceCargoFiltersResetLabel: 'مسح الفلاتر',
        invoiceTicketSearchLabel: 'بحث عن التذكرة', invoiceCargoSearchLabel: 'بحث عن الشحنة',
        invoiceTicketSearch: 'رقم التذكرة، الوكيل، المسافر، أو رقم الهاتف',
        invoiceCargoSearch: 'رقم الفاتورة، المرسل، المستلم، الهاتف، أو المنطقة',
        invoiceBookingFilterLabel: 'حالة الحجز', invoiceTripFilterLabel: 'حالة الرحلة',
        invoiceDeliveryFilterLabel: 'حالة الشحن', invoiceCargoPaymentFilterLabel: 'طريقة الدفع',
        invoiceResultsTitle: 'سجل التذاكر', invoiceResultsHint: 'تظهر النتائج حسب نطاق فرع الحساب.',
        invoiceEmptyTitle: 'لا توجد سجلات', invoiceEmptyDescription: 'جرّب تغيير كلمات البحث أو إزالة الفلاتر.',
        invoiceEmptyNoMatches: 'لا توجد نتائج مطابقة', invoiceEmptyNoMatchesDescription: 'عدّل كلمات البحث أو الفلاتر لعرض سجلات أخرى.',
        invoiceFilterAll: 'الكل', invoiceFilterAllTrips: 'كل الرحلات', invoiceFilterAllDelivery: 'كل الحالات',
        invoiceFilterAllPayment: 'كل طرق الدفع', invoiceFilterScheduled: 'رحلات مجدولة', invoiceFilterDeparted: 'سافر',
        invoiceFilterOther: 'أخرى', invoiceFilterLegacy: 'حالات سابقة',
        invoiceColTicketNo: 'رقم التذكرة', invoiceColTripDate: 'تاريخ الرحلة', invoiceColPassenger: 'المسافر',
        invoiceColPhone: 'رقم الهاتف', invoiceColAgent: 'الوكيل', invoiceColAmount: 'المبلغ المستحق للتاجر',
        invoiceColPayment: 'طريقة الدفع', invoiceColBookingState: 'حالة الحجز', invoiceColTripState: 'حالة الرحلة',
        invoiceColInvoiceNo: 'رقم الفاتورة', invoiceColSender: 'اسم المرسل', invoiceColSenderPhone: 'هاتف المرسل',
        invoiceColRecipient: 'اسم المستلم', invoiceColRecipientPhone: 'هاتف المستلم', invoiceColArea: 'المنطقة',
        invoiceColItems: 'الأصناف', invoiceColCargoTotal: 'المبلغ', invoiceColDeliveryState: 'حالة الشحنة',
        invoiceColActions: 'الإجراءات', invoiceColReceiptDate: 'تاريخ الاستلام',
        invoiceActionPreview: 'عرض الفاتورة', invoiceActionEdit: 'تعديل', invoiceActionDelete: 'حذف الحجز',
        invoiceStateReserved: 'حجز', invoiceStateConfirmed: 'حجز مؤكد', invoiceStateTraveled: 'سافر',
        invoiceStateTrip: 'رحلة', invoiceStateNoTrip: 'غير مرتبطة برحلة',
        invoiceSummaryScheduled: 'رحلات مجدولة', invoiceSummaryDelivered: 'وصلت للمكاتب',
        invoiceSummaryNotShipped: 'جديد / تم الشحن', invoiceStatusSaved: 'تم تحديث حالة الشحنة.',
        invoiceBookingAllOption: 'الكل', invoiceBookingReservedOption: 'حجز',
        invoiceBookingConfirmedOption: 'حجز مؤكد', invoiceBookingLegacyOption: 'حالات سابقة',
        invoiceTripAllOption: 'كل الرحلات', invoiceTripScheduledOption: 'رحلات مجدولة',
        invoiceTripDepartedOption: 'سافر', invoiceTripOtherOption: 'أخرى',
        invoiceCargoAllOption: 'كل الحالات', invoiceCargoNewOption: 'جديد',
        invoiceCargoShippedOption: 'تم الشحن', invoiceCargoAdenOption: 'في مكتب عدن',
        invoiceCargoAjmanOption: 'في مكتب عجمان', invoiceCargoBaniyasOption: 'في مكتب بني ياس',
        invoiceCargoPayAllOption: 'كل طرق الدفع', invoiceCargoPayPaidOption: 'مدفوع',
        invoiceCargoPayEmiratesOption: 'أجل بالامارات', invoiceCargoPayYemenOption: 'الدفع باليمن',
        invoiceCargoPayDeferredOption: 'مؤجل باليمن',
        lblBarcodeNav: 'رمز QR والتحقق من الصعود',
        lblBarcodeHeader: 'رمز QR والتحقق من الصعود',
        lblBarcodeDescription: 'أنشئ رمز التذكرة أو امسحه لتسجيل صعود الراكب ضمن سجل التذكرة.',
        lblBarcodeConnection: 'مرتبط بسجل التذاكر المحلي',
        lblQrGenerateTitle: 'إصدار رمز QR للتذكرة', ticketQrNumber: 'أدخل رقم التذكرة',
        lblQrGenerateButton: 'إنشاء QR', lblQrPrintSubtitle: 'بوليصة تذكرة سفر — امسح الرمز للتحقق عند الباص',
        lblQrPrintId: 'رقم التذكرة:', lblQrPrintName: 'اسم المسافر:', lblQrPrintRoute: 'المسار:',
        lblQrPrintDate: 'تاريخ الرحلة:', lblQrPrintPayment: 'حالة السداد:',
        lblQrPrintButton: 'طباعة التذكرة', lblBarcodeCheckInTitle: 'التحقق من التذكرة عند الباص',
        lblBarcodeStartCamera: 'تشغيل الكاميرا', lblBarcodeStopCamera: 'إيقاف الكاميرا',
        lblBarcodeManualLabel: 'أو أدخل رقم التذكرة يدويًا', ticketCheckInCode: 'رقم التذكرة',
        lblBarcodeCheckInButton: 'تحقق وسجّل',
        lblBarcodeCameraHint: 'يحتاج تشغيل الكاميرا إلى HTTPS أو localhost. تحفظ حالة الصعود في بيانات هذا المتصفح.',
        lblCheckInTicket: 'رقم التذكرة', lblCheckInPassenger: 'اسم الراكب', lblCheckInTrip: 'الرحلة',
        lblCheckInTime: 'وقت الصعود', lblCheckInEmployee: 'الموظف',
        searchPh: 'بحث ذكي: رقم البوليصة، اسم العميل، أو الصنف...', btnResetSearch: 'إلغاء',
        lblStat1: 'إجمالي حجوزات الركاب', lblStat3: 'إجمالي المصروفات العامة', lblStat4: 'صافي رصيد الصندوق العام',
        lblChart1: 'مقارنة الإيرادات والمصروفات المالية', lblChart2: 'نسب حالات سداد الفواتير والتذاكر'
    },
    en: {
        htmlDir: 'ltr', htmlLang: 'en',
        pageTitle: 'Wadi Bina Overland Transport | Unified System & Dashboard',
        lgTitle: 'Unified System Login',
        lgSub: 'Enter approved credentials to access the control panel',
        lgUserLbl: 'Username', loginUser: 'Username', lgPassLbl: 'Password', lgBtn: 'Login',
        headTitle: 'Wadi Bina Overland Transport', headSub: 'Comprehensive Unified System',
        btnBackup: 'JSON Backup', btnBackupPDF: 'PDF Backup', btnRestore: 'Restore JSON', btnRestorePDF: 'Restore PDF',
        tDashboard: 'Dashboard', tPassengers: 'Tickets & Passengers', tCargo: 'Cargo Invoices', tFin: 'Financial Management',
        tInvoiceManagement: 'Ticket & Invoice Management',
        invoiceManagementHeader: 'Ticket and Cargo Invoice Management',
        invoiceManagementSubtitle: 'Find issued records and update delivery progress in one place.',
        invoiceModeTicketsLabel: 'Manage tickets', invoiceModeCargoLabel: 'Manage cargo invoices',
        invoiceStatCountLabel: 'Records', invoiceStatAmountLabel: 'Total amount', invoiceStatStateLabel: 'Active state',
        invoiceTicketFiltersTitle: 'Filter tickets', invoiceCargoFiltersTitle: 'Filter cargo invoices',
        invoiceFiltersResetLabel: 'Clear filters', invoiceCargoFiltersResetLabel: 'Clear filters',
        invoiceTicketSearchLabel: 'Search tickets', invoiceCargoSearchLabel: 'Search shipments',
        invoiceTicketSearch: 'Ticket number, agent, passenger, or phone',
        invoiceCargoSearch: 'Invoice number, sender, recipient, phone, or area',
        invoiceBookingFilterLabel: 'Booking status', invoiceTripFilterLabel: 'Trip status',
        invoiceDeliveryFilterLabel: 'Delivery status', invoiceCargoPaymentFilterLabel: 'Payment method',
        invoiceResultsTitle: 'Ticket register', invoiceResultsHint: 'Results follow the account branch scope.',
        invoiceEmptyTitle: 'No records yet', invoiceEmptyDescription: 'Try changing the search or clearing filters.',
        invoiceEmptyNoMatches: 'No matching results', invoiceEmptyNoMatchesDescription: 'Adjust the search or filters to see other records.',
        invoiceFilterAll: 'All', invoiceFilterAllTrips: 'All trips', invoiceFilterAllDelivery: 'All statuses',
        invoiceFilterAllPayment: 'All payment methods', invoiceFilterScheduled: 'Scheduled trips', invoiceFilterDeparted: 'Departed',
        invoiceFilterOther: 'Other', invoiceFilterLegacy: 'Legacy states',
        invoiceColTicketNo: 'Ticket number', invoiceColTripDate: 'Trip date', invoiceColPassenger: 'Passenger',
        invoiceColPhone: 'Phone', invoiceColAgent: 'Agent', invoiceColAmount: 'Merchant amount due',
        invoiceColPayment: 'Payment method', invoiceColBookingState: 'Booking status', invoiceColTripState: 'Trip status',
        invoiceColInvoiceNo: 'Invoice number', invoiceColSender: 'Sender', invoiceColSenderPhone: 'Sender phone',
        invoiceColRecipient: 'Recipient', invoiceColRecipientPhone: 'Recipient phone', invoiceColArea: 'Area',
        invoiceColItems: 'Items', invoiceColCargoTotal: 'Amount', invoiceColDeliveryState: 'Delivery status',
        invoiceColActions: 'Actions', invoiceColReceiptDate: 'Received on',
        invoiceActionPreview: 'View invoice', invoiceActionEdit: 'Edit', invoiceActionDelete: 'Delete booking',
        invoiceStateReserved: 'Reserved', invoiceStateConfirmed: 'Confirmed booking', invoiceStateTraveled: 'Traveled',
        invoiceStateTrip: 'Trip', invoiceStateNoTrip: 'No linked trip',
        invoiceSummaryScheduled: 'Scheduled trips', invoiceSummaryDelivered: 'At destination offices',
        invoiceSummaryNotShipped: 'New / shipped', invoiceStatusSaved: 'Shipment status updated.',
        invoiceBookingAllOption: 'All', invoiceBookingReservedOption: 'Reserved',
        invoiceBookingConfirmedOption: 'Confirmed booking', invoiceBookingLegacyOption: 'Legacy states',
        invoiceTripAllOption: 'All trips', invoiceTripScheduledOption: 'Scheduled trips',
        invoiceTripDepartedOption: 'Departed', invoiceTripOtherOption: 'Other',
        invoiceCargoAllOption: 'All statuses', invoiceCargoNewOption: 'New',
        invoiceCargoShippedOption: 'Shipped', invoiceCargoAdenOption: 'At Aden office',
        invoiceCargoAjmanOption: 'At Ajman office', invoiceCargoBaniyasOption: 'At Bani Yas office',
        invoiceCargoPayAllOption: 'All payment methods', invoiceCargoPayPaidOption: 'Paid',
        invoiceCargoPayEmiratesOption: 'Due in the UAE', invoiceCargoPayYemenOption: 'Pay in Yemen',
        invoiceCargoPayDeferredOption: 'Deferred in Yemen',
        lblBarcodeNav: 'Ticket QR & Check-in',
        lblBarcodeHeader: 'Ticket QR & Check-in',
        lblBarcodeDescription: 'Create a ticket QR code or scan it to record passenger boarding.',
        lblBarcodeConnection: 'Connected to local ticket records',
        lblQrGenerateTitle: 'Create ticket QR code', ticketQrNumber: 'Enter ticket number',
        lblQrGenerateButton: 'Create QR', lblQrPrintSubtitle: 'Travel ticket — scan this code to verify boarding',
        lblQrPrintId: 'Ticket number:', lblQrPrintName: 'Passenger name:', lblQrPrintRoute: 'Route:',
        lblQrPrintDate: 'Trip date:', lblQrPrintPayment: 'Payment status:',
        lblQrPrintButton: 'Print ticket', lblBarcodeCheckInTitle: 'Verify ticket at boarding',
        lblBarcodeStartCamera: 'Start camera', lblBarcodeStopCamera: 'Stop camera',
        lblBarcodeManualLabel: 'Or enter the ticket number manually', ticketCheckInCode: 'Ticket number',
        lblBarcodeCheckInButton: 'Verify and check in',
        lblBarcodeCameraHint: 'Camera access requires HTTPS or localhost. Check-ins are stored in this browser.',
        lblCheckInTicket: 'Ticket number', lblCheckInPassenger: 'Passenger', lblCheckInTrip: 'Trip',
        lblCheckInTime: 'Boarding time', lblCheckInEmployee: 'Employee',
        searchPh: 'Smart search: Policy No, Client name, Item...', btnResetSearch: 'Reset',
        lblStat1: 'Total Passenger Bookings', lblStat3: 'Total General Expenses', lblStat4: 'Net Cash Box Balance',
        lblChart1: 'Revenue vs Expenses Comparison', lblChart2: 'Invoices & Tickets Payment Status Ratio'
    }
};

// ================= دوال التحقق من الصلاحيات =================
function isMahmoud() {
    return Boolean(currentUser && currentUser.role === 'مالك');
}

function isMahmoudOrGeneralManager() {
    if (!currentUser) return false;
    return ['مالك', 'مدير عام'].includes(currentUser.role);
}

function canModifyFinancialsOrAccounts() {
    if (!currentUser) return false;
    return isMahmoudOrGeneralManager() || [
        'محاسب', 'محاسب رئيسي', 'محاسب فرع', 'مدير فرع ومحاسب'
    ].includes(currentUser.role);
}

function canManageSystemUsers() {
    return Boolean(currentUser && ['مالك', 'مدير عام'].includes(currentUser.role));
}

function isUserAtTripDestinationBranch(trip) {
    if (!currentUser || !trip) return false;
    const userBranch = currentUser.branch || '';
    const r = trip.route || '';
    if (r.includes('لليمن') && !r.startsWith('من اليمن')) {
        return userBranch === 'فرع اليمن';
    }
    if (r.includes('للامارات')) {
        return userBranch === 'فرع عجمان' || userBranch === 'فرع ابوظبي';
    }
    if (r.includes('لعمان')) {
        return userBranch === 'فرع عمان';
    }
    return false;
}

function canUserViewDepartedTripRecord(trip) {
    if (!currentUser || !trip) return false;
    if (canModifyFinancialsOrAccounts()) return true;
    return isUserAtTripDestinationBranch(trip);
}

function getCurrentUserName() {
    return currentUser ? currentUser.username : 'النظام';
}

function getFormattedDateTime() {
    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    const hh = String(now.getHours()).padStart(2, '0');
    const min = String(now.getMinutes()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
}

function renderAuditLogIntoBox(auditLog, createdBy, createdAt, containerId) {
    const container = document.getElementById(containerId);
    if (!container) return;
    container.innerHTML = '';
    if (auditLog && auditLog.length > 0) {
        auditLog.forEach(log => {
            container.innerHTML += `<div>• <strong>${log.action}</strong> بواسطة (<span class="text-gold">${log.user}</span>) في تاريخ ووقت: <span class="text-amber-300 font-bold">${log.time}</span></div>`;
        });
    } else {
        container.innerHTML = `<div>• تم الإنشاء بواسطة (<span class="text-gold">${createdBy || 'النظام'}</span>) في ${createdAt || 'غير محدد'}</div>`;
    }
}

function formatPhoneForWhatsApp(phoneStr) {
    if (!phoneStr) return '';
    let cleaned = phoneStr.replace(/\D/g, '');
    if (cleaned.startsWith('05') && cleaned.length === 10) {
        cleaned = '971' + cleaned.substring(1);
    } else if (cleaned.length === 9 && (cleaned.startsWith('77') || cleaned.startsWith('78') || cleaned.startsWith('73') || cleaned.startsWith('71') || cleaned.startsWith('70'))) {
        cleaned = '967' + cleaned;
    } else if (cleaned.startsWith('07') && cleaned.length === 10) {
        cleaned = '967' + cleaned.substring(1);
    }
    return cleaned;
}

function getDirectDownloadLink(type, id) {
    const baseUrl = window.location.href.split('?')[0].split('#')[0];
    return `${baseUrl}?dl=${type}&id=${encodeURIComponent(id)}`;
}

function sendTicketViaWhatsApp() {
    if (!currentPreviewTicket) return;
    const tkt = currentPreviewTicket;
    const targetPhone = formatPhoneForWhatsApp(tkt.phone);
    if (!targetPhone) { alert('عذراً، رقم هاتف الراكب غير مسجل أو غير صحيح!'); return; }

    const downloadUrl = getDirectDownloadLink('ticket', tkt.id);
    const msgText = `شركة وادي بنا ترحب بكم\n${downloadUrl}`;

    window.open(`https://wa.me/${targetPhone}?text=${encodeURIComponent(msgText)}`, '_blank');
}

function sendCargoViaWhatsApp() {
    if (!currentPreviewCargo) return;
    const cargo = currentPreviewCargo;
    const targetPhone = formatPhoneForWhatsApp(cargo.senderPhone);
    if (!targetPhone) { alert('عذراً، رقم هاتف المرسل غير مسجل أو غير صحيح!'); return; }

    const downloadUrl = getDirectDownloadLink('cargo', cargo.id);
    const msgText = `شركة وادي بنا ترحب بكم\n${downloadUrl}`;

    window.open(`https://wa.me/${targetPhone}?text=${encodeURIComponent(msgText)}`, '_blank');
}

function downloadTicketImageWithWhatsAppPrompt() {
    if (!currentPreviewTicket) return;
    downloadCapturedImage('ticketCaptureArea', getTicketFileName());
    setTimeout(() => {
        if (confirm(`تم تحميل صورة (${getTicketFileName()}) بتنسيق A5 بنجاح.\nهل تريد فتح الواتساب لإرسالها للراكب الآن؟`)) {
            sendTicketViaWhatsApp();
        }
    }, 800);
}

function downloadCargoImageWithWhatsAppPrompt() {
    if (!currentPreviewCargo) return;
    downloadCapturedImage('cargoCaptureArea', getCargoFileName());
    setTimeout(() => {
        if (confirm(`تم تحميل صورة (${getCargoFileName()}) بتنسيق A5 بنجاح.\nهل تريد فتح الواتساب لإرسالها للمرسل الآن؟`)) {
            sendCargoViaWhatsApp();
        }
    }, 800);
}

function toggleLanguage() {
    currentLang = currentLang === 'ar' ? 'en' : 'ar';
    applyLanguage();
}

function applyLanguage() {
    const t = translations[currentLang];
    document.getElementById('htmlRoot').setAttribute('dir', t.htmlDir);
    document.getElementById('htmlRoot').setAttribute('lang', t.htmlLang);
    for (let key in t) {
        const el = document.getElementById(key);
        if (el) {
            if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
                if (el.placeholder) el.placeholder = t[key];
            } else {
                el.innerText = t[key];
            }
        }
    }
    document.getElementById('pageTitle').innerText =
        window.WADI_BINA_PAGE_TITLES?.[currentLang] || t.pageTitle;
    document.getElementById('langToggleBtn').innerHTML = currentLang === 'ar' ? '<i class="fa-solid fa-globe"></i> English' : '<i class="fa-solid fa-globe"></i> العربية';
    refreshUI();
}

async function activateAuthenticatedUser(profileUid) {
    const profile = systemUsers.find(user => user.uid === profileUid);
    if (!profile) throw new Error('لا يوجد ملف صلاحيات لهذا الحساب.');
    if (profile.active !== true) throw new Error('هذا الحساب موقوف أو غير مفعّل.');
    currentUser = { ...profile };
    activeAuthUid = profileUid;
    sessionStorage.setItem('wadiBanaActiveUid', profileUid);
    document.getElementById('appMessage')?.classList.add('hidden');
    document.getElementById('loginOverlay')?.classList.add('hidden');
    updateUserBadge();
}

async function handleLogin(event) {
    event?.preventDefault();
    const usernameInput = document.getElementById('loginUser');
    const passwordInput = document.getElementById('loginPass');
    const loginButton = document.getElementById('lgBtn');
    const username = String(usernameInput?.value || '').trim();
    const password = String(passwordInput?.value || '');

    if (!username || !password) {
        showAppMessage('أدخل اسم المستخدم وكلمة المرور.');
        return;
    }

    if (loginButton) loginButton.disabled = true;
    try {
        const profile = systemUsers.find(user =>
            String(user.username || '').trim().toLocaleLowerCase('ar') === username.toLocaleLowerCase('ar')
        );
        if (!profile) throw new Error('اسم المستخدم أو كلمة المرور غير صحيحة.');
        if (profile.active !== true) throw new Error('هذا الحساب موقوف.');

        const passwordHash = await hashPassword(password);
        if (profile.passwordHash !== passwordHash) {
            throw new Error('اسم المستخدم أو كلمة المرور غير صحيحة.');
        }

        await activateAuthenticatedUser(profile.uid);
        if (passwordInput) passwordInput.value = '';
    } catch (error) {
        showAppMessage(error.message || 'تعذر تسجيل الدخول.');
    } finally {
        if (loginButton) loginButton.disabled = false;
    }
}

function handleLogout() {
    currentUser = null;
    activeAuthUid = null;
    sessionStorage.removeItem('wadiBanaActiveUid');
    document.getElementById('loginOverlay')?.classList.remove('hidden');
    updateUserBadge();
}

function showAppMessage(message) {
    const errorEl = document.getElementById('appMessage');
    if (!errorEl) return;
    errorEl.textContent = message;
    errorEl.classList.remove('hidden');
}
function updateUserBadge() {
    if (currentUser) {
        const identity = `${currentUser.fullName || currentUser.username} — ${currentUser.username} (${currentUser.role} - ${currentUser.branch || 'فرع عجمان'})`;
        document.getElementById('userInfoBadge').innerText = identity;
        const managerIdentity = document.getElementById('managerPortalIdentityText');
        if (managerIdentity) managerIdentity.textContent = identity;
        document.getElementById('loginOverlay')?.classList.add('hidden');
        const privileged = canModifyFinancialsOrAccounts();
        const restrictedTabs = ['tab-drivers', 'tab-financials', 'tab-salaries'];

        restrictedTabs.forEach(tId => {
            const el = document.getElementById(tId);
            if (el) {
                if (privileged) el.classList.remove('hidden');
                else el.classList.add('hidden');
            }
        });

        if (privileged || currentUser.role === 'مدير' || currentUser.role === 'مدير فرع') {
            document.getElementById('managerBranchFilterContainer').classList.remove('hidden');
        } else {
            document.getElementById('managerBranchFilterContainer').classList.add('hidden');
        }

        // إظهار أو إخفاء نموذج إنشاء/تعديل الرحلة حسب صلاحية محمود أو المدير العام
        const tripFormBox = document.getElementById('tripForm');
        if (tripFormBox) {
            const parentCard = tripFormBox.closest('.bg-cardbg');
            if (parentCard) {
                if (isMahmoudOrGeneralManager()) parentCard.classList.remove('hidden');
                else parentCard.classList.add('hidden');
            }
        }

        const restrictedModules = ['drivers', 'financials', 'salaries'];
        if (!canManageSystemUsers() && currentTab === 'users') switchTab('dashboard');
        if (!privileged && restrictedModules.includes(currentTab)) {
            switchTab('dashboard');
        }
    } else {
        const managerIdentity = document.getElementById('managerPortalIdentityText');
        if (managerIdentity) managerIdentity.textContent = '';
        document.getElementById('loginOverlay')?.classList.remove('hidden');
    }
}

function calculateNextSequenceNumbers() {
    if (db.passengers && db.passengers.length > 0) {
        let maxTkt = 0;
        db.passengers.forEach(p => {
            let val = parseInt(p.id) || 0;
            if (val > maxTkt) maxTkt = val;
            if (p.extraPassengers && Array.isArray(p.extraPassengers)) {
                p.extraPassengers.forEach(ex => {
                    let exVal = parseInt(ex.ticketNo) || 0;
                    if (exVal > maxTkt) maxTkt = exVal;
                });
            }
        });
        db.nextTicketNo = maxTkt >= 115 ? maxTkt + 1 : 115;
    } else {
        db.nextTicketNo = 115;
    }

    if (db.cargo && db.cargo.length > 0) {
        let maxCargo = 0;
        db.cargo.forEach(c => {
            let val = parseInt(c.id) || 0;
            if (val > maxCargo) maxCargo = val;
        });
        db.nextCargoNo = maxCargo >= 158 ? maxCargo + 1 : 158;
    } else {
        db.nextCargoNo = 158;
    }

    if (db.debtInvoices && db.debtInvoices.length > 0) {
        let maxDebt = 0;
        db.debtInvoices.forEach(d => {
            let val = parseInt(d.id) || 0;
            if (val > maxDebt) maxDebt = val;
        });
        db.nextDebtInvNo = maxDebt + 1;
    } else {
        db.nextDebtInvNo = 1;
    }

    const tktInput = document.getElementById('passTicketNo');
    if (tktInput && !document.getElementById('passEditId').value) tktInput.value = db.nextTicketNo;

    const cargoInput = document.getElementById('cargoInvNo');
    if (cargoInput && !document.getElementById('cargoEditId').value) cargoInput.value = db.nextCargoNo;

    if (db.transitVisas && db.transitVisas.length > 0) {
        let maxTransit = 0;
        db.transitVisas.forEach(t => {
            let val = parseInt(t.id) || 0;
            if (val > maxTransit) maxTransit = val;
        });
        db.nextTransitNo = maxTransit + 1;
    } else {
        db.nextTransitNo = 1;
    }

    const debtInput = document.getElementById('debtInvNo');
    if (debtInput) debtInput.value = db.nextDebtInvNo;

    const transitInput = document.getElementById('transitInvNo');
    if (transitInput && !document.getElementById('transitEditId').value) {
        transitInput.value = db.nextTransitNo;
    }
}

function validateAndRepairDB() {
    let fixed = false;
    if (!db.buses || !Array.isArray(db.buses)) { db.buses = []; fixed = true; }
    if (!db.trips || !Array.isArray(db.trips)) { db.trips = []; fixed = true; }
    if (!db.drivers || !Array.isArray(db.drivers)) { db.drivers = []; fixed = true; }
    if (!db.employees || !Array.isArray(db.employees)) { db.employees = []; fixed = true; }
    if (!db.passengers || !Array.isArray(db.passengers)) { db.passengers = []; fixed = true; }
    if (!db.cargo || !Array.isArray(db.cargo)) { db.cargo = []; fixed = true; }
    if (!db.vouchers || !Array.isArray(db.vouchers)) { db.vouchers = []; fixed = true; }
    if (!db.debtInvoices || !Array.isArray(db.debtInvoices)) { db.debtInvoices = []; fixed = true; }
    if (!db.transitVisas || !Array.isArray(db.transitVisas)) { db.transitVisas = []; fixed = true; }

    db.passengers.forEach(p => {
        if (!p.createdAt) { p.createdAt = p.date ? p.date + ' 09:00' : '2026-11-01 09:00'; fixed = true; }
        if (!p.auditLog) { p.auditLog = [{ action: 'إنشاء التذكرة', user: p.createdBy || 'محمود', time: p.createdAt }]; fixed = true; }
        if (p.extraPassengers && Array.isArray(p.extraPassengers)) {
            let baseNum = parseInt(p.id) || 0;
            p.extraPassengers.forEach((ex, i) => {
                if (!ex.ticketNo) {
                    ex.ticketNo = baseNum ? String(baseNum + i + 1) : `${p.id}-${i + 1}`;
                    fixed = true;
                }
            });
        }
    });

    db.cargo.forEach(c => {
        if (!c.createdAt) { c.createdAt = c.date ? c.date + ' 09:00' : '2026-11-01 09:00'; fixed = true; }
        if (!c.auditLog) { c.auditLog = [{ action: 'إنشاء الفاتورة', user: c.createdBy || 'محمود', time: c.createdAt }]; fixed = true; }
    });

    db.debtInvoices.forEach(d => {
        if (!d.createdAt) { d.createdAt = d.date ? d.date + ' 09:00' : '2026-11-01 09:00'; fixed = true; }
        if (!d.auditLog) { d.auditLog = [{ action: 'إنشاء الفاتورة الآجلة', user: d.createdBy || 'محمود', time: d.createdAt }]; fixed = true; }
    });

    db.drivers.forEach(dr => {
        if (!dr.createdAt) { dr.createdAt = dr.date ? dr.date + ' 09:00' : '2026-11-01 09:00'; fixed = true; }
        if (!dr.auditLog) { dr.auditLog = [{ action: 'إنشاء حساب السائق', user: dr.createdBy || 'محمود', time: dr.createdAt }]; fixed = true; }
    });

    // ترتيب الفواتير والتذاكر تلقائياً ضمن البيانات من الأكبر للأصغر
    db.passengers.sort(compareInvoiceIdsDesc);
    db.cargo.sort(compareInvoiceIdsDesc);
    db.debtInvoices.sort(compareInvoiceIdsDesc);
    db.transitVisas.sort(compareInvoiceIdsDesc);

    calculateNextSequenceNumbers();
    if (fixed) { saveDB(); }
}

function normalizeArray(value) {
    if (!value) return [];
    if (Array.isArray(value)) return value.filter(item => item !== null && item !== undefined);
    if (typeof value === 'object') return Object.values(value).filter(item => item !== null && item !== undefined);
    return [];
}

function persistLocalUsers() {
    const payload = systemUsers.map(user => ({ uid: user.uid, ...serializeUserProfile(user) }));
    localStorage.setItem(USERS_ACCOUNTS_VERSION_KEY, USERS_ACCOUNTS_VERSION);
    localStorage.setItem(USERS_STORAGE_KEY, JSON.stringify(payload));
    systemUsersLoaded = true;
    if (currentTab === 'users') renderUsersTable();
}

function saveLocalUsers(users) {
    if (!activeAuthUid || !['مالك', 'مدير عام'].includes(currentUser?.role)) {
        return Promise.reject(new Error('لا تملك صلاحية إدارة المستخدمين.'));
    }
    if (users.some(user => !user.uid)) {
        return Promise.reject(new Error('تعذر حفظ مستخدم دون معرّف داخلي صالح.'));
    }
    systemUsers = users;
    try {
        persistLocalUsers();
        return Promise.resolve(true);
    } catch (error) {
        return Promise.reject(error);
    }
}

function writeUserAuditLog(action, targetUsername, details = {}) {
    const actor = currentUser ? (currentUser.fullName || currentUser.username) : 'النظام';
    const entry = {
        uid: activeAuthUid || null,
        actor,
        actorUsername: currentUser?.username || null,
        action,
        targetUsername,
        details,
        timestamp: Date.now()
    };
    try {
        const logs = JSON.parse(localStorage.getItem(AUDIT_STORAGE_KEY) || '[]');
        logs.push(entry);
        localStorage.setItem(AUDIT_STORAGE_KEY, JSON.stringify(logs.slice(-500)));
        return Promise.resolve(true);
    } catch (error) {
        console.warn('تعذر تسجيل حركة إدارة المستخدمين:', error);
        return Promise.resolve(false);
    }
}

function loadLocalDB() {
    try {
        const stored = JSON.parse(localStorage.getItem(DB_STORAGE_KEY) || 'null');
        if (stored && typeof stored === 'object') {
            db = {
                ...db,
                ...stored,
                buses: normalizeArray(stored.buses),
                trips: normalizeArray(stored.trips),
                drivers: normalizeArray(stored.drivers),
                employees: normalizeArray(stored.employees),
                passengers: normalizeArray(stored.passengers),
                cargo: normalizeArray(stored.cargo),
                vouchers: normalizeArray(stored.vouchers),
                debtInvoices: normalizeArray(stored.debtInvoices),
                transitVisas: normalizeArray(stored.transitVisas)
            };
        }
        validateAndRepairDB();
    } catch (error) {
        console.error('تعذر تحميل البيانات المحفوظة محلياً:', error);
        showAppMessage('تعذر تحميل البيانات المحفوظة في هذا المتصفح.');
    }
    refreshUI();
    checkAutoDownloadFromUrl();
    listensystem(applyRemoteSystemData, error => {
        console.error('تعذر قراءة بيانات النظام من Firebase:', error);
        showAppMessage('تعذر الاتصال ببيانات Firebase. ستبقى البيانات محفوظة محلياً.');
    });
}

function saveDB(forceImmediate = false) {
    calculateNextSequenceNumbers();
    db._lastUpdated = Date.now();
    if (isMahmoud()) db._lastMahmoudOverride = Date.now();
    try {
        localStorage.setItem(DB_STORAGE_KEY, JSON.stringify(db));
        if (!isApplyingRemoteSystemData) persistSystemDBToFirebase();
    } catch (error) {
        console.error('تعذر حفظ البيانات في هذا المتصفح:', error);
        showAppMessage('تعذر حفظ البيانات محلياً. قد تكون مساحة المتصفح ممتلئة.');
    }
}
let forcedDeviceMode = 'auto';

function detectAndApplyDeviceLayout() {
    const root = document.getElementById('htmlRoot');
    const label = document.getElementById('deviceModeLabel');
    const btn = document.getElementById('deviceModeBtn');
    const isMobileUA = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
    const isSmallScreen = window.innerWidth <= 820;
    const useMobile = forcedDeviceMode === 'mobile' || (forcedDeviceMode === 'auto' && (isMobileUA || isSmallScreen));

    if (useMobile) {
        root.classList.add('device-mobile');
        root.classList.remove('device-desktop');
        if (label) label.innerText = 'وضع الأندرويد';
        if (btn) btn.innerHTML = '<i class="fa-brands fa-android"></i> <span id="deviceModeLabel">وضع الأندرويد</span>';
    } else {
        root.classList.add('device-desktop');
        root.classList.remove('device-mobile');
        if (label) label.innerText = 'وضع الديسك توب';
        if (btn) btn.innerHTML = '<i class="fa-solid fa-desktop"></i> <span id="deviceModeLabel">وضع الديسك توب</span>';
    }
}

function toggleDeviceLayoutMode() {
    const root = document.getElementById('htmlRoot');
    forcedDeviceMode = root.classList.contains('device-mobile') ? 'desktop' : 'mobile';
    detectAndApplyDeviceLayout();
}

window.addEventListener('resize', () => {
    if (forcedDeviceMode === 'auto') detectAndApplyDeviceLayout();
});

function toggleSidebar() {
    const sidebar = document.getElementById('appSidebar');
    const wrapper = document.getElementById('mainContentWrapper');
    const overlay = document.getElementById('sidebarOverlay');

    if (window.innerWidth >= 1024) {
        sidebar.classList.toggle('collapsed');
        wrapper.style.marginRight = sidebar.classList.contains('collapsed') ? '0px' : '256px';
    } else {
        sidebar.classList.toggle('mobile-open');
        overlay.classList.toggle('hidden', !sidebar.classList.contains('mobile-open'));
    }
}

const inlineHandlerNames = [
    'add', 'addCargoItemRow', 'calculateDriverNet', 'calculatePassengerTotal', 'clearAllTransitRecords',
    'closeModal', 'copyTransitTableToClipboard', 'downloadCapturedImage',
    'downloadCargoImageWithWhatsAppPrompt', 'downloadTicketImageWithWhatsAppPrompt',
    'exportBackupJSON', 'exportDailyClosingPDF', 'exportExcel', 'exportMultiPagePDF',
    'exportSystemBackupPDF', 'exportToPDF', 'exportTransitCSV', 'exportTransitExcel',
    'getCargoFileName', 'getDebtFileName', 'getTicketFileName',
    'handleCargoImagesSelect', 'handleGlobalSearch', 'handleLogin', 'handleLogout',
    'handleSaveAdvance', 'handleSaveBus', 'handleSaveCargo',
    'handleSaveDebtInvoice', 'handleSaveDriverAccount', 'handleSaveEmployee',
    'handleSavePassenger', 'handleSaveTransit', 'handleSaveTrip', 'handleSaveUser',
    'handleSaveVoucher', 'handleTransitPdfFiles', 'handleUserChangePassword',
    'importBackupJSON', 'importBackupPDF', 'loadSampleTransitVisas',
    'onBusColorSelectChange', 'onBusSelectedForTrip', 'onCargoReceiptDateChanged', 'onEmpRoleTypeChange',
    'onPassengerCountChanged', 'onPassengerTripDateChanged', 'onTransitIdentityChange', 'onTripSelectedForCargo',
    'onTripSelectedForTicket', 'openAddCargoForDepartedTrip',
    'openAddTicketForDepartedTrip', 'openCargoManifestModal',
    'openManifestModal', 'printDocumentA5',
    'printDocumentLandscape', 'printManifestCargo', 'printManifestPassenger',
    'printThermalReceipt', 'printTransitTableOnly', 'refreshUI',
    'renderCargoManifestTable', 'renderDailyCashClosingReport',
    'renderPassengerManifestTable', 'renderTransitTable', 'resetBusForm',
    'resetCargoForm', 'resetDriverForm', 'resetEmployeeForm', 'resetGlobalSearch',
    'resetPassengerForm', 'resetTransitForm', 'resetTripForm', 'resetUserForm',
    'sendCargoReceiverWhatsApp', 'sendTripReminderWhatsApp',
    'switchFinancialSubTab', 'switchTab', 'switchTripDetailsBranch',
    'toggleDeviceLayoutMode', 'toggleLanguage', 'toggleManualTransitForm',
    'toggleSidebar', 'updateReportingTimeAutomatically'
];

inlineHandlerNames.forEach(name => {
    try {
        const handler = eval(name);
        if (typeof handler === 'function') window[name] = handler;
    } catch {
        // The handler is not present in this build.
    }
});


window.onload = async function () {
    detectAndApplyDeviceLayout();
    updateUserBadge();
    applyLanguage();
    const todayStr = new Date().toISOString().split('T')[0];
    document.getElementById('passDate').value = todayStr;
    document.getElementById('drvDate').value = todayStr;
    document.getElementById('vDate').value = todayStr;
    document.getElementById('debtInvDate').value = todayStr;
    document.getElementById('advDate').value = todayStr;
    if (document.getElementById('dailyCloseDate')) document.getElementById('dailyCloseDate').value = todayStr;
    calculateNextSequenceNumbers();
    onPassengerCountChanged();
    updateReportingTimeAutomatically();
    addCargoItemRow();
    buildDriverItemsRows();
    checkAutoDownloadFromUrl();
    await loadBundledSystemData();
    await loadLocalUsers();
    loadLocalDB();
    const savedUid = sessionStorage.getItem('wadiBanaActiveUid');
    if (savedUid) {
        activateAuthenticatedUser(savedUid).catch(() => {
            sessionStorage.removeItem('wadiBanaActiveUid');
            updateUserBadge();
        });
    } else {
        updateUserBadge();
    }
    switchTab(getSpaTabFromLocation(), false);
};

let autoDownloadHandled = false;
function checkAutoDownloadFromUrl() {
    if (autoDownloadHandled) return;
    const params = new URLSearchParams(window.location.search);
    const dlType = params.get('dl');
    const dlId = params.get('id');
    if (!dlType || !dlId) return;

    if (dlType === 'ticket') {
        const tkt = (db.passengers || []).find(x => String(x.id) === String(dlId));
        if (tkt) {
            autoDownloadHandled = true;
            previewTicketImage(tkt.id);
            setTimeout(() => {
                downloadCapturedImage('ticketCaptureArea', getTicketFileName(tkt));
            }, 700);
        }
    } else if (dlType === 'cargo') {
        const crg = (db.cargo || []).find(x => String(x.id) === String(dlId));
        if (crg) {
            autoDownloadHandled = true;
            previewCargoImage(crg.id);
            setTimeout(() => {
                downloadCapturedImage('cargoCaptureArea', getCargoFileName(crg));
            }, 700);
        }
    }
}

function switchTab(tabId, updateHistory = true) {
    if (tabId !== 'barcode') stopTicketScanner();
    const restrictedModules = ['drivers', 'financials', 'salaries', 'users'];
    if (restrictedModules.includes(tabId) && !canModifyFinancialsOrAccounts()) {
        alert('عذراً، هذا القسم مخصص للمستخدم محمود، المدير العام، والمحاسب فقط!');
        return;
    }
    const moduleElement = document.getElementById(`module-${tabId}`);
    if (!moduleElement) tabId = 'dashboard';
    currentTab = tabId;
    document.querySelectorAll('.tab-content').forEach(el => el.classList.add('hidden'));
    document.getElementById(`module-${tabId}`).classList.remove('hidden');
    document.querySelectorAll('.tab-btn').forEach(btn => {
        const isHidden = btn.classList.contains('hidden');
        btn.className = `tab-btn w-full flex items-center gap-3 px-3.5 py-3 rounded-xl text-xs font-bold transition bg-zinc-800/80 text-zinc-300 hover:text-gold hover:bg-zinc-800 text-right ${isHidden ? 'hidden' : ''}`;
    });
    const activeBtn = document.getElementById(`tab-${tabId}`);
    if (activeBtn) {
        activeBtn.className = "tab-btn w-full flex items-center gap-3 px-3.5 py-3 rounded-xl text-xs font-bold transition gold-gradient-bg text-black shadow text-right";
    }
    if (updateHistory) {
        const nextHash = `#/${tabId}`;
        if (window.location.hash !== nextHash) history.pushState({ tab: tabId }, '', nextHash);
    }
    document.title = `${document.querySelector(`#tab-${tabId} span`)?.textContent?.trim() || 'النظام الموحد'} | شركة وادي بناء للنقل الدولي`;
    refreshUI();
}

function getSpaTabFromLocation() {
    const route = decodeURIComponent(window.location.hash || '').replace(/^#\/?/, '').trim();
    const aliases = {
        tickets: 'passengers',
        cargo: 'cargo',
        visas: 'transit',
        transit: 'transit',
        barcode: 'barcode',
        drivers: 'drivers',
        buses: 'buses',
        trips: 'trips',
        invoice: 'invoice-management',
        salaries: 'salaries',
        financials: 'financials',
        users: 'users'
    };
    return aliases[route] || route || 'dashboard';
}

window.addEventListener('popstate', () => switchTab(getSpaTabFromLocation(), false));
window.addEventListener('hashchange', () => switchTab(getSpaTabFromLocation(), false));

function switchFinancialSubTab(subId) {
    if (!canModifyFinancialsOrAccounts()) {
        alert('عذراً، التعديل في الحسابات مسموح فقط لمحمود، المدير العام، أو المحاسب!');
        return;
    }
    if (subId === 'create-debt-inv') {
        calculateNextSequenceNumbers();
        document.getElementById('fin-sub-debts').classList.add('hidden');
        document.getElementById('fin-sub-create-debt-inv').classList.remove('hidden');
    } else {
        document.getElementById('fin-sub-debts').classList.remove('hidden');
        document.getElementById('fin-sub-create-debt-inv').classList.add('hidden');
    }
}

function refreshUI() {
    handleGlobalSearch();
    renderDashboardData();
    populateBusDriversDropdown();
    renderBusesTable();
    populateTripBusesDropdown();
    renderTripsTable();
    renderDriversTable();
    renderEmployeesSalaryTable();
    populateAdvanceEmployeesDropdown();
    renderFinancialLog();
    renderTransitTable();
    populateTripsDropdown();
    if (currentTab === 'invoice-management') renderInvoiceManagement();
    if (currentTab === 'financials') {
        renderFinancials();
        renderVouchersTable();
        renderDebtInvoicesTable();
    }
    if (currentTab === 'users' && canModifyFinancialsOrAccounts()) {
        renderUsersTable();
    }
}

const CARGO_DELIVERY_STATUSES = ['جديد', 'تم الشحن', 'في مكتب عدن', 'في مكتب عجمان', 'في مكتب بني ياس'];

function invoiceManagementText(key) {
    return translations[currentLang]?.[key] || translations.ar[key] || key;
}

function invoicePaymentLabel(value) {
    if (currentLang !== 'en') return value || '—';
    const labels = {
        'مدفوع': 'Paid',
        'الدفع عند الباص': 'Pay at bus',
        'مؤجل باليمن': 'Deferred in Yemen',
        'أجل بالامارات': 'Due in the UAE',
        'الدفع باليمن': 'Pay in Yemen'
    };
    return labels[value] || value || '—';
}

function invoiceDeliveryStatusLabel(value) {
    if (currentLang !== 'en') return value;
    const keys = {
        'جديد': 'invoiceCargoNewOption',
        'تم الشحن': 'invoiceCargoShippedOption',
        'في مكتب عدن': 'invoiceCargoAdenOption',
        'في مكتب عجمان': 'invoiceCargoAjmanOption',
        'في مكتب بني ياس': 'invoiceCargoBaniyasOption'
    };
    return invoiceManagementText(keys[value]) || value;
}

function formatInvoiceManagementAmount(value) {
    const amount = Number(value);
    const safeAmount = Number.isFinite(amount) ? amount : 0;
    const locale = currentLang === 'ar' ? 'ar-AE' : 'en-AE';
    return new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(safeAmount) + ' AED';
}

function switchInvoiceManagementMode(mode) {
    invoiceManagementMode = mode === 'cargo' ? 'cargo' : 'tickets';
    const isTicketMode = invoiceManagementMode === 'tickets';
    const ticketsButton = document.getElementById('invoiceModeTickets');
    const cargoButton = document.getElementById('invoiceModeCargo');

    ticketsButton?.classList.toggle('gold-gradient-bg', isTicketMode);
    ticketsButton?.classList.toggle('text-black', isTicketMode);
    ticketsButton?.classList.toggle('text-zinc-300', !isTicketMode);
    cargoButton?.classList.toggle('gold-gradient-bg', !isTicketMode);
    cargoButton?.classList.toggle('text-black', !isTicketMode);
    cargoButton?.classList.toggle('text-zinc-300', isTicketMode);
    ticketsButton?.setAttribute('aria-pressed', String(isTicketMode));
    cargoButton?.setAttribute('aria-pressed', String(!isTicketMode));
    document.getElementById('invoiceTicketFilters')?.classList.toggle('hidden', !isTicketMode);
    document.getElementById('invoiceCargoFilters')?.classList.toggle('hidden', isTicketMode);
    renderInvoiceManagement();
}

function getInvoiceTicketBookingState(payMethod) {
    if (payMethod === 'الدفع عند الباص') {
        return { category: 'reserved', label: invoiceManagementText('invoiceStateReserved') };
    }
    if (payMethod === 'مدفوع') {
        return { category: 'confirmed', label: invoiceManagementText('invoiceStateConfirmed') };
    }
    return { category: 'legacy', label: payMethod || invoiceManagementText('invoiceFilterLegacy') };
}

function getInvoiceTicketTripState(ticket) {
    const trip = (db.trips || []).find(item => String(item.id) === String(ticket.tripId));
    if (!trip) {
        return { trip: null, category: 'none', label: invoiceManagementText('invoiceStateNoTrip') };
    }
    if (trip.status === 'غادرت الرحلة') {
        return { trip: trip, category: 'departed', label: invoiceManagementText('invoiceStateTraveled') };
    }
    if (trip.status === 'مجدولة') {
        const tripDate = trip.date && trip.date !== '-' ? trip.date : '—';
        return { trip: trip, category: 'scheduled', label: invoiceManagementText('invoiceStateTrip') + ' · ' + tripDate };
    }
    return { trip: trip, category: 'other', label: trip.status || invoiceManagementText('invoiceFilterOther') };
}

function getInvoiceManagementTicketRows() {
    const rows = [];
    const bookings = getFilteredData(db.passengers || []).slice().sort(compareInvoiceIdsDesc);

    bookings.forEach(booking => {
        const passengerCount = Math.max(1, parseInt(booking.passengerCount, 10) || 1);
        const fare = Number(booking.fare) || 0;
        const unitPriceValue = booking.unitPrice;
        const amount = unitPriceValue !== undefined
            && unitPriceValue !== null
            && unitPriceValue !== ''
            && Number.isFinite(Number(unitPriceValue))
            ? Number(unitPriceValue)
            : fare / passengerCount;
        const bookingState = getInvoiceTicketBookingState(booking.payMethod);
        const tripState = getInvoiceTicketTripState(booking);
        const route = tripState.trip?.route || ((booking.origin || '') + ' → ' + (booking.destination || ''));
        const tripDate = tripState.trip?.date && tripState.trip.date !== '-'
            ? tripState.trip.date
            : (booking.date || '—');
        rows.push({
            parentId: booking.id,
            ticketNo: String(booking.id),
            name: String(booking.name || ''),
            phone: String(booking.phone || ''),
            agent: String(booking.agent || ''),
            amount: amount,
            payMethod: String(booking.payMethod || ''),
            bookingState: bookingState,
            tripState: tripState,
            route: route,
            tripDate: tripDate,
            isPrimary: true
        });
        (Array.isArray(booking.extraPassengers) ? booking.extraPassengers : []).forEach((extra, index) => {
            rows.push({
                parentId: booking.id,
                ticketNo: String(extra.ticketNo || (booking.id + '-' + (index + 1))),
                name: String(extra.name || ''),
                phone: String(extra.phone || booking.phone || ''),
                agent: String(booking.agent || ''),
                amount: amount,
                payMethod: String(booking.payMethod || ''),
                bookingState: bookingState,
                tripState: tripState,
                route: route,
                tripDate: tripDate,
                isPrimary: false
            });
        });
    });

    return rows.sort((left, right) => compareInvoiceIdsDesc(left.ticketNo, right.ticketNo));
}

function renderInvoiceManagement() {
    const tableHead = document.getElementById('invoiceManagementTableHead');
    const tableBody = document.getElementById('invoiceManagementTableBody');
    const emptyBox = document.getElementById('invoiceManagementEmpty');
    if (!tableHead || !tableBody || !emptyBox) return;

    const isTicketMode = invoiceManagementMode === 'tickets';
    const searchId = isTicketMode ? 'invoiceTicketSearch' : 'invoiceCargoSearch';
    const search = String(document.getElementById(searchId)?.value || '').trim().toLocaleLowerCase('ar');
    const table = document.getElementById('invoiceManagementTable');
    const emptyTitle = document.getElementById('invoiceEmptyTitle');
    const emptyDescription = document.getElementById('invoiceEmptyDescription');

    if (isTicketMode) {
        document.getElementById('invoiceResultsTitle').innerText = invoiceManagementText('invoiceResultsTitle');
        document.getElementById('invoiceResultsHint').innerText = invoiceManagementText('invoiceResultsHint');
        document.getElementById('invoiceStatCountLabel').innerText = invoiceManagementText('invoiceStatCountLabel');
        document.getElementById('invoiceStatAmountLabel').innerText = invoiceManagementText('invoiceStatAmountLabel');
        document.getElementById('invoiceStatStateLabel').innerText = invoiceManagementText('invoiceSummaryScheduled');

        const sourceRows = getInvoiceManagementTicketRows();
        const bookingFilter = document.getElementById('invoiceBookingFilter')?.value || 'all';
        const tripFilter = document.getElementById('invoiceTripFilter')?.value || 'all';
        const rows = sourceRows.filter(row => {
            const bookingMatches = bookingFilter === 'all' || row.bookingState.category === bookingFilter;
            const tripMatches = tripFilter === 'all' || row.tripState.category === tripFilter;
            const text = [row.ticketNo, row.parentId, row.agent, row.name, row.phone]
                .join(' ').toLocaleLowerCase('ar');
            return bookingMatches && tripMatches && (!search || text.includes(search));
        });
        const scheduledCount = rows.filter(row => row.tripState.category === 'scheduled').length;
        const totalAmount = rows.reduce((sum, row) => sum + row.amount, 0);
        document.getElementById('invoiceStatCount').innerText = rows.length;
        document.getElementById('invoiceStatAmount').innerText = formatInvoiceManagementAmount(totalAmount);
        document.getElementById('invoiceStatState').innerText = scheduledCount;
        document.getElementById('invoiceResultsCount').innerHTML = '<i class="fa-solid fa-list text-gold"></i> ' + rows.length;

        tableHead.innerHTML = '<tr>'
            + '<th>' + invoiceManagementText('invoiceColTicketNo') + '</th>'
            + '<th>' + invoiceManagementText('invoiceColTripDate') + '</th>'
            + '<th>' + invoiceManagementText('invoiceColPassenger') + '</th>'
            + '<th>' + invoiceManagementText('invoiceColPhone') + '</th>'
            + '<th>' + invoiceManagementText('invoiceColAgent') + '</th>'
            + '<th>' + invoiceManagementText('invoiceColAmount') + '</th>'
            + '<th>' + invoiceManagementText('invoiceColPayment') + '</th>'
            + '<th>' + invoiceManagementText('invoiceColBookingState') + '</th>'
            + '<th>' + invoiceManagementText('invoiceColTripState') + '</th>'
            + '<th>' + invoiceManagementText('invoiceColActions') + '</th></tr>';
        tableBody.innerHTML = '';

        rows.forEach(row => {
            const parentArg = encodeURIComponent(String(row.parentId));
            const bookingClass = row.bookingState.category === 'confirmed'
                ? 'bg-emerald-950 text-emerald-300 border-emerald-700/50'
                : row.bookingState.category === 'reserved'
                    ? 'bg-amber-950 text-amber-300 border-amber-700/50'
                    : 'bg-zinc-800 text-zinc-300 border-zinc-700';
            const tripClass = row.tripState.category === 'departed'
                ? 'bg-indigo-950 text-indigo-300 border-indigo-700/50'
                : row.tripState.category === 'scheduled'
                    ? 'bg-sky-950 text-sky-300 border-sky-700/50'
                    : 'bg-zinc-800 text-zinc-300 border-zinc-700';
            const idHint = row.isPrimary ? '' : '<span class="mt-1 block text-[10px] text-zinc-500">'
                + invoiceManagementText('invoiceColTicketNo') + ' #' + escapeUserTableValue(row.parentId) + '</span>';
            const tr = tableBody.insertRow();
            tr.innerHTML = '<td><strong class="font-black text-gold">#' + escapeUserTableValue(row.ticketNo) + '</strong>' + idHint + '</td>'
                + '<td><strong class="text-zinc-200">' + escapeUserTableValue(row.tripDate) + '</strong><span class="mt-1 block max-w-[180px] truncate text-[10px] text-zinc-500" title="' + escapeUserTableValue(row.route) + '">' + escapeUserTableValue(row.route || '—') + '</span></td>'
                + '<td><strong>' + escapeUserTableValue(row.name || '—') + '</strong></td>'
                + '<td class="whitespace-nowrap font-mono text-xs">' + escapeUserTableValue(row.phone || '—') + '</td>'
                + '<td class="font-bold text-zinc-300">' + escapeUserTableValue(row.agent || '—') + '</td>'
                + '<td class="whitespace-nowrap font-black text-emerald-400">' + formatInvoiceManagementAmount(row.amount) + '</td>'
                + '<td><span class="rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1 text-[10px] text-zinc-300">' + escapeUserTableValue(invoicePaymentLabel(row.payMethod)) + '</span></td>'
                + '<td><span class="inline-flex whitespace-nowrap rounded-full border px-2.5 py-1 text-[10px] font-black ' + bookingClass + '">' + escapeUserTableValue(row.bookingState.label) + '</span></td>'
                + '<td><span class="inline-flex whitespace-nowrap rounded-full border px-2.5 py-1 text-[10px] font-black ' + tripClass + '">' + escapeUserTableValue(row.tripState.label) + '</span></td>'
                + '<td><div class="flex items-center gap-1.5">'
                + '<button type="button" onclick="previewTicketImage(decodeURIComponent(\'' + parentArg + '\'))" aria-label="' + invoiceManagementText('invoiceActionPreview') + '" title="' + invoiceManagementText('invoiceActionPreview') + '" class="rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-300 transition hover:border-gold/60 hover:text-gold"><i class="fa-solid fa-eye"></i></button>'
                + '<button type="button" onclick="switchTab(\'passengers\'); editPassenger(decodeURIComponent(\'' + parentArg + '\'))" aria-label="' + invoiceManagementText('invoiceActionEdit') + '" title="' + invoiceManagementText('invoiceActionEdit') + '" class="rounded-lg border border-amber-700/50 bg-amber-950/50 px-2.5 py-1.5 text-xs text-amber-300 transition hover:bg-amber-900"><i class="fa-solid fa-pen"></i></button>'
                + (row.isPrimary && isMahmoudOrGeneralManager()
                    ? '<button type="button" onclick="deleteRecord(\'passengers\', ' + (db.passengers || []).findIndex(item => String(item.id) === String(row.parentId)) + ')" aria-label="' + invoiceManagementText('invoiceActionDelete') + '" title="' + invoiceManagementText('invoiceActionDelete') + '" class="rounded-lg border border-red-800/60 bg-red-950/40 px-2.5 py-1.5 text-xs text-red-300 transition hover:bg-red-900"><i class="fa-solid fa-trash"></i></button>'
                    : '')
                + '</div></td>';
        });

        const noRecords = sourceRows.length === 0;
        emptyTitle.innerText = invoiceManagementText(noRecords ? 'invoiceEmptyTitle' : 'invoiceEmptyNoMatches');
        emptyDescription.innerText = invoiceManagementText(noRecords ? 'invoiceEmptyDescription' : 'invoiceEmptyNoMatchesDescription');
        table.classList.toggle('hidden', rows.length === 0);
        emptyBox.classList.toggle('hidden', rows.length !== 0);
        emptyBox.classList.toggle('flex', rows.length === 0);
    } else {
        document.getElementById('invoiceResultsTitle').innerText = invoiceManagementText('invoiceCargoFiltersTitle');
        document.getElementById('invoiceResultsHint').innerText = invoiceManagementText('invoiceResultsHint');
        document.getElementById('invoiceStatCountLabel').innerText = invoiceManagementText('invoiceStatCountLabel');
        document.getElementById('invoiceStatAmountLabel').innerText = invoiceManagementText('invoiceStatAmountLabel');
        document.getElementById('invoiceStatStateLabel').innerText = invoiceManagementText('invoiceSummaryDelivered');

        const sourceCargo = getFilteredData(db.cargo || []).slice().sort(compareInvoiceIdsDesc);
        const deliveryFilter = document.getElementById('invoiceDeliveryFilter')?.value || 'all';
        const paymentFilter = document.getElementById('invoiceCargoPaymentFilter')?.value || 'all';
        const rows = sourceCargo.filter(cargo => {
            const deliveryStatus = CARGO_DELIVERY_STATUSES.includes(cargo.deliveryStatus) ? cargo.deliveryStatus : 'جديد';
            const deliveryMatches = deliveryFilter === 'all' || deliveryStatus === deliveryFilter;
            const paymentMatches = paymentFilter === 'all' || cargo.paymentStatus === paymentFilter;
            const text = [cargo.id, cargo.sender, cargo.senderPhone, cargo.senderAddress,
                cargo.receiver, cargo.receiverPhone, cargo.receiverAddress]
                .map(value => String(value || '')).join(' ').toLocaleLowerCase('ar');
            return deliveryMatches && paymentMatches && (!search || text.includes(search));
        });
        const totalAmount = rows.reduce((sum, cargo) => sum + (Number(cargo.grandTotal) || 0), 0);
        const arrivedCount = rows.filter(cargo => ['في مكتب عدن', 'في مكتب عجمان', 'في مكتب بني ياس'].includes(cargo.deliveryStatus)).length;
        document.getElementById('invoiceStatCount').innerText = rows.length;
        document.getElementById('invoiceStatAmount').innerText = formatInvoiceManagementAmount(totalAmount);
        document.getElementById('invoiceStatState').innerText = arrivedCount;
        document.getElementById('invoiceResultsCount').innerHTML = '<i class="fa-solid fa-list text-gold"></i> ' + rows.length;

        tableHead.innerHTML = '<tr>'
            + '<th>' + invoiceManagementText('invoiceColInvoiceNo') + '</th>'
            + '<th>' + invoiceManagementText('invoiceColReceiptDate') + '</th>'
            + '<th>' + invoiceManagementText('invoiceColSender') + '</th>'
            + '<th>' + invoiceManagementText('invoiceColSenderPhone') + '</th>'
            + '<th>' + invoiceManagementText('invoiceColRecipient') + '</th>'
            + '<th>' + invoiceManagementText('invoiceColRecipientPhone') + '</th>'
            + '<th>' + invoiceManagementText('invoiceColArea') + '</th>'
            + '<th>' + invoiceManagementText('invoiceColItems') + '</th>'
            + '<th>' + invoiceManagementText('invoiceColCargoTotal') + '</th>'
            + '<th>' + invoiceManagementText('invoiceColPayment') + '</th>'
            + '<th>' + invoiceManagementText('invoiceColDeliveryState') + '</th>'
            + '<th>' + invoiceManagementText('invoiceColActions') + '</th></tr>';
        tableBody.innerHTML = '';

        rows.forEach(cargo => {
            const cargoArg = encodeURIComponent(String(cargo.id));
            const deliveryStatus = CARGO_DELIVERY_STATUSES.includes(cargo.deliveryStatus) ? cargo.deliveryStatus : 'جديد';
            const itemCount = Array.isArray(cargo.items) ? cargo.items.length : 0;
            const statusOptions = CARGO_DELIVERY_STATUSES.map(status =>
                '<option value="' + status + '" ' + (deliveryStatus === status ? 'selected' : '') + '>' + invoiceDeliveryStatusLabel(status) + '</option>'
            ).join('');
            const tr = tableBody.insertRow();
            tr.innerHTML = '<td><strong class="font-black text-gold">#' + escapeUserTableValue(cargo.id) + '</strong></td>'
                + '<td class="whitespace-nowrap text-zinc-400">' + escapeUserTableValue(cargo.date || '—') + '</td>'
                + '<td><strong class="font-bold text-zinc-100">' + escapeUserTableValue(cargo.sender || '—') + '</strong></td>'
                + '<td class="whitespace-nowrap font-mono text-xs text-zinc-400">' + escapeUserTableValue(cargo.senderPhone || '—') + '</td>'
                + '<td><strong>' + escapeUserTableValue(cargo.receiver || '—') + '</strong></td>'
                + '<td class="whitespace-nowrap font-mono text-xs text-zinc-400">' + escapeUserTableValue(cargo.receiverPhone || '—') + '</td>'
                + '<td><span class="rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1 text-[10px] text-zinc-300">' + escapeUserTableValue(cargo.receiverAddress || cargo.senderAddress || '—') + '</span></td>'
                + '<td><span class="rounded-full bg-zinc-800 px-2.5 py-1 text-[10px] font-bold text-zinc-300">' + itemCount + '</span></td>'
                + '<td class="whitespace-nowrap font-black text-emerald-400">' + formatInvoiceManagementAmount(cargo.grandTotal) + '</td>'
                + '<td><span class="rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1 text-[10px] text-zinc-300">' + escapeUserTableValue(invoicePaymentLabel(cargo.paymentStatus)) + '</span></td>'
                + '<td><select onchange="updateCargoDeliveryStatus(decodeURIComponent(\'' + cargoArg + '\'), this.value)" aria-label="' + invoiceManagementText('invoiceColDeliveryState') + ' #' + escapeUserTableValue(cargo.id) + '" class="min-w-[145px] rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-2 text-[10px] font-black text-gold outline-none transition focus:border-gold">' + statusOptions + '</select></td>'
                + '<td><div class="flex items-center gap-1.5">'
                + '<button type="button" onclick="previewCargoImage(decodeURIComponent(\'' + cargoArg + '\'))" aria-label="' + invoiceManagementText('invoiceActionPreview') + '" title="' + invoiceManagementText('invoiceActionPreview') + '" class="rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-300 transition hover:border-gold/60 hover:text-gold"><i class="fa-solid fa-eye"></i></button>'
                + '<button type="button" onclick="switchTab(\'cargo\'); editCargo(decodeURIComponent(\'' + cargoArg + '\'))" aria-label="' + invoiceManagementText('invoiceActionEdit') + '" title="' + invoiceManagementText('invoiceActionEdit') + '" class="rounded-lg border border-amber-700/50 bg-amber-950/50 px-2.5 py-1.5 text-xs text-amber-300 transition hover:bg-amber-900"><i class="fa-solid fa-pen"></i></button>'
                + (isMahmoudOrGeneralManager()
                    ? '<button type="button" onclick="deleteRecord(\'cargo\', ' + (db.cargo || []).findIndex(item => String(item.id) === String(cargo.id)) + ')" aria-label="' + invoiceManagementText('invoiceActionDelete') + '" title="' + invoiceManagementText('invoiceActionDelete') + '" class="rounded-lg border border-red-800/60 bg-red-950/40 px-2.5 py-1.5 text-xs text-red-300 transition hover:bg-red-900"><i class="fa-solid fa-trash"></i></button>'
                    : '')
                + '</div></td>';
        });

        const noRecords = sourceCargo.length === 0;
        emptyTitle.innerText = invoiceManagementText(noRecords ? 'invoiceEmptyTitle' : 'invoiceEmptyNoMatches');
        emptyDescription.innerText = invoiceManagementText(noRecords ? 'invoiceEmptyDescription' : 'invoiceEmptyNoMatchesDescription');
        table.classList.toggle('hidden', rows.length === 0);
        emptyBox.classList.toggle('hidden', rows.length !== 0);
        emptyBox.classList.toggle('flex', rows.length === 0);
    }
}

function resetInvoiceManagementFilters() {
    ['invoiceTicketSearch', 'invoiceCargoSearch'].forEach(id => {
        const input = document.getElementById(id);
        if (input) input.value = '';
    });
    ['invoiceBookingFilter', 'invoiceTripFilter', 'invoiceDeliveryFilter', 'invoiceCargoPaymentFilter'].forEach(id => {
        const select = document.getElementById(id);
        if (select) select.value = 'all';
    });
    renderInvoiceManagement();
}

function updateCargoDeliveryStatus(id, status) {
    if (!CARGO_DELIVERY_STATUSES.includes(status)) return;
    const cargo = (db.cargo || []).find(item => String(item.id) === String(id));
    if (!cargo || cargo.deliveryStatus === status) return;
    cargo.deliveryStatus = status;
    const now = getFormattedDateTime();
    if (!Array.isArray(cargo.auditLog)) {
        cargo.auditLog = [{ action: 'إنشاء الفاتورة', user: cargo.createdBy || getCurrentUserName(), time: cargo.createdAt || now }];
    }
    cargo.auditLog.push({ action: 'تحديث حالة الشحنة: ' + status, user: getCurrentUserName(), time: now });
    saveDB();
    renderInvoiceManagement();
    document.getElementById('invoiceResultsHint').innerText = invoiceManagementText('invoiceStatusSaved');
}



let finBarChartInstance = null;
let payPieChartInstance = null;

function getFilteredData(list) {
    if (!currentUser) return list;
    if (!canModifyFinancialsOrAccounts() && currentUser.role !== 'مدير') {
        const userBranch = currentUser.branch || 'فرع عجمان';
        return list.filter(item => {
            if (item.tripId) {
                const trip = (db.trips || []).find(t => String(t.id) === String(item.tripId));
                if (trip && trip.status === 'غادرت الرحلة' && isUserAtTripDestinationBranch(trip)) {
                    return true;
                }
            }
            return item.branch === userBranch;
        });
    }
    const branchSelect = document.getElementById('selectedManagerBranch');
    const selectedBranch = branchSelect ? branchSelect.value : 'ALL';
    if (selectedBranch === 'ALL') return list;
    return list.filter(item => item.branch === selectedBranch);
}

function renderDashboardData() {
    const filteredPass = getFilteredData(db.passengers);
    const filteredCargo = getFilteredData(db.cargo);
    const filteredVouchers = getFilteredData(db.vouchers);
    const filteredDrivers = getFilteredData(db.drivers);

    const totalPassengersCount = filteredPass.length;
    const totalCargoRev = filteredCargo.filter(c => c.paymentStatus === 'مدفوع').reduce((s, c) => s + c.grandTotal, 0);
    const totalTicketRev = filteredPass.filter(p => p.payMethod === 'مدفوع').reduce((s, p) => s + (p.fare || 0), 0);
    const totalTransitRev = getFilteredData(db.transitVisas || []).filter(t => t.paymentStatus === 'تم الدفع والاصدار').reduce((s, t) => s + (t.amount || 0), 0);

    const totalDriversExp = filteredDrivers.reduce((s, d) => s + (d.totalExpenses || 0), 0);
    const totalVoucherExp = filteredVouchers.filter(v => v.type === 'صرف').reduce((s, v) => s + v.amount, 0);
    const totalExpenses = totalDriversExp + totalVoucherExp;

    const totalVoucherRec = filteredVouchers.filter(v => v.type === 'قبض').reduce((s, v) => s + v.amount, 0);
    const netBox = (totalTicketRev + totalCargoRev + totalTransitRev + totalVoucherRec) - totalExpenses;

    document.getElementById('dashTotalPassengers').innerText = totalPassengersCount;
    document.getElementById('dashTotalDriversExp').innerText = `${totalDriversExp} AED`;
    document.getElementById('dashTotalExpenses').innerText = `${totalExpenses} AED`;
    document.getElementById('dashNetProfit').innerText = `${netBox} AED`;

    const ctxBar = document.getElementById('financialBarChart');
    if (ctxBar) {
        if (finBarChartInstance) finBarChartInstance.destroy();
        finBarChartInstance = new Chart(ctxBar.getContext('2d'), {
            type: 'bar',
            data: {
                labels: ['تذاكر مدفوعة', 'شحن مدفوع', 'المصروفات', 'الصندوق'],
                datasets: [{
                    label: 'المبلغ (درهم)',
                    data: [totalTicketRev, totalCargoRev, totalExpenses, netBox],
                    backgroundColor: ['#D4AF37', '#10b981', '#ef4444', '#f59e0b'],
                    borderRadius: 8
                }]
            },
            options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } }
        });
    }

    const paidCount = filteredPass.filter(p => p.payMethod === 'مدفوع').length + filteredCargo.filter(c => c.paymentStatus === 'مدفوع').length;
    const unpaidCount = (filteredPass.length + filteredCargo.length) - paidCount;

    const ctxPie = document.getElementById('paymentStatusPieChart');
    if (ctxPie) {
        if (payPieChartInstance) payPieChartInstance.destroy();
        payPieChartInstance = new Chart(ctxPie.getContext('2d'), {
            type: 'doughnut',
            data: {
                labels: ['مدفوع', 'آجل / غير مدفوع'],
                datasets: [{ data: [paidCount, unpaidCount], backgroundColor: ['#10b981', '#f59e0b'], borderWidth: 0 }]
            },
            options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } } }
        });
    }
}

// ================= إدارة الرواتب والموظفين والسلفيات =================
function onEmpRoleTypeChange() {
    const roleType = document.getElementById('empRoleType').value;
    const rateLbl = document.getElementById('empBaseRateLabel');
    const unitsLbl = document.getElementById('empWorkUnitsLabel');
    const rateInput = document.getElementById('empBaseRate');

    if (roleType === 'سائق') {
        rateLbl.innerText = 'أجر الرحلة الواحدة (درهم) *';
        unitsLbl.innerText = 'عدد الرحلات المستحقة *';
        if (!document.getElementById('empEditId').value) rateInput.value = 2000;
    } else {
        rateLbl.innerText = 'المرتب الشهري الأساسي (درهم) *';
        unitsLbl.innerText = 'عدد الأشهر المستحقة *';
        if (!document.getElementById('empEditId').value) rateInput.value = 3000;
    }
}

function handleSaveEmployee(e) {
    e.preventDefault();
    if (!canModifyFinancialsOrAccounts()) { alert('غير مصرح لك بالتعديل في الحسابات والرواتب!'); return; }
    if (!db.employees) db.employees = [];
    const editId = document.getElementById('empEditId').value;
    const name = document.getElementById('empName').value.trim();
    const roleType = document.getElementById('empRoleType').value;
    const baseRate = parseFloat(document.getElementById('empBaseRate').value) || 0;
    const workUnits = parseFloat(document.getElementById('empWorkUnits').value) || 0;
    const nowStr = getFormattedDateTime();
    const author = getCurrentUserName();

    if (editId) {
        const idx = db.employees.findIndex(x => x.id === editId);
        if (idx !== -1) {
            let emp = db.employees[idx];
            emp.name = name;
            emp.roleType = roleType;
            emp.baseRate = baseRate;
            emp.workUnits = workUnits;
            if (!emp.auditLog) emp.auditLog = [{ action: 'إنشاء السجل', user: emp.createdBy || author, time: emp.createdAt || nowStr }];
            emp.auditLog.push({ action: 'تعديل بيانات الموظف/السائق', user: author, time: nowStr });
        }
        alert('تم تحديث بيانات الموظف / السائق بنجاح!');
        resetEmployeeForm();
    } else {
        const newEmp = {
            id: 'emp_' + Date.now(),
            name: name,
            roleType: roleType,
            baseRate: baseRate,
            workUnits: workUnits,
            advances: 0,
            branch: currentUser ? (currentUser.branch || 'فرع عجمان') : 'فرع عجمان',
            createdBy: author,
            createdAt: nowStr,
            auditLog: [{ action: 'إضافة موظف/سائق', user: author, time: nowStr }]
        };
        db.employees.unshift(newEmp);
        alert('تم إضافة الموظف / السائق بنجاح!');
        resetEmployeeForm();
    }
    saveDB();
    refreshUI();
}

function editEmployee(id) {
    if (!canModifyFinancialsOrAccounts()) { alert('غير مصرح لك بالتعديل في الحسابات والرواتب!'); return; }
    const emp = (db.employees || []).find(x => x.id === id);
    if (!emp) return;
    document.getElementById('empEditId').value = emp.id;
    document.getElementById('empName').value = emp.name;
    document.getElementById('empRoleType').value = emp.roleType;
    onEmpRoleTypeChange();
    document.getElementById('empBaseRate').value = emp.baseRate;
    document.getElementById('empWorkUnits').value = emp.workUnits;

    document.getElementById('empFormTitle').innerText = `تعديل بيانات: ${emp.name}`;
    document.getElementById('empSubmitBtn').innerText = 'حفظ التعديلات';
    document.getElementById('cancelEditEmpBtn').classList.remove('hidden');

    document.getElementById('empEditAuditBox').classList.remove('hidden');
    renderAuditLogIntoBox(emp.auditLog, emp.createdBy, emp.createdAt, 'empEditAuditList');
}

function resetEmployeeForm() {
    document.getElementById('employeeForm').reset();
    document.getElementById('empEditId').value = '';
    onEmpRoleTypeChange();
    document.getElementById('empFormTitle').innerText = 'إضافة موظف أو سائق جديد';
    document.getElementById('empSubmitBtn').innerText = 'حفظ بيانات الموظف / السائق';
    document.getElementById('cancelEditEmpBtn').classList.add('hidden');
    document.getElementById('empEditAuditBox').classList.add('hidden');
}

function deleteEmployee(idx) {
    if (!canModifyFinancialsOrAccounts()) { alert('غير مصرح لك بالحذف!'); return; }
    db.employees.splice(idx, 1);
    saveDB();
    refreshUI();
}

function populateAdvanceEmployeesDropdown() {
    const sel = document.getElementById('advEmpSelect');
    if (!sel) return;
    const currentVal = sel.value;
    sel.innerHTML = '<option value="">-- اختر الموظف أو السائق --</option>';
    const list = getFilteredData(db.employees || []);
    list.forEach(emp => {
        const opt = document.createElement('option');
        opt.value = emp.id;
        opt.textContent = `${emp.name} (${emp.roleType})`;
        sel.appendChild(opt);
    });
    if (currentVal) sel.value = currentVal;
}

function handleSaveAdvance(e) {
    e.preventDefault();
    if (!canModifyFinancialsOrAccounts()) { alert('غير مصرح لك بإصدار السلف!'); return; }
    const empId = document.getElementById('advEmpSelect').value;
    const amount = parseFloat(document.getElementById('advAmount').value) || 0;
    const date = document.getElementById('advDate').value || new Date().toISOString().split('T')[0];
    const note = document.getElementById('advNote').value.trim();

    if (!empId || amount <= 0) {
        alert('يرجى اختيار الموظف/السائق وإدخال مبلغ سلفة صحيح!');
        return;
    }

    const idx = (db.employees || []).findIndex(x => x.id === empId);
    if (idx === -1) return;

    const emp = db.employees[idx];
    emp.advances = (emp.advances || 0) + amount;

    const nowStr = getFormattedDateTime();
    const author = getCurrentUserName();
    if (!emp.auditLog) emp.auditLog = [];
    emp.auditLog.push({ action: `صرف سلفة بقيمة ${amount} AED`, user: author, time: nowStr });

    const voucher = {
        id: Date.now().toString(),
        type: 'صرف',
        date: date,
        amount: amount,
        receiver: emp.name,
        desc: `سند سلفة (${emp.roleType}) ${note ? '- ' + note : ''}`,
        user: author,
        createdBy: author,
        branch: emp.branch || (currentUser ? currentUser.branch : 'فرع عجمان')
    };
    db.vouchers.unshift(voucher);

    saveDB();
    document.getElementById('advanceForm').reset();
    document.getElementById('advDate').value = new Date().toISOString().split('T')[0];
    refreshUI();
    alert(`تم إصدار سند سلفة بقيمة ${amount} AED باسم (${emp.name}) وتم خصمها من حسابه تلقائياً!`);
}

function handleCashReceiptForEmployee(empId) {
    if (!canModifyFinancialsOrAccounts()) { alert('غير مصرح لك بصرف الرواتب!'); return; }
    const idx = (db.employees || []).findIndex(x => x.id === empId);
    if (idx === -1) return;

    const emp = db.employees[idx];
    const gross = (emp.baseRate || 0) * (emp.workUnits || 0);
    const advances = emp.advances || 0;
    const netPayable = gross - advances;

    if (netPayable <= 0) {
        alert(`لا يوجد رصيد موجب مستحق للصرف لـ (${emp.name}). الصافي الحالي: ${netPayable} AED`);
        return;
    }

    if (!confirm(`تأكيد استلام نقدي:\nسيتم تسجيل سند صرف رسمي بقيمة (${netPayable} AED) باسم (${emp.name}) وتصفير رصيد المستحقات والسلفيات. هل تريد المتابعة؟`)) {
        return;
    }

    const nowStr = getFormattedDateTime();
    const todayStr = new Date().toISOString().split('T')[0];
    const author = getCurrentUserName();

    const voucher = {
        id: Date.now().toString(),
        type: 'صرف',
        date: todayStr,
        amount: netPayable,
        receiver: emp.name,
        desc: emp.roleType === 'سائق'
            ? `استلام نقدي مستحقات رحلات السائق (${emp.workUnits} رحلات بعد خصم سلف ${advances} AED)`
            : `استلام نقدي راتب شهري للموظف (${emp.workUnits} شهر بعد خصم سلف ${advances} AED)`,
        user: author,
        createdBy: author,
        branch: emp.branch || (currentUser ? currentUser.branch : 'فرع عجمان')
    };
    db.vouchers.unshift(voucher);

    emp.workUnits = 0;
    emp.advances = 0;
    if (!emp.auditLog) emp.auditLog = [];
    emp.auditLog.push({ action: `استلام نقدي وتسجيل سند صرف بقيمة ${netPayable} AED`, user: author, time: nowStr });

    saveDB();
    refreshUI();
    alert(`تم تسجيل سند صرف رسمي باسم (${emp.name}) بمبلغ ${netPayable} AED وتصفية حسابه بنجاح!`);
}

function renderEmployeesSalaryTable() {
    const tbody = document.querySelector('#employeesSalaryTable tbody');
    if (!tbody) return;
    tbody.innerHTML = '';

    const list = getFilteredData(db.employees || []);
    list.forEach(emp => {
        const realIdx = db.employees.findIndex(x => x.id === emp.id);
        const gross = (emp.baseRate || 0) * (emp.workUnits || 0);
        const advances = emp.advances || 0;
        const net = gross - advances;

        const roleBadge = emp.roleType === 'سائق'
            ? `<span class="bg-amber-950 text-amber-300 px-2 py-0.5 rounded text-xs font-bold">🚌 سائق (بالرحلة)</span>`
            : `<span class="bg-indigo-950 text-indigo-300 px-2 py-0.5 rounded text-xs font-bold">💼 موظف (شهري)</span>`;

        const unitText = emp.roleType === 'سائق' ? `${emp.workUnits} رحلة` : `${emp.workUnits} شهر`;

        tbody.insertRow().innerHTML = `
                    <td><strong>${emp.name}</strong></td>
                    <td>${roleBadge}</td>
                    <td>${emp.baseRate} AED</td>
                    <td class="font-bold text-indigo-300">${unitText}</td>
                    <td class="font-bold text-zinc-200">${gross} AED</td>
                    <td class="font-bold text-red-400">-${advances} AED</td>
                    <td class="font-black ${net >= 0 ? 'text-emerald-400' : 'text-red-500'}">${net} AED</td>
                    <td><span class="bg-zinc-800 text-zinc-300 px-2 py-0.5 rounded text-xs">${emp.branch || 'فرع عجمان'}</span></td>
                    <td class="space-x-1 space-x-reverse">
                        <button onclick="handleCashReceiptForEmployee('${emp.id}')" class="bg-emerald-600 hover:bg-emerald-500 text-white px-2.5 py-1 rounded text-xs font-bold shadow">
                            <i class="fa-solid fa-money-bill-wave ml-1"></i> استلام نقدي
                        </button>
                        <button onclick="editEmployee('${emp.id}')" class="bg-amber-600 text-black px-2 py-1 rounded text-xs font-bold"><i class="fa-solid fa-pen"></i></button>
                        <button onclick="deleteEmployee(${realIdx})" class="bg-red-900 text-white px-2 py-1 rounded text-xs"><i class="fa-solid fa-trash"></i></button>
                    </td>
                `;
    });
}

// ================= حسابات السائقين =================
function buildDriverItemsRows(existingItems = null) {
    const container = document.getElementById('driverItemsRowsContainer');
    if (!container) return;
    container.innerHTML = '';
    standardDriverItems.forEach((desc, idx) => {
        let rohaVal = 0;
        let rajahVal = 0;
        let noteVal = '';
        if (existingItems && existingItems[idx]) {
            rohaVal = existingItems[idx].roha || 0;
            rajahVal = existingItems[idx].rajah || 0;
            noteVal = existingItems[idx].note || '';
        }
        const tr = document.createElement('tr');
        tr.className = "border-b border-zinc-800/60";
        tr.innerHTML = `
                    <td class="p-2 font-bold text-zinc-200 driver-item-desc">${desc}</td>
                    <td class="p-2"><input type="number" step="any" value="${rohaVal}" class="drv-roha w-full bg-darkbg border border-zinc-700 rounded p-1.5 text-xs text-center text-zinc-200" oninput="calculateDriverNet()"></td>
                    <td class="p-2"><input type="number" step="any" value="${rajahVal}" class="drv-rajah w-full bg-darkbg border border-zinc-700 rounded p-1.5 text-xs text-center text-zinc-200" oninput="calculateDriverNet()"></td>
                    <td class="p-2"><input type="text" value="${noteVal}" placeholder="ملاحظات..." class="drv-note w-full bg-darkbg border border-zinc-700 rounded p-1.5 text-xs text-zinc-200"></td>
                `;
        container.appendChild(tr);
    });
    calculateDriverNet();
}

function calculateDriverNet() {
    let totalRoha = 0;
    let totalRajah = 0;
    const rows = document.querySelectorAll('#driverItemsRowsContainer tr');
    rows.forEach(tr => {
        const roha = parseFloat(tr.querySelector('.drv-roha').value) || 0;
        const rajah = parseFloat(tr.querySelector('.drv-rajah').value) || 0;
        totalRoha += roha;
        totalRajah += rajah;
    });

    const formTotalRohaEl = document.getElementById('formTotalRoha');
    const formTotalRajahEl = document.getElementById('formTotalRajah');
    if (formTotalRohaEl) formTotalRohaEl.innerText = totalRoha;
    if (formTotalRajahEl) formTotalRajahEl.innerText = totalRajah;

    const tripDue = parseFloat(document.getElementById('drvTripDue').value) || 0;
    const remaining = parseFloat(document.getElementById('drvRemaining').value) || 0;
    let net = tripDue - remaining;
    document.getElementById('drvNetDue').value = `${net} AED`;
}

function handleSaveDriverAccount(e) {
    e.preventDefault();
    if (!canModifyFinancialsOrAccounts()) { alert('عذراً، التعديل في الحسابات مسموح فقط لمحمود، المدير العام، أو المحاسب!'); return; }
    const editId = document.getElementById('driverEditId').value;
    const nowStr = getFormattedDateTime();
    const author = getCurrentUserName();

    let items = [];
    let totalDriverExpenses = 0;
    const rows = document.querySelectorAll('#driverItemsRowsContainer tr');
    rows.forEach(tr => {
        const roha = parseFloat(tr.querySelector('.drv-roha').value) || 0;
        const rajah = parseFloat(tr.querySelector('.drv-rajah').value) || 0;
        totalDriverExpenses += (roha + rajah);
        items.push({
            desc: tr.querySelector('.driver-item-desc').innerText,
            roha: roha,
            rajah: rajah,
            note: tr.querySelector('.drv-note').value || '-'
        });
    });

    const tripDue = parseFloat(document.getElementById('drvTripDue').value) || 0;
    const remaining = parseFloat(document.getElementById('drvRemaining').value) || 0;
    const driverName = document.getElementById('drvName').value;
    const busNo = document.getElementById('drvBusNo').value;
    const date = document.getElementById('drvDate').value;

    if (editId) {
        const idx = db.drivers.findIndex(d => d.id === editId);
        if (idx !== -1) {
            let rec = db.drivers[idx];
            rec.date = date;
            rec.busNo = busNo;
            rec.driverName = driverName;
            rec.items = items;
            rec.totalExpenses = totalDriverExpenses;
            rec.tripDue = tripDue;
            rec.remaining = remaining;
            rec.netDue = tripDue - remaining;
            if (!rec.auditLog) rec.auditLog = [{ action: 'إنشاء', user: rec.createdBy || author, time: rec.createdAt || nowStr }];
            rec.auditLog.push({ action: 'تعديل حساب السائق', user: author, time: nowStr });
        }
        alert('تم تحديث حساب السائق وترحيل المصروفات للصندوق بنجاح!');
        resetDriverForm();
    } else {
        const record = {
            id: 'drv_' + Date.now(),
            date: date,
            busNo: busNo,
            driverName: driverName,
            items: items,
            totalExpenses: totalDriverExpenses,
            tripDue: tripDue,
            remaining: remaining,
            netDue: tripDue - remaining,
            branch: currentUser.branch || 'فرع عجمان',
            createdBy: author,
            createdAt: nowStr,
            auditLog: [{ action: 'إنشاء حساب السائق', user: author, time: nowStr }]
        };
        db.drivers.unshift(record);
        alert('تم حفظ وتسجيل حساب السائق وترحيل مصروفات الرحلة تلقائياً إلى الصندوق المالي!');
        document.getElementById('driverForm').reset();
        document.getElementById('drvDate').value = new Date().toISOString().split('T')[0];
        buildDriverItemsRows();
    }
    saveDB();
    refreshUI();
}

function renderDriversTable() {
    const tbody = document.querySelector('#driversTable tbody');
    if (!tbody) return;
    tbody.innerHTML = '';
    let filteredDrivers = getFilteredData(db.drivers);
    filteredDrivers.sort((a, b) => b.id.localeCompare(a.id));

    filteredDrivers.forEach((d, idx) => {
        const realIdx = db.drivers.findIndex(x => x.id === d.id);
        tbody.insertRow().innerHTML = `
                    <td><strong>#${filteredDrivers.length - idx}</strong></td>
                    <td><strong class="text-gold">${d.date}</strong></td>
                    <td>${d.busNo}</td>
                    <td><strong>${d.driverName}</strong></td>
                    <td class="text-red-400 font-bold">${d.totalExpenses || 0} AED</td>
                    <td class="text-emerald-400 font-bold">${d.netDue} AED</td>
                    <td class="space-x-1 space-x-reverse">
                        <button onclick="previewDriverAccount('${d.id}')" class="bg-red-600 text-white px-2 py-1 rounded text-xs font-bold"><i class="fa-solid fa-file-pdf"></i> معاينة وطباعة</button>
                        <button onclick="editDriverAccount('${d.id}')" class="bg-amber-600 text-black px-2 py-1 rounded text-xs font-bold"><i class="fa-solid fa-pen"></i></button>
                        <button onclick="deleteDriverAccount(${realIdx})" class="bg-red-900 text-white px-2 py-1 rounded text-xs"><i class="fa-solid fa-trash"></i></button>
                    </td>
                `;
    });
}

function renderFinancialLog() {
    const tbody = document.querySelector('#expensesLogTable tbody');
    if (!tbody) return;
    tbody.innerHTML = '';

    const filteredDrivers = getFilteredData(db.drivers);
    filteredDrivers.forEach(d => {
        d.items.forEach(it => {
            let itemTotal = (it.roha || 0) + (it.rajah || 0);
            if (itemTotal > 0) {
                tbody.insertRow().innerHTML = `
                            <td><span class="bg-amber-950 text-amber-300 px-2 py-0.5 rounded text-xs font-bold">رحلة سائق (${d.driverName} - ${it.desc})</span></td>
                            <td>${d.date}</td>
                            <td>باص: ${d.busNo} | ملاحظات: ${it.note} (الروحة: ${it.roha}, الرجعة: ${it.rajah})</td>
                            <td class="text-red-400 font-bold">${itemTotal} AED</td>
                            <td>${d.branch}</td>
                        `;
            }
        });
    });
}

function previewDriverAccount(id) {
    const d = db.drivers.find(x => x.id === id);
    if (!d) return;
    document.getElementById('prDriverBus').innerText = d.busNo;
    document.getElementById('prDriverName').innerText = d.driverName;
    document.getElementById('prDriverDate').innerText = d.date;
    document.getElementById('prDriverTotalExp').innerText = `${d.totalExpenses || 0} AED`;
    document.getElementById('prDriverTripDue').innerText = `${d.tripDue} AED`;
    document.getElementById('prDriverRemaining').innerText = `${d.remaining} AED`;
    document.getElementById('prDriverNetDue').innerText = `${d.netDue} AED`;

    let sumRoha = 0;
    let sumRajah = 0;
    const tbody = document.getElementById('prDriverItemsTableBody');
    tbody.innerHTML = '';
    d.items.forEach(it => {
        sumRoha += (it.roha || 0);
        sumRajah += (it.rajah || 0);
        tbody.insertRow().innerHTML = `
                    <td class="border border-slate-300 p-2 font-bold">${it.desc}</td>
                    <td class="border border-slate-300 p-2 text-center">${it.roha}</td>
                    <td class="border border-slate-300 p-2 text-center">${it.rajah}</td>
                    <td class="border border-slate-300 p-2 text-xs">${it.note}</td>
                `;
    });

    const prTotalRohaEl = document.getElementById('prTotalRoha');
    const prTotalRajahEl = document.getElementById('prTotalRajah');
    if (prTotalRohaEl) prTotalRohaEl.innerText = sumRoha;
    if (prTotalRajahEl) prTotalRajahEl.innerText = sumRajah;

    document.getElementById('driverAccountModal').classList.remove('hidden');
}

function editDriverAccount(id) {
    if (!canModifyFinancialsOrAccounts()) { alert('غير مصرح لك بالتعديل في الحسابات!'); return; }
    const d = db.drivers.find(x => x.id === id);
    if (!d) return;
    document.getElementById('driverEditId').value = d.id;
    document.getElementById('drvBusNo').value = d.busNo;
    document.getElementById('drvName').value = d.driverName;
    document.getElementById('drvDate').value = d.date;
    document.getElementById('drvTripDue').value = d.tripDue;
    document.getElementById('drvRemaining').value = d.remaining;
    buildDriverItemsRows(d.items);
    calculateDriverNet();

    document.getElementById('drvSubmitBtn').innerText = 'حفظ تعديلات حساب السائق';
    document.getElementById('cancelEditDriverBtn').classList.remove('hidden');

    document.getElementById('driverEditAuditBox').classList.remove('hidden');
    renderAuditLogIntoBox(d.auditLog, d.createdBy, d.createdAt, 'driverEditAuditList');

    switchTab('drivers');
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function resetDriverForm() {
    document.getElementById('driverForm').reset();
    document.getElementById('driverEditId').value = '';
    document.getElementById('drvDate').value = new Date().toISOString().split('T')[0];
    buildDriverItemsRows();
    document.getElementById('drvSubmitBtn').innerText = 'حفظ وتصديق حساب السائق وترحيل المصروفات للصندوق';
    document.getElementById('cancelEditDriverBtn').classList.add('hidden');
    document.getElementById('driverEditAuditBox').classList.add('hidden');
}

function deleteDriverAccount(idx) {
    if (!canModifyFinancialsOrAccounts()) { alert('غير مصرح لك بالحذف!'); return; }
    db.drivers.splice(idx, 1);
    saveDB();
    refreshUI();
}

// ================= إدارة وتسجيل الباصات (رقم اللوحة، اللون، السائق الموكل من الرواتب والموظفين) =================
function onBusColorSelectChange() {
    const sel = document.getElementById('busColorSelect');
    const inp = document.getElementById('busColor');
    if (!sel || !inp) return;
    if (sel.value === 'custom') {
        inp.value = '';
        inp.focus();
    } else {
        inp.value = sel.value;
    }
}

function populateBusDriversDropdown() {
    const sel = document.getElementById('busDriverSelect');
    if (!sel) return;
    const currentVal = sel.value;
    sel.innerHTML = '<option value="">-- اختر السائق الموكل (من قسم الرواتب والموظفين) --</option>';

    const allEmployees = db.employees || [];
    const driversOnly = allEmployees.filter(emp => emp.roleType === 'سائق');
    const otherEmployees = allEmployees.filter(emp => emp.roleType !== 'سائق');

    if (driversOnly.length > 0) {
        const grpDrivers = document.createElement('optgroup');
        grpDrivers.label = '🚌 السائقون المسجلون في الرواتب والموظفين';
        driversOnly.forEach(drv => {
            const opt = document.createElement('option');
            opt.value = drv.id;
            opt.textContent = `${drv.name} (${drv.branch || 'فرع عجمان'})`;
            grpDrivers.appendChild(opt);
        });
        sel.appendChild(grpDrivers);
    }

    if (otherEmployees.length > 0) {
        const grpOthers = document.createElement('optgroup');
        grpOthers.label = '💼 بقية الموظفين (اختياري)';
        otherEmployees.forEach(emp => {
            const opt = document.createElement('option');
            opt.value = emp.id;
            opt.textContent = `${emp.name} - ${emp.roleType}`;
            grpOthers.appendChild(opt);
        });
        sel.appendChild(grpOthers);
    }

    if (currentVal) sel.value = currentVal;
}

function handleSaveBus(e) {
    e.preventDefault();
    if (!db.buses) db.buses = [];
    const editId = document.getElementById('busEditId').value;
    const plateNo = document.getElementById('busPlateNo').value.trim();
    const color = document.getElementById('busColor').value.trim();
    const driverSelect = document.getElementById('busDriverSelect');
    const driverId = driverSelect.value;

    if (!plateNo || !color || !driverId) {
        alert('يرجى إدخال رقم اللوحة واللون واختيار السائق الموكل من القائمة!');
        return;
    }

    const empObj = (db.employees || []).find(x => String(x.id) === String(driverId));
    const driverName = empObj ? empObj.name : (driverSelect.options[driverSelect.selectedIndex]?.text || 'غير محدد');

    const nowStr = getFormattedDateTime();
    const author = getCurrentUserName();

    if (editId) {
        const idx = db.buses.findIndex(b => String(b.id) === String(editId));
        if (idx !== -1) {
            let bus = db.buses[idx];
            bus.plateNo = plateNo;
            bus.color = color;
            bus.driverId = driverId;
            bus.driverName = driverName;
            if (!bus.auditLog) bus.auditLog = [{ action: 'تسجيل الباص', user: bus.createdBy || author, time: bus.createdAt || nowStr }];
            bus.auditLog.push({ action: `تعديل بيانات الباص (لوحة: ${plateNo} | السائق: ${driverName})`, user: author, time: nowStr });

            // تحديث بيانات الباص تلقائياً في الرحلات المرتبطة به
            (db.trips || []).forEach(tr => {
                if (String(tr.busId) === String(bus.id)) {
                    tr.busInfo = `لوحة: ${plateNo} | اللون: ${color} | السائق: ${driverName}`;
                }
            });
        }
        alert('تم تحديث بيانات الباص والرحلات المرتبطة به بنجاح!');
        resetBusForm();
    } else {
        const newBus = {
            id: 'bus_' + Date.now(),
            plateNo: plateNo,
            color: color,
            driverId: driverId,
            driverName: driverName,
            branch: currentUser ? (currentUser.branch || 'فرع عجمان') : 'فرع عجمان',
            createdBy: author,
            createdAt: nowStr,
            auditLog: [{ action: `تسجيل باص جديد (لوحة: ${plateNo} | اللون: ${color} | السائق: ${driverName})`, user: author, time: nowStr }]
        };
        db.buses.unshift(newBus);
        alert(`تم تسجيل الباص (${plateNo}) وتوكيل السائق (${driverName}) بنجاح!`);
        resetBusForm();
    }

    saveDB();
    refreshUI();
}

function editBus(id) {
    const bus = (db.buses || []).find(b => String(b.id) === String(id));
    if (!bus) return;
    document.getElementById('busEditId').value = bus.id;
    document.getElementById('busPlateNo').value = bus.plateNo || '';
    document.getElementById('busColor').value = bus.color || '';

    const colorSel = document.getElementById('busColorSelect');
    const presetColors = ['أبيض', 'ذهبي', 'فضي', 'أسود', 'أزرق', 'أحمر'];
    colorSel.value = presetColors.includes(bus.color) ? bus.color : 'custom';

    populateBusDriversDropdown();
    document.getElementById('busDriverSelect').value = bus.driverId || '';

    document.getElementById('busFormTitle').innerText = `تعديل بيانات الباص (${bus.plateNo})`;
    document.getElementById('busSubmitBtn').innerHTML = '<i class="fa-solid fa-check ml-1"></i> حفظ تعديلات الباص';
    document.getElementById('cancelEditBusBtn').classList.remove('hidden');

    document.getElementById('busEditAuditBox').classList.remove('hidden');
    renderAuditLogIntoBox(bus.auditLog, bus.createdBy, bus.createdAt, 'busEditAuditList');
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function resetBusForm() {
    document.getElementById('busForm').reset();
    document.getElementById('busEditId').value = '';
    document.getElementById('busColorSelect').value = 'أبيض';
    document.getElementById('busColor').value = 'أبيض';
    document.getElementById('busFormTitle').innerText = 'تسجيل باص جديد في الأسطول وتعيين السائق الموكل';
    document.getElementById('busSubmitBtn').innerHTML = '<i class="fa-solid fa-plus ml-1"></i> حفظ وتسجيل الباص';
    document.getElementById('cancelEditBusBtn').classList.add('hidden');
    document.getElementById('busEditAuditBox').classList.add('hidden');
}

function deleteBus(idx) {
    if (!isMahmoudOrGeneralManager()) {
        alert('عذراً، حذف الباص متاح للمدير العام أو محمود فقط!');
        return;
    }
    db.buses.splice(idx, 1);
    saveDB();
    refreshUI();
}

function renderBusesTable() {
    const tbody = document.querySelector('#busesTable tbody');
    if (!tbody) return;
    tbody.innerHTML = '';

    const busesList = [...(db.buses || [])];
    if (busesList.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" class="text-center text-zinc-500 py-5">لا توجد باصات مسجلة حالياً. قم بإضافة باص جديد من النموذج أعلاه.</td></tr>`;
        return;
    }

    busesList.forEach((bus, idx) => {
        const realIdx = db.buses.findIndex(x => String(x.id) === String(bus.id));
        const empObj = (db.employees || []).find(e => String(e.id) === String(bus.driverId));
        const driverDisplayName = empObj ? empObj.name : (bus.driverName || 'غير محدد');
        const linkedTripsCount = (db.trips || []).filter(t => String(t.busId) === String(bus.id)).length;

        tbody.insertRow().innerHTML = `
                    <td><strong>#${busesList.length - idx}</strong></td>
                    <td><span class="bg-amber-950/70 border border-gold/40 text-gold px-2.5 py-1 rounded-lg font-black text-xs">${bus.plateNo}</span></td>
                    <td><span class="bg-zinc-800 text-zinc-200 px-2.5 py-1 rounded-lg text-xs font-bold">${bus.color}</span></td>
                    <td><strong class="text-emerald-400"><i class="fa-solid fa-id-card ml-1"></i>${driverDisplayName}</strong></td>
                    <td><span class="bg-indigo-950 text-indigo-300 px-2.5 py-1 rounded-full text-xs font-bold">${linkedTripsCount} رحلات</span></td>
                    <td><span class="bg-zinc-800 text-zinc-300 px-2 py-0.5 rounded text-xs">${bus.branch || 'فرع عجمان'}</span></td>
                    <td class="space-x-1 space-x-reverse whitespace-nowrap">
                        <button onclick="quickLinkBusToTrip('${bus.id}')" class="bg-indigo-600 hover:bg-indigo-500 text-white px-2.5 py-1 rounded text-xs font-bold" title="ربط الباص برحلة جديدة"><i class="fa-solid fa-link ml-1"></i> ربط برحلة</button>
                        <button onclick="editBus('${bus.id}')" class="bg-amber-600 text-black px-2 py-1 rounded text-xs font-bold"><i class="fa-solid fa-pen"></i> تعديل</button>
                        <button onclick="deleteBus(${realIdx})" class="bg-red-900 text-white px-2 py-1 rounded text-xs"><i class="fa-solid fa-trash"></i></button>
                    </td>
                `;
    });
}

function populateTripBusesDropdown() {
    const sel = document.getElementById('tripBusSelect');
    if (!sel) return;
    const currentVal = sel.value;
    sel.innerHTML = '<option value="">-- اختر من الباصات المسجلة (اختياري) --</option>';

    (db.buses || []).forEach(bus => {
        const empObj = (db.employees || []).find(e => String(e.id) === String(bus.driverId));
        const driverName = empObj ? empObj.name : (bus.driverName || 'غير محدد');
        const opt = document.createElement('option');
        opt.value = bus.id;
        opt.textContent = `لوحة: ${bus.plateNo} | اللون: ${bus.color} | السائق: ${driverName}`;
        sel.appendChild(opt);
    });

    if (currentVal) sel.value = currentVal;
}

function onBusSelectedForTrip() {
    const busId = document.getElementById('tripBusSelect').value;
    const busInfoInp = document.getElementById('tripBusInfo');
    if (!busId || !busInfoInp) return;

    const bus = (db.buses || []).find(b => String(b.id) === String(busId));
    if (bus) {
        const empObj = (db.employees || []).find(e => String(e.id) === String(bus.driverId));
        const driverName = empObj ? empObj.name : (bus.driverName || 'غير محدد');
        busInfoInp.value = `لوحة: ${bus.plateNo} | اللون: ${bus.color} | السائق: ${driverName}`;
    }
}

function quickLinkBusToTrip(busId) {
    switchTab('trips');
    resetTripForm();
    populateTripBusesDropdown();
    const sel = document.getElementById('tripBusSelect');
    if (sel) {
        sel.value = busId;
        onBusSelectedForTrip();
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

// ================= إدارة الرحلات (مقيدة لمحمود والمدير العام فقط) =================
function handleSaveTrip(e) {
    e.preventDefault();
    if (!isMahmoudOrGeneralManager()) {
        alert('عذراً، إنشاء أو تعديل الرحلة وتغيير حالتها متاح فقط للمستخدم محمود وللمدير العام!');
        return;
    }
    const editId = document.getElementById('tripEditId').value;
    const tripDate = document.getElementById('tripDate').value;
    const tripRoute = document.getElementById('tripRoute').value;
    const tripBusId = document.getElementById('tripBusSelect') ? document.getElementById('tripBusSelect').value : '';
    const tripBusInfo = document.getElementById('tripBusInfo').value;
    const tripStatus = document.getElementById('tripStatus').value;

    if (editId) {
        const idx = db.trips.findIndex(t => t.id === editId);
        if (idx !== -1) {
            db.trips[idx].date = tripDate || '-';
            db.trips[idx].route = tripRoute;
            db.trips[idx].busId = tripBusId || '';
            db.trips[idx].busInfo = tripBusInfo;
            db.trips[idx].status = tripStatus;
            alert('تم تعديل بيانات الرحلة بنجاح!');
        }
    } else {
        const newTrip = {
            id: 'trip_' + Date.now(),
            date: tripDate || '-',
            route: tripRoute,
            busId: tripBusId || '',
            busInfo: tripBusInfo,
            status: tripStatus || 'مجدولة',
            branch: currentUser.branch || 'فرع عجمان',
            createdBy: getCurrentUserName()
        };
        db.trips.unshift(newTrip);
        alert('تم إنشاء الرحلة وربط الباص بنجاح!');
    }
    saveDB();
    resetTripForm();
    refreshUI();
}

function editTrip(id) {
    if (!isMahmoudOrGeneralManager()) {
        alert('عذراً، تعديل الرحلة وتغيير حالتها متاح فقط للمستخدم محمود وللمدير العام!');
        return;
    }
    const trip = db.trips.find(t => t.id === id);
    if (!trip) return;
    document.getElementById('tripEditId').value = trip.id;
    document.getElementById('tripDate').value = trip.date !== '-' ? trip.date : '';
    document.getElementById('tripRoute').value = trip.route;
    populateTripBusesDropdown();
    if (document.getElementById('tripBusSelect')) {
        document.getElementById('tripBusSelect').value = trip.busId || '';
    }
    document.getElementById('tripBusInfo').value = trip.busInfo;
    document.getElementById('tripStatus').value = trip.status || 'مجدولة';

    document.getElementById('tripFormTitle').innerText = 'تعديل بيانات الرحلة';
    document.getElementById('tripSubmitBtn').innerText = 'حفظ تعديلات الرحلة';
    document.getElementById('cancelEditTripBtn').classList.remove('hidden');
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function markTripDeparted(id) {
    if (!isMahmoudOrGeneralManager()) {
        alert('عذراً، تغيير حالة الرحلة متاح فقط للمستخدم محمود وللمدير العام!');
        return;
    }
    const idx = db.trips.findIndex(t => t.id === id);
    if (idx !== -1) {
        db.trips[idx].status = 'غادرت الرحلة';
        saveDB();
        refreshUI();
        alert('تم تحديث حالة الرحلة إلى: غادرت الرحلة وتم نقل عرض تذاكرها وفواتيرها إلى قسم الإدارة المالية.');
    }
}

function resetTripForm() {
    document.getElementById('tripForm').reset();
    document.getElementById('tripEditId').value = '';
    if (document.getElementById('tripBusSelect')) document.getElementById('tripBusSelect').value = '';
    document.getElementById('tripFormTitle').innerText = 'إنشاء / تعديل رحلة';
    document.getElementById('tripSubmitBtn').innerText = 'إنشاء الرحلة';
    document.getElementById('cancelEditTripBtn').classList.add('hidden');
}

function renderTripsTable() {
    const tbody = document.querySelector('#tripsTable tbody');
    if (!tbody) return;
    tbody.innerHTML = '';

    let tripsList = [...db.trips];
    tripsList.sort((a, b) => b.id.localeCompare(a.id));
    const allowTripModify = isMahmoudOrGeneralManager();
    const isFinOrAdmin = canModifyFinancialsOrAccounts();

    tripsList.forEach((trip, idx) => {
        const realIdx = db.trips.findIndex(x => x.id === trip.id);
        const linkedTickets = db.passengers.filter(p => p.tripId === trip.id).length;
        let statusBadge = '<span class="bg-amber-950 text-amber-300 px-2 py-1 rounded text-xs font-bold">مجدولة</span>';
        if (trip.status === 'غادرت الرحلة') {
            statusBadge = '<span class="bg-indigo-900 text-indigo-200 px-2 py-1 rounded text-xs font-bold"><i class="fa-solid fa-plane-departure ml-1"></i>غادرت الرحلة</span>';
        } else if (trip.status === 'مكتملة') {
            statusBadge = '<span class="bg-emerald-950 text-emerald-300 px-2 py-1 rounded text-xs font-bold">مكتملة</span>';
        } else if (trip.status === 'ملغاة') {
            statusBadge = '<span class="bg-red-950 text-red-300 px-2 py-1 rounded text-xs font-bold">ملغاة</span>';
        }

        // الرحلات التي غادرت: تُخفى تذاكرها وفواتيرها من هذا الجدول وتظهر في قسم الإدارة المالية للمدير العام والمحاسب ومحمود فقط
        const isDeparted = trip.status === 'غادرت الرحلة';
        let viewBtnHtml = '';
        if (!isDeparted) {
            viewBtnHtml = `<button onclick="openTripDetailsModal('${trip.id}', 'ops')" class="bg-sky-600 hover:bg-sky-500 text-white px-2.5 py-1 rounded text-xs font-bold"><i class="fa-solid fa-eye ml-1"></i> عرض الرحلة</button>`;
        } else if (isFinOrAdmin) {
            viewBtnHtml = `<button onclick="switchTab('financials'); openTripDetailsModal('${trip.id}', 'finance');" class="bg-indigo-700 hover:bg-indigo-600 text-white px-2.5 py-1 rounded text-xs font-bold" title="عرض في الإدارة المالية"><i class="fa-solid fa-calculator ml-1"></i> في الإدارة المالية</button>`;
        } else {
            viewBtnHtml = `<span class="text-[11px] text-zinc-500 px-2"><i class="fa-solid fa-lock ml-1"></i> مغادرة (الإدارة المالية)</span>`;
        }

        tbody.insertRow().innerHTML = `
                    <td><strong>#${tripsList.length - idx}</strong></td>
                    <td><strong class="text-gold">${trip.date}</strong></td>
                    <td>${trip.route}</td>
                    <td>${trip.busInfo}</td>
                    <td>${statusBadge}</td>
                    <td><span class="bg-indigo-950 text-indigo-300 px-2.5 py-1 rounded-full text-xs font-bold">${linkedTickets} تذاكر</span></td>
                    <td class="space-x-1 space-x-reverse whitespace-nowrap">
                        ${viewBtnHtml}
                        ${allowTripModify && trip.status !== 'غادرت الرحلة' ? `<button onclick="markTripDeparted('${trip.id}')" class="bg-indigo-600 text-white px-2 py-1 rounded text-xs font-bold hover:bg-indigo-500"><i class="fa-solid fa-bus"></i> غادرت الرحلة</button>` : ''}
                        ${allowTripModify ? `<button onclick="editTrip('${trip.id}')" class="bg-amber-600 text-black px-2 py-1 rounded text-xs font-bold"><i class="fa-solid fa-pen"></i> تعديل</button>` : ''}
                        <button onclick="openManifestForTrip('${trip.date}')" class="bg-emerald-600 text-white px-2 py-1 rounded text-xs font-bold"><i class="fa-solid fa-file-lines"></i> مانفيستو</button>
                        ${allowTripModify ? `<button onclick="deleteTrip(${realIdx})" class="bg-red-900 text-white px-2 py-1 rounded text-xs"><i class="fa-solid fa-trash"></i></button>` : ''}
                    </td>
                `;
    });
}

function populateTripsDropdown() {
    const passSel = document.getElementById('passTripSelect');
    const cargoSel = document.getElementById('cargoTripSelect');

    const currentPassVal = passSel ? passSel.value : '';
    const currentCargoVal = cargoSel ? cargoSel.value : '';

    if (passSel) passSel.innerHTML = '<option value="">-- اختر الرحلة أولاً --</option>';
    if (cargoSel) cargoSel.innerHTML = '<option value="">-- اختر الرحلة المرتبطة (اختياري) --</option>';

    let tripsList = [...db.trips];
    tripsList.sort((a, b) => b.id.localeCompare(a.id));

    const passEditId = document.getElementById('passEditId') ? document.getElementById('passEditId').value : '';
    const cargoEditId = document.getElementById('cargoEditId') ? document.getElementById('cargoEditId').value : '';
    const editingPassItem = passEditId ? db.passengers.find(x => String(x.id) === String(passEditId)) : null;
    const editingCargoItem = cargoEditId ? db.cargo.find(x => String(x.id) === String(cargoEditId)) : null;

    tripsList.forEach(trip => {
        const isDeparted = trip.status === 'غادرت الرحلة';
        const text = isDeparted
            ? `${trip.date !== '-' ? trip.date : 'بدون تاريخ'} (${trip.route}) - ${trip.busInfo} [غادرت الرحلة - الإضافة عبر الإدارة المالية فقط]`
            : `${trip.date !== '-' ? trip.date : 'بدون تاريخ'} (${trip.route}) - ${trip.busInfo} [${trip.status || 'مجدولة'}]`;

        const allowDepartedInSelect = (financeOverrideDepartedTripId && String(financeOverrideDepartedTripId) === String(trip.id)) ||
            (editingPassItem && String(editingPassItem.tripId) === String(trip.id)) ||
            (editingCargoItem && String(editingCargoItem.tripId) === String(trip.id));

        if (passSel) {
            const opt = document.createElement('option');
            opt.value = trip.id;
            opt.textContent = text;
            if (isDeparted && !allowDepartedInSelect) {
                opt.disabled = true;
            }
            passSel.appendChild(opt);
        }

        if (cargoSel) {
            const opt = document.createElement('option');
            opt.value = trip.id;
            opt.textContent = text;
            if (isDeparted && !allowDepartedInSelect) {
                opt.disabled = true;
            }
            cargoSel.appendChild(opt);
        }
    });

    if (passSel && currentPassVal) passSel.value = currentPassVal;
    if (cargoSel && currentCargoVal) cargoSel.value = currentCargoVal;
}

function onTripSelectedForTicket() {
    const tripId = document.getElementById('passTripSelect').value;
    const trip = db.trips.find(t => String(t.id) === String(tripId));
    if (trip && trip.date && trip.date !== '-') {
        document.getElementById('passDate').value = trip.date;
        updateReportingTimeAutomatically();
    }
}

function onTripSelectedForCargo() {
    // Keep the invoice receipt date independent from the selected trip date.
}

function findNextScheduledTripForDate(dateValue) {
    if (!dateValue) return null;
    return (db.trips || [])
        .filter(trip => trip.status !== 'غادرت الرحلة'
            && trip.date && trip.date !== '-'
            && trip.date >= dateValue)
        .sort((a, b) => a.date.localeCompare(b.date) || String(a.id).localeCompare(String(b.id)))[0] || null;
}

function onPassengerTripDateChanged() {
    const dateInput = document.getElementById('passDate');
    const trip = findNextScheduledTripForDate(dateInput.value);
    if (trip) {
        document.getElementById('passTripSelect').value = trip.id;
        dateInput.value = trip.date;
        updateReportingTimeAutomatically();
    } else {
        document.getElementById('passTripSelect').value = '';
    }
}

function onCargoReceiptDateChanged() {
    const trip = findNextScheduledTripForDate(document.getElementById('cargoDate').value);
    document.getElementById('cargoTripSelect').value = trip ? trip.id : '';
}

function openManifestForTrip(tripDate) {
    document.getElementById('manifestFilterDate').value = tripDate !== '-' ? tripDate : new Date().toISOString().split('T')[0];
    renderPassengerManifestTable();
    document.getElementById('manifestModal').classList.remove('hidden');
}

function deleteTrip(idx) {
    if (!isMahmoudOrGeneralManager()) {
        alert('عذراً، حذف الرحلة متاح فقط للمستخدم محمود وللمدير العام!');
        return;
    }
    db.trips.splice(idx, 1);
    saveDB();
    renderTripsTable();
    populateTripsDropdown();
}

// ================= دوال الطباعة وتصدير PDF وحفظ الصور (تنسيق A5 للفواتير والتذاكر / A4 أفقي للكشوفات والمانفيستو) =================
const A5_DOCUMENT_IDS = ['ticketCaptureArea', 'cargoCaptureArea', 'debtInvCaptureArea'];

function printDocumentA5() {
    const styleEl = document.getElementById('dynamicPrintPageStyle');
    if (styleEl) styleEl.innerHTML = '@page { size: A5 portrait; margin: 6mm; }';
    setTimeout(() => { window.print(); }, 100);
}

function printDocumentLandscape() {
    const styleEl = document.getElementById('dynamicPrintPageStyle');
    if (styleEl) styleEl.innerHTML = '@page { size: A4 landscape; margin: 8mm; }';
    setTimeout(() => { window.print(); }, 100);
}

function downloadCapturedImage(elementId, fileName) {
    const el = document.getElementById(elementId);
    if (!el) return;
    const isA5 = A5_DOCUMENT_IDS.includes(elementId);
    const prevMaxW = el.style.maxWidth;
    const prevW = el.style.width;
    if (isA5) {
        el.style.width = '148mm';
        el.style.maxWidth = '148mm';
    }
    el.classList.add('capturing-hide-executor');
    html2canvas(el, { scale: 3, useCORS: true, backgroundColor: '#ffffff' }).then(canvas => {
        el.classList.remove('capturing-hide-executor');
        if (isA5) {
            el.style.width = prevW;
            el.style.maxWidth = prevMaxW;
        }
        const link = document.createElement('a');
        link.download = `${fileName}.png`;
        link.href = canvas.toDataURL('image/png');
        link.click();
    });
}

function exportToPDF(elementId, fileName) {
    const el = document.getElementById(elementId);
    if (!el) return;
    const isA5 = A5_DOCUMENT_IDS.includes(elementId);
    const prevMaxW = el.style.maxWidth;
    const prevW = el.style.width;
    if (isA5) {
        el.style.width = '148mm';
        el.style.maxWidth = '148mm';
    }
    el.classList.add('capturing-hide-executor');
    html2canvas(el, { scale: 2.5, useCORS: true, backgroundColor: '#ffffff' }).then(canvas => {
        el.classList.remove('capturing-hide-executor');
        if (isA5) {
            el.style.width = prevW;
            el.style.maxWidth = prevMaxW;
        }
        const imgData = canvas.toDataURL('image/jpeg', 0.96);
        if (isA5) {
            const pdf = new jsPDF('p', 'mm', 'a5');
            const pdfWidth = pdf.internal.pageSize.getWidth();
            const pdfHeight = pdf.internal.pageSize.getHeight();
            const margin = 5;
            const usableW = pdfWidth - margin * 2;
            let finalW = usableW;
            let finalH = (canvas.height * finalW) / canvas.width;
            if (finalH > pdfHeight - margin * 2) {
                finalH = pdfHeight - margin * 2;
                finalW = (canvas.width * finalH) / canvas.height;
            }
            const xOffset = (pdfWidth - finalW) / 2;
            pdf.addImage(imgData, 'JPEG', xOffset, margin, finalW, finalH);
            pdf.save(`${fileName}.pdf`);
        } else {
            const pdf = new jsPDF('l', 'mm', 'a4');
            const pdfWidth = pdf.internal.pageSize.getWidth();
            const pdfHeight = pdf.internal.pageSize.getHeight();
            const margin = 8;
            const usableW = pdfWidth - margin * 2;
            let finalW = usableW;
            let finalH = (canvas.height * finalW) / canvas.width;
            if (finalH > pdfHeight - margin * 2) {
                finalH = pdfHeight - margin * 2;
                finalW = (canvas.width * finalH) / canvas.height;
            }
            const xOffset = (pdfWidth - finalW) / 2;
            pdf.addImage(imgData, 'JPEG', xOffset, margin, finalW, finalH);
            pdf.save(`${fileName}.pdf`);
        }
    });
}

function exportMultiPagePDF(elementId, fileNamePrefix) {
    const el = document.getElementById(elementId);
    if (!el) return;
    el.classList.add('capturing-hide-executor');
    html2canvas(el, { scale: 2, useCORS: true, backgroundColor: '#ffffff' }).then(canvas => {
        el.classList.remove('capturing-hide-executor');
        const imgData = canvas.toDataURL('image/jpeg', 0.95);
        const pdf = new jsPDF('l', 'mm', 'a4');
        const pdfWidth = pdf.internal.pageSize.getWidth();
        const pdfHeight = pdf.internal.pageSize.getHeight();
        const margin = 8;
        const imgWidth = pdfWidth - margin * 2;
        const pageHeight = pdfHeight - margin * 2;
        const imgHeight = (canvas.height * imgWidth) / canvas.width;

        let heightLeft = imgHeight;
        let position = margin;

        pdf.addImage(imgData, 'JPEG', margin, position, imgWidth, imgHeight);
        heightLeft -= pageHeight;

        while (heightLeft > 0) {
            position = margin - (imgHeight - heightLeft);
            pdf.addPage();
            pdf.addImage(imgData, 'JPEG', margin, position, imgWidth, imgHeight);
            heightLeft -= pageHeight;
        }
        pdf.save(`${fileNamePrefix}${Date.now()}.pdf`);
    });
}

// ================= التذاكر والركاب =================
function updateReportingTimeAutomatically() {
    const origin = document.getElementById('passOrigin').value;
    const dateStr = document.getElementById('passDate').value;
    const timeInput = document.getElementById('passReportingTime');
    if (!timeInput) return;

    let isWednesday = false;
    if (dateStr) {
        const parts = dateStr.split('-');
        const dt = new Date(parts[0], parts[1] - 1, parts[2]);
        if (dt.getDay() === 3) { isWednesday = true; }
    }

    if (origin === 'عجمان') {
        timeInput.value = '4:00 عصراً';
    } else if (origin === 'بني ياس') {
        timeInput.value = isWednesday ? '6:00 مساءً' : '5:30 مساءً';
    } else if (origin === 'العين') {
        timeInput.value = '7:00 مساءً';
    } else if (origin === 'عبري') {
        timeInput.value = '9:00 مساءً';
    } else if (origin === 'شحن') {
        timeInput.value = '7:00 صباحاً';
    } else if (origin === 'المكلا') {
        timeInput.value = '1:30 ظهراً';
    } else if (origin === 'القيضة') {
        timeInput.value = '4:00 عصراً';
    } else if (origin === 'عدن') {
        timeInput.value = '6:00 صباحاً';
    }
}

function onPassengerCountChanged() {
    const count = parseInt(document.getElementById('passCount').value);
    const container = document.getElementById('extraPassengersContainer');
    const rowsDiv = document.getElementById('extraPassengersRows');
    rowsDiv.innerHTML = '';
    const baseTicketNum = parseInt(document.getElementById('passTicketNo').value) || db.nextTicketNo || 115;
    calculatePassengerTotal();

    if (count > 1) {
        container.classList.remove('hidden');
        for (let i = 1; i < count; i++) {
            const autoSubTicketNo = baseTicketNum + i;
            rowsDiv.innerHTML += `
                        <div class="grid grid-cols-1 sm:grid-cols-3 gap-2 bg-zinc-900 p-2 rounded border border-zinc-800 items-center">
                            <div class="flex items-center gap-1.5">
                                <span class="bg-amber-950 text-gold border border-gold/40 px-2 py-1 rounded text-[11px] font-black shrink-0">#${autoSubTicketNo}</span>
                                <input type="hidden" class="extra-ticket-no" value="${autoSubTicketNo}">
                                <input type="text" placeholder="اسم المرافق ${i}" class="extra-name w-full bg-darkbg border border-zinc-700 rounded p-2 text-xs text-zinc-200" required>
                            </div>
                            <input type="text" placeholder="جواز / هوية المرافق ${i}" class="extra-passport bg-darkbg border border-zinc-700 rounded p-2 text-xs text-zinc-200" required>
                            <input type="tel" placeholder="هاتف المرافق ${i} (اختياري)" class="extra-phone bg-darkbg border border-zinc-700 rounded p-2 text-xs text-zinc-200">
                        </div>
                    `;
        }
    } else { container.classList.add('hidden'); }
}

function calculatePassengerTotal() {
    const unitPrice = parseFloat(document.getElementById('passUnitPrice')?.value);
    const count = parseInt(document.getElementById('passCount')?.value) || 1;
    const total = Number.isFinite(unitPrice) ? Math.round(unitPrice * count * 100) / 100 : 0;
    document.getElementById('passManualTotal').value = String(total);
}

function handleSavePassenger(e) {
    e.preventDefault();
    const editId = document.getElementById('passEditId').value;
    const tktId = document.getElementById('passTicketNo').value.trim();
    const tripId = document.getElementById('passTripSelect').value;
    const nowStr = getFormattedDateTime();
    const author = getCurrentUserName();

    if (!tripId) {
        alert('يرجى اختيار الرحلة المجدولة أولاً قبل إصدار التذكرة!');
        return;
    }

    const selectedTrip = (db.trips || []).find(t => String(t.id) === String(tripId));
    if (selectedTrip && selectedTrip.status === 'غادرت الرحلة') {
        const canFinanceOverride = canModifyFinancialsOrAccounts() && (
            String(financeOverrideDepartedTripId) === String(tripId) ||
            (editId && db.passengers.some(x => String(x.id) === String(editId) && String(x.tripId) === String(tripId)))
        );
        if (!canFinanceOverride) {
            alert('عذراً، هذه الرحلة غادرت! لا يمكن إضافة أو تعديل تذكرة لها إلا عبر الإدارة المالية من جدول (الرحلات التي غادرت).');
            return;
        }
    }

    const count = parseInt(document.getElementById('passCount').value);
    let extraList = [];
    if (count > 1) {
        const nameEls = document.querySelectorAll('.extra-name');
        const passEls = document.querySelectorAll('.extra-passport');
        const phoneEls = document.querySelectorAll('.extra-phone');
        const ticketEls = document.querySelectorAll('.extra-ticket-no');
        const baseNum = parseInt(tktId) || db.nextTicketNo || 115;
        nameEls.forEach((el, idx) => {
            const assignedTicketNo = (ticketEls[idx] && ticketEls[idx].value.trim()) ? ticketEls[idx].value.trim() : String(baseNum + idx + 1);
            extraList.push({
                ticketNo: assignedTicketNo,
                name: el.value,
                passport: passEls[idx] ? passEls[idx].value : '',
                phone: phoneEls[idx] ? phoneEls[idx].value : ''
            });
        });
    }

    const orig = document.getElementById('passOrigin').value;
    const dest = document.getElementById('passDestination').value;
    const unitPriceValue = parseFloat(document.getElementById('passUnitPrice').value);
    const unitPrice = Number.isFinite(unitPriceValue) ? unitPriceValue : 0;
    const fare = parseFloat(document.getElementById('passManualTotal').value) || 0;
    const dateStr = document.getElementById('passDate').value;
    const repTime = document.getElementById('passReportingTime').value;
    const agent = document.getElementById('passAgent').value;
    const name = document.getElementById('passName').value;
    const phone = document.getElementById('passPhone').value;
    const passport = document.getElementById('passPassport').value;
    const payMethod = document.getElementById('passPayMethod').value;
    const notes = document.getElementById('passNotes').value.trim();

    if (editId) {
        const idx = db.passengers.findIndex(p => String(p.id) === String(editId));
        if (idx !== -1) {
            let oldObj = db.passengers[idx];
            if (payMethod !== oldObj.payMethod && !canModifyFinancialsOrAccounts()) {
                alert('عذراً، تغيير حالة السداد مسموح فقط لمحمود، المدير العام، أو المحاسب!');
                return;
            }
            oldObj.id = tktId;
            oldObj.tripId = tripId;
            oldObj.agent = agent;
            oldObj.name = name;
            oldObj.phone = phone;
            oldObj.passport = passport;
            oldObj.passengerCount = count;
            oldObj.extraPassengers = extraList;
            oldObj.origin = orig;
            oldObj.destination = dest;
            oldObj.date = dateStr;
            oldObj.reportingTime = repTime;
            oldObj.unitPrice = unitPrice;
            oldObj.fare = fare;
            oldObj.payMethod = payMethod;
            oldObj.notes = notes;
            if (!oldObj.auditLog) oldObj.auditLog = [{ action: 'إنشاء التذكرة', user: oldObj.createdBy || author, time: oldObj.createdAt || nowStr }];
            oldObj.auditLog.push({ action: 'تعديل التذكرة', user: author, time: nowStr });
        }
        financeOverrideDepartedTripId = null;
        saveDB();
        resetPassengerForm();
        refreshUI();
        previewTicketImage(tktId);
        setTimeout(() => { downloadCapturedImage('ticketCaptureArea', getTicketFileName()); }, 600);
    } else {
        const newPassenger = {
            id: tktId,
            tripId: tripId,
            agent: agent,
            name: name,
            phone: phone,
            passport: passport,
            passengerCount: count,
            extraPassengers: extraList,
            origin: orig,
            destination: dest,
            date: dateStr,
            reportingTime: repTime,
            unitPrice,
            fare: fare,
            payMethod: payMethod,
            notes: notes,
            branch: currentUser.branch || 'فرع عجمان',
            createdBy: author,
            createdAt: nowStr,
            auditLog: [{ action: 'إنشاء التذكرة', user: author, time: nowStr }]
        };
        db.passengers.unshift(newPassenger);
        financeOverrideDepartedTripId = null;
        saveDB();
        resetPassengerForm();
        refreshUI();
        previewTicketImage(tktId);
        setTimeout(() => { downloadCapturedImage('ticketCaptureArea', getTicketFileName()); }, 600);
    }
}

function editPassenger(id) {
    const p = db.passengers.find(x => String(x.id) === String(id));
    if (!p) return;

    if (p.tripId) {
        const trip = (db.trips || []).find(t => String(t.id) === String(p.tripId));
        if (trip && trip.status === 'غادرت الرحلة' && !canModifyFinancialsOrAccounts()) {
            alert('عذراً، هذه التذكرة تابعة لرحلة مغادرة! لا يمكن تعديلها إلا من خلال الإدارة المالية.');
            return;
        }
    }

    document.getElementById('passEditId').value = p.id;
    document.getElementById('passTicketNo').value = p.id;
    populateTripsDropdown();
    document.getElementById('passTripSelect').value = p.tripId || '';
    document.getElementById('passAgent').value = p.agent || 'أبو خالد';
    document.getElementById('passDate').value = p.date;
    document.getElementById('passCount').value = p.passengerCount;
    const unitPrice = p.unitPrice !== undefined && p.unitPrice !== null
        ? p.unitPrice
        : ((parseFloat(p.fare) || 0) / (parseInt(p.passengerCount) || 1));
    document.getElementById('passUnitPrice').value = String(unitPrice);
    onPassengerCountChanged();
    document.getElementById('passManualTotal').value = p.fare;

    if (p.extraPassengers && p.extraPassengers.length > 0) {
        const nameEls = document.querySelectorAll('.extra-name');
        const passEls = document.querySelectorAll('.extra-passport');
        const phoneEls = document.querySelectorAll('.extra-phone');
        const ticketEls = document.querySelectorAll('.extra-ticket-no');
        p.extraPassengers.forEach((ex, i) => {
            if (nameEls[i]) nameEls[i].value = ex.name;
            if (passEls[i]) passEls[i].value = ex.passport;
            if (phoneEls[i]) phoneEls[i].value = ex.phone || '';
            if (ticketEls[i] && ex.ticketNo) {
                ticketEls[i].value = ex.ticketNo;
                const badgeEl = ticketEls[i].parentElement?.querySelector('span');
                if (badgeEl) badgeEl.innerText = `#${ex.ticketNo}`;
            }
        });
    }

    document.getElementById('passName').value = p.name;
    document.getElementById('passPhone').value = p.phone;
    document.getElementById('passPassport').value = p.passport;
    document.getElementById('passOrigin').value = p.origin;
    document.getElementById('passDestination').value = p.destination;
    document.getElementById('passPayMethod').value = p.payMethod;
    document.getElementById('passReportingTime').value = p.reportingTime;
    document.getElementById('passNotes').value = p.notes || '';

    document.getElementById('passFormTitle').innerText = `تعديل التذكرة #${p.id}`;
    document.getElementById('passSubmitBtn').innerText = 'حفظ تعديلات التذكرة';
    document.getElementById('cancelEditPassBtn').classList.remove('hidden');

    document.getElementById('passEditAuditBox').classList.remove('hidden');
    renderAuditLogIntoBox(p.auditLog, p.createdBy, p.createdAt, 'passEditAuditList');

    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function resetPassengerForm() {
    document.getElementById('passengerForm').reset();
    document.getElementById('passEditId').value = '';
    document.getElementById('passDate').value = new Date().toISOString().split('T')[0];
    document.getElementById('passUnitPrice').value = 350;
    calculatePassengerTotal();
    document.getElementById('passNotes').value = '';
    updateReportingTimeAutomatically();
    document.getElementById('extraPassengersContainer').classList.add('hidden');
    document.getElementById('passFormTitle').innerText = 'إصدار تذكرة سفر جديدة';
    document.getElementById('passSubmitBtn').innerText = 'حفظ وإصدار التذكرة وتنزيل الصورة';
    document.getElementById('cancelEditPassBtn').classList.add('hidden');
    document.getElementById('passEditAuditBox').classList.add('hidden');
    calculateNextSequenceNumbers();
    onPassengerTripDateChanged();
}

function previewTicketImage(id) {
    const tkt = db.passengers.find(x => String(x.id) === String(id));
    if (!tkt) return;
    currentPreviewTicket = tkt;
    document.getElementById('imgTicketCode').innerText = `#${tkt.id}`;
    document.getElementById('imgTktName').innerText = tkt.name;
    document.getElementById('imgTktPhone').innerText = tkt.phone;
    document.getElementById('imgTktPassport').innerText = tkt.passport;
    document.getElementById('imgTktRoute').innerText = `${tkt.origin} ➔ ${tkt.destination}`;
    document.getElementById('imgTktDate').innerText = tkt.date;
    document.getElementById('imgTktTime').innerText = tkt.reportingTime || '4:00 عصراً';
    document.getElementById('imgTktFare').innerText = `${tkt.fare} AED`;
    document.getElementById('imgTktPayStatus').innerText = tkt.payMethod || 'مدفوع';

    try {
        if (typeof JsBarcode !== 'undefined') {
            JsBarcode("#ticketBarcode", `WB-${tkt.id}`, {
                format: "CODE128",
                lineColor: "#0f172a",
                width: 1.5,
                height: 28,
                displayValue: false,
                margin: 0
            });
        }
    } catch (e) { console.warn("Barcode error:", e); }

    const extraBox = document.getElementById('imgTicketExtraBox');
    if (tkt.extraPassengers && tkt.extraPassengers.length > 0) {
        let html = '<div class="bg-amber-50 p-2 rounded-lg border border-amber-200 text-xs mb-3"><strong class="text-amber-800 block mb-1">المرافقون وتذاكرهم المستقلة:</strong><ul class="list-disc pr-4 space-y-0.5 text-slate-700">';
        tkt.extraPassengers.forEach((ex, i) => {
            const subTktBadge = ex.ticketNo ? `<span class="font-black text-indigo-700">[تذكرة #${ex.ticketNo}]</span> ` : '';
            html += `<li>${subTktBadge}${ex.name} (جواز: ${ex.passport})${ex.phone ? ` - هاتف: ${ex.phone}` : ''}</li>`;
        });
        html += '</ul></div>';
        extraBox.innerHTML = html;
    } else { extraBox.innerHTML = ''; }

    const notesBox = document.getElementById('imgTicketNotesBox');
    if (tkt.notes && tkt.notes.trim() !== '') {
        document.getElementById('imgTktNotes').innerText = tkt.notes;
        notesBox.classList.remove('hidden');
    } else {
        notesBox.classList.add('hidden');
    }

    document.getElementById('ticketPreviewModal').classList.remove('hidden');
}

function openManifestModal() {
    document.getElementById('manifestFilterDate').value = new Date().toISOString().split('T')[0];
    renderPassengerManifestTable();
    document.getElementById('manifestModal').classList.remove('hidden');
}

function renderPassengerManifestTable() {
    const targetDate = document.getElementById('manifestFilterDate').value;
    document.getElementById('manifestActiveDateBadge').innerText = targetDate || 'جميع التواريخ';
    document.getElementById('manifestIssueDate').innerText = new Date().toLocaleDateString('ar-AE');

    let list = getFilteredData(db.passengers);
    if (targetDate) { list = list.filter(p => p.date === targetDate); }

    let totalPax = 0;
    const tbody = document.getElementById('manifestTableBody');
    tbody.innerHTML = '';
    let rowCounter = 1;

    list.forEach((p) => {
        totalPax += (p.passengerCount || 1);

        // صف الراكب الرئيسي
        tbody.insertRow().innerHTML = `
                    <td class="border border-slate-300 p-2 font-bold">${rowCounter++}</td>
                    <td class="border border-slate-300 p-2 font-bold text-indigo-800">#${p.id}</td>
                    <td class="border border-slate-300 p-2 font-bold">${p.name}</td>
                    <td class="border border-slate-300 p-2 text-xs font-bold text-emerald-700">راكب رئيسي</td>
                    <td class="border border-slate-300 p-2">${p.phone}</td>
                    <td class="border border-slate-300 p-2 font-mono text-xs">${p.passport}</td>
                    <td class="border border-slate-300 p-2">${p.origin} ➔ ${p.destination}</td>
                    <td class="border border-slate-300 p-2 font-bold man-price-col">${p.fare} AED</td>
                    <td class="border border-slate-300 p-2 font-bold">${p.payMethod}</td>
                `;

        // صفوف مستقلة للركاب الإضافيين في المانفيستو برقم تذكرة مستقل
        if (p.extraPassengers && p.extraPassengers.length > 0) {
            p.extraPassengers.forEach((ex, i) => {
                const subTicketId = ex.ticketNo || `${p.id}-${i + 1}`;
                tbody.insertRow().innerHTML = `
                            <td class="border border-slate-300 p-2 font-bold bg-slate-50">${rowCounter++}</td>
                            <td class="border border-slate-300 p-2 font-bold text-amber-700 bg-slate-50">#${subTicketId}</td>
                            <td class="border border-slate-300 p-2 font-bold bg-slate-50">${ex.name}</td>
                            <td class="border border-slate-300 p-2 text-xs font-bold text-amber-800 bg-slate-50">مرافق (${i + 1})</td>
                            <td class="border border-slate-300 p-2 text-xs bg-slate-50">${ex.phone || p.phone} <span class="text-slate-500">(تابع لـ: ${p.name})</span></td>
                            <td class="border border-slate-300 p-2 font-mono text-xs bg-slate-50">${ex.passport}</td>
                            <td class="border border-slate-300 p-2 bg-slate-50">${p.origin} ➔ ${p.destination}</td>
                            <td class="border border-slate-300 p-2 text-xs text-slate-500 man-price-col bg-slate-50">مشمول بتذكرة #${p.id}</td>
                            <td class="border border-slate-300 p-2 font-bold bg-slate-50">${p.payMethod}</td>
                        `;
            });
        }
    });

    document.getElementById('manifestTotalBookings').innerText = list.length;
    document.getElementById('manifestTotalPassengers').innerText = totalPax;
}

function printManifestPassenger(mode) {
    const sub = document.getElementById('manifestTypeSubtitle');
    const priceCols = document.querySelectorAll('.man-price-col');
    if (mode === 'driver') {
        sub.innerText = 'كشف ركاب الرحلة الرسمي - نسخة السائق (بدون أسعار)';
        priceCols.forEach(c => c.style.display = 'none');
    } else {
        sub.innerText = 'كشف ركاب الرحلة الرسمي - نسخة الإدارة (بالأسعار)';
        priceCols.forEach(c => c.style.display = '');
    }
    printDocumentLandscape();
}

// ================= الشحن والأصناف =================
function compressImageFile(file, maxWidth = 900, quality = 0.72) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(reader.error || new Error('تعذر قراءة الصورة'));
        reader.onload = event => {
            const image = new Image();
            image.onerror = () => reject(new Error('ملف الصورة غير صالح'));
            image.onload = () => {
                if (!image.naturalWidth || !image.naturalHeight) {
                    reject(new Error('أبعاد الصورة غير صالحة'));
                    return;
                }
                const scale = Math.min(1, maxWidth / image.naturalWidth);
                const canvas = document.createElement('canvas');
                canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
                canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
                const context = canvas.getContext('2d');
                if (!context) {
                    reject(new Error('تعذر تجهيز الصورة للضغط'));
                    return;
                }
                context.drawImage(image, 0, 0, canvas.width, canvas.height);
                try {
                    resolve(canvas.toDataURL('image/jpeg', quality));
                } catch (error) {
                    reject(error);
                }
            };
            if (typeof event.target.result !== 'string') {
                reject(new Error('تعذر تحميل بيانات الصورة'));
                return;
            }
            image.src = event.target.result;
        };
        reader.readAsDataURL(file);
    });
}

async function handleCargoImagesSelect(event) {
    const input = event.target;
    const files = Array.from(input.files || []);
    if (!files.length) return;
    const failures = [];

    for (const file of files) {
        if (!file.type.startsWith('image/')) {
            failures.push(file.name);
            continue;
        }
        try {
            currentCargoAttachments.push(await compressImageFile(file));
        } catch (error) {
            console.error('Cargo image processing failed:', file.name, error);
            failures.push(file.name);
        }
    }

    input.value = '';
    renderCargoFormImagesPreview();
    if (failures.length) {
        alert(`تعذر معالجة الصور التالية: ${failures.join('، ')}`);
    }
}

function removeCargoAttachment(index) {
    if (!Number.isInteger(index) || index < 0 || index >= currentCargoAttachments.length) return;
    currentCargoAttachments.splice(index, 1);
    renderCargoFormImagesPreview();
}

function renderCargoFormImagesPreview() {
    const grid = document.getElementById('cargoImagesPreviewGrid');
    if (!grid) return;
    grid.replaceChildren();
    if (!currentCargoAttachments.length) {
        grid.classList.add('hidden');
        return;
    }

    grid.classList.remove('hidden');
    currentCargoAttachments.forEach((source, index) => {
        const item = document.createElement('div');
        item.className = 'relative group rounded-lg overflow-hidden border border-zinc-700 bg-zinc-900 aspect-square';
        const image = document.createElement('img');
        image.src = source;
        image.alt = `صورة مرفقة ${index + 1}`;
        image.className = 'w-full h-full object-cover';
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.title = 'حذف الصورة';
        remove.className = 'absolute top-1 left-1 bg-red-600 text-white w-6 h-6 rounded-full text-xs flex items-center justify-center shadow';
        remove.innerHTML = '<i class="fa-solid fa-xmark"></i>';
        remove.addEventListener('click', () => removeCargoAttachment(index));
        item.append(image, remove);
        grid.appendChild(item);
    });
}

function viewCargoPhotos(id) {
    const cargo = db.cargo.find(item => String(item.id) === String(id));
    const photos = cargo && Array.isArray(cargo.photos)
        ? cargo.photos.filter(source => typeof source === 'string' && source.startsWith('data:image/'))
        : [];
    if (!cargo || !photos.length) {
        alert('لا توجد صور صالحة مرفقة لهذه الفاتورة.');
        return;
    }

    document.getElementById('cargoPhotosModalCode').innerText = `#${cargo.id}`;
    const grid = document.getElementById('cargoPhotosModalGrid');
    grid.replaceChildren();
    photos.forEach((source, index) => {
        const link = document.createElement('a');
        link.href = source;
        link.download = `cargo_${String(cargo.id).replace(/[^a-zA-Z0-9_-]/g, '_')}_photo_${index + 1}.jpg`;
        link.title = 'انقر لتحميل الصورة';
        link.className = 'block rounded-xl overflow-hidden border border-gold/40 bg-zinc-900 aspect-square hover:border-gold transition';
        const image = document.createElement('img');
        image.src = source;
        image.alt = `صورة الشحنة ${index + 1}`;
        image.className = 'w-full h-full object-cover';
        link.appendChild(image);
        grid.appendChild(link);
    });
    document.getElementById('cargoPhotosModal').classList.remove('hidden');
}

function addCargoItemRow(descVal = '', qtyVal = 1, priceVal = '') {
    const tbody = document.getElementById('cargoItemsRowsContainer');
    const tr = document.createElement('tr');
    tr.className = "border-b border-zinc-800/60";
    tr.innerHTML = `
                <td class="p-1.5"><input type="text" value="${descVal}" placeholder="وصف الصنف..." class="cargo-item-desc w-full bg-zinc-900 border border-zinc-700 rounded p-2 text-xs text-zinc-200" required></td>
                <td class="p-1.5"><input type="number" step="any" min="0.01" value="${qtyVal}" class="cargo-item-qty w-full bg-zinc-900 border border-zinc-700 rounded p-2 text-xs text-center text-zinc-200" required></td>
                <td class="p-1.5"><input type="number" step="any" min="0" value="${priceVal}" placeholder="0.00" oninput="calculateCargoTotal()" class="cargo-item-price w-full bg-zinc-900 border border-gold rounded p-2 text-xs text-gold font-bold" required></td>
                <td class="p-1.5 text-center"><button type="button" onclick="this.closest('tr').remove(); calculateCargoTotal();" class="text-red-400 hover:text-red-300"><i class="fa-solid fa-trash"></i></button></td>
            `;
    tbody.appendChild(tr);
    calculateCargoTotal();
}

function calculateCargoTotal() {
    const priceInputs = document.querySelectorAll('.cargo-item-price');
    let sum = 0;
    priceInputs.forEach(inp => { sum += parseFloat(inp.value) || 0; });
    sum = Math.round(sum * 100) / 100;
    document.getElementById('cargoManualTotal').value = sum;
}

function handleSaveCargo(e) {
    e.preventDefault();
    const editId = document.getElementById('cargoEditId').value;
    const cId = document.getElementById('cargoInvNo').value.trim();
    const nowStr = getFormattedDateTime();
    const author = getCurrentUserName();
    const items = [];
    const rows = document.querySelectorAll('#cargoItemsRowsContainer tr');
    rows.forEach(tr => {
        items.push({
            desc: tr.querySelector('.cargo-item-desc').value,
            qty: parseFloat(tr.querySelector('.cargo-item-qty').value) || 1,
            price: parseFloat(tr.querySelector('.cargo-item-price').value) || 0
        });
    });

    const grandTotal = parseFloat(document.getElementById('cargoManualTotal').value) || 0;
    const tripId = document.getElementById('cargoTripSelect') ? document.getElementById('cargoTripSelect').value : '';
    const cDate = document.getElementById('cargoDate').value;
    const sender = document.getElementById('cargoSenderName').value;
    const sPhone = document.getElementById('cargoSenderPhone').value;
    const sAddr = document.getElementById('cargoSenderAddress').value;
    const receiver = document.getElementById('cargoReceiverName').value;
    const rPhone = document.getElementById('cargoReceiverPhone').value;
    const rAddr = document.getElementById('cargoReceiverAddress').value;
    const payStatus = document.getElementById('cargoPaymentStatus').value;
    const notes = document.getElementById('cargoNotes').value.trim();

    if (tripId) {
        const selectedTrip = (db.trips || []).find(t => String(t.id) === String(tripId));
        if (selectedTrip && selectedTrip.status === 'غادرت الرحلة') {
            const canFinanceOverride = canModifyFinancialsOrAccounts() && (
                String(financeOverrideDepartedTripId) === String(tripId) ||
                (editId && db.cargo.some(x => String(x.id) === String(editId) && String(x.tripId) === String(tripId)))
            );
            if (!canFinanceOverride) {
                alert('عذراً، هذه الرحلة غادرت! لا يمكن إضافة أو تعديل فاتورة شحن لها إلا عبر الإدارة المالية من جدول (الرحلات التي غادرت).');
                return;
            }
        }
    }

    if (editId) {
        const idx = db.cargo.findIndex(c => String(c.id) === String(editId));
        if (idx !== -1) {
            let oldObj = db.cargo[idx];
            if (payStatus !== oldObj.paymentStatus && !canModifyFinancialsOrAccounts()) {
                alert('عذراً، تغيير حالة السداد مسموح فقط لمحمود، المدير العام، أو المحاسب!');
                return;
            }
            oldObj.id = cId;
            oldObj.tripId = tripId;
            oldObj.date = cDate;
            oldObj.sender = sender;
            oldObj.senderPhone = sPhone;
            oldObj.senderAddress = sAddr;
            oldObj.receiver = receiver;
            oldObj.receiverPhone = rPhone;
            oldObj.receiverAddress = rAddr;
            oldObj.items = items;
            oldObj.grandTotal = grandTotal;
            oldObj.paymentStatus = payStatus;
            oldObj.notes = notes;
            oldObj.photos = [...currentCargoAttachments];
            if (!oldObj.auditLog) oldObj.auditLog = [{ action: 'إنشاء الفاتورة', user: oldObj.createdBy || author, time: oldObj.createdAt || nowStr }];
            oldObj.auditLog.push({ action: 'تعديل الفاتورة', user: author, time: nowStr });
        }
        financeOverrideDepartedTripId = null;
        saveDB();
        resetCargoForm();
        refreshUI();
        previewCargoImage(cId);
        setTimeout(() => { downloadCapturedImage('cargoCaptureArea', getCargoFileName()); }, 600);
    } else {
        const newCargo = {
            id: cId,
            tripId: tripId,
            date: cDate,
            sender: sender,
            senderPhone: sPhone,
            senderAddress: sAddr,
            receiver: receiver,
            receiverPhone: rPhone,
            receiverAddress: rAddr,
            items: items,
            grandTotal: grandTotal,
            paymentStatus: payStatus,
            notes: notes,
            photos: [...currentCargoAttachments],
            branch: currentUser.branch || 'فرع عجمان',
            createdBy: author,
            createdAt: nowStr,
            auditLog: [{ action: 'إنشاء الفاتورة', user: author, time: nowStr }]
        };
        db.cargo.unshift(newCargo);
        financeOverrideDepartedTripId = null;
        saveDB();
        resetCargoForm();
        refreshUI();
        previewCargoImage(cId);
        setTimeout(() => { downloadCapturedImage('cargoCaptureArea', getCargoFileName()); }, 600);
    }
}

function editCargo(id) {
    const c = db.cargo.find(x => String(x.id) === String(id));
    if (!c) return;

    if (c.tripId) {
        const trip = (db.trips || []).find(t => String(t.id) === String(c.tripId));
        if (trip && trip.status === 'غادرت الرحلة' && !canModifyFinancialsOrAccounts()) {
            alert('عذراً، هذه الفاتورة تابعة لرحلة مغادرة! لا يمكن تعديلها إلا من خلال الإدارة المالية.');
            return;
        }
    }

    document.getElementById('cargoEditId').value = c.id;
    document.getElementById('cargoInvNo').value = c.id;
    populateTripsDropdown();
    if (document.getElementById('cargoTripSelect')) document.getElementById('cargoTripSelect').value = c.tripId || '';
    document.getElementById('cargoDate').value = c.date;
    document.getElementById('cargoSenderName').value = c.sender;
    document.getElementById('cargoSenderPhone').value = c.senderPhone;
    document.getElementById('cargoSenderAddress').value = c.senderAddress;
    document.getElementById('cargoReceiverName').value = c.receiver;
    document.getElementById('cargoReceiverPhone').value = c.receiverPhone;
    document.getElementById('cargoReceiverAddress').value = c.receiverAddress;
    document.getElementById('cargoPaymentStatus').value = c.paymentStatus;
    document.getElementById('cargoNotes').value = c.notes || '';
    currentCargoAttachments = Array.isArray(c.photos) ? [...c.photos] : [];
    renderCargoFormImagesPreview();

    document.getElementById('cargoItemsRowsContainer').innerHTML = '';
    if (c.items && c.items.length > 0) {
        c.items.forEach(item => addCargoItemRow(item.desc, item.qty, item.price));
    } else { addCargoItemRow(); }
    const totalInput = document.getElementById('cargoManualTotal');
    totalInput.value = c.grandTotal !== undefined && c.grandTotal !== null ? c.grandTotal : 0;

    document.getElementById('cargoFormTitle').innerText = `تعديل فاتورة الشحن #${c.id}`;
    document.getElementById('cargoSubmitBtn').innerText = 'حفظ تعديلات فاتورة الشحن';
    document.getElementById('cancelEditCargoBtn').classList.remove('hidden');

    document.getElementById('cargoEditAuditBox').classList.remove('hidden');
    renderAuditLogIntoBox(c.auditLog, c.createdBy, c.createdAt, 'cargoEditAuditList');

    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function resetCargoForm() {
    document.getElementById('cargoForm').reset();
    document.getElementById('cargoEditId').value = '';
    document.getElementById('cargoNotes').value = '';
    document.getElementById('cargoItemsRowsContainer').innerHTML = '';
    addCargoItemRow();
    document.getElementById('cargoFormTitle').innerText = 'فاتورة أمتعة وبضائع (بأرقام كسرية دقيقة للأسعار)';
    document.getElementById('cargoSubmitBtn').innerText = 'حفظ فاتورة الشحن وتنزيل الصورة';
    document.getElementById('cancelEditCargoBtn').classList.add('hidden');
    document.getElementById('cargoEditAuditBox').classList.add('hidden');
    currentCargoAttachments = [];
    renderCargoFormImagesPreview();
    calculateNextSequenceNumbers();
}

function previewCargoImage(id) {
    const cargo = db.cargo.find(x => String(x.id) === String(id));
    if (!cargo) return;
    currentPreviewCargo = cargo;
    document.getElementById('imgCargoCode').innerText = `#${cargo.id}`;
    document.getElementById('imgCargoSenderName').innerText = cargo.sender;
    document.getElementById('imgCargoSenderPhone').innerText = cargo.senderPhone;
    document.getElementById('imgCargoSenderAddress').innerText = cargo.senderAddress || '-';
    document.getElementById('imgCargoReceiverName').innerText = cargo.receiver;
    document.getElementById('imgCargoReceiverPhone').innerText = cargo.receiverPhone;
    document.getElementById('imgCargoReceiverAddress').innerText = cargo.receiverAddress || '-';

    const tripObj = (db.trips || []).find(t => String(t.id) === String(cargo.tripId));
    const tripInfoEl = document.getElementById('imgCargoTripInfo');
    if (tripInfoEl) {
        tripInfoEl.innerText = tripObj ? `${tripObj.date !== '-' ? tripObj.date : ''} (${tripObj.route}) - ${tripObj.busInfo}` : (cargo.date ? `تاريخ: ${cargo.date}` : 'غير مرتبطة برحلة محددة');
    }

    const notesBox = document.getElementById('imgCargoNotesBox');
    if (cargo.notes && cargo.notes.trim() !== '') {
        document.getElementById('imgCargoNotes').innerText = cargo.notes;
        notesBox.classList.remove('hidden');
    } else {
        notesBox.classList.add('hidden');
    }

    const tbody = document.getElementById('imgCargoItemsTableBody');
    tbody.innerHTML = '';
    cargo.items.forEach((it, idx) => {
        tbody.insertRow().innerHTML = `
                    <td class="border border-slate-300 p-1.5 text-center">${idx + 1}</td>
                    <td class="border border-slate-300 p-1.5 font-bold">${it.desc}</td>
                    <td class="border border-slate-300 p-1.5 text-center">${it.qty}</td>
                    <td class="border border-slate-300 p-1.5 text-left font-bold text-amber-700">${it.price} AED</td>
                `;
    });
    document.getElementById('imgCargoGrandTotal').innerText = `${cargo.grandTotal} AED`;
    document.getElementById('imgCargoPayStatus').innerText = cargo.paymentStatus;
    document.getElementById('cargoPreviewModal').classList.remove('hidden');
}

function openCargoManifestModal() {
    document.getElementById('cargoManifestFilterDate').value = new Date().toISOString().split('T')[0];
    renderCargoManifestTable();
    document.getElementById('cargoManifestModal').classList.remove('hidden');
}

function renderCargoManifestTable() {
    const targetDate = document.getElementById('cargoManifestFilterDate').value;
    document.getElementById('cargoManifestActiveDateBadge').innerText = targetDate || 'جميع التواريخ';
    document.getElementById('cargoManifestIssueDate').innerText = new Date().toLocaleDateString('ar-AE');

    let list = getFilteredData(db.cargo);
    if (targetDate) { list = list.filter(c => c.date === targetDate); }

    let totalRev = 0;
    const tbody = document.getElementById('cargoManifestTableBody');
    tbody.innerHTML = '';

    list.forEach((c, idx) => {
        totalRev += c.grandTotal;
        const itemsDesc = c.items.map(i => `${i.desc} (${i.qty})`).join(' + ');
        tbody.insertRow().innerHTML = `
                    <td class="border border-slate-300 p-2 font-bold text-center">${idx + 1}</td>
                    <td class="border border-slate-300 p-2 font-bold text-indigo-800">#${c.id}</td>
                    <td class="border border-slate-300 p-2 font-bold">${c.sender}</td>
                    <td class="border border-slate-300 p-2 font-mono text-xs">${c.senderPhone || '-'}</td>
                    <td class="border border-slate-300 p-2 font-bold">${c.receiver}</td>
                    <td class="border border-slate-300 p-2 font-mono text-xs">${c.receiverPhone || '-'}</td>
                    <td class="border border-slate-300 p-2 text-xs font-bold">${c.receiverAddress || '-'}</td>
                    <td class="border border-slate-300 p-2 text-xs">${itemsDesc}</td>
                    <td class="border border-slate-300 p-2 font-bold text-amber-700 cargo-price-col">${c.grandTotal} AED</td>
                    <td class="border border-slate-300 p-2 font-bold">${c.paymentStatus}</td>
                `;
    });

    document.getElementById('cargoManifestTotalInvoices').innerText = list.length;
    document.getElementById('cargoManifestTotalRevenue').innerText = `${totalRev} AED`;
}

function printManifestCargo(mode) {
    const sub = document.getElementById('cargoManifestTypeSubtitle');
    const revBox = document.getElementById('cargoManifestRevBox');
    const priceCols = document.querySelectorAll('.cargo-price-col');
    if (mode === 'driver') {
        sub.innerText = 'كشف مانفيستو الشحن الرسمي - نسخة السائق (بدون أسعار)';
        revBox.style.display = 'none';
        priceCols.forEach(c => c.style.display = 'none');
    } else {
        sub.innerText = 'كشف مانفيستو الشحن الرسمي - نسخة الإدارة (بالأسعار)';
        revBox.style.display = '';
        priceCols.forEach(c => c.style.display = '');
    }
    printDocumentLandscape();
}

// ================= تأشيرات العبور واستخراج PDF.js (Oman eVisa) =================
function toggleManualTransitForm() {
    const card = document.getElementById('transitManualFormCard');
    if (card) {
        card.classList.toggle('hidden');
        if (!card.classList.contains('hidden')) {
            calculateNextSequenceNumbers();
        }
    }
}

function handleTransitDragOver(e) {
    e.preventDefault();
    e.stopPropagation();
    const dz = document.getElementById('transitDropZone');
    if (dz) dz.classList.add('border-emerald-400', 'bg-zinc-900/80');
}

function handleTransitDragLeave(e) {
    e.preventDefault();
    e.stopPropagation();
    const dz = document.getElementById('transitDropZone');
    if (dz) dz.classList.remove('border-emerald-400', 'bg-zinc-900/80');
}

function handleTransitDrop(e) {
    e.preventDefault();
    e.stopPropagation();
    handleTransitDragLeave(e);
    const files = e.dataTransfer ? e.dataTransfer.files : null;
    if (files && files.length > 0) {
        processTransitPdfFileList(files);
    }
}

function handleTransitPdfFiles(e) {
    const files = e.target ? e.target.files : null;
    if (files && files.length > 0) {
        processTransitPdfFileList(files);
    }
    e.target.value = '';
}

const TRANSIT_PDF_DB_NAME = 'wadi_bana_visa_pdfs_db';
const TRANSIT_PDF_STORE_NAME = 'visa_pdfs';
let currentActivePdfUrl = null;

function openTransitPdfDatabase() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(TRANSIT_PDF_DB_NAME, 1);
        request.onupgradeneeded = event => {
            const database = event.target.result;
            if (!database.objectStoreNames.contains(TRANSIT_PDF_STORE_NAME)) {
                database.createObjectStore(TRANSIT_PDF_STORE_NAME, { keyPath: 'id' });
            }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error('تعذر فتح مساحة حفظ ملفات PDF.'));
        request.onblocked = () => reject(new Error('تعذر فتح مساحة ملفات PDF بسبب اتصال قاعدة بيانات مفتوح.'));
    });
}

async function saveTransitPdfBlob(visaId, fileBlob, fileName) {
    const database = await openTransitPdfDatabase();
    return new Promise((resolve, reject) => {
        let transaction;
        try {
            transaction = database.transaction(TRANSIT_PDF_STORE_NAME, 'readwrite');
            transaction.objectStore(TRANSIT_PDF_STORE_NAME).put({
                id: String(visaId),
                blob: fileBlob,
                fileName: fileName || `visa_${visaId}.pdf`,
                savedAt: new Date().toISOString()
            });
        } catch (error) {
            database.close();
            reject(error);
            return;
        }
        transaction.oncomplete = () => {
            database.close();
            resolve(true);
        };
        transaction.onerror = () => {
            database.close();
            reject(transaction.error || new Error('تعذر حفظ ملف PDF.'));
        };
        transaction.onabort = () => {
            database.close();
            reject(transaction.error || new Error('تم إلغاء حفظ ملف PDF.'));
        };
    });
}

async function getTransitPdfRecord(visaId) {
    const database = await openTransitPdfDatabase();
    return new Promise((resolve, reject) => {
        let transaction;
        try {
            transaction = database.transaction(TRANSIT_PDF_STORE_NAME, 'readonly');
            const request = transaction.objectStore(TRANSIT_PDF_STORE_NAME).get(String(visaId));
            request.onsuccess = () => resolve(request.result || null);
            request.onerror = () => reject(request.error || new Error('تعذر قراءة ملف PDF.'));
        } catch (error) {
            database.close();
            reject(error);
            return;
        }
        transaction.oncomplete = () => database.close();
        transaction.onerror = () => {
            database.close();
            reject(transaction.error || new Error('تعذر قراءة ملف PDF.'));
        };
        transaction.onabort = () => {
            database.close();
            reject(transaction.error || new Error('تم إلغاء قراءة ملف PDF.'));
        };
    });
}

async function deleteTransitPdfRecord(visaId) {
    const database = await openTransitPdfDatabase();
    return new Promise((resolve, reject) => {
        let transaction;
        try {
            transaction = database.transaction(TRANSIT_PDF_STORE_NAME, 'readwrite');
            transaction.objectStore(TRANSIT_PDF_STORE_NAME).delete(String(visaId));
        } catch (error) {
            database.close();
            reject(error);
            return;
        }
        transaction.oncomplete = () => {
            database.close();
            resolve();
        };
        transaction.onerror = () => {
            database.close();
            reject(transaction.error || new Error('تعذر حذف ملف PDF.'));
        };
        transaction.onabort = () => {
            database.close();
            reject(transaction.error || new Error('تم إلغاء حذف ملف PDF.'));
        };
    });
}

async function moveTransitPdfRecord(oldId, newId) {
    const database = await openTransitPdfDatabase();
    return new Promise((resolve, reject) => {
        let transaction;
        let foundRecord = false;
        try {
            transaction = database.transaction(TRANSIT_PDF_STORE_NAME, 'readwrite');
            const store = transaction.objectStore(TRANSIT_PDF_STORE_NAME);
            const request = store.get(String(oldId));
            request.onsuccess = () => {
                if (!request.result) return;
                foundRecord = true;
                store.put({ ...request.result, id: String(newId) });
                store.delete(String(oldId));
            };
            request.onerror = () => transaction.abort();
        } catch (error) {
            database.close();
            reject(error);
            return;
        }
        transaction.oncomplete = () => {
            database.close();
            resolve(foundRecord);
        };
        transaction.onerror = () => {
            database.close();
            reject(transaction.error || new Error('تعذر نقل ملف PDF إلى رقم السجل الجديد.'));
        };
        transaction.onabort = () => {
            database.close();
            reject(transaction.error || new Error('تم إلغاء نقل ملف PDF.'));
        };
    });
}

async function deleteTransitPdfRecords(visaIds) {
    const ids = [...new Set((visaIds || []).filter(id => id !== undefined && id !== null).map(String))];
    if (!ids.length) return;
    const database = await openTransitPdfDatabase();
    return new Promise((resolve, reject) => {
        let transaction;
        try {
            transaction = database.transaction(TRANSIT_PDF_STORE_NAME, 'readwrite');
            const store = transaction.objectStore(TRANSIT_PDF_STORE_NAME);
            ids.forEach(id => store.delete(id));
        } catch (error) {
            database.close();
            reject(error);
            return;
        }
        transaction.oncomplete = () => {
            database.close();
            resolve();
        };
        transaction.onerror = () => {
            database.close();
            reject(transaction.error || new Error('تعذر حذف ملفات PDF المرتبطة بالسجلات.'));
        };
        transaction.onabort = () => {
            database.close();
            reject(transaction.error || new Error('تم إلغاء حذف ملفات PDF المرتبطة بالسجلات.'));
        };
    });
}

async function viewSavedVisaPdf(id) {
    const item = (db.transitVisas || []).find(visa => String(visa.id) === String(id));
    if (!item) return;
    let pdfRecord;
    try {
        pdfRecord = await getTransitPdfRecord(id);
    } catch (error) {
        console.error('تعذر قراءة ملف PDF المحفوظ:', error);
        alert('تعذر فتح ملف PDF المحفوظ على هذا الجهاز.');
        return;
    }
    if (!pdfRecord || !pdfRecord.blob) {
        alert('ملف PDF غير موجود في هذا المتصفح. يمكنك معاينة النص المستخرج أو إعادة إرفاق الملف.');
        return;
    }

    if (currentActivePdfUrl) URL.revokeObjectURL(currentActivePdfUrl);
    const blob = pdfRecord.blob instanceof Blob
        ? pdfRecord.blob
        : new Blob([pdfRecord.blob], { type: 'application/pdf' });
    currentActivePdfUrl = URL.createObjectURL(blob);
    document.getElementById('pdfViewerTitle').textContent = `تأشيرة: ${item.name || `#${item.id}`}`;
    document.getElementById('pdfViewerSubtitle').textContent =
        `رقم الطلب: ${item.requestNo || '-'} | الجواز: ${item.passport || '-'} | الملف: ${pdfRecord.fileName || ''}`;
    const downloadLink = document.getElementById('pdfDownloadLink');
    downloadLink.href = currentActivePdfUrl;
    downloadLink.download = pdfRecord.fileName || `Visa_${item.id}.pdf`;
    document.getElementById('transitPdfIframe').src = currentActivePdfUrl;
    document.getElementById('transitPdfViewerModal').classList.remove('hidden');
}

function openCurrentPdfInNewTab() {
    if (!currentActivePdfUrl) return;
    const openedWindow = window.open(currentActivePdfUrl, '_blank');
    if (!openedWindow) {
        alert('تعذر فتح نافذة جديدة. اسمح بالنوافذ المنبثقة ثم أعد المحاولة.');
        return;
    }
    openedWindow.opener = null;
}

function closeTransitPdfViewer() {
    document.getElementById('transitPdfViewerModal').classList.add('hidden');
    document.getElementById('transitPdfIframe').src = 'about:blank';
    if (currentActivePdfUrl) {
        URL.revokeObjectURL(currentActivePdfUrl);
        currentActivePdfUrl = null;
    }
}

function normalizeArabicExtractedText(raw) {
    if (!raw) return '';
    let cleaned = raw.normalize('NFKC').replace(/\u0640/g, '').replace(/\s+/g, ' ').trim();
    cleaned = cleaned.replace(/[؀-ۿ]{2,}/g, (word) => {
        if (/^[ء-ي]+لا$/.test(word) && word.length > 3) {
            return word.split('').reverse().join('');
        }
        return word;
    });
    return cleaned;
}

function parseOmanEvisaText(fullText) {
    const normalized = fullText.normalize('NFKC')
        .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
        .replace(/\u0640/g, '')
        .replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) >= 0x06f0 ? digit.charCodeAt(0) - 0x06f0 : digit.charCodeAt(0) - 0x0660))
        .replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const lines = normalized.split('\n').map(l => l.trim()).filter(Boolean);

    let requestNo = '';
    const reqMatch = normalized.match(/\b(1000\d{4,10})\b/) ||
        normalized.match(/(?:Application\s*(?:No|Number|Reference)|رقم\s*(?:طلب\s*التأشيرة|الطلب))\s*[:#\-]?\s*(\d{6,14})/i);
    if (reqMatch) requestNo = reqMatch[1];

    let passport = '';
    const passPatterns = [
        /(?:رقم\s*(?:وثيقة\s*السفر|الجواز))\s*[:#\-]?\s*([A-Z0-9]{5,15})/i,
        /(?:Travel\s*Document\s*(?:No|Number)|Passport\s*(?:No|Number)|Document\s*Number|رقم\s*وثيقة\s*السفر|رقم\s*الجواز)\s*[:\-]?\s*([A-Z0-9]{5,15})/i,
        /([A-Z0-9]{5,15})\s*(?:Number\s*Document\s*Travel|Document\s*Number|Travel\s*Document|Passport|رقم\s*الجواز|رقم\s*وثيقة)/i
    ];
    for (const pat of passPatterns) {
        const m = normalized.match(pat);
        if (m && m[1] && m[1] !== requestNo && !/^1000\d+$/.test(m[1])) {
            passport = m[1].toUpperCase();
            break;
        }
    }
    if (!passport) {
        const fallbackPass = normalized.match(/\b([A-Z]{1,2}\d{6,9}|\d{7,9})\b/g);
        if (fallbackPass) {
            const visaNoMatch = normalized.match(/(?:Visa\s*Number|رقم\s*التأشيرة)\s*[:#\-]?\s*(\d{5,15})/i) ||
                normalized.match(/(\d{5,15})\s*(?:Number\s*Visa)/i);
            const visaNo = visaNoMatch ? visaNoMatch[1] : '';
            const candidate = fallbackPass.find(code => code !== requestNo && code !== visaNo && !code.startsWith('1000') && !/^20\d{6,}$/.test(code));
            if (candidate) passport = candidate;
        }
    }

    let arabicName = '';
    const nameLabelMatch = normalized.match(/(?:(?:الاسم|الإسم)\s*الكامل(?:\s*(?:باللغة\s*العربية|بالعربية))?|Full\s*Name)\s*[:\-]?\s*([\u0600-\u06FF\s]{5,100})/i);
    if (nameLabelMatch && nameLabelMatch[1]) {
        const nameCandidate = nameLabelMatch[1].replace(/^(?:باللغة\s*العربية\s*)/i, '');
        const nameWords = nameCandidate.match(/[\u0600-\u06FF]+(?:\s+[\u0600-\u06FF]+){1,6}/);
        if (nameWords) arabicName = normalizeArabicExtractedText(nameWords[0]);
    }
    if (!arabicName) {
        const ignoreWords = [
            'شرطة عمان', 'السلطانية', 'سلطنة عمان', 'تأشيرة', 'إيصال', 'دفع',
            'الادارة العامة', 'الإدارة العامة', 'الجوازات', 'الأحوال المدنية',
            'رقم الطلب', 'تاريخ', 'الجنسية', 'نوع التأشيرة', 'صالح لغاية', 'تأشيرة عبور',
            'الموافقة', 'يرجى', 'التأكد', 'صلاحيتها', 'والدخول', 'تمت'
        ];
        for (const line of lines) {
            const arabicSegments = line.match(/[\u0600-\u06FF]+(?:\s+[\u0600-\u06FF]+){1,6}/g);
            if (arabicSegments) {
                for (const seg of arabicSegments) {
                    const cleanSeg = normalizeArabicExtractedText(seg);
                    if (cleanSeg.split(' ').length >= 2 && !ignoreWords.some(w => cleanSeg.includes(w))) {
                        arabicName = cleanSeg;
                        break;
                    }
                }
            }
            if (arabicName) break;
        }
    }
    if (!arabicName) {
        const givenNames = normalized.match(/([A-Z][A-Z\s'-]{2,50})\s*Given\s*Name(?:\(s\))?/i);
        const familyName = normalized.match(/([A-Z][A-Z\s'-]{2,40})\s*Family\s*Name/i);
        if (givenNames && familyName) {
            arabicName = `${givenNames[1].trim()} ${familyName[1].trim()}`.replace(/\s+/g, ' ');
        }
    }

    let approvalDate = '';
    const isReceipt = /(?:Payment\s*Receipt|Receipt\s*No|إيصال\s*دفع|سند\s*دفع)/i.test(normalized) &&
        !/(?:Approved|Visa\s*Validity|تاريخ\s*الموافقة|صالح\s*حتى|تأشيرة\s*إلكترونية)/i.test(normalized);

    if (!isReceipt) {
        const dateLabelMatch = normalized.match(/(?:Approval\s*Date|Issue\s*Date|Approved\s*on|تاريخ\s*الموافقة(?:\s*على\s*طلب\s*التأشيرة)?|تاريخ\s*الإصدار)\s*[:\-]?\s*(\d{1,2}[\/\-\.]\d{1,2}[\/\-\.]\d{2,4}|\d{4}[\/\-\.]\d{1,2}[\/\-\.]\d{1,2})/i);
        if (dateLabelMatch) {
            approvalDate = dateLabelMatch[1];
        } else if (/(?:تأشيرة|Visa|Approved|موافق)/i.test(normalized)) {
            const anyDate = normalized.match(/\b(\d{1,2}[\/\-\.]\d{1,2}[\/\-\.]20\d{2}|20\d{2}[\/\-\.]\d{1,2}[\/\-\.]\d{1,2})\b/);
            if (anyDate) approvalDate = anyDate[1];
        }
    }

    return {
        name: arabicName,
        requestNo,
        passport: passport || '-',
        approvalDate: approvalDate,
        appStatus: approvalDate ? 'صادرة' : 'قيد الانتظار',
        rawText: normalized
    };
}

async function processTransitPdfFileList(fileList) {
    if (!db.transitVisas) db.transitVisas = [];
    const progressBox = document.getElementById('transitPdfProgress');
    const progressText = document.getElementById('transitPdfProgressText');
    if (progressBox) progressBox.classList.remove('hidden');

    const nowStr = getFormattedDateTime();
    const author = getCurrentUserName();
    let addedCount = 0;
    let pdfSaveFailures = 0;
    const files = Array.from(fileList || []);
    try {
        for (let i = 0; i < files.length; i++) {
            const file = files[i];
            if (progressText) progressText.innerText = `جاري تحليل الملف (${i + 1} من ${files.length}): ${file.name}`;
            if (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) {
                alert(`تم تجاهل الملف (${file.name}) لأنه ليس ملف PDF.`);
                continue;
            }

            let pdfDoc = null;
            try {
                const arrayBuffer = await file.arrayBuffer();
                pdfDoc = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
                let fullText = '';
                for (let pageNumber = 1; pageNumber <= pdfDoc.numPages; pageNumber++) {
                    const page = await pdfDoc.getPage(pageNumber);
                    const textContent = await page.getTextContent();
                    const lineBuckets = new Map();
                    for (const item of textContent.items) {
                        if (!item.str || !item.str.trim()) continue;
                        const x = item.transform ? item.transform[4] : 0;
                        const y = item.transform ? Math.round(item.transform[5] / 5) * 5 : 0;
                        if (!lineBuckets.has(y)) lineBuckets.set(y, []);
                        lineBuckets.get(y).push({ x, text: item.str.trim() });
                    }
                    const yPositions = Array.from(lineBuckets.keys()).sort((a, b) => b - a);
                    for (const y of yPositions) {
                        const line = lineBuckets.get(y).sort((a, b) => b.x - a.x);
                        fullText += line.map(part => part.text).join(' ') + '\n';
                    }
                }

                if (!fullText.trim()) {
                    alert(`الملف (${file.name}) لا يحتوي على نص قابل للاستخراج. قد يكون PDF ممسوحاً ضوئياً ويحتاج إلى OCR.`);
                    continue;
                }

                const parsed = parseOmanEvisaText(fullText);
                calculateNextSequenceNumbers();
                const nextId = String(db.nextTransitNo || (db.transitVisas.length + 1));
                let hasSavedPdf = false;
                try {
                    hasSavedPdf = await saveTransitPdfBlob(nextId, file, file.name);
                } catch (error) {
                    pdfSaveFailures++;
                    console.error('تعذر حفظ ملف PDF محليًا:', file.name, error);
                }
                const newVisa = {
                    id: nextId,
                    agent: 'Oman eVisa',
                    name: parsed.name,
                    passport: parsed.passport,
                    identity: 'زيارة',
                    requestNo: parsed.requestNo,
                    approvalDate: parsed.approvalDate,
                    appStatus: parsed.appStatus,
                    amount: 150,
                    paymentStatus: parsed.approvalDate ? 'تم الدفع والاصدار' : 'غير مدفوع',
                    hasSavedPdf,
                    rawText: parsed.rawText,
                    fileName: file.name,
                    date: new Date().toISOString().split('T')[0],
                    branch: currentUser ? (currentUser.branch || 'فرع عجمان') : 'فرع عجمان',
                    createdBy: author,
                    createdAt: nowStr,
                    auditLog: [{ action: `استخراج تلقائي من PDF (${file.name})`, user: author, time: nowStr }]
                };
                db.transitVisas.unshift(newVisa);
                addedCount++;
            } catch (err) {
                console.error('Error parsing PDF:', file.name, err);
                alert(`تعذر تحليل الملف (${file.name}): ${err.message || err}`);
            } finally {
                if (pdfDoc) await pdfDoc.destroy();
            }
        }
    } finally {
        if (progressBox) progressBox.classList.add('hidden');
    }

    if (addedCount > 0) {
        saveDB();
        refreshUI();
        alert(`تم تحليل واستخراج بيانات (${addedCount}) مستند بنجاح!`);
    }
    if (pdfSaveFailures > 0) {
        alert(`تم استخراج البيانات، لكن تعذر حفظ ملف PDF محليًا لعدد ${pdfSaveFailures} من الملفات.`);
    }
}

function loadSampleTransitVisas() {
    if (!db.transitVisas) db.transitVisas = [];
    const nowStr = getFormattedDateTime();
    const author = getCurrentUserName();
    calculateNextSequenceNumbers();
    let baseId = db.nextTransitNo || 1;

    const samples = [
        {
            id: String(baseId),
            agent: 'مباشر',
            name: 'عبدالله محمد سالم الكعبي',
            passport: 'P09845123',
            identity: 'زيارة',
            requestNo: '10008492',
            approvalDate: '20-11-2026',
            appStatus: 'صادرة',
            amount: 150,
            paymentStatus: 'تم الدفع والاصدار',
            rawText: `Royal Oman Police - eVisa
Application No: 10008492
Name: عبدالله محمد سالم الكعبي
Travel Document Number: P09845123
Approval Date: 20-11-2026`,
            date: new Date().toISOString().split('T')[0],
            branch: currentUser ? (currentUser.branch || 'فرع عجمان') : 'فرع عجمان',
            createdBy: author,
            createdAt: nowStr
        },
        {
            id: String(baseId + 1),
            agent: 'أبو خالد',
            name: 'فاطمة علي حسين المقطري',
            passport: '12457896',
            identity: 'مقيم',
            requestNo: '10008519',
            approvalDate: '',
            appStatus: 'قيد الانتظار',
            amount: 80,
            paymentStatus: 'غير مدفوع',
            rawText: `Royal Oman Police - Payment Receipt
Application No: 10008519
Name: فاطمة علي حسين المقطري
Travel Document Number: 12457896
Status: Payment Received - Pending Approval`,
            date: new Date().toISOString().split('T')[0],
            branch: currentUser ? (currentUser.branch || 'فرع عجمان') : 'فرع عجمان',
            createdBy: author,
            createdAt: nowStr
        }
    ];

    db.transitVisas.unshift(...samples);
    saveDB();
    refreshUI();
}

function onTransitIdentityChange() {
    const idType = document.getElementById('transitIdentity').value;
    const amountInp = document.getElementById('transitAmount');
    const amountLbl = document.getElementById('transitAmountLabel');
    if (idType === 'زيارة') {
        amountInp.min = 150;
        amountInp.max = 200;
        if (!document.getElementById('transitEditId').value) amountInp.value = 150;
        amountLbl.innerText = 'المبلغ (درهم - 150 إلى 200) *';
    } else {
        amountInp.min = 80;
        amountInp.max = 100;
        if (!document.getElementById('transitEditId').value) amountInp.value = 80;
        amountLbl.innerText = 'المبلغ (درهم - 80 إلى 100) *';
    }
}

async function handleSaveTransit(e) {
    e.preventDefault();
    if (!db.transitVisas) db.transitVisas = [];
    const editId = document.getElementById('transitEditId').value;
    const invNo = document.getElementById('transitInvNo').value.trim();
    const agent = document.getElementById('transitAgent').value.trim();
    const name = document.getElementById('transitName').value.trim();
    const passport = document.getElementById('transitPassport').value.trim();
    const identity = document.getElementById('transitIdentity').value;
    const requestNo = document.getElementById('transitRequestNo').value.trim();
    const approvalDate = (document.getElementById('transitApprovalDate')?.value || '').trim();
    const appStatus = approvalDate ? 'صادرة' : (document.getElementById('transitAppStatus')?.value || 'قيد الانتظار');
    const amount = parseFloat(document.getElementById('transitAmount').value) || 0;
    const nowStr = getFormattedDateTime();
    const author = getCurrentUserName();
    const existingVisa = editId
        ? db.transitVisas.find(visa => String(visa.id) === String(editId))
        : null;

    if (editId) {
        if (!existingVisa) {
            alert('تعذر العثور على سجل التأشيرة المراد تعديله.');
            return;
        }
        if (db.transitVisas.some(visa =>
            String(visa.id) === String(invNo) && String(visa.id) !== String(editId)
        )) {
            alert('رقم الفاتورة مسجل مسبقاً! يرجى اختيار رقم فاتورة آخر.');
            return;
        }
        if (existingVisa.hasSavedPdf && String(editId) !== String(invNo)) {
            try {
                const pdfMoved = await moveTransitPdfRecord(editId, invNo);
                if (!pdfMoved) {
                    existingVisa.hasSavedPdf = false;
                    alert('لم يتم العثور على ملف PDF في هذا المتصفح؛ سيتم حفظ التعديل دون إرفاق الملف.');
                }
            } catch (error) {
                console.error('تعذر نقل ملف PDF إلى رقم الفاتورة الجديد:', error);
                alert('تعذر نقل ملف PDF إلى رقم الفاتورة الجديد، لذلك لم يتم حفظ التعديل.');
                return;
            }
        }
        const idx = db.transitVisas.findIndex(x => String(x.id) === String(editId));
        if (idx !== -1) {
            let oldObj = db.transitVisas[idx];
            oldObj.id = invNo;
            oldObj.agent = agent;
            oldObj.name = name;
            oldObj.passport = passport;
            oldObj.identity = identity;
            oldObj.requestNo = requestNo;
            oldObj.approvalDate = approvalDate;
            oldObj.appStatus = appStatus;
            oldObj.amount = amount;
            if (!oldObj.auditLog) oldObj.auditLog = [{ action: 'إنشاء فاتورة تأشيرة عبور', user: oldObj.createdBy || author, time: oldObj.createdAt || nowStr }];
            oldObj.auditLog.push({ action: 'تعديل فاتورة تأشيرة عبور', user: author, time: nowStr });
        }
        alert('تم تحديث سجل تأشيرة العبور بنجاح!');
        resetTransitForm();
        document.getElementById('transitManualFormCard').classList.add('hidden');
    } else {
        if (db.transitVisas.some(x => String(x.id) === String(invNo))) {
            alert('رقم الفاتورة مسجل مسبقاً! يرجى اختيار رقم فاتورة آخر.');
            return;
        }
        const newVisa = {
            id: invNo,
            agent: agent,
            name: name,
            passport: passport,
            identity: identity,
            requestNo: requestNo,
            approvalDate: approvalDate,
            appStatus: appStatus,
            amount: amount,
            paymentStatus: approvalDate ? 'تم الدفع والاصدار' : 'غير مدفوع',
            date: new Date().toISOString().split('T')[0],
            branch: currentUser.branch || 'فرع عجمان',
            createdBy: author,
            createdAt: nowStr,
            auditLog: [{ action: 'إنشاء فاتورة تأشيرة عبور', user: author, time: nowStr }]
        };
        db.transitVisas.unshift(newVisa);
        alert('تم حفظ سجل تأشيرة العبور بنجاح!');
        resetTransitForm();
        document.getElementById('transitManualFormCard').classList.add('hidden');
    }

    saveDB();
    refreshUI();
}

function updateTransitInlineField(id, field, value) {
    if (!db.transitVisas) return;
    const idx = db.transitVisas.findIndex(x => String(x.id) === String(id));
    if (idx === -1) return;

    const item = db.transitVisas[idx];
    item[field] = value;

    if (field === 'approvalDate') {
        const trimmed = String(value || '').trim();
        item.appStatus = trimmed ? 'صادرة' : 'قيد الانتظار';
    }

    saveDB();
    if (field === 'approvalDate' || field === 'appStatus') {
        renderTransitTable();
    }
}

function updateTransitPaymentStatus(id, newStatus) {
    if (!db.transitVisas) return;
    const idx = db.transitVisas.findIndex(x => String(x.id) === String(id));
    if (idx === -1) return;

    const oldStatus = db.transitVisas[idx].paymentStatus;
    if (oldStatus !== newStatus && !canModifyFinancialsOrAccounts()) {
        alert('عذراً، تغيير حالة السداد مسموح فقط لمحمود، المدير العام، أو المحاسب!');
        refreshUI();
        return;
    }
    db.transitVisas[idx].paymentStatus = newStatus;
    const nowStr = getFormattedDateTime();
    const author = getCurrentUserName();
    if (!db.transitVisas[idx].auditLog) db.transitVisas[idx].auditLog = [];
    db.transitVisas[idx].auditLog.push({ action: `تحديث حالة السداد إلى: ${newStatus}`, user: author, time: nowStr });
    saveDB();
    refreshUI();
}

function editTransitVisa(id) {
    const item = (db.transitVisas || []).find(x => String(x.id) === String(id));
    if (!item) return;

    document.getElementById('transitManualFormCard').classList.remove('hidden');
    document.getElementById('transitEditId').value = item.id;
    document.getElementById('transitInvNo').value = item.id;
    document.getElementById('transitAgent').value = item.agent || '';
    document.getElementById('transitName').value = item.name || '';
    document.getElementById('transitPassport').value = item.passport || '';
    document.getElementById('transitIdentity').value = item.identity || 'زيارة';
    onTransitIdentityChange();
    document.getElementById('transitRequestNo').value = item.requestNo || '';
    if (document.getElementById('transitApprovalDate')) document.getElementById('transitApprovalDate').value = item.approvalDate || '';
    if (document.getElementById('transitAppStatus')) document.getElementById('transitAppStatus').value = item.appStatus || 'قيد الانتظار';
    document.getElementById('transitAmount').value = item.amount || 150;

    document.getElementById('transitFormTitle').innerText = `تعديل سجل تأشيرة العبور #${item.id}`;
    document.getElementById('transitSubmitBtn').innerText = 'حفظ التعديلات';

    const auditBox = document.getElementById('transitEditAuditBox');
    if (auditBox) {
        auditBox.classList.remove('hidden');
        renderAuditLogIntoBox(item.auditLog, item.createdBy, item.createdAt, 'transitEditAuditList');
    }

    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function resetTransitForm() {
    document.getElementById('transitForm').reset();
    document.getElementById('transitEditId').value = '';
    document.getElementById('transitIdentity').value = 'زيارة';
    onTransitIdentityChange();
    document.getElementById('transitFormTitle').innerText = 'إضافة / تعديل سجل تأشيرة عبور';
    document.getElementById('transitSubmitBtn').innerText = 'حفظ السجل';
    const auditBox = document.getElementById('transitEditAuditBox');
    if (auditBox) auditBox.classList.add('hidden');
    calculateNextSequenceNumbers();
}

function viewTransitRawText(id) {
    const item = (db.transitVisas || []).find(x => String(x.id) === String(id));
    if (!item) return;
    const pre = document.getElementById('transitRawTextContent');
    if (pre) {
        pre.innerText = item.rawText || `سجل يدوي:
الاسم: ${item.name}
رقم الطلب: ${item.requestNo}
الجواز: ${item.passport}
تاريخ الموافقة: ${item.approvalDate || 'غير متوفر'}`;
    }
    document.getElementById('transitRawTextModal').classList.remove('hidden');
}

function copySingleTransitRow(id) {
    const item = (db.transitVisas || []).find(x => String(x.id) === String(id));
    if (!item) return;
    const statusOrDate = item.approvalDate ? item.approvalDate : (item.appStatus || 'قيد الانتظار');
    const rowText = `${item.name}	${item.requestNo}	${item.passport}	${statusOrDate}`;
    navigator.clipboard.writeText(rowText).then(() => {
        alert(`تم نسخ بيانات (${item.name}) إلى الحافظة!`);
    });
}

function copyTransitTableToClipboard() {
    const list = getFilteredTransitList();
    if (list.length === 0) { alert('الجدول فارغ!'); return; }
    const header = ['الاسم بالعربية', 'رقم الطلب', 'رقم الجواز', 'تاريخ الموافقة / الحالة', 'المبلغ', 'حالة السداد'].join('	');
    const rows = list.map(item => [
        item.name,
        item.requestNo,
        item.passport,
        item.approvalDate ? item.approvalDate : (item.appStatus || 'قيد الانتظار'),
        item.amount,
        item.paymentStatus
    ].join('	'));
    navigator.clipboard.writeText([header, ...rows].join('\n')).then(() => {
        alert(`تم نسخ (${list.length}) صف إلى الحافظة بنجاح!`);
    });
}

function exportTransitCSV() {
    const list = getFilteredTransitList();
    const headers = ['رقم الفاتورة', 'الاسم بالعربية', 'رقم الطلب', 'رقم الجواز', 'تاريخ الموافقة', 'الحالة', 'الهوية', 'المبلغ', 'حالة السداد'];
    const rows = list.map(t => [
        t.id,
        `"${(t.name || '').replace(/"/g, '""')}"`,
        t.requestNo,
        t.passport,
        t.approvalDate || '',
        t.appStatus || (t.approvalDate ? 'صادرة' : 'قيد الانتظار'),
        t.identity,
        t.amount,
        t.paymentStatus
    ].join(','));
    const csvContent = '﻿' + [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `Oman_eVisa_Transit_${Date.now()}.csv`;
    link.click();
}

function printTransitTableOnly() {
    const list = getFilteredTransitList();
    const printWin = window.open('', '_blank', 'width=1000,height=700');
    if (!printWin) return;
    const rowsHtml = list.map((item, idx) => `
                <tr>
                    <td>${idx + 1}</td>
                    <td><strong>${item.name}</strong></td>
                    <td style="font-family:monospace;">${item.requestNo}</td>
                    <td style="font-family:monospace;">${item.passport}</td>
                    <td>${item.approvalDate ? `<strong style="color:#065f46;">${item.approvalDate}</strong>` : `<span style="color:#b45309;">${item.appStatus || 'قيد الانتظار'}</span>`}</td>
                    <td>${item.amount} AED</td>
                    <td>${item.paymentStatus}</td>
                </tr>
            `).join('');

    printWin.document.write(`
                <html dir="rtl" lang="ar">
                <head>
                    <title>كشف تأشيرات العبور - Oman eVisa</title>
                    <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;700;900&display=swap" rel="stylesheet">
                    <style>
                        body { font-family: 'Cairo', sans-serif; padding: 15px; color: #111; }
                        h2 { margin: 0 0 5px 0; color: #991b1b; }
                        table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 12px; }
                        th, td { border: 1px solid #cbd5e1; padding: 7px; text-align: right; }
                        th { background: #f1f5f9; font-weight: 800; }
                    </style>
                </head>
                <body onload="window.print(); window.close();">
                    <h2>شركة وادي بناء للنقل الدولي - كشف تأشيرات العبور (Oman eVisa)</h2>
                    <div style="font-size:11px; color:#555;">تاريخ الطباعة: ${new Date().toLocaleDateString('ar-AE')} | إجمالي السجلات: ${list.length}</div>
                    <table>
                        <thead>
                            <tr>
                                <th>م</th>
                                <th>الاسم الكامل بالعربية</th>
                                <th>رقم الطلب</th>
                                <th>رقم الجواز / الوثيقة</th>
                                <th>تاريخ الموافقة / الحالة</th>
                                <th>المبلغ</th>
                                <th>حالة السداد</th>
                            </tr>
                        </thead>
                        <tbody>${rowsHtml}</tbody>
                    </table>
                </body>
                </html>
            `);
    printWin.document.close();
}

async function clearAllTransitRecords() {
    if (!isMahmoudOrGeneralManager()) {
        alert('عذراً، مسح جميع السجلات متاح للمدير العام أو محمود فقط!');
        return;
    }
    if (!confirm('هل أنت متأكد من مسح جميع سجلات تأشيرات العبور وملفات PDF المحفوظة على هذا الجهاز؟')) return;
    const ids = new Set((db.transitVisas || []).map(visa => String(visa.id)));
    try {
        await deleteTransitPdfRecords([...ids]);
        db.transitVisas = db.transitVisas.filter(visa => !ids.has(String(visa.id)));
        saveDB();
        refreshUI();
    } catch (error) {
        console.error('تعذر حذف ملفات PDF المحفوظة:', error);
        alert('تعذر حذف ملفات PDF المحفوظة؛ لم يتم حذف سجلات التأشيرات.');
    }
}

function getFilteredTransitList() {
    let list = getFilteredData(db.transitVisas || []);
    const q = (document.getElementById('transitSearchInput')?.value || '').toLowerCase().trim();
    const stFilter = document.getElementById('transitStatusFilter')?.value || 'ALL';

    if (q) {
        list = list.filter(item =>
            (item.name && item.name.toLowerCase().includes(q)) ||
            (item.requestNo && String(item.requestNo).toLowerCase().includes(q)) ||
            (item.passport && String(item.passport).toLowerCase().includes(q)) ||
            (item.agent && item.agent.toLowerCase().includes(q))
        );
    }

    if (stFilter === 'APPROVED') {
        list = list.filter(item => item.approvalDate && String(item.approvalDate).trim() !== '');
    } else if (stFilter !== 'ALL') {
        list = list.filter(item => !item.approvalDate && (item.appStatus || 'قيد الانتظار') === stFilter);
    }

    list.sort(compareInvoiceIdsDesc);
    return list;
}

function renderTransitTable() {
    const tbody = document.querySelector('#transitTable tbody');
    if (!tbody) return;
    tbody.innerHTML = '';

    const list = getFilteredTransitList();
    const badge = document.getElementById('transitTotalBadge');
    if (badge) badge.innerText = `${list.length} سجلات`;

    const canEditPay = canModifyFinancialsOrAccounts();

    if (list.length === 0) {
        tbody.innerHTML = `<tr><td colspan="8" class="text-center text-zinc-500 py-6">لا توجد سجلات مطابقة. اسحب ملفات PDF للتأشيرات أعلاه أو اضغط على "تحميل بيانات تجريبية".</td></tr>`;
        return;
    }

    list.forEach((item) => {
        const realIdx = (db.transitVisas || []).findIndex(x => String(x.id) === String(item.id));
        const idArg = JSON.stringify(String(item.id)).replace(/</g, '\\u003c');
        const hasApproval = item.approvalDate && String(item.approvalDate).trim() !== '';
        const currentAppStatus = item.appStatus || 'قيد الانتظار';

        let appStatusBadgeColor = 'bg-amber-950 text-amber-300 border-amber-600';
        if (currentAppStatus === 'معادة') appStatusBadgeColor = 'bg-sky-950 text-sky-300 border-sky-600';
        else if (currentAppStatus === 'مرفوضة') appStatusBadgeColor = 'bg-red-950 text-red-300 border-red-600';

        const approvalOrStatusHtml = hasApproval
            ? `<div class="flex items-center gap-1">
                           <span class="text-emerald-400 text-xs"><i class="fa-solid fa-circle-check"></i></span>
                           <input type="text" value="${item.approvalDate}" onchange="updateTransitInlineField('${item.id}', 'approvalDate', this.value)" title="تعديل تاريخ الموافقة أو مسحه لتحويله لحالة انتظار" class="bg-emerald-950/60 border border-emerald-600/50 text-emerald-300 font-bold rounded-lg px-2 py-1 text-xs w-28 text-center outline-none">
                       </div>`
            : `<select onchange="updateTransitInlineField('${item.id}', 'appStatus', this.value)" class="border rounded-lg px-2.5 py-1 text-xs font-bold outline-none ${appStatusBadgeColor}">
                           <option value="قيد الانتظار" ${currentAppStatus === 'قيد الانتظار' ? 'selected' : ''}>⏳ قيد الانتظار</option>
                           <option value="معادة" ${currentAppStatus === 'معادة' ? 'selected' : ''}>🔄 معادة</option>
                           <option value="مرفوضة" ${currentAppStatus === 'مرفوضة' ? 'selected' : ''}>❌ مرفوضة</option>
                       </select>`;

        const statusVal = item.paymentStatus || 'غير مدفوع';
        let payStyle = 'bg-red-950 text-red-300 border-red-700';
        if (statusVal === 'تم الدفع والاصدار') payStyle = 'bg-emerald-950 text-emerald-300 border-emerald-600';
        else if (statusVal === 'اجل') payStyle = 'bg-amber-950 text-amber-300 border-amber-600';

        const payControl = canEditPay
            ? `<select onchange="updateTransitPaymentStatus('${item.id}', this.value)" class="border rounded-lg px-2 py-1 text-xs font-bold outline-none ${payStyle}">
                            <option value="تم الدفع والاصدار" ${statusVal === 'تم الدفع والاصدار' ? 'selected' : ''}>تم الدفع والاصدار</option>
                            <option value="اجل" ${statusVal === 'اجل' ? 'selected' : ''}>اجل</option>
                            <option value="غير مدفوع" ${statusVal === 'غير مدفوع' ? 'selected' : ''}>غير مدفوع</option>
                       </select>`
            : `<span class="border rounded-lg px-2 py-1 text-xs font-bold inline-block ${payStyle}">${statusVal}</span>`;
        const documentButton = item.hasSavedPdf
            ? `<button type="button" onclick="viewSavedVisaPdf(${idArg})" title="عرض ملف PDF المحفوظ على هذا الجهاز" class="bg-rose-950 hover:bg-rose-900 text-rose-300 border border-rose-700/60 px-2 py-1 rounded text-xs"><i class="fa-solid fa-file-pdf"></i></button>`
            : `<button type="button" onclick="viewTransitRawText(${idArg})" title="معاينة النص الخام للمستند" class="bg-zinc-800 hover:bg-zinc-700 text-sky-400 px-2 py-1 rounded text-xs"><i class="fa-solid fa-eye"></i></button>`;

        tbody.insertRow().innerHTML = `
                    <td><strong class="text-gold">#${item.id}</strong></td>
                    <td>
                        <input type="text" value="${item.name || ''}" onchange="updateTransitInlineField('${item.id}', 'name', this.value)" class="bg-transparent hover:bg-zinc-900 focus:bg-zinc-900 border border-transparent focus:border-gold rounded px-2 py-1 text-xs font-bold text-zinc-100 w-full min-w-[160px] outline-none">
                    </td>
                    <td>
                        <input type="text" value="${item.requestNo || ''}" onchange="updateTransitInlineField('${item.id}', 'requestNo', this.value)" class="bg-zinc-900/80 border border-zinc-700 focus:border-gold rounded px-2 py-1 text-xs font-mono text-amber-300 font-bold w-28 outline-none">
                    </td>
                    <td>
                        <input type="text" value="${item.passport || ''}" onchange="updateTransitInlineField('${item.id}', 'passport', this.value)" class="bg-zinc-900/80 border border-zinc-700 focus:border-gold rounded px-2 py-1 text-xs font-mono text-zinc-200 w-28 outline-none">
                    </td>
                    <td>${approvalOrStatusHtml}</td>
                    <td class="whitespace-nowrap">
                        <span class="bg-indigo-950 text-indigo-300 px-2 py-0.5 rounded text-[11px] font-bold ml-1">${item.identity || 'زيارة'}</span>
                        <strong class="text-emerald-400 text-xs">${item.amount} AED</strong>
                    </td>
                    <td>${payControl}</td>
                    <td class="space-x-1 space-x-reverse whitespace-nowrap no-print">
                        ${documentButton}
                        <button type="button" onclick="copySingleTransitRow(${idArg})" title="نسخ الصف" class="bg-zinc-800 hover:bg-zinc-700 text-indigo-400 px-2 py-1 rounded text-xs"><i class="fa-solid fa-copy"></i></button>
                        <button type="button" onclick="editTransitVisa(${idArg})" title="تعديل كامل" class="bg-amber-600 text-black px-2 py-1 rounded text-xs font-bold"><i class="fa-solid fa-pen"></i></button>
                        <button type="button" onclick="deleteRecord('transitVisas', ${realIdx})" title="حذف" class="bg-red-900 text-white px-2 py-1 rounded text-xs"><i class="fa-solid fa-trash"></i></button>
                    </td>
                `;
    });
}

function exportTransitExcel() {
    const list = getFilteredTransitList().map(t => ({
        'رقم الفاتورة': t.id,
        'الاسم بالعربية': t.name,
        'رقم الطلب': t.requestNo,
        'رقم الجواز': t.passport,
        'تاريخ الموافقة': t.approvalDate || '',
        'الحالة': t.appStatus || (t.approvalDate ? 'صادرة' : 'قيد الانتظار'),
        'الوكيل': t.agent,
        'الهوية': t.identity,
        'المبلغ': t.amount,
        'حالة السداد': t.paymentStatus
    }));
    const ws = XLSX.utils.json_to_sheet(list);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'TransitVisas');
    XLSX.writeFile(wb, `Oman_eVisa_Transit_${Date.now()}.xlsx`);
}

// ================= الإدارة المالية وسندات القبض والذمم =================
function handleSaveVoucher(e) {
    e.preventDefault();
    if (!canModifyFinancialsOrAccounts()) { alert('غير مصرح لك بالتعديل في الحسابات!'); return; }
    const v = {
        id: Date.now().toString(),
        type: document.getElementById('vType').value,
        date: document.getElementById('vDate').value,
        amount: parseFloat(document.getElementById('vAmount').value) || 0,
        receiver: document.getElementById('vReceiver').value.trim(),
        desc: document.getElementById('vDesc').value,
        user: getCurrentUserName(),
        createdBy: getCurrentUserName(),
        branch: currentUser.branch || 'فرع عجمان'
    };
    db.vouchers.unshift(v);
    saveDB();
    document.getElementById('voucherForm').reset();
    document.getElementById('vDate').value = new Date().toISOString().split('T')[0];
    refreshUI();
}

function renderVouchersTable() {
    const tbody = document.querySelector('#vouchersTable tbody');
    tbody.innerHTML = '';
    const filteredVouchers = getFilteredData(db.vouchers);
    filteredVouchers.forEach((v) => {
        const realIdx = db.vouchers.findIndex(x => x.id === v.id);
        const badge = v.type === 'قبض' ? '<span class="bg-emerald-950 text-emerald-400 px-2 py-0.5 rounded font-bold">سند قبض</span>' : '<span class="bg-red-950 text-red-400 px-2 py-0.5 rounded font-bold">سند صرف</span>';
        tbody.insertRow().innerHTML = `
                    <td>${badge}</td>
                    <td>${v.date}</td>
                    <td><strong>${v.receiver || '-'}</strong></td>
                    <td>${v.desc}</td>
                    <td class="font-bold">${v.amount} AED</td>
                    <td><span class="bg-zinc-800 text-zinc-300 px-2 py-0.5 rounded text-xs">${v.branch || 'فرع عجمان'}</span></td>
                    <td><button onclick="deleteRecord('vouchers', ${realIdx})" class="text-red-400 hover:text-red-300"><i class="fa-solid fa-trash"></i></button></td>
                `;
    });
}

function handleSaveDebtInvoice(e) {
    e.preventDefault();
    if (!canModifyFinancialsOrAccounts()) { alert('غير مصرح لك بالتعديل في الحسابات!'); return; }
    const subTotal = parseFloat(document.getElementById('debtInvSubTotal').value) || 0;
    const paid = parseFloat(document.getElementById('debtInvPaidAmount').value) || 0;
    const rem = parseFloat(document.getElementById('debtInvNetTotal').value) || (subTotal - paid);
    const dId = document.getElementById('debtInvNo').value.trim();
    const nowStr = getFormattedDateTime();
    const author = getCurrentUserName();

    const debtInv = {
        id: dId,
        date: document.getElementById('debtInvDate').value,
        customerName: document.getElementById('debtInvCustomerName').value,
        customerPhone: document.getElementById('debtInvCustomerPhone').value,
        customerAddress: document.getElementById('debtInvCustomerAddress').value,
        subTotal: subTotal,
        paid: paid,
        remaining: rem,
        branch: currentUser.branch || 'فرع عجمان',
        createdBy: author,
        createdAt: nowStr,
        auditLog: [{ action: 'إنشاء فاتورة آجل', user: author, time: nowStr }]
    };
    db.debtInvoices.unshift(debtInv);
    saveDB();
    document.getElementById('debtInvoiceForm').reset();
    switchFinancialSubTab('debts');
    refreshUI();
    previewDebtInvoice(dId);
}

function previewDebtInvoice(id) {
    const d = db.debtInvoices.find(x => String(x.id) === String(id));
    if (!d) return;
    currentPreviewDebt = d;
    document.getElementById('imgDebtInvCode').innerText = `#${d.id}`;
    document.getElementById('imgDebtName').innerText = d.customerName;
    document.getElementById('imgDebtPhone').innerText = d.customerPhone;
    document.getElementById('imgDebtAddress').innerText = d.customerAddress || '-';
    document.getElementById('imgDebtDate').innerText = d.date;
    document.getElementById('imgDebtSubTotal').innerText = d.subTotal;
    document.getElementById('imgDebtPaid').innerText = d.paid;
    document.getElementById('imgDebtNetTotal').innerText = `${d.remaining} AED`;
    document.getElementById('debtInvPreviewModal').classList.remove('hidden');
}

function renderDebtInvoicesTable() {
    const tbody = document.querySelector('#debtInvoicesTable tbody');
    tbody.innerHTML = '';
    let filteredDebts = getFilteredData(db.debtInvoices);
    filteredDebts.sort(compareInvoiceIdsDesc);
    filteredDebts.forEach((d) => {
        const realIdx = db.debtInvoices.findIndex(x => String(x.id) === String(d.id));
        tbody.insertRow().innerHTML = `
                    <td><strong class="text-gold">#${d.id}</strong></td>
                    <td>${d.date}</td>
                    <td>${d.customerName}</td>
                    <td>${d.customerPhone}</td>
                    <td>${d.subTotal} AED</td>
                    <td class="text-emerald-400">${d.paid} AED</td>
                    <td class="text-amber-400 font-bold">${d.remaining} AED</td>
                    <td><span class="bg-zinc-800 text-zinc-300 px-2 py-0.5 rounded text-xs">${d.branch || 'فرع عجمان'}</span></td>
                    <td class="space-x-1 space-x-reverse">
                        <button onclick="previewDebtInvoice('${d.id}')" class="bg-red-600 text-white px-2 py-1 rounded text-xs font-bold"><i class="fa-solid fa-file-pdf"></i> PDF</button>
                        <button onclick="deleteRecord('debtInvoices', ${realIdx})" class="bg-red-900 text-white px-2 py-1 rounded text-xs"><i class="fa-solid fa-trash"></i></button>
                    </td>
                `;
    });
}

function renderFinancials() {
    const filteredPass = getFilteredData(db.passengers);
    const filteredCargo = getFilteredData(db.cargo);
    const filteredVouchers = getFilteredData(db.vouchers);
    const filteredDrivers = getFilteredData(db.drivers);

    const ticketPaidRev = filteredPass.filter(p => p.payMethod === 'مدفوع').reduce((s, p) => s + (p.fare || 0), 0);
    const cargoPaidRev = filteredCargo.filter(c => c.paymentStatus === 'مدفوع').reduce((s, c) => s + c.grandTotal, 0);
    const transitPaidRev = getFilteredData(db.transitVisas || []).filter(t => t.paymentStatus === 'تم الدفع والاصدار').reduce((s, t) => s + (t.amount || 0), 0);
    const totalRev = ticketPaidRev + cargoPaidRev + transitPaidRev;

    const driverExp = filteredDrivers.reduce((s, d) => s + (d.totalExpenses || 0), 0);
    const voucherExp = filteredVouchers.filter(v => v.type === 'صرف').reduce((s, v) => s + v.amount, 0);
    const voucherRec = filteredVouchers.filter(v => v.type === 'قبض').reduce((s, v) => s + v.amount, 0);

    document.getElementById('finRevSum').innerText = `${totalRev} AED`;
    document.getElementById('finDriverExpSum').innerText = `${driverExp} AED`;
    document.getElementById('finExpensesSum').innerText = `${voucherExp} AED`;
    document.getElementById('finNetBoxSum').innerText = `${(totalRev + voucherRec) - (driverExp + voucherExp)} AED`;

    renderDepartedTripsFinanceTable();
    renderDailyCashClosingReport();
}

// ================= إغلاق الصندوق اليومي وتصفية الوردية =================
function renderDailyCashClosingReport() {
    const dateInp = document.getElementById('dailyCloseDate');
    if (!dateInp) return;
    const targetDate = dateInp.value || new Date().toISOString().split('T')[0];

    const filteredPass = getFilteredData(db.passengers).filter(p => p.date === targetDate && p.payMethod === 'مدفوع');
    const filteredCargo = getFilteredData(db.cargo).filter(c => c.date === targetDate && c.paymentStatus === 'مدفوع');
    const filteredTransit = getFilteredData(db.transitVisas || []).filter(t => t.date === targetDate && t.paymentStatus === 'تم الدفع والاصدار');
    const filteredVouchers = getFilteredData(db.vouchers).filter(v => v.date === targetDate);
    const filteredDrivers = getFilteredData(db.drivers).filter(d => d.date === targetDate);

    const tktPaid = filteredPass.reduce((s, p) => s + (p.fare || 0), 0);
    const crgPaid = filteredCargo.reduce((s, c) => s + (c.grandTotal || 0), 0);
    const trsPaid = filteredTransit.reduce((s, t) => s + (t.amount || 0), 0);
    const vRec = filteredVouchers.filter(v => v.type === 'قبض').reduce((s, v) => s + (v.amount || 0), 0);
    const vExp = filteredVouchers.filter(v => v.type === 'صرف').reduce((s, v) => s + (v.amount || 0), 0);
    const dExp = filteredDrivers.reduce((s, d) => s + (d.totalExpenses || 0), 0);

    const otherIn = trsPaid + vRec;
    const totalOut = vExp + dExp;
    const netCash = (tktPaid + crgPaid + otherIn) - totalOut;

    if (document.getElementById('dcTicketsPaid')) document.getElementById('dcTicketsPaid').innerText = `${tktPaid} AED`;
    if (document.getElementById('dcCargoPaid')) document.getElementById('dcCargoPaid').innerText = `${crgPaid} AED`;
    if (document.getElementById('dcOtherIn')) document.getElementById('dcOtherIn').innerText = `${otherIn} AED`;
    if (document.getElementById('dcTotalOut')) document.getElementById('dcTotalOut').innerText = `${totalOut} AED`;
    if (document.getElementById('dcNetCash')) document.getElementById('dcNetCash').innerText = `${netCash} AED`;
}

function exportDailyClosingPDF() {
    const targetDate = document.getElementById('dailyCloseDate')?.value || new Date().toISOString().split('T')[0];
    exportToPDF('dailyClosingCaptureArea', `WadiBina_DailyCashClosing_${targetDate}`);
}

// ================= طباعة حرارية 80mm والباركود وإشعارات الواتساب الذكية =================
function printThermalReceipt(type) {
    const printWin = window.open('', '_blank', 'width=380,height=650');
    if (!printWin) {
        alert('يرجى السماح بالنوافذ المنبثقة للطباعة الحرارية!');
        return;
    }
    let bodyHtml = '';
    if (type === 'ticket' && currentPreviewTicket) {
        const t = currentPreviewTicket;
        bodyHtml = `
                    <div style="text-align:center; border-bottom:1px dashed #000; padding-bottom:6px; margin-bottom:6px;">
                        <h3 style="margin:0; font-size:15px;">شركة وادي بناء للنقل الدولي</h3>
                        <p style="margin:2px 0; font-size:11px;">إيصال تذكرة سفر ركاب</p>
                        <strong style="font-size:16px;">بوليصة #${t.id}</strong>
                    </div>
                    <div style="font-size:12px; line-height:1.6;">
                        <div><strong>الراكب:</strong> ${t.name}</div>
                        <div><strong>الهاتف:</strong> ${t.phone}</div>
                        <div><strong>الجواز:</strong> ${t.passport}</div>
                        <div><strong>المسار:</strong> ${t.origin} ➔ ${t.destination}</div>
                        <div><strong>التاريخ:</strong> ${t.date}</div>
                        <div><strong>الحضور:</strong> ${t.reportingTime || '-'}</div>
                        <div style="border-top:1px dashed #000; margin-top:6px; padding-top:6px; font-size:14px;">
                            <strong>المبلغ: ${t.fare} AED</strong> (${t.payMethod})
                        </div>
                    </div>
                `;
    } else if (type === 'cargo' && currentPreviewCargo) {
        const c = currentPreviewCargo;
        const itemsHtml = (c.items || []).map(it => `<div>• ${it.desc} (×${it.qty}) - ${it.price} AED</div>`).join('');
        bodyHtml = `
                    <div style="text-align:center; border-bottom:1px dashed #000; padding-bottom:6px; margin-bottom:6px;">
                        <h3 style="margin:0; font-size:15px;">شركة وادي بناء للنقل الدولي</h3>
                        <p style="margin:2px 0; font-size:11px;">إيصال شحن أمتعة وبضائع</p>
                        <strong style="font-size:16px;">فاتورة #${c.id}</strong>
                    </div>
                    <div style="font-size:12px; line-height:1.6;">
                        <div><strong>المرسل:</strong> ${c.sender} (${c.senderPhone})</div>
                        <div><strong>المستلم:</strong> ${c.receiver} (${c.receiverPhone})</div>
                        <div><strong>العنوان:</strong> ${c.receiverAddress || '-'}</div>
                        <div style="border-top:1px dashed #000; margin:4px 0; padding-top:4px;">
                            <strong>الأصناف:</strong>
                            ${itemsHtml}
                        </div>
                        <div style="border-top:1px dashed #000; margin-top:6px; padding-top:6px; font-size:14px;">
                            <strong>الإجمالي: ${c.grandTotal} AED</strong> (${c.paymentStatus})
                        </div>
                    </div>
                `;
    }
    printWin.document.write(`
                <html dir="rtl">
                <head><title>طباعة حرارية 80mm</title>
                <style>@page { size: 80mm auto; margin: 3mm; } body { font-family: 'Cairo', Tahoma, sans-serif; width: 74mm; margin: 0 auto; color: #000; }</style>
                </head>
                <body onload="window.print(); window.close();">
                    ${bodyHtml}
                    <div style="text-align:center; font-size:10px; border-top:1px dashed #000; margin-top:8px; padding-top:6px;">
                        عجمان: 0508200749 | بني ياس: 0508200754 | عدن: 0783424999
                    </div>
                </body></html>
            `);
    printWin.document.close();
}

function sendTripReminderWhatsApp() {
    if (!currentPreviewTicket) return;
    const t = currentPreviewTicket;
    const targetPhone = formatPhoneForWhatsApp(t.phone);
    if (!targetPhone) { alert('رقم هاتف الراكب غير مسجل!'); return; }
    const msg = `مرحباً أ/ ${t.name}،\nنذكركم بموعد رحلتكم مع *شركة وادي بناء للنقل الدولي*:\n• رقم التذكرة: #${t.id}\n• المسار: ${t.origin} ➔ ${t.destination}\n• تاريخ الرحلة: ${t.date}\n• وقت الحضور المعتمد: ${t.reportingTime || '4:00 عصراً'}\nنتمنى لكم رحلة سعيدة وآمنة.`;
    window.open(`https://wa.me/${targetPhone}?text=${encodeURIComponent(msg)}`, '_blank');
}

function sendCargoReceiverWhatsApp() {
    if (!currentPreviewCargo) return;
    const c = currentPreviewCargo;
    const targetPhone = formatPhoneForWhatsApp(c.receiverPhone);
    if (!targetPhone) { alert('رقم هاتف المستلم غير مسجل!'); return; }
    const itemsSummary = (c.items || []).map(i => `${i.desc} (${i.qty})`).join('، ');
    const msg = `مرحباً أ/ ${c.receiver}،\nتم تسجيل شحنة باسمكم لدى *شركة وادي بناء للنقل الدولي*:\n• رقم الشحنة: #${c.id}\n• المرسل: ${c.sender}\n• المحتويات: ${itemsSummary}\n• حالة الدفع: ${c.paymentStatus} (${c.grandTotal} AED)\nسنوافيكم فور وصول الشحنة بإذن الله.`;
    window.open(`https://wa.me/${targetPhone}?text=${encodeURIComponent(msg)}`, '_blank');
}

// ================= عرض تفاصيل الرحلة (التفرع: التذاكر / فواتير الشحن + إدارة الرحلات المغادرة) =================
let activeTripModalId = null;
let activeTripModalMode = 'ops'; // 'ops' أو 'finance'

function openTripDetailsModal(tripId, mode = 'ops') {
    const trip = (db.trips || []).find(t => String(t.id) === String(tripId));
    if (!trip) return;

    if (trip.status === 'غادرت الرحلة' && mode !== 'finance') {
        alert('هذه الرحلة غادرت! تم نقل عرض وإضافة تذاكرها وفواتيرها إلى قسم الإدارة المالية للمدير العام والمحاسب فقط.');
        return;
    }

    if (mode === 'finance' && !canModifyFinancialsOrAccounts()) {
        alert('عذراً، هذا العرض مخصص للإدارة المالية (المدير العام / المحاسب / محمود) فقط!');
        return;
    }

    activeTripModalId = trip.id;
    activeTripModalMode = mode;

    document.getElementById('tripDetailsModalTitle').innerText = mode === 'finance'
        ? `إدارة حسابات وتذاكر وفواتير الرحلة المغادرة (${trip.route})`
        : `تفاصيل وحجوزات الرحلة (${trip.route})`;
    document.getElementById('tripDetailsModalSub').innerText = `التاريخ: ${trip.date || '-'} | الباص والسائق: ${trip.busInfo || '-'} | الحالة: ${trip.status || 'مجدولة'}`;

    // إظهار أزرار إضافة تذكرة/فاتورة لرحلة غادرت حصرياً في الإدارة المالية
    const financeAddBar = document.getElementById('departedTripFinanceAddBar');
    if (financeAddBar) {
        if (mode === 'finance' && trip.status === 'غادرت الرحلة' && canModifyFinancialsOrAccounts()) {
            financeAddBar.classList.remove('hidden');
        } else {
            financeAddBar.classList.add('hidden');
        }
    }

    const tripTickets = (db.passengers || []).filter(p => String(p.tripId) === String(trip.id));
    const tripCargo = (db.cargo || []).filter(c => String(c.tripId) === String(trip.id));

    document.getElementById('tripBranchTktCount').innerText = tripTickets.length;
    document.getElementById('tripBranchCargoCount').innerText = tripCargo.length;

    // ملخص مالي في وضع الإدارة المالية
    const finBar = document.getElementById('tripFinancialSummaryBar');
    if (mode === 'finance') {
        finBar.classList.remove('hidden');
        const tktSum = tripTickets.reduce((s, p) => s + (parseFloat(p.fare) || 0), 0);
        const cargoSum = tripCargo.reduce((s, c) => s + (parseFloat(c.grandTotal) || 0), 0);
        const paidTkt = tripTickets.filter(p => p.payMethod === 'مدفوع').reduce((s, p) => s + (parseFloat(p.fare) || 0), 0);
        const paidCargo = tripCargo.filter(c => c.paymentStatus === 'مدفوع').reduce((s, c) => s + (parseFloat(c.grandTotal) || 0), 0);
        document.getElementById('tripFinTktTotal').innerText = `${tktSum} AED (مدفوع: ${paidTkt})`;
        document.getElementById('tripFinCargoTotal').innerText = `${cargoSum} AED (مدفوع: ${paidCargo})`;
        document.getElementById('tripFinGrandTotal').innerText = `${paidTkt + paidCargo} AED / ${tktSum + cargoSum} AED`;
    } else {
        finBar.classList.add('hidden');
    }

    renderTripBranchTables(tripTickets, tripCargo, mode);
    switchTripDetailsBranch('tickets');
    document.getElementById('tripDetailsModal').classList.remove('hidden');
}

function openAddTicketForDepartedTrip() {
    if (!activeTripModalId || !canModifyFinancialsOrAccounts()) return;
    const targetTripId = activeTripModalId;
    closeModal('tripDetailsModal');
    financeOverrideDepartedTripId = targetTripId;
    switchTab('passengers');
    resetPassengerForm();
    populateTripsDropdown();
    const sel = document.getElementById('passTripSelect');
    if (sel) {
        sel.value = targetTripId;
        onTripSelectedForTicket();
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function openAddCargoForDepartedTrip() {
    if (!activeTripModalId || !canModifyFinancialsOrAccounts()) return;
    const targetTripId = activeTripModalId;
    closeModal('tripDetailsModal');
    financeOverrideDepartedTripId = targetTripId;
    switchTab('cargo');
    resetCargoForm();
    populateTripsDropdown();
    const sel = document.getElementById('cargoTripSelect');
    if (sel) {
        sel.value = targetTripId;
        onTripSelectedForCargo();
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function switchTripDetailsBranch(branch) {
    const btnTkt = document.getElementById('btnTripSubTickets');
    const btnCrg = document.getElementById('btnTripSubCargo');
    const boxTkt = document.getElementById('tripBranchTicketsContainer');
    const boxCrg = document.getElementById('tripBranchCargoContainer');

    if (branch === 'tickets') {
        btnTkt.className = "py-3 px-4 rounded-xl text-xs font-extrabold flex items-center justify-center gap-2 transition gold-gradient-bg text-black shadow";
        btnCrg.className = "py-3 px-4 rounded-xl text-xs font-extrabold flex items-center justify-center gap-2 transition bg-zinc-800 text-zinc-300 hover:text-gold border border-zinc-700";
        boxTkt.classList.remove('hidden');
        boxCrg.classList.add('hidden');
    } else {
        btnCrg.className = "py-3 px-4 rounded-xl text-xs font-extrabold flex items-center justify-center gap-2 transition gold-gradient-bg text-black shadow";
        btnTkt.className = "py-3 px-4 rounded-xl text-xs font-extrabold flex items-center justify-center gap-2 transition bg-zinc-800 text-zinc-300 hover:text-gold border border-zinc-700";
        boxCrg.classList.remove('hidden');
        boxTkt.classList.add('hidden');
    }
}

function renderTripBranchTables(tripTickets, tripCargo, mode) {
    const tktHead = document.getElementById('tripBranchTicketsHead');
    const tktBody = document.getElementById('tripBranchTicketsBody');
    const crgHead = document.getElementById('tripBranchCargoHead');
    const crgBody = document.getElementById('tripBranchCargoBody');

    const isFin = mode === 'finance';

    tktHead.innerHTML = `
                <tr>
                    <th>رقم التذكرة</th>
                    <th>الراكب الرئيسي</th>
                    <th>الهاتف</th>
                    <th>الجواز</th>
                    <th>المرافقون</th>
                    <th>المسار</th>
                    <th>المبلغ</th>
                    <th>حالة السداد</th>
                    <th>إجراءات</th>
                </tr>
            `;
    tktBody.innerHTML = '';
    if (tripTickets.length === 0) {
        tktBody.innerHTML = `<tr><td colspan="9" class="text-center text-zinc-500 py-4">لا توجد تذاكر مسجلة لهذه الرحلة</td></tr>`;
    } else {
        tripTickets.forEach(p => {
            const extraText = (p.extraPassengers && p.extraPassengers.length > 0)
                ? p.extraPassengers.map((ex, i) => `#${ex.ticketNo || (p.id + '-' + (i + 1))} ${ex.name}`).join('، ')
                : '-';
            const payCell = isFin
                ? `<select onchange="updateTripTicketPaymentFromFinance('${p.id}', this.value)" class="bg-zinc-900 border border-gold text-gold rounded px-2 py-1 text-xs font-bold">
                                <option value="مدفوع" ${p.payMethod === 'مدفوع' ? 'selected' : ''}>مدفوع</option>
                                <option value="الدفع عند الباص" ${p.payMethod === 'الدفع عند الباص' ? 'selected' : ''}>الدفع عند الباص</option>
                                <option value="مؤجل باليمن" ${p.payMethod === 'مؤجل باليمن' ? 'selected' : ''}>مؤجل باليمن</option>
                           </select>`
                : `<span class="bg-amber-950 text-amber-300 px-2 py-0.5 rounded text-xs font-bold">${p.payMethod}</span>`;

            tktBody.insertRow().innerHTML = `
                        <td><strong class="text-gold">#${p.id}</strong></td>
                        <td><strong>${p.name}</strong></td>
                        <td>${p.phone}</td>
                        <td class="font-mono text-xs">${p.passport}</td>
                        <td class="text-xs text-amber-300">${extraText}</td>
                        <td>${p.origin} ➔ ${p.destination}</td>
                        <td class="font-bold text-emerald-400">${p.fare} AED</td>
                        <td>${payCell}</td>
                        <td class="space-x-1 space-x-reverse">
                            <button onclick="previewTicketImage('${p.id}')" class="bg-red-600 text-white px-2 py-1 rounded text-xs font-bold"><i class="fa-solid fa-file-pdf"></i></button>
                            ${isFin ? `<button onclick="closeModal('tripDetailsModal'); switchTab('passengers'); editPassenger('${p.id}');" class="bg-amber-600 text-black px-2 py-1 rounded text-xs font-bold"><i class="fa-solid fa-pen"></i></button>` : ''}
                        </td>
                    `;
        });
    }

    crgHead.innerHTML = `
                <tr>
                    <th>رقم الفاتورة</th>
                    <th>المرسل</th>
                    <th>المستلم</th>
                    <th>الأصناف</th>
                    <th>المبلغ</th>
                    <th>حالة السداد</th>
                    <th>إجراءات</th>
                </tr>
            `;
    crgBody.innerHTML = '';
    if (tripCargo.length === 0) {
        crgBody.innerHTML = `<tr><td colspan="7" class="text-center text-zinc-500 py-4">لا توجد فواتير شحن مرتبطة بهذه الرحلة</td></tr>`;
    } else {
        tripCargo.forEach(c => {
            const itemsDesc = (c.items || []).map(i => `${i.desc} (${i.qty})`).join(' + ');
            const payCell = isFin
                ? `<select onchange="updateTripCargoPaymentFromFinance('${c.id}', this.value)" class="bg-zinc-900 border border-gold text-gold rounded px-2 py-1 text-xs font-bold">
                                <option value="مدفوع" ${c.paymentStatus === 'مدفوع' ? 'selected' : ''}>مدفوع</option>
                                <option value="أجل بالامارات" ${c.paymentStatus === 'أجل بالامارات' ? 'selected' : ''}>أجل بالامارات</option>
                                <option value="الدفع باليمن" ${c.paymentStatus === 'الدفع باليمن' ? 'selected' : ''}>الدفع باليمن</option>
                                <option value="مؤجل باليمن" ${c.paymentStatus === 'مؤجل باليمن' ? 'selected' : ''}>مؤجل باليمن</option>
                           </select>`
                : `<span class="bg-indigo-950 text-indigo-300 px-2 py-0.5 rounded text-xs font-bold">${c.paymentStatus}</span>`;

            crgBody.insertRow().innerHTML = `
                        <td><strong class="text-gold">#${c.id}</strong></td>
                        <td><strong>${c.sender}</strong></td>
                        <td>${c.receiver} (${c.receiverAddress || '-'})</td>
                        <td class="text-xs">${itemsDesc}</td>
                        <td class="font-bold text-emerald-400">${c.grandTotal} AED</td>
                        <td>${payCell}</td>
                        <td class="space-x-1 space-x-reverse">
                            <button onclick="previewCargoImage('${c.id}')" class="bg-red-600 text-white px-2 py-1 rounded text-xs font-bold"><i class="fa-solid fa-file-pdf"></i></button>
                            ${isFin ? `<button onclick="closeModal('tripDetailsModal'); switchTab('cargo'); editCargo('${c.id}');" class="bg-amber-600 text-black px-2 py-1 rounded text-xs font-bold"><i class="fa-solid fa-pen"></i></button>` : ''}
                        </td>
                    `;
        });
    }
}

function updateTripTicketPaymentFromFinance(ticketId, newPayMethod) {
    if (!canModifyFinancialsOrAccounts()) {
        alert('عذراً، تعديل السداد متاح للإدارة المالية والمدير العام والمحاسب فقط!');
        return;
    }
    const idx = (db.passengers || []).findIndex(p => String(p.id) === String(ticketId));
    if (idx === -1) return;
    db.passengers[idx].payMethod = newPayMethod;
    const nowStr = getFormattedDateTime();
    const author = getCurrentUserName();
    if (!db.passengers[idx].auditLog) db.passengers[idx].auditLog = [];
    db.passengers[idx].auditLog.push({ action: `تحديث سداد التذكرة من الإدارة المالية إلى: ${newPayMethod}`, user: author, time: nowStr });
    saveDB();
    refreshUI();
    if (activeTripModalId) openTripDetailsModal(activeTripModalId, 'finance');
}

function updateTripCargoPaymentFromFinance(cargoId, newPayStatus) {
    if (!canModifyFinancialsOrAccounts()) {
        alert('عذراً، تعديل السداد متاح للإدارة المالية والمدير العام والمحاسب فقط!');
        return;
    }
    const idx = (db.cargo || []).findIndex(c => String(c.id) === String(cargoId));
    if (idx === -1) return;
    db.cargo[idx].paymentStatus = newPayStatus;
    const nowStr = getFormattedDateTime();
    const author = getCurrentUserName();
    if (!db.cargo[idx].auditLog) db.cargo[idx].auditLog = [];
    db.cargo[idx].auditLog.push({ action: `تحديث سداد الفاتورة من الإدارة المالية إلى: ${newPayStatus}`, user: author, time: nowStr });
    saveDB();
    refreshUI();
    if (activeTripModalId) {
        openTripDetailsModal(activeTripModalId, 'finance');
        switchTripDetailsBranch('cargo');
    }
}

function renderDepartedTripsFinanceTable() {
    const tbody = document.querySelector('#finDepartedTripsTable tbody');
    if (!tbody) return;
    tbody.innerHTML = '';

    const departedTrips = (db.trips || []).filter(t => t.status === 'غادرت الرحلة');
    departedTrips.sort((a, b) => b.id.localeCompare(a.id));

    if (departedTrips.length === 0) {
        tbody.innerHTML = `<tr><td colspan="12" class="text-center text-zinc-500 py-4">لا توجد رحلات بحالة "غادرت الرحلة" حالياً.</td></tr>`;
        return;
    }

    departedTrips.forEach((trip, idx) => {
        const tripTickets = (db.passengers || []).filter(p => String(p.tripId) === String(trip.id));
        const tripCargo = (db.cargo || []).filter(c => String(c.tripId) === String(trip.id));

        const tktTotal = tripTickets.reduce((s, p) => s + (parseFloat(p.fare) || 0), 0);
        const cargoTotal = tripCargo.reduce((s, c) => s + (parseFloat(c.grandTotal) || 0), 0);
        const grossTotal = tktTotal + cargoTotal;

        const tktPaid = tripTickets.filter(p => p.payMethod === 'مدفوع').reduce((s, p) => s + (parseFloat(p.fare) || 0), 0);
        const cargoPaid = tripCargo.filter(c => c.paymentStatus === 'مدفوع').reduce((s, c) => s + (parseFloat(c.grandTotal) || 0), 0);
        const paidTotal = tktPaid + cargoPaid;
        const unpaidTotal = grossTotal - paidTotal;

        // ربط مصروفات السائق بتطابق تاريخ الرحلة
        const matchedDrivers = (db.drivers || []).filter(d => trip.date && trip.date !== '-' && d.date === trip.date);
        const drvExp = matchedDrivers.reduce((s, d) => s + (parseFloat(d.totalExpenses) || 0), 0);
        const netTripProfit = paidTotal - drvExp;

        tbody.insertRow().innerHTML = `
                    <td><strong>#${departedTrips.length - idx}</strong></td>
                    <td><strong class="text-gold">${trip.date}</strong></td>
                    <td>${trip.route}</td>
                    <td>${trip.busInfo}</td>
                    <td><span class="bg-indigo-950 text-indigo-300 px-2 py-0.5 rounded-full text-xs font-bold">${tripTickets.length}</span></td>
                    <td><span class="bg-amber-950 text-amber-300 px-2 py-0.5 rounded-full text-xs font-bold">${tripCargo.length}</span></td>
                    <td class="font-bold text-zinc-200">${grossTotal} AED</td>
                    <td class="font-bold text-emerald-400">${paidTotal} AED</td>
                    <td class="font-bold text-amber-400">${unpaidTotal} AED</td>
                    <td class="font-bold text-red-400">${drvExp} AED</td>
                    <td class="font-black ${netTripProfit >= 0 ? 'text-emerald-300' : 'text-red-400'}">${netTripProfit} AED</td>
                    <td>
                        <button onclick="openTripDetailsModal('${trip.id}', 'finance')" class="gold-gradient-bg text-black px-3 py-1 rounded text-xs font-extrabold shadow">
                            <i class="fa-solid fa-file-invoice-dollar ml-1"></i> عرض التذاكر والفواتير والحسابات
                        </button>
                    </td>
                `;
    });
}

// ================= إدارة المستخدمين =================
async function handleSaveUser(e) {
    e.preventDefault();
    if (!canManageSystemUsers()) { alert('إدارة الحسابات مخصصة للمالك والمدير العام.'); return; }
    const origName = document.getElementById('userEditOriginalName').value;
    const username = document.getElementById('manageUsername').value.trim();
    const fullName = document.getElementById('manageFullName').value.trim() || username;
    const phone = document.getElementById('managePhone').value.trim();
    const password = document.getElementById('managePassword')?.value.trim() || '';
    const role = document.getElementById('manageRole').value;
    const branch = document.getElementById('manageBranch').value;

    if (!origName) {
        if (!username || !password) {
            alert('أدخل اسم المستخدم وكلمة المرور لإنشاء الحساب.');
            return;
        }
        if (password.length < 6) {
            alert('كلمة المرور يجب ألا تقل عن 6 أحرف.');
            return;
        }
        if (role === 'مالك' && currentUser.role !== 'مالك') {
            alert('لا يمكن منح صلاحية المالك إلا لحساب مالك موجود.');
            return;
        }
        if (systemUsers.some(user => String(user.username).trim().toLocaleLowerCase('ar') === username.toLocaleLowerCase('ar'))) {
            alert('اسم المستخدم موجود بالفعل.');
            return;
        }
        const uid = `local_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
        const passwordHash = await hashPassword(password);
        const users = [...systemUsers, {
            uid,
            username,
            fullName,
            phone,
            role,
            branch,
            active: true,
            passwordHash
        }];
        try {
            await saveLocalUsers(users);
            await writeUserAuditLog('CREATE_USER', username, { role, branch });
            resetUserForm();
            renderUsersTable();
            alert('تم إنشاء الحساب بنجاح.');
        } catch (error) {
            console.error('User creation failed:', error);
            alert(error.message || 'تعذر إنشاء الحساب.');
        }
        return;
    }
    if (role === 'مالك' && currentUser.role !== 'مالك') {
        alert('لا يمكن منح صلاحية المالك إلا لحساب مالك موجود.');
        return;
    }

    const users = [...systemUsers];
    const idx = users.findIndex(user => user.username === origName);
    if (idx === -1) {
        alert('المستخدم غير موجود.');
        return;
    }
    if (users.some((user, userIdx) => userIdx !== idx && user.username === username)) {
        alert('اسم المستخدم موجود بالفعل.');
        return;
    }

    const previous = users[idx];
    users[idx] = {
        ...previous,
        username,
        fullName,
        phone,
        role,
        branch
    };
    if (password) {
        if (password.length < 6) {
            alert('كلمة المرور يجب ألا تقل عن 6 أحرف.');
            return;
        }
        users[idx].passwordHash = await hashPassword(password);
        users[idx].password = null;
    }

    try {
        const saved = await saveLocalUsers(users);
        if (!saved) throw new Error('تعذر حفظ التغييرات محلياً.');
        await writeUserAuditLog('UPDATE_PERMISSIONS', username, {
            from: { username: origName, role: previous.role, branch: previous.branch },
            to: { username, role, branch }
        });
        resetUserForm();
        renderUsersTable();
        alert('تم تحديث ملف المستخدم.');
    } catch (error) {
        console.error('User profile update failed:', error);
        alert(error.message || 'تعذر تحديث ملف المستخدم.');
    }
}

function editUser(username) {
    if (!canManageSystemUsers()) return;
    let users = [...systemUsers];
    const u = users.find(x => x.username === username);
    if (!u) return;
    document.getElementById('userEditOriginalName').value = u.username;
    document.getElementById('manageUsername').value = u.username;
    document.getElementById('manageFullName').value = u.fullName || u.username;
    document.getElementById('managePhone').value = u.phone || '';
    document.getElementById('managePassword').value = '';
    document.getElementById('manageRole').value = u.role || 'موظف';
    document.getElementById('manageBranch').value = u.branch || 'فرع عجمان';
    document.getElementById('userSubmitBtn').innerText = 'حفظ التعديلات';
}

async function deleteUser(username) {
    if (!canManageSystemUsers()) return;
    if (username === currentUser.username) { alert('لا يمكنك حذف حسابك النشط حالياً!'); return; }
    const target = systemUsers.find(u => u.username === username);
    if (!target) return;
    if (target.uid === currentUser.uid) { alert('لا يمكنك حذف ملف حسابك النشط.'); return; }
    if (target.role === 'مالك' && currentUser.role !== 'مالك') {
        alert('لا يمكن حذف ملف المالك.');
        return;
    }
    let users = [...systemUsers];
    users = users.filter(u => u.username !== username);
    try {
        await saveLocalUsers(users);
        await writeUserAuditLog('REMOVE_USER_PROFILE', username, { uid: target.uid });
    } catch (error) {
        console.error('User profile removal failed:', error);
        alert(error.message || 'تعذر حذف ملف المستخدم.');
    }
    renderUsersTable();
}

async function toggleUserActive(username) {
    if (!canManageSystemUsers()) return;
    if (username === currentUser.username || systemUsers.find(user => user.username === username)?.uid === currentUser.uid) {
        alert('لا يمكنك إيقاف حسابك النشط حالياً!');
        return;
    }
    let users = [...systemUsers];
    const target = users.find(u => u.username === username);
    if (!target) return;
    if (target.role === 'مالك' && currentUser.role !== 'مالك') {
        alert('لا يمكن تغيير حالة حساب المالك.');
        return;
    }
    target.active = target.active === false;
    try {
        await saveLocalUsers(users);
        await writeUserAuditLog(target.active ? 'ACTIVATE_USER' : 'DEACTIVATE_USER', username, { active: target.active });
        renderUsersTable();
    } catch (error) {
        console.error('User status update failed:', error);
        alert(error.message || 'تعذر تغيير حالة المستخدم.');
    }
}

function resetUserForm() {
    document.getElementById('userForm').reset();
    document.getElementById('userEditOriginalName').value = '';
    document.getElementById('userSubmitBtn').innerText = 'حفظ ملف المستخدم';
    document.getElementById('managePasswordLabel').textContent = 'كلمة المرور';
}

function renderUsersTable() {
    const tbody = document.querySelector('#usersTable tbody');
    if (!tbody) return;
    tbody.innerHTML = '';
    if (!canManageSystemUsers()) return;
    let users = [...systemUsers];
    users.forEach(u => {
        if (u.role === 'مالك' && u.hidden && currentUser.role !== 'مالك') return;
        const protectedOwner = u.role === 'مالك';
        const canEditTarget = !protectedOwner || currentUser.role === 'مالك';
        const username = escapeUserTableValue(u.username);
        const role = escapeUserTableValue(u.role);
        const branch = escapeUserTableValue(u.branch || 'فرع عجمان');
        const usernameArg = JSON.stringify(u.username).replace(/</g, '\\u003c');
        tbody.insertRow().innerHTML = `
                    <td><strong>${username}</strong></td>
                    <td><span class="bg-amber-950 text-gold px-2 py-0.5 rounded text-xs font-bold">${role}</span></td>
                    <td><span class="bg-indigo-950 text-indigo-300 px-2 py-0.5 rounded text-xs font-bold">${branch}</span></td>
                    <td><span class="${u.active === false ? 'text-red-400' : 'text-emerald-400'} font-bold">${u.active === false ? 'موقوف' : 'نشط'}</span></td>
                    <td class="space-x-1 space-x-reverse">
                        ${canEditTarget ? `
                        <button onclick="editUser(${usernameArg})" class="bg-amber-600 text-black px-2 py-1 rounded text-xs font-bold"><i class="fa-solid fa-pen"></i> تعديل</button>
                        <button onclick="toggleUserActive(${usernameArg})" class="bg-zinc-700 text-zinc-100 px-2 py-1 rounded text-xs font-bold">${u.active === false ? 'تفعيل' : 'إيقاف'}</button>
                        <button onclick="deleteUser(${usernameArg})" class="bg-red-900 text-white px-2 py-1 rounded text-xs"><i class="fa-solid fa-trash"></i> حذف الملف</button>` : '<span class="text-zinc-500 text-xs">محمي</span>'}
                    </td>
                `;
    });
}

function escapeUserTableValue(value) {
    return String(value || '').replace(/[&<>"']/g, character => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    })[character]);
}

// ================= البحث الذكي والترتيب التنازلي وإخفاء تذاكر وفواتير الرحلات المغادرة من الأقسام العادية =================
function handleGlobalSearch() {
    const query = document.getElementById('globalSearchInput').value.toLowerCase().trim();
    const type = document.getElementById('globalSearchType').value;
    const advPay = document.getElementById('advFilterPayment')?.value || 'all';
    const advOrig = document.getElementById('advFilterOrigin')?.value || 'all';
    const advDest = document.getElementById('advFilterDestination')?.value || 'all';
    const canDeleteAll = isMahmoudOrGeneralManager();

    // إخفاء التذاكر والفواتير المرتبطة برحلات حالتها "غادرت الرحلة" من القوائم العادية (تُعرض فقط داخل الإدارة المالية)
    const departedTripIds = new Set(
        (db.trips || [])
            .filter(t => t.status === 'غادرت الرحلة')
            .map(t => String(t.id))
    );

    // التذاكر
    const pBody = document.querySelector('#passengersTable tbody');
    pBody.innerHTML = '';
    let pList = getFilteredData(db.passengers).filter(p => !(p.tripId && departedTripIds.has(String(p.tripId))));

    if (advPay !== 'all') pList = pList.filter(p => p.payMethod === advPay);
    if (advOrig !== 'all') pList = pList.filter(p => p.origin === advOrig);
    if (advDest !== 'all') pList = pList.filter(p => p.destination === advDest);

    if (query && (type === 'all' || type === 'ticket')) {
        pList = pList.filter(p => p.id.toLowerCase().includes(query) || p.name.toLowerCase().includes(query) || p.phone.includes(query) || p.passport.toLowerCase().includes(query) || (p.agent && p.agent.toLowerCase().includes(query)) || (p.notes && p.notes.toLowerCase().includes(query)) || (p.extraPassengers && p.extraPassengers.some(ex => ex.name.toLowerCase().includes(query) || (ex.ticketNo && String(ex.ticketNo).toLowerCase().includes(query)))));
    }
    pList.sort(compareInvoiceIdsDesc);
    let totalTktRev = 0;
    pList.forEach((p) => {
        totalTktRev += (p.fare || 0);
        const realIdx = db.passengers.findIndex(x => String(x.id) === String(p.id));
        const extraNames = (p.extraPassengers && p.extraPassengers.length > 0) ? p.extraPassengers.map((x, i) => `#${x.ticketNo || (p.id + '-' + (i + 1))} ${x.name}`).join('، ') : '-';
        pBody.insertRow().innerHTML = `
                    <td><strong class="text-gold">#${p.id}</strong></td>
                    <td><span class="text-zinc-300 font-bold">${p.agent || 'أبو خالد'}</span></td>
                    <td><strong>${p.name}</strong> <span class="text-[10px] text-zinc-400">(${p.passengerCount})</span></td>
                    <td class="text-xs text-amber-300">${extraNames}</td>
                    <td>${p.phone}</td>
                    <td>${p.origin} ➔ ${p.destination}</td>
                    <td><strong class="text-gold">${p.date}</strong></td>
                    <td><strong>${p.fare} AED</strong></td>
                    <td class="text-xs text-zinc-300 max-w-[160px] truncate" title="${p.notes || ''}">${p.notes || '-'}</td>
                    <td><span class="bg-amber-950 text-amber-300 px-2 py-0.5 rounded text-xs font-bold">${p.payMethod}</span></td>
                    <td><span class="bg-zinc-800 text-zinc-300 px-2 py-0.5 rounded text-xs">${p.branch || 'فرع عجمان'}</span></td>
                    <td class="space-x-1 space-x-reverse">
                        <button onclick="previewTicketImage('${p.id}')" class="bg-red-600 text-white px-2 py-1 rounded text-xs font-bold"><i class="fa-solid fa-file-pdf"></i> PDF</button>
                        <button onclick="editPassenger('${p.id}')" class="bg-amber-600 text-black px-2 py-1 rounded text-xs font-bold"><i class="fa-solid fa-pen"></i></button>
                        ${canDeleteAll ? `<button onclick="deleteRecord('passengers', ${realIdx})" class="bg-red-900 text-white px-2 py-1 rounded text-xs"><i class="fa-solid fa-trash"></i></button>` : ''}
                    </td>
                `;
    });
    document.getElementById('statTicketCount').innerText = pList.length;
    document.getElementById('statTicketRevenue').innerText = `${totalTktRev} AED`;

    // الشحن
    const cBody = document.querySelector('#cargoTable tbody');
    cBody.innerHTML = '';
    let cList = getFilteredData(db.cargo).filter(c => !(c.tripId && departedTripIds.has(String(c.tripId))));
    if (advPay !== 'all') cList = cList.filter(c => c.paymentStatus === advPay);

    if (query && (type === 'all' || type === 'cargo')) {
        cList = cList.filter(c => c.id.toLowerCase().includes(query) || c.sender.toLowerCase().includes(query) || c.receiver.toLowerCase().includes(query) || (c.notes && c.notes.toLowerCase().includes(query)) || c.items.some(i => i.desc.toLowerCase().includes(query)));
    }
    cList.sort(compareInvoiceIdsDesc);
    cList.forEach((c) => {
        const realIdx = db.cargo.findIndex(x => String(x.id) === String(c.id));
        const tripObj = (db.trips || []).find(t => String(t.id) === String(c.tripId));
        const tripBadge = tripObj ? `<span class="bg-indigo-950 text-indigo-300 px-2 py-0.5 rounded text-xs">${tripObj.date !== '-' ? tripObj.date : ''} (${tripObj.route})</span>` : '<span class="text-zinc-500 text-xs">-</span>';
        cBody.insertRow().innerHTML = `
                    <td><strong class="text-gold">#${c.id}</strong></td>
                    <td>${c.date}</td>
                    <td>${c.sender}</td>
                    <td>${c.receiver} <span class="text-zinc-500 text-[10px]">(${c.receiverAddress || '-'})</span></td>
                    <td>${tripBadge}</td>
                    <td><span class="bg-zinc-800 px-2 py-0.5 rounded text-xs text-gold">${c.items.length}</span></td>
                    <td class="text-emerald-400 font-bold">${c.grandTotal} AED</td>
                    <td class="text-xs text-zinc-300 max-w-[160px] truncate" title="${c.notes || ''}">${c.notes || '-'}</td>
                    <td><span class="bg-indigo-950 text-indigo-300 px-2 py-0.5 rounded text-xs">${c.paymentStatus}</span></td>
                    <td><span class="bg-zinc-800 text-zinc-300 px-2 py-0.5 rounded text-xs">${c.branch || 'فرع عجمان'}</span></td>
                    <td class="space-x-1 space-x-reverse">
                        <button onclick="previewCargoImage('${c.id}')" class="bg-red-600 text-white px-2 py-1 rounded text-xs font-bold"><i class="fa-solid fa-file-pdf"></i> PDF</button>
                        ${Array.isArray(c.photos) && c.photos.length ? `<button onclick="viewCargoPhotos('${c.id}')" class="bg-sky-700 text-white px-2 py-1 rounded text-xs font-bold" title="عرض الصور المرفقة"><i class="fa-solid fa-images"></i> صور (${c.photos.length})</button>` : ''}
                        <button onclick="editCargo('${c.id}')" class="bg-amber-600 text-black px-2 py-1 rounded text-xs font-bold"><i class="fa-solid fa-pen"></i></button>
                        ${canDeleteAll ? `<button onclick="deleteRecord('cargo', ${realIdx})" class="bg-red-900 text-white px-2 py-1 rounded text-xs"><i class="fa-solid fa-trash"></i></button>` : ''}
                    </td>
                `;
    });
}

function resetGlobalSearch() {
    document.getElementById('globalSearchInput').value = '';
    document.getElementById('globalSearchType').value = 'all';
    if (document.getElementById('advFilterPayment')) document.getElementById('advFilterPayment').value = 'all';
    if (document.getElementById('advFilterOrigin')) document.getElementById('advFilterOrigin').value = 'all';
    if (document.getElementById('advFilterDestination')) document.getElementById('advFilterDestination').value = 'all';
    handleGlobalSearch();
}

function deleteRecord(col, idx) {
    if ((col === 'passengers' || col === 'cargo') && !isMahmoudOrGeneralManager()) {
        alert('عذراً، حذف التذاكر وفواتير الشحن مسموح فقط للمستخدم محمود وللمدير العام!');
        return;
    }
    if ((col === 'vouchers' || col === 'debtInvoices') && !canModifyFinancialsOrAccounts()) {
        alert('عذراً، حذف السندات والفواتير الآجلة مسموح فقط للإدارة المالية!');
        return;
    }
    const deletedRecord = db[col][idx];
    if (!deletedRecord) return;
    if (col === 'transitVisas' && deletedRecord.hasSavedPdf && deletedRecord.id) {
        deleteTransitPdfRecord(deletedRecord.id)
            .then(() => {
                const currentIdx = db[col].indexOf(deletedRecord);
                if (currentIdx === -1) return;
                db[col].splice(currentIdx, 1);
                saveDB();
                refreshUI();
            })
            .catch(error => {
                console.error('تعذر حذف ملف PDF المحلي المرتبط بالتأشيرة:', error);
                alert('تعذر حذف ملف PDF المحلي؛ لم يتم حذف سجل التأشيرة.');
            });
        return;
    }
    db[col].splice(idx, 1);
    saveDB();
    refreshUI();
}

function exportExcel(type) {
    const list = getFilteredData(db[type]);
    const ws = XLSX.utils.json_to_sheet(list);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, type);
    XLSX.writeFile(wb, `WadiBina_${type}_${Date.now()}.xlsx`);
}

function exportBackupJSON() {
    const blob = new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `WadiBina_Backup_${Date.now()}.json`; a.click();
}

function importBackupJSON(e) {
    if (!isMahmoudOrGeneralManager()) {
        alert('عذراً، استرجاع النسخ الاحتياطية مخصص لمحمود والمدير العام فقط!');
        return;
    }
    const reader = new FileReader();
    reader.onload = ev => {
        db = JSON.parse(ev.target.result);
        validateAndRepairDB();
        saveDB(true);
        refreshUI();
        alert('تم استرجاع النسخة الاحتياطية بنجاح.');
    };
    reader.readAsText(e.target.files[0]);
}

// ================= تصدير واستعادة PDF مدمجة =================
function exportSystemBackupPDF() {
    const reportEl = document.getElementById('systemReportPrintArea');
    if (!reportEl) return;

    document.getElementById('reportDateBadge').innerText = new Date().toLocaleDateString('ar-AE');
    document.getElementById('reportUserBadge').innerText = currentUser ? currentUser.username : 'المدير العام';
    document.getElementById('repTotalTkt').innerText = db.passengers.length;
    document.getElementById('repTotalCargo').innerText = db.cargo.length;
    document.getElementById('repTotalDebt').innerText = db.debtInvoices.length;

    const tBody = document.getElementById('repTicketsTbody');
    tBody.innerHTML = '';
    db.passengers.slice(0, 15).forEach(p => {
        tBody.insertRow().innerHTML = `
                    <td class="border border-slate-300 p-2 font-bold">#${p.id}</td>
                    <td class="border border-slate-300 p-2">${p.name}</td>
                    <td class="border border-slate-300 p-2">${p.phone}</td>
                    <td class="border border-slate-300 p-2">${p.origin} ➔ ${p.destination}</td>
                    <td class="border border-slate-300 p-2 font-bold">${p.fare} AED</td>
                    <td class="border border-slate-300 p-2">${p.payMethod}</td>
                `;
    });

    reportEl.classList.remove('hidden');

    html2canvas(reportEl, { scale: 2, useCORS: true, backgroundColor: '#ffffff' }).then(canvas => {
        reportEl.classList.add('hidden');
        const imgData = canvas.toDataURL('image/jpeg', 0.95);
        const pdf = new jsPDF('p', 'mm', 'a4');
        const pdfWidth = pdf.internal.pageSize.getWidth();
        const pdfHeight = pdf.internal.pageSize.getHeight();
        const margin = 8;
        const imgWidth = pdfWidth - margin * 2;
        const pageHeight = pdfHeight - margin * 2;
        const imgHeight = (canvas.height * imgWidth) / canvas.width;

        let heightLeft = imgHeight;
        let position = margin;

        pdf.addImage(imgData, 'JPEG', margin, position, imgWidth, imgHeight);
        heightLeft -= pageHeight;

        while (heightLeft > 0) {
            position = margin - (imgHeight - heightLeft);
            pdf.addPage();
            pdf.addImage(imgData, 'JPEG', margin, position, imgWidth, imgHeight);
            heightLeft -= pageHeight;
        }

        const jsonStr = JSON.stringify(db);
        const encodedPayload = btoa(unescape(encodeURIComponent(jsonStr)));
        pdf.setProperties({
            title: 'WadiBina_System_Backup',
            subject: 'WADI_BINA_BACKUP_V1:' + encodedPayload,
            creator: 'Wadi Bina Transport System'
        });

        pdf.save(`WadiBina_System_Backup_${Date.now()}.pdf`);
        alert('تم إنشاء وحفظ ملف النسخة الاحتياطية PDF بنجاح!\nيمكنك استعادة جميع بيانات النظام منه في أي وقت عبر زر (استعادة من PDF).');
    });
}

async function importBackupPDF(e) {
    if (!isMahmoudOrGeneralManager()) {
        alert('عذراً، استعادة النسخة الاحتياطية مخصصة لمحمود والمدير العام فقط!');
        return;
    }
    const file = e.target.files[0];
    if (!file) return;

    try {
        const arrayBuffer = await file.arrayBuffer();
        const pdfDoc = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
        const metadata = await pdfDoc.getMetadata();

        if (metadata && metadata.info && metadata.info.Subject && metadata.info.Subject.startsWith('WADI_BINA_BACKUP_V1:')) {
            const encoded = metadata.info.Subject.replace('WADI_BINA_BACKUP_V1:', '');
            const jsonStr = decodeURIComponent(escape(atob(encoded)));
            const parsedDB = JSON.parse(jsonStr);

            if (parsedDB && parsedDB.passengers) {
                db = parsedDB;
                validateAndRepairDB();
                saveDB(true);
                refreshUI();
                alert('تمت استعادة كافة البيانات والتذاكر وفواتير الشحن والحسابات من ملف PDF بنجاح ومزامنتها!');
            } else {
                alert('ملف الـ PDF تالف ولا يحتوي على بنية بيانات صالحة.');
            }
        } else {
            alert('عذراً! هذا الملف ليس نسخة احتياطية صادرة من النظام الموحد لشركة وادي بناء.');
        }
    } catch (err) {
        console.error('PDF Restore Error:', err);
        alert('حدث خطأ أثناء قراءة ملف PDF. تأكد من اختيار ملف النسخة الاحتياطية الصحيح.');
    }
    e.target.value = '';
}

function closeModal(id) { document.getElementById(id).classList.add('hidden'); }

let ticketScannerInstance = null;
let ticketScannerBusy = false;
let ticketScannerLastScan = '';

function normalizeTicketQrValue(value) {
    return String(value || '').trim()
        .replace(/^WADI-TICKET:/i, '')
        .replace(/^WB[-:#\s]*/i, '')
        .trim();
}

function setTicketCheckInMessage(message, kind) {
    const status = document.getElementById('ticketCheckInMessage');
    if (!status) return;
    status.textContent = message || '';
    status.className = 'mt-3 min-h-6 text-center text-sm font-bold ' +
        (kind === 'success' ? 'text-emerald-300' : kind === 'error' ? 'text-red-300' : 'text-zinc-300');
}

function generateTicketQr() {
    const rawCode = document.getElementById('ticketQrNumber')?.value;
    const code = normalizeTicketQrValue(rawCode);
    const message = document.getElementById('ticketQrMessage');
    const output = document.getElementById('ticketQrOutput');
    const caption = document.getElementById('ticketQrCaption');
    const details = document.getElementById('ticketQrDetails');
    output.replaceChildren();
    caption.textContent = '';
    details.classList.add('hidden');
    if (!code) {
        if (message) message.textContent = 'أدخل رقم التذكرة أولاً.';
        return;
    }
    const ticket = (db.passengers || []).find(item => String(item.id).trim().toLowerCase() === code.toLowerCase());
    if (!ticket) {
        if (message) message.textContent = 'لم يُعثر على التذكرة في سجل الركاب الحالي.';
        return;
    }
    if (typeof QRCode === 'undefined') {
        if (message) message.textContent = 'تعذر تحميل مكتبة QR. تحقق من اتصال الإنترنت.';
        return;
    }
    new QRCode(output, {
        text: 'WADI-TICKET:' + ticket.id,
        width: 192,
        height: 192,
        colorDark: '#111827',
        colorLight: '#ffffff',
        correctLevel: QRCode.CorrectLevel.M
    });
    caption.textContent = 'تذكرة رقم ' + ticket.id + ' — ' + (ticket.name || '');
    document.getElementById('ticketQrPrintId').textContent = '#' + ticket.id;
    document.getElementById('ticketQrPrintName').textContent = ticket.name || '-';
    document.getElementById('ticketQrPrintRoute').textContent =
        (ticket.origin || '-') + ' → ' + (ticket.destination || '-');
    document.getElementById('ticketQrPrintDate').textContent = ticket.date || '-';
    document.getElementById('ticketQrPrintPayment').textContent = ticket.payMethod || '-';
    document.getElementById('ticketQrPrintCode').textContent = ticket.id;
    details.classList.remove('hidden');
    if (message) message.textContent = 'تم إنشاء رمز QR للتذكرة.';
}

function renderTicketCheckIns() {
    const body = document.getElementById('ticketCheckInRows');
    const count = document.getElementById('ticketCheckInCount');
    if (!body) return;
    const rows = (db.passengers || []).filter(item => item.checkedInAt || item.checkInAt).slice().reverse();
    body.replaceChildren();
    if (count) count.textContent = String(rows.length);
    rows.forEach(ticket => {
        const row = document.createElement('tr');
        [ticket.id, ticket.name, ticket.tripId || '—', ticket.checkedInAt || ticket.checkInAt, ticket.checkedInBy || '—']
            .forEach(value => {
                const cell = document.createElement('td');
                cell.textContent = String(value || '—');
                row.appendChild(cell);
            });
        body.appendChild(row);
    });
    if (!rows.length) {
        const row = document.createElement('tr');
        const cell = document.createElement('td');
        cell.colSpan = 5;
        cell.className = 'py-6 text-center text-zinc-500';
        cell.textContent = 'لا توجد عمليات صعود مسجلة.';
        row.appendChild(cell);
        body.appendChild(row);
    }
}

function handleTicketCheckIn(rawValue) {
    const input = document.getElementById('ticketCheckInCode');
    const code = normalizeTicketQrValue(rawValue || input?.value);
    if (!code) {
        setTicketCheckInMessage('امسح الرمز أو أدخل رقم التذكرة.', 'error');
        return false;
    }
    const ticket = (db.passengers || []).find(item => String(item.id).trim().toLowerCase() === code.toLowerCase());
    if (!ticket) {
        setTicketCheckInMessage('التذكرة غير موجودة في سجل الركاب.', 'error');
        return false;
    }
    if (ticket.checkedInAt || ticket.checkInAt) {
        setTicketCheckInMessage('سبق تسجيل صعود التذكرة رقم ' + ticket.id + '.', 'error');
        return false;
    }
    const time = getFormattedDateTime();
    const user = getCurrentUserName();
    ticket.checkedInAt = time;
    ticket.checkedInBy = user;
    if (!Array.isArray(ticket.auditLog)) ticket.auditLog = [];
    ticket.auditLog.push({ action: 'تسجيل صعود الراكب', user, time });
    saveDB();
    if (input) input.value = '';
    setTicketCheckInMessage('تم التحقق من التذكرة ' + ticket.id + ' وتسجيل صعود ' + (ticket.name || 'الراكب') + '.', 'success');
    renderTicketCheckIns();
    return true;
}

async function startTicketScanner() {
    if (ticketScannerInstance) return;
    if (typeof Html5Qrcode === 'undefined') {
        setTicketCheckInMessage('تعذر تحميل قارئ الباركود. تحقق من اتصال الإنترنت.', 'error');
        return;
    }
    try {
        ticketScannerInstance = new Html5Qrcode('ticketScannerViewport');
        const formatsApi = window.Html5QrcodeSupportedFormats;
        const formatsToSupport = formatsApi ? [
            formatsApi.QR_CODE,
            formatsApi.AZTEC,
            formatsApi.DATA_MATRIX,
            formatsApi.PDF_417,
            formatsApi.CODE_128,
            formatsApi.CODE_39,
            formatsApi.CODE_93,
            formatsApi.CODABAR,
            formatsApi.EAN_13,
            formatsApi.EAN_8,
            formatsApi.ITF,
            formatsApi.UPC_A,
            formatsApi.UPC_E
        ].filter(Boolean) : undefined;

        await ticketScannerInstance.start(
            { facingMode: 'environment' },
            {
                fps: 18,
                qrbox: viewport => {
                    const width = Math.floor(viewport.width * 0.82);
                    const height = Math.floor(viewport.height * 0.58);
                    return {
                        width: Math.max(220, Math.min(width, 640)),
                        height: Math.max(140, Math.min(height, 380))
                    };
                },
                aspectRatio: 1.333333,
                disableFlip: false,
                experimentalFeatures: { useBarCodeDetectorIfSupported: true },
                rememberLastUsedCamera: true,
                formatsToSupport
            },
            decodedText => {
                if (ticketScannerBusy) return;
                if (ticketScannerLastScan === decodedText) return;
                ticketScannerLastScan = decodedText;
                ticketScannerBusy = true;
                const accepted = handleTicketCheckIn(decodedText);
                window.setTimeout(() => {
                    ticketScannerBusy = false;
                    ticketScannerLastScan = '';
                    if (accepted && typeof ticketScannerInstance?.resume === 'function') {
                        ticketScannerInstance.resume();
                    }
                }, accepted ? 1800 : 650);
            },
            () => {}
        );
        document.getElementById('ticketScannerStart').disabled = true;
        document.getElementById('ticketScannerStop').disabled = false;
        setTicketCheckInMessage('الكاميرا تعمل — وجهها إلى رمز QR أو الباركود.', 'success');
    } catch (error) {
        ticketScannerInstance = null;
        setTicketCheckInMessage('تعذر تشغيل الكاميرا: ' + (error?.message || error), 'error');
    }
}

async function stopTicketScanner() {
    if (!ticketScannerInstance) return;
    try {
        if (ticketScannerInstance.isScanning) await ticketScannerInstance.stop();
        await ticketScannerInstance.clear();
    } catch (error) {
        console.warn('تعذر إيقاف قارئ التذاكر:', error);
    } finally {
        ticketScannerInstance = null;
        ticketScannerBusy = false;
        ticketScannerLastScan = '';
        const start = document.getElementById('ticketScannerStart');
        const stop = document.getElementById('ticketScannerStop');
        if (start) start.disabled = false;
        if (stop) stop.disabled = true;
    }
}


function printTicketQr() {
    const output = document.getElementById('ticketQrOutput');
    const details = document.getElementById('ticketQrDetails');
    const message = document.getElementById('ticketQrMessage');
    if (!output || !details || details.classList.contains('hidden') || !output.children.length) {
        if (message) message.textContent = 'أنشئ رمز QR للتذكرة قبل الطباعة.';
        return;
    }

    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.style.position = 'fixed';
    frame.style.right = '0';
    frame.style.bottom = '0';
    frame.style.width = '0';
    frame.style.height = '0';
    frame.style.border = '0';
    frame.style.visibility = 'hidden';
    document.body.appendChild(frame);

    const printCard = output.parentElement.cloneNode(true);
    printCard.style.cssText = 'background:#fff;color:#111827;padding:20px;text-align:center;font-family:Arial,sans-serif;';
    const printDocument = frame.contentWindow.document;
    printDocument.open();
    printDocument.write(`<!doctype html>
        <html lang="ar" dir="rtl">
        <head>
            <meta charset="utf-8">
            <title>تذكرة سفر</title>
            <style>
                @page { size: A5 portrait; margin: 8mm; }
                html, body { margin: 0; padding: 0; background: #fff; color: #111827; }
                body { font-family: Arial, sans-serif; }
                #ticketQrOutput { display: flex; justify-content: center; align-items: center; }
                #ticketQrOutput img, #ticketQrOutput canvas { display: block; max-width: 192px; max-height: 192px; }
                #ticketQrDetails { display: block !important; }
                h4 { margin: 0 0 6px; font-size: 18px; }
                p { margin: 0 0 12px; color: #64748b; font-size: 12px; }
            </style>
        </head>
        <body>${printCard.outerHTML}</body>
        </html>`);
    printDocument.close();
    frame.contentWindow.focus();
    frame.contentWindow.print();
    window.setTimeout(() => frame.remove(), 1500);
}

Object.assign(window, {
    switchTab, switchFinancialSubTab, toggleLanguage,
    handleLogin, handleLogout,
    switchInvoiceManagementMode, renderInvoiceManagement, resetInvoiceManagementFilters, updateCargoDeliveryStatus,
    handleSaveTrip, editTrip, markTripDeparted, resetTripForm, deleteTrip, onTripSelectedForTicket, onTripSelectedForCargo, openManifestForTrip,
    onBusColorSelectChange, handleSaveBus, editBus, resetBusForm, deleteBus, quickLinkBusToTrip, onBusSelectedForTrip,
    openTripDetailsModal, switchTripDetailsBranch, updateTripTicketPaymentFromFinance, updateTripCargoPaymentFromFinance, openAddTicketForDepartedTrip, openAddCargoForDepartedTrip,
    handleSaveDriverAccount, editDriverAccount, resetDriverForm, deleteDriverAccount, previewDriverAccount, calculateDriverNet,
    onEmpRoleTypeChange, handleSaveEmployee, editEmployee, resetEmployeeForm, deleteEmployee, handleSaveAdvance, handleCashReceiptForEmployee,
    handleSavePassenger, editPassenger, resetPassengerForm, onPassengerCountChanged, updateReportingTimeAutomatically,
    handleSaveCargo, editCargo, resetCargoForm, addCargoItemRow, calculateCargoTotal,
    handleCargoImagesSelect, removeCargoAttachment, renderCargoFormImagesPreview, viewCargoPhotos,
    toggleManualTransitForm, handleTransitDragOver, handleTransitDragLeave, handleTransitDrop, handleTransitPdfFiles,
    loadSampleTransitVisas, updateTransitInlineField, viewTransitRawText, viewSavedVisaPdf, openCurrentPdfInNewTab,
    closeTransitPdfViewer, copySingleTransitRow,
    copyTransitTableToClipboard, exportTransitCSV, printTransitTableOnly, clearAllTransitRecords, renderTransitTable,
    onTransitIdentityChange, handleSaveTransit, updateTransitPaymentStatus, editTransitVisa, resetTransitForm, exportTransitExcel,
    handleSaveVoucher, handleSaveDebtInvoice,
    handleSaveUser, editUser, deleteUser, toggleUserActive, resetUserForm,
    previewTicketImage, previewCargoImage, previewDebtInvoice, openManifestModal, openCargoManifestModal,
    generateTicketQr, startTicketScanner, stopTicketScanner, handleTicketCheckIn, renderTicketCheckIns, printTicketQr,
    renderPassengerManifestTable, renderCargoManifestTable, printManifestPassenger, printManifestCargo,
    printDocumentA5, printDocumentLandscape,
    downloadCapturedImage, exportToPDF, exportMultiPagePDF, closeModal, handleGlobalSearch, resetGlobalSearch,
    deleteRecord, exportExcel, exportBackupJSON, importBackupJSON, exportSystemBackupPDF, importBackupPDF,
    sendTicketViaWhatsApp, sendCargoViaWhatsApp, downloadTicketImageWithWhatsAppPrompt, downloadCargoImageWithWhatsAppPrompt,
    toggleDeviceLayoutMode, toggleSidebar, refreshUI, renderDailyCashClosingReport, exportDailyClosingPDF,
    printThermalReceipt, sendTripReminderWhatsApp, sendCargoReceiverWhatsApp,
    getTicketFileName, getCargoFileName, getDebtFileName
});
