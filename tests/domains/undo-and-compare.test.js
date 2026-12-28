/**
 * Domain Tests: Undo/Redo & Compare Buffer
 */
MM2TestRunner.register('Undo/Redo & Compare Buffer', async ({ assert, assertEqual, logger, runSection }) => {
    await runSection('\n--- [11] Live Editing Undo/Redo & Compare Buffer Tests ---', async () => {
        const app = new App();
        const initialCutoff = app.activeTimbre.getValue('FILTER_FREQ'); // Default 255
        assertEqual(initialCutoff, 255, 'Initial filter cutoff is 255');

        // Apply change and verify undo
        app.onParameterChanged('FILTER_FREQ', 180);
        assertEqual(app.undoStack.length, 1, 'Undo stack recorded parameter change');

        app.undo();
        assertEqual(app.activeTimbre.getValue('FILTER_FREQ'), 255, 'Undo restored filter cutoff to 255');
        assertEqual(app.redoStack.length, 1, 'Redo stack contains undid change');

        app.redo();
        assertEqual(app.activeTimbre.getValue('FILTER_FREQ'), 180, 'Redo restored modified cutoff to 180');

        // Test Compare Buffer (A/B testing original vs edited)
        app.originalSnapshotA = app.activeTimbre.clone(); // Snapshot cutoff = 180
        app.activeTimbre.setValue('FILTER_FREQ', 60);     // Edited cutoff = 60

        app.toggleCompare(true); // Switch to Original
        assertEqual(app.isComparing, true, 'Compare mode is active');
        assertEqual(app.activeTimbre.getValue('FILTER_FREQ'), 180, 'Compare mode auditions original sound snapshot');

        app.toggleCompare(false); // Return to Edited
        assertEqual(app.isComparing, false, 'Compare mode exited');
        assertEqual(app.activeTimbre.getValue('FILTER_FREQ'), 60, 'Exiting compare mode restored edited sound');

        // Live Sync disables Compare
        const mockBtnCompare = { disabled: false, title: '', textContent: 'Compare: Off', classList: { add() {}, remove() {} } };
        document.registerMockElement('btn-prog-compare', mockBtnCompare);
        app.midi.inPort = { id: 'in-1', name: 'MicroMonsta 2' };
        app.midi.outPort = { id: 'out-1', name: 'MicroMonsta 2', send: () => { } };
        app.midi.hardwareResponsive = true;

        // Entering Live Sync while comparing exits Compare and disables button
        app.toggleCompare(true);
        assertEqual(app.isComparing, true, 'Compare mode entered before Live Sync');
        app.midi.liveSync = true;
        app.updateLiveSyncUI();
        assertEqual(app.isComparing, false, 'Enabling Live Sync exits Compare mode');
        assertEqual(mockBtnCompare.disabled, true, 'Compare button is disabled in Live Sync mode');

        // toggleCompare(true) is a no-op while Live Sync is active
        app.toggleCompare(true);
        assertEqual(app.isComparing, false, 'toggleCompare(true) is ignored while Live Sync is active');

        // Disabling Live Sync re-enables Compare button
        app.midi.liveSync = false;
        app.updateLiveSyncUI();
        assertEqual(mockBtnCompare.disabled, false, 'Compare button is re-enabled when Live Sync is disabled');
        document.registerMockElement('btn-prog-compare', null);
    });

    await runSection('\n--- [20] Undo/Redo & Levels of Undo Setting Tests ---', async () => {
        const undoApp = new App();

        // 1. Initial maxHistory defaults to 20
        assertEqual(undoApp.maxHistory, 20, 'Default undo levels is 20');
        assertEqual(undoApp.undoStack.length, 0, 'Undo stack starts empty');
        assertEqual(undoApp.redoStack.length, 0, 'Redo stack starts empty');

        // 2. setUndoLevels clamps and persists
        undoApp.setUndoLevels(50);
        assertEqual(undoApp.maxHistory, 50, 'setUndoLevels updates maxHistory to 50');
        assertEqual(window.localStorage.getItem('mm2_undo_levels'), '50', 'Persists undo levels to localStorage');

        undoApp.setUndoLevels(150);
        assertEqual(undoApp.maxHistory, 100, 'setUndoLevels clamps maximum to 100');

        undoApp.setUndoLevels(-10);
        assertEqual(undoApp.maxHistory, 1, 'setUndoLevels clamps minimum to 1');

        undoApp.setUndoLevels(20);
        assertEqual(undoApp.maxHistory, 20, 'Restored undo levels to 20');

        // 3. Truncating stack when maxHistory decreases
        for (let i = 0; i < 10; i++) {
            undoApp.recordUndo('OSC1_SHAPE', i, i + 1);
        }
        assertEqual(undoApp.undoStack.length, 10, 'Recorded 10 undo entries');
        undoApp.setUndoLevels(5);
        assertEqual(undoApp.undoStack.length, 5, 'Lowering maxHistory to 5 truncates undo stack');
        undoApp.undoStack = [];
        undoApp.redoStack = [];
        undoApp.setUndoLevels(20);

        // 4. Knob wiggling does NOT generate undo entries until released
        const osc1Prog = undoApp.activeTimbre;
        osc1Prog.setValue('FILTER_FREQ', 64);
        const knobContainer = createKnob('FILTER_FREQ', () => osc1Prog, (k, v, m) => undoApp.onParameterChanged(k, v, m));
        const canvas = knobContainer.querySelector('canvas') || knobContainer;

        // Simulate pointerdown
        canvas.dispatchEvent({ type: 'pointerdown', clientX: 100, clientY: 100, preventDefault: () => { } });
        assertEqual(undoApp.undoStack.length, 0, 'Pointerdown does not create undo entry');

        // Simulate pointermoves (wiggling)
        window.dispatchEvent({ type: 'pointermove', clientX: 100, clientY: 80 }); // moved up
        assert(osc1Prog.getValue('FILTER_FREQ') !== 64, 'Wiggling updates parameter value');
        assertEqual(undoApp.undoStack.length, 0, 'Interim pointermove does not add to undo stack');

        window.dispatchEvent({ type: 'pointermove', clientX: 100, clientY: 120 }); // moved down
        assertEqual(undoApp.undoStack.length, 0, 'Subsequent pointermove does not add to undo stack');

        window.dispatchEvent({ type: 'pointermove', clientX: 100, clientY: 60 }); // moved up higher
        const draggedVal = osc1Prog.getValue('FILTER_FREQ');
        assertEqual(undoApp.undoStack.length, 0, 'Still 0 undo entries while dragging');

        // Simulate pointerup (release)
        window.dispatchEvent({ type: 'pointerup' });
        assertEqual(undoApp.undoStack.length, 1, 'Releasing knob creates exactly 1 undo entry');
        assertEqual(undoApp.undoStack[0].prevVal, 64, 'Undo entry remembers initial startVal (64)');
        assertEqual(undoApp.undoStack[0].newVal, draggedVal, 'Undo entry remembers final newVal');

        // 5. Undo restores starting value, Redo restores dragged value
        undoApp.undo();
        assertEqual(osc1Prog.getValue('FILTER_FREQ'), 64, 'undo() restores parameter to initial value (64)');
        assertEqual(undoApp.undoStack.length, 0, 'undoStack popped to 0');
        assertEqual(undoApp.redoStack.length, 1, 'redoStack has 1 action');

        undoApp.redo();
        assertEqual(osc1Prog.getValue('FILTER_FREQ'), draggedVal, 'redo() restores parameter to dragged value');
        assertEqual(undoApp.undoStack.length, 1, 'undoStack restored to 1');
        assertEqual(undoApp.redoStack.length, 0, 'redoStack popped to 0');

        // 6. Knob wiggled and returned to original value before release creates 0 entries
        undoApp.undoStack = [];
        undoApp.redoStack = [];
        osc1Prog.setValue('FILTER_FREQ', 64);

        canvas.dispatchEvent({ type: 'pointerdown', clientX: 100, clientY: 100, preventDefault: () => { } });
        window.dispatchEvent({ type: 'pointermove', clientX: 100, clientY: 70 });
        window.dispatchEvent({ type: 'pointermove', clientX: 100, clientY: 100 }); // back to starting position
        window.dispatchEvent({ type: 'pointerup' });
        assertEqual(undoApp.undoStack.length, 0, 'Wiggling back to initial value creates 0 undo entries on release');

        // 7. Bipolar slider wiggling and release
        osc1Prog.setValue('MTX1_AMT', 128);
        const sliderContainer = createBipolarSlider('MTX1_AMT', () => osc1Prog, (k, v, m) => undoApp.onParameterChanged(k, v, m));
        const sliderRange = sliderContainer.querySelector('input[type="range"]');

        sliderRange.dispatchEvent({ type: 'pointerdown' });
        sliderRange.value = '180';
        sliderRange.dispatchEvent({ type: 'input' });
        assertEqual(osc1Prog.getValue('MTX1_AMT'), 180, 'Slider input updates parameter');
        assertEqual(undoApp.undoStack.length, 0, 'Slider input event does not create undo entry');

        sliderRange.value = '210';
        sliderRange.dispatchEvent({ type: 'input' });
        assertEqual(undoApp.undoStack.length, 0, 'Subsequent slider input does not create undo entry');

        sliderRange.dispatchEvent({ type: 'change' });
        assertEqual(undoApp.undoStack.length, 1, 'Slider change event creates exactly 1 undo entry');
        assertEqual(undoApp.undoStack[0].prevVal, 128, 'Slider undo entry recorded center (128)');
        assertEqual(undoApp.undoStack[0].newVal, 210, 'Slider undo entry recorded 210');

        undoApp.undo();
        assertEqual(osc1Prog.getValue('MTX1_AMT'), 128, 'undo() restores slider to 128');

        // 8. Toggle button generates 1 undo entry
        undoApp.undoStack = [];
        undoApp.redoStack = [];
        osc1Prog.setValue('ARP_OFF_ON', 0);
        const arpToggle = createToggleButton('ARP_OFF_ON', () => osc1Prog, (k, v, m) => undoApp.onParameterChanged(k, v, m));
        const arpBtn = arpToggle.querySelector('button');
        arpBtn.click();
        assertEqual(osc1Prog.getValue('ARP_OFF_ON'), 1, 'Toggle clicked sets value to 1');
        assertEqual(undoApp.undoStack.length, 1, 'Toggle click creates 1 undo entry');
        assertEqual(undoApp.undoStack[0].prevVal, 0, 'Toggle prevVal is 0');
        assertEqual(undoApp.undoStack[0].newVal, 1, 'Toggle newVal is 1');

        undoApp.undo();
        assertEqual(osc1Prog.getValue('ARP_OFF_ON'), 0, 'undo() restores toggle to 0');

        // 9. Batch operation undo/redo (Clear Arp Pattern)
        undoApp.undoStack = [];
        undoApp.redoStack = [];
        for (let s = 1; s <= 16; s++) {
            const num = s.toString().padStart(2, '0');
            osc1Prog.setValue(`ARP_PTN_STEP${num}`, 0); // All Auto
        }
        const arpSeq = createArpSequencer(() => osc1Prog, undoApp.createOnChange());
        const clearSeqBtn = arpSeq.querySelector('#seq-clear-btn');
        clearSeqBtn.click();
        assertEqual(osc1Prog.getValue('ARP_PTN_STEP01'), 1, 'Step 1 cleared to Off (1)');
        assertEqual(osc1Prog.getValue('ARP_PTN_STEP16'), 1, 'Step 16 cleared to Off (1)');
        assertEqual(undoApp.undoStack.length, 1, 'Batch clearing 16 steps creates exactly 1 compound undo entry');

        undoApp.undo();
        assertEqual(osc1Prog.getValue('ARP_PTN_STEP01'), 0, 'undo() restores step 1 to Auto (0)');
        assertEqual(osc1Prog.getValue('ARP_PTN_STEP16'), 0, 'undo() restores step 16 to Auto (0)');

        undoApp.redo();
        assertEqual(osc1Prog.getValue('ARP_PTN_STEP01'), 1, 'redo() re-clears step 1 to Off (1)');

        // 10. Part-switch awareness on Undo
        undoApp.undoStack = [];
        undoApp.redoStack = [];
        undoApp.setTimbralMode('bitimbral');
        undoApp.selectPart(1); // Part B
        undoApp.activeTimbre.setValue('FILTER_FREQ', 100);
        undoApp.onParameterChanged('FILTER_FREQ', 40, { isFinal: true, prevVal: 100 });
        assertEqual(undoApp.undoStack[0].slot, 1, 'Undo action recorded for slot 1 (Part B)');

        undoApp.selectPart(0); // Switch to Part A
        assertEqual(undoApp.activeSlot, 0, 'Switched to Part A');

        undoApp.undo();
        assertEqual(undoApp.activeSlot, 1, 'undo() automatically switched activeSlot back to Part B');
        assertEqual(undoApp.activeTimbre.getValue('FILTER_FREQ'), 100, 'Part B FILTER_FREQ restored to 100');
    });

    await runSection('\n--- [52] Fetch Patch Rewrite Atomic Undo/Redo Tests ---', async () => {
        const fetchUndoApp = new App();
        fetchUndoApp.midi.saveSettings = () => { };
        let sendProgramCalls = 0;
        fetchUndoApp.midi.sendProgram = () => { sendProgramCalls++; };
        fetchUndoApp.midi.sendParameter = () => { };
        fetchUndoApp.midi.inPort = { id: 'in-1', name: 'MicroMonsta 2' };
        fetchUndoApp.midi.outPort = { id: 'out-1', name: 'MicroMonsta 2', send: () => { } };
        fetchUndoApp.midi.hardwareResponsive = true;
        fetchUndoApp.midi.liveSync = true;

        // 1. Make a local edit before Fetch
        const defaultFilterFreq = fetchUndoApp.timbreA.getValue('FILTER_FREQ');
        fetchUndoApp.onParameterChanged('OSC1_SHAPE', 42, { isFinal: true, prevVal: 0 });
        fetchUndoApp.timbreA.name = 'MY_PATCH';
        assertEqual(fetchUndoApp.undoStack.length, 1, 'Prior parameter edit recorded on undoStack');

        // 2. Simulate Fetch (program-received) for Part A
        const fetchedA = new MM2Program();
        fetchedA.name = 'HW_PATCH';
        fetchedA.setValue('OSC1_SHAPE', 99);
        fetchedA.setValue('FILTER_FREQ', 180);
        fetchUndoApp.midi.emit('program-received', { program: fetchedA, slot: 0, isProbe: false });

        assertEqual(fetchUndoApp.timbreA.name, 'HW_PATCH', 'Fetch loads hardware patch name into Part A');
        assertEqual(fetchUndoApp.timbreA.getValue('OSC1_SHAPE'), 99, 'Fetch loads hardware OSC1_SHAPE');
        assertEqual(fetchUndoApp.timbreA.getValue('FILTER_FREQ'), 180, 'Fetch loads hardware FILTER_FREQ');
        assertEqual(sendProgramCalls, 0, 'Fetch does not echo received patch back to hardware even with liveSync on');
        assertEqual(fetchUndoApp.syncStatus, 'synced', 'Fetch updates syncStatus to synced when connected');
        assertEqual(fetchUndoApp.undoStack.length, 2, 'Fetch pushes atomic part-snapshot without clearing prior undo history');
        assertEqual(fetchUndoApp.undoStack[1].type, 'part-snapshot', 'Fetch undo entry is a part-snapshot');
        assertEqual(fetchUndoApp.undoStack[1].slot, 0, 'Fetch undo entry targets slot 0');

        // 3. Single Undo restores entire pre-Fetch Part A state
        fetchUndoApp.undo();
        assertEqual(fetchUndoApp.timbreA.name, 'MY_PATCH', 'Single Undo restores pre-Fetch patch name');
        assertEqual(fetchUndoApp.timbreA.getValue('OSC1_SHAPE'), 42, 'Single Undo restores pre-Fetch OSC1_SHAPE');
        assertEqual(fetchUndoApp.timbreA.getValue('FILTER_FREQ'), defaultFilterFreq, 'Single Undo restores pre-Fetch FILTER_FREQ');
        assertEqual(fetchUndoApp.undoStack.length, 1, 'Undo preserves prior edit on undoStack');

        // 4. Second Undo restores the earlier parameter edit
        fetchUndoApp.undo();
        assertEqual(fetchUndoApp.timbreA.getValue('OSC1_SHAPE'), 0, 'Second Undo restores edit made prior to Fetch');

        // 5. Redo reapplies prior edit and then Fetch patch
        fetchUndoApp.redo();
        assertEqual(fetchUndoApp.timbreA.getValue('OSC1_SHAPE'), 42, 'First Redo reapplies prior parameter edit');
        fetchUndoApp.redo();
        assertEqual(fetchUndoApp.timbreA.name, 'HW_PATCH', 'Second Redo reapplies fetched hardware patch name');
        assertEqual(fetchUndoApp.timbreA.getValue('OSC1_SHAPE'), 99, 'Second Redo reapplies fetched OSC1_SHAPE');
        assertEqual(fetchUndoApp.timbreA.getValue('FILTER_FREQ'), 180, 'Second Redo reapplies fetched FILTER_FREQ');

        // 6. Fetch on Part B while viewing Part A is also an atomic undoable step
        fetchUndoApp.setTimbralMode('bitimbral');
        fetchUndoApp.selectPart(0);
        fetchUndoApp.timbreB.name = 'ORIG_B';
        fetchUndoApp.timbreB.setValue('OSC1_SHAPE', 11);

        const fetchedB = new MM2Program();
        fetchedB.name = 'HW_PAT_B';
        fetchedB.setValue('OSC1_SHAPE', 77);
        fetchUndoApp.midi.emit('program-received', { program: fetchedB, slot: 1, isProbe: false });

        assertEqual(fetchUndoApp.timbreB.name, 'HW_PAT_B', 'Fetch loads Part B hardware patch');
        assertEqual(fetchUndoApp.timbreB.getValue('OSC1_SHAPE'), 77, 'Fetch loads Part B OSC1_SHAPE');

        fetchUndoApp.undo();
        assertEqual(fetchUndoApp.activeSlot, 1, 'Undo of Part B Fetch switches activeSlot to Part B');
        assertEqual(fetchUndoApp.timbreB.name, 'ORIG_B', 'Undo restores previous Part B patch name');
        assertEqual(fetchUndoApp.timbreB.getValue('OSC1_SHAPE'), 11, 'Undo restores previous Part B OSC1_SHAPE');
    });

    await runSection('\n--- [55] Init Button Atomic Undo/Redo Tests ---', async () => {
        const prevGetEl55 = document.getElementById;
        try {
            const btnInit = document.createElement('button');
            btnInit.id = 'btn-prog-init';
            const initDialog = document.createElement('dialog');
            initDialog.id = 'init-patch-dialog';
            const initDesc = document.createElement('p');
            initDesc.id = 'init-patch-desc';
            let dialogOutcome = 'cancel';
            initDialog.showModal = () => {
                initDialog.returnValue = dialogOutcome;
                initDialog.dispatchEvent(new Event('close'));
            };
            const map55 = {
                'btn-prog-init': btnInit,
                'init-patch-dialog': initDialog,
                'init-patch-desc': initDesc
            };
            document.getElementById = (id) => map55[id] || prevGetEl55(id);

            const initApp = new App();
            initApp.timbreA.name = 'CUSTOM';
            initApp.onParameterChanged('OSC1_SHAPE', 88, { isFinal: true });
            assertEqual(initApp.undoStack.length, 1, 'Prior edit recorded on undoStack before Init');

            initApp.setupProgramBar();

            // Cancel in dialog preserves patch
            dialogOutcome = 'cancel';
            await btnInit.onclick();
            assertEqual(initApp.timbreA.name, 'CUSTOM', 'Canceling Init dialog preserves patch name');
            assertEqual(initApp.timbreA.getValue('OSC1_SHAPE'), 88, 'Canceling Init dialog preserves OSC1_SHAPE');
            assert(initDesc.textContent.includes('CUSTOM'), 'Init dialog description includes current patch name');

            // Confirm in dialog initializes patch as 1 atomic undo entry
            dialogOutcome = 'confirm';
            await btnInit.onclick();

            assertEqual(initApp.timbreA.name, 'INIT', 'Init resets patch name to INIT');
            assertEqual(initApp.timbreA.getValue('OSC1_SHAPE'), 0, 'Init resets OSC1_SHAPE to default 0');
            assertEqual(initApp.undoStack.length, 2, 'Init pushes part-snapshot without clearing prior undo history');
            assertEqual(initApp.undoStack[1].type, 'part-snapshot', 'Init undo entry is a part-snapshot');

            initApp.undo();
            assertEqual(initApp.timbreA.name, 'CUSTOM', 'Single Undo restores pre-Init patch name');
            assertEqual(initApp.timbreA.getValue('OSC1_SHAPE'), 88, 'Single Undo restores pre-Init OSC1_SHAPE');
            assertEqual(initApp.undoStack.length, 1, 'Prior edit remains on undoStack after undoing Init');

            initApp.undo();
            assertEqual(initApp.timbreA.getValue('OSC1_SHAPE'), 0, 'Second Undo restores pre-edit OSC1_SHAPE');

            initApp.redo();
            assertEqual(initApp.timbreA.getValue('OSC1_SHAPE'), 88, 'First Redo reapplies prior edit');

            initApp.redo();
            assertEqual(initApp.timbreA.name, 'INIT', 'Second Redo reapplies Init patch name');
            assertEqual(initApp.timbreA.getValue('OSC1_SHAPE'), 0, 'Second Redo reapplies Init OSC1_SHAPE');
        } finally {
            document.getElementById = prevGetEl55;
        }

        // Section 56: LFO & Mod Matrix Inline Action Cleanup Tests
    });

    await runSection('\n--- [60] Push Preserves Undo/Redo Buffer Tests ---', async () => {
        const pushUndoApp = new App();
        pushUndoApp.midi.outPort = { name: 'Mock MM2 Out', send() { } };
        pushUndoApp.midi.inPort = { name: 'Mock MM2 In' };
        pushUndoApp.midi.markHardwareResponsive(true);

        pushUndoApp.onParameterChanged('OSC1_SHAPE', 42, { isFinal: true });
        pushUndoApp.onParameterChanged('FILTER_FREQ', 180, { isFinal: true });
        pushUndoApp.undo();
        assertEqual(pushUndoApp.undoStack.length, 1, 'undoStack has 1 entry before Push');
        assertEqual(pushUndoApp.redoStack.length, 1, 'redoStack has 1 entry before Push');

        const ok = pushUndoApp._sendActiveProgramToHardware();
        assertEqual(ok, true, 'Push to hardware succeeds');
        assertEqual(pushUndoApp.undoStack.length, 1, 'Push preserves undoStack');
        assertEqual(pushUndoApp.redoStack.length, 1, 'Push preserves redoStack');

        pushUndoApp.redo();
        assertEqual(pushUndoApp.activeTimbre.getValue('FILTER_FREQ'), 180, 'Redo works after Push');
        pushUndoApp.undo();
        pushUndoApp.undo();
        assertEqual(pushUndoApp.activeTimbre.getValue('OSC1_SHAPE'), 0, 'Undo works after Push');
    });

    await runSection('\n--- [70] Undo/Redo Tooltip Action Label Tests ---', async () => {
        const mockUndoBtn = { disabled: true, title: 'Undo change (Ctrl+Z)' };
        const mockRedoBtn = { disabled: true, title: 'Redo change (Ctrl+Y)' };
        document.registerMockElement('btn-prog-undo', mockUndoBtn);
        document.registerMockElement('btn-prog-redo', mockRedoBtn);

        const tipApp = new App();
        tipApp.updateUndoRedoUI();
        assertEqual(mockUndoBtn.title, 'Undo change (Ctrl+Z)', 'Empty undo stack shows default undo tooltip');
        assertEqual(mockRedoBtn.title, 'Redo change (Ctrl+Y)', 'Empty redo stack shows default redo tooltip');

        tipApp.onParameterChanged('OSC1_SHAPE', 42, { isFinal: true });
        const shapeLabel = PARAM_MAP.get('OSC1_SHAPE').label;
        assertEqual(mockUndoBtn.disabled, false, 'Undo button enabled after parameter change');
        assertEqual(mockUndoBtn.title, `Undo: ${shapeLabel} (Ctrl+Z)`, 'Undo tooltip shows last undo-able parameter label');

        tipApp.beginUndoGroup('Reset Osc 1');
        tipApp.onParameterChanged('OSC1_ALGO', 2, { isFinal: true });
        tipApp.endUndoGroup();
        assertEqual(mockUndoBtn.title, 'Undo: Reset Osc 1 (Ctrl+Z)', 'Undo tooltip shows last undo-able group label');

        tipApp.undo();
        assertEqual(mockUndoBtn.title, `Undo: ${shapeLabel} (Ctrl+Z)`, 'Undo tooltip updates to previous action after undo');
        assertEqual(mockRedoBtn.title, 'Redo: Reset Osc 1 (Ctrl+Y)', 'Redo tooltip shows undone action label');

        tipApp.undo();
        assertEqual(mockUndoBtn.disabled, true, 'Undo button disabled when stack is empty');
        assertEqual(mockUndoBtn.title, 'Undo change (Ctrl+Z)', 'Undo tooltip resets to default when stack is empty');

        tipApp.onParameterChanged('ARP_PTN_STEP05', 4, { isFinal: true });
        assertEqual(mockUndoBtn.title, 'Undo: Step 5 (Ctrl+Z)', 'Arp note step change labeled "Step 5" in Undo tooltip');
        tipApp.onParameterChanged('ARP_PTN_STEP_MOD05', 2, { isFinal: true });
        assertEqual(mockUndoBtn.title, 'Undo: Step 5 Mod (Ctrl+Z)', 'Arp mod step change labeled "Step 5 Mod" in Undo tooltip');
        tipApp.undo();
        assertEqual(mockRedoBtn.title, 'Redo: Step 5 Mod (Ctrl+Y)', 'Arp mod step labeled "Step 5 Mod" in Redo tooltip');
        tipApp.undo();
        assertEqual(mockRedoBtn.title, 'Redo: Step 5 (Ctrl+Y)', 'Arp note step labeled "Step 5" in Redo tooltip');
    });

    await runSection('\n--- [71] Undo/Redo Click-and-Hold History Popup Tests ---', async () => {
        const host = document.createElement('div');
        const btnUndo = document.createElement('button');
        const btnRedo = document.createElement('button');
        host.appendChild(btnUndo);
        host.appendChild(btnRedo);
        document.registerMockElement('btn-prog-undo', btnUndo);
        document.registerMockElement('btn-prog-redo', btnRedo);

        const histApp = new App();
        histApp._bindClickAndHold(btnUndo, {
            onClick: () => histApp.undo(),
            onHold: () => histApp._showHistoryMenu(false, btnUndo),
            holdMs: 20
        });
        histApp._bindClickAndHold(btnRedo, {
            onClick: () => histApp.redo(),
            onHold: () => histApp._showHistoryMenu(true, btnRedo),
            holdMs: 20
        });

        // 1. Fewer than 15 items -> compact list with exact item count (no empty slots)
        histApp.onParameterChanged('OSC1_SHAPE', 10, { isFinal: true });
        histApp.onParameterChanged('OSC1_SHAPE', 20, { isFinal: true });
        histApp.onParameterChanged('FILTER_FREQ', 100, { isFinal: true });

        btnUndo.dispatchEvent({ type: 'pointerdown', button: 0, clientX: 10, clientY: 10 });
        await new Promise(r => setTimeout(r, 35));
        const compactMenu = histApp._historyMenuEl;
        assert(compactMenu !== null, 'Hold opens undo history popup');
        const compactItems = compactMenu.querySelectorAll('.history-popover-item');
        assertEqual(compactItems.length, 3, 'Compact list renders only 3 items without empty slots');
        assertEqual(compactItems[0].textContent, PARAM_MAP.get('FILTER_FREQ').label, 'Most recent action appears first');

        // Normal click after hold is suppressed
        btnUndo.onclick({});
        assertEqual(histApp.undoStack.length, 3, 'Click immediately after hold does not double-trigger undo');

        // Clicking 2nd item undoes 2 steps
        compactItems[1].onclick({});
        assertEqual(histApp.undoStack.length, 1, 'Clicking 2nd item undoes 2 steps');
        assertEqual(histApp.redoStack.length, 2, '2 steps moved to redoStack');
        assertEqual(histApp._historyMenuEl, null, 'Popup closes after selecting an item');

        // 2. Drag movement cancels hold timer
        btnRedo.dispatchEvent({ type: 'pointerdown', button: 0, clientX: 10, clientY: 10 });
        btnRedo.dispatchEvent({ type: 'pointermove', clientX: 30, clientY: 10 });
        await new Promise(r => setTimeout(r, 35));
        assertEqual(histApp._historyMenuEl, null, 'Dragging pointer cancels click-and-hold popup');

        // 3. Hold on Redo shows redo history
        btnRedo.dispatchEvent({ type: 'pointerdown', button: 0, clientX: 10, clientY: 10 });
        await new Promise(r => setTimeout(r, 35));
        const redoMenu = histApp._historyMenuEl;
        assert(redoMenu !== null, 'Hold on Redo opens redo history popup');
        assertEqual(redoMenu.querySelectorAll('.history-popover-item').length, 2, 'Redo popup shows 2 compact items');
        histApp._closeHistoryMenu();

        // 4. Cap at 15 items when history has more than 15 entries
        for (let i = 1; i <= 20; i++) {
            histApp.onParameterChanged('OSC1_SHAPE', i, { isFinal: true });
        }
        histApp._showHistoryMenu(false, btnUndo);
        const cappedMenu = histApp._historyMenuEl;
        assertEqual(cappedMenu.querySelectorAll('.history-popover-item').length, 15, 'History popup caps list at 15 items');
        histApp._closeHistoryMenu();
    });

    await runSection('\n--- [78] Part Dirty Indicator & Unsaved BeforeUnload Guard Tests ---', async () => {
        const dirtyApp = new App();
        if (dirtyApp.tabSync) {
            dirtyApp.tabSync.destroy();
            dirtyApp.tabSync = null;
        }
        await dirtyApp.librarian.init();
        dirtyApp.setTimbralMode('bitimbral');
        const mockA = document.createElement('button');
        mockA.id = 'btn-part-a';
        const mockB = document.createElement('button');
        mockB.id = 'btn-part-b';
        const mockBadge = document.createElement('div');
        mockBadge.id = 'editor-sync-badge';
        document.registerMockElement('btn-part-a', mockA);
        document.registerMockElement('btn-part-b', mockB);
        document.registerMockElement('editor-sync-badge', mockBadge);

        try {
            dirtyApp.setupBeforeUnloadGuard();
            dirtyApp.updatePartDirtyUI();

            // 1. Clean initial state
            assertEqual(dirtyApp.isPartDirty(0), false, 'Part A starts clean');
            assertEqual(dirtyApp.isPartDirty(1), false, 'Part B starts clean');
            assertEqual(dirtyApp.hasUnsavedChanges(), false, 'No unsaved changes initially');
            assert(!mockA.classList.contains('is-dirty'), 'Part A button has no .is-dirty dot initially');

            let prevented = false;
            const unloadClean = { type: 'beforeunload', preventDefault: () => { prevented = true; } };
            window.dispatchEvent(unloadClean);
            assertEqual(prevented, false, 'Clean state does not trigger beforeunload prompt');

            // 2. Editing Part A marks Part A dirty and triggers beforeunload prompt
            dirtyApp.onParameterChanged('FILTER_FREQ', 140, { isFinal: true });
            assertEqual(dirtyApp.isPartDirty(0), true, 'Editing Part A marks it dirty');
            assertEqual(dirtyApp.hasUnsavedChanges(), true, 'hasUnsavedChanges is true when Part A is dirty');
            assert(mockA.classList.contains('is-dirty'), 'Part A button receives .is-dirty class');
            assert(mockA.title.includes('Unpushed/unsaved edits'), 'Part A tooltip notes unpushed/unsaved edits');

            // Sync badge remains icon-only without a text status label
            dirtyApp.updateSyncStatus('modified');
            assert(!mockBadge.textContent || mockBadge.textContent.trim() === '', 'Sync badge keeps icon-only layout with no text status label');

            prevented = false;
            const unloadDirty = { type: 'beforeunload', preventDefault: () => { prevented = true; }, returnValue: undefined };
            window.dispatchEvent(unloadDirty);
            assertEqual(prevented, true, 'Dirty state triggers beforeunload preventDefault');
            assertEqual(unloadDirty.returnValue, '', 'Dirty state sets beforeunload returnValue');

            // 3. Undoing back to baseline clears dirty dot and beforeunload prompt
            dirtyApp.undo();
            assertEqual(dirtyApp.isPartDirty(0), false, 'Undo back to baseline clears Part A dirty state');
            assert(!mockA.classList.contains('is-dirty'), 'Undo back to baseline removes .is-dirty class');
            prevented = false;
            window.dispatchEvent({ type: 'beforeunload', preventDefault: () => { prevented = true; } });
            assertEqual(prevented, false, 'Beforeunload stays silent after undo restores baseline');

            // 4. Editing Part B marks Part B dirty even after switching back to Part A
            dirtyApp.selectPart(1);
            dirtyApp.onParameterChanged('OSC1_SHAPE', 42, { isFinal: true });
            dirtyApp.selectPart(0);
            assertEqual(dirtyApp.isPartDirty(0), false, 'Part A remains clean');
            assertEqual(dirtyApp.isPartDirty(1), true, 'Part B remains dirty while viewing Part A');
            assert(mockB.classList.contains('is-dirty'), 'Part B button shows .is-dirty indicator');

            // 5. Storing Part B in bank clears dirty state without losing Compare baseline
            dirtyApp.addPartToBank(1, { notify: false });
            assertEqual(dirtyApp.isPartDirty(1), false, 'Storing Part B in bank clears its unpushed/unsaved dirty flag');
            assert(!mockB.classList.contains('is-dirty'), 'Part B dot clears after Store in Bank');
            assert(dirtyApp.originalSnapshotB.getValue('OSC1_SHAPE') !== 42, 'Store in Bank preserves originalSnapshotB for Compare');

            // 6. Exporting .syx clears dirty state
            dirtyApp.selectPart(0);
            dirtyApp.onParameterChanged('FILTER_FREQ', 99, { isFinal: true });
            assertEqual(dirtyApp.isPartDirty(0), true, 'Part A becomes dirty after edit');
            dirtyApp.librarian.exportProgramFile = () => {};
            dirtyApp.exportPartSysEx(0);
            assertEqual(dirtyApp.isPartDirty(0), false, 'Exporting .syx clears Part A dirty state');
        } finally {
            if (dirtyApp._beforeUnloadHandler) {
                window.removeEventListener('beforeunload', dirtyApp._beforeUnloadHandler);
            }
            document.registerMockElement('btn-part-a', null);
            document.registerMockElement('btn-part-b', null);
            document.registerMockElement('editor-sync-badge', null);
        }
    });

    await runSection('\n--- [80] Quick Compare Diffs & Modified Parameter Highlighting Tests ---', async () => {
        const diffApp = new App();
        if (diffApp.tabSync) {
            diffApp.tabSync.destroy();
            diffApp.tabSync = null;
        }
        const mockCompare = document.createElement('button');
        mockCompare.id = 'btn-prog-compare';
        mockCompare.textContent = 'Compare: Off';
        document.registerMockElement('btn-prog-compare', mockCompare);
        const mockBadge = document.createElement('div');
        mockBadge.id = 'editor-sync-badge';
        document.registerMockElement('editor-sync-badge', mockBadge);

        const cutoffWrap = document.createElement('div');
        cutoffWrap.setAttribute('data-param', 'FILTER_FREQ');
        const origQSA = document.querySelectorAll;
        document.querySelectorAll = (sel) => {
            if (sel === '.editor-grid [data-param], #prog-tempo-container [data-param]') {
                return [cutoffWrap];
            }
            return [];
        };

        try {
            assertEqual(diffApp.getModifiedParameters(0).length, 0, 'No modified parameters initially');
            diffApp.updateCompareDiffUI();
            assert(mockCompare.title.includes('no parameter changes'), 'Compare tooltip reports zero changes initially');

            diffApp.onParameterChanged('FILTER_FREQ', 120, { isFinal: true });
            diffApp.onParameterChanged('FILTER_RESO', 55, { isFinal: true });
            assert(cutoffWrap.classList.contains('is-modified-param'), 'Offline edit highlights modified control');
            const diffs = diffApp.getModifiedParameters(0);
            assertEqual(diffs.length, 2, 'Tracks 2 modified parameters against snapshot');
            assert(mockCompare.title.includes('2 changes'), 'Compare tooltip shows count of changed parameters');
            assert(mockCompare.title.includes('Cutoff: 255 -> 120'), 'Compare tooltip includes formatted parameter diff');
            assert(mockCompare.title.includes('Reso: 0 -> 55'), 'Compare tooltip includes second changed parameter diff');

            diffApp.toggleCompare(true);
            assertEqual(diffApp.getModifiedParameters(0).length, 2, 'Compare diff preserves modified parameter count while previewing original');
            diffApp.toggleCompare(false);

            // Enabling Live Sync suppresses Compare highlights/diff behavior while streaming NRPN
            const sentNrpn = [];
            diffApp.midi.inPort = { id: 'in-1', name: 'MicroMonsta 2' };
            diffApp.midi.outPort = { id: 'out-1', name: 'MicroMonsta 2', send: (m) => sentNrpn.push(Array.from(m)) };
            diffApp.midi.hardwareResponsive = true;
            diffApp._setLiveSyncState(true);

            assert(!cutoffWrap.classList.contains('is-modified-param'), 'Enabling Live Sync clears Compare highlight classes');
            assertEqual(mockCompare.disabled, true, 'Compare button is disabled when Live Sync is active');
            assertEqual(mockCompare.title, 'Compare disabled while Live Sync is active', 'Compare tooltip reflects disabled Live Sync state');
            assertEqual(mockBadge.getAttribute('aria-label'), 'Live Synced', 'Enabling Live Sync updates sync badge to Live Synced');

            diffApp.onParameterChanged('FILTER_FREQ', 90, { isFinal: true });
            assert(sentNrpn.length > 0, 'Live Sync streams NRPN on parameter edit');
            assert(!cutoffWrap.classList.contains('is-modified-param'), 'Editing parameters in Live Sync does not add Compare highlight class');
            assertEqual(mockCompare.title, 'Compare disabled while Live Sync is active', 'Streaming in Live Sync does not overwrite disabled Compare tooltip');

            diffApp._setLiveSyncState(false);
            diffApp._refreshSyncStatusAfterLiveSyncDisable();
            diffApp.undo();
            diffApp.undo();
            diffApp.undo();
            assertEqual(diffApp.getModifiedParameters(0).length, 0, 'Undoing all edits clears modified parameters');
            assert(mockCompare.title.includes('no parameter changes'), 'Compare tooltip clears after reverting changes');
            assert(!cutoffWrap.classList.contains('is-modified-param'), 'Reverting edits clears Compare highlight class');

            // Regression: Push clears .is-modified-param on edited controls (both single-part and pushAll)
            diffApp.onParameterChanged('FILTER_FREQ', 110, { isFinal: true });
            assert(cutoffWrap.classList.contains('is-modified-param'), 'Offline edit highlights control before Push');
            assertEqual(diffApp._sendActiveProgramToHardware(), true, 'Single-part Push succeeds');
            assertEqual(diffApp.getModifiedParameters(0).length, 0, 'Single-part Push clears modified parameters');
            assert(!cutoffWrap.classList.contains('is-modified-param'), 'Single-part Push clears is-modified-param highlight');
            assert(mockCompare.title.includes('no parameter changes'), 'Single-part Push resets Compare tooltip');

            diffApp.onParameterChanged('FILTER_FREQ', 135, { isFinal: true });
            assert(cutoffWrap.classList.contains('is-modified-param'), 'Offline edit highlights control before pushAll');
            diffApp.pushAllPartsToHardware();
            assertEqual(diffApp.getModifiedParameters(0).length, 0, 'pushAllPartsToHardware clears modified parameters');
            assert(!cutoffWrap.classList.contains('is-modified-param'), 'pushAllPartsToHardware clears is-modified-param highlight');

            // Regression: Fetch (via _handleProgramReceived and _applyActiveRamPart) clears .is-modified-param
            diffApp.onParameterChanged('FILTER_FREQ', 150, { isFinal: true });
            assert(cutoffWrap.classList.contains('is-modified-param'), 'Offline edit highlights control before Fetch');
            const fetchedProg = new MM2Program();
            fetchedProg.name = 'FETCHED';
            fetchedProg.setValue('FILTER_FREQ', 64);
            diffApp._handleProgramReceived({ program: fetchedProg, slot: 0, isProbe: false });
            assertEqual(diffApp.getModifiedParameters(0).length, 0, 'Fetch via _handleProgramReceived clears modified parameters');
            assert(!cutoffWrap.classList.contains('is-modified-param'), 'Fetch via _handleProgramReceived clears is-modified-param highlight');

            diffApp.onParameterChanged('FILTER_FREQ', 175, { isFinal: true });
            assert(cutoffWrap.classList.contains('is-modified-param'), 'Offline edit highlights control before v3.1 Fetch');
            const fetchedRamProg = new MM2Program();
            fetchedRamProg.name = 'RAMFETCH';
            fetchedRamProg.setValue('FILTER_FREQ', 32);
            diffApp._applyActiveRamPart(0, { bank: 0, program: 2, rawBytes: fetchedRamProg.rawData }, 'Fetch');
            assertEqual(diffApp.getModifiedParameters(0).length, 0, 'Fetch via _applyActiveRamPart clears modified parameters');
            assert(!cutoffWrap.classList.contains('is-modified-param'), 'Fetch via _applyActiveRamPart clears is-modified-param highlight');
            assert(mockCompare.title.includes('no parameter changes'), 'Fetch resets Compare tooltip');
        } finally {
            document.querySelectorAll = origQSA;
            document.registerMockElement('btn-prog-compare', null);
            document.registerMockElement('editor-sync-badge', null);
        }
    });

    await runSection('\n--- [72] Separate Wavetable Undo/Redo History Tests ---', async () => {
        if (typeof globalThis !== 'undefined' && globalThis.INDEX_HTML) {
            assert(globalThis.INDEX_HTML.includes('class="settings-undo-row"'), 'Settings renders side-by-side undo row');
            assert(globalThis.INDEX_HTML.includes('for="settings-undo-levels">Patch Undo</label>'), 'Existing undo label shortened to Patch Undo');
            assert(globalThis.INDEX_HTML.includes('for="settings-wt-undo-levels">Wavetable Undo</label>'), 'Separate Wavetable Undo label sits beside Patch Undo');
            assert(globalThis.INDEX_HTML.includes('id="settings-wt-undo-levels"'), 'Settings includes #settings-wt-undo-levels input');
        }

        const host = document.createElement('div');
        const btnUndo = document.createElement('button');
        const btnRedo = document.createElement('button');
        const wtUndoInput = document.createElement('input');
        wtUndoInput.id = 'settings-wt-undo-levels';
        host.appendChild(btnUndo);
        host.appendChild(btnRedo);
        document.registerMockElement('btn-prog-undo', btnUndo);
        document.registerMockElement('btn-prog-redo', btnRedo);
        document.registerMockElement('settings-wt-undo-levels', wtUndoInput);

        const prevLS = window.localStorage;
        const store = new Map();
        window.localStorage = {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => { store.set(k, String(v)); },
            removeItem: (k) => { store.delete(k); }
        };

        try {
            const app = new App();
            app.wavetableUI.render = () => {};
            app.switchView('editor');

            // 1. Editor edit only populates Editor history
            app.onParameterChanged('OSC1_SHAPE', 55, { isFinal: true });
            assertEqual(app.undoStack.length, 1, 'Editor edit adds to undoStack');
            assertEqual(app.wtUndoStack.length, 0, 'Editor edit does not add to wtUndoStack');
            assertEqual(btnUndo.disabled, false, 'Undo button enabled in Editor view');
            assert(btnUndo.title.includes(PARAM_MAP.get('OSC1_SHAPE').label), 'Editor tooltip shows parameter label');

            // 2. Switching to Wavetables reflects empty wavetable history
            app.switchView('wavetables');
            assertEqual(btnUndo.disabled, true, 'Undo button disabled in Wavetables view when wtUndoStack is empty');
            assertEqual(btnUndo.title, 'Undo change (Ctrl+Z)', 'Wavetables view resets undo tooltip when empty');

            // 3. Wavetable edits populate wtUndoStack only
            const wt = app.wavetableUI._ensureWorkingTable();
            const initKf0 = !!wt.keyframeMask[0];
            app.wavetableUI.activeSlice = 0;
            app.wavetableUI.toggleKeyframe();
            assertEqual(app.wtUndoStack.length, 1, 'toggleKeyframe records 1 wavetable undo step');
            assertEqual(app.undoStack.length, 1, 'Wavetable edit does not touch Editor undoStack');
            assertEqual(btnUndo.disabled, false, 'Undo button enabled after wavetable edit');
            assert(btnUndo.title.includes('Keyframe 1'), 'Undo tooltip shows wavetable action label');

            app.wavetableUI._applyTransform((s) => WavetableEngine.normalizeSlice(s), 'Normalize');
            app.wavetableUI._applyTransform((s) => WavetableEngine.invertSlice(s), 'Invert');
            assertEqual(app.wtUndoStack.length, 3, 'Multiple wavetable transforms recorded');

            // 4. Undo/Redo inside Wavetables view only affects wavetable history
            app.undo();
            assertEqual(app.wtUndoStack.length, 2, 'app.undo() in wavetables pops wtUndoStack');
            assertEqual(app.wtRedoStack.length, 1, 'app.undo() in wavetables pushes wtRedoStack');
            assertEqual(app.undoStack.length, 1, 'Editor undoStack untouched by wavetable undo');
            assert(btnRedo.title.includes('Invert'), 'Redo tooltip shows undone wavetable transform');

            app.redo();
            assertEqual(app.wtUndoStack.length, 3, 'app.redo() in wavetables restores Invert');
            assertEqual(app.wtRedoStack.length, 0, 'wtRedoStack cleared after redo');

            // 5. Click-and-hold popover shows wavetable history & supports multi-step jump
            app._bindClickAndHold(btnUndo, {
                onClick: () => app.undo(),
                onHold: () => app._showHistoryMenu(false, btnUndo),
                holdMs: 15
            });
            btnUndo.dispatchEvent({ type: 'pointerdown', button: 0, clientX: 5, clientY: 5 });
            await new Promise(r => setTimeout(r, 30));
            const menu = app._historyMenuEl;
            assert(menu !== null, 'Hold opens Wavetable Undo popover');
            assertEqual(menu.querySelector('.history-popover-header').textContent, 'Wavetable Undo (3)', 'Popover header indicates Wavetable Undo');
            const items = menu.querySelectorAll('.history-popover-item');
            assertEqual(items.length, 3, 'Popover lists all 3 wavetable undo entries');
            assertEqual(items[0].textContent, 'Invert', 'Most recent wavetable action listed first');
            assertEqual(items[1].textContent, 'Normalize', 'Second wavetable action listed second');
            // Jump back 3 steps to undo all wavetable edits
            items[2].onclick({});
            assertEqual(app.wtUndoStack.length, 0, 'Multi-step jump undoes all 3 wavetable edits');
            assertEqual(!!app.wavetableUI.currentTable.keyframeMask[0], initKf0, 'Keyframe restored to original state');
            assertEqual(app.undoStack.length, 1, 'Editor undoStack still intact after wavetable multi-undo');

            // 6. Switching view closes open history popover & restores Editor history UI
            btnUndo.dispatchEvent({ type: 'pointerdown', button: 0, clientX: 5, clientY: 5 });
            app.switchView('editor');
            assertEqual(app._historyMenuEl, null, 'Switching view closes any open history popover');
            assertEqual(btnUndo.disabled, false, 'Editor Undo button reflects existing Editor undoStack');
            assert(btnUndo.title.includes(PARAM_MAP.get('OSC1_SHAPE').label), 'Editor tooltip restored on switch back');

            // 7. Separate undo level persistence and trimming
            app.setUndoLevels(5);
            app.setWtUndoLevels(2);
            assertEqual(store.get('mm2_undo_levels'), '5', 'Patch Undo level persists to mm2_undo_levels');
            assertEqual(store.get('mm2_wt_undo_levels'), '2', 'Wavetable Undo level persists to mm2_wt_undo_levels');
            app.switchView('wavetables');
            app.wavetableUI._applyTransform((s) => WavetableEngine.normalizeSlice(s), 'Normalize');
            app.wavetableUI._applyTransform((s) => WavetableEngine.invertSlice(s), 'Invert');
            app.wavetableUI._applyTransform((s) => WavetableEngine.reverseSlice(s), 'Reverse');
            assertEqual(app.wtUndoStack.length, 2, 'wtUndoStack trimmed to maxWtHistory (2)');
            assertEqual(app.wtUndoStack[0].label, 'Invert', 'Oldest wavetable step dropped first');
            assertEqual(app.maxHistory, 5, 'Patch Undo level remains independent');
            app.setWtUndoLevels(999);
            assertEqual(app.maxWtHistory, 100, 'Wavetable Undo level clamps max to 100');
            app.setWtUndoLevels(0);
            assertEqual(app.maxWtHistory, 1, 'Wavetable Undo level clamps min to 1');
            assertEqual(app.wtUndoStack.length, 1, 'Lowering maxWtHistory trims existing wtUndoStack');

            // 8. Canvas draw stroke records 1 atomic undo step on release
            app.setWtUndoLevels(20);
            app.wtUndoStack = [];
            const canvas = document.createElement('canvas');
            canvas.width = 560;
            canvas.height = 140;
            canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 560, height: 140 });
            app.wavetableUI.editorMode = 'draw';
            app.wavetableUI._wireSliceCanvasInteraction(canvas, app.wavetableUI.currentTable, () => {});
            canvas.dispatchEvent({ type: 'pointerdown', button: 0, clientX: 50, clientY: 20 });
            canvas.dispatchEvent({ type: 'pointermove', clientX: 200, clientY: 110 });
            canvas.dispatchEvent({ type: 'pointerup' });
            assertEqual(app.wtUndoStack.length, 1, 'Draw stroke batches into 1 atomic wavetable undo step');
            assertEqual(app.wtUndoStack[0].label, 'Draw Slice 1', 'Draw stroke undo step labeled Draw Slice 1');
        } finally {
            window.localStorage = prevLS;
            document.registerMockElement('btn-prog-undo', null);
            document.registerMockElement('btn-prog-redo', null);
            document.registerMockElement('settings-wt-undo-levels', null);
        }
    });

});
