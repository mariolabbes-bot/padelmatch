import React, { useState, useEffect } from 'react';
import type { MatchRules, MatchScoreState, Team } from '../types/padel';
import { themeService, type AppTheme } from '../services/themeService';
import {
  QrCode,
  Play,
  Tv,
  Volume2,
  Sun,
  Moon,
  Sparkles,
  ArrowRight,
  Zap,
  Hash
} from 'lucide-react';

interface Props {
  activeMatchId: string;
  rules: MatchRules;
  teams: { team1: Team; team2: Team };
  scoreState: MatchScoreState;
  hasActiveMatch: boolean;
  onOpenSetup: () => void;
  onQuickStartInstant: () => void;
  onResumeMatch: () => void;
  onOpenLobbyQr: () => void;
  onOpenCourtTv: () => void;
  onOpenAudioModal: () => void;
  onJoinByCode: (code: string) => void;
}

export const QuickMatchHomeView: React.FC<Props> = ({
  activeMatchId,
  rules,
  teams,
  scoreState,
  hasActiveMatch,
  onOpenSetup,
  onQuickStartInstant,
  onResumeMatch,
  onOpenLobbyQr,
  onOpenCourtTv,
  onOpenAudioModal,
  onJoinByCode
}) => {
  const [theme, setTheme] = useState<AppTheme>(themeService.getTheme());
  const [joinCode, setJoinCode] = useState('');

  useEffect(() => {
    return themeService.subscribe(setTheme);
  }, []);

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = joinCode.trim().toUpperCase();
    if (!trimmed) return;
    // Extract match id if user pasted a full URL with #match=
    const matchFromUrl = trimmed.match(/MATCH=([^&]+)/i) || trimmed.match(/TV=([^&]+)/i);
    const cleanCode = matchFromUrl ? matchFromUrl[1] : trimmed;
    onJoinByCode(cleanCode);
  };

  const currentSet = scoreState.sets[scoreState.currentSetIndex] || { team1: 0, team2: 0 };

  return (
    <div style={containerStyle}>
      {/* Top Header */}
      <header style={headerStyle} className="glass-panel">
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <img
            src="/logo.png"
            alt="PadelMatch Logo"
            style={{
              width: '34px',
              height: '34px',
              borderRadius: '50%',
              objectFit: 'cover',
              border: '1.5px solid var(--team1-primary)'
            }}
          />
          <div>
            <div style={{ fontWeight: 900, fontSize: '1.15rem', letterSpacing: '-0.02em', color: 'var(--text-main)' }}>
              PADEL<span style={{ color: 'var(--team1-primary)' }}>MATCH</span>
            </div>
            <div style={{ fontSize: '0.68rem', fontWeight: 700, color: 'var(--text-muted)', letterSpacing: '0.04em' }}>
              MARCADOR EN CANCHA • SIN REGISTRO
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            type="button"
            onClick={onOpenAudioModal}
            style={iconBtnStyle}
            title="Configurar Árbitro por Voz (TTS)"
            aria-label="Configurar Árbitro por Voz"
          >
            <Volume2 size={18} color="var(--gold-primary)" />
          </button>

          <button
            type="button"
            onClick={() => themeService.toggleTheme()}
            style={{
              ...iconBtnStyle,
              background: theme === 'day' ? 'rgba(255, 214, 0, 0.18)' : 'rgba(0, 176, 255, 0.18)',
              borderColor: theme === 'day' ? 'var(--gold-primary)' : 'var(--team2-primary)'
            }}
            title={theme === 'day' ? 'Cambiar a Modo Noche' : 'Cambiar a Modo Día (Sol)'}
            aria-label="Alternar modo día y noche"
          >
            {theme === 'day' ? <Sun size={18} color="var(--gold-primary)" /> : <Moon size={18} color="var(--team2-primary)" />}
          </button>
        </div>
      </header>

      <main style={mainStyle}>
        {/* Active Match Resume Banner */}
        {hasActiveMatch && (
          <div style={resumeCardStyle} className="apple-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '4px' }}>
                  <span style={liveDotStyle} />
                  <span style={{ fontSize: '0.72rem', fontWeight: 900, color: 'var(--team1-primary)', letterSpacing: '0.06em' }}>
                    PARTIDO EN CURSO • {rules.courtName || 'Pista 1'}
                  </span>
                </div>
                <div style={{ fontWeight: 900, fontSize: '1.05rem', color: 'var(--text-main)' }}>
                  {teams.team1.name} ({currentSet.team1}) vs {teams.team2.name} ({currentSet.team2})
                </div>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)', marginTop: '2px' }}>
                  Puntos: {scoreState.currentGame.team1} - {scoreState.currentGame.team2} • Sala {activeMatchId}
                </div>
              </div>

              <div style={{ display: 'flex', gap: '8px' }}>
                <button type="button" onClick={onOpenLobbyQr} style={secondarySmallBtnStyle}>
                  <QrCode size={15} />
                  <span>QR</span>
                </button>
                <button type="button" onClick={onResumeMatch} style={primarySmallBtnStyle}>
                  <Play size={15} fill="currentColor" />
                  <span>Volver al Marcador</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Hero Action Card */}
        <section style={heroCardStyle} className="apple-card">
          <div style={heroBadgeStyle}>
            <Zap size={13} />
            <span>LISTO EN MENOS DE 15 SEGUNDOS</span>
          </div>

          <h1 style={heroTitleStyle}>
            Arma tu sala por QR y deja que la cancha cante el marcador
          </h1>

          <p style={heroSubtitleStyle}>
            Sin cuentas ni descargas. Comparte el QR en la reja, activa el árbitro por voz Bluetooth y proyecta en la TV del club.
          </p>

          {/* Primary Actions */}
          <div style={ctaStackStyle}>
            <button type="button" onClick={onOpenSetup} style={primaryCtaStyle}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <div style={ctaIconCircleDark}>
                  <QrCode size={22} color="#00e676" />
                </div>
                <div style={{ textAlign: 'left' }}>
                  <div style={{ fontWeight: 900, fontSize: '1.05rem', color: '#070a10' }}>
                    Crear Partido + QR
                  </div>
                  <div style={{ fontSize: '0.76rem', fontWeight: 700, color: 'rgba(7, 10, 16, 0.78)' }}>
                    Reglas rápidas, sala QR local y enlace #tv=
                  </div>
                </div>
              </div>
              <ArrowRight size={20} color="#070a10" />
            </button>

            <div style={secondaryCtaGridStyle}>
              <button type="button" onClick={onQuickStartInstant} style={secondaryCtaStyle}>
                <div style={{ ...ctaIconCircleTint, background: 'rgba(0, 230, 118, 0.14)' }}>
                  <Play size={19} color="var(--team1-primary)" />
                </div>
                <div style={{ textAlign: 'left' }}>
                  <div style={{ fontWeight: 800, fontSize: '0.92rem', color: 'var(--text-main)' }}>
                    Empezar Ya (1 Tap)
                  </div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                    Marcador inmediato 0-0
                  </div>
                </div>
              </button>

              <button type="button" onClick={onOpenCourtTv} style={secondaryCtaStyle}>
                <div style={{ ...ctaIconCircleTint, background: 'rgba(0, 176, 255, 0.14)' }}>
                  <Tv size={19} color="var(--team2-primary)" />
                </div>
                <div style={{ textAlign: 'left' }}>
                  <div style={{ fontWeight: 800, fontSize: '0.92rem', color: 'var(--text-main)' }}>
                    Abrir Modo TV Club
                  </div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                    Pantalla gigante #tv=
                  </div>
                </div>
              </button>
            </div>
          </div>
        </section>

        {/* Join Existing Room by Code */}
        <section style={joinCardStyle} className="apple-card">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px' }}>
            <Hash size={16} color="var(--team2-primary)" />
            <h2 style={{ fontSize: '0.95rem', fontWeight: 800, color: 'var(--text-main)', margin: 0 }}>
              ¿Te invitaron a una sala? Únete con código
            </h2>
          </div>
          <form onSubmit={handleJoinSubmit} style={{ display: 'flex', gap: '8px' }}>
            <input
              type="text"
              value={joinCode}
              onChange={e => setJoinCode(e.target.value)}
              placeholder="Ej: PADEL-7X9K2"
              aria-label="Código de sala del partido"
              style={codeInputStyle}
            />
            <button type="submit" style={joinBtnStyle}>
              Entrar
            </button>
          </form>
        </section>

        {/* 3 Core MVP Pillars */}
        <section style={pillarsGridStyle}>
          <div style={pillarCardStyle} className="apple-card">
            <div style={{ ...pillarBadgeStyle, color: 'var(--team1-primary)', background: 'rgba(0, 230, 118, 0.12)' }}>
              <QrCode size={18} />
            </div>
            <h3 style={pillarTitleStyle}>QR Local Instantáneo</h3>
            <p style={pillarDescStyle}>
              Generado sin internet externo. Tus 3 compañeros escanean y ven el marcador en vivo al instante.
            </p>
          </div>

          <div style={pillarCardStyle} className="apple-card">
            <div style={{ ...pillarBadgeStyle, color: 'var(--gold-primary)', background: 'rgba(255, 214, 0, 0.14)' }}>
              <Volume2 size={18} />
            </div>
            <h3 style={pillarTitleStyle}>Árbitro Bluetooth 30Hz</h3>
            <p style={pillarDescStyle}>
              Canta puntos, Punto de Oro y 90s de descanso sin cortes ni reposo en parlantes de cancha.
            </p>
          </div>

          <div style={pillarCardStyle} className="apple-card">
            <div style={{ ...pillarBadgeStyle, color: 'var(--team2-primary)', background: 'rgba(0, 176, 255, 0.14)' }}>
              <Sparkles size={18} />
            </div>
            <h3 style={pillarTitleStyle}>Court TV para Clubes</h3>
            <p style={pillarDescStyle}>
              Comparte el enlace #tv= y transforma cualquier Smart TV o tablet en marcador profesional.
            </p>
          </div>
        </section>
      </main>
    </div>
  );
};

// Styles
const containerStyle: React.CSSProperties = {
  minHeight: '100dvh',
  background: 'var(--bg-deep)',
  color: 'var(--text-main)',
  paddingTop: 'var(--safe-top)',
  paddingBottom: 'calc(var(--safe-bottom) + 92px)',
  paddingLeft: 'var(--safe-left)',
  paddingRight: 'var(--safe-right)',
  boxSizing: 'border-box'
};

const headerStyle: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  maxWidth: '860px',
  margin: '0 auto 18px',
  padding: '10px 14px',
  borderRadius: '14px'
};

const iconBtnStyle: React.CSSProperties = {
  width: '38px',
  height: '38px',
  borderRadius: '10px',
  background: 'var(--bg-elevated)',
  border: '1px solid var(--border-subtle)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer'
};

const mainStyle: React.CSSProperties = {
  maxWidth: '860px',
  margin: '0 auto',
  display: 'flex',
  flexDirection: 'column',
  gap: '16px'
};

const resumeCardStyle: React.CSSProperties = {
  padding: '14px 16px',
  borderRadius: '16px',
  background: 'var(--bg-card)',
  border: '1.5px solid rgba(0, 230, 118, 0.35)',
  borderLeft: '4px solid var(--team1-primary)'
};

const liveDotStyle: React.CSSProperties = {
  width: '8px',
  height: '8px',
  borderRadius: '50%',
  background: 'var(--team1-primary)',
  display: 'inline-block'
};

const primarySmallBtnStyle: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  padding: '8px 14px',
  borderRadius: '10px',
  background: 'var(--team1-gradient)',
  color: '#070a10',
  fontWeight: 900,
  fontSize: '0.82rem',
  cursor: 'pointer'
};

const secondarySmallBtnStyle: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  padding: '8px 12px',
  borderRadius: '10px',
  background: 'var(--bg-elevated)',
  border: '1px solid var(--border-medium)',
  color: 'var(--text-main)',
  fontWeight: 800,
  fontSize: '0.82rem',
  cursor: 'pointer'
};

const heroCardStyle: React.CSSProperties = {
  padding: '22px',
  borderRadius: '20px',
  background: 'var(--bg-card)',
  border: '1.5px solid var(--border-subtle)',
  borderLeft: '4px solid var(--team1-primary)'
};

const heroBadgeStyle: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '6px',
  padding: '4px 10px',
  borderRadius: 'var(--radius-full)',
  background: 'rgba(0, 230, 118, 0.14)',
  color: 'var(--team1-primary)',
  fontSize: '0.72rem',
  fontWeight: 900,
  letterSpacing: '0.05em',
  marginBottom: '10px'
};

const heroTitleStyle: React.CSSProperties = {
  fontSize: 'clamp(1.45rem, 4vw, 2rem)',
  fontWeight: 900,
  lineHeight: 1.15,
  letterSpacing: '-0.02em',
  color: 'var(--text-main)',
  margin: '0 0 8px'
};

const heroSubtitleStyle: React.CSSProperties = {
  fontSize: '0.92rem',
  lineHeight: 1.45,
  color: 'var(--text-muted)',
  margin: '0 0 18px',
  maxWidth: '640px'
};

const ctaStackStyle: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: '10px'
};

const primaryCtaStyle: React.CSSProperties = {
  width: '100%',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  padding: '14px 18px',
  borderRadius: '14px',
  background: 'var(--team1-gradient)',
  boxShadow: '0 6px 24px var(--team1-glow)',
  cursor: 'pointer'
};

const ctaIconCircleDark: React.CSSProperties = {
  width: '42px',
  height: '42px',
  borderRadius: '12px',
  background: '#070a10',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: 0
};

const secondaryCtaGridStyle: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
  gap: '10px'
};

const secondaryCtaStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: '12px',
  padding: '12px 14px',
  borderRadius: '14px',
  background: 'var(--bg-elevated)',
  border: '1.5px solid var(--border-medium)',
  cursor: 'pointer'
};

const ctaIconCircleTint: React.CSSProperties = {
  width: '38px',
  height: '38px',
  borderRadius: '10px',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: 0
};

const joinCardStyle: React.CSSProperties = {
  padding: '16px 18px',
  borderRadius: '16px',
  background: 'var(--bg-card)',
  border: '1.5px solid var(--border-subtle)',
  borderLeft: '4px solid var(--team2-primary)'
};

const codeInputStyle: React.CSSProperties = {
  flex: 1,
  padding: '10px 14px',
  borderRadius: '10px',
  background: 'var(--bg-input, #ffffff)',
  border: '1.5px solid var(--border-medium)',
  color: '#0f172a',
  fontWeight: 700,
  fontSize: '0.92rem',
  fontFamily: 'var(--font-mono)',
  outline: 'none'
};

const joinBtnStyle: React.CSSProperties = {
  padding: '10px 18px',
  borderRadius: '10px',
  background: 'var(--team2-gradient)',
  color: '#070a10',
  fontWeight: 900,
  fontSize: '0.88rem',
  cursor: 'pointer'
};

const pillarsGridStyle: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
  gap: '12px'
};

const pillarCardStyle: React.CSSProperties = {
  padding: '16px',
  borderRadius: '16px',
  background: 'var(--bg-card)',
  border: '1px solid var(--border-subtle)'
};

const pillarBadgeStyle: React.CSSProperties = {
  width: '34px',
  height: '34px',
  borderRadius: '10px',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  marginBottom: '10px'
};

const pillarTitleStyle: React.CSSProperties = {
  fontSize: '0.92rem',
  fontWeight: 800,
  color: 'var(--text-main)',
  margin: '0 0 4px'
};

const pillarDescStyle: React.CSSProperties = {
  fontSize: '0.78rem',
  lineHeight: 1.4,
  color: 'var(--text-muted)',
  margin: 0
};
