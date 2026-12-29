/* ==========================================================================
   WHEREFOUR WORK ORDERS COMPACT PANEL (EDIT-MODE ONLY)
   - Connects to the Companion Chromium Extension (`wherefour-bridge-extension`
     v2.3.0+) via window.postMessage handshake (`order-progress-app`).
   - Lists active `In production` and `Pending` Work Orders grouped by day
     directly underneath Mixed Pallets in Edit Mode (hidden in View Mode).
   - Ready steps show Product, Expected Yield, inline `Enter Results`
     (pre-filled Produced qty -> Enter to submit), and 2-click `Auto Complete`
     (`Auto Complete` -> `Confirm?` for 3s).
   - Completed items immediately collapse out of view so the next open item
     slides up without scrolling; optional `Done (N)` header pill peeks at
     finished items, and unpulled steps show a muted `Needs Pull ↗` link.
   ========================================================================== */

const BRIDGE_SOURCE_APP = 'order-progress-app';
const BRIDGE_SOURCE_EXT = 'wherefour-bridge-ext';
const WF_DEFAULT_ORIGIN = 'https://authenticgourmet.wherefour.com';
const PANEL_COLLAPSED_KEY = 'order-pallets:wo-panel-collapsed:v1';
const MIN_WO_EXT_MAJOR = 2;
const MIN_WO_EXT_MINOR = 4;
const MIN_WO_EXT_PATCH = 1;

let bridgeReqCounter = 0;

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeAttr(str) {
  return escapeHtml(str).replace(/'/g, '&#39;');
}

function supportsWorkOrdersVersion(verStr) {
  const m = String(verStr || '').match(/^(\d+)\.(\d+)(?:\.(\d+))?/);
  if (!m) return false;
  const major = Number(m[1]);
  const minor = Number(m[2]);
  const patch = Number(m[3] || 0);
  if (major !== MIN_WO_EXT_MAJOR) return major > MIN_WO_EXT_MAJOR;
  if (minor !== MIN_WO_EXT_MINOR) return minor > MIN_WO_EXT_MINOR;
  return patch >= MIN_WO_EXT_PATCH;
}

const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function formatWoDayHeading(wo) {
  const rawName = String(wo.name || '').trim();
  const rawDate = String(wo.wo_date || '').trim();
  const iso = String(wo.wo_date_iso || '').trim();

  let weekday = '';
  if (iso && /^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    const [y, m, d] = iso.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    if (!Number.isNaN(dt.getTime())) {
      weekday = WEEKDAY_NAMES[dt.getDay()] || '';
    }
  }

  const hasWeekdayInName = WEEKDAY_NAMES.some((w) =>
    rawName.toLowerCase().includes(w.toLowerCase()) ||
    new RegExp(`\\b${w.slice(0, 3)}\\b`, 'i').test(rawName)
  );

  if (rawName && hasWeekdayInName) {
    return rawName;
  }
  if (rawName && rawName !== rawDate) {
    return weekday ? `${weekday} ${rawDate || ''} · ${rawName}`.replace(/\s+/g, ' ').trim() : rawName;
  }
  const datePart = rawDate || rawName || iso;
  return weekday && datePart ? `${weekday} ${datePart}` : (datePart || 'Work Order');
}

function isHoldoverDate(isoDate) {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return false;
  const now = new Date();
  const todayIso = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-');
  return isoDate < todayIso;
}

class WorkOrdersBridgeClient {
  constructor({ onConnectionChange, onProgress } = {}) {
    this.onConnectionChange = onConnectionChange || (() => {});
    this.onProgress = onProgress || (() => {});
    this.connected = false;
    this.extensionVersion = null;
    this.loggedIn = null;
    this._pending = new Map();

    this._onMessage = this._onMessage.bind(this);
    window.addEventListener('message', this._onMessage);
  }

  _onMessage(event) {
    if (event.source !== window) return;
    const msg = event.data;
    if (!msg || msg.source !== BRIDGE_SOURCE_EXT) return;

    if (msg.type === 'WF_BRIDGE_HELLO' || msg.type === 'WF_BRIDGE_PONG') {
      const changed = !this.connected || this.extensionVersion !== (msg.version || '1.0.0');
      this.connected = true;
      this.extensionVersion = msg.version || '1.0.0';
      if (typeof msg.loggedIn === 'boolean') this.loggedIn = msg.loggedIn;
      if (changed) {
        this.onConnectionChange({
          connected: true,
          version: this.extensionVersion,
          loggedIn: this.loggedIn,
        });
      }
      return;
    }

    if (msg.type === 'WF_BRIDGE_PROGRESS') {
      this.onProgress(msg.payload || {});
      return;
    }

    if (msg.requestId && this._pending.has(msg.requestId)) {
      const { resolve, reject, timer } = this._pending.get(msg.requestId);
      clearTimeout(timer);
      this._pending.delete(msg.requestId);
      if (msg.error) {
        reject(new Error(msg.error));
      } else {
        resolve(msg.payload);
      }
    }
  }

  ping() {
    window.postMessage({ source: BRIDGE_SOURCE_APP, type: 'WF_BRIDGE_PING' }, '*');
  }

  _request(type, payload = {}, timeoutMs = 90000) {
    return new Promise((resolve, reject) => {
      if (!this.connected) {
        reject(new Error('BRIDGE_DISCONNECTED'));
        return;
      }
      const requestId = `wo_${++bridgeReqCounter}_${Date.now().toString(36)}`;
      const timer = setTimeout(() => {
        if (this._pending.has(requestId)) {
          this._pending.delete(requestId);
          reject(new Error('Wherefour bridge request timed out.'));
        }
      }, timeoutMs);
      this._pending.set(requestId, { resolve, reject, timer });
      window.postMessage({ source: BRIDGE_SOURCE_APP, type, requestId, payload }, '*');
    });
  }

  pullWorkOrders() {
    return this._request('WF_PULL_WORK_ORDERS', {}, 90000);
  }

  submitStepResults({ woId, stepId, producedAmount, enterResultsPath }) {
    return this._request(
      'WF_SUBMIT_WO_RESULTS',
      { woId, stepId, producedAmount, enterResultsPath },
      60000
    );
  }

  autoCompleteStep({ woId, stepId, autoResultsPath }) {
    return this._request(
      'WF_AUTOCOMPLETE_WO_STEP',
      { woId, stepId, autoResultsPath },
      60000
    );
  }
}

/* ---------- Sandbox-Only Mock Transport (`?sandbox=...&woMock=1`) ---------- */

function createSandboxMockTransport() {
  let mockWos = [
    {
      wo_id: 1325100,
      wo_number: 'WO299',
      name: 'Saturday 12/26/26',
      wo_date: '12/26/26',
      wo_date_iso: '2026-12-26',
      lot_code: 'auto',
      status: 'in_production',
      edit_path: '/production/work_orders/1325100/edit',
      steps: [
        {
          step_id: '2439101',
          step_number: 4,
          bom_title: 'Tiramisu Sheet',
          item_name: 'Tiramisu',
          kind_badge: 'BOM',
          expected_text: '32.0 cases',
          expected_qty: 32,
          expected_qty_raw: '32.0',
          expected_uom: 'cases',
          multiplier: '2.0x',
          state: 'ready',
          auto_complete_enabled: true,
          enter_results_path: '/production/work_orders/1325100/work_steps/2439101/results/new',
          auto_results_path: '/production/work_orders/1325100/work_steps/2439101/results/auto_results',
        },
        {
          step_id: '2439100',
          step_number: 1,
          bom_title: 'Sourdough Loaf',
          item_name: 'Sourdough',
          kind_badge: 'BOM',
          expected_text: '48.0 cases',
          expected_qty: 48,
          expected_qty_raw: '48.0',
          expected_uom: 'cases',
          multiplier: '3.0x',
          state: 'completed',
          produced_text: '48.0 cases',
          finished_at: '12/26/2026 03:15 PM',
          revise_results_path: '/production/work_orders/1325100/work_steps/2439100/results/edit',
        },
      ],
    },
    {
      wo_id: 1329754,
      wo_number: 'WO301',
      name: 'Monday 12/28/26',
      wo_date: '12/28/26',
      wo_date_iso: '2026-12-28',
      lot_code: 'auto',
      status: 'in_production',
      edit_path: '/production/work_orders/1329754/edit',
      steps: [
        {
          step_id: '2440454',
          step_number: 1,
          bom_title: 'Red Cow Buns',
          item_name: 'Red Cow Bun',
          kind_badge: 'BOM',
          expected_text: '175.5 cases',
          expected_qty: 175.5,
          expected_qty_raw: '175.5',
          expected_uom: 'cases',
          multiplier: '9.0x',
          state: 'ready',
          auto_complete_enabled: true,
          enter_results_path: '/production/work_orders/1329754/work_steps/2440454/results/new',
          auto_results_path: '/production/work_orders/1329754/work_steps/2440454/results/auto_results',
        },
        {
          step_id: '2440455',
          step_number: 2,
          bom_title: 'Multigrain Pullman',
          item_name: 'Multigrain',
          kind_badge: 'BOM',
          expected_text: '64.0 cases',
          expected_qty: 64,
          expected_qty_raw: '64.0',
          expected_uom: 'cases',
          multiplier: '4.0x',
          state: 'ready',
          auto_complete_enabled: true,
          enter_results_path: '/production/work_orders/1329754/work_steps/2440455/results/new',
          auto_results_path: '/production/work_orders/1329754/work_steps/2440455/results/auto_results',
        },
        {
          step_id: '2440462',
          step_number: 9,
          bom_title: 'Crave Coconut Cake (WIP)',
          item_name: 'Crave Coconut Cake (WIP)',
          kind_badge: 'BOM',
          expected_text: '34.0 pounds',
          expected_qty: 34,
          expected_qty_raw: '34.0',
          expected_uom: 'pounds',
          multiplier: '2.0x',
          state: 'needs_pull',
          auto_complete_enabled: false,
          pull_path: '/production/work_orders/1329754/work_steps/2440462/pulls/new',
        },
        {
          step_id: '2440465',
          step_number: 12,
          bom_title: 'Focaccia 1/2 Sheet',
          item_name: 'Focaccia 1/2',
          kind_badge: 'BOM',
          expected_text: '40.0 cases',
          expected_qty: 40,
          expected_qty_raw: '40.0',
          expected_uom: 'cases',
          multiplier: '2.0x',
          state: 'completed',
          produced_text: '40.0 cases',
          finished_at: '12/28/2026 01:44 PM',
          revise_results_path: '/production/work_orders/1329754/work_steps/2440465/results/edit',
        },
      ],
    },
    {
      wo_id: 1331691,
      wo_number: 'WO302',
      name: '12/29/26',
      wo_date: '12/29/26',
      wo_date_iso: '2026-12-29',
      lot_code: 'auto',
      status: 'pending',
      edit_path: '/production/work_orders/pending/1331691/edit',
      steps: [
        {
          step_id: 'pending_0',
          step_number: 1,
          bom_title: 'Lincoln Buns',
          item_name: 'Lincoln Buns',
          kind_badge: 'BOM',
          expected_text: '195.0 cases',
          expected_qty: 195,
          expected_qty_raw: '195.0',
          expected_uom: 'cases',
          multiplier: '10.0x',
          state: 'pending',
        },
        {
          step_id: 'pending_1',
          step_number: 2,
          bom_title: 'Sourdough (WIP)',
          item_name: 'Sourdough (WIP)',
          kind_badge: 'BOM',
          expected_text: '376.0 each',
          expected_qty: 376,
          expected_qty_raw: '376.0',
          expected_uom: 'each',
          multiplier: '4.0x',
          state: 'pending',
        },
      ],
    },
  ];

  function recomputeCounts(wo) {
    if (wo.status === 'pending') {
      wo.ready_count = 0;
      wo.needs_pull_count = 0;
      wo.completed_count = 0;
      wo.open_count = wo.steps.length;
      wo.total_steps = wo.steps.length;
      return wo;
    }
    const ready = wo.steps.filter((s) => s.state === 'ready').length;
    const pull = wo.steps.filter((s) => s.state === 'needs_pull').length;
    const done = wo.steps.filter((s) => s.state === 'completed').length;
    wo.ready_count = ready;
    wo.needs_pull_count = pull;
    wo.completed_count = done;
    wo.open_count = ready + pull;
    wo.total_steps = wo.steps.length;
    if (wo.open_count === 0 && wo.total_steps > 0) {
      wo.status = 'complete';
    }
    return wo;
  }

  mockWos.forEach(recomputeCounts);

  return {
    isMock: true,
    connected: true,
    extensionVersion: '2.4.1',
    ping() {},
    async pullWorkOrders() {
      await new Promise((r) => setTimeout(r, 40));
      return {
        synced_at: new Date().toISOString(),
        tenant_url: WF_DEFAULT_ORIGIN,
        work_orders: JSON.parse(
          JSON.stringify(mockWos.filter((w) => w.status === 'in_production' || w.status === 'pending'))
        ),
        errors: [],
      };
    },
    async submitStepResults({ woId, stepId, producedAmount }) {
      await new Promise((r) => setTimeout(r, 45));
      const wo = mockWos.find((w) => Number(w.wo_id) === Number(woId));
      if (!wo) throw new Error('Work Order not found');
      const step = wo.steps.find((s) => String(s.step_id) === String(stepId));
      if (!step) throw new Error('Step not found');
      step.state = 'completed';
      step.produced_text = `${producedAmount} ${step.expected_uom || ''}`.trim();
      step.finished_at = 'Just now';
      recomputeCounts(wo);
      return {
        ok: true,
        synced_at: new Date().toISOString(),
        work_order: JSON.parse(JSON.stringify(wo)),
      };
    },
    async autoCompleteStep({ woId, stepId }) {
      await new Promise((r) => setTimeout(r, 45));
      const wo = mockWos.find((w) => Number(w.wo_id) === Number(woId));
      if (!wo) throw new Error('Work Order not found');
      const step = wo.steps.find((s) => String(s.step_id) === String(stepId));
      if (!step) throw new Error('Step not found');
      step.state = 'completed';
      step.produced_text = step.expected_text;
      step.finished_at = 'Just now';
      recomputeCounts(wo);
      return {
        ok: true,
        synced_at: new Date().toISOString(),
        work_order: JSON.parse(JSON.stringify(wo)),
      };
    },
  };
}

/* ---------- UI Controller ---------- */

export function createWorkOrdersController(ctx) {
  const paneEl = document.getElementById('workOrdersPane');
  const summaryBadgeEl = document.getElementById('woSummaryBadge');
  const bridgeStatusEl = document.getElementById('woBridgeStatus');
  const refreshBtnEl = document.getElementById('woRefreshBtn');
  const collapseBtnEl = document.getElementById('woCollapsePaneBtn');
  const bodyEl = document.getElementById('woPaneBody');

  if (!paneEl || !bodyEl) {
    return {
      syncVisibility() {},
      refresh() {},
      isBusy: () => false,
    };
  }

  const params = new URLSearchParams(window.location.search);
  const useSandboxMock = Boolean(params.get('sandbox') && params.get('woMock') === '1');

  let tenantOrigin = WF_DEFAULT_ORIGIN;
  let workOrders = [];
  let isLoading = false;
  let hasLoadedOnce = false;
  let lastSyncedAt = 0;
  let lastError = '';
  let submitError = '';
  let progressText = '';

  let isPanelCollapsed = (() => {
    try {
      return localStorage.getItem(PANEL_COLLAPSED_KEY) === 'true';
    } catch {
      return false;
    }
  })();

  // Expanded accordion state per wo_id (defaults: in_production -> true, pending -> false)
  const expandedByWoId = new Map();
  // Peek completed items toggle per wo_id (defaults: false)
  const showDoneByWoId = new Map();

  // Transient inline interaction states
  let editingStepKey = null; // `${woId}:${stepId}`
  let editingDraftValue = '';
  let confirmingAutoKey = null; // `${woId}:${stepId}`
  let confirmingAutoTimer = null;
  let submittingStepKey = null; // `${woId}:${stepId}`

  const bridge = useSandboxMock
    ? createSandboxMockTransport()
    : new WorkOrdersBridgeClient({
        onConnectionChange: () => {
          render();
          if (ctx.isEditUnlocked() && !isPanelCollapsed && !hasLoadedOnce && !isLoading) {
            refresh({ silent: true });
          }
        },
        onProgress: (p) => {
          if (isLoading && p?.message) {
            progressText = p.message;
            renderTopbarOnly();
          }
        },
      });

  function clearConfirmAuto(shouldRender = false) {
    if (confirmingAutoTimer) {
      clearTimeout(confirmingAutoTimer);
      confirmingAutoTimer = null;
    }
    if (confirmingAutoKey !== null) {
      confirmingAutoKey = null;
      if (shouldRender) render();
    }
  }

  function isWoExpanded(wo) {
    if (expandedByWoId.has(wo.wo_id)) return expandedByWoId.get(wo.wo_id);
    return wo.status === 'in_production' && wo.open_count > 0;
  }

  function wfUrl(path) {
    if (!path) return `${tenantOrigin}/production/work_orders`;
    return path.startsWith('http') ? path : `${tenantOrigin}${path}`;
  }

  function computeTotals() {
    let inProdWos = 0;
    let pendingWos = 0;
    let readySteps = 0;
    let pullSteps = 0;
    for (const wo of workOrders) {
      if (wo.status === 'in_production') {
        inProdWos++;
        readySteps += wo.ready_count || 0;
        pullSteps += wo.needs_pull_count || 0;
      } else if (wo.status === 'pending') {
        pendingWos++;
      }
    }
    return { inProdWos, pendingWos, readySteps, pullSteps, openSteps: readySteps + pullSteps };
  }

  function renderTopbarOnly() {
    const totals = computeTotals();

    if (summaryBadgeEl) {
      if (isLoading && !hasLoadedOnce) {
        summaryBadgeEl.textContent = progressText || 'Syncing…';
      } else if (!bridge.connected) {
        summaryBadgeEl.textContent = 'Bridge offline';
      } else if (lastError && !workOrders.length) {
        summaryBadgeEl.textContent = lastError.includes('NOT_LOGGED_IN') ? 'Sign in needed' : 'Sync issue';
      } else if (totals.openSteps > 0) {
        const parts = [`${totals.readySteps} ready`];
        if (totals.pullSteps > 0) parts.push(`${totals.pullSteps} pull`);
        if (totals.pendingWos > 0) parts.push(`${totals.pendingWos} pending WO`);
        summaryBadgeEl.textContent = parts.join(' · ');
      } else if (hasLoadedOnce) {
        summaryBadgeEl.textContent =
          totals.pendingWos > 0 ? `0 open · ${totals.pendingWos} pending` : 'All caught up ✓';
      } else {
        summaryBadgeEl.textContent = 'Ready';
      }
    }

    if (bridgeStatusEl) {
      bridgeStatusEl.className = 'wo-bridge-pill';
      if (!bridge.connected) {
        bridgeStatusEl.classList.add('is-offline');
        bridgeStatusEl.textContent = 'No Extension';
        bridgeStatusEl.title = 'Install or enable Wherefour Bridge extension in Chromium';
      } else if (!supportsWorkOrdersVersion(bridge.extensionVersion)) {
        bridgeStatusEl.classList.add('is-warn');
        bridgeStatusEl.textContent = `Reload Ext (v${bridge.extensionVersion})`;
        bridgeStatusEl.title = 'Open chrome://extensions and click Reload on Wherefour Bridge to activate v2.4.1+';
      } else if (lastError.includes('NOT_LOGGED_IN')) {
        bridgeStatusEl.classList.add('is-warn');
        bridgeStatusEl.textContent = 'Sign In';
        bridgeStatusEl.title = 'Sign in to authenticgourmet.wherefour.com in Chromium';
      } else {
        bridgeStatusEl.classList.add('is-live');
        bridgeStatusEl.textContent = useSandboxMock ? 'Mock' : 'Wherefour';
        bridgeStatusEl.title = lastSyncedAt
          ? `Connected to Wherefour (v${bridge.extensionVersion}) · Last synced ${new Date(lastSyncedAt).toLocaleTimeString()}`
          : `Connected to Wherefour (v${bridge.extensionVersion})`;
      }
    }

    if (refreshBtnEl) {
      refreshBtnEl.disabled = isLoading || Boolean(submittingStepKey);
      refreshBtnEl.classList.toggle('is-spinning', isLoading);
    }

    if (collapseBtnEl) {
      collapseBtnEl.setAttribute('aria-expanded', String(!isPanelCollapsed));
      collapseBtnEl.title = isPanelCollapsed ? 'Expand Work Orders panel' : 'Collapse Work Orders panel';
      collapseBtnEl.innerHTML = isPanelCollapsed
        ? '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>'
        : '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="18 15 12 9 6 15"/></svg>';
    }

    paneEl.classList.toggle('is-collapsed', isPanelCollapsed);
    bodyEl.hidden = isPanelCollapsed;
  }

  function renderStepRow(wo, step) {
    const stepKey = `${wo.wo_id}:${step.step_id}`;
    const isEditing = editingStepKey === stepKey;
    const isConfirmingAuto = confirmingAutoKey === stepKey;
    const isSubmitting = submittingStepKey === stepKey;

    const row = document.createElement('div');
    row.className = `wo-step-row state-${step.state}`;
    row.dataset.stepKey = stepKey;
    if (isEditing) row.classList.add('is-editing');
    if (isSubmitting) row.classList.add('is-submitting');

    // Left: step number + project/product title
    const titleCell = document.createElement('div');
    titleCell.className = 'wo-step-title';
    const rawBom = (step.bom_title || '').trim();
    const fallbackItem = (step.item_name || '').trim();
    const displayTitle =
      rawBom && !/^Step\s+\d+$/i.test(rawBom)
        ? rawBom
        : fallbackItem || rawBom || `Step ${step.step_number}`;
    const subHint =
      fallbackItem && fallbackItem.toLowerCase() !== displayTitle.toLowerCase()
        ? ` → ${fallbackItem}`
        : '';
    titleCell.title = `#${step.step_number} ${displayTitle}${subHint}`;

    if (step.state === 'completed') {
      titleCell.innerHTML = `
        <span class="wo-step-done-check" aria-hidden="true">✓</span>
        <span class="wo-step-num">${escapeHtml(step.step_number)}</span>
        <span class="wo-step-name">${escapeHtml(displayTitle)}</span>
      `;
    } else {
      titleCell.innerHTML = `
        <span class="wo-step-num">${escapeHtml(step.step_number)}</span>
        <span class="wo-step-name">${escapeHtml(displayTitle)}</span>
      `;
    }
    row.appendChild(titleCell);

    // Middle: expected yield (or produced yield when completed — omit gray timestamp clutter)
    const yieldCell = document.createElement('div');
    yieldCell.className = 'wo-step-yield';
    if (step.state === 'completed') {
      const prodLabel = step.produced_text || step.expected_text || 'Done';
      yieldCell.innerHTML = `<span class="wo-yield-qty">${escapeHtml(prodLabel)}</span>`;
    } else {
      yieldCell.innerHTML = `
        <span class="wo-yield-qty">${escapeHtml(step.expected_text || '—')}</span>
        ${step.multiplier ? `<span class="wo-yield-mult">(${escapeHtml(step.multiplier)})</span>` : ''}
      `;
    }
    row.appendChild(yieldCell);

    // Right: compact actions
    const actionsCell = document.createElement('div');
    actionsCell.className = 'wo-step-actions';

    if (step.state === 'ready') {
      if (isEditing) {
        const form = document.createElement('form');
        form.className = 'wo-inline-form';
        form.innerHTML = `
          <input
            type="number"
            step="any"
            min="0"
            class="wo-qty-input"
            aria-label="Produced amount for ${escapeAttr(displayTitle)}"
            value="${escapeAttr(editingDraftValue)}"
            ${isSubmitting ? 'disabled' : ''}
          />
          ${step.expected_uom ? `<span class="wo-inline-uom">${escapeHtml(step.expected_uom)}</span>` : ''}
          <button type="submit" class="ctrl-btn wo-record-btn" ${isSubmitting ? 'disabled' : ''} title="Record results in Wherefour (Enter)">
            ${isSubmitting ? 'Saving…' : 'Record ↵'}
          </button>
          <button type="button" class="ctrl-btn wo-cancel-btn" ${isSubmitting ? 'disabled' : ''} title="Cancel (Esc)" aria-label="Cancel">
            ✕
          </button>
        `;

        const qtyInput = form.querySelector('.wo-qty-input');
        const cancelBtn = form.querySelector('.wo-cancel-btn');

        qtyInput.addEventListener('input', () => {
          editingDraftValue = qtyInput.value;
        });

        qtyInput.addEventListener('keydown', (e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            editingStepKey = null;
            editingDraftValue = '';
            render();
          }
        });

        cancelBtn.addEventListener('click', () => {
          if (isSubmitting) return;
          editingStepKey = null;
          editingDraftValue = '';
          render();
        });

        form.addEventListener('submit', (e) => {
          e.preventDefault();
          if (isSubmitting) return;
          handleEnterResultsSubmit(wo, step, qtyInput.value);
        });

        actionsCell.appendChild(form);
      } else {
        const enterBtn = document.createElement('button');
        enterBtn.type = 'button';
        enterBtn.className = 'ctrl-btn wo-enter-btn';
        enterBtn.disabled = Boolean(submittingStepKey);
        enterBtn.textContent = 'Enter Results';
        enterBtn.title = `Enter produced ${step.expected_uom || 'amount'} for ${displayTitle}`;
        enterBtn.addEventListener('click', () => {
          clearConfirmAuto(false);
          editingStepKey = stepKey;
          editingDraftValue =
            step.expected_qty_raw !== '' && step.expected_qty_raw != null
              ? String(step.expected_qty_raw)
              : step.expected_qty != null
                ? String(step.expected_qty)
                : '';
          render();
          requestAnimationFrame(() => {
            const inp = bodyEl.querySelector(`.wo-step-row[data-step-key="${CSS.escape(stepKey)}"] .wo-qty-input`);
            if (inp) {
              inp.focus();
              inp.select();
            }
          });
        });
        actionsCell.appendChild(enterBtn);

        if (step.auto_complete_enabled !== false) {
          const autoBtn = document.createElement('button');
          autoBtn.type = 'button';
          autoBtn.className = `ctrl-btn wo-auto-btn${isConfirmingAuto ? ' is-confirming' : ''}`;
          autoBtn.disabled = Boolean(submittingStepKey) && !isSubmitting;
          autoBtn.textContent = isSubmitting
            ? 'Saving…'
            : isConfirmingAuto
              ? 'Confirm?'
              : 'Auto Complete';
          autoBtn.title = isConfirmingAuto
            ? `Click again to record ${step.expected_text} in Wherefour`
            : `Auto-complete ${displayTitle} at expected yield (${step.expected_text})`;
          autoBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (submittingStepKey) return;
            if (confirmingAutoKey === stepKey) {
              clearConfirmAuto(false);
              handleAutoCompleteSubmit(wo, step);
            } else {
              editingStepKey = null;
              clearConfirmAuto(false);
              confirmingAutoKey = stepKey;
              confirmingAutoTimer = setTimeout(() => {
                if (confirmingAutoKey === stepKey) {
                  confirmingAutoKey = null;
                  confirmingAutoTimer = null;
                  render();
                }
              }, 3000);
              render();
            }
          });
          actionsCell.appendChild(autoBtn);
        }
      }
    } else if (step.state === 'needs_pull') {
      const pullLink = document.createElement('a');
      pullLink.className = 'wo-needs-pull-link';
      pullLink.href = wfUrl(step.pull_path || wo.edit_path);
      pullLink.target = '_blank';
      pullLink.rel = 'noopener';
      pullLink.title = 'Ingredients not pulled yet — open Pull Stock screen in Wherefour';
      pullLink.textContent = 'Needs Pull ↗';
      actionsCell.appendChild(pullLink);
    } else if (step.state === 'completed') {
      const revLink = document.createElement('a');
      revLink.className = 'wo-revise-link';
      revLink.href = wfUrl(step.revise_results_path || wo.edit_path);
      revLink.target = '_blank';
      revLink.rel = 'noopener';
      revLink.title = 'Revise recorded results in Wherefour';
      revLink.textContent = 'Revise ↗';
      actionsCell.appendChild(revLink);
    } else if (step.state === 'pending') {
      const pendTag = document.createElement('span');
      pendTag.className = 'wo-planned-tag';
      pendTag.textContent = 'Planned';
      actionsCell.appendChild(pendTag);
    }

    row.appendChild(actionsCell);
    return row;
  }

  function renderWorkOrderCard(wo) {
    const card = document.createElement('section');
    const isPending = wo.status === 'pending';
    const expanded = isWoExpanded(wo);
    const showDone = Boolean(showDoneByWoId.get(wo.wo_id));
    const holdover = !isPending && isHoldoverDate(wo.wo_date_iso);

    card.className = `wo-day-card ${isPending ? 'is-pending' : 'is-in-prod'}${expanded ? ' is-expanded' : ''}${holdover ? ' is-holdover' : ''}`;
    card.dataset.woId = String(wo.wo_id);

    const header = document.createElement('div');
    header.className = 'wo-day-header';

    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'wo-day-toggle';
    toggleBtn.setAttribute('aria-expanded', String(expanded));
    const dayHeading = formatWoDayHeading(wo);
    toggleBtn.innerHTML = `
      <span class="wo-chevron" aria-hidden="true">${expanded ? '▾' : '▸'}</span>
      <span class="wo-num-tag">${escapeHtml(wo.wo_number)}</span>
      <span class="wo-day-title">${escapeHtml(dayHeading)}</span>
      ${holdover ? '<span class="wo-holdover-pill" title="Open Work Order from an earlier date">OPEN</span>' : ''}
    `;
    toggleBtn.addEventListener('click', () => {
      expandedByWoId.set(wo.wo_id, !expanded);
      render();
    });
    header.appendChild(toggleBtn);

    const metaRight = document.createElement('div');
    metaRight.className = 'wo-day-meta';

    if (isPending) {
      const pendPill = document.createElement('span');
      pendPill.className = 'wo-count-pill pill-pending';
      pendPill.textContent = `Pending · ${wo.total_steps} item${wo.total_steps === 1 ? '' : 's'}`;
      metaRight.appendChild(pendPill);
    } else {
      if (wo.ready_count > 0) {
        const readyPill = document.createElement('span');
        readyPill.className = 'wo-count-pill pill-ready';
        readyPill.textContent = `${wo.ready_count} ready`;
        metaRight.appendChild(readyPill);
      }
      if (wo.needs_pull_count > 0) {
        const pullPill = document.createElement('span');
        pullPill.className = 'wo-count-pill pill-pull';
        pullPill.textContent = `${wo.needs_pull_count} pull`;
        metaRight.appendChild(pullPill);
      }
      if (wo.completed_count > 0) {
        const doneBtn = document.createElement('button');
        doneBtn.type = 'button';
        doneBtn.className = `wo-done-toggle${showDone ? ' is-shown' : ''}`;
        doneBtn.title = showDone ? 'Hide completed items' : 'Peek at completed items';
        doneBtn.textContent = `Done (${wo.completed_count})`;
        doneBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          const next = !showDone;
          showDoneByWoId.set(wo.wo_id, next);
          if (next && !expanded) expandedByWoId.set(wo.wo_id, true);
          render();
        });
        metaRight.appendChild(doneBtn);
      }
    }

    const extLink = document.createElement('a');
    extLink.className = 'wo-ext-link';
    extLink.href = wfUrl(wo.edit_path);
    extLink.target = '_blank';
    extLink.rel = 'noopener';
    extLink.title = isPending
      ? `Open or start ${wo.wo_number} in Wherefour ↗`
      : `Open ${wo.wo_number} in Wherefour ↗`;
    extLink.textContent = isPending ? 'Start ↗' : '↗';
    metaRight.appendChild(extLink);

    header.appendChild(metaRight);
    card.appendChild(header);

    if (expanded) {
      const list = document.createElement('div');
      list.className = 'wo-step-list';

      if (isPending) {
        if (!wo.steps.length) {
          const empty = document.createElement('div');
          empty.className = 'wo-empty-note';
          empty.textContent = 'No planned items on this pending work order.';
          list.appendChild(empty);
        } else {
          for (const step of wo.steps) {
            list.appendChild(renderStepRow(wo, step));
          }
        }
      } else {
        const readySteps = wo.steps.filter((s) => s.state === 'ready');
        const pullSteps = wo.steps.filter((s) => s.state === 'needs_pull');
        const doneSteps = wo.steps.filter((s) => s.state === 'completed');

        for (const step of readySteps) {
          list.appendChild(renderStepRow(wo, step));
        }

        if (pullSteps.length > 0) {
          if (readySteps.length > 0) {
            const subHdr = document.createElement('div');
            subHdr.className = 'wo-subdivider';
            subHdr.textContent = `Awaiting ingredient pull (${pullSteps.length})`;
            list.appendChild(subHdr);
          }
          for (const step of pullSteps) {
            list.appendChild(renderStepRow(wo, step));
          }
        }

        if (readySteps.length === 0 && pullSteps.length === 0 && !showDone) {
          const allDone = document.createElement('div');
          allDone.className = 'wo-empty-note';
          allDone.textContent = 'All steps have recorded results.';
          list.appendChild(allDone);
        }

        if (showDone && doneSteps.length > 0) {
          const doneHdr = document.createElement('div');
          doneHdr.className = 'wo-subdivider';
          doneHdr.textContent = `Completed (${doneSteps.length})`;
          list.appendChild(doneHdr);
          for (const step of doneSteps) {
            list.appendChild(renderStepRow(wo, step));
          }
        }
      }

      card.appendChild(list);
    }

    return card;
  }

  function render() {
    if (!ctx.isEditUnlocked()) {
      paneEl.hidden = true;
      return;
    }
    paneEl.hidden = false;
    renderTopbarOnly();
    if (isPanelCollapsed) return;

    bodyEl.innerHTML = '';

    if (!bridge.connected) {
      const box = document.createElement('div');
      box.className = 'wo-state-banner';
      box.innerHTML = `
        <div class="wo-state-title">Set up Wherefour Bridge on this browser (Work Laptop / Desktop)</div>
        <div class="wo-state-sub">
          1. Download &amp; unzip <strong>wherefour-bridge-extension.zip</strong> below.<br />
          2. Open <code>chrome://extensions</code> (or <code>edge://extensions</code>), turn on <strong>Developer mode</strong>, click <strong>Load unpacked</strong>, and select the unzipped folder.<br />
          3. Reload this tab — activates live Wherefour sync for both <strong>Order Progress</strong> &amp; <strong>The Calculator</strong>!
        </div>
        <div class="wo-state-actions">
          <a class="ctrl-btn wo-download-ext-btn" href="./wherefour-bridge-extension.zip" download="wherefour-bridge-extension.zip">Download Bridge Extension (.zip)</a>
        </div>
      `;
      bodyEl.appendChild(box);
      return;
    }

    if (!supportsWorkOrdersVersion(bridge.extensionVersion)) {
      const box = document.createElement('div');
      box.className = 'wo-state-banner is-warn';
      box.innerHTML = `
        <div class="wo-state-title">Reload Wherefour Bridge Extension (v${escapeHtml(bridge.extensionVersion)} → v2.4.1)</div>
        <div class="wo-state-sub">Open <code>chrome://extensions</code>, click the <strong>↻ Reload</strong> icon on <strong>Wherefour Bridge</strong>, then reload this tab once to enable results POSTing.</div>
      `;
      bodyEl.appendChild(box);
      return;
    }

    if (lastError && !workOrders.length) {
      const isAuth = lastError.includes('NOT_LOGGED_IN');
      const box = document.createElement('div');
      box.className = 'wo-state-banner is-warn';
      box.innerHTML = isAuth
        ? `
          <div class="wo-state-title">Sign in to Wherefour in Chromium</div>
          <div class="wo-state-sub">Sign in once in another tab, then switch back here (it will refresh automatically).</div>
          <div class="wo-state-actions">
            <a class="ctrl-btn wo-signin-link" href="${escapeAttr(wfUrl('/production/work_orders'))}" target="_blank" rel="noopener">Open Wherefour Sign-In ↗</a>
          </div>
        `
        : `
          <div class="wo-state-title">Could not load Work Orders</div>
          <div class="wo-state-sub">${escapeHtml(lastError)}</div>
        `;
      bodyEl.appendChild(box);
      return;
    }

    if (isLoading && !workOrders.length) {
      const loading = document.createElement('div');
      loading.className = 'wo-empty-note';
      loading.textContent = progressText || 'Loading active Work Orders from Wherefour…';
      bodyEl.appendChild(loading);
      return;
    }

    if (!workOrders.length) {
      const empty = document.createElement('div');
      empty.className = 'wo-empty-note is-caught-up';
      empty.textContent = 'No open or pending Work Orders in Wherefour — all caught up!';
      bodyEl.appendChild(empty);
      return;
    }

    if (submitError) {
      const errBanner = document.createElement('div');
      errBanner.className = 'wo-submit-error';
      errBanner.innerHTML = `
        <span>${escapeHtml(submitError)}</span>
        <button type="button" class="wo-submit-error-close" aria-label="Dismiss error">&times;</button>
      `;
      errBanner.querySelector('.wo-submit-error-close').addEventListener('click', () => {
        submitError = '';
        render();
      });
      bodyEl.appendChild(errBanner);
    }

    const cardsWrap = document.createElement('div');
    cardsWrap.className = 'wo-cards-stack';
    for (const wo of workOrders) {
      cardsWrap.appendChild(renderWorkOrderCard(wo));
    }
    bodyEl.appendChild(cardsWrap);
  }

  function animateCollapseAndApply(stepKey, updatedWo, toastMsg) {
    const applyUpdate = () => {
      if (updatedWo.status === 'complete' || (updatedWo.status === 'in_production' && updatedWo.open_count === 0 && updatedWo.total_steps > 0 && !showDoneByWoId.get(updatedWo.wo_id))) {
        if (updatedWo.status === 'complete') {
          workOrders = workOrders.filter((w) => w.wo_id !== updatedWo.wo_id);
        } else {
          workOrders = workOrders.map((w) => (w.wo_id === updatedWo.wo_id ? updatedWo : w));
        }
      } else {
        workOrders = workOrders.map((w) => (w.wo_id === updatedWo.wo_id ? updatedWo : w));
      }
      render();
      if (toastMsg && ctx.showToast) {
        ctx.showToast(toastMsg, false);
      }
    };

    const rowEl = bodyEl.querySelector(`.wo-step-row[data-step-key="${CSS.escape(stepKey)}"]`);
    if (!rowEl) {
      applyUpdate();
      return;
    }

    const h = rowEl.offsetHeight;
    rowEl.style.height = `${h}px`;
    rowEl.style.overflow = 'hidden';
    // Force layout before collapsing smoothly
    void rowEl.offsetHeight;
    rowEl.classList.add('is-collapsing');
    rowEl.style.height = '0px';

    setTimeout(applyUpdate, 165);
  }

  async function handleEnterResultsSubmit(wo, step, rawValue) {
    const trimmed = String(rawValue ?? '').trim();
    const num = Number(trimmed);
    if (trimmed === '' || !Number.isFinite(num) || num < 0) {
      if (ctx.showToast) ctx.showToast('Enter a valid non-negative produced amount', false);
      return;
    }

    const stepKey = `${wo.wo_id}:${step.step_id}`;
    submitError = '';
    submittingStepKey = stepKey;
    render();

    try {
      const res = await bridge.submitStepResults({
        woId: wo.wo_id,
        stepId: step.step_id,
        producedAmount: trimmed,
        enterResultsPath: step.enter_results_path,
      });
      lastSyncedAt = Date.now();
      editingStepKey = null;
      editingDraftValue = '';
      submittingStepKey = null;

      const updatedWo = res.work_order;
      const uomTxt = step.expected_uom ? ` ${step.expected_uom}` : '';
      const msg =
        updatedWo.status === 'complete'
          ? `Recorded ${trimmed}${uomTxt} · ${wo.wo_number} is now Complete ✓`
          : `Recorded ${trimmed}${uomTxt} · ${step.bom_title || step.item_name}`;
      animateCollapseAndApply(stepKey, updatedWo, msg);
    } catch (err) {
      submittingStepKey = null;
      submitError = err?.message || 'Failed to record results in Wherefour';
      render();
      if (ctx.showToast) {
        ctx.showToast(submitError, false);
      }
    }
  }

  async function handleAutoCompleteSubmit(wo, step) {
    const stepKey = `${wo.wo_id}:${step.step_id}`;
    submitError = '';
    submittingStepKey = stepKey;
    render();

    try {
      const res = await bridge.autoCompleteStep({
        woId: wo.wo_id,
        stepId: step.step_id,
        autoResultsPath: step.auto_results_path,
      });
      lastSyncedAt = Date.now();
      submittingStepKey = null;

      const updatedWo = res.work_order;
      const msg =
        updatedWo.status === 'complete'
          ? `Auto-completed ${step.bom_title} · ${wo.wo_number} is now Complete ✓`
          : `Auto-completed ${step.bom_title} (${step.expected_text})`;
      animateCollapseAndApply(stepKey, updatedWo, msg);
    } catch (err) {
      submittingStepKey = null;
      submitError = err?.message || 'Failed to auto-complete step in Wherefour';
      render();
      if (ctx.showToast) {
        ctx.showToast(submitError, false);
      }
    }
  }

  async function refresh({ silent = false } = {}) {
    if (!ctx.isEditUnlocked()) return;
    if (isLoading || submittingStepKey) return;
    if (!bridge.connected) {
      bridge.ping();
      render();
      return;
    }
    if (!supportsWorkOrdersVersion(bridge.extensionVersion)) {
      render();
      return;
    }

    isLoading = true;
    if (!silent) progressText = 'Syncing Work Orders…';
    renderTopbarOnly();
    if (!workOrders.length) render();

    try {
      const res = await bridge.pullWorkOrders();
      if (res?.tenant_url) tenantOrigin = res.tenant_url;
      workOrders = Array.isArray(res?.work_orders) ? res.work_orders : [];
      lastSyncedAt = Date.now();
      hasLoadedOnce = true;
      lastError = '';
    } catch (err) {
      lastError = err?.message || String(err);
      if (!silent && ctx.showToast && !lastError.includes('NOT_LOGGED_IN')) {
        ctx.showToast(lastError, false);
      }
    } finally {
      isLoading = false;
      progressText = '';
      render();
    }
  }

  if (refreshBtnEl) {
    refreshBtnEl.addEventListener('click', () => {
      if (isPanelCollapsed) {
        isPanelCollapsed = false;
        try { localStorage.setItem(PANEL_COLLAPSED_KEY, 'false'); } catch {}
      }
      refresh({ silent: false });
    });
  }

  if (collapseBtnEl) {
    collapseBtnEl.addEventListener('click', () => {
      isPanelCollapsed = !isPanelCollapsed;
      try {
        localStorage.setItem(PANEL_COLLAPSED_KEY, isPanelCollapsed ? 'true' : 'false');
      } catch {}
      render();
      if (!isPanelCollapsed && !hasLoadedOnce && !isLoading) {
        refresh({ silent: true });
      }
    });
  }

  document.addEventListener('click', (e) => {
    if (confirmingAutoKey && !e.target.closest('.wo-auto-btn')) {
      clearConfirmAuto(true);
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && confirmingAutoKey) {
      clearConfirmAuto(true);
    }
  });

  // Quietly refresh when returning from a Wherefour tab (e.g., after pulling stock or signing in)
  window.addEventListener('focus', () => {
    if (!ctx.isEditUnlocked() || isPanelCollapsed) return;
    if (editingStepKey || submittingStepKey || isLoading) return;
    if (!bridge.connected) {
      bridge.ping();
      return;
    }
    if (Date.now() - lastSyncedAt > 5000) {
      refresh({ silent: true });
    }
  });

  // Initial bridge discovery pings (content_script runs at document_idle)
  bridge.ping();
  setTimeout(() => { if (!bridge.connected) bridge.ping(); }, 450);
  setTimeout(() => { if (!bridge.connected) bridge.ping(); }, 1400);

  return {
    syncVisibility() {
      const unlocked = ctx.isEditUnlocked();
      paneEl.hidden = !unlocked;
      if (!unlocked) {
        editingStepKey = null;
        clearConfirmAuto(false);
        return;
      }
      render();
      if (!isPanelCollapsed && !hasLoadedOnce && !isLoading) {
        refresh({ silent: true });
      }
    },
    refresh,
    isBusy: () => Boolean(editingStepKey || submittingStepKey),
  };
}
