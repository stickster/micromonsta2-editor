/**
 * Domain Tests: Wavetable Engine, WAV Codec, DSP, and Library
 */
MM2TestRunner.register('Wavetable Engine and Library', async ({ assert, assertEqual, runSection }) => {
    await runSection('\n--- [53] MM2Wavetable Model and Per-Slice Interpolation ---', async () => {
        const wt = new MM2Wavetable({ name: 'InterpTest\x07\x08XYZ' });
        assertEqual(wt.name, 'InterpTest', 'Sanitizes non-printable chars and enforces 11-char max');
        assertEqual(wt.samples.length, MM2_WT_TOTAL_SAMPLES, 'Wavetable buffer is strictly 33 * 512 samples');

        const s0 = new Float32Array(MM2_WT_SAMPLES).fill(0);
        const s32 = new Float32Array(MM2_WT_SAMPLES).fill(1);
        wt.setSlice(0, s0);
        wt.setSlice(32, s32);
        WavetableEngine.morphSlices(wt, 0, 32, 'linear');

        const at0 = wt.sampleAtShape(0);
        assertEqual(at0.lowerSlice, 0, 'shape=0 selects slice 0');
        assert(Math.abs(at0.samples[0] - 0) < 1e-5, 'shape=0 sample matches slice 0');

        const at127 = wt.sampleAtShape(127);
        assertEqual(at127.lowerSlice, 32, 'shape=127 selects slice 32');
        assert(Math.abs(at127.samples[0] - 1) < 1e-5, 'shape=127 sample matches slice 32');

        const mid = wt.sampleAtShape(63.5);
        assert(Math.abs(mid.sliceFloat - 16) < 1e-4, 'shape=63.5 maps to slice 16');
        assert(Math.abs(mid.samples[0] - 0.5) < 1e-3, 'Linear morph midpoint equals 0.5');
    });

    await runSection('\n--- [54] RIFF WAV Encode, Decode, and Multi-Format Import ---', async () => {
        const orig = WavetableEngine.createBlankWavetable('SawMorph', 'basic-morph');

        // 16-bit PCM round-trip
        const pcm16Bytes = WavetableEngine.encodeWavBuffer(orig, { bitDepth: 16, sampleRate: 44100 });
        const decoded16 = WavetableEngine.decodeWavBuffer(pcm16Bytes.buffer);
        assertEqual(decoded16.bitsPerSample, 16, 'Encoded WAV is 16-bit PCM');
        assertEqual(decoded16.numChannels, 1, 'Encoded WAV is mono');
        assertEqual(decoded16.samples.length, MM2_WT_TOTAL_SAMPLES, 'Encoded WAV has 16896 samples');
        let maxDiff16 = 0;
        for (let i = 0; i < MM2_WT_TOTAL_SAMPLES; i++) {
            maxDiff16 = Math.max(maxDiff16, Math.abs(decoded16.samples[i] - orig.samples[i]));
        }
        assert(maxDiff16 < 1e-3, `16-bit PCM round-trip preserves samples (maxDiff=${maxDiff16.toFixed(6)})`);

        // 32-bit float round-trip
        const f32Bytes = WavetableEngine.encodeWavBuffer(orig, { bitDepth: 32, sampleRate: 48000 });
        const decoded32 = WavetableEngine.decodeWavBuffer(f32Bytes.buffer);
        assertEqual(decoded32.bitsPerSample, 32, 'Encoded WAV is 32-bit float');
        assertEqual(decoded32.sampleRate, 48000, 'Preserves 48 kHz sample rate');
        assert(Math.abs(decoded32.samples[100] - orig.samples[100]) < 1e-6, '32-bit float round-trip is exact');

        // Resample Serum-style 64 x 2048 buffer into 33 x 512
        const serumSamples = new Float32Array(64 * 2048);
        for (let f = 0; f < 64; f++) {
            for (let i = 0; i < 2048; i++) {
                serumSamples[f * 2048 + i] = Math.sin((2 * Math.PI * i) / 2048) * (0.2 + 0.8 * (f / 63));
            }
        }
        const imported = WavetableEngine.convertAudioToMM2Wavetable(serumSamples, {
            name: 'SerumTest',
            frameSize: 'auto',
            removeDc: true,
            normalize: 'table'
        });
        assertEqual(imported.sourceInfo.sourceFrameSize, 2048, 'Auto-detects 2048-sample Serum frame size');
        assertEqual(imported.sourceInfo.sourceFrames, 64, 'Auto-detects 64 frames');
        assertEqual(imported.samples.length, MM2_WT_TOTAL_SAMPLES, 'Converted wavetable is 33 x 512');
        assertEqual(imported.keyframeMask.every(v => v === false), true, 'Newly imported WAV starts with no keyframes set');
    });

    await runSection('\n--- [55] Harmonic DFT/IDFT, Spectral Morph, and DSP Transforms ---', async () => {
        const sine = WavetableEngine.generateWave('sine');
        const { mags, phases } = WavetableEngine.computeHarmonics(sine, 16);
        assert(Math.abs(mags[0] - 1) < 1e-3, 'Fundamental harmonic magnitude of pure sine is ~1');
        assert(mags[1] < 1e-3, '2nd harmonic of pure sine is ~0');

        const resynth = WavetableEngine.synthesizeFromHarmonics(mags, phases);
        let maxErr = 0;
        for (let i = 0; i < MM2_WT_SAMPLES; i++) {
            maxErr = Math.max(maxErr, Math.abs(resynth[i] - sine[i]));
        }
        assert(maxErr < 0.02, `IDFT resynthesis matches original sine (err=${maxErr.toFixed(4)})`);

        const biased = new Float32Array(sine.map(v => v * 0.5 + 0.3));
        const dcRemoved = WavetableEngine.removeDcOffset(biased);
        const mean = dcRemoved.reduce((a, b) => a + b, 0) / dcRemoved.length;
        assert(Math.abs(mean) < 1e-5, 'removeDcOffset centers mean at 0');

        const specWt = WavetableEngine.createBlankWavetable('SpecMorph', 'blank');
        specWt.setSlice(0, WavetableEngine.generateWave('sine'));
        specWt.setSlice(32, WavetableEngine.generateWave('saw'));
        WavetableEngine.morphSlices(specWt, 0, 32, 'spectral');
        const midSlice = specWt.getSlice(16);
        const midHarm = WavetableEngine.computeHarmonics(midSlice, 8);
        assert(midHarm.mags[1] > 0.05, 'Spectral morph introduces intermediate harmonics');
    });

    await runSection('\n--- [56] WavetableLibrary CRUD and Hardware Name Registry ---', async () => {
        const lib = new WavetableLibrary();
        assertEqual(lib.hardwareNames.length, 48, 'Initializes with 48 factory wavetable names');
        assertEqual(lib.getSlotDisplayName(0), 'Saw Fmt X4', 'Slot 0 defaults to factory name');
        assertEqual(typeof lib.linkSlot, 'undefined', 'Slot linking API is removed');

        const wt = WavetableEngine.createBlankWavetable('PadTable', 'basic-morph');
        lib.addWavetable(wt);
        assertEqual(lib.wavetables.length, 1, 'addWavetable stores wavetable');
        assertEqual(lib.getSlotDisplayName(0), 'Saw Fmt X4', 'Local wavetables do not override hardware slot names');

        wt.name = 'PadEdited';
        lib.updateWavetable(wt);
        assertEqual(lib.getWavetable(wt.id).name, 'PadEdited', 'updateWavetable persists updated name');

        const hwNames = [...FACTORY_WAVETABLE_NAMES];
        hwNames[0] = 'HW_SawTbl';
        lib.setHardwareNames(hwNames);
        assertEqual(lib.getSlotDisplayName(0), 'HW_SawTbl', 'Live hardware name takes precedence');

        const labels = lib.getOscAlgoLabels();
        assertEqual(labels.length, 60, 'getOscAlgoLabels returns 12 VA + 48 wavetables');
        assertEqual(labels[12], 'WT01 · HW_SawTbl', 'Dynamic OSC algo label reflects hardware name');

        const copy = lib.duplicateWavetable(wt.id);
        assert(copy && copy.id !== wt.id, 'duplicateWavetable creates distinct copy');
        assertEqual(lib.deleteWavetable(wt.id), true, 'deleteWavetable removes wavetable');
        assertEqual(lib.getWavetable(wt.id), null, 'Deleted wavetable is removed from library');
    });

    await runSection('\n--- [58] WavetableUI Creator Rendering and Transfer Handoff ---', async () => {
        const mockContainer = document.createElement('div');
        mockContainer.id = 'wavetables-container';
        document.registerMockElement('wavetables-container', mockContainer);
        try {
            const wtApp = new App();
            wtApp.wavetableUI.render();
            const layout = mockContainer.querySelector('.wt-studio-layout');
            assert(!!layout && layout.children.length === 2, 'WavetableUI renders two-column studio layout');
            assert(layout.children[0].classList.contains('wt-sidebar-col'), 'Left column holds sidebar stack');
            assert(layout.children[1].classList.contains('wt-editor-card'), 'Right column holds editor card');

            const sidebarCol = layout.children[0];
            assertEqual(sidebarCol.children.length, 1, 'Sidebar column contains Local Library only');
            assert(sidebarCol.children[0].classList.contains('wt-library-card'), 'Local Library renders in sidebar column');
            assertEqual(mockContainer.querySelector('.wt-transfer-banner'), null, 'Wavetable Creator banner is removed');
            assertEqual(mockContainer.querySelector('#btn-wt-official-utility'), null, 'Official transfer utility link is removed');

            assertEqual(mockContainer.querySelector('.wt-format-tag'), null, 'Does not render 33 x 512 format pill');
            assertEqual(mockContainer.querySelector('.wt-slot-grid'), null, 'Does not render hardware slot map grid');
            assertEqual(mockContainer.querySelector('.wt-slot-tile'), null, 'Does not render hardware slot tiles');
            assertEqual(mockContainer.querySelector('#btn-wt-refresh-names'), null, 'Does not render Refresh Names button');

            // Save working table into local library (fresh save needs no confirm prompt)
            let confirmCalls = 0;
            let confirmChoice = 'cancel';
            let lastChoiceOpts = null;
            const origChoice = wtApp._choiceDialog;
            wtApp._choiceDialog = async (opts) => {
                confirmCalls++;
                lastChoiceOpts = opts;
                return confirmChoice;
            };
            wtApp.wavetableUI.currentTable = WavetableEngine.createBlankWavetable('StudioWT', 'basic-morph');
            wtApp.wavetableUI.render();
            const saveBtn = mockContainer.querySelector('#btn-wt-save');
            assert(!!saveBtn, 'Renders Save button');
            await saveBtn.onclick();
            assertEqual(confirmCalls, 0, 'Saving a new wavetable skips overwrite confirmation');
            assertEqual(wtApp.wavetableLibrary.wavetables.length, 1, 'Save stores working wavetable in library');
            assertEqual(wtApp.wavetableLibrary.wavetables[0].name, 'StudioWT', 'Saved wavetable retains name');

            // Saving over the same ID prompts and aborts when cancelled
            wtApp.wavetableUI.currentTable.setSlice(0, new Float32Array(MM2_WT_SAMPLES).fill(0.25));
            confirmChoice = 'cancel';
            await mockContainer.querySelector('#btn-wt-save').onclick();
            assertEqual(confirmCalls, 1, 'Saving existing wavetable prompts for overwrite confirmation');
            assertEqual(lastChoiceOpts && lastChoiceOpts.altLabel, 'Save to New', 'Overwrite dialog exposes Save to New option');
            assert(Math.abs(wtApp.wavetableLibrary.wavetables[0].getSlice(0)[0] - 0.25) > 0.01, 'Cancelling overwrite preserves stored wavetable');

            // Confirming overwrite updates the existing entry
            confirmChoice = 'confirm';
            await mockContainer.querySelector('#btn-wt-save').onclick();
            assertEqual(confirmCalls, 2, 'Confirming overwrite prompts and updates');
            assert(Math.abs(wtApp.wavetableLibrary.wavetables[0].getSlice(0)[0] - 0.25) < 1e-5, 'Confirmed overwrite updates stored wavetable');

            // Choosing Save to New preserves the original and creates a new unique entry
            wtApp.wavetableUI.currentTable.setSlice(0, new Float32Array(MM2_WT_SAMPLES).fill(0.5));
            confirmChoice = 'alt';
            await mockContainer.querySelector('#btn-wt-save').onclick();
            assertEqual(confirmCalls, 3, 'Save to New choice runs from overwrite dialog');
            assertEqual(wtApp.wavetableLibrary.wavetables.length, 2, 'Save to New adds a second library entry');
            assert(wtApp.wavetableLibrary.wavetables[0].id !== wtApp.wavetableLibrary.wavetables[1].id, 'Save to New assigns a distinct ID');
            assertEqual(wtApp.wavetableLibrary.wavetables[1].name, 'StudioWT 2', 'Save to New generates a unique name');
            assert(Math.abs(wtApp.wavetableLibrary.wavetables[0].getSlice(0)[0] - 0.25) < 1e-5, 'Save to New preserves original wavetable');
            assert(Math.abs(wtApp.wavetableLibrary.wavetables[1].getSlice(0)[0] - 0.5) < 1e-5, 'Save to New stores updated waveform in new entry');
            assertEqual(wtApp.wavetableUI.currentTable.id, wtApp.wavetableLibrary.wavetables[1].id, 'Save to New selects the new entry in the editor');

            // Max-length (11 char) name collision truncates cleanly when saving to new
            const longTable = WavetableEngine.createBlankWavetable('12345678901', 'blank');
            wtApp.wavetableLibrary.addWavetable(longTable.clone());
            wtApp.wavetableUI.currentTable = longTable.clone();
            wtApp.wavetableUI.render();
            confirmChoice = 'alt';
            await mockContainer.querySelector('#btn-wt-save').onclick();
            const longCopy = wtApp.wavetableLibrary.wavetables[wtApp.wavetableLibrary.wavetables.length - 1];
            assertEqual(longCopy.name, '123456789 2', 'Save to New fits numeric suffix within 11 characters');
            wtApp.wavetableLibrary.deleteWavetable(longCopy.id);
            wtApp.wavetableLibrary.deleteWavetable(wtApp.wavetableLibrary.wavetables[wtApp.wavetableLibrary.wavetables.length - 1].id);
            wtApp.wavetableLibrary.deleteWavetable(wtApp.wavetableLibrary.wavetables[1].id);

            // Saving a different table with a matching name prompts and overwrites without duplicating
            const dupNameTable = WavetableEngine.createBlankWavetable('studiowt', 'blank');
            wtApp.wavetableUI.currentTable = dupNameTable;
            wtApp.wavetableUI.render();
            confirmChoice = 'confirm';
            await mockContainer.querySelector('#btn-wt-save').onclick();
            assertEqual(confirmCalls, 5, 'Name collision prompts for overwrite confirmation');
            // Confirmed name overwrite does not create a duplicate
            assertEqual(wtApp.wavetableLibrary.wavetables.length, 1, 'Confirmed name overwrite does not create a duplicate');
            wtApp._choiceDialog = origChoice;

            // Inline rename in Local Library (engine + UI button + Enter/Escape + collision + active editor sync)
            const wtToRename = wtApp.wavetableLibrary.wavetables[0];
            wtApp.wavetableUI.currentTable = wtToRename.clone();
            wtApp.wavetableLibrary.addWavetable(WavetableEngine.createBlankWavetable('OtherWT', 'blank'));
            assertEqual(wtApp.wavetableLibrary.renameWavetable(wtToRename.id, 'otherwt'), null, 'Engine rejects case-insensitive duplicate rename');
            assertEqual(wtApp.wavetableLibrary.renameWavetable(wtToRename.id, '   '), null, 'Engine rejects blank rename');

            wtApp.wavetableUI.render();
            const renBtn = mockContainer.querySelector('.btn-wt-rename');
            assert(!!renBtn, 'Renders Rename button in Local Library row');
            renBtn.onclick({ stopPropagation: () => {} });
            const renInput = mockContainer.querySelector('.wt-library-name-input');
            assert(!!renInput, 'Clicking Rename opens inline input');
            assertEqual(renInput.maxLength, MM2_WT_NAME_MAX, 'Inline rename enforces 11-char maxLength');

            // Escape cancels without changing stored name
            renInput.value = 'Canceled';
            renInput.onkeydown({ key: 'Escape', stopPropagation: () => {}, preventDefault: () => {} });
            assertEqual(wtApp.wavetableLibrary.getWavetable(wtToRename.id).name, 'studiowt', 'Escape cancels wavetable rename');

            // Duplicate name is rejected and restores original label
            wtApp.wavetableUI.render();
            mockContainer.querySelector('.btn-wt-rename').onclick({ stopPropagation: () => {} });
            const dupInput = mockContainer.querySelector('.wt-library-name-input');
            dupInput.value = 'OTHERWT';
            dupInput.onkeydown({ key: 'Enter', stopPropagation: () => {}, preventDefault: () => {} });
            assertEqual(wtApp.wavetableLibrary.getWavetable(wtToRename.id).name, 'studiowt', 'Duplicate name collision rejects rename');

            // Valid rename sanitizes to 11 chars, persists, and syncs active editor table name
            wtApp.wavetableUI.render();
            mockContainer.querySelector('.btn-wt-rename').onclick({ stopPropagation: () => {} });
            const okInput = mockContainer.querySelector('.wt-library-name-input');
            okInput.value = 'RenamedTableExtra';
            okInput.onkeydown({ key: 'Enter', stopPropagation: () => {}, preventDefault: () => {} });
            assertEqual(wtApp.wavetableLibrary.getWavetable(wtToRename.id).name, 'RenamedTabl', 'Rename trims to 11-char printable ASCII and updates library');
            assertEqual(wtApp.wavetableUI.currentTable.name, 'RenamedTabl', 'Renaming active wavetable syncs editor header table name');
            wtApp.wavetableLibrary.deleteWavetable(wtApp.wavetableLibrary.wavetables[1].id);

            // Live search filters rows without replacing/unfocusing the search input element
            const extraSearchWt = WavetableEngine.createBlankWavetable('BassGrowl', 'blank');
            wtApp.wavetableLibrary.addWavetable(extraSearchWt);
            wtApp.wavetableUI.render();
            const searchInput = mockContainer.querySelector('.wt-search-input');
            const listEl = mockContainer.querySelector('.wt-library-list');
            assert(!!searchInput && !!listEl, 'Renders search input and library list');
            searchInput.value = 'bass';
            searchInput.oninput();
            assert(mockContainer.querySelector('.wt-search-input') === searchInput, 'Search input node stays mounted during live filtering');
            assertEqual(listEl.children.length, 1, 'Search filters library list to 1 matching entry');
            assertEqual(listEl.children[0].querySelector('.wt-library-name').textContent, 'BassGrowl', 'Filtered row displays matching wavetable');
            searchInput.value = 'nomatch';
            searchInput.oninput();
            assertEqual(listEl.children[0].className, 'wt-library-empty', 'Non-matching query renders empty state');
            searchInput.value = '';
            searchInput.oninput();
            assertEqual(listEl.children.length, 2, 'Clearing search restores all library entries');
            wtApp.wavetableUI.searchQuery = '';
            wtApp.wavetableLibrary.deleteWavetable(extraSearchWt.id);

            // Single clickable Waveform / Harmonics mode toggle with spacing group
            wtApp.wavetableUI.editorMode = 'draw';
            wtApp.wavetableUI.render();
            const modeGroup = mockContainer.querySelector('.wt-mode-group');
            const modeBtn = mockContainer.querySelector('#btn-wt-editor-mode');
            assert(!!modeGroup, 'Renders .wt-mode-group wrapper for spacing');
            assert(!!modeBtn, 'Renders single #btn-wt-editor-mode toggle button');
            assertEqual(modeBtn.textContent, 'Waveform', 'Default mode toggle displays Waveform');
            assertEqual(modeBtn.getAttribute('aria-pressed'), 'false', 'Waveform mode sets aria-pressed false');
            modeBtn.onclick();
            const harmBtn = mockContainer.querySelector('#btn-wt-editor-mode');
            assertEqual(wtApp.wavetableUI.editorMode, 'harmonics', 'Clicking toggle switches editorMode to harmonics');
            assertEqual(harmBtn.textContent, 'Harmonics', 'Harmonics mode toggle displays Harmonics');
            assertEqual(harmBtn.getAttribute('aria-pressed'), 'true', 'Harmonics mode sets aria-pressed true');
            assertEqual(mockContainer.querySelector('.wt-mode-group').children.length, 3, 'Harmonics mode groups toggle with Mag and Phase');
            harmBtn.onclick();
            assertEqual(wtApp.wavetableUI.editorMode, 'draw', 'Clicking toggle again switches back to draw');
            assertEqual(mockContainer.querySelector('#btn-wt-editor-mode').textContent, 'Waveform', 'Toggling back displays Waveform');

            // Play Slices toggle sits to the left of Note knob and gates click-hold audition
            const toneKnobsEl = mockContainer.querySelector('.wt-tone-knobs');
            const playSlicesBtn = mockContainer.querySelector('#btn-wt-play-slices');
            assert(!!toneKnobsEl && !!playSlicesBtn, 'Renders #btn-wt-play-slices inside .wt-tone-knobs');
            assertEqual(toneKnobsEl.children[0].id, 'btn-wt-play-slices', 'Play Slices toggle is placed left of Note knob');
            assertEqual(toneKnobsEl.children[1].id, 'wt-note-knob', 'Note knob follows Play Slices toggle');
            assertEqual(playSlicesBtn.textContent, 'Play Slices', 'Toggle displays Play Slices');
            assertEqual(playSlicesBtn.getAttribute('aria-pressed'), 'true', 'Play Slices defaults to ON');

            let auditionStarts = 0;
            let auditionStops = 0;
            const origStart = wtApp.wavetableUI._startAudition.bind(wtApp.wavetableUI);
            const origStop = wtApp.wavetableUI.stopAudition.bind(wtApp.wavetableUI);
            wtApp.wavetableUI._startAudition = () => { auditionStarts++; return true; };
            wtApp.wavetableUI.stopAudition = () => { auditionStops++; };
            try {
                const drawCanvas = mockContainer.querySelector('.wt-draw-canvas');
                drawCanvas.dispatchEvent({ type: 'pointerdown', button: 0, clientX: 10, clientY: 10, preventDefault: () => {} });
                assertEqual(auditionStarts, 1, 'Click-hold plays note when Play Slices is ON');

                playSlicesBtn.onclick();
                assertEqual(wtApp.wavetableUI.playOnHold, false, 'Clicking Play Slices toggles playOnHold off');
                assert(auditionStops >= 1, 'Turning Play Slices off stops active audition');
                const offBtn = mockContainer.querySelector('#btn-wt-play-slices');
                assertEqual(offBtn.getAttribute('aria-pressed'), 'false', 'Play Slices sets aria-pressed false when off');

                const drawCanvasOff = mockContainer.querySelector('.wt-draw-canvas');
                const waterfallOff = mockContainer.querySelector('.wt-waterfall-canvas');
                drawCanvasOff.dispatchEvent({ type: 'pointerdown', button: 0, clientX: 10, clientY: 10, preventDefault: () => {} });
                waterfallOff.dispatchEvent({ type: 'pointerdown', button: 0, clientX: 10, clientY: 10, preventDefault: () => {} });
                assertEqual(auditionStarts, 1, 'Click-hold on draw or waterfall canvas stays silent when Play Slices is OFF');

                offBtn.onclick();
                assertEqual(wtApp.wavetableUI.playOnHold, true, 'Clicking Play Slices again restores ON state');
            } finally {
                wtApp.wavetableUI._startAudition = origStart;
                wtApp.wavetableUI.stopAudition = origStop;
            }

            // Open Import WAV native dialog and verify Import to Library button
            const mockImportDlg = document.createElement('dialog');
            mockImportDlg.id = 'wt-import-dialog';
            mockImportDlg.showModal = () => { mockImportDlg.open = true; };
            mockImportDlg.close = () => { mockImportDlg.open = false; };
            const mockImportBody = document.createElement('div');
            mockImportBody.id = 'wt-import-dialog-body';
            const mockImportConfirm = document.createElement('button');
            mockImportConfirm.id = 'btn-wt-import-confirm';
            mockImportConfirm.textContent = 'Import to Library';
            const mockImportCancel = document.createElement('button');
            mockImportCancel.id = 'wt-import-cancel-btn';
            document.registerMockElement('wt-import-dialog', mockImportDlg);
            document.registerMockElement('wt-import-dialog-body', mockImportBody);
            document.registerMockElement('btn-wt-import-confirm', mockImportConfirm);
            document.registerMockElement('wt-import-cancel-btn', mockImportCancel);

            const importBtn = mockContainer.querySelector('#btn-wt-import-wav');
            assert(!!importBtn, 'Renders Import WAV button');
            const libCard = mockContainer.querySelector('.wt-library-card');
            assert(!!libCard && !!libCard.querySelector('#btn-wt-import-wav'), 'Import WAV button lives inside Local Library panel');
            assertEqual(mockContainer.querySelector('.wt-editor-header').querySelector('#btn-wt-import-wav'), null, 'Import WAV button is removed from editor header');
            importBtn.onclick();
            assertEqual(mockImportDlg.open, true, 'Import WAV opens native app dialog');
            assertEqual(mockContainer.querySelector('.wt-import-panel'), null, 'Import WAV does not inject inline drawer');
            assert(!!mockImportBody.querySelector('#wt-wav-file-input'), 'Import dialog renders file input');
            assertEqual(mockImportConfirm.textContent, 'Import to Library', 'Import confirm button targets local library');
            mockImportCancel.onclick();
            assertEqual(mockImportDlg.open, false, 'Cancel closes import dialog');
            document.registerMockElement('wt-import-dialog', null);
            document.registerMockElement('wt-import-dialog-body', null);
            document.registerMockElement('btn-wt-import-confirm', null);
            document.registerMockElement('wt-import-cancel-btn', null);

            // Load a library wavetable into editor
            const other = WavetableEngine.createBlankWavetable('LoadedWT', 'basic-morph');
            wtApp.wavetableLibrary.addWavetable(other);
            wtApp.wavetableUI.loadWavetable(other);
            assertEqual(wtApp.wavetableUI.currentTable.name, 'LoadedWT', 'loadWavetable opens selected table in editor');

            // Audition button removed; Note (C0-C8) and Volume (0-127) knobs placed left of New button
            assertEqual(mockContainer.querySelector('#btn-wt-audition'), null, 'Audition toggle button is removed');
            const actionsRow = mockContainer.querySelector('.wt-editor-actions');
            assert(!!actionsRow && actionsRow.children[0].classList.contains('wt-tone-knobs'), 'Tone knobs container sits before New button');
            assertEqual(actionsRow.children[1].id, 'btn-wt-new', 'New button immediately follows tone knobs container');
            const noteKnob = mockContainer.querySelector('#wt-note-knob');
            const volumeKnob = mockContainer.querySelector('#wt-volume-knob');
            assert(!!noteKnob && !!volumeKnob, 'Note and Volume knobs render in wavetable header');
            const noteValEl = noteKnob.querySelector('.knob-value');
            const volValEl = volumeKnob.querySelector('.knob-value');
            assertEqual(noteValEl.textContent, 'C3', 'Default audition note knob displays C3');
            assertEqual(volValEl.textContent, '100', 'Default audition volume knob displays 100');

            noteKnob.dispatchEvent({ type: 'keydown', key: 'Home', preventDefault: () => {} });
            assertEqual(wtApp.wavetableUI.auditionNote, 12, 'Note knob Home moves to MIDI 12 (C0)');
            assertEqual(noteValEl.textContent, 'C0', 'Note knob minimum displays C0');
            noteKnob.dispatchEvent({ type: 'keydown', key: 'End', preventDefault: () => {} });
            assertEqual(wtApp.wavetableUI.auditionNote, 108, 'Note knob End moves to MIDI 108 (C8)');
            assertEqual(noteValEl.textContent, 'C8', 'Note knob maximum displays C8');
            noteKnob.dispatchEvent({ type: 'dblclick', preventDefault: () => {} });
            assertEqual(wtApp.wavetableUI.auditionNote, 48, 'Double-clicking Note knob resets to MIDI 48 (C3)');

            volumeKnob.dispatchEvent({ type: 'keydown', key: 'Home', preventDefault: () => {} });
            assertEqual(wtApp.wavetableUI.auditionVolume, 0, 'Volume knob Home moves to 0');
            volumeKnob.dispatchEvent({ type: 'keydown', key: 'End', preventDefault: () => {} });
            assertEqual(wtApp.wavetableUI.auditionVolume, 127, 'Volume knob End moves to 127');

            let startCalls = 0;
            let stopCalls = 0;
            let lastAudFreq = 0;
            let lastAudVol = 0;
            wtApp.wavetableUI.auditioner = {
                isPlaying: false,
                start(wtArg, shapeArg, freqArg, volArg) {
                    this.isPlaying = true;
                    startCalls++;
                    lastAudFreq = freqArg;
                    lastAudVol = volArg;
                    return true;
                },
                update(wtArg, shapeArg, freqArg, volArg) {
                    lastAudFreq = freqArg;
                    lastAudVol = volArg;
                },
                stop() {
                    this.isPlaying = false;
                    stopCalls++;
                }
            };

            // Waterfall wavetable view: each of the 33 slices is clickable and auditions while held
            const waterfall = mockContainer.querySelector('.wt-waterfall-canvas');
            assert(!!waterfall, 'Waterfall wavetable canvas renders');
            waterfall.getBoundingClientRect = () => ({ left: 0, top: 0, width: 560, height: 128 });
            waterfall.dispatchEvent({ type: 'pointerdown', button: 0, clientX: 280, clientY: 24 });
            assertEqual(wtApp.wavetableUI.activeSlice, 32, 'Clicking top of waterfall selects slice 32');
            assertEqual(startCalls, 1, 'Pointerdown on waterfall starts audition');
            assertEqual(lastAudVol, 127, 'Audition receives Volume knob setting');
            assert(Math.abs(lastAudFreq - 130.8127) < 0.1, 'Audition receives C3 Note knob frequency');
            waterfall.dispatchEvent({ type: 'pointermove', clientX: 280, clientY: 110 });
            assertEqual(wtApp.wavetableUI.activeSlice, 0, 'Dragging to bottom of waterfall selects slice 0');
            waterfall.dispatchEvent({ type: 'pointerup' });
            assertEqual(stopCalls, 1, 'Pointerup stops waterfall audition');

            // Waveform draw canvas: mouse click-and-hold sounds note until pointerup
            const drawCanvas = mockContainer.querySelector('.wt-draw-canvas');
            assert(!!drawCanvas, 'Waveform draw canvas renders');
            assertEqual(drawCanvas.height, 140, 'Waveform editor canvas uses compact 140px height (~82% of 170px)');
            drawCanvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 560, height: 140 });
            drawCanvas.dispatchEvent({ type: 'pointerdown', button: 0, clientX: 140, clientY: 42 });
            assertEqual(startCalls, 2, 'Pointerdown on waveform canvas starts audition');
            assertEqual(wtApp.wavetableUI.auditioner.isPlaying, true, 'Note stays sounding while mouse button is held on waveform');
            drawCanvas.dispatchEvent({ type: 'pointerup' });
            assertEqual(stopCalls, 2, 'Pointerup on waveform canvas stops audition');
            assertEqual(wtApp.wavetableUI.auditioner.isPlaying, false, 'Note stops on pointerup');

            // Spell out "Keyframe" on Mark/Unmark button
            const kfBtn = mockContainer.querySelector('#btn-wt-keyframe');
            assert(!!kfBtn, 'Keyframe toggle button exists');
            assertEqual(kfBtn.textContent, 'Unmark Keyframe', 'Spells out Unmark Keyframe for active keyframe slice');
            kfBtn.onclick();
            assertEqual(mockContainer.querySelector('#btn-wt-keyframe').textContent, 'Mark Keyframe', 'Spells out Mark Keyframe when active slice is unmarked');

            // Select All button next to Morph buttons runs transforms across all 33 slices at once
            const modeBar = mockContainer.querySelector('.wt-mode-bar');
            const selectAllBtn = mockContainer.querySelector('#btn-wt-select-all');
            assert(!!selectAllBtn, 'Select All button renders');
            assertEqual(selectAllBtn.textContent, 'Select All', 'Select All button displays Select All');
            assertEqual(modeBar.children[modeBar.children.length - 1], selectAllBtn, 'Select All sits immediately next to Morph buttons');

            const origMask = [...wtApp.wavetableUI.currentTable.keyframeMask];
            for (let s = 0; s < MM2_WT_SLICES; s++) {
                wtApp.wavetableUI.currentTable.setSlice(s, new Float32Array(MM2_WT_SAMPLES).fill(0.5), { markKeyframe: false });
            }
            selectAllBtn.onclick();
            assertEqual(wtApp.wavetableUI.selectAll, true, 'Clicking Select All enables multi-slice selection');
            const updatedSliceBtns = mockContainer.querySelectorAll('.wt-slice-btn');
            assert(updatedSliceBtns.every(b => b.classList.contains('selected-all')), 'All 33 slice buttons highlight in Select All mode');

            const invertBtn = mockContainer.querySelectorAll('.wt-transform-btn').find(b => b.textContent === 'Invert');
            assert(!!invertBtn, 'Invert transform button exists');
            invertBtn.onclick();
            let allInverted = true;
            for (let s = 0; s < MM2_WT_SLICES; s++) {
                if (Math.abs(wtApp.wavetableUI.currentTable.getSlice(s)[0] + 0.5) > 1e-6) {
                    allInverted = false;
                }
            }
            assert(allInverted, 'Invert transform with Select All inverts all 33 slices');
            assertEqual(JSON.stringify(wtApp.wavetableUI.currentTable.keyframeMask), JSON.stringify(origMask), 'Select All transform preserves existing keyframe mask');

            // Mark/Unmark Keyframe works across all 33 slices when Select All is active
            const kfAllBtn = mockContainer.querySelector('#btn-wt-keyframe');
            assertEqual(kfAllBtn.textContent, 'Mark All Keyframes', 'Keyframe button shows Mark All Keyframes when Select All is active');
            kfAllBtn.onclick();
            assertEqual(wtApp.wavetableUI.currentTable.keyframeMask.every(Boolean), true, 'Mark All Keyframes marks all 33 slices');
            assertEqual(mockContainer.querySelector('#btn-wt-keyframe').textContent, 'Unmark All Keyframes', 'Keyframe button flips to Unmark All Keyframes');
            mockContainer.querySelector('#btn-wt-keyframe').onclick();
            assertEqual(wtApp.wavetableUI.currentTable.keyframeMask.every(v => !v), true, 'Unmark All Keyframes clears all 33 slices');
        } finally {
            document.registerMockElement('wavetables-container', null);
        }
    });

    await runSection('\n--- [59] PeriodicWave FFT and Click-Free WavetableAuditioner ---', async () => {
        // 1. FFT PeriodicWave coefficients for pure sine and cosine
        const sine = WavetableEngine.generateWave('sine');
        const sineCoeffs = WavetableEngine.computePeriodicWaveCoeffs(sine);
        assertEqual(sineCoeffs.real.length, 256, 'PeriodicWave real array has 256 bins');
        assertEqual(sineCoeffs.imag.length, 256, 'PeriodicWave imag array has 256 bins');
        assertEqual(sineCoeffs.real[0], 0, 'DC real bin is zero');
        assertEqual(sineCoeffs.imag[0], 0, 'DC imag bin is zero');
        assert(Math.abs(sineCoeffs.real[1]) < 1e-5, 'Pure sine real[1] is ~0');
        assert(Math.abs(sineCoeffs.imag[1] - 1) < 1e-5, 'Pure sine imag[1] is ~1');
        assert(Math.abs(sineCoeffs.imag[2]) < 1e-5, 'Pure sine 2nd harmonic is ~0');

        const cosine = new Float32Array(MM2_WT_SAMPLES);
        for (let i = 0; i < MM2_WT_SAMPLES; i++) {
            cosine[i] = Math.cos((2 * Math.PI * i) / MM2_WT_SAMPLES);
        }
        const cosCoeffs = WavetableEngine.computePeriodicWaveCoeffs(cosine);
        assert(Math.abs(cosCoeffs.real[1] - 1) < 1e-5, 'Pure cosine real[1] is ~1');
        assert(Math.abs(cosCoeffs.imag[1]) < 1e-5, 'Pure cosine imag[1] is ~0');

        // 2. Phase-locked two-oscillator auditioner with mock AudioContext
        const createdOscs = [];
        const createdWaves = [];
        const makeParam = () => ({
            calls: [],
            setValueAtTime(v, t) { this.calls.push({ fn: 'setValueAtTime', v, t }); },
            setTargetAtTime(v, t, tau) { this.calls.push({ fn: 'setTargetAtTime', v, t, tau }); }
        });
        const mockCtx = {
            currentTime: 1.0,
            state: 'running',
            destination: {},
            createPeriodicWave(real, imag, opts) {
                const w = { real, imag, opts };
                createdWaves.push(w);
                return w;
            },
            createGain() {
                return { gain: makeParam(), connect() {}, disconnect() {} };
            },
            createOscillator() {
                const osc = {
                    frequency: makeParam(),
                    waveCalls: [],
                    startCalls: [],
                    stopCalls: [],
                    onended: null,
                    setPeriodicWave(w) { this.waveCalls.push(w); },
                    connect() {},
                    disconnect() {},
                    start(t) { this.startCalls.push(t); },
                    stop(t) { this.stopCalls.push(t); }
                };
                createdOscs.push(osc);
                return osc;
            }
        };

        const aud = new WavetableAuditioner();
        aud.ctx = mockCtx;
        const wt = WavetableEngine.createBlankWavetable('MorphAud', 'basic-morph');

        assertEqual(aud.start(wt, 0, 130.81, 64), true, 'start returns true with volume');
        assertEqual(createdOscs.length, 2, 'start creates exactly 2 oscillators');
        assertEqual(createdOscs[0].startCalls[0], createdOscs[1].startCalls[0], 'Both oscillators start at the exact same timestamp');
        const waveCountAfterStart = createdOscs[0].waveCalls.length + createdOscs[1].waveCalls.length;
        assertEqual(waveCountAfterStart, 2, 'Each oscillator receives one initial PeriodicWave');
        const initMasterTarget = aud.masterGain.gain.calls.find(c => c.fn === 'setTargetAtTime');
        assert(!!initMasterTarget && Math.abs(initMasterTarget.v - aud._volumeToGain(64)) < 1e-6, 'start applies volume gain curve');
        aud.update(wt, 0, 261.62, 127);
        const updatedMasterTarget = aud.masterGain.gain.calls[aud.masterGain.gain.calls.length - 1];
        assert(Math.abs(updatedMasterTarget.v - aud._volumeToGain(127)) < 1e-6, 'update adjusts master gain for Volume knob');

        // Sweeping within slice pair [0, 1] (shape 1, 2, 3 -> sliceFloat 0.25, 0.50, 0.76)
        mockCtx.currentTime = 1.1;
        aud.update(wt, 1);
        aud.update(wt, 2);
        aud.update(wt, 3);
        assertEqual(createdOscs.length, 2, 'Sweeping within slice pair creates 0 new oscillators');
        assertEqual(createdOscs[0].waveCalls.length + createdOscs[1].waveCalls.length, 2, 'Sweeping within slice pair calls setPeriodicWave 0 additional times');
        assert(aud.voices[0].gain.gain.calls.some(c => c.fn === 'setTargetAtTime'), 'Sweeping updates gain via setTargetAtTime');

        // Crossing boundary into slice pair [1, 2] (shape 5 -> sliceFloat 1.26)
        const v0WavesBefore = createdOscs[0].waveCalls.length;
        const v1WavesBefore = createdOscs[1].waveCalls.length;
        mockCtx.currentTime = 1.2;
        aud.update(wt, 5);
        assertEqual(createdOscs.length, 2, 'Boundary crossing creates 0 new oscillators');
        assertEqual(createdOscs[1].waveCalls.length, v1WavesBefore, 'Matching slice-1 oscillator stays untouched');
        assertEqual(createdOscs[0].waveCalls.length, v0WavesBefore + 1, 'Only the swapped oscillator receives a new PeriodicWave');

        // Editing slice 1 increments revision and crossfades without restarting oscillators
        const revBefore = wt._sliceRevisions[1];
        wt.setSlice(1, WavetableEngine.generateWave('square'));
        assertEqual(wt._sliceRevisions[1], revBefore + 1, 'setSlice increments _sliceRevisions[1]');
        mockCtx.currentTime = 1.3;
        aud.update(wt, 4); // sliceFloat ~1.008 -> inside [1, 2] but slice 1 revision is stale
        assertEqual(createdOscs.length, 2, 'Editing active slice does not restart oscillators');
        assert(createdOscs[0].waveCalls.length + createdOscs[1].waveCalls.length > v0WavesBefore + v1WavesBefore + 1, 'Editing active slice updates PeriodicWave on a voice');

        // stop() fades master gain toward 0 and schedules delayed osc.stop(t > now)
        const masterGain = aud.masterGain;
        mockCtx.currentTime = 1.5;
        aud.stop();
        assertEqual(aud.isPlaying, false, 'stop marks auditioner inactive');
        const fadeCall = masterGain.gain.calls.find(c => c.fn === 'setTargetAtTime' && c.v === 0);
        assert(!!fadeCall, 'stop fades master gain toward 0');
        assert(createdOscs[0].stopCalls[0] > 1.5, 'osc 0 stop scheduled after fade time');
        assert(createdOscs[1].stopCalls[0] > 1.5, 'osc 1 stop scheduled after fade time');
    });

    await runSection('\n--- [61] Wavetable Hardware Record Encoding (0x30) ---', async () => {
        // Silent + pure-DC slices stay zero; square wave hits +-100 in band0 and +-127 in band7
        const wt = WavetableEngine.createBlankWavetable('TESTWT01', 'basic-morph');
        const zero = new Float32Array(MM2_WT_SAMPLES);
        const dc = new Float32Array(MM2_WT_SAMPLES).fill(0.5);
        const square = new Float32Array(MM2_WT_SAMPLES);
        const sineDc = new Float32Array(MM2_WT_SAMPLES);
        for (let i = 0; i < MM2_WT_SAMPLES; i++) {
            square[i] = i < 256 ? 1 : -1;
            sineDc[i] = 0.5 + 0.5 * Math.sin((2 * Math.PI * i) / MM2_WT_SAMPLES);
        }
        for (let s = 0; s < MM2_WT_SLICES; s++) wt.setSlice(s, zero);
        wt.setSlice(0, zero);
        wt.setSlice(1, dc);
        wt.setSlice(2, square);
        wt.setSlice(3, sineDc);

        const rec = WavetableEngine.encodeWavetableRecord(wt, 'a-b_1234567');
        assertEqual(rec.length, SYSEX_WT_RECORD_LEN, 'Record is strictly 32,768 bytes');
        const s8 = new Int8Array(rec.buffer);

        // Silent and pure-DC slices are all zero across band0
        let silentNz = 0;
        let dcNz = 0;
        for (let n = 0; n < MM2_WT_SAMPLES; n++) {
            if (s8[n] !== 0) silentNz++;
            if (s8[MM2_WT_SAMPLES + n] !== 0) dcNz++;
        }
        assertEqual(silentNz, 0, 'Silent slice encodes to all zeros');
        assertEqual(dcNz, 0, 'Pure DC slice encodes to all zeros after DC removal');

        // Square wave band0 scales to +-100 (headroom for Gibbs overshoot), band7 peaks at +-127
        assertEqual(s8[2 * 512], 100, 'Square band0 starts at +100');
        assertEqual(s8[2 * 512 + 256], -100, 'Square band0 flips to -100');
        let b7Peak = 0;
        for (let n = 0; n < 32; n++) {
            b7Peak = Math.max(b7Peak, Math.abs(s8[31680 + 2 * 32 + n]));
        }
        assertEqual(b7Peak, 127, 'Global peak normalization lands square band7 at 127');

        // Sine + DC is centered around 0
        let sumSinDc = 0;
        for (let n = 0; n < MM2_WT_SAMPLES; n++) sumSinDc += s8[3 * 512 + n];
        assert(Math.abs(sumSinDc) <= 2, 'DC offset is removed before normalization');

        // Name field at offset 32736..32746 and zero padding 32747..32767
        const decodedName = String.fromCharCode(...rec.slice(32736, 32747));
        assertEqual(decodedName, 'a-b_1234567', '11-byte printable ASCII name written verbatim');
        assertEqual(rec.slice(32747).every(b => b === 0), true, 'Trailing 21 reserved bytes are zero');

        // Space padding for short names
        const recShort = WavetableEngine.encodeWavetableRecord(wt, 'TESTWT01');
        assertEqual(String.fromCharCode(...recShort.slice(32736, 32747)), 'TESTWT01   ', 'Short names right-pad with spaces');

        // SysEx framing and nibble round-trip
        const sysex = WavetableEngine.encodeWavetableSysEx(recShort, 47);
        assertEqual(sysex.length, SYSEX_WT_WRITE_LEN, 'SysEx is strictly 65,546 bytes');
        assertEqual(sysex[6], CMD_WRITE_WAVETABLE, 'SysEx opcode is 0x30');
        assertEqual(sysex[7], 47, 'Slot WT48 encodes as 0-based index 47 (0x2F)');
        assertEqual(sysex[8], 0x01, 'Format version byte is 0x01');
        assertEqual(sysex[SYSEX_WT_WRITE_LEN - 1], 0xF7, 'SysEx terminates with F7');
        let nibErr = 0;
        for (let i = 0; i < SYSEX_WT_RECORD_LEN; i++) {
            const hi = sysex[9 + i * 2];
            const lo = sysex[10 + i * 2];
            if (hi > 15 || lo > 15 || ((hi << 4) | lo) !== recShort[i]) nibErr++;
        }
        assertEqual(nibErr, 0, 'High-nibble-first encoding round-trips all 32,768 bytes cleanly');

        // Slot bounds check
        let threwSlot = false;
        try { WavetableEngine.encodeWavetableSysEx(recShort, 48); } catch (_) { threwSlot = true; }
        assertEqual(threwSlot, true, 'Rejects out-of-range slot index 48');
    });

    await runSection('\n--- [62] MidiManager.writeWavetable Handshake and Recovery Lock ---', async () => {
        const midi = new MidiManager();
        const sentFrames = [];
        midi.inPort = { id: 'in-1', name: 'MM2 In' };
        midi.outPort = {
            id: 'out-1',
            name: 'MM2 Out',
            send(data) { sentFrames.push(new Uint8Array(data)); }
        };
        const wt = WavetableEngine.createBlankWavetable('FlashWT', 'basic-morph');

        // 1. BUSY rejects cleanly WITHOUT setting recovery lock
        const pBusy = midi.writeWavetable(wt, 47);
        assertEqual(sentFrames.length, 1, 'Sends one 0x30 message');
        assertEqual(sentFrames[0].length, SYSEX_WT_WRITE_LEN, 'Sent frame is 65,546 bytes');
        midi.handleCompleteSysEx(new Uint8Array([...SYSEX_HEADER, CMD_STATUS, STATUS_BUSY, 0xF7]));
        let busyErr = null;
        try { await pBusy; } catch (e) { busyErr = e; }
        assert(!!busyErr && busyErr.message.includes('BUSY'), 'BUSY rejects with clear error');
        assertEqual(midi.wavetableRecoverySlot, null, 'BUSY does not lock recovery slot');
        assertEqual(sentFrames.length, 1, 'Never auto-retries 0x30 on BUSY');

        // 2. ERROR sets recovery lock and blocks other slots until same slot succeeds
        const pErr = midi.writeWavetable(wt, 47);
        midi.handleCompleteSysEx(new Uint8Array([...SYSEX_HEADER, CMD_STATUS, STATUS_ERROR, 0xF7]));
        let errObj = null;
        try { await pErr; } catch (e) { errObj = e; }
        assert(!!errObj && errObj.message.includes('Retry same block'), 'ERROR guides user to Retry same block');
        assertEqual(midi.wavetableRecoverySlot, 47, 'ERROR locks recovery to failed slot WT48');

        let otherBlocked = false;
        try { await midi.writeWavetable(wt, 46); } catch (e) { otherBlocked = e.message.includes('WT48'); }
        assertEqual(otherBlocked, true, 'Blocks writing to WT47 while WT48 requires recovery');

        // 3. Resending same slot WT48 succeeds, clears recovery lock, and triggers 0x71 refresh
        const beforeCount = sentFrames.length;
        const pOk = midi.writeWavetable(wt, 47);
        midi.handleCompleteSysEx(new Uint8Array([...SYSEX_HEADER, CMD_STATUS, STATUS_OK, 0xF7]));
        // Respond to automatic post-write 0x71 refresh
        await new Promise(r => setTimeout(r, 10));
        assertEqual(sentFrames[beforeCount + 1][6], CMD_QUERY_WT_NAMES, 'Refreshes wavetable names via 0x71 after OK');
        const replyNames = new Uint8Array(SYSEX_WT_NAMES_LEN);
        replyNames.set([...SYSEX_HEADER, CMD_WT_NAMES_REPLY], 0);
        replyNames.fill(32, 7, 535);
        for (let i = 0; i < 7; i++) replyNames[7 + 47 * 11 + i] = 'FlashWT'.charCodeAt(i);
        replyNames[535] = 0xF7;
        midi.handleCompleteSysEx(replyNames);
        midi.handleCompleteSysEx(new Uint8Array([...SYSEX_HEADER, CMD_STATUS, STATUS_OK, 0xF7]));
        const res = await pOk;
        assertEqual(res.ok, true, 'Retry write resolves ok');
        assertEqual(res.namesRefreshed, true, 'Post-write name refresh succeeds');
        assertEqual(midi.wavetableRecoverySlot, null, 'Recovery lock clears after successful retry');

        // 4. WavetableUI renders Send to MM2 button
        const mockContainer = document.createElement('div');
        mockContainer.id = 'wavetables-container';
        document.registerMockElement('wavetables-container', mockContainer);
        try {
            const wtApp = new App();
            wtApp.wavetableUI.render();
            assertEqual(mockContainer.querySelector('#btn-wt-export-wav'), null, 'Export WAV button is removed from wavetable editor header');
            assert(!!mockContainer.querySelector('#btn-wt-send-hw'), 'WavetableUI renders Send to MM2 button');
        } finally {
            document.registerMockElement('wavetables-container', null);
        }
    });

    await runSection('\n--- [63] Wavetables Keyboard Shortcuts and Help Dialog ---', async () => {
        const mockContainer = document.createElement('div');
        mockContainer.id = 'wavetables-container';
        document.registerMockElement('wavetables-container', mockContainer);
        const editorHelp = document.createElement('dialog');
        editorHelp.id = 'shortcuts-dialog';
        editorHelp.showModal = () => { editorHelp.open = true; };
        editorHelp.close = () => { editorHelp.open = false; };
        const wtHelp = document.createElement('dialog');
        wtHelp.id = 'wt-shortcuts-dialog';
        wtHelp.showModal = () => { wtHelp.open = true; };
        wtHelp.close = () => { wtHelp.open = false; };
        document.registerMockElement('shortcuts-dialog', editorHelp);
        document.registerMockElement('wt-shortcuts-dialog', wtHelp);

        try {
            const wtApp = new App();
            wtApp.wavetableUI.currentTable = WavetableEngine.createBlankWavetable('KeyWT', 'basic-morph');
            let qwertyState = true;
            wtApp.auditionKeyboard = { setQwertyEnabled(v) { qwertyState = v; } };
            let plays = 0;
            let stops = 0;
            wtApp.wavetableUI.auditioner = {
                isPlaying: false,
                start() { this.isPlaying = true; plays++; return true; },
                update() {},
                stop() { this.isPlaying = false; stops++; }
            };

            wtApp.switchView('wavetables');
            assertEqual(qwertyState, false, 'Switching to Wavetables pauses QWERTY piano notes');

            const ui = wtApp.wavetableUI;
            assertEqual(ui.activeSlice, 0, 'Starts on slice 0');
            assertEqual(ui.handleKeyDown({ key: 'ArrowUp', preventDefault() {} }), true, 'ArrowUp handled');
            assertEqual(ui.activeSlice, 1, 'ArrowUp moves to slice 1');
            assertEqual(ui.handleKeyDown({ key: 'End', preventDefault() {} }), true, 'End handled');
            assertEqual(ui.activeSlice, 32, 'End jumps to slice 32');
            assertEqual(ui.handleKeyDown({ key: 'ArrowDown', preventDefault() {} }), true, 'ArrowDown handled');
            assertEqual(ui.activeSlice, 31, 'ArrowDown moves to slice 31');
            assertEqual(ui.handleKeyDown({ key: 'Home', preventDefault() {} }), true, 'Home handled');
            assertEqual(ui.activeSlice, 0, 'Home jumps to slice 0');

            // K toggles keyframe
            const kf0 = ui.currentTable.keyframeMask[0];
            ui.handleKeyDown({ key: 'k', preventDefault() {} });
            assertEqual(ui.currentTable.keyframeMask[0], !kf0, 'K toggles keyframe on active slice');

            // A toggles Select All, K toggles all keyframes
            ui.handleKeyDown({ key: 'a', preventDefault() {} });
            assertEqual(ui.selectAll, true, 'A toggles Select All on');
            ui.handleKeyDown({ key: 'K', preventDefault() {} });
            assertEqual(ui.currentTable.keyframeMask.every(Boolean), true, 'K with Select All marks all 33 keyframes');
            ui.handleKeyDown({ key: 'a', preventDefault() {} });
            assertEqual(ui.selectAll, false, 'A toggles Select All off');

            // Space toggles audition play/stop
            ui.handleKeyDown({ key: ' ', code: 'Space', preventDefault() {} });
            assertEqual(plays, 1, 'Space starts audition');
            ui.handleKeyDown({ key: ' ', code: 'Space', preventDefault() {} });
            assertEqual(stops, 1, 'Space stops audition');

            // D removes DC offset and N normalizes
            const dcWave = new Float32Array(MM2_WT_SAMPLES).fill(0.4);
            for (let i = 0; i < MM2_WT_SAMPLES; i++) dcWave[i] += (i < 256 ? 0.1 : -0.1);
            ui.currentTable.setSlice(0, dcWave, { markKeyframe: true });
            ui.handleKeyDown({ key: 'd', preventDefault() {} });
            assert(Math.abs(ui.currentTable.getSlice(0)[0] - 0.1) < 1e-5, 'D removes DC offset');
            ui.handleKeyDown({ key: 'n', preventDefault() {} });
            assert(Math.abs(ui.currentTable.getSlice(0)[0] - 0.99) < 1e-5, 'N normalizes slice to target peak 0.99');

            // Ignores keys when typing in an input
            assertEqual(ui.handleKeyDown({ key: 'k', target: { tagName: 'INPUT' }, preventDefault() {} }), false, 'Ignores shortcut keys inside INPUT');

            // View-aware Help dialog dispatch
            assertEqual(wtApp.openShortcutsDialog(), true, 'Opens wavetable help dialog on Wavetables view');
            assertEqual(wtHelp.open, true, 'wt-shortcuts-dialog opens on Wavetables view');
            assertEqual(!!editorHelp.open, false, 'Editor shortcuts-dialog stays closed on Wavetables view');
            wtApp.closeShortcutsDialog();
            assertEqual(wtHelp.open, false, 'closeShortcutsDialog closes wt-shortcuts-dialog');
            assertEqual(qwertyState, false, 'Closing help on Wavetables keeps QWERTY piano disabled');

            wtApp.switchView('editor');
            assertEqual(qwertyState, true, 'Switching back to Editor re-enables QWERTY piano');
            assertEqual(wtApp.openShortcutsDialog(), true, 'Opens editor help dialog on Editor view');
            assertEqual(editorHelp.open, true, 'shortcuts-dialog opens on Editor view');
            assertEqual(wtHelp.open, false, 'wt-shortcuts-dialog stays closed on Editor view');
            wtApp.closeShortcutsDialog();
        } finally {
            document.registerMockElement('wavetables-container', null);
            document.registerMockElement('shortcuts-dialog', null);
            document.registerMockElement('wt-shortcuts-dialog', null);
        }
    });
});
