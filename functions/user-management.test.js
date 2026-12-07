const test = require('node:test');
const assert = require('node:assert/strict');
const {
    MAHMOUD_UID,
    assertCanManageUsers,
    assertTargetIsNotOwner,
    authEmailForUsername,
    normalizeRoles,
    rolesToMap
} = require('./user-management');

test('only the configured Mahmoud Firebase UID can manage users', () => {
    assert.doesNotThrow(() => assertCanManageUsers(MAHMOUD_UID));
    assert.throws(() => assertCanManageUsers('another-user'), { code: 'permission-denied' });
});

test('prevents management actions from targeting owner accounts, including legacy role names', () => {
    assert.doesNotThrow(() => assertTargetIsNotOwner(['موظف'], 'موظف'));
    assert.throws(() => assertTargetIsNotOwner(['مالك'], 'مالك'), { code: 'permission-denied' });
    assert.throws(() => assertTargetIsNotOwner([], 'owner'), { code: 'permission-denied' });
});

test('normalizes and stores multiple legacy or Arabic roles', () => {
    const roles = normalizeRoles(['accountant', 'سائق']);
    assert.deepEqual(roles, ['محاسب', 'سائق']);
    assert.deepEqual(rolesToMap(roles), { 'محاسب': true, 'سائق': true });
    assert.deepEqual(normalizeRoles(rolesToMap(roles)), roles);
    assert.throws(() => normalizeRoles(['غير معروف']), { code: 'invalid-argument' });
});

test('keeps Firebase login email derivation compatible with the browser', () => {
    assert.equal(
        authEmailForUsername('محمود'),
        'wb-7a975f75dfe67b4da5d69269c602a827f2c1efeadee4bf1de4029b8b3c91accb@system-1-3c69a.firebaseapp.com'
    );
    assert.equal(authEmailForUsername(' user '), authEmailForUsername('USER'));
});
