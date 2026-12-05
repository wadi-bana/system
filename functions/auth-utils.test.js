const test = require('node:test');
const assert = require('node:assert/strict');
const {
    hashPassword,
    normalizeUsername,
    signSession,
    verifyPassword,
    verifySession
} = require('./auth-utils');

test('password hashes verify only the original password', async () => {
    const credential = await hashPassword('a long test password');
    assert.equal(await verifyPassword('a long test password', credential), true);
    assert.equal(await verifyPassword('another password', credential), false);
});

test('session tokens are signed and expire', () => {
    const token = signSession('user-1', 'test-secret', 500, 1000);
    assert.equal(verifySession(token, 'test-secret', 2000).uid, 'user-1');
    assert.equal(verifySession(token, 'test-secret', 2000).credentialUpdatedAt, 500);
    assert.equal(verifySession(token, 'wrong-secret', 2000), null);
    assert.equal(verifySession(token, 'test-secret', 12 * 60 * 60 * 1000 + 1001), null);
});

test('usernames normalize consistently for Arabic', () => {
    assert.equal(normalizeUsername('  مُحمَّد '), normalizeUsername('مُحمَّد'));
});
