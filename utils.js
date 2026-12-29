/* ==========================================================================
   SHARED UTILITIES & MICRO-SVG BUILDERS
   Shared across app.js, data.js, order-board-ui.js, mixed-pallets-ui.js,
   snapshots-ui.js, work-orders-ui.js, and pallet-list.js.
   ========================================================================== */

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function escapeAttr(str) {
  return escapeHtml(str).replace(/'/g, '&#39;');
}

export function cloneJson(obj) {
  if (typeof structuredClone === 'function') {
    try {
      return structuredClone(obj);
    } catch {}
  }
  return JSON.parse(JSON.stringify(obj));
}

export const THEME_ICON_DARK =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';

export const THEME_ICON_LIGHT =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>';

const SVG_NS = 'http://www.w3.org/2000/svg';

export function createCheckSvg() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', '21');
  svg.setAttribute('height', '21');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('aria-hidden', 'true');

  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', 'M4.2 13.4L9.4 18.8L20 5');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '3.2');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  svg.appendChild(path);
  return svg;
}

export function createDragSvg() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', '12');
  svg.setAttribute('height', '16');
  svg.setAttribute('viewBox', '0 0 12 16');
  svg.setAttribute('fill', 'currentColor');
  svg.setAttribute('aria-hidden', 'true');
  for (const [cx, cy] of [[3.5, 3.5], [8.5, 3.5], [3.5, 8], [8.5, 8], [3.5, 12.5], [8.5, 12.5]]) {
    const c = document.createElementNS(SVG_NS, 'circle');
    c.setAttribute('cx', String(cx));
    c.setAttribute('cy', String(cy));
    c.setAttribute('r', '1.3');
    svg.appendChild(c);
  }
  return svg;
}

export function createPencilSvg() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', '13');
  svg.setAttribute('height', '13');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z"/>';
  return svg;
}

export function createSortArrowsSvg() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', '12');
  svg.setAttribute('height', '12');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.3');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = '<path d="m3 16 4 4 4-4"/><path d="M7 20V4"/><path d="m21 8-4-4-4 4"/><path d="M17 4v16"/>';
  return svg;
}

export function createTallySvg(count) {
  const safeCount = Math.max(0, Math.min(count, 60));
  const fullGroups = Math.floor(safeCount / 5);
  const rem = safeCount % 5;

  const groupWidth = 22;
  const groupGap = 9;
  const strokeStep = 5.2;

  let totalWidth = 0;
  if (fullGroups > 0) {
    totalWidth += fullGroups * groupWidth + (fullGroups - 1) * groupGap;
  }
  if (rem > 0) {
    if (fullGroups > 0) totalWidth += groupGap;
    totalWidth += (rem - 1) * strokeStep + 4;
  }
  totalWidth = Math.max(totalWidth + 4, 10);

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'tally-svg');
  svg.setAttribute('viewBox', `0 0 ${totalWidth} 22`);
  svg.setAttribute('aria-hidden', 'true');

  let x = 2;
  for (let g = 0; g < fullGroups; g++) {
    for (let i = 0; i < 4; i++) {
      const line = document.createElementNS(SVG_NS, 'line');
      const lx = x + i * strokeStep;
      line.setAttribute('x1', String(lx + 0.6));
      line.setAttribute('y1', '2.5');
      line.setAttribute('x2', String(lx));
      line.setAttribute('y2', '19.5');
      line.setAttribute('stroke', 'currentColor');
      line.setAttribute('stroke-width', '2.1');
      line.setAttribute('stroke-linecap', 'round');
      svg.appendChild(line);
    }
    const slash = document.createElementNS(SVG_NS, 'line');
    slash.setAttribute('x1', String(x - 2));
    slash.setAttribute('y1', '17.5');
    slash.setAttribute('x2', String(x + 3 * strokeStep + 2.5));
    slash.setAttribute('y2', '4.2');
    slash.setAttribute('stroke', 'currentColor');
    slash.setAttribute('stroke-width', '2.2');
    slash.setAttribute('stroke-linecap', 'round');
    svg.appendChild(slash);

    x += groupWidth + groupGap;
  }

  for (let i = 0; i < rem; i++) {
    const line = document.createElementNS(SVG_NS, 'line');
    const lx = x + i * strokeStep;
    line.setAttribute('x1', String(lx + 0.5));
    line.setAttribute('y1', '2.5');
    line.setAttribute('x2', String(lx));
    line.setAttribute('y2', '19.5');
    line.setAttribute('stroke', 'currentColor');
    line.setAttribute('stroke-width', '2.1');
    line.setAttribute('stroke-linecap', 'round');
    svg.appendChild(line);
  }

  return svg;
}
