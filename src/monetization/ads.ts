import { Capacitor } from '@capacitor/core';
import type { PluginListenerHandle } from '@capacitor/core';

/**
 * Master switch for ad serving. Kept false by default so the reading
 * experience stays completely ad-free until intentionally enabled.
 */
export const ADS_ENABLED = false;

/**
 * Official Google AdMob test banner ad unit ID (Android).
 * TODO: Replace with a real production ad unit ID only after policy review
 * and before enabling live ad serving.
 */
const TEST_BANNER_AD_UNIT_ID = 'ca-app-pub-3940256099942544/6300978111';

export type AdsMode = 'off' | 'library-only' | 'always';

export interface AdsState {
  enabled: boolean;
  initialized: boolean;
  canRequestAds: boolean;
  privacyOptionsRequired: boolean;
  bannerVisible: boolean;
  bannerHeightPx: number;
  testing: boolean;
  mode: AdsMode;
}

type AdsListener = (state: AdsState) => void;

const listeners = new Set<AdsListener>();

let state: AdsState = {
  enabled: ADS_ENABLED,
  initialized: false,
  canRequestAds: false,
  privacyOptionsRequired: false,
  bannerVisible: false,
  bannerHeightPx: 0,
  testing: true,
  mode: ADS_ENABLED ? 'library-only' : 'off',
};

let initPromise: Promise<AdsState> | null = null;
let listenersAttached = false;
let bannerCreated = false;
let bannerShowing = false;
let lastReportedBannerHeightPx = 0;
let bannerHandles: PluginListenerHandle[] = [];

function isNative(): boolean {
  try {
    return typeof Capacitor !== 'undefined' && Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

function cloneState(): AdsState {
  return { ...state };
}

function updateState(patch: Partial<AdsState>): AdsState {
  state = { ...state, ...patch };
  const snapshot = cloneState();
  for (const fn of listeners) {
    try {
      fn(snapshot);
    } catch {
      // Never let one subscriber break state updates.
    }
  }
  return snapshot;
}

function readBottomSafeAreaInsetPx(): number {
  if (typeof document === 'undefined' || !document.body) return 0;
  try {
    const probe = document.createElement('div');
    probe.style.position = 'fixed';
    probe.style.bottom = '0';
    probe.style.left = '0';
    probe.style.width = '0';
    probe.style.height = 'env(safe-area-inset-bottom, 0px)';
    probe.style.visibility = 'hidden';
    probe.style.pointerEvents = 'none';
    document.body.appendChild(probe);
    const height = Math.max(0, Math.round(probe.getBoundingClientRect().height));
    probe.remove();
    return Number.isFinite(height) ? height : 0;
  } catch {
    return 0;
  }
}

export function onAdsStateChange(fn: (state: AdsState) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function getAdsState(): AdsState {
  return cloneState();
}

export function initAdsAndConsent(): Promise<AdsState> {
  if (!ADS_ENABLED || !isNative()) {
    return Promise.resolve(cloneState());
  }
  if (state.initialized) {
    return Promise.resolve(cloneState());
  }
  if (initPromise) {
    return initPromise;
  }

  initPromise = (async () => {
    try {
      const {
        AdMob,
        AdmobConsentStatus,
        BannerAdPluginEvents,
      } = await import('@capacitor-community/admob');

      let consentInfo = await AdMob.requestConsentInfo();

      if (
        consentInfo.isConsentFormAvailable &&
        consentInfo.status === AdmobConsentStatus.REQUIRED
      ) {
        consentInfo = await AdMob.showConsentForm();
      }

      const privacyOptionsRequired =
        consentInfo.privacyOptionsRequirementStatus === 'REQUIRED';

      if (!consentInfo.canRequestAds) {
        return updateState({
          canRequestAds: false,
          privacyOptionsRequired,
        });
      }

      await AdMob.initialize({
        initializeForTesting: true,
      });

      if (!listenersAttached) {
        listenersAttached = true;
        const sizeHandle = await AdMob.addListener(
          BannerAdPluginEvents.SizeChanged,
          (info) => {
            const height = Math.max(0, Math.round(info.height || 0));
            if (height > 0) {
              lastReportedBannerHeightPx = height;
              if (state.bannerVisible || bannerShowing) {
                updateState({ bannerHeightPx: height });
              }
            } else if (!state.bannerVisible && !bannerShowing) {
              updateState({ bannerHeightPx: 0 });
            }
          }
        );
        const failHandle = await AdMob.addListener(
          BannerAdPluginEvents.FailedToLoad,
          () => {
            bannerShowing = false;
            lastReportedBannerHeightPx = 0;
            updateState({ bannerVisible: false, bannerHeightPx: 0 });
          }
        );
        bannerHandles = [sizeHandle, failHandle];
        void bannerHandles;
      }

      return updateState({
        initialized: true,
        canRequestAds: true,
        privacyOptionsRequired,
        testing: true,
      });
    } catch {
      return updateState({
        initialized: false,
        canRequestAds: false,
        bannerVisible: false,
        bannerHeightPx: 0,
      });
    } finally {
      initPromise = null;
    }
  })();

  return initPromise;
}

export async function showBottomBanner(): Promise<boolean> {
  if (!ADS_ENABLED || !isNative()) {
    return false;
  }
  if (!state.initialized) {
    await initAdsAndConsent();
  }
  if (!state.initialized || !state.canRequestAds) {
    return false;
  }
  if (state.bannerVisible) {
    return true;
  }

  bannerShowing = true;
  try {
    const { AdMob, BannerAdPosition, BannerAdSize } = await import(
      '@capacitor-community/admob'
    );

    if (bannerCreated) {
      await AdMob.resumeBanner();
      const size = await AdMob.getBannerSize().catch(() => ({ width: 0, height: 0 }));
      const resolvedHeight = Math.max(
        lastReportedBannerHeightPx,
        Math.round(size.height || 0)
      );
      updateState({
        bannerVisible: true,
        bannerHeightPx: resolvedHeight,
      });
      return true;
    }

    const margin = readBottomSafeAreaInsetPx();
    await AdMob.showBanner({
      adId: TEST_BANNER_AD_UNIT_ID,
      adSize: BannerAdSize.ADAPTIVE_BANNER,
      position: BannerAdPosition.BOTTOM_CENTER,
      margin,
      isTesting: true,
    });
    bannerCreated = true;

    const adaptive = await AdMob.getAdaptiveBannerSize().catch(() => ({
      width: 0,
      height: 0,
    }));
    const resolvedHeight = Math.max(
      lastReportedBannerHeightPx,
      Math.round(adaptive.height || 0)
    );
    updateState({
      bannerVisible: true,
      bannerHeightPx: resolvedHeight,
    });
    return true;
  } catch {
    bannerCreated = false;
    lastReportedBannerHeightPx = 0;
    updateState({ bannerVisible: false, bannerHeightPx: 0 });
    return false;
  } finally {
    bannerShowing = false;
  }
}

export async function hideBottomBanner(): Promise<void> {
  if (!ADS_ENABLED || !isNative()) {
    return;
  }
  if (!bannerCreated && !state.bannerVisible) {
    return;
  }
  bannerShowing = false;
  try {
    const { AdMob } = await import('@capacitor-community/admob');
    await AdMob.hideBanner();
  } catch {
    // Ignore hide failures on torn-down native views.
  } finally {
    updateState({ bannerVisible: false, bannerHeightPx: 0 });
  }
}

export async function showPrivacyOptions(): Promise<void> {
  if (!ADS_ENABLED || !isNative()) {
    return;
  }
  try {
    const { AdMob } = await import('@capacitor-community/admob');
    await AdMob.showPrivacyOptionsForm();
    const consentInfo = await AdMob.requestConsentInfo();
    updateState({
      canRequestAds: consentInfo.canRequestAds,
      privacyOptionsRequired:
        consentInfo.privacyOptionsRequirementStatus === 'REQUIRED',
    });
  } catch {
    // Privacy options form is unavailable outside eligible regions or before UMP setup.
  }
}
