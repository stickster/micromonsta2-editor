/**
 * Audition Keyboard, Voice Controller, QWERTY Playback, and Chorder Engine.
 * Loaded immediately after js/ui-controls.js.
 */

const SCALE_INTERVALS = [
    [0, 2, 4, 5, 7, 9, 11], // 0: Ionian (major)
    [0, 2, 3, 5, 7, 9, 10], // 1: Dorian
    [0, 1, 3, 5, 7, 8, 10], // 2: Phrygian
    [0, 2, 4, 6, 7, 9, 11], // 3: Lydian
    [0, 2, 4, 5, 7, 9, 10], // 4: Mixolydian
    [0, 2, 3, 5, 7, 8, 10], // 5: Aeolian (minor)
    [0, 1, 3, 5, 6, 8, 10], // 6: Locrian
    [0, 2, 3, 5, 7, 9, 11], // 7: Melodic minor
    [0, 1, 3, 5, 7, 9, 10], // 8: Dorian flat 2
    [0, 2, 4, 6, 8, 9, 11], // 9: Lydian augmented
    [0, 2, 4, 6, 7, 9, 10], // 10: Lydian dominant
    [0, 2, 4, 5, 7, 8, 10], // 11: Mixolydian flat 6
    [0, 2, 3, 5, 6, 8, 10], // 12: Locrian sharp 2
    [0, 1, 3, 4, 6, 8, 10], // 13: Altered
    [0, 2, 3, 5, 7, 8, 11], // 14: Harmonic minor
    [0, 1, 3, 5, 6, 9, 10], // 15: Locrian natural 6
    [0, 2, 4, 5, 8, 9, 11], // 16: Ionian sharp 5
    [0, 2, 3, 6, 7, 9, 10], // 17: Dorian sharp 4
    [0, 1, 4, 5, 7, 8, 10], // 18: Phrygian dominant
    [0, 3, 4, 6, 7, 9, 11], // 19: Lydian sharp 2
    [0, 1, 3, 4, 6, 8, 9]   // 20: Super Locrian
];

function computeChorderNotes(noteNumber, program) {
    program = resolveProgram(program);
    if (!program) return { pressed: noteNumber, chordNotes: [] };

    const chordType1 = program.getValue('CHORD_TYPE1') || 0;
    const isExpand = program.getValue('KBD_CHORD_EXPAND') === 1;

    const root = program.getValue('KBD_KEY') || 0;
    const scaleIdx = program.getValue('KBD_SCALE') || 0;
    const intervals = SCALE_INTERVALS[scaleIdx] || SCALE_INTERVALS[0];

    const semi = ((noteNumber - root) % 12 + 12) % 12;
    const oct = Math.floor((noteNumber - root) / 12);

    let degree = 0;
    let minDiff = 999;
    for (let i = 0; i < intervals.length; i++) {
        const diff = Math.abs(intervals[i] - semi);
        if (diff < minDiff || (diff === minDiff && intervals[i] <= semi)) {
            minDiff = diff;
            degree = i;
        }
    }

    const chordIdx = isExpand ? (program.getValue(`CHORD_TYPE${degree + 1}`) || chordType1) : chordType1;
    if (!chordIdx || typeof LOOKUPS === 'undefined' || !LOOKUPS.chords || !LOOKUPS.chords[chordIdx]) {
        return { pressed: noteNumber, chordNotes: [] };
    }

    const chordStr = LOOKUPS.chords[chordIdx];
    if (!chordStr || chordStr === 'Off') {
        return { pressed: noteNumber, chordNotes: [] };
    }

    const tokens = chordStr.trim().split(/\s+/).slice(1);
    const chordNotes = [];

    for (const tok of tokens) {
        const m = tok.match(/^(\d+)(?:\(([+-]?\d+)\))?$/);
        if (!m) continue;
        const tone = parseInt(m[1], 10);
        const octShift = m[2] ? parseInt(m[2], 10) : 0;
        const toneOffset = tone - 1;
        const targetDegreeIndex = degree + toneOffset;
        const targetOct = oct + Math.floor(targetDegreeIndex / 7) + octShift;
        const normalizedDegree = ((targetDegreeIndex % 7) + 7) % 7;
        const generatedNote = targetOct * 12 + root + intervals[normalizedDegree];
        if (generatedNote !== noteNumber && !chordNotes.includes(generatedNote)) {
            chordNotes.push(generatedNote);
        }
    }

    return { pressed: noteNumber, chordNotes };
}

const DEFAULT_AUDITION_VELOCITY = 100;
const AUDITION_WHITE_KEYS = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19, 21, 23, 24, 26, 28, 29, 31, 33, 35, 36];
const AUDITION_BLACK_KEYS = [
    { note: 1, pos: 0 }, { note: 3, pos: 1 }, { note: 6, pos: 3 }, { note: 8, pos: 4 }, { note: 10, pos: 5 },
    { note: 13, pos: 7 }, { note: 15, pos: 8 }, { note: 18, pos: 10 }, { note: 20, pos: 11 }, { note: 22, pos: 12 },
    { note: 25, pos: 14 }, { note: 27, pos: 15 }, { note: 30, pos: 17 }, { note: 32, pos: 18 }, { note: 34, pos: 19 }
];
const AUDITION_MAX_OFFSET = 36;
const QWERTY_NOTE_MAP = {
    KeyA: 0, KeyW: 1, KeyS: 2, KeyE: 3, KeyD: 4,
    KeyF: 5, KeyT: 6, KeyG: 7, KeyY: 8, KeyH: 9,
    KeyU: 10, KeyJ: 11, KeyK: 12
};
const QWERTY_SCALE_DEGREE_MAP = {
    KeyA: 0, KeyS: 1, KeyD: 2, KeyF: 3,
    KeyG: 4, KeyH: 5, KeyJ: 6, KeyK: 7
};
const QWERTY_UPPER_PASSING_CODES = ['KeyW', 'KeyE', 'KeyR', 'KeyT', 'KeyY', 'KeyU', 'KeyI'];

/**
 * Resolves the scale-degree home row (A-K) and dynamic upper passing keys
 * (W, E, R, T, Y, U, I across whole-step or larger gaps) for the active scale.
 */
function resolveScaleDegreeKeyMap(program = null) {
    const prog = resolveProgram(program);
    const root = prog ? (prog.getValue('KBD_KEY') || 0) : 0;
    const scaleIdx = prog ? (prog.getValue('KBD_SCALE') || 0) : 0;
    const intervals = SCALE_INTERVALS[scaleIdx] || SCALE_INTERVALS[0];

    const degreeSemitones = [];
    for (let degree = 0; degree < 8; degree++) {
        const octOffset = Math.floor(degree / 7);
        degreeSemitones.push(root + octOffset * 12 + intervals[degree % 7]);
    }

    const codeToSemitone = new Map();
    for (const [code, degree] of Object.entries(QWERTY_SCALE_DEGREE_MAP)) {
        codeToSemitone.set(code, degreeSemitones[degree]);
    }

    const activeUpperKeys = [];
    for (let i = 0; i < QWERTY_UPPER_PASSING_CODES.length; i++) {
        if (degreeSemitones[i + 1] - degreeSemitones[i] >= 2) {
            const upperCode = QWERTY_UPPER_PASSING_CODES[i];
            codeToSemitone.set(upperCode, degreeSemitones[i] + 1);
            activeUpperKeys.push(upperCode.replace('Key', ''));
        }
    }

    return { root, scaleIdx, minSemi: root, maxSemi: root + 12, codeToSemitone, activeUpperKeys };
}

function resolveQwertyNote(code, currentOctave, { scaleDegreeMode = false, program = null } = {}) {
    if (!scaleDegreeMode) {
        if (QWERTY_NOTE_MAP[code] === undefined) return null;
        return (currentOctave + 1) * 12 + QWERTY_NOTE_MAP[code];
    }
    const { codeToSemitone } = resolveScaleDegreeKeyMap(program);
    const semi = codeToSemitone.get(code);
    return semi === undefined ? null : (currentOctave + 1) * 12 + semi;
}

const BLACK_PITCH_CLASSES = new Set([1, 3, 6, 8, 10]);

function isBlackPitchClass(semitone) {
    return BLACK_PITCH_CLASSES.has(((semitone % 12) + 12) % 12);
}

/**
 * Computes the 1-octave shortcuts popup piano layout (framing white keys and
 * interleaved black keys with any bound computer key labels).
 */
function buildShortcutsPianoLayout({ scaleDegreeMode = false, program = null } = {}) {
    const bindingBySemitone = new Map();
    let root = 0;
    let scaleIdx = 0;
    let minSemi = 0;
    let maxSemi = 12;
    let activeUpperKeys = ['W', 'E', 'T', 'Y', 'U'];

    if (!scaleDegreeMode) {
        for (const [code, semi] of Object.entries(QWERTY_NOTE_MAP)) {
            bindingBySemitone.set(semi, code.replace('Key', ''));
        }
    } else {
        const mapped = resolveScaleDegreeKeyMap(program);
        root = mapped.root;
        scaleIdx = mapped.scaleIdx;
        minSemi = mapped.minSemi;
        maxSemi = mapped.maxSemi;
        activeUpperKeys = mapped.activeUpperKeys;
        for (const [code, semi] of mapped.codeToSemitone.entries()) {
            bindingBySemitone.set(semi, code.replace('Key', ''));
        }
    }

    const startWhite = isBlackPitchClass(minSemi) ? minSemi - 1 : minSemi;
    const endWhite = isBlackPitchClass(maxSemi) ? maxSemi + 1 : maxSemi;

    const whiteKeys = [];
    for (let s = startWhite; s <= endWhite; s++) {
        if (!isBlackPitchClass(s)) {
            whiteKeys.push({ semitone: s, key: bindingBySemitone.get(s) || null });
        }
    }

    const blackKeys = [];
    for (let i = 0; i < whiteKeys.length - 1; i++) {
        if (whiteKeys[i + 1].semitone - whiteKeys[i].semitone === 2) {
            const bs = whiteKeys[i].semitone + 1;
            blackKeys.push({ semitone: bs, pos: i + 1, key: bindingBySemitone.get(bs) || null });
        }
    }

    return { scaleDegreeMode: !!scaleDegreeMode, root, scaleIdx, activeUpperKeys, whiteKeys, blackKeys };
}

function sendChannelMsg(midiManager, statusBase, d1, d2) {
    if (!midiManager || !midiManager.outPort) return;
    const ch = midiManager.targetChannel;
    midiManager.outPort.send(new Uint8Array([statusBase | ch, d1 & 127, d2 & 127]));
}

function createKeyboardVoiceController({ midiManager, getActiveProgram, getVoiceLimit, updateKeyboardHighlights }) {
    let activeSlot = 0;
    const createPartState = () => ({
        latchActive: false,
        arpLatchActive: false,
        activePressedNotes: new Set(),
        physicallyHeldNotes: new Set(),
        activeSoundingChordNotes: new Map()
    });
    const partStates = [createPartState(), createPartState()];
    const getState = (slot = activeSlot) => partStates[slot === 1 ? 1 : 0];

    const getProgramForSlot = (slot = activeSlot) => {
        if (!getActiveProgram) return null;
        if (getActiveProgram.length > 0) {
            return resolveProgram(() => getActiveProgram(slot));
        }
        return slot === activeSlot ? resolveProgram(getActiveProgram) : null;
    };

    const getVoiceSettings = (slot = activeSlot) => {
        const rawLimit = typeof getVoiceLimit === 'function' ? getVoiceLimit() : 12;
        const voiceLimit = rawLimit === 6 ? 6 : 12;
        const prog = getProgramForSlot(slot);
        if (!prog) {
            return { voiceLimit, modeIndex: 0, unisonVoices: 1, maxKeys: voiceLimit, isLegato: false };
        }
        if (prog.getValue('ARP_OFF_ON')) {
            return { voiceLimit, modeIndex: 0, unisonVoices: 1, maxKeys: Infinity, isLegato: false };
        }
        const modeIndex = prog.getValue('VCE_MODE') || 0;
        const unisonIndex = prog.getValue('VCE_UNISON') || 0;
        const unisonVoices = Number(LOOKUPS.unisonVoices[unisonIndex]) || 1;
        const isMonoMode = modeIndex === 2 || modeIndex === 3;
        const maxKeys = isMonoMode ? 1 : Math.max(1, Math.floor(voiceLimit / unisonVoices));
        return { voiceLimit, modeIndex, unisonVoices, maxKeys, isLegato: modeIndex === 3 };
    };

    const getMaxActiveKeys = () => getVoiceSettings().maxKeys;

    const sendNoteForSlot = (slot, noteNumber, vel, on) => {
        if (slot === activeSlot || typeof midiManager.activeSlot !== 'number') {
            midiManager.sendNote(noteNumber, vel, on);
            return;
        }
        const prevSlot = midiManager.activeSlot;
        midiManager.activeSlot = slot;
        try {
            midiManager.sendNote(noteNumber, vel, on);
        } finally {
            midiManager.activeSlot = prevSlot;
        }
    };

    const isArpLatchActive = (slot = activeSlot) => {
        const state = getState(slot);
        const prog = getProgramForSlot(slot);
        if (prog) {
            state.arpLatchActive = !!(prog.getValue('ARP_OFF_ON') && prog.getValue('ARP_LATCH'));
        }
        return state.arpLatchActive;
    };

    const isAnyLatchActive = (slot = activeSlot) => {
        return getState(slot).latchActive || isArpLatchActive(slot);
    };

    const emitNoteOnWithChord = (slot, noteNumber) => {
        const state = getState(slot);
        const prog = getProgramForSlot(slot);
        state.activePressedNotes.add(noteNumber);
        sendNoteForSlot(slot, noteNumber, DEFAULT_AUDITION_VELOCITY, true);
        if (prog) {
            const { chordNotes } = computeChorderNotes(noteNumber, prog);
            state.activeSoundingChordNotes.set(noteNumber, chordNotes);
            for (const cNote of chordNotes) {
                sendNoteForSlot(slot, cNote, DEFAULT_AUDITION_VELOCITY, true);
            }
        } else {
            state.activeSoundingChordNotes.set(noteNumber, []);
        }
    };

    const sendAllActiveNotesOff = (slot = activeSlot) => {
        const state = getState(slot);
        for (const note of Array.from(state.activePressedNotes)) {
            sendNoteForSlot(slot, note, 0, false);
        }
        for (const cNotes of state.activeSoundingChordNotes.values()) {
            for (const cNote of cNotes) {
                sendNoteForSlot(slot, cNote, 0, false);
            }
        }
        state.activePressedNotes.clear();
        state.activeSoundingChordNotes.clear();
    };

    const resendArpSelection = (slot, remainingNotes) => {
        for (const remNote of remainingNotes) {
            emitNoteOnWithChord(slot, remNote);
        }
    };

    const releaseNote = (noteNumber, slot = activeSlot) => {
        const state = getState(slot);
        state.physicallyHeldNotes.delete(noteNumber);
        if (!state.activePressedNotes.has(noteNumber)) return;

        if (isArpLatchActive(slot)) {
            const remainingNotes = Array.from(state.activePressedNotes).filter(n => n !== noteNumber);
            sendAllActiveNotesOff(slot);
            resendArpSelection(slot, remainingNotes);
            if (slot === activeSlot) {
                updateKeyboardHighlights();
            }
            return;
        }

        state.activePressedNotes.delete(noteNumber);
        sendNoteForSlot(slot, noteNumber, 0, false);

        const chordNotes = state.activeSoundingChordNotes.get(noteNumber) || [];
        for (const cNote of chordNotes) {
            sendNoteForSlot(slot, cNote, 0, false);
        }
        state.activeSoundingChordNotes.delete(noteNumber);

        if (slot === activeSlot) {
            updateKeyboardHighlights();
        }
    };

    const releaseAllNotes = (slot = activeSlot) => {
        const state = getState(slot);
        sendAllActiveNotesOff(slot);
        state.physicallyHeldNotes.clear();
        if (slot === activeSlot) {
            updateKeyboardHighlights();
        }
    };

    const enforceVoiceLimit = (targetMax = getMaxActiveKeys(), slot = activeSlot) => {
        const state = getState(slot);
        while (state.activePressedNotes.size > targetMax) {
            const oldest = state.activePressedNotes.values().next().value;
            releaseNote(oldest, slot);
        }
    };

    const noteOn = (noteNumber) => {
        const state = getState();
        if (!state.latchActive && isArpLatchActive()) {
            if (state.physicallyHeldNotes.size === 0 && state.activePressedNotes.size > 0) {
                releaseAllNotes();
            }
            state.physicallyHeldNotes.add(noteNumber);
            if (state.activePressedNotes.has(noteNumber)) {
                releaseNote(noteNumber);
                return;
            }
        } else {
            state.physicallyHeldNotes.add(noteNumber);
            if (state.activePressedNotes.has(noteNumber)) {
                if (state.latchActive) releaseNote(noteNumber);
                return;
            }
        }

        const { maxKeys, isLegato } = getVoiceSettings();
        if (!isLegato && state.activePressedNotes.size >= maxKeys) {
            enforceVoiceLimit(maxKeys - 1);
        }

        emitNoteOnWithChord(activeSlot, noteNumber);

        if (isLegato && state.activePressedNotes.size > maxKeys) {
            enforceVoiceLimit(maxKeys);
        }

        updateKeyboardHighlights();
    };

    const noteOff = (noteNumber, slot = activeSlot) => {
        const state = getState(slot);
        state.physicallyHeldNotes.delete(noteNumber);
        if (isAnyLatchActive(slot)) return;
        releaseNote(noteNumber, slot);
    };

    return {
        getState,
        getActiveSlot: () => activeSlot,
        setActiveSlot: (slot) => {
            const nextSlot = slot === 1 ? 1 : 0;
            if (nextSlot !== activeSlot) {
                isArpLatchActive(activeSlot);
                getState().physicallyHeldNotes.clear();
                activeSlot = nextSlot;
                isArpLatchActive(activeSlot);
            }
            return activeSlot;
        },
        getMaxActiveKeys,
        getProgramForSlot,
        enforceVoiceLimit,
        isAnyLatchActive,
        noteOn,
        noteOff,
        releaseAllNotes,
        releaseNote
    };
}

function createPianoKey({ offset, isBlack, leftPct, getDisplayedBaseNote, noteOn, noteOff }) {
    const key = document.createElement('div');
    key.className = isBlack ? 'key key-black' : 'key key-white';
    if (isBlack) key.style.left = `${leftPct}%`;
    key.setAttribute('data-offset', offset);

    key.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (isBlack) e.stopPropagation();
        const note = getDisplayedBaseNote() + offset;
        key.setAttribute('data-active-note', String(note));
        noteOn(note);
    });
    key.addEventListener('pointerup', () => {
        const noteAttr = key.getAttribute('data-active-note');
        const note = noteAttr !== null ? parseInt(noteAttr, 10) : (getDisplayedBaseNote() + offset);
        key.removeAttribute('data-active-note');
        noteOff(note);
    });
    key.addEventListener('pointerleave', () => {
        const noteAttr = key.getAttribute('data-active-note');
        if (noteAttr !== null) {
            const note = parseInt(noteAttr, 10);
            key.removeAttribute('data-active-note');
            noteOff(note);
        }
    });

    return key;
}

function wireKeyboardControls({ controls, container, voiceCtrl, midiManager, getCurrentOctave, resetAllLatchAndNotes }) {
    const octDown = controls.querySelector('#oct-down');
    if (octDown) octDown.addEventListener('click', () => container.setOctave(getCurrentOctave() - 1));

    const octUp = controls.querySelector('#oct-up');
    if (octUp) octUp.addEventListener('click', () => container.setOctave(getCurrentOctave() + 1));

    const latchBtn = controls.querySelector('#kbd-latch');
    if (latchBtn) {
        latchBtn.addEventListener('click', () => {
            const state = voiceCtrl.getState();
            state.latchActive = !state.latchActive;
            latchBtn.classList.toggle('active', state.latchActive);
            if (!voiceCtrl.isAnyLatchActive()) {
                voiceCtrl.releaseAllNotes();
            }
        });
    }

    const panicBtn = controls.querySelector('#kbd-panic');
    if (panicBtn) {
        panicBtn.addEventListener('click', () => {
            resetAllLatchAndNotes();
            if (typeof midiManager.sendAllNotesOff === 'function') {
                midiManager.sendAllNotesOff();
            } else {
                sendChannelMsg(midiManager, 0xB0, 123, 0);
            }
        });
    }

    const pitchSlider = controls.querySelector('#pitch-wheel');
    if (pitchSlider) {
        pitchSlider.addEventListener('input', () => {
            const val = parseInt(pitchSlider.value, 10);
            sendChannelMsg(midiManager, 0xE0, val & 127, (val >> 7) & 127);
        });
        pitchSlider.addEventListener('pointerup', () => {
            pitchSlider.value = 8192;
            sendChannelMsg(midiManager, 0xE0, 0, 64);
        });
    }

    const modSlider = controls.querySelector('#mod-wheel');
    if (modSlider) {
        modSlider.addEventListener('input', () => {
            const val = parseInt(modSlider.value, 10);
            sendChannelMsg(midiManager, 0xB0, 1, val & 127);
        });
    }

    return { octDown, octUp, latchBtn, panicBtn };
}

function wireQwertyPlayback({ container, voiceCtrl, octDown, octUp, latchBtn, panicBtn, getCurrentOctave, isScaleDegreeMode = () => false }) {
    if (typeof window === 'undefined') return () => {};
    const activeQwertyNotes = new Map();
    const flashTimers = new Map();

    const flashButton = (btn, className = 'oct-flash') => {
        if (!btn || !btn.classList) return;
        const prev = flashTimers.get(btn);
        if (prev) {
            clearTimeout(prev.timer);
            btn.classList.remove(prev.className);
        }
        btn.classList.add(className);
        const timer = setTimeout(() => {
            btn.classList.remove(className);
            flashTimers.delete(btn);
        }, 150);
        flashTimers.set(btn, { timer, className });
    };

    const onKeyDown = (e) => {
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        const activeTag = document.activeElement ? document.activeElement.tagName : '';
        if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') return;

        if (e.code === 'KeyZ') {
            if (e.preventDefault) e.preventDefault();
            container.setOctave(getCurrentOctave() - 1);
            flashButton(octDown);
        } else if (e.code === 'KeyX') {
            if (e.preventDefault) e.preventDefault();
            container.setOctave(getCurrentOctave() + 1);
            flashButton(octUp);
        } else if (e.code === 'Space' || e.code === 'KeyL') {
            if (e.preventDefault) e.preventDefault();
            if (!e.repeat && latchBtn) latchBtn.click();
        } else if (e.code === 'Escape' || e.key === 'Escape') {
            if (e.defaultPrevented) return;
            const hasOpenModal = typeof document !== 'undefined' &&
                typeof document.querySelector === 'function' &&
                document.querySelector('dialog[open], .modal-overlay.open, .history-menu');
            if (hasOpenModal) return;
            if (e.preventDefault) e.preventDefault();
            if (panicBtn) {
                panicBtn.click();
                flashButton(panicBtn, 'panic-flash');
            }
        } else if (!activeQwertyNotes.has(e.code)) {
            const note = resolveQwertyNote(e.code, getCurrentOctave(), {
                scaleDegreeMode: isScaleDegreeMode(),
                program: typeof voiceCtrl.getProgramForSlot === 'function' ? voiceCtrl.getProgramForSlot() : null
            });
            if (note !== null) {
                if (e.preventDefault) e.preventDefault();
                activeQwertyNotes.set(e.code, { note, slot: voiceCtrl.getActiveSlot() });
                voiceCtrl.noteOn(note);
            }
        }
    };

    const onKeyUp = (e) => {
        const activeTag = document.activeElement ? document.activeElement.tagName : '';
        if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') return;

        if (activeQwertyNotes.has(e.code)) {
            if (e.preventDefault) e.preventDefault();
            const entry = activeQwertyNotes.get(e.code);
            activeQwertyNotes.delete(e.code);
            voiceCtrl.noteOff(entry.note, entry.slot);
        }
    };

    let isAttached = false;

    const releaseHeldQwertyNotes = () => {
        for (const entry of activeQwertyNotes.values()) {
            voiceCtrl.noteOff(entry.note, entry.slot);
        }
        activeQwertyNotes.clear();
    };

    const setEnabled = (enabled) => {
        const next = !!enabled;
        if (next === isAttached) return;
        if (next) {
            window.addEventListener('keydown', onKeyDown);
            window.addEventListener('keyup', onKeyUp);
            isAttached = true;
        } else {
            if (typeof window.removeEventListener === 'function') {
                window.removeEventListener('keydown', onKeyDown);
                window.removeEventListener('keyup', onKeyUp);
            }
            isAttached = false;
            releaseHeldQwertyNotes();
        }
    };

    const destroy = () => {
        setEnabled(false);
        for (const [btn, entry] of flashTimers.entries()) {
            clearTimeout(entry.timer);
            if (btn && btn.classList) btn.classList.remove(entry.className);
        }
        flashTimers.clear();
        activeQwertyNotes.clear();
    };

    setEnabled(true);
    return {
        setEnabled,
        isEnabled: () => isAttached,
        destroy
    };
}

const DEFAULT_AUDITION_OCTAVE = 3;

function formatOctaveIndicator(oct) {
    const shift = oct - DEFAULT_AUDITION_OCTAVE;
    return shift > 0 ? `Oct +${shift}` : `Oct ${shift}`;
}

/**
 * Creates an interactive audition keyboard (Mouse, Touch, and Computer Keyboard QWERTY input)
 */
function createKeyboard(midiManager, getActiveProgram, getVoiceLimit = () => 12, options = {}) {
    const container = document.createElement('div');
    container.className = 'audition-bar';

    let currentOctave = DEFAULT_AUDITION_OCTAVE;
    let scaleDegreeMode = (options && options.scaleDegreeMode !== undefined) ? !!options.scaleDegreeMode : true;
    let keymapVisible = !!(options && options.keymapVisible);
    const onKeymapChange = (options && typeof options.onKeymapChange === 'function') ? options.onKeymapChange : null;
    const controls = document.createElement('div');
    controls.className = 'audition-controls';
    controls.innerHTML = `
        <div class="audition-octave">
            <button class="btn btn-sm" id="oct-down" title="Octave Down (Z key)">Oct -</button>
            <span class="octave-label" id="oct-display">${formatOctaveIndicator(currentOctave)}</span>
            <button class="btn btn-sm" id="oct-up" title="Octave Up (X key)">Oct +</button>
            <button class="btn btn-sm btn-subtle" id="kbd-latch" title="Hold / Latch Audition Notes (Spacebar or L key)">Latch</button>
        </div>
        <div class="audition-wheels">
            <div class="wheel-box" title="Pitch Bend Wheel">
                <span class="wheel-label">Pitch</span>
                <input type="range" class="wheel-slider" id="pitch-wheel" min="0" max="16383" value="8192">
            </div>
            <div class="wheel-box" title="Modulation Wheel (CC 1)">
                <span class="wheel-label">Mod</span>
                <input type="range" class="wheel-slider" id="mod-wheel" min="0" max="127" value="0">
            </div>
        </div>
        <button class="btn btn-sm btn-panic" id="kbd-panic" title="MIDI Panic: All Notes Off (CC 123, Esc key)">Panic</button>
    `;

    const kbdWrapper = document.createElement('div');
    kbdWrapper.className = 'keyboard-wrapper';
    const keyElements = new Map();
    const getDisplayedBaseNote = () => currentOctave * 12;

    let voiceCtrl = null;

    function updateKeyboardHighlights() {
        keyElements.forEach(el => {
            el.classList.remove('pressed');
            el.classList.remove('chord-note');
        });

        const baseNote = getDisplayedBaseNote();
        const state = voiceCtrl.getState();

        for (const cNotes of state.activeSoundingChordNotes.values()) {
            for (const cNote of cNotes) {
                const offset = cNote - baseNote;
                if (offset >= 0 && offset <= AUDITION_MAX_OFFSET) {
                    const el = keyElements.get(offset);
                    if (el) el.classList.add('chord-note');
                }
            }
        }

        for (const pNote of state.activePressedNotes) {
            const offset = pNote - baseNote;
            if (offset >= 0 && offset <= AUDITION_MAX_OFFSET) {
                const el = keyElements.get(offset);
                if (el) {
                    el.classList.remove('chord-note');
                    el.classList.add('pressed');
                }
            }
        }
    }

    voiceCtrl = createKeyboardVoiceController({
        midiManager,
        getActiveProgram,
        getVoiceLimit,
        updateKeyboardHighlights
    });

    const whiteContainer = document.createElement('div');
    whiteContainer.className = 'keys-white-row';
    AUDITION_WHITE_KEYS.forEach((offset) => {
        const key = createPianoKey({
            offset,
            isBlack: false,
            getDisplayedBaseNote,
            noteOn: voiceCtrl.noteOn,
            noteOff: voiceCtrl.noteOff
        });
        whiteContainer.appendChild(key);
        keyElements.set(offset, key);
    });

    const blackContainer = document.createElement('div');
    blackContainer.className = 'keys-black-row';
    AUDITION_BLACK_KEYS.forEach(({ note: offset, pos }) => {
        const key = createPianoKey({
            offset,
            isBlack: true,
            leftPct: (pos + 1) * (100 / AUDITION_WHITE_KEYS.length),
            getDisplayedBaseNote,
            noteOn: voiceCtrl.noteOn,
            noteOff: voiceCtrl.noteOff
        });
        blackContainer.appendChild(key);
        keyElements.set(offset, key);
    });

    kbdWrapper.appendChild(whiteContainer);
    kbdWrapper.appendChild(blackContainer);

    const kbdArea = document.createElement('div');
    kbdArea.className = 'audition-keyboard-area';
    const { button: keymapBtn, setOn: setKeymapBtnState } = createToggleButtonElement({
        label: 'Keymap',
        title: 'Show or hide computer keyboard key mappings on the audition piano (? for shortcuts)',
        className: 'btn-param-toggle btn-keymap-toggle',
        id: 'kbd-keymap',
        showStateBadge: true,
        initialOn: keymapVisible
    });

    const updateKeymapLabels = () => {
        container.classList.toggle('keymap-visible', keymapVisible);
        keyElements.forEach((keyEl) => {
            if (typeof keyEl.removeAttribute === 'function') {
                keyEl.removeAttribute('data-keymap');
            } else if (keyEl.attributes && typeof keyEl.attributes.delete === 'function') {
                keyEl.attributes.delete('data-keymap');
            }
            keyEl.innerHTML = '';
        });

        if (!keymapVisible) return;

        const program = typeof voiceCtrl.getProgramForSlot === 'function' ? voiceCtrl.getProgramForSlot() : null;
        let entries;
        if (scaleDegreeMode) {
            entries = resolveScaleDegreeKeyMap(program).codeToSemitone.entries();
        } else {
            entries = Object.entries(QWERTY_NOTE_MAP);
        }

        for (const [code, semi] of entries) {
            const offset = 12 + semi;
            const keyEl = keyElements.get(offset);
            if (!keyEl) continue;
            const keyLabel = code.replace('Key', '');
            keyEl.setAttribute('data-keymap', keyLabel);
            const labelEl = document.createElement('span');
            labelEl.className = 'piano-keymap-label';
            labelEl.setAttribute('aria-hidden', 'true');
            labelEl.textContent = keyLabel;
            keyEl.appendChild(labelEl);
        }
    };

    keymapBtn.addEventListener('click', (e) => {
        if (e && e.preventDefault) e.preventDefault();
        setKeymapVisible(!keymapVisible, { notify: true });
        if (typeof keymapBtn.blur === 'function') keymapBtn.blur();
    });

    function setKeymapVisible(visible, { notify = false } = {}) {
        keymapVisible = !!visible;
        setKeymapBtnState(keymapVisible);
        updateKeymapLabels();
        if (notify && onKeymapChange) {
            onKeymapChange(keymapVisible);
        }
    }

    updateKeymapLabels();
    kbdArea.appendChild(keymapBtn);
    kbdArea.appendChild(kbdWrapper);

    container.appendChild(controls);
    container.appendChild(kbdArea);

    const octDisplay = controls.querySelector('#oct-display');
    let latchBtnRef = null;

    function resetLatchAndNotes(slot = voiceCtrl.getActiveSlot()) {
        const state = voiceCtrl.getState(slot);
        state.latchActive = false;
        if (slot === voiceCtrl.getActiveSlot() && latchBtnRef) {
            latchBtnRef.classList.remove('active');
        }
        voiceCtrl.releaseAllNotes(slot);
    }

    function resetAllLatchAndNotes() {
        resetLatchAndNotes(0);
        resetLatchAndNotes(1);
    }

    const { octDown, octUp, latchBtn, panicBtn } = wireKeyboardControls({
        controls,
        container,
        voiceCtrl,
        midiManager,
        getCurrentOctave: () => currentOctave,
        resetAllLatchAndNotes
    });
    latchBtnRef = latchBtn;

    const qwertyCtrl = wireQwertyPlayback({
        container,
        voiceCtrl,
        octDown,
        octUp,
        latchBtn,
        panicBtn,
        getCurrentOctave: () => currentOctave,
        isScaleDegreeMode: () => scaleDegreeMode
    });

    container.getCurrentOctave = () => currentOctave;
    container.setScaleDegreeMode = (enabled) => {
        scaleDegreeMode = !!enabled;
        updateKeymapLabels();
    };
    container.isScaleDegreeMode = () => scaleDegreeMode;
    container.setKeymapVisible = (visible) => setKeymapVisible(visible, { notify: false });
    container.isKeymapVisible = () => keymapVisible;
    container.updateKeymapLabels = updateKeymapLabels;
    container.setOctave = (oct) => {
        currentOctave = Math.max(0, Math.min(7, oct));
        if (octDisplay) octDisplay.textContent = formatOctaveIndicator(currentOctave);
        updateKeyboardHighlights();
    };
    container.setActivePart = (slot) => {
        const nextSlot = voiceCtrl.setActiveSlot(slot);
        container.classList.toggle('part-b', nextSlot === 1);
        if (latchBtn) {
            latchBtn.classList.toggle('active', voiceCtrl.getState().latchActive);
        }
        updateKeyboardHighlights();
        updateKeymapLabels();
    };
    container.getActivePart = () => voiceCtrl.getActiveSlot();
    container.noteOn = voiceCtrl.noteOn;
    container.noteOff = voiceCtrl.noteOff;
    container.getActiveNotes = (slot = voiceCtrl.getActiveSlot()) => Array.from(voiceCtrl.getState(slot).activePressedNotes);
    container.getMaxActiveKeys = voiceCtrl.getMaxActiveKeys;
    container.enforceVoiceLimit = () => voiceCtrl.enforceVoiceLimit();
    container.releaseIfUnlatched = () => {
        if (!voiceCtrl.isAnyLatchActive()) voiceCtrl.releaseAllNotes();
    };
    container.updateKeyboardHighlights = updateKeyboardHighlights;
    container.resetLatchAndNotes = resetLatchAndNotes;
    container.resetAllLatchAndNotes = resetAllLatchAndNotes;
    container.setQwertyEnabled = qwertyCtrl.setEnabled;
    container.isQwertyEnabled = qwertyCtrl.isEnabled;
    container.destroy = qwertyCtrl.destroy;

    return container;
}

if (typeof globalThis !== 'undefined') {
    globalThis.computeChorderNotes = computeChorderNotes;
    globalThis.resolveScaleDegreeKeyMap = resolveScaleDegreeKeyMap;
    globalThis.resolveQwertyNote = resolveQwertyNote;
    globalThis.buildShortcutsPianoLayout = buildShortcutsPianoLayout;
    globalThis.createKeyboard = createKeyboard;
}
