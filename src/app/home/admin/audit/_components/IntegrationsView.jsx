'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import { Check, Copy, KeyRound } from 'lucide-react';
import { Button } from '@/components/ui/button-admin';
import { IntegrationKeyService } from '@/app/services/core/IntegrationKeyService';
import { useI18n } from '@/lib/i18n';
import { INTEGRATION_SCOPES } from '@/shared/integrations/scopes';
import ConfirmDialog from '../../eventos/_components/ConfirmDialog';
import {
  CARD, CHIP, ERROR_BOX, HINT, INFO_BOX, INK, INPUT, LABEL, MUTED, TABLE_WRAP, TD, TH, TONE, TR,
} from '../../eventos/_components/ui';

const K = 'admin.integrations';
const scopeKey = (scope) => `${K}.scopes.${scope.split(':')[0]}`;
const errorKey = (res, name) => `${K}.errors.${res.status === 429 ? 'rateLimited' : name}`;

function useDateTime() {
  const { locale } = useI18n();
  return (value) => new Date(value).toLocaleString(locale === 'en' ? 'en-US' : 'es-CO', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

/** The new key, shown once. */
function NewSecret({ secret, onDone }) {
  const { t } = useI18n();
  const id = useId();
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(secret);
      setCopied(true);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  };

  return (
    <div role="status" className={`${INFO_BOX} flex flex-col gap-2`}>
      <p className="font-bold">{t(`${K}.secretTitle`)}</p>
      <p>{t(`${K}.secretHint`)}</p>
      <label htmlFor={id} className={LABEL}>{t(`${K}.secretLabel`)}</label>
      <input id={id} readOnly value={secret} onFocus={(e) => e.target.select()} className={`${INPUT} font-mono`} />
      {failed && <p role="alert">{t(`${K}.errors.copy`)}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="primary" onClick={copy}>
          {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          {t(`${K}.${copied ? 'copied' : 'copy'}`)}
        </Button>
        <Button type="button" variant="secondary" onClick={onDone}>{t(`${K}.done`)}</Button>
      </div>
    </div>
  );
}

function CreateForm({ onCreated }) {
  const { t } = useI18n();
  const id = useId();
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState(INTEGRATION_SCOPES);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const toggle = (scope) =>
    setScopes((current) => (current.includes(scope) ? current.filter((s) => s !== scope) : [...current, scope]));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await IntegrationKeyService.createKey({ name: name.trim(), scopes });
    setBusy(false);
    if (!res.success) {
      setError(t(errorKey(res, 'create')));
      return;
    }
    setName('');
    onCreated(res);
  };

  return (
    <form onSubmit={submit} className={`${CARD} p-4 flex flex-col gap-3`}>
      <div className="flex flex-col gap-1">
        <label htmlFor={id} className={LABEL}>{t(`${K}.name`)}</label>
        <input
          id={id}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t(`${K}.namePlaceholder`)}
          minLength={2}
          maxLength={80}
          required
          className={INPUT}
        />
      </div>
      <fieldset className="flex flex-col gap-1">
        <legend className={LABEL}>{t(`${K}.scopesLabel`)}</legend>
        <div className="flex flex-wrap gap-4">
          {INTEGRATION_SCOPES.map((scope) => (
            <label key={scope} className={`flex items-center gap-2 text-sm ${INK}`}>
              <input type="checkbox" checked={scopes.includes(scope)} onChange={() => toggle(scope)} />
              {t(scopeKey(scope))}
            </label>
          ))}
        </div>
      </fieldset>
      {error && <p role="alert" className={ERROR_BOX}>{error}</p>}
      <Button type="submit" variant="primary" className="self-start" disabled={busy || name.trim().length < 2 || scopes.length === 0}>
        <KeyRound aria-hidden="true" />
        {t(`${K}.${busy ? 'creating' : 'create'}`)}
      </Button>
    </form>
  );
}

function UsagePanel({ apiKey }) {
  const { t } = useI18n();
  const formatDate = useDateTime();
  const [state, setState] = useState({ requests: null, error: null });

  useEffect(() => {
    let active = true;
    IntegrationKeyService.listRequests(apiKey.id).then((res) => {
      if (active) setState(res.success ? { requests: res.requests, error: null } : { requests: null, error: errorKey(res, 'usage') });
    });
    return () => { active = false; };
  }, [apiKey.id]);

  return (
    <section className="flex flex-col gap-2">
      <h3 className={`text-sm font-bold ${INK}`}>{t(`${K}.usageTitle`, { name: apiKey.name })}</h3>
      {state.error && <p role="alert" className={ERROR_BOX}>{t(state.error)}</p>}
      {state.requests?.length === 0 && <p className={HINT}>{t(`${K}.usageEmpty`)}</p>}
      {state.requests?.length > 0 && (
        <div className={TABLE_WRAP}>
          <table className="w-full text-sm">
            <thead>
              <tr>{['date', 'request', 'result', 'ip'].map((c) => <th key={c} className={TH}>{t(`${K}.usageTable.${c}`)}</th>)}</tr>
            </thead>
            <tbody>
              {state.requests.map((r) => (
                <tr key={r.id} className={TR}>
                  <td className={`${TD} whitespace-nowrap`}>{formatDate(r.createdAt)}</td>
                  <td className={`${TD} font-mono text-xs break-all`}>{r.query ? `${r.path}?${r.query}` : r.path}</td>
                  <td className={TD}><span className={`${CHIP} ${r.status < 400 ? TONE.success : TONE.danger}`}>{r.status}</span></td>
                  <td className={TD}>{r.ipAddress ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Keys other applications use to read Calico's API: create, watch, revoke. */
export default function IntegrationsView() {
  const { t } = useI18n();
  const formatDate = useDateTime();
  const [keys, setKeys] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [secret, setSecret] = useState(null);
  const [usageId, setUsageId] = useState(null);
  const [revoking, setRevoking] = useState(null);
  const [busy, setBusy] = useState(false);
  const [revokeError, setRevokeError] = useState(null);

  const load = useCallback(() => IntegrationKeyService.listKeys().then((res) => {
    setLoadError(res.success ? null : errorKey(res, 'load'));
    if (res.success) setKeys(res.keys);
  }), []);

  useEffect(() => { load(); }, [load]);

  const revoke = async () => {
    setBusy(true);
    setRevokeError(null);
    const res = await IntegrationKeyService.revokeKey(revoking.id);
    setBusy(false);
    if (!res.success) {
      setRevokeError(t(errorKey(res, 'revoke')));
      return;
    }
    setRevoking(null);
    load();
  };

  const usageOf = keys?.find((k) => k.id === usageId);

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 className={`text-lg font-bold ${INK}`}>{t(`${K}.title`)}</h2>
        <p className={`text-xs ${MUTED}`}>{t(`${K}.subtitle`)}</p>
      </div>

      {secret
        ? <NewSecret secret={secret} onDone={() => setSecret(null)} />
        : <CreateForm onCreated={(res) => { setSecret(res.secret); load(); }} />}

      {loadError && <p role="alert" className={ERROR_BOX}>{t(loadError)}</p>}
      {keys?.length === 0 && <p className={HINT}>{t(`${K}.empty`)}</p>}
      {keys?.length > 0 && (
        <div className={TABLE_WRAP}>
          <table className="w-full text-sm">
            <thead>
              <tr>
                {['app', 'access', 'created', 'lastUsed', 'status', 'actions'].map((c) => (
                  <th key={c} className={TH}>{t(`${K}.table.${c}`)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {keys.map((k) => (
                <tr key={k.id} className={TR}>
                  <td className={TD}>
                    <p className={`font-medium ${INK}`}>{k.name}</p>
                    <p className={`font-mono ${HINT}`}>…{k.hint}</p>
                  </td>
                  <td className={TD}>{k.scopes.map((s) => t(scopeKey(s))).join(', ')}</td>
                  <td className={TD}>
                    <p className="whitespace-nowrap">{formatDate(k.createdAt)}</p>
                    {k.createdBy && <p className={HINT}>{t(`${K}.by`, { name: k.createdBy.name })}</p>}
                  </td>
                  <td className={`${TD} whitespace-nowrap`}>{k.lastUsedAt ? formatDate(k.lastUsedAt) : t(`${K}.never`)}</td>
                  <td className={TD}>
                    <span className={`${CHIP} ${k.revokedAt ? TONE.neutral : TONE.success}`}>
                      {t(`${K}.${k.revokedAt ? 'revoked' : 'active'}`)}
                    </span>
                  </td>
                  <td className={TD}>
                    <div className="flex gap-2">
                      <Button size="sm" variant="secondary" onClick={() => setUsageId(usageId === k.id ? null : k.id)}>
                        {t(`${K}.${usageId === k.id ? 'hideUsage' : 'usage'}`)}
                      </Button>
                      {!k.revokedAt && (
                        <Button size="sm" variant="danger" onClick={() => { setRevokeError(null); setRevoking(k); }}>
                          {t(`${K}.revoke`)}
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {usageOf && <UsagePanel key={usageOf.id} apiKey={usageOf} />}

      <ConfirmDialog
        open={Boolean(revoking)}
        title={t(`${K}.revokeTitle`, { name: revoking?.name ?? '' })}
        message={t(`${K}.revokeMessage`)}
        confirmLabel={t(`${K}.revoke`)}
        destructive
        busy={busy}
        error={revokeError}
        onConfirm={revoke}
        onCancel={() => setRevoking(null)}
      />
    </div>
  );
}
