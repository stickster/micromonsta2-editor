# Changelog

All notable changes to the **MicroMonsta 2 Editor & Patch Librarian** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

---

## [0.12.3] - 2026-12-29

### Added
- **Editor:** Add keyboard section navigation shortcuts (`1`-`0`, `` ` ``) with cycling.
- **Editor:** Add `Esc` shortcut to defocus active controls.

### Changed
- **UI:** Change MIDI Panic shortcut from Esc to `!`.

### Fixed
- **UI:** Fix Lowpass 1-4 filter graph slopes and resonance peaks.

---

## [0.12.2] - 2026-12-29

### Added
- **Editor:** Add confirmation dialog to patch memory M1-4 Clear button.
- **Editor:** Add Reset All button under Memory Backups to clear stored memories.

### Changed
- **Editor:** Hide on-screen keyboard footer outside the Editor view.

---

## [0.12.1] - 2026-12-28

### Added
- **MIDI:** Add persistent auto Live Sync checkbox to connect dialog and Editor Preferences.
- **Editor:** Add whole-FX section memory covering Delay, Reverb, Chorus, EQ, Morph, and Pan.
- **Editor:** Warn when loading incompatible oscillator algorithm memories across Osc 1 and Osc 2/3.
- **Editor:** Add .mmate JSON memory backup save and load in Editor Preferences.
- **Editor:** Add 12-slot element memories with shared dialog and clipboard icons.

### Changed
- **Editor:** Include `PARAM_MAP` parameter label dicts in `.mmate` backup sections.
- **Editor:** Use labeled dictionary schema (v2) for `.mmate` memory backup files.
- **Editor:** Highlight clipboard memory icons using the active Part color.
- **Editor:** Display element memory slots in a single-column row layout.

### Fixed
- **Editor:** Clarify target subtitle in the element memory dialog.

### Removed
- **Editor:** Remove standalone Lag generator memory slot bank and tests.
- **Editor:** Remove parameter summary sub-labels below element memory slot names.
- **Editor:** Remove legacy S1-S8 arpeggiator memory strip and tests.

---

## [0.12.0] - 2026-12-28

### Added
- **Wavetables:** Add Play Slices toggle left of Note knob to gate click-hold audition.
- **Wavetables:** Allow inline renaming of wavetables in Local Library.
- **Wavetables:** Add Save to New option to the overwrite confirmation dialog.
- **Wavetables:** Add separate Undo/Redo history, popover list, and independent level setting.
- **UI:** Add light, dark, and system theme support with Editor Preferences selector.
- **Wavetables:** Add direct USB-MIDI wavetable upload with mipmap encoding and recovery locking.
- **Wavetables:** Add slice keyboard shortcuts and dedicated view-aware shortcuts help dialog.
- **Wavetables:** Prompt for confirmation before overwriting an existing library wavetable.

### Changed
- **Wavetables:** Combine Waveform and Harmonics buttons into one spaced mode toggle.
- **UI:** Various cleanups and fixes.
- **Wavetables:** Support Select All when marking or unmarking keyframes.
- **Wavetables:** Leave all keyframes unmarked when importing a WAV file.

### Fixed
- **Wavetables:** Keep Local Library search input focused during live filtering.
- **Tab Sync:** Avoid unreachable follower state on `file://` origins or when sync is disabled.
- **MIDI:** Run full firmware probe when clicking Test Connection on follower tabs.
- **MIDI:** Refresh Hardware System settings, firmware ID, and wavetable names on reconnect.

---

## [0.11.3] - 2026-12-28

### Added
- **Librarian:** Support `Delete` and `Backspace` keys to delete selected patches with undo.
- **MIDI:** Add hardware-bounded Program (`000`–`299`) and Combi (`00`–`99`) EEPROM range helpers.

### Changed
- **UI:** Remove `0x` hex protocol codes from user-facing markup and tooltips.
- **Librarian:** Split Hardware EEPROM into Read to Bank and Write to Synth for Programs/Combis.
- **Librarian:** Neutralize Manage Duplicates button color and move .syx import/export to toolbar end.
- **UI:** Remove horizontal divider lines below panel headers.
- **UI:** Center audition keyboard octave indicator at `Oct 0` instead of `Oct 3`.

### Fixed
- **Librarian:** Read Bank 3 and 4 COMBI A/B parts via `0x64` in order.
- **Editor:** Clear modified parameter highlights after Fetch or Push operations.
- **Editor:** Keep Editor unchanged and mark Modified on HW patch change without Live Sync.
- **Librarian:** Stop injecting hardware panel patch changes into the active bank.
- **UI:** Highlight LFO, Mod Matrix, and Mult badges on slot drag-and-drop.
- **MIDI:** Keep Live Sync disabled when dismissing activation dialog with Esc.
- **UI:** Enlarge app header brand title, color "Mate" orange, and add left logo.

---

## [0.11.2] - 2026-12-27

### Changed
- **SEO:** Update canonical, metadata, sitemap, and README URLs to `https://monstamate.com/`.
- **Docs:** Split Comparison chart into single-feature rows and clarify Summary.
- **Docs:** Update Comparison chart to compare against AudioThingies Web Editor.

---

## [0.11.1] - 2026-12-26

### Added
- **Docs and SEO:** Add How-To Guide, Comparison, and FAQ pages for search discoverability.

### Changed
- **Brand and SEO:** Rebrand application to MonstaMate and sync JSON-LD metadata.
- **Docs and SEO:** Expand `sitemap.xml` and link guide, comparison, and FAQ pages.
- **Settings:** Move About card to the top of the left Settings column.
- **UI:** Add Guide, Comparison, and FAQ links to the shortcuts dialog footer.

---

## [0.11.0] - 2026-12-26

### Added
- **Protocol:** Add full MicroMonsta 2 v3.1+ SysEx support.
- **COMBI:** Add COMBI mode detection, Part A/B routing, MPE zone support, and Editor COMBI bar controls.
- **Settings:** Add Hardware System settings panel with live NRPN editing and `NRPN + SysEx` feedback prompt.
- **Librarian:** Add hardware EEPROM program and COMBI read/write transfers.
- **Editor:** Add global Randomize and Mutate actions, draggable ADSR envelope handles, Compare diff hover highlights, Part A/B unsaved-edit indicators, and per-slot Mod Matrix bypass.
- **Wavetables:** Add hold-to-sound waveform auditioning with Note and Volume knobs, clickable 33-slice waterfall, and Select All slice transforms.
- **UI:** Add `?` keyboard shortcuts header button and Part A/B Memory drag tooltips.

### Changed
- **Settings:** Rearrange Settings columns (`MIDI Hardware`, `Editor Preferences`, and `About` on the left; `Hardware System` on the right), remove redundant manual channel/mode selectors, and auto-sync channel from hardware `0x48` and `2049`.
- **Editor & UI:** Dim inactive Mod Matrix rows and disabled Chord controls, organize Mod Matrix menus with optgroups, compact Oscillator/Part labels, and clear Compare highlights during Live Sync.
- **Wavetables:** Tightened waveform editor canvas height and spelled out Keyframe toggle labels.
- **Firmware:** Surface updater prompt cleanly on outdated `0x7F` or legacy v2/v3.0 dumps.
- **Tooling & Docs:** Update v3.1 protocol rules, add codebase map skill, and add `--domain`/`--list` flags to `tests/cli-runner.js`.

### Fixed
- **MIDI:** Queue Part A/B dump requests in FIFO order, exit Standby reliably on load/reload probes, and keep Settings Channels telemetry synced when moving the hardware MIDI channel knob.

---

## [0.10.0] - 2026-12-21

### Added
- **Firmware:** Add MicroMonsta 2 firmware v3.1+ support and one-way v3.0 SysEx import upgrade.
- **MIDI:** Add firmware version and wavetable name queries plus MPE per-channel NRPN routing.
- **Wavetables:** Add Wavetables tab with local 33 x 512 creator, slice editor, auditioner, library, and WAV export.
- **UI:** Add oscillator waveform visualizer with live hardware wavetable names and slice readout.
- **Docs:** Add GitHub issue templates and agent issue-filing guidelines.

### Changed
- **UI:** Move Oscillator 2 and 3 wavetables into a submenu and unify algorithm menus across Oscillators 1 through 3.
- **MIDI:** Require firmware v3.1+ for hardware writes and Live Sync, redirecting older firmware to the official updater.
- **Librarian:** Disable Part B loader buttons in Monotimbral mode.
- **Docs:** Update README structure and agent rules for forward-only v3.1+ support and `.githooks`.

### Removed
- **SysEx:** Remove legacy firmware v2 runtime compatibility mode, v2 NRPN tables, and downgrade exporters.

---

## [0.9.1] - 2026-12-14

### Added
- **Editor:** Warn before switching to monotimbral mode when fetching Part B.

### Fixed
- **UI:** Align header firmware badge colors with the app palette.

---

## [0.9.0] - 2026-12-14

### Added
- **UI:** Add favicon.
- **UI:** Add keyboard shortcuts popup bound to `?`. 
- **Keyboard:** Improve shortcuts.

### Changed
- **Settings:** Redesign Settings for less slop and more readability.
- **UI:** Replace header version badge with a GitHub repository icon link.
- **Keyboard:** Improve user visual feedback.

### Fixed
- **Editor:** Restore oscillator and noise mixer levels properly after toggling solo/mute.
- **UI:** Hide firmware version indicators when MicroMonsta 2 hardware cannot be accessed.
- **Keyboard:** Move MIDI Panic shortcut to `Esc` with Panic button flash feedback, and remove `O` and `L` note playback.

---

## [0.8.2] - 2026-12-11

### Changed
- **UI:** Apply matte anodized hardware faceplate palette, silkscreen headers, and OLED visualizer graticules.
- **UI:** Remove glow halos, emojis, and contrast issues while unifying radii and transitions.

---

## [0.8.1] - 2026-12-08

### Fixed
- **Editor:** Fix uncaught `LAY_NAME_1` parameter error when editing patch name input.

### Changed
- **Architecture:** Modularize editor, librarian, keyboard, history, and memory controllers and deduplicate internal helpers.
- **Release:** Update application screenshot and enforce screenshot updates in release hooks.

---

## [0.8.0] - 2026-12-07

### Added
- **Editor:** Add 8-slot Arpeggiator/Sequencer memory storage (`S1`–`S8`) with store, load, copy, and clear.
- **Editor:** Clear an individual M1-M4 memory slot with confirmation by dragging it onto the Clear button.

### Changed
- **UI:** Left-justify Knobs section labels (`F`, `Q`, `M`, `E1`–`E4`) with muted grey styling.
- **UI:** Add clear GitHub reference to version badge in app header.

### Fixed
- **Editor:** Ensure `S1`–`S8` arp/seq memory buttons reflect populated storage state at load time.
- **Editor:** Prompt a confirmation dialog before overwriting a non-empty memory (`M1`–`M4`) or arp/seq (`S1`–`S8`) slot.
- **Editor:** Label arp/seq step changes as `Step N` and `Step N Mod` in Undo/Redo history.

---

## [0.7.2] - 2026-12-04

### Added
- **SEO:** Add Google Search Console site verification file (`googled76ea756bb53cd40.html`).

---

## [0.7.1] - 2026-12-04

### Added
- **SEO:** Add Open Graph, Twitter Card, canonical URL, JSON-LD structured data, `robots.txt`, and `sitemap.xml` to improve search discoverability.

### Fixed
- **UI:** Track latched arp notes per part and resend remaining notes as a new arp selection when turning off a note on the piano keyboard.
- **UI:** Disable Chord 2-7 dropdowns when the Chord Expand toggle is off.

---

## [0.7.0] - 2026-11-20

### Added
- **Editor:** Show compact history popup (up to 15 actions) on Undo/Redo click-and-hold.
- **Editor:** Show last undo-able and redo-able action in Undo/Redo tooltips.

### Fixed
- **UI:** Close inline knob value editor when double-clicking knob to reset.
- **Editor:** Escape bank and program names in librarian and duplicate modal HTML.
- **Editor:** Target clicked oscillator in mute/solo buttons and pass slot to `resetAuditionLatch`.
- **MIDI:** Guard fresh-session channel migration and cancel probes on port disconnect.
- **Tab Sync:** Transition initial fallback leadership from `null` to `false` when lease is held.

### Changed
- **Editor:** Decompose librarian, settings, and DOM guards in app controller.
- **Editor:** Decompose MIDI event binding, drag-drop wiring, panels, and program bar.
- **Editor:** Unify app state, storage, undo/redo, incoming param, and drag helpers.
- **UI:** Decompose arp sequencer and audition keyboard, and remove dead section-card code.
- **UI:** Extract shared SVG, parameter, and interaction primitives in UI controls.
- **MIDI:** Modularize `MidiManager` port binding, message routing, and remote probe handling.
- **Librarian:** Clean up PatchLibrarian and TabSyncManager helpers and error logging.
- **SysEx:** Clean up parameter specs, SysEx parser helpers, and bank utilities.

---

## [0.6.2] - 2026-11-17

- **UI:** Add copyright and MIT License link in Settings dialog.
- **UI:** Apply Part B orange theme to active controls and purple to knob assignment labels.
- **MIDI:** Deduplicate identically named MIDI ports in port lists.
- **UI:** Separate Part A/B latch and arpeggiator/sequencer piano state with part-matched note and chorder highlight colors.
- **CI:** Add versioned cache-busting query strings to CSS and JS assets in `index.html`.

---

## [0.6.1] - 2026-11-17

- **UI:** Persist audition piano notes under arpeggiator latch, allow unlimited notes while arpeggiator is enabled, and reset piano on arpeggiator/arp-latch disable.
- **UI:** Enforce part voice limits (6/12V), unison, and assign mode on audition piano.
- **UI:** Display 3-octave audition piano with QWERTY keys playing the middle octave.
- **CI:** Add `/rebase` PR comment workflow with fork support, conflict reporting, and `--force-with-lease` safety.

---

## [0.6.0] - 2026-11-17

- **UI:** Set desktop `--min-app-width` (`1200px`) and `--max-app-width` (`1600px`) consistently across all display densities and update release screenshot.
- **UI:** Support view-aware M1–M4 drag-and-drop (Editor load, Librarian add/replace with confirmation, and drop tips).
- **UI:** Require double-click instead of single-click on a Librarian bank tab title to rename it inline.
- **UI:** Support Librarian multi-select, cross-bank/bank-duplicate drag-and-drop, copy-on-drop, and undo/redo.
- **UI:** Add consistent floating drop tips across all Editor drag-and-drop targets.
- **UI:** Display compact labels (`<-1`, `>+1`, `Cho`, `Rnd`) on closed sequencer step selectors and include `< -1`/`> +1` in Note randomization.
- **UI:** Prevent `#prog-name-input` from acting as a drag-and-drop target.

---

## [0.5.0] - 2026-11-15

### Added
- **UI:** Bind `!` key to trigger MIDI Panic mode.
- **UI:** Add a `Clear` button to the right of patch memories `M1`–`M4` to clear all stored memory slots.
- **UI:** Dragging a Part in Init state onto a memory slot (`M1`–`M4`) clears that memory slot.

### Changed
- **UI:** Replace all remaining browser `confirm()` and `alert()` calls with app-styled `<dialog>` modals (`#app-confirm-dialog` and `#app-alert-dialog`).
- **UI:** Give all toggle buttons in interface consistent style.
- **UI:** Replace the editor sync status badge text with single-color outline SVG icons using existing theme colors.
- **UI:** Reorganize `SEQUENCER` toolbar into `Note` and `Mod` sections, and replace `Copy to all` with drag-only `Copy` (`All`, `Note`, `Mod`) drop targets.
- **UI:** Create Bank now creates a bank tab button immediately and enters inline rename mode without a browser `prompt()` dialog.
- **UI:** Removed redundant Rename Bank and Delete Bank toolbar buttons (bank tabs provide inline rename and `✕` delete).

- **UI:** Make librarian bank tab titles directly editable on single-click with Enter/Escape handling.
- **Sync:** Skip Fetch/Push/Ignore dialog on Live Sync activation or verified reconnect when hardware and editor patches already match.

### Fixed
- **UI:** Remove wasted space in the audition keyboard footer.
- **UI:** Reset global latch and held audition notes on Fetch, Arp enable, or MIDI connection drop/restore.
- **Sync:** Preserve `Synced with MM2` status when disabling Live Sync instead of immediately marking the patch as `Modified`.
- **UI:** Remove focus from buttons, knobs, and selectors after interaction so QWERTY keyboard piano notes do not highlight or re-trigger previous controls.

### CI & Maintenance
- **CI:** Add release workflow to publish a minimal runtime `.zip` (`index.html`, `css/`, `js/`, `LICENSE`) on `v*` tags.
- **Tests:** Split monolithic `tests/test-suite.js` into domain-focused files under `tests/domains/` with shared harness in `tests/test-helpers.js`.

---

## [0.4.4] - 2026-11-14

### Changed
- **UI:** Link header and settings app version badges to the GitHub repository.

### CI & Maintenance
- **CI:** Instruct `gemini-triage` and `gemini-review` workflows to fetch full issue/PR details and post comments/reviews via `gh` CLI.
- **CI:** Add `workflow_dispatch` handoff from `gemini-triage` to `gemini-assist` for actionable issues.
- **CI:** Authenticate `gh` CLI via `gh auth login --with-token` before running Gemini CLI so `gh` remains authenticated despite shell env var redaction.
- **CI:** Unset `GH_TOKEN`/`GITHUB_TOKEN` during `gh auth login --with-token` so `gh` stores credentials cleanly.

---

## [0.4.3] - 2026-11-14

### Changed
- **UI:** Dim and disable Oscillator Shape knobs when Algorithm is Sine, Sine Full, or Sine Half.

### Documentation & Maintenance
- Require capturing a full-page Chrome DevTools screenshot shrunk to 50% as `assets/screenshot.png` in every release commit.
- Added app screenshot to `assets/screenshot.png` and embedded it in `README.md`.
- Expanded the `Features` section in `README.md` to highlight core capabilities and usability.

### Fixed
- **UI:** Disallow `-` during direct numerical entry on unipolar knobs whose visible range is non-negative.
- **UI:** Disallow non-numeric keystrokes (other than digits, `+`, `-`, `Home`, `End`, arrows, `Backspace`/`Delete`/`Tab`, `Esc`, and `Enter`) during knob numerical entry.
- **UI:** Support `Home` and `End` keys to set min/max during knob numerical entry as well as when a knob is focused.
- **UI:** Allow typing `-` (negative numbers) during direct numerical entry on bipolar knobs without triggering knob key-stepping.
- **UI:** Use visible scale (not internal offset values) and clamp out-of-range inputs in knob numerical entry.
- **UI:** Deactivate knob numerical entry on Enter/blur, support arrow-key stepping while focused, and reset on Alt/Opt-click (updated knob tooltip).
- **UI:** Step all knobs (including 0–255 Cutoff) by `+1`/`-1` on arrow keys.
- **UI:** Step focused `<select>` dropdowns with arrow keys instead of opening the native menu.

---

## [0.4.2] - 2026-11-13

### Changed
- **UI:** Allow the Chorder & Scaler Engine panel to grow vertically to fill space.

### Fixed
- **Keyboard:** Ignore `Cmd`/`Ctrl`/`Alt` modifier key combinations in QWERTY piano `keydown` handler so browser shortcuts like `Cmd+L` work normally.

---

## [0.4.1] - 2026-11-13

### Changed
- **UI:** Refactor: Rearranged panels; improved space efficiency in Math, Chord, and Oscillator panels; improved Envelope readability.

---

## [0.4.0] - 2026-11-13

### Added
- **Mod Matrix:** Made source and destination controls draggable between slots with Undo/Redo.
- **Math:** Added reset buttons to Multiplier 1 and 2 panels.
- **Modulation:** Enabled dragging LFOs, Envs, and Multipliers onto destination controls.

### Changed
- **Specs:** Formatted all lookup tables, SysEx byte arrays, and parameter definitions for readability.
- **Specs:** Standardized indentation and spacing inside `js/mm2-specs.js`.

### Fixed
- **Editor:** Made Init button an atomic undoable step preserving history.
- **Modulation:** Removed redundant copy/paste buttons from LFOs and mod matrix slots.
- **Mod Matrix:** Restored Init-patch slot defaults when resetting the whole matrix.
- **Editor:** Preserved Undo/Redo history after pushing a patch to hardware.
- **Filter:** Prevented `NaN` SVG coordinates at self-oscillation (cutoff 170, resonance 127).

---

## [0.3.0] - 2026-11-13

### Added
- **MIDI:** Added MIDI Panic button (All Notes Off CC 123) beside Mod wheel.
- **Filter:** Made filter graph peak dot draggable for cutoff and resonance.

### Changed
- **Editor:** Made patch rewrite on Fetch an atomic undoable step.
- **UI:** Brightened Panic button on click instead of hover.
- **Filter:** Moved Cutoff and Resonance knobs beside a taller response curve.
- **UI:** Redesigned rotary knobs with centered readouts and ring dots.

### Changed
- **Specs:** Formatted all lookup tables, SysEx byte arrays, and parameter definitions for readability.

### Fixed
- **Oscillators:** Cancelled opposite solo/mute state when toggling a single oscillator.
- **UI:** Moved Keys legend next to the left side of the keyboard.
- **Editor:** Disabled Compare mode while Live Sync is active.
- **Editor:** Shortened Live Sync disabled notification text.
- **LFO:** Placed LFO speed knob next to the mode selector.

### Documentation & Maintenance
- Documented `CHANGELOG.md` commit requirement in `AGENTS.md`.

---

## [0.2.1] - 2026-11-13

### Changed
- **Editor:** Replaced browser push confirmation with an in-app dialog and toast notifications.
- **MIDI:** Prompted to fetch, push, or ignore on every hardware connection.
- **UI:** Unified connection sync dialogs into a shared `#sync-action-dialog`.
- **Editor:** Simplified hardware load popup to omit Part A/B and patch name.

### Changed
- **Specs:** Formatted all lookup tables, SysEx byte arrays, and parameter definitions for readability.

### Fixed
- **MIDI:** Probed hardware when selecting a new MIDI Input port.
- **UI:** Removed port names from the connection status indicator.
- **MIDI:** Probed hardware after Ignore or Push to exit `Standby`.
- **Editor:** Activated Live Sync only after Fetch or Push succeeds.
- **Editor:** Cleared `Sync Failed` status when MIDI connection is restored.
- **Editor:** Showed fetch notifications on outcome rather than attempt.
- **Editor:** Updated `Synced` status to `Sync Failed` on connection loss.
- **MIDI:** Reset responsiveness before port changes and probed Output port selection.
- **MIDI:** Showed port-change notifications on probe outcome rather than attempt.
- **MIDI:** Automatically probe MicroMonsta 2 hardware on initial app load, reconnect, and sync dialog dismissal so connection status exits `Standby` without waiting for manual interaction.
- **Sync:** Prevented patch sync state and `#editor-sync-badge` indicator from showing `Synced` when MIDI connection mode is not `Connected`, introducing the `offline` (`Not Synced (Offline)`) state.
- **MIDI:** Gated Fetch/Push in `#sync-action-dialog` until hardware responds and retried reconnect probes so USB-powered MM2 units can finish booting.

### Documentation & Maintenance
- Restored standard `## [Unreleased]

### Added
- **Editor:** Add 8-slot Arpeggiator/Sequencer memory storage (`S1`–`S8`) with store, load, copy, and clear.
- **Editor:** Clear an individual M1-M4 memory slot with confirmation by dragging it onto the Clear button.

### Changed
- **UI:** Left-justify Knobs section labels (`F`, `Q`, `M`, `E1`–`E4`) with muted grey styling.

### Fixed
- **Editor:** Ensure `S1`–`S8` arp/seq memory buttons reflect populated storage state at load time.
- **Editor:** Prompt a confirmation dialog before overwriting a non-empty memory (`M1`–`M4`) or arp/seq (`S1`–`S8`) slot.
- **Editor:** Label arp/seq step changes as `Step N` and `Step N Mod` in Undo/Redo history.` workflow in `CHANGELOG.md` and `.agents/rules/git-hygiene.md`.
- Required short, single-line `CHANGELOG.md` bullets in `.agents/rules/git-hygiene.md`.

---

## [0.2.0] - 2026-11-13

### Added
- **Firmware v2.x Compatibility:** Automatic 176-byte SysEx parsing/serialization and NRPN/CC parameter translation for firmware v2.x hardware.
- **Firmware v2.x Warnings:** Incompatibility detection for v3-only features (Chorder & Scaler, Matrix 11–12, etc.) and a clickable `FW v2.x` badge linking to the official updater.
- **Editor:** `M1`–`M4` multi-memory slots for quick patch recall and comparison.
- **Editor:** Drag-and-drop patch copying between `Part A`, `Part B`, memory slots, and the editor workspace.

### Changed
- **Specs:** Formatted all lookup tables, SysEx byte arrays, and parameter definitions for readability.

### Fixed
- **UI:** Improved contrast and discernibility of Undo/Redo buttons.
- **UI:** Removed redundant static FW badge next to the app title.

### CI & Maintenance
- Added a minimal test suite runner for general use.
- Skipped automatic PR reviews for `main` to `release` PRs.
- Removed redundant CI workflow.
- Aligned git hooks with the `main`/`release` branch workflow.
- Updated release rules to require annotated tags and individual item bullets in `CHANGELOG.md`.
- Added `.gitignore` pattern for git worktrees.

---

## [0.1.6] - 2026-11-13

### Added
- Consistent HTML5 drag-and-drop parameter copying across **Oscillators** (tabs and active `.synth-card-body`), **Envelopes** (tabs, ADSR graph cards, and active `.env-pane`), **LFOs**, **Mod Matrix slots**, and **Multipliers**.
- Drag-and-drop copying for **16-Step Pattern Sequencer** steps (`.step-col`) in both **1-to-1** mode and **1-to-all** mode via an orange `"Copy to all"` drop target button.

### Changed
- Standardized multiplier and building block button styling.

### Documentation & Maintenance
- Specified live site URL and updated contribution guidelines.
- Added backup file patterns to `.gitignore`.
- Added changelog and release workflow rules.

---

## [0.1.5] - 2026-11-12

### Added
- Support Ko-fi username in `.github/FUNDING.yml`.

### Documentation & CI
- Extracted agent-agnostic project rules into `.agents/rules/` and `AGENTS.md`.
- Updated Gemini GitHub Actions workflows to use `gemini-4-hydrogen` and push/PR instructions.

---

## [0.1.4] - 2026-11-12

### Added
- **Librarian:** Bank renaming via toolbar button and double-clicking bank tabs.
- **Librarian:** Inline patch category editing directly in the librarian table.
- **Librarian:** Bank deletion support via toolbar and bank tabs.

### Changed
- **Specs:** Formatted all lookup tables, SysEx byte arrays, and parameter definitions for readability.

### Fixed
- **Sync:** Synchronized Live Sync control state across app windows.
- **Sync:** Inherited hardware connection status, suppressed hardware poll dump notifications, and synced state from leader on open without running a redundant hardware fetch.
- **Timbral Mode:** Prevented spurious bitimbral mode switch when probing Part B on monotimbral hardware.
- **Librarian:** Prevented hardware poll dumps from populating the librarian, removed the default `INIT` patch, and aligned default bank names (`1`, `2`, `3`) with the new bank dialog.

### CI / Maintenance
- Configured official Gemini GitHub Actions, defined ESM module type for CI scripts, and added PR revision commands (`/revise`, `/fix`) and retry/sanitization hardening.

---

## [0.1.3] - 2026-11-12

### Added
- **Cross-Tab Sync:** Real-time `BroadcastChannel` synchronization and single-leader hardware polling across multiple browser tabs.
- **UI:** Moved Undo and Redo controls to the top `app-header`.

### Changed
- **Specs:** Formatted all lookup tables, SysEx byte arrays, and parameter definitions for readability.

### Fixed
- **UI:** Streamlined Part A/B selection controls into `.program-name-group` and removed redundant header badges.
- **MIDI:** Included hardware state in Live Sync mode when initializing a program, and clarified the Init dialog prompt.

### CI / Maintenance
- Added automated Gemini issue-to-PR workflows and retry backoff.

---

## [0.1.2] - 2026-11-11

### Performance
- Memoized SysEx sound fingerprints and reused `TextEncoder`/`TextDecoder` instances.
- Cached parameter DOM controls and deduplicated visualizer refreshes.

### Changed
- **Specs:** Formatted all lookup tables, SysEx byte arrays, and parameter definitions for readability.

### Fixed
- **MIDI:** Guarded SysEx buffer against interrupted streams and prevented false-positive connected status when hardware is absent.
- **UI:** Disabled Live Sync toggle unless hardware connection is verified, deactivated Fetch/Push controls when hardware is offline, and prevented reconnect sync dialog from repeating.

### Tests
- Added regression tests for fingerprint caching and interrupted SysEx streams.

---

## [0.1.1] - 2026-11-10

### Added
- Displayed application version in Settings backed by `js/version.js` as the single source of truth.

---

## [0.1.0] - 2026-11-10

### Added
- Initial release of the browser-based **MicroMonsta 2 Editor & Patch Librarian**.
- Full 216-byte single-layer SysEx parser/serializer, v2-to-v3 converter, and 7-bit/14-bit NRPN Web MIDI engine.
- 4-row synthesis rack with unified Oscillator and Envelope cards, bipolar sliders, vector SVG action icons, LFO/Matrix group actions, and Chorder 25-key keyboard visualizer.
- Functional Undo/Redo history with release-deferred knob updates.
- Live Sync dialog, hardware responsiveness health checks, reconnect handling, and synchronized Fetch/Push/Part Copy controls.
- Multi-bank Patch Librarian with duplicate detection, condensation, and bulk clear.
- Automated CLI/browser test suite (`tests/cli-runner.js`, `tests/test-suite.js`), Conventional Commits git hooks, README, and MIT license.
