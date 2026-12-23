// crm-blogs.js - list / delete / link to edit
(function () {
  'use strict';

  function init() {
    const list = document.getElementById('blog-list');
    const status = document.getElementById('status-message');
    if (!list) return;

    load();

    list.addEventListener('click', async (event) => {
      const target = event.target;
      if (target.matches('.edit-btn')) {
        const slug = target.dataset.slug;
        window.location.href = `crm-edit-blog.html?slug=${encodeURIComponent(slug)}`;
      } else if (target.matches('.delete-btn')) {
        const slug = target.dataset.slug;
        if (!slug) return;
        if (!confirm(`Delete blog post "${slug}"?`)) return;
        try {
          window.crmGit.showMessage(status, 'Deleting blog post...', 'is-busy');
          const { content, sha } = await window.crmGit.loadContent();
          content.blogs = (content.blogs || []).filter(b => b.slug !== slug);
          const saved = await window.crmGit.saveContent(content, sha, `CMS: Delete blog - ${slug}`);
          window.crmGit.showSaved(status, saved, 'Blog post deleted successfully!');
          load();
        } catch (error) {
          window.crmGit.showMessage(status, `Error deleting blog post: ${error.message}`, 'is-error');
        }
      }
    });
  }

  async function load() {
    const list = document.getElementById('blog-list');
    const status = document.getElementById('status-message');
    const esc = window.crmGit.esc;
    try {
      const { content } = await window.crmGit.loadContent();
      const blogs = content.blogs || [];
      if (blogs.length === 0) {
        list.innerHTML = '<p class="text-gray-400">No blog posts yet. Use "Add content" to write the first one.</p>';
        return;
      }
      list.innerHTML = blogs.map(b => `
        <div class="crm-item">
          <div>
            <h2>${esc(b.title)}</h2>
            <p>${esc(b.date || '')}</p>
          </div>
          <div class="crm-actions">
            <button data-slug="${esc(b.slug)}" class="edit-btn btn-outline btn-outline-sm" aria-label="Edit ${esc(b.title)}">Edit</button>
            <button data-slug="${esc(b.slug)}" class="delete-btn btn-outline btn-outline-sm btn-danger" aria-label="Delete ${esc(b.title)}">Delete</button>
          </div>
        </div>
      `).join('');
    } catch (error) {
      window.crmGit.showMessage(status, `Error loading blogs: ${error.message}`, 'is-error');
      console.error(error);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
