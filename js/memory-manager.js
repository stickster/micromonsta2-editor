/**
 * Memory Manager for Patch Memories (M1-M4) and Arpeggiator/Sequencer Memories (S1-S8).
 * Handles localStorage persistence, UI state updates, confirmation dialogs, and drag-and-drop wiring.
 */
class MemoryManager {
    constructor(app) {
        this.app = app;
        this.memories = [null, null, null, null];
        this._activeMemoryDrag = null;
        this.arpMemories = new Array(8).fill(null);
        this._activeArpMemoryDrag = null;
    }

    static get ARP_MEMORY_KEYS() {
        return [
            'ARP_OFF_ON', 'ARP_LATCH', 'ARP_TYPE', 'ARP_SPEED',
            'ARP_OCTAVE', 'ARP_GATE', 'ARP_PTN_LENGTH',
            'ARP_STEPSEQ_DEST', 'ARP_STEPSEQ_POLARITY',
            ...Array.from({ length: 16 }, (_, i) => `ARP_PTN_STEP${String(i + 1).padStart(2, '0')}`),
            ...Array.from({ length: 16 }, (_, i) => `ARP_PTN_STEP_MOD${String(i + 1).padStart(2, '0')}`)
        ];
    }

    // -------------------------------------------------------------------------
    // Shared Helpers
    // -------------------------------------------------------------------------

    _confirmAction(title, description, confirmLabel, confirmClass) {
        return this.app._confirmDialog({ title, description, confirmLabel, confirmClass });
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
                : `Memory M${i + 1} (Empty — drag a Part or Memory here)`;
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
            onClick: () => this.clearMemories(),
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
    // Arp/Sequencer Memories (S1-S8)
    // -------------------------------------------------------------------------

    loadArpMemories() {
        const raw = this.app._readStorage('mm2_arp_memories');
        if (!raw) return;
        try {
            const parsed = JSON.parse(raw);
            if (!Array.isArray(parsed)) return;
            for (let i = 0; i < 8; i++) {
                const entry = parsed[i];
                if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
                    const clean = {};
                    let hasValid = false;
                    for (const key of MemoryManager.ARP_MEMORY_KEYS) {
                        if (typeof entry[key] === 'number' && Number.isFinite(entry[key])) {
                            clean[key] = entry[key];
                            hasValid = true;
                        }
                    }
                    if (hasValid) {
                        this.arpMemories[i] = clean;
                    }
                }
            }
        } catch (e) { }
    }

    saveArpMemories() {
        this.app._writeStorage('mm2_arp_memories', JSON.stringify(this.arpMemories));
    }

    updateArpMemoryUI(memButtons = null, clearBtn = null) {
        if (typeof document === 'undefined' && !memButtons) return;
        for (let i = 0; i < 8; i++) {
            const btn = (memButtons && memButtons[i]) || (typeof document !== 'undefined' ? document.getElementById(`btn-arp-mem-${i}`) : null);
            if (!btn) continue;
            const mem = this.arpMemories[i];
            btn.classList.toggle('populated', !!mem);
            btn.title = mem
                ? `Arp Memory S${i + 1} (click to load, drag to copy or clear)`
                : `Arp Memory S${i + 1} (Empty — drag Arpeggiator / Sequencer title or S1-S8 here)`;
        }
        const btnClear = clearBtn || (typeof document !== 'undefined' ? document.getElementById('btn-arp-mem-clear') : null);
        if (btnClear) {
            btnClear.disabled = !this.arpMemories.some(Boolean);
        }
    }

    clearArpMemories() {
        const hadMemories = this.arpMemories.some(Boolean);
        this.arpMemories = new Array(8).fill(null);
        this.saveArpMemories();
        this.updateArpMemoryUI();
        if (hadMemories) {
            this.app.showNotification('Cleared all arp memories (S1-S8)', 'info');
        }
    }

    clearArpMemory(memIdx) {
        if (memIdx < 0 || memIdx >= 8 || !this.arpMemories[memIdx]) return false;
        this.arpMemories[memIdx] = null;
        this.saveArpMemories();
        this.updateArpMemoryUI();
        this.app.showNotification(`Cleared Arp Memory S${memIdx + 1}`, 'info');
        return true;
    }

    async confirmClearArpMemory(memIdx) {
        if (memIdx < 0 || memIdx >= 8 || !this.arpMemories[memIdx]) return false;
        const confirmed = await this._confirmAction(
            `Clear Arp Memory S${memIdx + 1}?`,
            `Erase Arp Memory S${memIdx + 1}? This cannot be undone.`,
            'Clear',
            'btn-danger'
        );
        if (!confirmed) return false;
        return this.clearArpMemory(memIdx);
    }

    async confirmStoreArpInMemory(memIdx, sourceTimbre = this.app.activeTimbre) {
        if (memIdx < 0 || memIdx >= 8 || !sourceTimbre) return false;
        if (this.arpMemories[memIdx]) {
            const confirmed = await this._confirmAction(
                `Overwrite Arp Memory S${memIdx + 1}?`,
                `Overwrite Arp Memory S${memIdx + 1} with current Arpeggiator / Sequencer settings? This cannot be undone.`,
                'Overwrite',
                'btn-warning'
            );
            if (!confirmed) return false;
        }
        return this.storeArpInMemory(memIdx, sourceTimbre);
    }

    storeArpInMemory(memIdx, sourceTimbre = this.app.activeTimbre) {
        if (memIdx < 0 || memIdx >= 8 || !sourceTimbre) return false;
        const snapshot = {};
        for (const key of MemoryManager.ARP_MEMORY_KEYS) {
            snapshot[key] = sourceTimbre.getValue(key);
        }
        this.arpMemories[memIdx] = snapshot;
        this.saveArpMemories();
        this.updateArpMemoryUI();
        this.app.showNotification(`Stored Arpeggiator / Sequencer in Arp Memory S${memIdx + 1}`, 'success');
        return true;
    }

    async confirmCopyArpMemory(srcIdx, dstIdx) {
        if (srcIdx === dstIdx || srcIdx < 0 || srcIdx >= 8 || dstIdx < 0 || dstIdx >= 8) return false;
        const srcMem = this.arpMemories[srcIdx];
        if (!srcMem) return false;
        if (this.arpMemories[dstIdx]) {
            const confirmed = await this._confirmAction(
                `Overwrite Arp Memory S${dstIdx + 1}?`,
                `Overwrite Arp Memory S${dstIdx + 1} with Arp Memory S${srcIdx + 1}? This cannot be undone.`,
                'Overwrite',
                'btn-warning'
            );
            if (!confirmed) return false;
        }
        return this.copyArpMemory(srcIdx, dstIdx);
    }

    copyArpMemory(srcIdx, dstIdx) {
        if (srcIdx === dstIdx || srcIdx < 0 || srcIdx >= 8 || dstIdx < 0 || dstIdx >= 8) return false;
        const srcMem = this.arpMemories[srcIdx];
        if (!srcMem) return false;
        this.arpMemories[dstIdx] = { ...srcMem };
        this.saveArpMemories();
        this.updateArpMemoryUI();
        this.app.showNotification(`Copied Arp Memory S${srcIdx + 1} to S${dstIdx + 1}`, 'success');
        return true;
    }

    loadArpMemoryToActivePart(memIdx) {
        if (memIdx < 0 || memIdx >= 8 || !this.arpMemories[memIdx]) {
            this.app.showNotification(`Arp memory S${memIdx + 1} is empty. Drag the Arpeggiator / Sequencer title or S1-S8 onto S${memIdx + 1} to store.`, 'info');
            return false;
        }
        const mem = this.arpMemories[memIdx];
        const partLabel = this.app.activeSlot === 0 ? 'A' : 'B';
        const onChange = this.app.createOnChange();
        this.app.beginUndoGroup(`Load Arp S${memIdx + 1} into Part ${partLabel}`);
        for (const key of MemoryManager.ARP_MEMORY_KEYS) {
            if (mem[key] === undefined) continue;
            const prevVal = this.app.activeTimbre.getValue(key);
            const nextVal = mem[key];
            if (prevVal !== nextVal) {
                onChange(key, nextVal, { isFinal: true, prevVal });
            }
        }
        this.app.endUndoGroup();
        this.app.refreshEditorControls();
        this.app.showNotification(`Loaded Arp Memory S${memIdx + 1} into Part ${partLabel}`, 'success');
        return true;
    }

    wireArpMemoryDragDrop(els = {}) {
        const memButtons = els.memButtons || Array.from({ length: 8 }, (_, i) => document.getElementById(`btn-arp-mem-${i}`)).filter(Boolean);
        const clearBtn = els.clearButton !== undefined ? els.clearButton : document.getElementById('btn-arp-mem-clear');
        const titleGroup = els.titleGroup || null;
        const cardBody = els.cardBody || null;

        const clearHover = () => {
            this.app._clearMemoryDragHover();
            [...memButtons, clearBtn, cardBody].filter(Boolean).forEach(el => {
                el.classList.remove('slot-drop-hover');
                this.app._clearDropTip(el);
            });
        };

        if (titleGroup) {
            titleGroup.setAttribute('draggable', 'true');
            titleGroup.addEventListener('dragstart', (e) => {
                const payload = { kind: 'arp_source' };
                this._activeArpMemoryDrag = payload;
                if (e.dataTransfer) {
                    e.dataTransfer.effectAllowed = 'copy';
                    e.dataTransfer.setData('text/plain', JSON.stringify(payload));
                }
                titleGroup.classList.add('is-dragging');
            });
            titleGroup.addEventListener('dragend', () => {
                this._activeArpMemoryDrag = null;
                titleGroup.classList.remove('is-dragging');
                clearHover();
            });
        }

        if (clearBtn) {
            this._wireClearDropButton(clearBtn, {
                onClick: () => this.clearArpMemories(),
                getDrag: () => this._activeArpMemoryDrag,
                setDrag: (v) => { this._activeArpMemoryDrag = v; },
                dragKind: 'arp_memory',
                count: 8,
                getSlots: () => this.arpMemories,
                clearTip: (idx) => `Drop to clear Arp Memory S${idx + 1}`,
                onClearSlot: (idx) => this.confirmClearArpMemory(idx),
                clearHover
            });
        }

        if (cardBody) {
            this.app._bindDragTarget(cardBody, {
                stopLeavePropagation: true,
                onDragOver: (e) => {
                    const active = this._activeArpMemoryDrag;
                    if (!active || active.kind !== 'arp_memory' || !this.arpMemories[active.index]) return;
                    e.preventDefault();
                    e.stopPropagation();
                    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
                    cardBody.classList.add('slot-drop-hover');
                    const partLabel = this.app.activeSlot === 0 ? 'A' : 'B';
                    this.app._setDropTip(cardBody, `Drop to load Arp Memory S${active.index + 1} into Part ${partLabel}`);
                },
                onDrop: (e) => {
                    const data = this.app._parseDragPayload(e, this._activeArpMemoryDrag);
                    if (!data || data.kind !== 'arp_memory') return;
                    e.preventDefault();
                    e.stopPropagation();
                    this._activeArpMemoryDrag = null;
                    clearHover();
                    this.loadArpMemoryToActivePart(data.index);
                }
            });
        }

        this._wireMemorySlotButtons(memButtons, {
            getIndex: (btn, idx) => {
                const attrVal = typeof btn.getAttribute === 'function' ? btn.getAttribute('data-arp-mem') : undefined;
                const rawIdx = attrVal !== null && attrVal !== undefined ? attrVal : (btn.dataset && btn.dataset.arpMem);
                return rawIdx !== undefined && rawIdx !== null ? parseInt(rawIdx, 10) : idx;
            },
            getSlots: () => this.arpMemories,
            getDrag: () => this._activeArpMemoryDrag,
            setDrag: (v) => { this._activeArpMemoryDrag = v; },
            dragKind: 'arp_memory',
            onClickSlot: (memIdx) => this.loadArpMemoryToActivePart(memIdx),
            getHoverTip: (active, memIdx) => {
                if (active.kind === 'arp_memory' && active.index !== memIdx && this.arpMemories[active.index]) {
                    return `Drop to copy Arp Memory S${active.index + 1} to S${memIdx + 1}`;
                }
                if (active.kind === 'arp_source') {
                    return `Drop to store Arpeggiator / Sequencer in Arp Memory S${memIdx + 1}`;
                }
                return null;
            },
            onDropData: async (data, memIdx) => {
                if (data.kind === 'arp_memory' && data.index !== memIdx) {
                    await this.confirmCopyArpMemory(data.index, memIdx);
                } else if (data.kind === 'arp_source') {
                    await this.confirmStoreArpInMemory(memIdx);
                }
            },
            clearHover
        });
    }
}

if (typeof window !== 'undefined') {
    window.MemoryManager = MemoryManager;
}
if (typeof globalThis !== 'undefined') {
    globalThis.MemoryManager = MemoryManager;
}
