// Validated 10-person / 3-rest-per-day templates. Each digit is one
// anonymous member of a group. The templates stagger the rest starts so
// that every run of rest is 2–3 days, rather than isolated single days.
const PATTERNS={
  28:[
    '012 012 345 345 678 678 019 019 234 234 567 567 089 089 123 123 456 456 789 789 012 012 345 345 346 678 789 789',
    '012 012 345 345 678 678 019 019 234 234 567 567 089 089 134 134 256 256 789 789 034 034 156 156 256 278 789 789',
    '012 012 345 345 678 678 019 019 234 234 567 567 089 089 134 134 256 256 789 789 034 034 156 156 567 278 289 289'
  ],
  29:[
    '012 012 345 345 678 678 019 019 234 234 567 567 089 089 123 123 145 456 678 789 029 023 023 145 145 456 678 789 789',
    '012 012 345 345 678 678 019 019 234 234 567 567 089 089 134 134 235 256 678 789 049 014 014 235 235 256 678 789 789',
    '012 012 345 345 678 678 019 019 234 234 567 567 089 089 134 134 356 256 278 789 049 014 145 567 367 367 289 289 289'
  ],
  30:[
    '012 012 345 345 678 678 019 019 234 234 256 567 789 089 013 134 134 245 256 567 789 089 018 013 346 246 256 579 789 789',
    '012 012 345 345 678 678 019 019 234 234 356 567 789 089 014 124 124 235 356 567 789 089 048 014 126 236 356 579 789 789'
  ],
  31:[
    '012 012 345 345 678 678 019 019 234 234 567 567 089 089 123 123 456 456 478 078 079 129 123 356 356 456 478 078 089 129 129'
  ]
};

function restStats(days){
  const restRuns=[];let rest=0,work=0,maxWork=0;
  for(const off of days){if(off){if(work){maxWork=Math.max(maxWork,work);work=0;}rest++;}else{if(rest){restRuns.push(rest);rest=0;}work++;}}
  if(rest)restRuns.push(rest);if(work)maxWork=Math.max(maxWork,work);
  return {restBlocks:restRuns.length,singleRestDays:restRuns.filter(n=>n===1).length,minRestBlock:restRuns.length?Math.min(...restRuns):0,maxRestBlock:Math.max(0,...restRuns),maxWorkStreak:maxWork};
}

function compile(pattern,days){
  const rows=pattern.split(' ').map(row=>new Set([...row].map(Number)));
  if(rows.length!==days||rows.some(row=>row.size!==3||[...row].some(i=>i<0||i>9)))throw new Error('轮休模板人数校验失败');
  const profiles=Array.from({length:10},(_,i)=>{const off=rows.map(row=>row.has(i)),stats=restStats(off),total=off.filter(Boolean).length;return {index:i,firstRest:off.indexOf(true),lastRest:off.at(-1),total,...stats};});
  if(profiles.some(p=>p.singleRestDays||p.total<Math.floor(days*3/10)||p.total>Math.ceil(days*3/10)))throw new Error('轮休模板连续休息或月休校验失败');
  return {rows,profiles,maxWork:Math.max(...profiles.map(p=>p.maxWorkStreak)),maxRest:Math.max(...profiles.map(p=>p.maxRestBlock))};
}

// A less compact fallback is only considered if the following month is already
// published and its fixed boundary makes the short templates incompatible.
// Ten blocks of 2/3/4 days keep all rest runs consecutive and monthly quotas fair.
function blockFallback(days){
  const lengths=Array(10).fill(3);if(days===28){lengths[0]=2;lengths[1]=2;}else if(days===29)lengths[0]=2;else if(days===31)lengths[0]=4;
  const blocks=Array.from({length:10},(_,b)=>Array.from({length:3},(_,i)=>(b*3+i)%10).join(''));
  return Array.from({length:9},(_,i)=>i+1).map(last=>[0,...Array.from({length:9},(_,i)=>i+1).filter(i=>i!==last),last].flatMap(i=>Array(lengths[i]).fill(blocks[i])).join(' '));
}

function candidatePatterns(days,constrainedEnd){
  const normal=PATTERNS[days];if(!normal)throw new Error('不支持的月份天数');
  const patterns=[...normal,...normal.map(p=>p.split(' ').reverse().join(' '))];
  if(constrainedEnd)patterns.push(...blockFallback(days));
  return [...new Set(patterns)].map(p=>compile(p,days));
}

// Assign real people to abstract rest slots by exact, deterministic matching.
// Long pre-month work runs are assigned earlier rest when the boundary permits;
// extra monthly rest days favor people with fewer prior rest days.
function buildGroupRest(days,group,options={}){
  if(group.length!==10||new Set(group).size!==10)throw new Error('每个班组必须有10名不同人员');
  const {firstRest=[],endRequired=null,endEligible=null,priorWork=()=>0,priorRest=()=>0,rank=new Map()}=options;
  const people=group.slice().sort((a,b)=>(rank.get(a)??0)-(rank.get(b)??0)||String(a).localeCompare(String(b))),first=new Set(firstRest),required=endRequired&&new Set(endRequired),eligible=endEligible&&new Set(endEligible),restBefore=people.map(priorRest),workBefore=people.map(priorWork),minPrior=Math.min(...restBefore),min=Math.floor(days*3/10);
  let best=null;
  for(const pattern of candidatePatterns(days,!!(required||eligible))){
    const dp=Array(1<<10).fill(null);dp[0]={score:0,assignment:[]};
    for(let mask=0;mask<dp.length;mask++){
      const state=dp[mask];if(!state)continue;const index=state.assignment.length;if(index===10)continue;const profile=pattern.profiles[index];
      for(let p=0;p<10;p++){
        const id=people[p];if(mask&(1<<p))continue;
        if(first.size&&(profile.firstRest===0)!==first.has(id))continue;
        if(required&&profile.lastRest!==required.has(id))continue;
        if(eligible&&profile.lastRest&&!eligible.has(id))continue;
        const boundary=workBefore[p]+profile.firstRest,excess=Math.max(0,boundary-6),score=state.score+10000*excess*excess+100*boundary*boundary+(profile.total-min)*(restBefore[p]-minPrior);
        const nextMask=mask|(1<<p);if(!dp[nextMask]||score<dp[nextMask].score)dp[nextMask]={score,assignment:[...state.assignment,id]};
      }
    }
    const result=dp.at(-1);if(!result)continue;
    // Keep the shortest template work streak as the first priority, unless
    // no matching template can maintain an existing following-month handover.
    const quality=[pattern.maxWork,pattern.maxRest,result.score];
    if(!best||quality.some((v,i)=>v<best.quality[i]&&quality.slice(0,i).every((x,j)=>x===best.quality[j])))best={pattern,assignment:result.assignment,quality};
  }
  if(!best)return null;
  return best.pattern.rows.map(row=>new Set([...row].map(i=>best.assignment[i])));
}

module.exports={buildGroupRest,restStats};
