/**
 * Integration keys (/api/integrations/v1): prefix and what a key may read.
 * Read-only by design: payments, finances and writes have no scope. The only
 * contacts a key reads are those of tutor applicants (`applications:read`).
 */

export const INTEGRATION_KEY_PREFIX = 'cik_';

export const INTEGRATION_SCOPES = ['sessions:read', 'events:read', 'courses:read', 'metrics:read', 'applications:read'];
