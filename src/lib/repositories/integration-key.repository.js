/**
 * Integration Key Repository
 * Prisma wrappers for the keys other applications use on /api/integrations/v1
 * and the log of what they read. `keyHash` never leaves this file.
 *
 * Models: IntegrationKey, IntegrationRequestLog
 */

import prisma from '../prisma';

const KEY_SELECT = {
  id: true,
  name: true,
  hint: true,
  scopes: true,
  lastUsedAt: true,
  revokedAt: true,
  createdAt: true,
  createdBy: { select: { id: true, name: true } },
};

export function create(data) {
  return prisma.integrationKey.create({ data, select: KEY_SELECT });
}

export function findAll() {
  return prisma.integrationKey.findMany({ orderBy: { createdAt: 'desc' }, select: KEY_SELECT });
}

export function findById(id) {
  return prisma.integrationKey.findUnique({ where: { id }, select: KEY_SELECT });
}

/** @returns {Promise<boolean>} false when it does not exist or was already revoked */
export async function revoke(id, now) {
  const { count } = await prisma.integrationKey.updateMany({
    where: { id, revokedAt: null },
    data: { revokedAt: now },
  });
  return count > 0;
}

export function createRequestLog(data) {
  return prisma.integrationRequestLog.create({ data, select: { id: true } });
}

export function findRequestLogs(keyId, limit) {
  return prisma.integrationRequestLog.findMany({
    where: { keyId },
    orderBy: { createdAt: 'desc' },
    take: limit,
    select: { id: true, path: true, query: true, status: true, ipAddress: true, createdAt: true },
  });
}

export async function deleteRequestLogsBefore(date) {
  const { count } = await prisma.integrationRequestLog.deleteMany({ where: { createdAt: { lt: date } } });
  return count;
}
