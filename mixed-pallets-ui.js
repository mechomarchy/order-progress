// ==========================================================================
// MIXED PALLETS ENGINE + PURE READ-ONLY SNAPSHOT RENDERER
// ==========================================================================

import {
  TARGET_LEFT_ROWS,
  formatOnHandValue,
  normalizeMpItem,
  parseNullableCount,
  parseOnHandInput,
  parsePalletNumber,
  uid,
} from './data.js?v=1';
import {
  createCheckSvg,
  createDragSvg,
  createPencilSvg,
} from './order-board-ui.js?v=1';

const FIELD_ORDER = ['name', 'ordered', 'onHand', 'pallet'];

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeAttr(str) {
  return escapeHtml(str).replace(/'/g, '&#39;');
}

export function isOnHandMet(item) {
  return item.ordered !== null && item.ordered > 0 && item.onHand !== null && item.onHand >= item.ordered;
}

export function getPalletBucket(pallet) {
  if (!pallet || pallet < 1) return 0;
  return ((pallet - 1) % 7) + 1;
}

export function matchesMpFilter(item, filter) {
  if (!filter || filter === 'all') return true;
  if (filter === 'open') {
    return item.ordered !== null && item.ordered > 0 && !item.completed;
  }
  // If filtering by WED/PFG inside snapshot split viewer, Mixed Pallets stays visible unless 'open'
  return true;
}

// ==========================================================================
// INTERACTIVE MIXED PALLETS CONTROLLER
// ==========================================================================

export function createMixedPalletsController(ctx) {
  let activeFilter = 'all'; // 'all' | 'open'
  let isDragging = false;

  const leftCardEl = document.getElementById('mpLeftCard');
  const rightCardEl = document.getElementById('mpRightCard');
  const shipDateInput = document.getElementById('mpShipDateInput');
  const orderNumInput = document.getElementById('mpOrderNumInput');
  const clearOrderBtn = document.getElementById('mpClearOrderBtn');
  const filterPillsEl = document.getElementById('mpFilterPills');

  const getState = () => ctx.getMpState();
  const isUnlocked = () => ctx.isEditUnlocked();
  const popoverEl = ctx.popoverEl;

  function getAllItemsFlat() {
    const state = getState();
    return [
      ...(state.columns.left || []).map((item) => ({ col: 'left', item })),
      ...(state.columns.right || []).map((item) => ({ col: 'right', item })),
    ];
  }

  function getItem(colKey, itemId) {
    return (getState().columns[colKey] || []).find((i) => i.id === itemId) || null;
  }

  function isRowBlank(item) {
    return (
      !item.name.trim() &&
      item.ordered === null &&
      item.onHand === null &&
      !item.onHandPartial &&
      !item.completed &&
      item.pallet === null
    );
  }

  function applyAutoCompletion(item, prevMet) {
    const nowMet = isOnHandMet(item);
    if (nowMet) {
      item.completed = true;
    } else if (prevMet && !nowMet) {
      item.completed = false;
    }
  }

  function focusCell(itemId, field, selectAll = true) {
    const sel = `#mixedPane input[data-item-id="${CSS.escape(itemId)}"][data-field="${field}"]`;
    const el = document.querySelector(sel);
    if (!el) return false;
    el.focus();
    if (selectAll && el.value) el.select();
    return true;
  }

  function syncRowVisuals(rowEl, item) {
    rowEl.classList.toggle('is-dimmed', !matchesMpFilter(item, activeFilter));

    const nameWrap = rowEl.querySelector('.mp-product-name-wrap');
    if (nameWrap) {
      nameWrap.classList.toggle('state-complete', item.completed);
      nameWrap.classList.toggle(
        'state-ordered',
        !item.completed && item.ordered !== null && item.ordered > 0
      );
      nameWrap.classList.toggle(
        'is-unassigned',
        !item.completed && (item.ordered === null || item.ordered === 0)
      );
    }

    const orderedInput = rowEl.querySelector('input[data-field="ordered"]');
    if (orderedInput) {
      orderedInput.classList.toggle('is-empty', item.ordered === null);
    }

    const onHandInput = rowEl.querySelector('input[data-field="onHand"]');
    if (onHandInput) {
      onHandInput.classList.toggle('is-empty', item.onHand === null && !item.onHandPartial);
      onHandInput.classList.toggle('is-met', isOnHandMet(item));
    }

    const checkBtn = rowEl.querySelector('.mp-check-btn');
    if (checkBtn) {
      checkBtn.classList.toggle('is-checked', item.completed);
      checkBtn.classList.toggle('is-unchecked', !item.completed);
      checkBtn.setAttribute('aria-pressed', String(item.completed));
      checkBtn.title = item.completed ? 'Complete (click to uncheck)' : 'Mark complete';
    }

    const palletInput = rowEl.querySelector('input[data-field="pallet"]');
    if (palletInput) {
      palletInput.classList.toggle('is-empty', item.pallet === null);
      for (let i = 1; i <= 7; i++) palletInput.classList.remove(`plt-${i}`);
      const bucket = getPalletBucket(item.pallet);
      if (bucket) palletInput.classList.add(`plt-${bucket}`);
    }
  }

  // ---------- Zig-Zag & Column-Cycling Keyboard Navigation ----------
  function handleColumnAdvance(colKey, itemId, field, direction, keyType) {
    const state = getState();
    const flat = getAllItemsFlat();
    const flatIdx = flat.findIndex((entry) => entry.item.id === itemId);
    if (flatIdx === -1) return;

    const currentItem = flat[flatIdx].item;

    if (field === 'name' && direction === 1 && keyType === 'enter' && flatIdx === flat.length - 1) {
      if (isRowBlank(currentItem) && flat.length > 1) {
        const firstId = flat[0].item.id;
        state.columns[colKey] = state.columns[colKey].filter((i) => i.id !== itemId);
        ctx.persistMpSilent();
        render();
        focusCell(firstId, 'ordered', true);
        return;
      }

      if (currentItem.name.trim()) {
        const nextCol =
          colKey === 'left' &&
          state.columns.left.length >= TARGET_LEFT_ROWS &&
          state.columns.right.length === 0
            ? 'right'
            : colKey;
        const newItem = normalizeMpItem({ id: uid('mp'), name: '' });
        ctx.pushUndoSnapshot('mp');
        state.columns[nextCol].push(newItem);
        ctx.persistMpSilent();
        render();
        focusCell(newItem.id, 'name', false);
        return;
      }
    }

    // Zig-zag Ordered <-> On Hand on Enter / Tab
    if ((keyType === 'enter' || keyType === 'tab') && (field === 'ordered' || field === 'onHand')) {
      if (direction === 1) {
        if (field === 'ordered') {
          focusCell(currentItem.id, 'onHand', true);
          return;
        }
        if (flatIdx + 1 < flat.length) {
          focusCell(flat[flatIdx + 1].item.id, 'ordered', true);
        } else {
          focusCell(flat[0].item.id, 'pallet', true);
        }
        return;
      } else {
        if (field === 'onHand') {
          focusCell(currentItem.id, 'ordered', true);
          return;
        }
        if (flatIdx - 1 >= 0) {
          focusCell(flat[flatIdx - 1].item.id, 'onHand', true);
        } else {
          focusCell(flat[flat.length - 1].item.id, 'name', true);
        }
        return;
      }
    }

    const nextFlatIdx = flatIdx + direction;
    if (nextFlatIdx >= 0 && nextFlatIdx < flat.length) {
      focusCell(flat[nextFlatIdx].item.id, field, true);
      return;
    }

    if (keyType === 'tab' || keyType === 'enter') {
      const fieldIdx = FIELD_ORDER.indexOf(field);
      const nextFieldIdx = fieldIdx + direction;
      if (nextFieldIdx >= 0 && nextFieldIdx < FIELD_ORDER.length) {
        const targetEntry = direction === 1 ? flat[0] : flat[flat.length - 1];
        if (targetEntry) focusCell(targetEntry.item.id, FIELD_ORDER[nextFieldIdx], true);
        return;
      }
      if (keyType === 'enter' && direction === 1) {
        document.activeElement?.blur();
      }
    }
  }

  function renderHeader() {
    const state = getState();
    const unlocked = isUnlocked();

    for (const inp of [shipDateInput, orderNumInput]) {
      if (inp) {
        inp.readOnly = !unlocked;
        inp.tabIndex = unlocked ? 0 : -1;
      }
    }

    if (document.activeElement !== shipDateInput) shipDateInput.value = state.shipDate || '';
    if (document.activeElement !== orderNumInput) orderNumInput.value = state.orderNumber || '';

    for (const pill of filterPillsEl.querySelectorAll('[data-mp-filter]')) {
      pill.classList.toggle('active', pill.dataset.mpFilter === activeFilter);
    }
  }

  function bindCellInputLifecycle(inputEl, colKey, itemId, field, rowEl) {
    let snapshotBeforeFocus = null;
    let valueBeforeFocus = null;

    const getFieldSignature = (item) => {
      if (!item) return null;
      if (field === 'onHand') return formatOnHandValue(item.onHand, item.onHandPartial);
      return item[field];
    };

    const commitUndoIfChanged = () => {
      const target = getItem(colKey, itemId);
      const currentSig = getFieldSignature(target);
      if (target && snapshotBeforeFocus && currentSig !== valueBeforeFocus) {
        ctx.pushUndoSnapshot('mp', snapshotBeforeFocus);
        snapshotBeforeFocus = null;
        valueBeforeFocus = currentSig;
      }
    };

    inputEl.addEventListener('focus', () => {
      if (!isUnlocked()) return;
      snapshotBeforeFocus = JSON.parse(JSON.stringify(getState()));
      valueBeforeFocus = getFieldSignature(getItem(colKey, itemId));
      if (field !== 'name' && inputEl.value) {
        queueMicrotask(() => inputEl.select());
      }
    });

    inputEl.addEventListener('input', () => {
      if (!isUnlocked()) return;
      const target = getItem(colKey, itemId);
      if (!target) return;

      if (field === 'name') {
        ctx.beforeFirstDailyChange();
        target.name = inputEl.value;
      } else if (field === 'ordered') {
        const cleaned = inputEl.value.replace(/[^0-9]/g, '');
        if (inputEl.value !== cleaned) inputEl.value = cleaned;
        const nextVal = parseNullableCount(cleaned);
        if (nextVal !== target.ordered) ctx.beforeFirstDailyChange();
        const prevMet = isOnHandMet(target);
        target.ordered = nextVal;
        applyAutoCompletion(target, prevMet);
      } else if (field === 'onHand') {
        const raw = inputEl.value;
        const hasDot = raw.includes('.');
        const digits = raw.replace(/[^0-9]/g, '');
        const cleaned = digits + (hasDot ? '.' : '');
        if (inputEl.value !== cleaned) inputEl.value = cleaned;
        const parsed = parseOnHandInput(cleaned);
        if (parsed.onHand !== target.onHand || parsed.onHandPartial !== target.onHandPartial) {
          ctx.beforeFirstDailyChange();
        }
        const prevMet = isOnHandMet(target);
        target.onHand = parsed.onHand;
        target.onHandPartial = parsed.onHandPartial;
        applyAutoCompletion(target, prevMet);
      } else if (field === 'pallet') {
        const cleaned = inputEl.value.replace(/[^0-9]/g, '').replace(/^0+/, '').slice(0, 2);
        if (inputEl.value !== cleaned) inputEl.value = cleaned;
        const nextPallet = parsePalletNumber(cleaned);
        if (nextPallet !== target.pallet) ctx.beforeFirstDailyChange();
        target.pallet = nextPallet;
      }

      syncRowVisuals(rowEl, target);
      ctx.persistMpSilent();
    });

    inputEl.addEventListener('blur', () => {
      if (!isUnlocked()) return;
      const target = getItem(colKey, itemId);
      if (target && field === 'name') {
        const trimmed = inputEl.value.trim();
        if (target.name !== trimmed) {
          target.name = trimmed;
          inputEl.value = trimmed;
          ctx.persistMpSilent();
        }
      } else if (target && field === 'onHand') {
        const formatted = formatOnHandValue(target.onHand, target.onHandPartial);
        if (inputEl.value !== formatted) inputEl.value = formatted;
      }
      commitUndoIfChanged();
      snapshotBeforeFocus = null;
    });

    inputEl.addEventListener('keydown', (e) => {
      if (!isUnlocked()) return;

      if (e.key === 'Enter') {
        e.preventDefault();
        commitUndoIfChanged();
        handleColumnAdvance(colKey, itemId, field, e.shiftKey ? -1 : 1, 'enter');
      } else if (e.key === 'Tab') {
        e.preventDefault();
        commitUndoIfChanged();
        handleColumnAdvance(colKey, itemId, field, e.shiftKey ? -1 : 1, 'tab');
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        commitUndoIfChanged();
        handleColumnAdvance(colKey, itemId, field, 1, 'arrow');
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        commitUndoIfChanged();
        handleColumnAdvance(colKey, itemId, field, -1, 'arrow');
      } else if (e.key === 'Escape') {
        e.preventDefault();
        const target = getItem(colKey, itemId);
        const flat = getAllItemsFlat();
        if (field === 'name' && target && isRowBlank(target) && flat.length > 1) {
          const s = getState();
          s.columns[colKey] = s.columns[colKey].filter((i) => i.id !== itemId);
          ctx.persistMpSilent();
          render();
          return;
        }
        inputEl.blur();
      } else if (e.key === 'Backspace' && field === 'name' && inputEl.value === '') {
        const flat = getAllItemsFlat();
        const target = getItem(colKey, itemId);
        if (target && isRowBlank(target) && flat.length > 1) {
          e.preventDefault();
          const flatIdx = flat.findIndex((entry) => entry.item.id === itemId);
          const prevEntry = flat[Math.max(0, flatIdx - 1)];
          ctx.pushUndoSnapshot('mp');
          const s = getState();
          s.columns[colKey] = s.columns[colKey].filter((i) => i.id !== itemId);
          ctx.persistMpSilent();
          render();
          if (prevEntry && prevEntry.item.id !== itemId) {
            focusCell(prevEntry.item.id, 'name', false);
          }
        }
      }
    });
  }

  function renderItemRow(colKey, item, index) {
    const unlocked = isUnlocked();
    const row = document.createElement('div');
    row.className = 'mp-item-row';
    row.dataset.column = colKey;
    row.dataset.itemId = item.id;
    row.dataset.index = String(index);

    const handle = document.createElement('button');
    handle.type = 'button';
    handle.className = 'drag-handle';
    handle.tabIndex = -1;
    handle.title = 'Drag to reorder or move between columns (or Alt+Arrows)';
    handle.setAttribute('aria-label', `Reorder ${item.name || 'item'}`);
    handle.appendChild(createDragSvg());
    handle.addEventListener('pointerdown', (e) => startItemPointerDrag(e, colKey, item.id, row));
    handle.addEventListener('keydown', (e) => {
      if (!isUnlocked() || !e.altKey) return;
      const list = getState().columns[colKey];
      if (e.key === 'ArrowUp' && index > 0) {
        e.preventDefault();
        nudgeItem(colKey, index, -1);
      } else if (e.key === 'ArrowDown' && index < list.length - 1) {
        e.preventDefault();
        nudgeItem(colKey, index, 1);
      } else if (e.key === 'ArrowLeft' && colKey === 'right') {
        e.preventDefault();
        moveItemToColumn(colKey, item.id, 'left');
      } else if (e.key === 'ArrowRight' && colKey === 'left') {
        e.preventDefault();
        moveItemToColumn(colKey, item.id, 'right');
      }
    });
    row.appendChild(handle);

    const nameWrap = document.createElement('div');
    nameWrap.className = 'mp-product-name-wrap';

    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.className = 'cell-name-input';
    nameInput.dataset.itemId = item.id;
    nameInput.dataset.field = 'name';
    nameInput.value = item.name;
    nameInput.placeholder = 'Product name…';
    nameInput.autocomplete = 'off';
    nameInput.spellcheck = false;
    nameInput.enterKeyHint = 'next';
    nameInput.readOnly = !unlocked;
    nameInput.tabIndex = unlocked ? 0 : -1;
    nameInput.setAttribute('aria-label', `Product name ${index + 1}`);
    bindCellInputLifecycle(nameInput, colKey, item.id, 'name', row);
    nameWrap.appendChild(nameInput);
    row.appendChild(nameWrap);

    const orderedInput = document.createElement('input');
    orderedInput.type = 'text';
    orderedInput.inputMode = 'numeric';
    orderedInput.className = 'cell-num-input is-ordered';
    orderedInput.dataset.itemId = item.id;
    orderedInput.dataset.field = 'ordered';
    orderedInput.value = item.ordered === null ? '' : String(item.ordered);
    orderedInput.placeholder = '—';
    orderedInput.autocomplete = 'off';
    orderedInput.enterKeyHint = 'next';
    orderedInput.readOnly = !unlocked;
    orderedInput.tabIndex = unlocked ? 0 : -1;
    orderedInput.setAttribute('aria-label', `${item.name || 'Item'} ordered count`);
    bindCellInputLifecycle(orderedInput, colKey, item.id, 'ordered', row);
    row.appendChild(orderedInput);

    const onHandInput = document.createElement('input');
    onHandInput.type = 'text';
    onHandInput.inputMode = 'decimal';
    onHandInput.className = 'cell-num-input is-onhand';
    onHandInput.dataset.itemId = item.id;
    onHandInput.dataset.field = 'onHand';
    onHandInput.value = formatOnHandValue(item.onHand, item.onHandPartial);
    onHandInput.placeholder = '—';
    onHandInput.autocomplete = 'off';
    onHandInput.enterKeyHint = 'next';
    onHandInput.readOnly = !unlocked;
    onHandInput.tabIndex = unlocked ? 0 : -1;
    onHandInput.title = 'Full cases on hand (add "." for a partial case)';
    onHandInput.setAttribute('aria-label', `${item.name || 'Item'} on hand count`);
    bindCellInputLifecycle(onHandInput, colKey, item.id, 'onHand', row);
    row.appendChild(onHandInput);

    const checkCell = document.createElement('div');
    checkCell.className = 'mp-check-cell';
    const checkBtn = document.createElement('button');
    checkBtn.type = 'button';
    checkBtn.className = 'mp-check-btn';
    checkBtn.tabIndex = -1;
    checkBtn.setAttribute('aria-label', `Toggle complete for ${item.name || 'item'}`);
    checkBtn.appendChild(createCheckSvg());
    checkBtn.addEventListener('click', () => {
      if (!isUnlocked()) return;
      ctx.pushUndoSnapshot('mp');
      const target = getItem(colKey, item.id);
      if (!target) return;
      target.completed = !target.completed;
      syncRowVisuals(row, target);
      ctx.persistMpSilent();
    });
    checkCell.appendChild(checkBtn);
    row.appendChild(checkCell);

    const palletInput = document.createElement('input');
    palletInput.type = 'text';
    palletInput.inputMode = 'numeric';
    palletInput.maxLength = 2;
    palletInput.className = 'cell-pallet-input';
    palletInput.dataset.itemId = item.id;
    palletInput.dataset.field = 'pallet';
    palletInput.value = item.pallet === null ? '' : String(item.pallet);
    palletInput.placeholder = '—';
    palletInput.autocomplete = 'off';
    palletInput.enterKeyHint = 'next';
    palletInput.readOnly = !unlocked;
    palletInput.tabIndex = unlocked ? 0 : -1;
    palletInput.setAttribute('aria-label', `${item.name || 'Item'} pallet number`);
    bindCellInputLifecycle(palletInput, colKey, item.id, 'pallet', row);
    row.appendChild(palletInput);

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'row-edit-btn';
    editBtn.tabIndex = -1;
    editBtn.title = 'Edit item, pick pallet, or delete';
    editBtn.setAttribute('aria-label', `Edit ${item.name || 'item'}`);
    editBtn.appendChild(createPencilSvg());
    editBtn.addEventListener('click', () => {
      if (!isUnlocked()) return;
      openItemEditPopover(colKey, item.id, editBtn);
    });
    row.appendChild(editBtn);

    syncRowVisuals(row, item);
    return row;
  }

  function renderColumnCard(colKey, cardEl) {
    cardEl.innerHTML = '';

    const labels = document.createElement('div');
    labels.className = 'mp-column-labels';
    labels.innerHTML = `
      <span class="col-lbl-drag" aria-hidden="true"></span>
      <span class="col-lbl-product">Product</span>
      <span class="col-lbl-center">Ordered</span>
      <span class="col-lbl-center">On Hand</span>
      <span class="col-lbl-center">Done</span>
      <span class="col-lbl-center">Pallet</span>
      <span class="col-lbl-edit" aria-hidden="true"></span>
    `;
    cardEl.appendChild(labels);

    const listEl = document.createElement('div');
    listEl.className = 'item-list';
    listEl.dataset.column = colKey;

    const items = getState().columns[colKey] || [];
    if (items.length === 0) {
      const hint = document.createElement('div');
      hint.className = 'empty-col-hint';
      hint.textContent =
        colKey === 'right'
          ? `Items ${TARGET_LEFT_ROWS + 1}+ continue here automatically, or click + Add item`
          : 'Click + Add item to start your list';
      listEl.appendChild(hint);
    } else {
      for (let idx = 0; idx < items.length; idx++) {
        listEl.appendChild(renderItemRow(colKey, items[idx], idx));
      }
    }
    cardEl.appendChild(listEl);

    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'mp-add-item-btn';
    addBtn.innerHTML = '<span>+</span><span>Add item</span>';
    addBtn.addEventListener('click', () => {
      if (!isUnlocked()) return;
      const newItem = normalizeMpItem({ id: uid('mp'), name: '' });
      ctx.mutateMp(() => {
        getState().columns[colKey].push(newItem);
      });
      focusCell(newItem.id, 'name', false);
    });
    cardEl.appendChild(addBtn);
  }

  function render() {
    renderHeader();
    renderColumnCard('left', leftCardEl);
    renderColumnCard('right', rightCardEl);
  }

  // ---------- Popovers ----------
  function openItemEditPopover(colKey, itemId, anchorEl) {
    const item = getItem(colKey, itemId);
    if (!item) return;

    const draft = { ...item, column: colKey };

    const renderEditBody = () => {
      const palletButtons = [1, 2, 3, 4, 5, 6, 7]
        .map(
          (num) =>
            `<button type="button" class="pallet-pick-btn plt-${num} ${draft.pallet === num ? 'is-selected' : ''}" data-pick-pallet="${num}">${num}</button>`
        )
        .join('');

      popoverEl.innerHTML = `
        <div class="pop-header">
          <div>
            <h3 class="pop-title">${escapeHtml(draft.name || 'Edit Item')}</h3>
            <div class="pop-subtitle">Mixed Pallets · ${draft.column === 'left' ? 'Left Column' : 'Right Column'}</div>
          </div>
          <button type="button" class="pop-close" data-close aria-label="Close">&times;</button>
        </div>

        <div class="pop-section">
          <label class="pop-label" for="popMpItemName">Product Name</label>
          <input id="popMpItemName" type="text" class="pop-input" value="${escapeAttr(draft.name)}" placeholder="Product name" autocomplete="off" />
        </div>

        <div class="pop-section" style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
          <div>
            <label class="pop-label" for="popMpOrdered">Ordered</label>
            <input id="popMpOrdered" type="text" inputmode="numeric" class="pop-input center ink-green" value="${draft.ordered === null ? '' : draft.ordered}" placeholder="—" autocomplete="off" />
          </div>
          <div>
            <label class="pop-label" for="popMpOnHand">On Hand ("." = partial)</label>
            <input id="popMpOnHand" type="text" inputmode="decimal" class="pop-input center ink-onhand" value="${escapeAttr(formatOnHandValue(draft.onHand, draft.onHandPartial))}" placeholder="e.g. 8 or 8." autocomplete="off" />
          </div>
        </div>

        <div class="pop-section">
          <span class="pop-label">Mixed Pallet #</span>
          <div class="pallet-picker-row">
            ${palletButtons}
            <button type="button" class="pallet-pick-btn ${draft.pallet === null ? 'is-selected' : ''}" data-pick-pallet="" title="Unassign pallet">—</button>
          </div>
        </div>

        <div class="pop-section">
          <span class="pop-label">Column</span>
          <div class="segment-group two-col">
            <button type="button" class="seg-btn ${draft.column === 'left' ? 'active' : ''}" data-item-col="left">
              <span>Left Column</span>
              <small>← Left</small>
            </button>
            <button type="button" class="seg-btn ${draft.column === 'right' ? 'active' : ''}" data-item-col="right">
              <span>Right Column</span>
              <small>Right →</small>
            </button>
          </div>
        </div>

        <div class="pop-section">
          <button type="button" class="chip-toggle ${draft.completed ? 'active-check' : ''}" data-toggle-done style="width:100%;">
            ${draft.completed ? '✓ Marked Complete' : 'Mark Complete'}
          </button>
        </div>

        <div class="pop-footer">
          <button type="button" class="btn-danger-ghost" data-delete-item>Delete item</button>
          <button type="button" class="btn-primary" data-save-item>Save</button>
        </div>
      `;

      popoverEl.querySelector('[data-close]').addEventListener('click', ctx.closePopover);

      const nameInput = popoverEl.querySelector('#popMpItemName');
      const orderedInput = popoverEl.querySelector('#popMpOrdered');
      const onHandInput = popoverEl.querySelector('#popMpOnHand');

      const syncDraftInputs = () => {
        draft.name = nameInput.value;
        draft.ordered = parseNullableCount(orderedInput.value);
        const parsedOnHand = parseOnHandInput(onHandInput.value);
        draft.onHand = parsedOnHand.onHand;
        draft.onHandPartial = parsedOnHand.onHandPartial;
      };

      for (const pBtn of popoverEl.querySelectorAll('[data-pick-pallet]')) {
        pBtn.addEventListener('click', () => {
          syncDraftInputs();
          draft.pallet = parsePalletNumber(pBtn.dataset.pickPallet);
          renderEditBody();
        });
      }

      for (const colBtn of popoverEl.querySelectorAll('[data-item-col]')) {
        colBtn.addEventListener('click', () => {
          syncDraftInputs();
          draft.column = colBtn.dataset.itemCol === 'right' ? 'right' : 'left';
          renderEditBody();
        });
      }

      popoverEl.querySelector('[data-toggle-done]').addEventListener('click', () => {
        syncDraftInputs();
        draft.completed = !draft.completed;
        renderEditBody();
      });

      popoverEl.querySelector('[data-delete-item]').addEventListener('click', () => {
        const removedName = item.name || 'item';
        ctx.closePopover();
        ctx.mutateMp(() => {
          const s = getState();
          s.columns[colKey] = s.columns[colKey].filter((i) => i.id !== itemId);
        }, `Deleted "${removedName}"`);
      });

      const saveItem = () => {
        syncDraftInputs();
        const prevMet = isOnHandMet(item);
        const nextItem = normalizeMpItem({
          id: item.id,
          name: draft.name.trim(),
          ordered: draft.ordered,
          onHand: draft.onHand,
          onHandPartial: draft.onHandPartial,
          completed: draft.completed,
          pallet: draft.pallet,
        });
        if (draft.ordered !== item.ordered || draft.onHand !== item.onHand) {
          if (draft.completed === item.completed) {
            applyAutoCompletion(nextItem, prevMet);
          }
        }

        ctx.mutateMp(() => {
          const s = getState();
          if (draft.column === colKey) {
            const list = s.columns[colKey];
            const idx = list.findIndex((i) => i.id === itemId);
            if (idx !== -1) list[idx] = nextItem;
          } else {
            s.columns[colKey] = s.columns[colKey].filter((i) => i.id !== itemId);
            s.columns[draft.column].push(nextItem);
          }
        });
        ctx.closePopover();
      };

      popoverEl.querySelector('[data-save-item]').addEventListener('click', saveItem);
      popoverEl.onkeydown = (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          ctx.closePopover();
        } else if (e.key === 'Enter' && e.target.tagName === 'INPUT') {
          e.preventDefault();
          saveItem();
        }
      };

      ctx.clampPopover();
    };

    renderEditBody();
    ctx.positionPopover(anchorEl);
  }

  function openClearPopover(anchorEl) {
    if (!isUnlocked()) return;

    const state = getState();
    const allItems = [...state.columns.left, ...state.columns.right];
    let clearMode = 'rollover';
    let clearHeader = false;
    let snapFirst = false;

    const renderClearBody = () => {
      const isAll = clearMode === 'all';
      popoverEl.innerHTML = `
        <div class="pop-header">
          <div>
            <h3 class="pop-title">Clear / Start Next Week</h3>
            <div class="pop-subtitle">${allItems.length} product${allItems.length === 1 ? '' : 's'} currently on Mixed Pallets</div>
          </div>
          <button type="button" class="pop-close" data-close aria-label="Close">&times;</button>
        </div>

        <div class="pop-section">
          <label class="clear-mode-card ${!isAll ? 'is-selected' : ''}">
            <input type="radio" name="mpClearMode" value="rollover" ${!isAll ? 'checked' : ''} />
            <div>
              <div class="clear-mode-title">Roll over On Hand (Next week)</div>
              <div class="clear-mode-desc">Subtracts Ordered from On Hand (clamped at 0, keeping any "." partial case &amp; product names), and clears Ordered, Done ✓, and Pallet #.</div>
            </div>
          </label>

          <label class="clear-mode-card ${isAll ? 'is-selected' : ''}">
            <input type="radio" name="mpClearMode" value="all" ${isAll ? 'checked' : ''} />
            <div>
              <div class="clear-mode-title">Clear entire list (Blank template)</div>
              <div class="clear-mode-desc">Removes all products, counts, checkmarks, and pallets so you can rapid-type a brand-new list.</div>
            </div>
          </label>
        </div>

        <div class="pop-section">
          <label class="clear-opt-row">
            <input type="checkbox" id="mpSnapBeforeClearChk" ${snapFirst ? 'checked' : ''} />
            <span>Save a snapshot before clearing</span>
          </label>
          <label class="clear-opt-row">
            <input type="checkbox" id="mpClearHeaderChk" ${clearHeader ? 'checked' : ''} />
            <span>Also clear Ship Date &amp; Order #</span>
          </label>
        </div>

        <div class="pop-footer">
          <button type="button" class="btn-secondary" data-close>Cancel</button>
          <button type="button" class="${isAll ? 'btn-danger-solid' : 'btn-primary'}" data-confirm-clear>
            ${isAll ? 'Clear entire list' : 'Roll over & clear'}
          </button>
        </div>
      `;

      for (const btn of popoverEl.querySelectorAll('[data-close]')) {
        btn.addEventListener('click', ctx.closePopover);
      }

      popoverEl.querySelector('#mpSnapBeforeClearChk').addEventListener('change', (e) => {
        snapFirst = e.target.checked;
      });
      popoverEl.querySelector('#mpClearHeaderChk').addEventListener('change', (e) => {
        clearHeader = e.target.checked;
      });

      for (const radio of popoverEl.querySelectorAll('input[name="mpClearMode"]')) {
        radio.addEventListener('change', () => {
          clearMode = radio.value;
          renderClearBody();
        });
      }

      popoverEl.querySelector('[data-confirm-clear]').addEventListener('click', () => {
        ctx.closePopover();
        if (snapFirst) {
          ctx.captureSnapshot('Before Mixed Pallets rollover/clear', true);
        }

        if (clearMode === 'all') {
          const firstEmpty = normalizeMpItem({ id: uid('mp'), name: '' });
          ctx.mutateMp(() => {
            const s = getState();
            s.columns.left = [firstEmpty];
            s.columns.right = [];
            if (clearHeader) {
              s.shipDate = '';
              s.orderNumber = '';
            }
          }, 'Cleared entire Mixed Pallets list');
          focusCell(firstEmpty.id, 'name', false);
        } else {
          ctx.mutateMp(() => {
            const s = getState();
            for (const col of ['left', 'right']) {
              for (const item of s.columns[col]) {
                if (item.onHand !== null && item.ordered !== null && item.ordered > 0) {
                  item.onHand = Math.max(0, item.onHand - item.ordered);
                }
                item.ordered = null;
                item.completed = false;
                item.pallet = null;
              }
            }
            if (clearHeader) {
              s.shipDate = '';
              s.orderNumber = '';
            }
          }, `Rolled over On Hand (${allItems.length} products kept)`);
        }
      });

      popoverEl.onkeydown = (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          ctx.closePopover();
        }
      };

      ctx.clampPopover();
    };

    renderClearBody();
    ctx.positionPopover(anchorEl);
  }

  // ---------- Drag-and-Drop ----------
  function nudgeItem(colKey, index, delta) {
    const nextIndex = index + delta;
    const list = getState().columns[colKey];
    if (nextIndex < 0 || nextIndex >= list.length) return;
    ctx.mutateMp(() => {
      const s = getState();
      const [moved] = s.columns[colKey].splice(index, 1);
      s.columns[colKey].splice(nextIndex, 0, moved);
    });
  }

  function moveItemToColumn(fromCol, itemId, toCol) {
    if (fromCol === toCol) return;
    ctx.mutateMp(() => {
      const s = getState();
      const idx = s.columns[fromCol].findIndex((i) => i.id === itemId);
      if (idx === -1) return;
      const [moved] = s.columns[fromCol].splice(idx, 1);
      s.columns[toCol].push(moved);
    });
  }

  function startItemPointerDrag(e, colKey, itemId, rowEl) {
    if (!isUnlocked()) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    ctx.closePopover();
    document.activeElement?.blur();

    const leftList = leftCardEl.querySelector('.item-list');
    const rightList = rightCardEl.querySelector('.item-list');
    if (!leftList || !rightList) return;

    const rect = rowEl.getBoundingClientRect();
    const offsetX = e.clientX - rect.left;
    const offsetY = e.clientY - rect.top;

    const serializeOrder = () => {
      const s = getState();
      return (
        'L:' +
        s.columns.left.map((i) => i.id).join(',') +
        '|R:' +
        s.columns.right.map((i) => i.id).join(',')
      );
    };
    const initialOrderKey = serializeOrder();

    const ghost = rowEl.cloneNode(true);
    ghost.classList.add('drag-ghost');
    ghost.style.width = `${rect.width}px`;
    ghost.style.left = `${rect.left}px`;
    ghost.style.top = `${rect.top}px`;
    document.body.appendChild(ghost);

    rowEl.classList.add('is-placeholder');
    document.body.classList.add('is-reordering');
    isDragging = true;

    const animateShift = (mutateDom) => {
      const allSiblings = [
        ...Array.from(leftList.querySelectorAll('.mp-item-row')),
        ...Array.from(rightList.querySelectorAll('.mp-item-row')),
      ].filter((el) => el !== rowEl);
      const before = new Map(allSiblings.map((el) => [el, el.getBoundingClientRect()]));
      mutateDom();
      for (const el of allSiblings) {
        const prev = before.get(el);
        const next = el.getBoundingClientRect();
        const dx = prev.left - next.left;
        const dy = prev.top - next.top;
        if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
          el.style.transition = 'none';
          el.style.transform = `translate(${dx}px, ${dy}px)`;
          el.getBoundingClientRect();
          el.style.transition = 'transform 140ms cubic-bezier(0.2, 0.8, 0.2, 1)';
          el.style.transform = '';
        }
      }
    };

    const onMove = (ev) => {
      ghost.style.left = `${ev.clientX - offsetX}px`;
      ghost.style.top = `${ev.clientY - offsetY}px`;

      const leftRect = leftList.getBoundingClientRect();
      const rightRect = rightList.getBoundingClientRect();
      const isSingleCol = Math.abs(leftRect.left - rightRect.left) < 40;

      let targetList = rowEl.parentElement;
      if (isSingleCol) {
        const splitY = (leftRect.bottom + rightRect.top) / 2;
        targetList = ev.clientY <= splitY ? leftList : rightList;
      } else {
        const splitX = (leftRect.right + rightRect.left) / 2;
        targetList = ev.clientX <= splitX ? leftList : rightList;
      }

      const emptyHint = targetList.querySelector('.empty-col-hint');
      if (emptyHint) emptyHint.remove();

      const siblings = Array.from(targetList.querySelectorAll('.mp-item-row')).filter((el) => el !== rowEl);
      let insertBeforeEl = null;
      for (const sib of siblings) {
        const sRect = sib.getBoundingClientRect();
        if (ev.clientY < sRect.top + sRect.height / 2) {
          insertBeforeEl = sib;
          break;
        }
      }

      if (rowEl.parentElement !== targetList || rowEl.nextElementSibling !== insertBeforeEl) {
        animateShift(() => targetList.insertBefore(rowEl, insertBeforeEl));
      }
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);

      const newLeftIds = Array.from(leftList.querySelectorAll('.mp-item-row')).map((el) => el.dataset.itemId);
      const newRightIds = Array.from(rightList.querySelectorAll('.mp-item-row')).map((el) => el.dataset.itemId);

      rowEl.classList.remove('is-placeholder');
      for (const el of document.querySelectorAll('#mixedPane .mp-item-row')) {
        el.style.transition = '';
        el.style.transform = '';
      }
      ghost.remove();
      document.body.classList.remove('is-reordering');
      isDragging = false;

      const s = getState();
      const byId = new Map([
        ...s.columns.left.map((i) => [i.id, i]),
        ...s.columns.right.map((i) => [i.id, i]),
      ]);
      const nextLeft = newLeftIds.map((id) => byId.get(id)).filter(Boolean);
      const nextRight = newRightIds.map((id) => byId.get(id)).filter(Boolean);
      const nextKey =
        'L:' + nextLeft.map((i) => i.id).join(',') + '|R:' + nextRight.map((i) => i.id).join(',');

      if (nextKey !== initialOrderKey) {
        ctx.mutateMp(() => {
          const st = getState();
          st.columns.left = nextLeft;
          st.columns.right = nextRight;
        });
      } else {
        render();
        ctx.onInteractionSettled();
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }

  // ---------- Bind Top Inputs ----------
  function bindTopInput(inputEl, fieldKey) {
    let before = '';
    inputEl.addEventListener('focus', () => {
      before = getState()[fieldKey] || '';
    });
    inputEl.addEventListener('change', () => {
      if (!isUnlocked()) {
        inputEl.value = getState()[fieldKey] || '';
        return;
      }
      const val = inputEl.value.trim();
      if (val !== before) {
        ctx.mutateMp(() => {
          getState()[fieldKey] = val;
        });
      }
    });
    inputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') inputEl.blur();
    });
  }

  bindTopInput(shipDateInput, 'shipDate');
  bindTopInput(orderNumInput, 'orderNumber');

  filterPillsEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-mp-filter]');
    if (!btn) return;
    activeFilter = btn.dataset.mpFilter;
    render();
  });

  clearOrderBtn.addEventListener('click', () => openClearPopover(clearOrderBtn));

  return {
    render,
    isBusy: () => Boolean(isDragging),
  };
}

// ==========================================================================
// PURE READ-ONLY SNAPSHOT RENDERER FOR MIXED PALLETS
// (Zero event handlers that touch live state!)
// ==========================================================================

export function renderMixedPalletsSnapshotPane(mpState, filter = 'all') {
  const pane = document.createElement('section');
  pane.className = 'snap-pane-card';
  pane.setAttribute('aria-label', 'Mixed Pallets snapshot');

  const header = document.createElement('div');
  header.className = 'snap-pane-header';
  header.innerHTML = `
    <div class="pane-title-tag">
      <span class="pane-indicator indicator-green"></span>
      <span class="pane-path">mixed-pallets (snapshot)</span>
    </div>
    <div class="snap-meta-badges">
      <span class="snap-order-badge badge-green">SHIP ${escapeHtml(mpState.shipDate || '—')}${mpState.orderNumber ? ' · ORD # ' + escapeHtml(mpState.orderNumber) : ''}</span>
    </div>
  `;
  pane.appendChild(header);

  const body = document.createElement('div');
  body.className = 'pane-body';

  const cols = document.createElement('div');
  cols.className = 'mp-board-columns';

  for (const colKey of ['left', 'right']) {
    const card = document.createElement('div');
    card.className = 'mp-col-card';

    const labels = document.createElement('div');
    labels.className = 'snap-mp-labels';
    labels.innerHTML = `
      <span>Product</span>
      <span style="text-align:center;">Ordered</span>
      <span style="text-align:center;">On Hand</span>
      <span style="text-align:center;">Done</span>
      <span style="text-align:center;">Pallet</span>
    `;
    card.appendChild(labels);

    const list = document.createElement('div');
    list.className = 'item-list';

    for (const item of mpState.columns?.[colKey] || []) {
      const row = document.createElement('div');
      row.className = 'snap-mp-row';
      if (!matchesMpFilter(item, filter)) row.classList.add('is-dimmed');

      const nameWrap = document.createElement('div');
      nameWrap.className = 'mp-product-name-wrap';
      if (item.completed) nameWrap.classList.add('state-complete');
      else if (item.ordered !== null && item.ordered > 0) nameWrap.classList.add('state-ordered');
      else nameWrap.classList.add('is-unassigned');

      const nameBox = document.createElement('div');
      nameBox.className = 'snap-static-name';
      nameBox.textContent = item.name || '—';
      nameWrap.appendChild(nameBox);
      row.appendChild(nameWrap);

      const ordBox = document.createElement('div');
      ordBox.className = `snap-static-num is-ordered ${item.ordered === null ? 'is-empty' : ''}`;
      ordBox.textContent = item.ordered === null ? '—' : String(item.ordered);
      row.appendChild(ordBox);

      const onHandStr = formatOnHandValue(item.onHand, item.onHandPartial);
      const ohBox = document.createElement('div');
      ohBox.className = `snap-static-num is-onhand ${!onHandStr ? 'is-empty' : ''}`;
      ohBox.textContent = onHandStr || '—';
      row.appendChild(ohBox);

      const chkCell = document.createElement('div');
      chkCell.className = 'mp-check-cell';
      if (item.completed) {
        const chk = document.createElement('span');
        chk.className = 'mp-check-btn is-checked';
        chk.style.cursor = 'default';
        chk.appendChild(createCheckSvg());
        chkCell.appendChild(chk);
      }
      row.appendChild(chkCell);

      const pltBox = document.createElement('div');
      const bucket = getPalletBucket(item.pallet);
      pltBox.className = `snap-static-pallet ${bucket ? `plt-num-${bucket}` : ''}`;
      pltBox.textContent = item.pallet === null ? '' : String(item.pallet);
      row.appendChild(pltBox);

      list.appendChild(row);
    }

    card.appendChild(list);
    cols.appendChild(card);
  }

  body.appendChild(cols);
  pane.appendChild(body);
  return pane;
}
