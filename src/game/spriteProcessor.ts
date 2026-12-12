import { ASSET_URLS, FIGHTERS_ROSTER } from './roster';
import {
  FighterId,
  FighterSprites,
  GameAssets,
  SpriteCell,
  TARGET_IDLE_HEIGHT,
} from './types';

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Falha ao carregar imagem: ${url}`));
    img.src = url;
  });
}

/**
 * Smart Chroma Key + Green Spill Suppression on an offscreen canvas.
 * Removes neon green (#00FF00) and JPEG compression edge halos cleanly.
 */
function chromaKeyImage(img: HTMLImageElement): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return canvas;

  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, 0, 0);

  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = imageData.data;
  const w = canvas.width;
  const h = canvas.height;
  const total = w * h;

  // Track masked transparent pixels for 1-pass fringe cleanup
  const isBg = new Uint8Array(total);

  for (let i = 0; i < total; i++) {
    const idx = i * 4;
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];

    // Primary chroma key rule requested: g > 115 && g > r * 1.25 && g > b * 1.25
    // Plus slightly wider tolerance for JPEG compressed neon green borders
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
      // If strong semi-green JPEG halo (e.g. bright green bleed), soften alpha slightly
      if (spill > 26 && g > 105) {
        const factor = Math.max(0, 1 - (spill - 26) / 38);
        data[idx + 3] = Math.round(data[idx + 3] * factor);
      }
    }
  }

  // Soft edge pass: suppress any 1px residual dark/bright green fringe touching transparent background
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
      // If a border pixel was originally green-tinted and desaturated to gray-green, tone down very bright edge bleed
      if (data[idx + 3] < 200 && g >= r && g >= b) {
        data[idx + 3] = Math.round(data[idx + 3] * 0.6);
      }
    }
  }

  ctx.putImageData(imageData, 0, 0);
  return canvas;
}

/**
 * Slices a chroma-keyed canvas into exact grid cells (cols x rows) and crops
 * each cell tightly to its non-transparent pixel bounding box.
 */
function sliceAndTrimGrid(
  sourceCanvas: HTMLCanvasElement,
  cols: number,
  rows: number,
  insetMarginPx = 2
): SpriteCell[] {
  const srcCtx = sourceCanvas.getContext('2d', { willReadFrequently: true });
  if (!srcCtx) return [];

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

      // Trim any wispy 1-2px residue rows at the very bottom so maxY sits strictly on shoe soles / Kwid tires
      while (maxY > minY && rowSolidCounts[maxY] < 3) {
        maxY--;
      }

      if (maxX < minX || maxY < minY) {
        // Fallback empty 1x1 canvas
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
 * Processes a standalone Big Portrait (no grid slicing): applies smart Chroma Key,
 * green spill suppression, and trims tightly to the character bounding box.
 */
function processStandalonePortrait(img: HTMLImageElement): SpriteCell {
  const keyed = chromaKeyImage(img);
  const trimmed = sliceAndTrimGrid(keyed, 1, 1, 0);
  return trimmed[0] ?? { canvas: keyed, width: keyed.width, height: keyed.height };
}

/**
 * Generates an alternate-palette variant for mirror matches (P1 vs P2 same fighter)
 * by applying a crisp hue/brightness shift to an offscreen copy of each sprite cell.
 */
function createAltPaletteCells(cells: SpriteCell[]): SpriteCell[] {
  return cells.map((cell) => {
    const out = document.createElement('canvas');
    out.width = cell.width;
    out.height = cell.height;
    const ctx = out.getContext('2d');
    if (ctx) {
      ctx.imageSmoothingEnabled = false;
      ctx.filter = 'hue-rotate(155deg) saturate(1.18) brightness(1.06)';
      ctx.drawImage(cell.canvas, 0, 0);
      ctx.filter = 'none';
    }
    return { canvas: out, width: cell.width, height: cell.height };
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
 * Downsamples a sprite/image onto a crisp target pixel width using nearest-neighbor
 * resampling and optional 16-bit SNES color palette quantization (5-bit/channel steps).
 */
function pixelateCanvas(
  source: HTMLCanvasElement | HTMLImageElement,
  targetWidth: number,
  quantize16Bit: boolean,
  hardAlphaThreshold = true
): string {
  const srcW =
    source instanceof HTMLImageElement ? source.naturalWidth : source.width;
  const srcH =
    source instanceof HTMLImageElement ? source.naturalHeight : source.height;
  if (srcW <= 0 || srcH <= 0) return '';

  const outW = Math.max(1, Math.min(srcW, Math.round(targetWidth)));
  const outH = Math.max(1, Math.round((srcH / srcW) * outW));

  const out = document.createElement('canvas');
  out.width = outW;
  out.height = outH;
  const ctx = out.getContext('2d', { willReadFrequently: true });
  if (!ctx) return '';

  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(source, 0, 0, outW, outH);

  if (quantize16Bit) {
    const imgData = ctx.getImageData(0, 0, outW, outH);
    const d = imgData.data;
    // Authentic 16-bit SNES RGB555-style quantization (~24 steps per channel)
    const step = 12;
    for (let i = 0; i < d.length; i += 4) {
      const a = d[i + 3];
      if (hardAlphaThreshold && a < 110) {
        d[i + 3] = 0;
        continue;
      }
      if (hardAlphaThreshold) {
        d[i + 3] = 255;
      }
      d[i] = Math.min(255, Math.round(d[i] / step) * step);
      d[i + 1] = Math.min(255, Math.round(d[i + 1] / step) * step);
      d[i + 2] = Math.min(255, Math.round(d[i + 2] / step) * step);
    }
    ctx.putImageData(imgData, 0, 0);
  }

  return out.toDataURL('image/png');
}

export async function loadAndProcessAssets(
  onProgress?: (pct: number, label: string) => void
): Promise<GameAssets> {
  onProgress?.(5, 'Carregando cenários, sprites e retratos...');

  const [
    willImg,
    gabrielImg,
    caioImg,
    pauloImg,
    edgarImg,
    angolekImg,
    willPortraitImg,
    gabrielPortraitImg,
    caioPortraitImg,
    pauloPortraitImg,
    edgarPortraitImg,
    angolekPortraitImg,
    vfxImg,
    gabrielVfxImg,
    caioVfxImg,
    edgarVfxImg,
    angolekVfxImg,
    kwidImg,
    arenaEscritorio,
    arenaToriiDia,
    arenaToriiNoite,
    arenaKwid,
  ] = await Promise.all([
    loadImage(ASSET_URLS.willSheet),
    loadImage(ASSET_URLS.gabrielSheet),
    loadImage(ASSET_URLS.caioSheet),
    loadImage(ASSET_URLS.pauloSheet),
    loadImage(ASSET_URLS.edgarSheet),
    loadImage(ASSET_URLS.angolekSheet),
    tryLoadImage(ASSET_URLS.willPortrait),
    tryLoadImage(ASSET_URLS.gabrielPortrait),
    tryLoadImage(ASSET_URLS.caioPortrait),
    tryLoadImage(ASSET_URLS.pauloPortrait),
    tryLoadImage(ASSET_URLS.edgarPortrait),
    tryLoadImage(ASSET_URLS.angolekPortrait),
    loadImage(ASSET_URLS.vfxSheet),
    loadImage(ASSET_URLS.gabrielVfxSheet),
    loadImage(ASSET_URLS.caioVfxSheet),
    loadImage(ASSET_URLS.edgarVfxSheet),
    loadImage(ASSET_URLS.angolekVfxSheet),
    loadImage(ASSET_URLS.kwidSheet),
    loadImage(ASSET_URLS.arenaEscritorio),
    loadImage(ASSET_URLS.arenaToriiDia),
    loadImage(ASSET_URLS.arenaToriiNoite),
    loadImage(ASSET_URLS.arenaKwid),
  ]);

  onProgress?.(22, 'Aplicando Chroma Key em Will Rocha...');
  const willCells = sliceAndTrimGrid(chromaKeyImage(willImg), 5, 3, 2);
  const willAlt = createAltPaletteCells(willCells);

  onProgress?.(34, 'Aplicando Chroma Key em Gabriel...');
  const gabrielCells = sliceAndTrimGrid(chromaKeyImage(gabrielImg), 5, 3, 2);
  const gabrielAlt = createAltPaletteCells(gabrielCells);

  onProgress?.(46, 'Aplicando Chroma Key em Caio...');
  const caioCells = sliceAndTrimGrid(chromaKeyImage(caioImg), 5, 3, 2);
  const caioAlt = createAltPaletteCells(caioCells);

  onProgress?.(58, 'Aplicando Chroma Key em Paulo...');
  const pauloCells = sliceAndTrimGrid(chromaKeyImage(pauloImg), 5, 3, 2);
  const pauloAlt = createAltPaletteCells(pauloCells);

  onProgress?.(68, 'Aplicando Chroma Key em Edgar...');
  const edgarCells = sliceAndTrimGrid(chromaKeyImage(edgarImg), 5, 3, 2);
  const edgarAlt = createAltPaletteCells(edgarCells);

  onProgress?.(74, 'Aplicando Chroma Key em Angolek...');
  const angolekCells = sliceAndTrimGrid(chromaKeyImage(angolekImg), 5, 3, 2);
  const angolekAlt = createAltPaletteCells(angolekCells);

  onProgress?.(80, 'Processando Big Portraits 32-BIT...');
  const processPortraitPair = (img: HTMLImageElement | null) => {
    const big = img ? processStandalonePortrait(img) : null;
    const alt = big ? createAltPaletteCells([big])[0] : null;
    return { big, alt };
  };
  const willBig = processPortraitPair(willPortraitImg);
  const gabrielBig = processPortraitPair(gabrielPortraitImg);
  const caioBig = processPortraitPair(caioPortraitImg);
  const pauloBig = processPortraitPair(pauloPortraitImg);
  const edgarBig = processPortraitPair(edgarPortraitImg);
  const angolekBig = processPortraitPair(angolekPortraitImg);

  onProgress?.(88, 'Recortando VFX dos Lutadores e Kwid...');
  const vfxCells = sliceAndTrimGrid(chromaKeyImage(vfxImg), 5, 1, 2);
  const gabrielVfxCells = sliceAndTrimGrid(chromaKeyImage(gabrielVfxImg), 3, 1, 2);
  const caioVfxCells = sliceAndTrimGrid(chromaKeyImage(caioVfxImg), 3, 1, 2);
  const edgarVfxCells = sliceAndTrimGrid(chromaKeyImage(edgarVfxImg), 4, 1, 2);
  const angolekVfxCells = sliceAndTrimGrid(chromaKeyImage(angolekVfxImg), 3, 1, 2);

  const kwidKeyed = chromaKeyImage(kwidImg);
  const kwidCells = sliceAndTrimGrid(kwidKeyed, 4, 1, 1);

  const fighterScaleMap = new Map<FighterId, number>(
    FIGHTERS_ROSTER.map((f) => [f.id, f.scale])
  );

  const buildFighterSprites = (
    fighterId: FighterId,
    cells: SpriteCell[],
    altCells: SpriteCell[],
    bigCell: SpriteCell | null,
    bigAltCell: SpriteCell | null
  ): FighterSprites => {
    const idleH = Math.max(1, cells[0]?.height ?? TARGET_IDLE_HEIGHT);
    const heightMultiplier = fighterScaleMap.get(fighterId) ?? 1.0;
    const scale = (TARGET_IDLE_HEIGHT * heightMultiplier) / idleH;
    const portraitCell = cells[14];
    const portraitAltCell = altCells[14];
    const portraitUrl = portraitCell?.canvas.toDataURL('image/png') ?? '';
    const portraitAltUrl = portraitAltCell?.canvas.toDataURL('image/png') ?? '';

    const bigSource = bigCell?.canvas ?? portraitCell?.canvas;
    const bigAltSource = bigAltCell?.canvas ?? portraitAltCell?.canvas;

    const bigPortraitUrl = bigCell
      ? bigCell.canvas.toDataURL('image/png')
      : portraitUrl;
    const bigPortraitAltUrl = bigAltCell
      ? bigAltCell.canvas.toDataURL('image/png')
      : portraitAltUrl;

    // 32-BIT pixelated big portrait (~240px wide, Alpha 3 crisp linework)
    const bigPortrait32Url = bigSource
      ? pixelateCanvas(bigSource, 240, false, false)
      : portraitUrl;
    const bigPortraitAlt32Url = bigAltSource
      ? pixelateCanvas(bigAltSource, 240, false, false)
      : portraitAltUrl;

    return {
      cells,
      p2AltCells: altCells,
      scale,
      portraitUrl,
      portraitAltUrl,
      bigPortraitUrl,
      bigPortraitAltUrl,
      bigPortrait16Url: bigPortrait32Url,
      bigPortraitAlt16Url: bigPortraitAlt32Url,
      bigPortrait32Url,
      bigPortraitAlt32Url,
      victoryUrl: cells[13]?.canvas.toDataURL('image/png') ?? '',
      victoryAltUrl: altCells[13]?.canvas.toDataURL('image/png') ?? '',
    };
  };

  const fighters: Record<FighterId, FighterSprites> = {
    will: buildFighterSprites('will', willCells, willAlt, willBig.big, willBig.alt),
    gabriel: buildFighterSprites(
      'gabriel',
      gabrielCells,
      gabrielAlt,
      gabrielBig.big,
      gabrielBig.alt
    ),
    caio: buildFighterSprites('caio', caioCells, caioAlt, caioBig.big, caioBig.alt),
    paulo: buildFighterSprites(
      'paulo',
      pauloCells,
      pauloAlt,
      pauloBig.big,
      pauloBig.alt
    ),
    edgar: buildFighterSprites(
      'edgar',
      edgarCells,
      edgarAlt,
      edgarBig.big,
      edgarBig.alt
    ),
    angolek: buildFighterSprites(
      'angolek',
      angolekCells,
      angolekAlt,
      angolekBig.big,
      angolekBig.alt
    ),
  };

  // Validate roster ids exist
  for (const f of FIGHTERS_ROSTER) {
    if (!fighters[f.id]) {
      throw new Error(`Sprites ausentes para lutador: ${f.id}`);
    }
  }

  onProgress?.(95, 'Equalizando malha de pixels 32-BIT...');

  const kwidUrls = kwidCells.map((c) => c.canvas.toDataURL('image/png'));
  const kwidUrls32 = kwidCells.map((c) => pixelateCanvas(c.canvas, 224, false, false));

  const arenaUrls32 = {
    escritorio: pixelateCanvas(arenaEscritorio, 512, false, false),
    torii_dia: pixelateCanvas(arenaToriiDia, 512, false, false),
    torii_noite: pixelateCanvas(arenaToriiNoite, 512, false, false),
    kwid: pixelateCanvas(arenaKwid, 512, false, false),
  };
  const kwidUrls16 = kwidUrls32;
  const arenaUrls16 = arenaUrls32;

  onProgress?.(100, 'Pronto para a batalha!');

  return {
    fighters,
    vfx: vfxCells,
    gabrielVfx: gabrielVfxCells,
    caioVfx: caioVfxCells,
    edgarVfx: edgarVfxCells,
    angolekVfx: angolekVfxCells,
    kwid: kwidCells,
    kwidUrls,
    kwidUrls16,
    kwidUrls32,
    arenas: {
      escritorio: arenaEscritorio,
      torii_dia: arenaToriiDia,
      torii_noite: arenaToriiNoite,
      kwid: arenaKwid,
    },
    arenaUrls16,
    arenaUrls32,
  };
}
