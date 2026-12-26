# MonstaMate: Visual MicroMonsta 2 Editor and Patch Librarian

**MonstaMate** is a free, open-source, browser-based visual hardware editor, wavetable studio, and patch librarian for the [Audiothingies MicroMonsta 2](https://audiothingies.com/) synthesizer (firmware v3.1+). It uses JavaScript, the Web MIDI API, SysEx, and NRPN, with no build step and no dependencies.

> This is an unofficial community project. It is not affiliated with or endorsed by Audiothingies.

## Why MonstaMate?

- **One screen, no menu-diving:** View oscillators, filter, envelopes, LFOs, and modulation slots together with live curves instead of flipping through dense tabs.
- **Built for learning and fast tweaks:** Isolate oscillators with Mute/Solo, drag ADSR handles directly, drag-and-drop modulators onto destinations, and try ideas safely with `Randomize`, `Mutate`, `Compare`, and multi-step Undo/Redo.
- **Full v3.1+ hardware support:** Edit COMBI and Hardware System settings, transfer hardware EEPROM programs and COMBIs, clean up duplicate patches, and build wavetables.

## RUN IT LIVE!

### Running from the website

[https://stickster.github.io/micromonsta2-editor](https://stickster.github.io/micromonsta2-editor)

- [Beginner Guide](https://stickster.github.io/micromonsta2-editor/guide.html)
- [Editor Comparison](https://stickster.github.io/micromonsta2-editor/compare.html)
- [FAQ and Troubleshooting](https://stickster.github.io/micromonsta2-editor/faq.html)

This page runs on your system only. No data is shared or sent to me or GitHub. Feel free to bookmark and use it anytime, without using GitHub. Instructions below only matter if you want to tinker with the code yourself.

Some features may not be released yet. To use them, you must clone the git repo as shown below in the [Getting Started](#getting-started) section.

### Running from hard disk

You can also download this app and run it locally if you prefer. This can be useful if you want to edit your Micromonsta 2 while offline. In this case, download the latest `micromonsta2-editor-v*.zip` from [GitHub Releases](https://github.com/stickster/micromonsta2-editor/releases) and extract it.

### Allowing MIDI/SysEx Access

If you want to connect the app to your hardware, whether from the website or from your hard disk, you will need to allow MIDI/SysEx access in your browser. On Chromium-based browsers, this is usually done by granting permission when the browser asks. On other browsers, you may need to enable it in the browser settings.

## History

See [CHANGELOG.md](CHANGELOG.md) for a summary of changes.

## Screenshots

![MonstaMate: Visual MicroMonsta 2 Editor and Patch Librarian](assets/screenshot.png)

## Features

- **Single-Screen Synthesis Rack**: View and edit all synthesis sections at once, without hunting through deep menus or modal tabs.
- **Interactive Visualizers**: Real-time response curves and waveform previews for the Oscillators, Filter, draggable ADSR Envelopes, and LFOs update as you shape a sound.
- **Drag-and-Drop Modulation**: Drag LFOs, Envelopes, or Math Multipliers directly onto destination controls to wire up modulation slots.
- **Drag-and-Drop Copy**: Drag Oscillators, LFOs, Envelopes, Math Multipliers, or Mod Matrix slots/sources/destinations to copy or reorder, and bypass individual Mod Matrix slots.
- **Patch Generation and Fast Editing**: Click any knob value to type an exact number (or hold `Shift`/`Ctrl` for fine control), and use global Randomize or Mutate actions to explore variations.
- **Oscillator Listening**: Toggle oscillator Mute and Solo (including noise) to isolate and fine tune.
- **Hardware Sync, COMBI, and System Control**: Automatic MicroMonsta 2 port and channel detection, `0x19` front-panel change notifications, Monotimbral/Bitimbral/COMBI mode switching, COMBI common parameter editing (NRPN `1024–1034`), and Hardware System configuration (NRPN `2048–2082`).
- **Patch Convenience:** `Part A ↔ Part B` copying built in. Two modes available:
   - Use **Fetch from MM2** / **Push to MM2** for quick transfers from/to current hardware state. Use the `Compare` toggle to inspect and hear differences quickly, OR:
   - Use **Live Sync** mode which streams changes directly to hardware over 7-bit/14-bit NRPN (great for testing modulations).
   - **Four (4) patch memories** for quick comparisons of entire patches.
- **Full Multi-step Undo / Redo:** Uses `Cmd/Ctrl+Z`, `Cmd/Ctrl+Y`, and a click-and-hold history popup on the Undo/Redo buttons to rewind or replay changes.
- **Built-In Keyboard and Chorder Preview**: 3-octave keyboard with scale-degree and chromatic QWERTY input, interactive Keymap overlay toggle, octave and latch controls, MIDI Panic (`Esc`), pitch/mod wheels, and per-part voice/chord highlighting.
- **Patch Librarian and Duplicate Manager**: Organize and duplicate banks locally, drag-and-drop to reorder, copy, or move patches (including multi-select) across banks with Undo/Redo, search and filter by category, import/export `.syx` files, read/write hardware EEPROM programs and COMBIs, and detect or condense redundant duplicate patches.
- **Wavetable Creator and Local Library**: Design, import, edit (freehand or 64-partial harmonics), hold-to-sound audition with Note and Volume knobs, and save 33 x 512 mono wavetables locally, and export WAV files for Audiothingies' official transfer utility.
- **Privacy Respecting and Zero Setup**: Runs **100% LOCALLY** in your browser with zero dependencies, no account, and no data leaving your machine. 
- **Multi-window coordination**: Supports multiple instances in case you want to see Parts A and B simultaneously. Extra browser windows don't collide over MIDI.

## Hardware Notes (Firmware v3.1+)

With MicroMonsta 2 firmware v3.1+, RAM patches, COMBI setups, SYSTEM settings, wavetable names, and EEPROM program/COMBI slots can be read and edited over USB-MIDI. A few hardware-side boundaries still apply:

- **USB-Only SysEx Replies and Feedback:** Firmware SysEx responses and `NRPN + SysEx` panel notifications are transmitted over USB-MIDI only (not TRS/DIN).
- **SYSTEM Persistence:** Hardware System changes edited via NRPN (`2048–2082`) take effect in RAM immediately; hold the **SYSTEM** button on the MicroMonsta 2 hardware to persist them to EEPROM.
- **Wavetable Uploads and Microtuning:** Wavetable binary uploads require Audiothingies' official wavetable transfer utility, and microtuning tables are not read back via SysEx.

## Requirements

- A MicroMonsta 2 (firmware v3.1+) connected over USB or MIDI.
- A Chromium-based browser (Chrome, Edge, Opera) with Web MIDI support. Firefox and Safari are not yet supported.

## Getting Started

No install is needed.

1. Clone the repo:
   ```sh
   git clone <repo-url>
   cd micromonsta2-editor
   ```
2. Open `index.html` in a Chromium-based browser.
3. Allow MIDI/SysEx access when the browser asks.
4. Select your MicroMonsta 2 ports in **Settings**.

> [!WARNING]
> **Caveat emptor.** The authors are not responsible for the integrity of your hardware or patches. _Live Sync_ mode sends data to your synth immediately, and it is possible to overwrite your favorite sounds when you push patches from the Editor or Librarian, so you must back up the patches you care about first.

The live editor on GitHub Pages (see [Run It Live!](#run-it-live!)) runs off the `release` branch only, and releases are [tagged](https://github.com/stickster/micromonsta2-editor/tags). 

## Project Structure

```
index.html            App shell and UI markup
css/style.css         Styles
js/
  version.js          Application version definition
  mm2-specs.js        Parameter definitions and MM2 program model
  sysex-parser.js     SysEx parsing and building
  patch-librarian.js  Patch storage, search, and duplicates
  wavetable-engine.js 33 x 512 wavetable engine, WAV codec, FFT auditioner, and library
  tab-sync.js         Cross-tab state sync and multi-window coordination
  midi-manager.js     Web MIDI I/O
  ui-controls.js      Reusable UI controls (knobs, visualizers, etc.)
  ui-keyboard.js      Audition keyboard, QWERTY input, and chorder engine
  memory-manager.js   Patch (M1-M4) and arp/seq (S1-S8) memory slots
  history-manager.js  Undo/redo history stacks and A/B compare
  librarian-ui.js     Librarian view, bank tabs, drag-and-drop, and duplicates
  wavetable-ui.js     Wavetable creator, slice editor, and local library UI
  editor-panels.js    Declarative synth rack panel builders
  app.js              Main application controller
tests/                Automated test suite
```

Scripts are loaded as plain globals in the order listed in `index.html`. There are no modules or bundler.

## Testing

Run the suite from the command line (Node.js required):

```sh
node tests/cli-runner.js
```

Or open `tests/index.html` in a browser.

## Contributing

Contributions are welcome.

1. Fork the repo and create a branch.
2. Enable the repo's git hooks:
   ```sh
   git config core.hooksPath .githooks
   ```
   - `pre-commit` runs the test suite, and the commit is aborted if it fails.
   - `commit-msg` enforces [Conventional Commits](https://www.conventionalcommits.org/).
3. Write commit messages as `<type>(<optional-scope>): <summary>`. Allowed types are `feat`, `fix`, `refactor`, `style`, `test`, `docs`, `chore`, `perf`, `ci`, and `build`. Example: `feat(ui): add compact voice panel`.
4. Add or update tests in `tests/domains/*.test.js` for behavior changes.
5. Keep the stack simple: vanilla JS, HTML, and CSS, with no frameworks or build tooling.
6. Open a pull request against `main` branch, describing the change.

### Reporting Bugs and Feature Requests

Please open an issue on [GitHub Issues](https://github.com/stickster/micromonsta2-editor/issues/new/choose) using the **Bug Report** or **Feature Request** template.

- Check existing issues and the Hardware Limitations section above before filing.
- For bug reports, include your MicroMonsta 2 firmware version, app version, browser and OS, MIDI setup (USB or DIN/TRS and timbral mode), clear reproduction steps, and expected vs. actual behavior.
- Newly opened issues are evaluated by automated triage, so complete reproduction and firmware details help move bugs straight toward a fix.

## License

[MIT](LICENSE)

