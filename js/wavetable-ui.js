/**
 * Wavetable Creator, Editor, and Local Library UI Controller for MicroMonsta 2 Editor.
 * Provides a local IndexedDB Wavetable Library, multi-format WAV importer, interactive
 * 33 x 512 multi-slice editor (waterfall, freehand draw, 64-partial harmonics,
 * generators, DSP transforms, linear/spectral morph), Web Audio auditioning,
 * and compliant 33 x 512 WAV export for Audiothingies' official transfer utility.
 */

const WT_NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const WT_MIN_MIDI_NOTE = 12; // C0
const WT_MAX_MIDI_NOTE = 108; // C8
const WT_NOTE_LABELS = Array.from(
    { length: WT_MAX_MIDI_NOTE - WT_MIN_MIDI_NOTE + 1 },
    (_, i) => `${WT_NOTE_NAMES[(WT_MIN_MIDI_NOTE + i) % 12]}${Math.floor((WT_MIN_MIDI_NOTE + i) / 12) - 1}`
);

function parseWtNoteDisplay(str) {
    if (!str) return null;
    const trimmed = String(str).trim().toUpperCase();
    const idx = WT_NOTE_LABELS.findIndex(n => n.toUpperCase() === trimmed);
    if (idx !== -1) return idx;
    const num = parseInt(trimmed, 10);
    return Number.isNaN(num) ? null : num - WT_MIN_MIDI_NOTE;
}

class WavetableUI {
    constructor(app) {
        this.app = app;
        this.activeSlice = 0;  // 0..32
        this.selectAll = false;
        this.editorMode = 'draw'; // 'draw' | 'harmonics'
        this.harmonicView = 'mag'; // 'mag' | 'phase'
        this.searchQuery = '';
        this.previewShape = 0;
        this.auditionNote = 48; // C3 (12..108 => C0..C8)
        this.auditionVolume = 100; // 0..127
        this.playOnHold = true;
        this.sliceClipboard = null;
        this.currentTable = null; // MM2Wavetable currently open in editor
        this.auditioner = typeof WavetableAuditioner !== 'undefined' ? new WavetableAuditioner() : null;
        this._importState = {
            open: false,
            fileName: '',
            decoded: null,
            frameSize: 'auto',
            removeDc: true,
            normalize: 'table',
            zeroCrossAlign: false
        };
    }

    get library() {
        return this.app ? this.app.wavetableLibrary : null;
    }

    _ensureWorkingTable() {
        if (!this.currentTable) {
            this.currentTable = WavetableEngine.createBlankWavetable('New Table', 'basic-morph');
        }
        return this.currentTable;
    }

    _midiNoteToHz(note) {
        return 440 * Math.pow(2, (note - 69) / 12);
    }

    _exportWavetable(wt) {
        if (!wt) return;
        const bytes = WavetableEngine.encodeWavBuffer(wt, { bitDepth: 16, sampleRate: 44100 });
        const safe = (wt.name || 'wavetable').replace(/[^a-zA-Z0-9_-]/g, '_');
        if (typeof PatchLibrarian !== 'undefined' && PatchLibrarian.downloadBlob) {
            PatchLibrarian.downloadBlob(bytes, `${safe}_33x512.wav`);
        }
        this.app && this.app.showNotification && this.app.showNotification(
            `Exported "${safe}_33x512.wav". Load it onto hardware with the Audiothingies Transfer Utility.`,
            'success'
        );
    }

    _getKeyframeToggleLabel(wt) {
        if (this.selectAll) {
            return wt.keyframeMask.every(Boolean) ? 'Unmark All Keyframes' : 'Mark All Keyframes';
        }
        return wt.keyframeMask[this.activeSlice] ? 'Unmark Keyframe' : 'Mark Keyframe';
    }

    _snapshotState() {
        const wt = this.currentTable;
        if (!wt) return null;
        return {
            table: wt.clone(),
            activeSlice: this.activeSlice,
            selectAll: !!this.selectAll,
            previewShape: this.previewShape
        };
    }

    _recordUndo(prevSnapshot, label) {
        if (!prevSnapshot || !this.app || !this.app.historyManager || typeof this.app.historyManager.recordWavetableUndo !== 'function') {
            return;
        }
        const nextSnapshot = this._snapshotState();
        if (!nextSnapshot) return;
        this.app.historyManager.recordWavetableUndo(prevSnapshot, nextSnapshot, label);
    }

    _uniqueWavetableName(baseName) {
        const clean = sanitizeWavetableName(baseName) || 'Untitled';
        const existing = new Set((this.library ? this.library.wavetables : []).map(t => t.name.toLowerCase()));
        if (!existing.has(clean.toLowerCase())) return clean;
        for (let n = 2; n < 1000; n++) {
            const suffix = ` ${n}`;
            const base = clean.slice(0, Math.max(0, MM2_WT_NAME_MAX - suffix.length)).trimEnd();
            const candidate = sanitizeWavetableName(`${base}${suffix}`);
            if (candidate && !existing.has(candidate.toLowerCase())) return candidate;
        }
        return clean;
    }

    applyHistorySnapshot(snapshot) {
        if (!snapshot || !snapshot.table) return;
        this.currentTable = snapshot.table.clone();
        this.activeSlice = Math.max(0, Math.min(MM2_WT_SLICES - 1, snapshot.activeSlice || 0));
        this.selectAll = !!snapshot.selectAll;
        this.previewShape = Math.max(0, Math.min(127, snapshot.previewShape || 0));
        this._syncAuditioner();
        this.render();
    }

    toggleKeyframe() {
        const wt = this._ensureWorkingTable();
        const prevSnap = this._snapshotState();
        let label;
        if (this.selectAll) {
            const nextState = !wt.keyframeMask.every(Boolean);
            for (let s = 0; s < MM2_WT_SLICES; s++) {
                wt.keyframeMask[s] = nextState;
            }
            label = nextState ? 'Mark All Keyframes' : 'Unmark All Keyframes';
        } else {
            const nextState = !wt.keyframeMask[this.activeSlice];
            wt.keyframeMask[this.activeSlice] = nextState;
            label = nextState ? `Mark Keyframe ${this.activeSlice + 1}` : `Unmark Keyframe ${this.activeSlice + 1}`;
        }
        this._recordUndo(prevSnap, label);
        this.render();
    }

    selectSlice(index) {
        const clamped = Math.max(0, Math.min(MM2_WT_SLICES - 1, Math.round(index)));
        this.selectAll = false;
        this.activeSlice = clamped;
        this.previewShape = Math.round((clamped / (MM2_WT_SLICES - 1)) * 127);
        this._syncAuditioner();
        this.render();
    }

    toggleAudition() {
        if (this.auditioner && this.auditioner.isPlaying) {
            this.stopAudition();
            return false;
        }
        return this._startAudition(this._ensureWorkingTable());
    }

    _applyTransform(fn, label = 'Transform') {
        const wt = this._ensureWorkingTable();
        const prevSnap = this._snapshotState();
        if (this.selectAll) {
            for (let s = 0; s < MM2_WT_SLICES; s++) {
                wt.setSlice(s, fn(wt.getSlice(s)), { markKeyframe: false });
            }
        } else {
            wt.setSlice(this.activeSlice, fn(wt.getSlice(this.activeSlice)), { markKeyframe: true });
        }
        this._recordUndo(prevSnap, this.selectAll ? `${label} (All)` : label);
        this._syncAuditioner();
        this.render();
    }

    /**
     * Handles Wavetables view keyboard shortcuts. Returns true if the event was handled.
     */
    handleKeyDown(e) {
        if (!e || e.ctrlKey || e.metaKey || e.altKey) return false;
        const target = e.target;
        const tag = target && target.tagName ? target.tagName : '';
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (target && target.isContentEditable)) {
            return false;
        }
        const key = e.key || '';
        const lower = key.toLowerCase();
        if (key === 'ArrowUp') {
            if (e.preventDefault) e.preventDefault();
            this.selectSlice(this.activeSlice + 1);
            return true;
        }
        if (key === 'ArrowDown') {
            if (e.preventDefault) e.preventDefault();
            this.selectSlice(this.activeSlice - 1);
            return true;
        }
        if (key === 'Home') {
            if (e.preventDefault) e.preventDefault();
            this.selectSlice(0);
            return true;
        }
        if (key === 'End') {
            if (e.preventDefault) e.preventDefault();
            this.selectSlice(MM2_WT_SLICES - 1);
            return true;
        }
        if (e.code === 'Space' || key === ' ') {
            if (e.repeat) return true;
            if (e.preventDefault) e.preventDefault();
            this.toggleAudition();
            return true;
        }
        if (lower === 'k') {
            if (e.repeat) return true;
            if (e.preventDefault) e.preventDefault();
            this.toggleKeyframe();
            return true;
        }
        if (lower === 'a') {
            if (e.repeat) return true;
            if (e.preventDefault) e.preventDefault();
            this.selectAll = !this.selectAll;
            this.render();
            return true;
        }
        if (lower === 'n') {
            if (e.repeat) return true;
            if (e.preventDefault) e.preventDefault();
            this._applyTransform((s) => WavetableEngine.normalizeSlice(s), 'Normalize');
            return true;
        }
        if (lower === 'd') {
            if (e.repeat) return true;
            if (e.preventDefault) e.preventDefault();
            this._applyTransform((s) => WavetableEngine.removeDcOffset(s), 'DC Remove');
            return true;
        }
        return false;
    }

    _syncAuditioner() {
        if (this.auditioner && this.auditioner.isPlaying && this.currentTable) {
            this.auditioner.update(
                this.currentTable,
                this.previewShape,
                this._midiNoteToHz(this.auditionNote),
                this.auditionVolume
            );
        }
    }

    _startAudition(wt = null) {
        const table = wt || this.currentTable;
        if (!this.auditioner || !table) return false;
        return this.auditioner.start(
            table,
            this.previewShape,
            this._midiNoteToHz(this.auditionNote),
            this.auditionVolume
        );
    }

    loadWavetable(wt) {
        if (!wt) return;
        const prevSnap = this._snapshotState();
        this.currentTable = wt.clone();
        this._recordUndo(prevSnap, `Load "${wt.name}"`);
        this._syncAuditioner();
        this.render();
    }

    stopAudition() {
        if (this.auditioner && this.auditioner.isPlaying) {
            this.auditioner.stop();
        }
    }

    destroy() {
        this.stopAudition();
    }

    _makeSparklineSvg(samples, width = 76, height = 22) {
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
        svg.setAttribute('class', 'wt-sparkline');
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        const n = Math.min(64, samples.length);
        const mid = height / 2;
        const amp = mid - 2;
        const parts = [];
        for (let i = 0; i < n; i++) {
            const sampleIdx = Math.floor((i / (n - 1)) * (samples.length - 1));
            const x = ((i / (n - 1)) * width).toFixed(1);
            const y = (mid - samples[sampleIdx] * amp).toFixed(1);
            parts.push((i === 0 ? 'M ' : 'L ') + x + ' ' + y);
        }
        path.setAttribute('d', parts.join(' '));
        svg.appendChild(path);
        return svg;
    }

    openImportDialog() {
        if (typeof document === 'undefined') return;
        const dlg = document.getElementById('wt-import-dialog');
        const body = document.getElementById('wt-import-dialog-body');
        const confirmBtn = document.getElementById('btn-wt-import-confirm');
        const cancelBtn = document.getElementById('wt-import-cancel-btn');
        if (!dlg || !body) return;

        const updateStatus = (statusEl) => {
            if (!statusEl) return;
            if (this._importState.decoded) {
                const d = this._importState.decoded;
                const hint = d.detectedFrameSize ? ` · Serum clm frame ${d.detectedFrameSize}` : '';
                statusEl.textContent = `Loaded "${this._importState.fileName}": ${d.samples.length} samples, ${d.bitsPerSample}-bit, ${d.sampleRate} Hz${hint}`;
            } else {
                statusEl.textContent = 'No WAV file selected yet.';
            }
            if (confirmBtn) confirmBtn.disabled = !this._importState.decoded;
        };

        body.innerHTML = '';

        const fileInput = document.createElement('input');
        fileInput.type = 'file';
        fileInput.accept = '.wav,audio/wav';
        fileInput.id = 'wt-wav-file-input';

        const status = document.createElement('div');
        status.className = 'wt-import-status';
        updateStatus(status);

        fileInput.onchange = async () => {
            const file = fileInput.files && fileInput.files[0];
            if (!file) return;
            try {
                const buf = await file.arrayBuffer();
                const decoded = WavetableEngine.decodeWavBuffer(buf);
                this._importState.decoded = decoded;
                this._importState.fileName = file.name.replace(/\.wav$/i, '');
                updateStatus(status);
            } catch (err) {
                this.app && this.app.showNotification && this.app.showNotification(`WAV import error: ${err.message}`, 'error');
            }
        };

        const row1 = document.createElement('div');
        row1.className = 'wt-import-controls';
        row1.appendChild(fileInput);

        const frameSel = document.createElement('select');
        frameSel.className = 'control-select';
        for (const [val, label] of [['auto', 'Frame: Auto'], ['512', '512 (MM2)'], ['1024', '1024'], ['2048', '2048 (Serum)'], ['256', '256']]) {
            const opt = document.createElement('option');
            opt.value = val;
            opt.textContent = label;
            if (String(this._importState.frameSize) === val) opt.selected = true;
            frameSel.appendChild(opt);
        }
        frameSel.onchange = () => { this._importState.frameSize = frameSel.value; };
        row1.appendChild(frameSel);

        const normSel = document.createElement('select');
        normSel.className = 'control-select';
        for (const [val, label] of [['table', 'Norm: Table'], ['slice', 'Norm: Per-Slice'], ['none', 'Norm: Off']]) {
            const opt = document.createElement('option');
            opt.value = val;
            opt.textContent = label;
            if (this._importState.normalize === val) opt.selected = true;
            normSel.appendChild(opt);
        }
        normSel.onchange = () => { this._importState.normalize = normSel.value; };
        row1.appendChild(normSel);

        const makeChk = (label, checked, onChange) => {
            const lbl = document.createElement('label');
            lbl.className = 'wt-check-label';
            const chk = document.createElement('input');
            chk.type = 'checkbox';
            chk.checked = checked;
            chk.onchange = () => onChange(chk.checked);
            lbl.appendChild(chk);
            const lblSpan = document.createElement('span');
            lblSpan.textContent = label;
            lbl.appendChild(lblSpan);
            return lbl;
        };
        row1.appendChild(makeChk('Remove DC', this._importState.removeDc, (v) => { this._importState.removeDc = v; }));
        row1.appendChild(makeChk('Zero-Cross', this._importState.zeroCrossAlign, (v) => { this._importState.zeroCrossAlign = v; }));
        body.appendChild(row1);
        body.appendChild(status);

        if (cancelBtn) {
            cancelBtn.onclick = () => {
                this._importState.open = false;
                if (typeof dlg.close === 'function') dlg.close('cancel');
                else dlg.open = false;
            };
        }
        if (confirmBtn) {
            confirmBtn.onclick = () => {
                if (!this._importState.decoded || !this.library) return;
                try {
                    const wt = WavetableEngine.convertAudioToMM2Wavetable(this._importState.decoded.samples, {
                        name: this._importState.fileName,
                        frameSize: this._importState.frameSize,
                        detectedFrameSize: this._importState.decoded.detectedFrameSize,
                        removeDc: this._importState.removeDc,
                        normalize: this._importState.normalize,
                        zeroCrossAlign: this._importState.zeroCrossAlign,
                        sampleRate: this._importState.decoded.sampleRate
                    });
                    this.library.addWavetable(wt);
                    const prevSnap = this._snapshotState();
                    this.currentTable = wt.clone();
                    this.activeSlice = 0;
                    this.previewShape = 0;
                    this._recordUndo(prevSnap, `Import "${wt.name}"`);
                    this._importState.open = false;
                    this._importState.decoded = null;
                    if (typeof dlg.close === 'function') dlg.close('import');
                    else dlg.open = false;
                    this.app && this.app.showNotification && this.app.showNotification(`Imported "${wt.name}" into library`, 'success');
                    this.render();
                } catch (err) {
                    this.app && this.app.showNotification && this.app.showNotification(`Conversion failed: ${err.message}`, 'error');
                }
            };
        }

        this._importState.open = true;
        if (typeof dlg.showModal === 'function') dlg.showModal();
        else dlg.open = true;
    }

    _getThemeColor(token, fallback) {
        if (typeof readCssToken === 'function') return readCssToken(token, fallback);
        return fallback;
    }

    _isLightTheme() {
        return typeof getEffectiveColorScheme === 'function' && getEffectiveColorScheme() === 'light';
    }

    redrawCanvases() {
        const wt = this.currentTable;
        if (!wt) return;
        if (this._waterfallCanvas) this._drawWaterfallCanvas(this._waterfallCanvas, wt);
        if (this._sliceCanvas) this._drawSliceEditorCanvas(this._sliceCanvas, wt);
    }

    _drawWaterfallCanvas(canvas, wt) {
        if (!canvas || typeof canvas.getContext !== 'function') return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const W = canvas.width;
        const H = canvas.height;
        const isLight = this._isLightTheme();
        const bgColor = this._getThemeColor('--bg-oled', '#0b0c0f');
        const activeColor = this._getThemeColor('--accent-cyan', '#00d2ff');
        const selAllColor = isLight ? 'rgba(0, 111, 140, 0.72)' : 'rgba(0, 210, 255, 0.72)';
        const kfColor = isLight ? 'rgba(168, 86, 0, 0.85)' : 'rgba(245, 138, 51, 0.85)';
        const idleColor = isLight ? 'rgba(82, 96, 116, 0.35)' : 'rgba(139, 150, 166, 0.32)';
        ctx.clearRect(0, 0, W, H);
        ctx.fillStyle = bgColor;
        ctx.fillRect(0, 0, W, H);

        for (let s = MM2_WT_SLICES - 1; s >= 0; s--) {
            const slice = wt.getSlice(s);
            const depth = s / (MM2_WT_SLICES - 1);
            const xOff = 18 + depth * 42;
            const yBase = H - 18 - depth * (H - 42);
            const width = W - 76;
            const amp = 14;

            ctx.beginPath();
            const step = 4;
            for (let i = 0; i < MM2_WT_SAMPLES; i += step) {
                const x = xOff + (i / (MM2_WT_SAMPLES - 1)) * width;
                const y = yBase - slice[i] * amp;
                if (i === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
            }
            const isActive = s === this.activeSlice;
            const isSelectedAll = !!this.selectAll;
            const isKf = !!wt.keyframeMask[s];
            ctx.strokeStyle = isActive
                ? activeColor
                : (isSelectedAll
                    ? selAllColor
                    : (isKf ? kfColor : idleColor));
            ctx.lineWidth = isActive ? 2 : (isSelectedAll ? 1.5 : (isKf ? 1.3 : 1));
            ctx.stroke();
        }
    }

    _waterfallSliceFromPointer(canvas, e) {
        const rect = canvas && canvas.getBoundingClientRect ? canvas.getBoundingClientRect() : null;
        if (!rect || rect.height <= 0) return null;
        const H = canvas.height || 128;
        const canvasY = ((e.clientY - rect.top) / rect.height) * H;
        const depth = Math.min(Math.max((H - 18 - canvasY) / (H - 42), 0), 1);
        return Math.min(MM2_WT_SLICES - 1, Math.max(0, Math.round(depth * (MM2_WT_SLICES - 1))));
    }

    _bindHoldRelease(canvas, onRelease) {
        const finish = () => {
            if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
                window.removeEventListener('pointerup', finish);
                window.removeEventListener('pointercancel', finish);
                window.removeEventListener('blur', finish);
            }
            onRelease();
        };
        if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
            window.addEventListener('pointerup', finish);
            window.addEventListener('pointercancel', finish);
            window.addEventListener('blur', finish);
        }
        return finish;
    }

    _wireWaterfallInteraction(canvas, wt, onSelectSlice) {
        if (!canvas || typeof canvas.addEventListener !== 'function') return;
        let active = false;
        let releaseCleanup = null;

        const selectFromEvent = (e) => {
            const sliceIdx = this._waterfallSliceFromPointer(canvas, e);
            if (sliceIdx === null) return;
            onSelectSlice(sliceIdx);
        };

        canvas.addEventListener('pointerdown', (e) => {
            if (e.button !== undefined && e.button !== 0) return;
            active = true;
            if (typeof canvas.setPointerCapture === 'function' && e.pointerId !== undefined) {
                try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
            }
            selectFromEvent(e);
            if (this.playOnHold) this._startAudition(wt);
            releaseCleanup = this._bindHoldRelease(canvas, () => {
                if (!active) return;
                active = false;
                this.stopAudition();
            });
        });

        canvas.addEventListener('pointermove', (e) => {
            if (!active) return;
            selectFromEvent(e);
        });

        const stop = () => {
            if (releaseCleanup) releaseCleanup();
        };
        canvas.addEventListener('pointerup', stop);
        canvas.addEventListener('pointercancel', stop);
    }

    _drawSliceEditorCanvas(canvas, wt) {
        if (!canvas || typeof canvas.getContext !== 'function') return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const W = canvas.width;
        const H = canvas.height;
        const bgColor = this._getThemeColor('--bg-oled', '#0b0c0f');
        const accentCyan = this._getThemeColor('--accent-cyan', '#00d2ff');
        const accentOrange = this._getThemeColor('--accent-orange', '#f58a33');
        const gridColor = this._getThemeColor('--oled-grid', 'rgba(255,255,255,0.08)');
        ctx.clearRect(0, 0, W, H);
        ctx.fillStyle = bgColor;
        ctx.fillRect(0, 0, W, H);

        const slice = wt.getSlice(this.activeSlice);

        if (this.editorMode === 'harmonics') {
            const { mags, phases } = WavetableEngine.computeHarmonics(slice, 64);
            const barW = W / 64;
            for (let k = 0; k < 64; k++) {
                const x = k * barW + 1;
                const bw = Math.max(2, barW - 2);
                if (this.harmonicView === 'mag') {
                    const h = Math.min(1, mags[k]) * (H - 16);
                    ctx.fillStyle = accentCyan;
                    ctx.fillRect(x, H - 8 - h, bw, h);
                } else {
                    const norm = phases[k] / Math.PI; // -1..1
                    const mid = H / 2;
                    const h = norm * (mid - 10);
                    ctx.fillStyle = accentOrange;
                    ctx.fillRect(x, h >= 0 ? mid - h : mid, bw, Math.abs(h));
                }
            }
            return;
        }

        // Grid zero line
        ctx.strokeStyle = gridColor;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, H / 2);
        ctx.lineTo(W, H / 2);
        ctx.stroke();

        // Active slice waveform
        ctx.strokeStyle = accentCyan;
        ctx.lineWidth = 2;
        ctx.beginPath();
        const mid = H / 2;
        const amp = mid - 12;
        for (let i = 0; i < MM2_WT_SAMPLES; i++) {
            const x = (i / (MM2_WT_SAMPLES - 1)) * W;
            const y = mid - slice[i] * amp;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        }
        ctx.stroke();
    }

    _wireSliceCanvasInteraction(canvas, wt, onUpdate) {
        if (!canvas || typeof canvas.addEventListener !== 'function') return;
        let drawing = false;
        let lastIdx = null;
        let lastVal = null;
        let releaseCleanup = null;
        let strokeBeforeSnap = null;
        let strokeChanged = false;
        let strokeLabel = '';

        const applyPointer = (e) => {
            const rect = canvas.getBoundingClientRect ? canvas.getBoundingClientRect() : null;
            if (!rect || rect.width <= 0 || rect.height <= 0) return;
            const nx = Math.min(Math.max((e.clientX - rect.left) / rect.width, 0), 1);
            const ny = Math.min(Math.max((e.clientY - rect.top) / rect.height, 0), 1);

            if (this.editorMode === 'harmonics') {
                const slice = wt.getSlice(this.activeSlice);
                const { mags, phases } = WavetableEngine.computeHarmonics(slice, 64);
                const k = Math.min(63, Math.floor(nx * 64));
                if (this.harmonicView === 'mag') {
                    mags[k] = Math.min(Math.max(1 - ny, 0), 1);
                } else {
                    phases[k] = (1 - ny * 2) * Math.PI;
                }
                const res = WavetableEngine.synthesizeFromHarmonics(mags, phases, { normalize: true });
                wt.setSlice(this.activeSlice, res, { markKeyframe: true });
                strokeChanged = true;
                onUpdate();
                return;
            }

            const idx = Math.min(MM2_WT_SAMPLES - 1, Math.round(nx * (MM2_WT_SAMPLES - 1)));
            const val = 1 - ny * 2;
            const slice = wt.getSlice(this.activeSlice);
            if (lastIdx !== null && lastIdx !== idx) {
                const lo = Math.min(lastIdx, idx);
                const hi = Math.max(lastIdx, idx);
                const span = hi - lo;
                for (let i = lo; i <= hi; i++) {
                    const t = span > 0 ? (i - lastIdx) / (idx - lastIdx) : 1;
                    slice[i] = Math.min(Math.max(lastVal + (val - lastVal) * t, -1), 1);
                }
            } else {
                slice[idx] = val;
            }
            lastIdx = idx;
            lastVal = val;
            wt.setSlice(this.activeSlice, slice, { markKeyframe: true });
            strokeChanged = true;
            onUpdate();
        };

        canvas.addEventListener('pointerdown', (e) => {
            if (e.button !== undefined && e.button !== 0) return;
            drawing = true;
            lastIdx = null;
            lastVal = null;
            strokeBeforeSnap = this._snapshotState();
            strokeChanged = false;
            strokeLabel = this.editorMode === 'harmonics'
                ? (this.harmonicView === 'mag' ? 'Edit Harmonics (Mag)' : 'Edit Harmonics (Phase)')
                : `Draw Slice ${this.activeSlice + 1}`;
            if (typeof canvas.setPointerCapture === 'function' && e.pointerId !== undefined) {
                try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
            }
            if (this.playOnHold) this._startAudition(wt);
            applyPointer(e);
            releaseCleanup = this._bindHoldRelease(canvas, () => {
                if (!drawing) return;
                drawing = false;
                lastIdx = null;
                lastVal = null;
                if (strokeChanged && strokeBeforeSnap) {
                    this._recordUndo(strokeBeforeSnap, strokeLabel);
                }
                strokeBeforeSnap = null;
                strokeChanged = false;
                this.stopAudition();
            });
        });
        canvas.addEventListener('pointermove', (e) => {
            if (!drawing) return;
            applyPointer(e);
        });
        const stop = () => {
            if (releaseCleanup) releaseCleanup();
        };
        canvas.addEventListener('pointerup', stop);
        canvas.addEventListener('pointercancel', stop);
    }

    _renderEditor() {
        const wt = this._ensureWorkingTable();
        const card = document.createElement('div');
        card.className = 'synth-card wt-editor-card';

        const head = document.createElement('div');
        head.className = 'synth-card-header wt-editor-header';

        const nameWrap = document.createElement('div');
        nameWrap.className = 'wt-name-wrap';
        const nameInput = document.createElement('input');
        nameInput.type = 'text';
        nameInput.className = 'input-name wt-name-input';
        nameInput.maxLength = MM2_WT_NAME_MAX;
        nameInput.value = wt.name;
        nameInput.title = 'Wavetable Name (up to 11 printable ASCII characters)';
        let nameBeforeSnap = null;
        nameInput.onfocus = () => {
            nameBeforeSnap = this._snapshotState();
        };
        nameInput.oninput = () => {
            if (!nameBeforeSnap) nameBeforeSnap = this._snapshotState();
            wt.name = sanitizeWavetableName(nameInput.value) || 'Untitled';
        };
        nameInput.onchange = () => {
            if (nameBeforeSnap && nameBeforeSnap.table.name !== wt.name) {
                this._recordUndo(nameBeforeSnap, 'Rename Wavetable');
            }
            nameBeforeSnap = null;
        };
        nameWrap.appendChild(nameInput);
        head.appendChild(nameWrap);

        const headBtns = document.createElement('div');
        headBtns.className = 'wt-editor-actions';

        const toneProgram = {
            getValue: (k) => (k === 'WT_AUDITION_NOTE' ? this.auditionNote - WT_MIN_MIDI_NOTE : this.auditionVolume),
            setValue: (k, v) => {
                if (k === 'WT_AUDITION_NOTE') {
                    this.auditionNote = Math.min(WT_MAX_MIDI_NOTE, Math.max(WT_MIN_MIDI_NOTE, WT_MIN_MIDI_NOTE + v));
                } else if (k === 'WT_AUDITION_VOLUME') {
                    this.auditionVolume = Math.min(127, Math.max(0, v));
                }
                this._syncAuditioner();
            }
        };
        const toneKnobs = document.createElement('div');
        toneKnobs.className = 'wt-tone-knobs';
        const noteKnob = createKnob('WT_AUDITION_NOTE', toneProgram, () => this._syncAuditioner(), {
            small: true,
            def: {
                label: 'Note',
                title: 'Audition Note (C0-C8)',
                min: 0,
                max: WT_NOTE_LABELS.length - 1,
                default: 48 - WT_MIN_MIDI_NOTE,
                values: WT_NOTE_LABELS,
                parseDisplay: parseWtNoteDisplay
            }
        });
        noteKnob.id = 'wt-note-knob';

        const volumeKnob = createKnob('WT_AUDITION_VOLUME', toneProgram, () => this._syncAuditioner(), {
            small: true,
            def: {
                label: 'Volume',
                title: 'Audition Volume (0-127)',
                min: 0,
                max: 127,
                default: 100
            }
        });
        volumeKnob.id = 'wt-volume-knob';
        const btnPlaySlices = document.createElement('button');
        btnPlaySlices.type = 'button';
        btnPlaySlices.id = 'btn-wt-play-slices';
        btnPlaySlices.className = 'btn btn-sm wt-play-slices-btn' + (this.playOnHold ? ' active' : ' btn-subtle');
        btnPlaySlices.textContent = 'Play Slices';
        btnPlaySlices.title = this.playOnHold
            ? 'Click-hold in editor plays notes (click to disable)'
            : 'Click-hold in editor is muted (click to enable)';
        btnPlaySlices.setAttribute('aria-pressed', this.playOnHold ? 'true' : 'false');
        btnPlaySlices.onclick = () => {
            this.playOnHold = !this.playOnHold;
            if (!this.playOnHold) this.stopAudition();
            this.render();
        };

        toneKnobs.appendChild(btnPlaySlices);
        toneKnobs.appendChild(noteKnob);
        toneKnobs.appendChild(volumeKnob);

        const btnNew = document.createElement('button');
        btnNew.type = 'button';
        btnNew.id = 'btn-wt-new';
        btnNew.className = 'btn btn-sm btn-subtle';
        btnNew.textContent = 'New';
        btnNew.onclick = () => {
            const prevSnap = this._snapshotState();
            this.currentTable = WavetableEngine.createBlankWavetable('New Table', 'basic-morph');
            this.activeSlice = 0;
            this.selectAll = false;
            this.previewShape = 0;
            this._recordUndo(prevSnap, 'New Wavetable');
            this._syncAuditioner();
            this.render();
        };

        const btnSave = document.createElement('button');
        btnSave.type = 'button';
        btnSave.id = 'btn-wt-save';
        btnSave.className = 'btn btn-sm btn-primary';
        btnSave.textContent = 'Save';
        btnSave.onclick = async () => {
            if (!this.library) return;
            const cleanName = sanitizeWavetableName(nameInput.value) || 'Untitled';
            wt.name = cleanName;
            const existingById = this.library.getWavetable(wt.id);
            const existingByName = existingById ? null : this.library.wavetables.find(
                t => t.id !== wt.id && t.name.toLowerCase() === cleanName.toLowerCase()
            );
            const target = existingById || existingByName || null;
            let saveAsNew = false;
            if (target && this.app) {
                const desc = existingById
                    ? `Overwrite "${existingById.name}" in your local library?`
                    : `A wavetable named "${existingByName.name}" already exists in your local library. Overwrite it?`;
                if (typeof this.app._choiceDialog === 'function') {
                    const choice = await this.app._choiceDialog({
                        title: 'Overwrite Wavetable?',
                        description: desc,
                        altLabel: 'Save to New',
                        altClass: 'btn-primary',
                        confirmLabel: 'Overwrite',
                        confirmClass: 'btn-warning'
                    });
                    if (choice === 'alt') {
                        saveAsNew = true;
                    } else if (choice !== 'confirm') {
                        return;
                    }
                } else if (typeof this.app._confirmDialog === 'function') {
                    const confirmed = await this.app._confirmDialog({
                        title: 'Overwrite Wavetable?',
                        description: desc,
                        confirmLabel: 'Overwrite',
                        confirmClass: 'btn-warning'
                    });
                    if (!confirmed) return;
                }
            }
            let saved;
            if (target && saveAsNew) {
                const copy = wt.clone({ newId: true });
                copy.name = this._uniqueWavetableName(cleanName);
                saved = this.library.addWavetable(copy);
            } else if (target) {
                const updated = wt.clone();
                updated.id = target.id;
                saved = this.library.updateWavetable(updated);
            } else {
                saved = this.library.addWavetable(wt.clone());
            }
            this.currentTable = saved.clone();
            this.app && this.app.showNotification && this.app.showNotification(`Saved "${saved.name}" to library`, 'success');
            this.render();
        };

        const btnSendHw = document.createElement('button');
        btnSendHw.type = 'button';
        btnSendHw.className = 'btn btn-sm btn-push';
        btnSendHw.id = 'btn-wt-send-hw';
        btnSendHw.textContent = 'Send to MM2';
        btnSendHw.title = 'Flash wavetable directly to a MicroMonsta 2 hardware slot (WT01–WT48)';
        btnSendHw.onclick = () => this.openSendDialog(wt);

        headBtns.appendChild(toneKnobs);
        headBtns.appendChild(btnNew);
        headBtns.appendChild(btnSave);
        headBtns.appendChild(btnSendHw);
        head.appendChild(headBtns);
        card.appendChild(head);

        const body = document.createElement('div');
        body.className = 'synth-card-body wt-editor-body';

        // Waterfall preview canvas
        const waterfall = document.createElement('canvas');
        waterfall.className = 'wt-waterfall-canvas';
        waterfall.width = 560;
        waterfall.height = 128;
        waterfall.title = 'Click or drag to select and audition any of the 33 slices';
        this._waterfallCanvas = waterfall;
        this._drawWaterfallCanvas(waterfall, wt);
        body.appendChild(waterfall);

        // Shape preview scrubber + slice strip
        const previewBar = document.createElement('div');
        previewBar.className = 'wt-preview-bar';
        const shapeLbl = document.createElement('span');
        shapeLbl.className = 'wt-preview-label';
        const updateShapeLabel = () => {
            if (this.selectAll) {
                shapeLbl.textContent = `All ${MM2_WT_SLICES} Slices Selected`;
            } else {
                const sl = (this.previewShape / 127) * (MM2_WT_SLICES - 1) + 1;
                shapeLbl.textContent = `Shape ${this.previewShape} · Slice ${sl.toFixed(1)} / ${MM2_WT_SLICES}`;
            }
        };
        updateShapeLabel();
        const shapeSlider = document.createElement('input');
        shapeSlider.type = 'range';
        shapeSlider.min = '0';
        shapeSlider.max = '127';
        shapeSlider.value = String(this.previewShape);
        shapeSlider.className = 'wt-shape-slider';
        previewBar.appendChild(shapeLbl);
        previewBar.appendChild(shapeSlider);
        body.appendChild(previewBar);

        const sliceStrip = document.createElement('div');
        sliceStrip.className = 'wt-slice-strip';
        const sliceButtons = [];
        const btnKf = document.createElement('button');
        btnKf.type = 'button';
        btnKf.id = 'btn-wt-keyframe';
        btnKf.className = 'btn btn-sm btn-subtle';

        const syncSliceControls = () => {
            updateShapeLabel();
            shapeSlider.value = String(this.previewShape);
            sliceButtons.forEach((sb, s) => {
                sb.classList.toggle('active', s === this.activeSlice || this.selectAll);
                sb.classList.toggle('selected-all', !!this.selectAll);
                sb.classList.toggle('keyframe', !!wt.keyframeMask[s]);
                sb.title = `Slice ${s + 1}${wt.keyframeMask[s] ? ' (Keyframe)' : ''}`;
            });
            btnKf.textContent = this._getKeyframeToggleLabel(wt);
            this._drawWaterfallCanvas(waterfall, wt);
            this._drawSliceEditorCanvas(sliceCanvas, wt);
        };

        for (let s = 0; s < MM2_WT_SLICES; s++) {
            const sb = document.createElement('button');
            sb.type = 'button';
            sb.className = 'wt-slice-btn' +
                (s === this.activeSlice || this.selectAll ? ' active' : '') +
                (this.selectAll ? ' selected-all' : '') +
                (wt.keyframeMask[s] ? ' keyframe' : '');
            sb.textContent = String(s + 1);
            sb.title = `Slice ${s + 1}${wt.keyframeMask[s] ? ' (Keyframe)' : ''}`;
            sb.onclick = () => {
                this.selectAll = false;
                this.activeSlice = s;
                this.previewShape = Math.round((s / (MM2_WT_SLICES - 1)) * 127);
                this._syncAuditioner();
                this.render();
            };
            sliceButtons.push(sb);
            sliceStrip.appendChild(sb);
        }
        body.appendChild(sliceStrip);

        shapeSlider.oninput = () => {
            this.selectAll = false;
            this.previewShape = parseInt(shapeSlider.value, 10) || 0;
            this.activeSlice = Math.round((this.previewShape / 127) * (MM2_WT_SLICES - 1));
            this._syncAuditioner();
            syncSliceControls();
        };

        // Slice mode toggle + morph/copy controls
        const modeBar = document.createElement('div');
        modeBar.className = 'wt-mode-bar';
        const modeGroup = document.createElement('div');
        modeGroup.className = 'wt-mode-group';

        const isHarmonics = this.editorMode === 'harmonics';
        const btnModeToggle = document.createElement('button');
        btnModeToggle.type = 'button';
        btnModeToggle.id = 'btn-wt-editor-mode';
        btnModeToggle.className = 'btn btn-sm wt-mode-toggle active';
        btnModeToggle.textContent = isHarmonics ? 'Harmonics' : 'Waveform';
        btnModeToggle.title = isHarmonics
            ? 'Switch to Waveform draw mode'
            : 'Switch to 64 Harmonics draw mode';
        btnModeToggle.setAttribute('aria-pressed', isHarmonics ? 'true' : 'false');
        btnModeToggle.onclick = () => {
            this.editorMode = isHarmonics ? 'draw' : 'harmonics';
            this.render();
        };

        const btnMorphLin = document.createElement('button');
        btnMorphLin.type = 'button';
        btnMorphLin.className = 'btn btn-sm btn-subtle';
        btnMorphLin.textContent = 'Morph Linear';
        btnMorphLin.onclick = () => {
            const prevSnap = this._snapshotState();
            WavetableEngine.morphAllKeyframes(wt, 'linear');
            this._recordUndo(prevSnap, 'Morph Linear');
            this._syncAuditioner();
            this.render();
        };

        const btnMorphSpec = document.createElement('button');
        btnMorphSpec.type = 'button';
        btnMorphSpec.className = 'btn btn-sm btn-subtle';
        btnMorphSpec.textContent = 'Morph Spectral';
        btnMorphSpec.onclick = () => {
            const prevSnap = this._snapshotState();
            WavetableEngine.morphAllKeyframes(wt, 'spectral');
            this._recordUndo(prevSnap, 'Morph Spectral');
            this._syncAuditioner();
            this.render();
        };

        const btnSelectAll = document.createElement('button');
        btnSelectAll.type = 'button';
        btnSelectAll.id = 'btn-wt-select-all';
        btnSelectAll.className = 'btn btn-sm' + (this.selectAll ? ' active' : ' btn-subtle');
        btnSelectAll.setAttribute('aria-pressed', this.selectAll ? 'true' : 'false');
        btnSelectAll.textContent = 'Select All';
        btnSelectAll.title = 'Select all 33 slices for Transform operations';
        btnSelectAll.onclick = () => {
            this.selectAll = !this.selectAll;
            this.render();
        };

        const btnCopySlice = document.createElement('button');
        btnCopySlice.type = 'button';
        btnCopySlice.className = 'btn btn-sm btn-subtle';
        btnCopySlice.textContent = 'Copy Slice';
        btnCopySlice.onclick = () => { this.sliceClipboard = wt.getSlice(this.activeSlice); };

        const btnPasteSlice = document.createElement('button');
        btnPasteSlice.type = 'button';
        btnPasteSlice.className = 'btn btn-sm btn-subtle';
        btnPasteSlice.textContent = 'Paste Slice';
        btnPasteSlice.disabled = !this.sliceClipboard;
        btnPasteSlice.onclick = () => {
            if (!this.sliceClipboard) return;
            const prevSnap = this._snapshotState();
            wt.setSlice(this.activeSlice, this.sliceClipboard, { markKeyframe: true });
            this._recordUndo(prevSnap, `Paste Slice ${this.activeSlice + 1}`);
            this._syncAuditioner();
            this.render();
        };

        btnKf.textContent = this._getKeyframeToggleLabel(wt);
        btnKf.onclick = () => this.toggleKeyframe();

        modeGroup.appendChild(btnModeToggle);
        if (isHarmonics) {
            const btnMag = document.createElement('button');
            btnMag.type = 'button';
            btnMag.className = 'btn btn-sm' + (this.harmonicView === 'mag' ? ' active' : '');
            btnMag.textContent = 'Mag';
            btnMag.onclick = () => { this.harmonicView = 'mag'; this.render(); };
            const btnPh = document.createElement('button');
            btnPh.type = 'button';
            btnPh.className = 'btn btn-sm' + (this.harmonicView === 'phase' ? ' active' : '');
            btnPh.textContent = 'Phase';
            btnPh.onclick = () => { this.harmonicView = 'phase'; this.render(); };
            modeGroup.appendChild(btnMag);
            modeGroup.appendChild(btnPh);
        }
        modeBar.appendChild(modeGroup);
        modeBar.appendChild(btnKf);
        modeBar.appendChild(btnCopySlice);
        modeBar.appendChild(btnPasteSlice);
        modeBar.appendChild(btnMorphLin);
        modeBar.appendChild(btnMorphSpec);
        modeBar.appendChild(btnSelectAll);
        body.appendChild(modeBar);

        const sliceCanvas = document.createElement('canvas');
        sliceCanvas.className = this.editorMode === 'harmonics' ? 'wt-harmonics-canvas' : 'wt-draw-canvas';
        sliceCanvas.width = 560;
        sliceCanvas.height = 140;
        sliceCanvas.title = 'Click and drag to edit waveform while auditioning tone';
        this._sliceCanvas = sliceCanvas;
        this._drawSliceEditorCanvas(sliceCanvas, wt);
        this._wireSliceCanvasInteraction(sliceCanvas, wt, () => {
            if (sliceButtons[this.activeSlice]) {
                sliceButtons[this.activeSlice].classList.toggle('keyframe', !!wt.keyframeMask[this.activeSlice]);
            }
            btnKf.textContent = this._getKeyframeToggleLabel(wt);
            this._drawSliceEditorCanvas(sliceCanvas, wt);
            this._drawWaterfallCanvas(waterfall, wt);
            this._syncAuditioner();
        });
        this._wireWaterfallInteraction(waterfall, wt, (sliceIdx) => {
            const wasSelectAll = this.selectAll;
            this.selectAll = false;
            this.activeSlice = sliceIdx;
            this.previewShape = Math.round((sliceIdx / (MM2_WT_SLICES - 1)) * 127);
            if (wasSelectAll) {
                btnSelectAll.className = 'btn btn-sm btn-subtle';
                btnSelectAll.setAttribute('aria-pressed', 'false');
            }
            syncSliceControls();
            this._syncAuditioner();
        });
        body.appendChild(sliceCanvas);

        // Generators row
        const genRow = document.createElement('div');
        genRow.className = 'wt-tools-row';
        const genLabel = document.createElement('span');
        genLabel.className = 'wt-tools-label';
        genLabel.textContent = 'Generate:';
        genRow.appendChild(genLabel);
        for (const [type, label] of [['sine', 'Sine'], ['triangle', 'Tri'], ['saw', 'Saw'], ['square', 'Sqr'], ['pulse', 'Pulse'], ['fold', 'Fold'], ['formant', 'Formant'], ['fm', 'FM'], ['chebyshev', 'Cheby']]) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'btn btn-sm btn-subtle';
            b.textContent = label;
            b.onclick = () => {
                const prevSnap = this._snapshotState();
                wt.setSlice(this.activeSlice, WavetableEngine.generateWave(type, 0.5), { markKeyframe: true });
                this._recordUndo(prevSnap, `Generate ${label}`);
                this._syncAuditioner();
                this.render();
            };
            genRow.appendChild(b);
        }
        body.appendChild(genRow);

        // DSP transforms row
        const dspRow = document.createElement('div');
        dspRow.className = 'wt-tools-row';
        const dspLabel = document.createElement('span');
        dspLabel.className = 'wt-tools-label';
        dspLabel.textContent = 'Transform:';
        dspRow.appendChild(dspLabel);
        const transforms = [
            ['Normalize', (s) => WavetableEngine.normalizeSlice(s)],
            ['DC Remove', (s) => WavetableEngine.removeDcOffset(s)],
            ['Invert', (s) => WavetableEngine.invertSlice(s)],
            ['Reverse', (s) => WavetableEngine.reverseSlice(s)],
            ['Mirror', (s) => WavetableEngine.mirrorSlice(s)],
            ['Phase +1/8', (s) => WavetableEngine.phaseShiftSlice(s, 0.125)],
            ['Smooth', (s) => WavetableEngine.smoothSlice(s, 1)],
            ['Fold', (s) => WavetableEngine.foldSlice(s, 1.6)]
        ];
        for (const [label, fn] of transforms) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'btn btn-sm btn-subtle wt-transform-btn';
            b.textContent = label;
            b.onclick = () => this._applyTransform(fn, label);
            dspRow.appendChild(b);
        }
        body.appendChild(dspRow);

        card.appendChild(body);
        return card;
    }

    startInlineWavetableRename(id, nameEl) {
        if (!nameEl || (nameEl.querySelector && nameEl.querySelector('input')) || !this.library) return;
        const wt = this.library.getWavetable(id);
        if (!wt) return;

        const originalName = wt.name;
        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'wt-library-name-input';
        input.maxLength = MM2_WT_NAME_MAX;
        input.value = originalName;
        input.setAttribute('aria-label', 'Rename wavetable');

        nameEl.textContent = '';
        nameEl.appendChild(input);
        if (input.focus) input.focus();
        if (input.select) input.select();

        let finished = false;
        const finish = (save) => {
            if (finished) return;
            finished = true;

            if (input.parentNode === nameEl && nameEl.removeChild) {
                nameEl.removeChild(input);
            } else if (nameEl.children) {
                nameEl.children = nameEl.children.filter(c => c !== input);
            }

            if (!save) {
                nameEl.textContent = originalName;
                return;
            }

            const clean = sanitizeWavetableName(input.value);
            if (!clean) {
                nameEl.textContent = originalName;
                this.app && this.app.showNotification && this.app.showNotification('Wavetable name cannot be empty.', 'warning');
                return;
            }
            if (clean === originalName) {
                nameEl.textContent = originalName;
                return;
            }
            const conflict = this.library.wavetables.find(
                t => t.id !== id && t.name.toLowerCase() === clean.toLowerCase()
            );
            if (conflict) {
                nameEl.textContent = originalName;
                this.app && this.app.showNotification && this.app.showNotification(`A wavetable named "${conflict.name}" already exists.`, 'warning');
                return;
            }

            const renamed = this.library.renameWavetable(id, clean);
            if (renamed) {
                if (this.currentTable && this.currentTable.id === id) {
                    this.currentTable.name = renamed.name;
                }
                this.app && this.app.showNotification && this.app.showNotification(`Renamed wavetable to "${renamed.name}".`, 'success');
                this.render();
            } else {
                nameEl.textContent = originalName;
            }
        };

        input.onclick = (e) => e && e.stopPropagation && e.stopPropagation();
        input.ondblclick = (e) => e && e.stopPropagation && e.stopPropagation();
        input.onkeydown = (e) => {
            if (e && e.stopPropagation) e.stopPropagation();
            if (e.key === 'Enter') {
                if (e.preventDefault) e.preventDefault();
                finish(true);
            } else if (e.key === 'Escape') {
                if (e.preventDefault) e.preventDefault();
                finish(false);
            }
        };
        input.onblur = () => finish(true);
    }

    _renderLibrarySidebar() {
        const card = document.createElement('div');
        card.className = 'synth-card wt-library-card';

        const tables = this.library ? this.library.wavetables : [];
        const head = document.createElement('div');
        head.className = 'synth-card-header wt-library-header';
        const headTitle = document.createElement('span');
        headTitle.textContent = 'Local Library';
        const headCount = document.createElement('span');
        headCount.className = 'wt-library-count';
        headCount.textContent = String(tables.length);
        head.appendChild(headTitle);
        head.appendChild(headCount);
        card.appendChild(head);

        const body = document.createElement('div');
        body.className = 'synth-card-body wt-library-body';

        const btnImport = document.createElement('button');
        btnImport.type = 'button';
        btnImport.id = 'btn-wt-import-wav';
        btnImport.className = 'btn btn-sm btn-primary wt-library-import-btn';
        btnImport.textContent = 'Import WAV';
        btnImport.onclick = () => this.openImportDialog();
        body.appendChild(btnImport);

        const search = document.createElement('input');
        search.type = 'text';
        search.className = 'search-input wt-search-input';
        search.placeholder = 'Search wavetables...';
        search.value = this.searchQuery;
        body.appendChild(search);

        const list = document.createElement('div');
        list.className = 'wt-library-list';
        this._populateLibraryList(list, tables);

        search.oninput = () => {
            this.searchQuery = search.value;
            this._populateLibraryList(list, this.library ? this.library.wavetables : []);
        };
        body.appendChild(list);
        card.appendChild(body);
        return card;
    }

    _populateLibraryList(list, tables) {
        list.innerHTML = '';
        const q = this.searchQuery.trim().toLowerCase();
        const filtered = q ? tables.filter(t => t.name.toLowerCase().includes(q)) : tables;

        if (filtered.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'wt-library-empty';
            empty.textContent = tables.length === 0
                ? 'No saved wavetables yet. Use Import WAV or Save to build your local library.'
                : 'No wavetables match your search.';
            list.appendChild(empty);
            return;
        }
        for (const wt of filtered) {
            const row = document.createElement('div');
            row.className = 'wt-library-item' + (this.currentTable && this.currentTable.id === wt.id ? ' active' : '');

            const meta = document.createElement('div');
            meta.className = 'wt-library-meta';
            const nameEl = document.createElement('div');
            nameEl.className = 'wt-library-name';
            nameEl.textContent = wt.name;
            nameEl.title = 'Click to load, double-click to rename';
            nameEl.ondblclick = (e) => {
                if (e && e.stopPropagation) e.stopPropagation();
                this.startInlineWavetableRename(wt.id, nameEl);
            };
            const fmt = wt.sourceInfo && wt.sourceInfo.format;
            const subEl = document.createElement('div');
            subEl.className = 'wt-library-meta-sub';
            subEl.textContent = fmt === 'native-33x512'
                ? 'Native 33 x 512'
                : (fmt === 'wav-import' ? 'WAV import' : 'Custom');
            meta.appendChild(nameEl);
            meta.appendChild(subEl);
            meta.onclick = () => {
                if (this.currentTable && this.currentTable.id === wt.id) return;
                this.loadWavetable(wt);
            };
            row.appendChild(meta);

            row.appendChild(this._makeSparklineSvg(wt.getSlice(0), 54, 18));

            const btns = document.createElement('div');
            btns.className = 'wt-library-item-btns';
            const renBtn = document.createElement('button');
            renBtn.type = 'button';
            renBtn.className = 'btn btn-sm btn-subtle btn-wt-rename';
            renBtn.title = 'Rename wavetable';
            renBtn.setAttribute('aria-label', 'Rename wavetable');
            renBtn.textContent = '✎';
            renBtn.onclick = (e) => {
                if (e && e.stopPropagation) e.stopPropagation();
                this.startInlineWavetableRename(wt.id, nameEl);
            };
            const wavBtn = document.createElement('button');
            wavBtn.type = 'button';
            wavBtn.className = 'btn btn-sm btn-subtle';
            wavBtn.title = 'Export 33 x 512 WAV';
            wavBtn.textContent = 'WAV';
            wavBtn.onclick = (e) => {
                e.stopPropagation();
                this._exportWavetable(wt);
            };
            const dupBtn = document.createElement('button');
            dupBtn.type = 'button';
            dupBtn.className = 'btn btn-sm btn-subtle';
            dupBtn.title = 'Duplicate wavetable';
            dupBtn.textContent = 'Dup';
            dupBtn.onclick = (e) => {
                e.stopPropagation();
                this.library && this.library.duplicateWavetable(wt.id);
                this.render();
            };
            const delBtn = document.createElement('button');
            delBtn.type = 'button';
            delBtn.className = 'btn btn-sm btn-danger';
            delBtn.title = 'Delete wavetable';
            delBtn.textContent = '✕';
            delBtn.onclick = (e) => {
                e.stopPropagation();
                this.library && this.library.deleteWavetable(wt.id);
                this.render();
            };
            btns.appendChild(renBtn);
            btns.appendChild(wavBtn);
            btns.appendChild(dupBtn);
            btns.appendChild(delBtn);
            row.appendChild(btns);

            list.appendChild(row);
        }
    }

    async openSendDialog(wt) {
        if (typeof document === 'undefined' || !wt) return;
        const midi = this.app && this.app.midi;
        if (!midi || !midi.inPort || !midi.outPort) {
            this.app && this.app.showNotification && this.app.showNotification(
                'Connect MicroMonsta 2 MIDI Input and Output first.',
                'warning'
            );
            return;
        }
        if (this.app && this.app.isUnsupportedFirmware) {
            this.app._promptUnsupportedFirmware && this.app._promptUnsupportedFirmware();
            return;
        }
        const dlg = document.getElementById('wt-send-dialog');
        if (!dlg) return;

        const nameInput = document.getElementById('wt-send-name-input');
        const slotSelect = document.getElementById('wt-send-slot-select');
        const recoveryBanner = document.getElementById('wt-send-recovery-banner');
        const statusEl = document.getElementById('wt-send-status');
        const confirmBtn = document.getElementById('wt-send-confirm-btn');
        const cancelBtn = document.getElementById('wt-send-cancel-btn');

        const populateSlots = () => {
            if (!slotSelect) return;
            const prevVal = slotSelect.value !== '' ? Number(slotSelect.value) : (MM2_WT_SLOTS - 1);
            slotSelect.innerHTML = '';
            const hwNames = this.library && this.library.hasHardwareNames
                ? this.library.hardwareNames
                : (Array.isArray(midi.hardwareWavetableNames) ? midi.hardwareWavetableNames : null);
            for (let i = 0; i < MM2_WT_SLOTS; i++) {
                const opt = document.createElement('option');
                opt.value = String(i);
                opt.textContent = formatOscWavetableLabel(i, hwNames ? hwNames[i] : null);
                slotSelect.appendChild(opt);
            }
            const lockedSlot = midi.wavetableRecoverySlot;
            if (lockedSlot !== null && lockedSlot !== undefined) {
                slotSelect.value = String(lockedSlot);
                slotSelect.disabled = true;
            } else {
                slotSelect.disabled = false;
                slotSelect.value = String(Number.isInteger(prevVal) && prevVal >= 0 && prevVal < MM2_WT_SLOTS ? prevVal : (MM2_WT_SLOTS - 1));
            }
        };

        const syncRecoveryBanner = () => {
            if (!recoveryBanner) return;
            const lockedSlot = midi.wavetableRecoverySlot;
            if (lockedSlot !== null && lockedSlot !== undefined) {
                const label = `WT${String(lockedSlot + 1).padStart(2, '0')}`;
                recoveryBanner.textContent = `Keep your MicroMonsta 2 powered on. Retry ${label} if its display says "Retry same block". Other slots are locked until recovery succeeds.`;
                recoveryBanner.style.display = '';
            } else {
                recoveryBanner.textContent = '';
                recoveryBanner.style.display = 'none';
            }
        };

        if (nameInput) nameInput.value = sanitizeWavetableName(wt.name) || 'Wavetable';
        if (statusEl) {
            statusEl.textContent = '';
            statusEl.style.display = 'none';
            if (statusEl.classList) statusEl.classList.remove('is-error');
        }
        populateSlots();
        syncRecoveryBanner();

        const setBusy = (busy) => {
            if (confirmBtn) confirmBtn.disabled = busy;
            if (cancelBtn) cancelBtn.disabled = busy;
            if (nameInput) nameInput.disabled = busy;
            if (slotSelect) slotSelect.disabled = busy || (midi.wavetableRecoverySlot !== null && midi.wavetableRecoverySlot !== undefined);
        };

        if (cancelBtn) {
            cancelBtn.onclick = () => {
                if (typeof dlg.close === 'function') dlg.close('cancel');
            };
        }

        if (confirmBtn) {
            confirmBtn.onclick = async () => {
                const slot = slotSelect ? Number(slotSelect.value) : (MM2_WT_SLOTS - 1);
                const rawName = nameInput ? nameInput.value : wt.name;
                let cleanName;
                try {
                    cleanName = WavetableEngine.validateHardwareWavetableName(rawName);
                } catch (err) {
                    if (statusEl) {
                        statusEl.textContent = err.message;
                        statusEl.style.display = '';
                        if (statusEl.classList) statusEl.classList.add('is-error');
                    }
                    return;
                }
                const wtLabel = `WT${String(slot + 1).padStart(2, '0')}`;
                setBusy(true);
                if (statusEl) {
                    statusEl.textContent = `Sending "${cleanName}" to ${wtLabel} and waiting for flash verification (about 11 s)...`;
                    statusEl.style.display = '';
                    if (statusEl.classList) statusEl.classList.remove('is-error');
                }
                try {
                    const result = await midi.writeWavetable(wt, slot, { name: cleanName });
                    wt.name = cleanName;
                    if (typeof dlg.close === 'function') dlg.close('ok');
                    this.app && this.app.showNotification && this.app.showNotification(
                        result.namesRefreshed
                            ? `Saved "${cleanName}" to ${wtLabel} and refreshed hardware names.`
                            : `Saved "${cleanName}" to ${wtLabel}. Name refresh failed — reconnect to refresh.`,
                        result.namesRefreshed ? 'success' : 'warning'
                    );
                    this.render();
                } catch (err) {
                    syncRecoveryBanner();
                    populateSlots();
                    if (statusEl) {
                        statusEl.textContent = err.message;
                        statusEl.style.display = '';
                        if (statusEl.classList) statusEl.classList.add('is-error');
                    }
                } finally {
                    setBusy(false);
                }
            };
        }

        if (typeof dlg.showModal === 'function') {
            dlg.showModal();
        }

        // Refresh live hardware names in the background if not yet fetched
        if (this.library && !this.library.hasHardwareNames && typeof midi.queryWavetableNames === 'function') {
            try {
                const names = await midi.queryWavetableNames(1500);
                if (Array.isArray(names)) {
                    this.library.setHardwareNames(names);
                    populateSlots();
                }
            } catch (_) {
                // Keep factory names as fallback label
            }
        }
    }

    render() {
        if (typeof document === 'undefined') return;
        const container = document.getElementById('wavetables-container');
        if (!container) return;
        container.innerHTML = '';

        const layout = document.createElement('div');
        layout.className = 'wt-studio-layout';

        const sidebarCol = document.createElement('div');
        sidebarCol.className = 'wt-sidebar-col';
        sidebarCol.appendChild(this._renderLibrarySidebar());

        layout.appendChild(sidebarCol);
        layout.appendChild(this._renderEditor());
        container.appendChild(layout);
    }
}

if (typeof window !== 'undefined') {
    window.WavetableUI = WavetableUI;
}
if (typeof globalThis !== 'undefined') {
    globalThis.WavetableUI = WavetableUI;
}
