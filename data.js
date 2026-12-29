// ==========================================================================
// UNIFIED DATA MODEL: ORDER BOARD + MIXED PALLETS + MULTI-WEEK + 5-SLOT SNAPSHOTS
// ==========================================================================

import {
  UNKNOWN_PO_RANK,
  getDefaultMasterRank,
  isMpItemActive,
  isMpRowBlank,
  sortMixedPalletsByPo,
  sortObCategoryItemsByPo,
} from './po-sort.js?v=12';
import { cloneJson } from './utils.js?v=12';

export const DEFAULT_EDIT_PIN = '5313';
export const TARGET_LEFT_ROWS = 11;
export const MAX_SNAPSHOTS = 5;
export const MAX_UPCOMING_WEEKS = 6;

const OB_STORAGE_PREFIX = 'order-pallets:order-board:v1';
const MP_STORAGE_PREFIX = 'order-pallets:mixed-pallets:v1';
const SNAP_STORAGE_PREFIX = 'order-pallets:snapshots:v1';
const WEEKS_STORAGE_PREFIX = 'order-pallets:upcoming-weeks:v1';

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

const DEFAULT_CATEGORIES = [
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

const DEFAULT_OB_ORDERS = {
  order1: { label: 'Order 1', dayLabel: 'WED', shipDate: '12/9', poNumber: '5313', color: 'orange' },
  order2: { label: 'Order 2', dayLabel: 'THURS', shipDate: '12/10', poNumber: '4093', color: 'green' },
  pfg: { label: 'PFG', dayLabel: 'TUES', shipDate: '12-8', poNumber: '', color: 'blue' },
};

function createDefaultObState() {
  return {
    version: 2,
    editPin: DEFAULT_EDIT_PIN,
    categories: DEFAULT_CATEGORIES.map((c) => ({ ...c })),
    orders: {
      order1: { label: 'Order 1', dayLabel: 'WED', shipDate: '12/9', poNumber: '5313', color: 'orange' },
      order2: { label: 'Order 2', dayLabel: 'THURS', shipDate: '12/10', poNumber: '4093', color: 'green' },
      pfg: { label: 'PFG', dayLabel: 'TUES', shipDate: '12-8', poNumber: '', color: 'blue' },
    },
    items: {
      breads: [
        { id: 'breads-mult', name: 'Multigrain', freezerCases: 9, freezerPartial: false, orderSlot: 'order2', useStandardPallets: true, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 0, completed: false, aheadTallies: 0 },
        { id: 'breads-foc', name: 'Focaccia 1/2', freezerCases: 1, freezerPartial: true, orderSlot: 'order2', useStandardPallets: true, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 1, completed: true, aheadTallies: 0 },
        { id: 'breads-sourdo', name: 'Sourdough', freezerCases: 22, freezerPartial: true, orderSlot: 'order2', useStandardPallets: true, standardPallets: 2, useCaseCounts: false, caseCounts: [], completedTallies: 1, completed: false, aheadTallies: 0 },
        { id: 'breads-pullman', name: 'Pullman', freezerCases: 4, freezerPartial: true, orderSlot: 'order2', useStandardPallets: false, standardPallets: 1, useCaseCounts: true, caseCounts: [{ cases: 24, done: true }], completedTallies: 0, completed: true, aheadTallies: 0 },
        { id: 'breads-homestyle', name: 'Homestyle', freezerCases: 0, freezerPartial: false, orderSlot: 'order2', useStandardPallets: true, standardPallets: 2, useCaseCounts: false, caseCounts: [], completedTallies: 2, completed: true, aheadTallies: 0 },
        { id: 'breads-tono', name: 'Tono Focaccia', freezerCases: 23, freezerPartial: true, orderSlot: 'order2', useStandardPallets: false, standardPallets: 1, useCaseCounts: true, caseCounts: [{ cases: 40, done: false }, { cases: 23, done: false }], completedTallies: 0, completed: false, aheadTallies: 0 },
        { id: 'breads-brioche', name: '2# Brioche', freezerCases: 0, freezerPartial: true, orderSlot: 'order2', useStandardPallets: true, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 1, completed: true, aheadTallies: 0 },
        { id: 'breads-marble', name: 'Marble', freezerCases: 0, freezerPartial: true, orderSlot: 'order2', useStandardPallets: true, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 1, completed: true, aheadTallies: 0 },
        { id: 'breads-thickcut', name: 'Thick Cut', freezerCases: 0, freezerPartial: false, orderSlot: 'order2', useStandardPallets: true, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 1, completed: true, aheadTallies: 0 },
        { id: 'breads-ciabatta', name: 'Ciabatta', freezerCases: null, freezerPartial: false, orderSlot: null, useStandardPallets: false, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 0, completed: false, aheadTallies: 0 },
        { id: 'breads-minibrioche', name: 'Mini Brioche', freezerCases: null, freezerPartial: false, orderSlot: null, useStandardPallets: false, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 0, completed: false, aheadTallies: 0 },
        { id: 'breads-jalapeno', name: 'Jalapeno Cheddar', freezerCases: null, freezerPartial: false, orderSlot: null, useStandardPallets: false, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 0, completed: false, aheadTallies: 0 },
        { id: 'breads-pide', name: 'Turkish Pide', freezerCases: null, freezerPartial: false, orderSlot: null, useStandardPallets: false, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 0, completed: false, aheadTallies: 0 },
        { id: 'breads-ccwheat', name: 'C&C Wheat', freezerCases: null, freezerPartial: false, orderSlot: null, useStandardPallets: false, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 0, completed: false, aheadTallies: 0 },
        { id: 'breads-ccwhite', name: 'C&C White', freezerCases: null, freezerPartial: false, orderSlot: null, useStandardPallets: false, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 0, completed: false, aheadTallies: 0 },
        { id: 'breads-cinncobb', name: 'Cinnamon Cobb', freezerCases: null, freezerPartial: false, orderSlot: null, useStandardPallets: false, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 0, completed: false, aheadTallies: 0 },
        { id: 'breads-vienna', name: 'Vienna', freezerCases: null, freezerPartial: false, orderSlot: null, useStandardPallets: false, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 0, completed: false, aheadTallies: 0 },
        { id: 'breads-briochepullman', name: 'Brioche Pullman', freezerCases: null, freezerPartial: false, orderSlot: null, useStandardPallets: false, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 0, completed: false, aheadTallies: 0 },
      ],
      buns: [
        { id: 'buns-house', name: 'House', freezerCases: 23, freezerPartial: true, orderSlot: 'order1', useStandardPallets: false, standardPallets: 1, useCaseCounts: true, caseCounts: [{ cases: 30, done: false }, { cases: 24, done: false }], completedTallies: 0, completed: false, aheadTallies: 0 },
        { id: 'buns-lincoln', name: 'Lincoln', freezerCases: 9, freezerPartial: true, orderSlot: 'order1', useStandardPallets: true, standardPallets: 15, useCaseCounts: false, caseCounts: [], completedTallies: 14, completed: false, aheadTallies: 0 },
        { id: 'buns-redcow', name: 'Red Cow', freezerCases: 8, freezerPartial: false, orderSlot: 'order1', useStandardPallets: true, standardPallets: 5, useCaseCounts: false, caseCounts: [], completedTallies: 0, completed: false, aheadTallies: 0 },
        { id: 'buns-willy', name: 'Willy', freezerCases: 0, freezerPartial: true, orderSlot: 'order1', useStandardPallets: true, standardPallets: 3, useCaseCounts: false, caseCounts: [], completedTallies: 0, completed: false, aheadTallies: 0 },
        { id: 'buns-lincslider', name: 'Lincoln Slider', freezerCases: 13, freezerPartial: true, orderSlot: 'order2', useStandardPallets: false, standardPallets: 1, useCaseCounts: true, caseCounts: [{ cases: 30, done: true }], completedTallies: 0, completed: true, aheadTallies: 0 },
        { id: 'buns-gourmetbrioche', name: 'Gourmet Brioche', freezerCases: null, freezerPartial: false, orderSlot: null, useStandardPallets: false, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 0, completed: false, aheadTallies: 0 },
        { id: 'buns-focsquare', name: 'Focaccia Square', freezerCases: null, freezerPartial: false, orderSlot: null, useStandardPallets: false, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 0, completed: false, aheadTallies: 0 },
        { id: 'buns-brioche24', name: '2.4oz Brioche', freezerCases: null, freezerPartial: false, orderSlot: null, useStandardPallets: false, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 0, completed: false, aheadTallies: 0 },
        { id: 'buns-briocheslider', name: 'Brioche Slider', freezerCases: null, freezerPartial: false, orderSlot: null, useStandardPallets: false, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 0, completed: false, aheadTallies: 0 },
        { id: 'buns-muddycow', name: 'Muddy Cow', freezerCases: null, freezerPartial: false, orderSlot: null, useStandardPallets: false, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 0, completed: false, aheadTallies: 0 },
      ],
      cakes: [
        { id: 'cakes-brownie', name: 'Crave Brownie', freezerCases: 8, freezerPartial: false, orderSlot: 'order2', useStandardPallets: false, standardPallets: 1, useCaseCounts: true, caseCounts: [{ cases: 28, done: true }], completedTallies: 0, completed: true, aheadTallies: 0 },
        { id: 'cakes-almond', name: '6" Almond', freezerCases: 10, freezerPartial: true, orderSlot: 'order2', useStandardPallets: false, standardPallets: 1, useCaseCounts: true, caseCounts: [{ cases: 64, done: true }], completedTallies: 0, completed: true, aheadTallies: 0 },
        { id: 'cakes-tiramisu', name: 'Tiramisu', freezerCases: 6, freezerPartial: false, orderSlot: 'order2', useStandardPallets: false, standardPallets: 1, useCaseCounts: true, caseCounts: [{ cases: 32, done: false }], completedTallies: 0, completed: false, aheadTallies: 0 },
        { id: 'cakes-chzcake', name: 'Cheesecake', freezerCases: 43, freezerPartial: false, orderSlot: 'order2', useStandardPallets: false, standardPallets: 1, useCaseCounts: true, caseCounts: [{ cases: 45, done: false }], completedTallies: 0, completed: false, aheadTallies: 0 },
        { id: 'cakes-white6', name: '6" White Cake', freezerCases: null, freezerPartial: false, orderSlot: null, useStandardPallets: false, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 0, completed: false, aheadTallies: 0 },
        { id: 'cakes-indchz', name: 'Ind Cheesecake', freezerCases: null, freezerPartial: false, orderSlot: null, useStandardPallets: false, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 0, completed: false, aheadTallies: 0 },
        { id: 'cakes-tower', name: 'Crave Tower', freezerCases: null, freezerPartial: false, orderSlot: null, useStandardPallets: false, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 0, completed: false, aheadTallies: 0 },
        { id: 'cakes-raspstreusel', name: 'Raspberry Streusel', freezerCases: null, freezerPartial: false, orderSlot: null, useStandardPallets: false, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 0, completed: false, aheadTallies: 0 },
        { id: 'cakes-raspscone', name: 'Raspberry Scone', freezerCases: null, freezerPartial: false, orderSlot: null, useStandardPallets: false, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 0, completed: false, aheadTallies: 0 },
        { id: 'cakes-caramelpecan', name: 'Caramel Pecan', freezerCases: null, freezerPartial: false, orderSlot: null, useStandardPallets: false, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 0, completed: false, aheadTallies: 0 },
        { id: 'cakes-lava2', name: '2oz Lava', freezerCases: null, freezerPartial: false, orderSlot: null, useStandardPallets: false, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 0, completed: false, aheadTallies: 0 },
        { id: 'cakes-lava4', name: '4oz Lava', freezerCases: null, freezerPartial: false, orderSlot: null, useStandardPallets: false, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 0, completed: false, aheadTallies: 0 },
        { id: 'cakes-sevenlayer', name: 'Seven Layer', freezerCases: null, freezerPartial: false, orderSlot: null, useStandardPallets: false, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 0, completed: false, aheadTallies: 0 },
        { id: 'cakes-coffeecake', name: 'Coffee Cake Loaf', freezerCases: null, freezerPartial: false, orderSlot: null, useStandardPallets: false, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 0, completed: false, aheadTallies: 0 },
        { id: 'cakes-coconut', name: 'Coconut', freezerCases: null, freezerPartial: false, orderSlot: null, useStandardPallets: false, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 0, completed: false, aheadTallies: 0 },
        { id: 'cakes-triplechoc', name: 'Triple Chocolate', freezerCases: null, freezerPartial: false, orderSlot: null, useStandardPallets: false, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 0, completed: false, aheadTallies: 0 },
        { id: 'cakes-monkey', name: 'Monkey Bread', freezerCases: null, freezerPartial: false, orderSlot: null, useStandardPallets: false, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 0, completed: false, aheadTallies: 0 },
      ],
      rolls: [
        { id: 'rolls-sub', name: '6" Sub', freezerCases: 3, freezerPartial: true, orderSlot: 'order1', useStandardPallets: true, standardPallets: 4, useCaseCounts: false, caseCounts: [], completedTallies: 2, completed: false, aheadTallies: 0 },
        { id: 'rolls-cuban', name: 'Cuban', freezerCases: 2, freezerPartial: false, orderSlot: 'order2', useStandardPallets: true, standardPallets: 2, useCaseCounts: false, caseCounts: [], completedTallies: 0, completed: false, aheadTallies: 0 },
        { id: 'rolls-whdinner', name: 'White Dinner Roll', freezerCases: 9, freezerPartial: true, orderSlot: 'order2', useStandardPallets: true, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 1, completed: true, aheadTallies: 0 },
        { id: 'rolls-lobster', name: 'Lobster Roll', freezerCases: null, freezerPartial: false, orderSlot: null, useStandardPallets: false, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 0, completed: false, aheadTallies: 0 },
        { id: 'rolls-milkbread', name: 'Milk Bread', freezerCases: null, freezerPartial: false, orderSlot: null, useStandardPallets: false, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 0, completed: false, aheadTallies: 0 },
        { id: 'rolls-biscuit', name: 'Biscuit', freezerCases: null, freezerPartial: false, orderSlot: null, useStandardPallets: false, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 0, completed: false, aheadTallies: 0 },
        { id: 'rolls-parhogi', name: 'Par Hoagie', freezerCases: 2, freezerPartial: true, orderSlot: null, useStandardPallets: false, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 0, completed: false, aheadTallies: 0 },
        { id: 'rolls-parker', name: 'Parkerhouse', freezerCases: 10, freezerPartial: true, orderSlot: null, useStandardPallets: false, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 0, completed: false, aheadTallies: 0 },
        { id: 'rolls-cranberry', name: 'Cranberry Roll', freezerCases: null, freezerPartial: false, orderSlot: null, useStandardPallets: false, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 0, completed: false, aheadTallies: 0 },
      ],
      pfg: [
        { id: 'pfg-sesame', name: 'Muddy Cow Sesame', freezerCases: 6, freezerPartial: true, orderSlot: 'pfg', useStandardPallets: true, standardPallets: 2, useCaseCounts: false, caseCounts: [], completedTallies: 0, completed: false, aheadTallies: 0 },
        { id: 'pfg-muddy', name: 'Muddy Cow', freezerCases: 25, freezerPartial: false, orderSlot: 'pfg', useStandardPallets: true, standardPallets: 7, useCaseCounts: false, caseCounts: [], completedTallies: 6, completed: false, aheadTallies: 0 },
        { id: 'pfg-foc', name: 'Focaccia 1/2', freezerCases: null, freezerPartial: false, orderSlot: null, useStandardPallets: false, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 0, completed: false, aheadTallies: 0 },
        { id: 'pfg-jalapeno', name: 'Jalapeno Cheddar', freezerCases: null, freezerPartial: false, orderSlot: null, useStandardPallets: false, standardPallets: 1, useCaseCounts: false, caseCounts: [], completedTallies: 0, completed: false, aheadTallies: 0 },
      ],
    },
  };
}

const VALID_OB_SLOTS = new Set(['order1', 'order2', 'pfg']);

export function normalizeObItem(raw, categoryId, isSeparateCustomer = null) {
  let orderSlot = raw?.orderSlot ?? null;
  if (orderSlot && !VALID_OB_SLOTS.has(orderSlot)) orderSlot = null;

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

  const out = {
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
    pinnedRank:
      raw?.pinnedRank !== null && raw?.pinnedRank !== undefined && raw?.pinnedRank !== '' && Number.isFinite(Number(raw.pinnedRank))
        ? Number(raw.pinnedRank)
        : null,
  };
  if (raw?.freezerManual) out.freezerManual = true;
  return out;
}

export function getOrderDayLabel(obState, slot) {
  if (slot === 'order1') {
    const raw = String(obState?.orders?.order1?.dayLabel ?? '').trim();
    return raw || 'WED';
  }
  if (slot === 'order2') {
    const raw = String(obState?.orders?.order2?.dayLabel ?? '').trim();
    return raw || 'THURS';
  }
  if (slot === 'pfg') {
    const raw = String(obState?.orders?.pfg?.dayLabel ?? '').trim();
    return raw || 'TUES';
  }
  return '';
}

function obItemHasOrderSpec(item) {
  return (
    Boolean(item?.orderSlot) &&
    (Boolean(item?.useStandardPallets) ||
      (Boolean(item?.useCaseCounts) && Array.isArray(item?.caseCounts) && item.caseCounts.length > 0))
  );
}

/**
 * Ensures every non-blank item in a list owns an explicit `pinnedRank` on the board itself:
 * - If the list already has user-owned `pinnedRank`s, any newly added item gets `maxRank + 10`
 *   (appended cleanly at the bottom until placed in the Sort Organizer — never reverting to a built-in list).
 * - If a legacy list has zero `pinnedRank`s yet, stamps each item's current rank permanently once.
 */
function ensureDefaultSortRanks(items, category = null) {
  if (!Array.isArray(items) || items.length === 0) return;
  const nonBlanks = items.filter((it) => it && !isMpRowBlank(it));
  if (nonBlanks.length === 0) return;

  const withRank = nonBlanks.filter((it) => Number.isFinite(it.pinnedRank));
  if (withRank.length > 0) {
    let maxRank = Math.max(0, ...withRank.map((it) => Number(it.pinnedRank)));
    for (const it of nonBlanks) {
      if (!Number.isFinite(it.pinnedRank)) {
        maxRank += 10;
        it.pinnedRank = maxRank;
      }
    }
    return;
  }

  const ranked = nonBlanks
    .map((it, idx) => {
      const base = getDefaultMasterRank(it, category);
      return {
        it,
        idx,
        rank: base !== UNKNOWN_PO_RANK ? base : 1000 + idx * 10,
      };
    })
    .sort((a, b) => a.rank - b.rank || a.idx - b.idx);

  ranked.forEach((entry, pos) => {
    entry.it.pinnedRank = (pos + 1) * 10;
  });
}

export function normalizeObState(parsed) {
  if (!parsed || typeof parsed !== 'object') {
    const base = createDefaultObState();
    for (const cat of base.categories) {
      ensureDefaultSortRanks(base.items[cat.id], cat);
    }
    return base;
  }

  const orders = {
    order1: {
      ...DEFAULT_OB_ORDERS.order1,
      ...(parsed.orders?.order1 || {}),
      dayLabel:
        typeof parsed.orders?.order1?.dayLabel === 'string' && parsed.orders.order1.dayLabel.trim()
          ? parsed.orders.order1.dayLabel.trim()
          : 'WED',
    },
    order2: {
      ...DEFAULT_OB_ORDERS.order2,
      ...(parsed.orders?.order2 || {}),
      dayLabel:
        typeof parsed.orders?.order2?.dayLabel === 'string' && parsed.orders.order2.dayLabel.trim()
          ? parsed.orders.order2.dayLabel.trim()
          : 'THURS',
    },
    pfg: {
      ...DEFAULT_OB_ORDERS.pfg,
      ...(parsed.orders?.pfg || {}),
      dayLabel:
        typeof parsed.orders?.pfg?.dayLabel === 'string' && parsed.orders.pfg.dayLabel.trim()
          ? parsed.orders.pfg.dayLabel.trim()
          : 'TUES',
    },
  };

  const hasCustomCategories = Array.isArray(parsed.categories) && parsed.categories.length > 0;
  const categories = hasCustomCategories
    ? parsed.categories.filter(Boolean).map((c) => normalizeObCategory(c))
    : DEFAULT_CATEGORIES.map((c) =>
        c.id === 'pfg' ? { ...c, shipDate: orders.pfg.shipDate || c.shipDate } : { ...c }
      );

  let lazySeed = null;
  const items = {};
  for (const cat of categories) {
    const rawList = parsed.items?.[cat.id];
    let list;
    if (Array.isArray(rawList)) {
      list = rawList.filter(Boolean);
    } else if (rawList === undefined && !Array.isArray(parsed.categories)) {
      if (!lazySeed) lazySeed = createDefaultObState();
      list = lazySeed.items[cat.id] || [];
    } else {
      list = [];
    }
    items[cat.id] = list.map((item) => normalizeObItem(item, cat.id, cat.isPfg));
    ensureDefaultSortRanks(items[cat.id], cat);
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
    if (!raw) return normalizeObState(null);
    return normalizeObState(JSON.parse(raw));
  } catch {
    return normalizeObState(null);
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

function createDefaultMpState() {
  return {
    version: 3,
    editPin: DEFAULT_EDIT_PIN,
    shipDate: '12/10/26',
    orderNumber: '3214093F',
    columns: {
      left: [
        { id: 'mp-cuban', name: 'Cuban', ordered: 8, onHand: 14, onHandPartial: true, completed: true, pallet: 1 },
        { id: 'mp-multigrain', name: 'Multigrain', ordered: 4, onHand: 4, onHandPartial: false, completed: true, pallet: 1 },
        { id: 'mp-focaccia-half', name: 'Focaccia 1/2', ordered: 12, onHand: 15, onHandPartial: false, completed: true, pallet: 1 },
        { id: 'mp-gourmet-brioche', name: 'Gourmet Brioche', ordered: 6, onHand: 7, onHandPartial: true, completed: true, pallet: 2 },
        { id: 'mp-ciabatta', name: 'Ciabatta', ordered: 20, onHand: 12, onHandPartial: false, completed: false, pallet: null },
        { id: 'mp-focaccia-square', name: 'Focaccia Square', ordered: 8, onHand: 8, onHandPartial: false, completed: true, pallet: 2 },
        { id: 'mp-ind-cheesecake', name: 'Ind Cheesecake', ordered: 16, onHand: 10, onHandPartial: false, completed: false, pallet: null },
        { id: 'mp-lobster-roll', name: 'Lobster Roll', ordered: 4, onHand: 6, onHandPartial: false, completed: true, pallet: 1 },
        { id: 'mp-jalapeno-ched', name: 'Jalapeno Ched', ordered: 4, onHand: 4, onHandPartial: false, completed: true, pallet: 2 },
        { id: 'mp-raspberry-scone', name: 'Raspberry Scone', ordered: 9, onHand: 11, onHandPartial: false, completed: true, pallet: 3 },
        { id: 'mp-almond-half', name: 'Almond 1/2 Sheet', ordered: 8, onHand: 5, onHandPartial: false, completed: false, pallet: null },
        { id: 'mp-homestyle', name: 'Homestyle', ordered: 12, onHand: 12, onHandPartial: false, completed: true, pallet: 3 },
        { id: 'mp-muddy-cow', name: 'Muddy Cow', ordered: 15, onHand: 11, onHandPartial: true, completed: false, pallet: null },
        { id: 'mp-biscuit', name: 'Biscuit', ordered: 8, onHand: 10, onHandPartial: false, completed: true, pallet: 3 },
        { id: 'mp-key-lime', name: 'Key Lime', ordered: 9, onHand: 8, onHandPartial: false, completed: false, pallet: null },
        { id: 'mp-cinnamon-cobb', name: 'Cinnamon Cobb', ordered: 6, onHand: 6, onHandPartial: false, completed: true, pallet: 2 },
        { id: 'mp-triple-chocolate', name: 'Triple Chocolate', ordered: 9, onHand: 4, onHandPartial: false, completed: false, pallet: null },
        { id: 'mp-caramel-brownie', name: 'Caramel Brownie', ordered: 9, onHand: 19, onHandPartial: false, completed: true, pallet: 3 },
      ],
      right: [
        { id: 'mp-cc-wheat', name: 'C&C Wheat', ordered: null, onHand: 3, onHandPartial: false, completed: false, pallet: null },
        { id: 'mp-coffee-cake-loaf', name: 'Coffee Cake Loaf', ordered: null, onHand: null, onHandPartial: false, completed: false, pallet: null },
        { id: 'mp-cc-white', name: 'C&C White', ordered: null, onHand: 2, onHandPartial: true, completed: false, pallet: null },
        { id: 'mp-cranberry-roll', name: 'Cranberry Roll', ordered: null, onHand: 12, onHandPartial: true, completed: false, pallet: null },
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
  const out = {
    id: String(raw?.id || uid('mp')),
    name: String(raw?.name ?? ''),
    ordered,
    onHand,
    onHandPartial,
    completed: Boolean(raw?.completed),
    pallet,
    pinnedRank:
      raw?.pinnedRank !== null && raw?.pinnedRank !== undefined && raw?.pinnedRank !== '' && Number.isFinite(Number(raw.pinnedRank))
        ? Number(raw.pinnedRank)
        : null,
  };
  if (raw?.onHandManual) out.onHandManual = true;
  return out;
}

export function normalizeMpState(parsed) {
  if (!parsed || typeof parsed !== 'object') {
    const base = createDefaultMpState();
    ensureDefaultSortRanks([...base.columns.left, ...base.columns.right], null);
    return base;
  }

  const hasSavedShape =
    typeof parsed.version === 'number' || (parsed.columns && typeof parsed.columns === 'object');
  const seed = hasSavedShape ? null : createDefaultMpState();

  const leftRaw = hasSavedShape
    ? Array.isArray(parsed.columns?.left)
      ? parsed.columns.left.filter(Boolean)
      : []
    : seed.columns.left;
  const rightRaw = hasSavedShape
    ? Array.isArray(parsed.columns?.right)
      ? parsed.columns.right.filter(Boolean)
      : []
    : seed.columns.right;

  const editPin =
    typeof parsed.editPin === 'string' && parsed.editPin.trim()
      ? parsed.editPin.trim()
      : DEFAULT_EDIT_PIN;

  const left = leftRaw.map((item) => normalizeMpItem(item));
  const right = rightRaw.map((item) => normalizeMpItem(item));
  ensureDefaultSortRanks([...left, ...right], null);

  return {
    version: 3,
    editPin,
    shipDate: typeof parsed.shipDate === 'string' ? parsed.shipDate : '12/10/26',
    orderNumber: typeof parsed.orderNumber === 'string' ? parsed.orderNumber : '3214093F',
    columns: { left, right },
  };
}

export function loadMpState() {
  try {
    const key = scopedKey(MP_STORAGE_PREFIX);
    const raw = localStorage.getItem(key) || (!getActiveNamespace() ? localStorage.getItem(LEGACY_MP_KEY) : null);
    if (!raw) return normalizeMpState(null);
    return normalizeMpState(JSON.parse(raw));
  } catch {
    return normalizeMpState(null);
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
// 3. MULTI-WEEK STAGING STORE (NEXT WEEK / MULTIPLE WEEKS AHEAD)
// ==========================================================================

function advanceShipDateOneWeek(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const m = s.match(/^(\d{1,2})([/.-])(\d{1,2})(?:\2(\d{2,4}))?$/);
  if (!m) return '';
  const month = parseInt(m[1], 10);
  const sep = m[2];
  const day = parseInt(m[3], 10);
  const yearPart = m[4] || '';
  if (month < 1 || month > 12 || day < 1 || day > 31) return '';

  let fullYear = new Date().getFullYear();
  if (yearPart.length === 2) fullYear = 2000 + parseInt(yearPart, 10);
  else if (yearPart.length === 4) fullYear = parseInt(yearPart, 10);

  const d = new Date(fullYear, month - 1, day);
  if (Number.isNaN(d.getTime())) return '';
  d.setDate(d.getDate() + 7);

  const nextM = m[1].length === 2 && m[1].startsWith('0')
    ? String(d.getMonth() + 1).padStart(2, '0')
    : String(d.getMonth() + 1);
  const nextD = m[3].length === 2 && (m[3].startsWith('0') || sep === '.')
    ? String(d.getDate()).padStart(2, '0')
    : String(d.getDate());

  if (!yearPart) return `${nextM}${sep}${nextD}`;
  const nextY = yearPart.length === 2 ? String(d.getFullYear()).slice(-2) : String(d.getFullYear());
  return `${nextM}${sep}${nextD}${sep}${nextY}`;
}

export function formatWeekTabSummary(obState, mpState, fallback = '') {
  const wed = String(obState?.orders?.order1?.shipDate || '').trim();
  const thu = String(obState?.orders?.order2?.shipDate || mpState?.shipDate || '').trim();
  const shortDate = (str) => {
    const m = str.match(/^(\d{1,2})[/.-](\d{1,2})/);
    return m ? `${parseInt(m[1], 10)}/${parseInt(m[2], 10)}` : str;
  };
  if (wed && thu) {
    const sw = shortDate(wed);
    const st = shortDate(thu);
    return sw === st ? sw : `${sw}–${st}`;
  }
  if (thu) return shortDate(thu);
  if (wed) return shortDate(wed);
  return fallback;
}

function computeProjectedMpLeftover(prevItem) {
  if (!prevItem) return { onHand: null, onHandPartial: false };
  if (prevItem.onHand === null && !prevItem.onHandPartial) {
    return { onHand: null, onHandPartial: false };
  }
  const base = prevItem.onHand ?? 0;
  const sub = prevItem.ordered !== null && prevItem.ordered > 0 ? prevItem.ordered : 0;
  return {
    onHand: Math.max(0, base - sub),
    onHandPartial: Boolean(prevItem.onHandPartial),
  };
}

export function createUpcomingWeekEntry(templateObState, templateMpState, { label = '' } = {}) {
  const srcOb = normalizeObState(templateObState);
  const srcMp = normalizeMpState(templateMpState);

  const nextWedDate = advanceShipDateOneWeek(srcOb.orders.order1.shipDate);
  const nextThuDate = advanceShipDateOneWeek(srcOb.orders.order2.shipDate);
  const nextMpDate = nextThuDate || advanceShipDateOneWeek(srcMp.shipDate);

  // Check if PFG has any still-open items on This Week; if open, preserve PFG into Next Week
  let hasOpenPfg = false;
  for (const cat of srcOb.categories || []) {
    for (const it of srcOb.items?.[cat.id] || []) {
      const hasPfgSpec =
        it.orderSlot === 'pfg' &&
        (it.useStandardPallets || (it.useCaseCounts && it.caseCounts?.length > 0));
      if (!hasPfgSpec) continue;
      const stdOk = !it.useStandardPallets || it.completedTallies >= it.standardPallets;
      const ccOk = !(it.useCaseCounts && it.caseCounts?.length > 0) || it.caseCounts.every((c) => c.done);
      if (!stdOk || !ccOk) {
        hasOpenPfg = true;
        break;
      }
    }
  }

  const preservedPfgDate = hasOpenPfg
    ? srcOb.categories.find((c) => c.isPfg)?.shipDate || srcOb.orders.pfg.shipDate
    : '';
  const preservedPfgDay = hasOpenPfg ? srcOb.orders.pfg.dayLabel || 'TUES' : 'TUES';

  const nextCategories = srcOb.categories.map((c) => ({
    ...c,
    shipDate: c.isPfg ? preservedPfgDate : c.shipDate,
  }));

  const nextObItems = {};
  for (const cat of nextCategories) {
    nextObItems[cat.id] = (srcOb.items[cat.id] || [])
      .filter((it) => String(it.name || '').trim())
      .map((it) => {
        const keepOpenPfgItem =
          hasOpenPfg &&
          it.orderSlot === 'pfg' &&
          (it.useStandardPallets || (it.useCaseCounts && it.caseCounts?.length > 0));
        if (keepOpenPfgItem) {
          return cloneJson(it);
        }
        return {
          id: it.id,
          name: it.name,
          freezerCases: it.freezerCases,
          freezerPartial: it.freezerPartial,
          orderSlot: null,
          useStandardPallets: false,
          standardPallets: 1,
          useCaseCounts: false,
          caseCounts: [],
          completedTallies: 0,
          completed: false,
          aheadTallies: 0,
          pinnedRank: it.pinnedRank ?? null,
        };
      });
  }

  const nextOb = normalizeObState({
    version: 2,
    editPin: srcOb.editPin,
    categories: nextCategories,
    orders: {
      order1: { ...srcOb.orders.order1, dayLabel: 'WED', shipDate: nextWedDate, poNumber: '' },
      order2: { ...srcOb.orders.order2, dayLabel: 'THURS', shipDate: nextThuDate, poNumber: '' },
      pfg: { ...srcOb.orders.pfg, dayLabel: preservedPfgDay, shipDate: preservedPfgDate, poNumber: '' },
    },
    items: nextObItems,
  });

  for (const cat of nextOb.categories) {
    nextOb.items[cat.id] = sortObCategoryItemsByPo(
      nextOb.items[cat.id] || [],
      cat,
      obItemHasOrderSpec
    );
  }

  const mapMpCol = (list) =>
    (list || [])
      .filter((it) => String(it.name || '').trim())
      .map((it) => {
        const leftover = computeProjectedMpLeftover(it);
        return normalizeMpItem({
          id: it.id,
          name: it.name,
          ordered: null,
          onHand: leftover.onHand,
          onHandPartial: leftover.onHandPartial,
          completed: false,
          pallet: null,
          pinnedRank: it.pinnedRank ?? null,
        });
      });

  const nextMp = normalizeMpState({
    version: 3,
    editPin: srcMp.editPin,
    shipDate: nextMpDate,
    orderNumber: '',
    columns: {
      left: mapMpCol(srcMp.columns.left),
      right: mapMpCol(srcMp.columns.right),
    },
  });
  const sortedMp = sortMixedPalletsByPo(nextMp);
  nextMp.columns.left = sortedMp.left;
  nextMp.columns.right = sortedMp.right;

  return {
    id: uid('week'),
    createdAt: Date.now(),
    label: String(label || '').trim().slice(0, 40),
    orderBoard: nextOb,
    mixedPallets: nextMp,
    removedObKeys: [],
    removedMpKeys: [],
  };
}

/**
 * Propagates two-way shared physical inventory & product catalog changes back from
 * an edited upcoming week into This Week (`currentOb`, `currentMp`):
 * - Order Board: freezerCases & freezerPartial (one physical freezer!) + added/renamed items
 * - Mixed Pallets: added/renamed items, plus On Hand for items that are NOT actively ordered on This Week
 */
export function syncSharedPhysicalBackToCurrent(currentOb, currentMp, editedWeek) {
  if (!editedWeek) return { obChanged: false, mpChanged: false };
  let obChanged = false;
  let mpChanged = false;

  const srcOb = editedWeek.orderBoard;
  for (const srcCat of srcOb.categories || []) {
    let curCat = currentOb.categories.find((c) => c.id === srcCat.id);
    if (!curCat) {
      curCat = normalizeObCategory({ ...srcCat, shipDate: '' });
      currentOb.categories.push(curCat);
      currentOb.items[curCat.id] = [];
      obChanged = true;
    } else if (curCat.title !== srcCat.title) {
      curCat.title = srcCat.title;
      obChanged = true;
    }

    const curList = currentOb.items[curCat.id] || (currentOb.items[curCat.id] = []);
    for (const srcItem of srcOb.items?.[srcCat.id] || []) {
      const cleanName = String(srcItem.name || '').trim();
      if (!cleanName) continue;
      let match =
        curList.find((i) => i.id === srcItem.id) ||
        curList.find((i) => String(i.name || '').trim().toLowerCase() === cleanName.toLowerCase());
      if (!match) {
        curList.push(
          normalizeObItem(
            {
              id: srcItem.id,
              name: cleanName,
              freezerCases: srcItem.freezerCases,
              freezerPartial: srcItem.freezerPartial,
              orderSlot: null,
              pinnedRank: srcItem.pinnedRank ?? null,
            },
            curCat.id,
            curCat.isPfg
          )
        );
        obChanged = true;
      } else {
        if (match.name !== cleanName) {
          match.name = cleanName;
          obChanged = true;
        }
        if ((match.pinnedRank ?? null) !== (srcItem.pinnedRank ?? null)) {
          match.pinnedRank = srcItem.pinnedRank ?? null;
          obChanged = true;
        }
        // Physical walk-in freezer cases are shared live across weeks!
        if (
          match.freezerCases !== srcItem.freezerCases ||
          match.freezerPartial !== srcItem.freezerPartial
        ) {
          match.freezerCases = srcItem.freezerCases;
          match.freezerPartial = srcItem.freezerPartial;
          delete srcItem.freezerManual;
          obChanged = true;
        }
      }
    }
  }

  const srcMp = editedWeek.mixedPallets;
  const srcAllMp = [...(srcMp.columns.left || []), ...(srcMp.columns.right || [])];
  const curAllMp = [...(currentMp.columns.left || []), ...(currentMp.columns.right || [])];

  for (const srcItem of srcAllMp) {
    const cleanName = String(srcItem.name || '').trim();
    if (!cleanName) continue;
    const match =
      curAllMp.find((i) => i.id === srcItem.id) ||
      curAllMp.find((i) => String(i.name || '').trim().toLowerCase() === cleanName.toLowerCase());

    if (!match) {
      currentMp.columns.right.push(
        normalizeMpItem({
          id: srcItem.id,
          name: cleanName,
          ordered: null,
          onHand: srcItem.onHand,
          onHandPartial: srcItem.onHandPartial,
          completed: false,
          pallet: null,
          pinnedRank: srcItem.pinnedRank ?? null,
        })
      );
      delete srcItem.onHandManual;
      mpChanged = true;
    } else {
      if (match.name !== cleanName) {
        match.name = cleanName;
        mpChanged = true;
      }
      if ((match.pinnedRank ?? null) !== (srcItem.pinnedRank ?? null)) {
        match.pinnedRank = srcItem.pinnedRank ?? null;
        mpChanged = true;
      }
      // If an item is NOT ordered on This Week, its On Hand is pure physical inventory — sync both ways!
      const orderedOnCurrent = match.ordered !== null && match.ordered > 0;
      if (!orderedOnCurrent) {
        if (
          match.onHand !== srcItem.onHand ||
          match.onHandPartial !== srcItem.onHandPartial
        ) {
          match.onHand = srcItem.onHand;
          match.onHandPartial = srcItem.onHandPartial;
          delete srcItem.onHandManual;
          mpChanged = true;
        }
      }
    }
  }

  return { obChanged, mpChanged };
}

/**
 * Builds lookup maps of items that are STILL INCOMPLETE on the preceding week
 * (`This Week`), so `Next Week` rows can display live WIP badges (e.g. `10/16` or `WED 14/15`).
 */
export function buildPrevWeekIncompleteLookup(prevOb, prevMp) {
  const obById = new Map();
  const obByName = new Map();
  const wedLbl = getOrderDayLabel(prevOb, 'order1');
  const thuLbl = getOrderDayLabel(prevOb, 'order2');
  const pfgCat = (prevOb?.categories || []).find((c) => c.isPfg);
  const pfgLbl = pfgCat?.title || 'PFG';

  for (const cat of prevOb?.categories || []) {
    for (const item of prevOb?.items?.[cat.id] || []) {
      const hasSpec =
        Boolean(item.orderSlot) &&
        (item.useStandardPallets || (item.useCaseCounts && item.caseCounts?.length > 0));
      if (!hasSpec) continue;
      const stdOk = !item.useStandardPallets || item.completedTallies >= item.standardPallets;
      const ccOk =
        !(item.useCaseCounts && item.caseCounts?.length > 0) ||
        item.caseCounts.every((c) => c.done);
      if (stdOk && ccOk) continue;

      const day =
        item.orderSlot === 'order1' ? wedLbl : item.orderSlot === 'order2' ? thuLbl : pfgLbl;
      const prog = item.useStandardPallets
        ? `${item.completedTallies}/${item.standardPallets}`
        : `${item.caseCounts.filter((c) => c.done).length}/${item.caseCounts.length}`;
      const info = {
        slot: item.orderSlot,
        badge: `${day} ${prog}`,
        tooltip: `Still incomplete on This Week (${day}: ${prog} pallets) — click to view This Week`,
      };
      obById.set(item.id, info);
      const clean = String(item.name || '').trim().toLowerCase();
      if (clean) obByName.set(clean, info);
    }
  }

  const mpById = new Map();
  const mpByName = new Map();
  for (const col of ['left', 'right']) {
    for (const item of prevMp?.columns?.[col] || []) {
      if (item.ordered !== null && item.ordered > 0 && !item.completed) {
        const oh = formatOnHandValue(item.onHand, item.onHandPartial) || '0';
        const info = {
          badge: `${oh}/${item.ordered}`,
          tooltip: `Still incomplete on This Week (${oh} of ${item.ordered} cases on hand) — click to view This Week`,
        };
        mpById.set(item.id, info);
        const clean = String(item.name || '').trim().toLowerCase();
        if (clean) mpByName.set(clean, info);
      }
    }
  }

  return {
    getObWip(item) {
      if (!item) return null;
      return obById.get(item.id) || obByName.get(String(item.name || '').trim().toLowerCase()) || null;
    },
    getMpWip(item) {
      if (!item) return null;
      return mpById.get(item.id) || mpByName.get(String(item.name || '').trim().toLowerCase()) || null;
    },
  };
}

/**
 * Propagates live physical inventory changes from Current Week forward through
 * staged upcoming weeks (unless manually overridden on a staged week):
 * - Order Board: freezerCases & freezerPartial (+ newly added categories/items)
 * - Mixed Pallets: projected leftover On Hand = max(0, prev.onHand - prev.ordered) (+ new items)
 * Returns true if any staged week state changed.
 */
export function syncUpcomingWeeksInventory(currentOb, currentMp, store) {
  if (!store || !Array.isArray(store.weeks) || store.weeks.length === 0) return false;

  let changed = false;
  let prevOb = currentOb;
  let prevMp = currentMp;

  const cleanKey = (name) => String(name || '').trim().toLowerCase();

  for (const week of store.weeks) {
    const removedObSet = new Set(Array.isArray(week.removedObKeys) ? week.removedObKeys : []);
    const removedMpSet = new Set(Array.isArray(week.removedMpKeys) ? week.removedMpKeys : []);

    // 1. Sync Order Board Freezer counts, Default Sort ranks, additions & deletions!
    const nextOb = week.orderBoard;

    // Prune deleted categories from upcoming week unless they already hold active orders
    const prevCatIds = new Set((prevOb.categories || []).map((c) => c.id));
    const beforeCatLen = (nextOb.categories || []).length;
    nextOb.categories = (nextOb.categories || []).filter((c) => {
      if (prevCatIds.has(c.id)) return true;
      const hasActive = (nextOb.items?.[c.id] || []).some((it) => obItemHasOrderSpec(it));
      if (!hasActive) delete nextOb.items[c.id];
      return hasActive;
    });
    if (nextOb.categories.length !== beforeCatLen) changed = true;

    for (const prevCat of prevOb.categories || []) {
      let targetCat = nextOb.categories.find((c) => c.id === prevCat.id);
      if (!targetCat) {
        targetCat = normalizeObCategory({ ...prevCat, shipDate: '' });
        nextOb.categories.push(targetCat);
        nextOb.items[targetCat.id] = [];
        changed = true;
      }

      const prevItems = prevOb.items?.[prevCat.id] || [];
      const prevKeySet = new Set();
      for (const pIt of prevItems) {
        if (pIt?.id) prevKeySet.add(pIt.id);
        const pk = cleanKey(pIt?.name);
        if (pk) prevKeySet.add(`name:${pk}`);
      }

      let targetList = nextOb.items[targetCat.id] || (nextOb.items[targetCat.id] = []);
      let catNeedsSort = false;

      // Prune items deleted on This Week (unless already actively ordered on Next Week) + deduplicate
      const seenObKeys = new Set();
      const prunedTargetList = [];
      for (const it of targetList) {
        const nm = cleanKey(it?.name);
        if (!nm) {
          prunedTargetList.push(it);
          continue;
        }
        const activeHere = obItemHasOrderSpec(it);
        const existsInPrev = prevKeySet.has(it.id) || prevKeySet.has(`name:${nm}`);
        const isDuplicate = seenObKeys.has(it.id) || seenObKeys.has(`name:${nm}`);
        if (isDuplicate && !activeHere) {
          changed = true;
          catNeedsSort = true;
          continue;
        }
        if (!existsInPrev && !activeHere) {
          changed = true;
          catNeedsSort = true;
          continue;
        }
        seenObKeys.add(it.id);
        seenObKeys.add(`name:${nm}`);
        prunedTargetList.push(it);
      }
      if (prunedTargetList.length !== targetList.length) {
        nextOb.items[targetCat.id] = prunedTargetList;
        targetList = prunedTargetList;
      }

      for (const prevItem of prevItems) {
        const cleanPrevName = cleanKey(prevItem.name);
        if (!cleanPrevName) continue;
        if (removedObSet.has(prevItem.id) || removedObSet.has(`name:${cleanPrevName}`)) {
          continue;
        }
        let match =
          targetList.find((i) => i.id === prevItem.id) ||
          targetList.find((i) => cleanKey(i.name) === cleanPrevName);
        if (!match) {
          targetList.push(
            normalizeObItem(
              {
                id: prevItem.id,
                name: prevItem.name,
                freezerCases: prevItem.freezerCases,
                freezerPartial: prevItem.freezerPartial,
                orderSlot: null,
                pinnedRank: prevItem.pinnedRank ?? null,
              },
              targetCat.id,
              targetCat.isPfg
            )
          );
          changed = true;
          catNeedsSort = true;
        } else {
          if ((match.pinnedRank ?? null) !== (prevItem.pinnedRank ?? null)) {
            match.pinnedRank = prevItem.pinnedRank ?? null;
            changed = true;
            catNeedsSort = true;
          }
          if (!match.freezerManual) {
            if (
              match.freezerCases !== prevItem.freezerCases ||
              match.freezerPartial !== prevItem.freezerPartial
            ) {
              match.freezerCases = prevItem.freezerCases;
              match.freezerPartial = prevItem.freezerPartial;
              changed = true;
            }
          }
        }
      }

      if (catNeedsSort) {
        nextOb.items[targetCat.id] = sortObCategoryItemsByPo(
          nextOb.items[targetCat.id],
          targetCat,
          obItemHasOrderSpec
        );
      }
    }

    // 2. Sync Mixed Pallets leftover On Hand, Default Sort ranks, additions & deletions!
    const nextMp = week.mixedPallets;
    const prevAllMp = [...(prevMp.columns.left || []), ...(prevMp.columns.right || [])];
    const prevMpKeySet = new Set();
    for (const pIt of prevAllMp) {
      if (pIt?.id) prevMpKeySet.add(pIt.id);
      const pk = cleanKey(pIt?.name);
      if (pk) prevMpKeySet.add(`name:${pk}`);
    }

    let mpNeedsSort = false;
    // Also re-sort if 0 active items exist on Next Week yet items are still split into left column
    if (
      (nextMp.columns.left || []).length > 0 &&
      !(nextMp.columns.left || []).some((it) => isMpItemActive(it) || isMpRowBlank(it))
    ) {
      mpNeedsSort = true;
      changed = true;
    }

    const seenMpKeys = new Set();
    const filterMpCol = (colList) => {
      const out = [];
      for (const it of colList || []) {
        if (isMpRowBlank(it)) {
          out.push(it);
          continue;
        }
        const nm = cleanKey(it?.name);
        const activeHere = isMpItemActive(it);
        const existsInPrev = prevMpKeySet.has(it.id) || (nm && prevMpKeySet.has(`name:${nm}`));
        const isDup = seenMpKeys.has(it.id) || (nm && seenMpKeys.has(`name:${nm}`));
        if (isDup && !activeHere) {
          changed = true;
          mpNeedsSort = true;
          continue;
        }
        if (!existsInPrev && !activeHere) {
          changed = true;
          mpNeedsSort = true;
          continue;
        }
        seenMpKeys.add(it.id);
        if (nm) seenMpKeys.add(`name:${nm}`);
        out.push(it);
      }
      return out;
    };

    // Process active/left first so active duplicates always win over inactive duplicates
    nextMp.columns.left = filterMpCol(nextMp.columns.left);
    nextMp.columns.right = filterMpCol(nextMp.columns.right);

    const nextAllMp = [...(nextMp.columns.left || []), ...(nextMp.columns.right || [])];

    for (const prevItem of prevAllMp) {
      const cleanPrevName = cleanKey(prevItem.name);
      if (!cleanPrevName) continue;
      if (removedMpSet.has(prevItem.id) || removedMpSet.has(`name:${cleanPrevName}`)) {
        continue;
      }
      const leftover = computeProjectedMpLeftover(prevItem);
      const match =
        nextAllMp.find((i) => i.id === prevItem.id) ||
        nextAllMp.find((i) => cleanKey(i.name) === cleanPrevName);

      if (!match) {
        nextMp.columns.right.push(
          normalizeMpItem({
            id: prevItem.id,
            name: prevItem.name,
            ordered: null,
            onHand: leftover.onHand,
            onHandPartial: leftover.onHandPartial,
            completed: false,
            pallet: null,
            pinnedRank: prevItem.pinnedRank ?? null,
          })
        );
        changed = true;
        mpNeedsSort = true;
      } else {
        if ((match.pinnedRank ?? null) !== (prevItem.pinnedRank ?? null)) {
          match.pinnedRank = prevItem.pinnedRank ?? null;
          changed = true;
          mpNeedsSort = true;
        }
        if (!match.onHandManual) {
          if (
            match.onHand !== leftover.onHand ||
            match.onHandPartial !== leftover.onHandPartial
          ) {
            const wasMet =
              match.ordered !== null &&
              match.ordered > 0 &&
              match.onHand !== null &&
              match.onHand >= match.ordered;
            match.onHand = leftover.onHand;
            match.onHandPartial = leftover.onHandPartial;
            const nowMet =
              match.ordered !== null &&
              match.ordered > 0 &&
              match.onHand !== null &&
              match.onHand >= match.ordered;
            if (nowMet && !match.completed) match.completed = true;
            else if (wasMet && !nowMet) match.completed = false;
            changed = true;
          }
        }
      }
    }

    if (mpNeedsSort) {
      const sorted = sortMixedPalletsByPo(nextMp);
      nextMp.columns.left = sorted.left;
      nextMp.columns.right = sorted.right;
    }

    // Keep Thursday Order Board Date & PO # synchronized with Mixed Pallets on upcoming weeks
    const thuDate = String(nextOb.orders?.order2?.shipDate || '').trim();
    const thuPo = String(nextOb.orders?.order2?.poNumber || '').trim();
    if (thuDate && nextMp.shipDate !== thuDate) {
      nextMp.shipDate = thuDate;
      changed = true;
    }
    if (thuPo && nextMp.orderNumber !== thuPo) {
      nextMp.orderNumber = thuPo;
      changed = true;
    }

    prevOb = nextOb;
    prevMp = nextMp;
  }

  return changed;
}

function normalizeUpcomingWeekEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  return {
    id: String(raw.id || uid('week')),
    createdAt: Number(raw.createdAt) || Date.now(),
    label: typeof raw.label === 'string' ? raw.label.trim().slice(0, 40) : '',
    orderBoard: normalizeObState(raw.orderBoard),
    mixedPallets: normalizeMpState(raw.mixedPallets),
    removedObKeys: Array.isArray(raw.removedObKeys) ? raw.removedObKeys.map(String) : [],
    removedMpKeys: Array.isArray(raw.removedMpKeys) ? raw.removedMpKeys.map(String) : [],
  };
}

export function normalizeUpcomingWeeksStore(raw) {
  const listRaw = Array.isArray(raw)
    ? raw
    : Array.isArray(raw?.weeks)
      ? raw.weeks
      : [];
  const weeks = listRaw
    .map((entry) => normalizeUpcomingWeekEntry(entry))
    .filter(Boolean)
    .slice(0, MAX_UPCOMING_WEEKS);
  return {
    version: 1,
    weeks,
  };
}

export function loadUpcomingWeeksStore() {
  try {
    const raw = localStorage.getItem(scopedKey(WEEKS_STORAGE_PREFIX));
    if (!raw) return { version: 1, weeks: [] };
    return normalizeUpcomingWeeksStore(JSON.parse(raw));
  } catch {
    return { version: 1, weeks: [] };
  }
}

export function saveUpcomingWeeksStore(store) {
  const normalized = normalizeUpcomingWeeksStore(store);
  try {
    localStorage.setItem(scopedKey(WEEKS_STORAGE_PREFIX), JSON.stringify(normalized));
  } catch (err) {
    console.warn('Could not save upcoming weeks:', err);
  }
  return normalized;
}

// ==========================================================================
// 4. ROLLING 5-SNAPSHOT CATALOG (DAILY CLOCK-CYCLE AUTO + MANUAL ANYTIME)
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

  const wedLbl = getOrderDayLabel(obState, 'order1');
  const thuLbl = getOrderDayLabel(obState, 'order2');
  const pfgDayLbl = getOrderDayLabel(obState, 'pfg');
  const wed = obState?.orders?.order1?.shipDate ? `${wedLbl} ${obState.orders.order1.shipDate}` : '';
  const thu = obState?.orders?.order2?.shipDate ? `${thuLbl} ${obState.orders.order2.shipDate}` : '';
  const pfgCat = (obState?.categories || []).find((c) => c.isPfg);
  const pfgTitle = pfgCat?.title || 'PFG';
  const pfgDate = pfgCat?.shipDate || obState?.orders?.pfg?.shipDate || '';
  const pfg = pfgDate ? `${pfgTitle}${pfgDayLbl ? ' ' + pfgDayLbl : ''} ${pfgDate}` : '';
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

export function listOpenItemsSummary(obState, mpState) {
  const obOpen = [];
  const wedLbl = getOrderDayLabel(obState, 'order1');
  const thuLbl = getOrderDayLabel(obState, 'order2');
  const pfgCat = (obState?.categories || []).find((c) => c.isPfg);
  const pfgLbl = pfgCat?.title || 'PFG';

  for (const cat of obState?.categories || []) {
    for (const item of obState?.items?.[cat.id] || []) {
      const hasSpec =
        Boolean(item.orderSlot) &&
        (item.useStandardPallets || (item.useCaseCounts && item.caseCounts?.length > 0));
      if (!hasSpec) continue;
      const stdOk = !item.useStandardPallets || item.completedTallies >= item.standardPallets;
      const casesOk =
        !(item.useCaseCounts && item.caseCounts?.length > 0) ||
        item.caseCounts.every((c) => c.done);
      if (!stdOk || !casesOk) {
        const slotLbl =
          item.orderSlot === 'order1' ? wedLbl : item.orderSlot === 'order2' ? thuLbl : pfgLbl;
        const detail = item.useStandardPallets
          ? `${item.completedTallies}/${item.standardPallets} plt`
          : `${item.caseCounts.filter((c) => c.done).length}/${item.caseCounts.length} plt`;
        obOpen.push(`${item.name} (${slotLbl} · ${detail})`);
      }
    }
  }

  const mpOpen = [];
  for (const col of ['left', 'right']) {
    for (const item of mpState?.columns?.[col] || []) {
      if (item.ordered !== null && item.ordered > 0 && !item.completed) {
        const oh = formatOnHandValue(item.onHand, item.onHandPartial) || '0';
        mpOpen.push(`${item.name} (${oh}/${item.ordered} cs)`);
      }
    }
  }

  return { obOpen, mpOpen, totalOpen: obOpen.length + mpOpen.length };
}

function normalizeSnapshotEntry(raw) {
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
    orderBoard: cloneJson(normalizeObState(obState)),
    mixedPallets: cloneJson(normalizeMpState(mpState)),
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
