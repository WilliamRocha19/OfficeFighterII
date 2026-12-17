export type IOSBrowserKind = 'safari' | 'chrome' | 'firefox' | 'edge' | 'inapp';

interface WebkitDocument extends Document {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
  webkitFullscreenEnabled?: boolean;
}

interface WebkitElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

export function getActiveFullscreenElement(): Element | null {
  if (typeof document === 'undefined') return null;
  const doc = document as WebkitDocument;
  return doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
}

/**
 * Snapshot taken once at app boot (before any requestFullscreen() can run).
 * Distinguishes a real installed PWA launched with `display: "fullscreen"`
 * from a regular browser tab where the user later clicks our Fullscreen button
 * (which also turns `(display-mode: fullscreen)` true in Chromium/desktop!).
 */
const LAUNCHED_AS_INSTALLED_PWA: boolean = (() => {
  if (typeof window === 'undefined') return false;
  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
  if (isStandalone) return true;
  const isFullscreenDisplay = window.matchMedia('(display-mode: fullscreen)').matches;
  return isFullscreenDisplay && !getActiveFullscreenElement();
})();

/**
 * True ONLY when the app is genuinely running as an installed Home Screen / PWA app
 * (never triggered by normal browser Fullscreen API calls).
 */
export function isInstalledPwaMode(): boolean {
  if (typeof window === 'undefined') return false;
  if (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  ) {
    return true;
  }
  return LAUNCHED_AS_INSTALLED_PWA && !getActiveFullscreenElement();
}

export function isIOSDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent || '';
  return (
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

export function isIPhoneDevice(): boolean {
  if (typeof window === 'undefined') return false;
  return /iPhone|iPod/.test(window.navigator.userAgent || '');
}

export function getIOSBrowserKind(): IOSBrowserKind {
  if (typeof window === 'undefined') return 'safari';
  const ua = window.navigator.userAgent || '';
  if (
    /Instagram|FBAN|FBAV|WhatsApp|Line\/|TikTok|Twitter|MicroMessenger|Snapchat/i.test(
      ua
    )
  ) {
    return 'inapp';
  }
  if (/CriOS/i.test(ua)) return 'chrome';
  if (/FxiOS/i.test(ua)) return 'firefox';
  if (/EdgiOS/i.test(ua)) return 'edge';
  if (/Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua)) {
    return 'safari';
  }
  return 'inapp';
}

export function canUseNativeFullscreen(): boolean {
  if (typeof document === 'undefined') return false;
  // iPhone WebKit does not support Fullscreen API on HTML elements
  if (isIPhoneDevice()) return false;
  const el = document.documentElement as WebkitElement;
  const doc = document as WebkitDocument;
  const hasRequest =
    typeof el.requestFullscreen === 'function' ||
    typeof el.webkitRequestFullscreen === 'function';
  if (!hasRequest) return false;
  if (doc.fullscreenEnabled === false && doc.webkitFullscreenEnabled !== true) {
    return false;
  }
  return true;
}

export async function requestAppFullscreen(): Promise<boolean> {
  if (typeof document === 'undefined') return false;
  if (!canUseNativeFullscreen()) return false;
  const el = document.documentElement as WebkitElement;
  try {
    if (typeof el.requestFullscreen === 'function') {
      await el.requestFullscreen();
      return Boolean(getActiveFullscreenElement());
    }
    if (typeof el.webkitRequestFullscreen === 'function') {
      await Promise.resolve(el.webkitRequestFullscreen());
      return Boolean(getActiveFullscreenElement());
    }
  } catch {
    return false;
  }
  return false;
}

export async function exitAppFullscreen(): Promise<boolean> {
  if (typeof document === 'undefined') return false;
  const doc = document as WebkitDocument;
  try {
    if (doc.fullscreenElement && typeof doc.exitFullscreen === 'function') {
      await doc.exitFullscreen();
      return !getActiveFullscreenElement();
    }
    if (
      doc.webkitFullscreenElement &&
      typeof doc.webkitExitFullscreen === 'function'
    ) {
      await Promise.resolve(doc.webkitExitFullscreen());
      return !getActiveFullscreenElement();
    }
  } catch {
    return false;
  }
  return false;
}
