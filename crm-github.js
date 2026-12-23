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
    return { content: await response.json(), sha: null };
  }

  async function saveContent(content, _sha, message) {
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
      status.textContent = authenticated ? 'Signed in. Session lasts up to 1 hour.' : 'Not signed in.';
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
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountConnectBar);
  else mountConnectBar();
  checkSession();
})();
