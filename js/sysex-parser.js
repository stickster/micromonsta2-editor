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
    if (expectedLen !== null && expectedLen !== undefined && bytes.length !== expectedLen) return false;
    if (bytes.length < 8) return false;
    for (let i = 0; i < SYSEX_HEADER.length; i++) {
        if (bytes[i] !== SYSEX_HEADER[i]) return false;
    }
    if (expectedCmd !== null && expectedCmd !== undefined && bytes[OFFSET_CMD] !== expectedCmd) return false;
    if (bytes[bytes.length - 1] !== SYSEX_END) return false;
    for (let i = 1; i < bytes.length - 1; i++) {
        if (bytes[i] > 127) return false;
    }
    return true;
}

const VALID_V3_PROG_FORMATS = new Set([SYSEX_V3_1_FW_ID, SYSEX_V3_0_FW_ID, SYSEX_V3_PRERELEASE_FW_ID]);
const SYSEX_PROG_PARAM_LEN = 207;

function _subVersionForFormatId(fwId) {
    if (fwId === SYSEX_V3_0_FW_ID || fwId === SYSEX_V3_PRERELEASE_FW_ID) return 'v3.0';
    if (fwId === SYSEX_V3_1_FW_ID) return 'v3.1';
    return null;
}

/**
 * Normalizes a `<formatId> <207 parameter bytes>` slice starting at `fmtOffset` into canonical 216-byte v3.1 bytes.
 */
function _normalizeRawSliceProgram(bytes, fmtOffset, cmdForOutput = CMD_LOAD_ACTIVE) {
    if (fmtOffset + 1 + SYSEX_PROG_PARAM_LEN > bytes.length - 1) return null;
    const formatId = bytes[fmtOffset];
    if (!VALID_V3_PROG_FORMATS.has(formatId)) return null;
    const tmp = new Uint8Array(SYSEX_V3_LEN);
    tmp.set(SYSEX_HEADER, 0);
    tmp[OFFSET_CMD] = cmdForOutput;
    tmp[OFFSET_FW] = formatId;
    tmp.set(bytes.subarray(fmtOffset + 1, fmtOffset + 1 + SYSEX_PROG_PARAM_LEN), OFFSET_NAME);
    tmp[SYSEX_V3_LEN - 1] = SYSEX_END;
    const rawBytes = normalizeProgram(tmp);
    if (!rawBytes) return null;
    return {
        formatId,
        subVersion: _subVersionForFormatId(formatId),
        rawBytes
    };
}

/**
 * Parses a reusable 210-byte P block (`<bank> <program> <fmt> <207 params>`) starting at `pOffset`.
 */
function parsePBlock(bytes, pOffset, cmdForOutput = CMD_LOAD_ACTIVE) {
    if (pOffset + SYSEX_P_BLOCK_LEN > bytes.length - 1) return null;
    const bank = bytes[pOffset];
    const program = bytes[pOffset + 1];
    if (bank > 4 || program > 99) return null;
    const parsedProg = _normalizeRawSliceProgram(bytes, pOffset + 2, cmdForOutput);
    if (!parsedProg) return null;
    return {
        bank,
        program,
        formatId: parsedProg.formatId,
        subVersion: parsedProg.subVersion,
        rawBytes: parsedProg.rawBytes
    };
}

/**
 * Encodes a program into a reusable 210-byte P block (`<bank> <program> 0x31 <207 params>`).
 */
function encodePBlock(progOrBytes, bank = 0, program = 0) {
    const rawSource = progOrBytes instanceof MM2Program ? progOrBytes.rawData : progOrBytes;
    const norm = normalizeProgram(rawSource);
    if (!norm) throw new Error('Invalid MicroMonsta 2 program data');
    const block = new Uint8Array(SYSEX_P_BLOCK_LEN);
    block[0] = clamp(Math.trunc(bank) || 0, 0, 4);
    block[1] = clamp(Math.trunc(program) || 0, 0, 99);
    block[2] = SYSEX_V3_1_FW_ID;
    block.set(norm.subarray(OFFSET_NAME, OFFSET_NAME + SYSEX_PROG_PARAM_LEN), 3);
    return block;
}

/**
 * Builds a complete v3.1 addressed RAM (0x04, 219B) or EEPROM (0x23, 218B) program message.
 */
function encodeAddressedProgramSysEx(progOrBytes, layer = 0, bank = 0, program = 0) {
    const pBlock = encodePBlock(progOrBytes, bank, program);
    const out = new Uint8Array(SYSEX_ADDRESSED_PROG_LEN);
    out.set(SYSEX_HEADER, 0);
    out[OFFSET_CMD] = CMD_LOAD_ADDRESSED;
    out[7] = layer ? 1 : 0;
    out.set(pBlock, 8);
    out[SYSEX_ADDRESSED_PROG_LEN - 1] = SYSEX_END;
    return out;
}

function encodeEepromProgramSysEx(progOrBytes, bank = 0, program = 0) {
    const pBlock = encodePBlock(progOrBytes, bank, program);
    const out = new Uint8Array(SYSEX_EEPROM_PROG_LEN);
    out.set(SYSEX_HEADER, 0);
    out[OFFSET_CMD] = CMD_EEPROM_PROG;
    out.set(pBlock, 7);
    out[SYSEX_EEPROM_PROG_LEN - 1] = SYSEX_END;
    return out;
}

/**
 * Parses a v3.1 addressed RAM program (0x04, 219B) message.
 */
function parseAddressedProgramSysEx(bytes) {
    if (!_hasValidMM2Header(bytes, SYSEX_ADDRESSED_PROG_LEN, CMD_LOAD_ADDRESSED)) return null;
    const layer = bytes[7];
    if (layer > 1) return null;
    const pInfo = parsePBlock(bytes, 8, layer === 0 ? CMD_LOAD_A : CMD_LOAD_B);
    if (!pInfo) return null;
    return { cmd: CMD_LOAD_ADDRESSED, layer, ...pInfo };
}

/**
 * Parses a v3.1 addressed EEPROM program (0x23, 218B) message.
 */
function parseEepromProgramSysEx(bytes) {
    if (!_hasValidMM2Header(bytes, SYSEX_EEPROM_PROG_LEN, CMD_EEPROM_PROG)) return null;
    const pInfo = parsePBlock(bytes, 7, CMD_LOAD_ACTIVE);
    if (!pInfo) return null;
    return { cmd: CMD_EEPROM_PROG, ...pInfo };
}

/**
 * Parses a reusable 430-byte COMBI C block starting at `cOffset`.
 */
function parseCBlock(bytes, cOffset) {
    if (cOffset + SYSEX_C_BLOCK_LEN > bytes.length - 1) return null;
    const combi = bytes[cOffset];
    const formatId = bytes[cOffset + 1];
    if (combi > 99 || formatId !== SYSEX_V3_1_FW_ID) return null;
    const common = {
        combiMode: bytes[cOffset + 2],
        splitNote: bytes[cOffset + 3],
        mixA: bytes[cOffset + 4],
        mixB: bytes[cOffset + 5],
        tempo: readBytes(bytes, cOffset + 6, 2),
        transposeA: bytes[cOffset + 8],
        transposeB: bytes[cOffset + 9],
        pbAssign: bytes[cOffset + 10],
        mwAssign: bytes[cOffset + 11],
        atAssign: bytes[cOffset + 12],
        susAssign: bytes[cOffset + 13]
    };
    const partA = _normalizeRawSliceProgram(bytes, cOffset + 14, CMD_LOAD_A);
    const partB = _normalizeRawSliceProgram(bytes, cOffset + 222, CMD_LOAD_B);
    if (!partA || !partB) return null;
    return { combi, formatId, common, partA, partB };
}

/**
 * Encodes a COMBI object into a reusable 430-byte C block.
 */
function encodeCBlock({ combi = 0, common = {}, partA, partB }) {
    const normA = normalizeProgram(partA instanceof MM2Program ? partA.rawData : partA);
    const normB = normalizeProgram(partB instanceof MM2Program ? partB.rawData : partB);
    if (!normA || !normB) throw new Error('Invalid Program A or B data for COMBI encoding');
    const block = new Uint8Array(SYSEX_C_BLOCK_LEN);
    block[0] = clamp(Math.trunc(combi) || 0, 0, 99);
    block[1] = SYSEX_V3_1_FW_ID;
    block[2] = clamp(Math.trunc(common.combiMode ?? 0), 0, 3);
    block[3] = clamp(Math.trunc(common.splitNote ?? 60), 12, 127);
    block[4] = clamp(Math.trunc(common.mixA ?? 64), 40, 88);
    block[5] = clamp(Math.trunc(common.mixB ?? 64), 40, 88);
    writeBytes(block, 6, 2, clamp(Math.trunc(common.tempo ?? 80), 0, 255));
    block[8] = clamp(Math.trunc(common.transposeA ?? 64), 62, 66);
    block[9] = clamp(Math.trunc(common.transposeB ?? 64), 62, 66);
    block[10] = clamp(Math.trunc(common.pbAssign ?? 0), 0, 2);
    block[11] = clamp(Math.trunc(common.mwAssign ?? 0), 0, 2);
    block[12] = clamp(Math.trunc(common.atAssign ?? 0), 0, 2);
    block[13] = clamp(Math.trunc(common.susAssign ?? 0), 0, 2);
    block[14] = SYSEX_V3_1_FW_ID;
    block.set(normA.subarray(OFFSET_NAME, OFFSET_NAME + SYSEX_PROG_PARAM_LEN), 15);
    block[222] = SYSEX_V3_1_FW_ID;
    block.set(normB.subarray(OFFSET_NAME, OFFSET_NAME + SYSEX_PROG_PARAM_LEN), 223);
    return block;
}

/**
 * Encodes a complete 438-byte COMBI RAM (0x05) or EEPROM (0x24) SysEx message.
 */
function encodeCombiSysEx(combiObj, cmd = CMD_LOAD_COMBI) {
    if (cmd !== CMD_LOAD_COMBI && cmd !== CMD_EEPROM_COMBI) {
        throw new Error(`Unsupported COMBI SysEx command: 0x${cmd.toString(16)}`);
    }
    const cBlock = encodeCBlock(combiObj);
    const out = new Uint8Array(SYSEX_COMBI_LEN);
    out.set(SYSEX_HEADER, 0);
    out[OFFSET_CMD] = cmd;
    out.set(cBlock, 7);
    out[SYSEX_COMBI_LEN - 1] = SYSEX_END;
    return out;
}

/**
 * Parses a 438-byte COMBI SysEx dump (0x05 RAM or 0x24 EEPROM).
 */
function parseCombiSysEx(bytes) {
    if (!_hasValidMM2Header(bytes, SYSEX_COMBI_LEN, null)) return null;
    const cmd = bytes[OFFSET_CMD];
    if (cmd !== CMD_LOAD_COMBI && cmd !== CMD_EEPROM_COMBI) return null;
    const parsed = parseCBlock(bytes, 7);
    if (!parsed) return null;
    return { cmd, ...parsed };
}

/**
 * Parses a unified v3.1 active RAM reply (0x09) or panel notification (0x19).
 */
function parseActiveRamSysEx(bytes) {
    if (!_hasValidMM2Header(bytes, null, null)) return null;
    const cmd = bytes[OFFSET_CMD];
    if (cmd !== CMD_ACTIVE_RAM && cmd !== CMD_PANEL_NOTIFY) return null;
    const systemMode = bytes[7];
    const isNotification = cmd === CMD_PANEL_NOTIFY;
    if (systemMode === SYSTEM_MODE_MONOTIMBRAL && bytes.length === SYSEX_ACTIVE_MONO_LEN) {
        const partA = parsePBlock(bytes, 8, CMD_LOAD_A);
        return partA ? { cmd, isNotification, systemMode, partA, partB: null, combi: null } : null;
    }
    if (systemMode === SYSTEM_MODE_BITIMBRAL && bytes.length === SYSEX_ACTIVE_BITIMBRAL_LEN) {
        const partA = parsePBlock(bytes, 8, CMD_LOAD_A);
        const partB = parsePBlock(bytes, 218, CMD_LOAD_B);
        return (partA && partB) ? { cmd, isNotification, systemMode, partA, partB, combi: null } : null;
    }
    if (systemMode === SYSTEM_MODE_COMBI && bytes.length === SYSEX_ACTIVE_COMBI_LEN) {
        const combi = parseCBlock(bytes, 8);
        return combi ? { cmd, isNotification, systemMode, partA: combi.partA, partB: combi.partB, combi } : null;
    }
    return null;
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
 * Parses a 44-byte SYSTEM RAM dump reply (0x08).
 * Format: F0 00 21 22 4D 02 08 31 <35 SYSTEM bytes> F7
 */
function parseSystemSysEx(bytes) {
    if (!_hasValidMM2Header(bytes, SYSEX_SYSTEM_LEN, CMD_SYSTEM_DUMP)) return null;
    const formatId = bytes[OFFSET_FW];
    const baseChannel = bytes[9];
    if (baseChannel > 15) return null;
    const out = { formatId };
    if (typeof SYSTEM_PARAMETERS !== 'undefined') {
        for (const def of SYSTEM_PARAMETERS) {
            out[def.field] = clamp(bytes[def.sysEx], def.min, def.max);
        }
    } else {
        out.systemMode = bytes[8];
        out.baseChannel = baseChannel;
        out.midiFeedback = bytes[10];
    }
    return out;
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
 * Remaps legacy v2 enum indices one-way into canonical v3.1 numbering for shifted sources, destinations, and assignments.
 */
function remapV2V3EnumValue(rule, val) {
    if (rule === 'zero') return 0;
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

/**
 * Converts a legacy v3.0 (0x30 / 0x11) program dump one-way to canonical v3.1 (0x31).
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
 * Converts a legacy v2 program dump (176 bytes) one-way to canonical v3.1 (216 bytes).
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
        writeBytes(v3, v3Off, size, remapV2V3EnumValue(rule, rawVal));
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
 * Extracts all valid MM2 program SysEx messages (legacy 0x01..0x03 or v3.1 0x04/0x23)
 * with source firmware and optional hardware address metadata.
 * @returns {Array<{ bytes: Uint8Array, version: number, fwId: number, bank?: number, program?: number }>}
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
            } else {
                const addressed = parseAddressedProgramSysEx(msg) || parseEepromProgramSysEx(msg);
                if (addressed) {
                    messages.push({
                        bytes: addressed.rawBytes,
                        version: 3,
                        fwId: addressed.formatId,
                        bank: addressed.bank,
                        program: addressed.program
                    });
                }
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
        this._hardwareBank = 0;
        this._hardwareProgram = 0;
    }

    get hardwareBank() {
        return this._hardwareBank;
    }

    set hardwareBank(bank) {
        this._hardwareBank = clamp(Math.trunc(bank) || 0, 0, 4);
    }

    get hardwareProgram() {
        return this._hardwareProgram;
    }

    set hardwareProgram(program) {
        this._hardwareProgram = clamp(Math.trunc(program) || 0, 0, 99);
    }

    setHardwareAddress(bank = 0, program = 0) {
        this.hardwareBank = bank;
        this.hardwareProgram = program;
        return this;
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
     * Serializes program to canonical 216-byte v3.1 (0x31) SysEx Uint8Array ready for transmission or export.
     * @param {number} targetLayer 0 for Layer A, 1 for Layer B, -1/default for Active Layer
     */
    toSysEx(targetLayer = -1) {
        const out = new Uint8Array(this._data);
        for (let i = 0; i < SYSEX_HEADER.length; i++) {
            out[i] = SYSEX_HEADER[i];
        }
        out[OFFSET_CMD] = targetLayer === 0 ? CMD_LOAD_A : (targetLayer === 1 ? CMD_LOAD_B : CMD_LOAD_ACTIVE);
        out[OFFSET_FW] = SYSEX_V3_1_FW_ID;
        out[SYSEX_V3_LEN - 1] = SYSEX_END;
        return out;
    }

    /**
     * Serializes program to a 219-byte v3.1 addressed RAM dump (0x04 <layer> P).
     */
    toAddressedSysEx(targetLayer = 0, bank = this._hardwareBank, program = this._hardwareProgram) {
        return encodeAddressedProgramSysEx(this._data, targetLayer, bank, program);
    }

    /**
     * Serializes program to a 218-byte v3.1 EEPROM write dump (0x23 P).
     */
    toEepromSysEx(bank = this._hardwareBank, program = this._hardwareProgram) {
        return encodeEepromProgramSysEx(this._data, bank, program);
    }

    /**
     * Deep copy of this program
     */
    clone() {
        const copy = new MM2Program(this._data);
        copy.selected = this._selected;
        copy.setHardwareAddress(this._hardwareBank, this._hardwareProgram);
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
     * Serializes all programs into a single concatenated canonical v3.1 (216-byte) SysEx Uint8Array.
     */
    toBankSysEx() {
        const total = this.programs.length * SYSEX_V3_LEN;
        const out = new Uint8Array(total);
        for (let i = 0; i < this.programs.length; i++) {
            out.set(this.programs[i].toSysEx(-1), i * SYSEX_V3_LEN);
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
