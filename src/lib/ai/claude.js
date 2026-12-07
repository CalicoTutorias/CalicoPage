/**
 * Claude API client (server only).
 *
 * Used by the admin features that write marketing copy (event announcements).
 * The key is ANTHROPIC_API_KEY (a Claude Console API key, billed apart from
 * any Claude subscription); without it every caller gets AI_NOT_CONFIGURED
 * (503) instead of a crash, so the rest of the admin keeps working.
 *
 * ANTHROPIC_ANNOUNCEMENT_MODEL overrides the model (default claude-opus-5-5).
 */

import Anthropic from '@anthropic-ai/sdk';

export const DEFAULT_MODEL = 'claude-opus-5-5';

let client = null;

export function isClaudeConfigured() {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

export function announcementModel() {
  return process.env.ANTHROPIC_ANNOUNCEMENT_MODEL || DEFAULT_MODEL;
}

/** Shared client; null when ANTHROPIC_API_KEY is not set. */
export function getClaudeClient() {
  if (!isClaudeConfigured()) return null;
  if (!client) client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 2, timeout: 50_000 });
  return client;
}

export { Anthropic };
