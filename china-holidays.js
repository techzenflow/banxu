const fs=require('node:fs');
const path=require('node:path');

// State Council annual holiday notices, independently verified against the
// official publications. The statutory day is distinguished from the full
// holiday period under the rules effective January 1, 2025.
const SEEDS={
  2025:{released:'2024-11-12',source:'https://www.gov.cn/gongbao/2024/issue_11726/material/gwygb202433.pdf',groups:[
    ['元旦','01-01','01-01',[],['01-01']],['春节','01-28','02-04',['01-26','02-08'],['01-28','01-29','01-30','01-31']],['清明节','04-04','04-06',[],['04-04']],['劳动节','05-01','05-05',['04-27'],['05-01','05-02']],['端午节','05-31','06-02',[],['05-31']],['国庆节／中秋节','10-01','10-08',['09-28','10-11'],['10-01','10-02','10-03','10-06']]]},
  2026:{released:'2025-11-04',source:'https://www.beijing.gov.cn/zhengce/zhengcefagui/202511/t20251104_4258873.html',groups:[
    ['元旦','01-01','01-03',['01-04'],['01-01']],['春节','02-15','02-23',['02-14','02-28'],['02-16','02-17','02-18','02-19']],['清明节','04-04','04-06',[],['04-05']],['劳动节','05-01','05-05',['05-09'],['05-01','05-02']],['端午节','06-19','06-21',[],['06-19']],['中秋节','09-25','09-27',[],['09-25']],['国庆节','10-01','10-07',['09-20','10-10'],['10-01','10-02','10-03']]]},
  2027:{released:'2026-11-05',source:'https://big5.www.gov.cn/gate/big5/www.gov.cn/zhengce/content/202611/content_7085101.htm',groups:[
    ['元旦','01-01','01-03',[],['01-01']],['春节','02-05','02-13',['01-31','02-14'],['02-05','02-06','02-07','02-08']],['清明节','04-03','04-05',[],['04-05']],['劳动节','05-01','05-05',['05-08'],['05-01','05-02']],['端午节','06-09','06-09',[],['06-09']],['中秋节','09-15','09-15',[],['09-15']],['国庆节','10-01','10-07',['09-26','10-09'],['10-01','10-02','10-03']]]}
};
const dayKey=d=>d.toISOString().slice(0,10),addDays=(date,days)=>dayKey(new Date(Date.parse(date+'T00:00:00Z')+days*86400000));
const validYear=y=>Number.isInteger(y)&&y>=2025&&y<=2099;
const validDay=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&!Number.isNaN(Date.parse(s))&&dayKey(new Date(s+'T00:00:00Z'))===s;
const officialUrl=value=>{try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&(u.hostname==='gov.cn'||u.hostname.endsWith('.gov.cn'));}catch{return false;}};
const hkoUrl=year=>`https://www.weather.gov.hk/en/gts/time/calendar/text/files/T${year}e.txt`;
function seededYear(year){const seed=SEEDS[year];if(!seed)return null;const days={};for(const [name,from,to,makeup,legal] of seed.groups){for(let date=year+'-'+from;date<=year+'-'+to;date=addDays(date,1)){const isLegal=legal.includes(date.slice(5));let title=name;if(isLegal&&name.includes('／'))title=date.endsWith('10-06')?'中秋节':'国庆节';days[date]={name:title,type:isLegal?'legal':'holiday'};}for(const d of makeup)days[year+'-'+d]={name,type:'work'};}return {year,source:seed.source,released:seed.released,origin:'official',days};}

// Read the Observatory's published Gregorian/lunar table rather than using
// browser ICU or approximate lunar/solar-term calculations (which can differ).
function statutoryDatesFromTable(year,text){const monthStarts=new Map();let qingming=null;const dates=new Set();
  for(const line of text.split(/\r?\n/)){
    const match=line.trim().match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})\s+(.+?)\s+(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)(?:\s+(.*))?$/);
    if(!match||Number(match[1])!==year)continue;const date=`${year}-${match[2].padStart(2,'0')}-${match[3].padStart(2,'0')}`;if(!validDay(date))continue;dates.add(date);
    const lunar=match[4].match(/^(\d{1,2})(?:st|nd|rd|th) Lunar Month$/);if(lunar&&!monthStarts.has(Number(lunar[1])))monthStarts.set(Number(lunar[1]),date);
    if(match[6]?.trim()==='Bright & Clear')qingming=date;
  }
  if(dates.size!==(new Date(Date.UTC(year+1,0,1))-new Date(Date.UTC(year,0,1)))/86400000||![1,5,8].every(n=>monthStarts.has(n))||!qingming)throw new Error('农历及节气数据不完整');
  const legal={};const mark=(date,name)=>{legal[date]=legal[date]&&legal[date]!==name?legal[date]+'／'+name:name;};
  mark(`${year}-01-01`,'元旦');const spring=monthStarts.get(1);for(let i=-1;i<=2;i++)mark(addDays(spring,i),'春节');mark(qingming,'清明节');mark(`${year}-05-01`,'劳动节');mark(`${year}-05-02`,'劳动节');mark(addDays(monthStarts.get(5),4),'端午节');mark(addDays(monthStarts.get(8),14),'中秋节');for(let i=1;i<=3;i++)mark(`${year}-10-0${i}`,'国庆节');return legal;
}
function normalizeFeed(year,feed,legal){
  if(feed?.year!==year||!Array.isArray(feed.papers)||!feed.papers.some(officialUrl)||!Array.isArray(feed.days)||feed.days.length<13||feed.days.length>100)throw new Error('未取得含官方公告的完整年度数据');
  const days={};for(const item of feed.days){
    if(!validDay(item.date)||!([year-1,year,year+1].includes(Number(item.date.slice(0,4))))||typeof item.name!=='string'||!item.name.trim()||item.name.length>60||typeof item.isOffDay!=='boolean'||days[item.date])throw new Error('节假日接口返回格式异常');
    const officialLegal=legal[item.date];if(officialLegal&&!item.isOffDay)throw new Error('节假日与法定日期冲突');days[item.date]={name:officialLegal||item.name.trim(),type:item.isOffDay?(officialLegal?'legal':'holiday'):'work'};
  }
  for(const date of Object.keys(legal))if(days[date]?.type!=='legal')throw new Error('接口缺少完整法定节假日');
  return {year,source:feed.papers.find(officialUrl),origin:'synced',days};
}
const sameDays=(a,b)=>{const ak=Object.keys(a).sort(),bk=Object.keys(b).sort();return ak.length===bk.length&&ak.every((d,i)=>d===bk[i]&&a[d].type===b[d].type);};

class HolidayStore{
  constructor(directory,{fetcher=global.fetch,now=()=>new Date()}={}){this.file=path.join(directory,'holiday-cache.json');this.fetcher=fetcher;this.now=now;this.inFlight=new Map();this.cache={};try{if(fs.existsSync(this.file)){const saved=JSON.parse(fs.readFileSync(this.file,'utf8'));this.cache=saved&&typeof saved==='object'&&!Array.isArray(saved)?saved:{};}}catch{console.warn('节假日缓存无法读取，使用内置官方数据');}}
  getYear(year){const seed=seededYear(year),cached=this.cache[year];if(seed)return {...seed,lastChecked:cached?.lastChecked||null,checkStatus:cached?.checkStatus||'local'};if(cached?.data&&cached.data.year===year)return {...cached.data,lastChecked:cached.lastChecked,checkStatus:cached.checkStatus};return null;}
  publicData(){const years={},days={};const covered=[...new Set([...Object.keys(SEEDS),...Object.keys(this.cache)].map(Number))].filter(validYear).sort((a,b)=>a-b);for(const year of covered){const info=this.getYear(year);if(!info){years[year]={year,available:false,lastChecked:this.cache[year]?.lastChecked||null,checkStatus:this.cache[year]?.checkStatus||'unavailable'};continue;}const ownDays=Object.entries(info.days).filter(([date])=>date.startsWith(year+'-'));years[year]={year,available:true,source:info.source,origin:info.origin,released:info.released||null,lastChecked:info.lastChecked||null,checkStatus:info.checkStatus,legal:ownDays.filter(([,d])=>d.type==='legal').length,holiday:ownDays.filter(([,d])=>d.type==='holiday').length,work:ownDays.filter(([,d])=>d.type==='work').length};for(const [date,d] of Object.entries(info.days))days[date]={...d,sourceYear:year};}
    // Verified built-in notices always take precedence for their calendar year.
    for(const year of Object.keys(SEEDS)){const info=seededYear(Number(year));for(const [date,d] of Object.entries(info.days))days[date]={...d,sourceYear:Number(year)};}
    return {holidays:days,holidayYears:years};
  }
  save(){const tmp=this.file+'.tmp';fs.writeFileSync(tmp,JSON.stringify(this.cache,null,2));fs.renameSync(tmp,this.file);}
  async fetchText(url){const res=await this.fetcher(url,{signal:AbortSignal.timeout(7000),redirect:'error',headers:{Accept:'application/json,text/plain'}});if(!res.ok)throw new Error('数据源暂不可用');const text=await res.text();if(text.length>250000)throw new Error('数据源内容异常');return text;}
  async syncYear(year){if(!validYear(year))return {status:'invalid',message:'请选择2025–2099年的有效年份'};if(this.inFlight.has(year))return this.inFlight.get(year);const pending=this.doSync(year).finally(()=>this.inFlight.delete(year));this.inFlight.set(year,pending);return pending;}
  async doSync(year){const checked=this.now().toISOString(),old=this.cache[year]||{},seed=seededYear(year);let result,data=old.data;
    try{let feed=null;for(const url of [`https://raw.githubusercontent.com/NateScarlet/holiday-cn/master/${year}.json`,`https://cdn.jsdelivr.net/gh/NateScarlet/holiday-cn@master/${year}.json`]){try{const candidate=JSON.parse(await this.fetchText(url));if(candidate?.year===year&&candidate?.papers?.some(officialUrl)&&candidate.days?.length){feed=candidate;break;}}catch{}}
      if(!feed)throw new Error('暂未取得已发布的完整节假日数据');const legal=seed?Object.fromEntries(Object.entries(seed.days).filter(([,d])=>d.type==='legal').map(([date,d])=>[date,d.name])):statutoryDatesFromTable(year,await this.fetchText(hkoUrl(year)));const normalized=normalizeFeed(year,feed,legal);
      if(seed){result=sameDays(seed.days,normalized.days)?{status:'verified',message:`${year}年联网数据与本地官方安排一致`}:{status:'difference',message:`${year}年联网数据与已核验的官方安排存在差异，已保留本地官方数据`};}
      else {data=normalized;result={status:'synced',message:`${year}年节假日同步成功，已保存到本地`};}
    }catch{result={status:'unavailable',message:seed||data?`${year}年联网数据暂不可用，继续使用本地已缓存安排`:`${year}年暂未取得完整官方节假日安排，不会提前猜测调休日期`};}
    this.cache[year]={...(data?{data}:{}),lastChecked:checked,checkStatus:result.status};try{this.save();}catch{console.warn('节假日缓存写入失败');return {status:'unavailable',message:'节假日缓存写入失败，未能保存同步结果'};}return result;
  }
  async syncMissingYears(){const year=Number(new Intl.DateTimeFormat('en',{year:'numeric',timeZone:'Asia/Shanghai'}).format(this.now()));for(const target of [year,year+1]){if(!validYear(target)||SEEDS[target])continue;const last=this.cache[target]?.lastChecked;if(!last||this.now()-new Date(last)>86400000)await this.syncYear(target);}}
}

module.exports={HolidayStore,seededYear,statutoryDatesFromTable,normalizeFeed,validYear};
