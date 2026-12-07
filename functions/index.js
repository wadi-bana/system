const { initializeApp, getApps } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getDatabase } = require('firebase-admin/database');
const { HttpsError, onCall } = require('firebase-functions/v2/https');
const logger = require('firebase-functions/logger');
const {
    assertCanManageUsers,
    authEmailForUsername,
    normalizeRoles,
    normalizeUsername,
    rolesToMap
} = require('./user-management');

if (getApps().length === 0) {
    initializeApp({
        databaseURL: 'https://system-1-3c69a-default-rtdb.firebaseio.com'
    });
}

const DATABASE_ROOT = 'wadi_bina_system';
const USERS_PATH = `${DATABASE_ROOT}/users`;
const BRANCH_CODES = {
    'جميع الفروع': 'all',
    'فرع عجمان': 'ajman',
    'فرع ابوظبي': 'abudhabi',
    'فرع اليمن': 'yemen',
    'فرع عمان': 'muscat'
};

function asHttpsError(error) {
    if (error instanceof HttpsError) return error;
    if (error?.code === 'permission-denied' || error?.code === 'invalid-argument') {
        return new HttpsError(error.code, error.message);
    }
    return new HttpsError('internal', 'تعذر مزامنة الحساب مع Firebase Authentication وRealtime Database.');
}

async function requireManager(request) {
    if (!request.auth?.uid) throw new HttpsError('unauthenticated', 'يجب تسجيل الدخول أولاً.');
    try {
        assertCanManageUsers(request.auth.uid);
    } catch (error) {
        throw asHttpsError(error);
    }
    const manager = await getDatabase().ref(`${USERS_PATH}/${request.auth.uid}`).get();
    if (!manager.exists() || manager.val()?.active !== true) {
        throw new HttpsError('permission-denied', 'حساب الإدارة غير نشط.');
    }
}

function cleanProfileInput(data, existing = {}) {
    const username = String(data.username || existing.username || '').trim();
    const fullName = String(data.fullName || username).trim();
    const roles = normalizeRoles(data.roles, data.role);
    const branch = String(data.branch || existing.branch || 'فرع عجمان').trim();
    const email = String(data.email || '').trim();
    const phone = String(data.phone || '').trim();
    const newPassword = data.newPassword === undefined ? '' : String(data.newPassword);

    if (!username || username.length > 80) {
        throw new HttpsError('invalid-argument', 'اسم المستخدم مطلوب ويجب ألا يتجاوز 80 حرفاً.');
    }
    if (!fullName || fullName.length > 120) {
        throw new HttpsError('invalid-argument', 'الاسم الكامل مطلوب ويجب ألا يتجاوز 120 حرفاً.');
    }
    if (email.length > 160 || phone.length > 40) {
        throw new HttpsError('invalid-argument', 'البريد الإلكتروني أو رقم الهاتف أطول من المسموح.');
    }
    if (newPassword && newPassword.length < 12) {
        throw new HttpsError('invalid-argument', 'كلمة المرور يجب ألا تقل عن 12 حرفاً.');
    }
    if (!BRANCH_CODES[branch]) {
        throw new HttpsError('invalid-argument', 'الفرع المحدد غير صالح.');
    }
    return {
        username,
        fullName,
        roles,
        role: roles[0],
        branch,
        branchId: BRANCH_CODES[branch],
        email,
        phone,
        active: data.active === undefined ? existing.active !== false : data.active === true,
        newPassword
    };
}

async function assertUniqueUserFields(input, excludedUid = '') {
    const snapshot = await getDatabase().ref(USERS_PATH).get();
    let duplicateUsername = false;
    let duplicateEmail = false;
    snapshot.forEach(child => {
        if (child.key === excludedUid) return;
        const profile = child.val() || {};
        if (normalizeUsername(profile.username) === normalizeUsername(input.username)) duplicateUsername = true;
        if (input.email && String(profile.email || '').trim().toLocaleLowerCase('ar') === input.email.toLocaleLowerCase('ar')) {
            duplicateEmail = true;
        }
    });
    if (duplicateUsername) throw new HttpsError('already-exists', 'اسم المستخدم موجود بالفعل.');
    if (duplicateEmail) throw new HttpsError('already-exists', 'البريد الإلكتروني مسجل لحساب مستخدم آخر.');
}

async function createUser(data) {
    const input = cleanProfileInput(data);
    if (input.roles.includes('مالك')) {
        throw new HttpsError('permission-denied', 'لا يمكن إنشاء حساب مالك جديد من شاشة الإدارة.');
    }
    if (!data.password || String(data.password).length < 12) {
        throw new HttpsError('invalid-argument', 'كلمة المرور يجب ألا تقل عن 12 حرفاً.');
    }
    await assertUniqueUserFields(input);

    const authUser = await getAuth().createUser({
        email: authEmailForUsername(input.username),
        password: String(data.password),
        displayName: input.fullName
    });
    const profile = {
        uid: authUser.uid,
        username: input.username,
        fullName: input.fullName,
        role: input.role,
        roles: rolesToMap(input.roles),
        branch: input.branch,
        branchId: input.branchId,
        active: true,
        hidden: false,
        email: input.email,
        phone: input.phone,
        photoBase64: ''
    };
    try {
        await getDatabase().ref(`${USERS_PATH}/${authUser.uid}`).set(profile);
    } catch (error) {
        try {
            await getAuth().deleteUser(authUser.uid);
        } catch (cleanupError) {
            logger.error('Failed to remove a Firebase Auth account after profile creation failed.', {
                uid: authUser.uid,
                error: cleanupError
            });
        }
        throw error;
    }
    return profile;
}

async function updateUser(data, managerUid) {
    const targetUid = String(data.uid || '');
    if (!targetUid) throw new HttpsError('invalid-argument', 'معرّف المستخدم مطلوب.');
    const profileRef = getDatabase().ref(`${USERS_PATH}/${targetUid}`);
    const snapshot = await profileRef.get();
    if (!snapshot.exists()) throw new HttpsError('not-found', 'المستخدم غير موجود.');
    const existing = snapshot.val();
    const input = cleanProfileInput(data, existing);

    if (input.username !== existing.username) {
        throw new HttpsError('failed-precondition', 'لا يمكن تغيير اسم المستخدم بعد إنشاء الحساب.');
    }
    const oldRoles = normalizeRoles(existing.roles, existing.role);
    if (targetUid === managerUid && input.roles.join('|') !== oldRoles.join('|')) {
        throw new HttpsError('failed-precondition', 'لا يمكن تغيير أدوار حساب الإدارة النشط.');
    }
    if (targetUid === managerUid && !input.active) {
        throw new HttpsError('failed-precondition', 'لا يمكن إيقاف حساب الإدارة النشط.');
    }
    if (oldRoles.includes('مالك') && input.roles.join('|') !== oldRoles.join('|')) {
        throw new HttpsError('permission-denied', 'لا يمكن تغيير دور حساب المالك المحمي.');
    }
    if (!oldRoles.includes('مالك') && input.roles.includes('مالك')) {
        throw new HttpsError('permission-denied', 'لا يمكن منح صلاحية المالك لحساب آخر.');
    }
    await assertUniqueUserFields(input, targetUid);

    const updatedProfile = {
        ...existing,
        uid: targetUid,
        username: input.username,
        fullName: input.fullName,
        role: input.role,
        roles: rolesToMap(input.roles),
        branch: input.branch,
        branchId: input.branchId,
        active: input.active,
        email: input.email,
        phone: input.phone
    };
    await profileRef.set(updatedProfile);
    const authUpdates = {
        displayName: input.fullName,
        disabled: !input.active
    };
    if (input.newPassword) authUpdates.password = input.newPassword;
    try {
        await getAuth().updateUser(targetUid, authUpdates);
    } catch (error) {
        try {
            await profileRef.set(existing);
        } catch (rollbackError) {
            logger.error('Failed to restore a user profile after Firebase Auth update failed.', {
                uid: targetUid,
                error: rollbackError
            });
            throw new HttpsError('internal', 'تعذر تحديث Firebase Authentication وفشلت استعادة ملف المستخدم؛ يرجى مراجعة الحساب يدوياً.');
        }
        throw error;
    }
    return updatedProfile;
}

async function deleteUser(data, managerUid) {
    const targetUid = String(data.uid || '');
    if (!targetUid || targetUid === managerUid) {
        throw new HttpsError('failed-precondition', 'لا يمكن حذف حساب الإدارة النشط.');
    }
    const profileRef = getDatabase().ref(`${USERS_PATH}/${targetUid}`);
    const snapshot = await profileRef.get();
    if (!snapshot.exists()) throw new HttpsError('not-found', 'المستخدم غير موجود.');
    const previousProfile = snapshot.val();
    if (normalizeRoles(previousProfile.roles, previousProfile.role).includes('مالك')) {
        throw new HttpsError('permission-denied', 'لا يمكن حذف ملف المالك المحمي.');
    }

    await profileRef.remove();
    try {
        await getAuth().deleteUser(targetUid);
    } catch (error) {
        try {
            await profileRef.set(previousProfile);
        } catch (rollbackError) {
            logger.error('Failed to restore a user profile after Firebase Auth deletion failed.', {
                uid: targetUid,
                error: rollbackError
            });
            throw new HttpsError('internal', 'تعذر حذف الحساب وفشلت استعادة ملف المستخدم؛ يرجى مراجعة الحساب يدوياً.');
        }
        throw error;
    }
    return { uid: targetUid };
}

exports.manageSystemUser = onCall({ region: 'us-central1' }, async request => {
    await requireManager(request);
    const data = request.data || {};
    try {
        if (data.action === 'create') {
            return { profile: await createUser(data) };
        }
        if (data.action === 'update') {
            return { profile: await updateUser(data, request.auth.uid) };
        }
        if (data.action === 'delete') {
            return await deleteUser(data, request.auth.uid);
        }
        throw new HttpsError('invalid-argument', 'إجراء إدارة المستخدم غير صالح.');
    } catch (error) {
        throw asHttpsError(error);
    }
});
