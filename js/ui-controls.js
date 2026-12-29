/**
 * UI Controls for MicroMonsta 2 Editor
 * - Custom Rotary Knobs (SVG Arc, Dual-axis Drag & Wheel, Double/Right-click reset, Fine Shift, Click-to-Type, Keyboard Stepping)
 * - Select Dropdowns
 * - Interactive Real-Time Visualizers:
 *     * ADSR Envelope Curves (SVG)
 *     * Filter Frequency Response Curves (SVG)
 *     * LFO Waveform Previews (SVG)
 * - Section Drag-and-Drop Copying & Section Clipboard Menu (Copy, Paste, Reset, Smart Randomize)
 * - 16-Step Arpeggiator / Pattern Sequencer
 * - Interactive Audition Keyboard (Mouse, Touch, and Computer Keyboard QWERTY playback)
 */

// Single-Color Line-Drawing SVG Icons for UI Actions
const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl(tag, attrs = {}) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
        if (v !== undefined && v !== null) {
            el.setAttribute(k, String(v));
            if (k === 'class' && el.classList) {
                String(v).trim().split(/\s+/).filter(Boolean).forEach(c => {
                    if (!el.classList.contains(c)) el.classList.add(c);
                });
            }
        }
    }
    return el;
}

function svgIcon(inner) {
    return `<svg class="icon-line" viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
}

const ICON_COPY_SVG = svgIcon('<rect x="5" y="5" width="9" height="9" rx="1.5"></rect><path d="M11 2.5H3.5A1.5 1.5 0 0 0 2 4v7.5"></path>');
const ICON_PASTE_SVG = svgIcon('<path d="M5.5 3H4a1.5 1.5 0 0 0-1.5 1.5v9A1.5 1.5 0 0 0 4 15h8a1.5 1.5 0 0 0 1.5-1.5v-9A1.5 1.5 0 0 0 12 3h-1.5"></path><rect x="5.5" y="1" width="5" height="3" rx="1"></rect><path d="M8 7v5M5.5 9.5 8 12l2.5-2.5"></path>');
const ICON_MEMORY_SVG = svgIcon('<path d="M5.5 3H4a1.5 1.5 0 0 0-1.5 1.5v9A1.5 1.5 0 0 0 4 15h8a1.5 1.5 0 0 0 1.5-1.5v-9A1.5 1.5 0 0 0 12 3h-1.5"></path><rect x="5.5" y="1" width="5" height="3" rx="1"></rect>');
const ICON_RANDOM_SVG = svgIcon('<path d="M2 13h3.5l5-10H14M11.5 3H14v2.5M2 3h3.5l1.5 3M9 10l1.5 3H14M11.5 13H14v-2.5"></path>');
const ICON_RESET_SVG = svgIcon('<path d="M2.5 7.5A5.5 5.5 0 1 1 4 11.5"></path><path d="M2.5 3.5v4h4"></path>');

/**
 * Creates a clipboard icon button that opens the reusable 12-slot element memory dialog.
 */
function createMemoryIconButton({ type, getIndex = null, label = '', title = '', onClick = null }) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn-slot-icon btn-memory-trigger';
    btn.setAttribute('data-memory-type', type);
    const resolveIdx = () => (typeof getIndex === 'function' ? getIndex() : (getIndex ?? 1));
    const initIdx = resolveIdx();
    if (getIndex !== null) {
        btn.setAttribute('data-memory-index', String(initIdx));
    }
    const baseTitle = title || `${label || type} memory slots`;
    btn.setAttribute('data-memory-base-title', baseTitle);
    btn.title = baseTitle;
    btn.setAttribute('aria-label', baseTitle);
    btn.innerHTML = ICON_MEMORY_SVG;
    btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const idx = resolveIdx();
        if (onClick) {
            onClick(type, idx);
        } else if (typeof window !== 'undefined' && window.app && typeof window.app.openElementMemoryDialog === 'function') {
            window.app.openElementMemoryDialog(type, idx);
        }
    });
    return btn;
}

/**
 * Resolves a program reference which can be either an MM2Program instance or a dynamic provider function
 */
function resolveProgram(program) {
    return typeof program === 'function' ? program() : program;
}

function createVisualizerBox(className, title, viewBox, dataAttr) {
    const container = document.createElement('div');
    container.className = `visualizer-box ${className}`;
    container.title = title;
    if (dataAttr) {
        container.setAttribute(dataAttr[0], dataAttr[1]);
    }
    const svg = svgEl('svg', { viewBox, class: 'visualizer-svg' });
    container.appendChild(svg);
    return { container, svg };
}

function createSvgGradient(id, topOpacity, botOpacity) {
    const defs = svgEl('defs');
    const grad = svgEl('linearGradient', { id, x1: '0%', y1: '0%', x2: '0%', y2: '100%' });
    grad.appendChild(svgEl('stop', { offset: '0%', 'stop-color': 'var(--accent-active)', 'stop-opacity': topOpacity }));
    grad.appendChild(svgEl('stop', { offset: '100%', 'stop-color': 'var(--accent-active)', 'stop-opacity': botOpacity }));
    defs.appendChild(grad);
    return defs;
}

function createVisualizerGrid(lines) {
    const group = svgEl('g', { class: 'visualizer-grid', 'aria-hidden': 'true' });
    for (const [x1, y1, x2, y2] of lines) {
        group.appendChild(svgEl('line', { x1, y1, x2, y2 }));
    }
    return group;
}

function withChangeGroup(onChangeCallback, label, fn) {
    if (onChangeCallback && typeof onChangeCallback.beginGroup === 'function') {
        onChangeCallback.beginGroup(label);
    }
    try {
        return fn();
    } finally {
        if (onChangeCallback && typeof onChangeCallback.endGroup === 'function') {
            onChangeCallback.endGroup();
        }
    }
}

/**
 * Runs a grouped batch of parameter writes against `program` with undo/change notifications.
 */
function commitBatch(program, label, writeFn, onChangeCallback) {
    const prog = resolveProgram(program);
    if (!prog) return false;
    withChangeGroup(onChangeCallback, label, () => {
        const setParam = (key, val) => {
            const prevVal = prog.getValue(key);
            prog.setValue(key, val);
            if (onChangeCallback) onChangeCallback(key, val, { isFinal: true, prevVal });
        };
        writeFn(setParam, prog);
    });
    return true;
}

function clampTargetSectionValue(sectionType, role, targetIndex, val) {
    if (sectionType === 'osc' && role === 'algo' && targetIndex === 1 && val > 15) {
        return 15;
    }
    return val;
}

function getParamBounds(def) {
    const min = def.min ?? 0;
    const max = def.max ?? (def.values ? def.values.length - 1 : 127);
    const range = Math.max(1, Math.abs(max - min));
    return { min, max, range };
}

function toDisplayNumber(def, val) {
    if (!def) return val;
    if (def.displayOffset) return val + def.displayOffset;
    if (def.offset && def.offset > 0) return val - def.offset;
    return val;
}

function fromDisplayNumber(def, num) {
    if (!def) return num;
    if (def.displayOffset) return num - def.displayOffset;
    if (def.offset && def.offset > 0) return num + def.offset;
    return num;
}

function initParamControl(paramKey, program, className, customDef = null) {
    const def = customDef || PARAM_MAP.get(paramKey);
    const container = document.createElement('div');
    const getProg = () => resolveProgram(program);
    if (!def) {
        return { def: null, container, getProg };
    }
    container.className = className;
    container.setAttribute('data-param', paramKey);
    return { def, container, getProg };
}

function commitParamValue(getProg, paramKey, val, cb, meta = { isFinal: true }) {
    const prog = getProg();
    const prevVal = prog ? prog.getValue(paramKey) : val;
    if (prog) {
        prog.setValue(paramKey, val);
    }
    if (cb) cb(paramKey, val, { prevVal, ...meta });
    return prevVal;
}

function bindResetActions(el, resetFn, isDisabledFn) {
    el.addEventListener('dblclick', (e) => {
        if (isDisabledFn && isDisabledFn()) return;
        e.preventDefault();
        resetFn();
    });
    el.addEventListener('contextmenu', (e) => {
        if (isDisabledFn && isDisabledFn()) return;
        e.preventDefault();
        resetFn();
    });
}

function createDebouncedCommitter(getProg, paramKey, onChangeCallback, delayMs = 350) {
    let timer = null;
    let startVal = null;
    return {
        begin(curVal) {
            if (startVal === null) startVal = curVal;
            return startVal;
        },
        schedule() {
            clearTimeout(timer);
            timer = setTimeout(() => {
                const prog = getProg();
                const finalVal = prog ? prog.getValue(paramKey) : startVal;
                if (startVal !== null && finalVal !== startVal && onChangeCallback) {
                    onChangeCallback(paramKey, finalVal, { isFinal: true, prevVal: startVal });
                }
                startVal = null;
            }, delayMs);
        }
    };
}

function startWindowPointerDrag(onMove, onEnd) {
    if (typeof window === 'undefined') return;
    const finish = (e) => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', finish);
        window.removeEventListener('pointercancel', finish);
        onEnd(e);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
}

function attachInlineValueEditor({
    triggerEl,
    def,
    min,
    max,
    getProg,
    paramKey,
    onChangeCallback,
    refresh,
    inputClassName,
    inputType = 'text',
    shouldOpen
}) {
    let activeCancel = null;
    triggerEl.addEventListener('click', (e) => {
        e.stopPropagation();
        if (shouldOpen && !shouldOpen(e)) return;
        if (triggerEl.querySelector('input')) return;

        const prog = getProg();
        const defaultFallback = def.default ?? min;
        const initialVal = prog ? prog.getValue(paramKey) : defaultFallback;

        const input = document.createElement('input');
        input.type = inputType;
        input.className = inputClassName;
        if (inputType === 'number') {
            input.min = toDisplayNumber(def, min);
            input.max = toDisplayNumber(def, max);
        }
        input.value = def.parseDisplay ? formatParamDisplay(def, initialVal) : String(toDisplayNumber(def, initialVal));

        triggerEl.textContent = '';
        triggerEl.appendChild(input);
        if (input.focus) input.focus();
        if (input.select) input.select();

        let closed = false;
        const closeEditor = ({ shouldCommit = false, restoreInitial = false } = {}) => {
            if (closed) return;
            closed = true;
            activeCancel = null;
            if (shouldCommit) {
                let targetVal = null;
                if (typeof def.parseDisplay === 'function') {
                    const customParsed = def.parseDisplay(input.value.trim());
                    if (customParsed !== null && !isNaN(customParsed)) {
                        targetVal = Math.min(max, Math.max(min, customParsed));
                    }
                } else {
                    const parsedNum = parseInt(input.value.trim(), 10);
                    if (!isNaN(parsedNum)) {
                        targetVal = Math.min(max, Math.max(min, fromDisplayNumber(def, parsedNum)));
                    }
                }
                if (targetVal !== null) {
                    const currentProg = getProg();
                    if (currentProg && targetVal !== initialVal) {
                        currentProg.setValue(paramKey, targetVal);
                        if (onChangeCallback) onChangeCallback(paramKey, targetVal, { isFinal: true, prevVal: initialVal });
                    }
                }
            } else if (restoreInitial) {
                const currentProg = getProg();
                if (currentProg && currentProg.getValue(paramKey) !== initialVal) {
                    currentProg.setValue(paramKey, initialVal);
                    if (onChangeCallback) onChangeCallback(paramKey, initialVal, { isInterim: true, prevVal: initialVal });
                }
            }
            if (input.parentNode === triggerEl && triggerEl.removeChild) {
                triggerEl.removeChild(input);
            } else {
                triggerEl.innerHTML = '';
            }
            refresh();
        };

        activeCancel = () => closeEditor();
        const commit = () => closeEditor({ shouldCommit: true });

        input.addEventListener('keydown', (ev) => {
            if (ev.key === 'Enter') {
                ev.preventDefault();
                commit();
            } else if (ev.key === 'Escape') {
                ev.preventDefault();
                closeEditor({ restoreInitial: true });
            } else if (inputType === 'text' && ['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft', 'Home', 'End'].includes(ev.key)) {
                ev.preventDefault();
                ev.stopPropagation();
                const currentProg = getProg();
                const cur = currentProg ? currentProg.getValue(paramKey) : initialVal;
                let nextVal;
                if (ev.key === 'Home') {
                    nextVal = min;
                } else if (ev.key === 'End') {
                    nextVal = max;
                } else {
                    const delta = (ev.key === 'ArrowUp' || ev.key === 'ArrowRight') ? 1 : -1;
                    nextVal = Math.min(Math.max(cur + delta, min), max);
                }
                if (currentProg && nextVal !== cur) {
                    currentProg.setValue(paramKey, nextVal);
                    if (onChangeCallback) onChangeCallback(paramKey, nextVal, { isInterim: true, prevVal: initialVal });
                    refresh();
                }
                input.value = def.parseDisplay ? formatParamDisplay(def, nextVal) : String(toDisplayNumber(def, nextVal));
                if (input.select) input.select();
            } else if (inputType === 'text' && !def.parseDisplay) {
                const allowsNegative = toDisplayNumber(def, min) < 0;
                const isAllowedChar = ev.key === '-' ? allowsNegative : /^[0-9+]$/.test(ev.key);
                if (!ev.ctrlKey && !ev.metaKey && !['Backspace', 'Delete', 'Tab'].includes(ev.key) && !isAllowedChar) {
                    ev.preventDefault();
                }
            }
        });
        input.addEventListener('blur', commit);
    });
    return () => {
        if (activeCancel) activeCancel();
    };
}

function createToggleButtonElement({ label, title, className = 'btn-param-toggle', id, showStateBadge = true, initialOn = false }) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    if (id) button.id = id;
    if (title) button.title = title;

    const labelSpan = document.createElement('span');
    labelSpan.className = 'toggle-label';
    labelSpan.textContent = label;
    button.appendChild(labelSpan);

    let stateSpan = null;
    if (showStateBadge) {
        stateSpan = document.createElement('span');
        stateSpan.className = 'toggle-state-badge';
        button.appendChild(stateSpan);
    }

    const setOn = (isOn) => {
        const active = !!isOn;
        button.setAttribute('aria-pressed', active ? 'true' : 'false');
        button.classList.toggle('active', active);
        if (stateSpan) stateSpan.textContent = active ? 'ON' : 'OFF';
    };
    setOn(initialOn);

    return { button, stateSpan, setOn };
}

function makeIndexedGroupSection(baseDef) {
    return {
        count: 1,
        getParams: () => {
            const params = {};
            for (let i = 1; i <= baseDef.count; i++) {
                for (const [role, paramKey] of Object.entries(baseDef.getParams(i))) {
                    params[`${role}${i}`] = paramKey;
                }
            }
            return params;
        },
        randomize: (program) => {
            const res = {};
            for (let i = 1; i <= baseDef.count; i++) {
                Object.assign(res, baseDef.randomize(program, i));
            }
            return res;
        }
    };
}

// Section definitions for modular copying, clipboard, and smart randomization
const SECTION_DEFINITIONS = {
    osc: {
        count: 3,
        getParams: (idx) => ({
            algo: `OSC${idx}_ALGO`,
            shape: `OSC${idx}_SHAPE`,
            tune: `OSC${idx}_TUNE`,
            finetune: `OSC${idx}_FINETUNE`,
            mix: `MIX_OSC${idx}`
        }),
        randomize: (program, idx) => {
            const maxAlgo = idx === 1 ? 15 : 59;
            return {
                [`OSC${idx}_ALGO`]: Math.floor(Math.random() * (maxAlgo + 1)),
                [`OSC${idx}_SHAPE`]: Math.floor(Math.random() * 128),
                [`OSC${idx}_TUNE`]: 64 + (Math.floor(Math.random() * 5) - 2) * 12,
                [`OSC${idx}_FINETUNE`]: 64 + Math.floor(Math.random() * 11) - 5,
                [`MIX_OSC${idx}`]: Math.floor(Math.random() * 64) + 64
            };
        }
    },
    env: {
        count: 3,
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
        },
        randomize: (program, idx) => {
            const res = {
                [`ENV${idx}_ATK`]: Math.floor(Math.random() * 70),
                [`ENV${idx}_DCY`]: Math.floor(Math.random() * 90) + 10,
                [`ENV${idx}_SUS`]: Math.floor(Math.random() * 128),
                [`ENV${idx}_REL`]: Math.floor(Math.random() * 90) + 10,
                [`ENV${idx}_RESET`]: Math.random() > 0.5 ? 1 : 0
            };
            if (idx === 1) res.ENV1_VCA_VEL_SENS = Math.floor(Math.random() * 90);
            if (idx === 2) res.ENV2_FLT_VEL_SENS = Math.floor(Math.random() * 90);
            return res;
        }
    },
    lfo: {
        count: 3,
        getParams: (idx) => ({
            wave: `LFO${idx}_WAVE`,
            speed: `LFO${idx}_SPEED`,
            mode: `LFO${idx}_MODE`
        }),
        randomize: (program, idx) => ({
            [`LFO${idx}_WAVE`]: Math.floor(Math.random() * 19),
            [`LFO${idx}_SPEED`]: Math.floor(Math.random() * 80) + 20,
            [`LFO${idx}_MODE`]: Math.floor(Math.random() * 4)
        })
    },
    flt: {
        count: 1,
        getParams: () => ({
            algo: 'FILTER_ALGO',
            freq: 'FILTER_FREQ',
            reso: 'FILTER_RESO',
            env2: 'FILTER_ENV2',
            track: 'FILTER_TRACKING',
            fm: 'FILTER_FM',
            char: 'FILTER_CHARACTER'
        }),
        randomize: () => ({
            FILTER_ALGO: Math.floor(Math.random() * 8),
            FILTER_FREQ: Math.floor(Math.random() * 210) + 30,
            FILTER_RESO: Math.floor(Math.random() * 85),
            FILTER_ENV2: Math.floor(Math.random() * 120) + 68,
            FILTER_TRACKING: Math.floor(Math.random() * 100),
            FILTER_FM: Math.floor(Math.random() * 50)
        })
    },
    mtx: {
        count: 12,
        getParams: (idx) => ({
            src: `MTX${idx}_SRC`,
            dst: `MTX${idx}_DST`,
            amt: `MTX${idx}_AMT`
        }),
        randomize: (program, idx) => ({
            [`MTX${idx}_SRC`]: Math.floor(Math.random() * 46) + 1,
            [`MTX${idx}_DST`]: Math.floor(Math.random() * 44) + 1,
            [`MTX${idx}_AMT`]: 128 + (Math.floor(Math.random() * 140) - 70)
        })
    },
    mult: {
        count: 2,
        getParams: (idx) => ({
            a: `MULT_A${idx}`,
            b: `MULT_B${idx}`
        }),
        randomize: (program, idx) => ({
            [`MULT_A${idx}`]: Math.floor(Math.random() * 43),
            [`MULT_B${idx}`]: Math.floor(Math.random() * 43)
        })
    },
    arp_step: {
        count: 16,
        getParams: (idx) => {
            const numStr = idx.toString().padStart(2, '0');
            return {
                mode: `ARP_PTN_STEP${numStr}`,
                mod: `ARP_PTN_STEP_MOD${numStr}`
            };
        }
    },
    fx: {
        count: 1,
        getParams: () => ({
            dlyType: 'DLY_TYPE',
            dlyTime: 'DLY_PARAM1',
            dlyFeed: 'DLY_PARAM2',
            dlySend: 'DLY_PARAM3',
            revDecay: 'REV_PARAM1',
            revMod: 'REV_PARAM2',
            revSend: 'REV_PARAM3',
            chorus: 'IFX_CHORUS',
            eq: 'IFX_EQ',
            morph: 'MORPH_KNOB'
        }),
        randomize: () => ({
            DLY_TYPE: Math.floor(Math.random() * 7),
            DLY_PARAM1: Math.floor(Math.random() * 135),
            DLY_PARAM2: Math.floor(Math.random() * 80) + 15,
            DLY_PARAM3: Math.floor(Math.random() * 70),
            REV_PARAM1: Math.floor(Math.random() * 90) + 20,
            REV_PARAM2: Math.floor(Math.random() * 80),
            REV_PARAM3: Math.floor(Math.random() * 70),
            IFX_CHORUS: Math.floor(Math.random() * 4),
            IFX_EQ: 128 + Math.floor(Math.random() * 40) - 20
        })
    }
};
SECTION_DEFINITIONS.lfo_group = makeIndexedGroupSection(SECTION_DEFINITIONS.lfo);
SECTION_DEFINITIONS.mtx_group = makeIndexedGroupSection(SECTION_DEFINITIONS.mtx);

let currentSectionClipboard = null;

function getSectionClipboard() {
    return currentSectionClipboard;
}

function copySectionToClipboard(sectionType, sectionIndex, program) {
    program = resolveProgram(program);
    const def = SECTION_DEFINITIONS[sectionType];
    if (!def || !program) return null;
    const params = def.getParams(sectionIndex);
    const data = {};
    for (const [role, paramKey] of Object.entries(params)) {
        data[role] = program.getValue(paramKey);
    }
    currentSectionClipboard = {
        sectionType,
        sourceIndex: sectionIndex,
        data,
        timestamp: Date.now()
    };
    return currentSectionClipboard;
}

function pasteSectionFromClipboard(targetType, targetIndex, program, onChangeCallback) {
    if (!currentSectionClipboard || currentSectionClipboard.sectionType !== targetType) return false;
    const def = SECTION_DEFINITIONS[targetType];
    if (!def) return false;
    const dstParams = def.getParams(targetIndex);

    return commitBatch(program, `Paste ${targetType.toUpperCase()} ${targetIndex}`, (setParam) => {
        for (const [role, val] of Object.entries(currentSectionClipboard.data)) {
            const dstKey = dstParams[role];
            if (dstKey) {
                setParam(dstKey, clampTargetSectionValue(targetType, role, targetIndex, val));
            }
        }
    }, onChangeCallback);
}

function copySection(sourceType, sourceIndex, targetType, targetIndex, program, onChangeCallback) {
    if (sourceType !== targetType) return false;
    const def = SECTION_DEFINITIONS[sourceType];
    if (!def) return false;

    const srcParams = def.getParams(sourceIndex);
    const dstParams = def.getParams(targetIndex);
    const typeLabel = sourceType === 'arp_step' ? 'Step' : sourceType.toUpperCase();

    return commitBatch(program, `Copy ${typeLabel} ${sourceIndex}->${targetIndex}`, (setParam, prog) => {
        for (const [role, srcKey] of Object.entries(srcParams)) {
            const dstKey = dstParams[role];
            if (dstKey && srcKey) {
                const val = clampTargetSectionValue(sourceType, role, targetIndex, prog.getValue(srcKey));
                setParam(dstKey, val);
            }
        }
    }, onChangeCallback);
}

function resetSectionToInit(sectionType, sectionIndex, program, onChangeCallback) {
    const def = SECTION_DEFINITIONS[sectionType];
    if (!def) return;
    const params = def.getParams(sectionIndex);
    const initProgram = (sectionType === 'mtx_group' && typeof MM2Program !== 'undefined') ? new MM2Program() : null;

    commitBatch(program, `Reset ${sectionType.toUpperCase()} ${sectionIndex}`, (setParam) => {
        for (const paramKey of Object.values(params)) {
            const pDef = PARAM_MAP.get(paramKey);
            if (pDef) {
                const defVal = initProgram ? initProgram.getValue(paramKey) : (pDef.default ?? 0);
                setParam(paramKey, defVal);
            }
        }
    }, onChangeCallback);
}

function randomizeSection(sectionType, sectionIndex, program, onChangeCallback) {
    const prog = resolveProgram(program);
    const def = SECTION_DEFINITIONS[sectionType];
    if (!def || !def.randomize || !prog) return;
    const randomized = def.randomize(prog, sectionIndex);

    commitBatch(prog, `Randomize ${sectionType.toUpperCase()} ${sectionIndex}`, (setParam) => {
        for (const [paramKey, val] of Object.entries(randomized)) {
            setParam(paramKey, val);
        }
    }, onChangeCallback);
}

function parseLightDarkPair(val) {
    const prefix = 'light-dark(';
    if (!val || !val.startsWith(prefix) || !val.endsWith(')')) return null;
    const inner = val.slice(prefix.length, -1);
    let depth = 0;
    for (let i = 0; i < inner.length; i++) {
        const ch = inner[i];
        if (ch === '(') depth++;
        else if (ch === ')') depth--;
        else if (ch === ',' && depth === 0) {
            return {
                light: inner.slice(0, i).trim(),
                dark: inner.slice(i + 1).trim()
            };
        }
    }
    return null;
}

function getEffectiveColorScheme() {
    if (typeof document !== 'undefined' && typeof document.querySelector === 'function') {
        const meta = document.querySelector('meta[name="color-scheme"]');
        const content = meta && meta.content ? meta.content.trim() : '';
        if (content === 'light' || content === 'dark') return content;
    }
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
        const mql = window.matchMedia('(prefers-color-scheme: dark)');
        if (mql && typeof mql.matches === 'boolean') {
            return mql.matches ? 'dark' : 'light';
        }
    }
    return 'dark';
}

function readCssToken(name, fallback) {
    if (typeof window === 'undefined' || typeof getComputedStyle !== 'function' || typeof document === 'undefined' || !document.documentElement) {
        return fallback;
    }
    const val = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    if (!val) return fallback;
    const pair = parseLightDarkPair(val);
    if (pair) {
        return getEffectiveColorScheme() === 'light' ? pair.light : pair.dark;
    }
    return val;
}

const KNOB_START_RAD = (135 * Math.PI) / 180;
const KNOB_END_RAD = (405 * Math.PI) / 180;
const KNOB_SPAN_RAD = (270 * Math.PI) / 180;
const KNOB_CENTER_RAD = (270 * Math.PI) / 180;

function drawKnobCanvas(canvas, ctx, { val, min, range, isLarge, isSmall, isBipolar, isActive, color }) {
    if (!ctx) return;
    const clampedNorm = Math.min(Math.max((val - min) / range, 0), 1);
    const w = canvas.width;
    const h = canvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const trackWidth = isLarge ? 6 : (isSmall ? 4.5 : 5);
    const r = (w / 2) - 8;

    const discFill = readCssToken('--bg-card-inner', '#181a1f');
    const discRing = readCssToken('--knob-disc-ring', 'rgba(255, 255, 255, 0.08)');
    const trackColor = readCssToken('--border-color', '#2e333d');
    const centerMarkColor = readCssToken('--text-muted', '#8b96a6');
    const defaultBipolar = readCssToken('--accent-cyan', '#00d2ff');
    const defaultUnipolar = readCssToken('--accent-orange', '#f58a33');

    ctx.clearRect(0, 0, w, h);

    // 1. Flat Matte Inner Disc (high-contrast backdrop for centered readout)
    const discR = Math.max(4, r - trackWidth - 2);
    ctx.beginPath();
    ctx.arc(cx, cy, discR, 0, Math.PI * 2);
    ctx.fillStyle = discFill;
    ctx.fill();
    ctx.strokeStyle = discRing;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 2. Outer Track Arc (from 135 deg to 405 deg, 270 deg span)
    const curRad = KNOB_START_RAD + clampedNorm * KNOB_SPAN_RAD;
    ctx.lineWidth = trackWidth;
    ctx.lineCap = 'round';
    ctx.strokeStyle = trackColor;
    ctx.beginPath();
    ctx.arc(cx, cy, r, KNOB_START_RAD, KNOB_END_RAD, false);
    ctx.stroke();

    // 3. Active Gauge Arc (Audiothingies orange or cyan for bipolar / mod)
    const gaugeColor = color || (isBipolar ? defaultBipolar : defaultUnipolar);
    ctx.strokeStyle = gaugeColor;

    if (isBipolar) {
        ctx.beginPath();
        ctx.arc(cx + Math.cos(KNOB_CENTER_RAD) * r, cy + Math.sin(KNOB_CENTER_RAD) * r, 2.2, 0, Math.PI * 2);
        ctx.fillStyle = centerMarkColor;
        ctx.fill();

        if (Math.abs(curRad - KNOB_CENTER_RAD) > 0.02) {
            ctx.beginPath();
            ctx.arc(cx, cy, r, Math.min(KNOB_CENTER_RAD, curRad), Math.max(KNOB_CENTER_RAD, curRad), false);
            ctx.stroke();
        }
    } else if (clampedNorm > 0.01) {
        ctx.beginPath();
        ctx.arc(cx, cy, r, KNOB_START_RAD, curRad, false);
        ctx.stroke();
    }

    // 4. Machined Encoder Pointer Notch + Ring Dot at Current Value
    const notchOuterR = Math.max(2, discR - 1.5);
    const notchInnerR = Math.max(1, discR - (isLarge ? 7 : 5));
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(curRad) * notchInnerR, cy + Math.sin(curRad) * notchInnerR);
    ctx.lineTo(cx + Math.cos(curRad) * notchOuterR, cy + Math.sin(curRad) * notchOuterR);
    ctx.strokeStyle = gaugeColor;
    ctx.lineWidth = isLarge ? 2.2 : 1.8;
    ctx.lineCap = 'round';
    ctx.stroke();

    const dotX = cx + Math.cos(curRad) * r;
    const dotY = cy + Math.sin(curRad) * r;
    const dotR = isActive
        ? (isLarge ? 5.2 : (isSmall ? 4.0 : 4.6))
        : (isLarge ? 4.2 : (isSmall ? 3.2 : 3.8));

    if (ctx.save) ctx.save();
    ctx.beginPath();
    ctx.arc(dotX, dotY, dotR, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = gaugeColor;
    ctx.stroke();
    if (ctx.restore) ctx.restore();
}

function attachKnobPointerDrag({
    container,
    canvas,
    valueEl,
    dialWrap,
    paramKey,
    bounds,
    getProg,
    onChangeCallback,
    drawKnob,
    resetToDefault,
    isDisabled,
    setSuppressNextClick
}) {
    const { min, max, range } = bounds;
    let startX = 0;
    let startY = 0;
    let startVal = 0;
    let isDragging = false;
    let hasDragged = false;

    const onPointerMove = (e) => {
        if (!isDragging) return;
        if (!hasDragged && Math.hypot(e.clientX - startX, e.clientY - startY) > 3) {
            hasDragged = true;
        }
        const delta = (startY - e.clientY) + (e.clientX - startX);
        const sensitivity = (e.shiftKey || e.ctrlKey) ? 0.001 : 0.005;
        const newVal = Math.min(Math.max(Math.round(startVal + delta * sensitivity * range), min), max);

        const prog = getProg();
        if (prog && newVal !== prog.getValue(paramKey)) {
            prog.setValue(paramKey, newVal);
            drawKnob();
            if (onChangeCallback) onChangeCallback(paramKey, newVal, { isInterim: true, prevVal: startVal });
        }
    };

    const onPointerUp = () => {
        if (!isDragging) return;
        isDragging = false;
        if (hasDragged) {
            setSuppressNextClick(true);
            setTimeout(() => setSuppressNextClick(false), 0);
        }
        dialWrap.classList.remove('active');
        drawKnob();

        const prog = getProg();
        const finalVal = prog ? prog.getValue(paramKey) : startVal;
        if (finalVal !== startVal && onChangeCallback) {
            onChangeCallback(paramKey, finalVal, { isFinal: true, prevVal: startVal });
        }
        if (typeof container.blur === 'function') container.blur();
    };

    const onPointerDown = (e) => {
        if (isDisabled() || e.button === 2) return;
        if (e.target && e.target.tagName === 'INPUT') return;
        if (typeof document !== 'undefined' && document.activeElement &&
            document.activeElement.classList && document.activeElement.classList.contains('knob-value-input') &&
            document.activeElement !== e.target) {
            document.activeElement.blur();
        }
        e.preventDefault();
        if (e.altKey && e.button === 0) {
            setSuppressNextClick(true);
            setTimeout(() => setSuppressNextClick(false), 0);
            resetToDefault();
            return;
        }
        startX = e.clientX;
        startY = e.clientY;
        const prog = getProg();
        startVal = prog ? prog.getValue(paramKey) : 0;
        isDragging = true;
        hasDragged = false;
        dialWrap.classList.add('active');
        drawKnob();
        startWindowPointerDrag(onPointerMove, onPointerUp);
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    valueEl.addEventListener('pointerdown', onPointerDown);
}

function attachDebouncedStepping({ container, valueEl, paramKey, bounds, getProg, onChangeCallback, drawKnob, isDisabled }) {
    const { min, max, range } = bounds;
    const wheelCommitter = createDebouncedCommitter(getProg, paramKey, onChangeCallback);
    const keyCommitter = createDebouncedCommitter(getProg, paramKey, onChangeCallback);

    const stepValue = (prog, delta, committer, scheduleIfUnchanged) => {
        const cur = prog.getValue(paramKey);
        const startVal = committer.begin(cur);
        const newVal = Math.min(max, Math.max(min, cur + delta));
        if (newVal !== cur) {
            prog.setValue(paramKey, newVal);
            drawKnob();
            if (onChangeCallback) onChangeCallback(paramKey, newVal, { isInterim: true, prevVal: startVal });
            committer.schedule();
        } else if (scheduleIfUnchanged) {
            committer.schedule();
        }
    };

    container.addEventListener('wheel', (e) => {
        if (isDisabled()) return;
        e.preventDefault();
        const step = (e.shiftKey || e.ctrlKey) ? 1 : Math.max(1, Math.round(range / 64));
        const dir = e.deltaY < 0 ? 1 : -1;
        const prog = getProg();
        if (prog) {
            stepValue(prog, dir * step, wheelCommitter, true);
        }
        if (typeof container.blur === 'function') container.blur();
    }, { passive: false });

    container.addEventListener('keydown', (e) => {
        if (isDisabled()) return;
        if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT')) return;
        if (valueEl.querySelector('input')) return;
        const prog = getProg();
        if (!prog) return;

        let delta = 0;
        if (['ArrowUp', 'ArrowRight', '+', '='].includes(e.key)) delta = 1;
        else if (['ArrowDown', 'ArrowLeft', '-', '_'].includes(e.key)) delta = -1;

        if (delta !== 0) {
            e.preventDefault();
            stepValue(prog, delta, keyCommitter, false);
        } else if (e.key === 'Home' || e.key === 'End') {
            e.preventDefault();
            const target = e.key === 'Home' ? min : max;
            const cur = prog.getValue(paramKey);
            if (cur !== target) {
                commitParamValue(getProg, paramKey, target, onChangeCallback, { isFinal: true, prevVal: cur });
                drawKnob();
            }
        }
    });
}

/**
 * Creates an interactive rotary knob element
 */
function createKnob(paramKey, program, onChangeCallback, opts = {}) {
    const { def, container, getProg } = initParamControl(paramKey, program, '', opts.def || null);
    if (!def) {
        console.warn(`Cannot create knob for unknown parameter: ${paramKey}`);
        container.textContent = paramKey;
        return container;
    }

    const isLarge = !!opts.large;
    const isSmall = !!opts.small;
    container.className = `knob-container ${isLarge ? 'knob-large' : ''} ${isSmall ? 'knob-small' : ''}`;
    container.setAttribute('tabindex', '0');
    container.title = `${def.title || def.label || paramKey} (Default: ${formatParamDisplay(def, def.default ?? 0)}) • Double-click/Right-click/Alt/Opt-click to reset • Click value to type`;

    const bounds = getParamBounds(def);
    const { min, max, range } = bounds;
    // Offset-based params only draw from center when the offset lies inside the range.
    // Ranges that end at the offset (e.g. -12..0 pitch bend down) behave like unipolar knobs.
    const offsetIsRelative = !!(def.offset && def.offset >= max);
    const isBipolar = (min < 0) || (def.offset && def.offset > 0 && !offsetIsRelative);

    const dialWrap = document.createElement('div');
    dialWrap.className = 'knob-dial';

    const size = isLarge ? 58 : (isSmall ? 38 : 44);
    const canvas = document.createElement('canvas');
    canvas.className = 'knob-canvas';
    canvas.width = size * 2; // 2x Retina resolution
    canvas.height = size * 2;
    canvas.style.width = `${size}px`;
    canvas.style.height = `${size}px`;
    dialWrap.appendChild(canvas);

    const labelEl = document.createElement('div');
    labelEl.className = 'knob-label';
    labelEl.textContent = def.label || paramKey;

    const valueEl = document.createElement('div');
    valueEl.className = 'knob-value editable';
    valueEl.title = 'Click to enter exact value • Double-click/Right-click/Alt/Opt-click to reset';
    dialWrap.appendChild(valueEl);

    container.appendChild(dialWrap);
    container.appendChild(labelEl);

    const ctx = canvas.getContext ? canvas.getContext('2d') : null;

    function drawKnob() {
        const prog = getProg();
        const val = prog ? prog.getValue(paramKey) : (def.default ?? 0);
        drawKnobCanvas(canvas, ctx, {
            val,
            min,
            range,
            isLarge,
            isSmall,
            isBipolar,
            isActive: dialWrap.classList.contains('active'),
            color: opts.color
        });
        if (!valueEl.querySelector('input')) {
            valueEl.textContent = formatParamDisplay(def, val);
        }
    }

    let isDisabled = false;
    let suppressNextClick = false;
    let cancelInlineEdit = () => {};

    function resetToDefault() {
        cancelInlineEdit();
        const defVal = def.default ?? (isBipolar ? (def.offset ?? min) : min);
        const prog = getProg();
        if (prog && prog.getValue(paramKey) !== defVal) {
            commitParamValue(getProg, paramKey, defVal, onChangeCallback);
            drawKnob();
        }
        if (typeof container.blur === 'function') container.blur();
    }

    attachKnobPointerDrag({
        container,
        canvas,
        valueEl,
        dialWrap,
        paramKey,
        bounds,
        getProg,
        onChangeCallback,
        drawKnob,
        resetToDefault,
        isDisabled: () => isDisabled,
        setSuppressNextClick: (v) => { suppressNextClick = v; }
    });

    attachDebouncedStepping({
        container,
        valueEl,
        paramKey,
        bounds,
        getProg,
        onChangeCallback,
        drawKnob,
        isDisabled: () => isDisabled
    });

    bindResetActions(container, resetToDefault, () => isDisabled);

    cancelInlineEdit = attachInlineValueEditor({
        triggerEl: valueEl,
        def,
        min,
        max,
        getProg,
        paramKey,
        onChangeCallback,
        refresh: drawKnob,
        inputClassName: 'knob-value-input',
        inputType: 'text',
        shouldOpen: (e) => {
            if (isDisabled) return false;
            if (suppressNextClick) {
                suppressNextClick = false;
                return false;
            }
            if (e.altKey) {
                resetToDefault();
                return false;
            }
            return true;
        }
    });

    container.setDisabled = (disabled) => {
        isDisabled = !!disabled;
        container.classList.toggle('is-disabled', isDisabled);
        container.setAttribute('aria-disabled', isDisabled ? 'true' : 'false');
        container.setAttribute('tabindex', isDisabled ? '-1' : '0');
        valueEl.classList.toggle('editable', !isDisabled);
    };

    container.refresh = drawKnob;
    drawKnob();

    return container;
}

/**
 * Creates a toggle button bound to a binary On/Off parameter
 */
function createToggleButton(paramKey, program, onChangeCallback) {
    const { def, container, getProg } = initParamControl(paramKey, program, 'toggle-container');
    if (!def) return container;

    const { button, setOn } = createToggleButtonElement({
        label: def.label || paramKey,
        title: `${def.title || def.label || paramKey} (Click to toggle)`,
        showStateBadge: true
    });

    function updateVisual() {
        const prog = getProg();
        if (prog) {
            setOn(prog.getValue(paramKey) === 1);
        }
    }

    button.addEventListener('click', (e) => {
        e.preventDefault();
        const prog = getProg();
        if (prog) {
            const next = prog.getValue(paramKey) === 1 ? 0 : 1;
            commitParamValue(getProg, paramKey, next, onChangeCallback);
            updateVisual();
        }
        if (typeof button.blur === 'function') button.blur();
    });

    container.appendChild(button);
    container.refresh = updateVisual;
    updateVisual();

    return container;
}

function renderBipolarFill(fillBar, val, min, max, center) {
    const diff = val - center;
    if (diff > 0) {
        const widthPct = Math.min(1, Math.max(0, diff / (max - center))) * 50;
        fillBar.style.left = '50%';
        fillBar.style.width = `${widthPct}%`;
        fillBar.className = 'bipolar-fill fill-pos';
    } else if (diff < 0) {
        const widthPct = Math.min(1, Math.max(0, (center - val) / (center - min))) * 50;
        fillBar.style.left = `${50 - widthPct}%`;
        fillBar.style.width = `${widthPct}%`;
        fillBar.className = 'bipolar-fill fill-neg';
    } else {
        fillBar.style.left = '50%';
        fillBar.style.width = '0%';
        fillBar.className = 'bipolar-fill';
    }
    return diff;
}

/**
 * Creates a bidirectional bipolar slider (-99 to +99) bound to a parameter (e.g. MTX AMT)
 */
function createBipolarSlider(paramKey, program, onChangeCallback, opts = {}) {
    const { def, container, getProg } = initParamControl(paramKey, program, 'bipolar-slider-container');
    if (!def) return container;

    const min = def.min ?? 29;
    const max = def.max ?? 227;
    const center = def.offset ?? 128;
    const defaultVal = def.default ?? center;

    const label = document.createElement('span');
    label.className = 'bipolar-label';
    label.textContent = opts.label ?? (def.label || 'Amt');
    label.title = def.title || paramKey;

    const trackWrap = document.createElement('div');
    trackWrap.className = 'bipolar-track-wrap';

    const track = document.createElement('div');
    track.className = 'bipolar-track';

    const zeroMark = document.createElement('div');
    zeroMark.className = 'bipolar-zero-mark';
    track.appendChild(zeroMark);

    const fillBar = document.createElement('div');
    fillBar.className = 'bipolar-fill';
    track.appendChild(fillBar);

    const rangeInput = document.createElement('input');
    rangeInput.type = 'range';
    rangeInput.className = 'bipolar-range';
    rangeInput.min = min;
    rangeInput.max = max;
    rangeInput.step = 1;
    rangeInput.value = defaultVal;
    rangeInput.title = `${def.title || paramKey} • Double/right-click to center (0)`;

    trackWrap.appendChild(track);
    trackWrap.appendChild(rangeInput);

    const valDisplay = document.createElement('span');
    valDisplay.className = 'bipolar-val editable';
    valDisplay.title = 'Click to type exact value (-99 to +99)';

    container.appendChild(label);
    container.appendChild(trackWrap);
    container.appendChild(valDisplay);

    function updateVisual() {
        const prog = getProg();
        const val = prog ? prog.getValue(paramKey) : defaultVal;
        rangeInput.value = val;
        const diff = renderBipolarFill(fillBar, val, min, max, center);
        valDisplay.textContent = diff > 0 ? `+${diff}` : `${diff}`;
    }

    let startVal = null;

    rangeInput.addEventListener('pointerdown', () => {
        const prog = getProg();
        startVal = prog ? prog.getValue(paramKey) : parseInt(rangeInput.value, 10);
    });

    rangeInput.addEventListener('input', () => {
        const val = parseInt(rangeInput.value, 10);
        const prog = getProg();
        if (startVal === null) {
            startVal = prog ? prog.getValue(paramKey) : val;
        }
        if (prog) prog.setValue(paramKey, val);
        updateVisual();
        if (onChangeCallback) onChangeCallback(paramKey, val, { isInterim: true, prevVal: startVal });
    });

    const commitSlider = () => {
        const val = parseInt(rangeInput.value, 10);
        if (startVal !== null && val !== startVal && onChangeCallback) {
            onChangeCallback(paramKey, val, { isFinal: true, prevVal: startVal });
        }
        startVal = null;
    };
    rangeInput.addEventListener('change', commitSlider);
    rangeInput.addEventListener('pointerup', commitSlider);

    bindResetActions(rangeInput, () => {
        const prog = getProg();
        if (prog && prog.getValue(paramKey) !== center) {
            commitParamValue(getProg, paramKey, center, onChangeCallback);
            updateVisual();
        }
    });

    attachInlineValueEditor({
        triggerEl: valDisplay,
        def: { ...def, offset: center, displayOffset: undefined },
        min,
        max,
        getProg,
        paramKey,
        onChangeCallback,
        refresh: updateVisual,
        inputClassName: 'bipolar-val-input',
        inputType: 'number'
    });

    container.refresh = updateVisual;
    updateVisual();

    return container;
}

/**
 * Creates a select dropdown bound to a parameter
 */
function createSelect(paramKey, program, onChangeCallback, opts = {}) {
    const { def, container, getProg } = initParamControl(paramKey, program, 'select-container');
    if (!def) return container;

    // Auto-promote binary On/Off dropdowns to clean toggle buttons
    if (def.values && def.values.length === 2 && def.values[0] === 'Off' && def.values[1] === 'On') {
        return createToggleButton(paramKey, program, onChangeCallback);
    }

    const label = document.createElement('label');
    label.className = 'control-label';
    label.textContent = def.label || paramKey;
    label.title = def.title || paramKey;

    const select = document.createElement('select');
    select.className = 'control-select';

    const { min, max } = getParamBounds(def);
    const optionNodes = [];

    if (def.values && def.values.length > 0) {
        const groups = Array.isArray(opts.groups) ? opts.groups : null;
        if (groups && groups.length > 0) {
            const grouped = new Set();
            groups.forEach(g => {
                for (let idx = g.start; idx <= g.end; idx++) grouped.add(idx);
            });
            def.values.forEach((valText, idx) => {
                if (!grouped.has(idx)) {
                    const opt = document.createElement('option');
                    opt.value = idx;
                    opt.textContent = valText;
                    select.appendChild(opt);
                    optionNodes[idx] = opt;
                }
            });
            groups.forEach(g => {
                const og = document.createElement('optgroup');
                og.label = g.label;
                for (let idx = g.start; idx <= g.end && idx < def.values.length; idx++) {
                    const opt = document.createElement('option');
                    opt.value = idx;
                    opt.textContent = def.values[idx];
                    og.appendChild(opt);
                    optionNodes[idx] = opt;
                }
                select.appendChild(og);
            });
        } else {
            def.values.forEach((valText, idx) => {
                const opt = document.createElement('option');
                opt.value = idx;
                opt.textContent = valText;
                select.appendChild(opt);
                optionNodes[idx] = opt;
            });
        }
    } else {
        for (let i = min; i <= max; i++) {
            const opt = document.createElement('option');
            opt.value = i;
            opt.textContent = formatParamDisplay(def, i);
            select.appendChild(opt);
            optionNodes.push(opt);
        }
    }

    let isDisabled = false;

    function updateVisual() {
        const prog = getProg();
        if (prog) {
            select.value = prog.getValue(paramKey);
        }
    }

    const commitSelectValue = (val) => commitParamValue(getProg, paramKey, val, onChangeCallback);

    select.addEventListener('change', () => {
        if (isDisabled) return;
        commitSelectValue(parseInt(select.value, 10));
        if (typeof select.blur === 'function') select.blur();
    });

    select.addEventListener('keydown', (e) => {
        if (isDisabled || e.metaKey || e.ctrlKey || e.altKey) return;
        let delta = 0;
        if (e.key === 'ArrowDown' || e.key === 'ArrowRight') delta = 1;
        else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') delta = -1;
        if (!delta) return;

        e.preventDefault();
        const optList = select.options ? Array.from(select.options) : optionNodes.filter(Boolean);
        if (optList.length === 0) return;

        const curStr = String(select.value);
        let curIdx = optList.findIndex(o => String(o.value) === curStr);
        if (curIdx === -1) curIdx = 0;

        let nextIdx = curIdx + delta;
        while (nextIdx >= 0 && nextIdx < optList.length && optList[nextIdx].disabled) {
            nextIdx += delta;
        }
        if (nextIdx >= 0 && nextIdx < optList.length && nextIdx !== curIdx) {
            const nextVal = parseInt(optList[nextIdx].value, 10);
            select.value = String(nextVal);
            commitSelectValue(nextVal);
        }
    });

    container.appendChild(label);
    container.appendChild(select);
    container.refresh = updateVisual;
    container.updateOptionLabels = (labels) => {
        if (!Array.isArray(labels)) return;
        for (let i = 0; i < optionNodes.length && i < labels.length; i++) {
            if (optionNodes[i] && labels[i] !== undefined) {
                optionNodes[i].textContent = labels[i];
            }
        }
        updateVisual();
    };
    container.setDisabled = (disabled) => {
        isDisabled = !!disabled;
        container.classList.toggle('is-disabled', isDisabled);
        container.setAttribute('aria-disabled', isDisabled ? 'true' : 'false');
        select.disabled = isDisabled;
    };
    updateVisual();

    return container;
}

let activeOscAlgoMenuClose = null;

function _parseWavetableOptionName(rawLabel, slotIdx) {
    const str = rawLabel !== undefined && rawLabel !== null ? String(rawLabel).trim() : '';
    if (!str) return '';
    const wtCode = `WT${String(slotIdx + 1).padStart(2, '0')}`;
    const stripped = str.replace(new RegExp(`^${wtCode}\\s*[·\\-:]\\s*`, 'i'), '').trim();
    return stripped || str;
}

/**
 * Creates a grouped algorithm menu picker for Oscillators 1, 2, and 3.
 * Shows the 12 VA algorithms at the top level, followed by 4 FM algorithms on
 * Oscillator 1 or a single Wavetable submenu item on Oscillators 2 and 3.
 */
function createOscAlgoSelect(paramKey, program, onChangeCallback) {
    const { def, container, getProg } = initParamControl(paramKey, program, 'select-container osc-algo-picker');
    if (!def) return container;

    const hasWavetables = paramKey === 'OSC2_ALGO' || paramKey === 'OSC3_ALGO';
    const VA_COUNT = 12;
    const WT_COUNT = 48;
    const labels = Array.isArray(def.values) ? [...def.values] : [];
    const totalCount = labels.length || (hasWavetables ? VA_COUNT + WT_COUNT : 16);

    const label = document.createElement('label');
    label.className = 'control-label';
    label.textContent = def.label || paramKey;
    label.title = def.title || paramKey;

    const wrap = document.createElement('div');
    wrap.className = 'osc-algo-dropdown-wrap';

    const triggerBtn = document.createElement('button');
    triggerBtn.type = 'button';
    triggerBtn.className = 'control-select osc-algo-trigger';
    triggerBtn.setAttribute('aria-haspopup', 'menu');
    triggerBtn.setAttribute('aria-expanded', 'false');
    triggerBtn.setAttribute('aria-label', def.title || paramKey);

    const triggerText = document.createElement('span');
    triggerText.className = 'osc-algo-trigger-text';
    const triggerCaret = document.createElement('span');
    triggerCaret.className = 'osc-algo-trigger-caret';
    triggerCaret.setAttribute('aria-hidden', 'true');
    triggerCaret.textContent = '▾';
    triggerBtn.appendChild(triggerText);
    triggerBtn.appendChild(triggerCaret);

    const menu = document.createElement('div');
    menu.className = 'osc-algo-menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', def.title || 'Oscillator Algorithm');

    let isDisabled = false;
    let isMenuOpen = false;
    let isSubmenuOpen = false;

    const topButtons = [];
    const wtButtons = [];
    const wtNameSpans = [];
    let wtTriggerBtn = null;
    let wtActiveBadge = null;
    let submenu = null;
    let submenuCount = null;

    const commitAlgoValue = (val) => {
        commitParamValue(getProg, paramKey, val, onChangeCallback);
        updateVisual();
    };

    const setSubmenuOpen = (open) => {
        if (!hasWavetables || !submenu || !wtTriggerBtn) return;
        const nextOpen = !!open && isMenuOpen;
        isSubmenuOpen = nextOpen;
        submenu.classList.toggle('open', nextOpen);
        wtTriggerBtn.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
        if (nextOpen) {
            submenu.classList.remove('align-left');
            if (typeof menu.getBoundingClientRect === 'function' && typeof window !== 'undefined' && typeof window.innerWidth === 'number') {
                const menuRect = menu.getBoundingClientRect();
                if (menuRect && menuRect.right + 230 > window.innerWidth - 8) {
                    submenu.classList.add('align-left');
                }
            }
            const prog = getProg();
            const curVal = prog ? prog.getValue(paramKey) : (def.default || 0);
            if (curVal >= VA_COUNT) {
                const activeOpt = wtButtons[curVal - VA_COUNT];
                if (activeOpt && typeof activeOpt.scrollIntoView === 'function') {
                    activeOpt.scrollIntoView({ block: 'nearest' });
                }
            }
        }
    };

    const closeMenu = () => {
        if (!isMenuOpen && !isSubmenuOpen) return;
        isSubmenuOpen = false;
        isMenuOpen = false;
        if (submenu) submenu.classList.remove('open');
        menu.classList.remove('open');
        if (wtTriggerBtn) wtTriggerBtn.setAttribute('aria-expanded', 'false');
        triggerBtn.setAttribute('aria-expanded', 'false');
        if (activeOscAlgoMenuClose === closeMenu) {
            activeOscAlgoMenuClose = null;
        }
        if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
            window.removeEventListener('click', handleOutsideClick);
        }
    };

    const handleOutsideClick = (e) => {
        const target = e && e.target;
        if (target && typeof wrap.contains === 'function' && wrap.contains(target)) return;
        closeMenu();
    };

    const openMenu = () => {
        if (isDisabled) return;
        if (activeOscAlgoMenuClose && activeOscAlgoMenuClose !== closeMenu) {
            activeOscAlgoMenuClose();
        }
        if (typeof activeSectionMenuClose === 'function') {
            activeSectionMenuClose();
        }
        if (typeof document !== 'undefined' && typeof document.querySelectorAll === 'function') {
            document.querySelectorAll('.card-dropdown-menu.open').forEach(m => m.classList.remove('open'));
        }
        isMenuOpen = true;
        menu.classList.add('open');
        triggerBtn.setAttribute('aria-expanded', 'true');
        if (hasWavetables) setSubmenuOpen(false);
        activeOscAlgoMenuClose = closeMenu;
        if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
            window.addEventListener('click', handleOutsideClick);
        }
    };

    const appendTopLevelItem = (idx) => {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'osc-algo-item';
        item.setAttribute('role', 'menuitemradio');
        item.setAttribute('aria-checked', 'false');
        item.setAttribute('data-algo-value', String(idx));
        item.textContent = labels[idx] !== undefined ? labels[idx] : String(idx);
        item.addEventListener('mouseenter', () => {
            if (isSubmenuOpen) setSubmenuOpen(false);
        });
        item.addEventListener('click', (e) => {
            if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
            if (isDisabled) return;
            commitAlgoValue(idx);
            closeMenu();
        });
        menu.appendChild(item);
        topButtons[idx] = item;
    };

    for (let idx = 0; idx < Math.min(VA_COUNT, totalCount); idx++) {
        appendTopLevelItem(idx);
    }

    const divider = document.createElement('div');
    divider.className = 'menu-divider';
    divider.setAttribute('role', 'separator');
    menu.appendChild(divider);

    if (hasWavetables) {
        const wtRowWrap = document.createElement('div');
        wtRowWrap.className = 'osc-algo-wt-row';

        wtTriggerBtn = document.createElement('button');
        wtTriggerBtn.type = 'button';
        wtTriggerBtn.className = 'osc-algo-item osc-algo-wt-trigger';
        wtTriggerBtn.setAttribute('role', 'menuitem');
        wtTriggerBtn.setAttribute('aria-haspopup', 'menu');
        wtTriggerBtn.setAttribute('aria-expanded', 'false');

        const wtTriggerLabel = document.createElement('span');
        wtTriggerLabel.className = 'osc-algo-wt-trigger-label';
        wtTriggerLabel.textContent = 'Wavetable';

        wtActiveBadge = document.createElement('span');
        wtActiveBadge.className = 'osc-algo-wt-active-badge';
        wtActiveBadge.textContent = '';

        const wtArrow = document.createElement('span');
        wtArrow.className = 'osc-algo-submenu-arrow';
        wtArrow.setAttribute('aria-hidden', 'true');
        wtArrow.textContent = '▸';

        wtTriggerBtn.appendChild(wtTriggerLabel);
        wtTriggerBtn.appendChild(wtActiveBadge);
        wtTriggerBtn.appendChild(wtArrow);

        submenu = document.createElement('div');
        submenu.className = 'osc-algo-submenu';
        submenu.setAttribute('role', 'menu');
        submenu.setAttribute('aria-label', 'Wavetables');

        const submenuHeader = document.createElement('div');
        submenuHeader.className = 'osc-algo-submenu-header';
        const submenuTitle = document.createElement('span');
        submenuTitle.className = 'osc-algo-submenu-title';
        submenuTitle.textContent = 'Wavetables';
        submenuCount = document.createElement('span');
        submenuCount.className = 'osc-algo-submenu-count';
        submenuCount.textContent = String(WT_COUNT);
        submenuHeader.appendChild(submenuTitle);
        submenuHeader.appendChild(submenuCount);
        submenu.appendChild(submenuHeader);

        const submenuList = document.createElement('div');
        submenuList.className = 'osc-algo-submenu-list';

        for (let slotIdx = 0; slotIdx < WT_COUNT; slotIdx++) {
            const algoVal = VA_COUNT + slotIdx;
            const wtCode = `WT${String(slotIdx + 1).padStart(2, '0')}`;
            const optBtn = document.createElement('button');
            optBtn.type = 'button';
            optBtn.className = 'osc-algo-wt-option';
            optBtn.setAttribute('role', 'menuitemradio');
            optBtn.setAttribute('aria-checked', 'false');
            optBtn.setAttribute('data-algo-value', String(algoVal));
            optBtn.setAttribute('data-wt-slot', String(slotIdx));

            const codeSpan = document.createElement('span');
            codeSpan.className = 'osc-algo-wt-code';
            codeSpan.textContent = wtCode;

            const nameSpan = document.createElement('span');
            nameSpan.className = 'osc-algo-wt-name';
            nameSpan.textContent = _parseWavetableOptionName(labels[algoVal], slotIdx);

            optBtn.appendChild(codeSpan);
            optBtn.appendChild(nameSpan);

            optBtn.addEventListener('click', (e) => {
                if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
                if (isDisabled || optBtn.disabled) return;
                commitAlgoValue(algoVal);
                closeMenu();
            });

            submenuList.appendChild(optBtn);
            wtButtons.push(optBtn);
            wtNameSpans.push(nameSpan);
        }

        submenu.appendChild(submenuList);

        wtTriggerBtn.addEventListener('mouseenter', () => {
            if (isMenuOpen) setSubmenuOpen(true);
        });

        wtTriggerBtn.addEventListener('click', (e) => {
            if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
            if (!isMenuOpen) return;
            setSubmenuOpen(!isSubmenuOpen);
        });

        wtTriggerBtn.addEventListener('keydown', (e) => {
            if (e.key === 'ArrowRight' || e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                if (isMenuOpen) setSubmenuOpen(true);
            } else if (e.key === 'Escape') {
                e.preventDefault();
                if (isSubmenuOpen) setSubmenuOpen(false);
                else closeMenu();
            }
        });

        submenu.addEventListener('keydown', (e) => {
            if (e.key === 'ArrowLeft' || e.key === 'Escape') {
                e.preventDefault();
                if (e.stopPropagation) e.stopPropagation();
                setSubmenuOpen(false);
            }
        });

        wtRowWrap.appendChild(wtTriggerBtn);
        wtRowWrap.appendChild(submenu);
        menu.appendChild(wtRowWrap);
    } else {
        for (let idx = VA_COUNT; idx < totalCount; idx++) {
            appendTopLevelItem(idx);
        }
    }

    function updateVisual() {
        const prog = getProg();
        const rawVal = prog ? prog.getValue(paramKey) : (def.default !== undefined ? def.default : 0);
        const val = typeof rawVal === 'number' ? rawVal : parseInt(rawVal, 10) || 0;
        const displayLabel = labels[val] !== undefined ? labels[val] : String(val);
        const isWt = hasWavetables && val >= VA_COUNT;
        const isFm = !hasWavetables && val >= VA_COUNT;

        triggerText.textContent = displayLabel;
        triggerBtn.title = displayLabel || def.title || paramKey;
        triggerBtn.classList.toggle('is-wavetable', isWt);
        triggerBtn.classList.toggle('is-fm', isFm);

        topButtons.forEach((btn, idx) => {
            if (!btn) return;
            const selected = idx === val;
            btn.classList.toggle('is-selected', selected);
            btn.setAttribute('aria-checked', selected ? 'true' : 'false');
        });

        if (hasWavetables && wtTriggerBtn && wtActiveBadge) {
            wtTriggerBtn.classList.toggle('is-selected', isWt);
            wtActiveBadge.textContent = isWt ? `WT${String(val - VA_COUNT + 1).padStart(2, '0')}` : '';

            wtButtons.forEach((btn, slotIdx) => {
                const selected = (VA_COUNT + slotIdx) === val;
                btn.classList.toggle('is-selected', selected);
                btn.setAttribute('aria-checked', selected ? 'true' : 'false');
            });
        }
    }

    const selectValue = (nextVal) => {
        if (isDisabled) return false;
        const idx = parseInt(nextVal, 10);
        if (Number.isNaN(idx) || idx < 0 || idx >= totalCount) return false;
        commitAlgoValue(idx);
        return true;
    };

    const stepAlgorithm = (delta) => {
        const prog = getProg();
        const curVal = prog ? prog.getValue(paramKey) : (def.default || 0);
        let nextIdx = curVal + delta;
        while (nextIdx >= 0 && nextIdx < totalCount) {
            if (hasWavetables && nextIdx >= VA_COUNT && wtButtons[nextIdx - VA_COUNT] && wtButtons[nextIdx - VA_COUNT].disabled) {
                nextIdx += delta;
                continue;
            }
            selectValue(nextIdx);
            break;
        }
    };

    triggerBtn.addEventListener('click', (e) => {
        if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
        if (isDisabled) return;
        if (isMenuOpen) {
            closeMenu();
        } else {
            openMenu();
        }
    });

    triggerBtn.addEventListener('keydown', (e) => {
        if (isDisabled || e.metaKey || e.ctrlKey || e.altKey) return;
        if (isMenuOpen) {
            if (e.key === 'Escape') {
                e.preventDefault();
                if (isSubmenuOpen) setSubmenuOpen(false);
                else closeMenu();
            }
            return;
        }
        if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
            e.preventDefault();
            stepAlgorithm(1);
        } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
            e.preventDefault();
            stepAlgorithm(-1);
        } else if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            openMenu();
        }
    });

    menu.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            e.preventDefault();
            if (e.stopPropagation) e.stopPropagation();
            if (isSubmenuOpen) setSubmenuOpen(false);
            else closeMenu();
        }
    });

    wrap.appendChild(triggerBtn);
    wrap.appendChild(menu);
    container.appendChild(label);
    container.appendChild(wrap);

    container.refresh = updateVisual;
    container.selectValue = selectValue;
    container.updateOptionLabels = (nextLabels) => {
        if (!Array.isArray(nextLabels)) return;
        for (let i = 0; i < nextLabels.length; i++) {
            if (nextLabels[i] !== undefined) {
                labels[i] = nextLabels[i];
            }
        }
        topButtons.forEach((btn, idx) => {
            if (btn && labels[idx] !== undefined) {
                btn.textContent = labels[idx];
            }
        });
        if (hasWavetables) {
            for (let slotIdx = 0; slotIdx < WT_COUNT; slotIdx++) {
                if (wtNameSpans[slotIdx]) {
                    wtNameSpans[slotIdx].textContent = _parseWavetableOptionName(labels[VA_COUNT + slotIdx], slotIdx);
                }
            }
        }
        updateVisual();
    };
    container.setDisabled = (disabled) => {
        isDisabled = !!disabled;
        container.classList.toggle('is-disabled', isDisabled);
        container.setAttribute('aria-disabled', isDisabled ? 'true' : 'false');
        triggerBtn.disabled = isDisabled;
        if (isDisabled) closeMenu();
    };
    updateVisual();

    return container;
}

/**
 * Formats parameter value for display
 */
function formatParamDisplay(def, val) {
    if (!def) return `${val}`;
    if (def.values && def.values[val] !== undefined) {
        return def.values[val];
    }
    const num = toDisplayNumber(def, val);
    if (def.offset && def.offset > 0 && !def.displayOffset) {
        return num > 0 ? `+${num}` : `${num}`;
    }
    return `${num}`;
}

const ADSR_T_MIN = 0.002;
const ADSR_T_MAX = 10;
const ADSR_RC_K = 4;
const ADSR_RC_NORM = 1 - Math.exp(-ADSR_RC_K);
const ADSR_VIEW_W = 160;
const ADSR_VIEW_H = 96;
const ADSR_PAD_X = 6;
const ADSR_PAD_Y = 6;
const ADSR_BOTTOM_Y = ADSR_VIEW_H - ADSR_PAD_Y;
const ADSR_TIME_DRAG_SPAN = 90;

function svgClientToViewBox(svg, clientX, clientY, viewW, viewH) {
    const rect = svg.getBoundingClientRect ? svg.getBoundingClientRect() : null;
    if (!rect || !rect.width || !rect.height) {
        return { x: clientX, y: clientY };
    }
    return {
        x: ((clientX - rect.left) / rect.width) * viewW,
        y: ((clientY - rect.top) / rect.height) * viewH
    };
}

function syncParamElements(key) {
    if (typeof document === 'undefined') return;
    document.querySelectorAll(`[data-param="${key}"]`).forEach(el => {
        if (el.refresh) el.refresh();
    });
}

function createAdsrHandle(kind, label) {
    const group = svgEl('g', {
        class: `adsr-handle adsr-handle-${kind}`,
        'data-handle': kind,
        role: 'slider',
        'aria-label': label
    });
    const hit = svgEl('circle', { class: 'adsr-handle-hit', cx: 0, cy: 0, r: 8 });
    const dot = svgEl('circle', { class: 'adsr-handle-dot', cx: 0, cy: 0, r: 3 });
    group.appendChild(hit);
    group.appendChild(dot);
    return group;
}

function setAdsrHandlePos(group, x, y) {
    const cx = x.toFixed(2);
    const cy = y.toFixed(2);
    for (const circle of group.children) {
        circle.setAttribute('cx', cx);
        circle.setAttribute('cy', cy);
    }
}

function attachAdsrDrag(svg, handles, envNumber, getProg, onChange, updateVisual) {
    const clampVal = (v) => Math.max(0, Math.min(127, Math.round(v)));
    const keyFor = (suffix) => `ENV${envNumber}_${suffix}`;
    let dragState = null;

    const computeNextValues = (kind, pt) => {
        const dx = pt.x - dragState.startPt.x;
        const { startVals } = dragState;
        const next = {};
        if (kind === 'atk') {
            next.ATK = clampVal(startVals.ATK + (dx / ADSR_TIME_DRAG_SPAN) * 127);
        } else if (kind === 'dcy') {
            next.DCY = clampVal(startVals.DCY + (dx / ADSR_TIME_DRAG_SPAN) * 127);
            next.SUS = clampVal(((ADSR_BOTTOM_Y - pt.y) / (ADSR_BOTTOM_Y - ADSR_PAD_Y)) * 127);
        } else if (kind === 'rel') {
            next.REL = clampVal(startVals.REL + (-dx / ADSR_TIME_DRAG_SPAN) * 127);
            next.SUS = clampVal(((ADSR_BOTTOM_Y - pt.y) / (ADSR_BOTTOM_Y - ADSR_PAD_Y)) * 127);
        }
        return next;
    };

    const onPointerMove = (e) => {
        if (!dragState) return;
        const pt = svgClientToViewBox(svg, e.clientX, e.clientY, ADSR_VIEW_W, ADSR_VIEW_H);
        const next = computeNextValues(dragState.kind, pt);
        let changed = false;
        for (const [suffix, val] of Object.entries(next)) {
            if (val !== dragState.curVals[suffix]) {
                dragState.curVals[suffix] = val;
                const paramKey = keyFor(suffix);
                onChange(paramKey, val, { isInterim: true, prevVal: dragState.startVals[suffix] });
                syncParamElements(paramKey);
                changed = true;
            }
        }
        if (changed) updateVisual();
    };

    const onPointerUp = () => {
        if (!dragState) return;
        const { group, startVals, curVals } = dragState;
        dragState = null;
        group.classList.remove('dragging');

        const changedKeys = Object.keys(curVals).filter(s => curVals[s] !== startVals[s]);
        if (changedKeys.length > 0) {
            withChangeGroup(onChange, `Envelope ${envNumber}`, () => {
                for (const suffix of changedKeys) {
                    const paramKey = keyFor(suffix);
                    onChange(paramKey, curVals[suffix], { isFinal: true, prevVal: startVals[suffix] });
                    syncParamElements(paramKey);
                }
            });
            updateVisual();
        }
    };

    for (const [kind, group] of Object.entries(handles)) {
        group.addEventListener('mousedown', (e) => {
            if (e.preventDefault) e.preventDefault();
            if (e.stopPropagation) e.stopPropagation();
        });
        group.addEventListener('pointerdown', (e) => {
            if (typeof e.button === 'number' && e.button !== 0) return;
            const prog = getProg();
            if (!prog) return;
            if (e.preventDefault) e.preventDefault();
            if (e.stopPropagation) e.stopPropagation();

            const startPt = svgClientToViewBox(svg, e.clientX, e.clientY, ADSR_VIEW_W, ADSR_VIEW_H);
            const startVals = kind === 'atk'
                ? { ATK: prog.getValue(keyFor('ATK')) }
                : kind === 'dcy'
                    ? { DCY: prog.getValue(keyFor('DCY')), SUS: prog.getValue(keyFor('SUS')) }
                    : { REL: prog.getValue(keyFor('REL')), SUS: prog.getValue(keyFor('SUS')) };

            dragState = {
                kind,
                group,
                startPt,
                startVals,
                curVals: { ...startVals }
            };
            group.classList.add('dragging');
            startWindowPointerDrag(onPointerMove, onPointerUp);
        });
    }
}

/**
 * Creates an interactive SVG ADSR curve visualizer for Envelope 1, 2, or 3
 */
function createADSRVisualizer(envNumber, program, onChange = null) {
    const isInteractive = typeof onChange === 'function';
    const title = isInteractive
        ? `Envelope ${envNumber} ADSR Curve. Drag handles to shape Attack, Decay, Sustain, and Release`
        : `Envelope ${envNumber} ADSR Curve`;
    const { container, svg } = createVisualizerBox(
        isInteractive ? 'adsr-visualizer is-interactive' : 'adsr-visualizer',
        title,
        `0 0 ${ADSR_VIEW_W} ${ADSR_VIEW_H}`,
        ['data-env', envNumber]
    );

    const gradId = `adsr-grad-${envNumber}-${Math.random().toString(36).substring(2, 6)}`;
    svg.appendChild(createSvgGradient(gradId, '0.20', '0.0'));
    svg.appendChild(createVisualizerGrid([
        [6, 27, 154, 27],
        [6, 48, 154, 48],
        [6, 69, 154, 69],
        [6, 90, 154, 90]
    ]));

    const pathBg = svgEl('path', { class: 'adsr-fill', fill: `url(#${gradId})` });
    const pathLine = svgEl('path', { class: 'adsr-stroke' });
    svg.appendChild(pathBg);
    svg.appendChild(pathLine);

    const handleDcy = createAdsrHandle('dcy', `Envelope ${envNumber} Decay and Sustain`);
    const handleRel = createAdsrHandle('rel', `Envelope ${envNumber} Sustain and Release`);
    const handleAtk = createAdsrHandle('atk', `Envelope ${envNumber} Attack`);
    if (isInteractive) {
        svg.appendChild(handleDcy);
        svg.appendChild(handleRel);
        svg.appendChild(handleAtk);
    }

    const getProg = () => resolveProgram(program);

    function updateVisual() {
        const prog = getProg();
        if (!prog) return;
        const atk = prog.getValue(`ENV${envNumber}_ATK`);
        const dcy = prog.getValue(`ENV${envNumber}_DCY`);
        const sus = prog.getValue(`ENV${envNumber}_SUS`);
        const rel = prog.getValue(`ENV${envNumber}_REL`);

        const padX = ADSR_PAD_X;
        const bottomY = ADSR_BOTTOM_Y;
        const topY = ADSR_PAD_Y;

        const toTime = (v) => (v <= 0 ? 0 : ADSR_T_MIN * Math.pow(ADSR_T_MAX / ADSR_T_MIN, (v - 1) / 126));
        const tA = toTime(atk), tD = toTime(dcy), tR = toTime(rel);
        const susNorm = sus / 127;

        const tSus = Math.max(0.3, (tA + tD + tR) / 3);
        const tTotal = tA + tD + tSus + tR;

        const plotW = ADSR_VIEW_W - padX * 2;
        const xOf = (t) => padX + (t / tTotal) * plotW;
        const yOf = (lvl) => bottomY - lvl * (bottomY - topY);

        const curve = (t0, dur, from, to, steps) => {
            let d = '';
            for (let i = 1; i <= steps; i++) {
                const f = i / steps;
                const e = (1 - Math.exp(-ADSR_RC_K * f)) / ADSR_RC_NORM;
                d += ` L ${xOf(t0 + f * dur).toFixed(2)} ${yOf(from + (to - from) * e).toFixed(2)}`;
            }
            return d;
        };

        let strokePath = `M ${padX} ${yOf(0)}`;
        let t = 0;
        if (tA > 0) strokePath += curve(t, tA, 0, 1, 24); else strokePath += ` L ${xOf(0)} ${yOf(1)}`;
        t += tA;
        if (tD > 0) strokePath += curve(t, tD, 1, susNorm, 24); else strokePath += ` L ${xOf(t)} ${yOf(susNorm)}`;
        t += tD;
        strokePath += ` L ${xOf(t + tSus).toFixed(2)} ${yOf(susNorm).toFixed(2)}`;
        t += tSus;
        if (tR > 0) strokePath += curve(t, tR, susNorm, 0, 24); else strokePath += ` L ${xOf(t)} ${yOf(0)}`;
        const fillPath = `${strokePath} L ${padX} ${bottomY} Z`;

        pathLine.setAttribute('d', strokePath);
        pathBg.setAttribute('d', fillPath);

        if (isInteractive) {
            const xA = xOf(tA);
            const xD = xOf(tA + tD);
            const xS = xOf(tA + tD + tSus);
            const yS = yOf(susNorm);
            setAdsrHandlePos(handleAtk, xA, topY);
            setAdsrHandlePos(handleDcy, xD, yS);
            setAdsrHandlePos(handleRel, xS, yS);
        }
    }

    if (isInteractive) {
        attachAdsrDrag(
            svg,
            { atk: handleAtk, dcy: handleDcy, rel: handleRel },
            envNumber,
            getProg,
            onChange,
            updateVisual
        );
    }

    container.refresh = updateVisual;
    updateVisual();
    return container;
}

const FILTER_FREQ_MIN = 20;
const FILTER_FREQ_MAX = 20000;
const FILTER_DB_MIN = -48;
const FILTER_DB_MAX = 48;
const FILTER_VIEW_W = 200;
const FILTER_VIEW_H = 84;
const FILTER_X0 = 6;
const FILTER_X1 = FILTER_VIEW_W - 6;
const FILTER_Y_TOP = 6;
const FILTER_Y_BOT = 78;
const FILTER_FLOOR_EPSILON = 0.5;
const FILTER_RESO_DRAG_SPAN = 42;
const FILTER_LP_BASE_Q = Math.SQRT1_2;
const FILTER_LP1_MAX_DB = 16.0;
const FILTER_LP2_MAX_DB = 30.0;
const FILTER_LP3_MAX_DB = 38.0;
const FILTER_LP4_MAX_DB = 46.0;

const COMPLEX_ONE = [1, 0];
const cmul = (p, q) => [p[0] * q[0] - p[1] * q[1], p[0] * q[1] + p[1] * q[0]];
const cadd = (p, q) => [p[0] + q[0], p[1] + q[1]];
const cdiv = (p, q) => {
    const d = q[0] * q[0] + q[1] * q[1];
    if (d < 1e-12) return [1e6, 0];
    return [(p[0] * q[0] + p[1] * q[1]) / d, (p[1] * q[0] - p[0] * q[1]) / d];
};
const cabs = (p) => Math.hypot(p[0], p[1]);

function computeFilterMagnitude(omega, algo, Q, normReso) {
    const s_ = [0, omega];
    const onePlusS = cadd(COMPLEX_ONE, s_);
    const sSquaredPlusOne = cadd(cmul(s_, s_), COMPLEX_ONE);
    const biquad = cadd(sSquaredPlusOne, [0, omega / Q]);
    const computeLpOrder = (order, maxDb) => {
        const p = order / 2;
        const qMax = Math.pow(10, (maxDb / 20) / p);
        const q = FILTER_LP_BASE_Q * Math.pow(qMax / FILTER_LP_BASE_Q, normReso);
        return Math.pow(cabs(cdiv(COMPLEX_ONE, cadd(sSquaredPlusOne, [0, omega / q]))), p);
    };

    switch (algo) {
        case 0: {
            const base = cabs(cdiv(COMPLEX_ONE, onePlusS));
            if (normReso <= 0 || omega <= 0) return base;
            // Full resonance-compensated 1-pole: exact 0 dB DC, -6 dB/oct slope, mild swell at cutoff
            const bp = 1 / Math.hypot(1, 11.0 * (omega - 1 / omega));
            const targetMult = Math.SQRT2 * Math.pow(10, FILTER_LP1_MAX_DB / 20);
            return base * (1 + (targetMult - 1) * normReso * bp);
        }
        case 1: return computeLpOrder(2, FILTER_LP2_MAX_DB);
        case 2: return computeLpOrder(3, FILTER_LP3_MAX_DB);
        case 3: return computeLpOrder(4, FILTER_LP4_MAX_DB);
        case 4: return cabs(cdiv(cmul(s_, s_), biquad));
        case 5: return cabs(cdiv([0, omega / Q], biquad));
        case 6: return cabs(cdiv(sSquaredPlusOne, biquad));
        default: {
            const ap = cdiv([1, -omega], onePlusS);
            return cabs(cadd(COMPLEX_ONE, cmul(ap, ap))) / 2;
        }
    }
}

function splitPassStopPaths(pts) {
    let curvePath = '';
    let floorPath = '';
    let curveStarted = false;
    let floorStarted = false;
    const floorThreshold = FILTER_DB_MIN + FILTER_FLOOR_EPSILON;

    for (let i = 0; i < pts.length; i++) {
        const pt = pts[i];
        const isFloor = pt.db <= floorThreshold;
        const prevOnFloor = i > 0 && pts[i - 1].db <= floorThreshold;
        const nextOnFloor = i < pts.length - 1 && pts[i + 1].db <= floorThreshold;

        if (!isFloor || !prevOnFloor || !nextOnFloor) {
            if (!isFloor || prevOnFloor !== nextOnFloor) {
                curvePath += `${!curveStarted ? 'M' : 'L'} ${pt.x.toFixed(2)} ${pt.y.toFixed(2)} `;
                curveStarted = true;
            }
        } else {
            curveStarted = false;
        }

        if (isFloor) {
            floorPath += `${!floorStarted ? 'M' : 'L'} ${pt.x.toFixed(2)} ${pt.y.toFixed(2)} `;
            floorStarted = true;
        } else {
            floorStarted = false;
        }
    }

    return { curvePath: curvePath.trim(), floorPath: floorPath.trim() };
}

function attachFilterDrag(svg, cutoffPoint, getProg, onChange, updateVisual) {
    const toSvgCoords = (clientX, clientY) => svgClientToViewBox(svg, clientX, clientY, FILTER_VIEW_W, FILTER_VIEW_H);

    let dragState = null;

    const onPointerMove = (e) => {
        if (!dragState) return;
        const pt = toSvgCoords(e.clientX, e.clientY);
        const normX = Math.max(0, Math.min(1, (pt.x - FILTER_X0) / (FILTER_X1 - FILTER_X0)));
        const nextFreq = Math.round(normX * 255);
        const deltaY = dragState.startY - pt.y;
        const nextReso = Math.max(0, Math.min(127, Math.round(dragState.startReso + (deltaY / FILTER_RESO_DRAG_SPAN) * 127)));

        if (nextFreq !== dragState.curFreq) {
            dragState.curFreq = nextFreq;
            onChange('FILTER_FREQ', nextFreq, { isInterim: true, prevVal: dragState.startFreq });
            syncParamElements('FILTER_FREQ');
        }
        if (nextReso !== dragState.curReso) {
            dragState.curReso = nextReso;
            onChange('FILTER_RESO', nextReso, { isInterim: true, prevVal: dragState.startReso });
            syncParamElements('FILTER_RESO');
        }
        updateVisual();
    };

    const onPointerUp = () => {
        if (!dragState) return;
        const { startFreq, startReso, curFreq, curReso } = dragState;
        dragState = null;
        cutoffPoint.classList.remove('dragging');

        const freqChanged = curFreq !== startFreq;
        const resoChanged = curReso !== startReso;
        if (freqChanged || resoChanged) {
            withChangeGroup(onChange, 'Filter Cutoff and Resonance', () => {
                if (freqChanged) {
                    onChange('FILTER_FREQ', curFreq, { isFinal: true, prevVal: startFreq });
                    syncParamElements('FILTER_FREQ');
                }
                if (resoChanged) {
                    onChange('FILTER_RESO', curReso, { isFinal: true, prevVal: startReso });
                    syncParamElements('FILTER_RESO');
                }
            });
        }
    };

    cutoffPoint.addEventListener('pointerdown', (e) => {
        const prog = getProg();
        if (!prog) return;
        if (e.preventDefault) e.preventDefault();
        if (e.stopPropagation) e.stopPropagation();

        const pt = toSvgCoords(e.clientX, e.clientY);
        const startFreq = prog.getValue('FILTER_FREQ');
        const startReso = prog.getValue('FILTER_RESO');
        dragState = {
            startY: pt.y,
            startFreq,
            startReso,
            curFreq: startFreq,
            curReso: startReso
        };
        cutoffPoint.classList.add('dragging');
        startWindowPointerDrag(onPointerMove, onPointerUp);
    });
}

/**
 * Creates an interactive SVG Filter frequency response curve
 */
function createFilterCurveVisualizer(program, onChange) {
    const dbToY = (db) => FILTER_Y_BOT - ((Math.max(FILTER_DB_MIN, Math.min(FILTER_DB_MAX, db)) - FILTER_DB_MIN) / (FILTER_DB_MAX - FILTER_DB_MIN)) * (FILTER_Y_BOT - FILTER_Y_TOP);
    const gridP24Y = dbToY(24);
    const grid0Y = dbToY(0);
    const gridM24Y = dbToY(-24);
    const { container, svg } = createVisualizerBox(
        'filter-visualizer',
        'Filter Magnitude Response (20 Hz-20 kHz, log; +48 to -48 dB). Drag dot to adjust Cutoff and Resonance',
        `0 0 ${FILTER_VIEW_W} ${FILTER_VIEW_H}`
    );

    svg.appendChild(createSvgGradient('filter-curve-grad', '0.20', '0.0'));
    svg.appendChild(createVisualizerGrid([
        [FILTER_X0, gridP24Y, FILTER_X1, gridP24Y],
        [FILTER_X0, grid0Y, FILTER_X1, grid0Y],
        [FILTER_X0, gridM24Y, FILTER_X1, gridM24Y],
        [FILTER_X0, FILTER_Y_BOT, FILTER_X1, FILTER_Y_BOT],
        [53, FILTER_Y_TOP, 53, FILTER_Y_BOT],
        [100, FILTER_Y_TOP, 100, FILTER_Y_BOT],
        [147, FILTER_Y_TOP, 147, FILTER_Y_BOT]
    ]));

    const pathBg = svgEl('path', { class: 'filter-fill', fill: 'url(#filter-curve-grad)' });
    const pathStopband = svgEl('path', { class: 'filter-stroke-stopband' });
    const pathPassband = svgEl('path', { class: 'filter-stroke' });
    const cutoffPoint = svgEl('circle', { class: 'filter-cutoff-point', r: '3' });

    svg.appendChild(pathBg);
    svg.appendChild(pathStopband);
    svg.appendChild(pathPassband);
    svg.appendChild(cutoffPoint);

    const getProg = () => resolveProgram(program);

    function updateVisual() {
        const prog = getProg();
        if (!prog) return;
        const freq = prog.getValue('FILTER_FREQ');
        const reso = prog.getValue('FILTER_RESO');
        const algo = prog.getValue('FILTER_ALGO');

        const cutoffHz = FILTER_FREQ_MIN * Math.pow(FILTER_FREQ_MAX / FILTER_FREQ_MIN, freq / 255);
        const normReso = reso / 127;
        const Q = 0.5 * Math.pow(40, normReso);

        const hzToX = (hz) => FILTER_X0 + (Math.log(hz / FILTER_FREQ_MIN) / Math.log(FILTER_FREQ_MAX / FILTER_FREQ_MIN)) * (FILTER_X1 - FILTER_X0);

        const N = 240;
        const pts = [];
        const cutX = hzToX(cutoffHz);
        const cutDb = 20 * Math.log10(Math.max(1e-6, computeFilterMagnitude(1, algo, Q, normReso)));
        let cutInserted = false;
        for (let i = 0; i <= N; i++) {
            const x = FILTER_X0 + (i / N) * (FILTER_X1 - FILTER_X0);
            if (!cutInserted && cutX <= x) {
                if (x - cutX > 1e-4) {
                    pts.push({ x: cutX, y: dbToY(cutDb), db: cutDb });
                }
                cutInserted = true;
            }
            const hz = FILTER_FREQ_MIN * Math.pow(FILTER_FREQ_MAX / FILTER_FREQ_MIN, i / N);
            const db = 20 * Math.log10(Math.max(1e-6, computeFilterMagnitude(hz / cutoffHz, algo, Q, normReso)));
            pts.push({ x, y: dbToY(db), db });
        }
        if (!cutInserted) {
            pts.push({ x: cutX, y: dbToY(cutDb), db: cutDb });
        }

        const { curvePath, floorPath } = splitPassStopPaths(pts);
        cutoffPoint.setAttribute('cx', cutX.toFixed(2));
        cutoffPoint.setAttribute('cy', dbToY(cutDb).toFixed(2));

        const strokePath = pts.map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x.toFixed(2)} ${pt.y.toFixed(2)}`).join(' ');
        const fillPath = `${strokePath} L ${FILTER_X1} ${FILTER_Y_BOT} L ${FILTER_X0} ${FILTER_Y_BOT} Z`;
        pathPassband.setAttribute('d', curvePath);
        pathStopband.setAttribute('d', floorPath);
        pathBg.setAttribute('d', fillPath);
    }

    if (onChange) {
        attachFilterDrag(svg, cutoffPoint, getProg, onChange, updateVisual);
    }

    container.refresh = updateVisual;
    updateVisual();
    return container;
}

const LFO_MAX_CYCLES = 12;
const LFO_MID = 15;
const LFO_AMP = 10;
const LFO_STATIC_WAVE_PATHS = {
    6: `M 6 ${LFO_MID + LFO_AMP} Q 50 ${LFO_MID + LFO_AMP} 94 ${LFO_MID - LFO_AMP}`,
    7: `M 6 ${LFO_MID + LFO_AMP} Q 50 ${LFO_MID + LFO_AMP} 94 ${LFO_MID - LFO_AMP}`,
    8: `M 6 ${LFO_MID + LFO_AMP} Q 50 ${LFO_MID + LFO_AMP} 94 ${LFO_MID - LFO_AMP}`,
    9: `M 6 ${LFO_MID - LFO_AMP} Q 50 ${LFO_MID + LFO_AMP} 94 ${LFO_MID + LFO_AMP}`,
    10: `M 6 ${LFO_MID - LFO_AMP} Q 50 ${LFO_MID + LFO_AMP} 94 ${LFO_MID + LFO_AMP}`,
    11: `M 6 ${LFO_MID - LFO_AMP} Q 50 ${LFO_MID + LFO_AMP} 94 ${LFO_MID + LFO_AMP}`,
    12: `M 6 ${LFO_MID + LFO_AMP} Q 30 ${LFO_MID - LFO_AMP} 50 ${LFO_MID - LFO_AMP} Q 70 ${LFO_MID - LFO_AMP} 94 ${LFO_MID + LFO_AMP}`,
    13: `M 6 ${LFO_MID + LFO_AMP} Q 30 ${LFO_MID - LFO_AMP} 50 ${LFO_MID - LFO_AMP} Q 70 ${LFO_MID - LFO_AMP} 94 ${LFO_MID + LFO_AMP}`,
    14: `M 6 ${LFO_MID + LFO_AMP} Q 30 ${LFO_MID - LFO_AMP} 50 ${LFO_MID - LFO_AMP} Q 70 ${LFO_MID - LFO_AMP} 94 ${LFO_MID + LFO_AMP}`,
    15: `M 6 ${LFO_MID - LFO_AMP} L 65 ${LFO_MID - LFO_AMP} L 65 ${LFO_MID + LFO_AMP} L 94 ${LFO_MID + LFO_AMP}`,
    16: `M 6 ${LFO_MID + LFO_AMP} L 65 ${LFO_MID + LFO_AMP} L 65 ${LFO_MID - LFO_AMP} L 94 ${LFO_MID - LFO_AMP}`
};

function computeLfoCycles(speed, speedDef) {
    let pos;
    const syncLabel = speedDef && speedDef.values ? speedDef.values[speed] : null;
    if (speed >= 128 && syncLabel) {
        const period = (lbl) => {
            let m = /^(\d+)\/(\d+)$/.exec(lbl);
            if (m) return parseInt(m[1], 10) / parseInt(m[2], 10);
            m = /^(\d+)([dt])$/.exec(lbl);
            if (m) return (1 / parseInt(m[1], 10)) * (m[2] === 'd' ? 1.5 : 2 / 3);
            return 1;
        };
        const slowest = period(speedDef.values[128]);
        const fastest = period(speedDef.values[speedDef.values.length - 1]);
        pos = Math.log(slowest / period(syncLabel)) / Math.log(slowest / fastest);
    } else {
        pos = Math.min(1, Math.max(0, speed / 127));
    }
    return { pos, cycles: 1 + Math.round(pos * (LFO_MAX_CYCLES - 1)) };
}

function buildLfoWavePath(wave, cycles, pos, lfoNumber) {
    if (LFO_STATIC_WAVE_PATHS[wave]) return LFO_STATIC_WAVE_PATHS[wave];

    const x0 = 6, x1 = 94;
    const yOf = (v) => LFO_MID - v * LFO_AMP;
    const yUni = (v) => LFO_MID + LFO_AMP - v * 2 * LFO_AMP;
    const frac = (v) => v - Math.floor(v);
    const rnd = (n) => {
        const r = Math.sin(n * 127.1 + lfoNumber * 311.7) * 43758.5453;
        return (r - Math.floor(r)) * 2 - 1;
    };
    const samplePath = (fn) => {
        const N = 360;
        let out = '';
        for (let i = 0; i <= N; i++) {
            const f = i / N;
            out += `${i === 0 ? 'M' : 'L'} ${(x0 + f * (x1 - x0)).toFixed(2)} ${fn(f).toFixed(2)} `;
        }
        return out.trim();
    };
    const periodic = (fn) => samplePath((f) => fn(f * cycles));

    switch (wave) {
        case 0: return periodic((ph) => yOf(Math.sin(2 * Math.PI * ph)));
        case 1: return periodic((ph) => {
            const f = frac(ph);
            return yOf(f < 0.25 ? 4 * f : f < 0.75 ? 2 - 4 * f : 4 * f - 4);
        });
        case 2: return periodic((ph) => yOf(2 * frac(ph + 0.5) - 1));
        case 3: return periodic((ph) => yOf(frac(ph) < 0.5 ? 1 : -1));
        case 4:
        case 17: {
            const uni = wave === 17;
            return periodic((ph) => {
                const v = rnd(Math.floor(ph));
                return uni ? yUni((v + 1) / 2) : yOf(v);
            });
        }
        case 5:
        case 18: {
            const uni = wave === 18;
            const nodes = 3 + pos * 21;
            const valueNoise = (t, seed) => {
                const n = Math.floor(t);
                const f = frac(t);
                const sm = f * f * (3 - 2 * f);
                return rnd(n + seed) + (rnd(n + 1 + seed) - rnd(n + seed)) * sm;
            };
            return samplePath((f) => {
                const v = 0.65 * valueNoise(f * nodes, 0) + 0.35 * valueNoise(f * nodes * 2.3, 1000);
                return uni ? yUni((v + 1) / 2) : yOf(v);
            });
        }
        default:
            return periodic(() => LFO_MID);
    }
}

/**
 * Creates an interactive SVG LFO Waveform Preview
 */
function createLFOWaveformPreview(lfoNumber, program) {
    const { container, svg } = createVisualizerBox(
        'lfo-visualizer',
        `LFO ${lfoNumber} Waveform Preview`,
        '0 0 100 42',
        ['data-lfo', lfoNumber]
    );

    svg.appendChild(createVisualizerGrid([
        [6, LFO_MID, 94, LFO_MID],
        [28, 5, 28, 25],
        [50, 5, 50, 25],
        [72, 5, 72, 25]
    ]));

    const pathLine = svgEl('path', { class: 'lfo-stroke' });
    const nameText = svgEl('text', { x: '5', y: '38', class: 'lfo-text' });
    svg.appendChild(pathLine);
    svg.appendChild(nameText);

    const getProg = () => resolveProgram(program);

    function updateVisual() {
        const prog = getProg();
        if (!prog) return;
        const wave = prog.getValue(`LFO${lfoNumber}_WAVE`);
        nameText.textContent = LOOKUPS.lfoWaves[wave] || `Wave ${wave}`;

        const speedKey = `LFO${lfoNumber}_SPEED`;
        const { pos, cycles } = computeLfoCycles(prog.getValue(speedKey), PARAM_MAP.get(speedKey));
        pathLine.setAttribute('d', buildLfoWavePath(wave, cycles, pos, lfoNumber));
    }

    container.refresh = updateVisual;
    updateVisual();
    return container;
}

const OSC_VIZ_W = 240;
const OSC_VIZ_H = 68;
const OSC_VIZ_PAD_X = 8;
const OSC_VIZ_TOP = 16;
const OSC_VIZ_BOT = 56;
const OSC_VIZ_MID = (OSC_VIZ_TOP + OSC_VIZ_BOT) / 2;
const OSC_VIZ_AMP = (OSC_VIZ_BOT - OSC_VIZ_TOP) / 2 - 2;
const OSC_VA_SHORT_NAMES = [
    'Sine', 'SinF', 'SinH', 'TrPs', 'TrSw', 'TrSq',
    'Saw', 'Sup1', 'Sup2', 'SwHs', 'Squr', 'SqHs'
];
const OSC_FM_SHORT_NAMES = ['fmSi', 'fmTr', 'fmSw', 'fmSq'];

/**
 * Evaluates oscillator waveform samples for VA and FM algorithms, and metadata for hardware wavetables.
 * Mirrors MicroMonsta 2 Manual p. 20 diagrams for VA/FM and displays live slot name and slice readout for wavetables.
 */
function evaluateOscWaveform(oscNumber, algoIndex, shapeRaw, wavetableLibrary = null) {
    const shape = clamp(Number(shapeRaw) || 0, 0, 127);
    const s = shape / 127;

    if (oscNumber > 1 && algoIndex >= 12) {
        const wtSlot = algoIndex - 12;
        const sliceFloat = s * (MM2_WT_SLICES - 1);
        const lowerSlice = Math.floor(sliceFloat);
        const upperSlice = Math.min(MM2_WT_SLICES - 1, lowerSlice + 1);
        const frac = sliceFloat - lowerSlice;
        const wtNum = String(wtSlot + 1).padStart(2, '0');
        const displayName = wavetableLibrary && typeof wavetableLibrary.getSlotDisplayName === 'function'
            ? wavetableLibrary.getSlotDisplayName(wtSlot)
            : (FACTORY_WAVETABLE_NAMES[wtSlot] || '');
        const label = displayName ? `WT${wtNum} · ${displayName}` : `WT${wtNum}`;
        const sliceInfo = {
            sliceFloat,
            lowerSlice,
            upperSlice,
            frac,
            text: `Slice ${(sliceFloat + 1).toFixed(1)} / ${MM2_WT_SLICES}`
        };

        return {
            mode: 'wavetable-hw',
            samples: null,
            ghostSamples: null,
            label,
            sliceInfo,
            wtSlot
        };
    }

    const total = 256;
    const samples = new Float32Array(total);
    const tri = (ph) => {
        const x = ((ph % 1) + 1) % 1;
        return x < 0.25 ? x * 4 : (x < 0.75 ? 2 - x * 4 : x * 4 - 4);
    };
    const saw = (ph) => 1 - 2 * (((ph % 1) + 1) % 1);
    const sqr = (ph, pw = 0.5) => (((ph % 1) + 1) % 1) < pw ? 1 : -1;

    const isFm = oscNumber === 1 && algoIndex >= 12;
    const label = isFm
        ? (OSC_FM_SHORT_NAMES[algoIndex - 12] || `FM ${algoIndex - 11}`)
        : (OSC_VA_SHORT_NAMES[algoIndex] || `Algo ${algoIndex}`);

    for (let i = 0; i < total; i++) {
        const u = (i / total) * 2;
        const x = u % 1;
        const rad = u * 2 * Math.PI;
        let v = 0;

        if (isFm) {
            const mod = Math.sin(rad) * (s * 4.5);
            const carrierPh = u + mod / (2 * Math.PI);
            const fmIdx = algoIndex - 12;
            if (fmIdx === 0) v = Math.sin(carrierPh * 2 * Math.PI);
            else if (fmIdx === 1) v = tri(carrierPh);
            else if (fmIdx === 2) v = saw(carrierPh);
            else v = sqr(carrierPh, 0.5);
        } else {
            switch (algoIndex) {
                case 0:
                    v = Math.sin(rad);
                    break;
                case 1:
                    v = Math.abs(Math.sin(rad)) * 2 - 1;
                    break;
                case 2:
                    v = Math.max(0, Math.sin(rad)) * 2 - 1;
                    break;
                case 3:
                    if (s < 0.5) {
                        const k = s * 2;
                        v = tri(u) * (1 - k) + sqr(u, 0.5) * k;
                    } else {
                        const pw = clamp(0.5 - ((s - 0.5) * 2) * 0.42, 0.08, 0.5);
                        v = sqr(u, pw);
                    }
                    break;
                case 4:
                    v = tri(u) * (1 - s) + saw(u) * s;
                    break;
                case 5:
                    v = tri(u) * (1 - s) + sqr(u, 0.5) * s;
                    break;
                case 6: {
                    const bend = clamp(0.05 + s * 0.9, 0.05, 0.95);
                    if (s < 0.05) {
                        v = saw(u);
                    } else {
                        const s1 = saw(u);
                        const s2 = x < bend ? (1 - 2 * (x / bend)) : (1 - 2 * ((x - bend) / (1 - bend)));
                        v = s1 * (1 - s * 0.5) + s2 * (s * 0.5);
                    }
                    break;
                }
                case 7:
                case 8: {
                    const det = (algoIndex === 7 ? 0.08 : 0.14) * (0.2 + s * 0.8);
                    const voices = algoIndex === 7 ? [-1, 0, 1] : [-2, -1, 0, 1, 2];
                    let sum = 0;
                    for (const vn of voices) {
                        sum += saw(u * (1 + vn * det) + vn * 0.19);
                    }
                    v = clamp(sum / (voices.length * 0.65), -1, 1);
                    break;
                }
                case 9: {
                    const ratio = 1 + s * 6;
                    v = saw(x * ratio);
                    break;
                }
                case 10: {
                    const pw = clamp(0.5 - s * 0.44, 0.06, 0.5);
                    v = sqr(u, pw);
                    break;
                }
                case 11: {
                    const ratio = 1 + s * 6;
                    v = sqr(x * ratio, 0.5);
                    break;
                }
                default:
                    v = Math.sin(rad);
            }
        }
        samples[i] = clamp(v, -1, 1);
    }

    return {
        mode: isFm ? 'fm' : 'va',
        samples,
        ghostSamples: null,
        label,
        sliceInfo: null,
        wtSlot: null
    };
}

function _buildOscWavePath(samples, closeFill = false) {
    if (!samples || samples.length === 0) return '';
    const innerW = OSC_VIZ_W - OSC_VIZ_PAD_X * 2;
    const n = samples.length;
    const parts = new Array(n);
    for (let i = 0; i < n; i++) {
        const x = (OSC_VIZ_PAD_X + (i / (n - 1)) * innerW).toFixed(1);
        const y = (OSC_VIZ_MID - samples[i] * OSC_VIZ_AMP).toFixed(1);
        parts[i] = (i === 0 ? 'M ' : 'L ') + x + ' ' + y;
    }
    if (closeFill) {
        const xEnd = (OSC_VIZ_PAD_X + innerW).toFixed(1);
        const yMid = OSC_VIZ_MID.toFixed(1);
        return parts.join(' ') + ` L ${xEnd} ${yMid} L ${OSC_VIZ_PAD_X} ${yMid} Z`;
    }
    return parts.join(' ');
}

/**
 * Creates an interactive SVG Oscillator Waveform Visualizer with VA/FM preview and hardware wavetable readout.
 */
function createOscWaveformVisualizer(oscNumber, program, onChange, {
    getWavetableLibrary = null
} = {}) {
    const { container, svg } = createVisualizerBox(
        'osc-visualizer',
        `Oscillator ${oscNumber} Waveform Preview (drag horizontally to scrub Shape)`,
        `0 0 ${OSC_VIZ_W} ${OSC_VIZ_H}`,
        ['data-osc-viz', oscNumber]
    );

    const gradId = `osc-viz-grad-${oscNumber}`;
    svg.appendChild(createSvgGradient(gradId, '0.22', '0.02'));
    svg.appendChild(createVisualizerGrid([
        [OSC_VIZ_PAD_X, OSC_VIZ_MID, OSC_VIZ_W - OSC_VIZ_PAD_X, OSC_VIZ_MID],
        [OSC_VIZ_W / 2, OSC_VIZ_TOP, OSC_VIZ_W / 2, OSC_VIZ_BOT]
    ]));

    const ghostPath = svgEl('path', { class: 'osc-viz-ghost' });
    const fillPath = svgEl('path', { class: 'osc-viz-fill', fill: `url(#${gradId})` });
    const strokePath = svgEl('path', { class: 'osc-viz-stroke' });
    const railBg = svgEl('line', {
        class: 'osc-viz-rail-bg',
        x1: OSC_VIZ_PAD_X, y1: OSC_VIZ_H - 5,
        x2: OSC_VIZ_W - OSC_VIZ_PAD_X, y2: OSC_VIZ_H - 5
    });
    const railFill = svgEl('line', {
        class: 'osc-viz-rail-fill',
        x1: OSC_VIZ_PAD_X, y1: OSC_VIZ_H - 5,
        x2: OSC_VIZ_PAD_X, y2: OSC_VIZ_H - 5
    });
    const railThumb = svgEl('circle', {
        class: 'osc-viz-rail-thumb',
        cx: OSC_VIZ_PAD_X, cy: OSC_VIZ_H - 5, r: 2.5
    });

    svg.appendChild(ghostPath);
    svg.appendChild(fillPath);
    svg.appendChild(strokePath);
    svg.appendChild(railBg);
    svg.appendChild(railFill);
    svg.appendChild(railThumb);

    const overlay = document.createElement('div');
    overlay.className = 'osc-viz-overlay';
    const algoBadge = document.createElement('span');
    algoBadge.className = 'osc-viz-label';
    const sliceBadge = document.createElement('span');
    sliceBadge.className = 'osc-viz-slice';
    overlay.appendChild(algoBadge);
    overlay.appendChild(sliceBadge);
    container.appendChild(overlay);

    const hwNote = document.createElement('div');
    hwNote.className = 'osc-viz-hw-note';
    hwNote.style.display = 'none';
    hwNote.textContent = 'Hardware wavetable';
    container.appendChild(hwNote);

    const getProg = () => resolveProgram(program);
    const getLib = () => (typeof getWavetableLibrary === 'function'
        ? getWavetableLibrary()
        : (typeof window !== 'undefined' && window.app ? window.app.wavetableLibrary : null));

    const updateVisual = () => {
        const prog = getProg();
        if (!prog) return;
        const algoKey = `OSC${oscNumber}_ALGO`;
        const shapeKey = `OSC${oscNumber}_SHAPE`;
        const algo = prog.getValue(algoKey);
        const shape = prog.getValue(shapeKey);
        const info = evaluateOscWaveform(oscNumber, algo, shape, getLib());

        algoBadge.textContent = info.label;
        container.classList.toggle('is-wavetable', info.mode === 'wavetable-hw');

        const innerW = OSC_VIZ_W - OSC_VIZ_PAD_X * 2;
        if (info.sliceInfo) {
            sliceBadge.textContent = info.sliceInfo.text;
            sliceBadge.style.display = '';
            const px = (OSC_VIZ_PAD_X + (shape / 127) * innerW).toFixed(1);
            railBg.style.display = '';
            railFill.style.display = '';
            railThumb.style.display = '';
            railFill.setAttribute('x2', px);
            railThumb.setAttribute('cx', px);
        } else {
            sliceBadge.textContent = '';
            sliceBadge.style.display = 'none';
            railBg.style.display = 'none';
            railFill.style.display = 'none';
            railThumb.style.display = 'none';
        }

        if (info.mode === 'wavetable-hw') {
            fillPath.setAttribute('d', '');
            strokePath.setAttribute('d', '');
            ghostPath.setAttribute('d', '');
            hwNote.style.display = 'flex';
        } else {
            hwNote.style.display = 'none';
            ghostPath.setAttribute('d', info.ghostSamples ? _buildOscWavePath(info.ghostSamples, false) : '');
            fillPath.setAttribute('d', _buildOscWavePath(info.samples, true));
            strokePath.setAttribute('d', _buildOscWavePath(info.samples, false));
        }
    };

    if (typeof svg.addEventListener === 'function' && onChange) {
        let dragging = false;
        const applyFromEvent = (e) => {
            const prog = getProg();
            if (!prog || prog.getValue(`OSC${oscNumber}_ALGO`) <= 2) return;
            const rect = svg.getBoundingClientRect ? svg.getBoundingClientRect() : null;
            if (!rect || rect.width <= 0) return;
            const ratio = clamp((e.clientX - rect.left) / rect.width, 0, 1);
            const nextVal = Math.round(ratio * 127);
            commitParamValue(getProg, `OSC${oscNumber}_SHAPE`, nextVal, onChange);
            updateVisual();
        };
        svg.addEventListener('pointerdown', (e) => {
            dragging = true;
            if (typeof svg.setPointerCapture === 'function' && e.pointerId !== undefined) {
                try { svg.setPointerCapture(e.pointerId); } catch (_) {}
            }
            applyFromEvent(e);
        });
        svg.addEventListener('pointermove', (e) => {
            if (!dragging) return;
            applyFromEvent(e);
        });
        const stopDrag = () => { dragging = false; };
        svg.addEventListener('pointerup', stopDrag);
        svg.addEventListener('pointercancel', stopDrag);
    }

    container.refresh = updateVisual;
    updateVisual();
    return container;
}

/**
 * Sets and clears the shared floating drop-tip banner (rendered on body::after).
 */
function setAppDropTip(el, text) {
    if (el && typeof el.setAttribute === 'function') {
        el.setAttribute('data-drop-tip', text);
    }
    if (typeof document !== 'undefined' && document.body && typeof document.body.setAttribute === 'function') {
        document.body.setAttribute('data-drop-tip', text);
    }
}

function clearAppDropTip(el) {
    const clearNode = (node) => {
        if (!node) return;
        if (typeof node.removeAttribute === 'function') {
            node.removeAttribute('data-drop-tip');
        } else if (typeof node.setAttribute === 'function') {
            node.setAttribute('data-drop-tip', '');
        }
    };
    clearNode(el);
    if (typeof document !== 'undefined' && document.body) {
        clearNode(document.body);
    }
}

let activeSectionMenuClose = null;

/**
 * Creates a reusable Copy / Paste / Reset / Smart Randomize action menu for a synth card.
 */
function createSectionActionMenu({
    sectionType,
    getIndex,
    getLabel,
    getCopyText = () => 'Copy Section',
    buttonTitle = 'Section Actions (Copy, Paste, Reset, Randomize)',
    program,
    onChangeCallback,
    onRefresh,
    notify
}) {
    const menuWrap = document.createElement('div');
    menuWrap.className = 'card-menu-wrap';

    const menuBtn = document.createElement('button');
    menuBtn.type = 'button';
    menuBtn.className = 'card-menu-btn';
    menuBtn.textContent = '⋯';
    menuBtn.title = buttonTitle;

    const dropdown = document.createElement('div');
    dropdown.className = 'card-dropdown-menu';

    const sendNotice = (msg, type) => {
        if (notify) notify(msg, type);
        else if (typeof window !== 'undefined' && window.app && window.app.showNotification) {
            window.app.showNotification(msg, type);
        }
    };

    const closeMenu = () => {
        dropdown.classList.remove('open');
        if (typeof window !== 'undefined') {
            window.removeEventListener('click', closeMenu);
        }
        if (activeSectionMenuClose === closeMenu) {
            activeSectionMenuClose = null;
        }
    };

    const makeItem = (action, iconHtml, initialText, handler) => {
        const item = document.createElement('div');
        item.className = 'menu-item';
        item.setAttribute('role', 'menuitem');
        item.setAttribute('tabindex', '0');
        item.setAttribute('data-action', action);
        item.innerHTML = `${iconHtml} <span></span>`;
        const span = item.querySelector('span');
        if (span) span.textContent = initialText;
        item.onclick = (e) => {
            e.stopPropagation();
            if (item.classList.contains('disabled')) return;
            handler(getIndex());
            closeMenu();
        };
        item.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                item.onclick(e);
            }
        });
        dropdown.appendChild(item);
        return { item, span };
    };

    const copyEntry = makeItem('copy', ICON_COPY_SVG, 'Copy Section', (idx) => {
        copySectionToClipboard(sectionType, idx, program);
        sendNotice(`Copied ${getLabel(idx)} to clipboard`, 'info');
    });
    const pasteEntry = makeItem('paste', ICON_PASTE_SVG, 'Paste Section', (idx) => {
        pasteSectionFromClipboard(sectionType, idx, program, onChangeCallback);
        if (onRefresh) onRefresh();
        sendNotice(`Pasted into ${getLabel(idx)}`, 'success');
    });
    makeItem('reset', ICON_RESET_SVG, 'Reset to Defaults', (idx) => {
        resetSectionToInit(sectionType, idx, program, onChangeCallback);
        if (onRefresh) onRefresh();
        sendNotice(`Reset ${getLabel(idx)} to defaults`, 'info');
    });
    makeItem('randomize', ICON_RANDOM_SVG, 'Smart Randomize', (idx) => {
        randomizeSection(sectionType, idx, program, onChangeCallback);
        if (onRefresh) onRefresh();
        sendNotice(`Randomized ${getLabel(idx)}`, 'success');
    });

    const updateMenuState = () => {
        const idx = getIndex();
        const clip = getSectionClipboard();
        const canPaste = !!(clip && clip.sectionType === sectionType);
        if (copyEntry.span) copyEntry.span.textContent = getCopyText(idx);
        pasteEntry.item.classList.toggle('disabled', !canPaste);
        pasteEntry.item.setAttribute('aria-disabled', canPaste ? 'false' : 'true');
        pasteEntry.item.setAttribute('tabindex', canPaste ? '0' : '-1');
    };

    menuBtn.onclick = (e) => {
        e.stopPropagation();
        const isOpen = dropdown.classList.contains('open');
        if (activeSectionMenuClose && activeSectionMenuClose !== closeMenu) {
            activeSectionMenuClose();
        }
        document.querySelectorAll('.card-dropdown-menu.open').forEach(m => m.classList.remove('open'));
        if (!isOpen) {
            updateMenuState();
            dropdown.classList.add('open');
            activeSectionMenuClose = closeMenu;
            if (typeof window !== 'undefined') {
                window.addEventListener('click', closeMenu);
            }
        }
    };

    menuWrap.appendChild(menuBtn);
    menuWrap.appendChild(dropdown);
    return menuWrap;
}

/**
 * Creates a synthesizer card with Action Menu (Copy, Paste, Reset, Randomize)
 */
function createSectionCard(title, sectionType, sectionIndex, program, onChangeCallback, opts = {}) {
    const card = document.createElement('div');
    card.className = `synth-card ${opts.className || ''}`;
    card.setAttribute('data-section-type', sectionType);
    card.setAttribute('data-section-index', sectionIndex);

    const head = document.createElement('div');
    head.className = 'synth-card-header';

    const titleGroup = document.createElement('div');
    titleGroup.className = 'card-title-group static';

    const titleText = document.createElement('span');
    titleText.className = 'card-title-text';
    titleText.textContent = title;
    titleGroup.appendChild(titleText);
    if (opts.memoryType) {
        titleGroup.appendChild(createMemoryIconButton({
            type: opts.memoryType,
            getIndex: opts.memoryIndex ?? null,
            label: opts.memoryLabel || title,
            onClick: opts.onOpenMemory || null
        }));
    }
    head.appendChild(titleGroup);

    const menuWrap = createSectionActionMenu({
        sectionType,
        getIndex: () => sectionIndex,
        getLabel: () => title,
        program,
        onChangeCallback,
        onRefresh: () => card.refresh()
    });
    head.appendChild(menuWrap);
    card.appendChild(head);

    const body = document.createElement('div');
    body.className = 'synth-card-body';
    card.appendChild(body);

    card.refresh = () => {
        card.querySelectorAll('[data-param]').forEach(el => {
            if (el.refresh) el.refresh();
        });
        card.querySelectorAll('.visualizer-box').forEach(v => {
            if (v.refresh) v.refresh();
        });
    };

    return { card, body };
}

function parseArpStepDrop(e, activeStepDrag) {
    try {
        const raw = e.dataTransfer && e.dataTransfer.getData ? e.dataTransfer.getData('text/plain') : '';
        const data = raw ? JSON.parse(raw) : (activeStepDrag !== null ? { kind: 'arp_step', stepIndex: activeStepDrag } : null);
        const srcIdx = data && data.kind === 'arp_step' ? data.stepIndex : null;
        return srcIdx >= 1 && srcIdx <= 16 ? srcIdx : null;
    } catch (err) {
        return null;
    }
}

function createSeqToolButton({ id, className, title, text, html, onClick }) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = className;
    btn.id = id;
    btn.title = title;
    if (html !== undefined) btn.innerHTML = html;
    else btn.textContent = text;
    if (onClick) btn.addEventListener('click', onClick);
    return btn;
}

function bindStepDropTarget({ el, getActiveStepDrag, isAllowed, getTip, checkChildLeave = false, onDrop }) {
    el.addEventListener('dragover', (e) => {
        const dragIdx = getActiveStepDrag();
        if (dragIdx === null || (isAllowed && !isAllowed(dragIdx))) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
        el.classList.add('slot-drop-hover');
        setAppDropTip(el, getTip(dragIdx));
    });
    el.addEventListener('dragleave', (e) => {
        e.stopPropagation();
        if (checkChildLeave && e.relatedTarget && typeof el.contains === 'function' && el.contains(e.relatedTarget)) {
            return;
        }
        el.classList.remove('slot-drop-hover');
        clearAppDropTip(el);
    });
    el.addEventListener('drop', (e) => {
        e.preventDefault();
        e.stopPropagation();
        el.classList.remove('slot-drop-hover');
        clearAppDropTip(el);
        const srcIdx = parseArpStepDrop(e, getActiveStepDrag());
        onDrop(srcIdx);
    });
}

function createArpToolbar({ container, getProg, onChangeCallback, getActiveStepDrag, clearActiveStepDrag, applyStepBatch }) {
    const header = document.createElement('div');
    header.className = 'sequencer-header';

    const titleGroup = document.createElement('div');
    titleGroup.className = 'sequencer-title-group';
    const titleSpan = document.createElement('span');
    titleSpan.className = 'sequencer-title';
    titleSpan.textContent = 'SEQUENCER';
    titleGroup.appendChild(titleSpan);
    titleGroup.appendChild(createMemoryIconButton({
        type: 'sequencer',
        label: 'Sequencer',
        title: 'Sequencer memory slots'
    }));
    header.appendChild(titleGroup);

    const toolsDiv = document.createElement('div');
    toolsDiv.className = 'sequencer-tools';

    const dropTargetBtns = [];
    const copyLabel = document.createElement('span');
    copyLabel.className = 'seq-copy-label';
    copyLabel.id = 'seq-copy-label';
    copyLabel.textContent = 'Copy';
    toolsDiv.appendChild(copyLabel);

    const setDropTargetsVisible = (visible) => {
        copyLabel.classList.toggle('is-visible', visible);
        dropTargetBtns.forEach((btn) => {
            btn.classList.toggle('is-visible', visible);
            if (!visible) btn.classList.remove('slot-drop-hover');
        });
    };

    const createCopyDropTarget = ({ id, label, title, mode }) => {
        const btn = createSeqToolButton({ id, className: 'btn btn-sm seq-copy-all-btn', title, text: label });
        bindStepDropTarget({
            el: btn,
            getActiveStepDrag,
            getTip: (dragIdx) => `Drop to copy ${label.toLowerCase()} from Step ${dragIdx} to all steps`,
            onDrop: (srcIdx) => {
                setDropTargetsVisible(false);
                const prog = getProg();
                if (prog && srcIdx !== null) {
                    const srcPad = srcIdx.toString().padStart(2, '0');
                    const srcNote = prog.getValue(`ARP_PTN_STEP${srcPad}`);
                    const srcMod = prog.getValue(`ARP_PTN_STEP_MOD${srcPad}`);
                    commitBatch(prog, `${label} from Step ${srcIdx}`, (setParam) => {
                        for (let dst = 1; dst <= 16; dst++) {
                            if (dst === srcIdx) continue;
                            if (mode === 'both') {
                                copySection('arp_step', srcIdx, 'arp_step', dst, prog, onChangeCallback);
                            } else {
                                const dstPad = dst.toString().padStart(2, '0');
                                const key = mode === 'note' ? `ARP_PTN_STEP${dstPad}` : `ARP_PTN_STEP_MOD${dstPad}`;
                                setParam(key, mode === 'note' ? srcNote : srcMod);
                            }
                        }
                    }, onChangeCallback);
                    container.refresh();
                    if (window.app && window.app.showNotification) {
                        window.app.showNotification(`${label}: Step ${srcIdx} applied to all steps`, 'success');
                    }
                }
                clearActiveStepDrag();
            }
        });

        dropTargetBtns.push(btn);
        toolsDiv.appendChild(btn);
    };

    [
        { id: 'seq-copy-all-btn', label: 'All', title: 'Drop a step here to copy Note and Mod to all 16 steps', mode: 'both' },
        { id: 'seq-copy-note-btn', label: 'Note', title: 'Drop a step here to copy Note to all 16 steps', mode: 'note' },
        { id: 'seq-copy-mod-btn', label: 'Mod', title: 'Drop a step here to copy Mod to all 16 steps', mode: 'mod' }
    ].forEach(createCopyDropTarget);

    const createToolGroup = (id, labelText) => {
        const group = document.createElement('div');
        group.className = 'seq-tool-group';
        group.id = id;
        const lbl = document.createElement('span');
        lbl.className = 'seq-group-label';
        lbl.textContent = labelText;
        group.appendChild(lbl);
        return group;
    };

    // Note section
    const noteGroup = createToolGroup('seq-note-tools', 'Note');

    let includeChords = true;
    const { button: chordsBtn, setOn: setChordsOn } = createToggleButtonElement({
        id: 'seq-chords-btn',
        className: 'btn-param-toggle seq-chords-btn',
        label: 'Chords',
        title: 'Include Chord steps when randomizing pattern (Click to toggle)',
        showStateBadge: true,
        initialOn: true
    });
    chordsBtn.addEventListener('click', (e) => {
        e.preventDefault();
        includeChords = !includeChords;
        setChordsOn(includeChords);
    });
    noteGroup.appendChild(chordsBtn);

    const chordsArrow = document.createElement('span');
    chordsArrow.className = 'seq-tool-arrow';
    chordsArrow.setAttribute('aria-hidden', 'true');
    chordsArrow.textContent = '←';
    noteGroup.appendChild(chordsArrow);

    const basePool = [0, 0, 1, 2, 3, 4, 5, 6, 10, 11]; // Musical probability weights (3 = < -1, 10 = > +1, 11 = Chord)
    [
        {
            id: 'seq-random-btn',
            className: 'btn-slot-icon',
            title: 'Randomize Note steps',
            html: ICON_RANDOM_SVG,
            onClick: () => {
                const pool = includeChords ? basePool : basePool.filter(v => v !== 11);
                applyStepBatch('Randomize Arp Note Pattern', (numStr, setStepParam) => {
                    setStepParam(`ARP_PTN_STEP${numStr}`, pool[Math.floor(Math.random() * pool.length)]);
                });
            }
        },
        {
            id: 'seq-clear-btn',
            className: 'btn-slot-icon btn-slot-clear',
            title: 'Clear all Note steps to Off',
            text: '✕',
            onClick: () => applyStepBatch('Clear Arp Note Pattern', (numStr, setStepParam) => setStepParam(`ARP_PTN_STEP${numStr}`, 1))
        },
        {
            id: 'seq-note-auto-btn',
            className: 'btn-slot-icon seq-btn-auto',
            title: 'Fill all Note steps with Auto',
            text: 'A',
            onClick: () => applyStepBatch('Fill Arp Note Pattern with Auto', (numStr, setStepParam) => setStepParam(`ARP_PTN_STEP${numStr}`, 0))
        }
    ].forEach(cfg => noteGroup.appendChild(createSeqToolButton(cfg)));

    toolsDiv.appendChild(noteGroup);

    // Mod section
    const modGroup = createToolGroup('seq-mod-tools', 'Mod');
    [
        {
            id: 'seq-mod-random-btn',
            className: 'btn-slot-icon',
            title: 'Randomize Mod levels',
            html: ICON_RANDOM_SVG,
            onClick: () => applyStepBatch('Randomize Arp Mod Pattern', (numStr, setStepParam) => setStepParam(`ARP_PTN_STEP_MOD${numStr}`, Math.floor(Math.random() * 4)))
        },
        {
            id: 'seq-mod-clear-btn',
            className: 'btn-slot-icon btn-slot-clear',
            title: 'Reset all Mod levels to Mid',
            text: '✕',
            onClick: () => applyStepBatch('Clear Arp Mod Pattern to Mid', (numStr, setStepParam) => setStepParam(`ARP_PTN_STEP_MOD${numStr}`, 1))
        }
    ].forEach(cfg => modGroup.appendChild(createSeqToolButton(cfg)));

    toolsDiv.appendChild(modGroup);
    header.appendChild(toolsDiv);

    return { header, setDropTargetsVisible };
}

function createStepSelect({ className, title, options, shortLabels, extraAttrs, onChange }) {
    const selectEl = document.createElement('select');
    selectEl.className = className;
    selectEl.title = title;
    if (extraAttrs) {
        for (const [k, v] of Object.entries(extraAttrs)) {
            selectEl.setAttribute(k, v);
        }
    }

    const shortEntries = [];
    options.forEach((txt, idx) => {
        const opt = document.createElement('option');
        opt.value = idx;
        opt.textContent = txt;
        if (shortLabels && shortLabels[idx]) {
            shortEntries.push({ opt, shortLabel: shortLabels[idx], longLabel: txt });
        }
        selectEl.appendChild(opt);
    });

    if (shortEntries.length > 0) {
        const showLong = () => shortEntries.forEach(({ opt, longLabel }) => { opt.textContent = longLabel; });
        const showShort = () => shortEntries.forEach(({ opt, shortLabel }) => { opt.textContent = shortLabel; });
        showShort();
        selectEl.addEventListener('mousedown', showLong);
        selectEl.addEventListener('focus', showLong);
        selectEl.addEventListener('blur', showShort);
        selectEl.addEventListener('change', showShort);
    }

    selectEl.addEventListener('change', () => onChange(parseInt(selectEl.value, 10)));
    return selectEl;
}

function createArpStepColumn({
    stepIndex,
    getProg,
    onChangeCallback,
    stepsGrid,
    getActiveStepDrag,
    setActiveStepDrag,
    setDropTargetsVisible,
    refreshContainer
}) {
    const numStr = stepIndex.toString().padStart(2, '0');
    const stepKey = `ARP_PTN_STEP${numStr}`;
    const modKey = `ARP_PTN_STEP_MOD${numStr}`;

    const col = document.createElement('div');
    col.className = 'step-col';
    col.setAttribute('data-step', stepIndex);
    col.setAttribute('draggable', 'true');
    col.title = `Step ${stepIndex} • Drag to copy to another step or "Copy to all"`;

    col.addEventListener('dragstart', (e) => {
        setActiveStepDrag(stepIndex);
        if (e.dataTransfer) {
            e.dataTransfer.effectAllowed = 'copy';
            e.dataTransfer.setData('text/plain', JSON.stringify({ kind: 'arp_step', stepIndex }));
        }
        col.classList.add('is-dragging');
        setDropTargetsVisible(true);
    });
    col.addEventListener('dragend', () => {
        setActiveStepDrag(null);
        col.classList.remove('is-dragging');
        setDropTargetsVisible(false);
        stepsGrid.querySelectorAll('.step-col.slot-drop-hover').forEach(el => {
            el.classList.remove('slot-drop-hover');
            clearAppDropTip(el);
        });
        clearAppDropTip(null);
    });
    bindStepDropTarget({
        el: col,
        getActiveStepDrag,
        isAllowed: (dragIdx) => dragIdx !== stepIndex,
        getTip: (dragIdx) => `Drop to copy Step ${dragIdx} to Step ${stepIndex}`,
        checkChildLeave: true,
        onDrop: (srcIdx) => {
            setDropTargetsVisible(false);
            if (srcIdx !== null && srcIdx !== stepIndex) {
                copySection('arp_step', srcIdx, 'arp_step', stepIndex, getProg(), onChangeCallback);
                refreshContainer();
                if (window.app && window.app.showNotification) {
                    window.app.showNotification(`Copied Step ${srcIdx} to Step ${stepIndex}`, 'success');
                }
            }
            setActiveStepDrag(null);
        }
    });

    const stepNum = document.createElement('div');
    stepNum.className = 'step-number';
    stepNum.textContent = stepIndex;

    let modeBtn = null;
    let modBtn = null;

    function updateStep() {
        const prog = getProg();
        if (!prog) return;

        const stepCount = prog.getValue('ARP_PTN_LENGTH') + 1; // stored 0..15 = 1..16 steps
        col.classList.toggle('step-disabled', stepIndex > stepCount);

        const modeVal = prog.getValue(stepKey);
        modeBtn.value = modeVal;
        modeBtn.setAttribute('data-mode', modeVal);
        modeBtn.classList.toggle('active', modeVal !== 1); // 1 is Off

        const modVal = prog.getValue(modKey);
        modBtn.value = modVal;
        modBtn.setAttribute('data-mod', modVal);
    }

    modeBtn = createStepSelect({
        className: 'step-mode-btn',
        title: `Step ${stepIndex} note mode`,
        options: LOOKUPS.arpStepModes,
        shortLabels: { 3: '<-1', 10: '>+1', 11: 'Cho' },
        onChange: (next) => {
            commitParamValue(getProg, stepKey, next, onChangeCallback);
            updateStep();
        }
    });

    modBtn = createStepSelect({
        className: 'step-mod-btn',
        title: `Step ${stepIndex} modulation level`,
        options: LOOKUPS.arpGates,
        shortLabels: { 3: 'Rnd' },
        onChange: (next) => {
            commitParamValue(getProg, modKey, next, onChangeCallback);
            updateStep();
        }
    });

    col.appendChild(stepNum);
    col.appendChild(modeBtn);
    col.appendChild(modBtn);

    return { col, updateStep, stepKey, modKey };
}

/**
 * Creates a 16-step Arpeggiator pattern sequencer control
 */
function createArpSequencer(program, onChangeCallback) {
    const container = document.createElement('div');
    container.className = 'arp-sequencer-card';
    const getProg = () => resolveProgram(program);

    let activeStepDrag = null;

    const applyStepBatch = (groupLabel, applyFn) => {
        commitBatch(getProg(), groupLabel, (setStepParam) => {
            for (let i = 1; i <= 16; i++) {
                applyFn(i.toString().padStart(2, '0'), setStepParam);
            }
        }, onChangeCallback);
        container.refresh();
    };

    const { header, setDropTargetsVisible } = createArpToolbar({
        container,
        getProg,
        onChangeCallback,
        getActiveStepDrag: () => activeStepDrag,
        clearActiveStepDrag: () => { activeStepDrag = null; },
        applyStepBatch
    });
    container.appendChild(header);

    const stepsGrid = document.createElement('div');
    stepsGrid.className = 'steps-grid';
    const stepElements = [];

    for (let i = 1; i <= 16; i++) {
        const step = createArpStepColumn({
            stepIndex: i,
            getProg,
            onChangeCallback,
            stepsGrid,
            getActiveStepDrag: () => activeStepDrag,
            setActiveStepDrag: (val) => { activeStepDrag = val; },
            setDropTargetsVisible,
            refreshContainer: () => container.refresh()
        });
        stepsGrid.appendChild(step.col);
        stepElements.push(step);
    }

    container.appendChild(stepsGrid);
    container.refresh = () => stepElements.forEach(s => s.updateStep());
    container.refresh();

    return container;
}

if (typeof globalThis !== 'undefined') {
    globalThis.ICON_COPY_SVG = ICON_COPY_SVG;
    globalThis.ICON_PASTE_SVG = ICON_PASTE_SVG;
    globalThis.ICON_MEMORY_SVG = ICON_MEMORY_SVG;
    globalThis.ICON_RANDOM_SVG = ICON_RANDOM_SVG;
    globalThis.ICON_RESET_SVG = ICON_RESET_SVG;
    globalThis.createMemoryIconButton = createMemoryIconButton;
    globalThis.createSectionActionMenu = createSectionActionMenu;
    globalThis.createOscAlgoSelect = createOscAlgoSelect;
    globalThis.readCssToken = readCssToken;
    globalThis.getEffectiveColorScheme = getEffectiveColorScheme;
}

