// Shared CMS helpers. Private GitHub credentials and session signing stay on
// the server; the browser only receives a short-lived HttpOnly session cookie.
(function () {
  'use strict';

  const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
  let authenticated = false;
  let sessionReady = false;
  const isAuthenticated = () => sessionReady && authenticated;

  // Every sign-in change goes through here so the sign-in bar always matches it.
  function setAuthenticated(value) {
    authenticated = value;
    sessionReady = true;
    document.body.classList.toggle('is-signed-in', value); // crm.css hides the editing controls without it
    window.dispatchEvent(new CustomEvent('crm:session-ready'));
  }

  async function checkSession() {
    let signedIn = false;
    try {
      const response = await fetch('/api/auth', { cache: 'no-store' });
      const result = await response.json();
      signedIn = Boolean(response.ok && result.authenticated);
    } catch { /* treated as signed out */ }
    setAuthenticated(signedIn);
  }

  async function login(password) {
    const response = await fetch('/api/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'login', password }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || `Sign-in failed (${response.status}).`);
    setAuthenticated(true);
    return result;
  }

  async function logout() {
    const response = await fetch('/api/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'logout' }),
    });
    if (!response.ok) throw new Error('Could not end the CMS session.');
    setAuthenticated(false);
  }

  async function loadContent() {
    // Live data only. A save replaces everything in the database, so falling back
    // to the older content.json here would delete entries it does not contain.
    const response = await fetch('/api/content', { cache: 'no-store' });
    if (!response.ok) throw new Error('Could not load the live content. Nothing was changed. Try again in a minute.');
    return { content: await response.json() };
  }

  async function saveContent(content, message) {
    if (!isAuthenticated()) throw new Error('Sign in to the CMS to publish changes.');
    const response = await fetch('/api/content', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content, message }),
    });
    const result = await response.json().catch(() => ({}));
    if (response.status === 401) setAuthenticated(false);
    // The database has the change and only the GitHub step failed. A retry from an
    // "Add" form would be refused, because the entry already exists.
    if (result.partial) {
      return { content: result.content, warning: 'Saved, but GitHub could not be updated, so the site was not rebuilt. Check GITHUB_TOKEN in Vercel, then open any entry in its edit page and save it again.' };
    }
    if (!response.ok) throw new Error(result.error || `Content save failed (${response.status}).`);
    return { content: result.content, snapshot: result.snapshot };
  }

  async function uploadMedia(file, slug) {
    if (!file || file.size > MAX_IMAGE_BYTES) throw new Error('Choose an image no larger than 4 MB.');
    const response = await fetch(`/api/media?slug=${encodeURIComponent(slug)}`, {
      method: 'POST', headers: { 'Content-Type': file.type }, body: file,
    });
    const result = await response.json().catch(() => ({}));
    if (response.status === 401) setAuthenticated(false);
    if (!response.ok) throw new Error(result.error || `Image upload failed (${response.status}).`);
    return result;
  }

  function showMessage(el, message, state) {
    if (!el) return;
    el.textContent = message;
    el.className = `crm-message ${state}`;
    el.style.display = 'block';
  }

  function showSaved(el, saved, message) {
    showMessage(el, saved.warning || message, saved.warning ? 'is-error' : 'is-ok');
  }

  function esc(value) {
    if (value === null || value === undefined) return '';
    return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // ---------- Metric rows, on the add and edit project forms ----------

  function addMetricRow(key, val) {
    const row = document.createElement('div');
    row.className = 'metric-row';
    const input = (label, placeholder, value) => {
      const element = document.createElement('input');
      element.type = 'text';
      element.className = 'field-input';
      element.placeholder = placeholder;
      element.value = value == null ? '' : String(value);
      element.setAttribute('aria-label', label);
      return element;
    };
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = 'Remove';
    remove.className = 'btn-outline btn-outline-sm';
    remove.setAttribute('aria-label', 'Remove this metric');
    remove.addEventListener('click', () => row.remove());
    row.append(input('Metric key', 'status', key), input('Metric value', 'Completed', val), remove);
    document.getElementById('project-metrics-rows').append(row);
  }

  // Returns null when no row is filled in.
  function collectMetrics() {
    const metrics = {};
    document.querySelectorAll('#project-metrics-rows .metric-row').forEach(row => {
      const [key, val] = [...row.querySelectorAll('input')].map(input => input.value.trim());
      if (key && val) metrics[key] = val;
    });
    return Object.keys(metrics).length ? metrics : null;
  }

  // ---------- Images in a blog post, on the add and edit forms ----------

  function initImageInsert(getSlug) {
    const input = document.getElementById('blog-images');
    const button = document.getElementById('blog-upload-images');
    const status = document.getElementById('status-message');
    if (!input || !button) return;
    button.addEventListener('click', async () => {
      const files = Array.from(input.files || []);
      if (!files.length) { showMessage(status, 'Choose one or more images first.', 'is-error'); return; }
      const slug = getSlug();
      if (!slug) { showMessage(status, 'Enter a blog title before uploading images.', 'is-error'); return; }
      const label = button.textContent;
      button.disabled = true;
      button.textContent = 'Uploading...';
      try {
        const textarea = document.getElementById('blog-content');
        const start = textarea.selectionStart, end = textarea.selectionEnd;
        let html = '';
        for (const file of files) {
          const { url } = await uploadMedia(file, slug);
          const alt = esc(file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' '));
          html += `<figure>\n<img src="${esc(url)}" alt="${alt}" loading="lazy" class="w-full rounded-xl border border-gray-700">\n<figcaption class="text-sm text-gray-400 mt-2">${alt}</figcaption>\n</figure>\n`;
        }
        textarea.value = textarea.value.slice(0, start) + html + textarea.value.slice(end);
        textarea.focus();
        showMessage(status, 'Images uploaded to Vercel Blob and inserted. Review alt text before saving.', 'is-ok');
        input.value = '';
      } catch (error) {
        showMessage(status, `Image upload failed: ${error.message}`, 'is-error');
      } finally {
        button.disabled = false;
        button.textContent = label;
      }
    });
  }

  function mountConnectBar() {
    if (document.getElementById('crm-connect-bar')) return;
    const bar = document.createElement('div');
    bar.id = 'crm-connect-bar';
    bar.innerHTML = `
      <div class="crm-signin">
        <label for="crm-password-input" class="crm-signin-label">
          CMS administrator sign-in
          <span>Your password is checked by the server. GitHub credentials never enter this page.</span>
        </label>
        <input id="crm-password-input" type="password" autocomplete="current-password" spellcheck="false"
               placeholder="CMS password" class="field-input">
        <button id="crm-login" type="button" class="btn-primary">Sign in</button>
        <button id="crm-logout" type="button" class="btn-outline">Sign out</button>
        <span id="crm-auth-status" role="status">Checking sign-in…</span>
      </div>
      <p>The signed session cookie is HttpOnly and expires after 1 hour.</p>`;
    document.querySelector('.site-header').after(bar);
    const input = bar.querySelector('#crm-password-input');
    const status = bar.querySelector('#crm-auth-status');
    const loginButton = bar.querySelector('#crm-login');
    const logoutButton = bar.querySelector('#crm-logout');

    function refreshStatus() {
      if (!sessionReady) { status.textContent = 'Checking sign-in…'; return; }
      status.textContent = authenticated ? 'Signed in. Session lasts up to 1 hour.' : 'Not signed in. Sign in to see and change content.';
      status.className = authenticated ? 'is-ok' : '';
      loginButton.disabled = authenticated;
      input.disabled = authenticated;
      input.value = '';
      input.placeholder = authenticated ? 'Signed in' : 'CMS password';
    }
    window.addEventListener('crm:session-ready', refreshStatus);
    loginButton.addEventListener('click', async () => {
      if (!input.value) { status.textContent = 'Enter your CMS password.'; return; }
      loginButton.disabled = true; status.textContent = 'Signing in…';
      try { await login(input.value); } // no reload: it would clear unsaved form text
      catch (error) { status.textContent = error.message; loginButton.disabled = false; input.focus(); }
    });
    logoutButton.addEventListener('click', async () => {
      logoutButton.disabled = true; status.textContent = 'Signing out…';
      try { await logout(); window.location.reload(); }
      catch (error) { status.textContent = error.message; logoutButton.disabled = false; }
    });
    input.addEventListener('keydown', event => { if (event.key === 'Enter') loginButton.click(); });
    refreshStatus();
  }

  window.crmGit = {
    loadContent, saveContent, uploadMedia,
    showMessage, showSaved, esc, isAuthenticated,
    addMetricRow, collectMetrics, initImageInsert,
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountConnectBar);
  else mountConnectBar();
  checkSession();
})();
