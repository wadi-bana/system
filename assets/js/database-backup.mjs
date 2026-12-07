export const DATABASE_BACKUP_FORMAT = 'wadi-bina-system-backup';

export const BACKUP_COLLECTION_KEYS = [
    'buses',
    'trips',
    'drivers',
    'employees',
    'passengers',
    'cargo',
    'vouchers',
    'debtInvoices',
    'agentDebtInvoices',
    'dailyCashRegisters',
    'tripPayableVouchers',
    'paymentReceipts',
    'driverExpenses',
    'transitVisas'
];

const COUNTER_DEFAULTS = {
    nextTicketNo: 115,
    nextCargoNo: 158,
    nextDebtInvNo: 1,
    nextTransitNo: 1,
    nextTripAccountNo: 1,
    nextTripPayableNo: 1
};

const COUNTER_KEYS = Object.keys(COUNTER_DEFAULTS);
const METADATA_KEYS = ['_lastUpdated', '_lastOwnerOverride'];
const OPTIONAL_COLLECTION_KEYS = new Set([
    'paymentReceipts',
    'driverExpenses',
    'agentDebtInvoices',
    'dailyCashRegisters',
    'tripPayableVouchers'
]);

export function validateDatabaseBackup(input) {
    if (!input || typeof input !== 'object') {
        throw new Error('يجب أن يحتوي ملف JSON على كائن بيانات صالح.');
    }

    let source = input;
    let allowMissingCollections = false;
    if (Array.isArray(source)) {
        source = source[0];
    }

    if (!source || typeof source !== 'object' || Array.isArray(source)) {
        throw new Error('لا تحتوي النسخة الاحتياطية على بيانات النظام.');
    }

    if (source.format !== undefined) {
        if (source.format !== DATABASE_BACKUP_FORMAT || source.version !== 1) {
            throw new Error('صيغة أو إصدار النسخة الاحتياطية غير مدعوم.');
        }
        source = source.data;
    } else if (source.wadi_bina_system?.current !== undefined) {
        source = source.wadi_bina_system.current;
        allowMissingCollections = true;
    } else if (source.system?.current !== undefined) {
        source = source.system.current;
        allowMissingCollections = true;
    } else if (source.current !== undefined) {
        source = source.current;
        allowMissingCollections = true;
    }

    if (!source || typeof source !== 'object' || Array.isArray(source)) {
        throw new Error('لا تحتوي النسخة الاحتياطية على بيانات النظام.');
    }
    if (!BACKUP_COLLECTION_KEYS.some(key => Object.prototype.hasOwnProperty.call(source, key))) {
        throw new Error('لا تحتوي النسخة الاحتياطية على مجموعات بيانات النظام.');
    }

    const restored = {};
    for (const key of BACKUP_COLLECTION_KEYS) {
        const collection = source[key];
        let records;
        if (collection === undefined && (allowMissingCollections || OPTIONAL_COLLECTION_KEYS.has(key))) {
            records = [];
        } else if (Array.isArray(collection)) {
            records = collection;
        } else if (collection && typeof collection === 'object') {
            const entries = Object.entries(collection);
            if (entries.some(([recordKey]) => !/^\d+$/.test(recordKey))) {
                throw new Error(`بيانات المجموعة "${key}" مفقودة أو غير صالحة.`);
            }
            records = entries
                .sort(([left], [right]) => Number(left) - Number(right))
                .map(([, record]) => record);
        } else {
            throw new Error(`بيانات المجموعة "${key}" مفقودة أو غير صالحة.`);
        }
        if (records.some(record =>
            !record || typeof record !== 'object' || Array.isArray(record)
        )) {
            throw new Error(`تحتوي المجموعة "${key}" على سجل غير صالح.`);
        }
        restored[key] = records;
    }

    for (const key of COUNTER_KEYS) {
        const value = source[key];
        if (value !== undefined && (!Number.isSafeInteger(value) || value < 1)) {
            throw new Error(`قيمة التسلسل "${key}" غير صالحة.`);
        }
        restored[key] = value === undefined ? COUNTER_DEFAULTS[key] : value;
    }

    for (const key of METADATA_KEYS) {
        const value = source[key];
        if (value !== undefined && (!Number.isFinite(value) || value < 0)) {
            throw new Error(`بيانات النسخة "${key}" غير صالحة.`);
        }
        if (value !== undefined) restored[key] = value;
    }

    return restored;
}

export function createDatabaseBackup(data) {
    return [validateDatabaseBackup(data)];
}
