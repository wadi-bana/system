const EMBEDDED_RTDB = JSON.parse(document.getElementById('embeddedRtdbData').textContent || '{}');
const LOCAL_DB_KEY = 'wadi_bina_unified_merged_db_v1';
const LOCAL_USERS_KEY = 'wadi_bina_unified_merged_users_v1';

function getInitialMergedDB() {
    const saved = localStorage.getItem(LOCAL_DB_KEY);
    if (saved) return JSON.parse(saved);
    return EMBEDDED_RTDB.systemUnifiedData || createEmptySystemData();
}

function getInitialMergedUsers() {
    const saved = localStorage.getItem(LOCAL_USERS_KEY);
    if (saved) return JSON.parse(saved);
    return (EMBEDDED_RTDB.systemusers || []).map((u, idx) => ({
        uid: 'user_' + idx,
        username: u.username,
        fullName: u.username,
        password: u.password,
        role: u.role.includes('مالك') ? 'مالك'
            : u.role.includes('مدير عام') ? 'مدير عام'
            : u.role.includes('محاسب') ? 'محاسب رئيسي'
            : u.role.includes('مدير فرع') ? 'مدير فرع'
            : 'موظف',
        branch: u.branch.includes('عجمان') ? 'فرع عجمان'
            : u.branch.includes('ابوظبي') ? 'فرع ابوظبي'
            : u.branch.includes('اليمن') ? 'فرع اليمن'
            : u.branch.includes('عمان') ? 'فرع عمان'
            : 'جميع الفروع',
        active: true
    }));
}