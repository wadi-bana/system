const { applicationDefault, initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { authEmailForUsername } = require('./import-internal-users');

const PROJECT_ID = 'system-1-3c69a';
const username = String(process.env.RESET_USER_USERNAME || '').trim();
const password = String(process.env.RESET_USER_PASSWORD || '');

if (!username || !password || password.length < 12 || Buffer.byteLength(password, 'utf8') > 1024) {
    throw new Error('Set RESET_USER_USERNAME and RESET_USER_PASSWORD (12+ characters).');
}

async function main() {
    const app = initializeApp({
        credential: applicationDefault(),
        projectId: PROJECT_ID
    }, `password-reset-${Date.now()}`);
    try {
        const auth = getAuth(app);
        const email = authEmailForUsername(username);
        const user = await auth.getUserByEmail(email);
        await auth.updateUser(user.uid, { password });
        console.log(`Password reset completed for username "${username}".`);
    } finally {
        await app.delete();
    }
}

main().catch(error => {
    console.error(`Password reset failed: ${error.message}`);
    process.exitCode = 1;
});
