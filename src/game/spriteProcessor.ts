import { ASSET_URLS, FIGHTERS_ROSTER, getFighterConfig } from './roster';
import {
  FighterId,
  FighterSprites,
  GameAssets,
  Mission16Assets,
  SpriteCell,
  TARGET_IDLE_HEIGHT,
} from './types';

function yieldFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => resolve());
  });
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Falha ao carregar imagem: ${url}`));
    img.src = url;
  });
}

async function tryLoadImage(url?: string): Promise<HTMLImageElement | null> {
  if (!url) return null;
  try {
    return await loadImage(url);
  } catch {
    return null;
  }
}

/**
 * Checks whether an already-drawn image natively has transparent corners (PNG alpha < 250).
 * When true, chroma-keying and green-spill suppression MUST be skipped to preserve exact 32-color RGB values.
 */
function detectNativeTransparency(
  data: Uint8ClampedArray,
  w: number,
  h: number
): boolean {
  if (w < 2 || h < 2) return false;
  const corners: Array<[number, number]> = [
    [0, 0],
    [w - 1, 0],
    [0, h - 1],
    [w - 1, h - 1],
  ];
  let transparentCorners = 0;
  for (const [cx, cy] of corners) {
    const alpha = data[(cy * w + cx) * 4 + 3];
    if (alpha < 250) {
      transparentCorners += 1;
    }
  }
  return transparentCorners >= 2;
}

interface PreparedCanvas {
  canvas: HTMLCanvasElement;
  isNativeTransparent: boolean;
}

/**
 * Hybrid image preparation:
 * - Native transparent PNG (corner alpha < 250): preserves 100% exact RGB & alpha values (zero chroma-key, zero green-spill).
 * - Opaque JPG/image with #00FF00 background: applies smart chroma-key removal + green-spill suppression.
 */
function prepareSourceCanvas(
  img: HTMLImageElement,
  forceSkipChromaKey = false
): PreparedCanvas {
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return { canvas, isNativeTransparent: forceSkipChromaKey };
  }

  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, 0, 0);

  // Explicit native-transparent bypass: skips 100% chroma-key AND green-spill suppression
  // (crucial for green-shirt / green-apron assets like paulo_sheet_p2.png and paulo_portrait_p2.png).
  if (forceSkipChromaKey) {
    return { canvas, isNativeTransparent: true };
  }

  const w = canvas.width;
  const h = canvas.height;
  const imageData = ctx.getImageData(0, 0, w, h);
  const data = imageData.data;

  // Hybrid Detection: native transparent PNGs skip chroma-key & green spill completely!
  if (detectNativeTransparency(data, w, h)) {
    return { canvas, isNativeTransparent: true };
  }

  const total = w * h;
  const isBg = new Uint8Array(total);

  for (let i = 0; i < total; i++) {
    const idx = i * 4;
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];

    const maxRB = Math.max(r, b);
    const isNeonGreen =
      (g > 115 && g > r * 1.25 && g > b * 1.25) ||
      (g > 92 && g - maxRB > 48 && g > r * 1.2 && g > b * 1.2);

    if (isNeonGreen) {
      data[idx + 3] = 0;
      isBg[i] = 1;
    } else if (g > maxRB) {
      // Green spill suppression: clamp green channel down to max(r, b)
      const spill = g - maxRB;
      data[idx + 1] = maxRB;
      if (spill > 26 && g > 105) {
        const factor = Math.max(0, 1 - (spill - 26) / 38);
        data[idx + 3] = Math.round(data[idx + 3] * factor);
      }
    }
  }

  // Soft edge pass: suppress any 1px residual green fringe touching transparent background
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (isBg[i]) continue;
      const touchesBg =
        isBg[i - 1] || isBg[i + 1] || isBg[i - w] || isBg[i + w];
      if (!touchesBg) continue;

      const idx = i * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      if (data[idx + 3] < 200 && g >= r && g >= b) {
        data[idx + 3] = Math.round(data[idx + 3] * 0.6);
      }
    }
  }

  ctx.putImageData(imageData, 0, 0);
  return { canvas, isNativeTransparent: false };
}

/**
 * Slices a prepared canvas into exact grid cells (cols x rows) and trims each cell
 * tightly to its non-transparent pixel bounding box (bottom anchored at feet/tires).
 */
function sliceAndTrimGrid(
  prepared: PreparedCanvas,
  cols: number,
  rows: number,
  opaqueInsetMarginPx = 2
): SpriteCell[] {
  const { canvas: sourceCanvas, isNativeTransparent } = prepared;
  const srcCtx = sourceCanvas.getContext('2d', { willReadFrequently: true });
  if (!srcCtx) return [];

  const insetMarginPx = isNativeTransparent ? 0 : opaqueInsetMarginPx;
  const cellW = sourceCanvas.width / cols;
  const cellH = sourceCanvas.height / rows;
  const cells: SpriteCell[] = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const sx = Math.floor(c * cellW) + insetMarginPx;
      const sy = Math.floor(r * cellH) + insetMarginPx;
      const sw = Math.max(1, Math.floor((c + 1) * cellW) - sx - insetMarginPx);
      const sh = Math.max(1, Math.floor((r + 1) * cellH) - sy - insetMarginPx);

      const imgData = srcCtx.getImageData(sx, sy, sw, sh);
      const d = imgData.data;

      let minX = sw;
      let minY = sh;
      let maxX = -1;
      let maxY = -1;

      if (isNativeTransparent) {
        // Native 1x pixel-art PNG: zero JPEG noise — preserve every crisp non-transparent pixel!
        for (let y = 0; y < sh; y++) {
          for (let x = 0; x < sw; x++) {
            const a = d[(y * sw + x) * 4 + 3];
            if (a <= 16) continue;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      } else {
        const alphaThreshold = 80;
        const rowSolidCounts = new Int32Array(sh);

        // Require alpha > 80 and >= 2 opaque neighbors to eliminate stray JPEG chroma specks
        for (let y = 0; y < sh; y++) {
          for (let x = 0; x < sw; x++) {
            const a = d[(y * sw + x) * 4 + 3];
            if (a <= alphaThreshold) continue;

            let neighbors = 0;
            if (x > 0 && d[(y * sw + (x - 1)) * 4 + 3] > alphaThreshold) neighbors++;
            if (x < sw - 1 && d[(y * sw + (x + 1)) * 4 + 3] > alphaThreshold) neighbors++;
            if (y > 0 && d[((y - 1) * sw + x) * 4 + 3] > alphaThreshold) neighbors++;
            if (y < sh - 1 && d[((y + 1) * sw + x) * 4 + 3] > alphaThreshold) neighbors++;
            if (neighbors < 2) continue;

            rowSolidCounts[y]++;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }

        // Trim any wispy 1-2px residue rows at the bottom so maxY sits strictly on shoe soles / Kwid tires
        while (maxY > minY && rowSolidCounts[maxY] < 3) {
          maxY--;
        }
      }

      if (maxX < minX || maxY < minY) {
        const empty = document.createElement('canvas');
        empty.width = 1;
        empty.height = 1;
        cells.push({ canvas: empty, width: 1, height: 1 });
        continue;
      }

      const cropW = maxX - minX + 1;
      const cropH = maxY - minY + 1;
      const out = document.createElement('canvas');
      out.width = cropW;
      out.height = cropH;
      const outCtx = out.getContext('2d');
      if (outCtx) {
        outCtx.imageSmoothingEnabled = false;
        outCtx.drawImage(
          sourceCanvas,
          sx + minX,
          sy + minY,
          cropW,
          cropH,
          0,
          0,
          cropW,
          cropH
        );
      }

      cells.push({ canvas: out, width: cropW, height: cropH });
    }
  }

  return cells;
}

/**
 * Column-Gap Slicer (anti-clipping for wide dynamic beat 'em up poses like Dasher squeegee & K.O.):
 * - Splits the sheet into `numRows` equal horizontal bands (`rowHeight = height / numRows`).
 * - Counts opaque pixels (`alpha > 15`) per vertical column `x = 0..width-1` (`colCounts[x]`).
 * - Extracts contiguous spans where `colCounts[x] > 0`, treating even a 1px empty column as a split.
 * - If `spans.length > expectedCols`: iteratively merges ONLY the adjacent pair with the smallest
 *   horizontal empty gap until `spans.length === expectedCols`.
 * - If `spans.length < expectedCols`: NEVER falls back to a uniform `w / expectedCols` grid;
 *   iteratively splits ONLY the widest span at its interior column (`25%..75%`) with the minimum
 *   `colCounts[x]` valley until `spans.length === expectedCols`.
 * - Tightly trims each span vertically (`minY..maxY`) and horizontally (`minX..maxX`) for exact
 *   bottom-center foot anchoring.
 */
export function sliceByColumnGaps(
  prepared: PreparedCanvas,
  numRows: number,
  expectedCols: number
): SpriteCell[][] {
  const { canvas: sourceCanvas } = prepared;
  const srcCtx = sourceCanvas.getContext('2d', { willReadFrequently: true });
  if (!srcCtx) return [];

  const w = sourceCanvas.width;
  const h = sourceCanvas.height;
  const rowH = h / numRows;
  const rowsOut: SpriteCell[][] = [];

  for (let r = 0; r < numRows; r++) {
    const sy = Math.floor(r * rowH);
    const sh = Math.max(1, Math.floor((r + 1) * rowH) - sy);
    const imgData = srcCtx.getImageData(0, sy, w, sh);
    const d = imgData.data;

    // 1) Count opaque pixels (alpha > 15) in each vertical column x
    const colCounts = new Int32Array(w);
    for (let x = 0; x < w; x++) {
      let count = 0;
      for (let y = 0; y < sh; y++) {
        if (d[(y * w + x) * 4 + 3] > 15) {
          count++;
        }
      }
      colCounts[x] = count;
    }

    // Extract contiguous horizontal spans where colCounts[x] > 0 (even a 1px empty gap splits!)
    const spans: Array<{ x0: number; x1: number }> = [];
    let inSpan = false;
    let spanStart = 0;
    for (let x = 0; x < w; x++) {
      if (colCounts[x] > 0) {
        if (!inSpan) {
          inSpan = true;
          spanStart = x;
        }
      } else if (inSpan) {
        spans.push({ x0: spanStart, x1: x - 1 });
        inSpan = false;
      }
    }
    if (inSpan) {
      spans.push({ x0: spanStart, x1: w - 1 });
    }

    // 2) If spans.length > expectedCols: iteratively merge ONLY the adjacent pair with the smallest empty gap
    while (spans.length > expectedCols && spans.length > 1) {
      let bestIdx = 0;
      let bestGap = Infinity;
      for (let i = 0; i < spans.length - 1; i++) {
        const gap = spans[i + 1].x0 - spans[i].x1 - 1;
        if (gap < bestGap) {
          bestGap = gap;
          bestIdx = i;
        }
      }
      spans[bestIdx] = {
        x0: spans[bestIdx].x0,
        x1: spans[bestIdx + 1].x1,
      };
      spans.splice(bestIdx + 1, 1);
    }

    // 3) If spans.length < expectedCols: NEVER discard the row into a fixed w/expectedCols grid!
    // Iteratively split ONLY the widest span at its interior column (25%..75%) with the lowest colCounts[x]
    if (spans.length > 0) {
      while (spans.length < expectedCols) {
        let widestIdx = 0;
        let widestW = -1;
        for (let i = 0; i < spans.length; i++) {
          const sw = spans[i].x1 - spans[i].x0 + 1;
          if (sw > widestW) {
            widestW = sw;
            widestIdx = i;
          }
        }
        if (widestW < 2) break;

        const sp = spans[widestIdx];
        const minSplitX = Math.min(
          sp.x1 - 1,
          sp.x0 + Math.max(1, Math.floor(widestW * 0.25))
        );
        const maxSplitX = Math.max(
          minSplitX,
          Math.min(sp.x1 - 1, sp.x0 + Math.floor(widestW * 0.75))
        );
        const midX = (sp.x0 + sp.x1) * 0.5;

        let bestX = minSplitX;
        let bestCount = Infinity;
        let bestDistToMid = Infinity;
        for (let x = minSplitX; x <= maxSplitX; x++) {
          const c = colCounts[x];
          const dist = Math.abs(x - midX);
          if (c < bestCount || (c === bestCount && dist < bestDistToMid)) {
            bestCount = c;
            bestDistToMid = dist;
            bestX = x;
          }
        }

        const leftSpan = { x0: sp.x0, x1: bestX };
        const rightSpan = { x0: bestX + 1, x1: sp.x1 };
        spans.splice(widestIdx, 1, leftSpan, rightSpan);
      }
    }

    // 4) Tight vertical (minY..maxY) and horizontal (minX..maxX) trim for each expected column (bottom-center anchored)
    const rowCells: SpriteCell[] = [];
    for (let c = 0; c < expectedCols; c++) {
      const sp = spans[c];
      if (!sp || sp.x1 < sp.x0) {
        const empty = document.createElement('canvas');
        empty.width = 1;
        empty.height = 1;
        rowCells.push({ canvas: empty, width: 1, height: 1 });
        continue;
      }

      let minX = sp.x1;
      let maxX = sp.x0;
      let minY = sh;
      let maxY = -1;

      for (let y = 0; y < sh; y++) {
        for (let x = sp.x0; x <= sp.x1; x++) {
          if (d[(y * w + x) * 4 + 3] > 15) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }

      if (maxX < minX || maxY < minY) {
        const empty = document.createElement('canvas');
        empty.width = 1;
        empty.height = 1;
        rowCells.push({ canvas: empty, width: 1, height: 1 });
        continue;
      }

      const cropW = maxX - minX + 1;
      const cropH = maxY - minY + 1;
      const out = document.createElement('canvas');
      out.width = cropW;
      out.height = cropH;
      const outCtx = out.getContext('2d');
      if (outCtx) {
        outCtx.imageSmoothingEnabled = false;
        outCtx.drawImage(
          sourceCanvas,
          minX,
          sy + minY,
          cropW,
          cropH,
          0,
          0,
          cropW,
          cropH
        );
      }
      rowCells.push({ canvas: out, width: cropW, height: cropH });
    }

    rowsOut.push(rowCells);
  }

  return rowsOut;
}

/**
 * Processes a standalone Big Portrait (no grid slicing): uses hybrid transparency/chroma-key
 * detection and trims tightly to the character bounding box.
 */
function processStandalonePortrait(
  img: HTMLImageElement,
  forceSkipChromaKey = false
): SpriteCell {
  const prepared = prepareSourceCanvas(img, forceSkipChromaKey);
  const trimmed = sliceAndTrimGrid(prepared, 1, 1, 0);
  return (
    trimmed[0] ?? {
      canvas: prepared.canvas,
      width: prepared.canvas.width,
      height: prepared.canvas.height,
    }
  );
}

// =========================================================================
// MIRROR MATCH PALETTE SWAP (OPTION C: EXACT CPS-2 MAP + SKIN-SAFE FALLBACK)
// =========================================================================

function parseHexRgb(hex: string): [number, number, number] | null {
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return null;
    return [r, g, b];
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return null;
    return [r, g, b];
  }
  return null;
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) * 0.5;
  const d = max - min;

  if (d === 0) return [0, 0, l];

  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) {
    h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
  } else if (max === gn) {
    h = ((bn - rn) / d + 2) * 60;
  } else {
    h = ((rn - gn) / d + 4) * 60;
  }
  return [h, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hn = ((h % 360) + 360) % 360;
  if (s <= 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
  const m = l - c * 0.5;
  let r1 = 0;
  let g1 = 0;
  let b1 = 0;
  if (hn < 60) {
    r1 = c;
    g1 = x;
  } else if (hn < 120) {
    r1 = x;
    g1 = c;
  } else if (hn < 180) {
    g1 = c;
    b1 = x;
  } else if (hn < 240) {
    g1 = x;
    b1 = c;
  } else if (hn < 300) {
    r1 = x;
    b1 = c;
  } else {
    r1 = c;
    b1 = x;
  }
  return [
    Math.max(0, Math.min(255, Math.round((r1 + m) * 255))),
    Math.max(0, Math.min(255, Math.round((g1 + m) * 255))),
    Math.max(0, Math.min(255, Math.round((b1 + m) * 255))),
  ];
}

/**
 * Lock 1 — Total Skin & Warm Organic Tone Protection (including bright highlights & dark shadows):
 * Protects ANY pixel where r >= g && g >= b && (r - b) > 12 with hue in [0°, 55°],
 * regardless of lightness or saturation (bright cream/peach highlights on forehead,
 * cheeks, hands, AND dark skin shadows, beard, brown hair, leather, wood).
 */
function isSkinTonePixel(
  r: number,
  g: number,
  b: number,
  h: number
): boolean {
  return r >= g && g >= b && r - b > 12 && h >= 0 && h <= 55;
}

/**
 * Generates clean P2 mirror-match alternate palette sprites:
 * 1) Layer 1 (Option C — Exact CPS-2 Palette Swap): when fighter's altPaletteMap has entries,
 *    replaces mapped hex colors (tolerance <= 6) while keeping skin & outlines 100% untouched.
 * 2) Layer 2 (Smart Fallback with 3 strict locks):
 *    - Lock 1: Protects dark outlines (l < 0.16) and ALL skin/warm organic tones (r >= g >= b, r - b > 12, hue 0°..55°).
 *    - Lock 2: Tints strictly achromatic/neutral white & gray clothes (|r-g|<=12, |r-b|<=12, |g-b|<=12)
 *              to a sober, balanced dark wine/burgundy-charcoal (monotonic shading, NEVER neon cyan).
 *    - Lock 3: Shifts saturated colored clothes outside the skin band (58° < hue < 345°, s > 0.18)
 *              to an elegant contrasting tone (e.g. blue -> deep burgundy/wine) preserving original lightness.
 */
const FFA_NEUTRAL_SHIRT_HUES = [212, 142, 282, 178, 326, 248, 96] as const;
const FFA_COLOR_HUE_SHIFTS = [205, 75, 255, 110, 295, 165, 230] as const;

function recolorCellsWithLocks(
  cells: SpriteCell[],
  neutralHue: number,
  neutralSatBase: number,
  neutralMaxLightSpan: number,
  colorShiftDeg: number
): SpriteCell[] {
  return cells.map((cell) => {
    const out = document.createElement('canvas');
    out.width = cell.width;
    out.height = cell.height;
    const ctx = out.getContext('2d', { willReadFrequently: true });
    if (!ctx) return { canvas: out, width: cell.width, height: cell.height };

    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(cell.canvas, 0, 0);

    const imgData = ctx.getImageData(0, 0, out.width, out.height);
    const d = imgData.data;

    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] === 0) continue;
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];

      const [h, s, l] = rgbToHsl(r, g, b);

      // Lock 1A: Protect dark outlines and deep blacks (luminance < 0.16)
      if (l < 0.16 || (r <= 42 && g <= 42 && b <= 42)) continue;

      // Lock 1B: Protect ALL warm skin tones, highlights, shadows, beard & brown hair
      if (isSkinTonePixel(r, g, b, h)) continue;

      // Lock 2: Strictly achromatic/neutral clothing (white/gray shirts like Caio & Paulo)
      if (
        Math.abs(r - g) <= 12 &&
        Math.abs(r - b) <= 12 &&
        Math.abs(g - b) <= 12
      ) {
        const t = Math.max(0, Math.min(1, (l - 0.16) / 0.84));
        const newL = 0.16 + Math.pow(t, 0.85) * neutralMaxLightSpan;
        const newS = neutralSatBase + t * 0.1;
        const [nr, ng, nb] = hslToRgb(neutralHue, newS, newL);
        d[i] = nr;
        d[i + 1] = ng;
        d[i + 2] = nb;
        continue;
      }

      // Lock 3: Saturated colored clothing strictly outside the warm skin band (58° < hue < 345°, s > 0.18)
      if (h > 58 && h < 345 && s > 0.18) {
        let shiftedHue = (h + colorShiftDeg) % 360;
        if (shiftedHue >= 0 && shiftedHue <= 58) {
          shiftedHue = (shiftedHue + 64) % 360;
        }
        const balancedSat = Math.min(0.84, s * 0.98);
        const [nr, ng, nb] = hslToRgb(shiftedHue, balancedSat, l);
        d[i] = nr;
        d[i + 1] = ng;
        d[i + 2] = nb;
      }
    }

    ctx.putImageData(imgData, 0, 0);
    return { canvas: out, width: cell.width, height: cell.height };
  });
}

function recolorViniClothesFallback(
  cells: SpriteCell[],
  shirtHue: number,
  shirtSatScale: number,
  shirtLightScale: number,
  jeansHue: number,
  jeansSat: number,
  jeansLightScale: number
): SpriteCell[] {
  return cells.map((cell) => {
    const out = document.createElement('canvas');
    out.width = cell.width;
    out.height = cell.height;
    const ctx = out.getContext('2d', { willReadFrequently: true });
    if (!ctx) return { canvas: out, width: cell.width, height: cell.height };

    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(cell.canvas, 0, 0);

    const imgData = ctx.getImageData(0, 0, out.width, out.height);
    const d = imgData.data;

    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] === 0) continue;
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];
      const [h, s, l] = rgbToHsl(r, g, b);

      // Protect dark outlines and deep blacks
      if (l < 0.16 || (r <= 42 && g <= 42 && b <= 42)) continue;

      // Vini's terracotta t-shirt band (distinct from lighter peach skin l > 0.56 / b >= 95 & dark brown hair/boots l < 0.28)
      if (
        r > g &&
        g > b &&
        h >= 13 &&
        h <= 26 &&
        s >= 0.37 &&
        l >= 0.28 &&
        l <= 0.56 &&
        b < 95
      ) {
        const newS = Math.max(0.18, Math.min(0.55, s * shirtSatScale));
        const newL = Math.max(0.2, Math.min(0.62, l * shirtLightScale));
        const [nr, ng, nb] = hslToRgb(shirtHue, newS, newL);
        d[i] = nr;
        d[i + 1] = ng;
        d[i + 2] = nb;
        continue;
      }

      // Vini's blue jeans (and lanyard blue) -> sleek graphite / alternate denim
      if (h >= 190 && h <= 238 && s >= 0.14 && l >= 0.17 && l <= 0.64) {
        const newL = Math.max(0.17, Math.min(0.58, l * jeansLightScale));
        const [nr, ng, nb] = hslToRgb(jeansHue, jeansSat, newL);
        d[i] = nr;
        d[i + 1] = ng;
        d[i + 2] = nb;
      }
    }

    ctx.putImageData(imgData, 0, 0);
    return { canvas: out, width: cell.width, height: cell.height };
  });
}

function createAltPaletteCells(
  cells: SpriteCell[],
  altPaletteMap?: Record<string, string>,
  fighterId?: FighterId
): SpriteCell[] {
  const exactPairs: Array<
    [number, number, number, number, number, number]
  > = [];

  if (altPaletteMap) {
    for (const [srcHex, dstHex] of Object.entries(altPaletteMap)) {
      const src = parseHexRgb(srcHex);
      const dst = parseHexRgb(dstHex);
      if (src && dst) {
        exactPairs.push([src[0], src[1], src[2], dst[0], dst[1], dst[2]]);
      }
    }
  }

  if (exactPairs.length > 0) {
    return cells.map((cell) => {
      const out = document.createElement('canvas');
      out.width = cell.width;
      out.height = cell.height;
      const ctx = out.getContext('2d', { willReadFrequently: true });
      if (!ctx) return { canvas: out, width: cell.width, height: cell.height };

      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(cell.canvas, 0, 0);

      const imgData = ctx.getImageData(0, 0, out.width, out.height);
      const d = imgData.data;

      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] === 0) continue;
        const r = d[i];
        const g = d[i + 1];
        const b = d[i + 2];

        for (let p = 0; p < exactPairs.length; p++) {
          const pair = exactPairs[p];
          if (
            Math.abs(r - pair[0]) <= 6 &&
            Math.abs(g - pair[1]) <= 6 &&
            Math.abs(b - pair[2]) <= 6
          ) {
            d[i] = pair[3];
            d[i + 1] = pair[4];
            d[i + 2] = pair[5];
            break;
          }
        }
      }

      ctx.putImageData(imgData, 0, 0);
      return { canvas: out, width: cell.width, height: cell.height };
    });
  }

  if (fighterId === 'vini') {
    // Vini P2 mirror fallback: petrol-blue shirt + sleek graphite jeans, skin/face/arms untouched!
    return recolorViniClothesFallback(cells, 196, 0.88, 0.84, 215, 0.08, 0.76);
  }

  return recolorCellsWithLocks(cells, 346, 0.2, 0.36, 135);
}

/**
 * Generates up to 8 distinct skin-safe clothing palette variants for Free-For-All duplicate fighters.
 * Variant 0 = original colors, Variant 1 = standard P2 alt palette, Variants 2..7 = distinct skin-safe tints.
 */
export function createSkinSafeVariantCells(
  cells: SpriteCell[],
  variantIdx: number,
  altPaletteMap?: Record<string, string>,
  fighterId?: FighterId
): SpriteCell[] {
  if (variantIdx <= 0) return cells;
  if (variantIdx === 1) return createAltPaletteCells(cells, altPaletteMap, fighterId);

  const slot = (variantIdx - 2) % FFA_NEUTRAL_SHIRT_HUES.length;
  const neutralHue = FFA_NEUTRAL_SHIRT_HUES[slot];
  if (fighterId === 'vini') {
    return recolorViniClothesFallback(
      cells,
      neutralHue,
      0.86,
      0.88,
      215,
      0.12,
      0.78
    );
  }
  const colorShift = FFA_COLOR_HUE_SHIFTS[slot];
  return recolorCellsWithLocks(cells, neutralHue, 0.36, 0.42, colorShift);
}

export function createSkinSafeCellDataUrl(
  cell: SpriteCell | undefined,
  variantIdx: number,
  altPaletteMap?: Record<string, string>,
  fighterId?: FighterId
): string {
  if (!cell) return '';
  if (variantIdx <= 0) return cell.canvas.toDataURL('image/png');
  const swapped = createSkinSafeVariantCells(
    [cell],
    variantIdx,
    altPaletteMap,
    fighterId
  )[0];
  return swapped?.canvas.toDataURL('image/png') ?? '';
}

export async function loadAndProcessAssets(
  onProgress?: (pct: number, label: string) => void
): Promise<GameAssets> {
  // Start network downloads in background while processing strictly 1 image per animation frame
  const sheetSpecs: Array<{
    id: FighterId;
    label: string;
    sheetUrl: string;
    sheetP2Url?: string;
    portraitUrl?: string;
    portraitP2Url?: string;
    skipChromaKey?: boolean;
    skipChromaKeyP2?: boolean;
  }> = [
    {
      id: 'will',
      label: 'Will',
      sheetUrl: ASSET_URLS.willSheet,
      sheetP2Url: ASSET_URLS.willSheetP2,
      portraitUrl: ASSET_URLS.willPortrait,
      portraitP2Url: ASSET_URLS.willPortraitP2,
      skipChromaKeyP2: true,
    },
    {
      id: 'gabriel',
      label: 'Gabriel',
      sheetUrl: ASSET_URLS.gabrielSheet,
      sheetP2Url: ASSET_URLS.gabrielSheetP2,
      portraitUrl: ASSET_URLS.gabrielPortrait,
      portraitP2Url: ASSET_URLS.gabrielPortraitP2,
      skipChromaKeyP2: true,
    },
    {
      id: 'caio',
      label: 'Caio',
      sheetUrl: ASSET_URLS.caioSheet,
      sheetP2Url: ASSET_URLS.caioSheetP2,
      portraitUrl: ASSET_URLS.caioPortrait,
      portraitP2Url: ASSET_URLS.caioPortraitP2,
      skipChromaKeyP2: true,
    },
    {
      id: 'paulo',
      label: 'Paulo',
      sheetUrl: ASSET_URLS.pauloSheet,
      sheetP2Url: ASSET_URLS.pauloSheetP2,
      portraitUrl: ASSET_URLS.pauloPortrait,
      portraitP2Url: ASSET_URLS.pauloPortraitP2,
      skipChromaKeyP2: true,
    },
    {
      id: 'edgar',
      label: 'Edgar',
      sheetUrl: ASSET_URLS.edgarSheet,
      portraitUrl: ASSET_URLS.edgarPortrait,
    },
    {
      id: 'vini',
      label: 'Vini',
      sheetUrl: ASSET_URLS.viniSheet,
      portraitUrl: ASSET_URLS.viniPortrait,
    },
    {
      id: 'miguel',
      label: 'Miguel',
      sheetUrl: ASSET_URLS.miguelSheetP1,
      sheetP2Url: ASSET_URLS.miguelSheetP2,
      portraitUrl: ASSET_URLS.miguelPortraitP1,
      portraitP2Url: ASSET_URLS.miguelPortraitP2,
      skipChromaKey: true,
      skipChromaKeyP2: true,
    },
    {
      id: 'angolek',
      label: 'Angolek',
      sheetUrl: ASSET_URLS.angolekSheet,
      sheetP2Url: ASSET_URLS.angolekSheetP2,
      portraitUrl: ASSET_URLS.angolekPortrait,
      portraitP2Url: ASSET_URLS.angolekPortraitP2,
      skipChromaKeyP2: true,
    },
  ];

  // Dynamic total step count (1 image per frame, including native P2 assets + 15 Mission 16C PNGs)
  const nativeP2ExtraSteps = sheetSpecs.reduce(
    (acc, s) => acc + (s.sheetP2Url ? 1 : 0) + (s.portraitP2Url ? 1 : 0),
    0
  );
  const totalSteps = sheetSpecs.length * 2 + nativeP2ExtraSteps + 30;
  let completedSteps = 0;

  const reportStep = async (label: string) => {
    const pct = Math.min(99, Math.round((completedSteps / totalSteps) * 100));
    onProgress?.(pct, label);
    await yieldFrame();
  };

  const finishStep = async (label: string) => {
    completedSteps += 1;
    const pct = Math.min(99, Math.round((completedSteps / totalSteps) * 100));
    onProgress?.(pct, label);
    await yieldFrame();
  };

  const fighterCellsMap = new Map<
    FighterId,
    { cells: SpriteCell[]; altCells: SpriteCell[] }
  >();
  const fighterBigMap = new Map<
    FighterId,
    { big: SpriteCell | null; alt: SpriteCell | null }
  >();

  await reportStep('Iniciando pipeline 32-BIT...');

  // 1) Fighter sprite sheets (1 image per frame; native sheetP2 skips automatic recolorization!)
  for (const spec of sheetSpecs) {
    const cfg = getFighterConfig(spec.id);
    await reportStep(`Processando sprites: ${spec.label}...`);
    const img = await loadImage(spec.sheetUrl);
    const prepared = prepareSourceCanvas(img, Boolean(spec.skipChromaKey));
    const cells = sliceAndTrimGrid(prepared, 5, 3, spec.skipChromaKey ? 0 : 2);

    const p2SheetUrl = spec.sheetP2Url ?? cfg.sheetP2;
    let altCells: SpriteCell[];
    if (p2SheetUrl) {
      await finishStep(`Sprites P1 prontos: ${spec.label}`);
      await reportStep(`Processando sprites P2: ${spec.label}...`);
      const imgP2 = await loadImage(p2SheetUrl);
      const skipP2Chroma = Boolean(spec.skipChromaKeyP2);
      const preparedP2 = prepareSourceCanvas(imgP2, skipP2Chroma);
      altCells = sliceAndTrimGrid(preparedP2, 5, 3, skipP2Chroma ? 0 : 2);
      await finishStep(`Sprites P2 prontos: ${spec.label}`);
    } else {
      altCells = createAltPaletteCells(cells, cfg.altPaletteMap, spec.id);
      await finishStep(`Sprites prontos: ${spec.label}`);
    }
    fighterCellsMap.set(spec.id, { cells, altCells });
  }

  // 2) Fighter Big Portraits (1 image per frame; native portraitP2 skips automatic recolorization!)
  for (const spec of sheetSpecs) {
    const cfg = getFighterConfig(spec.id);
    await reportStep(`Processando retrato: ${spec.label}...`);
    const portraitImg = await tryLoadImage(spec.portraitUrl);
    const big = portraitImg
      ? processStandalonePortrait(portraitImg, Boolean(spec.skipChromaKey))
      : null;

    const p2PortraitUrl = spec.portraitP2Url ?? cfg.portraitP2;
    let alt: SpriteCell | null;
    if (p2PortraitUrl) {
      await finishStep(`Retrato P1 pronto: ${spec.label}`);
      await reportStep(`Processando retrato P2: ${spec.label}...`);
      const portraitP2Img = await tryLoadImage(p2PortraitUrl);
      alt = portraitP2Img
        ? processStandalonePortrait(portraitP2Img, Boolean(spec.skipChromaKeyP2))
        : big
          ? createAltPaletteCells([big], cfg.altPaletteMap, spec.id)[0]
          : null;
      await finishStep(`Retrato P2 pronto: ${spec.label}`);
    } else {
      alt = big ? createAltPaletteCells([big], cfg.altPaletteMap, spec.id)[0] : null;
      await finishStep(`Retrato pronto: ${spec.label}`);
    }
    fighterBigMap.set(spec.id, { big, alt });
  }

  // 3) VFX Sheets + Kwid Sheet (1 image per frame)
  await reportStep('Processando VFX: Will & Paulo...');
  const vfxImg = await loadImage(ASSET_URLS.vfxSheet);
  const vfxCells = sliceAndTrimGrid(prepareSourceCanvas(vfxImg), 5, 1, 2);
  await finishStep('VFX prontos: Will & Paulo');

  await reportStep('Processando VFX: Gabriel...');
  const gabrielVfxImg = await loadImage(ASSET_URLS.gabrielVfxSheet);
  const gabrielVfxCells = sliceAndTrimGrid(
    prepareSourceCanvas(gabrielVfxImg),
    3,
    1,
    2
  );
  await finishStep('VFX prontos: Gabriel');

  await reportStep('Processando VFX: Caio...');
  const caioVfxImg = await loadImage(ASSET_URLS.caioVfxSheet);
  const caioVfxCells = sliceAndTrimGrid(
    prepareSourceCanvas(caioVfxImg),
    3,
    1,
    2
  );
  await finishStep('VFX prontos: Caio');

  await reportStep('Processando VFX: Edgar...');
  const edgarVfxImg = await loadImage(ASSET_URLS.edgarVfxSheet);
  const edgarVfxCells = sliceAndTrimGrid(
    prepareSourceCanvas(edgarVfxImg),
    4,
    1,
    2
  );
  await finishStep('VFX prontos: Edgar');

  await reportStep('Processando VFX: Vini...');
  const viniVfxImg = await loadImage(ASSET_URLS.viniVfxSheet);
  const viniVfxCells = sliceAndTrimGrid(
    prepareSourceCanvas(viniVfxImg),
    4,
    1,
    2
  );
  await finishStep('VFX prontos: Vini');

  await reportStep('Processando VFX: Miguel...');
  const miguelVfxImg = await loadImage(ASSET_URLS.miguelVfxSheet);
  const miguelVfxCells = sliceAndTrimGrid(
    prepareSourceCanvas(miguelVfxImg),
    4,
    1,
    0
  );
  await finishStep('VFX prontos: Miguel');

  await reportStep('Processando VFX: Angolek...');
  const angolekVfxImg = await loadImage(ASSET_URLS.angolekVfxSheet);
  const angolekVfxCells = sliceAndTrimGrid(
    prepareSourceCanvas(angolekVfxImg),
    3,
    1,
    2
  );
  await finishStep('VFX prontos: Angolek');

  await reportStep('Processando Kwid Branco...');
  const kwidImg = await loadImage(ASSET_URLS.kwidSheet);
  const kwidCells = sliceAndTrimGrid(prepareSourceCanvas(kwidImg), 4, 1, 1);
  await finishStep('Kwid Branco pronto');

  // 4) Arenas (1 image per frame — native pixel-art fidelity, zero artificial downsampling)
  await reportStep('Carregando arena: Mesa Congelada...');
  const arenaEscritorio = await loadImage(ASSET_URLS.arenaEscritorio);
  await finishStep('Arena pronta: Mesa Congelada');

  await reportStep('Carregando arena: Portal Japonês (Dia)...');
  const arenaToriiDia = await loadImage(ASSET_URLS.arenaToriiDia);
  await finishStep('Arena pronta: Portal Japonês (Dia)');

  await reportStep('Carregando arena: Portal Japonês (Noite)...');
  const arenaToriiNoite = await loadImage(ASSET_URLS.arenaToriiNoite);
  await finishStep('Arena pronta: Portal Japonês (Noite)');

  await reportStep('Carregando arena: Estacionamento Kwid...');
  const arenaKwid = await loadImage(ASSET_URLS.arenaKwid);
  await finishStep('Arena pronta: Estacionamento Kwid');

  await reportStep('Carregando arena: Quinto Andar...');
  const arenaQuinto = await loadImage(ASSET_URLS.arenaQuinto);
  await finishStep('Arena pronta: Quinto Andar');

  await reportStep('Carregando arena: Colaboration...');
  const arenaColaboration = await loadImage(ASSET_URLS.arenaColaboration);
  await finishStep('Arena pronta: Colaboration');

  await reportStep('Carregando logo principal...');
  await tryLoadImage(ASSET_URLS.appLogo);
  await finishStep('Logo pronta');

  // 4B) Missão 16°C (Etapa 1 — 5 PNGs 1x transparentes/opacos, ZERO chroma-key & ZERO green-spill!)
  await reportStep('Missão 16°C: Zumbis do Escritório...');
  const m16ZumbiImg = await loadImage(ASSET_URLS.m16EnemiesZumbi);
  const m16ZumbiRows = sliceByColumnGaps(
    prepareSourceCanvas(m16ZumbiImg, true),
    3,
    6
  );
  await finishStep('Missão 16°C: Zumbis prontos');

  await reportStep('Missão 16°C: Inimigos Especiais...');
  const m16EspImg = await loadImage(ASSET_URLS.m16EnemiesEspeciais);
  const m16EspRows = sliceByColumnGaps(
    prepareSourceCanvas(m16EspImg, true),
    2,
    6
  );
  await finishStep('Missão 16°C: Especiais prontos');

  await reportStep('Missão 16°C: Objetos e Cenários...');
  const m16ObjImg = await loadImage(ASSET_URLS.m16Objetos);
  const m16Objetos = sliceAndTrimGrid(
    prepareSourceCanvas(m16ObjImg, true),
    6,
    3,
    0
  );
  await finishStep('Missão 16°C: Objetos prontos');

  await reportStep('Missão 16°C: Corredor Congelado...');
  const m16BgCorredor = await loadImage(ASSET_URLS.m16BgCorredor);
  await finishStep('Missão 16°C: Corredor pronto');

  await reportStep('Missão 16°C: Hall dos Elevadores...');
  const m16BgElevador = await loadImage(ASSET_URLS.m16BgElevador);
  await finishStep('Missão 16°C: Elevadores prontos');

  // 4C) Missão 16°C (Etapa 2 — 3 PNGs 1x da Rua de Itajaí, ZERO chroma-key & ZERO green-spill!)
  await reportStep('Missão 16°C: Rua de Itajaí (Bloco 1)...');
  const m16BgRua1 = await loadImage(ASSET_URLS.m16BgRua1);
  await finishStep('Missão 16°C: Rua de Itajaí 1 pronta');

  await reportStep('Missão 16°C: Rua de Itajaí (Bloco 2)...');
  const m16BgRua2 = await loadImage(ASSET_URLS.m16BgRua2);
  await finishStep('Missão 16°C: Rua de Itajaí 2 pronta');

  await reportStep('Missão 16°C: Props da Rua...');
  const m16PropsRuaImg = await loadImage(ASSET_URLS.m16PropsRua);
  const m16PropsRua = sliceAndTrimGrid(
    prepareSourceCanvas(m16PropsRuaImg, true),
    3,
    2,
    0
  );
  await finishStep('Missão 16°C: Props da Rua prontos');

  // 4D) Missão 16°C (Etapa 3 Grand Finale — 7 PNGs 1x, ZERO chroma-key & ZERO green-spill!)
  await reportStep('Missão 16°C: Parque Beira-Rio (Céu)...');
  const m16BgParqueSky = await loadImage(ASSET_URLS.m16BgParqueSky);
  await finishStep('Missão 16°C: Céu do Parque pronto');

  await reportStep('Missão 16°C: Parque Beira-Rio (Pista de Skate)...');
  const m16BgParqueMid1 = await loadImage(ASSET_URLS.m16BgParqueMid1);
  await finishStep('Missão 16°C: Pista de Skate pronta');

  await reportStep('Missão 16°C: Parque Beira-Rio (Praça)...');
  const m16BgParqueMid2 = await loadImage(ASSET_URLS.m16BgParqueMid2);
  await finishStep('Missão 16°C: Praça do Parque pronta');

  await reportStep('Missão 16°C: Parque Beira-Rio (Calçadão)...');
  const m16BgParqueChao = await loadImage(ASSET_URLS.m16BgParqueChao);
  await finishStep('Missão 16°C: Calçadão pronto');

  await reportStep('Missão 16°C: Props do Parque...');
  const m16PropsParqueImg = await loadImage(ASSET_URLS.m16PropsParque);
  const m16PropsParque = sliceAndTrimGrid(
    prepareSourceCanvas(m16PropsParqueImg, true),
    3,
    2,
    0
  );
  await finishStep('Missão 16°C: Props do Parque prontos');

  await reportStep('Missão 16°C: Chefe Técnico de Climatização...');
  const m16BossTecnicoImg = await loadImage(ASSET_URLS.m16BossTecnico);
  const m16BossTecnicoRows = sliceByColumnGaps(
    prepareSourceCanvas(m16BossTecnicoImg, true),
    3,
    4
  );
  const m16BossTecnico = m16BossTecnicoRows.flat();
  await finishStep('Missão 16°C: Técnico de Climatização pronto');

  await reportStep('Missão 16°C: VFX de Gelo...');
  const m16BossGeloImg = await loadImage(ASSET_URLS.m16BossGeloVfx);
  const m16BossGeloVfx = sliceAndTrimGrid(
    prepareSourceCanvas(m16BossGeloImg, true),
    2,
    1,
    0
  );
  await finishStep('Missão 16°C: VFX de Gelo prontos');

  // 5) Finalize fighter data URLs & Kwid previews (native resolution & faithful palette)
  await reportStep('Finalizando sprites...');

  const fighterScaleMap = new Map<FighterId, number>(
    FIGHTERS_ROSTER.map((f) => [f.id, f.scale])
  );

  const buildFighterSprites = (fighterId: FighterId): FighterSprites => {
    const cellPair = fighterCellsMap.get(fighterId)!;
    const bigPair = fighterBigMap.get(fighterId)!;
    const { cells, altCells } = cellPair;
    const { big: bigCell, alt: bigAltCell } = bigPair;

    const idleH = Math.max(1, cells[0]?.height ?? TARGET_IDLE_HEIGHT);
    const altIdleH = Math.max(1, altCells[0]?.height ?? idleH);
    const heightMultiplier = fighterScaleMap.get(fighterId) ?? 1.0;
    const scale = (TARGET_IDLE_HEIGHT * heightMultiplier) / idleH;
    const p2AltScale = (TARGET_IDLE_HEIGHT * heightMultiplier) / altIdleH;
    const portraitCell = cells[14];
    const portraitAltCell = altCells[14];
    const portraitUrl = portraitCell?.canvas.toDataURL('image/png') ?? '';
    const portraitAltUrl = portraitAltCell?.canvas.toDataURL('image/png') ?? '';

    const bigPortraitUrl = bigCell
      ? bigCell.canvas.toDataURL('image/png')
      : portraitUrl;
    const bigPortraitAltUrl = bigAltCell
      ? bigAltCell.canvas.toDataURL('image/png')
      : portraitAltUrl;

    return {
      cells,
      p2AltCells: altCells,
      scale,
      p2AltScale,
      portraitUrl,
      portraitAltUrl,
      bigPortraitUrl,
      bigPortraitAltUrl,
      bigPortrait16Url: bigPortraitUrl,
      bigPortraitAlt16Url: bigPortraitAltUrl,
      bigPortrait32Url: bigPortraitUrl,
      bigPortraitAlt32Url: bigPortraitAltUrl,
      victoryUrl: cells[13]?.canvas.toDataURL('image/png') ?? '',
      victoryAltUrl: altCells[13]?.canvas.toDataURL('image/png') ?? '',
    };
  };

  const fighters: Record<FighterId, FighterSprites> = {
    will: buildFighterSprites('will'),
    gabriel: buildFighterSprites('gabriel'),
    caio: buildFighterSprites('caio'),
    paulo: buildFighterSprites('paulo'),
    edgar: buildFighterSprites('edgar'),
    vini: buildFighterSprites('vini'),
    miguel: buildFighterSprites('miguel'),
    angolek: buildFighterSprites('angolek'),
  };

  for (const f of FIGHTERS_ROSTER) {
    if (!fighters[f.id]) {
      throw new Error(`Sprites ausentes para lutador: ${f.id}`);
    }
  }

  const kwidUrls = kwidCells.map((c) => c.canvas.toDataURL('image/png'));
  const kwidUrls32 = kwidUrls;

  const arenaUrls32 = {
    escritorio: ASSET_URLS.arenaEscritorio,
    torii_dia: ASSET_URLS.arenaToriiDia,
    torii_noite: ASSET_URLS.arenaToriiNoite,
    estacionamento: ASSET_URLS.arenaKwid,
    quinto: ASSET_URLS.arenaQuinto,
    colaboration: ASSET_URLS.arenaColaboration,
    kwid: ASSET_URLS.arenaKwid,
  };

  const mission16: Mission16Assets = {
    zumbis: m16ZumbiRows,
    especiais: m16EspRows,
    objetos: m16Objetos,
    objetoUrls: m16Objetos.map((c) => c.canvas.toDataURL('image/png')),
    propsRua: m16PropsRua,
    propsParque: m16PropsParque,
    bossTecnico: m16BossTecnico,
    bossTecnicoPortraitUrl:
      m16BossTecnico[11]?.canvas.toDataURL('image/png') ?? '',
    bossGeloVfx: m16BossGeloVfx,
    bgCorredor: m16BgCorredor,
    bgElevador: m16BgElevador,
    bgRua1: m16BgRua1,
    bgRua2: m16BgRua2,
    bgParqueSky: m16BgParqueSky,
    bgParqueMid1: m16BgParqueMid1,
    bgParqueMid2: m16BgParqueMid2,
    bgParqueChao: m16BgParqueChao,
    bgCorredorUrl: ASSET_URLS.m16BgCorredor,
    bgElevadorUrl: ASSET_URLS.m16BgElevador,
    bgRua1Url: ASSET_URLS.m16BgRua1,
    bgRua2Url: ASSET_URLS.m16BgRua2,
  };

  onProgress?.(100, 'Pronto para a batalha!');
  await yieldFrame();

  return {
    fighters,
    vfx: vfxCells,
    gabrielVfx: gabrielVfxCells,
    caioVfx: caioVfxCells,
    edgarVfx: edgarVfxCells,
    angolekVfx: angolekVfxCells,
    viniVfx: viniVfxCells,
    miguelVfx: miguelVfxCells,
    kwid: kwidCells,
    kwidUrls,
    kwidUrls16: kwidUrls32,
    kwidUrls32,
    arenas: {
      escritorio: arenaEscritorio,
      torii_dia: arenaToriiDia,
      torii_noite: arenaToriiNoite,
      estacionamento: arenaKwid,
      quinto: arenaQuinto,
      colaboration: arenaColaboration,
      kwid: arenaKwid,
    },
    arenaUrls16: arenaUrls32,
    arenaUrls32,
    mission16,
  };
}
