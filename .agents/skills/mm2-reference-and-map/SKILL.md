---
name: mm2-reference-and-map
description: >-
  Token-efficient MicroMonsta 2 Editor codebase map and compact v3.1 SysEx/MIDI
  CC/NRPN protocol reference. Use this skill instead of reading the large raw
  HTML files in references/ or broadly exploring js/app.js, js/ui-controls.js,
  js/midi-manager.js, and tests/domains/*.test.js when planning or implementing
  fixes and features.
---

# MicroMonsta 2 Reference and Codebase Map

Load only the reference file needed for your current task:

- **Codebase architecture, symbols, and test domains:** read
  [codebase-map.md](./references/codebase-map.md) first, then use targeted
  `rg -n` plus bounded `read_file` (`StartLine`/`EndLine`) on the exact symbol.
- **Firmware v3.1 SysEx, NRPN, and MIDI CC protocol:** read
  [v31-protocol-reference.md](./references/v31-protocol-reference.md) instead of
  opening [SYSEX_USER_GUIDE.html](../../../references/SYSEX_USER_GUIDE.html) or
  [MIDI_CC_NRPN.html](../../../references/MIDI_CC_NRPN.html).

## Token-Saving Workflow Rules

1. Do **not** read whole files for large sources (`js/app.js`,
   `js/ui-controls.js`, `js/midi-manager.js`, `js/editor-panels.js`,
   `js/librarian-ui.js`, `js/wavetable-engine.js`, `js/wavetable-ui.js`,
   `index.html`, `css/style.css`, or `tests/domains/*.test.js`).
2. When updating [CHANGELOG.md](../../../CHANGELOG.md), read only `StartLine: 1,
   EndLine: 35` to locate `## [Unreleased]`.
3. Only read [SYSEX_PARAMETER_VALUES.html](../../../references/SYSEX_PARAMETER_VALUES.html)
   via `rg` or a small HTML-strip script if you need an exact screen-label text
   not already present in `js/mm2-specs.js`.
4. Follow `.agents/rules/testing.md` and `.agents/rules/git-hygiene.md`: verify
   every change with `node tests/cli-runner.js` (0 failures) and keep one logical
   change per commit.
