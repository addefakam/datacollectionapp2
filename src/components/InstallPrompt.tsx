'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Check,
  Download,
  Info,
  Menu,
  Plus,
  Share,
  Smartphone,
  X,
} from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

type Platform = 'huawei' | 'ios' | 'android' | 'desktop' | 'unknown';

const STORE_KEY = 'pwa-install-state';
const SNOOZE_MS = 3 * 24 * 60 * 60 * 1000; // ask again after 3 days

function readState(): { dismissedAt?: number; installed?: boolean } {
  try {
    return JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
  } catch {
    return {};
  }
}

function writeState(patch: Record<string, unknown>) {
  try {
    localStorage.setItem(
      STORE_KEY,
      JSON.stringify({ ...readState(), ...patch })
    );
  } catch {
    /* private mode — ignore */
  }
}

function snoozed(): boolean {
  const s = readState();
  return !!s.installed || Date.now() - (s.dismissedAt || 0) < SNOOZE_MS;
}

function detectPlatform(): Platform {
  if (typeof navigator === 'undefined') return 'unknown';
  const ua = navigator.userAgent || '';
  const nav = navigator as Navigator & {
    userAgentData?: { brands?: { brand?: string }[] };
    standalone?: boolean;
  };
  const brands = nav.userAgentData?.brands?.map((b) => b.brand || '').join(' ') || '';
  const hay = `${ua} ${brands}`;
  // iPadOS 13+ masquerades as desktop Safari/Macintosh
  if (/iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && 'ontouchend' in document)) {
    return 'ios';
  }
  // Huawei Browser, HMS, HarmonyOS (incl. HarmonyOS NEXT / ArkWeb), Honor
  if (/HuaweiBrowser|HMSCore|HarmonyOS|OpenHarmony|Huawei|HONOR/i.test(hay)) {
    return 'huawei';
  }
  if (/Android|Mobi|Tablet/i.test(ua)) return 'android';
  return 'desktop';
}

const DEVICE_LABEL: Record<Platform, string> = {
  huawei: 'Huawei / HarmonyOS',
  ios: 'iPhone / iPad',
  android: 'Android',
  desktop: 'Desktop',
  unknown: 'Your device',
};

export default function InstallPrompt() {
  const bipRef = useRef<BeforeInstallPromptEvent | null>(null);
  const [hasBip, setHasBip] = useState(false);
  const [showBanner, setShowBanner] = useState(false);
  const [isInstalled, setIsInstalled] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);

  useEffect(() => {
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: minimal-ui)').matches ||
      window.matchMedia('(display-mode: window-controls-overlay)').matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;

    if (standalone || readState().installed) {
      setIsInstalled(true);
      return;
    }

    const onBip = (e: Event) => {
      e.preventDefault();
      bipRef.current = e as BeforeInstallPromptEvent;
      setHasBip(true);
      if (!snoozed()) setShowBanner(true);
    };
    window.addEventListener('beforeinstallprompt', onBip);

    const onInstalled = () => {
      writeState({ installed: true });
      setIsInstalled(true);
      setShowBanner(false);
      setHelpOpen(false);
    };
    window.addEventListener('appinstalled', onInstalled);

    // Browsers that never fire beforeinstallprompt (Huawei Browser,
    // iOS Safari, Firefox, Opera) still deserve an install path —
    // surface the banner with manual "how to install" steps instead.
    const t = setTimeout(() => {
      if (!bipRef.current && !snoozed()) setShowBanner(true);
    }, 3500);

    return () => {
      window.removeEventListener('beforeinstallprompt', onBip);
      window.removeEventListener('appinstalled', onInstalled);
      clearTimeout(t);
    };
  }, []);

  const dismiss = () => {
    setShowBanner(false);
    writeState({ dismissedAt: Date.now() });
  };

  const handlePrimary = async () => {
    const p = bipRef.current;
    if (!p) {
      // No native prompt on this browser (Huawei, iOS, Firefox…) —
      // guide the user through the manual menu steps.
      setShowBanner(false);
      writeState({ dismissedAt: Date.now() });
      setHelpOpen(true);
      return;
    }
    try {
      await p.prompt();
      const { outcome } = await p.userChoice;
      if (outcome === 'accepted') {
        setShowBanner(false);
        writeState({ dismissedAt: Date.now() });
      } else {
        // User cancelled the native dialog — offer manual steps instead.
        setShowBanner(false);
        writeState({ dismissedAt: Date.now() });
        setHelpOpen(true);
      }
    } catch {
      // prompt() throws on browsers with broken PWA support (Huawei,
      // older Chromium forks) — fall back to the manual guide.
      bipRef.current = null;
      setHasBip(false);
      setShowBanner(false);
      writeState({ dismissedAt: Date.now() });
      setHelpOpen(true);
    }
  };

  // NOTE: only bail on installed — the help dialog must stay mounted even
  // when the banner is hidden, otherwise "How to install" would show nothing
  // (the reported Huawei bug: prompt came, nothing installed, no guidance).
  if (isInstalled) return null;

  const steps: { icon: React.ReactNode; text: string }[] = (() => {
    switch (detectPlatform()) {
      case 'huawei':
        return [
          {
            icon: <Menu className="h-4 w-4" />,
            text: 'Tap the menu button ( ⋮ or ☰ ) on the browser\u2019s bottom bar',
          },
          {
            icon: <Plus className="h-4 w-4" />,
            text: 'Tap \u201CAdd to home page\u201D (or \u201CSave to home screen\u201D)',
          },
          {
            icon: <Check className="h-4 w-4" />,
            text: 'Confirm \u201CAdd\u201D \u2014 the Dhibayyuu icon appears on your home screen',
          },
        ];
      case 'ios':
        return [
          {
            icon: <Share className="h-4 w-4" />,
            text: 'Tap the Share icon ( ⬆ ) at the bottom of Safari',
          },
          {
            icon: <Plus className="h-4 w-4" />,
            text: 'Scroll down and tap \u201CAdd to Home Screen\u201D',
          },
          {
            icon: <Check className="h-4 w-4" />,
            text: 'Tap \u201CAdd\u201D to finish',
          },
        ];
      case 'android':
        return [
          {
            icon: <Menu className="h-4 w-4" />,
            text: 'Tap the ⋮ menu in your browser',
          },
          {
            icon: <Plus className="h-4 w-4" />,
            text: 'Tap \u201CInstall app\u201D or \u201CAdd to Home screen\u201D',
          },
          {
            icon: <Check className="h-4 w-4" />,
            text: 'Confirm and the app icon is added',
          },
        ];
      default:
        return [
          {
            icon: <Download className="h-4 w-4" />,
            text: 'Click the install icon ( ⊕ ) in the address bar, or open the ⋮ menu and choose \u201CInstall app\u201D',
          },
          {
            icon: <Check className="h-4 w-4" />,
            text: 'Confirm to install the app',
          },
        ];
    }
  })();

  const platform = detectPlatform();
  const huaweiNote = platform === 'huawei';

  return (
    <>
      {showBanner && (
      <div className="fixed bottom-16 left-3 right-3 z-50 mx-auto max-w-2xl sm:bottom-20 sm:left-4 sm:right-4">
        <div className="rounded-xl border-2 border-emerald-500 bg-white p-3 shadow-lg sm:p-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100">
              <Download className="h-5 w-5 text-emerald-600" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-emerald-800">App-ka Install Goofa!</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {hasBip
                  ? 'Install the app for faster access and offline use'
                  : 'One quick manual step adds the app to your home screen'}
              </p>
              <div className="mt-2 flex gap-2">
                <Button
                  size="sm"
                  className="h-8 bg-emerald-600 text-xs hover:bg-emerald-700"
                  onClick={handlePrimary}
                >
                  {hasBip ? 'Install' : 'How to install'}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-8 text-xs text-muted-foreground"
                  onClick={dismiss}
                >
                  Not now
                </Button>
              </div>
            </div>
            <button
              onClick={dismiss}
              className="shrink-0 rounded-full p-1 text-muted-foreground hover:bg-gray-100"
              aria-label="Dismiss install prompt"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
      )}

      <Dialog open={helpOpen} onOpenChange={setHelpOpen}>
        <DialogContent className="max-h-[85dvh] max-w-md overflow-y-auto rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-emerald-800">
              <Smartphone className="h-5 w-5" />
              Install on {DEVICE_LABEL[platform]}
            </DialogTitle>
            <DialogDescription>
              {huaweiNote
                ? 'Huawei browsers on HarmonyOS do not support one-tap install — add the app from the browser menu (takes ~20 seconds):'
                : 'Follow these quick steps to add Dhibayyuu to your home screen:'}
            </DialogDescription>
          </DialogHeader>
          <ol className="space-y-3">
            {steps.map((s, i) => (
              <li key={i} className="flex items-start gap-3">
                <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-xs font-bold text-emerald-700">
                  {i + 1}
                </span>
                <span className="flex-1 text-sm leading-5 text-foreground">{s.text}</span>
                <span className="mt-1 text-emerald-600">{s.icon}</span>
              </li>
            ))}
          </ol>
          {huaweiNote && (
            <div className="flex items-start gap-2 rounded-lg border border-sky-200 bg-sky-50 p-3">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
              <p className="text-xs leading-5 text-sky-800">
                Tip: if Google Chrome is installed on this phone, open this site in
                Chrome and tap <b>Install</b> — Chrome gives the full standalone
                app experience with offline support. The shortcut added by Huawei
                Browser opens the same app full-screen.
              </p>
            </div>
          )}
          <Button
            className="w-full bg-emerald-600 hover:bg-emerald-700"
            onClick={() => setHelpOpen(false)}
          >
            Got it
          </Button>
        </DialogContent>
      </Dialog>
    </>
  );
}
