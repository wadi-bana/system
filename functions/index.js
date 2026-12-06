const { initializeApp } = require('firebase-admin/app');
const { getDatabase } = require('firebase-admin/database');
const { defineSecret } = require('firebase-functions/params');
const { onRequest } = require('firebase-functions/v2/https');
const {
    hashPassword,
    normalizeUsername,
    signSession,
    verifyPassword,
    verifySession
} = require('./auth-utils');

const databaseURL = process.env.FIREBASE_DATABASE_URL;
const sessionSecret = defineSecret('SYSTEM_SESSION_SECRET');
const appOrigins = (process.env.SYSTEM_ALLOWED_ORIGINS || 'https://wadi-bana.github.io')
    .split(',')
    .map(origin => origin.trim())
    .filter(Boolean);

let databaseInstance;
const database = {
    ref(...args) {
        if (!databaseURL) {
            throw new Error('FIREBASE_DATABASE_URL must be configured for the system API.');
        }
        if (!databaseInstance) {
            databaseInstance = getDatabase(initializeApp({ databaseURL }));
        }
        return databaseInstance.ref(...args);
    }
};

class ApiError extends Error {
    constructor(status, code, message) {
        super(message);
        this.status = status;
        this.code = code;
    }
}

function cleanProfile(profile, uid) {
    if (!profile || typeof profile !== 'object') return null;
    return {
        uid,
        username: String(profile.username || ''),
        fullName: String(profile.fullName || profile.username || ''),
        role: String(profile.role || 'employee'),
        branchId: String(profile.branchId || 'ajman'),
        active: profile.active === true,
        hidden: profile.hidden === true,
        email: String(profile.email || ''),
        phone: String(profile.phone || ''),
        photoBase64: String(profile.photoBase64 || '')
    };
}

function isOwner(profile) {
    return profile.role === 'owner' || profile.role === 'مالك';
}

function isManager(access) {
    return access?.canManageUsers === true;
}

function getSessionSecret() {
    const secret = sessionSecret.value();
    if (Buffer.byteLength(secret, 'utf8') < 32) {
        throw new Error('SYSTEM_SESSION_SECRET must contain at least 32 bytes.');
    }
    return secret;
}

function safePath(value) {
    if (typeof value !== 'string') throw new ApiError(400, 'invalid-path', 'مسار قاعدة البيانات غير صالح.');
    const path = value.replace(/^\/+|\/+$/g, '');
    if (path.includes('..') || path.includes('//') || path.includes('.info')) {
        throw new ApiError(400, 'invalid-path', 'مسار قاعدة البيانات غير صالح.');
    }
    return path;
}

async function loadAuthenticatedUser(req) {
    const header = String(req.get('authorization') || '');
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    const session = verifySession(token, getSessionSecret());
    if (!session) throw new ApiError(401, 'session-expired', 'انتهت الجلسة. سجّل الدخول مجددًا.');

    const [profileSnapshot, accessSnapshot, credentialSnapshot] = await Promise.all([
        database.ref(`system/users/${session.uid}`).once('value'),
        database.ref(`system/access/${session.uid}`).once('value'),
        database.ref(`system/credentials/${session.uid}`).once('value')
    ]);
    const profile = cleanProfile(profileSnapshot.val(), session.uid);
    const access = accessSnapshot.val();
    const credential = credentialSnapshot.val();
    if (!credential || credential.updatedAt !== session.credentialUpdatedAt) {
        throw new ApiError(401, 'session-expired', 'انتهت الجلسة. سجّل الدخول مجددًا.');
    }
    if (!profile || !profile.active || access?.enabled !== true) {
        throw new ApiError(403, 'account-disabled', 'الحساب غير مفعّل. تواصل مع مسؤول النظام.');
    }
    return { uid: session.uid, profile, access };
}

async function findUserByUsername(username) {
    const snapshot = await database.ref('system/users').once('value');
    const users = snapshot.val() || {};
    const normalized = normalizeUsername(username);
    return Object.entries(users).find(([, profile]) =>
        normalizeUsername(profile?.username) === normalized
    ) || null;
}

function checkOrigin(req, res) {
    const origin = req.get('origin');
    if (!origin || !appOrigins.includes(origin)) {
        throw new ApiError(403, 'origin-not-allowed', 'هذا النطاق غير مصرح له بالاتصال بالخادم.');
    }
    res.set('Access-Control-Allow-Origin', origin);
    res.set('Vary', 'Origin');
    res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
}

function loginAttemptRef(username) {
    const crypto = require('node:crypto');
    const key = crypto.createHash('sha256').update(normalizeUsername(username)).digest('hex');
    return database.ref(`system/loginAttempts/${key}`);
}

async function checkLoginRateLimit(username) {
    const attemptRef = loginAttemptRef(username);
    const now = Date.now();
    const result = await attemptRef.transaction(current => {
        if (current?.lockedUntil > now) return;
        if (!current || now - current.windowStartedAt >= 15 * 60 * 1000) {
            return { count: 0, windowStartedAt: now, lockedUntil: 0 };
        }
        return current;
    });
    if (!result.committed && result.snapshot.val()?.lockedUntil > now) {
        throw new ApiError(429, 'too-many-attempts', 'تم إيقاف المحاولات مؤقتًا. حاول بعد 15 دقيقة.');
    }
    return attemptRef;
}

async function recordFailedLogin(attemptRef) {
    const now = Date.now();
    await attemptRef.transaction(current => {
        const withinWindow = current && now - current.windowStartedAt < 15 * 60 * 1000;
        const count = withinWindow ? Number(current.count || 0) + 1 : 1;
        return {
            count,
            windowStartedAt: withinWindow ? current.windowStartedAt : now,
            lockedUntil: count >= 8 ? now + 15 * 60 * 1000 : 0
        };
    });
}

function validateProfile(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input) ||
        (input.active !== undefined && typeof input.active !== 'boolean') ||
        (input.hidden !== undefined && typeof input.hidden !== 'boolean')) {
        throw new ApiError(400, 'invalid-profile', 'بيانات المستخدم أو الصلاحية غير صالحة.');
    }
    const profile = {
        username: String(input?.username || '').trim(),
        fullName: String(input?.fullName || '').trim(),
        role: String(input?.role || 'employee'),
        branchId: String(input?.branchId || 'ajman'),
        active: input?.active !== false,
        hidden: input?.hidden === true,
        email: String(input?.email || '').trim(),
        phone: String(input?.phone || '').trim(),
        photoBase64: String(input?.photoBase64 || '')
    };
    const roles = [
        'owner', 'gm', 'chief_accountant', 'branch_manager_accountant',
        'branch_manager', 'branch_accountant', 'employee'
    ];
    const branches = ['all', 'ajman', 'abudhabi', 'yemen', 'muscat', 'oman', 'ain', 'mukalla', 'aden'];
    if (!profile.username || profile.username.length > 64 ||
        !profile.fullName || profile.fullName.length > 120 ||
        profile.email.length > 160 || profile.phone.length > 40 ||
        !roles.includes(profile.role) || !branches.includes(profile.branchId)) {
        throw new ApiError(400, 'invalid-profile', 'بيانات المستخدم أو الصلاحية غير صالحة.');
    }
    return profile;
}

function validatePassword(password) {
    return typeof password === 'string' &&
        Buffer.byteLength(password, 'utf8') >= 12 &&
        Buffer.byteLength(password, 'utf8') <= 1024;
}

function requireManager(user) {
    if (!isManager(user.access) || !isOwner(user.profile)) {
        throw new ApiError(403, 'forbidden', 'إدارة الحسابات متاحة لحساب المالك فقط.');
    }
}

async function readDatabasePath(path, user) {
    if (path === 'system/current' || /^system\/transitPdfs\/[^/]+$/.test(path)) {
        return database.ref(path).once('value');
    }
    if (path === 'system/users') {
        requireManager(user);
        const snapshot = await database.ref(path).once('value');
        const profiles = snapshot.val() || {};
        return {
            val: () => Object.fromEntries(Object.entries(profiles)
                .map(([uid, profile]) => [uid, cleanProfile(profile, uid)])),
            exists: () => snapshot.exists()
        };
    }
    const userMatch = path.match(/^system\/users\/([^/]+)$/);
    if (userMatch && userMatch[1] === user.uid) {
        const snapshot = await database.ref(path).once('value');
        return {
            val: () => cleanProfile(snapshot.val(), userMatch[1]),
            exists: () => snapshot.exists()
        };
    }
    if (userMatch && isManager(user.access)) {
        requireManager(user);
        const snapshot = await database.ref(path).once('value');
        return {
            val: () => cleanProfile(snapshot.val(), userMatch[1]),
            exists: () => snapshot.exists()
        };
    }
    throw new ApiError(403, 'forbidden', 'ليس لديك صلاحية قراءة هذا المسار.');
}

async function writeDatabasePath(action, path, value, user) {
    if (path === 'system/current' && action === 'set') {
        if (user.access.canWrite !== true) throw new ApiError(403, 'forbidden', 'هذا الحساب لا يملك صلاحية الحفظ.');
        await database.ref(path).set(value);
        return null;
    }

    if (/^system\/transitPdfs\/[^/]+$/.test(path) && action === 'set') {
        if (user.access.canWrite !== true) throw new ApiError(403, 'forbidden', 'هذا الحساب لا يملك صلاحية الحفظ.');
        await database.ref(path).set(value);
        return null;
    }

    const profileMatch = path.match(/^system\/users\/([^/]+)$/);
    if (profileMatch && action === 'set' && profileMatch[1] === user.uid) {
        const existingSnapshot = await database.ref(path).once('value');
        const existing = existingSnapshot.val();
        const profile = validateProfile(value);
        if (!existing ||
            normalizeUsername(profile.username) !== normalizeUsername(existing.username) ||
            profile.role !== existing.role ||
            profile.branchId !== existing.branchId ||
            profile.active !== existing.active) {
            throw new ApiError(403, 'profile-restricted', 'لا يمكن تغيير اسم المستخدم أو الصلاحية أو الفرع من الملف الشخصي.');
        }
        await database.ref(path).set(profile);
        return null;
    }

    if (action === 'update' && path === 'system/current') {
        if (user.access.canWrite !== true) throw new ApiError(403, 'forbidden', 'هذا الحساب لا يملك صلاحية الحفظ.');
        if (!value || typeof value !== 'object' || Array.isArray(value)) {
            throw new ApiError(400, 'invalid-update', 'بيانات التحديث غير صالحة.');
        }
        await database.ref(path).update(value);
        return null;
    }

    if (action === 'update' && path === '') {
        if (user.access.canWrite !== true) throw new ApiError(403, 'forbidden', 'هذا الحساب لا يملك صلاحية الحفظ.');
        if (!value || typeof value !== 'object' || Array.isArray(value) ||
            Object.keys(value).some(key => !/^system\/transitPdfs\/[^/]+$/.test(safePath(key)))) {
            throw new ApiError(403, 'forbidden', 'ليس لديك صلاحية تعديل هذه المسارات.');
        }
        await database.ref().update(value);
        return null;
    }

    throw new ApiError(403, 'forbidden', 'ليس لديك صلاحية تعديل هذا المسار.');
}

async function saveManagedUsers(users, removedUids, actor) {
    requireManager(actor);
    if (!Array.isArray(users) || users.length > 200 ||
        !Array.isArray(removedUids) || removedUids.length > 200) {
        throw new ApiError(400, 'invalid-users', 'قائمة المستخدمين غير صالحة.');
    }

    const currentSnapshot = await database.ref('system/users').once('value');
    const current = currentSnapshot.val() || {};
    const next = {};
    const usernames = new Set();
    const userIds = new Set();
    for (const entry of users) {
        const uid = String(entry?.uid || '');
        if (!/^[A-Za-z0-9_-]{1,128}$/.test(uid)) {
            throw new ApiError(400, 'invalid-user-id', 'معرّف المستخدم غير صالح.');
        }
        if (userIds.has(uid)) throw new ApiError(400, 'duplicate-user-id', 'معرّف المستخدم مكرر.');
        userIds.add(uid);
        const profile = validateProfile(entry);
        const normalized = normalizeUsername(profile.username);
        if (usernames.has(normalized)) throw new ApiError(409, 'duplicate-username', 'اسم المستخدم مستخدم بالفعل.');
        usernames.add(normalized);

        const old = current[uid];
        if (isOwner(profile) && !old) throw new ApiError(403, 'owner-protected', 'لا يمكن إنشاء مالك جديد من هذه الشاشة.');
        if (old && isOwner(old) && uid !== actor.uid) {
            throw new ApiError(403, 'owner-protected', 'لا يمكن تعديل حساب مالك آخر.');
        }
        if (old && normalizeUsername(old.username) !== normalized) {
            throw new ApiError(400, 'username-immutable', 'لا يمكن تغيير اسم المستخدم بعد إنشائه.');
        }
        next[uid] = profile;
    }

    if (!next[actor.uid] || !isOwner(next[actor.uid]) || !next[actor.uid].active) {
        throw new ApiError(403, 'owner-protected', 'لا يمكن حذف حساب المالك النشط أو تعطيله.');
    }

    const updates = { 'system/users': next };
    const credentialsToRemove = [];
    for (const [uid, profile] of Object.entries(next)) {
        updates[`system/access/${uid}`] = {
            enabled: profile.active,
            canWrite: profile.active,
            canManageUsers: profile.active && isOwner(profile)
        };
    }
    for (const uid of removedUids) {
        if (typeof uid !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(uid) ||
            next[uid] || !current[uid]) {
            throw new ApiError(400, 'invalid-user-id', 'قائمة المستخدمين المحذوفين غير صالحة.');
        }
        if (uid === actor.uid || isOwner(current[uid])) {
            throw new ApiError(403, 'owner-protected', 'لا يمكن إزالة حساب المالك النشط.');
        }
        updates[`system/access/${uid}`] = {
            enabled: false,
            canWrite: false,
            canManageUsers: false
        };
        credentialsToRemove.push(database.ref(`system/credentials/${uid}`).remove());
    }

    await database.ref().update(updates);
    await Promise.all(credentialsToRemove);
}

async function createManagedUser(input, password, actor) {
    requireManager(actor);
    if (!validatePassword(password)) {
        throw new ApiError(400, 'weak-password', 'كلمة المرور يجب ألا تقل عن 12 حرفًا.');
    }
    const uid = String(input?.uid || '');
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(uid)) {
        throw new ApiError(400, 'invalid-user-id', 'معرّف المستخدم غير صالح.');
    }
    const profile = validateProfile(input);
    if (isOwner(profile)) throw new ApiError(403, 'owner-protected', 'لا يمكن إنشاء حساب مالك جديد.');

    const [usersSnapshot, credentialSnapshot] = await Promise.all([
        database.ref('system/users').once('value'),
        database.ref(`system/credentials/${uid}`).once('value')
    ]);
    const users = usersSnapshot.val() || {};
    if (users[uid] || credentialSnapshot.exists()) {
        throw new ApiError(409, 'user-exists', 'معرّف المستخدم مستخدم بالفعل.');
    }
    if (Object.values(users).some(existing =>
        normalizeUsername(existing?.username) === normalizeUsername(profile.username))) {
        throw new ApiError(409, 'duplicate-username', 'اسم المستخدم مستخدم بالفعل.');
    }

    const credential = await hashPassword(password);
    await database.ref().update({
        [`system/users/${uid}`]: profile,
        [`system/access/${uid}`]: {
            enabled: profile.active,
            canWrite: profile.active,
            canManageUsers: false
        },
        [`system/credentials/${uid}`]: { ...credential, updatedAt: Date.now() }
    });
}

async function replaceCredential(uid, password) {
    const passwordHash = await hashPassword(password);
    const credentialRef = database.ref(`system/credentials/${uid}`);
    const result = await credentialRef.transaction(current => ({
        ...passwordHash,
        updatedAt: Math.max(Date.now(), Number(current?.updatedAt || 0) + 1)
    }));
    if (!result.committed) throw new Error('Could not update the internal credential.');
    return result.snapshot.val();
}

async function setManagedUserPassword(uid, password, actor) {
    requireManager(actor);
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(String(uid || '')) || !validatePassword(password)) {
        throw new ApiError(400, 'invalid-password-reset', 'معرّف المستخدم أو كلمة المرور غير صالحة.');
    }
    const profileSnapshot = await database.ref(`system/users/${uid}`).once('value');
    const profile = profileSnapshot.val();
    if (!profile) throw new ApiError(404, 'user-not-found', 'المستخدم غير موجود.');
    if (isOwner(profile)) {
        throw new ApiError(403, 'owner-protected', 'لا يمكن تغيير كلمة مرور حساب المالك من شاشة الإدارة.');
    }
    await replaceCredential(uid, password);
}

async function handleAction(action, body, req) {
    if (action === 'auth/login') {
        const username = String(body.username || '').trim();
        const password = String(body.password || '');
        if (!username || !password || Buffer.byteLength(password, 'utf8') > 1024) {
            throw new ApiError(400, 'missing-credentials', 'أدخل اسم المستخدم وكلمة المرور.');
        }
        const attemptRef = await checkLoginRateLimit(username);
        const match = await findUserByUsername(username);
        if (!match) {
            await recordFailedLogin(attemptRef);
            throw new ApiError(401, 'invalid-credentials', 'اسم المستخدم أو كلمة المرور غير صحيحة.');
        }
        const [accessSnapshot, credentialSnapshot] = await Promise.all([
            database.ref(`system/access/${match[0]}`).once('value'),
            database.ref(`system/credentials/${match[0]}`).once('value')
        ]);
        const access = accessSnapshot.val();
        const profile = cleanProfile(match[1], match[0]);
        const credential = credentialSnapshot.val();
        const valid = await verifyPassword(password, credential);
        if (!valid || !profile.active || access?.enabled !== true) {
            await recordFailedLogin(attemptRef);
            throw new ApiError(401, 'invalid-credentials', 'اسم المستخدم أو كلمة المرور غير صحيحة.');
        }
        await attemptRef.remove();
        return {
            token: signSession(match[0], getSessionSecret(), credential.updatedAt),
            profile,
            access
        };
    }

    const user = await loadAuthenticatedUser(req);
    if (action === 'db/get') {
        const snapshot = await readDatabasePath(safePath(body.path), user);
        return { exists: snapshot.exists(), value: snapshot.val() };
    }
    if (action === 'db/set' || action === 'db/update') {
        await writeDatabasePath(action.slice(3), safePath(body.path), body.value, user);
        return { ok: true };
    }
    if (action === 'db/push') {
        if (safePath(body.path) !== 'system/audit') {
            throw new ApiError(403, 'forbidden', 'ليس لديك صلاحية الكتابة في هذا المسار.');
        }
        const entry = {
            ...(body.value && typeof body.value === 'object' ? body.value : {}),
            uid: user.uid,
            actor: user.profile.fullName || user.profile.username,
            actorUsername: user.profile.username,
            timestamp: Date.now()
        };
        const auditRef = database.ref('system/audit').push();
        await auditRef.set(entry);
        return { key: auditRef.key };
    }
    if (action === 'users/create') {
        await createManagedUser(body.profile, body.password, user);
        return { ok: true };
    }
    if (action === 'users/set-password') {
        await setManagedUserPassword(body.uid, body.password, user);
        return { ok: true };
    }
    if (action === 'users/save') {
        await saveManagedUsers(body.users, body.removedUids, user);
        return { ok: true };
    }
    if (action === 'auth/change-password') {
        if (!validatePassword(body.password)) {
            throw new ApiError(400, 'weak-password', 'كلمة المرور يجب ألا تقل عن 12 حرفًا.');
        }
        const credential = await replaceCredential(user.uid, body.password);
        return {
            token: signSession(user.uid, getSessionSecret(), credential.updatedAt)
        };
    }
    throw new ApiError(404, 'unknown-action', 'العملية المطلوبة غير معروفة.');
}

async function streamSystemData(req, res, path) {
    const user = await loadAuthenticatedUser(req);
    if (path !== 'system/current' || user.access.enabled !== true) {
        throw new ApiError(403, 'forbidden', 'ليس لديك صلاحية بثّ هذا المسار.');
    }

    res.status(200).set({
        'Cache-Control': 'no-cache, no-transform',
        'Content-Type': 'text/event-stream; charset=utf-8',
        'X-Accel-Buffering': 'no'
    });
    res.flushHeaders();

    const dataRef = database.ref(path);
    let closed = false;
    let checkingSession = false;
    const closeStream = () => {
        if (closed) return;
        closed = true;
        clearInterval(heartbeat);
        dataRef.off('value', sendSnapshot);
    };
    const sendSnapshot = snapshot => {
        if (!closed) res.write(`data: ${JSON.stringify(snapshot.val())}\n\n`);
    };
    const heartbeat = setInterval(async () => {
        if (checkingSession || closed) return;
        checkingSession = true;
        try {
            await loadAuthenticatedUser(req);
            if (!closed) res.write(': keep-alive\n\n');
        } catch (error) {
            console.warn('Closing a stream after its session became invalid:', error.message);
            if (!closed) res.end();
            closeStream();
        } finally {
            checkingSession = false;
        }
    }, 25000);

    res.on('close', closeStream);
    dataRef.on('value', sendSnapshot, error => {
        console.error('Realtime database stream failed:', error);
        if (!closed) res.end();
        closeStream();
    });
}

exports.systemApi = onRequest({
    region: 'asia-southeast1',
    secrets: [sessionSecret],
    timeoutSeconds: 3600,
    memory: '256MiB'
}, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
        checkOrigin(req, res);
        if (req.method === 'OPTIONS') {
            res.status(204).send('');
            return;
        }
        if (req.method !== 'POST') {
            res.status(405).json({ error: 'method-not-allowed', message: 'طريقة الطلب غير مدعومة.' });
            return;
        }
        const body = req.body;
        if (!body || typeof body !== 'object' || Array.isArray(body) ||
            JSON.stringify(body).length > 5 * 1024 * 1024) {
            throw new ApiError(400, 'invalid-request', 'بيانات الطلب غير صالحة أو أكبر من الحد المسموح.');
        }
        if (body.action === 'db/stream') {
            await streamSystemData(req, res, safePath(body.path));
            return;
        }
        const result = await handleAction(String(body.action || ''), body, req);
        res.status(200).json(result);
    } catch (error) {
        const status = error instanceof ApiError ? error.status : 500;
        if (status === 500) console.error('System API request failed:', error);
        if (res.headersSent) {
            res.end();
            return;
        }
        res.status(status).json({
            error: error.code || 'internal-error',
            message: error instanceof ApiError ? error.message : 'تعذر إكمال الطلب.'
        });
    }
});
