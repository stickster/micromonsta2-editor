/**
 * Librarian UI Controller for the MicroMonsta 2 Editor.
 * Manages bank tabs, inline renaming, filtering, multi-select state,
 * program-row drag-and-drop, and the duplicate detection modal.
 */
class LibrarianUI {
    constructor(app) {
        this.app = app;
        this.activeCategoryFilter = 'all';
        this.searchQuery = '';
        this._activeLibrarianDrag = null;
        this.selectedProgIndices = new Set();
        this._lastSelectedProgIndex = null;
    }

    static computeProgDropTarget(rows, clientY, fallbackIndex, allowReplace = false) {
        if (rows.length === 0 || typeof clientY !== 'number') {
            return { row: rows[fallbackIndex] || null, index: fallbackIndex, isAfter: false, mode: 'insert' };
        }
        for (let r = 0; r < rows.length; r++) {
            const rEl = rows[r];
            const rect = typeof rEl.getBoundingClientRect === 'function' ? rEl.getBoundingClientRect() : null;
            if (!rect) continue;
            const rIdx = rEl.dataset && rEl.dataset.progIndex !== undefined ? parseInt(rEl.dataset.progIndex, 10) : r;
            if (clientY <= rect.bottom || r === rows.length - 1) {
                const edge = rect.height * 0.28;
                if (allowReplace && clientY >= rect.top + edge && clientY <= rect.bottom - edge) {
                    return { row: rEl, index: rIdx, isAfter: false, mode: 'replace' };
                }
                const mid = rect.top + rect.height / 2;
                return { row: rEl, index: rIdx, isAfter: clientY > mid, mode: 'insert' };
            }
        }
        return { row: rows[fallbackIndex] || null, index: fallbackIndex, isAfter: false, mode: 'insert' };
    }

    static resolveSingleInsertDest(srcIdx, targetIdx, isAfter, hasClientY, bankLength) {
        let dest = targetIdx;
        if (hasClientY) {
            if (isAfter && srcIdx > targetIdx) {
                dest = Math.min(bankLength - 1, targetIdx + 1);
            } else if (!isAfter && srcIdx < targetIdx) {
                dest = Math.max(0, targetIdx - 1);
            }
        }
        return dest;
    }

    _clearSelection() {
        this.selectedProgIndices.clear();
        this._lastSelectedProgIndex = null;
    }

    /**
     * Prompts to delete all currently selected patches in the active bank and records bank undo.
     */
    async deleteSelectedPrograms() {
        if (this._deletingSelection) return 0;
        const bank = this.app.librarian && this.app.librarian.activeBank;
        if (!bank || bank.length === 0 || !this.selectedProgIndices || this.selectedProgIndices.size === 0) {
            return 0;
        }
        const indices = Array.from(this.selectedProgIndices)
            .filter(i => Number.isInteger(i) && i >= 0 && i < bank.length)
            .sort((a, b) => a - b);
        if (indices.length === 0) return 0;

        this._deletingSelection = true;
        try {
            const singleProg = indices.length === 1 ? bank.getProgram(indices[0]) : null;
            const confirmed = await this.app._confirmDialog(singleProg ? {
                title: 'Delete Patch?',
                description: `Delete patch "${singleProg.name}" from ${bank.name}?`,
                confirmLabel: 'Delete',
                confirmClass: 'btn-danger'
            } : {
                title: 'Delete Selected Patches?',
                description: `Delete ${indices.length} selected patches from "${bank.name}"?`,
                confirmLabel: `Delete ${indices.length}`,
                confirmClass: 'btn-danger'
            });
            if (!confirmed) return 0;

            const prevPrograms = bank.programs.map(p => new Uint8Array(p.rawData));
            const selectedSet = new Set(indices);
            bank.programs = bank.programs.filter((_, i) => !selectedSet.has(i));
            const newPrograms = bank.programs.map(p => new Uint8Array(p.rawData));
            const undoLabel = singleProg ? `Delete "${singleProg.name}"` : `Delete ${indices.length} patches`;
            this.app._recordBankUndo(this.app.librarian.activeBankIndex, prevPrograms, newPrograms, undoLabel);
            this._clearSelection();
            this.app.librarian.saveAllBanks();
            this.renderLibrarianBank();
            this.app.showNotification(
                singleProg
                    ? `Deleted "${singleProg.name}" from "${bank.name}".`
                    : `Deleted ${indices.length} patches from "${bank.name}".`,
                'success'
            );
            return indices.length;
        } finally {
            this._deletingSelection = false;
        }
    }

    _focusAndRenameBankTab(index) {
        const bankTabs = typeof document !== 'undefined' ? document.getElementById('bank-tabs') : null;
        const newTab = bankTabs && bankTabs.children ? bankTabs.children[index] : null;
        const tabTitle = newTab ? newTab.querySelector('.bank-tab-title') : null;
        if (tabTitle) {
            this.startInlineBankRename(index, tabTitle, newTab);
        }
    }

    _commitBankReorderDrop(fromIndex, clientX, fallbackToIndex = null) {
        const toIndex = (typeof clientX === 'number' || fallbackToIndex === null)
            ? this._updateBankInsertIndicator(fromIndex, clientX)
            : fallbackToIndex;
        this._clearBankInsertMarkers();
        this._activeLibrarianDrag = null;
        if (toIndex !== fromIndex) {
            this.app.librarian.reorderBanks(fromIndex, toIndex);
            this.renderLibrarianBank();
        }
    }

    _moveBankPrograms(bank, indices, targetIdx, mode = 'insert') {
        const prevPrograms = bank.programs.map(p => new Uint8Array(p.rawData));
        let undoLabel = null;

        if (mode === 'group' || indices.length > 1) {
            if (bank.moveProgramsGroup(indices, targetIdx)) {
                undoLabel = `Move ${indices.length} patches to #${targetIdx + 1}`;
            }
            this._clearSelection();
            this.app.showNotification(`Moved ${indices.length} patches to slot #${targetIdx + 1}`, 'info');
        } else if (mode === 'swap') {
            if (bank.swapPrograms(indices[0], targetIdx)) {
                undoLabel = `Swap #${indices[0] + 1} and #${targetIdx + 1}`;
            }
            this.app.showNotification(`Swapped slot #${indices[0] + 1} and slot #${targetIdx + 1}`, 'info');
        } else if (mode === 'replace') {
            if (indices[0] !== targetIdx) {
                const srcProg = bank.getProgram(indices[0]);
                if (srcProg) {
                    bank.setProgram(targetIdx, srcProg.clone());
                    undoLabel = `Copy "${srcProg.name}" to #${targetIdx + 1}`;
                    this.app.showNotification(`Copied "${srcProg.name}" to slot #${targetIdx + 1}`, 'success');
                }
            }
        } else if (targetIdx !== indices[0] && bank.moveProgram(indices[0], targetIdx)) {
            undoLabel = `Move patch to #${targetIdx + 1}`;
        }

        if (undoLabel) {
            const newPrograms = bank.programs.map(p => new Uint8Array(p.rawData));
            this.app._recordBankUndo(this.app.librarian.activeBankIndex, prevPrograms, newPrograms, undoLabel);
        }
        this._activeLibrarianDrag = null;
        this.app.librarian.saveAllBanks();
        this.renderLibrarianBank();
    }

    buildLibrarianUI() {
        if (typeof document === 'undefined') return;
        const bankTabs = document.getElementById('bank-tabs');
        if (!bankTabs) return;

        this._wireLibrarianFilters();
        this._wireBankTabReorderAndDuplicate(bankTabs);
        this._wireLibrarianToolbarActions();
    }

    _wireLibrarianFilters() {
        const searchInput = document.getElementById('lib-search-input');
        if (searchInput) {
            searchInput.oninput = () => {
                this.searchQuery = searchInput.value.toLowerCase().trim();
                this.renderLibrarianBank();
            };
        }

        const catFilter = document.getElementById('lib-cat-filter');
        if (catFilter) {
            catFilter.innerHTML = '<option value="all">All Categories</option>';
            LOOKUPS.categories.forEach((cat, idx) => {
                const opt = document.createElement('option');
                opt.value = idx;
                opt.textContent = cat;
                catFilter.appendChild(opt);
            });
            catFilter.onchange = () => {
                this.activeCategoryFilter = catFilter.value;
                this.renderLibrarianBank();
            };
        }
    }

    _clearBankInsertMarkers() {
        const bankTabsContainer = typeof document !== 'undefined' ? document.getElementById('bank-tabs') : null;
        if (!bankTabsContainer || !bankTabsContainer.children) return;
        for (let i = 0; i < bankTabsContainer.children.length; i++) {
            const t = bankTabsContainer.children[i];
            if (t && t.classList) t.classList.remove('bank-insert-before', 'bank-insert-after');
        }
    }

    _updateBankInsertIndicator(fromIndex, clientX) {
        this._clearBankInsertMarkers();
        const bankTabsContainer = typeof document !== 'undefined' ? document.getElementById('bank-tabs') : null;
        if (!bankTabsContainer || !bankTabsContainer.children) return fromIndex;
        const tabs = Array.from(bankTabsContainer.children);
        if (tabs.length === 0) return fromIndex;
        let insertPos = tabs.length;
        if (typeof clientX === 'number') {
            insertPos = 0;
            for (let i = 0; i < tabs.length; i++) {
                const rect = typeof tabs[i].getBoundingClientRect === 'function' ? tabs[i].getBoundingClientRect() : null;
                if (!rect || (rect.left + rect.width / 2) < clientX) {
                    insertPos = i + 1;
                }
            }
        }
        const toIndex = fromIndex < insertPos ? insertPos - 1 : insertPos;
        const clampedTo = Math.max(0, Math.min(tabs.length - 1, toIndex));
        if (clampedTo !== fromIndex) {
            if (insertPos < tabs.length && tabs[insertPos].classList) {
                tabs[insertPos].classList.add('bank-insert-before');
            } else if (tabs[tabs.length - 1].classList) {
                tabs[tabs.length - 1].classList.add('bank-insert-after');
            }
        }
        return clampedTo;
    }

    _wireBankTabReorderAndDuplicate(bankTabsContainer) {
        const btnAddBank = document.getElementById('btn-add-bank');
        const bankTabsBar = typeof document.querySelector === 'function' ? document.querySelector('.bank-tabs-bar') : null;

        if (btnAddBank) {
            btnAddBank.onclick = () => {
                const defaultName = `Bank ${this.app.librarian.banks.length + 1}`;
                this.app.librarian.addBank(defaultName);
                const newIndex = this.app.librarian.banks.length - 1;
                this.app.librarian.activeBankIndex = newIndex;
                this.renderLibrarianBank();
                this._focusAndRenameBankTab(newIndex);
            };
        }

        const isInsideBankTabs = (target) => {
            if (!bankTabsContainer || !target) return false;
            if (target === bankTabsContainer) return true;
            return typeof bankTabsContainer.contains === 'function' && bankTabsContainer.contains(target);
        };

        const clearDuplicateHover = () => {
            if (btnAddBank) {
                btnAddBank.classList.remove('slot-drop-hover');
                this.app._clearDropTip(btnAddBank);
            }
        };

        bankTabsContainer.ondragover = (e) => {
            const activeDrag = this._activeLibrarianDrag;
            if (!activeDrag || activeDrag.type !== 'bank-reorder') return;
            e.preventDefault();
            if (e.stopPropagation) e.stopPropagation();
            if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
            clearDuplicateHover();
            this._updateBankInsertIndicator(activeDrag.fromIndex, e.clientX);
        };

        bankTabsContainer.ondragleave = (e) => {
            if (e.relatedTarget && typeof bankTabsContainer.contains === 'function' && bankTabsContainer.contains(e.relatedTarget)) return;
            this._clearBankInsertMarkers();
        };

        bankTabsContainer.ondrop = (e) => {
            const data = this.app._parseDragPayload(e, this._activeLibrarianDrag);
            if (!data || data.type !== 'bank-reorder') return;
            e.preventDefault();
            if (e.stopPropagation) e.stopPropagation();
            clearDuplicateHover();
            this._commitBankReorderDrop(data.fromIndex, e.clientX);
        };

        const handleDuplicateDragOver = (e) => {
            const activeDrag = this._activeLibrarianDrag;
            if (!activeDrag || activeDrag.type !== 'bank-reorder') return;
            if (e.currentTarget === bankTabsBar && isInsideBankTabs(e.target)) {
                clearDuplicateHover();
                return;
            }
            e.preventDefault();
            if (e.stopPropagation) e.stopPropagation();
            if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
            if (btnAddBank) {
                btnAddBank.classList.add('slot-drop-hover');
                const srcBank = this.app.librarian.banks[activeDrag.fromIndex];
                if (srcBank) {
                    this.app._setDropTip(btnAddBank, `Drop to duplicate "${srcBank.name}"`);
                }
            }
        };

        const handleDuplicateDragLeave = (targetEl, e) => {
            if (e.relatedTarget && typeof targetEl.contains === 'function' && targetEl.contains(e.relatedTarget)) return;
            clearDuplicateHover();
        };

        const handleDuplicateDrop = (e) => {
            if (e.currentTarget === bankTabsBar && isInsideBankTabs(e.target)) return;
            e.preventDefault();
            if (e.stopPropagation) e.stopPropagation();
            clearDuplicateHover();
            const data = this.app._parseDragPayload(e, this._activeLibrarianDrag);
            if (!data || data.type !== 'bank-reorder') return;
            const newBank = this.app.librarian.duplicateBank(data.fromIndex);
            this._activeLibrarianDrag = null;
            if (newBank) {
                const newIndex = this.app.librarian.banks.length - 1;
                this.app.librarian.activeBankIndex = newIndex;
                this._clearSelection();
                this.renderLibrarianBank();
                this.app.showNotification(`Duplicated bank as "${newBank.name}"`, 'success');
                this._focusAndRenameBankTab(newIndex);
            }
        };

        for (const el of [btnAddBank, bankTabsBar]) {
            if (!el) continue;
            el.ondragover = handleDuplicateDragOver;
            el.ondragleave = (e) => handleDuplicateDragLeave(el, e);
            el.ondrop = handleDuplicateDrop;
        }
    }

    async condenseActiveBank({ confirm = true } = {}) {
        const bank = this.app.librarian.activeBank;
        if (!bank) return null;
        if (confirm) {
            const confirmed = await this.app._confirmDialog({
                title: 'Condense Bank?',
                description: `Condense "${bank.name}"? This will remove duplicate patches and consolidate all slots into a clean sequential bank.`,
                confirmLabel: 'Condense',
                confirmClass: 'btn-warning'
            });
            if (!confirmed) return null;
        }
        const res = this.app.librarian.condenseBank(this.app.librarian.activeBankIndex);
        this.renderLibrarianBank();
        this.app.showNotification(`Bank condensed! Removed ${res.removedDuplicates} duplicate(s). Total: ${res.finalCount} patches.`, 'success');
        return res;
    }

    removeDuplicatePatchesFromActiveBank() {
        const activeBank = this.app.librarian.activeBank;
        if (!activeBank) return 0;
        const removed = activeBank.removeDuplicates(true);
        this.app.librarian.saveAllBanks();
        this.renderLibrarianBank();
        this.app.showNotification(`Removed ${removed} duplicate patches!`, 'success');
        return removed;
    }

    _wireLibrarianToolbarActions() {
        const btnExportBank = document.getElementById('btn-export-bank');
        if (btnExportBank) {
            btnExportBank.onclick = async () => {
                if (!this.app.librarian.exportBankFile(this.app.librarian.activeBankIndex)) {
                    await this.app._alertDialog({
                        title: 'Empty Bank',
                        description: 'Current bank is empty.'
                    });
                }
            };
        }

        const btnImportBank = document.getElementById('btn-import-bank');
        const bankFileInput = document.getElementById('bank-file-picker');
        if (btnImportBank && bankFileInput) {
            btnImportBank.onclick = () => bankFileInput.click();
            bankFileInput.onchange = () => this.app._readSysExFile(bankFileInput, async (msgs) => {
                const count = msgs.length;
                let upgradedCount = 0;
                for (const item of msgs) {
                    const prog = new MM2Program(item.bytes);
                    if (item.bank !== undefined && item.program !== undefined) {
                        prog.setHardwareAddress(item.bank, item.program);
                    }
                    this.app.librarian.activeBank.addProgram(prog);
                    if (item.version === 2 || item.subVersion === 'v3.0') {
                        upgradedCount++;
                    }
                }
                await this.app.librarian.saveAllBanks();
                this.renderLibrarianBank();
                const suffix = upgradedCount > 0
                    ? ` (upgraded ${upgradedCount} legacy ${upgradedCount === 1 ? 'patch' : 'patches'} to v3.1)`
                    : '';
                this.app.showNotification(`Imported ${count} patches into "${this.app.librarian.activeBank.name}"${suffix}`, 'success');
            });
        }

        const btnHwRead = document.getElementById('btn-hw-read');
        if (btnHwRead) {
            btnHwRead.onclick = () => this.openEepromTransferDialog('read');
        }

        const btnHwWrite = document.getElementById('btn-hw-write');
        if (btnHwWrite) {
            btnHwWrite.onclick = () => this.openEepromTransferDialog('write');
        }

        const btnDetectDups = document.getElementById('btn-detect-duplicates');
        if (btnDetectDups) {
            btnDetectDups.onclick = () => this.showDuplicateModal();
        }

        const btnCondense = document.getElementById('btn-condense-bank');
        if (btnCondense) {
            btnCondense.onclick = () => this.condenseActiveBank({ confirm: true });
        }

        const btnDeleteAll = document.getElementById('btn-delete-all-patches');
        if (btnDeleteAll) {
            btnDeleteAll.onclick = async () => {
                const bank = this.app.librarian.activeBank;
                if (!bank) return;
                if (bank.length === 0) {
                    this.app.showNotification(`"${bank.name}" is already empty.`, 'info');
                    return;
                }
                const confirmed = await this.app._confirmDialog({
                    title: 'Delete All Patches?',
                    description: `Delete all ${bank.length} patches in "${bank.name}"? This cannot be undone.`,
                    confirmLabel: 'Delete All',
                    confirmClass: 'btn-danger'
                });
                if (confirmed) {
                    const removed = this.app.librarian.clearBank(this.app.librarian.activeBankIndex);
                    this.renderLibrarianBank();
                    this.app.showNotification(`Deleted ${removed} patches from "${bank.name}".`, 'success');
                }
            };
        }
    }

    startInlineBankRename(index, tabTitle, tab) {
        if (!tabTitle || tabTitle.querySelector('input')) return;
        const bank = this.app.librarian.banks[index];
        if (!bank) return;

        const originalName = bank.name;
        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'bank-tab-title-input';
        input.value = originalName;

        if (tab) tab.setAttribute('draggable', 'false');
        tabTitle.textContent = '';
        tabTitle.appendChild(input);
        if (input.focus) input.focus();
        if (input.select) input.select();

        let finished = false;
        const finish = (save) => {
            if (finished) return;
            finished = true;

            if (tab) tab.setAttribute('draggable', 'true');
            if (input.parentNode === tabTitle && tabTitle.removeChild) {
                tabTitle.removeChild(input);
            } else if (tabTitle.children) {
                tabTitle.children = tabTitle.children.filter(c => c !== input);
            }

            if (!save) {
                tabTitle.textContent = originalName;
                return;
            }

            const trimmed = input.value.trim();
            if (!trimmed) {
                tabTitle.textContent = originalName;
                this.app.showNotification('Bank name cannot be empty.', 'warning');
                return;
            }
            if (trimmed === originalName) {
                tabTitle.textContent = originalName;
                return;
            }

            const ok = this.app.librarian.renameBank(index, trimmed);
            if (ok) {
                this.renderLibrarianBank();
                this.app.showNotification(`Renamed bank to "${trimmed}".`, 'success');
            } else {
                tabTitle.textContent = originalName;
            }
        };

        input.onclick = (e) => e.stopPropagation();
        input.ondblclick = (e) => e.stopPropagation();
        input.onkeydown = (e) => {
            if (e.stopPropagation) e.stopPropagation();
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

    async deleteBank(index = this.app.librarian.activeBankIndex) {
        const bank = this.app.librarian.banks[index];
        if (!bank) return false;
        if (this.app.librarian.banks.length <= 1) {
            this.app.showNotification('Cannot delete the only bank. At least one bank is required.', 'warning');
            return false;
        }
        const patchNote = bank.length > 0 ? ` and all of its ${bank.length} patch(es)` : '';
        const confirmed = await this.app._promptDeleteBank(bank.name, patchNote);
        if (!confirmed) return false;

        const bankName = bank.name;
        const ok = this.app.librarian.removeBank(index);
        if (ok) {
            this.renderLibrarianBank();
            this.app.showNotification(`Deleted bank "${bankName}".`, 'success');
        }
        return ok;
    }

    renderLibrarianBank() {
        if (typeof document === 'undefined') return;
        const bankTabs = document.getElementById('bank-tabs');
        const progList = document.getElementById('librarian-prog-list');
        if (!bankTabs || !progList) return;

        this._renderBankTabs(bankTabs);

        const activeBank = this.app.librarian.activeBank;
        if (!activeBank) return;

        const dupInfo = this._updateDuplicateBadge(activeBank);
        const visiblePrograms = this._filterVisiblePrograms(activeBank);

        progList.innerHTML = '';
        if (visiblePrograms.length === 0) {
            progList.innerHTML = `
                <div class="empty-state">
                    <p>No presets found in this bank.</p>
                    <p class="text-subtle">Import a .syx file or trigger a dump from your MicroMonsta 2 hardware menu.</p>
                </div>
            `;
            return;
        }

        if (this.selectedProgIndices && this.selectedProgIndices.size > 0) {
            for (const idx of [...this.selectedProgIndices]) {
                if (idx < 0 || idx >= activeBank.length) {
                    this.selectedProgIndices.delete(idx);
                }
            }
        }

        const dragCtx = this._createLibrarianDragController(activeBank, progList);
        const rowCtx = { activeBank, progList, dupInfo, visiblePrograms, dragCtx };
        visiblePrograms.forEach(({ program, originalIndex }) => {
            progList.appendChild(this._createProgramRow(program, originalIndex, rowCtx));
        });
    }

    _renderBankTabs(bankTabs) {
        bankTabs.innerHTML = '';
        this.app.librarian.banks.forEach((bank, idx) => {
            const tab = document.createElement('div');
            tab.className = `bank-tab ${idx === this.app.librarian.activeBankIndex ? 'active' : ''}`;
            tab.setAttribute('draggable', 'true');
            tab.innerHTML = `
                <span class="bank-tab-drag" title="Drag to reorder banks">⋮⋮</span>
                <span class="bank-tab-title">${escapeHtml(bank.name)}</span>
                <span class="bank-tab-count">(${bank.length})</span>
                ${this.app.librarian.banks.length > 1 ? `<button class="bank-tab-close" data-index="${idx}" title="Delete bank ${escapeHtml(bank.name)}">✕</button>` : ''}
            `;

            tab.onclick = () => {
                if (this.app.librarian.activeBankIndex === idx) return;
                this.app.librarian.activeBankIndex = idx;
                this._clearSelection();
                this.renderLibrarianBank();
            };

            const tabTitle = tab.querySelector('.bank-tab-title');
            if (tabTitle) {
                tabTitle.title = 'Double-click to rename';
                tabTitle.ondblclick = (e) => {
                    e.stopPropagation();
                    this.startInlineBankRename(idx, tabTitle, tab);
                };
            }

            const closeBtn = tab.querySelector('.bank-tab-close');
            if (closeBtn) {
                closeBtn.onclick = (e) => {
                    e.stopPropagation();
                    this.deleteBank(idx);
                };
            }

            tab.ondragstart = (e) => {
                const payload = { type: 'bank-reorder', fromIndex: idx };
                this._activeLibrarianDrag = payload;
                if (e.dataTransfer) {
                    e.dataTransfer.effectAllowed = 'copyMove';
                    e.dataTransfer.setData('text/plain', JSON.stringify(payload));
                }
                tab.classList.add('dragging');
            };
            tab.ondragend = () => {
                this._activeLibrarianDrag = null;
                tab.classList.remove('dragging');
                this.app._clearMemoryDragHover();
            };
            tab.ondragover = (e) => {
                e.preventDefault();
                if (e.stopPropagation) e.stopPropagation();
                const btnAdd = document.getElementById('btn-add-bank');
                if (btnAdd) {
                    btnAdd.classList.remove('slot-drop-hover');
                    this.app._clearDropTip(btnAdd);
                }
                const activeDrag = this._activeLibrarianDrag;
                if (activeDrag && activeDrag.type === 'bank-reorder') {
                    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
                    this._updateBankInsertIndicator(activeDrag.fromIndex, e.clientX);
                    return;
                }
                if (activeDrag && activeDrag.type === 'prog-move' && activeDrag.bankIndex !== idx) {
                    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
                    tab.classList.add('slot-drop-hover');
                    const count = activeDrag.progIndices ? activeDrag.progIndices.length : 1;
                    const srcBank = this.app.librarian.banks[activeDrag.bankIndex];
                    const firstIdx = activeDrag.progIndices ? activeDrag.progIndices[0] : activeDrag.progIndex;
                    const firstProg = srcBank ? srcBank.getProgram(firstIdx) : null;
                    const label = count > 1 ? `${count} patches` : (firstProg ? `"${firstProg.name}"` : 'patch');
                    this.app._setDropTip(tab, `Drop to move ${label} to "${bank.name}"`);
                }
            };
            tab.ondragleave = (e) => {
                if (e.relatedTarget && typeof tab.contains === 'function' && tab.contains(e.relatedTarget)) return;
                tab.classList.remove('slot-drop-hover');
                this.app._clearDropTip(tab);
            };
            tab.ondrop = (e) => {
                e.preventDefault();
                if (e.stopPropagation) e.stopPropagation();
                tab.classList.remove('slot-drop-hover');
                this.app._clearDropTip(tab);
                this._clearBankInsertMarkers();
                const data = this.app._parseDragPayload(e, this._activeLibrarianDrag);
                if (!data) return;
                if (data.type === 'bank-reorder') {
                    this._commitBankReorderDrop(data.fromIndex, e.clientX, idx);
                } else if (data.type === 'prog-move' && data.bankIndex !== idx) {
                    const indices = Array.isArray(data.progIndices) && data.progIndices.length > 0
                        ? data.progIndices
                        : [data.progIndex];
                    const movedCount = this.app.librarian.moveProgramsToBank(data.bankIndex, indices, idx);
                    this._activeLibrarianDrag = null;
                    if (movedCount > 0) {
                        this._clearSelection();
                        this.renderLibrarianBank();
                        this.app.showNotification(`Moved ${movedCount} ${movedCount === 1 ? 'patch' : 'patches'} to "${bank.name}"`, 'success');
                    }
                }
            };

            bankTabs.appendChild(tab);
        });
    }

    _updateDuplicateBadge(bank) {
        const dupInfo = bank.detectDuplicates(true);
        const dupBadge = document.getElementById('bank-duplicates-badge');
        if (dupBadge) {
            if (dupInfo.duplicatesFound > 0) {
                dupBadge.textContent = `${dupInfo.duplicatesFound} Duplicates Found`;
                dupBadge.className = 'badge badge-warning';
                dupBadge.style.display = 'inline-block';
            } else {
                dupBadge.style.display = 'none';
            }
        }
        return dupInfo;
    }

    _filterVisiblePrograms(bank) {
        const visiblePrograms = [];
        for (let i = 0; i < bank.programs.length; i++) {
            const p = bank.programs[i];
            const matchesCat = this.activeCategoryFilter === 'all' || p.category === parseInt(this.activeCategoryFilter, 10);
            const matchesSearch = !this.searchQuery || p.name.toLowerCase().includes(this.searchQuery);
            if (matchesCat && matchesSearch) {
                visiblePrograms.push({ program: p, originalIndex: i });
            }
        }
        return visiblePrograms;
    }

    _createLibrarianDragController(activeBank, progList) {
        const clearProgInsertMarkers = () => {
            const rows = progList.children || [];
            for (let r = 0; r < rows.length; r++) {
                if (rows[r] && rows[r].classList) {
                    rows[r].classList.remove('prog-insert-before', 'prog-insert-after', 'slot-drop-hover');
                }
                this.app._clearDropTip(rows[r]);
            }
        };

        const applyProgDragOver = (e, fallbackRow, fallbackIndex, fallbackName) => {
            const activeLib = this._activeLibrarianDrag;
            if (!activeLib || activeLib.type !== 'prog-move' || activeLib.bankIndex !== this.app.librarian.activeBankIndex) {
                return false;
            }
            if (e.stopPropagation) e.stopPropagation();

            const count = activeLib.progIndices ? activeLib.progIndices.length : 1;
            if (count === 1 && (e.altKey || e.shiftKey) && fallbackRow) {
                if (fallbackIndex === activeLib.progIndex) {
                    clearProgInsertMarkers();
                    if (e.dataTransfer) e.dataTransfer.dropEffect = 'none';
                    return true;
                }
                e.preventDefault();
                if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
                clearProgInsertMarkers();
                fallbackRow.classList.add('slot-drop-hover');
                const slotLabel = `#${(fallbackIndex + 1).toString().padStart(2, '0')}`;
                this.app._setDropTip(fallbackRow, `Drop to swap with ${slotLabel} "${fallbackName}"`);
                return true;
            }

            const rows = progList.children ? Array.from(progList.children) : [];
            const target = LibrarianUI.computeProgDropTarget(rows, e.clientY, fallbackIndex, count === 1);
            const targetRow = target.row || fallbackRow;
            const targetIdx = target.index !== undefined ? target.index : fallbackIndex;

            if (count === 1) {
                const isSameReplace = target.mode === 'replace' && targetIdx === activeLib.progIndex;
                const isSameInsert = target.mode !== 'replace' &&
                    LibrarianUI.resolveSingleInsertDest(activeLib.progIndex, targetIdx, target.isAfter, typeof e.clientY === 'number', activeBank.length) === activeLib.progIndex;
                if (isSameReplace || isSameInsert) {
                    clearProgInsertMarkers();
                    if (e.dataTransfer) e.dataTransfer.dropEffect = 'none';
                    return true;
                }
            }

            e.preventDefault();
            if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
            for (let r = 0; r < rows.length; r++) {
                if (rows[r] !== targetRow && rows[r].classList) {
                    rows[r].classList.remove('prog-insert-before', 'prog-insert-after', 'slot-drop-hover');
                    this.app._clearDropTip(rows[r]);
                }
            }
            if (targetRow && targetRow.classList) {
                const slotLabel = `#${(targetIdx + 1).toString().padStart(2, '0')}`;
                if (target.mode === 'replace') {
                    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
                    targetRow.classList.remove('prog-insert-before', 'prog-insert-after');
                    targetRow.classList.add('slot-drop-hover');
                    const targetProg = activeBank.getProgram(targetIdx);
                    const targetName = targetProg ? targetProg.name : fallbackName;
                    this.app._setDropTip(targetRow, `Drop to copy patch onto ${slotLabel} "${targetName}"`);
                } else {
                    targetRow.classList.toggle('prog-insert-before', !target.isAfter);
                    targetRow.classList.toggle('prog-insert-after', target.isAfter);
                    targetRow.classList.add('slot-drop-hover');
                    this.app._setDropTip(targetRow, count > 1 ? `Drop to move ${count} patches to ${slotLabel}` : `Drop to move patch to ${slotLabel}`);
                }
            }
            return true;
        };

        const applyProgDrop = (e, fallbackIndex) => {
            const data = this.app._parseDragPayload(e, this._activeLibrarianDrag);
            if (!data || data.type !== 'prog-move') return false;

            e.preventDefault();
            if (e.stopPropagation) e.stopPropagation();
            clearProgInsertMarkers();

            const indices = Array.isArray(data.progIndices) && data.progIndices.length > 0
                ? data.progIndices
                : [data.progIndex];
            const rows = progList.children ? Array.from(progList.children) : [];
            const target = LibrarianUI.computeProgDropTarget(rows, e.clientY, fallbackIndex, indices.length === 1);
            const targetIndex = target.index !== undefined ? target.index : fallbackIndex;

            if (indices.length > 1) {
                this._moveBankPrograms(activeBank, indices, targetIndex, 'group');
            } else if (e.altKey || e.shiftKey) {
                this._moveBankPrograms(activeBank, indices, targetIndex, 'swap');
            } else if (target.mode === 'replace' && indices[0] !== targetIndex) {
                this._moveBankPrograms(activeBank, indices, targetIndex, 'replace');
            } else {
                const destIndex = LibrarianUI.resolveSingleInsertDest(indices[0], targetIndex, target.isAfter, typeof e.clientY === 'number', activeBank.length);
                this._moveBankPrograms(activeBank, indices, destIndex, 'insert');
            }
            return true;
        };

        progList.ondragover = (e) => applyProgDragOver(e, null, 0, '');
        progList.ondragleave = (e) => {
            if (e.relatedTarget && typeof progList.contains === 'function' && progList.contains(e.relatedTarget)) return;
            clearProgInsertMarkers();
        };
        progList.ondrop = (e) => applyProgDrop(e, activeBank.length - 1);

        return { applyProgDragOver, applyProgDrop };
    }

    _syncSelectionUI(progList) {
        const rows = progList.children || [];
        for (let r = 0; r < rows.length; r++) {
            const rEl = rows[r];
            const rIdx = rEl.dataset && rEl.dataset.progIndex !== undefined ? parseInt(rEl.dataset.progIndex, 10) : NaN;
            if (Number.isNaN(rIdx)) continue;
            const sel = this.selectedProgIndices.has(rIdx);
            if (rEl.classList) rEl.classList.toggle('selected', sel);
            const rCb = rEl.querySelector ? rEl.querySelector('.prog-select-cb') : null;
            if (rCb) {
                if (rCb.classList && typeof rCb.classList.toggle === 'function') {
                    rCb.classList.toggle('active', sel);
                }
                if (typeof rCb.setAttribute === 'function') {
                    rCb.setAttribute('aria-pressed', sel ? 'true' : 'false');
                }
                rCb.checked = sel;
            }
        }
    }

    _applyRowSelection(originalIndex, mode, shiftKey, visiblePrograms, progList) {
        if (shiftKey && this._lastSelectedProgIndex !== null) {
            const startPos = visiblePrograms.findIndex(v => v.originalIndex === this._lastSelectedProgIndex);
            const endPos = visiblePrograms.findIndex(v => v.originalIndex === originalIndex);
            if (startPos !== -1 && endPos !== -1) {
                const lo = Math.min(startPos, endPos);
                const hi = Math.max(startPos, endPos);
                if (mode === 'single') this.selectedProgIndices.clear();
                for (let p = lo; p <= hi; p++) {
                    this.selectedProgIndices.add(visiblePrograms[p].originalIndex);
                }
            }
        } else if (mode === 'toggle') {
            if (this.selectedProgIndices.has(originalIndex)) {
                this.selectedProgIndices.delete(originalIndex);
            } else {
                this.selectedProgIndices.add(originalIndex);
            }
        } else {
            const wasOnly = this.selectedProgIndices.size === 1 && this.selectedProgIndices.has(originalIndex);
            this.selectedProgIndices.clear();
            if (!wasOnly) this.selectedProgIndices.add(originalIndex);
        }
        this._lastSelectedProgIndex = originalIndex;
        this._syncSelectionUI(progList);
    }

    _updateProgramRowCategory(program, newCat) {
        program.category = newCat;
        this.app.librarian.saveAllBanks();

        [0, 1].forEach((slot) => {
            const timbre = this.app.getTimbre(slot);
            if (timbre && (timbre.name === program.name || timbre.computeSoundFingerprint() === program.computeSoundFingerprint())) {
                timbre.category = newCat;
                if (this.app.activeSlot === slot) {
                    const edCat = document.getElementById('prog-category-select');
                    if (edCat) edCat.value = newCat;
                }
            }
        });

        const catLabel = LOOKUPS.categories[newCat] || 'Misc';
        this.app.showNotification(`Updated category for "${program.name}" to ${catLabel}`, 'success');
    }

    _loadProgramIntoPart(program, slot) {
        if (slot === 1 && this.app.synthTimbralMode === 'monotimbral') {
            this.app.showNotification('MM2 is in Monotimbral Mode. Switch to Bitimbral or Combi mode on MM2 hardware to load Part B.', 'info');
            return;
        }
        const partLabel = slot === 1 ? 'B' : 'A';
        this.app.replacePartWithRawData(slot, program.rawData, `Load "${program.name}" into Part ${partLabel}`, {
            sendToHardware: false,
            syncStatus: null,
            source: 'librarian',
            clearUndo: true,
            setOriginalSnapshot: true
        });
        this.app.selectPart(slot);
        this.app.switchView('editor');
        this.app.showNotification(`Loaded "${program.name}" into Part ${partLabel}!`, 'info');
    }

    updateTimbralModeUI() {
        if (typeof document === 'undefined') return;
        const progList = document.getElementById('librarian-prog-list');
        if (!progList || typeof progList.querySelectorAll !== 'function') return;
        const isMono = this.app.synthTimbralMode === 'monotimbral';
        progList.querySelectorAll('[data-action="load-b"]').forEach((btn) => {
            btn.disabled = isMono;
            if (typeof btn.setAttribute === 'function') {
                if (isMono) {
                    btn.setAttribute('aria-disabled', 'true');
                    btn.setAttribute('disabled', '');
                } else if (typeof btn.removeAttribute === 'function') {
                    btn.removeAttribute('aria-disabled');
                    btn.removeAttribute('disabled');
                }
            }
            btn.title = isMono ? 'Part B is unavailable in Monotimbral Mode' : 'Load into Part B';
        });
    }

    _createProgramRow(program, originalIndex, { activeBank, progList, dupInfo, visiblePrograms, dragCtx }) {
        const row = document.createElement('div');
        const isDup = dupInfo.duplicateIndices.has(originalIndex);
        const isSelected = this.selectedProgIndices && this.selectedProgIndices.has(originalIndex);
        const isMono = this.app.synthTimbralMode === 'monotimbral';
        row.className = `prog-row${isDup ? ' is-duplicate' : ''}${isSelected ? ' selected' : ''}`;
        row.setAttribute('draggable', 'true');
        if (row.dataset) row.dataset.progIndex = String(originalIndex);

        const catOptions = LOOKUPS.categories.map((cat, cIdx) =>
            `<option value="${cIdx}" ${cIdx === program.category ? 'selected' : ''}>${cat}</option>`
        ).join('');

        row.innerHTML = `
            <div class="prog-drag-handle" title="Drag to reorder, swap, or move to another bank">⋮⋮</div>
            <button type="button" class="prog-select-cb${isSelected ? ' active' : ''}" aria-pressed="${isSelected ? 'true' : 'false'}" title="Select patch for multi-drag" aria-label="Select ${escapeHtml(program.name)}">
                <svg class="prog-select-check" viewBox="0 0 12 12" width="10" height="10" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="2.2 6.2 4.8 8.8 9.8 3.2"></polyline></svg>
            </button>
            <div class="prog-slot-num">#${(originalIndex + 1).toString().padStart(2, '0')}</div>
            <div class="prog-name">${escapeHtml(program.name)}</div>
            <select class="prog-cat-badge prog-cat-select" data-prog-index="${originalIndex}" title="Edit category">
                ${catOptions}
            </select>
            ${isDup ? '<div class="prog-dup-badge" title="Identical sound parameters detected">Duplicate</div>' : ''}
            <div class="prog-actions">
                <button class="btn btn-sm btn-action" data-action="load-a" title="Load into Part A">Part A</button>
                <button class="btn btn-sm btn-action" data-action="load-b"${isMono ? ' disabled aria-disabled="true"' : ''} title="${isMono ? 'Part B is unavailable in Monotimbral Mode' : 'Load into Part B'}">Part B</button>
                <button class="btn btn-sm btn-action" data-action="export" title="Export .syx">Export</button>
                <button class="btn btn-sm btn-danger" data-action="delete" title="Delete">✕</button>
            </div>
        `;

        const selectCb = row.querySelector('.prog-select-cb');
        if (selectCb) {
            selectCb.onclick = (e) => {
                if (e && e.stopPropagation) e.stopPropagation();
                this._applyRowSelection(originalIndex, 'toggle', !!(e && e.shiftKey), visiblePrograms, progList);
            };
            selectCb.onmousedown = (e) => {
                if (e && e.stopPropagation) e.stopPropagation();
            };
        }

        row.onclick = (e) => {
            if (e && e.target && typeof e.target.closest === 'function' && e.target.closest('button, select, input, .prog-drag-handle')) {
                return;
            }
            if (e && (e.metaKey || e.ctrlKey)) {
                this._applyRowSelection(originalIndex, 'toggle', false, visiblePrograms, progList);
            } else {
                this._applyRowSelection(originalIndex, 'single', !!(e && e.shiftKey), visiblePrograms, progList);
            }
        };

        const catSelect = row.querySelector('.prog-cat-select');
        if (catSelect) {
            catSelect.onclick = (e) => e.stopPropagation();
            catSelect.onmousedown = (e) => e.stopPropagation();
            catSelect.onchange = (e) => {
                e.stopPropagation();
                this._updateProgramRowCategory(program, parseInt(e.target.value, 10));
            };
        }

        row.querySelector('[data-action="load-a"]').onclick = () => this._loadProgramIntoPart(program, 0);
        const loadBBtn = row.querySelector('[data-action="load-b"]');
        if (loadBBtn) {
            loadBBtn.disabled = isMono;
            loadBBtn.onclick = () => this._loadProgramIntoPart(program, 1);
        }

        row.querySelector('[data-action="export"]').onclick = () => {
            this.app.librarian.exportProgramFile(program);
        };

        row.querySelector('[data-action="delete"]').onclick = async () => {
            const confirmed = await this.app._confirmDialog({
                title: 'Delete Patch?',
                description: `Delete patch "${program.name}" from ${activeBank.name}?`,
                confirmLabel: 'Delete',
                confirmClass: 'btn-danger'
            });
            if (confirmed) {
                activeBank.removeProgram(originalIndex);
                this.app.librarian.saveAllBanks();
                this.renderLibrarianBank();
            }
        };

        row.ondragstart = (e) => {
            const useGroup = this.selectedProgIndices && this.selectedProgIndices.has(originalIndex) && this.selectedProgIndices.size > 0;
            const dragIndices = useGroup
                ? Array.from(this.selectedProgIndices).filter(i => i >= 0 && i < activeBank.length).sort((a, b) => a - b)
                : [originalIndex];
            const payload = {
                type: 'prog-move',
                bankIndex: this.app.librarian.activeBankIndex,
                progIndex: originalIndex,
                progIndices: dragIndices
            };
            this._activeLibrarianDrag = payload;
            if (e.dataTransfer) {
                e.dataTransfer.effectAllowed = 'copyMove';
                e.dataTransfer.setData('text/plain', JSON.stringify(payload));
            }
            row.classList.add('dragging');
        };
        row.ondragend = () => {
            this._activeLibrarianDrag = null;
            row.classList.remove('dragging');
            this.app._clearMemoryDragHover();
        };
        row.ondragover = (e) => {
            const active = this.app._activeMemoryDrag;
            if (active && active.kind === 'memory' && this.app.memories[active.index]) {
                e.preventDefault();
                e.stopPropagation();
                if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
                const appMain = document.querySelector('.app-main');
                if (appMain) {
                    appMain.classList.remove('slot-drop-hover');
                    this.app._clearDropTip(appMain);
                }
                row.classList.add('slot-drop-hover');
                const slotLabel = `#${(originalIndex + 1).toString().padStart(2, '0')}`;
                this.app._setDropTip(row, `Drop to replace ${slotLabel} "${program.name}" with Memory M${active.index + 1}`);
                return;
            }
            if (dragCtx.applyProgDragOver(e, row, originalIndex, program.name)) {
                return;
            }
            e.preventDefault();
        };
        row.ondragleave = (e) => {
            if (e.relatedTarget && typeof row.contains === 'function' && row.contains(e.relatedTarget)) return;
            if (!this._activeLibrarianDrag || this._activeLibrarianDrag.type !== 'prog-move') {
                row.classList.remove('slot-drop-hover', 'prog-insert-before', 'prog-insert-after');
                this.app._clearDropTip(row);
            }
        };
        row.ondrop = async (e) => {
            row.classList.remove('slot-drop-hover', 'prog-insert-before', 'prog-insert-after');
            this.app._clearDropTip(row);
            const memData = this.app._parseDragPayload(e);
            if (memData && memData.kind === 'memory' && this.app.memories[memData.index]) {
                e.preventDefault();
                e.stopPropagation();
                this.app._activeMemoryDrag = null;
                this.app._clearMemoryDragHover();
                const mem = this.app.memories[memData.index];
                const slotLabel = `#${(originalIndex + 1).toString().padStart(2, '0')}`;
                const confirmed = await this.app._confirmDialog({
                    title: 'Replace Bank Patch?',
                    description: `Replace ${slotLabel} "${program.name}" in "${activeBank.name}" with Memory M${memData.index + 1} ("${mem.name}")?`,
                    confirmLabel: 'Replace',
                    confirmClass: 'btn-warning'
                });
                if (confirmed) {
                    activeBank.setProgram(originalIndex, new MM2Program(new Uint8Array(mem.rawData)));
                    await this.app.librarian.saveAllBanks();
                    this.renderLibrarianBank();
                    this.app.showNotification(`Replaced ${slotLabel} ("${program.name}") with Memory M${memData.index + 1} ("${mem.name}")`, 'success');
                }
                return;
            }
            dragCtx.applyProgDrop(e, originalIndex);
        };

        return row;
    }

    showDuplicateModal() {
        if (typeof document === 'undefined') return;
        const activeBank = this.app.librarian.activeBank;
        const dupInfo = activeBank.detectDuplicates(true);

        const modal = document.getElementById('duplicate-modal');
        const body = document.getElementById('duplicate-modal-body');
        if (!modal || !body) return;

        body.innerHTML = '';

        if (dupInfo.duplicatesFound === 0) {
            body.innerHTML = `
                <div class="empty-state">
                    <p class="text-success">✓ Clean bank! No duplicate patches detected in "${escapeHtml(activeBank.name)}".</p>
                </div>
            `;
        } else {
            const summary = document.createElement('div');
            summary.className = 'dup-summary-box';
            summary.innerHTML = `
                <strong>${dupInfo.duplicatesFound} duplicate patch(es) found</strong> across ${dupInfo.groups.length} matching signature group(s).
                <div class="dup-modal-actions">
                    <button class="btn btn-warning" id="btn-modal-remove-dups">Remove All Redundant Copies</button>
                    <button class="btn btn-primary" id="btn-modal-condense-bank">Remove & Condense Bank</button>
                </div>
            `;
            body.appendChild(summary);

            dupInfo.groups.forEach((group, gIdx) => {
                const groupCard = document.createElement('div');
                groupCard.className = 'dup-group-card';
                groupCard.innerHTML = `<div class="dup-group-title">Duplicate Group ${gIdx + 1} (${group.entries.length} copies)</div>`;

                const list = document.createElement('div');
                list.className = 'dup-group-list';
                group.entries.forEach(({ index, program }, idx) => {
                    const item = document.createElement('div');
                    item.className = 'dup-group-item';
                    item.innerHTML = `
                        <span>Slot #${(index + 1).toString().padStart(2, '0')}: <strong>${escapeHtml(program.name)}</strong> (${escapeHtml(LOOKUPS.categories[program.category])})</span>
                        <span class="badge ${idx === 0 ? 'badge-info' : 'badge-warning'}">${idx === 0 ? 'Original' : 'Duplicate'}</span>
                    `;
                    list.appendChild(item);
                });
                groupCard.appendChild(list);
                body.appendChild(groupCard);
            });

            body.querySelector('#btn-modal-remove-dups').onclick = () => {
                this.removeDuplicatePatchesFromActiveBank();
                modal.classList.remove('open');
            };

            body.querySelector('#btn-modal-condense-bank').onclick = () => {
                this.condenseActiveBank({ confirm: false });
                modal.classList.remove('open');
            };
        }

        modal.classList.add('open');
    }

    openEepromTransferDialog(mode = 'read') {
        if (typeof document === 'undefined') return;
        const dlg = document.getElementById('eeprom-transfer-dialog');
        if (!dlg) return;
        if (!this.app.midi || !this.app.midi.inPort || !this.app.midi.outPort) {
            this.app.showNotification('Connect MicroMonsta 2 MIDI Input and Output first.', 'warning');
            return;
        }
        if (this.app.isUnsupportedFirmware) {
            this.app._promptUnsupportedFirmware();
            return;
        }

        const transferMode = mode === 'write' ? 'write' : 'read';
        const activeBank = this.app.librarian.activeBank;
        if (transferMode === 'write' && (!activeBank || activeBank.length === 0)) {
            this.app.showNotification('Current bank is empty.', 'info');
            return;
        }

        const titleEl = document.getElementById('eeprom-dialog-title');
        const descEl = document.getElementById('eeprom-dialog-desc');
        const targetEl = document.getElementById('eeprom-target-type');
        const startLabelEl = document.getElementById('eeprom-start-label');
        const slotEl = document.getElementById('eeprom-start-slot');
        const countLabelEl = document.getElementById('eeprom-count-label');
        const countEl = document.getElementById('eeprom-count');
        const previewEl = document.getElementById('eeprom-range-preview');
        const execBtn = document.getElementById('eeprom-execute-btn');
        const cancelBtn = document.getElementById('eeprom-cancel-btn');

        const selectedCount = this.selectedProgIndices.size;
        if (titleEl) {
            titleEl.textContent = transferMode === 'write' ? 'Write to Synth' : 'Read to Bank';
            if (titleEl.classList) titleEl.classList.toggle('is-fetch', transferMode === 'read');
        }
        if (descEl) {
            descEl.textContent = transferMode === 'write'
                ? 'Writes patches one slot at a time and briefly pauses synth audio.'
                : 'Reads hardware slots one at a time into the active bank and briefly pauses synth audio.';
        }
        if (execBtn) {
            execBtn.textContent = transferMode === 'write' ? 'Write to Synth' : 'Read to Bank';
            execBtn.className = transferMode === 'write' ? 'btn btn-push' : 'btn btn-fetch';
        }

        if (countEl) {
            if (transferMode === 'write') {
                const maxWrite = Math.max(1, activeBank.length);
                countEl.disabled = selectedCount > 0;
                countEl.max = String(maxWrite);
                countEl.value = String(selectedCount > 0 ? selectedCount : maxWrite);
            } else {
                countEl.disabled = false;
                countEl.value = '10';
            }
        }

        const updatePreview = () => {
            if (!previewEl || !targetEl) return;
            const targetType = targetEl.value === 'combis' ? 'combis' : 'programs';
            const isCombi = targetType === 'combis';

            if (startLabelEl) {
                startLabelEl.textContent = isCombi ? 'Start Combi (00–99)' : 'Start Program (000–299)';
            }
            if (slotEl) {
                slotEl.min = '0';
                slotEl.max = isCombi ? '99' : '299';
            }
            if (countLabelEl) {
                if (transferMode === 'write') {
                    countLabelEl.textContent = selectedCount > 0 ? 'Selected Patches' : 'Count (Patches)';
                } else {
                    countLabelEl.textContent = isCombi ? 'Count (Combis)' : 'Count (Programs)';
                }
            }
            if (countEl && transferMode === 'read') {
                countEl.max = isCombi ? '100' : '500';
            }

            const startVal = parseInt(slotEl ? slotEl.value : '0', 10) || 0;
            const rawCount = transferMode === 'write' && selectedCount > 0
                ? selectedCount
                : Math.max(1, parseInt(countEl ? countEl.value : '1', 10) || 1);
            const boundedCount = transferMode === 'write' && activeBank
                ? Math.min(rawCount, Math.max(1, activeBank.length))
                : rawCount;

            const info = MidiManager.describeEepromRange({
                targetType,
                start: startVal,
                count: boundedCount,
                mode: transferMode
            });

            let msg;
            if (transferMode === 'read') {
                msg = isCombi
                    ? `Range: ${info.label} (${info.patchCount} patches: Part A and Part B)`
                    : `Range: ${info.label} (${info.effectiveCount} ${info.effectiveCount === 1 ? 'program' : 'programs'})`;
            } else {
                msg = `Target: ${info.label} (${info.effectiveCount} ${info.effectiveCount === 1 ? 'patch' : 'patches'})`;
            }
            if (info.touchesCombiAliases) {
                const combiSpan = info.combiFirst === info.combiLast
                    ? `C${String(info.combiFirst).padStart(2, '0')}`
                    : `C${String(info.combiFirst).padStart(2, '0')} to C${String(info.combiLast).padStart(2, '0')}`;
                msg += transferMode === 'write'
                    ? ` — Warning: overlaps COMBI ${combiSpan} and overwrites COMBI backing patches.`
                    : ` — Note: overlaps COMBI ${combiSpan}.`;
            }
            if (info.truncated) {
                const unit = isCombi && transferMode === 'read' ? 'combis' : 'patches';
                msg += ` Truncated to hardware limit (${info.effectiveCount} of ${info.requestedCount} ${unit}).`;
            }
            previewEl.textContent = msg;
            if (previewEl.classList) {
                previewEl.classList.toggle('eeprom-alias-warning', !!(info.touchesCombiAliases || info.truncated));
            }
        };

        if (targetEl) targetEl.onchange = updatePreview;
        if (slotEl) slotEl.oninput = updatePreview;
        if (countEl) countEl.oninput = updatePreview;
        updatePreview();

        if (cancelBtn) cancelBtn.onclick = () => dlg.close('cancel');
        if (execBtn) {
            execBtn.disabled = false;
            execBtn.onclick = async () => {
                await this._runEepromDialogTransfer({ dlg, transferMode, targetEl, slotEl, countEl, previewEl, execBtn });
            };
        }

        if (typeof dlg.showModal === 'function') {
            dlg.showModal();
        }
    }

    async _runEepromDialogTransfer({ dlg, transferMode, targetEl, slotEl, countEl, previewEl, execBtn }) {
        const targetType = targetEl && targetEl.value === 'combis' ? 'combis' : 'programs';
        const rawStart = parseInt(slotEl ? slotEl.value : '0', 10) || 0;
        const count = Math.max(1, parseInt(countEl ? countEl.value : '1', 10) || 1);
        const bank = this.app.librarian.activeBank;

        execBtn.disabled = true;
        try {
            if (transferMode === 'read') {
                let items = [];
                let failedAt = null;
                let truncated = 0;
                let combisRead = 0;

                if (targetType === 'combis') {
                    const startCombi = clamp(rawStart, 0, 99);
                    const res = await this.app.midi.readEepromCombiRange({
                        startCombi,
                        count,
                        onProgress: (done, total) => {
                            if (previewEl) previewEl.textContent = `Reading COMBI ${done} of ${total}...`;
                        }
                    });
                    ({ items, combisRead, truncated, failedAt } = res);
                } else {
                    const startProgram = clamp(rawStart, 0, 299);
                    const res = await this.app.midi.readEepromProgramRange({
                        startProgram,
                        count,
                        onProgress: (done, total) => {
                            if (previewEl) previewEl.textContent = `Reading program ${done} of ${total}...`;
                        }
                    });
                    ({ items, truncated, failedAt } = res);
                }

                for (const item of items) {
                    const prog = new MM2Program(item.rawBytes);
                    prog.setHardwareAddress(item.bank, item.program);
                    bank.addProgram(prog);
                }
                if (items.length > 0) {
                    await this.app.librarian.saveAllBanks();
                    this.renderLibrarianBank();
                }

                if (failedAt) {
                    const prefix = targetType === 'combis'
                        ? `Read ${combisRead} combis (${items.length} patches)`
                        : `Read ${items.length} patches`;
                    this.app.showNotification(`${prefix}; stopped at ${failedAt.label}.`, 'warning');
                } else if (targetType === 'combis') {
                    const suffix = truncated > 0 ? ' (truncated at C99)' : '';
                    this.app.showNotification(`Imported ${items.length} patches from ${combisRead} ${combisRead === 1 ? 'combi' : 'combis'} into "${bank.name}"${suffix}.`, 'success');
                } else {
                    const suffix = truncated > 0 ? ' (truncated at hardware limit)' : '';
                    this.app.showNotification(`Imported ${items.length} ${items.length === 1 ? 'patch' : 'patches'} into "${bank.name}"${suffix}.`, 'success');
                }
            } else {
                const selected = this.selectedProgIndices.size > 0
                    ? Array.from(this.selectedProgIndices).sort((a, b) => a - b).map(idx => bank.getProgram(idx)).filter(Boolean)
                    : bank.programs.slice(0, count);
                const rangeOpts = targetType === 'combis'
                    ? { startSlot: 300 + clamp(rawStart, 0, 99) * 2 }
                    : { startProgram: clamp(rawStart, 0, 299) };
                const { written, truncated, failedAt } = await this.app.midi.writeEepromProgramRange(selected, {
                    ...rangeOpts,
                    onProgress: (done, total) => {
                        if (previewEl) previewEl.textContent = `Writing patch ${done} of ${total}...`;
                    }
                });
                if (failedAt) {
                    this.app.showNotification(
                        `Wrote ${written} patches; stopped at ${failedAt.label} (${(failedAt.status && failedAt.status.name) || 'ERROR'}).`,
                        'warning'
                    );
                } else {
                    const suffix = truncated > 0 ? ` (${truncated} past hardware limit omitted)` : '';
                    this.app.showNotification(`Wrote ${written} ${written === 1 ? 'patch' : 'patches'} to synth${suffix}.`, 'success');
                }
            }
            if (typeof dlg.close === 'function') dlg.close('done');
        } finally {
            execBtn.disabled = false;
        }
    }
}

if (typeof window !== 'undefined') {
    window.LibrarianUI = LibrarianUI;
}
if (typeof globalThis !== 'undefined') {
    globalThis.LibrarianUI = LibrarianUI;
}
