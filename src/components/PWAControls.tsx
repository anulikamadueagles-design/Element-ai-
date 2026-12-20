import React, { useEffect, useState } from "react";
import { Download, Smartphone, WifiOff, X } from "lucide-react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(isStandalone);

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const handleInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    window.addEventListener("appinstalled", handleInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
      window.removeEventListener("appinstalled", handleInstalled);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === "accepted") {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return {
    isInstallable: !!deferredPrompt,
    isInstalled,
    isIOS,
    install,
  };
}

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== "undefined" ? navigator.onLine : true
  );

  useEffect(() => {
    const on = () => setIsOnline(true);
    const off = () => setIsOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);

  return isOnline;
}

export const PWAInstallButton: React.FC<{ variant?: "header" | "card" }> = ({ variant = "header" }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    if (variant === "card") {
      return (
        <div className="flex items-center gap-2 text-xs text-emerald-600 dark:text-emerald-400">
          <Smartphone className="h-4 w-4" />
          <span>Installed on this device as an app.</span>
        </div>
      );
    }
    return null;
  }

  if (variant === "card") {
    return (
      <>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <p className="text-sm font-medium text-[#2c2620] dark:text-neutral-100">Install ULTIMATE AI on your device</p>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">Launch full-screen from your home screen with offline shell caching.</p>
          </div>
          <button
            type="button"
            onClick={() => (isInstallable ? install() : setShowGuide(true))}
            className="inline-flex items-center gap-2 rounded-lg bg-accent-solid px-4 py-2 text-xs font-medium transition-opacity hover:opacity-95 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            {isInstallable ? "Install App" : "How to Install"}
          </button>
        </div>
        {showGuide && <InstallGuideModal isIOS={isIOS} onClose={() => setShowGuide(false)} />}
      </>
    );
  }

  if (!isInstallable && !isIOS) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => (isInstallable ? install() : setShowGuide(true))}
        title="Install ULTIMATE AI App"
        className="inline-flex items-center gap-1.5 rounded-lg bg-accent-soft border border-accent px-2.5 py-1.5 text-xs font-medium text-accent transition-colors whitespace-nowrap shrink-0 min-h-[36px]"
      >
        <Download className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">Install</span>
      </button>
      {showGuide && <InstallGuideModal isIOS={isIOS} onClose={() => setShowGuide(false)} />}
    </>
  );
};

const InstallGuideModal: React.FC<{ isIOS: boolean; onClose: () => void }> = ({ isIOS, onClose }) => (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4" onClick={onClose}>
    <div
      onClick={(e) => e.stopPropagation()}
      className="w-full max-w-sm rounded-2xl border border-[#e8decb] dark:border-white/10 bg-[#faf9f6] dark:bg-[#12141c] p-5 shadow-2xl space-y-3"
    >
      <div className="flex items-center justify-between">
        <h3 className="font-display text-base font-semibold text-[#2c2620] dark:text-neutral-100">
          {isIOS ? "Install on iPhone / iPad" : "Install ULTIMATE AI"}
        </h3>
        <button type="button" onClick={onClose} className="p-1 text-neutral-400 hover:text-neutral-200">
          <X className="h-4 w-4" />
        </button>
      </div>
      {isIOS ? (
        <ol className="text-sm text-neutral-600 dark:text-neutral-300 space-y-2 list-decimal ml-4">
          <li>Tap the <strong>Share</strong> icon in Safari&apos;s toolbar.</li>
          <li>Scroll down and choose <strong>Add to Home Screen</strong>.</li>
          <li>Tap <strong>Add</strong> to launch ULTIMATE AI full-screen.</li>
        </ol>
      ) : (
        <ol className="text-sm text-neutral-600 dark:text-neutral-300 space-y-2 list-decimal ml-4">
          <li>Open your browser menu (three dots in Chrome or Edge).</li>
          <li>Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.</li>
          <li>Confirm to launch ULTIMATE AI like a native app.</li>
        </ol>
      )}
      <button
        type="button"
        onClick={onClose}
        className="w-full rounded-lg bg-accent-solid py-2 text-xs font-medium mt-2"
      >
        Got it
      </button>
    </div>
  </div>
);

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg border border-amber-500/40 bg-[#12141c]/95 px-3 py-2 text-xs font-medium text-amber-300 shadow-lg backdrop-blur-md">
      <WifiOff className="h-3.5 w-3.5 shrink-0" />
      <span>Offline mode — cached shell active</span>
    </div>
  );
};
