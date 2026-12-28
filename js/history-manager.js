/**
 * History and Compare Manager for the MicroMonsta 2 Editor.
 * Manages undo/redo ring buffers, batch grouping, part/bank snapshot restoration,
 * click-and-hold history popovers, and A/B compare state.
 */
class HistoryManager {
    constructor(app) {
        this.app = app;
        this.undoStack = [];
        this.redoStack = [];
        this.maxHistory = this._loadSavedUndoLevels();
        this.wtUndoStack = [];
        this.wtRedoStack = [];
        this.maxWtHistory = this._loadSavedWtUndoLevels();
        this._activeUndoGroup = null;
        this.originalSnapshotA = app.timbreA.clone();
        this.originalSnapshotB = app.timbreB.clone();
        this.isComparing = false;
        this.compareSavedProgram = null;
        this._historyMenuEl = null;
        this._historyMenuCleanup = null;
    }

    _loadSavedUndoLevels() {
        return this._loadUndoLevelsFromKey('mm2_undo_levels');
    }

    _loadSavedWtUndoLevels() {
        return this._loadUndoLevelsFromKey('mm2_wt_undo_levels');
    }

    _loadUndoLevelsFromKey(storageKey) {
        const storedUndo = this.app._readStorage(storageKey);
        if (storedUndo !== null) {
            const parsed = parseInt(storedUndo, 10);
            if (!isNaN(parsed) && parsed >= 1 && parsed <= 100) {
                return parsed;
            }
        }
        return 20;
    }

    _isWavetableContext() {
        return !!(this.app && this.app.currentView === 'wavetables');
    }

    _pushUndoAction(action) {
        this.undoStack.push(action);
        if (this.undoStack.length > this.maxHistory) {
            this.undoStack.shift();
        }
        this.redoStack = [];
        this.updateUndoRedoUI();
    }

    recordWavetableUndo(prevSnapshot, nextSnapshot, label = 'Wavetable Change') {
        if (!prevSnapshot || !nextSnapshot) return;
        this.wtUndoStack.push({
            type: 'wt-snapshot',
            prevSnapshot,
            nextSnapshot,
            label
        });
        if (this.wtUndoStack.length > this.maxWtHistory) {
            this.wtUndoStack.shift();
        }
        this.wtRedoStack = [];
        this.updateUndoRedoUI();
    }

    setUndoLevels(levels) {
        let parsed = parseInt(levels, 10);
        if (isNaN(parsed)) parsed = 20;
        parsed = Math.min(100, Math.max(1, parsed));
        this.maxHistory = parsed;
        if (this.undoStack.length > this.maxHistory) {
            this.undoStack.splice(0, this.undoStack.length - this.maxHistory);
        }
        this.app._writeStorage('mm2_undo_levels', this.maxHistory.toString());
        this.updateUndoRedoUI();
        const input = typeof document !== 'undefined' ? document.getElementById('settings-undo-levels') : null;
        if (input && typeof document !== 'undefined' && document.activeElement !== input) {
            input.value = this.maxHistory;
        }
    }

    setWtUndoLevels(levels) {
        let parsed = parseInt(levels, 10);
        if (isNaN(parsed)) parsed = 20;
        parsed = Math.min(100, Math.max(1, parsed));
        this.maxWtHistory = parsed;
        if (this.wtUndoStack.length > this.maxWtHistory) {
            this.wtUndoStack.splice(0, this.wtUndoStack.length - this.maxWtHistory);
        }
        this.app._writeStorage('mm2_wt_undo_levels', this.maxWtHistory.toString());
        this.updateUndoRedoUI();
        const input = typeof document !== 'undefined' ? document.getElementById('settings-wt-undo-levels') : null;
        if (input && typeof document !== 'undefined' && document.activeElement !== input) {
            input.value = this.maxWtHistory;
        }
    }

    beginUndoGroup(label = '') {
        this._activeUndoGroup = {
            type: 'batch',
            label,
            slot: this.app.activeSlot,
            changes: []
        };
    }

    endUndoGroup() {
        if (!this._activeUndoGroup) return;
        const group = this._activeUndoGroup;
        this._activeUndoGroup = null;
        if (group.changes.length === 0) return;

        const first = group.changes[0];
        group.key = first.key;
        group.prevVal = first.prevVal;
        group.newVal = first.newVal;

        this._pushUndoAction(group);
    }

    recordUndo(key, prevVal, newVal, label = '') {
        if (prevVal === newVal) return;
        const actionLabel = label || (typeof PARAM_MAP !== 'undefined' && PARAM_MAP.get(key)?.label) || key;
        const action = {
            type: 'param',
            key,
            prevVal,
            newVal,
            slot: this.app.activeSlot,
            label: actionLabel
        };

        if (this._activeUndoGroup) {
            const existing = this._activeUndoGroup.changes.find(c => c.key === key);
            if (existing) {
                existing.newVal = newVal;
            } else {
                this._activeUndoGroup.changes.push({ key, prevVal, newVal });
            }
            return;
        }

        this._pushUndoAction(action);
    }

    undo() {
        if (this._isWavetableContext()) {
            this.undoWavetable();
            return;
        }
        this._applyHistoryStep(false);
    }

    redo() {
        if (this._isWavetableContext()) {
            this.redoWavetable();
            return;
        }
        this._applyHistoryStep(true);
    }

    undoWavetable() {
        this._applyWavetableHistoryStep(false);
    }

    redoWavetable() {
        this._applyWavetableHistoryStep(true);
    }

    _applyWavetableHistoryStep(isRedo) {
        const sourceStack = isRedo ? this.wtRedoStack : this.wtUndoStack;
        const targetStack = isRedo ? this.wtUndoStack : this.wtRedoStack;
        if (sourceStack.length === 0) return;

        const action = sourceStack.pop();
        targetStack.push(action);

        const prefix = isRedo ? 'Redo' : 'Undo';
        const actionLabel = this._getHistoryActionLabel(action);
        const snapshot = isRedo ? action.nextSnapshot : action.prevSnapshot;
        if (this.app.wavetableUI && typeof this.app.wavetableUI.applyHistorySnapshot === 'function') {
            this.app.wavetableUI.applyHistorySnapshot(snapshot);
        }
        this.updateUndoRedoUI();
        this.app.showNotification(`${prefix}: ${actionLabel}`, 'info');
    }

    _getHistoryActionLabel(action) {
        if (!action) return '';
        if (action.type === 'part-snapshot') return action.label || 'Part Change';
        if (action.type === 'bank-snapshot') return action.label || 'Bank Change';
        if (action.type === 'wt-snapshot') return action.label || 'Wavetable Change';
        return action.label || (typeof PARAM_MAP !== 'undefined' && PARAM_MAP.get(action.key)?.label) || action.key || 'Change';
    }

    _applyHistoryStep(isRedo) {
        const sourceStack = isRedo ? this.redoStack : this.undoStack;
        const targetStack = isRedo ? this.undoStack : this.redoStack;
        if (sourceStack.length === 0) return;

        const action = sourceStack.pop();
        targetStack.push(action);

        if (action.slot !== undefined && this.app.activeSlot !== action.slot) {
            this.app.selectPart(action.slot);
        }

        const prefix = isRedo ? 'Redo' : 'Undo';
        const actionLabel = this._getHistoryActionLabel(action);
        if (action.type === 'part-snapshot') {
            const rawData = isRedo ? action.newRawData : action.prevRawData;
            this._applyPartSnapshot(action.slot, rawData, isRedo ? 'redo' : 'undo', `${prefix}: ${actionLabel}`);
            return;
        }
        if (action.type === 'bank-snapshot') {
            const programs = isRedo ? action.newPrograms : action.prevPrograms;
            this._applyBankSnapshot(action.bankIndex, programs, `${prefix}: ${actionLabel}`);
            return;
        }

        const applyChange = (key, val) => {
            this.app.activeTimbre.setValue(key, val);
            if (this.app.midi.liveSync) {
                this.app.midi.sendParameter(key, val);
            }
            this.app.refreshVisualizerFor(key);
        };

        if (action.changes && Array.isArray(action.changes)) {
            for (const ch of action.changes) {
                applyChange(ch.key, isRedo ? ch.newVal : ch.prevVal);
            }
            if (action.changes.length > 0) {
                this.app._autoSwitchTabFor(action.changes[0].key);
            }
        } else {
            applyChange(action.key, isRedo ? action.newVal : action.prevVal);
            this.app._autoSwitchTabFor(action.key);
        }

        this.app.refreshEditorControls();
        this.updateUndoRedoUI();
        this.app.showNotification(`${prefix}: ${actionLabel}`, 'info');
    }

    _recordBankUndo(bankIndex, prevPrograms, newPrograms, label) {
        this._pushUndoAction({
            type: 'bank-snapshot',
            bankIndex,
            prevPrograms,
            newPrograms,
            label
        });
    }

    _applyBankSnapshot(bankIndex, programsRaw, toastMsg) {
        const bank = this.app.librarian && this.app.librarian.banks[bankIndex];
        if (!bank) return;
        bank.programs = programsRaw.map(bytes => new MM2Program(new Uint8Array(bytes)));
        if (this.app.librarian.activeBankIndex !== bankIndex) {
            this.app.librarian.activeBankIndex = bankIndex;
        }
        if (this.app.selectedProgIndices) this.app.selectedProgIndices.clear();
        this.app._lastSelectedProgIndex = null;
        this.app.librarian.saveAllBanks();
        this.app.renderLibrarianBank();
        this.updateUndoRedoUI();
        this.app.showNotification(toastMsg, 'info');
    }

    _bindClickAndHold(btn, { onClick, onHold, holdMs = 450 }) {
        if (!btn) return;
        let holdTimer = null;
        let held = false;
        let startX = 0;
        let startY = 0;

        const clearTimer = () => {
            if (holdTimer !== null) {
                clearTimeout(holdTimer);
                holdTimer = null;
            }
        };

        if (typeof btn.addEventListener === 'function') {
            btn.addEventListener('pointerdown', (e) => {
                if (btn.disabled || (e.button !== undefined && e.button !== 0)) return;
                clearTimer();
                held = false;
                startX = e.clientX || 0;
                startY = e.clientY || 0;
                holdTimer = setTimeout(() => {
                    holdTimer = null;
                    held = true;
                    onHold();
                }, holdMs);
            });

            btn.addEventListener('pointermove', (e) => {
                if (holdTimer === null) return;
                const dx = (e.clientX || 0) - startX;
                const dy = (e.clientY || 0) - startY;
                if (Math.hypot(dx, dy) > 5) {
                    clearTimer();
                }
            });

            btn.addEventListener('pointerup', clearTimer);
            btn.addEventListener('pointercancel', clearTimer);
            btn.addEventListener('dragstart', clearTimer);
        }

        btn.onclick = (e) => {
            if (held) {
                held = false;
                if (e && typeof e.preventDefault === 'function') e.preventDefault();
                if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
                return;
            }
            onClick();
        };
    }

    _closeHistoryMenu() {
        if (this._historyMenuCleanup) {
            this._historyMenuCleanup();
            this._historyMenuCleanup = null;
        }
        if (this._historyMenuEl && this._historyMenuEl.parentNode) {
            this._historyMenuEl.parentNode.removeChild(this._historyMenuEl);
        }
        this._historyMenuEl = null;
    }

    _showHistoryMenu(isRedo, anchorBtn) {
        if (typeof document === 'undefined') return;
        const isWt = this._isWavetableContext();
        const stack = isWt
            ? (isRedo ? this.wtRedoStack : this.wtUndoStack)
            : (isRedo ? this.redoStack : this.undoStack);
        if (!stack || stack.length === 0) return;

        this._closeHistoryMenu();

        const count = Math.min(stack.length, 15);
        const menu = document.createElement('div');
        menu.className = 'history-popover';
        menu.setAttribute('role', 'menu');
        menu.setAttribute('aria-label', isWt
            ? (isRedo ? 'Wavetable redo history' : 'Wavetable undo history')
            : (isRedo ? 'Redo history' : 'Undo history'));

        const header = document.createElement('div');
        header.className = 'history-popover-header';
        header.textContent = isWt
            ? (isRedo ? `Wavetable Redo (${count})` : `Wavetable Undo (${count})`)
            : (isRedo ? `Redo (${count})` : `Undo (${count})`);
        menu.appendChild(header);

        for (let i = 0; i < count; i++) {
            const action = stack[stack.length - 1 - i];
            const steps = i + 1;
            const item = document.createElement('button');
            item.type = 'button';
            item.className = 'menu-item history-popover-item';
            item.setAttribute('role', 'menuitem');
            item.setAttribute('data-steps', String(steps));
            item.textContent = this._getHistoryActionLabel(action);
            item.title = `${isRedo ? 'Redo' : 'Undo'} ${steps} ${steps === 1 ? 'step' : 'steps'}`;
            item.onclick = (ev) => {
                if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
                this._closeHistoryMenu();
                for (let s = 0; s < steps; s++) {
                    if (isWt) {
                        if (isRedo) this.redoWavetable();
                        else this.undoWavetable();
                    } else {
                        if (isRedo) this.redo();
                        else this.undo();
                    }
                }
            };
            menu.appendChild(item);
        }

        const host = (anchorBtn && (anchorBtn.parentElement || anchorBtn.parentNode)) || document.body;
        if (host && typeof host.appendChild === 'function') {
            host.appendChild(menu);
        }
        this._historyMenuEl = menu;

        if (typeof document.addEventListener === 'function') {
            const onDocPointerDown = (ev) => {
                if (menu.contains && ev.target && menu.contains(ev.target)) return;
                this._closeHistoryMenu();
            };
            const onDocKeyDown = (ev) => {
                if (ev.key === 'Escape') this._closeHistoryMenu();
            };
            document.addEventListener('pointerdown', onDocPointerDown);
            document.addEventListener('keydown', onDocKeyDown);
            this._historyMenuCleanup = () => {
                document.removeEventListener('pointerdown', onDocPointerDown);
                document.removeEventListener('keydown', onDocKeyDown);
            };
        }
    }

    updateUndoRedoUI() {
        if (typeof document === 'undefined') return;
        const btnUndo = document.getElementById('btn-prog-undo');
        const btnRedo = document.getElementById('btn-prog-redo');
        const isWt = this._isWavetableContext();
        const uStack = isWt ? this.wtUndoStack : this.undoStack;
        const rStack = isWt ? this.wtRedoStack : this.redoStack;
        if (btnUndo) {
            btnUndo.disabled = uStack.length === 0;
            if (uStack.length > 0) {
                const label = this._getHistoryActionLabel(uStack[uStack.length - 1]);
                btnUndo.title = `Undo: ${label} (Ctrl+Z)`;
            } else {
                btnUndo.title = 'Undo change (Ctrl+Z)';
            }
        }
        if (btnRedo) {
            btnRedo.disabled = rStack.length === 0;
            if (rStack.length > 0) {
                const label = this._getHistoryActionLabel(rStack[rStack.length - 1]);
                btnRedo.title = `Redo: ${label} (Ctrl+Y)`;
            } else {
                btnRedo.title = 'Redo change (Ctrl+Y)';
            }
        }
    }

    /**
     * Restores a 216-byte part snapshot for undo/redo and refreshes UI/sync state.
     */
    _applyPartSnapshot(slot, rawData, source, notificationText) {
        const targetTimbre = this.app.getTimbre(slot);
        targetTimbre.rawData = new Uint8Array(rawData);
        if (this.app.midi && this.app.midi.liveSync && this.app.midi.outPort) {
            this.app.midi.sendProgram(targetTimbre, slot);
        }
        if (slot === this.app.activeSlot) {
            this.app.resetSoloMute();
            this.app.resetMatrixBypass();
        }
        this.app.refreshEditorControls();
        this.updateUndoRedoUI();
        this.app.updateSyncStatus('modified');
        if (this.app.tabSync) {
            this.app.tabSync.broadcast('PATCH_LOADED', {
                slot,
                rawData: Array.from(targetTimbre.rawData),
                source
            });
        }
        if (notificationText) {
            this.app.showNotification(notificationText, 'info');
        }
    }

    /**
     * Replaces an entire Part's state as a single atomic undoable step.
     */
    replacePartWithRawData(targetSlot, rawData, label = 'Replace Part', options = {}) {
        const {
            sendToHardware = true,
            syncStatus = 'modified',
            source = 'memory',
            clearUndo = false,
            setOriginalSnapshot = false,
            broadcast = true
        } = options;
        if (this.isComparing) {
            this.toggleCompare(false);
        }
        const targetTimbre = this.app.getTimbre(targetSlot);
        const prevRawData = new Uint8Array(targetTimbre.rawData);
        const nextRawData = new Uint8Array(rawData);

        if (clearUndo) {
            this.undoStack = [];
            this.redoStack = [];
        } else {
            this._pushUndoAction({
                type: 'part-snapshot',
                slot: targetSlot,
                prevRawData,
                newRawData: nextRawData,
                label
            });
        }

        targetTimbre.rawData = nextRawData;
        if (setOriginalSnapshot) {
            this.app._setOriginalSnapshot(targetSlot, targetTimbre);
        }
        if (sendToHardware && this.app.midi && this.app.midi.liveSync && this.app.midi.outPort) {
            this.app.midi.sendProgram(targetTimbre, targetSlot);
        }
        if (targetSlot === this.app.activeSlot) {
            this.app.resetSoloMute();
            this.app.resetMatrixBypass();
        }
        this.app.refreshEditorControls();
        this.updateUndoRedoUI();
        if (syncStatus !== null) {
            this.app.updateSyncStatus(syncStatus);
        }
        if (broadcast && this.app.tabSync) {
            this.app.tabSync.broadcast('PATCH_LOADED', {
                slot: targetSlot,
                rawData: Array.from(targetTimbre.rawData),
                source
            });
        }
    }

    toggleCompare(forceState) {
        const nextState = forceState !== undefined ? forceState : !this.isComparing;
        if (nextState === this.isComparing) return;
        if (nextState && this.app.midi && this.app.midi.liveSync) return;

        const btnCompare = typeof document !== 'undefined' ? document.getElementById('btn-prog-compare') : null;

        if (nextState) {
            const orig = this.app.activeSlot === 0 ? this.originalSnapshotA : this.originalSnapshotB;
            if (!orig) return;

            this.compareSavedProgram = this.app.activeTimbre.clone();
            this.app.activeTimbre.rawData = new Uint8Array(orig.rawData);
            this.isComparing = true;

            if (btnCompare) {
                btnCompare.textContent = 'COMPARING [ORIGINAL]';
                btnCompare.classList.add('comparing');
            }
            this.app.refreshEditorControls();
            this.app.showNotification('Auditioning original unedited patch. Click Compare or turn a knob to return.', 'info');
        } else {
            if (this.compareSavedProgram) {
                this.app.activeTimbre.rawData = new Uint8Array(this.compareSavedProgram.rawData);
                this.compareSavedProgram = null;
            }
            this.isComparing = false;
            if (btnCompare) {
                btnCompare.textContent = 'Compare: Off';
                btnCompare.classList.remove('comparing');
            }
            this.app.refreshEditorControls();
            this.app.showNotification('Restored live edited patch.', 'info');
        }
    }
}

if (typeof window !== 'undefined') {
    window.HistoryManager = HistoryManager;
}
if (typeof globalThis !== 'undefined') {
    globalThis.HistoryManager = HistoryManager;
}
