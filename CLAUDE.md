# CLAUDE.md — Portfolio Web Design Instructions

## 1. Skill Discovery & Selection Protocol (Run First)
Before designing, refactoring, or writing any portfolio code:
1. Inspect available skills in `.claude/skills/`, `~/.claude/skills/`, or any skill registry provided in the workspace.
2. Select ONLY skills relevant to this portfolio and the user's engineering domain:
   - **Frontend / UI / Design Systems:** layout grids, typography, responsive breakpoints, accessibility (WCAG AA), motion/reduced-motion.
   - **Embedded & Systems Storytelling:** architecture diagrams, telemetry/data-viz components, technical case-study structure.
   - **SEO & Performance:** static asset optimization, Lighthouse targets, semantic HTML, metadata.
3. Explicitly list which skills were matched (and why) in a brief pre-flight note before modifying files. If a skill conflicts with a hard constraint below, follow the hard constraint and note the trade-off.

## 2. Persona & Positioning
- Present the portfolio as a **Senior Embedded & Systems Software Engineer** specializing in safety-relevant off-highway firmware, industrial buses (CAN, J1939, CANopen, LIN, CAN FD), verification/CI (Cantata, MISRA C, Azure DevOps), and practical ESP32/Linux telematics prototypes.
- Keep tone technical, grounded, and verifiable—avoid inflated marketing buzzwords.
- Respect confidentiality boundaries: summarize internal/employer work as architectural outcomes, protocols, and tooling rather than leaking proprietary source code, internal schematics, or restricted customer data.

## 3. Visual & Layout Standards
- **Information hierarchy:** Hero value proposition -> Featured Case Studies -> Capabilities Matrix -> Architecture/Tooling Deep Dives -> Contact/Links.
- **Scannability:** Use concise cards, spec tables, tags (e.g., `J1939`, `MISRA C:2012`, `ESP32-S3`), and expandable technical notes instead of dense paragraphs.
- **Color & typography:** High-contrast dark or crisp light engineering theme with clear monospace accents for bus IDs, commands, and metrics.
- **Responsiveness:** Mobile-first layout tested at `375px`, `768px`, and `1280px+`; zero horizontal overflow.

## 4. Core Sections & Content Rules
- **Case Studies:** Every project card must include: Problem, Constraints/Standards, Architecture/Stack, Verification/Result, and Artifacts (links, diagrams, repos).
- **Interactive / Visual Elements:** Prefer clean SVG block diagrams, signal/pipeline flows, and lightweight charts over heavy video embeds.
- **Accessibility:** Semantic landmarks (`<main>`, `<nav>`, `<article>`), keyboard-navigable filters, visible focus rings, and `alt` text on all diagrams.

## 5. Coding & Output Rules
- **Full files only:** Always output complete files without skipping lines, omitting imports, or using `// ...` placeholders.
- **Type safety & hygiene:** Strict TypeScript (if TS/React), no unused dependencies, no inline secrets, deterministic CSS tokens.
- **Verification before finish:** Run build, lint, and type-check commands and report exact pass/fail status.

## 6. File & Change Scope
- Do not modify unrelated config files, lockfiles, or deployment workflows unless requested.
- When proposing a major visual redesign, provide a concise component map first, then implement.
