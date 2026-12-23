import { eventBus as defaultEventBus } from '../services/eventBus.js';

/**
 * Reusable broadcasting adapter interface.
 * In Phase 4 this wraps the in-process EventBus.
 * In a future multi-instance scaling phase, a Redis Pub/Sub adapter can implement
 * this exact same `{ subscribe, publish }` interface without touching the scoring engine
 * or WebSocket connection hub.
 */
export function createLocalBroadcaster(bus = defaultEventBus) {
  return {
    subscribe(eventName, handler) {
      bus.on(eventName, handler);
      return () => bus.off(eventName, handler);
    },
    publish(eventName, payload) {
      bus.safeEmit(eventName, payload);
    },
  };
}
