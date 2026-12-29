# MicroMonsta 2 Editor Codebase Map

Zero-build vanilla HTML5, CSS3, and ES2022+ app. Scripts load as globals in strict order in `index.html` and `tests/cli-runner.js`.

## Script Load Order and Module Ownership

1. `js/version.js`
   - `APP_VERSION` single source of truth; `.githooks/pre-commit` syncs `package.json`.
2. `js/mm2-specs.js`
   - Protocol constants (`SYSEX_HEADER`, `SYSEX_V3_LEN` = 216, `SYSEX_V2_LEN` = 176, `CMD_*` including `CMD_WRITE_WAVETABLE`, `STATUS_*`, `SYSEX_*_LEN`, `SYSEX_WT_RAW_AUDIO_LEN`, `SYSEX_WT_RECORD_LEN`, `SYSEX_WT_WRITE_LEN`, `SYSEX_WT_FORMAT_VER`, `SYSTEM_MODE_*`, `FACTORY_WAVETABLE_NAMES`), `PARAM_MAP`, `NRPN_TO_PARAM`, `COMBI_PARAMETERS`/`COMBI_PARAM_MAP`/`COMBI_NRPN_TO_PARAM`, `SYSTEM_PARAMETERS`/`SYSTEM_PARAM_MAP`/`SYSTEM_NRPN_TO_PARAM`, `MM2_CC_MAP`, `ALL_MOD_SOURCE_KEYS`.
3. `js/sysex-parser.js`
   - Validators and v3.1 parsers: `validateSysEx`, `getSysExSubVersion`, `parseFirmwareIdSysEx`, `parseStatusSysEx`, `parseSystemSysEx` (35 fields), `parseWavetableNamesSysEx`, `parsePBlock`/`encodePBlock`, `parseCBlock`/`encodeCBlock`, `parseAddressedProgramSysEx`/`encodeAddressedProgramSysEx`, `parseEepromProgramSysEx`/`encodeEepromProgramSysEx`, `parseCombiSysEx`/`encodeCombiSysEx`, `parseActiveRamSysEx` (`0x09`/`0x19`).
   - Converters and comparison: `convertV30toV31`, `convertV2toV3`, `normalizeProgram`, `programsMatch`, `extractSysExMessagesWithMeta` (imports legacy `0x01..0x03` and v3.1 `0x04`/`0x23`).
   - Data models: `MM2Program` (`rawData`, `name`, `category`, `hardwareBank`/`hardwareProgram`, `toSysEx`, `toAddressedSysEx`, `toEepromSysEx`, `computeSoundFingerprint`, `isInit`), `MM2Bank` (`detectDuplicates`, `condenseBank`, `toBankSysEx`, `loadFromSysEx`).
4. `js/patch-librarian.js`
   - `PatchLibrarian`: IndexedDB (`MM2_Editor_Librarian_DB`) + `localStorage` persistence, bank CRUD, `swapPrograms`, `moveProgram`, `moveProgramsToBank`, `detectDuplicates`, `removeDuplicates`, `condenseBank`, `.syx` export.
5. `js/wavetable-engine.js`
   - `MM2Wavetable` (33 slices x 512 samples), `WavetableEngine` (RIFF WAV import/export, DFT/IDFT harmonics, morph, DSP, `sanitizeWavetableName`, `validateHardwareWavetableName`, `encodeWavetableRecord`, `encodeWavetableSysEx`), `WavetableLibrary` (CRUD, `renameWavetable`, and 48 hardware slot names `setHardwareNames`/`getSlotDisplayName`/`getOscAlgoLabels`), `WavetableAuditioner` (Web Audio `PeriodicWave`).
6. `js/tab-sync.js`
   - `TabSyncManager`: `BroadcastChannel` + Web Locks / `localStorage` lease leader election (`acquireWebLock`, `initFallbackLeaderElection`, `setLeadership`, `broadcast`, `BASE_CHANNEL_CHANGED`, `destroy`).
7. `js/midi-manager.js`
   - `MidiManager`: Web MIDI init/ports (`autoSelectPorts`, `_bindPort`, `_ensurePortsOpen`, `onStateChange`), firmware tracking (`setDetectedFirmware`, `isUnsupportedFirmware`), probe/dump queue (`_pendingDumpQueue`, `clearPendingDumpSlot`, `_startProbeRequest`, `probeHardware`, `requestProgramDump`), serialized v3.1 query queue (`_enqueueSysExQuery`, `_runNextQuery`, `_handleQueryStatus`), v3.1 handshake and transfers (`connectHandshake`, `querySystemSettings`, `queryFirmwareId`, `queryWavetableNames`, `queryActiveRamState`, `queryAddressedProgram`, `sendAddressedProgram`, `queryCombiState`, `sendCombiState`, `readEepromProgram`/`writeEepromProgram`, `readEepromCombi`/`writeEepromCombi`, `readEepromProgramRange`/`writeEepromProgramRange`, `writeWavetable`), NRPN/CC I/O (`dispatchIncomingNRPN`, `sendParameter`, `sendCombiParameter`, `sendSystemNrpn`, `setHardwareMidiFeedback`, `sendProgram`, `fetchProgram`, `sendNote`).
8. `js/ui-controls.js`
   - Reusable SVG/canvas controls and visualizers: `createKnob`, `createToggleButton`, `createBipolarSlider`, `createSelect`, `createOscAlgoSelect`, `createADSRVisualizer` (draggable handles), `createFilterCurveVisualizer`, `createLFOWaveformPreview`, `createOscWaveformVisualizer`, `createSectionCard`, `copySection`/`resetSectionToInit`/`randomizeSection`, `createArpSequencer`.
9. `js/ui-keyboard.js`
   - Audition bar and QWERTY engine: `computeChorderNotes`, `resolveScaleDegreeKeyMap`, `resolveQwertyNote`, `buildShortcutsPianoLayout`, `createKeyboardVoiceController`, `createKeyboard`.
10. `js/memory-manager.js`
    - `MemoryManager`: M1-M4 patch memories with clear/store/copy confirmations (`confirmClearMemories`, `confirmClearMemory`, `wirePatchMemoryClearButton`), 12-slot element memories including whole-FX section memory (`loadElementMemories`, `storeElementMemory`, `loadElementMemory`, `openElementMemoryDialog`/`closeElementMemoryDialog`, `updateElementMemoryIndicators`), `.mmate` backup save/load/reset (`exportMemoriesBackup`, `downloadMemoriesBackup`, `parseMemoriesBackup`, `applyMemoriesBackup`, `importMemoriesBackupFile`, `resetAllMemories`/`confirmResetAllMemories`).
11. `js/history-manager.js`
    - `HistoryManager`: patch undo/redo stacks (`recordUndo`, `beginUndoGroup`/`endUndoGroup`, `undo`, `redo`), separate wavetable undo/redo (`undoWavetable`, `redoWavetable`), `_showHistoryMenu`, `_applyPartSnapshot`, `replacePartWithRawData`, `toggleCompare`.
12. `js/librarian-ui.js`
    - `LibrarianUI`: librarian toolbar/filters, bank tabs drag-reorder/inline rename, `renderLibrarianBank`, multi-select drag-and-drop and delete, `showDuplicateModal`, hardware EEPROM transfer modal (`openEepromTransferDialog`, `_runEepromDialogTransfer`).
13. `js/wavetable-ui.js`
    - `WavetableUI`: waterfall canvas with click-hold Play Slices audition, slice canvas editor, native WAV import dialog (`openImportDialog`), hardware USB-MIDI send dialog (`openSendDialog`), library sidebar with inline rename (`startInlineWavetableRename`), keyboard shortcuts (`handleKeyDown`), wavetable undo/redo snapshot handling (`applyHistorySnapshot`).
14. `js/editor-panels.js`
    - `EditorPanelBuilder`: creates Osc, Filter, Env, LFO, Voice, Math, Knobs Assign, Matrix, Effects, Chord, and Arp cards (`buildEditorUI`).
15. `js/app.js`
    - `App`: top-level orchestrator (`init`, `onLeaderPromoted`, `setupBeforeUnloadGuard`), theme control (`setColorScheme`, `applyColorScheme`), MIDI connection/status UI (`_bindMidiConnectionEvents`, `_bindMidiDataEvents`, `_syncHardwareSystemChannel`, `probeFirmwareAndWavetables`, `updateConnectionStatus`, `updateSettingsTelemetry`, `updateLiveSyncUI`, `updateSyncStatus`), Part A/B, `0x19` notifications, and COMBI mode (`fetchActiveProgram`, `probeTimbralMode`, `setTimbralMode`, `selectPart`, `buildCombiContextBar`, `updateCombiBarUI`, `_handlePanelStateNotification`, `isPartDirty`, `updateCompareDiffUI`), live editing (`onParameterChanged`, `toggleSoloMute`, `toggleMatrixSlotBypass`, `refreshEditorControls`, `setAutoLiveSyncOnConnect`, `setUndoLevels`/`setWtUndoLevels`), program bar actions (`initActivePart`, `randomizeActivePart`, `mutateActivePart`, `promptReconnectSync`, `confirmAndSendProgram`, `pushAllPartsToHardware`), Settings and Hardware SYSTEM UI (`buildSettingsUI`, `buildHardwareSystemUI`, `updateHardwareSystemUI`), remote sync handlers (`applyRemote*`, `applyLeaderState`), keyboard shortcuts modal (`openShortcutsDialog`).

## HTML, CSS, Docs, and Tests

- `index.html`: Header + view switcher (`editor`, `wavetables`, `librarian`, `settings`), bottom audition bar, 14 native `<dialog>` modals (push confirm, fw update, bank delete, init patch, confirm, alert, EEPROM transfer, sync action, part B warning, shortcuts, wavetable shortcuts, wavetable import, wavetable send, element memory), script tags.
- `css/style.css`: Light/dark/system synth UI tokens (`light-dark()`) and layout, header status dots, rack grid, visualizers, librarian table, wavetable studio, dialogs.
- `guide.html`, `compare.html`, `faq.html`, and `css/docs.css`: Standalone documentation pages styled with matching light/dark/system tokens (loaded into test harness via `DOCS_PAGES` and `DOCS_CSS`).
- `tests/test-helpers.js`: Mock DOM/Web MIDI/storage environment and `MM2TestRunner`.
- `tests/cli-runner.js` + `tests/test-suite.js`: Node VM test harness running the 8 domain files under `tests/domains/`:
  - `sysex-and-specs.test.js` — SysEx validation, v2/v3 converters, `MM2Program`, app version/meta
  - `librarian.test.js` — Bank extraction, duplicates, condensation, drag/drop
  - `midi-and-sync.test.js` — Connection lifecycle, port selection, probing, Part A/B queue, channel sync, telemetry, reconnect dialogs
  - `undo-and-compare.test.js` — Undo/redo stacks, history menu, Compare diffing, dirty guard
  - `editor-ui-controls.test.js` — Panels, knobs, visualizers, focus cleanup, solo/mute, bypass, shortcuts dialog
  - `drag-drop-and-mod.test.js` — Section copy/paste/drag, Mod Matrix drag, M1-M4 and element memories
  - `tab-sync.test.js` — Multi-tab leader election, follower status/sync
  - `wavetable.test.js` — `MM2Wavetable`, WAV codec, DFT/IDFT, `WavetableLibrary`, `WavetableUI`, `WavetableAuditioner`
