const fs = require('node:fs');
const path = require('node:path');
const { buildCredentialImportPlan } = require('../functions/migrate-database-export');

const DATABASE_URL = process.env.FIREBASE_DATABASE_URL;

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

async function confirmImport() {
    const { createInterface } = require('node:readline/promises');
    const readline = createInterface({ input: process.stdin, output: process.stdout });
    try {
        const answer = await readline.question(
            'This will add user profiles and hashed credentials to the selected Realtime Database. Type IMPORT-LEGACY-USERS to continue: '
        );
        return answer === 'IMPORT-LEGACY-USERS';
    } finally {
        readline.close();
    }
}

async function applyImport(plan) {
    if (!DATABASE_URL) {
        throw new Error('Set FIREBASE_DATABASE_URL to the intended Realtime Database URL.');
    }
    const { createRequire } = require('node:module');
    const requireFromFunctions = createRequire(require.resolve('../functions/package.json'));
    const { applicationDefault, initializeApp } = requireFromFunctions('firebase-admin/app');
    const { getDatabase } = requireFromFunctions('firebase-admin/database');

    const app = initializeApp({
        credential: applicationDefault(),
        databaseURL: DATABASE_URL
    }, `user-import-${Date.now()}`);
    const database = getDatabase(app);

    try {
        const [usersSnapshot, accessSnapshot, credentialsSnapshot] = await Promise.all([
            database.ref('system/users').once('value'),
            database.ref('system/access').once('value'),
            database.ref('system/credentials').once('value')
        ]);
        const existingUsers = usersSnapshot.val() || {};
        const existingAccess = accessSnapshot.val() || {};
        const existingCredentials = credentialsSnapshot.val() || {};
        const existingUsernames = new Set(
            Object.values(existingUsers).map(user =>
                String(user?.username || '').trim().normalize('NFC').toLocaleLowerCase('ar')
            )
        );
        const incomingUsernames = new Set();
        for (const [uid, profile] of Object.entries(plan.users)) {
            const username = profile.username.normalize('NFC').toLocaleLowerCase('ar');
            if (existingUsers[uid] || existingAccess[uid] || existingCredentials[uid] ||
                existingUsernames.has(username) || incomingUsernames.has(username)) {
                throw new Error('Import stopped because an account ID or username already exists in the destination.');
            }
            incomingUsernames.add(username);
        }
        if (Object.values(existingUsers).some(user =>
            user?.active === true && (user.role === 'owner' || user.role === 'مالك')
        )) {
            throw new Error('Import stopped because the destination already has an active owner account.');
        }

        const updates = {};
        for (const [uid, profile] of Object.entries(plan.users)) {
            updates[`system/users/${uid}`] = profile;
            updates[`system/access/${uid}`] = plan.access[uid];
            updates[`system/credentials/${uid}`] = plan.credentials[uid];
        }
        await database.ref().update(updates);
    } finally {
        await app.delete();
    }
}

async function main(args = process.argv.slice(2)) {
    const { inputPath, apply } = parseArguments(args);
    const source = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
    const plan = await buildCredentialImportPlan(source);
    const roleCounts = Object.values(plan.users).reduce((counts, profile) => {
        counts[profile.role] = (counts[profile.role] || 0) + 1;
        return counts;
    }, {});
    console.log(`Validated ${plan.userCount} user profiles and hashed credentials.`);
    console.log(`Role counts: ${JSON.stringify(roleCounts)}.`);

    if (!apply) {
        console.log('Dry run only. No Firebase data was changed. Pass --apply to import after reviewing the summary.');
        return;
    }
    if (!await confirmImport()) {
        console.log('Import cancelled. No Firebase data was changed.');
        return;
    }
    await applyImport(plan);
    console.log('User profiles and hashed credentials imported successfully.');
}

if (require.main === module) {
    main().catch(error => {
        console.error(`User import failed: ${error.message}`);
        process.exitCode = 1;
    });
}

module.exports = { parseArguments };
