# MicroMonsta 2 Editor Codebase Map

Zero-build vanilla HTML5, CSS3, and ES2022+ app. Scripts load as globals in strict order in `index.html` and `tests/cli-runner.js`.

## Script Load Order and Module Ownership

1. `js/version.js` (14 lines)
   - `APP_VERSION` single source of truth; `.githooks/pre-commit` syncs `package.json`.
2. `js/mm2-specs.js`
   - Protocol constants (`SYSEX_HEADER`, `SYSEX_V3_LEN` = 216, `SYSEX_V2_LEN` = 176, `CMD_*`, `STATUS_*`, `SYSEX_*_LEN`, `SYSTEM_MODE_*`, `FACTORY_WAVETABLE_NAMES`), `PARAM_MAP`, `NRPN_TO_PARAM`, `COMBI_PARAMETERS`/`COMBI_PARAM_MAP`/`COMBI_NRPN_TO_PARAM`, `SYSTEM_PARAMETERS`/`SYSTEM_PARAM_MAP`/`SYSTEM_NRPN_TO_PARAM`, `MM2_CC_MAP`, `ALL_MOD_SOURCE_KEYS`.
3. `js/sysex-parser.js`
   - Validators and v3.1 parsers: `validateSysEx`, `getSysExSubVersion`, `parseFirmwareIdSysEx`, `parseStatusSysEx`, `parseSystemSysEx` (35 fields), `parseWavetableNamesSysEx`, `parsePBlock`/`encodePBlock`, `parseCBlock`/`encodeCBlock`, `parseAddressedProgramSysEx`/`encodeAddressedProgramSysEx`, `parseEepromProgramSysEx`/`encodeEepromProgramSysEx`, `parseCombiSysEx`/`encodeCombiSysEx`, `parseActiveRamSysEx` (`0x09`/`0x19`).
   - Converters and comparison: `convertV30toV31`, `convertV2toV3`, `normalizeProgram`, `programsMatch`, `extractSysExMessagesWithMeta` (imports legacy `0x01..0x03` and v3.1 `0x04`/`0x23`).
   - Data models: `MM2Program` (`rawData`, `name`, `category`, `hardwareBank`/`hardwareProgram`, `toSysEx`, `toAddressedSysEx`, `toEepromSysEx`, `computeSoundFingerprint`, `isInit`), `MM2Bank` (`detectDuplicates`, `condenseBank`, `toBankSysEx`, `loadFromSysEx`).
4. `js/patch-librarian.js` (528 lines)
   - `PatchLibrarian`: IndexedDB (`MM2_Editor_Librarian_DB`) + `localStorage` persistence, bank CRUD, `swapPrograms`, `moveProgram`, `moveProgramsToBank`, `detectDuplicates`, `removeDuplicates`, `condenseBank`, `.syx` export.
5. `js/wavetable-engine.js` (1,315 lines)
   - `MM2Wavetable` (33 slices x 512 samples), `WavetableEngine` (RIFF WAV import/export, DFT/IDFT harmonics, morph, DSP), `WavetableLibrary` (CRUD + 48 hardware slot names `setHardwareNames`/`getSlotDisplayName`/`getOscAlgoLabels`), `WavetableAuditioner` (Web Audio `PeriodicWave`).
6. `js/tab-sync.js` (420 lines)
   - `TabSyncManager`: `BroadcastChannel` + Web Locks / `localStorage` lease leader election (`acquireWebLock`, `initFallbackLeaderElection`, `setLeadership`, `broadcast`, `BASE_CHANNEL_CHANGED`, `destroy`).
7. `js/midi-manager.js`
   - `MidiManager`: Web MIDI init/ports (`autoSelectPorts`, `_bindPort`, `_ensurePortsOpen`, `onStateChange`), firmware tracking (`setDetectedFirmware`, `isUnsupportedFirmware`), probe/dump queue (`_pendingDumpQueue`, `clearPendingDumpSlot`, `_startProbeRequest`, `probeHardware`, `requestProgramDump`), serialized v3.1 query queue (`_enqueueSysExQuery`, `_runNextQuery`, `_handleQueryStatus`), v3.1 handshake and transfers (`connectHandshake`, `querySystemSettings`, `queryFirmwareId`, `queryWavetableNames`, `queryActiveRamState`, `queryAddressedProgram`, `sendAddressedProgram`, `queryCombiState`, `sendCombiState`, `readEepromProgram`/`writeEepromProgram`, `readEepromCombi`/`writeEepromCombi`, `readEepromProgramRange`/`writeEepromProgramRange`, `describeEepromProgramRange`), channel mismatch (`hardwareBaseChannel`, `isChannelMismatch`), NRPN/CC I/O (`dispatchIncomingNRPN`, `sendParameter`, `sendCombiParameter`, `sendSystemNrpn`, `setHardwareMidiFeedback`, `sendProgram`, `fetchProgram`, `sendNote`).
8. `js/ui-controls.js` (3,314 lines)
   - Reusable SVG/canvas controls and visualizers: `createKnob`, `createToggleButton`, `createBipolarSlider`, `createSelect`, `createOscAlgoSelect`, `createADSRVisualizer` (draggable handles), `createFilterCurveVisualizer`, `createLFOWaveformPreview`, `createOscWaveformVisualizer`, `createSectionCard`, `copySection`/`resetSectionToInit`/`randomizeSection`, `createArpSequencer`.
9. `js/ui-keyboard.js` (887 lines)
   - Audition bar and QWERTY engine: `computeChorderNotes`, `resolveScaleDegreeKeyMap`, `resolveQwertyNote`, `buildShortcutsPianoLayout`, `createKeyboardVoiceController`, `createKeyboard`.
10. `js/memory-manager.js` (605 lines)
    - `MemoryManager`: M1-M4 patch slots and S1-S8 arp slots, persistence, drag/drop/copy/clear confirmations.
11. `js/history-manager.js` (473 lines)
    - `HistoryManager`: undo/redo stacks (`recordUndo`, `beginUndoGroup`/`endUndoGroup`, `undo`, `redo`), `_showHistoryMenu`, `_applyPartSnapshot`, `replacePartWithRawData`, `toggleCompare`.
12. `js/librarian-ui.js`
    - `LibrarianUI`: librarian toolbar/filters, bank tabs drag-reorder/inline rename, `renderLibrarianBank`, multi-select drag-and-drop, `showDuplicateModal`, hardware EEPROM transfer modal (`openEepromTransferDialog`, `_runEepromDialogTransfer`).
13. `js/wavetable-ui.js` (1,074 lines)
    - `WavetableUI`: waterfall canvas, slice canvas editor, WAV import drawer, library sidebar, audition hold-to-play.
14. `js/editor-panels.js` (1,132 lines)
    - `EditorPanelBuilder`: creates Osc, Filter, Env, LFO, Voice, Math, Knobs Assign, Matrix, Effects, Chord, and Arp cards (`buildEditorUI`).
15. `js/app.js`
    - `App`: top-level orchestrator (`init`, `onLeaderPromoted`, `setupBeforeUnloadGuard`), MIDI connection/status UI (`_bindMidiConnectionEvents`, `_bindMidiDataEvents`, `_syncHardwareSystemChannel`, `probeFirmwareAndWavetables`, `updateConnectionStatus`, `updateSettingsTelemetry`, `updateLiveSyncUI`, `updateSyncStatus`), Part A/B, `0x19` notifications, and COMBI mode (`fetchActiveProgram`, `probeTimbralMode`, `setTimbralMode`, `selectPart`, `buildCombiContextBar`, `updateCombiBarUI`, `_handlePanelStateNotification`, `isPartDirty`, `updateCompareDiffUI`), live editing (`onParameterChanged`, `toggleSoloMute`, `toggleMatrixSlotBypass`, `refreshEditorControls`), program bar actions (`initActivePart`, `randomizeActivePart`, `mutateActivePart`, `promptReconnectSync`, `confirmAndSendProgram`, `pushAllPartsToHardware`), Settings and Hardware SYSTEM UI (`buildSettingsUI`, `buildHardwareSystemUI`, `updateHardwareSystemUI`), remote sync handlers (`applyRemote*`, `applyLeaderState`), keyboard shortcuts modal (`openShortcutsDialog`).

## HTML, CSS, and Tests

- `index.html` (645 lines): Header + view switcher (`editor`, `wavetables`, `librarian`, `settings`), bottom audition bar, native `<dialog>` modals (push confirm, fw update, bank delete, init patch, confirm, alert, sync action, part B warning, shortcuts), script tags.
- `css/style.css` (4,709 lines): Dark synth UI tokens and layout, header status dots, rack grid, visualizers, librarian table, wavetable studio, dialogs.
- `tests/test-helpers.js`: Mock DOM/Web MIDI/storage environment and `MM2TestRunner`.
- `tests/cli-runner.js` + `tests/test-suite.js`: Node VM test harness running the 8 domain files under `tests/domains/`:
  - `sysex-and-specs.test.js` — SysEx validation, v2/v3 converters, `MM2Program`, app version/meta
  - `librarian.test.js` — Bank extraction, duplicates, condensation, drag/drop
  - `midi-and-sync.test.js` — Connection lifecycle, port selection, probing, Part A/B queue, channel sync, telemetry, reconnect dialogs
  - `undo-and-compare.test.js` — Undo/redo stacks, history menu, Compare diffing, dirty guard
  - `editor-ui-controls.test.js` — Panels, knobs, visualizers, focus cleanup, solo/mute, bypass, shortcuts dialog
  - `drag-drop-and-mod.test.js` — Section copy/paste/drag, Mod Matrix drag, M1-M4 and S1-S8 memories
  - `tab-sync.test.js` — Multi-tab leader election, follower status/sync
  - `wavetable.test.js` — `MM2Wavetable`, WAV codec, DFT/IDFT, `WavetableLibrary`, `WavetableUI`, `WavetableAuditioner`
