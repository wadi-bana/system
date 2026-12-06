# شركة وادي بناء للنقل الدولي

## تشغيل النظام

`index.html` هي واجهة التطبيق المنشورة على GitHub Pages. يسجل المستخدم الدخول باسم المستخدم وكلمة المرور عبر Cloud Function باسم `systemApi`، من دون Firebase Authentication. تُخزّن كلمات المرور في Realtime Database كـ hashes باستخدام scrypt. تُقرأ بيانات `/system/current` وتُكتب وتُزامن لحظياً عبر بث من الخدمة الخلفية.

لا يحفظ التطبيق الجلسة أو بيانات العمل في تخزين المتصفح. تنتهي الجلسة بعد 12 ساعة، ويلزم تسجيل الدخول مجدداً بعد إعادة تحميل الصفحة. لا تُحفظ التعديلات عند انقطاع الإنترنت.

## إعداد الخدمة والنشر

يتطلب backend Node.js 22 أو أحدث، وFirebase CLI، وصلاحية الوصول إلى مشروع Firebase الهدف، وتفعيل الفوترة لـ Cloud Functions وSecret Manager.

1. سجّل الدخول إلى Firebase CLI وتأكد أن المشروع `system-1-3c69a` متاح:

   ```powershell
   firebase login
   firebase projects:list
   ```

2. انسخ **رابط Realtime Database الفعلي** من Firebase Console، ثم عيّنه في `functions/.env.system-1-3c69a`:

   ```text
   FIREBASE_DATABASE_URL=<Realtime Database URL from Firebase Console>
   ```

   هذا الملف محلي ومستثنى من Git. لا تخمّن الرابط من معرّف المشروع.

3. أضف سراً قوياً للجلسات (32 بايت على الأقل) وانشر الخدمة:

   ```powershell
   firebase functions:secrets:set SYSTEM_SESSION_SECRET --project system-1-3c69a
   firebase deploy --only functions:systemApi --project system-1-3c69a
   ```

   يسمح API افتراضياً بواجهة `https://wadi-bana.github.io`. أضف أي نطاقات أخرى إلى `SYSTEM_ALLOWED_ORIGINS` في ملف إعداد Functions قبل النشر.

4. لاستيراد الحسابات من ملف التصدير، جهّز Application Default Credentials لمشروع الهدف، واضبط `FIREBASE_DATABASE_URL` في PowerShell على الرابط نفسه:

   ```powershell
   gcloud auth application-default login
   $env:FIREBASE_DATABASE_URL = "<Realtime Database URL from Firebase Console>"
   node scripts/import-internal-users.js "$HOME\Downloads\wadi-bina-f9a77-default-rtdb-export.json"
   ```

   ينفّذ الأمر معاينة فقط. بعد مراجعة عدد المستخدمين وأدوارهم، أعد تشغيله مع `--apply` وأدخل عبارة التأكيد المطلوبة. يستورد الملفات الشخصية والصلاحيات وكلمات المرور كـ hashes فقط، ويرفض الكتابة فوق حسابات موجودة. لا يطبع كلمات المرور.

   كلمات المرور الحالية قصيرة ومعروفة؛ أبقيناها كما طُلب، لكن ينبغي تغييرها فوراً من الملف الشخصي إلى كلمات مرور قوية (12 حرفاً أو أكثر). لا تحفظ ملف التصدير أو كلمات المرور في Git.

5. انشر قواعد Realtime Database التي تمنع اتصال المتصفح المباشر، ثم انشر صفحة GitHub Pages:

   ```powershell
   firebase deploy --only database --project system-1-3c69a
   ```

   ينشر سير العمل `.github/workflows/static.yml` ملف `index.html` والشعار إلى GitHub Pages عند الدفع إلى فرع `main`.

## إدارة الحسابات

يستطيع المالك إدارة الحسابات وتعيين كلمات مرور جديدة من لوحة المستخدمين. الحد الأدنى لكلمات المرور الجديدة 12 حرفاً. عند نسيان كلمة المرور، يتواصل المستخدم مع المالك. إذا تعذّر على المالك تسجيل الدخول، يستطيع مسؤول موثوق إعادة تعيينها باستخدام `scripts/bootstrap-internal-owner.js` بعد تعيين `FIREBASE_DATABASE_URL` و`SYSTEM_OWNER_USERNAME` و`SYSTEM_OWNER_PASSWORD` كمتغيرات بيئة محلية.

## الأمان

- قواعد RTDB تمنع القراءة والكتابة من جميع عملاء المتصفح؛ يستخدم Cloud Function Admin SDK بعد التحقق من الجلسة والصلاحيات.
- `/system/credentials` يحتوي hashes فقط، ولا تسمح القواعد للعملاء بقراءته أو كتابته.
- لا تضع كلمات المرور أو `SYSTEM_SESSION_SECRET` أو مفاتيح حساب خدمة في الواجهة أو Git.
- تغيير كلمات المرور القديمة إلى كلمات قوية ضروري؛ كلمات المرور القصيرة عرضة للتخمين حتى عند تخزينها كـ hashes.
