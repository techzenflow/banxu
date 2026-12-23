// A pre-upgrade schedule with an implicit shared team calendar.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const id=()=>crypto.randomUUID();
const dateKey = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
module.exports=function seedLegacySchedule(dir,password){
  const salt=crypto.randomBytes(16).toString('hex');
  const account={username:'admin',salt,password:crypto.scryptSync(password,salt,64).toString('hex')};
  const emptySchedule = {account,people:[],shifts:[],entries:[],notes:{},swaps:[]};

  const people = ['张晓雨','李明','王悦','陈晨','刘佳','赵宇'].map((name,i)=>({id:id(),name,department:i<3?'运营组':'服务组'}));
  const shifts = [{id:id(),name:'早班',start:'08:00',end:'16:00',color:'blue'},{id:id(),name:'中班',start:'12:00',end:'20:00',color:'green'},{id:id(),name:'晚班',start:'20:00',end:'08:00',color:'purple'},{id:id(),name:'休息',start:'',end:'',color:'gray'}];
  const today = new Date(), entries = [];
  for(let d=1;d<=new Date(today.getFullYear(),today.getMonth()+1,0).getDate();d++) {
    const date=dateKey(new Date(today.getFullYear(),today.getMonth(),d));
    if(d%7===0) continue;
    for(let j=0;j<2;j++) entries.push({id:id(),date,personId:people[(d+j*2)%people.length].id,shiftId:shifts[(d+j)%3].id,note:d===today.getDate()&&j===0?'交接班时核对设备与值班记录':''});
  }
  fs.writeFileSync(path.join(dir,'schedule.json'),JSON.stringify({...emptySchedule,people,shifts,entries}),{flag:'wx'});
};
