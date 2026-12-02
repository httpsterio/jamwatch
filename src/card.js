// The "scoreboard card": the whole daily digest as one PNG.
import { createRequire } from 'node:module';
import { FONT, font } from './fonts.js'; // must be imported before any canvas is created
import { renderChart, PALETTE } from './chart.js';

const require = createRequire(import.meta.url);
const { createCanvas } = require('canvas');

export const CARD_W = 1000;
export const CARD_H = 625;
const SCALE = 2;
const P = 32; // outer padding
const GAP = 16;

const C = {
  ...PALETTE,
  bg: '#171335',
  panel: '#1F1A47',
  border: '#3A365D',
  up: '#8CD966',
  down: '#F24D66',
};

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// Panel colours: daily cards use the cool base, the overall card a warmer purple so the two read apart.
export const THEMES = {
  daily: { panel: '#1F1A47', border: '#3A365D' },
  overall: { panel: '#2A1F4F', border: '#46386B' },
};

function panel(ctx, x, y, w, h, theme) {
  roundRect(ctx, x, y, w, h, 12);
  ctx.fillStyle = theme.panel;
  ctx.fill();
  roundRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, 11.5);
  ctx.strokeStyle = theme.border;
  ctx.lineWidth = 1;
  ctx.stroke();
}

/** Draw text with extra letter spacing, left-aligned. */
function spaced(ctx, text, x, y, spacing) {
  for (const ch of text) {
    ctx.fillText(ch, x, y);
    x += ctx.measureText(ch).width + spacing;
  }
}

/** Tabular figures: every digit gets the same advance (node-canvas can't switch on the font's tnum). */
function tabular(ctx, text, x, y) {
  const cell = Math.max(...'0123456789'.split('').map((d) => ctx.measureText(d).width));
  const align = ctx.textAlign;
  ctx.textAlign = 'left';
  for (const ch of text) {
    if (/\d/.test(ch)) {
      const w = ctx.measureText(ch).width;
      ctx.fillText(ch, x + (cell - w) / 2, y);
      x += cell;
    } else {
      ctx.fillText(ch, x, y);
      x += ctx.measureText(ch).width;
    }
  }
  ctx.textAlign = align;
  return x;
}

/** "▲1 today" etc. Triangles are drawn as paths so no fallback font is ever needed. */
function delta(ctx, d, x, y) {
  ctx.font = font(FONT.ui, 15);
  const color = { up: C.up, down: C.down, plus: C.up, minus: C.down, same: C.text40 }[d.kind];
  ctx.fillStyle = color;
  if (d.kind === 'up' || d.kind === 'down') {
    const s = 10; // triangle size, about the cap height
    const top = y - 11;
    ctx.beginPath();
    if (d.kind === 'up') { ctx.moveTo(x, top + s); ctx.lineTo(x + s, top + s); ctx.lineTo(x + s / 2, top); }
    else { ctx.moveTo(x, top); ctx.lineTo(x + s, top); ctx.lineTo(x + s / 2, top + s); }
    ctx.closePath();
    ctx.fill();
    x += s + 3;
  }
  ctx.fillText(d.text, x, y);
}

/**
 * card: {
 *   variant: 'daily' | 'overall' (panel colours), progress: 0..1 for the overall card's bar, or null,
 *   title, subtitle (header right), updated, total,
 *   tiles: [{ label, value, color, delta: { kind: 'up'|'down'|'plus'|'minus'|'same', text } }] x3,
 *   chart: { snapshots, range, band } (see renderChart)
 * }
 */
export function renderCard(card) {
  const canvas = createCanvas(CARD_W * SCALE, CARD_H * SCALE);
  const ctx = canvas.getContext('2d');
  ctx.scale(SCALE, SCALE);
  ctx.textBaseline = 'alphabetic';

  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, CARD_W, CARD_H);

  // 1. Header
  const headerBase = P + 34;
  ctx.font = font(FONT.display, 40);
  ctx.fillStyle = C.text;
  ctx.textAlign = 'left';
  ctx.fillText(card.title, P, headerBase);
  ctx.font = font(FONT.displaySemi, 26);
  ctx.fillStyle = C.text65;
  ctx.textAlign = 'right';
  ctx.fillText(card.subtitle, CARD_W - P, headerBase);
  const theme = THEMES[card.variant ?? 'daily'];

  // Overall card: thin voting-progress bar under the header.
  if (card.progress != null) {
    const y = headerBase + 13;
    const w = CARD_W - 2 * P;
    roundRect(ctx, P, y, w, 4, 2);
    ctx.fillStyle = theme.border;
    ctx.fill();
    const fw = Math.max(4, w * Math.min(1, Math.max(0, card.progress)));
    roundRect(ctx, P, y, fw, 4, 2);
    ctx.fillStyle = C.text65;
    ctx.fill();
  }
  ctx.textAlign = 'left';

  // 2. Stat tiles
  const tileTop = P + 64;
  const tileH = 120;
  const tileW = (CARD_W - 2 * P - 2 * GAP) / 3;
  card.tiles.forEach((t, i) => {
    const x = P + i * (tileW + GAP);
    panel(ctx, x, tileTop, tileW, tileH, theme);
    const ix = x + 20;
    ctx.font = font(FONT.ui, 12);
    ctx.fillStyle = C.text65;
    spaced(ctx, t.label.toUpperCase(), ix, tileTop + 28, 1.5);
    ctx.font = font(FONT.display, 56);
    ctx.fillStyle = t.color;
    tabular(ctx, t.value, ix - 2, tileTop + 82);
    delta(ctx, t.delta, ix, tileTop + 104);
  });

  // 4. Footer (laid out before the chart, which takes whatever height is left)
  const footerBase = CARD_H - P + 2;
  ctx.font = font(FONT.ui, 13);
  ctx.fillStyle = C.text40;
  ctx.fillText(`Updated ${card.updated}`, P, footerBase);
  ctx.textAlign = 'right';
  ctx.fillText(`${card.total} entries`, CARD_W - P, footerBase);
  ctx.textAlign = 'left';

  // 3. Chart panel
  const chartTop = tileTop + tileH + GAP;
  const chartBottom = footerBase - 13 - 12;
  const cw = CARD_W - 2 * P;
  const ch = chartBottom - chartTop;
  panel(ctx, P, chartTop, cw, ch, theme);
  const inset = { l: 14, r: 14, t: 14, b: 10 };
  const iw = cw - inset.l - inset.r;
  const ih = ch - inset.t - inset.b;
  const chart = renderChart(card.chart, iw, ih, SCALE);
  ctx.drawImage(chart, P + inset.l, chartTop + inset.t, iw, ih);

  return canvas.toBuffer('image/png');
}

export const STRIP_W = 1000;
export const STRIP_H = 180;

/**
 * The daily card as a compact strip: title block, three small stat tiles and a sparkline, one row.
 * strip: {
 *   title, subtitle, updated,
 *   tiles: [{ label, value, color, delta }] x3 (as in renderCard),
 *   spark: { snapshots, range } (see renderChart; drawn in mini mode)
 * }
 */
export function renderStrip(strip) {
  const canvas = createCanvas(STRIP_W * SCALE, STRIP_H * SCALE);
  const ctx = canvas.getContext('2d');
  ctx.scale(SCALE, SCALE);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, STRIP_W, STRIP_H);

  const pad = 20;
  const gap = 12;
  const top = pad;
  const h = STRIP_H - 2 * pad;
  const theme = THEMES.daily;

  // Title block (no panel): what this is, which day, when updated.
  ctx.font = font(FONT.display, 34);
  ctx.fillStyle = C.text;
  ctx.fillText(strip.title, pad, top + 34);
  ctx.font = font(FONT.displaySemi, 22);
  ctx.fillStyle = C.text65;
  ctx.fillText(strip.subtitle, pad, top + 64);
  ctx.font = font(FONT.ui, 13);
  ctx.fillStyle = C.text40;
  ctx.fillText(`Updated ${strip.updated}`, pad, top + h - 4);

  // Three stat tiles.
  const titleW = 190;
  const tileW = 150;
  let x = pad + titleW + gap;
  for (const t of strip.tiles) {
    panel(ctx, x, top, tileW, h, theme);
    const ix = x + 16;
    ctx.font = font(FONT.ui, 11);
    ctx.fillStyle = C.text65;
    spaced(ctx, t.label.toUpperCase(), ix, top + 26, 1.3);
    ctx.font = font(FONT.display, 44);
    ctx.fillStyle = t.color;
    tabular(ctx, t.value, ix - 2, top + 80);
    delta(ctx, t.delta, ix, top + h - 18);
    x += tileW + gap;
  }

  // Sparkline panel takes the rest of the row.
  const sw = STRIP_W - pad - x;
  panel(ctx, x, top, sw, h, theme);
  const inset = 12;
  const spark = renderChart({ ...strip.spark, mini: true }, sw - 2 * inset, h - 2 * inset, SCALE);
  ctx.drawImage(spark, x + inset, top + inset, sw - 2 * inset, h - 2 * inset);

  return canvas.toBuffer('image/png');
}
