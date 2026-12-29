// ==========================================================================
// MIXED PALLETS ENGINE + PURE READ-ONLY SNAPSHOT RENDERER
// ==========================================================================

import {
  TARGET_LEFT_ROWS,
  formatOnHandValue,
  getActiveNamespace,
  normalizeMpItem,
  parseNullableCount,
  parseOnHandInput,
  parsePalletNumber,
  uid,
} from './data.js?v=12';
import {
  insertMpItemInPoOrder,
  isMpItemActive,
  sortMixedPalletsByPo,
} from './po-sort.js?v=12';
import {
  cloneJson,
  createCheckSvg,
  createDragSvg,
  createPencilSvg,
  escapeAttr,
  escapeHtml,
} from './utils.js?v=12';

const FIELD_ORDER = ['name', 'ordered', 'onHand', 'pallet'];
const MP_SHOW_INACTIVE_BASE = 'order-pallets:mp-show-inactive:v1';

function getMpShowInactiveStorageKey() {
  const ns = getActiveNamespace();
  return ns ? `${MP_SHOW_INACTIVE_BASE}:${ns}` : MP_SHOW_INACTIVE_BASE;
}

function isOnHandMet(item) {
  return item.ordered !== null && item.ordered > 0 && item.onHand !== null && item.onHand >= item.ordered;
}

function getPalletBucket(pallet) {
  if (!pallet || pallet < 1) return 0;
  return ((pallet - 1) % 7) + 1;
}

function matchesMpFilter(item, filter) {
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
  let isDragging = false;
  let pendingBlurRelocateTimer = null;
  const sessionAddedIds = new Set();

  let showInactiveByWeek = (() => {
    try {
      const raw = localStorage.getItem(getMpShowInactiveStorageKey());
      const parsed = raw ? JSON.parse(raw) : null;
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  })();

  function saveShowInactivePrefs() {
    try {
      localStorage.setItem(getMpShowInactiveStorageKey(), JSON.stringify(showInactiveByWeek));
    } catch {}
  }

  function getWeekKey() {
    return ctx.getActiveWeekId ? ctx.getActiveWeekId() : 'current';
  }

  function isWeekShowInactiveTrue() {
    return Boolean(showInactiveByWeek[getWeekKey()]);
  }

  function setWeekShowInactive(visible, shouldRender = true) {
    showInactiveByWeek[getWeekKey()] = Boolean(visible);
    if (!visible) sessionAddedIds.clear();
    saveShowInactivePrefs();
    if (shouldRender) render();
  }

  const leftCardEl = document.getElementById('mpLeftCard');
  const rightCardEl = document.getElementById('mpRightCard');
  const shipDateInput = document.getElementById('mpShipDateInput');
  const orderNumInput = document.getElementById('mpOrderNumInput');
  const clearOrderBtn = document.getElementById('mpClearOrderBtn');
  const sortPoBtn = document.getElementById('mpSortPoBtn');
  const editDefaultSortBtn = document.getElementById('mpEditDefaultSortBtn');
  const toggleInactiveBtn = document.getElementById('mpToggleInactiveBtn');
  const toggleInactiveLabel = document.getElementById('mpToggleInactiveLabel');

  const getState = () => ctx.getMpState();
  const isUnlocked = () => ctx.isEditUnlocked();
  const getGlobalFilter = () => (ctx.getGlobalFilter ? ctx.getGlobalFilter() : 'all');
  const popoverEl = ctx.popoverEl;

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

  function findItemLocation(itemId) {
    const s = getState();
    for (const col of ['left', 'right']) {
      const list = s.columns[col] || [];
      const index = list.findIndex((i) => i.id === itemId);
      if (index !== -1) {
        return { col, index, item: list[index], list };
      }
    }
    return null;
  }

  function getItemById(itemId) {
    return findItemLocation(itemId)?.item || null;
  }

  function computeDisplayPlan() {
    const state = getState();
    const allLeft = state.columns.left || [];
    const allRight = state.columns.right || [];
    const allItems = [...allLeft, ...allRight];

    let activeCount = 0;
    let inactiveCount = 0;
    let inactiveWithStockCount = 0;

    for (const it of allItems) {
      if (isMpItemActive(it)) {
        activeCount++;
      } else if (!isRowBlank(it)) {
        inactiveCount++;
        if ((it.onHand !== null && it.onHand > 0) || it.onHandPartial) {
          inactiveWithStockCount++;
        }
      }
    }

    // Auto-show on a fresh week with 0 active items so typing a new PO never hides items mid-entry
    if (activeCount === 0 && inactiveCount > 0 && !isWeekShowInactiveTrue()) {
      setWeekShowInactive(true, false);
    }

    const effectiveShowInactive =
      activeCount === 0 || inactiveCount === 0 || isWeekShowInactiveTrue();

    if (effectiveShowInactive) {
      return {
        effectiveShowInactive: true,
        activeCount,
        inactiveCount,
        inactiveWithStockCount,
        leftItems: allLeft,
        rightItems: allRight,
      };
    }

    // Inactive hidden: flow active items (+ any newly added draft rows) evenly across Left & Right cards
    const visibleItems = allItems.filter(
      (it) => isMpItemActive(it) || isRowBlank(it) || sessionAddedIds.has(it.id)
    );
    const splitIdx = Math.ceil(visibleItems.length / 2);
    return {
      effectiveShowInactive: false,
      activeCount,
      inactiveCount,
      inactiveWithStockCount,
      leftItems: visibleItems.slice(0, splitIdx),
      rightItems: visibleItems.slice(splitIdx),
    };
  }

  function getVisibleItemsFlat() {
    const plan = computeDisplayPlan();
    return [
      ...plan.leftItems.map((item) => ({ visualCol: 'left', item })),
      ...plan.rightItems.map((item) => ({ visualCol: 'right', item })),
    ];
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
    rowEl.classList.toggle('is-dimmed', !matchesMpFilter(item, getGlobalFilter()));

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

  /**
   * Relocates an item between Left (Ordered > 0) and Right (Unordered) columns
   * in saved Default Sort / PO order when appropriate. Returns true if a column move occurred.
   */
  function maybeAutoRelocateOrderedItem(itemId, { forceSweepEmptyLeft = false } = {}) {
    const loc = findItemLocation(itemId);
    if (!loc) return false;
    const { col: fromCol, index: idx, item, list } = loc;
    if (isRowBlank(item)) return false;

    const state = getState();
    const active = isMpItemActive(item);
    if (active) {
      sessionAddedIds.delete(itemId);
    }
    if (fromCol === 'right' && active) {
      list.splice(idx, 1);
      state.columns.left = insertMpItemInPoOrder(state.columns.left, item);
      ctx.persistMpSilent();
      return true;
    }
    if (fromCol === 'left' && !active && forceSweepEmptyLeft) {
      sessionAddedIds.delete(itemId);
      list.splice(idx, 1);
      state.columns.right = insertMpItemInPoOrder(state.columns.right, item);
      ctx.persistMpSilent();
      return true;
    }
    return false;
  }

  // ---------- Vertical Same-Column Enter/Arrows + Horizontal Tab Navigation ----------
  function computeNextFocusTarget(flat, flatIdx, field, direction, keyType) {
    if (keyType === 'tab') {
      const fieldIdx = FIELD_ORDER.indexOf(field);
      const nextFieldIdx = fieldIdx + direction;
      if (nextFieldIdx >= 0 && nextFieldIdx < FIELD_ORDER.length) {
        return { itemId: flat[flatIdx].item.id, field: FIELD_ORDER[nextFieldIdx] };
      }
      const nextRowIdx = flatIdx + direction;
      if (nextRowIdx >= 0 && nextRowIdx < flat.length) {
        const wrapField = direction > 0 ? FIELD_ORDER[0] : FIELD_ORDER[FIELD_ORDER.length - 1];
        return { itemId: flat[nextRowIdx].item.id, field: wrapField };
      }
      return null;
    }

    // Enter / Shift+Enter and ArrowDown / ArrowUp: go straight down/up the visible column order!
    const nextFlatIdx = flatIdx + direction;
    if (nextFlatIdx >= 0 && nextFlatIdx < flat.length) {
      return { itemId: flat[nextFlatIdx].item.id, field };
    }
    return null;
  }

  function handleColumnAdvance(itemId, field, direction, keyType, { hadOrderedBefore = false } = {}) {
    const state = getState();
    const flat = getVisibleItemsFlat();
    const flatIdx = flat.findIndex((entry) => entry.item.id === itemId);
    if (flatIdx === -1) return;

    const currentItem = flat[flatIdx].item;
    const loc = findItemLocation(itemId);
    const actualCol = loc?.col || 'left';

    if (field === 'name' && direction === 1 && keyType === 'enter' && flatIdx === flat.length - 1) {
      if (isRowBlank(currentItem) && flat.length > 1) {
        const firstId = flat[0].item.id;
        sessionAddedIds.delete(itemId);
        state.columns[actualCol] = state.columns[actualCol].filter((i) => i.id !== itemId);
        ctx.persistMpSilent();
        render();
        focusCell(firstId, 'ordered', true);
        return;
      }

      if (currentItem.name.trim()) {
        const plan = computeDisplayPlan();
        const nextCol = !plan.effectiveShowInactive
          ? 'left'
          : actualCol === 'left' &&
              state.columns.left.length >= TARGET_LEFT_ROWS &&
              state.columns.right.length === 0
            ? 'right'
            : actualCol;
        const newItem = normalizeMpItem({
          id: uid('mp'),
          name: '',
          pinnedRank:
            Math.max(
              0,
              ...[...(state.columns.left || []), ...(state.columns.right || [])]
                .map((i) => Number(i.pinnedRank))
                .filter((n) => Number.isFinite(n))
            ) + 10,
        });
        sessionAddedIds.add(newItem.id);
        ctx.pushUndoSnapshot('mp');
        state.columns[nextCol].push(newItem);
        ctx.persistMpSilent();
        render();
        focusCell(newItem.id, 'name', false);
        return;
      }
    }

    // Capture the visually next row/cell BEFORE any auto-sort column move happens
    const nextTarget = computeNextFocusTarget(flat, flatIdx, field, direction, keyType);

    if (field === 'ordered') {
      const forceSweep =
        actualCol === 'left' &&
        !isMpItemActive(currentItem) &&
        (hadOrderedBefore || (keyType === 'enter' && direction === 1));
      const moved = maybeAutoRelocateOrderedItem(itemId, {
        forceSweepEmptyLeft: forceSweep,
      });
      if (moved || (!computeDisplayPlan().effectiveShowInactive && hadOrderedBefore !== isMpItemActive(currentItem))) {
        render();
      }
    }

    if (nextTarget) {
      focusCell(nextTarget.itemId, nextTarget.field, true);
      return;
    }

    if (keyType === 'enter' && direction === 1) {
      document.activeElement?.blur();
    }
  }

  function renderHeader(plan) {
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

    if (toggleInactiveBtn && toggleInactiveLabel) {
      toggleInactiveLabel.textContent = `Inactive (${plan.inactiveCount})`;
      if (plan.inactiveCount === 0) {
        toggleInactiveBtn.classList.remove('is-shown');
        toggleInactiveBtn.setAttribute('aria-pressed', 'false');
        toggleInactiveBtn.disabled = true;
        toggleInactiveBtn.title = 'All Mixed Pallets items have active orders this week';
      } else if (plan.activeCount === 0) {
        toggleInactiveBtn.classList.add('is-shown');
        toggleInactiveBtn.setAttribute('aria-pressed', 'true');
        toggleInactiveBtn.disabled = true;
        toggleInactiveBtn.title =
          'All items are shown when no orders have been entered yet for this week';
      } else {
        const shown = plan.effectiveShowInactive;
        const stockSuffix =
          plan.inactiveWithStockCount > 0 ? ` (${plan.inactiveWithStockCount} on hand)` : '';
        toggleInactiveBtn.classList.toggle('is-shown', shown);
        toggleInactiveBtn.setAttribute('aria-pressed', String(shown));
        toggleInactiveBtn.disabled = false;
        toggleInactiveBtn.title = shown
          ? `Hide ${plan.inactiveCount} inactive (unordered) items`
          : `Show ${plan.inactiveCount} inactive (unordered) items${stockSuffix}`;
      }
    }
  }

  function bindCellInputLifecycle(inputEl, itemId, field, rowEl) {
    let snapshotBeforeFocus = null;
    let valueBeforeFocus = null;
    let initialOrderedPositive = false;
    let handledKeyAdvance = false;

    const getFieldSignature = (item) => {
      if (!item) return null;
      if (field === 'onHand') return formatOnHandValue(item.onHand, item.onHandPartial);
      return item[field];
    };

    const commitUndoIfChanged = () => {
      const target = getItemById(itemId);
      const currentSig = getFieldSignature(target);
      if (target && snapshotBeforeFocus && currentSig !== valueBeforeFocus) {
        ctx.pushUndoSnapshot('mp', snapshotBeforeFocus);
        snapshotBeforeFocus = null;
        valueBeforeFocus = currentSig;
      }
    };

    inputEl.addEventListener('focus', () => {
      if (!isUnlocked()) return;
      handledKeyAdvance = false;
      snapshotBeforeFocus = cloneJson(getState());
      const curItem = getItemById(itemId);
      valueBeforeFocus = getFieldSignature(curItem);
      initialOrderedPositive = isMpItemActive(curItem);
      if (field !== 'name' && inputEl.value) {
        queueMicrotask(() => inputEl.select());
      }
    });

    inputEl.addEventListener('input', () => {
      if (!isUnlocked()) return;
      const target = getItemById(itemId);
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
          if (ctx.isViewingUpcomingWeek && ctx.isViewingUpcomingWeek()) {
            target.onHandManual = true;
          }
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
      ctx.persistMpSilent({ immediate: false });
    });

    inputEl.addEventListener('blur', () => {
      if (!isUnlocked()) return;
      const target = getItemById(itemId);
      if (target && field === 'name') {
        const trimmed = inputEl.value.trim();
        if (target.name !== trimmed) {
          target.name = trimmed;
          inputEl.value = trimmed;
        }
      } else if (target && field === 'onHand') {
        const formatted = formatOnHandValue(target.onHand, target.onHandPartial);
        if (inputEl.value !== formatted) inputEl.value = formatted;
      }
      ctx.persistMpSilent({ immediate: true });
      commitUndoIfChanged();
      snapshotBeforeFocus = null;

      if (field === 'ordered' && !handledKeyAdvance) {
        const hadOrd = initialOrderedPositive;
        if (pendingBlurRelocateTimer) clearTimeout(pendingBlurRelocateTimer);
        pendingBlurRelocateTimer = setTimeout(() => {
          pendingBlurRelocateTimer = null;
          if (isDragging) return;
          const activeEl = document.activeElement;
          const restoreFocus =
            activeEl &&
            activeEl.tagName === 'INPUT' &&
            activeEl.closest('#mixedPane') &&
            activeEl.dataset.itemId &&
            activeEl.dataset.field
              ? { itemId: activeEl.dataset.itemId, field: activeEl.dataset.field }
              : null;

          const locNow = findItemLocation(itemId);
          const moved = maybeAutoRelocateOrderedItem(itemId, {
            forceSweepEmptyLeft: locNow?.col === 'left' && hadOrd,
          });
          const activeChangedWhileHidden =
            !computeDisplayPlan().effectiveShowInactive &&
            hadOrd !== isMpItemActive(locNow?.item);
          if (moved || activeChangedWhileHidden) {
            render();
            if (restoreFocus) {
              focusCell(restoreFocus.itemId, restoreFocus.field, true);
            }
          }
        }, 0);
      }
      handledKeyAdvance = false;
    });

    inputEl.addEventListener('keydown', (e) => {
      if (!isUnlocked()) return;

      if (e.key === 'Enter') {
        e.preventDefault();
        handledKeyAdvance = true;
        ctx.persistMpSilent({ immediate: true });
        commitUndoIfChanged();
        handleColumnAdvance(itemId, field, e.shiftKey ? -1 : 1, 'enter', {
          hadOrderedBefore: initialOrderedPositive,
        });
      } else if (e.key === 'Tab') {
        e.preventDefault();
        handledKeyAdvance = true;
        ctx.persistMpSilent({ immediate: true });
        commitUndoIfChanged();
        handleColumnAdvance(itemId, field, e.shiftKey ? -1 : 1, 'tab', {
          hadOrderedBefore: initialOrderedPositive,
        });
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        handledKeyAdvance = true;
        ctx.persistMpSilent({ immediate: true });
        commitUndoIfChanged();
        handleColumnAdvance(itemId, field, 1, 'arrow', {
          hadOrderedBefore: initialOrderedPositive,
        });
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        handledKeyAdvance = true;
        ctx.persistMpSilent({ immediate: true });
        commitUndoIfChanged();
        handleColumnAdvance(itemId, field, -1, 'arrow', {
          hadOrderedBefore: initialOrderedPositive,
        });
      } else if (e.key === 'Escape') {
        e.preventDefault();
        const loc = findItemLocation(itemId);
        const flat = getVisibleItemsFlat();
        if (field === 'name' && loc && isRowBlank(loc.item) && flat.length > 1) {
          sessionAddedIds.delete(itemId);
          const s = getState();
          s.columns[loc.col] = s.columns[loc.col].filter((i) => i.id !== itemId);
          ctx.persistMpSilent({ immediate: true });
          render();
          return;
        }
        inputEl.blur();
      } else if (e.key === 'Backspace' && field === 'name' && inputEl.value === '') {
        const flat = getVisibleItemsFlat();
        const loc = findItemLocation(itemId);
        if (loc && isRowBlank(loc.item) && flat.length > 1) {
          e.preventDefault();
          const flatIdx = flat.findIndex((entry) => entry.item.id === itemId);
          const prevEntry = flat[Math.max(0, flatIdx - 1)];
          sessionAddedIds.delete(itemId);
          ctx.pushUndoSnapshot('mp');
          const s = getState();
          s.columns[loc.col] = s.columns[loc.col].filter((i) => i.id !== itemId);
          ctx.persistMpSilent({ immediate: true });
          render();
          if (prevEntry && prevEntry.item.id !== itemId) {
            focusCell(prevEntry.item.id, 'name', false);
          }
        }
      }
    });
  }

  function renderItemRow(visualColKey, item, index) {
    const unlocked = isUnlocked();
    const row = document.createElement('div');
    row.className = 'mp-item-row';
    row.dataset.column = visualColKey;
    row.dataset.itemId = item.id;
    row.dataset.index = String(index);

    const handle = document.createElement('button');
    handle.type = 'button';
    handle.className = 'drag-handle';
    handle.tabIndex = -1;
    handle.title = 'Drag to reorder or move between columns (or Alt+Arrows)';
    handle.setAttribute('aria-label', `Reorder ${item.name || 'item'}`);
    handle.appendChild(createDragSvg());
    handle.addEventListener('pointerdown', (e) =>
      startItemPointerDrag(e, visualColKey, item.id, row)
    );
    handle.addEventListener('keydown', (e) => {
      if (!isUnlocked() || !e.altKey) return;
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        nudgeVisibleItem(item.id, -1);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        nudgeVisibleItem(item.id, 1);
      } else if (e.key === 'ArrowLeft' && visualColKey === 'right') {
        e.preventDefault();
        moveItemToColumn(item.id, 'left');
      } else if (e.key === 'ArrowRight' && visualColKey === 'left') {
        e.preventDefault();
        moveItemToColumn(item.id, 'right');
      }
    });
    row.appendChild(handle);

    const nameWrap = document.createElement('div');
    nameWrap.className = 'mp-product-name-wrap';

    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.name = `mp-name-${item.id}`;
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
    bindCellInputLifecycle(nameInput, item.id, 'name', row);
    nameWrap.appendChild(nameInput);

    // If viewing Next Week and this item is STILL incomplete on This Week, display live WIP badge
    const prevWip = ctx.getPrevWeekWip ? ctx.getPrevWeekWip('mp', item) : null;
    if (prevWip) {
      nameWrap.classList.add('has-prev-wip');
      const wipBtn = document.createElement('button');
      wipBtn.type = 'button';
      wipBtn.className = 'prev-wip-badge';
      wipBtn.tabIndex = -1;
      wipBtn.textContent = prevWip.badge;
      wipBtn.title = prevWip.tooltip;
      wipBtn.addEventListener('click', () => {
        if (ctx.switchToPreviousWeek) ctx.switchToPreviousWeek();
      });
      nameWrap.appendChild(wipBtn);
    }

    row.appendChild(nameWrap);

    const orderedInput = document.createElement('input');
    orderedInput.type = 'text';
    orderedInput.name = `mp-ordered-${item.id}`;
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
    bindCellInputLifecycle(orderedInput, item.id, 'ordered', row);
    row.appendChild(orderedInput);

    const onHandInput = document.createElement('input');
    onHandInput.type = 'text';
    onHandInput.name = `mp-onhand-${item.id}`;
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
    bindCellInputLifecycle(onHandInput, item.id, 'onHand', row);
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
      const target = getItemById(item.id);
      if (!target) return;
      target.completed = !target.completed;
      syncRowVisuals(row, target);
      ctx.persistMpSilent({ immediate: true });
    });
    checkCell.appendChild(checkBtn);
    row.appendChild(checkCell);

    const palletInput = document.createElement('input');
    palletInput.type = 'text';
    palletInput.name = `mp-pallet-${item.id}`;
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
    bindCellInputLifecycle(palletInput, item.id, 'pallet', row);
    row.appendChild(palletInput);

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'row-edit-btn';
    editBtn.tabIndex = -1;
    editBtn.title = 'Edit item, pick pallet, reorganize default sort, or delete';
    editBtn.setAttribute('aria-label', `Edit ${item.name || 'item'}`);
    editBtn.appendChild(createPencilSvg());
    editBtn.addEventListener('click', () => {
      if (!isUnlocked()) return;
      openItemEditPopover(item.id, editBtn);
    });
    row.appendChild(editBtn);

    syncRowVisuals(row, item);
    return row;
  }

  function renderColumnCard(visualColKey, cardEl, items, plan) {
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
    listEl.dataset.column = visualColKey;

    if (items.length === 0) {
      const hint = document.createElement('div');
      hint.className = 'empty-col-hint';
      hint.textContent = !plan.effectiveShowInactive
        ? 'Additional active items continue here automatically'
        : visualColKey === 'right'
          ? `Inactive / unordered items appear here`
          : 'No active orders yet — enter Ordered counts on the right or click + Add item';
      listEl.appendChild(hint);
    } else {
      for (let idx = 0; idx < items.length; idx++) {
        listEl.appendChild(renderItemRow(visualColKey, items[idx], idx));
      }
    }
    cardEl.appendChild(listEl);

    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'mp-add-item-btn';
    addBtn.innerHTML = '<span>+</span><span>Add item</span>';
    addBtn.addEventListener('click', () => {
      if (!isUnlocked()) return;
      const sNow = getState();
      const maxRank = Math.max(
        0,
        ...[...(sNow.columns.left || []), ...(sNow.columns.right || [])]
          .map((i) => Number(i.pinnedRank))
          .filter((n) => Number.isFinite(n))
      );
      const newItem = normalizeMpItem({ id: uid('mp'), name: '', pinnedRank: maxRank + 10 });
      sessionAddedIds.add(newItem.id);
      const targetDataCol = !plan.effectiveShowInactive ? 'left' : visualColKey;
      ctx.mutateMp(() => {
        getState().columns[targetDataCol].push(newItem);
      });
      focusCell(newItem.id, 'name', false);
    });
    cardEl.appendChild(addBtn);
  }

  function render() {
    const plan = computeDisplayPlan();
    renderHeader(plan);
    renderColumnCard('left', leftCardEl, plan.leftItems, plan);
    renderColumnCard('right', rightCardEl, plan.rightItems, plan);
  }

  // ---------- Default Sort Organizer Modal ----------
  function openMpDefaultSortModal(highlightItemId = null) {
    if (!isUnlocked() || !ctx.openSortOrganizerModal) return;
    const state = getState();
    const allItems = [...(state.columns.left || []), ...(state.columns.right || [])].filter(
      (it) => !isRowBlank(it)
    );
    ctx.openSortOrganizerModal({
      title: 'Default Sort — Mixed Pallets',
      subtitle:
        'Drag items (or use ↑ / ↓) to set their permanent default sort order on Mixed Pallets whether active or inactive.',
      items: allItems,
      category: null,
      highlightItemId,
      getItemTag: (it) => {
        if (isMpItemActive(it)) {
          return { text: `Ord ${it.ordered}`, colorClass: 'tag-green' };
        }
        const oh = formatOnHandValue(it.onHand, it.onHandPartial);
        if (oh && oh !== '0') {
          return { text: `OH ${oh}`, colorClass: '' };
        }
        return null;
      },
      onSaveOrder: (orderedIds) => {
        const rankById = new Map(orderedIds.map((id, idx) => [id, (idx + 1) * 10]));
        ctx.mutateMp(() => {
          const s = getState();
          for (const col of ['left', 'right']) {
            for (const it of s.columns[col] || []) {
              if (rankById.has(it.id)) it.pinnedRank = rankById.get(it.id);
            }
          }
          const sorted = sortMixedPalletsByPo(s);
          s.columns.left = sorted.left;
          s.columns.right = sorted.right;
        }, 'Saved default sort for Mixed Pallets');
        if (ctx.reSortMpAllWeeks) ctx.reSortMpAllWeeks();
      },
    });
  }

  // ---------- Popovers ----------
  function openItemEditPopover(itemId, anchorEl) {
    const loc = findItemLocation(itemId);
    if (!loc) return;
    const { col: colKey, item } = loc;
    const plan = computeDisplayPlan();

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
            <div class="pop-subtitle">Mixed Pallets · ${isMpItemActive(draft) ? 'Active Order' : 'Inactive'}</div>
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

        ${
          plan.effectiveShowInactive
            ? `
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
        `
            : ''
        }

        <div class="pop-section">
          <button type="button" class="chip-toggle ${draft.completed ? 'active-check' : ''}" data-toggle-done style="width:100%;">
            ${draft.completed ? '✓ Marked Complete' : 'Mark Complete'}
          </button>
        </div>

        <div class="pop-section">
          <button type="button" class="btn-secondary" style="width:100%; display:inline-flex; align-items:center; justify-content:center; gap:6px; font-size:0.77rem;" data-open-mp-sort-org>
            <span>⇅ Reorganize Mixed Pallets Default Sort…</span>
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

      let userManuallyPickedColumn = false;

      for (const colBtn of popoverEl.querySelectorAll('[data-item-col]')) {
        colBtn.addEventListener('click', () => {
          syncDraftInputs();
          userManuallyPickedColumn = true;
          draft.column = colBtn.dataset.itemCol === 'right' ? 'right' : 'left';
          renderEditBody();
        });
      }

      popoverEl.querySelector('[data-toggle-done]').addEventListener('click', () => {
        syncDraftInputs();
        draft.completed = !draft.completed;
        renderEditBody();
      });

      const openSortBtn = popoverEl.querySelector('[data-open-mp-sort-org]');
      if (openSortBtn) {
        openSortBtn.addEventListener('click', () => {
          saveItem();
          openMpDefaultSortModal(item.id);
        });
      }

      popoverEl.querySelector('[data-delete-item]').addEventListener('click', () => {
        const removedName = item.name || 'item';
        sessionAddedIds.delete(itemId);
        ctx.closePopover();
        if (ctx.deleteCatalogItem) {
          ctx.deleteCatalogItem('mp', null, itemId, removedName);
        } else {
          ctx.mutateMp(() => {
            const s = getState();
            s.columns.left = s.columns.left.filter((i) => i.id !== itemId);
            s.columns.right = s.columns.right.filter((i) => i.id !== itemId);
          }, `Deleted "${removedName}"`);
        }
      });

      const saveItem = () => {
        syncDraftInputs();
        const prevMet = isOnHandMet(item);
        const onHandChanged =
          draft.onHand !== item.onHand || draft.onHandPartial !== item.onHandPartial;
        const nextItem = normalizeMpItem({
          id: item.id,
          name: draft.name.trim(),
          ordered: draft.ordered,
          onHand: draft.onHand,
          onHandPartial: draft.onHandPartial,
          completed: draft.completed,
          pallet: draft.pallet,
          pinnedRank: item.pinnedRank ?? null,
          onHandManual:
            item.onHandManual ||
            Boolean(onHandChanged && ctx.isViewingUpcomingWeek && ctx.isViewingUpcomingWeek()),
        });
        if (draft.ordered !== item.ordered || draft.onHand !== item.onHand) {
          if (draft.completed === item.completed) {
            applyAutoCompletion(nextItem, prevMet);
          }
        }

        const wasActive = isMpItemActive(item);
        const nowActive = isMpItemActive(nextItem);
        if (nowActive) sessionAddedIds.delete(itemId);

        let targetCol = draft.column;
        let autoPoPlace = false;
        if (!userManuallyPickedColumn && wasActive !== nowActive) {
          targetCol = nowActive ? 'left' : 'right';
          autoPoPlace = true;
        }

        ctx.mutateMp(() => {
          const s = getState();
          const curLoc = findItemLocation(itemId);
          const curCol = curLoc?.col || colKey;
          if (targetCol === curCol && !autoPoPlace) {
            const list = s.columns[curCol];
            const idx = list.findIndex((i) => i.id === itemId);
            if (idx !== -1) list[idx] = nextItem;
          } else {
            s.columns[curCol] = s.columns[curCol].filter((i) => i.id !== itemId);
            if (autoPoPlace) {
              s.columns[targetCol] = insertMpItemInPoOrder(s.columns[targetCol], nextItem);
            } else {
              s.columns[targetCol].push(nextItem);
            }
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
  function nudgeVisibleItem(itemId, delta) {
    const plan = computeDisplayPlan();
    if (plan.effectiveShowInactive) {
      const loc = findItemLocation(itemId);
      if (!loc) return;
      const nextIndex = loc.index + delta;
      if (nextIndex < 0 || nextIndex >= loc.list.length) return;
      const movedName = loc.item.name || 'item';
      ctx.mutateMp(() => {
        const s = getState();
        const [moved] = s.columns[loc.col].splice(loc.index, 1);
        s.columns[loc.col].splice(nextIndex, 0, moved);
      }, `Moved "${movedName}"`);
      return;
    }

    // Inactive hidden: reorder across the unified visible sequence (split across left/right cards)
    const visibleIds = [...plan.leftItems, ...plan.rightItems].map((i) => i.id);
    const pos = visibleIds.indexOf(itemId);
    const nextPos = pos + delta;
    if (pos === -1 || nextPos < 0 || nextPos >= visibleIds.length) return;
    [visibleIds[pos], visibleIds[nextPos]] = [visibleIds[nextPos], visibleIds[pos]];
    const visibleIdSet = new Set(visibleIds);
    const movedName = getItemById(itemId)?.name || 'item';
    ctx.mutateMp(() => {
      const s = getState();
      const all = [...(s.columns.left || []), ...(s.columns.right || [])];
      const byId = new Map(all.map((i) => [i.id, i]));
      s.columns.left = visibleIds.map((id) => byId.get(id)).filter(Boolean);
      s.columns.right = all.filter((i) => !visibleIdSet.has(i.id));
    }, `Moved "${movedName}"`);
  }

  function moveItemToColumn(itemId, toCol) {
    const plan = computeDisplayPlan();
    if (!plan.effectiveShowInactive) return;
    const loc = findItemLocation(itemId);
    if (!loc || loc.col === toCol) return;
    ctx.mutateMp(() => {
      const s = getState();
      const idx = s.columns[loc.col].findIndex((i) => i.id === itemId);
      if (idx === -1) return;
      const [moved] = s.columns[loc.col].splice(idx, 1);
      s.columns[toCol].push(moved);
    });
  }

  function startItemPointerDrag(e, visualColKey, itemId, rowEl) {
    if (!isUnlocked()) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    ctx.closePopover();
    document.activeElement?.blur();

    const leftList = leftCardEl.querySelector('.item-list');
    const rightList = rightCardEl.querySelector('.item-list');
    if (!leftList || !rightList) return;

    const planAtStart = computeDisplayPlan();
    const rect = rowEl.getBoundingClientRect();
    const offsetX = e.clientX - rect.left;
    const offsetY = e.clientY - rect.top;

    const serializeDomOrder = () => {
      const l = Array.from(leftList.querySelectorAll('.mp-item-row')).map((el) => el.dataset.itemId);
      const r = Array.from(rightList.querySelectorAll('.mp-item-row')).map((el) => el.dataset.itemId);
      return planAtStart.effectiveShowInactive
        ? `L:${l.join(',')}|R:${r.join(',')}`
        : `V:${[...l, ...r].join(',')}`;
    };
    const initialOrderKey = serializeDomOrder();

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

      const siblings = Array.from(targetList.querySelectorAll('.mp-item-row')).filter(
        (el) => el !== rowEl
      );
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

      const newLeftIds = Array.from(leftList.querySelectorAll('.mp-item-row')).map(
        (el) => el.dataset.itemId
      );
      const newRightIds = Array.from(rightList.querySelectorAll('.mp-item-row')).map(
        (el) => el.dataset.itemId
      );
      const nextKey = planAtStart.effectiveShowInactive
        ? `L:${newLeftIds.join(',')}|R:${newRightIds.join(',')}`
        : `V:${[...newLeftIds, ...newRightIds].join(',')}`;

      rowEl.classList.remove('is-placeholder');
      for (const el of document.querySelectorAll('#mixedPane .mp-item-row')) {
        el.style.transition = '';
        el.style.transform = '';
      }
      ghost.remove();
      document.body.classList.remove('is-reordering');
      isDragging = false;

      if (nextKey !== initialOrderKey) {
        const s = getState();
        const allItems = [...(s.columns.left || []), ...(s.columns.right || [])];
        const byId = new Map(allItems.map((i) => [i.id, i]));
        const draggedName = byId.get(itemId)?.name || 'item';

        if (planAtStart.effectiveShowInactive) {
          const nextLeft = newLeftIds.map((id) => byId.get(id)).filter(Boolean);
          const nextRight = newRightIds.map((id) => byId.get(id)).filter(Boolean);
          ctx.mutateMp(() => {
            const st = getState();
            st.columns.left = nextLeft;
            st.columns.right = nextRight;
          }, `Moved "${draggedName}"`);
        } else {
          const visibleIds = [...newLeftIds, ...newRightIds];
          const visibleIdSet = new Set(visibleIds);
          const nextVisible = visibleIds.map((id) => byId.get(id)).filter(Boolean);
          const hiddenInactive = allItems.filter((i) => !visibleIdSet.has(i.id));
          ctx.mutateMp(() => {
            const st = getState();
            st.columns.left = nextVisible;
            st.columns.right = hiddenInactive;
          }, `Moved "${draggedName}"`);
        }
      } else {
        render();
        ctx.onInteractionSettled();
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }

  // ---------- Bind Top Inputs & Buttons ----------
  function bindTopInput(inputEl, fieldKey) {
    if (!inputEl) return;
    let before = '';
    inputEl.addEventListener('focus', () => {
      before = getState()[fieldKey] || '';
    });
    inputEl.addEventListener('input', () => {
      if (!isUnlocked()) return;
      if (ctx.previewLinkedOrder2Header) {
        ctx.previewLinkedOrder2Header({
          source: 'mp',
          ...(fieldKey === 'shipDate'
            ? { shipDate: inputEl.value }
            : { poNumber: inputEl.value }),
        });
      }
    });
    inputEl.addEventListener('change', () => {
      if (!isUnlocked()) {
        inputEl.value = getState()[fieldKey] || '';
        return;
      }
      const val = inputEl.value.trim();
      if (ctx.updateLinkedOrder2Header) {
        if (val !== before) {
          ctx.updateLinkedOrder2Header(
            fieldKey === 'shipDate' ? { shipDate: val } : { poNumber: val }
          );
        }
        return;
      }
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

  if (sortPoBtn) {
    sortPoBtn.addEventListener('click', () => {
      if (!isUnlocked()) return;
      sessionAddedIds.clear();
      ctx.mutateMp(() => {
        const s = getState();
        const sorted = sortMixedPalletsByPo(s);
        s.columns.left = sorted.left;
        s.columns.right = sorted.right;
      }, 'Restored default sort order on Mixed Pallets');
    });
  }

  if (editDefaultSortBtn) {
    editDefaultSortBtn.addEventListener('click', () => openMpDefaultSortModal());
  }

  if (toggleInactiveBtn) {
    toggleInactiveBtn.addEventListener('click', () => {
      const plan = computeDisplayPlan();
      if (plan.activeCount === 0 || plan.inactiveCount === 0) return;
      setWeekShowInactive(!plan.effectiveShowInactive);
    });
  }

  if (clearOrderBtn) {
    clearOrderBtn.addEventListener('click', () => openClearPopover(clearOrderBtn));
  }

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
