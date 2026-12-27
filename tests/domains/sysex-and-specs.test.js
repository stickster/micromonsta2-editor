/**
 * Domain Tests: SysEx, Specs & Firmware Compatibility
 */
MM2TestRunner.register('SysEx, Specs & Firmware Compatibility', async ({ assert, assertEqual, logger, runSection }) => {
    await runSection('\n--- [1] SysEx Validation Tests ---', async () => {
        assertEqual(validateSysEx(INIT_PROGRAM_BYTES), 3, 'Validates default v3 Init Program');

        const badHeader = new Uint8Array(INIT_PROGRAM_BYTES);
        badHeader[1] = 0x7F;
        assertEqual(validateSysEx(badHeader), 0, 'Rejects invalid SysEx manufacturer header');

        const badLength = new Uint8Array(200);
        assertEqual(validateSysEx(badLength), 0, 'Rejects non-standard SysEx length');

        const nonMidiBytes = new Uint8Array(INIT_PROGRAM_BYTES);
        nonMidiBytes[20] = 0x80; // Byte > 127
        assertEqual(validateSysEx(nonMidiBytes), 0, 'Rejects SysEx packet with data byte > 127');
    });

    await runSection('\n--- [2] MM2Program Parameter & Serialization Tests ---', async () => {
        const prog = new MM2Program();
        assertEqual(prog.name, 'INIT', 'Default program name is INIT');
        assertEqual(prog.category, 13, 'Default program category is 13 (User1/Misc)');

        prog.name = 'ACIDPAD';
        assertEqual(prog.name, 'ACIDPAD', 'Correctly updates program name');

        // Test 7-bit parameter
        prog.setValue('OSC1_SHAPE', 64);
        assertEqual(prog.getValue('OSC1_SHAPE'), 64, 'Sets and gets 7-bit parameter OSC1_SHAPE');

        // Test parameter clamping
        prog.setValue('OSC1_SHAPE', 999);
        assertEqual(prog.getValue('OSC1_SHAPE'), 127, 'Clamps parameter above maximum to 127');

        prog.setValue('OSC1_SHAPE', -50);
        assertEqual(prog.getValue('OSC1_SHAPE'), 0, 'Clamps parameter below minimum to 0');

        // Test 14-bit (long) parameter (e.g. FILTER_FREQ: 0..255)
        prog.setValue('FILTER_FREQ', 215);
        assertEqual(prog.getValue('FILTER_FREQ'), 215, 'Sets and gets 14-bit long parameter FILTER_FREQ');

        // Test SysEx serialization roundtrip
        const serialized = prog.toSysEx(0); // Layer A
        assertEqual(serialized.length, SYSEX_V3_LEN, 'Serialized SysEx length is exactly 216 bytes');
        assertEqual(serialized[6], 0x01, 'Serialized SysEx command is 0x01 (Layer A)');

        const roundtrip = new MM2Program(serialized);
        assertEqual(roundtrip.name, 'ACIDPAD', 'Roundtrip deserialized program retains name');
        assertEqual(roundtrip.getValue('FILTER_FREQ'), 215, 'Roundtrip deserialized program retains 14-bit filter cutoff');
        assertEqual(roundtrip.getValue('OSC1_SHAPE'), 0, 'Roundtrip deserialized program retains OSC1_SHAPE');
    });

    await runSection('\n--- [3] SysEx v2 to v3 Converter Tests ---', async () => {
        // Construct a synthetic valid v2 SysEx program dump (176 bytes)
        const v2 = new Uint8Array(SYSEX_V2_LEN);
        v2.set([0xF0, 0x00, 0x21, 0x22, 0x4D, 0x02, 0x03, 0x21]); // v2.1 header
        v2[SYSEX_V2_LEN - 1] = 0xF7;
        const testNameBytes = new TextEncoder().encode('V2LEGACY');
        v2.set(testNameBytes, 8);
        v2[16] = 2; // Category: Pad

        assertEqual(validateSysEx(v2), 2, 'Validates synthetic v2 program dump');

        const converted = convertV2toV3(v2);
        assertEqual(converted.length, SYSEX_V3_LEN, 'Converted v2->v3 is 216 bytes');
        assertEqual(validateSysEx(converted), 3, 'Converted buffer validates as v3 SysEx');

        const v3Prog = new MM2Program(converted);
        assertEqual(v3Prog.name, 'V2LEGACY', 'Converted program retains original patch name');
        assertEqual(v3Prog.category, 2, 'Converted program retains category index');
    });

    await runSection('\n--- [12] FW v3 Chorder, Scaler, Macro Knobs & Math Operators Tests ---', async () => {
        const prog = new MM2Program();

        // 1. Physical Macro Knobs & Encoder Assignments
        prog.setValue('LAY_POT1_ASSIGN', 16); // Cutoff
        prog.setValue('LAY_POT2_ASSIGN', 17); // Reso
        prog.setValue('LAY_POT3_ASSIGN', 1);  // Mod Knob
        prog.setValue('LAY_ENC1_ASSIGN', 21); // Attack 1
        assertEqual(prog.getValue('LAY_POT1_ASSIGN'), 16, 'Sets LAY_POT1_ASSIGN to 16');
        assertEqual(prog.getValue('LAY_ENC1_ASSIGN'), 21, 'Sets LAY_ENC1_ASSIGN to 21');

        // 2. Math Operators (Lag & Multipliers)
        prog.setValue('LAG_SRC1', 5); // Mod Wheel
        prog.setValue('LAG_AMT1', 64);
        prog.setValue('MULT_A1', 12); // Env 1
        prog.setValue('MULT_B1', 18); // LFO 1
        assertEqual(prog.getValue('LAG_SRC1'), 5, 'Sets LAG_SRC1 to 5');
        assertEqual(prog.getValue('LAG_AMT1'), 64, 'Sets LAG_AMT1 to 64');
        assertEqual(prog.getValue('MULT_A1'), 12, 'Sets MULT_A1 to 12');
        assertEqual(prog.getValue('MULT_B1'), 18, 'Sets MULT_B1 to 18');

        // 3. FW v3 Scaler & Chorder Engine
        prog.setValue('KBD_MIDI_INPUT', 1);
        prog.setValue('KBD_KEY', 4);   // E
        prog.setValue('KBD_SCALE', 1); // Dorian
        prog.setValue('KBD_OCTAVE', 65); // +1 octave
        prog.setValue('KBD_CHORD_EXPAND', 1);
        prog.setValue('CHORD_TYPE1', 1); // TRIAD 1 3 5
        prog.setValue('CHORD_TYPE2', 13); // SUS2
        prog.setValue('CHORD_TYPE7', 28); // 7TH

        assertEqual(prog.getValue('KBD_MIDI_INPUT'), 1, 'Sets KBD_MIDI_INPUT to 1');
        assertEqual(prog.getValue('KBD_KEY'), 4, 'Sets KBD_KEY to 4 (E)');
        assertEqual(prog.getValue('KBD_SCALE'), 1, 'Sets KBD_SCALE to 1 (Dorian)');
        assertEqual(prog.getValue('CHORD_TYPE1'), 1, 'Sets CHORD_TYPE1 to 1');
        assertEqual(prog.getValue('CHORD_TYPE7'), 28, 'Sets CHORD_TYPE7 to 28');

        // 4. SysEx roundtrip serialization retaining new parameters
        const serialized = prog.toSysEx(0);
        const roundtrip = new MM2Program(serialized);
        assertEqual(roundtrip.getValue('LAY_POT1_ASSIGN'), 16, 'Roundtrip preserves LAY_POT1_ASSIGN');
        assertEqual(roundtrip.getValue('MULT_A1'), 12, 'Roundtrip preserves MULT_A1');
        assertEqual(roundtrip.getValue('KBD_KEY'), 4, 'Roundtrip preserves KBD_KEY');
        assertEqual(roundtrip.getValue('CHORD_TYPE7'), 28, 'Roundtrip preserves CHORD_TYPE7');
    });

    await runSection('\n--- [26] App Versioning & Metadata Tests ---', async () => {
        assertEqual(App.VERSION, APP_VERSION, 'App.VERSION matches APP_VERSION');
        if (typeof globalThis !== 'undefined' && globalThis.PKG_JSON) {
            assertEqual(App.VERSION, globalThis.PKG_JSON.version, 'App.VERSION is aligned with package.json version');
        }

        // Test settings version element displays version
        const mockSettingsVer = document.createElement('span');
        mockSettingsVer.id = 'settings-app-version';
        document.registerMockElement('settings-app-version', mockSettingsVer);

        const mockHeaderGithub = document.createElement('a');
        mockHeaderGithub.id = 'header-github-link';
        document.registerMockElement('header-github-link', mockHeaderGithub);

        const appInstance = new App();
        appInstance.buildSettingsUI();
        assertEqual(mockSettingsVer.textContent, `v${App.VERSION}`, 'Settings panel displays current version');
        assertEqual(mockHeaderGithub.title, `MonstaMate v${App.VERSION} on GitHub`, 'Header GitHub link title includes current version');

        document.registerMockElement('settings-app-version', null);
        document.registerMockElement('header-github-link', null);

        if (typeof globalThis !== 'undefined' && globalThis.INDEX_HTML) {
            const ldMatch = globalThis.INDEX_HTML.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/i);
            assert(!!ldMatch, 'index.html includes WebApplication JSON-LD structured data');
            if (ldMatch) {
                const ldData = JSON.parse(ldMatch[1]);
                assertEqual(ldData.name, 'MonstaMate', 'JSON-LD structured data uses MonstaMate brand name');
                assertEqual(ldData.url, 'https://monstamate.com/', 'JSON-LD url uses monstamate.com');
                assertEqual(ldData.softwareVersion, App.VERSION, 'JSON-LD softwareVersion matches APP_VERSION');
            }
            assert(
                globalThis.INDEX_HTML.includes('<link rel="canonical" href="https://monstamate.com/">'),
                'index.html canonical link uses monstamate.com'
            );
            const repoUrl = 'https://github.com/stickster/micromonsta2-editor';
            for (const badgeId of ['header-github-link', 'settings-app-version']) {
                const match = globalThis.INDEX_HTML.match(new RegExp(`<a\\b[^>]*id="${badgeId}"[^>]*>`, 'i'));
                assert(!!match, `${badgeId} is rendered as an <a> link in index.html`);
                if (match) {
                    assert(match[0].includes(`href="${repoUrl}"`), `${badgeId} links to ${repoUrl}`);
                    assert(match[0].includes('target="_blank"'), `${badgeId} opens in a new tab`);
                    assert(match[0].includes('rel="noopener noreferrer"'), `${badgeId} includes rel="noopener noreferrer"`);
                }
            }
            const headerGithubBlock = globalThis.INDEX_HTML.match(/<a\b[^>]*id="header-github-link"[^>]*>[\s\S]*?<\/a>/i);
            assert(!!headerGithubBlock && headerGithubBlock[0].includes('aria-label=') && headerGithubBlock[0].includes('<svg'), 'Header GitHub link has accessible label and inline SVG icon');

            assert(
                globalThis.INDEX_HTML.includes(`href="css/style.css?v=${App.VERSION}"`),
                `index.html stylesheet includes ?v=${App.VERSION} cache-buster`
            );
            const expectedScripts = [
                'js/version.js', 'js/mm2-specs.js', 'js/sysex-parser.js', 'js/patch-librarian.js',
                'js/wavetable-engine.js', 'js/tab-sync.js', 'js/midi-manager.js', 'js/ui-controls.js',
                'js/ui-keyboard.js', 'js/memory-manager.js', 'js/history-manager.js', 'js/librarian-ui.js',
                'js/wavetable-ui.js', 'js/editor-panels.js', 'js/app.js'
            ];
            for (const scriptPath of expectedScripts) {
                assert(
                    globalThis.INDEX_HTML.includes(`src="${scriptPath}?v=${App.VERSION}"`),
                    `index.html script ${scriptPath} includes ?v=${App.VERSION} cache-buster`
                );
            }
            assert(
                globalThis.INDEX_HTML.includes('<link rel="icon" href="favicon.ico" sizes="32x32">'),
                'index.html links favicon.ico'
            );
            assert(
                globalThis.INDEX_HTML.includes('<link rel="icon" href="favicon.svg" type="image/svg+xml">'),
                'index.html links favicon.svg'
            );
            assert(
                globalThis.INDEX_HTML.includes('<link rel="apple-touch-icon" href="apple-touch-icon.png">'),
                'index.html links apple-touch-icon.png'
            );
            for (const docPage of ['guide.html', 'compare.html', 'faq.html']) {
                assert(
                    globalThis.INDEX_HTML.includes(`href="${docPage}"`),
                    `index.html links companion documentation page ${docPage}`
                );
            }
            const brandLockupMatch = globalThis.INDEX_HTML.match(/<div class="brand-lockup">([\s\S]*?)<\/div>\s*<\/div>/i);
            assert(!!brandLockupMatch, 'index.html wraps header logo and brand title in .brand-lockup');
            if (brandLockupMatch) {
                const logoPos = brandLockupMatch[1].indexOf('<img class="brand-logo" src="favicon.svg"');
                const titlePos = brandLockupMatch[1].indexOf('<div class="brand-title">');
                assert(logoPos !== -1 && titlePos !== -1 && logoPos < titlePos, 'Header brand logo renders to the left of brand title');
                assert(brandLockupMatch[1].includes('alt=""') && brandLockupMatch[1].includes('aria-hidden="true"'), 'Decorative header brand logo uses empty alt and aria-hidden');
            }
        }
        if (typeof globalThis !== 'undefined' && globalThis.STYLE_CSS) {
            const brandTitleRule = globalThis.STYLE_CSS.match(/\.brand-title\s*\{([^}]*)\}/);
            assert(!!brandTitleRule && /font-size:\s*24px/.test(brandTitleRule[1]), 'Header brand title uses larger 24px font size');
            const brandSpanRule = globalThis.STYLE_CSS.match(/\.brand-title span\s*\{([^}]*)\}/);
            assert(!!brandSpanRule && /color:\s*var\(--accent-orange\)/.test(brandSpanRule[1]), 'Header brand "Mate" span uses orange accent color');
        }
    });

    await runSection('\n--- [39] Legacy v2.x Import Upgrade and Outdated Hardware Detection ---', async () => {
        // 1. Construct synthetic 176-byte v2.x dump directly and verify one-way upgrade to canonical v3.1
        const v2Out = new Uint8Array(SYSEX_V2_LEN);
        v2Out.set(SYSEX_HEADER, 0);
        v2Out[OFFSET_CMD] = CMD_LOAD_A;
        v2Out[OFFSET_FW] = SYSEX_V2_FW_ID;
        const nameStr = 'V2TEST  ';
        for (let i = 0; i < 8; i++) v2Out[8 + i] = nameStr.charCodeAt(i);
        v2Out[16] = 4; // Organ
        v2Out[17] = 46; // LAY_POT1_ASSIGN: Lag in v2 -> 48 in v3.1
        v2Out[36] = 77; // OSC1_SHAPE
        v2Out[51] = (210 >> 7) & 127; // FILTER_FREQ MSB
        v2Out[52] = 210 & 127;        // FILTER_FREQ LSB
        v2Out[53] = 68; // FILTER_RESO
        v2Out[58] = 45; // DRIVE_VOICE
        v2Out[83] = 36; // MTX1_SRC: Lag in v2 -> 43 in v3.1
        v2Out[84] = 8;  // MTX1_DST: Mix 1 in v2 -> 9 in v3.1
        v2Out[85] = (175 >> 7) & 127; // MTX1_AMT MSB
        v2Out[86] = 175 & 127;        // MTX1_AMT LSB
        v2Out[88] = 27; // MTX2_DST: Release 1 in v2 -> 32 in v3.1
        v2Out[123] = 4; // LAG_SRC1: Aftertouch in v2 -> 6 in v3.1
        v2Out[125] = 12; // MULT_A1: Env1 in v2 -> 14 in v3.1
        v2Out[126] = 18; // MULT_B1: LFO1 in v2 -> 20 in v3.1
        v2Out[151] = 2;  // v2 FILTER_CHARACTER (ignored; defaults to MM2=0 in v3.1)
        v2Out[SYSEX_V2_LEN - 1] = SYSEX_END;

        assertEqual(validateSysEx(v2Out), 2, 'Synthetic v2 SysEx validates as firmware v2');
        const rt = new MM2Program(v2Out);
        assertEqual(rt.name, 'V2TEST', 'v2->v3.1 import preserves name');
        assertEqual(rt.category, 4, 'v2->v3.1 import preserves category');
        assertEqual(rt.getValue('OSC1_SHAPE'), 77, 'v2->v3.1 import preserves OSC1_SHAPE');
        assertEqual(rt.getValue('FILTER_FREQ'), 210, 'v2->v3.1 import preserves 14-bit FILTER_FREQ');
        assertEqual(rt.getValue('FILTER_RESO'), 68, 'v2->v3.1 import preserves FILTER_RESO');
        assertEqual(rt.getValue('FILTER_CHARACTER'), 0, 'v2->v3.1 import defaults FILTER_CHARACTER to MM2 (0)');
        assertEqual(rt.getValue('DRIVE_VOICE'), 45, 'v2->v3.1 import preserves DRIVE_VOICE');
        assertEqual(rt.getValue('MTX1_SRC'), 43, 'v2->v3.1 import shifts MTX1_SRC (Lag)');
        assertEqual(rt.getValue('MTX1_DST'), 9, 'v2->v3.1 import shifts MTX1_DST (Mix 1)');
        assertEqual(rt.getValue('MTX1_AMT'), 175, 'v2->v3.1 import preserves MTX1_AMT');
        assertEqual(rt.getValue('MTX2_DST'), 32, 'v2->v3.1 import shifts MTX2_DST (Release 1)');
        assertEqual(rt.getValue('LAY_POT1_ASSIGN'), 48, 'v2->v3.1 import shifts LAY_POT1_ASSIGN (Lag)');
        assertEqual(rt.getValue('LAG_SRC1'), 6, 'v2->v3.1 import shifts LAG_SRC1 (Aftertouch)');
        assertEqual(rt.getValue('MULT_A1'), 14, 'v2->v3.1 import shifts MULT_A1 (Env1)');
        assertEqual(rt.getValue('MULT_B1'), 20, 'v2->v3.1 import shifts MULT_B1 (LFO1)');

        // 2. Program and bank exports always emit canonical 216-byte v3.1 (0x31) SysEx
        const canonicalOut = rt.toSysEx(0);
        assertEqual(canonicalOut.length, SYSEX_V3_LEN, 'toSysEx always outputs 216 bytes');
        assertEqual(canonicalOut[OFFSET_FW], SYSEX_V3_1_FW_ID, 'toSysEx always sets OFFSET_FW to 0x31');
        const exportBank = new MM2Bank('CanonicalBank', 0);
        exportBank.addProgram(rt);
        exportBank.addProgram(new MM2Program());
        const bankBytes = exportBank.toBankSysEx();
        assertEqual(bankBytes.length, 2 * SYSEX_V3_LEN, 'toBankSysEx always outputs 216-byte v3.1 programs');

        // 3. extractSysExMessagesWithMeta preserves legacy v2 version and fwId metadata for import detection
        const metaMsgs = extractSysExMessagesWithMeta(v2Out);
        assertEqual(metaMsgs.length, 1, 'extractSysExMessagesWithMeta extracts legacy v2 message');
        assertEqual(metaMsgs[0].version, 2, 'extractSysExMessagesWithMeta preserves version 2');
        assertEqual(metaMsgs[0].fwId, SYSEX_V2_FW_ID, 'extractSysExMessagesWithMeta preserves fwId 0x10');

        // 4. MidiManager v2 outdated-firmware detection, write blocking, and disconnect reset
        const sentMidiPackets = [];
        const v2Midi = new MidiManager();
        v2Midi.outPort = {
            id: 'mock-v2-out',
            name: 'MicroMonsta 2',
            send: (bytes) => sentMidiPackets.push(Array.from(bytes))
        };
        v2Midi.liveSync = true;
        v2Midi.baseChannel = 0;
        v2Midi.activeSlot = 0;

        assertEqual(v2Midi.isUnsupportedFirmware, false, 'MidiManager defaults to supported before hardware dump');
        v2Midi.handleCompleteSysEx(v2Out);
        assertEqual(v2Midi.detectedFirmwareVersion, 2, 'Receiving 176-byte dump sets detectedFirmwareVersion to 2');
        assertEqual(v2Midi.detectedFwId, 0x10, 'Receiving 176-byte dump captures detectedFwId 0x10');
        assertEqual(v2Midi.isUnsupportedFirmware, true, 'isUnsupportedFirmware switches to true for v2.x');

        sentMidiPackets.length = 0;
        let v2SendThrew = false;
        try {
            v2Midi.sendProgram(rt, 0);
        } catch (err) {
            v2SendThrew = err.message.includes('v3.1');
        }
        assertEqual(v2SendThrew, true, 'sendProgram throws update-required error on outdated v2 hardware');
        assertEqual(sentMidiPackets.length, 0, 'sendProgram transmits nothing to outdated v2 hardware');

        assertEqual(v2Midi.sendParameter('DRIVE_VOICE', 55, true), false, 'sendParameter blocked on outdated v2 hardware');
        assertEqual(sentMidiPackets.length, 0, 'sendParameter transmits nothing to outdated v2 hardware');

        // Incoming NRPN ignored while outdated hardware connected
        let receivedV2Param = null;
        v2Midi.on('parameter-received', (ev) => { receivedV2Param = ev; });
        v2Midi.onMidiMessage({ data: new Uint8Array([0xB0, 99, 0]) });
        v2Midi.onMidiMessage({ data: new Uint8Array([0xB0, 98, 48]) });
        v2Midi.onMidiMessage({ data: new Uint8Array([0xB0, 6, 88]) });
        assertEqual(receivedV2Param, null, 'Incoming NRPN ignored on outdated v2 hardware');

        // Disconnect resets firmware detection
        v2Midi.setOutputPort(null);
        assertEqual(v2Midi.detectedFirmwareVersion, null, 'Disconnecting port resets detectedFirmwareVersion to null');
        assertEqual(v2Midi.isUnsupportedFirmware, false, 'isUnsupportedFirmware reverts to false on disconnect');

        // 5. UI updater badge for outdated v2.x hardware
        if (typeof app !== 'undefined' && app && typeof document !== 'undefined') {
            const origIn = app.midi.inPort;
            const origOut = app.midi.outPort;
            const origResp = app.midi.hardwareResponsive;
            const origPermErr = app.midi.permissionError;
            app.midi.inPort = { id: 'test-in', name: 'MicroMonsta 2' };
            app.midi.outPort = { id: 'test-out', name: 'MicroMonsta 2' };
            app.midi.hardwareResponsive = true;
            app.midi.permissionError = null;
            app.midi.setDetectedFirmware(2, 0x10);
            const badge = document.getElementById('fw-version-badge');
            assertEqual(badge && badge.textContent, 'FW v2.x · Update', 'Header badge shows FW v2.x · Update when v2 detected');
            assertEqual(badge && badge.getAttribute('href'), 'https://www.audiothingies.com/tools/micromonsta2_updater/', 'FW v2.x badge links to updater');
            assertEqual(badge && badge.title, 'Update firmware on audiothingies.com', 'FW v2.x badge tooltip prompts update');
            app.midi.setDetectedFirmware(null, null);
            assertEqual(badge && badge.textContent, 'FW v3.1+', 'Header badge reverts to FW v3.1+ when detection resets');
            assert(badge && !badge.hasAttribute('href'), 'FW v3.1+ badge is not clickable (no href)');
            app.midi.inPort = origIn;
            app.midi.outPort = origOut;
            app.midi.hardwareResponsive = origResp;
            app.midi.permissionError = origPermErr;
            app.updateConnectionStatus();
        }
    });

    await runSection('\n--- [51] Firmware v3.0 and v3.1.x Conversion and Parsers ---', async () => {
        // 1. Sub-version detection and v3.0 -> v3.1 normalization
        const v30Raw = new Uint8Array(INIT_PROGRAM_BYTES);
        v30Raw[OFFSET_FW] = SYSEX_V3_0_FW_ID; // 0x30
        v30Raw[PARAM_MAP.get('MTX1_SRC').sysEx] = 21; // LFO1*Wheel in v3.0
        v30Raw[PARAM_MAP.get('MTX2_SRC').sysEx] = 3;  // Velocity (unchanged)
        v30Raw[PARAM_MAP.get('MTX3_SRC').sysEx] = 4;  // Aftertouch in v3.0
        v30Raw[PARAM_MAP.get('LAG_SRC1').sysEx] = 40; // Arp*Knob in v3.0 (max valid for Lag)
        v30Raw[PARAM_MAP.get('MULT_A1').sysEx] = 36;  // Arp in v3.0
        v30Raw[PARAM_MAP.get('MULT_B1').sysEx] = 18;  // LFO1 in v3.0
        assertEqual(getSysExSubVersion(v30Raw), 'v3.0', 'getSysExSubVersion detects 0x30 as v3.0');
        assertEqual(getSysExSubVersion(INIT_PROGRAM_BYTES), 'v3.1', 'getSysExSubVersion detects 0x31 as v3.1');

        const norm31 = normalizeProgram(v30Raw);
        assertEqual(norm31[OFFSET_FW], SYSEX_V3_1_FW_ID, 'normalizeProgram upgrades 0x30 to 0x31');
        const pFrom30 = new MM2Program(v30Raw);
        assertEqual(pFrom30.getValue('MTX1_SRC'), 23, 'v3.0->v3.1 shifts MTX1_SRC 21 -> 23 (LFO1*Wheel)');
        assertEqual(pFrom30.getValue('MTX2_SRC'), 3, 'v3.0->v3.1 leaves Velocity (3) unchanged');
        assertEqual(pFrom30.getValue('MTX3_SRC'), 6, 'v3.0->v3.1 shifts Aftertouch 4 -> 6');
        assertEqual(pFrom30.getValue('LAG_SRC1'), 42, 'v3.0->v3.1 shifts LAG_SRC1 Arp*Knob 40 -> 42');
        assertEqual(pFrom30.getValue('MULT_A1'), 38, 'v3.0->v3.1 shifts MULT_A1 Arp 36 -> 38');
        assertEqual(pFrom30.getValue('MULT_B1'), 20, 'v3.0->v3.1 shifts MULT_B1 LFO1 18 -> 20');

        // 2. Canonical v3.1 SysEx parsers (0x3F, 0x0F, 0x31)
        const fwReply = new Uint8Array([0xF0, 0x00, 0x21, 0x22, 0x4D, 0x02, 0x3F, 3, 1, 1, 0xF7]);
        const fwParsed = parseFirmwareIdSysEx(fwReply);
        assertEqual(fwParsed && fwParsed.label, '3.1.1', 'parseFirmwareIdSysEx parses 3.1.1');
        assertEqual(parseFirmwareIdSysEx(new Uint8Array([0xF0, 0x00, 0x21, 0x22, 0x4D, 0x02, 0x3F, 3, 1, 0xF7])), null, 'Rejects truncated 0x3F');

        const statusReply = new Uint8Array([0xF0, 0x00, 0x21, 0x22, 0x4D, 0x02, 0x0F, STATUS_BUSY, 0xF7]);
        const statusParsed = parseStatusSysEx(statusReply);
        assertEqual(statusParsed && statusParsed.code, STATUS_BUSY, 'parseStatusSysEx parses BUSY code');
        assertEqual(statusParsed && statusParsed.name, 'BUSY', 'parseStatusSysEx parses BUSY label');

        const wtNamesMsg = new Uint8Array(SYSEX_WT_NAMES_LEN);
        wtNamesMsg.set(SYSEX_HEADER, 0);
        wtNamesMsg[OFFSET_CMD] = CMD_WT_NAMES_REPLY;
        wtNamesMsg.fill(0x20, 7, SYSEX_WT_NAMES_LEN - 1);
        const enc = new TextEncoder();
        wtNamesMsg.set(enc.encode('CustomWT01'), 7);
        wtNamesMsg.set(enc.encode('GlassBell'), 7 + 47 * 11);
        wtNamesMsg[18] = 0x07; // non-printable control char in slot 1 should become space
        wtNamesMsg[SYSEX_WT_NAMES_LEN - 1] = SYSEX_END;
        const wtNames = parseWavetableNamesSysEx(wtNamesMsg);
        assertEqual(wtNames && wtNames.length, 48, 'parseWavetableNamesSysEx returns 48 names');
        assertEqual(wtNames && wtNames[0], 'CustomWT01', 'parseWavetableNamesSysEx decodes slot 0');
        assertEqual(wtNames && wtNames[1], '', 'parseWavetableNamesSysEx sanitizes non-printable chars');
        assertEqual(wtNames && wtNames[47], 'GlassBell', 'parseWavetableNamesSysEx decodes slot 47');
        assertEqual(parseWavetableNamesSysEx(wtNamesMsg.subarray(0, 500)), null, 'Rejects wrong-length 0x31 message');

        // 4. Lookup table sizes and CC map fixes
        assertEqual(LOOKUPS.osc23Algos.length, 60, 'osc23Algos has 12 VA + 48 wavetables');
        assertEqual(FACTORY_WAVETABLE_NAMES.length, 48, 'FACTORY_WAVETABLE_NAMES has 48 entries');
        assertEqual(LOOKUPS.modSources.length, 47, 'modSources has 47 entries in v3.1');
        assertEqual(LOOKUPS.stepSeqDests.length, 43, 'stepSeqDests has 43 entries (0..42)');
        assertEqual(LOOKUPS.delayTypes.length, 7, 'delayTypes has 7 entries including Ping-Pong 1/2');
        assertEqual(LOOKUPS.arpTypes.length, 8, 'arpTypes has 8 entries including Mod Only');
        assertEqual(MM2_CC_MAP.get(65).key, 'LAG_AMT1', 'CC 65 maps to LAG_AMT1');
        assertEqual(MM2_CC_MAP.get(62).key, 'MTX11_AMT', 'CC 62 maps to MTX11_AMT');
        assertEqual(MM2_CC_MAP.get(63).key, 'MTX12_AMT', 'CC 63 maps to MTX12_AMT');
        assert(!MM2_CC_MAP.has(1), 'CC 1 is not erroneously mapped to MORPH_KNOB');
        assert(!MM2_CC_MAP.has(7), 'CC 7 is not erroneously mapped to LAY_MASTER_VOLUME');
        assertEqual(MM2_CC_MAP.get(89).directClamp, true, 'CC 89 FILTER_TRACKING uses direct clamp');
    });

    await runSection('\n--- [52] Test Runner Domain Filter Tests ---', async () => {
        const mockSuites = [
            { slug: 'midi-and-sync', domainName: 'MIDI, Hardware Sync and Connection Lifecycle', suiteFn: () => {} },
            { slug: 'wavetable', domainName: 'Wavetable Engine and Library', suiteFn: () => {} },
            { slug: 'tab-sync', domainName: 'Cross-Tab Synchronization', suiteFn: () => {} }
        ];
        assertEqual(MM2TestRunner.filterSuites(mockSuites, []).length, 3, 'Empty filter returns all suites');
        const bySlug = MM2TestRunner.filterSuites(mockSuites, ['midi-and-sync']);
        assertEqual(bySlug.length, 1, 'Matches exact domain slug');
        assertEqual(bySlug[0].slug, 'midi-and-sync', 'Selects matching slug suite');
        const byPath = MM2TestRunner.filterSuites(mockSuites, ['tests/domains/wavetable.test.js']);
        assertEqual(byPath.length, 1, 'Normalizes domain path filters');
        assertEqual(byPath[0].slug, 'wavetable', 'Selects wavetable from path filter');
        const byName = MM2TestRunner.filterSuites(mockSuites, ['cross-tab', 'wavetable']);
        assertEqual(byName.length, 2, 'Supports multiple case-insensitive name/slug filters');
        let threw = false;
        try {
            MM2TestRunner.filterSuites(mockSuites, ['nonexistent-domain']);
        } catch (err) {
            threw = /No test domains matched/.test(err.message);
        }
        assert(threw, 'Throws descriptive error when no domains match');
    });

    await runSection('\n--- [53] v3.1 P/C Blocks, 0x04/0x23, 0x05/0x24, and 0x09/0x19 Parsers ---', async () => {
        const progA = new MM2Program();
        progA.name = 'PATCH A';
        progA.setValue('FILTER_FREQ', 180);
        progA.setHardwareAddress(1, 42);
        const cloneA = progA.clone();
        assertEqual(cloneA.hardwareBank, 1, 'clone preserves hardwareBank');
        assertEqual(cloneA.hardwareProgram, 42, 'clone preserves hardwareProgram');

        // 0x04 Addressed RAM roundtrip + v3.0 upgrade inside P block
        const addrMsg = progA.toAddressedSysEx(1);
        assertEqual(addrMsg.length, SYSEX_ADDRESSED_PROG_LEN, '0x04 addressed SysEx is 219 bytes');
        const parsed04 = parseAddressedProgramSysEx(addrMsg);
        assert(parsed04 !== null, 'parseAddressedProgramSysEx parses 0x04');
        assertEqual(parsed04.layer, 1, '0x04 preserves layer');
        assertEqual(parsed04.bank, 1, '0x04 preserves bank');
        assertEqual(parsed04.program, 42, '0x04 preserves program');
        assertEqual(new MM2Program(parsed04.rawBytes).name, 'PATCH A', '0x04 restores program name');
        assertEqual(new MM2Program(parsed04.rawBytes).getValue('FILTER_FREQ'), 180, '0x04 restores 14-bit filter cutoff');

        const v30AddrMsg = new Uint8Array(addrMsg);
        v30AddrMsg[10] = SYSEX_V3_0_FW_ID;
        v30AddrMsg[11 + (PARAM_MAP.get('MTX1_SRC').sysEx - OFFSET_NAME)] = 4; // v3.0 index 4 -> v3.1 index 6
        const upgraded04 = parseAddressedProgramSysEx(v30AddrMsg);
        assertEqual(upgraded04.subVersion, 'v3.0', '0x04 reports embedded v3.0 subVersion');
        assertEqual(new MM2Program(upgraded04.rawBytes).getValue('MTX1_SRC'), 6, '0x04 upgrades v3.0 mod source to v3.1');

        // 0x23 EEPROM program roundtrip + extractSysExMessagesWithMeta support
        const eepromMsg = progA.toEepromSysEx(2, 77);
        assertEqual(eepromMsg.length, SYSEX_EEPROM_PROG_LEN, '0x23 EEPROM SysEx is 218 bytes');
        const parsed23 = parseEepromProgramSysEx(eepromMsg);
        assert(parsed23 !== null, 'parseEepromProgramSysEx parses 0x23');
        assertEqual(parsed23.bank, 2, '0x23 preserves bank');
        assertEqual(parsed23.program, 77, '0x23 preserves program');
        const extracted = extractSysExMessagesWithMeta(eepromMsg);
        assertEqual(extracted.length, 1, 'extractSysExMessagesWithMeta imports 0x23 dumps');
        assertEqual(extracted[0].bank, 2, 'extractSysExMessagesWithMeta retains 0x23 bank');
        assertEqual(extracted[0].program, 77, 'extractSysExMessagesWithMeta retains 0x23 program');

        // 0x05 / 0x24 COMBI roundtrip
        const progB = new MM2Program();
        progB.name = 'PATCH B';
        progB.setValue('OSC1_SHAPE', 99);
        const combiMsg = encodeCombiSysEx({
            combi: 17,
            common: { combiMode: 3, splitNote: 64, mixA: 60, mixB: 70, tempo: 145, transposeA: 63, transposeB: 65, pbAssign: 1, mwAssign: 2, atAssign: 0, susAssign: 1 },
            partA: progA,
            partB: progB
        }, CMD_LOAD_COMBI);
        assertEqual(combiMsg.length, SYSEX_COMBI_LEN, '0x05 COMBI SysEx is 438 bytes');
        const parsed05 = parseCombiSysEx(combiMsg);
        assert(parsed05 !== null, 'parseCombiSysEx parses 0x05');
        assertEqual(parsed05.combi, 17, 'COMBI preserves combi number');
        assertEqual(parsed05.common.combiMode, 3, 'COMBI preserves split mode');
        assertEqual(parsed05.common.tempo, 145, 'COMBI preserves 14-bit tempo');
        assertEqual(new MM2Program(parsed05.partB.rawBytes).name, 'PATCH B', 'COMBI restores Part B name');
        assertEqual(new MM2Program(parsed05.partB.rawBytes).getValue('OSC1_SHAPE'), 99, 'COMBI restores Part B params');

        // 0x09 / 0x19 Active RAM Mono (219B), Bitimbral (429B), COMBI (439B)
        const mono09 = new Uint8Array(SYSEX_ACTIVE_MONO_LEN);
        mono09.set(SYSEX_HEADER, 0);
        mono09[OFFSET_CMD] = CMD_ACTIVE_RAM;
        mono09[7] = SYSTEM_MODE_MONOTIMBRAL;
        mono09.set(encodePBlock(progA, 0, 5), 8);
        mono09[SYSEX_ACTIVE_MONO_LEN - 1] = SYSEX_END;
        const parsedMono09 = parseActiveRamSysEx(mono09);
        assert(parsedMono09 !== null && !parsedMono09.isNotification, '0x09 Mono parses cleanly');
        assertEqual(parsedMono09.systemMode, SYSTEM_MODE_MONOTIMBRAL, '0x09 Mono systemMode is 0');
        assertEqual(parsedMono09.partA.program, 5, '0x09 Mono Part A address retained');
        assertEqual(parsedMono09.partB, null, '0x09 Mono omits Part B');

        const bi19 = new Uint8Array(SYSEX_ACTIVE_BITIMBRAL_LEN);
        bi19.set(SYSEX_HEADER, 0);
        bi19[OFFSET_CMD] = CMD_PANEL_NOTIFY;
        bi19[7] = SYSTEM_MODE_BITIMBRAL;
        bi19.set(encodePBlock(progA, 1, 12), 8);
        bi19.set(encodePBlock(progB, 2, 34), 218);
        bi19[SYSEX_ACTIVE_BITIMBRAL_LEN - 1] = SYSEX_END;
        const parsedBi19 = parseActiveRamSysEx(bi19);
        assert(parsedBi19 !== null && parsedBi19.isNotification, '0x19 Bitimbral parses as notification');
        assertEqual(parsedBi19.partA.program, 12, '0x19 Bitimbral Part A address');
        assertEqual(parsedBi19.partB.bank, 2, '0x19 Bitimbral Part B bank');
        assertEqual(new MM2Program(parsedBi19.partB.rawBytes).name, 'PATCH B', '0x19 Bitimbral Part B name');

        const combi09 = new Uint8Array(SYSEX_ACTIVE_COMBI_LEN);
        combi09.set(SYSEX_HEADER, 0);
        combi09[OFFSET_CMD] = CMD_ACTIVE_RAM;
        combi09[7] = SYSTEM_MODE_COMBI;
        combi09.set(encodeCBlock({ combi: 88, common: { combiMode: 2 }, partA: progA, partB: progB }), 8);
        combi09[SYSEX_ACTIVE_COMBI_LEN - 1] = SYSEX_END;
        const parsedCombi09 = parseActiveRamSysEx(combi09);
        assert(parsedCombi09 !== null && parsedCombi09.combi !== null, '0x09 COMBI parses cleanly');
        assertEqual(parsedCombi09.combi.combi, 88, '0x09 COMBI number retained');

        // Reject invalid hardware addresses or inactive bytes
        const badAddr = new Uint8Array(addrMsg);
        badAddr[8] = 5; // invalid bank > 4
        assertEqual(parseAddressedProgramSysEx(badAddr), null, 'Rejects 0x04 with bank > 4');
    });

});
