import { apiRequest } from './api.js';

export function fetchPushPublicKey() {
  return apiRequest('/api/notifications/public-key', {
    method: 'GET',
    auth: false,
  });
}

export function fetchPushPreferences() {
  return apiRequest('/api/notifications/preferences', {
    method: 'GET',
    auth: true,
  });
}

export function subscribeToPush(matchId, subscription) {
  return apiRequest('/api/notifications/subscribe', {
    method: 'POST',
    auth: true,
    body: JSON.stringify({
      matchId,
      subscription: subscription.toJSON ? subscription.toJSON() : subscription,
    }),
  });
}

export function unsubscribeFromPush(endpoint) {
  return apiRequest('/api/notifications/subscribe', {
    method: 'DELETE',
    auth: true,
    body: JSON.stringify({ endpoint }),
  });
}

export function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) {
    output[i] = raw.charCodeAt(i);
  }
  return output;
}
