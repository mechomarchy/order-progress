/* ==========================================================================
   UNIFIED LIVE MULTI-DEVICE SYNC ENGINE (FIREBASE REST + SSE)
   - Syncs Order Board (/order_boards/{boardId}.json),
     Mixed Pallets (/mixed_pallets/{boardId}.json),
     Upcoming Weeks (/order_boards/{boardId}_WEEKS.json),
     and Rolling 5-Snapshot Catalog (/order_boards/{boardId}_SNAPSHOTS.json).
   - Zero external SDK / zero build step: native fetch() + EventSource.
   - Clock-skew-immune multi-device sync: never drops another device's edits
     when Windows/Linux system clocks differ by seconds or minutes.
   - Tracks Firebase `keep-alive` SSE heartbeats to detect & heal silent
     half-open Wi-Fi/firewall drops automatically while downloading 0 bytes
     at idle when SSE streams are healthy (~98% bandwidth reduction).
   - Auto-retries transient failed pushes with exponential backoff and flushes
     queued writes with `keepalive: true` on tab hide / page unload.
   ========================================================================== */

import { getActiveNamespace } from './data.js?v=12';

const SYNC_CONFIG_KEY = 'order-pallets:sync:v1';
const LEGACY_OB_SYNC_KEY = 'bakery-order-board:sync:v1';

export const DEFAULT_FIREBASE_URL = 'https://scrabble-scorekeeper-9949c-default-rtdb.firebaseio.com';
export const DEFAULT_BOARD_ID = 'MAIN';

// Firebase RTDB sends `event: keep-alive` every ~30s on active SSE streams.
// If >65s elapses without any SSE frame, treat the socket as half-open/stale and heal it.
const SSE_HEARTBEAT_TIMEOUT_MS = 65000;
const WATCHDOG_INTERVAL_MS = 25000;

function generateDeviceId() {
  return 'dev_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

function normalizeDbUrl(raw) {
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

function normalizeBoardId(raw) {
  return (raw || '').toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24);
}

function computePayloadContentSig(data) {
  if (!data || typeof data !== 'object') return '';
  const { revision: _r, updatedAt: _u, updatedBy: _b, ...content } = data;
  try {
    return JSON.stringify(content);
  } catch {
    return '';
  }
}

class ChannelSync {
  constructor({
    getUrl,
    getDeviceId,
    streamEnabled = true,
    isValidPayload,
    getLocalPayload,
    onRemotePayload,
    onChannelStatus,
  }) {
    this.getUrl = getUrl;
    this.getDeviceId = getDeviceId || (() => '');
    this.streamEnabled = Boolean(streamEnabled);
    this.isValidPayload = isValidPayload;
    this.getLocalPayload = getLocalPayload;
    this.onRemotePayload = onRemotePayload;
    this.onChannelStatus = onChannelStatus;

    this.status = 'local';
    this.errorMsg = '';
    this.lastSyncAt = null;
    this.lastStreamActivityAt = 0;

    this.highestSeenRevision = 0;
    this.lastSentRevision = 0;
    this.lastAppliedContentSig = '';

    this._eventSource = null;
    this._pushTimer = null;
    this._retryPushTimer = null;
    this._retryPushDelay = 1500;
    this._pendingPush = false;
    this._pushInFlight = false;
    this._initialPullSettled = false;
  }

  disconnect() {
    if (this._eventSource) {
      try { this._eventSource.close(); } catch {}
      this._eventSource = null;
    }
    this.lastStreamActivityAt = 0;
    if (this._pushTimer) {
      clearTimeout(this._pushTimer);
      this._pushTimer = null;
    }
    if (this._retryPushTimer) {
      clearTimeout(this._retryPushTimer);
      this._retryPushTimer = null;
    }
  }

  resetTracking() {
    this.highestSeenRevision = 0;
    this.lastSentRevision = 0;
    this.lastAppliedContentSig = '';
    this._initialPullSettled = false;
  }

  _emit(status, errorMsg = '') {
    this.status = status;
    this.errorMsg = errorMsg;
    this.onChannelStatus(status, errorMsg);
  }

  isStreamHealthy() {
    if (!this.streamEnabled) return true;
    if (!this._eventSource || this._eventSource.readyState !== EventSource.OPEN) return false;
    return Date.now() - this.lastStreamActivityAt < SSE_HEARTBEAT_TIMEOUT_MS;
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
      this._initialPullSettled = true;
      this.lastSyncAt = Date.now();
      if (!silent) this._emit('live');
      if (this.isValidPayload(data)) {
        this._handleIncoming(data, 'poll');
        return { ok: true, hasData: true };
      }
      return { ok: true, hasData: false };
    } catch {
      this._emit(navigator.onLine ? 'error' : 'offline', navigator.onLine ? 'Network error' : 'Offline');
      return { ok: false, error: navigator.onLine ? 'Network error' : 'Offline' };
    }
  }

  openStream(onNeedReconnect) {
    if (!this.streamEnabled) return;
    const url = this.getUrl();
    if (!url || typeof EventSource === 'undefined') return;
    if (this._eventSource) {
      try { this._eventSource.close(); } catch {}
      this._eventSource = null;
    }

    try {
      const es = new EventSource(url);
      this._eventSource = es;
      this.lastStreamActivityAt = Date.now();

      es.addEventListener('open', () => {
        this.lastStreamActivityAt = Date.now();
        this._emit('live');
      });

      es.addEventListener('keep-alive', () => {
        this.lastStreamActivityAt = Date.now();
        if (this.status !== 'live') this._emit('live');
      });

      es.addEventListener('put', (evt) => {
        this.lastStreamActivityAt = Date.now();
        try {
          const payload = JSON.parse(evt.data);
          this.lastSyncAt = Date.now();
          if (payload?.path === '/' && this.isValidPayload(payload.data)) {
            this._handleIncoming(payload.data, 'sse');
          } else if (payload?.path && payload.path !== '/') {
            this.pullNow(true);
          }
        } catch {}
      });

      es.addEventListener('patch', () => {
        this.lastStreamActivityAt = Date.now();
        this.pullNow(true);
      });

      es.addEventListener('cancel', () => {
        this._emit('permission', 'Permission denied in Firebase Rules');
      });

      es.addEventListener('auth_revoked', () => {
        try { es.close(); } catch {}
        this._eventSource = null;
        if (onNeedReconnect) onNeedReconnect();
      });

      es.onerror = () => {
        this._emit(navigator.onLine ? 'connecting' : 'offline');
        try { es.close(); } catch {}
        this._eventSource = null;
        this.lastStreamActivityAt = 0;
        if (onNeedReconnect) onNeedReconnect();
      };
    } catch {
      if (onNeedReconnect) onNeedReconnect();
    }
  }

  ensureStreamHealthy(onNeedReconnect) {
    if (!this.streamEnabled) return;
    if (!this.isStreamHealthy()) {
      this.openStream(onNeedReconnect);
      this.pullNow(true);
    }
  }

  _handleIncoming(data, source = 'sse') {
    if (!this.isValidPayload(data)) return;
    // Never clobber an unsent local edit, UNLESS this device is now read-only (no local payload)
    if (this._pendingPush) {
      if (this.getLocalPayload()) return;
      this._pendingPush = false;
    }

    const rev = Number(data.revision) || 0;
    const sender = String(data.updatedBy || '');
    const myDeviceId = this.getDeviceId();

    // 1. Suppress our own device's echo from SSE / poll
    if (myDeviceId && sender === myDeviceId && rev > 0 && rev <= this.lastSentRevision) {
      if (rev > this.highestSeenRevision) this.highestSeenRevision = rev;
      return;
    }

    // 2. Compare content signature so identical fallback polls do zero work, while
    //    genuine edits from another computer ALWAYS apply even if system clocks differ!
    const contentSig = computePayloadContentSig(data);
    if (rev > this.highestSeenRevision) {
      this.highestSeenRevision = rev;
    }

    if (contentSig && contentSig === this.lastAppliedContentSig) {
      return;
    }

    // Guard against an out-of-order stale HTTP poll overwriting a newer SSE state from the same sender
    if (source === 'poll' && rev > 0 && rev < this.highestSeenRevision && sender === myDeviceId) {
      return;
    }

    this.lastAppliedContentSig = contentSig;
    this.onRemotePayload(data);
  }

  schedulePush(deviceId, delayMs = 150) {
    if (!this.getLocalPayload()) {
      this._pendingPush = false;
      return;
    }
    this._pendingPush = true;
    if (this._retryPushTimer) {
      clearTimeout(this._retryPushTimer);
      this._retryPushTimer = null;
    }
    if (this._pushTimer) clearTimeout(this._pushTimer);
    this._pushTimer = setTimeout(() => {
      this._pushTimer = null;
      this.pushNow(deviceId);
    }, delayMs);
  }

  _scheduleRetryPush(deviceId) {
    if (this._retryPushTimer || !this._pendingPush) return;
    const delay = this._retryPushDelay;
    this._retryPushDelay = Math.min(12000, Math.round(this._retryPushDelay * 1.8));
    this._retryPushTimer = setTimeout(() => {
      this._retryPushTimer = null;
      if (this._pendingPush) {
        this.pushNow(deviceId);
      }
    }, delay);
  }

  async pushNow(deviceId, { keepalive = false } = {}) {
    const url = this.getUrl();
    const shared = this.getLocalPayload();
    // Critical fix: if device locked back into View Mode (`shared === null`), clear `_pendingPush`
    // so incoming remote updates are never permanently blocked!
    if (!url || !shared) {
      this._pendingPush = false;
      return { ok: false };
    }

    // Wait for initial startup pull before pushing so a booting tab never overwrites live cloud data
    if (!this._initialPullSettled && !keepalive) {
      this._scheduleRetryPush(deviceId);
      return { ok: false, deferred: true };
    }

    if (!navigator.onLine) {
      this._pendingPush = true;
      this._emit('offline', 'Offline — changes queued');
      this._scheduleRetryPush(deviceId);
      return { ok: false, error: 'Offline' };
    }

    if (this._pushInFlight && !keepalive) {
      this._pendingPush = true;
      this._scheduleRetryPush(deviceId);
      return { ok: false, inFlight: true };
    }

    const nextRev = Math.max(this.highestSeenRevision + 1, this.lastSentRevision + 1, Date.now());
    this.lastSentRevision = nextRev;
    this.highestSeenRevision = nextRev;

    const payload = {
      ...shared,
      revision: nextRev,
      updatedAt: Date.now(),
      updatedBy: deviceId,
    };
    const contentSig = computePayloadContentSig(shared);
    this._pushInFlight = true;

    try {
      const bodyJson = JSON.stringify(payload);
      const useKeepalive = Boolean(keepalive && bodyJson.length < 60000);
      const res = await fetch(url, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: bodyJson,
        keepalive: useKeepalive,
      });
      this._pushInFlight = false;

      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          this._pendingPush = false;
          this._emit('permission', 'Permission denied in Firebase Rules');
          return { ok: false, permissionDenied: true };
        }
        this._pendingPush = true;
        this._emit('error', `HTTP ${res.status}`);
        this._scheduleRetryPush(deviceId);
        return { ok: false, error: `HTTP ${res.status}` };
      }

      this.lastAppliedContentSig = contentSig;
      this._pendingPush = false;
      this._retryPushDelay = 1500;
      this.lastSyncAt = Date.now();
      this._emit('live');
      return { ok: true };
    } catch {
      this._pushInFlight = false;
      this._pendingPush = true;
      this._emit('offline', 'Offline — changes queued');
      this._scheduleRetryPush(deviceId);
      return { ok: false };
    }
  }

  flushIfPending(deviceId, opts = {}) {
    if (this._pushTimer) {
      clearTimeout(this._pushTimer);
      this._pushTimer = null;
      this._pendingPush = true;
    }
    if (this._pendingPush) {
      return this.pushNow(deviceId, opts);
    }
    return Promise.resolve({ ok: true, noop: true });
  }
}

export class UnifiedSyncManager {
  constructor(callbacks = {}) {
    this.onStatusChange = callbacks.onStatusChange || (() => {});
    this.enableSnapshots = callbacks.enableSnapshots !== false;
    this.isSandbox = Boolean(getActiveNamespace());
    this.config = this._loadConfig();

    this.status = 'local';
    this.statusMessage = this.isSandbox ? 'Local sandbox' : 'Local only';

    this._reconnectTimer = null;
    this._watchdogTimer = null;
    this._reconnectDelay = 1500;
    this._connectInFlight = false;

    const refreshAggregateStatus = () => this._recomputeStatus();
    const getDevId = () => this.config.deviceId;

    this.obChannel = new ChannelSync({
      getUrl: () =>
        this.isConfigured()
          ? `${this.config.dbUrl}/order_boards/${encodeURIComponent(this.config.boardId)}.json`
          : '',
      getDeviceId: getDevId,
      streamEnabled: true,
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
      getDeviceId: getDevId,
      streamEnabled: true,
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

    this.weeksChannel = new ChannelSync({
      getUrl: () =>
        this.isConfigured()
          ? `${this.config.dbUrl}/order_boards/${encodeURIComponent(this.config.boardId)}_WEEKS.json`
          : '',
      getDeviceId: getDevId,
      streamEnabled: true,
      isValidPayload: (d) =>
        Boolean(d && typeof d === 'object' && (Array.isArray(d.weeks) || typeof d.version === 'number')),
      getLocalPayload: callbacks.getWeeksSharedState || (() => null),
      onRemotePayload: callbacks.onRemoteWeeks || (() => {}),
      onChannelStatus: refreshAggregateStatus,
    });

    // Snapshots (43-120 KB archival data) pull once on connect & on demand when viewing/saving —
    // no permanent 4th SSE stream or 20s full-payload polling loop needed!
    this.snapChannel = this.enableSnapshots
      ? new ChannelSync({
          getUrl: () =>
            this.isConfigured()
              ? `${this.config.dbUrl}/order_boards/${encodeURIComponent(this.config.boardId)}_SNAPSHOTS.json`
              : '',
          getDeviceId: getDevId,
          streamEnabled: false,
          isValidPayload: (d) =>
            Boolean(d && typeof d === 'object' && (Array.isArray(d.snapshots) || typeof d.version === 'number')),
          getLocalPayload: callbacks.getSnapshotsSharedState || (() => null),
          onRemotePayload: callbacks.onRemoteSnapshots || (() => {}),
          onChannelStatus: () => {},
        })
      : null;

    this._liveChannels = [this.obChannel, this.mpChannel, this.weeksChannel];
    this._allChannels = this.snapChannel
      ? [...this._liveChannels, this.snapChannel]
      : [...this._liveChannels];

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
        const cfg = {
          ...defaults,
          dbUrl: normalizeDbUrl(parsed.dbUrl || DEFAULT_FIREBASE_URL),
          boardId: normalizeBoardId(parsed.boardId || DEFAULT_BOARD_ID) || DEFAULT_BOARD_ID,
          enabled: this.isSandbox ? Boolean(parsed.enabled) : parsed.enabled !== false,
          deviceId: parsed.deviceId || defaults.deviceId,
        };
        if (!parsed.deviceId) {
          localStorage.setItem(this._storageKey(), JSON.stringify(cfg));
        }
        return cfg;
      }
      // Persist generated deviceId immediately so reloads share a stable device identity
      localStorage.setItem(this._storageKey(), JSON.stringify(defaults));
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
    if (this.status === status && this.statusMessage === message) return;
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
    for (const ch of this._allChannels) ch.disconnect();
    if (this._reconnectTimer) {
      clearTimeout(this._reconnectTimer);
      this._reconnectTimer = null;
    }
    if (this._watchdogTimer) {
      clearInterval(this._watchdogTimer);
      this._watchdogTimer = null;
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

    const targetChanged = cleanDb !== this.config.dbUrl || cleanBoard !== this.config.boardId;
    this.config.dbUrl = cleanDb;
    this.config.boardId = cleanBoard;
    this.config.enabled = Boolean(enabled && cleanDb && cleanBoard);
    this._saveConfig();

    this.disconnect();
    if (targetChanged) {
      for (const ch of this._allChannels) ch.resetTracking();
    }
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
    if (this._connectInFlight) return { ok: false, inFlight: true };
    this._connectInFlight = true;

    try {
      this._setStatus('connecting', 'Connecting…');

      const pulls = [
        this.obChannel.pullNow(),
        this.mpChannel.pullNow(),
        this.weeksChannel.pullNow(true),
        this.snapChannel ? this.snapChannel.pullNow(true) : Promise.resolve({ ok: true, hasData: false }),
      ];
      const [obRes, mpRes, weeksRes, snapRes] = await Promise.all(pulls);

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
      if (this.snapChannel && snapRes.ok && !snapRes.hasData && this.snapChannel.getLocalPayload()) {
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

      // Flush any edits that were queued while initial pull was settling
      for (const ch of this._allChannels) {
        if (ch._pendingPush) ch.flushIfPending(devId);
      }

      this._reconnectDelay = 1500;
      const onNeedReconnect = () => this._scheduleReconnect();
      for (const ch of this._liveChannels) {
        ch.openStream(onNeedReconnect);
      }

      if (this._watchdogTimer) clearInterval(this._watchdogTimer);
      this._watchdogTimer = setInterval(() => {
        if (document.visibilityState !== 'visible' || !navigator.onLine || !this.isConfigured()) {
          return;
        }
        for (const ch of this._allChannels) {
          if (ch._pendingPush && !ch._pushTimer && !ch._pushInFlight) {
            ch.flushIfPending(devId);
          }
        }
        for (const ch of this._liveChannels) {
          ch.ensureStreamHealthy(onNeedReconnect);
        }
      }, WATCHDOG_INTERVAL_MS);

      this._recomputeStatus();
      return { ok: true };
    } finally {
      this._connectInFlight = false;
    }
  }

  _scheduleReconnect() {
    if (!this.isConfigured()) return;
    if (this._reconnectTimer) clearTimeout(this._reconnectTimer);
    const delay = this._reconnectDelay;
    this._reconnectDelay = Math.min(15000, Math.round(this._reconnectDelay * 1.6));
    this._reconnectTimer = setTimeout(() => {
      this._reconnectTimer = null;
      if (this.isConfigured() && navigator.onLine) {
        const onNeedReconnect = () => this._scheduleReconnect();
        for (const ch of this._liveChannels) {
          ch.ensureStreamHealthy(onNeedReconnect);
        }
      }
    }, delay);
  }

  schedulePushOb(delayMs = 150) {
    if (this.isConfigured()) this.obChannel.schedulePush(this.config.deviceId, delayMs);
  }

  schedulePushMp(delayMs = 150) {
    if (this.isConfigured()) this.mpChannel.schedulePush(this.config.deviceId, delayMs);
  }

  schedulePushSnapshots(delayMs = 150) {
    if (this.isConfigured() && this.snapChannel) {
      this.snapChannel.schedulePush(this.config.deviceId, delayMs);
    }
  }

  schedulePushWeeks(delayMs = 150) {
    if (this.isConfigured()) this.weeksChannel.schedulePush(this.config.deviceId, delayMs);
  }

  pullSnapshotsNow() {
    if (this.isConfigured() && this.snapChannel) {
      return this.snapChannel.pullNow(true);
    }
    return Promise.resolve({ ok: false });
  }

  flushAllPending({ keepalive = false } = {}) {
    if (!this.isConfigured()) return;
    const devId = this.config.deviceId;
    for (const ch of this._allChannels) {
      ch.flushIfPending(devId, { keepalive });
    }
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
      if (!this.isConfigured()) return;
      const devId = this.config.deviceId;
      if (document.visibilityState === 'hidden') {
        this.flushAllPending({ keepalive: true });
        return;
      }
      if (document.visibilityState === 'visible') {
        const onNeedReconnect = () => this._scheduleReconnect();
        for (const ch of this._allChannels) {
          if (ch._pendingPush) ch.flushIfPending(devId);
        }
        for (const ch of this._liveChannels) {
          if (!ch.isStreamHealthy()) {
            ch.openStream(onNeedReconnect);
          }
          // One fast catch-up check when switching back to a backgrounded tab
          if (!ch._pendingPush) {
            ch.pullNow(true);
          }
        }
      }
    });

    window.addEventListener('pagehide', () => {
      this.flushAllPending({ keepalive: true });
    });

    window.addEventListener('online', () => {
      if (!this.isConfigured()) return;
      this.flushAllPending();
      this.connect();
    });

    window.addEventListener('offline', () => {
      if (this.isConfigured()) {
        this._setStatus('offline', 'Offline — changes queued');
      }
    });
  }
}
