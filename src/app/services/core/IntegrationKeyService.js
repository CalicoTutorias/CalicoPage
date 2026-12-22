/**
 * IntegrationKeyService — frontend
 *
 * Keys other applications use to read Calico's API (admin → Auditoría →
 * Integraciones). `secret` only comes back from createKey, once.
 *
 * Backend:
 *   GET/POST /api/admin/integrations/keys
 *   POST     /api/admin/integrations/keys/:id/revoke
 *   GET      /api/admin/integrations/keys/:id/requests
 */

import { authFetch } from '../authFetch';
import { API_URL } from '@/config/api';

const BASE = `${API_URL}/admin/integrations/keys`;
const result = ({ ok, status, data }) => ({ ...(data || {}), success: Boolean(ok && data?.success), status });

class IntegrationKeyServiceClass {
  async listKeys() {
    return result(await authFetch(BASE));
  }

  async createKey({ name, scopes }) {
    return result(await authFetch(BASE, { method: 'POST', body: JSON.stringify({ name, scopes }) }));
  }

  async revokeKey(id) {
    return result(await authFetch(`${BASE}/${encodeURIComponent(id)}/revoke`, { method: 'POST' }));
  }

  async listRequests(id) {
    return result(await authFetch(`${BASE}/${encodeURIComponent(id)}/requests`));
  }
}

export const IntegrationKeyService = new IntegrationKeyServiceClass();
export default IntegrationKeyService;
