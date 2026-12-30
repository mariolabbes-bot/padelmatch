import { useState, useEffect, useCallback, useRef, lazy, Suspense } from 'react';
import type {
  MatchRules,
  MatchScoreState,
  Team,
  HardwareKeyMapping,
  TTSSettings,
  MatchSnapshot,
  AppViewMode,
  CommunityPlayer,
  ScheduledMatch
} from './types/padel';
import type { UserSession } from './services/authService';
import { FEATURE_FLAGS } from './config/featureFlags';
import { createInitialMatchState, scorePoint } from './engine/padelEngine';
import { ttsService } from './services/ttsService';
import { audioKeepAliveService } from './services/audioKeepAliveService';
import { loadSavedKeyMapping } from './services/hardwareInput';
import { wakeLockService } from './services/wakeLock';
import { smartwatchService } from './services/smartwatchService';
import { matchSyncService } from './services/matchSyncService';
import type { SyncedMatchRoom } from './services/matchSyncService';

// Core MVP Views (Eagerly Loaded for <15s In-Court Start)
import { QuickMatchHomeView } from './components/QuickMatchHomeView';
import { MatchLobbyQrView } from './components/MatchLobbyQrView';
import { Scoreboard } from './components/Scoreboard';
import { MatchParticipantJoinView } from './components/MatchParticipantJoinView';
import { BottomNavBar } from './components/BottomNavBar';
import { MobileDrawerMenu } from './components/MobileDrawerMenu';
import { AudioSettingsModal } from './components/AudioSettingsModal';
import { MatchSetupModal } from './components/MatchSetupModal';
import { QrShareModal } from './components/QrShareModal';
import { FinishMatchEarlyModal } from './components/FinishMatchEarlyModal';
import { InstallPwaPrompt } from './components/InstallPwaPrompt';
import { FloatingActiveMatchWidget } from './components/FloatingActiveMatchWidget';

// Lazy-Loaded Views & Postponed Modules (Zero initial bundle/snapshot overhead in MVP)
const AuthScreen = lazy(() => import('./components/AuthScreen').then(m => ({ default: m.AuthScreen })));
const HostDashboardView = lazy(() => import('./components/HostDashboardView').then(m => ({ default: m.HostDashboardView })));
const CourtEnrollmentView = lazy(() => import('./components/CourtEnrollmentView').then(m => ({ default: m.CourtEnrollmentView })));
const CommunityDashboard = lazy(() => import('./components/CommunityDashboard').then(m => ({ default: m.CommunityDashboard })));
const CourtTvDisplay = lazy(() => import('./components/CourtTvDisplay').then(m => ({ default: m.CourtTvDisplay })));
const WatchRemoteView = lazy(() => import('./components/WatchRemoteView').then(m => ({ default: m.WatchRemoteView })));
const GroupsView = lazy(() => import('./components/GroupsView').then(m => ({ default: m.GroupsView })));
const UserProfileView = lazy(() => import('./components/UserProfileView').then(m => ({ default: m.UserProfileView })));
const AdminDashboardView = lazy(() => import('./components/AdminDashboardView').then(m => ({ default: m.AdminDashboardView })));
const MatchVictoryModal = lazy(() => import('./components/MatchVictoryModal').then(m => ({ default: m.MatchVictoryModal })));
const BluetoothCalibrationModal = lazy(() => import('./components/BluetoothCalibrationModal').then(m => ({ default: m.BluetoothCalibrationModal })));
const NotificationsModal = lazy(() => import('./components/NotificationsModal').then(m => ({ default: m.NotificationsModal })));
const SubscriptionPlansModal = lazy(() => import('./components/SubscriptionPlansModal').then(m => ({ default: m.SubscriptionPlansModal })));
const PublicMatchInviteModal = lazy(() => import('./components/PublicMatchInviteModal').then(m => ({ default: m.PublicMatchInviteModal })));

function parseMatchIdFromHash(): string | null {
  if (typeof window === 'undefined') return null;
  const match = window.location.hash.match(/(?:match|tv|watch)=([^&]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

function isTvHashMode(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.hash.includes('tv=');
}

function isWatchHashMode(): boolean {
  if (typeof window === 'undefined') return false;
  const hash = window.location.hash || '';
  return hash === '#watch' || hash.startsWith('#watch?') || hash.includes('watch=');
}

function generateMatchId(): string {
  return 'PADEL-' + Math.random().toString(36).substring(2, 7).toUpperCase();
}

export function App() {
  // 1. User Authentication Session (Optional / Disabled in MVP)
  const [currentUser, setCurrentUser] = useState<UserSession | null>(null);
  const [isGlobalDrawerOpen, setIsGlobalDrawerOpen] = useState(false);

  // Scheduled Match Public WhatsApp Invite (only when ENABLE_SCHEDULE is true)
  const [publicInviteMatchId, setPublicInviteMatchId] = useState<string | null>(() => {
    if (!FEATURE_FLAGS.ENABLE_SCHEDULE || typeof window === 'undefined') return null;
    const hash = window.location.hash || '';
    const match = hash.match(/match-invite=([^&]+)/) || hash.match(/scheduled-match=([^&]+)/);
    return match ? decodeURIComponent(match[1]) : null;
  });

  useEffect(() => {
    if (!FEATURE_FLAGS.ENABLE_SCHEDULE) return;
    const checkScheduleInvite = () => {
      if (typeof window === 'undefined') return;
      const hash = window.location.hash || '';
      const match = hash.match(/match-invite=([^&]+)/) || hash.match(/scheduled-match=([^&]+)/);
      if (match && match[1]) {
        setPublicInviteMatchId(decodeURIComponent(match[1]));
      }
    };
    window.addEventListener('hashchange', checkScheduleInvite);
    return () => window.removeEventListener('hashchange', checkScheduleInvite);
  }, []);

  useEffect(() => {
    if (!FEATURE_FLAGS.ENABLE_AUTH_REQUIRED && !FEATURE_FLAGS.ENABLE_SOCIAL) return;
    let unsubscribe = () => {};
    import('./services/authService').then(({ authService }) => {
      setCurrentUser(authService.getCurrentUser());
      unsubscribe = authService.subscribe(setCurrentUser);
    });
    return () => unsubscribe();
  }, []);

  // 2. Match Identification & Host/Guest Differentiation
  const [hostCreatedMatchId, setHostCreatedMatchId] = useState<string>(() => {
    const hashId = parseMatchIdFromHash();
    const saved = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('padel_created_match_id') : null;
    if (hashId && hashId !== saved) {
      return ''; // User scanned someone else's match QR code
    }
    if (saved) return saved;
    const newId = generateMatchId();
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem('padel_created_match_id', newId);
    }
    return newId;
  });

  const [hashMatchId, setHashMatchId] = useState<string | null>(parseMatchIdFromHash);
  const activeMatchId = hashMatchId || hostCreatedMatchId;

  // Synced Room State from Firestore
  const [syncedRoom, setSyncedRoom] = useState<SyncedMatchRoom | null>(null);
  const [isLoadingRoom, setIsLoadingRoom] = useState<boolean>(() => !!parseMatchIdFromHash());

  // Determine whether this client is the host or an invited participant
  const isHost = !hashMatchId ||
                 hashMatchId === hostCreatedMatchId ||
                 (!!syncedRoom && !!currentUser && syncedRoom.hostId === currentUser.id);

  // 3. Active View Navigation (Zero auth gate in MVP)
  const [currentView, setCurrentView] = useState<AppViewMode>(() => {
    const hash = typeof window !== 'undefined' ? window.location.hash : '';
    if (isWatchHashMode()) {
      return 'watch_remote';
    }
    if (hash.includes('tv=')) {
      return 'court_tv';
    }
    if (hash.includes('match=')) {
      const hId = parseMatchIdFromHash();
      const saved = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('padel_created_match_id') : null;
      if (hId && hId === saved) {
        return 'lobby_qr';
      }
      return 'participant_join';
    }
    if (FEATURE_FLAGS.ENABLE_GROUPS && hash.includes('join-group=')) {
      return currentUser ? 'groups' : (FEATURE_FLAGS.ENABLE_AUTH_REQUIRED ? 'auth' : 'host_dashboard');
    }
    if (FEATURE_FLAGS.ENABLE_ADMIN && hash.includes('admin')) {
      return FEATURE_FLAGS.ENABLE_AUTH_REQUIRED ? 'auth' : 'host_dashboard';
    }
    return FEATURE_FLAGS.ENABLE_AUTH_REQUIRED ? 'auth' : 'host_dashboard';
  });

  // Automatic Join Group from WhatsApp Invitation (only when ENABLE_GROUPS is true)
  useEffect(() => {
    if (!FEATURE_FLAGS.ENABLE_GROUPS || !currentUser) return;

    const checkJoinGroup = async () => {
      if (typeof window === 'undefined') return;
      const hash = window.location.hash || '';
      const search = window.location.search || '';

      let targetGroupId: string | null = null;
      if (hash.includes('join-group=')) {
        const match = hash.match(/join-group=([^&]+)/);
        if (match && match[1]) targetGroupId = decodeURIComponent(match[1]);
      } else if (search.includes('joinGroup=')) {
        const params = new URLSearchParams(search);
        targetGroupId = params.get('joinGroup');
      }

      if (!targetGroupId && typeof sessionStorage !== 'undefined') {
        targetGroupId = sessionStorage.getItem('padel_pending_join_group');
      }

      if (targetGroupId) {
        const [{ groupService }, { notificationService }] = await Promise.all([
          import('./services/groupService'),
          import('./services/notificationService')
        ]);
        groupService.joinGroup(targetGroupId, currentUser);
        if (typeof sessionStorage !== 'undefined') {
          sessionStorage.removeItem('padel_pending_join_group');
        }
        const grp = groupService.getGroupById(targetGroupId);
        notificationService.addNotification({
          type: 'friend_invite',
          title: '🎾 ¡Te uniste al grupo!',
          body: `Bienvenido a ${grp ? grp.name : 'tu nuevo grupo de pádel'}. ¡Ya puedes participar en sus convocatorias!`,
          actionUrl: `#join-group=${targetGroupId}`
        });
        setCurrentView('groups');
      }
    };

    checkJoinGroup();
    window.addEventListener('hashchange', checkJoinGroup);
    return () => window.removeEventListener('hashchange', checkJoinGroup);
  }, [currentUser]);

  // Listen to hash changes (e.g. scanning QR code or opening #tv= while app tab is open)
  useEffect(() => {
    const handleHashChange = () => {
      const newHashId = parseMatchIdFromHash();
      setHashMatchId(newHashId);
      if (isWatchHashMode()) {
        setCurrentView('watch_remote');
        setIsLoadingRoom(false);
        return;
      }
      if (newHashId) {
        if (isTvHashMode()) {
          setCurrentView('court_tv');
          setIsLoadingRoom(true);
          return;
        }
        const saved = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('padel_created_match_id') : null;
        if (newHashId !== saved) {
          setCurrentView('participant_join');
          setIsLoadingRoom(true);
        }
      } else if (FEATURE_FLAGS.ENABLE_ADMIN && window.location.hash.includes('admin')) {
        import('./services/authService').then(({ authService }) => {
          if (authService.isAdmin(currentUser)) {
            setCurrentView('admin');
          } else {
            setCurrentView('host_dashboard');
          }
        });
      }
    };

    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, [currentUser]);

  // 4. Match Rules & Configuration
  const [rules, setRules] = useState<MatchRules>({
    format: 'best_of_3',
    gameRule: 'golden_point',
    tieBreakRule: 'standard',
    thirdSetRule: 'super_tiebreak',
    superTieBreakTarget: 10,
    courtName: 'Pista 1'
  });

  // 5. Teams & Players
  const [teams, setTeams] = useState<{ team1: Team; team2: Team }>({
    team1: {
      id: 'team1',
      name: 'Pareja 1',
      color: '#00e676',
      player1: { id: 'p1', name: 'Jugador 1', position: 'drive', elo: 1200 },
      player2: { id: 'p2', name: 'Jugador 2', position: 'reves', elo: 1200 }
    },
    team2: {
      id: 'team2',
      name: 'Pareja 2',
      color: '#00b0ff',
      player1: { id: 'p3', name: 'Jugador 3', position: 'drive', elo: 1200 },
      player2: { id: 'p4', name: 'Jugador 4', position: 'reves', elo: 1200 }
    }
  });

  // 6. Score State & Undo History
  const [state, setState] = useState<MatchScoreState>(() => createInitialMatchState(rules));
  const [history, setHistory] = useState<MatchSnapshot[]>([]);

  // 7. Modals
  const [isBluetoothModalOpen, setIsBluetoothModalOpen] = useState(false);
  const [isAudioModalOpen, setIsAudioModalOpen] = useState(false);
  const [isSetupModalOpen, setIsSetupModalOpen] = useState(false);
  const [isQrModalOpen, setIsQrModalOpen] = useState(false);
  const [isVictoryModalOpen, setIsVictoryModalOpen] = useState(false);
  const [isFinishEarlyModalOpen, setIsFinishEarlyModalOpen] = useState(false);
  const [isNotificationsModalOpen, setIsNotificationsModalOpen] = useState(false);
  const [isSubscriptionModalOpen, setIsSubscriptionModalOpen] = useState(false);

  // 8. Hardware & Audio State
  const [keyMapping] = useState<HardwareKeyMapping>(loadSavedKeyMapping);
  const [ttsSettings, setTtsSettings] = useState<TTSSettings>({
    enabled: true,
    voiceName: '',
    pitch: 1.0,
    rate: 1.05,
    volume: 1.0,
    announcePlayerNames: true
  });
  const [isAudioSpeaking, setIsAudioSpeaking] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isSmartwatchActive, setIsSmartwatchActive] = useState(false);
  const [matchElapsedSeconds, setMatchElapsedSeconds] = useState(0);
  const lastScoreTimeRef = useRef<number>(0);
  const lastProcessedRemoteCommandIdRef = useRef<string | null>(null);
  const hostMountedAtRef = useRef<number>(Date.now());
  const remoteHandlersRef = useRef<{
    score: (team: 'team1' | 'team2') => void;
    undo: () => void;
    repeat: () => void;
  }>({
    score: () => {},
    undo: () => {},
    repeat: () => {}
  });

  const ensureAudioAndKeepAlive = useCallback(() => {
    ttsService.unlockAudioContext();
    if (FEATURE_FLAGS.AUDIO_KEEP_ALIVE_30HZ && ttsSettings.enabled && !audioKeepAliveService.isRunning()) {
      audioKeepAliveService.startKeepAliveEngine();
    }
  }, [ttsSettings.enabled]);

  useEffect(() => {
    if (!ttsSettings.enabled && audioKeepAliveService.isRunning()) {
      audioKeepAliveService.stopKeepAliveEngine();
    }
  }, [ttsSettings.enabled]);

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;
    if ((currentView === 'scoreboard' || currentView === 'court_tv') && !state.isPaused && !state.isMatchOver) {
      timer = setInterval(() => {
        setMatchElapsedSeconds(s => s + 1);
      }, 1000);
    }
    return () => {
      if (timer) clearInterval(timer);
    };
  }, [currentView, state.isPaused, state.isMatchOver]);

  // Real-time synchronization of match room (single matches/{matchId} doc)
  useEffect(() => {
    if (!activeMatchId || currentView === 'watch_remote') return;

    const unsubscribe = matchSyncService.subscribeMatchRoom(activeMatchId, (room) => {
      setSyncedRoom(room);
      setIsLoadingRoom(false);

      if (!room) return;

      // Host receives remote commands from Watch Web Remote (#watch=CODE)
      if (isHost && room.remoteCommand) {
        const cmd = room.remoteCommand;
        if (
          cmd.id &&
          cmd.id !== lastProcessedRemoteCommandIdRef.current &&
          cmd.timestamp >= hostMountedAtRef.current - 5000
        ) {
          lastProcessedRemoteCommandIdRef.current = cmd.id;
          if (cmd.action === 'team1') {
            remoteHandlersRef.current.score('team1');
          } else if (cmd.action === 'team2') {
            remoteHandlersRef.current.score('team2');
          } else if (cmd.action === 'undo') {
            remoteHandlersRef.current.undo();
          } else if (cmd.action === 'repeat') {
            remoteHandlersRef.current.repeat();
          }
        }
      }

      // For participants (invited devices or Smart TVs), automatically follow host updates
      if (!isHost) {
        if (room.rules) {
          setRules(room.rules);
        }
        if (room.teams) {
          setTeams(room.teams);
        }
        if (room.scoreState) {
          setState(room.scoreState);
        }

        // Automatic transitions (preserve court_tv and watch_remote)
        if (room.status === 'scoreboard') {
          setCurrentView(prev => (prev !== 'scoreboard' && prev !== 'court_tv' && prev !== 'watch_remote') ? (isTvHashMode() ? 'court_tv' : 'scoreboard') : prev);
        } else if (room.status === 'lobby' && currentView !== 'scoreboard' && currentView !== 'court_tv') {
          setCurrentView(prev => prev !== 'participant_join' ? 'participant_join' : prev);
        }
      }
    });

    return () => unsubscribe();
  }, [activeMatchId, isHost, currentView]);

  // Subscribe to speech synthesis state
  useEffect(() => {
    const unsubscribe = ttsService.subscribeSpeakingState(setIsAudioSpeaking);
    return () => unsubscribe();
  }, []);

  // Request Screen Wake Lock on mount / court usage
  useEffect(() => {
    wakeLockService.requestLock();
    return () => wakeLockService.releaseLock();
  }, []);

  // Subscribe to Smartwatch Service state (only when ENABLE_SMARTWATCH is true)
  useEffect(() => {
    if (!FEATURE_FLAGS.ENABLE_SMARTWATCH) return;
    const unsubscribe = smartwatchService.subscribeState(s => {
      setIsSmartwatchActive(s.isActive);
    });
    return () => unsubscribe();
  }, []);

  // Update Apple Watch display ONLY when ENABLE_SMARTWATCH is true and active
  useEffect(() => {
    if (!FEATURE_FLAGS.ENABLE_SMARTWATCH || !isSmartwatchActive) return;
    const curSet = state.sets[state.currentSetIndex] || { team1: 0, team2: 0 };
    smartwatchService.updateScoreDisplay({
      team1Name: teams.team1.name,
      team2Name: teams.team2.name,
      team1Score: String(state.currentGame.team1),
      team2Score: String(state.currentGame.team2),
      team1Games: curSet.team1,
      team2Games: curSet.team2,
      currentSetNum: state.currentSetIndex + 1,
      courtName: rules.courtName || 'PadelMatch',
      isGoldenPoint: !state.isTieBreak && rules.gameRule === 'golden_point' && state.currentGame.team1 === '40' && state.currentGame.team2 === '40',
      isTieBreak: state.isTieBreak,
      isResting: state.isResting,
      restSecondsRemaining: state.restSecondsRemaining,
      isPaused: state.isPaused,
      servingTeamName: teams[state.servingTeam].name
    });
  }, [state, teams, rules, isSmartwatchActive]);

  // Rest countdown timer (decrements every 1 second during side change rest)
  useEffect(() => {
    if (!state.isResting || state.isPaused || state.isMatchOver) return;

    if ((state.restSecondsRemaining ?? 0) <= 0) {
      setState(s => ({ ...s, isResting: false, restSecondsRemaining: 0 }));
      const serverTeamName = teams[state.servingTeam].name;
      ttsService.speak(`Tiempo cumplido. A jugar. Al saque ${serverTeamName}.`, ttsSettings);
      return;
    }

    const timer = setInterval(() => {
      setState(s => {
        if (!s.isResting || s.isPaused) return s;
        const nextRemaining = (s.restSecondsRemaining ?? 1) - 1;
        if (nextRemaining <= 0) {
          const serverTeamName = teams[s.servingTeam].name;
          ttsService.speak(`Tiempo cumplido. A jugar. Al saque ${serverTeamName}.`, ttsSettings);
          const nextState = {
            ...s,
            isResting: false,
            restSecondsRemaining: 0,
            sideChangeNeeded: false
          };
          if (isHost && activeMatchId) {
            matchSyncService.updateMatchScore(activeMatchId, nextState);
          }
          return nextState;
        }
        return {
          ...s,
          restSecondsRemaining: nextRemaining
        };
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [state.isResting, state.isPaused, state.isMatchOver, teams, ttsSettings, isHost, activeMatchId]);

  // Handle Match Over & Optional Save to Community History
  useEffect(() => {
    if (state.isMatchOver && state.winner) {
      setIsVictoryModalOpen(true);
      audioKeepAliveService.stopKeepAliveEngine();

      if (FEATURE_FLAGS.ENABLE_COMMUNITY_ELO) {
        import('./services/communityService').then(({ communityService }) => {
          communityService.saveMatchResult(
            rules.courtName || 'Cancha Central',
            teams.team1.name,
            [teams.team1.player1.name, teams.team1.player2.name],
            teams.team2.name,
            [teams.team2.player1.name, teams.team2.player2.name],
            state.sets,
            state.winner!,
            18,
            'completed'
          );
        });
      }
    }
  }, [state.isMatchOver, state.winner, rules.courtName, teams, state.sets]);

  // Ensure Firestore room exists when host starts or shares QR/TV
  const ensureHostMatchRoom = useCallback((
    roomId: string,
    roomRules: MatchRules,
    roomTeams: { team1: Team; team2: Team },
    roomScore: MatchScoreState,
    roomStatus: SyncedMatchRoom['status']
  ) => {
    if (!roomId) return;
    const hostId = currentUser?.id || 'guest';
    const hostName = currentUser?.name || roomTeams.team1.player1.name || 'Anfitrión';

    matchSyncService.createOrUpdateMatchRoom({
      id: roomId,
      hostId,
      hostName,
      courtName: roomRules.courtName || 'Pista 1',
      rules: roomRules,
      status: roomStatus,
      slots: {
        slot1: {
          id: hostId,
          name: roomTeams.team1.player1.name || hostName,
          elo: currentUser?.elo || 1200,
          category: currentUser?.category || '4ta',
          matchesPlayed: 0,
          matchesWon: 0,
          winStreak: 0,
          favoritePosition: 'drive'
        },
        slot2: syncedRoom?.slots?.slot2 ?? null,
        slot3: syncedRoom?.slots?.slot3 ?? null,
        slot4: syncedRoom?.slots?.slot4 ?? null
      },
      teams: roomTeams,
      scoreState: roomScore,
      createdAt: syncedRoom?.createdAt || Date.now(),
      updatedAt: Date.now()
    });
  }, [currentUser, syncedRoom]);

  // Skip Rest immediately
  const handleSkipRest = useCallback(() => {
    ensureAudioAndKeepAlive();
    setState(s => {
      const next = {
        ...s,
        isResting: false,
        restSecondsRemaining: 0,
        sideChangeNeeded: false
      };
      if (activeMatchId) {
        matchSyncService.updateMatchScore(activeMatchId, next);
      }
      return next;
    });
    const serverTeamName = teams[state.servingTeam].name;
    ttsService.speak(`A jugar. Al saque ${serverTeamName}.`, ttsSettings);
  }, [ensureAudioAndKeepAlive, teams, state.servingTeam, ttsSettings, activeMatchId]);

  // Toggle Pause match
  const handleTogglePause = useCallback(() => {
    ensureAudioAndKeepAlive();
    setState(s => {
      const willBePaused = !s.isPaused;
      if (willBePaused) {
        ttsService.speak('Partido en pausa.', ttsSettings);
      } else {
        const serverTeamName = teams[s.servingTeam].name;
        ttsService.speak(`Partido reanudado. Al saque ${serverTeamName}.`, ttsSettings);
      }
      const next = {
        ...s,
        isPaused: willBePaused
      };
      if (activeMatchId) {
        matchSyncService.updateMatchScore(activeMatchId, next);
      }
      return next;
    });
  }, [ensureAudioAndKeepAlive, teams, ttsSettings, activeMatchId]);

  // Finish match early with custom status
  const handleConfirmEarlyFinish = useCallback((params: {
    status: 'unfinished' | 'completed' | 'retired';
    winner: 'team1' | 'team2' | 'none';
    reasonText: string;
  }) => {
    ensureAudioAndKeepAlive();
    setIsFinishEarlyModalOpen(false);
    audioKeepAliveService.stopKeepAliveEngine();

    const finalState: MatchScoreState = {
      ...state,
      isMatchOver: true,
      winner: params.winner === 'none' ? undefined : params.winner,
      isResting: false,
      isPaused: false,
      lastEventAnnouncement: params.reasonText
    };

    setState(finalState);
    if (activeMatchId) {
      matchSyncService.updateMatchStatus(activeMatchId, 'completed');
      matchSyncService.updateMatchScore(activeMatchId, finalState);
    }

    if (FEATURE_FLAGS.ENABLE_COMMUNITY_ELO) {
      import('./services/communityService').then(({ communityService }) => {
        communityService.saveMatchResult(
          rules.courtName || 'Cancha Central',
          teams.team1.name,
          [teams.team1.player1.name, teams.team1.player2.name],
          teams.team2.name,
          [teams.team2.player1.name, teams.team2.player2.name],
          state.sets,
          params.winner,
          18,
          params.status
        );
      });
    }

    ttsService.speak(params.reasonText, ttsSettings);
    setIsVictoryModalOpen(true);
  }, [ensureAudioAndKeepAlive, rules.courtName, teams, state, ttsSettings, activeMatchId]);

  // Core Scoring Callback
  const handleScore = useCallback((scoringTeam: 'team1' | 'team2') => {
    ensureAudioAndKeepAlive();

    if (state.isPaused) {
      ttsService.speak('Partido en pausa. Reanuda para continuar.', ttsSettings);
      return;
    }

    const now = Date.now();
    if (now - lastScoreTimeRef.current < 450) {
      return;
    }
    lastScoreTimeRef.current = now;

    if (state.isResting) {
      handleSkipRest();
    }

    setState(prevState => {
      setHistory(prevHistory => [
        ...prevHistory,
        {
          state: JSON.parse(JSON.stringify(prevState)),
          timestamp: Date.now(),
          description: `Punto para ${teams[scoringTeam].name}`
        }
      ]);

      const result = scorePoint(prevState, scoringTeam, rules, teams);

      if (result.announcement) {
        ttsService.speak(result.announcement, ttsSettings);
      }

      if (activeMatchId) {
        matchSyncService.updateMatchScore(activeMatchId, result.nextState);
      }

      return result.nextState;
    });
  }, [ensureAudioAndKeepAlive, state.isPaused, state.isResting, handleSkipRest, rules, teams, ttsSettings, activeMatchId]);

  // Undo Callback
  const handleUndo = useCallback(() => {
    ensureAudioAndKeepAlive();
    if (history.length === 0) {
      ttsService.speak('Marcador en cero iguales. Sin puntos para deshacer.', ttsSettings);
      return;
    }

    const lastSnapshot = history[history.length - 1];
    setHistory(prev => prev.slice(0, prev.length - 1));
    setState(lastSnapshot.state);

    if (activeMatchId) {
      matchSyncService.updateMatchScore(activeMatchId, lastSnapshot.state);
    }

    ttsService.speak('Punto deshecho. Marcador corregido.', ttsSettings);
  }, [ensureAudioAndKeepAlive, history, ttsSettings, activeMatchId]);

  // Repeat Score Announcement
  const handleRepeatAnnouncement = useCallback(() => {
    ensureAudioAndKeepAlive();
    const curSet = state.sets[state.currentSetIndex] || { team1: 0, team2: 0 };
    const scoreText = state.lastEventAnnouncement ||
      `Marcador actual: ${teams.team1.name} ${state.currentGame.team1}, ${teams.team2.name} ${state.currentGame.team2}. Games: ${curSet.team1} a ${curSet.team2}.`;
    ttsService.speak(scoreText, ttsSettings);
  }, [ensureAudioAndKeepAlive, state, teams, ttsSettings]);

  // Keep latest scoring/undo/repeat handlers synced for remote Watch Web commands
  useEffect(() => {
    remoteHandlersRef.current = {
      score: handleScore,
      undo: handleUndo,
      repeat: handleRepeatAnnouncement
    };
  }, [handleScore, handleUndo, handleRepeatAnnouncement]);

  // Connect Smartwatch Commands (only when ENABLE_SMARTWATCH is true)
  useEffect(() => {
    if (!FEATURE_FLAGS.ENABLE_SMARTWATCH) return;
    const unsubscribe = smartwatchService.subscribeCommand(cmd => {
      if (state.isResting) {
        handleSkipRest();
        return;
      }
      if (state.isPaused) {
        handleTogglePause();
        return;
      }

      if (cmd === 'team1') {
        handleScore('team1');
      } else if (cmd === 'team2') {
        handleScore('team2');
      } else if (cmd === 'undo') {
        handleUndo();
      } else if (cmd === 'repeat') {
        handleRepeatAnnouncement();
      }
    });
    return () => unsubscribe();
  }, [state.isResting, state.isPaused, handleScore, handleUndo, handleRepeatAnnouncement, handleSkipRest, handleTogglePause]);

  // Hardware Bluetooth Keyboard & Shutter Remote Listeners (only when calibration enabled)
  useEffect(() => {
    if (!FEATURE_FLAGS.ENABLE_BLUETOOTH_CALIBRATION) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const activeElement = document.activeElement;
      if (activeElement && (activeElement.tagName === 'INPUT' || activeElement.tagName === 'SELECT' || activeElement.tagName === 'TEXTAREA')) {
        return;
      }

      const code = e.code;
      const key = e.key;
      const matches = (keysList: string[]) => keysList.includes(code) || keysList.includes(key);

      if (matches(keyMapping.team1PointKeys)) {
        e.preventDefault();
        handleScore('team1');
      } else if (matches(keyMapping.team2PointKeys)) {
        e.preventDefault();
        handleScore('team2');
      } else if (matches(keyMapping.undoKeys)) {
        e.preventDefault();
        handleUndo();
      } else if (matches(keyMapping.repeatScoreKeys)) {
        e.preventDefault();
        handleRepeatAnnouncement();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [keyMapping, handleScore, handleUndo, handleRepeatAnnouncement]);

  // Toggle Fullscreen
  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().then(() => setIsFullscreen(true)).catch(() => {});
    } else {
      document.exitFullscreen().then(() => setIsFullscreen(false)).catch(() => {});
    }
  };

  // Toggle Smartwatch Background Audio Mode (guarded by ENABLE_SMARTWATCH)
  const handleToggleSmartwatch = async () => {
    if (!FEATURE_FLAGS.ENABLE_SMARTWATCH) return;
    ttsService.unlockAudioContext();
    const active = await smartwatchService.toggle();
    if (active) {
      ttsService.speak('Modo Apple Watch activado. Abre En Reproducción en tu reloj.', ttsSettings);
    } else {
      ttsService.speak('Modo Apple Watch desactivado.', ttsSettings);
    }
  };

  // Flow Step 1: User logs in or registers (only when Auth enabled)
  const handleUserAuthenticated = (user: UserSession) => {
    setCurrentUser(user);
    if (!hashMatchId) {
      setCurrentView('host_dashboard');
    }
  };

  // Ensure a host match ID exists and proceed to QR Lobby
  const ensureActiveMatchId = useCallback((): string => {
    let mId = hostCreatedMatchId;
    if (!mId) {
      mId = generateMatchId();
      setHostCreatedMatchId(mId);
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem('padel_created_match_id', mId);
      }
    }
    return mId;
  }, [hostCreatedMatchId]);

  const handleProceedToLobby = (customRules?: MatchRules, customTeams?: { team1: Team; team2: Team }) => {
    const mId = ensureActiveMatchId();
    const nextRules = customRules || rules;
    const nextTeams = customTeams || teams;
    if (customRules) setRules(customRules);
    if (customTeams) setTeams(customTeams);
    ensureHostMatchRoom(mId, nextRules, nextTeams, state, 'lobby');
    setCurrentView('lobby_qr');
  };

  // Launch Live Scoreboard (from Quick Start, Setup Express, or Lobby QR)
  const launchLiveScoreboard = useCallback((nextRules: MatchRules, nextTeams: { team1: Team; team2: Team }) => {
    const mId = ensureActiveMatchId();
    const initialState = createInitialMatchState(nextRules);
    setRules(nextRules);
    setTeams(nextTeams);
    setState(initialState);
    setHistory([]);
    setMatchElapsedSeconds(0);
    setIsVictoryModalOpen(false);
    setCurrentView('scoreboard');

    ensureAudioAndKeepAlive();
    wakeLockService.requestLock().catch(() => {});

    if (FEATURE_FLAGS.ENABLE_SUBSCRIPTIONS && currentUser) {
      import('./services/authService').then(({ authService }) => {
        authService.incrementHostedMatches(currentUser);
      });
    }

    ensureHostMatchRoom(mId, nextRules, nextTeams, initialState, 'scoreboard');
    ttsService.speak(`Inicia el partido. ${nextTeams.team1.name} contra ${nextTeams.team2.name}. ¡A jugar!`, ttsSettings);
  }, [ensureActiveMatchId, ensureAudioAndKeepAlive, currentUser, ensureHostMatchRoom, ttsSettings]);

  // Helper to map 4 CommunityPlayers into Team pair structure
  const mapPlayersToTeams = (selectedPlayers: [CommunityPlayer, CommunityPlayer, CommunityPlayer, CommunityPlayer]): { team1: Team; team2: Team } => {
    const [p1, p2, p3, p4] = selectedPlayers;
    const isRealT1 = p2.id !== 'p2' && p2.name !== 'Jugador 2';
    const isRealT2 = (p3.id !== 'p3' && p3.name !== 'Jugador 3') || (p4.id !== 'p4' && p4.name !== 'Jugador 4');
    return {
      team1: {
        id: 'team1',
        name: isRealT1 ? `${p1.name.split(' ')[0]} / ${p2.name.split(' ')[0]}` : teams.team1.name,
        color: '#00e676',
        player1: { id: p1.id, name: p1.name, position: 'drive', elo: p1.elo, category: p1.category },
        player2: { id: p2.id, name: p2.name, position: 'reves', elo: p2.elo, category: p2.category }
      },
      team2: {
        id: 'team2',
        name: isRealT2 ? `${p3.name.split(' ')[0]} / ${p4.name.split(' ')[0]}` : teams.team2.name,
        color: '#00b0ff',
        player1: { id: p3.id, name: p3.name, position: 'drive', elo: p3.elo, category: p3.category },
        player2: { id: p4.id, name: p4.name, position: 'reves', elo: p4.elo, category: p4.category }
      }
    };
  };

  // Flow Step 3 (Optional): 4 players confirmed in Lobby -> 2D court alignment
  const handleConfirmLobbyPlayers = (selectedPlayers: [CommunityPlayer, CommunityPlayer, CommunityPlayer, CommunityPlayer]) => {
    const newTeams = mapPlayersToTeams(selectedPlayers);
    setTeams(newTeams);
    if (activeMatchId) {
      matchSyncService.updateMatchStatus(activeMatchId, 'court_enrollment', newTeams);
    }
    setCurrentView('court_enrollment');
  };

  // Flow Step 4: Court alignment confirmed -> Start live match!
  const handleStartMatchFromCourt = () => {
    launchLiveScoreboard(rules, teams);
  };

  // Rematch Handler
  const handleRematch = () => {
    ensureAudioAndKeepAlive();
    const rematchState = createInitialMatchState(rules);
    setState(rematchState);
    setHistory([]);
    setIsVictoryModalOpen(false);
    if (activeMatchId) {
      matchSyncService.updateMatchScore(activeMatchId, rematchState);
    }
    ttsService.speak('Comienza la revancha. ¡Al saque!', ttsSettings);
  };

  // Reset Score to 0-0
  const handleResetMatch = () => {
    ensureAudioAndKeepAlive();
    const resetState = createInitialMatchState(rules);
    setState(resetState);
    setHistory([]);
    if (activeMatchId) {
      matchSyncService.updateMatchScore(activeMatchId, resetState);
    }
    ttsService.speak('Marcador reiniciado a cero iguales.', ttsSettings);
  };

  // Log out (only relevant when auth enabled)
  const handleLogout = () => {
    import('./services/authService').then(({ authService }) => {
      authService.logout();
      setCurrentUser(null);
      setCurrentView(FEATURE_FLAGS.ENABLE_AUTH_REQUIRED ? 'auth' : 'host_dashboard');
    });
  };

  const hasMatchProgress =
    !state.isMatchOver &&
    (history.length > 0 ||
      state.currentGame.team1 !== '0' ||
      state.currentGame.team2 !== '0' ||
      state.sets[0].team1 > 0 ||
      state.sets[0].team2 > 0);

  return (
    <div style={{ minHeight: '100dvh', background: 'var(--bg-deep)' }}>
      {/* FLOW 1: Auth Screen (only if ENABLE_AUTH_REQUIRED is true) */}
      {currentView === 'auth' && FEATURE_FLAGS.ENABLE_AUTH_REQUIRED && (
        <Suspense fallback={<div style={{ minHeight: '100dvh', background: 'var(--bg-deep)' }} />}>
          <AuthScreen onAuthenticated={handleUserAuthenticated} />
        </Suspense>
      )}

      {/* FLOW 2: Instant Quick Match Home (MVP Default) OR Full Host Dashboard (if ENABLE_SOCIAL) */}
      {(currentView === 'host_dashboard' || (currentView === 'auth' && !FEATURE_FLAGS.ENABLE_AUTH_REQUIRED)) && (
        FEATURE_FLAGS.ENABLE_SOCIAL && currentUser ? (
          <Suspense fallback={<div style={{ minHeight: '100dvh', background: 'var(--bg-deep)' }} />}>
            <HostDashboardView
              user={currentUser}
              rules={rules}
              onUpdateRules={setRules}
              onProceedToLobby={() => handleProceedToLobby()}
              onOpenCommunity={() => setCurrentView('community')}
              onOpenBluetoothModal={() => setIsBluetoothModalOpen(true)}
              onOpenNotifications={() => setIsNotificationsModalOpen(true)}
              onOpenSubscriptionModal={() => setIsSubscriptionModalOpen(true)}
              onNavigateToGroups={() => setCurrentView('groups')}
              onStartMatch={() => setIsSetupModalOpen(true)}
              onLaunchScheduledMatch={(scheduledMatch: ScheduledMatch) => {
                const confirmedSlots = scheduledMatch.slots.filter(s => s.status === 'confirmed');
                const s1 = confirmedSlots[0];
                const s2 = confirmedSlots[1];
                const s3 = confirmedSlots[2];
                const s4 = confirmedSlots[3];

                setTeams({
                  team1: {
                    id: 'team1',
                    name: `${s1?.name?.split(' ')[0] || 'J1'} & ${s2?.name?.split(' ')[0] || 'J2'}`,
                    color: 'var(--team1-primary)',
                    player1: { id: s1?.playerId || 'p1', name: s1?.name || 'Jugador 1', avatar: s1?.avatar, position: 'drive' },
                    player2: { id: s2?.playerId || 'p2', name: s2?.name || 'Jugador 2', avatar: s2?.avatar, position: 'reves' }
                  },
                  team2: {
                    id: 'team2',
                    name: `${s3?.name?.split(' ')[0] || 'J3'} & ${s4?.name?.split(' ')[0] || 'J4'}`,
                    color: 'var(--team2-primary)',
                    player1: { id: s3?.playerId || 'p3', name: s3?.name || 'Jugador 3', avatar: s3?.avatar, position: 'drive' },
                    player2: { id: s4?.playerId || 'p4', name: s4?.name || 'Jugador 4', avatar: s4?.avatar, position: 'reves' }
                  }
                });

                const fullCourtName = `${scheduledMatch.clubName}${scheduledMatch.courtName ? ' • ' + scheduledMatch.courtName : ''}`;
                setRules(prev => ({ ...prev, courtName: fullCourtName }));
                import('./services/scheduleService').then(({ scheduleService }) => {
                  scheduleService.markInProgress(scheduledMatch.id, activeMatchId);
                });
                setIsSetupModalOpen(true);
              }}
              onOpenProfile={() => setCurrentView('user_profile')}
              onOpenAdmin={() => setCurrentView('admin')}
              onLogout={handleLogout}
            />
          </Suspense>
        ) : (
          <QuickMatchHomeView
            activeMatchId={activeMatchId}
            rules={rules}
            teams={teams}
            scoreState={state}
            hasActiveMatch={hasMatchProgress}
            onOpenSetup={() => setIsSetupModalOpen(true)}
            onQuickStartInstant={() => launchLiveScoreboard(rules, teams)}
            onResumeMatch={() => setCurrentView('scoreboard')}
            onOpenLobbyQr={() => handleProceedToLobby()}
            onOpenCourtTv={() => {
              const mId = ensureActiveMatchId();
              ensureHostMatchRoom(mId, rules, teams, state, 'scoreboard');
              setCurrentView('court_tv');
            }}
            onOpenAudioModal={() => setIsAudioModalOpen(true)}
            onJoinByCode={(code) => {
              if (typeof window !== 'undefined') {
                window.location.hash = `#match=${encodeURIComponent(code)}`;
              }
            }}
          />
        )
      )}

      {/* FLOW 2.1: Groups Module (only when ENABLE_GROUPS) */}
      {FEATURE_FLAGS.ENABLE_GROUPS && currentView === 'groups' && currentUser && (
        <Suspense fallback={<div style={{ minHeight: '100dvh', background: 'var(--bg-deep)' }} />}>
          <GroupsView
            currentUser={currentUser}
            onStartMatchWithPlayers={(confirmedPlayers) => {
              const newInit = createInitialMatchState(rules);
              if (confirmedPlayers.length >= 4) {
                const [cp1, cp2, cp3, cp4] = confirmedPlayers;
                const newTeams: { team1: Team; team2: Team } = {
                  team1: {
                    id: 'team1',
                    name: `${cp1.name.split(' ')[0]} & ${cp2.name.split(' ')[0]}`,
                    color: 'var(--team1-primary)',
                    player1: { id: cp1.id || 'p1', name: cp1.name, position: 'drive', elo: cp1.elo, category: cp1.category, avatar: cp1.avatar },
                    player2: { id: cp2.id || 'p2', name: cp2.name, position: 'reves', elo: cp2.elo, category: cp2.category, avatar: cp2.avatar }
                  },
                  team2: {
                    id: 'team2',
                    name: `${cp3.name.split(' ')[0]} & ${cp4.name.split(' ')[0]}`,
                    color: 'var(--team2-primary)',
                    player1: { id: cp3.id || 'p3', name: cp3.name, position: 'drive', elo: cp3.elo, category: cp3.category, avatar: cp3.avatar },
                    player2: { id: cp4.id || 'p4', name: cp4.name, position: 'reves', elo: cp4.elo, category: cp4.category, avatar: cp4.avatar }
                  }
                };
                setTeams(newTeams);
                if (activeMatchId) {
                  matchSyncService.updateMatchStatus(activeMatchId, 'scoreboard', newTeams);
                  matchSyncService.updateMatchScore(activeMatchId, newInit);
                }
              }
              setState(newInit);
              setHistory([]);
              setMatchElapsedSeconds(0);
              setCurrentView('scoreboard');
            }}
            onBackToDashboard={() => setCurrentView('host_dashboard')}
          />
        </Suspense>
      )}

      {/* FLOW 3: Real-Time Court QR Lobby (QRCodeSVG local, zero auth required) */}
      {currentView === 'lobby_qr' && (
        <MatchLobbyQrView
          rules={rules}
          teams={teams}
          hostUser={currentUser || {
            id: 'guest',
            name: teams.team1.player1.name && teams.team1.player1.name !== 'Jugador 1'
              ? teams.team1.player1.name
              : 'Anfitrión',
            email: 'host@padelmatch.web.app',
            category: '4ta',
            favoritePosition: 'drive',
            elo: 1200,
            loggedInAt: Date.now()
          }}
          matchId={activeMatchId}
          onConfirmPlayers={handleConfirmLobbyPlayers}
          onStartDirectScoreboard={(selectedPlayers) => {
            const newTeams = mapPlayersToTeams(selectedPlayers);
            launchLiveScoreboard(rules, newTeams);
          }}
          onOpenTvMode={() => {
            ensureHostMatchRoom(activeMatchId, rules, teams, state, 'scoreboard');
            setCurrentView('court_tv');
          }}
          onBackToDashboard={() => setCurrentView('host_dashboard')}
        />
      )}

      {/* FLOW 4: 2D Court Alignment & Partner Assignment (Optional) */}
      {currentView === 'court_enrollment' && (
        <Suspense fallback={<div style={{ minHeight: '100dvh', background: 'var(--bg-deep)' }} />}>
          <CourtEnrollmentView
            teams={teams}
            onUpdateTeams={(newTeams) => {
              setTeams(newTeams);
              if (activeMatchId) {
                matchSyncService.updateMatchStatus(activeMatchId, 'court_enrollment', newTeams);
              }
            }}
            onProceedToScoreboard={handleStartMatchFromCourt}
            courtName={rules.courtName || 'Pista Central'}
          />
        </Suspense>
      )}

      {/* FLOW 5: Mobile-First In-Court Live Scoreboard */}
      {currentView === 'scoreboard' && (
        <Scoreboard
          state={state}
          teams={teams}
          rules={rules}
          onScorePoint={handleScore}
          onUndo={handleUndo}
          onRepeatAnnouncement={handleRepeatAnnouncement}
          onOpenBluetoothModal={() => setIsBluetoothModalOpen(true)}
          onOpenAudioModal={() => setIsAudioModalOpen(true)}
          onOpenSetupModal={() => setIsSetupModalOpen(true)}
          onOpenQrModal={() => {
            const mId = ensureActiveMatchId();
            ensureHostMatchRoom(mId, rules, teams, state, 'scoreboard');
            setIsQrModalOpen(true);
          }}
          onNavigateToView={setCurrentView}
          isAudioSpeaking={isAudioSpeaking}
          isFullscreen={isFullscreen}
          onToggleFullscreen={toggleFullscreen}
          currentUser={currentUser}
          onResetMatch={handleResetMatch}
          onNewMatch={() => {
            if (!isHost && typeof window !== 'undefined') {
              window.location.hash = '';
            }
            setCurrentView('host_dashboard');
          }}
          onLogout={handleLogout}
          isSmartwatchActive={isSmartwatchActive}
          onToggleSmartwatch={handleToggleSmartwatch}
          onSkipRest={handleSkipRest}
          onTogglePause={handleTogglePause}
          onOpenFinishEarlyModal={() => setIsFinishEarlyModalOpen(true)}
          isGuestViewer={!isHost}
          hostName={syncedRoom?.hostName}
        />
      )}

      {/* FLOW 6: Participant Join View for QR Scans (#match=) */}
      {currentView === 'participant_join' && (
        syncedRoom ? (
          <MatchParticipantJoinView
            room={syncedRoom}
            currentUser={currentUser}
            onViewLiveScoreboard={() => setCurrentView('scoreboard')}
            onLogout={handleLogout}
            onExitRoom={() => {
              if (typeof window !== 'undefined') {
                window.location.hash = '';
              }
              setHashMatchId(null);
              setCurrentView('host_dashboard');
            }}
          />
        ) : (
          <div style={{
            minHeight: '100dvh',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'var(--bg-deep)',
            color: 'var(--text-main)',
            padding: '24px',
            textAlign: 'center'
          }}>
            {isLoadingRoom ? (
              <>
                <div className="pulsing-dot" style={{ width: '42px', height: '42px', color: 'var(--team1-primary)', marginBottom: '16px' }} />
                <h2 style={{ fontSize: '1.25rem', fontWeight: 800 }}>Conectando a la Cancha...</h2>
                <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', marginTop: '6px' }}>
                  Sincronizando partido en tiempo real
                </p>
              </>
            ) : (
              <>
                <h2 style={{ fontSize: '1.3rem', fontWeight: 800, color: 'var(--danger-primary)', marginBottom: '8px' }}>
                  Partido no encontrado
                </h2>
                <p style={{ color: 'var(--text-muted)', fontSize: '0.88rem', maxWidth: '360px', marginBottom: '20px' }}>
                  El código del partido no existe o la sala ya ha sido cerrada por el anfitrión.
                </p>
                <button
                  onClick={() => {
                    if (typeof window !== 'undefined') window.location.hash = '';
                    setHashMatchId(null);
                    setCurrentView('host_dashboard');
                  }}
                  className="btn btn-primary"
                  style={{ padding: '10px 20px', borderRadius: '10px' }}
                >
                  Ir al Inicio
                </button>
              </>
            )}
          </div>
        )
      )}

      {/* VIEW: Community Leaderboard & ELO Rankings (only when ENABLE_COMMUNITY_ELO) */}
      {FEATURE_FLAGS.ENABLE_COMMUNITY_ELO && currentView === 'community' && (
        <Suspense fallback={<div style={{ minHeight: '100dvh', background: 'var(--bg-deep)' }} />}>
          <CommunityDashboard
            currentUser={currentUser}
            onBackToScoreboard={() => setCurrentView(currentUser ? 'host_dashboard' : 'scoreboard')}
          />
        </Suspense>
      )}

      {/* VIEW: User Profile (only when ENABLE_USER_PROFILE) */}
      {FEATURE_FLAGS.ENABLE_USER_PROFILE && currentView === 'user_profile' && currentUser && (
        <Suspense fallback={<div style={{ minHeight: '100dvh', background: 'var(--bg-deep)' }} />}>
          <UserProfileView
            currentUser={currentUser}
            onBack={() => setCurrentView('host_dashboard')}
            onNavigateToView={(view) => setCurrentView(view)}
            onLogout={handleLogout}
          />
        </Suspense>
      )}

      {/* VIEW: Admin Central Control Panel (only when ENABLE_ADMIN) */}
      {FEATURE_FLAGS.ENABLE_ADMIN && currentView === 'admin' && (
        <Suspense fallback={<div style={{ minHeight: '100dvh', background: 'var(--bg-deep)' }} />}>
          <AdminDashboardView
            currentUser={currentUser}
            onBack={() => setCurrentView('host_dashboard')}
            onNavigateToView={(view) => setCurrentView(view)}
          />
        </Suspense>
      )}

      {/* VIEW: Giant Court TV Display (#tv=) */}
      {FEATURE_FLAGS.COURT_TV_MODE && currentView === 'court_tv' && (
        <Suspense fallback={<div style={{ minHeight: '100dvh', background: 'var(--bg-deep)' }} />}>
          <CourtTvDisplay
            state={state}
            teams={teams}
            rules={rules}
            elapsedSeconds={matchElapsedSeconds}
            onExitTvMode={() => setCurrentView(hasMatchProgress ? 'scoreboard' : 'host_dashboard')}
          />
        </Suspense>
      )}

      {/* VIEW: Ultra-Light Circular Smartwatch Web Remote (#watch / #watch=CODE) */}
      {currentView === 'watch_remote' && (
        <Suspense fallback={<div style={{ minHeight: '100vh', background: '#000000' }} />}>
          <WatchRemoteView initialMatchId={hashMatchId} />
        </Suspense>
      )}

      {/* Hardware Bluetooth Shutter & Ring Remote Calibration Modal (only when enabled) */}
      {FEATURE_FLAGS.ENABLE_BLUETOOTH_CALIBRATION && isBluetoothModalOpen && (
        <Suspense fallback={null}>
          <BluetoothCalibrationModal
            isOpen={isBluetoothModalOpen}
            onClose={() => setIsBluetoothModalOpen(false)}
            currentMapping={keyMapping}
            onUpdateMapping={() => {}}
          />
        </Suspense>
      )}

      {/* Audio / Voice TTS Settings Modal */}
      <AudioSettingsModal
        isOpen={isAudioModalOpen}
        onClose={() => setIsAudioModalOpen(false)}
        settings={ttsSettings}
        onUpdateSettings={setTtsSettings}
      />

      {/* Match Setup & Rules Configuration Modal (Setup Express) */}
      <MatchSetupModal
        isOpen={isSetupModalOpen}
        onClose={() => setIsSetupModalOpen(false)}
        currentUser={currentUser}
        rules={rules}
        teams={teams}
        onProceedToLobby={(newRules, newTeams) => handleProceedToLobby(newRules, newTeams)}
        onStartMatch={(newRules, newTeams) => launchLiveScoreboard(newRules, newTeams)}
      />

      {/* QR Code Share Modal (#match= and #tv=) */}
      <QrShareModal
        isOpen={isQrModalOpen}
        onClose={() => setIsQrModalOpen(false)}
        matchId={activeMatchId}
        courtName={rules.courtName || 'Pista Central'}
        team1Name={teams.team1.name}
        team2Name={teams.team2.name}
        onOpenTvMode={() => {
          const mId = ensureActiveMatchId();
          ensureHostMatchRoom(mId, rules, teams, state, 'scoreboard');
          setCurrentView('court_tv');
        }}
      />

      {/* Finish Match Early / Incomplete Match Modal */}
      <FinishMatchEarlyModal
        isOpen={isFinishEarlyModalOpen}
        onClose={() => setIsFinishEarlyModalOpen(false)}
        state={state}
        teams={teams}
        onConfirmFinish={handleConfirmEarlyFinish}
      />

      {/* Match Victory, Confetti & Share Card Modal */}
      {isVictoryModalOpen && (
        <Suspense fallback={null}>
          <MatchVictoryModal
            isOpen={isVictoryModalOpen}
            state={state}
            teams={teams}
            rules={rules}
            matchElapsedSeconds={matchElapsedSeconds}
            onRematch={handleRematch}
            onNewMatch={() => {
              setIsVictoryModalOpen(false);
              setCurrentView('host_dashboard');
            }}
          />
        </Suspense>
      )}

      {/* Notifications Modal (only when ENABLE_NOTIFICATIONS) */}
      {FEATURE_FLAGS.ENABLE_NOTIFICATIONS && isNotificationsModalOpen && (
        <Suspense fallback={null}>
          <NotificationsModal
            isOpen={isNotificationsModalOpen}
            onClose={() => setIsNotificationsModalOpen(false)}
          />
        </Suspense>
      )}

      {/* Automatic Guided PWA Installation Prompt (hidden during live Scoreboard, Court TV & Watch Remote) */}
      {currentView !== 'scoreboard' && currentView !== 'court_tv' && currentView !== 'watch_remote' && (
        <InstallPwaPrompt />
      )}

      {/* Persistent Floating Live Match Widget */}
      {hasMatchProgress &&
       currentView !== 'scoreboard' && currentView !== 'court_tv' && currentView !== 'watch_remote' && currentView !== 'auth' && (
        <FloatingActiveMatchWidget
          state={state}
          teams={teams}
          onResumeMatch={() => setCurrentView('scoreboard')}
          onFinishEarly={() => setIsFinishEarlyModalOpen(true)}
        />
      )}

      {/* Mobile-First Bottom Navigation Bar (3 core MVP actions) */}
      <BottomNavBar
        currentView={currentView}
        onNavigate={setCurrentView}
        onOpenMenu={() => setIsGlobalDrawerOpen(true)}
        onQuickStartMatch={() => {
          if (hasMatchProgress) {
            setCurrentView('scoreboard');
          } else {
            setIsSetupModalOpen(true);
          }
        }}
      />

      {/* Global Mobile Drawer Menu */}
      <MobileDrawerMenu
        isOpen={isGlobalDrawerOpen}
        onClose={() => setIsGlobalDrawerOpen(false)}
        currentUser={currentUser}
        isSmartwatchActive={isSmartwatchActive}
        onToggleSmartwatch={handleToggleSmartwatch}
        onOpenBluetoothModal={() => setIsBluetoothModalOpen(true)}
        onOpenAudioModal={() => setIsAudioModalOpen(true)}
        onOpenCourtAlignment={() => setCurrentView('court_enrollment')}
        onOpenTvMode={() => {
          const mId = ensureActiveMatchId();
          ensureHostMatchRoom(mId, rules, teams, state, 'scoreboard');
          setCurrentView('court_tv');
        }}
        onOpenCommunity={() => setCurrentView('community')}
        onOpenProfile={() => setCurrentView('user_profile')}
        onOpenAdmin={() => setCurrentView('admin')}
        onResetMatch={handleResetMatch}
        onNewMatch={() => setCurrentView('host_dashboard')}
        onLogout={handleLogout}
        isFullscreen={isFullscreen}
        onToggleFullscreen={toggleFullscreen}
        onOpenSetupModal={() => setIsSetupModalOpen(true)}
        onOpenQrModal={() => {
          const mId = ensureActiveMatchId();
          ensureHostMatchRoom(mId, rules, teams, state, 'scoreboard');
          setIsQrModalOpen(true);
        }}
        isPaused={state.isPaused}
        onTogglePause={handleTogglePause}
        onOpenFinishEarlyModal={() => setIsFinishEarlyModalOpen(true)}
        onOpenSubscriptionModal={() => {
          setIsGlobalDrawerOpen(false);
          setIsSubscriptionModalOpen(true);
        }}
      />

      {/* Subscription Plans Modal (only when ENABLE_SUBSCRIPTIONS) */}
      {FEATURE_FLAGS.ENABLE_SUBSCRIPTIONS && isSubscriptionModalOpen && (
        <Suspense fallback={null}>
          <SubscriptionPlansModal
            isOpen={isSubscriptionModalOpen}
            onClose={() => setIsSubscriptionModalOpen(false)}
            currentUser={currentUser}
          />
        </Suspense>
      )}

      {/* Public / WhatsApp Match Invite Modal (only when ENABLE_SCHEDULE) */}
      {FEATURE_FLAGS.ENABLE_SCHEDULE && publicInviteMatchId && (
        <Suspense fallback={null}>
          <PublicMatchInviteModal
            matchId={publicInviteMatchId}
            currentUser={currentUser}
            onClose={() => {
              setPublicInviteMatchId(null);
              if (typeof window !== 'undefined' && window.location.hash.includes('match-invite=')) {
                window.location.hash = '';
              }
            }}
            onMatchConfirmed={() => {
              setCurrentView('host_dashboard');
            }}
          />
        </Suspense>
      )}
    </div>
  );
}

export default App;
