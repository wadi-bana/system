async function handleLogin(event) {
    event?.preventDefault();
    const username = String(document.getElementById('loginUser')?.value || '').trim();
    const password = String(document.getElementById('loginPass')?.value || '');
    const users = getInitialMergedUsers();
    const matched = users.find(u => u.username === username && u.password === password && u.active !== false);

    if (!matched) {
        showAppMessage('اسم المستخدم أو كلمة المرور غير صحيحة.');
        return;
    }

    internalSessionToken = 'local-merged-session';
    activeAuthUid = matched.uid;
    currentUser = { ...matched };
    currentFirebaseAccess = { enabled: true, canWrite: true, canManageUsers: matched.role === 'مالك' };
    systemUsers = users;
    systemUsersLoaded = true;

    document.getElementById('appMessage')?.classList.add('hidden');
    document.getElementById('loginOverlay')?.classList.add('hidden');
    updateUserBadge();
    applyRemoteSystemData(getInitialMergedDB());
}