const {restStats}=require('./rest-patterns');
const MAX_DAILY_REST=6;
// During construction, profiles may temporarily overfill a day. Penalize
// this heavily and repair globally before returning a valid schedule.
const overflowCost=n=>10000*Math.max(0,n-MAX_DAILY_REST)**2;
// Prefer at most four rests per ten days; five is tolerable, six or more
// is heavily penalized. Explicit rest requests still take precedence.
const restWindowCost=n=>12*Math.max(0,n-4)**2+250*Math.max(0,n-5)**2;
function restConcentration(rest){let max=0,score=0,count=0;for(let d=0;d<rest.length;d++){count+=Number(rest[d]);if(d>=10)count-=Number(rest[d-10]);if(d>=9){max=Math.max(max,count);score+=restWindowCost(count);}}return {max,score};}

// Fixed monthly 22-day attendance templates. R=rest, W=attend (shift chosen
// later). Every template has 20 rows, exactly 22 W per row, rest blocks >=2,
// and a balanced six-person rest starting pattern. These are preferred
// templates only; flexible profiles can independently choose each date.
const TEMPLATES={
  28:[
    'RRWWWWWWRRWWWWWWWWRRWWWWWWWW','RRWWWWWWWWRRWWWWWWWWRRWWWWWW','RRWWWWWWRRWWWWWWWWRRWWWWWWWW','RRWWWWWWWRRWWWWWWWRRWWWWWWWW','RRWWWWWWWWRRWWWWWWWWRRWWWWWW','RRWWWWWWWWRRWWWWWWWWRRWWWWWW',
    'WWRRWWWWWWWRRWWWWWWWWRRWWWWW','WWWWRRWWWWWWWWRRWWWWWWWWRRWW','WWWWWWRRWWWWWWWWRRWWWWWWWWRR','WWWWWWRRWWWWWWWWRRWWWWWWWWRR','WWRRWWWWWWWWRRWWWWWWWWRRWWWW','WWWWRRWWWWWWWWRRWWWRRWWWWWWW','WWWRRWWWWWWWWRRWWWWWWWWRRWWW','WWWWWWWRRWWWWWWWWRRWWWWWWWRR','WWWWWWWWRRWWWWRRWWWWWWWWRRWW','WWWWWRRWWWWWWWWRRWWWWWWWWRRW','WWWWRRWWWWWWWWRRWWWWWWWWRRWW','WWWWWWRRWWWWWWWWRRWWWWWWWWRR','WWRRWWWWWWWWRRWWWWWWWWRRWWWW','WWRRWWWWWWWWRRWWWWWWWWRRWWWW'],
  29:[
    'RRRWWWWWWRRWWWWWWWWRRWWWWWWWW','RRRWWWWWWRRWWWWWWWWRRWWWWWWWW','RRRWWWWWWWWRRWWWWWWWWRRWWWWWW','RRWWWWWWWRRWWWWWWWRRRWWWWWWWW','RRRWWWWWWWWRRWWWWWWRRWWWWWWWW','RRWWWWWWWWRRRWWWWWWWWRRWWWWWW',
    'WWWRRRWWWWWWWRRWWWWWWRRWWWWWW','WWWWWWRRWWWWWWWWRRRWWWWWWWWRR','WWWWWWWWRRRWWWWWWRRWWWWRRWWWW','WWWWRRRWWWWWWWWRRWWWWWWWWRRWW','WWRRWWWWWWWRRWWWWWWWWRRRWWWWW','WWWWWWWRRWWWWWWRRWWWWWWWWRRRW','WWWWWWRRWWWWWWWWRRWWWWWWWWRRR','WWWWWWWWRRWWWRRWWWWWWWRRRWWWW','WWWRRWWWWWWRRWWWWWWRRRWWWWWWW','WWWWWWWRRWWWWWWWRRRWWWWWWWWRR','WWWWWWWRRWWWWWWWWRRWWWWWWWRRR','WWWRRWWWWWWWWRRRWWWWWWWRRWWWW','WWWWWRRWWWWWWRRRWWWWWWWWRRWWW','WWWWRRWWWWWWWRRRWWWWWWWWRRWWW'],
  30:[
    'RRWWWWWWRRWWWWWWRRWWWWWWRRWWWW','RRWWWWWWRRWWWWWRRWWWWWRRWWWWWW','RRWWWWRRWWWWWWRRWWWWWWRRWWWWWW','RRWWWWWWRRWWWWWWRRWWWWWWRRWWWW','RRWWWWWRRWWWWWRRWWWWWWRRWWWWWW','RRWWWWWRRWWWWWRRWWWWWWRRWWWWWW',
    'WWRRWWWWRRWWWWWWRRWWWWWWRRWWWW','WWWRRWWWWWRRWWWWWWRRWWWWWRRWWW','WWWWWWRRWWWWWWRRWWWWWWRRWWRRWW','WWRRWWWWWWRRWWWWWWRRWWWWWWRRWW','WWRRWWWWWWRRWWWWRRWWWWWWRRWWWW','WWWWWRRWWWWWRRWWWWWWRRWWWWWWRR','WWWWRRWWWWWWRRWWWWWWRRWWWWWWRR','WWRRWWWWWWRRWWWWWWRRWWWWWWRRWW','WWWWRRWWWWWWRRWWWWWWRRWWWWWWRR','WWWWRRWWWWWWRRWWWWWWRRWWWWWWRR','WWWWWWRRWWWWWRRWWWWWRRWWWWWWRR','WWWWRRWWWWRRWWWWWWRRWWWWWWRRWW','WWRRWWWWWRRWWWWWWRRWWWWWRRWWWW','WWWWWWRRWWWWRRWWWWRRWWWWWWRRWW'],
  31:[
    'RRWWWWWWRRWWWWWWRRRWWWWWWRRWWWW','RRRWWWWWWRRWWWWWRRWWWWWRRWWWWWW','RRRWWWWWWRRWWWWWWRRWWWWWWRRWWWW','RRWWWWWWRRRWWWWWWRRWWWWWWRRWWWW','RRWWWWWWRRRWWWWWWRRWWWWWWRRWWWW','RRRWWWWRRWWWWWWRRWWWWWWRRWWWWWW',
    'WWRRWWWWWWRRWWWWWWRRRWWWWWWRRWW','WWWWRRWWWWWWRRRWWWWWWRRWWWWWWRR','WWWWWRRWWWWWWRRWWWWWWRRWWWWWRRR','WWWWWRRWWWWWRRWWWWWRRRWWWRRWWWW','WWWWWWRRRWWWWWWRRWWWWWWRRWWWWRR','WWWWWRRRWWWWWWRRWWWWWRRWWWWWWRR','WWRRRWWWWWWRRWWWWWWRRWWWWWWRRWW','WWRRWWWRRWWWWWRRWWWWWWRRRWWWWWW','WWWWWRRRWWWWWRRWWWWRRWWWWWWRRWW','WWWRRWWWWRRRWWWRRWWWWWWRRWWWWWW','WWWWRRWWWWWRRWWWWWRRWWWRRRWWWWW','WWWWWWRRWWWWWRRWWWWWWRRWWWWWRRR','WWWRRWWWWWWRRRWWWWWWRRWWWWRRWWW','WWWRRWWWWWWRRWWWWWWRRWWWWWWRRRW']
};

function singleTemplate(days){const restDays=days-22,remaining=Array(20).fill(restDays),last=Array(20).fill(-3),rows=Array.from({length:20},()=>Array(days).fill('W')),total=20*restDays-12;for(let i=0;i<6;i++){rows[i][0]=rows[i][1]='R';remaining[i]-=2;last[i]=1;}
  for(let d=2;d<days;d++){const left=days-d,slots=Math.floor((d-1)*total/(days-2))-Math.floor((d-2)*total/(days-2)),ids=Array.from({length:20},(_,i)=>i).filter(i=>remaining[i]>0).sort((a,b)=>Number(remaining[b]===left)-Number(remaining[a]===left)||(2*(d-last[b])+4*remaining[b])-(2*(d-last[a])+4*remaining[a])||a-b);for(const i of ids.slice(0,slots)){rows[i][d]='R';remaining[i]--;last[i]=d;}}
  return rows.map(row=>row.join(''));
}
function compileAttendance(days,restMode='continuous',variant=0){const template=restMode==='single'&&TEMPLATES[days]&&variant%3!==1?singleTemplate(days):TEMPLATES[days];if(!template||template.length!==20)throw Error('不支持的月份天数');const profiles=template.map((row,index)=>{if(row.length!==days||/[^RW]/.test(row))throw Error('出勤模板日期校验失败');const rest=row.split('').map(c=>c==='R'),quality=restStats(rest);if(rest.filter(v=>!v).length!==22||(restMode==='continuous'&&quality.singleRestDays)||quality.maxRestBlock>3)throw Error('出勤模板月出勤或休息模式不满足规则');const firstRest=rest.indexOf(true),lastRest=rest.lastIndexOf(true);return {index,rest,firstRest,lastRest,firstLength:rest[0]?row.match(/^R+/)[0].length:0,...quality};});const daily=Array.from({length:days},(_,i)=>profiles.filter(p=>p.rest[i]).length);if(daily[0]!==6||daily[1]!==6||daily.some(n=>n>6||n<4))throw Error('出勤模板每日人数校验失败');return profiles;}

function matchProfiles(profiles,people,{priorWork,rank,endEligible,profileAllowed,variant}){
  if(profiles.length!==people.length)return null;
  people=people.slice().sort((a,b)=>(rank.get(a)??0)-(rank.get(b)??0));const n=people.length,states=Array(1<<n).fill(null);states[0]={score:0,ids:[]};
  const permitted=profiles.map(profile=>people.map(id=>(!endEligible||!profile.rest.at(-1)||endEligible.has(id))&&profileAllowed(id,profile)));
  for(let mask=0;mask<states.length;mask++){const current=states[mask];if(!current||current.ids.length===n)continue;const index=current.ids.length,profile=profiles[index];for(let i=0;i<n;i++){if(mask&(1<<i)||!permitted[index][i])continue;const id=people[i],prior=priorWork(id),streak=prior+profile.firstRest,excess=Math.max(0,streak-6),tie=variant?((profile.index+1)*(i+1)*(variant+7)%97):0,score=current.score+10000*excess*excess+100*streak*streak-prior*profile.firstLength+tie;const nextMask=mask|(1<<i);if(!states[nextMask]||score<states[nextMask].score)states[nextMask]={score,ids:[...current.ids,id]};}}
  const result=states.at(-1);return result?profiles.map((profile,i)=>[result.ids[i],profile]):null;
}

const restMask=p=>p.rest.reduce((mask,off,d)=>off?mask|(1<<d):mask,0);
function restGroupPeers(groups){const peers=new Map();for(const g of groups)for(const id of g.personIds){if(!peers.has(id))peers.set(id,new Set());for(const other of g.personIds)if(other!==id)peers.get(id).add(other);}return peers;}
function matchGroupedProfiles(profiles,roster,first,options,groups){
 const {priorWork,rank,endEligible,profileAllowed,variant}=options,peers=restGroupPeers(groups),assigned=new Map(),used=new Set(),masks=new Map(profiles.map(p=>[p,restMask(p)])),participants=roster.filter(id=>peers.has(id)),choices=new Map();let visits=0;
 for(const id of participants){const score=p=>{const streak=priorWork(id)+p.firstRest,excess=Math.max(0,streak-6);return 10000*excess*excess+100*streak*streak-priorWork(id)*p.firstLength+(variant?((p.index+1)*((rank.get(id)||0)+1)*(variant+7)%97):0);};choices.set(id,profiles.filter(p=>p.rest[0]===first.has(id)&&(!endEligible||!p.rest.at(-1)||endEligible.has(id))&&profileAllowed(id,p)).sort((a,b)=>score(a)-score(b)||a.index-b.index));}
 function allowed(id,p){return !used.has(p)&&![...peers.get(id)].some(other=>assigned.has(other)&&(masks.get(p)&masks.get(assigned.get(other))));}
 function visit(){if(++visits>40000)return null;if(assigned.size===participants.length){const remaining=roster.filter(id=>!assigned.has(id)),free=profiles.filter(p=>!used.has(p)),off=matchProfiles(free.filter(p=>p.rest[0]),remaining.filter(id=>first.has(id)),options),work=matchProfiles(free.filter(p=>!p.rest[0]),remaining.filter(id=>!first.has(id)),options);return off&&work?new Map([...assigned,...off,...work]):null;}
   let chosen=null,available=null;for(const id of participants){if(assigned.has(id))continue;const candidates=choices.get(id).filter(p=>allowed(id,p));if(!candidates.length)return null;if(!available||candidates.length<available.length||(candidates.length===available.length&&peers.get(id).size>peers.get(chosen).size)){chosen=id;available=candidates;}}
   const seenMasks=new Set();for(const p of available){const mask=masks.get(p);if(seenMasks.has(mask))continue;seenMasks.add(mask);assigned.set(chosen,p);used.add(p);const result=visit();if(result)return result;assigned.delete(chosen);used.delete(p);if(visits>40000)break;}return null;
 }return visit();
}
function buildAttendance(days,roster,{firstRest,priorWork=()=>0,rank=new Map(),endEligible=null,profileAllowed=()=>true,variant=0,restMode='continuous',restGroups=[]}={}){const profiles=compileAttendance(days,restMode,variant),first=new Set(firstRest),options={priorWork,rank,endEligible,profileAllowed,variant};if(restGroups.length)return matchGroupedProfiles(profiles,roster,first,options,restGroups);const off=matchProfiles(profiles.filter(p=>p.rest[0]),roster.filter(id=>first.has(id)),options),work=matchProfiles(profiles.filter(p=>!p.rest[0]),roster.filter(id=>!first.has(id)),options);return off&&work?new Map([...off,...work]):null;}

// If the usual balanced templates cannot accommodate personal exclusions,
// expand individual rest patterns rather than silently dropping a constraint.
// Daily white staffing may vary more; fixed 22 attendance and contiguous
// rest are still checked, and the night solver separately checks capacity.
const flexibleCache=new Map();
const eligibleProfileCache=new WeakMap();
function flexibleProfiles(days){if(flexibleCache.has(days))return flexibleCache.get(days);const result=[],restDays=days-22;
  function compose(remaining,blocks){if(remaining===0){gaps(blocks,0,22,[]);return;}for(let n=2;n<=Math.min(4,remaining);n++)compose(remaining-n,[...blocks,n]);}
  function gaps(blocks,index,remaining,parts){if(index===blocks.length+1){if(remaining!==0)return;let d=0,mask=0;for(let j=0;j<blocks.length;j++){d+=parts[j];for(let k=0;k<blocks[j];k++)mask|=1<<d++;}const rest=Array.from({length:days},(_,i)=>!!(mask&(1<<i))),quality=restStats(rest);result.push({index:result.length,mask,rest,firstRest:rest.indexOf(true),lastRest:rest.lastIndexOf(true),firstLength:rest[0]?blocks[0]:0,...quality});return;}const min=index===0||index===blocks.length?0:1;for(let n=min;n<=remaining;n++)gaps(blocks,index+1,remaining-n,[...parts,n]);}
  compose(restDays,[]);flexibleCache.set(days,result);return result;}
// In single-rest mode there are millions of possible combinations. A small
// per-person dynamic program selects an exact quota of rest dates without
// enumerating every binary schedule.
function bestSingleProfile(days,id,{first,priorWork,adjacent={priorWork,priorRest:0,nextWork:0,nextRest:0},endEligible,profileAllowed,excluded,forceRest,counts,target,old,variant,workLimit=7,endPenalty=()=>0}){const memo=new Map(),normalWork=6;
  function solve(d,left,run,nightContinues,mixed){if(left<0||left>d+1)return null;if(d<0)return left===0&&mixed===3?{score:0,mask:0}:null;const key=[d,left,run,+nightContinues,mixed].join(':');if(memo.has(key))return memo.get(key);let best=null;
    const mustRest=forceRest(id,d)||(d===0&&first===true);const cannotRest=excluded(id,d,'rest')||(d===0&&first===false)||(d===days-1&&endEligible&&!endEligible.has(id));
    for(const off of [false,true]){if((off&&cannotRest)||(!off&&mustRest)||(off&&counts[d]>=13))continue;let nextMixed=mixed,continues=true,nextRun=off?Math.min(0,run)-1:Math.max(0,run)+1;if(nextRun>workLimit||nextRun<-4||(d===0&&(off?-nextRun+adjacent.priorRest>4:nextRun+adjacent.priorWork>workLimit)))continue;if(!off){continues=nightContinues&&!excluded(id,d,'night');if(excluded(id,d,'white')&&!continues)continue;if(!excluded(id,d,'white'))nextMixed|=1;if(continues)nextMixed|=2;}
      const tail=solve(d-1,left-(off?1:0),nextRun,continues,nextMixed);if(!tail)continue;const daily=counts[d]+Number(off),workCost=off?(d===days-1||run>0?10:0):4*Math.max(0,nextRun-normalWork)**2+(d===0?3*Math.max(0,nextRun+priorWork-6)**2:0),tie=variant&&off?((d+1)*(variant+13)%17)/10:0,finalPenalty=off&&run>0&&d+run===days-1?endPenalty(run):0;let window=0;if(d>=9){for(let j=d-9;j<d;j++)window+=Number(!!(tail.mask&(1<<j)));}const score=tail.score+overflowCost(daily)+8*(daily-target[d])**2+(old.rest[d]!==off?1:0)+workCost+tie+finalPenalty+(d>=9?restWindowCost(window+Number(off)):0);if(!best||score<best.score)best={score,mask:tail.mask|(off?1<<d:0)};
    }memo.set(key,best);return best;}
  const winner=solve(days-1,days-22,adjacent.nextRest?-adjacent.nextRest:adjacent.nextWork,true,0);if(!winner)return null;const rest=Array.from({length:days},(_,d)=>!!(winner.mask&(1<<d))),row=rest.map(off=>off?'R':'W').join(''),p={index:0,rest,firstRest:rest.indexOf(true),lastRest:rest.lastIndexOf(true),firstLength:rest[0]?row.match(/^R+/)[0].length:0,...restStats(rest)};return profileAllowed(id,p)?p:null;
}
function buildFlexibleAttendance(days,roster,{firstRest,priorWork=()=>0,rank=new Map(),endEligible=null,profileAllowed,affected,forceRest=()=>false,excluded=()=>false,variant=0,restMode='continuous',restGroups=[],workLimit=()=>7,adjacentLimits=id=>({priorWork:priorWork(id),priorRest:0,nextWork:0,nextRest:0})}){
  const seed=firstRest||roster.slice().sort((a,b)=>((rank.get(a)||0)+variant)%20-((rank.get(b)||0)+variant)%20).slice(0,6);const base=buildAttendance(days,roster,{firstRest:seed,priorWork,rank,endEligible,variant,restMode})||buildAttendance(days,roster,{firstRest:seed,priorWork,rank,variant,restMode});if(!base)return null;affected=new Set([...affected,...roster.filter(id=>!profileAllowed(id,base.get(id))||(endEligible&&base.get(id).rest.at(-1)&&!endEligible.has(id)))]);const first=firstRest?new Set(firstRest):null,counts=Array.from({length:days},(_,d)=>roster.filter(id=>base.get(id).rest[d]).length),target=counts.map((n,d)=>Math.max(n,roster.filter(id=>forceRest(id,d)).length)),normalWork=6,all=restMode==='single'?[]:flexibleProfiles(days),difficulty=id=>Array.from({length:days},(_,d)=>(forceRest(id,d)?12:0)+(excluded(id,d,'rest')?3:0)+Number(excluded(id,d,'white'))+Number(excluded(id,d,'night'))).reduce((n,v)=>n+v,0),ids=roster.filter(id=>affected.has(id)).sort((a,b)=>difficulty(b)-difficulty(a)||(rank.get(a)??0)-(rank.get(b)??0));
  const peers=restGroupPeers(restGroups),fixed=new Set(roster.filter(id=>!affected.has(id))),order=ids.slice(variant%Math.max(1,ids.length)).concat(ids.slice(0,variant%Math.max(1,ids.length)));
  const groupBlocked=(id,d)=>[...(peers.get(id)||[])].some(other=>fixed.has(other)&&base.get(other).rest[d]),validProfiles=new Map();
  if(!eligibleProfileCache.has(profileAllowed))eligibleProfileCache.set(profileAllowed,new Map());const eligibleForPlan=eligibleProfileCache.get(profileAllowed);
  function eligible(id){if(!eligibleForPlan.has(id))eligibleForPlan.set(id,all.filter(p=>p.maxWorkStreak<=workLimit(id)&&profileAllowed(id,p)));return eligibleForPlan.get(id).filter(p=>(!first||p.rest[0]===first.has(id))&&(!endEligible||!p.rest.at(-1)||endEligible.has(id)));}
  function adjust(id,allowGroupConflict=false){
    const old=base.get(id);for(let d=0;d<days;d++)if(old.rest[d])counts[d]--;
    const allowed=(id,p)=>profileAllowed(id,p)&&!p.rest.some((off,d)=>off&&groupBlocked(id,d)),blocked=(id,d,role)=>excluded(id,d,role)||(role==='rest'&&groupBlocked(id,d));
    const adjacent=adjacentLimits(id),endPenalty=run=>{if(adjacent.nextWork||adjacent.nextRest)return 0;let penalty=run>=7?8:0;for(const peer of peers.get(id)||[]){if(!fixed.has(peer))continue;const other=days-1-base.get(peer).lastRest;if(run>0&&other>0&&Math.max(8-run,8-other)<3)penalty+=1200;}return penalty;};
    let best=restMode==='single'?bestSingleProfile(days,id,{first:first?.has(id),priorWork:priorWork(id),adjacent,workLimit:workLimit(id),endEligible,profileAllowed:allowed,excluded:blocked,forceRest,counts,target,old,variant,endPenalty}):null,bestScore=Infinity;
    if(restMode!=='single'){
      if(!validProfiles.has(id))validProfiles.set(id,eligible(id));
      const blockedMask=Array.from({length:days},(_,d)=>groupBlocked(id,d)?(1<<d):0).reduce((m,x)=>m|x,0),fullMask=counts.reduce((m,n,d)=>n>=13?m|(1<<d):m,0),delta=counts.map((n,d)=>overflowCost(n+1)-overflowCost(n)+8*((n+1-target[d])**2-(n-target[d])**2)+(old.rest[d]?-1:1));
      for(const p of validProfiles.get(id)){if(p.mask&fullMask||(!allowGroupConflict&&(p.mask&blockedMask)))continue;const boundary=priorWork(id)+p.firstRest;let score=restConcentration(p.rest).score+endPenalty(days-1-p.lastRest)+18*Math.max(0,p.maxWorkStreak-normalWork)**2+10*Math.max(0,p.maxRestBlock-3)**2+3*Math.max(0,boundary-6)**2;for(let mask=p.mask;mask;mask&=mask-1){const d=31-Math.clz32(mask&-mask);score+=delta[d]+(allowGroupConflict&&(blockedMask&(1<<d))?5000:0);}if(variant)score+=((Math.imul(p.mask||0,variant+31)>>>0)%101)/7;if(score<bestScore){best=p;bestScore=score;}}
    }
    if(!best){for(let d=0;d<days;d++)if(old.rest[d])counts[d]++;return false;}base.set(id,best);for(let d=0;d<days;d++)if(best.rest[d])counts[d]++;return true;
  }
  for(const id of order){if(!adjust(id)&&(restMode==='single'||!adjust(id,true)))return null;fixed.add(id);}
  // Rebalance the unrequested rest days too, when otherwise too many people
  // would rest together on dates with a large number of required absences.
  if(counts.some((n,d)=>n>target[d]+1))for(const id of roster.filter(id=>!affected.has(id)).sort((a,b)=>(rank.get(a)??0)-(rank.get(b)??0)))if(base.get(id).rest.some((off,d)=>off&&counts[d]>target[d]))adjust(id);
  // Rest quotas are fixed, so rebalance overloaded dates using otherwise
  // movable rest blocks; every replacement preserves personal constraints.
  // A temporary overload is never returned as a generated attendance profile.
  const overload=()=>counts.reduce((sum,n)=>sum+Math.max(0,n-MAX_DAILY_REST),0);
  for(let pass=0;pass<8&&overload();pass++){const start=overload(),movable=roster.filter(id=>base.get(id).rest.some((off,d)=>off&&counts[d]>MAX_DAILY_REST&&!forceRest(id,d))).sort((a,b)=>difficulty(a)-difficulty(b)||(rank.get(a)??0)-(rank.get(b)??0));if(!movable.length)break;const rotated=movable.slice((pass+variant)%movable.length).concat(movable.slice(0,(pass+variant)%movable.length));for(const id of rotated){const old=base.get(id),before=overload();if(!before)break;if(adjust(id)&&overload()>before){const newer=base.get(id);for(let d=0;d<days;d++)counts[d]+=Number(old.rest[d])-Number(newer.rest[d]);base.set(id,old);}}if(overload()===start){for(const id of roster.filter(id=>!movable.includes(id))){const old=base.get(id),before=overload();if(!before)break;if(adjust(id)&&overload()>before){const newer=base.get(id);for(let d=0;d<days;d++)counts[d]+=Number(old.rest[d])-Number(newer.rest[d]);base.set(id,old);}}}}
  // In a 31-day month nearly every rest slot is occupied. A single-person
  // greedy adjustment can get stuck even though swapping several people in
  // sequence would fit. Explore those sequences through bounded, seeded
  // search. Each candidate still satisfies its own mandatory rules.
  const groupOverload=()=>restGroups.some(g=>Array.from({length:days},(_,d)=>g.personIds.filter(id=>base.get(id).rest[d]).length).some(n=>n>1));
  if(restMode!=='single'&&(overload()||groupOverload())){
    for(const id of roster)if(!validProfiles.has(id))validProfiles.set(id,eligible(id));
    if(roster.some(id=>!validProfiles.get(id).length))return null;
    let randomState=(0x9e3779b9+Math.imul(variant+1,0x85ebca6b))>>>0;const random=()=>{randomState^=randomState<<13;randomState^=randomState>>>17;randomState^=randomState<<5;return (randomState>>>0)/4294967296;},pick=a=>a[Math.floor(random()*a.length)],pop=n=>{let c=0;for(;n;n&=n-1)c++;return c;},maskOf=p=>p.mask??restMask(p),dayPenalty=n=>Math.max(0,n-MAX_DAILY_REST)**2;
    const peerMasks=id=>[...(peers.get(id)||[])].map(other=>maskOf(base.get(other))),groupCost=(mask,others)=>others.reduce((n,m)=>n+pop(mask&m),0),totalGroup=()=>roster.reduce((n,id)=>n+groupCost(maskOf(base.get(id)),peerMasks(id)),0)/2;
    const update=(mask,step)=>{for(let m=mask;m;m&=m-1)counts[31-Math.clz32(m&-m)]+=step;};
    let energy=counts.reduce((n,v)=>n+8*dayPenalty(v),0)+12*totalGroup();
    for(let step=0;step<16000&&energy;step++){
      const overheated=counts.reduce((mask,n,d)=>n>MAX_DAILY_REST?mask|(1<<d):mask,0),problematic=roster.filter(id=>(maskOf(base.get(id))&overheated)||groupCost(maskOf(base.get(id)),peerMasks(id))),id=pick(problematic.length&&random()<.8?problematic:roster),old=base.get(id),oldMask=maskOf(old),others=peerMasks(id),candidates=validProfiles.get(id);update(oldMask,-1);
      const cost=mask=>{let n=12*groupCost(mask,others);for(let m=mask;m;m&=m-1){const d=31-Math.clz32(m&-m);n+=8*(dayPenalty(counts[d]+1)-dayPenalty(counts[d]));}return n;},oldCost=cost(oldMask);let candidate=pick(candidates),chosenCost=cost(maskOf(candidate));
      for(let sample=0;sample<5;sample++){const p=pick(candidates),c=cost(maskOf(p));if(c<chosenCost){candidate=p;chosenCost=c;}}
      const delta=chosenCost-oldCost,temperature=Math.max(.15,10*(1-step/16000));if(delta<=0||random()<Math.exp(-delta/temperature)){base.set(id,candidate);update(maskOf(candidate),1);energy+=delta;}else update(oldMask,1);
    }
  }
  if(overload())return null;
  if(groupOverload())return null;
  return base;
}

module.exports={buildAttendance,buildFlexibleAttendance,compileAttendance,restConcentration};
