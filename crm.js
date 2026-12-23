// crm.js - unified "add content" handlers for crm.html.
//
// CMS forms save through the authenticated server API. GitHub credentials stay
// in Vercel environment variables and never enter this browser script.

(function () {
  'use strict';

  // ---------- Helpers ----------

  function slugify(value) {
    return String(value || '')
      .toLowerCase()
      .trim()
      .replace(/[^\w\s-]+/g, '')
      .replace(/[\s_]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '');
  }

  function splitLines(value) {
    return String(value || '')
      .split('\n')
      .map(line => line.trim())
      .filter(Boolean);
  }

  function splitList(value) {
    return String(value || '')
      .split(',')
      .map(item => item.trim())
      .filter(Boolean);
  }

  function value(id) {
    const el = document.getElementById(id);
    return el ? el.value.trim() : '';
  }

  function fileList(id) {
    const el = document.getElementById(id);
    return el && el.files ? el.files : [];
  }

  function todayISO() {
    const now = new Date();
    const pad = n => String(n).padStart(2, '0');
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  }

  // ---------- Tabs ----------

  function initTabs() {
    const tabs = [
      { button: document.getElementById('tab-project'), panel: document.getElementById('panel-project') },
      { button: document.getElementById('tab-blog'), panel: document.getElementById('panel-blog') },
      { button: document.getElementById('tab-testimonial'), panel: document.getElementById('panel-testimonial') }
    ].filter(t => t.button && t.panel);

    tabs.forEach(tab => {
      tab.button.addEventListener('click', () => {
        tabs.forEach(other => {
          const active = other === tab;
          other.button.classList.toggle('is-active', active);
          other.button.setAttribute('aria-selected', String(active));
          other.panel.classList.toggle('is-active', active);
        });
      });
    });
  }

  // ---------- Character counters ----------

  function initCharCounters() {
    const pairs = [
      ['project-title', 'title-count'],
      ['project-short-summary', 'summary-count'],
      ['project-description', 'desc-count'],
      ['blog-title', 'blog-title-count'],
      ['testimonial-quote', 'quote-count'],
      ['blog-short-summary', 'blog-summary-count'],
      ['blog-content', 'blog-content-count']
    ];

    pairs.forEach(([inputId, countId]) => {
      const input = document.getElementById(inputId);
      const count = document.getElementById(countId);
      if (!input || !count) return;
      const max = parseInt(input.getAttribute('maxlength'), 10) || 0;

      const update = () => {
        const length = input.value.length;
        count.textContent = max ? `(${length}/${max} chars)` : `(${length} chars)`;
        count.classList.toggle('is-warning', max > 0 && length > max * 0.9);
      };

      input.addEventListener('input', update);
      update();
    });
  }

  // ---------- Slug preview ----------

  function initSlugPreview(titleId, slugId, previewId) {
    const title = document.getElementById(titleId);
    const slug = document.getElementById(slugId);
    const preview = document.getElementById(previewId);
    if (!title || !preview) return;

    const update = () => {
      const override = slug && slug.value.trim();
      const generated = slugify(title.value);
      preview.textContent = override || generated || 'generated-from-title';
    };

    title.addEventListener('input', update);
    if (slug) slug.addEventListener('input', update);
    update();
  }

  // ---------- Metric rows ----------

  function initMetricRows() {
    const container = document.getElementById('project-metrics-rows');
    const addButton = document.getElementById('add-metric');
    if (!container || !addButton) return;

    function addRow(key, val) {
      const row = document.createElement('div');
      row.className = 'metric-row';

      const keyInput = document.createElement('input');
      keyInput.type = 'text';
      keyInput.className = 'field-input';
      keyInput.placeholder = 'status';
      keyInput.value = key || '';
      keyInput.setAttribute('aria-label', 'Metric key');

      const valueInput = document.createElement('input');
      valueInput.type = 'text';
      valueInput.className = 'field-input';
      valueInput.placeholder = 'Completed';
      valueInput.value = val || '';
      valueInput.setAttribute('aria-label', 'Metric value');

      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = 'Remove';
      remove.className = 'bg-gray-700 hover:bg-red-700 text-gray-100 font-semibold px-3 py-2 rounded text-sm';
      remove.setAttribute('aria-label', 'Remove this metric');
      remove.addEventListener('click', () => row.remove());

      row.append(keyInput, valueInput, remove);
      container.appendChild(row);
    }

    addButton.addEventListener('click', () => addRow());
    addRow('status', '');
  }

  function collectMetrics() {
    const rows = document.querySelectorAll('#project-metrics-rows .metric-row');
    const metrics = {};
    rows.forEach(row => {
      const inputs = row.querySelectorAll('input');
      const key = inputs[0] ? inputs[0].value.trim() : '';
      const val = inputs[1] ? inputs[1].value.trim() : '';
      if (key && val) metrics[key] = val;
    });
    return metrics;
  }

  // ---------- Connection status ----------

  function initConnectionStatus() {
    const host = document.getElementById('crm-connection');
    if (!host) return;

    function render() {
      const connected = window.crmGit.isAuthenticated();
      host.className = connected
        ? 'mt-6 p-4 rounded-lg border border-green-700 bg-green-900/30 text-sm text-green-300'
        : 'mt-6 p-4 rounded-lg border border-amber-700 bg-amber-900/20 text-sm text-amber-300';
      host.textContent = connected
        ? 'Signed in. Saves update Neon and the GitHub deployment snapshot through the server.'
        : 'Sign in using the administrator password above to enable publishing.';
    }

    render();
    window.addEventListener('crm:session-ready', render);
  }

  // ---------- Image upload ----------

  async function uploadFile(file, slug, fileNameBase) {
    const result = await window.crmGit.uploadMedia(file, slug);
    return result.url;
  }

  // Loads live content for an "Add" form. Adding must never overwrite an entry.
  async function loadForNewEntry(kind, slug, editPage) {
    const { content } = await window.crmGit.loadContent();
    if (!Array.isArray(content[kind])) content[kind] = [];
    if (content[kind].some(item => item.slug === slug)) {
      throw new Error(`"${slug}" already exists. Change the slug, or edit the existing entry at ${editPage}?slug=${slug}`);
    }
    return content;
  }

  // ---------- Project form ----------

  function initProjectForm() {
    const form = document.getElementById('project-form');
    const status = document.getElementById('status-message');
    if (!form) return;

    form.addEventListener('submit', async (event) => {
      event.preventDefault();

      if (!window.crmGit.isAuthenticated()) {
        window.crmGit.showMessage(status, 'Sign in using the administrator password above to publish.', 'bg-red-500');
        return;
      }

      const title = value('project-title');
      const slug = value('project-slug') || slugify(title);
      const submitButton = form.querySelector('button[type="submit"]');
      const originalLabel = submitButton.textContent;

      if (submitButton) {
        submitButton.disabled = true;
        submitButton.textContent = 'Publishing...';
      }
      window.crmGit.showMessage(status, 'Uploading images and publishing project...', 'bg-yellow-500');

      try {
        // Check before uploading, so a used slug leaves no unused images behind.
        await loadForNewEntry('projects', slug, 'crm-edit-project.html');
        let mainImagePath = '';
        const supportiveImagePaths = [];

        const mainImageFile = fileList('project-main-image')[0];
        if (mainImageFile) {
          mainImagePath = await uploadFile(mainImageFile, slug, 'main');
        }

        const supportiveFiles = fileList('project-supportive-images');
        for (let i = 0; i < supportiveFiles.length; i++) {
          supportiveImagePaths.push(await uploadFile(supportiveFiles[i], slug, `support-${i + 1}`));
        }

        const metrics = collectMetrics();
        const problem = value('cs-problem');
        const architecture = value('cs-architecture');
        const outcomes = splitLines(value('cs-outcomes'));
        const roadmap = splitLines(value('cs-roadmap'));

        const project = {
          slug,
          title,
          short_summary: value('project-short-summary'),
          full_description: value('project-description'),
          main_image: mainImagePath,
          supportive_images: supportiveImagePaths
        };

        const techStack = splitList(value('project-tech'));
        if (techStack.length) project.tech_stack = techStack;
        const projectTags = splitList(value('project-tags'));
        if (projectTags.length) project.tags = projectTags;
        if (Object.keys(metrics).length) project.metrics = metrics;

        if (problem || architecture || outcomes.length || roadmap.length) {
          project.case_study = {};
          if (problem) project.case_study.problem = problem;
          if (architecture) project.case_study.architecture = architecture;
          if (outcomes.length) project.case_study.outcomes = outcomes;
          if (roadmap.length) project.case_study.future_roadmap = roadmap;
        }

        const githubLink = value('project-github');
        if (githubLink) {
          project.github_link = githubLink;
          const blurb = value('project-github-blurb');
          if (blurb) project.github_blurb = blurb;
        }

        const linkedinLink = value('project-linkedin');
        if (linkedinLink) project.linkedin_link = linkedinLink;

        const demoLink = value('project-demo');
        if (demoLink) project.demo_link = demoLink;

        const content = await loadForNewEntry('projects', slug, 'crm-edit-project.html');
        content.projects.unshift(project);

        await window.crmGit.saveContent(content, null, `CMS: Add project - ${title}`);
        window.crmGit.showMessage(
          status,
          `Project published! View it at project-${slug}.html`,
          'bg-green-500'
        );
        form.reset();
      } catch (error) {
        window.crmGit.showMessage(status, `Error: ${error.message}`, 'bg-red-500');
      } finally {
        // Restore the label here, not on the success path only: a failed
        // publish (network, GitHub 5xx, bad token) would otherwise leave the
        // button stuck reading "Publishing..." forever.
        if (submitButton) {
          submitButton.disabled = false;
          submitButton.textContent = originalLabel;
        }
      }
    });
  }

  // ---------- Blog form ----------

  function initBlogForm() {
    const form = document.getElementById('blog-form');
    const status = document.getElementById('status-message');
    if (!form) return;

    const dateField = document.getElementById('blog-date');
    if (dateField && !dateField.value) dateField.value = todayISO();

    const imageInput = document.getElementById('blog-images');
    const uploadButton = document.getElementById('blog-upload-images');
    if (imageInput && uploadButton) {
      uploadButton.addEventListener('click', async () => {
        const files = Array.from(imageInput.files || []);
        if (!files.length) {
          window.crmGit.showMessage(status, 'Choose one or more images first.', 'bg-red-500');
          return;
        }
        const slug = value('blog-slug') || slugify(value('blog-title'));
        if (!slug) {
          window.crmGit.showMessage(status, 'Enter a blog title before uploading images.', 'bg-red-500');
          return;
        }
        uploadButton.disabled = true;
        const label = uploadButton.textContent;
        uploadButton.textContent = 'Uploading...';
        try {
          const textarea = document.getElementById('blog-content');
          const start = textarea.selectionStart, end = textarea.selectionEnd;
          let html = '';
          for (const file of files) {
            const uploaded = await window.crmGit.uploadMedia(file, slug);
            const alt = window.crmGit.esc(file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' '));
            html += `<figure>\n<img src="${window.crmGit.esc(uploaded.url)}" alt="${alt}" loading="lazy" class="w-full rounded-xl border border-gray-700">\n<figcaption class="text-sm text-gray-400 mt-2">${alt}</figcaption>\n</figure>\n`;
          }
          textarea.value = textarea.value.slice(0, start) + html + textarea.value.slice(end);
          textarea.focus();
          window.crmGit.showMessage(status, 'Images uploaded to Vercel Blob and inserted. Review alt text before publishing.', 'bg-green-500');
          imageInput.value = '';
        } catch (error) {
          window.crmGit.showMessage(status, `Image upload failed: ${error.message}`, 'bg-red-500');
        } finally {
          uploadButton.disabled = false;
          uploadButton.textContent = label;
        }
      });
    }

    form.addEventListener('submit', async (event) => {
      event.preventDefault();

      if (!window.crmGit.isAuthenticated()) {
        window.crmGit.showMessage(status, 'Sign in using the administrator password above to publish.', 'bg-red-500');
        return;
      }

      const title = value('blog-title');
      const slug = value('blog-slug') || slugify(title);
      const submitButton = form.querySelector('button[type="submit"]');
      const originalLabel = submitButton.textContent;

      if (submitButton) {
        submitButton.disabled = true;
        submitButton.textContent = 'Publishing...';
      }
      window.crmGit.showMessage(status, 'Publishing blog post...', 'bg-yellow-500');

      try {
        const post = {
          slug,
          title,
          date: value('blog-date'),
          short_description: value('blog-short-summary'),
          content: document.getElementById('blog-content').value
        };
        const blogTags = splitList(value('blog-tags'));
        if (blogTags.length) post.tags = blogTags;

        const content = await loadForNewEntry('blogs', slug, 'crm-edit-blog.html');
        content.blogs.unshift(post);

        await window.crmGit.saveContent(content, null, `CMS: Add blog - ${title}`);
        window.crmGit.showMessage(
          status,
          `Blog post published! View it at blog-${slug}.html`,
          'bg-green-500'
        );
        form.reset();
        if (dateField) dateField.value = todayISO();
      } catch (error) {
        window.crmGit.showMessage(status, `Error: ${error.message}`, 'bg-red-500');
      } finally {
        if (submitButton) {
          submitButton.disabled = false;
          submitButton.textContent = originalLabel;
        }
      }
    });
  }

  // ---------- Testimonial form ----------

  function initTestimonialForm() {
    const form = document.getElementById('testimonial-form');
    const status = document.getElementById('status-message');
    if (!form) return;
    // Kept until a save succeeds, so a retry updates the entry instead of adding it twice.
    let slug = crypto.randomUUID();

    form.addEventListener('submit', async (event) => {
      event.preventDefault();

      if (!window.crmGit.isAuthenticated()) {
        window.crmGit.showMessage(status, 'Sign in using the administrator password above to publish.', 'bg-red-500');
        return;
      }

      const name = value('testimonial-name');
      const quote = value('testimonial-quote');
      const submitButton = form.querySelector('button[type="submit"]');
      const originalLabel = submitButton ? submitButton.textContent : '';

      if (submitButton) {
        submitButton.disabled = true;
        submitButton.textContent = 'Publishing...';
      }
      window.crmGit.showMessage(status, 'Publishing testimonial...', 'bg-yellow-500');

      try {
        const { content, sha } = await window.crmGit.loadContent();
        if (!Array.isArray(content.testimonials)) content.testimonials = [];

        const entry = {
          slug,
          quote,
          name,
          role: value('testimonial-role'),
          company: value('testimonial-company')
        };
        const existingIndex = content.testimonials.findIndex(item => item.slug === slug);
        if (existingIndex >= 0) content.testimonials[existingIndex] = entry;
        else content.testimonials.push(entry);

        await window.crmGit.saveContent(content, sha, `CMS: Add testimonial - ${name}`);
        window.crmGit.showMessage(status, 'Testimonial published!', 'bg-green-500');
        form.reset();
        slug = crypto.randomUUID();
      } catch (error) {
        window.crmGit.showMessage(status, `Error: ${error.message}`, 'bg-red-500');
      } finally {
        if (submitButton) {
          submitButton.disabled = false;
          submitButton.textContent = originalLabel;
        }
      }
    });
  }

  // ---------- Boot ----------

  function init() {
    initTabs();
    initCharCounters();
    initSlugPreview('project-title', 'project-slug', 'project-slug-preview');
    initSlugPreview('blog-title', 'blog-slug', 'blog-slug-preview');
    initMetricRows();
    initConnectionStatus();
    initProjectForm();
    initBlogForm();
    initTestimonialForm();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
