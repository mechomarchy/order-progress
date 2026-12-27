// ==========================================================================
// CANONICAL PO SORTING & SMART DAY DEFAULTS
// Verified against US Foodservice POs (7-digit ascending USF SKU sequence),
// 51 historical US Foods & 28 PFG orders in Wherefour, and Wednesday 5-item POs.
// ==========================================================================

function cleanKey(raw) {
  return String(raw || '')
    .toLowerCase()
    .replace(/½/g, '1/2')
    .replace(/¼/g, '1/4')
    .replace(/¾/g, '3/4')
    .replace(/['’"“”]/g, '')
    .replace(/\s*\(fg\)\s*/g, ' ')
    .replace(/[^a-z0-9/&.#+-]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

// ---------- The 5 Wednesday Orange Items ----------
// Always ordered on WED: 6" Sub, House, Lincoln (NOT Lincoln Slider!), Red Cow, Willy
const WED_ITEM_SPECS = [
  {
    wedRank: 10,
    idHints: ['rolls-sub'],
    test: (k) => /\bsub\b/.test(k) || k.includes('cross cut sub'),
  },
  {
    wedRank: 20,
    idHints: ['buns-house'],
    test: (k) => /\bhouse\b/.test(k) && !k.includes('parker'),
  },
  {
    wedRank: 30,
    idHints: ['buns-lincoln'],
    test: (k) => /\b(lincoln|linc)\b/.test(k) && !/\bslider\b/.test(k) && !k.includes('homestyle'),
  },
  {
    wedRank: 40,
    idHints: ['buns-redcow'],
    test: (k) => k.includes('red cow') || k.includes('redcow'),
  },
  {
    wedRank: 50,
    idHints: ['buns-willy'],
    test: (k) => /\bwillys?\b/.test(k),
  },
];

export function getWednesdayRank(name, id = '') {
  const cleanId = String(id || '').trim().toLowerCase();
  const k = cleanKey(name);
  if (cleanId === 'buns-lincslider' || /\bslider\b/.test(k)) return null;
  for (const spec of WED_ITEM_SPECS) {
    if (cleanId && spec.idHints.includes(cleanId)) return spec.wedRank;
    if (k && spec.test(k)) return spec.wedRank;
  }
  return null;
}

export function isWednesdayDefaultItem(name, id = '') {
  return getWednesdayRank(name, id) !== null;
}

export function getDefaultOrderSlotForItem(item, category = null) {
  if (category?.isPfg) return 'pfg';
  if (isWednesdayDefaultItem(item?.name, item?.id)) return 'order1';
  return 'order2';
}

// ---------- Canonical US Foods & PFG PO Sequence (Ascending USF 7-Digit SKU) ----------
// Each entry has a strictly increasing rank (10, 20, 30, ...), exact aliases, and safe matcher.
const CANONICAL_USF_PO_ENTRIES = [
  { rank: 10,  sku: '4193', aliases: ['cuban', 'cuban white', 'cuban white 7.5', 'cuban white 7.5 case', 'cuban roll'] },
  { rank: 20,  sku: '4214', aliases: ['mult', 'multigrain', 'multigrain bread', 'vienna multigrain', 'multigrain bread 5/8', 'multigrain bread 5/8 case'] },
  { rank: 30,  sku: '4216', aliases: ['foc 1/2', 'focaccia 1/2', 'focaccia 1/2 sheet', 'focaccia half', 'focaccia half sheet', '1/2 focaccia'] },
  { rank: 40,  sku: '4110', aliases: ['sourdo', 'sourdough', 'sourdough regular', 'sourdough 3/4', 'regular sourdough', 'sourdough regular 3/4 case'] },
  { rank: 50,  sku: '4157', aliases: ['gourmet brioche', 'brioche gourmet', 'brioche gourmet hamburger bun', 'brioche gourmet hamburger bun 4oz', '4oz brioche'] },
  { rank: 60,  sku: '1307', aliases: ['pecan pie', 'bourbon pecan pie', 'bourbon pecan pie 12ct'] },
  { rank: 70,  sku: '1601', aliases: ['3oz tortilla', 'tortilla 3oz', 'tortilla 3oz 100ct', '3 oz tortilla'] },
  { rank: 80,  sku: '1147', aliases: ['6 white cake', '6 celebration', 'white cake 6', '6 white cake celebration', '6 white cake (celebration) 6/23oz'] },
  { rank: 90,  sku: '1600', aliases: ['1oz tortilla', 'tortilla 1oz', 'tortilla 1oz 200ct', '1 oz tortilla'] },
  { rank: 100, sku: '4104', aliases: ['ciabatta', 'ciabatta bread', 'ciabatta loaf', 'ciabatta bread 8x12 loaf'] },
  { rank: 110, sku: '4202', aliases: ['focaccia square', 'focaccia squares', 'foc square', 'foc squares'] },
  { rank: 120, sku: '1143', aliases: ['ind cheesecake', 'ind. cheesecake', 'ind chzcake', 'ind. chzcake', 'individual cheesecake', 'cheesecake individual', 'cheesecake individual plain 3.5 24ct'] },
  { rank: 130, sku: '1170', aliases: ['tower', 'crave tower', 'chocolate tower', 'crave chocolate tower', 'crave chocolate tower cake'] },
  { rank: 140, sku: '3065', aliases: ['brownie', 'crave brownie', 'smores brownie', 'crave smores', 'crave smores brownie'] },
  { rank: 150, sku: '4122', aliases: ['mini brioche', 'brioche mini', 'mini brioche loaf', 'brioche bread mini loaf', 'brioche bread mini loaf 6/12 oz'] },
  { rank: 160, sku: '1148', aliases: ['6 almond', '6 almond cake', 'almond 6', '6 almond cake 6/15oz'] },
  { rank: 170, sku: '1197', aliases: ['carrot cake', '12 carrot cake', 'carrot cake 12', 'carrot 12'] },
  { rank: 180, sku: '4209', aliases: ['lobster roll', 'lobster rolls', 'lobster', 'lobster roll 8ct'] },
  { rank: 190, sku: '4109', aliases: ['jalapeno cheddar', 'jalapeno ched', 'jalapeno', 'sourdough jalapeno cheddar', 'jalapeno sourdough'] },
  { rank: 200, sku: '3020', aliases: ['raspberry streusel', 'bar raspberry streusel', 'rasp streusel'] },
  { rank: 205, sku: '4203', aliases: ['sub', '6 sub', 'sub roll', 'sub roll 6', 'hoagie white 6 cross cut sub'] },
  { rank: 210, sku: '4189', aliases: ['house', 'house bun', 'house buns'] },
  { rank: 212, sku: '4188', aliases: ['lincoln', 'lincoln bun', 'lincoln buns'] },
  { rank: 214, sku: '4197', aliases: ['red cow', 'redcow', 'red cow bun'] },
  { rank: 216, sku: '4185', aliases: ['willy', 'willys', 'willys hamburger bun'] },
  { rank: 220, sku: '1010', aliases: ['raspberry scone', 'rasp scone', 'raspberry white chocolate scone', 'raspberry white chocolate scone 24ct'] },
  { rank: 230, sku: '3050', aliases: ['caramel pecan', 'caramel pecan bar', 'bar caramel pecan'] },
  { rank: 240, sku: '4123', aliases: ['japanese milk bread', 'milk bread', 'japanese milk', 'japanese milk bread white 2oz'] },
  { rank: 250, sku: '1156', aliases: ['almond 1/2 sheet', 'almond 1/2', '1/2 sheet almond', '1/2 sheet almond cake', 'almond half sheet', '1/2 almond'] },
  { rank: 260, sku: '1172', aliases: ['2oz lava', 'lava 2oz', 'salted caramel lava cake 2oz', '2 oz lava'] },
  { rank: 270, sku: '1173', aliases: ['4oz lava', 'lava 4oz', 'lava', 'lava cake', 'salted caramel lava cake 4oz', '4 oz lava'] },
  { rank: 280, sku: '4106', aliases: ['pullman', 'sourdough pullman', 'sourdough pullman 3/4 10ct'] },
  { rank: 290, sku: '4158', aliases: ['2.4oz brioche', 'brioche 2.4oz', 'brioche hamburger bun 2.4 oz', 'brioche hamburger bun 2.4 oz 3.5 sliced'] },
  { rank: 300, sku: '4159', aliases: ['brioche slider', '3 brioche slider', 'brioche slider bun 3'] },
  { rank: 310, sku: '4225', aliases: ['wh. dinner', 'wh dinner', 'white dinner', 'white dinner roll', 'white dinner rolls', 'white dinner roll 1.4 oz'] },
  { rank: 320, sku: '4118', aliases: ['homestyle', 'homestyle sourdough', 'homestyle sourdough 3/4', 'homestyle sourdough 3/4 (lincoln)'] },
  { rank: 330, sku: '1312', aliases: ['tiramisu'] },
  { rank: 340, sku: '4204', aliases: ['turkish pide', 'pide'] },
  { rank: 350, sku: '1196', aliases: ['ginger carrot', 'ginger carrot cake', 'ginger carrot 1/2', 'ginger carrot cake 1/2 sheet'] },
  { rank: 360, sku: '4222', aliases: ['tono', 'tono focaccia', 'tono foc', 'tono focaccia 1/4 sheet', 'tono focaccia 1/4 sheet 10/16oz'] },
  { rank: 370, sku: '3023', aliases: ['seven layer', '7 layer', 'bar seven layer', 'seven layer bar', '7 layer bar'] },
  { rank: 380, sku: '4288', aliases: ['lincoln slider', 'linc. slider', 'linc slider', 'lincoln slider bun'] },
  { rank: 390, sku: '1149', aliases: ['raspberry cheesecake', 'ind raspberry cheesecake', 'raspberry cheesecake plain 3.5 individual'] },
  { rank: 395, sku: '4133', aliases: ['sesame', 'muddy cow sesame', 'muddy sesame'] },
  { rank: 400, sku: '4132', aliases: ['muddy', 'muddy cow', 'muddy cow bun'] },
  { rank: 410, sku: '1604', aliases: ['biscuit', 'biscuits', 'buttermilk biscuit', 'homestyle biscuit'] },
  { rank: 420, sku: '4141', aliases: ['c&c wheat', 'cc wheat', 'crust & crumb wheat', 'crust and crumb wheat', 'crust & crumb wheat bread sliced 5/8'] },
  { rank: 430, sku: '2100', aliases: ['coffee cake loaf', 'coffee cake', 'old fashioned coffee cake loaf'] },
  { rank: 440, sku: '4210', aliases: ['2# brioche', '2lb brioche', '2 lb brioche', '2# brioche loaf', '2lb brioche bread 6ct'] },
  { rank: 450, sku: '4140', aliases: ['c&c white', 'cc white', 'crust & crumb white', 'crust and crumb white', 'crust & crumb white bread sliced 5/8'] },
  { rank: 460, sku: '1165', aliases: ['flourless', 'flourless chocolate', 'flourless torte', 'flourless chocolate cake', 'flourless chocolate cake torte 2/4lb'] },
  { rank: 470, sku: '1101', aliases: ['key lime', 'keylime', 'key lime cheesecake', 'cheesecake key lime', 'cheesecake key lime 12 unsliced 8lb'] },
  { rank: 480, sku: '1103', aliases: ['coconut', 'crave coconut', 'coconut cake', 'crave coconut cake'] },
  { rank: 490, sku: '4120', aliases: ['cinnamon cobb', 'cinn cobb', 'cinnamon cobblestone', 'cinnamon cobblestone bread 5/8 sliced'] },
  { rank: 500, sku: '4212', aliases: ['vienna', 'vienna sourdough', 'vienna sourdough 5/8', 'vienna sourdough 5/8 case'] },
  { rank: 510, sku: '1403', aliases: ['brioche pullman', 'brioche pullman loaf', 'brioche pullman bread loaf'] },
  { rank: 520, sku: '1154', aliases: ['triple chocolate', 'triple choc', 'triple chocolate cake'] },
  { rank: 530, sku: '4196', aliases: ['par hogi', 'par hogie', 'par hoagie', 'hoagie par bake', 'par bake hoagie'] },
  { rank: 540, sku: '4183', aliases: ['marble', 'marble rye', 'marble rye bread'] },
  { rank: 550, sku: '4178', aliases: ['parker', 'parkerhouse', 'parker house', 'parkerhouse roll', 'parkerhouse bread roll'] },
  { rank: 560, sku: '1100', aliases: ['chzcake', 'cheesecake', 'plain cheesecake', '12 cheesecake', 'vanilla cheesecake', 'cheesecake 12 unsliced frozen vanilla cake'] },
  { rank: 570, sku: '1102', aliases: ['caramel brownie', 'caramel brownie (manny)', 'manny brownie'] },
  { rank: 580, sku: '4219', aliases: ['cranberry roll', 'cranberry rolls', 'cranberry', 'cranberry dinner roll', 'cranberry white dinner rolls'] },
  { rank: 590, sku: '4213', aliases: ['thick cut', 'thickcut', 'thick cut sourdough', 'thick cut sourdough 3/4'] },
  { rank: 600, sku: '3089', aliases: ['monkey bread'] },
  { rank: 610, sku: '1117', aliases: ['tres leches', 'tres leche', 'tres leches coconut', 'tres leches coconut cake 12'] },
];

const EXACT_ALIAS_RANK = new Map();
for (const entry of CANONICAL_USF_PO_ENTRIES) {
  for (const alias of entry.aliases) {
    EXACT_ALIAS_RANK.set(cleanKey(alias), entry.rank);
  }
}

export const UNKNOWN_PO_RANK = 9999;

export function getUsfPoRank(name) {
  const k = cleanKey(name);
  if (!k) return UNKNOWN_PO_RANK;

  if (EXACT_ALIAS_RANK.has(k)) {
    return EXACT_ALIAS_RANK.get(k);
  }

  // Careful ordered fallback rules so substrings like "Brownie" vs "Caramel Brownie"
  // or "Cheesecake" vs "Ind Cheesecake" vs "Key Lime" never collide!
  if (k.includes('caramel') && k.includes('brownie')) return 570;
  if (k.includes('brownie')) return 140;

  if (k.includes('ind') && (k.includes('cheesecake') || k.includes('chzcake'))) {
    return k.includes('rasp') ? 390 : 120;
  }
  if (k.includes('key lime') || k.includes('keylime')) return 470;
  if (k.includes('rasp') && (k.includes('cheesecake') || k.includes('chzcake'))) return 390;
  if (k.includes('cheesecake') || k.includes('chzcake')) return 560;

  if (k.includes('ginger') && k.includes('carrot')) return 350;
  if (k.includes('carrot')) return 170;

  if (k.includes('almond') && (k.includes('1/2') || k.includes('half') || k.includes('sheet'))) return 250;
  if (k.includes('almond')) return 160;

  if (k.includes('tono')) return 360;
  if ((k.includes('focaccia') || k.includes('foc')) && k.includes('sq')) return 110;
  if (k.includes('focaccia') || k.includes('foc')) return 30;

  if (k.includes('brioche') && k.includes('pullman')) return 510;
  if (k.includes('pullman')) return 280;

  if (k.includes('mini') && k.includes('brioche')) return 150;
  if ((k.includes('2#') || k.includes('2lb') || k.includes('2 lb')) && k.includes('brioche')) return 440;
  if (k.includes('gourmet') && k.includes('brioche')) return 50;
  if (k.includes('brioche') && k.includes('slider')) return 300;
  if (k.includes('brioche')) return 290;

  if ((k.includes('lincoln') || k.includes('linc')) && k.includes('slider')) return 380;
  if (k.includes('muddy') && k.includes('sesame')) return 395;
  if (k.includes('sesame')) return 395;
  if (k.includes('muddy')) return 400;

  if ((k.includes('c&c') || k.includes('crust')) && k.includes('wheat')) return 420;
  if ((k.includes('c&c') || k.includes('crust')) && k.includes('white')) return 450;

  if (k.includes('2oz') && k.includes('lava')) return 260;
  if (k.includes('lava')) return 270;

  if (k.includes('3oz') && k.includes('tortilla')) return 70;
  if (k.includes('1oz') && k.includes('tortilla')) return 90;

  if (k.includes('rasp') && k.includes('streusel')) return 200;
  if (k.includes('rasp') && k.includes('scone')) return 220;
  if (k.includes('caramel') && k.includes('pecan')) return 230;
  if (k.includes('pecan') && k.includes('pie')) return 60;

  if (k.includes('seven layer') || k.includes('7 layer')) return 370;
  if (k.includes('tiramisu')) return 330;
  if (k.includes('flourless')) return 460;
  if (k.includes('coconut') && k.includes('tres')) return 610;
  if (k.includes('tres leche')) return 610;
  if (k.includes('coconut')) return 480;
  if (k.includes('triple') && k.includes('choc')) return 520;
  if (k.includes('coffee cake')) return 430;
  if (k.includes('tower')) return 130;
  if (k.includes('monkey')) return 600;

  if (k.includes('cuban')) return 10;
  if (k.includes('multigrain') || k === 'mult') return 20;
  if (k.includes('ciabatta')) return 100;
  if (k.includes('lobster')) return 180;
  if (k.includes('jalapeno')) return 190;
  if (k.includes('milk bread')) return 240;
  if (k.includes('homestyle') && !k.includes('biscuit')) return 320;
  if (k.includes('biscuit')) return 410;
  if (k.includes('pide')) return 340;
  if (k.includes('cobb')) return 490;
  if (k.includes('vienna')) return 500;
  if (k.includes('hoagie') || k.includes('hogi') || k.includes('hogie')) return 530;
  if (k.includes('marble')) return 540;
  if (k.includes('parker')) return 550;
  if (k.includes('cranberry')) return 580;
  if (k.includes('thick cut') || k.includes('thickcut')) return 590;
  if (k.includes('dinner')) return 310;
  if (k.includes('sourdough') || k.includes('sourdo')) return 40;

  return UNKNOWN_PO_RANK;
}

export function getDefaultMasterRank(item, category = null) {
  if (!item) return UNKNOWN_PO_RANK;
  if (!category?.isPfg && item.orderSlot !== 'order2') {
    const wedRank = getWednesdayRank(item.name, item.id);
    if (wedRank !== null) return wedRank / 10; // 1..5 (before Cuban=10)
  }
  return getUsfPoRank(item.name);
}

export function getEffectiveMasterRank(item, category = null) {
  if (item && typeof item === 'object' && Number.isFinite(item.pinnedRank)) {
    return Number(item.pinnedRank);
  }
  return getDefaultMasterRank(item, category);
}

export function getEffectiveUsfPoRank(itemOrName) {
  if (itemOrName && typeof itemOrName === 'object') {
    if (Number.isFinite(itemOrName.pinnedRank)) {
      return Number(itemOrName.pinnedRank);
    }
    return getUsfPoRank(itemOrName.name);
  }
  return getUsfPoRank(itemOrName);
}

/**
 * Computes sort tuple [groupRank, masterSortRank] for an Order Board item inside a category:
 * - Active (ordered) items always appear above inactive (unassigned) items (`groupRank = 0`)
 * - Inactive (unassigned) items appear below active items (`groupRank = 1`)
 * - Within both groups, items follow the exact same unified master sort order (PO guide or user-saved Default Sort).
 */
export function getObItemSortTuple(item, category, hasSpec) {
  const active = Boolean(hasSpec && item?.orderSlot);
  return [active ? 0 : 1, getEffectiveMasterRank(item, category)];
}

/**
 * Sorts all items in a category (or Mixed Pallets) into their unified master sequence
 * regardless of active/inactive status — used to populate the Default Sort Organizer modal.
 */
export function sortItemsByMasterOrder(items, category = null, { useFactoryPoOnly = false } = {}) {
  return (items || [])
    .filter((it) => it && !isMpRowBlank(it))
    .map((item, idx) => ({
      item,
      idx,
      rank: useFactoryPoOnly
        ? getDefaultMasterRank(item, category)
        : getEffectiveMasterRank(item, category),
    }))
    .sort((a, b) => a.rank - b.rank || a.idx - b.idx)
    .map((e) => e.item);
}

export function compareTuples(a, b) {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return 0;
}

/**
 * Full restore-default-sort for an Order Board category's items array.
 * Active items on top in PO order, unassigned items below in PO order.
 * Preserves relative order of any unknown custom items via stable original index.
 */
export function sortObCategoryItemsByPo(items, category, itemHasOrderSpecFn) {
  return (items || [])
    .map((item, idx) => ({
      item,
      idx,
      tuple: getObItemSortTuple(item, category, itemHasOrderSpecFn(item)),
    }))
    .sort((a, b) => compareTuples(a.tuple, b.tuple) || a.idx - b.idx)
    .map((entry) => entry.item);
}

/**
 * Smart single-item insertion for Order Board when an item's order assignment changes:
 * Moves ONLY the edited item to its PO position without scrambling any neighbors
 * the user may have manually dragged around.
 */
export function relocateObItemInPoOrder(items, targetId, category, itemHasOrderSpecFn) {
  const list = [...(items || [])];
  const curIdx = list.findIndex((i) => i.id === targetId);
  if (curIdx === -1) return list;

  const [target] = list.splice(curIdx, 1);
  const targetTuple = getObItemSortTuple(target, category, itemHasOrderSpecFn(target));

  // If unknown product name, insert at the end of its active/inactive group
  let insertAt = list.length;
  for (let i = 0; i < list.length; i++) {
    const otherTuple = getObItemSortTuple(list[i], category, itemHasOrderSpecFn(list[i]));
    if (compareTuples(otherTuple, targetTuple) > 0) {
      insertAt = i;
      break;
    }
  }
  list.splice(insertAt, 0, target);
  return list;
}

export function isMpItemActive(item) {
  return item && item.ordered !== null && item.ordered > 0;
}

export function isMpRowBlank(item) {
  return Boolean(
    item &&
      !String(item.name || '').trim() &&
      item.ordered === null &&
      item.onHand === null &&
      !item.onHandPartial &&
      !item.completed &&
      item.pallet === null
  );
}

/**
 * Computes a clean numeric `pinnedRank` for an item at `targetIdx` inside `list`
 * based on its immediate visual neighbors above and below.
 */
function roundRank(n) {
  return Math.round(n * 10000) / 10000;
}

function getAnchorBaseRank(item, isWedContext = false) {
  if (!item) return UNKNOWN_PO_RANK;
  if (Number.isFinite(item.pinnedRank)) return Number(item.pinnedRank);
  if (isWedContext) {
    const wr = getWednesdayRank(item.name, item.id);
    if (wr !== null) return wr;
  }
  return getUsfPoRank(item.name);
}

export function computePinnedRankFromVisualIndex(list, targetIdx, { isWedContext = false } = {}) {
  const items = list || [];
  if (targetIdx < 0 || targetIdx >= items.length) return 500;

  let prevRank = null;
  for (let i = targetIdx - 1; i >= 0; i--) {
    if (isMpRowBlank(items[i])) continue;
    const r = getAnchorBaseRank(items[i], isWedContext);
    if (r !== UNKNOWN_PO_RANK) {
      prevRank = r;
      break;
    }
  }

  let nextRank = null;
  for (let i = targetIdx + 1; i < items.length; i++) {
    if (isMpRowBlank(items[i])) continue;
    const r = getAnchorBaseRank(items[i], isWedContext);
    if (r !== UNKNOWN_PO_RANK) {
      nextRank = r;
      break;
    }
  }

  if (prevRank !== null && nextRank !== null) {
    if (prevRank < nextRank) return roundRank((prevRank + nextRank) / 2);
    return roundRank(prevRank + 0.5);
  }
  if (prevRank !== null) return roundRank(prevRank + 5);
  if (nextRank !== null) return roundRank(nextRank - 5);
  return 500;
}

/**
 * Returns the master sorted sequence of peer items (excluding `excludeId` and blank rows)
 * for building a "Pin sort spot: After <Product>" selector in popovers.
 */
export function getMasterSortedPeers(allItems, excludeId = null, { isWedContext = false } = {}) {
  return (allItems || [])
    .filter((it) => it && it.id !== excludeId && !isMpRowBlank(it) && String(it.name || '').trim())
    .map((item, idx) => ({
      item,
      idx,
      rank: getAnchorBaseRank(item, isWedContext),
    }))
    .sort((a, b) => a.rank - b.rank || a.idx - b.idx)
    .map((e) => e.item);
}

/**
 * Computes a `pinnedRank` placing an item at `'__TOP__'` or immediately after `afterItemId`
 * in the master sorted peer sequence.
 */
export function computePinnedRankRelativeToPeer(allItems, targetId, anchorSpec, { isWedContext = false } = {}) {
  if (!anchorSpec || anchorSpec === '__AUTO__') return null;
  const peers = getMasterSortedPeers(allItems, targetId, { isWedContext });
  if (peers.length === 0) return 500;

  if (anchorSpec === '__TOP__') {
    const firstR = getAnchorBaseRank(peers[0], isWedContext);
    return roundRank((firstR !== UNKNOWN_PO_RANK ? firstR : 10) - 5);
  }

  const afterIdx = peers.findIndex((p) => p.id === anchorSpec);
  if (afterIdx === -1) return null;

  const prevR = getAnchorBaseRank(peers[afterIdx], isWedContext);
  const basePrev = prevR !== UNKNOWN_PO_RANK ? prevR : 620 + afterIdx * 5;

  let nextR = null;
  for (let i = afterIdx + 1; i < peers.length; i++) {
    const r = getAnchorBaseRank(peers[i], isWedContext);
    if (r !== UNKNOWN_PO_RANK) {
      nextR = r;
      break;
    }
  }

  if (nextR !== null && nextR > basePrev) {
    return roundRank((basePrev + nextR) / 2);
  }
  return roundRank(basePrev + 2.5);
}

/**
 * Describes where a pinned item currently sits relative to its master peers (e.g. "after Pecan Pie").
 */
export function describePinnedNeighbor(allItems, item, { isWedContext = false } = {}) {
  if (!item || !Number.isFinite(item.pinnedRank)) return '';
  const peers = getMasterSortedPeers(allItems, item.id, { isWedContext });
  if (peers.length === 0) return 'Pinned';
  const r = Number(item.pinnedRank);
  let prevPeer = null;
  for (const p of peers) {
    const pr = getAnchorBaseRank(p, isWedContext);
    if (pr <= r) prevPeer = p;
    else break;
  }
  return prevPeer ? `after ${prevPeer.name}` : `before ${peers[0].name}`;
}

/**
 * Smart single-item insertion into a Mixed Pallets column (`left` or `right`):
 * Inserts `item` into `list` right before the first item with a strictly higher PO/pinned rank,
 * leaving any manually moved neighbors undisturbed.
 */
export function insertMpItemInPoOrder(list, item) {
  const without = (list || []).filter((i) => i.id !== item.id);
  const rank = getEffectiveUsfPoRank(item);

  let insertAt = without.length;
  // Keep any trailing blank draft row at the very bottom
  while (insertAt > 0 && isMpRowBlank(without[insertAt - 1])) {
    insertAt -= 1;
  }

  if (rank !== UNKNOWN_PO_RANK) {
    for (let i = 0; i < insertAt; i++) {
      if (isMpRowBlank(without[i])) continue;
      const otherRank = getEffectiveUsfPoRank(without[i]);
      if (otherRank > rank) {
        insertAt = i;
        break;
      }
    }
  }

  without.splice(insertAt, 0, item);
  return without;
}

/**
 * Full restore-default-sort for Mixed Pallets:
 * - Left column  = All items with Ordered > 0, sorted top-to-bottom in canonical USF PO (+ pinned) order
 * - Right column = All items with no Ordered quantity, sorted top-to-bottom in canonical USF PO (+ pinned) order
 */
export function sortMixedPalletsByPo(mpState) {
  const all = [
    ...(mpState?.columns?.left || []),
    ...(mpState?.columns?.right || []),
  ];

  const active = [];
  const inactive = [];
  const blanks = [];

  all.forEach((item, idx) => {
    if (isMpRowBlank(item)) {
      blanks.push(item);
    } else if (isMpItemActive(item)) {
      active.push({ item, idx, rank: getEffectiveUsfPoRank(item) });
    } else {
      inactive.push({ item, idx, rank: getEffectiveUsfPoRank(item) });
    }
  });

  active.sort((a, b) => a.rank - b.rank || a.idx - b.idx);
  inactive.sort((a, b) => a.rank - b.rank || a.idx - b.idx);

  return {
    left: active.map((e) => e.item),
    right: [...inactive.map((e) => e.item), ...blanks],
  };
}
