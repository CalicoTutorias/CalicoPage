/**
 * Integration keys (/api/integrations/v1): prefix and what a key may read.
 * Read-only by design: contacts, payments, finances and writes have no scope.
 */

export const INTEGRATION_KEY_PREFIX = 'cik_';

export const INTEGRATION_SCOPES = ['sessions:read', 'events:read', 'courses:read', 'metrics:read', 'applications:read'];
