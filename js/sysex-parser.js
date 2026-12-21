/**
 * MicroMonsta 2 SysEx Parser, Program Model, and Bank Librarian Engine
 */

/**
 * Validates whether a byte array is a valid MM2 SysEx program dump.
 * Returns 3 if v3, 2 if v2, or 0 if invalid.
 */
function validateSysEx(bytes) {
    if (!bytes || !(bytes instanceof Uint8Array)) return 0;
    const len = bytes.length;
    if (len !== SYSEX_V3_LEN && len !== SYSEX_V2_LEN) return 0;

    for (let i = 0; i < SYSEX_HEADER.length; i++) {
        if (bytes[i] !== SYSEX_HEADER[i]) return 0;
    }
    const cmd = bytes[OFFSET_CMD];
    if (cmd < CMD_LOAD_A || cmd > CMD_LOAD_ACTIVE) return 0;
    if (bytes[len - 1] !== SYSEX_END) return 0;

    for (let i = 1; i < len - 1; i++) {
        if (bytes[i] > 127) return 0;
    }

    return len === SYSEX_V3_LEN ? 3 : 2;
}

/**
 * Returns the exact firmware sub-version profile for a valid MM2 program SysEx dump:
 * 'v3.1' (0x31), 'v3.0' (0x30 or pre-release 0x11), 'v2' (176-byte), or null.
 */
function getSysExSubVersion(bytes) {
    const ver = validateSysEx(bytes);
    if (ver === 2) return 'v2';
    if (ver !== 3) return null;
    const fwId = bytes[OFFSET_FW];
    if (fwId === SYSEX_V3_0_FW_ID || fwId === SYSEX_V3_PRERELEASE_FW_ID) return 'v3.0';
    return 'v3.1';
}

function _hasValidMM2Header(bytes, expectedLen, expectedCmd) {
    if (!bytes || !(bytes instanceof Uint8Array)) return false;
    if (bytes.length !== expectedLen) return false;
    for (let i = 0; i < SYSEX_HEADER.length; i++) {
        if (bytes[i] !== SYSEX_HEADER[i]) return false;
    }
    if (bytes[OFFSET_CMD] !== expectedCmd) return false;
    if (bytes[expectedLen - 1] !== SYSEX_END) return false;
    for (let i = 1; i < expectedLen - 1; i++) {
        if (bytes[i] > 127) return false;
    }
    return true;
}

/**
 * Parses an 11-byte firmware version reply (0x3F).
 * Format: F0 00 21 22 4D 02 3F <major> <minor> <patch> F7
 */
function parseFirmwareIdSysEx(bytes) {
    if (!_hasValidMM2Header(bytes, SYSEX_FW_ID_LEN, CMD_FW_ID_REPLY)) return null;
    const major = bytes[7];
    const minor = bytes[8];
    const patch = bytes[9];
    return { major, minor, patch, label: `${major}.${minor}.${patch}` };
}

/**
 * Parses a 9-byte command completion STATUS reply (0x0F).
 * Format: F0 00 21 22 4D 02 0F <result> F7
 */
function parseStatusSysEx(bytes) {
    if (!_hasValidMM2Header(bytes, SYSEX_STATUS_LEN, CMD_STATUS)) return null;
    const code = bytes[7];
    return { code, name: STATUS_NAMES[code] || 'UNKNOWN' };
}

/**
 * Parses a 536-byte wavetable names reply (0x31).
 * Format: F0 00 21 22 4D 02 31 <48 * 11 ASCII bytes> F7
 */
function parseWavetableNamesSysEx(bytes) {
    if (!_hasValidMM2Header(bytes, SYSEX_WT_NAMES_LEN, CMD_WT_NAMES_REPLY)) return null;
    const names = [];
    for (let slot = 0; slot < 48; slot++) {
        const start = 7 + slot * 11;
        let name = '';
        for (let c = 0; c < 11; c++) {
            const b = bytes[start + c];
            name += (b >= 32 && b <= 126) ? String.fromCharCode(b) : ' ';
        }
        names.push(name.trimEnd());
    }
    return names;
}

/**
 * Reads a 1-byte or 2-byte (14-bit MIDI) value from buffer
 */
function readBytes(buf, offset, size) {
    if (size === 2) {
        return (buf[offset] << 7) + buf[offset + 1];
    }
    return buf[offset];
}

/**
 * Writes a 1-byte or 2-byte (14-bit MIDI) value to buffer
 */
function writeBytes(buf, offset, size, val) {
    if (size === 2) {
        buf[offset] = (val >> 7) & 127;
        buf[offset + 1] = val & 127;
    } else {
        buf[offset] = val & 127;
    }
}

/**
 * Clamps a number between min and max
 */
function clamp(v, min, max) {
    return Math.min(Math.max(v, min), max);
}

const SYSEX_OFFSET_DRIVE_VOICE = PARAM_MAP.get('DRIVE_VOICE').sysEx;
const SYSEX_OFFSET_MTX1_SRC = PARAM_MAP.get('MTX1_SRC').sysEx;
const SYSEX_OFFSET_MTX1_DST = PARAM_MAP.get('MTX1_DST').sysEx;
const SYSEX_OFFSET_MTX1_AMT = PARAM_MAP.get('MTX1_AMT').sysEx;

/**
 * Remaps enum indices across firmware v2 <-> canonical v3.1 for shifted mod sources, destinations, and assignments.
 */
function remapV2V3EnumValue(rule, val, toV3) {
    if (rule === 'zero') return 0;
    if (toV3) {
        switch (rule) {
            case 'source':
                if (val < 4) return val;
                if (val <= 35) return val + 2;
                return clamp(val + 7, 0, 46);
            case 'destination':
                if (val > 7) val = clamp(val + 1, 0, 44);
                if (val > 27) val = clamp(val + 4, 0, 44);
                return val;
            case 'assign':
                return val > 45 ? clamp(val + 2, 0, 59) : val;
            default:
                return val;
        }
    }
    switch (rule) {
        case 'source':
            if (V3_ONLY_SOURCE_INDICES.has(val)) return 0;
            if (val >= 43) return clamp(val - 7, 0, 39);
            if (val >= 6) return val - 2;
            return val;
        case 'destination':
            if (V3_ONLY_DEST_INDICES.has(val)) return 0;
            if (val > 31) return clamp(val - 5, 0, 39);
            if (val > 8) return clamp(val - 1, 0, 39);
            return val;
        case 'assign':
            if (V3_ONLY_ASSIGN_INDICES.has(val)) return 0;
            return val > 47 ? clamp(val - 2, 0, 57) : val;
        default:
            return val;
    }
}

/**
 * Converts a v3.0 (0x30 / 0x11) program dump to canonical v3.1 (0x31).
 * Shifts modulation source indices >= 4 by +2 to accommodate Release Velocity (4) and MPE Slide (5).
 */
function convertV30toV31(v30Bytes) {
    if (validateSysEx(v30Bytes) !== 3) {
        throw new Error('Provided buffer is not a valid MicroMonsta 2 firmware v3 program dump');
    }
    const out = new Uint8Array(v30Bytes);
    out[OFFSET_FW] = SYSEX_V3_1_FW_ID;
    for (const key of ALL_MOD_SOURCE_KEYS) {
        const def = PARAM_MAP.get(key);
        if (!def) continue;
        const maxVal = def.values ? def.values.length - 1 : 46;
        const val = readBytes(out, def.sysEx, 1);
        if (val >= 4) {
            writeBytes(out, def.sysEx, 1, clamp(val + 2, 0, maxVal));
        }
    }
    return out;
}

/**
 * Converts a canonical v3.1 (0x31) program dump to v3.0 (0x30).
 * Resets v3.1-only modulation sources, shifts >= 6 by -2, and clamps v3.1-only osc/delay/arp values.
 */
function convertV31toV30(v31Bytes, fwId = SYSEX_V3_0_FW_ID) {
    if (validateSysEx(v31Bytes) !== 3) {
        throw new Error('Provided buffer is not a valid MicroMonsta 2 firmware v3 program dump');
    }
    const out = new Uint8Array(v31Bytes);
    out[OFFSET_FW] = (fwId !== null && fwId !== undefined) ? (fwId & 0x7F) : SYSEX_V3_0_FW_ID;
    for (const key of ALL_MOD_SOURCE_KEYS) {
        const def = PARAM_MAP.get(key);
        if (!def) continue;
        const val = readBytes(out, def.sysEx, 1);
        if (V3_1_ONLY_SOURCE_INDICES.has(val)) {
            writeBytes(out, def.sysEx, 1, 0);
        } else if (val >= 6) {
            writeBytes(out, def.sysEx, 1, val - 2);
        }
    }
    for (const key of ['OSC2_ALGO', 'OSC3_ALGO']) {
        const def = PARAM_MAP.get(key);
        if (!def) continue;
        const val = readBytes(out, def.sysEx, 1);
        if (val > 19) writeBytes(out, def.sysEx, 1, clamp(val, 0, 19));
    }
    const dlyDef = PARAM_MAP.get('DLY_TYPE');
    if (dlyDef && readBytes(out, dlyDef.sysEx, 1) > 4) {
        writeBytes(out, dlyDef.sysEx, 1, 0);
    }
    const arpDef = PARAM_MAP.get('ARP_TYPE');
    if (arpDef && readBytes(out, arpDef.sysEx, 1) > 6) {
        writeBytes(out, arpDef.sysEx, 1, 0);
    }
    return out;
}

/**
 * Converts a v2 program dump (176 bytes) to a v3 program dump (216 bytes)
 */
function convertV2toV3(v2Bytes) {
    if (validateSysEx(v2Bytes) !== 2) {
        throw new Error('Provided buffer is not a valid MicroMonsta 2 firmware v2 program dump');
    }
    const v3 = new Uint8Array(SYSEX_V3_LEN);
    v3.set(v2Bytes.subarray(0, OFFSET_FW));
    v3[OFFSET_FW] = SYSEX_V3_FW_ID;
    v3[SYSEX_V3_LEN - 1] = SYSEX_END;

    for (const [, v2Off, v3Off, size, rule] of V2_V3_MAP) {
        const rawVal = readBytes(v2Bytes, v2Off, size);
        writeBytes(v3, v3Off, size, remapV2V3EnumValue(rule, rawVal, true));
    }

    for (const [, v3Off, size, defaultVal] of V3_NEW_PARAMS) {
        writeBytes(v3, v3Off, size, defaultVal);
    }

    // Drive fixup if needed (v3 requires Drive >= 1 for mod matrix modulation of Drive)
    if (v3[SYSEX_OFFSET_DRIVE_VOICE] === 0) {
        for (let s = 0; s < 10; s++) {
            const src = v3[SYSEX_OFFSET_MTX1_SRC + 2 * s];
            const dst = v3[SYSEX_OFFSET_MTX1_DST + 2 * s];
            const amt = readBytes(v3, SYSEX_OFFSET_MTX1_AMT + 2 * s, 2);
            if (dst === 16 && src !== 0 && amt !== 128) {
                v3[SYSEX_OFFSET_DRIVE_VOICE] = 1;
                break;
            }
        }
    }

    return v3;
}

/**
 * Converts a v3 program dump (216 bytes) to a v2 program dump (176 bytes).
 * v3-only parameters and choice indices are clamped or reset to safe v2 defaults.
 */
function convertV3toV2(v3Bytes, fwId = SYSEX_V2_FW_ID) {
    if (validateSysEx(v3Bytes) !== 3) {
        throw new Error('Provided buffer is not a valid MicroMonsta 2 firmware v3 program dump');
    }
    const v2 = new Uint8Array(SYSEX_V2_LEN);
    v2.set(v3Bytes.subarray(0, OFFSET_FW));
    v2[OFFSET_FW] = (fwId !== null && fwId !== undefined) ? (fwId & 0x7F) : SYSEX_V2_FW_ID;
    v2[SYSEX_V2_LEN - 1] = SYSEX_END;

    for (const [paramKey, v2Off, v3Off, size, rule] of V2_V3_MAP) {
        const rawVal = readBytes(v3Bytes, v3Off, size);
        let val;
        if (paramKey === 'FILTER_CHARACTER') {
            val = 2; // v2.x Filter Character: 0=soft, 1=mild, 2=hard, 3=mean
        } else if (paramKey === 'OSC2_ALGO' || paramKey === 'OSC3_ALGO') {
            val = clamp(rawVal, 0, 19);
        } else if (paramKey === 'DLY_TYPE') {
            val = rawVal > 4 ? 0 : rawVal;
        } else if (paramKey === 'ARP_TYPE') {
            val = rawVal > 6 ? 0 : rawVal;
        } else {
            val = remapV2V3EnumValue(rule, rawVal, false);
        }
        writeBytes(v2, v2Off, size, val);
    }

    return v2;
}

const V3_INCOMPAT_CHECKS = [
    {
        reason: 'Chorder and Scaler Engine',
        keys: ['KBD_MIDI_INPUT', 'KBD_KEY', 'KBD_CHORD_EXPAND', 'KBD_OCTAVE', 'KBD_SCALE', ...Array.from({ length: 7 }, (_, i) => `CHORD_TYPE${i + 1}`)]
    },
    {
        reason: 'Mod Matrix Slots 11–12',
        keys: ['MTX11_SRC', 'MTX11_DST', 'MTX11_AMT', 'MTX12_SRC', 'MTX12_DST', 'MTX12_AMT']
    },
    {
        reason: 'Arp Modulation Sequencer',
        keys: ['ARP_STEPSEQ_DEST', 'ARP_STEPSEQ_POLARITY', ...Array.from({ length: 16 }, (_, i) => `ARP_PTN_STEP_MOD${String(i + 1).padStart(2, '0')}`)]
    },
    {
        reason: 'Filter Character',
        keys: ['FILTER_CHARACTER']
    }
];

const V3_INCOMPAT_ENUM_CHECKS = [
    {
        reason: 'Release Velocity / MPE Slide / Arp* Mod Sources',
        keys: ALL_MOD_SOURCE_KEYS,
        indices: V3_ONLY_SOURCE_INDICES
    },
    {
        reason: 'Shapes / Sustain Mod Destinations',
        keys: Array.from({ length: 10 }, (_, i) => `MTX${i + 1}_DST`),
        indices: V3_ONLY_DEST_INDICES
    },
    {
        reason: 'Matrix 11–12 Knob/Encoder Assignments',
        keys: ['LAY_POT1_ASSIGN', 'LAY_POT2_ASSIGN', 'LAY_POT3_ASSIGN', 'LAY_ENC1_ASSIGN', 'LAY_ENC2_ASSIGN', 'LAY_ENC3_ASSIGN', 'LAY_ENC4_ASSIGN'],
        indices: V3_ONLY_ASSIGN_INDICES
    },
    {
        reason: 'Expanded Wavetables (WT09–WT48)',
        keys: ['OSC2_ALGO', 'OSC3_ALGO'],
        indices: V3_1_ONLY_OSC23_ALGO_INDICES
    },
    {
        reason: 'Ping-Pong Delay (pp1 / pp2)',
        keys: ['DLY_TYPE'],
        indices: V3_1_ONLY_DELAY_TYPES
    },
    {
        reason: 'Mod Only Arpeggiator Style',
        keys: ['ARP_TYPE'],
        indices: V3_1_ONLY_ARP_TYPES
    }
];

const V3_1_INCOMPAT_ENUM_CHECKS = [
    {
        reason: 'Release Velocity / MPE Slide Mod Sources',
        keys: ALL_MOD_SOURCE_KEYS,
        indices: V3_1_ONLY_SOURCE_INDICES
    },
    {
        reason: 'Expanded Wavetables (WT09–WT48)',
        keys: ['OSC2_ALGO', 'OSC3_ALGO'],
        indices: V3_1_ONLY_OSC23_ALGO_INDICES
    },
    {
        reason: 'Ping-Pong Delay (pp1 / pp2)',
        keys: ['DLY_TYPE'],
        indices: V3_1_ONLY_DELAY_TYPES
    },
    {
        reason: 'Mod Only Arpeggiator Style',
        keys: ['ARP_TYPE'],
        indices: V3_1_ONLY_ARP_TYPES
    }
];

/**
 * Detects non-default v3.1-only features in a program that cannot be represented in firmware v3.0.
 * @param {MM2Program|Uint8Array} programOrBytes
 * @returns {{ hasIncompatibilities: boolean, reasons: string[] }}
 */
function detectV31Incompatibilities(programOrBytes) {
    const prog = programOrBytes instanceof MM2Program
        ? programOrBytes
        : new MM2Program(programOrBytes);
    const reasons = [];

    for (const check of V3_1_INCOMPAT_ENUM_CHECKS) {
        if (check.keys.some(k => check.indices.has(prog.getValue(k)))) {
            reasons.push(check.reason);
        }
    }

    return { hasIncompatibilities: reasons.length > 0, reasons };
}

/**
 * Detects non-default v3-only features in a program that cannot be represented in firmware v2.x.
 * @param {MM2Program|Uint8Array} programOrBytes
 * @returns {{ hasIncompatibilities: boolean, reasons: string[] }}
 */
function detectV3Incompatibilities(programOrBytes) {
    const prog = programOrBytes instanceof MM2Program
        ? programOrBytes
        : new MM2Program(programOrBytes);
    const reasons = [];

    for (const check of V3_INCOMPAT_CHECKS) {
        const hasNonDefault = check.keys.some(k => {
            const def = PARAM_MAP.get(k);
            const defaultVal = def && def.default !== undefined ? def.default : 0;
            return prog.getValue(k) !== defaultVal;
        });
        if (hasNonDefault) reasons.push(check.reason);
    }

    for (const check of V3_INCOMPAT_ENUM_CHECKS) {
        if (check.keys.some(k => check.indices.has(prog.getValue(k)))) {
            reasons.push(check.reason);
        }
    }

    return { hasIncompatibilities: reasons.length > 0, reasons };
}

function _normalizeValidatedProgram(bytes, version) {
    if (version === 3) {
        const fwId = bytes[OFFSET_FW];
        if (fwId === SYSEX_V3_0_FW_ID || fwId === SYSEX_V3_PRERELEASE_FW_ID) {
            return convertV30toV31(bytes);
        }
        return new Uint8Array(bytes);
    }
    if (version === 2) return convertV2toV3(bytes);
    return null;
}

/**
 * Normalizes any program buffer (v2 or v3) to v3 Uint8Array
 */
function normalizeProgram(bytes) {
    return _normalizeValidatedProgram(bytes, validateSysEx(bytes));
}

/**
 * Compares two MM2Program instances or raw SysEx buffers for identical patch content
 * (name, category, and all sound parameters, ignoring header/command/firmware bytes).
 */
function programsMatch(progA, progB) {
    const rawA = progA instanceof MM2Program ? progA._data : (progA && progA.rawData ? progA.rawData : progA);
    const rawB = progB instanceof MM2Program ? progB._data : (progB && progB.rawData ? progB.rawData : progB);
    const normA = rawA ? normalizeProgram(rawA) : null;
    const normB = rawB ? normalizeProgram(rawB) : null;
    if (!normA || !normB) return false;
    for (let i = OFFSET_NAME; i < SYSEX_V3_LEN - 1; i++) {
        if (normA[i] !== normB[i]) return false;
    }
    return true;
}

/**
 * Extracts all valid MM2 SysEx messages with source firmware metadata from an arbitrary byte array
 * @returns {Array<{ bytes: Uint8Array, version: number, fwId: number }>}
 */
function extractSysExMessagesWithMeta(rawBytes) {
    const messages = [];
    let startIdx = -1;
    for (let i = 0; i < rawBytes.length; i++) {
        if (rawBytes[i] === SYSEX_START) {
            startIdx = i;
        } else if (rawBytes[i] === SYSEX_END && startIdx >= 0) {
            const msg = rawBytes.subarray(startIdx, i + 1);
            const version = validateSysEx(msg);
            if (version > 0) {
                messages.push({
                    bytes: _normalizeValidatedProgram(msg, version),
                    version,
                    fwId: msg[OFFSET_FW]
                });
            }
            startIdx = -1;
        }
    }
    return messages;
}

/**
 * Extracts all valid MM2 SysEx messages from an arbitrary byte array (e.g. .syx file containing a full bank)
 */
function extractSysExMessages(rawBytes) {
    return extractSysExMessagesWithMeta(rawBytes).map(m => m.bytes);
}

const SHARED_TEXT_DECODER = new TextDecoder();
const SHARED_TEXT_ENCODER = new TextEncoder();
let INIT_SOUND_FINGERPRINT = null;

/**
 * Represents a single MicroMonsta 2 sound program (Firmware v3, 216 bytes)
 */
class MM2Program {
    /**
     * @param {Uint8Array|MM2Program|null} sourceData Optional raw SysEx bytes or program to initialize from
     */
    constructor(sourceData = null) {
        this._data = new Uint8Array(SYSEX_V3_LEN);
        if (sourceData) {
            const norm = normalizeProgram(sourceData);
            if (norm) {
                this._data.set(norm);
            } else {
                this._data.set(INIT_PROGRAM_BYTES);
            }
        } else {
            this._data.set(INIT_PROGRAM_BYTES);
        }
        this._selected = false;
        this._soundFingerprint = null;
    }

    get rawData() {
        return this._data;
    }

    set rawData(bytes) {
        const norm = normalizeProgram(bytes);
        if (!norm) throw new Error('Invalid MicroMonsta 2 SysEx program data');
        this._data.set(norm);
        this._soundFingerprint = null;
    }

    get name() {
        const slice = this._data.subarray(OFFSET_NAME, OFFSET_NAME + 8);
        return SHARED_TEXT_DECODER.decode(slice).trimEnd();
    }

    set name(str) {
        const clean = (str || '').padEnd(8, ' ').slice(0, 8);
        const encoded = SHARED_TEXT_ENCODER.encode(clean);
        this._data.set(encoded, OFFSET_NAME);
    }

    get category() {
        return this._data[OFFSET_CAT];
    }

    set category(catIndex) {
        this._data[OFFSET_CAT] = clamp(catIndex, 0, 15);
        this._soundFingerprint = null;
    }

    get selected() {
        return this._selected;
    }

    set selected(val) {
        this._selected = !!val;
    }

    /**
     * Reads a parameter value from the program buffer.
     * @param {string} key Parameter key defined in PARAM_MAP
     * @returns {number}
     */
    getValue(key) {
        const def = PARAM_MAP.get(key);
        if (!def) throw new Error(`Unknown parameter key: "${key}"`);
        return readBytes(this._data, def.sysEx, def.long ? 2 : 1);
    }

    /**
     * Clamps and writes a parameter value to the program buffer.
     * @param {string} key Parameter key defined in PARAM_MAP
     * @param {number} value Raw parameter value
     */
    setValue(key, value) {
        const def = PARAM_MAP.get(key);
        if (!def) throw new Error(`Unknown parameter key: "${key}"`);
        let min = def.min ?? 0;
        let max = def.max ?? (def.values ? def.values.length - 1 : 127);
        if (max < min) [min, max] = [max, min];
        const clamped = clamp(Math.round(value), min, max);

        writeBytes(this._data, def.sysEx, def.long ? 2 : 1, clamped);
        this._soundFingerprint = null;
    }

    /**
     * Serializes program to 216-byte (v3.1 / v3.0) or 176-byte (v2) SysEx Uint8Array ready for transmission or export.
     * @param {number} targetLayer 0 for Layer A, 1 for Layer B, -1/default for Active Layer
     * @param {number|string} targetVersion 'v3.1' (default) | 3, 'v3.0', or 'v2' | 2
     * @param {number|null} fwId Optional firmware ID byte override for v2.x or v3.0 SysEx
     */
    toSysEx(targetLayer = -1, targetVersion = 'v3.1', fwId = null) {
        const out = new Uint8Array(this._data);
        for (let i = 0; i < SYSEX_HEADER.length; i++) {
            out[i] = SYSEX_HEADER[i];
        }
        out[OFFSET_CMD] = targetLayer === 0 ? CMD_LOAD_A : (targetLayer === 1 ? CMD_LOAD_B : CMD_LOAD_ACTIVE);
        out[OFFSET_FW] = SYSEX_V3_1_FW_ID;
        out[SYSEX_V3_LEN - 1] = SYSEX_END;
        if (targetVersion === 2 || targetVersion === 'v2') {
            return convertV3toV2(out, fwId ?? SYSEX_V2_FW_ID);
        }
        if (targetVersion === 'v3.0') {
            return convertV31toV30(out, fwId ?? SYSEX_V3_0_FW_ID);
        }
        return out;
    }

    /**
     * Deep copy of this program
     */
    clone() {
        const copy = new MM2Program(this._data);
        copy.selected = this._selected;
        return copy;
    }

    /**
     * Computes a deterministic hexadecimal fingerprint of the sound parameters (bytes 16 to 214).
     * Two patches with identical sound parameter fingerprints will sound identical regardless of name.
     */
    computeSoundFingerprint() {
        if (this._soundFingerprint !== null) {
            return this._soundFingerprint;
        }
        const soundBytes = this._data.subarray(OFFSET_CAT, SYSEX_V3_LEN - 1);
        let hex = '';
        for (let i = 0; i < soundBytes.length; i++) {
            hex += soundBytes[i].toString(16).padStart(2, '0');
        }
        this._soundFingerprint = hex;
        return hex;
    }

    /**
     * Full signature including name, category, and parameters
     */
    computeFullSignature() {
        return `${this.name}__${this.category}__${this.computeSoundFingerprint()}`;
    }

    /**
     * Checks if this program is an INIT/default program
     */
    isInit() {
        if (INIT_SOUND_FINGERPRINT === null) {
            INIT_SOUND_FINGERPRINT = new MM2Program(INIT_PROGRAM_BYTES).computeSoundFingerprint();
        }
        return this.computeSoundFingerprint() === INIT_SOUND_FINGERPRINT;
    }
}

/**
 * Represents a Bank of MicroMonsta 2 programs with librarian tools:
 * - Drag-and-drop reordering
 * - Program swapping
 * - Duplicate detection & alerting
 * - Duplicate removal
 * - Bank condensation
 */
class MM2Bank {
    /**
     * @param {string} name Display name of the bank
     * @param {number} index Zero-based bank index
     */
    constructor(name = 'Bank 1', index = 0) {
        this.name = name;
        this.index = index;
        this.programs = [];
    }

    /**
     * Deduplicates, validates, and sorts an array of program indices within [0, length).
     * @param {number[]} indices Candidate indices
     * @param {number} length Upper bound (exclusive)
     * @returns {number[]}
     */
    static _normalizeIndexList(indices, length) {
        if (!Array.isArray(indices) || indices.length === 0) return [];
        return [...new Set(indices)]
            .filter(i => Number.isInteger(i) && i >= 0 && i < length)
            .sort((a, b) => a - b);
    }

    /**
     * Computes the comparison key used for duplicate detection.
     * @param {MM2Program} program
     * @param {boolean} soundOnly If true, ignores name and category
     * @returns {string}
     */
    static _getFingerprintKey(program, soundOnly = true) {
        return soundOnly ? program.computeSoundFingerprint() : program.computeFullSignature();
    }

    /** Number of programs currently stored in the bank. */
    get length() {
        return this.programs.length;
    }

    /** Removes all programs from the bank. */
    clear() {
        this.programs = [];
    }

    /**
     * Appends a program (or raw SysEx data) to the bank and returns its index.
     * @param {MM2Program|Uint8Array} program
     * @returns {number}
     */
    addProgram(program) {
        if (!(program instanceof MM2Program)) {
            program = new MM2Program(program);
        }
        this.programs.push(program);
        return this.programs.length - 1;
    }

    /**
     * Returns the program at the given index, or null if out of bounds.
     * @param {number} index
     * @returns {MM2Program|null}
     */
    getProgram(index) {
        return this.programs[index] || null;
    }

    /**
     * Replaces the program at the given index if within bounds.
     * @param {number} index
     * @param {MM2Program|Uint8Array} program
     */
    setProgram(index, program) {
        if (index >= 0 && index < this.programs.length) {
            this.programs[index] = program instanceof MM2Program ? program : new MM2Program(program);
        }
    }

    /**
     * Removes and returns the program at the given index, or null if out of bounds.
     * @param {number} index
     * @returns {MM2Program|null}
     */
    removeProgram(index) {
        if (index >= 0 && index < this.programs.length) {
            return this.programs.splice(index, 1)[0];
        }
        return null;
    }

    /**
     * Swaps two programs in the bank
     */
    swapPrograms(indexA, indexB) {
        if (
            indexA >= 0 && indexA < this.programs.length &&
            indexB >= 0 && indexB < this.programs.length
        ) {
            const temp = this.programs[indexA];
            this.programs[indexA] = this.programs[indexB];
            this.programs[indexB] = temp;
            return true;
        }
        return false;
    }

    /**
     * Moves a program from one position to another (reordering)
     */
    moveProgram(fromIndex, toIndex) {
        if (
            fromIndex >= 0 && fromIndex < this.programs.length &&
            toIndex >= 0 && toIndex < this.programs.length
        ) {
            const [item] = this.programs.splice(fromIndex, 1);
            this.programs.splice(toIndex, 0, item);
            return true;
        }
        return false;
    }

    /**
     * Moves a group of programs (by indices) consecutively to targetIndex,
     * pushing other programs down.
     */
    moveProgramsGroup(fromIndices, toIndex) {
        if (toIndex < 0 || toIndex >= this.programs.length) return false;
        const sorted = MM2Bank._normalizeIndexList(fromIndices, this.programs.length);
        if (sorted.length === 0) return false;
        if (sorted.length === 1) {
            return this.moveProgram(sorted[0], toIndex);
        }

        const selectedSet = new Set(sorted);
        const moved = sorted.map(i => this.programs[i]);
        const remaining = this.programs.filter((_, i) => !selectedSet.has(i));

        let insertAt;
        if (toIndex > sorted[sorted.length - 1]) {
            insertAt = Math.min(toIndex - sorted.length + 1, remaining.length);
        } else {
            const beforeCount = sorted.filter(i => i < toIndex).length;
            insertAt = Math.max(0, Math.min(toIndex - beforeCount, remaining.length));
        }

        remaining.splice(insertAt, 0, ...moved);
        this.programs = remaining;
        return true;
    }

    /**
     * Sorts programs alphabetically by name.
     * @param {boolean} ascending
     */
    sortByName(ascending = true) {
        this.programs.sort((a, b) => {
            const cmp = a.name.localeCompare(b.name);
            return ascending ? cmp : -cmp;
        });
    }

    /**
     * Sorts programs by category index, then alphabetically by name.
     * @param {boolean} ascending
     */
    sortByCategory(ascending = true) {
        this.programs.sort((a, b) => {
            const catDiff = a.category - b.category;
            if (catDiff !== 0) return ascending ? catDiff : -catDiff;
            return a.name.localeCompare(b.name);
        });
    }

    /**
     * Scans the bank for duplicate patches.
     * Returns:
     * {
     *   duplicatesFound: number,
     *   duplicateIndices: Set<number>, // Indices of items that are redundant duplicates
     *   groups: Array<{ key: string, entries: Array<{ index: number, program: MM2Program }> }>
     * }
     */
    detectDuplicates(soundOnly = true) {
        const groupMap = new Map();
        const duplicateIndices = new Set();
        let totalDuplicates = 0;

        for (let i = 0; i < this.programs.length; i++) {
            const p = this.programs[i];
            const key = MM2Bank._getFingerprintKey(p, soundOnly);
            if (!groupMap.has(key)) {
                groupMap.set(key, [{ index: i, program: p }]);
            } else {
                const grp = groupMap.get(key);
                grp.push({ index: i, program: p });
                duplicateIndices.add(i);
                totalDuplicates++;
            }
        }

        const groups = [];
        for (const [key, list] of groupMap.entries()) {
            if (list.length > 1) {
                groups.push({ key, entries: list });
            }
        }

        return {
            duplicatesFound: totalDuplicates,
            duplicateIndices,
            groups
        };
    }

    /**
     * Removes duplicate patches.
     * @param {boolean} soundOnly If true, treats patches with identical sound parameters as duplicates
     * @returns {number} count of removed duplicates
     */
    removeDuplicates(soundOnly = true) {
        const { duplicateIndices } = this.detectDuplicates(soundOnly);
        if (duplicateIndices.size === 0) return 0;
        this.programs = this.programs.filter((_, i) => !duplicateIndices.has(i));
        return duplicateIndices.size;
    }

    /**
     * Condenses the bank by removing duplicate patches and (optionally) INIT patches,
     * consolidating remaining patches into a contiguous bank.
     * @param {Object} options { removeDuplicates: true, removeInits: false }
     */
    condenseBank(options = { removeDuplicates: true, removeInits: false }) {
        let removedDuplicates = 0;
        if (options.removeDuplicates) {
            removedDuplicates = this.removeDuplicates(true);
        }
        let removedInits = 0;
        if (options.removeInits) {
            const nonInit = this.programs.filter(p => !p.isInit());
            removedInits = this.programs.length - nonInit.length;
            this.programs = nonInit;
        }
        return {
            removedDuplicates,
            removedInits,
            finalCount: this.programs.length
        };
    }

    /**
     * Serializes all programs into a single concatenated SysEx Uint8Array
     * @param {number|string} targetVersion 'v3.1' (default) | 3, 'v3.0', or 'v2' | 2
     * @param {number|null} fwId firmware ID byte override for v2.x or v3.0 SysEx
     */
    toBankSysEx(targetVersion = 'v3.1', fwId = null) {
        const isV2 = targetVersion === 2 || targetVersion === 'v2';
        const progLen = isV2 ? SYSEX_V2_LEN : SYSEX_V3_LEN;
        const total = this.programs.length * progLen;
        const out = new Uint8Array(total);
        for (let i = 0; i < this.programs.length; i++) {
            out.set(this.programs[i].toSysEx(-1, targetVersion, fwId), i * progLen);
        }
        return out;
    }

    /**
     * Populates bank from raw .syx byte buffer (single or multi-patch)
     * Returns count of imported patches
     */
    loadFromSysEx(buffer) {
        const msgs = extractSysExMessages(buffer);
        let count = 0;
        for (const msg of msgs) {
            this.addProgram(new MM2Program(msg));
            count++;
        }
        return count;
    }
}
