// ==========================================================================
// UNIFIED DATA MODEL: ORDER BOARD + MIXED PALLETS + 5-SLOT SNAPSHOT CATALOG
// ==========================================================================

export const DEFAULT_EDIT_PIN = '5313';
export const TARGET_LEFT_ROWS = 11;
export const MAX_SNAPSHOTS = 5;

const OB_STORAGE_PREFIX = 'order-pallets:order-board:v1';
const MP_STORAGE_PREFIX = 'order-pallets:mixed-pallets:v1';
const SNAP_STORAGE_PREFIX = 'order-pallets:snapshots:v1';

// Legacy standalone keys (read-only fallback on first run so existing local state carries over)
const LEGACY_OB_KEY = 'bakery-order-board:v1';
const LEGACY_MP_KEY = 'mixed-pallets:v1';

export function getActiveNamespace() {
  try {
    const params = new URLSearchParams(window.location.search);
    const sandbox = (params.get('sandbox') || '').trim().toLowerCase();
    if (sandbox) return `sandbox:${sandbox.replace(/[^a-z0-9_-]/g, '').slice(0, 24) || 'test'}`;
  } catch {}
  return '';
}

function scopedKey(base) {
  const ns = getActiveNamespace();
  return ns ? `${base}:${ns}` : base;
}

export function uid(prefix = 'id') {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

// ==========================================================================
// 1. ORDER BOARD STATE & NORMALIZATION
// ==========================================================================

export const DEFAULT_CATEGORIES = [
  { id: 'breads', title: 'Breads', column: 'left', isPfg: false, shipDate: '' },
  { id: 'cakes', title: 'Cakes', column: 'left', isPfg: false, shipDate: '' },
  { id: 'pfg', title: 'PFG', column: 'left', isPfg: true, shipDate: '12-8' },
  { id: 'buns', title: 'Buns', column: 'right', isPfg: false, shipDate: '' },
  { id: 'rolls', title: 'Rolls', column: 'right', isPfg: false, shipDate: '' },
];

export function normalizeObCategory(raw) {
  return {
    id: String(raw?.id || uid('cat')),
    title: String(raw?.title ?? 'New Category'),
    column: raw?.column === 'right' ? 'right' : 'left',
    isPfg: Boolean(raw?.isPfg),
    shipDate: String(raw?.shipDate ?? ''),
  };
}

export function createDefaultObState() {
  return {
    version: 2,
    editPin: DEFAULT_EDIT_PIN,
    categories: DEFAULT_CATEGORIES.map((c) => ({ ...c })),
    orders: {
      order1: { label: 'Order 1', shipDate: '12/9', poNumber: '5313', color: 'orange' },
      order2: { label: 'Order 2', shipDate: '12/10', poNumber: '4093', color: 'green' },
      pfg: { label: 'PFG', shipDate: '12-8', poNumber: '', color: 'blue' },
    },
    items: {
      breads: [
        { id: 'breads-mult', name: 'Mult', freezerCases: 9, freezerPartial: false, orderSlot: 'order2', useStandardPallets: true, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 0, completed: false, aheadTallies: 0 },
        { id: 'breads-foc', name: 'Foc ½', freezerCases: 1, freezerPartial: true, orderSlot: 'order2', useStandardPallets: true, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 1, completed: true, aheadTallies: 0 },
        { id: 'breads-sourdo', name: 'Sourdo', freezerCases: 22, freezerPartial: true, orderSlot: 'order2', useStandardPallets: true, standardPallets: 2, useCaseCounts: false, caseCounts: [], completedTallies: 1, completed: false, aheadTallies: 0 },
        { id: 'breads-pullman', name: 'Pullman', freezerCases: 4, freezerPartial: true, orderSlot: 'order2', useStandardPallets: false, standardPallets: 1, useCaseCounts: true, caseCounts: [{ cases: 24, done: true }], completedTallies: 0, completed: true, aheadTallies: 0 },
        { id: 'breads-homestyle', name: 'Homestyle', freezerCases: 0, freezerPartial: false, orderSlot: 'order2', useStandardPallets: true, standardPallets: 2, useCaseCounts: false, caseCounts: [], completedTallies: 2, completed: true, aheadTallies: 0 },
        { id: 'breads-tono', name: 'Tono', freezerCases: 23, freezerPartial: true, orderSlot: 'order2', useStandardPallets: false, standardPallets: 1, useCaseCounts: true, caseCounts: [{ cases: 40, done: false }, { cases: 23, done: false }], completedTallies: 0, completed: false, aheadTallies: 0 },
        { id: 'breads-thickcut', name: 'Thick cut', freezerCases: 0, freezerPartial: false, orderSlot: 'order2', useStandardPallets: true, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 1, completed: true, aheadTallies: 0 },
        { id: 'breads-marble', name: 'Marble', freezerCases: 0, freezerPartial: true, orderSlot: 'order2', useStandardPallets: true, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 1, completed: true, aheadTallies: 0 },
        { id: 'breads-brioche', name: '2# Brioche', freezerCases: 0, freezerPartial: true, orderSlot: 'order2', useStandardPallets: true, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 1, completed: true, aheadTallies: 0 },
      ],
      buns: [
        { id: 'buns-house', name: 'House', freezerCases: 23, freezerPartial: true, orderSlot: 'order1', useStandardPallets: false, standardPallets: 1, useCaseCounts: true, caseCounts: [{ cases: 30, done: false }, { cases: 24, done: false }], completedTallies: 0, completed: false, aheadTallies: 0 },
        { id: 'buns-lincoln', name: 'Lincoln', freezerCases: 9, freezerPartial: true, orderSlot: 'order1', useStandardPallets: true, standardPallets: 15, useCaseCounts: false, caseCounts: [], completedTallies: 14, completed: false, aheadTallies: 0 },
        { id: 'buns-redcow', name: 'Red Cow', freezerCases: 8, freezerPartial: false, orderSlot: 'order1', useStandardPallets: true, standardPallets: 5, useCaseCounts: false, caseCounts: [], completedTallies: 0, completed: false, aheadTallies: 0 },
        { id: 'buns-willy', name: 'Willy', freezerCases: 0, freezerPartial: true, orderSlot: 'order1', useStandardPallets: true, standardPallets: 3, useCaseCounts: false, caseCounts: [], completedTallies: 0, completed: false, aheadTallies: 0 },
        { id: 'buns-lincslider', name: 'Linc. Slider', freezerCases: 13, freezerPartial: true, orderSlot: 'order2', useStandardPallets: false, standardPallets: 1, useCaseCounts: true, caseCounts: [{ cases: 30, done: true }], completedTallies: 0, completed: true, aheadTallies: 0 },
      ],
      cakes: [
        { id: 'cakes-brownie', name: 'Brownie', freezerCases: 8, freezerPartial: false, orderSlot: 'order2', useStandardPallets: false, standardPallets: 1, useCaseCounts: true, caseCounts: [{ cases: 28, done: true }], completedTallies: 0, completed: true, aheadTallies: 0 },
        { id: 'cakes-almond', name: '6" Almond', freezerCases: 10, freezerPartial: true, orderSlot: 'order2', useStandardPallets: false, standardPallets: 1, useCaseCounts: true, caseCounts: [{ cases: 64, done: true }], completedTallies: 0, completed: true, aheadTallies: 0 },
        { id: 'cakes-chzcake', name: 'Chzcake', freezerCases: 43, freezerPartial: false, orderSlot: 'order2', useStandardPallets: false, standardPallets: 1, useCaseCounts: true, caseCounts: [{ cases: 45, done: false }], completedTallies: 0, completed: false, aheadTallies: 0 },
        { id: 'cakes-tiramisu', name: 'Tiramisu', freezerCases: 6, freezerPartial: false, orderSlot: 'order2', useStandardPallets: false, standardPallets: 1, useCaseCounts: true, caseCounts: [{ cases: 32, done: false }], completedTallies: 0, completed: false, aheadTallies: 0 },
      ],
      rolls: [
        { id: 'rolls-sub', name: 'Sub', freezerCases: 3, freezerPartial: true, orderSlot: 'order1', useStandardPallets: true, standardPallets: 4, useCaseCounts: false, caseCounts: [], completedTallies: 2, completed: false, aheadTallies: 0 },
        { id: 'rolls-cuban', name: 'Cuban', freezerCases: 2, freezerPartial: false, orderSlot: 'order2', useStandardPallets: true, standardPallets: 2, useCaseCounts: false, caseCounts: [], completedTallies: 0, completed: false, aheadTallies: 0 },
        { id: 'rolls-whdinner', name: 'Wh. Dinner', freezerCases: 9, freezerPartial: true, orderSlot: 'order2', useStandardPallets: true, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 1, completed: true, aheadTallies: 0 },
        { id: 'rolls-parhogi', name: 'Par Hogi', freezerCases: 2, freezerPartial: true, orderSlot: null, useStandardPallets: false, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 0, completed: false, aheadTallies: 0 },
        { id: 'rolls-parker', name: 'Parker', freezerCases: 10, freezerPartial: true, orderSlot: null, useStandardPallets: false, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 0, completed: false, aheadTallies: 0 },
      ],
      pfg: [
        { id: 'pfg-muddy', name: 'Muddy', freezerCases: 25, freezerPartial: false, orderSlot: 'pfg', useStandardPallets: true, standardPallets: 7, useCaseCounts: false, caseCounts: [], completedTallies: 6, completed: false, aheadTallies: 0 },
        { id: 'pfg-sesame', name: 'Sesame', freezerCases: 6, freezerPartial: true, orderSlot: 'pfg', useStandardPallets: true, standardPallets: 2, useCaseCounts: false, caseCounts: [], completedTallies: 0, completed: false, aheadTallies: 0 },
        { id: 'pfg-foc', name: 'Foc ½', freezerCases: null, freezerPartial: false, orderSlot: null, useStandardPallets: false, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 0, completed: false, aheadTallies: 0 },
      ],
    },
  };
}

export function normalizeObItem(raw, categoryId, isSeparateCustomer = null) {
  const isPfg = isSeparateCustomer !== null ? Boolean(isSeparateCustomer) : categoryId === 'pfg';
  let orderSlot = raw?.orderSlot ?? null;
  if (isPfg && orderSlot && orderSlot !== 'pfg') orderSlot = 'pfg';
  if (!isPfg && orderSlot === 'pfg') orderSlot = null;

  const legacyCompleted = Boolean(raw?.completed);
  const caseCounts = Array.isArray(raw?.caseCounts)
    ? raw.caseCounts
        .map((entry) => {
          if (entry && typeof entry === 'object') {
            const c = parseInt(entry.cases, 10);
            return Number.isFinite(c) && c > 0 ? { cases: c, done: Boolean(entry.done) } : null;
          }
          const c = parseInt(entry, 10);
          return Number.isFinite(c) && c > 0 ? { cases: c, done: legacyCompleted } : null;
        })
        .filter(Boolean)
    : [];

  const useStandardPallets = Boolean(raw?.useStandardPallets);
  const standardPallets = Math.max(1, parseInt(raw?.standardPallets, 10) || 1);
  let completedTallies = Math.max(0, parseInt(raw?.completedTallies, 10) || 0);
  if (useStandardPallets && legacyCompleted && completedTallies === 0 && standardPallets === 1) {
    completedTallies = 1;
  }
  const completed = useStandardPallets ? completedTallies >= standardPallets : legacyCompleted;

  return {
    id: String(raw?.id || uid(categoryId)),
    name: String(raw?.name ?? 'New Item'),
    freezerCases:
      raw?.freezerCases === null || raw?.freezerCases === undefined || raw?.freezerCases === ''
        ? null
        : Math.max(0, parseInt(raw.freezerCases, 10) || 0),
    freezerPartial: Boolean(raw?.freezerPartial),
    orderSlot,
    useStandardPallets,
    standardPallets,
    useCaseCounts: Boolean(raw?.useCaseCounts),
    caseCounts,
    completedTallies,
    completed,
    aheadTallies: Math.max(0, parseInt(raw?.aheadTallies, 10) || 0),
  };
}

export function normalizeObState(parsed) {
  const base = createDefaultObState();
  if (!parsed || typeof parsed !== 'object') return base;

  const orders = {
    order1: { ...base.orders.order1, ...(parsed.orders?.order1 || {}) },
    order2: { ...base.orders.order2, ...(parsed.orders?.order2 || {}) },
    pfg: { ...base.orders.pfg, ...(parsed.orders?.pfg || {}) },
  };

  const categories =
    Array.isArray(parsed.categories) && parsed.categories.length > 0
      ? parsed.categories.filter(Boolean).map((c) => normalizeObCategory(c))
      : base.categories.map((c) =>
          c.id === 'pfg' ? { ...c, shipDate: orders.pfg.shipDate || c.shipDate } : { ...c }
        );

  const items = {};
  for (const cat of categories) {
    const rawList = parsed.items?.[cat.id];
    const list = Array.isArray(rawList)
      ? rawList.filter(Boolean)
      : rawList === undefined && !Array.isArray(parsed.categories)
        ? base.items[cat.id] || []
        : [];
    items[cat.id] = list.map((item) => normalizeObItem(item, cat.id, cat.isPfg));
  }

  const editPin =
    typeof parsed.editPin === 'string' && parsed.editPin.trim()
      ? parsed.editPin.trim()
      : DEFAULT_EDIT_PIN;

  return { version: 2, editPin, categories, orders, items };
}

export function loadObState() {
  try {
    const key = scopedKey(OB_STORAGE_PREFIX);
    const raw = localStorage.getItem(key) || (!getActiveNamespace() ? localStorage.getItem(LEGACY_OB_KEY) : null);
    if (!raw) return createDefaultObState();
    return normalizeObState(JSON.parse(raw));
  } catch {
    return createDefaultObState();
  }
}

export function saveObState(state) {
  try {
    localStorage.setItem(scopedKey(OB_STORAGE_PREFIX), JSON.stringify(state));
  } catch (err) {
    console.warn('Could not save Order Board state:', err);
  }
}

// ==========================================================================
// 2. MIXED PALLETS STATE & NORMALIZATION
// ==========================================================================

export function createDefaultMpState() {
  return {
    version: 3,
    editPin: DEFAULT_EDIT_PIN,
    shipDate: '12/10/26',
    orderNumber: '3214093F',
    columns: {
      left: [
        { id: 'mp-cuban', name: 'Cuban', ordered: 8, onHand: null, onHandPartial: false, completed: false, pallet: null },
        { id: 'mp-multigrain', name: 'Multigrain', ordered: 4, onHand: null, onHandPartial: false, completed: false, pallet: null },
        { id: 'mp-focaccia-half', name: 'Focaccia 1/2', ordered: 12, onHand: null, onHandPartial: false, completed: false, pallet: null },
        { id: 'mp-gourmet-brioche', name: 'Gourmet Brioche', ordered: 6, onHand: null, onHandPartial: false, completed: false, pallet: null },
        { id: 'mp-ciabatta', name: 'Ciabatta', ordered: 20, onHand: null, onHandPartial: false, completed: false, pallet: null },
        { id: 'mp-focaccia-square', name: 'Focaccia Square', ordered: 8, onHand: null, onHandPartial: false, completed: false, pallet: null },
        { id: 'mp-ind-cheesecake', name: 'Ind Cheesecake', ordered: 8, onHand: null, onHandPartial: false, completed: false, pallet: null },
        { id: 'mp-lobster-roll', name: 'Lobster Roll', ordered: 4, onHand: null, onHandPartial: false, completed: false, pallet: null },
        { id: 'mp-jalapeno-ched', name: 'Jalapeno Ched', ordered: 4, onHand: null, onHandPartial: false, completed: false, pallet: null },
        { id: 'mp-raspberry-scone', name: 'Raspberry Scone', ordered: 9, onHand: null, onHandPartial: false, completed: false, pallet: null },
        { id: 'mp-almond-half', name: 'Almond 1/2 Sheet', ordered: 8, onHand: null, onHandPartial: false, completed: false, pallet: null },
      ],
      right: [
        { id: 'mp-homestyle', name: 'Homestyle', ordered: 12, onHand: null, onHandPartial: false, completed: false, pallet: null },
        { id: 'mp-muddy-cow', name: 'Muddy Cow', ordered: 5, onHand: null, onHandPartial: false, completed: false, pallet: null },
        { id: 'mp-biscuit', name: 'Biscuit', ordered: 16, onHand: null, onHandPartial: false, completed: false, pallet: null },
        { id: 'mp-cc-wheat', name: 'C&C Wheat', ordered: 4, onHand: null, onHandPartial: false, completed: false, pallet: null },
        { id: 'mp-coffee-cake-loaf', name: 'Coffee Cake Loaf', ordered: 10, onHand: null, onHandPartial: false, completed: false, pallet: null },
        { id: 'mp-cc-white', name: 'C&C White', ordered: 4, onHand: null, onHandPartial: false, completed: false, pallet: null },
        { id: 'mp-key-lime', name: 'Key Lime', ordered: 9, onHand: null, onHandPartial: false, completed: false, pallet: null },
        { id: 'mp-cinnamon-cobb', name: 'Cinnamon Cobb', ordered: 6, onHand: null, onHandPartial: false, completed: false, pallet: null },
        { id: 'mp-triple-chocolate', name: 'Triple Chocolate', ordered: 9, onHand: null, onHandPartial: false, completed: false, pallet: null },
        { id: 'mp-caramel-brownie', name: 'Caramel Brownie', ordered: 9, onHand: null, onHandPartial: false, completed: false, pallet: null },
        { id: 'mp-cranberry-roll', name: 'Cranberry Roll', ordered: 12, onHand: null, onHandPartial: false, completed: false, pallet: null },
      ],
    },
  };
}

export function parseNullableCount(val) {
  if (val === null || val === undefined || val === '') return null;
  const cleaned = String(val).replace(/[^0-9]/g, '');
  if (!cleaned) return null;
  const n = parseInt(cleaned, 10);
  if (!Number.isFinite(n)) return null;
  return Math.max(0, n);
}

export function parseOnHandInput(val) {
  if (val === null || val === undefined) {
    return { onHand: null, onHandPartial: false };
  }
  const str = String(val).trim();
  if (!str) {
    return { onHand: null, onHandPartial: false };
  }
  const hasDot = str.includes('.');
  const digits = str.replace(/[^0-9]/g, '');
  if (!digits && !hasDot) {
    return { onHand: null, onHandPartial: false };
  }
  const num = digits === '' ? 0 : Math.max(0, parseInt(digits, 10));
  return { onHand: Number.isFinite(num) ? num : 0, onHandPartial: hasDot };
}

export function formatOnHandValue(onHand, onHandPartial) {
  if (onHand === null && !onHandPartial) return '';
  const base = onHand === null ? 0 : onHand;
  return `${base}${onHandPartial ? '.' : ''}`;
}

export function parsePalletNumber(val) {
  if (val === null || val === undefined || val === '') return null;
  const cleaned = String(val).replace(/[^0-9]/g, '');
  if (!cleaned) return null;
  const n = parseInt(cleaned, 10);
  if (!Number.isFinite(n) || n < 1) return null;
  return Math.min(99, n);
}

export function normalizeMpItem(raw) {
  const ordered = parseNullableCount(raw?.ordered);
  let onHand;
  let onHandPartial;
  if (typeof raw?.onHand === 'string' && raw.onHand.includes('.')) {
    const parsed = parseOnHandInput(raw.onHand);
    onHand = parsed.onHand;
    onHandPartial = parsed.onHandPartial || Boolean(raw?.onHandPartial);
  } else {
    onHand = parseNullableCount(raw?.onHand);
    onHandPartial = Boolean(raw?.onHandPartial);
    if (onHandPartial && onHand === null) onHand = 0;
  }
  const pallet = parsePalletNumber(raw?.pallet);
  return {
    id: String(raw?.id || uid('mp')),
    name: String(raw?.name ?? ''),
    ordered,
    onHand,
    onHandPartial,
    completed: Boolean(raw?.completed),
    pallet,
  };
}

export function normalizeMpState(parsed) {
  const base = createDefaultMpState();
  if (!parsed || typeof parsed !== 'object') return base;

  const hasSavedShape =
    typeof parsed.version === 'number' || (parsed.columns && typeof parsed.columns === 'object');
  const leftRaw = hasSavedShape
    ? Array.isArray(parsed.columns?.left)
      ? parsed.columns.left.filter(Boolean)
      : []
    : base.columns.left;
  const rightRaw = hasSavedShape
    ? Array.isArray(parsed.columns?.right)
      ? parsed.columns.right.filter(Boolean)
      : []
    : base.columns.right;

  const editPin =
    typeof parsed.editPin === 'string' && parsed.editPin.trim()
      ? parsed.editPin.trim()
      : DEFAULT_EDIT_PIN;

  return {
    version: 3,
    editPin,
    shipDate: typeof parsed.shipDate === 'string' ? parsed.shipDate : base.shipDate,
    orderNumber: typeof parsed.orderNumber === 'string' ? parsed.orderNumber : base.orderNumber,
    columns: {
      left: leftRaw.map((item) => normalizeMpItem(item)),
      right: rightRaw.map((item) => normalizeMpItem(item)),
    },
  };
}

export function loadMpState() {
  try {
    const key = scopedKey(MP_STORAGE_PREFIX);
    const raw = localStorage.getItem(key) || (!getActiveNamespace() ? localStorage.getItem(LEGACY_MP_KEY) : null);
    if (!raw) return createDefaultMpState();
    return normalizeMpState(JSON.parse(raw));
  } catch {
    return createDefaultMpState();
  }
}

export function saveMpState(state) {
  try {
    localStorage.setItem(scopedKey(MP_STORAGE_PREFIX), JSON.stringify(state));
  } catch (err) {
    console.warn('Could not save Mixed Pallets state:', err);
  }
}

export function countDistinctMixedPallets(mpState) {
  const nums = new Set();
  for (const col of ['left', 'right']) {
    for (const item of mpState?.columns?.[col] || []) {
      if (Number.isFinite(item.pallet) && item.pallet >= 1) {
        nums.add(item.pallet);
      }
    }
  }
  return nums.size;
}

// ==========================================================================
// 3. ROLLING 5-SNAPSHOT CATALOG (DAILY CLOCK-CYCLE AUTO + MANUAL ANYTIME)
// ==========================================================================

export function getLocalDayKey(ts = Date.now()) {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function summarizeSnapshot(obState, mpState) {
  let obAssigned = 0;
  let obDone = 0;
  for (const cat of obState?.categories || []) {
    for (const item of obState?.items?.[cat.id] || []) {
      const hasSpec =
        Boolean(item.orderSlot) &&
        (item.useStandardPallets || (item.useCaseCounts && item.caseCounts?.length > 0));
      if (!hasSpec) continue;
      obAssigned += 1;
      const stdOk = !item.useStandardPallets || item.completedTallies >= item.standardPallets;
      const casesOk =
        !(item.useCaseCounts && item.caseCounts?.length > 0) ||
        item.caseCounts.every((c) => c.done);
      if (stdOk && casesOk) obDone += 1;
    }
  }

  let mpOrdered = 0;
  let mpDone = 0;
  for (const col of ['left', 'right']) {
    for (const item of mpState?.columns?.[col] || []) {
      if (item.ordered !== null && item.ordered > 0) {
        mpOrdered += 1;
        if (item.completed) mpDone += 1;
      }
    }
  }

  const wed = obState?.orders?.order1?.shipDate ? `WED ${obState.orders.order1.shipDate}` : '';
  const thu = obState?.orders?.order2?.shipDate ? `THURS ${obState.orders.order2.shipDate}` : '';
  const pfgCat = (obState?.categories || []).find((c) => c.isPfg);
  const pfgTitle = pfgCat?.title || 'PFG';
  const pfgDate = pfgCat?.shipDate || obState?.orders?.pfg?.shipDate || '';
  const pfg = pfgDate ? `${pfgTitle} ${pfgDate}` : '';
  const mp = mpState?.shipDate ? `MP ${mpState.shipDate}` : '';

  return {
    obAssigned,
    obDone,
    mpOrdered,
    mpDone,
    mixedPalletCount: countDistinctMixedPallets(mpState),
    tags: [wed, thu, pfg, mp].filter(Boolean),
  };
}

export function normalizeSnapshotEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const createdAt = Number(raw.createdAt) || Date.now();
  const orderBoard = normalizeObState(raw.orderBoard);
  const mixedPallets = normalizeMpState(raw.mixedPallets);
  const kind = raw.kind === 'auto' ? 'auto' : 'manual';
  const autoDay =
    typeof raw.autoDay === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.autoDay)
      ? raw.autoDay
      : kind === 'auto'
        ? getLocalDayKey(createdAt)
        : '';
  return {
    id: String(raw.id || uid('snap')),
    createdAt,
    kind,
    autoDay,
    note: typeof raw.note === 'string' ? raw.note.trim().slice(0, 80) : '',
    orderBoard,
    mixedPallets,
  };
}

export function normalizeSnapshotStore(raw) {
  const listRaw = Array.isArray(raw)
    ? raw
    : Array.isArray(raw?.snapshots)
      ? raw.snapshots
      : [];
  const valid = listRaw.map((entry) => normalizeSnapshotEntry(entry)).filter(Boolean);
  valid.sort((a, b) => b.createdAt - a.createdAt);
  // Enforce strict 5-snapshot maximum (automatically cycle out anything older than 5)
  const snapshots = valid.slice(0, MAX_SNAPSHOTS);

  let lastAutoSnapDay =
    typeof raw?.lastAutoSnapDay === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.lastAutoSnapDay)
      ? raw.lastAutoSnapDay
      : '';

  for (const s of snapshots) {
    if (s.autoDay && s.autoDay > lastAutoSnapDay) {
      lastAutoSnapDay = s.autoDay;
    }
  }

  return {
    version: 1,
    lastAutoSnapDay,
    snapshots,
  };
}

export function createSnapshotEntry(obState, mpState, { note = '', kind = 'manual', autoDay = '' } = {}) {
  const now = Date.now();
  const cleanKind = kind === 'auto' ? 'auto' : 'manual';
  return {
    id: uid('snap'),
    createdAt: now,
    kind: cleanKind,
    autoDay: cleanKind === 'auto' ? autoDay || getLocalDayKey(now) : '',
    note: String(note || '').trim().slice(0, 80),
    orderBoard: JSON.parse(JSON.stringify(normalizeObState(obState))),
    mixedPallets: JSON.parse(JSON.stringify(normalizeMpState(mpState))),
  };
}

export function loadSnapshotStore() {
  try {
    const raw = localStorage.getItem(scopedKey(SNAP_STORAGE_PREFIX));
    if (!raw) return { version: 1, lastAutoSnapDay: '', snapshots: [] };
    return normalizeSnapshotStore(JSON.parse(raw));
  } catch {
    return { version: 1, lastAutoSnapDay: '', snapshots: [] };
  }
}

export function saveSnapshotStore(store) {
  const normalized = normalizeSnapshotStore(store);
  try {
    localStorage.setItem(scopedKey(SNAP_STORAGE_PREFIX), JSON.stringify(normalized));
  } catch (err) {
    console.warn('Could not save snapshots:', err);
  }
  return normalized;
}
