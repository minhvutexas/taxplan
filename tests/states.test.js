/* Where the typical state rates in js/benefits.js come from: state income tax on a single filer with
 * $60,000 of AGI, divided by that AGI. Brackets: Tax Foundation, State Individual Income Tax Rates and
 * Brackets 2026, plus changes enacted since: AR, GA, SC, UT (2026) and CO, HI, IN, MS, MT, NC, NE, NY (2027).
 * City and county tax is left out. Update a row here, run the test, and copy the rate it asks for. */
const test = require("node:test");
const assert = require("node:assert/strict");
const { STATES, STATE_RATE, stateRate } = require("../js/benefits.js");
const AGI = 60000;
// XX: "rate@start ..." | deductions and exemptions at $60,000 | credits at $60,000
const LAW = {
  AL: ["2@0 4@500 5@3000", 2500 + 1500 + 5000],   // federal tax, about $5,000 here, is deductible
  AZ: ["2.5@0", 8350], AR: ["2@0 3.7@4600", 2470, 29],
  CA: ["1@0 2@11079 4@26264 6@41452 8@57542", 5540, 153],
  CO: ["3.7@0 4.2@25000", 16100],                 // Amendment 87, from 2027
  CT: ["2@0 4.5@9000 5.5@50000", 0],              // 2% band cut and exemption gone at this income
  DE: ["2.2@2000 3.9@5000 4.8@10000 5.2@20000 5.55@25000 6.6@60000", 3250, 110],
  DC: ["4@0 6@10000 6.5@40000 8.5@60000", 16100],
  GA: ["4.99@0", 15000],                          // HB 463; the 2027 step depends on revenue, so not used
  HI: ["1.4@0 2.5@9600 5@14400 6.4@19200 6.8@24000 7.2@36000 7.6@48000", 4400 + 1144],
  ID: ["5.3@4811", 16100], IL: ["4.95@0", 2925], IN: ["2.9@0", 1000], IA: ["3.8@0", 16100, 40],
  KS: ["5.2@0 5.58@23000", 3605 + 9160], KY: ["3.5@0", 3360], LA: ["3@0", 12875],
  ME: ["5.8@0 6.75@27399 7.15@64849", 8350 + 5300], MD: ["2@0 3@1000 4@2000 4.75@3000", 3350 + 3200],
  MA: ["5@0", 4400], MI: ["4.25@0", 5900], MN: ["5.35@0 6.8@33310", 15300],
  MS: ["3.75@10000", 2300 + 6000], MO: ["2@1348 2.5@2696 3@4044 3.5@5392 4@6740 4.5@8088 4.7@9436", 16100],
  MT: ["4.7@0 5.4@47500", 16100], NE: ["2.46@0 3.51@4130 3.99@24760", 8850, 176],
  NJ: ["1.4@0 1.75@20000 3.5@35000 5.53@40000 6.37@75000", 1000],
  NM: ["1.5@0 3.2@5500 4.3@16500 4.7@33500 4.9@66500", 16100],
  NY: ["3.8@0 4.3@8500 5.05@11700 5.3@13900 5.8@80650", 8000], NC: ["3.49@0", 12750],
  ND: ["1.95@48475", 16100], OH: ["2.75@26050", 2150], OK: ["2.5@3750 3.5@4900 4.5@7200", 6350 + 1000],
  OR: ["4.75@0 6.75@4550 8.75@11400", 2910 + 5000, 256],   // federal tax deductible, as in Alabama
  PA: ["3.07@0", 0], RI: ["3.75@0 4.75@82050", 11200 + 5250],
  SC: ["1.99@0 5.21@30000", 15000 * (1 - 20000 / 55000)],  // H.4216: deduction shrinks from $40,000 of AGI
  UT: ["4.45@0", 0, 423], VT: ["3.35@0 6.6@49400", 7650 + 5300], VA: ["2@0 3@3000 5@5000 5.75@17000", 8750 + 930],
  WV: ["2.22@0 2.96@10000 3.33@25000 4.44@40000 4.82@60000", 2000],
  WI: ["3.5@0 4.4@15110 5.3@51950", 9175 + 700]
};
const NONE = ["AK", "FL", "NV", "NH", "SD", "TN", "TX", "WA", "WY"];   // no tax on wages or business profit
function typical([bands, off, credit = 0]) {
  const b = bands.split(" ").map(x => x.split("@").map(Number)), inc = Math.max(0, AGI - off);
  const tax = b.reduce((a, [r, from], i) => a + r / 100 * Math.max(0, Math.min(inc, b[i + 1] ? b[i + 1][1] : Infinity) - from), 0);
  return Math.round(Math.max(0, tax - credit) / AGI * 1000) / 10;
}
if (process.argv.includes("--print")) console.log(Object.keys(LAW).map(k => `${k}:${typical(LAW[k])}`).join(", "));

test("every state has a rate, and it comes out of its brackets", () => {
  for (const [k] of STATES) assert.equal(stateRate(k), NONE.includes(k) ? 0 : typical(LAW[k]), k);
  assert.equal(Object.keys(STATE_RATE).length + NONE.length, 51);
});
test("no state picked means no rate, never a silent zero", () => {
  for (const k of ["", undefined, "XX", "constructor"]) assert.equal(stateRate(k), "");
});
