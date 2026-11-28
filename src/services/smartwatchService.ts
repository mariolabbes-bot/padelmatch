/**
 * PadelMatch - Smartwatch & Apple Watch Remote Controller Service
 * 
 * Works with watchOS (Apple Watch Series 1, 2, 3, 4, 5, 6, 7, 8, Ultra, SE)
 * and Wear OS / HarmonyOS via HTML5 Media Session API + Background Audio Loop.
 * 
 * Technical Fix for Apple Watch Series 1 & iOS Safari:
 * 1. An actual audio file (/silence.wav) with real duration is required so iOS Safari
 *    recognizes it as a seekable media track.
 * 2. setPositionState({ duration: 600, position: 300 }) is set so iOS/watchOS leaves
 *    BOTH [⏮] Previous and [⏭] Next buttons permanently enabled (not greyed out).
 * 3. Both previoustrack/seekbackward and nexttrack/seekforward are bound to ensure
 *    compatibility whether watchOS is in Track mode or Scrub/Podcast mode.
 * 4. Pause and Play are bound with immediate playback resumption so iOS never drops
 *    the active audio session.
 */

import { ttsService } from './ttsService';
import { wakeLockService } from './wakeLock';

export interface SmartwatchState {
  isActive: boolean;
  isAudioPlaying: boolean;
  lastCommand: string | null;
  lastCommandTime: number | null;
}

type CommandListener = (command: 'team1' | 'team2' | 'undo' | 'repeat') => void;
type StateListener = (state: SmartwatchState) => void;

class SmartwatchService {
  private audioElement: HTMLAudioElement | null = null;
  private isActive: boolean = false;
  private commandListeners: Set<CommandListener> = new Set();
  private stateListeners: Set<StateListener> = new Set();
  private lastCommand: string | null = null;
  private lastCommandTime: number | null = null;

  // Track TTS speaking state to safely distinguish deliberate user [⏸] Pause clicks from OS audio ducking
  private isTTSSpeaking: boolean = false;

  // Watchdog & Web Audio keep-alive to prevent Bluetooth A2DP/AVRCP standby on the court
  private watchdogTimer: any = null;
  private audioCtx: AudioContext | null = null;
  private keepAliveOsc: OscillatorNode | null = null;

  // 5-second PCM 8kHz mono silent WAV base64 fallback
  private readonly FALLBACK_SILENT_WAV = 
    'data:audio/wav;base64,UklGRiRxAgBXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQBxAgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==';

  constructor() {
    this.initAudioElement();
    this.setupTTSSync();
  }

  private setupTTSSync() {
    if (typeof window === 'undefined') return;
    try {
      ttsService.subscribeSpeakingState(isSpeaking => {
        this.isTTSSpeaking = isSpeaking;
        // When speech finishes, Bluetooth speakers take 100-450ms to flush A2DP audio buffers.
        // Schedule staggered resumptions so iOS NEVER leaves the background audio loop paused!
        if (!isSpeaking && this.isActive) {
          [80, 280, 650].forEach(delayMs => {
            setTimeout(() => {
              this.ensureAudioAlive();
            }, delayMs);
          });
        }
      });
    } catch (e) {
      console.warn('SmartwatchService: TTS sync setup error', e);
    }
  }

  private ensureAudioAlive() {
    if (!this.isActive) return;
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }
    if (this.audioElement && this.audioElement.paused && !this.isTTSSpeaking) {
      this.audioElement.play().catch(() => {});
    }
    this.forceKeepPlayingState();
  }

  private startKeepAliveEngine() {
    // 1. Start Web Audio API sub-audible 30Hz carrier (gain 0.0008) so Bluetooth speakers
    // never detect 0dB digital silence and never drop AVRCP/A2DP link into power-save standby
    if (typeof window !== 'undefined') {
      try {
        const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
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
        // ignore Web Audio restrictions
      }
    }

    // 2. Start 2.5s Watchdog timer to guarantee MediaSession & Audio never die during long rallies
    if (this.watchdogTimer) clearInterval(this.watchdogTimer);
    this.watchdogTimer = setInterval(() => {
      if (this.isActive) {
        this.ensureAudioAlive();
      }
    }, 2500);
  }

  private stopKeepAliveEngine() {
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

  private initAudioElement() {
    if (typeof window === 'undefined') return;

    try {
      const audio = new Audio();
      // Prefer real public URL /silence.wav for proper range headers & duration
      audio.src = '/silence.wav';
      audio.loop = true;
      audio.volume = 0.05; // Audible enough for iOS audio daemon, practically silent
      audio.preload = 'auto';
      (audio as any).playsInline = true;
      audio.setAttribute('playsinline', '');
      audio.setAttribute('webkit-playsinline', '');

      audio.onerror = () => {
        // Fallback to data URI if offline / path issues
        audio.src = this.FALLBACK_SILENT_WAV;
      };

      // CRITICAL: If iOS system, notification chime, or Bluetooth speaker routing pauses
      // the <audio> element directly, immediately resurrect playback with staggered retries!
      audio.addEventListener('pause', () => {
        if (this.isActive) {
          [100, 350, 800].forEach(delayMs => {
            setTimeout(() => {
              this.ensureAudioAlive();
            }, delayMs);
          });
        }
      });

      audio.addEventListener('ended', () => {
        if (this.isActive) {
          audio.currentTime = 0.5;
          audio.play().catch(() => {});
          this.forceKeepPlayingState();
        }
      });

      this.audioElement = audio;
    } catch (e) {
      console.warn('SmartwatchService: audio element init error', e);
    }
  }

  /**
   * Activates Apple Watch / Galaxy Watch background sync.
   * MUST be called from a user gesture (e.g. click/tap) so iOS Safari permits audio playback.
   */
  public async activate(): Promise<boolean> {
    if (!this.audioElement) {
      this.initAudioElement();
    }

    // Also lock the screen awake so the iPhone on the court door never sleeps!
    wakeLockService.requestLock().catch(() => {});
    this.startKeepAliveEngine();

    try {
      if (this.audioElement) {
        // Seek to 1 second so iOS knows it has duration and position
        try {
          this.audioElement.currentTime = 1.0;
        } catch {
          // ignore
        }
        await this.audioElement.play();
      }
      this.isActive = true;
      this.setupMediaSessionHandlers();
      this.forceKeepPlayingState();
      this.notifyState();
      return true;
    } catch (err) {
      console.warn('SmartwatchService: audio play error', err);
      this.isActive = true;
      this.setupMediaSessionHandlers();
      this.notifyState();
      return false;
    }
  }

  public deactivate() {
    this.isActive = false;
    this.stopKeepAliveEngine();
    if (this.audioElement) {
      try {
        this.audioElement.pause();
      } catch {
        // ignore
      }
    }
    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      navigator.mediaSession.playbackState = 'none';
    }
    this.notifyState();
  }

  public toggle(): Promise<boolean> {
    if (this.isActive) {
      this.deactivate();
      return Promise.resolve(false);
    } else {
      return this.activate();
    }
  }

  public getState(): SmartwatchState {
    return {
      isActive: this.isActive,
      isAudioPlaying: !!(this.audioElement && !this.audioElement.paused),
      lastCommand: this.lastCommand,
      lastCommandTime: this.lastCommandTime
    };
  }

  /**
   * Updates the live score text displayed on the Apple Watch / lock screen.
   */
  public updateScoreDisplay(params: {
    team1Name: string;
    team2Name: string;
    team1Score: string;
    team2Score: string;
    team1Games: number;
    team2Games: number;
    currentSetNum: number;
    courtName: string;
    isGoldenPoint?: boolean;
    isTieBreak?: boolean;
    isResting?: boolean;
    restSecondsRemaining?: number;
    isPaused?: boolean;
    servingTeamName?: string;
  }) {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;

    try {
      let title = '';
      let artist = '';
      let album = '';

      if (params.isPaused) {
        title = '⏸ PARTIDO EN PAUSA';
        artist = `${params.team1Name} vs ${params.team2Name} • Toca para reanudar`;
        album = `${params.courtName} | PadelMatch`;
      } else if (params.isResting && (params.restSecondsRemaining ?? 0) > 0) {
        const remaining = params.restSecondsRemaining || 0;
        const mins = Math.floor(remaining / 60);
        const secs = remaining % 60;
        const timeFormatted = `${mins}:${secs < 10 ? '0' : ''}${secs}`;
        title = `⏱ DESCANSO: ${timeFormatted}`;
        artist = `Al saque: ${params.servingTeamName || params.team1Name} • Toca para jugar ya`;
        album = `Cambio de Lado | ${params.courtName}`;
      } else {
        const stateSuffix = params.isGoldenPoint 
          ? ' [PUNTO DE ORO]' 
          : params.isTieBreak 
            ? ' [TIE-BREAK]' 
            : '';

        title = `🎾 ${params.team1Score} - ${params.team2Score}${stateSuffix}`;
        artist = `${params.team1Name} (${params.team1Games}) vs ${params.team2Name} (${params.team2Games}) • Set ${params.currentSetNum}`;
        album = `${params.courtName} | PadelMatch`;
      }

      navigator.mediaSession.metadata = new MediaMetadata({
        title,
        artist,
        album,
        artwork: [
          { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png' }
        ]
      });

      this.forceKeepPlayingState();
    } catch (e) {
      // mediaSession metadata might fail on older browsers
    }
  }

  /**
   * Forces iOS / watchOS to see an active playing track in the middle of playback.
   * This ensures the Previous and Next track buttons are ALWAYS ACTIVE and never disabled.
   */
  private forceKeepPlayingState() {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;

    try {
      navigator.mediaSession.playbackState = 'playing';

      if ('setPositionState' in navigator.mediaSession) {
        navigator.mediaSession.setPositionState({
          duration: 600, // 10 minutes simulated duration
          playbackRate: 1.0,
          position: 300  // Exactly in the middle so [⏮] and [⏭] are both enabled!
        });
      }
    } catch {
      // ignore
    }
  }

  private setupMediaSessionHandlers() {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;

    try {
      // 1. Previous Track [⏮] -> Point Team 1
      navigator.mediaSession.setActionHandler('previoustrack', () => {
        this.triggerCommand('team1');
        this.forceKeepPlayingState();
      });

      // 2. Seek Backward (watchOS Scrub Mode [↺15]) -> Point Team 1
      navigator.mediaSession.setActionHandler('seekbackward', () => {
        this.triggerCommand('team1');
        this.forceKeepPlayingState();
      });

      // 3. Next Track [⏭] -> Point Team 2
      navigator.mediaSession.setActionHandler('nexttrack', () => {
        this.triggerCommand('team2');
        this.forceKeepPlayingState();
      });

      // 4. Seek Forward (watchOS Scrub Mode [↻15]) -> Point Team 2
      navigator.mediaSession.setActionHandler('seekforward', () => {
        this.triggerCommand('team2');
        this.forceKeepPlayingState();
      });

      // 5. Pause Button [⏸] / Center button on Apple Watch, Galaxy Watch & Wear OS
      navigator.mediaSession.setActionHandler('pause', () => {
        this.handleCenterMediaButton('pause');
      });

      // 6. Play Button [▶] / Center toggle on Galaxy Watch (Tizen) & Smartwatches
      navigator.mediaSession.setActionHandler('play', () => {
        this.handleCenterMediaButton('play');
      });

      // 7. Stop Button
      navigator.mediaSession.setActionHandler('stop', () => {
        this.handleCenterMediaButton('stop');
      });

    } catch (e) {
      console.warn('SmartwatchService: media session handlers setup error', e);
    }
  }

  /**
   * Universal Center Button Handler (Pause / Play / Stop):
   * When playing padel, the center button on any smartwatch (Apple Watch, Galaxy Watch 46mm, etc.)
   * represents UNDO / Deshacer.
   * We filter out automatic audio-ducking interruptions caused by TTS speech,
   * but deliberate clicks trigger 'undo' whether the OS sends 'pause' or 'play'.
   */
  private handleCenterMediaButton(source: 'pause' | 'play' | 'stop') {
    // Deliberate click on the smartwatch center button triggers UNDO
    // Only suppress if TTS audio synthesizer is actively playing voice sound right now
    if (!this.isTTSSpeaking) {
      console.log(`[SmartwatchService] Center button pressed (${source}) -> triggering UNDO`);
      this.triggerCommand('undo');
    } else {
      console.log(`[SmartwatchService] ${source} ignored (TTS actively speaking)`);
    }

    // Always immediately resume playback so the smartwatch Now Playing / Music screen stays permanently active
    if (this.isActive && this.audioElement) {
      setTimeout(() => {
        if (this.isActive && this.audioElement) {
          this.audioElement.play().catch(() => {});
          this.forceKeepPlayingState();
        }
      }, 80);
    }
  }

  private readonly DEBOUNCE_MS = 450; // Protection against Apple Watch / Galaxy Watch duplicate burst events

  private triggerCommand(command: 'team1' | 'team2' | 'undo' | 'repeat') {
    const now = Date.now();
    // Debounce guard: Drop duplicate commands OF THE SAME ACTION arriving within DEBOUNCE_MS
    // But allow 'undo' immediately after team1/team2 so user can instantly correct a mistaken point!
    if (command === this.lastCommand && this.lastCommandTime && now - this.lastCommandTime < this.DEBOUNCE_MS) {
      console.warn(`[SmartwatchService] Duplicate command '${command}' debounced (${now - this.lastCommandTime}ms)`);
      return;
    }

    this.lastCommand = command;
    this.lastCommandTime = now;

    // Haptic feedback on phone
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate(command === 'undo' ? [60, 40, 60] : [80]);
      } catch {
        // ignore
      }
    }

    this.commandListeners.forEach(listener => {
      try {
        listener(command);
      } catch (err) {
        console.error('Error in smartwatch command listener:', err);
      }
    });

    this.notifyState();
  }

  public subscribeCommand(listener: CommandListener): () => void {
    this.commandListeners.add(listener);
    return () => this.commandListeners.delete(listener);
  }

  public subscribeState(listener: StateListener): () => void {
    this.stateListeners.add(listener);
    listener(this.getState());
    return () => this.stateListeners.delete(listener);
  }

  private notifyState() {
    const s = this.getState();
    this.stateListeners.forEach(l => l(s));
  }
}

export const smartwatchService = new SmartwatchService();
