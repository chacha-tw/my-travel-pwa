import { registerSW } from 'virtual:pwa-register';

let swRegistration: ServiceWorkerRegistration | null = null;
let initialized = false;

/**
 * Trigger a background Service Worker update check (safe no-op if SW unsupported).
 */
export async function checkForAppUpdate(): Promise<void> {
  if (!swRegistration) return;
  try {
    await swRegistration.update();
  } catch {
    // Ignore offline update check failures
  }
}

/**
 * Register PWA Service Worker with automatic foreground update checks
 * and seamless single-reload when a new version takes control.
 */
export function initPwaAutoUpdate(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  const hadControllerOnLoad = Boolean(
    'serviceWorker' in navigator && navigator.serviceWorker.controller
  );
  let hasReloaded = false;

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      // Only reload when upgrading from an existing SW (avoid double-load on first install)
      if (!hadControllerOnLoad || hasReloaded) return;
      hasReloaded = true;
      window.location.reload();
    });
  }

  registerSW({
    immediate: true,
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;
      swRegistration = registration;

      // Immediately check once on startup
      void registration.update();

      // Re-check whenever user brings installed PWA back to foreground or reconnects
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          void checkForAppUpdate();
        }
      });

      window.addEventListener('online', () => {
        void checkForAppUpdate();
      });
    },
  });
}
