/**
 * PadelMatch - Dual Screen Wake Lock Service (Native WakeLock API + iOS Safari Video NoSleep Fallback)
 *
 * Guarantees the iPhone / Android screen NEVER locks due to inactivity while on the court door,
 * preventing iOS from suspending Safari, Web Speech TTS, or the Smartwatch MediaSession.
 */

// Tiny valid MP4 video base64 for iOS Safari NoSleep fallback (works even in iOS Low Power Mode)
const NOSLEEP_MP4_DATA_URI =
  'data:video/mp4;base64,AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAAIZnJlZQAAAu1tZGF0AAACrgYF//+q3EXpvebZSLeWLNgg2SPu73gyNjQgLSBjb3JlIDE0OCByMjc5NSA2YThhOWI2IC0gSC4yNjQvTVBFRy00 AVCIGNvZGVjIC0gQ29weXJpZ2h0IDIwMDMtMjAxNyAtIGh0dHA6Ly93d3cudmlkZW9sYW4ub3JnL3gyNjQuaHRtbCAtIG9wdGlvbnM6IGNhYmFjPTEgcmVmPTMgZGVibG9jaz0xOjA6MCBhbmFseXNlPTB4MzoweDExMyBtZT1oZXggc3VibWU9NyBwcyk9MSBwc3lfcmQ9MS4wMDowLjAwIG1peGVkX3JlZj0xIG1lX3JhbmdlPTE2IGNocm9tYV9tZT0xIHRyZWxsaXM9MSA4eDhkY3Q9MSBjcW09MCBkZWFkem9uZT0yMSwxMSBmYXN0X3Bza2lwPTEgY2hyb21hX3FwX29mZnNldD0tMiB0aHJlYWRzPTYgbG9va2FoZWFkX3RocmVhZHM9MSBzbGljZWRfdGhyZWFkcz0wIG5yPTAgZGVjaW1hdGU9MSBpbnRlcmxhY2VkPTAgYmx1cmF5X2NvbXBhdD0wIGNvbnN0cmFpbmVkX2ludHJhPTAgYmZyYW1lcz0zIGJfHlyaW1pZD0yIGJfYWRhcHQ9MSBiX2JpYXM9MCBkaXJlY3Q9MSB3ZWlnaHRiPTEgb3Blbl9nb3A9MCB3ZWlnaHRwPTIga2V5aW50PTI1MCBrZXlpbnRfbWluPTI1IHNjZW5lY3V0PTQwIGludHJhX3JlZnJlc2g9MCByY19sb29rYWhlYWQ9NDAgcmM9Y3JmIG1idHJlZT0xIGNyZj0yMy4wIHFjb21wPTAuNjAgcXBtaW49MCBxcG1heD02OSBxcHN0ZXA9NCB2YnZfbWF4cmF0ZT0xNTAwIHZidl9idWZzaXplPTMwMDAgY3JmX21heD0wLjAgbmFsX2hyZD1ub25lIGZpbGxlcj0wIGlwX3JhdGlvPTEuNDAgYXE9MToxLjAw ';

class WakeLockService {
  private sentinel: WakeLockSentinel | null = null;
  private isRequested: boolean = false;
  private noSleepVideo: HTMLVideoElement | null = null;
  private listenersBound: boolean = false;

  constructor() {
    this.setupGlobalListeners();
  }

  private setupGlobalListeners() {
    if (typeof window === 'undefined' || typeof document === 'undefined' || this.listenersBound) return;
    this.listenersBound = true;

    // 1. Re-acquire lock whenever user switches back to the app tab or unlocks screen
    document.addEventListener('visibilitychange', () => {
      if (this.isRequested && document.visibilityState === 'visible') {
        this.acquireNativeLock();
        this.playNoSleepVideo();
      }
    });

    // 2. iOS Safari requires a direct user gesture (touchstart / click) to grant WakeLock & video playback
    const onUserGesture = () => {
      if (this.isRequested) {
        if (!this.sentinel) {
          this.acquireNativeLock();
        }
        this.playNoSleepVideo();
      }
    };

    window.addEventListener('touchstart', onUserGesture, { passive: true });
    window.addEventListener('click', onUserGesture, { passive: true });
  }

  private initNoSleepVideo() {
    if (typeof document === 'undefined' || this.noSleepVideo) return;
    try {
      const video = document.createElement('video');
      video.setAttribute('playsinline', '');
      video.setAttribute('webkit-playsinline', '');
      video.setAttribute('muted', '');
      video.muted = true;
      video.loop = true;
      video.src = NOSLEEP_MP4_DATA_URI;
      video.style.position = 'fixed';
      video.style.width = '1px';
      video.style.height = '1px';
      video.style.bottom = '0';
      video.style.right = '0';
      video.style.opacity = '0.01';
      video.style.pointerEvents = 'none';
      video.style.zIndex = '-1';
      document.body.appendChild(video);
      this.noSleepVideo = video;
    } catch {
      // ignore
    }
  }

  private playNoSleepVideo() {
    if (!this.noSleepVideo) {
      this.initNoSleepVideo();
    }
    if (this.noSleepVideo && this.noSleepVideo.paused) {
      this.noSleepVideo.play().catch(() => {});
    }
  }

  private async acquireNativeLock(): Promise<boolean> {
    if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) {
      return false;
    }
    if (this.sentinel) return true;

    try {
      this.sentinel = await navigator.wakeLock.request('screen');
      this.sentinel.addEventListener('release', () => {
        this.sentinel = null;
        if (this.isRequested && typeof document !== 'undefined' && document.visibilityState === 'visible') {
          this.acquireNativeLock();
        }
      });
      return true;
    } catch {
      return false;
    }
  }

  public async requestLock(): Promise<boolean> {
    this.isRequested = true;
    this.setupGlobalListeners();
    this.playNoSleepVideo();
    return this.acquireNativeLock();
  }

  public releaseLock() {
    this.isRequested = false;
    if (this.sentinel) {
      this.sentinel.release().catch(() => {});
      this.sentinel = null;
    }
    if (this.noSleepVideo && !this.noSleepVideo.paused) {
      try {
        this.noSleepVideo.pause();
      } catch {
        // ignore
      }
    }
  }

  public isLocked(): boolean {
    return this.sentinel !== null || !!(this.noSleepVideo && !this.noSleepVideo.paused);
  }
}

export const wakeLockService = new WakeLockService();
