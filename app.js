// app.js - shared site behaviour for the Hardik Darji portfolio
(function () {
  'use strict';

  // ---------- Content loader ----------
  // One request per page view, shared by every section that needs the content.
  let contentRequest;
  function loadContent() {
    contentRequest = contentRequest || fetchContent();
    return contentRequest;
  }
  async function fetchContent() {
    try {
      const live = await fetch('/api/content', { cache: 'no-store', signal: AbortSignal.timeout(4000) });
      if (live.ok) {
        const data = await live.json();
        if (data && (data.projects || data.blogs)) return data;
      }
    } catch (e) { /* use the committed snapshot when the API is unavailable */ }
    try {
      const res = await fetch('content.json', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (data && (data.projects || data.blogs)) return data;
      }
    } catch (e) { /* fall through */ }
    return { projects: [], blogs: [] };
  }
  function escapeHtml(v) {
    if (v == null) return '';
    return String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function formatDate(v) {
    if (!v) return '';
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) return escapeHtml(v);
    // YYYY-MM-DD is parsed as UTC; format it as UTC too, or the Americas see the day before.
    const timeZone = /^\d{4}-\d{2}-\d{2}$/.test(v) ? 'UTC' : undefined;
    return d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone });
  }
  const CAN_WORDS = /\bCAN\b|\b(?:[Jj]1939|[Tt]elematics|[Vv]ehicle)/; // "CAN" in capitals only, not the word "can"
  function getTags(item, kind) {
    if (Array.isArray(item.tags) && item.tags.length) return item.tags.map(String).filter(Boolean);
    const text = `${item.title || ''} ${item.short_description || item.short_summary || ''}`;
    if (kind === 'project') {
      const topics = [['Embedded Systems', /\b(embedded|firmware|esp32|arduino|microcontroller)/i], ['CAN & J1939', CAN_WORDS], ['IoT & Telematics', /\b(iot\b|telematics|mqtt|monitoring)/i], ['Robotics', /\b(robot|motor control)/i], ['Wireless', /\b(wireless|nrf24|rf communication)/i], ['Sensors', /\b(sensor|monitoring)/i]];
      return topics.filter(([, pattern]) => pattern.test(text)).map(([label]) => label).slice(0, 3);
    }
    const topics = [['Embedded Systems', /\b(embedded|firmware|microcontroller|esp32|arduino)/i], ['CAN & J1939', CAN_WORDS], ['Testing', /\b(test|coverage|quality|debug)/i], ['Career', /\b(career|journey|engineer|learning)/i], ['IoT', /\b(iot\b|mqtt|sensor|wireless)/i]];
    return topics.filter(([, pattern]) => pattern.test(text)).map(([label]) => label);
  }
  function projectCard(p) {
    const slug = escapeHtml(p.slug), title = escapeHtml(p.title);
    const summary = escapeHtml(p.short_summary || '');
    const image = p.main_image ? escapeHtml(p.main_image) : 'images/placeholder-project.svg';
    const tags = getTags(p, 'project').map(escapeHtml).join(', ');
    return `<a href="project-${slug}.html" class="project">
      <img src="${image}" alt="${title}" loading="lazy">
      <h3>${title}</h3>
      <p>${summary}</p>
      ${tags ? `<p class="item-tags">${tags}</p>` : ''}
    </a>`;
  }
  function blogCard(b) {
    const slug = escapeHtml(b.slug), title = escapeHtml(b.title);
    const desc = escapeHtml(b.short_description || b.short_summary || '');
    const date = formatDate(b.date);
    const tags = getTags(b, 'blog').slice(0, 4).map(escapeHtml).join(', ');
    return `<a href="blog-${slug}.html" class="post">
      <time datetime="${escapeHtml(b.date)}">${date}</time>
      <div>
        <h3>${title}</h3>
        <p>${desc}</p>
        ${tags ? `<p class="item-tags">${tags}</p>` : ''}
      </div>
    </a>`;
  }
  function blogListItem(b) {
    const slug = escapeHtml(b.slug), title = escapeHtml(b.title), date = formatDate(b.date);
    return `<li class="mb-2"><a href="blog-${slug}.html" class="hover:text-amber-400">${title}</a><p class="text-sm text-gray-400">${date}</p></li>`;
  }

  // ---------- Mobile menu ----------
  function initMobileMenu() {
    const btn = document.getElementById('mobile-menu-btn');
    const closeBtn = document.getElementById('close-mobile-menu-btn');
    const menu = document.getElementById('mobile-menu');
    if (!btn || !menu) return;
    const menuIcon = document.getElementById('menu-icon');
    const closeIcon = document.getElementById('close-icon');
    const open = () => {
      menu.classList.remove('-translate-x-full'); menu.classList.add('translate-x-0');
      btn.setAttribute('aria-expanded', 'true');
      if (menuIcon) menuIcon.classList.add('hidden');
      if (closeIcon) closeIcon.classList.remove('hidden');
      document.body.style.overflow = 'hidden';
    };
    const close = () => {
      menu.classList.add('-translate-x-full'); menu.classList.remove('translate-x-0');
      btn.setAttribute('aria-expanded', 'false');
      if (menuIcon) menuIcon.classList.remove('hidden');
      if (closeIcon) closeIcon.classList.add('hidden');
      document.body.style.overflow = '';
    };
    btn.setAttribute('aria-label', 'Toggle navigation menu');
    btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-controls', 'mobile-menu');
    btn.addEventListener('click', () => menu.classList.contains('-translate-x-full') ? open() : close());
    if (closeBtn) closeBtn.addEventListener('click', close);
    menu.querySelectorAll('a').forEach(a => a.addEventListener('click', close));
  }

  // ---------- Scroll-spy ----------
  function initScrollSpy() {
    const links = Array.from(document.querySelectorAll('a.nav-link'));
    if (!links.length) return;
    const sections = links.map(l => document.querySelector(l.getAttribute('href'))).filter(Boolean);
    if (!sections.length) return;
    const io = new IntersectionObserver(entries => entries.forEach(e => {
      if (e.isIntersecting) {
        const id = '#' + e.target.id;
        links.forEach(l => {
          const active = l.getAttribute('href') === id;
          if (active) l.setAttribute('aria-current', 'true'); else l.removeAttribute('aria-current');
        });
      }
    }), { rootMargin: '-40% 0px -50% 0px' });
    sections.forEach(s => io.observe(s));
  }

  // ---------- Formspree forms ----------
  // Newsletter: post to the site's own /api/subscribe endpoint (Buttondown).
  // Whenever that function is absent, unconfigured or failing we
  // fall back to the Formspree action on the form, so a subscriber is never
  // lost and the form keeps working on static-only hosting.
  async function submitNewsletter(form) {
    let response;
    try {
      response = await fetch('/api/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(new FormData(form)),
      });
    } catch (e) {
      return { fallback: true }; // no function runtime (static preview, file://)
    }
    if (response.status === 404 || response.status === 405 || response.status >= 500) {
      return { fallback: true };
    }
    if (response.status === 400 || response.status === 429) {
      const data = await response.json().catch(() => ({}));
      return {
        error: data.error || 'Please enter a valid email address.',
      };
    }
    if (!response.ok) return { fallback: true };
    const data = await response.json().catch(() => ({}));
    return { ok: true, confirmationRequired: data.status === 'confirmation_required' };
  }

  function initFormspreeForms() {
    document.querySelectorAll('[data-formspree-form]').forEach(form => {
      form.addEventListener('submit', async event => {
        event.preventDefault();
        const formType = form.id === 'newsletter-form' ? 'newsletter' : 'contact';
        const status = document.getElementById(formType === 'newsletter' ? 'newsletter-status' : 'contact-status');
        const button = form.querySelector('button[type="submit"]');
        const originalLabel = button ? button.textContent : '';
        let newsletterResult = null;
        if (button) { button.disabled = true; button.textContent = 'Sending...'; }
        if (status) { status.textContent = ''; status.className = 'hidden text-sm'; }
        try {
          if (formType === 'newsletter') {
            newsletterResult = await submitNewsletter(form);
            if (newsletterResult.error) {
              // Validation/rate-limit message from the endpoint - show it and
              // keep what the visitor typed.
              if (status) {
                status.textContent = newsletterResult.error;
                status.className = 'text-sm text-amber-300';
              }
              return;
            }
            if (!newsletterResult.ok) {
              const response = await fetch(form.action, {
                method: 'POST',
                headers: { Accept: 'application/json' },
                body: new FormData(form)
              });
              if (!response.ok) throw new Error('Form submission failed');
            }
          } else {
            const response = await fetch(form.action, {
              method: 'POST',
              headers: { Accept: 'application/json' },
              body: new FormData(form)
            });
            if (!response.ok) throw new Error('Form submission failed');
          }
          form.reset();
          if (status) {
            status.textContent = formType === 'newsletter'
              ? (newsletterResult && newsletterResult.confirmationRequired
                ? 'Please check your email to confirm your subscription.'
                : 'You are subscribed successfully.')
              : 'Thanks! Your message was sent successfully.';
            status.className = 'text-sm text-green-400';
          }
        } catch (error) {
          if (status) {
            status.textContent = 'Unable to send right now. Please try again or email hmdarji921@gmail.com directly.';
            status.className = 'text-sm text-red-400';
          }
        } finally {
          if (button) { button.disabled = false; button.textContent = originalLabel; }
        }
      });
    });
  }

  // ---------- Testimonials ----------
  function testimonialCard(t) {
    const quote = escapeHtml(t.quote || '');
    const name = escapeHtml(t.name || '');
    const role = escapeHtml(t.role || '');
    const company = escapeHtml(t.company || '');
    const meta = [role, company].filter(Boolean).join(' &middot; ');
    const initial = String(t.name || '').trim().charAt(0).toUpperCase() || '?';
    return `
      <figure class="h-full bg-gray-800/70 backdrop-blur p-6 rounded-2xl border border-gray-700 flex flex-col">
        <span class="text-amber-400 text-3xl leading-none mb-3" aria-hidden="true">&ldquo;</span>
        <blockquote class="text-gray-300 text-sm leading-relaxed flex-1">${quote}</blockquote>
        <figcaption class="flex items-center gap-3 mt-5 pt-4 border-t border-gray-700">
          <span class="w-10 h-10 rounded-full bg-amber-400/15 border border-amber-400/40 text-amber-300 font-bold flex items-center justify-center shrink-0" aria-hidden="true">${escapeHtml(initial)}</span>
          <span class="min-w-0">
            <span class="block text-white font-semibold text-sm truncate">${name}</span>
            ${meta ? `<span class="block text-gray-400 text-xs truncate">${meta}</span>` : ''}
          </span>
        </figcaption>
      </figure>`;
  }

  async function initTestimonials() {
    const section = document.getElementById('testimonials');
    const grid = document.getElementById('testimonials-grid');
    if (!section || !grid) return;
    try {
      const data = await loadContent();
      const items = Array.isArray(data.testimonials) ? data.testimonials : [];
      if (!items.length) return; // stays hidden - no empty section on the page
      grid.innerHTML = items.map(testimonialCard).join('');
      section.classList.remove('hidden');
    } catch (e) { /* leave hidden */ }
  }

  // ---------- Home sections ----------
  async function initHomeSections() {
    const projectGrid = document.getElementById('featured-projects-grid');
    const blogsContainer = document.getElementById('blogs-container');
    const footerList = document.getElementById('recent-blogs-footer');
    const latestBlogCard = document.getElementById('latest-blog-card');
    const latestProjectCard = document.getElementById('latest-project-card');
    if (!projectGrid && !blogsContainer && !footerList && !latestBlogCard && !latestProjectCard) return;
    const data = await loadContent();
    const projects = (data.projects || []).slice(0, 3);
    const blogs = (data.blogs || []).slice(0, 3);
    if (projectGrid) {
      if (!projects.length) projectGrid.innerHTML = '<p class="text-gray-400">No projects yet. Add some from the CMS.</p>';
      else { projectGrid.className = 'projects'; projectGrid.innerHTML = projects.map(projectCard).join(''); }
    }
    if (blogsContainer) {
      if (!blogs.length) blogsContainer.innerHTML = '<p class="text-gray-400">No blog posts yet.</p>';
      else { blogsContainer.className = 'posts'; blogsContainer.innerHTML = blogs.map(blogCard).join(''); }
    }
    if (footerList) {
      footerList.innerHTML = blogs.length ? blogs.map(blogListItem).join('') : '<li>No recent posts available.</li>';
    }
    // Latest highlights on home
    if (latestBlogCard) {
      const latestBlog = (data.blogs || [])[0];
      if (latestBlog) {
        latestBlogCard.textContent = latestBlog.title;
        latestBlogCard.href = `blog-${latestBlog.slug}.html`;
      } else {
        // No posts published yet. Hide the card rather than leave placeholder
        // copy ("Read the blog") pointing at an empty listing page.
        latestBlogCard.classList.add('hidden');
      }
    }
    if (latestProjectCard) {
      const latestProject = (data.projects || [])[0];
      if (latestProject) {
        latestProjectCard.textContent = latestProject.title;
        latestProjectCard.href = `project-${latestProject.slug}.html`;
      }
    }
  }

  // ---------- Theme toggle ----------
  function initTheme() {
    let stored = null;
    try { stored = localStorage.getItem('theme'); } catch (e) { /* private mode */ }
    const valid = ['amber', 'dark', 'light'];
    const initial = valid.includes(stored) ? stored : 'amber';
    document.documentElement.setAttribute('data-theme', initial);
    updateThemeIcon(initial);
  }
  function setTheme(name) {
    document.documentElement.setAttribute('data-theme', name);
    try { localStorage.setItem('theme', name); } catch (e) {}
    updateThemeIcon(name);
  }
  function updateThemeIcon(name) {
    const btn = document.getElementById('theme-toggle');
    if (!btn) return;
    // Themes are solder-mask colours; the swatch shows the one a click selects.
    const masks = { amber: ['green', 'blue', '#123a7a'], dark: ['blue', 'white', '#f6f8f5'], light: ['white', 'green', '#0a4b3c'] };
    const [current, next, color] = masks[name] || masks.amber;
    btn.innerHTML = `<span class="mask-swatch" style="--next-mask: ${color}"></span>`;
    btn.setAttribute('aria-label', `Board colour: ${current}. Switch to ${next}.`);
    btn.setAttribute('title', `Switch to ${next} board`);
  }
  function initThemeToggle() {
    const btn = document.getElementById('theme-toggle');
    if (!btn) return;
    const order = ['amber', 'dark', 'light'];
    btn.addEventListener('click', () => {
      const current = document.documentElement.getAttribute('data-theme') || 'amber';
      const next = order[(order.indexOf(current) + 1) % order.length];
      setTheme(next);
    });
  }

  // ---------- Back to top ----------
  function initBackToTop() {
    const btn = document.getElementById('back-to-top');
    const bar = document.getElementById('scroll-progress');
    const onScroll = () => {
      const scrolled = window.scrollY;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const pct = max > 0 ? (scrolled / max) * 100 : 0;
      if (bar) bar.style.width = pct + '%';
      if (btn) {
        if (scrolled > window.innerHeight * 0.6) btn.classList.add('is-visible');
        else btn.classList.remove('is-visible');
      }
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    if (btn) btn.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    });
  }

  // ---------- Section share / hash sync ----------
  function initHashSync() {
    // Inject a share anchor into every top-level section
    const sections = document.querySelectorAll('main > section[id]');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>`;
    sections.forEach(sec => {
      if (sec.querySelector('.share-link')) return;
      sec.classList.add('section-anchor');
      const id = sec.id;
      const a = document.createElement('a');
      a.href = '#' + id;
      a.className = 'share-link';
      a.setAttribute('aria-label', `Copy link to ${id} section`);
      a.setAttribute('title', 'Copy link');
      a.innerHTML = svg;
      a.addEventListener('click', (e) => {
        e.preventDefault();
        const url = new URL(window.location.href);
        url.hash = '#' + id;
        const link = url.toString();
        if (navigator.clipboard && window.isSecureContext) {
          navigator.clipboard.writeText(link).then(() => flashCopied(a));
        } else {
          // Fallback
          const ta = document.createElement('textarea');
          ta.value = link; document.body.appendChild(ta); ta.select();
          try { document.execCommand('copy'); flashCopied(a); } catch (e2) {}
          document.body.removeChild(ta);
        }
        // Also push to address bar without jumping
        history.replaceState(null, '', '#' + id);
      });
      sec.prepend(a);
    });

    // Update URL hash as you scroll (debounced)
    const links = Array.from(document.querySelectorAll('a.nav-link'));
    if (!links.length) return;
    const map = new Map();
    links.forEach(l => { const sec = document.querySelector(l.getAttribute('href')); if (sec) map.set(sec, l); });
    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        let best = null, bestRatio = 0;
        map.forEach((_, sec) => {
          const r = sec.getBoundingClientRect();
          const visible = Math.max(0, Math.min(r.bottom, window.innerHeight) - Math.max(r.top, 0));
          if (visible > bestRatio) { bestRatio = visible; best = sec; }
        });
        if (best && bestRatio > 80) {
          const newHash = '#' + best.id;
          if (window.location.hash !== newHash) history.replaceState(null, '', newHash);
        }
        ticking = false;
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
  }
  function flashCopied(el) {
    el.classList.add('copied');
    setTimeout(() => el.classList.remove('copied'), 1200);
  }

  // ---------- Visit counts (Vercel Web Analytics) ----------
  // Counts pages, decoder tools (/j1939-decoder/fault) and homepage sections (/home/projects).
  // No cookies. Only the path is sent, never the query, because it can hold what a visitor typed.
  function initVisitCounts() {
    if (location.protocol !== 'https:') return; // local copies
    const page = location.pathname.replace(/\.html$/, '');
    try {
      if (page.startsWith('/crm')) localStorage.setItem('no-count', '1'); // the site owner's browser
      if (localStorage.getItem('no-count')) return;
    } catch (e) { /* private mode */ }

    window.va = window.va || function () { (window.vaq = window.vaq || []).push(arguments); };
    window.va('beforeSend', event => ({ ...event, url: event.url.split(/[?#]/)[0] }));
    let last;
    const count = path => {
      if (path !== last) window.va('pageview', { path, route: path });
      last = path;
    };
    const countPage = () => {
      const tool = document.querySelector('[data-view]:not([hidden])')?.dataset.view;
      count(tool && tool !== 'tools' ? `${page}/${tool}` : page);
    };
    window.addEventListener('load', () => {
      countPage();
      if (document.querySelector('[data-view]')) window.addEventListener('hashchange', countPage);
      const script = document.createElement('script');
      script.src = '/_vercel/insights/script.js';
      script.dataset.disableAutoTrack = '1';
      document.head.append(script);

      if (page !== '/' || !('IntersectionObserver' in window)) return;
      // A section counts once per visit, after 2 seconds in the middle of the screen.
      const timers = new Map();
      const observer = new IntersectionObserver(entries => entries.forEach(({ target, isIntersecting }) => {
        clearTimeout(timers.get(target));
        if (isIntersecting) timers.set(target, setTimeout(() => { observer.unobserve(target); count(`/home/${target.id}`); }, 2000));
      }), { rootMargin: '-50% 0px' });
      document.querySelectorAll('section.block[id]').forEach(section => observer.observe(section));
    });
  }

  // ---------- Now / status block ----------
  function initNowBlock() {
    const timeEl = document.getElementById('local-time');
    if (timeEl) {
      const updateTime = () => {
        const now = new Date();
        timeEl.textContent = now.toLocaleTimeString('en-IN', {
          hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata'
        });
      };
      updateTime();
      setInterval(updateTime, 30 * 1000);
    }
  }

  window.app = { loadContent, escapeHtml, formatDate, getTags, projectCard, blogCard, blogListItem, setTheme };

  document.addEventListener('DOMContentLoaded', () => {
    // Each feature initialises independently. A failure in one (for example a
    // canvas context that cannot be created) must not stop the rest from
    // running, otherwise a single decorative animation takes the whole page
    // down with it.
    const inits = [
      ['theme', initTheme],
      ['themeToggle', initThemeToggle],
      ['mobileMenu', initMobileMenu],
      ['scrollSpy', initScrollSpy],
      ['forms', initFormspreeForms],
      ['homeSections', initHomeSections],
      ['testimonials', initTestimonials],
      ['backToTop', initBackToTop],
      ['hashSync', initHashSync],
      ['nowBlock', initNowBlock],
      ['visitCounts', initVisitCounts]
    ];
    inits.forEach(([name, fn]) => {
      try {
        fn();
      } catch (error) {
        console.warn(`[app] ${name} failed to initialise:`, error);
      }
    });
  });
})();
