import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';

export interface PixelTextProps {
  text: string;
  /** Low native raster size in px (recommended 14..20). Default: 16 */
  nativeSize?: number;
  /** Integer Nearest-Neighbor upscale factor. Default: 3 */
  scale?: number;
  /** Authentic CPS-2 pixel-row staircase shear (NO CSS skew/italic). Default: false */
  italic?: boolean;
  /** Shift +1px right every N rows going upward when italic=true. Default: 2 */
  slantStep?: number;
  /** Optional 3-4 hex colors for horizontal bands with 1px checkerboard dithering */
  colors?: readonly string[];
  /** Fallback single fill hex color when `colors` is omitted. Default: '#FFFFFF' */
  color?: string;
  /** Solid 1px 8-neighbor border behind fill. Default: '#080C18' */
  outlineColor?: string;
  /** Enable 1px solid outline. Default: true */
  outline?: boolean;
  /** Optional hard pixelated drop shadow behind outline (zero blur) */
  shadowColor?: string;
  /** Hard drop shadow offset in native pixels (1 or 2). Default: 1 */
  shadowOffset?: number;
  /** Optional font family override (uses project's configured font by default) */
  fontFamily?: string;
  /** Optional font weight (default: 'normal') */
  fontWeight?: string | number;
  /** Optional extra tracking in native pixels between characters. Default: 0 */
  letterSpacing?: number;
  /** Optional alignment when displayed inside a wider wrapper */
  align?: 'left' | 'center' | 'right';
  className?: string;
  ariaLabel?: string;
}

type Rgb = [number, number, number];

interface CachedRaster {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
}

const DEFAULT_FONT_FAMILY = "'Press Start 2P', monospace";
const MAX_CACHE_ENTRIES = 220;
const rasterCache = new Map<string, CachedRaster>();

let fontsReadyFlag = false;
const fontsReadyListeners = new Set<() => void>();

if (typeof document !== 'undefined' && 'fonts' in document) {
  document.fonts.ready
    .then(() => {
      if (!fontsReadyFlag) {
        fontsReadyFlag = true;
        // Clear any pre-font-load fallback rasters so every PixelText upgrades crisply
        rasterCache.clear();
        fontsReadyListeners.forEach((cb) => cb());
      }
    })
    .catch(() => {
      fontsReadyFlag = true;
    });
} else {
  fontsReadyFlag = true;
}

function parseHexColor(hex: string): Rgb {
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return [r, g, b];
    }
  } else if (clean.length >= 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return [r, g, b];
    }
  }
  return [255, 255, 255];
}

function setPixel(
  data: Uint8ClampedArray,
  width: number,
  x: number,
  y: number,
  rgb: Rgb
): void {
  const idx = (y * width + x) * 4;
  data[idx] = rgb[0];
  data[idx + 1] = rgb[1];
  data[idx + 2] = rgb[2];
  data[idx + 3] = 255;
}

function rasterizePixelText(params: {
  text: string;
  nativeSize: number;
  italic: boolean;
  slantStep: number;
  colors?: readonly string[];
  color: string;
  outline: boolean;
  outlineColor: string;
  shadowColor?: string;
  shadowOffset: number;
  fontFamily: string;
  fontWeight: string | number;
  letterSpacing: number;
  fontsReady: boolean;
}): CachedRaster {
  const cacheKey = [
    params.fontsReady ? '1' : '0',
    params.text,
    params.nativeSize,
    params.italic ? 'I' : 'N',
    params.slantStep,
    params.colors ? params.colors.join(',') : '',
    params.color,
    params.outline ? 'O' : 'X',
    params.outlineColor,
    params.shadowColor ?? '',
    params.shadowOffset,
    params.fontFamily,
    String(params.fontWeight),
    params.letterSpacing,
  ].join('|');

  const hit = rasterCache.get(cacheKey);
  if (hit) return hit;

  const content = params.text;
  if (!content) {
    const empty = document.createElement('canvas');
    empty.width = 1;
    empty.height = 1;
    const res: CachedRaster = { canvas: empty, width: 1, height: 1 };
    return res;
  }

  const size = Math.max(8, Math.round(params.nativeSize));
  const step = Math.max(1, Math.round(params.slantStep));
  const outPad = params.outline ? 1 : 0;
  const shOff = params.shadowColor
    ? Math.max(0, Math.round(params.shadowOffset))
    : 0;

  const weightPrefix =
    params.fontWeight && params.fontWeight !== 'normal'
      ? `${params.fontWeight} `
      : '';
  const fontSpec = `${weightPrefix}${size}px ${params.fontFamily}`;

  // 1) Offscreen low-res canvas with generous padding so italic/outline/shadow never clip
  const measureCanvas = document.createElement('canvas');
  const mCtx = measureCanvas.getContext('2d', { willReadFrequently: true });
  if (!mCtx) {
    return { canvas: measureCanvas, width: 1, height: 1 };
  }

  mCtx.font = fontSpec;
  let measuredWidth = 0;
  if (params.letterSpacing !== 0 && content.length > 1) {
    for (let i = 0; i < content.length; i++) {
      measuredWidth += mCtx.measureText(content[i]).width;
      if (i < content.length - 1) {
        measuredWidth += params.letterSpacing;
      }
    }
  } else {
    measuredWidth = mCtx.measureText(content).width;
  }

  const padY = Math.ceil(size * 0.6) + 6;
  const rawH = Math.ceil(size * 1.5) + padY * 2;
  const maxSlantPad = params.italic ? Math.ceil(rawH / step) + 4 : 0;
  const padX = 12 + maxSlantPad + outPad + shOff;
  const rawW = Math.max(8, Math.ceil(measuredWidth) + padX * 2);

  measureCanvas.width = rawW;
  measureCanvas.height = rawH;

  mCtx.imageSmoothingEnabled = false;
  mCtx.clearRect(0, 0, rawW, rawH);
  mCtx.font = fontSpec;
  mCtx.fillStyle = '#FFFFFF';
  mCtx.textBaseline = 'middle';
  mCtx.textAlign = 'left';

  const drawY = Math.round(rawH / 2);
  if (params.letterSpacing !== 0 && content.length > 1) {
    let cursorX = padX;
    for (let i = 0; i < content.length; i++) {
      const ch = content[i];
      mCtx.fillText(ch, Math.round(cursorX), drawY);
      cursorX += mCtx.measureText(ch).width + params.letterSpacing;
    }
  } else {
    mCtx.fillText(content, padX, drawY);
  }

  // 2) Hard Binary Alpha Threshold (alpha >= 128 ? 255 : 0) — ZERO anti-aliasing
  const rawImg = mCtx.getImageData(0, 0, rawW, rawH);
  const rawData = rawImg.data;
  const mask = new Uint8Array(rawW * rawH);

  let minX = rawW;
  let maxX = -1;
  let minY = rawH;
  let maxY = -1;

  for (let y = 0; y < rawH; y++) {
    const rowOff = y * rawW;
    for (let x = 0; x < rawW; x++) {
      const alpha = rawData[(rowOff + x) * 4 + 3];
      if (alpha >= 128) {
        mask[rowOff + x] = 1;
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
    return { canvas: empty, width: 1, height: 1 };
  }

  const glyphW = maxX - minX + 1;
  const glyphH = maxY - minY + 1;

  // 3) Pixel-Row Staircase Shear (italic) — shift +1px right every `step` rows going upward
  const maxShift = params.italic ? Math.floor((glyphH - 1) / step) : 0;
  const outW = glyphW + maxShift + outPad * 2 + shOff;
  const outH = glyphH + outPad * 2 + shOff;

  const fillMask = new Uint8Array(outW * outH);

  for (let ry = 0; ry < glyphH; ry++) {
    const shift = params.italic ? Math.floor((glyphH - 1 - ry) / step) : 0;
    const srcRow = (minY + ry) * rawW;
    const dstY = outPad + ry;
    const dstRow = dstY * outW;

    for (let rx = 0; rx < glyphW; rx++) {
      if (mask[srcRow + (minX + rx)] === 1) {
        fillMask[dstRow + outPad + rx + shift] = 1;
      }
    }
  }

  // 4) 1px Solid 8-neighbor Outline behind fill
  const outlineMask = new Uint8Array(outW * outH);
  if (params.outline) {
    for (let y = 0; y < outH; y++) {
      const rowOff = y * outW;
      for (let x = 0; x < outW; x++) {
        if (fillMask[rowOff + x] !== 1) continue;
        for (let oy = -1; oy <= 1; oy++) {
          const ny = y + oy;
          if (ny < 0 || ny >= outH) continue;
          const nRow = ny * outW;
          for (let ox = -1; ox <= 1; ox++) {
            if (ox === 0 && oy === 0) continue;
            const nx = x + ox;
            if (nx < 0 || nx >= outW) continue;
            if (fillMask[nRow + nx] === 0) {
              outlineMask[nRow + nx] = 1;
            }
          }
        }
      }
    }
  }

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) {
    return { canvas: outCanvas, width: outW, height: outH };
  }

  const outImg = outCtx.createImageData(outW, outH);
  const outData = outImg.data;

  // 5A) Layer 1 (Back): Hard Pixel Drop Shadow behind outline (zero blur)
  if (params.shadowColor && shOff > 0) {
    const shadowRgb = parseHexColor(params.shadowColor);
    for (let y = 0; y < outH; y++) {
      const rowOff = y * outW;
      for (let x = 0; x < outW; x++) {
        if (fillMask[rowOff + x] === 1 || outlineMask[rowOff + x] === 1) {
          for (let d = 1; d <= shOff; d++) {
            const sx = x + d;
            const sy = y + d;
            if (sx < outW && sy < outH) {
              setPixel(outData, outW, sx, sy, shadowRgb);
            }
          }
        }
      }
    }
  }

  // 5B) Layer 2 (Middle): 1px Solid Outline
  if (params.outline) {
    const outlineRgb = parseHexColor(params.outlineColor);
    for (let y = 0; y < outH; y++) {
      const rowOff = y * outW;
      for (let x = 0; x < outW; x++) {
        if (outlineMask[rowOff + x] === 1) {
          setPixel(outData, outW, x, y, outlineRgb);
        }
      }
    }
  }

  // 5C) Layer 3 (Front): Stepped Horizontal Palette Bands + 1px Checkerboard Dithering
  const paletteSrc =
    params.colors && params.colors.length > 0 ? params.colors : [params.color];
  const palette = paletteSrc.map(parseHexColor);
  const bandCount = palette.length;

  // Precompute exact transition rows between adjacent color bands
  const transitionRows = new Map<number, [Rgb, Rgb]>();
  if (bandCount >= 2 && glyphH >= bandCount * 2) {
    for (let k = 1; k < bandCount; k++) {
      const tRow = Math.floor((k * glyphH) / bandCount);
      transitionRows.set(tRow, [palette[k - 1], palette[k]]);
    }
  }

  for (let y = 0; y < outH; y++) {
    const rowOff = y * outW;
    const ry = y - outPad;
    const transPair = transitionRows.get(ry);
    const bandIdx =
      bandCount <= 1
        ? 0
        : Math.max(
            0,
            Math.min(bandCount - 1, Math.floor((ry * bandCount) / glyphH))
          );

    for (let x = 0; x < outW; x++) {
      if (fillMask[rowOff + x] !== 1) continue;
      let rgb: Rgb;
      if (transPair) {
        // 1px checkerboard dithering along the band boundary
        rgb = (x + y) % 2 === 0 ? transPair[0] : transPair[1];
      } else {
        rgb = palette[bandIdx];
      }
      setPixel(outData, outW, x, y, rgb);
    }
  }

  outCtx.imageSmoothingEnabled = false;
  outCtx.putImageData(outImg, 0, 0);

  const result: CachedRaster = {
    canvas: outCanvas,
    width: outW,
    height: outH,
  };

  if (rasterCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = rasterCache.keys().next().value;
    if (oldestKey !== undefined) {
      rasterCache.delete(oldestKey);
    }
  }
  rasterCache.set(cacheKey, result);
  return result;
}

export const PixelText: React.FC<PixelTextProps> = ({
  text,
  nativeSize = 16,
  scale = 3,
  italic = false,
  slantStep = 2,
  colors,
  color = '#FFFFFF',
  outlineColor = '#080C18',
  outline = true,
  shadowColor,
  shadowOffset = 1,
  fontFamily = DEFAULT_FONT_FAMILY,
  fontWeight = 'normal',
  letterSpacing = 0,
  align = 'left',
  className = '',
  ariaLabel,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [fontsLoaded, setFontsLoaded] = useState<boolean>(fontsReadyFlag);
  const [displaySize, setDisplaySize] = useState<{ w: number; h: number }>({
    w: 1,
    h: 1,
  });

  const colorsKey = colors ? colors.join(',') : '';

  useEffect(() => {
    if (fontsReadyFlag) {
      setFontsLoaded(true);
      return;
    }
    const onReady = () => setFontsLoaded(true);
    fontsReadyListeners.add(onReady);
    return () => {
      fontsReadyListeners.delete(onReady);
    };
  }, []);

  useLayoutEffect(() => {
    const displayCanvas = canvasRef.current;
    if (!displayCanvas) return;
    const ctx = displayCanvas.getContext('2d');
    if (!ctx) return;

    const raster = rasterizePixelText({
      text,
      nativeSize,
      italic,
      slantStep,
      colors,
      color,
      outline,
      outlineColor,
      shadowColor,
      shadowOffset,
      fontFamily,
      fontWeight,
      letterSpacing,
      fontsReady: fontsLoaded,
    });

    const intScale = Math.max(1, Math.round(scale));
    const targetW = raster.width * intScale;
    const targetH = raster.height * intScale;

    if (displayCanvas.width !== targetW || displayCanvas.height !== targetH) {
      displayCanvas.width = targetW;
      displayCanvas.height = targetH;
    }

    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, targetW, targetH);
    ctx.drawImage(raster.canvas, 0, 0, targetW, targetH);

    setDisplaySize((prev) =>
      prev.w === targetW && prev.h === targetH
        ? prev
        : { w: targetW, h: targetH }
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    text,
    nativeSize,
    scale,
    italic,
    slantStep,
    colorsKey,
    color,
    outline,
    outlineColor,
    shadowColor,
    shadowOffset,
    fontFamily,
    fontWeight,
    letterSpacing,
    fontsLoaded,
  ]);

  const marginClass =
    align === 'right'
      ? 'ml-auto'
      : align === 'center'
        ? 'mx-auto'
        : '';

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label={ariaLabel ?? text}
      className={`block pixelated select-none pointer-events-none ${marginClass} ${className}`.trim()}
      style={{
        width: `${displaySize.w}px`,
        maxWidth: '100%',
        height: 'auto',
        imageRendering: 'pixelated',
      }}
    />
  );
};
