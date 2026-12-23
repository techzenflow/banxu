const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const {addPoint,limit} = require('./calendar-clear-recovery');

async function run(){
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'banxu-recovery-test-'));
  const listener=net.createServer().listen(0,'127.0.0.1');
  await once(listener,'listening');
  const {port}=listener.address();
  await new Promise(resolve=>listener.close(resolve));
  let child,cookie='';
  const password='RecoveryTest123!';
  require('./test/legacy-schedule')(dir,password);
  const month='2035-06', target='2035-06-30', other='2035-07-01';
  async function request(route,body,calendar='team'){
    const response = await fetch('http://127.0.0.1:'+port+'/api/'+route,{
      method:body===undefined?'GET':'POST',
      headers:{'Content-Type':'application/json',Cookie:cookie,'X-Calendar-Id':calendar},
      body:body===undefined?undefined:JSON.stringify(body)
    });
    if(response.headers.has('set-cookie'))cookie=response.headers.get('set-cookie').split(';')[0];
    return {status:response.status,body:await response.json()};
  }
  async function ok(...args){
    const result=await request(...args);
    assert.equal(result.status,200,JSON.stringify(result.body));
    return result.body;
  }
  async function start(){
    child=spawn(process.execPath,['server.js'],{cwd:__dirname,env:{...process.env,NODE_ENV:'test',HOST:'127.0.0.1',
      PORT:String(port),SCHEDULE_DATA_DIR:dir,ADMIN_PASSWORD:password,HOLIDAY_AUTO_SYNC:'0',AUTO_BACKUP:'0'},stdio:'ignore'});
    for(let i=0;i<100;i++){
      if(child.exitCode!==null)throw Error('Test server exited '+child.exitCode);
      try{if((await fetch('http://127.0.0.1:'+port+'/healthz')).ok)return;}catch{}
      await new Promise(resolve=>setTimeout(resolve,50));
    }
    throw Error('Test server did not start');
  }
  async function stop(){
    if(child&&child.exitCode===null&&child.signalCode===null){const exited=once(child,'exit');child.kill();await exited;}
  }
  const recovery='calendar-clear-recovery';
  try{
    await start();
    assert.equal((await request(recovery,{action:'list'})).status,401);
    const login=await ok('login',{username:'admin',password});
    const adminCookie=cookie;
    const [person,otherPerson]=login.people;
    const [day,,night]=login.shifts;
    const another=(await ok('calendars',{action:'create',name:'另一份测试日历'})).calendar.id;
    const created=await ok('accounts',{action:'create',username:'recover_viewer',name:'测试只读账号',role:'viewer',password});
    await ok('calendars',{action:'share',id:'team',name:'共享日历',members:[{accountId:created.accounts.find(a=>a.username==='recover_viewer').id,role:'view'}]});
    await ok('entry',{date:target,personId:person.id,shiftId:night.id});
    await ok('note',{date:target,note:'原备注'});
    await ok('note',{date:other,note:'隔月备注'});
    const cleanup={scope:'month',month,sections:['entries','notes']};
    const preview=await ok('demo-clear',{...cleanup,action:'preview'});
    assert.deepEqual((await ok(recovery,{action:'list'})).points,[]);
    assert.equal((await request('demo-clear',{...cleanup,action:'clear',confirm:true,signature:'stale'})).status,409);
    assert.deepEqual((await ok(recovery,{action:'list'})).points,[]);
    let actual=await ok('demo-clear',{...cleanup,action:'clear',confirm:true,signature:preview.signature});
    assert.equal(actual.entries.some(entry=>entry.date===target),false);
    assert.equal(actual.notes[target],undefined);
    assert.equal(actual.notes[other],'隔月备注');
    assert.equal(Object.hasOwn(actual,'calendarClearRecovery'),false);
    const [{id,counts}]=(await ok(recovery,{action:'list'})).points;
    assert.deepEqual(counts,{entries:1,notes:1});
    assert.deepEqual((await ok(recovery,{action:'list'},another)).points,[]);
    assert.equal((await request(recovery,{action:'preview',id},another)).status,404);
    await ok('login',{username:'recover_viewer',password});
    assert.equal((await request(recovery,{action:'list'})).status,403);
    assert.equal((await request(recovery,{action:'restore',id,confirm:true})).status,403);
    cookie=adminCookie;
    let plan=await ok(recovery,{action:'preview',id});
    assert.deepEqual(plan.problems,[]);
    assert.equal((await request(recovery,{action:'restore',id,confirm:true})).status,409);
    // Changes after preview must also be checked at confirmation.
    await ok('entry',{date:target,personId:person.id,shiftId:day.id});
    assert.equal((await request(recovery,{action:'restore',id,signature:plan.signature,confirm:true})).status,409);
    actual=await ok('data');
    assert.ok(actual.entries.some(entry=>entry.date===target&&entry.shiftId===day.id));
    assert.equal(actual.notes[target],undefined); // no partial restore
    await ok('entry',{action:'delete',id:actual.entries.find(entry=>entry.date===target).id});
    await ok('shift',{name:'清晨班',start:'06:00',end:'12:00',color:'blue'});
    const early=(await ok('data')).shifts.find(shift=>shift.name==='清晨班');
    await ok('entry',{date:other,personId:person.id,shiftId:early.id});
    plan=await ok(recovery,{action:'preview',id});
    assert.deepEqual(plan.problems.map(p=>p.section),['entries']);
    assert.match(plan.problems[0].reason,/跨午夜/);
    actual=await ok('data');
    await ok('entry',{action:'delete',id:actual.entries.find(entry=>entry.date===other&&entry.personId===person.id).id});
    await ok('entry',{date:target,personId:otherPerson.id,shiftId:day.id});
    await ok('note',{date:target,note:'新备注'});
    plan=await ok(recovery,{action:'preview',id});
    assert.deepEqual(plan.problems.map(p=>p.section),['notes']);
    await ok('note',{date:target,note:''});
    await stop(); await start();
    await ok('login',{username:'admin',password});
    assert.equal((await ok(recovery,{action:'list'})).points[0].id,id);
    plan=await ok(recovery,{action:'preview',id});
    assert.deepEqual(plan.problems,[]);
    actual=await ok(recovery,{action:'restore',id,signature:plan.signature,confirm:true});
    assert.equal(actual.entries.filter(entry=>entry.date===target).length,2);
    assert.ok(actual.entries.some(entry=>entry.date===target&&entry.personId===otherPerson.id));
    assert.equal(actual.notes[target],'原备注');
    assert.equal(actual.notes[other],'隔月备注');
    assert.deepEqual((await ok(recovery,{action:'list'})).points,[]);
    assert.equal((await request(recovery,{action:'restore',id,signature:plan.signature,confirm:true})).status,404);
    const all={scope:'all',sections:['notes']};
    const allPreview=await ok('demo-clear',{...all,action:'preview'});
    await ok('demo-clear',{...all,action:'clear',confirm:true,signature:allPreview.signature});
    assert.deepEqual((await ok(recovery,{action:'list'})).points,[]);
    let points=[];
    const sample={month,selected:{notes:{[target]:'记录'}},createdAt:'2035-06-30'};
    points=addPoint(points,{...sample,calendarId:'other',id:'other'});
    for(let i=0;i<=limit;i++)points=addPoint(points,{...sample,calendarId:'team',id:String(i)});
    assert.equal(points.filter(p=>p.calendarId==='team').length,limit);
    assert.ok(points.some(p=>p.id==='other'));
    assert.ok(!points.some(p=>p.id==='0'));
    console.log('单月清理恢复点：权限、冲突、不覆盖、原日历隔离、重启持久化和保留上限均通过');
  } finally {
    await stop();
    fs.rmSync(dir,{recursive:true,force:true});
  }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
