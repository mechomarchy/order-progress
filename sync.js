/* ==========================================================================
   UNIFIED LIVE MULTI-DEVICE SYNC ENGINE (FIREBASE REST + SSE)
   - Syncs Order Board (/order_boards/{boardId}.json),
     Mixed Pallets (/mixed_pallets/{boardId}.json),
     Upcoming Weeks (/order_boards/{boardId}_WEEKS.json),
     and Rolling 5-Snapshot Catalog (/order_boards/{boardId}_SNAPSHOTS.json).
   - Zero external SDK / zero build step: native fetch() + EventSource.
   - Pulls existing cloud data FIRST on startup so joining devices never overwrite.
   - Read-only devices listen live via SSE without pushing writes.
   - Supports ?sandbox=... local test isolation without touching live Firebase.
   ========================================================================== */

import { getActiveNamespace } from './data.js?v=11';

const SYNC_CONFIG_KEY = 'order-pallets:sync:v1';
const LEGACY_OB_SYNC_KEY = 'bakery-order-board:sync:v1';

export const DEFAULT_FIREBASE_URL = 'https://scrabble-scorekeeper-9949c-default-rtdb.firebaseio.com';
export const DEFAULT_BOARD_ID = 'MAIN';

function generateDeviceId() {
  return 'dev_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

export function normalizeDbUrl(raw) {
  let s = (raw || '').trim();
  if (!s) return '';
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  s = s.replace(/\/+$/, '');
  try {
    const u = new URL(s);
    if (u.protocol !== 'https:' && u.hostname !== 'localhost' && u.hostname !== '127.0.0.1') {
      return '';
    }
    return u.origin;
  } catch {
    return '';
  }
}

export function normalizeBoardId(raw) {
  return (raw || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24);
}

class ChannelSync {
  constructor({ getUrl, isValidPayload, getLocalPayload, onRemotePayload, onChannelStatus }) {
    this.getUrl = getUrl;
    this.isValidPayload = isValidPayload;
    this.getLocalPayload = getLocalPayload;
    this.onRemotePayload = onRemotePayload;
    this.onChannelStatus = onChannelStatus;

    this.status = 'local';
    this.errorMsg = '';
    this.lastSyncAt = null;
    this.localRevision = 0;

    this._eventSource = null;
    this._pushTimer = null;
    this._pendingPush = false;
  }

  disconnect() {
    if (this._eventSource) {
      try { this._eventSource.close(); } catch {}
      this._eventSource = null;
    }
    if (this._pushTimer) {
      clearTimeout(this._pushTimer);
      this._pushTimer = null;
    }
  }

  _emit(status, errorMsg = '') {
    this.status = status;
    this.errorMsg = errorMsg;
    this.onChannelStatus(status, errorMsg);
  }

  async pullNow(silent = false) {
    const url = this.getUrl();
    if (!url) return { ok: false, error: 'Missing URL' };

    try {
      const res = await fetch(url, { method: 'GET', cache: 'no-store' });
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          this._emit('permission', 'Permission denied in Firebase Rules');
          return { ok: false, permissionDenied: true };
        }
        this._emit('error', `HTTP ${res.status}`);
        return { ok: false, error: `HTTP ${res.status}` };
      }
      const data = await res.json();
      this.lastSyncAt = Date.now();
      if (!silent) this._emit('live');
      if (this.isValidPayload(data)) {
        this._handleIncoming(data);
        return { ok: true, hasData: true };
      }
      return { ok: true, hasData: false };
    } catch {
      this._emit(navigator.onLine ? 'error' : 'offline', navigator.onLine ? 'Network error' : 'Offline');
      return { ok: false, error: navigator.onLine ? 'Network error' : 'Offline' };
    }
  }

  openStream(onNeedReconnect) {
    const url = this.getUrl();
    if (!url || typeof EventSource === 'undefined') return;
    if (this._eventSource) {
      try { this._eventSource.close(); } catch {}
    }

    try {
      const es = new EventSource(url);
      this._eventSource = es;

      es.addEventListener('open', () => {
        this._emit('live');
      });

      es.addEventListener('put', (evt) => {
        try {
          const payload = JSON.parse(evt.data);
          this.lastSyncAt = Date.now();
          if (payload?.path === '/' && this.isValidPayload(payload.data)) {
            this._handleIncoming(payload.data);
          } else if (payload?.path && payload.path !== '/') {
            this.pullNow(true);
          }
        } catch {}
      });

      es.addEventListener('patch', () => {
        this.pullNow(true);
      });

      es.addEventListener('cancel', () => {
        this._emit('permission', 'Permission denied in Firebase Rules');
      });

      es.onerror = () => {
        this._emit(navigator.onLine ? 'connecting' : 'offline');
        try { es.close(); } catch {}
        this._eventSource = null;
        if (onNeedReconnect) onNeedReconnect();
      };
    } catch {
      if (onNeedReconnect) onNeedReconnect();
    }
  }

  ensureStreamOpen(onNeedReconnect) {
    if (!this._eventSource || this._eventSource.readyState === EventSource.CLOSED) {
      this.openStream(onNeedReconnect);
    }
  }

  _handleIncoming(data) {
    if (!this.isValidPayload(data)) return;
    if (this._pendingPush) return;

    const rev = Number(data.revision) || 0;
    if (rev > 0 && rev <= this.localRevision) return;
    if (rev > this.localRevision) this.localRevision = rev;

    this.onRemotePayload(data);
  }

  schedulePush(deviceId) {
    if (!this.getLocalPayload()) return;
    this._pendingPush = true;
    if (this._pushTimer) clearTimeout(this._pushTimer);
    this._pushTimer = setTimeout(() => {
      this.pushNow(deviceId);
    }, 150);
  }

  async pushNow(deviceId) {
    const url = this.getUrl();
    const shared = this.getLocalPayload();
    if (!url || !shared) return { ok: false };

    if (!navigator.onLine) {
      this._pendingPush = true;
      this._emit('offline', 'Offline — changes queued');
      return { ok: false, error: 'Offline' };
    }

    this.localRevision = Math.max(this.localRevision + 1, Date.now());
    const payload = {
      ...shared,
      revision: this.localRevision,
      updatedAt: Date.now(),
      updatedBy: deviceId,
    };

    try {
      const res = await fetch(url, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          this._emit('permission', 'Permission denied in Firebase Rules');
          return { ok: false, permissionDenied: true };
        }
        this._emit('error', `HTTP ${res.status}`);
        return { ok: false, error: `HTTP ${res.status}` };
      }
      this._pendingPush = false;
      this.lastSyncAt = Date.now();
      this._emit('live');
      return { ok: true };
    } catch {
      this._pendingPush = true;
      this._emit('offline', 'Offline — changes queued');
      return { ok: false };
    }
  }

  flushIfPending(deviceId) {
    if (this._pendingPush) {
      return this.pushNow(deviceId);
    }
    return this.pullNow(true);
  }
}

export class UnifiedSyncManager {
  constructor(callbacks = {}) {
    this.onStatusChange = callbacks.onStatusChange || (() => {});
    this.isSandbox = Boolean(getActiveNamespace());
    this.config = this._loadConfig();

    this.status = 'local';
    this.statusMessage = this.isSandbox ? 'Local sandbox' : 'Local only';

    this._reconnectTimer = null;
    this._pollTimer = null;
    this._reconnectDelay = 1500;

    const refreshAggregateStatus = () => this._recomputeStatus();

    this.obChannel = new ChannelSync({
      getUrl: () =>
        this.isConfigured()
          ? `${this.config.dbUrl}/order_boards/${encodeURIComponent(this.config.boardId)}.json`
          : '',
      isValidPayload: (d) => Boolean(d && typeof d === 'object' && Array.isArray(d.categories)),
      getLocalPayload: callbacks.getObSharedState || (() => null),
      onRemotePayload: callbacks.onRemoteObState || (() => {}),
      onChannelStatus: refreshAggregateStatus,
    });

    this.mpChannel = new ChannelSync({
      getUrl: () =>
        this.isConfigured()
          ? `${this.config.dbUrl}/mixed_pallets/${encodeURIComponent(this.config.boardId)}.json`
          : '',
      isValidPayload: (d) =>
        Boolean(
          d &&
            typeof d === 'object' &&
            ((d.columns && typeof d.columns === 'object') ||
              (typeof d.version === 'number' && typeof d.shipDate === 'string'))
        ),
      getLocalPayload: callbacks.getMpSharedState || (() => null),
      onRemotePayload: callbacks.onRemoteMpState || (() => {}),
      onChannelStatus: refreshAggregateStatus,
    });

    this.snapChannel = new ChannelSync({
      getUrl: () =>
        this.isConfigured()
          ? `${this.config.dbUrl}/order_boards/${encodeURIComponent(this.config.boardId)}_SNAPSHOTS.json`
          : '',
      isValidPayload: (d) =>
        Boolean(d && typeof d === 'object' && (Array.isArray(d.snapshots) || typeof d.version === 'number')),
      getLocalPayload: callbacks.getSnapshotsSharedState || (() => null),
      onRemotePayload: callbacks.onRemoteSnapshots || (() => {}),
      onChannelStatus: refreshAggregateStatus,
    });

    this.weeksChannel = new ChannelSync({
      getUrl: () =>
        this.isConfigured()
          ? `${this.config.dbUrl}/order_boards/${encodeURIComponent(this.config.boardId)}_WEEKS.json`
          : '',
      isValidPayload: (d) =>
        Boolean(d && typeof d === 'object' && (Array.isArray(d.weeks) || typeof d.version === 'number')),
      getLocalPayload: callbacks.getWeeksSharedState || (() => null),
      onRemotePayload: callbacks.onRemoteWeeks || (() => {}),
      onChannelStatus: refreshAggregateStatus,
    });

    this._channels = [this.obChannel, this.mpChannel, this.snapChannel, this.weeksChannel];
    this._bindLifecycleEvents();
  }

  _storageKey() {
    const ns = getActiveNamespace();
    return ns ? `${SYNC_CONFIG_KEY}:${ns}` : SYNC_CONFIG_KEY;
  }

  _loadConfig() {
    const defaults = {
      dbUrl: normalizeDbUrl(DEFAULT_FIREBASE_URL),
      boardId: DEFAULT_BOARD_ID,
      enabled: !this.isSandbox,
      deviceId: generateDeviceId(),
    };
    try {
      const raw =
        localStorage.getItem(this._storageKey()) ||
        (!this.isSandbox ? localStorage.getItem(LEGACY_OB_SYNC_KEY) : null);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          ...defaults,
          dbUrl: normalizeDbUrl(parsed.dbUrl || DEFAULT_FIREBASE_URL),
          boardId: normalizeBoardId(parsed.boardId || DEFAULT_BOARD_ID) || DEFAULT_BOARD_ID,
          enabled: this.isSandbox ? Boolean(parsed.enabled) : parsed.enabled !== false,
          deviceId: parsed.deviceId || defaults.deviceId,
        };
      }
    } catch {}
    return defaults;
  }

  _saveConfig() {
    try {
      localStorage.setItem(this._storageKey(), JSON.stringify(this.config));
    } catch {}
  }

  applyParamsFromUrl() {
    if (this.isSandbox) return false;
    try {
      const params = new URLSearchParams(window.location.search);
      const boardParam = normalizeBoardId(params.get('board') || '');
      const dbParam = normalizeDbUrl(params.get('db') || '');
      if (!boardParam && !dbParam) return false;

      if (dbParam) this.config.dbUrl = dbParam;
      if (boardParam) this.config.boardId = boardParam;
      this.config.enabled = true;
      this._saveConfig();

      if (window.history?.replaceState) {
        const cleanUrl = window.location.pathname + window.location.hash;
        window.history.replaceState({}, document.title, cleanUrl);
      }
      return true;
    } catch {
      return false;
    }
  }

  buildShareLink() {
    if (!this.config.dbUrl || !this.config.boardId) return '';
    const base = window.location.origin + window.location.pathname;
    const params = new URLSearchParams();
    if (this.config.boardId !== DEFAULT_BOARD_ID) {
      params.set('board', this.config.boardId);
    }
    if (this.config.dbUrl !== normalizeDbUrl(DEFAULT_FIREBASE_URL)) {
      params.set('db', this.config.dbUrl);
    }
    const qs = params.toString();
    return qs ? `${base}?${qs}` : base;
  }

  isConfigured() {
    return Boolean(this.config.enabled && this.config.dbUrl && this.config.boardId);
  }

  _recomputeStatus() {
    if (!this.isConfigured()) {
      this._setStatus('local', this.isSandbox ? 'Local sandbox' : 'Local only');
      return;
    }
    const states = [this.obChannel.status, this.mpChannel.status];
    if (states.includes('permission')) {
      this._setStatus('permission', 'Enable order_boards & mixed_pallets rules in Firebase');
    } else if (states.includes('offline') || !navigator.onLine) {
      this._setStatus('offline', 'Offline — changes queued');
    } else if (states.includes('error')) {
      this._setStatus('error', 'Sync connection issue — retrying');
    } else if (states.every((s) => s === 'live')) {
      this._setStatus('live', `Live (${this.config.boardId})`);
    } else {
      this._setStatus('connecting', 'Connecting…');
    }
  }

  _setStatus(status, message) {
    this.status = status;
    this.statusMessage = message;
    this.onStatusChange({
      status,
      message,
      boardId: this.config.boardId,
      enabled: this.isConfigured(),
    });
  }

  disconnect(disable = false) {
    for (const ch of this._channels) ch.disconnect();
    if (this._reconnectTimer) {
      clearTimeout(this._reconnectTimer);
      this._reconnectTimer = null;
    }
    if (this._pollTimer) {
      clearInterval(this._pollTimer);
      this._pollTimer = null;
    }
    if (disable) {
      this.config.enabled = false;
      this._saveConfig();
      this._setStatus('local', 'Local only');
    }
  }

  async configure({ dbUrl, boardId, enabled }) {
    const cleanDb = normalizeDbUrl(dbUrl || this.config.dbUrl || DEFAULT_FIREBASE_URL);
    const cleanBoard = normalizeBoardId(boardId || DEFAULT_BOARD_ID) || DEFAULT_BOARD_ID;

    this.config.dbUrl = cleanDb;
    this.config.boardId = cleanBoard;
    this.config.enabled = Boolean(enabled && cleanDb && cleanBoard);
    this._saveConfig();

    this.disconnect();
    if (!this.isConfigured()) {
      this._setStatus('local', 'Local only');
      return { ok: true, mode: 'local' };
    }
    return await this.connect();
  }

  async connect() {
    if (!this.isConfigured()) {
      this._setStatus('local', this.isSandbox ? 'Local sandbox' : 'Local only');
      return { ok: true, mode: 'local' };
    }

    this._setStatus('connecting', 'Connecting…');

    const [obRes, mpRes, snapRes, weeksRes] = await Promise.all([
      this.obChannel.pullNow(),
      this.mpChannel.pullNow(),
      this.snapChannel.pullNow(true),
      this.weeksChannel.pullNow(true),
    ]);

    if (!obRes.ok || !mpRes.ok) {
      if (!navigator.onLine) {
        this._setStatus('offline', 'Offline — will sync when online');
        this._scheduleReconnect();
      } else if (obRes.permissionDenied || mpRes.permissionDenied) {
        this._setStatus('permission', 'Enable order_boards & mixed_pallets rules in Firebase');
      } else {
        this._setStatus('error', 'Could not reach sync server');
        this._scheduleReconnect();
      }
      return { ok: false };
    }

    // Seed brand-new empty boards only if this device is unlocked for editing
    const devId = this.config.deviceId;
    if (!obRes.hasData && this.obChannel.getLocalPayload()) {
      await this.obChannel.pushNow(devId);
    }
    if (!mpRes.hasData && this.mpChannel.getLocalPayload()) {
      await this.mpChannel.pushNow(devId);
    }
    if (snapRes.ok && !snapRes.hasData && this.snapChannel.getLocalPayload()) {
      const localSnaps = this.snapChannel.getLocalPayload();
      if (localSnaps?.snapshots?.length > 0) {
        await this.snapChannel.pushNow(devId);
      }
    }
    if (weeksRes.ok && !weeksRes.hasData && this.weeksChannel.getLocalPayload()) {
      const localWeeks = this.weeksChannel.getLocalPayload();
      if (localWeeks?.weeks?.length > 0) {
        await this.weeksChannel.pushNow(devId);
      }
    }

    this._reconnectDelay = 1500;
    const onNeedReconnect = () => this._scheduleReconnect();
    for (const ch of this._channels) {
      ch.openStream(onNeedReconnect);
    }

    if (this._pollTimer) clearInterval(this._pollTimer);
    this._pollTimer = setInterval(() => {
      if (document.visibilityState === 'visible' && navigator.onLine && this.isConfigured()) {
        for (const ch of this._channels) ch.pullNow(true);
      }
    }, 20000);

    this._recomputeStatus();
    return { ok: true };
  }

  _scheduleReconnect() {
    if (!this.isConfigured()) return;
    if (this._reconnectTimer) clearTimeout(this._reconnectTimer);
    const delay = this._reconnectDelay;
    this._reconnectDelay = Math.min(15000, Math.round(this._reconnectDelay * 1.6));
    this._reconnectTimer = setTimeout(() => {
      if (this.isConfigured() && navigator.onLine) {
        this.connect();
      }
    }, delay);
  }

  schedulePushOb() {
    if (this.isConfigured()) this.obChannel.schedulePush(this.config.deviceId);
  }

  schedulePushMp() {
    if (this.isConfigured()) this.mpChannel.schedulePush(this.config.deviceId);
  }

  schedulePushSnapshots() {
    if (this.isConfigured()) this.snapChannel.schedulePush(this.config.deviceId);
  }

  schedulePushWeeks() {
    if (this.isConfigured()) this.weeksChannel.schedulePush(this.config.deviceId);
  }

  async pullAllIfEmptyThenSeed() {
    if (!this.isConfigured()) return;
    const devId = this.config.deviceId;
    const [obRes, mpRes] = await Promise.all([
      this.obChannel.pullNow(true),
      this.mpChannel.pullNow(true),
    ]);
    if (obRes.ok && !obRes.hasData && this.obChannel.getLocalPayload()) {
      await this.obChannel.pushNow(devId);
    }
    if (mpRes.ok && !mpRes.hasData && this.mpChannel.getLocalPayload()) {
      await this.mpChannel.pushNow(devId);
    }
  }

  _bindLifecycleEvents() {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this.isConfigured()) {
        const devId = this.config.deviceId;
        const onNeedReconnect = () => this._scheduleReconnect();
        for (const ch of this._channels) {
          ch.flushIfPending(devId);
          ch.ensureStreamOpen(onNeedReconnect);
        }
      }
    });

    window.addEventListener('online', () => {
      if (!this.isConfigured()) return;
      const devId = this.config.deviceId;
      for (const ch of this._channels) ch.flushIfPending(devId);
      this.connect();
    });

    window.addEventListener('offline', () => {
      if (this.isConfigured()) {
        this._setStatus('offline', 'Offline — changes queued');
      }
    });
  }
}
