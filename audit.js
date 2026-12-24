const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { version } = require('./package.json');

const routes = new Set([
  'accounts', 'audit', 'backups', 'backups/create', 'backups/download', 'backups/restore', 'backups/settings', 'calendars', 'calendar-invites', 'calendar-export', 'calendar-import',
  'calendar-clear-recovery', 'my-shifts', 'shift-bindings', 'data', 'demo-clear', 'entry', 'overtime', 'holidays/sync', 'login', 'logout', 'note', 'password', 'preferences',
  'people-batch', 'people-bulk', 'person', 'schedule-report', 'shift', 'smart/exclusions',
  'smart/follow-groups', 'smart/preview', 'smart/publish', 'smart/rest-groups', 'swap'
].map(route => '/api/' + route));
const auditedReads = new Set(['/api/audit', '/api/calendar-export', '/api/backups', '/api/backups/download']);
const methods = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD']);
const logName = /^audit-\d{4}-\d{2}-\d{2}\.jsonl$/;
const auditPageSize = 40;
const auditReadLimit = 128 * 1024;

function readAuditPage(root, {day, before} = {}) {
  if (day && !/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error('审计日志日期无效');
  if (before !== undefined && (!Number.isSafeInteger(before) || before < 0)) throw new Error('审计日志页码无效');
  const directory = path.join(root, 'audit');
  const dates = fs.existsSync(directory)
    ? fs.readdirSync(directory, {withFileTypes:true})
      .filter(file => file.isFile() && logName.test(file.name))
      .map(file => file.name.slice(6,16)).sort().reverse()
    : [];
  const selectedDay = day || dates[0] || new Date().toISOString().slice(0,10);
  const result = {day:selectedDay, dates, events:[], nextCursor:null};
  if (!dates.includes(selectedDay)) return result;

  const file = fs.openSync(path.join(directory, 'audit-' + selectedDay + '.jsonl'), 'r');
  try {
    const size = fs.fstatSync(file).size;
    const end = Math.min(before ?? size, size);
    const start = Math.max(0, end - auditReadLimit);
    const chunk = Buffer.alloc(end - start);
    let upper = fs.readSync(file, chunk, 0, chunk.length, start);
    while (upper > 0 && result.events.length < auditPageSize) {
      const previous = chunk.lastIndexOf(10, upper - 1);
      if (previous === upper - 1) { upper--; continue; }
      if (previous === -1 && start > 0) break;
      try {
        const entry = JSON.parse(chunk.toString('utf8', previous + 1, upper));
        if (entry?.event === 'api' || entry?.event === 'backup_retention') result.events.push(entry);
      } catch { /* Skip an incomplete record. */ }
      upper = previous + 1;
    }
    const cursor = start + upper;
    result.nextCursor = (cursor < end ? cursor : start) || null;
    return result;
  } finally {
    fs.closeSync(file);
  }
}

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

  function observe(req, res, pathname, clientIp) {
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
        ...(context.action ? {action:context.action} : {}),
        ...(context.snapshot ? {snapshot:context.snapshot} : {}),
        ...(context.sections ? {sections:context.sections} : {}),
        ...(context.retentionDays !== undefined ? {retentionDays:context.retentionDays} : {})
      });
    }

    res.once('finish', () => finish(false));
    res.once('close', () => finish(!res.writableFinished));
    return context;
  }
  observe.snapshotExpiry = (removed, retentionDays) => write({
    event:'backup_retention', application:'banxu', version, at:new Date().toISOString(),
    route:'backup_retention', outcome:'success', accountId:null, removed, retentionDays
  });
  return observe;
}

module.exports = { requestAudit, readAuditPage };
