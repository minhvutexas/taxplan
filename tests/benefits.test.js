const test = require("node:test");
const assert = require("node:assert/strict");
const { compute } = require("../js/engine.js");
const { poverty, premiumShare, eitc, benefits, guessState } = require("../js/benefits.js");
const base = { status: "single", age: 34, spouseAge: "", kids: 0, otherDeps: 0, stateRate: 0, revenue: 0, expenses: 0, sehi: 0, wages: 0, w2k: 0, interest: 0, qdiv: 0, ltcg: 0, stcg: 0, hdhp: "none", hsa: 0, salt: 0, mortgage: 0, charity: 0 };
const run = o => { const I = { ...base, ...o }, R = benefits(I, compute(I)); return { ...R, by: Object.fromEntries(R.rows.map(r => [r.k, r])) }; };
const near = (a, b, t = 1) => assert.ok(Math.abs(a - b) <= t, `${a} vs ${b}`);

test("poverty guidelines match the 2026 HHS table", () => {
  assert.equal(poverty(1, "TX"), 15960); assert.equal(poverty(4, "TX"), 33000); assert.equal(poverty(8, ""), 55720);
  assert.equal(poverty(4, "AK"), 41250); assert.equal(poverty(8, "HI"), 64070);
});
test("published SNAP limits come out of the rule", () => {
  assert.match(run({ wages: 12000 }).by.snap.sum, /\$1,729 a month/);
  assert.match(run({ wages: 12000, bPeople: 2 }).by.snap.sum, /\$2,345/);
  assert.match(run({ wages: 12000, bPeople: 3 }).by.snap.sum, /\$2,960/);
  assert.match(run({ wages: 12000, bPeople: 4 }).by.snap.sum, /\$3,575/);
});
test("premium share follows Rev. Proc. 2026-26 and stops at 400%", () => {
  near(premiumShare(120), .0215, 1e-9); near(premiumShare(133), .0323, 1e-9); near(premiumShare(150), .043, 1e-9);
  near(premiumShare(225), .0772, 1e-9); near(premiumShare(400), .1022, 1e-9); assert.equal(premiumShare(400.1), null);
});
test("EITC hits the maximum, phases out and ends as published", () => {
  const f = o => eitc({ kids: 1, joint: false, invest: 0, agi: o.e, earned: o.e, ...o });
  near(f({ e: 13450 }), 4573); near(f({ e: 24660 }), 4573); near(f({ e: 53276 }), 0); assert.equal(f({ e: 53277 }), 0);
  near(f({ e: 20000, kids: 5 }), 8496); near(f({ e: 32170, joint: true, kids: 2 }), 7552);
  assert.equal(f({ e: 20000, invest: 12601 }), 0); near(f({ e: 4480, kids: 0 }), 342.5);
});
test("Medicaid depends on the state", () => {
  const w = { wages: 20000 };
  assert.equal(run({ ...w, bState: "CA" }).by.medicaid.s, "yes");
  assert.equal(run({ ...w, bState: "TX" }).by.medicaid.s, "maybe");
  assert.equal(run(w).by.medicaid.s, "maybe");
  assert.equal(run({ wages: 23000, bState: "CA" }).by.medicaid.s, "no");
  assert.equal(run({ ...w, bState: "CA" }).by.ptc.s, "maybe");
  assert.equal(run({ ...w, bState: "TX" }).by.ptc.s, "yes");
});
test("credit cliff, filing apart, job cover", () => {
  assert.equal(run({ wages: 63840 }).by.ptc.s, "yes"); assert.equal(run({ wages: 63841 }).by.ptc.s, "no");
  assert.equal(run({ wages: 40000, status: "mfs" }).by.ptc.s, "no"); assert.equal(run({ wages: 40000, bJob: true }).by.ptc.s, "maybe");
});
test("family programs ask for a child, and a business loss does not break it", () => {
  const a = run({ wages: 30000 }); for (const k of ["chip", "wic", "school", "care"]) assert.equal(a.by[k].s, "na");
  const b = run({ wages: 30000, kids: 2, bYoung: true, status: "hoh" });
  assert.equal(b.people, 3); assert.equal(b.by.wic.s, "yes"); assert.equal(b.by.school.s, "yes");
  const c = run({ revenue: 1000, expenses: 9000 }); assert.equal(c.agi, 0); assert.equal(c.by.eitc.s, "no");
  assert.equal(run({ wages: 9000, age: 22 }).by.eitc.s, "no");
});

test("home state is guessed only from a one-state time zone", () => {
  assert.equal(guessState("America/Phoenix"), "AZ"); assert.equal(guessState("Pacific/Honolulu"), "HI"); assert.equal(guessState("America/Indiana/Knox"), "IN");
  for (const tz of ["America/Chicago", "America/New_York", "America/Kentucky/Louisville", "Europe/Paris", "", undefined]) assert.equal(guessState(tz), "");
});
