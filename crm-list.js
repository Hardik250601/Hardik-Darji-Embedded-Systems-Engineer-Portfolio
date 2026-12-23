// crm-list.js - list / delete / link to edit, for crm-projects.html and crm-blogs.html.
// data-kind on .crm-list says which entries the page shows.
(function () {
  'use strict';

  const list = document.querySelector('.crm-list');
  const status = document.getElementById('status-message');
  const { esc, showMessage, showSaved, loadContent, saveContent } = window.crmGit;
  const kind = list.dataset.kind;
  const [name, editPage, detail] = {
    projects: ['project', 'crm-edit-project.html', 'slug'],
    blogs: ['blog post', 'crm-edit-blog.html', 'date'],
  }[kind];

  async function load() {
    try {
      const { content } = await loadContent();
      const entries = content[kind] || [];
      list.innerHTML = entries.map(entry => `
        <div class="crm-item">
          <div>
            <h2>${esc(entry.title)}</h2>
            <p>${esc(entry[detail])}</p>
          </div>
          <div class="crm-actions">
            <button data-slug="${esc(entry.slug)}" class="edit-btn btn-outline btn-outline-sm" aria-label="Edit ${esc(entry.title)}">Edit</button>
            <button data-slug="${esc(entry.slug)}" class="btn-outline btn-outline-sm btn-danger" aria-label="Delete ${esc(entry.title)}">Delete</button>
          </div>
        </div>
      `).join('') || `<p class="text-gray-400">No ${name}s yet. Use "Add content" to write the first one.</p>`;
    } catch (error) {
      showMessage(status, `Error loading ${name}s: ${error.message}`, 'is-error');
    }
  }

  // One listener on the list, no inline onclick, so a slug can never run as code.
  list.addEventListener('click', async ({ target }) => {
    const { slug } = target.dataset;
    if (!slug) return;
    if (target.matches('.edit-btn')) { window.location.href = `${editPage}?slug=${encodeURIComponent(slug)}`; return; }
    if (!confirm(`Delete ${name} "${slug}"? This cannot be undone.`)) return;
    try {
      showMessage(status, `Deleting ${name}...`, 'is-busy');
      const { content } = await loadContent();
      content[kind] = (content[kind] || []).filter(entry => entry.slug !== slug);
      const saved = await saveContent(content, `CMS: Delete ${name} - ${slug}`);
      showSaved(status, saved, `The ${name} was deleted.`);
      load();
    } catch (error) {
      showMessage(status, `Error deleting ${name}: ${error.message}`, 'is-error');
    }
  });

  load();
})();
