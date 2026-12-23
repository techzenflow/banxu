// Monthly cleanup recovery points are stored with the database so creating a
// point and clearing its data (or consuming it and restoring) are atomic.
const fields = Object.freeze({
  entries:'entries', overtime:'overtime', notes:'notes', smartPlans:'smartMonths',
  roster:'smartRoster', exclusions:'smartExclusions'
});
const limit = 10;
const count = value => Object.keys(value ?? {}).length;
const monthPattern = /^20\d{2}-(0[1-9]|1[0-2])$/;

function monthData(work, section, month, include = true) {
  const value = work[fields[section]];
  const matches = date => date.startsWith(month+'-');
  if (Array.isArray(value)) return value.filter(item => matches(item.date) === include);
  return Object.fromEntries(Object.entries(value).filter(([key]) =>
    (section === 'smartPlans' ? key === month : matches(key)) === include));
}

function addPoint(points, {id, calendarId, month, selected, createdAt}) {
  const sections = Object.keys(selected).filter(section => count(selected[section]));
  if (!sections.length) return points;
  const point = {
    id, calendarId, month, createdAt,
    selected:Object.fromEntries(sections.map(section => [section, selected[section]]))
  };
  const prior = points.filter(p => p.calendarId === calendarId).slice(0, limit - 1);
  return [point, ...prior, ...points.filter(p => p.calendarId !== calendarId)];
}

function describePoint(point) {
  return {
    id:point.id, month:point.month, createdAt:point.createdAt,
    counts:Object.fromEntries(Object.entries(point.selected).map(([key, value]) => [key,count(value)]))
  };
}

function restorePlan(work, point, conflicts) {
  const {selected, month} = point;
  const people = new Map(work.people.map(person => [person.id,person.name]));
  const shifts = new Set(work.shifts.map(shift => shift.id));
  const problems = [];
  const example = item => item.date+' · '+(people.get(item.personId) || '原人员');
  function report(section,reason,examples=[]){problems.push({section,reason,examples:examples.slice(0,4)});}
  const noteConflicts=Object.keys(selected.notes ?? {}).filter(date => Object.hasOwn(work.notes,date));
  if (noteConflicts.length) report('notes','已有同日备注',noteConflicts);
  if (selected.smartPlans) {
    if (Object.hasOwn(work.smartMonths,month)) report('smartPlans','已有新的智能排班记录');
    const plan = selected.smartPlans[month];
    if (plan && ((plan.roster ?? []).some(id => !people.has(id)) ||
      Object.values(plan.roleShiftIds ?? {}).some(id => !shifts.has(id)))) {
      report('smartPlans','原记录引用的人员或班次已不存在');
    }
  }
  if (selected.exclusions) {
    const keys = new Set(work.smartExclusions.map(rule => JSON.stringify([rule.date,rule.personId])));
    const ids = new Set(work.smartExclusions.map(rule => rule.id));
    const existing=selected.exclusions.filter(rule => keys.has(JSON.stringify([rule.date,rule.personId])) || ids.has(rule.id));
    if (existing.length) report('exclusions','已有同一人员同一天的规则',existing.slice(0,4).map(example));
    if (selected.exclusions.some(rule => !people.has(rule.personId))) report('exclusions','原规则引用的人员已不存在');
  }
  if (selected.overtime) {
    const ids=new Set(work.overtime.map(item=>item.id));
    if(selected.overtime.some(item=>!people.has(item.personId)))report('overtime','原加班人员已不存在');
    if(selected.overtime.some(item=>ids.has(item.id))||require('./overtime').overlaps([...work.overtime,...selected.overtime])){
      report('overtime','已有重复记录或加班时间冲突');
    }
  }
  if (selected.entries) {
    const byPerson = new Map(), ids = new Set();
    for (const entry of work.entries) {
      if (!byPerson.has(entry.personId)) byPerson.set(entry.personId,[]);
      byPerson.get(entry.personId).push(entry);
      ids.add(entry.id);
    }
    const existing=selected.entries.filter(entry => ids.has(entry.id) || conflicts(entry,byPerson.get(entry.personId) ?? [],work));
    if (existing.length) report('entries','已有同日排班、重复记录或跨午夜冲突',existing.slice(0,4).map(example));
    if (selected.entries.some(entry => !people.has(entry.personId) || !shifts.has(entry.shiftId))) {
      report('entries','原排班引用的人员或班次已不存在');
    }
  }
  if (problems.length) return {problems};
  const next = {...work};
  for (const [section, value] of Object.entries(selected)) {
    const field = fields[section];
    next[field] = Array.isArray(value) ? [...work[field],...value] : {...work[field],...value};
  }
  return {next, problems};
}

module.exports = {fields, limit, monthPattern, monthData, addPoint, describePoint, restorePlan};
