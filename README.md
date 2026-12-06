# شركة وادي بناء للنقل الدولي

## حالة صفحة النظام

`index.html` صفحة ثابتة تُنشر على GitHub Pages مع صورة الشعار. خدمة الخادم المسؤولة عن تسجيل الدخول وقراءة البيانات وكتابتها والبث الفوري متوقفة؛ لذلك تعرض الصفحة إشعاراً بأن الدخول والمزامنة غير متاحين. لا تُدخل بيانات اعتمادك في الصفحة.

<<<<<<< HEAD
تستخدم الصفحة الموحدة Firebase Authentication للتحقق من اسم المستخدم وكلمة المرور، وRealtime Database لمزامنة البيانات فورياً بين الأجهزة. كلمات المرور لا تُحفظ في قاعدة البيانات؛ ملفات المستخدمين تحتوي على الصلاحية والفرع وحالة الحساب فقط.

تُصدّر نسخة JSON/PDF احتياطية قبل استيراد البيانات أو إجراء تغييرات كبيرة. لا يُحمّل `data.json` تلقائياً؛ يستورده مالك النظام بعد تسجيل الدخول من زر «استرجاع JSON». حسابات الدخول لا تُستورد من ملفات النسخ الاحتياطية.

## إعداد Firebase المجاني

1. في مشروع Firebase `system-1-3c69a`، فعّل Email/Password من `Authentication > Sign-in method`، وأضف نطاق الموقع المنشور تحت `Authentication > Settings > Authorized domains`.
2. أنشئ قاعدة Realtime Database على الرابط المعرّف في `assets/js/firebase-config.js`، ثم انشر قواعد `database.rules.json`:
   ```powershell
   firebase login
   firebase deploy --only database --project system-1-3c69a
   ```
3. أنشئ حساب المالك الأول مرة واحدة باستخدام حساب خدمة محلي. لا تضع ملف حساب الخدمة أو كلمة المرور في المستودع:
   ```powershell
   $env:GOOGLE_APPLICATION_CREDENTIALS = "C:\path\to\service-account.json"
   $env:BOOTSTRAP_ADMIN_USERNAME = "owner"
   $securePassword = Read-Host "Initial password" -AsSecureString
   $passwordPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($securePassword)
   try {
     $env:BOOTSTRAP_ADMIN_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($passwordPointer)
     npm run bootstrap:admin
   } finally {
     Remove-Item Env:BOOTSTRAP_ADMIN_PASSWORD -ErrorAction SilentlyContinue
     [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($passwordPointer)
   }
   ```
   يتطلب حساب الخدمة صلاحية Firebase Authentication Admin وRealtime Database Admin. يرفض البرنامج إنشاء مالك أول إذا وُجد ملف مستخدم بالفعل.
4. سجّل الدخول باسم المستخدم وكلمة المرور اللذين حددتهما. يستطيع المالك إنشاء ملفات دخول جديدة من صفحة المستخدمين؛ كل مستخدم يغيّر كلمة مروره بنفسه من زر «تغيير كلمة المرور». لا يستطيع المدير تعيين كلمة مرور شخص آخر دون خادم Admin موثوق.
5. استورد نسخة البيانات JSON بعد تسجيل الدخول. لن تُستورد ملفات المستخدمين أو كلمات المرور؛ أعد إنشاء حسابات الموظفين من لوحة المستخدمين بكلمات مرور جديدة.

إدارة صلاحيات حسابات المستخدمين تتطلب وجود ملف مستخدم نشط في Realtime Database. قواعد قاعدة البيانات تمنع الوصول غير المصادق عليه، وتقصر بيانات المستخدمين والإدارة المالية على الأدوار المناسبة. يعتمد التشغيل المجاني على حصص Firebase Spark؛ راجع حدود الخطة في Firebase Console.

لا يعتمد تسجيل الدخول على كلمات مرور داخل ملفات JSON أو المتصفح. إذا سبق نشر ملف يتضمن كلمات مرور، اعتبرها مكشوفة وغيّرها؛ حذفها من النسخة الحالية لا يزيلها من تاريخ Git.
=======
لا يحفظ التطبيق البيانات محلياً في المتصفح. لا تستعد خدمات تسجيل الدخول أو المزامنة إلا بعد إعداد ونشر خدمة خلفية آمنة جديدة.
>>>>>>> a51efc87ae4b031aba2662833a73f8080e1069d7

## النشر

<<<<<<< HEAD
المشروع يعتمد على GitHub Pages ولا يحتاج إلى خادم Python أو أمر تشغيل محلي.

1. افتح إعدادات المستودع، ثم اختر `Pages`.
2. اجعل مصدر النشر `GitHub Actions`.
3. ادفع التغييرات إلى فرع `main`، أو شغّل سير العمل `Deploy to GitHub Pages` يدويًا.
4. سيتم نشر النظام تلقائيًا على عنوان المشروع، مثل:
   `https://wadi-bana.github.io/system/`

يتطلب تشغيل كاميرا قارئ QR عنوانًا مؤمّنًا `HTTPS` وإذن الكاميرا. GitHub Pages يوفر HTTPS تلقائيًا. لا تُضمّن بيانات حساب الخدمة في ملفات الموقع أو مستودع Git.

## نسخ وموارد أخرى

- `index.html` نسخة قديمة مستقلة، و`2index.html` نسخة سابقة تستخدم ملفات الواجهة المشتركة.
- `tickets-passengers-cargo-visas.html` صفحة محدودة الأقسام تستخدم تكامل Firebase منفصلاً؛ ليست مصدر بيانات الصفحة الموحدة المحلية.
- `ticket-barcode.html` أداة باركود منفصلة سابقة؛ وظائف إصدار QR والتحقق مدمجة الآن في الصفحة الموحدة.
- `wadi_bana_unified.php` واجهة PHP منفصلة، وليست API للصفحة الموحدة.
- `assets/js/firebase-config.js` يهيئ Firebase Authentication وRealtime Database للصفحة الموحدة.
- `database.sql` و`schema.sql` مخططان مختلفان لـ MySQL/MariaDB، بينما `wadi-bana.sql` مخصص لـ SQL Server. لا تتصل بها واجهة المتصفح الحالية.
- `firebase.json` يحدد ملف قواعد Realtime Database للنشر باستخدام Firebase CLI.

## الأمان

لا يحتوي التطبيق على خادم مخصص. يتحقق Firebase Authentication من بيانات الدخول، وتطبّق Realtime Database القواعد على الجلسات المصادقة. لا تضبط قواعد القراءة أو الكتابة على `true` للجميع، ولا تضع مفاتيح حساب خدمة في الواجهة.
=======
ينشر سير العمل في `.github/workflows/static.yml` ملف `index.html` وصورة `assets/images/wadi-bina-logo.jpeg` عند الدفع إلى فرع `main`. لا يحتاج نشر GitHub Pages إلى Firebase.
>>>>>>> a51efc87ae4b031aba2662833a73f8080e1069d7
