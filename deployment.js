const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const crypto = require('node:crypto');

function config(env = process.env) {
  const production = env.NODE_ENV === 'production';
  const host = env.HOST || '127.0.0.1';
  const port = env.PORT === undefined ? 3000 : Number(env.PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT 必须为 1–65535 的整数');
  if (!net.isIP(host)) throw new Error('HOST 必须是 IP 地址');
  if (!production && !['127.0.0.1', '::1'].includes(host)) throw new Error('非生产环境仅允许监听回环地址');
  return {production, host, port, secureCookie: production, trustProxy: production && env.TRUST_PROXY === '1',
    audit: production || env.AUDIT_LOG === '1'};
}

function generateAdminPassword() {
  const groups = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnopqrstuvwxyz', '23456789', '!@%+=_-'];
  const alphabet = groups.join('');
  let characters;
  do {
    characters = Array.from({length: 16}, () => alphabet[crypto.randomInt(alphabet.length)]);
  } while (!groups.every(group => characters.some(character => group.includes(character))));
  return characters.join('');
}

function initialPassword(env, production) {
  const password = env.ADMIN_PASSWORD || (env.ADMIN_PASSWORD_FILE ? fs.readFileSync(env.ADMIN_PASSWORD_FILE, 'utf8').replace(/\r?\n$/, '') : '');
  if (production && (password.length < 12 || password.length > 200 || password === 'Admin@123')) throw new Error('通过 ADMIN_PASSWORD 或 ADMIN_PASSWORD_FILE 指定的生产环境初始密码须为 12–200 个字符且不能使用本地默认密码');
  return password || 'Admin@123';
}

function clientAddress(req, settings) {
  const forwarded = req.headers['x-real-ip'];
  return settings.trustProxy && typeof forwarded === 'string' && net.isIP(forwarded) ? forwarded : req.socket.remoteAddress;
}

function cookie(flags, token, age) {
  return `sid=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}${flags.secureCookie ? '; Secure' : ''}`;
}

function lockDataDirectory(directory) {
  const lockPath=path.join(directory,'server.lock');
  const recoveryPath=lockPath+'.recovery';
  function inspect(){
    let record;
    try{record=JSON.parse(fs.readFileSync(lockPath,'utf8'));}
    catch(error){if(error.code==='ENOENT')return {missing:true};if(error instanceof SyntaxError||['EPERM','EACCES'].includes(error.code))return {};throw error;}
    if(!Number.isSafeInteger(record?.pid)||record.pid<=0)return {};
    try{process.kill(record.pid,0);return {running:record};}
    catch(error){if(error.code==='ESRCH')return {stale:true};if(['EPERM','EACCES'].includes(error.code))return {};throw error;}
  }
  const acquire=()=>fs.openSync(lockPath,'wx',0o600);
  let fd;
  try { fd=acquire(); }
  catch(error){
    if(error.code!=='EEXIST')throw error;
    const state=inspect();
    if(!state.stale&&!state.missing)return state;
    // Serialize stale-lock removal. Always re-read under the guard: another
    // starter may already have replaced the original lock.
    let recoveryFd;
    try{recoveryFd=fs.openSync(recoveryPath,'wx',0o600);}
    catch(error){if(error.code==='EEXIST')return inspect();throw error;}
    try {
      const current=inspect();
      if(current.stale)fs.unlinkSync(lockPath);
      else if(!current.missing)return current;
      try{fd=acquire();}catch(error){if(error.code==='EEXIST')return inspect();throw error;}
    }finally{fs.closeSync(recoveryFd);fs.unlinkSync(recoveryPath);}
  }
  process.once('exit',()=>{
    try { fs.closeSync(fd); fs.unlinkSync(lockPath); }
    catch(error){ console.error('无法清理数据目录锁：'+error.message); }
  });
  function writeRecord(record){
    const bytes=Buffer.from(JSON.stringify({pid:process.pid,...record}));
    if(fs.writeSync(fd,bytes,0,bytes.length,0)!==bytes.length)throw new Error('无法写入完整的数据目录锁');
    fs.ftruncateSync(fd,bytes.length);
  }
  writeRecord({});
  return {markListening(host,port){writeRecord({host,port});}};
}

function backup(directory, now = new Date()) {
  const base = path.join(directory, 'backups');
  fs.mkdirSync(base, {recursive: true, mode: 0o700});
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  const target = path.join(base, 'banxu-'+stamp);
  fs.mkdirSync(target,{mode:0o700});
  try {for (const name of ['schedule.json', 'holiday-cache.json']) {
    const source = path.join(directory, name);
    if (name === 'holiday-cache.json' && !fs.existsSync(source)) continue;
    const content = fs.readFileSync(source);
    const value = JSON.parse(content.toString('utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('备份文件格式无效：' + name);
    fs.writeFileSync(path.join(target, name), content, {flag: 'wx', mode: 0o600});
  }
  fs.writeFileSync(path.join(target,'.complete'),'',{flag:'wx',mode:0o600});
  } catch(error) {
    for(const name of ['schedule.json','holiday-cache.json','.complete']){const file=path.join(target,name);if(fs.existsSync(file))fs.unlinkSync(file);}
    fs.rmdirSync(target);throw error;
  }
  return target;
}

const backupName=/^(?:banxu-)?\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z-[a-f0-9]{8}\.json$/;
const backupSections = ['accounts', 'team', 'calendars'];
const backupPageSize = 12;
const defaultBackupRetention = 7;

function validBackupRetention(days) {
  return Number.isInteger(days) && days >= 0 && days <= 3650;
}

function readBackupRetention(root) {
  const file = path.join(root, 'backup-settings.json');
  if (!fs.existsSync(file)) return defaultBackupRetention;
  const settings = JSON.parse(fs.readFileSync(file, 'utf8'));
  const days = settings?.retentionDays ?? defaultBackupRetention;
  if (!validBackupRetention(days)) throw new Error('备份保留天数无效');
  return days;
}

function saveBackupRetention(root, days) {
  if (!validBackupRetention(days)) throw new Error('保留天数须为 0–3650 的整数');
  const file = path.join(root, 'backup-settings.json');
  const temporary = file + '.tmp';
  fs.writeFileSync(temporary, JSON.stringify({retentionDays:days}), {mode:0o600});
  fs.renameSync(temporary, file);
}

function expireSnapshots(root, days, now = Date.now()) {
  if (!validBackupRetention(days)) throw new Error('备份保留天数无效');
  const directory = path.join(root, 'snapshots');
  if (!days || !fs.existsSync(directory)) return 0;
  const cutoff = now - days * 86400000;
  let removed = 0;
  for (const entry of fs.readdirSync(directory, {withFileTypes:true})) {
    if (!entry.isFile() || !backupName.test(entry.name)) continue;
    const stamp = entry.name.replace(/^banxu-/, '').slice(0, 24).replace(/T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z$/, 'T$1:$2:$3.$4Z');
    const created = Date.parse(stamp);
    if (!Number.isFinite(created) || new Date(created).toISOString() !== stamp || created > cutoff) continue;
    fs.unlinkSync(path.join(directory, entry.name));
    removed++;
  }
  return removed;
}

function scheduleData(source) {
  const {people,shifts,entries,overtime=[],notes,swaps,smartRoster,smartMonths,smartExclusions=[],smartRestGroups=[],smartFollowGroups=[]} = source;
  return {people,shifts,entries,overtime,notes,swaps,smartRoster,smartMonths,smartExclusions,smartRestGroups,smartFollowGroups};
}

function selectBackupSections(sections) {
  if (!Array.isArray(sections) || !sections.length || new Set(sections).size !== sections.length ||
      sections.some(section => !backupSections.includes(section))) throw new Error('请选择至少一项有效的备份内容');
  return backupSections.filter(section => sections.includes(section));
}

function backupCalendar({id, name} = {}) {
  if (typeof id !== 'string' || !/^(team|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i.test(id) ||
      typeof name !== 'string' || !name.trim() || name.length > 40) throw new Error('备份日历信息无效');
  return {id, name};
}

function backupFileScope(file) {
  if (file?.format !== 'banxu-schedule-backup' || typeof file.encrypted !== 'boolean') throw new Error('不支持的备份格式');
  if (file.version === 1) return {sections:backupSections};
  if (file.version === 2) return {sections:selectBackupSections(file.sections)};
  if (file.version === 3) return {calendar:backupCalendar(file.calendar ?? {})};
  throw new Error('不支持的备份格式');
}

function snapshotCalendarId(file){
  try { return backupFileScope(file).calendar?.id; }
  catch { return undefined; }
}

let signingKey;
function calendarBackupSignature(root,file){
  if (!signingKey || signingKey.root !== root) {
    const keyPath=path.join(root,'backup-signing.key');
    if (!fs.existsSync(keyPath)) fs.writeFileSync(keyPath,crypto.randomBytes(32),{flag:'wx',mode:0o600});
    const key=fs.readFileSync(keyPath);
    if (key.length !== 32) throw new Error('无法读取日历备份签名密钥');
    signingKey={root,key};
  }
  const {signature,...content}=file;
  return crypto.createHmac('sha256',signingKey.key).update(JSON.stringify(content)).digest('hex');
}

function verifyCalendarBackup(root,file){
  if (typeof file.signature !== 'string' || !/^[a-f0-9]{64}$/.test(file.signature)) return false;
  return crypto.timingSafeEqual(Buffer.from(file.signature,'hex'),Buffer.from(calendarBackupSignature(root,file),'hex'));
}

function encodeBackup(data,password='',sections=null,calendar=null) {
  if(typeof password!=='string'||password.length>200)throw new Error('备份密码不能超过200字符');
  if(!calendar&&!sections&&data?.calendarInvites){
    const {calendarInvites,...portable}=data;
    data=portable;
  }
  const envelope={format:'banxu-schedule-backup',version:calendar?3:sections?2:1,createdAt:new Date().toISOString(),encrypted:!!password};
  if (sections) envelope.sections = selectBackupSections(sections);
  if (calendar) envelope.calendar = backupCalendar(calendar);
  if(!password)return {...envelope,data};
  const salt=crypto.randomBytes(16),iv=crypto.randomBytes(12),key=crypto.scryptSync(password,salt,32);
  const cipher=crypto.createCipheriv('aes-256-gcm',key,iv);
  if (envelope.calendar || envelope.sections) cipher.setAAD(Buffer.from(JSON.stringify(envelope.calendar ?? envelope.sections)));
  const content=Buffer.concat([cipher.update(JSON.stringify(data),'utf8'),cipher.final()]);
  return {...envelope,salt:salt.toString('hex'),iv:iv.toString('hex'),tag:cipher.getAuthTag().toString('hex'),content:content.toString('base64')};
}
function decodeBackup(file,password='') {
  const {sections,calendar} = backupFileScope(file);
  if(!file.encrypted)return file.data;
  if(!password||typeof password!=='string'||password.length>200)throw new Error('请输入备份密码');
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm',crypto.scryptSync(password,Buffer.from(file.salt,'hex'),32),Buffer.from(file.iv,'hex'));
    if (file.version !== 1) decipher.setAAD(Buffer.from(JSON.stringify(calendar ?? sections)));
    decipher.setAuthTag(Buffer.from(file.tag,'hex'));
    return JSON.parse(Buffer.concat([decipher.update(Buffer.from(file.content,'base64')),decipher.final()]).toString('utf8'));
  } catch { throw new Error('备份密码错误或文件已损坏'); }
}
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const str=v=>typeof v==='string'&&v.length>0;
const records=(v,check)=>Array.isArray(v)&&v.every(x=>object(x)&&check(x));
const unique=v=>new Set(v.map(x=>x.id)).size===v.length;
const fail=()=>{throw new Error('备份数据结构不完整或无效');};
const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const time=v=>typeof v==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const textOrMissing=v=>v===undefined||typeof v==='string';
const distinct=v=>new Set(v).size===v.length;
function validateSchedule(v){
  if(!object(v)||!records(v.people,p=>str(p.id)&&str(p.name)&&typeof p.department==='string')||!records(v.shifts,s=>str(s.id)&&str(s.name)&&typeof s.start==='string'&&typeof s.end==='string')||!records(v.entries,e=>str(e.id)&&str(e.date)&&str(e.personId)&&str(e.shiftId))||!records(v.swaps,s=>str(s.id))||!Array.isArray(v.smartRoster)||!v.smartRoster.every(str)||!object(v.notes)||!object(v.smartMonths)||!Object.values(v.smartMonths).every(object)||!unique(v.people)||!unique(v.shifts)||!unique(v.entries))fail();
  const people=new Set(v.people.map(p=>p.id)),shifts=new Set(v.shifts.map(s=>s.id));
  if(v.overtime!==undefined&&(!records(v.overtime,e=>str(e.id)&&people.has(e.personId)&&date(e.date)&&
    time(e.start)&&time(e.end)&&e.start!==e.end&&textOrMissing(e.note))||
    !unique(v.overtime)||require('./overtime').overlaps(v.overtime)))fail();
  const members=(ids,min)=>Array.isArray(ids)&&ids.length>=min&&distinct(ids)&&ids.every(id=>people.has(id));
  const validEntry=e=>date(e.date)&&people.has(e.personId)&&shifts.has(e.shiftId)&&textOrMissing(e.note);
  if(!v.shifts.every(s=>(s.start===''&&s.end==='')||(time(s.start)&&time(s.end)&&s.start!==s.end))||!v.entries.every(validEntry)||!distinct(v.entries.map(e=>JSON.stringify([e.date,e.personId])))||!members(v.smartRoster,0)||!Object.entries(v.notes).every(([day,note])=>date(day)&&typeof note==='string'))fail();
  for(const k of ['smartExclusions','smartRestGroups','smartFollowGroups']){if(v[k]===undefined)v[k]=[];if(!records(v[k],r=>str(r.id))||!unique(v[k]))fail();}
  if(!v.smartExclusions.every(r=>date(r.date)&&people.has(r.personId)&&Array.isArray(r.roles)&&r.roles.length>=1&&r.roles.length<=2&&distinct(r.roles)&&r.roles.every(role=>['white','night','rest'].includes(role)))||!v.smartRestGroups.every(g=>members(g.personIds,2))||!v.smartFollowGroups.every(g=>people.has(g.leaderId)&&members(g.followerIds,1)&&!g.followerIds.includes(g.leaderId)))fail();
  for(const [month,meta] of Object.entries(v.smartMonths)){
    if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||!members(meta.roster,1))fail();
    if(meta.weekends!==undefined&&!records(meta.weekends,w=>date(w.saturday)&&people.has(w.personId)))fail();
    if(meta.roleShiftIds!==undefined&&(!object(meta.roleShiftIds)||!Object.values(meta.roleShiftIds).every(str)))fail();
  }
  for(const swap of v.swaps){
    // Historical snapshots can retain shifts that have since been removed.
    for(const side of ['before','after'])if(!records(swap[side],e=>date(e.date)&&str(e.personId)&&str(e.shiftId)))fail();
  }
  return v;
}

// Portable calendar files are user input. Only schedule fields may cross accounts.
function importSchedule(input){
  if(!object(input))fail();
  const data=scheduleData(input);
  if(Object.keys(input).some(key=>!Object.hasOwn(data,key)))fail();
  validateSchedule(data);
  // followReport.members holds scheduling statistics. Account membership is excluded by scheduleData above.
  const forbidden=new Set(['__proto__','constructor','prototype','account','accountId','accounts','ownerId',
    'username','operator','calendarInvites','shiftBindings','password','salt']);
  function inspect(value,depth=0){
    if(value===null||typeof value!=='object')return;
    if(depth>16)fail();
    for(const [key,item] of Object.entries(value)){
      if(forbidden.has(key))fail();
      if((key==='id'||key.endsWith('Id'))&&typeof item==='string'&&/[<>"'\x00-\x1f]/.test(item))fail();
      inspect(item,depth+1);
    }
  }
  inspect(data);
  if(!unique(data.swaps)||data.shifts.some(s=>s.color!==undefined&&!['blue','green','purple','orange','gray'].includes(s.color)))fail();
  if(data.swaps.some(r=>!textOrMissing(r.reason)||!textOrMissing(r.createdAt)))fail();
  for(const [month,meta] of Object.entries(data.smartMonths)){
    if(meta.month!==undefined&&meta.month!==month)fail();
    for(const key of ['exclusions','restGroups','followGroups','whiteGroup','nightGroup']){
      if(meta[key]!==undefined&&!Array.isArray(meta[key]))fail();
    }
  }
  return data;
}
function validateRestore(data){
  validateSchedule(data);
  if(!records(data.accounts,a=>str(a.id)&&str(a.username)&&str(a.name)&&str(a.salt)&&typeof a.password==='string'&&/^[a-f0-9]{128}$/.test(a.password)&&['admin','viewer'].includes(a.role)&&typeof a.active==='boolean')||!unique(data.accounts)||new Set(data.accounts.map(a=>a.username.trim().toLowerCase())).size!==data.accounts.length||!data.accounts.some(a=>a.active&&a.owner===true&&a.role==='admin')||!records(data.calendars,c=>str(c.id)&&str(c.name)&&(c.kind===undefined||['team','private'].includes(c.kind))&&data.accounts.some(a=>a.id===c.ownerId)&&object(c.data))||!unique(data.calendars))fail();
  const accountIds=new Set(data.accounts.map(a=>a.id));
  if(data.calendars.some(c=>c.id==='team'))fail();
  const team=data.teamCalendar;
  if(team!==undefined&&team!==null){
    if(!object(team)||team.id!=='team'||team.kind!=='team'||!str(team.name)||team.name.length>40||
       !data.accounts.some(a=>a.id===team.ownerId&&a.owner&&a.active&&a.role==='admin')||
       !records(team.members,m=>m.accountId!==team.ownerId&&accountIds.has(m.accountId)&&['view','edit'].includes(m.role))||
       !distinct(team.members.map(m=>m.accountId)))fail();
  }
  for(const c of data.calendars){c.kind??='private';validateSchedule(c.data);if(c.members!==undefined&&(!records(c.members,m=>accountIds.has(m.accountId)&&['view','edit'].includes(m.role))||!distinct(c.members.map(m=>m.accountId))))fail();}
  return data;
}
function restoreBackup(file, password, current, targetCalendarId) {
  const data = decodeBackup(file, password);
  if (file.version === 1) {
    const restored=validateRestore(data);
    // Cleanup recovery points are local operational state, not portable backups.
    const {calendarClearRecovery: _recovery, ...schedule} = restored;
    return schedule;
  }
  const {sections,calendar} = backupFileScope(file);
  if (calendar) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('日历备份内容无效');
    const schedule = scheduleData(data);
    const target = targetCalendarId ?? calendar.id;
    if (target === 'team') return validateRestore(structuredClone({...current,...schedule}));
    if (!current.calendars.some(item => item.id === target)) throw new Error('目标日历已不存在，无法恢复此备份');
    const calendars = current.calendars.map(item => item.id === target ? {...item,data:schedule} : item);
    return validateRestore(structuredClone({...current,calendars}));
  }
  if (!data || typeof data !== 'object' || Array.isArray(data) || Object.keys(data).length !== sections.length ||
      sections.some(section => !Object.hasOwn(data, section))) throw new Error('备份内容与所选范围不符');

  const next = {...current};
  if (sections.includes('accounts')) next.accounts = data.accounts;
  if (sections.includes('team')) {
    if (!data.team || typeof data.team !== 'object' || Array.isArray(data.team)) throw new Error('团队日历备份内容无效');
    Object.assign(next, scheduleData(data.team));
    // Old module backups had no ACL. Never infer sharing with unrelated accounts.
    if(Object.hasOwn(data.team,'teamCalendar'))next.teamCalendar=data.team.teamCalendar;
    else if(!next.teamCalendar)next.teamCalendar={id:'team',kind:'team',name:'团队共享日历',ownerId:next.accounts.find(a=>a.owner&&a.active&&a.role==='admin')?.id,members:[]};
  }
  if (sections.includes('calendars')) next.calendars = data.calendars;
  if (Array.isArray(next.accounts) && Array.isArray(next.calendars)) {
    const accountIds = new Set(next.accounts.map(account => account?.id));
    if (next.calendars.some(calendar => !accountIds.has(calendar?.ownerId) ||
        (Array.isArray(calendar?.members) && calendar.members.some(member => !accountIds.has(member?.accountId))))) {
      throw new Error('日历引用的账号在恢复后的系统中不存在。请使用账号匹配的备份，或同时备份并恢复账号与附加日历。');
    }
  }
  return validateRestore(structuredClone(next));
}

function createSnapshot(root,data,password='',sections=backupSections,calendar=null){
  const dir=path.join(root,'snapshots');fs.mkdirSync(dir,{recursive:true,mode:0o700});
  const selected = calendar ? null : selectBackupSections(sections);
  const partial = selected && selected.length < backupSections.length;
  const content = calendar ? scheduleData(calendar.data) :
    partial ? Object.fromEntries(selected.map(section => [section, section === 'team' ? {...scheduleData(data),teamCalendar:data.teamCalendar} : data[section]])) : data;
  const file=encodeBackup(content,password,partial?selected:null,calendar);
  const name='banxu-'+file.createdAt.replace(/[:.]/g,'-')+'-'+crypto.randomBytes(4).toString('hex')+'.json';
  fs.writeFileSync(path.join(dir,name),JSON.stringify(file),{flag:'wx',mode:0o600});return name;
}
function snapshotPath(root,name){if(typeof name!=='string'||!backupName.test(name))throw new Error('无效备份文件名');return path.join(root,'snapshots',name);}
function listSnapshots(root, requestedPage, calendarIds=null) {
  const dir = path.join(root,'snapshots');
  const timestamp = name => name.replace(/^banxu-/,'');
  const names = fs.existsSync(dir) ? fs.readdirSync(dir).filter(name => backupName.test(name))
    .sort((a,b) => timestamp(b).localeCompare(timestamp(a))) : [];
  const describe=name=>{
    try {
      const filePath = snapshotPath(root,name);
      const file = JSON.parse(fs.readFileSync(filePath,'utf8'));
      return {name,createdAt:file.createdAt,encrypted:file.encrypted,size:fs.statSync(filePath).size,...backupFileScope(file)};
    } catch { return {name, damaged:true}; }
  };
  const visible=calendarIds ? names.map(describe).filter(file=>calendarIds.has(file.calendar?.id)) : names;
  const page = Math.max(1, Math.min(requestedPage || 1, Math.ceil(visible.length / backupPageSize)));
  const start = (page - 1) * backupPageSize;
  const pageItems=visible.slice(start,start+backupPageSize);
  return {files:calendarIds?pageItems:pageItems.map(describe),page,pageSize:backupPageSize,total:visible.length};
}
module.exports = {config, generateAdminPassword, initialPassword, clientAddress, cookie,lockDataDirectory,backup,encodeBackup,decodeBackup,validateRestore,importSchedule,restoreBackup,selectBackupSections,scheduleData,createSnapshot,snapshotPath,snapshotCalendarId,calendarBackupSignature,verifyCalendarBackup,listSnapshots,validBackupRetention,readBackupRetention,saveBackupRetention,expireSnapshots};
