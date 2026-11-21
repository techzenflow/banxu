const crypto=require('node:crypto');
const dayKey=d=>d.toISOString().slice(0,10);
const day=s=>new Date(s+'T00:00:00Z');
const add=(s,n)=>{const d=day(s);d.setUTCDate(d.getUTCDate()+n);return dayKey(d);};
const saturday=s=>day(s).getUTCDay()===0?add(s,-1):s;
const fail=message=>{throw Error(message);};

function buildWeekendPlan(db,month,roster,{shiftIds={},startAnchor}={}){
 if(typeof month!=='string'||!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month))fail('请选择有效排班月份（2000–2099）');
 if(!Array.isArray(roster)||!roster.length||new Set(roster).size!==roster.length||roster.some(id=>!db.people.some(p=>p.id===id)))fail('请至少选择一名有效轮值人员，且不能重复');
 if(!shiftIds||typeof shiftIds!=='object'||Array.isArray(shiftIds))fail('请选择有效的班次');
 const roleShifts={},newShifts=[];
 for(const role of ['work','duty','rest']){
   const selected=shiftIds[role],shift=db.shifts.find(s=>s.id===selected);if(!selected||!shift)fail('请从当前日历的班次中选择工作日、周末值班及周末休息班次');
   if(role==='rest'?(shift.start||shift.end):(!/^([01]\d|2[0-3]):[0-5]\d$/.test(shift.start)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(shift.end)||shift.start===shift.end))fail(role==='rest'?'休息必须是无工作时间的班次':'正常班与周末值班必须选择有效的工作时间，可跨夜');
   roleShifts[role]=shift;
 }
 const [year,mon]=month.split('-').map(Number),days=new Date(Date.UTC(year,mon,0)).getUTCDate(),first=month+'-01',last=month+'-'+String(days).padStart(2,'0'),dates=Array.from({length:days},(_,i)=>add(first,i));
 const monthMetas=Object.entries(db.smartMonths||{}).filter(([m,meta])=>m!==month&&meta.mode==='weekend').sort((a,b)=>a[0].localeCompare(b[0]));
 const historical=new Map();for(const [m,meta] of monthMetas)for(const w of meta.weekends||[]){const datesInMonth=[w.saturday,add(w.saturday,1)].filter(d=>d.startsWith(m+'-'));for(const date of datesInMonth){const actual=db.entries.filter(e=>e.date===date&&e.shiftId===meta.roleShiftIds?.duty&&meta.roster.includes(e.personId));if(actual.length===1)historical.set(w.saturday,{personId:actual[0].personId,month:m});}}
 const anchors=[...new Set(dates.filter(d=>[0,6].includes(day(d).getUTCDay())).map(saturday))];
 const prior=[...historical.entries()].filter(([sat])=>sat<anchors[0]).sort((a,b)=>b[0].localeCompare(a[0]))[0],weeks=(a,b)=>Math.round((day(b)-day(a))/604800000);
 const firstSplit=anchors[0]<first&&historical.get(anchors[0]),hasEarlier=monthMetas.some(([m])=>m<month),mod=n=>((n%roster.length)+roster.length)%roster.length;
 let cursor=0,initialAnchor=null,reference=null;
 if(hasEarlier){if(startAnchor)fail('已有往期周末轮值记录，无需重新指定起始值班人员和日期');const latest=firstSplit?[anchors[0],firstSplit]:prior;if(!latest)fail('往期周末轮值记录不完整，请先修正已有排班');const i=roster.indexOf(latest[1].personId);if(i>=0)cursor=mod(i+weeks(latest[0],anchors[0]));reference={date:latest[0],personId:latest[1].personId};}
 else{const saved=db.smartMonths?.[month],legacy=saved?.mode==='weekend'&&saved.weekends?.[0],anchor=startAnchor||saved?.startAnchor||(legacy?{date:legacy.saturday<first?first:legacy.saturday,personId:legacy.personId}:null);if(!anchor||typeof anchor.date!=='string'||!dates.includes(anchor.date)||![0,6].includes(day(anchor.date).getUTCDay())||!roster.includes(anchor.personId))fail('首次生成请指定本月一个周六或周日及参与轮值的起始人员');initialAnchor={date:anchor.date,personId:anchor.personId};reference=initialAnchor;cursor=mod(roster.indexOf(anchor.personId)-weeks(anchors[0],saturday(anchor.date)));}
 const weekends=anchors.map((sat,i)=>{const adjacent=historical.get(sat),split=sat<first||add(sat,1)>last;let personId=roster[(cursor+i)%roster.length];if(split&&adjacent){if(!roster.includes(adjacent.personId))fail('跨月周末的值班人员不在本次名单中，请加入该人员或先调整相邻月份');if(sat<first){personId=adjacent.personId;cursor=roster.indexOf(personId);}else if(personId!==adjacent.personId)fail('本月最后一个周末与已发布的下月值班人员不一致，请调整轮值顺序或先调整下月排班');}else if(split&&monthMetas.some(([m])=>m===(sat<first?sat:add(sat,1)).slice(0,7)))fail('相邻月份的跨月周末值班记录不完整，请先修正该日排班');return {saturday:sat,sunday:add(sat,1),personId};});
 const selected=new Set(roster),existing=db.entries.filter(e=>selected.has(e.personId)&&e.date.startsWith(month+'-')),outsiders=db.entries.filter(e=>!selected.has(e.personId)&&e.date.startsWith(month+'-')),old=new Map(existing.map(e=>[e.date+'|'+e.personId,e])),byWeekend=new Map(weekends.map(w=>[w.saturday,w.personId])),stats=roster.map(personId=>({personId,work:0,duty:0,rest:0,attendance:0,weekends:weekends.filter(w=>w.personId===personId).length})),entries=[],daily=[];
 for(const date of dates){const weekend=[0,6].includes(day(date).getUTCDay()),duty=weekend?byWeekend.get(saturday(date)):null,counts={date,work:0,duty:0,rest:0};for(const st of stats){const personId=st.personId,role=weekend?(personId===duty?'duty':'rest'):'work';entries.push({date,personId,role,shiftId:roleShifts[role].id,note:old.get(date+'|'+personId)?.note||''});st[role]++;if(role!=='rest')st.attendance++;counts[role]++;}daily.push(counts);}
 const boundary=db.entries.filter(e=>selected.has(e.personId)&&(e.date===add(first,-1)||e.date===add(last,1))),byShift=new Map(db.shifts.map(s=>[s.id,s])),byPerson=new Map(roster.map(id=>[id,[]]));
 for(const e of [...boundary,...entries]){const shift=byShift.get(e.shiftId);if(!shift?.start||!shift.end)continue;const begin=Date.parse(e.date+'T'+shift.start+':00Z'),end=Date.parse(e.date+'T'+shift.end+':00Z');byPerson.get(e.personId).push({date:e.date,begin,end:end<=begin?end+86400000:end,name:shift.name});}
 for(const [id,slots] of byPerson){slots.sort((a,b)=>a.begin-b.begin);for(let i=1;i<slots.length;i++){const a=slots[i-1],b=slots[i];if(a.end>b.begin&&(a.date.startsWith(month+'-')||b.date.startsWith(month+'-')))fail(`${db.people.find(p=>p.id===id).name} 的 ${a.date} ${a.name} 与 ${b.date} ${b.name} 时间重叠，请调整班次或检查相邻月份排班`);}}
 const warnings=['按自然周计算：周一至周五正常上班，周六、周日为同一人值班；法定节假日和调休标识不改变此规则。'];if(initialAnchor&&saturday(initialAnchor.date)>anchors[0])warnings.push('起始日期之前的本月周末按名单反向推算，确保整月排班完整。');if(hasEarlier&&reference&&!roster.includes(reference.personId))warnings.push('上次值班人员不在新名单中，本次从新名单第一位开始。');if(outsiders.length)warnings.push(`本月另有 ${outsiders.length} 条未选人员的排班，保留不覆盖。`);if((db.smartExclusions||[]).some(r=>selected.has(r.personId)&&r.date.startsWith(month+'-')))warnings.push('本月有原轮休模式的班次排除规则；这些规则不适用于周末轮值模式。');if(weekends.some(w=>w.saturday<first||w.sunday>last))warnings.push('跨月周末仅保存本月日期；相邻月份生成时沿用已安排的值班人员。');
 const summary={mode:'weekend',days,people:roster.length,workdays:daily.filter(d=>d.work>0).length,weekendDays:daily.filter(d=>d.duty===1).length,weekendCount:weekends.length,totalAttendance:stats.reduce((n,s)=>n+s.attendance,0)};
 const signature=crypto.createHash('sha256').update(JSON.stringify({mode:'weekend',month,roster,roleShifts,entries,existing,outsiders,boundary:boundary.map(e=>({...e,shift:byShift.get(e.shiftId)})),weekends,prior,initialAnchor,reference,summary,warnings})).digest('hex');
 return {mode:'weekend',month,roster,roleShifts,newShifts,entries,stats,daily,weekends,startAnchor:initialAnchor,reference,summary,warnings,exclusions:[],existingCount:existing.length,outsiderCount:outsiders.length,signature};
}
module.exports={buildWeekendPlan};
