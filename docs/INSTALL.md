# Installing YZ Files Manager / تثبيت YZ Files Manager

YZ Files Manager is currently an **unsigned beta**, so Windows shows extra
warnings on first run. This is expected until code signing is in place.
Only continue if you downloaded the release from this repository and the
SHA-256 matches `SHA256SUMS.txt` in the same release.

YZ Files Manager حاليًا **نسخة تجريبية غير موقعة**، لذلك يعرض ويندوز
تحذيرات إضافية عند أول تشغيل. هذا متوقع حتى اكتمال التوقيع الرقمي.
تابع فقط إذا حمّلت الإصدار من هذا المستودع وطابقت بصمة SHA-256 ملف
`SHA256SUMS.txt` في نفس الإصدار.

## Steps / الخطوات

1. Extract the portable zip to a normal folder (never run it from inside
   WinRAR or a temp folder), then start `YZ-Files-Manager.exe`.

   فك ضغط ملف zip في مجلد عادي (لا تشغّله من داخل WinRAR أو مجلد مؤقت)،
   ثم شغّل `YZ-Files-Manager.exe`.

2. If Windows says the app "isn't a Microsoft-verified app", click
   **Install anyway**.

   إذا قال ويندوز إن التطبيق «ليس تطبيقًا موثّقًا من Microsoft»، اضغط
   **Install anyway**.

   ![Install anyway](images/1-install-anyway.jpg)

3. If SmartScreen says "Windows protected your PC", click **More info**.

   إذا قال SmartScreen «Windows protected your PC»، اضغط **More info**.

   ![SmartScreen — More info](images/2-smartscreen-more-info.jpg)

4. Then click **Run anyway**. The publisher shows as "Unknown publisher"
   until the signed release ships.

   ثم اضغط **Run anyway**. سيظهر الناشر «Unknown publisher» حتى صدور
   النسخة الموقعة.

   ![SmartScreen — Run anyway](images/3-smartscreen-run-anyway.jpg)

> Note: screenshot 3 was taken with an older build, so it shows the old
> executable name. Current builds show `YZ-Files-Manager.exe`.
>
> ملاحظة: الصورة الثالثة من نسخة أقدم وتظهر اسم الملف التنفيذي القديم.
> النسخ الحالية تظهر `YZ-Files-Manager.exe`.

If your antivirus blocks or quarantines the app, do not restore it or add
broad exceptions. Check the SHA-256, then report the false positive to
your antivirus vendor — see [SECURITY.md](../SECURITY.md).

إذا حظر برنامج مكافحة الفيروسات التطبيق أو عزله، لا تستعده ولا تضف
استثناءات واسعة. تحقق من بصمة SHA-256 ثم أبلغ شركة مكافحة الفيروسات عن
الإنذار الكاذب — راجع [SECURITY.md](../SECURITY.md).
