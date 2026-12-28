# Git Commit Hygiene & Version Control Guidelines

You MUST follow strict Git commit hygiene on every task in this repository:

## 1. Atomic, Single-Purpose Commits
- **One Logical Change Per Commit**: Never bundle unrelated features, bug fixes, refactors, layout redesigns, and build/test updates into a single "catch-all" commit.
- **Minimal Diffs**: Make surgical, minimal edits directly relevant to the issue; avoid unrelated refactorings or unnecessary whitespace adjustments.
- **Stage Selectively**: Stage only the files or hunks (`git add <file>` / `git add -p`) that belong to the specific logical change being committed.
- **Commit As You Go**: When completing a multi-part request, create a separate commit for each distinct feature or fix once its tests pass, rather than waiting to commit everything at the end.
- **Update `CHANGELOG.md` (`[Unreleased]`)**: Every commit — **except documentation-only and agent-rule changes** (`docs` commits, `README.md`, `guide.html`, `compare.html`, `faq.html`, `css/docs.css`, `AGENTS.md`, `GEMINI.md`, `.agents/`) — MUST include a **short**, single-line item bullet (ideally ≤12–15 words, no multi-clause explanations) in the `## [Unreleased]` section of `CHANGELOG.md` under the appropriate [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) category (`Added`, `Changed`, `Deprecated`, `Removed`, `Fixed`, `Security`, or `CI & Maintenance`).
- **Always Pass Tests**: Every commit must leave the repository in a working state where `node tests/cli-runner.js` passes with zero failures.

## 2. Conventional Commits Format
All commit messages MUST follow the [Conventional Commits](https://www.conventionalcommits.org/) specification:

```text
<type>(<optional-scope>): <concise imperative summary>

<optional body explaining the "why" and key implementation details>

<optional footers, e.g. Co-authored-by>
```

### Allowed `<type>` Prefixes
- `feat`: A new user-facing feature, control, visualizer, or hardware capability
- `fix`: A bug fix (e.g., MIDI parsing, key offset mapping, state sync)
- `refactor`: Code restructuring without changing external behavior
- `style`: CSS/layout adjustments, visual polish, or formatting
- `test`: Adding or updating automated tests in `tests/`
- `docs`: Documentation or rule updates
- `chore`: Build scripts, tooling, `.gitignore`, or git hook maintenance

### Recommended `<scope>` Values
- `midi`: Web MIDI connection, SysEx, NRPN, CC, and port management (`js/midi-manager.js`)
- `sysex`: SysEx parser, v2-to-v3 conversion, and `MM2Program`/`MM2Bank` models (`js/sysex-parser.js`)
- `specs`: Parameter definitions and lookup tables (`js/mm2-specs.js`)
- `librarian`: IndexedDB storage and bank management (`js/patch-librarian.js`)
- `ui`: Controls, visualizers, SVG icons, and keyboard (`js/ui-controls.js`, `css/style.css`)
- `editor`: Main synth rack layout, section cards, and app controller (`js/app.js`, `index.html`)
- `chorder`: Firmware v3 Chorder & Scaler engine and audition keyboard integration
- `tests`: Automated test suite and CLI runner (`tests/`)
- `release`: General release tools, or version bumps (`js/version.js`)

### Subject Line Rules
1. Use the **imperative, present tense** ("add", "fix", "refactor", not "added", "fixed", "changes").
2. Keep the subject line **72 characters or fewer**.
3. Do **not** end the subject line with a period.
4. Never use vague subjects like `"First round of changes"`, `"Updates"`, `"WIP"`, or `"Fix bugs"`.

### Body & Detail Rules
1. **Omit body for simple changes:** A one-line subject (plus trailers) is preferred whenever the summary is self-explanatory.
2. **Short bullets for complex changes:** When a body is needed, use concise single-line bullets capturing the main points rather than verbose paragraphs.
3. **Name parameters, not choices:** Refer to affected parameters or concepts (e.g., "unison, and assign mode") without enumerating every option value.
4. **Omit routine housekeeping:** Do not mention `README.md`, `CHANGELOG.md`, or test suite updates in the commit message unless explicitly requested.

## 3. Versioning and Pre-Push Policy
- **Semantic Versioning**: The application follows Semantic Versioning (`MAJOR.MINOR.PATCH`).
- **Single Source of Truth**: The canonical application version is specified in `js/version.js` (`APP_VERSION`).
  - To change or bump the version, edit the `APP_VERSION` string in `js/version.js` and nowhere else.
  - The UI (Settings panel and header badge) loads `App.VERSION` dynamically from `js/version.js`.
  - The `.githooks/pre-commit` hook automatically keeps `package.json` synchronized with `js/version.js`.
- **Git Hooks Configuration (Mandatory)**:
  - Before creating any commit or pushing, verify that repository hooks are enabled by checking `git config --get core.hooksPath`.
  - If `core.hooksPath` is not set to `.githooks`, run `git config core.hooksPath .githooks` before committing or pushing. Never bypass hooks with `--no-verify`.
- **Git Hook Gates (`.githooks/`)**:
  - `.githooks/pre-commit` blocks direct non-merge commits to `release`, keeps `package.json` synced with `js/version.js`, and runs `node tests/cli-runner.js`.
  - `.githooks/commit-msg` enforces Conventional Commits formatting and subject length limits.
  - `.githooks/pre-push` verifies `package.json` and `js/version.js` are in sync when pushing `main`, and on `release` (and `v*` release tags) requires a version bump relative to `origin/release`, a freshly updated `assets/screenshot.png` relative to `origin/release`, and a matching annotated tag `v<APP_VERSION>` pointing to the pushed commit.

## 4. Branching & Release Workflow
- **Branching Strategy**:
  - `main`: Continuous development branch.
  - `release`: Deploy/publish branch.
  - Feature & fix branches: Always create separate branches for fixes and features before merging into `main`.
- **Cutting a Release**: When the user requests a release (e.g., `"bump version and release"`, `"cut release"`, `"prep release"`, `"release new version"`):
  > **HARD GATE — Screenshot Before Release Commit/Tag/Push:** Never commit the release bump, merge to `release`, create a `v*` tag, or push any release refs until `assets/screenshot.png` has been freshly captured and staged (or the user explicitly instructs you to skip the screenshot update for a non-visual patch release). If Chrome DevTools or MicroMonsta 2 hardware is unavailable for capture, STOP and ask the user before proceeding.
  1. Capture a full-page screenshot of the running app using Chrome DevTools after successful MicroMonsta 2 detection and fetch/push: use `emulate` at the app's minimum desktop width (`--min-app-width`, `1200px`, which must be `<= --max-app-width` so there are no side gutters) with `deviceScaleFactor: 1`. Verify `window.innerWidth === 1200` (if browser zoom causes `innerWidth !== 1200`, scale the emulated dimensions by `1200 / window.innerWidth` so CSS `innerWidth` is `1200px` and `scrollWidth === 1200`). Measure `scrollHeight` at that exact `1200px` CSS width, then `emulate` `1200 x scrollHeight` (scaled by the same zoom factor if needed, `deviceScaleFactor: 1`) so `window.innerHeight === scrollHeight` and `footer.audition-footer` sits cleanly in `main.app-main`'s `100px` bottom padding with zero overlap and no extra empty space. Call `take_screenshot` (`fullPage: false`), reset `emulate`, shrink the image to `600px` wide (50% of `1200px`), and save it as `assets/screenshot.png` (PNG for crisp UI rendering; unversioned, always overwriting the previous file).
  2. Ensure `README.md` (`## Screenshots`) embeds `assets/screenshot.png` (e.g., `![MicroMonsta 2 Editor & Patch Librarian](assets/screenshot.png)`), and check whether `README.md` needs updates for any new or substantially redone features (avoid unnecessary style, wording, or minor detail edits).
  3. Bump `APP_VERSION` in `js/version.js` (`.githooks/pre-commit` syncs `package.json` automatically).
  4. Update `CHANGELOG.md` by moving all items from `## [Unreleased]` into a new `## [<APP_VERSION>] - YYYY-MM-DD` section (listing each change as an individual, concise item bullet, and keeping an empty `## [Unreleased]` heading at the top for future commits).
  5. Verify `git status -- assets/screenshot.png` shows `assets/screenshot.png` updated (unless the user explicitly waived the screenshot update), then stage and commit all release changes (`js/version.js`, `CHANGELOG.md`, `assets/screenshot.png`, and `README.md` if updated) together in the release commit on `main` (ensuring `node tests/cli-runner.js` passes).
  6. Merge the `main` branch into the `release` branch.
  7. Create an annotated git tag matching the new version (`git tag -a v<APP_VERSION> -m "Release v<APP_VERSION>"`) on the release commit, push `main`, `release`, and the tag (`git push origin main release v<APP_VERSION>`), and switch back to `main`. Pushing the `v*` tag automatically triggers `.github/workflows/release.yml` to create the GitHub Release and attach `micromonsta2-editor-v<APP_VERSION>.zip` (containing `index.html`, `css/`, `js/`, and `LICENSE` inside a versioned subfolder).
