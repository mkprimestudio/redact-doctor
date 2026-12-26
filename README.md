![Redact Doctor: a black box covers a line in a PDF, the text is still under it, the tool finds it and removes it](redact-doctor.gif)

# Redact Doctor

**A black box in a PDF is not redaction.**

[Use it now](https://piclabs.app/tools/redact-doctor/) · [العربية](https://piclabs.app/ar/tools/redact-doctor/) · [Why a black box is not redaction](https://piclabs.app/learn/pdf-redaction/)

[![License: MIT](https://img.shields.io/badge/license-MIT-2b4eff.svg)](LICENSE)

**Use it now, free:** [piclabs.app/tools/redact-doctor](https://piclabs.app/tools/redact-doctor/). Drop a PDF, read what it finds, remove it, download the clean file. No sign-up, nothing uploaded, and the page keeps working offline after the first visit.

## Who this is for

Anyone who has to send a document with something hidden in it. A lawyer sending a contract with the fee taken out. A clinic sending a patient record for a second opinion. An office sending a passport copy to a landlord. A visa file with a bank statement inside. A teacher sending a marked sheet home.

If you have ever drawn a black box over a line and emailed the file, this tool is for you. It will probably find something.

## What it looks like

| What the tool finds | The same file after the text is removed |
| --- | --- |
| ![The tool listing the text hiding under the black box, in white text and in the personal data on the page](redact-doctor-found.png) | ![The cleaned copy reopened in the tool: nothing found](redact-doctor-clean.png) |

## The problem

A black rectangle drawn over a line in a PDF covers the words. It does not delete them. The characters stay in the file, in the same place, and anyone who opens it can select the area and copy the words, search the document and jump to the covered line, extract the text, or convert the file to Word and read the whole page.

The same thing happens with the other ways a redaction fails: white text on a light page, text pushed off the edge of the page, text in a hidden layer, and a blur or a mosaic applied to the page picture instead of to the words.

## What it finds

- text under a filled rectangle
- text in white on a light page
- text placed outside the visible page
- text in hidden layers
- personal data on the page: email addresses, phone numbers, Egyptian national IDs, IBANs and card numbers
- metadata, comments and hidden file information

## What it does

It removes the characters from the page content instead of covering them, then checks the result: the tool reads the saved file again, and if any marked text survives it draws that page as a picture instead, so nothing readable is left behind. Text inside form fields or embedded objects that cannot be edited is listed in the report, not silently removed.

You can also draw your own boxes on the page for anything the tool did not flag.

## How it runs

Everything happens in your browser. The file is opened in the tab, the text is removed there, and the result is downloaded from the tab. Nothing is uploaded, there is no account, and there is no server to trust with the document. The page keeps working offline after the first visit.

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

## Licence

MIT. See [LICENSE](LICENSE).

---

# كاشف التنقيح

**المستطيل الأسود في ملف PDF مش تنقيح.**

[استخدمها الآن](https://piclabs.app/ar/tools/redact-doctor/) · [English](https://piclabs.app/tools/redact-doctor/) · [ليه المستطيل الأسود مش تنقيح](https://piclabs.app/learn/pdf-redaction/)

**استخدمها الآن، مجانًا:** [piclabs.app/ar/tools/redact-doctor](https://piclabs.app/ar/tools/redact-doctor/). نزّل ملف PDF، شوف الأداة لقت إيه، امسحه، ونزّل الملف النضيف. من غير تسجيل، ومن غير رفع، والصفحة بتشتغل بدون إنترنت بعد أول زيارة.

## الأداة دي لمين

لأي حد بيبعت مستند فيه حاجة مخبّية. محامي بيبعت عقد شال منه المبلغ. عيادة بتبعت تقرير مريض لرأي تاني. مكتب بيبعت صورة بطاقة لمالك عقار. ملف تأشيرة فيه كشف حساب. مدرّس بيبعت ورقة مصححة للبيت.

لو عمرك رسمت مستطيل أسود فوق سطر وبعتّ الملف، الأداة دي ليك. وغالبًا هتلاقي حاجة.

## المشكلة

المستطيل الأسود اللي بيترسم فوق سطر في PDF بيغطي الكلمات، ومش بيحذفها. الحروف بتفضل جوه الملف وفي مكانها، وأي حد يفتح الملف يقدر يحدد المنطقة وينسخ الكلام اللي تحتها، أو يبحث في المستند فيوصل للسطر المغطّى، أو يستخرج نص الملف، أو يحوّله لـ Word ويقرا الصفحة كلها.

ونفس الحكاية مع بقية الطرق اللي التنقيح بيفشل بيها: نص أبيض على صفحة فاتحة، نص مدفوع بره حدود الصفحة، نص في طبقة مخفية، وتمويه أو تشويه متطبّق على صورة الصفحة بدل الكلمات.

## بتكشف إيه

- نص تحت مستطيل مملوء
- نص بلون أبيض على صفحة فاتحة
- نص موضوع خارج الصفحة الظاهرة
- نص داخل طبقات مخفية
- بيانات شخصية على الصفحة: إيميلات، أرقام موبايل، أرقام قومية مصرية، IBAN، وأرقام كروت
- البيانات الوصفية والتعليقات ومعلومات مخفية في الملف

## بتعمل إيه

بتحذف الحروف من محتوى الصفحة بدل ما تغطيها، وبعدين تتأكد من النتيجة: بتقرا الملف المحفوظ تاني، ولو أي نص كان معلَّم لسه موجود بترسم الصفحة دي كصورة، فما يفضلش حاجة تتقرا. والنص اللي جوه حقول نماذج أو عناصر مدمجة ومش قابل للتعديل بيتكتب في التقرير، ومش بيتشال في السر.

وتقدر كمان ترسم مربعات بنفسك على الصفحة لأي حاجة الأداة معلّمتش عليها.

## بتشتغل إزاي

كل حاجة بتحصل في المتصفح. الملف بيتفتح في التاب، والنص بيتشال هناك، والنتيجة بتتنزّل من التاب. مفيش رفع، ومفيش حساب، ومفيش سيرفر تثق فيه بالمستند. والصفحة بتفضل شغالة بدون إنترنت بعد أول زيارة.

## الترخيص

MIT. شوف [LICENSE](LICENSE).
