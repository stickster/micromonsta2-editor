/**
 * Main Application Controller for MicroMonsta 2 HTML Editor and Patch Librarian
 */

const SECTION_TO_MTX_SRC = {
    lfo: { label: 'LFO', indices: { 1: 20, 2: 26, 3: 32 } },
    env: { label: 'Env', indices: { 1: 14, 2: 16, 3: 18 } },
    mult: { label: 'Mult', indices: { 1: 44, 2: 45 } }
};

const PARAM_TO_MTX_DST = {
    OSC1_TUNE: 2,
    OSC2_TUNE: 3,
    OSC3_TUNE: 4,
    OSC1_SHAPE: 5,
    OSC2_SHAPE: 6,
    OSC3_SHAPE: 7,
    MIX_OSC1: 9,
    MIX_OSC2: 10,
    MIX_OSC3: 11,
    MIX_NOISE: 12,
    FILTER_FREQ: 13,
    FILTER_RESO: 14,
    FILTER_FM: 15,
    DRIVE_VOICE: 16,
    VCE_GLIDE: 17,
    LAY_MASTER_VOLUME: 18,
    VCE_PAN_SPREAD: 19,
    ENV1_ATK: 20,
    ENV2_ATK: 21,
    ENV3_ATK: 22,
    ENV1_DCY: 24,
    ENV2_DCY: 25,
    ENV3_DCY: 26,
    ENV1_SUS: 28,
    ENV2_SUS: 29,
    ENV3_SUS: 30,
    ENV1_REL: 32,
    ENV2_REL: 33,
    ENV3_REL: 34,
    LFO1_SPEED: 36,
    LFO2_SPEED: 37,
    LFO3_SPEED: 38,
    DLY_PARAM1: 40,
    DLY_PARAM2: 41,
    DLY_PARAM3: 42,
    REV_PARAM3: 43,
    ARP_GATE: 44
};

const _wrapSyncIcon = (paths) => `<svg class="icon-line" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;

const SYNC_STATUS_META = {
    synced: {
        icon: _wrapSyncIcon('<path d="M3 8.5 6.5 12 13 4.5"></path>'),
        liveLabel: 'Live Synced',
        liveTitle: 'Live Parameter Sync active (all tweaks stream immediately via NRPN)',
        label: 'Synced with MM2',
        title: 'Sound matches hardware state'
    },
    streaming: {
        icon: _wrapSyncIcon('<path d="M9 1.5 3.5 9h4.5l-1 5.5L12.5 7H8l1-5.5Z"></path>'),
        label: 'Streaming NRPN...',
        title: 'Real-time parameter changes transmitting to MM2'
    },
    modified: {
        icon: _wrapSyncIcon('<circle cx="8" cy="8" r="6"></circle><path d="M8 5v3.5"></path><path d="M8 11.2h.01"></path>'),
        label: 'Modified (Push to sync)',
        title: 'Edits pending. Push to MM2 or enable Live Sync.'
    },
    fetching: {
        icon: _wrapSyncIcon('<path d="M8 2.5v10.5M4 9l4 4 4-4"></path>'),
        label: 'Fetching from MM2...',
        title: 'Requesting active edit buffer from synth hardware'
    },
    failed: {
        icon: _wrapSyncIcon('<circle cx="8" cy="8" r="6"></circle><path d="M3.8 12.2 12.2 3.8"></path>'),
        label: 'Sync Failed (Offline)',
        title: 'Hardware did not respond to SysEx dump request. Check cables and channel settings.'
    },
    offline: {
        icon: _wrapSyncIcon('<path d="M6.5 10.5 5 12a2.5 2.5 0 0 1-3.5-3.5l1.5-1.5a2.5 2.5 0 0 1 3.5 0"></path><path d="M9.5 5.5 11 4a2.5 2.5 0 0 1 3.5 3.5L13 9a2.5 2.5 0 0 1-3.5 0"></path><path d="M5.5 3v1.5M3 5.5h1.5M10.5 13v-1.5M13 10.5h-1.5"></path>'),
        label: 'Not Synced (Offline)',
        title: 'Not connected to MicroMonsta 2 hardware'
    }
};

/**
 * Escapes HTML special characters for safe interpolation into markup or attributes.
 * @param {*} value
 * @returns {string}
 */
function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

class App {
    static EDITOR_NAV_KEYS = new Set(['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '`']);

    static get VERSION() {
        return typeof APP_VERSION !== 'undefined' ? APP_VERSION : '0.1.0';
    }

    constructor() {
        this.midi = new MidiManager();
        this.librarian = new PatchLibrarian();
        this.tabSync = (typeof TabSyncManager !== 'undefined') ? new TabSyncManager(this) : null;

        this.timbreA = new MM2Program();
        this.timbreB = new MM2Program();
        this.activeSlot = 0; // 0 for Part A, 1 for Part B

        this.currentView = 'editor'; // 'editor' | 'wavetables' | 'librarian' | 'settings'
        this.synthTimbralMode = this._readStorage('mm2_timbral_mode') || 'monotimbral';
        this.combiState = {
            combi: 0,
            ...(typeof INIT_COMBI_COMMON !== 'undefined' ? INIT_COMBI_COMMON : {
                combiMode: 1, splitNote: 60, mixA: 64, mixB: 64, tempo: 80,
                transposeA: 64, transposeB: 64, pbAssign: 0, mwAssign: 0, atAssign: 0, susAssign: 0
            })
        };
        this.keyboardScaleDegreeMode = this._readStorage('mm2_kbd_scale_degree') !== 'false';
        this.keyboardKeymapVisible = this._readStorage('mm2_kbd_keymap') === 'true';
        this.autoLiveSyncOnConnect = this._readStorage('mm2_auto_live_sync_on_connect') === 'true';
        this.colorScheme = this._readStoredColorScheme();

        // Live Editing, History & Compare State
        this.historyManager = new HistoryManager(this);

        this.memoryManager = new MemoryManager(this);
        this.wavetableLibrary = typeof WavetableLibrary !== 'undefined' ? new WavetableLibrary() : null;
        this.wavetableUI = typeof WavetableUI !== 'undefined' ? new WavetableUI(this) : null;
        this.librarianUI = new LibrarianUI(this);
        this.panelBuilder = new EditorPanelBuilder(this);
        this.loadMemories();
        this.loadElementMemories();

        // Sound Design Solo & Mute States & Active Tabs
        this.selectedOsc = 1; // Active oscillator tab (1, 2, or 3)
        this.selectedEnv = 1; // Active envelope tab (1, 2, or 3)
        this.selectedLfo = 1; // Active LFO card for keyboard navigation (1, 2, or 3)
        this.selectedMatrixSlot = 1; // Active Mod Matrix row for keyboard navigation (1..12)
        this._lastNavKey = null;
        this._activeDragSection = null;
        this._activeDragMtxField = null;
        this.soloState = { osc1: false, osc2: false, osc3: false, noise: false };
        this.muteState = { osc1: false, osc2: false, osc3: false, noise: false };
        this.savedMixerLevels = null;
        this.syncStatus = 'offline'; // 'synced' | 'modified' | 'streaming' | 'fetching' | 'failed' | 'offline'
        this.modeProbeTimeoutMs = 1500; // How long to wait for a Part B reply before assuming monotimbral
        this._modeProbe = null;
        this._pendingProbe = null;
        this._fetchTimeout = null;
        this._fetchSeq = 0;
        this._modeProbeTimeout = null;
        this._syncStreamTimeout = null;
        this._toastTimeout = null;
        this._hasDetectedMM2Once = false;
        this._hadBothPortsConnected = false;
        this._isPromptingSync = false;
        this._isPromptingPartBMono = false;
        this._enableLiveSyncOnFetch = false;
        this._syncActionRequireVerified = false;
        this._checkingLiveSync = false;
        this._pendingPortTest = null;
        this._hasPromptedUnsupportedFirmware = false;
        this._hasAttemptedFwProbe = false;
        this._fwProbeInFlight = false;
        this._manualProbePending = false;
        this._paramControlMap = new Map();
        this._shortcutsDialogOpen = false;
        this._globalShortcutsAttached = false;
        this._onGlobalShortcutKeyDown = null;
        this._shortcutsPopupKeyHandler = null;
        this._shortcutsDialogCloseHandler = null;
        this._shortcutsDialogClickHandler = null;
        this._savedSnapshots = [null, null];
        this._beforeUnloadHandler = null;
        this.mtxBypassSavedAmounts = {};

        this.bindEvents();
    }

    getTimbre(slot) {
        return slot === 1 ? this.timbreB : this.timbreA;
    }

    _setOriginalSnapshot(slot, timbre = this.getTimbre(slot)) {
        const snapshot = timbre.clone();
        if (slot === 1) {
            this.originalSnapshotB = snapshot;
        } else {
            this.originalSnapshotA = snapshot;
        }
        if (this._savedSnapshots) {
            this._savedSnapshots[slot === 1 ? 1 : 0] = null;
        }
        this.updatePartDirtyUI();
        this.updateCompareDiffUI();
    }

    _programsContentEqual(progA, progB) {
        const rawA = progA && progA._data ? progA._data : (progA && progA.rawData ? progA.rawData : null);
        const rawB = progB && progB._data ? progB._data : (progB && progB.rawData ? progB.rawData : null);
        if (!rawA || !rawB || rawA.length < SYSEX_V3_LEN - 1 || rawB.length < SYSEX_V3_LEN - 1) return false;
        for (let i = OFFSET_NAME; i < SYSEX_V3_LEN - 1; i++) {
            if (rawA[i] !== rawB[i]) return false;
        }
        return true;
    }

    isPartDirty(slot = this.activeSlot) {
        if (this.midi && this.midi.liveSync && this.isConnectionGood) return false;
        const idx = slot === 1 ? 1 : 0;
        const orig = idx === 1 ? this.originalSnapshotB : this.originalSnapshotA;
        if (!orig) return false;
        const current = (this.isComparing && idx === this.activeSlot && this.compareSavedProgram)
            ? this.compareSavedProgram
            : this.getTimbre(idx);
        if (this._programsContentEqual(current, orig)) return false;
        const saved = this._savedSnapshots && this._savedSnapshots[idx];
        if (saved && this._programsContentEqual(current, saved)) return false;
        return true;
    }

    hasUnsavedChanges() {
        if (this.isPartDirty(0)) return true;
        if (this.synthTimbralMode !== 'monotimbral' && this.isPartDirty(1)) return true;
        return false;
    }

    getModifiedParameters(slot = this.activeSlot) {
        const idx = slot === 1 ? 1 : 0;
        const orig = idx === 1 ? this.originalSnapshotB : this.originalSnapshotA;
        if (!orig || typeof MM2_PARAMETERS === 'undefined') return [];
        const current = (this.isComparing && idx === this.activeSlot && this.compareSavedProgram)
            ? this.compareSavedProgram
            : this.getTimbre(idx);
        if (!current) return [];

        const diffs = [];
        for (const def of MM2_PARAMETERS) {
            const origVal = orig.getValue(def.key);
            const curVal = current.getValue(def.key);
            if (origVal !== curVal) {
                diffs.push({ key: def.key, label: def.label || def.key, origVal, curVal, def });
            }
        }
        return diffs;
    }

    updateCompareDiffUI() {
        const isLive = !!(this.midi && this.midi.liveSync && this.isConnectionGood);
        const diffs = isLive ? [] : this.getModifiedParameters(this.activeSlot);
        const modifiedKeys = new Set(diffs.map(d => d.key));

        if (typeof document !== 'undefined') {
            if (typeof document.querySelectorAll === 'function') {
                document.querySelectorAll('.editor-grid [data-param], #prog-tempo-container [data-param]').forEach(el => {
                    const key = el.getAttribute('data-param');
                    if (el.classList) {
                        el.classList.toggle('is-modified-param', !isLive && !this.isComparing && modifiedKeys.has(key));
                    }
                });
            }

            const btnCompare = document.getElementById('btn-prog-compare');
            if (btnCompare && !isLive) {
                if (diffs.length === 0) {
                    btnCompare.title = 'Compare with original loaded patch (no parameter changes)';
                } else {
                    const fmt = typeof formatParamDisplay === 'function' ? formatParamDisplay : (_, v) => `${v}`;
                    const preview = diffs.slice(0, 6)
                        .map(d => `${d.label}: ${fmt(d.def, d.origVal)} -> ${fmt(d.def, d.curVal)}`)
                        .join(', ');
                    const extra = diffs.length > 6 ? `, +${diffs.length - 6} more` : '';
                    const noun = diffs.length === 1 ? 'change' : 'changes';
                    btnCompare.title = `Compare with original loaded patch (${diffs.length} ${noun}: ${preview}${extra})`;
                }
            }
        }
        return diffs;
    }

    updatePartDirtyUI() {
        if (typeof document === 'undefined') return;
        const isMono = this.synthTimbralMode === 'monotimbral';
        const btnPartA = document.getElementById('btn-part-a');
        const btnPartB = document.getElementById('btn-part-b');
        const dirtyA = this.isPartDirty(0);
        const dirtyB = !isMono && this.isPartDirty(1);

        if (btnPartA) {
            if (btnPartA.classList) btnPartA.classList.toggle('is-dirty', dirtyA);
            const baseA = 'Edit Part A • Drag to Memory M1-M4 to store';
            btnPartA.title = dirtyA ? `${baseA} • Unpushed/unsaved edits` : baseA;
        }
        if (btnPartB) {
            if (btnPartB.classList) btnPartB.classList.toggle('is-dirty', dirtyB);
            const baseB = 'Edit Part B • Drag to Memory M1-M4 to store';
            btnPartB.title = dirtyB ? `${baseB} • Unpushed/unsaved edits` : baseB;
        }
    }

    setupBeforeUnloadGuard() {
        if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
        const prevHandler = window._mm2BeforeUnloadHandler || this._beforeUnloadHandler;
        if (prevHandler && typeof window.removeEventListener === 'function') {
            window.removeEventListener('beforeunload', prevHandler);
        }
        this._beforeUnloadHandler = (e) => {
            if (!this.hasUnsavedChanges()) return;
            if (e && typeof e.preventDefault === 'function') e.preventDefault();
            if (e) e.returnValue = '';
            return '';
        };
        window._mm2BeforeUnloadHandler = this._beforeUnloadHandler;
        window.addEventListener('beforeunload', this._beforeUnloadHandler);

        const prevPageHide = window._mm2PageHideHandler || this._pageHideHandler;
        if (prevPageHide && typeof window.removeEventListener === 'function') {
            window.removeEventListener('pagehide', prevPageHide);
        }
        this._pageHideHandler = () => {
            if (this.tabSync && typeof this.tabSync.destroy === 'function') {
                this.tabSync.destroy();
            }
        };
        window._mm2PageHideHandler = this._pageHideHandler;
        window.addEventListener('pagehide', this._pageHideHandler);
    }

    get isFollowerTab() {
        return !!(this.tabSync && this.tabSync.enabled !== false && !this.tabSync.isIsolatedOrigin && (this.tabSync.isLeader === false || this.tabSync.isFollower));
    }

    _readStorage(key) {
        if (typeof window === 'undefined' || !window.localStorage) return null;
        try {
            return window.localStorage.getItem(key);
        } catch (e) {
            return null;
        }
    }

    _writeStorage(key, val) {
        if (typeof window === 'undefined' || !window.localStorage) return false;
        try {
            window.localStorage.setItem(key, val);
            return true;
        } catch (e) {
            return false;
        }
    }

    _removeStorage(key) {
        if (typeof window === 'undefined' || !window.localStorage) return false;
        try {
            window.localStorage.removeItem(key);
            return true;
        } catch (e) {
            return false;
        }
    }

    _readStoredColorScheme() {
        const stored = this._readStorage('mm2_color_scheme');
        return (stored === 'light' || stored === 'dark') ? stored : 'system';
    }

    getSystemColorScheme() {
        if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
            const mql = window.matchMedia('(prefers-color-scheme: dark)');
            if (mql && typeof mql.matches === 'boolean') {
                return mql.matches ? 'dark' : 'light';
            }
        }
        return 'dark';
    }

    getEffectiveColorScheme() {
        if (this.colorScheme === 'light' || this.colorScheme === 'dark') {
            return this.colorScheme;
        }
        return this.getSystemColorScheme();
    }

    setColorScheme(mode) {
        const normalized = (mode === 'light' || mode === 'dark') ? mode : 'system';
        this.colorScheme = normalized;
        if (normalized === 'system') {
            this._removeStorage('mm2_color_scheme');
        } else {
            this._writeStorage('mm2_color_scheme', normalized);
        }
        this.applyColorScheme();
    }

    applyColorScheme() {
        const metaContent = (this.colorScheme === 'light' || this.colorScheme === 'dark')
            ? this.colorScheme
            : 'light dark';
        if (typeof document !== 'undefined') {
            if (typeof document.querySelector === 'function') {
                const meta = document.querySelector('meta[name="color-scheme"]');
                if (meta) meta.content = metaContent;
            }
            this.updateColorSchemeUI();
            if (typeof document.querySelectorAll === 'function') {
                document.querySelectorAll('.knob-container').forEach(el => {
                    if (typeof el.refresh === 'function') el.refresh();
                });
            }
        }
        if (this.wavetableUI && typeof this.wavetableUI.redrawCanvases === 'function') {
            this.wavetableUI.redrawCanvases();
        }
    }

    updateColorSchemeUI() {
        if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return;
        const sel = document.getElementById('settings-color-scheme');
        if (!sel) return;
        sel.value = this.colorScheme;
        const sysScheme = this.getSystemColorScheme();
        const opts = sel.options || sel.children || [];
        for (let i = 0; i < opts.length; i++) {
            const opt = opts[i];
            if (opt && (opt.value === 'system' || (typeof opt.getAttribute === 'function' && opt.getAttribute('value') === 'system'))) {
                opt.textContent = `System (Currently ${sysScheme})`;
            }
        }
    }

    setupColorSchemeListeners() {
        if (typeof window === 'undefined') return;
        if (typeof window.matchMedia === 'function') {
            const mql = window.matchMedia('(prefers-color-scheme: dark)');
            if (mql && typeof mql.addEventListener === 'function') {
                const prev = window._mm2ColorSchemeMediaHandler || this._colorSchemeMediaHandler;
                if (prev && typeof mql.removeEventListener === 'function') {
                    mql.removeEventListener('change', prev);
                }
                this._colorSchemeMediaHandler = () => {
                    this.applyColorScheme();
                };
                window._mm2ColorSchemeMediaHandler = this._colorSchemeMediaHandler;
                mql.addEventListener('change', this._colorSchemeMediaHandler);
            }
        }
        if (typeof window.addEventListener === 'function') {
            const prevStorage = window._mm2ColorSchemeStorageHandler || this._colorSchemeStorageHandler;
            if (prevStorage && typeof window.removeEventListener === 'function') {
                window.removeEventListener('storage', prevStorage);
            }
            this._colorSchemeStorageHandler = (e) => {
                if (e && e.key !== null && e.key !== 'mm2_color_scheme') return;
                this.colorScheme = this._readStoredColorScheme();
                this.applyColorScheme();
            };
            window._mm2ColorSchemeStorageHandler = this._colorSchemeStorageHandler;
            window.addEventListener('storage', this._colorSchemeStorageHandler);
        }
    }

    _refreshSectionNode(container) {
        if (!container || typeof container.querySelectorAll !== 'function') return;
        container.querySelectorAll('[data-param]').forEach(el => el.refresh && el.refresh());
        if (container.classList && container.classList.contains('matrix-slot-row') && container.refresh) {
            container.refresh();
        }
        container.querySelectorAll('.matrix-slot-row').forEach(r => r.refresh && r.refresh());
    }

    getLeaderStateSnapshot() {
        return {
            mode: this.synthTimbralMode,
            combiState: this.combiState ? { ...this.combiState } : null,
            timbreA: this.timbreA ? Array.from(this.timbreA.rawData) : null,
            timbreB: this.timbreB ? Array.from(this.timbreB.rawData) : null,
            hardwareResponsive: this.midi ? this.midi.hardwareResponsive : null,
            baseChannel: this.midi ? this.midi.baseChannel : 14,
            hardwareBaseChannel: this.midi ? this.midi.hardwareBaseChannel : null,
            liveSync: this.midi ? this.midi.liveSync : false,
            firmwareProfile: this.midi ? this.midi.detectedFirmwareProfile : null,
            firmwareFwId: this.midi ? this.midi.detectedFwId : null,
            firmwareSemver: this.midi && this.midi.detectedFirmwareSemver ? { ...this.midi.detectedFirmwareSemver } : null,
            hardwareSystemSettings: this.midi && this.midi.hardwareSystemSettings ? { ...this.midi.hardwareSystemSettings } : null,
            wavetableNames: this.midi && Array.isArray(this.midi.hardwareWavetableNames) ? [...this.midi.hardwareWavetableNames] : null
        };
    }

    get activeTimbre() {
        return this.getTimbre(this.activeSlot);
    }

    get isConnectionGood() {
        return !!(
            this.midi &&
            !this.midi.permissionError &&
            this.midi.inPort &&
            this.midi.outPort &&
            this.midi.hardwareResponsive === true
        );
    }

    get isUnsupportedFirmware() {
        return !!(this.midi && this.midi.isUnsupportedFirmware);
    }

    get syncIdleStatus() {
        return this.isConnectionGood ? 'synced' : 'offline';
    }

    _refreshMidiUI() {
        this.updateConnectionStatus();
        this.updateSettingsPortLists();
        this.updateMidiPermissionUI();
    }

    _resetPendingTransfers() {
        if (this._fetchTimeout) {
            clearTimeout(this._fetchTimeout);
            this._fetchTimeout = null;
        }
        if (this._modeProbeTimeout) {
            clearTimeout(this._modeProbeTimeout);
            this._modeProbeTimeout = null;
        }
        this._pendingProbe = null;
        this._modeProbe = null;
        this._fetchSeq = (this._fetchSeq || 0) + 1;
        this._enableLiveSyncOnFetch = false;
        this._pendingPortTest = null;
    }

    async init() {
        await this.librarian.init();
        await this.midi.init();

        this.buildEditorUI();
        this.buildCombiContextBar();
        if (this.wavetableLibrary) {
            this.wavetableLibrary.init().then(() => this.refreshOscWavetableLabels());
        }
        this.buildLibrarianUI();
        this.buildSettingsUI();
        this.buildAuditionUI();
        this.refreshOscWavetableLabels();
        this.updateConnectionStatus();
        this.updateMidiPermissionUI();
        this.updateTimbralModeUI();
        this.updateSyncStatus(this.syncIdleStatus);
        this.updateUndoRedoUI();
        this.updateLiveSyncUI();
        this.updateFirmwareUI();
        this.setupKeyboardShortcuts();
        this.setupControlFocusCleanup();
        this.setupColorSchemeListeners();
        this.applyColorScheme();
        this.setupBeforeUnloadGuard();

        // On load, always start in Editor mode
        this.switchView('editor');

        // Verify hardware reachability immediately when both MIDI I/O ports are already set
        this._probeIfNeeded(1500, { retries: 2 });
    }

    onLeaderPromoted() {
        this._probeIfNeeded(1500, { retries: 2 });
    }

    _probeIfNeeded(timeoutMs = 2500, options = {}) {
        if (
            !this.isFollowerTab &&
            this.midi &&
            this.midi.inPort &&
            this.midi.outPort &&
            this.midi.hardwareResponsive === null &&
            !this.midi._isProbing
        ) {
            return this.midi.probeHardware(timeoutMs, options);
        }
        return false;
    }

    async handleMidiStatusClick() {
        if (!this.midi.midiAccess) {
            await this.midi.reconnect();
            this._refreshMidiUI();
            this._probeIfNeeded();
        }
        this.switchView('settings');
    }

    _setGlobalShortcutsEnabled(enabled) {
        if (typeof window === 'undefined' || !this._onGlobalShortcutKeyDown) return;
        const next = !!enabled;
        if (next) {
            if (window._mm2GlobalShortcutHandler && window._mm2GlobalShortcutHandler !== this._onGlobalShortcutKeyDown &&
                typeof window.removeEventListener === 'function') {
                window.removeEventListener('keydown', window._mm2GlobalShortcutHandler);
            }
            if (!this._globalShortcutsAttached) {
                window.addEventListener('keydown', this._onGlobalShortcutKeyDown);
                this._globalShortcutsAttached = true;
            }
            window._mm2GlobalShortcutHandler = this._onGlobalShortcutKeyDown;
        } else {
            if (this._globalShortcutsAttached && typeof window.removeEventListener === 'function') {
                window.removeEventListener('keydown', this._onGlobalShortcutKeyDown);
            }
            this._globalShortcutsAttached = false;
            if (window._mm2GlobalShortcutHandler === this._onGlobalShortcutKeyDown) {
                window._mm2GlobalShortcutHandler = null;
            }
        }
    }

    setupKeyboardShortcuts() {
        if (typeof window === 'undefined') return;
        if (this._onGlobalShortcutKeyDown) {
            this._setGlobalShortcutsEnabled(false);
        }
        this._onGlobalShortcutKeyDown = (e) => {
            const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
            if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'Escape' || e.code === 'Escape')) {
                if (e.defaultPrevented || this._shortcutsDialogOpen) return;
                const hasOpenModal = typeof document !== 'undefined' &&
                    typeof document.querySelector === 'function' &&
                    document.querySelector('dialog[open], .modal-overlay.open, .history-menu');
                if (hasOpenModal) return;
                const blurTarget = activeEl && typeof activeEl.blur === 'function' &&
                    activeEl !== document.body && activeEl !== document.documentElement
                    ? activeEl
                    : null;
                const hadNavFocus = this._clearEditorNavFocus();
                if (blurTarget || hadNavFocus) {
                    if (e.preventDefault) e.preventDefault();
                    if (blurTarget) blurTarget.blur();
                    this._lastNavKey = null;
                }
                return;
            }
            const activeTag = activeEl ? activeEl.tagName : '';
            if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT' || (activeEl && activeEl.isContentEditable)) {
                return;
            }

            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
                e.preventDefault();
                if (e.shiftKey) {
                    this.redo();
                } else {
                    this.undo();
                }
            } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
                e.preventDefault();
                this.redo();
            } else if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'Delete' || e.key === 'Backspace')) {
                if (e.repeat || this.currentView !== 'librarian' || !this.librarianUI || this.librarianUI.selectedProgIndices.size === 0) {
                    return;
                }
                const targetTag = e.target && e.target.tagName ? e.target.tagName : '';
                if (targetTag === 'INPUT' || targetTag === 'TEXTAREA' || targetTag === 'SELECT' || (e.target && e.target.isContentEditable)) {
                    return;
                }
                const hasOpenModal = typeof document !== 'undefined' &&
                    typeof document.querySelector === 'function' &&
                    document.querySelector('dialog[open], .modal-overlay.open, .history-menu');
                if (hasOpenModal || this._shortcutsDialogOpen) return;
                if (e.preventDefault) e.preventDefault();
                this.librarianUI.deleteSelectedPrograms();
            } else if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key === '?') {
                if (e.repeat || this._shortcutsDialogOpen) return;
                const hasOpenModal = typeof document !== 'undefined' &&
                    typeof document.querySelector === 'function' &&
                    document.querySelector('dialog[open], .modal-overlay.open, .history-menu');
                if (hasOpenModal) return;
                if (e.preventDefault) e.preventDefault();
                this.openShortcutsDialog();
            } else if (!e.ctrlKey && !e.metaKey && !e.altKey && this.currentView === 'wavetables' && this.wavetableUI) {
                const hasOpenModal = typeof document !== 'undefined' &&
                    typeof document.querySelector === 'function' &&
                    document.querySelector('dialog[open], .modal-overlay.open, .history-menu');
                if (hasOpenModal || this._shortcutsDialogOpen) return;
                this.wavetableUI.handleKeyDown(e);
            } else if (!e.ctrlKey && !e.metaKey && !e.altKey && this.currentView === 'editor' &&
                App.EDITOR_NAV_KEYS.has(e.key)) {
                if (e.repeat || this._shortcutsDialogOpen) return;
                const hasOpenModal = typeof document !== 'undefined' &&
                    typeof document.querySelector === 'function' &&
                    document.querySelector('dialog[open], .modal-overlay.open, .history-menu');
                if (hasOpenModal) return;
                if (e.preventDefault) e.preventDefault();
                this.navigateToEditorSection(e.key);
            }
        };
        this._setGlobalShortcutsEnabled(true);
    }

    _clearEditorNavFocus() {
        if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return false;
        let cleared = false;
        document.querySelectorAll('.editor-grid .is-nav-focused').forEach(el => {
            if (el && el.classList) {
                el.classList.remove('is-nav-focused');
                cleared = true;
            }
        });
        return cleared;
    }

    _findEditorNavCard(navKey) {
        if (typeof document === 'undefined') return null;
        const grid = document.getElementById('editor-grid');
        if (!grid) return null;
        if (typeof grid.querySelector === 'function') {
            const match = grid.querySelector(`[data-nav-key="${navKey}"]`);
            if (match) return match;
        }
        const stack = [...(grid.children || [])];
        while (stack.length > 0) {
            const el = stack.shift();
            if (!el) continue;
            if (typeof el.getAttribute === 'function' && el.getAttribute('data-nav-key') === navKey) {
                return el;
            }
            if (el.children && el.children.length > 0) {
                stack.push(...el.children);
            }
        }
        return null;
    }

    _findInCard(card, attr, val) {
        if (!card) return null;
        const targetVal = String(val);
        const stack = [...(card.children || [])];
        while (stack.length > 0) {
            const el = stack.shift();
            if (!el) continue;
            if (typeof el.getAttribute === 'function' && String(el.getAttribute(attr)) === targetVal) {
                return el;
            }
            if (el.children && el.children.length > 0) {
                stack.push(...el.children);
            }
        }
        return null;
    }

    navigateToEditorSection(navKey) {
        const card = this._findEditorNavCard(navKey);
        if (!card) return false;

        const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
        const isInCard = !!(activeEl && activeEl !== card && typeof card.contains === 'function' && card.contains(activeEl));
        const isCardFocused = activeEl === card || isInCard;
        const atNeutralFocus = !activeEl ||
            (typeof document !== 'undefined' && (activeEl === document.body || activeEl === document.documentElement));
        const shouldCycle = isCardFocused || (this._lastNavKey === navKey && atNeutralFocus);

        this._clearEditorNavFocus();
        let focusTarget = card;

        if (navKey === '1') {
            if (shouldCycle) {
                this.selectedOsc = (this.selectedOsc % 3) + 1;
                const tabBtn = this._findInCard(card, 'data-osc', this.selectedOsc);
                if (tabBtn && typeof tabBtn.onclick === 'function') {
                    tabBtn.onclick();
                } else if (typeof card.refresh === 'function') {
                    card.refresh();
                }
            }
        } else if (navKey === '3') {
            if (shouldCycle) {
                this.selectedEnv = (this.selectedEnv % 3) + 1;
                const tabBtn = this._findInCard(card, 'data-env', this.selectedEnv);
                if (tabBtn && typeof tabBtn.onclick === 'function') {
                    tabBtn.onclick();
                } else if (typeof card.refresh === 'function') {
                    card.refresh();
                }
            }
        } else if (navKey === '4') {
            if (shouldCycle) {
                this.selectedLfo = (this.selectedLfo % 3) + 1;
            }
            focusTarget = this._findInCard(card, 'data-lfo', this.selectedLfo) || card;
        } else if (navKey === '8') {
            if (shouldCycle) {
                this.selectedMatrixSlot = (this.selectedMatrixSlot % 12) + 1;
            }
            focusTarget = this._findInCard(card, 'data-slot', this.selectedMatrixSlot) || card;
        }

        this._lastNavKey = navKey;
        if (focusTarget.classList) focusTarget.classList.add('is-nav-focused');
        if (typeof focusTarget.focus === 'function') {
            try {
                focusTarget.focus({ preventScroll: true });
            } catch (_) {
                focusTarget.focus();
            }
        }
        if (typeof focusTarget.scrollIntoView === 'function') {
            focusTarget.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        }
        return true;
    }

    /**
     * Remove focus from buttons and select dropdowns after interaction so
     * QWERTY keyboard piano notes do not visually highlight or re-trigger them.
     */
    setupControlFocusCleanup() {
        if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') return;
        if (document._mm2FocusCleanupBound) return;
        document._mm2FocusCleanupBound = true;

        document.addEventListener('click', (e) => {
            const target = e.target;
            const btn = target && typeof target.closest === 'function'
                ? target.closest('button')
                : (target && target.tagName === 'BUTTON' ? target : null);
            if (btn && typeof btn.blur === 'function') {
                btn.blur();
            }
        }, true);

        document.addEventListener('pointerdown', (e) => {
            const target = e.target;
            const navCard = target && typeof target.closest === 'function'
                ? target.closest('[data-nav-key]')
                : null;
            this._clearEditorNavFocus();
            this._lastNavKey = navCard && typeof navCard.getAttribute === 'function'
                ? navCard.getAttribute('data-nav-key')
                : null;
        }, true);

        document.addEventListener('change', (e) => {
            const target = e.target;
            if (target && target.tagName === 'SELECT' && typeof target.blur === 'function') {
                target.blur();
            }
        }, true);
    }

    bindEvents() {
        this._bindMidiConnectionEvents();
        this._bindMidiDataEvents();

        // Librarian Listeners
        this.librarian.on('update', (data) => {
            this.renderLibrarianBank();
            if (data && data.type === 'save' && this.tabSync) {
                this.tabSync.broadcast('LIBRARIAN_CHANGED');
            }
        });
    }

    _handlePortChange() {
        this._refreshMidiUI();

        const hasBothPorts = !!(this.midi.inPort && this.midi.outPort);
        if (!hasBothPorts) {
            this._hasPromptedUnsupportedFirmware = false;
            this._hasAttemptedFwProbe = false;
        }
        if (hasBothPorts && !this._hadBothPortsConnected) {
            this._hadBothPortsConnected = true;
            this.resetAuditionLatch();
            const isMM2Pair = this.midi.isMM2Port(this.midi.inPort) && this.midi.isMM2Port(this.midi.outPort);
            if (!isMM2Pair && !this.isFollowerTab) {
                const isReconnect = this._hasDetectedMM2Once;
                this._hasDetectedMM2Once = true;
                this.promptReconnectSync({
                    isReconnect,
                    portName: this.midi.outPort.name || this.midi.inPort.name
                });
            }
        } else if (!hasBothPorts) {
            if (this._hadBothPortsConnected) {
                this.resetAuditionLatch();
            }
            this._hadBothPortsConnected = false;
        }
    }

    _handleConnectionLost({ port, type }) {
        this.resetAuditionLatch();
        const name = (port && port.name) ? port.name : 'MicroMonsta 2';
        // Cancel any pending fetch or timbral mode probe timeouts to prevent false fetch error warnings or crashes
        this._hasAttemptedFwProbe = false;
        this._resetPendingTransfers();
        if (this.syncStatus === 'fetching') {
            this.updateSyncStatus(this.midi.liveSync ? 'synced' : 'modified');
        } else if (this.syncStatus === 'synced' || this.syncStatus === 'streaming') {
            this.updateSyncStatus('failed');
        }

        this.showNotification(`MIDI Connection Lost: ${name} (${type}) disconnected. Reconnecting automatically when plugged back in...`, 'warning');
        this.updateConnectionStatus();
        this.updateSettingsPortLists();
        this._probeIfNeeded();
    }

    _handleConnectionRestored({ port, type }) {
        this.resetAuditionLatch();
        const name = (port && port.name) ? port.name : 'MicroMonsta 2';
        this.showNotification(`✓ MIDI Connection Restored: ${name} (${type})`, 'success');
        this._hasAttemptedFwProbe = false;
        if (this.syncStatus === 'failed' && this.midi.inPort && this.midi.outPort) {
            this.updateSyncStatus(this.midi.liveSync && this.isConnectionGood ? 'synced' : 'modified');
        }
        this.updateConnectionStatus();
        this.updateSettingsPortLists();
        // Retry probing across a few seconds so USB-powered MM2 hardware has time to boot
        this._probeIfNeeded(1200, { retries: 4 });
        if (this.midi.hardwareResponsive === true && this.midi.inPort && this.midi.outPort) {
            this._syncHardwareSystemChannel({ autoSyncChannel: true });
        }
    }

    _bindMidiConnectionEvents() {
        // MM2 Detection Listener
        this.midi.on('mm2-detected', ({ inPort }) => {
            // When an additional window opens, it acts as a follower.
            // Do not run a hardware fetch; sync from leader window instead.
            if (this.isFollowerTab) {
                this._hasDetectedMM2Once = true;
                this.updateConnectionStatus();
                this.tabSync.requestLeaderState();
                return;
            }
            const isReconnect = this._hasDetectedMM2Once;
            this._hasDetectedMM2Once = true;
            this._hadBothPortsConnected = true;
            this.promptReconnectSync({ isReconnect, portName: inPort && inPort.name });
        });

        // Firmware Detection Listener
        this.midi.on('firmware-detected', ({ detectedVersion, profile, semver }) => {
            this.updateFirmwareUI();
            if (!this.midi.detectedFirmwareProfile && !this.midi.detectedFirmwareVersion) {
                this._hasPromptedUnsupportedFirmware = false;
            } else if (this.isUnsupportedFirmware) {
                if (this.midi.liveSync) {
                    this._setLiveSyncState(false);
                }
                if (!this._hasPromptedUnsupportedFirmware && !this.isFollowerTab) {
                    this._hasPromptedUnsupportedFirmware = true;
                    this._promptUnsupportedFirmware(profile || (detectedVersion === 2 ? 'v2' : 'v3.0'));
                }
            } else if (semver && semver.label) {
                this.showNotification(`Firmware v${semver.label} detected.`, 'info');
            }
            if (this.tabSync && this.tabSync.isLeader && typeof this.tabSync.broadcast === 'function') {
                this.tabSync.broadcast('FIRMWARE_STATE_CHANGED', { profile, semver: semver || null });
            }
        });

        this.midi.on('wavetable-names-received', ({ names }) => {
            if (this.wavetableLibrary && Array.isArray(names)) {
                this.wavetableLibrary.setHardwareNames(names);
            }
        });

        if (this.wavetableLibrary) {
            const onWtChanged = () => {
                this.refreshOscWavetableLabels();
                if (this.currentView === 'wavetables' && this.wavetableUI) {
                    this.wavetableUI.render();
                }
                if (this.tabSync && typeof this.tabSync.broadcast === 'function') {
                    this.tabSync.broadcast('WAVETABLES_CHANGED', {
                        names: this.wavetableLibrary.hasHardwareNames ? this.wavetableLibrary.hardwareNames : null
                    });
                }
            };
            this.wavetableLibrary.on('update', onWtChanged);
            this.wavetableLibrary.on('names-changed', onWtChanged);
        }

        this.midi.on('port-change', () => this._handlePortChange());

        this.midi.on('hardware-responsiveness-changed', ({ responsive, previous, isRemote }) => {
            if (responsive !== previous) {
                this.resetAuditionLatch();
            }
            if (responsive === true && this.syncStatus === 'failed') {
                this.updateSyncStatus(this.midi.liveSync ? 'synced' : 'modified');
            } else if (responsive === false && (this.syncStatus === 'synced' || this.syncStatus === 'streaming' || this.syncStatus === 'fetching')) {
                this.updateSyncStatus('failed');
            }
            this.updateConnectionStatus();
            if (responsive === true && !isRemote && !this.midi._isProbing) {
                if (!this.midi.detectedFirmwareSemver) {
                    this.probeFirmwareAndWavetables();
                } else if (!this.isUnsupportedFirmware) {
                    this._syncHardwareSystemChannel({ autoSyncChannel: true });
                }
            }
            if (!isRemote && this.tabSync && this.tabSync.isLeader) {
                this.tabSync.broadcast('HARDWARE_STATUS', { responsive });
            }
        });

        this.midi.on('hardware-timeout', ({ outPort }) => {
            this.updateConnectionStatus();
            this.showNotification(`Hardware timeout: No response from MM2 on ${outPort ? outPort.name : 'selected port'}. Check router or MIDI cables.`, 'warning');
        });

        this.midi.on('probe-start', ({ timeoutMs }) => {
            if (this.tabSync && this.tabSync.isLeader) {
                this.tabSync.broadcast('HARDWARE_PROBE_START', { timeoutMs });
            }
        });

        this.midi.on('probe-end', ({ success }) => {
            if (this._pendingPortTest) {
                const { type, name } = this._pendingPortTest;
                this._pendingPortTest = null;
                if (success) {
                    this.showNotification(`MIDI ${type} "${name}" connected and verified.`, 'success');
                }
            }
            const force = !!this._manualProbePending;
            this._manualProbePending = false;
            if (success) {
                if (!this.midi.detectedFirmwareSemver) {
                    this.probeFirmwareAndWavetables({ force });
                } else if (!this.isUnsupportedFirmware) {
                    this._syncHardwareSystemChannel({ autoSyncChannel: true, force });
                }
            }
            if (this.tabSync && this.tabSync.isLeader) {
                this.tabSync.broadcast('HARDWARE_PROBE_END', { success });
            }
        });

        this.midi.on('base-channel-changed', (ch) => {
            this.updateConnectionStatus();
            if (this.tabSync && this.tabSync.isLeader && typeof this.tabSync.broadcast === 'function') {
                this.tabSync.broadcast('BASE_CHANNEL_CHANGED', {
                    baseChannel: ch,
                    hardwareBaseChannel: this.midi.hardwareBaseChannel
                });
            }
        });

        this.midi.on('system-info-received', ({ baseChannel, autoSynced }) => {
            this.updateConnectionStatus();
            this.updateHardwareSystemUI();
            if (autoSynced) {
                this.showNotification(`Synced MIDI Base Channel to MicroMonsta 2 (${this._formatMidiChannelLabel(baseChannel)}).`, 'info');
            }
        });

        this.midi.on('system-parameter-received', () => {
            this.updateConnectionStatus();
            this.updateHardwareSystemUI();
        });

        this.midi.on('state-change', () => this._refreshMidiUI());

        this.midi.on('permission-error', () => {
            this.updateConnectionStatus();
            this.updateMidiPermissionUI();
        });

        this.midi.on('connection-lost', (payload) => this._handleConnectionLost(payload));
        this.midi.on('connection-restored', (payload) => this._handleConnectionRestored(payload));

        this.midi.on('error', (err) => {
            this.showNotification(err, 'error');
            this.updateMidiPermissionUI();
        });
    }

    _handleProgramReceived({ program, slot, isProbe }) {
        console.log(`Captured program from MM2: "${program.name}" for slot ${slot}${isProbe ? ' (probe response)' : ''}`);

        // If this was a health check probe / periodic poll, do not overwrite editor or sync status
        if (isProbe) {
            return;
        }

        // In follower windows, do not process unprompted hardware dumps (e.g. from leader polls or leader fetches).
        // State is synchronized from the leader window via TabSync.
        if (this.isFollowerTab && this.syncStatus !== 'fetching' && !this._modeProbe) {
            return;
        }
        clearTimeout(this._fetchTimeout);
        this._fetchSeq = (this._fetchSeq || 0) + 1;

        let skipLoad = false;
        if (slot === 1) {
            // A Part B reply means the MM2 has two active layers (bitimbral); no reply means monotimbral
            if (this.synthTimbralMode === 'monotimbral') {
                this.setTimbralMode('bitimbral');
            }
            if (this._modeProbe) {
                clearTimeout(this._modeProbeTimeout);
                skipLoad = !this._modeProbe.loadPartB;
                this._modeProbe = null;
            }
            if (this.midi && (!this.midi._pendingDumpQueue || this.midi._pendingDumpQueue.length === 0)) {
                this.midi.lastFetchedSlot = 0;
            }
        }
        if (skipLoad) {
            // Mode probe only: leave the editor's Part B untouched
            return;
        }
        const partLabel = slot === 1 ? 'B' : 'A';
        this.resetAuditionLatch();
        this.replacePartWithRawData(slot, program.rawData, `Fetch Part ${partLabel} (${program.name})`, {
            sendToHardware: false,
            syncStatus: this.syncIdleStatus,
            source: 'hardware',
            setOriginalSnapshot: true
        });
        const loadedTimbre = this.getTimbre(slot);
        if (loadedTimbre && typeof loadedTimbre.setHardwareAddress === 'function') {
            loadedTimbre.setHardwareAddress(program.hardwareBank, program.hardwareProgram);
        }
        this._setOriginalSnapshot(slot);
        // When loading Editor or working in Editor, do not add patch to Librarian!
        // Only capture while the Librarian view is open; dumps go to the currently selected bank
        if (this.currentView === 'librarian') {
            this.librarian.handleIncomingProgram(program);
        }
        this.showNotification('Loaded MM2 hardware patch', 'success');
        if (this._enableLiveSyncOnFetch) {
            this._enableLiveSyncOnFetch = false;
            this._setLiveSyncState(true);
            this.showNotification('Live Sync ENABLED (Fetched MM2 hardware settings)', 'success');
        }

        // Part A was just read: probe Part B to find out whether the MM2 has one or two active layers
        if (slot === 0 && this._pendingProbe) {
            const probe = this._pendingProbe;
            const seq = this._fetchSeq;
            this._pendingProbe = null;
            setTimeout(() => {
                if (this._fetchSeq === seq && this.midi && this.midi.outPort) {
                    this.probeTimbralMode({ loadPartB: probe === 'load' });
                }
            }, 150);
        }
    }

    _bindMidiDataEvents() {
        this.midi.on('program-received', (payload) => this._handleProgramReceived(payload));

        // Real-Time Hardware Parameter Tweak Listener (from physical MM2 knobs via CC or NRPN)
        this.midi.on('parameter-received', ({ paramKey, value, slot }) => {
            this._applyIncomingParamToUI(paramKey, value, slot, {
                autoSwitchTab: true,
                updateSync: true
            });
        });

        // Unsolicited 0x19 panel state notifications (NRPN + SysEx feedback mode)
        this.midi.on('panel-state-received', (activeRam) => {
            this._handlePanelStateNotification(activeRam);
        });

        // Live COMBI common NRPN (1024..1034) and full 0x05 COMBI dump listeners
        this.midi.on('combi-parameter-received', ({ field, value }) => {
            if (!this.combiState || field === undefined) return;
            this.combiState[field] = value;
            this.updateCombiBarUI();
            if (field === 'combiMode') {
                this.updateTimbralModeUI();
            }
            if (this.tabSync && this.tabSync.isLeader) {
                this.tabSync.broadcast('COMBI_STATE_CHANGED', { combiState: { ...this.combiState } });
            }
        });

        this.midi.on('combi-received', (combiObj) => {
            if (!combiObj || this.isFollowerTab || this.isUnsupportedFirmware) return;
            this._applyCombiObject(combiObj);
            this.showNotification(`Loaded COMBI C${String(combiObj.combi || 0).padStart(2, '0')}`, 'success');
        });
    }

    _canUseV31SysEx() {
        return !!(
            this.midi &&
            this.midi.inPort &&
            this.midi.outPort &&
            this.midi.detectedFirmwareProfile === 'v3.1' &&
            this.midi.detectedFirmwareSemver &&
            !this.isUnsupportedFirmware &&
            typeof this.midi.queryActiveRamState === 'function'
        );
    }

    _modeNameFromSystemMode(systemMode) {
        if (systemMode === SYSTEM_MODE_COMBI) return 'combi';
        if (systemMode === SYSTEM_MODE_BITIMBRAL) return 'bitimbral';
        return 'monotimbral';
    }

    _applyActiveRamPart(slot, partInfo, labelPrefix = 'Hardware Update') {
        if (!partInfo || !partInfo.rawBytes) return null;
        const prog = new MM2Program(partInfo.rawBytes);
        prog.setHardwareAddress(partInfo.bank ?? 0, partInfo.program ?? 0);
        const partLabel = slot === 1 ? 'B' : 'A';
        this.replacePartWithRawData(slot, prog.rawData, `${labelPrefix} Part ${partLabel} (${prog.name})`, {
            sendToHardware: false,
            syncStatus: this.syncIdleStatus,
            source: 'hardware',
            setOriginalSnapshot: true
        });
        const timbre = this.getTimbre(slot);
        if (timbre && typeof timbre.setHardwareAddress === 'function') {
            timbre.setHardwareAddress(prog.hardwareBank, prog.hardwareProgram);
        }
        this._setOriginalSnapshot(slot);
        return prog;
    }

    _applyCombiObject(combiObj, { notify = false } = {}) {
        if (!combiObj) return;
        this.combiState = {
            ...(this.combiState || {}),
            combi: combiObj.combi ?? (this.combiState ? this.combiState.combi : 0),
            ...(combiObj.common || {})
        };
        if (this.midi && this.combiState.combiMode !== undefined) {
            this.midi.hardwareCombiMode = this.combiState.combiMode;
        }
        if (this.synthTimbralMode !== 'combi') {
            this.setTimbralMode('combi');
        } else {
            this.updateTimbralModeUI();
        }
        if (combiObj.partA) {
            this._applyActiveRamPart(0, combiObj.partA, 'COMBI');
        }
        if (combiObj.partB) {
            this._applyActiveRamPart(1, combiObj.partB, 'COMBI');
        }
        this.updateCombiBarUI();
        if (this.tabSync && this.tabSync.isLeader) {
            this.tabSync.broadcast('COMBI_STATE_CHANGED', { combiState: { ...this.combiState } });
        }
        if (notify) {
            this.showNotification(`Loaded COMBI C${String(this.combiState.combi || 0).padStart(2, '0')}`, 'success');
        }
    }

    _activeRamDiffersFromEditor(activeRam) {
        if (!activeRam || !activeRam.partA) return false;
        if (this.synthTimbralMode !== this._modeNameFromSystemMode(activeRam.systemMode)) return true;
        if (activeRam.systemMode === SYSTEM_MODE_COMBI && activeRam.combi) {
            if ((this.combiState?.combi ?? 0) !== activeRam.combi.combi) return true;
            for (const [k, v] of Object.entries(activeRam.combi.common || {})) {
                if (this.combiState?.[k] !== v) return true;
            }
        }
        if (!programsMatch(activeRam.partA.rawBytes, this.timbreA)) return true;
        const bankA = activeRam.partA.bank ?? 0;
        const progA = activeRam.partA.program ?? 0;
        if ((this.timbreA.hardwareBank ?? 0) !== bankA || (this.timbreA.hardwareProgram ?? 0) !== progA) return true;
        if (activeRam.systemMode !== SYSTEM_MODE_MONOTIMBRAL && activeRam.partB) {
            if (!programsMatch(activeRam.partB.rawBytes, this.timbreB)) return true;
            const bankB = activeRam.partB.bank ?? 0;
            const progB = activeRam.partB.program ?? 0;
            if ((this.timbreB.hardwareBank ?? 0) !== bankB || (this.timbreB.hardwareProgram ?? 0) !== progB) return true;
        }
        return false;
    }

    _handlePanelStateNotification(activeRam) {
        if (!activeRam || this.isFollowerTab || this.isUnsupportedFirmware) return;
        if (!activeRam.isNotification && this.syncStatus === 'fetching') return;
        if (!this._activeRamDiffersFromEditor(activeRam)) return;

        if (!activeRam.forceApply && !(this.midi && this.midi.liveSync)) {
            this.updateSyncStatus('modified');
            this.updateConnectionStatus();
            return;
        }

        const modeName = this._modeNameFromSystemMode(activeRam.systemMode);
        this.resetAuditionLatch();
        if (activeRam.systemMode === SYSTEM_MODE_COMBI && activeRam.combi) {
            this._applyCombiObject(activeRam.combi);
            this.updateConnectionStatus();
            this.showNotification(`Hardware updated: COMBI C${String(activeRam.combi.combi).padStart(2, '0')}`, 'info');
            return;
        }
        if (this.synthTimbralMode !== modeName) {
            this.setTimbralMode(modeName);
        }
        const loadedA = this._applyActiveRamPart(0, activeRam.partA, 'Hardware Panel');
        if (activeRam.systemMode !== SYSTEM_MODE_MONOTIMBRAL && activeRam.partB) {
            this._applyActiveRamPart(1, activeRam.partB, 'Hardware Panel');
        }
        this.updateConnectionStatus();
        if (loadedA) {
            this.showNotification(`Hardware updated: "${loadedA.name}"`, 'info');
        }
    }

    _formatMidiChannelLabel(ch) {
        const n = Number(ch) || 0;
        return n === 15 ? 'MPE (A: Ch 1, B: Ch 16)' : `Ch ${n + 1}`;
    }

    _syncHardwareSystemChannel({ autoSyncChannel = true, force = false } = {}) {
        if (
            (this.isFollowerTab && !force) ||
            !this.midi ||
            !this.midi.inPort ||
            !this.midi.outPort ||
            this.isUnsupportedFirmware ||
            typeof this.midi.querySystemSettings !== 'function'
        ) {
            return null;
        }
        const pending = this.midi._pendingQuery;
        const queued = Array.isArray(this.midi._queryQueue) &&
            this.midi._queryQueue.some(q => q.expectedReplyCmd === CMD_SYSTEM_DUMP);
        if ((pending && pending.expectedReplyCmd === CMD_SYSTEM_DUMP) || queued) {
            return null;
        }
        return this.midi.querySystemSettings(500, { autoSyncChannel });
    }

    updateConnectionStatus() {
        this.updateLiveSyncUI();
        this._updateSyncActionDialogState();
        if (!this.isConnectionGood && (this.syncStatus === 'synced' || this.syncStatus === 'streaming')) {
            this.updateSyncStatus(this.midi && this.midi.hardwareResponsive === false ? 'failed' : 'offline');
        }
        if (typeof document === 'undefined') return;
        this._updateFirmwareBadge();
        this.updateSettingsTelemetry();

        const dot = document.getElementById('midi-status-dot');
        const text = document.getElementById('midi-status-text');
        if (!dot || !text) return;

        if (this.midi.permissionError) {
            dot.className = 'status-dot disconnected';
            text.textContent = 'MIDI Blocked (Click to setup)';
            text.title = `Web MIDI Error: ${this.midi.permissionError}\nClick to grant permissions.`;
            return;
        }

        const inName = this.midi.inPort ? this.midi.inPort.name : 'None';
        const outName = this.midi.outPort ? this.midi.outPort.name : 'None';

        if (this.midi.inPort && this.midi.outPort) {
            const isVerified = this.midi.hardwareResponsive === true;

            if (this.midi.hardwareResponsive === false) {
                dot.className = 'status-dot disconnected unresponsive';
                text.textContent = `No Response`;
                text.title = `Port open (${outName}), but MicroMonsta 2 hardware is not responding to SysEx/MIDI.\nCheck power and MIDI connections.`;
            } else if (!isVerified) {
                dot.className = 'status-dot standby';
                text.textContent = `Standby`;
                text.title = `Port connected (${outName}), awaiting handshake or response from MicroMonsta 2 hardware.`;
            } else {
                dot.className = 'status-dot connected';
                text.textContent = `Connected`;
                text.title = `In: ${inName}\nOut: ${outName}`;
            }
        } else if (this.midi.inPort || this.midi.outPort) {
            dot.className = 'status-dot partial';
            text.textContent = `Partial: ${outName || inName}`;
        } else {
            dot.className = 'status-dot disconnected';
            text.textContent = 'Disconnected';
        }
    }

    updateMidiPermissionUI() {
        if (typeof document === 'undefined') return;
        const banner = document.getElementById('midi-permission-banner');
        if (banner) {
            if (!this.midi.isSupported) {
                banner.style.display = 'block';
                banner.className = 'midi-permission-banner';
                banner.innerHTML = '<strong>Web MIDI Not Supported:</strong> This browser does not support Web MIDI. Use Google Chrome, Microsoft Edge, or Opera.';
            } else if (this.midi.permissionError) {
                banner.style.display = 'block';
                banner.className = 'midi-permission-banner';
                banner.innerHTML = `<strong>Web MIDI Access Blocked:</strong> ${escapeHtml(this.midi.permissionError)}.<br>` +
                    'Your browser requires explicit user permission for Web MIDI and SysEx. ' +
                    'Click <strong>Scan MIDI</strong> below, or click the site settings icon in your browser\'s address bar and set <strong>MIDI devices</strong> to <strong>Allow</strong>.';
            } else if (!this.midi.midiAccess) {
                banner.style.display = 'block';
                banner.className = 'midi-permission-banner info';
                banner.innerHTML = '<strong>Web MIDI Pending:</strong> Click <strong>Scan MIDI</strong> to request MIDI access.';
            } else {
                // Web MIDI active
                banner.style.display = 'none';
            }
        }

        this.updateSettingsTelemetry();
    }

    /** Updates the recessed OLED telemetry strip and Scan button emphasis in Settings. */
    updateSettingsTelemetry() {
        if (typeof document === 'undefined') return;

        let dotClass = 'status-dot disconnected';
        let label = 'Disconnected';

        if (this.midi.permissionError) {
            dotClass = 'status-dot disconnected';
            label = 'Blocked';
        } else if (this.midi.inPort && this.midi.outPort) {
            if (this.midi.hardwareResponsive === false) {
                dotClass = 'status-dot disconnected unresponsive';
                label = 'No Response';
            } else if (this.midi.hardwareResponsive === true) {
                dotClass = 'status-dot connected';
                label = 'Connected';
            } else {
                dotClass = 'status-dot standby';
                label = 'Standby';
            }
        } else if (this.midi.inPort || this.midi.outPort) {
            dotClass = 'status-dot partial';
            label = 'Partial';
        }

        const linkDot = document.getElementById('settings-link-dot');
        if (linkDot) linkDot.className = dotClass;

        const linkState = document.getElementById('settings-link-state');
        if (linkState) linkState.textContent = label;

        const fwEl = document.getElementById('settings-fw-value');
        const fwUpdateLink = document.getElementById('settings-fw-update-link');
        const hasHardware = this.isConnectionGood;
        const isOutdated = this.isUnsupportedFirmware;
        if (fwEl) {
            if (!hasHardware) {
                fwEl.textContent = '—';
                if (fwEl.classList) {
                    fwEl.classList.toggle('settings-fw-v2', false);
                    fwEl.classList.toggle('settings-fw-unknown', true);
                }
            } else {
                const isV2 = this.midi && (this.midi.detectedFirmwareProfile === 'v2' || this.midi.detectedFirmwareVersion === 2);
                const semver = this.midi && this.midi.detectedFirmwareSemver;
                const fwLabel = isV2
                    ? 'FW v2.x'
                    : (this.midi && this.midi.detectedFirmwareProfile === 'v3.0'
                        ? 'FW v3.0'
                        : (semver && semver.label ? `FW v${semver.label}` : 'FW v3.1+'));
                fwEl.textContent = fwLabel;
                if (fwEl.classList) {
                    fwEl.classList.toggle('settings-fw-v2', isOutdated);
                    fwEl.classList.toggle('settings-fw-unknown', false);
                }
            }
        }
        if (fwUpdateLink && fwUpdateLink.classList) {
            fwUpdateLink.classList.toggle('settings-fw-update-hidden', !(hasHardware && isOutdated));
        }

        const baseCh = Number(this.midi.baseChannel) || 0;
        const chA = document.getElementById('settings-ch-a');
        if (chA) chA.textContent = baseCh === 15 ? 'A: Ch 1' : `A: Ch ${baseCh + 1}`;
        const chB = document.getElementById('settings-ch-b');
        if (chB) chB.textContent = baseCh === 15 ? 'B: Ch 16 (MPE)' : `B: Ch ${baseCh + 2}`;

        const fbEl = document.getElementById('settings-hw-feedback');
        const btnEnableFb = document.getElementById('btn-enable-hw-feedback');
        const hwFeedback = this.midi ? this.midi.hardwareMidiFeedback : null;
        const fbNames = ['Off', 'CC', 'NRPN', 'NRPN + SysEx'];
        const showFbValue = hasHardware && !isOutdated && hwFeedback !== null && hwFeedback !== undefined && fbNames[hwFeedback] !== undefined;
        if (fbEl) {
            fbEl.textContent = showFbValue ? fbNames[hwFeedback] : '—';
            if (fbEl.classList) {
                fbEl.classList.toggle('settings-fw-unknown', !showFbValue);
                fbEl.classList.toggle('settings-fw-v2', showFbValue && hwFeedback !== 3);
            }
        }
        if (btnEnableFb && btnEnableFb.classList) {
            const canPromptEnableFb = showFbValue && hwFeedback !== 3;
            btnEnableFb.classList.toggle('settings-fw-update-hidden', !canPromptEnableFb);
        }

        const hasBothPorts = !!(this.midi.inPort && this.midi.outPort);
        const needsScan = !this.midi.midiAccess || !!this.midi.permissionError || !hasBothPorts;
        const needsProbe = !needsScan && !this.isConnectionGood;

        const btnReconnect = document.getElementById('btn-reconnect-midi');
        if (btnReconnect && btnReconnect.classList) {
            btnReconnect.classList.toggle('btn-primary', needsScan);
        }
        const btnProbe = document.getElementById('btn-probe-hardware');
        if (btnProbe && btnProbe.classList) {
            btnProbe.classList.toggle('btn-primary', needsProbe);
        }
        this.updateHardwareSystemUI();
    }

    switchView(viewName) {
        if (this.currentView === 'wavetables' && viewName !== 'wavetables' && this.wavetableUI) {
            this.wavetableUI.stopAudition();
        }
        this._closeHistoryMenu();
        this.currentView = viewName;
        if (this.auditionKeyboard && typeof this.auditionKeyboard.setQwertyEnabled === 'function') {
            this.auditionKeyboard.setQwertyEnabled(viewName !== 'wavetables' && !this._shortcutsDialogOpen);
        }
        if (typeof document === 'undefined') return;
        document.querySelectorAll('.tab-content').forEach(el => el.classList.remove('active'));
        document.querySelectorAll('.nav-tab').forEach(el => el.classList.remove('active'));

        const targetView = document.getElementById(`view-${viewName}`);
        const targetTab = document.getElementById(`tab-${viewName}`);
        if (targetView) targetView.classList.add('active');
        if (targetTab) targetTab.classList.add('active');

        if (viewName === 'librarian') {
            this.renderLibrarianBank();
        } else if (viewName === 'wavetables' && this.wavetableUI) {
            this.wavetableUI.render();
        }
        this.updateUndoRedoUI();
    }

    refreshOscWavetableLabels() {
        if (typeof document === 'undefined' || !this.wavetableLibrary) return;
        const labels = this.wavetableLibrary.getOscAlgoLabels();
        for (const oscKey of ['OSC2_ALGO', 'OSC3_ALGO']) {
            const ctrl = this._paramControlMap && this._paramControlMap.get(oscKey);
            if (ctrl && typeof ctrl.updateOptionLabels === 'function') {
                ctrl.updateOptionLabels(labels);
            }
        }
        document.querySelectorAll('.osc-visualizer').forEach(v => {
            if (v && v.refresh) v.refresh();
        });
    }

    async probeFirmwareAndWavetables({ force = false } = {}) {
        if (!this.midi || !this.midi.inPort || !this.midi.outPort || (this.isFollowerTab && !force)) return null;
        if (this.midi.detectedFirmwareSemver || this._fwProbeInFlight || this._hasAttemptedFwProbe) return this.midi.detectedFirmwareSemver || null;
        this._fwProbeInFlight = true;
        try {
            let semver = await this.midi.queryFirmwareId(1000);
            if (!semver && this.midi.inPort && this.midi.outPort && (!this.isFollowerTab || force)) {
                semver = await this.midi.queryFirmwareId(1000);
            }
            if (semver) {
                this._hasAttemptedFwProbe = true;
                if (!this.isUnsupportedFirmware) {
                    await this._syncHardwareSystemChannel({ autoSyncChannel: true, force });
                    await this.midi.queryWavetableNames(1500);
                }
            }
            return semver;
        } finally {
            this._fwProbeInFlight = false;
        }
    }

    applyRemoteWavetablesChange(data) {
        if (!this.wavetableLibrary) return;
        if (data && Array.isArray(data.names)) {
            this.wavetableLibrary.setHardwareNames(data.names);
        } else {
            this.refreshOscWavetableLabels();
            if (this.currentView === 'wavetables' && this.wavetableUI) {
                this.wavetableUI.render();
            }
        }
    }

    applyRemoteFirmwareState(data) {
        if (!data || !this.midi) return;
        if (data.profile) {
            this.midi.setDetectedFirmware(data.profile, null, data.semver || null);
        }
    }

    setTimbralMode(mode) {
        const validModes = ['monotimbral', 'bitimbral', 'combi'];
        if (!validModes.includes(mode)) return;
        this.synthTimbralMode = mode;
        this._writeStorage('mm2_timbral_mode', mode);
        if (mode === 'monotimbral' && this.activeSlot !== 0) {
            this.selectPart(0);
        }
        this.updateTimbralModeUI();
        if (this.auditionKeyboard && typeof this.auditionKeyboard.enforceVoiceLimit === 'function') {
            this.auditionKeyboard.enforceVoiceLimit();
        }
        if (this.tabSync) {
            this.tabSync.broadcast('TIMBRAL_MODE_CHANGED', { mode });
        }
    }

    updateTimbralModeUI() {
        if (typeof document === 'undefined') return;
        const isMono = this.synthTimbralMode === 'monotimbral';
        const btnPartA = document.getElementById('btn-part-a');
        const btnPartB = document.getElementById('btn-part-b');
        const btnCopyOther = document.getElementById('btn-prog-copy-other');

        if (btnPartA) {
            btnPartA.textContent = 'Part A';
        }

        if (btnPartB) {
            btnPartB.style.display = isMono ? 'none' : 'inline-block';
            btnPartB.textContent = 'Part B';
        }
        this.updatePartDirtyUI();

        if (btnCopyOther) {
            // When in monotimbral mode, Copy A/B settings should be hidden!
            btnCopyOther.style.display = isMono ? 'none' : 'inline-flex';
            this.updateCopyPartButtonUI();
        }

        if (this.librarianUI && typeof this.librarianUI.updateTimbralModeUI === 'function') {
            this.librarianUI.updateTimbralModeUI();
        }
        this.updateCombiBarUI();
    }

    buildCombiContextBar() {
        if (typeof document === 'undefined' || typeof COMBI_PARAMETERS === 'undefined') return;
        const bar = document.getElementById('combi-context-bar');
        if (!bar) return;
        bar.innerHTML = '';

        const badge = document.createElement('span');
        badge.id = 'combi-slot-badge';
        badge.className = 'combi-slot-badge';
        badge.textContent = `C${String(this.combiState.combi || 0).padStart(2, '0')}`;
        bar.appendChild(badge);

        const noteNames = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
        const formatNote = (n) => `${noteNames[n % 12]}${Math.floor(n / 12) - 1}`;

        for (const def of COMBI_PARAMETERS) {
            const wrap = document.createElement('label');
            wrap.className = 'combi-field';
            const lbl = document.createElement('span');
            lbl.textContent = def.label;
            wrap.appendChild(lbl);

            let input;
            if (def.values || def.field === 'splitNote') {
                input = document.createElement('select');
                input.className = 'control-select';
                if (def.values) {
                    def.values.forEach((optLabel, idx) => {
                        const opt = document.createElement('option');
                        opt.value = String(idx);
                        opt.textContent = optLabel;
                        input.appendChild(opt);
                    });
                } else {
                    for (let n = def.min; n <= def.max; n++) {
                        const opt = document.createElement('option');
                        opt.value = String(n);
                        opt.textContent = formatNote(n);
                        input.appendChild(opt);
                    }
                }
            } else {
                input = document.createElement('input');
                input.type = 'number';
                const off = def.offset || 0;
                input.min = String(def.min + off);
                input.max = String(def.max + off);
            }
            input.id = `combi-ctrl-${def.field}`;
            input.setAttribute('data-combi-field', def.field);
            input.onchange = () => {
                const parsed = parseInt(input.value, 10);
                if (isNaN(parsed)) return;
                const off = (!def.values && def.field !== 'splitNote') ? (def.offset || 0) : 0;
                const rawVal = Math.max(def.min, Math.min(def.max, parsed - off));
                this.combiState[def.field] = rawVal;
                if (def.field === 'combiMode') {
                    this.updateTimbralModeUI();
                }
                if (this.midi) {
                    this.midi.sendCombiParameter(def.key, rawVal);
                }
                if (this.tabSync && this.tabSync.isLeader) {
                    this.tabSync.broadcast('COMBI_STATE_CHANGED', { combiState: { ...this.combiState } });
                }
                this.updateCombiBarUI();
            };
            wrap.appendChild(input);
            bar.appendChild(wrap);
        }

        const actions = document.createElement('div');
        actions.className = 'combi-actions';
        const btnFetchCombi = document.createElement('button');
        btnFetchCombi.id = 'btn-combi-fetch';
        btnFetchCombi.className = 'btn btn-sm btn-fetch';
        btnFetchCombi.textContent = 'Fetch Combi';
        btnFetchCombi.onclick = async () => {
            if (!this.midi || !this.midi.outPort) return;
            const res = await this.midi.queryCombiState(1500);
            if (res) {
                this._applyCombiObject(res, { notify: true });
            } else {
                this.showNotification('Failed to fetch COMBI from hardware.', 'warning');
            }
        };
        const btnPushCombi = document.createElement('button');
        btnPushCombi.id = 'btn-combi-push';
        btnPushCombi.className = 'btn btn-sm btn-push';
        btnPushCombi.textContent = 'Push Combi';
        btnPushCombi.onclick = () => this.pushAllPartsToHardware();
        actions.appendChild(btnFetchCombi);
        actions.appendChild(btnPushCombi);
        bar.appendChild(actions);

        this.updateCombiBarUI();
    }

    updateCombiBarUI() {
        if (typeof document === 'undefined') return;
        const bar = document.getElementById('combi-context-bar');
        if (!bar) return;
        const isCombi = this.synthTimbralMode === 'combi';
        if (bar.style) {
            bar.style.display = isCombi ? 'flex' : 'none';
        }
        if (!isCombi) return;

        const badge = bar.querySelector ? bar.querySelector('#combi-slot-badge') : document.getElementById('combi-slot-badge');
        if (badge) {
            badge.textContent = `C${String(this.combiState.combi || 0).padStart(2, '0')}`;
        }
        if (typeof COMBI_PARAMETERS !== 'undefined') {
            for (const def of COMBI_PARAMETERS) {
                const el = (bar.querySelector && bar.querySelector(`#combi-ctrl-${def.field}`)) ||
                    document.getElementById(`combi-ctrl-${def.field}`);
                if (!el) continue;
                const raw = this.combiState[def.field] ?? def.defaultVal;
                const off = (!def.values && def.field !== 'splitNote') ? (def.offset || 0) : 0;
                el.value = String(raw + off);
            }
        }
    }

    updateCopyPartButtonUI() {
        if (typeof document === 'undefined') return;
        const btnCopyOther = document.getElementById('btn-prog-copy-other');
        if (!btnCopyOther) return;
        const isPartA = this.activeSlot === 0;
        btnCopyOther.textContent = isPartA ? 'Copy A → B' : 'Copy B → A';
        btnCopyOther.title = isPartA ? 'Copy Part A settings to Part B' : 'Copy Part B settings to Part A';
    }

    selectPart(slot) {
        if (this.synthTimbralMode === 'monotimbral' && slot !== 0) {
            this.showNotification('MM2 is in Monotimbral Mode. Switch to Bitimbral or Combi mode on MM2 hardware to edit Part B.', 'info');
            return;
        }
        if (slot !== this.activeSlot) {
            this.resetSoloMute({ restore: true });
            this.resetMatrixBypass({ restore: true });
        }
        this.activeSlot = slot;
        this.midi.activeSlot = slot;
        if (this.auditionKeyboard && typeof this.auditionKeyboard.setActivePart === 'function') {
            this.auditionKeyboard.setActivePart(slot);
        }
        if (typeof document !== 'undefined') {
            if (document.body && document.body.classList) {
                document.body.classList.toggle('part-b-active', slot === 1);
            }
            document.querySelectorAll('.part-btn').forEach(btn => {
                btn.classList.toggle('active', parseInt(btn.dataset.slot, 10) === slot);
            });
        }
        this.refreshEditorControls();
        this.updateCopyPartButtonUI();
        this.updateTimbralModeUI();
    }

    get undoStack() { return this.historyManager.undoStack; }
    set undoStack(val) { this.historyManager.undoStack = val; }
    get redoStack() { return this.historyManager.redoStack; }
    set redoStack(val) { this.historyManager.redoStack = val; }
    get maxHistory() { return this.historyManager.maxHistory; }
    set maxHistory(val) { this.historyManager.maxHistory = val; }
    get wtUndoStack() { return this.historyManager.wtUndoStack; }
    set wtUndoStack(val) { this.historyManager.wtUndoStack = val; }
    get wtRedoStack() { return this.historyManager.wtRedoStack; }
    set wtRedoStack(val) { this.historyManager.wtRedoStack = val; }
    get maxWtHistory() { return this.historyManager.maxWtHistory; }
    set maxWtHistory(val) { this.historyManager.maxWtHistory = val; }
    get _activeUndoGroup() { return this.historyManager._activeUndoGroup; }
    set _activeUndoGroup(val) { this.historyManager._activeUndoGroup = val; }
    get originalSnapshotA() { return this.historyManager.originalSnapshotA; }
    set originalSnapshotA(val) { this.historyManager.originalSnapshotA = val; }
    get originalSnapshotB() { return this.historyManager.originalSnapshotB; }
    set originalSnapshotB(val) { this.historyManager.originalSnapshotB = val; }
    get isComparing() { return this.historyManager.isComparing; }
    set isComparing(val) { this.historyManager.isComparing = val; }
    get compareSavedProgram() { return this.historyManager.compareSavedProgram; }
    set compareSavedProgram(val) { this.historyManager.compareSavedProgram = val; }
    get _historyMenuEl() { return this.historyManager._historyMenuEl; }
    set _historyMenuEl(val) { this.historyManager._historyMenuEl = val; }
    get _historyMenuCleanup() { return this.historyManager._historyMenuCleanup; }
    set _historyMenuCleanup(val) { this.historyManager._historyMenuCleanup = val; }

    setUndoLevels(levels) { return this.historyManager.setUndoLevels(levels); }
    setWtUndoLevels(levels) { return this.historyManager.setWtUndoLevels(levels); }
    beginUndoGroup(label = '') { return this.historyManager.beginUndoGroup(label); }
    endUndoGroup() { return this.historyManager.endUndoGroup(); }

    onParameterChanged(key, val, meta = {}) {
        if (this.isComparing) {
            this.toggleCompare(false);
        }

        const isLegacyBool = typeof meta === 'boolean';
        const isInterim = !isLegacyBool && !!meta.isInterim;
        const isFinal = isLegacyBool ? meta : (meta.isFinal ?? !isInterim);
        const prevVal = (!isLegacyBool && meta.prevVal !== undefined)
            ? meta.prevVal
            : this.activeTimbre.getValue(key);

        if (isFinal && prevVal !== val) {
            this.recordUndo(key, prevVal, val, meta.label);
        }
        this.activeTimbre.setValue(key, val);
        this._updateSavedMixerLevel(key, val);
        const mtxAmtMatch = /^MTX(\d+)_AMT$/.exec(key);
        if (mtxAmtMatch) {
            delete this.mtxBypassSavedAmounts[Number(mtxAmtMatch[1])];
        }
        if (key === 'ARP_OFF_ON' || (key === 'ARP_LATCH' && !val) || key === 'VCE_UNISON' || key === 'VCE_MODE') {
            this.resetAuditionLatch(this.activeSlot);
        }
        if ((key === 'KBD_KEY' || key === 'KBD_SCALE') &&
            this.auditionKeyboard && typeof this.auditionKeyboard.updateKeymapLabels === 'function') {
            this.auditionKeyboard.updateKeymapLabels();
        }
        this.refreshVisualizerFor(key);
        if (this.tabSync) {
            this.tabSync.broadcast('PARAM_CHANGE', {
                key,
                val,
                slot: this.activeSlot
            });
        }

        if (this.midi.liveSync) {
            this.midi.sendParameter(key, val);
            this.updateSyncStatus('streaming');
            clearTimeout(this._syncStreamTimeout);
            this._syncStreamTimeout = setTimeout(() => {
                this.updateSyncStatus(this.syncIdleStatus);
            }, 500);
        } else {
            this.updateSyncStatus('modified');
        }
    }

    refreshVisualizerFor(key) {
        if (typeof document === 'undefined') return;
        if (key === 'ARP_PTN_LENGTH') {
            const seq = document.getElementById('arp-seq-wrapper');
            if (seq && seq.refresh) seq.refresh();
            return;
        }
        let sel = null;
        if (/^ENV\d_/.test(key)) sel = `.adsr-visualizer[data-env="${key.charAt(3)}"]`;
        else if (key.startsWith('FILTER_') || key === 'DRIVE_VOICE') sel = '.filter-visualizer';
        else if (/^LFO\d_/.test(key)) sel = `.lfo-visualizer[data-lfo="${key.charAt(3)}"]`;
        else if (/^OSC\d_(?:ALGO|SHAPE)$/.test(key)) sel = `.osc-visualizer[data-osc-viz="${key.charAt(3)}"]`;
        if (!sel) return;
        const viz = document.querySelector(sel);
        if (viz && viz.refresh) viz.refresh();
    }

    recordUndo(key, prevVal, newVal, label = '') { return this.historyManager.recordUndo(key, prevVal, newVal, label); }

    _autoSwitchTabFor(key) {
        if (!key) return;
        const oscMatch = key.match(/^OSC(\d)_/);
        if (oscMatch) {
            const oscNum = parseInt(oscMatch[1], 10);
            if (oscNum >= 1 && oscNum <= 3 && this.selectedOsc !== oscNum) {
                this.selectedOsc = oscNum;
            }
        }
        const envMatch = key.match(/^ENV(\d)_/);
        if (envMatch) {
            const envNum = parseInt(envMatch[1], 10);
            if (envNum >= 1 && envNum <= 3 && this.selectedEnv !== envNum) {
                this.selectedEnv = envNum;
            }
        }
    }

    undo() { return this.historyManager.undo(); }
    redo() { return this.historyManager.redo(); }
    undoWavetable() { return this.historyManager.undoWavetable(); }
    redoWavetable() { return this.historyManager.redoWavetable(); }
    _getHistoryActionLabel(action) { return this.historyManager._getHistoryActionLabel(action); }
    _applyHistoryStep(isRedo) { return this.historyManager._applyHistoryStep(isRedo); }
    _recordBankUndo(bankIndex, prevPrograms, newPrograms, label) { return this.historyManager._recordBankUndo(bankIndex, prevPrograms, newPrograms, label); }
    _applyBankSnapshot(bankIndex, programsRaw, toastMsg) { return this.historyManager._applyBankSnapshot(bankIndex, programsRaw, toastMsg); }
    _bindClickAndHold(btn, opts) { return this.historyManager._bindClickAndHold(btn, opts); }
    _closeHistoryMenu() { return this.historyManager._closeHistoryMenu(); }
    _showHistoryMenu(isRedo, anchorBtn) { return this.historyManager._showHistoryMenu(isRedo, anchorBtn); }
    updateUndoRedoUI() { return this.historyManager.updateUndoRedoUI(); }
    _applyPartSnapshot(slot, rawData, source, notificationText) { return this.historyManager._applyPartSnapshot(slot, rawData, source, notificationText); }
    replacePartWithRawData(targetSlot, rawData, label = 'Replace Part', options = {}) { return this.historyManager.replacePartWithRawData(targetSlot, rawData, label, options); }

    get memories() { return this.memoryManager.memories; }
    set memories(val) { this.memoryManager.memories = val; }
    get _activeMemoryDrag() { return this.memoryManager._activeMemoryDrag; }
    set _activeMemoryDrag(val) { this.memoryManager._activeMemoryDrag = val; }
    get elementMemories() { return this.memoryManager.elementMemories; }
    set elementMemories(val) { this.memoryManager.elementMemories = val; }

    loadMemories() { return this.memoryManager.loadMemories(); }
    saveMemories() { return this.memoryManager.saveMemories(); }
    updateMemoryUI() { return this.memoryManager.updateMemoryUI(); }
    clearMemories() { return this.memoryManager.clearMemories(); }
    confirmClearMemories() { return this.memoryManager.confirmClearMemories(); }
    clearMemory(memIdx) { return this.memoryManager.clearMemory(memIdx); }
    confirmClearMemory(memIdx) { return this.memoryManager.confirmClearMemory(memIdx); }
    loadMemoryToActivePart(memIdx) { return this.memoryManager.loadMemoryToActivePart(memIdx); }
    confirmStorePartInMemory(srcSlot, memIdx) { return this.memoryManager.confirmStorePartInMemory(srcSlot, memIdx); }
    storePartInMemory(srcSlot, memIdx) { return this.memoryManager.storePartInMemory(srcSlot, memIdx); }
    confirmCopyMemory(srcIdx, dstIdx) { return this.memoryManager.confirmCopyMemory(srcIdx, dstIdx); }
    copyMemory(srcIdx, dstIdx) { return this.memoryManager.copyMemory(srcIdx, dstIdx); }
    addMemoryToCurrentBank(memIdx) { return this.memoryManager.addMemoryToCurrentBank(memIdx); }

    loadElementMemories() { return this.memoryManager.loadElementMemories(); }
    saveElementMemories() { return this.memoryManager.saveElementMemories(); }
    storeElementMemory(type, slotIdx, targetIndex = 1, opts = {}) { return this.memoryManager.storeElementMemory(type, slotIdx, targetIndex, opts); }
    confirmStoreElementMemory(type, slotIdx, targetIndex = 1, opts = {}) { return this.memoryManager.confirmStoreElementMemory(type, slotIdx, targetIndex, opts); }
    renameElementMemory(type, slotIdx, name) { return this.memoryManager.renameElementMemory(type, slotIdx, name); }
    clearElementMemory(type, slotIdx) { return this.memoryManager.clearElementMemory(type, slotIdx); }
    confirmClearElementMemory(type, slotIdx) { return this.memoryManager.confirmClearElementMemory(type, slotIdx); }
    confirmLoadElementMemory(type, slotIdx, targetIndex = 1) { return this.memoryManager.confirmLoadElementMemory(type, slotIdx, targetIndex); }
    loadElementMemory(type, slotIdx, targetIndex = 1) { return this.memoryManager.loadElementMemory(type, slotIdx, targetIndex); }
    updateElementMemoryIndicators(root = null) { return this.memoryManager.updateElementMemoryIndicators(root); }
    openElementMemoryDialog(type, targetIndex = 1) { return this.memoryManager.openElementMemoryDialog(type, targetIndex); }
    closeElementMemoryDialog() { return this.memoryManager.closeElementMemoryDialog(); }
    exportMemoriesBackup() { return this.memoryManager.exportMemoriesBackup(); }
    downloadMemoriesBackup() { return this.memoryManager.downloadMemoriesBackup(); }
    parseMemoriesBackup(jsonText) { return this.memoryManager.parseMemoriesBackup(jsonText); }
    applyMemoriesBackup(parsed) { return this.memoryManager.applyMemoriesBackup(parsed); }
    importMemoriesBackupFile(file) { return this.memoryManager.importMemoriesBackupFile(file); }
    resetAllMemories() { return this.memoryManager.resetAllMemories(); }
    confirmResetAllMemories() { return this.memoryManager.confirmResetAllMemories(); }

    _setDropTip(el, text) {
        if (typeof setAppDropTip === 'function') {
            setAppDropTip(el, text);
            return;
        }
        if (el && typeof el.setAttribute === 'function') {
            el.setAttribute('data-drop-tip', text);
        }
    }

    _clearDropTip(el) {
        if (typeof clearAppDropTip === 'function') {
            clearAppDropTip(el);
            return;
        }
        if (el && typeof el.removeAttribute === 'function') {
            el.removeAttribute('data-drop-tip');
        }
    }

    _clearMemoryDragHover() {
        if (typeof document === 'undefined' || !document.querySelectorAll) return;
        document.querySelectorAll('.memory-btn.slot-drop-hover, #btn-mem-clear.slot-drop-hover, .part-btn.slot-drop-hover, .app-main.slot-drop-hover, #editor-grid.slot-drop-hover, .prog-row.slot-drop-hover, .bank-tab.slot-drop-hover, #btn-add-bank.slot-drop-hover').forEach(el => {
            el.classList.remove('slot-drop-hover');
            this._clearDropTip(el);
        });
        document.querySelectorAll('.bank-tab.bank-insert-before, .bank-tab.bank-insert-after, .prog-row.prog-insert-before, .prog-row.prog-insert-after').forEach(el => {
            el.classList.remove('bank-insert-before', 'bank-insert-after', 'prog-insert-before', 'prog-insert-after');
        });
    }

    _parseDragPayload(e, fallback = this._activeMemoryDrag) {
        try {
            const raw = e && e.dataTransfer && e.dataTransfer.getData ? e.dataTransfer.getData('text/plain') : '';
            if (raw) return JSON.parse(raw);
        } catch (err) { }
        return fallback;
    }

    _bindDragTarget(el, { hoverClass = 'slot-drop-hover', onDragOver, onDragLeave, onDrop, stopLeavePropagation = false } = {}) {
        if (!el) return;
        if (onDragOver) {
            el.addEventListener('dragover', onDragOver);
        }
        el.addEventListener('dragleave', (e) => {
            if (stopLeavePropagation) e.stopPropagation();
            if (e.relatedTarget && typeof el.contains === 'function' && el.contains(e.relatedTarget)) {
                return;
            }
            if (hoverClass) el.classList.remove(hoverClass);
            this._clearDropTip(el);
            if (onDragLeave) onDragLeave(e);
        });
        if (onDrop) {
            el.addEventListener('drop', (e) => {
                if (hoverClass) el.classList.remove(hoverClass);
                this._clearDropTip(el);
                onDrop(e);
            });
        }
    }

    wireMemoryAndPartDragDrop(els = {}) {
        if (typeof document === 'undefined' && !els.memButtons) return;

        const memButtons = els.memButtons || [0, 1, 2, 3].map(i => document.getElementById(`btn-mem-${i}`)).filter(Boolean);
        const partButtons = els.partButtons || [
            document.getElementById('btn-part-a'),
            document.getElementById('btn-part-b')
        ].filter(Boolean);
        const appMain = els.appMain !== undefined ? els.appMain : document.querySelector('.app-main');
        const editorGrid = els.editorGrid !== undefined ? els.editorGrid : document.getElementById('editor-grid');
        const clearBtn = els.clearButton !== undefined ? els.clearButton : document.getElementById('btn-mem-clear');

        const clearHover = () => {
            this._clearMemoryDragHover();
            [...memButtons, ...partButtons, clearBtn, appMain, editorGrid].filter(Boolean).forEach(el => {
                el.classList.remove('slot-drop-hover');
                this._clearDropTip(el);
            });
        };

        if (clearBtn) {
            this.memoryManager.wirePatchMemoryClearButton(clearBtn, clearHover);
        }

        this._wireMemoryButtons(memButtons, clearHover);
        this._wirePartButtons(partButtons, clearHover);
        if (editorGrid) this._wireEditorGridDrop(editorGrid, clearHover);
        if (appMain) this._wireAppMainDrop(appMain, clearHover);
    }

    _wireMemoryButtons(memButtons, clearHover) {
        this.memoryManager.wireMemoryButtons(memButtons, clearHover);
    }

    _wirePartButtons(partButtons, clearHover) {
        partButtons.forEach((btn, idx) => {
            const slot = btn.dataset && btn.dataset.slot !== undefined ? parseInt(btn.dataset.slot, 10) : idx;
            btn.setAttribute('draggable', 'true');

            btn.addEventListener('dragstart', (e) => {
                const payload = { kind: 'part', slot };
                this._activeMemoryDrag = payload;
                if (e.dataTransfer) {
                    e.dataTransfer.effectAllowed = 'copy';
                    e.dataTransfer.setData('text/plain', JSON.stringify(payload));
                }
                btn.classList.add('is-dragging');
            });

            btn.addEventListener('dragend', () => {
                this._activeMemoryDrag = null;
                btn.classList.remove('is-dragging');
                clearHover();
            });

            this._bindDragTarget(btn, {
                stopLeavePropagation: true,
                onDragOver: (e) => {
                    const active = this._activeMemoryDrag;
                    if (!active || active.kind !== 'part' || active.slot === slot || this.synthTimbralMode === 'monotimbral') {
                        return;
                    }
                    e.preventDefault();
                    e.stopPropagation();
                    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
                    btn.classList.add('slot-drop-hover');
                    const srcLabel = active.slot === 0 ? 'A' : 'B';
                    const dstLabel = slot === 0 ? 'A' : 'B';
                    this._setDropTip(btn, `Drop to copy Part ${srcLabel} to Part ${dstLabel}`);
                },
                onDrop: (e) => {
                    const data = this._parseDragPayload(e);
                    if (!data || data.kind !== 'part' || data.slot === slot || this.synthTimbralMode === 'monotimbral') {
                        return;
                    }
                    e.preventDefault();
                    e.stopPropagation();
                    const srcTimbre = this.getTimbre(data.slot);
                    const srcLabel = data.slot === 0 ? 'A' : 'B';
                    const dstLabel = slot === 0 ? 'A' : 'B';
                    this.replacePartWithRawData(slot, srcTimbre.rawData, `Copy Part ${srcLabel} → Part ${dstLabel}`);
                    this.showNotification(`Copied Part ${srcLabel} ("${srcTimbre.name}") to Part ${dstLabel}`, 'success');
                    this._activeMemoryDrag = null;
                    clearHover();
                }
            });
        });
    }

    _wireEditorGridDrop(editorGrid, clearHover) {
        this._bindDragTarget(editorGrid, {
            onDragOver: (e) => {
                const active = this._activeMemoryDrag;
                if (!active || active.kind !== 'part' || this.synthTimbralMode === 'monotimbral' || this.activeSlot === active.slot) {
                    return;
                }
                e.preventDefault();
                e.stopPropagation();
                if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
                editorGrid.classList.add('slot-drop-hover');
                const srcLabel = active.slot === 0 ? 'A' : 'B';
                const dstLabel = this.activeSlot === 0 ? 'A' : 'B';
                this._setDropTip(editorGrid, `Drop to copy Part ${srcLabel} to Part ${dstLabel}`);
            },
            onDrop: (e) => {
                const data = this._parseDragPayload(e);
                if (!data || data.kind !== 'part' || this.synthTimbralMode === 'monotimbral' || this.activeSlot === data.slot) {
                    return;
                }
                e.preventDefault();
                e.stopPropagation();
                const srcTimbre = this.getTimbre(data.slot);
                const srcLabel = data.slot === 0 ? 'A' : 'B';
                const dstLabel = this.activeSlot === 0 ? 'A' : 'B';
                this.replacePartWithRawData(this.activeSlot, srcTimbre.rawData, `Copy Part ${srcLabel} → Part ${dstLabel}`);
                this.showNotification(`Copied Part ${srcLabel} ("${srcTimbre.name}") to Part ${dstLabel}`, 'success');
                this._activeMemoryDrag = null;
                clearHover();
            }
        });
    }

    get activeCategoryFilter() { return this.librarianUI.activeCategoryFilter; }
    set activeCategoryFilter(val) { this.librarianUI.activeCategoryFilter = val; }
    get searchQuery() { return this.librarianUI.searchQuery; }
    set searchQuery(val) { this.librarianUI.searchQuery = val; }
    get _activeLibrarianDrag() { return this.librarianUI._activeLibrarianDrag; }
    set _activeLibrarianDrag(val) { this.librarianUI._activeLibrarianDrag = val; }
    get selectedProgIndices() { return this.librarianUI.selectedProgIndices; }
    set selectedProgIndices(val) { this.librarianUI.selectedProgIndices = val; }
    get _lastSelectedProgIndex() { return this.librarianUI._lastSelectedProgIndex; }
    set _lastSelectedProgIndex(val) { this.librarianUI._lastSelectedProgIndex = val; }

    _moveBankPrograms(bank, indices, targetIdx, mode = 'insert') {
        return this.librarianUI._moveBankPrograms(bank, indices, targetIdx, mode);
    }

    _wireAppMainDrop(appMain, clearHover) {
        const isBelowProgList = (e) => {
            if (typeof document === 'undefined' || !e || typeof e.clientY !== 'number') return true;
            const progListEl = document.getElementById('librarian-prog-list');
            if (!progListEl || typeof progListEl.getBoundingClientRect !== 'function') return true;
            const rect = progListEl.getBoundingClientRect();
            return !rect || e.clientY >= rect.bottom;
        };

        this._bindDragTarget(appMain, {
            onDragOver: (e) => {
                const activeLib = this._activeLibrarianDrag;
                if (
                    this.currentView === 'librarian' &&
                    activeLib &&
                    activeLib.type === 'prog-move' &&
                    this.librarian &&
                    activeLib.bankIndex === this.librarian.activeBankIndex &&
                    isBelowProgList(e)
                ) {
                    const bank = this.librarian.activeBank;
                    const count = activeLib.progIndices ? activeLib.progIndices.length : 1;
                    if (!bank || bank.length === 0 || (count === 1 && activeLib.progIndex === bank.length - 1)) {
                        clearHover();
                        if (e.dataTransfer) e.dataTransfer.dropEffect = 'none';
                        return;
                    }
                    e.preventDefault();
                    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
                    const progListEl = typeof document !== 'undefined' ? document.getElementById('librarian-prog-list') : null;
                    const rows = progListEl && progListEl.children ? Array.from(progListEl.children) : [];
                    rows.forEach((r, i) => {
                        if (r.classList) {
                            r.classList.remove('prog-insert-before', 'slot-drop-hover');
                            r.classList.toggle('prog-insert-after', i === rows.length - 1);
                        }
                    });
                    const slotLabel = `#${bank.length.toString().padStart(2, '0')}`;
                    this._setDropTip(appMain, count > 1 ? `Drop to move ${count} patches to ${slotLabel}` : `Drop to move patch to ${slotLabel}`);
                    return;
                }

                const active = this._activeMemoryDrag;
                if (!active || active.kind !== 'memory' || !this.memories[active.index]) {
                    return;
                }
                if (this.currentView !== 'editor' && this.currentView !== 'librarian') {
                    return;
                }
                e.preventDefault();
                if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
                appMain.classList.add('slot-drop-hover');
                if (this.currentView === 'editor') {
                    const partLabel = this.activeSlot === 1 ? 'B' : 'A';
                    this._setDropTip(appMain, `Drop to load Memory M${active.index + 1} into Part ${partLabel}`);
                } else if (this.currentView === 'librarian') {
                    const bankName = this.librarian && this.librarian.activeBank ? this.librarian.activeBank.name : 'current bank';
                    this._setDropTip(appMain, `Drop to add Memory M${active.index + 1} to "${bankName}"`);
                }
            },
            onDrop: async (e) => {
                const libData = this._parseDragPayload(e, this._activeLibrarianDrag);
                if (
                    this.currentView === 'librarian' &&
                    libData &&
                    libData.type === 'prog-move' &&
                    this.librarian &&
                    libData.bankIndex === this.librarian.activeBankIndex &&
                    isBelowProgList(e)
                ) {
                    const bank = this.librarian.activeBank;
                    if (!bank || bank.length === 0) return;
                    e.preventDefault();
                    e.stopPropagation();
                    clearHover();
                    const indices = Array.isArray(libData.progIndices) && libData.progIndices.length > 0
                        ? libData.progIndices
                        : [libData.progIndex];
                    this._moveBankPrograms(bank, indices, bank.length - 1, indices.length > 1 ? 'group' : 'insert');
                    return;
                }

                const data = this._parseDragPayload(e);
                if (!data || data.kind !== 'memory' || !this.memories[data.index]) {
                    return;
                }
                if (this.currentView !== 'editor' && this.currentView !== 'librarian') {
                    return;
                }
                e.preventDefault();
                e.stopPropagation();
                this._activeMemoryDrag = null;
                clearHover();
                if (this.currentView === 'editor') {
                    this.loadMemoryToActivePart(data.index);
                } else if (this.currentView === 'librarian') {
                    await this.addMemoryToCurrentBank(data.index);
                }
            }
        });
    }

    _promptUnsupportedFirmware(profile = null) {
        const effectiveProfile = profile || (this.midi && this.midi.detectedFirmwareProfile) ||
            ((this.midi && this.midi.detectedFirmwareVersion === 2) ? 'v2' : 'v3.0');
        const verLabel = effectiveProfile === 'v2' ? 'v2.x' : 'v3.0';
        const msg = `MicroMonsta 2 firmware ${verLabel} was detected. This editor requires firmware v3.1 or newer for live editing and hardware sync. Update your synth using the official Audiothingies Firmware Updater. Legacy v2.x and v3.0 .syx patches can still be imported and converted locally.`;
        const syncDlg = typeof document !== 'undefined' ? document.getElementById('sync-action-dialog') : null;
        if (syncDlg && syncDlg.open && typeof syncDlg.close === 'function') {
            syncDlg.close('ignore');
        }
        const dlg = typeof document !== 'undefined' ? document.getElementById('fw-update-required-dialog') : null;
        if (dlg) {
            this._openDialog('fw-update-required-dialog', null, null, {
                'fw-update-dialog-desc': msg
            });
        } else {
            this.showNotification(msg, 'warning');
        }
    }

    _updateFirmwareBadge() {
        if (typeof document === 'undefined') return;
        const badge = document.getElementById('fw-version-badge');
        if (!badge) return;

        const hasHardware = this.isConnectionGood;
        if (badge.classList) {
            badge.classList.toggle('fw-badge-hidden', !hasHardware);
        }

        if (!hasHardware) {
            badge.textContent = '';
            if (badge.classList) {
                badge.classList.remove('fw-v2', 'fw-v3', 'fw-v30', 'fw-v31', 'fw-outdated');
            }
            if (typeof badge.removeAttribute === 'function') {
                badge.removeAttribute('href');
                badge.removeAttribute('target');
                badge.removeAttribute('rel');
            }
            badge.title = 'MicroMonsta 2 firmware version (detected from connected hardware)';
            return;
        }

        const isOutdated = this.isUnsupportedFirmware;
        const isV2 = this.midi && (this.midi.detectedFirmwareProfile === 'v2' || this.midi.detectedFirmwareVersion === 2);
        const isV30 = this.midi && this.midi.detectedFirmwareProfile === 'v3.0';
        const semver = this.midi && this.midi.detectedFirmwareSemver;
        badge.textContent = isV2
            ? 'FW v2.x · Update'
            : (isV30 ? 'FW v3.0 · Update' : (semver && semver.label ? `FW v${semver.label}` : 'FW v3.1+'));
        if (badge.classList) {
            badge.classList.toggle('fw-v2', !!isV2);
            badge.classList.toggle('fw-v30', !!isV30);
            badge.classList.toggle('fw-outdated', !!isOutdated);
            badge.classList.toggle('fw-v31', !isOutdated);
            badge.classList.toggle('fw-v3', !isOutdated);
        }
        if (isOutdated) {
            badge.setAttribute('href', 'https://www.audiothingies.com/tools/micromonsta2_updater/');
            badge.setAttribute('target', '_blank');
            badge.setAttribute('rel', 'noopener noreferrer');
            badge.title = 'Update firmware on audiothingies.com';
        } else {
            if (typeof badge.removeAttribute === 'function') {
                badge.removeAttribute('href');
                badge.removeAttribute('target');
                badge.removeAttribute('rel');
            }
            badge.title = semver && semver.label
                ? `MicroMonsta 2 firmware v${semver.label}`
                : 'MicroMonsta 2 firmware v3.1+';
        }
    }

    updateFirmwareUI() {
        if (typeof document === 'undefined') return;
        this._updateFirmwareBadge();
        this.updateLiveSyncUI();
        this.updateSettingsTelemetry();
    }

    updateLiveSyncUI() {
        if (typeof document === 'undefined') return;
        const connGood = this.isConnectionGood;
        if (!connGood && this.midi && this.midi.liveSync) {
            this.midi.liveSync = false;
            this.midi.saveSettings();
        }
        const isLive = !!(this.midi && this.midi.liveSync && connGood);
        const btnLiveSync = document.getElementById('btn-prog-live-sync');
        if (btnLiveSync) {
            btnLiveSync.disabled = !connGood;
            if (btnLiveSync.classList) {
                btnLiveSync.classList.toggle('active', isLive);
            }
            if (typeof btnLiveSync.setAttribute === 'function') {
                btnLiveSync.setAttribute('aria-pressed', isLive ? 'true' : 'false');
            }
            const stateBadge = typeof btnLiveSync.querySelector === 'function'
                ? btnLiveSync.querySelector('.toggle-state-badge')
                : null;
            if (stateBadge) {
                stateBadge.textContent = isLive ? 'ON' : 'OFF';
            }
            btnLiveSync.title = connGood
                ? 'Real-time NRPN parameter streaming to MM2 hardware'
                : 'Live Sync unavailable until MicroMonsta 2 connection is verified';
        }

        const btnFetch = document.getElementById('btn-prog-fetch');
        if (btnFetch) {
            btnFetch.disabled = !connGood || isLive;
            btnFetch.title = isLive
                ? 'Fetch disabled while Live Sync is streaming parameters directly'
                : (!connGood
                    ? 'Fetch disabled: MicroMonsta 2 hardware connection is offline or unverified'
                    : 'Fetch current sound patch directly from MM2 hardware');
        }

        const btnPush = document.getElementById('btn-prog-push');
        if (btnPush) {
            btnPush.disabled = !connGood || isLive;
            btnPush.title = isLive
                ? 'Push disabled while Live Sync is streaming parameters directly'
                : (!connGood
                    ? 'Push disabled: MicroMonsta 2 hardware connection is offline or unverified'
                    : 'Send patch to MicroMonsta 2 hardware');
        }

        if (isLive && this.isComparing) {
            this.toggleCompare(false);
        }
        const btnCompare = document.getElementById('btn-prog-compare');
        if (btnCompare) {
            btnCompare.disabled = isLive;
            if (isLive) {
                btnCompare.title = 'Compare disabled while Live Sync is active';
            }
        }
        this.updateCompareDiffUI();
    }

    toggleCompare(forceState) { return this.historyManager.toggleCompare(forceState); }

    updateSyncStatus(status) {
        if ((status === 'synced' || status === 'streaming') && !this.isConnectionGood) {
            status = (this.midi && this.midi.hardwareResponsive === false) ? 'failed' : 'offline';
        }
        this.syncStatus = status;
        this.updatePartDirtyUI();
        this.updateCompareDiffUI();
        if (typeof document === 'undefined') return;
        const badge = document.getElementById('editor-sync-badge');
        if (!badge) return;

        badge.className = `sync-badge ${status}`;
        const meta = SYNC_STATUS_META[status];
        if (meta) {
            const isLive = status === 'synced' && this.midi && this.midi.liveSync;
            badge.innerHTML = meta.icon;
            badge.title = isLive ? meta.liveTitle : meta.title;
            if (typeof badge.setAttribute === 'function') {
                badge.setAttribute('aria-label', isLive ? meta.liveLabel : meta.label);
            }
        }
    }

    fetchActiveProgram(targetSlot = this.activeSlot, opts = {}) {
        if (this._isPromptingPartBMono) return;
        if (!this.midi.outPort) {
            this.showNotification('No MIDI Output port selected. Open Settings to connect.', 'error');
            this.switchView('settings');
            return;
        }
        const prevSyncStatus = (this.syncStatus && this.syncStatus !== 'fetching' && this.syncStatus !== 'failed')
            ? this.syncStatus
            : this.syncIdleStatus;
        const fetchSeq = (this._fetchSeq = (this._fetchSeq || 0) + 1);
        this.resetAuditionLatch();
        this.updateSyncStatus('fetching');
        const slot = targetSlot;

        if (this._canUseV31SysEx()) {
            this._fetchActiveProgramV31(slot, opts, fetchSeq, prevSyncStatus);
            return;
        }

        // After reading Part A, probe Part B to detect the synth's timbral mode
        // ('load' also loads Part B into the editor; 'detect' only updates the mode indicator)
        this._pendingProbe = slot === 0 ? (opts.probe ?? 'detect') : null;

        clearTimeout(this._modeProbeTimeout);
        this._modeProbe = null;
        // Clear existing fetch timer; Part B uses modeProbeTimeoutMs before probing Part A to detect monotimbral mode
        const timeoutMs = slot === 1 ? (this.modeProbeTimeoutMs || 1500) : 3000;
        clearTimeout(this._fetchTimeout);
        this._fetchTimeout = setTimeout(async () => {
            this._pendingProbe = null;
            if (this.midi && typeof this.midi.clearPendingDumpSlot === 'function') {
                this.midi.clearPendingDumpSlot(slot);
            } else if (this.midi) {
                this.midi.lastFetchedSlot = 0;
            }
            if (fetchSeq !== this._fetchSeq || this.syncStatus !== 'fetching') {
                return;
            }
            if (slot === 1 && this.midi && typeof this.midi.requestProgramDump === 'function' && this.midi.inPort && this.midi.outPort) {
                const probeTimeoutMs = this.modeProbeTimeoutMs || 1500;
                const partADump = await this.midi.requestProgramDump(0, {
                    timeoutMs: probeTimeoutMs,
                    retries: 1
                });
                if (fetchSeq !== this._fetchSeq || this.syncStatus !== 'fetching') {
                    return;
                }
                if (partADump) {
                    await this._handlePartBMonotimbralDetected(prevSyncStatus);
                    return;
                }
            }
            this._enableLiveSyncOnFetch = false;
            this.updateSyncStatus('failed');
            this.midi.markHardwareResponsive(false);
            this.updateConnectionStatus();
            const portName = (this.midi.outPort && this.midi.outPort.name) ? this.midi.outPort.name : 'selected port';
            this.showNotification(`Fetch timed out: No response from MM2 on ${portName}. Check MIDI cable connections.`, 'warning');
        }, timeoutMs);

        if (this.midi && typeof this.midi.cancelProbe === 'function') {
            this.midi.cancelProbe();
        }
        this.midi.fetchProgram(slot);
    }

    async _fetchActiveProgramV31(slot, opts, fetchSeq, prevSyncStatus) {
        const probe = slot === 0 ? (opts.probe ?? 'detect') : null;
        clearTimeout(this._modeProbeTimeout);
        clearTimeout(this._fetchTimeout);
        this._modeProbe = null;
        this._pendingProbe = null;

        if (this.midi && typeof this.midi.cancelProbe === 'function') {
            this.midi.cancelProbe();
        }

        const portName = (this.midi.outPort && this.midi.outPort.name) ? this.midi.outPort.name : 'selected port';
        if (slot === 0 && (probe === 'load' || probe === 'detect')) {
            const activeRam = await this.midi.queryActiveRamState(1500);
            if (fetchSeq !== this._fetchSeq || this.syncStatus !== 'fetching') return;
            if (!activeRam || !activeRam.partA) {
                this._enableLiveSyncOnFetch = false;
                this.updateSyncStatus('failed');
                this.midi.markHardwareResponsive(false);
                this.updateConnectionStatus();
                this.showNotification(`Fetch timed out: No response from MM2 on ${portName}. Check MIDI cable connections.`, 'warning');
                return;
            }
            if (activeRam.systemMode === SYSTEM_MODE_COMBI && activeRam.combi) {
                if (probe === 'load') {
                    this._applyCombiObject(activeRam.combi);
                } else {
                    this.combiState = { combi: activeRam.combi.combi, ...activeRam.combi.common };
                    this.setTimbralMode('combi');
                    this._applyActiveRamPart(0, activeRam.partA, 'Fetch');
                    this.updateCombiBarUI();
                }
            } else {
                this.setTimbralMode(this._modeNameFromSystemMode(activeRam.systemMode));
                this._applyActiveRamPart(0, activeRam.partA, 'Fetch');
                if (probe === 'load' && activeRam.systemMode !== SYSTEM_MODE_MONOTIMBRAL && activeRam.partB) {
                    this._applyActiveRamPart(1, activeRam.partB, 'Fetch');
                }
            }
            this.showNotification('Loaded MM2 hardware patch', 'success');
            if (this._enableLiveSyncOnFetch) {
                this._enableLiveSyncOnFetch = false;
                this._setLiveSyncState(true);
                this.showNotification('Live Sync ENABLED (Fetched MM2 hardware settings)', 'success');
            }
            return;
        }

        const res = await this.midi.queryAddressedProgram(slot, 1500);
        if (fetchSeq !== this._fetchSeq || this.syncStatus !== 'fetching') return;
        if (res && res.rawBytes) {
            if (slot === 1 && this.synthTimbralMode === 'monotimbral') {
                this.setTimbralMode('bitimbral');
            }
            this._applyActiveRamPart(slot, res, 'Fetch');
            this.showNotification('Loaded MM2 hardware patch', 'success');
            if (this._enableLiveSyncOnFetch) {
                this._enableLiveSyncOnFetch = false;
                this._setLiveSyncState(true);
                this.showNotification('Live Sync ENABLED (Fetched MM2 hardware settings)', 'success');
            }
            return;
        }

        if (slot === 1) {
            const activeRam = await this.midi.queryActiveRamState(1000);
            if (fetchSeq !== this._fetchSeq || this.syncStatus !== 'fetching') return;
            if (activeRam && activeRam.systemMode === SYSTEM_MODE_MONOTIMBRAL) {
                await this._handlePartBMonotimbralDetected(prevSyncStatus);
                return;
            }
        }

        this._enableLiveSyncOnFetch = false;
        this.updateSyncStatus('failed');
        this.midi.markHardwareResponsive(false);
        this.updateConnectionStatus();
        this.showNotification(`Fetch timed out: No response from MM2 on ${portName}. Check MIDI cable connections.`, 'warning');
    }

    /**
     * Detects the MM2 timbral mode via v3.1 `0x49 -> 0x09` when supported,
     * falling back to probing Layer B (`0x42`) on unverified legacy links.
     */
    probeTimbralMode({ loadPartB = false } = {}) {
        if (!this.midi.outPort) return;
        if (this._canUseV31SysEx()) {
            this.midi.queryActiveRamState(1500).then((activeRam) => {
                if (!activeRam) return;
                const nextMode = this._modeNameFromSystemMode(activeRam.systemMode);
                if (nextMode === 'monotimbral' && this.activeSlot === 1 && this.synthTimbralMode !== 'monotimbral') {
                    this._handlePartBMonotimbralDetected(this.syncStatus);
                } else {
                    this.setTimbralMode(nextMode);
                    if (loadPartB && nextMode !== 'monotimbral' && activeRam.partB) {
                        this._applyActiveRamPart(1, activeRam.partB, 'Fetch');
                    }
                }
            });
            return;
        }
        clearTimeout(this._modeProbeTimeout);
        this._modeProbe = { loadPartB };
        this._modeProbeTimeout = setTimeout(() => {
            this._modeProbe = null;
            if (this.midi && typeof this.midi.clearPendingDumpSlot === 'function') {
                this.midi.clearPendingDumpSlot(1);
            } else if (this.midi) {
                this.midi.lastFetchedSlot = 0;
            }
            if (this.activeSlot === 1 && this.synthTimbralMode !== 'monotimbral') {
                this._handlePartBMonotimbralDetected(this.syncStatus);
            } else {
                this.setTimbralMode('monotimbral');
            }
        }, this.modeProbeTimeoutMs);
        this.midi.fetchProgram(1);
    }

    _updateSavedMixerLevel(key, val) {
        if (!this.savedMixerLevels || !(key in this.savedMixerLevels)) return;
        const src = key === 'MIX_NOISE' ? 'noise' : key.slice(4).toLowerCase();
        const sources = ['osc1', 'osc2', 'osc3', 'noise'];
        const anySolo = sources.some(s => this.soloState[s]);
        const isSuppressed = anySolo ? !this.soloState[src] : !!this.muteState[src];
        if (!isSuppressed) {
            this.savedMixerLevels[key] = val;
        }
    }

    resetSoloMute({ restore = false } = {}) {
        if (restore && this.savedMixerLevels) {
            const timbre = this.activeTimbre;
            for (const [paramKey, orig] of Object.entries(this.savedMixerLevels)) {
                if (orig === undefined) continue;
                timbre.setValue(paramKey, orig);
                if (this.midi && this.midi.liveSync) {
                    this.midi.sendParameter(paramKey, orig);
                }
            }
        }
        this.soloState = { osc1: false, osc2: false, osc3: false, noise: false };
        this.muteState = { osc1: false, osc2: false, osc3: false, noise: false };
        this.savedMixerLevels = null;
        if (typeof document !== 'undefined') {
            const oscCard = document.querySelector('.osc-unified-card');
            if (oscCard && oscCard.refresh) {
                oscCard.refresh();
            }
        }
    }

    isMatrixSlotBypassed(slot) {
        return Object.prototype.hasOwnProperty.call(this.mtxBypassSavedAmounts, slot);
    }

    clearMatrixSlotBypass(slot, { restore = false } = {}) {
        if (!this.isMatrixSlotBypassed(slot)) return;
        const orig = this.mtxBypassSavedAmounts[slot];
        delete this.mtxBypassSavedAmounts[slot];
        if (restore && orig !== undefined) {
            const paramKey = `MTX${slot}_AMT`;
            this.activeTimbre.setValue(paramKey, orig);
            if (this.midi && this.midi.liveSync) {
                this.midi.sendParameter(paramKey, orig);
            }
            if (typeof document !== 'undefined') {
                document.querySelectorAll(`.editor-grid [data-param="${paramKey}"]`).forEach(el => {
                    if (el.refresh) el.refresh();
                });
            }
        }
        if (typeof document !== 'undefined') {
            document.querySelectorAll('.editor-grid .matrix-slot-row').forEach(row => {
                if (row.getAttribute('data-slot') === String(slot) && row.refresh) {
                    row.refresh();
                }
            });
        }
    }

    resetMatrixBypass({ restore = false } = {}) {
        const slots = Object.keys(this.mtxBypassSavedAmounts).map(Number);
        if (restore) {
            const timbre = this.activeTimbre;
            for (const slot of slots) {
                const orig = this.mtxBypassSavedAmounts[slot];
                if (orig === undefined) continue;
                const paramKey = `MTX${slot}_AMT`;
                timbre.setValue(paramKey, orig);
                if (this.midi && this.midi.liveSync) {
                    this.midi.sendParameter(paramKey, orig);
                }
            }
        }
        this.mtxBypassSavedAmounts = {};
        if (typeof document !== 'undefined') {
            if (restore && slots.length > 0) {
                document.querySelectorAll('.editor-grid [data-param^="MTX"]').forEach(el => {
                    if (el.refresh) el.refresh();
                });
            }
            document.querySelectorAll('.editor-grid .matrix-slot-row').forEach(row => {
                if (row.refresh) row.refresh();
            });
        }
    }

    toggleMatrixSlotBypass(slot) {
        if (this.isComparing) {
            this.toggleCompare(false);
        }
        const timbre = this.activeTimbre;
        const paramKey = `MTX${slot}_AMT`;
        let targetVal;
        if (this.isMatrixSlotBypassed(slot)) {
            targetVal = this.mtxBypassSavedAmounts[slot] ?? 128;
            delete this.mtxBypassSavedAmounts[slot];
        } else {
            this.mtxBypassSavedAmounts[slot] = timbre.getValue(paramKey);
            targetVal = 128;
        }
        timbre.setValue(paramKey, targetVal);
        if (this.midi && this.midi.liveSync) {
            this.midi.sendParameter(paramKey, targetVal);
        }
        if (typeof document !== 'undefined') {
            document.querySelectorAll(`.editor-grid [data-param="${paramKey}"]`).forEach(el => {
                if (el.refresh) el.refresh();
            });
            document.querySelectorAll('.editor-grid .matrix-slot-row').forEach(row => {
                if (row.getAttribute('data-slot') === String(slot) && row.refresh) {
                    row.refresh();
                }
            });
        }
        this.updatePartDirtyUI();
        this.updateCompareDiffUI();
    }

    /**
     * Toggles solo or mute on a single oscillator/noise source; enabling one cancels the other.
     */
    toggleSoloMute(key, mode) {
        const primary = mode === 'solo' ? this.soloState : this.muteState;
        const secondary = mode === 'solo' ? this.muteState : this.soloState;
        primary[key] = !primary[key];
        if (primary[key]) {
            secondary[key] = false;
        }
        this.applySoloMute();
    }

    applySoloMute() {
        const timbre = this.activeTimbre;
        if (!this.savedMixerLevels) {
            this.savedMixerLevels = {
                MIX_OSC1: timbre.getValue('MIX_OSC1'),
                MIX_OSC2: timbre.getValue('MIX_OSC2'),
                MIX_OSC3: timbre.getValue('MIX_OSC3'),
                MIX_NOISE: timbre.getValue('MIX_NOISE')
            };
        }

        const sources = ['osc1', 'osc2', 'osc3', 'noise'];
        const anySolo = sources.some(s => this.soloState[s]);
        const anyMute = sources.some(s => this.muteState[s]);

        sources.forEach(src => {
            const paramKey = src === 'noise' ? 'MIX_NOISE' : `MIX_${src.toUpperCase()}`;
            const orig = this.savedMixerLevels[paramKey] ?? 127;
            let targetVal = orig;

            if (anySolo) {
                targetVal = this.soloState[src] ? orig : 0;
            } else if (this.muteState[src]) {
                targetVal = 0;
            }

            timbre.setValue(paramKey, targetVal);
            if (this.midi.liveSync) {
                this.midi.sendParameter(paramKey, targetVal);
            }
        });

        if (!anySolo && !anyMute) {
            this.savedMixerLevels = null;
        }

        document.querySelectorAll('.editor-grid [data-param^="MIX_"]').forEach(el => {
            if (el.refresh) el.refresh();
        });
    }

    refreshEditorControls() {
        if (typeof document === 'undefined') return;
        const timbre = this.activeTimbre;

        // Program Name
        const nameInput = document.getElementById('prog-name-input');
        if (nameInput) nameInput.value = timbre.name;

        // Category
        const catSelect = document.getElementById('prog-category-select');
        if (catSelect) catSelect.value = timbre.category;

        // Refresh all controls in editor grid and program bar
        document.querySelectorAll('.editor-grid [data-param], #prog-tempo-container [data-param], .editor-grid .matrix-slot-row').forEach(el => {
            if (el.refresh) el.refresh();
        });

        // Refresh all visualizers (ADSR, filter, LFO)
        document.querySelectorAll('.editor-grid .visualizer-box').forEach(v => {
            if (v.refresh) v.refresh();
        });

        const seq = document.getElementById('arp-seq-wrapper');
        if (seq && seq.refresh) seq.refresh();

        const oscCard = document.querySelector('.osc-unified-card');
        if (oscCard && oscCard.refresh) oscCard.refresh();

        const envCard = document.querySelector('.env-unified-card');
        if (envCard && envCard.refresh) envCard.refresh();

        const chordCard = document.querySelector('.chord-scaler-card');
        if (chordCard && chordCard.refresh) chordCard.refresh();

        this.updateTimbralModeUI();
        this.updateUndoRedoUI();
        this.updateCompareDiffUI();
        if (this.auditionKeyboard && typeof this.auditionKeyboard.updateKeymapLabels === 'function') {
            this.auditionKeyboard.updateKeymapLabels();
        }
    }

    /**
     * Configures an element as a drag source for copying a section's parameters.
     */
    wireSectionDragSource(dragEl, sectionType, sectionIndex, { containerEl } = {}) {
        dragEl.setAttribute('draggable', 'true');
        const dragContainer = containerEl || dragEl;

        dragEl.addEventListener('dragstart', (e) => {
            const payload = { kind: 'section', sectionType, sectionIndex };
            this._activeDragSection = payload;
            if (e.dataTransfer) {
                e.dataTransfer.effectAllowed = 'copy';
                e.dataTransfer.setData('text/plain', JSON.stringify(payload));
            }
            dragContainer.classList.add('is-dragging');
        });

        dragEl.addEventListener('dragend', () => {
            this._activeDragSection = null;
            dragContainer.classList.remove('is-dragging');
            this._clearDropTip(null);
            if (typeof document !== 'undefined' && document.querySelectorAll) {
                document.querySelectorAll('.tab-drop-hover, .slot-drop-hover, .lfo-dst-drop-hover').forEach(el => {
                    el.classList.remove('tab-drop-hover', 'slot-drop-hover', 'lfo-dst-drop-hover');
                    this._clearDropTip(el);
                });
            }
        });
    }

    /**
     * Configures an element as a drop target for copying a matching section's parameters.
     */
    wireSectionDropTarget(targetEl, sectionType, targetIndex, timbre, onChange, { hoverClass = 'slot-drop-hover', stopLeavePropagation = true, onDrop } = {}) {
        const resolveTargetIndex = () => (typeof targetIndex === 'function' ? targetIndex() : targetIndex);
        const SECTION_TIP_LABELS = {
            osc: 'OSC',
            env: 'ENV',
            lfo: 'LFO',
            mult: 'Mult',
            mtx: 'Mtx'
        };

        this._bindDragTarget(targetEl, {
            hoverClass,
            stopLeavePropagation,
            onDragOver: (e) => {
                const active = this._activeDragSection;
                const dstIdx = resolveTargetIndex();
                if (!active || active.kind !== 'section' || active.sectionType !== sectionType || active.sectionIndex === dstIdx) {
                    return;
                }
                e.preventDefault();
                e.stopPropagation();
                if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
                targetEl.classList.add(hoverClass);
                const secLabel = SECTION_TIP_LABELS[sectionType] || sectionType.toUpperCase();
                this._setDropTip(targetEl, `Drop to copy ${secLabel} ${active.sectionIndex} to ${secLabel} ${dstIdx}`);
            },
            onDrop: (e) => {
                e.preventDefault();
                e.stopPropagation();
                const dstIdx = resolveTargetIndex();
                const data = this._parseDragPayload(e, this._activeDragSection);
                if (data && data.kind === 'section' && data.sectionType === sectionType && data.sectionIndex !== dstIdx) {
                    copySection(sectionType, data.sectionIndex, sectionType, dstIdx, timbre(), onChange);
                    this._activeDragSection = null;
                    if (onDrop) onDrop(data.sectionIndex, dstIdx);
                }
            }
        });
    }

    /**
     * Configures a mod matrix source or destination select container as both a drag source
     * and drop target for copying that field (source -> source, dest -> dest) between slots.
     */
    wireMtxFieldDragDrop(el, fieldType, slotIndex, timbre, onChange) {
        if (!el) return;
        const kindLabel = fieldType === 'src' ? 'Source' : 'Destination';
        el.setAttribute('draggable', 'true');

        if (typeof document !== 'undefined' && typeof el.insertBefore === 'function') {
            const handle = document.createElement('span');
            handle.className = 'mtx-field-drag-handle';
            handle.textContent = '⋮⋮';
            handle.title = `Slot ${slotIndex} ${kindLabel} • Drag to copy to another slot's ${kindLabel.toLowerCase()}`;
            el.insertBefore(handle, el.firstChild || null);
        }

        el.addEventListener('dragstart', (e) => {
            e.stopPropagation();
            const payload = { kind: 'mtx-field', fieldType, slotIndex };
            this._activeDragMtxField = payload;
            if (e.dataTransfer) {
                e.dataTransfer.effectAllowed = 'copy';
                e.dataTransfer.setData('text/plain', JSON.stringify(payload));
            }
            el.classList.add('is-dragging');
        });

        el.addEventListener('dragend', () => {
            this._activeDragMtxField = null;
            el.classList.remove('is-dragging');
            this._clearDropTip(null);
            if (typeof document !== 'undefined' && document.querySelectorAll) {
                document.querySelectorAll('.mtx-select-src.slot-drop-hover, .mtx-select-dst.slot-drop-hover').forEach(node => {
                    node.classList.remove('slot-drop-hover');
                    this._clearDropTip(node);
                });
            }
        });

        this._bindDragTarget(el, {
            hoverClass: 'slot-drop-hover',
            onDragOver: (e) => {
                const active = this._activeDragMtxField;
                if (!active || active.kind !== 'mtx-field' || active.fieldType !== fieldType || active.slotIndex === slotIndex) {
                    return;
                }
                e.preventDefault();
                e.stopPropagation();
                if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
                el.classList.add('slot-drop-hover');
                this._setDropTip(el, `Drop to copy Slot ${active.slotIndex} ${kindLabel} to Slot ${slotIndex}`);
            },
            onDrop: (e) => {
                const data = this._parseDragPayload(e, this._activeDragMtxField);
                if (!data || data.kind !== 'mtx-field' || data.fieldType !== fieldType || data.slotIndex === slotIndex) {
                    return;
                }
                e.preventDefault();
                e.stopPropagation();

                const prog = timbre();
                if (!prog) return;
                const srcKey = fieldType === 'src' ? `MTX${data.slotIndex}_SRC` : `MTX${data.slotIndex}_DST`;
                const dstKey = fieldType === 'src' ? `MTX${slotIndex}_SRC` : `MTX${slotIndex}_DST`;
                const val = prog.getValue(srcKey);
                const prevVal = prog.getValue(dstKey);
                if (onChange) {
                    onChange(dstKey, val, {
                        isFinal: true,
                        prevVal,
                        label: `Copy Slot ${data.slotIndex} ${kindLabel} → Slot ${slotIndex}`
                    });
                } else {
                    prog.setValue(dstKey, val);
                }
                if (el.refresh) el.refresh();
                this._activeDragMtxField = null;
                this.showNotification(`Copied Slot ${data.slotIndex} ${kindLabel} to Slot ${slotIndex}`, 'success');
            }
        });
    }

    /**
     * Returns the 1-based index of the first empty mod matrix slot, or null if full.
     */
    _findFirstEmptyMtxSlot(prog) {
        if (!prog) return null;
        for (let m = 1; m <= 12; m++) {
            if (prog.getValue(`MTX${m}_SRC`) === 0 && prog.getValue(`MTX${m}_DST`) === 0) {
                return m;
            }
        }
        return null;
    }

    _getMtxDestLabel(dstVal, fallback) {
        return (typeof PARAM_MAP !== 'undefined' && PARAM_MAP.get('MTX1_DST')?.values?.[dstVal]) || fallback;
    }

    _resolveModSource(payload) {
        if (!payload || payload.kind !== 'section') return null;
        const spec = SECTION_TO_MTX_SRC[payload.sectionType];
        if (!spec) return null;
        const srcVal = spec.indices[payload.sectionIndex];
        if (!srcVal) return null;
        return { srcVal, srcLabel: `${spec.label} ${payload.sectionIndex}` };
    }

    _mapModSourceToSlot(prog, modSrc, paramKey, dstVal, emptySlot, onChange, containerEl) {
        const { srcVal, srcLabel } = modSrc;
        const dstLabel = this._getMtxDestLabel(dstVal, paramKey);
        if (onChange && onChange.beginGroup) {
            onChange.beginGroup(`Map ${srcLabel} → ${dstLabel} (Slot ${emptySlot})`);
        }
        const prevSrc = prog.getValue(`MTX${emptySlot}_SRC`);
        const prevDst = prog.getValue(`MTX${emptySlot}_DST`);
        const prevAmt = prog.getValue(`MTX${emptySlot}_AMT`);
        if (onChange) {
            onChange(`MTX${emptySlot}_SRC`, srcVal, { isFinal: true, prevVal: prevSrc });
            onChange(`MTX${emptySlot}_DST`, dstVal, { isFinal: true, prevVal: prevDst });
            if (prevAmt === 128) {
                onChange(`MTX${emptySlot}_AMT`, 160, { isFinal: true, prevVal: prevAmt });
            }
        } else {
            prog.setValue(`MTX${emptySlot}_SRC`, srcVal);
            prog.setValue(`MTX${emptySlot}_DST`, dstVal);
            if (prevAmt === 128) {
                prog.setValue(`MTX${emptySlot}_AMT`, 160);
            }
        }
        if (onChange && onChange.endGroup) {
            onChange.endGroup();
        }

        this._activeDragSection = null;
        const slotRow = Array.from(containerEl.querySelectorAll('.matrix-slot-row'))
            .find(r => String(r.getAttribute('data-slot')) === String(emptySlot));
        if (slotRow) {
            this._refreshSectionNode(slotRow);
        }
        this.showNotification(`Mapped ${srcLabel} → ${dstLabel} (Matrix Slot ${emptySlot})`, 'success');
    }

    /**
     * Wires GUI controls matching mod-matrix destinations as drop targets for dragged
     * modulation sources (LFOs 1-3, Envelopes 1-3, Multipliers 1-2) whenever the mod
     * matrix has at least one empty slot.
     */
    wireModSourceToDestinationDropTargets(containerEl, timbre, onChange) {
        if (!containerEl || typeof containerEl.querySelectorAll !== 'function') return;

        containerEl.querySelectorAll('[data-param]').forEach(el => {
            const paramKey = el.getAttribute('data-param');
            const dstVal = PARAM_TO_MTX_DST[paramKey];
            if (!dstVal) return;

            this._bindDragTarget(el, {
                hoverClass: 'lfo-dst-drop-hover',
                onDragOver: (e) => {
                    const modSrc = this._resolveModSource(this._activeDragSection);
                    if (!modSrc) return;
                    const emptySlot = this._findFirstEmptyMtxSlot(timbre());
                    if (emptySlot === null) return;
                    e.preventDefault();
                    e.stopPropagation();
                    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
                    if (typeof el.closest === 'function') {
                        const parentCard = el.closest('.lfo-sub-card, .env-pane');
                        if (parentCard) parentCard.classList.remove('slot-drop-hover');
                    } else {
                        for (const sel of ['.lfo-sub-card', '.env-pane']) {
                            containerEl.querySelectorAll(sel).forEach(card => {
                                if (typeof card.contains === 'function' && card.contains(el)) {
                                    card.classList.remove('slot-drop-hover');
                                }
                            });
                        }
                    }
                    el.classList.add('lfo-dst-drop-hover');
                    const dstLabel = this._getMtxDestLabel(dstVal, paramKey);
                    this._setDropTip(el, `Add to mod matrix: ${modSrc.srcLabel} -> ${dstLabel}`);
                },
                onDrop: (e) => {
                    const data = this._parseDragPayload(e, this._activeDragSection);
                    const modSrc = this._resolveModSource(data);
                    if (!modSrc) return;
                    const prog = timbre();
                    const emptySlot = this._findFirstEmptyMtxSlot(prog);
                    if (emptySlot === null) return;

                    e.preventDefault();
                    e.stopPropagation();
                    this._mapModSourceToSlot(prog, modSrc, paramKey, dstVal, emptySlot, onChange, containerEl);
                }
            });
        });
    }

    _createCardActionMenu(card, sectionType, { shortLabel, noun, buttonTitle }, timbre, onChange) {
        return createSectionActionMenu({
            sectionType,
            getIndex: () => parseInt(card.getAttribute('data-section-index'), 10) || 1,
            getLabel: (idx) => `${noun} ${idx}`,
            getCopyText: (idx) => `Copy ${shortLabel} ${idx}`,
            buttonTitle,
            program: timbre,
            onChangeCallback: onChange,
            onRefresh: () => card.refresh(),
            notify: (msg, type) => this.showNotification(msg, type)
        });
    }

    createOscillatorPanel(timbre, onChange) { return this.panelBuilder.createOscillatorPanel(timbre, onChange); }
    createEnvelopePanel(timbre, onChange) { return this.panelBuilder.createEnvelopePanel(timbre, onChange); }

    createOnChange() {
        const fn = (key, val, meta) => this.onParameterChanged(key, val, meta);
        fn.beginGroup = (label) => this.beginUndoGroup(label);
        fn.endGroup = () => this.endUndoGroup();
        return fn;
    }

    _buildFilterCard(timbre, onChange) { return this.panelBuilder._buildFilterCard(timbre, onChange); }
    _buildLfoGroupCard(timbre, onChange) { return this.panelBuilder._buildLfoGroupCard(timbre, onChange); }
    _buildVoiceCard(timbre, onChange, makeSection) { return this.panelBuilder._buildVoiceCard(timbre, onChange, makeSection); }
    _buildMathCard(timbre, onChange, makeSection) { return this.panelBuilder._buildMathCard(timbre, onChange, makeSection); }
    _buildKnobsAssignCard(timbre, onChange, makeSection) { return this.panelBuilder._buildKnobsAssignCard(timbre, onChange, makeSection); }
    _buildMatrixCard(timbre, onChange) { return this.panelBuilder._buildMatrixCard(timbre, onChange); }
    _buildEffectsAndChordColumn(timbre, onChange, makeSection) { return this.panelBuilder._buildEffectsAndChordColumn(timbre, onChange, makeSection); }
    _buildArpCard(timbre, onChange) { return this.panelBuilder._buildArpCard(timbre, onChange); }
    buildEditorUI() { return this.panelBuilder.buildEditorUI(); }

    async _readSysExFile(inputEl, onMessages) {
        const file = inputEl.files && inputEl.files[0];
        if (!file) return;
        try {
            const buf = new Uint8Array(await file.arrayBuffer());
            const msgs = extractSysExMessagesWithMeta(buf);
            if (msgs.length === 0) {
                await this._alertDialog({
                    title: 'Invalid SysEx File',
                    description: 'No valid MicroMonsta 2 SysEx program dump found in this file.'
                });
                return;
            }
            await onMessages(msgs, file);
        } catch (err) {
            await this._alertDialog({
                title: 'Error Loading SysEx File',
                description: err.message
            });
        } finally {
            inputEl.value = '';
        }
    }

    setupProgramBar() {
        this._setupProgramMetaControls();
        this._setupLiveSyncToggle();
        this._setupProgramFileIO();
        this._setupProgramActionButtons();
    }

    _setupProgramMetaControls() {
        const broadcastMeta = () => {
            if (this.tabSync) {
                this.tabSync.broadcast('PATCH_META_CHANGE', {
                    slot: this.activeSlot,
                    name: this.activeTimbre.name,
                    category: this.activeTimbre.category
                });
            }
        };

        const nameInput = document.getElementById('prog-name-input');
        if (nameInput) {
            nameInput.value = this.activeTimbre.name;
            nameInput.onchange = () => {
                if (this.isComparing) {
                    this.toggleCompare(false);
                }
                this.activeTimbre.name = nameInput.value;
                this.updateSyncStatus('modified');
                broadcastMeta();
            };
            const blockDrop = (e) => {
                if (e && e.preventDefault) e.preventDefault();
                if (e && e.stopPropagation) e.stopPropagation();
                if (e && e.dataTransfer) e.dataTransfer.dropEffect = 'none';
                const appMain = typeof document !== 'undefined' ? document.querySelector('.app-main') : null;
                if (appMain) {
                    appMain.classList.remove('slot-drop-hover');
                    this._clearDropTip(appMain);
                }
            };
            nameInput.addEventListener('dragenter', blockDrop);
            nameInput.addEventListener('dragover', blockDrop);
            nameInput.addEventListener('drop', blockDrop);
        }

        const catSelect = document.getElementById('prog-category-select');
        if (catSelect) {
            catSelect.innerHTML = '';
            LOOKUPS.categories.forEach((c, idx) => {
                const opt = document.createElement('option');
                opt.value = idx;
                opt.textContent = c;
                catSelect.appendChild(opt);
            });
            catSelect.value = this.activeTimbre.category;
            catSelect.onchange = () => {
                this.activeTimbre.category = parseInt(catSelect.value, 10);
                this.onParameterChanged('LAY_CATEGORY', this.activeTimbre.category);
                broadcastMeta();
            };
        }

        const tempoContainer = document.getElementById('prog-tempo-container');
        if (tempoContainer) {
            tempoContainer.innerHTML = '';
            const tempoKnob = createKnob('LAY_TEMPO', () => this.activeTimbre, (k, v, m) => this.onParameterChanged(k, v, m), { small: true });
            tempoContainer.appendChild(tempoKnob);
        }
    }

    _setupLiveSyncToggle() {
        const btnLiveSync = document.getElementById('btn-prog-live-sync');
        if (!btnLiveSync) return;

        this.updateLiveSyncUI();
        btnLiveSync.onclick = async () => {
            if (!this.isConnectionGood) {
                this.updateLiveSyncUI();
                return;
            }
            if (!(this.midi && this.midi.liveSync)) {
                if (this.isUnsupportedFirmware) {
                    this._promptUnsupportedFirmware();
                    return;
                }
                if (this._checkingLiveSync) return;
                this._checkingLiveSync = true;
                try {
                    if (this.midi && typeof this.midi.requestProgramDump === 'function' && this.midi.inPort && this.midi.outPort) {
                        const hwDump = await this.midi.requestProgramDump(this.activeSlot, { timeoutMs: 2000 });
                        if (!this.isConnectionGood) return;
                        if (hwDump && programsMatch(hwDump.program, this.activeTimbre)) {
                            this._setLiveSyncState(true);
                            this.updateSyncStatus(this.syncIdleStatus);
                            this.showNotification('Live Sync ENABLED (Hardware and editor already match)', 'success');
                            return;
                        }
                    }
                } finally {
                    this._checkingLiveSync = false;
                }
                const choice = await this.promptSyncAction({
                    title: 'Enable Live Hardware Sync?',
                    description: 'Enabling Live Sync transmits parameter edits immediately to your MicroMonsta 2 over MIDI NRPN/CC. To avoid accidental patch overwrites or sound mismatches, choose an initial synchronization action:',
                    fetchDetail: 'Pulls current hardware settings from your MicroMonsta 2 into this editor before enabling live sync.',
                    pushDetail: 'Transmits this editor\'s current patch settings into the active hardware layer (A or B).'
                });
                if (choice === 'fetch') {
                    this._enableLiveSyncOnFetch = true;
                    this.fetchActiveProgram();
                } else if (choice === 'push') {
                    if (this._sendActiveProgramToHardware()) {
                        this._setLiveSyncState(true);
                        this.showNotification('Live Sync ENABLED (Pushed patch to MM2)', 'success');
                    } else {
                        this._setLiveSyncState(false, { broadcast: false });
                    }
                } else {
                    this._setLiveSyncState(false, { broadcast: false });
                }
            } else {
                this._setLiveSyncState(false);
                this._refreshSyncStatusAfterLiveSyncDisable();
                this.showNotification('Live Sync DISABLED', 'info');
            }
        };
    }

    _setupProgramFileIO() {
        const btnSave = document.getElementById('btn-prog-save');
        if (btnSave) {
            btnSave.onclick = () => this.exportPartSysEx(this.activeSlot);
        }

        const btnLoad = document.getElementById('btn-prog-load');
        const fileInput = document.getElementById('prog-file-picker');
        if (btnLoad && fileInput) {
            btnLoad.onclick = () => fileInput.click();
            fileInput.onchange = () => this._readSysExFile(fileInput, (msgs, file) => {
                this.replacePartWithRawData(this.activeSlot, msgs[0].bytes, `Load ${file.name}`, {
                    sendToHardware: false,
                    syncStatus: this.syncIdleStatus,
                    source: 'file',
                    clearUndo: true,
                    setOriginalSnapshot: true
                });
                const isLegacy = msgs[0].version === 2 || msgs[0].subVersion === 'v3.0';
                if (isLegacy) {
                    this.showNotification(`Loaded and upgraded legacy program "${this.activeTimbre.name}" to v3.1 from ${file.name}`, 'info');
                } else {
                    this.showNotification(`Loaded program "${this.activeTimbre.name}" from ${file.name}`, 'success');
                }
            });
        }
    }

    async initActivePart() {
        const partLabel = `Part ${this.activeSlot === 0 ? 'A' : 'B'}`;
        const liveSyncNote = this.midi.liveSync ? ' and immediately synchronize with connected MicroMonsta 2 hardware' : '';
        if (!(await this._promptInitPatch(partLabel, this.activeTimbre.name, liveSyncNote))) return;

        const canSync = this.midi.liveSync && this.isConnectionGood;
        this.replacePartWithRawData(this.activeSlot, new MM2Program().rawData, `Init ${partLabel}`, {
            sendToHardware: false,
            syncStatus: canSync ? 'synced' : 'modified',
            source: 'init'
        });

        if (canSync) {
            try {
                this.midi.sendProgram(this.activeTimbre, this.activeSlot);
                this.showNotification(`Initialized ${partLabel} and synced with hardware.`, 'success');
            } catch (err) {
                this.showNotification(`Initialized ${partLabel}, but hardware sync failed: ${err.message}`, 'warning');
            }
        } else {
            this.showNotification(`Program initialized to defaults (${partLabel}).`, 'info');
        }
    }

    _applySyntheticPatchVariation(nextProg, label, actionVerb) {
        const canSync = this.midi.liveSync && this.isConnectionGood;
        this.replacePartWithRawData(this.activeSlot, nextProg.rawData, label, {
            sendToHardware: false,
            syncStatus: canSync ? 'synced' : 'modified',
            source: 'randomize'
        });

        if (canSync) {
            try {
                this.midi.sendProgram(this.activeTimbre, this.activeSlot);
                this.showNotification(`${actionVerb} patch and synced with hardware.`, 'success');
            } catch (err) {
                this.showNotification(`${actionVerb} patch, but hardware sync failed: ${err.message}`, 'warning');
            }
        } else {
            this.showNotification(`${actionVerb} patch (${this.activeSlot === 0 ? 'Part A' : 'Part B'}).`, 'info');
        }
    }

    randomizeActivePart(rng = Math.random) {
        const nextProg = this.activeTimbre.clone();
        if (typeof SECTION_DEFINITIONS !== 'undefined') {
            for (const [sectionType, def] of Object.entries(SECTION_DEFINITIONS)) {
                if (typeof def.randomize !== 'function' || sectionType === 'lfo_group' || sectionType === 'mtx_group') {
                    continue;
                }
                for (let idx = 1; idx <= def.count; idx++) {
                    if (sectionType === 'mtx' && idx > 4) {
                        nextProg.setValue(`MTX${idx}_SRC`, 0);
                        nextProg.setValue(`MTX${idx}_DST`, 0);
                        nextProg.setValue(`MTX${idx}_AMT`, 128);
                        continue;
                    }
                    const vals = def.randomize(nextProg, idx);
                    for (const [k, v] of Object.entries(vals)) {
                        nextProg.setValue(k, v);
                    }
                }
            }
        }
        // Keep core playability and safety bounds intact
        nextProg.setValue('LAY_MASTER_VOLUME', this.activeTimbre.getValue('LAY_MASTER_VOLUME'));
        nextProg.setValue('OSC1_TUNE', 64);
        nextProg.setValue('MIX_OSC1', Math.max(72, nextProg.getValue('MIX_OSC1')));
        nextProg.setValue('FILTER_FREQ', Math.max(48, nextProg.getValue('FILTER_FREQ')));
        nextProg.setValue('ENV1_ATK', Math.min(55, nextProg.getValue('ENV1_ATK')));
        if (nextProg.getValue('ENV1_SUS') < 48 && nextProg.getValue('ENV1_DCY') < 48) {
            nextProg.setValue('ENV1_SUS', 96);
        }
        nextProg.setValue('VCE_DETUNE', Math.floor(rng() * 48));
        nextProg.setValue('VCE_DETUNE_OSC', Math.floor(rng() * 40));
        nextProg.setValue('VCE_PAN_SPREAD', Math.floor(rng() * 80));

        const partLabel = `Part ${this.activeSlot === 0 ? 'A' : 'B'}`;
        this._applySyntheticPatchVariation(nextProg, `Randomize ${partLabel}`, 'Randomized');
        return nextProg;
    }

    mutateActivePart(fraction = 0.15, rng = Math.random) {
        const nextProg = this.activeTimbre.clone();
        const skipKeys = new Set([
            'LAY_MASTER_VOLUME', 'LAY_TEMPO',
            'VCE_PBRANGE_DOWN', 'VCE_PBRANGE_UP',
            'OSC1_TUNE', 'OSC2_TUNE', 'OSC3_TUNE'
        ]);
        const prefixAllowed = /^(OSC\d_(?:SHAPE|FINETUNE)|MIX_|FILTER_(?:FREQ|RESO|ENV2|TRACKING|FM)|ENV\d_(?:ATK|DCY|SUS|REL|VCA_VEL_SENS|FLT_VEL_SENS)|VCE_(?:DETUNE|DETUNE_OSC|PAN_SPREAD|GLIDE)|LAG_AMT1|MORPH_KNOB|DLY_PARAM[123]|REV_PARAM[123]|IFX_EQ)$/;

        const mutateKey = (key) => {
            const def = typeof PARAM_MAP !== 'undefined' ? PARAM_MAP.get(key) : null;
            if (!def || def.values) return false;
            const min = def.min ?? 0;
            const max = def.max ?? 127;
            const span = Math.max(1, Math.round((max - min) * fraction));
            const cur = nextProg.getValue(key);
            const delta = Math.round((rng() * 2 - 1) * span);
            if (delta === 0) return false;
            const next = Math.min(max, Math.max(min, cur + delta));
            if (next === cur) return false;
            nextProg.setValue(key, next);
            return true;
        };

        let changed = 0;
        if (typeof MM2_PARAMETERS !== 'undefined') {
            for (const def of MM2_PARAMETERS) {
                if (skipKeys.has(def.key)) continue;
                if (prefixAllowed.test(def.key)) {
                    if (mutateKey(def.key)) changed++;
                } else if (/^MTX(\d+)_AMT$/.test(def.key)) {
                    const slot = def.key.match(/^MTX(\d+)_AMT$/)[1];
                    if (nextProg.getValue(`MTX${slot}_SRC`) > 0 && nextProg.getValue(`MTX${slot}_DST`) > 0) {
                        if (mutateKey(def.key)) changed++;
                    }
                }
            }
        }
        if (changed === 0) {
            const curFreq = nextProg.getValue('FILTER_FREQ');
            nextProg.setValue('FILTER_FREQ', curFreq > 128 ? curFreq - 8 : curFreq + 8);
        }

        const partLabel = `Part ${this.activeSlot === 0 ? 'A' : 'B'}`;
        this._applySyntheticPatchVariation(nextProg, `Mutate ${partLabel}`, 'Mutated');
        return nextProg;
    }

    exportPartSysEx(slot = this.activeSlot) {
        const idx = slot === 1 ? 1 : 0;
        const timbre = this.getTimbre(idx);
        if (!timbre || !this.librarian) return false;
        this.librarian.exportProgramFile(timbre);
        if (this._savedSnapshots) {
            this._savedSnapshots[idx] = timbre.clone();
        }
        this.updatePartDirtyUI();
        return true;
    }

    addPartToBank(slot = this.activeSlot, { notify = true } = {}) {
        const idx = slot === 1 ? 1 : 0;
        const timbre = this.getTimbre(idx);
        if (!timbre) return null;
        const prog = timbre.clone();
        const bank = this.librarian.activeBank;
        if (!bank) {
            this.showNotification('No active bank found in Librarian.', 'error');
            return null;
        }
        bank.addProgram(prog);
        this.librarian.saveAllBanks();
        if (this._savedSnapshots) {
            this._savedSnapshots[idx] = timbre.clone();
        }
        this.updatePartDirtyUI();
        if (notify) {
            this.showNotification(`Stored "${prog.name}" in bank "${bank.name}" (Slot ${bank.length})`, 'success');
        }
        return { prog, bank };
    }

    addActivePartToBank() {
        return this.addPartToBank(this.activeSlot);
    }

    copyActivePartToOther() {
        const targetSlot = this.activeSlot === 0 ? 1 : 0;
        const srcLabel = this.activeSlot === 0 ? 'A' : 'B';
        const dstLabel = targetSlot === 1 ? 'B' : 'A';
        this.replacePartWithRawData(targetSlot, this.activeTimbre.rawData, `Copy Part ${srcLabel} → Part ${dstLabel}`, {
            sendToHardware: false,
            syncStatus: null,
            source: 'copy',
            setOriginalSnapshot: true
        });
        this.showNotification(`Copied Part ${srcLabel} "${this.activeTimbre.name}" to Part ${dstLabel}`, 'success');
    }

    _setupProgramActionButtons() {
        const btnFetch = document.getElementById('btn-prog-fetch');
        if (btnFetch) {
            btnFetch.onclick = () => {
                if (!this.isConnectionGood || (this.midi && this.midi.liveSync)) return;
                this.fetchActiveProgram();
            };
        }

        const btnUndo = document.getElementById('btn-prog-undo');
        if (btnUndo) {
            this._bindClickAndHold(btnUndo, {
                onClick: () => this.undo(),
                onHold: () => this._showHistoryMenu(false, btnUndo)
            });
        }

        const btnRedo = document.getElementById('btn-prog-redo');
        if (btnRedo) {
            this._bindClickAndHold(btnRedo, {
                onClick: () => this.redo(),
                onHold: () => this._showHistoryMenu(true, btnRedo)
            });
        }

        this.wireMemoryAndPartDragDrop();
        this.updateMemoryUI();

        const btnCompare = document.getElementById('btn-prog-compare');
        if (btnCompare) btnCompare.onclick = () => this.toggleCompare();

        const btnInit = document.getElementById('btn-prog-init');
        if (btnInit) btnInit.onclick = () => this.initActivePart();

        const btnRandomize = document.getElementById('btn-prog-randomize');
        if (btnRandomize) btnRandomize.onclick = () => this.randomizeActivePart();

        const btnMutate = document.getElementById('btn-prog-mutate');
        if (btnMutate) btnMutate.onclick = () => this.mutateActivePart();

        const btnPush = document.getElementById('btn-prog-push');
        if (btnPush) {
            btnPush.onclick = () => {
                if (!this.isConnectionGood || (this.midi && this.midi.liveSync)) return;
                this.confirmAndSendProgram();
            };
        }

        const btnAddToLib = document.getElementById('btn-prog-add-to-lib');
        if (btnAddToLib) btnAddToLib.onclick = () => this.addActivePartToBank();

        const btnCopyOther = document.getElementById('btn-prog-copy-other');
        if (btnCopyOther) btnCopyOther.onclick = () => this.copyActivePartToOther();
    }

    _setDialogText(textMap) {
        if (!textMap) return;
        for (const [id, text] of Object.entries(textMap)) {
            if (text === undefined) continue;
            const el = document.getElementById(id);
            if (el) el.textContent = text;
        }
    }

    _openDialog(dialogId, setupFn = null, cleanupFn = null, textMap = null) {
        if (typeof document === 'undefined') {
            if (cleanupFn) cleanupFn();
            return Promise.resolve(null);
        }
        const dialog = document.getElementById(dialogId);
        if (!dialog || typeof dialog.showModal !== 'function' || dialog.open) {
            if (cleanupFn) cleanupFn();
            return Promise.resolve(null);
        }
        this._setDialogText(textMap);
        if (setupFn) setupFn(dialog);

        return new Promise((resolve) => {
            const onClose = () => {
                dialog.removeEventListener('close', onClose);
                const returnValue = dialog.returnValue || null;
                dialog.returnValue = '';
                if (cleanupFn) cleanupFn();
                resolve(returnValue);
            };
            dialog.addEventListener('close', onClose);
            try {
                dialog.returnValue = '';
                dialog.showModal();
            } catch (e) {
                dialog.removeEventListener('close', onClose);
                if (cleanupFn) cleanupFn();
                resolve(null);
            }
        });
    }

    _sendActiveProgramToHardware() {
        try {
            if (this._canUseV31SysEx() && typeof this.midi.sendAddressedProgram === 'function') {
                const targetSlot = this.activeSlot;
                const sentProg = this.activeTimbre;
                this._setOriginalSnapshot(targetSlot, sentProg);
                this.updateSyncStatus(this.syncIdleStatus);
                this.midi.sendAddressedProgram(sentProg, targetSlot).then((res) => {
                    if (res && !res.ok) {
                        this.updateSyncStatus('modified');
                        this.updateConnectionStatus();
                        const detail = res.code === STATUS_BUSY
                            ? 'Hardware is busy (finish any active panel preview first).'
                            : `Hardware returned ${res.name || 'ERROR'}.`;
                        this.showNotification(`Transfer blocked: ${detail}`, 'warning');
                    }
                });
                return true;
            }
            this.midi.sendProgram(this.activeTimbre, this.activeSlot, true);
            this._setOriginalSnapshot(this.activeSlot, this.activeTimbre);
            this.updateSyncStatus(this.syncIdleStatus);
            return true;
        } catch (err) {
            this.updateSyncStatus('failed');
            this.midi.markHardwareResponsive(false);
            this.updateConnectionStatus();
            this.showNotification('Failed to send program: ' + err.message, 'error');
            return false;
        }
    }

    async confirmAndSendProgram() {
        if (!this.midi.outPort) {
            this.showNotification('No MIDI Output port is selected. Please open MIDI Settings and select the port where MicroMonsta 2 is connected.', 'error');
            this.switchView('settings');
            return false;
        }

        if (this.isUnsupportedFirmware) {
            this._promptUnsupportedFirmware();
            return false;
        }

        const slotLabel = this.activeSlot === 0 ? 'Layer A' : 'Layer B';
        const progName = this.activeTimbre.name;

        const confirmed = await this._promptPushConfirm(progName, slotLabel, this.midi.outPort.name);
        if (!confirmed) return false;

        const sent = this._sendActiveProgramToHardware();
        if (sent) {
            this.showNotification(`Successfully sent "${progName}" to MM2 ${slotLabel}`, 'success');
        }
        return sent;
    }

    async _promptPushConfirm(progName, slotLabel, portName) {
        const result = await this._openDialog('push-confirm-dialog', null, null, {
            'push-confirm-desc': `Send program "${progName}" to MicroMonsta 2 (${slotLabel}) via port "${portName}"? This will overwrite the active edit buffer on the synth.`
        });
        return result === 'confirm';
    }

    _updateSyncActionDialogState() {
        if (typeof document === 'undefined') return;
        const fetchBtn = document.getElementById('sync-action-fetch-btn');
        const pushBtn = document.getElementById('sync-action-push-btn');
        const statusEl = document.getElementById('sync-action-status');
        const ready = !this._syncActionRequireVerified || this.isConnectionGood;

        if (fetchBtn) {
            fetchBtn.disabled = !ready;
            fetchBtn.title = ready ? '' : 'Waiting for MicroMonsta 2 hardware to respond';
        }
        if (pushBtn) {
            const blockedOutdated = !!this.isUnsupportedFirmware;
            pushBtn.disabled = !ready || blockedOutdated;
            pushBtn.title = blockedOutdated
                ? 'Update firmware to v3.1 or newer before pushing to hardware'
                : (ready ? '' : 'Waiting for MicroMonsta 2 hardware to respond');
        }
        if (statusEl) {
            if (!this._syncActionRequireVerified) {
                statusEl.style.display = 'none';
                statusEl.textContent = '';
                statusEl.className = 'dialog-status';
            } else if (!this.isConnectionGood) {
                statusEl.style.display = '';
                if (this.midi && this.midi.hardwareResponsive === false) {
                    statusEl.textContent = 'MicroMonsta 2 did not respond yet. Check power/MIDI cables or click Ignore.';
                    statusEl.className = 'dialog-status warning';
                } else {
                    statusEl.textContent = 'Waiting for MicroMonsta 2 hardware to finish booting and respond...';
                    statusEl.className = 'dialog-status waiting';
                }
            } else {
                statusEl.style.display = '';
                statusEl.textContent = 'MicroMonsta 2 hardware is ready.';
                statusEl.className = 'dialog-status ready';
            }
        }
    }

    promptSyncAction({ title, description, fetchDetail, pushDetail, ignoreLabel = 'Ignore', requireVerified = false, showLiveSyncOption = false } = {}) {
        this._syncActionRequireVerified = !!requireVerified;
        return this._openDialog(
            'sync-action-dialog',
            () => {
                this._updateSyncActionDialogState();
                const row = document.getElementById('sync-action-live-sync-row');
                const chk = document.getElementById('sync-action-live-sync-chk');
                if (row) row.style.display = showLiveSyncOption ? '' : 'none';
                if (chk) {
                    chk.checked = !!this.autoLiveSyncOnConnect;
                    chk.onchange = showLiveSyncOption
                        ? () => this.setAutoLiveSyncOnConnect(chk.checked)
                        : null;
                }
            },
            () => {
                this._syncActionRequireVerified = false;
                const row = document.getElementById('sync-action-live-sync-row');
                const chk = document.getElementById('sync-action-live-sync-chk');
                if (row) row.style.display = 'none';
                if (chk) chk.onchange = null;
            },
            {
                'sync-action-title': title,
                'sync-action-desc': description,
                'sync-action-fetch-detail': fetchDetail,
                'sync-action-push-detail': pushDetail,
                'sync-action-ignore-btn': ignoreLabel
            }
        );
    }

    async _checkHardwareAlreadyInSync() {
        if (!this.midi || this.midi.hardwareResponsive !== true || !this.midi.inPort || !this.midi.outPort) {
            return false;
        }
        if (this._canUseV31SysEx()) {
            const activeRam = await this.midi.queryActiveRamState(1500);
            if (!activeRam || !activeRam.partA || !programsMatch(activeRam.partA.rawBytes, this.timbreA)) {
                return false;
            }
            const nextMode = this._modeNameFromSystemMode(activeRam.systemMode);
            if (nextMode !== 'monotimbral') {
                if (this.synthTimbralMode === 'monotimbral') {
                    this.setTimbralMode(nextMode);
                }
                if (!activeRam.partB || !programsMatch(activeRam.partB.rawBytes, this.timbreB)) {
                    return false;
                }
            } else if (this.synthTimbralMode !== 'monotimbral') {
                return false;
            }
            this.timbreA.setHardwareAddress(activeRam.partA.bank ?? 0, activeRam.partA.program ?? 0);
            this._setOriginalSnapshot(0, this.timbreA);
            if (activeRam.partB) {
                this.timbreB.setHardwareAddress(activeRam.partB.bank ?? 0, activeRam.partB.program ?? 0);
                this._setOriginalSnapshot(1, this.timbreB);
            }
            this.updateSyncStatus(this.syncIdleStatus);
            this.updateConnectionStatus();
            this.showNotification('MicroMonsta 2 reconnected (already in sync)', 'success');
            return true;
        }
        if (typeof this.midi.requestProgramDump !== 'function') {
            return false;
        }
        const partA = await this.midi.requestProgramDump(0, { timeoutMs: 2000 });
        if (!partA || !programsMatch(partA.program, this.timbreA)) return false;

        const partB = await this.midi.requestProgramDump(1, { timeoutMs: this.modeProbeTimeoutMs });
        let partBMatches = false;
        if (partB) {
            if (this.synthTimbralMode === 'monotimbral') {
                this.setTimbralMode('bitimbral');
            }
            partBMatches = programsMatch(partB.program, this.timbreB);
        } else {
            partBMatches = this.synthTimbralMode === 'monotimbral';
        }
        if (!partBMatches) return false;

        this._setOriginalSnapshot(0, this.timbreA);
        if (partB) {
            this._setOriginalSnapshot(1, this.timbreB);
        }
        this.updateSyncStatus(this.syncIdleStatus);
        this.updateConnectionStatus();
        this.showNotification('MicroMonsta 2 reconnected (already in sync)', 'success');
        return true;
    }

    async promptReconnectSync({ isReconnect = true, portName = '' } = {}) {
        if (typeof document === 'undefined') return;
        if (this._isPromptingSync) return;
        this._isPromptingSync = true;

        try {
            const canCheckSync = isReconnect &&
                this.midi &&
                this.midi.hardwareResponsive === true &&
                typeof this.midi.requestProgramDump === 'function' &&
                this.midi.inPort &&
                this.midi.outPort;
            if (canCheckSync && (await this._checkHardwareAlreadyInSync())) {
                return;
            }

            const portSuffix = portName ? ` (${portName})` : '';
            const choice = await this.promptSyncAction({
                title: isReconnect ? 'MicroMonsta 2 Reconnected' : 'MicroMonsta 2 Connected',
                description: isReconnect
                    ? `Communication with your MicroMonsta 2 synthesizer${portSuffix} has been restored. Choose whether to fetch parameters from the hardware, push this editor's parameters to the synth, or ignore:`
                    : `Connected to your MicroMonsta 2 synthesizer${portSuffix}. Choose whether to fetch parameters from the hardware, push this editor's parameters to the synth, or ignore:`,
                fetchDetail: 'Reads active edit buffer settings from the synth hardware into Part A and Part B.',
                pushDetail: 'Transmits current patch parameters in the editor to the synth hardware.',
                requireVerified: true,
                showLiveSyncOption: true
            });

            if (choice === 'fetch') {
                if (this.autoLiveSyncOnConnect) {
                    this._enableLiveSyncOnFetch = true;
                }
                this.fetchActiveProgram(0, { probe: 'load' });
            } else if (choice === 'push') {
                this.showNotification('Pushing patch settings from editor to MM2...', 'info');
                this.pushAllPartsToHardware({ enableLiveSync: this.autoLiveSyncOnConnect });
                if (this.midi && this.midi.inPort && this.midi.outPort) {
                    setTimeout(() => this._probeIfNeeded(2500), 200);
                }
            } else if (choice === 'ignore') {
                this._probeIfNeeded(2500);
            } else if (choice === null) {
                this._probeIfNeeded(2500);
                this.showNotification(isReconnect ? 'MicroMonsta 2 reconnected!' : 'MicroMonsta 2 connected!', 'success');
            }
        } finally {
            setTimeout(() => {
                this._isPromptingSync = false;
            }, 300);
        }
    }

    pushAllPartsToHardware({ enableLiveSync = false } = {}) {
        if (!this.midi.outPort) {
            this.showNotification('No MIDI Output port selected.', 'error');
            return;
        }
        if (this._canUseV31SysEx() && this.synthTimbralMode === 'combi' && typeof this.midi.sendCombiState === 'function') {
            (async () => {
                try {
                    const res = await this.midi.sendCombiState({
                        combi: this.combiState ? this.combiState.combi : 0,
                        common: this.combiState || {},
                        partA: this.timbreA,
                        partB: this.timbreB
                    });
                    if (!res || !res.ok) {
                        this.updateSyncStatus('modified');
                        this.showNotification(`Push failed for COMBI (${res ? res.name : 'ERROR'}).`, 'warning');
                        return;
                    }
                    this._setOriginalSnapshot(0, this.timbreA);
                    this._setOriginalSnapshot(1, this.timbreB);
                    if (enableLiveSync) {
                        this._setLiveSyncState(true);
                    }
                    this.updateSyncStatus(this.syncIdleStatus);
                    this.showNotification(
                        enableLiveSync ? 'Live Sync ENABLED (Pushed COMBI to MM2)' : 'Successfully pushed COMBI to MicroMonsta 2!',
                        'success'
                    );
                } catch (err) {
                    this.showNotification('Failed to push COMBI: ' + err.message, 'error');
                }
            })();
            return;
        }
        if (this._canUseV31SysEx() && typeof this.midi.sendAddressedProgram === 'function') {
            (async () => {
                try {
                    const resA = await this.midi.sendAddressedProgram(this.timbreA, 0);
                    if (!resA || !resA.ok) {
                        this.updateSyncStatus('modified');
                        this.showNotification(`Push failed for Part A (${resA ? resA.name : 'ERROR'}).`, 'warning');
                        return;
                    }
                    this._setOriginalSnapshot(0, this.timbreA);
                    if (this.synthTimbralMode !== 'monotimbral') {
                        const resB = await this.midi.sendAddressedProgram(this.timbreB, 1);
                        if (!resB || !resB.ok) {
                            this.updateSyncStatus('modified');
                            this.showNotification(`Push failed for Part B (${resB ? resB.name : 'ERROR'}).`, 'warning');
                            return;
                        }
                        this._setOriginalSnapshot(1, this.timbreB);
                    }
                    if (enableLiveSync) {
                        this._setLiveSyncState(true);
                    }
                    this.updateSyncStatus(this.syncIdleStatus);
                    this.showNotification(
                        enableLiveSync ? 'Live Sync ENABLED (Pushed settings to MM2)' : 'Successfully pushed settings to MicroMonsta 2!',
                        'success'
                    );
                } catch (err) {
                    this.showNotification('Failed to push settings: ' + err.message, 'error');
                }
            })();
            return;
        }
        try {
            // Send Part A
            this.midi.sendProgram(this.timbreA, 0);
            this._setOriginalSnapshot(0, this.timbreA);
            // Send Part B if bitimbral/combi
            if (this.synthTimbralMode !== 'monotimbral') {
                setTimeout(() => {
                    try {
                        this.midi.sendProgram(this.timbreB, 1);
                        this._setOriginalSnapshot(1, this.timbreB);
                    } catch (e) {
                        console.warn('Failed to send Part B:', e);
                    }
                }, 100);
            }
            if (enableLiveSync) {
                this._setLiveSyncState(true);
            }
            this.updateSyncStatus(this.syncIdleStatus);
            this.showNotification(
                enableLiveSync ? 'Live Sync ENABLED (Pushed settings to MM2)' : 'Successfully pushed settings to MicroMonsta 2!',
                'success'
            );
        } catch (err) {
            this.showNotification('Failed to push settings: ' + err.message, 'error');
        }
    }

    buildLibrarianUI() { return this.librarianUI.buildLibrarianUI(); }
    _wireLibrarianFilters() { return this.librarianUI._wireLibrarianFilters(); }
    _clearBankInsertMarkers() { return this.librarianUI._clearBankInsertMarkers(); }
    _updateBankInsertIndicator(fromIndex, clientX) { return this.librarianUI._updateBankInsertIndicator(fromIndex, clientX); }
    _wireBankTabReorderAndDuplicate(bankTabsContainer) { return this.librarianUI._wireBankTabReorderAndDuplicate(bankTabsContainer); }
    _wireLibrarianToolbarActions() { return this.librarianUI._wireLibrarianToolbarActions(); }
    startInlineBankRename(index, tabTitle, tab) { return this.librarianUI.startInlineBankRename(index, tabTitle, tab); }
    deleteBank(index = this.librarian.activeBankIndex) { return this.librarianUI.deleteBank(index); }

    async _choiceDialog({ title, description, confirmLabel = 'Confirm', confirmClass = 'btn-danger', altLabel = null, altClass = 'btn-primary' }) {
        return this._openDialog('app-confirm-dialog', () => {
            const okBtn = document.getElementById('app-confirm-ok-btn');
            if (okBtn) {
                okBtn.textContent = confirmLabel;
                okBtn.className = `btn ${confirmClass}`;
            }
            const altBtn = document.getElementById('app-confirm-alt-btn');
            if (altBtn) {
                if (altLabel) {
                    altBtn.textContent = altLabel;
                    altBtn.className = `btn ${altClass}`;
                    altBtn.style.display = '';
                } else {
                    altBtn.textContent = '';
                    altBtn.style.display = 'none';
                }
            }
        }, () => {
            const altBtn = document.getElementById('app-confirm-alt-btn');
            if (altBtn) {
                altBtn.textContent = '';
                altBtn.style.display = 'none';
            }
        }, {
            'app-confirm-title': title,
            'app-confirm-desc': description
        });
    }

    async _confirmDialog(options) {
        return (await this._choiceDialog(options)) === 'confirm';
    }

    async _alertDialog({ title, description }) {
        await this._openDialog('app-alert-dialog', null, null, {
            'app-alert-title': title,
            'app-alert-desc': description
        });
    }

    async _promptInitPatch(partLabel, patchName, liveSyncNote = '') {
        const result = await this._openDialog('init-patch-dialog', null, null, {
            'init-patch-desc': `Reset ${partLabel} (${patchName}) to default INIT values${liveSyncNote}?`
        });
        return result === 'confirm';
    }

    async _promptDeleteBank(bankName, patchNote) {
        const result = await this._openDialog('delete-bank-dialog', null, null, {
            'delete-bank-desc': `Delete bank "${bankName}"${patchNote}? This cannot be undone.`
        });
        return result === 'confirm';
    }

    async _promptPartBMonotimbralWarning(partBName) {
        return this._openDialog('part-b-monotimbral-dialog', null, null, {
            'part-b-monotimbral-desc': `MicroMonsta 2 did not respond for Part B because the hardware is currently in Monotimbral mode. Switching the editor to Monotimbral mode will return to Part A and hide Part B. Choose what to do with Part B ("${partBName}"):`
        });
    }

    async _handlePartBMonotimbralDetected(restoreSyncStatus) {
        if (this._isPromptingPartBMono) return;
        this._enableLiveSyncOnFetch = false;
        const safeSyncStatus = (restoreSyncStatus && restoreSyncStatus !== 'fetching' && restoreSyncStatus !== 'failed')
            ? restoreSyncStatus
            : this.syncIdleStatus;

        if (this.activeSlot !== 1 || this.synthTimbralMode === 'monotimbral') {
            this.setTimbralMode('monotimbral');
            this.updateSyncStatus(safeSyncStatus);
            return;
        }

        this._isPromptingPartBMono = true;
        try {
            const partBName = this.timbreB ? this.timbreB.name : 'INIT';
            const choice = await this._promptPartBMonotimbralWarning(partBName);

            if (choice === 'save') {
                if (this.isComparing) this.toggleCompare(false);
                this.resetSoloMute({ restore: true });
                this.resetMatrixBypass({ restore: true });
                this.exportPartSysEx(1);
                this.setTimbralMode('monotimbral');
                this.updateSyncStatus(safeSyncStatus);
                this.showNotification(`Saved Part B "${partBName}" as .syx and switched to Monotimbral mode.`, 'success');
            } else if (choice === 'store') {
                if (this.isComparing) this.toggleCompare(false);
                this.resetSoloMute({ restore: true });
                this.resetMatrixBypass({ restore: true });
                const stored = this.addPartToBank(1, { notify: false });
                if (!stored) {
                    this.updateSyncStatus(safeSyncStatus);
                    return;
                }
                this.setTimbralMode('monotimbral');
                this.updateSyncStatus(safeSyncStatus);
                this.showNotification(`Stored Part B "${stored.prog.name}" in bank "${stored.bank.name}" (Slot ${stored.bank.length}) and switched to Monotimbral mode.`, 'success');
            } else if (choice === 'nothing') {
                if (this.isComparing) this.toggleCompare(false);
                this.resetMatrixBypass();
                this.setTimbralMode('monotimbral');
                this.updateSyncStatus(safeSyncStatus);
                this.showNotification('Hardware is in Monotimbral mode. Switched editor to Part A.', 'info');
            } else {
                this.updateSyncStatus(safeSyncStatus);
                this.showNotification('Fetch aborted. Remaining on Part B.', 'info');
            }
        } finally {
            this._isPromptingPartBMono = false;
        }
    }

    renderLibrarianBank() { return this.librarianUI.renderLibrarianBank(); }
    _renderBankTabs(bankTabs) { return this.librarianUI._renderBankTabs(bankTabs); }
    _updateDuplicateBadge(bank) { return this.librarianUI._updateDuplicateBadge(bank); }
    _filterVisiblePrograms(bank) { return this.librarianUI._filterVisiblePrograms(bank); }
    _createLibrarianDragController(activeBank, progList) { return this.librarianUI._createLibrarianDragController(activeBank, progList); }
    _createProgramRow(program, originalIndex, ctx) { return this.librarianUI._createProgramRow(program, originalIndex, ctx); }
    showDuplicateModal() { return this.librarianUI.showDuplicateModal(); }

    _handlePortSelection(type, portId) {
        const isInput = type === 'Input';
        const prevPort = isInput ? this.midi.inPort : this.midi.outPort;
        const prevPortId = prevPort ? prevPort.id : '';

        if (isInput) {
            this.midi.setInputPort(portId);
        } else {
            this.midi.setOutputPort(portId);
        }

        const nextPort = isInput ? this.midi.inPort : this.midi.outPort;
        const otherPort = isInput ? this.midi.outPort : this.midi.inPort;
        if (nextPort && nextPort.id !== prevPortId && otherPort) {
            this._pendingPortTest = { type, name: nextPort.name };
            this.midi.probeHardware(2500);
        }
    }

    _bindSettingsToggle(id, initial, onToggle) {
        const chk = document.getElementById(id);
        if (!chk) return;
        chk.checked = !!initial;
        chk.onchange = () => {
            onToggle(chk.checked);
        };
    }

    buildSettingsUI() {
        if (typeof document === 'undefined') return;
        const selIn = document.getElementById('settings-midi-in');
        const selOut = document.getElementById('settings-midi-out');
        const btnReconnect = document.getElementById('btn-reconnect-midi');
        const btnProbe = document.getElementById('btn-probe-hardware');

        this.updateSettingsPortLists();
        this.updateMidiPermissionUI();

        if (btnProbe) {
            btnProbe.onclick = () => {
                if (!this.midi.inPort || !this.midi.outPort) {
                    this.showNotification('Please select both MIDI Input and Output ports first.', 'warning');
                    return;
                }
                this._hasAttemptedFwProbe = false;
                this._manualProbePending = true;
                this.showNotification(`Testing MM2 connection on ${this.midi.outPort.name}...`, 'info');
                this.midi.probeHardware(2500);
            };
        }

        const btnEnableFb = document.getElementById('btn-enable-hw-feedback');
        if (btnEnableFb) {
            btnEnableFb.onclick = async () => {
                if (!this.midi || !this.midi.outPort || this.isUnsupportedFirmware) return;
                const res = await this.midi.setHardwareMidiFeedback(3);
                this.updateSettingsTelemetry();
                if (res && res.midiFeedback === 3) {
                    this.showNotification('Hardware MIDI feedback set to NRPN + SysEx.', 'success');
                } else {
                    this.showNotification('Sent NRPN + SysEx feedback setting to MicroMonsta 2.', 'info');
                }
            };
        }

        if (btnReconnect) {
            btnReconnect.onclick = async () => {
                this.showNotification('Scanning for Web MIDI devices...', 'info');
                const ok = await this.midi.reconnect();
                this._refreshMidiUI();
                if (ok) {
                    this._probeIfNeeded();
                    this.showNotification('Web MIDI reconnected.', 'success');
                } else {
                    this.showNotification('Web MIDI connection failed. Check browser permissions.', 'error');
                }
            };
        }

        if (selIn) {
            selIn.onchange = () => this._handlePortSelection('Input', selIn.value);
        }
        if (selOut) {
            selOut.onchange = () => this._handlePortSelection('Output', selOut.value);
        }

        const undoInput = document.getElementById('settings-undo-levels');
        if (undoInput) {
            undoInput.value = this.maxHistory;
            undoInput.onchange = () => this.setUndoLevels(undoInput.value);
            undoInput.oninput = () => {
                const val = parseInt(undoInput.value, 10);
                if (!isNaN(val) && val >= 1 && val <= 100) {
                    this.setUndoLevels(val);
                }
            };
        }

        const wtUndoInput = document.getElementById('settings-wt-undo-levels');
        if (wtUndoInput) {
            wtUndoInput.value = this.maxWtHistory;
            wtUndoInput.onchange = () => this.setWtUndoLevels(wtUndoInput.value);
            wtUndoInput.oninput = () => {
                const val = parseInt(wtUndoInput.value, 10);
                if (!isNaN(val) && val >= 1 && val <= 100) {
                    this.setWtUndoLevels(val);
                }
            };
        }

        this._bindSettingsToggle(
            'settings-periodic-check',
            this.midi.periodicCheck,
            (checked) => this.midi.setPeriodicCheck(checked)
        );

        if (this.tabSync) {
            this._bindSettingsToggle(
                'settings-tab-sync',
                this.tabSync.enabled,
                (checked) => this.tabSync.setEnabled(checked)
            );
        }

        this._bindSettingsToggle(
            'settings-kbd-scale-degree',
            this.keyboardScaleDegreeMode,
            (checked) => this.setKeyboardScaleDegreeMode(checked)
        );

        this._bindSettingsToggle(
            'settings-auto-live-sync',
            this.autoLiveSyncOnConnect,
            (checked) => this.setAutoLiveSyncOnConnect(checked)
        );

        const selColorScheme = document.getElementById('settings-color-scheme');
        if (selColorScheme) {
            this.updateColorSchemeUI();
            selColorScheme.onchange = () => this.setColorScheme(selColorScheme.value);
        }

        const btnMemSave = document.getElementById('btn-memories-save');
        if (btnMemSave) {
            btnMemSave.onclick = () => this.downloadMemoriesBackup();
        }
        const btnMemLoad = document.getElementById('btn-memories-load');
        const inputMemLoad = document.getElementById('input-memories-load');
        if (btnMemLoad && inputMemLoad) {
            btnMemLoad.onclick = () => inputMemLoad.click();
            inputMemLoad.onchange = async () => {
                const file = inputMemLoad.files && inputMemLoad.files[0];
                try {
                    if (file) await this.importMemoriesBackupFile(file);
                } finally {
                    inputMemLoad.value = '';
                }
            };
        }
        const btnMemReset = document.getElementById('btn-memories-reset');
        if (btnMemReset) {
            btnMemReset.onclick = () => this.confirmResetAllMemories();
        }

        const settingsVer = document.getElementById('settings-app-version');
        if (settingsVer) {
            settingsVer.textContent = `v${App.VERSION}`;
        }

        const headerGithub = document.getElementById('header-github-link');
        if (headerGithub) {
            headerGithub.title = `MonstaMate v${App.VERSION} on GitHub`;
        }

        this.buildHardwareSystemUI();
        this.updateSettingsTelemetry();
        this._updateFirmwareBadge();
    }

    buildHardwareSystemUI() {
        if (typeof document === 'undefined' || typeof SYSTEM_PARAMETERS === 'undefined') return;
        const container = document.getElementById('hardware-system-fields');
        if (!container) return;
        container.innerHTML = '';

        const btnRefresh = document.getElementById('btn-refresh-hw-system');
        if (btnRefresh) {
            btnRefresh.onclick = async () => {
                if (!this.midi || !this.midi.inPort || !this.midi.outPort) {
                    this.showNotification('Connect MicroMonsta 2 ports first.', 'warning');
                    return;
                }
                const res = await this.midi.querySystemSettings(500, { autoSyncChannel: true });
                this.updateSettingsTelemetry();
                if (res) {
                    this.showNotification('Refreshed hardware SYSTEM settings.', 'success');
                } else {
                    this.showNotification('Failed to read hardware SYSTEM settings.', 'warning');
                }
            };
        }

        for (const def of SYSTEM_PARAMETERS) {
            const row = document.createElement('div');
            row.className = 'settings-system-field';
            const lbl = document.createElement('label');
            lbl.setAttribute('for', `hw-sys-${def.field}`);
            lbl.textContent = def.label;
            row.appendChild(lbl);

            let input;
            if (def.values || def.assignLookup) {
                input = document.createElement('select');
                input.className = 'control-select settings-control';
                const opts = def.assignLookup && typeof LOOKUPS !== 'undefined'
                    ? LOOKUPS.assignTargets.slice(1, 60)
                    : (def.values || []);
                opts.forEach((optText, i) => {
                    const opt = document.createElement('option');
                    const val = def.assignLookup ? i + 1 : i;
                    opt.value = String(val);
                    opt.textContent = String(optText);
                    input.appendChild(opt);
                });
            } else {
                input = document.createElement('input');
                input.type = 'number';
                input.className = 'control-input settings-control';
                const off = def.offset || 0;
                input.min = String(def.min + off);
                input.max = String(def.max + off);
            }
            input.id = `hw-sys-${def.field}`;
            input.setAttribute('data-sys-field', def.field);
            input.onchange = async () => {
                if (!this.midi || !this.isConnectionGood || this.isUnsupportedFirmware) return;
                const parsed = parseInt(input.value, 10);
                if (isNaN(parsed)) return;
                const off = (!def.values && !def.assignLookup) ? (def.offset || 0) : 0;
                const rawVal = Math.max(def.min, Math.min(def.max, parsed - off));
                const ok = this.midi.sendSystemNrpn(def.key, rawVal);
                this.updateSettingsTelemetry();
                if (ok && def.nrpn === 2048 && this._canUseV31SysEx()) {
                    const activeRam = await this.midi.queryActiveRamState(800);
                    if (activeRam) {
                        this._handlePanelStateNotification({ ...activeRam, isNotification: true, forceApply: true });
                    }
                }
            };
            row.appendChild(input);
            container.appendChild(row);
        }

        this.updateHardwareSystemUI();
    }

    updateHardwareSystemUI() {
        if (typeof document === 'undefined' || typeof SYSTEM_PARAMETERS === 'undefined') return;
        const container = document.getElementById('hardware-system-fields');
        if (!container) return;
        const note = document.getElementById('hardware-system-note');
        const btnRefresh = document.getElementById('btn-refresh-hw-system');
        const sys = this.midi ? this.midi.hardwareSystemSettings : null;
        const editable = !!(this.isConnectionGood && !this.isUnsupportedFirmware && sys);
        if (btnRefresh) {
            btnRefresh.disabled = !(this.isConnectionGood && !this.isUnsupportedFirmware);
        }
        if (note) {
            note.textContent = editable
                ? 'Changes update hardware RAM right away. Hold SYSTEM on the synth to save.'
                : 'Connect a v3.1+ MicroMonsta 2 to view and edit hardware system settings.';
        }
        for (const def of SYSTEM_PARAMETERS) {
            const el = (container.querySelector && container.querySelector(`#hw-sys-${def.field}`)) ||
                document.getElementById(`hw-sys-${def.field}`);
            if (!el) continue;
            el.disabled = !editable;
            const raw = sys && sys[def.field] !== undefined ? sys[def.field] : def.defaultVal;
            const off = (!def.values && !def.assignLookup) ? (def.offset || 0) : 0;
            el.value = String(raw + off);
        }
    }

    _applyIncomingParamToUI(paramKey, value, slot = 0, { autoSwitchTab = false, updateSync = false } = {}) {
        const targetTimbre = this.getTimbre(slot);
        targetTimbre.setValue(paramKey, value);

        if (slot !== this.activeSlot) return;

        this._updateSavedMixerLevel(paramKey, value);

        if (paramKey === 'ARP_OFF_ON' && value) {
            this.resetAuditionLatch(slot);
        }

        const oscMatch = paramKey.match(/^OSC(\d)_/);
        const envMatch = paramKey.match(/^ENV(\d)_/);
        const envNum = envMatch ? parseInt(envMatch[1], 10) : 0;

        if (autoSwitchTab) {
            this._autoSwitchTabFor(paramKey);
        }

        if (typeof document !== 'undefined') {
            if (oscMatch) {
                const oscCard = document.querySelector('.osc-unified-card');
                if (oscCard && oscCard.refresh) oscCard.refresh();
            }
            if (envNum) {
                const envCard = document.querySelector('.env-unified-card');
                if (envCard && envCard.refresh) envCard.refresh();
            }
            if (paramKey === 'KBD_CHORD_EXPAND') {
                const chordCard = document.querySelector('.chord-scaler-card');
                if (chordCard && chordCard.refresh) chordCard.refresh();
            }
            if ((paramKey === 'KBD_KEY' || paramKey === 'KBD_SCALE') &&
                this.auditionKeyboard && typeof this.auditionKeyboard.updateKeymapLabels === 'function') {
                this.auditionKeyboard.updateKeymapLabels();
            }

            const el = (this._paramControlMap && this._paramControlMap.get(paramKey)) ||
                document.querySelector(`.editor-grid [data-param="${paramKey}"], #prog-tempo-container [data-param="${paramKey}"]`);
            if (el && el.refresh) {
                el.refresh();
            }
        }

        this.refreshVisualizerFor(paramKey);
        if (updateSync && typeof document !== 'undefined') {
            this.updateSyncStatus(this.syncIdleStatus);
        }
    }

    applyRemoteParamChange(key, val, slot = 0) {
        this._applyIncomingParamToUI(key, val, slot, {
            autoSwitchTab: false,
            updateSync: false
        });
    }

    applyRemoteMetaChange(slot, name, category) {
        const targetTimbre = this.getTimbre(slot);
        if (name !== undefined) targetTimbre.name = name;
        if (category !== undefined) targetTimbre.category = category;

        if (slot === this.activeSlot && typeof document !== 'undefined') {
            const nameInput = document.getElementById('prog-name-input');
            if (nameInput && name !== undefined) nameInput.value = name;
            const catSelect = document.getElementById('prog-category-select');
            if (catSelect && category !== undefined) catSelect.value = category;
        }
    }

    applyRemotePatchLoaded(slot, rawData, source) {
        const targetTimbre = this.getTimbre(slot);
        const bytes = (rawData instanceof Uint8Array) ? rawData : new Uint8Array(rawData);
        targetTimbre.rawData = bytes;
        this._setOriginalSnapshot(slot, targetTimbre);

        if (slot === this.activeSlot) {
            this.resetSoloMute();
            this.resetMatrixBypass();
            this.undoStack = [];
            this.redoStack = [];
            this.updateUndoRedoUI();
            this.updateSyncStatus(this.syncIdleStatus);
            this.refreshEditorControls();
        }
    }

    async applyRemoteLibrarianChange() {
        await this.librarian.loadAllBanks();
        if (typeof document !== 'undefined') {
            this.renderLibrarianBank();
        }
    }

    applyRemoteTimbralMode(mode) {
        const validModes = ['monotimbral', 'bitimbral', 'combi'];
        if (!validModes.includes(mode)) return;
        this.synthTimbralMode = mode;
        if (mode === 'monotimbral' && this.activeSlot !== 0) {
            this.selectPart(0);
        }
        this.updateTimbralModeUI();
    }

    applyRemoteCombiState(combiState) {
        if (!combiState) return;
        this.combiState = { ...this.combiState, ...combiState };
        if (this.midi && combiState.combiMode !== undefined) {
            this.midi.hardwareCombiMode = combiState.combiMode;
        }
        this.updateCombiBarUI();
    }

    applyRemoteHardwareStatus(responsive) {
        if (this.midi) {
            this.midi.applyRemoteHardwareStatus(responsive);
            this.updateConnectionStatus();
        }
    }

    applyRemoteBaseChannel(baseChannel, hardwareBaseChannel = undefined) {
        if (!this.midi) return;
        if (typeof baseChannel === 'number' && !isNaN(baseChannel)) {
            this.midi.baseChannel = baseChannel;
            this.midi.saveSettings();
        }
        if (hardwareBaseChannel !== undefined) {
            this.midi.hardwareBaseChannel = hardwareBaseChannel;
            if (this.midi.hardwareSystemSettings) {
                this.midi.hardwareSystemSettings.baseChannel = hardwareBaseChannel;
            }
        }
        this.updateConnectionStatus();
    }

    _setLiveSyncState(enabled, { broadcast = true } = {}) {
        const isEnabled = !!enabled;
        if (this.midi) {
            this.midi.liveSync = isEnabled;
            this.midi.saveSettings();
        }
        this.updateLiveSyncUI();
        if (isEnabled && this.isConnectionGood) {
            this.updateSyncStatus(this.syncIdleStatus);
        }
        if (broadcast && this.tabSync) {
            this.tabSync.broadcast('LIVE_SYNC_CHANGED', { liveSync: isEnabled });
        }
    }

    _refreshSyncStatusAfterLiveSyncDisable() {
        const nextStatus = (this.syncStatus === 'synced' || this.syncStatus === 'streaming')
            ? 'synced'
            : this.syncStatus;
        this.updateSyncStatus(nextStatus);
    }

    applyRemoteLiveSync(enabled) {
        this._setLiveSyncState(enabled, { broadcast: false });
        if (enabled) {
            this.updateSyncStatus(this.syncIdleStatus);
        } else {
            this._refreshSyncStatusAfterLiveSyncDisable();
        }
    }

    applyLeaderState(state) {
        if (!state) return;
        if (state.mode) {
            this.synthTimbralMode = state.mode;
            this.updateTimbralModeUI();
        }
        if (state.combiState) {
            this.combiState = { ...this.combiState, ...state.combiState };
            if (this.midi && state.combiState.combiMode !== undefined) {
                this.midi.hardwareCombiMode = state.combiState.combiMode;
            }
            this.updateCombiBarUI();
        }
        if (state.timbreA) {
            const bytesA = (state.timbreA instanceof Uint8Array) ? state.timbreA : new Uint8Array(state.timbreA);
            this.timbreA.rawData = bytesA;
            this.originalSnapshotA = this.timbreA.clone();
        }
        if (state.timbreB) {
            const bytesB = (state.timbreB instanceof Uint8Array) ? state.timbreB : new Uint8Array(state.timbreB);
            this.timbreB.rawData = bytesB;
            this.originalSnapshotB = this.timbreB.clone();
        }
        if (state.hardwareResponsive !== undefined && state.hardwareResponsive !== null && this.midi) {
            this.midi.applyRemoteHardwareStatus(state.hardwareResponsive);
        }
        if (state.hardwareBaseChannel !== undefined && this.midi) {
            this.midi.hardwareBaseChannel = state.hardwareBaseChannel;
        }
        if (typeof state.baseChannel === 'number' && !isNaN(state.baseChannel) && this.midi) {
            this.midi.baseChannel = state.baseChannel;
            this.midi.saveSettings();
        }
        if (state.liveSync !== undefined && this.midi) {
            this.midi.liveSync = !!state.liveSync;
            this.midi.saveSettings();
        }
        if (state.firmwareProfile && this.midi) {
            this.midi.setDetectedFirmware(
                state.firmwareProfile,
                state.firmwareFwId ?? null,
                state.firmwareSemver || null
            );
        }
        if (state.hardwareSystemSettings && this.midi && typeof this.midi._applyHardwareSystemInfo === 'function') {
            this.midi._applyHardwareSystemInfo(state.hardwareSystemSettings, { autoSyncChannel: false });
            this.updateHardwareSystemUI();
        }
        if (Array.isArray(state.wavetableNames) && this.midi) {
            this.midi.hardwareWavetableNames = [...state.wavetableNames];
            this.applyRemoteWavetablesChange({ names: state.wavetableNames });
        }
        this._hasDetectedMM2Once = true;
        this.resetSoloMute();
        this.resetMatrixBypass();
        this.undoStack = [];
        this.redoStack = [];
        this.updateUndoRedoUI();
        this.updateSyncStatus(this.syncIdleStatus);
        this.refreshEditorControls();
        this.updateConnectionStatus();
        this.showNotification('Synchronized settings from leader window', 'info');
    }

    updateSettingsPortLists() {
        if (typeof document === 'undefined') return;
        const selIn = document.getElementById('settings-midi-in');
        const selOut = document.getElementById('settings-midi-out');
        if (!selIn || !selOut) return;

        const populate = (selectEl, ports, activePort) => {
            selectEl.innerHTML = '<option value="">(None / Disconnected)</option>';
            ports.forEach(port => {
                const opt = document.createElement('option');
                opt.value = port.id;
                opt.textContent = port.name;
                if (activePort && activePort.id === port.id) opt.selected = true;
                selectEl.appendChild(opt);
            });
        };

        populate(selIn, this.midi.getInputs(), this.midi.inPort);
        populate(selOut, this.midi.getOutputs(), this.midi.outPort);
    }

    resetAuditionLatch(slot = null) {
        if (!this.auditionKeyboard) return;
        if ((slot === 0 || slot === 1) && typeof this.auditionKeyboard.resetLatchAndNotes === 'function') {
            this.auditionKeyboard.resetLatchAndNotes(slot);
        } else if (typeof this.auditionKeyboard.resetAllLatchAndNotes === 'function') {
            this.auditionKeyboard.resetAllLatchAndNotes();
        } else if (typeof this.auditionKeyboard.resetLatchAndNotes === 'function') {
            this.auditionKeyboard.resetLatchAndNotes();
        }
    }

    setKeyboardScaleDegreeMode(enabled) {
        this.keyboardScaleDegreeMode = !!enabled;
        this._writeStorage('mm2_kbd_scale_degree', this.keyboardScaleDegreeMode ? 'true' : 'false');
        if (this.auditionKeyboard && typeof this.auditionKeyboard.setScaleDegreeMode === 'function') {
            this.auditionKeyboard.setScaleDegreeMode(this.keyboardScaleDegreeMode);
        }
        if (this._shortcutsDialogOpen) {
            this._updateShortcutsPianoModeUI();
        }
    }

    setAutoLiveSyncOnConnect(enabled) {
        this.autoLiveSyncOnConnect = !!enabled;
        this._writeStorage('mm2_auto_live_sync_on_connect', this.autoLiveSyncOnConnect ? 'true' : 'false');
        if (typeof document !== 'undefined') {
            const settingsChk = document.getElementById('settings-auto-live-sync');
            if (settingsChk) settingsChk.checked = this.autoLiveSyncOnConnect;
            const dialogChk = document.getElementById('sync-action-live-sync-chk');
            if (dialogChk) dialogChk.checked = this.autoLiveSyncOnConnect;
        }
    }

    setKeyboardKeymapVisible(visible) {
        this.keyboardKeymapVisible = !!visible;
        this._writeStorage('mm2_kbd_keymap', this.keyboardKeymapVisible ? 'true' : 'false');
        if (this.auditionKeyboard && typeof this.auditionKeyboard.setKeymapVisible === 'function') {
            this.auditionKeyboard.setKeymapVisible(this.keyboardKeymapVisible);
        }
    }

    isShortcutsDialogOpen() {
        return this._shortcutsDialogOpen;
    }

    _renderShortcutsPianoDiagram(diagram, layout) {
        if (!diagram || !layout || typeof document === 'undefined') return;
        diagram.setAttribute('data-white-count', String(layout.whiteKeys.length));
        if (diagram.classList) {
            diagram.classList.toggle('scale-mode', !!layout.scaleDegreeMode);
        }
        diagram.innerHTML = '';

        const makeKeyEl = (className, semitone, keyLabel, pos = null) => {
            const keyEl = document.createElement('div');
            keyEl.className = className;
            if (pos !== null) {
                keyEl.setAttribute('data-pos', String(pos));
            }
            keyEl.setAttribute('data-semitone', String(semitone));
            if (keyLabel) {
                keyEl.setAttribute('data-key', keyLabel);
                const kbd = document.createElement('kbd');
                kbd.className = 'shortcuts-keycap';
                kbd.textContent = keyLabel;
                keyEl.appendChild(kbd);
            }
            return keyEl;
        };

        const whiteRow = document.createElement('div');
        whiteRow.className = 'shortcuts-piano-white-row';
        for (const wk of layout.whiteKeys) {
            whiteRow.appendChild(makeKeyEl('shortcuts-piano-white', wk.semitone, wk.key));
        }

        const blackRow = document.createElement('div');
        blackRow.className = 'shortcuts-piano-black-row';
        for (const bk of layout.blackKeys) {
            blackRow.appendChild(makeKeyEl('shortcuts-piano-black', bk.semitone, bk.key, bk.pos));
        }

        diagram.appendChild(whiteRow);
        diagram.appendChild(blackRow);
    }

    _updateShortcutsPianoModeUI() {
        if (typeof document === 'undefined') return;
        const diagram = document.getElementById('shortcuts-piano-diagram');
        const prog = this.activeTimbre;
        const root = prog ? (prog.getValue('KBD_KEY') || 0) : 0;
        const scaleIdx = prog ? (prog.getValue('KBD_SCALE') || 0) : 0;
        const keyName = (typeof LOOKUPS !== 'undefined' && LOOKUPS.notes && LOOKUPS.notes[root]) || 'C';
        const scaleName = (typeof LOOKUPS !== 'undefined' && LOOKUPS.scales && LOOKUPS.scales[scaleIdx]) || 'Ionian (Major)';
        const layout = typeof buildShortcutsPianoLayout === 'function'
            ? buildShortcutsPianoLayout({ scaleDegreeMode: !!this.keyboardScaleDegreeMode, program: prog })
            : null;
        const activeUpperKeys = (layout && layout.activeUpperKeys) ? layout.activeUpperKeys : ['W', 'E', 'T', 'Y', 'U'];
        const upperList = activeUpperKeys.join(', ');

        if (diagram) {
            if (layout) {
                this._renderShortcutsPianoDiagram(diagram, layout);
            } else if (diagram.classList) {
                diagram.classList.toggle('scale-mode', !!this.keyboardScaleDegreeMode);
            }
            diagram.setAttribute(
                'aria-label',
                this.keyboardScaleDegreeMode
                    ? `One-octave piano diagram showing ${keyName} ${scaleName} scale degrees mapped to keys A through K and chromatic passing keys ${upperList}`
                    : 'One-octave piano diagram showing computer keyboard bindings A through K and W, E, T, Y, U'
            );
        }

        const noteEl = document.getElementById('shortcuts-piano-mode-note');
        if (noteEl) {
            noteEl.textContent = this.keyboardScaleDegreeMode
                ? `Scale-degree mode active (${keyName} ${scaleName}): A–K play scale degrees; ${upperList} play chromatic notes.`
                : 'Middle octave (C to C) chromatic layout. Enable scale-degree mapping in Settings to map A–K to the active scale.';
        }

        const upperKeysEl = document.getElementById('shortcuts-row-upper-keys');
        if (upperKeysEl) {
            upperKeysEl.innerHTML = this.keyboardScaleDegreeMode
                ? '<kbd class="shortcut-kbd">W</kbd>–<kbd class="shortcut-kbd">I</kbd>'
                : '<kbd class="shortcut-kbd">W</kbd> <kbd class="shortcut-kbd">E</kbd> <kbd class="shortcut-kbd">T</kbd> <kbd class="shortcut-kbd">Y</kbd> <kbd class="shortcut-kbd">U</kbd>';
        }

        const homeDesc = document.getElementById('shortcuts-row-home-desc');
        if (homeDesc) {
            homeDesc.textContent = this.keyboardScaleDegreeMode ? 'Play scale degrees' : 'Play notes (white keys)';
        }
        const upperDesc = document.getElementById('shortcuts-row-upper-desc');
        if (upperDesc) {
            upperDesc.textContent = this.keyboardScaleDegreeMode ? 'Play chromatic notes' : 'Play sharps and flats';
        }
    }

    _getShortcutsDialogId() {
        if (this.currentView === 'wavetables') return 'wt-shortcuts-dialog';
        // Future views (e.g. 'librarian') can return a dedicated dialog ID here.
        return 'shortcuts-dialog';
    }

    openShortcutsDialog() {
        if (typeof document === 'undefined' || this._shortcutsDialogOpen) return false;
        const dialogId = this._getShortcutsDialogId();
        const dialog = document.getElementById(dialogId) || document.getElementById('shortcuts-dialog');
        if (!dialog || dialog.open) return false;
        if (typeof document.querySelector === 'function' &&
            document.querySelector('dialog[open], .modal-overlay.open')) {
            return false;
        }

        if (dialog.id === 'shortcuts-dialog') {
            this._updateShortcutsPianoModeUI();
        }
        this._activeShortcutsDialogId = dialog.id;
        this._shortcutsDialogOpen = true;
        this._setGlobalShortcutsEnabled(false);
        if (this.auditionKeyboard && typeof this.auditionKeyboard.setQwertyEnabled === 'function') {
            this.auditionKeyboard.setQwertyEnabled(false);
        }

        this._shortcutsPopupKeyHandler = (e) => {
            const isDismissKey =
                e.code === 'Escape' || e.key === 'Escape' ||
                e.code === 'Enter' || e.key === 'Enter' ||
                e.code === 'NumpadEnter' ||
                e.code === 'Space' || e.key === ' ';
            if (isDismissKey) {
                if (e.preventDefault) e.preventDefault();
                if (e.stopPropagation) e.stopPropagation();
                if (e.stopImmediatePropagation) e.stopImmediatePropagation();
                this.closeShortcutsDialog();
                return;
            }
            if (e.key === '?' || e.code === 'KeyZ' || e.code === 'KeyX' || e.code === 'KeyL' ||
                (dialog.id === 'wt-shortcuts-dialog' && ['ArrowUp', 'ArrowDown', 'Home', 'End', 'KeyK', 'KeyA', 'KeyN', 'KeyD'].includes(e.code || e.key)) ||
                (typeof QWERTY_NOTE_MAP !== 'undefined' && QWERTY_NOTE_MAP[e.code] !== undefined) ||
                (typeof QWERTY_UPPER_PASSING_CODES !== 'undefined' && QWERTY_UPPER_PASSING_CODES.includes(e.code))) {
                if (e.preventDefault) e.preventDefault();
                if (e.stopImmediatePropagation) e.stopImmediatePropagation();
            }
        };
        if (typeof window !== 'undefined') {
            window.addEventListener('keydown', this._shortcutsPopupKeyHandler);
        }

        this._shortcutsDialogCloseHandler = () => this._cleanupShortcutsDialog();
        this._shortcutsDialogClickHandler = (e) => {
            if (e.target === dialog) {
                this.closeShortcutsDialog();
            }
        };
        if (typeof dialog.addEventListener === 'function') {
            dialog.addEventListener('close', this._shortcutsDialogCloseHandler);
            dialog.addEventListener('click', this._shortcutsDialogClickHandler);
        }

        try {
            if (typeof dialog.showModal === 'function') {
                dialog.showModal();
            } else {
                dialog.open = true;
            }
        } catch (err) {
            this._cleanupShortcutsDialog();
            return false;
        }
        return true;
    }

    _cleanupShortcutsDialog() {
        if (!this._shortcutsDialogOpen) return;
        this._shortcutsDialogOpen = false;

        if (typeof window !== 'undefined' && this._shortcutsPopupKeyHandler &&
            typeof window.removeEventListener === 'function') {
            window.removeEventListener('keydown', this._shortcutsPopupKeyHandler);
        }
        this._shortcutsPopupKeyHandler = null;

        const targetId = this._activeShortcutsDialogId || 'shortcuts-dialog';
        this._activeShortcutsDialogId = null;
        const dialog = typeof document !== 'undefined' ? document.getElementById(targetId) : null;
        if (dialog && typeof dialog.removeEventListener === 'function') {
            if (this._shortcutsDialogCloseHandler) {
                dialog.removeEventListener('close', this._shortcutsDialogCloseHandler);
            }
            if (this._shortcutsDialogClickHandler) {
                dialog.removeEventListener('click', this._shortcutsDialogClickHandler);
            }
        }
        this._shortcutsDialogCloseHandler = null;
        this._shortcutsDialogClickHandler = null;

        this._setGlobalShortcutsEnabled(true);
        if (this.auditionKeyboard && typeof this.auditionKeyboard.setQwertyEnabled === 'function') {
            this.auditionKeyboard.setQwertyEnabled(this.currentView !== 'wavetables');
        }
        if (typeof document !== 'undefined' && document.activeElement &&
            typeof document.activeElement.blur === 'function') {
            document.activeElement.blur();
        }
    }

    closeShortcutsDialog() {
        const targetId = this._activeShortcutsDialogId || this._getShortcutsDialogId();
        const dialog = typeof document !== 'undefined' ? document.getElementById(targetId) : null;
        this._cleanupShortcutsDialog();
        if (!dialog) return;
        if (dialog.open) {
            if (typeof dialog.close === 'function') {
                dialog.close();
            } else {
                dialog.open = false;
            }
        }
    }

    buildAuditionUI() {
        if (typeof document === 'undefined') return;
        const container = document.getElementById('audition-toolbar-container');
        if (!container) return;
        container.innerHTML = '';
        this.auditionKeyboard = createKeyboard(
            this.midi,
            (slot) => (slot === 1 ? this.timbreB : (slot === 0 ? this.timbreA : this.activeTimbre)),
            () => (this.synthTimbralMode === 'monotimbral' ? 12 : 6),
            {
                scaleDegreeMode: this.keyboardScaleDegreeMode,
                keymapVisible: this.keyboardKeymapVisible,
                onKeymapChange: (visible) => this.setKeyboardKeymapVisible(visible)
            }
        );
        if (typeof this.auditionKeyboard.setActivePart === 'function') {
            this.auditionKeyboard.setActivePart(this.activeSlot);
        }
        container.appendChild(this.auditionKeyboard);
    }

    showNotification(msg, type = 'info') {
        if (typeof document === 'undefined') return;
        const toast = document.getElementById('toast-notification');
        if (!toast) return;
        toast.textContent = msg;
        toast.className = `toast toast-${type} show`;
        clearTimeout(this._toastTimeout);
        this._toastTimeout = setTimeout(() => {
            toast.classList.remove('show');
        }, 4000);
    }
}

// Global App Instance (Browser only)
if (typeof window !== 'undefined') {
    window.addEventListener('DOMContentLoaded', () => {
        window.app = new App();
        window.app.init().catch(err => console.error('App init failed:', err));
    });
}
