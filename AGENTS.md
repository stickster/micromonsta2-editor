# Agent Guidelines: MicroMonsta 2 Editor and Patch Librarian

This repository contains a browser-based hardware editor, patch librarian, and duplicate manager for the [Audiothingies MicroMonsta 2](https://audiothingies.com/) synthesizer (firmware v3.1+).

## Canonical Project Rules

All agents working in this repository MUST follow the shared, agent-agnostic rules in `.agents/rules/`:

- **Architecture and Tech Stack:** [`.agents/rules/architecture.md`](.agents/rules/architecture.md) — Pure Vanilla HTML5/CSS3/ES2022+, zero build step, zero external dependencies, strict script load order in `index.html`, and global namespace integrity.
- **Hardware and MIDI Protocol:** [`.agents/rules/mm2-protocol.md`](.agents/rules/mm2-protocol.md) — Mandatory **Forward-Only Firmware Policy** (v3.1+ target only; no backward-compatibility modes, UI gating, legacy NRPN maps, or SysEx downgrades; only one-way legacy patch import/conversion and outdated-hardware update redirects), 216-byte single-layer SysEx dumps, 7-bit/14-bit NRPN control, display-only timbral mode detection, and hardware-only combi/system limitations.
- **Testing & Verification:** [`.agents/rules/testing.md`](.agents/rules/testing.md) — Run `node tests/cli-runner.js` (0 failures required) and add regression tests to `tests/test-suite.js`.
- **Git & Versioning Hygiene:** [`.agents/rules/git-hygiene.md`](.agents/rules/git-hygiene.md) — Atomic commits, Conventional Commits format, minimal diffs, a short `CHANGELOG.md` (`[Unreleased]`) entry on every non-docs commit, and `js/version.js` as the single source of truth for Semantic Versioning.
- **Issues and Bug Reporting:** [`.agents/rules/issues.md`](.agents/rules/issues.md) — Actionable bug and feature report structure, duplicate and hardware-limitation checks, and automated triage alignment.

## Essential Quick Reference

- **Verify changes:** `node tests/cli-runner.js` (or `npm test`)
- **Atomic commits (default):** When given a list of fixes or features, implement, test, update `CHANGELOG.md` (except docs-only changes), and commit **each item individually** in sequence by default rather than bundling them into one commit (unless the user explicitly asks to combine or wait).
- **Firmware policy:** Target only the latest firmware (v3.1+); never add backward-compatibility modes, UI hiding, legacy NRPN maps, or downgrade exports (see `.agents/rules/mm2-protocol.md`).
- **Git hooks:** Before committing or pushing, verify `git config --get core.hooksPath` is `.githooks` (run `git config core.hooksPath .githooks` if not set).
- **Changelog:** Add a short, single-line bullet (15 words or fewer) to `## [Unreleased]` in `CHANGELOG.md` for every commit except documentation-only and rule-only changes (`docs`, `guide.html`, `compare.html`, `faq.html`, `README.md`, `AGENTS.md`, `.agents/`).
- **Filing issues:** Follow `.agents/rules/issues.md` and `.github/ISSUE_TEMPLATE/` (check duplicates and hardware limits first; omit `triage:*` labels).
- **Versioning:** Only bump `APP_VERSION` in `js/version.js`; `.githooks/pre-commit` syncs `package.json` automatically.
- **Model-specific instructions:** See `GEMINI.md` when running as Google Gemini / Gemini CLI.

## Multi-Part Requests and Atomic Commits

1. Break multi-item requests (bulleted lists, multiple UI fixes, or mixed bugfix and feature tasks) into one logical change per commit.
2. Complete each item's code, CSS, test updates, `CHANGELOG.md` bullet (skipped for documentation-only changes), and `node tests/cli-runner.js` verification, then commit it before starting the next item.
3. Keep commit messages concise (Conventional Commits subject of 72 characters or fewer, omitting unnecessary body prose) and do not rewrite history to lump independent items together.
