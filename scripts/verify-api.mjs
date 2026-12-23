// Offline contract checks for api/subscribe.js. Buttondown fetch is stubbed;
// no network request or live subscriber is created.
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(process.argv[2] || process.cwd());
// Stand-in for Neon: keeps rows in memory. It does not run the SQL itself.
let rows = [], databaseDown = false;
const neonPath = require.resolve('@neondatabase/serverless', { paths: [ROOT] });
require.cache[neonPath] = { id: neonPath, filename: neonPath, loaded: true, exports: { neon: () => async (text, ...values) => {
  if (databaseDown) throw new Error('connection refused');
  const sql = text.join('?');
  if (sql.includes('WITH incoming')) rows = JSON.parse(values[0]);
  return sql.includes('SELECT kind, data') ? rows : [];
} } };
const handler = require(path.join(ROOT, 'api', 'subscribe.js'));
let pass = 0, fail = 0;
const failures = [];
function check(name, ok, detail = '') {
  if (ok) pass++;
  else { fail++; failures.push(`${name}${detail ? ` :: ${detail}` : ''}`); }
}

function makeReq(method, body, ip = '10.0.0.1') {
  return { method, body, headers: { 'x-forwarded-for': ip }, socket: { remoteAddress: ip } };
}
function makeRes() {
  const res = { statusCode: 200, headers: {}, body: null };
  res.setHeader = (key, value) => { res.headers[key] = value; };
  res.end = body => { res.body = body; return res; };
  return res;
}
async function run(method, body, ip) {
  const res = makeRes();
  await handler(makeReq(method, body, ip), res);
  return { status: res.statusCode, data: res.body ? JSON.parse(res.body) : null, headers: res.headers };
}

const originalFetch = globalThis.fetch;
const originalKey = process.env.BUTTONDOWN_API_KEY;
process.env.BUTTONDOWN_API_KEY = 'test-key';
let lastRequest;
globalThis.fetch = async (url, options) => {
  lastRequest = { url, options };
  return { ok: true, status: 201, json: async () => ({ id: 'test-subscriber', type: 'unactivated' }) };
};

try {
  const method = await run('GET', undefined, '10.1.0.1');
  check('GET -> 405 and Allow: POST', method.status === 405 && method.headers.Allow === 'POST');

  for (const [n, email] of ['', 'not-an-email', 'a@b', 'a b@c.com', `${'x'.repeat(260)}@example.com`].entries()) {
    const result = await run('POST', { email }, `10.1.1.${n + 1}`);
    check(`invalid email #${n + 1} -> 400`, result.status === 400);
  }

  const bot = await run('POST', { email: 'bot@example.com', company: 'bot' }, '10.1.2.1');
  check('honeypot -> ignored without provider request', bot.status === 200 && bot.data.status === 'ignored');

  const added = await run('POST', { email: '  Person@Example.com ', name: 'Person' }, '10.1.3.1');
  const sent = JSON.parse(lastRequest.options.body);
  check('valid address -> 200', added.status === 200);
  check('reports confirmation required for double opt-in', added.data.status === 'confirmation_required');
  check('uses Buttondown subscriber API', lastRequest.url === 'https://api.buttondown.com/v1/subscribers');
  check('normalizes email and enables safe collision handling', sent.email_address === 'person@example.com' &&
    lastRequest.options.headers['X-Buttondown-Collision-Behavior'] === 'add');
  check('passes name and visitor IP', sent.notes === 'Name: Person' && sent.ip_address === '10.1.3.1');

  globalThis.fetch = async () => ({ ok: false, status: 422, json: async () => ({ detail: 'invalid subscriber' }) });
  const rejected = await run('POST', { email: 'blocked@example.com' }, '10.1.4.1');
  check('provider validation error -> 400 without exposing details', rejected.status === 400 &&
    !JSON.stringify(rejected.data).includes('invalid subscriber'));

  globalThis.fetch = async () => ({ ok: false, status: 401, json: async () => ({ detail: 'secret details' }) });
  const unavailable = await run('POST', { email: 'api@example.com' }, '10.1.5.1');
  check('provider auth error -> generic 503', unavailable.status === 503 &&
    !JSON.stringify(unavailable.data).includes('secret details'));

  delete process.env.BUTTONDOWN_API_KEY;
  const unconfigured = await run('POST', { email: 'unset@example.com' }, '10.1.6.1');
  check('missing key -> 503 so the form can fall back', unconfigured.status === 503);
  process.env.BUTTONDOWN_API_KEY = 'test-key';

  const statuses = [];
  globalThis.fetch = async () => ({ ok: true, status: 201, json: async () => ({ id: 'test-subscriber', type: 'regular' }) });
  for (let i = 0; i < 6; i++) {
    const result = await run('POST', { email: `rl${i}@example.com` }, '10.1.7.7');
    statuses.push(result.status);
  }
  check('rate limit allows five requests then returns 429',
    statuses.slice(0, 5).every(status => status === 200) && statuses[5] === 429, statuses.join(','));

  const { normalizeContent } = require(path.join(ROOT, 'lib', 'neon-content.js'));
  const normalized = normalizeContent({
    projects: [{ slug: 'test-project', title: 'Test Project' }],
    blogs: [{ slug: 'test-blog', title: 'Test Blog' }],
    testimonials: [{ name: 'Jane Doe', quote: 'A useful test.' }],
  });
  check('Neon content validation accepts projects and blogs',
    normalized.projects[0].slug === 'test-project' && normalized.blogs[0].slug === 'test-blog');
  check('Neon content validation assigns testimonial slug',
    !!normalized.testimonials[0].slug && normalized.testimonials[0].data.slug === normalized.testimonials[0].slug);
  const sameName = normalizeContent({ projects: [], blogs: [], testimonials: [
    { name: 'Jane Doe', quote: '1' }, { name: 'Jane Doe', quote: '2' }, { name: '李', quote: '3' }] });
  check('testimonials with the same or a non-Latin name get unique slugs',
    new Set(sameName.testimonials.map(item => item.slug)).size === 3);
  let duplicateError = '';
  try { normalizeContent({ projects: [{ slug: 'a' }, { slug: 'a' }], blogs: [], testimonials: [] }); }
  catch (error) { duplicateError = error.message; }
  // Must match the 400 pattern in api/content.js, or the CMS hides the reason.
  check('duplicate slugs are rejected with a clear message', /Invalid .* slug/.test(duplicateError), duplicateError);
  let sharedError = '';
  try { normalizeContent({ projects: [{ slug: 'can-logger' }], blogs: [{ slug: 'can-logger' }], testimonials: [] }); }
  catch (error) { sharedError = error.message; }
  check('a project and a post cannot share a slug', /Invalid .* slug/.test(sharedError), sharedError);
  let invalidSlugRejected = false;
  try {
    normalizeContent({ projects: [{ slug: '../bad', title: 'Bad' }], blogs: [], testimonials: [] });
  } catch { invalidSlugRejected = true; }
  check('Neon content validation rejects unsafe slugs', invalidSlugRejected);

  const contentApi = require(path.join(ROOT, 'api', 'content.js'));
  const mediaApi = require(path.join(ROOT, 'api', 'media.js'));
  async function runApi(handler, method, body, headers = {}) {
    const response = makeRes();
    await handler({ method, body, headers, url: '/api/test' }, response);
    return { status: response.statusCode, data: response.body ? JSON.parse(response.body) : null };
  }
  const contentDenied = await runApi(contentApi, 'PUT', { content: { projects: [], blogs: [], testimonials: [] } });
  const mediaDenied = await runApi(mediaApi, 'POST', null, { 'content-type': 'image/png' });
  check('Neon content writes require CMS authentication', contentDenied.status === 401);
  check('Blob uploads require CMS authentication', mediaDenied.status === 401);

  // CMS sign-in: only a correct password gives a session, and only a genuine,
  // unexpired cookie is accepted.
  process.env.CMS_ADMIN_PASSWORD = 'test-password';
  process.env.CMS_SESSION_SECRET = 'test-secret';
  const authApi = require(path.join(ROOT, 'api', 'auth.js'));
  const { isCmsAdmin } = require(path.join(ROOT, 'lib', 'cms-auth.js'));
  const { createHmac } = await import('node:crypto');
  const signIn = async (password, ip) => {
    const res = makeRes();
    await authApi(makeReq('POST', { action: 'login', password }, ip), res);
    return res;
  };
  const accepts = cookie => isCmsAdmin({ headers: { cookie } });
  const session = (secret, expiresIn) => {
    const payload = Buffer.from(JSON.stringify({ sub: 'cms-admin', exp: Math.floor(Date.now() / 1000) + expiresIn })).toString('base64url');
    return `portfolio_cms_session=${payload}.${createHmac('sha256', secret).update(payload).digest('base64url')}`;
  };
  const wrong = await signIn('wrong', '10.2.0.1');
  check('CMS: wrong password -> 401 and no cookie', wrong.statusCode === 401 && !wrong.headers['Set-Cookie']);
  const right = await signIn('test-password', '10.2.0.2');
  const setCookie = String(right.headers['Set-Cookie']);
  check('CMS: session cookie is HttpOnly, Secure and SameSite=Strict',
    right.statusCode === 200 && ['HttpOnly', 'Secure', 'SameSite=Strict'].every(flag => setCookie.includes(flag)), setCookie);
  check('CMS: issued cookie is accepted', await accepts(setCookie.split(';')[0]));
  check('CMS: expired cookie is refused', await accepts(session('test-secret', 60)) && !await accepts(session('test-secret', -1)));
  check('CMS: cookie signed with another secret is refused', !await accepts(session('other-secret', 60)));
  check('CMS: changed cookie payload is refused',
    !await accepts(`${session('test-secret', 9999).split('.')[0]}.${setCookie.split(';')[0].split('.')[1]}`));
  delete process.env.CMS_SESSION_SECRET;
  check('CMS: no secret configured -> every cookie refused', !await accepts(session('', 60)));
  const tries = [];
  process.env.CMS_SESSION_SECRET = 'test-secret';
  for (let i = 0; i < 9; i++) tries.push((await signIn('wrong', '10.2.0.3')).statusCode);
  check('CMS: ninth sign-in attempt -> 429', tries[7] === 401 && tries[8] === 429, tries.join(','));

  // Image upload through the real @vercel/blob package, network stubbed.
  process.env.BLOB_READ_WRITE_TOKEN = 'vercel_blob_rw_teststore_secret';
  const blobCalls = [];
  globalThis.fetch = async (url, options = {}) => {
    blobCalls.push(`${options.method} ${url}`);
    const pathname = new URL(url).searchParams.get('pathname');
    return new Response(JSON.stringify(pathname
      ? { url: `https://teststore.public.blob.vercel-storage.com/${pathname}`, downloadUrl: 'x', pathname, contentType: 'image/png', contentDisposition: 'inline', etag: 'e' }
      : {}), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const cookie = session('test-secret', 60);
  const upload = makeRes();
  await mediaApi({ method: 'POST', url: '/api/media?slug=my-post', headers: { cookie, 'content-type': 'image/png' },
    async *[Symbol.asyncIterator]() { yield Buffer.from('png'); } }, upload);
  const uploadedUrl = JSON.parse(upload.body).url || '';
  check('Blob: image upload returns its public URL',
    upload.statusCode === 201 && /\/portfolio\/my-post\/[0-9a-f-]+\.png$/.test(uploadedUrl), upload.body);
  check('Blob: exactly one upload request is sent', blobCalls.length === 1, blobCalls.join());
  const big = makeRes();
  await mediaApi({ method: 'POST', url: '/api/media?slug=my-post', headers: { cookie, 'content-type': 'image/png' },
    async *[Symbol.asyncIterator]() { yield Buffer.alloc(4 * 1024 * 1024 + 1); } }, big);
  check('Blob: image over 4 MB -> 413 and not sent', big.statusCode === 413 && /4 MB/.test(big.body) && blobCalls.length === 1, big.body);

  // Saving content: database first, then the GitHub snapshot that rebuilds the site.
  process.env.DATABASE_URL = 'postgres://test';
  process.env.GITHUB_TOKEN = 'test-token';
  let githubStatus = 200, commits = [];
  globalThis.fetch = async (url, options = {}) => {
    if (options.method === 'PUT') commits.push(JSON.parse(options.body));
    return { ok: githubStatus < 400, status: githubStatus, json: async () => ({ sha: 'old-sha', content: { sha: 'new-sha' }, commit: { sha: 'c1' } }) };
  };
  const save = blogs => runApi(contentApi, 'PUT', { content: { projects: [], blogs, testimonials: [] }, message: 'CMS: test' }, { cookie });
  const titles = () => rows.map(row => row.data.title).join();
  const saved = await save([{ slug: 'a', title: 'A' }, { slug: 'b', title: 'B' }]);
  const committed = JSON.parse(Buffer.from(commits[0]?.content || 'e30=', 'base64').toString());
  check('save: reaches the database and the same content goes to GitHub', saved.status === 200 && titles() === 'A,B' &&
    commits[0].sha === 'old-sha' && commits[0].message === 'CMS: test' && JSON.stringify(committed) === JSON.stringify(saved.data.content) && committed.blogs.length === 2, JSON.stringify(saved));
  commits = [];
  const bad = await save([{ slug: '../bad' }]);
  check('save: a bad entry -> 400, nothing is stored', bad.status === 400 && /slug/.test(bad.data.error) && titles() === 'A,B' && !commits.length, JSON.stringify(bad));
  const missing = await runApi(contentApi, 'PUT', { content: { projects: [], blogs: [] } }, { cookie });
  check('save: a missing list -> 400, so it cannot delete everything', missing.status === 400 && titles() === 'A,B', JSON.stringify(missing));
  githubStatus = 401;
  const half = await save([{ slug: 'a', title: 'A2' }]);
  check('save: GitHub fails -> 503 marked partial, with the stored content',
    half.status === 503 && half.data.partial === true && half.data.content.blogs[0].title === 'A2' && titles() === 'A2', JSON.stringify(half));
  githubStatus = 200; databaseDown = true;
  const down = await save([{ slug: 'x', title: 'X' }]);
  check('save: the database fails -> 503, not partial, and GitHub is left alone',
    down.status === 503 && !down.data.partial && !commits.length && !JSON.stringify(down.data).includes('refused'), JSON.stringify(down));
  databaseDown = false;

  // Raw request streams, as sent when the platform has not parsed the body.
  const streamed = async (handler, text, headers = {}) => {
    const res = makeRes();
    await handler({ method: 'POST', headers: { 'x-forwarded-for': '10.2.0.9', ...headers }, async *[Symbol.asyncIterator]() { yield Buffer.from(text); } }, res);
    return res;
  };
  check('auth reads a streamed JSON body', (await streamed(authApi, '{"action":"login","password":"test-password"}')).statusCode === 200);
  check('auth refuses an oversized body', (await streamed(authApi, JSON.stringify({ action: 'login', password: 'x'.repeat(5000) }))).statusCode === 400);
  globalThis.fetch = async (url, options) => { lastRequest = { url, options }; return { ok: true, status: 201, json: async () => ({ id: 'x', type: 'regular' }) }; };
  const form = await streamed(handler, 'email=form%40example.com&name=Form');
  check('newsletter reads a streamed url-encoded form',
    form.statusCode === 200 && JSON.parse(lastRequest.options.body).email_address === 'form@example.com', form.body);
} finally {
  globalThis.fetch = originalFetch;
  if (originalKey === undefined) delete process.env.BUTTONDOWN_API_KEY;
  else process.env.BUTTONDOWN_API_KEY = originalKey;
}

console.log(`\nverify-api: ${pass} passed, ${fail} failed`);
if (failures.length) {
  console.log('FAILURES:');
  for (const failure of failures) console.log('  x ' + failure);
}
process.exit(fail ? 1 : 0);
