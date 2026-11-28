import type { AppNotification } from '../types/padel';
import { collection, doc, setDoc, onSnapshot } from 'firebase/firestore';
import { db, cleanForFirestore } from './firebase';

const NOTIFICATIONS_STORAGE_KEY = 'padelmatch_notifications_v2';
const NOTIF_PERMISSION_KEY = 'padelmatch_push_permission_requested';
const AUTH_SESSION_KEY = 'padelmatch_auth_session_v3';

class NotificationService {
  private notifications: AppNotification[] = [];
  private listeners: Array<(notifications: AppNotification[]) => void> = [];

  constructor() {
    this.loadFromStorage();
    this.initFirestoreSync();
  }

  private getCurrentUserId(): string | null {
    if (typeof localStorage === 'undefined') return null;
    try {
      const raw = localStorage.getItem(AUTH_SESSION_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return parsed?.id || null;
      }
    } catch {
      // ignore
    }
    return null;
  }

  private initFirestoreSync(): void {
    try {
      onSnapshot(collection(db, 'notifications'), (snapshot) => {
        let changed = false;
        const currentUserId = this.getCurrentUserId();

        snapshot.forEach(docSnap => {
          const remote = docSnap.data() as AppNotification;
          if (!remote || !remote.id) return;

          // If notification is targeted to a specific recipient and we have a logged-in user that doesn't match, skip
          if (remote.recipientId && currentUserId && remote.recipientId !== currentUserId) {
            return;
          }

          const existingIdx = this.notifications.findIndex(n => n.id === remote.id);
          if (existingIdx === -1) {
            this.notifications.unshift(remote);
            changed = true;
            // Fire native notification if it just arrived for this user (within last 60s)
            if (!remote.read && Date.now() - remote.timestamp < 60000) {
              this.sendNativeNotification(remote.title, {
                body: remote.body,
                tag: remote.id
              });
            }
          } else if (remote.read && !this.notifications[existingIdx].read) {
            this.notifications[existingIdx].read = true;
            changed = true;
          }
        });

        if (changed) {
          this.notifications.sort((a, b) => b.timestamp - a.timestamp);
          this.saveToStorage();
          this.notify();
        }
      }, () => {
        // silent offline fallback
      });
    } catch {
      // silent fallback
    }
  }

  public isSupported(): boolean {
    return typeof window !== 'undefined' && 'Notification' in window;
  }

  public getPermission(): NotificationPermission {
    if (!this.isSupported()) return 'denied';
    return Notification.permission;
  }

  public async requestPermission(): Promise<NotificationPermission> {
    if (!this.isSupported()) return 'denied';

    try {
      const permission = await Notification.requestPermission();
      localStorage.setItem(NOTIF_PERMISSION_KEY, 'true');
      
      if (permission === 'granted') {
        // Send a celebratory welcome notification
        this.sendNativeNotification('🎾 ¡Notificaciones PadelMatch Activadas!', {
          body: 'Recibirás alertas de partidos abiertos (falta 1), invitaciones y ofertas de clubes.',
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          tag: 'welcome_padelmatch'
        });
      }
      return permission;
    } catch (e) {
      console.warn('Error solicitando permisos de notificación:', e);
      return 'denied';
    }
  }

  public async sendNativeNotification(title: string, options?: NotificationOptions): Promise<boolean> {
    if (!this.isSupported() || Notification.permission !== 'granted') {
      return false;
    }

    try {
      // Prefer Service Worker notification if available (works on mobile / background)
      if ('serviceWorker' in navigator && navigator.serviceWorker.ready) {
        const registration = await navigator.serviceWorker.ready;
        if (registration && typeof registration.showNotification === 'function') {
          await (registration as any).showNotification(title, {
            icon: '/pwa-192x192.png',
            badge: '/pwa-192x192.png',
            vibrate: [200, 100, 200],
            ...options
          });
          return true;
        }
      }

      // Fallback to desktop Notification constructor
      new Notification(title, {
        icon: '/pwa-192x192.png',
        ...options
      });
      return true;
    } catch (err) {
      console.warn('Error enviando notificación nativa:', err);
      return false;
    }
  }

  public getNotifications(): AppNotification[] {
    return [...this.notifications];
  }

  public getUnreadCount(): number {
    return this.notifications.filter(n => !n.read).length;
  }

  public markAsRead(id: string): void {
    this.notifications = this.notifications.map(n => {
      if (n.id === id) {
        const updated = { ...n, read: true };
        setDoc(doc(db, 'notifications', id), { read: true }, { merge: true }).catch(() => {});
        return updated;
      }
      return n;
    });
    this.saveToStorage();
    this.notify();
  }

  public markAllAsRead(): void {
    this.notifications = this.notifications.map(n => {
      if (!n.read) {
        setDoc(doc(db, 'notifications', n.id), { read: true }, { merge: true }).catch(() => {});
      }
      return { ...n, read: true };
    });
    this.saveToStorage();
    this.notify();
  }

  public addNotification(notification: Omit<AppNotification, 'id' | 'timestamp' | 'read'>): AppNotification {
    const newNotif: AppNotification = {
      ...notification,
      id: 'notif-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6),
      timestamp: Date.now(),
      read: false
    };

    this.notifications = [newNotif, ...this.notifications];
    this.saveToStorage();
    this.notify();

    // Persist to Cloud Firestore for cross-device delivery
    setDoc(doc(db, 'notifications', newNotif.id), cleanForFirestore(newNotif)).catch(() => {});

    // Trigger native device notification if broadcast or addressed to current user
    const currentUserId = this.getCurrentUserId();
    if (!newNotif.recipientId || !currentUserId || newNotif.recipientId === currentUserId) {
      this.sendNativeNotification(newNotif.title, {
        body: newNotif.body,
        tag: newNotif.id
      });
    }

    return newNotif;
  }

  public sendTestAlert(type: 'open_match' | 'friend_invite' | 'club_offer'): void {
    if (type === 'open_match') {
      this.addNotification({
        type: 'open_match',
        title: '🎾 ¡Falta 1 en 4ª Categoría!',
        body: 'Partido hoy a las 19:30 en Club Central Padel (Cancha 2). Toca para sumarte.',
        clubName: 'Club Central Padel',
        courtName: 'Cancha 2',
        category: '4ta'
      });
    } else if (type === 'friend_invite') {
      this.addNotification({
        type: 'friend_invite',
        title: '✉️ Invitación a Partido',
        body: 'Mario Labbé te ha invitado a un partido desafiante en Club Deportivo Oriente.',
        clubName: 'Club Deportivo Oriente'
      });
    } else {
      this.addNotification({
        type: 'club_offer',
        title: '🔥 Hora Valle: 30% Descuento',
        body: 'Pistas libres hoy entre 14:00 y 17:00 en Club Padel Park con tarifa reducida.',
        clubName: 'Club Padel Park',
        discountPercentage: 30
      });
    }
  }

  public subscribe(listener: (notifications: AppNotification[]) => void): () => void {
    this.listeners.push(listener);
    listener(this.getNotifications());
    return () => {
      this.listeners = this.listeners.filter(l => l !== listener);
    };
  }

  private notify(): void {
    this.listeners.forEach(l => l(this.getNotifications()));
  }

  private loadFromStorage(): void {
    if (typeof localStorage === 'undefined') return;

    try {
      localStorage.removeItem('padelmatch_notifications_feed');
      const saved = localStorage.getItem(NOTIFICATIONS_STORAGE_KEY);
      if (saved) {
        this.notifications = JSON.parse(saved);
      } else {
        this.notifications = [];
        this.saveToStorage();
      }
    } catch (e) {
      console.warn('Error loading notifications:', e);
      this.notifications = [];
    }
  }

  private saveToStorage(): void {
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(NOTIFICATIONS_STORAGE_KEY, JSON.stringify(this.notifications));
    } catch (e) {
      console.warn('Error saving notifications:', e);
    }
  }
}

export const notificationService = new NotificationService();
