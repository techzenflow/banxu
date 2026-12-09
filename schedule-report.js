const {countCrossShifts,RULES,rotationRoleMatches}=require('./smart-schedule');
const add=(date,n)=>new Date(Date.parse(date+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
const labels={white:'白班',night:'夜班',rest:'休息',work:'正常班',duty:'值班'};

// Inspect saved entries only. Missing/ambiguous cells never count as rest.
function buildScheduleReport(db,month){
  if(typeof month!=='string'||!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month))throw Error('请选择有效检查月份（2000–2099）');
  const meta=db.smartMonths?.[month],mode=meta?.mode==='weekend'?'weekend':'rotation';
  const roster=[...new Set(meta?.roster||db.smartRoster||[])],chosen=new Set(roster),people=new Map(db.people.map(p=>[p.id,p])),shifts=new Map(db.shifts.map(s=>[s.id,s]));
  const first=month+'-01',[year,mon]=month.split('-').map(Number),days=new Date(Date.UTC(year,mon,0)).getUTCDate(),last=add(first,days-1),dates=Array.from({length:days},(_,i)=>add(first,i));
  const issues=[],notes=[],stats=[],daily=[],push=(level,code,message,date='',personId='')=>issues.push({level,code,message,date,personId,name:people.get(personId)?.name||personId});
  const roleIds=meta?.roleShiftIds||Object.fromEntries(['white','night','rest'].map(role=>{const matches=rotationRoleMatches(db,role);return [role,matches.length===1?matches[0].id:null];}));
  notes.push(meta?'名单、模式和班次映射采用本月发布记录；排班和指定/排除、轮休、跟班规则采用当前数据。':'本月没有发布记录，按当前固定20人名单、白班/夜班/休息的班次对应关系、允许单休及自动上班上限检查。');
  notes.push('仅检查名单内人员；缺排不计作休息。相邻记录缺失时只能检查已知边界，不能保证未排月份的衔接。优化提示不属于硬性违规。');
  if(!roster.length||mode==='rotation'&&roster.length!==RULES.people)push('incomplete','roster',mode==='rotation'?'固定模式需要20名不同人员，请先设置名单或发布记录。':'没有周末轮值名单。');
  for(const id of roster)if(!people.has(id))push('incomplete','person','名单中的人员已不存在。','',id);
  if((meta?.roster||db.smartRoster||[]).length!==roster.length)push('incomplete','duplicate-roster','检查名单包含重复人员。');
  for(const role of mode==='weekend'?['work','duty','rest']:['white','night','rest'])if(!shifts.has(roleIds[role]))push('incomplete','shift',`无法识别${labels[role]}班次，请检查班次配置。`);
  const validTime=t=>typeof t==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(t),restShift=shifts.get(roleIds.rest);
  if(restShift&&(restShift.start||restShift.end))push('error','shift-time','休息班次必须没有工作时间。');
  if(mode==='rotation'){
    const white=shifts.get(roleIds.white),night=shifts.get(roleIds.night);
    if(white&&night&&(!validTime(white.start)||!validTime(white.end)||!validTime(night.start)||!validTime(night.end)||white.start>=white.end||night.start<=night.end||night.end>white.start||white.end>night.start))push('error','shift-time','白班、跨夜夜班时间配置无效或相互重叠。');
  }else for(const role of ['work','duty']){const s=shifts.get(roleIds[role]);if(s&&(!validTime(s.start)||!validTime(s.end)||s.start===s.end))push('error','shift-time',`${labels[role]}必须具有有效工作时间。`);}
  const cells=new Map();for(const e of db.entries)if(chosen.has(e.personId)){const k=e.personId+'|'+e.date;if(!cells.has(k))cells.set(k,[]);cells.get(k).push(e);}
  const entriesOn=(id,date)=>cells.get(id+'|'+date)||[];
  const roleOn=(id,date)=>{const es=entriesOn(id,date);if(es.length!==1)return null;const e=es[0];if(mode==='weekend'){const weekend=[0,6].includes(new Date(date+'T00:00:00Z').getUTCDay());return e.shiftId===roleIds.rest?'rest':e.shiftId===roleIds[weekend?'duty':'work']?(weekend?'duty':'work'):null;}return ['white','night','rest'].find(r=>roleIds[r]===e.shiftId)||null;};
  const exclusions=(db.smartExclusions||[]).filter(e=>chosen.has(e.personId)&&e.date.startsWith(month+'-'));
  const restMode=meta?.summary?.restMode==='continuous'?'continuous':'single',setting=meta?.summary?.maxWorkDays;
  function adjacent(id,start,step){const result=[];for(let date=start;;date=add(date,step)){const role=roleOn(id,date);if(!role)break;result.push(role);}return step<0?result.reverse():result;}
  for(const date of dates){const row={date,white:0,night:0,rest:0,work:0,duty:0,missing:0};for(const id of roster){const es=entriesOn(id,date),role=roleOn(id,date);if(!role){row.missing++;push(es.length>1?'error':'incomplete',es.length>1?'duplicate':es.length?'unknown-shift':'missing',es.length>1?'同日有多条排班。':es.length?'班次不属于当前模式或已不存在。':'当天未排班。',date,id);}else row[role]++;}daily.push(row);
    if(mode==='rotation'&&roster.length===RULES.people){
      const {night,minWhite,maxDailyRest}=RULES;
      const minimumMissing=Math.max(0,night-row.night)+Math.max(0,minWhite-row.white);
      const impossible=row.night>night||row.rest>maxDailyRest||minimumMissing>row.missing;
      if(impossible||minimumMissing>0)push(impossible?'error':'incomplete','daily',`白班${row.white}人、夜班${row.night}人、休息${row.rest}人、未确定${row.missing}人；要求至少${minWhite}白、正好${night}夜、最多${maxDailyRest}休。`,date);
    }
    if(mode==='weekend'){
      const weekend=[0,6].includes(new Date(date+'T00:00:00Z').getUTCDay());
      const impossible=weekend?row.duty>1||row.rest>roster.length-1:row.rest>0;
      const unmet=weekend?row.duty!==1||row.rest!==roster.length-1:row.work!==roster.length;
      if(unmet)push(impossible||!row.missing?'error':'incomplete','weekend-daily',weekend?'周末应恰好1人值班，其余休息。':'工作日应全员正常上班。',date);
    }
  }
  for(const id of roster){
    const roles=dates.map(date=>roleOn(id,date)),before=adjacent(id,add(first,-1),-1),after=adjacent(id,add(last,1),1),st={personId:id,name:people.get(id)?.name||id,white:0,night:0,rest:0,work:0,duty:0,missing:0,attendance:0,maxWork:0,maxRest:0,crossShifts:null,workLimit:null};
    for(const r of roles)if(r){st[r]++;if(r!=='rest')st.attendance++;}else st.missing++;
    // Detect actual time overlap, including known shifts outside this mode.
    const slots=db.entries.filter(e=>e.personId===id&&e.date>=add(first,-1)&&e.date<=add(last,1)).flatMap(e=>{const s=shifts.get(e.shiftId);if(!s?.start||!s.end)return [];const begin=Date.parse(e.date+'T'+s.start+':00Z'),end=Date.parse(e.date+'T'+s.end+':00Z');return [{date:e.date,begin,end:end<=begin?end+86400000:end}];}).sort((a,b)=>a.begin-b.begin);
    for(let i=1;i<slots.length;i++)if(slots[i-1].end>slots[i].begin&&(slots[i-1].date.startsWith(month+'-')||slots[i].date.startsWith(month+'-')))push('error','overlap',`${slots[i-1].date}与${slots[i].date}的工作时间重叠。`,slots[i].date,id);
    if(!before.length||!after.length)push('incomplete','boundary',`${!before.length?'上月末':''}${!before.length&&!after.length?'、':''}${!after.length?'下月初':''}没有可识别记录，相关跨月检查不完整。`,'',id);
    if(mode==='rotation'){
      const remainingWork=RULES.attendance-st.attendance;
      const missingWorkTypes=Number(!st.white)+Number(!st.night);
      const impossible=remainingWork<missingWorkTypes||remainingWork>st.missing;
      if(impossible||remainingWork>0)push(impossible?'error':'incomplete','attendance',`出勤${st.attendance}天（白${st.white}、夜${st.night}），未确定${st.missing}天；要求出勤${RULES.attendance}天且白夜各至少1天。`,'',id);
      const excluded=dates.map(date=>new Set(exclusions.filter(e=>e.personId===id&&e.date===date).flatMap(e=>e.roles)));
      if(before.at(-1)==='night')excluded[0].add('white');if(after[0]==='white')excluded[days-1].add('night');
      const tail=(arr,rest)=>{let n=0;for(const r of arr){if((r==='rest')!==rest)break;n++;}return n;},priorWork=tail([...before].reverse(),false),priorRest=tail([...before].reverse(),true),nextWork=tail(after,false),nextRest=tail(after,true);
      // Same personal feasibility rule as the generator's automatic work limit.
      const feasible=limit=>{let states=new Map([[`0:${priorRest?-priorRest:priorWork}`,[0,priorRest?-priorRest:priorWork]]]);for(let d=0;d<days;d++){const next=new Map();for(const [n,run] of states.values())for(const off of [false,true]){if(off?excluded[d].has('rest'):excluded[d].has('white')&&excluded[d].has('night'))continue;const count=n+Number(off),streak=off?Math.min(0,run)-1:Math.max(0,run)+1;if(count>days-22||count+days-d-1<days-22||streak>limit||streak<-4)continue;next.set(count+':'+streak,[count,streak]);}states=next;}return [...states.values()].some(([n,run])=>n===days-22&&(run<0?-run+nextRest<=4:run+nextWork<=limit));};
      let limit=Number.isInteger(setting)&&setting>=7&&setting<=22?setting:7;if(!Number.isInteger(setting))while(limit<=22&&!feasible(limit))limit++;
      st.workLimit=limit<=22?limit:null;
      if(limit>22)push('error','work-limit','当前个人指定规则、出勤额度与已知边界无法满足最多22天连续上班和4天连休。','',id);
      else if(limit>7&&!Number.isInteger(setting))push('warning','relaxed',`按当前个人规则计算，自动连续上班上限为${limit}天。`,'',id);
      const sequence=[...before,...roles,...after];let runStart=0;
      for(let i=0;i<=sequence.length;i++){if(i&&sequence[i]&&sequence[i-1]&&(sequence[i]==='rest')===(sequence[i-1]==='rest'))continue;const length=i-runStart,r=sequence[i-1],overlap=runStart<before.length+days&&i>before.length;if(r&&overlap){const rest=r==='rest',date=add(first,Math.max(0,runStart-before.length));st[rest?'maxRest':'maxWork']=Math.max(st[rest?'maxRest':'maxWork'],length);if(rest&&length>4||!rest&&limit<=22&&length>limit)push('error',rest?'rest-streak':'work-streak',`连续${rest?'休息':'上班'}${length}天，超过${rest?4:limit}天上限（含已知跨月记录）。`,date,id);if(rest&&restMode==='continuous'&&length===1){const known=sequence[runStart-1]&&sequence[i];push(known?'error':'incomplete','single-rest',known?'连续轮休模式出现单日休息。':'休息段相邻记录缺失，无法确定是否单休。',date,id);}}runStart=i;}
      for(let d=0;d<=days;d++){const a=d===0?before.at(-1):roles[d-1],b=d===days?after[0]:roles[d];if(a==='night'&&b==='white')push('error','night-white','夜班次日直接转白班。',add(first,d),id);}
      if(!st.missing){const crosses=countCrossShifts(roles,before.slice(-9),after.slice(0,9));st.crossShifts=crosses.length;if(crosses.length)push('warning','cross',`共${crosses.length}次叉班，日期：${crosses.map(d=>add(first,d)).join('、')}。`,'',id);if(st.white<8||st.night<8)push('warning','balance',`白${st.white}天、夜${st.night}天，未达到各至少8天的优化目标。`,'',id);}
      let maxRest=0;for(let d=0;d<=days-10;d++)maxRest=Math.max(maxRest,roles.slice(d,d+10).filter(r=>r==='rest').length);if(maxRest>5)push('warning','rest-window',`10天内最多休息${maxRest}天，休息较集中。`,'',id);
    }
    stats.push(st);
  }
  if(mode==='rotation'){
    for(const e of exclusions)if(e.roles.includes(roleOn(e.personId,e.date)))push('error','exclusion',`实际${labels[roleOn(e.personId,e.date)]}违反当前指定/排除规则。`,e.date,e.personId);
    for(const group of db.smartRestGroups||[])for(const date of dates){const resting=group.personIds.filter(id=>chosen.has(id)&&roleOn(id,date)==='rest');if(resting.length>1)push('error','rest-group',`不可同时轮休组有多人休息：${resting.map(id=>people.get(id)?.name||id).join('、')}。`,date);}
    for(const group of db.smartFollowGroups||[])if(chosen.has(group.leaderId))for(const id of group.followerIds.filter(id=>chosen.has(id))){let shared=0,matched=0;for(const date of dates){const a=roleOn(group.leaderId,date),b=roleOn(id,date);if(a&&b&&a!=='rest'&&b!=='rest'){shared++;if(a===b)matched++;}}if(shared>matched)push('warning','follow',`跟随${people.get(group.leaderId)?.name||group.leaderId}，共同出勤同班${matched}/${shared}天；不同班属于优化提示。`,'',id);}
  }else{
    for(const date of dates.filter(d=>[0,6].includes(new Date(d+'T00:00:00Z').getUTCDay()))){const sat=new Date(date+'T00:00:00Z').getUTCDay()===0?add(date,-1):date;if(date!==sat&&sat>=first)continue;const sun=add(sat,1),a=roster.filter(id=>roleOn(id,sat)==='duty'),b=roster.filter(id=>roleOn(id,sun)==='duty');if(a.length===1&&b.length===1&&a[0]!==b[0])push('error','weekend-pair',`${sat}与${sun}不是同一人值班。`,date);}
    notes.push('周末按自然周检查全员工作日出勤、周末一人值班及周六日同人；换班后是否仍按原名单顺序轮值不作硬性判定。');
  }
  const counts={error:0,incomplete:0,warning:0};for(const issue of issues)counts[issue.level]++;
  return {month,mode,roster,source:meta?'published':'current',generatedAt:new Date().toISOString(),notes,issues,stats,daily,counts,outsiderCount:db.entries.filter(e=>e.date.startsWith(month+'-')&&!chosen.has(e.personId)).length,status:counts.error?'violations':counts.incomplete?'incomplete':'passed'};
}
module.exports={buildScheduleReport};
