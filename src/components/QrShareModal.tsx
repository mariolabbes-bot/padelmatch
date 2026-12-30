import React, { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { QrCode, Copy, Check, Users, X, Tv, Share2, Watch } from 'lucide-react';
import { CANONICAL_APP_URL, FEATURE_FLAGS } from '../config/featureFlags';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  matchId: string;
  courtName: string;
  team1Name: string;
  team2Name: string;
  onOpenTvMode?: () => void;
}

export const QrShareModal: React.FC<Props> = ({
  isOpen,
  onClose,
  matchId,
  courtName,
  team1Name,
  team2Name,
  onOpenTvMode
}) => {
  const [activeTab, setActiveTab] = useState<'match' | 'tv' | 'watch'>('match');
  const [copiedKey, setCopiedKey] = useState<'match' | 'tv' | 'watch' | null>(null);

  if (!isOpen) return null;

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

  const origin = resolveShareOrigin();
  const joinUrl = `${origin}/#match=${encodeURIComponent(matchId)}`;
  const tvUrl = `${origin}/#tv=${encodeURIComponent(matchId)}`;
  const watchUrl = `${origin}/#watch=${encodeURIComponent(matchId)}`;
  const shortCode = matchId.replace(/^PADEL-/i, '');
  const activeUrl = activeTab === 'match' ? joinUrl : activeTab === 'tv' ? tvUrl : watchUrl;

  const handleCopy = (target: 'match' | 'tv' | 'watch') => {
    const urlToCopy = target === 'match' ? joinUrl : target === 'tv' ? tvUrl : watchUrl;
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(urlToCopy).catch(() => {});
    }
    setCopiedKey(target);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const handleShareWhatsApp = () => {
    const msg =
      activeTab === 'match'
        ? `🎾 *PADEL MATCH • ÚNETE A LA CANCHA*\n\n` +
          `📍 ${courtName}\n` +
          `⚔️ ${team1Name} vs ${team2Name}\n\n` +
          `Escanea el QR o entra directo aquí:\n${joinUrl}`
        : activeTab === 'tv'
          ? `📺 *PADEL MATCH • PANTALLA COURT TV*\n\n` +
            `📍 ${courtName}\n` +
            `⚔️ ${team1Name} vs ${team2Name}\n\n` +
            `Abre el marcador gigante en la TV del club:\n${tvUrl}`
          : `⌚ *PADEL MATCH • CONTROL EN RELOJ*\n\n` +
            `Código corto: *${shortCode}*\n` +
            `Abre en el navegador del reloj:\n${watchUrl}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
  };

  return (
    <div style={overlayStyle} onClick={onClose}>
      <div style={modalStyle} className="glass-panel" onClick={e => e.stopPropagation()}>
        {/* Header */}
        <div style={headerStyle}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div style={iconBadgeStyle}>
              {activeTab === 'match' ? (
                <QrCode size={22} color="var(--team1-primary)" />
              ) : activeTab === 'tv' ? (
                <Tv size={22} color="var(--team2-primary)" />
              ) : (
                <Watch size={22} color="var(--gold-primary)" />
              )}
            </div>
            <div>
              <h2 style={{ fontSize: '1.18rem', fontWeight: 900, color: 'var(--text-main)', margin: 0 }}>
                Compartir Sala por QR
              </h2>
              <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', margin: 0 }}>
                Jugadores (#match=), TV (#tv=) y Reloj (#watch=)
              </p>
            </div>
          </div>
          <button onClick={onClose} style={closeBtnStyle} aria-label="Cerrar modal">
            <X size={20} />
          </button>
        </div>

        {/* Scrollable Body */}
        <div style={bodyStyle}>
          {/* Segmented Mode Switcher */}
          {FEATURE_FLAGS.COURT_TV_MODE && (
            <div style={segmentedWrapperStyle}>
              <button
                type="button"
                onClick={() => setActiveTab('match')}
                style={{
                  ...segmentedBtnStyle,
                  background: activeTab === 'match' ? 'var(--team1-gradient)' : 'transparent',
                  color: activeTab === 'match' ? '#070a10' : 'var(--text-muted)'
                }}
              >
                <Users size={14} />
                <span>Jugadores</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('tv')}
                style={{
                  ...segmentedBtnStyle,
                  background: activeTab === 'tv' ? 'var(--team2-gradient)' : 'transparent',
                  color: activeTab === 'tv' ? '#070a10' : 'var(--text-muted)'
                }}
              >
                <Tv size={14} />
                <span>Court TV</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('watch')}
                style={{
                  ...segmentedBtnStyle,
                  background: activeTab === 'watch' ? 'var(--gold-primary)' : 'transparent',
                  color: activeTab === 'watch' ? '#070a10' : 'var(--text-muted)'
                }}
              >
                <Watch size={14} />
                <span>Reloj</span>
              </button>
            </div>
          )}

          {/* QR Display Card */}
          <div style={qrContainerStyle}>
            <div style={qrWrapperStyle}>
              <QRCodeSVG
                value={activeUrl}
                size={210}
                bgColor="#ffffff"
                fgColor="#070a12"
                level="H"
                includeMargin={true}
              />
            </div>

            <div style={{ marginTop: '14px', textAlign: 'center' }}>
              <span className="badge badge-team2" style={{ marginBottom: '6px' }}>
                {courtName}
              </span>
              <div style={{ fontWeight: 800, fontSize: '0.98rem', color: 'var(--text-main)' }}>
                {team1Name} <span style={{ color: 'var(--gold-primary)' }}>vs</span> {team2Name}
              </div>
              <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '4px', fontFamily: 'var(--font-mono)' }}>
                Sala: {matchId} • {activeTab === 'match' ? 'Modo Jugadores' : activeTab === 'tv' ? 'Modo TV Club 16:9' : 'Control Reloj 360px'}
              </div>
              {activeTab === 'watch' && (
                <div style={{
                  marginTop: '10px',
                  padding: '8px 14px',
                  borderRadius: '10px',
                  background: 'var(--bg-elevated)',
                  border: '1px solid var(--border-medium)',
                  display: 'inline-block'
                }}>
                  <div style={{ fontSize: '0.68rem', fontWeight: 800, color: 'var(--text-muted)', letterSpacing: '0.05em' }}>
                    CÓDIGO CORTO PARA TU RELOJ ({origin}/#watch)
                  </div>
                  <div style={{ fontSize: '1.5rem', fontWeight: 900, letterSpacing: '0.14em', color: 'var(--team1-primary)', fontFamily: 'var(--font-mono)' }}>
                    {shortCode}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Primary Copy Row */}
          <div style={{ marginBottom: '12px' }}>
            <label style={inputLabelStyle}>
              {activeTab === 'match'
                ? 'Enlace Jugadores (#match=)'
                : activeTab === 'tv'
                  ? 'Enlace Pantalla Club (#tv=)'
                  : 'Enlace Directo Reloj (#watch=)'}
            </label>
            <div style={copyRowStyle}>
              <input
                type="text"
                readOnly
                value={activeUrl}
                style={linkInputStyle}
              />
              <button type="button" onClick={() => handleCopy(activeTab)} style={copyBtnStyle}>
                {copiedKey === activeTab ? <Check size={16} color="var(--team1-primary)" /> : <Copy size={16} />}
                <span>{copiedKey === activeTab ? '¡Copiado!' : 'Copiar'}</span>
              </button>
            </div>
          </div>

          {/* Secondary Quick Court TV / Match Link Row */}
          {FEATURE_FLAGS.COURT_TV_MODE && (
            <div style={secondaryLinkBoxStyle}>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: '0.72rem', fontWeight: 800, color: 'var(--team2-primary)', display: 'flex', alignItems: 'center', gap: '5px' }}>
                  <Tv size={13} />
                  <span>{activeTab === 'match' ? 'ENLACE DIRECTO COURT TV (#tv=)' : 'ENLACE DIRECTO JUGADORES (#match=)'}</span>
                </div>
                <div style={secondaryUrlTextStyle}>
                  {activeTab === 'match' ? tvUrl : joinUrl}
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleCopy(activeTab === 'match' ? 'tv' : 'match')}
                style={miniCopyBtnStyle}
              >
                {copiedKey === (activeTab === 'match' ? 'tv' : 'match') ? <Check size={14} color="var(--team1-primary)" /> : <Copy size={14} />}
                <span>{copiedKey === (activeTab === 'match' ? 'tv' : 'match') ? 'Copiado' : 'Copiar'}</span>
              </button>
            </div>
          )}

          {/* Share Actions */}
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button type="button" onClick={handleShareWhatsApp} style={whatsappBtnStyle}>
              <Share2 size={16} />
              <span>Enviar por WhatsApp</span>
            </button>
            {FEATURE_FLAGS.COURT_TV_MODE && onOpenTvMode && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenTvMode();
                }}
                style={openTvBtnStyle}
              >
                <Tv size={16} />
                <span>Abrir Modo TV aquí</span>
              </button>
            )}
          </div>
        </div>

        {/* Footer */}
        <div style={footerStyle}>
          <button type="button" onClick={onClose} style={primaryBtnStyle}>
            Listo
          </button>
        </div>
      </div>
    </div>
  );
};

// Styles
const overlayStyle: React.CSSProperties = {
  position: 'fixed',
  inset: 0,
  backgroundColor: 'rgba(5, 8, 15, 0.85)',
  backdropFilter: 'blur(8px)',
  zIndex: 1000,
  display: 'flex',
  alignItems: 'flex-start',
  justifyContent: 'center',
  overflowY: 'auto',
  padding: '16px'
};

const modalStyle: React.CSSProperties = {
  width: '100%',
  maxWidth: '470px',
  maxHeight: 'min(92vh, 880px)',
  margin: 'auto',
  display: 'flex',
  flexDirection: 'column',
  background: 'var(--bg-card)',
  border: '1.5px solid var(--border-medium)',
  borderRadius: '20px',
  padding: '20px',
  boxShadow: '0 20px 50px rgba(0, 0, 0, 0.25)',
  animation: 'slideDown 0.25s ease-out',
  boxSizing: 'border-box'
};

const headerStyle: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  paddingBottom: '14px',
  borderBottom: '1px solid var(--border-subtle)',
  flexShrink: 0
};

const bodyStyle: React.CSSProperties = {
  flex: 1,
  minHeight: 0,
  overflowY: 'auto',
  overscrollBehavior: 'contain',
  WebkitOverflowScrolling: 'touch',
  paddingTop: '14px',
  paddingBottom: '10px'
};

const iconBadgeStyle: React.CSSProperties = {
  width: '42px',
  height: '42px',
  borderRadius: '12px',
  background: 'rgba(0, 176, 255, 0.12)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  border: '1px solid rgba(0, 176, 255, 0.3)'
};

const closeBtnStyle: React.CSSProperties = {
  width: '36px',
  height: '36px',
  borderRadius: '50%',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  background: 'var(--bg-elevated)',
  border: '1px solid var(--border-subtle)',
  color: 'var(--text-muted)',
  cursor: 'pointer'
};

const segmentedWrapperStyle: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: '1fr 1fr',
  gap: '6px',
  padding: '4px',
  background: 'var(--bg-elevated)',
  borderRadius: '12px',
  border: '1px solid var(--border-subtle)',
  marginBottom: '14px'
};

const segmentedBtnStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '6px',
  padding: '9px 8px',
  borderRadius: '9px',
  fontWeight: 800,
  fontSize: '0.78rem',
  cursor: 'pointer'
};

const qrContainerStyle: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  padding: '16px',
  background: 'var(--bg-elevated)',
  borderRadius: '16px',
  border: '1px solid var(--border-subtle)',
  marginBottom: '14px'
};

const qrWrapperStyle: React.CSSProperties = {
  padding: '10px',
  background: '#ffffff',
  borderRadius: '12px',
  boxShadow: '0 8px 24px rgba(0,0,0,0.22)'
};

const inputLabelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: '0.72rem',
  fontWeight: 800,
  textTransform: 'uppercase',
  color: 'var(--text-muted)',
  marginBottom: '6px'
};

const copyRowStyle: React.CSSProperties = {
  display: 'flex',
  gap: '8px'
};

const linkInputStyle: React.CSSProperties = {
  flex: 1,
  minWidth: 0,
  padding: '10px 12px',
  background: 'var(--bg-input, #ffffff)',
  border: '1.5px solid var(--border-medium)',
  borderRadius: '8px',
  color: '#0f172a',
  fontWeight: 600,
  fontSize: '0.78rem',
  fontFamily: 'var(--font-mono)',
  outline: 'none'
};

const copyBtnStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: '6px',
  padding: '10px 14px',
  borderRadius: '8px',
  background: 'rgba(0, 176, 255, 0.15)',
  color: 'var(--team2-primary)',
  border: '1px solid rgba(0, 176, 255, 0.35)',
  fontWeight: 800,
  fontSize: '0.82rem',
  cursor: 'pointer'
};

const secondaryLinkBoxStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '10px',
  padding: '10px 12px',
  background: 'var(--bg-elevated)',
  borderRadius: '10px',
  border: '1px solid var(--border-subtle)',
  marginBottom: '12px'
};

const secondaryUrlTextStyle: React.CSSProperties = {
  fontSize: '0.74rem',
  color: 'var(--text-muted)',
  fontFamily: 'var(--font-mono)',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  marginTop: '2px'
};

const miniCopyBtnStyle: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '5px',
  padding: '7px 10px',
  borderRadius: '8px',
  background: 'var(--bg-card)',
  border: '1px solid var(--border-medium)',
  color: 'var(--text-main)',
  fontWeight: 700,
  fontSize: '0.75rem',
  cursor: 'pointer',
  flexShrink: 0
};

const whatsappBtnStyle: React.CSSProperties = {
  flex: 1,
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '8px',
  padding: '10px 12px',
  borderRadius: '10px',
  background: 'rgba(0, 230, 118, 0.14)',
  color: 'var(--team1-primary)',
  border: '1px solid rgba(0, 230, 118, 0.35)',
  fontWeight: 800,
  fontSize: '0.84rem',
  cursor: 'pointer'
};

const openTvBtnStyle: React.CSSProperties = {
  flex: 1,
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '8px',
  padding: '10px 12px',
  borderRadius: '10px',
  background: 'rgba(0, 176, 255, 0.14)',
  color: 'var(--team2-primary)',
  border: '1px solid rgba(0, 176, 255, 0.35)',
  fontWeight: 800,
  fontSize: '0.84rem',
  cursor: 'pointer'
};

const footerStyle: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'center',
  paddingTop: '12px',
  borderTop: '1px solid var(--border-subtle)',
  position: 'sticky',
  bottom: 0,
  flexShrink: 0
};

const primaryBtnStyle: React.CSSProperties = {
  width: '100%',
  padding: '12px',
  borderRadius: '10px',
  background: 'var(--team2-gradient)',
  color: '#070a10',
  fontWeight: 900,
  fontSize: '0.95rem',
  cursor: 'pointer'
};
