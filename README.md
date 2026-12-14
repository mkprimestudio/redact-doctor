![Before: a black box covers a line, and the words can still be copied out of the file. After: the characters are gone.](redact-doctor-before-after.png)

# Redact Doctor

A browser tool that finds redaction that only *covers* text in a PDF, and removes the text from the file itself.

**[Open the tool](https://piclabs.app/tools/redact-doctor/)** · [العربية](https://piclabs.app/ar/tools/redact-doctor/) · [Why a black box is not redaction](https://piclabs.app/learn/pdf-redaction/)

No sign-up, no upload, works offline after the first visit.

If it saves you from sending a file you shouldn't have, a star helps other people find it.

## The problem

A black rectangle drawn over a line in a PDF covers the words. It does not delete them. The characters stay in the file, in the same place, and anyone who opens it can select the area and copy the words, search the document and jump to the covered line, extract the text, or convert the file to a word processor and read the whole page.

The same happens with the other ways a redaction fails: text set in white on a light page, text pushed off the edge of the page, text in a hidden layer, and a blur or a mosaic filter applied to the page picture instead of to the words.

This matters most with the files people pass on quickly: a patient record sent for a second opinion, a contract sent for a signature, a copy of an identity document sent to a landlord, a bank statement sent with a visa file.

## What it finds

- text under a filled rectangle
- text in white on a light page
- text placed outside the visible page
- text in hidden layers
- file metadata, comments and personal data in the document

## What it does

It removes the characters from the page content instead of covering them, then checks the result: the tool reads the saved file again, and if any marked text survives it draws that page as a picture instead, so nothing readable is left behind. Text inside form fields or embedded objects that cannot be edited is listed, not silently removed.

## How it runs

Everything happens in your browser. The file is opened in the tab, the text is removed there, and the result is downloaded from the tab. Nothing is uploaded, there is no account, and the page keeps working offline after the first visit.

## Files

- `redactdoctor.js` — the tool itself
- `install-redact-doctor.mjs` — the install script that adds the tool to a piclabs.app tree
- `site/tools/redact-doctor/index.html` — the published English page
- `site/ar/tools/redact-doctor/index.html` — the published Arabic page

## Running the install script

Put `redactdoctor.js` next to `install-redact-doctor.mjs` in the same directory, then:

```bash
node install-redact-doctor.mjs --tree /path/to/site-tree
```

---

# كاشف التنقيح

أداة تعمل في المتصفح تكشف التنقيح الذي يغطي النص فقط في ملف PDF، ثم تحذف النص من الملف نفسه.

الموقع: **https://piclabs.app/ar/tools/redact-doctor/**
بالإنجليزي: **https://piclabs.app/tools/redact-doctor/**

## المشكلة

المستطيل الأسود الذي يُرسم فوق سطر في ملف PDF يغطي الكلمات، ولا يحذفها. تبقى الحروف داخل الملف وفي مواضعها، ويستطيع أي شخص يفتح الملف أن يحدّد المنطقة وينسخ ما تحتها، أو يبحث في المستند فيصل إلى السطر المغطّى، أو يستخرج نص الملف، أو يحوّله إلى برنامج معالجة نصوص فيقرأ الصفحة كاملة.

والأمر نفسه يحدث مع بقية الطرق التي يفشل بها التنقيح: نص بلون أبيض على صفحة فاتحة، أو نص مدفوع خارج حدود الصفحة، أو نص داخل طبقة مخفية، أو تمويه أو تشويه مطبّق على صورة الصفحة بدلًا من الكلمات.

وتظهر خطورة ذلك في الملفات التي تُرسل على عجل: تقرير مريض يُرسل لرأي طبي ثانٍ، وعقد يُرسل للتوقيع، وصورة بطاقة هوية تُرسل إلى مالك عقار، وكشف حساب بنكي يُرسل مع ملف تأشيرة.

## ما تكشفه

- نص تحت مستطيل مملوء
- نص بلون أبيض على صفحة فاتحة
- نص موضوع خارج الصفحة الظاهرة
- نص داخل طبقات مخفية
- البيانات الوصفية والتعليقات والبيانات الشخصية داخل المستند

## ما تفعله

تحذف الحروف من محتوى الصفحة بدلًا من تغطيتها، ثم تتحقق من النتيجة: تقرأ الملف المحفوظ مرة أخرى، وإذا بقي أي نص كان معلَّمًا فإنها ترسم تلك الصفحة كصورة، فلا يبقى شيء يمكن قراءته. والنص داخل حقول النماذج أو العناصر المضمّنة التي لا يمكن تحريرها يُعرض في تقرير، ولا يُحذف بصمت.

## كيف تعمل

كل شيء يحدث داخل متصفحك. يُفتح الملف في التبويب، ويُحذف النص هناك، ويُنزّل الناتج من التبويب. لا يُرفع أي شيء، ولا يوجد حساب، وتستمر الصفحة في العمل بدون اتصال بعد أول زيارة.

## الملفات

- `redactdoctor.js` — الأداة نفسها
- `install-redact-doctor.mjs` — سكربت التركيب الذي يضيف الأداة إلى شجرة موقع piclabs.app
- `site/tools/redact-doctor/index.html` — الصفحة الإنجليزية المنشورة
- `site/ar/tools/redact-doctor/index.html` — الصفحة العربية المنشورة

## تشغيل سكربت التركيب

ضع `redactdoctor.js` بجوار `install-redact-doctor.mjs` في المجلد نفسه، ثم:

```bash
node install-redact-doctor.mjs --tree /path/to/site-tree
```
