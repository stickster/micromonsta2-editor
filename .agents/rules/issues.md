# Issue and Bug Reporting Guidelines

All agents filing GitHub issues on behalf of a user or after discovering defects in code MUST follow these rules so issues pass automated triage (`.github/workflows/gemini-triage.yml`) and provide enough context for `.github/workflows/gemini-assist.yml` or a human contributor to implement a fix.

## 1. Pre-Filing Checks

- **Check for Duplicates:** Search existing issues (`gh issue list --state all`) before creating a new one. If a matching open issue already exists, add new reproduction details or technical findings as a comment rather than opening a duplicate.
- **Check Hardware Limitations:** Review [`.agents/rules/mm2-protocol.md`](mm2-protocol.md) first. Do not file issues requesting remote MIDI/SysEx editing or reading of hardware-only settings (combi definitions, global system settings, custom wavetables, microtuning tables, or remote switching between Monotimbral, Bitimbral, and Combi modes).
- **Automated Triage Side Effects:** Opening an issue triggers `.github/workflows/gemini-triage.yml`, which evaluates the issue and may automatically dispatch `.github/workflows/gemini-assist.yml` to open a pull request. In interactive sessions, confirm with the user before creating an issue unless explicitly instructed to file one.

## 2. Actionable Bug Reports

Use the structure from `.github/ISSUE_TEMPLATE/bug_report.yml` and include every item below:

- **Title:** Specific, concise summary naming the symptom and affected subsystem (e.g., `Live Sync sends wrong NRPN MSB for Part B filter cutoff`).
- **Environment:**
  - App version (`APP_VERSION` in `js/version.js`) and commit SHA if running from a local git checkout.
  - MicroMonsta 2 firmware version (`v3.x`, `v2.x`, or `No hardware connected / Offline`).
  - Browser and OS (or Node.js version for CLI/test failures).
  - MIDI connection type (USB or DIN/TRS) and active timbral mode (Monotimbral, Bitimbral, or Combi).
  - Runtime flags: whether Live Sync is enabled and whether multiple browser windows are open.
- **Minimal Reproduction Steps:** Numbered steps from a known starting state (or exact CLI/test command).
- **Expected vs. Actual Behavior:** Concrete description of what should happen and what happened instead.
- **Technical Evidence:** Console errors, failing test output, captured SysEx hex bytes or NRPN/CC messages, and for code-discovered bugs, exact file paths, symbol names, and line numbers.
- **Acceptance Criteria:** Observable fix criteria and the target regression test file under `tests/domains/*.test.js`.

## 3. Actionable Feature Requests and Enhancements

Use the structure from `.github/ISSUE_TEMPLATE/feature_request.yml`:

- **Problem or Motivation:** Describe the user workflow gap or pain point.
- **Proposed Behavior:** Describe the desired behavior while respecting [`.agents/rules/architecture.md`](architecture.md) (pure vanilla HTML5/CSS3/ES2022+, zero build step, zero external dependencies) and [`.agents/rules/mm2-protocol.md`](mm2-protocol.md).
- **Scope and Acceptance Criteria:** State what is in scope, explicit non-goals, affected modules (if known), and expected test coverage in `tests/domains/*.test.js`.

## 4. Filing Command and Labels

- Create issues with `gh issue create`:
  ```sh
  gh issue create --title "<concise title>" --label "bug" --body "<structured body>"
  ```
  Use `--label "enhancement"` for feature requests.
- **Never apply `triage:*` labels manually** (`triage:needs-info`, `triage:ready-for-fix`); those labels are managed exclusively by `.github/workflows/gemini-triage.yml`.
