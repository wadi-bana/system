const { createRequire } = require('node:module');
const { randomUUID } = require('node:crypto');
const requireFromFunctions = createRequire(require.resolve('../functions/package.json'));
const { applicationDefault, initializeApp } = requireFromFunctions('firebase-admin/app');
const { getDatabase } = requireFromFunctions('firebase-admin/database');
const { hashPassword, normalizeUsername } = require('../functions/auth-utils');

const databaseURL = 'https://wadi-bina-f9a77-default-rtdb.asia-southeast1.firebasedatabase.app';
const username = String(process.env.SYSTEM_OWNER_USERNAME || '').trim();
const password = String(process.env.SYSTEM_OWNER_PASSWORD || '');
const fullName = String(process.env.SYSTEM_OWNER_FULL_NAME || username).trim();

if (!username || !password || !fullName || Buffer.byteLength(password, 'utf8') < 12 ||
    Buffer.byteLength(password, 'utf8') > 1024) {
    throw new Error('Set SYSTEM_OWNER_USERNAME, SYSTEM_OWNER_PASSWORD (12+ characters), and optionally SYSTEM_OWNER_FULL_NAME.');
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
    if (found) {
        [uid] = found;
        const role = found[1]?.role;
        if (role !== 'owner' && role !== 'مالك') {
            throw new Error('The selected username exists but is not an owner account.');
        }
    } else {
        if (Object.values(users).some(profile => profile?.role === 'owner' || profile?.role === 'مالك')) {
            throw new Error('An owner already exists. Use that owner username to initialize its internal password.');
        }
        uid = randomUUID();
    }

    const credentialRef = database.ref(`system/credentials/${uid}`);
    const existingCredential = await credentialRef.once('value');
    if (existingCredential.exists()) {
        throw new Error('Internal credentials already exist for this owner; bootstrap can only run once.');
    }

    const profile = found
        ? { ...found[1], active: true }
        : {
            username,
            fullName,
            role: 'owner',
            branchId: 'all',
            active: true,
            hidden: false,
            email: '',
            phone: '',
            photoBase64: ''
        };
    const credential = await hashPassword(password);
    await database.ref().update({
        [`system/users/${uid}`]: profile,
        [`system/access/${uid}`]: {
            enabled: true,
            canWrite: true,
            canManageUsers: true
        },
        [`system/credentials/${uid}`]: { ...credential, updatedAt: Date.now() }
    });

    console.log(`Internal owner initialized for username "${username}".`);
}

bootstrapOwner().catch(error => {
    console.error('Owner bootstrap failed:', error.message);
    process.exitCode = 1;
});
