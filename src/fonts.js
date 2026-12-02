// Registers the static Baloo 2 / Figtree instances with node-canvas.
// Import this module before anything creates a canvas: registerFont only affects canvases made afterwards.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { registerFont, createCanvas } = require('canvas');

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../assets/fonts');

// Family names match the name tables written by scripts/build-fonts.py.
export const FONT = {
  display: 'JW Baloo2 Bold',
  displaySemi: 'JW Baloo2 SemiBold',
  ui: 'JW Figtree Medium',
};
const FILES = {
  'Baloo2-Bold.ttf': FONT.display,
  'Baloo2-SemiBold.ttf': FONT.displaySemi,
  'Figtree-Medium.ttf': FONT.ui,
};

const missing = [];
for (const [file, family] of Object.entries(FILES)) {
  const p = path.join(DIR, file);
  if (fs.existsSync(p)) registerFont(p, { family });
  else missing.push(file);
}

/** CSS font string for a canvas context, e.g. font(FONT.display, 40). */
export const font = (family, size) => `${size}px "${family}"`;

/**
 * Proves each family really renders with its own file, not a fallback (DejaVu etc.):
 * a font that failed to load measures exactly like a family that doesn't exist.
 * Returns a list of problems; empty means all good.
 */
export function checkFonts() {
  const problems = missing.map((f) => `missing ${path.join(DIR, f)} (run scripts/fetch-fonts.sh)`);
  const ctx = createCanvas(10, 10).getContext('2d');
  const sample = 'Redshift Transit #0123456789';
  const width = (family) => { ctx.font = font(family, 40); return ctx.measureText(sample).width; };
  const fallback = width('No Such Font Family');
  const dejavu = width('DejaVu Sans');
  const seen = new Map();
  for (const family of Object.values(FONT)) {
    const w = width(family);
    if (Math.abs(w - fallback) < 0.01 || Math.abs(w - dejavu) < 0.01) problems.push(`${family} renders as a fallback font`);
    if (seen.has(w)) problems.push(`${family} renders identically to ${seen.get(w)}`);
    seen.set(w, family);
  }
  return problems;
}
