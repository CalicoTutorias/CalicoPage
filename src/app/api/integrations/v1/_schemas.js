/** Query schemas of /api/integrations/v1. Strict: an unknown parameter is an error. */

import { z } from 'zod';
import { SessionStatusEnum, TutorApplicationStatusEnum } from '@/generated/prisma';
import { parsePeriod } from '@/shared/metrics/period';

const day = z.iso.date();
const daysInOrder = [(q) => !q.from || !q.to || q.from <= q.to, { message: 'from must be on or before to', path: ['to'] }];
const page = {
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
};

export const emptyQuery = z.strictObject({});

// No text search here: the panel's search also matches people's emails.
export const sessionsQuery = z
  .strictObject({
    status: z.enum(Object.values(SessionStatusEnum)).optional(),
    from: day.optional(),
    to: day.optional(),
    upcoming: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
    ...page,
  })
  .refine(...daysInOrder);

export const applicationsQuery = z
  .strictObject({
    status: z.enum(Object.values(TutorApplicationStatusEnum)).optional(),
    from: day.optional(),
    to: day.optional(),
    ...page,
  })
  .refine(...daysInOrder);

export const eventsQuery = z.strictObject({
  filter: z.enum(['all', 'draft', 'published', 'finished', 'canceled']).default('all'),
});

export const coursesQuery = z.strictObject({ search: z.string().trim().max(100).default(''), ...page });

export const metricsQuery = z
  .strictObject({ from: day, to: day, bucket: z.enum(['week', 'month']).default('week') })
  .transform((q, ctx) => {
    const period = parsePeriod(q);
    if (!period.ok) {
      ctx.addIssue({ code: 'custom', message: period.error, path: ['to'] });
      return z.NEVER;
    }
    return { from: period.from, to: period.to, bucket: period.bucket };
  });
