/**
 * PadelMatch MVP Feature Flags
 *
 * Centraliza los módulos activos para el flujo rápido en cancha (<15s, $0 fricción)
 * y mantiene ocultos los módulos sociales, ranking ELO, clubes, suscripciones,
 * smartwatch y administración hasta Fase 2.
 */
export const FEATURE_FLAGS = {
  // CORE MVP (Activos)
  QUICK_MATCH_HOME: true,
  QUICK_QR_LOBBY: true,
  COURT_TV_MODE: true,
  VOICE_REFEREE_TTS: true,
  AUDIO_KEEP_ALIVE_30HZ: true,
  GUEST_HOST_INSTANT_START: true,

  // POSTERGADOS / OCULTOS EN MVP
  ENABLE_SMARTWATCH: false,
  ENABLE_AUTH_REQUIRED: false,
  ENABLE_SOCIAL: false,
  ENABLE_CHAT: false,
  ENABLE_GROUPS: false,
  ENABLE_SCHEDULE: false,
  ENABLE_COMMUNITY_ELO: false,
  ENABLE_CLUBS: false,
  ENABLE_SUBSCRIPTIONS: false,
  ENABLE_ADMIN: false,
  ENABLE_USER_PROFILE: false,
  ENABLE_NOTIFICATIONS: false,
  ENABLE_BLUETOOTH_CALIBRATION: false,
} as const;

export const MVP_FEATURE_FLAGS = FEATURE_FLAGS;
export const CANONICAL_APP_URL = 'https://padelmatch.web.app';
