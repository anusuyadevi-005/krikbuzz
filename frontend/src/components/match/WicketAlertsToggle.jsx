import { useEffect, useState } from 'react';
import { Bell, BellOff, Loader2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import {
  fetchPushPreferences,
  fetchPushPublicKey,
  subscribeToPush,
  unsubscribeFromPush,
  urlBase64ToUint8Array,
} from '../../services/notificationService.js';

/**
 * Deliberate opt-in toggle for browser Web Push Wicket Alerts.
 * Requests Notification permission ONLY after the user clicks the button.
 */
export default function WicketAlertsToggle({ matchId = 'demo' }) {
  const { isAuthenticated } = useAuth();
  const [supported] = useState(
    () =>
      typeof window !== 'undefined' &&
      'serviceWorker' in navigator &&
      'PushManager' in window &&
      'Notification' in window
  );

  const [configured, setConfigured] = useState(false);
  const [publicKey, setPublicKey] = useState(null);
  const [enabled, setEnabled] = useState(false);
  const [loading, setLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');

  useEffect(() => {
    let active = true;
    fetchPushPublicKey()
      .then(({ data }) => {
        if (!active) return;
        setConfigured(Boolean(data?.enabled && data?.publicKey));
        setPublicKey(data?.publicKey || null);
      })
      .catch(() => {});

    if (isAuthenticated) {
      fetchPushPreferences()
        .then(({ data }) => {
          if (active) setEnabled(Boolean(data?.enabled));
        })
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, [isAuthenticated]);

  if (!supported || !isAuthenticated) {
    return null;
  }

  async function handleEnable() {
    if (!configured || !publicKey) {
      setStatusMessage('Push notifications are not configured on the server yet.');
      return;
    }

    setLoading(true);
    setStatusMessage('');
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setStatusMessage('Notification permission was denied.');
        return;
      }

      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      });
      await subscribeToPush(matchId, subscription);
      setEnabled(true);
      setStatusMessage('Wicket alerts enabled.');
    } catch (err) {
      setStatusMessage(err.message || 'Unable to enable wicket alerts.');
    } finally {
      setLoading(false);
    }
  }

  async function handleDisable() {
    setLoading(true);
    setStatusMessage('');
    try {
      const registration = await navigator.serviceWorker.ready;
      const sub = await registration.pushManager.getSubscription();
      if (sub) {
        await unsubscribeFromPush(sub.endpoint);
        await sub.unsubscribe();
      }
      setEnabled(false);
      setStatusMessage('Wicket alerts disabled.');
    } catch (err) {
      setStatusMessage(err.message || 'Unable to disable wicket alerts.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="inline-flex flex-wrap items-center gap-2">
      <button
        type="button"
        disabled={loading}
        onClick={enabled ? handleDisable : handleEnable}
        className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-60 ${
          enabled
            ? 'border-accent/40 bg-accent-soft text-accent hover:bg-accent/20'
            : 'border-border-strong bg-surface-elevated text-ink-muted hover:border-accent/50 hover:text-accent'
        }`}
      >
        {loading ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
        ) : enabled ? (
          <BellOff className="h-3.5 w-3.5" aria-hidden="true" />
        ) : (
          <Bell className="h-3.5 w-3.5" aria-hidden="true" />
        )}
        <span>{enabled ? 'Disable Wicket Alerts' : 'Enable Wicket Alerts'}</span>
      </button>
      {statusMessage && (
        <span role="status" className="text-[11px] text-ink-dim">
          {statusMessage}
        </span>
      )}
    </div>
  );
}
