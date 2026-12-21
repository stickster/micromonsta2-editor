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
        this.baseChannel = 14; // Default to Channel 15 (0-indexed 14) for MM2 hardware setup
        this.savedBaseChannel = undefined;
        this.activeSlot = 0;  // 0 for Part A, 1 for Part B
        this.liveSync = false; // Configurable: Live Sync vs Staged Commit
        this.autoCapture = true; // Automatically loads incoming SysEx dumps
        this.periodicCheck = false; // Periodic idle probe for downstream MM2 hardware
        this.isLeader = true; // Elected leader runs periodic hardware polling
        this.lastFetchedSlot = 0; // Tracks most recently requested slot (0=Part A, 1=Part B)
        this.hardwareResponsive = null; // null: unknown/untested, true: responding, false: unresponsive
        this.detectedFirmwareVersion = null; // null: undetected (defaults to 3), 2: v2.x, 3: v3.x
        this.detectedFirmwareProfile = null; // null | 'v2' | 'v3.0' | 'v3.1'
        this.detectedFirmwareSemver = null;  // { major, minor, patch, label } | null
        this.firmwareOverride = 'auto';      // 'auto' | 'v3.1' | 'v3.0' | 'v2'
        this.detectedFwId = null; // Raw OFFSET_FW byte from hardware SysEx dump
        this.hardwareWavetableNames = null;  // string[48] | null from 0x71/0x31 query
        this.permissionError = null;
        this.savedInPortId = '';
        this.savedInPortName = '';
        this.savedOutPortId = '';
        this.savedOutPortName = '';
        this._mm2DetectedState = false;
        this._probeTimeout = null;
        this._remoteProbeTimeout = null;
        this._isProbing = false;
        this._probeCallback = null;
        this._periodicCheckInterval = null;
        this._lastMidiActivity = Date.now();

        // Serialized v3.1 SysEx query queue (one command in flight at a time)
        this._pendingQuery = null;
        this._queryQueue = [];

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

        // Auto-migrate baseChannel to 14 (Channel 15) if MM2 detected and baseChannel is 0 (stale Channel 1 default)
        if ((this.isMM2Port(this.inPort) || this.isMM2Port(this.outPort)) && (this.baseChannel === 0 || this.savedBaseChannel === 0)) {
            console.log('[MidiManager] Detected MM2 with Channel 1. Auto-migrating base channel to 14 (Channel 15).');
            this.baseChannel = 14;
            this.savedBaseChannel = 14;
            this.saveSettings();
            this.emit('base-channel-changed', this.baseChannel);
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

    /** Effective firmware profile ('v3.1' | 'v3.0' | 'v2'). Defaults to 'v3.1' offline. */
    get effectiveFirmwareProfile() {
        if (this.firmwareOverride && this.firmwareOverride !== 'auto') {
            return this.firmwareOverride;
        }
        if (this.detectedFirmwareProfile) {
            return this.detectedFirmwareProfile;
        }
        if (this.detectedFirmwareVersion === 2) {
            return 'v2';
        }
        return 'v3.1';
    }

    /** Effective firmware version (`2` or `3`, defaulting to `3` before detection). */
    get effectiveFirmwareVersion() {
        return this.effectiveFirmwareProfile === 'v2' ? 2 : 3;
    }

    get isV31() {
        return this.effectiveFirmwareProfile === 'v3.1';
    }

    get isV30() {
        return this.effectiveFirmwareProfile === 'v3.0';
    }

    /** Sets the manual firmware profile override ('auto' | 'v3.1' | 'v3.0' | 'v2'). */
    setFirmwareOverride(profile) {
        const valid = ['auto', 'v3.1', 'v3.0', 'v2'];
        const next = valid.includes(profile) ? profile : 'auto';
        const changed = this.firmwareOverride !== next;
        this.firmwareOverride = next;
        this.saveSettings();
        if (changed) {
            this.emit('firmware-detected', {
                version: this.effectiveFirmwareVersion,
                profile: this.effectiveFirmwareProfile,
                detectedVersion: this.detectedFirmwareVersion,
                detectedProfile: this.detectedFirmwareProfile,
                semver: this.detectedFirmwareSemver,
                fwId: this.detectedFwId,
                override: this.firmwareOverride
            });
        }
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
                version: this.effectiveFirmwareVersion,
                profile: this.effectiveFirmwareProfile,
                detectedVersion: this.detectedFirmwareVersion,
                detectedProfile: this.detectedFirmwareProfile,
                semver: this.detectedFirmwareSemver,
                fwId: this.detectedFwId,
                override: this.firmwareOverride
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
            if (idleTime >= 10000 && !this._probeTimeout) {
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

        this._isProbing = true;
        this._probeCallback = onComplete;
        if (emitProbeEvents) {
            this.emit('probe-start', { timeoutMs });
        }

        let remainingRetries = Math.max(0, retries);
        const scheduleAttemptTimeout = () => {
            this._probeTimeout = setTimeout(() => {
                this._probeTimeout = null;
                if (!this.inPort || !this.outPort) {
                    this.cancelProbe();
                    return;
                }
                if (remainingRetries > 0) {
                    remainingRetries--;
                    this.fetchProgram(slot);
                    scheduleAttemptTimeout();
                    return;
                }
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
            }, timeoutMs);
        };

        scheduleAttemptTimeout();
        const sent = this.fetchProgram(slot);
        if (!sent) {
            this.cancelProbe();
            return false;
        }
        return true;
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

    _cancelAllQueries() {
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
        if (this._pendingQuery || this._queryQueue.length === 0) return;
        const job = this._queryQueue.shift();
        if (!this.outPort) {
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
                entry.resolve(entry.hasReply ? entry.replyData : null);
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
            entry.resolve(null);
            this._runNextQuery();
        }
    }

    _enqueueSysExQuery(requestBytes, expectedReplyCmd, timeoutMs = 800, { maxBusyRetries = 2, busyRetryDelayMs = 150 } = {}) {
        return new Promise((resolve) => {
            if (!this.outPort) {
                resolve(null);
                return;
            }
            this._queryQueue.push({
                requestBytes,
                expectedReplyCmd,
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
                        entry.resolve(null);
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
        if (statusObj.code === STATUS_OK && entry.hasReply) {
            entry.resolve(entry.replyData);
        } else {
            entry.resolve(null);
        }
        this._runNextQuery();
    }

    /**
     * Queries installed firmware version via public v3.1 command 0x7F -> 0x3F + STATUS.
     * Resolves with `{ major, minor, patch, label }` or `null` on timeout/older firmware.
     */
    async queryFirmwareId(timeoutMs = 500) {
        const result = await this._enqueueSysExQuery(SYSEX_QUERY_FW_ID, CMD_FW_ID_REPLY, timeoutMs);
        if (result) {
            const profile = (result.major > 3 || (result.major === 3 && result.minor >= 1)) ? 'v3.1' : 'v3.0';
            this.markHardwareResponsive(true);
            this.setDetectedFirmware(profile, profile === 'v3.1' ? SYSEX_V3_1_FW_ID : SYSEX_V3_0_FW_ID, result);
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
     * Validates, decodes, and routes an incoming MM2 SysEx frame (STATUS, FW ID, WT names, or program dump).
     * @param {Uint8Array} data
     */
    handleCompleteSysEx(data) {
        const statusObj = parseStatusSysEx(data);
        if (statusObj) {
            this.emit('status-received', statusObj);
            this._handleQueryStatus(statusObj);
            return;
        }

        const fwId = parseFirmwareIdSysEx(data);
        if (fwId) {
            if (this._pendingQuery && this._pendingQuery.expectedReplyCmd === CMD_FW_ID_REPLY) {
                this._pendingQuery.hasReply = true;
                this._pendingQuery.replyData = fwId;
            } else {
                const profile = (fwId.major > 3 || (fwId.major === 3 && fwId.minor >= 1)) ? 'v3.1' : 'v3.0';
                this.markHardwareResponsive(true);
                this.setDetectedFirmware(profile, profile === 'v3.1' ? SYSEX_V3_1_FW_ID : SYSEX_V3_0_FW_ID, fwId);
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
            const slot = targetCmd === 2 ? 1 : (targetCmd === 1 ? 0 : (this.lastFetchedSlot || 0));

            console.log(`[MIDI In] MM2 Program received: "${program.name}" for Slot ${slot === 0 ? 'A' : 'B'} (${data.length} bytes)`);
            const isProbe = this._isProbing;
            const probeCb = isProbe
                ? this._finishProbe({ clearProbing: true, emitEnd: true, success: true, invokeCallback: false })
                : null;
            this.lastFetchedSlot = 0; // Consume fetch target slot so subsequent dumps default to Slot A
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
        const nrpnNum = (state.msb << 7) | state.lsb;
        const paramDef = this.effectiveFirmwareVersion === 2
            ? V2_NRPN_TO_PARAM.get(nrpnNum)
            : NRPN_TO_PARAM.get(nrpnNum);
        if (!paramDef) return;

        let val;
        if (paramDef.long) {
            if (!isLsb) return; // Wait for CC 38 before applying 8-bit/14-bit parameters
            val = (state.dataMsb << 7) | (dataLsb & 127);
        } else {
            if (isLsb) return; // Ignore CC 38 for 7-bit parameters
            val = state.dataMsb;
        }

        // Translate v3.0 wire modulation source indices into canonical v3.1 numbering
        if (this.effectiveFirmwareProfile === 'v3.0' && ALL_MOD_SOURCE_KEY_SET.has(paramDef.key) && val >= 4) {
            const maxVal = paramDef.values ? paramDef.values.length - 1 : 46;
            val = clamp(val + 2, 0, maxVal);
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
     * Note: NRPN parameter edits alter the live RAM buffer and are non-destructive,
     * whereas flash memory overwrites (SysEx dump) are guarded by safeMode in sendProgram.
     */
    sendParameter(paramKey, value, force = false) {
        if (!this.outPort) return false;
        if (!this.liveSync && !force) return false;

        const ch = this.targetChannel;
        const fwProfile = this.effectiveFirmwareProfile;
        const fwVer = fwProfile === 'v2' ? 2 : 3;
        let wireVal = value;

        if (fwProfile === 'v2') {
            if (paramKey === 'MORPH_KNOB') {
                const msg = new Uint8Array([MIDI_STATUS_CC | (ch & 0x0F), 70, wireVal & 127]);
                return this._sendMidi(msg, { type: 'cc', key: paramKey, value: wireVal, cc: 70, bytes: msg }, 'MIDI CC');
            }
            if (V3_ONLY_PARAMS.has(paramKey)) return false;
            if (ALL_MOD_SOURCE_KEY_SET.has(paramKey)) {
                if (V3_ONLY_SOURCE_INDICES.has(wireVal)) return false;
                wireVal = remapV2V3EnumValue('source', wireVal, false);
            }
            if ((paramKey === 'OSC2_ALGO' || paramKey === 'OSC3_ALGO') && V3_1_ONLY_OSC23_ALGO_INDICES.has(wireVal)) return false;
            if (paramKey === 'DLY_TYPE' && V3_1_ONLY_DELAY_TYPES.has(wireVal)) return false;
            if (paramKey === 'ARP_TYPE' && V3_1_ONLY_ARP_TYPES.has(wireVal)) return false;
        } else if (fwProfile === 'v3.0') {
            if (ALL_MOD_SOURCE_KEY_SET.has(paramKey)) {
                if (V3_1_ONLY_SOURCE_INDICES.has(wireVal)) return false;
                if (wireVal >= 6) wireVal -= 2;
            }
            if ((paramKey === 'OSC2_ALGO' || paramKey === 'OSC3_ALGO') && V3_1_ONLY_OSC23_ALGO_INDICES.has(wireVal)) return false;
            if (paramKey === 'DLY_TYPE' && V3_1_ONLY_DELAY_TYPES.has(wireVal)) return false;
            if (paramKey === 'ARP_TYPE' && V3_1_ONLY_ARP_TYPES.has(wireVal)) return false;
        }

        const def = fwVer === 2 ? V2_NRPN_MAP.get(paramKey) : PARAM_MAP.get(paramKey);
        if (!def || def.nrpn === undefined) return false;

        const msg = def.long
            ? MidiManager.buildNRPN14(ch, def.nrpn, wireVal)
            : MidiManager.buildNRPN7(ch, def.nrpn, wireVal);

        return this._sendMidi(msg, { type: 'nrpn', key: paramKey, value: wireVal, bytes: msg }, 'MIDI NRPN');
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

        const fwProfile = this.effectiveFirmwareProfile;
        const fwId = fwProfile === 'v2'
            ? (this.detectedFwId ?? SYSEX_V2_FW_ID)
            : (fwProfile === 'v3.0' ? SYSEX_V3_0_FW_ID : SYSEX_V3_1_FW_ID);
        const sysex = program.toSysEx(targetSlot, fwProfile, fwId);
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
        this.lastFetchedSlot = slot === 1 ? 1 : 0;
        const msg = new Uint8Array(slot === 1 ? SYSEX_FETCH_B : SYSEX_FETCH_A);
        return this._sendMidi(
            msg,
            { type: 'fetch-request', slot, bytes: msg },
            'fetch request',
            { warnOnError: true, logMessage: `[MIDI Out] Requested hardware dump for Part ${slot === 1 ? 'B' : 'A'}` }
        );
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
                this.savedBaseChannel = s.baseChannel;
                this.baseChannel = s.baseChannel !== undefined ? s.baseChannel : 14;
                this.liveSync = s.liveSync ?? false;
                this.autoCapture = s.autoCapture ?? true;
                this.periodicCheck = s.periodicCheck ?? false;
                this.firmwareOverride = ['auto', 'v3.1', 'v3.0', 'v2'].includes(s.firmwareOverride)
                    ? s.firmwareOverride
                    : 'auto';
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
            this.savedBaseChannel = this.baseChannel;
            const s = {
                savedInPortId: this.savedInPortId,
                savedInPortName: this.savedInPortName,
                savedOutPortId: this.savedOutPortId,
                savedOutPortName: this.savedOutPortName,
                baseChannel: this.baseChannel,
                liveSync: this.liveSync,
                autoCapture: this.autoCapture,
                periodicCheck: this.periodicCheck,
                firmwareOverride: this.firmwareOverride
            };
            window.localStorage.setItem(MidiManager.SETTINGS_KEY, JSON.stringify(s));
        } catch (e) {
            console.warn('Failed to save MIDI settings to localStorage', e);
        }
    }
}
