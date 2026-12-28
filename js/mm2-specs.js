/**
 * MicroMonsta 2 (MM2) Specification and Parameter Definitions
 * Supports Firmware v3.x (216 bytes) and Firmware v2.x (176 bytes)
 */

const SYSEX_HEADER = [0xF0, 0x00, 0x21, 0x22, 0x4D, 0x02];
const SYSEX_START = 0xF0;
const SYSEX_END = 0xF7;
const SYSEX_V3_LEN = 216;
const SYSEX_V2_LEN = 176;
const SYSEX_MAX_RX_LEN = 1024;
const SYSEX_V3_0_FW_ID = 0x30; // '0' = 48 decimal (Firmware v3.0)
const SYSEX_V3_1_FW_ID = 0x31; // '1' = 49 decimal (Firmware v3.1.x)
const SYSEX_V3_PRERELEASE_FW_ID = 0x11; // 17 decimal (pre-release v3)
const SYSEX_V3_FW_ID = SYSEX_V3_1_FW_ID; // Canonical internal format ID
const SYSEX_V2_FW_ID = 0x10; // 16 decimal (v2.7+ SysEx template)

const CMD_LOAD_A = 0x01;
const CMD_LOAD_B = 0x02;
const CMD_LOAD_ACTIVE = 0x03;
const CMD_LOAD_ADDRESSED = 0x04;
const CMD_LOAD_COMBI = 0x05;
const CMD_SYSTEM_DUMP = 0x08;
const CMD_ACTIVE_RAM = 0x09;
const CMD_STATUS = 0x0F;
const CMD_PANEL_NOTIFY = 0x19;
const CMD_EEPROM_PROG = 0x23;
const CMD_EEPROM_COMBI = 0x24;
const CMD_WRITE_WAVETABLE = 0x30;
const CMD_WT_NAMES_REPLY = 0x31;
const CMD_FW_ID_REPLY = 0x3F;
const CMD_QUERY_ADDRESSED = 0x44;
const CMD_QUERY_COMBI = 0x45;
const CMD_QUERY_SYSTEM = 0x48;
const CMD_QUERY_ACTIVE_RAM = 0x49;
const CMD_READ_EEPROM_PROG = 0x63;
const CMD_READ_EEPROM_COMBI = 0x64;
const CMD_QUERY_WT_NAMES = 0x71;
const CMD_QUERY_FW_ID = 0x7F;

const SYSTEM_MODE_MONOTIMBRAL = 0;
const SYSTEM_MODE_BITIMBRAL = 1;
const SYSTEM_MODE_COMBI = 2;

const STATUS_OK = 0x00;
const STATUS_BUSY = 0x01;
const STATUS_INVALID = 0x02;
const STATUS_ERROR = 0x03;
const STATUS_NAMES = {
    [STATUS_OK]: 'OK',
    [STATUS_BUSY]: 'BUSY',
    [STATUS_INVALID]: 'INVALID',
    [STATUS_ERROR]: 'ERROR'
};

// Hardware Fetch Request Commands (Firmware SysEx query)
const SYSEX_FETCH_A = [0xF0, 0x00, 0x21, 0x22, 0x4D, 0x02, 0x41, 0xF7]; // 'A' = 0x41
const SYSEX_FETCH_B = [0xF0, 0x00, 0x21, 0x22, 0x4D, 0x02, 0x42, 0xF7]; // 'B' = 0x42
const SYSEX_QUERY_COMBI = [0xF0, 0x00, 0x21, 0x22, 0x4D, 0x02, CMD_QUERY_COMBI, 0xF7];
const SYSEX_QUERY_SYSTEM = [0xF0, 0x00, 0x21, 0x22, 0x4D, 0x02, CMD_QUERY_SYSTEM, 0xF7];
const SYSEX_QUERY_ACTIVE_RAM = [0xF0, 0x00, 0x21, 0x22, 0x4D, 0x02, CMD_QUERY_ACTIVE_RAM, 0xF7];
const SYSEX_QUERY_FW_ID = [0xF0, 0x00, 0x21, 0x22, 0x4D, 0x02, CMD_QUERY_FW_ID, 0xF7];
const SYSEX_QUERY_WT_NAMES = [0xF0, 0x00, 0x21, 0x22, 0x4D, 0x02, CMD_QUERY_WT_NAMES, 0xF7];

const SYSEX_P_BLOCK_LEN = 210; // bank (1) + program (1) + format (1) + params (207)
const SYSEX_C_BLOCK_LEN = 430; // combi (1) + format (1) + common (12) + fmtA (1) + A (207) + fmtB (1) + B (207)
const SYSEX_ADDRESSED_PROG_LEN = 219; // 7 header + layer + P(210) + F7
const SYSEX_EEPROM_PROG_LEN = 218; // 7 header + P(210) + F7
const SYSEX_COMBI_LEN = 438; // 7 header + C(430) + F7
const SYSEX_ACTIVE_MONO_LEN = 219; // 7 header + mode(0) + P_A(210) + F7
const SYSEX_ACTIVE_BITIMBRAL_LEN = 429; // 7 header + mode(1) + P_A(210) + P_B(210) + F7
const SYSEX_ACTIVE_COMBI_LEN = 439; // 7 header + mode(2) + C(430) + F7
const SYSEX_FW_ID_LEN = 11;
const SYSEX_STATUS_LEN = 9;
const SYSEX_SYSTEM_LEN = 44; // 7 header + format 0x31 + 35 SYSTEM bytes + F7
const SYSEX_WT_NAMES_LEN = 536; // 7 header + 48 * 11 bytes + F7
const SYSEX_WT_RAW_AUDIO_LEN = 32736; // 33 slices across 8 mipmap bands
const SYSEX_WT_RECORD_LEN = 32768; // 32736 audio + 11 name + 21 zero pad
const SYSEX_WT_WRITE_LEN = 65546; // 7 header + slot + format(0x01) + 65536 nibbles + F7
const SYSEX_WT_FORMAT_VER = 0x01;

/** Build a 9-byte v3.1 addressed RAM program read request (0x44 <layer>). */
function buildQueryAddressedProgram(layer = 0) {
    return [...SYSEX_HEADER, CMD_QUERY_ADDRESSED, layer ? 1 : 0, SYSEX_END];
}

/** Build a 10-byte v3.1 EEPROM program read request (0x63 <bank> <program>). */
function buildReadEepromProgram(bank = 0, program = 0) {
    const b = Math.max(0, Math.min(4, Math.trunc(bank) || 0));
    const p = Math.max(0, Math.min(99, Math.trunc(program) || 0));
    return [...SYSEX_HEADER, CMD_READ_EEPROM_PROG, b, p, SYSEX_END];
}

/** Build a 9-byte v3.1 EEPROM COMBI read request (0x64 <combi>). */
function buildReadEepromCombi(combi = 0) {
    const c = Math.max(0, Math.min(99, Math.trunc(combi) || 0));
    return [...SYSEX_HEADER, CMD_READ_EEPROM_COMBI, c, SYSEX_END];
}

// Official MicroMonsta 2 v3.1 factory wavetable names (Manual p. 52, slots WT01..WT48)
const FACTORY_WAVETABLE_NAMES = [
    'Saw Fmt X4', 'Squ Fmt X4', 'ResynthSmp1', 'ResynthSmp2',
    'SpokenWord1', 'SpokenWord2', 'SpokenWord3', 'ResynthSmp3',
    'Vowels', 'Choir', 'Throat', 'Nasal',
    'Reed', 'Brass', 'Bowed', 'Pluck',
    'Odd Even', 'Drawbars', 'Harmon Scan', 'SpectrlTilt',
    'Comb Sweep', 'Twin Peaks', 'Sine Fold', 'Asym Fold',
    'Tri Fold', 'Nested FM', 'Dual FM', 'Tines',
    'Glass', 'Crushed', 'StairCase', 'Fractal',
    'Velvet', 'SpectClouds', 'GrainFormnt', 'DigOrganism',
    'ChebyMotion', 'Logic Circt', 'RingClustrs', 'Vosim',
    'Frozen Fdbk', 'Metal Modes', 'Chip Noise', 'SpectRipple',
    'Air Flute', 'Struck Wood', 'Prep String', 'OctCarousel'
];

function formatOscWavetableLabel(slotIndex, customName = null) {
    const wtNum = String(slotIndex + 1).padStart(2, '0');
    const rawName = (customName !== null && customName !== undefined && String(customName).trim() !== '')
        ? String(customName).trim()
        : (FACTORY_WAVETABLE_NAMES[slotIndex] || '');
    return rawName ? `WT${wtNum} · ${rawName}` : `WT${wtNum}`;
}

const OFFSET_CMD = 6;
const OFFSET_FW = 7;
const OFFSET_NAME = 8;
const OFFSET_CAT = 16;

const {
    LOOKUPS,
    INIT_PROGRAM_BYTES,
    MM2_PARAMETERS,
    V2_V3_MAP,
    V3_NEW_PARAMS
} = (() => {
    const pad2 = (n) => String(n).padStart(2, '0');

    const v2V3Map = [
        ...Array.from({ length: 8 }, (_, i) => [`LAY_NAME_${i + 1}`, 8 + i, 8 + i, 1, "copy"]),
        ["LAY_CATEGORY", 16, 16, 1, "copy"],
        ["LAY_POT1_ASSIGN", 17, 17, 1, "assign"],
        ["LAY_POT2_ASSIGN", 18, 18, 1, "assign"],
        ["LAY_POT3_ASSIGN", 19, 19, 1, "assign"],
        ["LAY_ENC1_ASSIGN", 20, 20, 1, "assign"],
        ["LAY_ENC2_ASSIGN", 21, 21, 1, "assign"],
        ["LAY_ENC3_ASSIGN", 22, 22, 1, "assign"],
        ["LAY_ENC4_ASSIGN", 23, 23, 1, "assign"],
        ["LAY_MASTER_VOLUME", 24, 24, 1, "copy"],
        ["LAY_TEMPO", 25, 25, 2, "copy"],
        ["VCE_DETUNE", 27, 27, 1, "copy"],
        ["VCE_DETUNE_OSC", 28, 28, 1, "copy"],
        ["VCE_PAN_SPREAD", 29, 29, 1, "copy"],
        ["VCE_GLIDE", 30, 30, 1, "copy"],
        ["VCE_PBRANGE_DOWN", 31, 31, 1, "copy"],
        ["VCE_PBRANGE_UP", 32, 32, 1, "copy"],
        ["ENV1_VCA_VEL_SENS", 33, 33, 1, "copy"],
        ["ENV2_FLT_VEL_SENS", 34, 34, 1, "copy"],
        ["OSC1_ALGO", 35, 35, 1, "copy"],
        ["OSC1_SHAPE", 36, 36, 1, "copy"],
        ["OSC1_TUNE", 37, 37, 1, "copy"],
        ["OSC1_FINETUNE", 38, 38, 1, "copy"],
        ["OSC2_ALGO", 39, 39, 1, "copy"],
        ["OSC2_SHAPE", 40, 40, 1, "copy"],
        ["OSC2_TUNE", 41, 41, 1, "copy"],
        ["OSC2_FINETUNE", 42, 42, 1, "copy"],
        ["OSC3_ALGO", 43, 43, 1, "copy"],
        ["OSC3_SHAPE", 44, 44, 1, "copy"],
        ["OSC3_TUNE", 45, 45, 1, "copy"],
        ["OSC3_FINETUNE", 46, 46, 1, "copy"],
        ["MIX_OSC1", 47, 47, 1, "copy"],
        ["MIX_OSC2", 48, 48, 1, "copy"],
        ["MIX_OSC3", 49, 49, 1, "copy"],
        ["MIX_NOISE", 50, 50, 1, "copy"],
        ["FILTER_FREQ", 51, 51, 2, "copy"],
        ["FILTER_RESO", 53, 53, 1, "copy"],
        ["FILTER_ENV2", 54, 54, 2, "copy"],
        ["FILTER_TRACKING", 56, 56, 1, "copy"],
        ["FILTER_FM", 57, 57, 1, "copy"],
        ["DRIVE_VOICE", 58, 60, 1, "copy"],
        ["ENV1_ATK", 59, 61, 1, "copy"],
        ["ENV1_DCY", 60, 62, 1, "copy"],
        ["ENV1_SUS", 61, 63, 1, "copy"],
        ["ENV1_REL", 62, 64, 1, "copy"],
        ["ENV2_ATK", 63, 65, 1, "copy"],
        ["ENV2_DCY", 64, 66, 1, "copy"],
        ["ENV2_SUS", 65, 67, 1, "copy"],
        ["ENV2_REL", 66, 68, 1, "copy"],
        ["ENV3_ATK", 67, 69, 1, "copy"],
        ["ENV3_DCY", 68, 70, 1, "copy"],
        ["ENV3_SUS", 69, 71, 1, "copy"],
        ["ENV3_REL", 70, 72, 1, "copy"],
        ["LFO1_WAVE", 71, 73, 1, "copy"],
        ["LFO1_SPEED", 72, 75, 2, "copy"],
        ["LFO1_MODE", 74, 74, 1, "copy"],
        ["LFO2_WAVE", 75, 77, 1, "copy"],
        ["LFO2_SPEED", 76, 79, 2, "copy"],
        ["LFO2_MODE", 78, 78, 1, "copy"],
        ["LFO3_WAVE", 79, 81, 1, "copy"],
        ["LFO3_SPEED", 80, 83, 2, "copy"],
        ["LFO3_MODE", 82, 82, 1, "copy"],
        ...Array.from({ length: 10 }, (_, i) => [
            [`MTX${i + 1}_SRC`, 83 + i * 4, 85 + i * 2, 1, "source"],
            [`MTX${i + 1}_DST`, 84 + i * 4, 86 + i * 2, 1, "destination"],
            [`MTX${i + 1}_AMT`, 85 + i * 4, 109 + i * 2, 2, "copy"]
        ]).flat(),
        ["LAG_SRC1", 123, 137, 1, "source"],
        ["LAG_AMT1", 124, 138, 1, "copy"],
        ["MULT_A1", 125, 133, 1, "source"],
        ["MULT_B1", 126, 134, 1, "source"],
        ["MULT_A2", 127, 135, 1, "source"],
        ["MULT_B2", 128, 136, 1, "source"],
        ["MORPH_KNOB", 129, 139, 1, "copy"],
        ["IFX_EQ", 130, 145, 2, "copy"],
        ["DLY_PARAM1", 132, 147, 2, "copy"],
        ["DLY_PARAM2", 134, 140, 1, "copy"],
        ["DLY_PARAM3", 135, 141, 1, "copy"],
        ["REV_PARAM1", 136, 142, 1, "copy"],
        ["REV_PARAM2", 137, 143, 1, "copy"],
        ["REV_PARAM3", 138, 144, 1, "copy"],
        ["ARP_TYPE", 139, 149, 1, "copy"],
        ["ARP_GATE", 140, 153, 1, "copy"],
        ["ARP_SPEED", 141, 150, 1, "copy"],
        ["VCE_MODE", 142, 154, 1, "copy"],
        ["VCE_UNISON", 143, 155, 1, "copy"],
        ["PAN_MODE", 144, 156, 1, "copy"],
        ["ENV1_RESET", 145, 157, 1, "copy"],
        ["ENV2_RESET", 146, 158, 1, "copy"],
        ["ENV3_RESET", 147, 159, 1, "copy"],
        ["PLACEHOLDER3", 148, 160, 1, "zero"],
        ["OSC_PHASE_RESET", 149, 161, 1, "copy"],
        ["FILTER_ALGO", 150, 162, 1, "copy"],
        ["FILTER_CHARACTER", 151, 163, 1, "zero"],
        ["IFX_CHORUS", 152, 164, 1, "copy"],
        ["DLY_TYPE", 153, 165, 1, "copy"],
        ["PLACEHOLDER4", 154, 166, 1, "zero"],
        ["ARP_OFF_ON", 155, 167, 1, "copy"],
        ["ARP_LATCH", 156, 168, 1, "copy"],
        ["ARP_OCTAVE", 157, 169, 1, "copy"],
        ["ARP_PTN_LENGTH", 158, 170, 1, "copy"],
        ...Array.from({ length: 16 }, (_, i) => [`ARP_PTN_STEP${pad2(i + 1)}`, 159 + i, 171 + i, 1, "copy"])
    ];

    const v3NewParams = [
        ["PLACEHOLDER1", 58, 1, 0],
        ["PLACEHOLDER2", 59, 1, 0],
        ["MTX11_SRC", 105, 1, 0],
        ["MTX11_DST", 106, 1, 0],
        ["MTX12_SRC", 107, 1, 0],
        ["MTX12_DST", 108, 1, 0],
        ["MTX11_AMT", 129, 2, 128],
        ["MTX12_AMT", 131, 2, 128],
        ["ARP_STEPSEQ_DEST", 151, 1, 0],
        ["ARP_STEPSEQ_POLARITY", 152, 1, 1],
        ...Array.from({ length: 16 }, (_, i) => [`ARP_PTN_STEP_MOD${pad2(i + 1)}`, 187 + i, 1, 1]),
        ["KBD_MIDI_INPUT", 203, 1, 0],
        ["KBD_KEY", 204, 1, 0],
        ["KBD_CHORD_EXPAND", 205, 1, 0],
        ["KBD_OCTAVE", 206, 1, 64],
        ["KBD_SCALE", 207, 1, 0],
        ...Array.from({ length: 7 }, (_, i) => [`CHORD_TYPE${i + 1}`, 208 + i, 1, 0])
    ];

    const initProgramBytes = new Uint8Array([
        // 0x00..0x07: SysEx header (F0 00 21 22 4D 02), cmd (03), fw (49='1' v3.1)
        240, 0, 33, 34, 77, 2, 3, 49,
        // 0x08..0x10: Patch name ('INIT    ') + category (13=User1)
        73, 78, 73, 84, 32, 32, 32, 32, 13,
        // 0x11..0x1A: Pot/Enc assigns (17..23), master vol (24), tempo (25..26)
        0, 0, 0, 0, 0, 0, 0, 67, 0, 80,
        // 0x1B..0x22: Voice detune/pan/glide/pb/vel sens
        24, 24, 24, 0, 62, 2, 0, 0,
        // 0x23..0x2E: Oscillators 1..3 (algo, shape, tune, finetune)
        6, 0, 64, 64, 6, 0, 64, 59, 10, 0, 52, 64,
        // 0x2F..0x32: Mixer (Osc 1..3, Noise)
        127, 0, 0, 0,
        // 0x33..0x3C: Filter (freq, reso, env2, tracking, fm, drive)
        1, 127, 0, 1, 0, 0, 0, 0, 0, 0,
        // 0x3D..0x48: Envelopes 1..3 (ATK, DCY, SUS, REL)
        0, 0, 127, 0, 42, 64, 32, 32, 42, 64, 32, 32,
        // 0x49..0x54: LFOs 1..3 (wave, mode, speed)
        0, 3, 0, 64, 0, 0, 0, 48, 0, 0, 0, 48,
        // 0x55..0x6C: Mod Matrix 1..12 (SRC, DST) — canonical v3.1 source index 23 = LFO1*Wheel
        23, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
        // 0x6D..0x84: Mod Matrix 1..12 (AMT)
        1, 8, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0,
        // 0x85..0x9B: Mult, Lag, Morph, FX, Arp
        0, 0, 0, 0, 0, 0, 0, 48, 0, 42, 42, 0, 1, 0, 0, 84, 0, 7, 0, 1, 64, 0, 0,
        // 0x9C..0xAA: Voice, Pan, Env/Osc resets, Filter algo/char, Chorus, Delay, Arp
        0, 0, 0, 0, 0, 0, 3, 0, 0, 3, 0, 0, 0, 0, 15,
        // 0xAB..0xBA: Arp Pattern Steps 1..16
        0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
        // 0xBB..0xCA: Arp Pattern Mod Steps 1..16
        1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1,
        // 0xCB..0xD6: Scaler & Chorder (KBD_*, CHORD_TYPE1..7)
        0, 0, 0, 64, 0, 0, 0, 0, 0, 0, 0, 0,
        // 0xD7: SysEx end (F7)
        247
    ]);

    const categories = [
        "Bass", "Lead", "Pad", "Keys", "Organ", "Strings", "Brass", "Percussion", "Drone", "Noise", "SFX", "Arp", "Misc", "User1", "User2", "User3"
    ];
    const range128 = Array.from({ length: 128 }, (_, i) => i.toString());
    const offOn = ["Off", "On"];
    const assignTargets = [
        "SYSTEM", "Mod Knob", "Tempo", "Volume", "Pan", "Glide",
        "Shape 1", "Tune 1", "Shape 2", "Tune 2", "Shape 3", "Tune 3",
        "Mix 1", "Mix 2", "Mix 3", "Noise", "Cutoff", "Resonance",
        "Filter Env", "Filter FM", "Drive", "Attack 1", "Decay 1", "Sustain 1",
        "Release 1", "Attack 2", "Decay 2", "Sustain 2", "Release 2", "Attack 3",
        "Decay 3", "Sustain 3", "Release 3", "LFO 1 Speed", "LFO 2 Speed", "LFO 3 Speed",
        "Matrix 1", "Matrix 2", "Matrix 3", "Matrix 4", "Matrix 5", "Matrix 6",
        "Matrix 7", "Matrix 8", "Matrix 9", "Matrix 10", "Matrix 11", "Matrix 12",
        "Lag", "Delay Time", "Delay Feedb", "Delay Send", "Rev Decay", "Rev Mod",
        "Rev Send", "Arp Enable", "Arp Latch", "Arp Gate", "Arp Octaves", "Arp Speed"
    ];
    const osc1Algos = [
        "Sine", "Sine Full", "Sine Half", "Triangle to Pulse",
        "Triangle to Saw", "Triangle to Square", "Sawtooth", "Supersaw 1",
        "Supersaw 2", "Synced Saw", "Square to Pulse", "Synced Square",
        "FM Sine", "FM Triangle", "FM Sawtooth", "FM Square"
    ];
    const osc23Algos = [
        "Sine", "Sine Full", "Sine Half", "Triangle to Pulse",
        "Triangle to Saw", "Triangle to Square", "Sawtooth", "Supersaw 1",
        "Supersaw 2", "Synced Saw", "Square to Pulse", "Synced Square",
        ...Array.from({ length: 48 }, (_, i) => formatOscWavetableLabel(i))
    ];
    const filterTypes = ["Lowpass 1", "Lowpass 2", "Lowpass 3", "Lowpass 4", "Highpass 2", "Bandpass 2", "Notch", "Phaser"];
    const filterCharacters = ["MM2", "Vintage"];
    const driveValues = ["Off", ...range128.slice(1)];
    const chorusTypes = ["Off", "Type 1", "Type 2", "Type 1+2"];
    const delayTypes = ["Clean", "Lowpass 1", "Lowpass 2", "Modulated 1", "Modulated 2", "Ping-Pong 1", "Ping-Pong 2"];
    const delayTimes = [...range128, "1/16", "1/8t", "1/8", "1/4t", "1/8d", "1/4"];
    const lfoWaves = [
        "Sine", "Triangle", "Sawtooth", "Square",
        "S&H Bipolar", "Random Bipolar", "Attack A", "Attack B",
        "Attack C", "Decay A", "Decay B", "Decay C",
        "Attack-Decay A", "Attack-Decay B", "Attack-Decay C", "Square 1 > 0",
        "Square 0 > 1", "S&H Unipolar", "Random Unipolar"
    ];
    const lfoModes = ["Voice", "Once", "Key", "Free"];
    const lfoSpeeds = [
        ...range128,
        "32/1", "24/1", "16/1", "12/1", "8/1", "6/1", "4/1", "3/1",
        "2/1", "3/2", "1/1", "2d", "1t", "1/2", "4d", "2t",
        "1/4", "8d", "4t", "1/8", "16d", "8t", "1/16", "32d",
        "16t", "1/32", "64d", "32t", "1/64", "64t"
    ];
    const modSources = [
        "Off", "Note", "Note+Bend", "Velocity", "Release Velocity", "MPE Slide",
        "Aftertouch", "Mod Wheel", "Mod Knob", "Pitch Bend", "Random 1", "Rnd1*Mod",
        "Random 2", "Rnd2*Knob", "Env1", "Env1*Vel", "Env2", "Env2*Vel",
        "Env3", "Env3*Vel", "LFO1", "LFO1*Vel", "LFO1*Aft", "LFO1*Wheel",
        "LFO1*Knob", "LFO1*Env1", "LFO2", "LFO2*Vel", "LFO2*Aft", "LFO2*Wheel",
        "LFO2*Knob", "LFO2*Env2", "LFO3", "LFO3*Vel", "LFO3*Aft", "LFO3*Wheel",
        "LFO3*Knob", "LFO3*Env3", "Arp", "Arp*Vel", "Arp*Aft", "Arp*Wheel",
        "Arp*Knob", "Lag", "Mult 1", "Mult 2", "Offset"
    ];
    const modDests = [
        "Off", "Pitch", "Tune 1", "Tune 2", "Tune 3", "Shape 1",
        "Shape 2", "Shape 3", "Shapes", "Mix 1", "Mix 2", "Mix 3",
        "Noise", "Cutoff", "Resonance", "Filter FM", "Drive", "Glide",
        "VCA", "Pan", "Attack 1", "Attack 2", "Attack 3", "Attacks",
        "Decay 1", "Decay 2", "Decay 3", "Decays", "Sustain 1", "Sustain 2",
        "Sustain 3", "Sustains", "Release 1", "Release 2", "Release 3", "Releases",
        "LFO 1", "LFO 2", "LFO 3", "LFOs", "Delay Time", "Delay Feedb",
        "Delay Level", "Reverb Level", "Arp Gate"
    ];
    const stepSeqDests = modSources.slice(0, 43);
    const arpTypes = ["Up", "3 Up", "Down", "3 Down", "Up/Down", "Random", "As Played", "Mod Only"];
    const arpSpeeds = ["1/1", "1/2", "1/3", "1/4", "1/6", "1/8", "1/12", "1/16", "1/24", "1/32"];
    const arpStepModes = ["Auto", "Off", "Tie", "< -1", "1st", "2nd", "3rd", "4th", "5th", "6th", "> +1", "Chord"];
    const arpGates = ["Low", "Mid", "High", "Random"];
    const oscPhaseModes = ["Program", "Voice"];
    const stepSeqPolarities = ["Unipolar", "Bipolar"];
    const voiceModes = ["Modern", "Vintage", "Mono", "Legato"];
    const unisonVoices = ["1", "2", "3", "6"];
    const panModes = ["Diffused", "Balanced"];
    const notes = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
    const scales = [
        "Ionian (Major)", "Dorian", "Phrygian", "Lydian",
        "Mixolydian", "Aeolian (Minor)", "Locrian", "Melodic Minor",
        "Dorian b2", "Lydian #5", "Lydian Dominant", "Mixolydian b6",
        "Locrian #2", "Altered", "Harmonic Minor", "Locrian nat6",
        "Ionian #5", "Dorian #4", "Phrygian Dominant", "Lydian #2",
        "Super Locrian"
    ];
    const chords = [
        "Off", "TRIAD 1 3 5", "TRI1I 3 5 1(+1)", "TRI2I 5 1(+1) 3(+1)", "OP153 1 5 3(+1)", "OP315 3(-1) 1 5",
        "OP531 5(-1) 3 1(+1)", "TRI8 1 3 5 1(+1)", "OC158 1 5 1(+1)", "PWR 5(-1) 1 5", "PWR+ 1 5 1(+1) 5(+1)", "OC138 1 3 1(+1)",
        "OCT+3 1(-1) 1 3", "SUS2 1 2 5", "OSUS2 1 5 2(+1)", "SUS4 1 4 5", "OSUS4 1 5 4(+1)", "SUS27 1 2 5 7",
        "SUS79 1 5 7 2(+1)", "SUS47 1 4 5 7", "SUS11 1 5 7 4(+1)", "6TH 1 3 5 6", "6TH1I 3 5 6 1(+1)", "6NO5 1 3 6",
        "OP163 1 6 3(+1)", "6NO3 1 5 6", "SHL69 1 6 2(+1)", "69NO5 1 3 6 2(+1)", "7TH 1 3 5 7", "7TH1I 3 5 7 1(+1)",
        "7TH2I 5 7 1(+1) 3(+1)", "7TH3I 7 1(+1) 3(+1) 5(+1)", "SHL37 1 3 7", "OP317 3(-1) 1 7", "SHL57 1 5 7", "OP157 1 5 7 3(+1)",
        "OP137 1 3 7 5(+1)", "DRP2 1 5 3(+1) 7(+1)", "DRP3 1 7 3(+1) 5(+1)", "OP371 3(-1) 7(-1) 1 5", "A9NO5 1 3 2(+1)", "ADD9 1 3 5 2(+1)",
        "9NO5 1 3 7 2(+1)", "OP9 1 7 2(+1) 3(+1)", "SHL79 1 7 2(+1)", "ADD11 1 3 5 4(+1)", "11SHL 1 3 7 4(+1)", "13SHL 1 3 7 6(+1)",
        "13NO3 1 5 7 6(+1)", "R9A 3 5 7 2(+1)", "R9B 7(-1) 2 3 5", "R13A 3 6 7 2(+1)", "R13B 7(-1) 2 3 6", "QTAL 1 4 7",
        "QTAL+ 1 4 7 3(+1)", "QTAL9 1 4 7 2(+1)", "QNTL4 1 5 2(+1) 6(+1)", "CL123 1 2 3", "CLSTR 1 2 3 4", "CL235 1 2 3 5",
        "CL24 1 2 4", "CL245 1 2 4 5", "CL246 1 2 4 6", "OP314 3(-1) 1 4"
    ];

    const parameters = [
        { key: "LAY_CATEGORY", nrpn: 9, sysEx: 16, label: "Category", title: "Category", default: 13, values: categories },
        { key: "LAY_POT1_ASSIGN", nrpn: 10, sysEx: 17, label: "F", title: "F Knob Assignment", default: 0, values: assignTargets },
        { key: "LAY_POT2_ASSIGN", nrpn: 11, sysEx: 18, label: "Q", title: "Q Knob Assignment", default: 0, values: assignTargets },
        { key: "LAY_POT3_ASSIGN", nrpn: 12, sysEx: 19, label: "M", title: "M Knob Assignment", default: 0, values: assignTargets },
        { key: "LAY_ENC1_ASSIGN", nrpn: 13, sysEx: 20, label: "E1", title: "Encoder 1 Assignment", default: 0, values: assignTargets },
        { key: "LAY_ENC2_ASSIGN", nrpn: 14, sysEx: 21, label: "E2", title: "Encoder 2 Assignment", default: 0, values: assignTargets },
        { key: "LAY_ENC3_ASSIGN", nrpn: 15, sysEx: 22, label: "E3", title: "Encoder 3 Assignment", default: 0, values: assignTargets },
        { key: "LAY_ENC4_ASSIGN", nrpn: 16, sysEx: 23, label: "E4", title: "Encoder 4 Assignment", default: 0, values: assignTargets },
        { key: "LAY_MASTER_VOLUME", nrpn: 17, sysEx: 24, label: "VCA", title: "Program Volume", min: 40, max: 88, offset: 64, default: 64 },
        { key: "LAY_TEMPO", nrpn: 18, sysEx: 25, long: true, label: "Tempo", title: "Program Tempo", min: 0, max: 255, displayOffset: 40, default: 80 },
        { key: "VCE_DETUNE", nrpn: 19, sysEx: 27, label: "Vc Det", title: "Voice Detune", min: 0, max: 127, default: 24 },
        { key: "VCE_DETUNE_OSC", nrpn: 20, sysEx: 28, label: "Osc Det", title: "Oscillator Detune", min: 0, max: 127, default: 24 },
        { key: "VCE_PAN_SPREAD", nrpn: 21, sysEx: 29, label: "Spread", title: "Pan Spread", min: 0, max: 127, default: 24 },
        { key: "VCE_GLIDE", nrpn: 22, sysEx: 30, label: "Glide", title: "Glide Time", min: 0, max: 127, default: 0 },
        { key: "VCE_PBRANGE_DOWN", nrpn: 23, sysEx: 31, label: "Down", title: "Pitch Bend Down", min: 52, max: 64, offset: 64, default: 62 },
        { key: "VCE_PBRANGE_UP", nrpn: 24, sysEx: 32, label: "Up", title: "Pitch Bend Up", min: 0, max: 12, default: 2 },
        { key: "ENV1_VCA_VEL_SENS", nrpn: 25, sysEx: 33, label: "Vel", title: "VCA Velocity Sensitivity", min: 0, max: 127 },
        { key: "ENV2_FLT_VEL_SENS", nrpn: 26, sysEx: 34, label: "Env Vel", title: "Filter Env Velocity Sensitivity", min: 0, max: 127 },
        { key: "OSC1_ALGO", nrpn: 27, sysEx: 35, label: "Algo", title: "Oscillator 1 Algorithm", values: osc1Algos, default: 6 },
        { key: "OSC1_SHAPE", nrpn: 28, sysEx: 36, label: "Shape", title: "Oscillator 1 Shape", min: 0, max: 127, default: 0 },
        { key: "OSC1_TUNE", nrpn: 29, sysEx: 37, label: "Coarse", title: "Oscillator 1 Coarse Tuning", min: 40, max: 88, offset: 64, default: 64 },
        { key: "OSC1_FINETUNE", nrpn: 30, sysEx: 38, label: "Fine", title: "Oscillator 1 Fine Tuning", min: 39, max: 89, offset: 64, default: 64 },
        { key: "OSC2_ALGO", nrpn: 31, sysEx: 39, label: "Algo", title: "Oscillator 2 Algorithm", values: osc23Algos, default: 6 },
        { key: "OSC2_SHAPE", nrpn: 32, sysEx: 40, label: "Shape", title: "Oscillator 2 Shape", min: 0, max: 127, default: 0 },
        { key: "OSC2_TUNE", nrpn: 33, sysEx: 41, label: "Coarse", title: "Oscillator 2 Coarse Tuning", min: 40, max: 88, offset: 64, default: 64 },
        { key: "OSC2_FINETUNE", nrpn: 34, sysEx: 42, label: "Fine", title: "Oscillator 2 Fine Tuning", min: 39, max: 89, offset: 64, default: 64 },
        { key: "OSC3_ALGO", nrpn: 35, sysEx: 43, label: "Algo", title: "Oscillator 3 Algorithm", values: osc23Algos, default: 6 },
        { key: "OSC3_SHAPE", nrpn: 36, sysEx: 44, label: "Shape", title: "Oscillator 3 Shape", min: 0, max: 127, default: 0 },
        { key: "OSC3_TUNE", nrpn: 37, sysEx: 45, label: "Coarse", title: "Oscillator 3 Coarse Tuning", min: 40, max: 88, offset: 64, default: 64 },
        { key: "OSC3_FINETUNE", nrpn: 38, sysEx: 46, label: "Fine", title: "Oscillator 3 Fine Tuning", min: 39, max: 89, offset: 64, default: 64 },
        { key: "MIX_OSC1", nrpn: 39, sysEx: 47, label: "Mix", title: "Oscillator 1 Mix", min: 0, max: 127, default: 127 },
        { key: "MIX_OSC2", nrpn: 40, sysEx: 48, label: "Mix", title: "Oscillator 2 Mix", min: 0, max: 127, default: 0 },
        { key: "MIX_OSC3", nrpn: 41, sysEx: 49, label: "Mix", title: "Oscillator 3 Mix", min: 0, max: 127, default: 0 },
        { key: "MIX_NOISE", nrpn: 42, sysEx: 50, label: "Noise", title: "White Noise Mix", min: 0, max: 127, default: 0 },
        { key: "FILTER_FREQ", nrpn: 43, sysEx: 51, long: true, label: "Cutoff", title: "Filter Cutoff Frequency", min: 0, max: 255, default: 255 },
        { key: "FILTER_RESO", nrpn: 44, sysEx: 53, label: "Reso", title: "Filter Resonance", min: 0, max: 127 },
        { key: "FILTER_ENV2", nrpn: 45, sysEx: 54, long: true, label: "Env", title: "Filter Envelope Amount", min: 29, max: 227, offset: 128, default: 128 },
        { key: "FILTER_TRACKING", nrpn: 46, sysEx: 56, label: "Keyb", title: "Filter Keyboard Tracking", min: 0, max: 100 },
        { key: "FILTER_FM", nrpn: 47, sysEx: 57, label: "FM", title: "Filter FM Amount from OSC 3", min: 0, max: 127 },
        { key: "DRIVE_VOICE", nrpn: 50, sysEx: 60, label: "Drive", title: "Drive (Off: no drive, can't be modulated)", values: driveValues, default: 0 },
        { key: "ENV1_ATK", nrpn: 51, sysEx: 61, label: "Attack", title: "Envelope 1 Attack", min: 0, max: 127, default: 0 },
        { key: "ENV1_DCY", nrpn: 52, sysEx: 62, label: "Decay", title: "Envelope 1 Decay", min: 0, max: 127, default: 0 },
        { key: "ENV1_SUS", nrpn: 53, sysEx: 63, label: "Sustain", title: "Envelope 1 Sustain", min: 0, max: 127, default: 127 },
        { key: "ENV1_REL", nrpn: 54, sysEx: 64, label: "Release", title: "Envelope 1 Release", min: 0, max: 127, default: 0 },
        { key: "ENV2_ATK", nrpn: 55, sysEx: 65, label: "Attack", title: "Envelope 2 Attack", min: 0, max: 127, default: 0 },
        { key: "ENV2_DCY", nrpn: 56, sysEx: 66, label: "Decay", title: "Envelope 2 Decay", min: 0, max: 127, default: 0 },
        { key: "ENV2_SUS", nrpn: 57, sysEx: 67, label: "Sustain", title: "Envelope 2 Sustain", min: 0, max: 127, default: 127 },
        { key: "ENV2_REL", nrpn: 58, sysEx: 68, label: "Release", title: "Envelope 2 Release", min: 0, max: 127, default: 0 },
        { key: "ENV3_ATK", nrpn: 59, sysEx: 69, label: "Attack", title: "Envelope 3 Attack", min: 0, max: 127, default: 0 },
        { key: "ENV3_DCY", nrpn: 60, sysEx: 70, label: "Decay", title: "Envelope 3 Decay", min: 0, max: 127, default: 0 },
        { key: "ENV3_SUS", nrpn: 61, sysEx: 71, label: "Sustain", title: "Envelope 3 Sustain", min: 0, max: 127, default: 127 },
        { key: "ENV3_REL", nrpn: 62, sysEx: 72, label: "Release", title: "Envelope 3 Release", min: 0, max: 127, default: 0 },
        { key: "LFO1_WAVE", nrpn: 63, sysEx: 73, label: "Wave", title: "LFO 1 Waveform", values: lfoWaves },
        { key: "LFO1_MODE", nrpn: 64, sysEx: 74, label: "Mode", title: "LFO 1 Trigger Mode", values: lfoModes },
        { key: "LFO1_SPEED", nrpn: 65, sysEx: 75, long: true, label: "Speed", title: "LFO 1 Speed", values: lfoSpeeds, default: 48 },
        { key: "LFO2_WAVE", nrpn: 66, sysEx: 77, label: "Wave", title: "LFO 2 Waveform", values: lfoWaves },
        { key: "LFO2_MODE", nrpn: 67, sysEx: 78, label: "Mode", title: "LFO 2 Trigger Mode", values: lfoModes },
        { key: "LFO2_SPEED", nrpn: 68, sysEx: 79, long: true, label: "Speed", title: "LFO 2 Speed", values: lfoSpeeds, default: 48 },
        { key: "LFO3_WAVE", nrpn: 69, sysEx: 81, label: "Wave", title: "LFO 3 Waveform", values: lfoWaves },
        { key: "LFO3_MODE", nrpn: 70, sysEx: 82, label: "Mode", title: "LFO 3 Trigger Mode", values: lfoModes },
        { key: "LFO3_SPEED", nrpn: 71, sysEx: 83, long: true, label: "Speed", title: "LFO 3 Speed", values: lfoSpeeds, default: 48 },
        ...Array.from({ length: 12 }, (_, i) => [
            { key: `MTX${i + 1}_SRC`, nrpn: 72 + i * 2, sysEx: 85 + i * 2, label: "Source", title: `Matrix ${i + 1} Source`, values: modSources },
            { key: `MTX${i + 1}_DST`, nrpn: 73 + i * 2, sysEx: 86 + i * 2, label: "Dest", title: `Matrix ${i + 1} Destination`, values: modDests }
        ]).flat(),
        ...Array.from({ length: 12 }, (_, i) => ({
            key: `MTX${i + 1}_AMT`, nrpn: 96 + i, sysEx: 109 + i * 2, long: true,
            label: "Amount", title: `Matrix ${i + 1} Amount`, min: 29, max: 227, offset: 128, default: 128
        })),
        { key: "MULT_A1", nrpn: 108, sysEx: 133, label: "A", title: "Mult Operator 1 Source A", values: stepSeqDests },
        { key: "MULT_B1", nrpn: 109, sysEx: 134, label: "B", title: "Mult Operator 1 Source B", values: stepSeqDests },
        { key: "MULT_A2", nrpn: 110, sysEx: 135, label: "A", title: "Mult Operator 2 Source A", values: stepSeqDests },
        { key: "MULT_B2", nrpn: 111, sysEx: 136, label: "B", title: "Mult Operator 2 Source B", values: stepSeqDests },
        { key: "LAG_SRC1", nrpn: 112, sysEx: 137, label: "Lag Source", title: "Lag Operator 1 Source", values: stepSeqDests },
        { key: "LAG_AMT1", nrpn: 113, sysEx: 138, label: "Time", title: "Lag Operator 1 Time", min: 0, max: 127, default: 0 },
        { key: "MORPH_KNOB", nrpn: 114, sysEx: 139, label: "Morph", title: "Morph (Mod) Knob", min: 0, max: 127, default: 0 },
        { key: "DLY_PARAM2", nrpn: 115, sysEx: 140, label: "Feedb", title: "Delay Feedback", min: 0, max: 127, default: 32 },
        { key: "DLY_PARAM3", nrpn: 116, sysEx: 141, label: "Send", title: "Delay Send Level", min: 0, max: 127, default: 0 },
        { key: "REV_PARAM1", nrpn: 117, sysEx: 142, label: "Decay", title: "Reverb Decay Time", min: 0, max: 127, default: 48 },
        { key: "REV_PARAM2", nrpn: 118, sysEx: 143, label: "Mod", title: "Reverb Modulation Amount", min: 0, max: 127, default: 36 },
        { key: "REV_PARAM3", nrpn: 119, sysEx: 144, label: "Send", title: "Reverb Send Level", min: 0, max: 127, default: 0 },
        { key: "IFX_EQ", nrpn: 120, sysEx: 145, long: true, label: "EQ", title: "EQ Frequency", min: 29, max: 227, offset: 128, default: 128 },
        { key: "DLY_PARAM1", nrpn: 121, sysEx: 147, long: true, label: "Time", title: "Delay Time", values: delayTimes, default: 129 },
        { key: "ARP_TYPE", nrpn: 122, sysEx: 149, label: "Style", title: "Arpeggiator Style", values: arpTypes },
        { key: "ARP_SPEED", nrpn: 123, sysEx: 150, label: "Speed", title: "Arpeggiator Speed", values: arpSpeeds },
        { key: "ARP_STEPSEQ_DEST", nrpn: 124, sysEx: 151, label: "Mod Target", title: "Arpeggiator Modulation Target (whole program or triggered voice)", values: oscPhaseModes, default: 0 },
        { key: "ARP_STEPSEQ_POLARITY", nrpn: 125, sysEx: 152, label: "Mod Polarity", title: "Arpeggiator Modulation Polarity", values: stepSeqPolarities, default: 1 },
        { key: "ARP_GATE", nrpn: 126, sysEx: 153, label: "Gate", title: "Arpeggiator Gate Length", min: 0, max: 127, default: 64 },
        { key: "VCE_MODE", nrpn: 127, sysEx: 154, label: "Assign Mode", title: "Voice Assignment Mode", values: voiceModes },
        { key: "VCE_UNISON", nrpn: 128, sysEx: 155, label: "Unison", title: "Voice Unison", values: unisonVoices },
        { key: "PAN_MODE", nrpn: 129, sysEx: 156, label: "Spread", title: "Pan Spread Mode", values: panModes },
        { key: "ENV1_RESET", nrpn: 130, sysEx: 157, label: "RTZ", title: "Envelope 1 Return to Zero", values: offOn },
        { key: "ENV2_RESET", nrpn: 131, sysEx: 158, label: "RTZ", title: "Envelope 2 Return to Zero", values: offOn },
        { key: "ENV3_RESET", nrpn: 132, sysEx: 159, label: "RTZ", title: "Envelope 3 Return to Zero", values: offOn },
        { key: "OSC_PHASE_RESET", nrpn: 134, sysEx: 161, label: "Phase Reset", title: "Oscillator Phase Reset", values: offOn },
        { key: "FILTER_ALGO", nrpn: 135, sysEx: 162, label: "Type", title: "Filter Type", values: filterTypes },
        { key: "FILTER_CHARACTER", nrpn: 136, sysEx: 163, label: "Char", title: "Filter Character", values: filterCharacters },
        { key: "IFX_CHORUS", nrpn: 137, sysEx: 164, label: "Chorus", title: "Chorus Mode", values: chorusTypes },
        { key: "DLY_TYPE", nrpn: 138, sysEx: 165, label: "Mode", title: "Delay Mode", values: delayTypes },
        { key: "ARP_OFF_ON", nrpn: 140, sysEx: 167, label: "Enable", title: "Enable Arpeggiator", values: offOn },
        { key: "ARP_LATCH", nrpn: 141, sysEx: 168, label: "Latch", title: "Arpeggiator Latch", values: offOn },
        { key: "ARP_OCTAVE", nrpn: 142, sysEx: 169, label: "Octs", title: "Arpeggiator Octave Spread", min: 0, max: 3, displayOffset: 1, default: 0 },
        { key: "ARP_PTN_LENGTH", nrpn: 143, sysEx: 170, label: "Length", title: "Arpeggiator Pattern Length", min: 0, max: 15, displayOffset: 1, default: 15 },
        ...Array.from({ length: 16 }, (_, i) => ({
            key: `ARP_PTN_STEP${pad2(i + 1)}`, nrpn: 144 + i, sysEx: 171 + i,
            label: `Step ${i + 1}`, title: `Arpeggiator Note Step ${i + 1}`, values: arpStepModes
        })),
        ...Array.from({ length: 16 }, (_, i) => ({
            key: `ARP_PTN_STEP_MOD${pad2(i + 1)}`, nrpn: 160 + i, sysEx: 187 + i,
            label: `Step ${i + 1} Mod`, title: `Arpeggiator Modulation Step ${i + 1}`, values: arpGates, default: 1
        })),
        { key: "KBD_MIDI_INPUT", nrpn: 176, sysEx: 203, label: "MIDI Input", title: "Play Scaler / Chorder via MIDI Input", values: offOn },
        { key: "KBD_KEY", nrpn: 177, sysEx: 204, label: "Key", title: "Scale Root Note", values: notes },
        { key: "KBD_CHORD_EXPAND", nrpn: 178, sysEx: 205, label: "Chord Expand", title: "Chord Expand (individual chord per scale degree)", values: offOn },
        { key: "KBD_OCTAVE", nrpn: 179, sysEx: 206, label: "Octave", title: "Keyboard Octave Shift", min: 61, max: 67, offset: 64, default: 64 },
        { key: "KBD_SCALE", nrpn: 180, sysEx: 207, label: "Scale", title: "Keyboard Scale", values: scales },
        ...Array.from({ length: 7 }, (_, i) => ({
            key: `CHORD_TYPE${i + 1}`, nrpn: 181 + i, sysEx: 208 + i,
            label: `Chord ${i + 1}`,
            title: i === 0
                ? "Base Chord (Scale Degree 1), Off disables the chorder"
                : `Chord for Scale Degree ${i + 1} (requires Chord Expand)`,
            values: chords
        }))
    ];

    return {
        LOOKUPS: {
            categories,
            assignTargets,
            osc1Algos,
            osc23Algos,
            filterTypes,
            filterCharacters,
            chorusTypes,
            delayTypes,
            delayTimes,
            lfoWaves,
            lfoModes,
            lfoSpeeds,
            modSources,
            modDests,
            stepSeqDests,
            arpTypes,
            arpSpeeds,
            arpStepModes,
            arpGates,
            oscPhaseModes,
            stepSeqPolarities,
            voiceModes,
            unisonVoices,
            panModes,
            notes,
            scales,
            chords
        },
        INIT_PROGRAM_BYTES: initProgramBytes,
        MM2_PARAMETERS: parameters,
        V2_V3_MAP: v2V3Map,
        V3_NEW_PARAMS: v3NewParams
    };
})();

// Map from parameter key to its parameter definition object
const PARAM_MAP = new Map();
const NRPN_TO_PARAM = new Map();

const COMBI_PARAMETERS = [
    { key: 'COMBI_MODE', field: 'combiMode', label: 'Mode', nrpn: 1024, min: 0, max: 3, defaultVal: 1, values: ['Only A', 'Multi A+B', 'Stack A+B', 'Split A+B'] },
    { key: 'COMBI_SPLIT_NOTE', field: 'splitNote', label: 'Split Note', nrpn: 1025, min: 12, max: 127, defaultVal: 60 },
    { key: 'COMBI_MIX_A', field: 'mixA', label: 'Mix A', nrpn: 1026, min: 40, max: 88, offset: -64, defaultVal: 64 },
    { key: 'COMBI_MIX_B', field: 'mixB', label: 'Mix B', nrpn: 1027, min: 40, max: 88, offset: -64, defaultVal: 64 },
    { key: 'COMBI_TEMPO', field: 'tempo', label: 'Tempo', nrpn: 1028, min: 0, max: 255, offset: 40, long: true, defaultVal: 80 },
    { key: 'COMBI_TRANSPOSE_A', field: 'transposeA', label: 'Trans A', nrpn: 1029, min: 62, max: 66, offset: -64, defaultVal: 64 },
    { key: 'COMBI_TRANSPOSE_B', field: 'transposeB', label: 'Trans B', nrpn: 1030, min: 62, max: 66, offset: -64, defaultVal: 64 },
    { key: 'COMBI_PB_ASSIGN', field: 'pbAssign', label: 'Pitch Bend', nrpn: 1031, min: 0, max: 2, defaultVal: 0, values: ['A+B', 'A', 'B'] },
    { key: 'COMBI_MW_ASSIGN', field: 'mwAssign', label: 'Mod Wheel', nrpn: 1032, min: 0, max: 2, defaultVal: 0, values: ['A+B', 'A', 'B'] },
    { key: 'COMBI_AT_ASSIGN', field: 'atAssign', label: 'Aftertouch', nrpn: 1033, min: 0, max: 2, defaultVal: 0, values: ['A+B', 'A', 'B'] },
    { key: 'COMBI_SUS_ASSIGN', field: 'susAssign', label: 'Sustain', nrpn: 1034, min: 0, max: 2, defaultVal: 0, values: ['A+B', 'A', 'B'] }
];

const COMBI_PARAM_MAP = new Map();
const COMBI_NRPN_TO_PARAM = new Map();
const INIT_COMBI_COMMON = {};
for (const cDef of COMBI_PARAMETERS) {
    COMBI_PARAM_MAP.set(cDef.key, cDef);
    COMBI_PARAM_MAP.set(cDef.field, cDef);
    COMBI_NRPN_TO_PARAM.set(cDef.nrpn, cDef);
    INIT_COMBI_COMMON[cDef.field] = cDef.defaultVal;
}

const SYSTEM_PARAMETERS = [
    { key: 'SYS_MODE', field: 'systemMode', label: 'System Mode', sysEx: 8, nrpn: 2048, min: 0, max: 2, defaultVal: 0, values: ['Monotimbral', 'Bitimbral', 'COMBI'] },
    { key: 'SYS_MIDI_CH', field: 'baseChannel', label: 'MIDI Channel', sysEx: 9, nrpn: 2049, min: 0, max: 15, defaultVal: 0, values: [...Array.from({ length: 15 }, (_, i) => `Ch ${i + 1}`), 'MPE'] },
    { key: 'SYS_MIDI_FEEDBACK', field: 'midiFeedback', label: 'MIDI Feedback', sysEx: 10, nrpn: 2050, min: 0, max: 3, defaultVal: 0, values: ['Off', 'CC', 'NRPN', 'NRPN + SysEx'] },
    { key: 'SYS_CLOCK_SOURCE', field: 'clockSource', label: 'Clock Source', sysEx: 11, nrpn: 2051, min: 0, max: 2, defaultVal: 0, values: ['Internal', 'DIN MIDI', 'USB MIDI'] },
    { key: 'SYS_ARP_BEAT_SYNC', field: 'arpBeatSync', label: 'Arp Beat Sync', sysEx: 12, nrpn: 2052, min: 0, max: 1, defaultVal: 0, values: ['Off', 'On'] },
    { key: 'SYS_MPE_BEND_RANGE', field: 'mpeBendRange', label: 'MPE Bend Range', sysEx: 13, nrpn: 2053, min: 0, max: 96, defaultVal: 48 },
    { key: 'SYS_MPE_CC74_TGT', field: 'mpeCc74Target', label: 'MPE CC74 Target', sysEx: 14, nrpn: 2054, min: 0, max: 2, defaultVal: 0, values: ['Matrix', 'Cutoff', 'Modwheel'] },
    { key: 'SYS_MPE_CC74_MODE', field: 'mpeCc74Mode', label: 'MPE CC74 Mode', sysEx: 15, nrpn: 2055, min: 0, max: 1, defaultVal: 1, values: ['Absolute', 'Relative'] },
    { key: 'SYS_RELEASE_VEL', field: 'releaseVelocity', label: 'Release Velocity', sysEx: 16, nrpn: 2056, min: 0, max: 1, defaultVal: 0, values: ['Off', 'On'] },
    { key: 'SYS_AUDIO_OUT', field: 'audioOutput', label: 'Audio Output', sysEx: 17, nrpn: 2057, min: 0, max: 1, defaultVal: 0, values: ['Stereo A+B', 'Mono A:L B:R'] },
    { key: 'SYS_MASTER_TUNE', field: 'masterTune', label: 'Master Tune (Hz)', sysEx: 18, nrpn: 2058, min: 0, max: 13, offset: 432, defaultVal: 8 },
    { key: 'SYS_LCD_CONTRAST', field: 'lcdContrast', label: 'LCD Contrast', sysEx: 19, nrpn: 2059, min: 0, max: 127, defaultVal: 64 },
    { key: 'SYS_BTN_HOLD', field: 'buttonHoldTime', label: 'Button Hold Time', sysEx: 20, nrpn: 2060, min: 0, max: 3, defaultVal: 1, values: ['200 ms', '300 ms', '400 ms', '500 ms'] },
    { key: 'SYS_POT_MODE', field: 'potMode', label: 'Potentiometer Mode', sysEx: 21, nrpn: 2061, min: 0, max: 1, defaultVal: 0, values: ['Jump', 'Scale'] },
    { key: 'SYS_POT1_ASSIGN', field: 'pot1Assign', label: 'Pot 1 Assign', sysEx: 22, nrpn: 2062, min: 1, max: 59, defaultVal: 1, assignLookup: true },
    { key: 'SYS_POT2_ASSIGN', field: 'pot2Assign', label: 'Pot 2 Assign', sysEx: 23, nrpn: 2063, min: 1, max: 59, defaultVal: 16, assignLookup: true },
    { key: 'SYS_POT3_ASSIGN', field: 'pot3Assign', label: 'Pot 3 Assign', sysEx: 24, nrpn: 2064, min: 1, max: 59, defaultVal: 17, assignLookup: true },
    { key: 'SYS_ENC1_ASSIGN', field: 'enc1Assign', label: 'Encoder 1 Assign', sysEx: 25, nrpn: 2065, min: 1, max: 59, defaultVal: 21, assignLookup: true },
    { key: 'SYS_ENC2_ASSIGN', field: 'enc2Assign', label: 'Encoder 2 Assign', sysEx: 26, nrpn: 2066, min: 1, max: 59, defaultVal: 22, assignLookup: true },
    { key: 'SYS_ENC3_ASSIGN', field: 'enc3Assign', label: 'Encoder 3 Assign', sysEx: 27, nrpn: 2067, min: 1, max: 59, defaultVal: 23, assignLookup: true },
    { key: 'SYS_ENC4_ASSIGN', field: 'enc4Assign', label: 'Encoder 4 Assign', sysEx: 28, nrpn: 2068, min: 1, max: 59, defaultVal: 24, assignLookup: true },
    { key: 'SYS_INT_KBD', field: 'internalKeyboard', label: 'Internal Keyboard', sysEx: 29, nrpn: 2069, min: 0, max: 1, defaultVal: 1, values: ['Off', 'On'] },
    { key: 'SYS_KBD_SRC', field: 'keyboardSource', label: 'Keyboard Source', sysEx: 30, nrpn: 2070, min: 0, max: 2, defaultVal: 0, values: ['SYSTEM', 'PROGRAM', 'PROGRAM A'] },
    { key: 'SYS_KBD_MIDI_IN', field: 'keyboardMidiIn', label: 'Kbd MIDI Input', sysEx: 31, nrpn: 2071, min: 0, max: 1, defaultVal: 0, values: ['Off', 'On'] },
    { key: 'SYS_KBD_KEY', field: 'keyboardKey', label: 'Keyboard Key', sysEx: 32, nrpn: 2072, min: 0, max: 11, defaultVal: 0, values: LOOKUPS.notes },
    { key: 'SYS_KBD_SCALE', field: 'keyboardScale', label: 'Keyboard Scale', sysEx: 33, nrpn: 2073, min: 0, max: 20, defaultVal: 0, values: LOOKUPS.scales },
    { key: 'SYS_KBD_OCTAVE', field: 'keyboardOctave', label: 'Keyboard Octave', sysEx: 34, nrpn: 2074, min: 61, max: 67, offset: -64, defaultVal: 64 },
    { key: 'SYS_CHORD_EXPAND', field: 'chordExpansion', label: 'Chord Expansion', sysEx: 35, nrpn: 2075, min: 0, max: 1, defaultVal: 0, values: ['Off', 'On'] },
    ...Array.from({ length: 7 }, (_, i) => ({
        key: `SYS_CHORD_TYPE${i + 1}`,
        field: `chordType${i + 1}`,
        label: `Chord Type ${i + 1}`,
        sysEx: 36 + i,
        nrpn: 2076 + i,
        min: 0,
        max: 63,
        defaultVal: 0,
        values: LOOKUPS.chords
    }))
];

const SYSTEM_PARAM_MAP = new Map();
const SYSTEM_NRPN_TO_PARAM = new Map();
for (const sDef of SYSTEM_PARAMETERS) {
    SYSTEM_PARAM_MAP.set(sDef.key, sDef);
    SYSTEM_PARAM_MAP.set(sDef.field, sDef);
    SYSTEM_NRPN_TO_PARAM.set(sDef.nrpn, sDef);
}
for (const p of MM2_PARAMETERS) {
    PARAM_MAP.set(p.key, p);
    if (p.nrpn !== undefined) {
        NRPN_TO_PARAM.set(p.nrpn, p);
    }
}

// MicroMonsta 2 Standard MIDI Continuous Controller (CC) Map (v3.1 MIDI_CC_NRPN spec)
const MM2_CC_MAP = new Map([
    // Oscillator 1
    [39, { key: 'OSC1_SHAPE' }],
    [40, { key: 'OSC1_TUNE', scaleMin: 40, scaleMax: 88 }],
    [41, { key: 'OSC1_FINETUNE', scaleMin: 39, scaleMax: 89 }],

    // Oscillator 2
    [42, { key: 'OSC2_SHAPE' }],
    [43, { key: 'OSC2_TUNE', scaleMin: 40, scaleMax: 88 }],
    [44, { key: 'OSC2_FINETUNE', scaleMin: 39, scaleMax: 89 }],

    // Oscillator 3
    [45, { key: 'OSC3_SHAPE' }],
    [46, { key: 'OSC3_TUNE', scaleMin: 40, scaleMax: 88 }],
    [47, { key: 'OSC3_FINETUNE', scaleMin: 39, scaleMax: 89 }],

    // Mixer
    [48, { key: 'MIX_OSC1' }],
    [49, { key: 'MIX_OSC2' }],
    [50, { key: 'MIX_OSC3' }],
    [51, { key: 'MIX_NOISE' }],

    // Filter
    [74, { key: 'FILTER_FREQ', scaleMin: 0, scaleMax: 255 }],
    [71, { key: 'FILTER_RESO' }],
    [88, { key: 'FILTER_ENV2', scaleMin: 29, scaleMax: 227 }],
    [89, { key: 'FILTER_TRACKING', directClamp: true }],
    [90, { key: 'FILTER_FM' }],

    // Envelopes
    [73, { key: 'ENV1_ATK' }],
    [75, { key: 'ENV1_DCY' }],
    [79, { key: 'ENV1_SUS' }],
    [72, { key: 'ENV1_REL' }],

    [80, { key: 'ENV2_ATK' }],
    [81, { key: 'ENV2_DCY' }],
    [82, { key: 'ENV2_SUS' }],
    [83, { key: 'ENV2_REL' }],

    [84, { key: 'ENV3_ATK' }],
    [85, { key: 'ENV3_DCY' }],
    [86, { key: 'ENV3_SUS' }],
    [87, { key: 'ENV3_REL' }],

    // LFOs
    [76, { key: 'LFO1_SPEED', scale: 255 / 127 }],
    [77, { key: 'LFO2_SPEED', scale: 255 / 127 }],
    [78, { key: 'LFO3_SPEED', scale: 255 / 127 }],

    // Performance and Voice
    [5, { key: 'VCE_GLIDE' }],
    [33, { key: 'VCE_DETUNE' }],
    [34, { key: 'VCE_DETUNE_OSC' }],
    [35, { key: 'VCE_PAN_SPREAD' }],
    [36, { key: 'ENV1_VCA_VEL_SENS' }],
    [37, { key: 'ENV2_FLT_VEL_SENS' }],
    [65, { key: 'LAG_AMT1' }],
    [70, { key: 'MORPH_KNOB' }],
    [91, { key: 'DRIVE_VOICE' }],

    // Matrix Amounts 1..12 (CC 52..63)
    ...Array.from({ length: 12 }, (_, i) => [52 + i, { key: `MTX${i + 1}_AMT`, scaleMin: 29, scaleMax: 227 }]),

    // FX
    [25, { key: 'IFX_EQ', scaleMin: 29, scaleMax: 227 }],
    [26, { key: 'DLY_PARAM1' }],
    [27, { key: 'DLY_PARAM2' }],
    [28, { key: 'DLY_PARAM3' }],
    [29, { key: 'REV_PARAM1' }],
    [30, { key: 'REV_PARAM2' }],
    [31, { key: 'REV_PARAM3' }]
]);

const ALL_MOD_SOURCE_KEYS = [
    'LAG_SRC1', 'MULT_A1', 'MULT_B1', 'MULT_A2', 'MULT_B2',
    ...Array.from({ length: 12 }, (_, i) => `MTX${i + 1}_SRC`)
];
