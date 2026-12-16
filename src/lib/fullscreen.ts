/** Full screen for the presentation. Escape is held by the page where the browser allows it, so it closes dialogs rather than leaving full screen. */

interface KeyboardLock {
  lock?: (keys?: string[]) => Promise<void>;
  unlock?: () => void;
}

export async function toggleFullscreen() {
  const keyboard = (navigator as Navigator & { keyboard?: KeyboardLock }).keyboard;
  try {
    if (document.fullscreenElement) {
      keyboard?.unlock?.();
      await document.exitFullscreen();
      return;
    }
    await document.documentElement.requestFullscreen({ navigationUI: "hide" });
    await keyboard?.lock?.(["Escape"]).catch(() => undefined);
  } catch {
    /* Full screen refused (for example inside a frame): the page simply stays as it is. */
  }
}
