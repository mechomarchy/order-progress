// ==========================================================================
// UNIFIED APP COORDINATOR: ORDER BOARD + MIXED PALLETS
// - Top View Switcher: Order Board | Split (OB Left, MP Right) | Mixed Pallets
// - Theme Toggle: Omarchy Flexoki Light <-> Flexoki Dark
// - Rolling 5-Snapshot Archive: Clock-cycle daily auto-snapshot on first use /
//   pre-edit after midnight rollover + manual "+ Snapshot" anytime
// - Unified PIN Lock (View read-only default), Unified Undo, Unified Live Sync
// ==========================================================================

import {
  DEFAULT_EDIT_PIN,
  MAX_SNAPSHOTS,
  createSnapshotEntry,
  getActiveNamespace,
  getLocalDayKey,
  loadMpState,
  loadObState,
  loadSnapshotStore,
  normalizeMpState,
  normalizeObState,
  normalizeSnapshotStore,
  saveMpState,
  saveObState,
  saveSnapshotStore,
} from './data.js?v=1';
import {
  DEFAULT_BOARD_ID,
  DEFAULT_FIREBASE_URL,
  UnifiedSyncManager,
} from './sync.js?v=1';
import { createOrderBoardController } from './order-board-ui.js?v=1';
import { createMixedPalletsController } from './mixed-pallets-ui.js?v=1';
import { createSnapshotViewerController } from './snapshots-ui.js?v=1';

// ---------- Local Device Preference Keys ----------
const THEME_KEY = 'order-pallets:theme:v1';
const VIEW_MODE_KEY = 'order-pallets:view-mode:v1';
const EDIT_UNLOCKED_BASE = 'order-pallets:edit-unlocked:v1';
const LEGACY_OB_UNLOCKED = 'bakery-order-board:edit-unlocked:v1';
const LEGACY_MP_UNLOCKED = 'mixed-pallets:edit-unlocked:v1';

function getEditUnlockedKey() {
  const ns = getActiveNamespace();
  return ns ? `${EDIT_UNLOCKED_BASE}:${ns}` : EDIT_UNLOCKED_BASE;
}

// ---------- State ----------
let obState = loadObState();
let mpState = loadMpState();
let snapshotStore = loadSnapshotStore();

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

let isEditUnlocked = (() => {
  try {
    const key = getEditUnlockedKey();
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

let historyStack = []; // [{ target: 'ob' | 'mp', state }]
let toastTimer = null;
let pendingRemoteOb = null;
let pendingRemoteMp = null;
let initialSyncSettled = false;
let syncManager = null;

// ---------- DOM References ----------
const workspaceGridEl = document.getElementById('workspaceGrid');
const orderPaneEl = document.getElementById('orderPane');
const mixedPaneEl = document.getElementById('mixedPane');
const viewBtns = Array.from(document.querySelectorAll('[data-view-btn]'));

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
const toastEl = document.getElementById('toast');

// ---------- Escaping ----------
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

function cloneJson(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function getEffectivePin() {
  return (obState.editPin || mpState.editPin || DEFAULT_EDIT_PIN).trim() || DEFAULT_EDIT_PIN;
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
    themeIconEl.innerHTML = isDark
      ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>'
      : '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>';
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
}

for (const btn of viewBtns) {
  btn.addEventListener('click', () => {
    closePopover();
    setViewMode(btn.dataset.viewBtn);
  });
}

// Track focused pane in Split View for Omarchy active-window border highlight
orderPaneEl.addEventListener('pointerdown', () => {
  orderPaneEl.classList.add('is-focused-pane');
  mixedPaneEl.classList.remove('is-focused-pane');
});
mixedPaneEl.addEventListener('pointerdown', () => {
  mixedPaneEl.classList.add('is-focused-pane');
  orderPaneEl.classList.remove('is-focused-pane');
});

// ---------- Toast & Popover Lifecycle ----------
function showToast(message, showUndo = false, customAction = null) {
  clearTimeout(toastTimer);
  toastEl.innerHTML = '';
  const span = document.createElement('span');
  span.textContent = message;
  toastEl.appendChild(span);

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
  } else if (customAction) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'toast-undo';
    btn.textContent = customAction.label;
    btn.addEventListener('click', () => {
      toastEl.hidden = true;
      customAction.onClick();
    });
    toastEl.appendChild(btn);
  }

  toastEl.hidden = false;
  toastTimer = setTimeout(() => {
    toastEl.hidden = true;
  }, 4400);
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

/**
 * Checks whether the local wall-clock calendar day (YYYY-MM-DD) has rolled over
 * since `snapshotStore.lastAutoSnapDay`. Called BEFORE any first edit/use of a new day
 * (including when the app tab has been left open overnight across midnight!).
 */
function ensureDailyPreChangeAutoSnapshot(silentToast = false) {
  if (!isEditUnlocked) return null;
  const todayKey = getLocalDayKey();
  if (snapshotStore.lastAutoSnapDay === todayKey) return null;
  if (snapshotStore.snapshots.some((s) => s.autoDay === todayKey)) {
    snapshotStore.lastAutoSnapDay = todayKey;
    persistSnapshotStoreAndSync();
    return null;
  }

  // Avoid wasting one of the 5 slots if the untouched board is 100% identical to the latest snapshot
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

  const entry = createSnapshotEntry(obState, mpState, {
    kind: 'manual',
    note,
  });

  // If today's pre-edit auto-snapshot hadn't fired yet, taking a manual snapshot now
  // also satisfies today's baseline if no edits have happened yet.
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

// ---------- History, Mutations & Undo ----------
function pushUndoSnapshot(target, customState = null) {
  ensureDailyPreChangeAutoSnapshot(true);
  const snap = customState || cloneJson(target === 'ob' ? obState : mpState);
  historyStack.push({ target, state: snap });
  if (historyStack.length > 50) historyStack.shift();
}

function mutateOb(fn, toastMessage = null) {
  if (!isEditUnlocked) return;
  ensureDailyPreChangeAutoSnapshot(Boolean(toastMessage));
  historyStack.push({ target: 'ob', state: cloneJson(obState) });
  if (historyStack.length > 50) historyStack.shift();
  fn();
  saveObState(obState);
  if (syncManager) syncManager.schedulePushOb();
  obController.render();
  if (toastMessage) showToast(toastMessage, true);
}

function mutateMp(fn, toastMessage = null) {
  if (!isEditUnlocked) return;
  ensureDailyPreChangeAutoSnapshot(Boolean(toastMessage));
  historyStack.push({ target: 'mp', state: cloneJson(mpState) });
  if (historyStack.length > 50) historyStack.shift();
  fn();
  saveMpState(mpState);
  if (syncManager) syncManager.schedulePushMp();
  mpController.render();
  if (toastMessage) showToast(toastMessage, true);
}

function persistMpSilent() {
  saveMpState(mpState);
  if (syncManager) syncManager.schedulePushMp();
}

function discardEmptyNewObItem(catId, itemId) {
  obState.items[catId] = (obState.items[catId] || []).filter((i) => i.id !== itemId);
  if (historyStack.length && historyStack[historyStack.length - 1].target === 'ob') {
    historyStack.pop();
  }
  saveObState(obState);
  if (syncManager) syncManager.schedulePushOb();
  obController.render();
}

function undo() {
  if (!isEditUnlocked || !historyStack.length) return;
  closePopover();
  const last = historyStack.pop();
  if (last.target === 'ob') {
    obState = normalizeObState(last.state);
    saveObState(obState);
    if (syncManager) syncManager.schedulePushOb();
    obController.render();
    showToast('Undid last Order Board change', false);
  } else {
    mpState = normalizeMpState(last.state);
    saveMpState(mpState);
    if (syncManager) syncManager.schedulePushMp();
    mpController.render();
    showToast('Undid last Mixed Pallets change', false);
  }
}

// ---------- Instantiate Controllers ----------
const controllerCtx = {
  popoverEl,
  getObState: () => obState,
  getMpState: () => mpState,
  getSnapshotStore: () => snapshotStore,
  getActiveViewMode: () => activeViewMode,
  isEditUnlocked: () => isEditUnlocked,
  beforeFirstDailyChange: () => ensureDailyPreChangeAutoSnapshot(true),
  pushUndoSnapshot,
  mutateOb,
  mutateMp,
  persistMpSilent,
  discardEmptyNewObItem,
  captureSnapshot: (note, silent) => captureManualSnapshot(note, silent),
  captureManualSnapshot: () => captureManualSnapshot('', false),
  updateSnapshotNote,
  deleteSnapshot,
  positionPopover,
  clampPopover,
  closePopover,
  onInteractionSettled: () => queueMicrotask(applyPendingRemoteIfSafe),
};

const obController = createOrderBoardController(controllerCtx);
const mpController = createMixedPalletsController(controllerCtx);
const snapshotViewer = createSnapshotViewerController(controllerCtx);

takeSnapshotBtn.addEventListener('click', () => captureManualSnapshot('', false));
openSnapshotsBtn.addEventListener('click', () => snapshotViewer.open());

// ---------- Overnight Clock-Cycle & First-Use Watcher ----------
// 1. Capture-phase first-use listener: when the tab has been left open overnight
//    (or freshly synced on a new day) and the user interacts on an Edit-unlocked device,
//    immediately capture the untouched previous-day board BEFORE any click/key mutates state.
function handleFirstDailyUseInteraction(e) {
  if (!isEditUnlocked || !initialSyncSettled) return;
  if (snapshotViewer.isOpen()) return;
  // Ignore clicks on top-bar utility buttons (+ Snapshot, Snapshots, Theme, Sync, Lock)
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

// 2. 30-second clock watcher so an overnight tab immediately refreshes its armed status past midnight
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
}

function setEditUnlocked(unlocked) {
  isEditUnlocked = Boolean(unlocked);
  try {
    localStorage.setItem(getEditUnlockedKey(), isEditUnlocked ? 'true' : 'false');
  } catch {}
  applyEditLockUI();
  if (!isEditUnlocked) {
    obController.resetTransientEditing();
    if (snapshotViewer.isOpen()) snapshotViewer.close();
  }
  closePopover();
  obController.render();
  mpController.render();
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

      <div class="pop-section">
        <label class="pop-label" for="unlockPinInput">Enter Edit PIN</label>
        <input id="unlockPinInput" type="password" inputmode="numeric" class="pop-input center" placeholder="PIN" autocomplete="off" />
        <div class="inline-hint" id="pinErrorMsg" style="color:var(--danger); display:none; margin-top:6px;">Incorrect PIN</div>
        <div class="inline-hint" style="margin-top:6px;">Unlocks both Order Board &amp; Mixed Pallets on this device.</div>
      </div>

      <div class="pop-footer">
        <button type="button" class="btn-secondary" data-close>Cancel</button>
        <button type="button" class="btn-primary" data-unlock-submit>Unlock</button>
      </div>
    `;

    for (const c of popoverEl.querySelectorAll('[data-close]')) {
      c.addEventListener('click', closePopover);
    }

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

// ---------- Remote Sync Buffering & Popover ----------
function canApplyRemoteNow() {
  if (obController.isBusy() || mpController.isBusy()) return false;
  if (!popoverEl.hidden) return false;
  if (document.activeElement && document.activeElement.tagName === 'INPUT') return false;
  return true;
}

function applyPendingRemoteIfSafe() {
  if (!canApplyRemoteNow()) return;
  if (pendingRemoteOb) {
    const incoming = pendingRemoteOb;
    pendingRemoteOb = null;
    obState = normalizeObState(incoming);
    saveObState(obState);
    obController.render();
  }
  if (pendingRemoteMp) {
    const incoming = pendingRemoteMp;
    pendingRemoteMp = null;
    mpState = normalizeMpState(incoming);
    saveMpState(mpState);
    mpController.render();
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
            <div class="toggle-row-sub">Syncs Order Board, Mixed Pallets &amp; latest 5 snapshots</div>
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
    if (res?.ok) showToast('Synced both boards live', false);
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
    navigator.serviceWorker.register('./sw.js').catch((err) => {
      console.warn('Service worker registration failed:', err);
    });
  });
}

// ---------- Boot ----------
{
  const activeSandbox = new URLSearchParams(window.location.search).get('sandbox');
  if (activeSandbox) {
    for (const link of document.querySelectorAll('a[href^="./pallet-list.html"]')) {
      const u = new URL(link.getAttribute('href'), window.location.href);
      u.searchParams.set('sandbox', activeSandbox);
      link.setAttribute('href', `./pallet-list.html?${u.searchParams.toString()}`);
    }
  }
}
applyTheme(activeTheme);
setViewMode(activeViewMode);
applyEditLockUI();
obController.render();
mpController.render();
snapshotViewer.updateTopBadge();

syncManager = new UnifiedSyncManager({
  getObSharedState: () => (isEditUnlocked ? obState : null),
  getMpSharedState: () => (isEditUnlocked ? mpState : null),
  getSnapshotsSharedState: () => (isEditUnlocked ? snapshotStore : null),
  onRemoteObState: (remote) => {
    if (canApplyRemoteNow()) {
      obState = normalizeObState(remote);
      saveObState(obState);
      obController.render();
    } else {
      pendingRemoteOb = remote;
    }
  },
  onRemoteMpState: (remote) => {
    if (canApplyRemoteNow()) {
      mpState = normalizeMpState(remote);
      saveMpState(mpState);
      mpController.render();
    } else {
      pendingRemoteMp = remote;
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
syncManager.connect().finally(() => {
  initialSyncSettled = true;
  snapshotViewer.updateTopBadge();
});
