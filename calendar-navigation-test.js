'use strict';
const assert=require('node:assert/strict');
const {once}=require('node:events');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {spawn}=require('node:child_process');
const day='2026-12-07';
const addDays=(date,n)=>new Date(Date.parse(date)+n*86400000).toISOString().slice(0,10);

async function testNavigation(){
  const html=fs.readFileSync(path.join(__dirname,'public/index.html'),'utf8');
  const workbench=html.match(/<div id="appNavigation"[^>]*>.*?<nav>(.*?)<\/nav>/)?.[1];
  assert.ok(workbench);
  assert.deepEqual([...workbench.matchAll(/data-page="([^"]+)"/g)].slice(0,2).map(m=>m[1]),['calendar','calendars']);
  assert.doesNotMatch(html,/我的班表|data-page="myshifts"/);
  const vm=require('node:vm'),elements=new Map();
  const element=selector=>{
    if(!elements.has(selector))elements.set(selector,{style:{},classList:{toggle(){},add(){},remove(){}},addEventListener(){}});
    return elements.get(selector);
  };
  let mobile=true;
  const context=vm.createContext({
    document:{querySelector:element,querySelectorAll:()=>[],addEventListener(){}},
    window:{addEventListener(){},matchMedia:()=>({get matches(){return mobile;},addEventListener(){}})},
    fetch:()=>new Promise(()=>{}),clearTimeout(){},setTimeout(){},
    fixture:{account:{id:'bound',username:'test',name:'测试',role:'viewer'},calendar:{id:'team'},calendars:[],people:[],shifts:[],entries:[]},
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname,'public/app.js'),'utf8'),context);
  vm.runInContext('render=()=>{}',context);
  for(const isMobile of [true,false]){
    mobile=isMobile;
    await vm.runInContext('showApp(fixture)',context);
    assert.equal(element('#breadcrumb').textContent,'排班日历');
    await vm.runInContext("showApp(fixture,{accountId:'bound',calendarId:'team',page:'myshifts'})",context);
    assert.equal(element('#breadcrumb').textContent,'排班日历');
  }
  const secondary='00000000-0000-0000-0000-000000000001';
  context.fixture.calendars=[{id:'team',kind:'team',name:'团队'},{id:secondary,kind:'private',name:'私人',canManage:true},{id:'shared',kind:'team',name:'他人的共享日历',canEdit:true,canManage:false}];
  context.fixture.account.defaultCalendarId=secondary;
  context.localStorage={getItem:()=> 'team',setItem(){}};
  context.fetch=async (route,{headers})=>{
    assert.equal(route,'/api/data');
    const calendar=context.fixture.calendars.find(c=>c.id===headers['X-Calendar-Id']);
    return {ok:true,json:async()=>({...context.fixture,calendar})};
  };
  await vm.runInContext('showApp(fixture)',context);
  assert.equal(element('#calendarSelect').value,secondary);
  await vm.runInContext("showApp(fixture,{accountId:'bound',calendarId:'team',page:'calendar'})",context);
  assert.equal(element('#calendarSelect').value,'team');
  await vm.runInContext('showApp(fixture)',context);
  const list=vm.runInContext("page='calendars';calendars();$('#content').innerHTML",context);
  assert.match(list,/<span class="badge blue">默认日历<\/span>/);
  assert.match(list,/data-default-calendar="team"/);
  assert.deepEqual([...list.matchAll(/data-delete-calendar="([^"]+)"/g)].map(m=>m[1]),[secondary]);
  assert.doesNotMatch(list,new RegExp('data-default-calendar="'+secondary+'"'));
  context.fetch=async (route,request)=>{
    assert.equal(route,'/api/preferences');
    assert.deepEqual(JSON.parse(request.body),{defaultCalendarId:'team'});
    return {ok:true,json:async()=>({defaultCalendarId:'team'})};
  };
  await vm.runInContext("setDefaultCalendar('team')",context);
  assert.equal(context.fixture.account.defaultCalendarId,'team');
  assert.equal(element('#calendarSelect').value,secondary);
  assert.match(element('#content').innerHTML,new RegExp('data-default-calendar="'+secondary+'"'));

  // The same date set backs ordinary selection and temporary range selection.
  const picker=element('#manualDatesGrid');
  picker.querySelector=()=>null;
  const jump=element('#manualDatesMonth');
  jump.setAttribute=()=>{};
  jump.querySelector=()=>element('#manualDatesMonth b');
  element('#manualRangeHint').dataset={};
  element('#manualDatesCount').focus=()=>{};
  const selectDay=(date,shiftKey=false)=>picker.onclick({shiftKey,target:{closest:()=>({dataset:{manualDate:date}})}});
  const next=()=>element('#manualDatesNext').onclick();
  const prev=()=>element('#manualDatesPrev').onclick();
  const range=()=>element('#manualDatesRange').onclick();
  const manual=vm.runInContext("bindManualDates('2028-02-27',()=>new Map(),()=>testManualDates.draw())",context);
  context.testManualDates=manual;
  manual.draw();
  assert.deepEqual([...manual.picked],['2028-02-27']);
  range();
  assert.match(element('#manualRangeHint').textContent,/第 1 步/);
  jump.value='2028-03';jump.onchange();
  assert.equal(element('#manualDatesMonth b').textContent,'2028年3月');
  selectDay('2028-03-02');
  assert.match(element('#manualRangeHint').textContent,/第 2 步.*2028-03-02/);
  jump.value='2028-02';jump.onchange();selectDay('2028-02-28'); // reverse direction; includes leap day
  assert.match(element('#manualRangeHint').textContent,/已添加 4 天/);
  assert.equal(manual.selectingRange,false);
  assert.deepEqual([...manual.picked],['2028-02-27','2028-02-28','2028-02-29','2028-03-01','2028-03-02']);
  selectDay('2028-02-29');
  assert.equal(manual.picked.has('2028-02-29'),false);
  element('#manualDatesClear').onclick();
  range();selectDay('2028-02-29');next();next();next();selectDay('2028-05-31');
  assert.equal(manual.picked.size,93);
  assert.equal(manual.selectingRange,false);
  element('#manualDatesClear').onclick();
  range();selectDay('2028-05-01');next();next();next();selectDay('2028-08-03');
  assert.equal(manual.picked.size,0,'over-limit selection must leave the dates unchanged');
  assert.equal(manual.selectingRange,true);
  assert.match(element('#manualRangeHint').textContent,/93/);
  range();selectDay('2028-08-03');
  assert.deepEqual([...manual.picked],['2028-08-03']);
  jump.value='2030-12';jump.onchange();
  assert.equal(jump.value,'2030-12');
  assert.deepEqual([...manual.picked],['2028-08-03'],'jumping changes the visible month, not the dates');
  selectDay('2030-12-01',true);
  assert.match(element('#manualRangeHint').textContent,/93/);
  assert.deepEqual([...manual.picked],['2028-08-03']);
  assert.equal(manual.selectingRange,false,'Shift does not enter the two-click range mode');
  element('#manualDatesClear').onclick();
  selectDay('2030-12-12',true);
  selectDay('2030-12-30');
  jump.value='2031-01';jump.onchange();selectDay('2031-01-02',true);
  assert.deepEqual([...manual.picked],['2030-12-12','2030-12-30','2030-12-31','2031-01-01','2031-01-02']);
  selectDay('2031-01-01');
  assert.equal(manual.picked.has('2031-01-01'),false);
}

async function testApi(){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'banxu-navigation-'));
  // PORT is sourced from config. Ask the OS for a free loopback port and give it
  // to the isolated server immediately after the probe socket closes.
  require('./test/legacy-schedule')(dir,'TestPassword123');
  const probe=require('node:net').createServer();
  probe.listen(0,'127.0.0.1');await once(probe,'listening');
  const port=probe.address().port;
  await new Promise(resolve=>probe.close(resolve));
  const child=spawn(process.execPath,['server.js'],{env:{...process.env,NODE_ENV:'development',HOST:'127.0.0.1',PORT:String(port),
    SCHEDULE_DATA_DIR:dir,ADMIN_PASSWORD:'TestPassword123',HOLIDAY_AUTO_SYNC:'0'},stdio:['ignore','pipe','inherit']});
  let admin='',viewer='',other='';
  async function req(route, cookie, body, calendar='team',status=200){
    const response=await fetch(`http://127.0.0.1:${port}/api/${route}`,{
      method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-Calendar-Id':calendar,Connection:'close',Cookie:cookie||''},
      body:body===undefined?undefined:JSON.stringify(body)
    });
    const value=await response.json();
    assert.equal(response.status,status,`${route}: ${JSON.stringify(value)}`);
    return {value,cookie:response.headers.get('set-cookie')?.split(';')[0]};
  }
  async function seed(scope,auth){
    const a=(await req('person',auth,{name:'同名',department:'甲组'},scope)).value.people.at(-1);
    const b=(await req('person',auth,{name:'同名',department:'乙组'},scope)).value.people.at(-1);
    const s=(await req('shift',auth,{name:'日班',start:'08:00',end:'16:00',color:'blue'},scope)).value.shifts.at(-1);
    await req('entry',auth,{date:day,personId:a.id,shiftId:s.id,note:'个人备注'},scope);
    await req('entry',auth,{date:day,personId:b.id,shiftId:s.id,note:'不该出现的备注'},scope);
    return {a,b};
  }
  try{
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('Server startup timeout')),10000);
      child.once('error',error=>{clearTimeout(timer);reject(error);});
      child.once('exit',code=>{clearTimeout(timer);reject(Error('Server exited '+code));});
      child.stdout.once('data',()=>{clearTimeout(timer);resolve();});
    });
    admin=(await req('login','',{username:'admin',password:'TestPassword123'})).cookie;
    const create=async username=>(await req('accounts',admin,{action:'create',username,name:'同名',password:'ViewerPassword123',role:'viewer'})).value.accounts.find(a=>a.username===username);
    const v=await create('viewer1'),o=await create('viewer2');
    await req('calendars',admin,{action:'share',id:'team',name:'原团队日历',members:[{accountId:v.id,role:'view'},{accountId:o.id,role:'view'}]});
    viewer=(await req('login','',{username:v.username,password:'ViewerPassword123'})).cookie;
    other=(await req('login','',{username:o.username,password:'ViewerPassword123'})).cookie;
    await req('accounts',admin,{action:'status',id:o.id,active:false});
    await req('data',other,undefined,'team',401);
    const privateCalendar=(await req('calendars',viewer,{action:'create',name:'Viewer private',includeSelf:false})).value.calendar.id;
    assert.equal((await req('data',viewer)).value.account.defaultCalendarId,null);
    await req('preferences','',{defaultCalendarId:'team'},'team',401);
    await req('preferences',admin,{defaultCalendarId:privateCalendar},'team',404);
    await req('preferences',viewer,{defaultCalendarId:''},'team',400);
    await req('preferences',viewer,{defaultCalendarId:'missing',defaultCalendarView:'week'},'team',404);
    assert.equal((await req('data',viewer)).value.account.defaultCalendarView,'month');
    assert.deepEqual((await req('preferences',viewer,{defaultCalendarId:privateCalendar,id:o.id})).value,{defaultCalendarId:privateCalendar});
    assert.equal((await req('data',viewer)).value.calendar.id,'team');
    assert.equal((await req('data',admin)).value.account.defaultCalendarId,null);
    assert.ok((await req('data',admin)).value.accounts.every(a=>!Object.hasOwn(a,'defaultCalendarId')));
    assert.deepEqual((await req('preferences',viewer,{mobileRosterLimit:1,desktopRosterLimit:4,id:o.id})).value,{mobileRosterLimit:1,desktopRosterLimit:4});
    await req('preferences',viewer,{mobileRosterLimit:6,desktopRosterLimit:2},'team',400);
    await req('preferences',viewer,{desktopRosterLimit:'4'},'team',400);
    const displayPrefs=(await req('data',viewer)).value.account;
    assert.equal(displayPrefs.mobileRosterLimit,1);
    assert.equal(displayPrefs.desktopRosterLimit,4);
    const adminDisplay=(await req('data',admin)).value.account;
    assert.equal(adminDisplay.mobileRosterLimit,3);
    assert.equal(adminDisplay.desktopRosterLimit,null);
    assert.ok((await req('data',admin)).value.accounts.every(a=>!Object.hasOwn(a,'mobileRosterLimit')));
    await req('preferences',viewer,{defaultCalendarView:'week'});
    const fresh=await req('login','',{username:v.username,password:'ViewerPassword123'});
    viewer=fresh.cookie;
    assert.equal(fresh.value.calendar.id,privateCalendar);
    assert.equal(fresh.value.account.defaultCalendarId,privateCalendar);
    assert.equal(fresh.value.account.defaultCalendarView,'week');
    assert.equal(fresh.value.account.mobileRosterLimit,1);
    assert.equal(fresh.value.account.desktopRosterLimit,4);
    await req('preferences',viewer,{desktopRosterLimit:null});
    assert.equal((await req('data',viewer)).value.account.desktopRosterLimit,null);
    assert.equal((await req('data',viewer)).value.account.mobileRosterLimit,1);
    assert.equal((await req('data',viewer,undefined,'team')).value.calendar.id,'team');
    const p=await seed(privateCalendar,viewer);
    const multiDates={action:'batch-add-dates',personId:p.a.id,shiftId:(await req('data',viewer,undefined,privateCalendar)).value.shifts[0].id,note:'跨月自选'};
    const addDates=(dates,status=200)=>req('entry',viewer,{...multiDates,dates},privateCalendar,status);
    await addDates([],400);
    await addDates(['2090-01-02','2090-01-02'],400);
    await addDates(['2090-02-31'],400);
    await addDates(['2100-01-01'],400);
    await addDates(Array.from({length:94},(_,i)=>addDays('2090-01-01',i)),400);
    const addedDates=(await addDates(['2090-02-04','2090-01-30','2090-02-02'])).value.entries.filter(e=>e.date.startsWith('2090-'));
    assert.deepEqual(addedDates.map(e=>[e.date,e.personId,e.shiftId,e.note]),['2090-01-30','2090-02-02','2090-02-04'].map(day=>[day,p.a.id,multiDates.shiftId,multiDates.note]));
    const beforeDateConflict=fs.readFileSync(path.join(dir,'schedule.json'),'utf8');
    assert.match((await addDates(['2090-01-29','2090-02-02'],409)).value.error,/2090-02-02.*已有排班/);
    assert.equal(fs.readFileSync(path.join(dir,'schedule.json'),'utf8'),beforeDateConflict);
    const overnight=(await req('shift',viewer,{name:'跨午夜班',start:'20:00',end:'10:00',color:'blue'},privateCalendar)).value.shifts.at(-1);
    await req('entry',viewer,{date:'2090-02-08',personId:p.a.id,shiftId:overnight.id},privateCalendar);
    const beforeNightConflict=fs.readFileSync(path.join(dir,'schedule.json'),'utf8');
    assert.match((await addDates(['2090-02-07','2090-02-09'],409)).value.error,/2090-02-09.*跨夜/);
    assert.equal(fs.readFileSync(path.join(dir,'schedule.json'),'utf8'),beforeNightConflict);
    const secondShift=(await req('data',viewer,undefined,privateCalendar)).value.shifts[1].id;
    const assignments=[{personId:p.b.id,shiftId:secondShift},{personId:p.a.id,shiftId:multiDates.shiftId}];
    const picked={action:'batch-add-dates',assignments,dates:['2090-04-03','2090-03-30'],note:'多人自选'};
    await req('entry',viewer,{...picked,assignments:[]},privateCalendar,400);
    await req('entry',viewer,{...picked,assignments:[assignments[0],assignments[0]]},privateCalendar,400);
    const grouped=(await req('entry',viewer,picked,privateCalendar)).value.entries.filter(e=>e.note==='多人自选');
    assert.equal(grouped.length,4);
    assert.deepEqual(grouped.map(e=>e.date).sort(),['2090-03-30','2090-03-30','2090-04-03','2090-04-03']);
    for(const a of assignments)assert.equal(grouped.filter(e=>e.personId===a.personId&&e.shiftId===a.shiftId).length,2);
    const beforeGroupConflict=fs.readFileSync(path.join(dir,'schedule.json'),'utf8');
    await req('entry',viewer,{...picked,dates:['2090-02-10','2090-02-02']},privateCalendar,409);
    assert.equal(fs.readFileSync(path.join(dir,'schedule.json'),'utf8'),beforeGroupConflict);
    const testDates=(await req('data',viewer,undefined,privateCalendar)).value.entries.filter(e=>e.date.startsWith('2090-'));
    for(const e of testDates)await req('entry',viewer,{action:'delete',id:e.id},privateCalendar);
    const {name:backup}= (await req('backups/create',viewer,{calendarId:privateCalendar})).value;
    const {value:backupFile}=await req('backups/download?name='+backup,viewer);
    assert.equal('shiftBindings' in backupFile.data,false);
    assert.equal('accounts' in backupFile.data,false);
    await req('backups/restore',viewer,{name:backup,currentPassword:'ViewerPassword123',confirm:true});
    assert.equal((await req('data',viewer)).value.account.defaultCalendarId,privateCalendar);
    await req('person',viewer,{action:'delete',id:p.b.id},privateCalendar,409);
    const unknown=await req('person',viewer,{action:'delete-typo',id:p.a.id,name:'不应改名'},privateCalendar,400);
    assert.equal(unknown.value.error,'不支持的人员操作');
    const preview=(await req('person',viewer,{action:'delete-preview',id:p.a.id},privateCalendar)).value;
    assert.equal(preview.person.name,p.a.name);
    await req('person',viewer,{action:'force-delete',id:p.a.id,confirm:true,signature:preview.signature},privateCalendar);
    const shared=(await req('calendars',admin,{action:'create',name:'Shared test',kind:'team',includeSelf:false,members:[{accountId:v.id,role:'edit'}]})).value.calendar.id;
    await seed(shared,admin);
    await req('calendars',viewer,{action:'delete-preview',id:shared},shared,404);
    await req('calendars',viewer,{action:'delete',id:shared,confirm:true},shared,404);
    await req('calendars',admin,{action:'delete',id:'team',confirm:true},'team',409);
    await req('calendars',admin,{action:'delete-preview',id:privateCalendar},'team',404);
    await req('calendars',admin,{action:'share',id:shared,name:'Shared test',members:[{accountId:v.id,role:'view'}]});
    assert.equal((await req('data',viewer,undefined,shared)).value.calendar.canEdit,false);
    await req('entry',viewer,{...multiDates,dates:['2090-01-30']},shared,403);
    await req('preferences',viewer,{defaultCalendarId:shared},shared);
    assert.equal((await req('login','',{username:v.username,password:'ViewerPassword123'})).value.calendar.id,shared);
    await req('calendars',admin,{action:'share',id:shared,name:'Shared test',members:[]});
    const fallback=await req('login','',{username:v.username,password:'ViewerPassword123'});
    assert.equal(fallback.value.calendar.id,'team');
    assert.equal(fallback.value.account.defaultCalendarId,'team');
    await req('calendars',admin,{action:'share',id:shared,name:'Shared test',members:[{accountId:v.id,role:'view'}]});

    await req('preferences',viewer,{defaultCalendarId:shared});
    await req('preferences',admin,{defaultCalendarId:shared});
    const calendarPreview=async(auth,id)=>(await req('calendars',auth,{action:'delete-preview',id})).value;
    const stale=await calendarPreview(admin,shared);
    assert.equal(stale.counts.members,1);
    assert.equal(stale.counts.entries,2);
    const deletion={action:'delete',id:shared,signature:stale.signature};
    await req('calendars',admin,deletion,shared,409);
    await req('note',admin,{date:day,note:'updated after preview'},shared);
    await req('calendars',admin,{...deletion,confirm:true},shared,409);
    const clear={scope:'month',month:day.slice(0,7),sections:['notes']};
    const check=(await req('demo-clear',admin,{...clear,action:'preview'},shared)).value;
    await req('demo-clear',admin,{...clear,action:'clear',confirm:true,signature:check.signature},shared);
    const sharedBackup=(await req('backups/create',admin,{calendarId:shared})).value;
    const current=await calendarPreview(admin,shared);
    assert.equal(current.counts.recovery,1);
    const after=(await req('calendars',admin,{...deletion,confirm:true,signature:current.signature},shared)).value;
    assert.equal(after.calendar.id,'team');
    assert.equal(after.account.defaultCalendarId,'team');
    assert.ok(!after.calendars.some(c=>c.id===shared));
    await req('data',viewer,undefined,shared,404);
    assert.equal((await req('data',viewer)).value.account.defaultCalendarId,'team');
    const stored=JSON.parse(fs.readFileSync(path.join(dir,'schedule.json'),'utf8'));
    assert.ok(!stored.calendarClearRecovery.some(point=>point.calendarId===shared));
    await req('backups/download?name='+sharedBackup.name,admin);
    await req('backups/download?name='+sharedBackup.name,viewer,undefined,'team',404);
    const own=await calendarPreview(viewer,privateCalendar);
    const removed=(await req('calendars',viewer,{action:'delete',id:privateCalendar,confirm:true,signature:own.signature},'team')).value;
    assert.equal(removed.calendar.id,'team');
    assert.ok(!removed.calendars.some(c=>c.id===privateCalendar));
    await req('data',viewer,undefined,privateCalendar,404);
  }finally{
    child.kill();if(child.exitCode===null&&child.signalCode===null)await once(child,'exit');
    fs.rmSync(dir,{recursive:true,force:true});
  }
}
testNavigation().then(testApi).then(()=>console.log('Calendar defaults, manual dates, navigation and API checks passed')).catch(error=>{console.error(error);process.exitCode=1;});
