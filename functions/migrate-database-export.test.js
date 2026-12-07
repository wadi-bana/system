const test = require('node:test');
const assert = require('node:assert/strict');
const {
    buildCredentialImportPlan,
    buildMigrationPlan,
    mapLegacyBranch,
    mapLegacyRole
} = require('./migrate-database-export');
const { verifyPassword } = require('./auth-utils');
const {
    buildUserImportPlan,
    isImportConfirmed
} = require('../scripts/import-internal-users');

function sampleExport() {
    return {
        systemUnifiedData: {
            buses: [{ id: 'bus-example', branch: 'كل الفروع - الفرع الرئيسي' }],
            trips: [{ id: 'trip-example', busId: 'bus-example' }],
            drivers: [],
            employees: [],
            passengers: [{ id: 'ticket-example', branch: 'كل الفروع - الفرع الرئيسي' }],
            cargo: [{ id: 'cargo-example', branch: 'فرع عجمان' }],
            vouchers: [],
            debtInvoices: [],
            transitVisas: [],
            nextTicketNo: 1,
            nextCargoNo: 1,
            nextDebtInvNo: 1,
            nextTransitNo: 1
        },
        systemusers: [
            {
                username: 'owner-example',
                password: 'legacy-password-must-not-be-copied',
                role: 'مالك للنظام - مدير الفرع الرئيسي',
                branch: 'كل الفروع - الفرع الرئيسي'
            },
            {
                username: 'staff-example',
                password: 'another-legacy-password',
                role: 'موظف - موظف الفرع الرئيسي',
                branch: 'فرع اليمن - الفرع الرئيسي'
            }
        ]
    };
}

test('migration maps the legacy data and profiles without copying password fields', () => {
    const plan = buildMigrationPlan(sampleExport());
    const serialized = JSON.stringify(plan);

    assert.equal(plan.userCount, 2);
    assert.equal(plan.users[Object.keys(plan.users)[0]].role, 'owner');
    assert.equal(plan.users[Object.keys(plan.users)[0]].branchId, 'all');
    assert.equal(plan.users[Object.keys(plan.users)[1]].role, 'employee');
    assert.equal(plan.users[Object.keys(plan.users)[1]].branchId, 'yemen');
    assert.equal(plan.access[Object.keys(plan.users)[0]].canManageUsers, true);
    assert.equal(plan.access[Object.keys(plan.users)[1]].canManageUsers, false);
    assert.equal(plan.currentData.passengers[0].branch, 'جميع الفروع');
    assert.equal(plan.currentData.cargo[0].branch, 'فرع عجمان');
    assert.equal(plan.currentData.trips[0].branch, 'جميع الفروع');
    assert.equal(serialized.includes('legacy-password-must-not-be-copied'), false);
    assert.equal(serialized.includes('another-legacy-password'), false);
    assert.equal(serialized.includes('"password"'), false);
    assert.equal(serialized.includes('"credentials"'), false);
});

test('migration maps the known legacy role and branch labels', () => {
    assert.equal(mapLegacyRole('محاسب - محاسب الفرع الرئيسي - مدير فرع'), 'branch_manager_accountant');
    assert.equal(mapLegacyRole('مدير عام - مدير الفرع الرئيسي'), 'gm');
    assert.equal(mapLegacyRole('مدير فرع - موظف الفرع الرئيسي'), 'branch_manager');
    assert.equal(mapLegacyBranch('كل الافرع - الفرع الرئيسي'), 'all');
    assert.equal(mapLegacyBranch('فرع ابوظبي - الفرع الرئيسي'), 'abudhabi');
    assert.equal(mapLegacyBranch('فرع عجمان'), 'ajman');
});

test('credential import hashes legacy passwords and maps account access', async () => {
    const source = sampleExport();
    const plan = await buildCredentialImportPlan(source);
    const serialized = JSON.stringify(plan);
    const ownerUid = Object.keys(plan.users).find(uid => plan.users[uid].role === 'owner');
    const staffUid = Object.keys(plan.users).find(uid => plan.users[uid].role === 'employee');

    assert.equal(plan.userCount, 2);
    assert.equal(plan.users[ownerUid].branchId, 'all');
    assert.equal(plan.users[staffUid].branchId, 'yemen');
    assert.equal(plan.access[ownerUid].canManageUsers, true);
    assert.equal(plan.access[staffUid].canManageUsers, false);
    assert.equal(await verifyPassword(source.systemusers[0].password, plan.credentials[ownerUid]), true);
    assert.equal(serialized.includes(source.systemusers[0].password), false);
    assert.equal(serialized.includes('"password"'), false);
});

test('migration refuses unknown role and branch labels', () => {
    assert.throws(() => mapLegacyRole('غير معروف'), /unsupported role/);
    assert.throws(() => mapLegacyBranch('فرع غير معروف'), /unsupported branch/);
});

test('credential import rejects users without passwords', async () => {
    const source = sampleExport();
    delete source.systemusers[1].password;
    await assert.rejects(buildCredentialImportPlan(source), /without a supported password/);
});

test('Firebase Auth import maps the six requested roles and branches', () => {
    const source = {
        systemusers: [
            { username: 'محمود', password: 'test-001', role: 'محاسب - محاسب الفرع الرئيسي', branch: 'كل الافرع - الفرع الرئيسي' },
            { username: 'محمد', password: 'test-002', role: 'مدير فرع - موظف الفرع الرئيسي', branch: 'فرع ابوظبي - الفرع الرئيسي' },
            { username: 'يوسف', password: 'test-003', role: 'مدير فرع - موظف الفرع الرئيسي', branch: 'فرع اليمن - الفرع الرئيسي' },
            { username: 'خالد', password: 'test-004', role: 'مدير عام - مدير الفرع الرئيسي', branch: 'كل الافرع - الفرع الرئيسي' },
            { username: 'وليد السيد', password: 'test-005', role: 'مالك للنظام - مدير الفرع الرئيسي', branch: 'كل الافرع - الفرع الرئيسي' },
            { username: 'عبدالله', password: 'test-006', role: 'موظف - موظف الفرع الرئيسي', branch: 'فرع اليمن - الفرع الرئيسي' }
        ]
    };
    const plan = buildUserImportPlan(source);

    assert.equal(plan.accounts.length, 6);
    assert.deepEqual(plan.roleCounts, {
        'محاسب فرع': 1,
        'مدير فرع': 2,
        'مدير عام': 1,
        'مالك': 1,
        'موظف': 1
    });
    assert.equal(plan.accounts[0].profile.branch, 'جميع الفروع');
    assert.equal(plan.accounts[1].profile.branch, 'فرع ابوظبي');
    assert.equal(plan.accounts[4].profile.role, 'مالك');
    assert.equal(plan.accounts[4].profile.active, true);
});

test('Firebase Auth import requires exactly the requested accounts', () => {
    const source = {
        systemusers: [
            { username: 'محمود', password: 'test-001', role: 'employee', branch: 'all' }
        ]
    };
    assert.throws(() => buildUserImportPlan(source), /exactly the six requested user accounts/);
});

test('Firebase Auth import confirmation accepts the exact token and copied prompt phrase', () => {
    assert.equal(isImportConfirmed('IMPORT-SIX-USERS'), true);
    assert.equal(isImportConfirmed('Type IMPORT-SIX-USERS'), true);
    assert.equal(isImportConfirmed('Type IMPORT-SIX-USERS please'), false);
    assert.equal(isImportConfirmed(''), false);
});

test('database backups validate every collection and exclude user profiles', async () => {
    const { createDatabaseBackup, validateDatabaseBackup } =
        await import('../assets/js/database-backup.mjs');
    const data = {
        buses: [{ id: 'bus-1' }],
        trips: [],
        drivers: [],
        employees: [],
        passengers: [],
        cargo: [],
        vouchers: [],
        debtInvoices: [],
        agentDebtInvoices: [{ id: 'agent-ticket-115', sourceId: '115' }],
        dailyCashRegisters: [{ id: 'فرع عجمان-2026-12-07', date: '2026-12-07', openingCash: 120 }],
        transitVisas: [],
        nextTicketNo: 115,
        nextCargoNo: 158,
        nextDebtInvNo: 1,
        nextTransitNo: 1,
        users: { unexpected: { password: 'not-restored' } }
    };

    const backup = createDatabaseBackup(data);
    const restored = validateDatabaseBackup(backup);
    assert.deepEqual(restored.buses, data.buses);
    assert.deepEqual(restored.agentDebtInvoices, data.agentDebtInvoices);
    assert.deepEqual(restored.dailyCashRegisters, data.dailyCashRegisters);
    assert.equal(Object.hasOwn(restored, 'users'), false);
    assert.equal(Array.isArray(backup), true);
    assert.equal(backup.length, 1);
});

test('database backups accept the legacy array format without restoring user passwords', async () => {
    const { validateDatabaseBackup } = await import('../assets/js/database-backup.mjs');
    const collections = Object.fromEntries([
        'buses', 'trips', 'drivers', 'employees', 'passengers',
        'cargo', 'vouchers', 'debtInvoices', 'transitVisas'
    ].map(key => [key, []]));
    collections.buses = [{ id: 'bus-1' }];

    const restored = validateDatabaseBackup([
        collections,
        {
            branches: {},
            systemUnifiedData: collections,
            users: [{ username: 'owner', password: 'must-not-be-restored' }]
        }
    ]);

    assert.deepEqual(restored.buses, collections.buses);
    assert.equal(Object.hasOwn(restored, 'users'), false);
    assert.deepEqual(restored.agentDebtInvoices, []);
    assert.deepEqual(restored.dailyCashRegisters, []);
});

test('database backups accept Firebase RTDB export wrappers and indexed collections', async () => {
    const { validateDatabaseBackup } = await import('../assets/js/database-backup.mjs');
    const collections = Object.fromEntries([
        'buses', 'trips', 'drivers', 'employees', 'passengers',
        'cargo', 'vouchers', 'debtInvoices', 'transitVisas'
    ].map(key => [key, {}]));
    collections.buses = { '1': { id: 'bus-2' }, '0': { id: 'bus-1' } };
    delete collections.trips;

    const restored = validateDatabaseBackup({
        wadi_bina_system: { current: collections, users: { secret: true } }
    });
    assert.deepEqual(restored.buses.map(bus => bus.id), ['bus-1', 'bus-2']);
    assert.deepEqual(restored.trips, []);
    assert.equal(Object.hasOwn(restored, 'users'), false);
});

test('database backup validation rejects malformed JSON data shapes', async () => {
    const { validateDatabaseBackup } = await import('../assets/js/database-backup.mjs');
    assert.throws(() => validateDatabaseBackup(null), /صالح/);
    assert.throws(() => validateDatabaseBackup({ format: 'unknown', version: 1 }), /غير مدعوم/);
    assert.throws(() => validateDatabaseBackup({ buses: null }), /buses/);
    assert.throws(() => validateDatabaseBackup({
        buses: { unexpected: { id: 'bus-1' } }
    }), /buses/);
    assert.throws(() => validateDatabaseBackup({
        buses: [null],
        trips: [],
        drivers: [],
        employees: [],
        passengers: [],
        cargo: [],
        vouchers: [],
        debtInvoices: [],
        transitVisas: []
    }), /غير صالح/);
});

test('migration rejects ambiguous owner accounts and duplicate usernames', () => {
    const duplicateOwner = sampleExport();
    duplicateOwner.systemusers.push({
        username: 'second-owner',
        role: 'owner',
        branch: 'all'
    });
    assert.throws(() => buildMigrationPlan(duplicateOwner), /exactly one active owner/);

    const duplicateUsername = sampleExport();
    duplicateUsername.systemusers[1].username = duplicateUsername.systemusers[0].username;
    assert.throws(() => buildMigrationPlan(duplicateUsername), /duplicate username/);
});

test('migration supports internal accounts without requiring email addresses', () => {
    const plan = buildMigrationPlan(sampleExport());
    const profiles = Object.values(plan.users);

    assert.equal(profiles[0].email, '');
    assert.equal(profiles[1].email, '');
    assert.equal(Object.prototype.hasOwnProperty.call(plan, 'credentials'), false);
});
