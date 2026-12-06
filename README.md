# شركة وادي بناء للنقل الدولي

## تشغيل النظام

`index.html` هي واجهة التطبيق المنشورة على GitHub Pages. يسجل المستخدم الدخول باسم المستخدم وكلمة المرور؛ وتستخدم الواجهة Firebase Authentication داخلياً عبر بريد اصطناعي مشتق من اسم المستخدم، لذلك لا يحتاج المستخدم إلى إدخال بريد إلكتروني. تُحفظ بيانات العمل في Realtime Database وتُزامن فورياً عند الاتصال.

تُخزّن نسخة محلية للعرض فقط. تُرسل كل كتابة مباشرةً إلى Realtime Database دون طابور محلي؛ ويتطلب الحفظ اتصالاً فعلياً بقاعدة البيانات، وعند تعذّر الاتصال أو عدم تأكيد الحفظ من الخادم تظهر رسالة خطأ. استخدم جهازاً موثوقاً، وسجّل الخروج بعد الانتهاء، ولا تستخدم أجهزة عامة أو مشتركة.

## إعداد Firebase

1. استخدم مشروع Firebase `system-1-3c69a`، وفعّل موفّر **Email/Password** في Firebase Authentication، وأنشئ Realtime Database.
2. أضف نطاق GitHub Pages إلى نطاقات Firebase Authentication المسموح بها، ثم تحقق أن `assets/js/firebase-config.js` يشير إلى إعدادات المشروع وقاعدة البيانات الصحيحة.
3. تأكد أن لديك صلاحية على المشروع قبل أي استيراد أو نشر:

   ```powershell
   firebase login
   firebase projects:list
   ```

4. ثبّت قواعد Realtime Database:

   ```powershell
   firebase deploy --only database --project system-1-3c69a
   ```

   القواعد تمنع الوصول غير المصرح به، وتطبّق الصلاحيات بحسب ملف المستخدم النشط ودوره. تتيح القراءة الكاملة لعقدة بيانات العمل للمالك النشط فقط حتى تكون لقطة النسخ الاحتياطي متسقة. لا تفتح القراءة أو الكتابة العامة.

## استيراد الحسابات الستة

يتطلب الاستيراد Node.js و`npm` وFirebase Admin SDK المثبتة من ملفات الحزم. جهّز اعتماداً إدارياً للمشروع المستهدف عبر Application Default Credentials، مثلاً `gcloud auth application-default login`، وتأكد من اختيار المشروع الصحيح.

## إنشاء حساب المالك الأول

يستخدم الأمر Firebase Admin SDK من جهة Node.js فقط، ولا تُضمّن مفتاح حساب الخدمة في ملفات الواجهة. جهّز Application Default Credentials للحساب الذي يملك صلاحية إدارة Firebase:

```powershell
gcloud auth application-default login
```

يمكن بدلاً من ذلك تعيين `GOOGLE_APPLICATION_CREDENTIALS` إلى مسار ملف حساب الخدمة على جهازك؛ لا تضف الملف إلى المستودع. ثم أنشئ الحساب الأول، بشرط ألا يحتوي `/wadi_bina_system/users` على أي ملفات مستخدمين:

```powershell
$env:BOOTSTRAP_ADMIN_USERNAME = Read-Host "اسم مستخدم المالك"
$securePassword = Read-Host "كلمة مرور المالك (12 حرفاً على الأقل)" -AsSecureString
$passwordPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($securePassword)
try {
    $env:BOOTSTRAP_ADMIN_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($passwordPointer)
    npm run bootstrap:admin
} finally {
    Remove-Item Env:\BOOTSTRAP_ADMIN_USERNAME, Env:\BOOTSTRAP_ADMIN_PASSWORD -ErrorAction SilentlyContinue
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($passwordPointer)
}
```

يرفض الأمر إنشاء مالك إذا كانت هناك ملفات مستخدمين بالفعل. لا تحفظ كلمة المرور أو ملف حساب الخدمة في Git.

شغّل المعاينة أولاً بملف التصدير المحلي:

```powershell
npm ci
npm run import:users -- "$HOME\Downloads\wadi-bina-f9a77-default-rtdb-export.json"
```

تتحقق المعاينة من الحسابات الستة والأدوار والفروع ولا تكتب إلى Firebase أو تطبع كلمات المرور. بعد مراجعة الملخص، يمكن تنفيذ الاستيراد المقصود فقط:

```powershell
npm run import:users -- "$HOME\Downloads\wadi-bina-f9a77-default-rtdb-export.json" --apply
```

سيطلب الأمر كتابة `IMPORT-SIX-USERS` قبل إنشاء الحسابات وملفاتها في `/wadi_bina_system/users`. لا يستبدل حسابات موجودة. لا تنفّذ `--apply` قبل التأكد من المشروع والنسخة الاحتياطية وصلاحيات الحساب الإداري.

تُستورد الأدوار والفروع بهذه المطابقة:

| اسم المستخدم | الدور | الفرع |
| --- | --- | --- |
| محمود | محاسب فرع | جميع الفروع |
| محمد | مدير فرع | فرع ابوظبي |
| يوسف | مدير فرع | فرع اليمن |
| خالد | مدير عام | جميع الفروع |
| وليد السيد | مالك | جميع الفروع |
| عبدالله | موظف | فرع اليمن |

تظل كلمات المرور الحالية كما هي عند الاستيراد، لكنها قصيرة وضعيفة؛ غيّرها فوراً إلى كلمات مرور فريدة لا تقل عن 12 حرفاً. لا تضع ملف التصدير أو كلمات المرور أو مفاتيح حساب الخدمة في Git.

## تغيير كلمة المرور أو استعادتها

بعد تسجيل الدخول، يستطيع المستخدم تغيير كلمة مروره من ملفه الشخصي باستخدام كلمة المرور الحالية وكلمة مرور جديدة لا تقل عن 12 حرفاً. لا يمكن إرسال رابط استعادة بريد إلكتروني لأن حسابات الدخول لا تستخدم عناوين بريد يملكها المستخدمون؛ عند نسيان كلمة المرور، يتواصل المستخدم مع مالك النظام.

يعيد المسؤول تعيين كلمة مرور الحساب من Firebase Admin بعد تهيئة ADC، باستخدام اسم المستخدم وكلمة مرور مؤقتة جديدة عبر متغيرات البيئة:

```powershell
$env:RESET_USER_USERNAME = Read-Host "اسم المستخدم"
$securePassword = Read-Host "كلمة مرور جديدة (12 حرفاً على الأقل)" -AsSecureString
$passwordPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($securePassword)
try {
    $env:RESET_USER_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($passwordPointer)
    npm run reset:user-password
} finally {
    Remove-Item Env:\RESET_USER_USERNAME, Env:\RESET_USER_PASSWORD -ErrorAction SilentlyContinue
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($passwordPointer)
}
```

لا تحفظ كلمة المرور في ملف أو سجل أوامر مشترك. يغيّر المستخدم كلمة المرور المؤقتة بعد تسجيل الدخول.

## النسخ الاحتياطي والاستعادة

من قائمة المالك، استخدم **تنزيل نسخة JSON** لحفظ نسخة من بيانات العمل على جهاز موثوق. يتطلب التنزيل اتصالاً بقاعدة البيانات؛ ينتظر التطبيق انتهاء الحفظ ومزامنة التغييرات المحلية، ثم يقرأ أحدث البيانات مباشرة من Realtime Database. يحتوي الملف على بيانات النظام والسجلات، ولا يتضمن ملفات المستخدمين أو كلمات المرور؛ احفظه في مكان آمن.

لاستعادة نسخة، استخدم **استعادة نسخة JSON** واختر ملفاً سليماً تم تنزيله سابقاً. يقبل النظام النسخ الجديدة ذات الإصدار المدعوم، وملفات JSON القديمة ذات المجموعات المباشرة، وتصدير Realtime Database الذي يحتوي `wadi_bina_system/current` أو `system/current`. يتحقق من صيغة الملف ومجموعاته قبل الكتابة، ويرفض JSON غير صالح أو ناقص. يلزم اتصال بالإنترنت واكتمال تحميل قاعدة البيانات ومزامنة التغييرات المحلية.

الاستعادة تستبدل بيانات العمل الحالية؛ تظهر مطالبة تأكيد، ويحاول التطبيق تنزيل نسخة أمان من البيانات الحالية قبل الاستبدال. حسابات الدخول وصلاحياتها لا تتغير. احتفظ بنسخة الأمان ولا تغلق الصفحة حتى تظهر رسالة نجاح المزامنة.

## GitHub Pages

ينشر `.github/workflows/static.yml` الملفات اللازمة للموقع فقط: `index.html` وملفات JavaScript المطلوبة والشعار. لا يرفع ملف التصدير أو بقية ملفات المستودع. ادفع التغيير إلى فرع النشر المعرّف في إعداد Pages لتشغيل سير العمل.

## ملاحظات تشغيلية

- تسجيل الدخول يعتمد Firebase Authentication؛ لا توجد خدمة `systemApi` أو Cloud Function للمصادقة.
- بيانات العمل في `/wadi_bina_system/current`، وملفات المستخدمين في `/wadi_bina_system/users`.
- إذا لم يظهر المشروع `system-1-3c69a` في `firebase projects:list` أو تعذر الوصول إلى Realtime Database، اطلب من مالك المشروع منح الحساب صلاحية مناسبة قبل الاستيراد أو النشر.

## تطبيق السائق وتطبيق الإدارة Native

أُضيف مشروع Android منفصل لتطبيق السائق في `driver_app/` ومشروع منفصل لتطبيق الإدارة في `admin_android/`. كلا المشروعين يستخدم Android SDK 36، ولا يحتويان مفاتيح خدمة أو كلمات مرور.

- بناء تطبيق السائق: `npm run build:driver-apk`
- بناء تطبيق الإدارة: `npm run build:admin-apk`
- اسم ملف إدارة APK الناتج: `apk/wadi-bina-admin.apk`
- اسم ملف السائق الناتج: `driver_app/driver_app.apk`

يستخدم السكربت المحلي JDK الموجود في `C:\Users\user\.jdks\jbr-21.0.11` ويعرف SDK في `C:\Users\user\AppData\Local\Android\Sdk`؛ لا يحتاج السكربت إلى تعديل مسار JAVA_HOME عالمياً.

تغلف مشروع الإدارة عنوان موقع الإدارة الموجود حالياً عبر WebView. يدعم اختيار ملفات الصور وPDF والنسخ الاحتياطية، ويطلب إذن الكاميرا عند تشغيل قارئ الباركود؛ ويقتصر منح إذن الكاميرا على نطاق الموقع المحدد في `ADMIN_URL`. يمكن تغيير `buildConfigField("String", "ADMIN_URL", ...)` في `admin_android/app/build.gradle.kts` عند استخدام نطاق آخر. يفتح مشروع السائق واجهته المحلية ويستخدم Firebase Auth وRealtime Database الموجودين في المشروع.

### Firebase للسائقين

لا يمنح ملف القواعد السائقين قراءة أو كتابة عقدة `/wadi_bina_system/current` ولا أياً من مجموعات المحاسبة العامة. السائقون يملكون فقط مسارهم:

`/wadi_bina_system/driverOperations/{uid}`

يكتب السائق تذاكر وشحن وفواتير آجلة ومصروفات الرحلة الحالية وتأكيدات التحصيل وإيصالاتها في مساره. المصروفات القديمة تبقى للقراءة فقط، ويمنع الحساب كتابة مصروف لرحلة غادرت في القواعد قدر الإمكان.

يقرأ مالك التطبيق/مدير عام العمليات ويطويها داخل بيانات `/current` والجداول المطابقة ويكتب إيصالات الدفع والإسقاطات في سجلات المزامنة. لا تنشر القواعد بدون موافقة مالك Firebase:

```powershell
firebase deploy --only database --project system-1-3c69a
```
