'use client';

import { useEffect } from 'react';

export default function ServiceWorkerRegistrar() {
  useEffect(() => {
    // Signal the boot watchdog (inline script in layout.tsx) that the React
    // app has hydrated. If this never runs, the installed app shows a
    // recovery overlay instead of an eternal splash.
    (window as unknown as { __APP_BOOTED__?: boolean }).__APP_BOOTED__ = true;

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .register('/sw.js', { updateViaCache: 'none' })
        .then((reg) => {
          console.log('SW registered:', reg.scope);
          // Look for a newer service worker periodically while open.
          const interval = setInterval(() => {
            reg.update().catch(() => {});
          }, 30 * 60 * 1000);
          // Do not hold the interval if the page goes away.
          window.addEventListener('pagehide', () => clearInterval(interval), { once: true });
        })
        .catch((err) => {
          console.log('SW registration failed:', err);
        });
    }
  }, []);

  return null;
}
