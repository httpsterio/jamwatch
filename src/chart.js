import fs from 'node:fs';
import { createRequire } from 'node:module';
import { ChartJSNodeCanvas } from 'chartjs-node-canvas';
import { hkMidnight, hkNextMidnight, hkShortDate, hkTime } from './time.js';

const require = createRequire(import.meta.url);
const { registerFont } = require('canvas');

const WIDTH = 800;
const HEIGHT = 400;
const FONT_FAMILY = 'DejaVu Sans';
const FONT_DIR = '/usr/share/fonts/truetype/dejavu';

// Register the font file explicitly so labels never depend on fontconfig guessing.
for (const [file, weight] of [['DejaVuSans.ttf', 'normal'], ['DejaVuSans-Bold.ttf', 'bold']]) {
  const path = `${FONT_DIR}/${file}`;
  if (fs.existsSync(path)) registerFont(path, { family: FONT_FAMILY, weight });
}

const COLORS = {
  bg: '#1e1f22',
  grid: 'rgba(255,255,255,0.08)',
  text: '#c9ccd1',
  rated: '#5ab0ff',
  karma: '#f5a524',
  today: 'rgba(255,255,255,0.07)',
  todayLabel: 'rgba(255,255,255,0.45)',
};

const HOUR = 3600e3;

/** Tick positions: Helsinki midnights for multi-day spans, whole hours otherwise. */
function buildTicks(min, max) {
  const span = max - min;
  if (span > 36 * HOUR) {
    const days = [];
    for (let t = hkNextMidnight(min - 1); t <= max; t = hkNextMidnight(t)) days.push(t);
    const step = Math.ceil(days.length / 10);
    return days.filter((_, i) => i % step === 0).map((value) => ({ value, day: true }));
  }
  const stepH = [1, 2, 3, 6, 12].find((h) => span / (h * HOUR) <= 10) ?? 12;
  const ticks = [];
  // Helsinki is a whole-hour offset from UTC, so UTC hour boundaries are local ones too.
  for (let t = Math.ceil(min / HOUR) * HOUR; t <= max; t += HOUR) {
    const localHour = Number(hkTime(new Date(t)).slice(0, 2));
    if (localHour % stepH === 0) ticks.push({ value: t, day: localHour === 0 });
  }
  return ticks;
}

const backgroundPlugin = {
  id: 'background',
  beforeDraw(chart) {
    const { ctx, width, height } = chart;
    ctx.save();
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  },
};

const todayPlugin = {
  id: 'todayBand',
  beforeDatasetsDraw(chart, _args, opts) {
    const { ctx, chartArea: a, scales: { x } } = chart;
    const left = Math.max(a.left, x.getPixelForValue(opts.from));
    if (left >= a.right) return;
    ctx.save();
    ctx.fillStyle = COLORS.today;
    ctx.fillRect(left, a.top, a.right - left, a.bottom - a.top);
    ctx.strokeStyle = COLORS.todayLabel;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(left, a.top);
    ctx.lineTo(left, a.bottom);
    ctx.stroke();
    ctx.fillStyle = COLORS.todayLabel;
    ctx.font = `bold 11px "${FONT_FAMILY}"`;
    ctx.textBaseline = 'top';
    ctx.textAlign = a.right - left > 50 ? 'left' : 'right';
    ctx.fillText('TODAY', ctx.textAlign === 'left' ? left + 6 : left - 6, a.top + 6);
    ctx.restore();
  },
};

const canvas = new ChartJSNodeCanvas({
  width: WIDTH,
  height: HEIGHT,
  chartCallback: (ChartJS) => {
    ChartJS.defaults.font.family = FONT_FAMILY;
    ChartJS.defaults.color = COLORS.text;
  },
});

/** Render the rank history chart; returns a PNG Buffer. */
export async function renderChart(snapshots, now = new Date()) {
  const pts = snapshots.map((s) => ({ t: Date.parse(s.ts), rated: s.rated_rank, karma: s.karma_rank }));
  let min = pts[0].t;
  let max = Math.max(now.getTime(), pts.at(-1).t);
  if (max - min < 2 * HOUR) min = max - 2 * HOUR; // keep a single point from collapsing the axis
  const ticks = buildTicks(min, max);
  max += (max - min) * 0.02; // breathing room so the latest point isn't cut off at the edge
  const todayStart = hkMidnight(now);
  const dense = pts.length > 48;

  const line = (label, key, color) => ({
    label,
    data: pts.map((p) => ({ x: p.t, y: p[key] })),
    borderColor: color,
    backgroundColor: color,
    borderWidth: 2,
    pointRadius: dense ? 0 : 2.5,
    pointHoverRadius: 0,
    tension: 0,
    clip: false, // let #1 points sit on the top edge without being halved
  });

  return canvas.renderToBuffer({
    type: 'line',
    data: {
      datasets: [
        line('Most rated', 'rated', COLORS.rated),
        line('Karma', 'karma', COLORS.karma),
      ],
    },
    options: {
      animation: false,
      responsive: false,
      layout: { padding: { top: 8, right: 16, bottom: 4, left: 8 } },
      plugins: {
        legend: {
          position: 'top',
          align: 'end',
          labels: { boxWidth: 14, boxHeight: 3, padding: 14, font: { size: 13 } },
        },
        todayBand: { from: todayStart },
      },
      scales: {
        x: {
          type: 'linear',
          min,
          max,
          grid: { color: COLORS.grid },
          afterBuildTicks: (scale) => {
            scale.ticks = ticks.map(({ value }) => ({ value }));
          },
          ticks: {
            maxRotation: 0,
            autoSkip: false,
            font: { size: 11 },
            callback: (v) => {
              const d = new Date(v);
              const tk = ticks.find((t) => t.value === v);
              return tk?.day ? hkShortDate(d) : hkTime(d);
            },
          },
        },
        y: {
          reverse: true,
          min: 1,
          suggestedMax: 5,
          grid: { color: COLORS.grid },
          title: { display: true, text: 'Rank', font: { size: 12 } },
          ticks: { precision: 0, font: { size: 11 }, callback: (v) => `#${v}` },
        },
      },
    },
    plugins: [backgroundPlugin, todayPlugin],
  });
}
