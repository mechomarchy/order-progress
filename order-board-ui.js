// ==========================================================================
// ORDER BOARD ENGINE + PURE READ-ONLY SNAPSHOT RENDERER
// ==========================================================================

import {
  getActiveNamespace,
  getOrderDayLabel,
  normalizeObCategory,
  normalizeObItem,
  uid,
} from './data.js?v=11';
import {
  getDefaultOrderSlotForItem,
  sortObCategoryItemsByPo,
} from './po-sort.js?v=11';

// ---------- Shared SVG Builders ----------
export function createTallySvg(count) {
  const safeCount = Math.max(0, Math.min(count, 60));
  const fullGroups = Math.floor(safeCount / 5);
  const rem = safeCount % 5;

  const groupWidth = 22;
  const groupGap = 9;
  const strokeStep = 5.2;

  let totalWidth = 0;
  if (fullGroups > 0) {
    totalWidth += fullGroups * groupWidth + (fullGroups - 1) * groupGap;
  }
  if (rem > 0) {
    if (fullGroups > 0) totalWidth += groupGap;
    totalWidth += (rem - 1) * strokeStep + 4;
  }
  totalWidth = Math.max(totalWidth + 4, 10);

  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('class', 'tally-svg');
  svg.setAttribute('viewBox', `0 0 ${totalWidth} 22`);
  svg.setAttribute('aria-hidden', 'true');

  let x = 2;
  for (let g = 0; g < fullGroups; g++) {
    for (let i = 0; i < 4; i++) {
      const line = document.createElementNS(svgNS, 'line');
      const lx = x + i * strokeStep;
      line.setAttribute('x1', String(lx + 0.6));
      line.setAttribute('y1', '2.5');
      line.setAttribute('x2', String(lx));
      line.setAttribute('y2', '19.5');
      line.setAttribute('stroke', 'currentColor');
      line.setAttribute('stroke-width', '2.1');
      line.setAttribute('stroke-linecap', 'round');
      svg.appendChild(line);
    }
    const slash = document.createElementNS(svgNS, 'line');
    slash.setAttribute('x1', String(x - 2));
    slash.setAttribute('y1', '17.5');
    slash.setAttribute('x2', String(x + 3 * strokeStep + 2.5));
    slash.setAttribute('y2', '4.2');
    slash.setAttribute('stroke', 'currentColor');
    slash.setAttribute('stroke-width', '2.2');
    slash.setAttribute('stroke-linecap', 'round');
    svg.appendChild(slash);

    x += groupWidth + groupGap;
  }

  for (let i = 0; i < rem; i++) {
    const line = document.createElementNS(svgNS, 'line');
    const lx = x + i * strokeStep;
    line.setAttribute('x1', String(lx + 0.5));
    line.setAttribute('y1', '2.5');
    line.setAttribute('x2', String(lx));
    line.setAttribute('y2', '19.5');
    line.setAttribute('stroke', 'currentColor');
    line.setAttribute('stroke-width', '2.1');
    line.setAttribute('stroke-linecap', 'round');
    svg.appendChild(line);
  }

  return svg;
}

export function createCheckSvg() {
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('width', '21');
  svg.setAttribute('height', '21');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('aria-hidden', 'true');

  const path = document.createElementNS(svgNS, 'path');
  path.setAttribute('d', 'M4.2 13.4L9.4 18.8L20 5');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '3.2');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  svg.appendChild(path);
  return svg;
}

export function createDragSvg() {
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('width', '12');
  svg.setAttribute('height', '16');
  svg.setAttribute('viewBox', '0 0 12 16');
  svg.setAttribute('fill', 'currentColor');
  svg.setAttribute('aria-hidden', 'true');
  for (const [cx, cy] of [[3.5, 3.5], [8.5, 3.5], [3.5, 8], [8.5, 8], [3.5, 12.5], [8.5, 12.5]]) {
    const c = document.createElementNS(svgNS, 'circle');
    c.setAttribute('cx', String(cx));
    c.setAttribute('cy', String(cy));
    c.setAttribute('r', '1.3');
    svg.appendChild(c);
  }
  return svg;
}

export function createSortArrowsSvg() {
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('width', '12');
  svg.setAttribute('height', '12');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.3');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = '<path d="m3 16 4 4 4-4"/><path d="M7 20V4"/><path d="m21 8-4-4-4 4"/><path d="M17 4v16"/>';
  return svg;
}

export function createPencilSvg() {
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('width', '13');
  svg.setAttribute('height', '13');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.innerHTML = '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z"/>';
  return svg;
}

export function getOrderColorClass(orderSlot) {
  if (orderSlot === 'order1') return 'ink-orange';
  if (orderSlot === 'order2') return 'ink-green';
  if (orderSlot === 'pfg') return 'ink-blue';
  return '';
}

export function itemHasOrderSpec(item) {
  if (!item.orderSlot) return false;
  return item.useStandardPallets || (item.useCaseCounts && item.caseCounts.length > 0);
}

export function isObItemComplete(item) {
  if (!itemHasOrderSpec(item)) return false;
  const stdOk = !item.useStandardPallets || item.completedTallies >= item.standardPallets;
  const hasCases = item.useCaseCounts && item.caseCounts.length > 0;
  const casesOk = !hasCases || item.caseCounts.every((c) => c.done);
  return stdOk && casesOk;
}

export function matchesObFilter(item, filter, orderHighlight = null) {
  if (filter === 'open') {
    if (!itemHasOrderSpec(item) || isObItemComplete(item)) return false;
  } else if (filter && filter !== 'all') {
    // Snapshot inspector filter ('order1' | 'order2' | 'pfg')
    if (item.orderSlot !== filter || !itemHasOrderSpec(item)) return false;
  }
  if (orderHighlight) {
    return item.orderSlot === orderHighlight && itemHasOrderSpec(item);
  }
  return true;
}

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

// ==========================================================================
// INTERACTIVE ORDER BOARD CONTROLLER
// ==========================================================================

const OB_SHOW_INACTIVE_BASE = 'order-pallets:ob-show-inactive:v1';

function getObShowInactiveStorageKey() {
  const ns = getActiveNamespace();
  return ns ? `${OB_SHOW_INACTIVE_BASE}:${ns}` : OB_SHOW_INACTIVE_BASE;
}

export function createOrderBoardController(ctx) {
  let activeOrderHighlight = null; // null | 'order1' | 'order2' | 'pfg'
  let editingNameKey = null;
  let editingCategoryId = null;
  let isDragging = false;

  let showInactiveByCat = (() => {
    try {
      const raw = localStorage.getItem(getObShowInactiveStorageKey());
      const parsed = raw ? JSON.parse(raw) : null;
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  })();

  function saveShowInactivePrefs() {
    try {
      localStorage.setItem(getObShowInactiveStorageKey(), JSON.stringify(showInactiveByCat));
    } catch {}
  }

  function catPrefKey(catId) {
    const wk = ctx.getActiveWeekId ? ctx.getActiveWeekId() : 'current';
    return `${wk}:${catId}`;
  }

  function isCategoryInactivePrefTrue(catId) {
    return Boolean(showInactiveByCat[catPrefKey(catId)]);
  }

  function setCategoryInactiveVisible(catId, visible, shouldRender = true) {
    showInactiveByCat[catPrefKey(catId)] = Boolean(visible);
    saveShowInactivePrefs();
    if (shouldRender) render();
  }

  const leftColEl = document.getElementById('obLeftColumn');
  const rightColEl = document.getElementById('obRightColumn');
  const order1DayInput = document.getElementById('obOrder1Day');
  const order1ShipInput = document.getElementById('obOrder1Ship');
  const order1PoInput = document.getElementById('obOrder1Po');
  const order2DayInput = document.getElementById('obOrder2Day');
  const order2ShipInput = document.getElementById('obOrder2Ship');
  const order2PoInput = document.getElementById('obOrder2Po');
  const pfgDayInput = document.getElementById('obPfgDay');
  const pfgShipInput = document.getElementById('obPfgShip');

  const sortPoBtn = document.getElementById('obSortPoBtn');
  const orderChip1El = document.getElementById('obOrderChip1');
  const orderChip2El = document.getElementById('obOrderChip2');
  const orderChipPfgEl = document.getElementById('obOrderChipPfg');
  const pfgChipLabelEl = document.getElementById('obPfgChipLabel');

  const getState = () => ctx.getObState();
  const isUnlocked = () => ctx.isEditUnlocked();
  const getGlobalFilter = () => (ctx.getGlobalFilter ? ctx.getGlobalFilter() : 'all');
  const popoverEl = ctx.popoverEl;

  function getCategory(catId) {
    return (getState().categories || []).find((c) => c.id === catId) || null;
  }

  function getItem(catId, itemId) {
    return (getState().items[catId] || []).find((i) => i.id === itemId) || null;
  }

  function renderHeader() {
    const state = getState();
    const unlocked = isUnlocked();

    for (const inp of [
      order1DayInput,
      order1ShipInput,
      order1PoInput,
      order2DayInput,
      order2ShipInput,
      order2PoInput,
      pfgDayInput,
      pfgShipInput,
    ]) {
      if (inp) {
        inp.readOnly = !unlocked;
        inp.tabIndex = unlocked ? 0 : -1;
      }
    }

    const day1 = getOrderDayLabel(state, 'order1');
    const day2 = getOrderDayLabel(state, 'order2');
    const dayPfg = getOrderDayLabel(state, 'pfg');

    if (order1DayInput && document.activeElement !== order1DayInput) order1DayInput.value = day1;
    if (document.activeElement !== order1ShipInput) order1ShipInput.value = state.orders.order1.shipDate;
    if (document.activeElement !== order1PoInput) order1PoInput.value = state.orders.order1.poNumber;
    if (order2DayInput && document.activeElement !== order2DayInput) order2DayInput.value = day2;
    if (document.activeElement !== order2ShipInput) order2ShipInput.value = state.orders.order2.shipDate;
    if (document.activeElement !== order2PoInput) order2PoInput.value = state.orders.order2.poNumber;
    if (pfgDayInput) {
      if (document.activeElement !== pfgDayInput) pfgDayInput.value = dayPfg;
      pfgDayInput.hidden = false;
    }

    const pfgCat = state.categories.find((c) => c.isPfg);
    const pfgLabel = pfgCat ? pfgCat.title : 'PFG';
    const pfgDateText = pfgCat?.shipDate ?? state.orders.pfg.shipDate;

    pfgChipLabelEl.textContent = pfgLabel;
    if (document.activeElement !== pfgShipInput) {
      pfgShipInput.value = pfgDateText || '';
    }

    // Keep printable pallet-list links pointed at the currently viewed week (and sandbox if any)
    const activeWeekId = ctx.getActiveWeekId ? ctx.getActiveWeekId() : 'current';
    const sandbox = new URLSearchParams(window.location.search).get('sandbox');
    for (const link of document.querySelectorAll('#orderPane a[href^="./pallet-list.html"]')) {
      const u = new URL(link.getAttribute('href'), window.location.href);
      if (activeWeekId && activeWeekId !== 'current') {
        u.searchParams.set('week', activeWeekId);
      } else {
        u.searchParams.delete('week');
      }
      if (sandbox) u.searchParams.set('sandbox', sandbox);
      link.setAttribute('href', `./pallet-list.html?${u.searchParams.toString()}`);
    }

    orderChip1El.classList.toggle('is-active', activeOrderHighlight === 'order1');
    orderChip2El.classList.toggle('is-active', activeOrderHighlight === 'order2');
    orderChipPfgEl.classList.toggle('is-active', activeOrderHighlight === 'pfg');
  }

  function renderCategory(cat) {
    const state = getState();
    const section = document.createElement('section');
    section.className = 'category-section';
    section.dataset.category = cat.id;

    const header = document.createElement('div');
    header.className = 'category-header';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'category-title-wrap';

    const catHandle = document.createElement('button');
    catHandle.type = 'button';
    catHandle.className = 'cat-drag-handle';
    catHandle.title = 'Drag category to reposition or move between columns (or Alt+Arrows)';
    catHandle.setAttribute('aria-label', `Move ${cat.title} category`);
    catHandle.appendChild(createDragSvg());
    catHandle.addEventListener('pointerdown', (e) => startCategoryDrag(e, cat.id, section));
    catHandle.addEventListener('keydown', (e) => {
      if (!e.altKey || !isUnlocked()) return;
      if (e.key === 'ArrowLeft' && cat.column !== 'left') {
        e.preventDefault();
        moveCategoryToColumn(cat.id, 'left');
      } else if (e.key === 'ArrowRight' && cat.column !== 'right') {
        e.preventDefault();
        moveCategoryToColumn(cat.id, 'right');
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        nudgeCategoryInColumn(cat.id, -1);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        nudgeCategoryInColumn(cat.id, 1);
      }
    });
    titleWrap.appendChild(catHandle);

    if (editingCategoryId === cat.id) {
      const titleInput = document.createElement('input');
      titleInput.type = 'text';
      titleInput.className = 'category-title-input';
      titleInput.value = cat.title;
      titleInput.placeholder = 'Category name…';
      let finished = false;
      const finishCatRename = (save) => {
        if (finished) return;
        finished = true;
        editingCategoryId = null;
        const trimmed = titleInput.value.trim();
        if (save && trimmed && trimmed !== cat.title) {
          ctx.mutateOb(() => {
            const target = getCategory(cat.id);
            if (target) target.title = trimmed;
          });
        } else {
          render();
        }
      };
      titleInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          finishCatRename(true);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          finishCatRename(false);
        }
      });
      titleInput.addEventListener('blur', () => finishCatRename(true));
      titleWrap.appendChild(titleInput);
      queueMicrotask(() => {
        titleInput.focus();
        titleInput.select();
      });
    } else {
      const titleBtn = document.createElement('button');
      titleBtn.type = 'button';
      titleBtn.className = 'category-title-btn';
      titleBtn.title = 'Click to rename category';
      titleBtn.textContent = cat.title;
      titleBtn.addEventListener('click', () => {
        if (!isUnlocked()) return;
        ctx.closePopover();
        editingCategoryId = cat.id;
        render();
      });
      titleWrap.appendChild(titleBtn);
    }

    if (cat.isPfg) {
      const pfgDate = document.createElement('input');
      pfgDate.type = 'text';
      pfgDate.className = 'pfg-date-input';
      pfgDate.value = cat.shipDate || (cat.id === 'pfg' ? state.orders.pfg.shipDate : '');
      pfgDate.placeholder = 'Date';
      pfgDate.readOnly = !isUnlocked();
      pfgDate.tabIndex = isUnlocked() ? 0 : -1;
      pfgDate.setAttribute('aria-label', `${cat.title} Shipping Date`);
      pfgDate.autocomplete = 'off';
      pfgDate.spellcheck = false;

      let beforeVal = pfgDate.value;
      pfgDate.addEventListener('focus', () => {
        beforeVal = pfgDate.value;
      });
      pfgDate.addEventListener('change', () => {
        if (!isUnlocked()) return;
        const next = pfgDate.value.trim();
        if (next !== beforeVal) {
          ctx.mutateOb(() => {
            const target = getCategory(cat.id);
            if (target) target.shipDate = next;
            if (cat.id === 'pfg') getState().orders.pfg.shipDate = next;
          });
        }
      });
      pfgDate.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') pfgDate.blur();
      });
      titleWrap.appendChild(pfgDate);
    }

    header.appendChild(titleWrap);

    const items = state.items[cat.id] || [];
    const activeItems = [];
    const inactiveItems = [];
    items.forEach((it, idx) => {
      if (itemHasOrderSpec(it)) activeItems.push({ item: it, idx });
      else inactiveItems.push({ item: it, idx });
    });

    // Auto-expand when a category has 0 active items (e.g. fresh Next Week ready to fill out!)
    if (activeItems.length === 0 && inactiveItems.length > 0 && !isCategoryInactivePrefTrue(cat.id)) {
      setCategoryInactiveVisible(cat.id, true, false);
    }
    const isEditingInactiveHere =
      Boolean(editingNameKey && editingNameKey.startsWith(`${cat.id}:`)) &&
      inactiveItems.some((e) => `${cat.id}:${e.item.id}` === editingNameKey);

    const showInactive =
      activeItems.length === 0 || isCategoryInactivePrefTrue(cat.id) || isEditingInactiveHere;

    if (activeItems.length > 0 && inactiveItems.length > 0) {
      const withStockCount = inactiveItems.filter(
        ({ item: it }) => (it.freezerCases !== null && it.freezerCases > 0) || it.freezerPartial
      ).length;
      const stockSuffix = withStockCount > 0 ? ` (${withStockCount} in freezer)` : '';

      const inactPill = document.createElement('button');
      inactPill.type = 'button';
      inactPill.className = `cat-inactive-pill ${showInactive ? 'is-shown' : ''}`;
      inactPill.setAttribute('aria-pressed', String(showInactive));
      inactPill.title = showInactive
        ? `Hide ${inactiveItems.length} inactive item${inactiveItems.length === 1 ? '' : 's'} in ${cat.title}`
        : `Show ${inactiveItems.length} inactive item${inactiveItems.length === 1 ? '' : 's'} in ${cat.title}${stockSuffix}`;
      inactPill.textContent = `Inactive (${inactiveItems.length})`;
      inactPill.addEventListener('click', () => {
        setCategoryInactiveVisible(cat.id, !showInactive);
      });
      titleWrap.appendChild(inactPill);
    }

    const headerActions = document.createElement('div');
    headerActions.className = 'category-header-actions';

    const sortOrgBtn = document.createElement('button');
    sortOrgBtn.type = 'button';
    sortOrgBtn.className = 'cat-sort-btn';
    sortOrgBtn.title = `Reorganize permanent default sort order for ${cat.title}`;
    sortOrgBtn.setAttribute('aria-label', `Reorganize default sort order for ${cat.title}`);
    sortOrgBtn.appendChild(createSortArrowsSvg());
    const sortLbl = document.createElement('span');
    sortLbl.textContent = 'Sort';
    sortOrgBtn.appendChild(sortLbl);
    sortOrgBtn.addEventListener('click', () => openCategoryDefaultSortModal(cat.id));
    headerActions.appendChild(sortOrgBtn);

    const swapColBtn = document.createElement('button');
    swapColBtn.type = 'button';
    swapColBtn.className = 'cat-action-btn';
    swapColBtn.title = cat.column === 'left' ? 'Move category to right column' : 'Move category to left column';
    swapColBtn.setAttribute('aria-label', swapColBtn.title);
    swapColBtn.innerHTML = cat.column === 'left' ? '→' : '←';
    swapColBtn.addEventListener('click', () => {
      moveCategoryToColumn(cat.id, cat.column === 'left' ? 'right' : 'left');
    });
    headerActions.appendChild(swapColBtn);

    const editCatBtn = document.createElement('button');
    editCatBtn.type = 'button';
    editCatBtn.className = 'cat-action-btn';
    editCatBtn.title = 'Edit or delete category';
    editCatBtn.setAttribute('aria-label', `Edit ${cat.title} category`);
    editCatBtn.appendChild(createPencilSvg());
    editCatBtn.addEventListener('click', () => openCategoryPopover(cat.id, editCatBtn));
    headerActions.appendChild(editCatBtn);

    header.appendChild(headerActions);
    section.appendChild(header);

    const listEl = document.createElement('div');
    listEl.className = 'item-list';
    listEl.dataset.category = cat.id;

    for (const entry of activeItems) {
      listEl.appendChild(renderItemRow(cat, entry.item, entry.idx));
    }
    section.appendChild(listEl);

    if (showInactive && inactiveItems.length > 0) {
      const targetContainer = activeItems.length === 0 ? listEl : document.createElement('div');
      if (activeItems.length > 0) {
        targetContainer.className = 'item-list inactive-item-list';
        targetContainer.dataset.category = cat.id;
      }
      for (const entry of inactiveItems) {
        targetContainer.appendChild(renderItemRow(cat, entry.item, entry.idx));
      }
      if (activeItems.length > 0) {
        section.appendChild(targetContainer);
      }
    }

    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'ob-add-item-btn';
    addBtn.innerHTML = '<span>+</span><span>Add item</span>';
    addBtn.addEventListener('click', () => {
      if (!isUnlocked()) return;
      setCategoryInactiveVisible(cat.id, true, false);
      const newItem = normalizeObItem(
        {
          id: uid(cat.id),
          name: '',
          freezerCases: null,
          freezerPartial: false,
          orderSlot: null,
          useStandardPallets: false,
          standardPallets: 1,
          useCaseCounts: false,
          caseCounts: [],
          pinnedRank:
            Math.max(
              0,
              ...(getState().items[cat.id] || [])
                .map((i) => Number(i.pinnedRank))
                .filter((n) => Number.isFinite(n))
            ) + 10,
        },
        cat.id,
        cat.isPfg
      );
      editingNameKey = `${cat.id}:${newItem.id}`;
      ctx.mutateOb(() => {
        const s = getState();
        if (!s.items[cat.id]) s.items[cat.id] = [];
        s.items[cat.id].push(newItem);
      });
    });

    section.appendChild(addBtn);
    return section;
  }

  function renderItemRow(cat, item, index) {
    const row = document.createElement('div');
    row.className = 'ob-item-row';
    row.dataset.category = cat.id;
    row.dataset.itemId = item.id;
    row.dataset.index = String(index);

    if (!matchesObFilter(item, getGlobalFilter(), activeOrderHighlight)) {
      row.classList.add('is-dimmed');
    }

    // 1. Drag Handle
    const handle = document.createElement('button');
    handle.type = 'button';
    handle.className = 'drag-handle';
    handle.title = 'Drag up or down to reorder (or Alt+↑/↓)';
    handle.setAttribute('aria-label', `Reorder ${item.name || 'item'}`);
    handle.appendChild(createDragSvg());
    handle.addEventListener('pointerdown', (e) => startPointerDrag(e, cat.id, item.id, row));
    handle.addEventListener('keydown', (e) => {
      if (!e.altKey || !isUnlocked()) return;
      const listContainer = row.closest('.item-list');
      if (!listContainer) return;
      const groupIds = Array.from(listContainer.querySelectorAll('.ob-item-row')).map(
        (el) => el.dataset.itemId
      );
      const pos = groupIds.indexOf(item.id);
      if (pos === -1) return;
      const isInactiveGroup = !itemHasOrderSpec(item);
      if (e.key === 'ArrowUp' && pos > 0) {
        e.preventDefault();
        [groupIds[pos - 1], groupIds[pos]] = [groupIds[pos], groupIds[pos - 1]];
        reorderGroupItems(cat.id, groupIds, isInactiveGroup);
      } else if (e.key === 'ArrowDown' && pos < groupIds.length - 1) {
        e.preventDefault();
        [groupIds[pos + 1], groupIds[pos]] = [groupIds[pos], groupIds[pos + 1]];
        reorderGroupItems(cat.id, groupIds, isInactiveGroup);
      }
    });
    row.appendChild(handle);

    // 2. Freezer WIP Count
    const freezerBtn = document.createElement('button');
    freezerBtn.type = 'button';
    freezerBtn.className = 'freezer-btn';
    freezerBtn.title = 'Edit freezer cases & partial case (.)';

    if (item.freezerCases === null && !item.freezerPartial) {
      freezerBtn.classList.add('is-empty');
      freezerBtn.textContent = '—';
    } else {
      const wrapSpan = document.createElement('span');
      wrapSpan.className = 'freezer-num-wrap';
      const numSpan = document.createElement('span');
      numSpan.textContent =
        item.freezerCases === 0 || item.freezerCases === null ? '0' : String(item.freezerCases);
      wrapSpan.appendChild(numSpan);
      if (item.freezerPartial) {
        const dotSpan = document.createElement('span');
        dotSpan.className = 'freezer-partial-dot';
        dotSpan.textContent = '.';
        wrapSpan.appendChild(dotSpan);
      }
      freezerBtn.appendChild(wrapSpan);
    }
    freezerBtn.addEventListener('click', () => openFreezerPopover(cat.id, item.id, freezerBtn));
    row.appendChild(freezerBtn);

    // 3. Product Name
    const nameWrap = document.createElement('div');
    nameWrap.className = 'ob-product-name-wrap';
    const rowKey = `${cat.id}:${item.id}`;

    if (editingNameKey === rowKey) {
      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'product-name-input';
      input.value = item.name;
      input.placeholder = 'Product name…';

      let finished = false;
      const finishRename = (save) => {
        if (finished) return;
        finished = true;
        editingNameKey = null;
        const trimmed = input.value.trim();
        if (save && trimmed && trimmed !== item.name) {
          ctx.mutateOb(() => {
            const s = getState();
            const target = getItem(cat.id, item.id);
            if (target) target.name = trimmed;
            s.items[cat.id] = sortObCategoryItemsByPo(
              s.items[cat.id] || [],
              getCategory(cat.id),
              itemHasOrderSpec
            );
          });
        } else if (!item.name && (!save || !trimmed)) {
          ctx.discardEmptyNewObItem(cat.id, item.id);
        } else {
          render();
        }
      };

      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          finishRename(true);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          finishRename(false);
        }
      });
      input.addEventListener('blur', () => finishRename(true));
      nameWrap.appendChild(input);
      queueMicrotask(() => {
        input.focus();
        input.select();
      });
    } else {
      const nameBtn = document.createElement('button');
      nameBtn.type = 'button';
      nameBtn.className = 'product-name-btn';
      if (itemHasOrderSpec(item) && item.orderSlot) {
        nameBtn.classList.add(`slot-${item.orderSlot}`);
      } else {
        nameBtn.classList.add('is-unassigned');
      }
      nameBtn.textContent = item.name || 'Untitled';
      nameBtn.title = 'Click to rename product';
      nameBtn.addEventListener('click', () => {
        if (!isUnlocked()) return;
        ctx.closePopover();
        editingNameKey = rowKey;
        render();
      });
      nameWrap.appendChild(nameBtn);
    }
    row.appendChild(nameWrap);

    // 4. Right-Side Order Marks
    const marks = document.createElement('div');
    marks.className = 'order-marks';
    const inkClass = getOrderColorClass(item.orderSlot);
    const hasSpec = itemHasOrderSpec(item);

    // If viewing Next Week and this item is STILL incomplete on This Week, show clickable WIP pill
    const prevWip = ctx.getPrevWeekWip ? ctx.getPrevWeekWip('ob', item) : null;
    if (prevWip) {
      const wipBtn = document.createElement('button');
      wipBtn.type = 'button';
      wipBtn.className = 'prev-wip-badge';
      wipBtn.textContent = prevWip.badge;
      wipBtn.title = prevWip.tooltip;
      wipBtn.addEventListener('click', () => {
        if (ctx.switchToPreviousWeek) ctx.switchToPreviousWeek();
      });
      marks.appendChild(wipBtn);
    }

    if (hasSpec) {
      if (item.useStandardPallets) {
        const circleBtn = document.createElement('button');
        circleBtn.type = 'button';
        circleBtn.className = `circled-num-btn ${inkClass}`;
        circleBtn.title = `${item.standardPallets} standard pallet${item.standardPallets === 1 ? '' : 's'} needed — click to edit order`;
        const circleSpan = document.createElement('span');
        circleSpan.className = 'circled-num';
        circleSpan.textContent = String(item.standardPallets);
        circleBtn.appendChild(circleSpan);
        circleBtn.addEventListener('click', () => openItemPopover(cat.id, item.id, circleBtn));
        marks.appendChild(circleBtn);

        const stdDone = item.completedTallies >= item.standardPallets;

        if (item.standardPallets === 1) {
          const singleCheckBtn = document.createElement('button');
          singleCheckBtn.type = 'button';
          singleCheckBtn.className = `ob-check-btn ${stdDone ? 'is-checked' : 'is-unchecked'}`;
          singleCheckBtn.title = stdDone ? '1 pallet complete (click to uncheck)' : 'Mark 1 pallet complete';
          singleCheckBtn.setAttribute('aria-pressed', String(stdDone));
          singleCheckBtn.appendChild(createCheckSvg());
          singleCheckBtn.addEventListener('click', () => {
            ctx.mutateOb(() => {
              const target = getItem(cat.id, item.id);
              if (!target) return;
              if (target.completedTallies >= 1) {
                target.completedTallies = 0;
                target.completed = false;
              } else {
                target.completedTallies = 1;
                target.completed = true;
              }
            });
          });
          marks.appendChild(singleCheckBtn);
        } else {
          const tallyWrap = document.createElement('div');
          tallyWrap.className = 'tally-group-wrap';

          if (item.completedTallies > 0) {
            const tallyBtn = document.createElement('button');
            tallyBtn.type = 'button';
            tallyBtn.className = 'tally-btn';
            tallyBtn.title = stdDone
              ? `${item.completedTallies} of ${item.standardPallets} standard pallets completed (click +1 ahead, right-click −1)`
              : `${item.completedTallies} of ${item.standardPallets} standard pallets completed (click +1, right-click −1)`;
            tallyBtn.appendChild(createTallySvg(item.completedTallies));
            tallyBtn.addEventListener('click', () => adjustCompletedTallies(cat.id, item.id, 1));
            tallyBtn.addEventListener('contextmenu', (e) => {
              e.preventDefault();
              adjustCompletedTallies(cat.id, item.id, -1);
            });
            tallyWrap.appendChild(tallyBtn);
          }

          if (item.aheadTallies === 0) {
            const micro = document.createElement('div');
            micro.className = 'tally-micro-controls';

            if (item.completedTallies > 0) {
              const minusBtn = document.createElement('button');
              minusBtn.type = 'button';
              minusBtn.className = 'micro-btn';
              minusBtn.textContent = '−';
              minusBtn.title = 'Remove 1 completed pallet tally';
              minusBtn.addEventListener('click', () => adjustCompletedTallies(cat.id, item.id, -1));
              micro.appendChild(minusBtn);
            }

            if (!stdDone) {
              const plusBtn = document.createElement('button');
              plusBtn.type = 'button';
              plusBtn.className = 'micro-btn tally-add';
              plusBtn.textContent = '+';
              plusBtn.title = 'Add 1 completed standard pallet tally';
              plusBtn.addEventListener('click', () => adjustCompletedTallies(cat.id, item.id, 1));
              micro.appendChild(plusBtn);
            }

            if (micro.hasChildNodes()) tallyWrap.appendChild(micro);
          }
          marks.appendChild(tallyWrap);

          if (stdDone) {
            const stdCheckBadge = document.createElement('span');
            stdCheckBadge.className = 'ob-check-badge is-checked';
            stdCheckBadge.title = `Complete (${item.completedTallies}/${item.standardPallets} standard pallets)`;
            stdCheckBadge.setAttribute('aria-label', 'Standard pallets complete');
            stdCheckBadge.appendChild(createCheckSvg());
            marks.appendChild(stdCheckBadge);
          }
        }
      }

      if (item.useStandardPallets && item.useCaseCounts && item.caseCounts.length > 0) {
        const sep = document.createElement('span');
        sep.className = `spec-plus ${inkClass}`;
        sep.textContent = '+';
        sep.setAttribute('aria-hidden', 'true');
        marks.appendChild(sep);
      }

      if (item.useCaseCounts && item.caseCounts.length > 0) {
        const casesGroup = document.createElement('div');
        casesGroup.className = `case-pallets-group ${inkClass}`;

        item.caseCounts.forEach((pallet, palletIdx) => {
          const unit = document.createElement('div');
          unit.className = 'case-pallet-unit';

          const pillBtn = document.createElement('button');
          pillBtn.type = 'button';
          pillBtn.className = `case-pill-btn ${inkClass}`;
          pillBtn.title = `${pallet.cases}-case pallet — click to edit order`;
          pillBtn.textContent = String(pallet.cases);
          pillBtn.addEventListener('click', () => openItemPopover(cat.id, item.id, pillBtn));
          unit.appendChild(pillBtn);

          const palletCheck = document.createElement('button');
          palletCheck.type = 'button';
          palletCheck.className = `ob-check-btn case-check-btn ${pallet.done ? 'is-checked' : 'is-unchecked'}`;
          palletCheck.title = pallet.done
            ? `${pallet.cases}-case pallet complete (click to uncheck)`
            : `Mark ${pallet.cases}-case pallet complete`;
          palletCheck.setAttribute('aria-pressed', String(pallet.done));
          palletCheck.appendChild(createCheckSvg());
          palletCheck.addEventListener('click', () => {
            ctx.mutateOb(() => {
              const target = getItem(cat.id, item.id);
              if (!target || !target.caseCounts[palletIdx]) return;
              target.caseCounts[palletIdx].done = !target.caseCounts[palletIdx].done;
            });
          });
          unit.appendChild(palletCheck);
          casesGroup.appendChild(unit);
        });

        marks.appendChild(casesGroup);
      }

      if (isObItemComplete(item) || item.aheadTallies > 0) {
        marks.appendChild(renderAheadControls(cat.id, item));
      }
    } else {
      if (item.aheadTallies > 0) {
        marks.appendChild(renderAheadControls(cat.id, item));
      }
      const assignBtn = document.createElement('button');
      assignBtn.type = 'button';
      assignBtn.className = 'assign-order-btn';
      assignBtn.textContent = '+ Order';
      assignBtn.title = 'Assign order & pallet counts';
      assignBtn.addEventListener('click', () => openItemPopover(cat.id, item.id, assignBtn));
      marks.appendChild(assignBtn);
    }

    row.appendChild(marks);

    // 5. Row Edit Button
    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'row-edit-btn';
    editBtn.title = 'Edit order, pallet counts, or delete item';
    editBtn.setAttribute('aria-label', `Edit ${item.name || 'item'}`);
    editBtn.appendChild(createPencilSvg());
    editBtn.addEventListener('click', () => openItemPopover(cat.id, item.id, editBtn));
    row.appendChild(editBtn);

    return row;
  }

  function renderAheadControls(catId, item) {
    const wrap = document.createElement('div');
    wrap.className = 'ahead-wrap';

    if (item.aheadTallies > 0) {
      const aheadBtn = document.createElement('button');
      aheadBtn.type = 'button';
      aheadBtn.className = 'ahead-btn';
      aheadBtn.title = `${item.aheadTallies} pallet${item.aheadTallies === 1 ? '' : 's'} working ahead — click +1, right-click −1`;
      aheadBtn.appendChild(createTallySvg(item.aheadTallies));
      const lbl = document.createElement('span');
      lbl.className = 'ahead-label';
      lbl.textContent = 'ahead';
      aheadBtn.appendChild(lbl);

      aheadBtn.addEventListener('click', () => adjustAheadTallies(catId, item.id, 1));
      aheadBtn.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        adjustAheadTallies(catId, item.id, -1);
      });
      wrap.appendChild(aheadBtn);
    }

    const micro = document.createElement('div');
    micro.className = 'tally-micro-controls';

    if (item.aheadTallies > 0) {
      const minus = document.createElement('button');
      minus.type = 'button';
      minus.className = 'micro-btn';
      minus.textContent = '−';
      minus.title = 'Remove 1 working-ahead pallet';
      minus.addEventListener('click', () => adjustAheadTallies(catId, item.id, -1));
      micro.appendChild(minus);
    }

    const plus = document.createElement('button');
    plus.type = 'button';
    plus.className = 'micro-btn ahead-add';
    plus.textContent = '+';
    plus.title = 'Add 1 working-ahead pallet';
    plus.addEventListener('click', () => adjustAheadTallies(catId, item.id, 1));
    micro.appendChild(plus);

    wrap.appendChild(micro);
    return wrap;
  }

  function adjustCompletedTallies(catId, itemId, delta) {
    ctx.mutateOb(() => {
      const item = getItem(catId, itemId);
      if (!item) return;
      const target = Math.max(1, item.standardPallets || 1);
      const prev = item.completedTallies;

      if (delta > 0 && item.useStandardPallets && prev >= target) {
        item.completed = true;
        item.aheadTallies = Math.max(0, item.aheadTallies + delta);
        return;
      }

      if (delta < 0 && item.useStandardPallets && item.aheadTallies > 0) {
        item.aheadTallies = Math.max(0, item.aheadTallies + delta);
        item.completed = item.completedTallies >= target;
        return;
      }

      const next = Math.max(0, prev + delta);
      item.completedTallies = item.useStandardPallets ? Math.min(next, target) : next;
      if (item.useStandardPallets) {
        item.completed = item.completedTallies >= target;
      }
    });
  }

  function adjustAheadTallies(catId, itemId, delta) {
    ctx.mutateOb(() => {
      const item = getItem(catId, itemId);
      if (!item) return;
      item.aheadTallies = Math.max(0, item.aheadTallies + delta);
    });
  }

  function render() {
    renderHeader();
    leftColEl.innerHTML = '';
    rightColEl.innerHTML = '';

    const leftList = document.createElement('div');
    leftList.className = 'category-dropzone';
    leftList.dataset.column = 'left';

    const rightList = document.createElement('div');
    rightList.className = 'category-dropzone';
    rightList.dataset.column = 'right';

    for (const cat of getState().categories) {
      const section = renderCategory(cat);
      if (cat.column === 'right') {
        rightList.appendChild(section);
      } else {
        leftList.appendChild(section);
      }
    }

    leftColEl.appendChild(leftList);
    rightColEl.appendChild(rightList);

    const makeAddCatBtn = (col) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'add-category-btn';
      btn.innerHTML = '<span>+</span><span>Add category</span>';
      btn.addEventListener('click', () => openCategoryPopover(null, btn, col));
      return btn;
    };

    leftColEl.appendChild(makeAddCatBtn('left'));
    rightColEl.appendChild(makeAddCatBtn('right'));
  }

  // ---------- Popovers ----------
  function openFreezerPopover(catId, itemId, anchorEl) {
    if (!isUnlocked()) return;
    const item = getItem(catId, itemId);
    if (!item) return;

    let draftCases = item.freezerCases;
    let draftPartial = item.freezerPartial;

    const renderFreezerBody = () => {
      const displayStr =
        draftCases === null
          ? draftPartial
            ? '0.'
            : ''
          : `${draftCases}${draftPartial ? '.' : ''}`;

      popoverEl.innerHTML = `
        <div class="pop-header">
          <div>
            <h3 class="pop-title">${escapeHtml(item.name || 'Item')}</h3>
            <div class="pop-subtitle">Freezer cases building toward a pallet</div>
          </div>
          <button type="button" class="pop-close" data-close aria-label="Close">&times;</button>
        </div>

        <div class="pop-section">
          <label class="pop-label" for="freezerInput">Full cases (add "." for partial)</label>
          <div class="stepper-row">
            <button type="button" class="step-btn" data-step="-1" aria-label="Decrease cases">−</button>
            <input id="freezerInput" type="text" inputmode="decimal" class="pop-input center ink-pink" value="${escapeAttr(displayStr)}" placeholder="e.g. 23 or 23." autocomplete="off" />
            <button type="button" class="step-btn" data-step="1" aria-label="Increase cases">+</button>
          </div>
          <div class="quick-row">
            <button type="button" class="chip-toggle ${draftPartial ? 'active-pink' : ''}" data-toggle-partial>
              ${draftPartial ? '✓ ' : ''}Partial case (.)
            </button>
            <button type="button" class="chip-toggle" data-set-zero>Zero (0)</button>
            <button type="button" class="chip-toggle" data-clear-freezer>Blank</button>
          </div>
        </div>

        <div class="pop-footer">
          <span class="inline-hint">Press Enter to save</span>
          <button type="button" class="btn-primary" data-save-freezer>Done</button>
        </div>
      `;

      const input = popoverEl.querySelector('#freezerInput');
      const parseInputValue = (raw) => {
        const cleaned = raw.trim();
        if (!cleaned) {
          draftCases = null;
          draftPartial = false;
          return;
        }
        const hasDot = cleaned.includes('.');
        const digits = cleaned.replace(/[^0-9]/g, '');
        draftCases = digits === '' ? 0 : parseInt(digits, 10);
        draftPartial = hasDot;
      };

      const commitFreezer = () => {
        parseInputValue(input.value);
        if (draftCases !== item.freezerCases || draftPartial !== item.freezerPartial) {
          ctx.mutateOb(() => {
            const target = getItem(catId, itemId);
            if (!target) return;
            target.freezerCases = draftCases;
            target.freezerPartial = draftPartial;
            if (ctx.isViewingUpcomingWeek && ctx.isViewingUpcomingWeek()) {
              target.freezerManual = true;
            }
          });
        }
        ctx.closePopover();
      };

      popoverEl.querySelector('[data-close]').addEventListener('click', ctx.closePopover);
      popoverEl.querySelector('[data-save-freezer]').addEventListener('click', commitFreezer);

      for (const btn of popoverEl.querySelectorAll('[data-step]')) {
        btn.addEventListener('click', () => {
          parseInputValue(input.value);
          const delta = parseInt(btn.dataset.step, 10);
          draftCases = draftCases === null ? (delta > 0 ? 1 : 0) : Math.max(0, draftCases + delta);
          renderFreezerBody();
          popoverEl.querySelector('#freezerInput').focus();
        });
      }

      popoverEl.querySelector('[data-toggle-partial]').addEventListener('click', () => {
        parseInputValue(input.value);
        draftPartial = !draftPartial;
        if (draftPartial && draftCases === null) draftCases = 0;
        renderFreezerBody();
        popoverEl.querySelector('#freezerInput').focus();
      });

      popoverEl.querySelector('[data-set-zero]').addEventListener('click', () => {
        parseInputValue(input.value);
        draftCases = 0;
        renderFreezerBody();
        popoverEl.querySelector('#freezerInput').focus();
      });

      popoverEl.querySelector('[data-clear-freezer]').addEventListener('click', () => {
        draftCases = null;
        draftPartial = false;
        renderFreezerBody();
        popoverEl.querySelector('#freezerInput').focus();
      });

      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commitFreezer();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          ctx.closePopover();
        }
      });

      ctx.clampPopover();
    };

    renderFreezerBody();
    ctx.positionPopover(anchorEl);
    const input = popoverEl.querySelector('#freezerInput');
    input.focus();
    input.select();
  }

  function openItemPopover(catId, itemId, anchorEl) {
    if (!isUnlocked()) return;
    const item = getItem(catId, itemId);
    if (!item) return;

    const cat = getCategory(catId);
    const isPfg = Boolean(cat?.isPfg);
    const draft = JSON.parse(JSON.stringify(item));

    // Smart day auto-default when opening an unassigned item:
    // - 5 orange Wednesday items (6" Sub, House, Lincoln [not Slider], Red Cow, Willy) -> WED
    // - Items inside PFG / Separate Customer category -> PFG
    // - Everything else -> THURS
    let initialFocusSelector = null;
    if (!draft.orderSlot && !itemHasOrderSpec(item)) {
      draft.orderSlot = getDefaultOrderSlotForItem(draft, cat);
      if (!draft.useStandardPallets && !draft.useCaseCounts) {
        draft.useStandardPallets = true;
        draft.standardPallets = Math.max(1, draft.standardPallets || 1);
      }
      initialFocusSelector = draft.useStandardPallets ? '#stdPalletsInput' : '[data-case-idx="0"]';
    }

    const renderItemBody = (focusSelector = null) => {
      const state = getState();
      const orderColor = getOrderColorClass(draft.orderSlot);
      const day1Lbl = getOrderDayLabel(state, 'order1');
      const day2Lbl = getOrderDayLabel(state, 'order2');
      const dayPfgLbl = getOrderDayLabel(state, 'pfg');
      const pfgCat = state.categories.find((c) => c.isPfg);
      const pfgTitle = pfgCat?.title || 'PFG';
      const rawPfgDate = pfgCat?.shipDate || state.orders.pfg.shipDate || '';
      const pfgShip =
        dayPfgLbl && rawPfgDate
          ? `${dayPfgLbl} ${rawPfgDate}`
          : dayPfgLbl || rawPfgDate || 'Blue';

      const orderPickerHtml = `
          <div class="segment-group four-col">
            <button type="button" class="seg-btn ${draft.orderSlot === 'order1' ? 'active-orange' : ''}" data-slot="order1">
              <span>${escapeHtml(day1Lbl)}</span>
              <small>${escapeHtml(state.orders.order1.shipDate || day1Lbl)}</small>
            </button>
            <button type="button" class="seg-btn ${draft.orderSlot === 'order2' ? 'active-green' : ''}" data-slot="order2">
              <span>${escapeHtml(day2Lbl)}</span>
              <small>${escapeHtml(state.orders.order2.shipDate || day2Lbl)}</small>
            </button>
            <button type="button" class="seg-btn ${draft.orderSlot === 'pfg' ? 'active-blue' : ''}" data-slot="pfg">
              <span>${escapeHtml(pfgTitle)}</span>
              <small>${escapeHtml(pfgShip)}</small>
            </button>
            <button type="button" class="seg-btn ${!draft.orderSlot ? 'active-none' : ''}" data-slot="">
              <span>None</span>
              <small>No order</small>
            </button>
          </div>
        `;

      const caseChipsHtml = draft.caseCounts
        .map(
          (entry, idx) => `
            <div class="case-chip-item${entry.done ? ' is-done' : ''}">
              <button type="button" class="case-chip-check${entry.done ? ' is-checked' : ''}" data-toggle-case-done="${idx}" title="${entry.done ? 'Mark incomplete' : 'Mark complete'}" aria-pressed="${entry.done}">✓</button>
              <input type="number" min="1" max="999" class="case-chip-input ${orderColor}" data-case-idx="${idx}" value="${entry.cases || ''}" placeholder="cs" aria-label="Pallet ${idx + 1} case count" />
              <button type="button" class="case-chip-del" data-remove-case="${idx}" aria-label="Remove pallet">&times;</button>
            </div>
          `
        )
        .join('');

      const isHybrid = draft.useStandardPallets && draft.useCaseCounts;
      const isCircled = draft.useStandardPallets;

      const stdProgressHtml =
        draft.standardPallets === 1
          ? `
            <div class="pop-inline-row">
              <span class="pop-inline-label">Completed</span>
              <button type="button" class="chip-toggle compact ${draft.completedTallies >= 1 ? 'active-blue' : ''}" data-toggle-single-std>
                ${draft.completedTallies >= 1 ? '✓ Done' : 'Mark ✓'}
              </button>
            </div>
          `
          : `
            <div class="pop-inline-row">
              <span class="pop-inline-label">Completed (${draft.completedTallies}/${draft.standardPallets})</span>
              <div class="mini-stepper">
                <button type="button" class="mini-step-btn" data-tally-step="-1" aria-label="Decrease completed">−</button>
                <input type="number" min="0" max="99" id="stdTalliesInput" class="mini-step-input ink-tally" value="${draft.completedTallies}" aria-label="Completed tallies" />
                <button type="button" class="mini-step-btn" data-tally-step="1" aria-label="Increase completed">+</button>
              </div>
            </div>
          `;

      popoverEl.innerHTML = `
        <div class="pop-header compact">
          <div class="pop-title-edit-wrap">
            <input id="popItemName" type="text" class="pop-title-input" value="${escapeAttr(draft.name)}" placeholder="Product name" aria-label="Product Name" />
            <div class="pop-subtitle">${escapeHtml(cat?.title || '')}</div>
          </div>
          <button type="button" class="pop-close" data-close aria-label="Close">&times;</button>
        </div>

        <div class="pop-section compact">${orderPickerHtml}</div>

        ${
          draft.orderSlot
            ? `
          <div class="pop-section compact">
            <div class="pallet-card">
              <div class="pallet-card-top">
                <span class="pop-label">${isHybrid ? 'Standard + Case Pallets' : isCircled ? 'Standard Pallets' : 'Case Count Pallets'}</span>
                ${
                  isHybrid
                    ? ''
                    : `
                  <button type="button" class="circle-mode-btn ${isCircled ? `is-circled ${orderColor}` : ''}" data-toggle-circle-mode aria-pressed="${isCircled}">
                    <span class="circle-mode-icon" aria-hidden="true"></span>
                    <span>${isCircled ? 'Circled' : 'Case Count'}</span>
                  </button>
                `
                }
              </div>

              ${
                draft.useStandardPallets
                  ? `
                <div class="stepper-row">
                  <button type="button" class="step-btn" data-std-step="-1" aria-label="Decrease pallets">−</button>
                  <div class="pallet-num-wrap">
                    <input type="number" min="0" max="99" id="stdPalletsInput" class="pop-input center ${orderColor} is-circled-input" value="${draft.standardPallets}" aria-label="Standard pallets needed" />
                  </div>
                  <button type="button" class="step-btn" data-std-step="1" aria-label="Increase pallets">+</button>
                  ${isHybrid ? `<button type="button" class="case-chip-del" data-remove-std title="Remove standard pallets" aria-label="Remove standard pallets">&times;</button>` : ''}
                </div>
                ${stdProgressHtml}
                ${!draft.useCaseCounts ? `<button type="button" class="pop-link-btn" data-add-hybrid-cases>+ Also add a case-count pallet</button>` : ''}
              `
                  : ''
              }

              ${
                draft.useCaseCounts
                  ? `
                ${isHybrid ? `<div class="pallet-divider"></div>` : ''}
                <div class="case-chip-list">
                  ${caseChipsHtml}
                  <button type="button" class="add-case-btn" data-add-case>+ Pallet</button>
                </div>
              `
                  : ''
              }
            </div>
          </div>
        `
            : ''
        }

        <div class="pop-section compact">
          <div class="pop-inline-row">
            <span class="pop-inline-label">Working ahead</span>
            <div class="mini-stepper">
              <button type="button" class="mini-step-btn" data-ahead-step="-1" aria-label="Decrease working ahead">−</button>
              <input type="number" min="0" max="99" id="aheadTalliesInput" class="mini-step-input ink-ahead" value="${draft.aheadTallies}" aria-label="Working ahead pallets" />
              <button type="button" class="mini-step-btn" data-ahead-step="1" aria-label="Increase working ahead">+</button>
            </div>
          </div>
        </div>

        <div class="pop-section compact">
          <button type="button" class="btn-secondary" style="width:100%; display:inline-flex; align-items:center; justify-content:center; gap:6px; font-size:0.77rem;" data-open-cat-sort-org>
            <span>⇅ Reorganize ${escapeHtml(cat?.title || 'Category')} Default Sort…</span>
          </button>
        </div>

        <div class="pop-footer compact">
          <button type="button" class="btn-danger-ghost" data-delete-item>Delete</button>
          <button type="button" class="btn-primary" data-save-item>Save</button>
        </div>
      `;

      popoverEl.querySelector('[data-close]').addEventListener('click', ctx.closePopover);

      const nameInput = popoverEl.querySelector('#popItemName');
      nameInput.addEventListener('input', () => {
        draft.name = nameInput.value;
      });

      for (const slotBtn of popoverEl.querySelectorAll('[data-slot]')) {
        slotBtn.addEventListener('click', () => {
          const nextSlot = slotBtn.dataset.slot || null;
          draft.orderSlot = nextSlot;
          if (nextSlot && !draft.useStandardPallets && !draft.useCaseCounts) {
            draft.useStandardPallets = true;
            draft.standardPallets = Math.max(1, draft.standardPallets || 1);
            renderItemBody('#stdPalletsInput');
          } else {
            renderItemBody();
          }
        });
      }

      const circleModeBtn = popoverEl.querySelector('[data-toggle-circle-mode]');
      if (circleModeBtn) {
        circleModeBtn.addEventListener('click', () => {
          if (draft.useStandardPallets) {
            const typedVal = parseInt(popoverEl.querySelector('#stdPalletsInput')?.value, 10);
            draft.useStandardPallets = false;
            draft.useCaseCounts = true;
            if (draft.caseCounts.length === 0) {
              const carry = Number.isFinite(typedVal) && typedVal > 1 ? typedVal : 24;
              draft.caseCounts = [{ cases: carry, done: draft.completedTallies >= 1 && draft.standardPallets === 1 }];
            }
            renderItemBody('[data-case-idx="0"]');
          } else {
            draft.useCaseCounts = false;
            draft.useStandardPallets = true;
            draft.standardPallets = Math.max(1, draft.standardPallets || 1);
            renderItemBody('#stdPalletsInput');
          }
        });
      }

      const addHybridBtn = popoverEl.querySelector('[data-add-hybrid-cases]');
      if (addHybridBtn) {
        addHybridBtn.addEventListener('click', () => {
          draft.useCaseCounts = true;
          if (draft.caseCounts.length === 0) draft.caseCounts = [{ cases: 24, done: false }];
          renderItemBody('[data-case-idx="0"]');
        });
      }

      const removeStdBtn = popoverEl.querySelector('[data-remove-std]');
      if (removeStdBtn) {
        removeStdBtn.addEventListener('click', () => {
          draft.useStandardPallets = false;
          draft.completedTallies = 0;
          renderItemBody();
        });
      }

      const syncStdCompletion = (prevTallies, prevTarget) => {
        if (!draft.useStandardPallets) return;
        if (draft.completedTallies >= draft.standardPallets) {
          draft.completed = true;
        } else if (prevTallies >= prevTarget && draft.completedTallies < draft.standardPallets) {
          draft.completed = false;
        }
      };

      const stdInput = popoverEl.querySelector('#stdPalletsInput');
      if (stdInput) {
        stdInput.addEventListener('input', () => {
          const v = parseInt(stdInput.value, 10);
          if (Number.isFinite(v) && v >= 0) {
            const prevTarget = draft.standardPallets;
            draft.standardPallets = v;
            if (v >= 1) syncStdCompletion(draft.completedTallies, prevTarget);
          }
        });
      }

      for (const btn of popoverEl.querySelectorAll('[data-std-step]')) {
        btn.addEventListener('click', () => {
          const prevTarget = draft.standardPallets;
          const next = draft.standardPallets + parseInt(btn.dataset.stdStep, 10);
          if (next <= 0) {
            draft.useStandardPallets = false;
            draft.standardPallets = 1;
            draft.completedTallies = 0;
            draft.completed = false;
            if (!draft.useCaseCounts) draft.orderSlot = null;
            renderItemBody();
            return;
          }
          draft.standardPallets = next;
          syncStdCompletion(draft.completedTallies, prevTarget);
          renderItemBody();
        });
      }

      const singleStdBtn = popoverEl.querySelector('[data-toggle-single-std]');
      if (singleStdBtn) {
        singleStdBtn.addEventListener('click', () => {
          if (draft.completedTallies >= 1) {
            draft.completedTallies = 0;
            draft.completed = false;
          } else {
            draft.completedTallies = 1;
            draft.completed = true;
          }
          renderItemBody();
        });
      }

      const talliesInput = popoverEl.querySelector('#stdTalliesInput');
      if (talliesInput) {
        talliesInput.addEventListener('input', () => {
          const v = parseInt(talliesInput.value, 10);
          if (Number.isFinite(v) && v >= 0) {
            const prevTallies = draft.completedTallies;
            draft.completedTallies = v;
            syncStdCompletion(prevTallies, draft.standardPallets);
          }
        });
      }

      for (const btn of popoverEl.querySelectorAll('[data-tally-step]')) {
        btn.addEventListener('click', () => {
          const prevTallies = draft.completedTallies;
          draft.completedTallies = Math.max(0, draft.completedTallies + parseInt(btn.dataset.tallyStep, 10));
          syncStdCompletion(prevTallies, draft.standardPallets);
          renderItemBody();
        });
      }

      for (const chk of popoverEl.querySelectorAll('[data-toggle-case-done]')) {
        chk.addEventListener('click', () => {
          const idx = parseInt(chk.dataset.toggleCaseDone, 10);
          if (draft.caseCounts[idx]) {
            draft.caseCounts[idx].done = !draft.caseCounts[idx].done;
            renderItemBody();
          }
        });
      }

      for (const ci of popoverEl.querySelectorAll('[data-case-idx]')) {
        ci.addEventListener('input', () => {
          const idx = parseInt(ci.dataset.caseIdx, 10);
          const v = parseInt(ci.value, 10);
          if (Number.isFinite(v) && v > 0 && draft.caseCounts[idx]) {
            draft.caseCounts[idx].cases = v;
          }
        });
      }

      for (const rm of popoverEl.querySelectorAll('[data-remove-case]')) {
        rm.addEventListener('click', () => {
          const idx = parseInt(rm.dataset.removeCase, 10);
          draft.caseCounts.splice(idx, 1);
          if (draft.caseCounts.length === 0) {
            draft.useCaseCounts = false;
            if (!draft.useStandardPallets) {
              draft.orderSlot = null;
              draft.completedTallies = 0;
              draft.completed = false;
            }
          }
          renderItemBody();
        });
      }

      const addCaseBtn = popoverEl.querySelector('[data-add-case]');
      if (addCaseBtn) {
        addCaseBtn.addEventListener('click', () => {
          const last = draft.caseCounts[draft.caseCounts.length - 1]?.cases || 24;
          draft.caseCounts.push({ cases: last, done: false });
          renderItemBody(`[data-case-idx="${draft.caseCounts.length - 1}"]`);
        });
      }

      const aheadInput = popoverEl.querySelector('#aheadTalliesInput');
      if (aheadInput) {
        aheadInput.addEventListener('input', () => {
          const v = parseInt(aheadInput.value, 10);
          if (Number.isFinite(v) && v >= 0) draft.aheadTallies = v;
        });
      }
      for (const btn of popoverEl.querySelectorAll('[data-ahead-step]')) {
        btn.addEventListener('click', () => {
          draft.aheadTallies = Math.max(0, draft.aheadTallies + parseInt(btn.dataset.aheadStep, 10));
          renderItemBody();
        });
      }

      const openSortOrgBtn = popoverEl.querySelector('[data-open-cat-sort-org]');
      if (openSortOrgBtn) {
        openSortOrgBtn.addEventListener('click', () => {
          saveAndClose();
          openCategoryDefaultSortModal(catId, item.id);
        });
      }

      popoverEl.querySelector('[data-delete-item]').addEventListener('click', () => {
        const removedName = item.name || 'item';
        ctx.closePopover();
        if (ctx.deleteCatalogItem) {
          ctx.deleteCatalogItem('ob', catId, itemId, removedName);
        } else {
          ctx.mutateOb(() => {
            const s = getState();
            s.items[catId] = s.items[catId].filter((i) => i.id !== itemId);
          }, `Deleted "${removedName}"`);
        }
      });

      const saveAndClose = () => {
        draft.name = nameInput.value.trim() || item.name || 'Untitled';
        const liveStdInput = popoverEl.querySelector('#stdPalletsInput');
        if (draft.useStandardPallets && liveStdInput) {
          const parsedStd = parseInt(liveStdInput.value, 10);
          draft.standardPallets = Number.isFinite(parsedStd) ? parsedStd : 0;
        }
        const caseInputs = popoverEl.querySelectorAll('[data-case-idx]');
        if (draft.useCaseCounts && caseInputs.length > 0) {
          draft.caseCounts = Array.from(caseInputs)
            .map((el, idx) => {
              const c = parseInt(el.value, 10);
              return Number.isFinite(c) && c > 0
                ? { cases: c, done: Boolean(draft.caseCounts[idx]?.done) }
                : null;
            })
            .filter(Boolean);
          if (draft.caseCounts.length === 0) draft.useCaseCounts = false;
        }
        if (draft.useStandardPallets && (!Number.isFinite(draft.standardPallets) || draft.standardPallets <= 0)) {
          draft.useStandardPallets = false;
          draft.standardPallets = 1;
          draft.completedTallies = 0;
          draft.completed = false;
        }
        if (!draft.useStandardPallets && !draft.useCaseCounts) draft.orderSlot = null;
        if (!draft.orderSlot) {
          draft.useStandardPallets = false;
          draft.useCaseCounts = false;
          draft.completedTallies = 0;
          draft.completed = false;
        } else if (draft.useStandardPallets) {
          draft.completed = draft.completedTallies >= draft.standardPallets;
        }

        const normalized = normalizeObItem(draft, catId, isPfg);

        ctx.mutateOb(() => {
          const s = getState();
          const list = s.items[catId];
          const idx = list.findIndex((i) => i.id === itemId);
          if (idx !== -1) list[idx] = normalized;
          // Always keep active items sorted first-to-last on top and inactive items sorted first-to-last below
          s.items[catId] = sortObCategoryItemsByPo(
            s.items[catId] || [],
            getCategory(catId),
            itemHasOrderSpec
          );
        });
        ctx.closePopover();
      };

      popoverEl.querySelector('[data-save-item]').addEventListener('click', saveAndClose);
      popoverEl.onkeydown = (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          ctx.closePopover();
        } else if (e.key === 'Enter' && e.target.tagName === 'INPUT') {
          e.preventDefault();
          saveAndClose();
        }
      };

      ctx.clampPopover();
      if (focusSelector) {
        const el = popoverEl.querySelector(focusSelector);
        if (el) {
          el.focus();
          if (typeof el.select === 'function') el.select();
        }
      }
    };

    renderItemBody();
    ctx.positionPopover(anchorEl);
    if (initialFocusSelector) {
      const el = popoverEl.querySelector(initialFocusSelector);
      if (el) {
        el.focus();
        if (typeof el.select === 'function') el.select();
      }
    }
  }

  function openCategoryPopover(catId, anchorEl, defaultCol = 'left') {
    if (!isUnlocked()) return;
    const existing = catId ? getCategory(catId) : null;
    const isNew = !existing;

    const draft = existing
      ? { ...existing }
      : { id: uid('cat'), title: '', column: defaultCol, isPfg: false, shipDate: '' };

    const renderCategoryBody = () => {
      popoverEl.innerHTML = `
        <div class="pop-header">
          <div>
            <h3 class="pop-title">${isNew ? 'New Category' : `Edit ${escapeHtml(existing.title)}`}</h3>
            <div class="pop-subtitle">${isNew ? 'Add a section to Order Board' : 'Rename, move column, or change customer type'}</div>
          </div>
          <button type="button" class="pop-close" data-close aria-label="Close">&times;</button>
        </div>

        <div class="pop-section">
          <label class="pop-label" for="catTitleInput">Category Name</label>
          <input id="catTitleInput" type="text" class="pop-input" value="${escapeAttr(draft.title)}" placeholder="e.g. Pastries, Wholesale, PFG…" autocomplete="off" />
        </div>

        <div class="pop-section">
          <span class="pop-label">Column Placement</span>
          <div class="segment-group two-col">
            <button type="button" class="seg-btn ${draft.column === 'left' ? 'active-none' : ''}" data-cat-col="left">
              <span>Left Column</span>
              <small>← Left side</small>
            </button>
            <button type="button" class="seg-btn ${draft.column === 'right' ? 'active-none' : ''}" data-cat-col="right">
              <span>Right Column</span>
              <small>Right side →</small>
            </button>
          </div>
        </div>

        <div class="pop-section">
          <div class="toggle-card ${draft.isPfg ? 'is-on' : ''}">
            <label class="toggle-row">
              <div>
                <div class="toggle-row-title">
                  <span class="swatch"></span>
                  <span>Separate Customer + Ship Date</span>
                </div>
                <div class="toggle-row-sub">Like PFG: blue color coding &amp; own ship date</div>
              </div>
              <input type="checkbox" class="switch" id="toggleCatPfg" ${draft.isPfg ? 'checked' : ''} />
            </label>
            ${
              draft.isPfg
                ? `
              <div class="toggle-body">
                <label class="pop-label" for="catShipDateInput">Shipping Date</label>
                <input id="catShipDateInput" type="text" class="pop-input center ink-blue" value="${escapeAttr(draft.shipDate)}" placeholder="e.g. 12-8" autocomplete="off" />
              </div>
            `
                : ''
            }
          </div>
        </div>

        <div class="pop-footer">
          ${
            !isNew && getState().categories.length > 1
              ? '<button type="button" class="btn-danger-ghost" data-delete-cat>Delete category</button>'
              : '<span></span>'
          }
          <button type="button" class="btn-primary" data-save-cat>${isNew ? 'Create' : 'Save'}</button>
        </div>
      `;

      popoverEl.querySelector('[data-close]').addEventListener('click', ctx.closePopover);

      const titleInput = popoverEl.querySelector('#catTitleInput');
      titleInput.addEventListener('input', () => {
        draft.title = titleInput.value;
      });

      for (const btn of popoverEl.querySelectorAll('[data-cat-col]')) {
        btn.addEventListener('click', () => {
          draft.column = btn.dataset.catCol === 'right' ? 'right' : 'left';
          renderCategoryBody();
        });
      }

      const pfgToggle = popoverEl.querySelector('#toggleCatPfg');
      pfgToggle.addEventListener('change', () => {
        draft.isPfg = pfgToggle.checked;
        renderCategoryBody();
      });

      const dateInput = popoverEl.querySelector('#catShipDateInput');
      if (dateInput) {
        dateInput.addEventListener('input', () => {
          draft.shipDate = dateInput.value;
        });
      }

      const delBtn = popoverEl.querySelector('[data-delete-cat]');
      if (delBtn) {
        delBtn.addEventListener('click', () => {
          const removedTitle = existing.title;
          ctx.closePopover();
          ctx.mutateOb(() => {
            const s = getState();
            s.categories = s.categories.filter((c) => c.id !== existing.id);
            delete s.items[existing.id];
          }, `Deleted "${removedTitle}" category`);
        });
      }

      const saveCat = () => {
        const nextTitle = titleInput.value.trim();
        if (!nextTitle) {
          titleInput.focus();
          return;
        }
        draft.title = nextTitle;
        if (dateInput) draft.shipDate = dateInput.value.trim();

        if (isNew) {
          const created = normalizeObCategory(draft);
          ctx.mutateOb(() => {
            const s = getState();
            s.categories.push(created);
            s.items[created.id] = [];
          }, `Added "${created.title}" category`);
        } else {
          ctx.mutateOb(() => {
            const s = getState();
            const target = getCategory(existing.id);
            if (!target) return;
            const wasPfg = target.isPfg;
            target.title = draft.title;
            target.column = draft.column;
            target.isPfg = draft.isPfg;
            target.shipDate = draft.shipDate;
            if (target.id === 'pfg') s.orders.pfg.shipDate = draft.shipDate;
            if (wasPfg !== draft.isPfg) {
              s.items[target.id] = (s.items[target.id] || []).map((it) =>
                normalizeObItem(it, target.id, draft.isPfg)
              );
            }
          });
        }
        ctx.closePopover();
      };

      popoverEl.querySelector('[data-save-cat]').addEventListener('click', saveCat);
      popoverEl.onkeydown = (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          ctx.closePopover();
        } else if (e.key === 'Enter' && e.target.tagName === 'INPUT') {
          e.preventDefault();
          saveCat();
        }
      };

      ctx.clampPopover();
    };

    renderCategoryBody();
    ctx.positionPopover(anchorEl);
    const input = popoverEl.querySelector('#catTitleInput');
    input.focus();
    input.select();
  }

  function openClearOrderPopover(slot, anchorEl) {
    if (!isUnlocked()) return;
    const state = getState();
    const pfgCat = state.categories.find((c) => c.isPfg);
    const day1Lbl = getOrderDayLabel(state, 'order1');
    const day2Lbl = getOrderDayLabel(state, 'order2');
    const dayPfgLbl = getOrderDayLabel(state, 'pfg');
    const orderTitle =
      slot === 'order1'
        ? `${day1Lbl} (${state.orders.order1.shipDate || 'Order 1'}${state.orders.order1.poNumber ? ' · PO ' + state.orders.order1.poNumber : ''})`
        : slot === 'order2'
          ? `${day2Lbl} (${state.orders.order2.shipDate || 'Order 2'}${state.orders.order2.poNumber ? ' · PO ' + state.orders.order2.poNumber : ''})`
          : `${pfgCat?.title || 'PFG'}${dayPfgLbl || pfgCat?.shipDate || state.orders.pfg.shipDate ? ' (' + [dayPfgLbl, pfgCat?.shipDate || state.orders.pfg.shipDate].filter(Boolean).join(' ') + ')' : ''}`;

    let matchingItems = 0;
    let aheadCount = 0;
    for (const cat of state.categories) {
      for (const item of state.items[cat.id] || []) {
        if (item.orderSlot === slot) {
          matchingItems += 1;
          if (item.aheadTallies > 0) aheadCount += 1;
        }
      }
    }

    popoverEl.innerHTML = `
      <div class="pop-header">
        <div>
          <h3 class="pop-title">Clear ${escapeHtml(orderTitle)}?</h3>
          <div class="pop-subtitle">${matchingItems} item${matchingItems === 1 ? '' : 's'} currently in this order</div>
        </div>
        <button type="button" class="pop-close" data-close aria-label="Close">&times;</button>
      </div>

      <div class="pop-section">
        <div class="inline-hint" style="line-height:1.45;">
          Clears pallet counts, tally marks, and checkmarks so you can enter next week's numbers.<br/>
          <strong>Product names and freezer cases stay untouched.</strong>
        </div>
      </div>

      <div class="pop-section">
        <label class="clear-opt-row">
          <input type="checkbox" id="snapBeforeClearChk" />
          <span>Save a snapshot before clearing</span>
        </label>
        ${
          aheadCount > 0
            ? `<label class="clear-opt-row">
                <input type="checkbox" id="clearAheadChk" />
                <span>Also clear working-ahead pallets (${aheadCount} item${aheadCount === 1 ? '' : 's'})</span>
              </label>`
            : ''
        }
        <label class="clear-opt-row">
          <input type="checkbox" id="clearHeaderChk" />
          <span>Also clear ${slot === 'pfg' ? 'Ship date' : 'Ship date &amp; PO #'}</span>
        </label>
      </div>

      <div class="pop-footer">
        <button type="button" class="btn-secondary" data-close>Cancel</button>
        <button type="button" class="btn-danger-solid" data-confirm-clear ${matchingItems === 0 ? 'disabled' : ''}>Clear pallets</button>
      </div>
    `;

    for (const closeBtn of popoverEl.querySelectorAll('[data-close]')) {
      closeBtn.addEventListener('click', ctx.closePopover);
    }

    popoverEl.querySelector('[data-confirm-clear]').addEventListener('click', () => {
      const snapFirst = Boolean(popoverEl.querySelector('#snapBeforeClearChk')?.checked);
      const clearAhead = Boolean(popoverEl.querySelector('#clearAheadChk')?.checked);
      const clearHeader = Boolean(popoverEl.querySelector('#clearHeaderChk')?.checked);
      ctx.closePopover();

      if (snapFirst) {
        ctx.captureSnapshot(`Before clearing ${orderTitle}`, true);
      }

      ctx.mutateOb(() => {
        const s = getState();
        for (const cat of s.categories) {
          let touched = false;
          for (const item of s.items[cat.id] || []) {
            if (item.orderSlot === slot) {
              touched = true;
              item.orderSlot = null;
              item.useStandardPallets = false;
              item.standardPallets = 1;
              item.useCaseCounts = false;
              item.caseCounts = [];
              item.completedTallies = 0;
              item.completed = false;
              if (clearAhead) item.aheadTallies = 0;
            }
          }
          if (touched) {
            s.items[cat.id] = sortObCategoryItemsByPo(
              s.items[cat.id] || [],
              cat,
              itemHasOrderSpec
            );
          }
        }
        if (clearHeader) {
          if (slot === 'order1' || slot === 'order2') {
            s.orders[slot].shipDate = '';
            s.orders[slot].poNumber = '';
          } else if (slot === 'pfg') {
            s.orders.pfg.shipDate = '';
            s.orders.pfg.dayLabel = 'TUES';
            for (const cat of s.categories) {
              if (cat.isPfg) cat.shipDate = '';
            }
          }
        }
      }, `Cleared ${matchingItems} item${matchingItems === 1 ? '' : 's'} from ${orderTitle}`);
      if (clearHeader && slot === 'order2' && ctx.updateLinkedOrder2Header) {
        ctx.updateLinkedOrder2Header({ shipDate: '', poNumber: '' });
      }
    });

    popoverEl.onkeydown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        ctx.closePopover();
      }
    };

    ctx.positionPopover(anchorEl);
  }

  // ---------- Drag-and-Drop ----------
  function moveCategoryToColumn(catId, targetCol) {
    if (!isUnlocked()) return;
    const cat = getCategory(catId);
    if (!cat || cat.column === targetCol) return;
    ctx.mutateOb(() => {
      const s = getState();
      const idx = s.categories.findIndex((c) => c.id === catId);
      if (idx === -1) return;
      const [moved] = s.categories.splice(idx, 1);
      moved.column = targetCol;
      s.categories.push(moved);
    }, `Moved "${cat.title}" to ${targetCol} column`);
  }

  function nudgeCategoryInColumn(catId, delta) {
    if (!isUnlocked()) return;
    const cat = getCategory(catId);
    if (!cat) return;
    const s = getState();
    const sameCol = s.categories.filter((c) => c.column === cat.column);
    const pos = sameCol.findIndex((c) => c.id === catId);
    const nextPos = pos + delta;
    if (nextPos < 0 || nextPos >= sameCol.length) return;
    ctx.mutateOb(() => {
      const stateNow = getState();
      const reorderedCol = [...sameCol];
      const [moved] = reorderedCol.splice(pos, 1);
      reorderedCol.splice(nextPos, 0, moved);
      const otherCol = stateNow.categories.filter((c) => c.column !== cat.column);
      stateNow.categories = cat.column === 'left' ? [...reorderedCol, ...otherCol] : [...otherCol, ...reorderedCol];
    });
  }

  function startCategoryDrag(e, catId, sectionEl) {
    if (!isUnlocked()) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    ctx.closePopover();

    const leftZone = leftColEl.querySelector('.category-dropzone');
    const rightZone = rightColEl.querySelector('.category-dropzone');
    if (!leftZone || !rightZone) return;

    const rect = sectionEl.getBoundingClientRect();
    const offsetX = e.clientX - rect.left;
    const offsetY = e.clientY - rect.top;

    const initialOrderKey = getState().categories.map((c) => `${c.column}:${c.id}`).join('|');

    const ghost = sectionEl.cloneNode(true);
    ghost.classList.add('cat-drag-ghost');
    ghost.style.width = `${rect.width}px`;
    ghost.style.left = `${rect.left}px`;
    ghost.style.top = `${rect.top}px`;
    document.body.appendChild(ghost);

    sectionEl.classList.add('is-cat-placeholder');
    document.body.classList.add('is-reordering');
    isDragging = true;

    const animateCards = (mutateDom) => {
      const cards = Array.from(document.querySelectorAll('#orderPane .category-section')).filter((el) => el !== sectionEl);
      const before = new Map(cards.map((el) => [el, el.getBoundingClientRect()]));
      mutateDom();
      for (const el of cards) {
        const prev = before.get(el);
        const next = el.getBoundingClientRect();
        const dx = prev.left - next.left;
        const dy = prev.top - next.top;
        if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
          el.style.transition = 'none';
          el.style.transform = `translate(${dx}px, ${dy}px)`;
          el.getBoundingClientRect();
          el.style.transition = 'transform 160ms cubic-bezier(0.2, 0.8, 0.2, 1)';
          el.style.transform = '';
        }
      }
    };

    const onMove = (ev) => {
      ghost.style.left = `${ev.clientX - offsetX}px`;
      ghost.style.top = `${ev.clientY - offsetY}px`;

      const leftRect = leftZone.getBoundingClientRect();
      const rightRect = rightZone.getBoundingClientRect();
      const isSingleCol = Math.abs(leftRect.left - rightRect.left) < 40;

      let targetZone = sectionEl.parentElement;
      if (isSingleCol) {
        const splitY = (leftRect.bottom + rightRect.top) / 2;
        targetZone = ev.clientY <= splitY ? leftZone : rightZone;
      } else {
        const splitX = (leftRect.right + rightRect.left) / 2;
        targetZone = ev.clientX <= splitX ? leftZone : rightZone;
      }

      const siblings = Array.from(targetZone.children).filter((el) => el !== sectionEl);
      let insertBeforeEl = null;
      for (const sib of siblings) {
        const sRect = sib.getBoundingClientRect();
        if (ev.clientY < sRect.top + sRect.height / 2) {
          insertBeforeEl = sib;
          break;
        }
      }

      if (sectionEl.parentElement !== targetZone || sectionEl.nextElementSibling !== insertBeforeEl) {
        animateCards(() => targetZone.insertBefore(sectionEl, insertBeforeEl));
      }
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);

      const newLeftIds = Array.from(leftZone.querySelectorAll('.category-section')).map((el) => el.dataset.category);
      const newRightIds = Array.from(rightZone.querySelectorAll('.category-section')).map((el) => el.dataset.category);

      sectionEl.classList.remove('is-cat-placeholder');
      for (const el of document.querySelectorAll('#orderPane .category-section')) {
        el.style.transition = '';
        el.style.transform = '';
      }
      ghost.remove();
      document.body.classList.remove('is-reordering');
      isDragging = false;

      const byId = new Map(getState().categories.map((c) => [c.id, c]));
      const nextCategories = [
        ...newLeftIds.map((id) => ({ ...byId.get(id), column: 'left' })),
        ...newRightIds.map((id) => ({ ...byId.get(id), column: 'right' })),
      ];
      const nextOrderKey = nextCategories.map((c) => `${c.column}:${c.id}`).join('|');

      if (nextOrderKey !== initialOrderKey) {
        ctx.mutateOb(() => {
          getState().categories = nextCategories;
        });
      } else {
        ctx.onInteractionSettled();
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }

  function openCategoryDefaultSortModal(catId, highlightItemId = null) {
    if (!isUnlocked() || !ctx.openSortOrganizerModal) return;
    const cat = getCategory(catId);
    if (!cat) return;
    const state = getState();
    const list = state.items[catId] || [];
    const day1 = getOrderDayLabel(state, 'order1');
    const day2 = getOrderDayLabel(state, 'order2');
    const pfgTitle = state.categories.find((c) => c.isPfg)?.title || 'PFG';

    ctx.openSortOrganizerModal({
      title: `Default Sort — ${cat.title}`,
      subtitle: `Drag items (or use ↑ / ↓) to set their permanent default sort order in ${cat.title} whether active or inactive.`,
      items: list,
      category: cat,
      highlightItemId,
      getItemTag: (it) => {
        if (!itemHasOrderSpec(it) || !it.orderSlot) return null;
        if (it.orderSlot === 'order1') return { text: day1, colorClass: 'tag-orange' };
        if (it.orderSlot === 'order2') return { text: day2, colorClass: 'tag-green' };
        return { text: pfgTitle, colorClass: 'tag-blue' };
      },
      onSaveOrder: (orderedIds) => {
        const rankById = new Map(orderedIds.map((id, idx) => [id, (idx + 1) * 10]));
        ctx.mutateOb(() => {
          const s = getState();
          const curList = s.items[catId] || [];
          for (const it of curList) {
            if (rankById.has(it.id)) it.pinnedRank = rankById.get(it.id);
          }
          s.items[catId] = sortObCategoryItemsByPo(curList, getCategory(catId), itemHasOrderSpec);
        }, `Saved default sort for ${cat.title}`);
        if (ctx.reSortObCategoryAllWeeks) ctx.reSortObCategoryAllWeeks(catId);
      },
    });
  }

  function reorderGroupItems(catId, orderedGroupIds, isInactiveGroup) {
    if (!isUnlocked()) return;
    ctx.mutateOb(() => {
      const list = getState().items[catId] || [];
      const byId = new Map(list.map((i) => [i.id, i]));
      const activeGroup = list.filter((i) => itemHasOrderSpec(i));
      const inactiveGroup = list.filter((i) => !itemHasOrderSpec(i));
      const reordered = orderedGroupIds.map((id) => byId.get(id)).filter(Boolean);
      getState().items[catId] = isInactiveGroup
        ? [...activeGroup, ...reordered]
        : [...reordered, ...inactiveGroup];
    });
  }

  function startPointerDrag(e, catId, itemId, rowEl) {
    if (!isUnlocked()) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    ctx.closePopover();

    const listEl = rowEl.closest('.item-list');
    const initialRows = Array.from(listEl.querySelectorAll('.ob-item-row'));
    const fromIndex = initialRows.indexOf(rowEl);
    if (fromIndex === -1 || initialRows.length < 2) return;

    const rect = rowEl.getBoundingClientRect();
    const listRect = listEl.getBoundingClientRect();
    const offsetY = e.clientY - rect.top;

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
      const siblings = Array.from(listEl.children).filter((el) => el !== rowEl);
      const beforeTops = new Map(siblings.map((el) => [el, el.getBoundingClientRect().top]));
      mutateDom();
      for (const el of siblings) {
        const prevTop = beforeTops.get(el);
        const nextTop = el.getBoundingClientRect().top;
        const deltaY = prevTop - nextTop;
        if (Math.abs(deltaY) > 0.5) {
          el.style.transition = 'none';
          el.style.transform = `translateY(${deltaY}px)`;
          el.getBoundingClientRect();
          el.style.transition = 'transform 140ms cubic-bezier(0.2, 0.8, 0.2, 1)';
          el.style.transform = '';
        }
      }
    };

    const onMove = (ev) => {
      const minTop = listRect.top - 12;
      const maxTop = listRect.bottom - rect.height + 12;
      const clampedTop = Math.max(minTop, Math.min(maxTop, ev.clientY - offsetY));
      ghost.style.top = `${clampedTop}px`;

      const ghostMidY = clampedTop + rect.height / 2;

      let prev = rowEl.previousElementSibling;
      while (prev) {
        const pRect = prev.getBoundingClientRect();
        if (ghostMidY < pRect.top + pRect.height / 2) {
          const targetPrev = prev;
          animateShift(() => listEl.insertBefore(rowEl, targetPrev));
          prev = rowEl.previousElementSibling;
        } else {
          break;
        }
      }

      let next = rowEl.nextElementSibling;
      while (next) {
        const nRect = next.getBoundingClientRect();
        if (ghostMidY > nRect.top + nRect.height / 2) {
          const targetNext = next;
          animateShift(() => listEl.insertBefore(rowEl, targetNext.nextElementSibling));
          next = rowEl.nextElementSibling;
        } else {
          break;
        }
      }
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);

      const finalIndex = Array.from(listEl.children).indexOf(rowEl);
      rowEl.classList.remove('is-placeholder');
      for (const el of listEl.children) {
        el.style.transition = '';
        el.style.transform = '';
      }
      ghost.remove();
      document.body.classList.remove('is-reordering');
      isDragging = false;

      if (finalIndex !== -1 && finalIndex !== fromIndex) {
        const orderedGroupIds = Array.from(listEl.querySelectorAll('.ob-item-row')).map(
          (el) => el.dataset.itemId
        );
        const draggedItem = getItem(catId, itemId);
        const isInactiveGroup =
          listEl.classList.contains('inactive-item-list') ||
          (draggedItem ? !itemHasOrderSpec(draggedItem) : false);
        reorderGroupItems(catId, orderedGroupIds, isInactiveGroup);
      } else {
        ctx.onInteractionSettled();
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }

  // ---------- Bind Header Events ----------
  function bindHeaderInput(inputEl, orderKey, fieldKey) {
    let before = '';
    inputEl.addEventListener('focus', () => {
      before = getState().orders[orderKey][fieldKey];
    });
    inputEl.addEventListener('input', () => {
      if (!isUnlocked()) return;
      if (orderKey === 'order2' && ctx.previewLinkedOrder2Header) {
        ctx.previewLinkedOrder2Header({
          source: 'ob',
          ...(fieldKey === 'shipDate'
            ? { shipDate: inputEl.value }
            : { poNumber: inputEl.value }),
        });
      }
    });
    inputEl.addEventListener('change', () => {
      if (!isUnlocked()) {
        inputEl.value = getState().orders[orderKey][fieldKey];
        return;
      }
      const val = inputEl.value.trim();
      if (orderKey === 'order2' && ctx.updateLinkedOrder2Header) {
        if (val !== before) {
          ctx.updateLinkedOrder2Header(
            fieldKey === 'shipDate' ? { shipDate: val } : { poNumber: val }
          );
        }
        return;
      }
      if (val !== before) {
        ctx.mutateOb(() => {
          getState().orders[orderKey][fieldKey] = val;
        });
      }
    });
    inputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') inputEl.blur();
    });
  }

  function bindDayLabelInput(inputEl, orderKey, fallbackDay = '') {
    if (!inputEl) return;
    let before = '';
    inputEl.addEventListener('focus', () => {
      before = getOrderDayLabel(getState(), orderKey);
      queueMicrotask(() => inputEl.select());
    });
    inputEl.addEventListener('change', () => {
      if (!isUnlocked()) {
        inputEl.value = getOrderDayLabel(getState(), orderKey);
        return;
      }
      const cleaned = inputEl.value.trim().toUpperCase().slice(0, 8);
      const nextVal = cleaned || fallbackDay;
      inputEl.value = nextVal;
      if (nextVal !== before) {
        ctx.mutateOb(() => {
          getState().orders[orderKey].dayLabel = nextVal;
        });
      }
    });
    inputEl.addEventListener('blur', () => {
      if (!inputEl.value.trim() && fallbackDay) {
        inputEl.value = fallbackDay;
      }
    });
    inputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') inputEl.blur();
    });
  }

  bindDayLabelInput(order1DayInput, 'order1', 'WED');
  bindDayLabelInput(order2DayInput, 'order2', 'THURS');
  bindDayLabelInput(pfgDayInput, 'pfg', 'TUES');
  bindHeaderInput(order1ShipInput, 'order1', 'shipDate');
  bindHeaderInput(order1PoInput, 'order1', 'poNumber');
  bindHeaderInput(order2ShipInput, 'order2', 'shipDate');
  bindHeaderInput(order2PoInput, 'order2', 'poNumber');

  {
    let beforePfg = '';
    pfgShipInput.addEventListener('focus', () => {
      beforePfg = pfgShipInput.value;
    });
    pfgShipInput.addEventListener('change', () => {
      if (!isUnlocked()) return;
      const val = pfgShipInput.value.trim();
      if (val !== beforePfg) {
        ctx.mutateOb(() => {
          const s = getState();
          s.orders.pfg.shipDate = val;
          const pfgCat = s.categories.find((c) => c.isPfg);
          if (pfgCat) pfgCat.shipDate = val;
        });
      }
    });
    pfgShipInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') pfgShipInput.blur();
    });
  }

  if (sortPoBtn) {
    sortPoBtn.addEventListener('click', () => {
      if (!isUnlocked()) return;
      ctx.mutateOb(() => {
        const s = getState();
        for (const cat of s.categories) {
          s.items[cat.id] = sortObCategoryItemsByPo(
            s.items[cat.id] || [],
            cat,
            itemHasOrderSpec
          );
        }
      }, 'Restored default sort order on Order Board');
    });
  }

  for (const btn of document.querySelectorAll('[data-ob-filter-btn]')) {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const slot = btn.dataset.obFilterBtn;
      activeOrderHighlight = activeOrderHighlight === slot ? null : slot;
      render();
    });
  }

  for (const chip of document.querySelectorAll('[data-ob-order-filter]')) {
    chip.addEventListener('click', (e) => {
      if (e.target.closest('input, button, a')) return;
      const slot = chip.dataset.obOrderFilter;
      activeOrderHighlight = activeOrderHighlight === slot ? null : slot;
      render();
    });
  }

  for (const clearBtn of document.querySelectorAll('[data-ob-clear-order]')) {
    clearBtn.addEventListener('click', () => {
      openClearOrderPopover(clearBtn.dataset.obClearOrder, clearBtn);
    });
  }

  return {
    render,
    clearOrderHighlight: () => {
      if (activeOrderHighlight !== null) {
        activeOrderHighlight = null;
        render();
      }
    },
    isBusy: () => Boolean(isDragging || editingNameKey || editingCategoryId),
    resetTransientEditing: () => {
      editingNameKey = null;
      editingCategoryId = null;
    },
  };
}

// ==========================================================================
// PURE READ-ONLY SNAPSHOT RENDERER FOR ORDER BOARD
// (Zero event handlers that touch live state!)
// ==========================================================================

export function renderOrderBoardSnapshotPane(obState, filter = 'all') {
  const pane = document.createElement('section');
  pane.className = 'snap-pane-card';
  pane.setAttribute('aria-label', 'Order Board snapshot');

  const pfgCat = (obState.categories || []).find((c) => c.isPfg);
  const pfgLabel = pfgCat?.title || 'PFG';
  const pfgDay = getOrderDayLabel(obState, 'pfg');
  const pfgDate = pfgCat?.shipDate || obState.orders?.pfg?.shipDate || '—';
  const wedLbl = getOrderDayLabel(obState, 'order1');
  const thuLbl = getOrderDayLabel(obState, 'order2');

  const header = document.createElement('div');
  header.className = 'snap-pane-header';
  header.innerHTML = `
    <div class="pane-title-tag">
      <span class="pane-indicator indicator-blue"></span>
      <span class="pane-path">order-board (snapshot)</span>
    </div>
    <div class="snap-meta-badges">
      <span class="snap-order-badge badge-orange">USF ${escapeHtml(wedLbl)} ${escapeHtml(obState.orders?.order1?.shipDate || '—')}${obState.orders?.order1?.poNumber ? ' · PO ' + escapeHtml(obState.orders.order1.poNumber) : ''}</span>
      <span class="snap-order-badge badge-green">USF ${escapeHtml(thuLbl)} ${escapeHtml(obState.orders?.order2?.shipDate || '—')}${obState.orders?.order2?.poNumber ? ' · PO ' + escapeHtml(obState.orders.order2.poNumber) : ''}</span>
      <span class="snap-order-badge badge-blue">${escapeHtml(pfgLabel)}${pfgDay ? ' ' + escapeHtml(pfgDay) : ''} ${escapeHtml(pfgDate)}</span>
    </div>
  `;
  pane.appendChild(header);

  const body = document.createElement('div');
  body.className = 'pane-body';

  const cols = document.createElement('div');
  cols.className = 'ob-board-columns';

  const leftCol = document.createElement('div');
  leftCol.className = 'ob-board-col';
  const rightCol = document.createElement('div');
  rightCol.className = 'ob-board-col';

  for (const cat of obState.categories || []) {
    const section = document.createElement('section');
    section.className = 'category-section';

    const catHdr = document.createElement('div');
    catHdr.className = 'category-header';
    catHdr.innerHTML = `
      <div class="category-title-wrap">
        <span class="category-title-btn" style="cursor:default;">${escapeHtml(cat.title)}</span>
        ${cat.isPfg && (cat.shipDate || obState.orders?.pfg?.shipDate) ? `<span class="snap-order-badge badge-blue">${escapeHtml(cat.shipDate || obState.orders.pfg.shipDate)}</span>` : ''}
      </div>
    `;
    section.appendChild(catHdr);

    const list = document.createElement('div');
    list.className = 'item-list';

    for (const item of obState.items?.[cat.id] || []) {
      const row = document.createElement('div');
      row.className = 'snap-ob-row';
      if (!matchesObFilter(item, filter)) row.classList.add('is-dimmed');

      // Freezer count
      const frz = document.createElement('div');
      frz.className = 'freezer-btn';
      frz.style.cursor = 'default';
      if (item.freezerCases === null && !item.freezerPartial) {
        frz.classList.add('is-empty');
        frz.style.opacity = '0.28';
        frz.textContent = '—';
      } else {
        const wrapSpan = document.createElement('span');
        wrapSpan.className = 'freezer-num-wrap';
        const nSpan = document.createElement('span');
        nSpan.textContent = item.freezerCases === null ? '0' : String(item.freezerCases);
        wrapSpan.appendChild(nSpan);
        if (item.freezerPartial) {
          const dSpan = document.createElement('span');
          dSpan.className = 'freezer-partial-dot';
          dSpan.textContent = '.';
          wrapSpan.appendChild(dSpan);
        }
        frz.appendChild(wrapSpan);
      }
      row.appendChild(frz);

      // Name box
      const nameBox = document.createElement('div');
      nameBox.className = 'product-name-btn';
      nameBox.style.cursor = 'default';
      const hasSpec = itemHasOrderSpec(item);
      if (hasSpec && item.orderSlot) {
        nameBox.classList.add(`slot-${item.orderSlot}`);
      } else {
        nameBox.classList.add('is-unassigned');
      }
      nameBox.textContent = item.name || 'Untitled';
      row.appendChild(nameBox);

      // Marks
      const marks = document.createElement('div');
      marks.className = 'order-marks';
      const inkClass = getOrderColorClass(item.orderSlot);

      if (hasSpec) {
        if (item.useStandardPallets) {
          const cSpan = document.createElement('span');
          cSpan.className = `circled-num ${inkClass}`;
          cSpan.textContent = String(item.standardPallets);
          marks.appendChild(cSpan);

          const stdDone = item.completedTallies >= item.standardPallets;
          if (item.standardPallets > 1 && item.completedTallies > 0) {
            const tWrap = document.createElement('span');
            tWrap.className = 'tally-btn';
            tWrap.style.cursor = 'default';
            tWrap.appendChild(createTallySvg(item.completedTallies));
            marks.appendChild(tWrap);
          }
          if (stdDone) {
            const chk = document.createElement('span');
            chk.className = 'ob-check-badge is-checked';
            chk.appendChild(createCheckSvg());
            marks.appendChild(chk);
          }
        }

        if (item.useStandardPallets && item.useCaseCounts && item.caseCounts.length > 0) {
          const sep = document.createElement('span');
          sep.className = `spec-plus ${inkClass}`;
          sep.textContent = '+';
          marks.appendChild(sep);
        }

        if (item.useCaseCounts && item.caseCounts.length > 0) {
          const cg = document.createElement('div');
          cg.className = `case-pallets-group ${inkClass}`;
          for (const pallet of item.caseCounts) {
            const unit = document.createElement('div');
            unit.className = 'case-pallet-unit';
            const num = document.createElement('span');
            num.className = `case-pill-btn ${inkClass}`;
            num.style.cursor = 'default';
            num.textContent = String(pallet.cases);
            unit.appendChild(num);
            if (pallet.done) {
              const chk = document.createElement('span');
              chk.className = 'ob-check-badge case-check-btn is-checked';
              chk.appendChild(createCheckSvg());
              unit.appendChild(chk);
            }
            cg.appendChild(unit);
          }
          marks.appendChild(cg);
        }
      }

      if (item.aheadTallies > 0) {
        const ahead = document.createElement('span');
        ahead.className = 'ahead-btn';
        ahead.style.cursor = 'default';
        ahead.appendChild(createTallySvg(item.aheadTallies));
        const lbl = document.createElement('span');
        lbl.className = 'ahead-label';
        lbl.textContent = 'ahead';
        ahead.appendChild(lbl);
        marks.appendChild(ahead);
      }

      row.appendChild(marks);
      list.appendChild(row);
    }

    section.appendChild(list);
    if (cat.column === 'right') {
      rightCol.appendChild(section);
    } else {
      leftCol.appendChild(section);
    }
  }

  cols.appendChild(leftCol);
  cols.appendChild(rightCol);
  body.appendChild(cols);
  pane.appendChild(body);
  return pane;
}
