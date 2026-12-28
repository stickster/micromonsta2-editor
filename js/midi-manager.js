/**
 * Web MIDI API Manager for MicroMonsta 2
 * Enforces Hardware Safe Mode, manages ports,
 * handles incoming program capture, and builds NRPN/SysEx messages.
 */

const MIDI_STATUS_CC = 0xB0;
const CC_NRPN_MSB = 99;     // 0x63
const CC_NRPN_LSB = 98;     // 0x62
const CC_DATA_MSB = 6;      // 0x06
const CC_DATA_LSB = 38;     // 0x26

class MidiManager {
    static SETTINGS_KEY = 'mm2_editor_midi_settings';

    constructor() {
        this.midiAccess = null;
        this.inPort = null;
        this.outPort = null;
        this.baseChannel = 14; // Default to Channel 15 (0-indexed 14) until 0x48 syncs hardware channel
        this.activeSlot = 0;  // 0 for Part A, 1 for Part B
        this.liveSync = false; // Configurable: Live Sync vs Staged Commit
        this.autoCapture = true; // Automatically loads incoming SysEx dumps
        this.periodicCheck = false; // Periodic idle probe for downstream MM2 hardware
        this.isLeader = true; // Elected leader runs periodic hardware polling
        this.lastFetchedSlot = 0; // Tracks most recently requested slot (0=Part A, 1=Part B)
        this._pendingDumpQueue = []; // FIFO queue of in-flight 0x41/0x42 dump requests
        this.hardwareResponsive = null; // null: unknown/untested, true: responding, false: unresponsive
        this.hardwareBaseChannel = null; // null: unknown/unqueried, 0..15: channel from 0x08 SYSTEM dump
        this.hardwareSystemMode = null; // null | 0 (Mono) | 1 (Bitimbral) | 2 (COMBI)
        this.hardwareCombiMode = null; // null | 0 (Only A) | 1 (Multi A+B) | 2 (Stack A+B) | 3 (Split A+B)
        this.hardwareMidiFeedback = null; // null | 0 (Off) | 1 (CC) | 2 (NRPN) | 3 (NRPN + SysEx)
        this.hardwareSystemSettings = null; // Full 35-field parsed 0x08 object or null
        this.detectedFirmwareVersion = null; // null: undetected, 2: v2.x, 3: v3.x
        this.detectedFirmwareProfile = null; // null | 'v2' | 'v3.0' | 'v3.1'
        this.detectedFirmwareSemver = null;  // { major, minor, patch, label } | null
        this.detectedFwId = null; // Raw OFFSET_FW byte from hardware SysEx dump
        this.hardwareWavetableNames = null;  // string[48] | null from 0x71/0x31 query
        this.wavetableRecoverySlot = null;   // 0..47 | null when last 0x30 write needs sector retry
        this.isWavetableWriting = false;     // true while 0x30 write/verify is in flight
        this.permissionError = null;
        this.savedInPortId = '';
        this.savedInPortName = '';
        this.savedOutPortId = '';
        this.savedOutPortName = '';
        this._mm2DetectedState = false;
        this._probeTimeout = null;
        this._remoteProbeTimeout = null;
        this._isProbing = false;
        this._probeGeneration = 0;
        this._probeCallback = null;
        this._periodicCheckInterval = null;
        this._lastMidiActivity = Date.now();

        // Serialized v3.1 SysEx query queue (one command in flight at a time)
        this._pendingQuery = null;
        this._queryQueue = [];
        this._awaitingLegacyStatus = false;
        this._legacyStatusTimer = null;

        // SysEx multi-packet chunk accumulator
        this._sysexBuffer = [];
        this._isReceivingSysEx = false;

        // Per-channel incoming NRPN decoding state (channels 0..15)
        this._nrpnState = new Map();

        this._listeners = new Map();
        this.onMidiMessage = this.onMidiMessage.bind(this);
        this.onStateChange = this.onStateChange.bind(this);
        this.loadSettings();
    }

    /**
     * Subscribes a callback to a MidiManager event.
     * @param {string} event
     * @param {Function} callback
     */
    on(event, callback) {
        if (!this._listeners.has(event)) {
            this._listeners.set(event, new Set());
        }
        this._listeners.get(event).add(callback);
    }

    /**
     * Unsubscribes a callback from a MidiManager event.
     * @param {string} event
     * @param {Function} callback
     */
    off(event, callback) {
        if (this._listeners.has(event)) {
            this._listeners.get(event).delete(callback);
        }
    }

    /**
     * Emits an event to all registered listeners.
     * @param {string} event
     * @param {*} data
     */
    emit(event, data) {
        if (this._listeners.has(event)) {
            for (const cb of this._listeners.get(event)) {
                try {
                    cb(data);
                } catch (e) {
                    console.error(`Error in MIDI event listener [${event}]:`, e);
                }
            }
        }
    }

    /** Whether the current environment exposes `navigator.requestMIDIAccess`. */
    get isSupported() {
        return typeof navigator !== 'undefined' && !!navigator.requestMIDIAccess;
    }

    /**
     * Requests Web MIDI API access (with SysEx) and binds available ports.
     * @returns {Promise<boolean>}
     */
    async init() {
        if (!this.isSupported) {
            this.permissionError = 'Web MIDI API not supported';
            this.emit('error', 'Web MIDI API is not supported in this browser. Please use Chrome, Edge, or Opera.');
            return false;
        }

        try {
            this.midiAccess = await navigator.requestMIDIAccess({ sysex: true });
            this.permissionError = null;
            this.midiAccess.addEventListener('statechange', this.onStateChange);
            this.autoSelectPorts();
            this.emit('state-change', { initialized: true });
            return true;
        } catch (err) {
            console.error('Failed to initialize Web MIDI with SysEx:', err);
            this.permissionError = err.message || err.name || 'Permission Denied';
            this.emit('error', 'Failed to acquire Web MIDI with SysEx permissions: ' + err.message);
            this.emit('permission-error', { error: err });
            return false;
        }
    }

    /**
     * Re-initializes Web MIDI access and port bindings.
     * @returns {Promise<boolean>}
     */
    reconnect() {
        return this.init();
    }

    _dedupePorts(ports, activePort) {
        const byKey = new Map();
        const activeId = activePort ? activePort.id : null;
        for (const p of ports) {
            const key = p.name || p.id;
            const existing = byKey.get(key);
            if (!existing || !activeId || existing.id !== activeId) {
                byKey.set(key, p);
            }
        }
        return Array.from(byKey.values());
    }

    /**
     * Filters connected ports from a Web MIDI port map and deduplicates by name.
     * @param {Map|undefined} portMap
     * @param {Object|null} activePort
     * @returns {Array}
     */
    _getConnectedPorts(portMap, activePort) {
        if (!this.midiAccess || !portMap) return [];
        const connected = Array.from(portMap.values()).filter(p => !p.state || p.state === 'connected');
        return this._dedupePorts(connected, activePort);
    }

    /**
     * Returns connected, deduplicated MIDI input ports.
     * @returns {Array}
     */
    getInputs() {
        return this._getConnectedPorts(this.midiAccess?.inputs, this.inPort);
    }

    /**
     * Returns connected, deduplicated MIDI output ports.
     * @returns {Array}
     */
    getOutputs() {
        return this._getConnectedPorts(this.midiAccess?.outputs, this.outPort);
    }

    /** Auto-selects saved or MicroMonsta 2 MIDI ports when available. */
    autoSelectPorts() {
        const inputs = this.getInputs().filter(i => !this.isVirtualPort(i));
        const outputs = this.getOutputs().filter(o => !this.isVirtualPort(o));

        // Only auto-connect if a port was previously saved or explicitly matches MicroMonsta 2.
        // Do not greedily fall back to generic inputs[0]/outputs[0] when no hardware is attached.
        const selectTarget = (ports, savedName, savedId) => {
            if (savedName || savedId) {
                const matched = ports.find(p => (savedName && p.name === savedName) || (savedId && p.id === savedId));
                if (matched) return matched;
            }
            return ports.find(p => this.isMM2Port(p)) || null;
        };

        const targetIn = selectTarget(inputs, this.savedInPortName, this.savedInPortId);
        if (targetIn && (!this.inPort || this.inPort.id !== targetIn.id)) {
            this.setInputPort(targetIn.id);
        }

        const targetOut = selectTarget(outputs, this.savedOutPortName, this.savedOutPortId);
        if (targetOut && (!this.outPort || this.outPort.id !== targetOut.id)) {
            this.setOutputPort(targetOut.id);
        }
    }

    /**
     * Binds or clears the active input/output MIDI port and persists the selection.
     * @param {'input'|'output'} type
     * @param {string} portId
     */
    _bindPort(type, portId) {
        const isInput = type === 'input';
        const currentPort = isInput ? this.inPort : this.outPort;
        if (currentPort && currentPort.id === portId) return;

        if (isInput && this.inPort) {
            this.inPort.removeEventListener('midimessage', this.onMidiMessage);
        }

        const portMap = this.midiAccess ? (isInput ? this.midiAccess.inputs : this.midiAccess.outputs) : null;
        const nextPort = portMap ? (portMap.get(portId) || null) : null;

        if (isInput) {
            this.inPort = nextPort;
            if (nextPort) {
                nextPort.addEventListener('midimessage', this.onMidiMessage);
                this.savedInPortId = nextPort.id;
                this.savedInPortName = nextPort.name;
            } else {
                this.savedInPortId = '';
                this.savedInPortName = '';
            }
        } else {
            this.outPort = nextPort;
            if (nextPort) {
                this.savedOutPortId = nextPort.id;
                this.savedOutPortName = nextPort.name;
            } else {
                this.savedOutPortId = '';
                this.savedOutPortName = '';
            }
        }

        this.saveSettings();
        if (!nextPort) {
            this._cancelAllQueries();
            this.hardwareBaseChannel = null;
            this.setDetectedFirmware(null, null);
        }
        this.resetHardwareResponsiveness();
        this.emit('port-change', { type, port: nextPort });
        this.checkMM2Detection();
    }

    /**
     * Selects the active MIDI input port by ID.
     * @param {string} portId
     */
    setInputPort(portId) {
        this._bindPort('input', portId);
    }

    /**
     * Selects the active MIDI output port by ID.
     * @param {string} portId
     */
    setOutputPort(portId) {
        this._bindPort('output', portId);
    }

    /** True when connected hardware reports firmware older than v3.1 (v2.x or v3.0). */
    get isUnsupportedFirmware() {
        return this.detectedFirmwareProfile === 'v2' ||
            this.detectedFirmwareProfile === 'v3.0' ||
            this.detectedFirmwareVersion === 2;
    }

    /**
     * Records the detected hardware firmware version/profile and emits `'firmware-detected'` on change.
     * @param {number|string|null} versionOrProfile 2, 3, 'v2', 'v3.0', 'v3.1', or null
     * @param {number|null} [fwId=null]
     * @param {Object|null} [semver=null] Optional `{ major, minor, patch, label }` from 0x3F
     */
    setDetectedFirmware(versionOrProfile, fwId = null, semver = null) {
        let nextProfile = null;
        let nextVer = null;
        if (versionOrProfile === 'v2' || versionOrProfile === 2) {
            nextProfile = 'v2';
            nextVer = 2;
        } else if (versionOrProfile === 'v3.0') {
            nextProfile = 'v3.0';
            nextVer = 3;
        } else if (versionOrProfile === 'v3.1') {
            nextProfile = 'v3.1';
            nextVer = 3;
        } else if (versionOrProfile === 3) {
            const rawFw = (fwId !== null && fwId !== undefined) ? (fwId & 0x7F) : null;
            nextProfile = (rawFw === SYSEX_V3_0_FW_ID || rawFw === SYSEX_V3_PRERELEASE_FW_ID) ? 'v3.0' : 'v3.1';
            nextVer = 3;
        }

        const nextFwId = (nextVer !== null && fwId !== null && fwId !== undefined) ? (fwId & 0x7F) : null;
        const nextSemver = nextVer !== null ? (semver || (nextProfile === this.detectedFirmwareProfile ? this.detectedFirmwareSemver : null)) : null;
        const prevSemverLabel = this.detectedFirmwareSemver ? this.detectedFirmwareSemver.label : null;
        const nextSemverLabel = nextSemver ? nextSemver.label : null;

        const changed = this.detectedFirmwareVersion !== nextVer ||
            this.detectedFirmwareProfile !== nextProfile ||
            this.detectedFwId !== nextFwId ||
            prevSemverLabel !== nextSemverLabel;

        this.detectedFirmwareVersion = nextVer;
        this.detectedFirmwareProfile = nextProfile;
        this.detectedFwId = nextFwId;
        this.detectedFirmwareSemver = nextSemver;

        if (nextVer === null) {
            this.hardwareWavetableNames = null;
        }

        if (changed) {
            this.emit('firmware-detected', {
                version: this.detectedFirmwareVersion ?? 3,
                profile: this.detectedFirmwareProfile ?? 'v3.1',
                detectedVersion: this.detectedFirmwareVersion,
                detectedProfile: this.detectedFirmwareProfile,
                semver: this.detectedFirmwareSemver,
                fwId: this.detectedFwId
            });
        }
    }

    /**
     * Returns true if `port.name` identifies a MicroMonsta 2 hardware port.
     * @param {Object|null} port
     * @returns {boolean}
     */
    isMM2Port(port) {
        if (!port || !port.name) return false;
        const n = port.name.toLowerCase();
        return n.includes('micromonsta');
    }

    /**
     * Returns true if `port.name` matches known OS virtual loopback MIDI ports.
     * @param {Object|null} port
     * @returns {boolean}
     */
    isVirtualPort(port) {
        if (!port || !port.name) return false;
        const n = port.name.toLowerCase();
        return n.includes('midi through') ||
            n.includes('iac driver') ||
            n.includes('virtual') ||
            n.includes('loopbe');
    }

    /**
     * Enables or disables periodic idle hardware reachability probing.
     * @param {boolean} enabled
     */
    setPeriodicCheck(enabled) {
        this.periodicCheck = !!enabled;
        this.saveSettings();
        if (this.periodicCheck) {
            this.startPeriodicCheck();
        } else {
            this.stopPeriodicCheck();
        }
    }

    /**
     * Starts the periodic idle probe timer if enabled and this tab is the leader.
     * @param {number} [intervalMs=15000]
     */
    startPeriodicCheck(intervalMs = 15000) {
        this.stopPeriodicCheck();
        if (!this.periodicCheck) return;
        if (!this.isLeader) return; // Only elected leader runs periodic background polling
        this._periodicCheckInterval = setInterval(() => {
            // Only probe if both ports are connected and synth has been idle for at least 10s
            if (!this.inPort || !this.outPort) return;
            const idleTime = Date.now() - (this._lastMidiActivity || 0);
            if (idleTime >= 10000 && !this._probeTimeout && this._pendingDumpQueue.length === 0) {
                this.probeHardware(2500);
            }
        }, intervalMs);
    }

    /**
     * Updates whether this tab acts as the hardware polling leader.
     * @param {boolean} isLeader
     */
    setLeaderStatus(isLeader) {
        this.isLeader = !!isLeader;
        if (this.isLeader) {
            if (this.periodicCheck) {
                this.startPeriodicCheck();
            }
        } else {
            this.stopPeriodicCheck();
        }
    }

    /** Stops the periodic idle probe timer if running. */
    stopPeriodicCheck() {
        if (this._periodicCheckInterval) {
            clearInterval(this._periodicCheckInterval);
            this._periodicCheckInterval = null;
        }
    }

    /**
     * Updates follower-side probe suppression triggered by leader cross-tab broadcasts.
     * @param {boolean} isProbing
     * @param {number} [timeoutMs=3000]
     */
    setRemoteProbing(isProbing, timeoutMs = 3000) {
        if (this._remoteProbeTimeout) {
            clearTimeout(this._remoteProbeTimeout);
            this._remoteProbeTimeout = null;
        }
        this._isProbing = !!isProbing;
        if (this._isProbing) {
            this._remoteProbeTimeout = setTimeout(() => {
                this._remoteProbeTimeout = null;
                this._isProbing = false;
            }, timeoutMs);
        }
    }

    /**
     * Unified probe teardown: clears timers, optionally resets `_isProbing`,
     * emits `'probe-end'` when requested, and resolves or returns the pending callback.
     */
    _finishProbe({ clearProbing = true, emitEnd = false, success = false, invokeCallback = true, result = null } = {}) {
        this._probeGeneration++;
        if (this._probeTimeout) {
            clearTimeout(this._probeTimeout);
            this._probeTimeout = null;
        }
        if (this._remoteProbeTimeout) {
            clearTimeout(this._remoteProbeTimeout);
            this._remoteProbeTimeout = null;
        }
        if (clearProbing) {
            this._isProbing = false;
        }
        const cb = this._probeCallback;
        this._probeCallback = null;
        if (emitEnd) {
            this.emit('probe-end', { success });
        }
        if (invokeCallback && cb) {
            cb(result);
        }
        return cb;
    }

    /**
     * Removes the oldest pending dump request for `slot` (e.g. on timeout) and
     * restores `lastFetchedSlot` to the next queued slot or `0`.
     * @param {number} slot
     */
    clearPendingDumpSlot(slot) {
        const target = slot === 1 ? 1 : 0;
        const idx = this._pendingDumpQueue.findIndex(item => item.slot === target);
        if (idx !== -1) {
            this._pendingDumpQueue.splice(idx, 1);
        }
        this.lastFetchedSlot = this._pendingDumpQueue.length > 0
            ? this._pendingDumpQueue[0].slot
            : 0;
    }

    /** Cancels any active hardware probe or remote probe suppression timer. */
    cancelProbe() {
        this._finishProbe();
    }

    /** Clears local hardware responsiveness state (skipped on follower tabs). */
    resetHardwareResponsiveness() {
        if (!this.isLeader) {
            // In follower windows, hardware responsiveness is governed by leader sync.
            // Do not wipe responsiveness to null when binding local ports.
            return;
        }
        this.hardwareResponsive = null;
        this.hardwareBaseChannel = null;
        this.hardwareSystemMode = null;
        this.hardwareCombiMode = null;
        this.hardwareMidiFeedback = null;
        this.hardwareSystemSettings = null;
        this._pendingDumpQueue = [];
        this.lastFetchedSlot = 0;
        this.cancelProbe();
    }

    /**
     * Updates `hardwareResponsive` and emits `'hardware-responsiveness-changed'` on transitions.
     * @param {boolean|null} responsive
     * @param {boolean} [isRemote=false]
     */
    markHardwareResponsive(responsive, isRemote = false) {
        const prev = this.hardwareResponsive;
        const changed = prev !== responsive;
        this.hardwareResponsive = responsive;
        if (changed) {
            this.emit('hardware-responsiveness-changed', { responsive, previous: prev, isRemote });
        }
    }

    /**
     * Applies a hardware responsiveness update received from the leader tab.
     * @param {boolean|null} responsive
     */
    applyRemoteHardwareStatus(responsive) {
        this.markHardwareResponsive(responsive, true);
    }

    _ensurePortsOpen(inPort = this.inPort, outPort = this.outPort) {
        const openTask = (port) => {
            if (!port || typeof port.open !== 'function' || port.connection === 'open') {
                return null;
            }
            try {
                return Promise.resolve(port.open()).catch(() => null);
            } catch (e) {
                return null;
            }
        };
        const tasks = [openTask(inPort), openTask(outPort)].filter(Boolean);
        return tasks.length > 0 ? Promise.all(tasks) : null;
    }

    /**
     * Shared read-only SysEx dump request with timeout, optional retries, and probe suppression
     * so background checks and state comparisons do not overwrite active editor patch data.
     */
    _startProbeRequest(slot = 0, {
        timeoutMs = 2000,
        retries = 0,
        emitProbeEvents = false,
        markUnresponsiveOnTimeout = false,
        onComplete = null
    } = {}) {
        if (!this.inPort || !this.outPort) {
            if (onComplete) onComplete(null);
            return false;
        }
        this.cancelProbe();

        const probeGen = ++this._probeGeneration;
        const probeInPort = this.inPort;
        const probeOutPort = this.outPort;

        this._isProbing = true;
        this._probeCallback = onComplete;
        if (emitProbeEvents) {
            this._cancelAllQueries();
            this.emit('probe-start', { timeoutMs });
        }

        let remainingRetries = Math.max(0, retries);
        const failOrTimeout = () => {
            this.clearPendingDumpSlot(slot);
            if (markUnresponsiveOnTimeout) {
                // Preserve _isProbing so any late-arriving SysEx response is still
                // recognized as a probe response and does not overwrite editor data.
                this.markHardwareResponsive(false);
                this.emit('hardware-timeout', { inPort: this.inPort, outPort: this.outPort });
            }
            this._finishProbe({
                clearProbing: !markUnresponsiveOnTimeout,
                emitEnd: emitProbeEvents,
                success: false
            });
        };

        const scheduleAttemptTimeout = () => {
            this._probeTimeout = setTimeout(() => {
                this._probeTimeout = null;
                if (!this.inPort || !this.outPort) {
                    this.cancelProbe();
                    return;
                }
                if (remainingRetries > 0) {
                    remainingRetries--;
                    this.clearPendingDumpSlot(slot);
                    this.fetchProgram(slot);
                    scheduleAttemptTimeout();
                    return;
                }
                failOrTimeout();
            }, timeoutMs);
        };

        const dispatchAttempt = () => {
            if (
                this._probeGeneration !== probeGen ||
                !this._isProbing ||
                this.inPort !== probeInPort ||
                this.outPort !== probeOutPort
            ) {
                return false;
            }
            scheduleAttemptTimeout();
            const sent = this.fetchProgram(slot);
            if (!sent) {
                if (remainingRetries > 0) {
                    return true;
                }
                if (this._probeTimeout) {
                    clearTimeout(this._probeTimeout);
                    this._probeTimeout = null;
                }
                if (markUnresponsiveOnTimeout) {
                    failOrTimeout();
                } else {
                    this.cancelProbe();
                }
                return false;
            }
            return true;
        };

        const openPromise = this._ensurePortsOpen(probeInPort, probeOutPort);
        if (openPromise) {
            openPromise.then(() => {
                dispatchAttempt();
            });
            return true;
        }
        return dispatchAttempt();
    }

    /**
     * Probes downstream MM2 reachability by requesting Part A.
     * If no reply arrives within timeoutMs (and optional retries are exhausted), marks hardware as unresponsive.
     * Flagged as a probe so background health checks do not overwrite active editor patch data.
     */
    probeHardware(timeoutMs = 2000, { retries = 0 } = {}) {
        return this._startProbeRequest(0, {
            timeoutMs,
            retries,
            emitProbeEvents: true,
            markUnresponsiveOnTimeout: true
        });
    }

    /**
     * Requests a single read-only SysEx dump for Part A (0) or Part B (1) without mutating editor state.
     * Resolves with `{ program, slot, rawBytes, version }` on reply, or `null` on timeout/failure.
     */
    requestProgramDump(slot = 0, { timeoutMs = 2000, retries = 0, markUnresponsiveOnTimeout = false } = {}) {
        return new Promise((resolve) => {
            this._startProbeRequest(slot, {
                timeoutMs,
                retries,
                emitProbeEvents: false,
                markUnresponsiveOnTimeout,
                onComplete: resolve
            });
        });
    }

    /** Checks whether both active ports belong to a MicroMonsta 2 and emits `'mm2-detected'` on transition. */
    checkMM2Detection() {
        const isDetected = !!(this.inPort && this.outPort && this.isMM2Port(this.inPort) && this.isMM2Port(this.outPort));
        if (isDetected && !this._mm2DetectedState) {
            this._mm2DetectedState = true;
            console.log('[MidiManager] MM2 Hardware Detected on', this.inPort.name);
            this.emit('mm2-detected', { inPort: this.inPort, outPort: this.outPort });
        } else if (!isDetected) {
            this._mm2DetectedState = false;
        }
    }

    /**
     * Cleans up state when the currently bound input or output port disconnects.
     * @param {'input'|'output'} type
     * @param {MIDIPort} port
     */
    _handlePortDisconnect(type, port) {
        const isInput = type === 'input';
        const activePort = isInput ? this.inPort : this.outPort;
        if (!activePort || (activePort.id !== port.id && activePort !== port)) return;

        if (isInput) {
            try {
                this.inPort.removeEventListener('midimessage', this.onMidiMessage);
            } catch (e) { }
            this.inPort = null;
        } else {
            this.outPort = null;
        }
        this.cancelProbe();
        this._pendingDumpQueue = [];
        this.lastFetchedSlot = 0;
        this.hardwareBaseChannel = null;
        this._cancelAllQueries();
        this.resetHardwareResponsiveness();
        this.setDetectedFirmware(null, null);
        this.checkMM2Detection();
        this.emit('connection-lost', { port, type });
        this.emit('port-change', { type, port: null });
    }

    /**
     * Handles Web MIDI `statechange` events for port connection and disconnection.
     * @param {MIDIConnectionEvent} event
     */
    onStateChange(event) {
        const port = event.port;
        console.log(`[MIDI State Change] ${port.name} (${port.type}) -> ${port.state}`);
        this.emit('state-change', event);

        if (port.state === 'disconnected') {
            if (port.type === 'input' || port.type === 'output') {
                this._handlePortDisconnect(port.type, port);
            }
        } else if (port.state === 'connected') {
            const hadIn = !!this.inPort;
            const hadOut = !!this.outPort;
            this.autoSelectPorts();
            if (!hadIn && this.inPort) {
                this.emit('connection-restored', { port: this.inPort, type: 'input' });
            }
            if (!hadOut && this.outPort) {
                this.emit('connection-restored', { port: this.outPort, type: 'output' });
            }
        }
    }

    /**
     * Accumulates single- or multi-packet SysEx frames from incoming MIDI data.
     * Returns true when the packet is consumed as SysEx traffic.
     * @param {Uint8Array} data
     * @returns {boolean}
     */
    _processIncomingSysEx(data) {
        let hasSysEx = false;
        for (let i = 0; i < data.length; i++) {
            const byte = data[i];
            if (byte >= 0xF8) {
                // Ignore MIDI real-time clock/active-sensing bytes (0xF8..0xFF)
                continue;
            }
            if (byte === 0xF0) {
                this._sysexBuffer = [0xF0];
                this._isReceivingSysEx = true;
                hasSysEx = true;
            } else if (this._isReceivingSysEx) {
                if (byte === 0xF7) {
                    this._sysexBuffer.push(0xF7);
                    this._isReceivingSysEx = false;
                    const fullSysEx = new Uint8Array(this._sysexBuffer);
                    this._sysexBuffer = [];
                    hasSysEx = true;
                    this.handleCompleteSysEx(fullSysEx);
                } else if (byte > 0x7F) {
                    // Non-SysEx status byte (0x80..0xF6) aborts incomplete SysEx reception
                    this._sysexBuffer = [];
                    this._isReceivingSysEx = false;
                } else {
                    this._sysexBuffer.push(byte);
                    hasSysEx = true;
                    if (this._sysexBuffer.length > SYSEX_MAX_RX_LEN) {
                        // Overflow guard: accepts 536-byte wavetable name dumps and 439-byte COMBI dumps
                        this._sysexBuffer = [];
                        this._isReceivingSysEx = false;
                    }
                }
            }
        }
        return hasSysEx || this._isReceivingSysEx;
    }

    _getNrpnState(channel) {
        if (!this._nrpnState.has(channel)) {
            this._nrpnState.set(channel, { msb: null, lsb: null, dataMsb: null });
        }
        return this._nrpnState.get(channel);
    }

    /**
     * Processes incoming NRPN and mapped CC parameter updates on a MIDI channel.
     * Returns true when the CC message was handled as a parameter edit.
     * @param {number} channel Zero-based MIDI channel (0-15)
     * @param {number} ccNum Controller number
     * @param {number} ccVal Controller value (0-127)
     * @returns {boolean}
     */
    _handleControlChange(channel, ccNum, ccVal) {
        const nrpnState = this._getNrpnState(channel);
        if (ccNum === CC_NRPN_MSB) {
            nrpnState.msb = ccVal;
            return true;
        }
        if (ccNum === CC_NRPN_LSB) {
            nrpnState.lsb = ccVal;
            return true;
        }
        if (ccNum === CC_DATA_MSB) {
            nrpnState.dataMsb = ccVal;
            this.dispatchIncomingNRPN(channel, false);
            return true;
        }
        if (ccNum === CC_DATA_LSB) {
            this.dispatchIncomingNRPN(channel, true, ccVal);
            return true;
        }

        // MPE single-zone Stack/Split COMBI mode: direct non-NRPN CCs on Ch 16 do not edit Part B
        if (this.baseChannel === 15 && channel === 15 && this.hardwareSystemMode === SYSTEM_MODE_COMBI && this.hardwareCombiMode >= 2) {
            return false;
        }

        const ccDef = MM2_CC_MAP.get(ccNum);
        if (!ccDef) return false;

        let val = ccVal;
        if (ccDef.scaleMin !== undefined && ccDef.scaleMax !== undefined) {
            val = ccDef.scaleMin + Math.floor((ccVal * (ccDef.scaleMax - ccDef.scaleMin)) / 127);
        } else if (ccDef.directClamp) {
            const pDef = PARAM_MAP.get(ccDef.key);
            val = clamp(ccVal, pDef?.min ?? 0, pDef?.max ?? 127);
        } else if (ccDef.scale) {
            val = Math.round(ccVal * ccDef.scale);
        }
        const slot = this._slotForChannel(channel);
        this.markHardwareResponsive(true);
        this.emit('parameter-received', {
            paramKey: ccDef.key,
            value: val,
            slot,
            source: 'cc',
            cc: ccNum
        });
        return true;
    }

    /**
     * Handles incoming Web MIDI packets, routing SysEx dumps, NRPN/CC edits, and raw MIDI.
     * @param {MIDIMessageEvent} event
     */
    onMidiMessage(event) {
        this._lastMidiActivity = Date.now();
        const data = event.data;
        if (!data || data.length === 0) return;

        if (this._processIncomingSysEx(data)) {
            return;
        }

        const status = data[0] & 0xF0;
        const channel = data[0] & 0x0F;

        // Auto-detect MM2 channel from incoming channel voice messages (skip in MPE mode)
        if (status === 0x80 || status === 0x90 || status === 0xB0 || status === 0xE0) {
            if (this.baseChannel !== 15 && this.baseChannel !== channel && channel !== this.partBChannel) {
                console.log(`[MIDI In] Auto-detected MM2 MIDI Channel: ${channel + 1}`);
                this.baseChannel = channel;
                this.saveSettings();
                this.emit('base-channel-changed', this.baseChannel);
            }
        }

        if (status === 0xB0 && data.length >= 3 && this._handleControlChange(channel, data[1], data[2])) {
            return;
        }

        // Emit raw message for MIDI monitor
        this.emit('raw-midi', {
            data: Array.from(data),
            time: event.timeStamp
        });
    }

    _clearLegacyStatusWait() {
        this._awaitingLegacyStatus = false;
        if (this._legacyStatusTimer) {
            clearTimeout(this._legacyStatusTimer);
            this._legacyStatusTimer = null;
        }
    }

    _beginLegacyStatusWait(timeoutMs = 80) {
        this._clearLegacyStatusWait();
        this._awaitingLegacyStatus = true;
        this._legacyStatusTimer = setTimeout(() => {
            this._legacyStatusTimer = null;
            this._awaitingLegacyStatus = false;
            this._runNextQuery();
        }, timeoutMs);
    }

    _cancelAllQueries() {
        this._clearLegacyStatusWait();
        if (this._pendingQuery) {
            clearTimeout(this._pendingQuery.timer);
            const resolve = this._pendingQuery.resolve;
            this._pendingQuery = null;
            resolve(null);
        }
        while (this._queryQueue.length > 0) {
            const q = this._queryQueue.shift();
            q.resolve(null);
        }
    }

    _runNextQuery() {
        if (this._pendingQuery || this._awaitingLegacyStatus || this._queryQueue.length === 0) return;
        const job = this._queryQueue.shift();
        if (!this.outPort || typeof this.outPort.send !== 'function') {
            job.resolve(null);
            this._runNextQuery();
            return;
        }
        const entry = {
            ...job,
            replyData: null,
            hasReply: false,
            timer: null
        };
        this._pendingQuery = entry;
        const startTimer = () => {
            entry.timer = setTimeout(() => {
                if (this._pendingQuery !== entry) return;
                this._pendingQuery = null;
                if (entry.expectDataReply === false) {
                    entry.resolve({ ok: false, code: null, name: 'TIMEOUT' });
                } else {
                    entry.resolve(entry.hasReply ? entry.replyData : null);
                }
                this._runNextQuery();
            }, entry.timeoutMs);
        };
        startTimer();
        entry.restartTimer = () => {
            clearTimeout(entry.timer);
            startTimer();
        };
        const sent = this._sendMidi(
            new Uint8Array(entry.requestBytes),
            { type: 'sysex-query', cmd: entry.requestBytes[OFFSET_CMD], bytes: new Uint8Array(entry.requestBytes) },
            'SysEx query',
            { warnOnError: true }
        );
        if (!sent) {
            clearTimeout(entry.timer);
            this._pendingQuery = null;
            entry.resolve(entry.expectDataReply === false ? { ok: false, code: null, name: 'SEND_FAILED' } : null);
            this._runNextQuery();
        }
    }

    _enqueueSysExQuery(
        requestBytes,
        expectedReplyCmd,
        timeoutMs = 800,
        { maxBusyRetries = 2, busyRetryDelayMs = 150, expectedLayer = undefined } = {}
    ) {
        const expectDataReply = expectedReplyCmd !== CMD_STATUS;
        return new Promise((resolve) => {
            if (!this.outPort || typeof this.outPort.send !== 'function') {
                resolve(expectDataReply ? null : { ok: false, code: null, name: 'NO_PORT' });
                return;
            }
            this._queryQueue.push({
                requestBytes,
                expectedReplyCmd,
                expectedLayer,
                expectDataReply,
                timeoutMs,
                busyRetriesLeft: maxBusyRetries,
                busyRetryDelayMs,
                resolve
            });
            this._runNextQuery();
        });
    }

    _handleQueryStatus(statusObj) {
        const entry = this._pendingQuery;
        if (!entry) return;
        clearTimeout(entry.timer);
        if (statusObj.code === STATUS_BUSY && entry.busyRetriesLeft > 0) {
            entry.busyRetriesLeft--;
            entry.hasReply = false;
            entry.replyData = null;
            entry.timer = setTimeout(() => {
                if (this._pendingQuery !== entry || !this.outPort) {
                    if (this._pendingQuery === entry) {
                        this._pendingQuery = null;
                        entry.resolve(entry.expectDataReply === false ? { ok: false, code: null, name: 'ABORTED' } : null);
                        this._runNextQuery();
                    }
                    return;
                }
                entry.restartTimer();
                this._sendMidi(
                    new Uint8Array(entry.requestBytes),
                    { type: 'sysex-query-retry', cmd: entry.requestBytes[OFFSET_CMD], bytes: new Uint8Array(entry.requestBytes) },
                    'SysEx query retry',
                    { warnOnError: true }
                );
            }, entry.busyRetryDelayMs);
            return;
        }
        this._pendingQuery = null;
        if (entry.expectDataReply === false) {
            entry.resolve({
                ok: statusObj.code === STATUS_OK,
                code: statusObj.code,
                name: statusObj.name
            });
        } else if (statusObj.code === STATUS_OK && entry.hasReply) {
            entry.resolve(entry.replyData);
        } else {
            entry.resolve(null);
        }
        this._runNextQuery();
    }

    _markV31Detected() {
        const semver = this.detectedFirmwareProfile === 'v3.1' ? this.detectedFirmwareSemver : null;
        this.setDetectedFirmware('v3.1', SYSEX_V3_1_FW_ID, semver);
    }

    _applyHardwareSystemInfo(sysInfo, { autoSyncChannel = true } = {}) {
        if (!sysInfo) return;
        this.hardwareSystemSettings = { ...sysInfo };
        this.hardwareBaseChannel = sysInfo.baseChannel;
        this.hardwareSystemMode = sysInfo.systemMode;
        this.hardwareMidiFeedback = sysInfo.midiFeedback;
        let autoSynced = false;
        if (autoSyncChannel && this.baseChannel !== sysInfo.baseChannel) {
            this.baseChannel = sysInfo.baseChannel;
            this.saveSettings();
            autoSynced = true;
            this.emit('base-channel-changed', this.baseChannel);
        }
        this.emit('system-info-received', {
            ...sysInfo,
            autoSynced
        });
    }

    /**
     * Queries active RAM state via public v3.1 command 0x49 -> 0x09 + STATUS.
     * Returns `{ systemMode, partA, partB, combi, isNotification: false }` or `null`.
     */
    async queryActiveRamState(timeoutMs = 800) {
        if (this.isUnsupportedFirmware) return null;
        const activeState = await this._enqueueSysExQuery(SYSEX_QUERY_ACTIVE_RAM, CMD_ACTIVE_RAM, timeoutMs);
        if (activeState) {
            this.hardwareSystemMode = activeState.systemMode;
            if (activeState.combi && activeState.combi.common) {
                this.hardwareCombiMode = activeState.combi.common.combiMode;
            }
            this.markHardwareResponsive(true);
            this._markV31Detected();
        }
        return activeState;
    }

    /**
     * Queries complete COMBI RAM block (438 bytes) via v3.1 command 0x45 -> 0x05 + STATUS.
     */
    async queryCombiState(timeoutMs = 800) {
        if (this.isUnsupportedFirmware) return null;
        const combi = await this._enqueueSysExQuery(SYSEX_QUERY_COMBI, CMD_LOAD_COMBI, timeoutMs);
        if (combi) {
            this.hardwareCombiMode = combi.common.combiMode;
            this.markHardwareResponsive(true);
            this._markV31Detected();
        }
        return combi;
    }

    /**
     * Sends a complete 438-byte COMBI RAM dump (0x05 C) and awaits 0x0F STATUS.
     */
    async sendCombiState(combiObj, { timeoutMs = 800, maxBusyRetries = 2, busyRetryDelayMs = 150 } = {}) {
        if (!this.outPort) {
            throw new Error('No MIDI Output port selected');
        }
        if (this.isUnsupportedFirmware) {
            throw new Error('Connected MicroMonsta 2 firmware is outdated. Please update to firmware v3.1 or newer.');
        }
        const sysex = encodeCombiSysEx(combiObj, CMD_LOAD_COMBI);
        return this._enqueueSysExQuery(sysex, CMD_STATUS, timeoutMs, { maxBusyRetries, busyRetryDelayMs });
    }

    /** Formats a 0..499 EEPROM slot into a user-facing P000..P299 or C00A..C99B label. */
    static formatEepromSlotLabel(slot = 0) {
        const clamped = clamp(Math.trunc(slot) || 0, 0, 499);
        if (clamped < 300) return `P${String(clamped).padStart(3, '0')}`;
        const combi = Math.floor((clamped - 300) / 2);
        const part = (clamped - 300) % 2 === 0 ? 'A' : 'B';
        return `C${String(combi).padStart(2, '0')}${part}`;
    }

    /**
     * Resolves a user-facing Program (000..299) or Combi (00..99) EEPROM range,
     * truncating to actual hardware bounds and flagging Program-to-Combi overlaps.
     */
    static describeEepromRange({ targetType = 'programs', start = 0, count = 1, mode = 'read' } = {}) {
        const requestedCount = Math.max(1, Math.trunc(count) || 1);
        if (targetType === 'combis') {
            const startCombi = clamp(Math.trunc(start) || 0, 0, 99);
            const startSlot = 300 + startCombi * 2;
            if (mode === 'read') {
                const maxCombis = 100 - startCombi;
                const effectiveCount = Math.min(requestedCount, maxCombis);
                const truncated = requestedCount > maxCombis;
                const endCombi = startCombi + effectiveCount - 1;
                const cLabel = (idx) => `C${String(idx).padStart(2, '0')}`;
                return {
                    targetType: 'combis',
                    mode,
                    startCombi,
                    endCombi,
                    startSlot,
                    endSlot: 300 + endCombi * 2 + 1,
                    requestedCount,
                    effectiveCount,
                    patchCount: effectiveCount * 2,
                    truncated,
                    overflow: truncated,
                    truncatedCount: Math.max(0, requestedCount - effectiveCount),
                    touchesCombiAliases: false,
                    combiFirst: startCombi,
                    combiLast: endCombi,
                    label: startCombi === endCombi ? cLabel(startCombi) : `${cLabel(startCombi)} .. ${cLabel(endCombi)}`
                };
            }
            const maxSlots = 500 - startSlot;
            const effectiveCount = Math.min(requestedCount, maxSlots);
            const truncated = requestedCount > maxSlots;
            const endSlot = startSlot + effectiveCount - 1;
            const startLabel = MidiManager.formatEepromSlotLabel(startSlot);
            const endLabel = MidiManager.formatEepromSlotLabel(endSlot);
            return {
                targetType: 'combis',
                mode,
                startCombi,
                startSlot,
                endSlot,
                requestedCount,
                effectiveCount,
                patchCount: effectiveCount,
                truncated,
                overflow: truncated,
                truncatedCount: Math.max(0, requestedCount - effectiveCount),
                touchesCombiAliases: false,
                combiFirst: Math.floor((startSlot - 300) / 2),
                combiLast: Math.floor((endSlot - 300) / 2),
                label: startSlot === endSlot ? startLabel : `${startLabel} .. ${endLabel}`
            };
        }

        const startSlot = clamp(Math.trunc(start) || 0, 0, 299);
        const maxSlots = 500 - startSlot;
        const effectiveCount = Math.min(requestedCount, maxSlots);
        const truncated = requestedCount > maxSlots;
        const endSlot = startSlot + effectiveCount - 1;
        const touchesCombiAliases = endSlot >= 300;
        const combiFirst = touchesCombiAliases ? Math.floor((Math.max(300, startSlot) - 300) / 2) : null;
        const combiLast = touchesCombiAliases ? Math.floor((endSlot - 300) / 2) : null;
        const startLabel = MidiManager.formatEepromSlotLabel(startSlot);
        const endLabel = MidiManager.formatEepromSlotLabel(endSlot);
        return {
            targetType: 'programs',
            mode,
            startSlot,
            endSlot,
            requestedCount,
            effectiveCount,
            patchCount: effectiveCount,
            truncated,
            overflow: truncated,
            truncatedCount: Math.max(0, requestedCount - effectiveCount),
            touchesCombiAliases,
            combiFirst,
            combiLast,
            label: startSlot === endSlot ? startLabel : `${startLabel} .. ${endLabel}`
        };
    }

    /** Reads one stored EEPROM program via 0x63 -> 0x23 + STATUS (brief audio cut). */
    async readEepromProgram(bank = 0, program = 0, { timeoutMs = 1500, maxBusyRetries = 2, busyRetryDelayMs = 150 } = {}) {
        if (this.isUnsupportedFirmware) return null;
        const res = await this._enqueueSysExQuery(
            buildReadEepromProgram(bank, program),
            CMD_EEPROM_PROG,
            timeoutMs,
            { maxBusyRetries, busyRetryDelayMs }
        );
        if (res) {
            this.markHardwareResponsive(true);
            this._markV31Detected();
        }
        return res;
    }

    /** Writes one stored EEPROM program via 0x23 P and awaits 0x0F STATUS readback verification. */
    async writeEepromProgram(progOrBytes, bank = 0, program = 0, { timeoutMs = 1500, maxBusyRetries = 2, busyRetryDelayMs = 150 } = {}) {
        if (!this.outPort) throw new Error('No MIDI Output port selected');
        if (this.isUnsupportedFirmware) {
            throw new Error('Connected MicroMonsta 2 firmware is outdated. Please update to firmware v3.1 or newer.');
        }
        const sysex = encodeEepromProgramSysEx(progOrBytes, bank, program);
        return this._enqueueSysExQuery(sysex, CMD_STATUS, timeoutMs, { maxBusyRetries, busyRetryDelayMs });
    }

    /** Reads one stored EEPROM COMBI via 0x64 -> 0x24 + STATUS (brief audio cut). */
    async readEepromCombi(combi = 0, { timeoutMs = 1500, maxBusyRetries = 2, busyRetryDelayMs = 150 } = {}) {
        if (this.isUnsupportedFirmware) return null;
        const res = await this._enqueueSysExQuery(
            buildReadEepromCombi(combi),
            CMD_EEPROM_COMBI,
            timeoutMs,
            { maxBusyRetries, busyRetryDelayMs }
        );
        if (res) {
            this.markHardwareResponsive(true);
            this._markV31Detected();
        }
        return res;
    }

    /** Writes one stored EEPROM COMBI via 0x24 C and awaits 0x0F STATUS verification. */
    async writeEepromCombi(combiObj, combi = undefined, { timeoutMs = 1500, maxBusyRetries = 2, busyRetryDelayMs = 150 } = {}) {
        if (!this.outPort) throw new Error('No MIDI Output port selected');
        if (this.isUnsupportedFirmware) {
            throw new Error('Connected MicroMonsta 2 firmware is outdated. Please update to firmware v3.1 or newer.');
        }
        const payload = { ...combiObj, combi: combi !== undefined ? combi : (combiObj && combiObj.combi !== undefined ? combiObj.combi : 0) };
        const sysex = encodeCombiSysEx(payload, CMD_EEPROM_COMBI);
        return this._enqueueSysExQuery(sysex, CMD_STATUS, timeoutMs, { maxBusyRetries, busyRetryDelayMs });
    }

    /** Extracts one COMBI A/B part dump formatted for Librarian range imports. */
    static _extractCombiPartDump(combiObj, absSlot) {
        const isPartB = ((absSlot - 300) % 2) === 1;
        const part = combiObj ? (isPartB ? combiObj.partB : combiObj.partA) : null;
        if (!part || !part.rawBytes) return null;
        return {
            cmd: CMD_EEPROM_COMBI,
            bank: Math.floor(absSlot / 100),
            program: absSlot % 100,
            formatId: part.formatId,
            subVersion: part.subVersion,
            rawBytes: part.rawBytes
        };
    }

    /** Resolves start slot (0..499) from startSlot, legacy startBank+startProgram, or startProgram (0..299). */
    static _resolveEepromStartSlot({ startSlot = undefined, startBank = undefined, startProgram = 0 } = {}) {
        if (startSlot !== undefined) return clamp(Math.trunc(startSlot) || 0, 0, 499);
        if (startBank !== undefined) {
            return clamp(Math.trunc(startBank) || 0, 0, 4) * 100 + clamp(Math.trunc(startProgram) || 0, 0, 99);
        }
        return clamp(Math.trunc(startProgram) || 0, 0, 299);
    }

    /** Reads a sequential range of EEPROM program slots, bridging internal banks and truncating at hardware bounds. */
    async readEepromProgramRange({ startBank = undefined, startProgram = 0, startSlot = undefined, count = 1, timeoutMs = 1500, onProgress = null } = {}) {
        const items = [];
        const resolvedStart = MidiManager._resolveEepromStartSlot({ startSlot, startBank, startProgram });
        const requested = Math.max(0, Math.trunc(count) || 0);
        const total = Math.max(0, Math.min(500 - resolvedStart, requested));
        const truncated = Math.max(0, requested - total);
        let cachedCombiIdx = -1;
        let cachedCombiObj = null;

        for (let i = 0; i < total; i++) {
            const abs = resolvedStart + i;
            const bank = Math.floor(abs / 100);
            const prog = abs % 100;
            let dump = null;

            if (abs < 300) {
                dump = await this.readEepromProgram(bank, prog, { timeoutMs });
            } else {
                const combiIdx = Math.floor((abs - 300) / 2);
                if (cachedCombiIdx !== combiIdx || !cachedCombiObj) {
                    cachedCombiIdx = combiIdx;
                    cachedCombiObj = await this.readEepromCombi(combiIdx, { timeoutMs });
                }
                dump = MidiManager._extractCombiPartDump(cachedCombiObj, abs);
            }

            if (!dump) {
                return {
                    items,
                    truncated,
                    failedAt: { bank, program: prog, slot: abs, label: MidiManager.formatEepromSlotLabel(abs), index: i }
                };
            }
            items.push(dump);
            if (onProgress) onProgress(i + 1, total, dump);
        }
        return { items, truncated, failedAt: null };
    }

    /** Reads a sequential range of EEPROM COMBIs (00..99) via 0x64, returning Part A and B in order. */
    async readEepromCombiRange({ startCombi = 0, count = 1, timeoutMs = 1500, onProgress = null } = {}) {
        const items = [];
        const c0 = clamp(Math.trunc(startCombi) || 0, 0, 99);
        const requested = Math.max(0, Math.trunc(count) || 0);
        const totalCombis = Math.max(0, Math.min(100 - c0, requested));
        const truncated = Math.max(0, requested - totalCombis);

        for (let i = 0; i < totalCombis; i++) {
            const combiIdx = c0 + i;
            const combiObj = await this.readEepromCombi(combiIdx, { timeoutMs });
            const partA = MidiManager._extractCombiPartDump(combiObj, 300 + combiIdx * 2);
            const partB = MidiManager._extractCombiPartDump(combiObj, 301 + combiIdx * 2);
            if (!partA || !partB) {
                return {
                    items,
                    combisRead: i,
                    truncated,
                    failedAt: { combi: combiIdx, label: `C${String(combiIdx).padStart(2, '0')}`, index: i }
                };
            }
            items.push(partA, partB);
            if (onProgress) onProgress(i + 1, totalCombis, combiObj);
        }
        return { items, combisRead: totalCombis, truncated, failedAt: null };
    }

    /** Writes programs sequentially to EEPROM, handling bank overlaps and truncating at hardware bounds. */
    async writeEepromProgramRange(programs, { startBank = undefined, startProgram = 0, startSlot = undefined, timeoutMs = 1500, onProgress = null } = {}) {
        const list = Array.isArray(programs) ? programs : [];
        const resolvedStart = MidiManager._resolveEepromStartSlot({ startSlot, startBank, startProgram });
        const total = Math.max(0, Math.min(list.length, 500 - resolvedStart));
        const truncated = Math.max(0, list.length - total);
        let written = 0;
        for (let i = 0; i < total; i++) {
            const abs = resolvedStart + i;
            const bank = Math.floor(abs / 100);
            const prog = abs % 100;
            const status = await this.writeEepromProgram(list[i], bank, prog, { timeoutMs });
            if (!status || !status.ok) {
                return {
                    written,
                    truncated,
                    failedAt: { bank, program: prog, slot: abs, label: MidiManager.formatEepromSlotLabel(abs), index: i, status }
                };
            }
            written++;
            if (onProgress) onProgress(written, total, { bank, program: prog, slot: abs });
        }
        return { written, truncated, failedAt: null };
    }

    /**
     * Queries addressed RAM program for Layer A (0) or B (1) via 0x44 -> 0x04 + STATUS.
     */
    async queryAddressedProgram(layer = 0, timeoutMs = 800) {
        if (this.isUnsupportedFirmware) return null;
        const targetLayer = layer ? 1 : 0;
        const result = await this._enqueueSysExQuery(
            buildQueryAddressedProgram(targetLayer),
            CMD_LOAD_ADDRESSED,
            timeoutMs,
            { expectedLayer: targetLayer }
        );
        if (result) {
            this.markHardwareResponsive(true);
            this._markV31Detected();
        }
        return result;
    }

    /**
     * Sends a 219-byte addressed RAM program (0x04 <layer> P) and awaits 0x0F STATUS.
     */
    async sendAddressedProgram(progOrBytes, targetLayer = 0, bank = undefined, programIdx = undefined, { timeoutMs = 800, maxBusyRetries = 2, busyRetryDelayMs = 150 } = {}) {
        if (!this.outPort) {
            throw new Error('No MIDI Output port selected');
        }
        if (this.isUnsupportedFirmware) {
            throw new Error('Connected MicroMonsta 2 firmware is outdated. Please update to firmware v3.1 or newer.');
        }
        const resolvedBank = bank !== undefined ? bank : (progOrBytes && progOrBytes.hardwareBank !== undefined ? progOrBytes.hardwareBank : 0);
        const resolvedProg = programIdx !== undefined ? programIdx : (progOrBytes && progOrBytes.hardwareProgram !== undefined ? progOrBytes.hardwareProgram : 0);
        const layer = targetLayer ? 1 : 0;
        const sysex = encodeAddressedProgramSysEx(progOrBytes, layer, resolvedBank, resolvedProg);
        return this._enqueueSysExQuery(sysex, CMD_STATUS, timeoutMs, { maxBusyRetries, busyRetryDelayMs });
    }

    /**
     * Runs the recommended v3.1 connection handshake: 0x7F -> 0x48 -> 0x49 -> (optional 0x71).
     * Stops before 0x48 if hardware reports outdated firmware; returns `{ protocol: null }` if 0x7F times out.
     */
    async connectHandshake({ autoSyncChannel = true, includeWavetables = true } = {}) {
        const fwId = await this.queryFirmwareId(500);
        if (!fwId) {
            return { protocol: null, fwId: null, sysInfo: null, activeRam: null, wavetableNames: null };
        }
        if (this.isUnsupportedFirmware) {
            return { protocol: this.detectedFirmwareProfile, fwId, sysInfo: null, activeRam: null, wavetableNames: null };
        }
        const sysInfo = await this.querySystemSettings(500, { autoSyncChannel });
        const activeRam = await this.queryActiveRamState(800);
        const wavetableNames = includeWavetables ? await this.queryWavetableNames(1500) : null;
        return { protocol: 'v3.1', fwId, sysInfo, activeRam, wavetableNames };
    }

    /**
     * Queries SYSTEM RAM settings via public v3.1 command 0x48 -> 0x08 + STATUS.
     * Optionally syncs local `baseChannel` to the hardware's configured MIDI channel.
     */
    async querySystemSettings(timeoutMs = 500, { autoSyncChannel = true } = {}) {
        if (this.isUnsupportedFirmware) return null;
        const sysInfo = await this._enqueueSysExQuery(SYSEX_QUERY_SYSTEM, CMD_SYSTEM_DUMP, timeoutMs);
        if (sysInfo) {
            this.markHardwareResponsive(true);
            this._applyHardwareSystemInfo(sysInfo, { autoSyncChannel });
        }
        return sysInfo;
    }

    _profileFromSemver(fwId) {
        if (!fwId) return null;
        if (fwId.major < 3) return 'v2';
        if (fwId.major === 3 && fwId.minor < 1) return 'v3.0';
        return 'v3.1';
    }

    _fwIdByteForProfile(profile) {
        if (profile === 'v2') return SYSEX_V2_FW_ID;
        if (profile === 'v3.0') return SYSEX_V3_0_FW_ID;
        return SYSEX_V3_1_FW_ID;
    }

    /**
     * Queries installed firmware version via public v3.1 command 0x7F -> 0x3F + STATUS.
     * Resolves with `{ major, minor, patch, label }` or `null` on timeout/older firmware.
     */
    async queryFirmwareId(timeoutMs = 500) {
        const result = await this._enqueueSysExQuery(SYSEX_QUERY_FW_ID, CMD_FW_ID_REPLY, timeoutMs);
        if (result) {
            const profile = this._profileFromSemver(result);
            this.markHardwareResponsive(true);
            this.setDetectedFirmware(profile, this._fwIdByteForProfile(profile), result);
        }
        return result;
    }

    /**
     * Queries all 48 hardware wavetable names via public v3.1 command 0x71 -> 0x31 + STATUS.
     * Does not interrupt audio. Resolves with `string[48]` or `null`.
     */
    async queryWavetableNames(timeoutMs = 1500) {
        const names = await this._enqueueSysExQuery(SYSEX_QUERY_WT_NAMES, CMD_WT_NAMES_REPLY, timeoutMs);
        if (names) {
            this.hardwareWavetableNames = names;
            this.markHardwareResponsive(true);
            this.emit('wavetable-names-received', { names });
        }
        return names;
    }

    /**
     * Writes a wavetable directly to hardware flash slot WT01..WT48 (0-based 0..47).
     * Never auto-retries on error. Sets `wavetableRecoverySlot` on ERROR/timeout/send failure
     * so the user can resend the same slot if the synth displays "Retry same block".
     */
    async writeWavetable(wavetableOrRecord, slotIndex, { name = null, timeoutMs = 30000 } = {}) {
        if (!this.inPort || !this.outPort) {
            throw new Error('Connect MicroMonsta 2 MIDI Input and Output first.');
        }
        if (this.isUnsupportedFirmware) {
            throw new Error('Connected MicroMonsta 2 firmware is outdated. Please update to firmware v3.1 or newer.');
        }
        if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= MM2_WT_SLOTS) {
            throw new Error('Choose a wavetable slot between WT01 and WT48.');
        }
        const wtLabel = `WT${String(slotIndex + 1).padStart(2, '0')}`;
        if (this.wavetableRecoverySlot !== null && slotIndex !== this.wavetableRecoverySlot) {
            const recLabel = `WT${String(this.wavetableRecoverySlot + 1).padStart(2, '0')}`;
            throw new Error(`Retry ${recLabel} before replacing another wavetable. Keep the synth powered on.`);
        }
        if (this.isWavetableWriting) {
            throw new Error('A wavetable transfer is already in progress.');
        }
        const sysex = WavetableEngine.encodeWavetableSysEx(wavetableOrRecord, slotIndex, name);
        this.isWavetableWriting = true;
        this.emit('wavetable-write-state', { writing: true, slot: slotIndex, recoverySlot: this.wavetableRecoverySlot });
        try {
            const res = await this._enqueueSysExQuery(sysex, CMD_STATUS, timeoutMs, { maxBusyRetries: 0 });
            if (res && res.ok) {
                this.wavetableRecoverySlot = null;
                this.markHardwareResponsive(true);
                let namesRefreshed = false;
                try {
                    const names = await this.queryWavetableNames(2500);
                    namesRefreshed = Array.isArray(names);
                } catch (_) {
                    namesRefreshed = false;
                }
                return { ok: true, slot: slotIndex, wtLabel, namesRefreshed };
            }
            if (res && (res.code === STATUS_BUSY || res.code === STATUS_INVALID)) {
                throw new Error(`${wtLabel} transfer rejected (${res.name}). No flash data was overwritten.`);
            }
            this.wavetableRecoverySlot = slotIndex;
            const reason = res && res.name ? res.name : 'TIMEOUT';
            throw new Error(`${wtLabel} transfer failed (${reason}). Keep the synth powered on. If its display says "Retry same block", resend ${wtLabel} to recover the four-table sector.`);
        } finally {
            this.isWavetableWriting = false;
            this.emit('wavetable-write-state', { writing: false, slot: slotIndex, recoverySlot: this.wavetableRecoverySlot });
        }
    }

    /**
     * Validates, decodes, and routes an incoming MM2 SysEx frame (STATUS, FW ID, WT names, or program dump).
     * @param {Uint8Array} data
     */
    handleCompleteSysEx(data) {
        const statusObj = parseStatusSysEx(data);
        if (statusObj) {
            this.emit('status-received', statusObj);
            if (!this._pendingQuery && this._awaitingLegacyStatus) {
                this._clearLegacyStatusWait();
                this._runNextQuery();
                return;
            }
            this._handleQueryStatus(statusObj);
            return;
        }

        const sysInfo = parseSystemSysEx(data);
        if (sysInfo) {
            if (this._pendingQuery && this._pendingQuery.expectedReplyCmd === CMD_SYSTEM_DUMP) {
                this._pendingQuery.hasReply = true;
                this._pendingQuery.replyData = sysInfo;
            } else {
                this.markHardwareResponsive(true);
                this._applyHardwareSystemInfo(sysInfo, { autoSyncChannel: true });
            }
            return;
        }

        const fwId = parseFirmwareIdSysEx(data);
        if (fwId) {
            if (this._pendingQuery && this._pendingQuery.expectedReplyCmd === CMD_FW_ID_REPLY) {
                this._pendingQuery.hasReply = true;
                this._pendingQuery.replyData = fwId;
            } else {
                const profile = this._profileFromSemver(fwId);
                this.markHardwareResponsive(true);
                this.setDetectedFirmware(profile, this._fwIdByteForProfile(profile), fwId);
            }
            return;
        }

        const wtNames = parseWavetableNamesSysEx(data);
        if (wtNames) {
            if (this._pendingQuery && this._pendingQuery.expectedReplyCmd === CMD_WT_NAMES_REPLY) {
                this._pendingQuery.hasReply = true;
                this._pendingQuery.replyData = wtNames;
            } else {
                this.hardwareWavetableNames = wtNames;
                this.markHardwareResponsive(true);
                this.emit('wavetable-names-received', { names: wtNames });
            }
            return;
        }

        const activeRam = parseActiveRamSysEx(data);
        if (activeRam) {
            if (!activeRam.isNotification && this._pendingQuery && this._pendingQuery.expectedReplyCmd === CMD_ACTIVE_RAM) {
                this._pendingQuery.hasReply = true;
                this._pendingQuery.replyData = activeRam;
            } else {
                this.hardwareSystemMode = activeRam.systemMode;
                if (activeRam.combi && activeRam.combi.common) {
                    this.hardwareCombiMode = activeRam.combi.common.combiMode;
                }
                this.markHardwareResponsive(true);
                this._markV31Detected();
                this.emit('panel-state-received', activeRam);
            }
            return;
        }

        const combiDump = parseCombiSysEx(data);
        if (combiDump) {
            if (combiDump.cmd === CMD_LOAD_COMBI) {
                if (this._pendingQuery && this._pendingQuery.expectedReplyCmd === CMD_LOAD_COMBI) {
                    this._pendingQuery.hasReply = true;
                    this._pendingQuery.replyData = combiDump;
                } else {
                    this.hardwareCombiMode = combiDump.common.combiMode;
                    this.markHardwareResponsive(true);
                    this._markV31Detected();
                    this.emit('combi-received', combiDump);
                }
            } else if (
                combiDump.cmd === CMD_EEPROM_COMBI &&
                this._pendingQuery &&
                this._pendingQuery.expectedReplyCmd === CMD_EEPROM_COMBI
            ) {
                this._pendingQuery.hasReply = true;
                this._pendingQuery.replyData = combiDump;
            }
            return;
        }

        const eepromProg = parseEepromProgramSysEx(data);
        if (eepromProg) {
            if (this._pendingQuery && this._pendingQuery.expectedReplyCmd === CMD_EEPROM_PROG) {
                this._pendingQuery.hasReply = true;
                this._pendingQuery.replyData = eepromProg;
            }
            return;
        }

        const addressed = parseAddressedProgramSysEx(data);
        if (addressed) {
            if (
                this._pendingQuery &&
                this._pendingQuery.expectedReplyCmd === CMD_LOAD_ADDRESSED &&
                (this._pendingQuery.expectedLayer === undefined || this._pendingQuery.expectedLayer === addressed.layer)
            ) {
                this._pendingQuery.hasReply = true;
                this._pendingQuery.replyData = addressed;
            } else {
                const program = new MM2Program(addressed.rawBytes);
                program.setHardwareAddress(addressed.bank, addressed.program);
                this.markHardwareResponsive(true);
                this._markV31Detected();
                this.emit('program-received', {
                    program,
                    slot: addressed.layer,
                    rawBytes: addressed.rawBytes,
                    version: 3,
                    subVersion: addressed.subVersion,
                    bank: addressed.bank,
                    programNumber: addressed.program,
                    isProbe: false
                });
            }
            return;
        }

        const version = validateSysEx(data);
        if (version > 0) {
            const subVersion = getSysExSubVersion(data);
            const preserveSemver = this.detectedFirmwareSemver && this.detectedFirmwareProfile === subVersion
                ? this.detectedFirmwareSemver
                : null;
            this.setDetectedFirmware(subVersion || version, data[OFFSET_FW], preserveSemver);
            const normalized = normalizeProgram(data);
            const program = new MM2Program(normalized);
            const targetCmd = normalized[6]; // 1: A, 2: B, 3: Active (every hardware reply uses 0x03)
            let slot;
            if (targetCmd === CMD_LOAD_B) {
                slot = 1;
                this.clearPendingDumpSlot(1);
            } else if (targetCmd === CMD_LOAD_A) {
                slot = 0;
                this.clearPendingDumpSlot(0);
            } else if (this._pendingDumpQueue.length > 0) {
                const req = this._pendingDumpQueue.shift();
                slot = req.slot;
                this.lastFetchedSlot = this._pendingDumpQueue.length > 0 ? this._pendingDumpQueue[0].slot : 0;
            } else {
                slot = this.lastFetchedSlot || 0;
                this.lastFetchedSlot = 0; // Consume fetch target slot so subsequent dumps default to Slot A
            }

            console.log(`[MIDI In] MM2 Program received: "${program.name}" for Slot ${slot === 0 ? 'A' : 'B'} (${data.length} bytes)`);
            // Wait briefly for the trailing 0x0F STATUS of a legacy 0x41/0x42 read before dispatching queued v3.1 queries
            if (!this._pendingQuery && data[OFFSET_CMD] === CMD_LOAD_ACTIVE && data[OFFSET_FW] === SYSEX_V3_1_FW_ID) {
                this._beginLegacyStatusWait();
            }
            const isProbe = this._isProbing;
            const probeCb = isProbe
                ? this._finishProbe({ clearProbing: true, emitEnd: true, success: true, invokeCallback: false })
                : null;
            this.markHardwareResponsive(true);
            const payload = {
                program,
                slot,
                rawBytes: normalized,
                version,
                subVersion,
                isProbe
            };
            this.emit('program-received', payload);
            if (probeCb) {
                probeCb(payload);
            }
        }
    }

    /**
     * Decodes accumulated per-channel incoming NRPN MSB/LSB + Data MSB/LSB bytes into a parameter edit.
     * Applies 7-bit parameters immediately on CC 6; applies 8-bit/14-bit (`long`) parameters only on CC 38.
     * @param {number} channel Zero-based MIDI channel (0-15)
     * @param {boolean} [isLsb=false] True when triggered by CC 38 (Data Entry LSB)
     * @param {number} [dataLsb=0] Value of CC 38
     */
    dispatchIncomingNRPN(channel, isLsb = false, dataLsb = 0) {
        const state = this._getNrpnState(channel);
        if (state.msb === null || state.lsb === null || state.dataMsb === null) {
            return;
        }
        if (this.isUnsupportedFirmware) return;
        const nrpnNum = (state.msb << 7) | state.lsb;
        const chA = this.baseChannel === 15 ? 0 : (Number(this.baseChannel) || 0);

        // COMBI NRPNs (1024..1034) arrive only on Layer A's channel
        const combiDef = (typeof COMBI_NRPN_TO_PARAM !== 'undefined') ? COMBI_NRPN_TO_PARAM.get(nrpnNum) : null;
        if (combiDef) {
            if (channel !== chA) return;
            let raw;
            if (combiDef.long) {
                if (!isLsb) return;
                raw = (state.dataMsb << 7) | (dataLsb & 127);
            } else {
                if (isLsb) return;
                raw = state.dataMsb;
            }
            const clamped = clamp(raw, combiDef.min, combiDef.max);
            if (combiDef.field === 'combiMode') {
                this.hardwareCombiMode = clamped;
            }
            this.markHardwareResponsive(true);
            this.emit('combi-parameter-received', {
                key: combiDef.key,
                field: combiDef.field,
                value: clamped,
                nrpn: nrpnNum
            });
            return;
        }

        // SYSTEM NRPNs (2048..2082) arrive only on Layer A's channel (7-bit)
        const sysDef = (typeof SYSTEM_NRPN_TO_PARAM !== 'undefined') ? SYSTEM_NRPN_TO_PARAM.get(nrpnNum) : null;
        if (sysDef) {
            if (channel !== chA || isLsb) return;
            const clamped = clamp(state.dataMsb, sysDef.min, sysDef.max);
            this._applySystemField(sysDef.field, clamped);
            this.markHardwareResponsive(true);
            this.emit('system-parameter-received', {
                key: sysDef.key,
                field: sysDef.field,
                value: clamped,
                nrpn: nrpnNum
            });
            return;
        }

        const paramDef = NRPN_TO_PARAM.get(nrpnNum);
        if (!paramDef) return;

        let val;
        if (paramDef.long) {
            if (!isLsb) return; // Wait for CC 38 before applying 8-bit/14-bit parameters
            val = (state.dataMsb << 7) | (dataLsb & 127);
        } else {
            if (isLsb) return; // Ignore CC 38 for 7-bit parameters
            val = state.dataMsb;
        }

        const slot = this._slotForChannel(channel);
        this.markHardwareResponsive(true);
        this.emit('parameter-received', {
            paramKey: paramDef.key,
            value: val,
            slot,
            source: 'nrpn',
            nrpn: nrpnNum
        });
    }

    /** Zero-based MIDI channel for Part B (`(baseChannel + 1) % 16`, or 15 in MPE mode). */
    get partBChannel() {
        if (this.baseChannel === 15) return 15;
        return (this.baseChannel + 1) & 0x0F;
    }

    /** Returns `1` when `channel` matches Part B, otherwise `0` (Part A). */
    _slotForChannel(channel) {
        return channel === this.partBChannel ? 1 : 0;
    }

    /** Active 0-indexed MIDI channel (`baseChannel + activeSlot`, or 0/15 in MPE mode). */
    get targetChannel() {
        if (this.baseChannel === 15) {
            return this.activeSlot === 1 ? 15 : 0;
        }
        return (this.baseChannel + this.activeSlot) & 0x0F;
    }

    /**
     * Builds standard 7-bit MIDI NRPN message
     */
    static buildNRPN7(channel, nrpnNum, value) {
        const status = (MIDI_STATUS_CC | (channel & 0x0F));
        return new Uint8Array([
            status, CC_NRPN_MSB, (nrpnNum >> 7) & 127,
            status, CC_NRPN_LSB, nrpnNum & 127,
            status, CC_DATA_MSB, value & 127
        ]);
    }

    /**
     * Builds standard 14-bit MIDI NRPN message
     */
    static buildNRPN14(channel, nrpnNum, value) {
        const status = (MIDI_STATUS_CC | (channel & 0x0F));
        return new Uint8Array([
            status, CC_NRPN_MSB, (nrpnNum >> 7) & 127,
            status, CC_NRPN_LSB, nrpnNum & 127,
            status, CC_DATA_MSB, (value >> 7) & 127,
            status, CC_DATA_LSB, value & 127
        ]);
    }

    /**
     * Transmits a MIDI message and emits `'midi-out'`.
     * @param {Uint8Array} msg
     * @param {Object} eventPayload
     * @param {string} errorLabel
     * @param {Object} [options]
     * @param {boolean} [options.rethrow=false]
     * @param {boolean} [options.warnOnError=false]
     * @param {string|null} [options.logMessage=null]
     * @returns {boolean}
     */
    _sendMidi(msg, eventPayload, errorLabel, { rethrow = false, warnOnError = false, logMessage = null } = {}) {
        try {
            this.outPort.send(msg);
            if (logMessage) console.log(logMessage);
            this.emit('midi-out', eventPayload);
            return true;
        } catch (err) {
            (warnOnError ? console.warn : console.error)(`Failed to send ${errorLabel}:`, err);
            if (rethrow) throw err;
            return false;
        }
    }

    /**
     * Sends a parameter value to MM2 via NRPN.
     * When liveSync is enabled, parameter tweaks stream in real-time to the MM2 edit buffer.
     * NRPN parameter edits alter the live RAM buffer and are non-destructive.
     */
    sendParameter(paramKey, value, force = false) {
        if (!this.outPort) return false;
        if (!this.liveSync && !force) return false;
        if (this.isUnsupportedFirmware) return false;

        const ch = this.targetChannel;
        const def = PARAM_MAP.get(paramKey);
        if (!def || def.nrpn === undefined) return false;

        const msg = def.long
            ? MidiManager.buildNRPN14(ch, def.nrpn, value)
            : MidiManager.buildNRPN7(ch, def.nrpn, value);

        return this._sendMidi(msg, { type: 'nrpn', key: paramKey, value, bytes: msg }, 'MIDI NRPN');
    }

    /**
     * Applies a single SYSTEM parameter update to cached hardware state and syncs local baseChannel.
     * @param {string} field SYSTEM field name
     * @param {number} value Clamped parameter value
     */
    _applySystemField(field, value) {
        if (!this.hardwareSystemSettings) this.hardwareSystemSettings = {};
        this.hardwareSystemSettings[field] = value;
        if (field === 'systemMode') this.hardwareSystemMode = value;
        else if (field === 'midiFeedback') this.hardwareMidiFeedback = value;
        else if (field === 'baseChannel') {
            this.hardwareBaseChannel = value;
            if (this.baseChannel !== value) {
                this.baseChannel = value;
                this.saveSettings();
                this.emit('base-channel-changed', this.baseChannel);
            }
        }
    }

    /**
     * Sends a 7-bit SYSTEM parameter change (NRPN 2048..2082) on Layer A's MIDI channel.
     * Accepts a SYSTEM_PARAM_MAP key, field name, or numeric NRPN address.
     */
    sendSystemNrpn(keyOrNrpn, value) {
        if (!this.outPort || this.isUnsupportedFirmware) return false;
        const def = typeof SYSTEM_PARAM_MAP !== 'undefined'
            ? (SYSTEM_PARAM_MAP.get(keyOrNrpn) || (typeof keyOrNrpn === 'number' && typeof SYSTEM_NRPN_TO_PARAM !== 'undefined' ? SYSTEM_NRPN_TO_PARAM.get(keyOrNrpn) : null))
            : null;
        const nrpnNum = def ? def.nrpn : Number(keyOrNrpn);
        if (!Number.isFinite(nrpnNum)) return false;
        const clamped = def ? clamp(Math.round(value), def.min, def.max) : clamp(Math.round(value), 0, 127);

        // Channel changes must be transmitted on the current hardware channel first, then switch
        const txBase = (nrpnNum === 2049 && this.hardwareBaseChannel !== null)
            ? this.hardwareBaseChannel
            : (Number(this.baseChannel) || 0);
        const chA = txBase === 15 ? 0 : txBase;
        const msg = MidiManager.buildNRPN7(chA, nrpnNum, clamped);
        const ok = this._sendMidi(msg, { type: 'nrpn-system', nrpn: nrpnNum, value: clamped, bytes: msg }, 'SYSTEM NRPN');
        if (!ok) return false;

        if (def) {
            this._applySystemField(def.field, clamped);
        } else if (!this.hardwareSystemSettings) {
            this.hardwareSystemSettings = {};
        }
        return true;
    }

    /**
     * Sends a COMBI common parameter (NRPN 1024..1034) on Layer A's channel.
     */
    sendCombiParameter(keyOrField, value, force = false) {
        if (!this.outPort || (!this.liveSync && !force) || this.isUnsupportedFirmware) return false;
        const def = typeof COMBI_PARAM_MAP !== 'undefined' ? COMBI_PARAM_MAP.get(keyOrField) : null;
        if (!def) return false;
        const chA = this.baseChannel === 15 ? 0 : (Number(this.baseChannel) || 0);
        const clamped = clamp(Math.round(value), def.min, def.max);
        if (def.field === 'combiMode') {
            this.hardwareCombiMode = clamped;
        }
        const msg = def.long
            ? MidiManager.buildNRPN14(chA, def.nrpn, clamped)
            : MidiManager.buildNRPN7(chA, def.nrpn, clamped);
        return this._sendMidi(msg, { type: 'nrpn-combi', key: def.key, field: def.field, value: clamped, bytes: msg }, 'COMBI NRPN');
    }

    /**
     * Sets hardware MIDI feedback mode via SYSTEM NRPN 2050 (`3` = NRPN + SysEx)
     * and re-queries 0x48 SYSTEM RAM to confirm the updated hardware state.
     */
    async setHardwareMidiFeedback(mode = 3, timeoutMs = 500) {
        if (!this.sendSystemNrpn(2050, mode)) return null;
        if (!this.inPort || typeof this.inPort.open === 'undefined' && !this.outPort) {
            return null;
        }
        return this.querySystemSettings(timeoutMs, { autoSyncChannel: true });
    }

    /**
     * Sends a complete program to the synth via SysEx
     * @param {MM2Program} program 
     * @param {number} targetSlot 0 for A, 1 for B, -1 for active
     */
    sendProgram(program, targetSlot = -1) {
        if (!this.outPort) {
            throw new Error('No MIDI Output port selected');
        }
        if (this.isUnsupportedFirmware) {
            throw new Error('Connected MicroMonsta 2 firmware is outdated. Please update to firmware v3.1 or newer.');
        }

        const sysex = program.toSysEx(targetSlot);
        return this._sendMidi(
            sysex,
            { type: 'sysex', name: program.name, bytes: sysex },
            'SysEx program',
            { rethrow: true, logMessage: `[MIDI Out] Sent Program "${program.name}" to Slot ${targetSlot}` }
        );
    }

    /**
     * Requests MM2 to dump the current sound program for Part A (0) or Part B (1).
     * This is a read-only query that does not modify hardware memory.
     */
    fetchProgram(slot = 0) {
        if (!this.outPort) return false;
        const reqSlot = slot === 1 ? 1 : 0;
        const entry = { slot: reqSlot };
        this._pendingDumpQueue.push(entry);
        this.lastFetchedSlot = reqSlot;
        const msg = new Uint8Array(reqSlot === 1 ? SYSEX_FETCH_B : SYSEX_FETCH_A);
        const sent = this._sendMidi(
            msg,
            { type: 'fetch-request', slot: reqSlot, bytes: msg },
            'fetch request',
            { warnOnError: true, logMessage: `[MIDI Out] Requested hardware dump for Part ${reqSlot === 1 ? 'B' : 'A'}` }
        );
        if (!sent) {
            const idx = this._pendingDumpQueue.lastIndexOf(entry);
            if (idx !== -1) this._pendingDumpQueue.splice(idx, 1);
            this.lastFetchedSlot = this._pendingDumpQueue.length > 0 ? this._pendingDumpQueue[0].slot : 0;
        }
        return sent;
    }

    /**
     * Sends a test note on / off for sound auditioning
     */
    sendNote(noteNumber, velocity = 100, on = true) {
        if (!this.outPort) return;
        const status = (on ? 0x90 : 0x80) | this.targetChannel;
        this.outPort.send(new Uint8Array([status, noteNumber & 127, velocity & 127]));
    }

    /**
     * Sends MIDI All Notes Off (CC 123 = 0) on the active target channel
     */
    sendAllNotesOff() {
        if (!this.outPort) return;
        const status = 0xB0 | this.targetChannel;
        this.outPort.send(new Uint8Array([status, 123, 0]));
    }

    /** Loads persisted MIDI port and preference settings from `localStorage`. */
    loadSettings() {
        if (typeof window === 'undefined') return;
        try {
            const raw = window.localStorage.getItem(MidiManager.SETTINGS_KEY);
            if (raw) {
                const s = JSON.parse(raw);
                this.savedInPortId = s.savedInPortId || '';
                this.savedInPortName = s.savedInPortName || '';
                this.savedOutPortId = s.savedOutPortId || '';
                this.savedOutPortName = s.savedOutPortName || '';
                this.baseChannel = s.baseChannel !== undefined ? s.baseChannel : 14;
                this.liveSync = s.liveSync ?? false;
                this.autoCapture = s.autoCapture ?? true;
                this.periodicCheck = s.periodicCheck ?? false;
            }
        } catch (e) {
            console.warn('Failed to parse MIDI settings from localStorage', e);
        }
        if (this.periodicCheck) {
            this.startPeriodicCheck();
        }
    }

    /** Saves current MIDI port and preference settings to `localStorage`. */
    saveSettings() {
        if (typeof window === 'undefined') return;
        try {
            const s = {
                savedInPortId: this.savedInPortId,
                savedInPortName: this.savedInPortName,
                savedOutPortId: this.savedOutPortId,
                savedOutPortName: this.savedOutPortName,
                baseChannel: this.baseChannel,
                liveSync: this.liveSync,
                autoCapture: this.autoCapture,
                periodicCheck: this.periodicCheck
            };
            window.localStorage.setItem(MidiManager.SETTINGS_KEY, JSON.stringify(s));
        } catch (e) {
            console.warn('Failed to save MIDI settings to localStorage', e);
        }
    }
}
