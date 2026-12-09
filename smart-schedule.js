const crypto=require('node:crypto');
const {buildAttendance,buildFlexibleAttendance,restConcentration}=require('./attendance-patterns');
const {buildWeekendPlan}=require('./weekend-schedule');

const RULES={people:20,attendance:22,night:7,minWhite:7,maxDailyRest:6};
const fail=message=>{throw Error(message);};
const monthKey=d=>d.toISOString().slice(0,7),dayKey=d=>d.toISOString().slice(0,10);
const rotate=(items,n)=>items.slice(n).concat(items.slice(0,n));
const sameSet=(a,b)=>a.length===b.length&&a.every(x=>b.includes(x));
const ROLE_DEFS={white:{id:'smart-white',name:'白班',start:'08:00',end:'20:00',color:'blue'},night:{id:'smart-night',name:'夜班',start:'20:00',end:'08:00',color:'purple'},rest:{id:'smart-rest',name:'休息',start:'',end:'',color:'gray'}};
const roleName={white:'白班',night:'夜班',rest:'休息'};

// Rotation roles are scheduling concepts, independent of user-editable shift labels.
function rotationRoleMatches(db,role){
  const def=ROLE_DEFS[role];
  const tagged=db.shifts.filter(s=>s.rotationRole===role);
  if(tagged.length)return tagged;
  const historical=Object.keys(db.smartMonths||{}).sort().reverse().map(month=>db.smartMonths[month]).find(meta=>meta?.mode!=='weekend'&&meta?.roleShiftIds?.[role]);
  const linked=historical&&db.shifts.find(s=>s.id===historical.roleShiftIds[role]&&(!s.rotationRole||s.rotationRole===role));
  if(linked)return [linked];
  const builtIn=db.shifts.find(s=>s.id===def.id&&(!s.rotationRole||s.rotationRole===role));
  if(builtIn)return [builtIn];
  return db.shifts.filter(s=>!s.rotationRole&&s.name===def.name);
}
function rotationRoleForShift(db,id){
  return Object.keys(ROLE_DEFS).find(role=>{const matches=rotationRoleMatches(db,role);return matches.length===1&&matches[0].id===id;});
}

// Constraint-aware allocation. Night workers remain on night until the next
// rest block. A bounded backtracking search looks ahead to mandatory nights,
// preventing an earlier optional assignment from blocking a later exclusion.
// Every individual must work both shift types; prefer balanced night totals.
function assignNightsConstrained(roster,attendance,days,firstPreference,{rank,priorNight,historyNight,excluded,preferStability=false,preferNightBalance=true,followGroups=[]}){
  const bits=new Map(roster.map((id,i)=>[id,1<<i])),pop=n=>{let c=0;for(;n;n&=n-1)c++;return c;};
  const full=(1<<roster.length)-1,work=[],eligible=[],mandatory=[],path=[],failed=new Set(),prefIndex=new Map(firstPreference.map((id,i)=>[id,i])),nightCounts=new Map(roster.map(id=>[id,0]));let visits=0;
  for(let d=0;d<days;d++){let working=0,allowed=0,required=0;for(const id of roster){const profile=attendance.get(id),bit=bits.get(id);if(profile.rest[d])continue;working|=bit;if(excluded(id,d,'white'))required|=bit;let canNight=true;for(let k=d;k<days&&!profile.rest[k];k++){if(excluded(id,k,'night'))canNight=false;}if(canNight)allowed|=bit;}if((required&~allowed)||pop(required)>7||pop(allowed)<7)return null;work.push(working);eligible.push(allowed);mandatory.push(required);}
  const followLinks=work.map(w=>followGroups.flatMap(g=>g.followerIds.map(id=>[bits.get(g.leaderId),bits.get(id)])).filter(([a,b])=>(w&a)&&(w&b)));
  let rankedMasks=0;const followMismatch=(mask,d)=>followLinks[d].reduce((n,[a,b])=>n+Number(!!(mask&a)!==!!(mask&b)),0);
  const viable=(mask,d)=>{let kept=mask;for(let next=d+1;next<days&&kept;next++){kept&=work[next];if((kept&~eligible[next])||pop(kept|mandatory[next])>7)return false;}return true;};
  const remaining=(id,d)=>{let n=0;while(d+n<days&&!attendance.get(id).rest[d+n])n++;return n;};
  const preference=(id,d)=>{if(d===0)return prefIndex.get(id)??100;const bit=bits.get(id);for(let k=d-1;k>=0;k--)if(work[k]&bit)return path[k]&bit?0:attendance.get(id).rest[d-1]?1:2;return 1;};
  const futureNight=Array(days+1).fill(0),futureWhite=Array(days+1).fill(0);for(let d=days-1;d>=0;d--){futureNight[d]=futureNight[d+1]|eligible[d];futureWhite[d]=futureWhite[d+1]|(work[d]&~mandatory[d]);}
  if(futureNight[0]!==full||futureWhite[0]!==full)return null;
  function search(d,previous,seenNight,seenWhite){if(d===days)return seenNight===full&&seenWhite===full;const needFirstNight=full&~seenNight&~futureNight[d+1],needFirstWhite=full&~seenWhite&~futureWhite[d+1];let needed=(previous&work[d])|mandatory[d]|needFirstNight,allowed=eligible[d]&~needFirstWhite;if((needed&~allowed)||pop(needed)>7||(needFirstWhite&~work[d])||pop(allowed)<7)return false;const key=d+':'+needed+':'+seenNight+':'+seenWhite;if(failed.has(key)||++visits>50000)return false;const projected=id=>nightCounts.get(id)+remaining(id,d)*0.65,overTarget=id=>Math.max(0,nightCounts.get(id)+remaining(id,d)-Math.ceil(days*7/roster.length)-3);const candidates=roster.filter(id=>(allowed&bits.get(id))&&!(needed&bits.get(id))).sort((a,b)=>d===0?preference(a,d)-preference(b,d)||rank.get(a)-rank.get(b):(preferStability?(preferNightBalance?Number(overTarget(a)>0)-Number(overTarget(b)>0):0)||(preference(a,d)===0?0:1)-(preference(b,d)===0?0:1)||Number(!!(seenNight&bits.get(a)))-Number(!!(seenNight&bits.get(b)))||remaining(b,d)-remaining(a,d)||projected(a)-projected(b):projected(a)-projected(b)||preference(a,d)-preference(b,d))||priorNight(a)-priorNight(b)||historyNight(a)-historyNight(b)||rank.get(a)-rank.get(b));
    function tryMask(mask){if(!viable(mask,d))return false;const newNight=seenNight|mask,newWhite=seenWhite|(work[d]&~mask);if((newNight|futureNight[d+1])!==full||(newWhite|futureWhite[d+1])!==full)return false;path[d]=mask;for(const id of roster)if(mask&bits.get(id))nightCounts.set(id,nightCounts.get(id)+1);const result=search(d+1,mask,newNight,newWhite);if(result)return true;for(const id of roster)if(mask&bits.get(id))nightCounts.set(id,nightCounts.get(id)-1);return false;}
    function choose(start,left,mask){if(visits>50000)return false;if(left===0)return tryMask(mask);for(let i=start;i<=candidates.length-left;i++)if(choose(i+1,left-1,mask|bits.get(candidates[i])))return true;return false;}
    // Rank complete day assignments by group alignment, then fall back to the
    // ordinary feasible search if the soft preference exhausts its budget.
    if(followGroups.length&&rankedMasks>150000)return false;
    if(followLinks[d].length){const ranked=[];function collect(start,left,mask){if(rankedMasks>150000)return;if(left===0){rankedMasks++;ranked.push({mask,score:followMismatch(mask,d)});return;}for(let i=start;i<=candidates.length-left;i++)collect(i+1,left-1,mask|bits.get(candidates[i]));}collect(0,7-pop(needed),needed);ranked.sort((a,b)=>a.score-b.score);for(const {mask} of ranked){if(rankedMasks>150000)break;if(tryMask(mask))return true;}}
    else if(choose(0,7-pop(needed),needed))return true;failed.add(key);return false;}
  if(!search(0,0,0,0))return null;return {nightAt:path.map(mask=>new Set(roster.filter(id=>mask&bits.get(id))))};
}

// Every A→B→A counts, even when the middle block lasts several days.
// A new shift worked alone between rests also counts, once per block.
function countCrossShifts(roles,before=[],after=[]){
  const sequence=[...before,...roles,...after],runs=[];
  for(let day=0;day<sequence.length;day++){
    const role=sequence[day];
    if(role==='rest')continue;
    const run=runs.at(-1);
    if(run?.role===role)run.days.push(day);
    else runs.push({role,days:[day]});
  }
  const crosses=[];
  for(let i=1;i<runs.length;i++){
    const run=runs[i],first=run.days[0];
    const returning=runs[i+1]?.days[0];
    const overlapsMonth=first<before.length+roles.length;
    const returns=overlapsMonth&&returning!==undefined&&returning>=before.length;
    const isolatedSwitch=sequence[first-1]==='rest'&&sequence[first+1]==='rest';
    if(returns||(overlapsMonth&&first>=before.length&&isolatedSwitch))crosses.push(Math.max(0,first-before.length));
  }
  return crosses;
}

// Aim for at least eight days of each shift out of the fixed 22 workdays.
const MIN_SHIFT_DAYS=8;
function balanceViolation(nights){
  return Math.max(0,MIN_SHIFT_DAYS-Math.min(nights,RULES.attendance-nights));
}

// Count transitions between consecutive worked shifts, ignoring rest days.
// A white-rest-white sequence is stable; a white-rest-night sequence changes shift.
function measureShiftChanges(roster,attendance,allocation,days,edges){
 const byPerson=new Map();for(const id of roster){let previous='',changes=0,nights=0;const roles=[];for(let d=0;d<days;d++){const role=attendance.get(id).rest[d]?'rest':allocation.nightAt[d].has(id)?'night':'white';roles.push(role);if(role==='rest')continue;if(previous&&role!==previous)changes++;if(role==='night')nights++;previous=role;}const [before,after]=edges.get(id);byPerson.set(id,{changes,nights,crosses:countCrossShifts(roles,before,after)});}
 const stats=[...byPerson.values()],total=stats.reduce((n,s)=>n+s.changes,0),max=Math.max(...stats.map(s=>s.changes)),spread=Math.max(...stats.map(s=>s.nights))-Math.min(...stats.map(s=>s.nights));const target=days*7/roster.length,imbalance=stats.reduce((n,s)=>n+(s.nights-target)**2,0);const crosses=stats.reduce((n,s)=>n+s.crosses.length,0),maxCrosses=Math.max(...stats.map(s=>s.crosses.length));return {byPerson,total,max,crosses,maxCrosses,imbalance,spread,balancePenalty:stats.reduce((n,s)=>n+balanceViolation(s.nights)**2,0),score:total*100+max*8};
}

// Followers have independent rest days. Only dates where both people work
// contribute to alignment; a specified or necessary different shift is allowed.
function measureFollow(followGroups,attendance,allocation,days,month){
  const exceptions=[],members=[];let shared=0,matched=0;
  for(const g of followGroups)for(const personId of g.followerIds){let together=0,same=0;for(let d=0;d<days;d++){if(attendance.get(g.leaderId).rest[d]||attendance.get(personId).rest[d])continue;together++;const leaderRole=allocation.nightAt[d].has(g.leaderId)?'night':'white',role=allocation.nightAt[d].has(personId)?'night':'white';if(role===leaderRole)same++;else if(month)exceptions.push({date:`${month}-${String(d+1).padStart(2,'0')}`,leaderId:g.leaderId,personId,leaderRole,role});}shared+=together;matched+=same;members.push({leaderId:g.leaderId,personId,shared:together,matched:same});}
  return {shared,matched,mismatched:shared-matched,members,exceptions};
}

// Improve a feasible assignment by exchanging opposite shifts over complete
// work intervals. Swaps preserve daily night headcount and each person's rest
// dates. Check both ends of the interval so nobody is moved directly from
// night to white within the month; month boundaries and exclusions still hold.
function improveShiftLayout(roster,attendance,allocation,days,{followGroups,excluded,edges,prioritizeFollow}){
  const roles=new Map(roster.map(id=>[id,Array.from({length:days},(_,d)=>attendance.get(id).rest[d]?'rest':allocation.nightAt[d].has(id)?'night':'white')])),links=followGroups.flatMap(g=>g.followerIds.map(id=>[g.leaderId,id])),nightCount=new Map(roster.map(id=>[id,roles.get(id).filter(r=>r==='night').length]));
  const crosses=(id,row)=>countCrossShifts(row,...edges.get(id)).length;
  const changes=row=>{
    let last=null,count=0;
    for(const role of row)if(role!=='rest'){
      if(last&&last!==role)count++;
      last=role;
    }
    return count;
  };
  // Everyone works 22 days, so equalizing nights equalizes white shifts too.
  const balanceTarget=days*RULES.night/roster.length;
  const balanceCost=count=>(count-balanceTarget)**2;
  const crossCounts=new Map(roster.map(id=>[id,crosses(id,roles.get(id))]));
  const mismatch=(a,b)=>a!=='rest'&&b!=='rest'&&a!==b?1:0;
  const borderValid=(id,row,start,end,role)=>!(start>0&&row[start-1]==='night'&&role==='white')&&!(end<days-1&&role==='night'&&row[end+1]==='white');
  for(let pass=0;pass<16;pass++){let best=null;for(let i=0;i<roster.length;i++)for(let j=i+1;j<roster.length;j++){const a=roster[i],b=roster[j],rowA=roles.get(a),rowB=roles.get(b),affected=links.filter(link=>link.includes(a)||link.includes(b));
      for(let start=0;start<days;start++){const ra=rowA[start],rb=rowB[start];if(ra==='rest'||rb==='rest'||ra===rb)continue;let gain=0;for(let end=start;end<days&&rowA[end]===ra&&rowB[end]===rb;end++){if(excluded(a,end,rb)||excluded(b,end,ra))break;const before=id=>roles.get(id)[end],after=id=>id===a?rb:id===b?ra:before(id);for(const [leader,member] of affected)gain+=mismatch(before(leader),before(member))-mismatch(after(leader),after(member));const len=end-start+1,delta=ra==='night'?-len:len,na=nightCount.get(a)+delta,nb=nightCount.get(b)-delta;if(na<=0||na>=22||nb<=0||nb>=22||!borderValid(a,rowA,start,end,rb)||!borderValid(b,rowB,start,end,ra))continue;
        const replacementA=rowA.slice(),replacementB=rowB.slice();
        replacementA.fill(rb,start,end+1);replacementB.fill(ra,start,end+1);
        const ca=crosses(a,replacementA),cb=crosses(b,replacementB);
        const crossGain=crossCounts.get(a)+crossCounts.get(b)-ca-cb;
        const excess=count=>Math.max(0,count-2)**2;
        const excessGain=excess(crossCounts.get(a))+excess(crossCounts.get(b))-excess(ca)-excess(cb);
        const changeGain=changes(rowA)+changes(rowB)-changes(replacementA)-changes(replacementB);
        const balanceGain=Math.round(balanceCost(nightCount.get(a))+balanceCost(nightCount.get(b))-balanceCost(na)-balanceCost(nb));
        const fairnessGain=balanceViolation(nightCount.get(a))**2+balanceViolation(nightCount.get(b))**2
          -balanceViolation(na)**2-balanceViolation(nb)**2;
        const improvement=fairnessGain*1e10+crossGain*10000000+excessGain*100000+balanceGain*1000+gain*(prioritizeFollow?30000:2000)+changeGain;
        if(improvement<=0)continue;
        if(!best||improvement>best.improvement||(improvement===best.improvement&&len<best.len)){
          best={a,b,replacementA,replacementB,improvement,len,na,nb,ca,cb};
        }
      }}
    }
    if(!best)break;
    const {a,b,replacementA,replacementB,na,nb,ca,cb}=best;
    roles.set(a,replacementA);roles.set(b,replacementB);
    nightCount.set(a,na);nightCount.set(b,nb);
    crossCounts.set(a,ca);crossCounts.set(b,cb);
  }
  return {nightAt:Array.from({length:days},(_,d)=>new Set(roster.filter(id=>roles.get(id)[d]==='night')))};
}

function buildSmartPlan(db,month,rosterIds,{mode='rotation',restMode='single',maxWorkDays='auto',optimization='min-cross',shiftIds,startAnchor}={}){
  if(mode==='weekend')return buildWeekendPlan(db,month,rosterIds,{shiftIds,startAnchor});
  if(mode!=='rotation')fail('请选择有效智能排班模式');
  if(!['min-cross','follow'].includes(optimization))fail('请选择有效的排班优化目标');
  if(!['continuous','single'].includes(restMode))fail('请选择有效的轮休模式');
  if(maxWorkDays!=='auto'&&(!Number.isInteger(maxWorkDays)||maxWorkDays<7||maxWorkDays>22))fail('连续上班上限须选择自动放宽或7–22天');
  if(typeof month!=='string'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||Number(month.slice(0,4))<2000||Number(month.slice(0,4))>2099)fail('请选择有效排班月份（2000–2099）');
  if(!Array.isArray(rosterIds)||rosterIds.length!==20||new Set(rosterIds).size!==20||rosterIds.some(id=>!db.people.some(p=>p.id===id)))fail('智能排班必须选择20名不同的有效人员');
  const roster=db.people.filter(p=>rosterIds.includes(p.id)).map(p=>p.id).sort(),months=Object.fromEntries(Object.entries(db.smartMonths||{}).filter(([,meta])=>meta.mode!=='weekend'));
  if(db.smartRoster?.length&&!sameSet(db.smartRoster,roster))fail('智能排班已有固定人员名单，请使用原来的20人名单');
  const [year,m]=month.split('-').map(Number),lastDate=new Date(Date.UTC(year,m,0)),days=lastDate.getUTCDate(),prevDate=new Date(Date.UTC(year,m-1,0)),nextDate=new Date(Date.UTC(year,m,1)),prevMonth=monthKey(prevDate),nextMonth=monthKey(nextDate),restDays=days-22;
  const exclusions=(db.smartExclusions||[]).filter(r=>roster.includes(r.personId)&&r.date.startsWith(month+'-')).sort((a,b)=>a.date.localeCompare(b.date)||a.personId.localeCompare(b.personId)),excludedByPerson=new Map(roster.map(id=>[id,Array.from({length:days},()=>new Set())])),peopleById=new Map(db.people.map(p=>[p.id,p]));
  const restGroups=(db.smartRestGroups||[]).map(g=>({...g,personIds:g.personIds.filter(id=>roster.includes(id)).sort()})).filter(g=>g.personIds.length>=2).sort((a,b)=>a.id.localeCompare(b.id)),groupLabel=g=>g.personIds.map(id=>peopleById.get(id).name).join('、'),groupsAllow=ids=>restGroups.every(g=>g.personIds.filter(id=>ids.includes(id)).length<=1),hasConstraints=!!(exclusions.length||restGroups.length);
  const followGroups=(db.smartFollowGroups||[]).filter(g=>roster.includes(g.leaderId)).map(g=>({...g,followerIds:g.followerIds.filter(id=>id!==g.leaderId&&roster.includes(id)).sort()})).filter(g=>g.followerIds.length).sort((a,b)=>a.id.localeCompare(b.id));
  const prioritizeFollow=optimization==='follow'&&followGroups.length>0;
  for(const g of restGroups)if(g.personIds.length*restDays>days)fail(`不可同时轮休规则（${groupLabel(g)}）与本月每人${restDays}天休息冲突：同组休息总量超过本月天数，请缩小人员组合`);
  if(restGroups.length){const peers=new Map(roster.map(id=>[id,new Set()]));for(const g of restGroups)for(const id of g.personIds)for(const other of g.personIds)if(other!==id)peers.get(id).add(other);const limit=Math.floor(days/restDays)+1;function clique(ids,chosen=[]){if(chosen.length===limit)return chosen;if(chosen.length+ids.length<limit)return null;for(let i=0;i<=ids.length-(limit-chosen.length);i++){const id=ids[i],found=clique(ids.slice(i+1).filter(other=>peers.get(id).has(other)),[...chosen,id]);if(found)return found;}return null;}const conflict=clique(roster);if(conflict)fail(`多条不可同时轮休规则组合后产生冲突（${conflict.map(id=>peopleById.get(id).name).join('、')}）：互斥休息总量超过本月天数，请调整人员组合`);}
  for(const rule of exclusions){const d=Number(rule.date.slice(8))-1;if(d<0||d>=days||!Array.isArray(rule.roles)||rule.roles.some(r=>!roleName[r]))fail('存在无效班次排除规则，请检查');for(const role of rule.roles)excludedByPerson.get(rule.personId)[d].add(role);}
  const excluded=(id,d,role)=>excludedByPerson.get(id)[d].has(role),forceRest=(id,d)=>excluded(id,d,'white')&&excluded(id,d,'night');
  const roleShifts={},newShifts=[];for(const [role,def] of Object.entries(ROLE_DEFS)){const matches=rotationRoleMatches(db,role);if(matches.length>1)fail(`班次管理中存在多个“${def.name}”，请保留一个唯一班次`);if(matches.length===1)roleShifts[role]=matches[0];else{if(db.shifts.some(s=>s.id===def.id))fail(`班次标识冲突：${def.name}`);roleShifts[role]={...def};newShifts.push(roleShifts[role]);}}
  if(new Set(Object.values(roleShifts).map(s=>s.id)).size!==3)fail('白班、夜班及休息必须使用不同班次');
  const {white,night,rest}=roleShifts,validTime=t=>typeof t==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(t);if(!validTime(white.start)||!validTime(white.end)||!validTime(night.start)||!validTime(night.end)||white.start>=white.end||night.start<=night.end||night.end>white.start||white.end>night.start||rest.start||rest.end)fail('请在班次管理设置不重叠的白班、跨夜夜班及无时间的休息班次');
  const roleFor=shiftId=>Object.keys(roleShifts).find(role=>roleShifts[role].id===shiftId),selectedEntries=db.entries.filter(e=>roster.includes(e.personId));
  const stateOn=date=>{const entries=selectedEntries.filter(e=>e.date===date),state={white:[],night:[],rest:[]};if(entries.length!==20||new Set(entries.map(e=>e.personId)).size!==20)return null;for(const entry of entries){const role=roleFor(entry.shiftId);if(!role)return null;state[role].push(entry.personId);}return state.night.length===7?state:null;};
  const before=stateOn(dayKey(prevDate)),next=stateOn(dayKey(nextDate)),warnings=[];if(!before&&months[prevMonth])fail(`上月最后一天（${dayKey(prevDate)}）没有完整20人及7人夜班，请先修正该日记录`);if(months[nextMonth]&&!next)fail('下月第一天已有排班但缺少完整20人及7人夜班，请先检查下月第一天');
  // Enforce the same night-to-white rule across month boundaries. Even if a
  // neighboring day has only partial manual records, use every known shift.
  const priorNightIds=new Set(selectedEntries.filter(e=>e.date===dayKey(prevDate)&&roleFor(e.shiftId)==='night').map(e=>e.personId)),nextWhiteIds=new Set(selectedEntries.filter(e=>e.date===dayKey(nextDate)&&roleFor(e.shiftId)==='white').map(e=>e.personId));
  for(const id of priorNightIds){if(excluded(id,0,'night')&&excluded(id,0,'rest'))fail(`${peopleById.get(id).name} 上月最后一天为夜班，本月1号不能直接转白班；已指定白班，请先安排休息或改为夜班`);excludedByPerson.get(id)[0].add('white');}
  for(const id of nextWhiteIds){if(excluded(id,days-1,'white')&&excluded(id,days-1,'rest'))fail(`${peopleById.get(id).name} 下月1号已有白班，本月底不能安排夜班；请调整月底指定班次或下月排班`);excludedByPerson.get(id)[days-1].add('night');}
  for(const id of roster){const rules=excludedByPerson.get(id),forced=rules.filter(s=>s.has('white')&&s.has('night')).length;if(rules.some(s=>s.size===3))fail(`${peopleById.get(id).name} 某天的三个班次全部被排除`);if(forced>restDays)fail(`${peopleById.get(id).name} 已指定${forced}天不能出勤，超过本月${restDays}天休息额度，无法满足22天出勤`);if(rules.filter(s=>s.has('rest')).length>22)fail(`${peopleById.get(id).name} 指定必须出勤的日期超过22天`);let workRun=0,restRun=0;for(let d=0;d<days;d++){workRun=rules[d].has('rest')?workRun+1:0;restRun=forceRest(id,d)?restRun+1:0;if(restRun>4)fail(`${peopleById.get(id).name} 的指定班次导致连续休息超过4天，请调整排除规则`);if(maxWorkDays!=='auto'&&workRun>maxWorkDays)fail(`${peopleById.get(id).name} 的指定班次导致连续上班超过${maxWorkDays}天，请提高上限或调整排除规则`);}for(const role of ['white','night'])if(rules.every(s=>s.has(role)))fail(`${peopleById.get(id).name} 整月排除${roleName[role]}，与每人必须同时安排白班和夜班的规则冲突`);}
  for(let d=0;d<days;d++){const date=month+'-'+String(d+1).padStart(2,'0'),resting=roster.filter(id=>forceRest(id,d));if(resting.length>RULES.maxDailyRest)fail(`${date} 已指定${resting.length}人休息（${resting.map(id=>peopleById.get(id).name).join('、')}），每日白班至少7人、夜班7人时最多允许6人休息，请调整指定休息`);if(roster.filter(id=>!excluded(id,d,'night')).length<7)fail(`${date} 可以上夜班的人员不足7人，请调整排除规则`);if(roster.filter(id=>!excluded(id,d,'white')).length<RULES.minWhite)fail(`${date} 可以上白班的人员不足7人，请调整排除规则`);if(roster.filter(id=>excluded(id,d,'rest')&&excluded(id,d,'white')).length>RULES.night)fail(`${date} 指定夜班超过7人，请调整排除规则`);for(const g of restGroups)if(g.personIds.filter(id=>forceRest(id,d)).length>1)fail(`${date} 的指定休息与不可同时轮休规则冲突（${groupLabel(g)}）`);}
  const profileAllowed=(id,profile)=>{if(!streakAllowed(id,profile))return false;let nightContinues=true,canWhite=false,canNight=false;for(let d=days-1;d>=0;d--){if(profile.rest[d]){if(excluded(id,d,'rest'))return false;nightContinues=true;}else{if(excluded(id,d,'night'))nightContinues=false;if(excluded(id,d,'white')&&!nightContinues)return false;if(!excluded(id,d,'white'))canWhite=true;if(nightContinues)canNight=true;}}return canWhite&&canNight;};
  const ordered=rotate(roster,(year*12+m)%20),rank=new Map(ordered.map((id,i)=>[id,i])),historical=selectedEntries.filter(e=>e.date<month+'-01'),histByKey=new Map(historical.map(e=>[e.personId+'|'+e.date,e])),shiftMap=new Map(db.shifts.map(s=>[s.id,s])),priorWorkMap=new Map(),priorNightMap=new Map(roster.map(id=>[id,0])),historyNightMap=new Map(roster.map(id=>[id,0]));
  for(const e of historical)if(roleFor(e.shiftId)==='night'){historyNightMap.set(e.personId,historyNightMap.get(e.personId)+1);if(e.date.startsWith(prevMonth+'-'))priorNightMap.set(e.personId,priorNightMap.get(e.personId)+1);}
  const entryByDay=new Map(selectedEntries.map(e=>[e.personId+'|'+e.date,e])),priorRestMap=new Map(),nextWorkMap=new Map(),nextRestMap=new Map();
  function adjacentRun(id,start,step){let d=new Date(start),kind=null,count=0;for(;;){const entry=entryByDay.get(id+'|'+dayKey(d)),s=entry&&shiftMap.get(entry.shiftId),role=entry&&roleFor(entry.shiftId),type=role==='rest'?'rest':s?.start&&s?.end?'work':null;if(!type||(kind&&kind!==type))break;kind=type;count++;d.setUTCDate(d.getUTCDate()+step);}return {work:kind==='work'?count:0,rest:kind==='rest'?count:0};}
  for(const personId of roster){const a=adjacentRun(personId,prevDate,-1),b=adjacentRun(personId,nextDate,1);priorWorkMap.set(personId,a.work);priorRestMap.set(personId,a.rest);nextWorkMap.set(personId,b.work);nextRestMap.set(personId,b.rest);}
  function adjacentRoles(id,start,step){
    const d=new Date(start),roles=[];
    for(let i=0;i<9;i++,d.setUTCDate(d.getUTCDate()+step)){
      const entry=entryByDay.get(id+'|'+dayKey(d)),role=entry&&roleFor(entry.shiftId);
      if(!role)break;
      roles.push(role);
    }
    return step<0?roles.reverse():roles;
  }
  const edges=new Map(roster.map(id=>[id,[adjacentRoles(id,prevDate,-1),adjacentRoles(id,nextDate,1)]]));
  const adjacentLimits=id=>({priorWork:priorWorkMap.get(id)||0,priorRest:priorRestMap.get(id)||0,nextWork:nextWorkMap.get(id)||0,nextRest:nextRestMap.get(id)||0});
  function streakQuality(id,profile){const l=adjacentLimits(id),rest=profile.rest;let work=l.priorWork,off=l.priorRest,maxWork=0,maxRest=0;for(const r of rest){if(r){work=0;off++;maxRest=Math.max(maxRest,off);}else{off=0;work++;maxWork=Math.max(maxWork,work);}}if(rest.at(-1))maxRest=Math.max(maxRest,off+l.nextRest);else maxWork=Math.max(maxWork,work+l.nextWork);return {maxWork,maxRest};}
  const workLimits=new Map(),workLimit=id=>workLimits.get(id)||7,streakAllowed=(id,profile)=>{const q=streakQuality(id,profile);return q.maxWork<=workLimit(id)&&q.maxRest<=4;};
  // Check each person's attendance quota and forced days before entering the
  // shared search. Even when workdays are not explicitly required, a fully
  // booked rest quota can force an overlong work streak.
  function feasibleStreak(id,limit,firstRest){const l=adjacentLimits(id),initial=l.priorRest?-l.priorRest:l.priorWork;let states=new Map([[`0:${initial}`,[0,initial]]]);for(let d=0;d<days;d++){const nextStates=new Map();for(const [count,run] of states.values())for(const off of [false,true]){if((d===0&&typeof firstRest==='boolean'&&off!==firstRest)||(off?excluded(id,d,'rest'):forceRest(id,d)))continue;const n=count+Number(off),streak=off?Math.min(0,run)-1:Math.max(0,run)+1;if(n>restDays||n+days-d-1<restDays||streak>limit||streak<-4)continue;nextStates.set(n+':'+streak,[n,streak]);}states=nextStates;if(!states.size)break;}return [...states.values()].some(([n,run])=>n===restDays&&(run<0?-run+l.nextRest<=4:run+l.nextWork<=limit));}
  for(const id of roster){let limit=maxWorkDays==='auto'?7:maxWorkDays;if(maxWorkDays==='auto'){while(limit<=22&&!feasibleStreak(id,limit))limit++;}if(limit>22||(maxWorkDays!=='auto'&&!feasibleStreak(id,limit)))fail(`${peopleById.get(id).name} 的指定班次、22天出勤额度或相邻月份记录无法同时满足连续上班最多${Math.min(limit,22)}天、连续休息最多4天，请提高上班上限或调整该人员排班条件`);workLimits.set(id,limit);}
  if(maxWorkDays==='auto'){const relaxed=roster.filter(id=>workLimit(id)>7);if(relaxed.length)warnings.push(`因指定班次或月休额度无法满足7天上限，本次仅对以下人员按最低需要放宽：${relaxed.map(id=>`${peopleById.get(id).name} ${workLimit(id)}天`).join('；')}。其余人员仍最多连续上班7天。`);}
  const priorWork=id=>priorWorkMap.get(id)||0,priorNight=id=>priorNightMap.get(id)||0,historyNight=id=>historyNightMap.get(id)||0,nightPreference=(a,b)=>priorNight(a)-priorNight(b)||historyNight(a)-historyNight(b)||rank.get(a)-rank.get(b);
  let starts=[];const mustRestFirst=roster.filter(id=>!feasibleStreak(id,workLimit(id),false)),cannotRestFirst=roster.filter(id=>!feasibleStreak(id,workLimit(id),true));
  const startAllowed=ids=>mustRestFirst.every(id=>ids.includes(id))&&ids.every(id=>!cannotRestFirst.includes(id))&&groupsAllow(ids);
  if(priorNightIds.size)warnings.push(`月初衔接：已知上月最后一天${priorNightIds.size}名夜班人员，1号只能继续夜班或休息，禁止直接转白班。${before?'':'上月记录不完整，仅核验已知班次。'}`);
  else warnings.push('上月最后一天没有完整排班，无法核验月初交接；本月从首月模式开始生成。');
  const pool=ordered.filter(id=>!mustRestFirst.includes(id)&&!cannotRestFirst.includes(id)).sort((a,b)=>Number(priorNightIds.has(b))-Number(priorNightIds.has(a))||priorWork(b)-priorWork(a)||rank.get(a)-rank.get(b));
  const firstPreference=[...(before?.white||ordered).slice().sort(nightPreference),...(before?.rest||[]).slice().sort(nightPreference)];
  // Prefer balanced attendance templates; six day-one rests are only a candidate, not a rule.
  const seenStarts=new Set(),addStart=ids=>{const key=ids.slice().sort().join(',');if(ids.length===6&&startAllowed(ids)&&!seenStarts.has(key)){seenStarts.add(key);starts.push({firstRest:ids,firstPreference});}};
  if(mustRestFirst.length<=6)for(let i=0;i<Math.max(1,pool.length);i++)addStart([...mustRestFirst,...rotate(pool,i).slice(0,6-mustRestFirst.length)]);
  if(restGroups.length&&starts.length<12&&groupsAllow(mustRestFirst)&&mustRestFirst.length<=6){function searchStart(at,ids){if(starts.length>=24)return;if(ids.length===6){addStart(ids);return;}for(let j=at;j<=pool.length-(6-ids.length);j++){const next=[...ids,pool[j]];if(groupsAllow(next))searchStart(j+1,next);if(starts.length>=24)return;}}searchStart(0,mustRestFirst);}
  let attendance=null,allocation=null,attempts=0,bestScore=Infinity,solutions=0;
  const single=restMode==='single';
  const checkNextRotation=single&&days<30&&!hasConstraints&&!months[nextMonth]
    &&!selectedEntries.some(entry=>entry.date>=nextMonth+'-01')
    &&!(db.smartExclusions||[]).some(rule=>rule.date.startsWith(nextMonth+'-')&&roster.includes(rule.personId));
  const handoverCandidates=[];
  const prioritizeRestGroups=single&&restGroups.length>0&&(before||exclusions.length>0);
  const solutionBudget=prioritizeRestGroups?120:10;
  function consider(profile,start){
    if(!profile||Array.from({length:days},(_,d)=>roster.filter(id=>profile.get(id).rest[d]).length).some(n=>n>RULES.maxDailyRest))return false;const opts={rank,priorNight,historyNight,excluded,preferStability:true};let candidate=assignNightsConstrained(roster,profile,days,start.firstPreference,opts);
    if(!candidate)candidate=assignNightsConstrained(roster,profile,days,start.firstPreference,{...opts,preferStability:false});
    if(!candidate)return false;
    const distribution=roster.map(id=>restConcentration(profile.get(id).rest));
    const restScore=distribution.reduce((n,q)=>n+q.score*100,0);
    const quality=c=>{
      const shifts=measureShiftChanges(roster,profile,c,days,edges);
      const follow=measureFollow(followGroups,profile,c,days);
      const balanceGuard=shifts.balancePenalty*1e12;
      if(prioritizeFollow){
        // One cross-shift trades against several shared-day mismatches.
        // Continue to discourage concentrating repeated changes on one person.
        return balanceGuard+shifts.crosses*5000000+Math.max(0,shifts.maxCrosses-2)*5000000
          +follow.mismatched*1000000+shifts.imbalance*1500+shifts.spread*500+shifts.score+restScore;
      }
      return balanceGuard+shifts.crosses*1e9+shifts.maxCrosses*1e7+shifts.imbalance*4000+shifts.spread*500+follow.mismatched*16000+shifts.score+restScore;
    };
    const improveOpts={followGroups,excluded,edges,prioritizeFollow};
    candidate=improveShiftLayout(roster,profile,candidate,days,improveOpts);
    if(hasConstraints){
      // Try keeping established shift blocks before considering night totals.
      // Search several start-of-month preferences so feasible night assignments
      // are not all tied to the first ordering chosen for the roster.
      const offset=prioritizeRestGroups?solutions%roster.length:0;
      const stableRank=prioritizeRestGroups
        ?new Map([...rank].map(([id,index])=>[id,(index*7+offset)%roster.length]))
        :rank;
      const stable=assignNightsConstrained(roster,profile,days,rotate(start.firstPreference,offset),{
        ...opts,rank:stableRank,preferNightBalance:false
      });
      if(stable){
        const adjusted=improveShiftLayout(roster,profile,stable,days,improveOpts);
        if(quality(adjusted)<quality(candidate))candidate=adjusted;
      }
    }
    if(followGroups.length){
      const guided=assignNightsConstrained(roster,profile,days,start.firstPreference,{...opts,followGroups});
      if(guided){
        const adjusted=improveShiftLayout(roster,profile,guided,days,improveOpts);
        if(quality(adjusted)<quality(candidate))candidate=adjusted;
        if(prioritizeFollow&&quality(guided)<quality(candidate))candidate=guided;
      }
    }
    const score=quality(candidate);
    solutions++;
    if(checkNextRotation)handoverCandidates.push({profile,candidate,score});
    if(score<bestScore){bestScore=score;attendance=profile;allocation=candidate;}
    const shifts=measureShiftChanges(roster,profile,candidate,days,edges);
    return (shifts.crosses===0&&shifts.spread<=1&&distribution.every(q=>q.max<=5))||solutions>=solutionBudget;
  }
  // With rest-group constraints, flexible profiles are much cheaper than
  // exhaustively permuting the rigid template across many start combinations.
  if(prioritizeRestGroups){const start={firstRest:null,firstPreference};for(let variant=0;variant<240;variant++){const profile=buildFlexibleAttendance(days,roster,{firstRest:null,priorWork,rank,profileAllowed,affected:new Set(roster),forceRest,excluded,variant,restMode,restGroups,adjacentLimits,workLimit});if(profile&&consider(profile,start))break;}}
  if(!allocation)outer:for(const start of starts){for(let variant=0;variant<(hasConstraints?8:months[nextMonth]?12:single?6:3);variant++){if(++attempts>(restGroups.length?24:hasConstraints?144:96))break outer;const profile=buildAttendance(days,roster,{firstRest:start.firstRest,priorWork,rank,profileAllowed,variant,restMode,restGroups});if(profile&&consider(profile,start))break outer;}}
  if(!allocation){const affected=new Set([...exclusions.map(r=>r.personId),...restGroups.flatMap(g=>g.personIds),...priorNightIds,...nextWhiteIds]);let flexibleAttempts=0;const options={priorWork,rank,profileAllowed,forceRest,excluded,restMode,restGroups,adjacentLimits,workLimit};fallback:for(const start of [{firstRest:null,firstPreference},...starts]){for(let variant=0;variant<(start.firstRest===null?20:4);variant++){if(++flexibleAttempts>96)break fallback;const profile=buildFlexibleAttendance(days,roster,{...options,firstRest:start.firstRest,affected:start.firstRest===null?new Set(roster):affected,variant});if(profile&&consider(profile,start))break fallback;}}}
  if(!attendance||!allocation){if(restGroups.length)fail(`未找到满足不可同时轮休规则（${restGroups.map(groupLabel).join('；')}）、每人22天出勤、每日7夜班、白班至少7人、所选连续出勤上限及连续休息最多4天的方案，请检查规则或相邻月份排班。`);const detail=exclusions.slice(0,4).map(r=>`${peopleById.get(r.personId).name} ${r.date} 排除${r.roles.map(role=>roleName[role]).join('、')}`).join('；');fail(exclusions.length?`未找到同时满足班次排除、每人22天出勤、每日7夜班、白班至少7人、每人白夜班均有安排、连休及跨月衔接的方案，请调整排除规则。涉及：${detail}${exclusions.length>4?'等':''}`:'无法同时满足每人22天出勤、每天7名夜班、白班至少7人、每人白夜班均有安排及既有跨月衔接，且满足所选连续上班上限、连续休息最多4天，请调整相邻月份排班或使用允许单休。');}
  if(checkNextRotation){
    // A short month can leave too many incompatible rest streaks at its edge.
    // Prefer a candidate whose actual ending still permits a continuous next month.
    const originalEntries=db.entries.filter(entry=>!roster.includes(entry.personId)||!entry.date.startsWith(month+'-'));
    for(const {profile,candidate} of handoverCandidates.sort((a,b)=>a.score-b.score)){
      const projected=[];
      for(let day=0;day<days;day++)for(const personId of roster){
        const role=profile.get(personId).rest[day]?'rest':candidate.nightAt[day].has(personId)?'night':'white';
        projected.push({date:`${month}-${String(day+1).padStart(2,'0')}`,personId,shiftId:roleShifts[role].id});
      }
      try{
        buildSmartPlan({...db,shifts:[...db.shifts,...newShifts],entries:[...originalEntries,...projected]},nextMonth,roster,{restMode:'continuous',maxWorkDays});
        attendance=profile;allocation=candidate;
        break;
      }catch(error){
        if(!/无法同时满足|未找到/.test(error.message))throw error;
      }
    }
  }
  const existing=selectedEntries.filter(e=>e.date.startsWith(month+'-')),outsiders=db.entries.filter(e=>e.date.startsWith(month+'-')&&!roster.includes(e.personId)),existingByKey=new Map(existing.map(e=>[e.date+'|'+e.personId,e]));if(outsiders.length)warnings.push(`目标月另有 ${outsiders.length} 条非本名单的手动排班，保留不覆盖；智能排班统计仅针对所选20人。`);
  const entries=[],stats=new Map(roster.map(id=>[id,{personId:id,white:0,night:0,rest:0,attendance:0}])),daily=[];
  for(let d=0;d<days;d++){const date=`${month}-${String(d+1).padStart(2,'0')}`,counts={date,white:0,night:0,rest:0};for(const personId of roster){const role=attendance.get(personId).rest[d]?'rest':allocation.nightAt[d].has(personId)?'night':'white',old=existingByKey.get(date+'|'+personId),st=stats.get(personId);if(excluded(personId,d,role))fail('内部校验失败：班次排除未满足');entries.push({date,personId,shiftId:roleShifts[role].id,role,note:old?.note||''});counts[role]++;st[role]++;if(role!=='rest')st.attendance++;}if(counts.night!==7||counts.white<RULES.minWhite||counts.rest>RULES.maxDailyRest||counts.white+counts.night+counts.rest!==20)fail('内部校验失败：每日白班、夜班或休息人数异常');daily.push(counts);}
  for(let d=0;d<days;d++)if(!groupsAllow(roster.filter(id=>attendance.get(id).rest[d])))fail('内部校验失败：不可同时轮休规则未满足');
  for(const id of roster){if(priorNightIds.has(id)&&!attendance.get(id).rest[0]&&!allocation.nightAt[0].has(id)||nextWhiteIds.has(id)&&allocation.nightAt[days-1].has(id))fail('内部校验失败：跨月夜班直接转白班');for(let d=1;d<days;d++)if(allocation.nightAt[d-1].has(id)&&!attendance.get(id).rest[d]&&!allocation.nightAt[d].has(id))fail('内部校验失败：月内夜班直接转白班');}
  const shiftQuality=measureShiftChanges(roster,attendance,allocation,days,edges);
  for(const st of stats.values()){const profile=attendance.get(st.personId),quality=streakQuality(st.personId,profile);if(quality.maxWork>workLimit(st.personId)||quality.maxRest>4||st.attendance!==22||st.rest!==restDays||(restMode==='continuous'&&profile.singleRestDays)||!st.white||!st.night)fail('内部校验失败：个人出勤天数、白夜班混排或轮休异常');Object.assign(st,{group:'mixed',shiftChanges:shiftQuality.byPerson.get(st.personId).changes,crossShifts:shiftQuality.byPerson.get(st.personId).crosses.length,restBlocks:profile.restBlocks,singleRestDays:profile.singleRestDays,minRestBlock:profile.minRestBlock,maxRestBlock:profile.maxRestBlock,maxWorkStreak:profile.maxWorkStreak,workLimit:workLimit(st.personId),boundaryWorkStreak:quality.maxWork,boundaryRestStreak:quality.maxRest});}
  const statsList=[...stats.values()],range=(field,list)=>({min:Math.min(...list.map(r=>r[field])),max:Math.max(...list.map(r=>r[field]))}),whiteRange=range('white',daily),restRange=range('rest',daily),summary={days,attendance:22,totalAttendance:440,restDays,totalRest:20*restDays,minRest:restDays,maxRest:restDays,night:7,requiredMinWhite:RULES.minWhite,maxAllowedDailyRest:RULES.maxDailyRest,minWhite:whiteRange.min,maxWhite:whiteRange.max,minDailyRest:restRange.min,maxDailyRest:restRange.max,singleRestDays:0,minRestBlock:Math.min(...statsList.map(s=>s.minRestBlock)),maxRestBlock:Math.max(...statsList.map(s=>s.maxRestBlock)),maxWorkStreak:Math.max(...statsList.map(s=>s.maxWorkStreak)),maxBoundaryWorkStreak:Math.max(...statsList.map(s=>s.boundaryWorkStreak)),maxBoundaryRestStreak:Math.max(...statsList.map(s=>s.boundaryRestStreak))};
  summary.optimization=optimization;
  summary.restMode=restMode;summary.singleRestDays=statsList.reduce((n,s)=>n+s.singleRestDays,0);summary.shiftChanges=shiftQuality.total;summary.maxPersonShiftChanges=shiftQuality.max;summary.maxWorkDays=maxWorkDays;summary.relaxedWorkCount=statsList.filter(s=>s.workLimit>7).length;summary.maxAllowedWorkDays=Math.max(...statsList.map(s=>s.workLimit));
  const belowBalanceTarget=[...stats.values()].filter(st=>balanceViolation(st.night)>0);
  if(belowBalanceTarget.length){
    const detail=belowBalanceTarget.map(st=>`${peopleById.get(st.personId).name}（白班${st.white}天、夜班${st.night}天）`);
    warnings.push(`当前搜索未找到所有人白夜班各至少${MIN_SHIFT_DAYS}天的方案。请核对：${detail.join('；')}。`);
  }
  summary.crossShifts=shiftQuality.crosses;
  summary.maxPersonCrossShifts=shiftQuality.maxCrosses;
  if(shiftQuality.crosses){
    const detail=roster.filter(id=>shiftQuality.byPerson.get(id).crosses.length).map(id=>{
      const dates=shiftQuality.byPerson.get(id).crosses.map(d=>d+1+'日').join('、');
      return peopleById.get(id).name+'（'+dates+'）';
    });
    warnings.push(`本月全表有 ${summary.crossShifts} 次叉班，单人最多 ${summary.maxPersonCrossShifts} 次。白转夜又转白、夜转白又转夜均计入，即使中间隔休。请核对：${detail.join('；')}。`);
  }
  const concentrated=roster.map(id=>({id,...restConcentration(attendance.get(id).rest)}));summary.maxRestIn10Days=Math.max(...concentrated.map(q=>q.max));if(summary.maxRestIn10Days>5)warnings.push(`以下人员存在10天内休息超过5天的情况：${concentrated.filter(q=>q.max>5).map(q=>`${peopleById.get(q.id).name}（最多${q.max}天）`).join('、')}。请检查指定休息及其他排班限制。`);

  if(exclusions.length&&(summary.maxRestBlock>3||summary.minDailyRest<4))warnings.push('为满足指定班次排除，部分日期的白班／休息人数或连续休息长度已灵活调整；22天出勤和每日7名夜班及白班至少7人仍严格满足。');
  const handover=priorNightIds.size?{restIds:[...priorNightIds].filter(id=>attendance.get(id).rest[0]),nightIds:[...priorNightIds].filter(id=>allocation.nightAt[0].has(id))}:null;
  const followReport=measureFollow(followGroups,attendance,allocation,days,month);
  summary.exclusionCount=exclusions.length;summary.noCrossMonthNightToWhite=true;summary.followGroupCount=followGroups.length;summary.followMatched=followReport.matched;summary.followShared=followReport.shared;summary.followMismatchCount=followReport.mismatched;summary.restGroupCount=restGroups.length;summary.mixedCount=statsList.filter(s=>s.white>0&&s.night>0).length;summary.minPersonWhite=Math.min(...statsList.map(s=>s.white));summary.maxPersonWhite=Math.max(...statsList.map(s=>s.white));summary.minPersonNight=Math.min(...statsList.map(s=>s.night));summary.maxPersonNight=Math.max(...statsList.map(s=>s.night));const whiteGroup=statsList.filter(s=>s.white>=s.night).map(s=>s.personId),nightGroup=statsList.filter(s=>s.night>s.white).map(s=>s.personId),signature=crypto.createHash('sha256').update(JSON.stringify({month,roster,roleShifts,entries,existing,outsiders,before,next,boundaryNight:[...priorNightIds].sort(),boundaryWhite:[...nextWhiteIds].sort(),daily,handover,summary,exclusions,restGroups,followGroups,followReport})).digest('hex');
  return {month,restMode,maxWorkDays,optimization,roster,entries,stats:statsList,daily,roleShifts,newShifts,whiteGroup,nightGroup,handover,previousDate:before?dayKey(prevDate):null,firstDay:entries.filter(e=>e.date===month+'-01'),summary,warnings,exclusions,restGroups,followGroups,followReport,existingCount:existing.length,outsiderCount:outsiders.length,signature};
}

module.exports={buildSmartPlan,RULES,countCrossShifts,rotationRoleMatches,rotationRoleForShift};
