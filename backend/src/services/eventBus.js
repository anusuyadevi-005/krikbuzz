import { EventEmitter } from 'events';

/**
 * Internal event bus decoupling match persistence from future WebSocket
 * broadcasting (Phase 4) and asynchronous AI commentary workers (Phase 5+).
 *
 * Listeners MUST NEVER corrupt committed match data: `safeEmit` catches and logs
 * any listener error independently so remaining listeners continue cleanly.
 */
class MatchEventBus extends EventEmitter {
  safeEmit(eventName, payload) {
    const listeners = this.listeners(eventName);
    for (const listener of listeners) {
      try {
        const result = listener(payload);
        // Guard against unhandled promise rejections from async listeners.
        if (result && typeof result.catch === 'function') {
          result.catch((error) => {
            console.error(`[EventBus] Async listener error on "${eventName}":`, error?.message || error);
          });
        }
      } catch (error) {
        console.error(`[EventBus] Listener error on "${eventName}":`, error?.message || error);
      }
    }
  }
}

export const eventBus = new MatchEventBus();
eventBus.setMaxListeners(50);

export { MatchEventBus };
