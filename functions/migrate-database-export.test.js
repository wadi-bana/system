const test = require('node:test');
const assert = require('node:assert/strict');
const {
    buildMigrationPlan,
    mapLegacyBranch,
    mapLegacyRole
} = require('./migrate-database-export');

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
    assert.equal(mapLegacyBranch('فرع ابوظبي - الفرع الرئيسي'), 'abudhabi');
    assert.equal(mapLegacyBranch('فرع عجمان'), 'ajman');
});

test('migration refuses unknown role and branch labels', () => {
    assert.throws(() => mapLegacyRole('غير معروف'), /unsupported role/);
    assert.throws(() => mapLegacyBranch('فرع غير معروف'), /unsupported branch/);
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
