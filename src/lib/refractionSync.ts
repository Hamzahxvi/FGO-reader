declare global {
  interface Window {
    LiquidGlassRefraction?: {
      refresh: () => void;
      supported: () => boolean;
      modeOf: (el: Element) => string | null;
    };
  }
}

let observerStarted = false;
let pendingFrame = 0;

export function scheduleRefractionRefresh(): void {
  if (pendingFrame) return;
  pendingFrame = window.requestAnimationFrame(() => {
    pendingFrame = 0;
    window.LiquidGlassRefraction?.refresh();
  });
}

/**
 * Watches DOM additions/removals so dynamically mounted React [data-refract]
 * elements (modals, floating capsules, reader HUD) always receive live Liquid
 * Glass rim refraction in Android WebView / Chromium.
 */
export function initRefractionObserver(): void {
  if (observerStarted || typeof MutationObserver === 'undefined') return;
  observerStarted = true;

  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      if (m.addedNodes.length > 0) {
        scheduleRefractionRefresh();
        return;
      }
    }
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true,
  });

  window.addEventListener('resize', scheduleRefractionRefresh, { passive: true });
  scheduleRefractionRefresh();
}
