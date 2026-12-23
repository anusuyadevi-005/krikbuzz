import { GoogleGenAI } from '@google/genai';
import { env } from '../config/env.js';

/**
 * Custom error for upstream Gemini availability/timeout/quota failures.
 * Maps safely to HTTP 503 without exposing API keys or raw SDK internals.
 */
export class GeminiServiceError extends Error {
  constructor(message, code = 'AI_UNAVAILABLE') {
    super(message);
    this.name = 'GeminiServiceError';
    this.code = code;
    this.statusCode = 503;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableError(err) {
  const code = err?.code;
  return (
    code === 'AI_TIMEOUT' ||
    code === 'MODERATION_TIMEOUT' ||
    code === 'AI_UNAVAILABLE' ||
    code === 'MODERATION_UNAVAILABLE'
  );
}

/**
 * Centralized, reusable official Google Gen AI SDK (`@google/genai`) client wrapper.
 * Used by Phase 6 moderation AND Phase 7 commentary, Match Q&A, and innings summaries.
 * Never duplicates the SDK client and never exposes API keys.
 */
export class GeminiService {
  constructor({
    apiKey = env.GEMINI_API_KEY,
    model = env.GEMINI_MODEL,
    timeoutMs = env.AI_REQUEST_TIMEOUT_MS,
    maxConcurrent = 10,
    maxRetries = env.AI_MAX_RETRIES,
  } = {}) {
    this.apiKey = apiKey;
    this.model = model;
    this.timeoutMs = timeoutMs;
    this.maxConcurrent = maxConcurrent;
    this.maxRetries = maxRetries;

    this._client = null;
    this._inFlight = 0;
    this._metrics = {
      requests: 0,
      failures: 0,
      timeouts: 0,
      quotaErrors: 0,
      retries: 0,
      totalLatencyMs: 0,
      completed: 0,
      promptTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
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
   * Supports bounded retries with exponential backoff + jitter, timeout protection,
   * maxOutputTokens caps, and real token usage tracking.
   */
  async generateStructuredJson({
    systemInstruction,
    contents,
    responseJsonSchema,
    timeoutMs = this.timeoutMs,
    maxOutputTokens = 512,
    retries = 0,
    temperature = 0.2,
  }) {
    let lastError;
    const maxAttempts = Math.max(1, 1 + retries);

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        return await this._executeOnce({
          systemInstruction,
          contents,
          responseJsonSchema,
          timeoutMs,
          maxOutputTokens,
          temperature,
        });
      } catch (error) {
        lastError = error;
        if (attempt >= maxAttempts || !isRetryableError(error)) {
          throw error;
        }
        this._metrics.retries += 1;
        const backoff = Math.min(250 * 2 ** (attempt - 1), 3000) * (0.7 + Math.random() * 0.6);
        await sleep(backoff);
      }
    }

    throw lastError;
  }

  async _executeOnce({
    systemInstruction,
    contents,
    responseJsonSchema,
    timeoutMs,
    maxOutputTokens,
    temperature,
  }) {
    if (this._inFlight >= this.maxConcurrent) {
      this._metrics.failures += 1;
      throw new GeminiServiceError(
        'AI service is temporarily busy. Please try again shortly.',
        'AI_BUSY'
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
          temperature,
          maxOutputTokens,
        },
      });

      const timeoutPromise = new Promise((_, reject) => {
        timerId = setTimeout(() => {
          this._metrics.timeouts += 1;
          reject(
            new GeminiServiceError('AI service timed out. Please try again.', 'AI_TIMEOUT')
          );
        }, timeoutMs);
      });

      const response = await Promise.race([requestPromise, timeoutPromise]);
      const latencyMs = Date.now() - startedAt;
      this._metrics.totalLatencyMs += latencyMs;
      this._metrics.completed += 1;

      const usage = response?.usageMetadata;
      if (usage) {
        this._metrics.promptTokens += usage.promptTokenCount || 0;
        this._metrics.outputTokens += usage.candidatesTokenCount || 0;
        this._metrics.totalTokens += usage.totalTokenCount || 0;
      }

      const rawText = response?.text;
      if (typeof rawText !== 'string' || !rawText.trim()) {
        throw new GeminiServiceError(
          'AI service returned an empty response.',
          'AI_EMPTY_RESPONSE'
        );
      }

      let parsed;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        throw new GeminiServiceError(
          'AI service returned malformed JSON.',
          'AI_MALFORMED_OUTPUT'
        );
      }

      return { data: parsed, latencyMs, usage: usage || null };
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
          'AI service quota temporarily exceeded. Please try again later.',
          'AI_QUOTA'
        );
      }

      if (status === 401 || status === 403 || msg.includes('api key')) {
        throw new GeminiServiceError(
          'AI service credentials are invalid.',
          'AI_AUTH_ERROR'
        );
      }

      throw new GeminiServiceError(
        'AI service is temporarily unavailable. Please try again.',
        'AI_UNAVAILABLE'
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
      retries: this._metrics.retries,
      avgLatencyMs,
      tokenUsage: {
        promptTokens: this._metrics.promptTokens,
        outputTokens: this._metrics.outputTokens,
        totalTokens: this._metrics.totalTokens,
      },
    };
  }
}

export const geminiService = new GeminiService();
