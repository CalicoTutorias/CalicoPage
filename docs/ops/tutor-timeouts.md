# Sessions the tutor did not answer

`POST /api/jobs/tutor-timeouts` closes the paid sessions whose tutor let the time to answer run out, tells the students and sends the 20-minute reminder. Rules: [functional.md §2.2.5](../specs/functional.md). Code: `src/lib/services/tutor-timeout.service.js`.

**Without this job nothing expires**: late answers are still refused, but the session stays "Por confirmar" and the student hears nothing.

```
Apps Script (every 5 min) ──POST + x-admin-secret──▶ /api/jobs/tutor-timeouts
```

Vercel Cron is not an option on Hobby (one run per day at most). It is the same setup as the [payment sweeper](payments-sweeper.md) and can live in the same Apps Script project, with the same `ADMIN_SECRET`.

## Setup (once)

1. Apply the migration `20270104000000_session_tutor_timeout` and deploy.
2. In the Apps Script project of the payment sweeper, add a file with the code below and edit `TIMEOUTS_URL`.
3. Run `sweepTutorTimeouts` once by hand; **Executions** shows the summary it logged.
4. Run `installTutorTimeoutsTrigger` once.

```javascript
/** Calico — every 5 minutes: POST /api/jobs/tutor-timeouts with x-admin-secret. */
const TIMEOUTS_URL = 'https://TU-DOMINIO/api/jobs/tutor-timeouts';
const TIMEOUTS_ALERTS = 'calico-tutorias@gmail.com';

function sweepTutorTimeouts() {
  const props = PropertiesService.getScriptProperties();
  const wasHealthy = props.getProperty('timeoutsHealthy') !== 'false';
  let failure = '';
  try {
    const res = UrlFetchApp.fetch(TIMEOUTS_URL, {
      method: 'post',
      headers: { 'x-admin-secret': props.getProperty('ADMIN_SECRET') || '' },
      muteHttpExceptions: true,
    });
    if (res.getResponseCode() === 200) console.log(res.getContentText());
    else failure = 'HTTP ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 500);
  } catch (err) {
    failure = String(err);
  }
  // One email when it breaks, not one per run.
  if (failure && wasHealthy) {
    MailApp.sendEmail(TIMEOUTS_ALERTS, '🔴 Calico: no se están cerrando las tutorías sin respuesta', failure);
  }
  props.setProperty('timeoutsHealthy', failure ? 'false' : 'true');
}

function installTutorTimeoutsTrigger() {
  ScriptApp.getProjectTriggers()
    .filter((t) => t.getHandlerFunction() === 'sweepTutorTimeouts')
    .forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('sweepTutorTimeouts').timeBased().everyMinutes(5).create();
}
```

## Reading a run

`{ success, expired, notified, reminded, failed, studentHours }`

- `studentHours: false`: it is night for the students. Sessions expire, and the notices wait until 10 a. m.
- `failed` above 0: those sessions are tried again in the next run. Sentry has them as `tutor_timeout_expire`, `tutor_timeout_notify` or `tutor_timeout_remind`.
- `tutor_timeout_email` in Sentry: Brevo refused an email. It is not sent again (it could repeat); the student still has the in-app notice.

Calling it twice, or two runs at once, is safe: each notice is claimed in the database before it is sent.

If the interval changes, keep `REBOOK_REMINDER_TOLERANCE_MINUTES` at twice the interval or more, or some reminders will be skipped.
