#!/usr/bin/env node
/* Adds Redact Doctor to a piclabs site tree (a fresh mirror of the live site).
   Run it from anywhere:
     node install-redact-doctor.mjs --tree /tmp/mirror
   It is idempotent: running it twice changes nothing the second time.
   It touches only these files, and never rewrites a page it did not create:
     redactdoctor.js                       (new)
     tools/redact-doctor/index.html        (new)
     ar/tools/redact-doctor/index.html     (new)
     tools.js  toolmap.js  i18n-ar.js  sitemap.xml
     PL_SEO_SLUGS in every *.html that carries it
*/
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const getArg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const tree = path.resolve(getArg('--tree', process.cwd()));
const here = path.dirname(new URL(import.meta.url).pathname);
const slug = 'redact-doctor';
const NAME = 'Redact Doctor';
const BLURB_EN = 'Find redaction that only covers text, then remove the text from the file itself';
const BLURB_AR = 'اكشف التنقيح الوهمي اللي بيغطي النص بس، وشيل النص من الملف نفسه';
const CAT = { slug: 'privacy', label: 'Privacy', labelAr: 'الخصوصية', id: 'Privacy' };
let changes = 0;
const log = (m) => { changes++; console.log('  ' + m); };

const read = (p) => fs.readFileSync(p, 'utf8');
const write = (p, s) => { fs.writeFileSync(p, s); };
const must = (p) => { if (!fs.existsSync(p)) { console.error('missing: ' + p + '\n  --tree must point at a piclabs site tree'); process.exit(2); } };

must(path.join(tree, 'tools.js'));
must(path.join(tree, 'toolmap.js'));
must(path.join(tree, 'app.js'));

/* 1. the tool file */
const toolSrc = path.join(here, 'redactdoctor.js');
must(toolSrc);
const dest = path.join(tree, 'redactdoctor.js');
const src = read(toolSrc);
if (!fs.existsSync(dest) || read(dest) !== src) { write(dest, src); log('redactdoctor.js written (' + Math.round(src.length / 1024) + ' KB)'); }
else console.log('  redactdoctor.js already current');

/* 2. tools.js entry */
{
  const p = path.join(tree, 'tools.js');
  let s = read(p);
  if (s.includes('"s":"' + slug + '"') || s.includes('"s": "' + slug + '"')) console.log('  tools.js already lists ' + slug);
  else {
    const entry = JSON.stringify({ s: slug, n: NAME, d: BLURB_EN, c: CAT.id });
    const i = s.indexOf('window.TOOLS=[');
    if (i < 0) throw new Error('tools.js: window.TOOLS not found');
    const at = i + 'window.TOOLS=['.length;
    s = s.slice(0, at) + entry + ',' + s.slice(at);
    write(p, s); log('tools.js: entry added');
  }
}

/* 3. toolmap.js entry */
{
  const p = path.join(tree, 'toolmap.js');
  let s = read(p);
  if (s.includes('"' + slug + '":')) console.log('  toolmap.js already maps ' + slug);
  else {
    const i = s.indexOf('window.IMPLMAP={');
    if (i < 0) throw new Error('toolmap.js: IMPLMAP not found');
    const at = i + 'window.IMPLMAP={'.length;
    s = s.slice(0, at) + '"' + slug + '":"redactdoctor.js",' + s.slice(at);
    write(p, s); log('toolmap.js: ' + slug + ' -> redactdoctor.js');
  }
}

/* 4. Arabic name and description */
{
  const p = path.join(tree, 'i18n-ar.js');
  let s = read(p);
  const key = '"' + BLURB_EN + '"';
  if (s.includes(key)) console.log('  i18n-ar.js already has the description');
  else {
    const i = s.indexOf('window.PL_AR={');
    if (i < 0) throw new Error('i18n-ar.js: PL_AR not found');
    const at = i + 'window.PL_AR={'.length;
    const add = '\n' + JSON.stringify(BLURB_EN) + ':' + JSON.stringify(BLURB_AR) + ',';
    s = s.slice(0, at) + add + s.slice(at);
    write(p, s); log('i18n-ar.js: Arabic description added');
  }
}

/* 5. the two SEO pages, built from the shape the site already uses */
const pages = [
  { dir: 'tools/' + slug, lang: 'en', title: NAME, blurb: BLURB_EN, tpl: 'tools/pdf-redact/index.html' },
  { dir: 'ar/tools/' + slug, lang: 'ar', title: NAME, blurb: BLURB_AR, tpl: 'ar/tools/pdf-redact/index.html' },
];
for (const pg of pages) {
  const tplPath = path.join(tree, pg.tpl);
  must(tplPath);
  const outDir = path.join(tree, pg.dir);
  fs.mkdirSync(outDir, { recursive: true });
  let s = read(tplPath);
  const oldBlurbEn = 'Black out text so it’s truly removed, search or draw, then flatten';
  const oldBlurbAr = 'احجب النص ليزول فعلًا، بالبحث أو بالرسم، ثم ثبّت الصفحة. مجاني، بدون تسجيل، وبدون رفع.';
  const oldName = 'Redact PDF (secure)';
  /* the slug everywhere it appears */
  s = s.split('pdf-redact').join(slug);
  s = s.split(oldName).join(NAME);
  s = s.split(oldBlurbEn).join(BLURB_EN);
  s = s.split(oldBlurbAr).join(BLURB_AR);
  /* the category: privacy, not pdf */
  s = s.split('../../category?c=pdf').join('../../category?c=' + CAT.slug);
  s = s.split('">PDF</a>').join('">' + (pg.lang === 'ar' ? CAT.labelAr : CAT.label) + '</a>');
  s = s.split('"name":"PDF"').join('"name":"' + CAT.label + '"');
  s = s.split('"item":"https://piclabs.app/tools/category/pdf"').join('"item":"https://piclabs.app/tools/category/' + CAT.slug + '"');
  /* the short paragraphs under the tool */
  s = s.replace(/<h2>What this tool does<\/h2><p>[^<]*<\/p>/, '<h2>What this tool does</h2><p>' + BLURB_EN + '. It also lists metadata, comments and personal data, and it checks the result before you send the file on.</p>');
  const p = path.join(outDir, 'index.html');
  if (!fs.existsSync(p) || read(p) !== s) { write(p, s); log(pg.dir + '/index.html written'); }
  else console.log('  ' + pg.dir + '/index.html already current');
}

/* 6. sitemap: one English and one Arabic URL */
{
  const p = path.join(tree, 'sitemap.xml');
  let s = read(p);
  const today = new Date().toISOString().slice(0, 10);
  const add = [];
  for (const loc of ['https://piclabs.app/tools/' + slug + '/', 'https://piclabs.app/ar/tools/' + slug + '/']) {
    if (s.includes('<loc>' + loc + '</loc>')) continue;
    add.push('  <url><loc>' + loc + '</loc><lastmod>' + today + '</lastmod><changefreq>monthly</changefreq><priority>0.7</priority></url>');
  }
  if (add.length) {
    const i = s.lastIndexOf('</urlset>');
    s = s.slice(0, i) + add.join('\n') + '\n' + s.slice(i);
    write(p, s); log('sitemap.xml: ' + add.length + ' URL(s) added');
  } else console.log('  sitemap.xml already lists ' + slug);
}

/* 7. every page should know the slug has a clean URL, so links point at it */
{
  let touched = 0;
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) { if (!/^(node_modules|\.git)$/.test(e.name)) walk(full); continue; }
      if (!e.name.endsWith('.html')) continue;
      const s = read(full);
      const i = s.indexOf('window.PL_SEO_SLUGS=["');
      if (i < 0) continue;
      if (s.slice(i, i + 200).includes('"' + slug + '"')) continue;
      const at = i + 'window.PL_SEO_SLUGS=["'.length;
      write(full, s.slice(0, at) + slug + '","' + s.slice(at));
      touched++;
    }
  };
  walk(tree);
  if (touched) log('PL_SEO_SLUGS updated in ' + touched + ' page(s)');
  else console.log('  PL_SEO_SLUGS already carries ' + slug);
}

console.log(changes ? '\ndone: ' + changes + ' change(s)' : '\nnothing to do, the tree is already installed');
