// Rank-history chart for the card's chart panel. Draws with chart.js straight onto a node-canvas canvas.
import { createRequire } from 'node:module';
import { Chart } from 'chart.js/auto';
import { FONT } from './fonts.js';
import { hkNextMidnight, hkShortDate, hkTime } from './time.js';

const require = createRequire(import.meta.url);
const { createCanvas } = require('canvas');

export const PALETTE = {
  text: '#F4F1FF',
  text65: 'rgba(244,241,255,0.65)',
  text40: 'rgba(244,241,255,0.40)',
  band: 'rgba(244,241,255,0.05)',
  grid: 'rgba(255,255,255,0.10)',
  rated: '#F5C74A',
  karma: '#C3A6FF',
};

Chart.defaults.font.family = `"${FONT.ui}"`;
Chart.defaults.font.weight = 'normal'; // the weight lives in the static font file itself
Chart.defaults.color = PALETTE.text65;

const HOUR = 3600e3;
const CLUMP = 10 * 60e3;

/** Collapse runs of snapshots less than 10 minutes apart into one point (the latest of the run). */
export function collapse(points) {
  const out = [];
  let anchor = -Infinity;
  for (const p of points) {
    if (p.t - anchor < CLUMP) out[out.length - 1] = p;
    else { out.push(p); anchor = p.t; }
  }
  return out;
}

/** X ticks in Helsinki time: clock times for spans up to a day, midnights (dates) for longer ones. */
function xTicks(min, max) {
  const span = max - min;
  if (span > 26 * HOUR) { // a calendar day is 23-25 h around DST switches
    const days = [];
    for (let t = hkNextMidnight(min - 1); t <= max; t = hkNextMidnight(t)) days.push(t);
    const step = Math.ceil(days.length / 8);
    return { values: days.filter((_, i) => i % step === 0), label: (v) => hkShortDate(new Date(v)) };
  }
  const MIN = 60e3;
  const stepM = [5, 10, 15, 30, 60, 120, 180, 240, 360, 720].find((m) => span / (m * MIN) <= 7) ?? 720;
  const values = [];
  // Helsinki is a whole-hour offset from UTC, so UTC 5-minute marks are local ones too.
  for (let t = Math.ceil(min / (5 * MIN)) * 5 * MIN; t <= max; t += 5 * MIN) {
    const [h, m] = hkTime(new Date(t)).split(':').map(Number);
    if ((h * 60 + m) % stepM === 0) values.push(t);
  }
  if (!values.length) values.push(max); // single point / tiny range: label the point itself
  // A day-long axis ends on the next midnight: call it 24:00, not 00:00.
  const label = (v) => (v === max && v !== min && hkTime(new Date(v)) === '00:00' ? '24:00' : hkTime(new Date(v)));
  return { values, label };
}

/** Integer rank ticks on a "nice" step, always including the top of the range. */
function yTicks(min, max) {
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500].find((s) => (max - min) / s <= 6) ?? 1000;
  const values = [];
  for (let v = Math.ceil(min / step) * step; v <= max; v += step) if (v >= 1) values.push(v);
  // Label #1 when it's the top of the range, unless the first nice tick is right next to it.
  if (min === 1 && values[0] !== 1 && (values[0] ?? Infinity) - 1 >= step / 2) values.unshift(1);
  return values;
}

const todayBand = {
  id: 'todayBand',
  beforeDatasetsDraw(chart, _a, { band }) {
    if (!band) return;
    const { ctx, chartArea: a, scales: { x } } = chart;
    const left = Math.max(a.left, x.getPixelForValue(band[0]));
    const right = Math.min(a.right, x.getPixelForValue(band[1]));
    if (left >= right) return;
    ctx.save();
    ctx.fillStyle = PALETTE.band;
    ctx.fillRect(left, a.top, right - left, a.bottom - a.top);
    ctx.restore();
  },
};

const endLabels = {
  id: 'endLabels',
  afterDatasetsDraw(chart) {
    const { ctx } = chart;
    const labels = chart.data.datasets.map((ds, i) => {
      const el = chart.getDatasetMeta(i).data.at(-1);
      return { x: el.x, y: el.y, text: `#${ds.data.at(-1).y}`, color: ds.borderColor };
    });
    // Keep the two labels from overlapping when the ranks are close.
    const GAP = 20;
    if (labels.length === 2 && Math.abs(labels[0].y - labels[1].y) < GAP) {
      const [hi, lo] = labels[0].y <= labels[1].y ? labels : [labels[1], labels[0]];
      const mid = (hi.y + lo.y) / 2;
      hi.ly = mid - GAP / 2;
      lo.ly = mid + GAP / 2;
    }
    ctx.save();
    ctx.font = `18px "${FONT.display}"`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    for (const l of labels) {
      ctx.fillStyle = l.color;
      ctx.fillText(l.text, l.x + 10, l.ly ?? l.y);
    }
    ctx.restore();
  },
};

/**
 * Render the chart at `scale`x into a canvas of width*scale x height*scale.
 * spec: {
 *   snapshots: [{ ts, rated_rank, karma_rank }], oldest first (at least one inside the range)
 *   range: [min, max] ms for a fixed x axis, or null to fit the data
 *   band:  [from, to] ms to shade (today), or null
 *   resolution: ms; keep only the latest point per bucket of this size (smooths long ranges), or null
 *   area: true to shade flat, translucent area under each line (toward worse ranks)
 *   mini: true for a sparkline: no axes, gridlines or labels; thinner lines
 * }
 */
export function renderChart({ snapshots, range = null, band = null, resolution = null, area = false, mini = false }, width, height, scale = 2) {
  let pts = collapse(snapshots.map((s) => ({ t: Date.parse(s.ts), rated: s.rated_rank, karma: s.karma_rank })));
  let min, max;
  if (range) {
    [min, max] = range;
    pts = pts.filter((p) => p.t >= min && p.t <= max);
  } else {
    min = pts[0].t;
    max = pts.at(-1).t;
    if (max === min) { min -= HOUR; max += HOUR; } // one point: put it in the middle
  }
  if (resolution) {
    const buckets = new Map();
    for (const p of pts) buckets.set(Math.floor((p.t - min) / resolution), p); // last one wins
    pts = [...buckets.values()];
  }
  const ranks = pts.flatMap((p) => [p.rated, p.karma]);
  const yMin = Math.max(1, Math.min(...ranks) - 2);
  const yMax = Math.max(...ranks) + 2;
  const xt = xTicks(min, max);
  const yt = yTicks(yMin, yMax);
  const last = pts.length - 1;

  const line = (key, color) => ({
    data: pts.map((p) => ({ x: p.t, y: p[key] })),
    borderColor: color,
    backgroundColor: area ? `${color}14` : color, // area fill: #RRGGBB + alpha 0x14 (~8%)
    pointBackgroundColor: color, // end dots stay solid
    borderWidth: mini ? 2.5 : 3,
    tension: 0.3,
    fill: area ? 'start' : false, // toward the bottom of the reversed y axis (the worst rank shown)
    pointRadius: pts.map((_, i) => (i === last ? (mini ? 3.5 : 5) : 0)),
    pointBorderWidth: 0,
    clip: { left: 0, right: 8, top: 8, bottom: 8 }, // let edge dots show whole; never draw left of the axis
  });

  const tickFont = { size: 13 };
  const canvas = createCanvas(width, height);
  const chart = new Chart(canvas.getContext('2d'), {
    type: 'line',
    data: { datasets: [line('rated', PALETTE.rated), line('karma', PALETTE.karma)] },
    options: {
      animation: false,
      responsive: false,
      devicePixelRatio: scale,
      events: [],
      layout: { padding: mini ? 6 : { top: 10, right: 52, bottom: 0, left: 4 } }, // right: room for "#N" labels
      plugins: {
        legend: { display: false },
        tooltip: { enabled: false },
        todayBand: { band },
        filler: { drawTime: 'beforeDatasetsDraw' }, // all fills under all lines
      },
      scales: {
        x: {
          display: !mini,
          type: 'linear', min, max, offset: false,
          grid: { display: false },
          border: { display: false },
          afterBuildTicks: (s) => { s.ticks = xt.values.map((value) => ({ value })); },
          ticks: { autoSkip: false, maxRotation: 0, font: tickFont, color: PALETTE.text65, padding: 8, callback: xt.label },
        },
        y: {
          display: !mini,
          reverse: true, min: yMin, max: yMax,
          grid: { color: PALETTE.grid, lineWidth: 1, drawTicks: false },
          border: { display: false },
          afterBuildTicks: (s) => { s.ticks = yt.map((value) => ({ value })); },
          ticks: { font: tickFont, color: PALETTE.text65, padding: 10, callback: (v) => `#${v}` },
        },
      },
    },
    plugins: mini ? [todayBand] : [todayBand, endLabels],
  });
  // Drawing happened synchronously (animation off). Don't call chart.destroy(): it clears the canvas.
  void chart;
  return canvas;
}
