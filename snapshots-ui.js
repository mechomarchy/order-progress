// ==========================================================================
// 5-SLOT ROLLING SNAPSHOT CATALOG & READ-ONLY SNAPSHOT VIEWER UI
// - Pre-selects the most recent snapshot (#1) when opened for 1-click lookup
// - Automatically captures a pre-change snapshot on the first edit after each
//   local midnight clock-cycle rollover, plus manual "+ Snapshot" anytime
// - Strictly read-only viewer: NEVER overwrites or populates the live front page
// ==========================================================================

import { MAX_SNAPSHOTS, getLocalDayKey, summarizeSnapshot } from './data.js?v=11';
import { renderOrderBoardSnapshotPane } from './order-board-ui.js?v=11';
import { renderMixedPalletsSnapshotPane } from './mixed-pallets-ui.js?v=11';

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

export function formatSnapshotTimestamp(ts) {
  try {
    const d = new Date(ts);
    const dayStr = d.toLocaleDateString(undefined, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    });
    const timeStr = d.toLocaleTimeString(undefined, {
      hour: 'numeric',
      minute: '2-digit',
    });
    return `${dayStr} · ${timeStr}`;
  } catch {
    return 'Snapshot';
  }
}

export function formatRelativeAge(ts) {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 45) return 'just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

export function createSnapshotViewerController(ctx) {
  const backdropEl = document.getElementById('snapshotBackdrop');
  const modalEl = document.getElementById('snapshotModal');
  const closeBtn = document.getElementById('closeSnapshotModalBtn');
  const modalTakeBtn = document.getElementById('modalTakeSnapshotBtn');
  const railEl = document.getElementById('snapshotCatalogRail');
  const inspectorBarEl = document.getElementById('snapshotInspectorBar');
  const selectedMetaEl = document.getElementById('snapshotSelectedMeta');
  const snapViewPillsEl = document.getElementById('snapViewPills');
  const snapFilterPillsEl = document.getElementById('snapFilterPills');
  const viewportEl = document.getElementById('snapshotViewport');

  const topCountBadge = document.getElementById('snapshotCountBadge');
  const openSnapshotsBtn = document.getElementById('openSnapshotsBtn');
  const takeSnapshotBtn = document.getElementById('takeSnapshotBtn');

  let selectedId = null;
  let viewerMode = 'split'; // 'order' | 'split' | 'mixed'
  let viewerFilter = 'all'; // 'all' | 'open' | 'order1' | 'order2' | 'pfg'

  function getSnapshots() {
    return ctx.getSnapshotStore().snapshots || [];
  }

  function updateTopBadge() {
    const store = ctx.getSnapshotStore();
    const list = store.snapshots || [];
    const count = list.length;
    if (topCountBadge) topCountBadge.textContent = `${count}/${MAX_SNAPSHOTS}`;
    if (openSnapshotsBtn) openSnapshotsBtn.classList.toggle('has-snapshots', count > 0);

    const todayKey = getLocalDayKey();
    const armedForToday = store.lastAutoSnapDay !== todayKey;
    if (takeSnapshotBtn) {
      takeSnapshotBtn.title = armedForToday
        ? `Take a manual snapshot anytime (keeps ${MAX_SNAPSHOTS} most recent). Daily auto-snapshot is also armed for your first edit today (${todayKey}).`
        : `Take an additional manual snapshot anytime (keeps ${MAX_SNAPSHOTS} most recent). Today's pre-edit auto-snapshot is already saved.`;
    }
  }

  function isOpen() {
    return !modalEl.hidden;
  }

  function open(preferSnapshotId = null) {
    ctx.closePopover();
    const list = getSnapshots();
    viewerMode = ctx.getActiveViewMode();
    viewerFilter = 'all';

    if (preferSnapshotId && list.some((s) => s.id === preferSnapshotId)) {
      selectedId = preferSnapshotId;
    } else {
      // Always default to the MOST RECENT snapshot (#1) when opening
      selectedId = list[0]?.id || null;
    }

    backdropEl.hidden = false;
    modalEl.hidden = false;
    renderViewer();
  }

  function close() {
    modalEl.hidden = true;
    backdropEl.hidden = true;
    viewportEl.innerHTML = '';
  }

  function renderViewer() {
    updateTopBadge();
    if (!isOpen()) return;

    const list = getSnapshots();
    const unlocked = ctx.isEditUnlocked();

    if (modalTakeBtn) {
      modalTakeBtn.hidden = !unlocked;
    }

    if (list.length > 0 && !list.some((s) => s.id === selectedId)) {
      selectedId = list[0].id;
    }

    // 1. Render 5-Slot Catalog Rail
    railEl.innerHTML = '';
    if (list.length === 0) {
      railEl.hidden = true;
      inspectorBarEl.hidden = true;
      viewportEl.innerHTML = `
        <div class="snapshot-empty-state">
          <h3>No Snapshots Cataloged Yet</h3>
          <p>
            An <strong>Auto-Snapshot</strong> is captured automatically right before your first edit after each new day rolls over, preserving the previous day's untouched boards.<br/><br/>
            You can also click <strong>+ Snapshot</strong> anytime throughout the day. Up to <strong>${MAX_SNAPSHOTS} most recent snapshots</strong> are kept automatically.
          </p>
          ${
            unlocked
              ? '<button type="button" class="btn-primary" id="emptyCaptureSnapBtn">+ Take Snapshot Now</button>'
              : '<div class="inline-hint">Unlock Edit mode in the top bar to take a manual snapshot.</div>'
          }
        </div>
      `;
      const emptyBtn = viewportEl.querySelector('#emptyCaptureSnapBtn');
      if (emptyBtn) {
        emptyBtn.addEventListener('click', () => {
          const created = ctx.captureManualSnapshot();
          if (created) {
            selectedId = created.id;
            renderViewer();
          }
        });
      }
      return;
    }

    railEl.hidden = false;
    inspectorBarEl.hidden = false;

    list.forEach((snap, idx) => {
      const summary = summarizeSnapshot(snap.orderBoard, snap.mixedPallets);
      const isSelected = snap.id === selectedId;
      const isAuto = snap.kind === 'auto';

      const card = document.createElement('button');
      card.type = 'button';
      card.className = `snap-slot-card ${isSelected ? 'is-selected' : ''}`;
      card.setAttribute('role', 'option');
      card.setAttribute('aria-selected', String(isSelected));

      const rankLabel =
        idx === 0
          ? `LATEST (#1) · ${isAuto ? 'AUTO' : 'MANUAL'}`
          : `#${idx + 1} · ${isAuto ? 'AUTO' : 'MANUAL'}`;

      const tagsHtml = summary.tags
        .slice(0, 3)
        .map((t) => `<span class="snap-mini-tag">${escapeHtml(t)}</span>`)
        .join('');

      card.innerHTML = `
        <div class="snap-card-top">
          <span class="snap-slot-rank ${idx === 0 ? 'is-latest' : ''}">${escapeHtml(rankLabel)}</span>
          <span class="snap-slot-age">${escapeHtml(formatRelativeAge(snap.createdAt))}</span>
        </div>
        <div class="snap-slot-time">${escapeHtml(formatSnapshotTimestamp(snap.createdAt))}</div>
        ${snap.note ? `<div class="snap-slot-note">${escapeHtml(snap.note)}</div>` : ''}
        <div class="snap-slot-tags">
          ${tagsHtml}
          <span class="snap-mini-tag">OB ${summary.obDone}/${summary.obAssigned}</span>
          <span class="snap-mini-tag">MP ${summary.mpDone}/${summary.mpOrdered}</span>
        </div>
      `;

      card.addEventListener('click', () => {
        selectedId = snap.id;
        renderViewer();
      });
      railEl.appendChild(card);
    });

    // 2. Render Selected Snapshot Inspector Sub-Bar
    const activeSnap = list.find((s) => s.id === selectedId) || list[0];
    const activeIdx = list.indexOf(activeSnap);
    const kindBadge = activeSnap.kind === 'auto' ? 'Auto Pre-Edit Snapshot' : 'Manual Snapshot';

    selectedMetaEl.innerHTML = `
      <span>Viewing <strong>#${activeIdx + 1}</strong> · ${escapeHtml(formatSnapshotTimestamp(activeSnap.createdAt))} (${escapeHtml(kindBadge)})</span>
      ${
        unlocked
          ? `
        <input type="text" class="snap-note-input" id="activeSnapNoteInput" value="${escapeAttr(activeSnap.note || '')}" placeholder="Optional label / note…" maxlength="80" aria-label="Snapshot note" />
        <button type="button" class="btn-danger-ghost" id="deleteActiveSnapBtn" title="Remove this snapshot from catalog">Delete</button>
      `
          : activeSnap.note
            ? `<span class="snap-mini-tag">${escapeHtml(activeSnap.note)}</span>`
            : ''
      }
    `;

    const noteInput = selectedMetaEl.querySelector('#activeSnapNoteInput');
    if (noteInput) {
      noteInput.addEventListener('change', () => {
        ctx.updateSnapshotNote(activeSnap.id, noteInput.value);
        renderViewer();
      });
      noteInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') noteInput.blur();
      });
    }

    const delBtn = selectedMetaEl.querySelector('#deleteActiveSnapBtn');
    if (delBtn) {
      delBtn.addEventListener('click', () => {
        ctx.deleteSnapshot(activeSnap.id);
        const remaining = getSnapshots();
        selectedId = remaining[0]?.id || null;
        renderViewer();
      });
    }

    for (const btn of snapViewPillsEl.querySelectorAll('[data-snap-view]')) {
      btn.classList.toggle('active', btn.dataset.snapView === viewerMode);
    }
    for (const btn of snapFilterPillsEl.querySelectorAll('[data-snap-filter]')) {
      btn.classList.toggle('active', btn.dataset.snapFilter === viewerFilter);
    }

    // 3. Render Read-Only Snapshot Viewport (NEVER touches live front page!)
    viewportEl.innerHTML = '';
    const grid = document.createElement('div');
    grid.className = 'snap-render-grid';
    grid.dataset.snapView = viewerMode;

    if (viewerMode === 'order' || viewerMode === 'split') {
      grid.appendChild(renderOrderBoardSnapshotPane(activeSnap.orderBoard, viewerFilter));
    }
    if (viewerMode === 'mixed' || viewerMode === 'split') {
      grid.appendChild(renderMixedPalletsSnapshotPane(activeSnap.mixedPallets, viewerFilter));
    }

    viewportEl.appendChild(grid);
  }

  // ---------- Event Listeners ----------
  backdropEl.addEventListener('click', close);
  closeBtn.addEventListener('click', close);

  if (modalTakeBtn) {
    modalTakeBtn.addEventListener('click', () => {
      const created = ctx.captureManualSnapshot();
      if (created) {
        selectedId = created.id;
        renderViewer();
      }
    });
  }

  snapViewPillsEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-snap-view]');
    if (!btn) return;
    viewerMode = btn.dataset.snapView;
    renderViewer();
  });

  snapFilterPillsEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-snap-filter]');
    if (!btn) return;
    viewerFilter = btn.dataset.snapFilter;
    renderViewer();
  });

  return {
    open,
    close,
    isOpen,
    renderViewer,
    updateTopBadge,
  };
}
