'use strict';

// Schedule dates are wall-clock dates. Use UTC only for arithmetic on dates,
// not to interpret the viewer's local shift times as UTC instants.
const clock=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
function addDays(day,n){
  const date=new Date(day+'T00:00:00Z');
  date.setUTCDate(date.getUTCDate()+n);
  return date.toISOString().slice(0,10);
}
function personIdFor(account,calendarId){
  const bindings=account.shiftBindings;
  return bindings&&Object.hasOwn(bindings,calendarId)&&typeof bindings[calendarId]==='string'?bindings[calendarId]:null;
}
function withoutBinding(account,calendarId){
  if(!personIdFor(account,calendarId))return account;
  const shiftBindings={...account.shiftBindings};
  delete shiftBindings[calendarId];
  return {...account,shiftBindings};
}
const restName=/^(?:休|休息(?:日|班)?|轮休|公休|调休|补休|休假|请假|年休假?|事假|病假|产假|陪产假|婚假|丧假)$/;
function summarize(scopes,day,now){
  const weekday=(new Date(day+'T00:00:00Z').getUTCDay()+6)%7;
  const monday=addDays(day,-weekday),sunday=addDays(monday,6),yesterday=addDays(day,-1);
  const week=Array.from({length:7},(_,i)=>({date:addDays(monday,i),shifts:[]}));
  const calendars=[],todayShifts=[],nextShifts=[];
  const nowAt=day+'T'+now;
  let nextStart='',refreshAt=addDays(day,1)+'T00:00';
  for(const {id,name,data,person} of scopes){
    calendars.push({id,name,personName:person.name});
    const shifts=new Map(data.shifts.map(shift=>[shift.id,shift]));
    for(const entry of [...data.entries,...(data.overtime??[])]){
      if(entry.personId!==person.id||entry.date<(monday<yesterday?monday:yesterday))continue;
      const isOvertime=entry.shiftId===undefined;
      const shift=isOvertime?{name:'加班',start:entry.start,end:entry.end}:shifts.get(entry.shiftId);if(!shift)continue;
      const timed=clock.test(shift.start)&&clock.test(shift.end);
      const overnight=timed&&shift.end<=shift.start;
      const roleIds=data.smartMonths?.[entry.date.slice(0,7)]?.roleShiftIds;
      const rest=!isOvertime&&(roleIds?.rest===shift.id||restName.test(shift.name.trim()));
      const startAt=entry.date+'T'+(timed?shift.start:'00:00');
      const endAt=(overnight?addDays(entry.date,1):entry.date)+'T'+shift.end;
      if(timed&&!rest){
        if(startAt>nowAt&&startAt<refreshAt)refreshAt=startAt;
        if(endAt>nowAt&&endAt<refreshAt)refreshAt=endAt;
      }
      const startsToday=entry.date===day;
      const spillsIntoToday=overnight&&entry.date===yesterday&&endAt>day+'T00:00';
      const isNext=!rest&&startAt>nowAt&&(!nextStart||startAt<=nextStart);
      const inWeek=entry.date>=monday&&entry.date<=sunday;
      if(!startsToday&&!spillsIntoToday&&!inWeek&&!isNext)continue;
      const item={date:entry.date,calendarId:id,calendarName:name,shift:shift.name,note:entry.note||'',
        start:timed?shift.start:'',end:timed?shift.end:'',overnight,rest,
        ongoing:timed&&!rest&&startAt<=nowAt&&nowAt<endAt};
      if(startsToday||spillsIntoToday)todayShifts.push(item);
      if(inWeek)week[Number((Date.parse(entry.date)-Date.parse(monday))/86400000)].shifts.push(item);
      if(isNext){
        if(startAt!==nextStart){nextShifts.length=0;nextStart=startAt;}
        nextShifts.push(item);
      }
    }
  }
  const order=(a,b)=>a.date.localeCompare(b.date)||a.start.localeCompare(b.start)||a.calendarName.localeCompare(b.calendarName,'zh-CN');
  todayShifts.sort(order);nextShifts.sort(order);for(const row of week)row.shifts.sort(order);
  return {day,refreshAt,calendars,today:todayShifts,next:nextShifts,week};
}
module.exports={addDays,clock,personIdFor,withoutBinding,summarize};
