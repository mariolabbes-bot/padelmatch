import React, { useState, useEffect } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import type { MatchRules, CommunityPlayer, Team } from '../types/padel';
import type { UserSession } from '../services/authService';
import { matchSyncService } from '../services/matchSyncService';
import { CANONICAL_APP_URL, FEATURE_FLAGS } from '../config/featureFlags';
import { 
  QrCode, 
  Users, 
  UserPlus, 
  CheckCircle2, 
  Clock, 
  Trash2, 
  Copy, 
  Check, 
  ChevronRight, 
  ArrowLeft,
  Tv,
  Share2,
  Play
} from 'lucide-react';

interface Props {
  rules: MatchRules;
  teams?: { team1: Team; team2: Team };
  hostUser: UserSession;
  matchId: string;
  onConfirmPlayers: (selectedPlayers: [CommunityPlayer, CommunityPlayer, CommunityPlayer, CommunityPlayer]) => void;
  onStartDirectScoreboard?: (selectedPlayers: [CommunityPlayer, CommunityPlayer, CommunityPlayer, CommunityPlayer]) => void;
  onOpenTvMode?: () => void;
  onBackToDashboard: () => void;
}

export const MatchLobbyQrView: React.FC<Props> = ({
  rules,
  teams,
  hostUser,
  matchId,
  onConfirmPlayers,
  onStartDirectScoreboard,
  onOpenTvMode,
  onBackToDashboard
}) => {
  // 4 Player Slots (zero communityService subscription needed in MVP)
  const [slot1] = useState<CommunityPlayer>(() => ({
    id: hostUser.id || 'host-player',
    name: teams?.team1.player1.name && teams.team1.player1.name !== 'Jugador 1'
      ? teams.team1.player1.name
      : hostUser.name || 'Anfitrión',
    email: hostUser.email,
    elo: hostUser.elo || 1200,
    category: hostUser.category || '4ta',
    matchesPlayed: 0,
    matchesWon: 0,
    winStreak: 0,
    favoritePosition: hostUser.favoritePosition || 'drive'
  }));
  const [slot2, setSlot2] = useState<CommunityPlayer | null>(null);
  const [slot3, setSlot3] = useState<CommunityPlayer | null>(null);
  const [slot4, setSlot4] = useState<CommunityPlayer | null>(null);

  const [activeSlotTarget, setActiveSlotTarget] = useState<2 | 3 | 4 | null>(null);
  const [newPlayerName, setNewPlayerName] = useState('');
  const [copiedLink, setCopiedLink] = useState<'match' | 'tv' | null>(null);

  // Real-time synchronization with Firestore
  useEffect(() => {
    const p1 = slot1;
    // 1. Create or sync room document so guest phones scanning the QR can connect
    matchSyncService.createOrUpdateMatchRoom({
      id: matchId,
      hostId: hostUser.id,
      hostName: hostUser.name,
      courtName: rules.courtName || 'Pista Central',
      rules,
      status: 'lobby',
      slots: {
        slot1: p1,
        slot2,
        slot3,
        slot4
      },
      teams: teams || {
        team1: {
          id: 'team1',
          name: 'Pareja 1',
          color: '#00e676',
          player1: { id: p1.id, name: p1.name, position: 'drive', elo: p1.elo },
          player2: { id: 'p2', name: 'Jugador 2', position: 'reves', elo: 1200 }
        },
        team2: {
          id: 'team2',
          name: 'Pareja 2',
          color: '#00b0ff',
          player1: { id: 'p3', name: 'Jugador 3', position: 'drive', elo: 1200 },
          player2: { id: 'p4', name: 'Jugador 4', position: 'reves', elo: 1200 }
        }
      },
      scoreState: {
        sets: [{ team1: 0, team2: 0 }],
        currentSetIndex: 0,
        currentGame: { team1: '0', team2: '0' },
        isTieBreak: false,
        isSuperTieBreak: false,
        servingTeam: 'team1',
        servingPlayer: 1,
        sideChangeNeeded: false,
        isMatchOver: false,
        lastEventAnnouncement: 'Listo para jugar'
      },
      createdAt: Date.now(),
      updatedAt: Date.now()
    });

    // 2. Listen to guest enrollments in real time
    const unsubscribe = matchSyncService.subscribeMatchRoom(matchId, (room) => {
      if (!room) return;
      if (room.slots) {
        if (room.slots.slot2 !== undefined) setSlot2(room.slots.slot2);
        if (room.slots.slot3 !== undefined) setSlot3(room.slots.slot3);
        if (room.slots.slot4 !== undefined) setSlot4(room.slots.slot4);
      }
    });

    return () => unsubscribe();
  }, [matchId, hostUser.id, hostUser.name, rules]);

  const availablePlayers: CommunityPlayer[] = [];

  const resolveShareOrigin = (): string => {
    if (typeof window === 'undefined') return CANONICAL_APP_URL;
    const { origin, hostname, protocol } = window.location;
    if (
      !origin ||
      protocol === 'file:' ||
      hostname === 'localhost' ||
      hostname === '127.0.0.1'
    ) {
      return CANONICAL_APP_URL;
    }
    return origin;
  };

  // Current Share URLs with hash
  const shareOrigin = resolveShareOrigin();
  const shareUrl = `${shareOrigin}/#match=${encodeURIComponent(matchId)}`;
  const tvShareUrl = `${shareOrigin}/#tv=${encodeURIComponent(matchId)}`;

  const handleCopyLink = (target: 'match' | 'tv') => {
    const url = target === 'match' ? shareUrl : tvShareUrl;
    navigator.clipboard.writeText(url).then(() => {
      setCopiedLink(target);
      setTimeout(() => setCopiedLink(null), 2500);
    }).catch(() => {});
  };

  const handleShareWhatsApp = () => {
    const text =
      `🎾 *Únete al partido en ${rules.courtName || 'PadelMatch'}*\n` +
      `Sala: ${matchId}\n\n` +
      `Toca el enlace para entrar en 1 toque:\n${shareUrl}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
  };

  const handleSelectPlayer = (player: CommunityPlayer) => {
    if (activeSlotTarget === 2) {
      setSlot2(player);
      matchSyncService.joinSlot(matchId, 'slot2', player);
    } else if (activeSlotTarget === 3) {
      setSlot3(player);
      matchSyncService.joinSlot(matchId, 'slot3', player);
    } else if (activeSlotTarget === 4) {
      setSlot4(player);
      matchSyncService.joinSlot(matchId, 'slot4', player);
    }
    setActiveSlotTarget(null);
    setNewPlayerName('');
  };

  const handleRemoveSlot = (slotKey: 'slot2' | 'slot3' | 'slot4') => {
    if (slotKey === 'slot2') setSlot2(null);
    if (slotKey === 'slot3') setSlot3(null);
    if (slotKey === 'slot4') setSlot4(null);
    matchSyncService.leaveSlot(matchId, slotKey);
  };

  const handleCreateAndAssignPlayer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPlayerName.trim()) return;

    const created: CommunityPlayer = {
      id: `guest-${Math.random().toString(36).substring(2, 8)}`,
      name: newPlayerName.trim(),
      elo: 1200,
      category: '4ta',
      matchesPlayed: 0,
      matchesWon: 0,
      winStreak: 0,
      favoritePosition: 'ambas',
      leadSource: 'qr_guest'
    };

    handleSelectPlayer(created);
  };

  const buildResolvedPlayers = (): [CommunityPlayer, CommunityPlayer, CommunityPlayer, CommunityPlayer] => {
    const fallbackPlayer = (id: string, name: string, pos: 'drive' | 'reves'): CommunityPlayer => ({
      id,
      name,
      elo: 1200,
      category: '4ta',
      matchesPlayed: 0,
      matchesWon: 0,
      winStreak: 0,
      favoritePosition: pos
    });

    return [
      slot1,
      slot2 || fallbackPlayer(teams?.team1.player2.id || 'p2', teams?.team1.player2.name || 'Jugador 2', 'reves'),
      slot3 || fallbackPlayer(teams?.team2.player1.id || 'p3', teams?.team2.player1.name || 'Jugador 3', 'drive'),
      slot4 || fallbackPlayer(teams?.team2.player2.id || 'p4', teams?.team2.player2.name || 'Jugador 4', 'reves')
    ];
  };

  const handleProceedToAlignment = () => {
    const resolved = buildResolvedPlayers();
    matchSyncService.updateMatchStatus(matchId, 'court_enrollment');
    onConfirmPlayers(resolved);
  };

  const handleStartDirect = () => {
    const resolved = buildResolvedPlayers();
    if (onStartDirectScoreboard) {
      onStartDirectScoreboard(resolved);
    } else {
      handleProceedToAlignment();
    }
  };

  const renderSlotCard = (
    slotNumber: number,
    player: CommunityPlayer | null,
    onRemove?: () => void,
    onAdd?: () => void
  ) => {
    return (
      <div 
        style={{
          ...slotCardStyle,
          borderColor: player ? 'rgba(0, 230, 118, 0.4)' : 'var(--border-subtle)',
          background: player ? 'var(--bg-card)' : 'rgba(0, 0, 0, 0.2)'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div 
            style={{
              width: '40px',
              height: '40px',
              borderRadius: '50%',
              background: player ? 'var(--team1-gradient)' : 'var(--bg-elevated)',
              color: player ? '#070a10' : 'var(--text-muted)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 800,
              fontSize: '0.95rem'
            }}
          >
            {slotNumber}
          </div>

          <div>
            {player ? (
              <>
                <div style={{ fontWeight: 800, fontSize: '0.95rem', color: 'var(--text-main)' }}>
                  {player.name}
                  {slotNumber === 1 && (
                    <span style={hostBadgeStyle}>ANFITRIÓN</span>
                  )}
                </div>
                {FEATURE_FLAGS.ENABLE_COMMUNITY_ELO && (
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'flex', gap: '8px', marginTop: '2px' }}>
                    <span>Cat: {player.category}</span>
                    <span>•</span>
                    <span style={{ color: 'var(--gold-primary)' }}>ELO: {player.elo}</span>
                  </div>
                )}
              </>
            ) : (
              <div>
                <div style={{ fontWeight: 600, fontSize: '0.9rem', color: 'var(--text-muted)' }}>
                  Jugador {slotNumber} (Esperando)
                </div>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>
                  Escanea el código QR o añádelo abajo
                </div>
              </div>
            )}
          </div>
        </div>

        <div>
          {player && slotNumber !== 1 ? (
            <button
              onClick={onRemove}
              style={iconBtnStyle}
              title="Quitar jugador"
            >
              <Trash2 size={16} color="var(--danger-primary)" />
            </button>
          ) : !player ? (
            <button
              onClick={onAdd}
              style={addSlotBtnStyle}
            >
              <UserPlus size={14} />
              <span>Agregar</span>
            </button>
          ) : (
            <CheckCircle2 size={20} color="var(--team1-primary)" />
          )}
        </div>
      </div>
    );
  };

  return (
    <div style={containerStyle}>
      {/* Top Header */}
      <header style={headerStyle}>
        <button onClick={onBackToDashboard} style={backBtnStyle}>
          <ArrowLeft size={18} />
          <span>Inicio</span>
        </button>

        <div style={{ textAlign: 'center' }}>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
            SALA DE ESPERA
          </div>
          <div style={{ fontWeight: 900, fontSize: '1.05rem', color: 'var(--team1-primary)' }}>
            {matchId}
          </div>
        </div>

        <div style={{ width: '80px' }} />
      </header>

      {/* Main Content Layout */}
      <div style={contentGridStyle}>
        {/* Left Column: QR Code & Link */}
        <div style={qrCardStyle} className="glass-panel">
          <div style={{ textAlign: 'center', marginBottom: '16px' }}>
            <span className="badge badge-team1" style={{ marginBottom: '8px' }}>
              <QrCode size={12} />
              CÓDIGO QR EN CANCHA
            </span>
            <h2 style={{ fontSize: '1.2rem', fontWeight: 800 }}>Escanear para Sumarse</h2>
            <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginTop: '4px' }}>
              Los participantes pueden apuntar la cámara de su celular
            </p>
          </div>

          <div style={qrWrapperStyle}>
            <QRCodeSVG
              value={shareUrl}
              size={220}
              bgColor="#ffffff"
              fgColor="#070a10"
              level="H"
              includeMargin={true}
            />
          </div>

          <div style={{ marginTop: '16px', width: '100%', display: 'flex', gap: '8px' }}>
            <input 
              type="text" 
              readOnly 
              value={shareUrl} 
              style={linkInputStyle} 
            />
            <button 
              type="button"
              onClick={() => handleCopyLink('match')} 
              style={copyBtnStyle}
              title="Copiar enlace de jugadores"
            >
              {copiedLink === 'match' ? <Check size={16} color="var(--team1-primary)" /> : <Copy size={16} />}
              <span>{copiedLink === 'match' ? 'Copiado' : 'Copiar'}</span>
            </button>
          </div>

          <div style={{ marginTop: '10px', width: '100%', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button type="button" onClick={handleShareWhatsApp} style={whatsappShareBtnStyle}>
              <Share2 size={15} />
              <span>Enviar por WhatsApp</span>
            </button>
            {FEATURE_FLAGS.COURT_TV_MODE && (
              <button
                type="button"
                onClick={() => handleCopyLink('tv')}
                style={tvCopyBtnStyle}
                title={tvShareUrl}
              >
                {copiedLink === 'tv' ? <Check size={15} color="var(--team1-primary)" /> : <Tv size={15} />}
                <span>{copiedLink === 'tv' ? 'TV Copiado' : 'Copiar #tv='}</span>
              </button>
            )}
          </div>

          {FEATURE_FLAGS.COURT_TV_MODE && onOpenTvMode && (
            <button
              type="button"
              onClick={onOpenTvMode}
              style={{
                marginTop: '8px',
                width: '100%',
                padding: '9px 12px',
                borderRadius: '10px',
                background: 'rgba(0, 176, 255, 0.1)',
                border: '1px solid rgba(0, 176, 255, 0.3)',
                color: 'var(--team2-primary)',
                fontWeight: 800,
                fontSize: '0.82rem',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                cursor: 'pointer'
              }}
            >
              <Tv size={15} />
              <span>Abrir Modo Court TV en esta pantalla</span>
            </button>
          )}

          <div style={rulesSummaryPillStyle}>
            <span>{rules.courtName}</span>
            <span>•</span>
            <span>{rules.gameRule === 'golden_point' ? 'Punto de Oro' : 'Ventajas'}</span>
            <span>•</span>
            <span>{rules.format === 'best_of_3' ? 'Mejor de 3' : '1 Set Pro'}</span>
          </div>
        </div>

        {/* Right Column: 4 Player Slots */}
        <div style={slotsCardStyle} className="glass-panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
            <div>
              <h2 style={{ fontSize: '1.2rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Users size={18} color="var(--team1-primary)" />
                Jugadores de la Cancha
              </h2>
              <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                Opcional: pueden escanear el QR ahora o durante el partido
              </p>
            </div>

            <div style={statusBadgeStyle}>
              <Clock size={14} color="var(--gold-primary)" />
              <span>{[slot1, slot2, slot3, slot4].filter(Boolean).length} / 4 Listos</span>
            </div>
          </div>

          {/* Slots List */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {renderSlotCard(1, slot1)}
            {renderSlotCard(2, slot2, () => handleRemoveSlot('slot2'), () => setActiveSlotTarget(2))}
            {renderSlotCard(3, slot3, () => handleRemoveSlot('slot3'), () => setActiveSlotTarget(3))}
            {renderSlotCard(4, slot4, () => handleRemoveSlot('slot4'), () => setActiveSlotTarget(4))}
          </div>

          {/* CTA Buttons: Never block starting the match! */}
          <div style={{ marginTop: '24px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <button
              type="button"
              onClick={handleStartDirect}
              style={{
                ...proceedBtnStyle,
                cursor: 'pointer',
                boxShadow: '0 4px 25px var(--team1-glow)'
              }}
            >
              <Play size={19} fill="currentColor" />
              <span>Iniciar Marcador en Cancha Ahora</span>
            </button>
            <button
              type="button"
              onClick={handleProceedToAlignment}
              style={alignSecondaryBtnStyle}
            >
              <span>Alinear Posiciones en Cancha 2D (Opcional)</span>
              <ChevronRight size={17} />
            </button>
          </div>
        </div>
      </div>

      {/* Modal: Quick Player Selector */}
      {activeSlotTarget !== null && (
        <div style={modalBackdropStyle} onClick={() => setActiveSlotTarget(null)}>
          <div style={modalDialogStyle} className="glass-panel" onClick={e => e.stopPropagation()}>
            <h3 style={{ fontSize: '1.1rem', fontWeight: 800, marginBottom: '14px' }}>
              Agregar Jugador a la Posición {activeSlotTarget}
            </h3>

            {/* Quick add custom name */}
            <form onSubmit={handleCreateAndAssignPlayer} style={{ marginBottom: '16px' }}>
              <div style={{ display: 'flex', gap: '8px' }}>
                <input
                  type="text"
                  required
                  placeholder="Escribir nombre del jugador..."
                  value={newPlayerName}
                  onChange={e => setNewPlayerName(e.target.value)}
                  style={searchInputStyle}
                />
                <button type="submit" style={assignBtnStyle}>
                  Agregar
                </button>
              </div>
            </form>

            {/* Existing Roster */}
            {availablePlayers.length > 0 && (
              <div>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-dim)', marginBottom: '8px', textTransform: 'uppercase' }}>
                  O seleccionar de la comunidad:
                </div>
                <div style={{ maxHeight: '200px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {availablePlayers.map(p => (
                    <button
                      key={p.id}
                      onClick={() => handleSelectPlayer(p)}
                      style={rosterItemBtnStyle}
                    >
                      <div>
                        <div style={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--text-main)' }}>{p.name}</div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                          Cat: {p.category} • ELO: {p.elo}
                        </div>
                      </div>
                      <span style={{ fontSize: '0.8rem', color: 'var(--team1-primary)', fontWeight: 700 }}>
                        Elegir →
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <button 
              onClick={() => setActiveSlotTarget(null)}
              style={closeModalBtnStyle}
            >
              Cancelar
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

// Styles
const containerStyle: React.CSSProperties = {
  minHeight: '100dvh',
  paddingTop: 'var(--safe-top)',
  paddingBottom: 'var(--safe-bottom)',
  paddingLeft: 'var(--safe-left)',
  paddingRight: 'var(--safe-right)',
  background: 'var(--bg-deep)',
  color: 'var(--text-main)',
  boxSizing: 'border-box'
};

const headerStyle: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  marginBottom: '20px',
  paddingBottom: '12px',
  borderBottom: '1px solid var(--border-subtle)'
};

const backBtnStyle: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  padding: '8px 12px',
  background: 'var(--bg-card)',
  borderRadius: 'var(--radius-md)',
  color: 'var(--text-muted)',
  fontSize: '0.85rem',
  fontWeight: 600
};

const contentGridStyle: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
  gap: '20px',
  maxWidth: '1000px',
  margin: '0 auto'
};

const qrCardStyle: React.CSSProperties = {
  padding: '24px',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  borderRadius: 'var(--radius-lg)',
  background: 'var(--bg-card)',
  border: '1.5px solid var(--border-subtle)'
};

const qrWrapperStyle: React.CSSProperties = {
  width: '240px',
  height: '240px',
  padding: '10px',
  background: '#ffffff',
  border: '2px solid rgba(0, 230, 118, 0.35)',
  borderRadius: '16px',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  boxShadow: '0 0 30px rgba(0, 230, 118, 0.15)'
};

const whatsappShareBtnStyle: React.CSSProperties = {
  flex: 1,
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '6px',
  padding: '9px 12px',
  borderRadius: 'var(--radius-sm)',
  background: 'rgba(0, 230, 118, 0.14)',
  border: '1px solid rgba(0, 230, 118, 0.35)',
  color: 'var(--team1-primary)',
  fontWeight: 800,
  fontSize: '0.82rem',
  cursor: 'pointer'
};

const tvCopyBtnStyle: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '6px',
  padding: '9px 12px',
  borderRadius: 'var(--radius-sm)',
  background: 'rgba(0, 176, 255, 0.12)',
  border: '1px solid rgba(0, 176, 255, 0.35)',
  color: 'var(--team2-primary)',
  fontWeight: 800,
  fontSize: '0.82rem',
  cursor: 'pointer'
};

const alignSecondaryBtnStyle: React.CSSProperties = {
  width: '100%',
  padding: '11px 14px',
  background: 'var(--bg-elevated)',
  color: 'var(--text-main)',
  border: '1px solid var(--border-medium)',
  borderRadius: 'var(--radius-md)',
  fontWeight: 700,
  fontSize: '0.86rem',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '6px',
  cursor: 'pointer'
};

const linkInputStyle: React.CSSProperties = {
  flex: 1,
  padding: '10px 12px',
  background: 'var(--bg-input, #ffffff)',
  border: '1.5px solid var(--border-medium)',
  borderRadius: 'var(--radius-sm)',
  color: '#0f172a',
  fontWeight: 600,
  fontSize: '0.8rem',
  outline: 'none'
};

const copyBtnStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: '6px',
  padding: '10px 14px',
  background: 'var(--bg-elevated)',
  border: '1.5px solid var(--border-subtle)',
  borderRadius: 'var(--radius-sm)',
  color: 'var(--text-main)',
  fontSize: '0.85rem',
  fontWeight: 700
};

const rulesSummaryPillStyle: React.CSSProperties = {
  marginTop: '16px',
  display: 'flex',
  gap: '8px',
  fontSize: '0.75rem',
  color: 'var(--text-muted)',
  padding: '6px 12px',
  background: 'var(--bg-elevated)',
  border: '1.5px solid var(--border-subtle)',
  borderRadius: 'var(--radius-full)'
};

const slotsCardStyle: React.CSSProperties = {
  padding: '24px',
  borderRadius: 'var(--radius-lg)',
  background: 'var(--bg-card)',
  border: '1.5px solid var(--border-subtle)'
};

const statusBadgeStyle: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  padding: '4px 10px',
  background: 'rgba(255, 214, 0, 0.12)',
  border: '1px solid rgba(255, 214, 0, 0.3)',
  borderRadius: 'var(--radius-full)',
  fontSize: '0.8rem',
  fontWeight: 700,
  color: 'var(--gold-primary)'
};

const slotCardStyle: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  padding: '12px 14px',
  border: '1px solid',
  borderRadius: 'var(--radius-md)',
  transition: 'all var(--transition-fast)'
};

const hostBadgeStyle: React.CSSProperties = {
  marginLeft: '8px',
  fontSize: '0.65rem',
  fontWeight: 800,
  padding: '2px 6px',
  background: 'rgba(0, 230, 118, 0.2)',
  color: 'var(--team1-primary)',
  borderRadius: '4px'
};

const addSlotBtnStyle: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  padding: '8px 12px',
  background: 'var(--bg-elevated)',
  border: '1px solid var(--border-medium)',
  borderRadius: 'var(--radius-sm)',
  fontSize: '0.8rem',
  fontWeight: 700,
  color: 'var(--team1-primary)'
};

const iconBtnStyle: React.CSSProperties = {
  padding: '8px',
  background: 'rgba(255, 61, 113, 0.1)',
  borderRadius: 'var(--radius-sm)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center'
};

const proceedBtnStyle: React.CSSProperties = {
  width: '100%',
  padding: '16px',
  background: 'var(--team1-gradient)',
  color: '#070a10',
  borderRadius: 'var(--radius-md)',
  fontWeight: 900,
  fontSize: '1.05rem',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '8px'
};

const modalBackdropStyle: React.CSSProperties = {
  position: 'fixed',
  top: 0,
  left: 0,
  right: 0,
  bottom: 0,
  background: 'rgba(0, 0, 0, 0.75)',
  backdropFilter: 'blur(8px)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: '16px',
  zIndex: 1000
};

const modalDialogStyle: React.CSSProperties = {
  width: '100%',
  maxWidth: '420px',
  padding: '20px',
  borderRadius: 'var(--radius-lg)',
  background: 'var(--bg-card)',
  border: '1.5px solid var(--border-medium)',
  boxShadow: '0 20px 45px rgba(0, 0, 0, 0.25)'
};

const searchInputStyle: React.CSSProperties = {
  flex: 1,
  padding: '10px 12px',
  background: 'var(--bg-input, #ffffff)',
  border: '1.5px solid var(--border-medium)',
  borderRadius: 'var(--radius-sm)',
  color: '#0f172a',
  fontWeight: 600,
  fontSize: '0.9rem',
  outline: 'none'
};

const assignBtnStyle: React.CSSProperties = {
  padding: '10px 16px',
  background: 'var(--team1-primary)',
  color: '#070a10',
  fontWeight: 800,
  borderRadius: 'var(--radius-sm)',
  fontSize: '0.85rem'
};

const rosterItemBtnStyle: React.CSSProperties = {
  width: '100%',
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  padding: '10px 12px',
  background: 'var(--bg-elevated)',
  border: '1px solid var(--border-subtle)',
  borderRadius: 'var(--radius-sm)',
  textAlign: 'left'
};

const closeModalBtnStyle: React.CSSProperties = {
  width: '100%',
  marginTop: '14px',
  padding: '10px',
  background: 'transparent',
  color: 'var(--text-muted)',
  fontSize: '0.85rem',
  fontWeight: 600,
  textAlign: 'center'
};
