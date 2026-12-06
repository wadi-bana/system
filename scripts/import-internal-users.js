const fs = require('node:fs');
const path = require('node:path');
const { mapLegacyBranch, mapLegacyRole } = require('../functions/migrate-database-export');

const PROJECT_ID = 'system-1-3c69a';
const DATABASE_URL = 'https://system-1-3c69a-default-rtdb.firebaseio.com';
const USER_ROOT = 'wadi_bina_system/users';
const REQUIRED_USERNAMES = new Set(['محمود', 'محمد', 'يوسف', 'خالد', 'وليد السيد', 'عبدالله']);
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

function normalizeUsername(value) {
    return String(value || '').trim().normalize('NFC').toLocaleLowerCase('ar');
}

function authEmailForUsername(username) {
    const { createHash } = require('node:crypto');
    const normalized = String(username || '').trim().toLowerCase();
    if (!normalized) throw new Error('Export contains an invalid username.');
    const digest = createHash('sha256').update(normalized, 'utf8').digest('hex');
    return `wb-${digest}@${PROJECT_ID}.firebaseapp.com`;
}

function buildUserImportPlan(source) {
    if (!source || typeof source !== 'object' || Array.isArray(source) ||
        !Array.isArray(source.systemusers)) {
        throw new Error('Export must contain a systemusers array.');
    }

    const usernames = new Set();
    let activeOwnerCount = 0;
    const accounts = source.systemusers.map(legacyUser => {
        if (!legacyUser || typeof legacyUser !== 'object' || Array.isArray(legacyUser)) {
            throw new Error('Export contains an invalid user record.');
        }

        const username = String(legacyUser.username || '').trim();
        const normalizedUsername = normalizeUsername(username);
        const password = legacyUser.password;
        if (!normalizedUsername || usernames.has(normalizedUsername)) {
            throw new Error('Export contains a missing or duplicate username.');
        }
        if (typeof password !== 'string' || password.length < 6 ||
            Buffer.byteLength(password, 'utf8') > 1024) {
            throw new Error('Export contains a user with a password Firebase Authentication cannot accept.');
        }
        usernames.add(normalizedUsername);

        const roleCode = mapLegacyRole(legacyUser.role);
        const branchCode = mapLegacyBranch(legacyUser.branch);
        const role = ROLE_LABELS[roleCode];
        const branch = BRANCH_LABELS[branchCode];
        if (!role || !branch) throw new Error('Export contains an unsupported role or branch.');
        const active = legacyUser.active !== false;
        if (active && role === 'مالك') activeOwnerCount++;

        return {
            email: authEmailForUsername(username),
            password,
            profile: {
                username,
                fullName: String(legacyUser.fullName || legacyUser.name || username).trim(),
                role,
                branch,
                branchId: branchCode,
                active,
                hidden: legacyUser.hidden === true,
                email: String(legacyUser.email || '').trim(),
                phone: String(legacyUser.phone || '').trim(),
                photoBase64: String(legacyUser.photoBase64 || '')
            }
        };
    });

    if (accounts.length !== REQUIRED_USERNAMES.size ||
        [...REQUIRED_USERNAMES].some(username => !usernames.has(normalizeUsername(username)))) {
        throw new Error('Export must contain exactly the six requested user accounts.');
    }
    if (activeOwnerCount !== 1) {
        throw new Error('Export must contain exactly one active owner account.');
    }

    const roleCounts = accounts.reduce((counts, account) => {
        counts[account.profile.role] = (counts[account.profile.role] || 0) + 1;
        return counts;
    }, {});
    return { accounts, roleCounts };
}

function parseArguments(args) {
    let inputPath;
    let apply = false;
    for (const arg of args) {
        if (arg === '--apply') {
            apply = true;
        } else if (arg.startsWith('--')) {
            throw new Error(`Unknown option: ${arg}`);
        } else if (!inputPath) {
            inputPath = path.resolve(arg);
        } else {
            throw new Error('Provide only one export file path.');
        }
    }
    if (!inputPath) throw new Error('Provide the path to the legacy database export.');
    return { inputPath, apply };
}

function isImportConfirmed(answer) {
    const confirmation = String(answer || '').trim();
    return confirmation === 'IMPORT-SIX-USERS'
        || confirmation === 'Type IMPORT-SIX-USERS';
}

async function confirmImport() {
    const { createInterface } = require('node:readline/promises');
    const readline = createInterface({ input: process.stdin, output: process.stdout });
    try {
        const answer = await readline.question(
            'This will create six Firebase Authentication accounts and user profiles. Enter IMPORT-SIX-USERS to continue (the full phrase "Type IMPORT-SIX-USERS" is also accepted): '
        );
        return isImportConfirmed(answer);
    } finally {
        readline.close();
    }
}

async function applyImport(accounts) {
    const { applicationDefault, initializeApp } = require('firebase-admin/app');
    const { getAuth } = require('firebase-admin/auth');
    const { getDatabase } = require('firebase-admin/database');
    const app = initializeApp({
        credential: applicationDefault(),
        projectId: PROJECT_ID,
        databaseURL: DATABASE_URL
    }, `user-import-${Date.now()}`);
    const auth = getAuth(app);
    const database = getDatabase(app);
    const createdUsers = [];

    try {
        const profilesRef = database.ref(USER_ROOT);
        const snapshot = await profilesRef.get();
        const existingProfiles = snapshot.val() || {};
        const existingUsernames = new Set(
            Object.values(existingProfiles).map(profile => normalizeUsername(profile?.username))
        );
        if (accounts.some(account => existingUsernames.has(normalizeUsername(account.profile.username)))) {
            throw new Error('Import stopped because a requested username already exists in Realtime Database.');
        }

        for (const account of accounts) {
            try {
                await auth.getUserByEmail(account.email);
                throw new Error('Import stopped because a requested Firebase Authentication account already exists.');
            } catch (error) {
                if (error.code !== 'auth/user-not-found') throw error;
            }
        }

        const profileUpdates = {};
        try {
            for (const account of accounts) {
                const user = await auth.createUser({
                    email: account.email,
                    password: account.password,
                    displayName: account.profile.fullName
                });
                createdUsers.push(user.uid);
                profileUpdates[user.uid] = { ...account.profile, uid: user.uid };
            }
            await profilesRef.update(profileUpdates);
        } catch (error) {
            for (const uid of createdUsers) {
                try {
                    await auth.deleteUser(uid);
                } catch (cleanupError) {
                    console.error('Failed to remove a partially imported auth account:', cleanupError.message);
                }
            }
            throw error;
        }
    } finally {
        await app.delete();
    }
}

async function main(args = process.argv.slice(2)) {
    const { inputPath, apply } = parseArguments(args);
    const source = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
    const plan = buildUserImportPlan(source);
    console.log(`Validated ${plan.accounts.length} user profiles and role assignments.`);
    console.log(`Role counts: ${JSON.stringify(plan.roleCounts)}.`);

    if (!apply) {
        console.log('Dry run only. No Firebase data was changed. Pass --apply after reviewing the summary.');
        return;
    }
    if (!await confirmImport()) {
        console.log('Import cancelled. No Firebase data was changed.');
        return;
    }
    await applyImport(plan.accounts);
    console.log('Six Firebase Authentication accounts and profiles imported successfully.');
}

if (require.main === module) {
    main().catch(error => {
        console.error(`User import failed: ${error.message}`);
        process.exitCode = 1;
    });
}

module.exports = {
    authEmailForUsername,
    buildUserImportPlan,
    isImportConfirmed,
    parseArguments
};
