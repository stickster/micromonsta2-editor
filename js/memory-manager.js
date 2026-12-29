/**
 * Memory Manager for Patch Memories (M1-M4) and 12-slot Element Memories.
 * Handles localStorage persistence, the reusable element memory dialog,
 * confirmation prompts, and drag-and-drop wiring for patch memories.
 */
class MemoryManager {
    constructor(app) {
        this.app = app;
        this.memories = [null, null, null, null];
        this._activeMemoryDrag = null;
        this.elementMemories = MemoryManager.createEmptyElementMemories();
        this._elementDialogState = null;
    }

    static get ELEMENT_SLOT_COUNT() {
        return 12;
    }

    static get ELEMENT_STORAGE_KEY() {
        return 'mm2_element_memories';
    }

    static get BACKUP_FORMAT() {
        return 'monstamate-memories';
    }

    static get BACKUP_VERSION() {
        return 2;
    }

    static get BACKUP_EXTENSION() {
        return '.mmate';
    }

    static get ELEMENT_MEMORY_DEFS() {
        if (MemoryManager._elementMemoryDefsCache) {
            return MemoryManager._elementMemoryDefsCache;
        }
        const pad2 = (n) => String(n).padStart(2, '0');
        const seqStepKeys = [
            'ARP_PTN_LENGTH',
            ...Array.from({ length: 16 }, (_, i) => `ARP_PTN_STEP${pad2(i + 1)}`),
            ...Array.from({ length: 16 }, (_, i) => `ARP_PTN_STEP_MOD${pad2(i + 1)}`)
        ];
        const arpAllKeys = [
            'ARP_OFF_ON', 'ARP_LATCH', 'ARP_TYPE', 'ARP_SPEED',
            'ARP_OCTAVE', 'ARP_GATE', 'ARP_STEPSEQ_DEST', 'ARP_STEPSEQ_POLARITY',
            ...seqStepKeys
        ];
        const flatKeys = (keys) => Object.fromEntries(keys.map((k) => [k, k]));
        const oscAllKeys = [
            ...[1, 2, 3].flatMap((i) => [
                `OSC${i}_ALGO`, `OSC${i}_SHAPE`, `OSC${i}_TUNE`, `OSC${i}_FINETUNE`, `MIX_OSC${i}`
            ]),
            'MIX_NOISE', 'OSC_PHASE_RESET'
        ];
        const envAllKeys = [
            ...[1, 2, 3].flatMap((i) => [
                `ENV${i}_ATK`, `ENV${i}_DCY`, `ENV${i}_SUS`, `ENV${i}_REL`, `ENV${i}_RESET`
            ]),
            'ENV1_VCA_VEL_SENS', 'ENV2_FLT_VEL_SENS'
        ];
        const lfoAllKeys = [1, 2, 3].flatMap((i) => [
            `LFO${i}_WAVE`, `LFO${i}_MODE`, `LFO${i}_SPEED`
        ]);
        const mtxAllKeys = Array.from({ length: 12 }, (_, i) => i + 1).flatMap((i) => [
            `MTX${i}_SRC`, `MTX${i}_DST`, `MTX${i}_AMT`
        ]);

        MemoryManager._elementMemoryDefsCache = {
            osc: {
                label: 'Oscillator',
                noun: 'Osc',
                indexed: true,
                count: 3,
                roles: ['algo', 'shape', 'tune', 'finetune', 'mix'],
                getParams: (idx) => ({
                    algo: `OSC${idx}_ALGO`,
                    shape: `OSC${idx}_SHAPE`,
                    tune: `OSC${idx}_TUNE`,
                    finetune: `OSC${idx}_FINETUNE`,
                    mix: `MIX_OSC${idx}`
                })
            },
            osc_group: {
                label: 'Oscillators',
                noun: 'Oscillators',
                indexed: false,
                getParams: () => flatKeys(oscAllKeys)
            },
            flt: {
                label: 'Filter',
                noun: 'Filter',
                indexed: false,
                getParams: () => flatKeys([
                    'FILTER_ALGO', 'FILTER_CHARACTER', 'FILTER_FREQ', 'FILTER_RESO',
                    'FILTER_TRACKING', 'FILTER_ENV2', 'FILTER_FM', 'DRIVE_VOICE'
                ])
            },
            env: {
                label: 'Envelope',
                noun: 'Env',
                indexed: true,
                count: 3,
                roles: ['atk', 'dcy', 'sus', 'rel', 'reset', 'vel'],
                getParams: (idx) => {
                    const p = {
                        atk: `ENV${idx}_ATK`,
                        dcy: `ENV${idx}_DCY`,
                        sus: `ENV${idx}_SUS`,
                        rel: `ENV${idx}_REL`,
                        reset: `ENV${idx}_RESET`
                    };
                    if (idx === 1) p.vel = 'ENV1_VCA_VEL_SENS';
                    if (idx === 2) p.vel = 'ENV2_FLT_VEL_SENS';
                    return p;
                }
            },
            env_group: {
                label: 'Envelopes',
                noun: 'Envelopes',
                indexed: false,
                getParams: () => flatKeys(envAllKeys)
            },
            lfo: {
                label: 'LFO',
                noun: 'LFO',
                indexed: true,
                count: 3,
                roles: ['wave', 'mode', 'speed'],
                getParams: (idx) => ({
                    wave: `LFO${idx}_WAVE`,
                    mode: `LFO${idx}_MODE`,
                    speed: `LFO${idx}_SPEED`
                })
            },
            lfo_group: {
                label: 'LFOs',
                noun: 'LFOs',
                indexed: false,
                getParams: () => flatKeys(lfoAllKeys)
            },
            voice: {
                label: 'Voice',
                noun: 'Voice',
                indexed: false,
                getParams: () => flatKeys([
                    'VCE_MODE', 'VCE_UNISON', 'VCE_DETUNE', 'VCE_DETUNE_OSC',
                    'VCE_GLIDE', 'VCE_PBRANGE_DOWN', 'VCE_PBRANGE_UP'
                ])
            },
            mult: {
                label: 'Mult',
                noun: 'Mult',
                indexed: true,
                count: 2,
                roles: ['a', 'b'],
                getParams: (idx) => ({
                    a: `MULT_A${idx}`,
                    b: `MULT_B${idx}`
                })
            },
            math_group: {
                label: 'Math Operators',
                noun: 'Math Operators',
                indexed: false,
                getParams: () => flatKeys([
                    'LAG_SRC1', 'LAG_AMT1', 'MULT_A1', 'MULT_B1', 'MULT_A2', 'MULT_B2'
                ])
            },
            knobs: {
                label: 'Knobs',
                noun: 'Knobs',
                indexed: false,
                getParams: () => flatKeys([
                    'LAY_POT1_ASSIGN', 'LAY_POT2_ASSIGN', 'LAY_POT3_ASSIGN',
                    'LAY_ENC1_ASSIGN', 'LAY_ENC2_ASSIGN', 'LAY_ENC3_ASSIGN', 'LAY_ENC4_ASSIGN'
                ])
            },
            mtx: {
                label: 'Mod Matrix Slot',
                noun: 'Matrix Slot',
                indexed: true,
                count: 12,
                roles: ['src', 'dst', 'amt'],
                getParams: (idx) => ({
                    src: `MTX${idx}_SRC`,
                    dst: `MTX${idx}_DST`,
                    amt: `MTX${idx}_AMT`
                })
            },
            mtx_group: {
                label: 'Modulation Matrix',
                noun: 'Modulation Matrix',
                indexed: false,
                getParams: () => flatKeys(mtxAllKeys)
            },
            delay: {
                label: 'Delay',
                noun: 'Delay',
                indexed: false,
                getParams: () => flatKeys(['DLY_TYPE', 'DLY_PARAM1', 'DLY_PARAM2', 'DLY_PARAM3'])
            },
            reverb: {
                label: 'Reverb',
                noun: 'Reverb',
                indexed: false,
                getParams: () => flatKeys(['REV_PARAM1', 'REV_PARAM2', 'REV_PARAM3'])
            },
            fx: {
                label: 'FX',
                noun: 'FX',
                indexed: false,
                getParams: () => flatKeys([
                    'DLY_TYPE', 'DLY_PARAM1', 'DLY_PARAM2', 'DLY_PARAM3',
                    'REV_PARAM1', 'REV_PARAM2', 'REV_PARAM3',
                    'IFX_CHORUS', 'IFX_EQ', 'MORPH_KNOB',
                    'PAN_MODE', 'VCE_PAN_SPREAD'
                ])
            },
            chord: {
                label: 'Chord / Scale Engine',
                noun: 'Chord / Scale Engine',
                indexed: false,
                getParams: () => flatKeys([
                    'KBD_MIDI_INPUT', 'KBD_CHORD_EXPAND', 'KBD_KEY', 'KBD_SCALE', 'KBD_OCTAVE',
                    ...Array.from({ length: 7 }, (_, i) => `CHORD_TYPE${i + 1}`)
                ])
            },
            sequencer: {
                label: 'Sequencer',
                noun: 'Sequencer',
                indexed: false,
                getParams: () => flatKeys(seqStepKeys)
            },
            arp_group: {
                label: 'Arp / Sequencer',
                noun: 'Arp / Sequencer',
                indexed: false,
                getParams: () => flatKeys(arpAllKeys)
            }
        };
        return MemoryManager._elementMemoryDefsCache;
    }

    static createEmptyElementMemories() {
        const map = {};
        const count = MemoryManager.ELEMENT_SLOT_COUNT;
        for (const type of Object.keys(MemoryManager.ELEMENT_MEMORY_DEFS)) {
            map[type] = new Array(count).fill(null);
        }
        return map;
    }

    static _lookupValueText(paramKey, val) {
        if (val === undefined || val === null) return '';
        const pDef = typeof PARAM_MAP !== 'undefined' ? PARAM_MAP.get(paramKey) : null;
        if (!pDef) return String(val);
        if (Array.isArray(pDef.values)) {
            return pDef.values[val] !== undefined ? String(pDef.values[val]) : String(val);
        }
        if (pDef.displayOffset) return String(val + pDef.displayOffset);
        if (pDef.offset && pDef.offset > 0) {
            const n = val - pDef.offset;
            return n > 0 ? `+${n}` : String(n);
        }
        return String(val);
    }

    static sanitizeElementSlot(type, rawEntry) {
        const def = MemoryManager.ELEMENT_MEMORY_DEFS[type];
        if (!def || !rawEntry || typeof rawEntry !== 'object' || Array.isArray(rawEntry)) return null;
        const sourceData = (rawEntry.data && typeof rawEntry.data === 'object' && !Array.isArray(rawEntry.data))
            ? rawEntry.data
            : rawEntry;
        const allowedKeys = def.indexed ? def.roles : Object.keys(def.getParams(1));
        const cleanData = {};
        let hasValid = false;
        for (const k of allowedKeys) {
            const v = sourceData[k];
            if (typeof v === 'number' && Number.isFinite(v)) {
                cleanData[k] = v;
                hasValid = true;
            }
        }
        if (!hasValid) return null;
        const name = typeof rawEntry.name === 'string' ? rawEntry.name.trim().slice(0, 32) : '';
        const savedAt = (typeof rawEntry.savedAt === 'number' && Number.isFinite(rawEntry.savedAt))
            ? rawEntry.savedAt
            : null;
        const entry = { data: cleanData };
        if (name) entry.name = name;
        if (savedAt !== null) entry.savedAt = savedAt;
        if (def.indexed && Number.isInteger(rawEntry.sourceIndex) && rawEntry.sourceIndex >= 1 && rawEntry.sourceIndex <= def.count) {
            entry.sourceIndex = rawEntry.sourceIndex;
        }
        return entry;
    }

    /**
     * Checks whether a saved single-oscillator memory uses an algorithm
     * incompatible with the target oscillator (wavetable -> Osc 1 or FM -> Osc 2/3).
     */
    static getOscAlgorithmMismatch(entry, targetIndex) {
        if (!entry || !entry.data || typeof entry.data.algo !== 'number') return null;
        const algo = entry.data.algo;
        if (algo < 12) return null;
        const srcIdx = entry.sourceIndex;
        if (targetIndex === 1 && (srcIdx >= 2 || algo > 15)) {
            return {
                kind: 'wavetable-to-osc1',
                title: 'Incompatible Oscillator Algorithm',
                message: 'This memory uses a wavetable algorithm from Osc 2/3, which Osc 1 does not support. Load the remaining parameters and keep Osc 1\'s current algorithm?',
                toast: 'Osc 1 does not support wavetables; skipped algorithm and loaded other parameters.'
            };
        }
        if (targetIndex >= 2 && srcIdx === 1) {
            return {
                kind: 'fm-to-osc23',
                title: 'Incompatible Oscillator Algorithm',
                message: `This memory uses an FM algorithm from Osc 1, which Osc ${targetIndex} does not support. Load the remaining parameters and keep Osc ${targetIndex}'s current algorithm?`,
                toast: `Osc ${targetIndex} does not support FM algorithms; skipped algorithm and loaded other parameters.`
            };
        }
        return null;
    }

    static summarizeElementSlot(type, entry) {
        if (!entry || !entry.data) return 'Empty slot';
        const d = entry.data;
        const valText = (key, val) => MemoryManager._lookupValueText(key, val);
        switch (type) {
            case 'osc': {
                const algo = valText('OSC2_ALGO', d.algo);
                const mix = d.mix !== undefined ? `Mix ${d.mix}` : '';
                return [algo, mix].filter(Boolean).join(' · ');
            }
            case 'osc_group': {
                const active = [1, 2, 3].filter((i) => (d[`MIX_OSC${i}`] || 0) > 0).length;
                const noise = (d.MIX_NOISE || 0) > 0 ? ' + Noise' : '';
                return `${active} osc active${noise}`;
            }
            case 'flt': {
                const algo = valText('FILTER_ALGO', d.algo ?? d.FILTER_ALGO);
                const parts = [algo];
                if (d.FILTER_FREQ !== undefined) parts.push(`Cut ${d.FILTER_FREQ}`);
                if (d.FILTER_RESO !== undefined) parts.push(`Res ${d.FILTER_RESO}`);
                return parts.filter(Boolean).join(' · ');
            }
            case 'env':
                return `A${d.atk ?? 0} D${d.dcy ?? 0} S${d.sus ?? 0} R${d.rel ?? 0}`;
            case 'env_group':
                return `E1 A${d.ENV1_ATK ?? 0}/R${d.ENV1_REL ?? 0} · E2 A${d.ENV2_ATK ?? 0}/R${d.ENV2_REL ?? 0}`;
            case 'lfo':
                return [valText('LFO1_WAVE', d.wave), valText('LFO1_MODE', d.mode), valText('LFO1_SPEED', d.speed)].filter(Boolean).join(' · ');
            case 'lfo_group':
                return [1, 2, 3].map((i) => `L${i}:${valText(`LFO${i}_WAVE`, d[`LFO${i}_WAVE`])}`).join(' · ');
            case 'voice':
                return [valText('VCE_MODE', d.VCE_MODE), `Uni ${valText('VCE_UNISON', d.VCE_UNISON)}`, `Glide ${d.VCE_GLIDE ?? 0}`].join(' · ');
            case 'mult':
                return `${valText('MULT_A1', d.a)} × ${valText('MULT_B1', d.b)}`;
            case 'math_group':
                return `Lag ${valText('LAG_SRC1', d.LAG_SRC1)} · M1 ${valText('MULT_A1', d.MULT_A1)}×${valText('MULT_B1', d.MULT_B1)}`;
            case 'knobs': {
                const assigned = Object.values(d).filter((v) => v > 0).length;
                return `${assigned} custom assignment${assigned === 1 ? '' : 's'}`;
            }
            case 'mtx':
                return `${valText('MTX1_SRC', d.src)} → ${valText('MTX1_DST', d.dst)} (${valText('MTX1_AMT', d.amt)})`;
            case 'mtx_group': {
                let active = 0;
                for (let i = 1; i <= 12; i++) {
                    if ((d[`MTX${i}_SRC`] || 0) > 0 && (d[`MTX${i}_DST`] || 0) > 0 && (d[`MTX${i}_AMT`] ?? 128) !== 128) {
                        active++;
                    }
                }
                return `${active} active modulation slot${active === 1 ? '' : 's'}`;
            }
            case 'delay':
                return `${valText('DLY_TYPE', d.DLY_TYPE)} · ${valText('DLY_PARAM1', d.DLY_PARAM1)} · Snd ${d.DLY_PARAM3 ?? 0}`;
            case 'reverb':
                return `Dec ${d.REV_PARAM1 ?? 0} · Mod ${d.REV_PARAM2 ?? 0} · Snd ${d.REV_PARAM3 ?? 0}`;
            case 'fx':
                return `Dly ${d.DLY_PARAM3 ?? 0} · Rev ${d.REV_PARAM3 ?? 0} · ${valText('IFX_CHORUS', d.IFX_CHORUS)}`;
            case 'chord': {
                const key = valText('KBD_KEY', d.KBD_KEY);
                const scale = valText('KBD_SCALE', d.KBD_SCALE);
                const mode = d.KBD_CHORD_EXPAND ? 'Expanded' : 'Single';
                return [key, scale, mode].filter(Boolean).join(' · ');
            }
            case 'sequencer': {
                const len = (d.ARP_PTN_LENGTH ?? 15) + 1;
                let active = 0;
                for (let i = 1; i <= len; i++) {
                    const key = `ARP_PTN_STEP${String(i).padStart(2, '0')}`;
                    if ((d[key] ?? 0) !== 1) active++;
                }
                return `${len} step${len === 1 ? '' : 's'} · ${active} active`;
            }
            case 'arp_group': {
                const on = d.ARP_OFF_ON ? 'On' : 'Off';
                const len = (d.ARP_PTN_LENGTH ?? 15) + 1;
                return [on, valText('ARP_TYPE', d.ARP_TYPE), valText('ARP_SPEED', d.ARP_SPEED), `${len} stp`].filter(Boolean).join(' · ');
            }
            default:
                return `${Object.keys(d).length} params`;
        }
    }

    // -------------------------------------------------------------------------
    // Shared Helpers
    // -------------------------------------------------------------------------

    _confirmAction(title, description, confirmLabel, confirmClass) {
        return this.app._confirmDialog({ title, description, confirmLabel, confirmClass });
    }

    _clampTargetIndex(type, targetIndex) {
        const def = MemoryManager.ELEMENT_MEMORY_DEFS[type];
        if (!def || !def.indexed) return 1;
        const parsed = parseInt(targetIndex, 10);
        if (!Number.isFinite(parsed)) return 1;
        return Math.max(1, Math.min(def.count, parsed));
    }

    _wireClearDropButton(clearBtn, { onClick, getDrag, setDrag, dragKind, count, getSlots, clearTip, onClearSlot, clearHover }) {
        clearBtn.addEventListener('click', (e) => {
            e.preventDefault();
            onClick();
        });
        this.app._bindDragTarget(clearBtn, {
            stopLeavePropagation: true,
            onDragOver: (e) => {
                const active = getDrag();
                if (!active || active.kind !== dragKind || active.index < 0 || active.index >= count || !getSlots()[active.index]) {
                    return;
                }
                e.preventDefault();
                e.stopPropagation();
                if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
                clearBtn.classList.add('slot-drop-hover');
                this.app._setDropTip(clearBtn, clearTip(active.index));
            },
            onDrop: async (e) => {
                const data = this.app._parseDragPayload(e, getDrag());
                if (!data || data.kind !== dragKind) return;
                e.preventDefault();
                e.stopPropagation();
                setDrag(null);
                clearHover();
                await onClearSlot(data.index);
            }
        });
    }

    _wireMemorySlotButtons(memButtons, {
        getIndex,
        getSlots,
        getDrag,
        setDrag,
        dragKind,
        onClickSlot,
        getHoverTip,
        onDropData,
        clearHover
    }) {
        memButtons.forEach((btn, idx) => {
            const memIdx = getIndex(btn, idx);
            btn.setAttribute('draggable', 'true');

            btn.addEventListener('click', () => {
                onClickSlot(memIdx);
            });

            btn.addEventListener('dragstart', (e) => {
                if (!getSlots()[memIdx]) {
                    if (e.preventDefault) e.preventDefault();
                    return;
                }
                const payload = { kind: dragKind, index: memIdx };
                setDrag(payload);
                if (e.dataTransfer) {
                    e.dataTransfer.effectAllowed = 'copy';
                    e.dataTransfer.setData('text/plain', JSON.stringify(payload));
                }
                btn.classList.add('is-dragging');
            });

            btn.addEventListener('dragend', () => {
                setDrag(null);
                btn.classList.remove('is-dragging');
                clearHover();
            });

            this.app._bindDragTarget(btn, {
                stopLeavePropagation: true,
                onDragOver: (e) => {
                    const active = getDrag();
                    if (!active) return;
                    const tip = getHoverTip(active, memIdx);
                    if (!tip) return;
                    e.preventDefault();
                    e.stopPropagation();
                    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
                    btn.classList.add('slot-drop-hover');
                    this.app._setDropTip(btn, tip);
                },
                onDrop: async (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const data = this.app._parseDragPayload(e, getDrag());
                    setDrag(null);
                    clearHover();
                    if (!data) return;
                    await onDropData(data, memIdx);
                }
            });
        });
    }

    // -------------------------------------------------------------------------
    // Patch Memories (M1-M4)
    // -------------------------------------------------------------------------

    loadMemories() {
        const raw = this.app._readStorage('mm2_memories');
        if (!raw) return;
        try {
            const parsed = JSON.parse(raw);
            if (!Array.isArray(parsed)) return;
            for (let i = 0; i < 4; i++) {
                const entry = parsed[i];
                if (Array.isArray(entry) && entry.length === 216) {
                    this.memories[i] = new MM2Program(new Uint8Array(entry));
                }
            }
        } catch (e) { }
    }

    saveMemories() {
        const payload = this.memories.map(m => (m ? Array.from(m.rawData) : null));
        this.app._writeStorage('mm2_memories', JSON.stringify(payload));
    }

    updateMemoryUI() {
        if (typeof document === 'undefined') return;
        for (let i = 0; i < 4; i++) {
            const btn = document.getElementById(`btn-mem-${i}`);
            if (!btn) continue;
            const mem = this.memories[i];
            btn.classList.toggle('populated', !!mem);
            btn.title = mem
                ? `Memory M${i + 1}: "${mem.name}" (click to load, drag to copy)`
                : `Memory M${i + 1} (Empty: drag a Part or Memory here)`;
        }
        const btnClear = document.getElementById('btn-mem-clear');
        if (btnClear) {
            btnClear.disabled = !this.memories.some(Boolean);
        }
    }

    clearMemories() {
        const hadMemories = this.memories.some(Boolean);
        this.memories = [null, null, null, null];
        this.saveMemories();
        this.updateMemoryUI();
        if (hadMemories) {
            this.app.showNotification('Cleared all patch memories (M1-M4)', 'info');
        }
    }

    async confirmClearMemories() {
        const count = this.memories.filter(Boolean).length;
        if (count === 0) return false;
        const confirmed = await this._confirmAction(
            'Clear All Patch Memories?',
            `Erase ${count} patch memor${count === 1 ? 'y' : 'ies'} (M1-M4)? This cannot be undone.`,
            'Clear All',
            'btn-danger'
        );
        if (!confirmed) return false;
        this.clearMemories();
        return true;
    }

    clearMemory(memIdx) {
        if (memIdx < 0 || memIdx >= 4 || !this.memories[memIdx]) return false;
        const name = this.memories[memIdx].name;
        this.memories[memIdx] = null;
        this.saveMemories();
        this.updateMemoryUI();
        this.app.showNotification(`Cleared Memory M${memIdx + 1} ("${name}")`, 'info');
        return true;
    }

    async confirmClearMemory(memIdx) {
        if (memIdx < 0 || memIdx >= 4 || !this.memories[memIdx]) return false;
        const mem = this.memories[memIdx];
        const confirmed = await this._confirmAction(
            `Clear Memory M${memIdx + 1}?`,
            `Erase Memory M${memIdx + 1} ("${mem.name}")? This cannot be undone.`,
            'Clear',
            'btn-danger'
        );
        if (!confirmed) return false;
        return this.clearMemory(memIdx);
    }

    loadMemoryToActivePart(memIdx) {
        if (memIdx < 0 || memIdx >= 4 || !this.memories[memIdx]) {
            this.app.showNotification(`Memory M${memIdx + 1} is empty. Drag a Part or Memory onto M${memIdx + 1} to store.`, 'info');
            return false;
        }
        const mem = this.memories[memIdx];
        const partLabel = this.app.activeSlot === 0 ? 'A' : 'B';
        this.app.replacePartWithRawData(this.app.activeSlot, mem.rawData, `Load M${memIdx + 1} into Part ${partLabel}`);
        this.app.showNotification(`Loaded Memory M${memIdx + 1} ("${mem.name}") into Part ${partLabel}`, 'success');
        return true;
    }

    async confirmStorePartInMemory(srcSlot, memIdx) {
        if (memIdx < 0 || memIdx >= 4) return false;
        const srcTimbre = srcSlot === 1 ? this.app.timbreB : this.app.timbreA;
        if (this.memories[memIdx]) {
            if (srcTimbre.isInit()) {
                return this.confirmClearMemory(memIdx);
            }
            const existing = this.memories[memIdx];
            const partLabel = srcSlot === 0 ? 'A' : 'B';
            const confirmed = await this._confirmAction(
                `Overwrite Memory M${memIdx + 1}?`,
                `Overwrite Memory M${memIdx + 1} ("${existing.name}") with Part ${partLabel} ("${srcTimbre.name}")? This cannot be undone.`,
                'Overwrite',
                'btn-warning'
            );
            if (!confirmed) return false;
        }
        return this.storePartInMemory(srcSlot, memIdx);
    }

    storePartInMemory(srcSlot, memIdx) {
        if (memIdx < 0 || memIdx >= 4) return false;
        const srcTimbre = srcSlot === 1 ? this.app.timbreB : this.app.timbreA;
        if (srcTimbre.isInit()) {
            this.memories[memIdx] = null;
            this.saveMemories();
            this.updateMemoryUI();
            this.app.showNotification(`Cleared Memory M${memIdx + 1}`, 'info');
            return true;
        }
        this.memories[memIdx] = new MM2Program(new Uint8Array(srcTimbre.rawData));
        this.saveMemories();
        this.updateMemoryUI();
        const partLabel = srcSlot === 0 ? 'A' : 'B';
        this.app.showNotification(`Stored Part ${partLabel} ("${srcTimbre.name}") in Memory M${memIdx + 1}`, 'success');
        return true;
    }

    async confirmCopyMemory(srcIdx, dstIdx) {
        if (srcIdx === dstIdx || srcIdx < 0 || srcIdx >= 4 || dstIdx < 0 || dstIdx >= 4) return false;
        const srcMem = this.memories[srcIdx];
        if (!srcMem) return false;
        if (this.memories[dstIdx]) {
            const existing = this.memories[dstIdx];
            const confirmed = await this._confirmAction(
                `Overwrite Memory M${dstIdx + 1}?`,
                `Overwrite Memory M${dstIdx + 1} ("${existing.name}") with Memory M${srcIdx + 1} ("${srcMem.name}")? This cannot be undone.`,
                'Overwrite',
                'btn-warning'
            );
            if (!confirmed) return false;
        }
        return this.copyMemory(srcIdx, dstIdx);
    }

    copyMemory(srcIdx, dstIdx) {
        if (srcIdx === dstIdx || srcIdx < 0 || srcIdx >= 4 || dstIdx < 0 || dstIdx >= 4) return false;
        const srcMem = this.memories[srcIdx];
        if (!srcMem) return false;
        this.memories[dstIdx] = new MM2Program(new Uint8Array(srcMem.rawData));
        this.saveMemories();
        this.updateMemoryUI();
        this.app.showNotification(`Copied Memory M${srcIdx + 1} ("${srcMem.name}") to M${dstIdx + 1}`, 'success');
        return true;
    }

    async addMemoryToCurrentBank(memIdx) {
        if (memIdx < 0 || memIdx >= 4 || !this.memories[memIdx]) return false;
        const bank = this.app.librarian && this.app.librarian.activeBank;
        if (!bank) return false;
        const mem = this.memories[memIdx];
        bank.addProgram(new MM2Program(new Uint8Array(mem.rawData)));
        await this.app.librarian.saveAllBanks();
        this.app.renderLibrarianBank();
        this.app.showNotification(`Added Memory M${memIdx + 1} ("${mem.name}") to "${bank.name}"`, 'success');
        return true;
    }

    wirePatchMemoryClearButton(clearBtn, clearHover) {
        this._wireClearDropButton(clearBtn, {
            onClick: () => this.confirmClearMemories(),
            getDrag: () => this._activeMemoryDrag,
            setDrag: (v) => { this._activeMemoryDrag = v; },
            dragKind: 'memory',
            count: 4,
            getSlots: () => this.memories,
            clearTip: (idx) => `Drop to clear Memory M${idx + 1}`,
            onClearSlot: (idx) => this.confirmClearMemory(idx),
            clearHover
        });
    }

    wireMemoryButtons(memButtons, clearHover) {
        this._wireMemorySlotButtons(memButtons, {
            getIndex: (btn, idx) => (btn.dataset && btn.dataset.mem !== undefined ? parseInt(btn.dataset.mem, 10) : idx),
            getSlots: () => this.memories,
            getDrag: () => this._activeMemoryDrag,
            setDrag: (v) => { this._activeMemoryDrag = v; },
            dragKind: 'memory',
            onClickSlot: (memIdx) => this.loadMemoryToActivePart(memIdx),
            getHoverTip: (active, memIdx) => {
                if (active.kind === 'memory' && active.index !== memIdx && this.memories[active.index]) {
                    return `Drop to copy Memory M${active.index + 1} to M${memIdx + 1}`;
                }
                if (active.kind === 'part') {
                    const srcTimbre = this.app.getTimbre(active.slot);
                    const srcLabel = active.slot === 0 ? 'A' : 'B';
                    if (srcTimbre && typeof srcTimbre.isInit === 'function' && srcTimbre.isInit()) {
                        return `Drop to clear Memory M${memIdx + 1}`;
                    }
                    return `Drop to store Part ${srcLabel} in Memory M${memIdx + 1}`;
                }
                return null;
            },
            onDropData: async (data, memIdx) => {
                if (data.kind === 'memory' && data.index !== memIdx) {
                    await this.confirmCopyMemory(data.index, memIdx);
                } else if (data.kind === 'part' && (data.slot === 0 || data.slot === 1)) {
                    await this.confirmStorePartInMemory(data.slot, memIdx);
                }
            },
            clearHover
        });
    }

    // -------------------------------------------------------------------------
    // Element Memories (19 element types × 12 slots)
    // -------------------------------------------------------------------------

    loadElementMemories() {
        this.elementMemories = MemoryManager.createEmptyElementMemories();
        const raw = this.app._readStorage(MemoryManager.ELEMENT_STORAGE_KEY);
        if (!raw) return;
        try {
            const parsed = JSON.parse(raw);
            if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
            const slotCount = MemoryManager.ELEMENT_SLOT_COUNT;
            for (const type of Object.keys(MemoryManager.ELEMENT_MEMORY_DEFS)) {
                const list = parsed[type];
                if (!Array.isArray(list)) continue;
                for (let i = 0; i < slotCount; i++) {
                    this.elementMemories[type][i] = MemoryManager.sanitizeElementSlot(type, list[i]);
                }
            }
        } catch (e) { }
    }

    saveElementMemories() {
        this.app._writeStorage(MemoryManager.ELEMENT_STORAGE_KEY, JSON.stringify(this.elementMemories));
    }

    getElementSlots(type) {
        return this.elementMemories[type] || null;
    }

    getPopulatedCount(type) {
        const slots = this.elementMemories[type];
        return Array.isArray(slots) ? slots.filter(Boolean).length : 0;
    }

    getElementLabel(type, targetIndex = 1) {
        const def = MemoryManager.ELEMENT_MEMORY_DEFS[type];
        if (!def) return type;
        if (def.indexed) {
            return `${def.noun} ${this._clampTargetIndex(type, targetIndex)}`;
        }
        return def.label;
    }

    captureElementData(type, targetIndex = 1, sourceTimbre = this.app.activeTimbre) {
        const def = MemoryManager.ELEMENT_MEMORY_DEFS[type];
        if (!def || !sourceTimbre) return null;
        const idx = this._clampTargetIndex(type, targetIndex);
        const paramMap = def.getParams(idx);
        const data = {};
        for (const [role, paramKey] of Object.entries(paramMap)) {
            data[role] = sourceTimbre.getValue(paramKey);
        }
        return data;
    }

    storeElementMemory(type, slotIdx, targetIndex = 1, opts = {}) {
        const def = MemoryManager.ELEMENT_MEMORY_DEFS[type];
        const slots = this.elementMemories[type];
        if (!def || !slots || slotIdx < 0 || slotIdx >= MemoryManager.ELEMENT_SLOT_COUNT) return false;
        const sourceTimbre = opts.sourceTimbre || this.app.activeTimbre;
        const data = this.captureElementData(type, targetIndex, sourceTimbre);
        if (!data) return false;

        const existing = slots[slotIdx];
        const rawName = opts.name !== undefined ? opts.name : (existing && existing.name ? existing.name : '');
        const name = typeof rawName === 'string' ? rawName.trim().slice(0, 32) : '';
        const entry = { data, savedAt: Date.now() };
        if (def.indexed) entry.sourceIndex = this._clampTargetIndex(type, targetIndex);
        if (name) entry.name = name;
        slots[slotIdx] = entry;

        this.saveElementMemories();
        this.updateElementMemoryIndicators();
        const label = this.getElementLabel(type, targetIndex);
        this.app.showNotification(`Saved ${label} to Slot ${slotIdx + 1}`, 'success');
        return true;
    }

    async confirmStoreElementMemory(type, slotIdx, targetIndex = 1, opts = {}) {
        const def = MemoryManager.ELEMENT_MEMORY_DEFS[type];
        const slots = this.elementMemories[type];
        if (!def || !slots || slotIdx < 0 || slotIdx >= MemoryManager.ELEMENT_SLOT_COUNT) return false;
        const existing = slots[slotIdx];
        if (existing) {
            const label = this.getElementLabel(type, targetIndex);
            const slotLabel = existing.name ? `"${existing.name}"` : `Slot ${slotIdx + 1}`;
            const confirmed = await this._confirmAction(
                `Overwrite ${def.label} Slot ${slotIdx + 1}?`,
                `Overwrite ${slotLabel} with current ${label} settings? This cannot be undone.`,
                'Overwrite',
                'btn-warning'
            );
            if (!confirmed) return false;
        }
        return this.storeElementMemory(type, slotIdx, targetIndex, opts);
    }

    renameElementMemory(type, slotIdx, name) {
        const slots = this.elementMemories[type];
        if (!slots || slotIdx < 0 || slotIdx >= MemoryManager.ELEMENT_SLOT_COUNT || !slots[slotIdx]) return '';
        const cleaned = typeof name === 'string' ? name.trim().slice(0, 32) : '';
        if (cleaned) {
            slots[slotIdx].name = cleaned;
        } else {
            delete slots[slotIdx].name;
        }
        this.saveElementMemories();
        return cleaned;
    }

    clearElementMemory(type, slotIdx) {
        const def = MemoryManager.ELEMENT_MEMORY_DEFS[type];
        const slots = this.elementMemories[type];
        if (!def || !slots || slotIdx < 0 || slotIdx >= MemoryManager.ELEMENT_SLOT_COUNT || !slots[slotIdx]) return false;
        slots[slotIdx] = null;
        this.saveElementMemories();
        this.updateElementMemoryIndicators();
        this.app.showNotification(`Cleared ${def.label} Slot ${slotIdx + 1}`, 'info');
        return true;
    }

    async confirmClearElementMemory(type, slotIdx) {
        const def = MemoryManager.ELEMENT_MEMORY_DEFS[type];
        const slots = this.elementMemories[type];
        if (!def || !slots || slotIdx < 0 || slotIdx >= MemoryManager.ELEMENT_SLOT_COUNT || !slots[slotIdx]) return false;
        const existing = slots[slotIdx];
        const slotLabel = existing.name ? `"${existing.name}"` : `Slot ${slotIdx + 1}`;
        const confirmed = await this._confirmAction(
            `Clear ${def.label} Slot ${slotIdx + 1}?`,
            `Erase ${slotLabel} from ${def.label} memory? This cannot be undone.`,
            'Clear',
            'btn-danger'
        );
        if (!confirmed) return false;
        return this.clearElementMemory(type, slotIdx);
    }

    async confirmLoadElementMemory(type, slotIdx, targetIndex = 1) {
        const def = MemoryManager.ELEMENT_MEMORY_DEFS[type];
        const slots = this.elementMemories[type];
        if (!def || !slots || slotIdx < 0 || slotIdx >= MemoryManager.ELEMENT_SLOT_COUNT) return false;
        const entry = slots[slotIdx];
        if (!entry || !entry.data) {
            this.app.showNotification(`${def.label} Slot ${slotIdx + 1} is empty.`, 'info');
            return false;
        }
        const idx = this._clampTargetIndex(type, targetIndex);
        const mismatch = type === 'osc' ? MemoryManager.getOscAlgorithmMismatch(entry, idx) : null;
        if (mismatch) {
            const confirmed = await this._confirmAction(
                mismatch.title,
                mismatch.message,
                'Load Anyway',
                'btn-warning'
            );
            if (!confirmed) return false;
        }
        return this.loadElementMemory(type, slotIdx, idx);
    }

    loadElementMemory(type, slotIdx, targetIndex = 1) {
        const def = MemoryManager.ELEMENT_MEMORY_DEFS[type];
        const slots = this.elementMemories[type];
        if (!def || !slots || slotIdx < 0 || slotIdx >= MemoryManager.ELEMENT_SLOT_COUNT) return false;
        const entry = slots[slotIdx];
        if (!entry || !entry.data) {
            this.app.showNotification(`${def.label} Slot ${slotIdx + 1} is empty.`, 'info');
            return false;
        }

        const idx = this._clampTargetIndex(type, targetIndex);
        const paramMap = def.getParams(idx);
        const targetLabel = this.getElementLabel(type, idx);
        const partLabel = this.app.activeSlot === 0 ? 'A' : 'B';
        const onChange = this.app.createOnChange();
        const mismatch = type === 'osc' ? MemoryManager.getOscAlgorithmMismatch(entry, idx) : null;

        if (type === 'mtx' && typeof this.app.clearMatrixSlotBypass === 'function') {
            this.app.clearMatrixSlotBypass(idx);
        } else if (type === 'mtx_group' && typeof this.app.resetMatrixBypass === 'function') {
            this.app.resetMatrixBypass();
        }

        this.app.beginUndoGroup(`Load ${def.label} Slot ${slotIdx + 1} into ${targetLabel} (Part ${partLabel})`);
        for (const [role, paramKey] of Object.entries(paramMap)) {
            if (entry.data[role] === undefined) continue;
            if (mismatch && role === 'algo') continue;
            const prevVal = this.app.activeTimbre.getValue(paramKey);
            let nextVal = entry.data[role];
            if (typeof clampTargetSectionValue === 'function') {
                nextVal = clampTargetSectionValue(type, role, idx, nextVal);
            } else if (type === 'osc' && role === 'algo' && idx === 1 && nextVal > 15) {
                nextVal = 15;
            }
            if (prevVal !== nextVal) {
                onChange(paramKey, nextVal, { isFinal: true, prevVal });
            }
        }
        this.app.endUndoGroup();
        this.app.refreshEditorControls();
        if (mismatch) {
            this.app.showNotification(mismatch.toast, 'warning');
        } else {
            this.app.showNotification(`Loaded ${def.label} Slot ${slotIdx + 1} into ${targetLabel}`, 'success');
        }
        return true;
    }

    updateElementMemoryIndicators(root = null) {
        if (typeof document === 'undefined') return;
        const scope = root && typeof root.querySelectorAll === 'function' ? root : document;
        if (!scope || typeof scope.querySelectorAll !== 'function') return;
        scope.querySelectorAll('.btn-memory-trigger').forEach((btn) => {
            const type = btn.getAttribute('data-memory-type');
            if (!type || !MemoryManager.ELEMENT_MEMORY_DEFS[type]) return;
            const count = this.getPopulatedCount(type);
            btn.classList.toggle('has-memories', count > 0);
            const baseTitle = btn.getAttribute('data-memory-base-title') || `${MemoryManager.ELEMENT_MEMORY_DEFS[type].label} memory slots`;
            btn.title = count > 0 ? `${baseTitle} (${count}/${MemoryManager.ELEMENT_SLOT_COUNT} saved)` : baseTitle;
            btn.setAttribute('aria-label', btn.title);
        });
    }

    _renderElementMemorySlots(container, type, targetIndex) {
        if (!container) return;
        container.innerHTML = '';
        const slots = this.elementMemories[type] || [];
        const def = MemoryManager.ELEMENT_MEMORY_DEFS[type];
        const countEl = typeof document !== 'undefined' ? document.getElementById('element-memory-count') : null;
        if (countEl) {
            const used = this.getPopulatedCount(type);
            countEl.textContent = `${used} of ${MemoryManager.ELEMENT_SLOT_COUNT} slots saved`;
        }

        for (let i = 0; i < MemoryManager.ELEMENT_SLOT_COUNT; i++) {
            const entry = slots[i];
            const isPopulated = !!entry;
            const summary = MemoryManager.summarizeElementSlot(type, entry);

            const slotEl = document.createElement('div');
            slotEl.className = `el-mem-slot${isPopulated ? ' populated' : ''}`;
            slotEl.setAttribute('data-mem-slot', String(i));

            const head = document.createElement('div');
            head.className = 'el-mem-slot-head';

            const badge = document.createElement('span');
            badge.className = 'el-mem-badge';
            badge.textContent = String(i + 1).padStart(2, '0');
            head.appendChild(badge);

            if (isPopulated) {
                const nameInput = document.createElement('input');
                nameInput.type = 'text';
                nameInput.className = 'el-mem-name-input';
                nameInput.maxLength = 32;
                nameInput.value = entry.name || '';
                nameInput.placeholder = summary;
                nameInput.title = `Name for ${def.label} Slot ${i + 1}`;
                nameInput.setAttribute('aria-label', `Name for ${def.label} Slot ${i + 1}`);
                nameInput.addEventListener('change', () => {
                    this.renameElementMemory(type, i, nameInput.value);
                });
                nameInput.addEventListener('keydown', (e) => {
                    if (e.key === 'Enter') {
                        e.preventDefault();
                        nameInput.blur();
                    }
                });
                head.appendChild(nameInput);
            } else {
                const emptyLabel = document.createElement('span');
                emptyLabel.className = 'el-mem-empty-label';
                emptyLabel.textContent = 'Empty slot';
                head.appendChild(emptyLabel);
            }

            slotEl.appendChild(head);

            const actions = document.createElement('div');
            actions.className = 'el-mem-actions';

            const saveBtn = document.createElement('button');
            saveBtn.type = 'button';
            saveBtn.className = `btn btn-sm ${isPopulated ? 'btn-subtle' : 'btn-secondary'}`;
            saveBtn.textContent = 'Save';
            saveBtn.setAttribute('data-slot-action', 'save');
            saveBtn.title = isPopulated
                ? `Overwrite Slot ${i + 1} with current ${this.getElementLabel(type, targetIndex)}`
                : `Save current ${this.getElementLabel(type, targetIndex)} to Slot ${i + 1}`;
            saveBtn.onclick = async () => {
                const ok = await this.confirmStoreElementMemory(type, i, targetIndex);
                if (ok && this._elementDialogState) {
                    this._renderElementMemorySlots(container, type, targetIndex);
                }
            };
            actions.appendChild(saveBtn);

            const loadBtn = document.createElement('button');
            loadBtn.type = 'button';
            loadBtn.className = 'btn btn-sm btn-primary';
            loadBtn.textContent = 'Load';
            loadBtn.setAttribute('data-slot-action', 'load');
            loadBtn.disabled = !isPopulated;
            loadBtn.title = isPopulated
                ? `Load Slot ${i + 1} into ${this.getElementLabel(type, targetIndex)}`
                : `Slot ${i + 1} is empty`;
            loadBtn.onclick = async () => {
                const ok = await this.confirmLoadElementMemory(type, i, targetIndex);
                if (ok) {
                    this.closeElementMemoryDialog();
                }
            };
            actions.appendChild(loadBtn);

            const clearBtn = document.createElement('button');
            clearBtn.type = 'button';
            clearBtn.className = 'btn-slot-icon btn-slot-clear';
            clearBtn.textContent = '✕';
            clearBtn.setAttribute('data-slot-action', 'clear');
            clearBtn.disabled = !isPopulated;
            clearBtn.title = isPopulated ? `Clear Slot ${i + 1}` : `Slot ${i + 1} is empty`;
            clearBtn.setAttribute('aria-label', clearBtn.title);
            clearBtn.onclick = async () => {
                const ok = await this.confirmClearElementMemory(type, i);
                if (ok && this._elementDialogState) {
                    this._renderElementMemorySlots(container, type, targetIndex);
                }
            };
            actions.appendChild(clearBtn);

            slotEl.appendChild(actions);
            container.appendChild(slotEl);
        }
    }

    openElementMemoryDialog(type, targetIndex = 1) {
        const def = MemoryManager.ELEMENT_MEMORY_DEFS[type];
        if (!def || typeof document === 'undefined') return false;
        const dialog = document.getElementById('element-memory-dialog');
        if (!dialog || dialog.open) return false;

        const idx = this._clampTargetIndex(type, targetIndex);
        const titleEl = document.getElementById('element-memory-title');
        const subtitleEl = document.getElementById('element-memory-subtitle');
        const slotsEl = document.getElementById('element-memory-slots');
        const closeBtn = document.getElementById('element-memory-close-btn');
        const closeTopBtn = document.getElementById('element-memory-close-top');

        const targetLabel = this.getElementLabel(type, idx);
        const partLabel = this.app.activeSlot === 0 ? 'A' : 'B';
        if (titleEl) titleEl.textContent = `${def.label} Memory`;
        if (subtitleEl) {
            subtitleEl.textContent = `Target: ${targetLabel} · Part ${partLabel}`;
        }

        this._renderElementMemorySlots(slotsEl, type, idx);

        const closeHandler = () => this.closeElementMemoryDialog();
        const dialogCloseHandler = () => this._cleanupElementMemoryDialog();
        const dialogClickHandler = (e) => {
            if (e.target === dialog) {
                this.closeElementMemoryDialog();
            }
        };

        this._elementDialogState = {
            type,
            targetIndex: idx,
            dialog,
            closeBtn,
            closeTopBtn,
            closeHandler,
            dialogCloseHandler,
            dialogClickHandler
        };

        if (closeBtn) closeBtn.onclick = closeHandler;
        if (closeTopBtn) closeTopBtn.onclick = closeHandler;
        if (typeof dialog.addEventListener === 'function') {
            dialog.addEventListener('close', dialogCloseHandler);
            dialog.addEventListener('click', dialogClickHandler);
        }

        if (typeof this.app._setGlobalShortcutsEnabled === 'function') {
            this.app._setGlobalShortcutsEnabled(false);
        }
        if (this.app.auditionKeyboard && typeof this.app.auditionKeyboard.setQwertyEnabled === 'function') {
            this.app.auditionKeyboard.setQwertyEnabled(false);
        }

        try {
            if (typeof dialog.showModal === 'function') {
                dialog.showModal();
            } else {
                dialog.open = true;
            }
        } catch (err) {
            this._cleanupElementMemoryDialog();
            return false;
        }
        return true;
    }

    closeElementMemoryDialog() {
        const state = this._elementDialogState;
        if (!state || !state.dialog) return;
        const dialog = state.dialog;
        if (typeof dialog.close === 'function' && dialog.open) {
            dialog.close();
        } else {
            dialog.open = false;
            this._cleanupElementMemoryDialog();
        }
    }

    _cleanupElementMemoryDialog() {
        const state = this._elementDialogState;
        if (!state) return;
        this._elementDialogState = null;

        if (state.closeBtn) state.closeBtn.onclick = null;
        if (state.closeTopBtn) state.closeTopBtn.onclick = null;
        if (state.dialog && typeof state.dialog.removeEventListener === 'function') {
            state.dialog.removeEventListener('close', state.dialogCloseHandler);
            state.dialog.removeEventListener('click', state.dialogClickHandler);
        }

        if (typeof this.app._setGlobalShortcutsEnabled === 'function') {
            this.app._setGlobalShortcutsEnabled(true);
        }
        if (this.app.auditionKeyboard && typeof this.app.auditionKeyboard.setQwertyEnabled === 'function') {
            this.app.auditionKeyboard.setQwertyEnabled(this.app.currentView !== 'wavetables');
        }
    }

    // -------------------------------------------------------------------------
    // Local Backup Export / Import (.mmate JSON)
    // -------------------------------------------------------------------------

    static getElementParamLabels(type) {
        const def = MemoryManager.ELEMENT_MEMORY_DEFS[type];
        if (!def) return {};
        const paramMap = def.getParams(1);
        const labels = {};
        for (const [role, paramKey] of Object.entries(paramMap)) {
            if (type === 'env' && role === 'vel') {
                labels[role] = 'Velocity Sensitivity (Env 1 VCA / Env 2 Filter)';
                continue;
            }
            const pDef = typeof PARAM_MAP !== 'undefined' ? PARAM_MAP.get(paramKey) : null;
            let text = pDef ? (pDef.title || pDef.label || paramKey) : paramKey;
            if (def.indexed) {
                text = text.replace(/^(Oscillator|Envelope|LFO|Mult Operator|Matrix)\s+1\s+/i, '');
            }
            labels[role] = text;
        }
        return labels;
    }

    exportMemoriesBackup() {
        const appVersion = typeof APP_VERSION !== 'undefined'
            ? APP_VERSION
            : (this.app && this.app.constructor && this.app.constructor.VERSION ? this.app.constructor.VERSION : '0.0.0');
        const catDef = typeof PARAM_MAP !== 'undefined' ? PARAM_MAP.get('LAY_CATEGORY') : null;
        const patchMemories = {};
        for (let i = 0; i < 4; i++) {
            const mem = this.memories[i];
            if (!mem) continue;
            const entry = {
                name: mem.name,
                category: mem.category,
                rawData: Array.from(mem.rawData)
            };
            if (catDef && Array.isArray(catDef.values) && catDef.values[mem.category] !== undefined) {
                entry.categoryLabel = catDef.values[mem.category];
            }
            patchMemories[`M${i + 1}`] = entry;
        }

        const elementMemories = {};
        const slotCount = MemoryManager.ELEMENT_SLOT_COUNT;
        for (const [type, def] of Object.entries(MemoryManager.ELEMENT_MEMORY_DEFS)) {
            const list = this.elementMemories[type] || [];
            const slots = {};
            for (let i = 0; i < slotCount; i++) {
                const rawSlot = list[i];
                if (!rawSlot || !rawSlot.data) continue;
                const slotKey = `slot${String(i + 1).padStart(2, '0')}`;
                const slotEntry = {};
                if (rawSlot.name) slotEntry.name = rawSlot.name;
                if (typeof rawSlot.savedAt === 'number' && Number.isFinite(rawSlot.savedAt)) {
                    slotEntry.savedAt = new Date(rawSlot.savedAt).toISOString();
                }
                if (def.indexed && rawSlot.sourceIndex !== undefined) {
                    slotEntry.sourceIndex = rawSlot.sourceIndex;
                    slotEntry.sourceElement = `${def.noun} ${rawSlot.sourceIndex}`;
                }
                slotEntry.data = { ...rawSlot.data };
                slots[slotKey] = slotEntry;
            }
            elementMemories[type] = {
                label: def.label,
                indexed: !!def.indexed,
                slotCount,
                params: MemoryManager.getElementParamLabels(type),
                slots
            };
        }

        return {
            format: MemoryManager.BACKUP_FORMAT,
            schemaVersion: MemoryManager.BACKUP_VERSION,
            appVersion,
            firmwareTarget: '3.1',
            exportedAt: new Date().toISOString(),
            patchMemories,
            elementMemories
        };
    }

    downloadMemoriesBackup() {
        if (typeof document === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') {
            return null;
        }
        const payload = this.exportMemoriesBackup();
        const json = JSON.stringify(payload, null, 2);
        const dateStamp = new Date().toISOString().slice(0, 10);
        const filename = `monstamate-memories-${dateStamp}${MemoryManager.BACKUP_EXTENSION}`;
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        setTimeout(() => {
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
        }, 100);
        this.app.showNotification(`Saved memory backup to ${filename}`, 'success');
        return filename;
    }

    parseMemoriesBackup(jsonText) {
        let raw;
        try {
            raw = JSON.parse(jsonText);
        } catch (err) {
            throw new Error('Selected file is not valid JSON.');
        }
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
            throw new Error('Invalid memory backup format.');
        }
        if (raw.format !== MemoryManager.BACKUP_FORMAT) {
            throw new Error('File is not a MonstaMate memory backup (.mmate).');
        }
        const schemaVersion = raw.schemaVersion;
        if (!Number.isInteger(schemaVersion) || schemaVersion < 1) {
            throw new Error('Memory backup is missing a valid schemaVersion.');
        }
        if (schemaVersion > MemoryManager.BACKUP_VERSION) {
            throw new Error(`Backup schema v${schemaVersion} is newer than this app supports (v${MemoryManager.BACKUP_VERSION}).`);
        }
        if (schemaVersion < MemoryManager.BACKUP_VERSION) {
            throw new Error(`Backup schema v${schemaVersion} is no longer supported (expected v${MemoryManager.BACKUP_VERSION} labeled dict format).`);
        }
        if (!raw.patchMemories || typeof raw.patchMemories !== 'object' || Array.isArray(raw.patchMemories)) {
            throw new Error('Invalid memory backup: patchMemories must be a dictionary keyed M1-M4.');
        }
        if (!raw.elementMemories || typeof raw.elementMemories !== 'object' || Array.isArray(raw.elementMemories)) {
            throw new Error('Invalid memory backup: elementMemories must be a dictionary keyed by element type.');
        }

        const patchMemories = [null, null, null, null];
        let patchCount = 0;
        for (let i = 0; i < 4; i++) {
            const entry = raw.patchMemories[`M${i + 1}`];
            const bytes = entry && typeof entry === 'object' && !Array.isArray(entry) ? entry.rawData : null;
            if (Array.isArray(bytes) && bytes.length === 216 && bytes.every((b) => Number.isInteger(b) && b >= 0 && b <= 255)) {
                patchMemories[i] = new MM2Program(new Uint8Array(bytes));
                patchCount++;
            }
        }

        const elementMemories = MemoryManager.createEmptyElementMemories();
        let elementCount = 0;
        const slotCount = MemoryManager.ELEMENT_SLOT_COUNT;
        for (const type of Object.keys(MemoryManager.ELEMENT_MEMORY_DEFS)) {
            const section = raw.elementMemories[type];
            if (!section || typeof section !== 'object' || Array.isArray(section)) continue;
            const slotsDict = section.slots;
            if (!slotsDict || typeof slotsDict !== 'object' || Array.isArray(slotsDict)) continue;
            for (let i = 0; i < slotCount; i++) {
                const slotKey = `slot${String(i + 1).padStart(2, '0')}`;
                const rawSlot = slotsDict[slotKey];
                if (!rawSlot || typeof rawSlot !== 'object' || Array.isArray(rawSlot)) continue;
                const normalized = { ...rawSlot };
                if (typeof rawSlot.savedAt === 'string') {
                    const ts = Date.parse(rawSlot.savedAt);
                    if (Number.isFinite(ts)) normalized.savedAt = ts;
                    else delete normalized.savedAt;
                }
                const sanitized = MemoryManager.sanitizeElementSlot(type, normalized);
                if (sanitized) {
                    elementMemories[type][i] = sanitized;
                    elementCount++;
                }
            }
        }

        return {
            schemaVersion,
            appVersion: typeof raw.appVersion === 'string' ? raw.appVersion : 'unknown',
            firmwareTarget: typeof raw.firmwareTarget === 'string' ? raw.firmwareTarget : '3.1',
            exportedAt: typeof raw.exportedAt === 'string' ? raw.exportedAt : null,
            patchMemories,
            elementMemories,
            patchCount,
            elementCount
        };
    }

    applyMemoriesBackup(parsed) {
        if (!parsed) return { patchCount: 0, elementCount: 0 };
        this.memories = parsed.patchMemories.map((m) => (m ? new MM2Program(new Uint8Array(m.rawData)) : null));
        this.elementMemories = MemoryManager.createEmptyElementMemories();
        for (const type of Object.keys(MemoryManager.ELEMENT_MEMORY_DEFS)) {
            const srcList = parsed.elementMemories[type] || [];
            for (let i = 0; i < MemoryManager.ELEMENT_SLOT_COUNT; i++) {
                this.elementMemories[type][i] = MemoryManager.sanitizeElementSlot(type, srcList[i]);
            }
        }
        this.saveMemories();
        this.saveElementMemories();
        this.updateMemoryUI();
        this.updateElementMemoryIndicators();
        return {
            patchCount: this.memories.filter(Boolean).length,
            elementCount: Object.values(this.elementMemories).reduce((sum, list) => sum + list.filter(Boolean).length, 0)
        };
    }

    async importMemoriesBackupFile(file) {
        if (!file) return false;
        let parsed;
        try {
            const text = await file.text();
            parsed = this.parseMemoriesBackup(text);
        } catch (err) {
            if (typeof this.app._alertDialog === 'function') {
                await this.app._alertDialog({
                    title: 'Invalid Memory Backup',
                    description: err.message
                });
            } else {
                this.app.showNotification(err.message, 'error');
            }
            return false;
        }

        const fileName = file.name || 'backup.mmate';
        const confirmed = await this._confirmAction(
            'Load Memory Backup?',
            `Restore ${parsed.elementCount} element memor${parsed.elementCount === 1 ? 'y' : 'ies'} and ${parsed.patchCount} patch memor${parsed.patchCount === 1 ? 'y' : 'ies'} from "${fileName}" (saved with v${parsed.appVersion})? This will replace your current saved memories.`,
            'Load Backup',
            'btn-warning'
        );
        if (!confirmed) return false;

        const counts = this.applyMemoriesBackup(parsed);
        this.app.showNotification(
            `Loaded ${counts.elementCount} element and ${counts.patchCount} patch memories from ${fileName}`,
            'success'
        );
        return true;
    }

    resetAllMemories() {
        const patchCount = this.memories.filter(Boolean).length;
        const elementCount = Object.values(this.elementMemories)
            .reduce((sum, list) => sum + list.filter(Boolean).length, 0);
        this.memories = [null, null, null, null];
        this.elementMemories = MemoryManager.createEmptyElementMemories();
        this.app._removeStorage('mm2_memories');
        this.app._removeStorage(MemoryManager.ELEMENT_STORAGE_KEY);
        this.updateMemoryUI();
        this.updateElementMemoryIndicators();
        this.app.showNotification('Cleared all patch and element memories', 'info');
        return { patchCount, elementCount };
    }

    async confirmResetAllMemories() {
        const patchCount = this.memories.filter(Boolean).length;
        const elementCount = Object.values(this.elementMemories)
            .reduce((sum, list) => sum + list.filter(Boolean).length, 0);
        if (patchCount === 0 && elementCount === 0) {
            this.app._removeStorage('mm2_memories');
            this.app._removeStorage(MemoryManager.ELEMENT_STORAGE_KEY);
            this.app.showNotification('No saved memories to clear', 'info');
            return false;
        }
        const confirmed = await this._confirmAction(
            'Reset All Memories?',
            `Erase ${elementCount} element memor${elementCount === 1 ? 'y' : 'ies'} and ${patchCount} patch memor${patchCount === 1 ? 'y' : 'ies'} from local storage? This cannot be undone.`,
            'Reset All',
            'btn-danger'
        );
        if (!confirmed) return false;
        this.resetAllMemories();
        return true;
    }
}

if (typeof window !== 'undefined') {
    window.MemoryManager = MemoryManager;
}
if (typeof globalThis !== 'undefined') {
    globalThis.MemoryManager = MemoryManager;
}
