# Architecture & Tech Stack Guidelines

- **Pure Vanilla Web Stack:** Build exclusively with standard HTML5, CSS3, and modern Vanilla ECMAScript (ES2022+).
- **Zero Build Step & Zero Dependencies:** Do not add bundlers (Webpack, Vite, Rollup), transpilers (Babel, TypeScript), CSS frameworks (Tailwind, Bootstrap), or external runtime libraries.
- **Global Script Loading:** Scripts are loaded in the browser as plain globals in the explicit sequence defined in `index.html`:
  1. `js/version.js` — Semantic application version definition.
  2. `js/mm2-specs.js` — Hardware parameter definitions, value ranges, and MM2 sound program model.
  3. `js/sysex-parser.js` — SysEx binary encoder/decoder (canonical v3.1, with one-way v2 and v3.0 import upgrade).
  4. `js/patch-librarian.js` — Patch storage, bank management, search, and duplicate detection.
  5. `js/wavetable-engine.js` — 33x512 wavetable model, RIFF WAV codec, DSP/harmonics, IndexedDB library, and Web Audio auditioner.
  6. `js/tab-sync.js` — Cross-tab state synchronization via `BroadcastChannel`.
  7. `js/midi-manager.js` — Web MIDI API abstraction layer, v3.1 queries, and hardware I/O.
  8. `js/ui-controls.js` — Custom UI controls (rotary knobs, sliders, value displays, visualizers, arp sequencer).
  9. `js/ui-keyboard.js` — Audition keyboard, voice controller, QWERTY playback, and chorder engine.
  10. `js/memory-manager.js` — Patch (M1–M4) and Arpeggiator/Sequencer (S1–S8) memory slots.
  11. `js/history-manager.js` — Undo/redo stacks, batch grouping, snapshot restoration, and A/B compare.
  12. `js/librarian-ui.js` — Patch librarian view, bank tabs, drag-and-drop controller, and duplicate modal.
  13. `js/wavetable-ui.js` — Wavetables tab studio UI (48-slot hardware map, slice editor, library sidebar, WAV importer).
  14. `js/editor-panels.js` — Declarative synth rack panel builders (Osc, Filter, Env, LFO, Math, Matrix, FX, Chord, Arp).
  15. `js/app.js` — Top-level application controller and state orchestrator.
- **Maintain Global Scope Integrity:** Attach all modules to existing top-level namespaces (e.g., `window.App`, `window.MM2Specs`, `window.SysExParser`, `window.MidiManager`).
