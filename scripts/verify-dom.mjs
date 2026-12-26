// verify-dom.mjs - loads every page of the site in jsdom, runs its real
// scripts (with a local-file fetch shim), and asserts the rendered output.
//
//   npm run verify:dom          # from the repo root
//   node scripts/verify-dom.mjs /path/to/site
//
// jsdom has no canvas/WebGL and no IntersectionObserver, so this doubles as a
// "degraded environment" test: every feature initialiser must either work or
// fail quietly without taking the page down (the init dispatcher isolates them,
// and canvas helpers must guard a null context).
import jsdomPkg from 'jsdom';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const { JSDOM, ResourceLoader, VirtualConsole } = jsdomPkg;
const ROOT = path.resolve(process.argv[2] || process.cwd());
const content = JSON.parse(fs.readFileSync(path.join(ROOT, 'content.json'), 'utf8'));

let pass = 0, fail = 0;
const failures = [];
function check(name, cond, detail = '') {
  if (cond) pass++;
  else { fail++; failures.push(`${name}${detail ? ' :: ' + detail : ''}`); }
}

// Only serve local files; block external (fonts/CDN) loads.
class LocalLoader extends ResourceLoader {
  fetch(url) {
    const u = new URL(url);
    if (u.host === 'site.test') return this.fetch(pathToFileURL(path.join(ROOT, u.pathname)).href);
    if (u.protocol !== 'file:') return Promise.resolve(Buffer.from(''));
    let p = decodeURIComponent(u.pathname);
    if (process.platform === 'win32' && /^\/[A-Za-z]:/.test(p)) p = p.slice(1);
    try {
      return Promise.resolve(fs.readFileSync(p));
    } catch {
      return Promise.resolve(Buffer.from(''));
    }
  }
}

function makeDom(file, { url } = {}) {
  const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
  const virtualConsole = new VirtualConsole();
  const jsErrors = [];
  virtualConsole.on('jsdomError', e => {
    // Canvas "not implemented" noise is expected in jsdom.
    if (/not implemented/i.test(String(e.message || e))) return;
    jsErrors.push(String(e.message || e));
  });
  virtualConsole.on('error', (...a) => jsErrors.push(a.map(String).join(' ')));
  virtualConsole.on('warn', (...a) => {
    const msg = a.map(String).join(' ');
    if (/\[app\]/.test(msg)) jsErrors.push(msg); // failed feature initialisers
  });

  const dom = new JSDOM(html, {
    url: url || ('file://' + path.join(ROOT, file)),
    runScripts: 'dangerously',
    resources: new LocalLoader(),
    pretendToBeVisual: true,
    virtualConsole,
    beforeParse(window) {
      // jsdom has no fetch: serve local files relative to the site root.
      window.fetch = async (target) => {
        const rel = String(target).split('?')[0].replace(/^\.\//, '');
        const abs = path.join(ROOT, rel);
        try {
          const body = fs.readFileSync(abs, 'utf8');
          return {
            ok: true, status: 200,
            json: async () => JSON.parse(body),
            text: async () => body,
          };
        } catch {
          return { ok: false, status: 404, json: async () => { throw new Error('404'); }, text: async () => '' };
        }
      };
      // Minimal IO so reveal/scroll code paths do not crash.
      window.IntersectionObserver = class {
        constructor(cb) { this.cb = cb; }
        observe() {} unobserve() {} disconnect() {}
      };
      window.matchMedia = window.matchMedia || (() => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));
      window.scrollTo = () => {};
      // getContext returns null (jsdom default) - the app must guard it.
    },
  });
  return { dom, jsErrors };
}

const settle = ms => new Promise(r => setTimeout(r, ms));

async function loadPage(file, opts = {}) {
  const { dom, jsErrors } = makeDom(file, opts);
  await new Promise(r => {
    if (dom.window.document.readyState === 'complete') r();
    else dom.window.addEventListener('load', r);
    setTimeout(r, 3000);
  });
  // Allow async DOMContentLoaded handlers (renderers await loadContent).
  await settle(400);
  return { win: dom.window, doc: dom.window.document, jsErrors, dom };
}

// ---------------------------------------------------------------- index.html
{
  const { win, doc, jsErrors } = await loadPage('index.html');
  check('index: page title', /Hardik Darji/i.test(doc.title), doc.title);

  const projLinks = [...doc.querySelectorAll('#featured-projects-grid a[href^="project-"]')];
  check('index: 3 featured project cards', projLinks.length === 3, `got ${projLinks.length}`);
  check('index: featured project links target static pages',
    projLinks.every(a => /^project-[a-z0-9-]+\.html$/.test(a.getAttribute('href'))),
    projLinks.map(a => a.getAttribute('href')).join(','));

  const blogLinks = [...doc.querySelectorAll('#blogs-container a[href^="blog-"]')];
  check('index: 3 blog cards', blogLinks.length === 3, `got ${blogLinks.length}`);
  check('index: blog links target static pages',
    blogLinks.every(a => /^blog-[a-z0-9-]+\.html$/.test(a.getAttribute('href'))),
    blogLinks.map(a => a.getAttribute('href')).join(','));

  check('index: latest blog card wired', doc.getElementById('latest-blog-card')?.getAttribute('href') === `blog-${content.blogs[0].slug}.html`,
    doc.getElementById('latest-blog-card')?.getAttribute('href'));
  check('index: latest project card wired', doc.getElementById('latest-project-card')?.getAttribute('href') === `project-${content.projects[0].slug}.html`,
    doc.getElementById('latest-project-card')?.getAttribute('href'));

  const tSec = doc.getElementById('testimonials');
  check('index: testimonials section exists', !!tSec);
  check('index: testimonials hidden while empty', !!tSec?.classList.contains('hidden') &&
    !(doc.getElementById('testimonials-grid')?.innerHTML || '').trim(),
    `hidden=${tSec?.classList.contains('hidden')}`);

  check('index: role-fit section present', !!doc.getElementById('role-fit'));
  check('index: hero heading present', !!doc.querySelector('h1'));
  check('index: footer recent posts list filled', (doc.getElementById('recent-blogs-footer')?.children.length || 0) === 3,
    `got ${doc.getElementById('recent-blogs-footer')?.children.length}`);
  check('index: GitHub profile link present', [...doc.querySelectorAll('a')].some(a => (a.href || '').includes('github.com/Hardik250601')));
  check('index: static case-study links use canonical pages',
    [...doc.querySelectorAll('a[href*="project-template.html"]')].length === 0);

  // Newsletter: primary path is the same-origin /api/subscribe endpoint
  // (Buttondown); the Formspree action stays on the form as the fallback
  // for hosts without a function runtime, and a hidden honeypot input guards
  // the endpoint against bots.
  const nlForm = doc.getElementById('newsletter-form');
  check('index: newsletter form present', !!nlForm);
  check('index: newsletter keeps Formspree fallback action',
    !!nlForm && /formspree\.io/.test(nlForm.getAttribute('action') || ''),
    nlForm && nlForm.getAttribute('action'));
  const honeypot = nlForm && nlForm.querySelector('input[name="company"]');
  check('index: newsletter honeypot present and hidden',
    !!honeypot && honeypot.classList.contains('hidden') && honeypot.getAttribute('tabindex') === '-1');
  check('index: newsletter status element present', !!doc.getElementById('newsletter-status'));
  // Published check value for CRC-15/CAN is 0x059E over the ASCII string "123456789".
  const { crc15, encode, textToBytes, toBits } = win.canFrame;
  check('can: CRC-15 matches the published check value',
    crc15([...'123456789'].flatMap(c => toBits(c.charCodeAt(0), 8))) === 0x059E);
  const { wire } = encode(0x18FF0080, textToBytes('HI'));
  const stuffed = wire.slice(0, -10).map(b => b.bit).join('');
  check('can: never more than five equal bits before the CRC delimiter', !/0{6}|1{6}/.test(stuffed), stuffed);
  check('can: 128 bits plus stuffing for 8 data bytes', wire.filter(b => !b.stuff).length === 128,
    String(wire.filter(b => !b.stuff).length));
  check('can: scope readout filled', doc.getElementById('can-data').textContent === '48 41 52 44 49 4B FF FF' &&
    /^[0-9A-F]{4}$/.test(doc.getElementById('can-crc').textContent));
  check('index: no JS errors', jsErrors.length === 0, jsErrors.join(' | '));
}

// ------------------------------------------------------------ projects.html
{
  const { doc, jsErrors } = await loadPage('projects.html');
  const cards = [...doc.querySelectorAll('#projects-grid a[href^="project-"]')];
  check('projects: 3 cards rendered', cards.length === 3, `got ${cards.length}`);
  check('projects: no JS errors', jsErrors.length === 0, jsErrors.join(' | '));
}

// ---------------------------------------------------------------- blogs.html
{
  const { doc, jsErrors } = await loadPage('blogs.html');
  const links = [...doc.querySelectorAll('a[href^="blog-"]')];
  check('blogs: blog links match content', links.length === content.blogs.length, `got ${links.length}, expected ${content.blogs.length}`);
  check('blogs: links target static pages',
    links.every(a => /^blog-[a-z0-9-]+\.html$/.test(a.getAttribute('href'))));
  check('blogs: no JS errors', jsErrors.length === 0, jsErrors.join(' | '));
}

// ------------------------------------------------------- static project pages
for (const p of content.projects) {
  const file = `project-${p.slug}.html`;
  const { doc, jsErrors } = await loadPage(file);
  check(`${file}: data-slug matches`, doc.body.dataset.slug === p.slug, doc.body.dataset.slug);
  const h1 = doc.getElementById('project-title');
  check(`${file}: title hydrated`, !!h1 && h1.textContent.trim() === p.title, h1?.textContent);
  check(`${file}: document.title hydrated`, doc.title.startsWith(p.title), doc.title);
  check(`${file}: tech chips rendered`, (doc.getElementById('project-tech')?.children.length || 0) > 0);
  check(`${file}: description rendered`, (doc.getElementById('project-description')?.children.length || 0) > 0);
  const meta = m => doc.querySelector(`meta[property="${m}"]`)?.getAttribute('content');
  check(`${file}: og:title baked`, meta('og:title') === p.title, meta('og:title'));
  check(`${file}: og:image baked`, /^https:\/\/hardikmdarji\.vercel\.app\/images\/og\/.+\.png$/.test(meta('og:image') || ''), meta('og:image'));
  check(`${file}: twitter:card baked`, doc.querySelector('meta[name="twitter:card"]')?.content === 'summary_large_image');
  check(`${file}: canonical baked`, (doc.querySelector('link[rel="canonical"]')?.href || '').endsWith(`/${file.slice(0, -5)}`),
    doc.querySelector('link[rel="canonical"]')?.href);
  // A null github_link must hide the section, not leave a dead button.
  const ghSection = doc.getElementById('project-github-section');
  check(`${file}: github section hidden when no link`, !!ghSection?.classList.contains('hidden'),
    `hidden=${ghSection?.classList.contains('hidden')}`);
  check(`${file}: demo link hidden when no link`, !!doc.getElementById('project-demo-link')?.classList.contains('hidden'));
  check(`${file}: no JS errors`, jsErrors.length === 0, jsErrors.join(' | '));
}

// ---------------------------------------------------------- static blog pages
for (const b of content.blogs) {
  const file = `blog-${b.slug}.html`;
  const { doc, jsErrors } = await loadPage(file);
  check(`${file}: data-slug matches`, doc.body.dataset.slug === b.slug, doc.body.dataset.slug);
  const h1 = doc.getElementById('blog-title');
  check(`${file}: title hydrated`, !!h1 && h1.textContent.trim() === b.title, h1?.textContent);
  const bodyEl = doc.getElementById('blog-content');
  check(`${file}: content rendered`, (bodyEl?.children.length || 0) >= 3, `children=${bodyEl?.children.length}`);
  check(`${file}: date rendered`, (doc.getElementById('blog-date')?.textContent || '').trim().length > 0);
  const meta = m => doc.querySelector(`meta[property="${m}"]`)?.getAttribute('content');
  check(`${file}: og:title baked`, meta('og:title') === b.title, meta('og:title'));
  check(`${file}: og:image baked`, /^https:\/\/hardikmdarji\.vercel\.app\/images\/og\/.+\.png$/.test(meta('og:image') || ''), meta('og:image'));
  check(`${file}: canonical baked`, (doc.querySelector('link[rel="canonical"]')?.href || '').endsWith(`/${file.slice(0, -5)}`),
    doc.querySelector('link[rel="canonical"]')?.href);
  check(`${file}: no JS errors`, jsErrors.length === 0, jsErrors.join(' | '));
}

// ------------------------------------ page text is there without JavaScript
{
  const words = html => new JSDOM(html).window.document.body.textContent.replace(/\s+/g, ' ').trim();
  const saved = file => new JSDOM(fs.readFileSync(path.join(ROOT, file), 'utf8')).window.document.querySelector('main');
  const badBlogs = content.blogs.filter(b => {
    const main = saved(`blog-${b.slug}.html`);
    return main.querySelector('h1').textContent !== b.title || !words(main.innerHTML).includes(words(b.content));
  });
  check('static pages: every post holds its full text', content.blogs.length > 0 && !badBlogs.length, badBlogs.map(b => b.slug).join());
  const badProjects = content.projects.filter(p => {
    const main = saved(`project-${p.slug}.html`);
    return main.querySelector('h1').textContent !== p.title || !words(main.innerHTML).includes(words(p.case_study?.problem || p.short_summary));
  });
  check('static pages: every project holds its text', !badProjects.length, badProjects.map(p => p.slug).join());
}

// ---------------------------------------------- legacy ?slug= query variant
{
  const { doc } = await loadPage('project-template.html', {
    url: 'file://' + path.join(ROOT, 'project-template.html') + '?slug=' + content.projects[0].slug,
  });
  await settle(300);
  const h1 = doc.getElementById('project-title');
  check('project-template.html?slug=: still hydrates', !!h1 && h1.textContent.trim() === content.projects[0].title, h1?.textContent);
}
{
  const { doc } = await loadPage('blog-template.html', {
    url: 'file://' + path.join(ROOT, 'blog-template.html') + '?slug=' + content.blogs[0].slug,
  });
  await settle(300);
  const h1 = doc.getElementById('blog-title');
  check('blog-template.html?slug=: still hydrates', !!h1 && h1.textContent.trim() === content.blogs[0].title, h1?.textContent);
}

// ------------------------------------------------------------ J1939 decoder
{
  const { win, doc, jsErrors } = await loadPage('j1939-decoder.html');
  const { decode } = win.j1939;
  const is = (text, want) => {
    const got = decode(text);
    check(`j1939: ${text}`, Object.keys(want).every(k => got[k] === want[k]), JSON.stringify(got));
  };
  is('18FEF100', { priority: 6, pgn: 65265, source: 0, destination: null, broadcast: true });
  is('0x0CF00400', { priority: 3, pgn: 61444, source: 0 });
  is('18EAFFF9', { pgn: 59904, destination: 255, source: 249, broadcast: false });
  is('18EF1234', { pgn: 61184, destination: 0x12, source: 0x34 }); // PF 239: last PDU1
  is('18F01234', { pgn: 0xF012, destination: null });              // PF 240: first PDU2
  is('19FF0080', { dp: 1, pgn: 0x1FF00, name: '' });
  is('1FFFFFFF', { priority: 7, edp: 1, dp: 1, source: 255 });
  is('18 FE F1 00x', { pgn: 65265 });
  for (const bad of ['', 'XYZ', '7FF', '20000000', '18FEF10000']) check(`j1939: rejects "${bad}"`, !!decode(bad).error);
  check('j1939: explains the bit 31 flag', /18FEF100/.test(decode('98FEF100').error || ''));
  check('j1939: page shows the default result', /^65265 /.test(doc.getElementById('out-pgn').textContent));
  const input = doc.getElementById('j1939-id');
  input.value = '1BFEF100';
  input.dispatchEvent(new win.Event('input'));
  check('j1939: ISO 15765-3 frame shows no PGN', doc.getElementById('out-pgn').textContent === 'Does not apply' && !!doc.getElementById('out-warning').textContent);
  input.value = '<b>';
  input.dispatchEvent(new win.Event('input'));
  check('j1939: bad input hides the result', doc.getElementById('j1939-result').hidden && !!doc.getElementById('j1939-error').textContent);

  const home = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const shown = win.j1939.decode('18FF0080');
  check('j1939: homepage text matches the decoder', shown.priority === 6 && shown.pgn === 65280 && shown.source === 128 && home.includes('priority 6, PGN 65280, sent from address 128'), JSON.stringify(shown));
  check('j1939: homepage links open real sections', ['dm1', 'fault', 'trace', 'signals'].every(id => home.includes(`j1939-decoder.html#${id}"`) && doc.getElementById(id)));

  // Engine fault lookup
  const { explain, spns } = win.engineFaults;
  const lowOil = explain('100', '1');
  check('fault: SPN 100 FMI 1 is low oil pressure, most severe', /oil pressure is too low/i.test(lowOil.meaning) && /^Most severe/.test(lowOil.level) && lowOil.checks.length > 2, JSON.stringify(lowOil));
  check('fault: high and low give different answers', explain(110, 16).meaning === 'The engine is overheating.' && explain(110, 18).meaning === 'The engine stays too cold.');
  check('fault: a voltage fault points to the wiring', /wiring or a sensor/.test(explain('SPN 102', 4).meaning));
  check('fault: an unknown SPN still explains the FMI', !explain(9999, 5).error && /not in this page/.test(explain(9999, 5).about) && /maker defined/.test(explain(520192, 5).about));
  check('fault: rejects bad numbers', [['', 1], ['abc', 1], ['524288', 1], ['-1', 1], ['1.5', 1], ['100', 32], ['100', '']].every(([s, f]) => explain(s, f).error));
  const gaps = Object.keys(spns).flatMap(s => Array.from({ length: 32 }, (_, f) => explain(s, f)).filter(r => !r.name || !r.about || !r.meaning || !r.failure || !r.level || !r.checks.length || r.checks.concat(r.meaning).some(t => typeof t !== 'string')));
  check('fault: every engine SPN has a full answer for all 32 FMIs', Object.keys(spns).length === 47 && gaps.length === 0, `${Object.keys(spns).length} SPNs, ${gaps.length} gaps`);
  doc.querySelector('#fault-examples [data-spn="157"]').click();
  check('fault: an example fills the form and the result', doc.getElementById('fault-spn').value === '157' && doc.getElementById('fault-title').textContent === 'Engine fuel rail pressure' && doc.querySelectorAll('#fault-checks li').length === 3);
  const spnBox = doc.getElementById('fault-spn');
  spnBox.value = '<b>';
  spnBox.dispatchEvent(new win.Event('input'));
  check('fault: bad input hides the result', doc.getElementById('fault-result').hidden && !!doc.getElementById('fault-error').textContent);
  check('fault: a DM1 fault links to its explanation', /^\?spn=\d+&fmi=\d+#fault$/.test(doc.querySelector('#dm1-faults a').getAttribute('href')));

  // DM1. Vectors marked * are published test data (Rust crates j1939 0.3.0 and obd2-core 0.2.0).
  const dm1 = (text, lamps, faults, warning = /^$/) => {
    const got = win.j1939.decodeDm1(text);
    const list = (got.faults || []).map(f => [f.spn, f.fmi, f.cm, f.count].join('/')).join(' ');
    check(`dm1: ${text}`, !got.error && got.lamps.map(l => l.on ? 1 : 0).join('') === lamps && list === faults && warning.test(got.warning), JSON.stringify(got));
    return got;
  };
  const all = dm1('57 FF 9F 00 03 01', '1110', '159/3/0/1'); // *
  check('dm1: lamp states', all.lamps.map(l => l.text).join() === 'On, steady,On, steady,On, steady,Not available', JSON.stringify(all.lamps));
  dm1('57 FF FB 06 0B 32', '1110', '1787/11/0/50'); // *
  dm1('40FF7F020200FFFF', '1000', '639/2/0/0'); // *
  dm1('00 FF 00 00 00 00 FF FF', '0000', ''); // * no active fault
  dm1('00 FF FF FF E3 00', '0000', '524287/3/0/0'); // * all 19 SPN bits
  dm1('00 FF 30 E6 4C 05', '0000', '190000/12/0/5'); // * SPN high bits
  dm1('0x00,0x00,0xBE,0x00,0x02,0x01,0x64,0x00,0x03,0x02', '0000', '190/2/0/1 100/3/0/2'); // *
  dm1('04 FF E7 0A 0D 02 FF FF FF FF FF FF FF FF', '0010', '2791/13/0/2'); // transport padding
  dm1('04 FF 64 00 03 82', '0010', '100/3/1/2', /older SPN layout/);
  dm1('04 FF 64 00 03 02 11 22', '0010', '100/3/0/2', /not FF padding/);
  check('dm1: slow and fast flash', win.j1939.decodeDm1('14 F7 BE 00 02 01').lamps.map(l => l.text).join('|') === 'Off|On, steady|On, fast flash|Off');
  for (const bad of ['', '40 FF 7', '40 FF 7F 02', 'ZZ']) check(`dm1: rejects "${bad}"`, !!win.j1939.decodeDm1(bad).error);
  check('dm1: page shows the default result', doc.getElementById('dm1-count').textContent === '1 active fault' && /639: /.test(doc.getElementById('dm1-faults').textContent));
  doc.querySelector('[data-dm1^="14"]').click();
  check('dm1: example shows two faults and lights two lamps', doc.querySelectorAll('#dm1-faults li').length === 2 && doc.querySelectorAll('.lamps .is-lit').length === 2);
  const data = doc.getElementById('dm1-data');
  data.value = '<img src=x>';
  data.dispatchEvent(new win.Event('input'));
  check('dm1: bad input hides the result', doc.getElementById('dm1-result').hidden && !!doc.getElementById('dm1-error').textContent);
  check('j1939: no JS errors', jsErrors.length === 0, jsErrors.join(' | '));
}

// ------------------------------------------------- CMS pages use the site design
for (const file of ['crm.html', 'crm-projects.html', 'crm-blogs.html', 'crm-edit-project.html', 'crm-edit-blog.html']) {
  const { doc, jsErrors } = await loadPage(file);
  const toggle = doc.getElementById('theme-toggle');
  const before = doc.documentElement.dataset.theme;
  toggle.click();
  check(`cms design: ${file} has the site styles, header, sign-in and theme button`,
    ['tailwind.css', 'styles.css', 'crm.css'].every(css => doc.querySelector(`link[href="${css}"]`))
    && doc.querySelectorAll('h1').length === 1 && doc.querySelectorAll('.crm-nav a[aria-current]').length === 1
    && doc.querySelector('.site-header + #crm-connect-bar') && doc.documentElement.dataset.theme !== before, jsErrors.join(' | '));
}

// ------------------------------------------------- CMS saves never lose data
{
  const { win, doc } = await loadPage('crm.html');
  const $ = id => doc.getElementById(id);
  const statusText = () => $('status-message').textContent;
  const reply = (status, data) => ({ ok: status < 400, status, json: async () => data, text: async () => '' });
  let live = { projects: [{ slug: 'used', title: 'Used', main_image: 'keep.png' }], blogs: [], testimonials: [] };
  let readStatus = 200, saveStatus = 200, partial = false, puts = [], uploads = 0;
  win.fetch = async (url, options = {}) => {
    if (url === '/api/auth') return reply(200, { authenticated: true });
    if (String(url).startsWith('/api/media')) { uploads++; return reply(201, { url: 'https://x/y.png' }); }
    if (url === '/api/content' && options.method === 'PUT') {
      const sent = JSON.parse(options.body).content;
      puts.push(sent);
      if (saveStatus !== 401) live = sent;
      return reply(saveStatus, saveStatus === 200 ? { content: sent } : { error: `HTTP ${saveStatus}`, ...(partial ? { partial, content: sent } : {}) });
    }
    if (url === '/api/content') return reply(readStatus, structuredClone(live));
    return reply(200, structuredClone(content)); // content.json: must never be used for a save
  };
  const submit = async form => {
    $(form).dispatchEvent(new win.Event('submit', { cancelable: true }));
    await settle(60);
  };
  $('crm-password-input').value = 'test';
  $('crm-login').click();
  await settle(60);
  check('cms: signs in without a reload', win.crmGit.isAuthenticated() && $('crm-login').disabled);

  $('blog-title').value = 'New post';
  $('blog-content').value = '<p>Long text</p>';
  readStatus = 503;
  await submit('blog-form');
  check('cms: no save when live content cannot be loaded', puts.length === 0 && /live content/.test(statusText()), statusText());

  readStatus = 200; saveStatus = 401;
  await submit('blog-form');
  check('cms: expired session re-enables sign-in', !$('crm-login').disabled && !$('crm-password-input').disabled);
  $('crm-password-input').value = 'test';
  $('crm-login').click();
  await settle(60);
  check('cms: signing in again keeps the typed text', $('blog-content').value === '<p>Long text</p>' && $('crm-login').disabled);
  saveStatus = 200;
  await submit('blog-form');
  check('cms: the kept text can then be saved', live.blogs[0]?.slug === 'new-post' && live.projects.length === 1, statusText());

  puts = [];
  $('project-title').value = 'Used';
  Object.defineProperty($('project-main-image'), 'files', { value: [new win.File(['x'], 'a.png', { type: 'image/png' })] });
  await submit('project-form');
  check('cms: adding a used project slug is refused before uploading',
    puts.length === 0 && uploads === 0 && live.projects[0].main_image === 'keep.png' && /already exists/.test(statusText()), statusText());
  $('blog-title').value = 'New post';
  await submit('blog-form');
  check('cms: adding a used blog slug is refused', puts.length === 0 && /already exists/.test(statusText()), statusText());

  $('blog-title').value = 'Half saved';
  saveStatus = 503; partial = true; // saved to Neon, GitHub failed
  await submit('blog-form');
  check('cms: a save that only missed GitHub says so and does not ask to add it again',
    live.blogs[0].slug === 'half-saved' && /^Saved, but GitHub/.test(statusText()) && $('status-message').className.includes('is-error') && $('blog-title').value === '', statusText());
  partial = false;

  const addTestimonial = quote => { $('testimonial-name').value = 'Jo Li'; $('testimonial-quote').value = quote; return submit('testimonial-form'); };
  saveStatus = 503; // saved, but the reply was lost
  await addTestimonial('one');
  saveStatus = 200;
  await submit('testimonial-form');
  check('cms: retrying a testimonial does not add it twice', live.testimonials.length === 1, statusText());
  await addTestimonial('two');
  check('cms: one person can have two testimonials',
    live.testimonials.length === 2 && live.testimonials[0].slug !== live.testimonials[1].slug, statusText());
}

// ------------------------------------------- CMS project editor and images
{
  const { win, doc } = await loadPage('crm-edit-project.html', { url: 'https://cms.test/crm-edit-project.html?slug=p' });
  const reply = (status, data) => ({ ok: status < 400, status, json: async () => data, text: async () => '' });
  let live = { projects: [{ slug: 'p', title: 'P', supportive_images: ['old.png'] }], blogs: [], testimonials: [] };
  let saveStatus = 503, uploads = 0;
  win.fetch = async (url, options = {}) => {
    if (url === '/api/auth') return reply(200, { authenticated: true });
    if (String(url).startsWith('/api/media')) {
      uploads++;
      live.blogs.push({ slug: `other-tab-${uploads}` }); // another tab publishes during the upload
      return reply(201, { url: `https://x/${uploads}.png` });
    }
    if (options.method === 'PUT') { live = JSON.parse(options.body).content; return reply(saveStatus, { content: structuredClone(live), error: 'GitHub failed', partial: saveStatus === 503 }); }
    return reply(200, structuredClone(live));
  };
  win.eval(fs.readFileSync(path.join(ROOT, 'crm-github.js'), 'utf8'));
  win.eval(fs.readFileSync(path.join(ROOT, 'crm-edit-project.js'), 'utf8'));
  await settle(100);
  const input = doc.getElementById('project-supportive-images');
  let files = [new win.File(['x'], 'a.png', { type: 'image/png' })];
  Object.defineProperty(input, 'files', { get: () => files });
  Object.defineProperty(input, 'value', { get: () => '', set: () => { files = []; } });
  const save = async () => {
    doc.getElementById('project-form').dispatchEvent(new win.Event('submit', { cancelable: true }));
    await settle(80);
  };
  await save();
  check('cms edit: a post published during the upload is kept', live.blogs.length === 1, JSON.stringify(live));
  saveStatus = 200;
  await save(); // retry after the failure
  await save(); // a second, later save
  check('cms edit: retry and second save add each image once',
    uploads === 1 && live.projects[0].supportive_images.join() === 'old.png,https://x/1.png', JSON.stringify(live.projects[0]));
  live.projects[0].short_summary = 'Edited on the phone';
  await save();
  check('cms edit: an old project form does not undo a newer edit',
    live.projects[0].short_summary === 'Edited on the phone' && /Nothing was saved/.test(doc.getElementById('status-message').textContent), JSON.stringify(live.projects[0]));
}

// --------------------------------------------- CMS lists, metrics and images
for (const [file, kind, other] of [['crm-projects.html', 'projects', 'blogs'], ['crm-blogs.html', 'blogs', 'projects']]) {
  const { win, doc } = await loadPage(file);
  const entry = slug => ({ slug, title: `Title <${slug}>`, date: '2026-01-01' });
  let live = { projects: [entry('a'), entry('b')], blogs: [entry('c'), entry('d')], testimonials: [] };
  win.fetch = async (url, options = {}) => {
    if (options.method === 'PUT') live = JSON.parse(options.body).content;
    const data = url === '/api/auth' ? { authenticated: true } : options.method === 'PUT' ? { content: live } : live;
    return { ok: true, status: 200, json: async () => structuredClone(data) };
  };
  doc.getElementById('crm-connect-bar')?.remove();
  const list = doc.querySelector('.crm-list');
  list.replaceWith(list.cloneNode(false)); // without the listeners of the first load
  for (const script of ['crm-github.js', 'crm-list.js']) win.eval(fs.readFileSync(path.join(ROOT, script), 'utf8'));
  await settle(60);
  const names = () => [...doc.querySelectorAll('.crm-item h2')].map(h => h.textContent).join();
  const before = names();
  let answer = false;
  win.confirm = () => answer;
  doc.querySelector('.btn-danger').click();
  await settle(60);
  const kept = live[kind].length === 2;
  answer = true;
  doc.querySelector('.btn-danger').click();
  await settle(60);
  check(`cms list: ${file} shows its entries and deletes only the chosen one`, kept && before.split(',').length === 2 && before.includes('<') &&
    live[kind].length === 1 && live[other].length === 2 && names() === before.split(',')[1] && /was deleted/.test(doc.getElementById('status-message').textContent), before + ' | ' + names());
}
{
  const { win, doc } = await loadPage('crm.html');
  win.crmGit.addMetricRow('machines', 12);
  win.crmGit.addMetricRow('no value', '');
  check('cms: metric rows are collected', JSON.stringify(win.crmGit.collectMetrics()) === '{"machines":"12"}' && doc.querySelectorAll('.metric-row').length === 3, JSON.stringify(win.crmGit.collectMetrics()));
  win.fetch = async () => ({ ok: true, status: 201, json: async () => ({ url: 'https://x/y.png' }) });
  Object.defineProperty(doc.getElementById('blog-images'), 'files', { value: [new win.File(['x'], 'my_photo-1.png', { type: 'image/png' })] });
  doc.getElementById('blog-title').value = 'T';
  const text = doc.getElementById('blog-content');
  text.value = 'before after'; text.setSelectionRange(7, 7);
  doc.getElementById('blog-upload-images').click();
  await settle(60);
  check('cms: an image goes in at the cursor', /^before <figure>\n<img src="https:\/\/x\/y\.png" alt="my photo 1"[\s\S]*<\/figure>\nafter$/.test(text.value), text.value);
}

// ------------------------------------ CMS controls are hidden until sign-in
for (const [file, control] of [['crm.html', '.crm-panel.is-active'], ['crm-projects.html', '.crm-list'], ['crm-blogs.html', '.crm-list'], ['crm-edit-project.html', '.crm-form'], ['crm-edit-blog.html', '.crm-form']]) {
  const { win, doc } = await loadPage(file);
  const style = doc.createElement('style');
  style.textContent = fs.readFileSync(path.join(ROOT, 'crm.css'), 'utf8');
  doc.head.append(style);
  doc.querySelector(control).classList.remove('hidden'); // the edit pages show the form after loading an entry
  const shown = () => win.getComputedStyle(doc.querySelector(control)).display !== 'none';
  const signedOut = shown();
  win.fetch = async () => ({ ok: true, status: 200, json: async () => ({ authenticated: true, projects: [], blogs: [] }) });
  doc.getElementById('crm-password-input').value = 'test';
  doc.getElementById('crm-login').click();
  await settle(60);
  check(`cms: ${file} hides its controls until sign-in`, !signedOut && shown());
}

// ------------------------------------------------------- project image zoom
{
  const { win, doc } = await loadPage(`project-${content.projects[0].slug}.html`);
  // jsdom has the element, but not these methods.
  win.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  win.HTMLDialogElement.prototype.close = function () { this.open = false; };
  doc.querySelector('.supportive-img-btn').click();
  const box = doc.querySelector('dialog.lightbox-overlay');
  const opened = box?.open && box.getAttribute('aria-label') === box.querySelector('p').textContent;
  box?.querySelector('.lightbox-close').click();
  check('project: image zoom opens as a dialog and closes', opened && !box.open);
}

// ----------------------------------------------------- tags match whole words
{
  const { win } = await loadPage('404.html');
  const auto = title => win.app.getTags({ title }, 'blog').join();
  check('tags: "can" and "latest" are not topics', auto('What you can learn from the latest standard') === '' && auto('Testing a CAN bus') === 'CAN & J1939,Testing', auto('What you can learn from the latest standard'));
}

// ----------------------------------------------- CMS post open in two tabs
{
  let live = { projects: [], blogs: [{ slug: 'p', title: 'P', date: '2026-01-01', content: 'old' }], testimonials: [] };
  const openTab = async () => {
    const { win, doc } = await loadPage('crm-edit-blog.html', { url: 'https://cms.test/crm-edit-blog.html?slug=p' });
    win.fetch = async (url, options = {}) => {
      if (options.method === 'PUT') live = JSON.parse(options.body).content;
      const data = url === '/api/auth' ? { authenticated: true } : options.method === 'PUT' ? { content: live } : live;
      return { ok: true, status: 200, json: async () => structuredClone(data) };
    };
    for (const file of ['crm-github.js', 'crm-edit-blog.js']) win.eval(fs.readFileSync(path.join(ROOT, file), 'utf8'));
    await settle(80);
    return async (id, value) => {
      doc.getElementById(id).value = value;
      doc.getElementById('blog-form').dispatchEvent(new win.Event('submit', { cancelable: true }));
      await settle(60);
      return doc.getElementById('status-message').textContent;
    };
  };
  const [first, second] = [await openTab(), await openTab()];
  await second('blog-content', 'new');
  const again = await second('blog-content', 'newer');
  check('cms edit: one tab can save twice', live.blogs[0].content === 'newer' && /updated/.test(again), again);
  const refused = await first('blog-title', 'P fixed');
  check('cms edit: an old post form does not undo a newer edit',
    live.blogs[0].content === 'newer' && live.blogs[0].title === 'P' && /Nothing was saved/.test(refused), refused);
}

// ------------------------------------------------ homepage loads content once
{
  const { win, doc } = await loadPage('index.html');
  let requests = 0;
  win.fetch = async () => { requests++; return { ok: true, status: 200, json: async () => structuredClone(content) }; };
  win.eval(fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8'));
  await Promise.all([win.app.loadContent(), win.app.loadContent()]);
  doc.dispatchEvent(new win.Event('DOMContentLoaded'));
  await settle(60);
  check('home: content is requested once per page view', requests === 1, String(requests));
}

// ------------------------------------------- the content API never answers
{
  const { win } = await loadPage('404.html');
  let limit = 0;
  win.AbortSignal.timeout = ms => { limit = ms; const stop = new win.AbortController(); setTimeout(() => stop.abort(), 20); return stop.signal; };
  win.fetch = (url, { signal } = {}) => (url === '/api/content'
    ? new Promise((resolve, reject) => signal?.addEventListener('abort', () => reject(new Error('timeout'))))
    : Promise.resolve({ ok: true, json: async () => structuredClone(content) }));
  win.eval(fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8'));
  const data = await Promise.race([win.app.loadContent(), settle(1000)]);
  check('content: the saved copy is used when the API never answers', limit === 4000 && data?.blogs?.length === content.blogs.length, String(limit));
}

// ----------------------------------------------------- testimonial card text
{
  const { win, doc } = await loadPage('404.html');
  doc.body.innerHTML = '<section id="testimonials" class="hidden"><div id="testimonials-grid"></div></section>';
  win.fetch = async () => ({ ok: true, json: async () => ({ projects: [], testimonials: [{ name: 'A <b>', quote: 'q', company: 'Tom & Co <i>' }] }) });
  win.eval(fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8'));
  doc.dispatchEvent(new win.Event('DOMContentLoaded'));
  await settle(60);
  const card = doc.getElementById('testimonials-grid');
  check('testimonials: "&" shows once and HTML stays text', card.textContent.includes('Tom & Co <i>') && !card.querySelector('i, b'), card.textContent.replace(/\s+/g, ' '));
}

// ----------------------------------------------- blog dates in the Americas
{
  const zone = process.env.TZ;
  process.env.TZ = 'America/New_York';
  const { win } = await loadPage('blogs.html');
  const shown = win.app.formatDate('2026-10-12');
  check('dates: New York shows the published day', shown === 'October 12, 2026', shown);
  if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone;
}

// --------------------------------------------------------- DM1 trace reader
{
  const { win, doc, jsErrors } = await loadPage('j1939-decoder.html');
  const read = lines => { const r = win.dm1Trace.createTraceReader(); lines.forEach(r.line); return r.finish(); };
  const short = found => found.faults.map(f => `${f.source}:${f.spn}/${f.fmi}${f.active ? '' : ' cleared'}`).join(', ');
  const is = (name, lines, want, more = () => true) => {
    const found = read(lines);
    check(`trace: ${name}`, short(found) === want && more(found), JSON.stringify(found));
  };
  // One DM1 (SPN 639, FMI 2) in each layout of the .trc file format.
  const D = '40 FF 7F 02 02 00 FF FF';
  is('version 1.0', [`     1)     17535  18FECA0B  8  ${D}`, '     2)     17540  FFFFFFFF  4  00 00 00 08 -- -- -- -- BUSHEAVY', '    12)     48937      0704  1  RTR'], '11:639/2', f => f.messages === 2 && f.faults[0].first === 17.535);
  is('version 1.1', [';$FILEVERSION=1.1', `     1)     17535.4  Rx     18FECA0B  8  ${D} `, '     2)     17540.3  Warng  FFFFFFFF  4  00 00 00 08  BUSHEAVY '], '11:639/2', f => f.messages === 1);
  is('version 1.2', [';$FILEVERSION=1.2', `     1)     17535.400 1  Rx    18FECA0B 8  ${D}`], '11:639/2');
  is('version 1.3', [';$FILEVERSION=1.3', `     1)     17535.400 1  Tx    18FECA0B -  8    ${D}`], '11:639/2');
  is('version 2.0', [';$FILEVERSION=2.0', ';$COLUMNS=N,O,T,I,d,l,D', `      1     17535.400 DT 18FECA0B Rx 8  ${D}`, '      2     17540.300 ST          Rx    00 00 00 08', '     12     48937.600 RR     0704 Rx 1'], '11:639/2', f => f.messages === 1);
  const V21 = [';$FILEVERSION=2.1', ';$COLUMNS=N,O,T,B,I,d,R,L,D'];
  const row = (id, data, bus = 1, time = 1000) => `      1     ${time}.000 DT ${bus}  ${id} Rx -  8    ${data}`;
  is('version 2.1', [...V21, row('18FECA0B', D), '      2     17540.300 ST 1         - Rx -  4    00 00 00 08'], '11:639/2', f => f.messages === 1);
  is('priority does not matter', [...V21, row('0CFECA0B', D)], '11:639/2');
  is('11-bit messages and other PGNs are ignored', [...V21, row('02CA', D), row('18FECC0B', D)], '', f => f.messages === 2 && f.dm1Count === 0);
  is('repeats are one row, and a missing fault is cleared', [...V21, row('18FECA0B', D), row('18FECA0B', D, 1, 2000), row('18FECA0B', '00 FF 00 00 00 00 FF FF', 1, 3000)],
    '11:639/2 cleared', f => f.faults[0].messages === 2 && f.faults[0].first === 1 && f.faults[0].last === 2);
  is('same fault on two buses stays separate', [...V21, row('18FECA0B', D, 1), row('18FECA0B', D, 2)], '11:639/2, 11:639/2', f => f.manyBuses);
  const cm = (sa, control = '20', target = 'FF') => row(`18EC${target}${sa}`, `${control} 0A 00 02 FF CA FE 00`);
  const p1 = (sa, target = 'FF') => row(`18EB${target}${sa}`, '01 14 F7 BE 00 02 01 64'), p2 = (sa, target = 'FF') => row(`18EB${target}${sa}`, '02 00 03 02 FF FF FF FF');
  is('two controllers send packets at the same time', [...V21, cm('00'), cm('03'), p1('00'), p1('03'), p2('03'), p2('00')], '0:100/3, 0:190/2, 3:100/3, 3:190/2', f => f.incomplete === 0);
  is('a transfer to one receiver works too', [...V21, cm('00', '10', 'F9'), row('18EC00F9', '11 02 01 FF FF CA FE 00'), p1('00', 'F9'), p2('00', 'F9'), row('18EC00F9', '13 0A 00 02 FF CA FE 00')], '0:100/3, 0:190/2', f => f.incomplete === 0);
  is('a missing packet is reported, not guessed', [...V21, cm('00'), p2('00'), cm('00'), p1('00')], '', f => f.incomplete === 2);
  is('an aborted transfer is reported once', [...V21, cm('00', '10', 'F9'), p1('00', 'F9'), row('18EC00F9', 'FF 03 FF FF FF CA FE 00')], '', f => f.incomplete === 1);
  is('packets of another message are ignored', [...V21, row('18ECFF00', '20 0A 00 02 FF CC FE 00'), p1('00'), p2('00')], '', f => f.incomplete === 0 && f.dm1Count === 0 && f.joined.length === 1 && f.joined[0].id === 0x18FECC00);
  is('a short DM1 is reported', [...V21, row('18FECA00', '40 FF')], '', f => f.unreadable === 1);

  const NONE = '00 FF 00 00 00 00 FF FF';
  is('DM2 faults are kept apart from active ones', [...V21, row('18FECB0B', D)], '', f => f.dm2Count === 1 && f.dm1Count === 0 && f.oldFaults.length === 1 && f.oldFaults[0].spn === 639);
  is('a DM2 does not clear an active fault', [...V21, row('18FECA0B', D), row('18FECB0B', NONE, 1, 2000)], '11:639/2');
  is('each active period is its own span', [...V21, row('18FECA0B', D), row('18FECA0B', D, 1, 2000), row('18FECA0B', NONE, 1, 3000), row('18FECA0B', D, 1, 4000)],
    '11:639/2', f => JSON.stringify(f.faults[0].spans) === '[[1,2],[4,4]]');
  is('cycle time and longest gap', [...V21, row('0CF00400', D), row('0CF00400', D, 1, 1100), row('0CF00400', D, 1, 1300)], '',
    f => f.ids.length === 1 && f.ids[0].count === 3 && Math.abs(f.ids[0].longest - 0.2) < 1e-9 && f.start === 1 && f.end === 1.3);
  // An 8-byte frame: 131 bits (29-bit ID) or 111 bits (11-bit ID) with the 3-bit gap, plus at most 29 or 24 stuff bits.
  is('bus load bits', [...V21, row('0CF00400', D), row('0100', D)], '', f => f.load[0].low === 131 + 111 && f.load[0].high === 131 + 29 + 111 + 24);

  const csv = win.dm1Trace.toCsv(read([...V21, row('18FECA0B', D), row('18FECB0B', '00 FF BE 00 02 7F FF FF')])).trim().split('\r\n');
  check('trace: CSV has a heading and both fault types', csv.length === 3 && /^DM1,1,11,"Brakes, system controller",639,.*,1\.000,1\.000,Active$/.test(csv[1]) && /^DM2,.*,190,.*Previously active$/.test(csv[2]), csv.join('\n'));

  // ---------- .dbc and .sym files ----------
  const { parse, find, read: value } = win.canDatabase;
  const hexBytes = text => text.split(' ').map(byte => parseInt(byte, 16));
  const got = (db, id, name, data, extended = true) => { const m = find(db, id, extended); return m ? value(m, name, hexBytes(data)) : 'no message'; };
  const near = (x, y) => typeof x === 'number' && Math.abs(x - y) < 1e-6;
  const dbc = parse(`VERSION ""
BO_ 2364540158 EEC1: 8 X
 SG_ Speed : 24|16@1+ (0.125,0) [0|8031.875] "rpm" X
BO_ 256 Std: 8 X
 SG_ Big : 5|11@0- (1,0) [0|0] "" X
 SG_ Neg : 32|8@1- (0.5,1) [0|0] "" X
 SG_ Real : 32|32@1- (1,0) [0|0] "" X
BO_ 512 Muxed: 8 X
 SG_ Which M : 0|8@1+ (1,0) [0|0] "" X
 SG_ A m0 : 8|8@1+ (1,0) [0|0] "" X
 SG_ B m1 : 8|8@1+ (2,0) [0|0] "" X
 SG_ C m9 : 16|8@1+ (1,0) [0|0] "" X
SIG_VALTYPE_ 256 Real : 1;
SG_MUL_VAL_ 512 C Which 3-5, 7-7;
VAL_ 512 Which 0 "first" 1 "second; still" ;
`);
  check('dbc: J1939 speed from any engine address and priority', near(got(dbc, 0x0CF00400, 'Speed', 'F0 FF 7D 40 38 FF FF FF'), 1800) && near(got(dbc, 0x18F00417, 'Speed', 'F0 FF 7D 40 38 FF FF FF'), 1800));
  check('dbc: not available is left out', got(dbc, 0x0CF00400, 'Speed', 'FF FF FF FF FF FF FF FF') === undefined);
  check('dbc: a short message has no value', got(dbc, 0x0CF00400, 'Speed', 'F0 FF 7D 40') === null);
  check('dbc: Motorola signal', got(dbc, 256, 'Big', '00 08 00 00 00 00 00 00', false) === 1 && got(dbc, 256, 'Big', '3F F8 00 00 00 00 00 00', false) === -1);
  check('dbc: signed value with factor and offset', got(dbc, 256, 'Neg', '00 00 00 00 FE 00 00 00', false) === 0);
  check('dbc: 32-bit float', got(dbc, 256, 'Real', '00 00 00 00 00 00 C0 3F', false) === 1.5);
  check('dbc: 11-bit and 29-bit identifiers stay apart', got(dbc, 256, 'Neg', '00', true) === 'no message');
  check('dbc: multiplexed signals', got(dbc, 512, 'A', '00 07', false) === 7 && got(dbc, 512, 'B', '00 07', false) === null && got(dbc, 512, 'B', '01 07', false) === 14
    && got(dbc, 512, 'C', '04 00 09', false) === 9 && got(dbc, 512, 'C', '06 00 09', false) === null);
  check('dbc: value names', find(dbc, 512, false).signals.get('Which')[0].labels.get(1) === 'second; still');

  // Layout and the Signal3 vector come from cantools (tests/files/sym/jopp-6.0.sym).
  const sym = parse(`FormatVersion=6.0 // Do not edit this line!
Title="Jopp"

{ENUMS}
// foo enum
Enum=Foo(0="foo", 
  1="bar") // barbar

{SIGNALS}
Sig=Signal1 unsigned 11 /u:A /max:255 /d:1 /spn:1234
Sig=Signal2 float /u:V /o:48 /min:16 /max:130 /ln:"hhh"	// bbb
Sig=Signal3 signed 11 -m /min:0 /max:1 /e:Foo
Sig="Oil // temp" unsigned 8 /u:"°C" /f:0.5 /o:-40
Sig=Note string 16

{SENDRECEIVE}
[Message2]
ID=00000022h	// ext
Len=8
Sig=Signal3 2
Sig="Oil // temp" 16
Sig=Note 24

[Symbol3]
ID=033h
Len=8
Mux=Multiplexer1 0,3 0 
Sig=Signal1 3

[Symbol3]
Len=8
Mux=Multiplexer2 0,3 1h 
Sig=Signal2 32
`);
  check('sym: Motorola signal (published vector)', got(sym, 0x22, 'Signal3', '00 08 00 00 00 00 00 00') === 1, String(got(sym, 0x22, 'Signal3', '00 08 00 00 00 00 00 00')));
  const oil = find(sym, 0x22, true);
  check('sym: value names, quoted name, unit, factor and offset', oil.signals.get('Signal3')[0].labels.get(1) === 'bar' && oil.signals.get('Oil // temp')[0].unit === '°C' && value(oil, 'Oil // temp', [0, 0, 200]) === 60);
  check('sym: text signals are skipped and counted', !oil.signals.has('Note') && sym.skipped === 1, String(sym.skipped));
  check('sym: multiplexed blocks', got(sym, 0x33, 'Signal1', '08 00 00 00 00 00 00 00', false) === 1 && got(sym, 0x33, 'Signal1', '09 00 00 00 00 00 00 00', false) === null
    && got(sym, 0x33, 'Signal2', '01 00 00 00 00 00 80 3F', false) === 49);
  const sym5 = parse('FormatVersion=5.0 // Do not edit this line!\nenum Foo(0="foo", 1="bar")\n{SEND}\n[M]\nID=022h-023h\nType=Extended\nDLC=8\nVar=Signal3 signed 2,11 -m /min:0 /max:1 /e:Foo\nVar=Signal2 float 32,32 /u:V /o:48\n');
  check('sym: version 5 and an identifier range', got(sym5, 0x23, 'Signal3', '00 08 00 00 00 00 00 00') === 1 && got(sym5, 0x22, 'Signal2', '00 00 00 00 00 00 80 3F') === 49 && got(sym5, 0x24, 'Signal2', '00') === 'no message');
  check('database: an unknown file gives no messages', parse('hello').messages.length === 0);
  win.TextDecoder = TextDecoder;
  check('database: old Windows text keeps the degree sign', win.canDatabase.decodeText(new Uint8Array([0xB0, 0x43])) === '°C' && win.canDatabase.decodeText(new TextEncoder().encode('°C')) === '°C');

  // Five cards, and one tool open at a time.
  const shownViews = page => [...page.querySelectorAll('[data-view]')].filter(view => !view.hidden).map(view => view.dataset.view).join();
  const go = async hash => { win.location.hash = hash; await settle(30); return shownViews(doc); };
  check('tools: the page starts with five cards', shownViews(doc) === 'tools' && doc.querySelectorAll('.tool-cards a').length === 5 && doc.getElementById('all-tools').hidden);
  for (const link of [...doc.querySelectorAll('.tool-cards a')].map(a => a.getAttribute('href'))) {
    const shown = await go(link);
    check(`tools: ${link} opens alone`, `#${shown}` === link && !doc.getElementById('all-tools').hidden && doc.activeElement.id === shown, shown);
  }
  check('tools: the skip link keeps the open tool', await go('#main') === 'signals');
  check('tools: All tools goes back to the cards', await go('#tools') === 'tools');
  for (const [query, view] of [['?id=18FF0080', 'identifier'], ['?dm1=40FF7F020200FFFF#dm1', 'dm1'], ['?spn=157&fmi=18', 'fault']]) {
    const shared = await loadPage('j1939-decoder.html', { url: 'file://' + path.join(ROOT, 'j1939-decoder.html') + query });
    check(`tools: a shared ${query.slice(0, 4)} link opens its tool`, shownViews(shared.doc) === view, shownViews(shared.doc));
  }

  // The page itself, reading through file streams split at every few bytes.
  const fake = (name, text) => {
    const bytes = new TextEncoder().encode(text);
    return { name, size: bytes.length, arrayBuffer: async () => bytes,
      stream: () => new ReadableStream({ start(c) { for (let i = 0; i < bytes.length; i += 997) c.enqueue(bytes.slice(i, i + 997)); c.close(); } }) };
  };
  const text = id => doc.getElementById(id).textContent;
  const choose = async (id, name, content) => {
    Object.defineProperty(doc.getElementById(id), 'files', { value: [fake(name, content)], configurable: true });
    doc.getElementById(id).dispatchEvent(new win.Event('change'));
    await settle(120);
  };
  const cells = id => [...doc.querySelectorAll(`#${id} tr`)].map(tr => [...tr.cells].map(td => td.textContent).join(' | '));
  const sampleTrace = fs.readFileSync(path.join(ROOT, 'sample-dm1.trc'), 'utf8');
  await choose('trace-file', 'sample-dm1.trc', sampleTrace);
  const rows = cells('trace-faults');
  check('trace page: sample lists every fault', !doc.getElementById('trace-result').hidden && rows.length === 4 && /4 different faults, 2 still active/.test(text('trace-status')), text('trace-status') + JSON.stringify(rows));
  check('trace page: every column has a heading', ['trace-faults', 'old-faults', 'trace-messages'].every(id => { const body = doc.getElementById(id); return body.rows[0].cells.length === body.closest('table').tHead.rows[0].cells.length; }));
  const firsts = [...doc.querySelectorAll('#timeline .timeline-label')].map(p => p.textContent);
  check('trace page: timeline starts with the first fault, and shows it three times', firsts.length === 4 && /^SPN 168/.test(firsts[0]) && doc.querySelectorAll('#timeline li:first-child .timeline-track span').length === 3, firsts.join(' / '));
  check('trace page: DM2 table and messages', cells('old-faults').length === 1 && cells('trace-messages').some(line => /^0CF00400 \| 61444: .* \| 0: Engine #1 \| 300 \| 100\.0 ms \| 100\.0 ms$/.test(line)), JSON.stringify(cells('trace-messages')));
  const marks = [...doc.querySelectorAll('#timeline-axis .time-axis span')];
  check('trace page: time marks sit at their own time', marks.length === 5 && marks[0].textContent === '5 s' && marks.every(mark => !mark.className && Math.abs(parseFloat(mark.style.left) - parseFloat(mark.textContent) / 29.9 * 100) < 0.5), marks.map(mark => mark.outerHTML).join());
  const slow = text('bus-load');
  doc.getElementById('bit-rate').value = '500000';
  doc.getElementById('bit-rate').dispatchEvent(new win.Event('change'));
  check('trace page: bus load follows the bit rate', /^Average bus load: \d+\.\d% to \d+\.\d%/.test(slow) && text('bus-load') !== slow, slow);

  await choose('spn-file', 'names.csv', 'SPN;Name\n168;"Battery; main"\n520192;Vibration motor\n<b>;x');
  check('trace page: own SPN names are used', /^2 SPN names loaded/.test(text('spn-status')) && cells('trace-faults').some(line => line.includes('168: Battery; main')) && win.j1939.spnName(520192) === 'Vibration motor', text('spn-status'));
  await choose('spn-file', 'bad.csv', 'hello');
  check('trace page: a CSV without names gets a clear message', /^No SPN names found/.test(text('spn-status')));

  await choose('signal-trace', 'mine.trc', sampleTrace);
  check('signals: a trace can be chosen here', text('signal-trace-status') === 'mine.trc: 446 CAN messages over 29.9 s.' && /\.dbc or \.sym/.test(text('signal-status')) && /^mine\.trc: 4 different faults/.test(text('trace-status')), text('signal-trace-status'));
  await choose('signal-file', 'sample-signals.dbc', fs.readFileSync(path.join(ROOT, 'sample-signals.dbc'), 'utf8'));
  const options = [...doc.querySelectorAll('#signal-pick option')];
  check('signals: sample database offers its three signals', options.length === 3 && /3 signals can be plotted/.test(text('signal-status')), text('signal-status'));
  doc.getElementById('signal-pick').value = options.find(option => option.textContent === 'EngineSpeed').value;
  doc.getElementById('signal-form').dispatchEvent(new win.Event('submit', { cancelable: true }));
  await settle(150);
  const area = doc.querySelector('.signal-area');
  check('signals: engine speed is plotted', !!area && /Lowest 800 rpm, highest 20\d\d(\.\d+)? rpm, 300 values/.test(text('signal-plots')) && !/NaN|Infinity/.test(area.innerHTML), text('signal-plots') + text('signal-status'));
  area.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Home', cancelable: true }));
  check('signals: arrow keys read values', area.getAttribute('aria-valuetext') === '0.003 s: 800 rpm', area.getAttribute('aria-valuetext'));
  doc.querySelector('.signal-plot button').click();
  check('signals: a plot can be removed', !doc.querySelector('.signal-plot'));
  await choose('signal-file', 'x.dbc', 'hello');
  check('signals: a wrong file gets a clear message', /^No messages found in x\.dbc/.test(text('signal-status')) && doc.getElementById('signal-form').hidden);

  await choose('trace-file', '<b>x</b>.trc', 'hello');
  check('trace page: a wrong file gets a clear message', /No CAN messages found/.test(text('trace-status')) && ['trace-result', 'old-result', 'message-result', 'trace-csv'].every(id => doc.getElementById(id).hidden) && !doc.querySelector('#trace-status b'), text('trace-status'));
  check('trace page: no JS errors', jsErrors.length === 0, jsErrors.join(' | '));
}

// ------------------------------------------------------------ Offline worker
{
  const source = fs.readFileSync(path.join(ROOT, 'offline-worker.js'), 'utf8');
  const SITE = 'https://site.test/';
  // Runs the worker with a small stand-in for the browser's cache and network.
  const start = (net, wait = 30) => {
    const handlers = {}, stores = {};
    const self = { location: { href: `${SITE}offline-worker.js` }, skipWaiting() {}, addEventListener: (type, fn) => { handlers[type] = fn; } };
    const caches = { open: async name => { const store = stores[name] ||= new Map(); return { put: async (key, value) => { store.set(key, value); }, match: async key => store.get(key) && store.get(key).clone() }; } };
    const files = new Function('self', 'caches', 'fetch', `${source.replace('WAIT_MS = 3000', `WAIT_MS = ${wait}`)}\nreturn FILES;`)(self, caches, async request => net.answer(typeof request === 'string' ? SITE + request : request.url));
    const send = async (type, request) => {
      const waits = []; let reply;
      handlers[type]({ request, waitUntil: p => waits.push(p), respondWith: p => { reply = p; } });
      const response = reply && await reply;
      const saved = await Promise.allSettled(waits);
      return { response, saved: saved.every(s => s.status === 'fulfilled') };
    };
    const get = (url, mode = 'no-cors', method = 'GET') => send('fetch', { url, mode, method });
    return { files, stores, get, install: () => send('install') };
  };
  const online = version => async url => new Response(`${version} ${url.replace(SITE, '')}`);
  const offline = async () => { throw new TypeError('offline'); };
  const net = { answer: online('v1') };
  const worker = start(net);

  const html = fs.readFileSync(path.join(ROOT, 'j1939-decoder.html'), 'utf8');
  const needed = [...html.matchAll(/<(?:script src|link rel="(?:stylesheet|icon)"[^>]*? href)="([^":]+)"/g)].map(m => m[1])
    .concat([...fs.readFileSync(path.join(ROOT, 'trace-page.js'), 'utf8').matchAll(/sampleFile\('([^']+)'\)/g)].map(m => m[1]));
  check('offline: every file the page needs is saved', needed.length === 11 && needed.every(file => worker.files.includes(file)) && worker.files.every(file => fs.existsSync(path.join(ROOT, file))), needed.join());

  check('offline: install saves all files', (await worker.install()).saved && worker.stores['j1939-tools'].size === worker.files.length);
  net.answer = offline;
  const body = async (url, mode) => { const { response } = await worker.get(url, mode); return response.text(); };
  check('offline: the page opens, also from a shared link or a clean address', await body(`${SITE}j1939-decoder?id=18FF0080`, 'navigate') === 'v1 j1939-decoder.html');
  check('offline: scripts and samples load', await body(`${SITE}trace-page.js`) === 'v1 trace-page.js' && await body(`${SITE}sample-dm1.trc`) === 'v1 sample-dm1.trc');
  net.answer = () => new Promise(() => {});
  check('offline: a connection that never answers falls back too', await body(`${SITE}styles.css`) === 'v1 styles.css');
  net.answer = online('v2');
  check('offline: the newest version is used and saved when online', await body(`${SITE}j1939-decoder.html`, 'navigate') === 'v2 https://site.test/j1939-decoder.html'.replace(SITE, '')
    && await worker.stores['j1939-tools'].get('app.js').clone().text() === 'v2 app.js');
  net.answer = async url => (url.endsWith('app.js') ? new Response('', { status: 500 }) : new Response('v3'));
  await worker.get(`${SITE}j1939-decoder.html`, 'navigate');
  check('offline: a half-finished update is not saved', await worker.stores['j1939-tools'].get('styles.css').clone().text() === 'v2 styles.css');
  // The page's own part: register for this page only, then save the stylesheet and its Latin fonts once.
  const { dom } = makeDom('j1939-decoder.html');
  const added = []; let scope;
  const css = '/* greek */ @font-face { src: url(https://fonts.gstatic.com/g.woff2) } /* latin */ @font-face { src: url(https://fonts.gstatic.com/a.woff2) } /* latin */ @font-face { src: url(https://fonts.gstatic.com/a.woff2) }';
  Object.defineProperty(dom.window.navigator, 'serviceWorker', { value: { register: async (file, options) => { scope = `${file} ${options.scope}`; }, ready: Promise.resolve() } });
  dom.window.caches = { open: async () => ({ add: async url => { added.push(url); }, match: async () => new Response(css), addAll: async urls => { added.push(...urls); } }) };
  await new Promise(r => { dom.window.addEventListener('load', r); setTimeout(r, 3000); });
  await settle(200);
  check('offline: the page registers for itself only and says it is saved', scope === 'offline-worker.js j1939-decoder' && !dom.window.document.getElementById('offline-ready').hidden, scope);
  check('offline: the page saves its stylesheet and Latin fonts once', added.length === 2 && added[0].startsWith('https://fonts.googleapis.com/css2') && added[1] === 'https://fonts.gstatic.com/a.woff2', added.join());
  check('offline: other requests are left alone', !(await worker.get(`${SITE}api/content`)).response && !(await worker.get(`${SITE}app.js`, 'cors', 'POST')).response);
}

// -------------------------------------------------------- visit counts
{
  const at = async (file, address) => {
    const { dom } = makeDom(file, { url: `https://site.test${address}` });
    dom.window.IntersectionObserver = class { constructor(cb) { dom.window.seen = cb; } observe() {} unobserve() {} };
    await new Promise(r => { dom.window.addEventListener('load', r); setTimeout(r, 3000); });
    await settle(50);
    const paths = () => (dom.window.vaq || []).filter(call => call[0] === 'pageview').map(call => call[1].path).join();
    return { win: dom.window, paths };
  };
  const tool = await at('j1939-decoder.html', '/j1939-decoder?dm1=40FF7F020200FFFF#dm1');
  tool.win.location.hash = '#fault';
  await settle(50);
  check('visits: each decoder tool is counted', tool.paths() === '/j1939-decoder/dm1,/j1939-decoder/fault', tool.paths());
  const clean = tool.win.vaq.find(call => call[0] === 'beforeSend')[1]({ type: 'pageview', url: 'https://site.test/j1939-decoder?dm1=40FF#dm1' });
  check('visits: typed data is never sent', clean.url === 'https://site.test/j1939-decoder' && clean.type === 'pageview', JSON.stringify(clean));
  const home = await at('index.html', '/');
  const target = home.win.document.getElementById('projects');
  home.win.seen([{ target, isIntersecting: true }]);
  home.win.seen([{ target, isIntersecting: false }]);
  await settle(2100);
  check('visits: a section that scrolls past is not counted', home.paths() === '/', home.paths());
  home.win.seen([{ target, isIntersecting: true }]);
  await settle(2100);
  check('visits: a section that is read is counted', home.paths() === '/,/home/projects', home.paths());
  const cms = await at('crm.html', '/crm');
  check('visits: the CMS is not counted and marks the owner’s browser', cms.paths() === '' && cms.win.localStorage.getItem('no-count') === '1');
}

// ----------------------------------------------------------------- 404 page
{
  const { doc, jsErrors } = await loadPage('404.html');
  check('404: renders', /404/.test(doc.body.textContent));
  check('404: home link present', !!doc.querySelector('a[href="index.html"]'));
  check('404: no JS errors', jsErrors.length === 0, jsErrors.join(' | '));
}

console.log(`\nverify-dom: ${pass} passed, ${fail} failed`);
if (failures.length) {
  console.log('FAILURES:');
  for (const f of failures) console.log('  x ' + f);
}
// jsdom rAF timers keep the loop alive; exit explicitly.
process.exit(fail ? 1 : 0);
