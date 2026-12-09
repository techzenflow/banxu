#!/usr/bin/env bash
set -euo pipefail
platform="$1"
image="$2"
version="$3"
name="banxu-alpine-$(basename "$platform")"
volume="$name-data"
legacy="docker.io/techzenflow/banxu@sha256:b3872d839381279582364df2f713248435610a215d86b54d17f72ccf17567c87"
expected_arch=x64
if [[ "$platform" == 'linux/arm64' ]]; then expected_arch=arm64; fi
cleanup() {
  status=$?
  if (( status != 0 )); then docker logs "$name" || true; fi
  docker rm -f "$name" >/dev/null 2>&1 || true
  docker volume rm "$volume" >/dev/null 2>&1 || true
}
trap cleanup EXIT
docker volume create "$volume" >/dev/null
start() {
  docker run --detach --name "$name" --platform "$platform" \
    --mount "type=volume,source=$volume,destination=/app/data" \
    -e ADMIN_PASSWORD=Banxu-CI-Synthetic-Password \
    -e HOLIDAY_AUTO_SYNC=0 -e AUTO_BACKUP=0 "$1" >/dev/null
}
healthy() {
  for i in {1..40}; do
    if docker exec "$name" node -e 'fetch("http://127.0.0.1:3000/healthz").then(r=>r.json()).then(v=>{if(!v.ok||v.version!==process.argv[1])process.exit(1)}).catch(()=>process.exit(1))' "$1"; then return; fi
    sleep 1
  done
  return 1
}
docker pull --platform "$platform" "$legacy"
start "$legacy"
healthy 1.21.46
docker exec "$name" node -e '
const assert=require("node:assert/strict");
(async()=>{
  const url="http://127.0.0.1:3000/api/",headers={"content-type":"application/json"};
  const post=async(route,body)=>{const r=await fetch(url+route,{method:"POST",headers,body:JSON.stringify(body)});const v=await r.json();assert.equal(r.status,200,JSON.stringify(v));if(route==="login")headers.cookie=r.headers.get("set-cookie").split(";")[0];return v;};
  await post("login",{username:"admin",password:process.env.ADMIN_PASSWORD});
  const {calendar}=await post("calendars",{action:"create",name:"CI Legacy Calendar"});
  await post("backups/create",{calendarId:calendar.id,password:"CITestBackupPassword"});
})().catch(error=>{console.error(error);process.exitCode=1;});'
docker stop "$name" >/dev/null
docker rm "$name" >/dev/null
start "$image"
healthy "$version"
docker exec "$name" sh -ec 'test -f /etc/alpine-release; test -r /usr/share/zoneinfo/Asia/Shanghai; test "$(date +%z)" = +0800; test -s /etc/ssl/certs/ca-certificates.crt'
docker exec "$name" node -e '
const assert=require("node:assert/strict");
assert.equal(process.arch,process.argv[1]);
assert.equal(new Date("2026-12-31T16:30:00Z").getDate(),1);
(async()=>{
  const url="http://127.0.0.1:3000";
  const login=await fetch(url+"/api/login",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({username:"admin",password:process.env.ADMIN_PASSWORD})});
  assert.equal(login.status,200);
  const d=await login.json();
  assert.equal(d.holidays["2027-01-01"].type,"legal");
  const headers={"content-type":"application/json",cookie:login.headers.get("set-cookie").split(";")[0]};
  const post=async(route,body)=>{const r=await fetch(url+"/api/"+route,{method:"POST",headers,body:JSON.stringify(body)});const v=await r.json();assert.equal(r.status,200,JSON.stringify(v));return v;};
  const legacyCalendar=d.calendars.find(c=>c.name==="CI Legacy Calendar");
  assert.ok(legacyCalendar);
  await post("calendars",{action:"rename",id:legacyCalendar.id,name:"CI Renamed Calendar"});
  const backups=await fetch(url+"/api/backups",{headers});
  assert.equal(backups.status,200);
  const record=(await backups.json()).files.find(f=>f.calendar?.id===legacyCalendar.id);
  assert.equal(record.calendar.name,"CI Renamed Calendar");
  assert.equal(record.originalCalendarName,"CI Legacy Calendar");
  const download=await fetch(url+"/api/backups/download?name="+encodeURIComponent(record.name),{headers});
  assert.equal(download.status,200);
  assert.equal((await download.json()).calendar.name,"CI Legacy Calendar");
  const restored=await post("backups/restore",{name:record.name,password:"CITestBackupPassword",currentPassword:process.env.ADMIN_PASSWORD,confirm:true});
  assert.equal(restored.calendarData.calendar.name,"CI Renamed Calendar");
  const personName="CI Alpine Person",shiftName="CI Alpine Shift";
  const person=(await post("person",{name:personName})).people.find(p=>p.name===personName);
  const shift=(await post("shift",{name:shiftName,start:"08:00",end:"16:00",color:"blue"})).shifts.find(s=>s.name===shiftName);
  const req=await fetch(url+"/api/entry",{method:"POST",headers:{"content-type":"application/json",cookie:login.headers.get("set-cookie").split(";")[0]},body:JSON.stringify({date:"2090-12-30",personId:person.id,shiftId:shift.id,note:"Container smoke test"})});
  assert.equal(req.status,200);
  assert.ok((await req.json()).entries.some(e=>e.date==="2090-12-30"));
  const {HolidayStore}=require("./china-holidays");
  const store=new HolidayStore(process.env.SCHEDULE_DATA_DIR);
  const result=await store.syncYear(2026);
  assert.ok(["verified","difference"].includes(result.status),result.message);
  assert.equal(store.publicData().holidays["2026-01-01"].type,"legal");
})().catch(error=>{console.error(error);process.exitCode=1;});' "$expected_arch"
docker exec "$name" node backup.js
docker restart "$name" >/dev/null
healthy "$version"
docker exec "$name" node -e '
const a=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),root=process.env.SCHEDULE_DATA_DIR;
const hasEntry=file=>{const txt=fs.readFileSync(file,"utf8");JSON.parse(txt);return txt.includes("Container smoke test");};
a.ok(hasEntry(path.join(root,"schedule.json")));
const dir=path.join(root,"backups");
a.ok(fs.readdirSync(dir).some(n=>fs.existsSync(path.join(dir,n,".complete"))&&hasEntry(path.join(dir,n,"schedule.json"))));'
echo "Verified $platform: startup, Shanghai timezone, HTTPS holiday sync, Debian-to-Alpine data upgrade, backup restore and schedule persistence"
