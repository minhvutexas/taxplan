/* Federal benefits by income. Pure functions, no DOM. A screen, never a decision: the agency decides.
 * Figures: HHS 2026 poverty guidelines (used for 2027 Marketplace cover; new ones come each January),
 * USDA SNAP Oct 2026 - Sep 2027, Rev. Proc. 2026-26 (premium credit), Rev. Proc. 2026-35 (EITC),
 * KFF Medicaid expansion list, November 2026. Update P each January and October. */
(function (root) {
"use strict";
const P = {
  fpl: { us: [15960, 5680], AK: [19950, 7100], HI: [18360, 6530] },
  noExpansion: ["AL", "FL", "GA", "KS", "MS", "SC", "TN", "TX", "WI", "WY"],
  partial: ["GA", "WI"],
  snapMax: [306, 562, 808, 1023, 1217, 1463, 1616, 1841], snapMore: 225,
  ptc: [[133, 2.15, 2.15], [150, 3.23, 4.30], [200, 4.30, 6.78], [250, 6.78, 8.66], [300, 8.66, 10.22], [400, 10.22, 10.22]],
  // children: [earned income amount, max credit, phase-out starts (other, joint), credit ends (other, joint)]
  eitc: [[8960, 685, 11210, 18730, 20164, 27684], [13450, 4573, 24660, 32170, 53277, 60787],
         [18880, 7552, 24660, 32170, 60519, 68029], [18880, 8496, 24660, 32170, 65002, 72512]],
  eitcInvest: 12600
};
const STATES = "AL Alabama|AK Alaska|AZ Arizona|AR Arkansas|CA California|CO Colorado|CT Connecticut|DE Delaware|DC District of Columbia|FL Florida|GA Georgia|HI Hawaii|ID Idaho|IL Illinois|IN Indiana|IA Iowa|KS Kansas|KY Kentucky|LA Louisiana|ME Maine|MD Maryland|MA Massachusetts|MI Michigan|MN Minnesota|MS Mississippi|MO Missouri|MT Montana|NE Nebraska|NV Nevada|NH New Hampshire|NJ New Jersey|NM New Mexico|NY New York|NC North Carolina|ND North Dakota|OH Ohio|OK Oklahoma|OR Oregon|PA Pennsylvania|RI Rhode Island|SC South Carolina|SD South Dakota|TN Tennessee|TX Texas|UT Utah|VT Vermont|VA Virginia|WA Washington|WV West Virginia|WI Wisconsin|WY Wyoming"
  .split("|").map(s => [s.slice(0, 2), s.slice(3)]);
/* Typical state income tax for a single filer with $60,000 of income, as a % of that income.
 * Worked out from each state's brackets in tests/states.test.js. States not listed tax no wages or profit. */
const STATE_RATE = { AL: 4.2, AZ: 2.2, AR: 3.4, CA: 2.7, CO: 2.9, CT: 4.3, DE: 4.4, DC: 4.1, GA: 3.7, HI: 5, ID: 3.5, IL: 4.7, IN: 2.9, IA: 2.7, KS: 4.2, KY: 3.3, LA: 2.4, ME: 4.8,
  MD: 4.1, MA: 4.6, MI: 3.8, MN: 4.3, MS: 2.6, MO: 3.1, MT: 3.4, NE: 2.8, NJ: 2.9, NM: 2.8, NY: 4.3, NC: 2.7, ND: 0, OH: 1.5, OK: 3.6, OR: 6.6, PA: 3.1, RI: 2.7, SC: 2.8, UT: 3.7, VT: 2.6, VA: 4.4, WV: 3.3, WI: 3.4 };
const stateRate = st => !STATES.some(s => s[0] === st) ? "" : STATE_RATE[st] ?? 0;
const n = v => (isFinite(v) ? +v : 0);
const $ = v => "$" + Math.round(v).toLocaleString("en-US");

function poverty(people, state) {
  const [one, more] = P.fpl[state] || P.fpl.us;
  return one + more * (Math.max(1, people) - 1);
}
/* Share of income a household pays toward the benchmark Silver plan in 2027. */
function premiumShare(pc) {
  let lo = 0;
  for (const [hi, a, b] of P.ptc) {
    if (pc < hi || (hi === 400 && pc <= 400)) return (a + (b - a) * (lo ? (pc - lo) / (hi - lo) : 0)) / 100;
    lo = hi;
  }
  return null;
}
function eitc({ kids, joint, earned, agi, invest }) {
  if (earned <= 0 || invest > P.eitcInvest) return 0;
  const [amt, max, startO, startJ, endO, endJ] = P.eitc[Math.min(3, kids)];
  const start = joint ? startJ : startO, end = joint ? endJ : endO, x = Math.max(agi, earned);
  if (x >= end) return 0;
  return Math.max(0, Math.min(max, max * earned / amt) - Math.max(0, x - start) * max / (end - start));
}

/* I: the planner's inputs. B: compute(I). Returns the household facts and one row per program. */
function benefits(I, B) {
  const kids = n(I.kids), joint = I.status === "mfj", st = I.bState || "";
  const people = Math.max(1, Math.round(n(I.bPeople)) || (joint ? 2 : 1) + kids + n(I.otherDeps));
  const line = poverty(people, st), agi = Math.max(0, n(B.AGI));
  const gains = Math.max(0, n(I.ltcg) + n(I.stcg)), invest = n(I.interest) + n(I.qdiv) + gains;
  const gross = Math.max(0, n(I.wages) + n(I.w2k) + Math.max(0, n(B.profit)) + invest);
  const pcA = agi / line * 100, pcG = gross / line * 100, mo = gross / 12;
  const lim = p => line * p / 100, moLim = p => Math.ceil(line * p / 1200);
  const young = !!I.bYoung, job = !!I.bJob, senior = n(I.age) >= 65;
  const expanded = st ? !P.noExpansion.includes(st) : null;
  const yes = "yes", maybe = "maybe", no = "no", na = "na";
  const rows = [];
  const add = (k, group, t, s, sum, more, link) => rows.push({ k, group, t, s, sum, more, link });

  // Health
  let s, sum;
  if (senior) { s = maybe; sum = "At 65, Medicare comes first. Medicaid has its own rules for you."; }
  else if (pcA > 138) { s = no; sum = `Adult limit is ${$(lim(138))} a year for ${people}. You are ${$(agi - lim(138))} over.`; }
  else if (expanded) { s = yes; sum = `Adult limit is ${$(lim(138))} a year for ${people}.`; }
  else if (expanded === null) { s = maybe; sum = `Limit is ${$(lim(138))} a year in most states. Pick your state.`; }
  else { s = maybe; sum = P.partial.includes(st) ? "Your state runs its own smaller program. Ask it about the limit." : kids ? "Your state did not widen Medicaid. It sets its own limit for parents, often very low." : "Your state did not widen Medicaid. Adults without children often cannot get it."; }
  add("medicaid", "Health", "Medicaid for adults", s, sum,
    "Free or very low-cost health cover. Medicaid looks at income month by month, so a slow month can count. From January 1, 2027, many adults 19 to 64 must show 80 hours a month of work, school or service, or at least $580 a month of income. Parents of children under 14 and people who are medically frail are among those excused.",
    ["https://www.healthcare.gov/medicaid-chip/", "Check Medicaid and CHIP"]);
  add("chip", "Health", "Medicaid or CHIP for children", !kids && !young ? na : pcA <= 133 ? yes : maybe,
    !kids && !young ? "For children and pregnancy." : pcA <= 133 ? "Your income is under the usual limit for children in every state." : "Limits for children are higher than for adults and differ by state.",
    "Children can often get cover when their parents earn too much for it. You can apply any time of year.",
    ["https://www.healthcare.gov/medicaid-chip/childrens-health-insurance-program/", "Read about CHIP"]);
  const share = premiumShare(pcA), pay = share === null ? 0 : agi * share / 12;
  if (senior) { s = maybe; sum = "People who can get Medicare cannot use this credit."; }
  else if (I.status === "mfs") { s = no; sum = "Married couples filing separate returns mostly cannot take it."; }
  else if (job) { s = maybe; sum = "Only if the job's plan costs you more than 10.22% of income."; }
  else if (pcA > 400) { s = no; sum = `Ends at ${$(lim(400))} for ${people}. You are ${$(agi - lim(400))} over.`; }
  else if (pcA < 100) { s = maybe; sum = `Starts at ${$(line)} for ${people}. Below that, try Medicaid first.`; }
  else if (pcA <= 138 && expanded) { s = maybe; sum = "Medicaid comes first at your income in your state."; }
  else { s = yes; sum = `You would pay about ${$(pay)} a month for the benchmark Silver plan.`; }
  add("ptc", "Health", "Health insurance credit", s, sum,
    `The premium tax credit pays the rest of a Marketplace plan.${pcA >= 100 && pcA <= 250 && s === yes ? " At your income a Silver plan also comes with lower deductibles and copays." : ""}${pcA > 400 ? " A deductible retirement or HSA deposit lowers the income that counts." : ""} Earn more than you told them and you pay some or all of it back at tax time. Sign-up on HealthCare.gov for 2027 ends January 31, 2027; some states run their own site and dates.`,
    ["https://www.healthcare.gov/lower-costs/", "See Marketplace savings"]);

  // Food
  const max = people <= 8 ? P.snapMax[people - 1] : P.snapMax[7] + P.snapMore * (people - 8);
  const older = n(I.age) >= 60 || (joint && n(I.spouseAge) >= 60), far = st === "AK" || st === "HI";
  add("snap", "Food", "SNAP food assistance", pcG <= 130 ? yes : pcG <= 200 || older ? maybe : no,
    `Limit is ${$(moLim(130))} a month for ${people}; you average ${$(mo)}.` + (pcG > 130 && pcG <= 200 ? " Many states go higher." : ""),
    `Money for groceries on a card${far ? "" : `, up to ${$(max)} a month for ${people}`}. The amount falls as income rises. Self-employed people are counted on profit after costs, and each state has its own way to figure it. There is a second test on income after deductions, and some states also look at savings. Work rules can apply. Count the people who buy and cook food together.`,
    ["https://www.usa.gov/food-stamps", "Find your state's SNAP office"]);
  add("wic", "Food", "WIC for mothers and young children", !young ? na : pcG <= 185 ? yes : no,
    young ? `Limit is ${$(moLim(185))} a month for ${people}.` : "For pregnancy, new mothers and children under 5.",
    "Food, formula and nutrition help. If you already get SNAP or Medicaid, you meet the income test.",
    ["https://www.fna.usda.gov/wic", "Read about WIC"]);
  add("school", "Food", "Free or low-cost school meals", !kids ? na : pcG <= 185 ? yes : no,
    !kids ? "For children in school." : pcG <= 130 ? `Free up to ${$(moLim(130))} a month for ${people}.` : `Low-cost up to ${$(moLim(185))} a month for ${people}.`,
    "Apply through your child's school at any time in the year. Children in homes that get SNAP eat free. Some schools feed every child free.",
    ["https://www.fna.usda.gov/schoolmeals", "Read about school meals"]);

  // Home
  add("voucher", "Home", "Housing Choice Voucher (Section 8)", maybe,
    "The limit is set by county: most often half of the area's median income.",
    "Pays part of the rent to your landlord. Three of every four new vouchers go to homes at or below 30% of the area's median. Wait lists are long and can close, so apply to more than one housing agency.",
    ["https://www.usa.gov/housing-voucher-section-8", "Find your housing agency"]);
  add("liheap", "Home", "Help with energy bills (LIHEAP)", pcG <= 110 ? yes : maybe,
    pcG <= 110 ? "No state may set its income limit below your level." : "Your state sets the limit: up to 150% of poverty or 60% of the state's median income.",
    "Helps with heating and cooling bills. Money can run out in the season, so apply early.",
    ["https://www.usa.gov/help-with-energy-bills", "Find energy bill help"]);
  add("lifeline", "Home", "Phone or internet discount (Lifeline)", pcG <= 135 ? yes : maybe,
    pcG <= 135 ? `Limit is ${$(lim(135))} a year for ${people}.` : `Over the ${$(lim(135))} limit, unless someone at home gets SNAP, Medicaid or a voucher.`,
    "Up to $9.25 off each month, one per household. You renew it every year.",
    ["https://www.lifelinesupport.org/how-to-qualify/", "Check Lifeline"]);

  // Family and work
  add("care", "Work and family", "Help paying for child care", !kids && !young ? na : maybe,
    !kids && !young ? "For children under 13." : "Your state sets the limit, at most 85% of its median income.",
    "For parents who work, train or study. Self-employed parents should ask what proof of work the state takes, such as invoices or a profit record.",
    ["https://childcare.gov/consumer-education/get-help-paying-for-child-care", "Find child care help"]);
  const earned = n(I.wages) + Math.max(0, n(B.profit)) - n(B.seTax) / 2;
  const credit = I.status === "mfs" ? 0 : eitc({ kids, joint, earned, agi, invest });
  const ages = joint ? [n(I.age), n(I.spouseAge)] : [n(I.age)];
  const ageOk = kids > 0 || ages.some(a => !a || (a >= 25 && a < 65));
  const end = P.eitc[Math.min(3, kids)][joint ? 5 : 4];
  add("eitc", "Work and family", "Earned Income Tax Credit", credit >= 1 && ageOk ? yes : I.status === "mfs" ? maybe : no,
    credit >= 1 && ageOk ? `About ${$(credit)} back for 2027. Not counted in your tax total.`
      : I.status === "mfs" ? "Only some separated parents filing apart can take it."
      : !ageOk ? "With no children, you must be 25 to 64."
      : invest > P.eitcInvest ? `Investment income must be ${$(P.eitcInvest)} or less.`
      : earned <= 0 ? "You need income from work or your business." : `Ends at ${$(end)} of income for your family.`,
    "Paid with your tax refund, even if you owe no income tax. Your profit after costs counts as earned income. Children up to 18, or 23 if full-time students, can count, so the real figure may be higher.",
    ["https://www.irs.gov/credits-deductions/individuals/earned-income-tax-credit-eitc", "Read the IRS rules"]);

  return { people, line, agi, gross, pct: pcA, rows, within: rows.filter(r => r.s === yes).length };
}
/* The home state, only where a time zone sits (all but wholly) in one state. Most zones span many: no guess. */
const ZONES = { "America/Phoenix": "AZ", "Pacific/Honolulu": "HI", "America/Detroit": "MI", "America/Menominee": "MI", "America/Boise": "ID" };
function guessState(tz) {
  tz = String(tz || "");
  const m = tz.match(/^America\/(Indiana|North_Dakota)\//);
  if (m) return { Indiana: "IN", North_Dakota: "ND" }[m[1]];
  if (/^America\/(Anchorage|Juneau|Sitka|Nome|Yakutat|Metlakatla|Adak)$/.test(tz)) return "AK";
  return tz === "America/Indianapolis" ? "IN" : ZONES[tz] || "";
}
const api = { guessState, STATE_RATE, stateRate, P, STATES, poverty, premiumShare, eitc, benefits };
if (typeof module !== "undefined" && module.exports) module.exports = api;
else root.Benefits = api;
})(typeof window !== "undefined" ? window : globalThis);
