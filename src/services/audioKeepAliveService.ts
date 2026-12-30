/**
 * PadelMatch - Independent Bluetooth Audio Keep-Alive Service (30Hz Carrier)
 *
 * Maintains an imperceptible sub-audible 30Hz Web Audio carrier (gain 0.0008)
 * so Bluetooth A2DP speakers on the court never enter power-save standby
 * and never clip the first second of TTS referee announcements.
 *
 * Completely decoupled from navigator.mediaSession (does not hijack lock-screen
 * or smartwatch media controls).
 */

import { ttsService } from './ttsService';
import { FEATURE_FLAGS } from '../config/featureFlags';

class AudioKeepAliveService {
  private audioCtx: AudioContext | null = null;
  private keepAliveOsc: OscillatorNode | null = null;
  private watchdogTimer: ReturnType<typeof setInterval> | null = null;
  private isActive: boolean = false;
  private isTTSSpeaking: boolean = false;
  private ttsSyncBound: boolean = false;

  private setupTTSSync() {
    if (this.ttsSyncBound || typeof window === 'undefined') return;
    this.ttsSyncBound = true;

    try {
      ttsService.subscribeSpeakingState(isSpeaking => {
        this.isTTSSpeaking = isSpeaking;
        // Bluetooth speakers take 100-450ms to flush A2DP buffers after speech ends.
        // Keep AudioContext resumed so the carrier stays continuous.
        if (!isSpeaking && this.isActive) {
          [80, 280, 650].forEach(delayMs => {
            setTimeout(() => {
              this.ensureAlive();
            }, delayMs);
          });
        }
      });
    } catch (e) {
      console.warn('AudioKeepAliveService: TTS sync setup error', e);
    }
  }

  public ensureAlive() {
    if (!this.isActive || this.isTTSSpeaking) return;
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }
  }

  public startKeepAliveEngine(): boolean {
    if (!FEATURE_FLAGS.AUDIO_KEEP_ALIVE_30HZ) return false;
    if (typeof window === 'undefined') return false;

    this.setupTTSSync();
    this.isActive = true;

    try {
      const AudioContextClass = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioContextClass) {
        if (!this.audioCtx) {
          this.audioCtx = new AudioContextClass();
        }
        if (this.audioCtx.state === 'suspended') {
          this.audioCtx.resume().catch(() => {});
        }
        if (!this.keepAliveOsc && this.audioCtx) {
          const osc = this.audioCtx.createOscillator();
          const gain = this.audioCtx.createGain();
          osc.type = 'sine';
          osc.frequency.value = 30; // 30Hz sub-audible pulse
          gain.gain.value = 0.0008; // Imperceptible to human ear, keeps Bluetooth DAC awake
          osc.connect(gain);
          gain.connect(this.audioCtx.destination);
          osc.start();
          this.keepAliveOsc = osc;
        }
      }
    } catch {
      // Ignore Web Audio restrictions until next user gesture
    }

    if (this.watchdogTimer) clearInterval(this.watchdogTimer);
    this.watchdogTimer = setInterval(() => {
      if (this.isActive) {
        this.ensureAlive();
      }
    }, 2500);

    return true;
  }

  public stopKeepAliveEngine() {
    this.isActive = false;
    if (this.watchdogTimer) {
      clearInterval(this.watchdogTimer);
      this.watchdogTimer = null;
    }
    if (this.keepAliveOsc) {
      try {
        this.keepAliveOsc.stop();
        this.keepAliveOsc.disconnect();
      } catch {
        // ignore
      }
      this.keepAliveOsc = null;
    }
  }

  public isRunning(): boolean {
    return this.isActive;
  }
}

export const audioKeepAliveService = new AudioKeepAliveService();
