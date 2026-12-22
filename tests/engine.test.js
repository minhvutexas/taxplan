// Run: npm test  (Node 18+, no dependencies)
const test = require("node:test");
const assert = require("node:assert/strict");
const { compute, payPlan, strategies, bracketTax } = require("../js/engine.js");

const near = (a, b, tol = 1) => assert.ok(Math.abs(a - b) <= tol, `${a} not within ${tol} of ${b}`);

const EXAMPLE = {
  status: "single", age: 34, spouseAge: "", kids: 0, otherDeps: 0, stateRate: 4,
  revenue: 70000, expenses: 15000, sqft: 120, sehi: 0,
  wages: 45000, w2k: 0, withholding: 3600, covered: true,
  interest: 400, qdiv: 500, ltcg: 1000, stcg: 0, unrealLoss: 1500,
  budget: 6000, hdhp: "none", hsa: 0, salt: 4500, mortgage: 0, charity: 600,
  priorTax: 12000, priorHigh: false,
};

test("bracket tables match Rev. Proc. 2026-35 cumulative amounts", () => {
  near(bracketTax(25600, "mfj"), 2560, 0.01);
  near(bracketTax(104050, "mfj"), 11974, 0.01);
  near(bracketTax(793650, "mfj"), 213290.5, 0.01);
  near(bracketTax(52025, "single"), 5987, 0.01);
  near(bracketTax(661375, "single"), 199237.75, 0.01);
  near(bracketTax(208300, "hoh"), 40480, 0.01);
  near(bracketTax(396825, "mfs"), 106645.25, 0.01);
});

test("example single filer, hand-worked", () => {
  const B = compute(EXAMPLE);
  near(B.seTax, 7771.25);          // 55,000 × .9235 × .153
  near(B.AGI, 98014.4);
  near(B.qbiDed, 10222.88);        // 20% × (55,000 − half SE)
  near(B.taxable, 70591.5);
  near(B.incomeTax, 9966.6);       // ordinary at brackets + 1,500 at 15%
  near(B.fed, 17737.9);
  near(B.state, 3920.6);
  const P = payPlan(EXAMPLE, B);
  assert.equal(P.required, 12000); // 100% of prior-year tax
  assert.equal(P.qtr, 2100);
});

test("high-income MFJ: SS wage base capped by W-2 wages, CTC phase-out", () => {
  const H = { ...EXAMPLE, status: "mfj", spouseAge: 40, kids: 2, revenue: 300000, expenses: 40000,
    wages: 180000, w2k: 20000, withholding: 30000, priorTax: "", hdhp: "family", hsa: 2000 };
  const B = compute(H);
  assert.equal(B.ssTax, 0);               // 200k SS wages > 192,300 base
  near(B.credTotal, 2750);                // 4,600 − 37 × 50
  near(B.qbiDed, 51303.6, 1);             // under 416,600 threshold
});

test("low-income HOH with kids: refundable CTC, no estimates needed", () => {
  const L = { ...EXAMPLE, status: "hoh", kids: 2, revenue: 20000, expenses: 5000, wages: 0,
    withholding: 0, interest: 0, qdiv: 0, ltcg: 0, unrealLoss: 0, stateRate: 0, priorTax: 0 };
  const B = compute(L);
  assert.equal(B.incomeTax, 0);
  near(B.refundable, 1543.8, 1);          // 15% × (earned − 2,500)
  assert.equal(payPlan(L, B).est, 0);
});

test("strategies are sorted by savings and end with safe harbor", () => {
  const S = strategies(EXAMPLE, compute(EXAMPLE));
  assert.equal(S.at(-1).id, "sh");
  for (let i = 1; i < S.length - 1; i++) assert.ok(S[i - 1].save >= S[i].save);
  assert.ok(S[0].save > 0);
});

test("senior deduction: allowed for single 65+, not for married filing separately", () => {
  const S = compute({ ...EXAMPLE, age: 66 });
  assert.ok(S.senior > 0);
  assert.equal(compute({ ...EXAMPLE, age: 66, status: "mfs" }).senior, 0);
});

test("qualified dividends are counted once in AGI", () => {
  const base = compute({ ...EXAMPLE, interest: 0, qdiv: 0 });
  const withQ = compute({ ...EXAMPLE, interest: 0, qdiv: 1000 });
  near(withQ.AGI - base.AGI, 1000, 0.01);
});

test("business costs: meals count half, business-use % applies, blank % = 100", () => {
  const { bizCosts } = require("../js/engine.js");
  const C = bizCosts({ cMarketing: 250, cPhone: 50, cPhonePct: 60, cTravel: 200, cMeals: 150,
    cInsurance: 100, cLease: 300, cLeasePct: "", cOther: 100 });
  const by = k => C.lines.find(l => l.k === k);
  near(by("cMeals").counts, 900, 0.01);          // 150 × 12 × 50%
  near(by("cPhone").counts, 360, 0.01);          // 50 × 12 × 60%
  near(by("cLease").counts, 3600, 0.01);         // blank % = all business
  near(C.spent, 13800, 0.01);
  near(C.total, 3000 + 360 + 2400 + 900 + 1200 + 3600 + 1200, 0.01);
});

test("all 21 Schedule C cost lines add up; car uses its business-miles share", () => {
  const { COSTS, bizCosts } = require("../js/engine.js");
  assert.equal(COSTS.length, 21);
  assert.equal(new Set(COSTS.map(c => c.k)).size, 21);
  const I = Object.fromEntries(COSTS.map(c => [c.k, 100]));   // $100 a month each
  I.cCarPct = 40; I.cPhonePct = 100; I.cLeasePct = 100;
  const C = bizCosts(I);
  near(C.lines.find(l => l.k === "cCar").counts, 480, 0.01);
  near(C.total, 19 * 1200 + 600 + 480, 0.01);   // 19 full lines, meals half, car 40%
});

test("vehicle bought in 2027: heavy, light cap, 50% or less, standard mileage", () => {
  const { vehicleBuy, R } = require("../js/engine.js");
  near(vehicleBuy({ vBuy: 60000, vType: "heavy", vUse: 80 }).ded, 48000, 0.01);            // business share, year one
  near(vehicleBuy({ vBuy: 40000, vType: "light", vUse: 100 }).ded, R.veh.cap1Bonus, 0.01);   // capped
  near(vehicleBuy({ vBuy: 40000, vType: "light", vUse: 75 }).ded, R.veh.cap1Bonus * 0.75, 0.01);
  near(vehicleBuy({ vBuy: 60000, vType: "heavy", vUse: 40 }).ded, 2400, 0.01);              // 10% straight line
  assert.equal(vehicleBuy({ vBuy: 60000, vType: "heavy", vUse: 90, vMethod: "miles" }).ded, 0);
  assert.equal(vehicleBuy({ vBuy: "" }), null);
});

test("standard mileage replaces actual car costs in the cost total", () => {
  const { bizCosts, R } = require("../js/engine.js");
  const C = bizCosts({ cCar: 500, cCarPct: 100, vMethod: "miles", vMiles: 10000 });
  near(C.total, 10000 * R.veh.mileRate, 0.01);
  near(bizCosts({ cCar: 500, cCarPct: 100, vMethod: "actual", vMiles: 10000 }).total, 6000, 0.01);
});

test("vehicle and mileage moves show in strategies", () => {
  const I = { ...EXAMPLE, vBuy: 60000, vType: "heavy", vUse: 90, vMethod: "actual", vMiles: 12000 };
  const S = strategies(I, compute(I));
  const v = S.find(s => s.id === "veh");
  assert.ok(v && v.save > 0);
  assert.ok(S.find(s => /standard mileage/.test(s.t)));   // EXAMPLE has no car costs → mileage wins
});

test("trade presets give typical monthly costs; bracket tip prices $100 of cost", () => {
  const { tradeCosts, bracketTip } = require("../js/engine.js");
  const T = tradeCosts("beauty", 55000);
  assert.equal(T.cLease, 450);           // 9.8% of $4,583 a month, rounded to $5
  assert.equal(T.cPhonePct, 70);
  assert.equal(tradeCosts("driver", 55000).vMethod, "miles");
  const tip = bracketTip(EXAMPLE, compute(EXAMPLE));
  assert.ok(tip.per100 > 20 && tip.per100 < 50);
});

test("named costs count at their share; idea chips point at real lines", () => {
  const { bizCosts, IDEAS, COSTS, lineSavings } = require("../js/engine.js");
  const C = bizCosts({ custom: [{ name: "Client gifts", mo: 50, pct: 100 }, { name: "Concert tickets", mo: 100, pct: 0 }, { name: "Uniforms", mo: 20, pct: "" }] });
  near(C.total, 600 + 0 + 240, 0.01);
  near(C.spent, 600 + 1200 + 240, 0.01);
  const keys = new Set(COSTS.map(c => c.k));
  for (const list of Object.values(IDEAS)) for (const i of list) if (i[3]) assert.ok(keys.has(i[3]), i[3]);
  const I = { ...EXAMPLE, custom: [{ name: "Gifts", mo: 50, pct: 100 }] };
  I.expenses = 15000 + 600;
  const S = lineSavings(I, compute(I), bizCosts(I));
  const g = S.find(l => l.custom);
  assert.ok(g.save > 100 && g.save < 600);   // $600 of cost saves part of $600
});
