import {useState} from 'react';
import {Download, Share, Smartphone, WifiOff, X} from 'lucide-react';
import {BRAND_LOGO, BRAND_NAME} from '../data/catalog';
import {useOnlineStatus, usePWAInstall} from '../hooks/usePWAInstall';

function InstallInstructionsModal({
  isOpen,
  isIOS,
  isAndroid,
  onClose,
}: {
  isOpen: boolean;
  isIOS: boolean;
  isAndroid: boolean;
  onClose: () => void;
}) {
  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pwa-install-guide-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#3C1E0E]/45 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-[#FFFBF9] border border-[#DFC1B4] p-6 sm:p-7 shadow-2xl space-y-5"
      >
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-[#E4C8BC]">
          <div className="flex items-center gap-3">
            <img
              src={BRAND_LOGO}
              alt={BRAND_NAME}
              className="w-11 h-11 rounded-full object-cover border border-[#D4A67C]"
            />
            <div>
              <p className="font-display italic text-xs text-[#8C5A2B]">Install Web App</p>
              <h2
                id="pwa-install-guide-title"
                className="font-display text-2xl font-medium text-[#522B14]"
              >
                Install {BRAND_NAME}
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close install instructions"
            className="w-9 h-9 flex items-center justify-center border border-[#DFC1B4] text-[#522B14] hover:border-[#8C5A2B] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-[#6E4934] leading-relaxed">
          Add {BRAND_NAME} to your home screen or desktop for instant loading, offline catalogue
          browsing, and live new-jewellery alerts.
        </p>

        {isIOS ? (
          <ol className="space-y-2.5 text-xs text-[#522B14] bg-[#FDF5F2] border border-[#E4C8BC] p-4">
            <li className="flex items-start gap-2.5">
              <span className="font-semibold text-[#8C5A2B]">1.</span>
              <span>
                Tap the <Share className="w-3.5 h-3.5 inline mx-0.5 text-[#8C5A2B]" />{' '}
                <strong>Share</strong> button in the Safari toolbar.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="font-semibold text-[#8C5A2B]">2.</span>
              <span>
                Scroll down and tap <strong>Add to Home Screen</strong>, then tap{' '}
                <strong>Add</strong>.
              </span>
            </li>
          </ol>
        ) : isAndroid ? (
          <ol className="space-y-2.5 text-xs text-[#522B14] bg-[#FDF5F2] border border-[#E4C8BC] p-4">
            <li className="flex items-start gap-2.5">
              <span className="font-semibold text-[#8C5A2B]">1.</span>
              <span>
                Tap the browser menu <strong>(⋮)</strong> in the top-right corner of Chrome.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="font-semibold text-[#8C5A2B]">2.</span>
              <span>
                Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.
              </span>
            </li>
          </ol>
        ) : (
          <ol className="space-y-2.5 text-xs text-[#522B14] bg-[#FDF5F2] border border-[#E4C8BC] p-4">
            <li className="flex items-start gap-2.5">
              <span className="font-semibold text-[#8C5A2B]">1.</span>
              <span>
                Look for the <strong>Install {BRAND_NAME}</strong> icon in your browser&apos;s
                address bar, or open the browser menu <strong>(⋮)</strong>.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="font-semibold text-[#8C5A2B]">2.</span>
              <span>
                Choose <strong>Install {BRAND_NAME}</strong> (or{' '}
                <strong>Save &amp; Share → Install page as app</strong>) to launch it in its own
                window.
              </span>
            </li>
          </ol>
        )}

        <button
          type="button"
          onClick={onClose}
          className="w-full min-h-[42px] px-4 py-2 text-xs font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] cursor-pointer"
        >
          Got It
        </button>
      </div>
    </div>
  );
}

export function PWAInstallButton() {
  const {isInstallable, isInstalled, isIOS, isAndroid, install} = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const outcome = await install();
      if (outcome !== 'unavailable') return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        title={`Install ${BRAND_NAME} App`}
        className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-2 text-xs font-medium border border-[#DFC1B4] bg-[#FDF5F2] text-[#522B14] hover:border-[#8C5A2B] hover:text-[#8C5A2B] transition-colors duration-200 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#B6824B] focus-visible:outline-offset-2"
      >
        <Download className="w-3.5 h-3.5 text-[#8C5A2B] shrink-0" aria-hidden="true" />
        <span className="hidden sm:inline">Install App</span>
        <span className="sm:hidden">Install</span>
      </button>

      <InstallInstructionsModal
        isOpen={showGuide}
        isIOS={isIOS}
        isAndroid={isAndroid}
        onClose={() => setShowGuide(false)}
      />
    </>
  );
}

export function PWAInstallBanner() {
  const {isInstallable, isInstalled, isIOS, isAndroid, isBannerDismissed, dismissBanner, install} =
    usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled || isBannerDismissed) {
    return null;
  }

  const handleInstallClick = async () => {
    if (isInstallable) {
      const outcome = await install();
      if (outcome === 'accepted') return;
      if (outcome === 'dismissed') return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <aside
        aria-label={`Install ${BRAND_NAME} App`}
        className="fixed bottom-4 left-4 right-4 sm:left-6 sm:right-auto sm:max-w-md z-40 bg-[#FFFBF9] border border-[#B6824B] p-4 shadow-xl flex items-center justify-between gap-4"
      >
        <div className="flex items-center gap-3 min-w-0">
          <img
            src={BRAND_LOGO}
            alt={BRAND_NAME}
            className="w-11 h-11 rounded-full object-cover border border-[#D4A67C] shrink-0"
          />
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#522B14] flex items-center gap-1.5">
              <Smartphone className="w-3.5 h-3.5 text-[#8C5A2B] shrink-0" aria-hidden="true" />
              <span>Install {BRAND_NAME} App</span>
            </p>
            <p className="text-[11px] text-[#78523B] leading-snug mt-0.5">
              Fast one-tap access, offline browsing &amp; instant new-jewellery alerts.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleInstallClick}
            className="min-h-[36px] px-3.5 py-1.5 text-xs font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] cursor-pointer whitespace-nowrap"
          >
            Install
          </button>
          <button
            type="button"
            onClick={dismissBanner}
            aria-label="Dismiss install prompt"
            className="w-8 h-8 inline-flex items-center justify-center text-[#78523B] hover:text-[#522B14] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </aside>

      <InstallInstructionsModal
        isOpen={showGuide}
        isIOS={isIOS}
        isAndroid={isAndroid}
        onClose={() => setShowGuide(false)}
      />
    </>
  );
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-4 left-4 z-50 flex items-center gap-2 bg-[#5A3118] text-[#FFFBF9] border border-[#D4A67C] px-3.5 py-2 text-xs shadow-lg"
    >
      <WifiOff className="w-3.5 h-3.5 text-[#F5DCD2]" aria-hidden="true" />
      <span>Offline Mode — Showing saved catalogue</span>
    </div>
  );
}
