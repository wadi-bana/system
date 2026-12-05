function persistSystemDBToFirebase() {
    localStorage.setItem(LOCAL_DB_KEY, JSON.stringify(db));
    showFirebaseSyncStatus('تم حفظ التغييرات محلياً في المتصفح بنجاح.', 'success');
}