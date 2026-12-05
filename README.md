# شركة وادي بناء للنقل الدولي

## تشغيل النظام

`index.html` هي واجهة التطبيق، وتُنشر على GitHub Pages أو استضافة HTTPS. يسجّل المستخدمون الدخول باسم المستخدم وكلمة المرور عبر `systemApi`؛ لا يستخدم التطبيق Firebase Authentication. تُخزّن كلمات المرور في Realtime Database كـ hashes باستخدام scrypt، وتُتحقق الجلسات في Cloud Function.

تُقرأ بيانات `/system/current` وتُحدّث عبر بثّ مباشر من Cloud Function إلى المتصفحات النشطة، وتُرسل الكتابات إلى API نفسه. لا يستخدم التطبيق `localStorage` أو `sessionStorage` أو تخزين Firebase المحلي، ولا يوفّر تنزيل/استيراد نسخة كاملة من قاعدة البيانات. تبقى الجلسة وبيانات العمل في ذاكرة الصفحة فقط، لذلك يلزم تسجيل الدخول مجدداً بعد إعادة تحميلها. تعمل المزامنة عند الاتصال بالإنترنت، ولا يوجد حفظ تلقائي عند انقطاعه.

## الإعداد والنشر

يتطلب backend Node.js 22 أو أحدث، وFirebase CLI، وتفعيل الفوترة لمشروع Firebase لاستخدام Cloud Functions وSecret Manager.

1. سجّل الدخول إلى Firebase CLI، ثم أضف سراً قوياً للجلسات (32 بايت على الأقل):

   ```powershell
   firebase login
   firebase functions:secrets:set SYSTEM_SESSION_SECRET --project wadi-bana-b585b
   ```

2. انشر API:

   ```powershell
   firebase deploy --only functions:systemApi --project wadi-bana-b585b
   ```

   يسمح API افتراضياً بواجهة `https://wadi-bana.github.io`. أضف النطاقات الأخرى إلى `SYSTEM_ALLOWED_ORIGINS` في `functions/.env.wadi-bana-b585b` قبل النشر.

3. هيّئ حساب المالك الأول باستخدام Firebase Admin SDK وApplication Default Credentials. عيّن `SYSTEM_OWNER_USERNAME` و`SYSTEM_OWNER_PASSWORD` (12 حرفاً على الأقل) كمتغيري بيئة في PowerShell؛ يمكن تعيين `SYSTEM_OWNER_FULL_NAME` و`SYSTEM_OWNER_EMAIL` اختيارياً. ثم شغّل:

   ```powershell
   node scripts/bootstrap-internal-owner.js
   ```

   عند وجود ملف مالك، استخدم اسم المستخدم نفسه لتعيين كلمة مرور جديدة. لا تضع كلمات المرور أو بيانات الاعتماد الإدارية في Git.

4. انشر قواعد Realtime Database التي تمنع اتصال المتصفح المباشر:

   ```powershell
   firebase deploy --only database --project wadi-bana-b585b
   ```

5. انشر `index.html` وملف الشعار عبر GitHub Pages. لا يحتاج الموقع إلى Firebase Web SDK أو إعداد Firebase Authentication.

أنشئ الحسابات اللاحقة من شاشة إدارة المستخدمين. يستطيع المالك تعيين كلمة مرور جديدة للمستخدم من نموذج تحرير الحساب؛ الحد الأدنى 12 حرفاً. عند نسيان كلمة المرور، يتواصل المستخدم مع المالك. إذا تعذّر على المالك تسجيل الدخول، يعيد مسؤول موثوق تعيينها بتشغيل أداة تهيئة المالك أعلاه. الجلسات صالحة 12 ساعة وتُحفظ في ذاكرة الصفحة فقط.

## ترحيل بيانات قديمة

`functions/migrate-database-export.js` يعاين تصدير قاعدة البيانات القديمة ويحوّل `/systemUnifiedData` و`/systemusers` إلى `/system/current` و`/system/users` و`/system/access` و`/system/credentials`. لا تُنقل كلمات المرور القديمة؛ ينشئ الترحيل بيانات اعتماد عشوائية غير معروفة، ولذلك يجب تعيين كلمة مرور المالك بالأداة أعلاه، ثم تعيين كلمات مرور بقية المستخدمين من لوحة الإدارة.

ملف التصدير الافتراضي محفوظ محلياً في `temp/`، وهو مستثنى من Git. عند استخدام ملف آخر، احتفظ به خارج Git وأنشئ نسخة احتياطية قبل التطبيق. المعاينة:

```powershell
node functions/migrate-database-export.js "<path-to-export.json>"
```

بعد مراجعة النتائج، التطبيق يطلب تأكيداً نصياً ويحذف عقدة `systemusers` القديمة التي قد تحتوي كلمات مرور نصية:

```powershell
node functions/migrate-database-export.js "<path-to-export.json>" --apply
```

## الأمان

- قواعد RTDB تمنع القراءة والكتابة من جميع عملاء المتصفح؛ يستخدم Cloud Function Admin SDK بعد التحقق من الجلسة والصلاحيات.
- `/system/credentials` يحتوي hashes فقط، ولا تسمح القواعد للعملاء بقراءته أو كتابته.
- لا تفتح قواعد قاعدة البيانات للعامة، ولا تضع `SYSTEM_SESSION_SECRET` أو مفاتيح حساب خدمة في الواجهة.
- يمكن تعطيل Firebase Authentication إذا لم تعتمد عليه تطبيقات أخرى في المشروع.
