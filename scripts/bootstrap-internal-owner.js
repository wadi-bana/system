const { createHash } = require('node:crypto');
const { createRequire } = require('node:module');
const requireFromFunctions = createRequire(require.resolve('../functions/package.json'));
const { applicationDefault, initializeApp } = requireFromFunctions('firebase-admin/app');
const { getDatabase } = requireFromFunctions('firebase-admin/database');
const { hashPassword, normalizeUsername } = require('../functions/auth-utils');

const databaseURL = 'https://wadi-bana-b585b-default-rtdb.firebaseio.com';
const username = String(process.env.SYSTEM_OWNER_USERNAME || '').trim();
const password = String(process.env.SYSTEM_OWNER_PASSWORD || '');
const fullName = String(process.env.SYSTEM_OWNER_FULL_NAME || username).trim();
const email = String(process.env.SYSTEM_OWNER_EMAIL || '').trim();

if (!username || username.length > 64 || !password || !fullName || password.length < 12 ||
    Buffer.byteLength(password, 'utf8') > 1024 || fullName.length > 120 || email.length > 160) {
    throw new Error('Set SYSTEM_OWNER_USERNAME and SYSTEM_OWNER_PASSWORD (12+ characters); SYSTEM_OWNER_FULL_NAME and SYSTEM_OWNER_EMAIL are optional.');
}

initializeApp({
    credential: applicationDefault(),
    databaseURL
});

async function bootstrapOwner() {
    const database = getDatabase();
    const usersRef = database.ref('system/users');
    const usersSnapshot = await usersRef.once('value');
    const users = usersSnapshot.val() || {};
    const normalizedUsername = normalizeUsername(username);
    const found = Object.entries(users).find(([, profile]) =>
        normalizeUsername(profile?.username) === normalizedUsername
    );

    let uid;
    let profile;
    if (found) {
        [uid] = found;
        if (found[1]?.role !== 'owner' && found[1]?.role !== 'مالك') {
            throw new Error('The selected username exists but is not an owner account.');
        }
        profile = {
            ...found[1],
            username: found[1].username,
            fullName,
            active: true,
            email: email || String(found[1].email || ''),
            hidden: false
        };
    } else {
        if (Object.values(users).some(user => user?.role === 'owner' || user?.role === 'مالك')) {
            throw new Error('An owner already exists. Use that owner username to set its internal password.');
        }
        uid = `owner-${createHash('sha256').update(normalizedUsername).digest('hex').slice(0, 32)}`;
        if (users[uid]) throw new Error('Generated owner identifier is already in use.');
        profile = {
            username,
            fullName,
            role: 'owner',
            branchId: 'all',
            active: true,
            hidden: false,
            email,
            phone: '',
            photoBase64: ''
        };
    }

    const credential = await hashPassword(password);
    await database.ref().update({
        [`system/users/${uid}`]: profile,
        [`system/access/${uid}`]: {
            enabled: true,
            canWrite: true,
            canManageUsers: true
        },
        [`system/credentials/${uid}`]: {
            ...credential,
            updatedAt: Date.now()
        }
    });

    console.log(`Internal owner initialized for username "${username}".`);
}

bootstrapOwner().catch(error => {
    console.error('Owner bootstrap failed:', error.message);
    process.exitCode = 1;
});
