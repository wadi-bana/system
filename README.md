# شركة وادي بناء للنقل الدولي

## تشغيل النظام

الصفحة الرئيسية هي `index.html`، ويمكن تشغيل الواجهة من GitHub Pages أو من استضافة HTTPS محلية. البيانات مشتركة بين المستخدمين وتُخزّن في Firebase Realtime Database على المسار `/system/current`.

تسجيل الدخول داخلي باسم المستخدم وكلمة المرور، ولا يستخدم Firebase Authentication. يتحقق Firebase Cloud Function من كلمات المرور المخزنة كـ hashes، ويصدر جلسة مؤقتة للواجهة. جميع قراءات وكتابات Realtime Database تمر عبر هذه الواجهة الخلفية؛ لا تضع كلمات المرور أو مفاتيح حساب الخدمة في ملفات الواجهة.

تُحدّث الواجهة بيانات المزامنة كل 10 ثوانٍ أثناء ظهور الصفحة، وتتوقف المزامنة في الخلفية ثم تستأنف فور العودة. تُصفّى مؤشرات لوحة التحكم بحسب فرع المستخدم، وتُعرض المؤشرات المالية للحسابات المخولة فقط. تنتهي الجلسة بعد 12 ساعة، كما يلزم تسجيل الدخول مجددًا بعد إعادة تحميل الصفحة.

## إعداد تسجيل الدخول الداخلي

يتطلب هذا الإعداد Node.js 22 أو أحدث، وFirebase CLI، ومشروع Firebase الحالي. نشر Cloud Functions يتطلب تفعيل الفوترة في المشروع.

إذا ظهرت رسالة `HTTP 404` من `systemApi`، فتحقق من نشر الدالة على المشروع `wadi-bana-b585b` والمنطقة `asia-southeast1`؛ الإعداد المحلي موجود في `firebase.json`، ويمكن نشرها من جذر المشروع بالأمر التالي:

```powershell
firebase deploy --only functions:systemApi --project wadi-bana-b585b
```

1. أضف Secret قويًا للجلسات؛ ولتوليد قيمة عشوائية محليًا استخدم `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`، ثم شغّل `firebase functions:secrets:set SYSTEM_SESSION_SECRET --project wadi-bana-b585b` وأدخل القيمة عند الطلب. لا تحفظها في Git.
2. انشر الواجهة الخلفية أولًا: `firebase deploy --only functions:systemApi --project wadi-bana-b585b`. إذا كان نطاق الواجهة مختلفًا عن الافتراضي، اضبط `SYSTEM_ALLOWED_ORIGINS` في `functions/.env.wadi-bana-b585b` قبل النشر.
3. صِل Firebase Admin SDK محليًا بهوية إدارية موثوقة (مثل `GOOGLE_APPLICATION_CREDENTIALS` لملف خدمة محفوظ خارج المستودع، أو Application Default Credentials).
4. هيّئ حساب المالك مرة واحدة. في PowerShell، عيّن `SYSTEM_OWNER_USERNAME` و`SYSTEM_OWNER_PASSWORD` (12 حرفًا على الأقل) كمتغيري بيئة، ثم شغّل `node scripts/bootstrap-internal-owner.js`. يمكن تعيين `SYSTEM_OWNER_FULL_NAME` اختياريًا. إذا كان ملف المالك موجودًا في قاعدة البيانات، استخدم اسم المستخدم نفسه؛ وإلا ينشئ البرنامج ملف المالك الأول. لا تضع كلمة المرور في الأمر أو في ملف متعقّب.
5. انشر الواجهة على GitHub Pages. يسمح API افتراضيًا بالنطاق `https://wadi-bana.github.io`.
6. بعد التأكد من عمل الدخول والبيانات في النسخة الجديدة، انشر القواعد التي تمنع اتصال المتصفح المباشر: `firebase deploy --only database --project wadi-bana-b585b`.
7. عطّل موفر Email/Password في Firebase Authentication إذا لم تعد هناك تطبيقات أخرى تعتمد عليه. بعد نشر القواعد، لن تتمكن حسابات Firebase القديمة من الوصول مباشرة إلى Realtime Database.

أنشئ الحسابات اللاحقة من شاشة إدارة المستخدمين، أو غيّر كلمة مرورك من الملف الشخصي. يستطيع المالك تعيين كلمة مرور جديدة للمستخدمين الآخرين من شاشة الإدارة. الحد الأدنى لكلمات المرور الجديدة 12 حرفًا. كلمات المرور القديمة في Firebase Authentication لا يمكن استخراجها أو تحويلها؛ هيّئ كلمة مرور داخلية جديدة للمالك، ثم عيّن كلمات مرور جديدة للحسابات الأخرى.

المسار `/system/credentials` مخصص لـ hashes فقط، وتمنع قواعد Realtime Database قراءته وكتابته مباشرة. يستخدم Admin SDK داخل الدالة لتجاوز القواعد، لذلك يجب أن تظل صلاحيات API محدودة إلى المسارات المسموح بها. لا تفتح قواعد قاعدة البيانات للجميع ولا تنشر بيانات اعتماد Admin SDK.

## استيراد بيانات قاعدة البيانات الحالية

يحوّل `functions/migrate-database-export.js` بيانات `systemUnifiedData` وحسابات `systemusers` القديمة إلى المسارات التي يستخدمها التطبيق (`system/current` و`system/users` و`system/access`). لا تُنقل كلمات المرور القديمة؛ وبعد الاستيراد يلزم تعيين كلمة مرور جديدة لكل حساب. عند التطبيق، يحذف البرنامج عقدة `systemusers` القديمة التي قد تحتوي كلمات مرور نصية، ولا يكتب إلى المسارات الجديدة إذا كانت تحتوي بيانات مسبقًا.

احتفظ بملف التصدير محليًا وخارج Git؛ فهو يتضمن معلومات حسابات وبيانات تشغيل. نفّذ المعاينة أولًا:

```powershell
node functions/migrate-database-export.js "<path-to-export.json>"
```

بعد مراجعة نسخة احتياطية والتأكد من أن مسارات الوجهة فارغة، نفّذ الترحيل:

```powershell
node functions/migrate-database-export.js "<path-to-export.json>" --apply
```

يتطلب التنفيذ بيانات اعتماد إدارية عبر Application Default Credentials ويطلب تأكيدًا نصيًا قبل أي كتابة. بعد اكتماله، هيّئ كلمة مرور المالك الجديدة عبر خطوات إعداد تسجيل الدخول أعلاه، ثم استخدم شاشة إدارة المستخدمين لتعيين كلمات مرور جديدة لبقية الحسابات.

## النشر على GitHub Pages

يجهّز سير العمل مجلد نشر محدودًا يحتوي `index.html` وصورة الشعار فقط. فعّل GitHub Pages بمصدر `GitHub Actions`، ثم ادفع التغييرات إلى فرع `main` أو شغّل سير العمل يدويًا.

## ملفات إضافية

- `functions/` يحتوي API تسجيل الدخول الداخلي والتعامل الآمن مع Realtime Database.
- `functions/migrate-database-export.js` يتحقق من ملف التصدير ويستورد البيانات والحسابات دون كلمات المرور القديمة.
- `scripts/bootstrap-internal-owner.js` يهيئ حساب المالك الأول دون تضمين كلمة المرور في المصدر.
- `wadi_bana_unified.php` واجهة PHP قديمة مستقلة، وليست مدخل GitHub Pages أو جزءًا من واجهة API الحالية.
- `wadi_bina_unified.sql` و`wadi_bina_complete_database.sql` مخططان منفصلان لـ MySQL/MariaDB.
- `assets/js/app.js` سكربت قديم معطّل؛ `index.html` هو المدخل المدعوم.

## تنبيه

إعداد Firebase للواجهة ليس سرًا؛ حماية البيانات تأتي من قواعد Realtime Database ومن التحقق داخل Cloud Function. لا تضع بيانات شخصية أو كلمات مرور خام في ملفات عامة. زر النسخ الاحتياطي ينزّل ملفًا محليًا فقط عند طلب المستخدم، ولا ينشئ تخزينًا تلقائيًا في المتصفح.
