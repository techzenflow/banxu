const assert = require('node:assert/strict');
const { buildSmartPlan } = require('./smart-schedule');

function verifyChainPlan(plan) {
  assert.ok(plan.stats.every(person => person.attendance === 22 && person.white > 0 && person.night > 0));
  assert.ok(plan.daily.every(day => day.night === 7 && day.white >= 7 && day.rest <= 6 && day.white + day.rest === 13));
  assert.ok(plan.summary.maxBoundaryWorkStreak <= 7 && plan.summary.maxBoundaryRestStreak <= 4);
  if (plan.restMode === 'continuous') assert.equal(plan.summary.singleRestDays, 0);
}

function verifyHandover(lastDay, firstDay) {
  const previousNight = lastDay.filter(entry => entry.role === 'night');
  assert.equal(previousNight.length, 7);
  for (const entry of previousNight) {
    const next = firstDay.find(candidate => candidate.personId === entry.personId);
    assert.ok(next?.role === 'rest' || next?.role === 'night');
  }
}

function testHandover() {
  const people = Array.from({ length: 20 }, (_, index) => ({
    id: String(index).padStart(2, '0'),
    name: 'P' + index
  }));
  const roster = people.map(person => person.id);
  const db = { people, shifts: [], entries: [], smartRoster: roster, smartMonths: {}, smartExclusions: [] };
  const months = Array.from({ length: 24 }, (_, index) => new Date(Date.UTC(2032, index, 1)).toISOString().slice(0, 7));
  const plans = [];

  for (const [index, month] of months.entries()) {
    const restMode = month.endsWith('-02') || index % 2 ? 'single' : 'continuous';
    const plan = buildSmartPlan(db, month, roster, { restMode });
    verifyChainPlan(plan);
    if (index) verifyHandover(plans[index - 1].entries.slice(-20), plan.firstDay);
    plans.push(plan);
    db.shifts.push(...plan.newShifts);
    db.entries.push(...plan.entries);
    db.smartMonths[month] = { handover: plan.handover, summary: plan.summary };
  }
  console.log('PASS: 24 consecutive months of scheduling and handovers.');

  for (let index = 1; index < plans.length - 1; index++) {
    const month = months[index];
    const restMode = !month.endsWith('-02') && index % 2 ? 'continuous' : 'single';
    const plan = buildSmartPlan(db, month, roster, { restMode });
    verifyChainPlan(plan);
    verifyHandover(plans[index - 1].entries.slice(-20), plan.firstDay);
    verifyHandover(plan.entries.slice(-20), plans[index + 1].firstDay);
  }

  const date = '2032-02-15';
  db.smartExclusions = roster.slice(0, 6).map((personId, index) => ({
    id: String(index), personId, date, roles: ['white', 'night']
  }));
  const constrained = buildSmartPlan(db, '2032-02', roster, { restMode: 'single' });
  verifyChainPlan(constrained);
  verifyHandover(plans[0].entries.slice(-20), constrained.firstDay);
  verifyHandover(constrained.entries.slice(-20), plans[2].firstDay);
  assert.equal(constrained.summary.exclusionCount, 6);
  for (const rule of db.smartExclusions) {
    assert.equal(constrained.entries.find(entry => entry.date === date && entry.personId === rule.personId).role, 'rest');
  }
  console.log('PASS: replanning with both handovers and with mandatory days off.');
}

if (require.main === module) testHandover();
module.exports = { verifyChainPlan, verifyHandover };
