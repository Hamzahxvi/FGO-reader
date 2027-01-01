declare global {
  interface Window {
    LiquidGlassRefraction?: {
      refresh: () => void;
      supported: () => boolean;
      modeOf: (el: Element) => string | null;
    };
  }
}

let resizeListenerAttached = false;
let resizeTimer = 0;

/**
 * Explicitly refreshes Liquid Glass refraction only when glass chrome mounts
 * or the window resizes — never on dialogue text ticks or line advances.
 */
export function refreshLiquidGlass(): void {
  window.requestAnimationFrame(() => {
    window.LiquidGlassRefraction?.refresh();
  });
}

export function initRefractionObserver(): void {
  if (resizeListenerAttached) return;
  resizeListenerAttached = true;

  window.addEventListener(
    'resize',
    () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(refreshLiquidGlass, 180);
    },
    { passive: true }
  );

  refreshLiquidGlass();
}
