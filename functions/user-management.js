const MAHMOUD_UID = 'M7Pmwwa3PwcQAup1E9bIpgNdU2I2';

const ROLE_ALIASES = {
    owner: 'مالك',
    general_manager: 'مدير عام',
    gm: 'مدير عام',
    chief_accountant: 'محاسب رئيسي',
    branch_manager_accountant: 'مدير فرع ومحاسب',
    branch_manager: 'مدير فرع',
    branch_accountant: 'محاسب فرع',
    accountant: 'محاسب',
    employee: 'موظف',
    driver: 'سائق'
};

const VALID_ROLES = new Set([
    'مالك',
    'مدير عام',
    'محاسب رئيسي',
    'مدير فرع ومحاسب',
    'مدير فرع',
    'محاسب فرع',
    'محاسب',
    'موظف',
    'سائق'
]);

function assertCanManageUsers(uid) {
    if (uid !== MAHMOUD_UID) {
        const error = new Error('إدارة المستخدمين متاحة لحساب محمود المصرح به فقط.');
        error.code = 'permission-denied';
        throw error;
    }
}

function assertTargetIsNotOwner(roles, primaryRole) {
    if (normalizeRoles(roles, primaryRole).includes('مالك')) {
        const error = new Error('لا يمكن تعديل حساب المالك أو كلمة مروره أو حالته من شاشة إدارة المستخدمين.');
        error.code = 'permission-denied';
        throw error;
    }
}

function normalizeRoles(roles, primaryRole) {
    const candidates = Array.isArray(roles)
        ? [...roles]
        : roles && typeof roles === 'object'
            ? Object.entries(roles).filter(([, enabled]) => enabled === true).map(([role]) => role)
            : [];
    if (primaryRole) candidates.unshift(primaryRole);

    const normalized = [...new Set(candidates.map(role => ROLE_ALIASES[role] || role))];
    if (normalized.some(role => !VALID_ROLES.has(role))) {
        const error = new Error('تحتوي قائمة الأدوار على دور غير معروف.');
        error.code = 'invalid-argument';
        throw error;
    }
    return normalized.length ? normalized : ['موظف'];
}

function rolesToMap(roles) {
    return Object.fromEntries(normalizeRoles(roles).map(role => [role, true]));
}

function normalizeUsername(username) {
    return String(username || '').trim().normalize('NFC').toLocaleLowerCase('ar');
}

function authEmailForUsername(username) {
    const normalized = String(username || '').trim().toLowerCase();
    if (!normalized) throw new Error('اسم المستخدم غير صالح.');
    const { createHash } = require('node:crypto');
    const digest = createHash('sha256').update(normalized).digest('hex');
    return `wb-${digest}@system-1-3c69a.firebaseapp.com`;
}

module.exports = {
    MAHMOUD_UID,
    assertCanManageUsers,
    assertTargetIsNotOwner,
    authEmailForUsername,
    normalizeRoles,
    normalizeUsername,
    rolesToMap
};
