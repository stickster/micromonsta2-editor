/**
 * Editor Rack Panel Builder for the MicroMonsta 2 Editor.
 * Constructs declarative synth rack cards (Oscillators, Filter, Envelopes, LFOs,
 * Voice Performance, Math Operators, Knobs, Mod Matrix, FX, Chord/Scale, Arpeggiator).
 */
const MTX_SRC_GROUPS = [
    { label: 'Controllers', start: 1, end: 9 },
    { label: 'Random', start: 10, end: 13 },
    { label: 'Envelopes', start: 14, end: 19 },
    { label: 'LFOs', start: 20, end: 37 },
    { label: 'Arpeggiator', start: 38, end: 42 },
    { label: 'Math', start: 43, end: 46 }
];

const MTX_DST_GROUPS = [
    { label: 'Oscillators', start: 1, end: 12 },
    { label: 'Filter', start: 13, end: 16 },
    { label: 'Voice', start: 17, end: 19 },
    { label: 'Envelopes', start: 20, end: 35 },
    { label: 'LFOs', start: 36, end: 39 },
    { label: 'Effects and Arp', start: 40, end: 44 }
];

class EditorPanelBuilder {
    constructor(app) {
        this.app = app;
    }

    _makeMemoryBtn(type, getIndex = null, label = '', title = '') {
        const opts = {
            type,
            getIndex,
            label,
            title,
            onClick: (t, idx) => {
                if (this.app && typeof this.app.openElementMemoryDialog === 'function') {
                    this.app.openElementMemoryDialog(t, idx);
                }
            }
        };
        if (typeof createMemoryIconButton === 'function') {
            return createMemoryIconButton(opts);
        }
        return null;
    }

    _attachNavKey(card, navKey) {
        if (!card || !navKey) return card;
        card.setAttribute('data-nav-key', navKey);
        card.setAttribute('tabindex', '-1');
        const titleGroup = card.querySelector ? card.querySelector('.card-title-group') : null;
        if (titleGroup && typeof document !== 'undefined') {
            const badge = document.createElement('kbd');
            badge.className = 'nav-key-badge';
            badge.textContent = navKey;
            badge.setAttribute('aria-hidden', 'true');
            badge.title = `Press ${navKey} to jump to this section`;
            if (typeof titleGroup.insertBefore === 'function' && titleGroup.children && titleGroup.children.length > 0) {
                titleGroup.insertBefore(badge, titleGroup.children[0]);
            } else {
                titleGroup.appendChild(badge);
            }
        }
        return card;
    }

    _makeSection(title, className = '', { customHeader = false, memoryType = null, memoryIndex = null, memoryLabel = '' } = {}) {
        const card = document.createElement('div');
        card.className = `synth-card ${className}`;
        const head = document.createElement('div');
        head.className = 'synth-card-header';
        if (!customHeader) {
            if (memoryType) {
                const titleGroup = document.createElement('div');
                titleGroup.className = 'card-title-group static';
                const titleText = document.createElement('span');
                titleText.className = 'card-title-text';
                titleText.textContent = title;
                titleGroup.appendChild(titleText);
                const memBtn = this._makeMemoryBtn(memoryType, memoryIndex, memoryLabel || title);
                if (memBtn) titleGroup.appendChild(memBtn);
                head.appendChild(titleGroup);
            } else {
                head.textContent = title;
            }
        }
        card.appendChild(head);
        const body = document.createElement('div');
        body.className = 'synth-card-body';
        card.appendChild(body);
        return { card, head, body };
    }

    _createSubPanel(className, title, rowClass, controls, { memoryType = null, memoryIndex = null, memoryLabel = '' } = {}) {
        const box = document.createElement('div');
        box.className = className;
        const headingWrap = document.createElement('div');
        headingWrap.className = memoryType ? 'sub-panel-header' : 'fx-sub-title';
        if (memoryType) {
            const heading = document.createElement('span');
            heading.className = 'fx-sub-title';
            heading.textContent = title;
            headingWrap.appendChild(heading);
            const memBtn = this._makeMemoryBtn(memoryType, memoryIndex, memoryLabel || title);
            if (memBtn) headingWrap.appendChild(memBtn);
        } else {
            headingWrap.textContent = title;
        }
        box.appendChild(headingWrap);

        const strip = document.createElement('div');
        strip.className = rowClass;
        for (const ctrl of controls) {
            strip.appendChild(ctrl);
        }
        box.appendChild(strip);
        return box;
    }

    _createSlotActions({ randomTitle, clearTitle, bypassTitle, memoryType, memoryIndex, memoryLabel, onBypass, onRandomize, onReset }) {
        const actions = document.createElement('div');
        actions.className = 'matrix-slot-actions';

        if (memoryType) {
            const memBtn = this._makeMemoryBtn(memoryType, memoryIndex ?? null, memoryLabel || memoryType);
            if (memBtn) actions.appendChild(memBtn);
        }

        let btnBypass = null;
        if (onBypass) {
            btnBypass = document.createElement('button');
            btnBypass.type = 'button';
            btnBypass.className = 'btn-slot-icon btn-mtx-bypass';
            btnBypass.title = bypassTitle || 'Bypass Slot';
            btnBypass.textContent = 'B';
            btnBypass.setAttribute('aria-pressed', 'false');
            btnBypass.onclick = onBypass;
            actions.appendChild(btnBypass);
        }

        if (onRandomize) {
            const btnRandom = document.createElement('button');
            btnRandom.type = 'button';
            btnRandom.className = 'btn-slot-icon';
            btnRandom.title = randomTitle;
            btnRandom.innerHTML = ICON_RANDOM_SVG;
            btnRandom.onclick = onRandomize;
            actions.appendChild(btnRandom);
        }

        if (onReset) {
            const btnClear = document.createElement('button');
            btnClear.type = 'button';
            btnClear.className = 'btn-slot-icon btn-slot-clear';
            btnClear.title = clearTitle;
            btnClear.textContent = '✕';
            btnClear.onclick = onReset;
            actions.appendChild(btnClear);
        }

        actions.btnBypass = btnBypass;
        return actions;
    }

    _wireSlotCopy(badge, container, sectionType, index, timbre, onChange, refreshFn, label) {
        const handleDrop = (srcIdx, dstIdx) => {
            container.classList.remove('slot-drop-hover');
            this.app._clearDropTip(container);
            refreshFn();
            this.app.showNotification(`Copied ${label} ${srcIdx} to ${label} ${dstIdx}`, 'success');
        };
        this.app.wireSectionDragSource(badge, sectionType, index, { containerEl: container });
        this.app.wireSectionDropTarget(container, sectionType, index, timbre, onChange, {
            hoverClass: 'slot-drop-hover',
            onDrop: handleDrop
        });
        if (badge && badge !== container) {
            this.app.wireSectionDropTarget(badge, sectionType, index, timbre, onChange, {
                hoverClass: 'tab-drop-hover',
                stopLeavePropagation: false,
                onDrop: handleDrop
            });
        }
    }

    _createTabbedSectionCard({
        cardClass,
        sectionType,
        title,
        tabGroupClass,
        tabBtnClass,
        dataAttr,
        shortLabel,
        noun,
        buttonTitle,
        dragNoun,
        groupMemoryType = null,
        getSelected,
        setSelected,
        onSelect,
        decorateTab,
        timbre,
        onChange
    }) {
        const card = document.createElement('div');
        card.className = `synth-card ${cardClass}`;
        card.setAttribute('data-section-type', sectionType);
        card.setAttribute('data-section-index', getSelected());

        const head = document.createElement('div');
        head.className = 'synth-card-header';

        const titleGroup = document.createElement('div');
        titleGroup.className = 'card-title-group static';
        const titleText = document.createElement('span');
        titleText.className = 'card-title-text';
        titleText.textContent = title;
        titleGroup.appendChild(titleText);
        if (groupMemoryType) {
            const memBtn = this._makeMemoryBtn(groupMemoryType, null, title);
            if (memBtn) titleGroup.appendChild(memBtn);
        }
        head.appendChild(titleGroup);

        const tabGroup = document.createElement('div');
        tabGroup.className = tabGroupClass;

        const tabButtons = [];
        for (let i = 1; i <= 3; i++) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `${tabBtnClass} ${getSelected() === i ? 'active' : ''}`;
            btn.setAttribute(dataAttr, i);
            btn.textContent = `${shortLabel} ${i}`;
            if (decorateTab) decorateTab(btn, i);
            btn.title = `${shortLabel} ${i} • Drag to copy to another ${dragNoun}`;
            this.app.wireSectionDragSource(btn, sectionType, i);
            this.app.wireSectionDropTarget(btn, sectionType, i, timbre, onChange, {
                hoverClass: 'tab-drop-hover',
                onDrop: (srcIdx, dstIdx) => {
                    card.refresh();
                    this.app.showNotification(`Copied ${shortLabel} ${srcIdx} to ${shortLabel} ${dstIdx}`, 'success');
                }
            });

            btn.onclick = () => {
                setSelected(i);
                onSelect();
            };

            tabGroup.appendChild(btn);
            tabButtons.push(btn);
        }
        head.appendChild(tabGroup);
        head.appendChild(this.app._createCardActionMenu(card, sectionType, {
            shortLabel,
            noun,
            buttonTitle
        }, timbre, onChange));
        card.appendChild(head);

        const body = document.createElement('div');
        body.className = 'synth-card-body';
        card.appendChild(body);

        return { card, head, body, tabButtons };
    }

    _createOscPane(i, timbre, onChange, { updateOscShapeState, updateOscSelection, muteBtns, soloBtns, shapeKnobs, oscVisualizers }) {
        const pane = document.createElement('div');
        pane.className = `osc-pane osc-pane-${i}`;
        pane.style.display = (this.app.selectedOsc === i) ? 'flex' : 'none';

        const algoRow = document.createElement('div');
        algoRow.className = 'osc-algo-row';
        const onAlgoChange = (k, v, meta) => {
            updateOscShapeState(i);
            if (oscVisualizers && oscVisualizers[i] && oscVisualizers[i].refresh) {
                oscVisualizers[i].refresh();
            }
            if (onChange) onChange(k, v, meta);
        };
        const algoCtrl = (typeof createOscAlgoSelect === 'function')
            ? createOscAlgoSelect(`OSC${i}_ALGO`, timbre, onAlgoChange)
            : createSelect(`OSC${i}_ALGO`, timbre, onAlgoChange);
        algoRow.appendChild(algoCtrl);

        const soloMuteGroup = document.createElement('div');
        soloMuteGroup.className = 'solo-mute-group';

        const muteBtn = document.createElement('button');
        muteBtn.type = 'button';
        muteBtn.className = 'btn-sm-badge btn-mute';
        muteBtn.textContent = 'M';
        muteBtn.title = `Mute Osc ${i}`;
        muteBtn.onclick = (e) => {
            e.stopPropagation();
            this.app.toggleSoloMute('osc' + i, 'mute');
            updateOscSelection();
        };

        const soloBtn = document.createElement('button');
        soloBtn.type = 'button';
        soloBtn.className = 'btn-sm-badge btn-solo';
        soloBtn.textContent = 'S';
        soloBtn.title = `Solo Osc ${i}`;
        soloBtn.onclick = (e) => {
            e.stopPropagation();
            this.app.toggleSoloMute('osc' + i, 'solo');
            updateOscSelection();
        };

        soloMuteGroup.appendChild(muteBtn);
        soloMuteGroup.appendChild(soloBtn);
        algoRow.appendChild(soloMuteGroup);
        const oscMemBtn = this._makeMemoryBtn('osc', i, `Osc ${i}`, `Osc ${i} memory slots`);
        if (oscMemBtn) algoRow.appendChild(oscMemBtn);
        pane.appendChild(algoRow);

        muteBtns[i] = muteBtn;
        soloBtns[i] = soloBtn;

        const viz = createOscWaveformVisualizer(i, timbre, onChange, {
            getWavetableLibrary: () => (this.app ? this.app.wavetableLibrary : null)
        });
        if (oscVisualizers) oscVisualizers[i] = viz;
        pane.appendChild(viz);

        const knobGroup = document.createElement('div');
        knobGroup.className = `osc-knob-group osc-knob-group-${i}`;
        knobGroup.style.display = (this.app.selectedOsc === i) ? 'grid' : 'none';
        const shapeKnob = createKnob(`OSC${i}_SHAPE`, timbre, (k, v, meta) => {
            if (oscVisualizers && oscVisualizers[i] && oscVisualizers[i].refresh) {
                oscVisualizers[i].refresh();
            }
            if (onChange) onChange(k, v, meta);
        });
        shapeKnobs[i] = shapeKnob;
        knobGroup.appendChild(shapeKnob);
        knobGroup.appendChild(createKnob(`OSC${i}_TUNE`, timbre, onChange));
        knobGroup.appendChild(createKnob(`OSC${i}_FINETUNE`, timbre, onChange));
        knobGroup.appendChild(createKnob(`MIX_OSC${i}`, timbre, onChange));
        return { pane, knobGroup };
    }

    _createOscNoiseGroup(timbre, onChange) {
        const noiseGroup = document.createElement('div');
        noiseGroup.className = 'osc-noise-group';
        const noiseBadges = document.createElement('div');
        noiseBadges.className = 'osc-noise-badges';

        const noiseMuteBtn = document.createElement('button');
        noiseMuteBtn.type = 'button';
        noiseMuteBtn.className = 'btn-sm-badge btn-mute' + (this.app.muteState.noise ? ' active' : '');
        noiseMuteBtn.textContent = 'M';
        noiseMuteBtn.title = 'Mute Noise Generator';

        const noiseSoloBtn = document.createElement('button');
        noiseSoloBtn.type = 'button';
        noiseSoloBtn.className = 'btn-sm-badge btn-solo' + (this.app.soloState.noise ? ' active' : '');
        noiseSoloBtn.textContent = 'S';
        noiseSoloBtn.title = 'Solo Noise Generator';

        const syncNoiseBadges = () => {
            noiseMuteBtn.classList.toggle('active', this.app.muteState.noise);
            noiseSoloBtn.classList.toggle('active', this.app.soloState.noise);
        };
        noiseMuteBtn.onclick = (e) => {
            e.stopPropagation();
            this.app.toggleSoloMute('noise', 'mute');
            syncNoiseBadges();
        };
        noiseSoloBtn.onclick = (e) => {
            e.stopPropagation();
            this.app.toggleSoloMute('noise', 'solo');
            syncNoiseBadges();
        };

        noiseBadges.appendChild(noiseMuteBtn);
        noiseBadges.appendChild(noiseSoloBtn);
        noiseGroup.appendChild(createKnob('MIX_NOISE', timbre, onChange));
        noiseGroup.appendChild(noiseBadges);
        noiseGroup.refresh = syncNoiseBadges;
        return noiseGroup;
    }

    createOscillatorPanel(timbre, onChange) {
        if (typeof document === 'undefined') return { card: null };

        let updateOscSelection = () => {};
        const { card, body, tabButtons } = this._createTabbedSectionCard({
            cardClass: 'osc-unified-card',
            sectionType: 'osc',
            title: 'Oscillators',
            tabGroupClass: 'osc-tabs-group',
            tabBtnClass: 'btn-osc-tab',
            dataAttr: 'data-osc',
            shortLabel: 'Osc',
            noun: 'Oscillator',
            buttonTitle: 'Oscillator Actions (Copy, Paste, Reset, Randomize)',
            dragNoun: 'oscillator',
            groupMemoryType: 'osc_group',
            getSelected: () => this.app.selectedOsc,
            setSelected: (i) => { this.app.selectedOsc = i; },
            onSelect: () => updateOscSelection(),
            decorateTab: (btn) => {
                const muteDot = document.createElement('span');
                muteDot.className = 'tab-dot dot-mute';
                const soloDot = document.createElement('span');
                soloDot.className = 'tab-dot dot-solo';
                btn.appendChild(muteDot);
                btn.appendChild(soloDot);
            },
            timbre,
            onChange
        });

        this.app.wireSectionDropTarget(body, 'osc', () => this.app.selectedOsc, timbre, onChange, {
            hoverClass: 'slot-drop-hover',
            onDrop: (srcIdx, dstIdx) => {
                card.refresh();
                this.app.showNotification(`Copied Osc ${srcIdx} to Osc ${dstIdx}`, 'success');
            }
        });

        const panes = [];
        const knobGroups = [];
        const muteBtns = {};
        const soloBtns = {};
        const shapeKnobs = {};
        const oscVisualizers = {};
        const SINE_ALGOS = new Set(['Sine', 'Sine Full', 'Sine Half']);
        const updateOscShapeState = (oscNum) => {
            const shapeKnob = shapeKnobs[oscNum];
            if (!shapeKnob || !shapeKnob.setDisabled) return;
            const prog = typeof timbre === 'function' ? timbre() : timbre;
            const algoKey = `OSC${oscNum}_ALGO`;
            const algoDef = PARAM_MAP.get(algoKey);
            const algoVal = prog ? prog.getValue(algoKey) : (algoDef ? algoDef.default : 0);
            const algoName = algoDef && algoDef.values ? algoDef.values[algoVal] : '';
            shapeKnob.setDisabled(SINE_ALGOS.has(algoName));
        };

        updateOscSelection = () => {
            const idx = this.app.selectedOsc;
            card.setAttribute('data-section-index', idx);

            tabButtons.forEach((btn, i) => {
                const oscNum = i + 1;
                btn.classList.toggle('active', oscNum === idx);
                btn.classList.toggle('is-muted', !!this.app.muteState['osc' + oscNum]);
                btn.classList.toggle('is-soloed', !!this.app.soloState['osc' + oscNum]);
            });

            panes.forEach((pane, i) => {
                const active = (i + 1 === idx);
                pane.style.display = active ? 'flex' : 'none';
                if (active) this.app._refreshSectionNode(pane);
            });

            knobGroups.forEach((group, i) => {
                const active = (i + 1 === idx);
                group.style.display = active ? 'grid' : 'none';
                if (active) this.app._refreshSectionNode(group);
            });

            for (let n = 1; n <= 3; n++) {
                if (muteBtns[n]) muteBtns[n].classList.toggle('active', !!this.app.muteState['osc' + n]);
                if (soloBtns[n]) soloBtns[n].classList.toggle('active', !!this.app.soloState['osc' + n]);
            }
            updateOscShapeState(idx);
            if (oscVisualizers[idx] && oscVisualizers[idx].refresh) oscVisualizers[idx].refresh();
        };

        const controlsGrid = document.createElement('div');
        controlsGrid.className = 'osc-controls-grid';

        for (let i = 1; i <= 3; i++) {
            const { pane, knobGroup } = this._createOscPane(i, timbre, onChange, {
                updateOscShapeState,
                updateOscSelection,
                muteBtns,
                soloBtns,
                shapeKnobs,
                oscVisualizers
            });
            body.appendChild(pane);
            panes.push(pane);
            controlsGrid.appendChild(knobGroup);
            knobGroups.push(knobGroup);
        }

        const noiseGroup = this._createOscNoiseGroup(timbre, onChange);
        controlsGrid.appendChild(noiseGroup);

        const phaseReset = createSelect('OSC_PHASE_RESET', timbre, onChange);
        phaseReset.classList.add('osc-phase-reset');
        controlsGrid.appendChild(phaseReset);

        body.appendChild(controlsGrid);

        card.refresh = () => {
            this.app._refreshSectionNode(card);
            [1, 2, 3].forEach((n) => {
                updateOscShapeState(n);
                if (oscVisualizers[n] && oscVisualizers[n].refresh) oscVisualizers[n].refresh();
            });
            updateOscSelection();
            if (noiseGroup.refresh) noiseGroup.refresh();
        };

        [1, 2, 3].forEach(updateOscShapeState);
        updateOscSelection();
        return card;
    }

    _createEnvGraphsRow(card, timbre, onChange, envLabels, onSelect) {
        const graphsRow = document.createElement('div');
        graphsRow.className = 'adsr-graphs-row';

        const graphCards = [];
        for (let i = 1; i <= 3; i++) {
            const gCard = document.createElement('div');
            gCard.className = `adsr-graph-card ${this.app.selectedEnv === i ? 'active' : ''}`;
            gCard.setAttribute('data-env', i);
            gCard.title = `Click to edit ${envLabels[i - 1]} • Drag to copy to another envelope`;
            this._wireSlotCopy(gCard, gCard, 'env', i, timbre, onChange, () => card.refresh(), 'Env');

            const gHeader = document.createElement('div');
            gHeader.className = 'adsr-graph-header';
            const gLabel = document.createElement('div');
            gLabel.className = 'adsr-graph-label';
            gLabel.textContent = envLabels[i - 1];
            gHeader.appendChild(gLabel);
            const envMemBtn = this._makeMemoryBtn('env', i, `Env ${i}`, `Env ${i} memory slots`);
            if (envMemBtn) gHeader.appendChild(envMemBtn);

            gCard.appendChild(gHeader);
            gCard.appendChild(createADSRVisualizer(i, timbre, onChange));

            gCard.addEventListener('dragstart', (e) => {
                if (e.target && e.target.closest && e.target.closest('.adsr-handle')) {
                    e.preventDefault();
                    e.stopPropagation();
                }
            });

            gCard.onclick = () => {
                this.app.selectedEnv = i;
                onSelect();
            };

            graphsRow.appendChild(gCard);
            graphCards.push(gCard);
        }
        return { graphsRow, graphCards };
    }

    _createEnvPane(i, card, timbre, onChange) {
        const pane = document.createElement('div');
        pane.className = `env-pane env-pane-${i}`;
        pane.style.display = (this.app.selectedEnv === i) ? 'flex' : 'none';

        const knobs = document.createElement('div');
        knobs.className = 'knob-row';
        knobs.appendChild(createKnob(`ENV${i}_ATK`, timbre, onChange));
        knobs.appendChild(createKnob(`ENV${i}_DCY`, timbre, onChange));
        knobs.appendChild(createKnob(`ENV${i}_SUS`, timbre, onChange));
        knobs.appendChild(createKnob(`ENV${i}_REL`, timbre, onChange));
        if (i === 1) knobs.appendChild(createKnob('ENV1_VCA_VEL_SENS', timbre, onChange));
        if (i === 2) knobs.appendChild(createKnob('ENV2_FLT_VEL_SENS', timbre, onChange));
        knobs.appendChild(createToggleButton(`ENV${i}_RESET`, timbre, onChange));
        pane.appendChild(knobs);

        this.app.wireSectionDropTarget(pane, 'env', i, timbre, onChange, {
            hoverClass: 'slot-drop-hover',
            onDrop: (srcIdx, dstIdx) => {
                card.refresh();
                this.app.showNotification(`Copied Env ${srcIdx} to Env ${dstIdx}`, 'success');
            }
        });
        return pane;
    }

    createEnvelopePanel(timbre, onChange) {
        if (typeof document === 'undefined') return document.createElement('div');

        let updateEnvSelection = () => {};
        const { card, body, tabButtons } = this._createTabbedSectionCard({
            cardClass: 'env-unified-card',
            sectionType: 'env',
            title: 'Envelopes',
            tabGroupClass: 'env-tabs-group',
            tabBtnClass: 'btn-env-tab',
            dataAttr: 'data-env',
            shortLabel: 'Env',
            noun: 'Envelope',
            buttonTitle: 'Envelope Actions (Copy, Paste, Reset, Randomize)',
            dragNoun: 'envelope',
            groupMemoryType: 'env_group',
            getSelected: () => this.app.selectedEnv,
            setSelected: (i) => { this.app.selectedEnv = i; },
            onSelect: () => updateEnvSelection(),
            timbre,
            onChange
        });

        const envLabels = ['Env 1 (Amp)', 'Env 2 (Filter)', 'Env 3 (Mod)'];
        const { graphsRow, graphCards } = this._createEnvGraphsRow(
            card,
            timbre,
            onChange,
            envLabels,
            () => updateEnvSelection()
        );
        body.appendChild(graphsRow);

        const panes = [];
        for (let i = 1; i <= 3; i++) {
            const pane = this._createEnvPane(i, card, timbre, onChange);
            body.appendChild(pane);
            panes.push(pane);
        }

        updateEnvSelection = () => {
            const idx = this.app.selectedEnv;
            card.setAttribute('data-section-index', idx);

            tabButtons.forEach((btn, i) => {
                btn.classList.toggle('active', i + 1 === idx);
            });

            graphCards.forEach((gc, i) => {
                gc.classList.toggle('active', i + 1 === idx);
            });

            panes.forEach((pane, i) => {
                const active = (i + 1 === idx);
                pane.style.display = active ? 'flex' : 'none';
                if (active) this.app._refreshSectionNode(pane);
            });
        };

        card.refresh = () => {
            this.app._refreshSectionNode(card);
            card.querySelectorAll('.adsr-visualizer').forEach(v => {
                if (v.refresh) v.refresh();
            });
            updateEnvSelection();
        };

        updateEnvSelection();
        return card;
    }

    _buildFilterCard(timbre, onChange) {
        const flt = createSectionCard('Filter', 'flt', 1, timbre, onChange, { memoryType: 'flt' });

        const fltHeroRow = document.createElement('div');
        fltHeroRow.className = 'flt-hero-row';
        fltHeroRow.appendChild(createFilterCurveVisualizer(timbre, onChange));

        const fltMainKnobs = document.createElement('div');
        fltMainKnobs.className = 'flt-main-knobs';
        fltMainKnobs.appendChild(createKnob('FILTER_FREQ', timbre, onChange, { large: true }));
        fltMainKnobs.appendChild(createKnob('FILTER_RESO', timbre, onChange, { large: true }));
        fltHeroRow.appendChild(fltMainKnobs);
        flt.body.appendChild(fltHeroRow);

        const fltSelects = document.createElement('div');
        fltSelects.className = 'select-row';
        fltSelects.appendChild(createSelect('FILTER_ALGO', timbre, onChange));
        const fltCharWrap = createSelect('FILTER_CHARACTER', timbre, onChange);
        fltSelects.appendChild(fltCharWrap);
        flt.body.appendChild(fltSelects);

        const fltKnobs = document.createElement('div');
        fltKnobs.className = 'knob-row flt-secondary-knobs';
        fltKnobs.appendChild(createKnob('FILTER_TRACKING', timbre, onChange));
        fltKnobs.appendChild(createKnob('FILTER_ENV2', timbre, onChange));
        fltKnobs.appendChild(createKnob('FILTER_FM', timbre, onChange));
        fltKnobs.appendChild(createKnob('DRIVE_VOICE', timbre, onChange));
        fltKnobs.appendChild(createKnob('LAY_MASTER_VOLUME', timbre, onChange));
        flt.body.appendChild(fltKnobs);
        return flt.card;
    }

    _buildLfoGroupCard(timbre, onChange) {
        const lfoGroupCard = createSectionCard('Low Frequency Oscillators', 'lfo_group', 1, timbre, onChange, {
            memoryType: 'lfo_group',
            memoryLabel: 'LFOs'
        });
        const lfoGrid = document.createElement('div');
        lfoGrid.className = 'lfo-multi-grid';

        for (let l = 1; l <= 3; l++) {
            const subLfo = document.createElement('div');
            subLfo.className = 'lfo-sub-card';
            subLfo.setAttribute('data-lfo', l);
            subLfo.setAttribute('tabindex', '-1');

            const subHeader = document.createElement('div');
            subHeader.className = 'lfo-sub-header';

            const badge = document.createElement('div');
            badge.className = 'lfo-badge';
            badge.textContent = `LFO ${l}`;
            badge.title = `LFO ${l} • Drag to copy to another LFO`;

            const refreshLfo = () => {
                this.app._refreshSectionNode(subLfo);
                const viz = subLfo.querySelector('.lfo-visualizer');
                if (viz && viz.refresh) viz.refresh();
            };

            this._wireSlotCopy(badge, subLfo, 'lfo', l, timbre, onChange, refreshLfo, 'LFO');

            const actions = this._createSlotActions({
                randomTitle: `Smart randomize LFO ${l}`,
                clearTitle: `Reset LFO ${l} to init defaults`,
                onRandomize: () => {
                    randomizeSection('lfo', l, timbre(), onChange);
                    refreshLfo();
                    this.app.showNotification(`Randomized LFO ${l}`, 'info');
                },
                onReset: () => {
                    resetSectionToInit('lfo', l, timbre(), onChange);
                    refreshLfo();
                    this.app.showNotification(`Reset LFO ${l} to defaults`, 'info');
                }
            });

            const badgeGroup = document.createElement('div');
            badgeGroup.className = 'slot-label-group';
            badgeGroup.appendChild(badge);
            const lfoMemBtn = this._makeMemoryBtn('lfo', l, `LFO ${l}`, `LFO ${l} memory slots`);
            if (lfoMemBtn) badgeGroup.appendChild(lfoMemBtn);

            subHeader.appendChild(badgeGroup);
            subHeader.appendChild(actions);
            subLfo.appendChild(subHeader);

            subLfo.appendChild(createLFOWaveformPreview(l, timbre));
            subLfo.appendChild(createSelect(`LFO${l}_WAVE`, timbre, onChange));

            const lfoModeSpeed = document.createElement('div');
            lfoModeSpeed.className = 'lfo-mode-speed-row';
            lfoModeSpeed.appendChild(createSelect(`LFO${l}_MODE`, timbre, onChange));
            lfoModeSpeed.appendChild(createKnob(`LFO${l}_SPEED`, timbre, onChange));
            subLfo.appendChild(lfoModeSpeed);

            lfoGrid.appendChild(subLfo);
        }
        lfoGroupCard.body.appendChild(lfoGrid);
        return lfoGroupCard.card;
    }

    _buildVoiceCard(timbre, onChange, makeSection = (t, c, o) => this._makeSection(t, c, o)) {
        const vceCard = makeSection('Voice Performance', '', { memoryType: 'voice', memoryLabel: 'Voice' });
        const vceSelects = document.createElement('div');
        vceSelects.className = 'select-row';
        vceSelects.appendChild(createSelect('VCE_MODE', timbre, onChange));
        vceSelects.appendChild(createSelect('VCE_UNISON', timbre, onChange));
        vceCard.body.appendChild(vceSelects);

        const vceKnobs1 = document.createElement('div');
        vceKnobs1.className = 'knob-row';
        vceKnobs1.appendChild(createKnob('VCE_DETUNE', timbre, onChange));
        vceKnobs1.appendChild(createKnob('VCE_DETUNE_OSC', timbre, onChange));
        vceKnobs1.appendChild(createKnob('VCE_GLIDE', timbre, onChange));
        vceCard.body.appendChild(vceKnobs1);

        const vceKnobs2 = document.createElement('div');
        vceKnobs2.className = 'knob-row';
        vceKnobs2.appendChild(createKnob('VCE_PBRANGE_DOWN', timbre, onChange));
        vceKnobs2.appendChild(createKnob('VCE_PBRANGE_UP', timbre, onChange));
        vceCard.body.appendChild(vceKnobs2);
        return vceCard.card;
    }

    _buildMathCard(timbre, onChange, makeSection = (t, c, o) => this._makeSection(t, c, o)) {
        const mathSec = makeSection('Math Operators', '', { memoryType: 'math_group', memoryLabel: 'Math Operators' });
        const mathGrid = document.createElement('div');
        mathGrid.className = 'math-operators-grid';

        mathGrid.appendChild(this._createSubPanel(
            'math-sub-panel',
            'Lag Generator (Glide)',
            'lag-controls-row',
            [createSelect('LAG_SRC1', timbre, onChange), createKnob('LAG_AMT1', timbre, onChange)]
        ));

        const multStack = document.createElement('div');
        multStack.className = 'math-mult-stack';

        for (let m = 1; m <= 2; m++) {
            const multBox = document.createElement('div');
            multBox.className = 'math-sub-panel';
            multBox.setAttribute('data-mult', m);

            const multHeader = document.createElement('div');
            multHeader.className = 'mult-sub-header';

            const multBadge = document.createElement('div');
            multBadge.className = 'mult-badge';
            multBadge.textContent = `Mult${m} (AxB)`;
            multBadge.title = `Multiplier ${m} • Drag to copy to another multiplier`;

            const multActions = this._createSlotActions({
                clearTitle: `Reset Multiplier ${m} to init defaults`,
                onReset: () => {
                    resetSectionToInit('mult', m, timbre(), onChange);
                    this.app._refreshSectionNode(multBox);
                    this.app.showNotification(`Reset Multiplier ${m} to defaults`, 'info');
                }
            });

            const multLabelGroup = document.createElement('div');
            multLabelGroup.className = 'slot-label-group';
            multLabelGroup.appendChild(multBadge);
            const multMemBtn = this._makeMemoryBtn('mult', m, `Mult ${m}`, `Mult ${m} memory slots`);
            if (multMemBtn) multLabelGroup.appendChild(multMemBtn);

            multHeader.appendChild(multLabelGroup);
            multHeader.appendChild(multActions);
            multBox.appendChild(multHeader);

            this._wireSlotCopy(multBadge, multBox, 'mult', m, timbre, onChange, () => this.app._refreshSectionNode(multBox), 'Multiplier');

            const multSels = document.createElement('div');
            multSels.className = 'select-row';
            multSels.appendChild(createSelect(`MULT_A${m}`, timbre, onChange));
            multSels.appendChild(createSelect(`MULT_B${m}`, timbre, onChange));
            multBox.appendChild(multSels);
            multStack.appendChild(multBox);
        }

        mathGrid.appendChild(multStack);
        mathSec.body.appendChild(mathGrid);
        return mathSec.card;
    }

    _buildKnobsAssignCard(timbre, onChange, makeSection = (t, c, o) => this._makeSection(t, c, o)) {
        const knobsSec = makeSection('Knobs', '', { memoryType: 'knobs', memoryLabel: 'Knobs' });
        const knobsGrid = document.createElement('div');
        knobsGrid.className = 'knobs-assign-grid';
        for (const key of [
            'LAY_POT1_ASSIGN', 'LAY_POT2_ASSIGN', 'LAY_POT3_ASSIGN',
            'LAY_ENC1_ASSIGN', 'LAY_ENC2_ASSIGN', 'LAY_ENC3_ASSIGN', 'LAY_ENC4_ASSIGN'
        ]) {
            knobsGrid.appendChild(createSelect(key, timbre, onChange));
        }
        knobsSec.body.appendChild(knobsGrid);
        return knobsSec.card;
    }

    _buildMatrixCard(timbre, onChange) {
        const mtxSec = createSectionCard('Modulation Matrix', 'mtx_group', 1, timbre, onChange, {
            memoryType: 'mtx_group',
            memoryLabel: 'Modulation Matrix'
        });
        const mtxList = document.createElement('div');
        mtxList.className = 'matrix-slots-list';

        for (let m = 1; m <= 12; m++) {
            const slotRow = document.createElement('div');
            slotRow.className = 'matrix-slot-row';
            slotRow.setAttribute('data-slot', m);
            slotRow.setAttribute('tabindex', '-1');

            let actions = null;
            const updateSlotActiveState = () => {
                const prog = typeof timbre === 'function' ? timbre() : timbre;
                const bypassed = !!(this.app && this.app.isMatrixSlotBypassed && this.app.isMatrixSlotBypassed(m));
                const inactive = !prog ||
                    prog.getValue(`MTX${m}_SRC`) === 0 ||
                    prog.getValue(`MTX${m}_DST`) === 0 ||
                    prog.getValue(`MTX${m}_AMT`) === 128;
                slotRow.classList.toggle('is-bypassed', bypassed);
                slotRow.classList.toggle('is-inactive', inactive || bypassed);
                if (actions && actions.btnBypass) {
                    actions.btnBypass.classList.toggle('active', bypassed);
                    actions.btnBypass.setAttribute('aria-pressed', bypassed ? 'true' : 'false');
                    actions.btnBypass.title = bypassed
                        ? `Un-bypass Slot ${m} (restore amount)`
                        : `Bypass Slot ${m} (temporarily mute amount)`;
                }
            };
            const slotOnChange = (k, v, meta) => {
                if (onChange) onChange(k, v, meta);
                updateSlotActiveState();
            };

            const badge = document.createElement('div');
            badge.className = 'matrix-slot-badge';
            badge.textContent = `${m}`;
            badge.title = `Slot ${m} • Drag to copy to another slot`;

            this._wireSlotCopy(badge, slotRow, 'mtx', m, timbre, onChange, () => {
                if (this.app && this.app.clearMatrixSlotBypass) this.app.clearMatrixSlotBypass(m);
                this.app._refreshSectionNode(slotRow);
                updateSlotActiveState();
            }, 'Slot');

            const srcSelect = createSelect(`MTX${m}_SRC`, timbre, slotOnChange, { groups: MTX_SRC_GROUPS });
            srcSelect.classList.add('mtx-select-src');
            this.app.wireMtxFieldDragDrop(srcSelect, 'src', m, timbre, slotOnChange);

            const arrow = document.createElement('span');
            arrow.className = 'matrix-arrow';
            arrow.textContent = '→';

            const dstSelect = createSelect(`MTX${m}_DST`, timbre, slotOnChange, { groups: MTX_DST_GROUPS });
            dstSelect.classList.add('mtx-select-dst');
            this.app.wireMtxFieldDragDrop(dstSelect, 'dst', m, timbre, slotOnChange);

            const amtSlider = createBipolarSlider(`MTX${m}_AMT`, timbre, slotOnChange, { label: 'Amt' });

            actions = this._createSlotActions({
                memoryType: 'mtx',
                memoryIndex: m,
                memoryLabel: `Matrix Slot ${m}`,
                bypassTitle: `Bypass Slot ${m} (temporarily mute amount)`,
                randomTitle: `Smart randomize Slot ${m}`,
                clearTitle: `Clear Slot ${m}`,
                onBypass: () => {
                    if (this.app && this.app.toggleMatrixSlotBypass) {
                        this.app.toggleMatrixSlotBypass(m);
                    }
                },
                onRandomize: () => {
                    if (this.app && this.app.clearMatrixSlotBypass) this.app.clearMatrixSlotBypass(m);
                    randomizeSection('mtx', m, timbre(), onChange);
                    this.app._refreshSectionNode(slotRow);
                    updateSlotActiveState();
                    this.app.showNotification(`Randomized Matrix Slot ${m}`, 'info');
                },
                onReset: () => {
                    if (this.app && this.app.clearMatrixSlotBypass) this.app.clearMatrixSlotBypass(m);
                    resetSectionToInit('mtx', m, timbre(), onChange);
                    this.app._refreshSectionNode(slotRow);
                    updateSlotActiveState();
                }
            });

            slotRow.appendChild(badge);
            slotRow.appendChild(srcSelect);
            slotRow.appendChild(arrow);
            slotRow.appendChild(dstSelect);
            slotRow.appendChild(amtSlider);
            slotRow.appendChild(actions);
            slotRow.refresh = updateSlotActiveState;
            updateSlotActiveState();

            mtxList.appendChild(slotRow);
        }
        mtxSec.body.appendChild(mtxList);
        return mtxSec.card;
    }

    _buildEffectsCard(timbre, onChange) {
        const fxSec = createSectionCard('FX', 'fx', 1, timbre, onChange, {
            memoryType: 'fx',
            memoryLabel: 'FX'
        });
        const fxLayout = document.createElement('div');
        fxLayout.className = 'fx-layout-grid';

        const fxRowTop = document.createElement('div');
        fxRowTop.className = 'fx-row-top';
        fxRowTop.appendChild(this._createSubPanel(
            'fx-sub-panel fx-sub-delay',
            'Delay',
            'fx-strip-horizontal',
            [
                createSelect('DLY_TYPE', timbre, onChange),
                createKnob('DLY_PARAM1', timbre, onChange),
                createKnob('DLY_PARAM2', timbre, onChange),
                createKnob('DLY_PARAM3', timbre, onChange)
            ],
            { memoryType: 'delay', memoryLabel: 'Delay' }
        ));
        fxRowTop.appendChild(this._createSubPanel(
            'fx-sub-panel fx-sub-reverb',
            'Reverb',
            'knob-row',
            [
                createKnob('REV_PARAM1', timbre, onChange),
                createKnob('REV_PARAM2', timbre, onChange),
                createKnob('REV_PARAM3', timbre, onChange)
            ],
            { memoryType: 'reverb', memoryLabel: 'Reverb' }
        ));
        fxLayout.appendChild(fxRowTop);

        const fxRowBottom = document.createElement('div');
        fxRowBottom.className = 'fx-row-bottom';
        fxRowBottom.appendChild(this._createSubPanel(
            'fx-sub-panel fx-sub-unified',
            'Chorus, EQ and Morph',
            'fx-strip-horizontal',
            [
                createSelect('IFX_CHORUS', timbre, onChange),
                createKnob('IFX_EQ', timbre, onChange),
                createKnob('MORPH_KNOB', timbre, onChange)
            ]
        ));
        fxRowBottom.appendChild(this._createSubPanel(
            'fx-sub-panel fx-sub-pan',
            'Pan',
            'fx-strip-horizontal',
            [
                createSelect('PAN_MODE', timbre, onChange),
                createKnob('VCE_PAN_SPREAD', timbre, onChange)
            ]
        ));
        fxLayout.appendChild(fxRowBottom);

        fxSec.body.appendChild(fxLayout);
        return fxSec.card;
    }

    _buildChordCard(timbre, onChange, makeSection = (t, c, o) => this._makeSection(t, c, o)) {
        const chordSec = makeSection('Chord / Scale Engine', '', { memoryType: 'chord', memoryLabel: 'Chord / Scale Engine' });
        chordSec.card.classList.add('chord-scaler-card');

        const expandedChordControls = [];
        const updateChordExpandState = () => {
            const prog = typeof timbre === 'function' ? timbre() : timbre;
            const expandOn = prog ? prog.getValue('KBD_CHORD_EXPAND') === 1 : false;
            expandedChordControls.forEach(ctrl => {
                if (ctrl && ctrl.setDisabled) {
                    ctrl.setDisabled(!expandOn);
                }
            });
        };

        const chordTopRow = document.createElement('div');
        chordTopRow.className = 'chord-top-row';

        const chordToggleStack = document.createElement('div');
        chordToggleStack.className = 'chord-toggle-stack';
        chordToggleStack.appendChild(createSelect('KBD_MIDI_INPUT', timbre, onChange));
        chordToggleStack.appendChild(createSelect('KBD_CHORD_EXPAND', timbre, (k, v, meta) => {
            onChange(k, v, meta);
            updateChordExpandState();
        }));
        chordTopRow.appendChild(chordToggleStack);

        const keySelect = createSelect('KBD_KEY', timbre, onChange);
        keySelect.classList.add('chord-key-select');
        chordTopRow.appendChild(keySelect);

        const scaleSelect = createSelect('KBD_SCALE', timbre, onChange);
        scaleSelect.classList.add('chord-scale-select');
        chordTopRow.appendChild(scaleSelect);

        chordTopRow.appendChild(createKnob('KBD_OCTAVE', timbre, onChange));
        chordSec.body.appendChild(chordTopRow);

        const chordCols = document.createElement('div');
        chordCols.className = 'chord-degrees-columns';

        const buildDegreeCol = (start, end) => {
            const col = document.createElement('div');
            col.className = 'chord-degrees-col';
            for (let d = start; d <= end; d++) {
                const ctrl = createSelect(`CHORD_TYPE${d}`, timbre, onChange);
                if (d >= 2) expandedChordControls.push(ctrl);
                col.appendChild(ctrl);
            }
            return col;
        };

        chordCols.appendChild(buildDegreeCol(1, 4));
        chordCols.appendChild(buildDegreeCol(5, 7));

        chordSec.body.appendChild(chordCols);
        chordSec.card.refresh = () => {
            this.app._refreshSectionNode(chordSec.card);
            updateChordExpandState();
        };
        updateChordExpandState();
        return chordSec.card;
    }

    _buildEffectsAndChordColumn(timbre, onChange, makeSection = (t, c, o) => this._makeSection(t, c, o)) {
        const fxChordCol = document.createElement('div');
        fxChordCol.className = 'fx-chord-column';
        const fxCard = this._attachNavKey(this._buildEffectsCard(timbre, onChange), '9');
        const chordCard = this._attachNavKey(this._buildChordCard(timbre, onChange, makeSection), '0');
        fxChordCol.appendChild(fxCard);
        fxChordCol.appendChild(chordCard);
        return fxChordCol;
    }

    _buildArpCard(timbre, onChange) {
        const arpSec = this._makeSection('Arpeggiator / Sequencer', '', { customHeader: true });
        const head = arpSec.head;

        const titleGroup = document.createElement('div');
        titleGroup.className = 'card-title-group static';
        const titleText = document.createElement('span');
        titleText.className = 'card-title-text';
        titleText.textContent = 'Arpeggiator / Sequencer';
        titleGroup.appendChild(titleText);
        const arpMemBtn = this._makeMemoryBtn('arp_group', null, 'Arp / Sequencer', 'Arp / Sequencer memory slots');
        if (arpMemBtn) titleGroup.appendChild(arpMemBtn);
        head.appendChild(titleGroup);

        arpSec.body.id = 'arp-seq-card-body';

        const arpLayout = document.createElement('div');
        arpLayout.className = 'arp-main-layout';

        const arpControlsRow = document.createElement('div');
        arpControlsRow.className = 'arp-controls-row';
        const arpToggleStack = document.createElement('div');
        arpToggleStack.className = 'arp-compact-stack';
        arpToggleStack.appendChild(createSelect('ARP_OFF_ON', timbre, onChange));
        arpToggleStack.appendChild(createSelect('ARP_LATCH', timbre, onChange));
        arpControlsRow.appendChild(arpToggleStack);
        arpControlsRow.appendChild(createSelect('ARP_TYPE', timbre, onChange));
        arpControlsRow.appendChild(createSelect('ARP_SPEED', timbre, onChange));
        arpControlsRow.appendChild(createKnob('ARP_OCTAVE', timbre, onChange));
        arpControlsRow.appendChild(createKnob('ARP_GATE', timbre, onChange));
        arpControlsRow.appendChild(createKnob('ARP_PTN_LENGTH', timbre, onChange));
        const arpModStack = document.createElement('div');
        arpModStack.className = 'arp-compact-stack';
        arpModStack.appendChild(createSelect('ARP_STEPSEQ_DEST', timbre, onChange));
        arpModStack.appendChild(createSelect('ARP_STEPSEQ_POLARITY', timbre, onChange));
        arpControlsRow.appendChild(arpModStack);
        arpLayout.appendChild(arpControlsRow);

        const arpSeq = createArpSequencer(timbre, onChange);
        arpSeq.id = 'arp-seq-wrapper';
        arpLayout.appendChild(arpSeq);
        arpSec.body.appendChild(arpLayout);

        if (this.app && typeof this.app.updateElementMemoryIndicators === 'function') {
            this.app.updateElementMemoryIndicators(arpSec.card);
        }

        return arpSec.card;
    }

    buildEditorUI() {
        if (typeof document === 'undefined') return;
        const grid = document.getElementById('editor-grid');
        if (!grid) return;
        grid.innerHTML = '';

        const timbre = () => this.app.activeTimbre;
        const onChange = this.app.createOnChange();
        const makeSection = (title, className = '', opts = {}) => this._makeSection(title, className, opts);

        const makeRow = (rowClass = '') => {
            const row = document.createElement('div');
            row.className = `rack-row ${rowClass}`;
            return row;
        };

        // Row 1: Oscillators, Filter, Envelopes
        const row1 = makeRow('rack-row-1');
        row1.appendChild(this._attachNavKey(this.createOscillatorPanel(timbre, onChange), '1'));
        row1.appendChild(this._attachNavKey(this._buildFilterCard(timbre, onChange), '2'));
        row1.appendChild(this._attachNavKey(this.createEnvelopePanel(timbre, onChange), '3'));
        grid.appendChild(row1);

        // Row 2: LFOs, Voice Performance, Math Operators
        const row2 = makeRow('rack-row-2');
        row2.appendChild(this._attachNavKey(this._buildLfoGroupCard(timbre, onChange), '4'));
        row2.appendChild(this._attachNavKey(this._buildVoiceCard(timbre, onChange, makeSection), '5'));
        row2.appendChild(this._attachNavKey(this._buildMathCard(timbre, onChange, makeSection), '6'));
        grid.appendChild(row2);

        // Row 3: Knobs + Modulation Matrix | Effects & Chorder
        const row3 = makeRow('rack-row-3');
        const modRightCol = document.createElement('div');
        modRightCol.className = 'mod-right-column';
        modRightCol.appendChild(this._attachNavKey(this._buildKnobsAssignCard(timbre, onChange, makeSection), '7'));
        modRightCol.appendChild(this._attachNavKey(this._buildMatrixCard(timbre, onChange), '8'));
        row3.appendChild(modRightCol);
        row3.appendChild(this._buildEffectsAndChordColumn(timbre, onChange, makeSection));
        grid.appendChild(row3);

        // Row 4: Arpeggiator Engine
        const row4 = makeRow('rack-row-4');
        row4.appendChild(this._attachNavKey(this._buildArpCard(timbre, onChange), '`'));
        grid.appendChild(row4);

        this.app.wireModSourceToDestinationDropTargets(grid, timbre, onChange);
        this.app.setupProgramBar();

        // Populate O(1) parameter control lookup cache
        this.app._paramControlMap.clear();
        grid.querySelectorAll('[data-param]').forEach(el => {
            this.app._paramControlMap.set(el.getAttribute('data-param'), el);
        });
        const tempoContainer = document.getElementById('prog-tempo-container');
        if (tempoContainer) {
            tempoContainer.querySelectorAll('[data-param]').forEach(el => {
                this.app._paramControlMap.set(el.getAttribute('data-param'), el);
            });
        }
        if (this.app && typeof this.app.updateElementMemoryIndicators === 'function') {
            this.app.updateElementMemoryIndicators(grid);
        }
    }
}

if (typeof window !== 'undefined') {
    window.EditorPanelBuilder = EditorPanelBuilder;
}
if (typeof globalThis !== 'undefined') {
    globalThis.EditorPanelBuilder = EditorPanelBuilder;
}
