import React, { useState, useEffect, useRef, useCallback } from 'react';
import { matchSyncService } from '../services/matchSyncService';
import type { SyncedMatchRoom, RemoteWatchAction } from '../services/matchSyncService';

interface Props {
  initialMatchId: string | null;
}

const LAST_WATCH_ROOM_KEY = 'padel_watch_last_room_id';

function normalizeRoomCode(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  if (!cleaned) return '';
  if (cleaned.startsWith('PADEL-')) return cleaned;
  return `PADEL-${cleaned}`;
}

function shortRoomCode(matchId: string): string {
  return matchId.replace(/^PADEL-/i, '');
}

function triggerWatchVibration(pattern: number | number[]) {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // Ignore on browsers without vibration support
  }
}

export const WatchRemoteView: React.FC<Props> = ({ initialMatchId }) => {
  const [roomId, setRoomId] = useState<string>(() => {
    if (initialMatchId) return normalizeRoomCode(initialMatchId);
    try {
      const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(LAST_WATCH_ROOM_KEY) : null;
      return saved ? normalizeRoomCode(saved) : '';
    } catch {
      return '';
    }
  });

  const [codeInput, setCodeInput] = useState<string>(() => shortRoomCode(initialMatchId || ''));
  const [isEditingCode, setIsEditingCode] = useState<boolean>(() => !initialMatchId && !roomId);
  const [room, setRoom] = useState<SyncedMatchRoom | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(() => !!roomId);
  const [flashTarget, setFlashTarget] = useState<RemoteWatchAction | null>(null);
  const [sendingAction, setSendingAction] = useState<RemoteWatchAction | null>(null);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const lastTapRef = useRef<number>(0);

  // Sync if URL hash changes externally
  useEffect(() => {
    if (initialMatchId) {
      const normalized = normalizeRoomCode(initialMatchId);
      setRoomId(normalized);
      setCodeInput(shortRoomCode(normalized));
      setIsEditingCode(false);
    }
  }, [initialMatchId]);

  // Subscribe to Firestore match room in real time
  useEffect(() => {
    if (!roomId || isEditingCode) {
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(LAST_WATCH_ROOM_KEY, roomId);
      }
    } catch {
      // ignore storage quota errors
    }

    const unsubscribe = matchSyncService.subscribeMatchRoom(roomId, (nextRoom) => {
      setRoom(nextRoom);
      setIsLoading(false);
    });

    return () => unsubscribe();
  }, [roomId, isEditingCode]);

  const sendCommand = useCallback(async (action: RemoteWatchAction) => {
    if (!roomId || !room) return;

    const now = Date.now();
    // 500ms debounce to avoid accidental double taps on wet/sweaty watch screen
    if (now - lastTapRef.current < 500) {
      return;
    }
    lastTapRef.current = now;

    if (action === 'team1') {
      triggerWatchVibration(45);
    } else if (action === 'team2') {
      triggerWatchVibration([35, 55, 35]);
    } else if (action === 'undo') {
      triggerWatchVibration(120);
    } else {
      triggerWatchVibration(30);
    }

    setFlashTarget(action);
    setSendingAction(action);
    setTimeout(() => setFlashTarget(null), 260);

    const ok = await matchSyncService.sendRemoteCommand(roomId, action);
    setSendingAction(null);

    if (!ok) {
      setStatusMessage('Sin conexión');
      setTimeout(() => setStatusMessage(''), 2000);
    } else if (action === 'undo') {
      setStatusMessage('DESHECHO');
      setTimeout(() => setStatusMessage(''), 1200);
    } else if (action === 'repeat') {
      setStatusMessage('VOZ ENVIADA');
      setTimeout(() => setStatusMessage(''), 1200);
    }
  }, [roomId, room]);

  const handleConnectSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = normalizeRoomCode(codeInput);
    if (!normalized || normalized === 'PADEL-') return;
    setRoomId(normalized);
    setIsEditingCode(false);
    if (typeof window !== 'undefined') {
      window.location.hash = `#watch=${encodeURIComponent(normalized)}`;
    }
  };

  // SCREEN 1: Code Entry / Room Switcher (Circular 360x360 Safe)
  if (isEditingCode || !roomId) {
    return (
      <div style={watchRootStyle}>
        <form onSubmit={handleConnectSubmit} style={connectCardStyle}>
          <div style={watchBrandTitleStyle}>PADELMATCH</div>
          <div style={watchSubtitleStyle}>Código de sala (5 caracteres)</div>

          <div style={codeInputRowStyle}>
            <span style={prefixBadgeStyle}>PADEL-</span>
            <input
              type="text"
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
              placeholder="AB12C"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="characters"
              spellCheck={false}
              style={codeInputStyle}
            />
          </div>

          <button type="submit" style={connectBtnStyle}>
            CONECTAR RELOJ
          </button>

          {roomId && (
            <button
              type="button"
              onClick={() => setIsEditingCode(false)}
              style={cancelLinkBtnStyle}
            >
              Volver a {shortRoomCode(roomId)}
            </button>
          )}
        </form>
      </div>
    );
  }

  // SCREEN 2: Loading or Room Not Found
  if (isLoading || !room) {
    return (
      <div style={watchRootStyle}>
        <div style={connectCardStyle}>
          <div style={watchBrandTitleStyle}>{isLoading ? 'CONECTANDO...' : 'SALA NO ACTIVA'}</div>
          <div style={roomCodeBigStyle}>{shortRoomCode(roomId)}</div>
          <div style={watchSubtitleStyle}>
            {isLoading
              ? 'Sincronizando con celular...'
              : 'Inicia el partido en tu celular primero'}
          </div>
          <button
            type="button"
            onClick={() => {
              setCodeInput(shortRoomCode(roomId));
              setIsEditingCode(true);
            }}
            style={connectBtnStyle}
          >
            CAMBIAR CÓDIGO
          </button>
        </div>
      </div>
    );
  }

  const scoreState = room.scoreState;
  const curSet = scoreState?.sets?.[scoreState.currentSetIndex] || { team1: 0, team2: 0 };
  const t1Name = (room.teams?.team1?.name || 'NOSOTROS').toUpperCase();
  const t2Name = (room.teams?.team2?.name || 'ELLOS').toUpperCase();
  const t1Points = String(scoreState?.currentGame?.team1 ?? '0');
  const t2Points = String(scoreState?.currentGame?.team2 ?? '0');
  const isT1Serving = scoreState?.servingTeam === 'team1';
  const isGoldenPoint =
    !scoreState?.isTieBreak &&
    room.rules?.gameRule === 'golden_point' &&
    t1Points === '40' &&
    t2Points === '40';

  // SCREEN 3: Active 50/50 Split-Screen Watch Remote (Circular 360x360 OLED)
  return (
    <div style={watchRootStyle}>
      {/* TOP HALF: TEAM 1 (NOSOTROS) */}
      <button
        type="button"
        onClick={() => sendCommand('team1')}
        style={{
          ...halfButtonBaseStyle,
          backgroundColor: flashTarget === 'team1' ? '#00E676' : '#052e1c',
          color: flashTarget === 'team1' ? '#000000' : '#ffffff',
          borderBottom: '2px solid #00E676',
          paddingTop: '18px',
          paddingBottom: '24px'
        }}
        aria-label={`Sumar punto para ${t1Name}`}
      >
        <div style={teamHeaderRowStyle}>
          {isT1Serving && <span style={serveDotStyle} aria-hidden="true">●</span>}
          <span style={{
            ...teamLabelStyle,
            color: flashTarget === 'team1' ? '#000000' : '#69f0ae'
          }}>
            {t1Name}
          </span>
          <span style={{
            ...gamesPillStyle,
            backgroundColor: flashTarget === 'team1' ? 'rgba(0,0,0,0.2)' : 'rgba(0,230,118,0.2)',
            color: flashTarget === 'team1' ? '#000000' : '#00E676'
          }}>
            G {curSet.team1}
          </span>
        </div>

        <div style={giantScoreStyle}>
          {t1Points}
        </div>
      </button>

      {/* BOTTOM HALF: TEAM 2 (ELLOS) */}
      <button
        type="button"
        onClick={() => sendCommand('team2')}
        style={{
          ...halfButtonBaseStyle,
          backgroundColor: flashTarget === 'team2' ? '#00B0FF' : '#071f36',
          color: flashTarget === 'team2' ? '#000000' : '#ffffff',
          borderTop: '2px solid #00B0FF',
          paddingTop: '24px',
          paddingBottom: '18px'
        }}
        aria-label={`Sumar punto para ${t2Name}`}
      >
        <div style={giantScoreStyle}>
          {t2Points}
        </div>

        <div style={teamHeaderRowStyle}>
          {!isT1Serving && <span style={{ ...serveDotStyle, color: '#00B0FF' }} aria-hidden="true">●</span>}
          <span style={{
            ...teamLabelStyle,
            color: flashTarget === 'team2' ? '#000000' : '#80d8ff'
          }}>
            {t2Name}
          </span>
          <span style={{
            ...gamesPillStyle,
            backgroundColor: flashTarget === 'team2' ? 'rgba(0,0,0,0.2)' : 'rgba(0,176,255,0.22)',
            color: flashTarget === 'team2' ? '#000000' : '#40c4ff'
          }}>
            G {curSet.team2}
          </span>
        </div>
      </button>

      {/* FLOATING CENTER CONTROL STRIP (Undo + Room/Status + Repeat Voice) */}
      <div style={centerBarStyle}>
        <button
          type="button"
          onClick={() => sendCommand('undo')}
          style={{
            ...centerActionBtnStyle,
            backgroundColor: flashTarget === 'undo' ? '#fbbf24' : '#1e293b',
            color: flashTarget === 'undo' ? '#000000' : '#fbbf24',
            borderColor: '#fbbf24'
          }}
          aria-label="Deshacer último punto"
        >
          ↩
        </button>

        <button
          type="button"
          onClick={() => {
            setCodeInput(shortRoomCode(roomId));
            setIsEditingCode(true);
          }}
          style={centerStatusPillStyle}
          aria-label="Cambiar código de sala"
        >
          <span
            style={{
              display: 'inline-block',
              width: '8px',
              height: '8px',
              borderRadius: '50%',
              backgroundColor: sendingAction ? '#fbbf24' : '#00E676',
              marginRight: '6px'
            }}
          />
          <span>
            {statusMessage
              ? statusMessage
              : isGoldenPoint
                ? 'ORO'
                : scoreState?.isTieBreak
                  ? 'TB'
                  : `S${(scoreState?.currentSetIndex ?? 0) + 1} • ${shortRoomCode(roomId)}`}
          </span>
        </button>

        <button
          type="button"
          onClick={() => sendCommand('repeat')}
          style={{
            ...centerActionBtnStyle,
            backgroundColor: flashTarget === 'repeat' ? '#38bdf8' : '#1e293b',
            color: flashTarget === 'repeat' ? '#000000' : '#e2e8f0',
            borderColor: '#64748b'
          }}
          aria-label="Repetir marcador por voz"
        >
          🔊
        </button>
      </div>
    </div>
  );
};

// Pure inline styles compatible with older Tizen Samsung Internet browsers
const watchRootStyle: React.CSSProperties = {
  position: 'fixed',
  top: 0,
  left: 0,
  right: 0,
  bottom: 0,
  width: '100vw',
  height: '100vh',
  backgroundColor: '#000000',
  color: '#ffffff',
  display: 'flex',
  flexDirection: 'column',
  overflow: 'hidden',
  touchAction: 'manipulation',
  userSelect: 'none',
  WebkitUserSelect: 'none',
  WebkitTapHighlightColor: 'transparent',
  zIndex: 2000,
  fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, sans-serif'
};

const halfButtonBaseStyle: React.CSSProperties = {
  flex: 1,
  width: '100%',
  border: 'none',
  margin: 0,
  paddingLeft: '24px',
  paddingRight: '24px',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer',
  outline: 'none',
  transition: 'background-color 0.12s ease'
};

const teamHeaderRowStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  maxWidth: '84%'
};

const serveDotStyle: React.CSSProperties = {
  color: '#00E676',
  fontSize: '0.8rem',
  marginRight: '6px'
};

const teamLabelStyle: React.CSSProperties = {
  fontSize: '0.82rem',
  fontWeight: 800,
  letterSpacing: '0.04em',
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  maxWidth: '150px'
};

const gamesPillStyle: React.CSSProperties = {
  marginLeft: '8px',
  padding: '2px 7px',
  borderRadius: '999px',
  fontSize: '0.75rem',
  fontWeight: 900
};

const giantScoreStyle: React.CSSProperties = {
  fontSize: 'clamp(3.6rem, 24vw, 5.2rem)',
  fontWeight: 900,
  lineHeight: 0.95,
  letterSpacing: '-0.03em',
  marginTop: '2px',
  marginBottom: '2px'
};

const centerBarStyle: React.CSSProperties = {
  position: 'fixed',
  top: '50%',
  left: '50%',
  transform: 'translate(-50%, -50%)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  zIndex: 2010
};

const centerActionBtnStyle: React.CSSProperties = {
  width: '42px',
  height: '42px',
  borderRadius: '50%',
  border: '2px solid #fbbf24',
  fontSize: '1.15rem',
  fontWeight: 900,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer',
  boxShadow: '0 4px 12px rgba(0, 0, 0, 0.75)',
  padding: 0
};

const centerStatusPillStyle: React.CSSProperties = {
  height: '36px',
  padding: '0 12px',
  marginLeft: '8px',
  marginRight: '8px',
  borderRadius: '999px',
  border: '1.5px solid #475569',
  backgroundColor: '#0f172a',
  color: '#f8fafc',
  fontSize: '0.75rem',
  fontWeight: 800,
  letterSpacing: '0.04em',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer',
  boxShadow: '0 4px 12px rgba(0, 0, 0, 0.75)',
  whiteSpace: 'nowrap'
};

const connectCardStyle: React.CSSProperties = {
  flex: 1,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  padding: '28px 24px',
  textAlign: 'center'
};

const watchBrandTitleStyle: React.CSSProperties = {
  fontSize: '0.88rem',
  fontWeight: 900,
  letterSpacing: '0.1em',
  color: '#00E676',
  marginBottom: '6px'
};

const watchSubtitleStyle: React.CSSProperties = {
  fontSize: '0.78rem',
  color: '#cbd5e1',
  marginBottom: '12px',
  maxWidth: '240px'
};

const roomCodeBigStyle: React.CSSProperties = {
  fontSize: '1.6rem',
  fontWeight: 900,
  letterSpacing: '0.12em',
  color: '#ffffff',
  marginBottom: '8px'
};

const codeInputRowStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  backgroundColor: '#ffffff',
  borderRadius: '12px',
  padding: '6px 10px',
  marginBottom: '12px',
  width: '100%',
  maxWidth: '230px',
  boxSizing: 'border-box'
};

const prefixBadgeStyle: React.CSSProperties = {
  fontSize: '0.82rem',
  fontWeight: 900,
  color: '#475569',
  marginRight: '4px'
};

const codeInputStyle: React.CSSProperties = {
  width: '110px',
  border: 'none',
  outline: 'none',
  backgroundColor: '#ffffff',
  color: '#0f172a',
  fontSize: '1.15rem',
  fontWeight: 900,
  letterSpacing: '0.1em',
  textTransform: 'uppercase'
};

const connectBtnStyle: React.CSSProperties = {
  width: '100%',
  maxWidth: '210px',
  padding: '12px 16px',
  borderRadius: '999px',
  border: 'none',
  backgroundColor: '#00E676',
  color: '#000000',
  fontSize: '0.86rem',
  fontWeight: 900,
  letterSpacing: '0.04em',
  cursor: 'pointer'
};

const cancelLinkBtnStyle: React.CSSProperties = {
  marginTop: '10px',
  background: 'transparent',
  border: 'none',
  color: '#94a3b8',
  fontSize: '0.76rem',
  fontWeight: 700,
  cursor: 'pointer'
};
