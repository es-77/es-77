import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const dataPath = path.join(rootDir, 'data', 'contributions.json');
const outPath = path.join(rootDir, 'assets', 'open-source-board.svg');

/**
 * Scroll-replaced 14s animation phase boundaries (in seconds).
 * Phase 0 (0–2s):   All tickets sit in OPEN.
 * Phase 1 (2–7s):   Merged tickets lift, arc, and settle in MERGED.
 * Phase 2 (7–11s):  Closed tickets lift, arc, and settle in CLOSED.
 * Phase 3 (11–13s): Hold final counts (17 / 5 / 5), show summary bar, peek-scroll OPEN.
 * Phase 4 (13–14s): Soft fade out before seamless loop restart.
 */
const TOTAL_DURATION = 14.0;
const PHASE_1_START = 2.0;
const PHASE_1_END = 7.0;
const PHASE_2_START = 7.0;
const PHASE_2_END = 11.0;
const PHASE_3_START = 11.0;
const PHASE_3_END = 13.0;
const FADE_OUT_START = 13.15;
const FADE_OUT_END = 13.85;

// Canvas & grid geometry (fixed 900px width, viewBox scales cleanly on mobile)
const WIDTH = 900;
const HEIGHT = 700;
const COL_Y = 104;
const COL_H = 578;
const COL_W = 276;
const COL_GAP = 16;
const COL_XS = {
  open: 20,
  merged: 20 + COL_W + COL_GAP,
  closed: 20 + (COL_W + COL_GAP) * 2,
};

const LIST_TOP_Y = COL_Y + 48; // 152
const CARD_PAD_X = 12;
const CARD_W = COL_W - CARD_PAD_X * 2; // 252
const CARD_H = 78;
const CARD_GAP = 8;
const SLOT_STEP = CARD_H + CARD_GAP; // 86
const VISIBLE_SLOTS = 6; // 6 * 86 - 8 = 508px inside 520px body

const REPO_COLORS = [
  '#36BCF7',
  '#a371f7',
  '#9ece6a',
  '#e0af68',
  '#f7768e',
  '#7aa2f7',
  '#2ac3de',
  '#ff9e64',
  '#bb9af7',
  '#73daca',
];

const BADGE_META = {
  'ci-passing': { label: 'Passing', colorVar: 'var(--green)', icon: 'check' },
  'ci-failing': { label: 'Failing', colorVar: 'var(--closed)', icon: 'alert' },
  'awaiting-review': { label: 'Awaiting Review', colorVar: 'var(--amber)', icon: 'clock' },
  'review-findings': { label: 'Review Findings', colorVar: 'var(--orange)', icon: 'msg' },
  'merge-conflict': { label: 'Merge Conflict', colorVar: 'var(--closed)', icon: 'branch' },
  'behind-base': { label: 'Behind Base', colorVar: 'var(--muted)', icon: 'down' },
  'pending-ci': { label: 'Pending CI', colorVar: 'var(--blue)', icon: 'hourglass' },
};

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function hashColor(repo) {
  let h = 0;
  for (let i = 0; i < repo.length; i++) {
    h = (h * 31 + repo.charCodeAt(i)) >>> 0;
  }
  return REPO_COLORS[h % REPO_COLORS.length];
}

function pct(sec) {
  return `${((sec / TOTAL_DURATION) * 100).toFixed(2)}%`;
}

function wrapTitle(title, maxCharsPerLine = 38) {
  const words = title.trim().split(/\s+/);
  const lines = ['', ''];
  let lineIdx = 0;

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const candidate = lines[lineIdx] ? `${lines[lineIdx]} ${word}` : word;
    if (candidate.length <= maxCharsPerLine) {
      lines[lineIdx] = candidate;
    } else if (lineIdx === 0) {
      if (!lines[0]) {
        lines[0] = word.slice(0, maxCharsPerLine);
      } else {
        lineIdx = 1;
        lines[1] = word;
      }
    } else {
      // Truncate on line 2 with ellipsis
      const remaining = words.slice(i).join(' ');
      let l2 = lines[1] ? `${lines[1]} ${remaining}` : remaining;
      if (l2.length > maxCharsPerLine) {
        l2 = `${l2.slice(0, maxCharsPerLine - 1).trimEnd()}…`;
      }
      lines[1] = l2;
      break;
    }
  }

  if (lines[1].length > maxCharsPerLine) {
    lines[1] = `${lines[1].slice(0, maxCharsPerLine - 1).trimEnd()}…`;
  }

  return lines.filter(Boolean);
}

function truncateRepo(repo, maxChars = 25) {
  return repo.length > maxChars ? `${repo.slice(0, maxChars - 1)}…` : repo;
}

function renderBadgeIcon(icon, colorVar, x, y) {
  switch (icon) {
    case 'check':
      return `<path d="M${x} ${y + 4} l2.5 2.5 l5 -5" fill="none" stroke="${colorVar}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`;
    case 'alert':
      return `<circle cx="${x + 4}" cy="${y + 4}" r="4.5" fill="none" stroke="${colorVar}" stroke-width="1.3"/><line x1="${x + 4}" y1="${y + 1.8}" x2="${x + 4}" y2="${y + 4.5}" stroke="${colorVar}" stroke-width="1.3" stroke-linecap="round"/><circle cx="${x + 4}" cy="${y + 6.2}" r="0.7" fill="${colorVar}"/>`;
    case 'clock':
      return `<circle cx="${x + 4}" cy="${y + 4}" r="4.5" fill="none" stroke="${colorVar}" stroke-width="1.3"/><path d="M${x + 4} ${y + 2} v2.2 l1.6 1" fill="none" stroke="${colorVar}" stroke-width="1.3" stroke-linecap="round"/>`;
    case 'msg':
      return `<path d="M${x} ${y + 1.5} h8 v5.2 h-4.5 l-2 1.8 v-1.8 h-1.5 z" fill="none" stroke="${colorVar}" stroke-width="1.25" stroke-linejoin="round"/>`;
    case 'branch':
      return `<circle cx="${x + 2}" cy="${y + 1.8}" r="1.4" fill="none" stroke="${colorVar}" stroke-width="1.2"/><circle cx="${x + 2}" cy="${y + 6.8}" r="1.4" fill="none" stroke="${colorVar}" stroke-width="1.2"/><circle cx="${x + 6.5}" cy="${y + 3.2}" r="1.4" fill="none" stroke="${colorVar}" stroke-width="1.2"/><path d="M${x + 2} ${y + 3.2} v2.2 M${x + 2} ${y + 5.2} c0 -1.5 4.5 -0.8 4.5 -2" fill="none" stroke="${colorVar}" stroke-width="1.2"/>`;
    case 'down':
      return `<path d="M${x + 4} ${y + 1} v6 M${x + 1.5} ${y + 4.8} l2.5 2.5 l2.5 -2.5" fill="none" stroke="${colorVar}" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/>`;
    case 'hourglass':
      return `<path d="M${x + 1.5} ${y + 0.8} h5 M${x + 1.5} ${y + 7.5} h5 M${x + 2} ${y + 0.8} c0 2.5 4 2.5 4 3.35 c0 0.85 -4 0.85 -4 3.35 M${x + 6} ${y + 0.8} c0 2.5 -4 2.5 -4 3.35 c0 0.85 4 0.85 4 3.35" fill="none" stroke="${colorVar}" stroke-width="1.15" stroke-linecap="round"/>`;
    default:
      return '';
  }
}

function computeSchedule(count, winStart, winEnd, preferredDur) {
  if (count === 0) return [];
  if (count === 1) {
    const dur = Math.min(preferredDur, winEnd - winStart);
    return [{ start: winStart, end: winStart + dur }];
  }
  const span = winEnd - winStart;
  const dur = Math.min(preferredDur, span / (count * 0.72));
  const stagger = (span - dur) / (count - 1);
  return Array.from({ length: count }, (_, i) => {
    const start = winStart + i * stagger;
    return { start, end: start + dur };
  });
}

function renderCardContent(ticket, idPrefix, morphType = null) {
  const avatarColor = hashColor(ticket.repo);
  const initial = ticket.repo.charAt(0).toUpperCase();
  const repoDisplay = escapeXml(truncateRepo(ticket.repo));
  const lines = wrapTitle(ticket.title);
  const prText = `#${ticket.pr}`;
  const prWidth = Math.max(34, prText.length * 6.4 + 12);
  const prX = CARD_W - 10 - prWidth;

  const line1Svg = `<text x="12" y="34" class="card-title">${escapeXml(lines[0] || '')}</text>`;
  const line2Svg = lines[1]
    ? `<text x="12" y="47" class="card-title">${escapeXml(lines[1])}</text>`
    : '';

  // Status chip(s) at bottom-left
  const openChip = `
    <g class="${morphType ? `${idPrefix}-chip-open` : ''}">
      <rect x="12" y="57" width="46" height="14" rx="7" class="chip-open-bg"/>
      <circle cx="20" cy="64" r="2.5" fill="var(--open)"/>
      <text x="26" y="67.5" class="chip-open-txt">Open</text>
    </g>`;

  let targetChip = '';
  if (morphType === 'merged') {
    targetChip = `
      <g class="${idPrefix}-chip-target" opacity="0">
        <rect x="12" y="57" width="58" height="14" rx="7" class="chip-merged-bg"/>
        <circle cx="20" cy="61.5" r="1.3" fill="none" stroke="var(--merged)" stroke-width="1.2"/>
        <circle cx="20" cy="66.5" r="1.3" fill="none" stroke="var(--merged)" stroke-width="1.2"/>
        <circle cx="24" cy="64.5" r="1.3" fill="none" stroke="var(--merged)" stroke-width="1.2"/>
        <path d="M20 62.8 v2.4 M20 62.5 c1.5 0 2.8 0.8 3.2 1.6" fill="none" stroke="var(--merged)" stroke-width="1.15"/>
        <text x="28" y="67.5" class="chip-merged-txt">Merged</text>
      </g>`;
  } else if (morphType === 'closed') {
    targetChip = `
      <g class="${idPrefix}-chip-target" opacity="0">
        <rect x="12" y="57" width="56" height="14" rx="7" class="chip-closed-bg"/>
        <circle cx="20.5" cy="64" r="3.8" fill="none" stroke="var(--closed)" stroke-width="1.15"/>
        <path d="M18.8 62.3 l3.4 3.4 M22.2 62.3 l-3.4 3.4" stroke="var(--closed)" stroke-width="1.15" stroke-linecap="round"/>
        <text x="27" y="67.5" class="chip-closed-txt">Closed</text>
      </g>`;
  }

  // Optional CI / Review badge at bottom-right
  let badgeSvg = '';
  if (ticket.badge && BADGE_META[ticket.badge]) {
    const b = BADGE_META[ticket.badge];
    const textX = CARD_W - 12;
    const estWidth = b.label.length * 5.2;
    const iconX = textX - estWidth - 13;
    badgeSvg = `
      <g>
        ${renderBadgeIcon(b.icon, b.colorVar, iconX, 60)}
        <text x="${textX}" y="67.5" text-anchor="end" class="badge-txt" fill="${b.colorVar}">${escapeXml(b.label)}</text>
      </g>`;
  } else if (morphType === 'merged') {
    badgeSvg = `<text x="${CARD_W - 12}" y="67.5" text-anchor="end" class="badge-txt ${idPrefix}-chip-target" fill="var(--merged)" opacity="0">Merged PR</text>`;
  } else if (morphType === 'closed') {
    badgeSvg = `<text x="${CARD_W - 12}" y="67.5" text-anchor="end" class="badge-txt ${idPrefix}-chip-target" fill="var(--muted)" opacity="0">Closed PR</text>`;
  }

  return `
    <rect x="2" y="4" width="${CARD_W}" height="${CARD_H}" rx="10" class="card-shadow ${morphType ? `${idPrefix}-shadow` : ''}" opacity="0"/>
    <g class="${morphType === 'closed' ? `${idPrefix}-dim` : ''}">
      <rect x="0" y="0" width="${CARD_W}" height="${CARD_H}" rx="10" class="card-bg"/>
      <circle cx="19" cy="15" r="7" fill="${avatarColor}"/>
      <text x="19" y="18.2" text-anchor="middle" class="repo-initial">${initial}</text>
      <text x="31" y="18.2" class="repo-name">${repoDisplay}</text>
      <rect x="${prX}" y="8" width="${prWidth}" height="15" rx="5" class="pr-chip-bg"/>
      <text x="${prX + prWidth / 2}" y="18.2" text-anchor="middle" class="pr-chip-txt">${prText}</text>
      ${line1Svg}
      ${line2Svg}
      ${openChip}
      ${targetChip}
      ${badgeSvg}
    </g>
    ${morphType === 'merged' ? `<rect x="-1" y="-1" width="${CARD_W + 2}" height="${CARD_H + 2}" rx="11" fill="none" stroke="var(--merged)" stroke-width="2" class="${idPrefix}-pulse" opacity="0"/>` : ''}
  `;
}

function buildDepartingCardCss(idPrefix, initialSlot, targetX, targetY, startSec, endSec, allDepartStartsBefore, isClosed) {
  const startX = COL_XS.open + CARD_PAD_X;
  const shiftDur = 0.28;

  // Build keyframe stops for the outer mover <g> (translation only)
  const stops = [];
  const addStop = (t, x, y, op) => {
    stops.push({ t: Math.max(0, Math.min(TOTAL_DURATION, t)), x, y, op });
  };

  let curSlot = initialSlot;
  let curY = LIST_TOP_Y + curSlot * SLOT_STEP;
  addStop(0, startX, curY, curSlot < VISIBLE_SLOTS ? 1 : 0);

  for (const depT of allDepartStartsBefore) {
    const preOp = curSlot < VISIBLE_SLOTS ? 1 : 0;
    addStop(depT, startX, curY, preOp);
    curSlot -= 1;
    curY = LIST_TOP_Y + curSlot * SLOT_STEP;
    const postOp = curSlot < VISIBLE_SLOTS ? 1 : 0;
    addStop(depT + shiftDur, startX, curY, postOp);
  }

  // Pause right before lift
  const flightDur = endSec - startSec;
  const liftT = startSec + flightDur * 0.14;
  const midT = startSec + flightDur * 0.52;
  const overT = startSec + flightDur * 0.86;
  const midX = (startX + targetX) / 2;
  const midY = Math.min(curY, targetY) - 46;

  addStop(startSec, startX, curY, 1);
  addStop(liftT, startX + 8, curY - 12, 1);
  addStop(midT, midX, midY, 1);
  addStop(overT, targetX, targetY + 5, 1);
  addStop(endSec, targetX, targetY, 1);
  addStop(TOTAL_DURATION, targetX, targetY, 1);

  // Deduplicate/sort stops by time
  const moverKf = stops
    .sort((a, b) => a.t - b.t)
    .map((s) => `${pct(s.t)} { transform: translate(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px); opacity: ${s.op}; }`)
    .join('\n      ');

  // Tilt/scale keyframes on inner wrapper
  const tiltKf = `
      0% { transform: scale(1) rotate(0deg); }
      ${pct(startSec)} { transform: scale(1) rotate(0deg); }
      ${pct(liftT)} { transform: scale(1.04) rotate(2.5deg); }
      ${pct(midT)} { transform: scale(1.05) rotate(2.8deg); }
      ${pct(overT)} { transform: scale(1.01) rotate(-0.8deg); }
      ${pct(endSec)} { transform: scale(1) rotate(0deg); }
      100% { transform: scale(1) rotate(0deg); }`;

  // Shadow opacity keyframes
  const shadowKf = `
      0%, ${pct(startSec)} { opacity: 0; }
      ${pct(liftT)}, ${pct(midT)} { opacity: 0.45; }
      ${pct(endSec)}, 100% { opacity: 0; }`;

  // Chip morph keyframes
  const morphStart = endSec - 0.12;
  const morphEnd = endSec + 0.18;
  const chipOpenKf = `
      0%, ${pct(morphStart)} { opacity: 1; }
      ${pct(morphEnd)}, 100% { opacity: 0; }`;
  const chipTargetKf = `
      0%, ${pct(morphStart)} { opacity: 0; }
      ${pct(morphEnd)}, 100% { opacity: 1; }`;

  let extraCss = '';
  if (!isClosed) {
    const p0 = endSec;
    const p1 = Math.min(TOTAL_DURATION - 0.1, endSec + 0.25);
    const p2 = Math.min(TOTAL_DURATION - 0.05, endSec + 0.6);
    extraCss = `
    .${idPrefix}-pulse {
      transform-box: fill-box;
      transform-origin: center;
      animation: ${idPrefix}-pulse-anim ${TOTAL_DURATION}s ease-out infinite;
    }
    @keyframes ${idPrefix}-pulse-anim {
      0%, ${pct(p0)} { opacity: 0; transform: scale(0.98); }
      ${pct(p0 + 0.05)} { opacity: 0.9; transform: scale(1); }
      ${pct(p1)} { opacity: 0.45; transform: scale(1.045); }
      ${pct(p2)}, 100% { opacity: 0; transform: scale(1.07); }
    }`;
  } else {
    extraCss = `
    .${idPrefix}-dim {
      animation: ${idPrefix}-dim-anim ${TOTAL_DURATION}s ease-out infinite;
    }
    @keyframes ${idPrefix}-dim-anim {
      0%, ${pct(endSec)} { opacity: 1; }
      ${pct(endSec + 0.35)}, 100% { opacity: 0.72; }
    }`;
  }

  return `
    .${idPrefix}-mover {
      animation: ${idPrefix}-move ${TOTAL_DURATION}s linear infinite;
    }
    .${idPrefix}-tilt {
      transform-box: fill-box;
      transform-origin: center;
      animation: ${idPrefix}-tilt-anim ${TOTAL_DURATION}s ease-in-out infinite;
    }
    .${idPrefix}-shadow {
      animation: ${idPrefix}-shadow-anim ${TOTAL_DURATION}s ease-in-out infinite;
    }
    .${idPrefix}-chip-open {
      animation: ${idPrefix}-chip-open-anim ${TOTAL_DURATION}s linear infinite;
    }
    .${idPrefix}-chip-target {
      animation: ${idPrefix}-chip-target-anim ${TOTAL_DURATION}s linear infinite;
    }
    @keyframes ${idPrefix}-move {
      ${moverKf}
    }
    @keyframes ${idPrefix}-tilt-anim {
      ${tiltKf}
    }
    @keyframes ${idPrefix}-shadow-anim {
      ${shadowKf}
    }
    @keyframes ${idPrefix}-chip-open-anim {
      ${chipOpenKf}
    }
    @keyframes ${idPrefix}-chip-target-anim {
      ${chipTargetKf}
    }${extraCss}`;
}

function buildCounterCss(prefix, events, initialVal, finalVal) {
  // events: sorted array of { t, value } when the displayed number switches to value
  const map = new Map();
  map.set(initialVal, [{ start: 0, end: events.length ? events[0].t : TOTAL_DURATION }]);
  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    const nextT = i + 1 < events.length ? events[i + 1].t : TOTAL_DURATION;
    if (!map.has(ev.value)) map.set(ev.value, []);
    map.get(ev.value).push({ start: ev.t, end: nextT });
  }

  let css = '';
  const elements = [];
  for (const [val, intervals] of map.entries()) {
    const cls = `${prefix}-val-${val}`;
    elements.push({ val, cls });
    // Build step opacity keyframes
    const frames = [];
    const first = intervals[0];
    if (first.start > 0) {
      frames.push(`0%, ${pct(Math.max(0, first.start - 0.01))} { opacity: 0; }`);
    }
    for (const iv of intervals) {
      frames.push(`${pct(iv.start)} { opacity: 1; }`);
      if (iv.end < TOTAL_DURATION) {
        frames.push(`${pct(Math.max(iv.start, iv.end - 0.01))} { opacity: 1; }`);
        frames.push(`${pct(iv.end)} { opacity: 0; }`);
      } else {
        frames.push(`100% { opacity: 1; }`);
      }
    }
    css += `
    .${cls} { animation: ${cls}-anim ${TOTAL_DURATION}s linear infinite; }
    @keyframes ${cls}-anim { ${frames.join(' ')} }`;
  }
  return { css, elements, finalVal };
}

function generateSvg(tickets) {
  const merged = tickets.filter((t) => t.final === 'merged');
  const closed = tickets.filter((t) => t.final === 'closed');
  const open = tickets.filter((t) => t.final === 'open');
  const totalCount = tickets.length;

  const mergedSched = computeSchedule(merged.length, PHASE_1_START, PHASE_1_END, 1.1);
  const closedSched = computeSchedule(closed.length, PHASE_2_START, PHASE_2_END, 0.95);

  const allDepartStarts = [
    ...mergedSched.map((s) => s.start),
    ...closedSched.map((s) => s.start),
  ];

  let cssRules = '';
  const movingCardsSvg = [];

  // Merged cards start in OPEN slots 0 .. merged.length - 1
  merged.forEach((ticket, i) => {
    const idPrefix = `m${i}`;
    const targetX = COL_XS.merged + CARD_PAD_X;
    const targetY = LIST_TOP_Y + i * SLOT_STEP;
    const { start, end } = mergedSched[i];
    const priorDeparts = mergedSched.slice(0, i).map((s) => s.start);

    cssRules += buildDepartingCardCss(idPrefix, i, targetX, targetY, start, end, priorDeparts, false);
    movingCardsSvg.push(`
      <g class="${idPrefix}-mover">
        <g class="${idPrefix}-tilt">
          ${renderCardContent(ticket, idPrefix, 'merged')}
        </g>
      </g>`);
  });

  // Closed cards start in OPEN slots merged.length .. merged.length + closed.length - 1
  closed.forEach((ticket, j) => {
    const idPrefix = `c${j}`;
    const initialSlot = merged.length + j;
    const targetX = COL_XS.closed + CARD_PAD_X;
    const targetY = LIST_TOP_Y + j * SLOT_STEP;
    const { start, end } = closedSched[j];
    const priorDeparts = [
      ...mergedSched.map((s) => s.start),
      ...closedSched.slice(0, j).map((s) => s.start),
    ];

    cssRules += buildDepartingCardCss(idPrefix, initialSlot, targetX, targetY, start, end, priorDeparts, true);
    movingCardsSvg.push(`
      <g class="${idPrefix}-mover">
        <g class="${idPrefix}-tilt">
          ${renderCardContent(ticket, idPrefix, 'closed')}
        </g>
      </g>`);
  });

  // Remaining OPEN cards live inside #open-list under #open-clip
  const initialOpenListY = (merged.length + closed.length) * SLOT_STEP;
  const openListStops = [{ t: 0, y: initialOpenListY }];
  const shiftDur = 0.28;
  allDepartStarts.forEach((depT, idx) => {
    const beforeY = (merged.length + closed.length - idx) * SLOT_STEP;
    const afterY = (merged.length + closed.length - idx - 1) * SLOT_STEP;
    openListStops.push({ t: depT, y: beforeY });
    openListStops.push({ t: depT + shiftDur, y: afterY });
  });
  // Hold at y=0, then slowly peek-scroll inside OPEN during Phase 3 if open.length > VISIBLE_SLOTS
  openListStops.push({ t: PHASE_3_START, y: 0 });
  const maxPeek = Math.max(0, (open.length - VISIBLE_SLOTS) * SLOT_STEP);
  const peekDistance = Math.min(maxPeek, 240);
  if (peekDistance > 0) {
    openListStops.push({ t: PHASE_3_START + 0.3, y: 0 });
    openListStops.push({ t: PHASE_3_END - 0.2, y: -peekDistance });
    openListStops.push({ t: TOTAL_DURATION, y: -peekDistance });
  } else {
    openListStops.push({ t: TOTAL_DURATION, y: 0 });
  }

  const openListKf = openListStops
    .map((s) => `${pct(s.t)} { transform: translate(0px, ${s.y.toFixed(1)}px); }`)
    .join('\n      ');

  cssRules += `
    .open-list-scroll {
      animation: open-list-move ${TOTAL_DURATION}s ease-in-out infinite;
    }
    @keyframes open-list-move {
      ${openListKf}
    }`;

  const openCardsSvg = open
    .map((ticket, k) => {
      const y = k * SLOT_STEP;
      return `
        <g transform="translate(${COL_XS.open + CARD_PAD_X}, ${LIST_TOP_Y + y})">
          ${renderCardContent(ticket, `o${k}`, null)}
        </g>`;
    })
    .join('');

  // Live counter ticks
  const openEvents = [
    ...mergedSched.map((s, idx) => ({ t: s.start + 0.15, value: totalCount - (idx + 1) })),
    ...closedSched.map((s, idx) => ({ t: s.start + 0.15, value: totalCount - merged.length - (idx + 1) })),
  ];
  const mergedEvents = mergedSched.map((s, idx) => ({ t: s.end, value: idx + 1 }));
  const closedEvents = closedSched.map((s, idx) => ({ t: s.end, value: idx + 1 }));

  const openCounter = buildCounterCss('cnt-open', openEvents, totalCount, open.length);
  const mergedCounter = buildCounterCss('cnt-merged', mergedEvents, 0, merged.length);
  const closedCounter = buildCounterCss('cnt-closed', closedEvents, 0, closed.length);
  cssRules += openCounter.css + mergedCounter.css + closedCounter.css;

  // Placeholder visibility inside MERGED & CLOSED
  const firstMergedLand = mergedSched.length ? mergedSched[0].end : TOTAL_DURATION;
  const firstClosedLand = closedSched.length ? closedSched[0].end : TOTAL_DURATION;
  cssRules += `
    .ph-merged { animation: ph-merged-anim ${TOTAL_DURATION}s linear infinite; }
    @keyframes ph-merged-anim {
      0%, ${pct(Math.max(0, firstMergedLand - 0.15))} { opacity: 0.65; }
      ${pct(firstMergedLand)}, 100% { opacity: 0; }
    }
    .ph-closed { animation: ph-closed-anim ${TOTAL_DURATION}s linear infinite; }
    @keyframes ph-closed-anim {
      0%, ${pct(Math.max(0, firstClosedLand - 0.15))} { opacity: 0.65; }
      ${pct(firstClosedLand)}, 100% { opacity: 0; }
    }`;

  // Summary bar fade in during Phase 3
  cssRules += `
    .summary-bar { animation: summary-fade ${TOTAL_DURATION}s ease-in-out infinite; }
    @keyframes summary-fade {
      0%, ${pct(PHASE_3_START - 0.5)} { opacity: 0; transform: translateY(4px); }
      ${pct(PHASE_3_START + 0.15)}, ${pct(PHASE_3_END)} { opacity: 1; transform: translateY(0px); }
      ${pct(FADE_OUT_END)}, 100% { opacity: 0; transform: translateY(0px); }
    }
    .board-stage { animation: stage-loop ${TOTAL_DURATION}s ease-in-out infinite; }
    @keyframes stage-loop {
      0% { opacity: 0; }
      ${pct(0.35)}, ${pct(FADE_OUT_START)} { opacity: 1; }
      ${pct(FADE_OUT_END)}, 100% { opacity: 0; }
    }`;

  // Summary bar progress widths
  const barTotalW = 210;
  const wMerged = totalCount ? (merged.length / totalCount) * barTotalW : 0;
  const wOpen = totalCount ? (open.length / totalCount) * barTotalW : 0;
  const wClosed = totalCount ? barTotalW - wMerged - wOpen : 0;
  const mergePct = totalCount ? Math.round((merged.length / totalCount) * 100) : 0;

  const renderCounterTexts = (cx, cy, counter) =>
    counter.elements
      .map((el) => `<text x="${cx}" y="${cy}" text-anchor="middle" class="col-count ${el.cls}">${el.val}</text>`)
      .join('\n        ');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-label="ClickUp-style Kanban board of open-source contributions: ${merged.length} merged, ${open.length} open, ${closed.length} closed">
  <style>
    :root {
      --bg: #1a1b26;
      --col: #1f2335;
      --card: #24283b;
      --border: #2f334d;
      --text: #c0caf5;
      --muted: #7a88b8;
      --open: #36BCF7;
      --merged: #a371f7;
      --closed: #f7768e;
      --green: #9ece6a;
      --amber: #e0af68;
      --orange: #ff9e64;
      --blue: #7aa2f7;
      --chip-bg: #1a1e2e;
      --shadow: #0b0c12;
      --open-tint: rgba(54, 188, 247, 0.14);
      --merged-tint: rgba(163, 113, 247, 0.16);
      --closed-tint: rgba(247, 118, 142, 0.15);
    }
    @media (prefers-color-scheme: light) {
      :root {
        --bg: #f6f8fa;
        --col: #eaeef2;
        --card: #ffffff;
        --border: #d0d7de;
        --text: #1f2328;
        --muted: #59636e;
        --open: #0969da;
        --merged: #8250df;
        --closed: #cf222e;
        --green: #1a7f37;
        --amber: #9a6700;
        --orange: #bc4c00;
        --blue: #0969da;
        --chip-bg: #f3f4f6;
        --shadow: #1f2328;
        --open-tint: rgba(9, 105, 218, 0.12);
        --merged-tint: rgba(130, 80, 223, 0.13);
        --closed-tint: rgba(207, 34, 46, 0.12);
      }
    }
    text {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif;
    }
    .canvas-bg { fill: var(--bg); stroke: var(--border); stroke-width: 1; }
    .toolbar-bg { fill: var(--col); stroke: var(--border); stroke-width: 1; }
    .tab-active { fill: var(--card); stroke: var(--border); stroke-width: 1; }
    .tab-txt-active { fill: var(--text); font-size: 12px; font-weight: 600; }
    .tab-txt-muted { fill: var(--muted); font-size: 12px; font-weight: 500; }
    .pill-bg { fill: var(--card); stroke: var(--border); stroke-width: 1; }
    .pill-txt { fill: var(--muted); font-size: 11px; font-weight: 500; }
    .summary-txt { fill: var(--text); font-size: 12px; font-weight: 600; }
    .summary-sub { fill: var(--muted); font-size: 11px; font-weight: 500; }
    .col-bg { fill: var(--col); stroke: var(--border); stroke-width: 1; }
    .col-title { fill: var(--text); font-size: 11.5px; font-weight: 700; letter-spacing: 0.7px; }
    .col-count-bg { fill: var(--card); stroke: var(--border); stroke-width: 1; }
    .col-count { fill: var(--text); font-size: 11px; font-weight: 700; }
    .placeholder-box { fill: none; stroke: var(--border); stroke-width: 1.5; stroke-dasharray: 5 4; }
    .placeholder-txt { fill: var(--muted); font-size: 11.5px; font-weight: 500; }
    .card-bg { fill: var(--card); stroke: var(--border); stroke-width: 1; }
    .card-shadow { fill: var(--shadow); }
    .repo-initial { fill: #ffffff; font-size: 8.5px; font-weight: 700; }
    .repo-name { fill: var(--muted); font-size: 10.5px; font-weight: 500; }
    .pr-chip-bg { fill: var(--chip-bg); stroke: var(--border); stroke-width: 0.8; }
    .pr-chip-txt {
      fill: var(--muted);
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 9.5px;
      font-weight: 600;
    }
    .card-title { fill: var(--text); font-size: 11px; font-weight: 500; }
    .chip-open-bg { fill: var(--open-tint); }
    .chip-open-txt { fill: var(--open); font-size: 9.5px; font-weight: 600; }
    .chip-merged-bg { fill: var(--merged-tint); }
    .chip-merged-txt { fill: var(--merged); font-size: 9.5px; font-weight: 600; }
    .chip-closed-bg { fill: var(--closed-tint); }
    .chip-closed-txt { fill: var(--closed); font-size: 9.5px; font-weight: 600; }
    .badge-txt { font-size: 9.5px; font-weight: 600; }

    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after {
        animation-duration: 0.001ms !important;
        animation-iteration-count: 1 !important;
        animation-fill-mode: forwards !important;
      }
      .board-stage, .summary-bar { opacity: 1 !important; transform: none !important; }
      .open-list-scroll { transform: translate(0px, 0px) !important; }
      .ph-merged, .ph-closed { opacity: 0 !important; }
    }
    ${cssRules}
  </style>

  <defs>
    <clipPath id="open-clip">
      <rect x="${COL_XS.open + 6}" y="${LIST_TOP_Y - 2}" width="${COL_W - 12}" height="${COL_H - 54}" rx="8"/>
    </clipPath>
    <linearGradient id="open-fade-grad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="var(--col)" stop-opacity="0"/>
      <stop offset="100%" stop-color="var(--col)" stop-opacity="0.96"/>
    </linearGradient>
    <clipPath id="progress-clip">
      <rect x="650" y="72" width="${barTotalW}" height="7" rx="3.5"/>
    </clipPath>
  </defs>

  <!-- Canvas -->
  <rect x="0.5" y="0.5" width="${WIDTH - 1}" height="${HEIGHT - 1}" rx="14" class="canvas-bg"/>

  <g class="board-stage">
    <!-- ClickUp-style Toolbar -->
    <rect x="20" y="16" width="${WIDTH - 40}" height="38" rx="10" class="toolbar-bg"/>
    <rect x="28" y="21" width="76" height="28" rx="7" class="tab-active"/>
    <rect x="38" y="30" width="4" height="10" rx="1" fill="var(--open)"/>
    <rect x="44" y="30" width="4" height="7" rx="1" fill="var(--open)" opacity="0.7"/>
    <rect x="50" y="30" width="4" height="10" rx="1" fill="var(--open)" opacity="0.45"/>
    <text x="61" y="39" class="tab-txt-active">Board</text>

    <line x1="120" y1="31" x2="132" y2="31" stroke="var(--muted)" stroke-width="1.5" stroke-linecap="round"/>
    <line x1="120" y1="35" x2="132" y2="35" stroke="var(--muted)" stroke-width="1.5" stroke-linecap="round"/>
    <line x1="120" y1="39" x2="132" y2="39" stroke="var(--muted)" stroke-width="1.5" stroke-linecap="round"/>
    <text x="139" y="39" class="tab-txt-muted">List</text>
    <rect x="166" y="26" width="74" height="18" rx="9" class="pill-bg"/>
    <text x="203" y="38.5" text-anchor="middle" class="pill-txt" font-size="9.5">coming soon</text>

    <rect x="752" y="22" width="120" height="26" rx="13" class="pill-bg"/>
    <circle cx="766" cy="35" r="3" fill="var(--open)"/>
    <text x="776" y="39" class="pill-txt">Group by: Status</text>

    <!-- Summary Bar (fades in at Phase 3) -->
    <g class="summary-bar">
      <rect x="20" y="61" width="${WIDTH - 40}" height="30" rx="8" class="toolbar-bg"/>
      <circle cx="36" cy="76" r="4" fill="var(--merged)"/>
      <text x="46" y="80" class="summary-txt">${merged.length} Merged</text>
      <text x="115" y="80" class="summary-sub">·</text>
      <circle cx="130" cy="76" r="4" fill="var(--open)"/>
      <text x="140" y="80" class="summary-txt">${open.length} Open</text>
      <text x="197" y="80" class="summary-sub">·</text>
      <circle cx="212" cy="76" r="4" fill="var(--closed)"/>
      <text x="222" y="80" class="summary-txt">${closed.length} Closed</text>
      <text x="638" y="80" text-anchor="end" class="summary-sub">${mergePct}% merge rate</text>
      <rect x="650" y="72" width="${barTotalW}" height="7" rx="3.5" fill="var(--card)"/>
      <g clip-path="url(#progress-clip)">
        <rect x="650" y="72" width="${wMerged.toFixed(1)}" height="7" fill="var(--merged)"/>
        <rect x="${(650 + wMerged).toFixed(1)}" y="72" width="${wOpen.toFixed(1)}" height="7" fill="var(--open)"/>
        <rect x="${(650 + wMerged + wOpen).toFixed(1)}" y="72" width="${wClosed.toFixed(1)}" height="7" fill="var(--closed)"/>
      </g>
    </g>

    <!-- Column: OPEN -->
    <g>
      <rect x="${COL_XS.open}" y="${COL_Y}" width="${COL_W}" height="${COL_H}" rx="12" class="col-bg"/>
      <circle cx="${COL_XS.open + 18}" cy="${COL_Y + 23}" r="4.5" fill="var(--open)"/>
      <text x="${COL_XS.open + 30}" y="${COL_Y + 27}" class="col-title">OPEN</text>
      <rect x="${COL_XS.open + 74}" y="${COL_Y + 13}" width="30" height="20" rx="10" class="col-count-bg"/>
      ${renderCounterTexts(COL_XS.open + 89, COL_Y + 27, openCounter)}
      <path d="M${COL_XS.open + COL_W - 24} ${COL_Y + 23} h10 M${COL_XS.open + COL_W - 19} ${COL_Y + 18} v10" stroke="var(--muted)" stroke-width="1.6" stroke-linecap="round"/>

      <g clip-path="url(#open-clip)">
        <g class="open-list-scroll">
          ${openCardsSvg}
        </g>
      </g>
      <!-- Bottom fade mask over clipped OPEN list -->
      <rect x="${COL_XS.open + 4}" y="${COL_Y + COL_H - 52}" width="${COL_W - 8}" height="46" rx="8" fill="url(#open-fade-grad)" pointer-events="none"/>
    </g>

    <!-- Column: MERGED -->
    <g>
      <rect x="${COL_XS.merged}" y="${COL_Y}" width="${COL_W}" height="${COL_H}" rx="12" class="col-bg"/>
      <circle cx="${COL_XS.merged + 18}" cy="${COL_Y + 23}" r="4.5" fill="var(--merged)"/>
      <text x="${COL_XS.merged + 30}" y="${COL_Y + 27}" class="col-title">MERGED</text>
      <rect x="${COL_XS.merged + 92}" y="${COL_Y + 13}" width="26" height="20" rx="10" class="col-count-bg"/>
      ${renderCounterTexts(COL_XS.merged + 105, COL_Y + 27, mergedCounter)}
      <path d="M${COL_XS.merged + COL_W - 24} ${COL_Y + 23} h10 M${COL_XS.merged + COL_W - 19} ${COL_Y + 18} v10" stroke="var(--muted)" stroke-width="1.6" stroke-linecap="round"/>

      <g class="ph-merged">
        <rect x="${COL_XS.merged + CARD_PAD_X}" y="${LIST_TOP_Y}" width="${CARD_W}" height="${CARD_H}" rx="10" class="placeholder-box"/>
        <text x="${COL_XS.merged + COL_W / 2}" y="${LIST_TOP_Y + 43}" text-anchor="middle" class="placeholder-txt">Drop merged PRs here</text>
      </g>
    </g>

    <!-- Column: CLOSED -->
    <g>
      <rect x="${COL_XS.closed}" y="${COL_Y}" width="${COL_W}" height="${COL_H}" rx="12" class="col-bg"/>
      <circle cx="${COL_XS.closed + 18}" cy="${COL_Y + 23}" r="4.5" fill="var(--closed)"/>
      <text x="${COL_XS.closed + 30}" y="${COL_Y + 27}" class="col-title">CLOSED</text>
      <rect x="${COL_XS.closed + 88}" y="${COL_Y + 13}" width="26" height="20" rx="10" class="col-count-bg"/>
      ${renderCounterTexts(COL_XS.closed + 101, COL_Y + 27, closedCounter)}
      <path d="M${COL_XS.closed + COL_W - 24} ${COL_Y + 23} h10 M${COL_XS.closed + COL_W - 19} ${COL_Y + 18} v10" stroke="var(--muted)" stroke-width="1.6" stroke-linecap="round"/>

      <g class="ph-closed">
        <rect x="${COL_XS.closed + CARD_PAD_X}" y="${LIST_TOP_Y}" width="${CARD_W}" height="${CARD_H}" rx="10" class="placeholder-box"/>
        <text x="${COL_XS.closed + COL_W / 2}" y="${LIST_TOP_Y + 43}" text-anchor="middle" class="placeholder-txt">Drop closed PRs here</text>
      </g>
    </g>

    <!-- Unclipped Moving Cards Layer (Merged + Closed) -->
    <g>
      ${movingCardsSvg.join('\n')}
    </g>
  </g>
</svg>
`;

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, svg, 'utf8');
  return { bytes: Buffer.byteLength(svg, 'utf8'), counts: { open: open.length, merged: merged.length, closed: closed.length, total: totalCount } };
}

const tickets = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
const result = generateSvg(tickets);
console.log(`Generated ${path.relative(rootDir, outPath)} (${(result.bytes / 1024).toFixed(1)} KB) — ${result.counts.merged} merged, ${result.counts.open} open, ${result.counts.closed} closed`);
