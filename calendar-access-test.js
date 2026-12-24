'use strict';
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const net=require('node:net');

async function test(){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'banxu-access-'));
  const dbPath=path.join(root,'schedule.json'),password='Calendar-Test123!';
  const database=()=>JSON.parse(fs.readFileSync(dbPath,'utf8'));
  let child,port;
  async function start(){
    const probe=net.createServer().listen(0,'127.0.0.1');
    await once(probe,'listening');port=probe.address().port;
    await new Promise(resolve=>probe.close(resolve));
    child=spawn(process.execPath,['server.js'],{env:{...process.env,NODE_ENV:'production',HOST:'127.0.0.1',
      SCHEDULE_DATA_DIR:root,PORT:String(port),ADMIN_PASSWORD:password,HOLIDAY_AUTO_SYNC:'0'},stdio:['ignore','pipe','inherit']});
    await Promise.race([once(child.stdout,'data'),once(child,'exit').then(()=>{throw Error('启动失败');})]);
  }
  async function stop(){
    if(child&&child.exitCode===null&&child.signalCode===null){const exit=once(child,'exit');child.kill();await exit;}
  }
  function client(){
    let cookie='';
    return async(route,body,calendar='',status=200)=>{
      const res=await fetch('http://127.0.0.1:'+port+'/api/'+route,{method:body?'POST':'GET',
        headers:{Cookie:cookie,Connection:'close','Content-Type':'application/json','X-Calendar-Id':calendar},body:JSON.stringify(body)});
      const value=await res.json();
      assert.equal(res.status,status,route+': '+(value.error||res.status));
      if(res.headers.has('set-cookie'))cookie=res.headers.get('set-cookie').split(';')[0];
      return value;
    };
  }
  const admin=client(),viewer=client(),login=(request,username='admin')=>request('login',{username,password});
  async function remove(id){
    const preview=await admin('calendars',{action:'delete-preview',id},id);
    return admin('calendars',{action:'delete',id,confirm:true,signature:preview.signature},id);
  }
  try{
    await start();
    const empty=await login(admin);
    assert.equal(empty.calendar,null);assert.deepEqual(empty.calendars,[]);
    await admin('person',{name:'禁止隐式写入'},'',404);
    await admin('data',undefined,'team',404);
    const accounts=await admin('accounts',{action:'create',username:'viewer',role:'viewer',name:'成员',password});
    const viewerId=accounts.accounts.find(a=>a.username==='viewer').id;
    const members=[{accountId:viewerId,role:'view'}];
    const created=await admin('calendars',{action:'create',kind:'team',name:'自建团队',members});
    const id=created.calendar.id;
    assert.equal((await login(viewer,'viewer')).calendar.id,id);
    await viewer('preferences',{defaultCalendarId:id});
    assert.equal((await remove(id)).calendar,null);
    assert.equal((await viewer('data')).calendar,null);
    const mine=await viewer('calendars',{action:'create',name:'小组排班'});
    const calendarId=mine.calendar.id,adminId=empty.account.id;
    const issue=(action,options={},status)=>viewer('calendar-invites',{action,calendarId,...options},'',status);
    const redeem=(action,token,options={},status)=>admin('calendar-invites',{action,token,...options},'',status);
    const direct=[{accountId:adminId,role:'edit'}];
    await viewer('calendars',{action:'create',name:'越权',members:direct},'',403);
    await viewer('calendars',{action:'share',name:'小组排班',id:calendarId,members:direct},'',403);
    await viewer('accounts',{action:'create',username:'blocked',password,role:'viewer'},'',403);
    await admin('calendar-invites',{action:'create',calendarId,role:'view'},'',404);
    await issue('create',{role:'admin'},400);
    const first=await issue('create',{role:'view',label:'第一份'});
    assert.ok(Math.abs(first.expiresAt-Date.now()-86400000)<10000);
    assert.equal(JSON.stringify(database()).includes(first.token),false);
    assert.equal(require('./deployment').encodeBackup(database()).data.calendarInvites,undefined);
    await client()('calendar-invites',{action:'preview',token:first.token},'',401);
    await issue('preview',{token:first.token},409);
    assert.deepEqual(await redeem('preview',first.token),{name:'小组排班',role:'view',expiresAt:first.expiresAt});
    await redeem('accept',first.token,{accountId:adminId},409);
    await redeem('accept',first.token,{accountId:viewerId,confirm:true},409);
    await admin('data',undefined,calendarId,404);
    const confirm={accountId:adminId,confirm:true,role:'edit'};
    const joined=await redeem('accept',first.token,confirm);
    assert.equal(joined.calendar.canEdit,false);
    await redeem('accept',first.token,confirm,404);
    await admin('note',{date:'2026-12-08',note:'越权'},calendarId,403);
    const info=await viewer('data');
    assert.equal(info.accounts,undefined);
    assert.equal(info.calendar.members,undefined);
    assert.equal(info.calendar.memberCount,1);
    assert.deepEqual((await viewer('shift-bindings',undefined,calendarId)).accounts.map(a=>a.id),[viewerId]);
    assert.deepEqual(await issue('list'),{pending:[],grants:[{id:first.id,label:'第一份',role:'view'}]});
    await issue('remove',{id:first.id},409);
    await issue('remove',{id:first.id,confirm:true});
    await admin('data',undefined,calendarId,404);
    const second=await issue('create',{role:'edit'});
    await issue('revoke',{id:second.id});
    await redeem('preview',second.token,{},404);
    const third=await issue('create',{role:'edit'});
    assert.equal((await redeem('accept',third.token,confirm)).calendar.canEdit,true);
    await admin('note',{date:'2026-12-08',note:'受邀编辑'},calendarId);
    const unused=await issue('create',{role:'view'});
    const preview=await viewer('calendars',{action:'delete-preview',id:calendarId});
    await viewer('calendars',{action:'delete',id:calendarId,confirm:true,signature:preview.signature});
    await redeem('preview',unused.token,{},404);
    assert.deepEqual(database().calendarInvites,[]);
    const own=(await admin('calendars',{action:'create',name:'普通日历'})).calendar;
    const pending=await admin('calendar-invites',{action:'create',calendarId:own.id,role:'view'});
    await admin('calendars',{action:'share',id:own.id,name:own.name,members,previous:[]});
    await admin('calendars',{action:'share',id:own.id,name:own.name,members:[],previous:[]},'',409);
    assert.equal((await viewer('data')).calendar.id,own.id);
    await viewer('calendar-invites',{action:'accept',token:pending.token,accountId:viewerId,confirm:true},'',409);
    await remove(own.id);
    console.log('PASS: link invitations, account privacy, confirmation, revocation and direct grants.');
    await stop();

    // Reproduce an older installation with an implicit calendar and two existing accounts.
    const old=database();
    delete old.teamCalendar;
    old.people=[{id:'legacy-person',name:'成员',department:''}];
    old.notes={'2026-12-07':'升级前备注'};
    const member=old.accounts.find(a=>a.id===viewerId);
    member.defaultCalendarId='team';member.shiftBindings={team:'legacy-person'};
    fs.writeFileSync(dbPath,JSON.stringify(old));
    await start();
    const migrated=await login(admin);
    assert.equal(migrated.calendar.canManage,true);assert.equal(migrated.calendar.id,'team');
    assert.deepEqual(migrated.calendar.members,members);
    assert.equal((await login(viewer,'viewer')).calendar.canEdit,false);
    assert.equal((await viewer('data')).account.hasMyShifts,true);
    const share=members=>admin('calendars',{action:'share',id:'team',name:'旧值班表',members},'team');
    await share([{accountId:viewerId,role:'edit'}]);
    assert.equal((await viewer('data',undefined,'team')).calendar.canEdit,true);
    await viewer('note',{date:'2026-12-08',note:'授权写入'},'team');
    await viewer('calendars',{action:'delete-preview',id:'team'},'team',404);
    await share([]);
    assert.equal((await viewer('data')).calendar,null);
    assert.equal((await viewer('data')).account.hasMyShifts,false);
    await viewer('data',undefined,'team',404);
    await viewer('note',{date:'2026-12-08',note:'禁止写入'},'team',404);
    await admin('accounts',{action:'create',username:'newuser',role:'viewer',name:'新成员',password},'team');
    assert.deepEqual((await login(client(),'newuser')).calendars,[]);
    const moduleSnapshot=await admin('backups/create',{sections:['team']});
    const moduleFile=await admin('backups/download?name='+moduleSnapshot.name);
    const {restoreBackup}=require('./deployment');
    const moduleResult=restoreBackup(moduleFile,'',database());
    assert.equal(moduleResult.teamCalendar.name,'旧值班表');
    assert.deepEqual(moduleResult.teamCalendar.members,[]);
    const backup=await admin('backups/create',{calendarId:'team'});
    const file=await admin('backups/download?name='+backup.name);
    assert.equal(file.calendar.name,'旧值班表');
    assert.equal(file.data.notes['2026-12-07'],'升级前备注');
    assert.equal(file.data.notes['2026-12-08'],'授权写入');
    assert.equal((await remove('team')).calendar,null);
    assert.deepEqual(database().people,[]);
    await stop();await start();
    assert.deepEqual((await login(admin)).calendars,[]);
    await admin('data',undefined,'team',404);
    const other=await admin('calendars',{action:'create',name:'新个人日历'});
    const restored=await admin('backups/restore',{file,targetCalendarId:other.calendar.id,currentPassword:password,confirm:true});
    assert.deepEqual(restored.calendarData.notes,file.data.notes);
    assert.equal((await admin('data')).calendars.length,1);
    const original=await admin('calendars',{action:'create',name:'跨账号排班'});
    const source=original.calendar.id;
    const [worker]=original.people,[shift]=original.shifts;
    await admin('entry',{personId:worker.id,shiftId:shift.id,date:'2031-06-15',note:'正常排班'},source);
    await admin('overtime',{action:'save',personId:worker.id,date:'2031-06-15',start:'20:30',end:'22:00',note:'加班'},source);
    await admin('smart/exclusions',{action:'save',personId:worker.id,date:'2031-06-15',roles:['night']},source);
    await admin('calendars',{action:'share',id:source,name:original.calendar.name,members});
    const portable=await admin('calendar-export',undefined,source);
    assert.equal(portable.format,'banxu-calendar');
    assert.equal(portable.data.smartExclusions.length,1);
    assert.equal(portable.data.entries.length,1);
    assert.equal(portable.data.overtime.length,1);
    for(const value of [adminId,viewerId,source,'"operator"','"members"','"accounts"','"shiftBindings"']){
      assert.ok(!JSON.stringify(portable).includes(value));
    }
    await client()('calendar-export',undefined,source,401);
    await client()('calendar-import',portable,'',401);
    await login(viewer,'viewer');
    assert.deepEqual((await viewer('calendar-export',undefined,source)).data.smartExclusions,[]);
    await admin('calendars',{action:'share',id:source,name:original.calendar.name,members:[]});
    await viewer('calendar-export',undefined,source,404);
    await viewer('calendar-import',file,'',400);
    await viewer('calendar-import',{...portable,data:{...portable.data,members}},'',400);
    await viewer('calendar-import',{...portable,data:{...portable.data,people:[]}},'',400);
    assert.deepEqual((await viewer('data')).calendars,[]);
    const copy=await viewer('calendar-import',portable);
    assert.equal(copy.calendar.name,portable.name);
    assert.notEqual(copy.calendar.id,source);
    assert.equal(copy.calendar.canManage,true);
    assert.equal(copy.calendar.memberCount,0);
    assert.equal(copy.account.hasMyShifts,false);
    for(const [key,value] of Object.entries(portable.data))assert.deepEqual(copy[key],value);
    const duplicate=await viewer('calendar-import',portable);
    assert.equal(duplicate.calendar.name,portable.name+'（2）');
    await viewer('note',{date:'2031-06-15',note:'独立副本'},copy.calendar.id);
    assert.equal((await admin('data',undefined,source)).notes['2031-06-15'],undefined);
    await admin('data',undefined,copy.calendar.id,404);
    await stop();await start();
    assert.equal((await login(viewer,'viewer')).calendars.length,2);
    assert.equal((await viewer('data',undefined,copy.calendar.id)).notes['2031-06-15'],'独立副本');
    console.log('PASS: portable calendar, read-only export, new ownership, validation, duplicate names and restart.');
    console.log('PASS: empty installation, migration, membership changes, deletion, restart and backup transfer.');
  }finally{
    await stop();
    fs.rmSync(root,{recursive:true,force:true});
  }
}
test().catch(error=>{console.error(error);process.exitCode=1;});
