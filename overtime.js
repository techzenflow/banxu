'use strict';

// Date and times use the calendar's wall clock. Adjacent intervals may touch.
function overlaps(records){
  const lastEnd=new Map();
  const sorted=records.slice().sort((a,b)=>a.date.localeCompare(b.date)||a.start.localeCompare(b.start));
  for(const item of sorted){
    const start=Date.parse(item.date+'T'+item.start+':00Z');
    const end=Date.parse(item.date+'T'+item.end+':00Z');
    if(lastEnd.get(item.personId)>start)return true;
    lastEnd.set(item.personId,end<start?end+86400000:end);
  }
  return false;
}
module.exports={overlaps};
