import {
  countDistinctMixedPallets,
  getOrderDayLabel,
  loadMpState,
  loadObState,
  loadUpcomingWeeksStore,
  normalizeMpState,
  normalizeObState,
  normalizeUpcomingWeeksStore,
  saveMpState,
  saveObState,
  saveUpcomingWeeksStore,
} from './data.js?v=10';
import { UnifiedSyncManager } from './sync.js?v=10';

const LEGACY_NAME_MAP = {
  'mult': 'Multigrain',
  'multigrain': 'Multigrain',
  'foc ½': 'Focaccia 1/2',
  'foc 1/2': 'Focaccia 1/2',
  'focaccia 1/2': 'Focaccia 1/2',
  'sourdo': 'Sourdough',
  'pullman': 'Sourdough Pullman',
  'homestyle': 'Homestyle Sourdough',
  'tono': 'Tono Focaccia',
  'thick cut': 'Thick Cut',
  'marble': 'Marble Rye',
  '2# brioche': '2# Brioche Loaf',
  'brownie': 'Crave Brownie',
  'coconut': 'Crave Coconut',
  'tower': 'Crave Tower',
  '6" almond': '6" Almond Cake',
  'chzcake': 'Cheesecake',
  'ind. chzcake': 'Ind. Cheesecake',
  'ind chzcake': 'Ind. Cheesecake',
  'tiramisu': 'Tiramisu',
  'sub': 'Sub Roll 6"',
  'willy': "Willy's",
  'muddy': 'Muddy Cow',
  'sesame': 'Muddy Cow Sesame',
  'wh. dinner': 'White Dinner Roll',
  'wh dinner': 'White Dinner Roll',
  'par hogi': 'Par Hoagie',
  'par hogie': 'Par Hoagie',
  'parker': 'Parkerhouse',
};

const PRINT_PREFS_PREFIX = 'order-pallets:pallet-print:v1:';
const THEME_KEY = 'order-pallets:theme:v1';
const VALID_SLOTS = ['order1', 'order2', 'pfg'];

function getInitialOrderSlot() {
  const params = new URLSearchParams(window.location.search);
  const raw = (params.get('order') || '').trim().toLowerCase();
  return VALID_SLOTS.includes(raw) ? raw : 'order2';
}

function expandItemName(rawName) {
  const clean = String(rawName || '').trim();
  const key = clean.replace(/\s+/g, ' ').toLowerCase();
  return LEGACY_NAME_MAP[key] || clean;
}

function parseMixedPalletCount(rawValue) {
  const cleaned = String(rawValue ?? '').trim();
  if (!/^\d+$/.test(cleaned)) return 0;
  const n = parseInt(cleaned, 10);
  return Number.isSafeInteger(n) && n >= 0 ? n : 0;
}

function getOrderedCategories(boardState) {
  const cats = Array.isArray(boardState.categories) ? boardState.categories : [];
  return [...cats.filter((c) => c.column !== 'right'), ...cats.filter((c) => c.column === 'right')];
}

const DAY_EXPANSIONS = {
  MON: 'Monday',
  TUE: 'Tuesday',
  TUES: 'Tuesday',
  WED: 'Wednesday',
  THU: 'Thursday',
  THUR: 'Thursday',
  THURS: 'Thursday',
  FRI: 'Friday',
  SAT: 'Saturday',
  SUN: 'Sunday',
};

function expandDaySubtitle(shortDay) {
  const clean = String(shortDay || '').trim().toUpperCase();
  if (!clean) return '';
  return `${DAY_EXPANSIONS[clean] || shortDay} Order`;
}

function getOrderMeta(boardState, slot) {
  const orders = boardState.orders || {};
  if (slot === 'order1') {
    const o = orders.order1 || {};
    const dayLbl = getOrderDayLabel(boardState, 'order1');
    return {
      slot,
      shortLabel: dayLbl,
      customer: 'US FOODS',
      subtitle: expandDaySubtitle(dayLbl),
      shipDate: (o.shipDate || '').trim(),
      boardPo: (o.poNumber || '').trim(),
    };
  }
  if (slot === 'pfg') {
    const o = orders.pfg || {};
    const pfgCat = (boardState.categories || []).find((c) => c.isPfg);
    const name = (pfgCat?.title || o.label || 'PFG').trim() || 'PFG';
    const dayLbl = getOrderDayLabel(boardState, 'pfg');
    const shipDate = (o.shipDate || pfgCat?.shipDate || '').trim();
    return {
      slot,
      shortLabel: dayLbl ? `${name} ${dayLbl}` : name,
      customer: name.toUpperCase(),
      subtitle: dayLbl ? expandDaySubtitle(dayLbl) : '',
      shipDate,
      boardPo: (o.poNumber || '').trim(),
    };
  }
  const o = orders.order2 || {};
  const dayLbl = getOrderDayLabel(boardState, 'order2');
  return {
    slot: 'order2',
    shortLabel: dayLbl,
    customer: 'US FOODS',
    subtitle: expandDaySubtitle(dayLbl),
    shipDate: (o.shipDate || '').trim(),
    boardPo: (o.poNumber || '').trim(),
  };
}

function getDraftStorageKey(slot, shipDate) {
  const datePart = (shipDate || 'nodate').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return `${PRINT_PREFS_PREFIX}${slot}:${datePart}`;
}

function loadPrintDraft(slot, shipDate) {
  try {
    const raw = localStorage.getItem(getDraftStorageKey(slot, shipDate));
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        const savedMixed = String(parsed.mixedPallet ?? '').trim();
        return {
          mixedPallet: /^\d+$/.test(savedMixed) ? savedMixed : '0',
          orderNum: parsed.orderNum ?? null,
        };
      }
    }
  } catch {}
  return { mixedPallet: '0', orderNum: null };
}

function savePrintDraft(slot, shipDate, draft) {
  try {
    localStorage.setItem(getDraftStorageKey(slot, shipDate), JSON.stringify(draft));
  } catch {}
}

let liveObState = loadObState();
let liveMpState = loadMpState();
let upcomingWeeksStore = loadUpcomingWeeksStore();
const requestedWeekId = (new URLSearchParams(window.location.search).get('week') || '').trim();

function resolveActiveStates() {
  if (requestedWeekId && requestedWeekId !== 'current') {
    const found = (upcomingWeeksStore.weeks || []).find((w) => w.id === requestedWeekId);
    if (found) {
      return { ob: found.orderBoard, mp: found.mixedPallets, isStaged: true };
    }
  }
  return { ob: liveObState, mp: liveMpState, isStaged: false };
}

let { ob: obState, mp: mpState, isStaged: isViewingStagedWeek } = resolveActiveStates();
let activeSlot = getInitialOrderSlot();
let currentWholeSubtotal = 0;

const sheetEl = document.querySelector('.sheet');
const palletTableEl = document.getElementById('palletTable');
const itemsBodyEl = document.getElementById('itemsBody');
const customerNameEl = document.getElementById('customerName');
const orderSubtitleEl = document.getElementById('orderSubtitle');
const shipDateDisplayEl = document.getElementById('shipDateDisplay');
const orderNumInput = document.getElementById('orderNumInput');
const mixedPalletInput = document.getElementById('mixedPalletInput');
const totalCountCell = document.getElementById('totalCountCell');
const totalHintEl = document.getElementById('totalHint');
const skuCountFooterEl = document.getElementById('skuCountFooter');
const sourceFooterEl = document.getElementById('sourceFooter');
const useBoardMixedBtn = document.getElementById('useBoardMixedBtn');
const themeToggleBtn = document.getElementById('themeToggleBtn');
const themeIconEl = document.getElementById('themeIcon');
const themeLabelEl = document.getElementById('themeLabel');
const metaThemeColorEl = document.getElementById('metaThemeColor');
const printBtn = document.getElementById('printBtn');
const syncBadgeEl = document.getElementById('syncBadge');
const syncDotEl = document.getElementById('syncDot');
const syncTextEl = document.getElementById('syncText');
const tabLabelOrder1El = document.getElementById('tabLabelOrder1');
const tabLabelOrder2El = document.getElementById('tabLabelOrder2');
const tabDateOrder1El = document.getElementById('tabDateOrder1');
const tabDateOrder2El = document.getElementById('tabDateOrder2');
const tabDatePfgEl = document.getElementById('tabDatePfg');
const tabLabelPfgEl = document.getElementById('tabLabelPfg');
const orderTabBtns = Array.from(document.querySelectorAll('[data-order-tab]'));

{
  try {
    const ns = new URLSearchParams(window.location.search).get('sandbox');
    const key = ns ? `order-pallets:edit-unlocked:v1:sandbox:${ns}` : 'order-pallets:edit-unlocked:v1';
    const isUnlocked =
      localStorage.getItem(key) === 'true' ||
      (!ns && localStorage.getItem('bakery-order-board:edit-unlocked:v1') === 'true');
    if (syncBadgeEl && !isUnlocked) syncBadgeEl.hidden = true;
  } catch {}
}

function applyTheme(theme) {
  const next = theme === 'flexoki-dark' ? 'flexoki-dark' : 'flexoki-light';
  document.documentElement.setAttribute('data-theme', next);
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch {}
  const isDark = next === 'flexoki-dark';
  if (metaThemeColorEl) metaThemeColorEl.setAttribute('content', isDark ? '#100F0F' : '#FFFCF0');
  if (themeLabelEl) themeLabelEl.textContent = isDark ? 'Flexoki Dark' : 'Flexoki Light';
  if (themeIconEl) {
    themeIconEl.innerHTML = isDark
      ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>'
      : '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>';
  }
}

if (themeToggleBtn) {
  themeToggleBtn.addEventListener('click', () => {
    const cur = document.documentElement.getAttribute('data-theme');
    applyTheme(cur === 'flexoki-dark' ? 'flexoki-light' : 'flexoki-dark');
  });
}
applyTheme(document.documentElement.getAttribute('data-theme') || 'flexoki-light');

function updateTotalsDisplay() {
  const mixed = parseMixedPalletCount(mixedPalletInput.value);
  totalCountCell.textContent = String(currentWholeSubtotal + mixed);
  totalHintEl.textContent = mixed > 0 ? `${currentWholeSubtotal} whole + ${mixed} mixed` : '';

  const detectedMixed = countDistinctMixedPallets(mpState);
  if (useBoardMixedBtn) {
    if (detectedMixed > 0 && String(detectedMixed) !== mixedPalletInput.value.trim()) {
      useBoardMixedBtn.hidden = false;
      useBoardMixedBtn.textContent = `Use ${detectedMixed} Mixed Pallets`;
    } else {
      useBoardMixedBtn.hidden = true;
    }
  }
}

function renderTabs() {
  const m1 = getOrderMeta(obState, 'order1');
  const m2 = getOrderMeta(obState, 'order2');
  const mp = getOrderMeta(obState, 'pfg');

  if (tabLabelOrder1El) tabLabelOrder1El.textContent = m1.shortLabel;
  if (tabLabelOrder2El) tabLabelOrder2El.textContent = m2.shortLabel;
  if (tabDateOrder1El) tabDateOrder1El.textContent = m1.shipDate ? ` ${m1.shipDate}` : '';
  if (tabDateOrder2El) tabDateOrder2El.textContent = m2.shipDate ? ` ${m2.shipDate}` : '';
  if (tabLabelPfgEl) tabLabelPfgEl.textContent = mp.shortLabel;
  if (tabDatePfgEl) tabDatePfgEl.textContent = mp.shipDate ? ` ${mp.shipDate}` : '';

  for (const btn of orderTabBtns) {
    const isAct = btn.dataset.orderTab === activeSlot;
    btn.classList.toggle('is-active', isAct);
    btn.setAttribute('aria-selected', isAct ? 'true' : 'false');
  }
}

function renderSheet({ preserveInputs = false } = {}) {
  renderTabs();
  if (sheetEl) sheetEl.dataset.orderTheme = activeSlot;

  const meta = getOrderMeta(obState, activeSlot);
  const draft = loadPrintDraft(activeSlot, meta.shipDate);

  document.title = `AGBS Freezer List — ${meta.shortLabel}${meta.shipDate ? ` (${meta.shipDate})` : ''}`;
  customerNameEl.textContent = meta.customer;
  orderSubtitleEl.textContent = meta.subtitle ? `• ${meta.subtitle}` : '';
  shipDateDisplayEl.textContent = meta.shipDate || '—';

  if (!preserveInputs || document.activeElement !== orderNumInput) {
    orderNumInput.value = draft.orderNum !== null ? draft.orderNum : meta.boardPo;
  }
  if (!preserveInputs || document.activeElement !== mixedPalletInput) {
    mixedPalletInput.value = draft.mixedPallet ?? '0';
  }

  // Collect flat list of matching whole-pallet items (no category divider rows)
  const orderedCats = getOrderedCategories(obState);
  let rows = [];
  let totalWhole = 0;

  for (const cat of orderedCats) {
    for (const item of obState.items?.[cat.id] || []) {
      if (item.orderSlot !== activeSlot) continue;
      const stdCount = item.useStandardPallets ? Math.max(0, parseInt(item.standardPallets, 10) || 0) : 0;
      const ccCount = item.useCaseCounts && Array.isArray(item.caseCounts) ? item.caseCounts.length : 0;
      const palletCount = stdCount + ccCount;
      if (palletCount <= 0) continue;

      rows.push({
        displayName: expandItemName(item.name),
        pallets: palletCount,
      });
      totalWhole += palletCount;
    }
  }

  // Sheet-specific ordering rules:
  // - WED (order1): Move Sub items (e.g., 6" Sub) to the top, keep all other items in board order
  // - THURS (order2, US Foods): Alphabetize items A -> Z
  if (activeSlot === 'order1') {
    const subs = rows.filter((r) => /\bsub\b/i.test(r.displayName));
    const others = rows.filter((r) => !/\bsub\b/i.test(r.displayName));
    rows = [...subs, ...others];
  } else if (activeSlot === 'order2') {
    rows.sort((a, b) =>
      a.displayName.localeCompare(b.displayName, undefined, { sensitivity: 'base', numeric: true })
    );
  }

  const totalSkus = rows.length;
  currentWholeSubtotal = totalWhole;
  itemsBodyEl.innerHTML = '';

  palletTableEl.classList.toggle('is-compact', totalSkus > 20 && totalSkus <= 25);
  palletTableEl.classList.toggle('is-dense', totalSkus > 25);

  if (rows.length === 0) {
    const tr = document.createElement('tr');
    tr.className = 'empty-row';
    const td = document.createElement('td');
    td.colSpan = 3;
    td.textContent = `No whole-pallet items assigned to ${meta.shortLabel} on the Order Board yet.`;
    tr.appendChild(td);
    itemsBodyEl.appendChild(tr);
  } else {
    for (const row of rows) {
      const tr = document.createElement('tr');

      const tdName = document.createElement('td');
      const nameSpan = document.createElement('span');
      nameSpan.className = 'item-name-text';
      nameSpan.textContent = row.displayName;
      tdName.appendChild(nameSpan);

      const tdQty = document.createElement('td');
      tdQty.className = 'qty-cell';
      tdQty.textContent = String(row.pallets);

      const tdChk = document.createElement('td');
      const chkWrap = document.createElement('div');
      chkWrap.className = 'check-cell';

      const box = document.createElement('span');
      box.className = 'check-box';
      box.setAttribute('aria-hidden', 'true');
      chkWrap.appendChild(box);

      tdChk.appendChild(chkWrap);
      tr.appendChild(tdName);
      tr.appendChild(tdQty);
      tr.appendChild(tdChk);
      itemsBodyEl.appendChild(tr);
    }
  }

  skuCountFooterEl.textContent = `${totalSkus} whole-pallet SKU${totalSkus === 1 ? '' : 's'}`;
  sourceFooterEl.textContent = `${isViewingStagedWeek ? 'Staged Upcoming Week • ' : ''}Order Board • ${meta.shortLabel}${meta.shipDate ? ` (${meta.shipDate})` : ''}`;
  updateTotalsDisplay();
}

for (const btn of orderTabBtns) {
  btn.addEventListener('click', () => {
    const next = btn.dataset.orderTab;
    if (!VALID_SLOTS.includes(next) || next === activeSlot) return;
    activeSlot = next;
    if (window.history?.replaceState) {
      const url = new URL(window.location.href);
      url.searchParams.set('order', activeSlot);
      window.history.replaceState({}, document.title, url.pathname + url.search);
    }
    renderSheet({ preserveInputs: false });
  });
}

orderNumInput.addEventListener('input', () => {
  const meta = getOrderMeta(obState, activeSlot);
  const draft = loadPrintDraft(activeSlot, meta.shipDate);
  draft.orderNum = orderNumInput.value;
  savePrintDraft(activeSlot, meta.shipDate, draft);
});

mixedPalletInput.addEventListener('focus', () => {
  queueMicrotask(() => mixedPalletInput.select());
});

mixedPalletInput.addEventListener('input', () => {
  const sanitized = mixedPalletInput.value.replace(/[^\d]/g, '');
  if (mixedPalletInput.value !== sanitized) mixedPalletInput.value = sanitized;
  const meta = getOrderMeta(obState, activeSlot);
  const draft = loadPrintDraft(activeSlot, meta.shipDate);
  draft.mixedPallet = sanitized === '' ? '0' : sanitized;
  savePrintDraft(activeSlot, meta.shipDate, draft);
  updateTotalsDisplay();
});

mixedPalletInput.addEventListener('blur', () => {
  if (!mixedPalletInput.value.trim()) {
    mixedPalletInput.value = '0';
    const meta = getOrderMeta(obState, activeSlot);
    const draft = loadPrintDraft(activeSlot, meta.shipDate);
    draft.mixedPallet = '0';
    savePrintDraft(activeSlot, meta.shipDate, draft);
    updateTotalsDisplay();
  }
});

if (useBoardMixedBtn) {
  useBoardMixedBtn.addEventListener('click', () => {
    const detected = countDistinctMixedPallets(mpState);
    if (detected <= 0) return;
    mixedPalletInput.value = String(detected);
    const meta = getOrderMeta(obState, activeSlot);
    const draft = loadPrintDraft(activeSlot, meta.shipDate);
    draft.mixedPallet = String(detected);
    savePrintDraft(activeSlot, meta.shipDate, draft);
    updateTotalsDisplay();
  });
}

printBtn.addEventListener('click', () => {
  window.print();
});

const syncManager = new UnifiedSyncManager({
  getObSharedState: () => null,
  getMpSharedState: () => null,
  getSnapshotsSharedState: () => null,
  getWeeksSharedState: () => null,
  onRemoteObState: (remoteData) => {
    liveObState = normalizeObState(remoteData);
    saveObState(liveObState);
    ({ ob: obState, mp: mpState, isStaged: isViewingStagedWeek } = resolveActiveStates());
    renderSheet({ preserveInputs: true });
  },
  onRemoteMpState: (remoteData) => {
    liveMpState = normalizeMpState(remoteData);
    saveMpState(liveMpState);
    ({ ob: obState, mp: mpState, isStaged: isViewingStagedWeek } = resolveActiveStates());
    updateTotalsDisplay();
  },
  onRemoteWeeks: (remoteWeeks) => {
    upcomingWeeksStore = normalizeUpcomingWeeksStore(remoteWeeks);
    saveUpcomingWeeksStore(upcomingWeeksStore);
    ({ ob: obState, mp: mpState, isStaged: isViewingStagedWeek } = resolveActiveStates());
    renderSheet({ preserveInputs: true });
  },
  onStatusChange: (info) => {
    syncDotEl.className = 'sync-dot';
    if (info.status === 'live') {
      syncDotEl.classList.add('is-live');
      syncTextEl.textContent = 'Live';
    } else if (info.status === 'connecting') {
      syncDotEl.classList.add('is-connecting');
      syncTextEl.textContent = 'Syncing…';
    } else if (info.status === 'local') {
      syncTextEl.textContent = 'Local';
    } else {
      syncDotEl.classList.add('is-error');
      syncTextEl.textContent = info.message || 'Offline';
    }
  },
});

window.addEventListener('pagehide', () => syncManager.disconnect());
syncManager.connect();
renderSheet({ preserveInputs: false });
