# Repository Instructions

## Project shape

- This is a portfolio site on Vercel: HTML, CSS, and browser JavaScript, plus serverless functions in `api/` with shared code in `lib/`.
- `npm run build` compiles `tailwind.css` and generates the `project-<slug>.html` and `blog-<slug>.html` pages, social images, sitemap, and RSS feed. Do not edit generated files by hand, and do not introduce a framework unless the task explicitly requires it.
- Neon Postgres is the live source of truth for projects, blog posts, and testimonials. `content.json` is the snapshot the build uses and the site's fallback.
- Keep URLs and asset paths relative.
- The `crm*.html` and `crm*.js` files form the browser-based CMS. They call `/api/auth`, `/api/content`, and `/api/media`; the server commits the `content.json` snapshot to GitHub.

## Development and validation

- Run `npm run build` and `npm run verify` before finishing a change.
- Preview the site locally with `python -m http.server 8000`, then open `http://localhost:8000/`. The CMS needs the API: use `py -3 run_cms.py`, which saves to the live content.
- For content or template changes, check the homepage, project listing/detail pages, blog listing/detail pages, and the CMS pages in a browser.
- Preserve accessibility behavior already present, including semantic markup, ARIA labels, keyboard access, and reduced-motion handling.
- Keep changes focused and preserve the existing visual language and relative-link structure.
- Do not commit secrets. In particular, never add a real GitHub token to `crm-github.js` or any other client-side file.

## Editing conventions

- Prefer small, local edits that match the surrounding vanilla JavaScript and CSS style.
- Avoid unrelated formatting or generated-file churn.
- When changing `content.json`, preserve its schema and validate that it remains valid JSON.
