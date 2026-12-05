const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { version } = require('./package.json');

const routes = new Set([
  'accounts', 'backups', 'backups/create', 'backups/download', 'backups/restore', 'calendars',
  'data', 'demo-clear', 'entry', 'holidays/sync', 'login', 'logout', 'note', 'password',
  'people-batch', 'people-bulk', 'person', 'schedule-report', 'shift', 'smart/exclusions',
  'smart/follow-groups', 'smart/preview', 'smart/publish', 'smart/rest-groups', 'swap'
].map(route => '/api/' + route));
const auditedReads = new Set(['/api/backups', '/api/backups/download']);
const methods = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD']);
const logName = /^audit-\d{4}-\d{2}-\d{2}\.jsonl$/;

function requestAudit(root, env = process.env) {
  const configuredDays = Number(env.AUDIT_RETENTION_DAYS ?? 365);
  const retentionDays = Number.isInteger(configuredDays) && configuredDays > 0 && configuredDays <= 3650
    ? configuredDays
    : 365;
  const directory = path.join(root, 'audit');
  let prunedOn = '';
  let reportedWriteFailure = false;

  function write(entry) {
    const line = JSON.stringify(entry);
    console.log(line);
    try {
      const day = entry.at.slice(0, 10);
      fs.mkdirSync(directory, {mode:0o700, recursive:true});
      fs.appendFileSync(path.join(directory, 'audit-' + day + '.jsonl'), line + '\n', {mode:0o600});
      if (prunedOn !== day) {
        const threshold = 'audit-' + new Date(Date.parse(day) - (retentionDays - 1) * 86400000).toISOString().slice(0, 10) + '.jsonl';
        for (const name of fs.readdirSync(directory)) {
          if (logName.test(name) && name < threshold) fs.unlinkSync(path.join(directory, name));
        }
        prunedOn = day;
      }
      reportedWriteFailure = false;
    } catch (error) {
      if (!reportedWriteFailure) console.error(JSON.stringify({event:'audit_storage_error',at:entry.at,code:error.code ?? 'UNKNOWN'}));
      reportedWriteFailure = true;
    }
  }

  return (req, res, pathname, clientIp) => {
    const context = {};
    if (!pathname.startsWith('/api/')) return context;
    const requestId = randomUUID();
    const start = process.hrtime.bigint();
    const route = routes.has(pathname) ? pathname : '/api/unknown';
    const method = methods.has(req.method) ? req.method : 'OTHER';
    res.setHeader('X-Request-ID', requestId);
    let recorded = false;

    function finish(aborted) {
      if (recorded) return;
      recorded = true;
      const status = aborted ? 499 : res.statusCode;
      if ((method === 'GET' || method === 'HEAD') && !auditedReads.has(route) && status !== 403 && status < 500) return;
      write({
        event:'api', application:'banxu', version, at:new Date().toISOString(),
        requestId, route, method, status,
        outcome:aborted ? 'aborted' : status >= 500 ? 'error' : status >= 400 ? 'rejected' : 'success',
        durationMs:Number((process.hrtime.bigint() - start) / 1000000n),
        clientIp:clientIp ?? null, accountId:context.account?.id ?? null, role:context.account?.role ?? null,
        ...(context.calendarId ? {calendarId:context.calendarId} : {}),
        ...(context.snapshot ? {snapshot:context.snapshot} : {}),
        ...(context.sections ? {sections:context.sections} : {})
      });
    }

    res.once('finish', () => finish(false));
    res.once('close', () => finish(!res.writableFinished));
    return context;
  };
}

module.exports = { requestAudit };
