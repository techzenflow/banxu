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
    console.log('PASS: empty installation, migration, membership changes, deletion, restart and backup transfer.');
  }finally{
    await stop();
    fs.rmSync(root,{recursive:true,force:true});
  }
}
test().catch(error=>{console.error(error);process.exitCode=1;});
