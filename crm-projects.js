// crm-projects.js - list / delete / link to edit
(function () {
  'use strict';

  function init() {
    const list = document.getElementById('project-list');
    const status = document.getElementById('status-message');
    if (!list) return;

    load();

    // Event delegation - no inline onclick, so no XSS via slug.
    list.addEventListener('click', async (event) => {
      const target = event.target;
      if (target.matches('.edit-btn')) {
        const slug = target.dataset.slug;
        window.location.href = `crm-edit-project.html?slug=${encodeURIComponent(slug)}`;
      } else if (target.matches('.delete-btn')) {
        const slug = target.dataset.slug;
        if (!slug) return;
        if (!confirm(`Delete project "${slug}"? This cannot be undone.`)) return;
        try {
          window.crmGit.showMessage(status, 'Deleting project...', 'is-busy');
          const { content, sha } = await window.crmGit.loadContent();
          content.projects = (content.projects || []).filter(p => p.slug !== slug);
          const saved = await window.crmGit.saveContent(content, sha, `CMS: Delete project - ${slug}`);
          window.crmGit.showSaved(status, saved, 'Project deleted successfully!');
          load();
        } catch (error) {
          window.crmGit.showMessage(status, `Error deleting project: ${error.message}`, 'is-error');
        }
      }
    });
  }

  async function load() {
    const list = document.getElementById('project-list');
    const status = document.getElementById('status-message');
    const esc = window.crmGit.esc;
    try {
      const { content } = await window.crmGit.loadContent();
      const projects = content.projects || [];
      if (projects.length === 0) {
        list.innerHTML = '<p class="text-gray-400">No projects yet. Use "Add content" to write the first one.</p>';
        return;
      }
      list.innerHTML = projects.map(p => `
        <div class="crm-item">
          <div>
            <h2>${esc(p.title)}</h2>
            <p>${esc(p.slug)}</p>
          </div>
          <div class="crm-actions">
            <button data-slug="${esc(p.slug)}" class="edit-btn btn-outline btn-outline-sm" aria-label="Edit ${esc(p.title)}">Edit</button>
            <button data-slug="${esc(p.slug)}" class="delete-btn btn-outline btn-outline-sm btn-danger" aria-label="Delete ${esc(p.title)}">Delete</button>
          </div>
        </div>
      `).join('');
    } catch (error) {
      window.crmGit.showMessage(status, `Error loading projects: ${error.message}`, 'is-error');
      console.error(error);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
