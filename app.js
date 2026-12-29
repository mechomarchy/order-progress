// ==========================================================================
// UNIFIED APP COORDINATOR: ORDER BOARD + MIXED PALLETS + MULTI-WEEK STAGING
// - Top View Switcher: Order Board | Split (OB Left, MP Right) | Mixed Pallets
// - Global All / Open Filter: Single top-bar control saved locally per computer
// - Multi-Week Workspaces: Current Live Week + Staged Upcoming Weeks (+ Next Week)
//   with live Freezer & leftover On Hand carryover + safe promotion rollover
// - Theme Toggle: Omarchy Flexoki Light <-> Flexoki Dark
// - Rolling 5-Snapshot Archive: Clock-cycle daily auto-snapshot + manual anytime
// - Unified PIN Lock (View read-only default), Unified Atomic Undo, Live Sync
// ==========================================================================

import {
  DEFAULT_EDIT_PIN,
  MAX_SNAPSHOTS,
  MAX_UPCOMING_WEEKS,
  buildPrevWeekIncompleteLookup,
  createSnapshotEntry,
  createUpcomingWeekEntry,
  formatWeekTabSummary,
  getActiveNamespace,
  getLocalDayKey,
  listOpenItemsSummary,
  loadMpState,
  loadObState,
  loadSnapshotStore,
  loadUpcomingWeeksStore,
  normalizeMpState,
  normalizeObState,
  normalizeSnapshotStore,
  normalizeUpcomingWeeksStore,
  saveMpState,
  saveObState,
  saveSnapshotStore,
  saveUpcomingWeeksStore,
  syncSharedPhysicalBackToCurrent,
  syncUpcomingWeeksInventory,
} from './data.js?v=12';
import {
  isMpItemActive,
  sortItemsByMasterOrder,
  sortMixedPalletsByPo,
  sortObCategoryItemsByPo,
} from './po-sort.js?v=12';
import {
  DEFAULT_BOARD_ID,
  DEFAULT_FIREBASE_URL,
  UnifiedSyncManager,
} from './sync.js?v=12';
import {
  createOrderBoardController,
  itemHasOrderSpec,
} from './order-board-ui.js?v=12';
import { createMixedPalletsController } from './mixed-pallets-ui.js?v=12';
import { createSnapshotViewerController } from './snapshots-ui.js?v=12';
import { createWorkOrdersController } from './work-orders-ui.js?v=12';
import {
  THEME_ICON_DARK,
  THEME_ICON_LIGHT,
  cloneJson,
  createDragSvg,
  escapeAttr,
  escapeHtml,
} from './utils.js?v=12';

// ---------- Local Per-Device Preference Keys (Never synced across devices) ----------
const THEME_KEY = 'order-pallets:theme:v1';
const VIEW_MODE_KEY = 'order-pallets:view-mode:v1';
const GLOBAL_FILTER_BASE = 'order-pallets:global-filter:v1';
const ACTIVE_WEEK_BASE = 'order-pallets:active-week:v1';
const EDIT_UNLOCKED_BASE = 'order-pallets:edit-unlocked:v1';
const LEGACY_OB_UNLOCKED = 'bakery-order-board:edit-unlocked:v1';
const LEGACY_MP_UNLOCKED = 'mixed-pallets:edit-unlocked:v1';

function scopedPrefKey(base) {
  const ns = getActiveNamespace();
  return ns ? `${base}:${ns}` : base;
}

// ---------- State ----------
let obState = loadObState();
let mpState = loadMpState();
let snapshotStore = loadSnapshotStore();
let upcomingWeeksStore = loadUpcomingWeeksStore();
syncUpcomingWeeksInventory(obState, mpState, upcomingWeeksStore);

let activeTheme = (() => {
  try {
    const t = localStorage.getItem(THEME_KEY);
    return t === 'flexoki-dark' ? 'flexoki-dark' : 'flexoki-light';
  } catch {
    return 'flexoki-light';
  }
})();

let activeViewMode = (() => {
  try {
    const params = new URLSearchParams(window.location.search);
    const vParam = params.get('view');
    if (vParam === 'order' || vParam === 'split' || vParam === 'mixed') return vParam;
    const saved = localStorage.getItem(VIEW_MODE_KEY);
    if (saved === 'order' || saved === 'split' || saved === 'mixed') return saved;
  } catch {}
  return 'split';
})();

// Global All / Open filter — strictly per computer (stored in localStorage only)
let globalFilter = (() => {
  try {
    const saved = localStorage.getItem(scopedPrefKey(GLOBAL_FILTER_BASE));
    return saved === 'open' ? 'open' : 'all';
  } catch {
    return 'all';
  }
})();

// Currently viewed week tab — strictly per computer (defaults to 'current' live week)
let activeWeekId = (() => {
  try {
    const saved = localStorage.getItem(scopedPrefKey(ACTIVE_WEEK_BASE));
    if (saved && saved !== 'current' && upcomingWeeksStore.weeks.some((w) => w.id === saved)) {
      return saved;
    }
  } catch {}
  return 'current';
})();

let isEditUnlocked = (() => {
  try {
    const key = scopedPrefKey(EDIT_UNLOCKED_BASE);
    const val = localStorage.getItem(key);
    if (val !== null) return val === 'true';
    if (!getActiveNamespace()) {
      return (
        localStorage.getItem(LEGACY_OB_UNLOCKED) === 'true' ||
        localStorage.getItem(LEGACY_MP_UNLOCKED) === 'true'
      );
    }
  } catch {}
  return false;
})();

let historyStack = []; // [{ obState, mpState, upcomingWeeksStore, activeWeekId }]
let toastTimer = null;
let pendingRemoteOb = null;
let pendingRemoteMp = null;
let pendingRemoteWeeks = null;
let initialSyncSettled = false;
let syncManager = null;

// ---------- DOM References ----------
const workspaceGridEl = document.getElementById('workspaceGrid');
const orderPaneEl = document.getElementById('orderPane');
const mixedPaneEl = document.getElementById('mixedPane');
const workOrdersPaneEl = document.getElementById('workOrdersPane');
const obTopbarEl = orderPaneEl?.querySelector('.pane-topbar') || null;
const mpTopbarEl = mixedPaneEl?.querySelector('.pane-topbar') || null;
let lastSyncedTopbarMinH = '';
let topbarSyncRaf = 0;
let woController = null;
const viewBtns = Array.from(document.querySelectorAll('[data-view-btn]'));
const globalFilterPillsEl = document.getElementById('globalFilterPills');
const weekBarSepEl = document.getElementById('weekBarSep');
const weekTabsRailEl = document.getElementById('weekTabsRail');
const stagedWeekBannerEl = document.getElementById('stagedWeekBanner');

const takeSnapshotBtn = document.getElementById('takeSnapshotBtn');
const openSnapshotsBtn = document.getElementById('openSnapshotsBtn');
const themeToggleBtn = document.getElementById('themeToggleBtn');
const themeIconEl = document.getElementById('themeIcon');
const themeLabelEl = document.getElementById('themeLabel');
const metaThemeColorEl = document.getElementById('metaThemeColor');

const syncPillBtn = document.getElementById('syncPillBtn');
const syncLabelEl = document.getElementById('syncLabel');
const lockPillBtn = document.getElementById('lockPillBtn');
const lockIconEl = document.getElementById('lockIcon');
const lockLabelEl = document.getElementById('lockLabel');
const installAppBtn = document.getElementById('installAppBtn');

const popoverBackdrop = document.getElementById('popoverBackdrop');
const popoverEl = document.getElementById('popover');
const sortOrgBackdrop = document.getElementById('sortOrgBackdrop');
const sortOrgModalEl = document.getElementById('sortOrgModal');
const toastEl = document.getElementById('toast');

// ---------- Helpers ----------
function getEffectivePin() {
  return (obState.editPin || mpState.editPin || DEFAULT_EDIT_PIN).trim() || DEFAULT_EDIT_PIN;
}

function getViewedWeekEntry() {
  if (activeWeekId === 'current') return null;
  const found = upcomingWeeksStore.weeks.find((w) => w.id === activeWeekId) || null;
  if (!found) {
    activeWeekId = 'current';
    saveActiveWeekPref();
  }
  return found;
}

function saveActiveWeekPref() {
  try {
    localStorage.setItem(scopedPrefKey(ACTIVE_WEEK_BASE), activeWeekId);
  } catch {}
}

function getViewedObState() {
  return getViewedWeekEntry()?.orderBoard || obState;
}

function getViewedMpState() {
  return getViewedWeekEntry()?.mixedPallets || mpState;
}

// ---------- Theme Engine (Omarchy Flexoki Light <-> Flexoki Dark) ----------
function applyTheme(theme) {
  activeTheme = theme === 'flexoki-dark' ? 'flexoki-dark' : 'flexoki-light';
  document.documentElement.setAttribute('data-theme', activeTheme);
  try {
    localStorage.setItem(THEME_KEY, activeTheme);
  } catch {}

  const isDark = activeTheme === 'flexoki-dark';
  if (metaThemeColorEl) {
    metaThemeColorEl.setAttribute('content', isDark ? '#100F0F' : '#FFFCF0');
  }
  if (themeLabelEl) {
    themeLabelEl.textContent = isDark ? 'Flexoki Dark' : 'Flexoki Light';
  }
  if (themeIconEl) {
    themeIconEl.innerHTML = isDark ? THEME_ICON_DARK : THEME_ICON_LIGHT;
  }
}

themeToggleBtn.addEventListener('click', () => {
  applyTheme(activeTheme === 'flexoki-light' ? 'flexoki-dark' : 'flexoki-light');
});

// ---------- Top View Mode Switcher (Order Board | Split | Mixed Pallets) ----------
function setViewMode(mode) {
  activeViewMode = mode === 'order' || mode === 'mixed' ? mode : 'split';
  workspaceGridEl.dataset.view = activeViewMode;
  try {
    localStorage.setItem(VIEW_MODE_KEY, activeViewMode);
  } catch {}

  for (const btn of viewBtns) {
    const isAct = btn.dataset.viewBtn === activeViewMode;
    btn.classList.toggle('is-active', isAct);
    btn.setAttribute('aria-selected', String(isAct));
  }
  scheduleSplitTopbarSync();
}

for (const btn of viewBtns) {
  btn.addEventListener('click', () => {
    closePopover();
    setViewMode(btn.dataset.viewBtn);
  });
}

// ---------- Global Per-Device All / Open Filter ----------
function renderGlobalFilterUI() {
  if (!globalFilterPillsEl) return;
  for (const btn of globalFilterPillsEl.querySelectorAll('[data-global-filter]')) {
    const isAct = btn.dataset.globalFilter === globalFilter;
    btn.classList.toggle('active', isAct);
    btn.setAttribute('aria-pressed', String(isAct));
  }
}

function setGlobalFilter(nextFilter) {
  globalFilter = nextFilter === 'open' ? 'open' : 'all';
  try {
    localStorage.setItem(scopedPrefKey(GLOBAL_FILTER_BASE), globalFilter);
  } catch {}
  renderGlobalFilterUI();
  if (globalFilter === 'all' && obController) {
    obController.clearOrderHighlight();
  }
  if (obController) obController.render();
  if (mpController) mpController.render();
}

if (globalFilterPillsEl) {
  globalFilterPillsEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-global-filter]');
    if (!btn) return;
    setGlobalFilter(btn.dataset.globalFilter);
  });
}

// Track focused pane in Split View for Omarchy active-window border highlight
function setFocusedPane(targetPane) {
  for (const p of [orderPaneEl, mixedPaneEl, workOrdersPaneEl]) {
    if (p) p.classList.toggle('is-focused-pane', p === targetPane);
  }
}
orderPaneEl.addEventListener('pointerdown', () => setFocusedPane(orderPaneEl));
mixedPaneEl.addEventListener('pointerdown', () => setFocusedPane(mixedPaneEl));
if (workOrdersPaneEl) {
  workOrdersPaneEl.addEventListener('pointerdown', () => setFocusedPane(workOrdersPaneEl));
}

// ---------- Toast & Popover Lifecycle ----------
function showToast(message, showUndo = false, customAction = null) {
  clearTimeout(toastTimer);
  toastEl.innerHTML = '';
  const span = document.createElement('span');
  span.textContent = message;
  toastEl.appendChild(span);

  if (customAction) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = customAction.secondaryStyle ? 'toast-action' : 'toast-undo';
    btn.textContent = customAction.label;
    btn.addEventListener('click', () => {
      toastEl.hidden = true;
      customAction.onClick();
    });
    toastEl.appendChild(btn);
  }

  if (showUndo && historyStack.length > 0) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'toast-undo';
    btn.textContent = 'Undo';
    btn.addEventListener('click', () => {
      toastEl.hidden = true;
      undo();
    });
    toastEl.appendChild(btn);
  }

  toastEl.hidden = false;
  toastTimer = setTimeout(() => {
    toastEl.hidden = true;
  }, 5400);
}

function getViewportHeight() {
  return window.visualViewport ? Math.round(window.visualViewport.height) : window.innerHeight;
}

function positionPopover(anchorEl) {
  const rect = anchorEl.getBoundingClientRect();
  const pad = 12;
  const vh = getViewportHeight();
  const vw = window.innerWidth;

  popoverEl.hidden = false;
  popoverBackdrop.hidden = false;
  popoverEl.style.maxHeight = `${Math.max(180, vh - pad * 2)}px`;

  const popRect = popoverEl.getBoundingClientRect();

  let top = rect.bottom + 8;
  if (top + popRect.height > vh - pad) {
    top = Math.max(pad, rect.top - popRect.height - 8);
  }
  if (top + popRect.height > vh - pad) {
    top = Math.max(pad, vh - popRect.height - pad);
  }

  let left = rect.left;
  if (left + popRect.width > vw - pad) {
    left = vw - popRect.width - pad;
  }
  left = Math.max(pad, left);

  const roundedTop = Math.round(top);
  popoverEl.style.top = `${roundedTop}px`;
  popoverEl.style.left = `${Math.round(left)}px`;
  popoverEl.style.maxHeight = `${Math.max(180, vh - roundedTop - pad)}px`;
}

function clampPopover() {
  if (popoverEl.hidden) return;
  const pad = 12;
  const vh = getViewportHeight();
  const vw = window.innerWidth;
  const prevScroll = popoverEl.scrollTop;

  popoverEl.style.maxHeight = `${Math.max(180, vh - pad * 2)}px`;
  const popRect = popoverEl.getBoundingClientRect();

  let top = parseFloat(popoverEl.style.top);
  if (!Number.isFinite(top)) top = pad;
  if (top + popRect.height > vh - pad) {
    top = Math.max(pad, vh - popRect.height - pad);
  }
  top = Math.max(pad, top);

  let left = parseFloat(popoverEl.style.left);
  if (!Number.isFinite(left)) left = pad;
  if (left + popRect.width > vw - pad) {
    left = vw - popRect.width - pad;
  }
  left = Math.max(pad, left);

  const roundedTop = Math.round(top);
  popoverEl.style.top = `${roundedTop}px`;
  popoverEl.style.left = `${Math.round(left)}px`;
  popoverEl.style.maxHeight = `${Math.max(180, vh - roundedTop - pad)}px`;
  popoverEl.scrollTop = prevScroll;
}

function closePopover() {
  popoverEl.hidden = true;
  popoverBackdrop.hidden = true;
  popoverEl.style.maxHeight = '';
  popoverEl.innerHTML = '';
  popoverEl.onkeydown = null;
  queueMicrotask(applyPendingRemoteIfSafe);
}

popoverBackdrop.addEventListener('click', closePopover);
window.addEventListener('resize', clampPopover);
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', clampPopover);
}

// ---------- Default Sort Organizer Modal (Order Board Categories & Mixed Pallets) ----------
let isSortOrgDragging = false;

function isSortOrganizerOpen() {
  return Boolean(sortOrgModalEl && !sortOrgModalEl.hidden);
}

function closeSortOrganizerModal() {
  if (!sortOrgModalEl || !sortOrgBackdrop) return;
  sortOrgModalEl.hidden = true;
  sortOrgBackdrop.hidden = true;
  sortOrgModalEl.innerHTML = '';
  isSortOrgDragging = false;
  queueMicrotask(applyPendingRemoteIfSafe);
}

if (sortOrgBackdrop) {
  sortOrgBackdrop.addEventListener('click', closeSortOrganizerModal);
}

function openSortOrganizerModal({
  title,
  subtitle = 'Drag items (or use ↑ / ↓) to set their permanent default sort order when active or inactive.',
  items = [],
  category = null,
  highlightItemId = null,
  getItemTag = null,
  onSaveOrder,
}) {
  if (!isEditUnlocked || !sortOrgModalEl || !sortOrgBackdrop) return;
  closePopover();

  let draftItems = sortItemsByMasterOrder(items, category).map((it) => ({
    ...it,
  }));

  sortOrgBackdrop.hidden = false;
  sortOrgModalEl.hidden = false;

  const renderModal = (scrollToHighlight = false) => {
    sortOrgModalEl.innerHTML = `
      <header class="sort-org-header">
        <div>
          <h3 class="sort-org-title" id="sortOrgTitle">${escapeHtml(title)}</h3>
          <div class="sort-org-subtitle">${escapeHtml(subtitle)}</div>
        </div>
        <button type="button" class="pop-close" data-sort-close aria-label="Close">&times;</button>
      </header>

      <div class="sort-org-list" id="sortOrgList" role="list"></div>

      <footer class="sort-org-footer">
        <div class="sort-org-footer-right">
          <button type="button" class="btn-secondary" data-sort-close>Cancel</button>
          <button type="button" class="btn-primary" data-sort-save>Save Default Sort</button>
        </div>
      </footer>
    `;

    for (const c of sortOrgModalEl.querySelectorAll('[data-sort-close]')) {
      c.addEventListener('click', closeSortOrganizerModal);
    }

    const listEl = sortOrgModalEl.querySelector('#sortOrgList');

    const refreshRankBadgesAndButtons = () => {
      const rows = Array.from(listEl.querySelectorAll('.sort-org-row'));
      rows.forEach((r, i) => {
        const numEl = r.querySelector('.sort-org-rank');
        if (numEl) numEl.textContent = `${i + 1}.`;
        const upBtn = r.querySelector('[data-nudge="-1"]');
        const downBtn = r.querySelector('[data-nudge="1"]');
        if (upBtn) upBtn.disabled = i === 0;
        if (downBtn) downBtn.disabled = i === rows.length - 1;
      });
    };

    const nudgeDraftItem = (idx, delta) => {
      const nextIdx = idx + delta;
      if (nextIdx < 0 || nextIdx >= draftItems.length) return;
      const prevScroll = listEl.scrollTop;
      const [moved] = draftItems.splice(idx, 1);
      draftItems.splice(nextIdx, 0, moved);
      renderModal(false);
      const newListEl = sortOrgModalEl.querySelector('#sortOrgList');
      if (newListEl) newListEl.scrollTop = prevScroll;
    };

    draftItems.forEach((it, idx) => {
      const row = document.createElement('div');
      row.className = `sort-org-row ${highlightItemId === it.id ? 'is-highlighted' : ''}`;
      row.dataset.itemId = it.id;
      row.setAttribute('role', 'listitem');

      const handle = document.createElement('button');
      handle.type = 'button';
      handle.className = 'sort-org-handle';
      handle.title = 'Drag up or down (or Alt+↑/↓)';
      handle.setAttribute('aria-label', `Drag ${it.name}`);
      handle.appendChild(createDragSvg());
      handle.addEventListener('pointerdown', (ev) => startModalRowDrag(ev, row, listEl));
      handle.addEventListener('keydown', (ev) => {
        if (!ev.altKey) return;
        if (ev.key === 'ArrowUp') {
          ev.preventDefault();
          nudgeDraftItem(idx, -1);
        } else if (ev.key === 'ArrowDown') {
          ev.preventDefault();
          nudgeDraftItem(idx, 1);
        }
      });
      row.appendChild(handle);

      const rankSpan = document.createElement('span');
      rankSpan.className = 'sort-org-rank';
      rankSpan.textContent = `${idx + 1}.`;
      row.appendChild(rankSpan);

      const nameSpan = document.createElement('span');
      nameSpan.className = 'sort-org-name';
      nameSpan.textContent = it.name || 'Untitled';
      row.appendChild(nameSpan);

      const tagInfo = getItemTag ? getItemTag(it) : null;
      const tagSpan = document.createElement('span');
      if (tagInfo && tagInfo.text) {
        tagSpan.className = `sort-org-tag ${tagInfo.colorClass || ''}`;
        tagSpan.textContent = tagInfo.text;
      }
      row.appendChild(tagSpan);

      const nudges = document.createElement('div');
      nudges.className = 'sort-org-nudges';

      const upBtn = document.createElement('button');
      upBtn.type = 'button';
      upBtn.className = 'sort-nudge-btn';
      upBtn.dataset.nudge = '-1';
      upBtn.disabled = idx === 0;
      upBtn.title = 'Move up';
      upBtn.setAttribute('aria-label', `Move ${it.name} up`);
      upBtn.textContent = '↑';
      upBtn.addEventListener('click', () => nudgeDraftItem(idx, -1));
      nudges.appendChild(upBtn);

      const downBtn = document.createElement('button');
      downBtn.type = 'button';
      downBtn.className = 'sort-nudge-btn';
      downBtn.dataset.nudge = '1';
      downBtn.disabled = idx === draftItems.length - 1;
      downBtn.title = 'Move down';
      downBtn.setAttribute('aria-label', `Move ${it.name} down`);
      downBtn.textContent = '↓';
      downBtn.addEventListener('click', () => nudgeDraftItem(idx, 1));
      nudges.appendChild(downBtn);

      row.appendChild(nudges);
      listEl.appendChild(row);
    });

    function startModalRowDrag(e, rowEl, containerEl) {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      if (draftItems.length < 2) return;
      e.preventDefault();

      const rect = rowEl.getBoundingClientRect();
      const offsetY = e.clientY - rect.top;

      const ghost = rowEl.cloneNode(true);
      ghost.classList.add('drag-ghost');
      ghost.style.width = `${rect.width}px`;
      ghost.style.left = `${rect.left}px`;
      ghost.style.top = `${rect.top}px`;
      document.body.appendChild(ghost);

      rowEl.classList.add('is-placeholder');
      document.body.classList.add('is-reordering');
      isSortOrgDragging = true;

      const onMove = (ev) => {
        const cRect = containerEl.getBoundingClientRect();
        const clampedTop = Math.max(cRect.top - 8, Math.min(cRect.bottom - rect.height + 8, ev.clientY - offsetY));
        ghost.style.top = `${clampedTop}px`;

        // Auto-scroll list container near top/bottom edges
        if (ev.clientY < cRect.top + 34) {
          containerEl.scrollTop -= 10;
        } else if (ev.clientY > cRect.bottom - 34) {
          containerEl.scrollTop += 10;
        }

        const ghostMidY = clampedTop + rect.height / 2;

        let prev = rowEl.previousElementSibling;
        while (prev) {
          const pRect = prev.getBoundingClientRect();
          if (ghostMidY < pRect.top + pRect.height / 2) {
            containerEl.insertBefore(rowEl, prev);
            prev = rowEl.previousElementSibling;
          } else {
            break;
          }
        }

        let next = rowEl.nextElementSibling;
        while (next) {
          const nRect = next.getBoundingClientRect();
          if (ghostMidY > nRect.top + nRect.height / 2) {
            containerEl.insertBefore(rowEl, next.nextElementSibling);
            next = rowEl.nextElementSibling;
          } else {
            break;
          }
        }
        refreshRankBadgesAndButtons();
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);

        rowEl.classList.remove('is-placeholder');
        ghost.remove();
        document.body.classList.remove('is-reordering');
        isSortOrgDragging = false;

        const byId = new Map(draftItems.map((i) => [i.id, i]));
        const nextOrderedIds = Array.from(containerEl.querySelectorAll('.sort-org-row')).map(
          (el) => el.dataset.itemId
        );
        const changed = nextOrderedIds.some((id, idx) => draftItems[idx]?.id !== id);
        if (changed) {
          draftItems = nextOrderedIds.map((id) => byId.get(id)).filter(Boolean);
        }
        const prevScroll = containerEl.scrollTop;
        renderModal(false);
        const refreshedList = sortOrgModalEl.querySelector('#sortOrgList');
        if (refreshedList) refreshedList.scrollTop = prevScroll;
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    }

    sortOrgModalEl.querySelector('[data-sort-save]').addEventListener('click', () => {
      const orderedIds = draftItems.map((i) => i.id);
      closeSortOrganizerModal();
      if (onSaveOrder) {
        onSaveOrder(orderedIds);
      }
    });

    if (scrollToHighlight && highlightItemId) {
      const targetRow = listEl.querySelector(`.sort-org-row[data-item-id="${CSS.escape(highlightItemId)}"]`);
      if (targetRow) {
        queueMicrotask(() => targetRow.scrollIntoView({ block: 'center' }));
      }
    }
  };

  renderModal(true);
}

// ---------- Rolling 5-Snapshot System (Clock-Cycle Daily Auto + Manual Anytime) ----------
function computeBoardContentSignature(ob, mp) {
  return JSON.stringify({
    ob: { categories: ob.categories, orders: ob.orders, items: ob.items },
    mp: { shipDate: mp.shipDate, orderNumber: mp.orderNumber, columns: mp.columns },
  });
}

function persistSnapshotStoreAndSync() {
  snapshotStore = saveSnapshotStore(snapshotStore);
  if (syncManager) syncManager.schedulePushSnapshots();
  snapshotViewer.updateTopBadge();
}

function persistUpcomingWeeksAndSync() {
  upcomingWeeksStore = saveUpcomingWeeksStore(upcomingWeeksStore);
  if (syncManager) syncManager.schedulePushWeeks();
}

function propagateInventoryToUpcomingWeeks() {
  if (syncUpcomingWeeksInventory(obState, mpState, upcomingWeeksStore)) {
    persistUpcomingWeeksAndSync();
  }
}

function ensureDailyPreChangeAutoSnapshot(silentToast = false) {
  if (!isEditUnlocked) return null;
  const todayKey = getLocalDayKey();
  if (snapshotStore.lastAutoSnapDay === todayKey) return null;
  if (snapshotStore.snapshots.some((s) => s.autoDay === todayKey)) {
    snapshotStore.lastAutoSnapDay = todayKey;
    persistSnapshotStoreAndSync();
    return null;
  }

  const latest = snapshotStore.snapshots[0];
  if (latest) {
    const currentSig = computeBoardContentSignature(obState, mpState);
    const latestSig = computeBoardContentSignature(latest.orderBoard, latest.mixedPallets);
    if (currentSig === latestSig) {
      snapshotStore.lastAutoSnapDay = todayKey;
      persistSnapshotStoreAndSync();
      return null;
    }
  }

  const entry = createSnapshotEntry(obState, mpState, {
    kind: 'auto',
    autoDay: todayKey,
    note: 'Auto · Pre-edit daily snapshot',
  });

  snapshotStore.lastAutoSnapDay = todayKey;
  snapshotStore.snapshots = [entry, ...snapshotStore.snapshots].slice(0, MAX_SNAPSHOTS);
  persistSnapshotStoreAndSync();

  if (!silentToast) {
    showToast(
      `Daily auto-snapshot saved (${snapshotStore.snapshots.length}/${MAX_SNAPSHOTS})`,
      false,
      { label: 'View', onClick: () => snapshotViewer.open(entry.id) }
    );
  }
  return entry;
}

function captureManualSnapshot(note = '', silentToast = false) {
  if (!isEditUnlocked) {
    openLockPopover(takeSnapshotBtn, () => {
      captureManualSnapshot(note, false);
    });
    return null;
  }

  // Always snapshot the live Current Week (or the viewed week if explicitly requested)
  const entry = createSnapshotEntry(obState, mpState, {
    kind: 'manual',
    note,
  });

  const todayKey = getLocalDayKey();
  if (!snapshotStore.lastAutoSnapDay || snapshotStore.lastAutoSnapDay < todayKey) {
    snapshotStore.lastAutoSnapDay = todayKey;
  }

  snapshotStore.snapshots = [entry, ...snapshotStore.snapshots].slice(0, MAX_SNAPSHOTS);
  persistSnapshotStoreAndSync();

  if (!silentToast) {
    showToast(
      `Snapshot saved (${snapshotStore.snapshots.length}/${MAX_SNAPSHOTS})`,
      false,
      { label: 'View', onClick: () => snapshotViewer.open(entry.id) }
    );
  }
  return entry;
}

function updateSnapshotNote(snapId, note) {
  if (!isEditUnlocked) return;
  const target = snapshotStore.snapshots.find((s) => s.id === snapId);
  if (!target) return;
  target.note = String(note || '').trim().slice(0, 80);
  persistSnapshotStoreAndSync();
}

function deleteSnapshot(snapId) {
  if (!isEditUnlocked) return;
  snapshotStore.snapshots = snapshotStore.snapshots.filter((s) => s.id !== snapId);
  persistSnapshotStoreAndSync();
  showToast('Removed snapshot from catalog', false);
}

// ---------- Multi-Week Workspace Switcher & Rollover Promotion ----------
function switchActiveWeek(nextWeekId) {
  closePopover();
  if (obController) obController.resetTransientEditing();
  if (nextWeekId === 'current' || !upcomingWeeksStore.weeks.some((w) => w.id === nextWeekId)) {
    activeWeekId = 'current';
  } else {
    activeWeekId = nextWeekId;
  }
  saveActiveWeekPref();
  renderAll();
}

function createAndSelectUpcomingWeek() {
  if (!isEditUnlocked) return;
  if (upcomingWeeksStore.weeks.length >= MAX_UPCOMING_WEEKS) {
    showToast(`Up to ${MAX_UPCOMING_WEEKS} upcoming weeks can be staged at once`, false);
    return;
  }
  closePopover();
  pushFullUndoSnapshot();

  const lastStaged = upcomingWeeksStore.weeks[upcomingWeeksStore.weeks.length - 1];
  const templateOb = lastStaged ? lastStaged.orderBoard : obState;
  const templateMp = lastStaged ? lastStaged.mixedPallets : mpState;

  const created = createUpcomingWeekEntry(templateOb, templateMp);
  for (const cat of created.orderBoard.categories || []) {
    created.orderBoard.items[cat.id] = sortObCategoryItemsByPo(
      created.orderBoard.items[cat.id] || [],
      cat,
      itemHasOrderSpec
    );
  }
  upcomingWeeksStore.weeks.push(created);
  syncUpcomingWeeksInventory(obState, mpState, upcomingWeeksStore);
  persistUpcomingWeeksAndSync();

  activeWeekId = created.id;
  saveActiveWeekPref();
  renderAll();

  const summary = formatWeekTabSummary(created.orderBoard, created.mixedPallets);
  showToast(
    `Rolled over On Hand into Next Week${summary ? ` (${summary})` : ''} — This Week stays live`,
    true
  );
}

function deleteStagedWeek(weekId) {
  if (!isEditUnlocked) return;
  const idx = upcomingWeeksStore.weeks.findIndex((w) => w.id === weekId);
  if (idx === -1) return;
  const target = upcomingWeeksStore.weeks[idx];
  const summary = formatWeekTabSummary(target.orderBoard, target.mixedPallets, `Week +${idx + 1}`);

  closePopover();
  pushFullUndoSnapshot();
  upcomingWeeksStore.weeks.splice(idx, 1);
  syncUpcomingWeeksInventory(obState, mpState, upcomingWeeksStore);
  persistUpcomingWeeksAndSync();

  if (activeWeekId === weekId) {
    activeWeekId = 'current';
    saveActiveWeekPref();
  }
  renderAll();
  showToast(`Discarded staged week (${summary})`, true);
}

function openPromoteWeekPopover(anchorEl) {
  if (!isEditUnlocked) return;
  const nextWeek = upcomingWeeksStore.weeks[0];
  if (!nextWeek) return;

  const curSummary = formatWeekTabSummary(obState, mpState, 'This Week');
  const nextSummary = formatWeekTabSummary(
    nextWeek.orderBoard,
    nextWeek.mixedPallets,
    'Next Week'
  );
  const openInfo = listOpenItemsSummary(obState, mpState);

  let aheadItemsCount = 0;
  for (const cat of obState.categories || []) {
    for (const item of obState.items?.[cat.id] || []) {
      if (item.aheadTallies > 0) aheadItemsCount += 1;
    }
  }

  const openListItems = [...openInfo.obOpen, ...openInfo.mpOpen];
  const openPreviewHtml =
    openInfo.totalOpen > 0
      ? `
        <div class="open-items-warning-box">
          <strong>Heads up — ${openInfo.totalOpen} item${openInfo.totalOpen === 1 ? ' is' : 's are'} still open on This Week (${escapeHtml(curSummary)}):</strong>
          <ul>
            ${openListItems
              .slice(0, 8)
              .map((line) => `<li>${escapeHtml(line)}</li>`)
              .join('')}
            ${openListItems.length > 8 ? `<li>+${openListItems.length - 8} more…</li>` : ''}
          </ul>
        </div>
      `
      : `
        <div class="all-complete-box">
          ✓ All assigned items on This Week (${escapeHtml(curSummary)}) are complete.
        </div>
      `;

  popoverEl.innerHTML = `
    <div class="pop-header">
      <div>
        <h3 class="pop-title">Close Out This Week (${escapeHtml(curSummary)})?</h3>
        <div class="pop-subtitle">Archives ${escapeHtml(curSummary)} to Snapshots &amp; makes ${escapeHtml(nextSummary)} This Week</div>
      </div>
      <button type="button" class="pop-close" data-close aria-label="Close">&times;</button>
    </div>

    <div class="pop-section">
      ${openPreviewHtml}
    </div>

    <div class="pop-section">
      <div class="inline-hint" style="line-height:1.45;">
        Saves <strong>${escapeHtml(curSummary)}</strong> into <strong>Snapshots</strong> (read-only history), finalizes Mixed Pallets leftover <strong>On Hand</strong> (<em>On Hand − Ordered</em>) and Order Board <strong>Freezer cases</strong>, and promotes <strong>${escapeHtml(nextSummary)}</strong> to <strong>This Week</strong> across all screens.
      </div>
    </div>

    <div class="pop-section">
      <label class="clear-opt-row">
        <input type="checkbox" id="promoteSnapChk" checked />
        <span>Archive This Week (${escapeHtml(curSummary)}) to Snapshots</span>
      </label>
      ${
        aheadItemsCount > 0
          ? `
        <label class="clear-opt-row">
          <input type="checkbox" id="promoteAheadChk" checked />
          <span>Carry over Working Ahead pallets (${aheadItemsCount} item${aheadItemsCount === 1 ? '' : 's'})</span>
        </label>
      `
          : ''
      }
      <label class="clear-opt-row">
        <input type="checkbox" id="promoteSortPoChk" checked />
        <span>Sort active &amp; inactive items into PO order</span>
      </label>
    </div>

    <div class="pop-footer">
      <button type="button" class="btn-secondary" data-close>Cancel</button>
      <button type="button" class="btn-primary" data-confirm-promote>Close Out &amp; Promote</button>
    </div>
  `;

  for (const c of popoverEl.querySelectorAll('[data-close]')) {
    c.addEventListener('click', closePopover);
  }

  popoverEl.querySelector('[data-confirm-promote]').addEventListener('click', () => {
    const snapFirst = Boolean(popoverEl.querySelector('#promoteSnapChk')?.checked);
    const carryAhead = popoverEl.querySelector('#promoteAheadChk')
      ? Boolean(popoverEl.querySelector('#promoteAheadChk').checked)
      : true;
    const sortPo = Boolean(popoverEl.querySelector('#promoteSortPoChk')?.checked);

    closePopover();

    if (snapFirst) {
      captureManualSnapshot(`Completed week · ${curSummary}`, true);
    }

    pushFullUndoSnapshot();

    // Finalize live inventory carryover from Current Week -> Next Week
    syncUpcomingWeeksInventory(obState, mpState, upcomingWeeksStore);
    const promoted = upcomingWeeksStore.weeks.shift();
    if (!promoted) return;

    const promotedOb = cloneJson(promoted.orderBoard);
    const promotedMp = cloneJson(promoted.mixedPallets);

    // Carry over Working Ahead tallies from Current Week into Next Week
    if (carryAhead) {
      for (const prevCat of obState.categories || []) {
        for (const prevItem of obState.items?.[prevCat.id] || []) {
          if (!prevItem.aheadTallies || prevItem.aheadTallies <= 0) continue;
          const targetCatList = promotedOb.items?.[prevCat.id] || [];
          const cleanPrevName = String(prevItem.name || '').trim().toLowerCase();
          const match =
            targetCatList.find((i) => i.id === prevItem.id) ||
            targetCatList.find((i) => String(i.name || '').trim().toLowerCase() === cleanPrevName);
          if (!match) continue;

          if (match.orderSlot && match.useStandardPallets) {
            const totalCompleted = (match.completedTallies || 0) + prevItem.aheadTallies;
            match.completedTallies = Math.min(match.standardPallets, totalCompleted);
            match.completed = match.completedTallies >= match.standardPallets;
            const remainingAhead = Math.max(0, totalCompleted - match.standardPallets);
            match.aheadTallies = (match.aheadTallies || 0) + remainingAhead;
          } else {
            match.aheadTallies = (match.aheadTallies || 0) + prevItem.aheadTallies;
          }
        }
      }
    }

    // Clear staged override flags now that this week is the live Current Week
    for (const cat of promotedOb.categories || []) {
      for (const item of promotedOb.items?.[cat.id] || []) {
        delete item.freezerManual;
      }
    }
    for (const col of ['left', 'right']) {
      for (const item of promotedMp.columns?.[col] || []) {
        delete item.onHandManual;
      }
    }

    if (sortPo) {
      for (const cat of promotedOb.categories || []) {
        promotedOb.items[cat.id] = sortObCategoryItemsByPo(
          promotedOb.items[cat.id] || [],
          cat,
          itemHasOrderSpec
        );
      }
      const sortedMp = sortMixedPalletsByPo(promotedMp);
      promotedMp.columns.left = sortedMp.left;
      promotedMp.columns.right = sortedMp.right;
    }

    obState = normalizeObState(promotedOb);
    mpState = normalizeMpState(promotedMp);
    syncUpcomingWeeksInventory(obState, mpState, upcomingWeeksStore);

    activeWeekId = 'current';
    saveActiveWeekPref();

    saveObState(obState);
    saveMpState(mpState);
    upcomingWeeksStore = saveUpcomingWeeksStore(upcomingWeeksStore);

    if (syncManager) {
      syncManager.schedulePushOb();
      syncManager.schedulePushMp();
      syncManager.schedulePushWeeks();
    }

    renderAll();
    showToast(`Closed out ${curSummary} — ${nextSummary} is now This Week`, true);
  });

  popoverEl.onkeydown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      closePopover();
    }
  };

  positionPopover(anchorEl);
}

let activePrevWeekLookup = null;

function refreshPrevWeekLookup() {
  const viewed = getViewedWeekEntry();
  if (!viewed) {
    activePrevWeekLookup = null;
    return;
  }
  const idx = upcomingWeeksStore.weeks.findIndex((w) => w.id === viewed.id);
  const prevOb = idx > 0 ? upcomingWeeksStore.weeks[idx - 1].orderBoard : obState;
  const prevMp = idx > 0 ? upcomingWeeksStore.weeks[idx - 1].mixedPallets : mpState;
  activePrevWeekLookup = buildPrevWeekIncompleteLookup(prevOb, prevMp);
}

let lastWeeksUiSig = '';

function renderWeeksUI() {
  const viewedWeek = getViewedWeekEntry();
  const weeks = upcomingWeeksStore.weeks || [];
  const showRail = isEditUnlocked || weeks.length > 0;

  const curDatesSig = formatWeekTabSummary(obState, mpState);
  const weeksSigParts = weeks.map(
    (w, i) => `${w.id}:${w.label || i}:${formatWeekTabSummary(w.orderBoard, w.mixedPallets)}`
  );
  let openSig = '';
  if (viewedWeek) {
    const wIdx = weeks.findIndex((w) => w.id === viewedWeek.id);
    const pOb = wIdx > 0 ? weeks[wIdx - 1].orderBoard : obState;
    const pMp = wIdx > 0 ? weeks[wIdx - 1].mixedPallets : mpState;
    openSig = String(listOpenItemsSummary(pOb, pMp).totalOpen);
  }
  const nextSig = `${showRail}|${isEditUnlocked}|${viewedWeek?.id || 'current'}|${curDatesSig}|${weeksSigParts.join(',')}|${openSig}`;
  if (nextSig === lastWeeksUiSig) return;
  lastWeeksUiSig = nextSig;

  if (weekBarSepEl) weekBarSepEl.hidden = !showRail;
  if (weekTabsRailEl) {
    weekTabsRailEl.hidden = !showRail;
    weekTabsRailEl.innerHTML = '';

    if (showRail) {
      // 1. This Week (Live Active Week Tab)
      const curBtn = document.createElement('button');
      curBtn.type = 'button';
      curBtn.className = `ctrl-btn week-tab-btn is-current ${!viewedWeek ? 'is-active' : ''}`;
      curBtn.setAttribute('aria-pressed', String(!viewedWeek));
      const curDates = curDatesSig;
      curBtn.title = 'This Week — active outgoing order across all screens';
      curBtn.innerHTML = `<span>This Week</span>${curDates ? `<span class="week-tab-dates">${escapeHtml(curDates)}</span>` : ''}`;
      curBtn.addEventListener('click', () => switchActiveWeek('current'));
      weekTabsRailEl.appendChild(curBtn);

      // 2. Next Week (+ any additional future week tabs)
      weeks.forEach((w, idx) => {
        const isAct = viewedWeek?.id === w.id;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `ctrl-btn week-tab-btn is-upcoming ${isAct ? 'is-active' : ''}`;
        btn.setAttribute('aria-pressed', String(isAct));
        const dates = formatWeekTabSummary(w.orderBoard, w.mixedPallets);
        const baseName = w.label || (idx === 0 ? 'Next Week' : `Week +${idx + 1}`);
        btn.title = `${baseName}${dates ? ' (' + dates + ')' : ''} — On Hand & Freezer carry over live from This Week`;
        btn.innerHTML = `<span>${escapeHtml(baseName)}</span>${dates ? `<span class="week-tab-dates">${escapeHtml(dates)}</span>` : ''}`;
        btn.addEventListener('click', () => switchActiveWeek(w.id));
        weekTabsRailEl.appendChild(btn);
      });

      // 3. "+ Next Week" Button (Edit mode)
      if (isEditUnlocked && weeks.length < MAX_UPCOMING_WEEKS) {
        const addBtn = document.createElement('button');
        addBtn.type = 'button';
        addBtn.className = 'ctrl-btn add-week-btn';
        addBtn.id = 'addNextWeekBtn';
        addBtn.title =
          weeks.length === 0
            ? 'Start Next Week alongside This Week (auto-calculates On Hand − Ordered & syncs Freezer counts live)'
            : 'Stage another week further ahead';
        addBtn.textContent = weeks.length === 0 ? '+ Next Week' : '+';
        addBtn.addEventListener('click', createAndSelectUpcomingWeek);
        weekTabsRailEl.appendChild(addBtn);
      }
    }
  }

  // Render Sub-Banner when viewing Next Week (or when Next Week exists and user wants clear rollover status)
  if (!stagedWeekBannerEl) return;
  if (!viewedWeek) {
    stagedWeekBannerEl.hidden = true;
    stagedWeekBannerEl.innerHTML = '';
    return;
  }

  const weekIdx = weeks.findIndex((w) => w.id === viewedWeek.id);
  const badgeLbl = weekIdx === 0 ? 'Next Week' : `Week +${weekIdx + 1}`;
  const stagedSummary = formatWeekTabSummary(
    viewedWeek.orderBoard,
    viewedWeek.mixedPallets,
    badgeLbl
  );
  const prevOb = weekIdx > 0 ? weeks[weekIdx - 1].orderBoard : obState;
  const prevMp = weekIdx > 0 ? weeks[weekIdx - 1].mixedPallets : mpState;
  const prevName = weekIdx > 0 ? `Week +${weekIdx}` : 'This Week';
  const prevSummary = formatWeekTabSummary(prevOb, prevMp, prevName);
  const openInfo = listOpenItemsSummary(prevOb, prevMp);

  const statusText =
    openInfo.totalOpen > 0
      ? `${openInfo.totalOpen} item${openInfo.totalOpen === 1 ? '' : 's'} still open on ${prevName} (${prevSummary}) — shown with amber badges below. On Hand & Freezer update live as ${prevName} finishes.`
      : `All items on ${prevName} (${prevSummary}) are complete! Close out ${prevName} once it ships.`;

  stagedWeekBannerEl.hidden = false;
  stagedWeekBannerEl.innerHTML = `
    <div class="staged-banner-left">
      <span class="staged-badge">${escapeHtml(badgeLbl)}${stagedSummary && stagedSummary !== badgeLbl ? ' · ' + escapeHtml(stagedSummary) : ''}</span>
      <span class="staged-banner-sub">${escapeHtml(statusText)}</span>
    </div>
    <div class="staged-banner-actions">
      <button type="button" class="ctrl-btn" data-back-current>← This Week</button>
      ${
        isEditUnlocked && weekIdx === 0
          ? `<button type="button" class="ctrl-btn promote-week-btn" id="promoteNextWeekBtn" title="Archive This Week (${escapeAttr(prevSummary)}) to Snapshots and make Next Week active across all screens">Close Out This Week →</button>`
          : ''
      }
      ${
        isEditUnlocked
          ? `<button type="button" class="btn-danger-ghost delete-staged-week-btn" data-delete-staged title="Discard this staged future week">Discard</button>`
          : ''
      }
    </div>
  `;

  stagedWeekBannerEl
    .querySelector('[data-back-current]')
    ?.addEventListener('click', () => switchActiveWeek('current'));

  const promoteBtn = stagedWeekBannerEl.querySelector('#promoteNextWeekBtn');
  if (promoteBtn) {
    promoteBtn.addEventListener('click', () => openPromoteWeekPopover(promoteBtn));
  }

  stagedWeekBannerEl
    .querySelector('[data-delete-staged]')
    ?.addEventListener('click', () => deleteStagedWeek(viewedWeek.id));
}

function renderAll() {
  refreshPrevWeekLookup();
  renderGlobalFilterUI();
  renderWeeksUI();
  obController.render();
  mpController.render();
  snapshotViewer.updateTopBadge();
}

// ---------- History, Mutations & Atomic Undo ----------
function buildFullHistorySnapshot(overrideTarget = null, overrideState = null) {
  const snap = {
    obState: cloneJson(obState),
    mpState: cloneJson(mpState),
    upcomingWeeksStore: cloneJson(upcomingWeeksStore),
    activeWeekId,
  };
  if (overrideTarget && overrideState) {
    if (activeWeekId === 'current') {
      if (overrideTarget === 'ob') snap.obState = cloneJson(overrideState);
      else if (overrideTarget === 'mp') snap.mpState = cloneJson(overrideState);
    } else {
      const w = snap.upcomingWeeksStore.weeks.find((wk) => wk.id === activeWeekId);
      if (w) {
        if (overrideTarget === 'ob') w.orderBoard = cloneJson(overrideState);
        else if (overrideTarget === 'mp') w.mixedPallets = cloneJson(overrideState);
      }
    }
  }
  return snap;
}

function pushFullUndoSnapshot(overrideTarget = null, overrideState = null) {
  if (activeWeekId === 'current') {
    ensureDailyPreChangeAutoSnapshot(true);
  }
  historyStack.push(buildFullHistorySnapshot(overrideTarget, overrideState));
  if (historyStack.length > 35) historyStack.shift();
}

function pushUndoSnapshot(target, customState = null) {
  pushFullUndoSnapshot(target, customState);
}

function syncViewedWeekBackAndForward(viewed) {
  const idx = upcomingWeeksStore.weeks.findIndex((w) => w.id === viewed.id);
  if (idx === 0) {
    const back = syncSharedPhysicalBackToCurrent(obState, mpState, viewed);
    if (back.obChanged) {
      saveObState(obState);
      if (syncManager) syncManager.schedulePushOb();
    }
    if (back.mpChanged) {
      saveMpState(mpState);
      if (syncManager) syncManager.schedulePushMp();
    }
  }
  syncUpcomingWeeksInventory(obState, mpState, upcomingWeeksStore);
  persistUpcomingWeeksAndSync();
}

function mutateOb(fn, toastMessage = null, customAction = null) {
  if (!isEditUnlocked) return;
  const viewed = getViewedWeekEntry();
  if (!viewed) {
    ensureDailyPreChangeAutoSnapshot(Boolean(toastMessage));
  }
  pushFullUndoSnapshot();
  fn();

  if (viewed) {
    syncViewedWeekBackAndForward(viewed);
  } else {
    saveObState(obState);
    if (syncManager) syncManager.schedulePushOb();
    propagateInventoryToUpcomingWeeks();
  }

  refreshPrevWeekLookup();
  renderWeeksUI();
  obController.render();
  if (toastMessage) showToast(toastMessage, true, customAction);
}

function mutateMp(fn, toastMessage = null, customAction = null) {
  if (!isEditUnlocked) return;
  const viewed = getViewedWeekEntry();
  if (!viewed) {
    ensureDailyPreChangeAutoSnapshot(Boolean(toastMessage));
  }
  pushFullUndoSnapshot();
  fn();

  if (viewed) {
    syncViewedWeekBackAndForward(viewed);
  } else {
    saveMpState(mpState);
    if (syncManager) syncManager.schedulePushMp();
    propagateInventoryToUpcomingWeeks();
  }

  refreshPrevWeekLookup();
  renderWeeksUI();
  mpController.render();
  if (toastMessage) showToast(toastMessage, true, customAction);
}

let mpSilentSaveTimer = null;

function flushMpSilentSave(pushDelayMs = 150) {
  if (mpSilentSaveTimer) {
    clearTimeout(mpSilentSaveTimer);
    mpSilentSaveTimer = null;
  }
  const viewed = getViewedWeekEntry();
  if (viewed) {
    syncViewedWeekBackAndForward(viewed);
  } else {
    saveMpState(mpState);
    if (syncManager) syncManager.schedulePushMp(pushDelayMs);
    propagateInventoryToUpcomingWeeks();
  }
  refreshPrevWeekLookup();
  renderWeeksUI();
}

function persistMpSilent({ immediate = true } = {}) {
  if (immediate) {
    flushMpSilentSave(150);
    return;
  }
  if (mpSilentSaveTimer) clearTimeout(mpSilentSaveTimer);
  mpSilentSaveTimer = setTimeout(() => {
    mpSilentSaveTimer = null;
    flushMpSilentSave(260);
  }, 220);
}

window.addEventListener('pagehide', () => {
  if (mpSilentSaveTimer) flushMpSilentSave(0);
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && mpSilentSaveTimer) {
    flushMpSilentSave(0);
  }
});

function discardEmptyNewObItem(catId, itemId) {
  const targetOb = getViewedObState();
  targetOb.items[catId] = (targetOb.items[catId] || []).filter((i) => i.id !== itemId);
  if (historyStack.length) {
    historyStack.pop();
  }
  if (getViewedWeekEntry()) {
    persistUpcomingWeeksAndSync();
  } else {
    saveObState(obState);
    if (syncManager) syncManager.schedulePushOb();
  }
  obController.render();
}

function reSortObCategoryAllWeeks(catId) {
  const curCat = (obState.categories || []).find((c) => c.id === catId);
  if (obState.items[catId]) {
    obState.items[catId] = sortObCategoryItemsByPo(obState.items[catId], curCat, itemHasOrderSpec);
    saveObState(obState);
    if (syncManager) syncManager.schedulePushOb();
  }
  if (upcomingWeeksStore.weeks.length > 0) {
    for (const wk of upcomingWeeksStore.weeks) {
      const wCat = (wk.orderBoard.categories || []).find((c) => c.id === catId);
      if (wk.orderBoard.items[catId]) {
        wk.orderBoard.items[catId] = sortObCategoryItemsByPo(
          wk.orderBoard.items[catId],
          wCat,
          itemHasOrderSpec
        );
      }
    }
    persistUpcomingWeeksAndSync();
  }
}

function reSortMpAllWeeks() {
  const curSorted = sortMixedPalletsByPo(mpState);
  mpState.columns.left = curSorted.left;
  mpState.columns.right = curSorted.right;
  saveMpState(mpState);
  if (syncManager) syncManager.schedulePushMp();

  if (upcomingWeeksStore.weeks.length > 0) {
    for (const wk of upcomingWeeksStore.weeks) {
      const wSorted = sortMixedPalletsByPo(wk.mixedPallets);
      wk.mixedPallets.columns.left = wSorted.left;
      wk.mixedPallets.columns.right = wSorted.right;
    }
    persistUpcomingWeeksAndSync();
  }
}

/**
 * Live DOM preview while typing Thursday Date / PO # on either Order Board or Mixed Pallets
 * so the linked field on the opposite pane updates in real time as you type.
 */
function previewLinkedOrder2Header({ shipDate, poNumber, source }) {
  if (!isEditUnlocked) return;
  if (source === 'ob') {
    const mpShipEl = document.getElementById('mpShipDateInput');
    const mpOrdEl = document.getElementById('mpOrderNumInput');
    if (shipDate !== undefined && mpShipEl && document.activeElement !== mpShipEl) {
      mpShipEl.value = shipDate;
    }
    if (poNumber !== undefined && mpOrdEl && document.activeElement !== mpOrdEl) {
      mpOrdEl.value = poNumber;
    }
  } else if (source === 'mp') {
    const obShipEl = document.getElementById('obOrder2Ship');
    const obPoEl = document.getElementById('obOrder2Po');
    if (shipDate !== undefined && obShipEl && document.activeElement !== obShipEl) {
      obShipEl.value = shipDate;
    }
    if (poNumber !== undefined && obPoEl && document.activeElement !== obPoEl) {
      obPoEl.value = poNumber;
    }
  }
}

/**
 * Atomically commits Thursday Order (Order 2) Ship Date and/or PO Number across BOTH
 * Order Board (`orders.order2`) and Mixed Pallets (`shipDate` / `orderNumber`).
 */
function updateLinkedOrder2Header({ shipDate, poNumber }) {
  if (!isEditUnlocked) return;
  const targetOb = getViewedObState();
  const targetMp = getViewedMpState();

  const nextDate = shipDate !== undefined ? String(shipDate).trim() : null;
  const nextPo = poNumber !== undefined ? String(poNumber).trim() : null;

  const dateChanged =
    nextDate !== null &&
    (targetOb.orders.order2.shipDate !== nextDate || targetMp.shipDate !== nextDate);
  const poChanged =
    nextPo !== null &&
    (targetOb.orders.order2.poNumber !== nextPo || targetMp.orderNumber !== nextPo);

  if (!dateChanged && !poChanged) return;

  const viewed = getViewedWeekEntry();
  if (!viewed) {
    ensureDailyPreChangeAutoSnapshot(false);
  }
  pushFullUndoSnapshot();

  if (nextDate !== null) {
    targetOb.orders.order2.shipDate = nextDate;
    targetMp.shipDate = nextDate;
  }
  if (nextPo !== null) {
    targetOb.orders.order2.poNumber = nextPo;
    targetMp.orderNumber = nextPo;
  }

  if (viewed) {
    persistUpcomingWeeksAndSync();
  } else {
    saveObState(obState);
    saveMpState(mpState);
    if (syncManager) {
      syncManager.schedulePushOb();
      syncManager.schedulePushMp();
    }
  }

  renderWeeksUI();
  obController.render();
  mpController.render();
}

/**
 * Deletes an item cleanly from the running catalog:
 * - If viewing This Week: deletes from This Week and automatically prunes from any staged Next Week.
 * - If viewing Next Week: deletes from Next Week, records in `removedObKeys`/`removedMpKeys`,
 *   and also deletes from This Week if the item is currently inactive on This Week.
 */
function deleteCatalogItem(board, catId, itemId, removedName = 'item') {
  if (!isEditUnlocked) return;
  const viewed = getViewedWeekEntry();
  if (!viewed) {
    ensureDailyPreChangeAutoSnapshot(true);
  }
  pushFullUndoSnapshot();

  const cleanName = String(removedName || '').trim().toLowerCase();

  if (!viewed) {
    if (board === 'ob' && catId) {
      obState.items[catId] = (obState.items[catId] || []).filter((i) => i.id !== itemId);
      saveObState(obState);
      if (syncManager) syncManager.schedulePushOb();
    } else if (board === 'mp') {
      mpState.columns.left = (mpState.columns.left || []).filter((i) => i.id !== itemId);
      mpState.columns.right = (mpState.columns.right || []).filter((i) => i.id !== itemId);
      saveMpState(mpState);
      if (syncManager) syncManager.schedulePushMp();
    }
    if (syncUpcomingWeeksInventory(obState, mpState, upcomingWeeksStore)) {
      persistUpcomingWeeksAndSync();
    }
  } else {
    if (board === 'ob' && catId) {
      viewed.orderBoard.items[catId] = (viewed.orderBoard.items[catId] || []).filter(
        (i) => i.id !== itemId
      );
      if (!Array.isArray(viewed.removedObKeys)) viewed.removedObKeys = [];
      viewed.removedObKeys.push(itemId);
      if (cleanName) viewed.removedObKeys.push(`name:${cleanName}`);

      // Also remove from This Week if inactive on This Week
      const curList = obState.items[catId] || [];
      const curMatch = curList.find(
        (i) => i.id === itemId || (cleanName && String(i.name || '').trim().toLowerCase() === cleanName)
      );
      if (curMatch && !itemHasOrderSpec(curMatch)) {
        obState.items[catId] = curList.filter((i) => i.id !== curMatch.id);
        saveObState(obState);
        if (syncManager) syncManager.schedulePushOb();
      }
    } else if (board === 'mp') {
      viewed.mixedPallets.columns.left = (viewed.mixedPallets.columns.left || []).filter(
        (i) => i.id !== itemId
      );
      viewed.mixedPallets.columns.right = (viewed.mixedPallets.columns.right || []).filter(
        (i) => i.id !== itemId
      );
      if (!Array.isArray(viewed.removedMpKeys)) viewed.removedMpKeys = [];
      viewed.removedMpKeys.push(itemId);
      if (cleanName) viewed.removedMpKeys.push(`name:${cleanName}`);

      const curAll = [...(mpState.columns.left || []), ...(mpState.columns.right || [])];
      const curMatch = curAll.find(
        (i) => i.id === itemId || (cleanName && String(i.name || '').trim().toLowerCase() === cleanName)
      );
      if (curMatch && !isMpItemActive(curMatch)) {
        mpState.columns.left = (mpState.columns.left || []).filter((i) => i.id !== curMatch.id);
        mpState.columns.right = (mpState.columns.right || []).filter((i) => i.id !== curMatch.id);
        saveMpState(mpState);
        if (syncManager) syncManager.schedulePushMp();
      }
    }

    syncUpcomingWeeksInventory(obState, mpState, upcomingWeeksStore);
    persistUpcomingWeeksAndSync();
  }

  refreshPrevWeekLookup();
  renderAll();
  showToast(`Deleted "${removedName}"`, true);
}

function undo() {
  if (!isEditUnlocked || !historyStack.length) return;
  closePopover();
  const prev = historyStack.pop();
  obState = normalizeObState(prev.obState);
  mpState = normalizeMpState(prev.mpState);
  upcomingWeeksStore = normalizeUpcomingWeeksStore(prev.upcomingWeeksStore);
  activeWeekId =
    prev.activeWeekId &&
    prev.activeWeekId !== 'current' &&
    upcomingWeeksStore.weeks.some((w) => w.id === prev.activeWeekId)
      ? prev.activeWeekId
      : 'current';
  saveActiveWeekPref();

  saveObState(obState);
  saveMpState(mpState);
  upcomingWeeksStore = saveUpcomingWeeksStore(upcomingWeeksStore);
  if (syncManager) {
    syncManager.schedulePushOb();
    syncManager.schedulePushMp();
    syncManager.schedulePushWeeks();
  }
  renderAll();
  showToast('Undid last change', false);
}

// ---------- Instantiate Controllers ----------
const controllerCtx = {
  popoverEl,
  getObState: getViewedObState,
  getMpState: getViewedMpState,
  getSnapshotStore: () => snapshotStore,
  getActiveViewMode: () => activeViewMode,
  getGlobalFilter: () => globalFilter,
  getActiveWeekId: () => (getViewedWeekEntry() ? activeWeekId : 'current'),
  isViewingUpcomingWeek: () => Boolean(getViewedWeekEntry()),
  getPrevWeekWip: (board, item) => {
    if (!activePrevWeekLookup) return null;
    return board === 'ob'
      ? activePrevWeekLookup.getObWip(item)
      : activePrevWeekLookup.getMpWip(item);
  },
  switchToPreviousWeek: () => {
    const viewed = getViewedWeekEntry();
    if (!viewed) return;
    const idx = upcomingWeeksStore.weeks.findIndex((w) => w.id === viewed.id);
    switchActiveWeek(idx <= 0 ? 'current' : upcomingWeeksStore.weeks[idx - 1].id);
  },
  isEditUnlocked: () => isEditUnlocked,
  beforeFirstDailyChange: () => {
    if (!getViewedWeekEntry()) ensureDailyPreChangeAutoSnapshot(true);
  },
  pushUndoSnapshot,
  mutateOb,
  mutateMp,
  persistMpSilent,
  discardEmptyNewObItem,
  captureSnapshot: (note, silent) => captureManualSnapshot(note, silent),
  captureManualSnapshot: () => captureManualSnapshot('', false),
  refreshSnapshotsFromCloud: () => {
    if (syncManager) syncManager.pullSnapshotsNow();
  },
  updateSnapshotNote,
  deleteSnapshot,
  openSortOrganizerModal,
  reSortObCategoryAllWeeks,
  reSortMpAllWeeks,
  previewLinkedOrder2Header,
  updateLinkedOrder2Header,
  deleteCatalogItem,
  positionPopover,
  clampPopover,
  closePopover,
  onInteractionSettled: () => queueMicrotask(applyPendingRemoteIfSafe),
};

const obController = createOrderBoardController(controllerCtx);
const mpController = createMixedPalletsController(controllerCtx);
const snapshotViewer = createSnapshotViewerController(controllerCtx);
woController = createWorkOrdersController(controllerCtx);

takeSnapshotBtn.addEventListener('click', () => captureManualSnapshot('', false));
openSnapshotsBtn.addEventListener('click', () => snapshotViewer.open());

// ---------- Overnight Clock-Cycle & First-Use Watcher ----------
function handleFirstDailyUseInteraction(e) {
  if (!isEditUnlocked || !initialSyncSettled) return;
  if (snapshotViewer.isOpen()) return;
  if (
    e.target &&
    e.target.closest &&
    e.target.closest('#takeSnapshotBtn, #openSnapshotsBtn, #themeToggleBtn, #syncPillBtn, #lockPillBtn')
  ) {
    return;
  }
  const todayKey = getLocalDayKey();
  if (snapshotStore.lastAutoSnapDay !== todayKey) {
    ensureDailyPreChangeAutoSnapshot(false);
  }
}

window.addEventListener('pointerdown', handleFirstDailyUseInteraction, true);
window.addEventListener('keydown', handleFirstDailyUseInteraction, true);

setInterval(() => {
  snapshotViewer.updateTopBadge();
}, 30000);

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    snapshotViewer.updateTopBadge();
  }
});

// ---------- Edit Lock (Read-Only View Default + Per-Device PIN Unlock) ----------
function applyEditLockUI() {
  document.body.classList.toggle('is-readonly', !isEditUnlocked);
  const snapControls = document.querySelector('.snapshot-controls');
  if (snapControls) snapControls.hidden = !isEditUnlocked;
  if (syncPillBtn) syncPillBtn.hidden = !isEditUnlocked;

  if (lockPillBtn && lockIconEl && lockLabelEl) {
    lockPillBtn.classList.toggle('is-unlocked', isEditUnlocked);
    lockLabelEl.textContent = isEditUnlocked ? 'Edit' : 'View';
    lockPillBtn.title = isEditUnlocked
      ? 'Editing unlocked — click to lock or change PIN'
      : 'Read-only mode — click to unlock editing';
    lockIconEl.innerHTML = isEditUnlocked
      ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/></svg>'
      : '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>';
  }
  if (woController) woController.syncVisibility();
  scheduleSplitTopbarSync();
}

function setEditUnlocked(unlocked) {
  isEditUnlocked = Boolean(unlocked);
  try {
    localStorage.setItem(scopedPrefKey(EDIT_UNLOCKED_BASE), isEditUnlocked ? 'true' : 'false');
  } catch {}
  applyEditLockUI();
  if (!isEditUnlocked) {
    obController.resetTransientEditing();
    if (snapshotViewer.isOpen()) snapshotViewer.close();
  }
  closePopover();
  renderAll();
  snapshotViewer.renderViewer();

  if (isEditUnlocked && syncManager && syncManager.isConfigured()) {
    syncManager.pullAllIfEmptyThenSeed();
  }
}

function openLockPopover(anchorEl, onUnlockedCallback = null) {
  const currentPin = getEffectivePin();

  if (!isEditUnlocked) {
    popoverEl.innerHTML = `
      <div class="pop-header">
        <div>
          <h3 class="pop-title">Unlock Editing</h3>
          <div class="pop-subtitle">Boards are read-only on this device</div>
        </div>
        <button type="button" class="pop-close" data-close aria-label="Close">&times;</button>
      </div>

      <form id="unlockPinForm" class="pop-section" autocomplete="off">
        <label class="pop-label" for="unlockPinInput">Enter Edit PIN</label>
        <input id="unlockPinInput" name="editPin" type="password" inputmode="numeric" class="pop-input center" placeholder="PIN" autocomplete="off" />
        <div class="inline-hint" id="pinErrorMsg" style="color:var(--danger); display:none; margin-top:6px;">Incorrect PIN</div>
        <div class="inline-hint" style="margin-top:6px;">Unlocks both Order Board &amp; Mixed Pallets on this device.</div>
      </form>

      <div class="pop-footer">
        <button type="button" class="btn-secondary" data-close>Cancel</button>
        <button type="button" class="btn-primary" data-unlock-submit>Unlock</button>
      </div>
    `;

    for (const c of popoverEl.querySelectorAll('[data-close]')) {
      c.addEventListener('click', closePopover);
    }

    const form = popoverEl.querySelector('#unlockPinForm');
    const input = popoverEl.querySelector('#unlockPinInput');
    const errEl = popoverEl.querySelector('#pinErrorMsg');

    const tryUnlock = () => {
      if (input.value.trim() === currentPin) {
        closePopover();
        setEditUnlocked(true);
        showToast('Editing unlocked on this device', false);
        if (onUnlockedCallback) onUnlockedCallback();
      } else {
        errEl.style.display = 'block';
        input.select();
        input.focus();
      }
    };

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      tryUnlock();
    });
    popoverEl.querySelector('[data-unlock-submit]').addEventListener('click', tryUnlock);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        tryUnlock();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        closePopover();
      } else {
        errEl.style.display = 'none';
      }
    });

    positionPopover(anchorEl);
    input.focus();
    return;
  }

  popoverEl.innerHTML = `
    <div class="pop-header">
      <div>
        <h3 class="pop-title">Editing Unlocked</h3>
        <div class="pop-subtitle">Order Board &amp; Mixed Pallets are editable</div>
      </div>
      <button type="button" class="pop-close" data-close aria-label="Close">&times;</button>
    </div>

    <div class="pop-section">
      <button type="button" class="btn-secondary" style="width:100%;" data-lock-now>
        Switch to Read-Only (View Mode)
      </button>
    </div>

    <div class="pop-section" style="border-top:1px solid var(--border-card); padding-top:11px;">
      <label class="pop-label" for="newPinInput">Change Shared Edit PIN</label>
      <div class="stepper-row">
        <input id="newPinInput" type="text" inputmode="numeric" class="pop-input center" value="${escapeAttr(currentPin)}" placeholder="4+ digits" autocomplete="off" />
        <button type="button" class="btn-primary" data-save-pin>Update</button>
      </div>
    </div>
  `;

  popoverEl.querySelector('[data-close]').addEventListener('click', closePopover);
  popoverEl.querySelector('[data-lock-now]').addEventListener('click', () => {
    closePopover();
    setEditUnlocked(false);
    showToast('Switched to View-only mode', false);
  });

  const pinInp = popoverEl.querySelector('#newPinInput');
  const savePin = () => {
    const nextPin = pinInp.value.trim();
    if (!nextPin) {
      pinInp.focus();
      return;
    }
    closePopover();
    obState.editPin = nextPin;
    mpState.editPin = nextPin;
    saveObState(obState);
    saveMpState(mpState);
    if (syncManager) {
      syncManager.schedulePushOb();
      syncManager.schedulePushMp();
    }
    showToast('Updated shared Edit PIN', false);
  };

  popoverEl.querySelector('[data-save-pin]').addEventListener('click', savePin);
  pinInp.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      savePin();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closePopover();
    }
  });

  positionPopover(anchorEl);
}

lockPillBtn.addEventListener('click', () => openLockPopover(lockPillBtn));

// ---------- Remote Sync Buffering (Per-Pane & Idle-Cursor Safe) ----------
const ACTIVE_TYPING_GRACE_MS = 2200;
let lastLocalInputAt = 0;
let idleRemoteApplyTimer = null;

function scheduleIdleRemoteApply() {
  if (idleRemoteApplyTimer) clearTimeout(idleRemoteApplyTimer);
  idleRemoteApplyTimer = setTimeout(() => {
    idleRemoteApplyTimer = null;
    applyPendingRemoteIfSafe();
  }, ACTIVE_TYPING_GRACE_MS + 120);
}

document.addEventListener(
  'input',
  () => {
    lastLocalInputAt = Date.now();
    if (pendingRemoteOb || pendingRemoteMp || pendingRemoteWeeks) {
      scheduleIdleRemoteApply();
    }
  },
  true
);

function isOverlayBlockingSync() {
  return Boolean(
    isSortOrgDragging ||
      !popoverEl.hidden ||
      isSortOrganizerOpen() ||
      (woController && woController.isBusy())
  );
}

function isActivelyTypingInPane(paneEl) {
  const active = document.activeElement;
  if (!active || active.tagName !== 'INPUT' || active.readOnly) return false;
  if (paneEl && !paneEl.contains(active)) return false;
  return Date.now() - lastLocalInputAt < ACTIVE_TYPING_GRACE_MS;
}

function canApplyRemoteObNow() {
  if (isOverlayBlockingSync() || obController.isBusy()) return false;
  if (isActivelyTypingInPane(orderPaneEl)) return false;
  return true;
}

function canApplyRemoteMpNow() {
  if (isOverlayBlockingSync() || mpController.isBusy() || mpSilentSaveTimer) return false;
  if (isActivelyTypingInPane(mixedPaneEl)) return false;
  return true;
}

function captureFocusedInputDescriptor(paneEl) {
  const active = document.activeElement;
  if (!active || active.tagName !== 'INPUT' || !paneEl || !paneEl.contains(active)) return null;
  let selStart = null;
  let selEnd = null;
  try {
    selStart = active.selectionStart;
    selEnd = active.selectionEnd;
  } catch {}
  return {
    id: active.id || '',
    itemId: active.dataset?.itemId || '',
    field: active.dataset?.field || '',
    selStart,
    selEnd,
  };
}

function restoreFocusedInputDescriptor(paneEl, desc) {
  if (!desc || !paneEl) return;
  let target = null;
  if (desc.id) {
    const byId = document.getElementById(desc.id);
    if (byId && paneEl.contains(byId)) target = byId;
  } else if (desc.itemId && desc.field) {
    target = paneEl.querySelector(
      `input[data-item-id="${CSS.escape(desc.itemId)}"][data-field="${CSS.escape(desc.field)}"]`
    );
  }
  if (!target || document.activeElement === target) return;
  target.focus({ preventScroll: true });
  if (desc.selStart !== null && desc.selEnd !== null) {
    try {
      target.setSelectionRange(desc.selStart, desc.selEnd);
    } catch {}
  }
}

function applyRemoteObNow(incoming) {
  const focusDesc = captureFocusedInputDescriptor(orderPaneEl);
  obState = normalizeObState(incoming);
  saveObState(obState);
  if (initialSyncSettled) {
    syncUpcomingWeeksInventory(obState, mpState, upcomingWeeksStore);
    saveUpcomingWeeksStore(upcomingWeeksStore);
  }
  refreshPrevWeekLookup();
  renderWeeksUI();
  obController.render();
  snapshotViewer.updateTopBadge();
  restoreFocusedInputDescriptor(orderPaneEl, focusDesc);
}

function applyRemoteMpNow(incoming) {
  const focusDesc = captureFocusedInputDescriptor(mixedPaneEl);
  mpState = normalizeMpState(incoming);
  saveMpState(mpState);
  if (initialSyncSettled) {
    syncUpcomingWeeksInventory(obState, mpState, upcomingWeeksStore);
    saveUpcomingWeeksStore(upcomingWeeksStore);
  }
  refreshPrevWeekLookup();
  renderWeeksUI();
  mpController.render();
  snapshotViewer.updateTopBadge();
  restoreFocusedInputDescriptor(mixedPaneEl, focusDesc);
}

function applyPendingRemoteIfSafe() {
  if (pendingRemoteOb && canApplyRemoteObNow()) {
    const incoming = pendingRemoteOb;
    pendingRemoteOb = null;
    applyRemoteObNow(incoming);
  }
  if (pendingRemoteMp && canApplyRemoteMpNow()) {
    const incoming = pendingRemoteMp;
    pendingRemoteMp = null;
    applyRemoteMpNow(incoming);
  }
  if (pendingRemoteWeeks && canApplyRemoteObNow() && canApplyRemoteMpNow()) {
    const incoming = pendingRemoteWeeks;
    pendingRemoteWeeks = null;
    upcomingWeeksStore = normalizeUpcomingWeeksStore(incoming);
    if (initialSyncSettled) {
      syncUpcomingWeeksInventory(obState, mpState, upcomingWeeksStore);
    }
    saveUpcomingWeeksStore(upcomingWeeksStore);
    renderAll();
  }
  if (pendingRemoteOb || pendingRemoteMp || pendingRemoteWeeks) {
    scheduleIdleRemoteApply();
  }
}

document.addEventListener('focusout', () => {
  setTimeout(applyPendingRemoteIfSafe, 140);
});

function updateSyncPill(info) {
  if (!syncPillBtn || !syncLabelEl) return;
  syncPillBtn.classList.remove('is-live', 'is-connecting', 'is-offline', 'is-permission', 'is-error');
  if (info.status === 'live') {
    syncPillBtn.classList.add('is-live');
    syncLabelEl.textContent = 'Live';
  } else if (info.status === 'connecting') {
    syncPillBtn.classList.add('is-connecting');
    syncLabelEl.textContent = 'Syncing…';
  } else if (info.status === 'offline') {
    syncPillBtn.classList.add('is-offline');
    syncLabelEl.textContent = 'Offline';
  } else if (info.status === 'permission') {
    syncPillBtn.classList.add('is-permission');
    syncLabelEl.textContent = 'Setup Sync';
  } else if (info.status === 'error') {
    syncPillBtn.classList.add('is-error');
    syncLabelEl.textContent = 'Sync Error';
  } else {
    syncLabelEl.textContent = 'Local';
  }
  syncPillBtn.title = `${info.message} — click for sync settings`;
}

function openSyncPopover(anchorEl) {
  const cfg = syncManager.config;
  const st = syncManager.status;
  const shareUrl = syncManager.buildShareLink();
  const ruleSnippet = `"order_boards": {\n  "$boardId": { ".read": true, ".write": true }\n},\n"mixed_pallets": {\n  "$boardId": { ".read": true, ".write": true }\n}`;

  popoverEl.innerHTML = `
    <div class="pop-header">
      <div>
        <h3 class="pop-title">Live Multi-Device Sync</h3>
        <div class="pop-subtitle">${escapeHtml(syncManager.statusMessage)}</div>
      </div>
      <button type="button" class="pop-close" data-close aria-label="Close">&times;</button>
    </div>

    ${
      st === 'permission'
        ? `
      <div class="pop-section">
        <div class="sync-alert">
          <strong>Firebase rules needed:</strong>
          <div class="rule-code-box">${escapeHtml(ruleSnippet)}</div>
        </div>
      </div>
    `
        : ''
    }

    <div class="pop-section">
      <div class="toggle-card ${cfg.enabled ? 'is-on' : ''}">
        <label class="toggle-row">
          <div>
            <div class="toggle-row-title">Enable Live Sync</div>
            <div class="toggle-row-sub">Syncs Current Week, Staged Weeks &amp; latest 5 snapshots</div>
          </div>
          <input type="checkbox" class="switch" id="syncEnabledSwitch" ${cfg.enabled ? 'checked' : ''} />
        </label>
      </div>
    </div>

    <div class="pop-section">
      <label class="pop-label" for="syncBoardIdInput">Shared Board ID</label>
      <input id="syncBoardIdInput" type="text" class="pop-input" value="${escapeAttr(cfg.boardId)}" placeholder="${DEFAULT_BOARD_ID}" autocomplete="off" />
    </div>

    <div class="pop-section">
      <label class="pop-label" for="syncDbUrlInput">Firebase Realtime Database URL</label>
      <input id="syncDbUrlInput" type="url" class="pop-input" value="${escapeAttr(cfg.dbUrl)}" placeholder="${DEFAULT_FIREBASE_URL}" autocomplete="off" />
    </div>

    ${
      shareUrl
        ? `
      <div class="pop-section">
        <span class="pop-label">Coworker / Phone Link</span>
        <div class="stepper-row">
          <input type="text" class="pop-input" value="${escapeAttr(shareUrl)}" readonly />
          <button type="button" class="btn-secondary" data-copy-share>Copy</button>
        </div>
      </div>
    `
        : ''
    }

    <div class="pop-footer">
      <button type="button" class="btn-secondary" data-sync-now>Sync now</button>
      <button type="button" class="btn-primary" data-save-sync>Save &amp; Connect</button>
    </div>
  `;

  popoverEl.querySelector('[data-close]').addEventListener('click', closePopover);

  const copyShareBtn = popoverEl.querySelector('[data-copy-share]');
  if (copyShareBtn) {
    copyShareBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(shareUrl);
        copyShareBtn.textContent = 'Copied ✓';
      } catch {}
    });
  }

  popoverEl.querySelector('[data-sync-now]').addEventListener('click', async () => {
    closePopover();
    const res = await syncManager.connect();
    if (res?.ok) showToast('Synced boards live', false);
  });

  popoverEl.querySelector('[data-save-sync]').addEventListener('click', async () => {
    const enabled = popoverEl.querySelector('#syncEnabledSwitch').checked;
    const boardId = popoverEl.querySelector('#syncBoardIdInput').value;
    const dbUrl = popoverEl.querySelector('#syncDbUrlInput').value;
    closePopover();
    const res = await syncManager.configure({ dbUrl, boardId, enabled });
    if (res?.ok && enabled) showToast('Live sync connected!', false);
  });

  popoverEl.onkeydown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      closePopover();
    }
  };

  positionPopover(anchorEl);
}

syncPillBtn.addEventListener('click', () => openSyncPopover(syncPillBtn));

// ---------- Global Keyboard Shortcuts ----------
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
    if (document.activeElement?.tagName === 'INPUT') return;
    e.preventDefault();
    undo();
  } else if (e.altKey && !e.ctrlKey && !e.metaKey) {
    if (e.key === '1') {
      e.preventDefault();
      setViewMode('order');
    } else if (e.key === '2') {
      e.preventDefault();
      setViewMode('split');
    } else if (e.key === '3') {
      e.preventDefault();
      setViewMode('mixed');
    }
  } else if (e.key === 'Escape') {
    if (!popoverEl.hidden) {
      closePopover();
    } else if (isSortOrganizerOpen()) {
      closeSortOrganizerModal();
    } else if (snapshotViewer.isOpen()) {
      snapshotViewer.close();
    }
  }
});

// ---------- PWA Install & Service Worker ----------
let deferredInstallPrompt = null;

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  if (installAppBtn) installAppBtn.hidden = false;
});

window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null;
  if (installAppBtn) installAppBtn.hidden = true;
  showToast('Order Progress installed!', false);
});

if (installAppBtn) {
  installAppBtn.addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    const choice = await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    if (choice.outcome === 'accepted') installAppBtn.hidden = true;
  });
}

if ('serviceWorker' in navigator) {
  const isLocalDev =
    window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost';
  window.addEventListener('load', () => {
    if (isLocalDev) {
      navigator.serviceWorker.getRegistrations().then((regs) => {
        for (const reg of regs) reg.unregister();
      });
      return;
    }
    navigator.serviceWorker.register('./sw.js?v=12').catch((err) => {
      console.warn('Service worker registration failed:', err);
    });
  });
}

// ---------- Split View Topbar Height Alignment ----------
function syncSplitTopbarHeights() {
  if (!workspaceGridEl || !obTopbarEl || !mpTopbarEl) return;
  const isSplitSideBySide =
    activeViewMode === 'split' &&
    window.innerWidth > 1040 &&
    Math.abs(orderPaneEl.getBoundingClientRect().top - mixedPaneEl.getBoundingClientRect().top) < 4;

  if (!isSplitSideBySide) {
    if (lastSyncedTopbarMinH !== '') {
      workspaceGridEl.style.removeProperty('--split-topbar-min-h');
      lastSyncedTopbarMinH = '';
    }
    return;
  }

  // Temporarily clear synced min-height to measure both natural heights cleanly
  workspaceGridEl.style.removeProperty('--split-topbar-min-h');
  const obH = obTopbarEl.offsetHeight;
  const mpH = mpTopbarEl.offsetHeight;
  const maxH = Math.max(obH, mpH);
  const nextVal = maxH > 0 ? `${maxH}px` : '';
  if (nextVal) {
    workspaceGridEl.style.setProperty('--split-topbar-min-h', nextVal);
  }
  lastSyncedTopbarMinH = nextVal;
}

function scheduleSplitTopbarSync() {
  if (topbarSyncRaf) cancelAnimationFrame(topbarSyncRaf);
  topbarSyncRaf = requestAnimationFrame(() => {
    topbarSyncRaf = 0;
    syncSplitTopbarHeights();
  });
}

if (typeof ResizeObserver !== 'undefined' && obTopbarEl && mpTopbarEl) {
  const topbarRo = new ResizeObserver(scheduleSplitTopbarSync);
  topbarRo.observe(workspaceGridEl);
  topbarRo.observe(obTopbarEl);
  topbarRo.observe(mpTopbarEl);
}
window.addEventListener('resize', scheduleSplitTopbarSync);

// ---------- Boot ----------
applyTheme(activeTheme);
setViewMode(activeViewMode);
applyEditLockUI();
renderAll();
scheduleSplitTopbarSync();

syncManager = new UnifiedSyncManager({
  getObSharedState: () => (isEditUnlocked ? obState : null),
  getMpSharedState: () => (isEditUnlocked ? mpState : null),
  getSnapshotsSharedState: () => (isEditUnlocked ? snapshotStore : null),
  getWeeksSharedState: () => (isEditUnlocked ? upcomingWeeksStore : null),
  onRemoteObState: (remote) => {
    if (canApplyRemoteObNow()) {
      applyRemoteObNow(remote);
    } else {
      pendingRemoteOb = remote;
      scheduleIdleRemoteApply();
    }
  },
  onRemoteMpState: (remote) => {
    if (canApplyRemoteMpNow()) {
      applyRemoteMpNow(remote);
    } else {
      pendingRemoteMp = remote;
      scheduleIdleRemoteApply();
    }
  },
  onRemoteWeeks: (remote) => {
    if (canApplyRemoteObNow() && canApplyRemoteMpNow()) {
      upcomingWeeksStore = normalizeUpcomingWeeksStore(remote);
      if (initialSyncSettled) {
        syncUpcomingWeeksInventory(obState, mpState, upcomingWeeksStore);
      }
      saveUpcomingWeeksStore(upcomingWeeksStore);
      renderAll();
    } else {
      pendingRemoteWeeks = remote;
      scheduleIdleRemoteApply();
    }
  },
  onRemoteSnapshots: (remote) => {
    snapshotStore = normalizeSnapshotStore(remote);
    saveSnapshotStore(snapshotStore);
    snapshotViewer.updateTopBadge();
    if (snapshotViewer.isOpen()) snapshotViewer.renderViewer();
  },
  onStatusChange: updateSyncPill,
});

syncManager.applyParamsFromUrl();
syncManager
  .connect()
  .then((res) => {
    initialSyncSettled = true;
    const weeksReconciled = syncUpcomingWeeksInventory(obState, mpState, upcomingWeeksStore);
    if (weeksReconciled) {
      upcomingWeeksStore = saveUpcomingWeeksStore(upcomingWeeksStore);
      renderAll();
      if (isEditUnlocked && res?.ok) {
        syncManager.schedulePushWeeks();
      }
    }
    snapshotViewer.updateTopBadge();
  })
  .catch(() => {
    initialSyncSettled = true;
    snapshotViewer.updateTopBadge();
  });
