const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {buildSmartPlan,rotationRoleForShift}=require('./smart-schedule');
const {buildScheduleReport}=require('./schedule-report');
const {HolidayStore,validYear}=require('./china-holidays');
const deployment=require('./deployment');
const {requestAudit,readAuditPage}=require('./audit');
const {version}=require('./package.json');
const {scheduleData}=deployment;
const recovery=require('./calendar-clear-recovery');
const myShifts=require('./my-shifts');
const {createStaticServer}=require('./static-assets');
const settings=deployment.config();
const sendStatic=createStaticServer(path.join(__dirname,'public'),version,settings.production);
if(settings.production)process.umask(0o077);
const root = process.env.SCHEDULE_DATA_DIR || path.join(__dirname, 'data');
const dbPath = path.join(root, 'schedule.json');
const auditRequests = settings.audit ? requestAudit(root) : null;
fs.mkdirSync(root, { recursive: true });
function openLocalBrowser(address){
  if(process.argv.includes('--open')&&process.platform==='win32')require('node:child_process').execFile('rundll32.exe',['url.dll,FileProtocolHandler',address],{windowsHide:true},()=>{});
}
const directoryLock=deployment.lockDataDirectory(root);
if(!directoryLock.markListening){
  const {running}=directoryLock;
  if(running&&['127.0.0.1','::1'].includes(running.host)&&Number.isInteger(running.port)&&running.port>=1&&running.port<=65535){
    const address=`http://${running.host==='::1'?'[::1]':running.host}:${running.port}`;
    console.log('此数据目录已有排班服务：'+address);
    openLocalBrowser(address);
    return;
  }
  console.error('数据目录已锁定。若服务已异常退出，请确认无排班服务使用此目录后再删除 server.lock。');
  process.exitCode=1;
  return;
}
for(const signal of ['SIGINT','SIGTERM',...(process.platform==='win32'?['SIGHUP']:[])])process.once(signal,()=>process.exit(0));
const holidays=new HolidayStore(root);
const hash = (password, salt) => crypto.scryptSync(password, salt, 64).toString('hex');
const id = () => crypto.randomUUID();
const databaseExists = fs.existsSync(dbPath);
const generatedAdminPassword = settings.production && !databaseExists &&
  !process.env.ADMIN_PASSWORD && !process.env.ADMIN_PASSWORD_FILE
  ? deployment.generateAdminPassword()
  : null;
function blankSchedule(){
  return {people:[],shifts:[],entries:[],overtime:[],notes:{},swaps:[],smartRoster:[],smartMonths:{},smartExclusions:[],smartRestGroups:[],smartFollowGroups:[]};
}
function initial() {
  const salt = crypto.randomBytes(16).toString('hex');
  const password = generatedAdminPassword ?? deployment.initialPassword(process.env,settings.production);
  const account = {username:'admin',salt,password:hash(password,salt)};
  return {account,teamCalendar:null,...blankSchedule()};
}
let db = databaseExists ? JSON.parse(fs.readFileSync(dbPath,'utf8')) : initial();
db.swaps ??= [];
db.smartRoster ??= [];
db.smartMonths ??= {};
db.smartExclusions ??= [];
db.smartRestGroups ??= [];
db.calendars ??= [];
function save(value=db){const tmp=dbPath+'.tmp';fs.writeFileSync(tmp,JSON.stringify(value,null,2));fs.renameSync(tmp,dbPath);}
// Upgrade the original single administrator without changing their password
// or touching any staff/schedule data.
const legacyAccount=!Array.isArray(db.accounts);
if(legacyAccount){
  const legacy=db.account;db.accounts=[{id:id(),username:legacy.username,name:'系统管理员',salt:legacy.salt,password:legacy.password,role:'admin',active:true,owner:true,createdAt:new Date().toISOString(),lastLoginAt:null}];delete db.account;
}
const TEAM_CALENDAR='team';
if(db.teamCalendar===undefined){
  migrateTeam(db);
  save();
}else if(legacyAccount||!databaseExists)save();
if (generatedAdminPassword) console.log(`首次初始化成功，管理员 admin 的初始密码：${generatedAdminPassword}`);
let backupRetentionDays = 0;
try { backupRetentionDays = deployment.readBackupRetention(root); }
catch { console.warn('无法读取备份保留设置，已暂停清理历史备份。'); }

function clearExpiredBackups(){
  try {
    const removed = deployment.expireSnapshots(root,backupRetentionDays);
    if(removed) auditRequests?.snapshotExpiry(removed,backupRetentionDays);
  } catch { console.warn('清理过期备份失败。'); }
}
const sessions = new Map();
const attempts = new Map();
setInterval(()=>{const now=Date.now();for(const [key,a] of attempts)if(now-a.time>600000)attempts.delete(key);for(const [key,s] of sessions)if(s.expires<=now)sessions.delete(key);},60000).unref();
const validDate=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&!Number.isNaN(Date.parse(s))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
const colors = ['blue','green','purple','orange','gray'];
const calendarViews = ['month','week','matrix'];
const validRosterLimit=(value,max)=>Number.isInteger(value)&&value>=1&&value<=max;
const clean=(s,n=100)=>typeof s==='string'?s.trim().slice(0,n):'';
function json(res,status,value,headers={}){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...headers});res.end(JSON.stringify(value));}
function read(req,limit=2e6){return new Promise((resolve,reject)=>{let body='',size=0;req.setEncoding('utf8');req.on('data',x=>{size+=Buffer.byteLength(x);if(size>limit){reject(new Error('数据过大'));return;}body+=x;});req.on('end',()=>{try{resolve(JSON.parse(body||'{}'));}catch{reject(new Error('数据格式不正确'));}});req.on('error',reject);});}
function token(req){return /(?:^|;\s*)sid=([a-f0-9]+)/.exec(req.headers.cookie||'')?.[1];}
const usernameKey=s=>typeof s==='string'?s.trim().toLowerCase():'';
const validPassword=p=>typeof p==='string'&&p.length>=8&&p.length<=200;
function passwordMatches(account,password){return typeof password==='string'&&password.length<=200&&crypto.timingSafeEqual(Buffer.from(hash(password,account.salt),'hex'),Buffer.from(account.password,'hex'));}
function accountInfo(a){return {id:a.id,username:a.username,name:a.name,role:a.role,active:a.active,owner:!!a.owner,createdAt:a.createdAt,lastLoginAt:a.lastLoginAt||null};}
function currentAccount(t){const session=sessions.get(t);if(!session||session.expires<Date.now()){sessions.delete(t);return null;}const account=db.accounts.find(a=>a.id===session.accountId&&a.active);if(!account)sessions.delete(t);return account||null;}
function revokeSessions(accountId,except){for(const [k,session] of sessions)if(session.accountId===accountId&&k!==except)sessions.delete(k);}
// Keep the original storage slot and ID for legacy backups and bindings. A null
// descriptor is permanent, including after deleting the migrated calendar.
function migrateTeam(source){
  if(source.teamCalendar!==undefined)return;
  const used=Object.values(scheduleData(source)).some(value=>Object.keys(value||{}).length)
    ||source.calendarClearRecovery?.some(point=>point.calendarId===TEAM_CALENDAR);
  if(!used){source.teamCalendar=null;return;}
  const owner=source.accounts.find(a=>a.owner&&a.active&&a.role==='admin');
  if(!owner)throw Error('原团队日历缺少系统所有者');
  source.teamCalendar={id:TEAM_CALENDAR,name:'团队共享日历',kind:'team',ownerId:owner.id,
    members:source.accounts.filter(a=>a.id!==owner.id).map(a=>({accountId:a.id,role:a.role==='admin'?'edit':'view'}))};
}
function storedCalendars(source=db){
  return source.teamCalendar?[{...source.teamCalendar,data:scheduleData(source)},...source.calendars]:source.calendars;
}
function personRemovalReason(work,personId){if(work.entries.some(e=>e.personId===personId))return '仍有排班记录';if(work.overtime.some(e=>e.personId===personId))return '仍有加班记录';if(work.smartRoster.includes(personId))return '属于固定智能排班名单';if(work.smartExclusions.some(r=>r.personId===personId))return '仍有班次排除规则';if(work.smartRestGroups.some(g=>g.personIds.includes(personId)))return '仍有不可同时轮休规则';if(work.smartFollowGroups.some(g=>g.leaderId===personId||g.followerIds.includes(personId)))return '仍有跟班规则';if(Object.values(work.smartMonths).some(m=>m.roster?.includes(personId)))return '仍有已发布智能排班记录';if((work.swaps||[]).some(s=>[...(s.before||[]),...(s.after||[])].some(e=>e.personId===personId)))return '仍有换班历史';return '';}
function personDeletionImpact(work,personId){
  return {
    entries:work.entries.filter(entry=>entry.personId===personId),
    overtime:work.overtime.filter(entry=>entry.personId===personId),
    roster:work.smartRoster.filter(id=>id===personId),
    exclusions:work.smartExclusions.filter(rule=>rule.personId===personId),
    restGroups:work.smartRestGroups.filter(group=>group.personIds.includes(personId)),
    followGroups:work.smartFollowGroups.filter(group=>group.leaderId===personId||group.followerIds.includes(personId)),
    smartMonths:Object.entries(work.smartMonths).filter(([,plan])=>
      plan.roster?.includes(personId)||plan.startAnchor?.personId===personId||plan.weekends?.some(day=>day.personId===personId)),
    swaps:work.swaps.filter(swap=>[...(swap.before||[]),...(swap.after||[])].some(entry=>entry.personId===personId))
  };
}

function removePersonSchedule(work,personId,impact){
  const keepOthers=items=>items.filter(id=>id!==personId);
  const removeRecords=(records,affected)=>{
    const removed=new Set(affected.map(item=>item.id));
    return records.filter(item=>!removed.has(item.id));
  };
  work.entries=removeRecords(work.entries,impact.entries);
  work.overtime=removeRecords(work.overtime,impact.overtime);
  work.smartRoster=keepOthers(work.smartRoster);
  work.smartExclusions=removeRecords(work.smartExclusions,impact.exclusions);
  work.smartRestGroups=work.smartRestGroups.map(group=>({...group,personIds:keepOthers(group.personIds)})).filter(group=>group.personIds.length>=2);
  work.smartFollowGroups=work.smartFollowGroups.filter(group=>group.leaderId!==personId)
    .map(group=>({...group,followerIds:keepOthers(group.followerIds)})).filter(group=>group.followerIds.length);
  for(const [month] of impact.smartMonths)delete work.smartMonths[month];
  work.swaps=removeRecords(work.swaps,impact.swaps);
}
function validPersonFields(p){return p&&typeof p.name==='string'&&p.name.trim().length>0&&p.name.trim().length<=30&&typeof p.department==='string'&&p.department.trim().length<=30;}
function scopeFor(account,calendarId){
  const calendar=calendarId===TEAM_CALENDAR?db.teamCalendar:db.calendars.find(c=>c.id===calendarId);
  if(!calendar)return null;
  const owner=calendar.ownerId===account.id,shared=calendar.kind==='team',member=shared&&calendar.members?.find(m=>m.accountId===account.id);
  if(!owner&&!member)return null;
  return {id:calendar.id,name:calendar.name,kind:shared?'team':'private',canEdit:owner||member?.role==='edit',canManage:owner,createdAt:calendar.createdAt,...(owner?{memberCount:calendar.members?.length||0}:{}),...(owner&&account.role==='admin'?{members:calendar.members||[]}:{}),data:scheduleData(calendarId===TEAM_CALENDAR?db:calendar.data)};
}
function calendarInfo(scope){const {id,name,kind,canEdit,canManage,createdAt,members,memberCount}=scope;return {id,name,kind,canEdit,canManage:!!canManage,createdAt,...(memberCount!==undefined?{memberCount}:{}),...(members?{members}:{})};}
function availableCalendars(account){return storedCalendars().map(c=>scopeFor(account,c.id)).filter(Boolean).map(calendarInfo);}
function validCalendarMembers(members,ownerId){return Array.isArray(members)&&new Set(members.map(m=>m?.accountId)).size===members.length&&members.every(m=>m&&m.accountId!==ownerId&&['view','edit'].includes(m.role)&&db.accounts.some(a=>a.id===m.accountId&&a.active));}
function personalShiftScopes(account){
  if(!account.shiftBindings||typeof account.shiftBindings!=='object')return [];
  return Object.keys(account.shiftBindings).flatMap(calendarId=>{
    const scope=scopeFor(account,calendarId);
    const person=scope?.data.people.find(p=>p.id===myShifts.personIdFor(account,calendarId));
    return person?[{...scope,person}]:[];
  });
}
function canManageShiftBindings(account,scope){return !!scope?.canManage;}
function bindableAccounts(scope,actor){
  if(actor&&actor.role!=='admin')return [actor];
  const calendar=storedCalendars().find(c=>c.id===scope.id);
  const ids=calendar&&new Set([calendar.ownerId,...(calendar.kind==='team'?(calendar.members||[]).map(m=>m.accountId):[])]);
  // Include disabled accounts so existing bindings can still be removed.
  return db.accounts.filter(account=>!ids||ids.has(account.id));
}
function removeCalendarAccess(account,calendarId,source){
  const updated=myShifts.withoutBinding(account,calendarId);
  if(account.defaultCalendarId!==calendarId)return updated;
  return {...updated,defaultCalendarId:firstCalendarId(account,source)};
}
function pruneMissingShiftBindings(db,calendarId,people){
  const ids=new Set(people.map(p=>p.id));
  return db.accounts.map(account=>{
    const binding=myShifts.personIdFor(account,calendarId);
    return binding&&!ids.has(binding)?myShifts.withoutBinding(account,calendarId):account;
  });
}
function pruneRestoredShiftBindings(restored){
  const calendars=new Map(storedCalendars(restored).map(c=>[c.id,{
    people:new Set(c.data.people.map(p=>p.id)),
    accounts:new Set([c.ownerId,...(c.kind==='team'?(c.members||[]).map(m=>m.accountId):[])])
  }]));
  const occupied=new Map();
  return restored.accounts.map(account=>{
    const defaultId=account.defaultCalendarId;
    if(defaultId&&!calendars.get(defaultId)?.accounts.has(account.id))account={...account,defaultCalendarId:firstCalendarId(account,restored)};
    if(!account.shiftBindings)return account;
    const shiftBindings={};
    for(const calendarId of Object.keys(account.shiftBindings)){
      const personId=myShifts.personIdFor(account,calendarId),scope=calendars.get(calendarId);
      const matches=scope?.accounts.has(account.id)&&scope.people.has(personId);
      if(!matches)continue;
      const assigned=occupied.get(calendarId)||new Set();
      if(assigned.has(personId))continue;
      assigned.add(personId);occupied.set(calendarId,assigned);
      shiftBindings[calendarId]=personId;
    }
    return {...account,shiftBindings};
  });
}
function firstCalendarId(account,source=db){
  return storedCalendars(source).find(c=>c.ownerId===account.id||c.kind==='team'&&c.members?.some(m=>m.accountId===account.id))?.id??null;
}
function updateCalendar(calendarId,changes){
  if(calendarId===TEAM_CALENDAR)return {...db,teamCalendar:{...db.teamCalendar,...changes}};
  return {...db,calendars:db.calendars.map(c=>c.id===calendarId?{...c,...changes}:c)};
}
function inviteDigest(token){
  return crypto.createHash('sha256').update(token).digest('hex');
}
function calendarInvitations(account,b,res,audit){
  const now=Date.now();
  const pending=(db.calendarInvites||[]).filter(item=>item.expiresAt>now);
  const fail=(status,error)=>json(res,status,{error});
  const commit=next=>{save(next);db=next;};
  if(!['preview','accept','list','create','revoke','remove'].includes(b?.action))return fail(400,'无效的邀请操作');
  audit.action=b.action;
  if(b.action==='preview'||b.action==='accept'){
    const digest=typeof b.token==='string'&&/^[a-f0-9]{64}$/.test(b.token)?inviteDigest(b.token):null;
    const invite=pending.find(item=>item.digest===digest);
    const calendar=invite&&storedCalendars().find(c=>c.id===invite.calendarId&&c.ownerId===invite.ownerId);
    if(!calendar||!db.accounts.some(a=>a.id===calendar.ownerId&&a.active))return fail(404,'邀请链接无效、已过期或已被使用');
    audit.calendarId=calendar.id;
    if(calendar.ownerId===account.id)return fail(409,'这是你创建的日历，请将邀请链接发给其他人');
    if(calendar.members?.some(m=>m.accountId===account.id))return fail(409,'你已经加入了这本日历');
    if(b.action==='preview')return json(res,200,{name:calendar.name,role:invite.role,expiresAt:invite.expiresAt});
    if(b.confirm!==true||b.accountId!==account.id)return fail(409,'请使用当前登录账号确认加入');
    const member={accountId:account.id,role:invite.role,invitationId:invite.id,label:invite.label};
    const next=updateCalendar(calendar.id,{kind:'team',members:[...(calendar.members||[]),member]});
    next.calendarInvites=pending.filter(item=>item.id!==invite.id);
    commit(next);
    return json(res,200,publicData(account,calendar.id));
  }
  const calendar=storedCalendars().find(c=>c.id===b.calendarId&&c.ownerId===account.id);
  if(!calendar)return fail(404,'日历不存在或你不是所有者');
  audit.calendarId=calendar.id;
  const mine=pending.filter(item=>item.calendarId===calendar.id&&item.ownerId===account.id);
  if(b.action==='list'){
    // An invitation receipt identifies the grant, never the accepting account.
    const grants=(calendar.members||[]).filter(m=>m.invitationId).map(m=>({id:m.invitationId,role:m.role,label:m.label}));
    return json(res,200,{pending:mine.map(({id,role,label,expiresAt})=>({id,role,label,expiresAt})),grants});
  }
  if(b.action==='create'){
    if(!['view','edit'].includes(b.role))return fail(400,'请选择有效的共享权限');
    if(mine.length>=50)return fail(409,'待使用的链接已达 50 条，请先撤销不需要的链接');
    const token=crypto.randomBytes(32).toString('hex');
    const item={id:id(),calendarId:calendar.id,ownerId:account.id,role:b.role,label:clean(b.label,30),
      expiresAt:now+86400000,digest:inviteDigest(token)};
    commit({...db,calendarInvites:[...pending,item]});
    return json(res,200,{token,id:item.id,expiresAt:item.expiresAt});
  }
  if(b.action==='revoke'){
    if(!mine.some(item=>item.id===b.id))return fail(404,'该邀请已失效或已被使用');
    commit({...db,calendarInvites:pending.filter(item=>item.id!==b.id)});
  }else{
    const member=calendar.members?.find(m=>m.invitationId&&m.invitationId===b.id);
    if(!member||b.confirm!==true)return fail(409,'请重新核对并确认解除共享');
    const next=updateCalendar(calendar.id,{members:calendar.members.filter(m=>m!==member)});
    next.accounts=db.accounts.map(a=>a.id===member.accountId?removeCalendarAccess(a,calendar.id,next):a);
    commit(next);
  }
  return json(res,200,{ok:true});
}
function loginCalendar(account){
  const calendarId=account.defaultCalendarId;
  return typeof calendarId==='string'&&scopeFor(account,calendarId)?calendarId:firstCalendarId(account);
}
// Keep historical dates, time and fallback labels intact; resolve live display names by ID.
function displaySwaps({swaps,people,shifts}){
  if(!swaps.length)return swaps;
  const names=new Map(people.map(p=>[p.id,p.name])),labels=new Map(shifts.map(s=>[s.id,s.name]));
  const label=entry=>({...entry,personName:names.get(entry.personId)??entry.personName,shiftName:labels.get(entry.shiftId)??entry.shiftName});
  return swaps.map(record=>({...record,before:record.before.map(label),after:record.after.map(label)}));
}
function visibleSchedule(scope){
  return !scope?blankSchedule():scope.canEdit?scope.data:{...scope.data,smartExclusions:[],smartRestGroups:[],smartFollowGroups:[],smartMonths:Object.fromEntries(Object.entries(scope.data.smartMonths).map(([month,{exclusions,restGroups,followGroups,followReport,...meta}])=>[month,meta]))};
}
function publicData(account,calendarId){account=db.accounts.find(a=>a.id===account.id)||account;const scope=scopeFor(account,calendarId||loginCalendar(account));if(calendarId&&!scope)throw new Error('日历不存在或无访问权限');const schedule=visibleSchedule(scope);const defaultCalendarView=calendarViews.includes(account.defaultCalendarView)?account.defaultCalendarView:'month';const calendars=availableCalendars(account),defaultCalendarId=calendars.some(item=>item.id===account.defaultCalendarId)?account.defaultCalendarId:null;return {...schedule,swaps:displaySwaps(schedule),...holidays.publicData(),calendar:scope?calendarInfo(scope):null,calendars,username:account.username,account:{...accountInfo(account),defaultCalendarView,defaultCalendarId,mobileRosterLimit:validRosterLimit(account.mobileRosterLimit,5)?account.mobileRosterLimit:3,desktopRosterLimit:validRosterLimit(account.desktopRosterLimit,30)?account.desktopRosterLimit:null,hasMyShifts:personalShiftScopes(account).length>0},...(account.role==='admin'?{accounts:db.accounts.map(accountInfo)}:{})};}
function saveScope(scope,work,points){const next=scope.id===TEAM_CALENDAR?{...db,...scheduleData(work)}:{...db,calendars:db.calendars.map(c=>c.id===scope.id?{...c,data:scheduleData(work)}:c)};if(points!==undefined)next.calendarClearRecovery=points;next.accounts=pruneMissingShiftBindings(next,scope.id,work.people);save(next);db=next;}
function emptyCalendar(account,includeSelf){return {people:includeSelf?[{id:id(),name:account.name,department:''}]:[],shifts:[{id:id(),name:'白班',start:'08:00',end:'20:00',color:'blue'},{id:id(),name:'夜班',start:'20:00',end:'08:00',color:'purple'},{id:id(),name:'休息',start:'',end:'',color:'gray'}],entries:[],notes:{},swaps:[],smartRoster:[],smartMonths:{},smartExclusions:[],smartRestGroups:[],smartFollowGroups:[]};}
function snapshot(entry,work){const person=work.people.find(p=>p.id===entry.personId),shift=work.shifts.find(s=>s.id===entry.shiftId);return {id:entry.id,date:entry.date,personId:entry.personId,personName:person?.name||'未知人员',shiftId:entry.shiftId,shiftName:shift?.name||'未知班次',start:shift?.start||'',end:shift?.end||'',note:entry.note||''};}
function interval(entry,work){const shift=work.shifts.find(s=>s.id===entry.shiftId);if(!shift?.start||!shift.end)return null;const start=Date.parse(entry.date+'T'+shift.start+':00Z'),end=Date.parse(entry.date+'T'+shift.end+':00Z');return [start,end<=start?end+86400000:end];}
function conflicts(entry,others,work){return others.some(e=>{if(e.personId!==entry.personId||e.id===entry.id)return false;if(e.date===entry.date)return true;const a=interval(entry,work),b=interval(e,work);return a&&b&&a[0]<b[1]&&b[0]<a[1];});}
const server=http.createServer(async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Frame-Options','DENY');res.setHeader('Referrer-Policy','same-origin');
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'");
  const url=new URL(req.url,'http://localhost'), p=url.pathname;
  const ip = deployment.clientAddress(req,settings);
  const audit = auditRequests?.(req,res,p,ip) ?? {};
  try{
    if(p==='/healthz'&&req.method==='GET')return json(res,200,{ok:true,version});
    if(!p.startsWith('/api/'))return sendStatic(req,res,p);
    if(req.method!=='GET'&&req.headers.origin&&req.headers.origin!==`http://${req.headers.host}`&&req.headers.origin!==`https://${req.headers.host}`)return json(res,403,{error:'请求来源不受信任'});
    if(p==='/api/login'&&req.method==='POST'){
      const b=await read(req), a=attempts.get(ip)||{count:0,time:Date.now()};if(Date.now()-a.time>600000){a.count=0;a.time=Date.now();}if(a.count>=10)return json(res,429,{error:'尝试次数过多，请十分钟后再试'});
      const account=db.accounts.find(u=>usernameKey(u.username)===usernameKey(b.username));
      audit.account=account;
      if(!account||!account.active||!passwordMatches(account,b.password)){a.count++;attempts.set(ip,a);return json(res,401,{error:'账号或密码错误，或账号已停用'});}
      attempts.delete(ip);account.lastLoginAt=new Date().toISOString();save();const t=crypto.randomBytes(32).toString('hex');sessions.set(t,{accountId:account.id,expires:Date.now()+86400000});return json(res,200,publicData(account,loginCalendar(account)),{'Set-Cookie':deployment.cookie(settings,t,86400)});
    }
    const t=token(req);let account=currentAccount(t);if(!account)return json(res,401,{error:'请先登录'});audit.account=account;
    if(p==='/api/logout'&&req.method==='POST'){sessions.delete(t);return json(res,200,{ok:true},{'Set-Cookie':deployment.cookie(settings,'',0)});}
    if(p==='/api/calendar-export'){
      if(req.method!=='GET')return json(res,405,{error:'请求方式不正确'});
      const scope=scopeFor(account,req.headers['x-calendar-id']);
      if(!scope)return json(res,404,{error:'日历不存在或无访问权限'});
      audit.calendarId=scope.id;
      const schedule=visibleSchedule(scope);
      // Swap snapshots describe shifts and people. The operator is a login account.
      const swaps=schedule.swaps.map(({operator,...record})=>record);
      return json(res,200,{format:'banxu-calendar',version:1,name:scope.name,exportedAt:new Date().toISOString(),
        data:{...schedule,swaps}});
    }
    if(p==='/api/calendar-import'){
      if(req.method!=='POST')return json(res,405,{error:'请求方式不正确'});
      const file=await read(req,32e6);
      account=currentAccount(t);
      if(!account)return json(res,401,{error:'请先登录'});
      if(file?.format!=='banxu-calendar'||file.version!==1||!clean(file.name,40)||file.name.length>40)
        return json(res,400,{error:'请选择从「我的日历」导出的班序日历文件'});
      const owned=db.calendars.filter(c=>c.ownerId===account.id);
      if(owned.length>=50)return json(res,400,{error:'每个账号最多建立50个日历'});
      let data;
      try{data=deployment.importSchedule(file.data);}
      catch{return json(res,400,{error:'日历内容不完整或格式无效，未导入任何数据'});}
      // Always create a new private calendar, even when re-importing the same file.
      const base=file.name.trim(),names=new Set(availableCalendars(account).map(c=>c.name));
      let name=base;
      for(let n=2;names.has(name);n++){
        const suffix='（'+n+'）';
        name=base.slice(0,40-suffix.length).replace(/[\uD800-\uDBFF]$/,'')+suffix;
      }
      const calendar={id:id(),name,ownerId:account.id,kind:'private',createdAt:new Date().toISOString(),data};
      const next={...db,calendars:[...db.calendars,calendar]};
      save(next);db=next;audit.calendarId=calendar.id;
      return json(res,200,publicData(account,calendar.id));
    }
    if(p==='/api/calendar-invites'){
      if(req.method!=='POST')return json(res,405,{error:'请求方式不正确'});
      const body=await read(req);
      account=currentAccount(t);
      if(!account)return json(res,401,{error:'请先登录'});
      return calendarInvitations(account,body,res,audit);
    }
    if(p==='/api/audit'){
      if(account.role!=='admin'||!account.owner)return json(res,403,{error:'仅系统所有者可查看审计日志'});
      if(req.method!=='GET')return json(res,405,{error:'请求方式不正确'});
      const rawCursor=url.searchParams.get('before');
      const result=readAuditPage(root,{day:url.searchParams.get('day'),before:rawCursor===null?undefined:Number(rawCursor)});
      const accounts=new Map(db.accounts.map(item=>[item.id,item.username]));
      return json(res,200,{...result,enabled:settings.audit,events:result.events.map(event=>({...event,username:accounts.get(event.accountId)??null}))});
    }
    if(p.startsWith('/api/backups')){
      let systemOwner=account.role==='admin'&&account.owner;
      if(p==='/api/backups'&&req.method==='GET'){
        const page = Number(url.searchParams.get('page') ?? 1);
        if (!Number.isSafeInteger(page) || page < 1) return json(res,400,{error:'备份页码无效'});
        const calendars=availableCalendars(account).filter(calendar=>systemOwner||calendar.canEdit);
        const names=new Map(calendars.map(calendar=>[calendar.id,calendar.name]));
        const result=deployment.listSnapshots(root,page,systemOwner?null:new Set(names.keys()));
        const files=result.files.map(file=>{
          const current=names.get(file.calendar?.id);
          return current&&current!==file.calendar.name?{...file,calendar:{...file.calendar,name:current},originalCalendarName:file.calendar.name}:file;
        });
        return json(res,200,{...result,files,...(systemOwner?{retentionDays:backupRetentionDays}:{})});
      }
      if(p==='/api/backups/download'&&req.method==='GET'){
        const name=url.searchParams.get('name'),filePath=deployment.snapshotPath(root,name);
        if(!fs.existsSync(filePath))return json(res,404,{error:'备份不存在'});
        let content=fs.readFileSync(filePath),file;
        try { file=JSON.parse(content); } catch {}
        const calendarId=deployment.snapshotCalendarId(file);
        if(!systemOwner&&(!calendarId||!scopeFor(account,calendarId)?.canEdit))return json(res,404,{error:'备份不存在'});
        audit.snapshot=name;
        if(calendarId){
          audit.calendarId=calendarId;
          content=JSON.stringify({...file,signature:deployment.calendarBackupSignature(root,file)});
        }
        const downloadName=name.startsWith('banxu-')?name:'banxu-'+name;
        res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store','Content-Disposition':`attachment; filename="${downloadName}"`});return res.end(content);
      }
      if(req.method!=='POST')return json(res,405,{error:'请求方式不正确'});
      const b=await read(req,p==='/api/backups/restore'?32e6:2e6);
      account=currentAccount(t);if(!account)return json(res,401,{error:'请先登录'});
      systemOwner=account.role==='admin'&&account.owner;
      if(p==='/api/backups/settings'){
        if(!systemOwner)return json(res,403,{error:'仅系统所有者可修改备份保留设置'});
        if(!deployment.validBackupRetention(b.retentionDays))return json(res,400,{error:'保留天数须为 0–3650 的整数'});
        deployment.saveBackupRetention(root,b.retentionDays);
        backupRetentionDays=b.retentionDays; audit.retentionDays=backupRetentionDays;
        return json(res,200,{retentionDays:backupRetentionDays});
      }
      if(p==='/api/backups/create'){
        try {
          if (Object.hasOwn(b,'calendarId')) {
            if (b.sections !== undefined) return json(res,400,{error:'请选择单个日历或系统数据'});
            const calendar = typeof b.calendarId==='string' && scopeFor(account,b.calendarId);
            if (!calendar?.canEdit) return json(res,404,{error:'日历不存在或无编辑权限'});
            audit.calendarId = calendar.id;
            const name = deployment.createSnapshot(root,db,b.password??'',undefined,calendar);
            audit.snapshot = name;
            return json(res,200,{name});
          }
          if(!systemOwner)return json(res,403,{error:'请选择有编辑权限的日历进行备份'});
          const sections = deployment.selectBackupSections(b.sections);
          audit.sections = sections;
          const name = deployment.createSnapshot(root,db,b.password??'',sections);
          audit.snapshot = name;
          return json(res,200,{name});
        } catch (error) {
          if (error.code) throw error;
          return json(res,400,{error:error.message});
        }
      }
      if(p==='/api/backups/restore'){
        if(!systemOwner&&!b.name&&b.file?.version!==3)return json(res,403,{error:'仅系统所有者可恢复系统备份'});
        if(b.confirm!==true||!passwordMatches(account,b.currentPassword))return json(res,400,{error:'请确认恢复并输入当前登录密码'});
        try{
          const file=b.name?JSON.parse(fs.readFileSync(deployment.snapshotPath(root,b.name),'utf8')):b.file;
          let calendar = null;
          const calendarId=deployment.snapshotCalendarId(file);
          if (b.targetCalendarId!==undefined&&(b.name||!calendarId||typeof b.targetCalendarId!=='string'||!b.targetCalendarId)) {
            return json(res,400,{error:'只有从文件恢复单日历备份时才可选择目标日历'});
          }
          if (!systemOwner&&!calendarId)return json(res,404,{error:'备份不存在或不属于可编辑日历'});
          if (calendarId) {
            calendar = scopeFor(account,b.targetCalendarId??calendarId);
            if (!calendar?.canEdit) return json(res,404,{error:'目标日历不存在或无编辑权限'});
            if (!systemOwner&&!b.name&&!deployment.verifyCalendarBackup(root,file)) {
              return json(res,400,{error:'备份签名无效。请使用从本系统下载的原始日历备份文件'});
            }
            audit.calendarId = calendar.id;
          }
          if (b.name) audit.snapshot = b.name;
          const next=deployment.restoreBackup(file,b.password??'',db,calendar?.id);
          deployment.createSnapshot(root,db,b.password||b.currentPassword,undefined,calendar);
          if(!calendar)delete next.calendarInvites;
          migrateTeam(next);
          next.accounts=pruneRestoredShiftBindings(next);
          save(next);db=next;
          if (calendar) return json(res,200,{ok:true,calendarData:publicData(currentAccount(t),calendar.id)});
          sessions.clear();
          return json(res,200,{ok:true},{'Set-Cookie':deployment.cookie(settings,'',0)});
        }catch(error){return json(res,400,{error:error.message});}
      }
      return json(res,404,{error:'未找到备份接口'});
    }
    if(p==='/api/my-shifts'){
      if(req.method!=='GET')return json(res,405,{error:'请求方式不正确'});
      const day=url.searchParams.get('day'),now=url.searchParams.get('time');
      if(!validDate(day)||!/^20\d{2}-/.test(day)||!myShifts.clock.test(now||''))return json(res,400,{error:'请提供有效的日期和时间'});
      return json(res,200,myShifts.summarize(personalShiftScopes(account),day,now));
    }
    if(p==='/api/preferences'){
      if(req.method!=='POST')return json(res,405,{error:'请求方式不正确'});
      const body=await read(req);
      account=currentAccount(t);if(!account)return json(res,401,{error:'请先登录'});
      if(!body||typeof body!=='object'||Array.isArray(body))return json(res,400,{error:'请提供有效的偏好设置'});
      const updates={};
      if(Object.hasOwn(body,'defaultCalendarView')){
        if(!calendarViews.includes(body.defaultCalendarView))return json(res,400,{error:'请选择有效的默认排班视图'});
        updates.defaultCalendarView=body.defaultCalendarView;
      }
      for(const [key,max] of [['mobileRosterLimit',5],['desktopRosterLimit',30]]){
        if(!Object.hasOwn(body,key))continue;
        if(!(key==='desktopRosterLimit'&&body[key]===null)&&!validRosterLimit(body[key],max))return json(res,400,{error:'请选择有效的日历显示人数'});
        updates[key]=body[key];
      }
      if(Object.hasOwn(body,'defaultCalendarId')){
        if(typeof body.defaultCalendarId!=='string'||!body.defaultCalendarId)return json(res,400,{error:'请选择有效的默认日历'});
        if(!scopeFor(account,body.defaultCalendarId))return json(res,404,{error:'日历不存在或无访问权限'});
        updates.defaultCalendarId=body.defaultCalendarId;
        audit.calendarId=body.defaultCalendarId;
      }
      if(!Object.keys(updates).length)return json(res,400,{error:'没有要保存的偏好设置'});
      const accounts=db.accounts.map(item=>item.id===account.id?{...item,...updates}:item);
      const next={...db,accounts};save(next);db=next;
      return json(res,200,updates);
    }
    const calendarId=req.headers['x-calendar-id']||null;
    const globalAction=['/api/password','/api/accounts','/api/calendars','/api/holidays/sync'].includes(p);
    let scope=scopeFor(account,calendarId);
    if(!scope&&(calendarId||(!globalAction&&p!=='/api/data')))return json(res,404,{error:'日历不存在或无访问权限'});
    if(scope)audit.calendarId=scope.id;
    if(p==='/api/shift-bindings'){
      if(!canManageShiftBindings(account,scope))return json(res,403,{error:'仅当前日历所有者可管理绑定'});
      if(req.method==='GET'){
        const accounts=bindableAccounts(scope,account).map(a=>({id:a.id,name:a.name,username:a.username,active:a.active,personId:myShifts.personIdFor(a,scope.id)}));
        return json(res,200,{accounts});
      }
      if(req.method!=='POST')return json(res,405,{error:'请求方式不正确'});
      const b=await read(req);
      account=currentAccount(t);if(!account)return json(res,401,{error:'请先登录'});
      scope=scopeFor(account,calendarId);if(!scope||!canManageShiftBindings(account,scope))return json(res,403,{error:'无权管理此日历的绑定'});
      const target=bindableAccounts(scope,account).find(a=>a.id===b?.accountId);
      if(!target)return json(res,404,{error:'找不到有权访问此日历的账号'});
      if(myShifts.personIdFor(target,scope.id)!==b.previous)return json(res,409,{error:'绑定已变更，请关闭窗口后重试'});
      if(b.personId!==null){
        if(!target.active||!scope.data.people.some(p=>p.id===b.personId))return json(res,400,{error:'请选择此日历的有效人员和已启用账号'});
        if(bindableAccounts(scope).some(a=>a.id!==target.id&&myShifts.personIdFor(a,scope.id)===b.personId))return json(res,409,{error:'该人员已绑定其他账号，请先解绑'});
      }
      const updated=b.personId===null?myShifts.withoutBinding(target,scope.id):{...target,shiftBindings:{...target.shiftBindings,[scope.id]:b.personId}};
      const next={...db,accounts:db.accounts.map(a=>a.id===updated.id?updated:a)};
      save(next);db=next;
      return json(res,200,publicData(currentAccount(t),calendarId));
    }
    if(p==='/api/data'&&req.method==='GET')return json(res,200,publicData(account,calendarId));
    if(req.method!=='POST')return json(res,405,{error:'请求方式不正确'});
    const b=await read(req);account=currentAccount(t);if(!account)return json(res,401,{error:'请先登录'});scope=scopeFor(account,calendarId);if(!scope&&(calendarId||!globalAction))return json(res,404,{error:'日历不存在或无访问权限'});
    if(p==='/api/accounts'&&account.role!=='admin')return json(res,403,{error:'仅管理员可以管理登录账号'});
    if(p==='/api/holidays/sync'&&account.role!=='admin')return json(res,403,{error:'仅管理员可以同步公共节假日数据'});
    if(!globalAction&&!scope.canEdit)return json(res,403,{error:'当前账号仅有查看权限，请联系管理员'});
    if(p==='/api/holidays/sync'){
      if(!validYear(b.year))return json(res,400,{error:'请选择2025–2099年的有效年份'});
      const syncResult=await holidays.syncYear(b.year);account=currentAccount(t);if(!account)return json(res,401,{error:'请先登录'});if(calendarId&&!scopeFor(account,calendarId))return json(res,404,{error:'日历不存在或无访问权限'});return json(res,200,{...publicData(account,calendarId),syncResult});
    }
    const work=globalAction?null:structuredClone(scope.data);
    if(p==='/api/calendar-clear-recovery'){
      const points=Array.isArray(db.calendarClearRecovery)?db.calendarClearRecovery:[];
      const scoped=points.filter(point=>point.calendarId===scope.id);
      if(b.action==='list')return json(res,200,{points:scoped.map(recovery.describePoint),limit:recovery.limit});
      if(!['preview','restore'].includes(b.action))return json(res,400,{error:'请选择有效的清理恢复操作'});
      const point=scoped.find(item=>item.id===b.id);
      if(!point)return json(res,404,{error:'恢复点不存在，可能已恢复或已被较新的记录替换'});
      const description=recovery.describePoint(point);
      const {next,problems}=recovery.restorePlan(work,point,conflicts);
      const signature=crypto.createHash('sha256').update(JSON.stringify(point)).digest('hex');
      if(b.action==='preview')return json(res,200,{...description,problems,signature});
      if(b.confirm!==true||b.signature!==signature)return json(res,409,{error:'请先预览并确认恢复范围'});
      audit.sections=Object.keys(description.counts);
      audit.snapshot=point.id;
      if(problems.length)return json(res,409,{error:'未恢复，当前数据有冲突：'+problems.map(item=>item.reason).join('；'),problems});
      saveScope(scope,next,points.filter(item=>item.id!==point.id));
      return json(res,200,publicData(account,calendarId));
    }
    if(p==='/api/schedule-report'){
      try{return json(res,200,buildScheduleReport(work,b.month));}catch(error){return json(res,400,{error:error.message});}
    }
    if(p==='/api/password'){
      if(!passwordMatches(account,b.old))return json(res,400,{error:'原密码不正确'});
      if(!validPassword(b.password))return json(res,400,{error:'新密码需为8至200个字符'});
      account.salt=crypto.randomBytes(16).toString('hex');account.password=hash(b.password,account.salt);revokeSessions(account.id,t);save();return json(res,200,publicData(account,calendarId));
    }else if(p==='/api/calendars'){
      if(b.action==='delete-preview'||b.action==='delete'){
        audit.action=b.action;
        const target=storedCalendars().find(c=>c.id===b.id&&c.ownerId===account.id);
        if(!target)return json(res,404,{error:'日历不存在或你不是创建者'});
        audit.calendarId=target.id;
        const points=db.calendarClearRecovery||[];
        const recoveryPoints=points.filter(point=>point.calendarId===target.id);
        const references=db.accounts.filter(a=>a.defaultCalendarId===target.id||myShifts.personIdFor(a,target.id))
          .map(a=>[a.id,a.defaultCalendarId===target.id,myShifts.personIdFor(a,target.id)]);
        const signature=crypto.createHash('sha256').update(JSON.stringify({target,recoveryPoints,references})).digest('hex');
        if(b.action==='delete-preview'){
          const {people,shifts,entries,overtime,notes,swaps,smartMonths}=scheduleData(target.data);
          return json(res,200,{id:target.id,name:target.name,signature,counts:{
            people:people.length,shifts:shifts.length,entries:entries.length,overtime:overtime.length,
            notes:Object.keys(notes).length,swaps:swaps.length,plans:Object.keys(smartMonths).length,
            recovery:recoveryPoints.length,members:target.members?.length||0
          }});
        }
        if(b.confirm!==true||b.signature!==signature)return json(res,409,{error:'尚未确认或日历内容已变化，请重新打开删除窗口核对'});
        const next={...db,calendars:db.calendars.filter(c=>c.id!==target.id),
          ...(target.id===TEAM_CALENDAR?{teamCalendar:null,...blankSchedule()}:{}),
          ...(db.calendarInvites?{calendarInvites:db.calendarInvites.filter(invite=>invite.calendarId!==target.id)}:{}),
          calendarClearRecovery:points.filter(point=>point.calendarId!==target.id)};
        next.accounts=db.accounts.map(a=>removeCalendarAccess(a,target.id,next));
        save(next);db=next;
        const current=currentAccount(t);
        return json(res,200,publicData(current,calendarId===target.id?loginCalendar(current):calendarId));
      }
      const name=clean(b.name,40);if(!name)return json(res,400,{error:'请输入日历名称'});
      if(storedCalendars().some(c=>c.ownerId===account.id&&c.name===name&&!(['rename','share'].includes(b.action)&&c.id===b.id)))return json(res,409,{error:'你已经有同名日历'});
      if(b.action==='create'){
        if(db.calendars.filter(c=>c.ownerId===account.id).length>=50)return json(res,400,{error:'每个账号最多建立50个日历'});
        const shared=b.kind==='team'||b.members!==undefined;
        if(shared&&b.members===undefined)b.members=[];
        if(shared&&account.role!=='admin'&&b.members?.length)return json(res,403,{error:'请使用邀请链接添加共享成员'});
        if(shared&&!validCalendarMembers(b.members,account.id))return json(res,400,{error:'请选择有效且已启用的共享成员及权限'});
        const calendar={id:id(),ownerId:account.id,name,kind:shared?'team':'private',...(shared?{members:b.members.map(m=>({accountId:m.accountId,role:m.role}))}:{}),createdAt:new Date().toISOString(),data:emptyCalendar(account,b.includeSelf!==false)};
        const next={...db,calendars:[...db.calendars,calendar]};save(next);db=next;return json(res,200,publicData(account,calendar.id));
      }else if(b.action==='rename'||b.action==='share'){
        const calendar=storedCalendars().find(c=>c.id===b.id&&c.ownerId===account.id);if(!calendar)return json(res,404,{error:'日历不存在或无访问权限'});
        if(b.action==='share'&&account.role!=='admin')return json(res,403,{error:'仅日历所有者为管理员时可直接指定成员'});
        if(b.action==='share'&&b.previous!==undefined&&JSON.stringify(b.previous)!==JSON.stringify(calendar.members||[])){
          return json(res,409,{error:'共享成员已变化，请刷新后再修改'});
        }
        if(b.action==='share'&&!validCalendarMembers(b.members,account.id))return json(res,400,{error:'请选择有效且已启用的共享成员及权限'});
        const changes={name};
        if(b.action==='share'){
          changes.kind='team';
          changes.members=b.members.map(({accountId,role})=>{
            const previous=calendar.members?.find(m=>m.accountId===accountId);
            return {...previous,accountId,role};
          });
        }
        const next=updateCalendar(calendar.id,changes);
        if(b.action==='share'){
          const sharedIds=new Set([calendar.ownerId,...b.members.map(m=>m.accountId)]);
          next.accounts=db.accounts.map(a=>{
            if(sharedIds.has(a.id))return a;
            return removeCalendarAccess(a,calendar.id,next);
          });
        }
        save(next);db=next;return json(res,200,publicData(account,calendarId));
      }else return json(res,400,{error:'无效的日历管理操作'});
    }else if(p==='/api/accounts'){
      const action=b.action,roles=['admin','viewer'];let changed, invalidate=false;
      if(action==='create'){
        const username=typeof b.username==='string'?b.username.trim():'';
        if(!/^[\p{L}\p{N}][\p{L}\p{N}_.-]{1,31}$/u.test(username))return json(res,400,{error:'账号需为2至32个字母、数字、中文、下划线、点或短横线，且须以字母或数字开头'});
        if(db.accounts.some(a=>usernameKey(a.username)===usernameKey(username)))return json(res,409,{error:'此账号已存在'});
        if(!roles.includes(b.role)||!validPassword(b.password))return json(res,400,{error:'请选择有效角色并设置8至200个字符的密码'});
        const salt=crypto.randomBytes(16).toString('hex');changed={id:id(),username,name:clean(b.name,30)||username,salt,password:hash(b.password,salt),role:b.role,active:true,owner:false,createdAt:new Date().toISOString(),lastLoginAt:null};
      }else{
        const target=db.accounts.find(a=>a.id===b.id);if(!target)return json(res,404,{error:'账号不存在'});
        if(target.owner&&target.id!==account.id)return json(res,403,{error:'不能修改系统所有者账号'});
        changed={...target};
        if(action==='update'){
          if(!roles.includes(b.role))return json(res,400,{error:'请选择有效角色'});
          if((target.owner||target.id===account.id)&&b.role!=='admin')return json(res,400,{error:'不能降低当前或系统所有者的管理员权限'});
          changed.name=clean(b.name,30)||target.username;changed.role=b.role;invalidate=changed.role!==target.role;
        }else if(action==='status'){
          if(target.owner||target.id===account.id)return json(res,400,{error:'不能停用当前账号或系统所有者账号'});
          if(typeof b.active!=='boolean')return json(res,400,{error:'请选择有效状态'});changed.active=b.active;invalidate=changed.active!==target.active;
        }else if(action==='reset'){
          if(target.id===account.id)return json(res,400,{error:'请在系统设置中修改自己的密码'});
          if(!validPassword(b.password))return json(res,400,{error:'新密码需为8至200个字符'});
          changed.salt=crypto.randomBytes(16).toString('hex');changed.password=hash(b.password,changed.salt);invalidate=true;
        }else return json(res,400,{error:'无效的账号管理操作'});
      }
      const accounts=action==='create'?[...db.accounts,changed]:db.accounts.map(a=>a.id===changed.id?changed:a),next={...db,accounts};save(next);db=next;
      if(invalidate)revokeSessions(changed.id);return json(res,200,publicData(db.accounts.find(a=>a.id===account.id),calendarId));
    }else if(p==='/api/people-batch'){
      const {adds,updates,deletes}=b;if(![adds,updates,deletes].every(Array.isArray)||adds.length+updates.length+deletes.length<1||adds.length+updates.length+deletes.length>500)return json(res,400,{error:'每次批量编辑需包含1至500项变更'});
      if([...adds,...updates].some(p=>!validPersonFields(p))||[...updates,...deletes].some(p=>!p||typeof p.id!=='string'||!validPersonFields(p.previous)))return json(res,400,{error:'请填写有效姓名及部门（各不超过30个字符）'});
      const changed=[...updates,...deletes],ids=changed.map(p=>p.id);if(new Set(ids).size!==ids.length)return json(res,400,{error:'同一人员不能同时修改或删除'});
      const current=new Map(work.people.map(p=>[p.id,p]));for(const item of changed){const old=current.get(item.id);if(!old||old.name!==item.previous.name||(old.department||'')!==item.previous.department)return json(res,409,{error:'人员资料已在其他操作中发生变化，请关闭批量编辑并刷新后重试'});}
      for(const item of deletes){const reason=personRemovalReason(work,item.id);if(reason)return json(res,409,{error:`无法删除「${current.get(item.id).name}」：${reason}。本次批量编辑未保存任何变更。`});}
      const deleted=new Set(deletes.map(p=>p.id)),updated=new Map(updates.map(p=>[p.id,{name:p.name.trim(),department:p.department.trim()}]));work.people=work.people.filter(p=>!deleted.has(p.id)).map(p=>updated.has(p.id)?{...p,...updated.get(p.id)}:p).concat(adds.map(p=>({id:id(),name:p.name.trim(),department:p.department.trim()})));
    }else if(p==='/api/people-bulk'){
      if(!Array.isArray(b.names)||b.names.length<1||b.names.length>100)return json(res,400,{error:'每次请输入1至100名人员'});
      const names=b.names.map(n=>clean(n,30)).filter(Boolean),department=clean(b.department,30);
      const fresh=[...new Set(names)].filter(name=>!work.people.some(p=>p.name===name));
      if(!fresh.length)return json(res,400,{error:'没有可添加的新姓名（同名人员请单独添加）'});
      work.people.push(...fresh.map(name=>({id:id(),name,department})));
    }else if(p==='/api/smart/follow-groups'){
      const rules=work.smartFollowGroups;
      if(b.action==='delete'){if(!rules.some(g=>g.id===b.id))return json(res,404,{error:'跟班规则不存在'});work.smartFollowGroups=rules.filter(g=>g.id!==b.id);}
      else if(b.action==='save'){
        const valid=id=>work.people.some(p=>p.id===id)&&(!work.smartRoster.length||work.smartRoster.includes(id));
        if(!valid(b.leaderId)||!Array.isArray(b.followerIds)||!b.followerIds.length||b.followerIds.length>19||new Set(b.followerIds).size!==b.followerIds.length||b.followerIds.some(id=>id===b.leaderId||!valid(id)))return json(res,400,{error:'请选择有效组长及至少一名不同的跟班人员'});
        if(b.id&&!rules.some(g=>g.id===b.id))return json(res,404,{error:'跟班规则不存在'});
        const others=rules.filter(g=>g.id!==b.id),original=rules.find(g=>g.id===b.id),originalIds=new Set(original?[original.leaderId,...original.followerIds]:[]),occupied=new Set(others.flatMap(g=>[g.leaderId,...g.followerIds]));if([b.leaderId,...b.followerIds].some(personId=>occupied.has(personId)&&!originalIds.has(personId)))return json(res,409,{error:'所选人员已加入其他跟班组，请编辑或删除原规则'});if(others.some(g=>g.leaderId===b.leaderId))return json(res,409,{error:'该组长已有规则，请编辑原规则'});
        if(others.some(g=>g.followerIds.some(id=>b.followerIds.includes(id))))return json(res,409,{error:'同一人员只能跟随一名组长'});
        const group={id:b.id||id(),leaderId:b.leaderId,followerIds:b.followerIds.slice().sort(),reason:clean(b.reason,200)},next=[...others,group],parent=new Map(next.flatMap(g=>g.followerIds.map(id=>[id,g.leaderId])));
        for(const personId of parent.keys()){const seen=new Set();let cursor=personId;while(parent.has(cursor)){if(seen.has(cursor))return json(res,409,{error:'跟班规则不能形成循环'});seen.add(cursor);cursor=parent.get(cursor);}}
        work.smartFollowGroups=next;
      }else return json(res,400,{error:'无效的跟班规则操作'});
    }else if(p==='/api/smart/rest-groups'){
      if(b.action==='delete'){if(!work.smartRestGroups.some(g=>g.id===b.id))return json(res,404,{error:'不可同时轮休规则不存在'});work.smartRestGroups=work.smartRestGroups.filter(g=>g.id!==b.id);}
      else if(b.action==='save'){
        if(!Array.isArray(b.personIds)||b.personIds.length<2||b.personIds.length>20||new Set(b.personIds).size!==b.personIds.length||b.personIds.some(id=>!work.people.some(p=>p.id===id)||(work.smartRoster.length&&!work.smartRoster.includes(id))))return json(res,400,{error:'请至少选择两名不同的有效轮休人员'});
        if(b.id&&!work.smartRestGroups.some(g=>g.id===b.id))return json(res,404,{error:'不可同时轮休规则不存在'});if(!b.id&&work.smartRestGroups.length>=100)return json(res,400,{error:'最多保存100条不可同时轮休规则'});
        const personIds=b.personIds.slice().sort();if(work.smartRestGroups.some(g=>g.id!==b.id&&g.personIds.length===personIds.length&&personIds.every(id=>g.personIds.includes(id))))return json(res,409,{error:'已存在相同人员组合的规则'});
        const group={id:b.id||id(),personIds,reason:clean(b.reason,200)};work.smartRestGroups=[...work.smartRestGroups.filter(g=>g.id!==group.id),group];
      }else return json(res,400,{error:'无效的不可同时轮休规则操作'});
    }else if(p==='/api/smart/exclusions'){
      if(b.action==='delete'){if(!work.smartExclusions.some(r=>r.id===b.id))return json(res,404,{error:'排除规则不存在'});work.smartExclusions=work.smartExclusions.filter(r=>r.id!==b.id);}
      else if(b.action==='batch-delete'){
        if(typeof b.month!=='string'||!/^20\d{2}-(0[1-9]|1[0-2])$/.test(b.month)||b.confirm!==true||!Array.isArray(b.items)||!b.items.length||b.items.length>5000)return json(res,400,{error:'请选择有效月份和要批量删除的规则并确认'});
        const ids=new Set(),byId=new Map(work.smartExclusions.map(r=>[r.id,r]));
        for(const item of b.items){if(!item||typeof item.id!=='string'||ids.has(item.id)||!Array.isArray(item.roles))return json(res,400,{error:'批量删除规则格式无效或重复'});ids.add(item.id);const existing=byId.get(item.id);if(!existing||!existing.date.startsWith(b.month+'-')||existing.date!==item.date||existing.personId!==item.personId||(existing.reason||'')!==(item.reason||'')||existing.roles.length!==item.roles.length||existing.roles.some(role=>!item.roles.includes(role)))return json(res,409,{error:'选中的排除规则已变化、不存在或不属于当前月份，请刷新后重新选择；本次未删除任何规则'});}
        work.smartExclusions=work.smartExclusions.filter(r=>!ids.has(r.id));
      }
      else if(['batch-rest','batch-assign','batch-replace'].includes(b.action)){
        if(typeof b.month!=='string'||!/^20\d{2}-(0[1-9]|1[0-2])$/.test(b.month)||!Array.isArray(b.items)||!b.items.length||b.items.length>620)return json(res,400,{error:'请选择有效月份，每次可导入1至620条指定班次'});
        const replacing=b.action==='batch-replace',keys=new Set(),changes=[],reason=clean(b.reason,200),roleLabels={white:'白班',night:'夜班',rest:'休息'},peopleIds=new Set(b.items.filter(Boolean).map(i=>i.personId));
        const sameRule=(r,s)=>!!s&&r.id===s.id&&r.personId===s.personId&&r.date===s.date&&(r.reason||'')===(s.reason||'')&&Array.isArray(s.roles)&&r.roles.length===s.roles.length&&r.roles.every(role=>s.roles.includes(role));
        if(replacing){if(b.confirm!==true||!Array.isArray(b.expectedRules)||b.expectedRules.length>620)return json(res,400,{error:'请先预览并确认覆盖名单内人员的本月规则'});const current=work.smartExclusions.filter(r=>peopleIds.has(r.personId)&&r.date.startsWith(b.month+'-')),snapshot=new Map(b.expectedRules.filter(Boolean).map(r=>[r.id,r]));if(snapshot.size!==b.expectedRules.length||current.length!==snapshot.size||current.some(r=>!sameRule(r,snapshot.get(r.id))))return json(res,409,{error:'名单内人员的本月规则已变化，请重新识别后再覆盖；本次未保存任何变更'});}
        for(const item of b.items){if(!item||!validDate(item.date)||!item.date.startsWith(b.month+'-')||!work.people.some(p=>p.id===item.personId)||(work.smartRoster.length&&!work.smartRoster.includes(item.personId)))return json(res,400,{error:'导入名单中存在无效人员或日期'});if(item.personName!==work.people.find(p=>p.id===item.personId).name)return json(res,409,{error:'人员姓名已变化，请重新识别名单'});const key=item.personId+'|'+item.date;if(keys.has(key))return json(res,400,{error:'导入名单中存在重复人员日期'});keys.add(key);const old=work.smartExclusions.find(r=>r.personId===item.personId&&r.date===item.date),expected=item.expected||null;
          if((old?.id||null)!==(expected?.id||null)||(old&&(!Array.isArray(expected?.roles)||['white','night','rest'].some(role=>old.roles.includes(role)!==expected.roles.includes(role))||(old.reason||'')!==(expected.reason||''))))return json(res,409,{error:'班次排除规则已变化，请关闭导入窗口重新识别'});
          const role=b.action==='batch-rest'?'rest':item.role;if(!['white','night','rest'].includes(role))return json(res,400,{error:'请选择有效的指定班次：白班、夜班或休息'});const roles=['white','night','rest'].filter(r=>r!==role);
          if(!replacing&&old?.roles.includes(role))return json(res,409,{error:`${work.people.find(p=>p.id===item.personId).name} ${item.date} 已有禁止${roleLabels[role]}的规则，请先处理冲突；本次未保存任何变更`});
          if(old&&roles.every(r=>old.roles.includes(r)))continue;changes.push({id:old?.id||id(),date:item.date,personId:item.personId,roles,reason:old?.reason||reason||'批量指定'+roleLabels[role]});
        }
        if(replacing)work.smartExclusions=work.smartExclusions.filter(r=>!peopleIds.has(r.personId)||!r.date.startsWith(b.month+'-')||keys.has(r.personId+'|'+r.date));
        if(changes.length){const changed=new Set(changes.map(r=>r.id));work.smartExclusions=work.smartExclusions.filter(r=>!changed.has(r.id)).concat(changes);}
      }
      else if(b.action==='save'){
        if(!validDate(b.date)||Number(b.date.slice(0,4))<2000||Number(b.date.slice(0,4))>2099||!work.people.some(p=>p.id===b.personId)||(work.smartRoster.length&&!work.smartRoster.includes(b.personId)))return json(res,400,{error:'请选择智能排班名单中的有效人员和日期'});
        if(!Array.isArray(b.roles)||b.roles.some(r=>!['white','night','rest'].includes(r))||new Set(b.roles).size!==b.roles.length||b.roles.length<1||b.roles.length>2)return json(res,400,{error:'请至少排除一个班次，不能同时排除白班、夜班及休息'});
        if(b.id&&!work.smartExclusions.some(r=>r.id===b.id))return json(res,404,{error:'排除规则不存在'});
        if(work.smartExclusions.some(r=>r.id!==b.id&&r.date===b.date&&r.personId===b.personId))return json(res,409,{error:'该人员当天已有排除规则，请编辑原规则'});
        const rule={id:b.id||id(),date:b.date,personId:b.personId,roles:['white','night','rest'].filter(r=>b.roles.includes(r)),reason:clean(b.reason,200)};
        work.smartExclusions=[...work.smartExclusions.filter(r=>r.id!==rule.id),rule];
      }else return json(res,400,{error:'无效的班次排除操作'});
    }else if(p==='/api/smart/preview'||p==='/api/smart/publish'){
      let plan;try{plan=buildSmartPlan(work,b.month,b.roster,{mode:b.mode??'rotation',restMode:b.restMode??'single',maxWorkDays:b.maxWorkDays??'auto',optimization:b.optimization??'min-cross',shiftIds:b.shiftIds,startAnchor:b.startAnchor});}catch(error){return json(res,400,{error:error.message});}
      if(p==='/api/smart/preview')return json(res,200,plan);
      if(b.signature!==plan.signature)return json(res,409,{error:'排班或人员数据已发生变化，请重新生成预览后确认'});
      if(plan.existingCount&&b.replace!==true)return json(res,409,{error:'本月已有所选人员的排班，须明确确认覆盖后才能应用'});
      const chosen=new Set(plan.roster),old=new Map(work.entries.filter(e=>chosen.has(e.personId)&&e.date.startsWith(plan.month+'-')).map(e=>[`${e.date}|${e.personId}`,e]));
      const generated=plan.entries.map(({date,personId,shiftId,note})=>{const prior=old.get(`${date}|${personId}`);return {id:prior?.shiftId===shiftId?prior.id:id(),date,personId,shiftId,note};});
      const metadata={month:plan.month,mode:plan.mode||'rotation',roster:plan.roster,...(plan.mode==='weekend'?{weekends:plan.weekends,startAnchor:plan.startAnchor}:{whiteGroup:plan.whiteGroup,nightGroup:plan.nightGroup,handover:plan.handover}),roleShiftIds:Object.fromEntries(Object.entries(plan.roleShifts).map(([role,s])=>[role,s.id])),createdAt:new Date().toISOString(),summary:plan.summary,exclusions:plan.exclusions,...(plan.mode==='weekend'?{}:{restGroups:plan.restGroups||[],followGroups:plan.followGroups||[],followReport:plan.followReport})};
      const next={...work,smartRoster:plan.mode==='weekend'?work.smartRoster:plan.roster,smartMonths:{...work.smartMonths,[plan.month]:metadata},shifts:[...work.shifts,...plan.newShifts],entries:[...work.entries.filter(e=>!chosen.has(e.personId)||!e.date.startsWith(plan.month+'-')),...generated]};
      saveScope(scope,next);return json(res,200,publicData(account,calendarId));
    }else if(p==='/api/overtime'){
      const existing=work.overtime.find(item=>item.id===b.id);
      if((b.id!==undefined||b.action==='delete')&&!existing)return json(res,404,{error:'加班记录不存在或已删除'});
      if(b.action==='delete'){
        work.overtime=work.overtime.filter(item=>item!==existing);
      }else if(b.action==='save'){
        if(!validDate(b.date)||!work.people.some(person=>person.id===b.personId))return json(res,400,{error:'请选择有效的加班日期和人员'});
        if(![b.start,b.end].every(value=>typeof value==='string'&&myShifts.clock.test(value))||b.start===b.end){
          return json(res,400,{error:'请输入有效的加班起止时间，开始和结束时间不能相同'});
        }
        const item={id:existing?.id??id(),date:b.date,personId:b.personId,start:b.start,end:b.end,note:clean(b.note,1000)};
        const others=work.overtime.filter(e=>e!==existing);
        if(require('./overtime').overlaps([...others.filter(e=>e.personId===item.personId),item])){
          return json(res,409,{error:'该人员在此时段已有加班记录，请检查起止时间'});
        }
        work.overtime=[...others,item];
      }else return json(res,400,{error:'不支持的加班操作'});
    }else if(p==='/api/entry'){
      if(b.action==='delete'){
        work.entries=work.entries.filter(e=>e.id!==b.id);
      }else{
        const replaceDay=b.action==='batch-update-day';
        const pickedDates=b.action==='batch-add-dates';
        const batch=b.action==='batch-add'||pickedDates||replaceDay;
        const people=new Map(work.people.map(person=>[person.id,person]));
        const shifts=new Set(work.shifts.map(shift=>shift.id));
        const assignments=batch?(pickedDates&&b.assignments===undefined?[b]:b.assignments):[b];
        if((!pickedDates&&!validDate(b.date))||!Array.isArray(assignments)||(!replaceDay&&!assignments.length)||
          assignments.length>people.size||assignments.some(item=>!item||!people.has(item.personId)||!shifts.has(item.shiftId))){
          return json(res,400,{error:'请选择有效日期、人员和班次'});
        }
        if(batch&&(b.id!==undefined||new Set(assignments.map(item=>item.personId)).size!==assignments.length)){
          return json(res,400,{error:'每人只能选择一个班次'});
        }
        const existing=replaceDay?work.entries.filter(entry=>entry.date===b.date):[];
        const existingById=new Map(existing.map(entry=>[entry.id,entry]));
        if(replaceDay){
          if(b.endDate&&b.endDate!==b.date)return json(res,400,{error:'只能调整单日的已有排班'});
          if(!assignments.length&&!existing.length)return json(res,400,{error:'没有需要保存的排班'});
          if(!Array.isArray(b.expected)||b.expected.length!==existing.length||new Set(b.expected.map(item=>item?.id)).size!==existing.length||b.expected.some(item=>{
            const entry=existingById.get(item?.id);
            return !entry||entry.personId!==item.personId||entry.shiftId!==item.shiftId;
          }))return json(res,409,{error:'当天排班已变化，请刷新后再调整'});
        }
        let dates=[b.date];
        if(pickedDates){
          if(b.date!==undefined||b.endDate!==undefined||!Array.isArray(b.dates)||!b.dates.length||b.dates.length>93||
            !b.dates.every(day=>validDate(day)&&/^20\d{2}-/.test(day))||new Set(b.dates).size!==b.dates.length){
            return json(res,400,{error:'请选择 1 至 93 个不同的有效日期'});
          }
          dates=b.dates.slice().sort();
        }else if(b.endDate){
          if(!validDate(b.endDate)||b.endDate<b.date)return json(res,400,{error:'结束日期不正确'});
          const day=new Date(b.date+'T00:00:00Z');
          while(dates.at(-1)<b.endDate){
            day.setUTCDate(day.getUTCDate()+1);
            dates.push(day.toISOString().slice(0,10));
            if(dates.length>93)return json(res,400,{error:'批量排班最多93天'});
          }
        }
        const previous=batch?null:work.entries.find(entry=>entry.id===b.id);
        const existingByPerson=new Map(existing.map(entry=>[entry.personId,entry]));
        const nextByPerson=new Map(assignments.map(item=>[item.personId,item.shiftId]));
        const retained=replaceDay?work.entries.filter(entry=>entry.date!==b.date||nextByPerson.get(entry.personId)===entry.shiftId):
          previous?work.entries.filter(entry=>entry.id!==previous.id):work.entries;
        const changes=replaceDay?assignments.filter(item=>existingByPerson.get(item.personId)?.shiftId!==item.shiftId):assignments;
        const byPerson=new Map(changes.map(item=>[item.personId,[]]));
        for(const entry of retained)byPerson.get(entry.personId)?.push(entry);
        const added=[];
        for(const {personId,shiftId} of changes)for(const date of dates){
          const peers=byPerson.get(personId),label=`${date} · ${people.get(personId).name}`;
          if(peers.some(entry=>entry.date===date))return json(res,409,{error:`${label} 已有排班，本次未保存`});
          const sameSlot=dates.length===1&&previous?.date===date&&previous.personId===personId&&previous.shiftId===shiftId;
          const entry={id:sameSlot?previous.id:id(),date,personId,shiftId,note:clean(b.note,1000)||existingByPerson.get(personId)?.note||''};
          if(!sameSlot&&conflicts(entry,peers,work))return json(res,409,{error:`${label} 与已有排班时间重叠（含跨夜班次），本次未保存`});
          peers.push(entry);
          added.push(entry);
        }
        work.entries=[...retained,...added];
      }
    }else if(p==='/api/swap'){
      if(b.action==='update-reason'){
        const reason=clean(b.reason,1000);
        if(!reason)return json(res,400,{error:'请填写换班备注'});
        const record=work.swaps.find(item=>item.id===b.id);
        if(!record)return json(res,404,{error:'当前日历中没有这条换班记录'});
        if(b.expectedReason!==(record.reason||''))return json(res,409,{error:'换班备注已被修改，请刷新后重试'});
        record.reason=reason;
        saveScope(scope,work);
        return json(res,200,publicData(account,calendarId));
      }
      if(b.action==='delete'){
        if(typeof b.id!=='string'||!b.id)return json(res,400,{error:'请选择要删除的换班记录'});
        if(!work.swaps.some(record=>record.id===b.id))return json(res,404,{error:'当前日历中没有这条换班记录'});
        work.swaps=work.swaps.filter(record=>record.id!==b.id);
        saveScope(scope,work);
        return json(res,200,publicData(account,calendarId));
      }
      const source=work.entries.find(e=>e.id===b.sourceId),reason=clean(b.reason,1000);
      if(!source||source.personId!==b.sourcePersonId)return json(res,409,{error:'原排班已发生变化，请刷新后重新选择'});
      if(!reason)return json(res,400,{error:'请填写换班原因'});
      let original=[source], changed=[];
      if(b.type==='exchange'){
        const target=work.entries.find(e=>e.id===b.targetId);
        if(!target||target.personId!==b.targetPersonId)return json(res,409,{error:'对方排班已发生变化，请刷新后重新选择'});
        if(source.id===target.id||source.personId===target.personId)return json(res,400,{error:'请选择另一名人员的排班进行互换'});
        original.push(target);changed=[{...source,personId:target.personId},{...target,personId:source.personId}];
      }else if(b.type==='cover'){
        if(source.personId===b.targetPersonId||!work.people.some(p=>p.id===b.targetPersonId))return json(res,400,{error:'请选择其他有效人员替班'});
        changed=[{...source,personId:b.targetPersonId}];
        // Smart rosters explicitly record rest. Swap the rest slot with the
        // covered work slot to preserve daily white/night/rest coverage counts.
        const smart=work.smartMonths[source.date.slice(0,7)],restShiftId=smart?.roleShiftIds?.rest;
        const restSlot=work.entries.find(e=>e.personId===b.targetPersonId&&e.date===source.date&&e.shiftId===restShiftId);
        if(restSlot&&smart.roster.includes(source.personId)&&smart.roster.includes(b.targetPersonId)&&source.shiftId!==restShiftId){original.push(restSlot);changed.push({...restSlot,personId:source.personId});}
      }else return json(res,400,{error:'请选择有效换班方式'});
      const others=work.entries.filter(e=>!original.some(o=>o.id===e.id));
      const combined=[...others,...changed];
      if(changed.some(e=>conflicts(e,combined,work)))return json(res,409,{error:'换班后存在同日排班或跨夜班次时间冲突，请选择其他人员或班次'});
      const record={id:id(),type:b.type,reason,operator:account.username,createdAt:new Date().toISOString(),before:original.map(e=>snapshot(e,work)),after:changed.map(e=>snapshot(e,work))};
      const next={...work,entries:work.entries.map(e=>changed.find(c=>c.id===e.id)||e),swaps:[...work.swaps,record]};
      saveScope(scope,next);return json(res,200,publicData(account,calendarId));
    }else if(p==='/api/note'){
      if(!validDate(b.date))return json(res,400,{error:'日期不正确'});const note=clean(b.note,1000);if(note)work.notes[b.date]=note;else delete work.notes[b.date];
    }else if(p==='/api/person'){
      if(b.action==='delete-preview'||b.action==='force-delete'){
        const person=work.people.find(item=>item.id===b.id);
        if(!person)return json(res,404,{error:'人员不存在或已删除'});
        const impact=personDeletionImpact(work,person.id);
        const counts=Object.fromEntries(Object.entries(impact).map(([key,records])=>[key,records.length]));
        const signature=crypto.createHash('sha256').update(JSON.stringify({calendarId,person,impact})).digest('hex');
        if(b.action==='delete-preview')return json(res,200,{person,counts,signature});
        if(b.confirm!==true||b.signature!==signature)return json(res,409,{error:'人员或关联记录已变化，请重新预览后确认'});
        removePersonSchedule(work,person.id,impact);
        work.people=work.people.filter(item=>item.id!==person.id);
      }
      else if(b.action==='delete'){const reason=personRemovalReason(work,b.id);if(reason)return json(res,409,{error:'该人员'+reason+'，无法删除'});work.people=work.people.filter(x=>x.id!==b.id);}
      else if(b.action==='reorder'){const current=work.people.map(p=>p.id);if(!Array.isArray(b.ids)||b.ids.length!==current.length||new Set(b.ids).size!==current.length||b.ids.some(id=>!current.includes(id)))return json(res,400,{error:'人员排序不正确，请刷新后重试'});if(!Array.isArray(b.expectedIds)||JSON.stringify(b.expectedIds)!==JSON.stringify(current))return json(res,409,{error:'人员顺序已变化，请刷新后重试'});const byId=new Map(work.people.map(p=>[p.id,p]));work.people=b.ids.map(id=>byId.get(id));}
      else if(b.action===undefined||b.action==='save'){const name=clean(b.name,30);if(!name)return json(res,400,{error:'请输入姓名'});const v={id:b.id||id(),name,department:clean(b.department,30)},index=work.people.findIndex(x=>x.id===v.id);if(index>=0)work.people=work.people.map((p,i)=>i===index?v:p);else work.people.push(v);}
      else return json(res,400,{error:'不支持的人员操作'});
    }else if(p==='/api/shift'){
      if(b.action==='delete'){if(work.entries.some(e=>e.shiftId===b.id))return json(res,409,{error:'该班次仍有排班记录，无法删除'});work.shifts=work.shifts.filter(x=>x.id!==b.id);}
      else if(b.action==='reorder'){if(!Array.isArray(b.ids)||b.ids.length!==work.shifts.length||new Set(b.ids).size!==work.shifts.length||b.ids.some(id=>!work.shifts.some(s=>s.id===id)))return json(res,400,{error:'班次排序不正确，请刷新后重试'});work.shifts=b.ids.map(id=>work.shifts.find(s=>s.id===id));}
      else {const name=clean(b.name,30),time=/^([01]\d|2[0-3]):[0-5]\d$/;if(!name||!colors.includes(b.color)||!((!b.start&&!b.end)||(time.test(b.start)&&time.test(b.end)&&b.start!==b.end)))return json(res,400,{error:'请填写有效班次信息'});const v={id:b.id||id(),name,start:b.start||'',end:b.end||'',color:b.color},index=work.shifts.findIndex(s=>s.id===v.id);if(index>=0){const rotationRole=rotationRoleForShift(work,v.id);if(rotationRole)v.rotationRole=rotationRole;work.shifts[index]=v;}else work.shifts.push(v);}
    }else if(p==='/api/demo-clear'){
      const fields=recovery.fields;
      let monthSelection;
      if(b.scope==='all'||b.sections!==undefined){
        const monthly=b.scope==='month';
        if(!['preview','clear'].includes(b.action)||
          (monthly?typeof b.month!=='string'||!recovery.monthPattern.test(b.month):b.scope!=='all'||b.month!==undefined)){
          return json(res,400,{error:'请选择明确的当前日历清除操作'});
        }
        const requested=b.sections===undefined
          ? b.clearExclusions===true?['entries','exclusions']:['entries']
          : b.sections;
        if(!Array.isArray(requested)||!requested.length||new Set(requested).size!==requested.length||
          !requested.every(section=>Object.hasOwn(fields,section)&&(!monthly||section!=='roster')))return json(res,400,{error:'请选择有效的清除内容'});
        const sections=Object.keys(fields).filter(section=>requested.includes(section));
        audit.sections=sections;
        const selected=Object.fromEntries(sections.map(section=>[section,monthly?recovery.monthData(work,section,b.month):work[fields[section]]]));
        const counts=Object.fromEntries(Object.keys(fields).map(section=>[section,Object.keys(selected[section]??{}).length]));
        const summary={scope:b.scope,...(monthly?{month:b.month}:{}),sections,...counts,clearExclusions:sections.includes('exclusions')};
        const signature=crypto.createHash('sha256').update(JSON.stringify({calendarId,summary,selected})).digest('hex');
        if(b.action==='preview')return json(res,200,{...summary,signature});
        if(b.confirm!==true||b.signature!==signature)return json(res,409,{error:'清除范围已变化或未确认，请重新预览后确认'});
        if(monthly)monthSelection=selected;
        for(const section of sections){
          const field=fields[section];
          work[field]=monthly?recovery.monthData(work,section,b.month,false):Array.isArray(work[field])?[]:{};
        }
      }else{
      if((b.scope!==undefined&&b.scope!=='month')||typeof b.month!=='string'||!/^20\d{2}-(0[1-9]|1[0-2])$/.test(b.month)||!['preview','clear'].includes(b.action))return json(res,400,{error:'请选择需要清除的具体月份或明确的当前日历范围'});
      const prefix=b.month+'-',monthEntries=work.entries.filter(e=>e.date.startsWith(prefix)),monthNotes=Object.entries(work.notes).filter(([date])=>date.startsWith(prefix)),monthMeta=work.smartMonths[b.month]||null,clearExclusions=b.clearExclusions===true,monthExclusions=clearExclusions?work.smartExclusions.filter(r=>r.date.startsWith(prefix)):[];
      const summary={month:b.month,entries:monthEntries.length,notes:monthNotes.length,smartPlan:!!monthMeta,exclusions:monthExclusions.length,clearExclusions},signature=crypto.createHash('sha256').update(JSON.stringify({calendarId,summary,monthEntries,monthNotes,monthMeta,monthExclusions})).digest('hex');
      if(b.action==='preview')return json(res,200,{...summary,signature});
      if(b.confirm!==true||b.signature!==signature)return json(res,409,{error:'清除范围已变化或未确认，请重新预览后确认'});
      monthSelection={entries:monthEntries,notes:Object.fromEntries(monthNotes),smartPlans:monthMeta?{[b.month]:monthMeta}:{},...(clearExclusions?{exclusions:monthExclusions}:{})};
      work.entries=work.entries.filter(e=>!e.date.startsWith(prefix));work.notes=Object.fromEntries(Object.entries(work.notes).filter(([date])=>!date.startsWith(prefix)));delete work.smartMonths[b.month];if(clearExclusions)work.smartExclusions=work.smartExclusions.filter(r=>!r.date.startsWith(prefix));
      }
      if(monthSelection){
        const points=Array.isArray(db.calendarClearRecovery)?db.calendarClearRecovery:[];
        const nextPoints=recovery.addPoint(points,{id:id(),calendarId:scope.id,month:b.month,selected:monthSelection,createdAt:new Date().toISOString()});
        saveScope(scope,work,nextPoints);
        return json(res,200,publicData(account,calendarId));
      }
    }
    else return json(res,404,{error:'未找到接口'});
    saveScope(scope,work);return json(res,200,publicData(account,calendarId));
  }catch(error){console.error(error.message);if(!res.headersSent)json(res,400,{error:'操作失败，请检查输入后重试'});}
});
const listenPort=settings.port;
let fallbackPort=false;
server.on('error',error=>{
  if(!settings.production&&!process.env.PORT&&!fallbackPort&&['EADDRINUSE','EACCES'].includes(error.code)){
    fallbackPort=true;
    console.warn('3000端口不可用，尝试备用端口3001。');
    server.listen(3001,settings.host);
  }else{console.error('排班日历启动失败：'+error.message);process.exitCode=1;}
});
server.once('listening',()=>{
  const address='http://'+(settings.host.includes(':')?'['+settings.host+']':settings.host)+':'+server.address().port;
  directoryLock.markListening(settings.host,server.address().port);
  console.log('排班日历已启动：'+address);
  openLocalBrowser(address);
  if(process.env.HOLIDAY_AUTO_SYNC!=='0'){const check=()=>holidays.syncMissingYears().catch(()=>console.warn('节假日后台同步暂不可用'));check();setInterval(check,86400000).unref();}
  setInterval(clearExpiredBackups,3600000).unref();
});
server.listen(listenPort,settings.host);
