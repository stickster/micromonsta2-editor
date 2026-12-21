/**
 * Wavetable Library and Studio UI Controller for MicroMonsta 2 Editor.
 * Provides a 48-slot Hardware Slot Map (WT01..WT48 grouped in 4-slot flash blocks),
 * local IndexedDB Wavetable Library, multi-format WAV importer, interactive
 * 33 x 512 multi-slice editor (waterfall, freehand draw, 64-partial harmonics,
 * generators, DSP transforms, linear/spectral morph), Web Audio auditioning,
 * and compliant 33 x 512 WAV export for Audiothingies' official transfer utility.
 */

class WavetableUI {
    constructor(app) {
        this.app = app;
        this.selectedSlot = 0; // 0..47 (WT01..WT48)
        this.activeSlice = 0;  // 0..32
        this.editorMode = 'draw'; // 'draw' | 'harmonics'
        this.harmonicView = 'mag'; // 'mag' | 'phase'
        this.searchQuery = '';
        this.previewShape = 0;
        this.auditionNote = 48; // C3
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
        this._dragTableId = null;
    }

    get library() {
        return this.app ? this.app.wavetableLibrary : null;
    }

    _ensureWorkingTable() {
        if (!this.currentTable) {
            const linked = this.library ? this.library.getLinkedWavetable(this.selectedSlot) : null;
            this.currentTable = linked
                ? linked.clone()
                : WavetableEngine.createBlankWavetable(this.library ? this.library.getSlotDisplayName(this.selectedSlot) : 'New Table', 'basic-morph');
        }
        return this.currentTable;
    }

    _midiNoteToHz(note) {
        return 440 * Math.pow(2, (note - 69) / 12);
    }

    selectSlot(slotIdx) {
        const idx = Math.min(Math.max(Math.round(slotIdx), 0), MM2_WT_SLOTS - 1);
        this.selectedSlot = idx;
        const linked = this.library ? this.library.getLinkedWavetable(idx) : null;
        if (linked) {
            this.currentTable = linked.clone();
        }
        this.render();
    }

    loadWavetable(wt) {
        if (!wt) return;
        this.currentTable = wt.clone();
        if (this.auditioner && this.auditioner.isPlaying) {
            this.auditioner.update(this.currentTable, this.previewShape, this._midiNoteToHz(this.auditionNote));
        }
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

    _renderSlotMap() {
        const panel = document.createElement('div');
        panel.className = 'synth-card wt-slots-card';

        const head = document.createElement('div');
        head.className = 'synth-card-header';
        const title = document.createElement('span');
        title.textContent = 'Hardware Slot Map (WT01–WT48)';
        head.appendChild(title);

        const actions = document.createElement('div');
        actions.className = 'wt-slot-toolbar';

        const btnRefresh = document.createElement('button');
        btnRefresh.type = 'button';
        btnRefresh.className = 'btn btn-sm';
        btnRefresh.id = 'btn-wt-refresh-names';
        const canQuery = !!(this.app && this.app.isConnectionGood && this.app.midi && this.app.midi.detectedFirmwareProfile === 'v3.1');
        btnRefresh.disabled = !canQuery;
        btnRefresh.title = canQuery
            ? 'Read all 48 wavetable names from MicroMonsta 2 (0x71) without muting audio'
            : 'Connect to MicroMonsta 2 firmware v3.1 to read hardware wavetable names';
        btnRefresh.textContent = 'Refresh Names';
        btnRefresh.onclick = () => this.app && this.app.refreshHardwareWavetableNames && this.app.refreshHardwareWavetableNames();

        const btnNew = document.createElement('button');
        btnNew.type = 'button';
        btnNew.className = 'btn btn-sm';
        btnNew.textContent = 'New Table';
        btnNew.onclick = () => {
            this.currentTable = WavetableEngine.createBlankWavetable('New Table', 'basic-morph');
            this.activeSlice = 0;
            this.render();
        };

        const btnImport = document.createElement('button');
        btnImport.type = 'button';
        btnImport.className = 'btn btn-sm btn-primary';
        btnImport.id = 'btn-wt-import-wav';
        btnImport.textContent = 'Import WAV';
        btnImport.onclick = () => {
            this._importState.open = !this._importState.open;
            this.render();
        };

        actions.appendChild(btnRefresh);
        actions.appendChild(btnNew);
        actions.appendChild(btnImport);
        head.appendChild(actions);
        panel.appendChild(head);

        const body = document.createElement('div');
        body.className = 'synth-card-body wt-slots-body';

        const note = document.createElement('div');
        note.className = 'wt-flash-note';
        const utilLink = document.createElement('a');
        utilLink.href = 'https://www.audiothingies.com/tools/micromonsta2_editor/';
        utilLink.target = '_blank';
        utilLink.rel = 'noopener noreferrer';
        utilLink.textContent = 'Audiothingies Transfer Utility';
        const makeSpan = (txt) => {
            const s = document.createElement('span');
            s.textContent = txt;
            return s;
        };
        note.appendChild(makeSpan('Hardware wavetable audio cannot be read over MIDI. Export 33x512 WAV files and send via '));
        note.appendChild(utilLink);
        note.appendChild(makeSpan('. Slots are grouped in 4-slot flash blocks.'));
        body.appendChild(note);

        const isV31 = this.app ? this.app.isFirmwareV31 : true;
        const grid = document.createElement('div');
        grid.className = 'wt-slot-grid';

        for (let b = 0; b < 12; b++) {
            const block = document.createElement('div');
            block.className = 'wt-flash-block';
            const bStart = b * 4;
            const bLabel = document.createElement('div');
            bLabel.className = 'wt-flash-block-label';
            bLabel.textContent = `WT${String(bStart + 1).padStart(2, '0')}–${String(bStart + 4).padStart(2, '0')}`;
            block.appendChild(bLabel);

            const blockRow = document.createElement('div');
            blockRow.className = 'wt-flash-block-tiles';
            for (let offset = 0; offset < 4; offset++) {
                const slotIdx = bStart + offset;
                const linked = this.library ? this.library.getLinkedWavetable(slotIdx) : null;
                const displayName = this.library ? this.library.getSlotDisplayName(slotIdx) : '';
                const hwName = this.library && this.library.hasHardwareNames ? this.library.hardwareNames[slotIdx] : '';
                const v31Only = slotIdx >= 8;
                const nameDiffers = !!(linked && hwName && linked.name !== hwName);

                const tile = document.createElement('button');
                tile.type = 'button';
                tile.className = 'wt-slot-tile' +
                    (slotIdx === this.selectedSlot ? ' active' : '') +
                    (linked ? ' linked' : '') +
                    (v31Only && !isV31 ? ' fw-v31-dimmed' : '');
                tile.setAttribute('data-wt-slot', String(slotIdx));
                tile.title = `WT${String(slotIdx + 1).padStart(2, '0')} · ${displayName}` +
                    (linked ? ' (Linked local WAV)' : ' (No local WAV linked)') +
                    (v31Only && !isV31 ? ' — v3.1 only' : '');

                const top = document.createElement('div');
                top.className = 'wt-slot-top';
                const idSpan = document.createElement('span');
                idSpan.className = 'wt-slot-id';
                idSpan.textContent = `WT${String(slotIdx + 1).padStart(2, '0')}`;
                const dot = document.createElement('span');
                dot.className = 'wt-slot-dot' + (linked ? (nameDiffers ? ' diff' : ' linked') : '');
                top.appendChild(idSpan);
                top.appendChild(dot);
                tile.appendChild(top);

                const nameEl = document.createElement('div');
                nameEl.className = 'wt-slot-name';
                nameEl.textContent = displayName || '—';
                tile.appendChild(nameEl);

                if (linked) {
                    tile.appendChild(this._makeSparklineSvg(linked.getSlice(0), 68, 16));
                }

                tile.onclick = () => this.selectSlot(slotIdx);

                if (typeof tile.addEventListener === 'function') {
                    tile.addEventListener('dragover', (e) => {
                        if (!this._dragTableId) return;
                        e.preventDefault();
                        tile.classList.add('drop-hover');
                    });
                    tile.addEventListener('dragleave', () => tile.classList.remove('drop-hover'));
                    tile.addEventListener('drop', (e) => {
                        e.preventDefault();
                        tile.classList.remove('drop-hover');
                        const id = this._dragTableId || (e.dataTransfer && e.dataTransfer.getData ? e.dataTransfer.getData('text/plain') : null);
                        if (id && this.library && this.library.linkSlot(slotIdx, id)) {
                            this.selectedSlot = slotIdx;
                            this.app && this.app.showNotification && this.app.showNotification(`Linked WT${String(slotIdx + 1).padStart(2, '0')}`, 'success');
                            this.render();
                        }
                        this._dragTableId = null;
                    });
                }

                blockRow.appendChild(tile);
            }
            block.appendChild(blockRow);
            grid.appendChild(block);
        }

        body.appendChild(grid);
        panel.appendChild(body);
        return panel;
    }

    _renderImportDrawer() {
        if (!this._importState.open) return null;
        const box = document.createElement('div');
        box.className = 'synth-card wt-import-panel';

        const head = document.createElement('div');
        head.className = 'synth-card-header';
        const title = document.createElement('span');
        title.textContent = 'Import WAV into 33 x 512 Wavetable';
        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'btn btn-sm btn-subtle';
        closeBtn.textContent = 'Close';
        closeBtn.onclick = () => {
            this._importState.open = false;
            this.render();
        };
        head.appendChild(title);
        head.appendChild(closeBtn);
        box.appendChild(head);

        const body = document.createElement('div');
        body.className = 'synth-card-body wt-import-body';

        const fileInput = document.createElement('input');
        fileInput.type = 'file';
        fileInput.accept = '.wav,audio/wav';
        fileInput.id = 'wt-wav-file-input';
        fileInput.onchange = async () => {
            const file = fileInput.files && fileInput.files[0];
            if (!file) return;
            try {
                const buf = await file.arrayBuffer();
                const decoded = WavetableEngine.decodeWavBuffer(buf);
                this._importState.decoded = decoded;
                this._importState.fileName = file.name.replace(/\.wav$/i, '');
                this.render();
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

        const status = document.createElement('div');
        status.className = 'wt-import-status';
        if (this._importState.decoded) {
            const d = this._importState.decoded;
            const hint = d.detectedFrameSize ? ` · Serum clm frame ${d.detectedFrameSize}` : '';
            status.textContent = `Loaded "${this._importState.fileName}": ${d.samples.length} samples, ${d.bitsPerSample}-bit, ${d.sampleRate} Hz${hint}`;
        } else {
            status.textContent = 'Select a mono or stereo RIFF WAV file (PCM 8/16/24/32-bit or IEEE Float 32-bit).';
        }
        body.appendChild(status);

        const confirmBtn = document.createElement('button');
        confirmBtn.type = 'button';
        confirmBtn.className = 'btn btn-sm btn-primary';
        confirmBtn.disabled = !this._importState.decoded;
        confirmBtn.textContent = `Convert and Link to WT${String(this.selectedSlot + 1).padStart(2, '0')}`;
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
                this.library.linkSlot(this.selectedSlot, wt.id);
                this.currentTable = wt.clone();
                this._importState.open = false;
                this._importState.decoded = null;
                this.app && this.app.showNotification && this.app.showNotification(`Imported "${wt.name}" into WT${String(this.selectedSlot + 1).padStart(2, '0')}`, 'success');
                this.render();
            } catch (err) {
                this.app && this.app.showNotification && this.app.showNotification(`Conversion failed: ${err.message}`, 'error');
            }
        };
        body.appendChild(confirmBtn);

        box.appendChild(body);
        return box;
    }

    _drawWaterfallCanvas(canvas, wt) {
        if (!canvas || typeof canvas.getContext !== 'function') return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const W = canvas.width;
        const H = canvas.height;
        ctx.clearRect(0, 0, W, H);
        ctx.fillStyle = '#0b0c0f';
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
            const isKf = !!wt.keyframeMask[s];
            ctx.strokeStyle = isActive ? '#00d2ff' : (isKf ? 'rgba(245, 138, 51, 0.85)' : 'rgba(139, 150, 166, 0.32)');
            ctx.lineWidth = isActive ? 2 : (isKf ? 1.3 : 1);
            ctx.stroke();
        }
    }

    _drawSliceEditorCanvas(canvas, wt) {
        if (!canvas || typeof canvas.getContext !== 'function') return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const W = canvas.width;
        const H = canvas.height;
        ctx.clearRect(0, 0, W, H);
        ctx.fillStyle = '#0b0c0f';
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
                    ctx.fillStyle = '#00d2ff';
                    ctx.fillRect(x, H - 8 - h, bw, h);
                } else {
                    const norm = phases[k] / Math.PI; // -1..1
                    const mid = H / 2;
                    const h = norm * (mid - 10);
                    ctx.fillStyle = '#f58a33';
                    ctx.fillRect(x, h >= 0 ? mid - h : mid, bw, Math.abs(h));
                }
            }
            return;
        }

        // Grid zero line
        ctx.strokeStyle = 'rgba(255,255,255,0.08)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, H / 2);
        ctx.lineTo(W, H / 2);
        ctx.stroke();

        // Active slice waveform
        ctx.strokeStyle = '#00d2ff';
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
            onUpdate();
        };

        canvas.addEventListener('pointerdown', (e) => {
            drawing = true;
            lastIdx = null;
            lastVal = null;
            if (typeof canvas.setPointerCapture === 'function' && e.pointerId !== undefined) {
                try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
            }
            applyPointer(e);
        });
        canvas.addEventListener('pointermove', (e) => {
            if (!drawing) return;
            applyPointer(e);
        });
        const stop = () => { drawing = false; lastIdx = null; lastVal = null; };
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
        const slotTag = document.createElement('span');
        slotTag.className = 'wt-active-slot-tag';
        slotTag.textContent = `WT${String(this.selectedSlot + 1).padStart(2, '0')}`;
        const nameInput = document.createElement('input');
        nameInput.type = 'text';
        nameInput.className = 'input-name wt-name-input';
        nameInput.maxLength = MM2_WT_NAME_MAX;
        nameInput.value = wt.name;
        nameInput.title = 'Wavetable Name (up to 11 printable ASCII characters)';
        nameInput.oninput = () => {
            wt.name = sanitizeWavetableName(nameInput.value) || 'Untitled';
        };
        nameWrap.appendChild(slotTag);
        nameWrap.appendChild(nameInput);
        head.appendChild(nameWrap);

        const headBtns = document.createElement('div');
        headBtns.className = 'wt-editor-actions';

        const btnSave = document.createElement('button');
        btnSave.type = 'button';
        btnSave.className = 'btn btn-sm btn-primary';
        btnSave.textContent = 'Save and Link';
        btnSave.onclick = () => {
            if (!this.library) return;
            wt.name = sanitizeWavetableName(nameInput.value) || 'Untitled';
            const exists = !!this.library.getWavetable(wt.id);
            const saved = exists ? this.library.updateWavetable(wt.clone()) : this.library.addWavetable(wt.clone());
            this.currentTable = saved.clone();
            this.library.linkSlot(this.selectedSlot, saved.id);
            this.app && this.app.showNotification && this.app.showNotification(`Saved "${saved.name}" and linked to WT${String(this.selectedSlot + 1).padStart(2, '0')}`, 'success');
            this.render();
        };

        const btnUnlink = document.createElement('button');
        btnUnlink.type = 'button';
        btnUnlink.className = 'btn btn-sm btn-subtle';
        btnUnlink.textContent = 'Unlink';
        btnUnlink.disabled = !(this.library && this.library.getLinkedSlotId(this.selectedSlot));
        btnUnlink.onclick = () => {
            if (this.library) {
                this.library.unlinkSlot(this.selectedSlot);
                this.render();
            }
        };

        const btnExport = document.createElement('button');
        btnExport.type = 'button';
        btnExport.className = 'btn btn-sm';
        btnExport.id = 'btn-wt-export-wav';
        btnExport.textContent = 'Export WAV';
        btnExport.onclick = () => {
            const bytes = WavetableEngine.encodeWavBuffer(wt, { bitDepth: 16, sampleRate: 44100 });
            const safe = (wt.name || 'wavetable').replace(/[^a-zA-Z0-9_-]/g, '_');
            if (typeof PatchLibrarian !== 'undefined' && PatchLibrarian.downloadBlob) {
                PatchLibrarian.downloadBlob(bytes, `${safe}_33x512.wav`);
            }
            this.app && this.app.showNotification && this.app.showNotification(`Exported "${safe}_33x512.wav"`, 'success');
        };

        const btnAudition = document.createElement('button');
        btnAudition.type = 'button';
        btnAudition.className = 'btn btn-sm' + (this.auditioner && this.auditioner.isPlaying ? ' active' : '');
        btnAudition.textContent = this.auditioner && this.auditioner.isPlaying ? 'Stop' : 'Audition';
        btnAudition.onclick = () => {
            if (!this.auditioner) return;
            if (this.auditioner.isPlaying) {
                this.auditioner.stop();
            } else {
                this.auditioner.start(wt, this.previewShape, this._midiNoteToHz(this.auditionNote));
            }
            this.render();
        };

        headBtns.appendChild(btnSave);
        headBtns.appendChild(btnUnlink);
        headBtns.appendChild(btnExport);
        headBtns.appendChild(btnAudition);
        head.appendChild(headBtns);
        card.appendChild(head);

        const body = document.createElement('div');
        body.className = 'synth-card-body wt-editor-body';

        // Waterfall preview canvas
        const waterfall = document.createElement('canvas');
        waterfall.className = 'wt-waterfall-canvas';
        waterfall.width = 560;
        waterfall.height = 128;
        this._drawWaterfallCanvas(waterfall, wt);
        body.appendChild(waterfall);

        // Shape preview scrubber + slice strip
        const previewBar = document.createElement('div');
        previewBar.className = 'wt-preview-bar';
        const shapeLbl = document.createElement('span');
        shapeLbl.className = 'wt-preview-label';
        const updateShapeLabel = () => {
            const sl = (this.previewShape / 127) * (MM2_WT_SLICES - 1) + 1;
            shapeLbl.textContent = `Shape ${this.previewShape} · Slice ${sl.toFixed(1)} / ${MM2_WT_SLICES}`;
        };
        updateShapeLabel();
        const shapeSlider = document.createElement('input');
        shapeSlider.type = 'range';
        shapeSlider.min = '0';
        shapeSlider.max = '127';
        shapeSlider.value = String(this.previewShape);
        shapeSlider.className = 'wt-shape-slider';
        shapeSlider.oninput = () => {
            this.previewShape = parseInt(shapeSlider.value, 10) || 0;
            this.activeSlice = Math.round((this.previewShape / 127) * (MM2_WT_SLICES - 1));
            updateShapeLabel();
            if (this.auditioner && this.auditioner.isPlaying) {
                this.auditioner.update(wt, this.previewShape, this._midiNoteToHz(this.auditionNote));
            }
            this._drawWaterfallCanvas(waterfall, wt);
            this._drawSliceEditorCanvas(sliceCanvas, wt);
        };
        previewBar.appendChild(shapeLbl);
        previewBar.appendChild(shapeSlider);
        body.appendChild(previewBar);

        const sliceStrip = document.createElement('div');
        sliceStrip.className = 'wt-slice-strip';
        for (let s = 0; s < MM2_WT_SLICES; s++) {
            const sb = document.createElement('button');
            sb.type = 'button';
            sb.className = 'wt-slice-btn' +
                (s === this.activeSlice ? ' active' : '') +
                (wt.keyframeMask[s] ? ' keyframe' : '');
            sb.textContent = String(s + 1);
            sb.title = `Slice ${s + 1}${wt.keyframeMask[s] ? ' (Keyframe)' : ''}`;
            sb.onclick = () => {
                this.activeSlice = s;
                this.previewShape = Math.round((s / (MM2_WT_SLICES - 1)) * 127);
                this.render();
            };
            sliceStrip.appendChild(sb);
        }
        body.appendChild(sliceStrip);

        // Slice mode toggle + morph/copy controls
        const modeBar = document.createElement('div');
        modeBar.className = 'wt-mode-bar';
        const btnDraw = document.createElement('button');
        btnDraw.type = 'button';
        btnDraw.className = 'btn btn-sm' + (this.editorMode === 'draw' ? ' active' : '');
        btnDraw.textContent = 'Waveform Draw';
        btnDraw.onclick = () => { this.editorMode = 'draw'; this.render(); };

        const btnHarm = document.createElement('button');
        btnHarm.type = 'button';
        btnHarm.className = 'btn btn-sm' + (this.editorMode === 'harmonics' ? ' active' : '');
        btnHarm.textContent = '64 Harmonics';
        btnHarm.onclick = () => { this.editorMode = 'harmonics'; this.render(); };

        const btnMorphLin = document.createElement('button');
        btnMorphLin.type = 'button';
        btnMorphLin.className = 'btn btn-sm btn-subtle';
        btnMorphLin.textContent = 'Morph Linear';
        btnMorphLin.onclick = () => {
            WavetableEngine.morphAllKeyframes(wt, 'linear');
            this.render();
        };

        const btnMorphSpec = document.createElement('button');
        btnMorphSpec.type = 'button';
        btnMorphSpec.className = 'btn btn-sm btn-subtle';
        btnMorphSpec.textContent = 'Morph Spectral';
        btnMorphSpec.onclick = () => {
            WavetableEngine.morphAllKeyframes(wt, 'spectral');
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
            wt.setSlice(this.activeSlice, this.sliceClipboard, { markKeyframe: true });
            this.render();
        };

        const btnKf = document.createElement('button');
        btnKf.type = 'button';
        btnKf.className = 'btn btn-sm btn-subtle';
        btnKf.textContent = wt.keyframeMask[this.activeSlice] ? 'Unmark KF' : 'Mark KF';
        btnKf.onclick = () => {
            wt.keyframeMask[this.activeSlice] = !wt.keyframeMask[this.activeSlice];
            this.render();
        };

        modeBar.appendChild(btnDraw);
        modeBar.appendChild(btnHarm);
        if (this.editorMode === 'harmonics') {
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
            modeBar.appendChild(btnMag);
            modeBar.appendChild(btnPh);
        }
        modeBar.appendChild(btnKf);
        modeBar.appendChild(btnCopySlice);
        modeBar.appendChild(btnPasteSlice);
        modeBar.appendChild(btnMorphLin);
        modeBar.appendChild(btnMorphSpec);
        body.appendChild(modeBar);

        const sliceCanvas = document.createElement('canvas');
        sliceCanvas.className = this.editorMode === 'harmonics' ? 'wt-harmonics-canvas' : 'wt-draw-canvas';
        sliceCanvas.width = 560;
        sliceCanvas.height = 170;
        this._drawSliceEditorCanvas(sliceCanvas, wt);
        this._wireSliceCanvasInteraction(sliceCanvas, wt, () => {
            this._drawSliceEditorCanvas(sliceCanvas, wt);
            this._drawWaterfallCanvas(waterfall, wt);
            if (this.auditioner && this.auditioner.isPlaying) {
                this.auditioner.update(wt, this.previewShape, this._midiNoteToHz(this.auditionNote));
            }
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
                wt.setSlice(this.activeSlice, WavetableEngine.generateWave(type, 0.5), { markKeyframe: true });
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
            b.className = 'btn btn-sm btn-subtle';
            b.textContent = label;
            b.onclick = () => {
                wt.setSlice(this.activeSlice, fn(wt.getSlice(this.activeSlice)), { markKeyframe: true });
                this.render();
            };
            dspRow.appendChild(b);
        }
        body.appendChild(dspRow);

        card.appendChild(body);
        return card;
    }

    _renderLibrarySidebar() {
        const card = document.createElement('div');
        card.className = 'synth-card wt-library-card';

        const head = document.createElement('div');
        head.className = 'synth-card-header';
        head.textContent = 'Local Library';
        card.appendChild(head);

        const body = document.createElement('div');
        body.className = 'synth-card-body wt-library-body';

        const search = document.createElement('input');
        search.type = 'text';
        search.className = 'search-input wt-search-input';
        search.placeholder = 'Search wavetables...';
        search.value = this.searchQuery;
        search.oninput = () => {
            this.searchQuery = search.value;
            this.render();
        };
        body.appendChild(search);

        const list = document.createElement('div');
        list.className = 'wt-library-list';
        const tables = this.library ? this.library.wavetables : [];
        const q = this.searchQuery.trim().toLowerCase();
        const filtered = q ? tables.filter(t => t.name.toLowerCase().includes(q)) : tables;

        if (filtered.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'wt-library-empty';
            empty.textContent = tables.length === 0
                ? 'No saved wavetables yet. Click Import WAV or Save and Link to build your library.'
                : 'No wavetables match your search.';
            list.appendChild(empty);
        } else {
            for (const wt of filtered) {
                const row = document.createElement('div');
                row.className = 'wt-library-item' + (this.currentTable && this.currentTable.id === wt.id ? ' active' : '');
                row.draggable = true;

                if (typeof row.addEventListener === 'function') {
                    row.addEventListener('dragstart', (e) => {
                        this._dragTableId = wt.id;
                        if (e.dataTransfer && typeof e.dataTransfer.setData === 'function') {
                            e.dataTransfer.setData('text/plain', wt.id);
                        }
                    });
                    row.addEventListener('dragend', () => { this._dragTableId = null; });
                }

                const meta = document.createElement('div');
                meta.className = 'wt-library-meta';
                const nameEl = document.createElement('div');
                nameEl.className = 'wt-library-name';
                nameEl.textContent = wt.name;
                const slots = this.library ? this.library.getSlotsForWavetable(wt.id) : [];
                const slotsEl = document.createElement('div');
                slotsEl.className = 'wt-library-slots';
                slotsEl.textContent = slots.length > 0
                    ? slots.map(s => `WT${String(s + 1).padStart(2, '0')}`).join(', ')
                    : 'Unassigned';
                meta.appendChild(nameEl);
                meta.appendChild(slotsEl);
                meta.onclick = () => this.loadWavetable(wt);
                row.appendChild(meta);

                row.appendChild(this._makeSparklineSvg(wt.getSlice(0), 54, 18));

                const btns = document.createElement('div');
                btns.className = 'wt-library-item-btns';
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
                btns.appendChild(dupBtn);
                btns.appendChild(delBtn);
                row.appendChild(btns);

                list.appendChild(row);
            }
        }
        body.appendChild(list);
        card.appendChild(body);
        return card;
    }

    render() {
        if (typeof document === 'undefined') return;
        const container = document.getElementById('wavetables-container');
        if (!container) return;
        container.innerHTML = '';

        container.appendChild(this._renderSlotMap());
        const importDrawer = this._renderImportDrawer();
        if (importDrawer) container.appendChild(importDrawer);

        const layout = document.createElement('div');
        layout.className = 'wt-studio-layout';
        layout.appendChild(this._renderEditor());
        layout.appendChild(this._renderLibrarySidebar());
        container.appendChild(layout);
    }
}

if (typeof window !== 'undefined') {
    window.WavetableUI = WavetableUI;
}
if (typeof globalThis !== 'undefined') {
    globalThis.WavetableUI = WavetableUI;
}
