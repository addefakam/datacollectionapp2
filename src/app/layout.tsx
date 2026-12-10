import type { Metadata, Viewport } from "next";
import { Inter, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";
import { AuthWrapper } from "@/components/AuthProvider";
import ServiceWorkerRegistrar from "@/components/ServiceWorkerRegistrar";
import InstallPrompt from "@/components/InstallPrompt";

// Elegant pairing: Plus Jakarta Sans for display headings, Inter for UI/body.
// next/font self-hosts both, so they keep working fully offline (PWA).
const jakarta = Plus_Jakarta_Sans({
  variable: "--font-jakarta",
  subsets: ["latin"],
  display: "swap",
});

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: 'Qorannoo Dhibayyuu / Dhibayyuu Sub-City Data Collection',
  description:
    'Mobile-based data collection platform for Dhibayyuu Sub-City — industry, hotel, health, education and agriculture surveys with live insights.',
  icons: {
    icon: '/icon.png',
    apple: '/icon-512.png',
  },
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'Dhibayyuu',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
  themeColor: '#059669',
};

// Boot watchdog: on some HarmonyOS/Huawei standalone webviews the installed
// app can hang on the launcher splash (HTML loads but hydration never
// completes — hung network, stale chunk, broken display mode). This inline
// script arms 7s after parse: if the React app has not signalled
// window.__APP_BOOTED__ (set by ServiceWorkerRegistrar after hydration), a
// branded recovery overlay appears with Reload / Repair actions. It
// auto-dismisses if the app boots late, and never arms in normal browsers.
const BOOT_WATCHDOG = `
(function () {
  try {
    var standalone = false;
    try {
      standalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
    } catch (e) { standalone = false; }
    if (!standalone) return;
    if (window.__APP_WATCHDOG_DONE__) return;
    window.__APP_WATCHDOG_DONE__ = true;

    var WATCH_MS = 7000;
    var overlay = null;
    var poll = null;

    function removeOverlay() {
      if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
      overlay = null;
      if (poll) { clearInterval(poll); poll = null; }
    }

    function buildOverlay() {
      var el = document.createElement('div');
      el.id = 'pwa-boot-watchdog';
      el.setAttribute('style',
        'position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;' +
        'padding:24px;background:linear-gradient(135deg,#047857,#134e4a);font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;');
      el.innerHTML =
        '<div style="max-width:340px;width:100%;background:#ffffff;border-radius:20px;padding:24px;text-align:center;' +
        'box-shadow:0 24px 60px -12px rgba(0,0,0,0.45);">' +
        '<div style="width:56px;height:56px;margin:0 auto 14px;border-radius:16px;background:linear-gradient(135deg,#059669,#0f766e);' +
        'display:flex;align-items:center;justify-content:center;font-size:26px;color:#fff;font-weight:800;">D</div>' +
        '<p style="margin:0 0 6px;font-size:16px;font-weight:800;color:#0f172a;">App is taking too long to open</p>' +
        '<p style="margin:0 0 4px;font-size:12px;color:#475569;">The app did not finish loading. Tap Reload to try again.</p>' +
        '<p style="margin:0 0 16px;font-size:11px;color:#64748b;">Yoo hin banne, maqaa keessan qabee "Repair &amp; restart" tuqi.</p>' +
        '<button id="pwa-watchdog-reload" style="display:block;width:100%;margin-bottom:10px;padding:12px 16px;border:0;border-radius:12px;' +
        'background:linear-gradient(135deg,#059669,#0f766e);color:#fff;font-size:14px;font-weight:700;">Reload</button>' +
        '<button id="pwa-watchdog-repair" style="display:block;width:100%;padding:12px 16px;border:1px solid #cbd5e1;border-radius:12px;' +
        'background:#fff;color:#0f766e;font-size:13px;font-weight:700;">Repair &amp; restart</button>' +
        '<p id="pwa-watchdog-status" style="margin:10px 0 0;font-size:11px;color:#94a3b8;min-height:14px;"></p>' +
        '</div>';
      return el;
    }

    setTimeout(function () {
      if (window.__APP_BOOTED__) return;
      overlay = buildOverlay();
      document.documentElement.appendChild(overlay);

      var status = document.getElementById('pwa-watchdog-status');
      var reloadBtn = document.getElementById('pwa-watchdog-reload');
      var repairBtn = document.getElementById('pwa-watchdog-repair');
      if (reloadBtn) reloadBtn.addEventListener('click', function () { location.reload(); });
      if (repairBtn)
        repairBtn.addEventListener('click', function () {
          if (status) status.textContent = 'Clearing offline data…';
          var done = function () { location.replace('/'); };
          try {
            if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) {
              navigator.serviceWorker.getRegistrations()
                .then(function (regs) { return Promise.all(regs.map(function (r) { return r.unregister(); })); })
                .then(function () { return caches.keys(); })
                .then(function (keys) { return Promise.all(keys.map(function (k) { return caches.delete(k); })); })
                .then(done, done);
              return;
            }
          } catch (e) { /* fall through */ }
          done();
        });

      // If the app finishes booting late, dismiss the overlay silently.
      poll = setInterval(function () {
        if (window.__APP_BOOTED__) removeOverlay();
      }, 500);
    }, WATCH_MS);
  } catch (e) { /* never block the app because of the watchdog */ }
})();
`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body
        className={`${jakarta.variable} ${inter.variable} antialiased bg-background text-foreground`}
      >
        <AuthWrapper>
          {children}
          <Toaster />
          <ServiceWorkerRegistrar />
          <InstallPrompt />
          <script dangerouslySetInnerHTML={{ __html: BOOT_WATCHDOG }} />
        </AuthWrapper>
      </body>
    </html>
  );
}
