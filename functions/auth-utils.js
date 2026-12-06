const {
    createHmac,
    randomBytes,
    scrypt: scryptCallback,
    timingSafeEqual
} = require('node:crypto');
const { promisify } = require('node:util');

const scrypt = promisify(scryptCallback);

function normalizeUsername(value) {
    return String(value || '').trim().normalize('NFC').toLocaleLowerCase('ar');
}

async function hashPassword(password) {
    const salt = randomBytes(16);
    const derivedKey = await scrypt(password, salt, 64);
    return {
        salt: salt.toString('hex'),
        hash: derivedKey.toString('hex')
    };
}

async function verifyPassword(password, credential) {
    if (!credential || !/^[a-f0-9]{32}$/i.test(credential.salt || '') ||
        !/^[a-f0-9]{128}$/i.test(credential.hash || '')) {
        return false;
    }

    const expected = Buffer.from(credential.hash, 'hex');
    const actual = await scrypt(password, Buffer.from(credential.salt, 'hex'), expected.length);
    return timingSafeEqual(actual, expected);
}

function signSession(uid, secret, credentialUpdatedAt, now = Date.now()) {
    const payload = Buffer.from(JSON.stringify({
        uid,
        credentialUpdatedAt,
        expiresAt: now + 12 * 60 * 60 * 1000
    })).toString('base64url');
    const signature = createHmac('sha256', secret).update(payload).digest('base64url');
    return `${payload}.${signature}`;
}

function verifySession(token, secret, now = Date.now()) {
    if (typeof token !== 'string') return null;
    const [payload, signature, extra] = token.split('.');
    if (!payload || !signature || extra !== undefined) return null;

    const expected = createHmac('sha256', secret).update(payload).digest();
    let received;
    try {
        received = Buffer.from(signature, 'base64url');
    } catch {
        return null;
    }
    if (received.length !== expected.length || !timingSafeEqual(received, expected)) return null;

    try {
        const session = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
        if (typeof session.uid !== 'string' || session.expiresAt <= now) return null;
        return session;
    } catch {
        return null;
    }
}

module.exports = {
    hashPassword,
    normalizeUsername,
    signSession,
    verifyPassword,
    verifySession
};
