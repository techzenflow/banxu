const $=s=>document.querySelector(s), esc=(v='')=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const key=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`, from=s=>new Date(s+'T00:00:00'), today=key(new Date()), weekdays=['星期日','星期一','星期二','星期三','星期四','星期五','星期六'];
let data, selected=today, month=from(today), page='calendar', personFilter='', shiftFilter='', view='month', modalHandler, toastTimer, smartMonth='', smartSelection=null, smartPreview=null, activeCalendarId='', calendarSwitchVersion=0, holidayYear=0, holidaySyncMessage='';
let smartRestMode='single',smartMaxWorkDays='auto',smartOptimization='min-cross',smartModeMonth='',smartModeCalendar='';
let smartStrategy='rotation',smartStrategyMonth='',smartStrategyCalendar='',weekendSelection=null,weekendShiftIds={},weekendContext='',weekendStartAnchor={},backupPage=1;
let auditDay='',auditCursors=[],calendarFiltersOpen=false,calendarPreferenceSaving=null;
const person=id=>data.people.find(x=>x.id===id)||{name:'未知人员',department:''}, shift=id=>data.shifts.find(x=>x.id===id)||{name:'未知班次',color:'gray'};
const canManageShiftBindings=()=>!!data?.calendar?.canManage;
const isAdmin=()=>data?.account?.role==='admin';
const isSystemOwner=()=>isAdmin()&&data.account.owner;
const backupCalendars=()=>data?.calendars?.filter(calendar=>calendar.canEdit)??[];
const canManageBackups=()=>isSystemOwner()||backupCalendars().length>0;
const canEditCalendar=()=>data?.calendar!==null&&(data?.calendar?.canEdit??isAdmin());
const roleName=role=>role==='admin'?'管理员':'普通用户';
const time=s=>s.start?`${s.start}–${s.end}${s.end<s.start?'（次日）':''}`:'全天';
const options=(items,chosen,placeholder)=>`${placeholder!==undefined?`<option value="">${placeholder}</option>`:''}${items.map(x=>`<option value="${esc(x.id)}" ${x.id===chosen?'selected':''}>${esc(x.name)}</option>`).join('')}`;
const validMonth=value=>typeof value==='string'&&/^20\d{2}-(0[1-9]|1[0-2])$/.test(value);
const pageTitles={myshifts:'我的班表',calendar:'排班日历',calendars:'我的日历',smart:'智能排班',list:'排班记录',swaps:'换班记录',people:'人员管理',shifts:'班次管理',holidays:'节假日',accounts:'账号管理',settings:'通用',backups:'数据备份',audit:'审计日志'};
const settingsPages=['settings','holidays','accounts','backups','audit'];
const calendarViews=[{id:'month',name:'月视图'},{id:'week',name:'周视图'},{id:'matrix',name:'人员排班表'}];
const validCalendarView=value=>calendarViews.some(option=>option.id===value);
const defaultCalendarView=account=>validCalendarView(account?.defaultCalendarView)?account.defaultCalendarView:'month';
const workspaceKey='banxu:workspace';
const monthLabel=value=>validMonth(value)?`${value.slice(0,4)}年${Number(value.slice(5))}月`:'全部月份';
function monthSelectors(prefix,value,all=false){return `<div class="month-selectors"><div class="month-picker-field"><input type="month" id="${prefix}Month" aria-label="${all?'筛选':'选择'}年月" aria-haspopup="dialog" value="${esc(value)}" min="2000-01" max="2099-12" readonly ${all?'':'required'}><span class="month-picker-value" aria-hidden="true">${monthLabel(value)}</span><button type="button" class="month-picker-trigger" id="${prefix}MonthPicker" aria-label="打开年月选择窗口" title="选择年月"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4M17 3v4M3 10h18M8 14h2M14 14h2M8 17h2M14 17h2"/></svg></button></div>${all?'<button type="button" class="secondary" id="'+prefix+'AllMonths">全部月份</button>':''}</div>`;}
function smartMonthSelectors(){return `<div class="month-control"><button type="button" class="icon" id="smartPrevMonth" aria-label="上个月" title="上个月" ${smartMonth==='2000-01'?'disabled':''}>‹</button>${monthSelectors('smart',smartMonth)}<button type="button" class="icon" id="smartNextMonth" aria-label="下个月" title="下个月" ${smartMonth==='2099-12'?'disabled':''}>›</button></div>`;}
function bindSmartMonthPicker(){bindMonthPicker('smart');for(const [id,offset] of [['smartPrevMonth',-1],['smartNextMonth',1]])$('#'+id).onclick=()=>{const [year,month]=smartMonth.split('-').map(Number),target=key(new Date(year,month-1+offset,1)).slice(0,7);if(!validMonth(target))return;const input=$('#smartMonth');input.value=target;input.dispatchEvent(new Event('change',{bubbles:true}));};}
let monthPickerTarget=null,monthPickerYear=0,monthPickerSelected='';
function monthPickerDraw(){const year=$('#monthPickerYear'),grid=$('#monthPickerGrid');year.value=String(monthPickerYear);$('#monthPickerPrevYear').disabled=monthPickerYear<=2000;$('#monthPickerNextYear').disabled=monthPickerYear>=2099;grid.innerHTML=Array.from({length:12},(_,i)=>{const value=`${monthPickerYear}-${String(i+1).padStart(2,'0')}`;return `<button type="button" class="month-picker-option ${value===monthPickerSelected?'active':''} ${value===today.slice(0,7)?'current':''}" data-picker-month="${value}" aria-pressed="${value===monthPickerSelected}">${i+1}月</button>`;}).join('');}
function openMonthPicker(input){const dialog=$('#monthPickerDialog');if(!input||dialog.open)return;monthPickerTarget=input;monthPickerSelected=validMonth(input.value)?input.value:'';monthPickerYear=Number((monthPickerSelected||today).slice(0,4));monthPickerYear=Math.max(2000,Math.min(2099,monthPickerYear));$('#monthPickerYear').innerHTML=Array.from({length:100},(_,i)=>`<option value="${2000+i}">${2000+i}年</option>`).join('');monthPickerDraw();dialog.showModal();}
function applyMonthPicker(value){if(!validMonth(value))return;const target=monthPickerTarget;monthPickerTarget=null;$('#monthPickerDialog').close();if(!target||target.isConnected===false)return;if(target.value===value)return;target.value=value;target.dispatchEvent(new Event('change',{bubbles:true}));}
function bindMonthPicker(prefix){const input=$(`#${prefix}Month`),trigger=$(`#${prefix}MonthPicker`);if(!input||!trigger)return;input.addEventListener?.('change',()=>{const label=input.nextElementSibling;if(label?.classList.contains('month-picker-value'))label.textContent=monthLabel(input.value);});input.onclick=()=>openMonthPicker(input);input.onkeydown=e=>{if(['Enter',' ','ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();openMonthPicker(input);}};trigger.onclick=()=>openMonthPicker(input);}
$('#monthPickerPrevYear').onclick=()=>{if(monthPickerYear>2000){monthPickerYear--;monthPickerDraw();}};
$('#monthPickerNextYear').onclick=()=>{if(monthPickerYear<2099){monthPickerYear++;monthPickerDraw();}};
$('#monthPickerYear').onchange=e=>{const n=Number(e.target.value);if(Number.isInteger(n)&&n>=2000&&n<=2099){monthPickerYear=n;monthPickerDraw();}};
$('#monthPickerGrid').onclick=e=>{const b=e.target.closest('[data-picker-month]');if(b)applyMonthPicker(b.dataset.pickerMonth);};
$('#monthPickerToday').onclick=()=>applyMonthPicker(today.slice(0,7));
$('#monthPickerCancel').onclick=$('#monthPickerClose').onclick=()=>$('#monthPickerDialog').close();
$('#monthPickerDialog').onclose=()=>{monthPickerTarget=null;};
function statsInPeopleOrder(stats){const order=new Map(data.people.map((p,i)=>[p.id,i]));return stats.slice().sort((a,b)=>(order.get(a.personId)??Infinity)-(order.get(b.personId)??Infinity));}
async function api(path,body,calendarOverride){const scope=calendarOverride??activeCalendarId;const r=await fetch('/api/'+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-Calendar-Id':scope},body:body===undefined?undefined:JSON.stringify(body)});const j=await r.json();if(!r.ok){if(r.status===401&&path!=='login')showLogin();throw Object.assign(new Error(j.error||'请求失败'),{status:r.status});}if(calendarOverride===undefined&&path!=='login'&&path!=='logout'&&scope!==activeCalendarId)throw new Error('日历已切换，请重新查看操作结果');return j;}
function toast(msg){$('#toast').textContent=msg;$('#toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.remove('show'),2600);}
function hideStartup(){const startup=$('#startup');if(startup)startup.hidden=true;}
function showLogin(){stopMyShiftsTimer();closeMobileNavigation(false);closeDayDetailSheet();hideStartup();$('#app').hidden=true;$('#app').classList.add('hidden');$('#login').hidden=false;$('#login').classList.remove('hidden');if($('#monthPickerDialog').open)$('#monthPickerDialog').close();if($('#modal').open)$('#modal').close();if($('#swapDetailDialog').open)$('#swapDetailDialog').close();if($('#calendarStatsDialog').open)$('#calendarStatsDialog').close();data=null;activeCalendarId='';calendarSwitchVersion++;}
function updateAccountHeader(){const a=data.account;$('#app').classList.toggle('viewer-mode',!canEditCalendar());$('#app').classList.toggle('account-viewer',!isAdmin());$('#account').textContent=a.username+' · '+roleName(a.role);$('#accountName').textContent=a.name;$('#accountAvatar').textContent=a.name.slice(0,1)||'用';const select=$('#calendarSelect');select.innerHTML=(data.calendars||[]).map(c=>`<option value="${esc(c.id)}" ${c.id===activeCalendarId?'selected':''}>${esc(c.name)}</option>`).join('');select.value=activeCalendarId;$('#calendarPicker').hidden=!data.calendar||page==='myshifts'||settingsPages.includes(page);$('#calendarScope').textContent=data.calendar?.canManage?(data.calendar.memberCount?'已共享':'仅自己'):canEditCalendar()?'可编辑':'只读';$('#calendarScope').className='scope-badge '+(data.calendar?.kind==='private'?'green':'blue');}
function adoptCalendar(d){data=d;activeCalendarId=d.calendar?.id||'';smartSelection=null;smartPreview=null;smartMonth='';personFilter='';shiftFilter='';selected=today;month=from(today);view=defaultCalendarView(d.account);calendarFiltersOpen=false;updateAccountHeader();try{localStorage.setItem('calendar:'+d.account.id,activeCalendarId);}catch{}}
async function switchCalendar(id,stayOnList=false){if(!data||id===activeCalendarId)return;const version=++calendarSwitchVersion,select=$('#calendarSelect');select.disabled=true;try{const next=await api('data',undefined,id);if(version!==calendarSwitchVersion)return;adoptCalendar(next);go(stayOnList?'calendars':'calendar');toast('已切换至 '+next.calendar.name);}catch(error){if(version===calendarSwitchVersion&&data){select.value=activeCalendarId;toast(error.message);}}finally{if(version===calendarSwitchVersion)select.disabled=false;}}
function readWorkspace(){
  try{return JSON.parse(sessionStorage.getItem(workspaceKey))||{};}catch{return {};}
}
function saveWorkspace(){
  try{sessionStorage.setItem(workspaceKey,JSON.stringify({accountId:data.account.id,calendarId:activeCalendarId,page,selected,view,personFilter,shiftFilter}));}catch{}
}
function preferredCalendar(accountId){
  try{return localStorage.getItem('calendar:'+accountId)||'';}catch{return '';}
}
async function showApp(d,saved={}){
  const sameAccount=saved.accountId===d.account.id;
  const preferred=sameAccount?(saved.calendarId||d.account.defaultCalendarId||''):(d.account.defaultCalendarId||preferredCalendar(d.account.id));
  if(preferred!==d.calendar?.id&&d.calendars?.some(c=>c.id===preferred)){
    try{d=await api('data',undefined,preferred);}catch(error){if(error.status!==404)throw error;}
  }
  adoptCalendar(d);
  if(sameAccount&&saved.calendarId===activeCalendarId){
    const date=typeof saved.selected==='string'&&/^20\d\d-\d\d-\d\d$/.test(saved.selected)?from(saved.selected):null;
    if(date&&Number.isFinite(date.getTime())&&key(date)===saved.selected){selected=saved.selected;month=date;}
    if(validCalendarView(saved.view))view=saved.view;
    if(data.people.some(p=>p.id===saved.personFilter))personFilter=saved.personFilter;
    if(scheduleShifts().some(s=>s.id===saved.shiftFilter))shiftFilter=saved.shiftFilter;
  }
  const target=sameAccount&&Object.hasOwn(pageTitles,saved.page)&&!pageAccessError(saved.page)?saved.page:'calendar';
  page='calendar';
  $('#calendarSelect').disabled=false;
  $('#todayLabel').textContent=new Date().toLocaleDateString('zh-CN',{year:'numeric',month:'long',day:'numeric',weekday:'long'});
  go(target);
  $('#login').hidden=true;
  $('#login').classList.add('hidden');
  $('#app').hidden=false;
  $('#app').classList.remove('hidden');
  hideStartup();
  await openInviteLink();
}
async function restoreWorkspace(){
  if(inviteFromUrl())$('#loginForm .eyebrow').textContent='登录后确认日历邀请';
  const saved=readWorkspace();
  const calendarId=typeof saved.calendarId==='string'&&(saved.calendarId==='team'||/^[0-9a-f-]{36}$/i.test(saved.calendarId))?saved.calendarId:'';
  try{
    let d;
    try{d=await api('data',undefined,calendarId);}catch(error){
      if(error.status!==404||!calendarId)throw error;
      d=await api('data',undefined,'');
      if(saved.accountId===d.account.id){saved.calendarId=d.calendar?.id||'';saved.selected=null;saved.view=null;saved.personFilter='';saved.shiftFilter='';}
    }
    await showApp(d,saved);
  }catch(error){
    if(error.status===401)return;
    $('#startup')?.classList.add('startup-failed');
    const message=$('#startupMessage');
    if(message)message.textContent='暂时无法加载班序，请重新加载。';
  }
}
$('#loginForm').addEventListener('submit',async e=>{e.preventDefault();$('#loginError').textContent='';try{await showApp(await api('login',Object.fromEntries(new FormData(e.target))));e.target.reset();}catch(err){$('#loginError').textContent=err.message;}});
$('#logout').onclick=async()=>{try{await api('logout',{});}finally{try{sessionStorage.removeItem(workspaceKey);}catch{}showLogin();}};
$('#quickAdd').onclick=()=>entryDialog(null,selected);
$('#calendarSelect').onchange=e=>switchCalendar(e.target.value,page==='calendars');
const mobileNavToggle=$('#mobileNavToggle');
const mobileNavigation=$('#mobileNavigation');
const sidebar=$('#app .sidebar');
const mobileLayout=typeof window==='undefined'?null:window.matchMedia('(max-width:600px)');

function closeMobileNavigation(returnFocus=true){
  if(!mobileNavigation?.open)return;
  mobileNavigation.close();
  $('#app').prepend(sidebar);
  mobileNavToggle.setAttribute('aria-expanded','false');
  if(returnFocus&&mobileLayout?.matches&&!$('#app').hidden)mobileNavToggle.focus();
}

if(mobileNavToggle&&mobileNavigation&&sidebar){
  const closeButton=$('#mobileNavClose');
  mobileNavToggle.onclick=()=>{
    if(!mobileLayout?.matches||mobileNavigation.open)return;
    mobileNavigation.append(sidebar);
    mobileNavigation.showModal();
    mobileNavToggle.setAttribute('aria-expanded','true');
    closeButton.focus();
  };
  closeButton.onclick=()=>closeMobileNavigation();
  mobileNavigation.oncancel=event=>{
    event.preventDefault();
    closeMobileNavigation();
  };
  mobileNavigation.onclick=event=>{
    if(event.target===mobileNavigation)closeMobileNavigation();
  };
  mobileLayout?.addEventListener('change',event=>{
    if(!event.matches)closeMobileNavigation(false);
  });
}

document.querySelectorAll('[data-page]').forEach(button=>button.onclick=()=>{
  closeMobileNavigation();
  go(button.dataset.page);
});
let dayDetailPlacement=null;
function focusCalendarDay(){
 document.querySelector('[data-day="'+selected+'"]')?.focus({preventScroll:true});
}
function openDayDetailSheet(){
 const dialog=$('#dayDetailDialog'),panel=$('.calendar-page #detail');
 if((!mobileLayout?.matches&&view!=='matrix')||!dialog||dialog.open||!panel)return;
 dayDetailPlacement={panel,home:panel.parentElement};
 $('#dayDetailSlot').append(panel);
 dialog.showModal();
 dialog.scrollTop=0;
 $('#dayDetailClose')?.focus({preventScroll:true});
}
function closeDayDetailSheet(restoreFocus=false){
 const placement=dayDetailPlacement;
 if(!placement)return;
 dayDetailPlacement=null;
 const dialog=$('#dayDetailDialog');
 if(dialog.open)dialog.close();
 if(placement.home.isConnected)placement.home.append(placement.panel);
 else placement.panel.remove();
 if(restoreFocus&&page==='calendar')focusCalendarDay();
}
const dayDetailDialog=$('#dayDetailDialog');
if(dayDetailDialog){
 dayDetailDialog.oncancel=e=>{e.preventDefault();closeDayDetailSheet(true);};
 dayDetailDialog.onclick=e=>{
   if(e.target!==dayDetailDialog)return;
   const rect=dayDetailDialog.getBoundingClientRect();
   if(e.clientX<rect.left||e.clientX>=rect.right||e.clientY<rect.top||e.clientY>=rect.bottom)closeDayDetailSheet(true);
 };
 dayDetailDialog.onclose=()=>{if(!dayDetailDialog.open)closeDayDetailSheet(true);};
 mobileLayout?.addEventListener('change',e=>{if(!e.matches)closeDayDetailSheet(true);});
}
function pageAccessError(p){
  if(p==='audit'&&!isSystemOwner())return '仅系统所有者可访问';
  if((p==='accounts'&&!isAdmin())||(!canEditCalendar()&&['smart','people','shifts'].includes(p)))return '当前日历只有查看权限';
  return '';
}
function go(p){
  closeDayDetailSheet();
  if(data.calendar===null&&['calendar','smart','list','swaps','people','shifts'].includes(p))p='calendars';
  const accessError=pageAccessError(p);
  if(accessError){toast(accessError);return;}
  if(p!=='myshifts')stopMyShiftsTimer();
  if(p==='smart'&&page!=='smart'){smartMonth=key(month).slice(0,7);smartPreview=null;}
  if(p==='holidays'&&page!=='holidays'){holidayYear=Math.max(2025,Math.min(2099,month.getFullYear()));holidaySyncMessage='';}
  if(p==='backups'&&page!=='backups')backupPage=1;
  if(p==='audit'&&page!=='audit'){auditDay='';auditCursors=[];}
  page=p;
  const inSettings=settingsPages.includes(p);
  $('#appHeader').classList.toggle('settings-header',inSettings);
  $('#appHeader').classList.toggle('my-shifts-header',p==='myshifts');
  $('#calendarPicker').hidden=!data.calendar||p==='myshifts'||inSettings;
  $('#headerActions').hidden=inSettings||p==='myshifts';
  const settingsNav=$('#settingsNav');
  if(settingsNav)settingsNav.hidden=!inSettings;
  const auditNav=$('#settingsAuditNav');
  if(auditNav)auditNav.hidden=!isSystemOwner();
  const settingsEntry=$('#settingsEntry');
  document.querySelectorAll('[data-page]').forEach(button=>{
    const entry=button===settingsEntry;
    const current=entry?inSettings:button.dataset.page===p;
    button.classList.toggle('active',current);
    if(current)button.setAttribute('aria-current',entry?'location':'page');
    else button.removeAttribute('aria-current');
  });
  $('#breadcrumbRoot').textContent=inSettings?'设置':'工作台';
  $('#breadcrumb').textContent=pageTitles[p];
  render();
}
function shiftCardLine(entry,withDate=false,day=''){
  const clock=entry.start?`${entry.start}–${entry.end}${entry.overnight?'（次日）':''}`:(entry.rest?'':'全天');
  const date=from(entry.date),when=`${date.getMonth()+1}月${date.getDate()}日 · ${weekdays[date.getDay()]}`;
  const status=entry.ongoing?'进行中':entry.date<day?'昨夜跨日':'';
  return `<li class="my-shift-line"><div class="my-shift-line-title"><strong>${esc(entry.shift)}</strong>${status?`<span class="badge ${entry.ongoing?'green':'gray'}">${status}</span>`:''}</div><div class="my-shift-meta">${[withDate?when:'',clock,entry.calendarName].filter(Boolean).map(v=>`<span>${esc(v)}</span>`).join('')}</div>${entry.note?`<p class="my-shift-note">${esc(entry.note)}</p>`:''}</li>`;
}
const shiftCardList=(items,opts={})=>`<ul class="my-shift-list">${items.map(entry=>shiftCardLine(entry,opts.withDate,opts.day)).join('')}</ul>`;
let myShiftsTimer=null;
function stopMyShiftsTimer(){
  if(myShiftsTimer!==null)clearTimeout(myShiftsTimer);
  myShiftsTimer=null;
}
function myShiftsPage(){
  stopMyShiftsTimer();
  const accountId=data.account.id;
  $('#content').innerHTML=heading('我的班表','只显示与你绑定的排班，汇总所有仍有访问权限的日历。','<button type="button" class="secondary" id="refreshMyShifts">刷新班表</button>')+
    '<div id="myShiftsResult" aria-busy="true"><p class="empty" role="status">正在读取班表…</p></div><p id="myShiftsRefreshStatus" class="my-shift-source" role="status" hidden></p>';
  const output=$('#myShiftsResult'),refresh=$('#refreshMyShifts'),status=$('#myShiftsRefreshStatus');
  const isCurrent=()=>output.isConnected&&page==='myshifts'&&data?.account.id===accountId;
  let hasResult=false;
  function schedule(at){
    if(!isCurrent()||document.visibilityState==='hidden')return;
    stopMyShiftsTimer();
    const target=Date.parse(at),local=new Date();
    // The server returns a wall-clock timestamp; parse it in this device's timezone.
    const nowWall=key(local)+'T'+String(local.getHours()).padStart(2,'0')+':'+String(local.getMinutes()).padStart(2,'0');
    const remaining=target-local.getTime();
    // A repeated DST hour can map a future wall time to an already elapsed instant.
    const delay=!Number.isFinite(target)||(remaining<=0&&at>nowWall)?60000:Math.max(250,remaining+100);
    myShiftsTimer=setTimeout(()=>{
      myShiftsTimer=null;
      if(isCurrent()&&document.visibilityState!=='hidden')load();
    },delay);
  }
  async function load(){
    if(!isCurrent()||refresh.disabled)return;
    stopMyShiftsTimer();
    refresh.disabled=true;output.setAttribute('aria-busy','true');
    const local=new Date(),query=new URLSearchParams({day:key(local),time:`${String(local.getHours()).padStart(2,'0')}:${String(local.getMinutes()).padStart(2,'0')}`});
    try{
      const model=await api('my-shifts?'+query,undefined,'');
      if(!isCurrent())return;
      hasResult=true;status.hidden=true;
      if(!model.calendars.length){
        output.innerHTML=`<section class="settings-panel my-shift-empty"><h2>还未绑定排班人员</h2><p>请切换到自己管理的日历，在「我的日历」绑定。</p><button type="button" class="secondary" id="myShiftSettings">我的日历</button></section>`;
        $('#myShiftSettings').onclick=()=>go('calendars');
        return;
      }
      output.innerHTML=`<div class="my-shift-summary">
        <section class="settings-panel" aria-labelledby="myShiftToday"><h2 id="myShiftToday">今天</h2>${model.today.length?shiftCardList(model.today,{day:model.day}):'<p class="my-shift-placeholder">今天没有排班记录</p>'}</section>
        <section class="settings-panel" aria-labelledby="myShiftNext"><h2 id="myShiftNext">下次上班</h2>${model.next.length?shiftCardList(model.next,{withDate:true}):'<p class="my-shift-placeholder">暂无已安排的后续班次</p>'}</section>
      </div>
      <section class="settings-panel my-shift-week" aria-labelledby="myShiftWeek">
        <h2 id="myShiftWeek">本周班次</h2><ul class="my-shift-week-list">${model.week.map(row=>{
          const d=from(row.date),isToday=row.date===model.day;
          return `<li class="my-shift-day${isToday?' my-shift-current':''}" ${isToday?'aria-current="date"':''}><div class="my-shift-date"><strong>${d.getMonth()+1}月${d.getDate()}日</strong><span>${weekdays[d.getDay()]}${isToday?' · 今天':''}</span></div><div>${row.shifts.length?shiftCardList(row.shifts):'<p class="my-shift-placeholder">未排班</p>'}</div></li>`;
        }).join('')}</ul>
      </section>
      <p class="my-shift-source">已绑定：${model.calendars.map(c=>esc(c.name+' · '+c.personName)).join('；')}。按设备本地日期和时间查看；本周按班次开始日期列出。</p>`;
      schedule(model.refreshAt);
    }catch(error){
      if(!isCurrent())return;
      if(hasResult){status.textContent='暂时无法更新，仍显示上次读取的班表。可以点「刷新班表」重试。';status.hidden=false;}
      else output.innerHTML=`<p class="empty" role="alert">${esc(error.message)}。可以点「刷新班表」重试。</p>`;
      schedule();
    }finally{refresh.disabled=false;output.setAttribute('aria-busy','false');}
  }
  refresh.onclick=load;
  load();
}
document.addEventListener?.('visibilitychange',()=>{
  if(document.visibilityState==='hidden')stopMyShiftsTimer();
  else if(document.visibilityState==='visible'&&page==='myshifts'&&data)$('#refreshMyShifts')?.click();
});
async function shiftBindingDialog(){
  const calendar=activeCalendarId,calendarName=data.calendar.name,account=data.account.id,people=data.people;
  const chooser=rows=>options(rows.map(a=>({...a,name:`${a.name}（${a.username}）${a.active?'':' · 已停用'}${people.some(p=>p.id===a.personId)?' · 已绑定':''}`})),rows.some(a=>a.id===account)?account:undefined);
  let rows=[];
  modal('绑定排班人员',`<p class="hint">当前日历：<strong>${esc(calendarName)}</strong>。每个账号在此日历只能绑定一名人员。绑定不改变查看或编辑权限，也不会修改排班。</p>
    <label>登录账号<select name="accountId" id="shiftBindingAccount" required disabled></select></label>
    <label>对应排班人员<select name="personId" id="shiftBindingPerson" disabled></select></label>
    <p class="hint" id="shiftBindingHint" role="status">正在读取账号…</p>`,async b=>{
    const target=rows.find(a=>a.id===b.accountId);
    if(!target||activeCalendarId!==calendar||data?.account.id!==account)throw Error('日历或账号已切换，请重新打开窗口');
    data=await api('shift-bindings',{accountId:target.id,personId:b.personId||null,previous:target.personId});
  });
  const accountSelect=$('#shiftBindingAccount'),personSelect=$('#shiftBindingPerson'),hint=$('#shiftBindingHint'),submit=$('#modalForm button[type=submit]');
  submit.disabled=true;
  function updatePeople(){
    const target=rows.find(a=>a.id===accountSelect.value);
    if(!target)return;
    const used=new Set(rows.filter(a=>a.id!==target.id).map(a=>a.personId));
    const eligible=people.filter(p=>target.active?!used.has(p.id):target.personId===p.id);
    const label=p=>p.department?`${p.name} · ${p.department}`:p.name;
    const counts=new Map();for(const p of people)counts.set(label(p),(counts.get(label(p))||0)+1);
    personSelect.innerHTML=options(eligible.map(p=>({...p,name:label(p)+(counts.get(label(p))>1?`（编号 ${p.id.slice(-8)}）`:'')})),target.personId,'不绑定');
    personSelect.disabled=false;
    hint.textContent=!target.active?'账号已停用，只能取消绑定。':!people.length?'请先在此日历添加排班人员。':'选择「不绑定」可取消绑定。已绑定其他账号的人员不会出现在列表中。';
    submit.disabled=(personSelect.value||null)===target.personId;
  }
  accountSelect.onchange=updatePeople;
  personSelect.onchange=()=>{
    const target=rows.find(a=>a.id===accountSelect.value);
    submit.disabled=!target||(personSelect.value||null)===target.personId;
  };
  try{
    const response=await api('shift-bindings',undefined,calendar);
    if(!accountSelect.isConnected||!$('#modal').open||activeCalendarId!==calendar)return;
    rows=response.accounts;accountSelect.innerHTML=chooser(rows);accountSelect.disabled=!rows.length;updatePeople();
  }catch(error){if(hint.isConnected)hint.textContent=error.message;}
}
function heading(title,desc,action=''){return `<div class="page-heading"><div><h1>${title}</h1><p>${desc}</p></div>${action}</div>`;}
function card(label,num,sub,icon,color){return `<div class="card"><div><div class="label">${label}</div><strong>${num}</strong><div class="sub">${sub}</div></div><div class="stat-icon ${color}">${icon}</div></div>`;}
// Only display, print and export combine these rows. Scheduling and swaps use data.entries.
const overtimeShift={id:'@overtime',name:'加班',color:'orange'};
const scheduleShifts=()=>data.overtime?.length?[...data.shifts,overtimeShift]:data.shifts;
const scheduleRows=()=>data.overtime?.length?[...data.entries,...data.overtime.map(e=>({...e,shiftId:overtimeShift.id}))]:data.entries;
const isOvertime=e=>e.shiftId===overtimeShift.id;
const recordShift=e=>isOvertime(e)?{...overtimeShift,start:e.start,end:e.end}:shift(e.shiftId);
const rowTarget=e=>`data-${isOvertime(e)?'overtime':'entry'}="${esc(e.id)}"`;
function dayDistance(date,base=key(new Date())){
  const days=(Date.parse(date)-Date.parse(base))/86400000;
  return days===0?'今天':days>0?`还有 ${days} 天`:`${-days} 天前`;
}
function overtimeDuration({start,end}){
  if(!start||!end||start===end)return '';
  const minutes=t=>Number(t.slice(0,2))*60+Number(t.slice(3));
  const duration=(minutes(end)-minutes(start)+1440)%1440;
  return [duration>=60?Math.floor(duration/60)+' 小时':'',duration%60?duration%60+' 分钟':''].filter(Boolean).join(' ');
}
const matches=e=>(!personFilter||e.personId===personFilter)&&(!shiftFilter||e.shiftId===shiftFilter);
function byShiftOrder(a,b){
  if(isOvertime(a)||isOvertime(b)){
    if(isOvertime(a)&&isOvertime(b))return (a.start||'').localeCompare(b.start||'');
    return isOvertime(a)?-1:1;
  }
  return data.shifts.findIndex(s=>s.id===a.shiftId)-data.shifts.findIndex(s=>s.id===b.shiftId);
}
const HOLIDAY_TYPES={legal:{mark:'节',label:'法定节假日'},holiday:{mark:'休',label:'放假／调休'},work:{mark:'班',label:'调休补班'}};
function holidayInfo(date){return data.holidays?.[date]||null;}
function holidayMarker(date,showName=true){const h=holidayInfo(date),type=h&&HOLIDAY_TYPES[h.type];if(!type)return '';return `<span class="holiday-marker holiday-${h.type}" title="${esc(h.name+' · '+type.label)}"><b aria-label="${type.label}">${type.mark}</b>${showName?`<span>${esc(h.name)}</span>`:''}</span>`;}
function holidayLegend(){return Object.entries(HOLIDAY_TYPES).map(([type,t])=>`<span class="holiday-legend holiday-${type}"><b>${t.mark}</b>${t.label}</span>`).join('');}
function holidayDetail(date){const h=holidayInfo(date),type=h&&HOLIDAY_TYPES[h.type];return type?`<div class="holiday-detail holiday-${h.type}"><div class="holiday-detail-head"><b class="holiday-symbol">${type.mark}</b><div><strong>${esc(h.name)}</strong><small>${type.label}</small></div></div><p>国家节假日标识，不改变本日的实际排班。</p></div>`:'';}
const swapIndexes=new WeakMap();
const slotKey=e=>JSON.stringify([e.id,e.date,e.shiftId]);
function swapHistory(e){
  if(isOvertime(e))return [];
  const swaps=data.swaps;if(!swaps?.length)return [];
  let index=swapIndexes.get(swaps);
  // Fetching data after a change gives a new swaps array, and therefore a new index.
  if(!index){
    index=new Map();
    for(const record of swaps){
      const seen=new Set();
      for(const [i,after] of record.after.entries()){
        const key=slotKey(after);if(seen.has(key))continue;
        seen.add(key);
        if(!index.has(key))index.set(key,[]);
        index.get(key).push({record,before:record.before[i],after});
      }
    }
    swapIndexes.set(swaps,index);
  }
  const history=index.get(slotKey(e));
  return history?.at(-1)?.after.personId===e.personId?history||[]:[];
}
function latestSwap(e){return swapHistory(e).at(-1);}
function swapLabel(record){return record.type==='exchange'?'已换班':'已替班';}
// The first original slot is the source selected when the swap was saved.
function swapSourceName(record){return record.before?.[0]?.personName||'';}
function swapSourceText(record){const name=swapSourceName(record);return name?`发起方：${name}`:'';}
function swapMark(){return '<span class="swap-mark" aria-label="已换班">⇄</span>';}
function calendarChip(e,compact=false){
  const p=person(e.personId),s=recordShift(e),change=latestSwap(e),label=`${p.name} · ${s.name}`;
  const hint=[label,isOvertime(e)?time(s):'',change?'点击查看换班详情':e.note?'点击查看备注':''].filter(Boolean).join(' · ');
  return `<button class="chip ${s.color}${compact?' smart-name-chip':''}" ${rowTarget(e)} ${change?'data-view-swap="true"':''} title="${esc(hint)}"><span class="chip-name">${esc(compact?p.name:label)}</span>${change?swapMark():''}</button>`;
}
const defaultMobileRosterLimit=3;
const mobileRosterLimits=[1,2,3,4,5];
const mobileRosterLimitOptions=mobileRosterLimits.map(n=>({id:String(n),name:n+' 人'+(n===defaultMobileRosterLimit?'（默认）':'')}));
const desktopRosterOptions=[{id:'all',name:'全部（默认）'},...Array.from({length:30},(_,i)=>({id:String(i+1),name:(i+1)+' 人'}))];
const mobileRosterLimit=account=>mobileRosterLimits.includes(account?.mobileRosterLimit)?account.mobileRosterLimit:defaultMobileRosterLimit;
function visibleRosterPeople(entries,limit){
  const distinct=[...new Set(entries.map(entry=>entry.personId))];
  return {shown:new Set(distinct.slice(0,limit)),more:Math.max(0,distinct.length-limit)};
}
function mobileDayRoster(entries,limit=defaultMobileRosterLimit){
 const {shown,more}=visibleRosterPeople(entries,limit);
 const names=[...shown].map(id=>esc(person(id).name));
 return names.length?'<div class="mobile-day-roster" hidden aria-hidden="true">'+names.map(name=>'<span class="mobile-day-name">'+name+'</span>').join('')+
   (more?'<span class="mobile-day-more">+'+more+'</span>':'')+'</div>':'';
}
function calendarDayGroups(date,entries,limit=null){
 const meta=data.smartMonths?.[date.slice(0,7)],shiftIds=meta?.roleShiftIds||{},isWeekend=[0,6].includes(from(date).getDay()),groups=new Map();
 for(const entry of entries){if(!groups.has(entry.shiftId))groups.set(entry.shiftId,[]);groups.get(entry.shiftId).push(entry);}
 const cap=limit!==null?visibleRosterPeople(entries,limit):null;
 const roleNames={'白班':'white','夜班':'night','休息':'rest','正常班':'work','周末值班':'duty'};
 return [...groups].sort(([a],[b])=>byShiftOrder({shiftId:a},{shiftId:b})).map(([id,group])=>{const visible=cap?group.filter(entry=>cap.shown.has(entry.personId)):group;if(!visible.length)return '';const s=id===overtimeShift.id?overtimeShift:shift(id),roles=Object.keys(shiftIds).filter(r=>shiftIds[r]===id);const role=roles.length>1&&roles.includes('work')&&roles.includes('duty')?(isWeekend?'duty':'work'):roles[0]||s.rotationRole||roleNames[s.name]||'';return `<div class="smart-day-group${role?' role-'+esc(role):''} ${esc(s.color||'gray')}"><div class="smart-day-head"><b>${esc(s.name)}</b><span>${group.length}${id===overtimeShift.id?'次':'人'}</span></div><div class="smart-day-names">${visible.map(e=>calendarChip(e,true)).join('')}</div></div>`;}).join('')+(cap?.more?'<div class="desktop-day-more" title="点击日期查看完整排班">+'+cap.more+' 人</div>':'');
}
function swapTimeline(history){
  if(history.length<2)return '';
  return `<section class="swap-timeline" aria-label="同一班次的换班接续">
    <h3>同一班次的接班顺序</h3>
    <p class="swap-history-count">共 ${history.length} 次调整，按发生顺序排列</p>
    <ol>${history.map(({before,after},index)=>{
      const previous=history[index-1]?.after;
      const disconnected=previous&&previous.personId!==before.personId;
      const current=index===history.length-1;
      return `<li class="swap-timeline-step${disconnected?' swap-timeline-gap':''}">
        <span class="swap-timeline-number" aria-hidden="true">${index+1}</span>
        <div>
          ${disconnected?'<p class="swap-timeline-gap-note">与上一条未能接续，期间可能还有其他调整</p>':''}
          <div class="swap-timeline-people"><b>${esc(before.personName)}</b><span aria-label="交给">→</span><b>${esc(after.personName)}</b>${current?'<span class="badge green">当前值班</span>':''}</div>
        </div>
      </li>`;
    }).join('')}</ol>
  </section>`;
}
function swapDetails(e,editable=false){const history=swapHistory(e);if(!history.length)return '';return `<div class="swap-records">${swapTimeline(history)}${history.slice().reverse().map(({record},index)=>`<section class="swap-record"><div class="swap-record-head"><div class="swap-record-label">${history.length>1?`<span class="swap-record-step">第 ${history.length-index} 次</span>`:''}<span class="change-status">${record.type==='exchange'?'互换班次':'替班'}</span></div><small>${esc(new Date(record.createdAt).toLocaleString('zh-CN',{hour12:false}))}</small></div>${swapSourceText(record)?`<p class="swap-source-banner">${esc(swapSourceText(record))}</p>`:''}<div class="swap-record-caption">${record.type==='exchange'?'双方交换的班次':'被接替的班次'}</div>${record.before.map((before,i)=>{const after=record.after[i];return `<div class="swap-slot"><div class="swap-slot-time">${esc(before.date)} · ${esc(before.shiftName)} <span>${esc(time(before))}</span></div><div class="swap-slot-people"><div><small>原排班</small><b>${esc(before.personName)}</b></div><span class="swap-slot-arrow">→</span><div><small>调整后</small><b>${esc(after.personName)}</b></div></div>${before.note?`<p class="swap-slot-note">原班次备注：${esc(before.note)}</p>`:''}</div>`;}).join('')}<div class="swap-record-reason"><b>换班备注</b><p>${esc(record.reason||'无备注')}</p>${editable?`<button type="button" class="text-button" data-edit-swap="${esc(record.id)}">修改备注</button>`:''}</div><small class="swap-operator">操作人：${esc(record.operator||'未记录')}</small></section>`).join('')}</div>`;}
function showSwapDetails(e){closeDayDetailSheet(true);const dialog=$('#swapDetailDialog'),hasSwap=!!latestSwap(e),editable=canEditCalendar();$('#swapDetailTitle').textContent=hasSwap?'换班详情':'排班详情';$('#swapDetailBody').innerHTML=`<div class="swap-current"><b>${esc(person(e.personId).name)} · ${esc(shift(e.shiftId).name)}</b><span>${esc(e.date)} · ${esc(time(shift(e.shiftId)))}</span></div>${swapDetails(e,editable)}<div class="swap-current-note"><b>当前排班备注</b><p>${esc(e.note||'暂无备注')}</p></div>${data.notes[e.date]?`<div class="swap-current-note"><b>日期备注</b><p>${esc(data.notes[e.date])}</p></div>`:''}`;$('#swapDetailClose').onclick=$('#swapDetailDone').onclick=()=>dialog.close();const again=$('#swapDetailAgain');
 $('#swapDetailBody').onclick=event=>{
   const button=event.target.closest('[data-edit-swap]');
   if(button)editSwapReason(button.dataset.editSwap,()=>dialog.close());
 };
 $('#swapDetailEdit').classList.toggle('hidden',!editable);
 $('#swapDetailEdit').onclick=()=>{dialog.close();entryDialog(e);};
 again.classList.toggle('hidden',!editable||!hasSwap);
 again.onclick=()=>{
   if(!canEditCalendar())return;
   const current=data.entries.find(entry=>entry.id===e.id);
   if(!current){toast('这条排班已不存在，请刷新后重试');return;}
   dialog.close();
   swapDialog(current.id);
 };
 dialog.showModal();}
function swapPairsByDate(records){
  const byDate=new Map();
  for(const [index,record] of records.entries()){
    const dates=[...new Set([...record.before,...record.after].map(slot=>slot.date))].sort();
    for(const date of dates){
      if(!byDate.has(date))byDate.set(date,[]);
      byDate.get(date).push({number:index+1,dates});
    }
  }
  return byDate;
}
function nearestSwapFirst(items,date,relatedDates){
  const origin=Date.parse(date);
  const distance=item=>{
    const others=relatedDates(item).filter(day=>day!==date);
    return others.length?Math.min(...others.map(day=>Math.abs(Date.parse(day)-origin))):0;
  };
  // Records are stored in creation order. Break ties with the latest first.
  return items.slice().reverse().sort((a,b)=>distance(a)-distance(b));
}
function daySwapBadge(pairs=[],date,compact=false){
  let badges=nearestSwapFirst(pairs,date,pair=>pair.dates).map(pair=>({...pair,count:1}));
  if(compact){
    const groups=new Map();
    for(const badge of badges){
      const related=badge.dates.join('|'),previous=groups.get(related);
      if(previous)previous.count++;
      else groups.set(related,badge);
    }
    badges=[...groups.values()];
  }
  return badges.map(({number,dates,count})=>{
    const others=dates.filter(day=>day!==date);
    const label=others.map(day=>day.slice(0,7)===date.slice(0,7)?Number(day.slice(-2))+'日':Number(day.slice(5,7))+'/'+Number(day.slice(-2))).join('、')||'当天';
    const hint=`换班：${dates.join(' ↔ ')}${count>1?`，共 ${count} 条`:''}`;
    return `<span class="day-swap-badge swap-pair-${(number-1)%4}" title="${esc(hint)}" aria-label="${esc(hint)}">⇄ ${esc(label)}${count>1?' ×'+count:''}</span>`;
  }).join('');
}
function personSwapChanges(records,personId,shiftId=''){
  const byDate=new Map();
  if(!personId)return byDate;
  for(const record of records){
    const before=record.before.filter(slot=>slot.personId===personId);
    const after=record.after.filter(slot=>slot.personId===personId);
    const involved=[...before,...after];
    if(shiftId&&!involved.some(slot=>slot.shiftId===shiftId))continue;
    for(const date of new Set(involved.map(slot=>slot.date))){
      if(!byDate.has(date))byDate.set(date,[]);
      byDate.get(date).push({before,after});
    }
  }
  return byDate;
}
function personSwapComparison(changes,date){
  if(!changes?.length)return '';
  const describe=slots=>slots.map(slot=>{
    const prefix=slot.date===date?'':(slot.date.slice(0,4)===date.slice(0,4)
      ?Number(slot.date.slice(5,7))+'/'+Number(slot.date.slice(-2)):slot.date)+' ';
    return prefix+slot.shiftName;
  }).join('、')||'—';
  return `<div class="person-swap-comparisons" aria-label="该人员的换班记录">${nearestSwapFirst(changes,date,change=>[...change.before,...change.after].map(slot=>slot.date)).map(({before,after})=>`<div class="person-swap-comparison">
    <span><b>换前</b> ${esc(describe(before))}</span>
    <span><b>换后</b> ${esc(describe(after))}</span>
  </div>`).join('')}</div>`;
}
function calendarMatrix(prefix,printing=false,swapPairs=swapPairsByDate(data.swaps||[]),personChanges=personSwapChanges(data.swaps||[],personFilter,shiftFilter)){
 const count=new Date(Number(prefix.slice(0,4)),Number(prefix.slice(5)),0).getDate(),dates=Array.from({length:count},(_,i)=>prefix+'-'+String(i+1).padStart(2,'0')),people=data.people.filter(p=>!personFilter||p.id===personFilter),shifts=scheduleShifts().filter(s=>!shiftFilter||s.id===shiftFilter),entries=scheduleRows().filter(e=>e.date.startsWith(prefix+'-')&&matches(e)),slots=new Map(),totals=new Map();
 for(const e of entries){const k=e.personId+'|'+e.date;if(!slots.has(k))slots.set(k,[]);slots.get(k).push(e);const t=e.date+'|'+e.shiftId;totals.set(t,(totals.get(t)||0)+1);}
 const labels={'加班':'加','正常班':'上','周末值班':'值','白班':'白','夜班':'夜','休息':'休','早班':'早','中班':'中','晚班':'晚'},abbr=s=>labels[s.name]||s.name;
 const cell=e=>{const s=recordShift(e),changed=latestSwap(e),label=esc(abbr(s)),hint=esc(e.date+' · '+person(e.personId).name+' · '+s.name+(isOvertime(e)?' '+time(s):'')+(e.note?' · '+e.note:''));return printing?`<span class="matrix-shift ${esc(s.color)}">${label}${changed?' ⇄':''}${e.note?' ◆':''}</span>`:`<button class="matrix-shift ${esc(s.color)}" ${rowTarget(e)} ${changed?'data-view-swap="true"':''} title="${hint}">${label}${changed?swapMark():''}${e.note?'<span class="matrix-note">◆</span>':''}</button>`;};
 const rows=people.map(p=>{const counts=new Map();let attendance=0;const cells=dates.map(date=>{const list=(slots.get(p.id+'|'+date)||[]).sort(byShiftOrder);if(list.some(e=>recordShift(e).start))attendance++;for(const e of list)counts.set(e.shiftId,(counts.get(e.shiftId)||0)+1);return `<td class="matrix-date${date===today?' matrix-today':''}">${list.length?list.map(cell).join(''):'<span class="matrix-blank">—</span>'}${!printing?personSwapComparison(personChanges.get(date),date):''}</td>`;}).join('');return `<tr><th scope="row" class="sticky-name">${esc(p.name)}</th>${cells}${shifts.map(s=>`<td class="matrix-count">${counts.get(s.id)||0}</td>`).join('')}<td class="matrix-count matrix-attendance">${attendance}</td></tr>`;}).join('');
 const foot=shifts.map(s=>`<tr class="matrix-total"><th scope="row" class="sticky-name">${esc(s.name)}${s===overtimeShift?'次数':'人数'}</th>${dates.map(date=>`<td>${totals.get(date+'|'+s.id)||0}</td>`).join('')}${shifts.map(t=>`<td>${t.id===s.id?entries.filter(e=>e.shiftId===s.id).length:'—'}</td>`).join('')}<td class="matrix-count">—</td></tr>`).join('');
 return `<div class="calendar-matrix-wrap"><table class="calendar-matrix" aria-label="月度人员排班表"><thead><tr><th class="sticky-name" scope="col">人员 / 日期</th>${dates.map((date,i)=>`<th scope="col" class="${[0,6].includes(from(date).getDay())?'matrix-weekend':''}">${printing?i+1:`<button class="matrix-day" data-day="${date}" title="${date} · ${dayDistance(date)}" aria-label="查看 ${date}">${i+1}</button>`}<small>${'日一二三四五六'[from(date).getDay()]}</small>${holidayMarker(date,false)}${printing?'':daySwapBadge(swapPairs.get(date),date,true)}${data.notes[date]?'<span class="matrix-note" title="有日期备注">◆</span>':''}</th>`).join('')}${shifts.map(s=>`<th class="matrix-count" scope="col">${esc(s.name)}</th>`).join('')}<th class="matrix-count matrix-attendance" scope="col">出勤</th></tr></thead><tbody>${rows||`<tr><td colspan="${dates.length+shifts.length+2}" class="empty">暂无人员</td></tr>`}${foot}</tbody></table></div>`;
}
function printCalendarGrid(){const y=month.getFullYear(),m=month.getMonth(),first=view==='week'?from(selected):new Date(y,m,1),records=scheduleRows(),days=new Date(y,m+1,0).getDate(),offset=(first.getDay()+6)%7;first.setDate(first.getDate()-offset);const count=view==='week'?7:Math.ceil((offset+days)/7)*7;let rows='';for(let i=0;i<count;i+=7){let cells='';for(let j=0;j<7;j++){const d=new Date(first);d.setDate(d.getDate()+i+j);const date=key(d),outside=view!=='week'&&d.getMonth()!==m,entries=records.filter(e=>e.date===date&&matches(e)).sort(byShiftOrder);const groups=scheduleShifts().map(s=>{const group=entries.filter(e=>e.shiftId===s.id);return group.length?`<div class="print-shift ${esc(s.color)}"><b>${esc(s.name)} (${group.length})</b><div>${group.map(e=>esc(person(e.personId).name)+(isOvertime(e)?' '+esc(time(e)):'')+(latestSwap(e)?' ⇄':'')+(e.note?' ◆':'')).join('、')}</div></div>`:'';}).join('');cells+=`<td class="${outside?'print-outside':''}"><div class="print-day-title">${d.getMonth()+1}/${d.getDate()} ${holidayMarker(date)} ${data.notes[date]?'◆':''}</div>${groups}</td>`;}rows+=`<tr>${cells}</tr>`;}return `<table class="print-calendar"><thead><tr>${['一','二','三','四','五','六','日'].map(w=>`<th>周${w}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>`;}
function calendarPrintMarkup(){const prefix=key(month).slice(0,7),title=view==='matrix'?'人员排班表':view==='week'?'周排班日历':'月排班日历',filter=[personFilter?person(personFilter).name:'全部人员',shiftFilter?recordShift({shiftId:shiftFilter}).name:'全部班次'].join(' · ');return `<div class="print-heading"><h1>${esc(data.calendar?.name||'排班日历')} · ${esc(prefix)} ${title}</h1><p>${esc(filter)}　｜　⇄ 换班 / 替班　◆ 有备注</p><p class="print-legend">${scheduleShifts().filter(s=>!shiftFilter||s.id===shiftFilter).map(s=>`<span class="${esc(s.color)}">${esc(s.name)}</span>`).join('')} ${holidayLegend()}</p></div>${view==='matrix'?calendarMatrix(prefix,true):printCalendarGrid()}`;}
function prepareCalendarPrint(){if(data&&page==='calendar'){const area=$('#printArea');area.innerHTML=calendarPrintMarkup();document.body?.classList.add('printing-calendar');}}
function printSchedule(){prepareCalendarPrint();window.print();}
if(typeof window!=='undefined'){window.addEventListener('beforeprint',prepareCalendarPrint);window.addEventListener('afterprint',()=>document.body.classList.remove('printing-calendar'));}
function showCalendarStats(prefix,monthEntries,count){
 const stats=$('#calendarStatsDialog'),date=key(new Date());
 const timedShifts=new Set(data.shifts.filter(s=>s.start).map(s=>s.id));
 const attendance=new Set(scheduleRows().filter(e=>e.date===date&&(isOvertime(e)||timedShifts.has(e.shiftId))).map(e=>e.personId)).size;
 const extra=(data.overtime||[]).filter(e=>e.date.startsWith(prefix+'-'));
 const scheduledDays=new Set(monthEntries.map(e=>e.date)).size;
 $('#calendarStatsContext').textContent=monthLabel(prefix)+' · 当前日历全部人员，不受筛选影响'+(extra.length?` · 加班 ${extra.length} 次`:'');
 $('#calendarStatsCards').innerHTML=`${card('今日出勤',attendance,'含加班，同一人只计一次','♙','blue')}${card('当月排班',monthEntries.length,'所选月份排班人次','▦','green')}${card('团队成员',data.people.length,'已录入人员','☷','purple')}${card('当月已排天数',`${scheduledDays}/${count}`,'覆盖排班日期','◷','orange')}`;
 stats.showModal();
}
function calendar(){closeDayDetailSheet();const y=month.getFullYear(),m=month.getMonth(),prefix=key(new Date(y,m,1)).slice(0,7), monthEntries=data.entries.filter(x=>x.date.startsWith(prefix)), count=new Date(y,m+1,0).getDate();
 const history=data.swaps||[];
 const personChanges=personSwapChanges(history,personFilter,shiftFilter);
 const swapPairs=swapPairsByDate(personFilter?history.filter(record=>[...record.before,...record.after]
   .some(slot=>slot.personId===personFilter&&(!shiftFilter||slot.shiftId===shiftFilter))):history);
 const filterSummary=[personFilter?'人员：'+person(personFilter).name:'',shiftFilter?'班次：'+recordShift({shiftId:shiftFilter}).name:''].filter(Boolean);
 const activeFilterMarkup=filterSummary.length?'<div class="calendar-active-filters"><strong>正在筛选</strong><div class="calendar-active-filter-labels">'+filterSummary.map(label=>'<span>'+esc(label)+'</span>').join('')+'</div><button type="button" class="text-button" id="clearCalendarFilters">清除筛选</button></div>':'';
 const first=view==='week'?from(selected):new Date(y,m,1);first.setDate(first.getDate()-(first.getDay()+6)%7);const cells=view==='week'?7:Math.ceil(((new Date(y,m,1).getDay()+6)%7+count)/7)*7;
 const visibleEntries=new Map();
 if(view!=='matrix'){
   const firstDay=key(first), last=new Date(first);last.setDate(last.getDate()+cells-1);const lastDay=key(last);
   for(const entry of scheduleRows()){
     if(entry.date<firstDay||entry.date>lastDay||!matches(entry))continue;
     if(!visibleEntries.has(entry.date))visibleEntries.set(entry.date,[]);
     visibleEntries.get(entry.date).push(entry);
   }
 }
 let grid=['周一','周二','周三','周四','周五','周六','周日'].map(x=>`<div class="weekday">${x}</div>`).join('');
 const rosterLimit=mobileRosterLimit(data.account),desktopLimit=data.account.desktopRosterLimit??null;
 let hasGrouped=false;for(let i=0;view!=='matrix'&&i<cells;i++){const d=new Date(first);d.setDate(d.getDate()+i);const k=key(d),outside=view==='month'&&d.getMonth()!==m,all=(visibleEntries.get(k)||[]).sort(byShiftOrder),pairs=swapPairs.get(k)||[],chips=calendarDayGroups(k,all,desktopLimit),h=holidayInfo(k);if(chips)hasGrouped=true;grid+=`<div class="day ${d.getMonth()!==m?'outside':''} ${k===selected?'selected':''} ${k===today?'is-today':''} ${chips?'smart-calendar-day':''} ${pairs.length?'day-has-swap':''}" data-day="${k}" tabindex="0" role="button" aria-pressed="${k===selected}" aria-label="${k}${all.length?'，'+all.length+'条排班':''}${all.some(isOvertime)?'，有加班':''}${h?'，'+esc(h.name+' '+HOLIDAY_TYPES[h.type]?.label):''}${pairs.length?'，'+pairs.length+'条换班':''}"><div class="day-top"><span class="day-number">${outside?(d.getMonth()+1)+'/'+d.getDate():d.getDate()}</span>${holidayMarker(k)}${daySwapBadge(pairs,k,true)}${data.notes[k]||all.some(e=>e.note)?'<span class="note-mark" title="有备注">◆</span>':''}<button class="day-add" title="添加排班" data-add="${k}">+</button></div>${all.some(isOvertime)?'<span class="mobile-overtime">加班</span>':''}${mobileDayRoster(all,rosterLimit)}<div class="calendar-day-content">${chips}${personSwapComparison(personChanges.get(k),k)}</div></div>`;}
 $('#content').innerHTML=`<div class="calendar-page">`+heading('排班日历','查看和安排团队成员的每日班次，轻松管理值班日程。',`<div class="calendar-tools" id="calendarTools"><button type="button" class="calendar-tools-toggle" id="calendarToolsToggle" aria-controls="calendarToolsActions" aria-expanded="false" aria-label="更多日历操作"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="12" r="1.65"/><circle cx="12" cy="12" r="1.65"/><circle cx="18" cy="12" r="1.65"/></svg></button><div class="calendar-tools-actions" id="calendarToolsActions"><button type="button" class="secondary calendar-stats-trigger" id="calendarStats" aria-haspopup="dialog" aria-controls="calendarStatsDialog"><svg class="calendar-tool-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19.5h16M7 16v-4m5 4V6m5 10V9"/></svg>排班概览</button><div class="calendar-heading-actions">${canEditCalendar()?'<button class="secondary" id="checkSchedule"><svg class="calendar-tool-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8m-5-5v5h5l-5-5M8.5 14l2.5 2.5 4.5-4.5"/></svg>检查实际排班</button>':''}<button class="secondary" id="printSchedule"><svg class="calendar-tool-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 8V3h10v5M7 17H4V8h16v9h-3M7 14h10v7H7zm10-3h.01"/></svg>打印当前视图</button><button class="secondary" id="export"><svg class="calendar-tool-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4"/></svg>导出排班</button></div></div></div>`)+`<div class="workspace ${view==='matrix'?'matrix-workspace':hasGrouped?'smart-workspace':''}"><div class="calendar-panel"><div class="calendar-toolbar"><div class="month-control"><button class="icon" id="prev" aria-label="上一周期">‹</button>${monthSelectors('calendar',prefix)}<button class="icon" id="next" aria-label="下一周期">›</button><button class="secondary" id="today">今天</button>${data.smartMonths?.[prefix]?'<span class="badge blue">智能排班</span>':''}</div><button type="button" class="secondary calendar-filter-toggle" id="calendarFiltersToggle" aria-controls="calendarFilters" aria-expanded="${calendarFiltersOpen}" aria-label="筛选和视图${personFilter||shiftFilter?'（已启用筛选）':''}" data-filter-active="${Boolean(personFilter||shiftFilter)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M7 12h10m-7 5h4"/></svg>筛选</button><div class="filters" id="calendarFilters"><select id="personFilter" aria-label="人员筛选">${options(data.people,personFilter,'全部人员')}</select><select id="shiftFilter" aria-label="班次筛选">${options(scheduleShifts(),shiftFilter,'全部班次')}</select><select id="view" aria-label="日历视图"><option value="month" ${view==='month'?'selected':''}>月视图</option><option value="week" ${view==='week'?'selected':''}>周视图</option><option value="matrix" ${view==='matrix'?'selected':''}>人员排班表</option></select></div></div>${activeFilterMarkup}${!data.holidayYears?.[y]?.available?`<div class="holiday-notice">${y} 年完整官方节假日安排尚未同步，不提前推测放假或补班日期。</div>`:''}<div class="legend">${scheduleShifts().map(s=>`<span class="legend-item ${s.color}"><i></i>${esc(s.name)}</span>`).join('')}<span class="swap-legend">${swapMark()} ⇄ 后显示对应的换班日期</span><span>◆ 有备注</span>${holidayLegend()}<button class="text-button holiday-link" id="holidayLink">节假日详情</button></div>${view==='matrix'?calendarMatrix(prefix,false,swapPairs,personChanges):`<div class="${hasGrouped?'smart-calendar-scroll':''}"><div class="calendar-grid ${view==='week'?'week-grid':''}">${grid}</div></div>`}</div><aside class="detail" id="detail"></aside></div></div>`;
 const toolsToggle=$('#calendarToolsToggle');
 toolsToggle.onclick=()=>toolsToggle.setAttribute('aria-expanded',String(toolsToggle.getAttribute('aria-expanded')!=='true'));
 $('#calendarTools').onkeydown=e=>{
   if(e.key==='Escape'&&toolsToggle.getAttribute('aria-expanded')==='true'){
     e.preventDefault();e.stopPropagation();closeCalendarTools(true);
   }
 };
 $('#calendarStats').onclick=()=>{closeCalendarTools(true);showCalendarStats(prefix,monthEntries,count);};
 const clearFilters=$('#clearCalendarFilters');
 if(filterSummary.length&&clearFilters)clearFilters.onclick=()=>{personFilter='';shiftFilter='';render();const focus=mobileLayout?.matches?'#calendarFiltersToggle':'#personFilter';$(focus)?.focus?.({preventScroll:true});};
 const filterToggle=$('#calendarFiltersToggle');
 filterToggle.onclick=()=>{
   calendarFiltersOpen=!calendarFiltersOpen;
   filterToggle.setAttribute('aria-expanded',String(calendarFiltersOpen));
 };
 $('#holidayLink').onclick=()=>go('holidays');$('#prev').onclick=()=>move(-1);$('#next').onclick=()=>move(1);bindMonthPicker('calendar');$('#calendarMonth').onchange=e=>{const target=e.target.value;if(!validMonth(target)){e.target.value=prefix;return;}selected=target+'-01';month=from(selected);render();};$('#today').onclick=()=>{selected=today;month=from(today);render();};$('#view').onchange=e=>{view=e.target.value;render();};$('#personFilter').onchange=e=>{personFilter=e.target.value;render();};$('#shiftFilter').onchange=e=>{shiftFilter=e.target.value;render();};if($('#checkSchedule'))$('#checkSchedule').onclick=()=>{closeCalendarTools(true);showScheduleReport(prefix);};$('#printSchedule').onclick=()=>{closeCalendarTools(true);printSchedule();};$('#export').onclick=()=>{closeCalendarTools(true);exportCSV(scheduleRows().filter(e=>e.date.startsWith(prefix)&&matches(e)),prefix);};
 bindCalendarDays(prefix,visibleEntries,swapPairs,personChanges);
 document.querySelectorAll('[data-add]').forEach(el=>el.onclick=e=>{e.stopPropagation();entryDialog(null,el.dataset.add);});
 bindEntries();
 detail(swapPairs.get(selected),personChanges.get(selected));
}
function bindCalendarDays(prefix,visibleEntries,swapPairs,personChanges){
 document.querySelectorAll('.matrix-day').forEach(button=>button.onclick=()=>{
   selected=button.dataset.day;
   month=from(selected);
   detail(swapPairs.get(selected),personChanges.get(selected));
   saveWorkspace();
   openDayDetailSheet();
 });
 let activeCell=$('.calendar-grid [data-day].selected');
 document.querySelectorAll('.calendar-grid [data-day]').forEach(el=>{
  el.onclick=()=>{
   selected=el.dataset.day;
   month=from(selected);
   if(!selected.startsWith(prefix+'-')){
    // Adjacent-month cells change the heading and which dates are in view.
    render();
   }else{
    if(activeCell!==el){
     activeCell?.classList.remove('selected');
     activeCell?.setAttribute('aria-pressed','false');
     el.classList.add('selected');
     el.setAttribute('aria-pressed','true');
     activeCell=el;
    }
    detail(swapPairs.get(selected),personChanges.get(selected),visibleEntries.get(selected)||[]);
    saveWorkspace();
   }
   focusCalendarDay();
   openDayDetailSheet();
  };
  el.onkeydown=e=>{
   if(e.target===el&&(e.key==='Enter'||e.key===' ')){e.preventDefault();el.click();}
  };
 });
}
function closeCalendarTools(restoreFocus=false){
 const toggle=$('#calendarToolsToggle');
 if(toggle?.getAttribute?.('aria-expanded')!=='true')return;
 toggle.setAttribute('aria-expanded','false');
 if(restoreFocus&&toggle.getClientRects().length)toggle.focus({preventScroll:true});
}
document.addEventListener?.('click',event=>{
 if(!event.target.closest?.('#calendarTools'))closeCalendarTools();
});
mobileLayout?.addEventListener('change',()=>closeCalendarTools());
const reportIssueTitles={error:'规则违规',incomplete:'待补全 / 无法判断',warning:'优化提示'};
const reportStatusTitles={violations:'发现规则违规',incomplete:'检查不完整',passed:'已检查规则通过'};
function scheduleReportHtml(report,calendarName){
 const rotation=report.mode==='rotation';
 const title=`${report.month} 实际排班检查报告`;
 const table=(headers,rows)=>`<div class="table-scroll"><table><thead><tr>${headers.map(h=>`<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr>${row.map(v=>`<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
 const issues=Object.entries(reportIssueTitles).map(([level,label])=>{
  const rows=report.issues.filter(i=>i.level===level).map(i=>[i.date||'—',i.name||'—',i.message]);
  return `<section><h2>${label}（${rows.length}）</h2>${rows.length?table(['日期','人员','检查明细'],rows):'<p>无</p>'}</section>`;
 }).join('');
 const people=table(['人员','出勤','休息','未确定',...(rotation?['白班','夜班','最长连续出勤','最长连续休息','连续上班上限','叉班次数']:['正常班','值班'])],
  report.stats.map(s=>[s.name,s.attendance,s.rest,s.missing,...(rotation?[s.white,s.night,s.maxWork,s.maxRest,s.workLimit??'无法满足',s.crossShifts??'无法判断']:[s.work,s.duty])]));
 const daily=table(['日期',...(rotation?['白班','夜班']:['正常班','值班']),'休息','未确定'],
  report.daily.map(d=>[d.date,...(rotation?[d.white,d.night]:[d.work,d.duty]),d.rest,d.missing]));
 const timestamp=new Date(report.generatedAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false});
 return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f5f7fb;color:#1c2939;font:15px/1.55 system-ui,"Microsoft YaHei",sans-serif}main{max-width:1080px;margin:auto;padding:28px 20px}header,section{background:#fff;border:1px solid #dbe2ed;border-radius:10px;padding:18px;margin-bottom:16px}h1,h2{margin:0 0 12px;line-height:1.3}h1{font-size:26px}h2{font-size:18px}p{margin:6px 0}.meta{color:#45566e}.counts{display:flex;flex-wrap:wrap;gap:.6rem 1.2rem;margin:12px 0}.table-scroll{overflow-x:auto}table{width:100%;border-collapse:collapse;text-align:left}th,td{padding:7px 9px;border:1px solid #dbe2ed;vertical-align:top}th{background:#edf2fa}td{overflow-wrap:anywhere}td:first-child{white-space:nowrap}
@media print{body{background:#fff;font-size:10pt}main{max-width:none;padding:0}header,section{border:0;border-radius:0;padding:0;margin:0 0 16px}h1,h2{break-after:avoid}.table-scroll{overflow:visible}thead{display:table-header-group}tr{break-inside:avoid}th,td{padding:4px}td:first-child{white-space:normal}}
</style></head><body><main>
<header><h1>${esc(title)}</h1><p class="meta">${esc(calendarName)} · ${rotation?'固定20人':'周末轮值'} · ${esc(report.roster.length)}人</p>
<p class="meta">检查时间 ${esc(timestamp)}（北京时间）</p><p><strong>${esc(reportStatusTitles[report.status])}</strong></p>
<div class="counts">${Object.entries(reportIssueTitles).map(([level,label])=>`<span>${label} <strong>${esc(report.counts[level])}</strong> 项</span>`).join('')}</div>
${report.notes.map(note=>`<p class="meta">${esc(note)}</p>`).join('')}<p class="meta">本报告为检查时快照，名单外 ${esc(report.outsiderCount)} 条排班未纳入。</p></header>
${issues}<section><h2>个人统计</h2>${people}</section><section><h2>每日统计</h2>${daily}</section>
</main></body></html>`;
}
async function showScheduleReport(target){
 const button=$('#checkSchedule'),calendar=activeCalendarId;
 if(button){button.disabled=true;button.textContent='正在检查…';}
 try{
  const report=await api('schedule-report',{month:target});
  if(calendar!==activeCalendarId||page!=='calendar'||key(month).slice(0,7)!==target)return;
  const titles=reportIssueTitles,status=reportStatusTitles;
  modal(`${target} 实际排班检查报告`,`<div class="schedule-report"><p><b>${esc(status[report.status])}</b> · ${report.mode==='weekend'?'周末轮值':'固定20人'} · ${report.roster.length}人</p><p>规则违规 ${report.counts.error} 项 · 待核实 ${report.counts.incomplete} 项 · 优化提示 ${report.counts.warning} 项</p>${report.notes.map(n=>`<p class="hint">${esc(n)}</p>`).join('')}<p class="hint">不受页面人员/班次筛选影响；名单外 ${report.outsiderCount} 条排班未纳入。报告为检查时快照，修改排班后请重新检查。</p><button type="button" class="secondary" id="downloadScheduleReport">下载 HTML 报告</button>${Object.entries(titles).map(([level,title])=>`<details ${level==='error'?'open':''}><summary>${title}（${report.counts[level]}）</summary>${report.issues.filter(i=>i.level===level).map(i=>`<p>${esc([i.date,i.name,i.message].filter(Boolean).join(' · '))}</p>`).join('')||'<p>无</p>'}</details>`).join('')}<details><summary>个人统计</summary><div class="report-table-scroll"><table><thead><tr><th>人员</th><th>出勤</th><th>休息</th><th>未确定</th>${report.mode==='rotation'?'<th>白/夜</th><th>最长出勤/休息</th><th>上班上限</th><th>叉班</th>':''}</tr></thead><tbody>${report.stats.map(s=>`<tr><td>${esc(s.name)}</td><td>${s.attendance}</td><td>${s.rest}</td><td>${s.missing}</td>${report.mode==='rotation'?`<td>${s.white}/${s.night}</td><td>${s.maxWork}/${s.maxRest}</td><td>${s.workLimit??'无法满足'}</td><td>${s.crossShifts??'无法判断'}</td>`:''}</tr>`).join('')}</tbody></table></div></details></div>`,null,null,'关闭');
  const calendarName=data?.calendar?.name||'当前日历';
  $('#downloadScheduleReport').onclick=()=>{
   const html=scheduleReportHtml(report,calendarName);
   const url=URL.createObjectURL(new Blob([html],{type:'text/html;charset=utf-8'}));
   const a=document.createElement('a');a.href=url;a.download=`实际排班检查_${target}.html`;a.click();
   setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
 }catch(error){toast(error.message);}finally{if(button?.isConnected){button.disabled=false;button.textContent='检查实际排班';}}
}
function move(delta){if(view==='week'){const d=from(selected);d.setDate(d.getDate()+delta*7);selected=key(d);month=d;}else{month=new Date(month.getFullYear(),month.getMonth()+delta,1);selected=key(month);}render();}
function overtimeDialog(item){
  if(!canEditCalendar()){
    if(item)modal('加班详情',`<p>${esc(item.date)} · ${esc(person(item.personId).name)}</p><p>${esc(time(item))} · ${overtimeDuration(item)}</p><p class="full-remark">${esc(item.note||'无备注')}</p>`,null,null,'关闭');
    return;
  }
  if(!data.people.length){toast('请先在人员管理中添加人员');return;}
  const target=item?.personId||personFilter||(data.people.length===1?data.people[0].id:'');
  const people=data.people.map(p=>({...p,name:p.name+(p.department?' · '+p.department:'')}));
  modal(item?'编辑加班':'登记加班',`<label>日期<input id="overtimeDate" name="date" type="date" value="${esc(item?.date||selected)}" required></label>
    <label>加班人员<select name="personId" id="overtimePerson" required>${options(people,target,'请选择人员')}</select></label>
    <div class="two-col overtime-times">
      <label>开始时间<input type="time" id="overtimeStart" name="start" value="${esc(item?.start||'09:00')}" required></label>
      <label>结束时间<input type="time" id="overtimeEnd" name="end" value="${esc(item?.end||'17:00')}" required></label>
    </div>
    <div class="overtime-summary" role="status"><strong id="overtimeDuration"></strong><span id="overtimeOriginal"></span></div>
    <label>加班备注（选填）<textarea name="note" maxlength="1000" placeholder="例如，周末临时值守">${esc(item?.note||'')}</textarea></label>`,async values=>{
      data=await api('overtime',{...values,action:'save',id:item?.id});
      selected=values.date;month=from(selected);
      if(shiftFilter!==overtimeShift.id)shiftFilter='';
      if(personFilter&&personFilter!==values.personId)personFilter='';
      return {message:'加班已保存 · '+overtimeDuration(values)};
    },item?async()=>{
      data=await api('overtime',{action:'delete',id:item.id});
      if(shiftFilter===overtimeShift.id&&!data.overtime.length)shiftFilter='';
    }:null,'保存加班');
  function update(){
    const start=$('#overtimeStart').value,end=$('#overtimeEnd').value;
    const duration=overtimeDuration({start,end});
    $('#overtimeDuration').textContent=duration?(end<start?'次日结束 · ':'')+'共 '+duration:'请选择不同的起止时间';
    const id=$('#overtimePerson').value,date=$('#overtimeDate').value;
    const original=data.entries.find(e=>e.personId===id&&e.date===date);
    $('#overtimeOriginal').textContent=(original?'原班次 '+shift(original.shiftId).name+' · ':'')+'加班单独记录，保留原排班。';
  }
  for(const id of ['Date','Person','Start','End'])$('#overtime'+id).oninput=update;
  update();
}
function detail(pairs,personChanges,entries=scheduleRows().filter(e=>e.date===selected&&matches(e)).sort(byShiftOrder)){
  const d=from(selected),note=data.notes[selected],panel=$('#detail');
  panel.innerHTML=`<div class="detail-title"><div><div class="eyebrow">日程详情</div><h2 id="dayDetailTitle">${d.getMonth()+1}月${d.getDate()}日</h2><p>${d.getFullYear()}年 · ${weekdays[d.getDay()]} · <strong class="day-distance">${dayDistance(selected)}</strong></p></div><div class="day-detail-badges"><span class="badge blue">${entries.length} 条</span>${daySwapBadge(pairs,selected)}</div><button type="button" class="icon day-detail-close" id="dayDetailClose" aria-label="关闭当天排班">×</button></div>${holidayDetail(selected)}${personSwapComparison(personChanges,selected)}<div class="detail-section">当日排班 <div class="day-actions">${canEditCalendar()?'<button class="text-button" id="detailOvertime">登记加班</button>':''}<button class="text-button" id="detailAdd">＋ 添加</button></div></div>${entries.length?entries.map(e=>{const p=person(e.personId),s=recordShift(e),change=latestSwap(e);return `<div class="d-entry${isOvertime(e)?' overtime-entry':''}" ${rowTarget(e)} ${change?'data-view-swap="true"':''} role="button" tabindex="0"><div class="row"><b>${esc(p.name)} ${change?swapMark():''}</b><span class="badge ${s.color}">${esc(s.name)}</span></div><p>${esc(p.department||'未分组')} · ${esc(time(s))}${isOvertime(e)?`<span class="overtime-length">共 ${overtimeDuration(e)}</span>`:''}</p>${change?`<p class="view-swap-link">查看换班详情</p>`:''}${e.note?`<p class="full-remark">${isOvertime(e)?'加班':'排班'}备注：${esc(e.note)}</p>`:''}</div>`;}).join(''):'<div class="empty">暂无符合条件的排班</div>'}<div class="detail-section">日期备注 <button class="text-button" id="noteEdit">${note?'编辑':'＋ 添加'}</button></div>${note?`<div class="note-box">${esc(note)}</div>`:'<div class="empty">暂无日期备注</div>'}`;$('#dayDetailClose').onclick=()=>closeDayDetailSheet(true);$('#detailAdd').onclick=()=>entryDialog(null,selected);
  if($('#detailOvertime'))$('#detailOvertime').onclick=()=>overtimeDialog();
  $('#noteEdit').onclick=()=>noteDialog(selected);bindEntries(panel);}
function bindEntries(root=document){
  (root.querySelectorAll?.('[data-overtime]')||[]).forEach(el=>{
    el.onclick=event=>{
      event.stopPropagation();
      const item=data.overtime?.find(e=>e.id===el.dataset.overtime);
      if(item)overtimeDialog(item);
    };
    if(el.tagName!=='BUTTON')el.onkeydown=e=>{
      if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();el.click();}
    };
  });
  (root.querySelectorAll?.('[data-entry]')||[]).forEach(el=>{if(!canEditCalendar()&&el.classList.contains?.('text-button'))el.textContent='查看';el.onclick=e=>{e.stopPropagation();const entry=data.entries.find(x=>x.id===el.dataset.entry);if(!entry)return;if(el.dataset.viewSwap==='true'||!canEditCalendar())showSwapDetails(entry);else entryDialog(entry);};if(el.tagName!=='BUTTON')el.onkeydown=e=>{if(e.key==='Enter'){e.stopPropagation();el.click();}};});}
function modal(title,body,handler,del,submitLabel='保存'){
  closeDayDetailSheet(true);
  $('#modalTitle').textContent=title;
  $('#modalBody').innerHTML=body;
  $('#modalError').textContent='';
  modalHandler=handler;
  const deleteButton=$('#modalDelete');
  deleteButton.textContent=del?.preview?'强制删除':'删除';
  deleteButton.classList.toggle('hidden',!del);
  deleteButton.disabled=false;
  deleteButton.onclick=del?.preview??(del?()=>deleteModalRecord(del):null);
  const submit=$('#modalForm button[type=submit]');
  submit.textContent=submitLabel;
  submit.disabled=false;
  const destructive=submitLabel==='确认清除'||submitLabel==='确认删除';
  submit.classList.toggle('danger',destructive);
  submit.classList.toggle('primary',!destructive);
  $('#modal').showModal();
}
$('#closeModal').onclick=$('#cancelModal').onclick=()=>$('#modal').close();$('#modalForm').onsubmit=async e=>{e.preventDefault();if(!modalHandler){$('#modal').close();return;}const button=e.target.querySelector('[type=submit]');button.disabled=true;try{const saved=await modalHandler(Object.fromEntries(new FormData(e.target)));$('#modal').close();render();toast(saved?.message||'保存成功');}catch(err){$('#modalError').textContent=err.message;}finally{button.disabled=false;}};
async function deleteModalRecord(del){if(!confirm('确定删除这条记录吗？'))return;try{await del();$('#modal').close();render();toast('已删除');}catch(err){$('#modalError').textContent=err.message;}}
function entryDialog(entry,date=selected){
  if(!entry){newEntryDialog(date);return;}
  modal('编辑排班',`${swapDetails(entry)}
    <div class="hint">需要换班？<button class="text-button" type="button" id="swapFromEntry">⇄ 进行换班或替班</button></div>
    <label>日期<input type="date" name="date" value="${esc(entry.date)}" required></label>
    <div class="two-col">
      <label>排班人员<select name="personId" required>${options(data.people,entry.personId,'请选择人员')}</select></label>
      <label>班次<select name="shiftId" required>${options(data.shifts,entry.shiftId,'请选择班次')}</select></label>
    </div>
    <label>排班备注<textarea name="note" maxlength="1000">${esc(entry.note||'')}</textarea></label>`,async b=>{
      data=await api('entry',{...b,id:entry.id});
      selected=b.date;month=from(selected);
    },async()=>{data=await api('entry',{action:'delete',id:entry.id});});
  $('#swapFromEntry').onclick=()=>{$('#modal').close();swapDialog(entry.id);};
}
function savedScheduleMessage(dates,records){
  const first=dates[0],last=dates.at(-1);
  const span=dates.length===1?first:first+' 至 '+last+'（'+dates.length+' 天）';
  const filtered=page==='calendar'&&records.some(record=>!matches(record));
  return {message:'已保存：'+span+(filtered?'；当前筛选可能隐藏已保存的排班':'')};
}
function newEntryDialog(date){
  const drafts=new Map(),additions=new Map();
  let activeDraft,datesPicker;
  let currentShift=data.shifts[0]?.id;
  modal('新建排班',`<div class="manual-batch">
    <details class="manual-date-picker" id="manualDatesPicker" open>
      <summary class="manual-date-summary"><b>排班日期</b><span id="manualDateSelection"></span></summary>
      <div class="manual-date-panel" role="group" aria-label="选择排班日期">
        <div class="manual-date-nav">
          <button type="button" class="icon" id="manualDatesPrev" aria-label="上个月">‹</button>
          <button type="button" class="manual-date-jump" id="manualDatesMonth" aria-haspopup="dialog"><b></b><span>跳转年月 ▾</span></button>
          <button type="button" class="icon" id="manualDatesNext" aria-label="下个月">›</button>
        </div>
        <div class="manual-range-tools">
          <p id="manualRangeHint" aria-live="polite">点日期选中，再点取消。</p>
          <button type="button" class="secondary" id="manualDatesRange" aria-describedby="manualRangeHint">添加连续日期</button>
        </div>
        <div id="manualDatesGrid" class="manual-date-grid"></div>
        <div class="manual-date-footer">
          <details id="manualDatesSelected"><summary id="manualDatesCount"></summary><div id="manualDatesList" class="manual-date-list"></div></details>
          <button type="button" class="text-button" id="manualDatesClear">清空</button>
        </div>
      </div>
    </details>
    <p id="manualDateScope" class="manual-note"></p>
    <div class="manual-assignment-layout">
      <section class="manual-shift-pane" aria-labelledby="manualShiftHeading">
        <h3 id="manualShiftHeading">1. 选择班次</h3>
        <div id="manualShiftChoices" class="manual-shift-choices" role="group" aria-labelledby="manualShiftHeading"></div>
      </section>
      <section class="manual-people-pane" aria-labelledby="manualPeopleHeading">
        <div class="manual-people-heading"><h3 id="manualPeopleHeading">2. 勾选人员</h3><span id="manualActiveShift" class="badge blue"></span></div>
        <input type="search" id="manualBatchSearch" placeholder="搜索姓名或部门" aria-label="筛选人员">
        <div class="manual-batch-tools">
          <label class="manual-select-all"><input type="checkbox" id="manualSelectVisible">全选<span id="manualSelectScope" class="muted-text"></span></label>
        </div>
        <div id="manualBatchPeople" class="manual-batch-people" role="group" aria-labelledby="manualPeopleHeading"></div>
      </section>
    </div>
    <p id="manualBatchCount" class="manual-summary" aria-live="polite"></p>
    <label class="manual-entry-note">排班备注（可选）<textarea name="note" rows="2" maxlength="1000"></textarea></label>
    </div>`,async b=>{
      if(datesPicker.selectingRange)throw Error('请选完连续日期，或取消连选');
      const dates=[...datesPicker.picked].sort();
      if(!dates.length)throw Error('请至少选择一个日期');
      const {assignments,existing}=activeDraft;
      if(!assignments.size&&!existing.length)throw Error('请至少为一名人员选择班次');
      const records=[...assignments].map(([personId,shiftId])=>({personId,shiftId}));
      if(dates.length===1){
        const [day]=dates,removed=existing.filter(entry=>!assignments.has(entry.personId));
        if(removed.length&&!confirm(`保存后将取消 ${day} 的 ${removed.length} 条排班，确定继续？`))throw Error('已取消保存');
        const expected=existing.map(({id,personId,shiftId})=>({id,personId,shiftId}));
        data=await api('entry',{action:'batch-update-day',date:day,note:b.note,assignments:records,expected});
      }else{
        data=await api('entry',{action:'batch-add-dates',dates,note:b.note,assignments:records});
      }
      return savedScheduleMessage(dates,records);
    },null,'保存排班');
  const search=$('#manualBatchSearch'),list=$('#manualBatchPeople'),shiftChoices=$('#manualShiftChoices');
  const selectVisible=$('#manualSelectVisible');
  function draftFor(day){
    if(!drafts.has(day)){
      const existing=data.entries.filter(entry=>entry.date===day);
      const byPerson=new Map(existing.map(entry=>[entry.personId,entry.shiftId]));
      drafts.set(day,{existing,byPerson,assigned:new Map(byPerson)});
    }
    return drafts.get(day);
  }
  // Only new assignments travel across dates. Existing shifts are edited for one day at a time.
  function changeAssignment(id,shiftId){
    const map=activeDraft.day?.byPerson.has(id)?activeDraft.day.assigned:additions;
    if(shiftId){map.set(id,shiftId);activeDraft.assignments.set(id,shiftId);}
    else{map.delete(id);activeDraft.assignments.delete(id);}
  }
  function refreshDate(){
    const {picked}=datesPicker,day=picked.size===1?draftFor(picked.values().next().value):null;
    const assignments=new Map(day?.assigned);
    for(const [id,shiftId] of additions)if(!day?.byPerson.has(id))assignments.set(id,shiftId);
    activeDraft={day,assignments,existing:day?.existing||[]};
    $('#manualDateScope').textContent=!picked.size?'请选择排班日期。':picked.size===1
      ?(day.existing.length?'已带出当天排班。取消已有排班前会请你确认。':'只为所选日期排班。')
      :'多天只新增，不覆盖已有排班。圆点表示所选人员当天有人已排班。';
    $('#modalError').textContent='';
    renderPeople();
  }
  function updateSummary(){
    const {assignments}=activeDraft,totals=new Map();
    for(const id of assignments.values())totals.set(id,(totals.get(id)||0)+1);
    const days=datesPicker.picked.size;
    const breakdown=[...totals].map(([id,count])=>shift(id).name+' '+count+' 人').join(' · ');
    $('#manualBatchCount').textContent=assignments.size
      ?`已选 ${assignments.size} 人 · ${days} 天 · ${breakdown}`:'尚未选择人员';
    return totals;
  }
  function filtered(){
    const query=search.value.trim().toLowerCase();
    return data.people.filter(p=>(p.name+' '+(p.department||'')).toLowerCase().includes(query));
  }
  function renderPeople(){
    const {assignments}=activeDraft;
    const current=currentShift;
    const visible=filtered();
    const available=visible.filter(p=>!assignments.has(p.id)||assignments.get(p.id)===current);
    list.innerHTML=visible.map(p=>{
      const assigned=assignments.get(p.id);
      const locked=assigned&&assigned!==current;
      return `<label class="manual-person${locked?' manual-person-locked':''}"><input type="checkbox" data-manual-person="${esc(p.id)}" ${assigned&&assigned===current?'checked':''} ${!current||locked?'disabled':''}>
        <span><b>${esc(p.name)}</b>${p.department?`<small>${esc(p.department)}</small>`:''}</span>
        ${assigned?`<span class="badge ${assigned===current?'blue':'gray'}">${esc(shift(assigned).name)}</span>`:''}</label>`;
    }).join('')||'<div class="empty">没有匹配的人员</div>';
    const totals=updateSummary();
    for(const button of shiftChoices.querySelectorAll('[data-manual-shift]')){
      const id=button.dataset.manualShift;
      button.setAttribute('aria-pressed',String(id===current));
      button.querySelector('[data-manual-total]').textContent=`${totals.get(id)||0} 人`;
    }
    $('#manualActiveShift').textContent=current?shift(current).name:'暂无班次';
    datesPicker.draw();
    const checked=available.filter(p=>assignments.get(p.id)===current).length;
    selectVisible.disabled=!current||!available.length;
    selectVisible.checked=!!current&&available.length>0&&checked===available.length;
    selectVisible.indeterminate=!!current&&checked>0&&checked<available.length;
    $('#manualSelectScope').textContent=search.value.trim()?'（筛选结果）':'';
  }
  list.onchange=event=>{
    const {assignments}=activeDraft;
    const {checked,dataset}=event.target;
    if(!dataset.manualPerson||!currentShift)return;
    const assigned=assignments.get(dataset.manualPerson);
    if(assigned&&assigned!==currentShift)return;
    if(checked)changeAssignment(dataset.manualPerson,currentShift);
    else if(assigned===currentShift)changeAssignment(dataset.manualPerson);
    renderPeople();
    Array.from(list.querySelectorAll('[data-manual-person]')).find(input=>input.dataset.manualPerson===dataset.manualPerson)?.focus();
  };
  shiftChoices.innerHTML=data.shifts.map(s=>`<button type="button" class="manual-shift-choice" data-manual-shift="${esc(s.id)}" data-shift-color="${esc(s.color||'gray')}" aria-pressed="false"><span>${esc(s.name)}</span><b data-manual-total>0 人</b></button>`).join('')||'<p class="empty">请先到班次管理添加班次</p>';
  shiftChoices.onclick=event=>{
    const button=event.target.closest('[data-manual-shift]');
    if(!button)return;
    currentShift=button.dataset.manualShift;
    list.scrollTop=0;
    renderPeople();
  };
  search.oninput=()=>{list.scrollTop=0;renderPeople();};
  selectVisible.onchange=()=>{
    const {assignments}=activeDraft;
    if(!currentShift)return;
    for(const p of filtered()){
      const assigned=assignments.get(p.id);
      if(selectVisible.checked&&!assigned)changeAssignment(p.id,currentShift);
      if(!selectVisible.checked&&assigned===currentShift)changeAssignment(p.id);
    }
    renderPeople();
  };
  datesPicker=bindManualDates(date,()=>activeDraft.assignments,refreshDate);
  refreshDate();
}
const sortedEntries=()=>data.entries.slice().sort((a,b)=>a.date.localeCompare(b.date)||person(a.personId).name.localeCompare(person(b.personId).name,'zh-CN'));
const slotLabel=e=>`${e.date} · ${person(e.personId).name} · ${shift(e.shiftId).name}`;
function swapCalendarHtml(prefix,label){
  return `<section id="${prefix}Calendar" class="swap-date-calendar" aria-label="${label}">
    <div class="manual-date-nav">
      <button type="button" id="${prefix}Prev" class="icon" aria-label="上个月">‹</button>
      <button type="button" id="${prefix}Month" class="manual-date-jump" aria-haspopup="dialog"><b></b><span>跳转年月 ▾</span></button>
      <button type="button" id="${prefix}Next" class="icon" aria-label="下个月">›</button>
    </div>
    <div id="${prefix}Grid" class="manual-date-grid"></div>
    <p id="${prefix}Status" class="muted-text" aria-live="polite"></p>
  </section>`;
}
function bindSwapCalendar(prefix,onMonth,onDate){
  const grid=$('#'+prefix+'Grid'),jump=$('#'+prefix+'Month');
  const monthButtons=[$('#'+prefix+'Prev'),$('#'+prefix+'Next')];
  jump.onclick=()=>openMonthPicker(jump);
  jump.onchange=()=>onMonth(jump.value);
  monthButtons.forEach((button,i)=>button.onclick=()=>{
    const cursor=from(jump.value+'-01');
    cursor.setMonth(cursor.getMonth()+(i?1:-1));
    onMonth(key(cursor).slice(0,7));
    if(button.disabled)monthButtons[1-i].focus();
  });
  grid.onclick=event=>{
    const button=event.target.closest('[data-swap-date]');
    if(!button||button.disabled)return;
    const day=button.dataset.swapDate;
    onDate(day);
    grid.querySelector('[data-swap-date="'+day+'"]')?.focus({preventScroll:true});
  };
  return (month,day,byDate)=>{
    const cursor=from(month+'-01'),y=cursor.getFullYear(),m=cursor.getMonth();
    const firstDay=(cursor.getDay()+6)%7,last=new Date(y,m+1,0).getDate();
    jump.value=month;
    jump.querySelector('b').textContent=monthLabel(month);
    jump.setAttribute('aria-label','跳转年月，当前 '+monthLabel(month));
    monthButtons[0].disabled=month<='2000-01';
    monthButtons[1].disabled=month>='2099-12';
    const weekdays='一二三四五六日'.split('').map(d=>`<span class="manual-weekday" aria-label="星期${d}">${d}</span>`).join('');
    grid.innerHTML=weekdays+'<span aria-hidden="true"></span>'.repeat(firstDay)+Array.from({length:last},(_,i)=>{
      const date=month+'-'+String(i+1).padStart(2,'0'),count=byDate.get(date)?.length||0;
      return `<button type="button" class="manual-date swap-date-day" data-swap-date="${date}" aria-label="${date}，${count} 个可选班次" aria-pressed="${date===day}" ${count?'':'disabled'}><span>${i+1}</span>${count?'<small>'+count+'</small>':''}</button>`;
    }).join('');
    $('#'+prefix+'Status').textContent=day?`${day} · ${byDate.get(day)?.length||0} 个可选班次`:
      (byDate.size?'点一个日期，再选择当天的班次。':'本月没有匹配的班次，可以换个月或调整搜索。');
  };
}
function swapEntriesByDay(entries){
  const byDate=new Map();
  for(const entry of entries){
    if(!byDate.has(entry.date))byDate.set(entry.date,[]);
    byDate.get(entry.date).push(entry);
  }
  return byDate;
}
function swapEntryChoice({id,name,department,entry},selected){
  const info=entry?shift(entry.shiftId):null;
  return `<button type="button" class="swap-choice" data-swap-choice="${esc(id)}" aria-pressed="${id===selected}">
    <span><b>${esc(name)}</b>${department?'<small>'+esc(department)+'</small>':''}</span>
    ${info?'<span class="swap-choice-slot"><b>'+esc(info.name)+'</b><small>'+esc(time(info))+'</small></span>':''}
  </button>`;
}
const swapEntryRow=entry=>({...person(entry.personId),id:entry.id,entry});
function swapDialog(sourceId=''){
  if(!data.entries.length){toast('暂无排班，请先创建排班');return;}
  const entries=sortedEntries(),byId=new Map(entries.map(entry=>[entry.id,entry]));
  const first=byId.get(sourceId)||entries.find(entry=>entry.date===selected)||entries.find(entry=>entry.date>=today)||entries[0];
  let targetId='',visibleLimit=24,targetMonth='',targetDate='',sourceMonth=first.date.slice(0,7),sourceDate=first.date;
  modal('管理员换班',`<label>换班方式<select name="type" id="swapType"><option value="exchange">互换班次（两名人员交换各自排班）</option><option value="cover">替班（另一名人员接替原排班）</option></select></label>
    <input type="hidden" name="sourceId" id="swapSource" value="${esc(first.id)}">
    <details class="swap-picker swap-source-picker" id="swapSourcePicker">
      <summary class="manual-date-summary"><b>发起方（原排班）</b><span id="swapSourceLabel">${esc(slotLabel(first))}</span></summary>
      <div class="swap-source-panel">
        <div class="swap-picker-filters"><label>搜索原排班<input id="swapSourceSearch" placeholder="姓名、部门或班次"></label></div>
        ${swapCalendarHtml('swapSourceDate','按日期选择原排班')}
        <div class="swap-picker-results" id="swapSourceChoices" role="group" aria-label="当天原排班"></div>
      </div>
    </details>
    <section class="swap-picker" aria-labelledby="swapTargetTitle">
      <h3 id="swapTargetTitle">对方排班</h3>
      <div class="swap-picker-filters">
        <label>搜索人员或班次<input id="swapTargetSearch" placeholder="姓名、部门或班次"></label>
      </div>
      ${swapCalendarHtml('swapDate','按日期选择对方班次')}
      <div class="swap-picker-results" id="swapChoices" role="group" aria-labelledby="swapTargetTitle"></div>
      <button type="button" class="text-button hidden" id="swapMore">显示更多</button>
    </section>
    <div id="swapPreview" class="swap-preview" aria-live="polite"></div>
    <label>换班原因<textarea name="reason" maxlength="1000" placeholder="例如：临时请假、工作安排调整…" required></textarea></label>
    <p class="hint">保存后即生效，原班次的工作备注保留，换班原因单独记录。</p>`,async b=>{
      const source=byId.get(b.sourceId),target=byId.get(targetId);
      if(!source||!targetId||(b.type==='exchange'&&!target))throw Error('请选择换班对象');
      const payload={type:b.type,sourceId:source.id,sourcePersonId:source.personId,
        targetId:b.type==='exchange'?target.id:undefined,
        targetPersonId:b.type==='exchange'?target.personId:targetId,reason:b.reason};
      if(!confirm('确认执行换班？此操作将立即更新排班日历并保存历史记录。'))throw Error('已取消，尚未更新排班');
      data=await api('swap',payload);selected=source.date;month=from(selected);
    });
  const sourceInput=$('#swapSource'),typeSelect=$('#swapType'),keyword=$('#swapTargetSearch');
  const choices=$('#swapChoices'),more=$('#swapMore');
  const sourcePicker=$('#swapSourcePicker'),sourceSearch=$('#swapSourceSearch'),sourceChoices=$('#swapSourceChoices');
  const drawTarget=bindSwapCalendar('swapDate',value=>{
    if(!validMonth(value)||value===targetMonth)return;
    targetMonth=value;targetId=targetDate='';visibleLimit=24;renderChoices();
  },day=>{
    if(day!==targetDate){targetId='';targetDate=day;visibleLimit=24;renderChoices();}
  });
  const drawSource=bindSwapCalendar('swapSourceDate',value=>{
    if(!validMonth(value)||value===sourceMonth)return;
    sourceMonth=value;sourceDate='';renderSource();
  },day=>{sourceDate=day;renderSource();});
  function renderSource(){
    const query=sourceSearch.value.trim().toLowerCase();
    const byDate=swapEntriesByDay(entries.filter(e=>e.date.startsWith(sourceMonth+'-')&&
      [person(e.personId).name,person(e.personId).department,shift(e.shiftId).name].join(' ').toLowerCase().includes(query)));
    drawSource(sourceMonth,sourceDate,byDate);
    const slots=byDate.get(sourceDate)||[];
    sourceChoices.hidden=!sourceDate;
    sourceChoices.innerHTML=slots.map(entry=>swapEntryChoice(swapEntryRow(entry),sourceInput.value)).join('')||
      '<div class="empty">当天没有匹配的班次</div>';
    sourceChoices.scrollTop=0;
  }
  sourcePicker.ontoggle=()=>{if(sourcePicker.open)renderSource();};
  sourceSearch.oninput=renderSource;
  sourceChoices.onclick=event=>{
    const item=event.target.closest('[data-swap-choice]');
    const source=item&&byId.get(item.dataset.swapChoice);
    if(!source)return;
    if(source.id!==sourceInput.value){
      sourceInput.value=source.id;
      $('#swapSourceLabel').textContent=slotLabel(source);
      resetFilters();
    }
    sourcePicker.open=false;
    sourcePicker.querySelector('summary').focus({preventScroll:true});
  };
  function preview(){
    const src=byId.get(sourceInput.value),exchange=typeSelect.value==='exchange',target=byId.get(targetId);
    const chosen=exchange?target?.personId:targetId;
    if(!chosen){
      $('#swapPreview').innerHTML='<div class="empty">选择换班对象后查看调整结果</div>';
      return;
    }
    const line=(entry,to)=>`<div class="swap-line"><span>${esc(entry.date)} · ${esc(shift(entry.shiftId).name)}</span><b>${esc(person(entry.personId).name)} ⇢ ${esc(person(to).name)}</b></div>`;
    $('#swapPreview').innerHTML=`<div class="swap-preview-title">调整预览 · 发起方：${esc(person(src.personId).name)}</div>${line(src,chosen)}${exchange?line(target,src.personId):''}`;
  }
  function candidates(){
    const source=byId.get(sourceInput.value),query=keyword.value.trim().toLowerCase();
    const matches=(...terms)=>terms.join(' ').toLowerCase().includes(query);
    if(typeSelect.value!=='exchange')return data.people.filter(p=>p.id!==source.personId&&matches(p.name,p.department));
    return entries.filter(e=>e.personId!==source.personId&&e.date.startsWith(targetMonth+'-')&&
      matches(person(e.personId).name,person(e.personId).department,shift(e.shiftId).name));
  }
  function renderChoices(resetScroll=true,selectClosest=false){
    const exchange=typeSelect.value==='exchange',matching=candidates();
    let byDate;
    if(exchange){
      byDate=swapEntriesByDay(matching);
      if(selectClosest){
        const origin=byId.get(sourceInput.value).date;
        const distance=date=>Math.abs(Date.parse(date)-Date.parse(origin));
        targetDate=[...byDate.keys()].sort((a,b)=>distance(a)-distance(b)||a.localeCompare(b))[0]||'';
      }
      drawTarget(targetMonth,targetDate,byDate);
    }
    const rows=exchange?(byDate.get(targetDate)||[]).map(swapEntryRow):matching;
    if(!rows.some(row=>row.id===targetId))targetId='';
    choices.innerHTML=rows.slice(0,visibleLimit).map(row=>swapEntryChoice(row,targetId)).join('')||
      (exchange&&!targetDate?'':'<div class="empty">没有匹配的对象，请调整筛选条件</div>');
    choices.hidden=exchange&&!targetDate;
    if(resetScroll)choices.scrollTop=0;
    more.classList.toggle('hidden',rows.length<=visibleLimit);
    more.textContent=`显示更多（剩余 ${Math.max(0,rows.length-visibleLimit)} 条）`;
    preview();
  }
  function resetFilters(){
    const exchange=typeSelect.value==='exchange';
    targetId=targetDate='';visibleLimit=24;keyword.value='';
    targetMonth=byId.get(sourceInput.value).date.slice(0,7);
    $('#swapTargetTitle').textContent=exchange?'对方排班':'替班人员';
    keyword.placeholder=exchange?'姓名、部门或班次':'姓名或部门';
    $('#swapDateCalendar').hidden=!exchange;
    renderChoices(true,exchange);
  }
  typeSelect.onchange=resetFilters;
  keyword.oninput=()=>{visibleLimit=24;renderChoices();};
  choices.onclick=event=>{
    const button=event.target.closest('[data-swap-choice]');
    if(!button)return;
    targetId=button.dataset.swapChoice;
    choices.querySelectorAll('[data-swap-choice]').forEach(item=>item.setAttribute('aria-pressed',String(item===button)));
    preview();
  };
  more.onclick=()=>{visibleLimit+=24;renderChoices(false);};
  resetFilters();
}
function editSwapReason(id,beforeOpen){
  if(!canEditCalendar())return;
  const record=(data.swaps||[]).find(item=>item.id===id);
  if(!record){toast('这条换班记录已不存在');return;}
  const expectedReason=record.reason||'';
  beforeOpen?.();
  modal('修改换班备注',`<label>换班备注<textarea name="reason" rows="4" maxlength="1000" required>${esc(expectedReason)}</textarea></label>`,async b=>{
    data=await api('swap',{action:'update-reason',id:record.id,expectedReason,reason:b.reason});
  });
}
function swaps({query='',kind=''}={}){
  const editable=canEditCalendar(),records=(data.swaps||[]).slice().reverse();
  const headers=['操作时间','换班方式','排班变化','换班原因','状态'];
  if(editable)headers.push('操作');
  table('换班管理','办理互换或替班，并查看换班历史。',
    editable?'<button class="primary" id="newSwap">＋ 新建换班</button>':'',headers,'');
  $('#tableTools').innerHTML=`<input id="swapSearch" placeholder="搜索姓名、日期、原因…" aria-label="搜索换班记录"><select id="swapKind" aria-label="换班方式"><option value="">全部方式</option><option value="exchange">互换班次</option><option value="cover">替班</option></select><span class="muted-text">共 ${records.length} 条记录</span>`;
  const search=$('#swapSearch'),type=$('#swapKind'),rows=$('#rows');
  search.value=query;type.value=kind;
  function update(){
    const q=search.value.trim(),kind=type.value;
    const filtered=records.filter(r=>(!kind||r.type===kind)&&(!q||
      [r.reason,...r.before.map(e=>e.date+' '+e.personName+' '+e.shiftName),...r.after.map(e=>e.personName)].join(' ').includes(q)));
    rows.innerHTML=filtered.length?filtered.map(r=>`<tr>
      <td>${esc(new Date(r.createdAt).toLocaleString('zh-CN',{hour12:false}))}<br><small>操作人：${esc(r.operator||'未记录')}</small></td>
      <td><span class="badge ${r.type==='exchange'?'blue':'green'}">${r.type==='exchange'?'互换班次':'替班'}</span></td>
      <td>${swapSourceText(r)?`<div class="swap-source-banner">${esc(swapSourceText(r))}</div>`:''}${r.before.map((b,i)=>`<div class="history-item"><small>${esc(b.date)} · ${esc(b.shiftName)}</small><br><b>${esc(b.personName)} ⇢ ${esc(r.after[i].personName)}</b></div>`).join('')}</td>
      <td class="history-reason">${esc(r.reason)}</td><td><span class="badge green">已生效</span></td>
      ${editable?`<td><button type="button" class="text-button" data-edit-swap="${esc(r.id)}">修改备注</button> <button type="button" class="danger" data-delete-swap="${esc(r.id)}">删除记录</button></td>`:''}
    </tr>`).join(''):`<tr><td colspan="${headers.length}" class="empty">${records.length?'没有匹配的换班记录':'暂无换班记录'}</td></tr>`;
  }
  search.oninput=type.onchange=update;
  if(editable){
    $('#newSwap').onclick=()=>swapDialog();
    rows.onclick=async event=>{
      const edit=event.target.closest('[data-edit-swap]');
      if(edit){
        editSwapReason(edit.dataset.editSwap);
        return;
      }
      const button=event.target.closest('[data-delete-swap]');
      if(!button||button.disabled||!confirm('删除这条换班历史记录？已经生效的排班会保留。'))return;
      button.disabled=true;
      try{
        const result=await api('swap',{action:'delete',id:button.dataset.deleteSwap});
        data=result;
        if(page==='swaps')swaps({query:search.value,kind:type.value});
        toast('换班记录已删除');
      }catch(error){toast(error.message);}
      finally{button.disabled=false;}
    };
  }
  update();
}
function bindManualDates(startDate,getAssignments,onChange){
  const limit=93,picked=new Set([startDate]),original=from(startDate),picker=$('#manualDatesGrid');
  const rangeButton=$('#manualDatesRange'),rangeHint=$('#manualRangeHint'),jump=$('#manualDatesMonth');
  let cursor=new Date(original.getFullYear(),original.getMonth(),1),rangeStart=null,shiftAnchor=startDate,rangeError='',rangeAdded='';
  function draw(){
    const y=cursor.getFullYear(),m=cursor.getMonth(),prefix=key(cursor).slice(0,7);
    const dateCount=new Date(y,m+1,0).getDate(),offset=(cursor.getDay()+6)%7;
    const assignments=getAssignments(),selecting=rangeStart!==null;
    const busy=new Set(picked.size>1?data.entries.filter(e=>assignments.has(e.personId)&&e.date.startsWith(prefix)).map(e=>e.date):[]);
    const labels=['一','二','三','四','五','六','日'].map(d=>`<span class="manual-weekday" aria-label="星期${d}">${d}</span>`).join('');
    picker.innerHTML=labels+'<span aria-hidden="true"></span>'.repeat(offset)+Array.from({length:dateCount},(_,i)=>{
      const day=key(new Date(y,m,i+1)),hasEntry=busy.has(day),selected=picked.has(day),anchor=day===rangeStart;
      return `<button type="button" data-manual-date="${day}" class="manual-date${hasEntry?' has-entry':''}${anchor?' range-start':''}" aria-label="${day}${hasEntry?'，已有排班':''}${anchor?'，连续日期起点':''}" aria-pressed="${selected}" ${!selecting&&picked.size>=limit&&!selected?'disabled':''}>${i+1}</button>`;
    }).join('');
    jump.value=prefix;
    const monthText=monthLabel(prefix);
    jump.querySelector('b').textContent=monthText;
    jump.setAttribute('aria-label','跳转年月，当前 '+monthText);
    $('#manualDatesPrev').disabled=prefix<='2000-01';
    $('#manualDatesNext').disabled=prefix>='2099-12';
    $('#manualDateSelection').textContent=picked.size===1?picked.values().next().value:picked.size?`已选 ${picked.size} 天`:'请选择日期';
    $('#manualDatesCount').textContent=`已选 ${picked.size} 天`;
    $('#manualDatesList').innerHTML=[...picked].sort().map(day=>`<button type="button" class="secondary" data-remove-manual-date="${day}" aria-label="移除 ${day}">${day} ×</button>`).join('')||'<span>还未选择日期</span>';
    $('#manualDatesClear').disabled=!picked.size&&!selecting;
    rangeButton.textContent=selecting?'取消连选':'添加连续日期';
    rangeButton.disabled=!selecting&&picked.size>=limit;
    rangeHint.dataset.state=rangeError?'error':selecting?'selecting':rangeAdded?'added':'';
    rangeHint.textContent=rangeError||(selecting
      ?(rangeStart?`第 2 步：已选起点 ${rangeStart}。请选择结束日，可跳转年月。`:'第 1 步：请选择连续排班的起始日。')
      :rangeAdded||(picked.size>=limit?`已达 ${limit} 天上限，可取消部分日期再选。`:(mobileLayout?.matches?'点日期选中，再点取消。':'点日期选中，按住 Shift 点另一日期可连选。')));
  }
  jump.onclick=()=>openMonthPicker(jump);
  jump.onchange=()=>{
    if(!validMonth(jump.value))return;
    cursor=from(jump.value+'-01');
    draw();
  };
  $('#manualDatesPrev').onclick=()=>{cursor=new Date(cursor.getFullYear(),cursor.getMonth()-1,1);draw();if($('#manualDatesPrev').disabled)$('#manualDatesNext').focus();};
  $('#manualDatesNext').onclick=()=>{cursor=new Date(cursor.getFullYear(),cursor.getMonth()+1,1);draw();if($('#manualDatesNext').disabled)$('#manualDatesPrev').focus();};
  rangeButton.onclick=()=>{rangeStart=rangeStart===null?'':null;rangeError=rangeAdded='';draw();};
  $('#manualDatesClear').onclick=()=>{picked.clear();rangeStart=shiftAnchor=null;rangeError=rangeAdded='';onChange();$('#manualDatesCount').focus();};
  $('#manualDatesList').onclick=event=>{
    const day=event.target.closest('[data-remove-manual-date]')?.dataset.removeManualDate;
    if(day){picked.delete(day);if(day===shiftAnchor)shiftAnchor=[...picked].at(-1)||null;rangeError=rangeAdded='';onChange();$('#manualDatesCount').focus();}
  };
  picker.onclick=event=>{
    const button=event.target.closest('[data-manual-date]');
    if(!button||button.disabled)return;
    const day=button.dataset.manualDate;
    rangeError=rangeAdded='';
    if(rangeStart===''){rangeStart=day;draw();}
    else if(rangeStart!==null||(event.shiftKey&&shiftAnchor)){
      const [first,last]=[rangeStart??shiftAnchor,day].sort(),next=new Set(picked),d=from(first);
      for(let date=first;date<=last&&next.size<=limit;date=key(d)){
        next.add(date);d.setDate(d.getDate()+1);
      }
      if(next.size>limit){rangeError=`合计最多选 ${limit} 天，请缩短范围或取消部分日期。`;draw();}
      else{
        const added=next.size-picked.size;
        for(const date of next)picked.add(date);
        rangeAdded=added?`已添加 ${added} 天（${first} 至 ${last}）。`:'这段日期已全部选中。';
        if(rangeStart!==null)shiftAnchor=day;
        rangeStart=null;onChange();
      }
    }else{
      shiftAnchor=day;
      if(picked.has(day))picked.delete(day);else if(picked.size<limit)picked.add(day);
      onChange();
    }
    picker.querySelector('[data-manual-date="'+day+'"]')?.focus({preventScroll:true});
  };
  return {picked,draw,get selectingRange(){return rangeStart!==null;}};
}
function noteDialog(date){modal('编辑日期备注',`<label>日期<input value="${date}" readonly></label><label>备注<textarea name="note" maxlength="1000" placeholder="填写当天的公共事项…">${esc(data.notes[date]||'')}</textarea></label>`,async b=>{data=await api('note',{date,note:b.note});});}
function table(title,desc,action,headers,body){$('#content').innerHTML=heading(title,desc,action)+`<div class="table-panel"><div id="tableTools" class="table-toolbar"></div><table><thead><tr>${headers.map(x=>`<th>${x}</th>`).join('')}</tr></thead><tbody id="rows">${body}</tbody></table></div>`;}
function bulkRosterDialog(){modal('批量录入人员',`<label>人员姓名（每行一人）<textarea name="names" required rows="10" placeholder="张三&#10;李四&#10;王五"></textarea></label><label>部门（可选）<input name="department" maxlength="30" placeholder="例如：值班组"></label><p class="hint">已有同名人员会自动跳过，不删除或修改原人员。一次录入20个不同姓名可直接选择为固定名单；真实同名人员请单独添加。</p>`,async b=>{const old=new Set(data.people.map(p=>p.id)),names=[...new Set(b.names.split(/[\n,，、;；]+/).map(x=>x.trim()).filter(Boolean))];if(names.some(n=>!data.people.some(p=>p.name===n)))data=await api('people-bulk',{names,department:b.department});if(!data.smartRoster?.length){const exact=data.people.filter(p=>names.includes(p.name));if(names.length===20&&exact.length===20)smartSelection=new Set(exact.map(p=>p.id));else if(names.length===20)throw new Error('录入的姓名存在同名人员，请从名单手动选择');else for(const p of data.people)if(!old.has(p.id)&&smartSelection.size<20)smartSelection.add(p.id);}smartPreview=null;});}
const exclusionRoleName={white:'白班',night:'夜班',rest:'休息'};
function exclusionDescription(roles){if(roles.includes('white')&&roles.includes('night'))return '指定休息';return roles.map(role=>'排除'+exclusionRoleName[role]).join('、');}
function exclusionRules(){return (data.smartExclusions||[]).filter(r=>r.date.startsWith(smartMonth+'-')).sort((a,b)=>a.date.localeCompare(b.date)||person(a.personId).name.localeCompare(person(b.personId).name,'zh-CN'));}
const assignRoleLabel={rest:'休息',white:'白班',night:'夜班'};
function parseBatchRestText(text,month,people,selectedIds,rules=[],groups=[],defaultRole='rest',workLimitMode='auto',replaceMode=false){
 const [year,mon]=month.split('-').map(Number),days=new Date(year,mon,0).getDate(),selected=new Set(selectedIds),items=new Map(),errors=[],warnings=[],rows=new Map(),duplicates=new Set(),priorityConflicts=new Map();
 const existing=new Map(rules.filter(r=>r.date.startsWith(month+'-')).map(r=>[r.personId+'|'+r.date,r])),normalize=s=>String(s).normalize('NFKC').trim(),roleAlias={'休':'rest','休息':'rest','白':'white','白班':'white','夜':'night','夜班':'night'};
 if(!assignRoleLabel[defaultRole])defaultRole='rest';
 for(const [i,raw] of String(text||'').split(/\r?\n/).entries()){const line=normalize(raw).replace(/\\+$/,'').trim();if(!line)continue;const match=line.match(/^([^:]+):\s*(.+)$/);if(!match){errors.push(`第${i+1}行：请使用“姓名：5/6/7”或“姓名：白班1-15；休息20”的格式`);continue;}const name=normalize(match[1]),all=people.filter(p=>normalize(p.name)===name),found=all.filter(p=>selected.has(p.id));if(found.length!==1){errors.push(`第${i+1}行：${name} ${found.length>1?'在所选名单中存在同名人员，请先确认身份':all.length?'未选入本次排班名单':'未找到对应人员'}`);continue;}const p=found[0];
   for(const segment of match[2].split(/[;；]+/).map(s=>s.trim()).filter(Boolean)){const withRole=segment.match(/^(?:指定)?(休息|白班|夜班|休|白|夜)\s*[:：]?\s*(.*)$/),role=withRole?roleAlias[withRole[1]]:defaultRole,tokens=(withRole?withRole[2]:segment).trim().replace(/\s*([-~–—至到])\s*/g,'$1').split(/[\/、,，\s]+/).filter(Boolean);if(!tokens.length){errors.push(`第${i+1}行：${name} 未填写${assignRoleLabel[role]}日期`);continue;}
     for(const token of tokens){const range=token.match(/^(\d{1,2})(?:日|号)?(?:[-~–—至到](\d{1,2})(?:日|号)?)?$/),start=range?Number(range[1]):0,end=range?Number(range[2]||range[1]):0;if(!range||start<1||end<start||end>days){errors.push(`第${i+1}行：${name} 的日期“${token}”无效，${month} 只有1–${days}日，日期范围须从小到大`);continue;}for(let day=start;day<=end;day++){const date=month+'-'+String(day).padStart(2,'0'),key=p.id+'|'+date;if(items.has(key)){const kept=items.get(key);if(kept.role!==role){if(!priorityConflicts.has(key))priorityConflicts.set(key,{name,date,kept:kept.role,ignored:new Set()});priorityConflicts.get(key).ignored.add(role);}else duplicates.add(key);continue;}const old=existing.get(key),otherRoles=['white','night','rest'].filter(r=>r!==role),status=old&&otherRoles.every(r=>old.roles.includes(r))?'已存在':old?(replaceMode?'更新':old.roles.includes(role)?'冲突':'补充排除'):'新增';if(status==='冲突')errors.push(`${name} ${date} 已设置禁止${assignRoleLabel[role]}，请先修改原排除规则`);const expected=old?{id:old.id,roles:[...old.roles],reason:old.reason||''}:null,item={personId:p.id,personName:p.name,date,role,expected,status};items.set(key,item);if(!rows.has(p.id))rows.set(p.id,{name:p.name,personId:p.id,items:[]});rows.get(p.id).items.push(item);}}
   }
 }
 if(!items.size&&!errors.length)errors.push('请粘贴至少一名人员和指定日期');if(duplicates.size)warnings.push(`已自动去重 ${duplicates.size} 个重复人员日期。`);if(priorityConflicts.size){warnings.push(`按先出现优先的规则，已处理 ${priorityConflicts.size} 个重叠日期。`);for(const c of priorityConflicts.values())warnings.push(`${c.name} ${c.date}：保留${assignRoleLabel[c.kept]}，忽略后续${[...c.ignored].map(r=>assignRoleLabel[r]).join('、')}。`);}
 const expectedRules=replaceMode?[...existing.values()].filter(r=>rows.has(r.personId)).map(r=>({...r,roles:r.roles.slice()})):[],removals=expectedRules.filter(r=>!items.has(r.personId+'|'+r.date));
 const forced=new Map();for(const r of rules)if(!(replaceMode&&rows.has(r.personId))&&selected.has(r.personId)&&r.date.startsWith(month+'-')&&r.roles.length===2)forced.set(r.personId+'|'+r.date,{...r,role:['white','night','rest'].find(role=>!r.roles.includes(role))});for(const item of items.values())if(item.status!=='冲突')forced.set(item.personId+'|'+item.date,item);
 for(const p of people.filter(p=>selected.has(p.id))){const itemsForPerson=[...forced.values()].filter(r=>r.personId===p.id),off=itemsForPerson.filter(r=>r.role==='rest').length,work=itemsForPerson.length-off;if(off>days-22)warnings.push(`${p.name} 本月指定休息 ${off} 天，超过固定22天出勤所允许的 ${days-22} 天，生成排班前需调整。`);if(work>22)warnings.push(`${p.name} 本月指定工作 ${work} 天，超过22天出勤额度。`);let restRun=0,workRun=0,maxRun=0,maxRunEnd=0;for(let d=1;d<=days;d++){const date=month+'-'+String(d).padStart(2,'0'),r=forced.get(p.id+'|'+date);restRun=r?.role==='rest'?restRun+1:0;workRun=(r&&r.role!=='rest'||off===days-22&&r?.role!=='rest')?workRun+1:0;if(workRun>maxRun){maxRun=workRun;maxRunEnd=d;}if(restRun===5)warnings.push(`${p.name} 的指定班次存在连续休息超过4天的冲突。`);}if(maxRun>7)warnings.push(`${p.name} ${maxRunEnd-maxRun+1}–${maxRunEnd}日必须连续上班${maxRun}天。${workLimitMode==='auto'?'自动模式会按必要天数放宽该人员上限。':maxRun>Number(workLimitMode)?'超过当前上限，请提高上限或调整规则。':'在当前设置的上限内。'}`);}
 for(let day=1;day<=days;day++){const date=month+'-'+String(day).padStart(2,'0'),dayItems=[...forced.values()].filter(r=>r.date===date),off=new Set(dayItems.filter(r=>r.role==='rest').map(r=>r.personId)),nights=dayItems.filter(r=>r.role==='night').length;if(off.size>6)warnings.push(`${date} 已指定 ${off.size} 人休息，白班至少7人、夜班7人时每日最多允许6人休息。`);if(nights>7)warnings.push(`${date} 已指定 ${nights} 人夜班，超过每日7人夜班。`);for(const g of groups){const hit=g.personIds.filter(id=>off.has(id));if(hit.length>1)warnings.push(`${date} ${hit.map(id=>people.find(p=>p.id===id)?.name||id).join('、')} 同时指定休息，与不可同时轮休规则冲突。`);}}
 return {items:[...items.values()].sort((a,b)=>a.date.localeCompare(b.date)||a.personId.localeCompare(b.personId)),rows:[...rows.values()].map(r=>({...r,items:r.items.sort((a,b)=>a.date.localeCompare(b.date))})),errors,warnings,expectedRules,removals};
}
function batchRestDialog(){const calendar=activeCalendarId,month=smartMonth;let recognized=null,recognizedText='',recognizedRole='rest',recognizedReplace=false;
 modal('批量导入指定班次',`<div class="batch-rest-editor"><p class="hint">导入月份：<b>${esc(month)}</b>。每行填写姓名和日期，斜杠表示本月不同日期，1-15表示1日至15日。未标注班次的日期默认休息；同一人员同一天重复指定时，<b>先出现的班次优先</b>，后续重叠日期自动忽略。</p><label>未标注班次的默认值<select id="batchDefaultRole"><option value="rest">指定休息</option><option value="white">指定白班</option><option value="night">指定夜班</option></select></label><label class="calendar-self-check clear-month-option"><input type="checkbox" id="batchReplaceMode">覆盖名单内人员本月旧规则（未列出的旧日期将删除）</label><p class="hint">默认追加导入，保留未列出的旧规则。勾选覆盖后，仅同步名单内人员的当前月份，不会清除其他人员、其他月份或已发布排班。</p><label>粘贴排班名单<textarea id="batchRestInput" rows="9" placeholder="张三：5/10/16/17；夜班1-15；22/23&#10;李四：白班1-7；夜班8-12；休息14" required></textarea></label><label>备注（可选）<input name="reason" maxlength="200" placeholder="批量指定班次"></label><div class="batch-rest-tools"><button type="button" class="secondary" id="recognizeBatchRest">识别并预览</button><span class="muted-text">重复日期按先出现优先，姓名必须唯一匹配。</span></div><div id="batchRestResult" class="batch-rest-result"><div class="empty">粘贴名单后点击识别并预览。</div></div><label class="calendar-self-check"><input type="checkbox" name="autoGenerate" ${smartSelection.size===20?'checked':'disabled'}>保存后自动生成排班预览（不会自动应用或覆盖）</label></div>`,async b=>{if(activeCalendarId!==calendar||smartMonth!==month)throw Error('日历或月份已切换，请重新打开导入窗口');if(!recognized||recognizedText!==$('#batchRestInput').value||recognizedRole!==($('#batchDefaultRole').value||'rest')||recognizedReplace!==!!$('#batchReplaceMode').checked)throw Error('请先识别并检查预览');if(recognized.errors.length)throw Error('请先处理识别错误或冲突');if(!recognized.items.length)throw Error('暂无有效指定班次');if(recognizedReplace&&!confirm(`确认覆盖 ${month} 名单内 ${recognized.rows.length} 人的本月规则？将删除 ${recognized.removals.length} 条未列出的旧规则，并更新冲突或变更的规则。已发布排班不变。`))throw Error('已取消覆盖');data=await api('smart/exclusions',{action:recognizedReplace?'batch-replace':'batch-assign',month,items:recognized.items.map(({personId,personName,date,role,expected})=>({personId,personName,date,role,expected})),reason:b.reason,...(recognizedReplace?{expectedRules:recognized.expectedRules,confirm:true}:{})});smartPreview=null;if(b.autoGenerate==='on')setTimeout(()=>{if(page==='smart'&&smartStrategy==='rotation'&&activeCalendarId===calendar&&smartMonth===month)$('#generateSmart')?.click();},0);});
 const recognize=()=>{recognizedText=$('#batchRestInput').value;recognizedRole=$('#batchDefaultRole').value||'rest';recognizedReplace=!!$('#batchReplaceMode').checked;recognized=parseBatchRestText(recognizedText,month,data.people,smartSelection,data.smartExclusions||[],data.smartRestGroups||[],recognizedRole,smartMaxWorkDays,recognizedReplace);const counts=(recognizedReplace?['新增','更新','已存在']:['新增','补充排除','已存在','冲突']).map(status=>`${status} ${recognized.items.filter(i=>i.status===status).length} 条`).join(' · ');$('#batchRestResult').innerHTML=`<div class="batch-rest-count"><b>识别 ${recognized.rows.length} 人 / ${recognized.items.length} 个日期</b><small>${esc(counts)}${recognizedReplace?' · 删除 '+recognized.removals.length+' 条':''}</small></div>${recognized.errors.length?`<div class="batch-rest-errors"><b>需处理的问题（未保存）</b>${recognized.errors.map(e=>`<p>${esc(e)}</p>`).join('')}</div>`:''}${recognized.warnings.length?`<div class="smart-warning"><b>排班提示</b>${recognized.warnings.map(e=>`<p>${esc(e)}</p>`).join('')}</div>`:''}${recognized.rows.length?`<div class="batch-rest-preview-scroll"><table class="exclusion-table"><thead><tr><th>人员</th><th>指定班次及日期</th><th>条数</th></tr></thead><tbody>${recognized.rows.map(r=>`<tr><td><b>${esc(r.name)}</b></td><td>${r.items.map(item=>`<span class="badge ${item.status==='冲突'?'orange':item.status==='已存在'?'gray':item.role==='white'?'blue':item.role==='night'?'purple':'green'}" title="${esc(item.status==='更新'&&item.expected?'更新（原：'+exclusionDescription(item.expected.roles)+'）':item.status)}">${Number(item.date.slice(-2))}日 ${assignRoleLabel[item.role]}</span>`).join(' ')}</td><td>${r.items.length}</td></tr>`).join('')}</tbody></table></div>`:''}${recognizedReplace&&recognized.removals.length?`<div class="batch-replace-removals"><b>将删除 ${recognized.removals.length} 条未列出的旧规则</b><div class="batch-rest-preview-scroll"><table class="exclusion-table"><thead><tr><th>人员</th><th>原日期</th><th>原规则</th></tr></thead><tbody>${recognized.removals.map(rule=>`<tr><td>${esc(person(rule.personId).name)}</td><td>${esc(rule.date)}</td><td><span class="badge orange">${esc(exclusionDescription(rule.roles))}</span></td></tr>`).join('')}</tbody></table></div></div>`:''}`;$('#modalError').textContent=recognized.errors.length?'请修正名单并重新识别。':'';};$('#recognizeBatchRest').onclick=recognize;$('#batchDefaultRole').onchange=$('#batchReplaceMode').onchange=$('#batchRestInput').oninput=()=>{recognized=null;$('#batchRestResult').innerHTML='<div class="empty">名单已修改，请重新识别。</div>';$('#modalError').textContent='';};
}
function renderExclusionPanel(){const rules=exclusionRules(),active=rules.filter(r=>smartSelection.has(r.personId));$('#smartExclusionsPanel').innerHTML=`<div class="exclusion-head"><div><b>班次排除 <span class="badge ${active.length?'orange':'gray'}">${active.length} 条</span></b><p>指定休息、白班或夜班均可批量设置。规则只影响重新生成，不自动修改已有排班。</p></div><div class="exclusion-actions"><button type="button" class="secondary" id="viewExclusions">查看列表（${rules.length}）</button><button type="button" class="secondary" id="addExclusion">＋ 添加排除</button><button type="button" class="primary" id="batchRestImport">批量导入指定班次</button></div></div><p class="exclusion-foot">已保存 ${rules.length} 条规则 · 本次名单生效 ${active.length} 条。点击查看列表可搜索、编辑、跨页多选及批量删除。</p>`;$('#addExclusion').onclick=()=>exclusionDialog();$('#batchRestImport').onclick=batchRestDialog;$('#viewExclusions').onclick=exclusionListDialog;}
function exclusionListDialog(){
 const calendar=activeCalendarId,targetMonth=smartMonth,pageSize=15,selectedRules=new Map();let currentPage=1,busy=false;
 modal(`${esc(targetMonth)} 班次排除列表`,`<div class="exclusion-list-dialog"><div class="exclusion-list-tools"><input id="exclusionSearch" placeholder="搜索人员、日期、班次或备注" aria-label="搜索班次排除"><span id="exclusionListCount" class="muted-text"></span></div><div class="exclusion-batch-tools"><span id="exclusionSelectedCount" class="muted-text"></span><button type="button" class="secondary" id="selectFilteredExclusions">全选匹配项</button><button type="button" class="secondary" id="clearExclusionSelection">取消选择</button><button type="button" class="danger" id="deleteSelectedExclusions">批量删除</button></div><div id="exclusionListRows" class="exclusion-table-scroll"></div><div class="exclusion-list-pager"><button type="button" class="secondary" id="exclusionPrevPage">上一页</button><span id="exclusionPageInfo"></span><button type="button" class="secondary" id="exclusionNextPage">下一页</button></div></div>`,null,null,'关闭');
 const filteredRules=()=>{const q=($('#exclusionSearch').value||'').trim().toLowerCase();return exclusionRules().filter(r=>!q||[r.date,person(r.personId).name,exclusionDescription(r.roles),r.reason||''].join(' ').toLowerCase().includes(q));};
 const selectRule=r=>selectedRules.set(r.id,{...r,roles:r.roles.slice()});
 const inScope=()=>activeCalendarId===calendar&&smartMonth===targetMonth&&$('#modal').open;
 function draw(){const all=exclusionRules(),filtered=filteredRules(),pages=Math.max(1,Math.ceil(filtered.length/pageSize));currentPage=Math.min(Math.max(1,currentPage),pages);const rules=filtered.slice((currentPage-1)*pageSize,currentPage*pageSize),allOnPage=rules.length&&rules.every(r=>selectedRules.has(r.id)),anyOnPage=rules.some(r=>selectedRules.has(r.id));
 $('#exclusionListCount').textContent=`共 ${all.length} 条 · 匹配 ${filtered.length} 条`;$('#exclusionSelectedCount').textContent=`已选择 ${selectedRules.size} 条（可跨页）`;$('#exclusionPageInfo').textContent=`${currentPage} / ${pages}`;$('#exclusionPrevPage').disabled=currentPage<=1||busy;$('#exclusionNextPage').disabled=currentPage>=pages||busy;$('#selectFilteredExclusions').disabled=!filtered.length||busy;$('#clearExclusionSelection').disabled=!selectedRules.size||busy;$('#deleteSelectedExclusions').disabled=!selectedRules.size||busy;
 $('#exclusionListRows').innerHTML=rules.length?`<table class="exclusion-table"><thead><tr><th><input type="checkbox" id="selectExclusionPage" aria-label="全选本页" ${allOnPage?'checked':''} ${busy?'disabled':''}></th><th>日期</th><th>人员</th><th>排除班次</th><th>原因</th><th>操作</th></tr></thead><tbody>${rules.map(r=>`<tr><td><input type="checkbox" data-select-exclusion="${esc(r.id)}" aria-label="选择${esc(person(r.personId).name+' '+r.date)}" ${selectedRules.has(r.id)?'checked':''} ${busy?'disabled':''}></td><td>${esc(r.date)}</td><td><b>${esc(person(r.personId).name)}</b>${smartSelection.has(r.personId)?'':'<small class="exclusion-inactive">未选入本次名单</small>'}</td><td><span class="badge orange">${esc(exclusionDescription(r.roles))}</span></td><td>${esc(r.reason||'—')}</td><td><button type="button" class="text-button" data-edit-exclusion="${esc(r.id)}" ${busy?'disabled':''}>编辑</button><button type="button" class="text-button account-disable" data-delete-exclusion="${esc(r.id)}" ${busy?'disabled':''}>删除</button></td></tr>`).join('')}</tbody></table>`:'<div class="empty">没有符合条件的排除规则。</div>';
 if(rules.length){const header=$('#selectExclusionPage');header.indeterminate=anyOnPage&&!allOnPage;header.onchange=()=>{for(const r of rules){if(header.checked)selectRule(r);else selectedRules.delete(r.id);}draw();};}
 document.querySelectorAll('[data-select-exclusion]').forEach(b=>b.onchange=()=>{const r=rules.find(r=>r.id===b.dataset.selectExclusion);if(b.checked)selectRule(r);else selectedRules.delete(r.id);draw();});
 document.querySelectorAll('[data-edit-exclusion]').forEach(b=>b.onclick=()=>{if(busy||!inScope())return;const rule=all.find(r=>r.id===b.dataset.editExclusion);$('#modal').close();exclusionDialog(rule);});
 document.querySelectorAll('[data-delete-exclusion]').forEach(b=>b.onclick=async()=>{if(busy||!inScope()||!confirm('确定删除这条班次排除规则？'))return;const id=b.dataset.deleteExclusion;busy=true;draw();try{data=await api('smart/exclusions',{action:'delete',id});selectedRules.delete(id);smartPreview=null;smart();toast('排除规则已删除');}catch(error){toast(error.message);}finally{busy=false;if(inScope())draw();}});
 }
 $('#selectFilteredExclusions').onclick=()=>{if(busy)return;for(const r of filteredRules())selectRule(r);draw();};$('#clearExclusionSelection').onclick=()=>{if(busy)return;selectedRules.clear();draw();};
 $('#deleteSelectedExclusions').onclick=async()=>{if(busy||!inScope()||!selectedRules.size)return;const items=[...selectedRules.values()];if(!confirm(`确定删除 ${targetMonth} 已选中的 ${items.length} 条班次排除规则？已发布排班不变，规则仅影响重新生成。`))return;busy=true;draw();try{data=await api('smart/exclusions',{action:'batch-delete',month:targetMonth,items,confirm:true});selectedRules.clear();smartPreview=null;smart();toast(`已批量删除 ${items.length} 条排除规则`);}catch(error){toast(error.message);}finally{busy=false;if(inScope())draw();}};
 $('#exclusionSearch').onkeydown=e=>{if(e.key==='Enter')e.preventDefault();};$('#exclusionSearch').oninput=()=>{currentPage=1;draw();};$('#exclusionPrevPage').onclick=()=>{currentPage--;draw();};$('#exclusionNextPage').onclick=()=>{currentPage++;draw();};draw();
}
function exclusionDialog(rule=null){const list=data.people.filter(p=>smartSelection.has(p.id)||p.id===rule?.personId);if(!list.length){toast('请先选择排班人员');return;}const y=Number(smartMonth.slice(0,4)),m=Number(smartMonth.slice(5)),days=new Date(y,m,0).getDate(),dates=Array.from({length:days},(_,i)=>{const date=smartMonth+'-'+String(i+1).padStart(2,'0');return {id:date,name:date+' · '+weekdays[from(date).getDay()]};});modal(rule?'编辑班次排除':'添加班次排除',`<label>排班人员<select name="personId" required>${options(list,rule?.personId||'','请选择人员')}</select></label><label>指定日期<select name="date" required>${options(dates,rule?.date||'','请选择日期')}</select></label><div class="exclusion-options"><b>不允许安排的班次（可多选）</b>${Object.entries(exclusionRoleName).map(([role,label])=>`<label class="exclude-role-option"><input type="checkbox" name="exclude_${role}" ${rule?.roles.includes(role)?'checked':''}><span>${label}</span></label>`).join('')}</div><label>原因／备注（可选）<textarea name="reason" maxlength="200" placeholder="如：就医、家庭安排、特殊工作…">${esc(rule?.reason||'')}</textarea></label><p class="hint">同时排除白班和夜班即指定当天休息；排除休息表示当天必须出勤。不能同时排除全部班次。</p>`,async b=>{const roles=Object.keys(exclusionRoleName).filter(r=>b['exclude_'+r]==='on');if(!roles.length||roles.length===3)throw Error('请选择1至2个要排除的班次');data=await api('smart/exclusions',{action:'save',id:rule?.id,personId:b.personId,date:b.date,roles,reason:b.reason});smartPreview=null;});}
function renderRestGroupPanel(){const rules=data.smartRestGroups||[],active=rules.filter(g=>g.personIds.filter(id=>smartSelection.has(id)).length>=2);$('#smartRestGroupsPanel').innerHTML=`<div class="exclusion-head"><div><b>不可同时轮休 <span class="badge ${active.length?'orange':'gray'}">${active.length} 条</span></b><p>同一条规则中，任意日期最多允许1人休息。可以添加多组，允许人员交叉；当前日历长期生效，仅影响重新生成的固定20人排班。</p></div><button type="button" class="secondary" id="addRestGroup">＋ 添加规则</button></div>${rules.length?`<div class="exclusion-table-scroll"><table class="exclusion-table"><thead><tr><th>不可同时休息的人员</th><th>状态</th><th>备注</th><th>操作</th></tr></thead><tbody>${rules.map(g=>{const count=g.personIds.filter(id=>smartSelection.has(id)).length;return `<tr><td><b>${g.personIds.map(id=>esc(person(id).name)).join('、')}</b></td><td><span class="badge ${count>=2?'green':'gray'}">${count>=2?'生效':'未生效'}</span>${count!==g.personIds.length?`<small class="exclusion-inactive">本次选中 ${count}/${g.personIds.length} 人</small>`:''}</td><td>${esc(g.reason||'—')}</td><td><button type="button" class="text-button" data-edit-rest-group="${esc(g.id)}">编辑</button><button type="button" class="text-button account-disable" data-delete-rest-group="${esc(g.id)}">删除</button></td></tr>`;}).join('')}</tbody></table></div>`:'<div class="empty exclusion-empty">暂未设置。例如：张三和李四不能在同一天休息。</div>'}<p class="exclusion-foot">如果规则与指定休息或跨月交接冲突，系统会拒绝生成，不会跳过条件。</p>`;$('#addRestGroup').onclick=()=>restGroupDialog();document.querySelectorAll('[data-edit-rest-group]').forEach(b=>b.onclick=()=>restGroupDialog(rules.find(g=>g.id===b.dataset.editRestGroup)));document.querySelectorAll('[data-delete-rest-group]').forEach(b=>b.onclick=async()=>{if(!confirm('确定删除这条不可同时轮休规则？已保存的排班不会改变。'))return;try{data=await api('smart/rest-groups',{action:'delete',id:b.dataset.deleteRestGroup});smartPreview=null;smart();toast('轮休规则已删除');}catch(error){toast(error.message);}});}
function restGroupDialog(rule=null){const list=data.people.filter(p=>smartSelection.has(p.id)||rule?.personIds.includes(p.id));if(list.length<2){toast('请先选择至少两名排班人员');return;}modal(rule?'编辑不可同时轮休':'添加不可同时轮休',`<p class="hint">选择至少两名人员，同组人员每天最多一人可休息。</p><div class="roster-grid rest-group-picker">${list.map(p=>`<label class="roster-option"><input type="checkbox" name="group_${esc(p.id)}" ${rule?.personIds.includes(p.id)?'checked':''}><span>${esc(p.name)}</span></label>`).join('')}</div><label>备注（可选）<textarea name="reason" maxlength="200" placeholder="例如：须保证岗位至少有一人在岗">${esc(rule?.reason||'')}</textarea></label>`,async b=>{const personIds=list.filter(p=>b['group_'+p.id]==='on').map(p=>p.id);if(personIds.length<2)throw Error('请至少选择两名人员');data=await api('smart/rest-groups',{action:'save',id:rule?.id,personIds,reason:b.reason});smartPreview=null;});}
function renderFollowGroupPanel(){const rules=data.smartFollowGroups||[],isActive=g=>smartSelection.has(g.leaderId)&&g.followerIds.some(id=>smartSelection.has(id));$('#smartFollowGroupsPanel').innerHTML=`<div class="exclusion-head"><div><b>跟班规则 <span class="badge ${rules.some(isActive)?'orange':'gray'}">${rules.filter(isActive).length} 条</span></b><p>跟班人员与组长同时出勤时优先同班，遇到指定班次、夜班人数或交接限制时自动调整，允许独立排班，并在后续适合换班时尽量恢复跟班。休息独立安排。</p></div><button type="button" class="secondary" id="addFollowGroup">＋ 添加规则</button></div>${rules.length?`<div class="exclusion-table-scroll"><table class="exclusion-table"><thead><tr><th>组长</th><th>跟班人员</th><th>状态</th><th>备注</th><th>操作</th></tr></thead><tbody>${rules.map(g=>`<tr><td><b>${esc(person(g.leaderId).name)}</b></td><td>${g.followerIds.map(id=>esc(person(id).name)).join('、')}</td><td><span class="badge ${isActive(g)?'green':'gray'}">${isActive(g)?'生效':'未生效'}</span></td><td>${esc(g.reason||'—')}</td><td><button type="button" class="text-button" data-edit-follow-group="${esc(g.id)}">编辑</button><button type="button" class="text-button account-disable" data-delete-follow-group="${esc(g.id)}">删除</button></td></tr>`).join('')}</tbody></table></div>`:'<div class="empty exclusion-empty">暂未设置组长和跟班人员。</div>'}<p class="exclusion-foot">规则在当前日历长期生效，仅影响重新生成的固定20人排班。</p>`;$('#addFollowGroup').onclick=()=>followGroupDialog();document.querySelectorAll('[data-edit-follow-group]').forEach(b=>b.onclick=()=>followGroupDialog(rules.find(g=>g.id===b.dataset.editFollowGroup)));document.querySelectorAll('[data-delete-follow-group]').forEach(b=>b.onclick=async()=>{if(!confirm('确定删除这条跟班规则？已发布排班不会改变。'))return;try{data=await api('smart/follow-groups',{action:'delete',id:b.dataset.deleteFollowGroup});smartPreview=null;smart();toast('跟班规则已删除');}catch(error){toast(error.message);}});}
function followGroupCandidates(rule=null){const occupied=new Set((data.smartFollowGroups||[]).filter(g=>g.id!==rule?.id).flatMap(g=>[g.leaderId,...g.followerIds]));const own=new Set(rule?[rule.leaderId,...rule.followerIds]:[]);return data.people.filter(p=>own.has(p.id)||(smartSelection.has(p.id)&&!occupied.has(p.id)));}
function followGroupDialog(rule=null){const list=followGroupCandidates(rule);if(list.length<2){toast('剩余可分组人员不足两名，请编辑或删除已有规则');return;}modal(rule?'编辑跟班规则':'添加跟班规则',`<label>组长<select name="leaderId" id="followLeader" required><option value="">请选择组长</option>${list.map(p=>`<option value="${esc(p.id)}" ${rule?.leaderId===p.id?'selected':''}>${esc(p.name)}</option>`).join('')}</select></label><p class="hint">选择跟班人员（可多选），已加入其他跟班组的人不再列出。优先同班，必要时允许不同班，系统会尽量在后续换班时恢复跟班。</p><div class="roster-grid rest-group-picker">${list.map(p=>`<label class="roster-option"><input type="checkbox" name="follow_${esc(p.id)}" ${rule?.followerIds.includes(p.id)?'checked':''}><span>${esc(p.name)}</span></label>`).join('')}</div><label>备注（可选）<textarea name="reason" maxlength="200">${esc(rule?.reason||'')}</textarea></label>`,async b=>{const followerIds=list.filter(p=>p.id!==b.leaderId&&b['follow_'+p.id]==='on').map(p=>p.id);if(!b.leaderId||!followerIds.length)throw Error('请选择组长以及至少一名跟班人员');data=await api('smart/follow-groups',{action:'save',id:rule?.id,leaderId:b.leaderId,followerIds,reason:b.reason});smartPreview=null;});const sync=()=>{const leader=$('#followLeader').value;for(const p of list){const checkbox=document.querySelector(`[name="follow_${CSS.escape(p.id)}"]`);if(checkbox){checkbox.disabled=p.id===leader;if(checkbox.disabled)checkbox.checked=false;}}};$('#followLeader').onchange=sync;sync();}
function smartStrategyControl(){return `<div class="smart-strategy"><label for="smartStrategy">排班模式</label><select id="smartStrategy"><option value="rotation" ${smartStrategy==='rotation'?'selected':''}>固定20人 · 连续轮休 / 单休</option><option value="weekend" ${smartStrategy==='weekend'?'selected':''}>工作日正常上班 · 周末轮值</option></select></div>`;}
function switchSmartStrategy(value){smartStrategy=value;smartStrategyCalendar=activeCalendarId;smartStrategyMonth=smartMonth;smartPreview=null;smart();}
function smart(){
 if(!/^(20\d{2})-(0[1-9]|1[0-2])$/.test(smartMonth))smartMonth=key(new Date(Math.max(2000,Math.min(2099,month.getFullYear())),month.getMonth(),1)).slice(0,7);
 if(smartStrategyCalendar!==activeCalendarId||smartStrategyMonth!==smartMonth){const saved=data.smartMonths?.[smartMonth];smartStrategy=saved?(saved.mode==='weekend'?'weekend':'rotation'):smartStrategyCalendar!==activeCalendarId?'rotation':smartStrategy;smartStrategyCalendar=activeCalendarId;smartStrategyMonth=smartMonth;smartPreview=null;}
 if(smartStrategy==='weekend')weekendSmart();else rotationSmart();
 $('#smartStrategy').onchange=e=>switchSmartStrategy(e.target.value);
}
function rotationSmart(){
 const locked=!!data.smartRoster?.length;if(locked)smartSelection=new Set(data.smartRoster);else if(!smartSelection)smartSelection=new Set(data.people.length<=20?data.people.map(p=>p.id):[]);else smartSelection=new Set([...smartSelection].filter(id=>data.people.some(p=>p.id===id)));
 if(!/^(20\d{2})-(0[1-9]|1[0-2])$/.test(smartMonth))smartMonth=key(new Date(Math.max(2000,Math.min(2099,month.getFullYear())),month.getMonth(),1)).slice(0,7);const generated=data.smartMonths?.[smartMonth];
 $('#content').innerHTML=heading('智能排班','固定20人 · 每人出勤22天 · 夜班固定7人，白班不少于7人，每日最多6人休息。','<button class="secondary" id="backCalendar">返回日历</button>')+smartStrategyControl()+`<div class="smart-metrics">${card('固定人员','20','不固定白班与夜班组','♙','blue')}${card('每人月出勤','22','固定22天，不多不少','◷','green')}${card('每日夜班','7','每一天严格7人','☾','purple')}${card('每日白班','≥7','每日最多6人休息','☀','orange')}</div><section class="smart-panel"><div class="smart-panel-title"><div><h2>1 · 选择排班月份与人员</h2><p>首次生成后，固定20人名单会保留供以后月份使用。</p></div>${locked?'<span class="badge green">名单已锁定</span>':''}</div><div class="smart-month-row"><div class="month-field"><b>排班月份</b>${smartMonthSelectors()}</div><div id="smartMonthStatus">${generated?'<span class="badge green">本月已生成</span>':'<span class="badge gray">尚未生成</span>'}</div></div><div class="roster-bar"><b>固定人员名单 <span id="rosterCount"></span></b><div>${locked?'':'<button type="button" id="rosterAll" class="text-button">选择前20人</button> <button type="button" id="rosterClear" class="text-button">清除选择</button>'} <button type="button" class="secondary" id="bulkRoster">＋ 批量录入人员</button></div></div><div class="roster-grid">${data.people.map(p=>`<label class="roster-option"><input type="checkbox" data-roster="${esc(p.id)}" ${smartSelection.has(p.id)?'checked':''} ${locked?'disabled':''}><span>${esc(p.name)}${p.department?`<small>${esc(p.department)}</small>`:''}</span></label>`).join('')||'<div class="empty">暂无人员，请先批量录入20名人员</div>'}</div><div class="smart-rules"><b>生成规则</b><p>每人每月固定出勤22天，每日夜班严格7人、白班至少7人；休息每日最多6人，白班与休息人数按实际需求自动安排，不设固定月休或白夜班组。禁止连续出勤期间直接由夜班切换白班（包含跨月），优先保持班次稳定。</p><p>月初参考上月最后一天：原夜班人员在1号只能继续夜班或休息，禁止直接转白班；不固定休息人数及连续休息天数。尚未建立白班/夜班时，默认 08:00–20:00 / 20:00–次日08:00。节假日仅作标识，不改变出勤目标。</p></div><div class="smart-actions"><span id="rosterHint" class="muted-text"></span><button type="button" id="generateSmart" class="primary">✦ 生成排班预览</button></div><div id="smartError" class="error"></div></section><div id="smartPreview"></div>`;
 const loadRestMode=()=>{smartRestMode=data.smartMonths?.[smartMonth]?.summary?.restMode==='continuous'?'continuous':'single';const saved=data.smartMonths?.[smartMonth]?.summary?.maxWorkDays;smartMaxWorkDays=Number.isInteger(saved)&&saved>=7&&saved<=22?String(saved):'auto';smartOptimization=data.smartMonths?.[smartMonth]?.summary?.optimization??(data.smartFollowGroups?.length?'follow':'min-cross');smartModeMonth=smartMonth;smartModeCalendar=activeCalendarId;};
 if(smartModeMonth!==smartMonth||smartModeCalendar!==activeCalendarId)loadRestMode();
 const restOptions=`<section class="rest-mode-panel"><b>轮休模式</b><div class="rest-mode-options"><label class="rest-mode-option"><input type="radio" name="restMode" value="continuous" ${smartRestMode==='continuous'?'checked':''}><span><b>连续轮休</b><small>每次至少连休2天，按下方上班上限、连续休息最多4天；短月可能需要允许单休。</small></span></label><label class="rest-mode-option"><input type="radio" name="restMode" value="single" ${smartRestMode==='single'?'checked':''}><span><b>允许单休（默认）</b><small>可以安排单日休息，也允许连休，尽量减少换班次数。默认优先连续上班不超过7天，连续休息不超过4天。</small></span></label></div><div class="work-limit-option"><label>连续上班上限<select id="smartWorkLimit"><option value="auto" ${smartMaxWorkDays==='auto'?'selected':''}>7天优先，必要时自动放宽（默认）</option>${Array.from({length:16},(_,i)=>i+7).map(n=>`<option value="${n}" ${smartMaxWorkDays===String(n)?'selected':''}>严格最多 ${n} 天</option>`).join('')}</select></label><p class="muted-text">自动模式仅对因指定班次无法满足7天的人员放宽到必要天数，其余人员保持7天；连续休息仍最多4天。</p></div>${data.smartFollowGroups?.length?`<div class="work-limit-option"><label>排班优化目标<select id="smartOptimization"><option value="follow" ${smartOptimization==='follow'?'selected':''}>兼顾跟班与叉班</option><option value="min-cross" ${smartOptimization==='min-cross'?'selected':''}>均衡下尽量少叉班</option></select></label><p class="muted-text">两种目标都优先让每人白班、夜班各至少8天。兼顾跟班会提高共同出勤日期的同班率，可能增加叉班。</p></div>`:''}</section>`;
$('#content').innerHTML=$('#content').innerHTML.replace('<div class="smart-actions">',restOptions+'<section class="smart-exclusions" id="smartExclusionsPanel"></section><section class="smart-exclusions" id="smartRestGroupsPanel"></section><section class="smart-exclusions" id="smartFollowGroupsPanel"></section><div class="smart-actions">');renderExclusionPanel();renderRestGroupPanel();renderFollowGroupPanel();
 const updateMonthStatus=()=>{const saved=data.smartMonths?.[smartMonth];$('#smartMonthStatus').innerHTML=!saved?'<span class="badge gray">尚未生成</span>':saved.summary?.attendance===22&&saved.summary?.mixedCount===20&&saved.summary?.minWhite>=7?'<span class="badge green">本月已生成</span>':'<span class="badge orange">本月已生成 · 旧规则（可重新生成）</span>';};updateMonthStatus();
 const update=()=>{const n=smartSelection.size;$('#rosterCount').textContent=`${n} / 20`;$('#rosterCount').className=n===20?'badge green':'badge orange';$('#rosterHint').textContent=n<20?`还需选择 ${20-n} 人。`:n===20?'人员配置已满足生成条件。':'请选择恰好20人。';$('#generateSmart').disabled=n!==20||!smartMonth;};
 const invalidate=()=>{smartPreview=null;$('#smartPreview').innerHTML='';$('#smartError').textContent='';update();renderExclusionPanel();renderRestGroupPanel();renderFollowGroupPanel();};
 $('#content').querySelector?.('.smart-rules')?.insertAdjacentHTML('beforeend','<p class="rest-rule"><b>班次均衡：</b>每个人当月必须同时有白班和夜班，禁止整月只上单一班次。优先让每人白班、夜班各至少8天。当前搜索找不到时，预览会列出未达标人员。</p>');
 document.querySelectorAll('input[name="restMode"]').forEach(el=>el.onchange=()=>{if(el.checked){smartRestMode=el.value;invalidate();}});$('#smartWorkLimit').onchange=e=>{smartMaxWorkDays=e.target.value;invalidate();};
 const optimizationInput=$('#smartOptimization');
 if(optimizationInput)optimizationInput.onchange=e=>{smartOptimization=e.target.value;invalidate();};
 $('#backCalendar').onclick=()=>go('calendar');$('#bulkRoster').onclick=bulkRosterDialog;bindSmartMonthPicker();$('#smartMonth').onchange=()=>{const target=$('#smartMonth').value;if(!validMonth(target)){$('#smartMonth').value=smartMonth;return;}smartMonth=target;if(data.smartMonths?.[smartMonth]?.mode==='weekend'){smartPreview=null;smart();return;}smartStrategyMonth=smartMonth;loadRestMode();$('#smartWorkLimit').value=smartMaxWorkDays;if(optimizationInput)optimizationInput.value=smartOptimization;document.querySelectorAll('input[name="restMode"]').forEach(el=>el.checked=el.value===smartRestMode);updateMonthStatus();invalidate();};
 document.querySelectorAll('[data-roster]').forEach(box=>box.onchange=()=>{if(box.checked){if(smartSelection.size>=20){box.checked=false;toast('固定名单最多20人');return;}smartSelection.add(box.dataset.roster);}else smartSelection.delete(box.dataset.roster);invalidate();});
 if(!locked){$('#rosterAll').onclick=()=>{smartSelection=new Set(data.people.slice(0,20).map(p=>p.id));smartPreview=null;smart();};$('#rosterClear').onclick=()=>{smartSelection=new Set();smartPreview=null;smart();};}
 $('#generateSmart').onclick=async()=>{const button=$('#generateSmart'),request={month:smartMonth,roster:[...smartSelection],restMode:smartRestMode,optimization:smartOptimization,maxWorkDays:smartMaxWorkDays==='auto'?'auto':Number(smartMaxWorkDays)},calendar=activeCalendarId,current=()=>page==='smart'&&calendar===activeCalendarId&&request.month===smartMonth&&request.restMode===smartRestMode&&request.optimization===smartOptimization&&String(request.maxWorkDays)===smartMaxWorkDays&&request.roster.every(id=>smartSelection.has(id))&&button===$('#generateSmart');button.disabled=true;button.textContent='正在生成…';$('#smartError').textContent='';try{const plan=await api('smart/preview',request);if(!current())return;smartPreview=plan;renderSmartPreview(smartPreview);$('#smartPreview').scrollIntoView({behavior:'smooth',block:'start'});}catch(error){if(current()){smartPreview=null;$('#smartPreview').innerHTML='';$('#smartError').textContent=error.message;}}finally{if(button===$('#generateSmart')){button.textContent='✦ 生成排班预览';update();}}};
 update();if(smartPreview)renderSmartPreview(smartPreview);
}
function weekendSmart(){
 const saved=data.smartMonths?.[smartMonth],prior=Object.entries(data.smartMonths||{}).filter(([m,p])=>m<smartMonth&&p.mode==='weekend').sort((a,b)=>b[0].localeCompare(a[0]))[0]?.[1],context=activeCalendarId+'|'+smartMonth;
 if(weekendContext!==context){const source=saved?.mode==='weekend'?saved:prior;weekendSelection=(source?.roster||data.people.map(p=>p.id)).filter(id=>data.people.some(p=>p.id===id));weekendShiftIds=Object.fromEntries(Object.entries(source?.roleShiftIds||{}).filter(([,id])=>data.shifts.some(s=>s.id===id)));const legacy=saved?.mode==='weekend'&&saved.weekends?.[0];weekendStartAnchor=prior?{}:saved?.startAnchor?{...saved.startAnchor}:legacy?{date:legacy.saturday.startsWith(smartMonth)?legacy.saturday:smartMonth+'-01',personId:legacy.personId}:{};weekendContext=context;smartPreview=null;}
 const timed=data.shifts.filter(s=>s.start&&s.end&&s.start!==s.end),rest=data.shifts.filter(s=>!s.start&&!s.end),shiftField=(role,label,items)=>`<label>${label}<select data-weekend-shift="${role}" required>${options(items.map(s=>({...s,name:s.start?s.name+'（'+time(s)+'）':s.name})),weekendShiftIds[role]||'','请选择当前日历的班次')}</select></label>`;
 const [year,mon]=smartMonth.split('-').map(Number),weekendDates=Array.from({length:new Date(year,mon,0).getDate()},(_,i)=>key(new Date(year,mon-1,i+1))).filter(date=>[0,6].includes(from(date).getDay())),anchorReady=!!prior||(weekendDates.includes(weekendStartAnchor.date)&&weekendSelection.includes(weekendStartAnchor.personId)),shiftsReady=timed.some(s=>s.id===weekendShiftIds.work)&&timed.some(s=>s.id===weekendShiftIds.duty)&&rest.some(s=>s.id===weekendShiftIds.rest);
 const startFields=prior?'<div class="hint">已有往期周末轮值，本月将按最近一次实际值班记录自动续排。</div>':`<section class="weekend-order"><h3>首次轮值起点</h3><p class="muted-text">指定本月一个周六或周日及当天值班人员，之后按名单循环。该日期之前的本月周末会向前反推。</p><div class="weekend-shifts"><label>起始值班日期<select id="weekendStartDate" required>${options(weekendDates.map(date=>({id:date,name:date+' · '+weekdays[from(date).getDay()]})),weekendStartAnchor.date||'','请选择周末日期')}</select></label><label>起始值班人员<select id="weekendStartPerson" required>${options(weekendSelection.map(id=>({id,name:person(id).name})),weekendSelection.includes(weekendStartAnchor.personId)?weekendStartAnchor.personId:'','请选择轮值人员')}</select></label></div></section>`;
 $('#content').innerHTML=heading('智能排班','工作日正常上班，周末按你设定的人员顺序轮值。','<button class="secondary" id="backCalendar">返回日历</button>')+smartStrategyControl()+`<div class="smart-metrics">${card('轮值人数',weekendSelection.length,'无固定人数限制','♙','blue')}${card('工作日','周一至周五','所选人员正常上班','◷','green')}${card('周末值班','1人','周六、周日同一人','☀','orange')}${card('跨月','自动衔接','继续上次轮值顺序','↻','purple')}</div><section class="smart-panel"><div class="smart-panel-title"><div><h2>1 · 设置月份与轮值人员</h2><p>选择人员后，拖动左侧手柄调整轮值顺序，也可一键置顶。</p></div>${saved?'<span class="badge green">本月已生成</span>':''}</div><div class="smart-month-row"><div class="month-field"><b>排班月份</b>${smartMonthSelectors()}</div></div><div class="roster-bar"><b>参与人员</b><div><button class="text-button" id="weekendAll">选择全部</button> <button class="text-button" id="weekendClear">清除选择</button> <button class="secondary" id="bulkRoster">＋ 批量录入人员</button></div></div><div class="roster-grid">${data.people.map(p=>`<label class="roster-option"><input type="checkbox" data-weekend-person="${esc(p.id)}" ${weekendSelection.includes(p.id)?'checked':''}><span>${esc(p.name)}</span></label>`).join('')||'<div class="empty">暂无人员，请先录入。</div>'}</div><div class="weekend-order"><h3>周末轮值顺序</h3><p class="muted-text">按名单循环，首次以指定日期和人员为起点；之后自动续排。</p>${weekendSelection.map((id,i)=>`<div class="weekend-order-row sortable-row" data-sort-row="${esc(id)}">${sortGrip(id,person(id).name)}<span class="badge blue">${i+1}</span><b>${esc(person(id).name)}</b><div><button class="secondary" data-weekend-move="${esc(id)}" data-direction="top" ${i===0?'disabled':''}>置顶</button></div></div>`).join('')||'<div class="empty">请选择参与人员。</div>'}</div><div class="weekend-shifts">${shiftField('work','工作日班次',timed)}${shiftField('duty','周末值班班次',timed)}${shiftField('rest','周末休息班次',rest)}</div>${startFields}${!shiftsReady?'<p class="hint">请先选择三个班次；如当前日历缺少合适的班次，请到班次管理添加。</p>':''}<div class="hint">按自然星期计算：周一至周五全员上班，周六、周日同一人值班，其余人休息。节假日、调休不改变此轮值规则。原固定20人轮休及其排除条件不适用于本模式。</div><div class="smart-actions"><span class="muted-text">已选 ${weekendSelection.length} 人</span><button id="generateSmart" class="primary" ${weekendSelection.length&&shiftsReady&&anchorReady?'':'disabled'}>✦ 生成排班预览</button></div><div id="smartError" class="error"></div></section><div id="smartPreview"></div>`;
 const rerender=()=>{smartPreview=null;smart();};$('#backCalendar').onclick=()=>go('calendar');$('#bulkRoster').onclick=bulkRosterDialog;$('#weekendAll').onclick=()=>{weekendSelection=[...weekendSelection,...data.people.map(p=>p.id).filter(id=>!weekendSelection.includes(id))];rerender();};$('#weekendClear').onclick=()=>{weekendSelection=[];rerender();};
 bindSmartMonthPicker();$('#smartMonth').onchange=()=>{const target=$('#smartMonth').value;if(!validMonth(target)){$('#smartMonth').value=smartMonth;return;}smartMonth=target;rerender();};
 document.querySelectorAll('[data-weekend-person]').forEach(el=>el.onchange=()=>{const id=el.dataset.weekendPerson;weekendSelection=el.checked?[...weekendSelection.filter(x=>x!==id),id]:weekendSelection.filter(x=>x!==id);rerender();});
 const reorderWeekend=(id,target)=>{const next=moveShiftOrder(weekendSelection,id,target);if(!next)return;weekendSelection=next;rerender();};
 document.querySelectorAll('[data-weekend-move]').forEach(el=>el.onclick=()=>reorderWeekend(el.dataset.weekendMove,0));bindDragSort(reorderWeekend);
 document.querySelectorAll('[data-weekend-shift]').forEach(el=>el.onchange=()=>{weekendShiftIds[el.dataset.weekendShift]=el.value;rerender();});
 if(!prior){$('#weekendStartDate').onchange=e=>{weekendStartAnchor.date=e.target.value;rerender();};$('#weekendStartPerson').onchange=e=>{weekendStartAnchor.personId=e.target.value;rerender();};}
 $('#generateSmart').onclick=async()=>{const button=$('#generateSmart'),request={mode:'weekend',month:smartMonth,roster:[...weekendSelection],shiftIds:{...weekendShiftIds},...(!prior?{startAnchor:{...weekendStartAnchor}}:{})},calendar=activeCalendarId,current=()=>page==='smart'&&smartStrategy==='weekend'&&calendar===activeCalendarId&&smartMonth===request.month&&JSON.stringify(weekendSelection)===JSON.stringify(request.roster)&&JSON.stringify(weekendShiftIds)===JSON.stringify(request.shiftIds)&&(!request.startAnchor||JSON.stringify(weekendStartAnchor)===JSON.stringify(request.startAnchor))&&button===$('#generateSmart');button.disabled=true;button.textContent='正在生成…';$('#smartError').textContent='';try{const plan=await api('smart/preview',request);if(!current())return;plan.requestShiftIds=request.shiftIds;plan.requestStartAnchor=request.startAnchor;smartPreview=plan;renderWeekendPreview(plan);}catch(error){if(current())$('#smartError').textContent=error.message;}finally{if(current()){button.disabled=false;button.textContent='✦ 生成排班预览';}}};
 if(smartPreview?.mode==='weekend')renderWeekendPreview(smartPreview);
}
let previewPageSize='20',previewDensity='compact';
function previewPageRange(total,size,page){const limit=size==='all'?Math.max(1,total):Number(size),pages=Math.max(1,Math.ceil(total/limit)),current=Math.max(1,Math.min(page,pages));return {page:current,pages,start:(current-1)*limit,end:Math.min(total,current*limit)};}
function previewTableControls(){return `<div class="preview-table-controls"><label>每页显示 <select class="preview-page-size" aria-label="每页显示人员行数">${['10','15','20','30','50','all'].map(n=>`<option value="${n}" ${previewPageSize===n?'selected':''}>${n==='all'?'全部':n+' 行'}</option>`).join('')}</select></label><label>显示密度 <select class="preview-density" aria-label="排班表显示密度"><option value="compact" ${previewDensity==='compact'?'selected':''}>紧凑</option><option value="comfortable" ${previewDensity==='comfortable'?'selected':''}>宽松</option></select></label><div class="preview-pagination"><button type="button" class="secondary preview-page-prev" aria-label="上一页">‹ 上一页</button><span class="preview-page-status" aria-live="polite"></span><button type="button" class="secondary preview-page-next" aria-label="下一页">下一页 ›</button></div><span class="preview-table-note">汇总按全部人员计算</span><button type="button" class="secondary preview-fullscreen">⛶ 全屏</button></div>`;}
function bindPreviewTableControls(){const wrap=$('#smartPreview').querySelector?.('.preview-table-wrap');if(!wrap)return;const rows=[...wrap.querySelectorAll('tbody tr:not(.matrix-total)')],size=wrap.querySelector('.preview-page-size'),prev=wrap.querySelector('.preview-page-prev'),next=wrap.querySelector('.preview-page-next'),status=wrap.querySelector('.preview-page-status'),full=wrap.querySelector('.preview-fullscreen'),scroll=wrap.querySelector('.smart-matrix-scroll');let page=1;function draw(){const r=previewPageRange(rows.length,previewPageSize,page);page=r.page;rows.forEach((row,i)=>{row.hidden=i<r.start||i>=r.end;});prev.disabled=page===1;next.disabled=page===r.pages;status.textContent=`${rows.length?r.start+1:0}–${r.end} / ${rows.length} 人 · ${page}/${r.pages} 页`;scroll.scrollTop=0;}
 const density=wrap.querySelector('.preview-density'),applyDensity=()=>wrap.classList.toggle('preview-compact',previewDensity==='compact');density.onchange=()=>{previewDensity=density.value;applyDensity();};applyDensity();size.onchange=()=>{previewPageSize=size.value;page=1;draw();};prev.onclick=()=>{page--;draw();};next.onclick=()=>{page++;draw();};const expanded=()=>document.fullscreenElement===wrap||wrap.classList.contains('preview-expanded'),syncFull=()=>{full.textContent=expanded()?'退出全屏':'⛶ 全屏';};full.onclick=async()=>{try{if(document.fullscreenElement===wrap)await document.exitFullscreen();else if(wrap.classList.contains('preview-expanded'))wrap.classList.remove('preview-expanded');else if(wrap.requestFullscreen)await wrap.requestFullscreen();else wrap.classList.add('preview-expanded');syncFull();}catch{toast('当前浏览器未能进入全屏，请重试');}};wrap.addEventListener('fullscreenchange',syncFull);wrap.addEventListener('keydown',e=>{if(e.key==='Escape'&&wrap.classList.contains('preview-expanded')){wrap.classList.remove('preview-expanded');syncFull();}});draw();}
function previousPreviewColumn(plan,labels){const first=from(plan.month+'-01');first.setDate(0);const date=key(first),entries=new Map();for(const e of data.entries||[]){if(e.date!==date)continue;if(!entries.has(e.personId))entries.set(e.personId,[]);entries.get(e.personId).push(e);}const roleFor=id=>Object.keys(plan.roleShifts).find(role=>plan.roleShifts[role].id===id),header=`<th class="previous-preview-date" title="${date} · 已有排班，仅供参考">上月<br>${first.getMonth()+1}/${first.getDate()}${holidayMarker(date,false)}</th>`,cell=id=>{const records=entries.get(id)||[];if(!records.length)return `<td class="previous-preview-cell previous-preview-empty" title="${date} 无排班记录">—</td>`;return `<td class="previous-preview-cell" title="${esc(date+' '+records.map(e=>shift(e.shiftId).name).join('、'))}">${records.map(e=>{const role=roleFor(e.shiftId);return `<span class="${role?'role-'+role:''}">${esc(labels[role]||shift(e.shiftId).name)}</span>`;}).join(' / ')}</td>`;};return {header,cell,total:'<td class="previous-preview-cell previous-preview-empty" title="不计入本月统计">—</td>'};}
function renderWeekendPreview(plan){const s=plan.summary,roles={work:'上',duty:'值',rest:'休'},by=new Map(plan.entries.map(e=>[e.personId+'|'+e.date,e])),previous=previousPreviewColumn(plan,roles);
 const dates=plan.daily.map(d=>d.date),total=(role)=>plan.daily.reduce((n,d)=>n+d[role],0);
 $('#smartPreview').innerHTML=`<section class="smart-panel smart-result"><div class="smart-panel-title"><div><h2>2 · ${esc(plan.month)} 周末轮值预览</h2><p>仅预览，确认后才写入日历。</p></div><span class="badge green">每个周末1人值班</span></div><div class="preview-summary"><div><span>人员</span><b>${s.people} 人</b></div><div><span>正常工作日</span><b>${s.workdays} 天</b></div><div><span>周末轮值</span><b>${s.weekendCount} 个</b></div><div><span>周末值班天数</span><b>${s.weekendDays} 天</b></div></div><div class="weekend-order"><h3>本月周末值班安排</h3>${plan.weekends.map(w=>`<div class="weekend-order-row"><span>${esc(w.saturday)} ～ ${esc(w.sunday)}</span><b>${esc(person(w.personId).name)}</b></div>`).join('')}</div>${plan.warnings.map(w=>`<div class="smart-warning">${esc(w)}</div>`).join('')}<div class="matrix-head"><b>整月排班表</b><span>上：${esc(plan.roleShifts.work.name)} · 值：${esc(plan.roleShifts.duty.name)} · 休：${esc(plan.roleShifts.rest.name)}</span></div><div class="preview-table-wrap">${previewTableControls()}<div class="smart-matrix-scroll"><table class="smart-matrix weekend-matrix"><thead><tr><th class="sticky-name">人员</th>${previous.header}${dates.map(d=>`<th>${Number(d.slice(-2))}${holidayMarker(d,false)}</th>`).join('')}<th>正常班</th><th>值班</th><th>出勤</th><th>休息</th></tr></thead><tbody>${statsInPeopleOrder(plan.stats).map(st=>`<tr><td class="sticky-name"><b>${esc(person(st.personId).name)}</b></td>${previous.cell(st.personId)}${dates.map(d=>{const e=by.get(st.personId+'|'+d);return `<td class="role-${e.role}" title="${esc(d+' '+plan.roleShifts[e.role].name)}">${roles[e.role]}</td>`;}).join('')}<td>${st.work}</td><td>${st.duty}</td><td>${st.attendance}</td><td>${st.rest}</td></tr>`).join('')}${['work','duty','rest'].map(role=>`<tr class="matrix-total"><td class="sticky-name">${esc(plan.roleShifts[role].name)}人数</td>${previous.total}${plan.daily.map(d=>`<td>${d[role]}</td>`).join('')}<td colspan="4">合计 ${total(role)} 人次</td></tr>`).join('')}</tbody></table></div></div>${plan.existingCount?`<label class="replace-confirm"><input id="replaceSmart" type="checkbox">确认覆盖本月所选人员的 ${plan.existingCount} 条现有排班。</label>`:''}<div class="smart-actions"><button class="primary" id="publishSmart" ${plan.existingCount?'disabled':''}>确认应用到日历</button></div><div id="publishError" class="error"></div></section>`;
 bindPreviewTableControls();
 if(plan.existingCount)$('#replaceSmart').onchange=e=>{$('#publishSmart').disabled=!e.target.checked;};$('#publishSmart').onclick=async()=>{const button=$('#publishSmart');button.disabled=true;try{data=await api('smart/publish',{mode:'weekend',month:plan.month,roster:plan.roster,shiftIds:plan.requestShiftIds||Object.fromEntries(Object.entries(plan.roleShifts).map(([role,s])=>[role,s.id])),startAnchor:plan.requestStartAnchor,signature:plan.signature,replace:!!$('#replaceSmart')?.checked});selected=plan.month+'-01';month=from(selected);view='month';personFilter='';shiftFilter='';smartPreview=null;go('calendar');toast('周末轮值排班已应用到日历');}catch(error){$('#publishError').textContent=error.message;button.disabled=false;}};
}
function followPreviewGroups(plan){const order=new Map(data.people.map((p,i)=>[p.id,i])),groups=(plan.followGroups||[]).slice().sort((a,b)=>(order.get(a.leaderId)??Infinity)-(order.get(b.leaderId)??Infinity)),members=new Map();const add=(id,number,role)=>{if(!members.has(id))members.set(id,[]);members.get(id).push({number,role});};const badge=(number,role)=>`<span class="follow-group-badge follow-color-${(number-1)%10}">第${number}组${role?' · '+role:''}</span>`;groups.forEach((g,i)=>{add(g.leaderId,i+1,'组长');g.followerIds.forEach(id=>add(id,i+1,'跟班'));});const legend=groups.length?`<div class="follow-group-legend"><b>跟班分组</b>${groups.map((g,i)=>`<div>${badge(i+1,'')}<strong>${esc(person(g.leaderId).name)}</strong><span> → ${g.followerIds.map(id=>esc(person(id).name)).join('、')}</span></div>`).join('')}</div>`:'';return {legend,has:id=>members.has(id),badges:id=>(members.get(id)||[]).map(m=>badge(m.number,m.role)).join('')};}
function renderSmartPreview(plan){const s=plan.summary,days=Array.from({length:s.days},(_,i)=>i+1),byPerson=new Map();for(const e of plan.entries){if(!byPerson.has(e.personId))byPerson.set(e.personId,[]);byPerson.get(e.personId).push(e);}
 const stats=statsInPeopleOrder(plan.stats),roleLabel={white:'白',night:'夜',rest:'休'},roleFull=Object.fromEntries(Object.entries(plan.roleShifts).map(([role,s])=>[role,s.name])),rangeLabel=(a,b)=>a===b?String(a):a+'–'+b,previous=previousPreviewColumn(plan,roleLabel),followVisual=followPreviewGroups(plan);
 const quality=`<div class="rest-quality"><div><b>${(plan.restMode||s.restMode)==='single'?'允许单休 · 少换班优先':'连续轮休已优化'}</b><span>连续休息最长 ${s.maxBoundaryRestStreak??s.maxRestBlock} 天（≤4天）</span></div><div><b>${s.singleRestDays} 人次</b><span>单日孤休</span></div><div><b>${s.maxBoundaryWorkStreak??s.maxWorkStreak} 天</b><span>最长连续出勤（${s.maxWorkDays==='auto'?'自动上限 '+(s.maxAllowedWorkDays??7):'上限 '+(s.maxWorkDays??7)}天）</span></div><div><b>${s.shiftChanges} 次</b><span>全月白夜班切换 · 每人最多 ${s.maxPersonShiftChanges} 次</span></div><div><b>${s.crossShifts??0} 次</b><span>叉班 · 每人最多 ${s.maxPersonCrossShifts??0} 次</span></div></div>`;
 $('#smartPreview').innerHTML=`<section class="smart-panel smart-result"><div class="smart-panel-title"><div><h2>2 · ${esc(plan.month)} 排班预览</h2><p>仅预览，尚未写入日历。确认后才保存排班。</p></div><span class="badge green">20人均出勤22天 · 7夜 · 至少7白</span></div><div class="preview-summary"><div><span>每人固定出勤</span><b>${s.attendance} 天</b><small>全月 ${s.totalAttendance} 人次</small></div><div><span>每日夜班</span><b>${s.night} 人</b><small>每天固定不变</small></div><div><span>每日白班</span><b>${rangeLabel(s.minWhite,s.maxWhite)} 人</b><small>每日不少于7人</small></div><div><span>每人实际月休</span><b>${s.restDays} 天</b><small>每日 ${rangeLabel(s.minDailyRest,s.maxDailyRest)} 人休息</small></div></div>${quality}<div class="smart-groups"><div class="role-white"><b>${esc(roleFull.white)}时段</b><small>${esc(plan.roleShifts.white.start)}–${esc(plan.roleShifts.white.end)} · 每日至少7人</small></div><div class="role-night"><b>${esc(roleFull.night)}时段</b><small>${esc(plan.roleShifts.night.start)}–次日${esc(plan.roleShifts.night.end)} · 每日7人</small></div></div>${plan.handover?`<div class="smart-transition"><b>月初换班衔接：</b> 休息：${plan.handover.restIds.map(id=>esc(person(id).name)).join('、')||'无'}；继续夜班：${(plan.handover.nightIds||[]).map(id=>esc(person(id).name)).join('、')||'无'}。</div>`:''}${plan.warnings.map(w=>`<div class="smart-warning">${esc(w)}</div>`).join('')}${followVisual.legend}<div class="matrix-head"><b>整月排班表</b><span><i class="matrix-key role-white">白</i> ${esc(roleFull.white)} <i class="matrix-key role-night">夜</i> ${esc(roleFull.night)} <i class="matrix-key role-rest">休</i> ${esc(roleFull.rest)}</span></div><div class="preview-table-wrap">${previewTableControls()}<div class="smart-matrix-scroll"><table class="smart-matrix"><thead><tr><th class="sticky-name">人员</th>${previous.header}${days.map(day=>`<th>${day}</th>`).join('')}<th>白班</th><th>夜班</th><th>出勤</th><th>月休</th><th>换班次数</th><th>最长出勤</th></tr></thead><tbody>${stats.map(st=>`<tr><td class="sticky-name${followVisual.has(st.personId)?' follow-group-name':''}"><b>${esc(person(st.personId).name)}</b>${followVisual.badges(st.personId)}</td>${previous.cell(st.personId)}${byPerson.get(st.personId).map(e=>`<td class="role-${e.role}" title="${esc(e.date+' '+person(e.personId).name+' '+roleFull[e.role])}">${roleLabel[e.role]}</td>`).join('')}<td>${st.white}</td><td>${st.night}</td><td><b class="attendance-ok">${st.attendance}</b></td><td>${st.rest}</td><td>${st.shiftChanges}</td><td>${st.boundaryWorkStreak>7?`<span class="badge orange" title="该人员上限 ${st.workLimit} 天">${st.boundaryWorkStreak}天</span>`:`${st.boundaryWorkStreak}天`}</td></tr>`).join('')}${[['white','每日白班'],['night','每日夜班'],['rest','每日休息']].map(([role,label])=>`<tr class="matrix-total"><td class="sticky-name">${label}</td>${previous.total}${plan.daily.map(d=>`<td>${d[role]}</td>`).join('')}<td colspan="6">合计 ${plan.daily.reduce((n,d)=>n+d[role],0)} 人次</td></tr>`).join('')}</tbody></table></div></div>${plan.existingCount?`<label class="replace-confirm"><input id="replaceSmart" type="checkbox">确认覆盖本月所选20人的 ${plan.existingCount} 条现有排班（保留同人同日备注、其他人员及日期备注）。</label>`:''}<div class="smart-actions"><span class="muted-text">应用后可继续手动换班；人为调整可能改变个人22天出勤统计。</span><button type="button" id="publishSmart" class="primary" ${plan.existingCount?'disabled':''}>确认应用到日历</button></div><div id="publishError" class="error"></div></section>`;
 const matrixHeaders=$('#smartPreview').querySelectorAll?.('.smart-matrix thead th')||[];days.forEach((day,i)=>{if(matrixHeaders[i+2])matrixHeaders[i+2].innerHTML+=holidayMarker(plan.month+'-'+String(day).padStart(2,'0'),false);});
 if(s.exclusionCount)$('#smartPreview').innerHTML=$('#smartPreview').innerHTML.replace('<div class="matrix-head">',`<div class="exclusion-success">✓ 已满足本月 ${s.exclusionCount} 条班次排除规则，未安排任何被排除的班次。</div><div class="matrix-head">`);
 if(s.followGroupCount){const report=plan.followReport,exceptions=report?.exceptions||[],byMember=new Map();for(const e of exceptions){const k=e.leaderId+'|'+e.personId;if(!byMember.has(k))byMember.set(k,[]);byMember.get(k).push(e);}const details=[...byMember.values()].map(items=>`<tr><td>${esc(person(items[0].leaderId).name)}</td><td>${esc(person(items[0].personId).name)}</td><td>${items.map(e=>`<span class="badge orange" title="${esc('组长'+roleFull[e.leaderRole]+' / 跟班'+roleFull[e.role])}">${Number(e.date.slice(-2))}日 ${roleLabel[e.leaderRole]}→${roleLabel[e.role]}</span>`).join(' ')}</td></tr>`).join('');$('#smartPreview').innerHTML=$('#smartPreview').innerHTML.replace('<div class="matrix-head">',`<div class="${exceptions.length?'smart-warning':'exclusion-success'}"><b>弹性跟班 · ${s.followGroupCount} 组</b><p>共同出勤 ${s.followShared} 人次，其中同班 ${s.followMatched} 人次（${s.followShared?Math.round(s.followMatched/s.followShared*100):100}%），不同班调整 ${s.followMismatchCount} 人次。双方有一人休息不计入异常。</p>${exceptions.length?`<details class="follow-exceptions"><summary>查看不同班调整日期（${exceptions.length} 人次）</summary><div class="exclusion-table-scroll"><table class="exclusion-table"><thead><tr><th>组长</th><th>跟班人员</th><th>调整日期（组长→跟班）</th></tr></thead><tbody>${details}</tbody></table></div></details>`:''}</div><div class="matrix-head">`);}
 if(s.restGroupCount)$('#smartPreview').innerHTML=$('#smartPreview').innerHTML.replace('<div class="matrix-head">',`<div class="exclusion-success">✓ 已满足 ${s.restGroupCount} 条不可同时轮休规则，同组人员每日最多1人休息。</div><div class="matrix-head">`);
 $('#smartPreview').innerHTML=$('#smartPreview').innerHTML.replace('<div class="matrix-head">',`<div class="exclusion-success">✓ ${s.mixedCount}/20 人均安排白班和夜班 · 个人白班 ${rangeLabel(s.minPersonWhite,s.maxPersonWhite)} 天 · 个人夜班 ${rangeLabel(s.minPersonNight,s.maxPersonNight)} 天</div><div class="matrix-head">`);
 bindPreviewTableControls();
 if(plan.existingCount)$('#replaceSmart').onchange=e=>{$('#publishSmart').disabled=!e.target.checked;};$('#publishSmart').onclick=async()=>{const button=$('#publishSmart');button.disabled=true;button.textContent='正在应用…';$('#publishError').textContent='';try{data=await api('smart/publish',{month:plan.month,roster:plan.roster,restMode:plan.restMode||'single',maxWorkDays:plan.maxWorkDays??'auto',optimization:plan.optimization??'min-cross',signature:plan.signature,replace:!!$('#replaceSmart')?.checked});selected=plan.month+'-01';month=from(selected);view='month';personFilter='';shiftFilter='';smartPreview=null;go('calendar');toast('智能排班已应用到日历');}catch(error){$('#publishError').textContent=error.message;button.textContent='确认应用到日历';button.disabled=plan.existingCount&&!$('#replaceSmart').checked;}};
}
function list(){
 const oldMonth=$('#listMonth'),oldPanel=oldMonth?.closest('.table-panel'),scroll=document.scrollingElement;
 const scope=JSON.stringify([data.account.id,activeCalendarId]);
 // Only preserve filters when redrawing the same calendar's currently open list.
 const restore=oldMonth&&oldPanel?.dataset.recordsScope===scope?{
  month:oldMonth.value,query:$('#search').value,personId:$('#listPerson').value,shiftId:$('#listShift').value,
  top:scroll?.scrollTop,left:scroll?.scrollLeft,panelTop:oldPanel.scrollTop,panelLeft:oldPanel.scrollLeft
 }:null;
 table('排班记录','查阅、筛选和编辑所有排班明细。','<button class="secondary" id="export">导出筛选结果</button>',['日期','姓名','部门','班次','时间','备注','操作'],'');
 const tools=$('#tableTools'),rows=$('#rows');
 tools.innerHTML=`<input id="search" placeholder="搜索姓名、备注…">${monthSelectors('list',restore?.month??key(month).slice(0,7),true)}<select id="listPerson">${options(data.people,restore?.personId||'','全部人员')}</select><select id="listShift">${options(scheduleShifts(),restore?.shiftId||'','全部班次')}</select>`;
 const query=$('#search'),monthInput=$('#listMonth'),personInput=$('#listPerson'),shiftInput=$('#listShift'),panel=tools.closest('.table-panel');
 panel.dataset.recordsScope=scope;
 query.value=restore?.query||'';
 let filtered=[];
 function update(){
  const q=query.value.trim(),m=monthInput.value,p=personInput.value,s=shiftInput.value;
  filtered=scheduleRows().filter(e=>(!m||e.date.startsWith(m+'-'))&&(!p||e.personId===p)&&(!s||e.shiftId===s)&&(!q||(person(e.personId).name+recordShift(e).name+(e.note||'')).includes(q))).sort((a,b)=>a.date.localeCompare(b.date));
  rows.innerHTML=filtered.length?filtered.map(e=>`<tr><td>${e.date}</td><td>${esc(person(e.personId).name)}</td><td>${esc(person(e.personId).department)}</td><td><span class="badge ${recordShift(e).color}">${esc(recordShift(e).name)}</span></td><td>${esc(time(recordShift(e)))}${isOvertime(e)?` · ${overtimeDuration(e)}`:''}</td><td>${esc(e.note||'—')}</td><td><button class="text-button" ${rowTarget(e)}>${canEditCalendar()?'编辑':'查看'}</button></td></tr>`).join(''):'<tr><td colspan="7" class="empty">未找到排班记录</td></tr>';
  bindEntries(rows);
 }
 bindMonthPicker('list');
 tools.oninput=tools.onchange=update;
 $('#listAllMonths').onclick=()=>{monthInput.value='';monthInput.dispatchEvent(new Event('change',{bubbles:true}));};
 $('#export').onclick=()=>exportCSV(filtered,monthInput.value||'全部');
 update();
 if(restore){
  panel.scrollTop=restore.panelTop;panel.scrollLeft=restore.panelLeft;
  if(scroll){scroll.scrollTop=restore.top;scroll.scrollLeft=restore.left;}
 }
}
function people(){
 table('人员管理','拖动手柄调整人员顺序，或一键置顶；该顺序用于排班预览和人员排班表。','<div class="calendar-heading-actions"><button class="secondary" id="batchPeople">批量编辑</button><button class="primary" id="addPerson">＋ 添加人员</button></div>',['顺序','姓名','所属部门','累计排班','操作'],data.people.map((p,i)=>`<tr class="sortable-row" data-sort-row="${esc(p.id)}"><td><div class="shift-order-controls">${sortGrip(p.id,p.name)}<b>${i+1}</b><button type="button" class="secondary shift-order" data-move-person="${esc(p.id)}" ${i===0?'disabled':''}>置顶</button></div></td><td><b>${esc(p.name)}</b></td><td>${esc(p.department||'未分组')}</td><td>${data.entries.filter(e=>e.personId===p.id).length}</td><td><button class="text-button" data-person="${esc(p.id)}">编辑</button></td></tr>`).join(''));
 let busy=false;
 const saveOrder=async(id,target)=>{if(busy)return;const expectedIds=data.people.map(p=>p.id),ids=moveShiftOrder(expectedIds,id,target);if(!ids)return;busy=true;try{data=await api('person',{action:'reorder',ids,expectedIds});smartPreview=null;toast('人员顺序已保存');}catch(error){toast(error.message);}finally{busy=false;if(page==='people')people();}};
 $('#addPerson').onclick=()=>personDialog();$('#batchPeople').onclick=peopleBatchDialog;document.querySelectorAll('[data-person]').forEach(b=>b.onclick=()=>personDialog(data.people.find(p=>p.id===b.dataset.person)));document.querySelectorAll('[data-move-person]').forEach(b=>b.onclick=()=>saveOrder(b.dataset.movePerson,0));bindDragSort(saveOrder,()=>busy);
}
function personDeletionError(error){
 if((error.status===400&&error.message==='请输入姓名')||
    (error.status===404&&error.message==='未找到接口')){
   return '当前服务未识别强制删除请求。请确认页面和服务端使用同一版本，更新后刷新页面重试。没有删除任何记录。';
 }
 return error.message;
}
async function previewPersonDeletion(id){
 const calendar=activeCalendarId,dialog=$('#modal'),body=$('#modalBody'),contents=body.firstChild,button=$('#modalDelete');
 const isCurrent=()=>dialog.open&&body.firstChild===contents&&activeCalendarId===calendar;
 button.disabled=true;
 $('#modalError').textContent='';
 try{
   const preview=await api('person',{action:'delete-preview',id},calendar);
   if(!isCurrent())return;
   if(preview?.person?.id!==id||!preview.counts||!/^[a-f0-9]{64}$/.test(preview.signature||'')){
     throw Error('未取得有效的删除预览，请确认页面和服务端使用同一版本后重试。没有删除任何记录。');
   }
   const labels={entries:'条排班记录',overtime:'条加班记录',roster:'项固定名单',exclusions:'条班次排除规则',restGroups:'组轮休规则',followGroups:'组跟班规则',smartMonths:'个月的智能排班记录',swaps:'条换班历史'};
   const affected=Object.entries(labels).filter(([key])=>preview.counts[key]>0);
   modal('强制删除人员',`<p class="hint">将从当前日历删除 <b>${esc(preview.person.name)}</b>，并清理以下关联数据。其他人员的排班保留。</p>
     <ul class="person-delete-impact">${affected.map(([key,label])=>`<li><b>${preview.counts[key]}</b> ${label}</li>`).join('')}</ul>
     <label class="calendar-self-check"><input type="checkbox" id="confirmPersonDeletion" required>确认删除该人员及关联数据</label>`,async()=>{
       if(activeCalendarId!==calendar)throw Error('日历已切换，请重新预览');
       try{data=await api('person',{action:'force-delete',id,signature:preview.signature,confirm:true},calendar);}
       catch(error){throw Error(personDeletionError(error));}
       if(personFilter===id)personFilter='';
       smartSelection=null;smartPreview=null;weekendContext='';
     },null,'确认强制删除');
   const submit=$('#modalForm button[type=submit]');
   submit.classList.remove('primary');
   submit.classList.add('danger');
   submit.disabled=true;
   $('#confirmPersonDeletion').onchange=event=>{submit.disabled=!event.target.checked;};
 }catch(error){if(isCurrent())$('#modalError').textContent=personDeletionError(error);}
 finally{if(body.firstChild===contents)button.disabled=false;}
}
function peopleRemovalReason(id){if(data.entries.some(e=>e.personId===id))return '有排班记录';if(data.overtime?.some(e=>e.personId===id))return '有加班记录';if((data.smartRoster||[]).includes(id))return '固定智能排班名单';if((data.smartExclusions||[]).some(e=>e.personId===id))return '有班次排除规则';if((data.smartRestGroups||[]).some(g=>g.personIds.includes(id)))return '有不可同时轮休规则';if((data.smartFollowGroups||[]).some(g=>g.leaderId===id||g.followerIds.includes(id)))return '有跟班规则';if(Object.values(data.smartMonths||{}).some(m=>m.roster?.includes(id)))return '有已发布智能排班';if((data.swaps||[]).some(s=>[...(s.before||[]),...(s.after||[])].some(e=>e.personId===id)))return '有换班历史';return '';}
function collectPeopleBatch(rows,validate=true){const adds=[],updates=[],deletes=[];for(const [i,row] of rows.entries()){if(row.deleted){if(row.id)deletes.push({id:row.id,previous:row.previous});continue;}const name=row.name.trim(),department=row.department.trim();if(!row.id&&!name&&!department)continue;if(validate&&(!name||name.length>30||department.length>30))throw Error(`第 ${i+1} 行：请输入姓名，姓名和部门均不得超过30个字符`);if(!row.id)adds.push({name,department});else if(name!==row.previous.name||department!==row.previous.department)updates.push({id:row.id,name,department,previous:row.previous});}return {adds,updates,deletes};}
function peopleBatchDialog(){
 const calendar=activeCalendarId,rows=data.people.map(p=>({id:p.id,name:p.name,department:p.department||'',previous:{name:p.name,department:p.department||''},reason:peopleRemovalReason(p.id),deleted:false}));let saving=false;
 modal('批量编辑人员',`<div class="people-batch-editor"><p class="hint">可直接修改姓名与部门，添加新行或粘贴多名人员，勾选删除后统一保存。有关联数据的人员可在「编辑人员」窗口预览后强制删除。</p><div class="people-batch-tools"><button type="button" class="secondary" id="batchAddRow">＋ 添加一行</button><button type="button" class="secondary" id="batchPasteToggle">＋ 批量粘贴人员</button><span id="batchSummary" class="muted-text"></span></div><div id="batchPastePanel" class="people-batch-paste hidden"><label>粘贴人员名单（每行一人，可用制表符或逗号分隔姓名与部门）<textarea id="batchPasteText" rows="4" placeholder="张三&#9;运营组&#10;李四&#9;服务组&#10;王五"></textarea></label><button type="button" class="primary" id="batchPasteApply">添加到编辑列表</button></div><div class="people-batch-scroll"><table class="people-batch-table"><thead><tr><th>序号</th><th>姓名</th><th>所属部门</th><th>删除 <input type="checkbox" id="batchDeleteAll" aria-label="选择全部可删除人员" title="全选可删除人员"></th><th>状态</th></tr></thead><tbody id="batchPeopleRows"></tbody></table></div></div>`,async()=>{if(activeCalendarId!==calendar)throw Error('日历已切换，请重新打开批量编辑');const changes=collectPeopleBatch(rows),total=changes.adds.length+changes.updates.length+changes.deletes.length;if(!total)throw Error('没有需要保存的变更');if(changes.deletes.length&&!confirm(`确认删除 ${changes.deletes.length} 名人员，并统一保存其他变更？`))throw Error('已取消保存');saving=true;try{data=await api('people-batch',changes);smartPreview=null;weekendContext='';if(personFilter&&!data.people.some(p=>p.id===personFilter))personFilter='';}finally{saving=false;}});
 function updateSummary(){const c=collectPeopleBatch(rows,false);$('#batchSummary').textContent=`新增 ${c.adds.length} · 修改 ${c.updates.length} · 删除 ${c.deletes.length}`;const deletable=rows.filter(r=>r.id&&!r.reason);$('#batchDeleteAll').checked=!!deletable.length&&deletable.every(r=>r.deleted);$('#batchDeleteAll').indeterminate=deletable.some(r=>r.deleted)&&!deletable.every(r=>r.deleted);$('#batchDeleteAll').disabled=!deletable.length;}
 function draw(){const body=$('#batchPeopleRows');body.innerHTML=rows.map((r,i)=>`<tr class="${r.deleted?'batch-deleted':!r.id?'batch-new':''}"><td>${i+1}</td><td><input data-batch-field="name" data-batch-row="${i}" aria-label="第${i+1}行姓名" value="${esc(r.name)}" maxlength="30" placeholder="输入姓名" ${r.deleted?'disabled':''}></td><td><input data-batch-field="department" data-batch-row="${i}" aria-label="第${i+1}行部门" value="${esc(r.department)}" maxlength="30" placeholder="可选" ${r.deleted?'disabled':''}></td><td>${r.id?`<input type="checkbox" data-batch-delete="${i}" aria-label="删除${esc(r.previous.name)}" ${r.deleted?'checked':''} ${r.reason?'disabled':''} title="${esc(r.reason||'勾选后将在保存时删除')}">`:`<button type="button" class="text-button account-disable" data-batch-remove="${i}">移除</button>`}</td><td>${r.deleted?'<span class="badge orange">待删除</span>':r.reason?`<small class="muted-text">${esc(r.reason)}</small>`:!r.id?'<span class="badge green">新增</span>':'<span class="muted-text">可编辑</span>'}</td></tr>`).join('')||'<tr><td colspan="5" class="empty">暂无人员，点击添加一行或批量粘贴。</td></tr>';
 document.querySelectorAll('[data-batch-field]').forEach(el=>el.oninput=()=>{if(saving)return;rows[Number(el.dataset.batchRow)][el.dataset.batchField]=el.value;updateSummary();});document.querySelectorAll('[data-batch-delete]').forEach(el=>el.onchange=()=>{if(saving)return;const r=rows[Number(el.dataset.batchDelete)];if(!r.reason){r.deleted=el.checked;draw();}});document.querySelectorAll('[data-batch-remove]').forEach(el=>el.onclick=()=>{if(saving)return;rows.splice(Number(el.dataset.batchRemove),1);draw();});updateSummary();}
 const addRow=(name='',department='')=>rows.push({id:'',name,department,previous:null,reason:'',deleted:false});$('#batchAddRow').onclick=()=>{if(saving)return;addRow();draw();document.querySelector(`[data-batch-field="name"][data-batch-row="${rows.length-1}"]`)?.focus?.();};$('#batchPasteToggle').onclick=()=>$('#batchPastePanel').classList.toggle('hidden');$('#batchPasteApply').onclick=()=>{if(saving)return;const pasted=$('#batchPasteText').value.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);if(!pasted.length){$('#modalError').textContent='请先粘贴姓名名单';return;}for(const line of pasted){const [name,...dept]=line.split(/[\t,，]/);addRow(name.trim(),dept.join(' ').trim());}$('#batchPasteText').value='';$('#batchPastePanel').classList.add('hidden');$('#modalError').textContent='';draw();};$('#batchDeleteAll').onchange=e=>{if(saving)return;for(const r of rows)if(r.id&&!r.reason)r.deleted=e.target.checked;draw();};draw();
}
function personDialog(p={name:'',department:''}){
  const linked=p.id&&peopleRemovalReason(p.id);
  const del=linked?{preview:()=>previewPersonDeletion(p.id)}:
    p.id?async()=>{data=await api('person',{action:'delete',id:p.id});}:null;
  modal(p.id?'编辑人员':'添加人员',`<label>姓名<input name="name" value="${esc(p.name)}" required maxlength="30"></label>
    <label>所属部门<input name="department" value="${esc(p.department)}" maxlength="30" placeholder="例如：运营组"></label>
    ${linked?'<p class="hint">该人员存在关联记录，可预览后强制删除。</p>':''}`,
    async b=>{data=await api('person',{...b,id:p.id});},del);
}
function moveShiftOrder(ids,id,target){const from=ids.indexOf(id);if(from<0||target<0||target>=ids.length||from===target)return null;const next=ids.slice();next.splice(from,1);next.splice(target,0,id);return next;}
function sortGrip(id,name){return `<button type="button" class="sort-grip" data-drag-sort="${esc(id)}" title="按住并拖动排序" aria-label="拖动${esc(name)}排序"><span aria-hidden="true">⠿</span><small>拖动</small></button>`;}
function sortDropTarget(midpoints,y){const index=midpoints.findIndex(mid=>y<mid);return index<0?midpoints.length:index;}
function bindDragSort(onMove,isBusy=()=>false){
 const rows=Array.from(document.querySelectorAll('[data-sort-row]')),grips=Array.from(document.querySelectorAll('[data-drag-sort]'));let active=null;
 const clearMarks=()=>rows.forEach(row=>row.classList.remove('drag-before','drag-after','dragging'));
 function mark(y){if(!active)return;const others=rows.filter(row=>row.dataset.sortRow!==active.id);if(!others.length)return;const midpoints=others.map(row=>{const r=row.getBoundingClientRect();return r.top+r.height/2;});active.target=sortDropTarget(midpoints,y);rows.forEach(row=>row.classList.remove('drag-before','drag-after'));const marker=others[Math.min(active.target,others.length-1)];marker.classList.add(active.target===others.length?'drag-after':'drag-before');}
 function scrollFrame(){if(!active)return;active.frame=0;if(!active.moved)return;if(!active.handle.isConnected){finish(false);return;}const edge=64,y=active.y,h=window.innerHeight,delta=y<edge?-Math.min(24,Math.ceil((edge-y)/3)):y>h-edge?Math.min(24,Math.ceil((y-h+edge)/3)):0;if(delta){window.scrollBy(0,delta);mark(y);}active.frame=window.requestAnimationFrame(scrollFrame);}
 function finish(commit){if(!active)return;const state=active;active=null;if(state.frame)window.cancelAnimationFrame(state.frame);clearMarks();if(state.handle.hasPointerCapture?.(state.pointerId))state.handle.releasePointerCapture(state.pointerId);if(commit&&state.moved&&Number.isInteger(state.target))onMove(state.id,state.target);}
 for(const grip of grips){
   grip.onpointerdown=e=>{if(active||isBusy()||!e.isPrimary||e.button!==0)return;e.preventDefault();const row=rows.find(r=>r.dataset.sortRow===grip.dataset.dragSort);if(!row)return;clearMarks();active={id:grip.dataset.dragSort,handle:grip,pointerId:e.pointerId,startY:e.clientY,y:e.clientY,row,target:rows.indexOf(row),moved:false,frame:0};grip.setPointerCapture(e.pointerId);};
   grip.onpointermove=e=>{if(!active||active.pointerId!==e.pointerId||active.handle!==grip)return;e.preventDefault();active.y=e.clientY;if(!active.moved&&Math.abs(e.clientY-active.startY)<5)return;if(!active.moved){active.moved=true;active.row.classList.add('dragging');active.frame=window.requestAnimationFrame(scrollFrame);}mark(e.clientY);};
   grip.onpointerup=e=>{if(active?.pointerId===e.pointerId&&active.handle===grip){if(active.moved)mark(e.clientY);finish(true);}};
   grip.onpointercancel=grip.onlostpointercapture=()=>{if(active?.handle===grip)finish(false);};
 }
}
function shifts(){
 table('班次管理','按住左侧拖动手柄调整顺序，也可一键置顶。','<button class="primary" id="addShift">＋ 添加班次</button>',['顺序','班次名称','上班时间','下班时间','颜色','操作'],data.shifts.map((s,i)=>`<tr class="sortable-row" data-sort-row="${esc(s.id)}"><td><div class="shift-order-controls">${sortGrip(s.id,s.name)}<b>${i+1}</b><button type="button" class="secondary shift-order" data-move-shift="${esc(s.id)}" data-direction="top" ${i===0?'disabled':''}>置顶</button></div></td><td><b>${esc(s.name)}</b></td><td>${esc(s.start||'—')}</td><td>${esc(s.end||'—')}${s.start&&s.end<s.start?' 次日':''}</td><td><span class="badge ${s.color}">${esc(s.name)}</span></td><td><button class="text-button" data-shift="${esc(s.id)}">编辑</button></td></tr>`).join(''));
 let busy=false;
 const saveOrder=async (id,target)=>{if(busy)return;const ids=moveShiftOrder(data.shifts.map(s=>s.id),id,target);if(!ids)return;busy=true;try{data=await api('shift',{action:'reorder',ids});toast('班次顺序已保存');}catch(error){toast(error.message);}finally{busy=false;if(page==='shifts')shifts();}};
 $('#addShift').onclick=()=>shiftDialog();document.querySelectorAll('[data-shift]').forEach(b=>b.onclick=()=>shiftDialog(data.shifts.find(s=>s.id===b.dataset.shift)));document.querySelectorAll('[data-move-shift]').forEach(b=>b.onclick=()=>saveOrder(b.dataset.moveShift,0));
 bindDragSort(saveOrder,()=>busy);
}
function shiftDialog(s={name:'',start:'',end:'',color:'blue'}){modal(s.id?'编辑班次':'添加班次',`<label>班次名称<input name="name" value="${esc(s.name)}" required maxlength="30"></label><div class="two-col"><label>开始时间<input type="time" name="start" value="${esc(s.start)}"></label><label>结束时间<input type="time" name="end" value="${esc(s.end)}"></label></div><label>显示颜色<select name="color">${options([{id:'blue',name:'蓝色'},{id:'green',name:'绿色'},{id:'purple',name:'紫色'},{id:'orange',name:'橙色'},{id:'gray',name:'灰色'}],s.color)}</select></label><p class="hint">休息或全天班次可将开始与结束时间同时留空。结束时间早于开始时间表示跨夜。</p>`,async b=>{data=await api('shift',{...b,id:s.id});},s.id?async()=>{data=await api('shift',{action:'delete',id:s.id});}:null);}
const formatTime=value=>value?new Date(value).toLocaleString('zh-CN',{hour12:false}):'—';
function holidaysPage(){const y=holidayYear||new Date().getFullYear(),yearInfo=data.holidayYears?.[y],rows=Object.entries(data.holidays||{}).filter(([date])=>date.startsWith(y+'-')).sort(([a],[b])=>a.localeCompare(b));
 const status=yearInfo?.available?(yearInfo.origin==='official'?'官方预置 · 离线可用':'已同步 · 本地已缓存'):'尚未获得完整年度安排';
 const check={local:'使用预置官方安排',verified:'联网核对一致',difference:'联网源有差异，保留官方数据',synced:'联网同步成功',unavailable:'联网源暂不可用'}[yearInfo?.checkStatus]||'尚未同步';
 $('#content').innerHTML=heading('中国节假日','独立显示全国法定节假日、放假调休和周末补班，所有日历共用同一份数据。')+`<section class="holiday-status-panel"><div class="holiday-status-header"><div><div class="eyebrow">年度节假日安排</div><h2>${y} 年 <span class="badge ${yearInfo?.available?'green':'orange'}">${esc(status)}</span></h2><p>仅依据已发布的官方年度安排显示，不改变实际排班。</p></div><div class="holiday-controls"><button class="icon" id="holidayPrev" aria-label="上一年" ${y<=2025?'disabled':''}>‹</button><input id="holidayYearInput" type="number" min="2025" max="2099" value="${y}" aria-label="节假日年份"><button class="icon" id="holidayNext" aria-label="下一年" ${y>=2099?'disabled':''}>›</button><button class="secondary" id="holidayRefresh">刷新本地数据</button>${isAdmin()?'<button class="primary" id="holidaySync">联网同步</button>':''}</div></div><div class="holiday-summary-grid"><div class="holiday-legal"><b>节</b><span>法定节假日</span><strong>${rows.filter(([,d])=>d.type==='legal').length} 天</strong></div><div class="holiday-holiday"><b>休</b><span>放假／调休</span><strong>${rows.filter(([,d])=>d.type==='holiday').length} 天</strong></div><div class="holiday-work"><b>班</b><span>调休补班</span><strong>${rows.filter(([,d])=>d.type==='work').length} 天</strong></div></div><div class="holiday-source"><div><b>数据来源</b><p>${yearInfo?.source?`<a href="${esc(yearInfo.source)}" target="_blank" rel="noopener noreferrer">查看国务院年度放假安排</a>${yearInfo.released?' · 公布于 '+esc(yearInfo.released):''}`:'未取得可验证的官方公告数据'}</p></div><div><b>更新状态</b><p>${esc(check)}${yearInfo?.lastChecked?' · '+esc(formatTime(yearInfo.lastChecked)):''}</p></div></div><div class="holiday-sync-message" id="holidaySyncMessage">${esc(holidaySyncMessage||(!yearInfo?.available?'该年份未同步完整官方安排，可能尚未公布或数据源暂不可用。系统不会凭周末推测调休。':'联网失败时继续使用本地缓存；系统运行时每天检查当前及下一年未内置的数据。'))}</div></section><div class="table-panel"><div class="holiday-table-title"><b>${y} 年节假日明细</b><span class="muted-text">普通周末不作为节假日单独标记</span></div><table><thead><tr><th>日期</th><th>星期</th><th>节日名称</th><th>日期性质</th><th>操作</th></tr></thead><tbody>${rows.length?rows.map(([date,h])=>`<tr><td><b>${date}</b></td><td>${weekdays[from(date).getDay()]}</td><td>${esc(h.name)}</td><td><span class="holiday-legend holiday-${h.type}"><b>${HOLIDAY_TYPES[h.type].mark}</b>${HOLIDAY_TYPES[h.type].label}</span></td><td><button class="text-button" data-holiday-date="${date}">查看日历</button></td></tr>`).join(''):'<tr><td colspan="5" class="empty">暂无官方节假日记录</td></tr>'}</tbody></table></div>`;
 const choose=year=>{if(!Number.isInteger(year)||year<2025||year>2099){toast('请选择2025–2099年');return;}holidayYear=year;holidaySyncMessage='';holidaysPage();};$('#holidayPrev').onclick=()=>choose(y-1);$('#holidayNext').onclick=()=>choose(y+1);$('#holidayYearInput').onchange=e=>choose(Number(e.target.value));
 $('#holidayRefresh').onclick=async()=>{try{data=await api('data');if(page==='holidays')holidaysPage();toast('本地节假日数据已刷新');}catch(error){toast(error.message);}};
 if(isAdmin())$('#holidaySync').onclick=async()=>{const button=$('#holidaySync');button.disabled=true;button.textContent='同步中…';$('#holidaySyncMessage').textContent='正在请求公共节假日数据，请稍候。';try{data=await api('holidays/sync',{year:y});holidaySyncMessage=data.syncResult.message;if(page==='holidays'&&holidayYear===y)holidaysPage();toast(holidaySyncMessage);}catch(error){if(page==='holidays'&&holidayYear===y){holidaySyncMessage=error.message;holidaysPage();}else toast(error.message);}};
 document.querySelectorAll('[data-holiday-date]').forEach(b=>b.onclick=()=>{selected=b.dataset.holidayDate;month=from(selected);view='month';go('calendar');});
}
function calendarToolsPanel(){
  const calendar=data.calendar;
  if(!calendar)return '';
  return `<section class="settings-panel calendar-tools-panel" aria-label="当前日历操作">
    <div class="calendar-tools-name"><small>当前日历</small><h2>${esc(calendar.name)}</h2></div>
    <div class="settings-actions">
      <button type="button" class="secondary" id="exportAll">导出排班 CSV</button>
      ${canManageShiftBindings()?'<button type="button" class="secondary" id="manageShiftBindings">绑定排班人员</button>':''}
      ${calendar.canEdit?`<button type="button" class="secondary" id="clearRecovery">单月恢复点</button>
        <button type="button" class="danger" id="clearCalendarData">清除日历数据</button>`:''}
    </div>
  </section>`;
}
async function exportCalendarFile(button){
  button.disabled=true;
  try{
    const file=await api('calendar-export',undefined,button.dataset.exportCalendar);
    if(!button.isConnected)return;
    const safeName=file.name.replace(/[\\/:*?"<>|\x00-\x1f]/g,'_');
    const url=URL.createObjectURL(new Blob([JSON.stringify(file)],{type:'application/json'}));
    const link=document.createElement('a');
    link.href=url;link.download=`banxu-calendar-${safeName}-${key(new Date())}.json`;
    try{document.body.append(link);link.click();}
    finally{link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
    toast('已导出日历，请妥善保管包含人员和排班信息的文件');
  }catch(error){toast(error.message);}
  finally{button.disabled=false;}
}
function importCalendarDialog(){
  const accountId=data.account.id;
  let file=null;
  modal('导入日历',`<div class="calendar-import">
    <p class="hint">选择「导出日历」生成的 JSON 文件。导入后仅自己可见，不继承共享权限或账号绑定。同名日历会自动加序号。</p>
    <label>日历文件<input id="calendarFile" type="file" accept=".json,application/json" required></label>
    <div id="calendarFilePreview" aria-live="polite"></div>
    <label>新日历名称<input id="calendarImportName" maxlength="40" placeholder="选择文件后自动填写" required disabled></label>
  </div>`,async()=>{
    if(!file||data?.account.id!==accountId)throw Error('请重新选择日历文件');
    const name=nameField.value.trim();
    if(!name)throw Error('请填写日历名称');
    const result=await api('calendar-import',{...file,name},'');
    adoptCalendar(result);go('calendar');
    return {message:'已导入「'+result.calendar.name+'」'};
  },null,'导入为新日历');
  const input=$('#calendarFile'),preview=$('#calendarFilePreview'),nameField=$('#calendarImportName'),submit=$('#modalForm button[type=submit]');
  submit.disabled=true;
  input.onchange=async()=>{
    const selected=input.files[0];
    file=null;submit.disabled=true;nameField.disabled=true;nameField.value='';
    preview.textContent='';$('#modalError').textContent='';
    if(!selected)return;
    try{
      if(selected.size>32000000)throw Error('文件过大，请选择 32 MB 以内的日历文件');
      const value=JSON.parse(await selected.text());
      if(input.files[0]!==selected||!input.isConnected)return;
      const d=value?.data;
      if(value?.format!=='banxu-calendar'||value.version!==1||typeof value.name!=='string'||!d||
        !['people','shifts','entries','overtime','swaps'].every(k=>Array.isArray(d[k])))throw Error('请选择「我的日历」导出的日历文件。系统备份请在「设置 → 数据备份」恢复。');
      preview.textContent=`${d.people.length} 名人员 · ${d.shifts.length} 个班次 · ${d.entries.length} 条排班 · ${d.overtime.length} 条加班 · ${d.swaps.length} 条换班`;
      nameField.value=value.name;nameField.disabled=false;file=value;submit.disabled=false;
    }catch(error){
      if(input.isConnected&&input.files[0]===selected)$('#modalError').textContent=error instanceof SyntaxError?'文件不是有效的 JSON，请重新选择。':error.message;
    }
  };
}
function calendars(){
  const all=data.calendars||[],saving=calendarPreferenceSaving===data.account.id;
  const owned=all.filter(c=>c.canManage),joined=all.filter(c=>!c.canManage);
  const item=c=>{
    const id=esc(c.id),mine=c.canManage;
    const status=mine?(c.memberCount?'已共享 · '+c.memberCount+' 人':'仅自己可见'):c.canEdit?'可编辑':'仅查看';
    return `<article class="calendar-card ${c.id===activeCalendarId?'current-calendar':''}">
      <div class="calendar-card-top"><span class="calendar-card-icon ${mine?'green':'blue'}">▦</span><span class="badge ${mine?'green':'blue'}">${status}</span></div>
      <h3>${esc(c.name)}</h3>
      ${c.createdAt?`<small>创建于 ${esc(formatTime(c.createdAt))}</small>`:''}
      <div class="calendar-card-actions">
        ${c.id===activeCalendarId?'<span class="badge green">当前日历</span>':`<button class="secondary" data-open-calendar="${id}">打开日历</button>`}
        <button type="button" class="text-button" data-export-calendar="${id}" aria-label="导出日历「${esc(c.name)}」">导出日历</button>
        ${c.id===data.account.defaultCalendarId?'<span class="badge blue">默认日历</span>':`<button type="button" class="text-button" data-default-calendar="${id}" aria-label="将${esc(c.name)}设为默认日历" ${saving?'disabled':''}>设为默认</button>`}
      </div>
      ${mine?`<div class="calendar-card-actions calendar-owner-tools">
        <button class="text-button" data-invite-calendar="${id}">邀请成员</button>
        ${isAdmin()?`<button class="text-button" data-share-calendar="${id}">管理共享</button>`:''}
        <button class="text-button" data-rename-calendar="${id}">重命名</button>
        <button type="button" class="text-button delete-calendar" data-delete-calendar="${id}" aria-label="删除日历「${esc(c.name)}」" ${saving?'disabled':''}>删除日历</button>
      </div>`:''}
    </article>`;
  };
  $('#content').innerHTML=heading('我的日历','导出日历可在其他账号导入，仅包含你有权查看的日历数据。',`<div class="calendar-file-actions">
      <button class="secondary" id="importCalendar">导入日历</button>
      <button class="primary" id="createCalendar">＋ 新建日历</button></div>`)+calendarToolsPanel()+
    `<div class="calendar-section-title">我创建的 <span>${owned.length}</span></div>
      <div class="calendar-card-grid">${owned.map(item).join('')}
        <button class="calendar-card new-calendar-card" id="newCalendar"><span>＋</span><b>新建日历</b><small>创建后可邀请其他人加入</small></button>
      </div>
      <div class="calendar-section-title">与我共享 <span>${joined.length}</span></div>
      ${joined.length?`<div class="calendar-card-grid">${joined.map(item).join('')}</div>`:'<p class="muted-text">打开收到的邀请链接，确认加入后即可在这里查看日历。</p>'}`;
  $('#importCalendar').onclick=importCalendarDialog;
  document.querySelectorAll('[data-export-calendar]').forEach(button=>button.onclick=()=>exportCalendarFile(button));
  if(data.calendar){
    $('#exportAll').onclick=()=>exportCSV(scheduleRows(),'全部');
    if(canManageShiftBindings())$('#manageShiftBindings').onclick=shiftBindingDialog;
    if(data.calendar.canEdit){
      $('#clearCalendarData').onclick=()=>clearCalendarDialog();
      $('#clearRecovery').onclick=()=>clearRecoveryDialog();
    }
  }
  $('#createCalendar').onclick=$('#newCalendar').onclick=()=>calendarDialog();
  document.querySelectorAll('[data-open-calendar]').forEach(b=>b.onclick=()=>switchCalendar(b.dataset.openCalendar));
  document.querySelectorAll('[data-rename-calendar]').forEach(b=>b.onclick=()=>calendarDialog(owned.find(c=>c.id===b.dataset.renameCalendar)));
  document.querySelectorAll('[data-delete-calendar]').forEach(b=>b.onclick=()=>deleteCalendarDialog(b.dataset.deleteCalendar,b));
  document.querySelectorAll('[data-default-calendar]').forEach(b=>b.onclick=()=>setDefaultCalendar(b.dataset.defaultCalendar));
  document.querySelectorAll('[data-invite-calendar]').forEach(b=>b.onclick=()=>inviteDialog(owned.find(c=>c.id===b.dataset.inviteCalendar)));
  document.querySelectorAll('[data-share-calendar]').forEach(b=>b.onclick=async()=>{
    try{
      const latest=await api('data');
      if(!b.isConnected||page!=='calendars')return;
      data=latest;
      const calendar=data.calendars.find(c=>c.id===b.dataset.shareCalendar&&c.canManage);
      if(calendar&&isAdmin())directShareDialog(calendar);
      else render();
    }catch(error){toast(error.message);}
  });
}
async function deleteCalendarDialog(id,button){
 const accountId=data.account.id,current=activeCalendarId;
 const isCurrent=()=>data?.account.id===accountId&&activeCalendarId===current&&page==='calendars'&&button.isConnected;
 button.disabled=true;
 try{
   const preview=await api('calendars',{action:'delete-preview',id});
   if(!isCurrent())return;
   if(preview.id!==id||!preview.counts||!preview.signature)throw Error('未取得删除预览，请刷新页面后重试');
   const labels={entries:'条排班',overtime:'条加班',people:'名人员',shifts:'个班次',notes:'条日期备注',swaps:'条换班记录',plans:'个月的智能排班',recovery:'个单月恢复点'};
   const counts=Object.entries(labels).filter(([key])=>preview.counts[key]>0);
   modal('删除日历',`<div class="calendar-delete-preview">
     <h3>${esc(preview.name)}</h3>
     <p>将永久删除这本日历、其中的所有数据和排班规则。其他日历不受影响。</p>
     ${counts.length?`<ul class="person-delete-impact">${counts.map(([key,label])=>`<li><b>${preview.counts[key]}</b> ${label}</li>`).join('')}</ul>`:''}
     ${preview.counts.members?`<p class="clear-month-alert">${preview.counts.members} 名共享成员将失去访问权限。</p>`:''}
     <p>相关班表绑定将解除。默认日历被删除后会切换到其他可用日历，没有日历时打开「我的日历」。</p>
     <div class="hint">删除后无法撤销。如需保留数据，请先下载备份。<button type="button" id="backupBeforeDelete" class="text-button">先备份此日历</button></div>
     <label class="calendar-self-check"><input type="checkbox" id="confirmCalendarDelete" required>我确认删除该日历及全部数据</label>
   </div>`,async()=>{
     if(!isCurrent()||!$('#confirmCalendarDelete').checked)throw Error('请重新核对要删除的日历');
     const result=await api('calendars',{action:'delete',id,confirm:true,signature:preview.signature});
     if(result.calendar?.id!==current)adoptCalendar(result);
     else{data=result;updateAccountHeader();}
     return {message:'日历已删除'};
   },null,'确认删除');
   const submit=$('#modalForm button[type=submit]');
   submit.disabled=true;
   $('#confirmCalendarDelete').onchange=e=>{submit.disabled=!e.target.checked;};
   $('#backupBeforeDelete').onclick=()=>{$('#modal').close();createBackupDialog(id);};
 }catch(error){if(isCurrent())toast(error.message);}
 finally{if(isCurrent())button.disabled=false;}
}
async function setDefaultCalendar(calendarId){
 const accountId=data?.account?.id;
 if(!accountId||calendarPreferenceSaving===accountId)return;
 calendarPreferenceSaving=accountId;
 document.querySelectorAll('[data-default-calendar],[data-delete-calendar]').forEach(button=>button.disabled=true);
 try{
   const result=await api('preferences',{defaultCalendarId:calendarId},'');
   if(data?.account.id!==accountId)return;
   data.account.defaultCalendarId=result.defaultCalendarId;
   toast('默认日历已保存，下次登录时打开');
 }catch(error){
   if(data?.account.id===accountId)toast(error.message);
 }finally{
   if(calendarPreferenceSaving===accountId)calendarPreferenceSaving=null;
   if(data?.account.id===accountId&&page==='calendars')calendars();
 }
}
function calendarDialog(calendar=null,afterCreate='calendar'){const editing=!!calendar;modal(editing?'重命名日历':'新建日历',`<label>日历名称<input name="name" value="${esc(calendar?.name||'')}" required maxlength="40" placeholder="例如：个人值班、项目A排班"></label>${editing?'':'<label class="calendar-self-check"><input type="checkbox" name="includeSelf" checked>将我的姓名加入人员名单</label>'}<div class="hint">${editing?'此操作只修改名称，不影响日历中的排班数据。':'默认仅自己可见。创建后可在「我的日历」中邀请成员。'}</div>`,async b=>{const result=await api('calendars',{action:editing?'rename':'create',id:calendar?.id,name:b.name,includeSelf:b.includeSelf==='on'});if(editing){data=result;updateAccountHeader();}else{adoptCalendar(result);go(afterCreate);}});}
const inviteActions={preview:'查看日历邀请',accept:'确认加入日历',list:'查看邀请记录',create:'生成邀请链接',revoke:'撤销邀请链接',remove:'解除日历共享'};
const inviteRole=role=>role==='edit'?'可编辑':'仅查看';
const inviteApi=body=>api('calendar-invites',body,'');
const inviteFromUrl=()=>typeof window!=='undefined'&&window.location?.hash?.startsWith('#invite=')?window.location.hash.slice(8):'';
async function openInviteLink(){
  const token=inviteFromUrl();
  if(!token||!data)return;
  const accountId=data.account.id;
  const current=()=>data?.account.id===accountId&&token===inviteFromUrl();
  function clearUrl(){
    window.history.replaceState(null,'',window.location.pathname+window.location.search);
    $('#loginForm .eyebrow').textContent='欢迎回来';
  }
  try{
    const invite=await inviteApi({action:'preview',token});
    if(!current())return;
    clearUrl();
    modal('日历邀请',`<div class="invite-confirm">
      <h3>${esc(invite.name)}</h3>
      <span class="badge blue">${inviteRole(invite.role)}</span>
      <p>${invite.role==='edit'?'加入后可查看和修改日历中的排班数据。':'加入后可查看日历中的排班数据。'}</p>
      <div class="hint">将使用账号 <b>${esc(data.account.username)}</b> 加入。<br>链接有效期至 ${esc(formatTime(invite.expiresAt))}。</div>
    </div>`,async()=>{
      const result=await inviteApi({action:'accept',token,accountId,confirm:true});
      adoptCalendar(result);go('calendar');
      return {message:'已加入共享日历'};
    },null,'确认加入');
  }catch(error){
    if(!current())return;
    clearUrl();
    modal('日历邀请',`<p class="hint">${esc(error.message)}</p>`,null,null,'关闭');
  }
}
if(typeof window!=='undefined')window.addEventListener('hashchange',openInviteLink);

function inviteDialog(calendar){
  const calendarId=calendar.id,accountId=data.account.id;
  modal('邀请成员',`<section class="invitation-panel">
    <p class="invite-calendar-name">${esc(calendar.name)}</p>
    <div class="invite-fields">
      <label>加入后的权限<select id="inviteRole"><option value="view">仅查看</option><option value="edit">可编辑</option></select></label>
      <label>邀请备注（选填）<input id="inviteLabel" maxlength="30" placeholder="方便自己识别"></label>
    </div>
    <p class="muted-text">每个链接限一人使用，24 小时内有效。请只发给受邀人，对方登录并确认后才会加入。</p>
    <button class="primary" type="button" id="generateInvite">生成邀请链接</button>
    <div id="inviteResult" hidden>
      <label>邀请链接<input id="inviteUrl" readonly></label>
      <button type="button" class="secondary" id="copyInvite">复制链接</button>
      <small id="inviteStatus" role="status"></small>
    </div>
    <div class="invite-list-heading"><strong>邀请记录</strong><button class="text-button" type="button" id="refreshInvites">刷新</button></div>
    <div id="inviteRecords" aria-live="polite"></div>
  </section>`,null,null,'完成');
  const records=$('#inviteRecords'),result=$('#inviteResult'),link=$('#inviteUrl'),status=$('#inviteStatus'),generate=$('#generateInvite');
  const current=()=>records.isConnected&&$('#modal').open&&data?.account.id===accountId;
  let version=0;
  function showError(error){if(current())$('#modalError').textContent=error.message;}
  async function refresh(){
    const request=++version;
    const {pending,grants}=await inviteApi({action:'list',calendarId});
    if(!current()||version!==request)return;
    if(!pending.some(item=>item.id===result.dataset.id)){result.hidden=true;link.value='';}
    const row=(item,joined)=>`<div class="invite-row">
      <div><b>${esc(item.label||'邀请 '+item.id.slice(0,6))}</b>
        <small>${inviteRole(item.role)} · ${joined?'已加入':esc(formatTime(item.expiresAt))+' 到期'}</small>
      </div>
      <button type="button" class="text-button" data-invite-action="${joined?'remove':'revoke'}" data-id="${esc(item.id)}">${joined?'解除共享':'撤销链接'}</button>
    </div>`;
    records.innerHTML=pending.map(item=>row(item,false)).join('')+grants.map(item=>row(item,true)).join('')||'<p class="muted-text">暂无邀请记录</p>';
  }
  generate.onclick=async()=>{
    generate.disabled=true;
    $('#modalError').textContent='';
    const role=$('#inviteRole').value,label=$('#inviteLabel').value;
    try{
      const invite=await inviteApi({action:'create',calendarId,role,label});
      if(!current())return;
      result.dataset.id=invite.id;
      link.value=window.location.origin+window.location.pathname+'#invite='+invite.token;
      status.textContent=inviteRole(role)+' · 链接仅在此处显示，请及时复制。';
      result.hidden=false;$('#inviteLabel').value='';
      await refresh();
    }catch(error){showError(error);}
    finally{generate.disabled=false;}
  };
  $('#copyInvite').onclick=async()=>{
    try{await navigator.clipboard.writeText(link.value);status.textContent='链接已复制，请发送给受邀人。';}
    catch{link.focus();link.select();status.textContent='已选中链接，请手动复制。';}
  };
  records.onclick=async event=>{
    const button=event.target.closest('[data-invite-action]');
    if(!button)return;
    const {inviteAction:action,id}=button.dataset;
    if(!confirm(action==='remove'?'解除共享后，通过此邀请加入的成员将失去访问权限。确认解除？':'撤销后此链接立即失效。确认撤销？'))return;
    button.disabled=true;
    try{
      await inviteApi({action,calendarId,id,confirm:true});
      if(!current())return;
      $('#modalError').textContent='';
      await refresh();
      const updated=await api('data');
      if(current()){data=updated;updateAccountHeader();render();}
    }catch(error){showError(error);}
    finally{button.disabled=false;}
  };
  $('#refreshInvites').onclick=()=>refresh().catch(showError);
  refresh().catch(showError);
}
function directShareDialog(calendar){const members=calendar.members||[],accounts=(data.accounts||[]).filter(a=>a.id!==data.account.id&&a.active);modal('管理共享',`<p class="invite-calendar-name">${esc(calendar.name)}</p><div class="team-member-list"><b>共享成员及权限</b><p class="muted-text">管理员可以直接添加账号。选择「不共享」即可移除成员。</p>${accounts.map(a=>`<div class="team-member-row"><div><b>${esc(a.name)}</b><small>${esc(a.username)}</small></div><select name="member_${esc(a.id)}" aria-label="${esc(a.name)}共享权限">${options([{id:'',name:'不共享'},{id:'view',name:'仅查看'},{id:'edit',name:'可编辑'}],members.find(m=>m.accountId===a.id)?.role||'')}</select></div>`).join('')||'<p class="empty">暂无其他已启用账号，请先在账号管理中添加成员。</p>'}</div>`,async b=>{const selected=accounts.filter(a=>['view','edit'].includes(b['member_'+a.id])).map(a=>({accountId:a.id,role:b['member_'+a.id]}));data=await api('calendars',{action:'share',id:calendar.id,name:calendar.name,previous:members,members:selected});updateAccountHeader();});}
function accounts(){
 const all=data.accounts||[],account=data.account,rows=items=>items.map(a=>{const canManage=!a.owner||a.id===account.id,canChangeOther=canManage&&a.id!==account.id;return `<tr><td><div class="account-cell"><span class="account-mini-avatar ${a.role==='admin'?'blue':'gray'}">${esc(a.name.slice(0,1)||'用')}</span><div><b>${esc(a.name)}</b><small>${esc(a.username)}${a.id===account.id?' · 当前账号':''}</small></div></div></td><td><span class="badge ${a.role==='admin'?'blue':'gray'}">${roleName(a.role)}</span>${a.owner?'<small class="account-owner">系统所有者</small>':''}</td><td><span class="badge ${a.active?'green':'gray'}">${a.active?'启用中':'已停用'}</span></td><td>${esc(formatTime(a.createdAt))}</td><td>${esc(formatTime(a.lastLoginAt))}</td><td class="account-actions">${canManage?`<button class="text-button" data-account-action="edit" data-id="${esc(a.id)}">编辑</button>`:''}${canChangeOther?`<button class="text-button" data-account-action="reset" data-id="${esc(a.id)}">重置密码</button><button class="text-button ${a.active?'account-disable':''}" data-account-action="status" data-id="${esc(a.id)}">${a.active?'停用':'启用'}</button>`:''}${!canManage?'—':''}</td></tr>`;}).join('')||'<tr><td colspan="6" class="empty">未找到匹配账号</td></tr>';
 table('账号管理','配置登录账号、角色及使用状态；账号与排班人员相互独立。','<button class="primary" id="addAccount">＋ 新建用户</button>',['用户 / 登录账号','角色','状态','创建时间','最近登录','操作'],rows(all));
 $('#tableTools').innerHTML=`<input id="accountSearch" placeholder="搜索账号或姓名…"><select id="accountRole"><option value="">全部角色</option><option value="admin">管理员</option><option value="viewer">普通用户</option></select><span class="muted-text">共 ${all.length} 个账号 · ${all.filter(a=>a.active).length} 个启用</span>`;
 const bind=()=>document.querySelectorAll('[data-account-action]').forEach(b=>b.onclick=async()=>{const a=all.find(u=>u.id===b.dataset.id);if(!a)return;if(b.dataset.accountAction==='edit')accountDialog(a);else if(b.dataset.accountAction==='reset')resetAccountDialog(a);else if(confirm(`确定${a.active?'停用':'启用'}账号「${a.username}」？${a.active?'停用后该用户将立即退出。':''}`)){try{data=await api('accounts',{action:'status',id:a.id,active:!a.active});render();toast(a.active?'账号已停用':'账号已启用');}catch(error){toast(error.message);}}});
 $('#addAccount').onclick=()=>accountDialog();$('#tableTools').oninput=()=>{const q=$('#accountSearch').value.trim().toLowerCase(),role=$('#accountRole').value;$('#rows').innerHTML=rows(all.filter(a=>(!role||a.role===role)&&(!q||(a.name+' '+a.username).toLowerCase().includes(q))));bind();};bind();
}
function accountDialog(a=null){const editing=!!a,locked=editing&&(a.owner||a.id===data.account.id);modal(editing?'编辑用户':'新建用户',`${editing?`<label>登录账号<input value="${esc(a.username)}" readonly></label>`:'<label>登录账号<input name="username" required minlength="2" maxlength="32" autocomplete="off" placeholder="例如 zhangsan 或 张三"></label>'}<label>显示名称<input name="name" value="${esc(a?.name||'')}" maxlength="30" placeholder="姓名或昵称"></label><label>角色<select name="role" ${locked?'disabled':''}><option value="viewer" ${a?.role!=='admin'?'selected':''}>普通用户 · 创建和共享日历</option><option value="admin" ${a?.role==='admin'?'selected':''}>管理员 · 团队排班和账号管理</option></select></label>${editing?'':`<label>初始密码<input name="password" type="password" required minlength="8" maxlength="200" autocomplete="new-password" placeholder="至少8个字符"></label><label>确认初始密码<input name="confirm" type="password" required minlength="8" maxlength="200" autocomplete="new-password"></label>`}<p class="hint">普通用户可创建日历并邀请成员。管理员还可管理登录账号，并为自己管理的日历直接添加成员。</p>`,async b=>{if(!editing&&b.password!==b.confirm)throw new Error('两次输入的密码不一致');data=await api('accounts',{action:editing?'update':'create',id:a?.id,username:b.username,name:b.name,role:locked?a.role:b.role,password:b.password});updateAccountHeader();});}
function resetAccountDialog(a){modal('重置用户密码',`<div class="hint">正在为 ${esc(a.name)}（${esc(a.username)}）重置密码。保存后此账号的所有已登录会话将失效。</div><label>新密码<input name="password" type="password" required minlength="8" maxlength="200" autocomplete="new-password"></label><label>确认密码<input name="confirm" type="password" required minlength="8" maxlength="200" autocomplete="new-password"></label>`,async b=>{if(b.password!==b.confirm)throw new Error('两次输入的密码不一致');data=await api('accounts',{action:'reset',id:a.id,password:b.password});});}
const calendarClearSections={
  entries:'排班记录',overtime:'加班记录',notes:'日期备注',smartPlans:'智能排班记录',roster:'固定 20 人名单',exclusions:'班次排除与指定班次'
};

async function clearRecoveryDialog(){
  if(!canEditCalendar())return;
  const calendar=activeCalendarId,calendarName=data.calendar?.name||'暂无日历';
  let selectedPoint=null,version=0;
  modal('单月清理恢复点',`<div class="clear-month-editor">
    <p class="hint">目标日历 <b>${esc(calendarName)}</b></p>
    <label for="clearRecoveryPoint">恢复点</label>
    <select id="clearRecoveryPoint" disabled aria-describedby="clearRecoveryPreview"></select>
    <div id="clearRecoveryPreview" class="clear-month-preview" aria-live="polite">正在加载恢复点…</div>
  </div>`,async()=>{
    if(activeCalendarId!==calendar||!selectedPoint||picker.value!==selectedPoint.id)throw Error('请先预览可用的恢复点');
    const result=await api('calendar-clear-recovery',{action:'restore',id:selectedPoint.id,signature:selectedPoint.signature,confirm:true},calendar);
    if(activeCalendarId===calendar){
      data=result;
      smartPreview=null;smartSelection=null;smartModeMonth='';smartStrategyMonth='';weekendContext='';
    }
  },null,'确认恢复');
  const picker=$('#clearRecoveryPoint'), panel=$('#clearRecoveryPreview'), submit=$('#modalForm button[type=submit]');
  submit.disabled=true;
  const active=()=>activeCalendarId===calendar&&$('#modal').open&&panel.isConnected;
  async function preview(){
    const request=++version;
    const id=picker.value;
    selectedPoint=null;submit.disabled=true;
    if(!id){panel.textContent='请选择要恢复的记录。';return;}
    panel.textContent='正在检查恢复范围…';
    try{
      const result=await api('calendar-clear-recovery',{action:'preview',id},calendar);
      if(!active()||request!==version)return;
      const counts=Object.entries(result.counts).map(([section,count])=>`<div><strong>${esc(count)}</strong><span>${esc(calendarClearSections[section])}</span></div>`).join('');
      panel.innerHTML=`<b>${esc(result.month)} 恢复预览</b><div class="clear-month-counts">${counts}</div>${
        result.problems.length?`<p class="clear-month-alert">无法恢复：${result.problems.map(item=>esc(calendarClearSections[item.section]+'：'+item.reason+(item.examples?.length?'（'+item.examples.join('、')+'）':''))).join('；')}。没有改动现有数据。</p>`:'<p>其他日期及不冲突的新记录会保留。</p>'}`;
      if(!result.problems.length){selectedPoint=result;submit.disabled=false;}
    }catch(error){if(active()&&request===version)panel.textContent=error.message;}
  }
  picker.onchange=preview;
  try{
    const {points,limit}=await api('calendar-clear-recovery',{action:'list'},calendar);
    if(!active())return;
    if(!points.length){panel.textContent='当前日历没有单月清理恢复点。';return;}
    picker.innerHTML='<option value="">请选择</option>'+points.map(point=>
      `<option value="${esc(point.id)}">${esc(point.month)} · ${esc(formatTime(point.createdAt))}</option>`).join('');
    picker.disabled=false;
    panel.textContent=`最多保留最近 ${limit} 个恢复点，成功恢复后该恢复点会移除。`;
  }catch(error){if(active())panel.textContent=error.message;}
}

function clearCalendarDialog(initialMonth=key(month).slice(0,7)){
  if(!canEditCalendar())return;
  const calendar=activeCalendarId,calendarName=data.calendar?.name||'暂无日历';
  let preview=null,version=0;
  modal('清除日历数据',`<div class="clear-month-editor">
    <p class="hint">操作日历 <b>${esc(calendarName)}</b></p>
    <label>月份范围<select id="clearScope"><option value="month">指定月份</option><option value="all">全部月份</option></select></label>
    <div class="month-field" id="clearMonthField"><b>清除月份</b>${monthSelectors('clear',initialMonth)}</div>
    <fieldset id="clearCalendarSections" class="clear-calendar-sections">
      <legend>清除内容</legend>
      <label class="calendar-self-check clear-calendar-select-all"><input type="checkbox" id="clearCalendarSelectAll">全选</label>
      ${Object.entries(calendarClearSections).map(([section,label])=>`<label class="calendar-self-check"><input type="checkbox" value="${section}" data-clear-section ${section==='entries'?'checked':section==='roster'?'disabled':''}>${label}${section==='roster'?'<small>仅限全部月份</small>':''}</label>`).join('')}
    </fieldset>
    <div id="clearCalendarPreview" class="clear-month-preview" aria-live="polite"></div>
    <p class="hint">人员资料、班次、长期轮休规则、跟班规则及换班历史会保留。</p>
    <button class="secondary" type="button" id="exportBeforeClear">导出所选范围的排班</button>
    <p class="clear-month-alert" id="clearRecoveryHint"></p>
  </div>`,async()=>{
    const request=readRequest();
    if(activeCalendarId!==calendar||!preview||JSON.stringify(request)!==preview.key)throw Error('请等待清除范围检查完成');
    try{
      data=await api('demo-clear',{action:'clear',...request,signature:preview.signature,confirm:true},calendar);
    }catch(error){
      if(error.status===409)await refreshPreview();
      throw error;
    }
    smartPreview=null;smartSelection=null;smartModeMonth='';smartStrategyMonth='';weekendContext='';
  },null,'确认清除');

  const choices=[...document.querySelectorAll('#clearCalendarSections [data-clear-section]')];
  const scope=$('#clearScope'),monthInput=$('#clearMonth'),monthField=$('#clearMonthField');
  const selectAll=$('#clearCalendarSelectAll'),previewPanel=$('#clearCalendarPreview');
  const submit=$('#modalForm button[type=submit]');
  function readRequest(){
    const sections=choices.filter(input=>!input.disabled&&input.checked).map(input=>input.value);
    return scope.value==='all'?{scope:'all',sections}:{scope:'month',month:monthInput.value,sections};
  }
  async function refreshPreview(){
    const current=++version;
    monthField.hidden=scope.value==='all';
    $('#clearRecoveryHint').textContent=monthField.hidden
      ?'清除全部月份不会创建恢复点，建议事先备份。'
      :'清除指定月份前会自动保存恢复点，可在「单月恢复点」查看。';
    const roster=choices.find(input=>input.value==='roster');
    if(roster)roster.disabled=!monthField.hidden;
    const request=readRequest(),{sections}=request;
    preview=null;
    submit.disabled=true;
    selectAll.checked=sections.length===choices.filter(input=>!input.disabled).length&&sections.length>0;
    selectAll.indeterminate=sections.length>0&&!selectAll.checked;
    $('#modalError').textContent='';
    if(request.scope==='month'&&!validMonth(request.month)){
      previewPanel.textContent='请选择有效年月。';
      return;
    }
    previewPanel.textContent=sections.length?'正在检查清除范围…':'请至少选择一项。';
    if(!sections.length)return;
    try{
      const result=await api('demo-clear',{action:'preview',...request},calendar);
      if(current!==version||activeCalendarId!==calendar||!$('#modal').open||!previewPanel.isConnected)return;
      if(!sections.some(section=>result[section]>0)){
        previewPanel.textContent='所选范围没有需要清除的数据。';
        return;
      }
      preview={signature:result.signature,key:JSON.stringify(request)};
      const range=request.scope==='all'?'全部月份':esc(request.month);
      previewPanel.innerHTML=`<b>${range}将清除</b><div class="clear-month-counts">${sections.map(section=>`<div><strong>${result[section]}</strong><span>${calendarClearSections[section]}</span></div>`).join('')}</div>`;
      submit.disabled=false;
    }catch(error){
      if(current===version&&$('#modal').open&&previewPanel.isConnected){
        previewPanel.textContent='暂时无法预览清除范围。';
        $('#modalError').textContent=error.message;
      }
    }
  }
  bindMonthPicker('clear');
  scope.onchange=monthInput.onchange=refreshPreview;
  for(const input of choices)input.onchange=refreshPreview;
  selectAll.onchange=()=>{
    for(const input of choices)if(!input.disabled)input.checked=selectAll.checked;
    refreshPreview();
  };
  $('#exportBeforeClear').onclick=()=>{
    const {scope:range,month:target}=readRequest();
    if(range==='month'&&!validMonth(target))return;
    exportCSV(target?scheduleRows().filter(entry=>entry.date.startsWith(target+'-')):scheduleRows(),target||'全部');
  };
  refreshPreview();
}
function settings(){
  const admin=isAdmin(),account=data.account;
  const rosterSupported=Object.hasOwn(account,'mobileRosterLimit')&&Object.hasOwn(account,'desktopRosterLimit');
  $('#content').innerHTML=`<div class="page-heading"><h1>通用</h1></div>
    <div class="settings-layout">
      <section class="settings-panel" aria-labelledby="settingsAccountTitle">
        <h2 id="settingsAccountTitle">账号安全</h2>
        <div class="settings-identity">
          <span class="settings-avatar" aria-hidden="true">${esc(Array.from(account.name||data.username||'账')[0])}</span>
          <div class="settings-identity-text"><strong>${esc(account.name)}</strong><span>${esc(data.username)}</span></div>
          <span class="badge ${admin?'blue':'gray'}">${roleName(account.role)}</span>
        </div>
        <div class="settings-actions">
          <button class="secondary" id="password">修改密码</button>
        </div>
      </section>
      <section class="settings-panel" aria-labelledby="settingsDisplayTitle">
        <h2 id="settingsDisplayTitle">显示偏好</h2>
        <div class="settings-display">
          <label for="defaultCalendarView">默认排班视图</label>
          <select id="defaultCalendarView">${options(calendarViews,defaultCalendarView(account))}</select>
        </div>
        <p>下次登录或打开新标签页时使用。</p>
        <div class="settings-display">
          <label for="mobileRosterLimit">手机日历每格最多显示</label>
          <select id="mobileRosterLimit" aria-describedby="mobileRosterLimitHint" ${rosterSupported?'':'disabled'}>${options(mobileRosterLimitOptions,String(mobileRosterLimit(account)))}</select>
        </div>
        <div class="settings-display">
          <label for="desktopRosterLimit">电脑日历每格最多显示</label>
          <select id="desktopRosterLimit" aria-describedby="mobileRosterLimitHint" ${rosterSupported?'':'disabled'}>${options(desktopRosterOptions,String(account.desktopRosterLimit??'all'))}</select>
        </div>
        <p id="mobileRosterLimitHint">${rosterSupported?'仅影响本账号的日历格子，超出人数用「+N」表示。点击日期可查看完整名单。':'当前运行的服务是旧版。请更新并重启班序；仅刷新网页无法启用。'}</p>
      </section>
    </div>`;
  $('#password').onclick=()=>modal('修改密码',`<label>当前密码<input type="password" name="old" required autocomplete="current-password"></label><label>新密码<input type="password" name="password" minlength="8" required autocomplete="new-password"></label><label>确认新密码<input type="password" name="confirm" minlength="8" required autocomplete="new-password"></label>`,async b=>{
    if(b.password!==b.confirm)throw new Error('两次输入的密码不一致');
    data=await api('password',b);
  });
  for(const key of ['mobileRosterLimit','desktopRosterLimit']){
    const control=$('#'+key);
    control.onchange=async()=>{
      const previous=key==='mobileRosterLimit'?mobileRosterLimit(account):account.desktopRosterLimit;
      const value=control.value==='all'?null:Number(control.value);
      control.disabled=true;
      try{
        const result=await api('preferences',{[key]:value},'');
        if(data?.account.id!==account.id)return;
        data.account[key]=result[key];
        toast('日历显示人数已保存');
      }catch(error){
        control.value=String(previous??'all');
        if(data?.account.id===account.id)toast(error.message);
      }finally{control.disabled=!rosterSupported;}
    };
  }
  const preference=$('#defaultCalendarView');
  preference.onchange=async()=>{
    preference.disabled=true;
    try{
      const result=await api('preferences',{defaultCalendarView:preference.value},'');
      if(data?.account.id!==account.id)return;
      data.account.defaultCalendarView=result.defaultCalendarView;
      if(preference.isConnected)preference.value=result.defaultCalendarView;
      toast('默认排班视图已保存');
    }catch(error){
      preference.value=defaultCalendarView(account);
      if(data?.account.id===account.id)toast(error.message);
    }finally{preference.disabled=false;}
  };
}
function exportCSV(entries,name){const cell=v=>{let s=String(v??'');if(/^[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';};const rows=[['日期','姓名','部门','班次','开始','结束','排班备注','日期备注'],...entries.slice().sort((a,b)=>a.date.localeCompare(b.date)).map(e=>[e.date,person(e.personId).name,person(e.personId).department,recordShift(e).name,recordShift(e).start,recordShift(e).end,e.note,data.notes[e.date]||''])];const url=URL.createObjectURL(new Blob(['\ufeff'+rows.map(r=>r.map(cell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8;'}));const a=document.createElement('a');a.href=url;a.download=`排班_${name}.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('排班记录已导出');}
const backupAreas = {
  accounts: ['登录账号', '账号、角色及登录凭据'],
  team: ['旧版日历', '人员、班次、排班、加班、备注及智能规则'],
  calendars: ['自建日历', '日历、共享权限及各自的排班']
};
function validBackupSections(sections){
  return Array.isArray(sections)&&sections.length>0&&new Set(sections).size===sections.length&&sections.every(section=>Object.hasOwn(backupAreas,section));
}
function validBackupCalendar(calendar){
  return typeof calendar?.id==='string'&&/^(team|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i.test(calendar.id)&&
    typeof calendar.name==='string'&&calendar.name.trim()&&calendar.name.length<=40;
}
function backupScopeText({sections,calendar}){
  if(calendar)return '单个日历 · '+calendar.name;
  if(sections===undefined)return '全部系统数据';
  if(!validBackupSections(sections))return '范围未知';
  return sections.length===Object.keys(backupAreas).length?'全部系统数据':sections.map(section=>backupAreas[section][0]).join('、');
}
const backupDownloadUrl=name=>'/api/backups/download?name='+encodeURIComponent(name);
const backupDownloadName=name=>name.startsWith('banxu-')?name:'banxu-'+name;

async function downloadBackup(name){
  const response=await fetch(backupDownloadUrl(name),{cache:'no-store'});
  if(!response.ok){
    if(response.status===401)showLogin();
    const error=await response.json().catch(()=>null);
    throw new Error(error?.error||'无法下载备份');
  }
  const fileUrl=URL.createObjectURL(await response.blob());
  const link=document.createElement('a');
  link.href=fileUrl;
  link.download=backupDownloadName(name);
  try{
    document.body.append(link);
    link.click();
  }finally{
    link.remove();
    setTimeout(()=>URL.revokeObjectURL(fileUrl),1000);
  }
}

function createBackupDialog(preferredId=activeCalendarId){
  const calendars=backupCalendars();
  const initialCalendar=calendars.some(calendar=>calendar.id===preferredId)?preferredId:calendars.length===1?calendars[0].id:'';
  const choices = Object.entries(backupAreas).filter(([key])=>key!=='team'||calendars.some(c=>c.id==='team')).map(([key,[label,description]]) =>
    `<label class="backup-choice"><input type="checkbox" name="scope-${key}" data-backup-scope><span><strong>${label}</strong><small>${description}</small></span></label>`).join('');
  modal('创建备份',`<div class="backup-form">
    ${isSystemOwner()?'<label>备份范围<select id="backupMode"><option value="calendar">单个日历</option><option value="system">按系统模块</option></select></label>':''}
    <fieldset class="backup-options" id="backupCalendarOptions">
      <label>选择日历<select name="calendarId" id="backupCalendar" required>${options(calendars,initialCalendar,'请选择日历')}</select></label>
      <p class="backup-form-note">包含该日历的人员、班次、排班、加班、备注、换班历史及智能排班规则。</p>
    </fieldset>
    ${isSystemOwner()?`<fieldset class="backup-options" id="backupSystemOptions" hidden disabled><legend>系统模块</legend>${choices}
      <p class="backup-form-note">迁移全部自建日历时，可同时备份登录账号以保留日历归属和共享权限。</p>
    </fieldset>`:''}
    <label class="backup-choice"><input type="checkbox" id="backupEncrypt"><span><strong>使用密码加密</strong><small>恢复备份时需要输入此密码。</small></span></label>
    <div id="backupPasswords" class="two-col" hidden>
      <label>备份密码<input type="password" name="password" maxlength="200" autocomplete="new-password"></label>
      <label>确认密码<input type="password" name="confirm" maxlength="200" autocomplete="new-password"></label>
    </div>
  </div>`,async fields=>{
    const sections=Object.keys(backupAreas).filter(key=>fields['scope-'+key]==='on');
    if(fields.password!==fields.confirm)throw new Error('两次输入的密码不一致');
    const scope=fields.calendarId?{calendarId:fields.calendarId}:{sections};
    const {name}=await api('backups/create',{...scope,password:fields.password??''},'');
    if(typeof name!=='string'||!name)throw new Error('服务器未返回备份文件名');
    backupPage=1;
    downloadBackup(name).catch(()=>toast('备份已保存，可在历史备份中重试下载'));
  },null,'创建备份');
  const optionsInputs=$('#modalBody').querySelectorAll('[data-backup-scope]');
  const encryption=$('#backupEncrypt'),passwords=$('#backupPasswords'),submit=$('#modalForm [type=submit]');
  const mode=$('#backupMode'),calendarOptions=$('#backupCalendarOptions'),systemOptions=$('#backupSystemOptions'),calendar=$('#backupCalendar');
  if(mode&&!calendars.length)mode.value='system';
  function update(){
    const single=!mode||mode.value==='calendar';
    calendarOptions.hidden=calendarOptions.disabled=!single;
    if(systemOptions)systemOptions.hidden=systemOptions.disabled=single;
    submit.disabled=single?!calendar.value:![...optionsInputs].some(input=>input.checked);
    passwords.hidden=!encryption.checked;
    for(const input of passwords.querySelectorAll('input')){
      input.required=encryption.checked;
      input.disabled=!encryption.checked;
    }
  }
  for(const input of optionsInputs)input.onchange=update;
  if(mode)mode.onchange=update;
  calendar.onchange=encryption.onchange=update;update();
}

function restoreBackupDialog(record=null){
  let importedFile=null;
  modal('恢复备份',`<div class="backup-form">
    ${record?'':'<label>选择备份文件<input id="backupRestoreFile" type="file" accept=".json,application/json" required></label>'}
    ${record?'':'<label id="backupRestoreTargetField" hidden>恢复到<select id="backupRestoreTarget" name="targetCalendarId" required disabled></select></label>'}
    <div class="backup-restore-summary" id="backupRestoreScope" aria-live="polite"></div>
    <label id="backupRestorePassword">备份密码<input type="password" name="password" maxlength="200" autocomplete="off"></label>
    <label>当前登录密码<input type="password" name="currentPassword" required autocomplete="current-password"></label>
    <label class="backup-choice backup-confirm"><input type="checkbox" name="confirm" required><span><strong>确认覆盖所列数据</strong><small id="backupRestoreNotice"></small></span></label>
  </div>`,async fields=>{
    if(!record&&!importedFile)throw new Error('请先选择有效的班序备份文件');
    const result=await api('backups/restore',{name:record?.name,file:importedFile,targetCalendarId:fields.targetCalendarId,password:fields.password??'',currentPassword:fields.currentPassword,confirm:fields.confirm==='on'},'');
    if(!result.calendarData)showLogin();
    else if(result.calendarData.calendar.id===activeCalendarId)adoptCalendar(result.calendarData);
  },null,'确认恢复');
  const scope=$('#backupRestoreScope'),password=$('#backupRestorePassword'),submit=$('#modalForm [type=submit]');
  const input=$('#backupRestoreFile');
  const targetSelect=$('#backupRestoreTarget'),editableCalendars=backupCalendars();
  function update(file,resetTarget=true){
    const source=file?.calendar;
    if(targetSelect&&resetTarget){
      $('#backupRestoreTargetField').hidden=targetSelect.disabled=!source;
      if(source)targetSelect.innerHTML=options(editableCalendars,source.id,'请选择要覆盖的日历');
    }
    const targetId=targetSelect?targetSelect.value:source?.id;
    const target=source&&editableCalendars.find(calendar=>calendar.id===targetId);
    scope.textContent=target?`${target.id===source.id?'':'备份来源为「'+source.name+'」。'}只覆盖「${target.name}」的日历数据。`:
      source?`备份来源为「${source.name}」。${targetSelect?'请选择有编辑权限的恢复目标。':'原日历不存在或无编辑权限。可先下载备份，再从文件恢复到另一可编辑日历。'}`:
      file?'将覆盖：'+backupScopeText(file):'选择文件后显示将被覆盖的数据。';
    $('#backupRestoreNotice').textContent=file?.calendar?'恢复前会为该日历保存一份加密的安全备份。':'系统会先保存一份加密的安全备份，恢复后需重新登录。';
    $('#modalForm input[name=confirm]').checked=false;
    password.hidden=!file?.encrypted;
    const passwordInput=password.querySelector('input');
    passwordInput.required=!!file?.encrypted;
    passwordInput.disabled=!file?.encrypted;
    submit.disabled=!file||!!source&&!target;
    submit.classList.remove('primary');
    submit.classList.add('danger');
  }
  update(record);
  if(targetSelect)targetSelect.onchange=()=>update(importedFile,false);
  if(input)input.onchange=async()=>{
    const file=input.files[0];
    importedFile=null;update(null);$('#modalError').textContent='';
    if(!file)return;
    try {
      const parsed=JSON.parse(await file.text());
      if(!scope.isConnected||input.files[0]!==file)return;
      const sections=parsed?.version===1?Object.keys(backupAreas):parsed?.sections;
      const calendar=parsed?.version===3?parsed.calendar:undefined;
      if(parsed?.format!=='banxu-schedule-backup'||![1,2,3].includes(parsed.version)||
         typeof parsed.encrypted!=='boolean'||!(parsed.version===3?validBackupCalendar(calendar):validBackupSections(sections)))throw new Error();
      if(!isSystemOwner()&&!calendar){
        $('#modalError').textContent='请选择从本系统下载的单日历备份文件。';
        return;
      }
      importedFile=parsed;update({sections,calendar,encrypted:parsed.encrypted});
    } catch {
      if(scope.isConnected&&input.files[0]===file)$('#modalError').textContent='无法读取有效的班序备份文件';
    }
  };
}

function backupSize(bytes){
  if(!Number.isFinite(bytes)||bytes<0)return '—';
  return bytes>=1048576?(bytes/1048576).toLocaleString('zh-CN',{maximumFractionDigits:1})+' MB':Math.ceil(bytes/1024)+' KB';
}

function backupRetentionDialog(retentionDays){
  modal('备份保留设置',`<div class="backup-form">
    <label>服务器备份保留天数<input type="number" name="retentionDays" min="0" max="3650" step="1" value="${retentionDays}" required></label>
    <p class="hint">服务器每小时检查并清理超期备份。填 0 表示长期保留。已经下载的文件仍保存在本地。</p>
  </div>`,async fields=>{
    await api('backups/settings',{retentionDays:Number(fields.retentionDays)},'');
  },null,'保存设置');
}

async function loadBackupHistory(history){
  history.innerHTML='<div class="backup-empty" role="status">正在加载备份…</div>';
  try {
    const result=await api('backups?page='+backupPage,undefined,'');
    if(!history.isConnected||!data)return;
    if(!Array.isArray(result.files))throw new Error('无法读取备份列表');
    backupPage=Number.isInteger(result.page)?result.page:1;
    const total=Number.isInteger(result.total)?result.total:result.files.length;
    const lastPage=Math.max(1,Math.ceil(total/(result.pageSize||total||1)));
    const retention=$('#backupRetention');
    if(isSystemOwner()&&Number.isInteger(result.retentionDays)){
      retention.textContent=result.retentionDays===0?'保留设置 · 长期保留':'保留设置 · '+result.retentionDays+' 天';
      retention.disabled=false;
      retention.onclick=()=>backupRetentionDialog(result.retentionDays);
    }
    const rows=result.files.map(file=>{
      if(file.damaged||(file.calendar!==undefined&&!validBackupCalendar(file.calendar))||(file.sections!==undefined&&!validBackupSections(file.sections)))return `<li class="backup-row"><div class="backup-row-details"><strong>${esc(file.name)}</strong><small>文件无法读取</small></div><span class="badge gray">不可用</span></li>`;
      const created=new Date(file.createdAt);
      return `<li class="backup-row">
        <div class="backup-row-details"><time datetime="${esc(file.createdAt)}">${esc(created.toLocaleString('zh-CN'))}</time><small>${esc(file.name)}</small></div>
        <div class="backup-row-scope"><span>${esc(backupScopeText(file))}</span><small>${backupSize(file.size)}${file.originalCalendarName?' · 备份时名称：'+esc(file.originalCalendarName):''}</small></div>
        <span class="badge ${file.encrypted?'green':'gray'}">${file.encrypted?'已加密':'未加密'}</span>
        <div class="backup-row-actions"><a class="settings-download" href="${backupDownloadUrl(file.name)}" download="${esc(backupDownloadName(file.name))}" data-download-backup="${esc(file.name)}">下载</a><button class="secondary" data-restore="${esc(file.name)}">恢复</button></div>
      </li>`;
    }).join('');
    history.innerHTML=`<div class="backup-list-heading"><h2 id="backupHistoryTitle">历史备份</h2><span>${total} 份</span></div>
      ${rows?`<ul class="backup-list">${rows}</ul>`:'<div class="backup-empty">还没有备份。创建后可在这里下载或恢复。</div>'}
      ${lastPage>1?`<div class="backup-pages"><button class="secondary" id="backupPrev" ${backupPage===1?'disabled':''}>上一页</button><span aria-live="polite">第 ${backupPage} / ${lastPage} 页</span><button class="secondary" id="backupNext" ${backupPage===lastPage?'disabled':''}>下一页</button></div>`:''}`;
    history.querySelectorAll('[data-restore]').forEach(button=>button.onclick=()=>{
      restoreBackupDialog(result.files.find(file=>file.name===button.dataset.restore));
    });
    history.querySelectorAll('[data-download-backup]').forEach(link=>link.onclick=event=>{
      event.preventDefault();
      downloadBackup(link.dataset.downloadBackup).catch(error=>toast(error.message));
    });
    if(lastPage>1){
      history.querySelector('#backupPrev').onclick=()=>{backupPage--;loadBackupHistory(history);};
      history.querySelector('#backupNext').onclick=()=>{backupPage++;loadBackupHistory(history);};
    }
  } catch (error) {
    if(history.isConnected&&data){
      history.innerHTML=`<div class="backup-empty" role="status"><p>${esc(error.message)}</p><button class="secondary">重试</button></div>`;
      history.querySelector('button').onclick=()=>loadBackupHistory(history);
    }
  }
}

function backups(){
  const available=canManageBackups();
  const disabled=available?'':'disabled aria-describedby="backupAvailability"';
  $('#content').innerHTML=`<div class="backup-screen">
    ${heading('数据备份','创建后自动下载，也可以从历史备份或本地文件恢复。',`<div class="backup-actions">${isSystemOwner()?'<button class="secondary" id="backupRetention" disabled>保留设置</button>':''}<button class="secondary" id="restoreFile" ${disabled}>从文件恢复</button><button class="primary" id="createBackup" ${disabled}>创建备份</button></div>`)}
    ${available?'<section id="backupHistory" class="backup-history" aria-label="历史备份"></section>':
      `<section class="settings-panel settings-split" aria-labelledby="backupAvailabilityTitle">
        <div><h2 id="backupAvailabilityTitle">没有可编辑的日历</h2>
          <p id="backupAvailability">你可以新建日历，或请共享日历的创建者授予编辑权限。</p></div>
        <button class="secondary" id="newCalendarForBackup">新建日历</button>
      </section>`}
  </div>`;
  if(!available){
    $('#newCalendarForBackup').onclick=()=>calendarDialog(null,'backups');
    return;
  }
  $('#createBackup').onclick=()=>createBackupDialog();
  $('#restoreFile').onclick=()=>restoreBackupDialog();
  loadBackupHistory($('#backupHistory'));
}
const auditActions={
  '/api/login':'登录','/api/logout':'退出登录','/api/password':'修改密码','/api/accounts':'管理账号','/api/preferences':'修改显示偏好',
  '/api/calendar-export':'导出日历','/api/calendar-import':'导入日历',
  '/api/calendars':'管理日历','/api/entry':'修改排班','/api/overtime':'修改加班','/api/note':'修改备注','/api/swap':'换班操作',
  '/api/person':'管理人员','/api/people-batch':'批量管理人员','/api/people-bulk':'批量调整人员','/api/shift':'管理班次',
  '/api/smart/preview':'预览智能排班','/api/smart/publish':'发布智能排班','/api/demo-clear':'清除排班','/api/calendar-clear-recovery':'单月清理恢复点','/api/shift-bindings':'管理排班人员绑定',
  '/api/smart/exclusions':'修改班次规则','/api/smart/rest-groups':'修改互斥休息规则','/api/smart/follow-groups':'修改跟班规则',
  '/api/schedule-report':'检查排班','/api/holidays/sync':'同步节假日','/api/data':'访问日历',
  '/api/backups':'查看备份列表','/api/backups/create':'创建备份','/api/backups/download':'下载备份',
  '/api/backups/restore':'恢复备份','/api/backups/settings':'修改保留设置','/api/audit':'查看审计日志',
  '/api/unknown':'其他请求',backup_retention:'清理过期备份'
};

async function loadAuditHistory(history){
  history.innerHTML='<div class="backup-empty" role="status">正在加载日志…</div>';
  try {
    const query=new URLSearchParams();
    if(auditDay)query.set('day',auditDay);
    if(auditCursors.length)query.set('before',auditCursors.at(-1));
    const result=await api('audit?'+query,undefined,'');
    if(!history.isConnected||!data)return;
    auditDay=result.day;
    const dates=[...new Set([result.day,...result.dates])].sort().reverse();
    const outcomes={success:['成功','green'],rejected:['拒绝','gray'],error:['错误','pink'],aborted:['已中断','gray']};
    history.innerHTML=`<div class="backup-list-heading audit-list-heading"><label>日期（UTC）
        <select id="auditDay">${dates.map(day=>`<option value="${esc(day)}" ${day===auditDay?'selected':''}>${esc(day)}</option>`).join('')}</select></label>
        <button class="secondary" id="auditRefresh">刷新</button></div>
      ${result.enabled?'':'<div class="backup-empty">当前实例未启用审计记录。</div>'}
      ${result.events.length?`<ul class="backup-list">${result.events.map(event=>{
        const [outcome,color]=outcomes[event.outcome]??['未知','gray'];
        const actor=event.username||event.accountId||(event.event==='backup_retention'?'系统':'未登录');
        const details=event.event==='backup_retention'?`已清理 ${esc(event.removed)} 份 · 保留 ${esc(event.retentionDays)} 天`:
          event.snapshot?esc(event.snapshot):esc([event.method,event.route,event.status].filter(value=>value!=null).join(' · '));
        return `<li class="audit-row">
          <div class="backup-row-details"><strong>${esc(event.route==='/api/calendar-invites'?(inviteActions[event.action]||'日历邀请'):event.route==='/api/calendars'&&event.action==='delete'?'删除日历':event.route==='/api/calendars'&&event.action==='delete-preview'?'预览删除日历':auditActions[event.route]??'系统操作')}</strong><small>${details}</small></div>
          <div class="backup-row-details"><span>${esc(actor)}</span><small>${esc(event.clientIp||'—')}</small></div>
          <div class="backup-row-details"><time datetime="${esc(event.at)}">${esc(new Date(event.at).toLocaleString('zh-CN'))}</time>${event.requestId?`<small title="${esc(event.requestId)}">请求 ${esc(String(event.requestId).slice(0,8))}</small>`:''}</div>
          <span class="badge ${color}">${outcome}</span></li>`;
      }).join('')}</ul>`:'<div class="backup-empty">所选日期暂无日志。</div>'}
      ${auditCursors.length||result.nextCursor?`<div class="backup-pages"><button class="secondary" id="auditPrev" ${auditCursors.length?'':'disabled'}>上一页</button><span>第 ${auditCursors.length+1} 页</span><button class="secondary" id="auditNext" ${result.nextCursor?'':'disabled'}>下一页</button></div>`:''}`;
    history.querySelector('#auditDay').onchange=({target})=>{auditDay=target.value;auditCursors=[];loadAuditHistory(history);};
    history.querySelector('#auditRefresh').onclick=()=>{auditCursors=[];loadAuditHistory(history);};
    const prev=history.querySelector('#auditPrev'),next=history.querySelector('#auditNext');
    if(prev)prev.onclick=()=>{auditCursors.pop();loadAuditHistory(history);};
    if(next)next.onclick=()=>{auditCursors.push(result.nextCursor);loadAuditHistory(history);};
  } catch (error) {
    if(history.isConnected&&data){
      history.innerHTML=`<div class="backup-empty" role="status"><p>${esc(error.message)}</p><button class="secondary">重试</button></div>`;
      history.querySelector('button').onclick=()=>loadAuditHistory(history);
    }
  }
}

function auditLogs(){
  $('#content').innerHTML=`<div class="backup-screen">
    ${heading('审计日志','按日期查看操作、操作者、来源地址及结果。')}
    <section class="backup-history" id="auditHistory" aria-label="审计记录"></section>
  </div>`;
  loadAuditHistory($('#auditHistory'));
}
function render(){if(!data)return;if(shiftFilter===overtimeShift.id&&!data.overtime?.length)shiftFilter='';({myshifts:myShiftsPage,calendar,calendars,smart,list,swaps,people,shifts,holidays:holidaysPage,accounts,settings,backups,audit:auditLogs}[page])();saveWorkspace();}
function showAppVersion(info){
  if(typeof info?.version!=='string'||!/^\d+\.\d+\.\d+$/.test(info.version))return;
  for(const label of document.querySelectorAll('[data-app-version]'))label.textContent='版本 v'+info.version;
}
fetch('/healthz',{cache:'no-store'}).then(response=>response.ok?response.json():null).then(showAppVersion).catch(()=>{});
restoreWorkspace();
