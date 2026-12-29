/**
 * Domain Tests: MIDI, Hardware Sync & Connection Lifecycle
 */
MM2TestRunner.register('MIDI, Hardware Sync & Connection Lifecycle', async ({ assert, assertEqual, logger, runSection }) => {
    await runSection('\n--- [6] MIDI NRPN Generation & Hardware Safe Mode Tests ---', async () => {
        // Test 7-bit NRPN packet
        const nrpn7 = MidiManager.buildNRPN7(0, 44, 100);
        assertEqual(nrpn7[0], 0xB0, 'NRPN7 CC Status on Ch 1 is 0xB0');
        assertEqual(nrpn7[1], 99, 'NRPN7 MSB CC is 99');
        assertEqual(nrpn7[4], 98, 'NRPN7 LSB CC is 98');
        assertEqual(nrpn7[5], 44, 'NRPN7 LSB parameter number is 44');
        assertEqual(nrpn7[8], 100, 'NRPN7 data value is 100');

        // Test 14-bit NRPN packet
        const nrpn14 = MidiManager.buildNRPN14(1, 43, 200); // Ch 2, nrpn 43, val 200
        assertEqual(nrpn14[0], 0xB1, 'NRPN14 CC Status on Ch 2 is 0xB1');
        assertEqual(nrpn14[7], 6, 'NRPN14 Data MSB Controller is CC 6');
        assertEqual(nrpn14[8], 1, 'NRPN14 Data MSB is 1');
        assertEqual(nrpn14[10], 38, 'NRPN14 Data LSB Controller is CC 38');
        assertEqual(nrpn14[11], 72, 'NRPN14 Data LSB is 72 (200 = 128 + 72)');

        // Test Hardware SysEx Transmit
        const midi = new MidiManager();
        let noPortThrown = false;
        try {
            midi.sendProgram(new MM2Program(), 0);
        } catch (err) {
            noPortThrown = true;
        }
        assert(noPortThrown, 'sendProgram requires valid output port');

        const testPackets = [];
        midi.outPort = { send: (bytes) => testPackets.push(bytes) };
        const sentOk = midi.sendProgram(new MM2Program(), 0);
        assert(sentOk, 'sendProgram successfully transmits SysEx directly without safe mode gate');
    });

    await runSection('\n--- [7] MM2 Detection, Fetch Commands & Timbral Mode Tests ---', async () => {
        // Test fetch SysEx command buffers
        assertEqual(SYSEX_FETCH_A.length, 8, 'SYSEX_FETCH_A is 8 bytes');
        assertEqual(SYSEX_FETCH_A[6], 0x41, 'SYSEX_FETCH_A command byte is 0x41 (ASCII A)');
        assertEqual(SYSEX_FETCH_B.length, 8, 'SYSEX_FETCH_B is 8 bytes');
        assertEqual(SYSEX_FETCH_B[6], 0x42, 'SYSEX_FETCH_B command byte is 0x42 (ASCII B)');

        // Test MM2 port identification
        const midi = new MidiManager();
        assert(midi.isMM2Port({ name: 'MicroMonsta 2' }), 'Recognizes MicroMonsta 2 as MM2 port');
        assert(midi.isMM2Port({ name: 'MicroMonsta 2' }), 'Recognizes MicroMonsta by name');
        assert(!midi.isMM2Port({ name: 'Generic USB MIDI Device' }), 'Distinguishes generic device from MM2');
        assert(!midi.isMM2Port({ name: 'IAC Driver Bus 1' }), 'Ignores generic virtual ports');

        // Test fetchProgram dispatching
        let sentBytes = null;
        midi.outPort = {
            send: (buf) => { sentBytes = Array.from(buf); }
        };

        const resA = midi.fetchProgram(0);
        assert(resA, 'fetchProgram(0) succeeded');
        assertEqual(sentBytes[6], 0x41, 'fetchProgram(0) transmits request for Part A (0x41)');

        const resB = midi.fetchProgram(1);
        assert(resB, 'fetchProgram(1) succeeded');
        assertEqual(sentBytes[6], 0x42, 'fetchProgram(1) transmits request for Part B (0x42)');
    });

    await runSection('\n--- [8] Timbral Mode Display-Only Indicator & Hardware State Tests ---', async () => {
        const app = new App();
        app.synthTimbralMode = 'monotimbral';

        // 1. Hardware state updates via setTimbralMode work as expected
        app.setTimbralMode('bitimbral');
        assertEqual(app.synthTimbralMode, 'bitimbral', 'setTimbralMode updates synth mode to bitimbral');

        app.setTimbralMode('combi');
        assertEqual(app.synthTimbralMode, 'combi', 'setTimbralMode updates synth mode to combi');

        // 3. Invalid mode strings are ignored
        app.setTimbralMode('invalid_mode');
        assertEqual(app.synthTimbralMode, 'combi', 'setTimbralMode ignores invalid mode values');

        // 4. Switching back to monotimbral resets active part to Part A if Part B was selected
        app.activeSlot = 1; // Part B
        app.setTimbralMode('monotimbral');
        assertEqual(app.synthTimbralMode, 'monotimbral', 'setTimbralMode updates synth mode back to monotimbral');
        assertEqual(app.activeSlot, 0, 'Active slot automatically resets to Part A (0) in monotimbral mode');

        // 5. Receiving a Part B dump from MM2 hardware automatically updates mode indicator to bitimbral
        const partBDump = new MM2Program();
        partBDump.name = 'LAYER_B';
        app.midi.emit('program-received', { program: partBDump, slot: 1 });
        assertEqual(app.synthTimbralMode, 'bitimbral', 'Receiving Part B hardware dump updates display indicator to bitimbral');

        // 6. Copy Part button dynamic label and title tests
        const mockCopyBtn = document.createElement('button');
        mockCopyBtn.id = 'btn-prog-copy-other';
        document.registerMockElement('btn-prog-copy-other', mockCopyBtn);

        app.setTimbralMode('bitimbral');
        app.selectPart(0);
        assertEqual(mockCopyBtn.textContent, 'Copy A → B', 'Copy button shows "Copy A → B" when viewing Part A');
        assert(mockCopyBtn.title.includes('Part A'), 'Copy button tooltip describes copying from Part A to Part B');

        app.selectPart(1);
        assertEqual(mockCopyBtn.textContent, 'Copy B → A', 'Copy button shows "Copy B → A" when viewing Part B');
        assert(mockCopyBtn.title.includes('Part B'), 'Copy button tooltip describes copying from Part B to Part A');

        app.selectPart(0);
        assertEqual(mockCopyBtn.textContent, 'Copy A → B', 'Copy button returns to "Copy A → B" when switching back to Part A');
        document.registerMockElement('btn-prog-copy-other', null);
    });

    await runSection('\n--- [13] Hardware Pot/Encoder Assignment, Dynamic Timbre Resolution & Live Hardware Sync Tests ---', async () => {
        const app = new App();

        // 1. Dynamic program resolution: resolveProgram works with instances and functions
        assertEqual(resolveProgram(app.timbreA), app.timbreA, 'resolveProgram returns instance when passed directly');
        const dynamicGetter = () => app.activeTimbre;
        assertEqual(resolveProgram(dynamicGetter), app.timbreA, 'resolveProgram resolves activeTimbre dynamically (Part A)');

        // Switch to Part B and verify dynamic getter tracks the change
        app.activeSlot = 1;
        assertEqual(resolveProgram(dynamicGetter), app.timbreB, 'resolveProgram tracks Part B when activeSlot is 1');
        app.activeSlot = 0;

        // 2. In-place mutation when incoming hardware dump is received
        const originalTimbreA = app.timbreA;
        const hwDump = new MM2Program();
        hwDump.name = 'MY_PATCH';
        hwDump.setValue('LAY_POT1_ASSIGN', 16); // Cutoff
        hwDump.setValue('LAY_POT2_ASSIGN', 17); // Reso
        hwDump.setValue('LAY_POT3_ASSIGN', 1);  // Mod Knob
        hwDump.setValue('LAY_ENC1_ASSIGN', 21); // Attack 1
        hwDump.setValue('LAY_ENC2_ASSIGN', 22); // Decay 1
        hwDump.setValue('LAY_ENC3_ASSIGN', 23); // Sustain 1
        hwDump.setValue('LAY_ENC4_ASSIGN', 24); // Release 1

        app.midi.emit('program-received', { program: hwDump, slot: 0 });

        assertEqual(app.timbreA, originalTimbreA, 'timbreA reference is preserved via in-place rawData mutation');
        assertEqual(app.activeTimbre.name, 'MY_PATCH', 'activeTimbre reflects patch name from hardware dump');
        assertEqual(app.activeTimbre.getValue('LAY_POT1_ASSIGN'), 16, 'Hardware dump LAY_POT1_ASSIGN (Pot F) is 16');
        assertEqual(app.activeTimbre.getValue('LAY_POT2_ASSIGN'), 17, 'Hardware dump LAY_POT2_ASSIGN (Pot Q) is 17');
        assertEqual(app.activeTimbre.getValue('LAY_POT3_ASSIGN'), 1, 'Hardware dump LAY_POT3_ASSIGN (Pot M) is 1');
        assertEqual(app.activeTimbre.getValue('LAY_ENC1_ASSIGN'), 21, 'Hardware dump LAY_ENC1_ASSIGN (Encoder 1) is 21');
        assertEqual(app.activeTimbre.getValue('LAY_ENC4_ASSIGN'), 24, 'Hardware dump LAY_ENC4_ASSIGN (Encoder 4) is 24');

        // 3. SysEx serialization places pot & encoder assignments at bytes 17-23
        const sysex = app.activeTimbre.toSysEx(0);
        assertEqual(sysex[17], 16, 'SysEx byte 17 is LAY_POT1_ASSIGN (16 = Cutoff)');
        assertEqual(sysex[18], 17, 'SysEx byte 18 is LAY_POT2_ASSIGN (17 = Resonance)');
        assertEqual(sysex[19], 1, 'SysEx byte 19 is LAY_POT3_ASSIGN (1 = Mod Knob)');
        assertEqual(sysex[20], 21, 'SysEx byte 20 is LAY_ENC1_ASSIGN (21 = Env 1 Attack)');
        assertEqual(sysex[21], 22, 'SysEx byte 21 is LAY_ENC2_ASSIGN (22 = Env 1 Decay)');
        assertEqual(sysex[22], 23, 'SysEx byte 22 is LAY_ENC3_ASSIGN (23 = Env 1 Sustain)');
        assertEqual(sysex[23], 24, 'SysEx byte 23 is LAY_ENC4_ASSIGN (24 = Env 1 Release)');

        // 4. Real-time parameter sync sends NRPN 10-16 for pots and encoders
        const sentMidiMessages = [];
        app.midi.outPort = {
            send: (buf) => { sentMidiMessages.push(Array.from(buf)); }
        };
        app.midi.liveSync = true;

        // Change Pot F (LAY_POT1_ASSIGN) to 44 (Env 2 Attack)
        app.onParameterChanged('LAY_POT1_ASSIGN', 44);
        assertEqual(app.activeTimbre.getValue('LAY_POT1_ASSIGN'), 44, 'activeTimbre updated LAY_POT1_ASSIGN to 44');
        const pot1Msg = sentMidiMessages[sentMidiMessages.length - 1];
        assertEqual(pot1Msg[1], 99, 'NRPN MSB CC is 99');
        assertEqual(pot1Msg[2], 0, 'NRPN MSB is 0');
        assertEqual(pot1Msg[4], 98, 'NRPN LSB CC is 98');
        assertEqual(pot1Msg[5], 10, 'NRPN param number is 10 (LAY_POT1_ASSIGN)');
        assertEqual(pot1Msg[7], 6, 'Data Entry MSB CC is 6');
        assertEqual(pot1Msg[8], 44, 'NRPN value is 44');

        // Change Encoder 1 (LAY_ENC1_ASSIGN) to 27
        app.onParameterChanged('LAY_ENC1_ASSIGN', 27);
        assertEqual(app.activeTimbre.getValue('LAY_ENC1_ASSIGN'), 27, 'activeTimbre updated LAY_ENC1_ASSIGN to 27');
        const enc1Msg = sentMidiMessages[sentMidiMessages.length - 1];
        assertEqual(enc1Msg[5], 13, 'NRPN param number is 13 (LAY_ENC1_ASSIGN)');
        assertEqual(enc1Msg[8], 27, 'NRPN value is 27');

        // Change Encoder 4 (LAY_ENC4_ASSIGN) to 59
        app.onParameterChanged('LAY_ENC4_ASSIGN', 59);
        const enc4Msg = sentMidiMessages[sentMidiMessages.length - 1];
        assertEqual(enc4Msg[5], 16, 'NRPN param number is 16 (LAY_ENC4_ASSIGN)');
        assertEqual(enc4Msg[8], 59, 'NRPN value is 59');

        // 4b. Live Sync transmits NRPN directly (non-destructive RAM tweak)
        app.midi.liveSync = true;
        const countBefore = sentMidiMessages.length;
        app.onParameterChanged('OSC1_SHAPE', 42);
        assertEqual(sentMidiMessages.length, countBefore + 1, 'sendParameter sends NRPN when liveSync is true');

        // 4c. When Live Sync is disabled, parameter edits do not transmit NRPN
        app.midi.liveSync = false;
        app.onParameterChanged('OSC1_SHAPE', 50);
        assertEqual(sentMidiMessages.length, countBefore + 1, 'sendParameter does not transmit when liveSync is false');

        // 5. In-place copy between Part A and Part B
        const originalTimbreB = app.timbreB;
        app.activeSlot = 0;
        app.timbreA.name = 'PART_A';
        app.timbreB.rawData = app.timbreA.rawData;
        assertEqual(app.timbreB, originalTimbreB, 'timbreB instance identity preserved during Part copy');
        assertEqual(app.timbreB.name, 'PART_A', 'timbreB received name from Part A');
        app.timbreA.name = 'MODIFIED';
        assertEqual(app.timbreB.name, 'PART_A', 'timbreA and timbreB have independent rawData buffers');
    });

    await runSection('\n--- [15] Web MIDI Chrome Compatibility, Channel Routing & Live Sync Fetch Tests ---', async () => {
        // 1. MidiManager defaults baseChannel to 14 (Ch 15) and routes Part A/B without clobbering Ch 1
        const midi = new MidiManager();
        midi.midiAccess = {
            inputs: new Map([['in-1', { id: 'in-1', name: 'MicroMonsta 2', removeEventListener: () => { }, addEventListener: () => { } }]]),
            outputs: new Map([['out-1', { id: 'out-1', name: 'MicroMonsta 2' }]])
        };
        midi.autoSelectPorts();
        assertEqual(midi.baseChannel, 14, 'Default baseChannel stays 14 (Channel 15) on MM2');
        assertEqual(midi.targetChannel, 14, 'targetChannel for Part A is 14 (Ch 15)');
        midi.activeSlot = 1;
        assertEqual(midi.targetChannel, 15, 'targetChannel for Part B is 15 (Ch 16)');

        // 2. Saved port preference & MM2 port auto-selection
        const defaultMidi = new MidiManager();
        defaultMidi.midiAccess = {
            inputs: new Map([
                ['gen-in', { id: 'gen-in', name: 'Keyboard USB', removeEventListener: () => { }, addEventListener: () => { } }],
                ['mm2-in', { id: 'mm2-in', name: 'MicroMonsta 2', removeEventListener: () => { }, addEventListener: () => { } }]
            ]),
            outputs: new Map([
                ['gen-out', { id: 'gen-out', name: 'Speakers MIDI' }],
                ['mm2-out', { id: 'mm2-out', name: 'MicroMonsta 2' }]
            ])
        };
        defaultMidi.autoSelectPorts();
        assertEqual(defaultMidi.inPort.id, 'mm2-in', 'Auto-selects MM2 input port when no user preference is saved');
        assertEqual(defaultMidi.outPort.id, 'mm2-out', 'Auto-selects MM2 output port when no user preference is saved');

        const userSelectedMidi = new MidiManager();
        userSelectedMidi.savedInPortName = 'Keyboard USB';
        userSelectedMidi.midiAccess = {
            inputs: new Map([
                ['gen-in', { id: 'gen-in', name: 'Keyboard USB', removeEventListener: () => { }, addEventListener: () => { } }],
                ['mm2-in', { id: 'mm2-in', name: 'MicroMonsta 2', removeEventListener: () => { }, addEventListener: () => { } }]
            ]),
            outputs: new Map([
                ['gen-out', { id: 'gen-out', name: 'Speakers MIDI' }],
                ['mm2-out', { id: 'mm2-out', name: 'MicroMonsta 2' }]
            ])
        };
        userSelectedMidi.autoSelectPorts();
        assertEqual(userSelectedMidi.inPort.id, 'gen-in', 'Preserves user-selected non-MM2 input port even when MM2 is connected');
        assertEqual(userSelectedMidi.outPort.id, 'mm2-out', 'Still auto-selects MM2 output port when no output preference is saved');

        // 2b. Verify no greedy auto-selection when only generic/virtual ports exist
        const genericOnlyMidi = new MidiManager();
        genericOnlyMidi.midiAccess = {
            inputs: new Map([['thru-in', { id: 'thru-in', name: 'Midi Through Port-0', removeEventListener: () => { }, addEventListener: () => { } }]]),
            outputs: new Map([['thru-out', { id: 'thru-out', name: 'Midi Through Port-0' }]])
        };
        genericOnlyMidi.savedInPortName = '';
        genericOnlyMidi.savedOutPortName = '';
        genericOnlyMidi.autoSelectPorts();
        assertEqual(genericOnlyMidi.inPort, null, 'Does not auto-select generic/virtual input port when no MM2 is connected');
        assertEqual(genericOnlyMidi.outPort, null, 'Does not auto-select generic/virtual output port when no MM2 is connected');

        // 3. App Live Sync & Fetch status transitions
        const app = new App();
        let sentSysEx = null;
        app.midi.inPort = { id: 'in-1', name: 'MicroMonsta 2' };
        app.midi.outPort = {
            id: 'out-1',
            name: 'MicroMonsta 2',
            send: (buf) => { sentSysEx = Array.from(buf); }
        };
        app.midi.hardwareResponsive = true;
        app.midi.liveSync = true;
        app.updateSyncStatus('synced');
        assertEqual(app.syncStatus, 'synced', 'Initial status is synced');

        // Trigger fetchActiveProgram with Live Sync enabled
        app.fetchActiveProgram(0);
        assertEqual(app.syncStatus, 'fetching', 'fetchActiveProgram sets status to fetching');
        assert(sentSysEx !== null && sentSysEx[6] === 0x41, 'Transmitted SysEx fetch request for Part A');

        // Simulate incoming hardware program dump response
        const dummyProg = new MM2Program();
        dummyProg.name = 'FETCHED';
        app.midi.emit('program-received', { program: dummyProg, slot: 0 });
        assertEqual(app.syncStatus, 'synced', 'Receiving hardware dump restores syncStatus to synced');
        assertEqual(app.timbreA.name, 'FETCHED', 'timbreA loaded fetched program data');

        // 4. Live Sync parameter tweak status transition
        app.onParameterChanged('OSC1_SHAPE', 99);
        assertEqual(app.syncStatus, 'streaming', 'Parameter tweak sets status to streaming');
    });

    await runSection('\n--- [16] Hardware Knob Tweak (CC & NRPN) & Multi-Packet SysEx Stream Reassembly Tests ---', async () => {
        const app = new App();
        const midi = app.midi;
        midi.baseChannel = 14; // Channel 15 (0-indexed 14)

        // 1. Multi-packet SysEx chunk reassembly (simulating CoreMIDI USB-MIDI packet fragmentation)
        const fullDump = new Uint8Array(INIT_PROGRAM_BYTES);
        // Modify name in dump to "CHUNKED"
        const nameBytes = new TextEncoder().encode('CHUNKED ');
        fullDump.set(nameBytes, 8);
        fullDump[51] = 0;   // Cutoff MSB
        fullDump[52] = 120; // Cutoff LSB = 120
        fullDump[53] = 45;  // Reso = 45

        let capturedProgram = null;
        midi.on('program-received', ({ program }) => {
            capturedProgram = program;
        });

        // Split the 216-byte dump into chunks of 11 bytes (20 chunks total)
        const chunkSize = 11;
        for (let i = 0; i < fullDump.length; i += chunkSize) {
            const chunk = fullDump.subarray(i, Math.min(i + chunkSize, fullDump.length));
            midi.onMidiMessage({ data: chunk, timeStamp: Date.now() });
        }

        assert(capturedProgram !== null, 'Reassembled multi-chunk SysEx dump successfully');
        assertEqual(capturedProgram.name, 'CHUNKED', 'Captured program name matches chunked payload');
        assertEqual(capturedProgram.getValue('FILTER_FREQ'), 120, 'Captured program cutoff is 120');
        assertEqual(capturedProgram.getValue('FILTER_RESO'), 45, 'Captured program resonance is 45');
        assertEqual(app.activeTimbre.getValue('FILTER_FREQ'), 120, 'app.activeTimbre cutoff updated to 120 on SysEx receipt');

        // 2. Incoming Standard MIDI CC from MM2 hardware (Cutoff = CC 74 on Ch 15: 0xBE)
        // Per v3.1 MIDI_CC_NRPN spec: min + Math.floor(64 * (255 - 0) / 127) = 128
        midi.onMidiMessage({ data: new Uint8Array([0xBE, 74, 64]), timeStamp: Date.now() });
        assertEqual(app.activeTimbre.getValue('FILTER_FREQ'), 128, 'Incoming CC 74 updated activeTimbre FILTER_FREQ to 128');

        // 3. Incoming Standard MIDI CC for Resonance (CC 71 = 80)
        midi.onMidiMessage({ data: new Uint8Array([0xBE, 71, 80]), timeStamp: Date.now() });
        assertEqual(app.activeTimbre.getValue('FILTER_RESO'), 80, 'Incoming CC 71 updated activeTimbre FILTER_RESO to 80');

        // 4. Incoming Standard MIDI CC for Osc 1 Shape (CC 39 = 55)
        midi.onMidiMessage({ data: new Uint8Array([0xBE, 39, 55]), timeStamp: Date.now() });
        assertEqual(app.activeTimbre.getValue('OSC1_SHAPE'), 55, 'Incoming CC 39 updated activeTimbre OSC1_SHAPE to 55');

        // 5. Incoming NRPN message sequence (OSC1_TUNE = NRPN 29, set to 76 semitones [+12])
        // NRPN MSB (CC 99) = 0, NRPN LSB (CC 98) = 29, Data MSB (CC 6) = 76
        midi.onMidiMessage({ data: new Uint8Array([0xBE, 99, 0]), timeStamp: Date.now() });
        midi.onMidiMessage({ data: new Uint8Array([0xBE, 98, 29]), timeStamp: Date.now() });
        midi.onMidiMessage({ data: new Uint8Array([0xBE, 6, 76]), timeStamp: Date.now() });
        assertEqual(app.activeTimbre.getValue('OSC1_TUNE'), 76, 'Incoming NRPN 29 updated activeTimbre OSC1_TUNE to 76');

        // 6. Oscillator auto-tab switching when tweaking Osc 3 on hardware
        app.selectedOsc = 1;
        // Tweaking Osc 3 shape via CC 45 = 90
        midi.onMidiMessage({ data: new Uint8Array([0xBE, 45, 90]), timeStamp: Date.now() });
        assertEqual(app.activeTimbre.getValue('OSC3_SHAPE'), 90, 'Incoming CC 45 updated activeTimbre OSC3_SHAPE to 90');
        assertEqual(app.selectedOsc, 3, 'Auto-switched active oscillator tab to Osc 3 on hardware tweak');
    });

    await runSection('\n--- [24] Timbral Mode Detection from MM2 Hardware ---', async () => {
        const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
        const makeProbeApp = (staleMode, timeoutMs = 20) => {
            const probeApp = new App();
            const sent = [];
            probeApp.midi.outPort = { name: 'Mock MM2', send: (bytes) => sent.push(Array.from(bytes)) };
            probeApp.modeProbeTimeoutMs = timeoutMs;
            probeApp.setTimbralMode(staleMode);
            return { probeApp, sent };
        };
        const partA = new MM2Program();
        partA.name = 'PART_A';
        const partB = new MM2Program();
        partB.name = 'PART_B';

        // 1. Monotimbral hardware: Part B request goes unanswered, so a stale bitimbral flag is corrected
        const mono = makeProbeApp('bitimbral');
        mono.probeApp.fetchActiveProgram(0);
        mono.probeApp.midi.emit('program-received', { program: partA, slot: 0 });
        await wait(250);
        assert(mono.sent.some(m => m[6] === 0x42), 'Part B is probed after reading Part A');
        assertEqual(mono.probeApp.synthTimbralMode, 'monotimbral', 'No Part B reply detects monotimbral mode');

        // 2. Two-layer hardware: Part B reply switches a stale mono flag to bitimbral without touching the editor's Part B
        const bi = makeProbeApp('monotimbral', 500);
        bi.probeApp.timbreB.name = 'EDITOR_B';
        bi.probeApp.fetchActiveProgram(0);
        bi.probeApp.midi.emit('program-received', { program: partA, slot: 0 });
        await wait(200);
        bi.probeApp.midi.emit('program-received', { program: partB, slot: 1 });
        await wait(60);
        assertEqual(bi.probeApp.synthTimbralMode, 'bitimbral', 'Part B reply detects bitimbral mode');
        assertEqual(bi.probeApp.timbreB.name, 'EDITOR_B', 'Mode probe leaves the editor Part B untouched');

        // 3. Initial detection also loads Part B into the editor
        const detect = makeProbeApp('monotimbral', 500);
        detect.probeApp.fetchActiveProgram(0, { probe: 'load' });
        detect.probeApp.midi.emit('program-received', { program: partA, slot: 0 });
        await wait(200);
        detect.probeApp.midi.emit('program-received', { program: partB, slot: 1 });
        await wait(60);
        assertEqual(detect.probeApp.synthTimbralMode, 'bitimbral', 'Initial detection finds bitimbral mode');
        assertEqual(detect.probeApp.timbreB.name, 'PART_B', 'Initial detection loads Part B into the editor');

        // 4. Fetching Part B directly never triggers a probe
        const direct = makeProbeApp('monotimbral');
        direct.probeApp.fetchActiveProgram(1);
        assertEqual(direct.probeApp._pendingProbe, null, 'Fetching Part B does not schedule a mode probe');
        clearTimeout(direct.probeApp._fetchTimeout);
    });

    await runSection('\n--- [25] Live Sync UI & Fetch/Push Inactivity Tests ---', async () => {
        const testApp = new App();
        const btnLiveSync = document.createElement('button');
        btnLiveSync.id = 'btn-prog-live-sync';
        btnLiveSync.className = 'btn-param-toggle btn-live-sync';
        btnLiveSync.innerHTML = '<span class="toggle-label">Live Sync</span><span class="toggle-state-badge">OFF</span>';
        document.registerMockElement('btn-prog-live-sync', btnLiveSync);

        const btnFetch = document.createElement('button');
        btnFetch.id = 'btn-prog-fetch';
        document.registerMockElement('btn-prog-fetch', btnFetch);

        const btnPush = document.createElement('button');
        btnPush.id = 'btn-prog-push';
        document.registerMockElement('btn-prog-push', btnPush);

        // When disconnected / unverified, Live Sync toggle and Fetch/Push buttons are disabled
        testApp.updateLiveSyncUI();
        assertEqual(btnFetch.disabled, true, 'Fetch button disabled when hardware is disconnected');
        assertEqual(btnPush.disabled, true, 'Push button disabled when hardware is disconnected');
        assertEqual(btnLiveSync.disabled, true, 'Live sync button is disabled when hardware is disconnected');
        assertEqual(btnLiveSync.classList.contains('active'), false, 'Live sync button remains inactive when disconnected');
        assertEqual(btnLiveSync.getAttribute('aria-pressed'), 'false', 'Live sync button aria-pressed is false when disconnected');

        // Simulate verified good hardware connection
        testApp.midi.inPort = { id: 'in-1', name: 'MicroMonsta 2' };
        testApp.midi.outPort = { id: 'out-1', name: 'MicroMonsta 2' };
        testApp.midi.hardwareResponsive = true;

        // Initially Live Sync is false
        testApp.midi.liveSync = false;
        testApp.updateLiveSyncUI();
        assertEqual(btnLiveSync.disabled, false, 'Live sync button enabled when connection is good');
        assertEqual(btnFetch.disabled, false, 'Fetch button enabled when Live Sync is false');
        assertEqual(btnPush.disabled, false, 'Push button enabled when Live Sync is false');
        assertEqual(btnLiveSync.classList.contains('active'), false, 'Live sync button is inactive');

        // Turn Live Sync on
        testApp.midi.liveSync = true;
        testApp.updateLiveSyncUI();
        assertEqual(btnFetch.disabled, true, 'Fetch button disabled when Live Sync is true');
        assertEqual(btnPush.disabled, true, 'Push button disabled when Live Sync is true');
        assertEqual(btnLiveSync.classList.contains('active'), true, 'Live sync button is active');
        assertEqual(btnLiveSync.getAttribute('aria-pressed'), 'true', 'Live sync button aria-pressed is true');
        assertEqual(btnLiveSync.querySelector('.toggle-state-badge').textContent, 'ON', 'Live sync state badge updates to ON');

        // If connection drops while Live Sync is active, Live Sync auto-disables
        testApp.midi.hardwareResponsive = false;
        testApp.updateConnectionStatus();
        assertEqual(testApp.midi.liveSync, false, 'Live Sync automatically turns off if hardware becomes unresponsive');
        assertEqual(btnFetch.disabled, true, 'Fetch button disables when hardware becomes unresponsive');
        assertEqual(btnPush.disabled, true, 'Push button disables when hardware becomes unresponsive');
        assertEqual(btnLiveSync.disabled, true, 'Live sync button disables when hardware becomes unresponsive');
        assertEqual(btnLiveSync.classList.contains('active'), false, 'Live sync button deactivates when hardware becomes unresponsive');
        assertEqual(btnLiveSync.querySelector('.toggle-state-badge').textContent, 'OFF', 'Live sync state badge resets to OFF');
        document.registerMockElement('btn-prog-live-sync', null);
    });

    await runSection('\n--- [33] Timbral Mode Monotimbral Protection Tests ---', async () => {
        const monoApp = new App();
        monoApp.setTimbralMode('monotimbral');
        assertEqual(monoApp.synthTimbralMode, 'monotimbral', 'App initialized in monotimbral mode');

        // 1. Probing Part B sets lastFetchedSlot to 1, but timeout resets lastFetchedSlot to 0
        monoApp.midi.outPort = { name: 'Mock MM2', send: () => { } };
        monoApp.modeProbeTimeoutMs = 30;
        monoApp.probeTimbralMode();
        assertEqual(monoApp.midi.lastFetchedSlot, 1, 'lastFetchedSlot set to 1 during mode probe');
        assert(monoApp._modeProbe !== null, '_modeProbe active');

        // Wait for probe timeout
        await new Promise(r => setTimeout(r, 50));
        assertEqual(monoApp._modeProbe, null, '_modeProbe cleared after timeout');
        assertEqual(monoApp.synthTimbralMode, 'monotimbral', 'Mode remains monotimbral after probe timeout');
        assertEqual(monoApp.midi.lastFetchedSlot, 0, 'lastFetchedSlot reset to 0 after probe timeout');

        // 2. Incoming hardware dump with targetCmd=3 after timeout is routed to slot 0
        const hwDump = new Uint8Array(INIT_PROGRAM_BYTES);
        let receivedSlot = null;
        monoApp.midi.on('program-received', ({ slot }) => { receivedSlot = slot; });
        monoApp.midi.onMidiMessage({ data: hwDump, timeStamp: Date.now() });

        assertEqual(receivedSlot, 0, 'Subsequent incoming dump routed to slot 0, not stuck on slot 1');
        assertEqual(monoApp.synthTimbralMode, 'monotimbral', 'Mode remains monotimbral');

        // 3. Consuming a Part B fetch resets lastFetchedSlot to 0
        monoApp.midi.lastFetchedSlot = 1;
        monoApp.midi.handleCompleteSysEx(hwDump);
        assertEqual(monoApp.midi.lastFetchedSlot, 0, 'lastFetchedSlot consumed and reset to 0');
    });

    await runSection('\n--- [40] Push Confirmation App Dialog Tests ---', async () => {
        const pushApp = new App();
        const pushMidi = pushApp.midi;
        pushMidi.saveSettings = () => { };
        pushApp.showNotification = () => { };
        let switchedView = null;
        pushApp.switchView = (v) => { switchedView = v; };

        // 1. Missing outPort shows notification and switches to settings without browser alert
        pushMidi.outPort = null;
        const noPortResult = await pushApp.confirmAndSendProgram();
        assertEqual(noPortResult, false, 'confirmAndSendProgram returns false when outPort is missing');
        assertEqual(switchedView, 'settings', 'confirmAndSendProgram switches to settings when outPort is missing');

        // 2. App dialog confirm / cancel / v2 incompatibility note
        let sentCount = 0;
        pushMidi.inPort = { id: 'mm2-in', name: 'MicroMonsta 2' };
        pushMidi.outPort = { id: 'mm2-out', name: 'MicroMonsta 2', send: () => { sentCount++; } };
        pushMidi.hardwareResponsive = true;
        pushApp.activeSlot = 0;
        pushApp.activeTimbre.name = 'PAD_TEST';
        pushApp.updateSyncStatus('modified');

        const mockDesc = { textContent: '' };
        const mockIncompat = { textContent: '', style: { display: 'none' } };
        let nextReturnValue = 'cancel';
        const listeners = {};
        const mockPushDialog = {
            open: false,
            returnValue: '',
            addEventListener: (ev, fn) => { listeners[ev] = fn; },
            removeEventListener: (ev, fn) => { if (listeners[ev] === fn) delete listeners[ev]; },
            showModal: () => {
                mockPushDialog.returnValue = nextReturnValue;
                if (listeners.close) listeners.close();
            }
        };
        document.registerMockElement('push-confirm-dialog', mockPushDialog);
        document.registerMockElement('push-confirm-desc', mockDesc);

        nextReturnValue = 'cancel';
        const cancelResult = await pushApp.confirmAndSendProgram();
        assertEqual(cancelResult, false, 'Canceling push-confirm-dialog returns false');
        assertEqual(sentCount, 0, 'Canceling push-confirm-dialog does not send MIDI SysEx');
        assert(mockDesc.textContent.includes('PAD_TEST'), 'Push dialog description includes patch name');
        assert(mockDesc.textContent.includes('Layer A'), 'Push dialog description includes layer name');

        // Confirm in supported v3.1+ mode sends SysEx
        nextReturnValue = 'confirm';
        const confirmResult = await pushApp.confirmAndSendProgram();
        assertEqual(confirmResult, true, 'Confirming push-confirm-dialog returns true');
        assertEqual(sentCount, 1, 'Confirming push-confirm-dialog sends MIDI SysEx');
        assertEqual(pushApp.syncStatus, 'synced', 'Confirming push updates syncStatus to synced');

        // Outdated v2.x or v3.0 hardware blocks push and redirects to updater dialog
        let updateDialogOpened = 0;
        const mockUpdateDlg = {
            open: false,
            returnValue: '',
            addEventListener: (ev, fn) => { listeners[`upd_${ev}`] = fn; },
            removeEventListener: (ev, fn) => { if (listeners[`upd_${ev}`] === fn) delete listeners[`upd_${ev}`]; },
            showModal: () => {
                updateDialogOpened++;
                mockUpdateDlg.returnValue = 'dismiss';
                if (listeners.upd_close) listeners.upd_close();
            }
        };
        const mockUpdateDesc = { textContent: '', style: {} };
        document.registerMockElement('fw-update-required-dialog', mockUpdateDlg);
        document.registerMockElement('fw-update-dialog-desc', mockUpdateDesc);

        pushMidi.detectedFirmwareVersion = 2;
        pushMidi.detectedFirmwareProfile = 'v2';
        const blockedV2 = await pushApp.confirmAndSendProgram();
        assertEqual(blockedV2, false, 'Outdated v2 hardware blocks confirmAndSendProgram');
        assertEqual(sentCount, 1, 'Outdated v2 hardware does not transmit SysEx');
        assertEqual(updateDialogOpened, 1, 'Outdated v2 hardware opens fw-update-required-dialog');
        assert(mockUpdateDesc.textContent.includes('v2.x'), 'Update dialog mentions detected v2.x firmware');

        pushMidi.detectedFirmwareVersion = 3;
        pushMidi.detectedFirmwareProfile = 'v3.0';
        const blockedV30 = await pushApp.confirmAndSendProgram();
        assertEqual(blockedV30, false, 'Outdated v3.0 hardware blocks confirmAndSendProgram');
        assertEqual(sentCount, 1, 'Outdated v3.0 hardware does not transmit SysEx');
        assertEqual(updateDialogOpened, 2, 'Outdated v3.0 hardware opens fw-update-required-dialog');
        assert(mockUpdateDesc.textContent.includes('v3.0'), 'Update dialog mentions detected v3.0 firmware');

        document.registerMockElement('push-confirm-dialog', null);
        document.registerMockElement('push-confirm-desc', null);
        document.registerMockElement('fw-update-required-dialog', null);
        document.registerMockElement('fw-update-dialog-desc', null);
    });

    await runSection('\n--- [41] Connection Sync Prompt Tests ---', async () => {
        const connApp = new App();
        const connMidi = connApp.midi;
        connMidi.saveSettings = () => { };
        connApp.showNotification = () => { };
        const promptCalls = [];
        connApp.promptReconnectSync = (opts) => { promptCalls.push(opts || {}); };

        // 1. Initial MM2 detection prompts instead of auto-fetching
        connMidi.emit('mm2-detected', { inPort: { name: 'MicroMonsta 2' }, outPort: { name: 'MicroMonsta 2' } });
        assertEqual(promptCalls.length, 1, 'Initial mm2-detected triggers sync prompt');
        assertEqual(promptCalls[0].isReconnect, false, 'Initial mm2-detected passes isReconnect=false');
        assert(!connApp._fetchTimeout, 'Initial mm2-detected does not start blind auto-fetch');

        // 2. Subsequent MM2 detection (reconnect) prompts with isReconnect=true
        connMidi.emit('mm2-detected', { inPort: { name: 'MicroMonsta 2' }, outPort: { name: 'MicroMonsta 2' } });
        assertEqual(promptCalls.length, 2, 'Reconnect mm2-detected triggers sync prompt');
        assertEqual(promptCalls[1].isReconnect, true, 'Reconnect mm2-detected passes isReconnect=true');

        // 3. Generic (non-MM2) dual-port connection also prompts
        const genApp = new App();
        const genMidi = genApp.midi;
        genMidi.saveSettings = () => { };
        genApp.showNotification = () => { };
        const genPromptCalls = [];
        genApp.promptReconnectSync = (opts) => { genPromptCalls.push(opts || {}); };

        genMidi.inPort = { id: 'gen-in', name: 'USB MIDI In' };
        genMidi.outPort = null;
        genMidi.emit('port-change', { type: 'input', port: genMidi.inPort });
        assertEqual(genPromptCalls.length, 0, 'Single input port does not trigger connection prompt');

        genMidi.outPort = { id: 'gen-out', name: 'USB MIDI Out' };
        genMidi.emit('port-change', { type: 'output', port: genMidi.outPort });
        assertEqual(genPromptCalls.length, 1, 'Dual generic ports trigger connection sync prompt');

        // Disconnecting and reconnecting generic ports prompts again
        genMidi.outPort = null;
        genMidi.emit('port-change', { type: 'output', port: null });
        genMidi.outPort = { id: 'gen-out', name: 'USB MIDI Out' };
        genMidi.emit('port-change', { type: 'output', port: genMidi.outPort });
        assertEqual(genPromptCalls.length, 2, 'Reconnecting generic ports triggers connection sync prompt again');
        assertEqual(genPromptCalls[1].isReconnect, true, 'Reconnecting generic ports passes isReconnect=true');

        // 4. Follower tab does not prompt on port-change
        const folApp = new App();
        folApp.midi.saveSettings = () => { };
        folApp.showNotification = () => { };
        folApp.tabSync = { isLeader: false, isFollower: true, requestLeaderState: () => { } };
        let folPrompted = false;
        folApp.promptReconnectSync = () => { folPrompted = true; };
        folApp.midi.inPort = { id: 'gen-in', name: 'USB MIDI In' };
        folApp.midi.outPort = { id: 'gen-out', name: 'USB MIDI Out' };
        folApp.midi.emit('port-change', { type: 'output', port: folApp.midi.outPort });
        assertEqual(folPrompted, false, 'Follower tab does not prompt on port-change');
    });

    await runSection('\n--- [42] Unified Fetch/Push/Ignore Sync Dialog Tests ---', async () => {
        const syncApp = new App();
        const syncMidi = syncApp.midi;
        syncMidi.saveSettings = () => { };
        syncApp.showNotification = () => { };

        const titleEl = { textContent: '' };
        const descEl = { textContent: '' };
        const fetchEl = { textContent: '' };
        const pushEl = { textContent: '' };
        const ignoreBtn = { textContent: '' };
        let nextChoice = 'ignore';
        const syncListeners = {};
        const mockSyncDialog = {
            open: false,
            returnValue: '',
            addEventListener: (ev, fn) => { syncListeners[ev] = fn; },
            removeEventListener: (ev, fn) => { if (syncListeners[ev] === fn) delete syncListeners[ev]; },
            showModal: () => {
                mockSyncDialog.returnValue = nextChoice;
                if (syncListeners.close) syncListeners.close();
            }
        };

        document.registerMockElement('sync-action-dialog', mockSyncDialog);
        document.registerMockElement('sync-action-title', titleEl);
        document.registerMockElement('sync-action-desc', descEl);
        document.registerMockElement('sync-action-fetch-detail', fetchEl);
        document.registerMockElement('sync-action-push-detail', pushEl);
        document.registerMockElement('sync-action-ignore-btn', ignoreBtn);

        let fetchCount = 0;
        let pushAllCount = 0;
        let probeCount = 0;
        syncApp.fetchActiveProgram = () => { fetchCount++; syncApp.updateSyncStatus('fetching'); };
        syncApp.pushAllPartsToHardware = () => { pushAllCount++; };
        syncMidi.probeHardware = () => { probeCount++; return true; };

        // 1. promptReconnectSync uses unified dialog for ignore / fetch / push
        syncMidi.inPort = { id: 'mm2-in', name: 'MicroMonsta 2' };
        syncMidi.outPort = { id: 'mm2-out', name: 'MicroMonsta 2', send: () => { } };
        nextChoice = 'ignore';
        await syncApp.promptReconnectSync({ isReconnect: false, portName: 'MicroMonsta 2' });
        assertEqual(fetchCount, 0, 'Connection sync ignore does not fetch');
        assertEqual(pushAllCount, 0, 'Connection sync ignore does not push');
        assertEqual(probeCount, 1, 'Connection sync ignore probes hardware to exit Standby');
        assertEqual(titleEl.textContent, 'MicroMonsta 2 Connected', 'Initial connection title set');
        assertEqual(ignoreBtn.textContent, 'Ignore', 'Ignore button label is consistent');

        syncApp._isPromptingSync = false;
        nextChoice = 'fetch';
        await syncApp.promptReconnectSync({ isReconnect: true, portName: 'MicroMonsta 2' });
        assertEqual(fetchCount, 1, 'Connection sync fetch triggers fetchActiveProgram');
        assertEqual(titleEl.textContent, 'MicroMonsta 2 Reconnected', 'Reconnect title set');

        syncApp._isPromptingSync = false;
        nextChoice = 'push';
        await syncApp.promptReconnectSync({ isReconnect: true, portName: 'MicroMonsta 2' });
        assertEqual(pushAllCount, 1, 'Connection sync push triggers pushAllPartsToHardware');

        // 2. Live sync toggle uses the same unified sync-action-dialog (when HW differs or check times out)
        syncMidi.inPort = { id: 'mm2-in', name: 'MicroMonsta 2' };
        syncMidi.outPort = { id: 'mm2-out', name: 'MicroMonsta 2', send: () => { } };
        syncMidi.hardwareResponsive = true;
        syncMidi.requestProgramDump = async () => null;
        const btnLiveSync = document.createElement('button');
        btnLiveSync.id = 'btn-prog-live-sync';
        btnLiveSync.className = 'btn-param-toggle btn-live-sync';
        btnLiveSync.innerHTML = '<span class="toggle-label">Live Sync</span><span class="toggle-state-badge">OFF</span>';
        document.registerMockElement('btn-prog-live-sync', btnLiveSync);

        // Minimal mock elements needed by buildEditorUI
        syncApp.setupProgramBar();

        // Ignore keeps liveSync disabled
        nextChoice = 'ignore';
        await btnLiveSync.onclick();
        assertEqual(syncMidi.liveSync, false, 'Live sync ignore keeps liveSync disabled');

        // Dismissing (e.g. Esc -> null) also keeps liveSync disabled
        nextChoice = null;
        await btnLiveSync.onclick();
        assertEqual(syncMidi.liveSync, false, 'Live sync cancel/Esc keeps liveSync disabled');

        // Fetch defers enabling liveSync until program-received completes
        nextChoice = 'fetch';
        await btnLiveSync.onclick();
        assertEqual(syncMidi.liveSync, false, 'Live sync fetch does not enable liveSync before fetch completes');
        assertEqual(fetchCount, 2, 'Live sync fetch triggers fetchActiveProgram');
        syncMidi.emit('program-received', { program: new MM2Program(), slot: 0, isProbe: false });
        assertEqual(syncMidi.liveSync, true, 'Live sync fetch enables liveSync after program-received');

        // Failed fetch (connection-lost) keeps liveSync disabled
        syncApp._setLiveSyncState(false);
        nextChoice = 'fetch';
        await btnLiveSync.onclick();
        syncMidi.emit('connection-lost', { port: syncMidi.outPort, type: 'output' });
        assertEqual(syncMidi.liveSync, false, 'Live sync stays disabled when fetch fails');

        // Disable and test Push
        syncApp._setLiveSyncState(false);
        let sentProgCount = 0;
        syncMidi.outPort.send = () => { sentProgCount++; };
        nextChoice = 'push';
        await btnLiveSync.onclick();
        assertEqual(syncMidi.liveSync, true, 'Live sync push enables liveSync');
        assertEqual(sentProgCount, 1, 'Live sync push sends active program to MM2');

        // Cleanup
        document.registerMockElement('sync-action-dialog', null);
        document.registerMockElement('sync-action-title', null);
        document.registerMockElement('sync-action-desc', null);
        document.registerMockElement('sync-action-fetch-detail', null);
        document.registerMockElement('sync-action-push-detail', null);
        document.registerMockElement('sync-action-ignore-btn', null);
        document.registerMockElement('btn-prog-live-sync', null);
    });

    await runSection('\n--- [43] MIDI Input Port Selection Verification Tests ---', async () => {
        const inApp = new App();
        const inMidi = inApp.midi;
        inMidi.saveSettings = () => { };
        inApp.showNotification = () => { };

        const portIn1 = { id: 'in-1', name: 'Port In 1', state: 'connected', addEventListener: () => { }, removeEventListener: () => { } };
        const portIn2 = { id: 'in-2', name: 'Port In 2', state: 'connected', addEventListener: () => { }, removeEventListener: () => { } };
        const portOut = { id: 'out-1', name: 'Port Out 1', state: 'connected', send: () => { } };

        inMidi.midiAccess = {
            inputs: new Map([['in-1', portIn1], ['in-2', portIn2]]),
            outputs: new Map([['out-1', portOut]])
        };
        inMidi.outPort = portOut;

        let probeCount = 0;
        inMidi.probeHardware = () => { probeCount++; return true; };

        const selIn = document.createElement('select');
        selIn.id = 'settings-midi-in';
        document.registerMockElement('settings-midi-in', selIn);

        inApp.buildSettingsUI();

        // 1. Selecting a new MIDI Input port probes hardware to verify it works
        selIn.value = 'in-1';
        selIn.onchange();
        assertEqual(inMidi.inPort && inMidi.inPort.id, 'in-1', 'inPort updated to in-1');
        assertEqual(probeCount, 1, 'Selecting new MIDI Input port triggers probeHardware');

        // 2. Selecting the same port again does not trigger a redundant probe
        selIn.onchange();
        assertEqual(probeCount, 1, 'Re-selecting same MIDI Input port does not trigger redundant probe');

        // 3. Switching to a different MIDI Input port triggers a new probe
        selIn.value = 'in-2';
        selIn.onchange();
        assertEqual(inMidi.inPort && inMidi.inPort.id, 'in-2', 'inPort updated to in-2');
        assertEqual(probeCount, 2, 'Switching to a different MIDI Input port triggers probeHardware');

        // 4. Clearing the MIDI Input port does not trigger a probe
        selIn.value = '';
        selIn.onchange();
        assertEqual(inMidi.inPort, null, 'inPort cleared to null');
        assertEqual(probeCount, 2, 'Clearing MIDI Input port does not trigger probeHardware');

        document.registerMockElement('settings-midi-in', null);
    });

    await runSection('\n--- [44] Sync Status Recovery on Connection Restored Tests ---', async () => {
        const recApp = new App();
        const recMidi = recApp.midi;
        recMidi.saveSettings = () => { };
        recMidi.liveSync = false;
        recApp.showNotification = () => { };
        recMidi.inPort = { id: 'in-1', name: 'MicroMonsta 2' };
        recMidi.outPort = { id: 'out-1', name: 'MicroMonsta 2' };

        // 1. After sync failed, hardware becoming responsive clears 'failed' status
        recApp.updateSyncStatus('failed');
        recMidi.markHardwareResponsive(true);
        assertEqual(recApp.syncStatus, 'modified', 'Sync failed clears to modified when hardware becomes responsive');

        // 2. connection-restored with both ports clears 'failed' status
        recApp.updateSyncStatus('failed');
        recMidi.emit('connection-restored', { port: recMidi.inPort, type: 'input' });
        assertEqual(recApp.syncStatus, 'modified', 'Sync failed clears on connection-restored when both ports exist');
    });

    await runSection('\n--- [45] Fetch Notification Outcome Tests ---', async () => {
        const fetchApp = new App();
        const fetchMidi = fetchApp.midi;
        fetchMidi.saveSettings = () => { };
        fetchMidi.outPort = { id: 'out-1', name: 'MicroMonsta 2', send: () => { } };
        const notifications = [];
        fetchApp.showNotification = (msg, type) => { notifications.push({ msg, type }); };

        // 1. Calling fetchActiveProgram does not emit an attempt popup
        fetchApp.fetchActiveProgram(0, { probe: false });
        assertEqual(notifications.length, 0, 'fetchActiveProgram does not show attempt popup');

        // 2. Receiving program-received emits a success popup
        fetchMidi.emit('program-received', { program: new MM2Program(), slot: 0, isProbe: false });
        assertEqual(notifications.length, 1, 'program-received emits one notification');
        assertEqual(notifications[0].type, 'success', 'program-received notification is success');
    });

    await runSection('\n--- [46] Sync Status Updates on Connection Failure Tests ---', async () => {
        const failApp = new App();
        const failMidi = failApp.midi;
        failMidi.saveSettings = () => { };
        failApp.showNotification = () => { };
        failMidi.inPort = { id: 'in-1', name: 'MicroMonsta 2' };
        failMidi.outPort = { id: 'out-1', name: 'MicroMonsta 2' };
        failMidi.markHardwareResponsive(true);

        // 1. Hardware becoming unresponsive transitions 'synced' -> 'failed'
        failApp.updateSyncStatus('synced');
        failMidi.markHardwareResponsive(false);
        assertEqual(failApp.syncStatus, 'failed', 'Sync status changes from synced to failed when hardware becomes unresponsive');

        // 2. connection-lost transitions 'synced' -> 'failed'
        failApp.updateSyncStatus('synced');
        failMidi.emit('connection-lost', { port: failMidi.outPort, type: 'output' });
        assertEqual(failApp.syncStatus, 'failed', 'Sync status changes from synced to failed on connection-lost');
    });

    await runSection('\n--- [47] Output Port Switch Connection Status Tests ---', async () => {
        const outApp = new App();
        const outMidi = outApp.midi;
        outMidi.saveSettings = () => { };
        outApp.showNotification = () => { };

        const portIn = { id: 'in-1', name: 'Port In', state: 'connected', addEventListener: () => { }, removeEventListener: () => { } };
        const badOut = { id: 'out-bad', name: 'Wrong Out', state: 'connected', send: () => { } };
        const goodOut = { id: 'out-good', name: 'Correct Out', state: 'connected', send: () => { } };

        outMidi.midiAccess = {
            inputs: new Map([['in-1', portIn]]),
            outputs: new Map([['out-bad', badOut], ['out-good', goodOut]])
        };
        outMidi.setInputPort('in-1');
        outMidi.setOutputPort('out-bad');
        outMidi.markHardwareResponsive(false);

        const statusDot = { className: '' };
        const statusText = { textContent: '', title: '' };
        document.registerMockElement('midi-status-dot', statusDot);
        document.registerMockElement('midi-status-text', statusText);

        const selOut = document.createElement('select');
        selOut.id = 'settings-midi-out';
        document.registerMockElement('settings-midi-out', selOut);

        outApp.buildSettingsUI();

        let outProbeCount = 0;
        outMidi.probeHardware = () => { outProbeCount++; return true; };

        // Switch from bad output port to good output port
        selOut.value = 'out-good';
        selOut.onchange();

        // Status should immediately reset from 'No Response' to 'Standby' (not remain stale 'No Response'), and probe
        assertEqual(outMidi.hardwareResponsive, null, 'Switching output port resets stale hardwareResponsive=false before port-change');
        assertEqual(statusText.textContent, 'Standby', 'Connection status resets from No Response to Standby on output port change');
        assertEqual(outProbeCount, 1, 'Switching to a new output port probes hardware when input port is set');

        // When probe response arrives, status becomes Connected
        outMidi.markHardwareResponsive(true);
        assertEqual(statusText.textContent, 'Connected', 'Connection status updates to Connected when new output port responds');

        document.registerMockElement('midi-status-dot', null);
        document.registerMockElement('midi-status-text', null);
        document.registerMockElement('settings-midi-out', null);
    });

    await runSection('\n--- [48] MIDI I/O Port Change Outcome Notification Tests ---', async () => {
        const ioApp = new App();
        const ioMidi = ioApp.midi;
        ioMidi.saveSettings = () => { };
        const ioNotifications = [];
        ioApp.showNotification = (msg, type) => { ioNotifications.push({ msg, type }); };

        const in1 = { id: 'in-1', name: 'USB In 1', state: 'connected', addEventListener: () => { }, removeEventListener: () => { } };
        const in2 = { id: 'in-2', name: 'USB In 2', state: 'connected', addEventListener: () => { }, removeEventListener: () => { } };
        const out1 = { id: 'out-1', name: 'USB Out 1', state: 'connected', send: () => { } };
        const out2 = { id: 'out-2', name: 'USB Out 2', state: 'connected', send: () => { } };

        ioMidi.midiAccess = {
            inputs: new Map([['in-1', in1], ['in-2', in2]]),
            outputs: new Map([['out-1', out1], ['out-2', out2]])
        };
        ioMidi.setInputPort('in-1');
        ioMidi.setOutputPort('out-1');
        ioMidi.probeHardware = () => true;

        const selIn = document.createElement('select');
        selIn.id = 'settings-midi-in';
        const selOut = document.createElement('select');
        selOut.id = 'settings-midi-out';
        document.registerMockElement('settings-midi-in', selIn);
        document.registerMockElement('settings-midi-out', selOut);

        ioApp.buildSettingsUI();

        // 1. Changing Input port does not show an attempt popup, shows success on probe-end
        ioNotifications.length = 0;
        selIn.value = 'in-2';
        selIn.onchange();
        assertEqual(ioNotifications.length, 0, 'Changing MIDI Input port does not show attempt popup');
        ioMidi.emit('probe-end', { success: true });
        assertEqual(ioNotifications.length, 1, 'Successful probe shows one notification');
        assertEqual(ioNotifications[0].type, 'success', 'Successful Input port probe shows success popup');
        assert(ioNotifications[0].msg.includes('USB In 2'), 'Success popup names the Input port');

        // 2. Changing Output port does not show an attempt popup, shows warning on hardware-timeout
        ioNotifications.length = 0;
        selOut.value = 'out-2';
        selOut.onchange();
        assertEqual(ioNotifications.length, 0, 'Changing MIDI Output port does not show attempt popup');
        ioMidi.emit('hardware-timeout', { inPort: in2, outPort: out2 });
        ioMidi.emit('probe-end', { success: false });
        assertEqual(ioNotifications.length, 1, 'Failed Output port probe shows one failure notification');
        assertEqual(ioNotifications[0].type, 'warning', 'Failed Output port probe shows warning popup');

        document.registerMockElement('settings-midi-in', null);
        document.registerMockElement('settings-midi-out', null);
    });

    await runSection('\n--- [49] Non-Connected Sync Status Invariant Tests ---', async () => {
        const mockBadge = document.createElement('div');
        mockBadge.className = 'sync-badge synced';
        document.registerMockElement('editor-sync-badge', mockBadge);

        const offApp = new App();
        const offMidi = offApp.midi;
        offMidi.saveSettings = () => { };
        offMidi.liveSync = false;
        offApp.showNotification = () => { };

        // 1. Fresh App starts offline (not synced)
        assertEqual(offApp.syncStatus, 'offline', 'Fresh App starts with syncStatus offline');

        // 2. Calling updateSyncStatus('synced') or ('streaming') while Disconnected forces 'offline'
        offApp.updateSyncStatus('synced');
        assertEqual(offApp.syncStatus, 'offline', 'Disconnected: updateSyncStatus(synced) resolves to offline');
        assertEqual(mockBadge.className, 'sync-badge offline', 'Disconnected: badge class is sync-badge offline');
        assertEqual(mockBadge.getAttribute('aria-label'), 'Not Synced (Offline)', 'Disconnected: badge aria-label is Not Synced (Offline)');
        assert(mockBadge.innerHTML.includes('<svg'), 'Disconnected: badge renders SVG icon');

        offApp.updateSyncStatus('streaming');
        assertEqual(offApp.syncStatus, 'offline', 'Disconnected: updateSyncStatus(streaming) resolves to offline');

        // 3. Partial (outPort only) cannot be synced
        offMidi.outPort = { id: 'out-1', name: 'USB Out' };
        offApp.updateSyncStatus('synced');
        assertEqual(offApp.syncStatus, 'offline', 'Partial: cannot be synced');

        // 4. Standby (both ports, hardwareResponsive === null) cannot be synced
        offMidi.inPort = { id: 'in-1', name: 'USB In' };
        offMidi.hardwareResponsive = null;
        offApp.updateSyncStatus('synced');
        assertEqual(offApp.syncStatus, 'offline', 'Standby: cannot be synced');

        // 5. No Response (hardwareResponsive === false) resolves to failed
        offMidi.hardwareResponsive = false;
        offApp.updateSyncStatus('synced');
        assertEqual(offApp.syncStatus, 'failed', 'No Response: updateSyncStatus(synced) resolves to failed');
        assertEqual(mockBadge.getAttribute('aria-label'), 'Sync Failed (Offline)', 'No Response: badge aria-label is Sync Failed (Offline)');

        // 6. Connected allows synced, then losing connection via state-change clears synced -> offline
        offMidi.hardwareResponsive = true;
        offApp.updateSyncStatus('synced');
        assertEqual(offApp.syncStatus, 'synced', 'Connected: updateSyncStatus(synced) succeeds');
        assertEqual(mockBadge.getAttribute('aria-label'), 'Synced with MM2', 'Connected: badge aria-label is Synced with MM2');

        offMidi.inPort = null;
        offMidi.hardwareResponsive = null;
        offMidi.emit('state-change');
        assertEqual(offApp.syncStatus, 'offline', 'Losing port via state-change clears synced to offline');
        assertEqual(mockBadge.className, 'sync-badge offline', 'Losing port updates badge class to sync-badge offline');
        assertEqual(mockBadge.getAttribute('aria-label'), 'Not Synced (Offline)', 'Losing port updates badge aria-label to Not Synced (Offline)');

        document.registerMockElement('editor-sync-badge', null);
    });

    await runSection('\n--- [50] Initial App Load Hardware Probe & Standby Exit Tests ---', async () => {
        // 1. App.init() probes hardware when both ports are auto-selected so Standby exits to Connected
        const initApp = new App();
        initApp.librarian.init = async () => { };
        initApp.buildEditorUI = () => { };
        initApp.buildLibrarianUI = () => { };
        initApp.buildSettingsUI = () => { };
        initApp.buildAuditionUI = () => { };
        initApp.switchView = () => { };
        initApp.showNotification = () => { };
        initApp.promptReconnectSync = async () => { };

        const statusDot = { className: '' };
        const statusText = { textContent: '', title: '' };
        document.registerMockElement('midi-status-dot', statusDot);
        document.registerMockElement('midi-status-text', statusText);

        let initProbeCount = 0;
        let sentSysEx = null;
        const mockIn = { id: 'mm2-in', name: 'MicroMonsta 2', state: 'connected', addEventListener: () => { }, removeEventListener: () => { } };
        const mockOut = {
            id: 'mm2-out',
            name: 'MicroMonsta 2',
            state: 'connected',
            send: (msg) => { sentSysEx = msg; }
        };
        initApp.midi.saveSettings = () => { };
        initApp.midi.init = async () => {
            initApp.midi.midiAccess = {
                inputs: new Map([['mm2-in', mockIn]]),
                outputs: new Map([['mm2-out', mockOut]])
            };
            initApp.midi.autoSelectPorts();
            return true;
        };
        const origProbe = initApp.midi.probeHardware.bind(initApp.midi);
        initApp.midi.probeHardware = (timeoutMs) => {
            initProbeCount++;
            return origProbe(timeoutMs);
        };

        await initApp.init();
        assertEqual(initProbeCount, 1, 'App.init() probes hardware when both MIDI I/O ports are set');
        assertEqual(statusText.textContent, 'Standby', 'Status is Standby while awaiting initial probe response');
        assert(sentSysEx && sentSysEx.length === 8, 'Initial probe dispatches SysEx fetch request');

        // Simulate MM2 replying with a valid v3 SysEx program dump
        const replyProg = new MM2Program();
        replyProg.name = 'INIT_HW';
        initApp.midi.handleCompleteSysEx(replyProg.toSysEx(0, 3));
        assertEqual(initApp.midi.hardwareResponsive, true, 'Hardware marked responsive on initial probe reply');
        assertEqual(statusText.textContent, 'Connected', 'Status transitions from Standby to Connected after initial probe reply');
        assertEqual(initApp.midi._isProbing, false, 'Probe flag cleared after reply');

        // 2. Follower tab does not probe on App.init()
        const followerInitApp = new App();
        followerInitApp.librarian.init = async () => { };
        followerInitApp.buildEditorUI = () => { };
        followerInitApp.buildLibrarianUI = () => { };
        followerInitApp.buildSettingsUI = () => { };
        followerInitApp.buildAuditionUI = () => { };
        followerInitApp.switchView = () => { };
        followerInitApp.tabSync = { isLeader: false, isFollower: true, requestLeaderState: () => { } };
        let followerProbeCount = 0;
        followerInitApp.midi.saveSettings = () => { };
        followerInitApp.midi.init = async () => {
            followerInitApp.midi.inPort = mockIn;
            followerInitApp.midi.outPort = mockOut;
            return true;
        };
        followerInitApp.midi.probeHardware = () => { followerProbeCount++; return true; };
        await followerInitApp.init();
        assertEqual(followerProbeCount, 0, 'Follower tab does not probe hardware on App.init()');

        // 3. Dismissing promptReconnectSync (choice === null) probes only when unverified
        const dismissApp = new App();
        dismissApp.midi.saveSettings = () => { };
        dismissApp.showNotification = () => { };
        dismissApp.midi.inPort = mockIn;
        dismissApp.midi.outPort = mockOut;
        let dismissProbeCount = 0;
        dismissApp.midi.probeHardware = () => { dismissProbeCount++; return true; };
        dismissApp.promptSyncAction = async () => null;

        await dismissApp.promptReconnectSync({ isReconnect: false, portName: 'MicroMonsta 2' });
        assertEqual(dismissProbeCount, 1, 'Dismissing sync dialog probes hardware when hardwareResponsive is null');

        dismissApp._isPromptingSync = false;
        dismissApp.midi.hardwareResponsive = true;
        await dismissApp.promptReconnectSync({ isReconnect: false, portName: 'MicroMonsta 2' });
        assertEqual(dismissProbeCount, 1, 'Dismissing sync dialog skips redundant probe when already Connected');

        // 4. fetchActiveProgram cancels in-flight probe so reply is not discarded
        const cancelApp = new App();
        cancelApp.midi.saveSettings = () => { };
        cancelApp.showNotification = () => { };
        cancelApp.midi.inPort = mockIn;
        cancelApp.midi.outPort = mockOut;
        cancelApp.midi.probeHardware(2500);
        assertEqual(cancelApp.midi._isProbing, true, 'Probe sets _isProbing=true');
        cancelApp.fetchActiveProgram(0);
        assertEqual(cancelApp.midi._isProbing, false, 'fetchActiveProgram cancels in-flight probe');
        clearTimeout(cancelApp._fetchTimeout);

        document.registerMockElement('midi-status-dot', null);
        document.registerMockElement('midi-status-text', null);
    });

    await runSection('\n--- [51] USB Power-On Reconnect Probe Retries & Sync Dialog Gating Tests ---', async () => {
        const gateApp = new App();
        gateApp.midi.saveSettings = () => { };
        gateApp.showNotification = () => { };
        gateApp.bindEvents();

        const fetchBtn = { disabled: false, title: '' };
        const pushBtn = { disabled: false, title: '' };
        const statusEl = { style: { display: 'none' }, textContent: '', className: '' };
        const titleEl = { textContent: '' };
        const descEl = { textContent: '' };
        const fetchDetailEl = { textContent: '' };
        const pushDetailEl = { textContent: '' };
        const ignoreBtn = { textContent: '' };
        const gateListeners = {};
        const gateDialog = {
            open: false,
            returnValue: '',
            addEventListener: (ev, fn) => { gateListeners[ev] = fn; },
            removeEventListener: (ev, fn) => { if (gateListeners[ev] === fn) delete gateListeners[ev]; },
            showModal: () => {
                gateDialog.open = true;
            }
        };

        document.registerMockElement('sync-action-dialog', gateDialog);
        document.registerMockElement('sync-action-title', titleEl);
        document.registerMockElement('sync-action-desc', descEl);
        document.registerMockElement('sync-action-fetch-detail', fetchDetailEl);
        document.registerMockElement('sync-action-push-detail', pushDetailEl);
        document.registerMockElement('sync-action-ignore-btn', ignoreBtn);
        document.registerMockElement('sync-action-fetch-btn', fetchBtn);
        document.registerMockElement('sync-action-push-btn', pushBtn);
        document.registerMockElement('sync-action-status', statusEl);

        gateApp.midi.inPort = { id: 'mm2-in', name: 'MicroMonsta 2' };
        gateApp.midi.outPort = { id: 'mm2-out', name: 'MicroMonsta 2', send: () => { } };
        gateApp.midi.hardwareResponsive = null;

        // 1. Opening reconnect dialog before MM2 responds disables Fetch/Push
        const promptPromise = gateApp.promptReconnectSync({ isReconnect: true, portName: 'MicroMonsta 2' });
        assertEqual(fetchBtn.disabled, true, 'Reconnect dialog disables Fetch while MM2 is unverified');
        assertEqual(pushBtn.disabled, true, 'Reconnect dialog disables Push while MM2 is unverified');
        assertEqual(statusEl.style.display, '', 'Reconnect dialog shows waiting status while MM2 is unverified');
        assert(statusEl.className.includes('waiting'), 'Reconnect dialog status has waiting class');

        // 2. When MM2 finishes booting and responds, Fetch/Push unlock automatically
        gateApp.midi.markHardwareResponsive(true);
        assertEqual(fetchBtn.disabled, false, 'Reconnect dialog enables Fetch once MM2 responds');
        assertEqual(pushBtn.disabled, false, 'Reconnect dialog enables Push once MM2 responds');
        assert(statusEl.className.includes('ready'), 'Reconnect dialog status transitions to ready');

        // Close dialog as ignore
        gateDialog.open = false;
        gateDialog.returnValue = 'ignore';
        if (gateListeners.close) gateListeners.close();
        await promptPromise;

        // 3. Non-reconnect promptSyncAction (e.g. Live Sync) does not gate Fetch/Push
        const livePromptPromise = gateApp.promptSyncAction({
            title: 'Enable Live Sync',
            description: 'Test',
            fetchDetail: 'Fetch',
            pushDetail: 'Push'
        });
        assertEqual(fetchBtn.disabled, false, 'Live sync dialog keeps Fetch enabled when connected');
        assertEqual(pushBtn.disabled, false, 'Live sync dialog keeps Push enabled when connected');
        assertEqual(statusEl.style.display, 'none', 'Live sync dialog hides reconnect waiting status');
        gateDialog.open = false;
        gateDialog.returnValue = 'ignore';
        if (gateListeners.close) gateListeners.close();
        await livePromptPromise;

        // 4. Probe retries allow USB-powered MM2 to boot before timing out
        const retryMidi = new MidiManager();
        retryMidi.saveSettings = () => { };
        let retrySendCount = 0;
        let retryTimeoutCount = 0;
        let retryProbeResult = null;
        retryMidi.inPort = { id: 'mm2-in', name: 'MicroMonsta 2' };
        retryMidi.outPort = { id: 'mm2-out', name: 'MicroMonsta 2', send: () => { retrySendCount++; } };
        retryMidi.on('hardware-timeout', () => { retryTimeoutCount++; });
        retryMidi.on('probe-end', ({ success }) => { retryProbeResult = success; });

        retryMidi.probeHardware(15, { retries: 2 });
        assertEqual(retrySendCount, 1, 'Initial probe dispatches first request');
        await new Promise(r => setTimeout(r, 22));
        assertEqual(retrySendCount, 2, 'Probe retries after first interval while MM2 boots');
        assertEqual(retryTimeoutCount, 0, 'Probe does not emit hardware-timeout before retries are exhausted');

        // Simulate MM2 finishing boot and replying to second probe
        const bootProg = new MM2Program();
        bootProg.name = 'BOOTED';
        retryMidi.handleCompleteSysEx(bootProg.toSysEx(0, 3));
        assertEqual(retryMidi.hardwareResponsive, true, 'MM2 marked responsive after delayed boot reply');
        assertEqual(retryTimeoutCount, 0, 'No hardware-timeout emitted when retry succeeds');
        assertEqual(retryProbeResult, true, 'probe-end emits success=true when retry succeeds');

        // 5. Exhausting all retries marks hardware unresponsive and emits hardware-timeout
        const failMidi = new MidiManager();
        failMidi.saveSettings = () => { };
        let failSendCount = 0;
        let failTimeoutCount = 0;
        let failProbeResult = null;
        failMidi.inPort = { id: 'mm2-in', name: 'MicroMonsta 2' };
        failMidi.outPort = { id: 'mm2-out', name: 'MicroMonsta 2', send: () => { failSendCount++; } };
        failMidi.on('hardware-timeout', () => { failTimeoutCount++; });
        failMidi.on('probe-end', ({ success }) => { failProbeResult = success; });

        failMidi.probeHardware(15, { retries: 2 });
        await new Promise(r => setTimeout(r, 80));
        assertEqual(failSendCount, 3, 'Probe dispatches initial attempt plus 2 retries before failing');
        assertEqual(failTimeoutCount, 1, 'hardware-timeout emitted once after all retries fail');
        assertEqual(failMidi.hardwareResponsive, false, 'Hardware marked unresponsive after all retries fail');
        assertEqual(failProbeResult, false, 'probe-end emits success=false when all retries fail');

        document.registerMockElement('sync-action-dialog', null);
        document.registerMockElement('sync-action-title', null);
        document.registerMockElement('sync-action-desc', null);
        document.registerMockElement('sync-action-fetch-detail', null);
        document.registerMockElement('sync-action-push-detail', null);
        document.registerMockElement('sync-action-ignore-btn', null);
        document.registerMockElement('sync-action-fetch-btn', null);
        document.registerMockElement('sync-action-push-btn', null);
        document.registerMockElement('sync-action-status', null);
    });

    await runSection('\n--- [62] Skip Sync Dialog When Hardware & Editor Already Match ---', async () => {
        // 1. programsMatch helper
        const progA = new MM2Program();
        progA.name = 'LEAD_01';
        progA.setValue('FILTER_FREQ', 120);
        const syxActive = progA.toSysEx(-1); // CMD_LOAD_ACTIVE (0x03)
        const syxLayerA = progA.toSysEx(0);  // CMD_LOAD_A (0x01)
        assert(programsMatch(syxActive, syxLayerA), 'programsMatch ignores OFFSET_CMD differences');
        assert(programsMatch(progA, syxActive), 'programsMatch compares MM2Program and raw SysEx');

        const progDiffName = progA.clone();
        progDiffName.name = 'LEAD_02';
        assert(!programsMatch(progA, progDiffName), 'programsMatch detects patch name differences');

        const progDiffParam = progA.clone();
        progDiffParam.setValue('FILTER_FREQ', 121);
        assert(!programsMatch(progA, progDiffParam), 'programsMatch detects parameter differences');

        const v2Bytes = progA.toSysEx(0, 2);
        assert(programsMatch(progA, v2Bytes), 'programsMatch normalizes v2 SysEx to v3 for comparison');

        // 2. requestProgramDump read-only peek + timeout
        const peekApp = new App();
        peekApp.midi.saveSettings = () => { };
        peekApp.showNotification = () => { };
        peekApp.modeProbeTimeoutMs = 25;
        peekApp.midi.inPort = { id: 'peek-in', name: 'MicroMonsta 2' };

        const hwPartA = new MM2Program();
        hwPartA.name = 'HW_A';
        hwPartA.setValue('OSC1_SHAPE', 77);
        const hwPartB = new MM2Program();
        hwPartB.name = 'HW_B';
        hwPartB.setValue('OSC2_SHAPE', 55);

        let hwRespondPartB = false;
        peekApp.midi.outPort = {
            id: 'peek-out',
            name: 'MicroMonsta 2',
            send: (bytes) => {
                if (bytes[6] === 0x41) {
                    setTimeout(() => {
                        peekApp.midi.handleCompleteSysEx(hwPartA.toSysEx(-1));
                    }, 5);
                } else if (bytes[6] === 0x42 && hwRespondPartB) {
                    setTimeout(() => {
                        peekApp.midi.handleCompleteSysEx(hwPartB.toSysEx(-1));
                    }, 5);
                }
            }
        };

        const beforeName = peekApp.timbreA.name;
        const peekResult = await peekApp.midi.requestProgramDump(0, { timeoutMs: 50 });
        assert(peekResult !== null && peekResult.program.name === 'HW_A', 'requestProgramDump resolves with hardware Part A dump');
        assertEqual(peekApp.timbreA.name, beforeName, 'requestProgramDump does not mutate editor timbreA');

        const timeoutResult = await peekApp.midi.requestProgramDump(1, { timeoutMs: 25 });
        assertEqual(timeoutResult, null, 'requestProgramDump resolves null on timeout');
        assertEqual(peekApp.midi.hardwareResponsive, true, 'requestProgramDump timeout does not mark hardware unresponsive by default');

        // 3. Live Sync activation skips dialog when HW matches editor
        let modalShownCount = 0;
        const peekSyncDialog = {
            open: false,
            returnValue: 'ignore',
            _listeners: {},
            addEventListener: (ev, fn) => { peekSyncDialog._listeners[ev] = fn; },
            removeEventListener: (ev, fn) => { if (peekSyncDialog._listeners[ev] === fn) delete peekSyncDialog._listeners[ev]; },
            showModal: () => {
                modalShownCount++;
                peekSyncDialog.returnValue = 'ignore';
                if (peekSyncDialog._listeners.close) peekSyncDialog._listeners.close();
            }
        };
        document.registerMockElement('sync-action-dialog', peekSyncDialog);
        const btnLive = document.createElement('button');
        btnLive.id = 'btn-prog-live-sync';
        btnLive.className = 'btn-param-toggle btn-live-sync';
        document.registerMockElement('btn-prog-live-sync', btnLive);
        peekApp.setupProgramBar();

        peekApp.timbreA = hwPartA.clone();
        await btnLive.onclick();
        assertEqual(modalShownCount, 0, 'Live Sync activation skips dialog when HW and editor match');
        assertEqual(peekApp.midi.liveSync, true, 'Live Sync is enabled immediately when HW and editor match');

        // Live Sync activation shows dialog when HW differs from editor
        peekApp._setLiveSyncState(false);
        peekApp.timbreA.setValue('OSC1_SHAPE', 12);
        await btnLive.onclick();
        assertEqual(modalShownCount, 1, 'Live Sync activation shows dialog when HW and editor differ');
        assertEqual(peekApp.midi.liveSync, false, 'Live Sync remains disabled when mismatch dialog is ignored');

        // Pressing Esc on dialog closes with empty returnValue -> keeps Live Sync disabled
        const origShowModal = peekSyncDialog.showModal;
        peekSyncDialog.showModal = () => {
            modalShownCount++;
            peekSyncDialog.returnValue = '';
            if (peekSyncDialog._listeners.close) peekSyncDialog._listeners.close();
        };
        await btnLive.onclick();
        assertEqual(modalShownCount, 2, 'Live Sync activation re-opens mismatch dialog');
        assertEqual(peekApp.midi.liveSync, false, 'Live Sync remains disabled when mismatch dialog is dismissed with Esc');
        peekSyncDialog.showModal = origShowModal;
        modalShownCount = 1;

        // 4. Reconnect skips dialog when HW and editor match (monotimbral)
        modalShownCount = 0;
        peekApp._isPromptingSync = false;
        peekApp.timbreA = hwPartA.clone();
        peekApp.setTimbralMode('monotimbral');
        hwRespondPartB = false;
        await peekApp.promptReconnectSync({ isReconnect: true, portName: 'MicroMonsta 2' });
        assertEqual(modalShownCount, 0, 'Reconnect skips dialog when monotimbral Part A matches and Part B is silent');
        assertEqual(peekApp.syncStatus, 'synced', 'Reconnect sets syncStatus to synced when matched');

        // 5. Reconnect skips dialog when bitimbral Part A & Part B both match
        peekApp._isPromptingSync = false;
        peekApp.setTimbralMode('bitimbral');
        peekApp.timbreA = hwPartA.clone();
        peekApp.timbreB = hwPartB.clone();
        hwRespondPartB = true;
        await peekApp.promptReconnectSync({ isReconnect: true, portName: 'MicroMonsta 2' });
        assertEqual(modalShownCount, 0, 'Reconnect skips dialog when bitimbral Part A and Part B both match');

        // 6. Reconnect shows dialog when Part A matches but Part B differs
        peekApp._isPromptingSync = false;
        peekApp.timbreB.setValue('OSC2_SHAPE', 99);
        await peekApp.promptReconnectSync({ isReconnect: true, portName: 'MicroMonsta 2' });
        assertEqual(modalShownCount, 1, 'Reconnect shows dialog when Part A matches but Part B differs');

        // 7. Reconnect shows dialog immediately without probing Part B when Part A differs
        peekApp._isPromptingSync = false;
        let partBQueried = false;
        const origOutSend = peekApp.midi.outPort.send;
        peekApp.midi.outPort.send = (bytes) => {
            if (bytes[6] === 0x42) partBQueried = true;
            origOutSend(bytes);
        };
        peekApp.timbreA.setValue('OSC1_SHAPE', 1);
        await peekApp.promptReconnectSync({ isReconnect: true, portName: 'MicroMonsta 2' });
        assertEqual(modalShownCount, 2, 'Reconnect shows dialog when Part A differs');
        assertEqual(partBQueried, false, 'Reconnect skips Part B probe when Part A already differs');

        document.registerMockElement('sync-action-dialog', null);
        document.registerMockElement('btn-prog-live-sync', null);
    });

    await runSection('\n--- [65] Disabling Live Sync Preserves Synced Status Tests ---', async () => {
        const app = new App();
        if (app.tabSync) {
            app.tabSync.destroy();
            app.tabSync = null;
        }
        app.showNotification = () => { };
        app.midi.inPort = { id: 'in-1', name: 'MicroMonsta 2' };
        app.midi.outPort = { id: 'out-1', name: 'MicroMonsta 2', send: () => { } };
        app.midi.hardwareResponsive = true;

        const badge = document.createElement('span');
        badge.id = 'editor-sync-badge';
        document.registerMockElement('editor-sync-badge', badge);

        const btnLiveSync = document.createElement('button');
        btnLiveSync.id = 'btn-prog-live-sync';
        btnLiveSync.className = 'btn-param-toggle btn-live-sync';
        btnLiveSync.innerHTML = '<span class="toggle-label">Live Sync</span><span class="toggle-state-badge">OFF</span>';
        document.registerMockElement('btn-prog-live-sync', btnLiveSync);

        app.setupProgramBar();
        app._setLiveSyncState(true);
        app.updateSyncStatus('synced');
        assertEqual(app.syncStatus, 'synced', 'Initial syncStatus is synced');
        assertEqual(badge.getAttribute('aria-label'), 'Live Synced', 'Badge aria-label shows Live Synced while Live Sync is active');
        assert(badge.innerHTML.includes('<svg') && badge.innerHTML.includes('fill="none"') && badge.innerHTML.includes('stroke="currentColor"'), 'Badge renders single-color outline SVG icon');
        assert(btnLiveSync.classList.contains('active'), 'Live Sync button has active class when ON');
        assertEqual(btnLiveSync.getAttribute('aria-pressed'), 'true', 'Live Sync button aria-pressed is true when ON');

        // Toggle Live Sync off while synced -> should remain synced ("Synced with MM2"), not Modified
        await btnLiveSync.onclick();
        assertEqual(app.midi.liveSync, false, 'Live Sync disabled');
        assert(!btnLiveSync.classList.contains('active'), 'Live Sync button removes active class when OFF');
        assertEqual(btnLiveSync.getAttribute('aria-pressed'), 'false', 'Live Sync button aria-pressed is false when OFF');
        assertEqual(app.syncStatus, 'synced', 'Disabling Live Sync preserves synced status');
        assertEqual(badge.getAttribute('aria-label'), 'Synced with MM2', 'Badge aria-label updates to Synced with MM2 instead of Modified');

        // Subsequent parameter change while Live Sync is off -> now becomes Modified
        app.onParameterChanged('FILTER_FREQ', 140);
        assertEqual(app.syncStatus, 'modified', 'Parameter change after disabling Live Sync sets status to modified');
        assertEqual(badge.getAttribute('aria-label'), 'Modified (Push to sync)', 'Badge aria-label updates to Modified after parameter change');

        // Remote disable via applyRemoteLiveSync(false) while synced also preserves synced
        app._setLiveSyncState(true);
        app.updateSyncStatus('synced');
        app.applyRemoteLiveSync(false);
        assertEqual(app.syncStatus, 'synced', 'applyRemoteLiveSync(false) preserves synced status');
        assertEqual(badge.getAttribute('aria-label'), 'Synced with MM2', 'applyRemoteLiveSync(false) updates badge aria-label to Synced with MM2');

        // Verify all icon-only status states render distinct outline SVGs and classes
        const expectedStates = ['synced', 'streaming', 'modified', 'fetching', 'failed', 'offline'];
        const renderedIcons = new Set();
        for (const st of expectedStates) {
            if (st === 'offline') app.midi.inPort = null;
            else app.midi.inPort = { id: 'in-1', name: 'MicroMonsta 2' };
            app.updateSyncStatus(st);
            assertEqual(badge.className, `sync-badge ${st}`, `Badge class reflects ${st}`);
            assert(badge.innerHTML.includes('<svg') && badge.innerHTML.includes('stroke="currentColor"'), `Badge ${st} renders outline SVG`);
            renderedIcons.add(badge.innerHTML);
        }
        assertEqual(renderedIcons.size, 6, 'All 6 sync status states render distinct SVG icons');

        document.registerMockElement('editor-sync-badge', null);
        document.registerMockElement('btn-prog-live-sync', null);
    });

    await runSection('\n--- [49] MIDI Port Deduplication Tests ---', async () => {
        const dedupeMidi = new MidiManager();
        dedupeMidi.midiAccess = {
            inputs: new Map([
                ['euphonix-in-1', { id: 'euphonix-in-1', name: 'Euphonix MIDI', state: 'connected' }],
                ['euphonix-in-2', { id: 'euphonix-in-2', name: 'Euphonix MIDI', state: 'connected' }],
                ['mm2-in', { id: 'mm2-in', name: 'MicroMonsta 2', state: 'connected' }],
                ['disc-in', { id: 'disc-in', name: 'Old Device', state: 'disconnected' }]
            ]),
            outputs: new Map([
                ['euphonix-out-1', { id: 'euphonix-out-1', name: 'Euphonix MIDI', state: 'connected' }],
                ['euphonix-out-2', { id: 'euphonix-out-2', name: 'Euphonix MIDI', state: 'connected' }],
                ['mm2-out', { id: 'mm2-out', name: 'MicroMonsta 2', state: 'connected' }]
            ])
        };

        const inputs = dedupeMidi.getInputs();
        assertEqual(inputs.length, 2, 'getInputs deduplicates identically named connected ports');
        assertEqual(inputs.filter(p => p.name === 'Euphonix MIDI').length, 1, 'Only one Euphonix MIDI input returned');
        assertEqual(inputs.find(p => p.name === 'Euphonix MIDI').id, 'euphonix-in-2', 'Prefers latest connected port when none active');

        // When an earlier port id is actively selected, keep that selected port
        dedupeMidi.inPort = { id: 'euphonix-in-1', name: 'Euphonix MIDI' };
        const inputsWithActive = dedupeMidi.getInputs();
        assertEqual(inputsWithActive.find(p => p.name === 'Euphonix MIDI').id, 'euphonix-in-1', 'Preserves actively selected port when deduplicating');

        const outputs = dedupeMidi.getOutputs();
        assertEqual(outputs.length, 2, 'getOutputs deduplicates identically named connected ports');
        assertEqual(outputs.filter(p => p.name === 'Euphonix MIDI').length, 1, 'Only one Euphonix MIDI output returned');
    });

    await runSection('\n--- [51] Fresh-Session Channel Guard & Disconnect Cleanup Tests ---', async () => {
        // 1. Selecting ports on Channel 15 or Channel 1 leaves user/hardware channel untouched until 0x48 syncs
        const freshMidi = new MidiManager();
        freshMidi.saveSettings = () => { };
        freshMidi.baseChannel = 14;
        let migrationEvents = 0;
        freshMidi.on('base-channel-changed', () => { migrationEvents++; });

        const mm2In = { id: 'mm2-in', name: 'MicroMonsta 2', state: 'connected', addEventListener: () => { }, removeEventListener: () => { } };
        const mm2Out = { id: 'mm2-out', name: 'MicroMonsta 2', state: 'connected', send: () => { } };
        freshMidi.inPort = mm2In;
        freshMidi.outPort = mm2Out;
        freshMidi.midiAccess = {
            inputs: new Map([['mm2-in', mm2In]]),
            outputs: new Map([['mm2-out', mm2Out]])
        };

        freshMidi.autoSelectPorts();
        assertEqual(freshMidi.baseChannel, 14, 'Fresh session keeps baseChannel at 14 (Channel 15)');
        assertEqual(migrationEvents, 0, 'Fresh session on Channel 15 does not emit spurious base-channel-changed');

        freshMidi.baseChannel = 0;
        freshMidi.autoSelectPorts();
        assertEqual(freshMidi.baseChannel, 0, 'autoSelectPorts no longer forcibly overwrites Channel 1 (0x48 handles sync)');

        // 2. Leader disconnect cancels active probe and resets hardwareResponsive
        const leaderMidi = new MidiManager();
        leaderMidi.isLeader = true;
        leaderMidi.inPort = mm2In;
        leaderMidi.outPort = mm2Out;
        leaderMidi.hardwareResponsive = true;
        let probeResolved = 'pending';
        leaderMidi.requestProgramDump(0, { timeoutMs: 2000 }).then((res) => { probeResolved = res; });
        assertEqual(leaderMidi._isProbing, true, 'Leader probe active before disconnect');

        leaderMidi.onStateChange({ port: { id: 'mm2-out', name: 'MicroMonsta 2', type: 'output', state: 'disconnected' } });
        await new Promise(r => setTimeout(r, 10));
        assertEqual(leaderMidi._isProbing, false, 'Disconnect cancels active probe on leader');
        assertEqual(leaderMidi._probeTimeout, null, 'Disconnect clears active probe timer');
        assertEqual(probeResolved, null, 'Pending probe promise resolves to null on disconnect');
        assertEqual(leaderMidi.hardwareResponsive, null, 'Leader disconnect resets hardwareResponsive to null');

        // 3. Follower disconnect cancels probe but preserves leader-synced hardwareResponsive
        const followerMidi = new MidiManager();
        followerMidi.isLeader = false;
        followerMidi.inPort = mm2In;
        followerMidi.outPort = mm2Out;
        followerMidi.hardwareResponsive = true;
        followerMidi.setRemoteProbing(true, 2000);
        assertEqual(followerMidi._isProbing, true, 'Follower remote probing active before disconnect');

        followerMidi.onStateChange({ port: { id: 'mm2-in', name: 'MicroMonsta 2', type: 'input', state: 'disconnected' } });
        assertEqual(followerMidi._isProbing, false, 'Follower disconnect cancels remote probing state');
        assertEqual(followerMidi._remoteProbeTimeout, null, 'Follower disconnect clears remote probe timeout');
        assertEqual(followerMidi.hardwareResponsive, true, 'Follower disconnect preserves leader-synced hardwareResponsive');
    });

    await runSection('\n--- [52] Settings Telemetry, Toggle Silence & Markup Hygiene Tests ---', async () => {
        const sApp = new App();
        sApp.midi.saveSettings = () => { };
        const notifications = [];
        sApp.showNotification = (msg, type) => { notifications.push({ msg, type }); };

        let periodicCalls = [];
        sApp.midi.setPeriodicCheck = (val) => {
            periodicCalls.push(val);
            sApp.midi.periodicCheck = val;
        };

        let tabSyncCalls = [];
        sApp.tabSync = {
            enabled: true,
            setEnabled: (val) => {
                tabSyncCalls.push(val);
                sApp.tabSync.enabled = val;
            }
        };

        const chkPeriodic = document.createElement('input');
        chkPeriodic.id = 'settings-periodic-check';
        const chkTabSync = document.createElement('input');
        chkTabSync.id = 'settings-tab-sync';
        const chkScaleDegree = document.createElement('input');
        chkScaleDegree.id = 'settings-kbd-scale-degree';
        const linkDot = document.createElement('span');
        linkDot.id = 'settings-link-dot';
        const linkState = document.createElement('span');
        linkState.id = 'settings-link-state';
        const fwVal = document.createElement('span');
        fwVal.id = 'settings-fw-value';
        const fwBadge = document.createElement('a');
        fwBadge.id = 'fw-version-badge';
        const chA = document.createElement('span');
        chA.id = 'settings-ch-a';
        const chB = document.createElement('span');
        chB.id = 'settings-ch-b';
        const btnReconnect = document.createElement('button');
        btnReconnect.id = 'btn-reconnect-midi';
        btnReconnect.className = 'btn btn-primary';
        const btnProbe = document.createElement('button');
        btnProbe.id = 'btn-probe-hardware';
        btnProbe.className = 'btn';

        const regIds = [
            ['settings-periodic-check', chkPeriodic],
            ['settings-tab-sync', chkTabSync],
            ['settings-kbd-scale-degree', chkScaleDegree],
            ['settings-link-dot', linkDot],
            ['settings-link-state', linkState],
            ['settings-fw-value', fwVal],
            ['fw-version-badge', fwBadge],
            ['settings-ch-a', chA],
            ['settings-ch-b', chB],
            ['btn-reconnect-midi', btnReconnect],
            ['btn-probe-hardware', btnProbe]
        ];
        for (const [id, el] of regIds) document.registerMockElement(id, el);

        try {
            sApp.midi.baseChannel = 4;
            sApp.buildSettingsUI();

            // 1. Checkboxes toggle state silently without popup notifications
            notifications.length = 0;
            chkPeriodic.checked = true;
            chkPeriodic.onchange();
            chkPeriodic.checked = false;
            chkPeriodic.onchange();
            assertEqual(periodicCalls.length, 2, 'Periodic check toggle calls setPeriodicCheck twice');
            assertEqual(periodicCalls[0], true, 'Periodic check enabled');
            assertEqual(periodicCalls[1], false, 'Periodic check disabled');

            chkTabSync.checked = false;
            chkTabSync.onchange();
            chkTabSync.checked = true;
            chkTabSync.onchange();
            assertEqual(tabSyncCalls.length, 2, 'Tab sync toggle calls setEnabled twice');
            assertEqual(tabSyncCalls[0], false, 'Tab sync disabled');
            assertEqual(tabSyncCalls[1], true, 'Tab sync enabled');
            const scaleDegreeCalls = [];
            sApp.auditionKeyboard = { setScaleDegreeMode: (val) => scaleDegreeCalls.push(val) };
            assertEqual(sApp.keyboardScaleDegreeMode, true, 'Scale-degree keyboard mode defaults to true');
            assertEqual(chkScaleDegree.checked, true, 'Scale-degree keyboard toggle initializes checked by default');
            chkScaleDegree.checked = false;
            chkScaleDegree.onchange();
            assertEqual(sApp.keyboardScaleDegreeMode, false, 'Scale-degree toggle updates app state to false');
            assertEqual(scaleDegreeCalls[0], false, 'Scale-degree toggle updates auditionKeyboard mode to false');
            assertEqual(window.localStorage.getItem('mm2_kbd_scale_degree'), 'false', 'Disabled scale-degree preference persists in localStorage');

            const restoredOffApp = new App();
            assertEqual(restoredOffApp.keyboardScaleDegreeMode, false, 'New App instance restores disabled scale-degree preference from localStorage');

            chkScaleDegree.checked = true;
            chkScaleDegree.onchange();
            assertEqual(sApp.keyboardScaleDegreeMode, true, 'Scale-degree toggle updates app state back to true');
            assertEqual(scaleDegreeCalls[1], true, 'Scale-degree toggle enables auditionKeyboard mode');
            assertEqual(window.localStorage.getItem('mm2_kbd_scale_degree'), 'true', 'Enabled scale-degree preference persists in localStorage');

            // Keymap visibility preference persists across App instances and parameter changes refresh labels
            let keymapVisibleCalls = [];
            let keymapRefreshCalls = 0;
            sApp.auditionKeyboard = {
                setScaleDegreeMode: () => {},
                setKeymapVisible: (v) => keymapVisibleCalls.push(v),
                updateKeymapLabels: () => { keymapRefreshCalls++; }
            };
            assertEqual(sApp.keyboardKeymapVisible, false, 'Interactive keyboard keymap overlay defaults to false');
            sApp.setKeyboardKeymapVisible(true);
            assertEqual(keymapVisibleCalls[0], true, 'setKeyboardKeymapVisible(true) updates auditionKeyboard');
            assertEqual(window.localStorage.getItem('mm2_kbd_keymap'), 'true', 'Keymap preference persists in localStorage');
            assertEqual(new App().keyboardKeymapVisible, true, 'New App instance restores keymap visibility from localStorage');
            sApp.tabSync.broadcast = () => {};
            sApp.onParameterChanged('KBD_KEY', 4);
            assertEqual(keymapRefreshCalls, 1, 'Changing KBD_KEY refreshes interactive keyboard keymap labels');
            sApp.applyRemoteParamChange('KBD_SCALE', 1, 0);
            assertEqual(keymapRefreshCalls, 2, 'Applying remote KBD_SCALE refreshes interactive keyboard keymap labels');
            sApp.setKeyboardKeymapVisible(false);
            assertEqual(window.localStorage.getItem('mm2_kbd_keymap'), 'false', 'Cleared keymap preference persists in localStorage');
            assertEqual(notifications.length, 0, 'Toggling Settings checkboxes emits no popup notifications');

            // 2. Telemetry and header badge hide firmware info when hardware is inaccessible
            assertEqual(linkState.textContent, 'Disconnected', 'Telemetry shows Disconnected without ports');
            assertEqual(linkDot.className, 'status-dot disconnected', 'Telemetry dot class is disconnected');
            assertEqual(fwVal.textContent, '—', 'Telemetry hides firmware info when disconnected');
            assert(fwVal.classList.contains('settings-fw-unknown'), 'Telemetry marks firmware unknown when disconnected');
            assert(fwBadge.classList.contains('fw-badge-hidden'), 'Header firmware badge is hidden when disconnected');
            assertEqual(fwBadge.textContent, '', 'Header firmware badge text is empty when disconnected');
            assertEqual(chA.textContent, 'A: Ch 5', 'Telemetry formats Part A channel');
            assertEqual(chB.textContent, 'B: Ch 6', 'Telemetry formats Part B channel');
            assert(btnReconnect.classList.contains('btn-primary'), 'Scan MIDI keeps btn-primary when disconnected');
            assert(!btnProbe.classList.contains('btn-primary'), 'Test Connection is not btn-primary without ports');

            // 2b. Ports selected without verified hardware connection escalate Test Connection
            sApp.midi.midiAccess = { inputs: new Map(), outputs: new Map() };
            sApp.midi.inPort = { id: 'in-1', name: 'MicroMonsta 2' };
            sApp.midi.outPort = { id: 'out-1', name: 'MicroMonsta 2' };
            sApp.midi.hardwareResponsive = null;
            sApp.updateConnectionStatus();
            assert(!btnReconnect.classList.contains('btn-primary'), 'Scan MIDI drops btn-primary when both ports are selected');
            assert(btnProbe.classList.contains('btn-primary'), 'Test Connection becomes btn-primary when ports are selected without verified connection');

            // 3. Telemetry and header badge show detected firmware once hardware is verified
            sApp.midi.hardwareResponsive = true;
            sApp.midi.detectedFirmwareVersion = 3;
            sApp.midi.baseChannel = 9;
            sApp.updateConnectionStatus();
            sApp.updateFirmwareUI();

            assertEqual(linkState.textContent, 'Connected', 'Telemetry shows Connected when verified');
            assertEqual(linkDot.className, 'status-dot connected', 'Telemetry dot class is connected');
            assertEqual(fwVal.textContent, 'FW v3.1+', 'Telemetry shows FW v3.1+ when verified');
            assert(!fwVal.classList.contains('settings-fw-unknown'), 'Telemetry clears unknown class when verified');
            assert(!fwBadge.classList.contains('fw-badge-hidden'), 'Header firmware badge is visible when verified');
            assertEqual(fwBadge.textContent, 'FW v3.1+', 'Header firmware badge shows FW v3.1+ when verified');
            assertEqual(chA.textContent, 'A: Ch 10', 'Telemetry updates Part A channel');
            assertEqual(chB.textContent, 'B: Ch 11', 'Telemetry updates Part B channel');
            assert(!btnReconnect.classList.contains('btn-primary'), 'Scan MIDI drops btn-primary once connected');
            assert(!btnProbe.classList.contains('btn-primary'), 'Test Connection drops btn-primary once verified');

            sApp.midi.detectedFirmwareVersion = 2;
            sApp.updateFirmwareUI();
            assertEqual(fwVal.textContent, 'FW v2.x', 'Telemetry reflects v2 firmware when verified');
            assert(fwVal.classList.contains('settings-fw-v2'), 'Telemetry flags v2 firmware class');
            assertEqual(fwBadge.textContent, 'FW v2.x · Update', 'Header firmware badge shows FW v2.x · Update when verified');

            // Dropping hardware responsiveness hides firmware info and re-highlights Test Connection
            sApp.midi.hardwareResponsive = false;
            sApp.updateConnectionStatus();
            assertEqual(fwVal.textContent, '—', 'Telemetry hides firmware info when hardware becomes unresponsive');
            assert(fwBadge.classList.contains('fw-badge-hidden'), 'Header firmware badge hides when hardware becomes unresponsive');
            assertEqual(fwBadge.textContent, '', 'Header firmware badge clears text when hardware becomes unresponsive');
            assert(btnProbe.classList.contains('btn-primary'), 'Test Connection regains btn-primary when hardware becomes unresponsive');

            // 4. Settings markup in index.html has no leftover button SVGs, inline styles, or ampersands
            if (typeof globalThis !== 'undefined' && globalThis.INDEX_HTML) {
                const settingsMatch = globalThis.INDEX_HTML.match(/<div id="view-settings"[\s\S]*?<\/main>/i);
                assert(!!settingsMatch, 'Found #view-settings section in index.html');
                if (settingsMatch) {
                    const settingsHtml = settingsMatch[0];
                    assert(!settingsHtml.includes('<svg'), 'Settings view contains no inline SVG icons on buttons');
                    const inlineStyles = settingsHtml.match(/\bstyle="/g) || [];
                    assertEqual(inlineStyles.length, 1, 'Only #midi-permission-banner uses inline style="display: none;" in Settings');
                    const strippedEntities = settingsHtml.replace(/&(?:copy|middot|amp);/g, '');
                    assert(!strippedEntities.includes('&'), 'Settings view contains no unescaped ampersands');
                    assert(!/0x[0-9a-f]+/i.test(globalThis.INDEX_HTML), 'index.html exposes no 0x hex codes in user-facing markup');
                    assert(settingsHtml.includes('id="settings-kbd-scale-degree"'), 'Settings includes #settings-kbd-scale-degree checkbox');
                    assert(settingsHtml.includes('open-source'), 'Settings About notes open-source status');
                    assert(
                        settingsHtml.includes('href="https://github.com/stickster/micromonsta2-editor"') && settingsHtml.includes('Source on GitHub'),
                        'Settings About provides GitHub source link'
                    );
                    assert(
                        settingsHtml.includes('href="https://github.com/stickster/micromonsta2-editor/issues"') && settingsHtml.includes('Report an Issue'),
                        'Settings About provides GitHub issues link'
                    );
                    const mainColIdx = settingsHtml.indexOf('class="settings-main-col"');
                    const sideColIdx = settingsHtml.indexOf('class="settings-side-col"');
                    const midiIdx = settingsHtml.indexOf('MIDI Hardware');
                    const prefsIdx = settingsHtml.indexOf('Editor Preferences');
                    const aboutIdx = settingsHtml.indexOf('>About<');
                    const sysIdx = settingsHtml.indexOf('id="hardware-system-card"');
                    assert(mainColIdx !== -1 && sideColIdx !== -1 && mainColIdx < sideColIdx, 'Settings splits into left main and right side columns');
                    assert(aboutIdx > mainColIdx && midiIdx > aboutIdx && midiIdx < sideColIdx, 'About sits at top of left column above MIDI Hardware');
                    assert(prefsIdx > midiIdx && prefsIdx < sideColIdx, 'Editor Preferences sits under MIDI Hardware in left column');
                    assert(sysIdx > sideColIdx, 'Hardware System card sits in right column');
                }
            }
        } finally {
            for (const [id] of regIds) document.registerMockElement(id, null);
        }
    });

    await runSection('\n--- [77] Part B Fetch Monotimbral Mode Warning Dialog Tests ---', async () => {
        const wait = (ms) => new Promise(r => setTimeout(r, ms));
        if (typeof globalThis !== 'undefined' && globalThis.INDEX_HTML) {
            const dlgMatch = globalThis.INDEX_HTML.match(/<dialog id="part-b-monotimbral-dialog"[\s\S]*?<\/dialog>/i);
            assert(!!dlgMatch, 'index.html includes #part-b-monotimbral-dialog');
            if (dlgMatch) {
                const dlgHtml = dlgMatch[0];
                assert(dlgHtml.includes('aria-labelledby="part-b-monotimbral-title"'), 'Dialog uses aria-labelledby');
                assert(dlgHtml.includes('id="part-b-monotimbral-desc"'), 'Dialog includes description element');
                assert(dlgHtml.includes('value="save"'), 'Dialog includes Save .syx option');
                assert(dlgHtml.includes('value="store"'), 'Dialog includes Store in Bank option');
                assert(dlgHtml.includes('value="nothing"'), 'Dialog includes Do Nothing option');
                assert(dlgHtml.includes('value="abort"'), 'Dialog includes Abort option');
                assert(!dlgHtml.includes('&'), 'Part B monotimbral dialog contains no ampersands');
            }
        }

        const makeMonoFetchApp = () => {
            const testApp = new App();
            if (testApp.tabSync) {
                testApp.tabSync.destroy();
                testApp.tabSync = null;
            }
            testApp.midi.saveSettings = () => { };
            testApp.librarian.saveAllBanks = () => { };
            testApp.librarian.banks = [new MM2Bank('User Bank', 0)];
            testApp.librarian.activeBankIndex = 0;
            testApp.modeProbeTimeoutMs = 25;
            testApp.midi.inPort = { id: 'mm2-in', name: 'MicroMonsta 2' };
            testApp.midi.hardwareResponsive = true;
            testApp.setTimbralMode('bitimbral');
            testApp.selectPart(1);
            testApp.timbreA.name = 'PART_A';
            testApp.timbreB.name = 'MY_PARTB';
            testApp.timbreB.setValue('FILTER_FREQ', 142);
            testApp.updateSyncStatus('modified');
            return testApp;
        };

        const mockDesc = { textContent: '' };
        let nextChoice = 'abort';
        let modalCount = 0;
        const listeners = {};
        const mockDialog = {
            open: false,
            returnValue: '',
            addEventListener: (ev, fn) => { listeners[ev] = fn; },
            removeEventListener: (ev, fn) => { if (listeners[ev] === fn) delete listeners[ev]; },
            showModal: () => {
                modalCount++;
                mockDialog.returnValue = nextChoice;
                if (listeners.close) listeners.close();
            }
        };
        document.registerMockElement('part-b-monotimbral-dialog', mockDialog);
        document.registerMockElement('part-b-monotimbral-desc', mockDesc);

        try {
            // 1. Abort preserves Part B view and bitimbral mode without marking hardware offline
            const abortApp = makeMonoFetchApp();
            const partAPatch = new MM2Program();
            partAPatch.name = 'HW_MONO';
            let hwMode = 'monotimbral';
            abortApp.midi.outPort = {
                id: 'mm2-out',
                name: 'MicroMonsta 2',
                send: (bytes) => {
                    if (bytes[6] === 0x41 && hwMode !== 'offline') {
                        setTimeout(() => abortApp.midi.handleCompleteSysEx(partAPatch.toSysEx(-1)), 5);
                    }
                }
            };
            const notifications = [];
            abortApp.showNotification = (msg, type) => notifications.push({ msg, type });

            nextChoice = 'abort';
            modalCount = 0;
            abortApp.fetchActiveProgram();
            await wait(90);
            assertEqual(modalCount, 1, 'Abort case shows Part B monotimbral warning dialog');
            assert(mockDesc.textContent.includes('MY_PARTB'), 'Dialog description includes Part B patch name');
            assertEqual(abortApp.synthTimbralMode, 'bitimbral', 'Abort keeps app in bitimbral mode');
            assertEqual(abortApp.activeSlot, 1, 'Abort keeps user on Part B');
            assertEqual(abortApp.midi.hardwareResponsive, true, 'Hardware remains responsive when monotimbral Part A replies');
            assertEqual(abortApp.syncStatus, 'modified', 'Abort restores pre-fetch syncStatus');
            assertEqual(abortApp.timbreA.name, 'PART_A', 'Abort leaves Part A untouched');

            // 2. Dismissing dialog (Esc -> null) acts as Abort
            nextChoice = '';
            modalCount = 0;
            abortApp.fetchActiveProgram();
            await wait(90);
            assertEqual(modalCount, 1, 'Esc dismissal opens dialog once');
            assertEqual(abortApp.synthTimbralMode, 'bitimbral', 'Esc dismissal keeps bitimbral mode');
            assertEqual(abortApp.activeSlot, 1, 'Esc dismissal keeps Part B active');

            // 3. Do Nothing switches to monotimbral mode (Part A) without saving/storing
            const nothingApp = makeMonoFetchApp();
            let exportedPrograms = [];
            nothingApp.librarian.exportProgramFile = (prog) => exportedPrograms.push(prog.clone());
            nothingApp.midi.outPort = {
                id: 'mm2-out',
                name: 'MicroMonsta 2',
                send: (bytes) => {
                    if (bytes[6] === 0x41) {
                        setTimeout(() => nothingApp.midi.handleCompleteSysEx(partAPatch.toSysEx(-1)), 5);
                    }
                }
            };
            nothingApp.showNotification = () => { };
            nextChoice = 'nothing';
            modalCount = 0;
            nothingApp.fetchActiveProgram();
            await wait(90);
            assertEqual(modalCount, 1, 'Do Nothing shows warning dialog');
            assertEqual(nothingApp.synthTimbralMode, 'monotimbral', 'Do Nothing moves app to monotimbral mode');
            assertEqual(nothingApp.activeSlot, 0, 'Do Nothing switches active slot to Part A');
            assertEqual(exportedPrograms.length, 0, 'Do Nothing does not export .syx');
            assertEqual(nothingApp.librarian.activeBank.length, 0, 'Do Nothing does not store in bank');
            assertEqual(nothingApp.syncStatus, 'modified', 'Do Nothing restores syncStatus cleanly');

            // 4. Save .syx exports Part B and switches to monotimbral mode
            const saveApp = makeMonoFetchApp();
            exportedPrograms = [];
            saveApp.librarian.exportProgramFile = (prog, fileName, fwVer, fwId) => {
                exportedPrograms.push({ prog: prog.clone(), fileName, fwVer, fwId });
            };
            saveApp.midi.outPort = {
                id: 'mm2-out',
                name: 'MicroMonsta 2',
                send: (bytes) => {
                    if (bytes[6] === 0x41) {
                        setTimeout(() => saveApp.midi.handleCompleteSysEx(partAPatch.toSysEx(-1)), 5);
                    }
                }
            };
            saveApp.showNotification = () => { };
            nextChoice = 'save';
            modalCount = 0;
            saveApp.fetchActiveProgram();
            await wait(90);
            assertEqual(modalCount, 1, 'Save .syx shows warning dialog');
            assertEqual(exportedPrograms.length, 1, 'Save .syx exports one program');
            assertEqual(exportedPrograms[0].prog.name, 'MY_PARTB', 'Save .syx exports Part B program');
            assertEqual(exportedPrograms[0].prog.getValue('FILTER_FREQ'), 142, 'Save .syx preserves Part B parameters');
            assertEqual(saveApp.synthTimbralMode, 'monotimbral', 'Save .syx moves app to monotimbral mode');
            assertEqual(saveApp.activeSlot, 0, 'Save .syx switches active slot to Part A');

            // 5. Store in Bank stores Part B in active bank and switches to monotimbral mode
            const storeApp = makeMonoFetchApp();
            storeApp.midi.outPort = {
                id: 'mm2-out',
                name: 'MicroMonsta 2',
                send: (bytes) => {
                    if (bytes[6] === 0x41) {
                        setTimeout(() => storeApp.midi.handleCompleteSysEx(partAPatch.toSysEx(-1)), 5);
                    }
                }
            };
            storeApp.showNotification = () => { };
            nextChoice = 'store';
            modalCount = 0;
            storeApp.fetchActiveProgram();
            await wait(90);
            assertEqual(modalCount, 1, 'Store in Bank shows warning dialog');
            assertEqual(storeApp.librarian.activeBank.length, 1, 'Store in Bank adds Part B to active bank');
            assertEqual(storeApp.librarian.activeBank.getProgram(0).name, 'MY_PARTB', 'Stored patch matches Part B name');
            assertEqual(storeApp.librarian.activeBank.getProgram(0).getValue('FILTER_FREQ'), 142, 'Stored patch preserves Part B parameters');
            assertEqual(storeApp.synthTimbralMode, 'monotimbral', 'Store in Bank moves app to monotimbral mode');
            assertEqual(storeApp.activeSlot, 0, 'Store in Bank switches active slot to Part A');

            // 6. Genuinely disconnected/unresponsive hardware does not show warning dialog and marks failed
            const deadApp = makeMonoFetchApp();
            deadApp.midi.outPort = { id: 'mm2-out', name: 'MicroMonsta 2', send: () => { } };
            deadApp.showNotification = () => { };
            modalCount = 0;
            nextChoice = 'nothing';
            deadApp.fetchActiveProgram();
            await wait(140);
            assertEqual(modalCount, 0, 'Unresponsive hardware does not show monotimbral Part B dialog');
            assertEqual(deadApp.midi.hardwareResponsive, false, 'Unresponsive hardware is marked unresponsive');
            assertEqual(deadApp.syncStatus, 'failed', 'Unresponsive hardware sets syncStatus to failed');
            assertEqual(deadApp.synthTimbralMode, 'bitimbral', 'Unresponsive hardware leaves timbral mode unchanged');
            assertEqual(deadApp.activeSlot, 1, 'Unresponsive hardware leaves activeSlot on Part B');

            // 6b. Retries Part A once if first Part A probe attempt is missed
            const retryApp = makeMonoFetchApp();
            let partACount = 0;
            retryApp.midi.outPort = {
                id: 'mm2-out',
                name: 'MicroMonsta 2',
                send: (bytes) => {
                    if (bytes[6] === 0x41) {
                        partACount++;
                        if (partACount >= 2) {
                            setTimeout(() => retryApp.midi.handleCompleteSysEx(partAPatch.toSysEx(-1)), 5);
                        }
                    }
                }
            };
            retryApp.showNotification = () => { };
            modalCount = 0;
            nextChoice = 'nothing';
            retryApp.fetchActiveProgram();
            await wait(120);
            assertEqual(partACount, 2, 'Part A probe retries once before declaring hardware unresponsive');
            assertEqual(modalCount, 1, 'Retry recovery still opens Part B monotimbral warning dialog');
            assertEqual(retryApp.synthTimbralMode, 'monotimbral', 'Retry recovery transitions to monotimbral mode');
            assertEqual(retryApp.midi.hardwareResponsive, true, 'Retry recovery keeps hardware responsive');

            // 7. probeTimbralMode while viewing Part B also warns before switching to monotimbral
            const probeWarnApp = makeMonoFetchApp();
            probeWarnApp.midi.outPort = { id: 'mm2-out', name: 'MicroMonsta 2', send: () => { } };
            probeWarnApp.showNotification = () => { };
            modalCount = 0;
            nextChoice = 'abort';
            probeWarnApp.probeTimbralMode();
            await wait(60);
            assertEqual(modalCount, 1, 'probeTimbralMode while viewing Part B issues warning dialog');
            assertEqual(probeWarnApp.synthTimbralMode, 'bitimbral', 'Aborting probe warning preserves bitimbral mode');
            assertEqual(probeWarnApp.activeSlot, 1, 'Aborting probe warning preserves Part B view');
        } finally {
            document.registerMockElement('part-b-monotimbral-dialog', null);
            document.registerMockElement('part-b-monotimbral-desc', null);
        }
    });

    await runSection('\n--- [52] Firmware v3.1 Handshake, Wavetable Names, and Per-Channel NRPN Tests ---', async () => {
        const sent = [];
        const m = new MidiManager();
        m.inPort = { id: 'v31-in', name: 'MicroMonsta 2' };
        m.outPort = {
            id: 'v31-out',
            name: 'MicroMonsta 2',
            send: (bytes) => {
                const arr = Array.from(bytes);
                sent.push(arr);
                if (arr[6] === CMD_QUERY_FW_ID) {
                    setTimeout(() => {
                        m.handleCompleteSysEx(new Uint8Array([0xF0, 0x00, 0x21, 0x22, 0x4D, 0x02, CMD_FW_ID_REPLY, 3, 1, 1, 0xF7]));
                        m.handleCompleteSysEx(new Uint8Array([0xF0, 0x00, 0x21, 0x22, 0x4D, 0x02, CMD_STATUS, STATUS_OK, 0xF7]));
                    }, 5);
                } else if (arr[6] === CMD_QUERY_WT_NAMES) {
                    setTimeout(() => {
                        const dump = new Uint8Array(SYSEX_WT_NAMES_LEN);
                        dump.set(SYSEX_HEADER, 0);
                        dump[OFFSET_CMD] = CMD_WT_NAMES_REPLY;
                        dump.fill(0x20, 7, SYSEX_WT_NAMES_LEN - 1);
                        dump.set(new TextEncoder().encode('MyTable01'), 7);
                        dump.set(new TextEncoder().encode('EndTable'), 7 + 47 * 11);
                        dump[SYSEX_WT_NAMES_LEN - 1] = SYSEX_END;
                        // Feed through _processIncomingSysEx to verify >216-byte buffer works
                        m._processIncomingSysEx(dump.subarray(0, 200));
                        m._processIncomingSysEx(dump.subarray(200));
                        m.handleCompleteSysEx(new Uint8Array([0xF0, 0x00, 0x21, 0x22, 0x4D, 0x02, CMD_STATUS, STATUS_OK, 0xF7]));
                    }, 5);
                }
            }
        };

        // 1. Query firmware ID (0x7F -> 0x3F + 0x0F OK)
        const fw = await m.queryFirmwareId(300);
        assertEqual(fw && fw.label, '3.1.1', 'queryFirmwareId resolves exact 3.1.1 semver');
        assertEqual(m.detectedFirmwareProfile, 'v3.1', 'queryFirmwareId sets detectedFirmwareProfile to v3.1');
        assertEqual(m.isUnsupportedFirmware, false, 'isUnsupportedFirmware is false for 3.1.1');

        // 2. Query 48 wavetable names (0x71 -> 536-byte 0x31 + 0x0F OK)
        const wtNames = await m.queryWavetableNames(400);
        assertEqual(wtNames && wtNames.length, 48, 'queryWavetableNames returns 48 names');
        assertEqual(wtNames && wtNames[0], 'MyTable01', 'queryWavetableNames parses chunked slot 0');
        assertEqual(wtNames && wtNames[47], 'EndTable', 'queryWavetableNames parses chunked slot 47');

        // 3. Per-channel NRPN decoding (7-bit on CC 6, 8-bit/14-bit only on CC 38)
        m.baseChannel = 0;
        const events = [];
        m.on('parameter-received', (ev) => events.push(ev));
        // Interleave Ch 1 8-bit FILTER_FREQ (NRPN 43) and Ch 2 7-bit OSC1_SHAPE (NRPN 28)
        m.onMidiMessage({ data: new Uint8Array([0xB0, 99, 0]) });
        m.onMidiMessage({ data: new Uint8Array([0xB0, 98, 43]) });
        m.onMidiMessage({ data: new Uint8Array([0xB1, 99, 0]) });
        m.onMidiMessage({ data: new Uint8Array([0xB1, 98, 28]) });
        m.onMidiMessage({ data: new Uint8Array([0xB0, 6, 1]) }); // Must NOT emit yet for long param
        assertEqual(events.length, 0, '8-bit NRPN does not dispatch on CC 6 alone');
        m.onMidiMessage({ data: new Uint8Array([0xB1, 6, 99]) }); // 7-bit on Part B emits immediately
        assertEqual(events.length, 1, '7-bit NRPN dispatches immediately on CC 6');
        assertEqual(events[0].paramKey, 'OSC1_SHAPE', 'Part B NRPN preserves independent channel state');
        assertEqual(events[0].slot, 1, 'Part B NRPN targets slot 1');
        assertEqual(events[0].value, 99, 'Part B NRPN value is 99');
        m.onMidiMessage({ data: new Uint8Array([0xB0, 38, 72]) }); // Completes 1*128 + 72 = 200
        assertEqual(events.length, 2, '8-bit NRPN dispatches when CC 38 arrives');
        assertEqual(events[1].paramKey, 'FILTER_FREQ', 'Part A NRPN decodes FILTER_FREQ');
        assertEqual(events[1].value, 200, 'Part A 8-bit NRPN decodes 1*128+72=200');

        // 4. CC map direct clamp & signed scaling
        events.length = 0;
        m.onMidiMessage({ data: new Uint8Array([0xB0, 89, 120]) }); // FILTER_TRACKING clamps to 100
        assertEqual(events[0] && events[0].value, 100, 'CC 89 FILTER_TRACKING clamps 120 to 100');
        m.onMidiMessage({ data: new Uint8Array([0xB0, 52, 64]) }); // MTX1_AMT signed 29..227
        assertEqual(events[1] && events[1].paramKey, 'MTX1_AMT', 'CC 52 maps to MTX1_AMT');
        assertEqual(events[1] && events[1].value, 29 + Math.floor((64 * 198) / 127), 'CC 52 uses signed floor scaling');
        m.onMidiMessage({ data: new Uint8Array([0xB0, 65, 55]) }); // LAG_AMT1
        assertEqual(events[2] && events[2].paramKey, 'LAG_AMT1', 'CC 65 maps to LAG_AMT1');

        // 5. Outdated v3.0 hardware blocks writes, ignores inbound NRPN, and redirects to updater
        sent.length = 0;
        events.length = 0;
        m.setDetectedFirmware('v3.0', SYSEX_V3_0_FW_ID);
        assertEqual(m.isUnsupportedFirmware, true, 'v3.0 hardware sets isUnsupportedFirmware to true');
        assertEqual(m.sendParameter('MTX1_SRC', 43, true), false, 'v3.0 hardware blocks outbound sendParameter');
        assertEqual(sent.length, 0, 'v3.0 hardware transmits no NRPN');
        let v30SendThrew = false;
        try {
            m.sendProgram(new MM2Program(), 0);
        } catch (err) {
            v30SendThrew = err.message.includes('v3.1');
        }
        assertEqual(v30SendThrew, true, 'v3.0 hardware throws update-required error on sendProgram');
        m.onMidiMessage({ data: new Uint8Array([0xB0, 99, 0]) });
        m.onMidiMessage({ data: new Uint8Array([0xB0, 98, 72]) });
        m.onMidiMessage({ data: new Uint8Array([0xB0, 6, 4]) });
        assertEqual(events.length, 0, 'v3.0 hardware ignores incoming NRPN');

        // 6. MPE channel routing (baseChannel = 15)
        m.setDetectedFirmware(null, null);
        m.baseChannel = 15;
        m.activeSlot = 0;
        assertEqual(m.targetChannel, 0, 'MPE mode routes Part A to Ch 1 (index 0)');
        m.activeSlot = 1;
        assertEqual(m.targetChannel, 15, 'MPE mode routes Part B to Ch 16 (index 15)');
        assertEqual(m._slotForChannel(15), 1, 'MPE Ch 16 maps to slot 1');
        assertEqual(m._slotForChannel(0), 0, 'MPE Ch 1 maps to slot 0');
        m.onMidiMessage({ data: new Uint8Array([0xB2, 74, 50]) }); // Member Ch 3 must not clobber MPE baseChannel
        assertEqual(m.baseChannel, 15, 'MPE mode ignores channel auto-detect on member channels');

        // 7. Outdated hardware updater badge, Settings telemetry link, and MPE telemetry
        const mockBadge = document.createElement('a');
        mockBadge.id = 'fw-version-badge';
        const mockFwVal = document.createElement('span');
        mockFwVal.id = 'settings-fw-value';
        const mockFwLink = document.createElement('a');
        mockFwLink.id = 'settings-fw-update-link';
        const mockChA = document.createElement('span');
        mockChA.id = 'settings-ch-a';
        const mockChB = document.createElement('span');
        mockChB.id = 'settings-ch-b';
        document.registerMockElement('fw-version-badge', mockBadge);
        document.registerMockElement('settings-fw-value', mockFwVal);
        document.registerMockElement('settings-fw-update-link', mockFwLink);
        document.registerMockElement('settings-ch-a', mockChA);
        document.registerMockElement('settings-ch-b', mockChB);
        try {
            const ovApp = new App();
            ovApp.midi.baseChannel = 15;
            ovApp.updateFirmwareUI();
            assert(mockBadge.classList.contains('fw-badge-hidden'), 'Badge hidden when disconnected');
            assertEqual(mockChA.textContent, 'A: Ch 1', 'MPE telemetry displays A: Ch 1');
            assertEqual(mockChB.textContent, 'B: Ch 16 (MPE)', 'MPE telemetry displays B: Ch 16 (MPE)');
            assertEqual(mockFwLink.classList.contains('settings-fw-update-hidden'), true, 'Settings updater link hidden when disconnected');

            ovApp.midi.inPort = { id: 'in', name: 'MicroMonsta 2' };
            ovApp.midi.outPort = { id: 'out', name: 'MicroMonsta 2' };
            ovApp.midi.hardwareResponsive = true;
            ovApp.midi.permissionError = null;
            ovApp.midi.liveSync = true;
            ovApp.midi.setDetectedFirmware('v3.0', SYSEX_V3_0_FW_ID);
            assertEqual(ovApp.midi.liveSync, false, 'Detecting v3.0 disables Live Sync automatically');
            assertEqual(mockBadge.textContent, 'FW v3.0 · Update', 'Outdated v3.0 shows FW v3.0 · Update badge');
            assertEqual(mockBadge.getAttribute('href'), 'https://www.audiothingies.com/tools/micromonsta2_updater/', 'v3.0 badge links to official updater');
            assertEqual(mockFwVal.textContent, 'FW v3.0', 'Settings telemetry shows FW v3.0');
            assertEqual(mockFwLink.classList.contains('settings-fw-update-hidden'), false, 'Settings updater link shown for outdated hardware');

            ovApp.midi.setDetectedFirmware('v3.1', SYSEX_V3_1_FW_ID, { major: 3, minor: 1, patch: 1, label: '3.1.1' });
            assertEqual(mockBadge.textContent, 'FW v3.1.1', 'Supported v3.1.1 shows FW v3.1.1 badge');
            assert(!mockBadge.hasAttribute('href'), 'Supported v3.1.1 badge has no updater href');
            assertEqual(mockFwLink.classList.contains('settings-fw-update-hidden'), true, 'Settings updater link hidden for v3.1.1');
        } finally {
            document.registerMockElement('fw-version-badge', null);
            document.registerMockElement('settings-fw-value', null);
            document.registerMockElement('settings-fw-update-link', null);
            document.registerMockElement('settings-ch-a', null);
            document.registerMockElement('settings-ch-b', null);
        }
    });

    await runSection('\n--- [78] Bitimbral Part A/B SysEx Dump Queue Attribution Tests ---', async () => {
        const wait = (ms) => new Promise(r => setTimeout(r, ms));
        const patchX = new MM2Program();
        patchX.name = 'PATCH_X';
        patchX.setValue('FILTER_FREQ', 111);
        const patchY = new MM2Program();
        patchY.name = 'PATCH_Y';
        patchY.setValue('FILTER_FREQ', 222);

        // 1. Overlapping probe + fetchActiveProgram(0, { probe: 'load' }) never routes Patch Y to Part A
        const raceApp = new App();
        if (raceApp.tabSync) {
            raceApp.tabSync.destroy();
            raceApp.tabSync = null;
        }
        raceApp.midi.saveSettings = () => { };
        raceApp.showNotification = () => { };
        raceApp.modeProbeTimeoutMs = 400;
        raceApp.midi.inPort = { id: 'mm2-in', name: 'MicroMonsta 2' };
        const sentCmds = [];
        raceApp.midi.outPort = {
            id: 'mm2-out',
            name: 'MicroMonsta 2',
            send: (bytes) => { sentCmds.push(bytes[6]); }
        };

        // Start a hardware probe (0x41) whose reply has not arrived yet, then start full fetch
        raceApp.midi.probeHardware(2500);
        raceApp.fetchActiveProgram(0, { probe: 'load' });
        assertEqual(sentCmds.filter(c => c === 0x41).length, 2, 'Two Part A requests dispatched on wire');

        // Reply 1 arrives -> loads Patch X into Part A and schedules Part B probe in 150ms
        raceApp.midi.handleCompleteSysEx(patchX.toSysEx(-1));
        assertEqual(raceApp.timbreA.name, 'PATCH_X', 'Part A receives Patch X from first reply');
        await wait(200);
        assert(sentCmds.includes(0x42), 'Part B probe (0x42) dispatched after Part A');

        // Delayed second 0x41 reply arrives after 0x42 was sent, followed by 0x42 reply (Patch Y)
        raceApp.midi.handleCompleteSysEx(patchX.toSysEx(-1));
        raceApp.midi.handleCompleteSysEx(patchY.toSysEx(-1));
        assertEqual(raceApp.timbreA.name, 'PATCH_X', 'Part A keeps Patch X and is not overwritten by Patch Y');
        assertEqual(raceApp.timbreA.getValue('FILTER_FREQ'), 111, 'Part A filter cutoff remains Patch X value');
        assertEqual(raceApp.timbreB.name, 'PATCH_Y', 'Part B receives Patch Y');
        assertEqual(raceApp.timbreB.getValue('FILTER_FREQ'), 222, 'Part B filter cutoff matches Patch Y');
        assertEqual(raceApp.synthTimbralMode, 'bitimbral', 'Mode updated to bitimbral');

        // 2. Calling probeHardware(0) while fetchProgram(1) is pending preserves FIFO slot routing
        const orderMidi = new MidiManager();
        orderMidi.inPort = { id: 'mm2-in', name: 'MicroMonsta 2' };
        orderMidi.outPort = { id: 'mm2-out', name: 'MicroMonsta 2', send: () => { } };
        const received = [];
        orderMidi.on('program-received', ({ program, slot }) => {
            received.push({ name: program.name, slot });
        });

        orderMidi.fetchProgram(1); // 0x42 pending first
        orderMidi.probeHardware(2000); // 0x41 queued second
        orderMidi.handleCompleteSysEx(patchY.toSysEx(-1)); // 0x42 reply arrives first
        orderMidi.handleCompleteSysEx(patchX.toSysEx(-1)); // 0x41 reply arrives second
        assertEqual(received[0].name, 'PATCH_Y', 'First reply is Patch Y');
        assertEqual(received[0].slot, 1, 'Patch Y is routed to Part B even after probeHardware(0) queued');
        assertEqual(received[1].name, 'PATCH_X', 'Second reply is Patch X');
        assertEqual(received[1].slot, 0, 'Patch X is routed to Part A');
    });

    await runSection('\n--- [79] Load-Time Async Port Open, Reload Leadership & Send Failure Standby Exit Tests ---', async () => {
        const wait = (ms) => new Promise(r => setTimeout(r, ms));
        const statusDot = { className: '' };
        const statusText = { textContent: '', title: '' };
        document.registerMockElement('midi-status-dot', statusDot);
        document.registerMockElement('midi-status-text', statusText);

        try {
            // 1. Async MIDIPort.open() on load awaits port open before sending probe and exits Standby
            const asyncApp = new App();
            if (asyncApp.tabSync) {
                asyncApp.tabSync.destroy();
                asyncApp.tabSync = null;
            }
            asyncApp.librarian.init = async () => { };
            asyncApp.buildEditorUI = () => { };
            asyncApp.buildLibrarianUI = () => { };
            asyncApp.buildSettingsUI = () => { };
            asyncApp.buildAuditionUI = () => { };
            asyncApp.switchView = () => { };
            asyncApp.showNotification = () => { };
            asyncApp.promptReconnectSync = async () => { };
            asyncApp.midi.saveSettings = () => { };

            let sentWhileClosed = false;
            const closedIn = {
                id: 'mm2-in',
                name: 'MicroMonsta 2',
                state: 'connected',
                connection: 'closed',
                addEventListener: () => { },
                removeEventListener: () => { },
                open: () => new Promise((resolve) => {
                    setTimeout(() => {
                        closedIn.connection = 'open';
                        resolve(closedIn);
                    }, 15);
                })
            };
            const closedOut = {
                id: 'mm2-out',
                name: 'MicroMonsta 2',
                state: 'connected',
                connection: 'closed',
                open: () => new Promise((resolve) => {
                    setTimeout(() => {
                        closedOut.connection = 'open';
                        resolve(closedOut);
                    }, 15);
                }),
                send: (msg) => {
                    if (closedIn.connection !== 'open' || closedOut.connection !== 'open') {
                        sentWhileClosed = true;
                        throw new Error('Port not open');
                    }
                    if (msg[6] === 0x41) {
                        setTimeout(() => {
                            const reply = new MM2Program();
                            reply.name = 'OPEN_OK';
                            asyncApp.midi.handleCompleteSysEx(reply.toSysEx(-1));
                        }, 5);
                    }
                }
            };
            asyncApp.midi.init = async () => {
                asyncApp.midi.midiAccess = {
                    inputs: new Map([['mm2-in', closedIn]]),
                    outputs: new Map([['mm2-out', closedOut]])
                };
                asyncApp.midi.autoSelectPorts();
                return true;
            };

            await asyncApp.init();
            assertEqual(sentWhileClosed, false, 'Probe does not send before async MIDIPort.open() finishes');
            await wait(60);
            assertEqual(asyncApp.midi.hardwareResponsive, true, 'Hardware marked responsive after async open and probe');
            assertEqual(statusText.textContent, 'Connected', 'Status transitions from Standby to Connected after async open');

            // 2. Leadership promotion after reload triggers _probeIfNeeded when still Standby
            const promoApp = new App();
            promoApp.librarian.init = async () => { };
            promoApp.buildEditorUI = () => { };
            promoApp.buildLibrarianUI = () => { };
            promoApp.buildSettingsUI = () => { };
            promoApp.buildAuditionUI = () => { };
            promoApp.switchView = () => { };
            promoApp.showNotification = () => { };
            promoApp.promptReconnectSync = async () => { };
            promoApp.midi.saveSettings = () => { };
            promoApp.midi.init = async () => {
                promoApp.midi.inPort = { id: 'p-in', name: 'MicroMonsta 2', addEventListener: () => { }, removeEventListener: () => { } };
                promoApp.midi.outPort = {
                    id: 'p-out',
                    name: 'MicroMonsta 2',
                    send: (msg) => {
                        if (msg[6] === 0x41) {
                            setTimeout(() => {
                                const p = new MM2Program();
                                p.name = 'PROMO';
                                promoApp.midi.handleCompleteSysEx(p.toSysEx(-1));
                            }, 5);
                        }
                    }
                };
                return true;
            };

            // Simulate transient follower state during reload before lock acquisition
            promoApp.tabSync.setLeadership(false);
            await promoApp.init();
            assertEqual(promoApp.midi.hardwareResponsive, null, 'Transient follower skips initial probe during init');
            promoApp.tabSync.setLeadership(true);
            await wait(30);
            assertEqual(promoApp.midi.hardwareResponsive, true, 'Promoting to leader probes hardware and exits Standby');
            promoApp.tabSync.destroy();

            // 3. pagehide destroys tabSync to clean up fallback lease across reloads
            let destroyedOnPageHide = false;
            const hideApp = new App();
            hideApp.tabSync = { destroy: () => { destroyedOnPageHide = true; } };
            hideApp.setupBeforeUnloadGuard();
            if (typeof window._mm2PageHideHandler === 'function') {
                window._mm2PageHideHandler();
            }
            assertEqual(destroyedOnPageHide, true, 'pagehide handler destroys tabSync cleanly');

            // 4. Send failure on final probe attempt marks No Response instead of staying Standby
            const failSendMidi = new MidiManager();
            failSendMidi.saveSettings = () => { };
            failSendMidi.inPort = { id: 'f-in', name: 'MicroMonsta 2' };
            failSendMidi.outPort = {
                id: 'f-out',
                name: 'MicroMonsta 2',
                send: () => { throw new Error('Device disconnected'); }
            };
            let failProbeEnd = null;
            failSendMidi.on('probe-end', ({ success }) => { failProbeEnd = success; });
            const started = failSendMidi.probeHardware(50, { retries: 0 });
            assertEqual(started, false, 'probeHardware returns false when immediate send fails with 0 retries');
            assertEqual(failSendMidi.hardwareResponsive, false, 'Failed probe marks hardwareResponsive=false instead of null Standby');
            assertEqual(failProbeEnd, false, 'Failed probe emits probe-end with success=false');
        } finally {
            document.registerMockElement('midi-status-dot', null);
            document.registerMockElement('midi-status-text', null);
        }
    });

    await runSection('\n--- [80] v3.1 SYSTEM 0x48 Channel Auto-Sync & Mismatch Detection Tests ---', async () => {
        const wait = (ms) => new Promise(r => setTimeout(r, ms));
        const makeSystemDump = (baseChannel, systemMode = 1, midiFeedback = 3) => {
            const bytes = new Uint8Array(SYSEX_SYSTEM_LEN);
            bytes.set(SYSEX_HEADER, 0);
            bytes[OFFSET_CMD] = CMD_SYSTEM_DUMP;
            bytes[OFFSET_FW] = SYSEX_V3_1_FW_ID;
            bytes[8] = systemMode;
            bytes[9] = baseChannel;
            bytes[10] = midiFeedback;
            bytes[SYSEX_SYSTEM_LEN - 1] = SYSEX_END;
            return bytes;
        };

        // 1. parseSystemSysEx validation
        const parsedSys = parseSystemSysEx(makeSystemDump(9, 1, 3));
        assert(parsedSys !== null, 'parseSystemSysEx parses valid 44-byte 0x08 dump');
        assertEqual(parsedSys.baseChannel, 9, 'parseSystemSysEx extracts baseChannel 9 (Ch 10)');
        assertEqual(parsedSys.systemMode, 1, 'parseSystemSysEx extracts systemMode 1 (Bitimbral)');
        assertEqual(parseSystemSysEx(makeSystemDump(16)), null, 'parseSystemSysEx rejects baseChannel > 15');
        assertEqual(parseSystemSysEx(new Uint8Array([0xF0, 0x00, 0x21, 0x22, 0x4D, 0x02, 0x08, 0xF7])), null, 'parseSystemSysEx rejects invalid length');

        // 2. Connect probe queries 0x48 and auto-syncs baseChannel to MM2 hardware
        const statusDot = { className: '' };
        const statusText = { textContent: '', title: '' };
        const linkDot = { className: '' };
        const linkState = { textContent: '' };
        const chA = { textContent: '' };
        const chB = { textContent: '' };
        const btnProbe = document.createElement('button');
        btnProbe.id = 'btn-probe-hardware';
        btnProbe.className = 'btn';
        const btnLiveSync = document.createElement('button');
        btnLiveSync.id = 'btn-prog-live-sync';
        btnLiveSync.className = 'btn-param-toggle btn-live-sync';
        btnLiveSync.innerHTML = '<span class="toggle-label">Live Sync</span><span class="toggle-state-badge">OFF</span>';
        const btnFetch = document.createElement('button');
        btnFetch.id = 'btn-prog-fetch';
        const btnPush = document.createElement('button');
        btnPush.id = 'btn-prog-push';

        const regIds = [
            ['midi-status-dot', statusDot],
            ['midi-status-text', statusText],
            ['settings-link-dot', linkDot],
            ['settings-link-state', linkState],
            ['settings-ch-a', chA],
            ['settings-ch-b', chB],
            ['btn-probe-hardware', btnProbe],
            ['btn-prog-live-sync', btnLiveSync],
            ['btn-prog-fetch', btnFetch],
            ['btn-prog-push', btnPush]
        ];
        for (const [id, el] of regIds) document.registerMockElement(id, el);

        try {
            const chApp = new App();
            if (chApp.tabSync) {
                chApp.tabSync.destroy();
                chApp.tabSync = null;
            }
            chApp.midi.saveSettings = () => { };
            chApp.showNotification = () => { };
            chApp.midi.baseChannel = 2; // Stale Ch 3 in local settings
            let hwChannel = 11; // MM2 hardware is on Ch 12

            chApp.midi.midiAccess = { inputs: new Map(), outputs: new Map() };
            chApp.midi.inPort = { id: 'ch-in', name: 'MicroMonsta 2' };
            chApp.midi.outPort = {
                id: 'ch-out',
                name: 'MicroMonsta 2',
                send: (bytes) => {
                    if (bytes[6] === 0x41) {
                        setTimeout(() => {
                            const p = new MM2Program();
                            p.name = 'CH_TEST';
                            chApp.midi.handleCompleteSysEx(p.toSysEx(-1));
                            chApp.midi.handleCompleteSysEx(new Uint8Array([0xF0, 0x00, 0x21, 0x22, 0x4D, 0x02, CMD_STATUS, STATUS_OK, 0xF7]));
                        }, 5);
                    } else if (bytes[6] === CMD_QUERY_SYSTEM) {
                        setTimeout(() => {
                            chApp.midi.handleCompleteSysEx(makeSystemDump(hwChannel));
                            chApp.midi.handleCompleteSysEx(new Uint8Array([0xF0, 0x00, 0x21, 0x22, 0x4D, 0x02, CMD_STATUS, STATUS_OK, 0xF7]));
                        }, 5);
                    } else if (bytes[6] === CMD_QUERY_FW_ID) {
                        setTimeout(() => {
                            chApp.midi.handleCompleteSysEx(new Uint8Array([0xF0, 0x00, 0x21, 0x22, 0x4D, 0x02, CMD_FW_ID_REPLY, 3, 1, 1, 0xF7]));
                            chApp.midi.handleCompleteSysEx(new Uint8Array([0xF0, 0x00, 0x21, 0x22, 0x4D, 0x02, CMD_STATUS, STATUS_OK, 0xF7]));
                        }, 5);
                    }
                }
            };
            chApp.buildSettingsUI();
            chApp.setupProgramBar();

            chApp.midi.probeHardware(500);
            await wait(45);
            assertEqual(chApp.midi.hardwareBaseChannel, 11, '0x48 SYSTEM query records hardware channel');
            assertEqual(chApp.midi.baseChannel, 11, 'Connect probe auto-syncs baseChannel to hardware channel (Ch 12)');
            assertEqual(statusText.textContent, 'Connected', 'Header status shows Connected after channel sync');
            assertEqual(linkState.textContent, 'Connected', 'Settings telemetry shows Connected after channel sync');
            assertEqual(chA.textContent, 'A: Ch 12', 'Settings Part A channel reflects Ch 12');
            assertEqual(chB.textContent, 'B: Ch 13', 'Settings Part B channel reflects Ch 13');

            // 3. Re-probing after channel change on hardware (e.g. MPE = 15) auto-syncs seamlessly
            hwChannel = 15; // MPE on hardware
            btnProbe.onclick();
            await wait(45);
            assertEqual(chApp.midi.baseChannel, 15, 'Test Connection auto-syncs to MPE (15) from hardware');
            assertEqual(statusText.textContent, 'Connected', 'Header status remains Connected after MPE sync');
            assertEqual(chA.textContent, 'A: Ch 1', 'MPE Part A telemetry displays A: Ch 1');
            assertEqual(chB.textContent, 'B: Ch 16 (MPE)', 'MPE Part B telemetry displays B: Ch 16 (MPE)');
            assertEqual(btnLiveSync.disabled, false, 'Live Sync stays enabled after channel sync');

            // 4. Settings HTML no longer exposes manual Base Channel override
            if (typeof globalThis !== 'undefined' && globalThis.INDEX_HTML) {
                assert(!globalThis.INDEX_HTML.includes('id="settings-base-channel"'), 'Settings view removes manual #settings-base-channel dropdown');
            }
        } finally {
            for (const [id] of regIds) document.registerMockElement(id, null);
        }
    });

    await runSection('\n--- [81] v3.1 Connect Handshake, 0x09/0x19 State, and 0x44/0x04 Addressed I/O ---', async () => {
        const wait = (ms) => new Promise(r => setTimeout(r, ms));
        const makeMockV31Device = ({ fw = [3, 1, 0], sysMode = 1, ch = 11, fb = 3, failFirstBusy = false } = {}) => {
            const sentCmds = [];
            let busyUsed = false;
            const progA = new MM2Program();
            progA.name = 'LIVE A';
            const progB = new MM2Program();
            progB.name = 'LIVE B';
            const midi = new MidiManager();
            midi.inPort = { id: 'in-1', name: 'MM2', open: () => Promise.resolve() };
            const sendStatus = (code) => {
                midi.onMidiMessage({ data: new Uint8Array([0xF0, 0x00, 0x21, 0x22, 0x4D, 0x02, CMD_STATUS, code, 0xF7]) });
            };
            midi.outPort = {
                id: 'out-1',
                name: 'MM2',
                open: () => Promise.resolve(),
                send: (bytes) => {
                    const cmd = bytes[6];
                    sentCmds.push(cmd);
                    setTimeout(() => {
                        if (cmd === CMD_QUERY_FW_ID) {
                            midi.onMidiMessage({ data: new Uint8Array([0xF0, 0x00, 0x21, 0x22, 0x4D, 0x02, CMD_FW_ID_REPLY, fw[0], fw[1], fw[2], 0xF7]) });
                            sendStatus(STATUS_OK);
                        } else if (cmd === CMD_QUERY_SYSTEM) {
                            const msg = new Uint8Array(SYSEX_SYSTEM_LEN);
                            msg.set(SYSEX_HEADER, 0);
                            msg[6] = CMD_SYSTEM_DUMP;
                            msg[7] = SYSEX_V3_1_FW_ID;
                            msg[8] = sysMode;
                            msg[9] = ch;
                            msg[10] = fb;
                            msg[SYSEX_SYSTEM_LEN - 1] = SYSEX_END;
                            midi.onMidiMessage({ data: msg });
                            sendStatus(STATUS_OK);
                        } else if (cmd === CMD_QUERY_ACTIVE_RAM) {
                            const len = sysMode === 1 ? SYSEX_ACTIVE_BITIMBRAL_LEN : SYSEX_ACTIVE_MONO_LEN;
                            const msg = new Uint8Array(len);
                            msg.set(SYSEX_HEADER, 0);
                            msg[6] = CMD_ACTIVE_RAM;
                            msg[7] = sysMode;
                            msg.set(encodePBlock(progA, 1, 14), 8);
                            if (sysMode === 1) msg.set(encodePBlock(progB, 2, 25), 218);
                            msg[len - 1] = SYSEX_END;
                            midi.onMidiMessage({ data: msg });
                            sendStatus(STATUS_OK);
                        } else if (cmd === CMD_QUERY_WT_NAMES) {
                            const msg = new Uint8Array(SYSEX_WT_NAMES_LEN);
                            msg.set(SYSEX_HEADER, 0);
                            msg[6] = CMD_WT_NAMES_REPLY;
                            msg.fill(0x20, 7, SYSEX_WT_NAMES_LEN - 1);
                            msg.set(new TextEncoder().encode('UserTable01'), 7);
                            msg[SYSEX_WT_NAMES_LEN - 1] = SYSEX_END;
                            midi.onMidiMessage({ data: msg });
                            sendStatus(STATUS_OK);
                        } else if (cmd === CMD_QUERY_ADDRESSED) {
                            const layer = bytes[7];
                            if (layer === 1 && sysMode === 0) {
                                sendStatus(STATUS_INVALID);
                            } else {
                                const p = layer === 1 ? progB : progA;
                                midi.onMidiMessage({ data: encodeAddressedProgramSysEx(p, layer, 1, layer === 1 ? 25 : 14) });
                                sendStatus(STATUS_OK);
                            }
                        } else if (cmd === CMD_LOAD_ADDRESSED) {
                            if (failFirstBusy && !busyUsed) {
                                busyUsed = true;
                                sendStatus(STATUS_BUSY);
                            } else if (bytes[7] === 1 && sysMode === 0) {
                                sendStatus(STATUS_INVALID);
                            } else {
                                sendStatus(STATUS_OK);
                            }
                        }
                    }, 3);
                }
            };
            return { midi, sentCmds, progA, progB };
        };

        // 1. Recommended v3.1 connectHandshake runs 0x7F -> 0x48 -> 0x49 -> 0x71 in sequence
        const dev = makeMockV31Device({ fw: [3, 1, 2], sysMode: 1, ch: 11, fb: 3 });
        const hs = await dev.midi.connectHandshake({ autoSyncChannel: true, includeWavetables: true });
        assertEqual(hs.protocol, 'v3.1', 'connectHandshake resolves v3.1 protocol');
        assertEqual(dev.sentCmds.join(','), [CMD_QUERY_FW_ID, CMD_QUERY_SYSTEM, CMD_QUERY_ACTIVE_RAM, CMD_QUERY_WT_NAMES].join(','), 'connectHandshake executes exact 7F, 48, 49, 71 order');
        assertEqual(hs.fwId.label, '3.1.2', 'connectHandshake returns firmware semver');
        assertEqual(dev.midi.baseChannel, 11, 'connectHandshake syncs baseChannel via 0x48');
        assertEqual(dev.midi.hardwareMidiFeedback, 3, 'connectHandshake captures hardwareMidiFeedback');
        assertEqual(hs.activeRam.systemMode, 1, 'connectHandshake captures Bitimbral mode from 0x09');
        assertEqual(hs.activeRam.partB.bank, 2, '0x09 retains Part B save bank');
        assertEqual(hs.activeRam.partB.program, 25, '0x09 retains Part B save program');
        assertEqual(dev.midi.hardwareWavetableNames[0], 'UserTable01', '0x71 populates hardware wavetable names');

        // 2. Unsolicited 0x19 does not satisfy or corrupt an in-flight 0x49 query
        const panelEvents = [];
        dev.midi.on('panel-state-received', (e) => panelEvents.push(e));
        const pending49 = dev.midi.queryActiveRamState(500);
        const notify19 = new Uint8Array(SYSEX_ACTIVE_MONO_LEN);
        notify19.set(SYSEX_HEADER, 0);
        notify19[6] = CMD_PANEL_NOTIFY;
        notify19[7] = SYSTEM_MODE_MONOTIMBRAL;
        notify19.set(encodePBlock(dev.progA, 0, 7), 8);
        notify19[SYSEX_ACTIVE_MONO_LEN - 1] = SYSEX_END;
        dev.midi.onMidiMessage({ data: notify19 }); // Immediate unsolicited 0x19 before 0x09 reply
        const ramRes = await pending49;
        assertEqual(panelEvents.length, 1, '0x19 emits panel-state-received independently');
        assertEqual(panelEvents[0].partA.program, 7, '0x19 carries panel save program');
        assertEqual(ramRes && ramRes.systemMode, 1, 'In-flight 0x49 waits for genuine 0x09 reply instead of 0x19');

        // 3. 0x44 queryAddressedProgram and 0x04 sendAddressedProgram with BUSY retry and INVALID
        const qA = await dev.midi.queryAddressedProgram(0, 500);
        assertEqual(qA && qA.bank, 1, 'queryAddressedProgram 0x44 returns Part A bank');
        const busyDev = makeMockV31Device({ sysMode: 0, failFirstBusy: true });
        await busyDev.midi.connectHandshake({ includeWavetables: false });
        const sendOk = await busyDev.midi.sendAddressedProgram(busyDev.progA, 0, 2, 19, { busyRetryDelayMs: 10 });
        assertEqual(sendOk.ok, true, 'sendAddressedProgram 0x04 retries BUSY and succeeds on OK');
        const sendInvalid = await busyDev.midi.sendAddressedProgram(busyDev.progB, 1, 0, 0);
        assertEqual(sendInvalid.ok, false, 'sendAddressedProgram 0x04 reports non-OK for inactive Part B');
        assertEqual(sendInvalid.code, STATUS_INVALID, 'sendAddressedProgram returns STATUS_INVALID');

        // 4. Outdated v3.0 stops handshake before 0x48/0x49/0x71
        const oldDev = makeMockV31Device({ fw: [3, 0, 5] });
        const oldHs = await oldDev.midi.connectHandshake();
        assertEqual(oldHs.protocol, 'v3.0', 'connectHandshake detects v3.0 from 0x3F');
        assertEqual(oldDev.sentCmds.length, 1, 'connectHandshake halts after 0x7F when firmware is outdated');
    });

    await runSection('\n--- [82] v3.1 App Integration: Handshake, 0x49/0x04 Fetch/Push, 0x19 Notify & Feedback UI ---', async () => {
        const wait = (ms) => new Promise(r => setTimeout(r, ms));
        const fwEl = document.createElement('span');
        const fbEl = document.createElement('span');
        const btnEnableFb = document.createElement('button');
        btnEnableFb.id = 'btn-enable-hw-feedback';
        btnEnableFb.className = 'settings-hw-action-btn settings-fw-update-hidden';
        const btnPartA = document.createElement('button');
        const btnPartB = document.createElement('button');
        const syncDialog = document.createElement('dialog');
        syncDialog.open = false;
        syncDialog.showModal = function() { this.open = true; };
        syncDialog.close = function(val) {
            this.open = false;
            this.returnValue = val || '';
            this.dispatchEvent({ type: 'close' });
        };
        const titleEl = { textContent: '' };
        const descEl = { textContent: '' };
        const fetchDetailEl = { textContent: '' };
        const pushDetailEl = { textContent: '' };
        const ignoreBtn = { textContent: '' };

        const regIds = [
            ['settings-fw-value', fwEl],
            ['settings-hw-feedback', fbEl],
            ['btn-enable-hw-feedback', btnEnableFb],
            ['btn-part-a', btnPartA],
            ['btn-part-b', btnPartB],
            ['sync-action-dialog', syncDialog],
            ['sync-action-title', titleEl],
            ['sync-action-desc', descEl],
            ['sync-action-fetch-detail', fetchDetailEl],
            ['sync-action-push-detail', pushDetailEl],
            ['sync-action-ignore-btn', ignoreBtn]
        ];
        for (const [id, el] of regIds) document.registerMockElement(id, el);

        try {
            const app = new App();
            if (app.tabSync) {
                app.tabSync.destroy();
                app.tabSync = null;
            }
            app.midi.saveSettings = () => { };
            app.showNotification = () => { };
            app.midi.baseChannel = 11;

            let hwFb = 1; // CC only initially
            let hwSysMode = 1; // Bitimbral
            const hwProgA = new MM2Program();
            hwProgA.name = 'HW A1';
            const hwProgB = new MM2Program();
            hwProgB.name = 'HW B1';
            const sentCmds = [];
            const sentMsgs = [];

            const sendStatus = (code) => {
                app.midi.onMidiMessage({ data: new Uint8Array([0xF0, 0x00, 0x21, 0x22, 0x4D, 0x02, CMD_STATUS, code, 0xF7]) });
            };

            app.midi.midiAccess = { inputs: new Map(), outputs: new Map() };
            app.midi.inPort = { id: 'v31-in', name: 'MicroMonsta 2' };
            app.midi.outPort = {
                id: 'v31-out',
                name: 'MicroMonsta 2',
                send: (bytes) => {
                    sentMsgs.push(new Uint8Array(bytes));
                    if ((bytes[0] & 0xF0) === 0xB0) {
                        // Track NRPN 2050 = 3 written on Layer A channel
                        if (bytes.length >= 9 && bytes[1] === 99 && bytes[2] === 16 && bytes[4] === 98 && bytes[5] === 2 && bytes[7] === 6) {
                            hwFb = bytes[8];
                        }
                        return;
                    }
                    const cmd = bytes[6];
                    sentCmds.push(cmd);
                    setTimeout(() => {
                        if (cmd === 0x41) {
                            app.midi.handleCompleteSysEx(hwProgA.toSysEx(-1));
                            sendStatus(STATUS_OK);
                        } else if (cmd === CMD_QUERY_SYSTEM) {
                            const sysMsg = new Uint8Array(SYSEX_SYSTEM_LEN);
                            sysMsg.set(SYSEX_HEADER, 0);
                            sysMsg[6] = CMD_SYSTEM_DUMP;
                            sysMsg[7] = SYSEX_V3_1_FW_ID;
                            sysMsg[8] = hwSysMode;
                            sysMsg[9] = 11;
                            sysMsg[10] = hwFb;
                            sysMsg[SYSEX_SYSTEM_LEN - 1] = SYSEX_END;
                            app.midi.handleCompleteSysEx(sysMsg);
                            sendStatus(STATUS_OK);
                        } else if (cmd === CMD_QUERY_FW_ID) {
                            app.midi.handleCompleteSysEx(new Uint8Array([0xF0, 0x00, 0x21, 0x22, 0x4D, 0x02, CMD_FW_ID_REPLY, 3, 1, 4, 0xF7]));
                            sendStatus(STATUS_OK);
                        } else if (cmd === CMD_QUERY_WT_NAMES) {
                            const wtMsg = new Uint8Array(SYSEX_WT_NAMES_LEN);
                            wtMsg.set(SYSEX_HEADER, 0);
                            wtMsg[6] = CMD_WT_NAMES_REPLY;
                            wtMsg.fill(0x20, 7, SYSEX_WT_NAMES_LEN - 1);
                            wtMsg.set(new TextEncoder().encode('BellTable'), 7);
                            wtMsg[SYSEX_WT_NAMES_LEN - 1] = SYSEX_END;
                            app.midi.handleCompleteSysEx(wtMsg);
                            sendStatus(STATUS_OK);
                        } else if (cmd === CMD_QUERY_ACTIVE_RAM) {
                            const len = hwSysMode === 0 ? SYSEX_ACTIVE_MONO_LEN : SYSEX_ACTIVE_BITIMBRAL_LEN;
                            const msg = new Uint8Array(len);
                            msg.set(SYSEX_HEADER, 0);
                            msg[6] = CMD_ACTIVE_RAM;
                            msg[7] = hwSysMode;
                            msg.set(encodePBlock(hwProgA, 2, 18), 8);
                            if (hwSysMode !== 0) msg.set(encodePBlock(hwProgB, 1, 33), 218);
                            msg[len - 1] = SYSEX_END;
                            app.midi.handleCompleteSysEx(msg);
                            sendStatus(STATUS_OK);
                        } else if (cmd === CMD_LOAD_ADDRESSED) {
                            sendStatus(STATUS_OK);
                        }
                    }, 3);
                }
            };

            app.buildSettingsUI();
            app.midi.probeHardware(500);
            await wait(80);

            assertEqual(fwEl.textContent, 'FW v3.1.4', 'Telemetry shows semver from 0x3F after probe');
            assertEqual(fbEl.textContent, 'CC', 'Feedback telemetry shows current hardware mode (CC)');
            assertEqual(btnEnableFb.classList.contains('settings-fw-update-hidden'), false, 'Enable NRPN + SysEx button visible when feedback != 3');

            await btnEnableFb.onclick();
            assertEqual(hwFb, 3, 'Clicking Enable button sends SYSTEM NRPN 2050 = 3');
            assertEqual(fbEl.textContent, 'NRPN + SysEx', 'Feedback telemetry updates to NRPN + SysEx after re-query');
            assertEqual(btnEnableFb.classList.contains('settings-fw-update-hidden'), true, 'Enable button hides once feedback is NRPN + SysEx');

            // 2. fetchActiveProgram on confirmed v3.1 uses 0x49 and preserves hardware save addresses
            sentCmds.length = 0;
            app.fetchActiveProgram(0, { probe: 'load' });
            await wait(30);
            assert(sentCmds.includes(CMD_QUERY_ACTIVE_RAM), 'fetchActiveProgram uses 0x49 on verified v3.1 hardware');
            assert(!sentCmds.includes(0x42), 'fetchActiveProgram skips 0x42 probe timeout heuristic on v3.1');
            assertEqual(app.synthTimbralMode, 'bitimbral', '0x49 sets bitimbral mode directly');
            assertEqual(app.timbreA.name, 'HW A1', '0x49 loads Part A program');
            assertEqual(app.timbreA.hardwareBank, 2, '0x49 preserves Part A save bank');
            assertEqual(app.timbreA.hardwareProgram, 18, '0x49 preserves Part A save program');
            assertEqual(app.timbreB.name, 'HW B1', '0x49 loads Part B program');
            assertEqual(app.timbreB.hardwareProgram, 33, '0x49 preserves Part B save program');

            // 3. _sendActiveProgramToHardware uses 0x04 with preserved address on v3.1
            sentCmds.length = 0;
            sentMsgs.length = 0;
            app.activeSlot = 0;
            app.timbreA.setValue('FILTER_FREQ', 140);
            assertEqual(app._sendActiveProgramToHardware(), true, '_sendActiveProgramToHardware returns true');
            await wait(20);
            const sent04 = sentMsgs.find(m => m[6] === CMD_LOAD_ADDRESSED);
            assert(!!sent04, '_sendActiveProgramToHardware sends 0x04 on v3.1');
            assertEqual(sent04 && sent04[8], 2, '0x04 push preserves Part A bank');
            assertEqual(sent04 && sent04[9], 18, '0x04 push preserves Part A program');

            // 4. Unsolicited 0x19 keeps editor unchanged and marks modified (no modal) when Live Sync is OFF, and auto-applies when Live Sync is ON
            const panelProgA = new MM2Program();
            panelProgA.name = 'PANEL A';
            const make19Mono = (prog, bank, pnum) => {
                const m = new Uint8Array(SYSEX_ACTIVE_MONO_LEN);
                m.set(SYSEX_HEADER, 0);
                m[6] = CMD_PANEL_NOTIFY;
                m[7] = SYSTEM_MODE_MONOTIMBRAL;
                m.set(encodePBlock(prog, bank, pnum), 8);
                m[SYSEX_ACTIVE_MONO_LEN - 1] = SYSEX_END;
                return m;
            };
            const prevNameBefore19 = app.timbreA.name;
            app.midi.liveSync = false;
            app.midi.onMidiMessage({ data: make19Mono(panelProgA, 0, 9) });
            await wait(10);
            assertEqual(app.timbreA.name, prevNameBefore19, '0x19 does not overwrite clean editor when Live Sync is OFF');
            assertEqual(app.syncStatus, 'modified', '0x19 marks editor out-of-sync (modified) when Live Sync is OFF');
            assertEqual(syncDialog.open, false, '0x19 does not open a modal dialog when Live Sync is OFF');

            // Make editor dirty with Live Sync OFF -> 0x19 also leaves editor untouched without modal
            app.timbreA.setValue('OSC1_SHAPE', 77);
            const panelProgA2 = new MM2Program();
            panelProgA2.name = 'PANEL A2';
            app.midi.onMidiMessage({ data: make19Mono(panelProgA2, 1, 5) });
            await wait(15);
            assertEqual(app.timbreA.name, prevNameBefore19, '0x19 does not overwrite unsaved editor edits when Live Sync is OFF');
            assertEqual(app.syncStatus, 'modified', '0x19 keeps syncStatus modified when Live Sync is OFF');
            assertEqual(syncDialog.open, false, '0x19 does not open conflict prompt when Live Sync is OFF');

            // With Live Sync ON -> 0x19 auto-applies hardware snapshot
            app.midi.liveSync = true;
            app.midi.onMidiMessage({ data: make19Mono(panelProgA, 0, 9) });
            await wait(10);
            assertEqual(app.synthTimbralMode, 'monotimbral', '0x19 auto-updates mode when Live Sync is ON');
            assertEqual(app.timbreA.name, 'PANEL A', '0x19 auto-loads Part A when Live Sync is ON');
            assertEqual(app.timbreA.hardwareProgram, 9, '0x19 updates hardware save address when Live Sync is ON');
            app.midi.liveSync = false;
        } finally {
            for (const [id] of regIds) document.registerMockElement(id, null);
        }
    });

    await runSection('\n--- [83] COMBI 0x05/0x45 Protocol, NRPN 1024-1034, MPE Rules, and Bar UI ---', async () => {
        const wait = (ms) => new Promise(r => setTimeout(r, ms));
        const combiBar = document.createElement('div');
        combiBar.id = 'combi-context-bar';
        combiBar.style = { display: 'none' };
        const regIds = [['combi-context-bar', combiBar]];
        for (const [id, el] of regIds) document.registerMockElement(id, el);

        try {
            const app = new App();
            if (app.tabSync) {
                app.tabSync.destroy();
                app.tabSync = null;
            }
            app.midi.saveSettings = () => { };
            app.showNotification = () => { };
            app.midi.baseChannel = 11;
            app.midi.setDetectedFirmware('v3.1', SYSEX_V3_1_FW_ID, { major: 3, minor: 1, patch: 0, label: '3.1.0' });

            const sentMsgs = [];
            const progA = new MM2Program();
            progA.name = 'CMB A';
            const progB = new MM2Program();
            progB.name = 'CMB B';
            const mockCombi = {
                combi: 22,
                common: { combiMode: 3, splitNote: 64, mixA: 60, mixB: 68, tempo: 140, transposeA: 63, transposeB: 65, pbAssign: 1, mwAssign: 2, atAssign: 0, susAssign: 1 },
                partA: progA,
                partB: progB
            };
            const sendStatus = (code) => {
                app.midi.onMidiMessage({ data: new Uint8Array([0xF0, 0x00, 0x21, 0x22, 0x4D, 0x02, CMD_STATUS, code, 0xF7]) });
            };
            app.midi.inPort = { id: 'c-in', name: 'MicroMonsta 2' };
            app.midi.outPort = {
                id: 'c-out',
                name: 'MicroMonsta 2',
                send: (bytes) => {
                    sentMsgs.push(new Uint8Array(bytes));
                    if (bytes[0] === 0xF0) {
                        const cmd = bytes[6];
                        setTimeout(() => {
                            if (cmd === CMD_QUERY_COMBI) {
                                app.midi.handleCompleteSysEx(encodeCombiSysEx(mockCombi, CMD_LOAD_COMBI));
                                sendStatus(STATUS_OK);
                            } else if (cmd === CMD_QUERY_SYSTEM) {
                                const sysMsg = new Uint8Array(SYSEX_SYSTEM_LEN);
                                sysMsg.set(SYSEX_HEADER, 0);
                                sysMsg[6] = CMD_SYSTEM_DUMP;
                                sysMsg[7] = SYSEX_V3_1_FW_ID;
                                sysMsg[8] = SYSTEM_MODE_COMBI;
                                sysMsg[9] = 11;
                                sysMsg[10] = 3;
                                sysMsg[SYSEX_SYSTEM_LEN - 1] = SYSEX_END;
                                app.midi.handleCompleteSysEx(sysMsg);
                                sendStatus(STATUS_OK);
                            } else if (cmd === CMD_LOAD_COMBI) {
                                sendStatus(STATUS_OK);
                            }
                        }, 3);
                    }
                }
            };

            app.buildCombiContextBar();
            assertEqual(combiBar.style.display, 'none', 'COMBI bar hidden when not in combi mode');

            // 1. Fetch COMBI via 0x45 -> 0x05 populates bar, state, and Part A/B
            const btnFetchCombi = combiBar.querySelector('#btn-combi-fetch');
            assert(!!btnFetchCombi, 'COMBI bar builds Fetch Combi button');
            await btnFetchCombi.onclick();
            assertEqual(app.synthTimbralMode, 'combi', '0x05 fetch switches app to combi mode');
            assertEqual(combiBar.style.display, 'flex', 'COMBI bar becomes visible in combi mode');
            assertEqual(combiBar.querySelector('#combi-slot-badge').textContent, 'C22', 'COMBI badge shows C22');
            assertEqual(app.combiState.splitNote, 64, 'COMBI state captures Split Note');
            assertEqual(app.combiState.tempo, 140, 'COMBI state captures 14-bit Tempo');
            assertEqual(app.timbreA.name, 'CMB A', 'COMBI loads Part A');
            assertEqual(app.timbreB.name, 'CMB B', 'COMBI loads Part B');
            assertEqual(app.hasUnsavedChanges(), false, 'Freshly loaded COMBI has no unsaved changes');
            app.timbreB.setValue('FILTER_RESO', 80);
            assertEqual(app.hasUnsavedChanges(), true, 'Part B edits flag unsaved changes in COMBI mode');
            app.timbreB.setValue('FILTER_RESO', 0);

            // 2. Editing COMBI bar sends NRPN 1024..1034 on Layer A channel (11)
            app.midi.liveSync = true;
            sentMsgs.length = 0;
            const tempoInput = combiBar.querySelector('#combi-ctrl-tempo');
            tempoInput.value = '200'; // 200 BPM -> raw 160 -> MSB 1, LSB 32
            tempoInput.onchange();
            assertEqual(app.combiState.tempo, 160, 'Tempo input converts BPM display to raw 160');
            assertEqual(sentMsgs.length, 1, 'Live Sync sends 8-bit COMBI tempo NRPN');
            assertEqual(sentMsgs[0][0], 0xB0 | 11, 'COMBI NRPN sent on Layer A channel 11');
            assertEqual(sentMsgs[0][2], 8, 'COMBI NRPN MSB = 8 (1024..1034)');
            assertEqual(sentMsgs[0][5], 4, 'COMBI_TEMPO NRPN LSB = 4 (1028)');
            assertEqual(sentMsgs[0][8], 1, 'COMBI_TEMPO Data MSB = 1');
            assertEqual(sentMsgs[0][11], 32, 'COMBI_TEMPO Data LSB = 32');

            // 3. Incoming COMBI NRPN updates bar only on Layer A channel (ignores Part B channel 12)
            for (const pkt of [[0xB0 | 12, 99, 8], [0xB0 | 12, 98, 2], [0xB0 | 12, 6, 48]]) {
                app.midi.onMidiMessage({ data: new Uint8Array(pkt) });
            }
            assertEqual(app.combiState.mixA, 60, 'COMBI NRPN on Part B channel is ignored');
            for (const pkt of [[0xB0 | 11, 99, 8], [0xB0 | 11, 98, 2], [0xB0 | 11, 6, 70]]) {
                app.midi.onMidiMessage({ data: new Uint8Array(pkt) });
            }
            assertEqual(app.combiState.mixA, 70, 'COMBI NRPN on Layer A channel updates mixA');

            // 4. MPE Stack/Split single-zone Part B ignores direct CCs on Ch 16 but accepts NRPN on Ch 16
            const rxEvents = [];
            app.midi.on('parameter-received', (e) => rxEvents.push(e));
            app.midi.baseChannel = 15; // MPE
            app.midi.hardwareSystemMode = SYSTEM_MODE_COMBI;
            app.midi.hardwareCombiMode = 3; // Split A+B (single-zone MPE)
            app.midi.onMidiMessage({ data: new Uint8Array([0xBF, 71, 90]) }); // direct CC 71 FILTER_RESO on Ch 16
            assertEqual(rxEvents.length, 0, 'MPE Split/Stack ignores direct CC on Ch 16 for Part B');
            app.midi.onMidiMessage({ data: new Uint8Array([0xBF, 99, 0]) });
            app.midi.onMidiMessage({ data: new Uint8Array([0xBF, 98, 44]) });
            app.midi.onMidiMessage({ data: new Uint8Array([0xBF, 6, 90]) });
            assertEqual(rxEvents.length, 1, 'MPE Split/Stack accepts NRPN on Ch 16 for Part B');
            assertEqual(rxEvents[0].slot, 1, 'MPE Ch 16 NRPN targets Part B');

            // 5. pushAllPartsToHardware in COMBI mode sends 0x05
            app.midi.baseChannel = 11;
            sentMsgs.length = 0;
            app.pushAllPartsToHardware();
            await wait(25);
            const sent05 = sentMsgs.find(m => m[0] === 0xF0 && m[6] === CMD_LOAD_COMBI);
            assert(!!sent05 && sent05.length === SYSEX_COMBI_LEN, 'pushAllPartsToHardware sends 438-byte 0x05 in COMBI mode');
            assertEqual(sent05[7], 22, '0x05 push preserves COMBI number C22');
        } finally {
            for (const [id] of regIds) document.registerMockElement(id, null);
        }
    });

    await runSection('\n--- [84] Full 35-Byte SYSTEM 0x08 Parser, NRPN 2048-2082, and Settings UI ---', async () => {
        const wait = (ms) => new Promise(r => setTimeout(r, ms));
        const sysFields = document.createElement('div');
        sysFields.id = 'hardware-system-fields';
        const sysNote = document.createElement('p');
        sysNote.id = 'hardware-system-note';
        const btnRefresh = document.createElement('button');
        btnRefresh.id = 'btn-refresh-hw-system';
        const chA = document.createElement('span');
        chA.id = 'settings-ch-a';
        const chB = document.createElement('span');
        chB.id = 'settings-ch-b';
        const regIds = [
            ['hardware-system-fields', sysFields],
            ['hardware-system-note', sysNote],
            ['btn-refresh-hw-system', btnRefresh],
            ['settings-ch-a', chA],
            ['settings-ch-b', chB]
        ];
        for (const [id, el] of regIds) document.registerMockElement(id, el);

        try {
            const app = new App();
            if (app.tabSync) {
                app.tabSync.destroy();
                app.tabSync = null;
            }
            app.midi.saveSettings = () => { };
            app.showNotification = () => { };

            const sysDump = new Uint8Array(SYSEX_SYSTEM_LEN);
            sysDump.set(SYSEX_HEADER, 0);
            sysDump[6] = CMD_SYSTEM_DUMP;
            sysDump[7] = SYSEX_V3_1_FW_ID;
            sysDump[8] = 1;   // Bitimbral
            sysDump[9] = 4;   // Ch 5
            sysDump[10] = 3;  // NRPN + SysEx
            sysDump[11] = 2;  // USB MIDI clock
            sysDump[13] = 24; // MPE bend range 24
            sysDump[18] = 8;  // 440 Hz (432 + 8)
            sysDump[22] = 16; // Pot 1 assign = Cutoff
            sysDump[34] = 65; // Kbd octave +1 (raw - 64)
            sysDump[42] = 7;  // Chord type 7
            sysDump[SYSEX_SYSTEM_LEN - 1] = SYSEX_END;

            const parsedSys = parseSystemSysEx(sysDump);
            assert(parsedSys !== null, 'parseSystemSysEx decodes full 44-byte dump');
            assertEqual(parsedSys.clockSource, 2, 'parseSystemSysEx decodes clockSource');
            assertEqual(parsedSys.mpeBendRange, 24, 'parseSystemSysEx decodes mpeBendRange');
            assertEqual(parsedSys.masterTune, 8, 'parseSystemSysEx decodes masterTune');
            assertEqual(parsedSys.pot1Assign, 16, 'parseSystemSysEx decodes pot1Assign');
            assertEqual(parsedSys.keyboardOctave, 65, 'parseSystemSysEx decodes keyboardOctave');
            assertEqual(parsedSys.chordType7, 7, 'parseSystemSysEx decodes chordType7');

            const sentMsgs = [];
            const progA = new MM2Program();
            progA.name = 'SYS_A';
            const sendStatus = (code) => {
                app.midi.onMidiMessage({ data: new Uint8Array([0xF0, 0x00, 0x21, 0x22, 0x4D, 0x02, CMD_STATUS, code, 0xF7]) });
            };
            app.midi.inPort = { id: 's-in', name: 'MicroMonsta 2' };
            app.midi.outPort = {
                id: 's-out',
                name: 'MicroMonsta 2',
                send: (bytes) => {
                    sentMsgs.push(new Uint8Array(bytes));
                    if (bytes[0] === 0xF0) {
                        const cmd = bytes[6];
                        setTimeout(() => {
                            if (cmd === CMD_QUERY_SYSTEM) {
                                app.midi.handleCompleteSysEx(sysDump);
                                sendStatus(STATUS_OK);
                            } else if (cmd === CMD_QUERY_ACTIVE_RAM) {
                                const msg = new Uint8Array(SYSEX_ACTIVE_MONO_LEN);
                                msg.set(SYSEX_HEADER, 0);
                                msg[6] = CMD_ACTIVE_RAM;
                                msg[7] = 0;
                                msg.set(encodePBlock(progA, 0, 1), 8);
                                msg[SYSEX_ACTIVE_MONO_LEN - 1] = SYSEX_END;
                                app.midi.handleCompleteSysEx(msg);
                                sendStatus(STATUS_OK);
                            }
                        }, 3);
                    }
                }
            };
            app.midi.baseChannel = 4;
            app.midi.hardwareResponsive = true;
            app.midi.setDetectedFirmware('v3.1', SYSEX_V3_1_FW_ID, { major: 3, minor: 1, patch: 0, label: '3.1.0' });

            app.buildHardwareSystemUI();
            assertEqual(btnRefresh.disabled, false, 'Refresh SYSTEM button enabled when v3.1 connected');
            await btnRefresh.onclick();

            assertEqual(sysFields.querySelector('#hw-sys-clockSource').value, '2', 'Settings UI reflects clockSource from 0x08');
            assertEqual(sysFields.querySelector('#hw-sys-masterTune').value, '440', 'Settings UI converts masterTune offset +432 Hz');
            assertEqual(sysFields.querySelector('#hw-sys-keyboardOctave').value, '1', 'Settings UI converts keyboardOctave offset -64');

            // Edit masterTune (442 Hz -> raw 10 -> NRPN 2058: MSB 16, LSB 10)
            sentMsgs.length = 0;
            const tuneEl = sysFields.querySelector('#hw-sys-masterTune');
            tuneEl.value = '442';
            await tuneEl.onchange();
            assertEqual(sentMsgs.length, 1, 'Editing SYSTEM field transmits NRPN');
            assertEqual(sentMsgs[0][0], 0xB0 | 4, 'SYSTEM NRPN transmitted on Layer A channel 4');
            assertEqual(sentMsgs[0][2], 16, 'SYSTEM NRPN MSB = 16');
            assertEqual(sentMsgs[0][5], 10, 'SYS_MASTER_TUNE NRPN LSB = 10 (2058)');
            assertEqual(sentMsgs[0][8], 10, 'SYS_MASTER_TUNE raw value = 10 (442 Hz)');

            // Changing SYS_MIDI_CH (2049) transmits on OLD channel (4) then switches local baseChannel to 9
            sentMsgs.length = 0;
            const chEl = sysFields.querySelector('#hw-sys-baseChannel');
            chEl.value = '9';
            await chEl.onchange();
            assertEqual(sentMsgs[0][0], 0xB0 | 4, 'Channel change NRPN 2049 sends on previous channel first');
            assertEqual(sentMsgs[0][5], 1, 'SYS_MIDI_CH NRPN LSB = 1 (2049)');
            assertEqual(sentMsgs[0][8], 9, 'SYS_MIDI_CH sets target channel 9 (Ch 10)');
            assertEqual(app.midi.baseChannel, 9, 'Local baseChannel switches to new channel after TX');

            // Changing SYS_MODE (2048) queries 0x49 and updates active mode cleanly
            const modeEl = sysFields.querySelector('#hw-sys-systemMode');
            modeEl.value = '0';
            await modeEl.onchange();
            await wait(15);
            assertEqual(app.synthTimbralMode, 'monotimbral', 'Changing SYS_MODE queries 0x49 and updates mode');
            assertEqual(app.timbreA.name, 'SYS_A', 'Mode change 0x49 refreshes active program');

            // Inbound SYSTEM NRPN on Layer A channel updates UI state
            for (const pkt of [[0xB0 | 9, 99, 16], [0xB0 | 9, 98, 13], [0xB0 | 9, 6, 1]]) {
                app.midi.onMidiMessage({ data: new Uint8Array(pkt) });
            }
            assertEqual(app.midi.hardwareSystemSettings.potMode, 1, 'Inbound SYSTEM NRPN updates hardwareSystemSettings');
            assertEqual(sysFields.querySelector('#hw-sys-potMode').value, '1', 'Inbound SYSTEM NRPN refreshes Settings UI');

            // Inbound SYS_MIDI_CH (NRPN 2049) from hardware knob updates baseChannel, Channels telemetry, and next-step routing
            const sendHwChannelKnob = (txCh, nextBaseCh) => {
                for (const pkt of [[0xB0 | txCh, 99, 16], [0xB0 | txCh, 98, 1], [0xB0 | txCh, 6, nextBaseCh]]) {
                    app.midi.onMidiMessage({ data: new Uint8Array(pkt) });
                }
            };
            sendHwChannelKnob(9, 10); // Ch 10 -> Ch 11 (announced on Ch 10)
            assertEqual(app.midi.baseChannel, 10, 'Inbound NRPN 2049 updates local baseChannel to 10 (Ch 11)');
            assertEqual(app.midi.hardwareBaseChannel, 10, 'Inbound NRPN 2049 updates hardwareBaseChannel to 10');
            assertEqual(chA.textContent, 'A: Ch 11', 'Settings Channels telemetry Part A updates to Ch 11 on HW knob move');
            assertEqual(chB.textContent, 'B: Ch 12', 'Settings Channels telemetry Part B updates to Ch 12 on HW knob move');
            assertEqual(sysFields.querySelector('#hw-sys-baseChannel').value, '10', 'Hardware System MIDI Channel select reflects Ch 11');

            sendHwChannelKnob(10, 11); // Ch 11 -> Ch 12 (announced on new Layer A Ch 11)
            assertEqual(app.midi.baseChannel, 11, 'Consecutive HW knob turn on new channel updates baseChannel to 11 (Ch 12)');
            assertEqual(chA.textContent, 'A: Ch 12', 'Consecutive HW knob turn updates Part A telemetry to Ch 12');
            assertEqual(chB.textContent, 'B: Ch 13', 'Consecutive HW knob turn updates Part B telemetry to Ch 13');

            sendHwChannelKnob(11, 15); // Ch 12 -> MPE
            assertEqual(app.midi.baseChannel, 15, 'HW knob turn to MPE updates baseChannel to 15');
            assertEqual(chA.textContent, 'A: Ch 1', 'HW knob turn to MPE updates Part A telemetry to Ch 1');
            assertEqual(chB.textContent, 'B: Ch 16 (MPE)', 'HW knob turn to MPE updates Part B telemetry to Ch 16 (MPE)');

            sendHwChannelKnob(0, 14); // MPE -> Ch 15 (announced on MPE Layer A Ch 1)
            assertEqual(app.midi.baseChannel, 14, 'HW knob turn out of MPE updates baseChannel to 14 (Ch 15)');
            assertEqual(chA.textContent, 'A: Ch 15', 'HW knob turn out of MPE updates Part A telemetry to Ch 15');
            assertEqual(chB.textContent, 'B: Ch 16', 'HW knob turn out of MPE updates Part B telemetry to Ch 16');

            // Refreshing SYSTEM settings also re-syncs baseChannel and Channels telemetry
            await btnRefresh.onclick();
            assertEqual(app.midi.baseChannel, 4, 'Refresh SYSTEM button syncs baseChannel from 0x08 dump');
            assertEqual(chA.textContent, 'A: Ch 5', 'Refresh SYSTEM button updates Part A telemetry');
            assertEqual(chB.textContent, 'B: Ch 6', 'Refresh SYSTEM button updates Part B telemetry');
        } finally {
            for (const [id] of regIds) document.registerMockElement(id, null);
        }
    });

    await runSection('\n--- [86] Outdated Firmware Check (0x7F and Legacy Dumps) & Updater Prompt ---', async () => {
        const wait = (ms) => new Promise(r => setTimeout(r, ms));
        const syncDlg = document.createElement('dialog');
        syncDlg.showModal = function() { this.open = true; };
        syncDlg.close = function(val) { this.open = false; this.returnValue = val || ''; this.dispatchEvent({ type: 'close' }); };
        const fwDlg = document.createElement('dialog');
        fwDlg.showModal = function() { this.open = true; };
        fwDlg.close = function(val) { this.open = false; this.returnValue = val || ''; this.dispatchEvent({ type: 'close' }); };
        const fwDesc = document.createElement('p');
        const fwUpdateLink = document.createElement('a');
        fwUpdateLink.className = 'settings-fw-update-link settings-fw-update-hidden';
        const badge = document.createElement('a');
        badge.className = 'fw-badge fw-badge-hidden';
        const pushBtn = document.createElement('button');

        const regIds = [
            ['sync-action-dialog', syncDlg],
            ['fw-update-required-dialog', fwDlg],
            ['fw-update-dialog-desc', fwDesc],
            ['settings-fw-update-link', fwUpdateLink],
            ['fw-version-badge', badge],
            ['sync-action-push-btn', pushBtn]
        ];
        for (const [id, el] of regIds) document.registerMockElement(id, el);

        try {
            // 1. 0x7F -> 0x3F reporting 2.7.0 sets v2 profile, opens updater dialog, and reveals Update link
            const m2 = new MidiManager();
            const sendStatus = (midiObj, code) => {
                midiObj.onMidiMessage({ data: new Uint8Array([0xF0, 0x00, 0x21, 0x22, 0x4D, 0x02, CMD_STATUS, code, 0xF7]) });
            };
            m2.inPort = { id: 'old-in', name: 'MicroMonsta 2' };
            m2.outPort = {
                id: 'old-out',
                name: 'MicroMonsta 2',
                send: (b) => {
                    if (b[6] === CMD_QUERY_FW_ID) {
                        setTimeout(() => {
                            m2.onMidiMessage({ data: new Uint8Array([0xF0, 0x00, 0x21, 0x22, 0x4D, 0x02, CMD_FW_ID_REPLY, 2, 7, 0, 0xF7]) });
                            sendStatus(m2, STATUS_OK);
                        }, 3);
                    }
                }
            };
            const hs2 = await m2.connectHandshake({ includeWavetables: false });
            assertEqual(hs2.protocol, 'v2', 'queryFirmwareId classifies < 3.0.0 as v2 (not v3.0)');
            assertEqual(m2.isUnsupportedFirmware, true, '2.7.0 flags isUnsupportedFirmware');

            // 2. End-to-end App probe against v3.0 hardware replaces open sync-action-dialog with updater dialog
            const app = new App();
            if (app.tabSync) {
                app.tabSync.destroy();
                app.tabSync = null;
            }
            app.midi.saveSettings = () => { };
            app.showNotification = () => { };
            app.midi.midiAccess = { inputs: new Map(), outputs: new Map() };
            app.midi.inPort = { id: 'v30-in', name: 'MicroMonsta 2' };
            const v30Prog = new MM2Program().toSysEx(0);
            v30Prog[OFFSET_FW] = SYSEX_V3_0_FW_ID;
            app.midi.outPort = {
                id: 'v30-out',
                name: 'MicroMonsta 2',
                send: (b) => {
                    if (b[6] === 0x41) {
                        setTimeout(() => app.midi.handleCompleteSysEx(v30Prog), 5);
                    } else if (b[6] === CMD_QUERY_FW_ID) {
                        setTimeout(() => {
                            app.midi.handleCompleteSysEx(new Uint8Array([0xF0, 0x00, 0x21, 0x22, 0x4D, 0x02, CMD_FW_ID_REPLY, 3, 0, 4, 0xF7]));
                            sendStatus(app.midi, STATUS_OK);
                        }, 5);
                    }
                }
            };

            app.promptReconnectSync({ isReconnect: false, portName: 'MicroMonsta 2' });
            assertEqual(syncDlg.open, true, 'Sync prompt opens on MM2 connect');
            app.midi.probeHardware(500);
            await wait(30);

            assertEqual(app.isUnsupportedFirmware, true, 'App flags outdated v3.0 hardware');
            assertEqual(syncDlg.open, false, 'Outdated firmware closes sync-action-dialog before updater modal');
            assertEqual(fwDlg.open, true, 'Updater dialog opens automatically for outdated firmware');
            assert(fwDesc.textContent.includes('v3.0'), 'Updater dialog names detected v3.0 firmware');
            assertEqual(fwUpdateLink.classList.contains('settings-fw-update-hidden'), false, 'Settings Telemetry Update link is visible');
            assertEqual(badge.getAttribute('href'), 'https://www.audiothingies.com/tools/micromonsta2_updater/', 'Header badge links to official updater');
            assertEqual(pushBtn.disabled, true, 'Sync dialog Push button is disabled on outdated firmware');

            // Verify static HTML updater link targets official audiothingies.com URL
            if (typeof globalThis !== 'undefined' && globalThis.INDEX_HTML) {
                assert(
                    globalThis.INDEX_HTML.includes('id="fw-update-open-link"') &&
                    globalThis.INDEX_HTML.includes('href="https://www.audiothingies.com/tools/micromonsta2_updater/"'),
                    'Updater dialog Open Official Updater link points to audiothingies.com updater'
                );
            }
        } finally {
            for (const [id] of regIds) document.registerMockElement(id, null);
        }
    });

    await runSection('\n--- [73] Firmware ID Probe Retry & Sticky Badge Prevention Tests ---', async () => {
        const app = new App();
        if (app.tabSync) {
            app.tabSync.destroy();
            app.tabSync = null;
        }
        app.midi.inPort = { id: 'fw-in', name: 'MicroMonsta 2' };
        app.midi.outPort = { id: 'fw-out', name: 'MicroMonsta 2', send: () => {} };
        app.showNotification = () => {};

        let fwCalls = 0;
        let wtCalls = 0;
        const origQueryFw = app.midi.queryFirmwareId.bind(app.midi);
        app.midi.queryFirmwareId = async (timeoutMs) => {
            fwCalls++;
            assertEqual(timeoutMs, 1000, 'probeFirmwareAndWavetables uses 1000ms timeout');
            if (fwCalls === 1) return null; // Simulate transient timeout
            const semver = { major: 3, minor: 1, patch: 1, label: '3.1.1' };
            app.midi.setDetectedFirmware('v3.1', SYSEX_V3_1_FW_ID, semver);
            return semver;
        };
        app.midi.querySystemSettings = async () => null;
        app.midi.queryWavetableNames = async () => {
            wtCalls++;
            return null;
        };

        const res1 = await app.probeFirmwareAndWavetables();
        assertEqual(fwCalls, 2, 'Retries queryFirmwareId once after initial null/timeout');
        assertEqual(res1 && res1.label, '3.1.1', 'Second attempt resolves exact v3.1.1 semver');
        assertEqual(wtCalls, 1, 'Queries wavetable names after successful semver reply');
        assertEqual(app._hasAttemptedFwProbe, true, 'Latches _hasAttemptedFwProbe after success');

        // Double timeout must NOT permanently latch _hasAttemptedFwProbe
        app.midi.detectedFirmwareSemver = null;
        app._hasAttemptedFwProbe = false;
        let missCalls = 0;
        app.midi.queryFirmwareId = async () => {
            missCalls++;
            return null;
        };
        const res2 = await app.probeFirmwareAndWavetables();
        assertEqual(missCalls, 2, 'Double miss attempts twice before returning null');
        assertEqual(res2, null, 'Returns null when both attempts time out');
        assertEqual(app._hasAttemptedFwProbe, false, 'Does not permanently latch _hasAttemptedFwProbe on timeout');
        assertEqual(app._fwProbeInFlight, false, 'Clears _fwProbeInFlight after timeout');

        // Connection restored resets _hasAttemptedFwProbe
        app._hasAttemptedFwProbe = true;
        app._probeIfNeeded = () => {};
        app._handleConnectionRestored({ port: app.midi.inPort, type: 'input' });
        assertEqual(app._hasAttemptedFwProbe, false, 'Connection restored clears _hasAttemptedFwProbe');

        // Reconnect refreshes Hardware System settings (0x48) even when hardwareBaseChannel was already cached
        let sysQueries = 0;
        app.midi.hardwareBaseChannel = 5;
        app.midi.detectedFirmwareSemver = { major: 3, minor: 1, patch: 1, label: '3.1.1' };
        app.midi.querySystemSettings = async () => {
            sysQueries++;
            return null;
        };
        app.midi.emit('hardware-responsiveness-changed', { responsive: true, previous: false, isRemote: false });
        assertEqual(sysQueries, 1, 'Responsiveness true refreshes Hardware System even with cached base channel');

        app.midi.hardwareResponsive = true;
        app._handleConnectionRestored({ port: app.midi.inPort, type: 'input' });
        assertEqual(sysQueries, 2, 'Connection restored refreshes Hardware System when hardware is already responsive');

        app.midi.queryFirmwareId = origQueryFw;
    });

    await runSection('\n--- [89] Legacy 0x41 Trailing STATUS Drain and Spec Connect Order (0x7F -> 0x48 -> 0x71) ---', async () => {
        const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));
        const app = new App();
        if (app.tabSync) {
            app.tabSync.destroy();
            app.tabSync = null;
        }
        app.showNotification = () => {};
        const badge = document.createElement('a');
        document.registerMockElement('fw-version-badge', badge);

        try {
            const prog = new MM2Program();
            const sysMsg = new Uint8Array(SYSEX_SYSTEM_LEN);
            sysMsg.set(SYSEX_HEADER, 0);
            sysMsg[6] = CMD_SYSTEM_DUMP;
            sysMsg[7] = SYSEX_V3_1_FW_ID;
            sysMsg[8] = 0;
            sysMsg[9] = 0;
            sysMsg[10] = 3;
            sysMsg[SYSEX_SYSTEM_LEN - 1] = SYSEX_END;

            let hwOutstanding = false;
            const txOrder = [];
            const ignoredCmds = [];
            const sendStatus = () => {
                hwOutstanding = false;
                app.midi.onMidiMessage({ data: new Uint8Array([0xF0, 0x00, 0x21, 0x22, 0x4D, 0x02, CMD_STATUS, STATUS_OK, 0xF7]) });
            };

            app.midi.inPort = { id: 'real-in', name: 'MicroMonsta 2', addEventListener: () => {} };
            app.midi.outPort = {
                id: 'real-out',
                name: 'MicroMonsta 2',
                send: (bytes) => {
                    if (bytes[0] !== 0xF0) return;
                    const cmd = bytes[6];
                    if (hwOutstanding) {
                        ignoredCmds.push(cmd);
                        return;
                    }
                    hwOutstanding = true;
                    txOrder.push(cmd);
                    setTimeout(() => {
                        if (cmd === 0x41) {
                            app.midi.onMidiMessage({ data: prog.toSysEx(-1) });
                            setTimeout(sendStatus, 4);
                        } else if (cmd === CMD_QUERY_FW_ID) {
                            app.midi.onMidiMessage({ data: new Uint8Array([0xF0, 0x00, 0x21, 0x22, 0x4D, 0x02, CMD_FW_ID_REPLY, 3, 1, 1, 0xF7]) });
                            setTimeout(sendStatus, 2);
                        } else if (cmd === CMD_QUERY_SYSTEM) {
                            app.midi.onMidiMessage({ data: sysMsg });
                            setTimeout(sendStatus, 2);
                        } else if (cmd === CMD_QUERY_WT_NAMES) {
                            const wt = new Uint8Array(SYSEX_WT_NAMES_LEN);
                            wt.set(SYSEX_HEADER, 0);
                            wt[6] = CMD_WT_NAMES_REPLY;
                            wt.fill(0x20, 7, SYSEX_WT_NAMES_LEN - 1);
                            wt[SYSEX_WT_NAMES_LEN - 1] = SYSEX_END;
                            app.midi.onMidiMessage({ data: wt });
                            setTimeout(sendStatus, 2);
                        }
                    }, 3);
                }
            };

            app.midi.probeHardware(500);
            await wait(120);

            assertEqual(ignoredCmds.length, 0, 'No v3.1 query is transmitted while a previous STATUS is outstanding');
            assertEqual(txOrder.join(','), [0x41, CMD_QUERY_FW_ID, CMD_QUERY_SYSTEM, CMD_QUERY_WT_NAMES].join(','), 'Connect queries run in exact 0x7F -> 0x48 -> 0x71 order after 0x41 STATUS');
            assertEqual(app.midi.detectedFirmwareSemver && app.midi.detectedFirmwareSemver.label, '3.1.1', 'Exact firmware semver 3.1.1 is detected');
            assertEqual(badge.textContent, 'FW v3.1.1', 'Header badge updates to FW v3.1.1');
            assert(!!app.midi.hardwareSystemSettings, 'Hardware System settings (0x48) are preserved instead of hijacked by 0x41 STATUS');
            assert(Array.isArray(app.midi.hardwareWavetableNames) && app.midi.hardwareWavetableNames.length === 48, 'Wavetable names (0x71) load cleanly');
        } finally {
            document.registerMockElement('fw-version-badge', null);
        }
    });

    await runSection('\n--- [90] Manual Test Connection Runs Full 0x7F Probe on Follower Tab ---', async () => {
        const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));
        const app = new App();
        if (app.tabSync) {
            app.tabSync.destroy();
        }
        app.tabSync = { enabled: true, isLeader: false, isFollower: true, broadcast: () => {}, destroy: () => {} };
        app.showNotification = () => {};

        const badge = document.createElement('a');
        const btnProbe = document.createElement('button');
        document.registerMockElement('fw-version-badge', badge);
        document.registerMockElement('btn-probe-hardware', btnProbe);
        try {
            const prog = new MM2Program();
            const sysMsg = new Uint8Array(SYSEX_SYSTEM_LEN);
            sysMsg.set(SYSEX_HEADER, 0);
            sysMsg[6] = CMD_SYSTEM_DUMP;
            sysMsg[7] = SYSEX_V3_1_FW_ID;
            sysMsg[8] = 0;
            sysMsg[9] = 0;
            sysMsg[10] = 3;
            sysMsg[SYSEX_SYSTEM_LEN - 1] = SYSEX_END;

            const sendStatus = () => {
                app.midi.onMidiMessage({ data: new Uint8Array([0xF0, 0x00, 0x21, 0x22, 0x4D, 0x02, CMD_STATUS, STATUS_OK, 0xF7]) });
            };
            app.midi.inPort = { id: 'foll-in', name: 'MicroMonsta 2', addEventListener: () => {} };
            app.midi.outPort = {
                id: 'foll-out',
                name: 'MicroMonsta 2',
                send: (bytes) => {
                    const cmd = bytes[6];
                    setTimeout(() => {
                        if (cmd === 0x41) {
                            app.midi.onMidiMessage({ data: prog.toSysEx(-1) });
                            sendStatus();
                        } else if (cmd === CMD_QUERY_FW_ID) {
                            app.midi.onMidiMessage({ data: new Uint8Array([0xF0, 0x00, 0x21, 0x22, 0x4D, 0x02, CMD_FW_ID_REPLY, 3, 1, 1, 0xF7]) });
                            sendStatus();
                        } else if (cmd === CMD_QUERY_SYSTEM) {
                            app.midi.onMidiMessage({ data: sysMsg });
                            sendStatus();
                        } else if (cmd === CMD_QUERY_WT_NAMES) {
                            const wt = new Uint8Array(SYSEX_WT_NAMES_LEN);
                            wt.set(SYSEX_HEADER, 0);
                            wt[6] = CMD_WT_NAMES_REPLY;
                            wt.fill(0x20, 7, SYSEX_WT_NAMES_LEN - 1);
                            wt[SYSEX_WT_NAMES_LEN - 1] = SYSEX_END;
                            app.midi.onMidiMessage({ data: wt });
                            sendStatus();
                        }
                    }, 3);
                }
            };

            app.buildSettingsUI();
            btnProbe.onclick();
            await wait(80);

            assertEqual(app.midi.detectedFirmwareSemver && app.midi.detectedFirmwareSemver.label, '3.1.1', 'Manual Test Connection resolves v3.1.1 on follower tab');
            assertEqual(badge.textContent, 'FW v3.1.1', 'Manual Test Connection updates follower badge to FW v3.1.1');
            assert(!!app.midi.hardwareSystemSettings, 'Manual Test Connection syncs Hardware System settings on follower tab');
        } finally {
            document.registerMockElement('fw-version-badge', null);
            document.registerMockElement('btn-probe-hardware', null);
        }
    });

    await runSection('\n--- [78] Connect Dialog Auto Live Sync Checkbox & Preference Tests ---', async () => {
        window.localStorage.removeItem('mm2_auto_live_sync_on_connect');
        assert(globalThis.INDEX_HTML.includes('id="sync-action-live-sync-chk"'), 'Connect dialog includes auto Live Sync checkbox');
        assert(globalThis.INDEX_HTML.includes('id="settings-auto-live-sync"'), 'Editor Preferences includes auto Live Sync checkbox');

        const dialog = document.createElement('dialog');
        dialog.id = 'sync-action-dialog';
        dialog.open = false;
        dialog.returnValue = '';
        let nextChoice = 'ignore';
        dialog.showModal = () => {
            dialog.open = true;
            setTimeout(() => {
                dialog.open = false;
                dialog.returnValue = nextChoice;
                dialog.dispatchEvent({ type: 'close' });
            }, 0);
        };
        const rowEl = document.createElement('label');
        rowEl.id = 'sync-action-live-sync-row';
        rowEl.style = { display: 'none' };
        const dialogChk = document.createElement('input');
        dialogChk.id = 'sync-action-live-sync-chk';
        dialogChk.type = 'checkbox';
        dialogChk.checked = false;
        const settingsChk = document.createElement('input');
        settingsChk.id = 'settings-auto-live-sync';
        settingsChk.type = 'checkbox';
        settingsChk.checked = false;

        document.registerMockElement('sync-action-dialog', dialog);
        document.registerMockElement('sync-action-live-sync-row', rowEl);
        document.registerMockElement('sync-action-live-sync-chk', dialogChk);
        document.registerMockElement('settings-auto-live-sync', settingsChk);

        try {
            const app = new App();
            app.midi.inPort = { id: 'mm2-in', name: 'MicroMonsta 2' };
            app.midi.outPort = { id: 'mm2-out', name: 'MicroMonsta 2', send: () => { } };
            app.midi.hardwareResponsive = true;
            app.midi.probeHardware = () => true;
            app.buildSettingsUI();

            assertEqual(app.autoLiveSyncOnConnect, false, 'autoLiveSyncOnConnect defaults to false');
            assertEqual(settingsChk.checked, false, 'Editor Preferences checkbox defaults unchecked');

            // Toggling Editor Preferences persists and syncs dialog checkbox
            settingsChk.checked = true;
            settingsChk.onchange();
            assertEqual(app.autoLiveSyncOnConnect, true, 'Preferences toggle sets autoLiveSyncOnConnect true');
            assertEqual(dialogChk.checked, true, 'Preferences toggle syncs dialog checkbox');
            assertEqual(window.localStorage.getItem('mm2_auto_live_sync_on_connect'), 'true', 'Persists setting in localStorage');

            // Reloaded App picks up persisted value
            const reloaded = new App();
            assertEqual(reloaded.autoLiveSyncOnConnect, true, 'Persisted autoLiveSyncOnConnect loads across App instances');

            // promptSyncAction without showLiveSyncOption hides checkbox row
            nextChoice = 'ignore';
            await app.promptSyncAction({ title: 'Enable?', description: 'd', fetchDetail: 'f', pushDetail: 'p' });
            assertEqual(rowEl.style.display, 'none', 'Hides auto Live Sync checkbox when showLiveSyncOption is false');

            // promptReconnectSync shows checkbox row and passes flag on fetch
            let rowSeenVisible = false;
            const origShow = dialog.showModal;
            dialog.showModal = () => {
                rowSeenVisible = rowEl.style.display === '';
                origShow();
            };
            let fetchCalled = 0;
            let liveOnFetchFlag = null;
            app.fetchActiveProgram = () => {
                fetchCalled++;
                liveOnFetchFlag = app._enableLiveSyncOnFetch;
            };
            nextChoice = 'fetch';
            await app.promptReconnectSync({ isReconnect: false, portName: 'MicroMonsta 2' });
            assertEqual(rowSeenVisible, true, 'promptReconnectSync shows auto Live Sync checkbox row');
            assertEqual(fetchCalled, 1, 'Connect fetch triggers fetchActiveProgram');
            assertEqual(liveOnFetchFlag, true, 'Connect fetch arms _enableLiveSyncOnFetch when option is enabled');

            // Toggle OFF via dialog helper and verify push does NOT enable Live Sync
            app.setAutoLiveSyncOnConnect(false);
            assertEqual(settingsChk.checked, false, 'setAutoLiveSyncOnConnect(false) syncs Preferences checkbox');
            let pushedOpts = null;
            app.pushAllPartsToHardware = (opts) => { pushedOpts = opts; };
            app._isPromptingSync = false;
            nextChoice = 'push';
            await app.promptReconnectSync({ isReconnect: false, portName: 'MicroMonsta 2' });
            assertEqual(pushedOpts && pushedOpts.enableLiveSync, false, 'Connect push passes enableLiveSync: false when unchecked');

            // Toggle ON and verify push passes enableLiveSync: true
            app.setAutoLiveSyncOnConnect(true);
            app._isPromptingSync = false;
            nextChoice = 'push';
            await app.promptReconnectSync({ isReconnect: false, portName: 'MicroMonsta 2' });
            assertEqual(pushedOpts && pushedOpts.enableLiveSync, true, 'Connect push passes enableLiveSync: true when checked');

            // Verify real pushAllPartsToHardware enables Live Sync on v3.1 success and keeps it off on failure
            const pushApp = new App();
            pushApp.midi.inPort = { id: 'mm2-in', name: 'MicroMonsta 2' };
            pushApp.midi.outPort = { id: 'mm2-out', name: 'MicroMonsta 2', send: () => { } };
            pushApp.midi.hardwareResponsive = true;
            pushApp.synthTimbralMode = 'monotimbral';
            pushApp._canUseV31SysEx = () => true;
            pushApp.midi.sendAddressedProgram = async () => ({ ok: false, name: 'BUSY' });
            pushApp.pushAllPartsToHardware({ enableLiveSync: true });
            await new Promise((r) => setTimeout(r, 10));
            assertEqual(pushApp.midi.liveSync, false, 'Push failure keeps Live Sync disabled');

            pushApp.midi.sendAddressedProgram = async () => ({ ok: true });
            pushApp.pushAllPartsToHardware({ enableLiveSync: true });
            await new Promise((r) => setTimeout(r, 10));
            assertEqual(pushApp.midi.liveSync, true, 'Successful push with enableLiveSync enables Live Sync');
        } finally {
            document.registerMockElement('sync-action-dialog', null);
            document.registerMockElement('sync-action-live-sync-row', null);
            document.registerMockElement('sync-action-live-sync-chk', null);
            document.registerMockElement('settings-auto-live-sync', null);
            window.localStorage.removeItem('mm2_auto_live_sync_on_connect');
        }
    });

});
