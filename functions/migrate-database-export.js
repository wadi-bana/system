const { createHash, randomBytes } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { hashPassword, normalizeUsername } = require('./auth-utils');

const DATABASE_URL = process.env.FIREBASE_DATABASE_URL;
const DEFAULT_EXPORT_PATH = path.join(
    require('node:os').homedir(),
    'Downloads',
    'wadi-bina-f9a77-default-rtdb-export.json'
);
const COLLECTIONS = [
    'buses',
    'trips',
    'drivers',
    'employees',
    'passengers',
    'cargo',
    'vouchers',
    'debtInvoices',
    'transitVisas'
];
const SEQUENCES = ['nextTicketNo', 'nextCargoNo', 'nextDebtInvNo', 'nextTransitNo'];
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

function mapLegacyRole(value) {
    const role = String(value || '').normalize('NFC').trim();
    const knownRoles = {
        owner: 'owner',
        gm: 'gm',
        general_manager: 'general_manager',
        chief_accountant: 'chief_accountant',
        branch_manager_accountant: 'branch_manager_accountant',
        branch_manager: 'branch_manager',
        branch_accountant: 'branch_accountant',
        accountant: 'accountant',
        employee: 'employee',
        driver: 'driver'
    };
    if (knownRoles[role]) return knownRoles[role];
    if (role.includes('مالك')) return 'owner';
    if (role.includes('مدير عام')) return 'gm';
    if (role.includes('مدير فرع') && role.includes('محاسب')) return 'branch_manager_accountant';
    if (role.includes('مدير فرع')) return 'branch_manager';
    if (role.includes('محاسب الفرع') || role.includes('محاسب فرع')) return 'branch_accountant';
    if (role.includes('محاسب رئيسي')) return 'chief_accountant';
    if (role.includes('محاسب')) return 'accountant';
    if (role.includes('موظف')) return 'employee';
    if (role.includes('سائق')) return 'driver';
    throw new Error('Legacy user has an unsupported role; no migration was applied.');
}

function mapLegacyBranch(value) {
    const branch = String(value || '').normalize('NFC').trim();
    const knownBranches = {
        all: 'all',
        ajman: 'ajman',
        abudhabi: 'abudhabi',
        yemen: 'yemen',
        muscat: 'muscat',
        oman: 'oman',
        ain: 'ain',
        mukalla: 'mukalla',
        aden: 'aden'
    };
    if (knownBranches[branch]) return knownBranches[branch];
    if (branch.includes('كل الفروع') || branch.includes('كل الافرع') ||
        branch.includes('جميع الفروع')) return 'all';
    if (branch.includes('ابوظبي') || branch.includes('أبوظبي') || branch.includes('بني ياس')) return 'abudhabi';
    if (branch.includes('عجمان')) return 'ajman';
    if (branch.includes('اليمن')) return 'yemen';
    if (branch.includes('عمان')) return 'muscat';
    if (branch.includes('العين')) return 'ain';
    if (branch.includes('عدن')) return 'aden';
    if (branch.includes('المكلا')) return 'mukalla';
    throw new Error('Legacy user has an unsupported branch; no migration was applied.');
}

function normalizeLegacyDataBranch(value) {
    return BRANCH_LABELS[mapLegacyBranch(value)];
}

function listLegacyUsers(value) {
    if (Array.isArray(value)) return value;
    if (value && typeof value === 'object') return Object.values(value);
    throw new Error('Export must contain a systemusers array or object.');
}

function stableUid(username) {
    const normalized = normalizeUsername(username);
    return `legacy-${createHash('sha256').update(normalized).digest('hex').slice(0, 32)}`;
}

function buildMigrationPlan(source) {
    if (!source || typeof source !== 'object' || Array.isArray(source)) {
        throw new Error('Database export must be a JSON object.');
    }

    const legacyData = source.systemUnifiedData;
    if (!legacyData || typeof legacyData !== 'object' || Array.isArray(legacyData)) {
        throw new Error('Export must contain systemUnifiedData.');
    }
    const currentData = {};
    for (const collection of COLLECTIONS) {
        if (!Array.isArray(legacyData[collection])) {
            throw new Error(`Export collection "${collection}" must be an array.`);
        }
        currentData[collection] = legacyData[collection].map(record => {
            if (!record || typeof record !== 'object' || Array.isArray(record) ||
                typeof record.branch !== 'string') {
                return record;
            }
            return { ...record, branch: normalizeLegacyDataBranch(record.branch) };
        });
    }
    for (const sequence of SEQUENCES) {
        if (!Number.isSafeInteger(legacyData[sequence]) || legacyData[sequence] < 1) {
            throw new Error(`Export sequence "${sequence}" must be a positive integer.`);
        }
        currentData[sequence] = legacyData[sequence];
    }
    const busesById = new Map(currentData.buses
        .filter(bus => bus && bus.id !== undefined && typeof bus.branch === 'string')
        .map(bus => [String(bus.id), bus]));
    currentData.trips = currentData.trips.map(trip => {
        if (!trip || typeof trip !== 'object' || Array.isArray(trip) ||
            (typeof trip.branch === 'string' && trip.branch.trim())) {
            return trip;
        }
        const bus = trip.busId ? busesById.get(String(trip.busId)) : null;
        return bus ? { ...trip, branch: bus.branch } : trip;
    });
    if (Number.isFinite(legacyData._lastUpdated)) {
        currentData._lastUpdated = legacyData._lastUpdated;
    }

    const users = {};
    const access = {};
    const usernames = new Set();
    let ownerCount = 0;
    for (const legacyUser of listLegacyUsers(source.systemusers)) {
        if (!legacyUser || typeof legacyUser !== 'object' || Array.isArray(legacyUser)) {
            throw new Error('Export contains an invalid user record.');
        }
        const username = String(legacyUser.username || '').trim();
        const normalizedUsername = normalizeUsername(username);
        const fullName = String(legacyUser.fullName || legacyUser.name || username).trim();
        const email = String(legacyUser.email || '').trim();
        const phone = String(legacyUser.phone || '').trim();
        if (!normalizedUsername || usernames.has(normalizedUsername)) {
            throw new Error('Export contains a missing or duplicate username.');
        }
        if (username.length > 64 || fullName.length > 120 ||
            email.length > 160 || phone.length > 40) {
            throw new Error('Export contains a user profile that exceeds supported field limits.');
        }
        usernames.add(normalizedUsername);

        const role = mapLegacyRole(legacyUser.role);
        const branchId = mapLegacyBranch(legacyUser.branch);
        const uid = stableUid(username);
        const active = legacyUser.active !== false;
        const profile = {
            username,
            fullName,
            role,
            branchId,
            active,
            hidden: legacyUser.hidden === true,
            email,
            phone,
            photoBase64: String(legacyUser.photoBase64 || '')
        };
        users[uid] = profile;
        access[uid] = {
            enabled: active,
            canWrite: active,
            canManageUsers: active && role === 'owner'
        };
        if (role === 'owner' && active) ownerCount++;
    }
    if (ownerCount !== 1) {
        throw new Error('Export must contain exactly one active owner account.');
    }

    return {
        currentData,
        users,
        access,
        collectionCounts: Object.fromEntries(COLLECTIONS.map(key => [key, currentData[key].length])),
        userCount: Object.keys(users).length
    };
}

async function buildCredentialImportPlan(source) {
    if (!source || typeof source !== 'object' || Array.isArray(source)) {
        throw new Error('Database export must be a JSON object.');
    }

    const users = {};
    const access = {};
    const credentials = {};
    const usernames = new Set();
    let activeOwnerCount = 0;

    for (const legacyUser of listLegacyUsers(source.systemusers)) {
        if (!legacyUser || typeof legacyUser !== 'object' || Array.isArray(legacyUser)) {
            throw new Error('Export contains an invalid user record.');
        }

        const username = String(legacyUser.username || '').trim();
        const normalizedUsername = normalizeUsername(username);
        const password = legacyUser.password;
        if (!normalizedUsername || usernames.has(normalizedUsername)) {
            throw new Error('Export contains a missing or duplicate username.');
        }
        if (typeof password !== 'string' || !password ||
            Buffer.byteLength(password, 'utf8') > 1024) {
            throw new Error('Export contains a user without a supported password.');
        }
        usernames.add(normalizedUsername);

        const role = mapLegacyRole(legacyUser.role);
        const branchId = mapLegacyBranch(legacyUser.branch);
        const uid = stableUid(username);
        const active = legacyUser.active !== false;
        const profile = {
            username,
            fullName: String(legacyUser.fullName || legacyUser.name || username).trim(),
            role,
            branchId,
            active,
            hidden: legacyUser.hidden === true,
            email: String(legacyUser.email || '').trim(),
            phone: String(legacyUser.phone || '').trim(),
            photoBase64: String(legacyUser.photoBase64 || '')
        };
        if (profile.username.length > 64 || profile.fullName.length > 120 ||
            profile.email.length > 160 || profile.phone.length > 40) {
            throw new Error('Export contains a user profile that exceeds supported field limits.');
        }

        users[uid] = profile;
        access[uid] = {
            enabled: active,
            canWrite: active,
            canManageUsers: active && role === 'owner'
        };
        credentials[uid] = {
            ...await hashPassword(password),
            updatedAt: Date.now()
        };
        if (active && role === 'owner') activeOwnerCount++;
    }

    if (activeOwnerCount !== 1) {
        throw new Error('Export must contain exactly one active owner account.');
    }

    return { users, access, credentials, userCount: Object.keys(users).length };
}

function parseArguments(args) {
    let inputPath = DEFAULT_EXPORT_PATH;
    let inputProvided = false;
    let apply = false;
    for (const arg of args) {
        if (arg === '--apply') {
            apply = true;
        } else if (arg.startsWith('--')) {
            throw new Error(`Unknown option: ${arg}`);
        } else if (!inputProvided) {
            inputPath = path.resolve(arg);
            inputProvided = true;
        } else {
            throw new Error('Provide only one export file path.');
        }
    }
    return { inputPath, apply };
}

async function confirmMigration() {
    const { createInterface } = require('node:readline/promises');
    const readline = createInterface({ input: process.stdin, output: process.stdout });
    try {
        const answer = await readline.question(
            'This will remove the legacy systemusers node and its plaintext passwords after importing profiles. Type RESET-LEGACY-USERS to continue: '
        );
        return answer === 'RESET-LEGACY-USERS';
    } finally {
        readline.close();
    }
}

async function applyMigration(plan) {
    const { applicationDefault, initializeApp } = require('firebase-admin/app');
    const { getDatabase } = require('firebase-admin/database');
    if (!DATABASE_URL) {
        throw new Error('Set FIREBASE_DATABASE_URL to the intended Realtime Database URL.');
    }
    const app = initializeApp({
        credential: applicationDefault(),
        databaseURL: DATABASE_URL
    }, `migration-${Date.now()}`);
    const database = getDatabase(app);

    try {
        const targetPaths = ['system/current', 'system/users', 'system/access', 'system/credentials'];
        const snapshots = await Promise.all(targetPaths.map(targetPath =>
            database.ref(targetPath).once('value')
        ));
        const occupiedPaths = targetPaths.filter((_, index) => snapshots[index].exists());
        if (occupiedPaths.length) {
            throw new Error(`Migration stopped because destination paths are not empty: ${occupiedPaths.join(', ')}.`);
        }

        const credentials = {};
        for (const uid of Object.keys(plan.users)) {
            credentials[uid] = {
                ...await hashPassword(randomBytes(32).toString('base64url')),
                updatedAt: Date.now()
            };
        }

        await database.ref().update({
            'system/current': plan.currentData,
            'system/users': plan.users,
            'system/access': plan.access,
            'system/credentials': credentials,
            systemusers: null
        });
    } catch (error) {
        throw error;
    } finally {
        await app.delete();
    }
}

async function main(args = process.argv.slice(2)) {
    const { inputPath, apply } = parseArguments(args);
    const source = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
    const plan = buildMigrationPlan(source);
    const summary = Object.entries(plan.collectionCounts)
        .map(([name, count]) => `${name}=${count}`)
        .join(', ');
    console.log(`Validated ${plan.userCount} user profiles and ${summary}.`);
    console.log('Legacy passwords are not copied; new credentials must be set after import.');

    if (!apply) {
        console.log('Dry run only. No Firebase data was changed. Pass --apply to import after reviewing the export.');
        return;
    }
    if (!await confirmMigration()) {
        console.log('Migration cancelled. No Firebase data was changed.');
        return;
    }
    await applyMigration(plan);
    console.log('Migration completed. Set new passwords for the owner and each user through the internal account setup tools.');
}

if (require.main === module) {
    main().catch(error => {
        console.error(`Migration failed: ${error.message}`);
        process.exitCode = 1;
    });
}

module.exports = {
    buildCredentialImportPlan,
    buildMigrationPlan,
    mapLegacyBranch,
    mapLegacyRole,
    normalizeLegacyDataBranch,
    parseArguments
};
