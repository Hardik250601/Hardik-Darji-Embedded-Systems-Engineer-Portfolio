# Hardik Darji - Portfolio Website

Personal portfolio for **Hardik Darji**, Senior Engineer specializing in embedded systems and CAN protocol at Ammann India.

## Structure

```
.
├── index.html              # Homepage (hero, summary, skills, experience, projects, blogs, contact)
├── projects.html           # All projects grid
├── blogs.html              # All blog posts grid
├── project-template.html   # Single project detail (loads from content.json)
├── blog-template.html      # Single blog post (loads from content.json)
│
├── app.js                  # Shared client logic: menu, themes, forms, scroll-spy, content loader
├── content.json            # Seed/snapshot used to generate static pages at build time
├── renderer.js             # Hydrates project-template.html
├── blog-renderer.js        # Hydrates blog-template.html
│
├── crm.html                # CMS dashboard
├── crm-projects.html       # CMS: list/delete projects
├── crm-blogs.html          # CMS: list/delete blogs
├── crm-edit-project.html   # CMS: edit a project
├── crm-edit-blog.html      # CMS: edit a blog post
├── crm.js                  # CMS: add project / blog
├── crm-list.js             # CMS: list & delete projects and blogs
├── crm-edit-project.js     # CMS: edit project
├── crm-edit-blog.js        # CMS: edit blog
├── crm-github.js           # CMS: shared sign-in, load, save, upload, metric and image helpers
├── crm.css                # CMS-only styles, on top of styles.css
│
├── styles.css              # Small site-wide CSS (also defines .btn-primary etc.)
├── src/tailwind.css        # Tailwind entry point (@tailwind directives)
├── tailwind.config.js      # Content globs — must list every page that uses Tailwind
├── tailwind.css            # GENERATED, minified, and committed (see build below)
├── scripts/                # Build tooling (not published)
│   ├── generate-og.mjs     # Per-project/per-post social image + static page generator
│   ├── generate-rss.mjs    # Rewrites feed.xml (RSS 2.0) from content.json
│   └── generate-sitemap.mjs# Rewrites sitemap.xml from content.json
├── package.json            # Build tooling and Neon/Blob serverless dependencies
├── api/content.js          # Neon-backed content API
├── api/media.js            # Vercel Blob image upload API
├── lib/http.js             # Request and reply helpers shared by the api/ files
├── lib/neon-content.js     # Neon database access and initial seed logic
├── assets/fonts/           # Inter fonts and licence for the social images
├── images/                 # Static images; CMS uploads new media to Vercel Blob
│   ├── og-image.png        # 1200x630 social preview (rendered from og-image.svg)
│   └── og/<slug>.png       # GENERATED: one social preview per project / blog post
├── project-<slug>.html     # GENERATED: canonical project page with static OG tags
├── blog-<slug>.html        # GENERATED: canonical blog page with static OG tags
├── robots.txt              # Allows crawling; disallows the CMS pages
├── sitemap.xml             # All public URLs
├── favicon.svg
├── apple-touch-icon.png    # 180x180 home-screen icon (iOS ignores SVG)
├── manifest.json           # PWA manifest
├── hardik-darji.vcf        # vCard download
├── .vercelignore           # Keeps internal docs and build scripts out of the deployment
└── README.md
```

Internal planning notes (`DEPLOY.md`, `GO-LIVE.md`, `FINAL-GO-LIVE.md`,
`PROJECT_AUDIT.md`, `WHAT-CHANGED.md`) have been **deleted from the repository** —
they contained local filesystem paths and employer details and this is a public
repo. They remain recoverable from git history if you need them.

## Hosting on Vercel

**Live at:** https://hardikmdarji.vercel.app/

Vercel runs `npm run build` before serving the repository root. This rebuilds CSS,
static project/blog pages, OG images, sitemap, and RSS feed from `content.json`.
Vercel also runs the `/api/content` and `/api/media` serverless functions.

Vercel project settings:

| Setting | Value |
|---|---|
| Framework Preset | **Other** |
| Build Command | `npm run build` |
| Output Directory | `.` (repository root) |

`vercel.json` pins the build command, output directory and clean URLs. Vercel auto-deploys on every push to `main`, and serves `404.html` at the output root so the custom 404 page keeps working.

### GitHub Pages — disabled

Vercel is the only host. `.github/workflows/deploy.yml` used to publish the same
branch to GitHub Pages, but **that workflow has been removed** so a push to `main`
deploys to Vercel alone rather than publishing the site at a second public URL.

If you ever want Pages back, restore the workflow from git history and re-enable
Pages in the repository settings. Note that the deploy strip step it carried
(deleting the internal docs before upload) is now Vercel's responsibility alone —
`.vercelignore` is the single source of truth for what is published.

### What is never published
`.vercelignore` keeps these out of any public URL: `README.md`, the former
internal planning docs, `Hardik Profile PIC.png`, and all build tooling
(`.github/`, internal docs, `node_modules/`, and `.og-cache/`). Build inputs,
serverless functions, and shared helpers must remain available to Vercel's build.

The planning docs are **also no longer in the repository** — see the structure
note above. The `.vercelignore` entries are kept as a safety net in case they are
restored. Do not remove them: they exist because those files carried local
filesystem paths and an employer name in a public repo.

### Path note
All links in this site are **relative** (`projects.html`, `project-<slug>.html`,
`blog-<slug>.html`, `images/...`), so the site works at a domain root, a Vercel
subdomain, or a sub-path, with no configuration changes.

## CMS (content management)

The CMS lives at `crm.html`. It saves projects, blogs, and testimonials to **Neon**,
uploads images to **Vercel Blob**, then commits a content snapshot to `content.json`
through the GitHub Contents API. GitHub credentials stay in Vercel server environment
variables; the browser receives only an expiring HttpOnly CMS session cookie.

### Setup

1. **Generate a fine-grained GitHub PAT** (Settings → Developer settings → Personal access tokens → Fine-grained tokens).
   - Resource owner: **`Hardik250601`** (your account)
   - Repository access: **Only select repositories** → **`Hardik-Darji-Embedded-Systems-Engineer-Portfolio`**
   - Permissions → Repository permissions → **Contents**: **Read and write**
   - Set the shortest expiry that works (max 1 year)
2. In Vercel → Project → Settings → Environment Variables, set `GITHUB_TOKEN` to
   that PAT. Also set `CMS_ADMIN_PASSWORD` to a unique password only you know and
   `CMS_SESSION_SECRET` to a random value generated with `openssl rand -hex 32`.
   Apply them to Production and Preview, then redeploy. Never put these values in
   the repository or share them in chat.
3. Open `/crm.html` and sign in with the CMS administrator password. The GitHub PAT
   is sent only by the server to GitHub; it is never delivered to or stored by the
   browser. The signed session cookie is HttpOnly and expires after 1 hour.

### Run the same CMS locally

On Windows, double-click `run_cms.bat`, or open PowerShell in the project folder
and run:

```powershell
py -3 run_cms.py
```

It opens `http://127.0.0.1:8765/crm.html` with the same CMS board. No Python
packages need installing. The local server binds to this computer only and
forwards `/api/auth`, `/api/content`, and `/api/media` to the portfolio's Vercel
APIs, so publishes still save to Neon/Blob and create a GitHub snapshot that triggers
the site rebuild. Sign in with the CMS administrator password. Leave the console
window open while using the board and press **Ctrl+C** there when finished.

**Reading needs no sign-in.** The public API can display existing content. Sign-in
is required to publish changes or upload media.

> **Why is the GitHub token server-side?** A repository-write credential in a browser
> can be extracted by anyone who opens the CMS. Keep the PAT only in Vercel's
> encrypted environment variables. The CMS password protects write routes, while
> the server validates a signed, expiring HttpOnly session cookie.

### CMS security

The CMS pages are served publicly, but every write and media route requires a
server-authenticated session. Keep the server credentials private:

- Use a **fine-grained PAT scoped to this repository** (never the broad `repo` scope), and give it the shortest expiry that works.
- Store `GITHUB_TOKEN`, `CMS_ADMIN_PASSWORD`, and `CMS_SESSION_SECRET` only in Vercel environment settings.
- Choose a long, random CMS password and rotate the PAT before it expires.
- Add a rate limit in Vercel → Project → **Firewall** → **Rules**: request path equals `/api/auth` and method equals `POST`, action **Rate Limit**, 10 requests per 60 seconds, by IP address. The limit in `api/auth.js` is counted separately by each server copy, so it is only a second line of defence.

### Adding and editing content

`crm.html` has three tabs — **Add Project**, **Add Blog Post** and **Add Testimonial**:

- **Slug** auto-generates from the title. Set it *before* adding images; Blob files are grouped by this slug.
- **Metrics** accept any label/value pair. **Case study** outcomes and roadmap are one item per line.
- Adding an entry with a slug that already exists is **refused**. Use its edit page to change it. A project and a post cannot share a slug either, because the preview image is named after it.
- **Tech stack** is comma separated and renders as chips.
- **Project tags** and **blog tags** are comma separated; they appear on listing cards and power the tag filters on the Projects and Blog pages. Existing entries without tags use sensible display tags derived from their tech stack or topic.
- **Preview Draft** shows the current form content without saving or publishing it. Project previews include the selected main image and gallery images; blog previews render safe article markup.
- Project supporting images appear together in a responsive image gallery on the project detail page.
- **Add Testimonial** takes a quote, name, role and optional company. Only paste quotes a real person actually gave you. Saving any content requires the CMS administrator session; visitors can browse without signing in.

`crm-projects.html` and `crm-blogs.html` list existing content with Edit / Delete. Both editors cover the full schema and **never change the slug**, so editing a published item cannot silently move its URL.

Publishing updates Neon and the GitHub snapshot. The GitHub commit triggers a Vercel
build; allow a minute or two for the static pages and content API to reflect the update.

## Schema of content.json

```json
{
  "projects": [
    {
      "slug": "my-project",
      "title": "My Project",
      "short_summary": "One-line summary used on the listing card.",
      "full_description": "Long description shown on the detail page.",
      "main_image": "https://<blob-url>",
      "supportive_images": ["https://<blob-url>"],
      "github_link": "https://github.com/...",
      "github_blurb": "Source code and schematics for this project live on my GitHub.",
      "linkedin_link": "https://linkedin.com/...",
      "tech_stack": ["ESP32", "C", "CAN"],
      "metrics": { "cost_reduction": "90%+", "status": "Completed" },
      "case_study": {
        "problem": "...",
        "architecture": "...",
        "outcomes": ["..."],
        "future_roadmap": ["..."]
      }
    }
  ],
  "blogs": [
    {
      "slug": "my-post",
      "title": "My Post",
      "date": "2025-05-03",
      "short_description": "Short summary used on listing cards.",
      "content": "<p>Full HTML content of the post.</p>"
    }
  ],
  "testimonials": [
    {
      "quote": "What the colleague actually said.",
      "name": "Their Name",
      "role": "Team Lead",
      "company": "Optional"
    }
  ]
}
```

`testimonials` is optional and currently empty. The homepage section renders only when
this array has entries, so leaving it empty means no empty heading appears. Add quotes
through the CMS (**Add Testimonial** tab) or edit the array directly — **never invent
them**; they must be something a real person actually said.

## Newsletter (Buttondown setup pending)

The signup endpoint is prepared for **[Buttondown](https://buttondown.com/pricing)**,
but the account review and API key are not complete, so Buttondown is not active
yet. Until `BUTTONDOWN_API_KEY` is configured in Vercel, the browser falls back
to the newsletter form's Formspree action. Buttondown accepts personal email
accounts; a business email and custom sending domain are optional.

```
index.html #newsletter-form
   │  POST /api/subscribe  (application/x-www-form-urlencoded)
   ▼
api/subscribe.js  ──►  Buttondown subscriber API
   └─ 404/405/5xx ──► falls back to the Formspree action on the form
```

**Setup:**

1. Create a Buttondown account with your personal email and confirm the
   verification email. A custom sending domain is optional.
2. After the account is approved, create an API key and add it to the Vercel
   project as `BUTTONDOWN_API_KEY`.
3. Redeploy Vercel after adding the environment variable.

The endpoint normalizes email addresses, silently drops the hidden `company`
honeypot, and rate-limits per IP (5 per 10 minutes, best effort per warm
instance). New subscribers receive Buttondown's double opt-in confirmation.

**Existing subscribers:** import only subscribers who have consented, preserving
their unsubscribe state.

The endpoint returns `400` for invalid addresses, `429` for rate limits, and
`503` when Buttondown is not configured or unavailable. In those service-error
cases the browser falls back to the form's Formspree action.

> **Where content and images live:** Neon is the live store for projects, blog
> posts, and testimonials. `/api/content` reads it for the site and CMS. On the
> first database read, the API seeds Neon once from `content.json`; the CMS then
> updates Neon and commits a JSON snapshot to GitHub. Vercel rebuilds the static
> entry pages and social images from that snapshot so direct links and crawlers
> see complete HTML. Vercel Blob stores uploaded image files, and Neon/content
> snapshots store their public URLs. Keep `content.json` as the deployment seed
> and static-page input; it is not the live runtime content source.

### Neon and Vercel Blob setup

Connect the project's Neon database and a **public** Vercel Blob store to the
Vercel project for Production and Preview. Neon provides the database URL
environment variable; the content API recognizes the integration's
`Hardik_portfolio_POSTGRES_URL` / `Hardik_portfolio_DATABASE_URL` names and the
standard `DATABASE_URL` / `POSTGRES_URL` names. Blob must provide
`BLOB_READ_WRITE_TOKEN`. Do not paste these values into source files. After
connecting or changing environment variables, redeploy the project.

The CMS image picker accepts JPG, PNG, WebP, GIF, and AVIF images up to 4 MB.
Uploaded files are public so they can display on portfolio pages. Uploading
needs the CMS administrator password. Removing an entry does not delete its images;
delete those in the Vercel Blob dashboard.

## Local development

Run a static server. Opening `index.html` directly from disk shows no projects or posts, because browsers block `content.json` on `file://`:

```bash
# Python
python -m http.server 8000

# Node
npx http-server . -a 0.0.0.0 -p 8000
```

Then visit http://localhost:8000/.

## CSS build step

Tailwind is compiled **ahead of time**, not loaded from a CDN, so first paint no longer
waits on a runtime compiler.

```bash
npm install          # once, installs build and serverless dependencies
npm run build:css    # regenerates tailwind.css (minified)
npm run watch:css    # optional: rebuild on save while editing markup
```

`tailwind.css` is **committed** for local previews; Vercel also rebuilds it with
`npm run build` on every deploy. Two consequences:

- **If you edit any HTML, re-run `npm run build:css` and commit the result.** A new
  utility class will not exist in `tailwind.css` until you do, and it will silently render
  unstyled.
- If you add a *new page*, add its path to `content` in `tailwind.config.js`, or Tailwind
  will not scan it.

`styles.css` holds the hand-written component classes (`.btn-primary`, `.hero-board`,
`.scope`, `.pinout`, …). It is plain CSS with no `@apply`, so it needs no build.

## Social preview images (OG)

Every project and blog post gets its own 1200×630 preview image at
`images/og/<slug>.png`, so a shared link shows that entry's title instead of the
homepage card. `npm run build:og` generates them.

```bash
npm run build            # css + og images + sitemap + rss
npm run build:og         # just the images and static pages
npm run build:sitemap    # just sitemap.xml
npm run build:rss        # just feed.xml
```

### Printing

`styles.css` ends with an `@media print` block, and `index.html` carries a
`.print-header` identity block that is hidden on screen and shown only on paper.
The block flattens the dark theme onto white, hides the board drawing, the
CAN scope and the footer, forces `.reveal` sections to `opacity: 1` (otherwise
unscrolled sections print blank), and appends external URLs after links so a
printed or saved-to-PDF CV is still actionable.

`verify:static` asserts the rules that actually matter, so a redesign cannot
silently drop them.

### RSS feed

`feed.xml` is a generated RSS 2.0 feed of the blog posts, linked from
`index.html` and `blogs.html` via `<link rel="alternate">`. Items point at the
static `blog-<slug>.html` pages for the same reason the sitemap does: those are
the only URLs whose titles and descriptions are readable without JavaScript.
Regenerate it with `npm run build:rss` after publishing a post.

**Social crawlers do not run JavaScript.** Facebook, X and LinkedIn fetch raw
HTML, so meta tags set at runtime are invisible to them. Because this site renders
everything from `content.json` in the browser, each entry also gets a **generated
static page** — `project-<slug>.html` and `blog-<slug>.html` — with its `og:` tags
baked into the HTML and the slug on `<body data-slug>`. Those are the canonical
URLs, they are what the sitemap lists, and all listing links point at them.
`project-template.html?slug=…` still works for older shared links and sets a
canonical tag back to the static page.

**After adding or renaming a project or post, run `npm run build` and commit the
result** — otherwise the new entry has no preview image and is missing from the
sitemap. The Inter fonts are committed in `assets/fonts/`; without them
the renderer silently produces images with no text, so the script fails loudly
instead.

Each PNG has its editable SVG source saved next to it in `images/og/`. To restyle
the card, change the `card()` function in `scripts/generate-og.mjs` and re-run the
build — the SVGs are outputs, not inputs.

## Verification

Three committed check suites guard the site — run them after any content, markup
or script change:

```bash
npm run verify            # all three suites
npm run verify:static     # dependency-free static audit
npm run verify:api        # serverless API handler checks
npm run verify:dom        # renders every page in jsdom
```

- **verify:static** asserts that every local `href`/`src` resolves, every
  `og:image` exists at 1200×630, the sitemap covers every public URL with no
  `?slug=` entries, every class used in HTML/JS exists in the compiled CSS
  (or is a deliberate JS hook), the CMS targets this repository, and no
  generated page is left behind for a deleted project or post.
- **verify:dom** loads each page in jsdom with its real scripts and asserts
  the rendered result: cards hydrate from `content.json`, static entry pages
  pick their slug up from `<body data-slug>`, empty sections (testimonials,
  GitHub/demo buttons for null links) stay hidden, and no feature
  initialiser throws — jsdom has no canvas/WebGL, so this also proves every
  animation degrades gracefully when a 2D context cannot be created.

## Notes
- The contact and newsletter forms submit asynchronously. The **contact** form posts to its Formspree endpoint. The **newsletter** form posts to `/api/subscribe`; Buttondown signup requires `BUTTONDOWN_API_KEY`, and the browser falls back to Formspree if the service is not configured or available.
- `.github/workflows/build-and-verify.yml` runs the site build and static, API, and DOM checks on pushes and pull requests to `main`. Newsletter update emails are not configured.
- Tailwind is **not** on a CDN anymore. It is compiled to `tailwind.css` and committed — see [CSS build step](#css-build-step). If you add markup using a class that is not already in `tailwind.css`, rebuild before deploying.
- `robots.txt` and `sitemap.xml` are deployed with the site. The CMS pages are disallowed from crawling and are marked `noindex` in their own HTML.
- `images/og-image.svg` is the editable source for the homepage social preview; `images/og-image.png` is what the meta tags point at. **All social images** (homepage + one per entry) are re-rendered by `npm run build:og` — note that Inter must be available or the text silently disappears from the PNG.

## Features

- **Animated board hero** (inline SVG): an ESP32-S3 sends a frame through a CAN transceiver and a twisted pair to a road roller, which moves when the frame arrives.
- **Live CAN scope** (`can-scope.js`): type up to 8 characters and see them encoded as a real 29-bit CAN frame, with bit stuffing and CRC-15. It pauses off screen and shows a still trace when the visitor prefers reduced motion.
- **J1939 ID decoder** (`j1939-decoder.html`, shows five tool cards; each opens alone at its own `#` address, this one at `#identifier`): splits a 29-bit identifier into priority, PGN, source and destination. `?id=18FEF100` links to a result.
- **DM1 fault decoder** (same page, `#dm1`): shows the lamps, SPN, FMI and count in DM1 data. `?dm1=40FF7F020200FFFF` links to a result. SPN names are a short list.
- **Engine fault lookup** (same page, `#fault`): explains an engine fault from its SPN and FMI, with first checks. `?spn=100&fmi=1` links to a result. The engine SPNs and their text are in `engine-faults.js`, which also gives the other tools their SPN names.
- **Trace reader** (same page, `#trace`): reads a PCAN `.trc` file, versions 1.0 to 2.1, in the browser. Shows DM1 and DM2 faults, a fault timeline, message counts, cycle times and bus load. Saves faults as CSV, and takes SPN names from your own CSV. Code: `dm1-trace.js` (reading) and `trace-page.js` (page).
- **Signal plots** (same page, `#signals`): plots signals from the trace with a `.dbc` or `.sym` file. Code: `can-database.js`. `sample-dm1.trc` and `sample-signals.dbc` are invented examples.
- **Offline use** (`offline-worker.js`): after one visit the decoder page opens without internet. The worker covers that page only. A new file used by the page must be added to its `FILES` list; `verify:dom` checks this.
- **Visit counts** (`initVisitCounts` in `app.js`): Vercel Web Analytics, without cookies. Pages count under their own path, decoder tools as `/j1939-decoder/fault`, homepage sections as `/home/projects`. A browser that has opened a CMS page is not counted. Turn it on under Analytics in the Vercel project.
- **Three project case studies** (1 professional + 2 academic): the Ammann Data Logger & Telematics Platform (flagship), Remote-Controlled Multipurpose Robot (nRF24L01), and Smart Garbage Monitoring System (Arduino). Each has a full architecture diagram, a metrics strip driven by whatever keys the project defines, and a click-to-zoom lightbox for supportive images.
- **Three board colours** (green / blue / white, stored as `amber` / `dark` / `light`), persisted in `localStorage`.
- **Experience as a bus**: each role is a node on one two-wire line.
- **Skills as a chip pinout**: choosing a group lights the pins it drives.
- **Latest post / latest project** links in the footer that fill from `content.json`.
- **Live Ahmedabad local time** in the contact section.
- **"What colleagues say" testimonials section** — data-driven from `content.json.testimonials` and hidden entirely while that array is empty. Add real quotes via the CMS.
- **"The role I want next"** block, stating who the site is for.
- **Open-to-work line** in the hero.
- **Achievements** section.
- **Floating back-to-top button**, **scroll progress bar** at top of page, **share-link buttons** per section, **URL hash sync** as you scroll.
- **vCard download** (`hardik-darji.vcf`) — recruiters can one-click add you to their address book.
- **GitHub link section** on every case study linking to your repository.
- **Full SEO**: JSON-LD `Person` schema, Open Graph, Twitter card, canonical URL, favicon, PWA manifest, robots, keywords.
- **Custom OG image** (1200×630 PNG, rendered from an SVG source) so the site previews on LinkedIn / X / Facebook, which ignore SVG.
- **Technical blog posts** on Embedded C, CAN/J1939, testing, CI/CD, fault handling and real-time debugging, auto-populated from `content.json`.
- **Accessibility**: `prefers-reduced-motion` respected, focus management, ARIA labels, semantic HTML, screen-reader-friendly alt text, keyboard navigation.
- **CMS** at `/crm.html` saves content to Neon and updates the GitHub deployment snapshot through authenticated server routes.
- **404 page** with the same theme.
