/**
 * Integration keys: the credentials other applications use to read Calico's
 * data through /api/integrations/v1. Admins create and revoke them; the key
 * itself is returned once, at creation, and only its SHA-256 is stored.
 */

import { randomBytes } from 'crypto';
import * as repo from '../repositories/integration-key.repository';
import * as auditService from './admin-audit.service';
import { hashIntegrationKey } from '../auth/guards';
import { INTEGRATION_KEY_PREFIX } from '@/shared/integrations/scopes';

export const REQUEST_LOG_RETENTION_DAYS = 90;
const REQUEST_LOG_PAGE = 50;
const DAY_MS = 24 * 60 * 60 * 1000;

function notFound() {
  return Object.assign(new Error('KEY_NOT_FOUND'), { code: 'KEY_NOT_FOUND' });
}

/** @returns {Promise<{ key: object, secret: string }>} `secret` is never readable again */
export async function createKey({ adminId, name, scopes, request }) {
  const secret = `${INTEGRATION_KEY_PREFIX}${randomBytes(32).toString('hex')}`;
  const key = await repo.create({
    name,
    scopes: [...new Set(scopes)],
    keyHash: hashIntegrationKey(secret),
    hint: secret.slice(-4),
    createdById: adminId,
  });
  await auditService.logAction({
    adminId,
    action: auditService.ADMIN_ACTIONS.INTEGRATION_KEY_CREATE,
    targetType: 'IntegrationKey',
    targetId: key.id,
    payload: { name: key.name, scopes: key.scopes },
    request,
  });
  return { key, secret };
}

export function listKeys() {
  return repo.findAll();
}

/** Revoking twice is harmless: the first date stays. */
export async function revokeKey({ adminId, id, request }) {
  const revoked = await repo.revoke(id, new Date());
  const key = await repo.findById(id);
  if (!key) throw notFound();
  if (revoked) {
    await auditService.logAction({
      adminId,
      action: auditService.ADMIN_ACTIONS.INTEGRATION_KEY_REVOKE,
      targetType: 'IntegrationKey',
      targetId: id,
      payload: { name: key.name },
      request,
    });
  }
  return key;
}

/** Latest requests made with a key, newest first. */
export async function listRequests(id) {
  if (!(await repo.findById(id))) throw notFound();
  return repo.findRequestLogs(id, REQUEST_LOG_PAGE);
}

/** Record one request. Never throws: a lost log entry must not fail the read. */
export async function logRequest({ keyId, path, query, status, ipAddress }) {
  try {
    await repo.createRequestLog({
      keyId,
      path,
      query: query ? query.slice(0, 500) : null,
      status,
      ipAddress: ipAddress ?? null,
    });
  } catch (err) {
    console.error('[integration-key] Failed to log request:', { keyId, path, err: err.message });
  }
}

/** Delete the request logs past their retention. Never throws. */
export async function pruneRequestLogs(now = new Date()) {
  try {
    return await repo.deleteRequestLogsBefore(new Date(now.getTime() - REQUEST_LOG_RETENTION_DAYS * DAY_MS));
  } catch (err) {
    console.error('[integration-key] Failed to prune request logs:', err.message);
    return 0;
  }
}
