/**
 * Domain Tests: Editor Panels, Controls & Visualizers
 */
MM2TestRunner.register('Editor Panels, Controls & Visualizers', async ({ assert, assertEqual, logger, runSection }) => {
    await runSection('\n--- [14] Unified Oscillator Panel & Active Oscillator Selection Tests ---', async () => {
        const app = new App();
        assertEqual(app.selectedOsc, 1, 'App initializes with selectedOsc = 1');

        // Switch to Osc 2
        app.selectedOsc = 2;
        assertEqual(app.selectedOsc, 2, 'selectedOsc successfully updates to 2');
        app.onParameterChanged('OSC2_ALGO', 4);
        app.onParameterChanged('OSC2_SHAPE', 80);
        assertEqual(app.activeTimbre.getValue('OSC2_ALGO'), 4, 'OSC2_ALGO updated to 4');
        assertEqual(app.activeTimbre.getValue('OSC2_SHAPE'), 80, 'OSC2_SHAPE updated to 80');

        // Switch to Osc 3
        app.selectedOsc = 3;
        assertEqual(app.selectedOsc, 3, 'selectedOsc successfully updates to 3');
        app.onParameterChanged('OSC3_TUNE', 76);
        assertEqual(app.activeTimbre.getValue('OSC3_TUNE'), 76, 'OSC3_TUNE updated to 76 (+12 semitones)');

        // Copy Osc 2 to Osc 1 using copySection
        copySection('osc', 2, 'osc', 1, app.activeTimbre);
        assertEqual(app.activeTimbre.getValue('OSC1_ALGO'), 4, 'Osc 1 received Osc 2 algo via section copy');
        assertEqual(app.activeTimbre.getValue('OSC1_SHAPE'), 80, 'Osc 1 received Osc 2 shape via section copy');
    });

    await runSection('\n--- [17] Mixed-Case Patch Names, Toggle Buttons & Bipolar Sliders Tests ---', async () => {
        // 1. Mixed-case patch name preservation
        const prog = new MM2Program();
        prog.name = 'MemHurts';
        assertEqual(prog.name, 'MemHurts', 'Patch name preserves mixed-case ("MemHurts")');

        const roundtrip = new MM2Program(prog.toSysEx());
        assertEqual(roundtrip.name, 'MemHurts', 'Roundtrip serialization preserves mixed-case name');

        // 2. Binary On/Off toggle button
        const toggle = createToggleButton('ARP_OFF_ON', prog);
        const btn = toggle.querySelector('button');
        assert(btn !== null, 'createToggleButton creates a button element');
        assertEqual(btn.getAttribute('aria-pressed'), 'false', 'Initial toggle aria-pressed is false');

        // Click to toggle ON
        btn.click();
        assertEqual(prog.getValue('ARP_OFF_ON'), 1, 'Clicking toggle sets parameter to 1');
        assertEqual(btn.getAttribute('aria-pressed'), 'true', 'Active toggle aria-pressed is true');
        assert(btn.classList.contains('active'), 'Active toggle has "active" CSS class');

        // Click to toggle OFF
        btn.click();
        assertEqual(prog.getValue('ARP_OFF_ON'), 0, 'Clicking toggle again sets parameter to 0');
        assertEqual(btn.getAttribute('aria-pressed'), 'false', 'Inactive toggle aria-pressed is false');

        // 3. Auto-promote binary On/Off dropdowns in createSelect
        const selectContainer = createSelect('ARP_LATCH', prog);
        const selectBtn = selectContainer.querySelector('button.btn-param-toggle');
        assert(selectBtn !== null, 'createSelect automatically returns a toggle button for binary On/Off params');

        // 4. Bipolar slider (-99 to +99)
        prog.setValue('MTX1_AMT', 128);
        const slider = createBipolarSlider('MTX1_AMT', prog);
        const range = slider.querySelector('input[type="range"]');
        const valDisplay = slider.querySelector('.bipolar-val');
        assert(range !== null, 'createBipolarSlider contains range input');
        assertEqual(Number(range.value), 128, 'Bipolar slider center is 128 (0)');
        assertEqual(valDisplay.textContent, '0', 'Center value displays as 0');

        // Set to maximum (+99)
        range.value = '227';
        range.dispatchEvent(new Event('input'));
        assertEqual(prog.getValue('MTX1_AMT'), 227, 'Bipolar slider sets parameter to 227');
        assertEqual(valDisplay.textContent, '+99', 'Value displays as +99');

        // Set to minimum (-99)
        range.value = '29';
        range.dispatchEvent(new Event('input'));
        assertEqual(prog.getValue('MTX1_AMT'), 29, 'Bipolar slider sets parameter to 29');
        assertEqual(valDisplay.textContent, '-99', 'Value displays as -99');

        // Reset to center on double-click
        range.dispatchEvent(new Event('dblclick'));
        assertEqual(prog.getValue('MTX1_AMT'), 128, 'Double-click resets bipolar slider to center 128 (0)');
        assertEqual(valDisplay.textContent, '0', 'Value readout resets to 0');

        // 5. Modulation Matrix slot clipboard and init reset
        prog.setValue('MTX1_SRC', 5);
        prog.setValue('MTX1_DST', 10);
        prog.setValue('MTX1_AMT', 175);

        const clip = copySectionToClipboard('mtx', 1, prog);
        assert(clip !== null, 'copySectionToClipboard succeeds for mtx slot 1');
        assertEqual(clip.data.src, 5, 'Clipboard captured MTX1 source');
        assertEqual(clip.data.dst, 10, 'Clipboard captured MTX1 dest');
        assertEqual(clip.data.amt, 175, 'Clipboard captured MTX1 amount');

        const pasteOk = pasteSectionFromClipboard('mtx', 2, prog);
        assert(pasteOk, 'pasteSectionFromClipboard succeeds for mtx slot 2');
        assertEqual(prog.getValue('MTX2_SRC'), 5, 'Slot 2 received source');
        assertEqual(prog.getValue('MTX2_DST'), 10, 'Slot 2 received dest');
        assertEqual(prog.getValue('MTX2_AMT'), 175, 'Slot 2 received amount');

        resetSectionToInit('mtx', 2, prog);
        assertEqual(prog.getValue('MTX2_SRC'), 0, 'Reset slot 2 source to 0');
        assertEqual(prog.getValue('MTX2_DST'), 0, 'Reset slot 2 dest to 0');
        assertEqual(prog.getValue('MTX2_AMT'), 128, 'Reset slot 2 amount to 128 (0 bipolar)');
    });

    await runSection('\n--- [18] Unified Envelope Panel & Web MIDI Disconnect/Reconnect Detection Tests ---', async () => {
        const app = new App();
        if (app.tabSync) {
            app.tabSync.destroy();
            app.tabSync = null;
        }
        const midi = app.midi;

        // 1. Unified Envelope Selection
        assertEqual(app.selectedEnv, 1, 'App initializes with selectedEnv = 1');
        app.selectedEnv = 2;
        assertEqual(app.selectedEnv, 2, 'selectedEnv updates to 2');

        // Auto-switch to Env 3 on incoming hardware parameter tweak
        // ENV3_ATK is NRPN 59
        midi.onMidiMessage({ data: new Uint8Array([0xBE, 99, 0]), timeStamp: Date.now() });
        midi.onMidiMessage({ data: new Uint8Array([0xBE, 98, 59]), timeStamp: Date.now() });
        midi.onMidiMessage({ data: new Uint8Array([0xBE, 6, 88]), timeStamp: Date.now() });
        assertEqual(app.activeTimbre.getValue('ENV3_ATK'), 88, 'Incoming NRPN 59 updated activeTimbre ENV3_ATK to 88');
        assertEqual(app.selectedEnv, 3, 'Auto-switched active envelope tab to Env 3 on hardware tweak');

        // 2. Web MIDI Device Disconnect and Reconnect Detection
        const mockIn = {
            id: 'mm2-in-port',
            name: 'MicroMonsta 2',
            type: 'input',
            state: 'connected',
            addEventListener: () => { },
            removeEventListener: () => { }
        };
        const mockOut = {
            id: 'mm2-out-port',
            name: 'MicroMonsta 2',
            type: 'output',
            state: 'connected',
            send: () => { }
        };

        midi.midiAccess = {
            inputs: new Map([[mockIn.id, mockIn]]),
            outputs: new Map([[mockOut.id, mockOut]])
        };
        midi.inPort = mockIn;
        midi.outPort = mockOut;
        midi.savedInPortId = mockIn.id;
        midi.savedInPortName = mockIn.name;
        midi.savedOutPortId = mockOut.id;
        midi.savedOutPortName = mockOut.name;

        let disconnectEventFired = false;
        let reconnectEventFired = false;

        midi.on('connection-lost', (ev) => {
            if (ev.type === 'input') disconnectEventFired = true;
        });

        midi.on('connection-restored', (ev) => {
            if (ev.type === 'input') reconnectEventFired = true;
        });

        // Simulate device unplug (state === 'disconnected')
        mockIn.state = 'disconnected';
        mockOut.state = 'disconnected';
        let disconnectOutEventFired = false;
        let reconnectOutEventFired = false;
        midi.on('connection-lost', (ev) => {
            if (ev.type === 'output') disconnectOutEventFired = true;
        });
        midi.on('connection-restored', (ev) => {
            if (ev.type === 'output') reconnectOutEventFired = true;
        });

        midi.onStateChange({
            port: { id: mockIn.id, name: mockIn.name, type: 'input', state: 'disconnected' }
        });
        midi.onStateChange({
            port: { id: mockOut.id, name: mockOut.name, type: 'output', state: 'disconnected' }
        });

        assertEqual(midi.inPort, null, 'inPort is set to null on disconnect');
        assertEqual(midi.outPort, null, 'outPort is set to null on disconnect');
        assert(disconnectEventFired, 'connection-lost event emitted on input port disconnect');
        assert(disconnectOutEventFired, 'connection-lost event emitted on output port disconnect');
        assertEqual(midi.savedInPortName, mockIn.name, 'savedInPortName preserved for automatic reconnection');
        assertEqual(midi.savedOutPortName, mockOut.name, 'savedOutPortName preserved for automatic reconnection');

        // Simulate device re-plug with input port connecting first (and disconnected outPort in map)
        mockIn.state = 'connected';
        midi.onStateChange({
            port: { id: mockIn.id, name: mockIn.name, type: 'input', state: 'connected' }
        });

        assert(midi.inPort !== null, 'inPort automatically re-bound on reconnection');
        assert(reconnectEventFired, 'connection-restored event emitted on input port reconnection');
        assertEqual(midi.outPort, null, 'outPort remains null while output port is still disconnected (not bound to stale port)');

        // Now output port connects
        mockOut.state = 'connected';
        midi.onStateChange({
            port: { id: mockOut.id, name: mockOut.name, type: 'output', state: 'connected' }
        });

        assert(midi.outPort !== null, 'outPort automatically re-bound on reconnection');
        assert(reconnectOutEventFired, 'connection-restored event emitted on output port reconnection');
        assertEqual(midi.outPort.id, mockOut.id, 'outPort correctly restored to reconnected output device');

        // 3. Downstream Router / Hardware Responsiveness Probe and Timeout
        let responsivenessChangedFired = false;
        let timeoutEventFired = false;
        midi.on('hardware-responsiveness-changed', () => { responsivenessChangedFired = true; });
        midi.on('hardware-timeout', () => { timeoutEventFired = true; });

        // Simulate successful incoming packet marking hardware responsive
        midi.markHardwareResponsive(true);
        assertEqual(midi.hardwareResponsive, true, 'Hardware marked responsive on valid incoming packet');
        assert(responsivenessChangedFired, 'hardware-responsiveness-changed event emitted');

        // Trigger probe with short timeout to simulate downstream MM2 disconnected from router
        let probeFetchSent = false;
        mockOut.send = (bytes) => { probeFetchSent = true; };
        midi.probeHardware(50);
        assert(probeFetchSent, 'probeHardware dispatched fetch request to output port');

        await new Promise(r => setTimeout(r, 80));
        assertEqual(midi.hardwareResponsive, false, 'Hardware marked unresponsive after probe timeout');
        assert(timeoutEventFired, 'hardware-timeout event emitted on probe timeout');

        // Simulate incoming hardware message restoring responsiveness
        midi.onMidiMessage({ data: new Uint8Array([0xBE, 74, 64]), timeStamp: Date.now() });
        assertEqual(midi.hardwareResponsive, true, 'Incoming hardware tweak restores hardware responsiveness to true');

        // 4. Periodic Hardware Health Check Setting
        midi.setLeaderStatus(true);
        assertEqual(midi.periodicCheck, false, 'periodicCheck starts disabled by default');
        midi.setPeriodicCheck(true);
        assertEqual(midi.periodicCheck, true, 'setPeriodicCheck(true) enables periodic health checks');
        assert(midi._periodicCheckInterval !== null, 'Periodic check timer is actively running');
        midi.setPeriodicCheck(false);
        assertEqual(midi.periodicCheck, false, 'setPeriodicCheck(false) disables periodic health checks');
        assertEqual(midi._periodicCheckInterval, null, 'Periodic check timer is stopped');

        // 6. Normal polling / health probe response does not overwrite editor status or parameters
        app.updateSyncStatus('modified');
        app.timbreA.name = 'UNSAVED_';
        // Send a probe
        midi.probeHardware(1000);
        assert(midi._isProbing, 'midi._isProbing is true during probe');
        // Simulate incoming SysEx response with different patch name "INIT" from probe
        const probeDump = new Uint8Array(INIT_PROGRAM_BYTES);
        midi.onMidiMessage({ data: probeDump, timeStamp: Date.now() });
        assertEqual(app.timbreA.name, 'UNSAVED_', 'Probe response does not overwrite active editor patch data');
        assertEqual(app.syncStatus, 'modified', 'Probe response does not overwrite app sync status');
        assertEqual(midi.hardwareResponsive, true, 'Probe response marks hardware responsive');
        assertEqual(midi._isProbing, false, '_isProbing flag cleared after probe response');

        // 7. Disconnection during fetch clears fetch timeout and resets fetching status
        app.fetchActiveProgram(0);
        assertEqual(app.syncStatus, 'fetching', 'syncStatus is fetching after fetchActiveProgram');
        assert(app._fetchTimeout !== null, '_fetchTimeout is active');
        assert(app._pendingProbe !== null, '_pendingProbe is active');

        // Trigger connection-lost
        midi.emit('connection-lost', { port: mockOut, type: 'output' });
        assertEqual(app._fetchTimeout, null, '_fetchTimeout cleared on connection-lost');
        assertEqual(app._pendingProbe, null, '_pendingProbe cleared on connection-lost');
        assertEqual(app.syncStatus, 'modified', 'syncStatus restored from fetching to modified/synced');

        // 8. Reconnection prompts sync dialog instead of blind premature auto-fetch
        let reconnectPromptCalled = false;
        app.promptReconnectSync = () => { reconnectPromptCalled = true; };
        assert(app._hasDetectedMM2Once, '_hasDetectedMM2Once is set after first detection');

        // Fire mm2-detected on reconnect
        midi.emit('mm2-detected', { inPort: mockIn, outPort: mockOut });
        assert(reconnectPromptCalled, 'promptReconnectSync called instead of blind auto-fetch on MM2 reconnect');
        assertEqual(app._fetchTimeout, null, 'No lingering fetch timeout started on reconnect');
    });

    await runSection('\n--- [19] Phase 2: Vector SVGs, Group Actions, Exact Key Offsets & Chorder Highlighting Tests ---', async () => {
        // 1. Vector line-drawing SVG constants
        assert(typeof ICON_COPY_SVG === 'string' && ICON_COPY_SVG.includes('stroke="currentColor"'), 'ICON_COPY_SVG is vector line art');
        assert(typeof ICON_PASTE_SVG === 'string' && ICON_PASTE_SVG.includes('stroke="currentColor"'), 'ICON_PASTE_SVG is vector line art');
        assert(typeof ICON_RANDOM_SVG === 'string' && ICON_RANDOM_SVG.includes('stroke="currentColor"'), 'ICON_RANDOM_SVG is vector line art');
        assert(typeof ICON_RESET_SVG === 'string' && ICON_RESET_SVG.includes('stroke="currentColor"'), 'ICON_RESET_SVG is vector line art');

        // 2. lfo_group and mtx_group registered in SECTION_DEFINITIONS
        assert(SECTION_DEFINITIONS.lfo_group !== undefined, 'lfo_group registered in SECTION_DEFINITIONS');
        assertEqual(SECTION_DEFINITIONS.lfo_group.count, 1, 'lfo_group count is 1');
        const lfoParams = SECTION_DEFINITIONS.lfo_group.getParams();
        assertEqual(lfoParams.wave1, 'LFO1_WAVE', 'lfo_group includes LFO1_WAVE');
        assertEqual(lfoParams.speed3, 'LFO3_SPEED', 'lfo_group includes LFO3_SPEED');

        assert(SECTION_DEFINITIONS.mtx_group !== undefined, 'mtx_group registered in SECTION_DEFINITIONS');
        assertEqual(SECTION_DEFINITIONS.mtx_group.count, 1, 'mtx_group count is 1');
        const mtxParams = SECTION_DEFINITIONS.mtx_group.getParams();
        assertEqual(mtxParams.src1, 'MTX1_SRC', 'mtx_group includes MTX1_SRC');
        assertEqual(mtxParams.amt12, 'MTX12_AMT', 'mtx_group includes MTX12_AMT');

        // 3. Group clipboard operations
        const srcProg = new MM2Program();
        const dstProg = new MM2Program();
        srcProg.setValue('LFO1_SPEED', 88);
        srcProg.setValue('LFO2_WAVE', 12);
        srcProg.setValue('LFO3_MODE', 2);
        copySectionToClipboard('lfo_group', 1, srcProg);
        pasteSectionFromClipboard('lfo_group', 1, dstProg);
        assertEqual(dstProg.getValue('LFO1_SPEED'), 88, 'dstProg received LFO1_SPEED from lfo_group');
        assertEqual(dstProg.getValue('LFO2_WAVE'), 12, 'dstProg received LFO2_WAVE from lfo_group');
        assertEqual(dstProg.getValue('LFO3_MODE'), 2, 'dstProg received LFO3_MODE from lfo_group');

        // 4. computeChorderNotes verification
        const chorderProg = new MM2Program();
        chorderProg.setValue('KBD_KEY', 0); // Root: C
        chorderProg.setValue('KBD_SCALE', 0); // Scale: Ionian (Major)

        // With CHORD_TYPE1 = 0 ('Off')
        chorderProg.setValue('CHORD_TYPE1', 0);
        let chordRes = computeChorderNotes(60, chorderProg);
        assertEqual(chordRes.pressed, 60, 'computeChorderNotes retains pressed note 60');
        assertEqual(chordRes.chordNotes.length, 0, 'Off chord produces 0 additional chord notes');

        // With CHORD_TYPE1 = 1 ('TRIAD 1 3 5')
        chorderProg.setValue('CHORD_TYPE1', 1);
        chordRes = computeChorderNotes(60, chorderProg); // C4 -> E4 (64), G4 (67)
        assertEqual(chordRes.chordNotes.length, 2, 'Triad chord produces 2 additional chord notes');
        assert(chordRes.chordNotes.includes(64), 'Triad on C4 includes E4 (64)');
        assert(chordRes.chordNotes.includes(67), 'Triad on C4 includes G4 (67)');

        // Diatonic test on D4 (62) -> Minor triad D, F (65), A (69)
        chordRes = computeChorderNotes(62, chorderProg);
        assert(chordRes.chordNotes.includes(65), 'Triad on D4 includes F4 (65)');
        assert(chordRes.chordNotes.includes(69), 'Triad on D4 includes A4 (69)');

        // Inversion test: TRI1I (3 5 1(+1))
        chorderProg.setValue('CHORD_TYPE1', 2);
        chordRes = computeChorderNotes(60, chorderProg);
        assert(chordRes.chordNotes.includes(64), 'TRI1I includes E4 (64)');
        assert(chordRes.chordNotes.includes(67), 'TRI1I includes G4 (67)');
        assert(chordRes.chordNotes.includes(72), 'TRI1I includes C5 (72)');

        // 5. createKeyboard exact offset and dual lighting verification
        const mockMidi = {
            sentNotes: [],
            sendNote(note, vel, on) { this.sentNotes.push({ note, vel, on }); },
            outPort: null,
            targetChannel: 14
        };

        const kbd = createKeyboard(mockMidi, () => chorderProg);
        const kbdArea = kbd.querySelector('.audition-keyboard-area');
        assert(kbdArea !== null, 'Keyboard area wrapper exists');
        assertEqual(kbd.querySelector('.audition-hint'), null, 'Static Scale/Keys pill is removed from audition keyboard');
        assertEqual(kbdArea.children[0].id, 'kbd-keymap', 'Keymap button is placed immediately to the left of the keyboard');
        assert(kbdArea.children[0].classList.contains('btn-keymap-toggle'), 'Keymap button uses .btn-keymap-toggle class');
        assert(kbdArea.children[1].classList.contains('keyboard-wrapper'), 'Keyboard wrapper follows Keymap button inside keyboard area');
        assertEqual(kbd.querySelector('.audition-controls').querySelector('#kbd-keymap'), null, 'Keymap button is not inside audition-controls');

        const panicBtn = kbd.querySelector('#kbd-panic');
        assert(panicBtn !== null, 'MIDI Panic button exists in audition controls');
        assert(panicBtn.classList.contains('btn-panic'), 'Panic button has .btn-panic red-outline class');
        const auditionControls = kbd.querySelector('.audition-controls');
        assert(auditionControls.children[auditionControls.children.length - 1] === panicBtn, 'Panic button is placed to the right of Mod wheel control');

        // Verify MidiManager.sendAllNotesOff dispatches CC 123 = 0
        const panicMidi = new MidiManager();
        let panicSentBytes = null;
        panicMidi.baseChannel = 14;
        panicMidi.outPort = { id: 'out-1', name: 'MicroMonsta 2', send: (bytes) => { panicSentBytes = Array.from(bytes); } };
        panicMidi.sendAllNotesOff();
        assertEqual(panicSentBytes[0], 0xBE, 'sendAllNotesOff uses CC status on targetChannel (0xB0 | 14)');
        assertEqual(panicSentBytes[1], 123, 'sendAllNotesOff sends CC 123 (All Notes Off)');
        assertEqual(panicSentBytes[2], 0, 'sendAllNotesOff sends value 0');

        // Verify clicking Panic releases latched notes and triggers sendAllNotesOff
        let kbdAllNotesOffCalled = 0;
        mockMidi.sendAllNotesOff = () => { kbdAllNotesOffCalled++; };
        const latchBtnEl = kbd.querySelector('#kbd-latch');
        latchBtnEl.click();
        assert(latchBtnEl.classList.contains('active'), 'Latch button activates');
        kbd.noteOn(60);
        panicBtn.click();
        assert(!latchBtnEl.classList.contains('active'), 'Panic deactivates Latch');
        assert(!kbd.querySelector('[data-offset="0"]').classList.contains('pressed'), 'Panic releases held/latched keys');
        assertEqual(kbdAllNotesOffCalled, 1, 'Panic calls midiManager.sendAllNotesOff()');

        // Verify Esc key no longer triggers Panic, and '!' key triggers Panic with flash
        latchBtnEl.click();
        assert(latchBtnEl.classList.contains('active'), 'Latch button re-activates before ! key test');
        kbd.noteOn(60);
        window.dispatchEvent({ type: 'keydown', key: 'Escape', code: 'Escape', preventDefault: () => {} });
        assert(latchBtnEl.classList.contains('active'), 'Esc key does not trigger Panic');
        assertEqual(kbdAllNotesOffCalled, 1, 'Esc key does not call midiManager.sendAllNotesOff()');

        let panicPrevented = false;
        window.dispatchEvent({ type: 'keydown', key: '!', code: 'Digit1', shiftKey: true, preventDefault: () => { panicPrevented = true; } });
        assertEqual(panicPrevented, true, '! key is preventDefaulted when triggering Panic');
        assert(!latchBtnEl.classList.contains('active'), '! key triggers Panic and deactivates Latch');
        assertEqual(kbdAllNotesOffCalled, 2, '! key triggers midiManager.sendAllNotesOff()');
        assert(panicBtn.classList.contains('panic-flash'), '! key adds panic-flash class to Panic button');

        await new Promise(r => setTimeout(r, 180));
        assert(!panicBtn.classList.contains('panic-flash'), 'Panic button panic-flash clears after timeout');

        // Verify ! is ignored when already defaultPrevented or when a modal/menu is open
        latchBtnEl.click();
        window.dispatchEvent({ type: 'keydown', key: '!', code: 'Digit1', shiftKey: true, defaultPrevented: true, preventDefault: () => {} });
        assert(latchBtnEl.classList.contains('active'), 'defaultPrevented ! does not trigger Panic');
        assertEqual(kbdAllNotesOffCalled, 2, 'defaultPrevented ! does not call sendAllNotesOff()');

        const origDocQuerySelector = document.querySelector;
        document.querySelector = (sel) => (sel.includes('dialog[open]') ? {} : origDocQuerySelector(sel));
        try {
            window.dispatchEvent({ type: 'keydown', key: '!', code: 'Digit1', shiftKey: true, preventDefault: () => {} });
            assert(latchBtnEl.classList.contains('active'), '! does not trigger Panic while a modal is open');
            assertEqual(kbdAllNotesOffCalled, 2, '! while modal open does not call sendAllNotesOff()');
        } finally {
            document.querySelector = origDocQuerySelector;
        }
        panicBtn.click();
        assertEqual(kbdAllNotesOffCalled, 3, 'Manual Panic resets state after modal test');

        assert(panicBtn.title.includes('! key'), 'Panic button tooltip mentions ! key');
        if (typeof require !== 'undefined') {
            const fs = require('fs');
            const path = require('path');
            const cssText = fs.readFileSync(path.join(__dirname, '..', '..', 'css', 'style.css'), 'utf8');
            assert(cssText.includes('.btn-panic.panic-flash'), 'CSS defines .btn-panic.panic-flash rule');
        }

        // Verify resetLatchAndNotes() clears global latch and note selections
        latchBtnEl.click();
        kbd.noteOn(36);
        assert(latchBtnEl.classList.contains('active'), 'Latch activates before resetLatchAndNotes');
        assert(kbd.querySelector('[data-offset="0"]').classList.contains('pressed'), 'Note selection active before resetLatchAndNotes');
        kbd.resetLatchAndNotes();
        assert(!latchBtnEl.classList.contains('active'), 'resetLatchAndNotes deactivates Latch');
        assert(!kbd.querySelector('[data-offset="0"]').classList.contains('pressed'), 'resetLatchAndNotes clears active note selections');

        // Verify App resets global latch and note selections on Fetch, enabling Arp, and connection drop/restore
        const appLatch = new App();
        appLatch.midi.outPort = { id: 'out-1', name: 'MicroMonsta 2', send: () => {} };
        appLatch.midi.inPort = { id: 'in-1', name: 'MicroMonsta 2' };
        appLatch.bindEvents();
        appLatch.auditionKeyboard = kbd;
        const appLatchBtn = latchBtnEl;
        const appKey0 = kbd.querySelector('[data-offset="0"]');

        const activateLatchAndNote = () => {
            if (!appLatchBtn.classList.contains('active')) appLatchBtn.click();
            kbd.noteOn(36);
        };

        activateLatchAndNote();
        appLatch.fetchActiveProgram(0);
        clearTimeout(appLatch._fetchTimeout);
        assert(!appLatchBtn.classList.contains('active'), 'Fetch turns off global latch');
        assert(!appKey0.classList.contains('pressed'), 'Fetch clears active note selections');

        activateLatchAndNote();
        appLatch.onParameterChanged('ARP_OFF_ON', 1);
        assert(!appLatchBtn.classList.contains('active'), 'Enabling Arp turns off global latch');
        assert(!appKey0.classList.contains('pressed'), 'Enabling Arp clears active note selections');

        activateLatchAndNote();
        appLatch.midi.emit('connection-lost', { port: appLatch.midi.outPort, type: 'output' });
        assert(!appLatchBtn.classList.contains('active'), 'Dropped connection turns off global latch');
        assert(!appKey0.classList.contains('pressed'), 'Dropped connection clears active note selections');

        activateLatchAndNote();
        appLatch.midi.emit('connection-restored', { port: appLatch.midi.outPort, type: 'output' });
        assert(!appLatchBtn.classList.contains('active'), 'Restored connection turns off global latch');
        assert(!appKey0.classList.contains('pressed'), 'Restored connection clears active note selections');

        // Verify CSS :root width tokens prevent 1200px desktop/screenshot side gutters
        if (typeof require !== 'undefined') {
            const fs = require('fs');
            const path = require('path');
            const cssText = fs.readFileSync(path.join(__dirname, '../../css/style.css'), 'utf8');
            const minMatch = cssText.match(/--min-app-width:\s*(\d+)px/);
            const maxMatch = cssText.match(/--max-app-width:\s*(\d+)px/);
            assert(minMatch && parseInt(minMatch[1], 10) >= 1200, 'CSS :root --min-app-width is at least 1200px');
            assert(maxMatch && parseInt(maxMatch[1], 10) >= 1200, 'CSS :root --max-app-width is at least 1200px to avoid side gutters');
        }

        // Verify 3-octave keyboard renders 37 keys (22 white, 15 black) in same horizontal space
        assertEqual(kbd.querySelectorAll('.key-white').length, 22, '3-octave keyboard renders 22 white keys');
        assertEqual(kbd.querySelectorAll('.key-black').length, 15, '3-octave keyboard renders 15 black keys');
        assertEqual(kbd.querySelectorAll('.key').length, 37, '3-octave keyboard renders 37 total keys (offsets 0..36)');

        kbd.setOctave(3); // Displayed base is 3*12 = 36 (C2). Middle octave is (3+1)*12 = 48 (C3). Offsets 0..36 span notes 36..72

        const key0 = kbd.querySelector('[data-offset="0"]');
        const key12 = kbd.querySelector('[data-offset="12"]');
        const key24 = kbd.querySelector('[data-offset="24"]');
        const key28 = kbd.querySelector('[data-offset="28"]');
        const key31 = kbd.querySelector('[data-offset="31"]');
        const key36 = kbd.querySelector('[data-offset="36"]');

        // Test rightmost C key (note 72): offset = 72 - 36 = 36
        chorderProg.setValue('CHORD_TYPE1', 0); // No chord for single key test
        kbd.noteOn(72);
        assert(key36.classList.contains('pressed'), 'Rightmost C key (offset 36) receives .pressed');
        assert(!key0.classList.contains('pressed'), 'Leftmost C key (offset 0) is NOT pressed when note 72 played');
        kbd.noteOff(72);
        assert(!key36.classList.contains('pressed'), 'Key 36 unpressed on noteOff');

        // Test even octave setting: Octave 4 displayed base is 48 (C3), middle octave is 60 (C4)
        kbd.setOctave(4);
        kbd.noteOn(48);
        assert(key0.classList.contains('pressed'), 'Even octave (Oct 4) maps lower octave C3 (48) to offset 0');
        kbd.noteOff(48);
        assert(!key0.classList.contains('pressed'), 'Key 0 unpressed on noteOff in Oct 4');
        kbd.noteOn(60);
        assert(key12.classList.contains('pressed'), 'Even octave (Oct 4) maps middle octave C4 (60) to offset 12');
        kbd.noteOff(60);
        assert(!key12.classList.contains('pressed'), 'Key 12 unpressed on noteOff in Oct 4');

        // Test Chorder blue (pressed) and orange (chord-note) dual highlighting
        kbd.setOctave(3);
        chorderProg.setValue('CHORD_TYPE1', 1); // Triad on C
        mockMidi.sentNotes = [];
        kbd.noteOn(60); // C4 (offset 24) + chord notes E4 (64, offset 28) & G4 (67, offset 31)

        assertEqual(mockMidi.sentNotes.length, 3, 'Transmitted 3 MIDI noteOn events for triad chord');
        assert(key24.classList.contains('pressed'), 'Physically pressed key 24 has .pressed');
        assert(!key24.classList.contains('chord-note'), 'Pressed key 24 does not have .chord-note (pressed takes precedence)');
        assert(key28.classList.contains('chord-note'), 'Sounding chord note E4 has .chord-note');
        assert(!key28.classList.contains('pressed'), 'Chord note E4 is not marked .pressed');
        assert(key31.classList.contains('chord-note'), 'Sounding chord note G4 has .chord-note');

        // Release note 60
        mockMidi.sentNotes = [];
        kbd.noteOff(60);
        assertEqual(mockMidi.sentNotes.length, 3, 'Transmitted 3 MIDI noteOff events for triad chord');
        assert(!key24.classList.contains('pressed'), 'Key 24 cleared on noteOff');
        assert(!key28.classList.contains('chord-note'), 'Key 28 cleared on noteOff');
        assert(!key31.classList.contains('chord-note'), 'Key 31 cleared on noteOff');

        // Regression test: QWERTY keys (e.g. A-K) play the middle octave of the 3-octave displayed range
        {
            const qwertyMidi = {
                sentNotes: [],
                sendNote(note, vel, on) { this.sentNotes.push({ note, vel, on }); },
                outPort: null,
                targetChannel: 14
            };
            const singleProg = new MM2Program();
            const qKbd = createKeyboard(qwertyMidi, () => singleProg);
            qKbd.setOctave(3); // Displayed: 36..72; Middle octave: 48..59

            const sendKey = (type, code) => {
                if (typeof KeyboardEvent !== 'undefined') {
                    window.dispatchEvent(new KeyboardEvent(type, { code, cancelable: true }));
                } else {
                    window.dispatchEvent({ type, code, key: '', preventDefault: () => {} });
                }
            };

            sendKey('keydown', 'KeyA');
            assertEqual(qwertyMidi.sentNotes[0].note, 48, 'KeyA in Oct 3 plays C3 (MIDI 48, middle octave)');
            assert(qKbd.querySelector('[data-offset="12"]').classList.contains('pressed'), 'KeyA highlights middle octave C (offset 12)');
            assert(!qKbd.querySelector('[data-offset="0"]').classList.contains('pressed'), 'KeyA does not highlight lower octave C (offset 0)');
            sendKey('keyup', 'KeyA');

            qwertyMidi.sentNotes = [];
            sendKey('keydown', 'KeyK');
            assertEqual(qwertyMidi.sentNotes[0].note, 60, 'KeyK in Oct 3 plays C4 (MIDI 60, upper octave C)');
            assert(qKbd.querySelector('[data-offset="24"]').classList.contains('pressed'), 'KeyK highlights upper octave C (offset 24)');
            sendKey('keyup', 'KeyK');
        }

        // Regression test: App-piano tracks notes and enforces part limits (6/12V), unison (1/2/3/6), and assign mode
        {
            const vceMidi = {
                sentNotes: [],
                sendNote(note, vel, on) { this.sentNotes.push({ note, vel, on }); },
                outPort: null,
                targetChannel: 14
            };
            const vceProg = new MM2Program();
            let partVoiceLimit = 12;
            const vKbd = createKeyboard(vceMidi, () => vceProg, () => partVoiceLimit);
            vKbd.setOctave(3);

            // 1. Monotimbral (12V), Modern (0), Unison 1 (0) -> max 12 keys
            vceProg.setValue('VCE_MODE', 0);
            vceProg.setValue('VCE_UNISON', 0);
            assertEqual(vKbd.getMaxActiveKeys(), 12, '12V Modern Unison 1 allows 12 active keys');
            for (let n = 48; n < 60; n++) vKbd.noteOn(n);
            assertEqual(vKbd.getActiveNotes().length, 12, '12 notes held simultaneously in 12V mode');
            vceMidi.sentNotes = [];
            vKbd.noteOn(60); // 13th note steals oldest (48)
            assertEqual(vKbd.getActiveNotes().length, 12, '13th note keeps active count at 12');
            assert(!vKbd.getActiveNotes().includes(48), 'Oldest note (48) stolen on 13th note');
            assert(vKbd.getActiveNotes().includes(60), 'New note (60) is active');
            assertEqual(vceMidi.sentNotes[0].note, 48, 'Modern steals oldest noteOff before new noteOn');
            assertEqual(vceMidi.sentNotes[0].on, false, 'Stolen note sends noteOff');
            assertEqual(vceMidi.sentNotes[1].note, 60, 'New note sends noteOn');
            assertEqual(vceMidi.sentNotes[1].on, true, 'New note sends noteOn=true');
            vKbd.resetLatchAndNotes();

            // 2. Bitimbral (6V), Vintage (1), Unison 2 (1) -> max 3 keys (6 / 2 = 3)
            partVoiceLimit = 6;
            vceProg.setValue('VCE_MODE', 1);
            vceProg.setValue('VCE_UNISON', 1);
            assertEqual(vKbd.getMaxActiveKeys(), 3, '6V Vintage Unison 2 allows 3 active keys');
            vKbd.noteOn(48);
            vKbd.noteOn(50);
            vKbd.noteOn(52);
            vKbd.noteOn(53); // steals 48
            assertEqual(vKbd.getActiveNotes().join(','), '50,52,53', '4th note steals oldest in 6V Unison 2');
            vKbd.resetLatchAndNotes();

            // 3. Bitimbral (6V), Unison 3 (2) -> max 2 keys; Unison 6 (3) -> max 1 key
            vceProg.setValue('VCE_UNISON', 2);
            assertEqual(vKbd.getMaxActiveKeys(), 2, '6V Unison 3 allows 2 active keys');
            vceProg.setValue('VCE_UNISON', 3);
            assertEqual(vKbd.getMaxActiveKeys(), 1, '6V Unison 6 allows 1 active key');

            // 4. Mono (2) -> max 1 key, noteOff(old) before noteOn(new), even with Latch active
            partVoiceLimit = 12;
            vceProg.setValue('VCE_UNISON', 0);
            vceProg.setValue('VCE_MODE', 2); // Mono
            assertEqual(vKbd.getMaxActiveKeys(), 1, 'Mono mode enforces max 1 active key');
            vKbd.querySelector('#kbd-latch').click(); // Enable Latch
            vKbd.noteOn(48);
            vceMidi.sentNotes = [];
            vKbd.noteOn(52);
            assertEqual(vKbd.getActiveNotes().join(','), '52', 'Mono replaces latched note 48 with 52');
            assertEqual(vceMidi.sentNotes.length, 2, 'Mono emits noteOff then noteOn');
            assertEqual(vceMidi.sentNotes[0].note, 48, 'Mono sends noteOff(48) first');
            assertEqual(vceMidi.sentNotes[0].on, false, 'Mono noteOff has on=false');
            assertEqual(vceMidi.sentNotes[1].note, 52, 'Mono sends noteOn(52) second');
            assertEqual(vceMidi.sentNotes[1].on, true, 'Mono noteOn has on=true');

            // 5. Legato (3) -> max 1 key, noteOn(new) before noteOff(old)
            vceProg.setValue('VCE_MODE', 3); // Legato
            assertEqual(vKbd.getMaxActiveKeys(), 1, 'Legato mode enforces max 1 active key');
            vceMidi.sentNotes = [];
            vKbd.noteOn(55);
            assertEqual(vKbd.getActiveNotes().join(','), '55', 'Legato replaces 52 with 55');
            assertEqual(vceMidi.sentNotes.length, 2, 'Legato emits noteOn then noteOff');
            assertEqual(vceMidi.sentNotes[0].note, 55, 'Legato sends noteOn(55) first for overlap');
            assertEqual(vceMidi.sentNotes[0].on, true, 'Legato noteOn has on=true');
            assertEqual(vceMidi.sentNotes[1].note, 52, 'Legato sends noteOff(52) second');
            assertEqual(vceMidi.sentNotes[1].on, false, 'Legato noteOff has on=false');
            vKbd.resetLatchAndNotes();

            // 6. App integration: switching timbral mode or VCE_UNISON/VCE_MODE trims active latched notes
            const vceApp = new App();
            vceApp.setTimbralMode('monotimbral');
            vceApp.auditionKeyboard = createKeyboard(
                vceMidi,
                () => vceApp.activeTimbre,
                () => (vceApp.synthTimbralMode === 'monotimbral' ? 12 : 6)
            );
            vceApp.activeTimbre.setValue('VCE_MODE', 0);
            vceApp.activeTimbre.setValue('VCE_UNISON', 0);
            vceApp.auditionKeyboard.querySelector('#kbd-latch').click();
            for (let n = 48; n < 56; n++) vceApp.auditionKeyboard.noteOn(n);
            assertEqual(vceApp.auditionKeyboard.getActiveNotes().length, 8, '8 notes latched in 12V mode');
            vceApp.setTimbralMode('bitimbral'); // Drops limit from 12 to 6
            assertEqual(vceApp.auditionKeyboard.getActiveNotes().length, 6, 'Switching to bitimbral trims latched notes to 6');
            vceApp.onParameterChanged('VCE_MODE', 2); // Assign mode change resets keyboard (latch + active notes)
            assertEqual(vceApp.auditionKeyboard.getActiveNotes().length, 0, 'Changing VCE_MODE resets active keyboard notes');
            assert(!vceApp.auditionKeyboard.querySelector('#kbd-latch').classList.contains('active'), 'Changing VCE_MODE resets keyboard latch');
            vceApp.onParameterChanged('VCE_MODE', 0); // Back to Modern
            vceApp.auditionKeyboard.querySelector('#kbd-latch').click();
            vceApp.auditionKeyboard.noteOn(48);
            vceApp.auditionKeyboard.noteOn(50);
            assertEqual(vceApp.auditionKeyboard.getActiveNotes().length, 2, '2 notes latched before VCE_UNISON change');
            vceApp.onParameterChanged('VCE_UNISON', 2); // Unison change resets keyboard (latch + active notes)
            assertEqual(vceApp.auditionKeyboard.getActiveNotes().length, 0, 'Changing VCE_UNISON resets active keyboard notes');
            assert(!vceApp.auditionKeyboard.querySelector('#kbd-latch').classList.contains('active'), 'Changing VCE_UNISON resets keyboard latch');
            vceApp.auditionKeyboard.resetLatchAndNotes();

            // 7. Arpeggiator Latch (ARP_OFF_ON=1, ARP_LATCH=1):
            //    When global latch is off, notes activated together stay latched; a new note/group replaces previous latched notes.
            vceApp.onParameterChanged('VCE_UNISON', 0);
            vceApp.onParameterChanged('ARP_OFF_ON', 1);
            vceApp.onParameterChanged('ARP_LATCH', 1);
            assert(!vceApp.auditionKeyboard.querySelector('#kbd-latch').classList.contains('active'), 'Global latch remains off when arp latch is enabled');
            vceApp.auditionKeyboard.noteOn(48);
            vceApp.auditionKeyboard.noteOn(52);
            vceApp.auditionKeyboard.noteOff(48);
            vceApp.auditionKeyboard.noteOff(52);
            assertEqual(vceApp.auditionKeyboard.getActiveNotes().join(','), '48,52', 'Notes activated together stay latched under arp latch without global latch');

            // Pressing a new note/group after releasing replaces previous arp-latched notes
            vceApp.auditionKeyboard.noteOn(55);
            vceApp.auditionKeyboard.noteOn(59);
            vceApp.auditionKeyboard.noteOff(55);
            vceApp.auditionKeyboard.noteOff(59);
            assertEqual(vceApp.auditionKeyboard.getActiveNotes().join(','), '55,59', 'New note/group replaces previous arp-latched notes');

            // Engaging global latch adopts currently arp-latched notes into globally latched set
            vceApp.auditionKeyboard.querySelector('#kbd-latch').click();
            vceApp.auditionKeyboard.noteOn(62);
            vceApp.auditionKeyboard.noteOff(62);
            assertEqual(vceApp.auditionKeyboard.getActiveNotes().join(','), '55,59,62', 'With global latch engaged, new note adds to existing latched set');
            vceMidi.sentNotes = [];
            vceApp.auditionKeyboard.noteOn(55);
            vceApp.auditionKeyboard.noteOff(55);
            assertEqual(vceApp.auditionKeyboard.getActiveNotes().join(','), '59,62', 'With global latch engaged, re-pressing a note toggles only that note off');
            assertEqual(vceMidi.sentNotes.map(n => `${n.note}:${n.on}`).join(','), '55:false,59:false,62:false,59:true,62:true', 'Turning off note 55 under arp latch releases all and resends remaining notes 59,62 as new arp selection');
            vceApp.auditionKeyboard.resetLatchAndNotes();

            // Deselecting an already-active note while arp latch is active (global latch off) releases all and resends remaining notes
            vceApp.auditionKeyboard.noteOn(60);
            vceApp.auditionKeyboard.noteOn(64);
            vceApp.auditionKeyboard.noteOff(64);
            vceMidi.sentNotes = [];
            vceApp.auditionKeyboard.noteOn(64);
            vceApp.auditionKeyboard.noteOff(64);
            assertEqual(vceApp.auditionKeyboard.getActiveNotes().join(','), '60', 'Deselecting arp-latched note 64 removes it while keeping held note 60');
            assertEqual(vceMidi.sentNotes.map(n => `${n.note}:${n.on}`).join(','), '60:false,64:false,60:true', 'Deselecting arp-latched note 64 releases all and resends remaining note 60');
            vceApp.auditionKeyboard.noteOff(60);
            vceApp.auditionKeyboard.resetLatchAndNotes();

            // Turning off the last remaining arp-latched note sends Note Off without resending any Note On
            vceApp.auditionKeyboard.querySelector('#kbd-latch').click();
            vceApp.auditionKeyboard.noteOn(60);
            vceApp.auditionKeyboard.noteOff(60);
            vceMidi.sentNotes = [];
            vceApp.auditionKeyboard.noteOn(60);
            vceApp.auditionKeyboard.noteOff(60);
            assertEqual(vceApp.auditionKeyboard.getActiveNotes().length, 0, 'Turning off last arp-latched note leaves no active notes');
            assertEqual(vceMidi.sentNotes.map(n => `${n.note}:${n.on}`).join(','), '60:false', 'Turning off last arp-latched note emits only Note Off');
            vceApp.auditionKeyboard.resetLatchAndNotes();

            // Disabling ARP_LATCH resets piano/voices (even if global latch was engaged)
            vceApp.auditionKeyboard.noteOn(48);
            vceApp.auditionKeyboard.noteOff(48);
            vceApp.onParameterChanged('ARP_LATCH', 0);
            assertEqual(vceApp.auditionKeyboard.getActiveNotes().length, 0, 'Disabling ARP_LATCH resets piano notes');
            assert(!vceApp.auditionKeyboard.querySelector('#kbd-latch').classList.contains('active'), 'Disabling ARP_LATCH resets global latch');

            // When ARP_OFF_ON=1 and all latches are off, active note count can still exceed part/unison voice limit
            vceApp.onParameterChanged('VCE_UNISON', 3); // Unison 6 in 6V (normally max 1 key)
            assertEqual(vceApp.auditionKeyboard.getMaxActiveKeys(), Infinity, 'Arp on with all latches off allows unlimited tracked notes on piano');
            for (let n = 48; n < 56; n++) vceApp.auditionKeyboard.noteOn(n);
            assertEqual(vceApp.auditionKeyboard.getActiveNotes().length, 8, '8 notes tracked simultaneously with Arp on and all latches off despite 6V Unison 6');
            for (let n = 48; n < 56; n++) vceApp.auditionKeyboard.noteOff(n);
            assertEqual(vceApp.auditionKeyboard.getActiveNotes().length, 0, 'Releasing all notes clears them when all latches are off');

            // Disabling ARP_OFF_ON resets piano/voices
            vceApp.auditionKeyboard.querySelector('#kbd-latch').click();
            vceApp.onParameterChanged('ARP_OFF_ON', 0);
            vceApp.onParameterChanged('VCE_UNISON', 0);
            assertEqual(vceApp.auditionKeyboard.getActiveNotes().length, 0, 'Disabling ARP_OFF_ON resets piano notes');
            assert(!vceApp.auditionKeyboard.querySelector('#kbd-latch').classList.contains('active'), 'Disabling ARP_OFF_ON resets global latch');

            // Re-pressing one global-latched note stops only that note without affecting others
            vceApp.onParameterChanged('ARP_OFF_ON', 0);
            vceApp.auditionKeyboard.querySelector('#kbd-latch').click();
            vceApp.auditionKeyboard.noteOn(48);
            vceApp.auditionKeyboard.noteOff(48);
            vceApp.auditionKeyboard.noteOn(52);
            vceApp.auditionKeyboard.noteOff(52);
            vceApp.auditionKeyboard.noteOn(48);
            vceApp.auditionKeyboard.noteOff(48);
            assertEqual(vceApp.auditionKeyboard.getActiveNotes().join(','), '52', 'Re-pressing note 48 under global latch stops only note 48');
            vceApp.auditionKeyboard.resetLatchAndNotes();

            // When ARP_OFF_ON=0 and ARP_LATCH=1, notes do NOT persist without global latch
            vceApp.onParameterChanged('ARP_OFF_ON', 0);
            vceApp.onParameterChanged('ARP_LATCH', 1);
            vceApp.auditionKeyboard.noteOn(48);
            vceApp.auditionKeyboard.noteOff(48);
            assertEqual(vceApp.auditionKeyboard.getActiveNotes().length, 0, 'Notes do not persist when ARP_OFF_ON=0 even if ARP_LATCH=1');
            vceApp.auditionKeyboard.resetAllLatchAndNotes();

            // 8. Separate Part A / Part B global latch, arp/seq, and piano note states + part colors
            vceApp.setTimbralMode('bitimbral');
            vceApp.selectPart(0);
            vceApp.onParameterChanged('ARP_OFF_ON', 0);
            vceApp.onParameterChanged('ARP_LATCH', 0);
            vceApp.auditionKeyboard.querySelector('#kbd-latch').click(); // Enable Part A global latch
            vceApp.auditionKeyboard.noteOn(48);
            vceApp.auditionKeyboard.noteOff(48);
            assert(!vceApp.auditionKeyboard.classList.contains('part-b'), 'Part A keyboard does not have .part-b class');
            assert(vceApp.auditionKeyboard.querySelector('#kbd-latch').classList.contains('active'), 'Part A global latch is active');
            assertEqual(vceApp.auditionKeyboard.getActiveNotes().join(','), '48', 'Part A has latched note 48');

            // Switch to Part B: should have separate latch (off), separate notes (empty), and .part-b class
            vceApp.selectPart(1);
            assert(vceApp.auditionKeyboard.classList.contains('part-b'), 'Part B keyboard has .part-b class for orange highlight');
            assert(!vceApp.auditionKeyboard.querySelector('#kbd-latch').classList.contains('active'), 'Part B global latch starts off independently of Part A');
            assertEqual(vceApp.auditionKeyboard.getActiveNotes().length, 0, 'Part B starts with no active notes');
            vceApp.onParameterChanged('ARP_OFF_ON', 1);
            vceApp.onParameterChanged('ARP_LATCH', 1);
            vceApp.auditionKeyboard.noteOn(60);
            vceApp.auditionKeyboard.noteOff(60);
            assertEqual(vceApp.auditionKeyboard.getActiveNotes().join(','), '60', 'Part B holds arp-latched note 60');

            // Switch back to Part A: Part A latch & note 48 preserved, Part B preserved independently
            vceApp.selectPart(0);
            assert(!vceApp.auditionKeyboard.classList.contains('part-b'), 'Switching back to Part A removes .part-b class');
            assert(vceApp.auditionKeyboard.querySelector('#kbd-latch').classList.contains('active'), 'Part A global latch preserved');
            assertEqual(vceApp.auditionKeyboard.getActiveNotes().join(','), '48', 'Part A latched note 48 preserved');
            assertEqual(vceApp.auditionKeyboard.getActiveNotes(1).join(','), '60', 'Part B latched note 60 preserved in background');

            // Resetting Part B arp does not clear Part A latched notes
            vceApp.selectPart(1);
            vceApp.onParameterChanged('ARP_OFF_ON', 0);
            assertEqual(vceApp.auditionKeyboard.getActiveNotes(1).length, 0, 'Part B notes reset when Part B arp disabled');
            assertEqual(vceApp.auditionKeyboard.getActiveNotes(0).join(','), '48', 'Part A notes remain intact when Part B resets');
            vceApp.auditionKeyboard.resetAllLatchAndNotes();

            // Per-part arp-latched notes: deselecting a note in Part A resends Part A's remaining notes without affecting Part B
            vceApp.selectPart(0);
            vceApp.onParameterChanged('ARP_OFF_ON', 1);
            vceApp.onParameterChanged('ARP_LATCH', 1);
            vceApp.auditionKeyboard.querySelector('#kbd-latch').click();
            vceApp.auditionKeyboard.noteOn(60);
            vceApp.auditionKeyboard.noteOff(60);
            vceApp.auditionKeyboard.noteOn(64);
            vceApp.auditionKeyboard.noteOff(64);

            vceApp.selectPart(1);
            vceApp.onParameterChanged('ARP_OFF_ON', 1);
            vceApp.onParameterChanged('ARP_LATCH', 1);
            vceApp.auditionKeyboard.querySelector('#kbd-latch').click();
            vceApp.auditionKeyboard.noteOn(48);
            vceApp.auditionKeyboard.noteOff(48);
            vceApp.auditionKeyboard.noteOn(52);
            vceApp.auditionKeyboard.noteOff(52);

            vceApp.selectPart(0);
            vceMidi.sentNotes = [];
            vceApp.auditionKeyboard.noteOn(64);
            vceApp.auditionKeyboard.noteOff(64);
            assertEqual(vceApp.auditionKeyboard.getActiveNotes(0).join(','), '60', 'Part A retains remaining arp-latched note 60');
            assertEqual(vceApp.auditionKeyboard.getActiveNotes(1).join(','), '48,52', 'Part B arp-latched notes remain untouched');
            assertEqual(vceMidi.sentNotes.map(n => `${n.note}:${n.on}`).join(','), '60:false,64:false,60:true', 'Part A deselect resends only Part A remaining note 60');
            vceApp.auditionKeyboard.resetAllLatchAndNotes();

            // Verify CSS defines part-matched pressed colors and darker chorder colors
            if (typeof require !== 'undefined') {
                const fs = require('fs');
                const path = require('path');
                const cssText = fs.readFileSync(path.join(__dirname, '../../css/style.css'), 'utf8');
                assert(cssText.includes('.audition-bar.part-b .key.pressed'), 'CSS defines Part B pressed key color');
                assert(cssText.includes('.audition-bar.part-b .key.chord-note'), 'CSS defines Part B darker chorder key color');
                assert(cssText.includes('.audition-bar.part-b #kbd-latch.active'), 'CSS defines Part B latch button color');
                assert(cssText.includes('body.part-b-active .btn-osc-tab.active'), 'CSS defines Part B Osc 1-3 active tab color');
                assert(cssText.includes('body.part-b-active .btn-env-tab.active'), 'CSS defines Part B Env 1-3 active tab color');
                assert(cssText.includes('body.part-b-active .lfo-badge'), 'CSS defines Part B LFO 1-3 badge color');
                assert(cssText.includes('body.part-b-active .mult-badge'), 'CSS defines Part B Mult 1-2 badge color');
                assert(cssText.includes('body.part-b-active .matrix-slot-badge'), 'CSS defines Part B Mod matrix slot # color');
                assert(cssText.includes('body.part-b-active .btn-param-toggle.active'), 'CSS defines Part B active toggle color');
                assert(cssText.includes('body.part-b-active .step-mode-btn.active'), 'CSS defines Part B sequencer note 1-16 active background');
                assert(cssText.includes('body.part-b-active .btn-osc-tab'), 'CSS defines Part B non-active Osc 1-3 tab color');
                assert(cssText.includes('body.part-b-active .btn-env-tab'), 'CSS defines Part B non-active Env 1-3 tab color');
                assert(cssText.includes('body.part-b-active .step-mod-btn'), 'CSS defines Part B sequencer mod settings blue color');
                assert(cssText.includes('body.part-b-active .synth-card-header'), 'CSS defines Part B edit panel titles orange color');
                assert(/\.knobs-assign-grid\s+\.control-label\s*\{[^}]*color:\s*var\(--text-muted\)/.test(cssText), 'CSS styles individual knob names (F, Q, M, E1-E4) in muted grey');
                assert(/\.knobs-assign-grid\s+\.control-label\s*\{[^}]*text-align:\s*left/.test(cssText), 'CSS left-justifies individual knob names (F, Q, M, E1-E4)');
                assert(/\.license-decl\s*\{[^}]*color:\s*var\(--text-secondary\)/.test(cssText), 'CSS styles .license-decl link for dark theme');
            }
            vceApp.auditionKeyboard.resetLatchAndNotes();
        }

        // Regression test: QWERTY keyboard handler must ignore modifier shortcuts (e.g. Cmd-L)
        {
            const modMidi = {
                sentNotes: [],
                sendNote(note, vel, on) { this.sentNotes.push({ note, vel, on }); },
                outPort: null,
                targetChannel: 14
            };
            const singleNoteProg = new MM2Program();
            const modKbd = createKeyboard(modMidi, () => singleNoteProg);
            modKbd.setOctave(3);

            const dispatchWinKey = (type, opts) => {
                if (typeof KeyboardEvent !== 'undefined') {
                    const ev = new KeyboardEvent(type, { ...opts, cancelable: true });
                    window.dispatchEvent(ev);
                    return ev.defaultPrevented;
                }
                let prevented = false;
                window.dispatchEvent({
                    type,
                    key: '',
                    ...opts,
                    preventDefault: () => { prevented = true; }
                });
                return prevented;
            };

            const modLatchBtn = modKbd.querySelector('#kbd-latch');
            assert(modLatchBtn && modLatchBtn.title.includes('Spacebar or L key'), 'Latch button tooltip mentions Spacebar or L key');

            assertEqual(dispatchWinKey('keydown', { code: 'KeyL', metaKey: true }), false, 'Cmd+L is not preventDefaulted by QWERTY keyboard');
            assertEqual(modMidi.sentNotes.length, 0, 'Cmd+L does not trigger MIDI noteOn');
            assert(!modLatchBtn.classList.contains('active'), 'Cmd+L does not toggle Latch');
            assertEqual(dispatchWinKey('keydown', { code: 'KeyL', ctrlKey: true }), false, 'Ctrl+L is not preventDefaulted by QWERTY keyboard');
            assertEqual(dispatchWinKey('keydown', { code: 'KeyL', altKey: true }), false, 'Alt+L is not preventDefaulted by QWERTY keyboard');
            assert(!modLatchBtn.classList.contains('active'), 'Ctrl+L / Alt+L do not toggle Latch');
            assertEqual(dispatchWinKey('keydown', { code: 'KeyK', metaKey: true }), false, 'Cmd+K is not preventDefaulted by QWERTY keyboard');
            assertEqual(dispatchWinKey('keydown', { code: 'KeyK', ctrlKey: true }), false, 'Ctrl+K is not preventDefaulted by QWERTY keyboard');
            assertEqual(dispatchWinKey('keydown', { code: 'KeyK', altKey: true }), false, 'Alt+K is not preventDefaulted by QWERTY keyboard');
            assertEqual(modMidi.sentNotes.length, 0, 'Modifier combinations do not trigger MIDI noteOn');
            assertEqual(dispatchWinKey('keydown', { code: 'KeyZ', metaKey: true }), false, 'Cmd+Z is not preventDefaulted by QWERTY keyboard');
            assertEqual(modKbd.getCurrentOctave(), 3, 'Cmd+Z does not decrement keyboard octave');

            assertEqual(dispatchWinKey('keydown', { code: 'KeyO' }), false, 'Unmodified KeyO is no longer bound to audition piano');
            assert(!modLatchBtn.classList.contains('active'), 'Unmodified KeyO does not toggle Latch');
            assertEqual(modMidi.sentNotes.length, 0, 'KeyO does not trigger MIDI noteOn');

            assertEqual(dispatchWinKey('keydown', { code: 'KeyL' }), true, 'Unmodified KeyL is handled and preventDefaulted for Latch');
            assertEqual(modMidi.sentNotes.length, 0, 'Unmodified KeyL does not trigger MIDI noteOn');
            assert(modLatchBtn.classList.contains('active'), 'Unmodified KeyL toggles Latch active ON');

            assertEqual(dispatchWinKey('keydown', { code: 'KeyL', repeat: true }), true, 'Repeated KeyL is preventDefaulted');
            assert(modLatchBtn.classList.contains('active'), 'Repeated KeyL does not flicker or deactivate Latch');

            assertEqual(dispatchWinKey('keydown', { code: 'KeyK' }), true, 'Unmodified KeyK is handled and preventDefaulted by QWERTY keyboard');
            assertEqual(modMidi.sentNotes.length, 1, 'Unmodified KeyK triggers MIDI noteOn');
            dispatchWinKey('keyup', { code: 'KeyK' });
            assertEqual(modKbd.getActiveNotes().join(','), '60', 'Latched note 60 remains held after KeyK release');

            assertEqual(dispatchWinKey('keydown', { code: 'KeyL' }), true, 'Second KeyL toggles Latch OFF');
            assert(!modLatchBtn.classList.contains('active'), 'Second KeyL deactivates Latch');
            assertEqual(modKbd.getActiveNotes().length, 0, 'Deactivating Latch via KeyL releases held notes');

            assertEqual(dispatchWinKey('keydown', { code: 'Space' }), true, 'Spacebar still toggles Latch ON');
            assert(modLatchBtn.classList.contains('active'), 'Spacebar activates Latch');
            assertEqual(dispatchWinKey('keydown', { code: 'Space' }), true, 'Second Spacebar toggles Latch OFF');
            assert(!modLatchBtn.classList.contains('active'), 'Second Spacebar deactivates Latch');

            // Z / X keys adjust octave and flash Oct - / Oct + buttons
            const octDownBtn = modKbd.querySelector('#oct-down');
            const octUpBtn = modKbd.querySelector('#oct-up');
            const octDisplay = modKbd.querySelector('#oct-display');
            assert(octDownBtn !== null && octUpBtn !== null && octDisplay !== null, 'Octave buttons and display exist');
            assertEqual(octDisplay.textContent, 'Oct 0', 'Default octave indicator displays Oct 0');

            assertEqual(dispatchWinKey('keydown', { code: 'KeyZ' }), true, 'Unmodified KeyZ is handled by QWERTY keyboard');
            assertEqual(modKbd.getCurrentOctave(), 2, 'KeyZ decrements octave from 3 to 2');
            assertEqual(octDisplay.textContent, 'Oct -1', 'Octave display updates to Oct -1');
            assert(octDownBtn.classList.contains('oct-flash'), 'KeyZ adds oct-flash class to Oct - button');
            assert(!octUpBtn.classList.contains('oct-flash'), 'KeyZ does not flash Oct + button');

            assertEqual(dispatchWinKey('keydown', { code: 'KeyX' }), true, 'Unmodified KeyX is handled by QWERTY keyboard');
            assertEqual(modKbd.getCurrentOctave(), 3, 'KeyX increments octave from 2 to 3');
            assertEqual(octDisplay.textContent, 'Oct 0', 'Octave display updates to Oct 0');
            assert(octUpBtn.classList.contains('oct-flash'), 'KeyX adds oct-flash class to Oct + button');

            await new Promise(r => setTimeout(r, 180));
            assert(!octDownBtn.classList.contains('oct-flash'), 'Oct - button oct-flash clears after timeout');
            assert(!octUpBtn.classList.contains('oct-flash'), 'Oct + button oct-flash clears after timeout');

            for (let i = 0; i < 10; i++) dispatchWinKey('keydown', { code: 'KeyZ' });
            assertEqual(modKbd.getCurrentOctave(), 0, 'Repeated KeyZ clamps octave at 0');
            assertEqual(octDisplay.textContent, 'Oct -3', 'Clamped minimum octave displays Oct -3');
            for (let i = 0; i < 10; i++) dispatchWinKey('keydown', { code: 'KeyX' });
            assertEqual(modKbd.getCurrentOctave(), 7, 'Repeated KeyX clamps octave at 7');
            assertEqual(octDisplay.textContent, 'Oct +4', 'Clamped maximum octave displays Oct +4');
            assert(octUpBtn.classList.contains('oct-flash'), 'Oct + button still flashes on clamp press');

            const panicBtnMod = modKbd.querySelector('#kbd-panic');
            dispatchWinKey('keydown', { key: '!', code: 'Digit1', shiftKey: true });
            assert(panicBtnMod && panicBtnMod.classList.contains('panic-flash'), '! adds panic-flash before destroy()');
            modKbd.destroy();
            assert(!octUpBtn.classList.contains('oct-flash'), 'destroy() clears active oct-flash state');
            assert(!panicBtnMod.classList.contains('panic-flash'), 'destroy() clears active panic-flash state');
        }

        // Regression test: Optional scale-degree QWERTY mapping follows active KBD_KEY and KBD_SCALE
        {
            const scaleMidi = {
                sentNotes: [],
                sendNote(note, vel, on) { this.sentNotes.push({ note, vel, on }); },
                outPort: null,
                targetChannel: 14
            };
            const progA = new MM2Program();
            progA.setValue('KBD_KEY', 2);   // D
            progA.setValue('KBD_SCALE', 0); // Ionian (Major): D E F# G A B C# D
            const progB = new MM2Program();
            progB.setValue('KBD_KEY', 7);   // G
            progB.setValue('KBD_SCALE', 0); // Ionian (Major)

            const scaleKbd = createKeyboard(
                scaleMidi,
                (slot) => (slot === 1 ? progB : progA),
                () => 6
            );
            scaleKbd.setOctave(3);

            const sendScaleKey = (type, code) => {
                if (typeof KeyboardEvent !== 'undefined') {
                    const ev = new KeyboardEvent(type, { code, cancelable: true });
                    window.dispatchEvent(ev);
                    return ev.defaultPrevented;
                }
                let prevented = false;
                window.dispatchEvent({
                    type,
                    code,
                    key: '',
                    preventDefault: () => { prevented = true; }
                });
                return prevented;
            };

            const keymapBtn = scaleKbd.querySelector('#kbd-keymap');
            const keymapBadge = keymapBtn ? keymapBtn.querySelector('.toggle-state-badge') : null;
            assertEqual(scaleKbd.querySelector('.audition-hint'), null, 'Static audition-hint pill is not rendered');
            assertEqual(scaleKbd.isScaleDegreeMode(), true, 'Scale-degree mode defaults to true');
            assertEqual(scaleKbd.isKeymapVisible(), false, 'Interactive piano Keymap overlay defaults to false');
            assert(keymapBtn !== null && keymapBadge !== null, 'Keymap toggle button and ON/OFF badge exist');
            assertEqual(keymapBtn.getAttribute('aria-pressed'), 'false', 'Keymap button aria-pressed starts false');
            assertEqual(keymapBadge.textContent, 'OFF', 'Keymap badge starts OFF');
            assertEqual(scaleKbd.querySelectorAll('.piano-keymap-label').length, 0, 'Piano renders no keycap labels while Keymap is OFF');

            // Disabling scale-degree mode uses chromatic C3..C4 ignoring KBD_KEY=D
            scaleKbd.setScaleDegreeMode(false);
            assertEqual(scaleKbd.isScaleDegreeMode(), false, 'setScaleDegreeMode(false) disables scale-degree mode');
            scaleMidi.sentNotes = [];
            assertEqual(sendScaleKey('keydown', 'KeyA'), true, 'Chromatic mode handles KeyA');
            assertEqual(scaleMidi.sentNotes[0].note, 48, 'Chromatic mode KeyA in Oct 3 plays C3 (48)');
            sendScaleKey('keyup', 'KeyA');
            scaleMidi.sentNotes = [];
            assertEqual(sendScaleKey('keydown', 'KeyW'), true, 'Chromatic mode handles KeyW');
            assertEqual(scaleMidi.sentNotes[0].note, 49, 'Chromatic mode KeyW in Oct 3 plays C#3 (49)');
            sendScaleKey('keyup', 'KeyW');

            // Re-enable scale-degree mode
            scaleKbd.setScaleDegreeMode(true);
            assertEqual(scaleKbd.isScaleDegreeMode(), true, 'setScaleDegreeMode(true) enables scale-degree mode');

            // D Major in Oct 3: A=D3(50), S=E3(52), D=F#3(54), F=G3(55), G=A3(57), H=B3(59), J=C#4(61), K=D4(62)
            const dMajorExpected = [
                ['KeyA', 50, '14'],
                ['KeyS', 52, '16'],
                ['KeyD', 54, '18'],
                ['KeyF', 55, '19'],
                ['KeyG', 57, '21'],
                ['KeyH', 59, '23'],
                ['KeyJ', 61, '25'],
                ['KeyK', 62, '26']
            ];
            for (const [code, expectedNote, expectedOffset] of dMajorExpected) {
                scaleMidi.sentNotes = [];
                assertEqual(sendScaleKey('keydown', code), true, `Scale mode handles ${code}`);
                assertEqual(scaleMidi.sentNotes[0].note, expectedNote, `D Major ${code} plays MIDI ${expectedNote}`);
                assertEqual(scaleMidi.sentNotes[0].on, true, `D Major ${code} sends noteOn`);
                assert(scaleKbd.querySelector(`[data-offset="${expectedOffset}"]`).classList.contains('pressed'), `D Major ${code} highlights key offset ${expectedOffset}`);
                sendScaleKey('keyup', code);
            }

            // Chromatic passing keys W, E, R, T, Y, U, I reserve dynamically per scale gap
            // D Major (2,2,1,2,2,2,1) activates W=D#3(51), E=F3(53), T=G#3(56), Y=A#3(58), U=C4(60); R and I are inactive
            const dMajorPassing = [
                ['KeyW', 51, '15'],
                ['KeyE', 53, '17'],
                ['KeyT', 56, '20'],
                ['KeyY', 58, '22'],
                ['KeyU', 60, '24']
            ];
            for (const [code, expectedNote, expectedOffset] of dMajorPassing) {
                scaleMidi.sentNotes = [];
                assertEqual(
                    resolveQwertyNote(code, 3, { scaleDegreeMode: true, program: progA }),
                    expectedNote,
                    `D Major passing ${code} resolves to MIDI ${expectedNote}`
                );
                assertEqual(sendScaleKey('keydown', code), true, `Scale mode handles passing ${code}`);
                assertEqual(scaleMidi.sentNotes[0].note, expectedNote, `D Major passing ${code} plays MIDI ${expectedNote}`);
                assert(scaleKbd.querySelector(`[data-offset="${expectedOffset}"]`).classList.contains('pressed'), `D Major passing ${code} highlights key offset ${expectedOffset}`);
                sendScaleKey('keyup', code);
            }
            for (const unusedCode of ['KeyR', 'KeyI']) {
                scaleMidi.sentNotes = [];
                assertEqual(
                    resolveQwertyNote(unusedCode, 3, { scaleDegreeMode: true, program: progA }),
                    null,
                    `D Major leaves ${unusedCode} inactive at half-step gap`
                );
                sendScaleKey('keydown', unusedCode);
                assertEqual(scaleMidi.sentNotes.length, 0, `D Major ${unusedCode} sends no MIDI noteOn`);
                assertEqual(scaleKbd.getActiveNotes().length, 0, `D Major ${unusedCode} activates no piano notes`);
                sendScaleKey('keyup', unusedCode);
            }

            // Switching scale to Aeolian (Minor: 2,1,2,2,1,2,2) updates degrees and shifts passing keys to W, R, T, U, I
            progA.setValue('KBD_SCALE', 5);
            scaleMidi.sentNotes = [];
            sendScaleKey('keydown', 'KeyD');
            assertEqual(scaleMidi.sentNotes[0].note, 53, 'D Aeolian KeyD plays F3 (53)');
            sendScaleKey('keyup', 'KeyD');
            scaleMidi.sentNotes = [];
            sendScaleKey('keydown', 'KeyH');
            assertEqual(scaleMidi.sentNotes[0].note, 58, 'D Aeolian KeyH plays Bb3 (58)');
            sendScaleKey('keyup', 'KeyH');
            scaleMidi.sentNotes = [];
            sendScaleKey('keydown', 'KeyJ');
            assertEqual(scaleMidi.sentNotes[0].note, 60, 'D Aeolian KeyJ plays C4 (60)');
            sendScaleKey('keyup', 'KeyJ');
            scaleMidi.sentNotes = [];
            assertEqual(resolveQwertyNote('KeyR', 3, { scaleDegreeMode: true, program: progA }), 54, 'D Aeolian reserves KeyR for F#3 (54)');
            sendScaleKey('keydown', 'KeyR');
            assertEqual(scaleMidi.sentNotes[0].note, 54, 'D Aeolian KeyR plays F#3 (54)');
            sendScaleKey('keyup', 'KeyR');
            scaleMidi.sentNotes = [];
            assertEqual(resolveQwertyNote('KeyI', 3, { scaleDegreeMode: true, program: progA }), 61, 'D Aeolian reserves KeyI for C#4 (61)');
            sendScaleKey('keydown', 'KeyI');
            assertEqual(scaleMidi.sentNotes[0].note, 61, 'D Aeolian KeyI plays C#4 (61)');
            sendScaleKey('keyup', 'KeyI');
            for (const unusedCode of ['KeyE', 'KeyY']) {
                scaleMidi.sentNotes = [];
                assertEqual(resolveQwertyNote(unusedCode, 3, { scaleDegreeMode: true, program: progA }), null, `D Aeolian leaves ${unusedCode} inactive at half-step gap`);
                sendScaleKey('keydown', unusedCode);
                assertEqual(scaleMidi.sentNotes.length, 0, `D Aeolian ${unusedCode} sends no MIDI noteOn`);
                sendScaleKey('keyup', unusedCode);
            }

            // Keymap toggle button shows/hides discernible key mappings on interactive piano keys
            keymapBtn.click();
            assertEqual(scaleKbd.isKeymapVisible(), true, 'Clicking Keymap toggles interactive keycap overlay ON');
            assertEqual(keymapBtn.getAttribute('aria-pressed'), 'true', 'Keymap aria-pressed updates to true');
            assertEqual(keymapBadge.textContent, 'ON', 'Keymap badge updates to ON');
            assert(scaleKbd.classList.contains('keymap-visible'), 'Keyboard container gains .keymap-visible class');
            // Currently progA is D Aeolian (2,1,2,2,1,2,2): A@14, W@15, S@16, D@17, R@18, F@19, T@20, G@21, H@22, U@23, J@24, I@25, K@26
            assertEqual(scaleKbd.querySelectorAll('.piano-keymap-label').length, 13, 'D Aeolian Keymap ON renders 13 piano key labels');
            assertEqual(scaleKbd.querySelector('[data-offset="14"]').getAttribute('data-keymap'), 'A', 'D Aeolian Keymap maps A to offset 14 (D)');
            assertEqual(scaleKbd.querySelector('[data-offset="18"]').getAttribute('data-keymap'), 'R', 'D Aeolian Keymap maps R to black key offset 18 (F#)');
            assertEqual(scaleKbd.querySelector('[data-offset="24"]').getAttribute('data-keymap'), 'J', 'D Aeolian Keymap maps J to white key offset 24 (C)');
            assertEqual(scaleKbd.querySelector('[data-offset="25"]').getAttribute('data-keymap'), 'I', 'D Aeolian Keymap maps I to black key offset 25 (C#)');
            assertEqual(scaleKbd.querySelector('[data-offset="26"]').getAttribute('data-keymap'), 'K', 'D Aeolian Keymap maps K to white key offset 26 (D)');

            // Part B follows Part B KBD_KEY / KBD_SCALE and updates interactive Keymap labels
            scaleKbd.setActivePart(1);
            assertEqual(scaleKbd.querySelector('[data-offset="19"]').getAttribute('data-keymap'), 'A', 'Part B G Ionian Keymap moves A to offset 19 (G)');
            assertEqual(scaleKbd.querySelector('[data-offset="30"]').getAttribute('data-keymap'), 'J', 'Part B G Ionian Keymap moves J to black key offset 30 (F#)');
            scaleMidi.sentNotes = [];
            sendScaleKey('keydown', 'KeyA');
            assertEqual(scaleMidi.sentNotes[0].note, 55, 'Part B with KBD_KEY=G plays G3 (55) on KeyA');
            sendScaleKey('keyup', 'KeyA');
            scaleKbd.setActivePart(0);

            // Releasing a held key after changing KBD_KEY or disabling scale mode sends noteOff for the original note (50)
            progA.setValue('KBD_SCALE', 0);
            scaleMidi.sentNotes = [];
            sendScaleKey('keydown', 'KeyA');
            assertEqual(scaleMidi.sentNotes[0].note, 50, 'KeyA held on D3 (50)');
            progA.setValue('KBD_KEY', 7);
            scaleKbd.setScaleDegreeMode(false);
            assertEqual(scaleKbd.querySelector('[data-offset="12"]').getAttribute('data-keymap'), 'A', 'Chromatic Keymap moves A to middle C (12)');
            assertEqual(scaleKbd.querySelector('[data-offset="13"]').getAttribute('data-keymap'), 'W', 'Chromatic Keymap moves W to C# (13)');
            assertEqual(scaleKbd.querySelector('[data-offset="25"]').querySelector('.piano-keymap-label'), null, 'Chromatic Keymap clears upper-octave offsets beyond C4');
            keymapBtn.click();
            assertEqual(scaleKbd.isKeymapVisible(), false, 'Second click turns Keymap OFF');
            assertEqual(keymapBadge.textContent, 'OFF', 'Keymap badge returns to OFF');
            assertEqual(scaleKbd.querySelectorAll('.piano-keymap-label').length, 0, 'Keymap OFF removes all piano key labels');
            sendScaleKey('keyup', 'KeyA');
            assertEqual(scaleMidi.sentNotes[1].note, 50, 'KeyA release sends noteOff for original D3 (50) without stuck note');
            assertEqual(scaleMidi.sentNotes[1].on, false, 'KeyA release sends noteOff event');

            // Back in chromatic mode KeyA returns to C3 (48)
            scaleMidi.sentNotes = [];
            sendScaleKey('keydown', 'KeyA');
            assertEqual(scaleMidi.sentNotes[0].note, 48, 'Chromatic mode restored: KeyA plays C3 (48)');
            sendScaleKey('keyup', 'KeyA');

            scaleKbd.destroy();
        }

        // Noise knob in main controls grid, Mute & Solo badges below Noise, Phase Reset on left of following row
        const testApp = new App();
        const oscPanel = testApp.createOscillatorPanel(testApp.activeTimbre, () => { });
        const controlsGrid = oscPanel.querySelector('.osc-controls-grid');
        assert(controlsGrid !== null, 'Oscillator controls grid exists');

        const osc1Knobs = controlsGrid.querySelector('.osc-knob-group-1');
        assert(osc1Knobs !== null, 'Osc 1 knob group exists in controls grid');
        assertEqual(osc1Knobs.children.length, 4, 'Osc 1 knob group holds 4 oscillator knobs');

        const noiseGroup = controlsGrid.querySelector('.osc-noise-group');
        assert(noiseGroup !== null, 'Noise group exists alongside oscillator knobs in controls grid');
        assertEqual(noiseGroup.children[0].getAttribute('data-param'), 'MIX_NOISE', 'Noise knob is first child on top');
        assert(!noiseGroup.children[0].classList.contains('knob-small'), 'Noise knob matches standard knob size');
        const noiseBadges = noiseGroup.children[1];
        assert(noiseBadges.classList.contains('osc-noise-badges'), 'Noise badges are second child below Noise knob');

        const phaseReset = controlsGrid.querySelector('.osc-phase-reset');
        assert(phaseReset !== null && phaseReset.getAttribute('data-param') === 'OSC_PHASE_RESET', 'Phase Reset control lives in controls grid following row');

        const oscTabs = oscPanel.querySelectorAll('.btn-osc-tab');
        const osc2Knobs = controlsGrid.querySelector('.osc-knob-group-2');
        assertEqual(osc1Knobs.style.display, 'grid', 'Osc 1 knob group is visible by default');
        assertEqual(osc2Knobs.style.display, 'none', 'Osc 2 knob group is hidden by default');
        oscTabs[1].click();
        assertEqual(osc1Knobs.style.display, 'none', 'Switching to Osc 2 hides Osc 1 knob group');
        assertEqual(osc2Knobs.style.display, 'grid', 'Switching to Osc 2 shows Osc 2 knob group alongside shared Noise');
        oscTabs[0].click();

        const noiseMuteBtn = noiseBadges.querySelector('.btn-mute');
        const noiseSoloBtn = noiseBadges.querySelector('.btn-solo');
        assert(noiseMuteBtn !== null, 'Noise mute button exists');
        assert(noiseSoloBtn !== null, 'Noise solo button exists');
        assert(noiseMuteBtn.classList.contains('btn-sm-badge'), 'Noise mute button has .btn-sm-badge class');
        assert(noiseSoloBtn.classList.contains('btn-sm-badge'), 'Noise solo button has .btn-sm-badge class');

        // Toggle Noise Mute
        noiseMuteBtn.click();
        assertEqual(testApp.muteState.noise, true, 'Clicking noise mute sets muteState.noise to true');
        assert(noiseMuteBtn.classList.contains('active'), 'Noise mute button has .active class when muted');

        // Toggle Noise Solo (cancels Noise Mute)
        noiseSoloBtn.click();
        assertEqual(testApp.soloState.noise, true, 'Clicking noise solo sets soloState.noise to true');
        assertEqual(testApp.muteState.noise, false, 'Clicking noise solo cancels muteState.noise');
        assert(noiseSoloBtn.classList.contains('active'), 'Noise solo button has .active class when soloed');
        assert(!noiseMuteBtn.classList.contains('active'), 'Noise mute button loses .active class when soloed');

        // Toggle Noise Mute again (cancels Noise Solo)
        noiseMuteBtn.click();
        assertEqual(testApp.muteState.noise, true, 'Clicking noise mute sets muteState.noise to true');
        assertEqual(testApp.soloState.noise, false, 'Clicking noise mute cancels soloState.noise');
        assert(noiseMuteBtn.classList.contains('active'), 'Noise mute button regains .active class');
        assert(!noiseSoloBtn.classList.contains('active'), 'Noise solo button loses .active class when muted');

        // Oscillator Shape Inactive State for Sine / Sine Full / Sine Half
        for (let oscNum = 1; oscNum <= 3; oscNum++) {
            const algoKey = `OSC${oscNum}_ALGO`;
            const shapeKey = `OSC${oscNum}_SHAPE`;
            const algoSelectWrap = oscPanel.querySelector(`[data-param="${algoKey}"]`);
            const algoSelect = algoSelectWrap.querySelector('select');
            const shapeKnob = oscPanel.querySelector(`[data-param="${shapeKey}"]`);
            assert(shapeKnob !== null, `${shapeKey} knob exists`);

            // Default Sawtooth (6) -> Shape is active
            assert(!shapeKnob.classList.contains('is-disabled'), `${shapeKey} is active for Sawtooth`);
            assertEqual(shapeKnob.getAttribute('tabindex'), '0', `${shapeKey} has tabindex=0 when active`);

            // Sine (0), Sine Full (1), Sine Half (2) -> Shape is inactive
            const setAlgo = (idx) => {
                testApp.activeTimbre.setValue(algoKey, idx);
                if (algoSelect) {
                    algoSelect.value = String(idx);
                    algoSelect.dispatchEvent({ type: 'change' });
                } else if (typeof algoSelectWrap.selectValue === 'function') {
                    algoSelectWrap.selectValue(idx);
                }
            };
            for (const [idx, label] of [[0, 'Sine'], [1, 'Sine Full'], [2, 'Sine Half']]) {
                setAlgo(idx);
                assert(shapeKnob.classList.contains('is-disabled'), `${shapeKey} has .is-disabled for ${label}`);
                assertEqual(shapeKnob.getAttribute('aria-disabled'), 'true', `${shapeKey} has aria-disabled=true for ${label}`);
                assertEqual(shapeKnob.getAttribute('tabindex'), '-1', `${shapeKey} has tabindex=-1 for ${label}`);
            }

            // Disabled Shape knob ignores keyboard stepping and dblclick reset
            testApp.activeTimbre.setValue(shapeKey, 64);
            shapeKnob.dispatchEvent({ type: 'keydown', key: 'ArrowUp', preventDefault: () => { } });
            assertEqual(testApp.activeTimbre.getValue(shapeKey), 64, `Disabled ${shapeKey} ignores ArrowUp`);
            shapeKnob.dispatchEvent({ type: 'dblclick', preventDefault: () => { } });
            assertEqual(testApp.activeTimbre.getValue(shapeKey), 64, `Disabled ${shapeKey} ignores dblclick reset`);

            // Switching back to Sawtooth (6) re-enables Shape knob
            setAlgo(6);
            assert(!shapeKnob.classList.contains('is-disabled'), `${shapeKey} re-enabled when switching back to Sawtooth`);
            assertEqual(shapeKnob.getAttribute('aria-disabled'), 'false', `${shapeKey} aria-disabled=false when active`);
            assertEqual(shapeKnob.getAttribute('tabindex'), '0', `${shapeKey} tabindex=0 when active`);

            // Refreshing panel updates Shape state from program values (e.g. after Fetch/Load)
            testApp.activeTimbre.setValue(algoKey, 2); // Sine Half
            oscPanel.refresh();
            assert(shapeKnob.classList.contains('is-disabled'), `${shapeKey} becomes inactive on oscPanel.refresh() when ${algoKey}=Sine Half`);
            testApp.activeTimbre.setValue(algoKey, 6);
            oscPanel.refresh();
            assert(!shapeKnob.classList.contains('is-disabled'), `${shapeKey} becomes active on oscPanel.refresh() when ${algoKey}=Sawtooth`);
        }

        // Regression test: Focused <select> arrow keys increment/decrement without opening menu
        {
            const selProg = new MM2Program();
            selProg.setValue('FILTER_ALGO', 2); // Lowpass 3
            const selChanges = [];
            const selWrap = createSelect('FILTER_ALGO', selProg, (k, v) => selChanges.push({ k, v }));
            const selEl = selWrap.querySelector('select');

            const sendArrow = (key, extra = {}) => {
                let prevented = false;
                selEl.dispatchEvent({ type: 'keydown', key, ...extra, preventDefault: () => { prevented = true; } });
                return prevented;
            };

            assertEqual(sendArrow('ArrowDown'), true, 'ArrowDown on focused select calls preventDefault()');
            assertEqual(selProg.getValue('FILTER_ALGO'), 3, 'ArrowDown increments select value');
            assertEqual(selEl.value, '3', 'ArrowDown updates select.value');
            assertEqual(selChanges.length, 1, 'ArrowDown fires onChangeCallback');

            assertEqual(sendArrow('ArrowRight'), true, 'ArrowRight on focused select calls preventDefault()');
            assertEqual(selProg.getValue('FILTER_ALGO'), 4, 'ArrowRight increments select value');

            assertEqual(sendArrow('ArrowUp'), true, 'ArrowUp on focused select calls preventDefault()');
            assertEqual(selProg.getValue('FILTER_ALGO'), 3, 'ArrowUp decrements select value');

            assertEqual(sendArrow('ArrowLeft'), true, 'ArrowLeft on focused select calls preventDefault()');
            assertEqual(selProg.getValue('FILTER_ALGO'), 2, 'ArrowLeft decrements select value');

            // Skips disabled options
            selEl.children[3].disabled = true;
            sendArrow('ArrowDown');
            assertEqual(selProg.getValue('FILTER_ALGO'), 4, 'ArrowDown skips disabled option');

            // Ignores modifier-key arrow combos
            assertEqual(sendArrow('ArrowDown', { metaKey: true }), false, 'Cmd+ArrowDown is not intercepted on select');
            assertEqual(selProg.getValue('FILTER_ALGO'), 4, 'Cmd+ArrowDown does not change select value');
        }

        // Regression test: Arrow keys move +1/-1 on 0-127 value knobs
        {
            const knobProg = new MM2Program();
            knobProg.setValue('OSC1_SHAPE', 50);
            const shapeKnob = createKnob('OSC1_SHAPE', knobProg, () => { });
            shapeKnob.dispatchEvent({ type: 'keydown', key: 'ArrowUp', preventDefault: () => { } });
            assertEqual(knobProg.getValue('OSC1_SHAPE'), 51, 'ArrowUp increments 0-127 knob by +1');
            shapeKnob.dispatchEvent({ type: 'keydown', key: 'ArrowRight', preventDefault: () => { } });
            assertEqual(knobProg.getValue('OSC1_SHAPE'), 52, 'ArrowRight increments 0-127 knob by +1');
            shapeKnob.dispatchEvent({ type: 'keydown', key: 'ArrowDown', preventDefault: () => { } });
            assertEqual(knobProg.getValue('OSC1_SHAPE'), 51, 'ArrowDown decrements 0-127 knob by -1');
            shapeKnob.dispatchEvent({ type: 'keydown', key: 'ArrowLeft', preventDefault: () => { } });
            assertEqual(knobProg.getValue('OSC1_SHAPE'), 50, 'ArrowLeft decrements 0-127 knob by -1');

            knobProg.setValue('FILTER_FREQ', 120);
            const cutoffKnob = createKnob('FILTER_FREQ', knobProg, () => { });
            cutoffKnob.dispatchEvent({ type: 'keydown', key: 'ArrowUp', preventDefault: () => { } });
            assertEqual(knobProg.getValue('FILTER_FREQ'), 121, 'ArrowUp increments Cutoff (0-255) knob by +1');
            cutoffKnob.dispatchEvent({ type: 'keydown', key: 'ArrowDown', preventDefault: () => { } });
            assertEqual(knobProg.getValue('FILTER_FREQ'), 120, 'ArrowDown decrements Cutoff (0-255) knob by -1');
        }

        // Regression test: Direct numerical entry on knob (Enter, blur, arrow keys, Alt-click reset)
        {
            const entryProg = new MM2Program();
            entryProg.setValue('OSC1_SHAPE', 40);
            const entryEvents = [];
            const entryKnob = createKnob('OSC1_SHAPE', entryProg, (k, v, meta) => entryEvents.push({ k, v, meta }));
            assert(entryKnob.title.includes('Alt/Opt-click'), 'Knob tooltip mentions Alt/Opt-click reset');
            const valEl = entryKnob.querySelector('.knob-value');
            assert(valEl.title.includes('Double-click') && valEl.title.includes('Alt/Opt-click'), 'Knob value tooltip mentions double-click and Alt/Opt-click reset');

            // 1. Click value -> opens input, Enter commits and removes input
            valEl.dispatchEvent({ type: 'click', stopPropagation: () => { } });
            let inputEl = valEl.querySelector('input');
            assert(inputEl !== null, 'Clicking knob value opens input');
            inputEl.value = '75';
            inputEl.dispatchEvent({ type: 'keydown', key: 'Enter', preventDefault: () => { } });
            assertEqual(entryProg.getValue('OSC1_SHAPE'), 75, 'Enter commits typed knob value');
            assertEqual(valEl.querySelector('input'), null, 'Enter removes input and deactivates entry mode');

            // 2. Blur accepts value and deactivates entry mode
            valEl.dispatchEvent({ type: 'click', stopPropagation: () => { } });
            inputEl = valEl.querySelector('input');
            assert(inputEl !== null, 'Clicking knob value opens input again');
            inputEl.value = '82';
            inputEl.dispatchEvent({ type: 'blur' });
            assertEqual(entryProg.getValue('OSC1_SHAPE'), 82, 'Blur commits typed knob value');
            assertEqual(valEl.querySelector('input'), null, 'Blur removes input and deactivates entry mode');

            // 3. Arrow keys work while value input is focused, and Enter commits
            valEl.dispatchEvent({ type: 'click', stopPropagation: () => { } });
            inputEl = valEl.querySelector('input');
            inputEl.dispatchEvent({ type: 'keydown', key: 'ArrowUp', preventDefault: () => { }, stopPropagation: () => { } });
            assertEqual(entryProg.getValue('OSC1_SHAPE'), 83, 'ArrowUp inside value input increments parameter by +1');
            assertEqual(inputEl.value, '83', 'ArrowUp updates input.value');
            inputEl.dispatchEvent({ type: 'keydown', key: 'ArrowDown', preventDefault: () => { }, stopPropagation: () => { } });
            assertEqual(entryProg.getValue('OSC1_SHAPE'), 82, 'ArrowDown inside value input decrements parameter by -1');
            inputEl.dispatchEvent({ type: 'keydown', key: 'ArrowRight', preventDefault: () => { }, stopPropagation: () => { } });
            assertEqual(entryProg.getValue('OSC1_SHAPE'), 83, 'ArrowRight inside value input increments parameter by +1');
            inputEl.dispatchEvent({ type: 'keydown', key: 'ArrowLeft', preventDefault: () => { }, stopPropagation: () => { } });
            assertEqual(entryProg.getValue('OSC1_SHAPE'), 82, 'ArrowLeft inside value input decrements parameter by -1');
            inputEl.dispatchEvent({ type: 'keydown', key: 'Enter', preventDefault: () => { } });
            assertEqual(valEl.querySelector('input'), null, 'Enter after arrow stepping deactivates entry mode');

            // 4. Alt/Opt-click resets knob to default value without opening input
            entryProg.setValue('OSC1_SHAPE', 99);
            const canvasEl = entryKnob.querySelector('canvas');
            canvasEl.dispatchEvent({ type: 'pointerdown', button: 0, altKey: true, preventDefault: () => { } });
            assertEqual(entryProg.getValue('OSC1_SHAPE'), 0, 'Alt-click on knob canvas resets to default (0)');
            await new Promise(r => setTimeout(r, 10));
            entryProg.setValue('OSC1_SHAPE', 99);
            valEl.dispatchEvent({ type: 'click', altKey: true, stopPropagation: () => { } });
            assertEqual(entryProg.getValue('OSC1_SHAPE'), 0, 'Alt-click on knob value resets to default (0)');
            assertEqual(valEl.querySelector('input'), null, 'Alt-click on knob value does not open entry mode');

            // 4b. Double-clicking knob value closes inline editor without re-committing stale input
            entryProg.setValue('OSC1_SHAPE', 99);
            entryKnob.refresh();
            valEl.dispatchEvent({ type: 'click', stopPropagation: () => { } });
            inputEl = valEl.querySelector('input');
            assert(inputEl !== null, 'First click of double-click opens inline value input');
            entryKnob.dispatchEvent({ type: 'dblclick', preventDefault: () => { } });
            assertEqual(entryProg.getValue('OSC1_SHAPE'), 0, 'Double-click resets knob to default (0)');
            assertEqual(valEl.querySelector('input'), null, 'Double-click closes inline value input');
            assertEqual(valEl.textContent, '0', 'Double-click updates displayed knob value to default');
            if (inputEl) inputEl.dispatchEvent({ type: 'blur' });
            assertEqual(entryProg.getValue('OSC1_SHAPE'), 0, 'Blur after double-click does not restore pre-reset value');

            // 5. Visible scale & clamping for offset (OSC1_TUNE: -24..+24, raw 40..88, offset 64)
            entryProg.setValue('OSC1_TUNE', 64); // visible 0
            const tuneKnob = createKnob('OSC1_TUNE', entryProg, () => { });
            const tuneValEl = tuneKnob.querySelector('.knob-value');
            tuneValEl.dispatchEvent({ type: 'click', stopPropagation: () => { } });
            let tuneInput = tuneValEl.querySelector('input');
            assertEqual(tuneInput.value, '0', 'Offset knob opens with visible scale (0, not internal 64)');
            tuneInput.value = '10';
            tuneInput.dispatchEvent({ type: 'keydown', key: 'Enter', preventDefault: () => { } });
            assertEqual(entryProg.getValue('OSC1_TUNE'), 74, 'Typing unsigned 10 on offset knob sets internal 64+10=74');
            tuneValEl.dispatchEvent({ type: 'click', stopPropagation: () => { } });
            tuneInput = tuneValEl.querySelector('input');
            tuneInput.value = '999';
            tuneInput.dispatchEvent({ type: 'keydown', key: 'Enter', preventDefault: () => { } });
            assertEqual(entryProg.getValue('OSC1_TUNE'), 88, 'Typing above visible max clamps to raw max (88 / +24)');
            tuneValEl.dispatchEvent({ type: 'click', stopPropagation: () => { } });
            tuneInput = tuneValEl.querySelector('input');
            tuneInput.value = '-999';
            tuneInput.dispatchEvent({ type: 'keydown', key: 'Enter', preventDefault: () => { } });
            assertEqual(entryProg.getValue('OSC1_TUNE'), 40, 'Typing below visible min clamps to raw min (40 / -24)');

            entryProg.setValue('OSC1_TUNE', 64); // visible 0
            tuneValEl.dispatchEvent({ type: 'click', stopPropagation: () => { } });
            tuneInput = tuneValEl.querySelector('input');
            let minusPrevented = false;
            tuneKnob.dispatchEvent({ type: 'keydown', key: '-', target: tuneInput, preventDefault: () => { minusPrevented = true; } });
            assert(!minusPrevented, 'Knob keydown does not preventDefault("-") while numerical entry input is active');
            assertEqual(entryProg.getValue('OSC1_TUNE'), 64, 'Typing "-" during numerical entry does not decrement knob');
            tuneInput.value = '-12';
            tuneInput.dispatchEvent({ type: 'keydown', key: 'Enter', preventDefault: () => { } });
            assertEqual(entryProg.getValue('OSC1_TUNE'), 52, 'Typing negative value (-12) on bipolar knob sets internal 64-12=52');

            // 5b. Home/End keys set min/max both when knob is focused and during numerical entry
            tuneKnob.dispatchEvent({ type: 'keydown', key: 'Home', preventDefault: () => { } });
            assertEqual(entryProg.getValue('OSC1_TUNE'), 40, 'Home key on focused knob sets raw min (40)');
            tuneKnob.dispatchEvent({ type: 'keydown', key: 'End', preventDefault: () => { } });
            assertEqual(entryProg.getValue('OSC1_TUNE'), 88, 'End key on focused knob sets raw max (88)');
            entryProg.setValue('OSC1_TUNE', 64);
            tuneValEl.dispatchEvent({ type: 'click', stopPropagation: () => { } });
            tuneInput = tuneValEl.querySelector('input');
            tuneInput.dispatchEvent({ type: 'keydown', key: 'Home', preventDefault: () => { }, stopPropagation: () => { } });
            assertEqual(tuneInput.value, '-24', 'Home key during numerical entry updates input to visible min (-24)');
            assertEqual(entryProg.getValue('OSC1_TUNE'), 40, 'Home key during numerical entry sets raw min (40)');
            tuneInput.dispatchEvent({ type: 'keydown', key: 'End', preventDefault: () => { }, stopPropagation: () => { } });
            assertEqual(tuneInput.value, '24', 'End key during numerical entry updates input to visible max (24)');
            assertEqual(entryProg.getValue('OSC1_TUNE'), 88, 'End key during numerical entry sets raw max (88)');
            tuneInput.dispatchEvent({ type: 'keydown', key: 'Enter', preventDefault: () => { } });

            // 5c. Disallow non-numeric keystrokes during numerical entry
            tuneValEl.dispatchEvent({ type: 'click', stopPropagation: () => { } });
            tuneInput = tuneValEl.querySelector('input');
            const isKeyPrevented = (key, extra = {}) => {
                let prevented = false;
                tuneInput.dispatchEvent({ type: 'keydown', key, preventDefault: () => { prevented = true; }, stopPropagation: () => { }, ...extra });
                return prevented;
            };
            assert(isKeyPrevented('a'), 'Letter "a" is disallowed during numerical entry');
            assert(isKeyPrevented('.'), 'Decimal point "." is disallowed during numerical entry');
            assert(isKeyPrevented(' '), 'Space is disallowed during numerical entry');
            assert(!isKeyPrevented('5'), 'Digit "5" is allowed during numerical entry');
            assert(!isKeyPrevented('+'), 'Plus "+" is allowed during numerical entry');
            assert(!isKeyPrevented('-'), 'Minus "-" is allowed during numerical entry');
            assert(!isKeyPrevented('Backspace'), 'Backspace is allowed during numerical entry');
            assert(!isKeyPrevented('Tab'), 'Tab is allowed during numerical entry');
            assert(!isKeyPrevented('a', { metaKey: true }), 'Cmd+A shortcut is allowed during numerical entry');
            tuneInput.dispatchEvent({ type: 'keydown', key: 'Escape', preventDefault: () => { } });

            valEl.dispatchEvent({ type: 'click', stopPropagation: () => { } });
            const unipolarInput = valEl.querySelector('input');
            let unipolarMinusPrevented = false;
            unipolarInput.dispatchEvent({ type: 'keydown', key: '-', preventDefault: () => { unipolarMinusPrevented = true; }, stopPropagation: () => { } });
            assert(unipolarMinusPrevented, 'Minus "-" is disallowed during numerical entry on unipolar knobs');
            unipolarInput.dispatchEvent({ type: 'keydown', key: 'Escape', preventDefault: () => { } });

            // 6. Visible scale & clamping for displayOffset (LAY_TEMPO: 40..295, raw 0..255, displayOffset 40)
            entryProg.setValue('LAY_TEMPO', 80); // visible 120
            const tempoKnob = createKnob('LAY_TEMPO', entryProg, () => { });
            const tempoValEl = tempoKnob.querySelector('.knob-value');
            tempoValEl.dispatchEvent({ type: 'click', stopPropagation: () => { } });
            let tempoInput = tempoValEl.querySelector('input');
            assertEqual(tempoInput.value, '120', 'displayOffset knob opens with visible scale (120)');
            tempoInput.value = '10';
            tempoInput.dispatchEvent({ type: 'keydown', key: 'Enter', preventDefault: () => { } });
            assertEqual(entryProg.getValue('LAY_TEMPO'), 0, 'Typing below visible min (10 < 40) clamps to raw min (0)');
            tempoValEl.dispatchEvent({ type: 'click', stopPropagation: () => { } });
            tempoInput = tempoValEl.querySelector('input');
            tempoInput.value = '500';
            tempoInput.dispatchEvent({ type: 'keydown', key: 'Enter', preventDefault: () => { } });
            assertEqual(entryProg.getValue('LAY_TEMPO'), 255, 'Typing above visible max (500 > 295) clamps to raw max (255)');
        }

        // Oscillator Solo/Mute Mutual Cancellation (single oscillator)
        const oscApp = new App();
        oscApp.activeTimbre.setValue('MIX_OSC1', 100);
        oscApp.activeTimbre.setValue('MIX_OSC2', 80);
        const oscOnlyPanel = oscApp.createOscillatorPanel(oscApp.activeTimbre, () => { });
        const oscSoloMuteGroup = oscOnlyPanel.querySelector('.solo-mute-group');
        const oscMuteBtn = oscSoloMuteGroup ? oscSoloMuteGroup.querySelector('.btn-mute') : null;
        const oscSoloBtn = oscSoloMuteGroup ? oscSoloMuteGroup.querySelector('.btn-solo') : null;
        assert(oscMuteBtn !== null && oscSoloBtn !== null, 'Oscillator mute and solo buttons exist');

        oscApp.selectedOsc = 1;
        oscMuteBtn.click();
        assertEqual(oscApp.muteState.osc1, true, 'Osc 1 mute sets muteState.osc1 to true');
        assertEqual(oscApp.soloState.osc1, false, 'Osc 1 soloState remains false');
        assertEqual(oscApp.activeTimbre.getValue('MIX_OSC1'), 0, 'Osc 1 level muted to 0');

        oscSoloBtn.click();
        assertEqual(oscApp.soloState.osc1, true, 'Clicking Osc 1 solo sets soloState.osc1 to true');
        assertEqual(oscApp.muteState.osc1, false, 'Clicking Osc 1 solo cancels muteState.osc1');
        assert(oscSoloBtn.classList.contains('active'), 'Osc 1 solo button is active');
        assert(!oscMuteBtn.classList.contains('active'), 'Osc 1 mute button is deactivated');
        assertEqual(oscApp.activeTimbre.getValue('MIX_OSC1'), 100, 'Osc 1 level restored when soloed');
        assertEqual(oscApp.activeTimbre.getValue('MIX_OSC2'), 0, 'Osc 2 level muted when Osc 1 soloed');

        oscMuteBtn.click();
        assertEqual(oscApp.muteState.osc1, true, 'Clicking Osc 1 mute sets muteState.osc1 to true');
        assertEqual(oscApp.soloState.osc1, false, 'Clicking Osc 1 mute cancels soloState.osc1');
        assert(oscMuteBtn.classList.contains('active'), 'Osc 1 mute button is active');
        assert(!oscSoloBtn.classList.contains('active'), 'Osc 1 solo button is deactivated');
        assertEqual(oscApp.activeTimbre.getValue('MIX_OSC1'), 0, 'Osc 1 level muted to 0');
        assertEqual(oscApp.activeTimbre.getValue('MIX_OSC2'), 80, 'Osc 2 level restored when Osc 1 solo cancelled by mute');

        // Selecting solo on Osc 2 does not cancel mute on Osc 1
        const oscSoloMuteGroups = oscOnlyPanel.querySelectorAll('.solo-mute-group');
        const osc2SoloBtn = oscSoloMuteGroups[1] ? oscSoloMuteGroups[1].querySelector('.btn-solo') : null;
        assert(osc2SoloBtn !== null, 'Osc 2 solo button exists');
        oscApp.selectedOsc = 2;
        osc2SoloBtn.click();
        assertEqual(oscApp.soloState.osc2, true, 'Osc 2 soloState is true');
        assertEqual(oscApp.muteState.osc1, true, 'Osc 1 muteState is preserved when soloing Osc 2');
    });

    await runSection('\n--- [21] Voice Panel Glide Label ---', async () => {
        assertEqual(PARAM_MAP.get('VCE_GLIDE').label, 'Glide', 'VCE_GLIDE knob label is "Glide"');
    });

    await runSection('\n--- [22] Voice Panel Pitch Bend Down Range ---', async () => {
        const downDef = PARAM_MAP.get('VCE_PBRANGE_DOWN');
        assertEqual(downDef.min, 52, 'Down min raw value is 52 (-12)');
        assertEqual(downDef.max, 64, 'Down max raw value is 64 (0)');

        const downProg = new MM2Program();
        downProg.setValue('VCE_PBRANGE_DOWN', 10);
        assertEqual(downProg.getValue('VCE_PBRANGE_DOWN'), 52, 'Down clamps below -12 to 52');
        downProg.setValue('VCE_PBRANGE_DOWN', 100);
        assertEqual(downProg.getValue('VCE_PBRANGE_DOWN'), 64, 'Down clamps above 0 to 64');
        downProg.setValue('VCE_PBRANGE_DOWN', 62);

        assertEqual(formatParamDisplay(downDef, 52), '-12', 'Down displays -12 at minimum');
        assertEqual(formatParamDisplay(downDef, 64), '0', 'Down displays 0 at maximum');

        const downKnob = createKnob('VCE_PBRANGE_DOWN', () => downProg, () => { });
        const downCanvas = downKnob.querySelector('canvas') || downKnob;
        downCanvas.dispatchEvent({ type: 'pointerdown', clientX: 100, clientY: 100, preventDefault: () => { } });
        window.dispatchEvent({ type: 'pointermove', clientX: 100, clientY: -1000 }); // drag far up
        assertEqual(downProg.getValue('VCE_PBRANGE_DOWN'), 64, 'Dragging Down knob up reaches 0 (raw 64)');
        window.dispatchEvent({ type: 'pointermove', clientX: 100, clientY: 1000 }); // drag far down
        assertEqual(downProg.getValue('VCE_PBRANGE_DOWN'), 52, 'Dragging Down knob down reaches -12 (raw 52)');
        window.dispatchEvent({ type: 'pointerup' });
    });

    await runSection('\n--- [23] Random LFO Cycle Graphics ---', async () => {
        const lfoProg = new MM2Program();
        const renderLfoYs = (wave, speed) => {
            lfoProg.setValue('LFO1_WAVE', wave);
            lfoProg.setValue('LFO1_SPEED', speed);
            const preview = createLFOWaveformPreview(1, () => lfoProg);
            const d = preview.querySelector('path').getAttribute('d');
            return d.split(/[ML]/).map(s => s.trim()).filter(Boolean).map(s => parseFloat(s.split(/\s+/)[1]));
        };
        const countTurns = (ys) => {
            let turns = 0;
            let prevDir = 0;
            for (let i = 1; i < ys.length; i++) {
                const diff = ys[i] - ys[i - 1];
                if (Math.abs(diff) < 1e-6) continue;
                const dir = diff > 0 ? 1 : -1;
                if (prevDir !== 0 && dir !== prevDir) turns++;
                prevDir = dir;
            }
            return turns;
        };

        const randBi = renderLfoYs(5, 0);
        const randUni = renderLfoYs(18, 0);
        assert(countTurns(randBi) >= 4, 'Random Bipolar at slowest speed has multiple peaks and valleys');
        assert(countTurns(randUni) >= 4, 'Random Unipolar at slowest speed has multiple peaks and valleys');
        assert(Math.min(...randUni) >= 5 - 1e-6 && Math.max(...randUni) <= 25 + 1e-6, 'Random Unipolar stays within the graph height');
        assert(new Set(randBi.map(y => y.toFixed(3))).size > 40, 'Random Bipolar trace is not a flat or stepped line');

        // S&H graphics are unchanged: held levels only (at most 2 at the slowest speed; the last sample
        // lands on the next cycle boundary)
        const shBi = renderLfoYs(4, 0);
        assert(new Set(shBi.map(y => y.toFixed(3))).size <= 2, 'S&H Bipolar remains held levels at slowest speed');

        // Random traces morph smoothly as speed changes (adjacent speed steps barely differ)
        for (const wave of [5, 18]) {
            let worstMeanDiff = 0;
            let prev = renderLfoYs(wave, 0);
            for (let s = 1; s <= 127; s++) {
                const cur = renderLfoYs(wave, s);
                const meanDiff = cur.reduce((a, y, i) => a + Math.abs(y - prev[i]), 0) / cur.length;
                worstMeanDiff = Math.max(worstMeanDiff, meanDiff);
                prev = cur;
            }
            assert(worstMeanDiff < 1.5, `Random wave ${wave} changes smoothly with speed (worst mean step ${worstMeanDiff.toFixed(2)})`);
        }

        // LFO waveform label sits cleanly below the 5..25 waveform band without overlapping troughs
        const lfoBox = createLFOWaveformPreview(1, () => lfoProg);
        const lfoSvg = lfoBox.querySelector('svg');
        const lfoLabel = lfoSvg.querySelector('text');
        assertEqual(lfoSvg.getAttribute('viewBox'), '0 0 100 42', 'LFO visualizer viewBox leaves clearance below waveform');
        assert(parseFloat(lfoLabel.getAttribute('y')) >= 36, 'LFO waveform label sits clear of the bottom waveform trough');
    });

    await runSection('\n--- [53] Filter Peak Dot Dragging Tests ---', async () => {
        const fltApp = new App();
        fltApp.activeTimbre.setValue('FILTER_FREQ', 128);
        fltApp.activeTimbre.setValue('FILTER_RESO', 0);
        const fltOnChange = (key, val, meta) => fltApp.onParameterChanged(key, val, meta);
        fltOnChange.beginGroup = (label) => fltApp.beginUndoGroup(label);
        fltOnChange.endGroup = () => fltApp.endUndoGroup();

        const fltViz = createFilterCurveVisualizer(() => fltApp.activeTimbre, fltOnChange);
        const svgEl = fltViz.children[0];
        svgEl.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 48 });
        const dot = svgEl.children.find(c => c.getAttribute('class') === 'filter-cutoff-point');
        assert(dot !== null && dot !== undefined, 'Filter cutoff/peak dot exists');

        const makePtrEvent = (type, clientX, clientY) => ({
            type,
            clientX,
            clientY,
            preventDefault() { },
            stopPropagation() { }
        });

        // 1. pointerdown does not mutate values or create undo entry
        dot.dispatchEvent(makePtrEvent('pointerdown', 100, 20));
        assert(dot.classList.contains('dragging'), 'Dot gains .dragging class on pointerdown');
        assertEqual(fltApp.activeTimbre.getValue('FILTER_FREQ'), 128, 'pointerdown does not change FILTER_FREQ');
        assertEqual(fltApp.activeTimbre.getValue('FILTER_RESO'), 0, 'pointerdown does not change FILTER_RESO');
        assertEqual(fltApp.undoStack.length, 0, 'pointerdown creates 0 undo entries');

        // 2. pointermove right & up updates both FILTER_FREQ and FILTER_RESO simultaneously
        window.dispatchEvent(makePtrEvent('pointermove', 194, 8));
        const movedFreq = fltApp.activeTimbre.getValue('FILTER_FREQ');
        const movedReso = fltApp.activeTimbre.getValue('FILTER_RESO');
        assertEqual(movedFreq, 255, 'Dragging dot to right edge sets FILTER_FREQ to 255');
        assert(movedReso > 50, `Dragging dot upward increases FILTER_RESO (got ${movedReso})`);
        assertEqual(dot.getAttribute('cx'), '194.00', 'Dot cx updates to match dragged cutoff');
        assertEqual(fltApp.undoStack.length, 0, 'Interim drag creates 0 undo entries');

        // 3. pointerup commits a single atomic undo step for both Cutoff & Resonance
        window.dispatchEvent(makePtrEvent('pointerup', 194, 8));
        assert(!dot.classList.contains('dragging'), 'Dot loses .dragging class on pointerup');
        assertEqual(fltApp.undoStack.length, 1, 'Releasing dot creates 1 atomic undo entry');
        assertEqual(fltApp.undoStack[0].type, 'batch', 'Undo entry is a batch group');

        // 4. Single Undo restores both FILTER_FREQ and FILTER_RESO
        fltApp.undo();
        assertEqual(fltApp.activeTimbre.getValue('FILTER_FREQ'), 128, 'Single Undo restores FILTER_FREQ');
        assertEqual(fltApp.activeTimbre.getValue('FILTER_RESO'), 0, 'Single Undo restores FILTER_RESO');

        // 5. Single Redo reapplies both FILTER_FREQ and FILTER_RESO
        fltApp.redo();
        assertEqual(fltApp.activeTimbre.getValue('FILTER_FREQ'), 255, 'Single Redo reapplies FILTER_FREQ');
        assertEqual(fltApp.activeTimbre.getValue('FILTER_RESO'), movedReso, 'Single Redo reapplies FILTER_RESO');
    });

    await runSection('\n--- [56] LFO & Mod Matrix Inline Action Cleanup Tests ---', async () => {
        const prevGetEl56 = document.getElementById;
        try {
            const modGrid = document.createElement('div');
            modGrid.id = 'editor-grid';
            document.getElementById = (id) => (id === 'editor-grid' ? modGrid : prevGetEl56(id));

            const cleanApp = new App();
            cleanApp.buildEditorUI();

            const lfoCards = modGrid.querySelectorAll('.lfo-sub-card');
            assertEqual(lfoCards.length, 3, 'Renders 3 LFO sub-cards');
            lfoCards.forEach((card, idx) => {
                const actionsEl = card.querySelector('.matrix-slot-actions');
                const btns = actionsEl ? actionsEl.querySelectorAll('.btn-slot-icon') : [];
                assertEqual(btns.length, 2, `LFO ${idx + 1} has only Randomize and Reset buttons (no Copy/Paste)`);
                assert(btns.every(b => !/copy|paste/i.test(b.title || '')), `LFO ${idx + 1} has no Copy/Paste button`);
            });

            const mtxRows = modGrid.querySelectorAll('.matrix-slot-row');
            assertEqual(mtxRows.length, 12, 'Renders 12 Mod Matrix slot rows');
            mtxRows.forEach((row, idx) => {
                const actionsEl = row.querySelector('.matrix-slot-actions');
                const btns = actionsEl ? actionsEl.querySelectorAll('.btn-slot-icon') : [];
                assertEqual(btns.length, 4, `Matrix Slot ${idx + 1} has Memory, Bypass, Randomize, and Clear buttons (no Copy/Paste)`);
                assert(btns[0] && btns[0].classList.contains('btn-memory-trigger'), `Matrix Slot ${idx + 1} includes memory icon button`);
                assert(btns.every(b => !/copy|paste/i.test(b.title || '')), `Matrix Slot ${idx + 1} has no Copy/Paste button`);
            });
        } catch (e) {
            logger(`  Error: ${e.message}`);
            failed++;
        } finally {
            document.getElementById = prevGetEl56;
        }

        // Section 57: Multiplier Reset Button Tests
    });

    await runSection('\n--- [57] Multiplier Reset Button Tests ---', async () => {
        const prevGetEl57 = document.getElementById;
        try {
            const modGrid = document.createElement('div');
            modGrid.id = 'editor-grid';
            document.getElementById = (id) => (id === 'editor-grid' ? modGrid : prevGetEl57(id));

            const multApp = new App();
            multApp.activeTimbre.setValue('MULT_A1', 18);
            multApp.activeTimbre.setValue('MULT_B1', 12);
            multApp.buildEditorUI();

            const multPanels = modGrid.querySelectorAll('.math-sub-panel');
            const mult1Panel = multPanels.find(p => p.getAttribute('data-mult') === 1 || p.getAttribute('data-mult') === '1');
            assert(mult1Panel !== undefined, 'Multiplier 1 panel exists');

            const resetBtn = mult1Panel.querySelector('.btn-slot-clear');
            assert(resetBtn !== null && resetBtn !== undefined, 'Multiplier 1 has a reset button');

            resetBtn.onclick();
            assertEqual(multApp.activeTimbre.getValue('MULT_A1'), 0, 'Reset sets MULT_A1 to default 0');
            assertEqual(multApp.activeTimbre.getValue('MULT_B1'), 0, 'Reset sets MULT_B1 to default 0');
            assertEqual(multApp.undoStack.length, 1, 'Multiplier reset records 1 atomic undo entry');

            multApp.undo();
            assertEqual(multApp.activeTimbre.getValue('MULT_A1'), 18, 'Undo restores MULT_A1');
            assertEqual(multApp.activeTimbre.getValue('MULT_B1'), 12, 'Undo restores MULT_B1');

            multApp.redo();
            assertEqual(multApp.activeTimbre.getValue('MULT_A1'), 0, 'Redo reapplies MULT_A1 reset');
            assertEqual(multApp.activeTimbre.getValue('MULT_B1'), 0, 'Redo reapplies MULT_B1 reset');
        } catch (e) {
            logger(`  Error: ${e.message}`);
            failed++;
        } finally {
            document.getElementById = prevGetEl57;
        }

        // Section 58: LFO Drag-to-Destination Mod Matrix Mapping Tests
    });

    await runSection('\n--- [61] Filter Visualizer Self-Oscillation Singularity Tests ---', async () => {
        const singProg = new MM2Program();
        singProg.setValue('FILTER_FREQ', 170);
        singProg.setValue('FILTER_RESO', 127);

        for (let algo = 0; algo <= 7; algo++) {
            singProg.setValue('FILTER_ALGO', algo);
            const viz = createFilterCurveVisualizer(() => singProg, () => { });
            const svgEl = viz.children[0];
            const paths = svgEl.children.filter(c => c.tagName === 'PATH');
            const dot = svgEl.children.find(c => c.getAttribute('class') === 'filter-cutoff-point');

            paths.forEach((p, idx) => {
                const d = p.getAttribute('d') || '';
                assert(!d.includes('NaN') && !d.includes('Infinity'), `Algo ${algo} path ${idx} contains no NaN/Infinity at cutoff=170 reso=127`);
            });
            const cx = dot.getAttribute('cx') || '';
            const cy = dot.getAttribute('cy') || '';
            assert(!cx.includes('NaN') && !cy.includes('NaN'), `Algo ${algo} cutoff dot has finite coordinates (${cx}, ${cy})`);
        }
    });

    await runSection('\n--- [66] Lowpass 1-4 Slope and Resonance Accuracy Tests ---', async () => {
        const toDb = (w, algo, normReso) => {
            const q = 0.5 * Math.pow(40, normReso);
            return 20 * Math.log10(Math.max(1e-6, computeFilterMagnitude(w, algo, q, normReso)));
        };

        // 1. Asymptotic rolloff slopes at 0 resonance (4x -> 8x = 1 octave) and flat DC passband
        const expectedSlopes = [6, 12, 18, 24];
        const expectedZeroResoCut = [-3.01, -3.01, -4.52, -6.02];
        expectedSlopes.forEach((slope, algo) => {
            const drop = toDb(4, algo, 0) - toDb(8, algo, 0);
            assert(Math.abs(drop - slope) < 0.6, `LP${algo + 1} slope approximates ${slope} dB/oct (got ${drop.toFixed(2)} dB)`);
            const cutDb = toDb(1, algo, 0);
            assert(Math.abs(cutDb - expectedZeroResoCut[algo]) < 0.1, `LP${algo + 1} cutoff sits at ${expectedZeroResoCut[algo]} dB with 0 resonance (got ${cutDb.toFixed(2)} dB)`);
            const passPeak = Math.max(...Array.from({ length: 40 }, (_, i) => toDb(0.05 * Math.pow(20, i / 39), algo, 0)));
            assert(passPeak <= 0.05, `LP${algo + 1} has no unintended passband bump at 0 resonance (got ${passPeak.toFixed(2)} dB)`);
        });

        // 2. All LP1-4 respond visibly to resonance with progressive peak height and sweep motion
        const expectedMaxPeaks = [16.0, 30.0, 38.0, 46.0];
        let prevMove = 0;
        for (let algo = 0; algo <= 3; algo++) {
            const dcDb = toDb(0.05, algo, 1);
            const cut0 = toDb(1, algo, 0);
            const cutMax = toDb(1, algo, 1);
            assert(Math.abs(dcDb) < 0.4, `LP${algo + 1} keeps compensated ~0 dB passband at max resonance (got ${dcDb.toFixed(2)} dB)`);
            assert(cutMax > cut0 + 18, `LP${algo + 1} responds visibly to resonance (delta=${(cutMax - cut0).toFixed(2)} dB)`);
            assert(Math.abs(cutMax - expectedMaxPeaks[algo]) < 0.15, `LP${algo + 1} peaks near +${expectedMaxPeaks[algo]} dB at max resonance (got ${cutMax.toFixed(2)} dB)`);

            const avgMove = Array.from({ length: 120 }, (_, i) => {
                const w = 0.05 * Math.pow(60, i / 119);
                const d0 = Math.max(-48, Math.min(48, toDb(w, algo, 0)));
                const d1 = Math.max(-48, Math.min(48, toDb(w, algo, 1)));
                return Math.abs(d1 - d0);
            }).reduce((a, b) => a + b, 0) / 120;
            assert(avgMove > prevMove, `LP${algo + 1} resonance sweep motion (${avgMove.toFixed(2)} dB avg) exceeds LP${algo} (${prevMove.toFixed(2)} dB avg)`);
            prevMove = avgMove;
        }

        // LP4 peak remains wide enough to clearly read beyond the cutoff dot (not a 2px needle)
        assert(toDb(0.75, 3, 1) > 12, `LP4 resonant peak retains rich shoulder at 0.75x (got ${toDb(0.75, 3, 1).toFixed(2)} dB)`);
        assert(toDb(1.25, 3, 1) > 7, `LP4 resonant peak retains clear flank at 1.25x (got ${toDb(1.25, 3, 1).toFixed(2)} dB)`);

        // 3. Rendered curve passes directly through the cutoff dot even at max resonance
        const lpProg = new MM2Program();
        lpProg.setValue('FILTER_FREQ', 131);
        lpProg.setValue('FILTER_RESO', 127);
        lpProg.setValue('FILTER_ALGO', 3);
        const viz = createFilterCurveVisualizer(() => lpProg, () => { });
        const svgEl = viz.children[0];
        const passPath = svgEl.children.find(c => c.getAttribute('class') === 'filter-stroke');
        const dot = svgEl.children.find(c => c.getAttribute('class') === 'filter-cutoff-point');
        const dotCoord = `${dot.getAttribute('cx')} ${dot.getAttribute('cy')}`;
        assert((passPath.getAttribute('d') || '').includes(dotCoord), `LP4 rendered passband path includes exact cutoff dot coordinate (${dotCoord})`);
    });

    await runSection('\n--- [63] Sequencer Control Cleanups (Note/Mod Sections, A, Copy Targets) ---', async () => {
        const seqCleanProg = new MM2Program();
        const seqCleanEl = createArpSequencer(() => seqCleanProg, () => { });
        const titleEl = seqCleanEl.querySelector('.sequencer-title');
        const noteTools = seqCleanEl.querySelector('#seq-note-tools');
        const modTools = seqCleanEl.querySelector('#seq-mod-tools');
        const clearBtn = seqCleanEl.querySelector('#seq-clear-btn');
        const randBtn = seqCleanEl.querySelector('#seq-random-btn');
        const autoBtn = seqCleanEl.querySelector('#seq-note-auto-btn');
        const modRandBtn = seqCleanEl.querySelector('#seq-mod-random-btn');
        const modClearBtn = seqCleanEl.querySelector('#seq-mod-clear-btn');

        assertEqual(titleEl.textContent, 'SEQUENCER', 'Sequencer title is SEQUENCER');
        assert(noteTools !== null && modTools !== null, 'Sequencer renders separate Note and Mod tool sections');
        assertEqual(noteTools.querySelector('.seq-group-label').textContent, 'Note', 'Note section has Note label');
        assertEqual(modTools.querySelector('.seq-group-label').textContent, 'Mod', 'Mod section has Mod label');
        assert(clearBtn.className.includes('btn-slot-icon') && clearBtn.className.includes('btn-slot-clear'), 'seq-clear-btn uses slot icon clear classes');
        assert(!clearBtn.className.includes('btn-subtle'), 'seq-clear-btn does not use btn-subtle color override');
        assertEqual(clearBtn.textContent, '✕', 'seq-clear-btn renders ✕ icon');
        assert(randBtn.className.includes('btn-slot-icon'), 'seq-random-btn uses slot icon class');
        assert(!randBtn.className.includes('btn-subtle'), 'seq-random-btn does not use btn-subtle color override');
        assert(randBtn.innerHTML.includes('<svg'), 'seq-random-btn renders SVG randomize icon');
        assert(autoBtn !== null && autoBtn.textContent === 'A', 'Note section renders A (Auto) button');
        assert(modRandBtn !== null && modRandBtn.innerHTML.includes('<svg'), 'Mod section renders Random SVG button');
        assert(modClearBtn !== null && modClearBtn.textContent === '✕', 'Mod section renders Clear ✕ button');

        // Note A button sets Note steps to Auto (0) without altering Mod levels
        for (let i = 1; i <= 16; i++) {
            const n = String(i).padStart(2, '0');
            seqCleanProg.setValue(`ARP_PTN_STEP${n}`, 11);
            seqCleanProg.setValue(`ARP_PTN_STEP_MOD${n}`, 3);
        }
        autoBtn.click();
        assertEqual(seqCleanProg.getValue('ARP_PTN_STEP01'), 0, 'Note A button sets step 1 Note to Auto (0)');
        assertEqual(seqCleanProg.getValue('ARP_PTN_STEP16'), 0, 'Note A button sets step 16 Note to Auto (0)');
        assertEqual(seqCleanProg.getValue('ARP_PTN_STEP_MOD01'), 3, 'Note A button preserves Mod level');

        // Note Clear button sets Note steps to Off (1) without altering Mod levels
        seqCleanProg.setValue('ARP_PTN_STEP_MOD01', 2);
        clearBtn.click();
        assertEqual(seqCleanProg.getValue('ARP_PTN_STEP01'), 1, 'Note Clear sets step 1 Note to Off (1)');
        assertEqual(seqCleanProg.getValue('ARP_PTN_STEP_MOD01'), 2, 'Note Clear preserves Mod level');

        // Mod Clear button sets Mod levels to Mid (1) without altering Note steps
        seqCleanProg.setValue('ARP_PTN_STEP01', 6);
        modClearBtn.click();
        assertEqual(seqCleanProg.getValue('ARP_PTN_STEP_MOD01'), 1, 'Mod Clear resets step 1 Mod level to Mid (1)');
        assertEqual(seqCleanProg.getValue('ARP_PTN_STEP_MOD16'), 1, 'Mod Clear resets step 16 Mod level to Mid (1)');
        assertEqual(seqCleanProg.getValue('ARP_PTN_STEP01'), 6, 'Mod Clear preserves Note mode');

        // Mod Random button randomizes Mod levels without altering Note steps
        modRandBtn.click();
        assertEqual(seqCleanProg.getValue('ARP_PTN_STEP01'), 6, 'Mod Random preserves Note mode');

        // Chords toggle + arrow inside Note section (defaults to ON)
        const chordsBtn = seqCleanEl.querySelector('#seq-chords-btn');
        const chordsArrow = seqCleanEl.querySelector('.seq-tool-arrow');
        assert(noteTools.children.indexOf(chordsBtn) < noteTools.children.indexOf(clearBtn), 'Chords toggle appears to the left of Note Clear button');
        assert(noteTools.children.indexOf(randBtn) < noteTools.children.indexOf(clearBtn), 'Note Random button appears to the left of Note Clear button');
        assert(chordsArrow !== null && chordsArrow.textContent === '←', 'Left-facing arrow indicator (←) is rendered');
        assert(noteTools.children.indexOf(chordsBtn) < noteTools.children.indexOf(chordsArrow) &&
            noteTools.children.indexOf(chordsArrow) < noteTools.children.indexOf(randBtn), 'Left-facing arrow appears between Chords toggle and Note Random button');
        assert(chordsBtn !== null, 'seq-chords-btn toggle exists');
        assert(chordsBtn.className.includes('btn-param-toggle'), 'seq-chords-btn uses btn-param-toggle styling');
        assertEqual(chordsBtn.querySelector('.toggle-label').textContent, 'Chords', 'Chords toggle label is Chords');
        const chordsBadge = chordsBtn.querySelector('.toggle-state-badge');
        assert(chordsBadge !== null, 'Chords toggle includes OFF/ON state badge');
        assertEqual(chordsBadge.textContent, 'ON', 'Chords toggle state badge starts as ON');
        assert(chordsBtn.className.includes('active'), 'Chords toggle starts with active class');
        assertEqual(chordsBtn.getAttribute('aria-pressed'), 'true', 'Chords toggle aria-pressed starts true');

        chordsBtn.click();
        assert(!chordsBtn.className.includes('active'), 'Chords toggle removes active class when OFF');
        assertEqual(chordsBtn.getAttribute('aria-pressed'), 'false', 'Chords toggle aria-pressed updates to false');
        assertEqual(chordsBadge.textContent, 'OFF', 'Chords toggle state badge updates to OFF');

        let sawChord = false;
        for (let run = 0; run < 20; run++) {
            randBtn.click();
            for (let i = 1; i <= 16; i++) {
                const n = String(i).padStart(2, '0');
                if (seqCleanProg.getValue(`ARP_PTN_STEP${n}`) === 11) {
                    sawChord = true;
                    break;
                }
            }
            if (sawChord) break;
        }
        assertEqual(sawChord, false, 'Randomize omits Chord (11) when Chords toggle is OFF');
    });

    await runSection('\n--- [64] Control Focus Cleanup Tests ---', async () => {
        const focusProg = new MM2Program();

        // Toggle button blurs after click
        const toggleWrap = createToggleButton('ARP_OFF_ON', focusProg);
        const toggleBtn = toggleWrap.querySelector('button') || toggleWrap.children[0];
        let toggleBlurred = false;
        toggleBtn.blur = () => { toggleBlurred = true; };
        toggleBtn.click();
        assertEqual(toggleBlurred, true, 'Toggle button blurs after click');

        // Select blurs after change
        const selectWrap = createSelect('FILTER_ALGO', focusProg);
        const selectEl = selectWrap.querySelector('.control-select');
        let selectBlurred = false;
        selectEl.blur = () => { selectBlurred = true; };
        selectEl.value = '1';
        selectEl.dispatchEvent({ type: 'change', target: selectEl });
        assertEqual(selectBlurred, true, 'Select blurs after change');

        // Knob blurs after dblclick, wheel, and pointerup
        const knobWrap = createKnob('FILTER_FREQ', focusProg);
        let knobBlurs = 0;
        knobWrap.blur = () => { knobBlurs++; };
        knobWrap.dispatchEvent({ type: 'dblclick', preventDefault: () => {} });
        assertEqual(knobBlurs, 1, 'Knob blurs after dblclick reset');
        knobWrap.dispatchEvent({ type: 'wheel', deltaY: -10, preventDefault: () => {} });
        assertEqual(knobBlurs, 2, 'Knob blurs after wheel');

        const canvas = knobWrap.querySelector('.knob-canvas');
        const origWinAdd = window.addEventListener;
        const origWinRem = window.removeEventListener;
        const winHandlers = new Map();
        window.addEventListener = (ev, fn) => winHandlers.set(ev, fn);
        window.removeEventListener = (ev) => winHandlers.delete(ev);
        try {
            canvas.dispatchEvent({ type: 'pointerdown', button: 0, clientX: 10, clientY: 10, preventDefault: () => {} });
            const upFn = winHandlers.get('pointerup');
            assert(typeof upFn === 'function', 'Knob registers pointerup listener on drag');
            upFn();
            assertEqual(knobBlurs, 3, 'Knob blurs after pointerup');
        } finally {
            window.addEventListener = origWinAdd;
            window.removeEventListener = origWinRem;
        }

        // Global setupControlFocusCleanup blurs any button on click and select on change
        if (typeof MM2App !== 'undefined' && MM2App.prototype && typeof MM2App.prototype.setupControlFocusCleanup === 'function') {
            const docListeners = [];
            const origDocAdd = document.addEventListener;
            const origBoundFlag = document._mm2FocusCleanupBound;
            document._mm2FocusCleanupBound = false;
            document.addEventListener = (ev, fn, useCapture) => {
                docListeners.push({ ev, fn, useCapture });
            };
            try {
                MM2App.prototype.setupControlFocusCleanup.call({});
                const clickHook = docListeners.find(l => l.ev === 'click' && l.useCapture === true);
                const changeHook = docListeners.find(l => l.ev === 'change' && l.useCapture === true);
                assert(!!clickHook, 'setupControlFocusCleanup registers capture-phase click listener');
                assert(!!changeHook, 'setupControlFocusCleanup registers capture-phase change listener');

                let anyBtnBlurred = false;
                const anyBtn = { tagName: 'BUTTON', blur: () => { anyBtnBlurred = true; } };
                const childInBtn = { tagName: 'SVG', closest: (sel) => (sel === 'button' ? anyBtn : null) };
                clickHook.fn({ target: childInBtn });
                assertEqual(anyBtnBlurred, true, 'Capture click listener blurs ancestor button');

                let anySelectBlurred = false;
                const anySelect = { tagName: 'SELECT', blur: () => { anySelectBlurred = true; } };
                changeHook.fn({ target: anySelect });
                assertEqual(anySelectBlurred, true, 'Capture change listener blurs select element');
            } finally {
                document.addEventListener = origDocAdd;
                document._mm2FocusCleanupBound = origBoundFlag;
            }
        }
    });

    await runSection('\n--- [66] RTZ Toggle Consistency With Phase Reset Tests ---', async () => {
        const prog = new MM2Program();
        const rtzEl = createToggleButton('ENV1_RESET', () => prog, () => {});
        const rtzBtn = rtzEl.querySelector('button.btn-param-toggle');
        const rtzLabel = rtzBtn ? rtzBtn.querySelector('.toggle-label') : null;
        const rtzBadge = rtzBtn ? rtzBtn.querySelector('.toggle-state-badge') : null;

        assert(rtzBtn !== null, 'RTZ renders a btn-param-toggle button');
        assertEqual(rtzLabel && rtzLabel.textContent, 'RTZ', 'RTZ button label is RTZ');
        assert(rtzBadge !== null, 'RTZ button includes toggle-state-badge');
        assertEqual(rtzBadge.textContent, 'OFF', 'RTZ state badge starts as OFF');

        rtzBtn.click();
        assertEqual(prog.getValue('ENV1_RESET'), 1, 'Clicking RTZ sets ENV1_RESET to 1');
        assert(rtzBtn.classList.contains('active'), 'RTZ button gains active class when ON');
        assertEqual(rtzBadge.textContent, 'ON', 'RTZ state badge updates to ON');
    });

    await runSection('\n--- [67] Chord 2-7 Inactive State When Chord Expand Is Off Tests ---', async () => {
        const chordApp = new App();
        chordApp.firmwareVersion = 3;
        const makeSection = (title) => {
            const card = document.createElement('section');
            card.className = 'synth-card';
            const head = document.createElement('div');
            head.className = 'synth-card-header';
            head.textContent = title;
            card.appendChild(head);
            const body = document.createElement('div');
            body.className = 'synth-card-body';
            card.appendChild(body);
            return { card, body };
        };

        const fxChordCol = chordApp._buildEffectsAndChordColumn(
            () => chordApp.activeTimbre,
            (k, v) => chordApp.activeTimbre.setValue(k, v),
            makeSection
        );
        const chordCard = fxChordCol.querySelector('.chord-scaler-card');
        assert(chordCard !== null, 'Chord & Scaler card has .chord-scaler-card class');
        assertEqual(chordCard.querySelector('.chord-degrees-note'), null, 'Chord Engine card omits degree legend text');

        const expandWrap = chordCard.querySelector('[data-param="KBD_CHORD_EXPAND"]');
        const expandBtn = expandWrap ? expandWrap.querySelector('button.btn-param-toggle') : null;
        assert(expandBtn !== null, 'KBD_CHORD_EXPAND toggle button exists');

        const chord1Wrap = chordCard.querySelector('[data-param="CHORD_TYPE1"]');
        const chord1Select = chord1Wrap ? chord1Wrap.querySelector('select') : null;
        assert(chord1Wrap !== null && chord1Select !== null, 'CHORD_TYPE1 control exists');

        // Default KBD_CHORD_EXPAND = 0 (Off): Chord 1 is active, Chord 2-7 are inactive
        assert(!chord1Wrap.classList.contains('is-disabled'), 'CHORD_TYPE1 remains active when Chord Expand is Off');
        assertEqual(!!chord1Select.disabled, false, 'CHORD_TYPE1 select is enabled when Chord Expand is Off');

        for (let d = 2; d <= 7; d++) {
            const wrap = chordCard.querySelector(`[data-param="CHORD_TYPE${d}"]`);
            const sel = wrap ? wrap.querySelector('select') : null;
            assert(wrap !== null && sel !== null, `CHORD_TYPE${d} control exists`);
            assert(wrap.classList.contains('is-disabled'), `CHORD_TYPE${d} has .is-disabled when Chord Expand is Off`);
            assertEqual(wrap.getAttribute('aria-disabled'), 'true', `CHORD_TYPE${d} has aria-disabled=true when Chord Expand is Off`);
            assertEqual(sel.disabled, true, `CHORD_TYPE${d} select is disabled when Chord Expand is Off`);
        }

        // Disabled Chord 2 select ignores keyboard stepping
        const chord2Wrap = chordCard.querySelector('[data-param="CHORD_TYPE2"]');
        const chord2Select = chord2Wrap.querySelector('select');
        chordApp.activeTimbre.setValue('CHORD_TYPE2', 0);
        chord2Select.dispatchEvent({ type: 'keydown', key: 'ArrowDown', preventDefault: () => { } });
        assertEqual(chordApp.activeTimbre.getValue('CHORD_TYPE2'), 0, 'Disabled CHORD_TYPE2 ignores ArrowDown');

        // Clicking Chord Expand ON activates Chord 2-7
        expandBtn.click();
        assertEqual(chordApp.activeTimbre.getValue('KBD_CHORD_EXPAND'), 1, 'Clicking Chord Expand sets KBD_CHORD_EXPAND to 1');
        for (let d = 2; d <= 7; d++) {
            const wrap = chordCard.querySelector(`[data-param="CHORD_TYPE${d}"]`);
            const sel = wrap.querySelector('select');
            assert(!wrap.classList.contains('is-disabled'), `CHORD_TYPE${d} loses .is-disabled when Chord Expand is On`);
            assertEqual(wrap.getAttribute('aria-disabled'), 'false', `CHORD_TYPE${d} has aria-disabled=false when Chord Expand is On`);
            assertEqual(sel.disabled, false, `CHORD_TYPE${d} select is enabled when Chord Expand is On`);
        }

        // Clicking Chord Expand OFF deactivates Chord 2-7 again
        expandBtn.click();
        assertEqual(chordApp.activeTimbre.getValue('KBD_CHORD_EXPAND'), 0, 'Clicking Chord Expand again sets KBD_CHORD_EXPAND to 0');
        for (let d = 2; d <= 7; d++) {
            const wrap = chordCard.querySelector(`[data-param="CHORD_TYPE${d}"]`);
            const sel = wrap.querySelector('select');
            assert(wrap.classList.contains('is-disabled'), `CHORD_TYPE${d} regains .is-disabled when Chord Expand is Off`);
            assertEqual(sel.disabled, true, `CHORD_TYPE${d} select is disabled again when Chord Expand is Off`);
        }

        // Refreshing card updates Chord 2-7 active state from program values
        chordApp.activeTimbre.setValue('KBD_CHORD_EXPAND', 1);
        chordCard.refresh();
        assert(!chord2Wrap.classList.contains('is-disabled'), 'CHORD_TYPE2 becomes active on chordCard.refresh() when KBD_CHORD_EXPAND=1');
        chordApp.activeTimbre.setValue('KBD_CHORD_EXPAND', 0);
        chordCard.refresh();
        assert(chord2Wrap.classList.contains('is-disabled'), 'CHORD_TYPE2 becomes inactive on chordCard.refresh() when KBD_CHORD_EXPAND=0');

        if (globalThis.STYLE_CSS) {
            const cssText = globalThis.STYLE_CSS;
            const mtxMatch = cssText.match(/\.matrix-slot-row\.is-inactive\s*\{[^}]*opacity:\s*([0-9.]+)/);
            const chordMatch = cssText.match(/\.chord-degrees-col\s+\.select-container\.is-disabled\s*\{[^}]*opacity:\s*([0-9.]+)/);
            assert(mtxMatch && chordMatch && mtxMatch[1] === chordMatch[1], 'Disabled Chord controls share opacity dimming with inactive Mod Matrix rows');
        }
    });

    await runSection('\n--- [63] Patch Name Input onchange Updates Name, Sync Status, and Broadcasts Meta ---', async () => {
        const nameApp = new App();
        const broadcasts = [];
        nameApp.tabSync = {
            broadcast: (type, payload) => broadcasts.push({ type, payload })
        };

        const nameInput = document.createElement('input');
        nameInput.id = 'prog-name-input';
        const origGetById = document.getElementById;
        document.getElementById = (id) => (id === 'prog-name-input' ? nameInput : origGetById.call(document, id));
        try {
            nameApp._setupProgramMetaControls();
            nameInput.value = 'SMOKE01';
            nameInput.onchange();

            assertEqual(nameApp.activeTimbre.name, 'SMOKE01', 'Patch name updated on activeTimbre without throwing');
            assertEqual(nameApp.syncStatus, 'modified', 'Patch name edit marks syncStatus as modified');
            assertEqual(broadcasts.length, 1, 'Broadcasts PATCH_META_CHANGE once');
            assertEqual(broadcasts[0].type, 'PATCH_META_CHANGE', 'Broadcast type is PATCH_META_CHANGE');
            assertEqual(broadcasts[0].payload.name, 'SMOKE01', 'Broadcast payload carries updated patch name');
        } finally {
            document.getElementById = origGetById;
        }
    });

    await runSection('\n--- [75] Oscillator 3 Solo/Unsolo & Mixer Level Restoration Tests (Issue #41) ---', async () => {
        const soloApp = new App();
        if (soloApp.tabSync) {
            soloApp.tabSync.destroy();
            soloApp.tabSync = null;
        }
        soloApp.setTimbralMode('bitimbral');
        soloApp.activeTimbre.setValue('MIX_OSC1', 127);
        soloApp.activeTimbre.setValue('MIX_OSC2', 60);
        soloApp.activeTimbre.setValue('MIX_OSC3', 0);
        soloApp.activeTimbre.setValue('MIX_NOISE', 20);

        const oscPanel = soloApp.createOscillatorPanel(() => soloApp.activeTimbre, soloApp.createOnChange());
        const soloMuteGroups = oscPanel.querySelectorAll('.solo-mute-group');
        const osc1SoloBtn = soloMuteGroups[0].querySelector('.btn-solo');
        const osc3SoloBtn = soloMuteGroups[2].querySelector('.btn-solo');
        const osc1MuteBtn = soloMuteGroups[0].querySelector('.btn-mute');

        // 1. Prior solo/unsolo cycle clears savedMixerLevels so subsequent MIX_OSC3 edit is not clobbered
        osc1SoloBtn.click();
        assert(soloApp.savedMixerLevels !== null, 'savedMixerLevels captured on solo');
        osc1SoloBtn.click();
        assertEqual(soloApp.savedMixerLevels, null, 'savedMixerLevels cleared when all solo/mute states return to false');

        soloApp.onParameterChanged('MIX_OSC3', 100);
        osc3SoloBtn.click();
        assertEqual(soloApp.activeTimbre.getValue('MIX_OSC3'), 100, 'Osc 3 keeps its adjusted volume (100) when soloed');
        assertEqual(soloApp.activeTimbre.getValue('MIX_OSC1'), 0, 'Osc 1 muted while Osc 3 is soloed');
        osc3SoloBtn.click();
        assertEqual(soloApp.activeTimbre.getValue('MIX_OSC3'), 100, 'Osc 3 volume (100) restores after unsoloing');
        assertEqual(soloApp.activeTimbre.getValue('MIX_OSC1'), 127, 'Osc 1 volume (127) restores after unsoloing Osc 3');
        assertEqual(soloApp.activeTimbre.getValue('MIX_OSC2'), 60, 'Osc 2 volume (60) restores after unsoloing Osc 3');
        assertEqual(soloApp.activeTimbre.getValue('MIX_NOISE'), 20, 'Noise volume (20) restores after unsoloing Osc 3');
        assertEqual(soloApp.savedMixerLevels, null, 'savedMixerLevels cleared again after unsoloing Osc 3');

        // 2. Manual mixer edit while soloed updates non-suppressed channel but preserves suppressed channel snapshot
        osc3SoloBtn.click();
        soloApp.onParameterChanged('MIX_OSC3', 85);
        soloApp.onParameterChanged('MIX_OSC2', 15); // Suppressed while Osc 3 is soloed
        osc3SoloBtn.click();
        assertEqual(soloApp.activeTimbre.getValue('MIX_OSC3'), 85, 'Unsoloing Osc 3 retains live edit made while soloed');
        assertEqual(soloApp.activeTimbre.getValue('MIX_OSC2'), 60, 'Unsoloing Osc 3 restores pre-solo level for suppressed Osc 2');

        // 3. Manual mixer edit on non-suppressed channel while another channel is muted
        osc1MuteBtn.click();
        soloApp.onParameterChanged('MIX_OSC3', 110);
        osc1MuteBtn.click();
        assertEqual(soloApp.activeTimbre.getValue('MIX_OSC3'), 110, 'Unmuting Osc 1 retains Osc 3 edit made while Osc 1 was muted');
        assertEqual(soloApp.activeTimbre.getValue('MIX_OSC1'), 127, 'Unmuting Osc 1 restores Osc 1 level');

        // 4. Switching Part A -> Part B restores Part A levels and resets solo/mute state
        osc3SoloBtn.click();
        assertEqual(soloApp.activeTimbre.getValue('MIX_OSC1'), 0, 'Part A Osc 1 muted while Osc 3 soloed');
        soloApp.selectPart(1);
        assertEqual(soloApp.activeSlot, 1, 'Switched to Part B');
        assertEqual(soloApp.soloState.osc3, false, 'Part switch resets soloState.osc3');
        assertEqual(soloApp.savedMixerLevels, null, 'Part switch clears savedMixerLevels');
        assertEqual(soloApp.timbreA.getValue('MIX_OSC1'), 127, 'Part switch restores Part A Osc 1 level');
        assertEqual(soloApp.timbreA.getValue('MIX_OSC3'), 110, 'Part switch restores Part A Osc 3 level');

        // 5. Patch replacement / Init / hardware fetch resets solo/mute state without overwriting new patch levels
        soloApp.selectPart(0);
        osc3SoloBtn.click();
        const freshProg = new MM2Program();
        freshProg.setValue('MIX_OSC1', 90);
        freshProg.setValue('MIX_OSC3', 45);
        soloApp.replacePartWithRawData(0, freshProg.rawData, 'Load Test Patch');
        assertEqual(soloApp.soloState.osc3, false, 'Patch load resets soloState.osc3');
        assertEqual(soloApp.muteState.osc1, false, 'Patch load resets muteState.osc1');
        assertEqual(soloApp.savedMixerLevels, null, 'Patch load clears savedMixerLevels');
        assertEqual(soloApp.activeTimbre.getValue('MIX_OSC1'), 90, 'Patch load preserves new patch MIX_OSC1');
        assertEqual(soloApp.activeTimbre.getValue('MIX_OSC3'), 45, 'Patch load preserves new patch MIX_OSC3');
    });

    await runSection('\n--- [76] Keyboard Shortcuts Popup & Key Suppression Tests ---', async () => {
        // 1. Static HTML & CSS assertions
        if (typeof globalThis !== 'undefined' && globalThis.INDEX_HTML) {
            const dialogMatch = globalThis.INDEX_HTML.match(/<dialog id="shortcuts-dialog"[\s\S]*?<\/dialog>/i);
            assert(!!dialogMatch, 'index.html includes #shortcuts-dialog modal');
            if (dialogMatch) {
                const dialogHtml = dialogMatch[0];
                assert(dialogHtml.includes('id="shortcuts-piano-diagram"'), 'Shortcuts popup includes 1-octave #shortcuts-piano-diagram');
                for (const whiteKey of ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K']) {
                    assert(dialogHtml.includes(`data-key="${whiteKey}"`), `Piano diagram labels white key ${whiteKey}`);
                }
                for (const blackKey of ['W', 'E', 'T', 'Y', 'U']) {
                    assert(dialogHtml.includes(`data-key="${blackKey}"`), `Piano diagram labels black key ${blackKey}`);
                }
                assert(dialogHtml.includes('id="shortcuts-row-upper-keys"'), 'Shortcuts popup includes #shortcuts-row-upper-keys');
                assert(dialogHtml.includes('data-white-count="8"'), 'Piano diagram defaults to data-white-count="8"');
                assert(!dialogHtml.includes('shortcuts-note-name'), 'Piano diagram omits confusing note-name labels');
                assert(!dialogHtml.includes('data-note='), 'Piano diagram omits static data-note attributes');
                assert(!dialogHtml.includes('shortcuts-dismiss-hint') && !dialogHtml.includes('to close'), 'Shortcuts dialog omits dismiss-key hint text');
                assert(!dialogHtml.includes('shortcuts-header'), 'Shortcuts dialog omits redundant header ? keycap pill');
                assert(!/\bstyle="/i.test(dialogHtml), 'Shortcuts dialog contains no inline style attributes');
                const strippedEntities = dialogHtml.replace(/&(?:copy|middot|amp|mdash|ndash);/g, '');
                assert(!strippedEntities.includes('&'), 'Shortcuts dialog contains no unescaped ampersands');
                for (const docPage of ['guide.html', 'compare.html', 'faq.html']) {
                    assert(dialogHtml.includes(`href="${docPage}"`), `Shortcuts dialog footer links to ${docPage}`);
                }
            }

            const helpBtnMatch = globalThis.INDEX_HTML.match(/<button[^>]*id="btn-header-help"[\s\S]*?<\/button>/i);
            assert(!!helpBtnMatch, 'index.html includes #btn-header-help icon button');
            if (helpBtnMatch) {
                const helpHtml = helpBtnMatch[0];
                assert(helpHtml.includes('aria-label="Keyboard Shortcuts (?)"'), 'Header help button sets accessible aria-label');
                assert(helpHtml.includes('openShortcutsDialog()'), 'Header help button opens shortcuts dialog');
                assert(helpHtml.includes('<svg') && helpHtml.includes('aria-hidden="true"'), 'Header help button uses decorative SVG icon without text label');
            }

            assert(
                globalThis.INDEX_HTML.includes('id="btn-part-a"') &&
                globalThis.INDEX_HTML.includes('title="Edit Part A • Drag to Memory M1-M4 to store">Part A</button>') &&
                globalThis.INDEX_HTML.includes('title="Edit Part B • Drag to Memory M1-M4 to store">Part B</button>'),
                'index.html Part A/B labels and tooltips omit voice counts and parentheticals'
            );
        }

        // 1c. Part A/B dynamic labels and tooltips omit 6V/12V and parenthetical sections
        {
            const tipApp = new App();
            const mockA = document.createElement('button');
            mockA.id = 'btn-part-a';
            const mockB = document.createElement('button');
            mockB.id = 'btn-part-b';
            document.registerMockElement('btn-part-a', mockA);
            document.registerMockElement('btn-part-b', mockB);
            try {
                tipApp.setTimbralMode('monotimbral');
                assertEqual(mockA.textContent, 'Part A', 'Monotimbral Part A button omits 12V label');
                assertEqual(mockA.title, 'Edit Part A • Drag to Memory M1-M4 to store', 'Monotimbral Part A tooltip omits parenthetical');
                tipApp.setTimbralMode('bitimbral');
                assertEqual(mockA.textContent, 'Part A', 'Bitimbral Part A button omits 6V label');
                assertEqual(mockB.textContent, 'Part B', 'Bitimbral Part B button omits 6V label');
                assertEqual(mockA.title, 'Edit Part A • Drag to Memory M1-M4 to store', 'Bitimbral Part A tooltip omits parenthetical');
                assertEqual(mockB.title, 'Edit Part B • Drag to Memory M1-M4 to store', 'Bitimbral Part B tooltip omits parenthetical');
            } finally {
                document.registerMockElement('btn-part-a', null);
                document.registerMockElement('btn-part-b', null);
            }
        }
        if (typeof require !== 'undefined') {
            const fs = require('fs');
            const path = require('path');
            const cssText = fs.readFileSync(path.join(__dirname, '../../css/style.css'), 'utf8');
            assert(cssText.includes('.shortcuts-dialog'), 'CSS defines .shortcuts-dialog');
            assert(cssText.includes('.shortcuts-piano'), 'CSS defines .shortcuts-piano');
            assert(!cssText.includes('.shortcuts-note-name'), 'CSS removes .shortcuts-note-name');
            assert(cssText.includes('.shortcuts-piano[data-white-count="9"]'), 'CSS supports 9 framing white keys for sharp/flat roots');
            assert(cssText.includes('.shortcuts-piano-black[data-pos="8"]'), 'CSS supports black key positioning up to pos 8');
            const blackCapRule = cssText.match(/\.shortcuts-piano-black\s+\.shortcuts-keycap\s*\{[\s\S]*?\}/);
            assert(!!blackCapRule && blackCapRule[0].includes('#f5f8fc') && blackCapRule[0].includes('#0b0c0f'), 'Black keycap CSS uses high-contrast #f5f8fc background and #0b0c0f ink');
        }

        // 1b. Unit tests for buildShortcutsPianoLayout
        {
            const chromLayout = buildShortcutsPianoLayout({ scaleDegreeMode: false });
            assertEqual(chromLayout.whiteKeys.length, 8, 'Chromatic layout has 8 white keys');
            assertEqual(chromLayout.whiteKeys.map(w => w.key).join(','), 'A,S,D,F,G,H,J,K', 'Chromatic white keys bind A..K');
            assertEqual(chromLayout.blackKeys.length, 5, 'Chromatic layout has 5 black keys');
            assertEqual(chromLayout.blackKeys.map(b => `${b.key}@${b.pos}`).join(','), 'W@1,E@2,T@4,Y@5,U@6', 'Chromatic black keys bind W,E,T,Y,U at pos 1,2,4,5,6');

            assertEqual(chromLayout.activeUpperKeys.join(','), 'W,E,T,Y,U', 'Chromatic layout lists W,E,T,Y,U as active upper keys');

            const dMajProg = new MM2Program();
            dMajProg.setValue('KBD_KEY', 2);   // D
            dMajProg.setValue('KBD_SCALE', 0); // Ionian
            const dMajLayout = buildShortcutsPianoLayout({ scaleDegreeMode: true, program: dMajProg });
            assertEqual(dMajLayout.whiteKeys.length, 8, 'D Ionian layout has 8 white keys');
            assertEqual(dMajLayout.whiteKeys.map(w => w.semitone).join(','), '2,4,5,7,9,11,12,14', 'D Ionian white semitones span D..D');
            assertEqual(dMajLayout.activeUpperKeys.join(','), 'W,E,T,Y,U', 'D Ionian activates W,E,T,Y,U');
            assertEqual(dMajLayout.whiteKeys.find(w => w.semitone === 5).key, 'E', 'D Ionian binds passing E to natural F (5)');
            assertEqual(dMajLayout.whiteKeys.find(w => w.semitone === 12).key, 'U', 'D Ionian binds passing U to natural C (12)');
            assertEqual(dMajLayout.blackKeys.find(b => b.semitone === 3).key, 'W', 'D Ionian binds passing W to D# (3)');
            assertEqual(dMajLayout.blackKeys.find(b => b.semitone === 6).key, 'D', 'D Ionian binds scale degree D to F# (6)');
            assertEqual(dMajLayout.blackKeys.find(b => b.semitone === 6).pos, 3, 'D Ionian F# sits at boundary pos 3');
            assertEqual(dMajLayout.blackKeys.find(b => b.semitone === 8).key, 'T', 'D Ionian binds passing T to G# (8)');
            assertEqual(dMajLayout.blackKeys.find(b => b.semitone === 10).key, 'Y', 'D Ionian binds passing Y to A# (10)');
            assertEqual(dMajLayout.blackKeys.find(b => b.semitone === 13).key, 'J', 'D Ionian binds scale degree J to C# (13)');
            assertEqual(dMajLayout.blackKeys.find(b => b.semitone === 13).pos, 7, 'D Ionian C# sits at boundary pos 7');

            const dMinProg = new MM2Program();
            dMinProg.setValue('KBD_KEY', 2);   // D
            dMinProg.setValue('KBD_SCALE', 5); // Aeolian
            const dMinLayout = buildShortcutsPianoLayout({ scaleDegreeMode: true, program: dMinProg });
            assertEqual(dMinLayout.activeUpperKeys.join(','), 'W,R,T,U,I', 'D Aeolian activates W,R,T,U,I');
            assertEqual(dMinLayout.blackKeys.find(b => b.semitone === 6).key, 'R', 'D Aeolian binds passing R to F# (6)');
            assertEqual(dMinLayout.blackKeys.find(b => b.semitone === 13).key, 'I', 'D Aeolian binds passing I to C# (13)');

            const cSharpProg = new MM2Program();
            cSharpProg.setValue('KBD_KEY', 1);   // C#
            cSharpProg.setValue('KBD_SCALE', 0); // Ionian
            const cSharpLayout = buildShortcutsPianoLayout({ scaleDegreeMode: true, program: cSharpProg });
            assertEqual(cSharpLayout.whiteKeys.length, 9, 'C# Ionian frames root/octave with 9 white keys');
            assertEqual(cSharpLayout.blackKeys.length, 6, 'C# Ionian spans 6 black keys');
            assertEqual(cSharpLayout.blackKeys.find(b => b.pos === 1).key, 'A', 'C# Ionian binds A at pos 1');
            assertEqual(cSharpLayout.blackKeys.find(b => b.pos === 8).key, 'K', 'C# Ionian binds K at pos 8');
            assertEqual(cSharpLayout.whiteKeys.find(w => w.semitone === 2).key, 'W', 'C# Ionian binds passing W to white key D (2)');
            assertEqual(cSharpLayout.whiteKeys.find(w => w.semitone === 0).key, null, 'C# Ionian left framing white key C (0) stays unbound');
            assertEqual(cSharpLayout.whiteKeys.find(w => w.semitone === 14).key, null, 'C# Ionian right framing white key D (14) stays unbound');

            const fSharpMinProg = new MM2Program();
            fSharpMinProg.setValue('KBD_KEY', 6);   // F#
            fSharpMinProg.setValue('KBD_SCALE', 5); // Aeolian
            const fSharpMinLayout = buildShortcutsPianoLayout({ scaleDegreeMode: true, program: fSharpMinProg });
            assertEqual(fSharpMinLayout.whiteKeys.length, 9, 'F# Aeolian frames root/octave with 9 white keys');
            assertEqual(fSharpMinLayout.activeUpperKeys.join(','), 'W,R,T,U,I', 'F# Aeolian activates W,R,T,U,I');
            assertEqual(fSharpMinLayout.blackKeys.find(b => b.pos === 1).key, 'A', 'F# Aeolian binds A at pos 1');
            assertEqual(fSharpMinLayout.blackKeys.find(b => b.pos === 8).key, 'K', 'F# Aeolian binds K at pos 8');

            const aSharpProg = new MM2Program();
            aSharpProg.setValue('KBD_KEY', 10);  // A#
            aSharpProg.setValue('KBD_SCALE', 0); // Ionian
            const aSharpLayout = buildShortcutsPianoLayout({ scaleDegreeMode: true, program: aSharpProg });
            assertEqual(aSharpLayout.whiteKeys.length, 9, 'A# Ionian frames root/octave with 9 white keys');
            assertEqual(aSharpLayout.blackKeys.find(b => b.pos === 1).key, 'A', 'A# Ionian binds A at pos 1');
            assertEqual(aSharpLayout.blackKeys.find(b => b.pos === 8).key, 'K', 'A# Ionian binds K at pos 8');

            const exhaustProg = new MM2Program();
            const isBlackKeyIdx = (semi) => [1, 3, 6, 8, 10].includes(((semi % 12) + 12) % 12);
            for (let k = 0; k < 12; k++) {
                for (let s = 0; s < 21; s++) {
                    exhaustProg.setValue('KBD_KEY', k);
                    exhaustProg.setValue('KBD_SCALE', s);
                    const lo = buildShortcutsPianoLayout({ scaleDegreeMode: true, program: exhaustProg });
                    const expectedWhites = isBlackKeyIdx(k) ? 9 : 8;
                    assertEqual(lo.whiteKeys.length, expectedWhites, `Key ${k} Scale ${s} whiteKeys length is ${expectedWhites}`);
                    assertEqual(lo.whiteKeys[0].key, isBlackKeyIdx(k) ? null : 'A', `Key ${k} Scale ${s} starts with framing white key if root is black`);
                    assertEqual(lo.whiteKeys[lo.whiteKeys.length - 1].key, isBlackKeyIdx(k) ? null : 'K', `Key ${k} Scale ${s} ends with framing white key if octave is black`);

                    const boundEntries = [];
                    lo.whiteKeys.forEach(w => { if (w.key) boundEntries.push({ key: w.key, semitone: w.semitone }); });
                    lo.blackKeys.forEach(b => { if (b.key) boundEntries.push({ key: b.key, semitone: b.semitone }); });
                    const expectedTotalKeys = 8 + lo.activeUpperKeys.length;
                    assertEqual(boundEntries.length, expectedTotalKeys, `Key ${k} Scale ${s} binds 8 degrees plus ${lo.activeUpperKeys.length} upper passing keys`);
                    const semitonesSet = new Set(boundEntries.map(e => e.semitone));
                    assertEqual(semitonesSet.size, boundEntries.length, `Key ${k} Scale ${s} has zero duplicate semitone bindings`);
                    for (const homeKey of ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K']) {
                        assert(boundEntries.some(e => e.key === homeKey), `Key ${k} Scale ${s} binds home key ${homeKey}`);
                    }
                    for (const upperKey of lo.activeUpperKeys) {
                        assert(boundEntries.some(e => e.key === upperKey), `Key ${k} Scale ${s} binds active upper key ${upperKey}`);
                    }

                    for (const entry of boundEntries) {
                        const expectedSemi = resolveQwertyNote(`Key${entry.key}`, 3, { scaleDegreeMode: true, program: exhaustProg }) - 48;
                        assertEqual(entry.semitone, expectedSemi, `Key ${k} Scale ${s} key ${entry.key} matches resolveQwertyNote`);
                    }
                    for (const bk of lo.blackKeys) {
                        const leftWhite = lo.whiteKeys[bk.pos - 1];
                        const rightWhite = lo.whiteKeys[bk.pos];
                        assert(leftWhite && rightWhite && bk.semitone === leftWhite.semitone + 1 && bk.semitone === rightWhite.semitone - 1,
                            `Key ${k} Scale ${s} black key at pos ${bk.pos} sits between framing white keys`);
                    }
                }
            }
        }

        // 2. Runtime '?' open, full key suppression while open, and Esc/Enter/Space dismissal restoration
        const scApp = new App();
        if (scApp.tabSync) {
            scApp.tabSync.destroy();
            scApp.tabSync = null;
        }
        let undoCalls = 0;
        let redoCalls = 0;
        scApp.undo = () => { undoCalls++; };
        scApp.redo = () => { redoCalls++; };

        let panicCalls = 0;
        const scMidi = {
            sentNotes: [],
            sendNote(note, vel, on) { this.sentNotes.push({ note, vel, on }); },
            sendAllNotesOff() { panicCalls++; },
            outPort: null,
            targetChannel: 14
        };
        const scKbd = createKeyboard(scMidi, () => scApp.activeTimbre, () => 12, { scaleDegreeMode: false });
        scKbd.setOctave(3);
        scApp.auditionKeyboard = scKbd;

        const shortcutsDialog = document.createElement('dialog');
        shortcutsDialog.id = 'shortcuts-dialog';
        shortcutsDialog.open = false;
        shortcutsDialog.showModal = () => { shortcutsDialog.open = true; };
        shortcutsDialog.close = () => {
            shortcutsDialog.open = false;
            shortcutsDialog.dispatchEvent(new Event('close'));
        };
        const pianoDiagram = document.createElement('div');
        pianoDiagram.id = 'shortcuts-piano-diagram';
        const pianoModeNote = document.createElement('p');
        pianoModeNote.id = 'shortcuts-piano-mode-note';
        const rowHomeDesc = document.createElement('span');
        rowHomeDesc.id = 'shortcuts-row-home-desc';
        const rowUpperKeys = document.createElement('span');
        rowUpperKeys.id = 'shortcuts-row-upper-keys';
        const rowUpperDesc = document.createElement('span');
        rowUpperDesc.id = 'shortcuts-row-upper-desc';
        const dummyInput = document.createElement('input');
        dummyInput.tagName = 'INPUT';

        const prevActiveElement = document.activeElement;
        document.registerMockElement('shortcuts-dialog', shortcutsDialog);
        document.registerMockElement('shortcuts-piano-diagram', pianoDiagram);
        document.registerMockElement('shortcuts-piano-mode-note', pianoModeNote);
        document.registerMockElement('shortcuts-row-home-desc', rowHomeDesc);
        document.registerMockElement('shortcuts-row-upper-keys', rowUpperKeys);
        document.registerMockElement('shortcuts-row-upper-desc', rowUpperDesc);

        const fireKey = (opts) => {
            if (typeof KeyboardEvent !== 'undefined') {
                const ev = new KeyboardEvent('keydown', { cancelable: true, ...opts });
                window.dispatchEvent(ev);
                return ev;
            }
            let prevented = false;
            const ev = {
                type: 'keydown',
                key: '',
                code: '',
                ctrlKey: false,
                metaKey: false,
                altKey: false,
                shiftKey: false,
                repeat: false,
                ...opts,
                preventDefault: () => { prevented = true; },
                stopPropagation: () => { },
                stopImmediatePropagation: () => { }
            };
            window.dispatchEvent(ev);
            return { defaultPrevented: prevented };
        };
        const fireKeyUp = (opts) => {
            if (typeof KeyboardEvent !== 'undefined') {
                window.dispatchEvent(new KeyboardEvent('keyup', { cancelable: true, ...opts }));
                return;
            }
            window.dispatchEvent({
                type: 'keyup',
                key: '',
                code: '',
                preventDefault: () => { },
                ...opts
            });
        };

        try {
            scApp.setKeyboardScaleDegreeMode(false);
            scApp.setupKeyboardShortcuts();
            assertEqual(scKbd.isQwertyEnabled(), true, 'QWERTY keyboard starts enabled');
            assertEqual(scApp.isShortcutsDialogOpen(), false, 'Shortcuts dialog starts closed');

            // Holding an unlatched note when pressing '?' must release it without a stuck note
            fireKey({ code: 'KeyA', key: 'a' });
            assertEqual(scKbd.getActiveNotes().join(','), '48', 'KeyA starts holding note 48 before ?');

            fireKey({ key: '?', code: 'Slash', shiftKey: true });
            assertEqual(scApp.isShortcutsDialogOpen(), true, 'Pressing ? opens shortcuts dialog');
            assertEqual(shortcutsDialog.open, true, '#shortcuts-dialog is open');
            assertEqual(scKbd.isQwertyEnabled(), false, 'QWERTY keyboard listeners are unbound while popup is open');
            assertEqual(scKbd.getActiveNotes().length, 0, 'Opening shortcuts dialog releases held unlatched note');
            assertEqual(pianoDiagram.getAttribute('data-white-count'), '8', 'Chromatic popup sets data-white-count="8"');
            assertEqual(pianoDiagram.querySelectorAll('.shortcuts-piano-white').length, 8, 'Chromatic popup renders 8 white keys');
            assertEqual(pianoDiagram.querySelectorAll('.shortcuts-piano-black').length, 5, 'Chromatic popup renders 5 black keys');
            assertEqual(pianoDiagram.querySelectorAll('.shortcuts-keycap').length, 13, 'Chromatic popup renders 13 keycaps');
            assertEqual(pianoDiagram.querySelectorAll('.shortcuts-note-name').length, 0, 'Chromatic popup renders 0 note-name spans');
            assertEqual(rowHomeDesc.textContent, 'Play notes (white keys)', 'Chromatic popup home-row description says white keys');
            assertEqual(rowUpperDesc.textContent, 'Play sharps and flats', 'Chromatic popup upper-row description says sharps and flats');

            // While popup is open, piano keys, octave keys, Latch, Undo/Redo, and ? must all be unbound
            scMidi.sentNotes = [];
            const latchBtn = scKbd.querySelector('#kbd-latch');
            assert(!latchBtn.classList.contains('active'), 'Latch starts off before popup checks');
            fireKey({ code: 'KeyA', key: 'a' });
            fireKeyUp({ code: 'KeyA', key: 'a' });
            fireKey({ code: 'KeyW', key: 'w' });
            fireKeyUp({ code: 'KeyW', key: 'w' });
            fireKey({ code: 'KeyR', key: 'r' });
            fireKeyUp({ code: 'KeyR', key: 'r' });
            fireKey({ code: 'KeyI', key: 'i' });
            fireKeyUp({ code: 'KeyI', key: 'i' });
            fireKey({ code: 'KeyZ', key: 'z' });
            fireKey({ code: 'KeyX', key: 'x' });
            fireKey({ code: 'KeyL', key: 'l' });
            fireKey({ key: 'z', code: 'KeyZ', ctrlKey: true });
            fireKey({ key: 'y', code: 'KeyY', ctrlKey: true });
            fireKey({ key: '?', code: 'Slash', shiftKey: true });
            assertEqual(scMidi.sentNotes.length, 0, 'Piano keys send no MIDI notes while popup is open');
            assertEqual(scKbd.getCurrentOctave(), 3, 'Z/X do not change octave while popup is open');
            assert(!latchBtn.classList.contains('active'), 'L key does not toggle Latch while popup is open');
            assertEqual(undoCalls, 0, 'Ctrl+Z does not trigger Undo while popup is open');
            assertEqual(redoCalls, 0, 'Ctrl+Y does not trigger Redo while popup is open');

            // Dismiss via Esc -> closes popup without triggering Panic, and restores bindings
            fireKey({ key: 'Escape', code: 'Escape' });
            assertEqual(scApp.isShortcutsDialogOpen(), false, 'Escape dismisses shortcuts dialog');
            assertEqual(shortcutsDialog.open, false, '#shortcuts-dialog closed after Escape');
            assertEqual(panicCalls, 0, 'Escape dismiss does not trigger MIDI Panic');
            assertEqual(scKbd.isQwertyEnabled(), true, 'QWERTY keyboard rebinds after Escape dismiss');

            // Verify restored bindings work
            scMidi.sentNotes = [];
            fireKey({ code: 'KeyA', key: 'a' });
            assertEqual(scMidi.sentNotes[0].note, 48, 'Restored KeyA plays note 48');
            fireKeyUp({ code: 'KeyA', key: 'a' });
            fireKey({ code: 'KeyZ', key: 'z' });
            assertEqual(scKbd.getCurrentOctave(), 2, 'Restored KeyZ decrements octave to 2');
            fireKey({ code: 'KeyX', key: 'x' });
            assertEqual(scKbd.getCurrentOctave(), 3, 'Restored KeyX increments octave back to 3');
            fireKey({ key: 'z', code: 'KeyZ', ctrlKey: true });
            assertEqual(undoCalls, 1, 'Restored Ctrl+Z triggers Undo');

            // Dismiss via Enter
            fireKey({ key: '?', code: 'Slash', shiftKey: true });
            assertEqual(scApp.isShortcutsDialogOpen(), true, 'Shortcuts dialog re-opens for Enter test');
            fireKey({ key: 'Enter', code: 'Enter' });
            assertEqual(scApp.isShortcutsDialogOpen(), false, 'Enter dismisses shortcuts dialog');
            assertEqual(shortcutsDialog.open, false, '#shortcuts-dialog closed after Enter');
            assertEqual(scKbd.isQwertyEnabled(), true, 'QWERTY keyboard rebinds after Enter dismiss');

            // Latched notes stay held across popup open, and Space dismiss closes popup without toggling Latch
            fireKey({ code: 'KeyL', key: 'l' });
            assert(latchBtn.classList.contains('active'), 'KeyL activates Latch before Spacebar dismiss test');
            fireKey({ code: 'KeyA', key: 'a' });
            fireKeyUp({ code: 'KeyA', key: 'a' });
            assertEqual(scKbd.getActiveNotes().join(','), '48', 'Note 48 stays latched');

            fireKey({ key: '?', code: 'Slash', shiftKey: true });
            assertEqual(scApp.isShortcutsDialogOpen(), true, 'Shortcuts dialog opens for Spacebar dismiss test');
            assertEqual(scKbd.getActiveNotes().join(','), '48', 'Latched note 48 remains sounding while popup opens');
            fireKey({ key: ' ', code: 'Space' });
            assertEqual(scApp.isShortcutsDialogOpen(), false, 'Spacebar dismisses shortcuts dialog');
            assertEqual(shortcutsDialog.open, false, '#shortcuts-dialog closed after Spacebar');
            assert(latchBtn.classList.contains('active'), 'Spacebar dismiss does not double-toggle Latch off');
            assertEqual(scKbd.isQwertyEnabled(), true, 'QWERTY keyboard rebinds after Spacebar dismiss');

            // Next Spacebar press toggles Latch off via restored binding
            fireKey({ key: ' ', code: 'Space' });
            assert(!latchBtn.classList.contains('active'), 'Subsequent Spacebar toggles Latch off after popup closes');
            fireKey({ key: '!', code: 'Digit1', shiftKey: true });
            assertEqual(panicCalls, 1, 'Restored ! triggers MIDI Panic normally');

            // Scale-degree mode updates #shortcuts-piano-diagram and #shortcuts-piano-mode-note
            scApp.activeTimbre.setValue('KBD_KEY', 2);   // D
            scApp.activeTimbre.setValue('KBD_SCALE', 1); // Dorian
            scApp.setKeyboardScaleDegreeMode(true);
            fireKey({ key: '?', code: 'Slash', shiftKey: true });
            assert(pianoDiagram.classList.contains('scale-mode'), 'Piano diagram applies .scale-mode class when enabled');
            assertEqual(pianoDiagram.getAttribute('data-white-count'), '8', 'D Dorian diagram uses 8 white keys');
            assertEqual(pianoDiagram.querySelectorAll('.shortcuts-piano-white').length, 8, 'D Dorian diagram renders 8 white keys');
            assertEqual(pianoDiagram.querySelectorAll('.shortcuts-piano-black').length, 5, 'D Dorian diagram renders 5 black keys');
            assertEqual(pianoDiagram.querySelectorAll('.shortcuts-keycap').length, 13, 'D Dorian diagram renders all 13 chromatic/scale keycaps');
            assertEqual(pianoDiagram.querySelectorAll('.shortcuts-note-name').length, 0, 'D Dorian diagram renders 0 note-name spans');
            assert(pianoModeNote.textContent.includes('D Dorian') && pianoModeNote.textContent.includes('W, R, T, Y, I'), 'Piano mode note displays active Key, Scale, and dynamic upper passing keys');
            assertEqual(rowUpperKeys.querySelectorAll('.shortcut-kbd').map(el => el.textContent).join(','), 'W,I', 'Scale-degree mode updates #shortcuts-row-upper-keys to W–I range');
            assert(rowUpperKeys.innerHTML.includes('–<kbd'), 'Scale-degree mode separates W and I with an en-dash');
            assertEqual(rowHomeDesc.textContent, 'Play scale degrees', 'Scale-degree mode updates home-row description to Play scale degrees');
            assertEqual(rowUpperDesc.textContent, 'Play chromatic notes', 'Scale-degree mode updates upper-row description to Play chromatic notes');
            fireKey({ key: 'Escape', code: 'Escape' });

            // Sharp/flat root (F# Ionian) renders framing white keys on both sides (9 white keys, 6 black keys)
            scApp.activeTimbre.setValue('KBD_KEY', 6);   // F#
            scApp.activeTimbre.setValue('KBD_SCALE', 0); // Ionian
            fireKey({ key: '?', code: 'Slash', shiftKey: true });
            assertEqual(pianoDiagram.getAttribute('data-white-count'), '9', 'F# Ionian diagram sets data-white-count="9"');
            const fSharpWhites = pianoDiagram.querySelectorAll('.shortcuts-piano-white');
            const fSharpBlacks = pianoDiagram.querySelectorAll('.shortcuts-piano-black');
            assertEqual(fSharpWhites.length, 9, 'F# Ionian diagram renders 9 framing white keys');
            assertEqual(fSharpWhites[0].querySelector('.shortcuts-keycap'), null, 'F# Ionian left framing white key is unbound');
            assertEqual(fSharpWhites[fSharpWhites.length - 1].querySelector('.shortcuts-keycap'), null, 'F# Ionian right framing white key is unbound');
            assertEqual(fSharpWhites[1].getAttribute('data-key'), 'W', 'F# Ionian maps passing W to white key G (7)');
            assertEqual(fSharpWhites[2].getAttribute('data-key'), 'E', 'F# Ionian maps passing E to white key A (9)');
            assertEqual(fSharpWhites[4].getAttribute('data-key'), 'T', 'F# Ionian maps passing T to white key C (12)');
            assertEqual(fSharpWhites[5].getAttribute('data-key'), 'Y', 'F# Ionian maps passing Y to white key D (14)');
            assertEqual(fSharpWhites[6].getAttribute('data-key'), 'U', 'F# Ionian maps passing U to white key E (16)');
            assertEqual(fSharpBlacks.length, 6, 'F# Ionian diagram renders 6 black keys');
            assertEqual(fSharpBlacks.find(b => b.getAttribute('data-pos') === '1').getAttribute('data-key'), 'A', 'F# Ionian binds A at black pos 1');
            assertEqual(fSharpBlacks.find(b => b.getAttribute('data-pos') === '8').getAttribute('data-key'), 'K', 'F# Ionian binds K at black pos 8');
            assertEqual(pianoDiagram.querySelectorAll('.shortcuts-keycap').length, 13, 'F# Ionian diagram renders all 13 degree and passing keycaps');
            assertEqual(pianoDiagram.querySelectorAll('.shortcuts-note-name').length, 0, 'F# Ionian diagram renders 0 note-name spans');
            assertEqual(rowUpperKeys.querySelectorAll('.shortcut-kbd').map(el => el.textContent).join(','), 'W,I', 'F# Ionian keeps #shortcuts-row-upper-keys as W–I range in scale-degree mode');
            fireKey({ key: 'Escape', code: 'Escape' });

            scApp.setKeyboardScaleDegreeMode(false);
            if (typeof window.localStorage.removeItem === 'function') {
                window.localStorage.removeItem('mm2_kbd_scale_degree');
            } else {
                window.localStorage.setItem('mm2_kbd_scale_degree', 'true');
            }

            // Typing '?' inside an INPUT must not open the popup
            document.activeElement = dummyInput;
            fireKey({ key: '?', code: 'Slash', shiftKey: true });
            assertEqual(scApp.isShortcutsDialogOpen(), false, 'Pressing ? inside INPUT does not open shortcuts dialog');
        } finally {
            scApp.closeShortcutsDialog();
            scApp._setGlobalShortcutsEnabled(false);
            scKbd.destroy();
            document.activeElement = prevActiveElement;
            document.registerMockElement('shortcuts-dialog', null);
            document.registerMockElement('shortcuts-piano-diagram', null);
            document.registerMockElement('shortcuts-piano-mode-note', null);
            document.registerMockElement('shortcuts-row-home-desc', null);
            document.registerMockElement('shortcuts-row-upper-keys', null);
            document.registerMockElement('shortcuts-row-upper-desc', null);
        }
    });

    await runSection('\n--- [57] Oscillator Waveform Visualizer and Dynamic Option Labels ---', async () => {
        // 1. VA and FM waveform generation
        const sineEval = evaluateOscWaveform(1, 0, 0, null);
        assertEqual(sineEval.mode, 'va', 'OSC1 algo 0 evaluates as VA');
        assertEqual(sineEval.samples.length, 256, 'VA waveform returns 256 samples');
        assert(Math.abs(sineEval.samples[0]) < 1e-4, 'Sine starts at 0');

        const fmEval = evaluateOscWaveform(1, 12, 96, null);
        assertEqual(fmEval.mode, 'fm', 'OSC1 algo 12 evaluates as FM');
        assertEqual(fmEval.label, 'fmSi', 'FM sine label is fmSi');

        // 2. Hardware wavetable metadata and live slot names
        const lib = new WavetableLibrary();
        const hwEval = evaluateOscWaveform(2, 12, 64, lib);
        assertEqual(hwEval.mode, 'wavetable-hw', 'OSC2 WT01 reports wavetable-hw');
        assertEqual(hwEval.wtSlot, 0, 'WT01 reports slot 0');
        assert(hwEval.sliceInfo.text.includes('/ 33'), 'WT01 shows slice readout out of 33');

        // 3. Live hardware names reflected in evaluator label
        const hwNames = [...FACTORY_WAVETABLE_NAMES];
        hwNames[0] = 'LiveHWWT';
        lib.setHardwareNames(hwNames);
        const liveEval = evaluateOscWaveform(2, 12, 0, lib);
        assertEqual(liveEval.mode, 'wavetable-hw', 'Live hardware WT01 remains wavetable-hw mode');
        assertEqual(liveEval.label, 'WT01 · LiveHWWT', 'Evaluator reflects live hardware slot name');

        // 4. Visualizer DOM component shows hardware wavetable note without Link WAV button
        const prog = new MM2Program();
        prog.setValue('OSC2_ALGO', 13); // WT02
        prog.setValue('OSC2_SHAPE', 64);
        const viz = createOscWaveformVisualizer(2, prog, () => {}, {
            getWavetableLibrary: () => lib
        });
        assert(viz.classList.contains('is-wavetable'), 'Visualizer marks wavetable mode');
        assertEqual(viz.querySelector('.osc-viz-link-btn'), null, 'Visualizer does not render Link WAV button');
        const hwNote = viz.querySelector('.osc-viz-hw-note');
        assert(!!hwNote && hwNote.style.display === 'flex', 'Visualizer displays Hardware wavetable note');

        // Switch to VA Sawtooth and refresh
        prog.setValue('OSC2_ALGO', 6);
        viz.refresh();
        assert(!viz.classList.contains('is-wavetable'), 'Visualizer clears wavetable class for VA algo');
        assertEqual(hwNote.style.display, 'none', 'Visualizer hides Hardware wavetable note for VA algo');
        const sliceBadge = viz.querySelector('.osc-viz-slice');
        assert(!!sliceBadge && sliceBadge.textContent === '' && sliceBadge.style.display === 'none', 'Visualizer hides redundant Shp readout for VA algo');
        const stroke = viz.querySelector('.osc-viz-stroke') ||
            (viz.children[0] && viz.children[0].children && viz.children[0].children.find(p => p.getAttribute && p.getAttribute('class') === 'osc-viz-stroke'));
        assert(stroke && stroke.getAttribute('d').startsWith('M '), 'Visualizer renders waveform SVG path');

        // 5. Dynamic select option label updates
        const algoSel = createSelect('OSC2_ALGO', prog, () => {});
        const customLabels = lib.getOscAlgoLabels();
        customLabels[12] = 'WT01 · LiveHWName';
        algoSel.updateOptionLabels(customLabels);
        const selEl = algoSel.querySelector('select');
        const opts = selEl.options || selEl.children;
        assertEqual(opts[12].textContent, 'WT01 · LiveHWName', 'updateOptionLabels updates OSC2_ALGO text');

        // 6. Oscillator 2/3 grouped Wavetable submenu picker (no WT01..WT48 at top level)
        prog.setValue('OSC2_ALGO', 6); // Sawtooth
        const picker = createOscAlgoSelect('OSC2_ALGO', prog, (k, v) => {
            prog.setValue(k, v);
        });
        const triggerBtn = picker.querySelector('.osc-algo-trigger');
        const triggerText = picker.querySelector('.osc-algo-trigger-text');
        const menuEl = picker.querySelector('.osc-algo-menu');
        const wtTrigger = picker.querySelector('.osc-algo-wt-trigger');
        const submenuEl = picker.querySelector('.osc-algo-submenu');
        const submenuCount = picker.querySelector('.osc-algo-submenu-count');
        const topLevelItems = menuEl.children.filter(ch => ch.classList && ch.classList.contains('osc-algo-item'));
        assertEqual(topLevelItems.length, 12, 'Top-level menu contains 12 VA algorithm items');
        assertEqual(topLevelItems.filter(ch => /^WT\d\d/.test(ch.textContent)).length, 0, 'Top-level menu has no direct WT01..WT48 choices');
        const wtTriggerLabel = wtTrigger && wtTrigger.querySelector('.osc-algo-wt-trigger-label');
        assert(!!wtTrigger && !!wtTriggerLabel && wtTriggerLabel.textContent.includes('Wavetable'), 'Menu includes Wavetable submenu trigger');

        // Open menu and Wavetable submenu
        triggerBtn.click();
        assert(menuEl.classList.contains('open'), 'Clicking trigger opens osc algo menu');
        wtTrigger.click();
        assert(submenuEl.classList.contains('open'), 'Clicking Wavetable opens submenu');

        // Select WT01 (12) and WT24 (35)
        const wtOpts = picker.querySelectorAll('.osc-algo-wt-option');
        assertEqual(wtOpts.length, 48, 'Wavetable submenu lists 48 wavetable slots');
        wtOpts[0].click();
        assertEqual(prog.getValue('OSC2_ALGO'), 12, 'Clicking WT01 commits OSC2_ALGO = 12');
        assert(triggerText.textContent.includes('WT01'), 'Trigger text displays WT01 after selection');
        assert(wtTrigger.classList.contains('is-selected'), 'Wavetable trigger highlighted when WT active');
        assert(wtOpts[0].classList.contains('is-selected'), 'Selected WT01 option marked .is-selected');
        assert(!menuEl.classList.contains('open'), 'Menu closes after selecting wavetable');

        triggerBtn.click();
        wtTrigger.click();
        wtOpts[23].click();
        assertEqual(prog.getValue('OSC2_ALGO'), 35, 'Clicking WT24 commits OSC2_ALGO = 35');
        assert(triggerText.textContent.includes('WT24'), 'Trigger text displays WT24 after selection');

        // Dynamic label updates propagate to submenu and active trigger
        const liveLabels = lib.getOscAlgoLabels();
        liveLabels[35] = 'WT24 · CustomWave';
        picker.updateOptionLabels(liveLabels);
        const wt24Name = wtOpts[23].querySelector('.osc-algo-wt-name');
        assertEqual(wt24Name.textContent, 'CustomWave', 'updateOptionLabels strips WT code prefix in submenu name');
        assertEqual(triggerText.textContent, 'WT24 · CustomWave', 'updateOptionLabels refreshes active trigger label');

        // All 48 wavetables remain enabled by default (forward-only v3.1+ UI)
        assertEqual(submenuCount.textContent, '48', 'Submenu count displays 48 wavetables');
        assertEqual(wtOpts[8].disabled, undefined, 'WT09 is enabled by default');
        assertEqual(wtOpts[47].disabled, undefined, 'WT48 is enabled by default');

        // 7. Oscillator 1 shares the same menu picker styling (12 VA + 4 FM, no submenu)
        prog.setValue('OSC1_ALGO', 6);
        const osc1Picker = createOscAlgoSelect('OSC1_ALGO', prog, (k, v) => {
            prog.setValue(k, v);
        });
        const osc1Trigger = osc1Picker.querySelector('.osc-algo-trigger');
        const osc1TriggerText = osc1Picker.querySelector('.osc-algo-trigger-text');
        const osc1Menu = osc1Picker.querySelector('.osc-algo-menu');
        const osc1Items = osc1Menu.children.filter(ch => ch.classList && ch.classList.contains('osc-algo-item'));
        assert(!!osc1Trigger && !!osc1Menu, 'OSC1_ALGO renders shared custom trigger and menu');
        assertEqual(osc1Picker.querySelector('.osc-algo-submenu'), null, 'OSC1_ALGO has no wavetable submenu');
        assertEqual(osc1Items.length, 16, 'OSC1_ALGO menu contains 12 VA + 4 FM items');
        osc1Trigger.click();
        assert(osc1Menu.classList.contains('open'), 'Clicking OSC1_ALGO trigger opens menu');
        const fmSineItem = osc1Items.find(ch => ch.getAttribute('data-algo-value') === '12');
        fmSineItem.click();
        assertEqual(prog.getValue('OSC1_ALGO'), 12, 'Clicking FM Sine commits OSC1_ALGO = 12');
        assertEqual(osc1TriggerText.textContent, 'FM Sine', 'OSC1_ALGO trigger text displays FM Sine');
        assert(osc1Trigger.classList.contains('is-fm'), 'OSC1_ALGO trigger marked .is-fm when FM active');
        assert(!osc1Menu.classList.contains('open'), 'OSC1_ALGO menu closes after selection');

        // Oscillator panel renders .osc-algo-picker across all three oscillators
        const unifiedApp = new App();
        const unifiedOscPanel = new EditorPanelBuilder(unifiedApp).createOscillatorPanel(unifiedApp.activeTimbre, () => {});
        for (let n = 1; n <= 3; n++) {
            const ctrl = unifiedOscPanel.querySelector(`[data-param="OSC${n}_ALGO"]`);
            assert(!!ctrl && ctrl.classList.contains('osc-algo-picker'), `OSC${n}_ALGO uses unified .osc-algo-picker`);
        }
    });

    await runSection('\n--- [79] Global Patch Randomize & Mutate Tests ---', async () => {
        if (typeof globalThis !== 'undefined' && globalThis.INDEX_HTML) {
            assert(globalThis.INDEX_HTML.includes('id="btn-prog-randomize"'), 'index.html renders #btn-prog-randomize button');
            assert(globalThis.INDEX_HTML.includes('id="btn-prog-mutate"'), 'index.html renders #btn-prog-mutate button');
        }

        const randApp = new App();
        if (randApp.tabSync) {
            randApp.tabSync.destroy();
            randApp.tabSync = null;
        }
        randApp.activeTimbre.name = 'KeepMe';
        randApp.activeTimbre.setValue('LAY_MASTER_VOLUME', 72);
        randApp.activeTimbre.setValue('VCE_PBRANGE_DOWN', 54);
        randApp.activeTimbre.setValue('VCE_PBRANGE_UP', 7);
        randApp.activeTimbre.setValue('FILTER_FREQ', 150);

        // Constrained randomize preserves master volume, pitch bend, name, and keeps patch playable
        randApp.randomizeActivePart(() => 0.4);
        assertEqual(randApp.activeTimbre.name, 'KeepMe', 'Global Randomize preserves patch name');
        assertEqual(randApp.activeTimbre.getValue('LAY_MASTER_VOLUME'), 72, 'Global Randomize preserves LAY_MASTER_VOLUME');
        assertEqual(randApp.activeTimbre.getValue('OSC1_TUNE'), 64, 'Global Randomize keeps OSC1_TUNE centered at 0');
        assert(randApp.activeTimbre.getValue('MIX_OSC1') >= 72, 'Global Randomize guarantees audible MIX_OSC1');
        assert(randApp.activeTimbre.getValue('FILTER_FREQ') >= 48, 'Global Randomize keeps filter above minimum threshold');
        assertEqual(randApp.undoStack.length, 1, 'Global Randomize pushes single atomic undo step');

        // Mutate applies bounded ±15% changes on continuous parameters and preserves volume/tuning
        const beforeMutate = randApp.activeTimbre.clone();
        randApp.mutateActivePart(0.15, () => 0.85);
        assertEqual(randApp.activeTimbre.getValue('LAY_MASTER_VOLUME'), 72, 'Mutate preserves LAY_MASTER_VOLUME');
        assertEqual(randApp.activeTimbre.getValue('VCE_PBRANGE_DOWN'), 54, 'Mutate preserves VCE_PBRANGE_DOWN');
        assertEqual(randApp.activeTimbre.getValue('VCE_PBRANGE_UP'), 7, 'Mutate preserves VCE_PBRANGE_UP');
        assertEqual(randApp.activeTimbre.getValue('OSC1_TUNE'), 64, 'Mutate preserves coarse OSC1_TUNE');
        const freqDelta = Math.abs(randApp.activeTimbre.getValue('FILTER_FREQ') - beforeMutate.getValue('FILTER_FREQ'));
        assert(freqDelta <= Math.round(255 * 0.15) + 1, `Mutate bounds FILTER_FREQ change within 15% (delta=${freqDelta})`);
        assertEqual(randApp.undoStack.length, 2, 'Mutate pushes single atomic undo step');

        randApp.undo();
        assertEqual(randApp.activeTimbre.getValue('FILTER_FREQ'), beforeMutate.getValue('FILTER_FREQ'), 'Undo reverses Mutate completely');
        randApp.undo();
        assertEqual(randApp.activeTimbre.getValue('FILTER_FREQ'), 150, 'Undo reverses Randomize completely');
    });

    await runSection('\n--- [81] Modulation Matrix Inactive Row Dimming Tests ---', async () => {
        const mtxApp = new App();
        if (mtxApp.tabSync) {
            mtxApp.tabSync.destroy();
            mtxApp.tabSync = null;
        }
        const mtxCard = mtxApp.panelBuilder._buildMatrixCard(() => mtxApp.activeTimbre, mtxApp.createOnChange());
        const rows = mtxCard.querySelectorAll('.matrix-slot-row');
        assertEqual(rows.length, 12, 'Matrix renders 12 slot rows');

        // Default Init patch: Slot 1 has LFO1*Wheel -> Pitch (+8), Slots 2..12 are Off -> Off (0)
        assert(!rows[0].classList.contains('is-inactive'), 'Active Slot 1 is not dimmed');
        assert(rows[1].classList.contains('is-inactive'), 'Empty Slot 2 is dimmed with .is-inactive');

        // Zeroing Slot 1 amount marks it inactive; setting non-zero marks it active
        const amt1 = rows[0].querySelector('[data-param="MTX1_AMT"]');
        const amtInput1 = amt1.querySelector('input[type="range"]');
        amtInput1.value = '128';
        amtInput1.dispatchEvent({ type: 'input' });
        assert(rows[0].classList.contains('is-inactive'), 'Zeroing Slot 1 amount dims the row');

        amtInput1.value = '160';
        amtInput1.dispatchEvent({ type: 'input' });
        assert(!rows[0].classList.contains('is-inactive'), 'Restoring non-zero amount un-dims Slot 1');

        // Setting Src -> Off dims row; restoring Src un-dims row
        const srcSel1 = rows[0].querySelector('.mtx-select-src').querySelector('select');
        srcSel1.value = '0';
        srcSel1.dispatchEvent({ type: 'change' });
        assert(rows[0].classList.contains('is-inactive'), 'Setting Slot 1 source to Off dims row');

        // Grouped <optgroup> categories in source and destination dropdowns
        const srcGroups = srcSel1.children.filter(c => c.tagName === 'OPTGROUP');
        assertEqual(srcGroups.map(g => g.label).join(','), 'Controllers,Random,Envelopes,LFOs,Arpeggiator,Math', 'Source select groups options into 6 optgroups');
        assertEqual(String(srcSel1.children[0].value), '0', 'Source select keeps Off ungrouped at top');

        const dstSel1 = rows[0].querySelector('.mtx-select-dst').querySelector('select');
        const dstGroups = dstSel1.children.filter(c => c.tagName === 'OPTGROUP');
        assertEqual(dstGroups.map(g => g.label).join(','), 'Oscillators,Filter,Voice,Envelopes,LFOs,Effects and Arp', 'Destination select groups options into 6 optgroups');
        assertEqual(String(dstSel1.children[0].value), '0', 'Destination select keeps Off ungrouped at top');
    });

    await runSection('[82] Modulation Matrix Per-Slot Bypass Tests', async () => {
        const mtxApp = new App();
        mtxApp.synthTimbralMode = 'bitimbral';
        const sent = [];
        mtxApp.midi.liveSync = true;
        mtxApp.midi.sendParameter = (k, v) => sent.push([k, v]);

        const origAmt = mtxApp.activeTimbre.getValue('MTX1_AMT');
        assert(origAmt !== 128, 'Init Slot 1 starts with non-zero modulation amount');

        const mtxCard = mtxApp.panelBuilder._buildMatrixCard(() => mtxApp.activeTimbre, mtxApp.createOnChange());
        const rows = mtxCard.querySelectorAll('.matrix-slot-row');
        const row1 = rows[0];
        const bypassBtn1 = row1.querySelector('.btn-mtx-bypass');
        assert(bypassBtn1 !== null, 'Matrix slot renders Bypass B button');
        assertEqual(bypassBtn1.textContent, 'B', 'Bypass button displays B');
        assertEqual(bypassBtn1.getAttribute('aria-pressed'), 'false', 'Bypass button defaults aria-pressed=false');

        const origQSA = document.querySelectorAll;
        document.querySelectorAll = (sel) => {
            if (sel === '.editor-grid .matrix-slot-row') return mtxCard.querySelectorAll('.matrix-slot-row');
            if (sel === '.editor-grid [data-param^="MTX"]') {
                return mtxCard.querySelectorAll('[data-param]').filter(el => /^MTX/.test(el.getAttribute('data-param') || ''));
            }
            const exact = sel.match(/\[data-param="([^"]+)"\]/);
            if (exact) {
                return mtxCard.querySelectorAll('[data-param]').filter(el => el.getAttribute('data-param') === exact[1]);
            }
            return [];
        };

        try {
            // Bypass Slot 1
            bypassBtn1.onclick();
            assert(mtxApp.isMatrixSlotBypassed(1), 'Slot 1 is marked bypassed');
            assertEqual(mtxApp.activeTimbre.getValue('MTX1_AMT'), 128, 'Bypass sets MTX1_AMT to 128 (0)');
            assertEqual(mtxApp.undoStack.length, 0, 'Bypass toggle does not pollute Undo stack');
            assert(row1.classList.contains('is-bypassed'), 'Bypass adds .is-bypassed to row');
            assert(row1.classList.contains('is-inactive'), 'Bypass dims row with .is-inactive');
            assert(bypassBtn1.classList.contains('active'), 'Bypass button gets .active');
            assertEqual(bypassBtn1.getAttribute('aria-pressed'), 'true', 'Bypass button updates aria-pressed=true');
            assertEqual(sent[sent.length - 1][0], 'MTX1_AMT', 'LiveSync transmits MTX1_AMT on bypass');
            assertEqual(sent[sent.length - 1][1], 128, 'LiveSync transmits 128 on bypass');

            // Un-bypass Slot 1
            bypassBtn1.onclick();
            assert(!mtxApp.isMatrixSlotBypassed(1), 'Second click un-bypasses Slot 1');
            assertEqual(mtxApp.activeTimbre.getValue('MTX1_AMT'), origAmt, 'Un-bypass restores original MTX1_AMT');
            assert(!row1.classList.contains('is-bypassed'), 'Un-bypass removes .is-bypassed');
            assert(!row1.classList.contains('is-inactive'), 'Un-bypass restores active row styling');
            assertEqual(bypassBtn1.getAttribute('aria-pressed'), 'false', 'Un-bypass updates aria-pressed=false');
            assertEqual(sent[sent.length - 1][1], origAmt, 'LiveSync transmits restored amount on un-bypass');

            // Manual slider edit while bypassed clears bypass cleanly
            bypassBtn1.onclick();
            mtxApp.onParameterChanged('MTX1_AMT', 170, { prevVal: 128, isFinal: true });
            assert(!mtxApp.isMatrixSlotBypassed(1), 'Manual MTX1_AMT edit clears bypass state');
            assertEqual(mtxApp.activeTimbre.getValue('MTX1_AMT'), 170, 'Manual MTX1_AMT edit preserves new amount');

            // Part switch restores any bypassed slots on outgoing Part
            mtxApp.toggleMatrixSlotBypass(1);
            assertEqual(mtxApp.timbreA.getValue('MTX1_AMT'), 128, 'Part A Slot 1 bypassed before part switch');
            mtxApp.selectPart(1);
            assertEqual(mtxApp.activeSlot, 1, 'Switched to Part B');
            assertEqual(mtxApp.timbreA.getValue('MTX1_AMT'), 170, 'Part switch restores bypassed Part A Slot 1 amount');
            assert(!mtxApp.isMatrixSlotBypassed(1), 'Part switch clears active bypass map');

            // Patch load clears stale bypass flags without mutating new patch
            mtxApp.selectPart(0);
            mtxApp.toggleMatrixSlotBypass(1);
            const loaded = new MM2Program();
            loaded.setValue('MTX1_AMT', 200);
            mtxApp.replacePartWithRawData(0, loaded.rawData, 'Load Patch');
            assert(!mtxApp.isMatrixSlotBypassed(1), 'Patch load clears bypass flags');
            assertEqual(mtxApp.timbreA.getValue('MTX1_AMT'), 200, 'Patch load preserves incoming MTX1_AMT');
        } finally {
            document.querySelectorAll = origQSA;
        }
    });

    await runSection('[83] Draggable ADSR Envelope Handle Tests', async () => {
        const envApp = new App();
        const prog = envApp.activeTimbre;
        const onChange = envApp.createOnChange();
        const envCard = envApp.panelBuilder.createEnvelopePanel(() => envApp.activeTimbre, onChange);

        const origQSA = document.querySelectorAll;
        document.querySelectorAll = (sel) => {
            const paramMatch = sel.match(/\[data-param="([^"]+)"\]/);
            if (paramMatch) {
                return envCard.querySelectorAll('[data-param]').filter(el => el.getAttribute('data-param') === paramMatch[1]);
            }
            if (sel.startsWith('.adsr-visualizer')) {
                const envAttr = sel.match(/\[data-env="(\d+)"\]/);
                return envCard.querySelectorAll('.adsr-visualizer').filter(el => !envAttr || el.getAttribute('data-env') === envAttr[1]);
            }
            return [];
        };

        try {
            const env1Box = envCard.querySelector('.adsr-graph-card');
            const handles = env1Box.querySelectorAll('.adsr-handle');
            assertEqual(handles.length, 3, 'ADSR visualizer renders 3 interactive handles (Attack, Decay/Sustain, Release/Sustain)');
            assertEqual(handles[0].querySelector('.adsr-handle-dot').getAttribute('r'), '3', 'ADSR handle dot matches filter handle radius');
            assert(env1Box.querySelector('.adsr-visualizer').classList.contains('is-interactive'), 'ADSR visualizer marks interactive state');

            // 2-arg createADSRVisualizer remains read-only and non-throwing
            const staticBox = createADSRVisualizer(2, prog);
            assertEqual(staticBox.querySelectorAll('.adsr-handle').length, 0, 'Read-only ADSR visualizer omits interactive drag handles');

            // Mousedown on handle stops propagation so envelope card drag-copy does not hijack sculpt drags
            let mousedownPrevented = false;
            let mousedownStopped = false;
            const atkHandle = env1Box.querySelector('.adsr-handle-atk');
            atkHandle.dispatchEvent({
                type: 'mousedown',
                preventDefault: () => { mousedownPrevented = true; },
                stopPropagation: () => { mousedownStopped = true; }
            });
            assert(mousedownPrevented && mousedownStopped, 'Handle mousedown prevents card drag-copy interception');

            // Drag Attack handle horizontally: +45 viewBox units (~50% of 90px span) -> ATK ~64
            atkHandle.dispatchEvent({
                type: 'pointerdown',
                button: 0,
                clientX: 10,
                clientY: 6,
                preventDefault: () => {},
                stopPropagation: () => {}
            });
            assert(atkHandle.classList.contains('dragging'), 'Attack handle acquires .dragging on pointerdown');
            window.dispatchEvent({ type: 'pointermove', clientX: 55, clientY: 6 });
            assertEqual(prog.getValue('ENV1_ATK'), 64, 'Dragging Attack handle right adjusts ENV1_ATK');
            assertEqual(envApp.undoStack.length, 0, 'Interim ADSR drag moves do not record Undo entries yet');
            window.dispatchEvent({ type: 'pointerup', clientX: 55, clientY: 6 });
            assert(!atkHandle.classList.contains('dragging'), 'Attack handle clears .dragging on pointerup');
            assertEqual(envApp.undoStack.length, 1, 'Releasing Attack handle commits 1 Undo step');

            // Drag Decay/Sustain handle diagonally: +45px right and y=48 (midway between 6 and 90) -> DCY=64, SUS=64
            const dcyHandle = env1Box.querySelector('.adsr-handle-dcy');
            dcyHandle.dispatchEvent({
                type: 'pointerdown',
                button: 0,
                clientX: 20,
                clientY: 6,
                preventDefault: () => {},
                stopPropagation: () => {}
            });
            window.dispatchEvent({ type: 'pointermove', clientX: 65, clientY: 48 });
            assertEqual(prog.getValue('ENV1_DCY'), 64, 'Dragging Decay handle right adjusts ENV1_DCY');
            assertEqual(prog.getValue('ENV1_SUS'), 64, 'Dragging Decay handle down adjusts ENV1_SUS');
            window.dispatchEvent({ type: 'pointerup', clientX: 65, clientY: 48 });
            assertEqual(envApp.undoStack.length, 2, 'Decay/Sustain drag batches both parameters into 1 Undo transaction');

            envApp.undo();
            assertEqual(prog.getValue('ENV1_DCY'), 0, 'Single Undo reverts ENV1_DCY');
            assertEqual(prog.getValue('ENV1_SUS'), 127, 'Single Undo reverts ENV1_SUS');

            // Drag Release/Sustain handle left and down: -45px left and y=69 (25% height) -> REL=64, SUS=32
            const relHandle = env1Box.querySelector('.adsr-handle-rel');
            relHandle.dispatchEvent({
                type: 'pointerdown',
                button: 0,
                clientX: 154,
                clientY: 6,
                preventDefault: () => {},
                stopPropagation: () => {}
            });
            window.dispatchEvent({ type: 'pointermove', clientX: 109, clientY: 69 });
            assertEqual(prog.getValue('ENV1_REL'), 64, 'Dragging Release handle left increases ENV1_REL');
            assertEqual(prog.getValue('ENV1_SUS'), 32, 'Dragging Release handle down adjusts ENV1_SUS');
            window.dispatchEvent({ type: 'pointerup', clientX: 109, clientY: 69 });
            assertEqual(envApp.undoStack.length, 2, 'Release/Sustain drag batches into 1 Undo transaction');
        } finally {
            document.querySelectorAll = origQSA;
        }
    });

    await runSection('\n--- [64] Light, Dark, and System Theme Support ---', async () => {
        if (typeof globalThis !== 'undefined' && globalThis.INDEX_HTML) {
            assert(globalThis.INDEX_HTML.includes('<meta name="color-scheme" content="light dark">'), 'index.html declares color-scheme light dark meta');
            assert(globalThis.INDEX_HTML.includes("localStorage.getItem('mm2_color_scheme')"), 'index.html includes FOUC-prevention script reading mm2_color_scheme');
            assert(globalThis.INDEX_HTML.includes('id="settings-color-scheme"'), 'Editor Preferences includes Theme select control');
            assert(globalThis.INDEX_HTML.includes('value="system"') && globalThis.INDEX_HTML.includes('value="light"') && globalThis.INDEX_HTML.includes('value="dark"'), 'Theme select exposes system, light, and dark options');
        }
        if (typeof globalThis !== 'undefined' && globalThis.STYLE_CSS) {
            assert(/color-scheme:\s*light dark/.test(globalThis.STYLE_CSS), 'style.css sets base color-scheme to light dark');
            assert(globalThis.STYLE_CSS.includes('meta[name="color-scheme"][content="dark"]'), 'style.css reflects explicit dark meta override');
            assert(globalThis.STYLE_CSS.includes('meta[name="color-scheme"][content="light"]'), 'style.css reflects explicit light meta override');
            assert(globalThis.STYLE_CSS.includes('light-dark('), 'style.css uses light-dark() design tokens');
            assert(!globalThis.STYLE_CSS.includes('#ff5252'), 'Mute tab dot uses --accent-red token instead of hardcoded #ff5252');
            assert(/--accent-red:\s*light-dark\(#be123c,\s*#e5484d\)/.test(globalThis.STYLE_CSS), 'style.css defines distinct crimson light-mode red and consistent dark-mode red');
            assert(/--accent-orange:\s*light-dark\(#a85600,\s*#f58a33\)/.test(globalThis.STYLE_CSS), 'style.css defines warm amber-orange light-mode accent distinct from red');
            assert(/\.wheel-slider\s*\{[^}]*accent-color:\s*var\(--accent-active\)/.test(globalThis.STYLE_CSS), 'Footer wheel sliders use theme-aware --accent-active accent-color');
            assert(/\.audition-bar\.part-b\s+\.wheel-slider\s*\{[^}]*accent-color:\s*var\(--accent-orange\)/.test(globalThis.STYLE_CSS), 'Footer wheel sliders switch to --accent-orange in Part B');
            assert(/\.wt-shape-slider\s*\{[^}]*accent-color:\s*var\(--accent-cyan\)/.test(globalThis.STYLE_CSS), 'Wavetable Shape slider uses --accent-cyan accent-color');
        }
        if (typeof globalThis !== 'undefined' && globalThis.DOCS_CSS) {
            assert(/color-scheme:\s*light dark/.test(globalThis.DOCS_CSS), 'docs.css sets base color-scheme to light dark');
            assert(globalThis.DOCS_CSS.includes('meta[name="color-scheme"][content="dark"]'), 'docs.css reflects explicit dark meta override');
            assert(globalThis.DOCS_CSS.includes('meta[name="color-scheme"][content="light"]'), 'docs.css reflects explicit light meta override');
            assert(globalThis.DOCS_CSS.includes('light-dark('), 'docs.css uses light-dark() design tokens');
            assert(/\.docs-brand-title\s*\{[^}]*font-size:\s*24px/.test(globalThis.DOCS_CSS), 'docs.css matches app brand title size (24px)');
            assert(/\.docs-brand-title span\s*\{[^}]*color:\s*var\(--accent-orange\)/.test(globalThis.DOCS_CSS), 'docs.css matches app brand accent color');
            assert(/\.docs-nav a\s*\{[^}]*font-size:\s*13px/.test(globalThis.DOCS_CSS), 'docs.css matches app nav tab font size (13px)');
        }
        if (typeof globalThis !== 'undefined' && globalThis.DOCS_PAGES) {
            for (const [pageName, html] of Object.entries(globalThis.DOCS_PAGES)) {
                assert(html.includes('<meta name="color-scheme" content="light dark">'), `${pageName} declares color-scheme light dark meta`);
                assert(html.includes("localStorage.getItem('mm2_color_scheme')"), `${pageName} reads mm2_color_scheme preference`);
                assert(html.includes("addEventListener('storage'"), `${pageName} listens for cross-tab storage theme changes`);
                assert(html.includes('class="docs-brand-logo" src="favicon.svg"'), `${pageName} includes app brand logo in header`);
            }
        }

        const prevGetEl = document.getElementById;
        const prevQS = document.querySelector;
        const prevQSA = document.querySelectorAll;
        const prevMatchMedia = window.matchMedia;
        const prevGCS = globalThis.getComputedStyle;
        const prevDocEl = document.documentElement;
        const prevLS = window.localStorage;
        const prevAddEv = window.addEventListener;
        const prevRemEv = window.removeEventListener;

        try {
            const store = new Map();
            const mockLS = {
                getItem: (k) => (store.has(k) ? store.get(k) : null),
                setItem: (k, v) => { store.set(k, String(v)); },
                removeItem: (k) => { store.delete(k); }
            };
            window.localStorage = mockLS;

            const meta = { content: 'light dark' };
            const optSystem = document.createElement('option');
            optSystem.value = 'system';
            optSystem.textContent = 'System';
            const optLight = document.createElement('option');
            optLight.value = 'light';
            optLight.textContent = 'Light';
            const optDark = document.createElement('option');
            optDark.value = 'dark';
            optDark.textContent = 'Dark';
            const selTheme = document.createElement('select');
            selTheme.id = 'settings-color-scheme';
            selTheme.appendChild(optSystem);
            selTheme.appendChild(optLight);
            selTheme.appendChild(optDark);
            selTheme.options = [optSystem, optLight, optDark];

            let knobRefreshes = 0;
            const fakeKnob = { refresh: () => { knobRefreshes++; } };

            let osDark = true;
            const mediaListeners = [];
            const mockMql = {
                get matches() { return osDark; },
                addEventListener: (ev, fn) => { if (ev === 'change') mediaListeners.push(fn); },
                removeEventListener: (ev, fn) => {
                    const idx = mediaListeners.indexOf(fn);
                    if (idx !== -1) mediaListeners.splice(idx, 1);
                }
            };
            window.matchMedia = () => mockMql;

            const storageListeners = [];
            window.addEventListener = (ev, fn) => {
                if (ev === 'storage') storageListeners.push(fn);
                else if (typeof prevAddEv === 'function') prevAddEv(ev, fn);
            };
            window.removeEventListener = (ev, fn) => {
                if (ev === 'storage') {
                    const idx = storageListeners.indexOf(fn);
                    if (idx !== -1) storageListeners.splice(idx, 1);
                } else if (typeof prevRemEv === 'function') prevRemEv(ev, fn);
            };

            document.getElementById = (id) => (id === 'settings-color-scheme' ? selTheme : prevGetEl(id));
            document.querySelector = (sel) => (sel === 'meta[name="color-scheme"]' ? meta : prevQS(sel));
            document.querySelectorAll = (sel) => (sel === '.knob-container' ? [fakeKnob] : prevQSA(sel));

            const themeApp = new App();
            let wtRedraws = 0;
            themeApp.wavetableUI = { redrawCanvases: () => { wtRedraws++; } };
            themeApp.setupColorSchemeListeners();
            themeApp.buildSettingsUI();

            assertEqual(themeApp.colorScheme, 'system', 'Defaults to system color scheme');
            assertEqual(meta.content, 'light dark', 'Default meta content is light dark');
            assertEqual(optSystem.textContent, 'System (Currently dark)', 'System option displays live OS dark scheme');

            // Switch to light explicitly
            selTheme.value = 'light';
            selTheme.onchange();
            assertEqual(themeApp.colorScheme, 'light', 'Selecting light updates colorScheme state');
            assertEqual(store.get('mm2_color_scheme'), 'light', 'Light override persists in mm2_color_scheme');
            assertEqual(meta.content, 'light', 'Meta content updated to light');
            assert(knobRefreshes >= 1, 'Changing theme redraws knob canvases');
            assert(wtRedraws >= 1, 'Changing theme redraws wavetable canvases');

            // OS switches to light while light override is stored: must keep stored override
            osDark = false;
            mediaListeners.forEach(fn => fn());
            assertEqual(store.get('mm2_color_scheme'), 'light', 'Stored light override is kept when OS changes to match');
            assertEqual(optSystem.textContent, 'System (Currently light)', 'System option updates when OS preference changes');

            // Verify readCssToken resolves light-dark() pairs including nested rgba()
            document.documentElement = {};
            globalThis.getComputedStyle = () => ({
                getPropertyValue: (name) => {
                    if (name === '--bg-oled') return 'light-dark(#f2f5f9, #0b0c0f)';
                    if (name === '--oled-grid') return 'light-dark(rgba(15, 23, 42, 0.08), rgba(255, 255, 255, 0.06))';
                    return '';
                }
            });
            assertEqual(readCssToken('--bg-oled', '#000'), '#f2f5f9', 'readCssToken resolves light hex from light-dark()');
            assertEqual(readCssToken('--oled-grid', '#000'), 'rgba(15, 23, 42, 0.08)', 'readCssToken resolves nested light rgba() from light-dark()');

            // Switch to dark explicitly
            themeApp.setColorScheme('dark');
            assertEqual(meta.content, 'dark', 'Meta content updated to dark');
            assertEqual(store.get('mm2_color_scheme'), 'dark', 'Dark override persists in mm2_color_scheme');
            assertEqual(readCssToken('--bg-oled', '#000'), '#0b0c0f', 'readCssToken resolves dark hex from light-dark()');
            assertEqual(readCssToken('--oled-grid', '#000'), 'rgba(255, 255, 255, 0.06)', 'readCssToken resolves nested dark rgba() from light-dark()');

            // Revert to system clears storage key
            themeApp.setColorScheme('system');
            assertEqual(store.has('mm2_color_scheme'), false, 'Setting system removes mm2_color_scheme key');
            assertEqual(meta.content, 'light dark', 'Meta content reverts to light dark');

            // Cross-tab storage event syncs theme
            store.set('mm2_color_scheme', 'light');
            storageListeners.forEach(fn => fn({ key: 'mm2_color_scheme' }));
            assertEqual(themeApp.colorScheme, 'light', 'Storage event syncs theme change from another tab');
            assertEqual(meta.content, 'light', 'Storage event updates meta content');
        } finally {
            document.getElementById = prevGetEl;
            document.querySelector = prevQS;
            document.querySelectorAll = prevQSA;
            window.matchMedia = prevMatchMedia;
            globalThis.getComputedStyle = prevGCS;
            document.documentElement = prevDocEl;
            window.localStorage = prevLS;
            window.addEventListener = prevAddEv;
            window.removeEventListener = prevRemEv;
        }
    });

    await runSection('\n--- [65] On-Screen Keyboard Footer Visibility ---', async () => {
        if (typeof globalThis !== 'undefined' && globalThis.STYLE_CSS) {
            const css = globalThis.STYLE_CSS;
            assert(
                /body:not\(:has\(#view-editor\.active\)\)\s+footer\.audition-footer\s*\{[^}]*display:\s*none\s*;?/.test(css),
                'style.css hides footer.audition-footer outside Editor view'
            );
            assert(
                /main\.app-main\s*\{[^}]*padding:\s*16px\s+20px\s+24px\s+20px/.test(css),
                'main.app-main uses compact bottom padding outside Editor view'
            );
            assert(
                /main\.app-main:has\(#view-editor\.active\)\s*\{[^}]*padding-bottom:\s*100px/.test(css),
                'main.app-main reserves bottom padding for keyboard footer in Editor view'
            );
        }
    });

    await runSection('\n--- [67] Keyboard Section Navigation Aids ---', async () => {
        const prevGetEl67 = document.getElementById;
        const prevQSA67 = document.querySelectorAll;
        const prevQS67 = document.querySelector;
        const prevActive67 = document.activeElement;
        try {
            const navGrid = document.createElement('div');
            navGrid.id = 'editor-grid';
            const navApp = new App();
            navApp.currentView = 'editor';

            document.getElementById = (id) => (id === 'editor-grid' ? navGrid : prevGetEl67(id));
            document.querySelectorAll = (sel) => {
                if (sel === '.editor-grid .is-nav-focused') {
                    const out = [];
                    const walk = (node) => {
                        if (!node) return;
                        if (node.classList && node.classList.contains('is-nav-focused')) out.push(node);
                        if (node.children) node.children.forEach(walk);
                    };
                    walk(navGrid);
                    return out;
                }
                return prevQSA67 ? prevQSA67(sel) : [];
            };
            document.querySelector = () => null;

            navApp.buildEditorUI();
            navApp.setupKeyboardShortcuts();

            // Verify all 11 section cards have data-nav-key, tabindex="-1", and a keycap badge
            const expectedKeys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '`'];
            for (const key of expectedKeys) {
                const card = navApp._findEditorNavCard(key);
                assert(!!card, `Section card for key "${key}" has data-nav-key`);
                assertEqual(card.getAttribute('tabindex'), '-1', `Section card for "${key}" is programmatically focusable`);
                const badge = card.querySelector('.nav-key-badge');
                assert(!!badge && badge.textContent === key, `Section card for "${key}" renders .nav-key-badge`);
            }

            // Track focus calls via mock focus()
            let focusedEl = null;
            const installFocus = (el) => {
                if (!el) return;
                el.focus = () => {
                    focusedEl = el;
                    document.activeElement = el;
                };
                if (el.children) el.children.forEach(installFocus);
            };
            installFocus(navGrid);

            const dispatchKey = (key, extra = {}) => {
                const ev = {
                    key,
                    ctrlKey: false,
                    metaKey: false,
                    altKey: false,
                    shiftKey: false,
                    repeat: false,
                    preventDefaultCalled: false,
                    preventDefault() { this.preventDefaultCalled = true; },
                    ...extra
                };
                navApp._onGlobalShortcutKeyDown(ev);
                return ev;
            };

            // 1: first press jumps to Oscillators without cycling; subsequent presses cycle 1 -> 2 -> 3 -> 1
            assertEqual(navApp.selectedOsc, 1, 'Starts on Osc 1');
            dispatchKey('1');
            assertEqual(navApp.selectedOsc, 1, 'First "1" press stays on Osc 1');
            assert(focusedEl === navApp._findEditorNavCard('1'), '"1" focuses Oscillators card');
            assert(focusedEl.classList.contains('is-nav-focused'), 'Oscillators card gets .is-nav-focused');
            dispatchKey('1');
            assertEqual(navApp.selectedOsc, 2, 'Second "1" press cycles to Osc 2');
            dispatchKey('1');
            assertEqual(navApp.selectedOsc, 3, 'Third "1" press cycles to Osc 3');
            dispatchKey('1');
            assertEqual(navApp.selectedOsc, 1, 'Fourth "1" press wraps to Osc 1');

            // 2: jumps to Filter
            dispatchKey('2');
            assert(focusedEl === navApp._findEditorNavCard('2'), '"2" focuses Filter card');

            // 3: first press jumps to Envelopes without cycling; repeat presses cycle 1 -> 2 -> 3 -> 1
            assertEqual(navApp.selectedEnv, 1, 'Starts on Env 1');
            dispatchKey('3');
            assertEqual(navApp.selectedEnv, 1, 'First "3" press stays on Env 1');
            assert(focusedEl === navApp._findEditorNavCard('3'), '"3" focuses Envelopes card');
            dispatchKey('3');
            assertEqual(navApp.selectedEnv, 2, 'Second "3" press cycles to Env 2');
            dispatchKey('3');
            assertEqual(navApp.selectedEnv, 3, 'Third "3" press cycles to Env 3');
            dispatchKey('3');
            assertEqual(navApp.selectedEnv, 1, 'Fourth "3" press wraps to Env 1');

            // 4: first press focuses LFO 1; repeat presses cycle LFO 1 -> 2 -> 3 -> 1
            dispatchKey('4');
            assertEqual(navApp.selectedLfo, 1, 'First "4" press focuses LFO 1');
            assertEqual(focusedEl.getAttribute('data-lfo'), '1', 'Focused element is LFO 1 sub-card');
            dispatchKey('4');
            assertEqual(navApp.selectedLfo, 2, 'Second "4" press cycles to LFO 2');
            assertEqual(focusedEl.getAttribute('data-lfo'), '2', 'Focused element is LFO 2 sub-card');
            dispatchKey('4');
            assertEqual(navApp.selectedLfo, 3, 'Third "4" press cycles to LFO 3');
            dispatchKey('4');
            assertEqual(navApp.selectedLfo, 1, 'Fourth "4" press wraps to LFO 1');

            // 5, 6, 7, 9, 0, ` focus their respective cards
            for (const key of ['5', '6', '7', '9', '0', '`']) {
                dispatchKey(key);
                assert(focusedEl === navApp._findEditorNavCard(key), `"${key}" focuses its section card`);
                assert(focusedEl.classList.contains('is-nav-focused'), `"${key}" card gets .is-nav-focused`);
            }

            // 8: first press focuses Mod Matrix slot 1; repeat presses cycle 1..12 -> 1
            dispatchKey('8');
            assertEqual(navApp.selectedMatrixSlot, 1, 'First "8" press focuses Matrix slot 1');
            assertEqual(focusedEl.getAttribute('data-slot'), '1', 'Focused element is Matrix row 1');
            for (let slot = 2; slot <= 12; slot++) {
                dispatchKey('8');
                assertEqual(navApp.selectedMatrixSlot, slot, `"8" cycles to Matrix slot ${slot}`);
                assertEqual(focusedEl.getAttribute('data-slot'), String(slot), `Focused element is Matrix row ${slot}`);
            }
            dispatchKey('8');
            assertEqual(navApp.selectedMatrixSlot, 1, 'Thirteenth "8" press wraps to Matrix slot 1');

            // Guards: ignored outside Editor view, with modifiers, or inside INPUT
            navApp.currentView = 'librarian';
            const prevFocus = focusedEl;
            dispatchKey('2');
            assert(focusedEl === prevFocus, 'Navigation keys ignored in Librarian view');
            navApp.currentView = 'editor';

            dispatchKey('2', { ctrlKey: true });
            assert(focusedEl === prevFocus, 'Navigation keys ignored with Ctrl modifier');

            document.activeElement = { tagName: 'INPUT' };
            dispatchKey('2');
            assert(focusedEl === prevFocus, 'Navigation keys ignored while typing in INPUT');

            // Esc defocuses active INPUT/SELECT/control and clears nav highlight so numerals work
            let inputBlurred = false;
            document.activeElement = {
                tagName: 'INPUT',
                blur() {
                    inputBlurred = true;
                    document.activeElement = document.body || null;
                }
            };
            const escInputEv = dispatchKey('Escape', { code: 'Escape' });
            assertEqual(inputBlurred, true, 'Esc blurs focused INPUT');
            assertEqual(escInputEv.preventDefaultCalled, true, 'Esc calls preventDefault when defocusing control');
            assertEqual(navApp._lastNavKey, null, 'Esc resets _lastNavKey');
            assert(!prevFocus.classList.contains('is-nav-focused'), 'Esc clears .is-nav-focused highlight');

            dispatchKey('2');
            assert(focusedEl === navApp._findEditorNavCard('2'), 'Numeral navigation works immediately after Esc defocuses INPUT');

            // Esc respects open modals and defaultPrevented
            let modalInputBlurred = false;
            document.activeElement = { tagName: 'INPUT', blur() { modalInputBlurred = true; } };
            dispatchKey('Escape', { code: 'Escape', defaultPrevented: true });
            assertEqual(modalInputBlurred, false, 'defaultPrevented Esc does not blur control');

            document.querySelector = (sel) => (sel.includes('dialog[open]') ? {} : null);
            dispatchKey('Escape', { code: 'Escape' });
            assertEqual(modalInputBlurred, false, 'Esc does not blur control while modal is open');
            document.querySelector = () => null;

            // Check index.html shortcuts dialog & CSS styling
            if (typeof globalThis !== 'undefined' && globalThis.INDEX_HTML) {
                assert(globalThis.INDEX_HTML.includes('Section Navigation'), 'Shortcuts dialog documents Section Navigation');
                assert(globalThis.INDEX_HTML.includes('<kbd class="shortcut-kbd">`</kbd>'), 'Shortcuts dialog lists backtick for Arp/Seq');
                assert(globalThis.INDEX_HTML.includes('Defocus active control'), 'Shortcuts dialog documents Esc to defocus control');
            }
            if (typeof globalThis !== 'undefined' && globalThis.STYLE_CSS) {
                assert(globalThis.STYLE_CSS.includes('.nav-key-badge'), 'style.css defines .nav-key-badge');
                assert(globalThis.STYLE_CSS.includes('.is-nav-focused'), 'style.css defines .is-nav-focused highlight');
            }
        } finally {
            document.getElementById = prevGetEl67;
            document.querySelectorAll = prevQSA67;
            document.querySelector = prevQS67;
            document.activeElement = prevActive67;
        }
    });

});
