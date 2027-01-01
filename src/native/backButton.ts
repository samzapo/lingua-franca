import { Capacitor } from '@capacitor/core';
import type { PluginListenerHandle } from '@capacitor/core';

export function isAndroidNative(): boolean {
  try {
    return (
      typeof Capacitor !== 'undefined' &&
      Capacitor.isNativePlatform() &&
      Capacitor.getPlatform() === 'android'
    );
  } catch {
    return false;
  }
}

export function registerBackButtonHandler(handler: () => boolean): () => void {
  if (!isAndroidNative()) {
    return () => undefined;
  }

  let disposed = false;
  let listenerHandle: PluginListenerHandle | null = null;

  void (async () => {
    try {
      const { App } = await import('@capacitor/app');
      const handle = await App.addListener('backButton', () => {
        if (disposed) return;
        let handled = false;
        try {
          handled = handler();
        } catch {
          handled = false;
        }
        if (!handled) {
          void App.minimizeApp().catch(() => App.exitApp());
        }
      });
      if (disposed) {
        await handle.remove();
      } else {
        listenerHandle = handle;
      }
    } catch {
      // Ignore if native App plugin bridge is unavailable.
    }
  })();

  return () => {
    disposed = true;
    const handle = listenerHandle;
    listenerHandle = null;
    if (handle) {
      void handle.remove();
    }
  };
}
