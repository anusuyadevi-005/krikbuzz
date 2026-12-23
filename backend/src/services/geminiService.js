import { GoogleGenAI } from '@google/genai';
import { env } from '../config/env.js';

/**
 * Custom error for upstream Gemini availability/timeout/quota failures.
 * Maps safely to HTTP 503 without exposing API keys or raw SDK internals.
 */
export class GeminiServiceError extends Error {
  constructor(message, code = 'MODERATION_UNAVAILABLE') {
    super(message);
    this.name = 'GeminiServiceError';
    this.code = code;
    this.statusCode = 503;
  }
}

/**
 * Reusable official Google Gen AI SDK (`@google/genai`) client wrapper.
 * Supports configurable model (`GEMINI_MODEL`), strict timeouts, bounded concurrency,
 * and structured JSON output for moderation (Phase 6) and future AI features (Phase 7).
 */
export class GeminiService {
  constructor({
    apiKey = env.GEMINI_API_KEY,
    model = env.GEMINI_MODEL,
    timeoutMs = env.AI_MODERATION_TIMEOUT_MS,
    maxConcurrent = 10,
  } = {}) {
    this.apiKey = apiKey;
    this.model = model;
    this.timeoutMs = timeoutMs;
    this.maxConcurrent = maxConcurrent;

    this._client = null;
    this._inFlight = 0;
    this._metrics = {
      requests: 0,
      failures: 0,
      timeouts: 0,
      quotaErrors: 0,
      totalLatencyMs: 0,
      completed: 0,
    };
  }

  isConfigured() {
    return Boolean(this.apiKey && this.apiKey.trim().length > 0);
  }

  _getClient() {
    if (!this.isConfigured()) {
      throw new GeminiServiceError(
        'Gemini API key is not configured on the server.',
        'GEMINI_NOT_CONFIGURED'
      );
    }
    if (!this._client) {
      this._client = new GoogleGenAI({ apiKey: this.apiKey });
    }
    return this._client;
  }

  /**
   * Calls Gemini requesting structured JSON output validated by the caller.
   * Uses `responseMimeType: 'application/json'` and `responseJsonSchema` per official `@google/genai` docs.
   */
  async generateStructuredJson({
    systemInstruction,
    contents,
    responseJsonSchema,
    timeoutMs = this.timeoutMs,
  }) {
    if (this._inFlight >= this.maxConcurrent) {
      this._metrics.failures += 1;
      throw new GeminiServiceError(
        'AI moderation service is temporarily busy. Please try again shortly.',
        'MODERATION_BUSY'
      );
    }

    const client = this._getClient();
    const startedAt = Date.now();
    this._inFlight += 1;
    this._metrics.requests += 1;

    let timerId;
    try {
      const requestPromise = client.models.generateContent({
        model: this.model,
        contents,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseJsonSchema,
          temperature: 0,
        },
      });

      const timeoutPromise = new Promise((_, reject) => {
        timerId = setTimeout(() => {
          this._metrics.timeouts += 1;
          reject(
            new GeminiServiceError(
              'Moderation service timed out. Please try again.',
              'MODERATION_TIMEOUT'
            )
          );
        }, timeoutMs);
      });

      const response = await Promise.race([requestPromise, timeoutPromise]);
      const latencyMs = Date.now() - startedAt;
      this._metrics.totalLatencyMs += latencyMs;
      this._metrics.completed += 1;

      const rawText = response?.text;
      if (typeof rawText !== 'string' || !rawText.trim()) {
        throw new GeminiServiceError(
          'Moderation service returned an empty response.',
          'MODERATION_EMPTY_RESPONSE'
        );
      }

      let parsed;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        throw new GeminiServiceError(
          'Moderation service returned malformed JSON.',
          'MODERATION_MALFORMED_OUTPUT'
        );
      }

      return { data: parsed, latencyMs };
    } catch (error) {
      if (error instanceof GeminiServiceError) {
        this._metrics.failures += 1;
        throw error;
      }

      this._metrics.failures += 1;
      const status = error?.status || error?.statusCode;
      const msg = String(error?.message || '').toLowerCase();

      if (status === 429 || msg.includes('quota') || msg.includes('resource_exhausted')) {
        this._metrics.quotaErrors += 1;
        throw new GeminiServiceError(
          'Moderation service quota temporarily exceeded. Please try again later.',
          'MODERATION_QUOTA'
        );
      }

      if (status === 401 || status === 403 || msg.includes('api key')) {
        throw new GeminiServiceError(
          'Moderation service credentials are invalid.',
          'MODERATION_AUTH_ERROR'
        );
      }

      throw new GeminiServiceError(
        'Moderation service is temporarily unavailable. Please try again.',
        'MODERATION_UNAVAILABLE'
      );
    } finally {
      clearTimeout(timerId);
      this._inFlight -= 1;
    }
  }

  getMetrics() {
    const avgLatencyMs =
      this._metrics.completed > 0
        ? Math.round((this._metrics.totalLatencyMs / this._metrics.completed) * 100) / 100
        : 0;

    return {
      configured: this.isConfigured(),
      model: this.model,
      inFlight: this._inFlight,
      requests: this._metrics.requests,
      failures: this._metrics.failures,
      timeouts: this._metrics.timeouts,
      quotaErrors: this._metrics.quotaErrors,
      avgLatencyMs,
    };
  }
}

export const geminiService = new GeminiService();
