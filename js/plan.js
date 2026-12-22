/* UI glue for index.html: reads the planner form, runs TaxEngine, fills the plan. */
(function () {
"use strict";
const { R, COSTS, TRADES, IDEAS, NOT_DEDUCTIBLE, lineSavings, tradeCosts, bracketTip, vehicleBuy, bizCosts, compute, payPlan, strategies, fmtMoney: $, fmtPct: pct } = window.TaxEngine;
const n = v => (isFinite(v) ? +v : 0);
const el = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

const FIELDS = ["status","age","spouseAge","kids","otherDeps","stateRate","trade","revenue","k1099","sqft","sehi",
  "vMethod","vMiles","vBuy","vType","vUse",
  ...COSTS.flatMap(c => c.pctKey ? [c.k, c.pctKey] : [c.k]),
  "wages","w2k","withholding","covered","interest","qdiv","ltcg","stcg","unrealLoss","budget","hdhp","hsa",
  "salt","mortgage","charity","priorTax","priorHigh","bState","bPeople","bYoung","bJob"];
const EXAMPLE = { status:"single", age:34, spouseAge:"", kids:0, otherDeps:0, stateRate:4, trade:"general", revenue:70000, k1099:"", vMethod:"actual", vMiles:"", vBuy:"", vType:"light", vUse:"",
  cMarketing:300, cPhone:80, cPhonePct:50, cTravel:150, cMeals:200, cInsurance:100, cLease:400, cLeasePct:100, cOther:160,
  sqft:120, sehi:0, wages:45000, w2k:0, withholding:3600, covered:true, interest:400, qdiv:500, ltcg:1000,
  stcg:0, unrealLoss:1500, budget:6000, hdhp:"none", hsa:0, salt:4500, mortgage:0, charity:600, priorTax:12000, priorHigh:false, custom:[] };
const BLANK = Object.fromEntries(FIELDS.map(k => [k, ""]));
Object.assign(BLANK, { trade: "general", vMethod: "actual", vType: "light", status: "single", hdhp: "none", covered: false, priorHigh: false });
const KEY = "taxplan-2027";
el("bState").insertAdjacentHTML("beforeend", window.Benefits.STATES.map(([k, t]) => `<option value="${k}">${t}</option>`).join(""));
el("pState").innerHTML = el("bState").innerHTML;   // the same answer, asked in the planner too

el("trade").innerHTML = Object.entries(TRADES).map(([k, T]) => `<option value="${k}">${esc(T.t)}</option>`).join("");

/* One row per business cost: monthly amount, business % (or the fixed share), what counts a year. */
el("costlist").innerHTML = COSTS.map(c => `
  <div class="costs__row">
    <label class="costs__name" for="${c.k}">${esc(c.t)}<small>${esc(c.line)} · ${esc(c.rule)}</small></label>
    <input class="num" id="${c.k}" type="number" inputmode="numeric" min="0" step="10" placeholder="$ a month">
    ${c.pctKey ? `<input class="num" id="${c.pctKey}" type="number" inputmode="numeric" min="0" max="100" step="5" placeholder="100%" aria-label="${esc(c.t)}, business use %">` : `<span class="costs__fix">${Math.round(c.pct * 100)}%</span>`}
    <b class="num" id="${c.k}Y">$0</b>
  </div>`).join("") + `<div id="customlist"></div><div class="ideas" id="ideas"></div>`;
el("costlist").addEventListener("scroll", e => { const c = e.target; c.classList.toggle("is-end", c.scrollTop + c.clientHeight >= c.scrollHeight - 4); });

function read() {
  const I = {};
  for (const k of FIELDS) {
    const e = el(k);
    I[k] = e.type === "checkbox" ? e.checked : e.tagName === "SELECT" ? e.value : e.value === "" ? "" : +e.value;
  }
  I.custom = CUSTOM.map(c => ({ ...c }));
  I.units = { ...UNITS };
  I.expenses = bizCosts(I).total;
  return I;
}

/* Costs the user names: from an idea chip or their own. Each has a name, a monthly amount and a % that counts. */
let CUSTOM = [];
let GD = 0;       // guide step, saved so the guide opens where the user left it
let UNITS = {};   // per money box: "mo" or "yr", as the user picked in the guide
function renderCustom() {
  el("customlist").innerHTML = CUSTOM.map((c, i) => `
  <div class="costs__row" data-i="${i}">
    <span class="costs__name"><input class="costs__nm" data-f="name" value="${esc(c.name)}" aria-label="Cost name" placeholder="Name this cost"><small>${esc(c.line || "Line 27a")}${c.rule ? " · " + esc(c.rule) : ""}<button class="costs__x" type="button" data-del>Remove</button></small></span>
    <input class="num" data-f="mo" type="number" inputmode="numeric" min="0" step="10" placeholder="$ a month" value="${esc(c.mo ?? "")}" aria-label="${esc(c.name || "Cost")}, per month">
    <input class="num" data-f="pct" type="number" inputmode="numeric" min="0" max="100" step="5" placeholder="100%" value="${esc(c.pct ?? "")}" aria-label="${esc(c.name || "Cost")}, % that counts">
    <b class="num" data-y>$0</b>
  </div>`).join("");
}
el("costlist").addEventListener("input", e => {
  const row = e.target.closest("#customlist .costs__row"); if (!row) return;
  const c = CUSTOM[+row.dataset.i], f = e.target.dataset.f;
  c[f] = f === "name" ? e.target.value : e.target.value === "" ? "" : +e.target.value;
});
el("costlist").addEventListener("click", e => {
  const del = e.target.closest("[data-del]");
  if (del) { CUSTOM.splice(+del.closest(".costs__row").dataset.i, 1); renderCustom(); isExample = false; render(); return; }
  const chip = e.target.closest("[data-idea]"); if (!chip) return;
  const [g, j] = chip.dataset.idea.split(":"), idea = (g === "no" ? NOT_DEDUCTIBLE : IDEAS[g])[+j];
  if (idea[3]) { const inp = el(idea[3]); inp.scrollIntoView({ block: "nearest" }); inp.focus(); return; }
  CUSTOM.push({ name: idea[0], mo: "", pct: idea[1], rule: idea[2], ...(g === "no" ? { line: "Not deductible" } : {}) });
  renderCustom(); isExample = false; render();
  const rows = el("customlist").querySelectorAll(".costs__row"), inp = rows[rows.length - 1].querySelector('[data-f="mo"]');
  inp.scrollIntoView({ block: "nearest" }); inp.focus();
});
let ideasFor = null;
function renderIdeas(trade) {
  if (ideasFor === trade) return; ideasFor = trade;
  const chips = (g, list, cls = "") => list.map((i, j) => `<button class="chip${cls}" type="button" data-idea="${g}:${j}" title="${esc(i[2])}">+ ${esc(i[0])}${i[1] < 100 ? ` (${i[1]}%)` : ""}</button>`).join("");
  el("ideas").innerHTML =
    (trade !== "general" && IDEAS[trade] ? `<h4>Write-off ideas: ${esc(TRADES[trade].t)}</h4>` + chips(trade, IDEAS[trade]) : "") +
    `<h4>Write-off ideas for any business</h4>` + chips("general", IDEAS.general) +
    `<h4>Often claimed, does not count</h4>` + chips("no", NOT_DEDUCTIBLE, " chip--no");
}
function write(V) {
  for (const k of FIELDS) { const e = el(k); if (e.type === "checkbox") e.checked = !!V[k]; else if (e.tagName === "SELECT") e.value = V[k] || e.options[0].value; else e.value = V[k] ?? ""; }
  CUSTOM = Array.isArray(V.custom) ? V.custom.map(c => ({ ...c })) : [];
  UNITS = {};
  if (V.units && typeof V.units === "object") for (const [k, u] of Object.entries(V.units)) if (FIELDS.includes(k) && (u === "mo" || u === "yr")) UNITS[k] = u;
  renderCustom();
}

/* The four calendar quarters of 2027, each with its payments and its jobs. */
function quarters(I, B, P, S, monthly) {
  const q = P.est > 0 ? $(P.qtr) : "$0";
  const find = re => S.find(s => re.test(s.t));
  const retire = find(/Solo 401|Traditional IRA/), hsa = find(/HSA/), loss = find(/losing/), home = find(/home office/),
        scorp = find(/S-corp/), bunch = find(/Bunch/), zero = find(/0% capital/);
  const pctBiz = B.profit > 0 && n(I.revenue) > 0 ? (B.total - compute({ ...I, revenue: 0, expenses: 0 }).total) / n(I.revenue) : 0;
  const Q = [
    { name: "Q1", range: "January to March", link: ["https://www.irs.gov/forms-pubs/about-form-1099-nec", "Get Form 1099-NEC"], pay: "No 2027 payment due", payNote: "Jan 15 is your last 2026 estimate", jobs: [
      ["Jan", "Open a bank account used only for the business"],
      ["Jan", B.profit > 0 ? `Move ${pct(Math.ceil(pctBiz * 100) / 100)} of every business payment into tax savings` : "Start a tax savings account"],
      ["Feb 1", "Send 1099-NEC forms to contractors paid $2,000 or more in 2026"],
      ...(scorp ? [["Mar 15", "Decide on an S-corp election with your CPA"]] : []),
      ...(hsa ? [["Mar", "Set up monthly HSA deposits"]] : []),
    ]},
    { name: "Q2", range: "April to June", link: ["https://www.irs.gov/payments/direct-pay", "Pay with IRS Direct Pay"], pay: P.est > 0 ? `${q} + ${q}` : "$0", payNote: "Due Apr 15 and Jun 15", jobs: [
      ["Apr 15", "File your 2026 return and pay the first 2027 estimate"],
      ["Apr 15", "Last day for 2026 IRA and HSA money"],
      ...(retire ? [["May", `Start ${$(n(I.budget) / 8)} a month toward retirement`]] : []),
      ["Jun 15", "Update this plan with real January to May totals, then pay"],
    ]},
    { name: "Q3", range: "July to September", link: ["https://www.irs.gov/forms-pubs/about-form-w-4", "Get Form W-4"], pay: P.est > 0 ? q : "$0", payNote: "Due Sep 15", jobs: [
      ["Jul", `Check tax savings holds ${$(Math.max(0, monthly * 6 - (P.est > 0 ? 2 * P.qtr : 0)))} by now, after two estimates`],
      ...(home ? [["Aug", "Measure and photograph your home office"]] : []),
      ["Sep 15", "Pay the third estimate, or raise withholding with a new W-4"],
    ]},
    { name: "Q4", range: "October to December", link: ["https://www.irs.gov/forms-pubs/about-form-1040-es", "Get Form 1040-ES"], pay: P.est > 0 ? q : "$0", payNote: "Due Jan 18, 2028", jobs: [
      ...(retire ? [["Dec 31", retire.t.replace(/^Put (\$[\d,]+) into a (.*)$/, "Open your $2 and finish the $1")]] : []),
      ...(loss ? [["Dec 31", "Sell losing investments, then wait 31 days to rebuy"]] : []),
      ...(zero ? [["Dec", "Sell long-term winners inside the 0% band"]] : []),
      ...(bunch ? [["Dec", "Give two years of donations at once"]] : []),
      ["Dec 31", "Pay deductible business costs you already need"],
      ["Jan 18", "Pay the last 2027 estimate"],
    ]},
  ];
  return Q;
}

let isExample = true;
/* Defaults and drafts. Every edit is saved at once in this browser; nothing here leaves the device. */
let GUESS = "";   // home state, only when the time zone sits in one state
try { GUESS = window.Benefits.guessState(Intl.DateTimeFormat().resolvedOptions().timeZone); } catch (e) {}
let stateSet = false;   // true once the user picks a state
let rateAuto = true;    // the state tax rate is ours (from the state, or the example's), not typed
const BEN_KEYS = ["bState", "bPeople", "bYoung", "bJob"];
const benNow = () => { const I = read(); return Object.fromEntries(BEN_KEYS.map(k => [k, I[k]])); };
// nothing typed yet: every box still at its blank default (the state and the rate it brings don't count)
const isBlank = (I, auto = rateAuto) => !(I.custom || []).length && FIELDS.every(k => k === "bState" || (k === "stateRate" && auto) || (I[k] || "") === (BLANK[k] || ""));
/* A blank rate means 0% and hides real tax, so the state fills in a typical one. A typed rate is never touched. */
function fillRate() {
  const box = el("stateRate");
  if (box.value !== "" && !rateAuto) return;
  box.value = window.Benefits.stateRate(el("bState").value); rateAuto = true;
}
function pickState(st) { el("bState").value = st; stateSet = true; fillRate(); }
function startBlank(keep) { write({ ...BLANK, ...keep }); rateAuto = true; fillRate(); }
function rateHint() {
  const st = el("bState").value, v = el("stateRate").value;
  if (!st) return v === "" ? "Blank counts as 0%. Pick your state to fill it in." : "";
  const r = window.Benefits.stateRate(st), name = el("bState").selectedOptions[0].textContent;
  if (v !== "" && +v !== r) return `Your own rate. ${r}% is typical for ${name}.`;
  const t = !(st in window.Benefits.STATE_RATE) ? `${name} has no tax on wages or business profit.`
    : `Typical for ${name} at $60,000 of income. More income often means a higher rate. City or county tax is extra.`;
  return v === "" ? `Blank counts as 0%. ${r}% is typical for ${name}.` : t;
}
let saveWarned = false, savedAt = Date.now(), savedAs = null;   // the time moves only when a number does
function save(I) {
  const as = JSON.stringify(I);
  if (savedAs !== null && as !== savedAs) savedAt = Date.now();
  savedAs = as;
  try { localStorage.setItem(KEY, JSON.stringify({ v: 2, at: savedAt, I, isExample, stateSet, rateAuto, gd: GD === 3 ? 0 : GD })); }
  catch (e) { if (!saveWarned && !isExample) { saveWarned = true; say("This browser blocks saving. Use Save plan file to keep your numbers."); } }
}
function ago(ms) {
  const m = Math.round(ms / 60000), f = (x, u) => `${x} ${u}${x === 1 ? "" : "s"} ago`;
  return m < 1 ? "just now" : m < 60 ? f(m, "minute") : m < 1440 ? f(Math.round(m / 60), "hour") : f(Math.round(m / 1440), "day");
}
/* One small bar at the foot of the screen: a restored plan, or the way back from a wipe. */
let noteActs = [];
function note(text, acts) {
  noteActs = acts;
  el("noteText").textContent = text;
  el("noteActs").innerHTML = acts.map((a, i) => `<button class="link" type="button" data-note="${i}">${esc(a[0])}</button>`).join("");
  el("note").hidden = false;
}
const noteOff = () => { el("note").hidden = true; };
el("note").addEventListener("click", e => {
  const b = e.target.closest("[data-note]"); if (!b) return;
  noteOff();
  if (b.dataset.note !== "x") noteActs[+b.dataset.note][1]();
});
const snap = () => ({ I: read(), isExample, stateSet, rateAuto });
function putBack(s) {
  write({ ...BLANK, ...s.I }); isExample = s.isExample; stateSet = s.stateSet; rateAuto = s.rateAuto; render();
}
// call after a change that replaced the user's own numbers
function offerUndo(before, text) {
  if (before.isExample || isBlank(before.I)) return noteOff();
  note(text, [["Undo", () => { putBack(before); say("Your numbers are back."); }]]);
}
function loadExample() { write({ ...BLANK, ...EXAMPLE, bState: GUESS }); stateSet = false; rateAuto = true; isExample = true; GD = 0; render(); }
function startOver() { const s = snap(); loadExample(); offerUndo(s, "Started over with the example."); }
/* Federal benefits by income. Rows the user opened stay open when a number changes. */
const BEN = { yes: "Within the limit", maybe: "Check locally", no: "Over the limit", na: "Not for your home" };
function renderBenefits(I, B) {
  const N = window.Benefits.benefits(I, B), open = [...document.querySelectorAll("#benlist details[open]")].map(d => d.dataset.k);
  el("bPeople").placeholder = N.people;
  const empty = !N.gross;
  el("benSum").textContent = empty ? "Add your income in the planner first. With no income typed in, most programs look open to you."
    : `Income before tax is about ${$(N.gross / 12)} a month for ${N.people} ${N.people === 1 ? "person" : "people"}, or ${Math.round(N.pct)}% of the federal poverty line after adjustments. You look within the limit for ${N.within} of ${N.rows.length} programs.`;
  el("benlist").innerHTML = N.rows.map(r => `<details data-k="${r.k}" data-s="${empty ? "maybe" : r.s}"${open.includes(r.k) ? " open" : ""}><summary><b>${esc(r.t)}</b><span class="ben__s">${r.k === "eitc" && r.s === "no" ? "Not this year" : empty && r.s !== "na" ? "Add income" : BEN[r.s]}</span></summary><div class="ben__more"><p><strong>${esc(r.sum)}</strong></p><p>${esc(r.more)}</p><p><a class="link" href="${r.link[0]}" target="_blank" rel="noopener">${esc(r.link[1])}</a></p></div></details>`).join("");
}
for (const t of ["input", "change"]) el("benIn").addEventListener(t, e => { if (e.target.id === "bState") pickState(e.target.value); noteOff(); render(); });

function render() {
  const I = read();
  el("spouseRow").hidden = I.status !== "mfj";
  save(I);
  el("pState").value = I.bState;
  const guessed = !stateSet && !!GUESS && I.bState === GUESS, sets = stateSet && rateAuto && I.bState && I.stateRate !== "";
  el("bStateHint").hidden = !guessed && !sets;
  el("bStateHint").textContent = guessed ? "Picked from your time zone" : `Your plan now uses ${I.stateRate}% state tax`;
  document.querySelectorAll("[data-rate-hint]").forEach(e => { e.textContent = rateHint(); });
  const B = compute(I), P = payPlan(I, B), S = strategies(I, B), C = bizCosts(I);
  for (const l of C.lines) if (!l.custom) el(l.k + "Y").textContent = $(l.counts);
  el("customlist").querySelectorAll(".costs__row").forEach(r => { const l = C.lines.find(x => x.k === "x" + r.dataset.i); r.querySelector("[data-y]").textContent = $(l ? l.counts : 0); });
  renderIdeas(I.trade || "general");
  // write-offs, line by line
  const LS = lineSavings(I, B, C).filter(l => l.year > 0).sort((a, b) => b.counts - a.counts || b.year - a.year);
  const rev = n(I.revenue), allSave = C.total > 0 && B.profit + C.total > 0 ? compute(I, { extraExp: -C.total }).total - B.total : 0;
  el("woTotal").textContent = $(C.total);
  el("woPct").textContent = rev > 0 ? pct(C.total / rev) : "0%";
  el("woSave").textContent = $(allSave);
  el("wotable").innerHTML = LS.length ? `<thead><tr><th>Cost</th><th class="wo__opt">Spent</th><th class="wo__mid">Counts</th><th>Write-off</th><th>Tax saved</th><th class="wo__opt">Of money in</th></tr></thead><tbody>${
    LS.map(l => `<tr${l.share === 0 ? ' class="zero"' : ""}><td>${esc(l.t)}<small>${esc(l.line)}</small></td><td class="wo__opt">${$(l.year)}</td><td class="wo__mid">${Math.round(l.share * 100)}%</td><td>${$(l.counts)}</td><td>${$(l.save)}</td><td class="wo__opt">${rev > 0 ? pct(l.counts / rev) : "–"}</td></tr>`).join("")
  }</tbody><tfoot><tr><td>Total</td><td class="wo__opt">${$(C.spent)}</td><td class="wo__mid">${C.spent > 0 ? Math.round(100 * C.total / C.spent) + "%" : "–"}</td><td>${$(C.total)}</td><td>${$(allSave)}</td><td class="wo__opt">${rev > 0 ? pct(C.total / rev) : "–"}</td></tr></tfoot>`
    : `<tbody><tr><td>Add costs on the Costs tab to see what each one saves.</td></tr></tbody>`;
  renderBenefits(I, B);
  summary = [`2027 write-offs (estimate, not tax advice)`, `Money in: ${$(rev)}`,
    ...LS.map(l => `${l.t} (${l.line}): spent ${$(l.year)}, ${Math.round(l.share * 100)}% counts = ${$(l.counts)}, saves about ${$(l.save)}`),
    `Total write-offs: ${$(C.total)} (${rev > 0 ? pct(C.total / rev) : "0%"} of money in)`, `Tax saved by these costs: ${$(allSave)}`].join("\n");
  el("costTotal").textContent = $(C.total);
  const car = C.lines.find(l => l.k === "cCar"), miles = I.vMethod === "miles";
  el("cCar").disabled = el("cCarPct").disabled = miles;
  el("cCar").closest(".costs__row").querySelector("small").textContent = `${car.line} · ${miles ? car.rule + " (Vehicle tab)" : COSTS.find(c => c.k === "cCar").rule}`;
  const tip = bracketTip(I, B);
  el("costTip").textContent = tip ? `${tip.lead} ${tip.tip}` : "Add money in on the Business tab to see what each cost saves.";
  el("tradeTip").textContent = (TRADES[I.trade] || TRADES.general).tip;
  const k = n(I.k1099), kn = el("k1099Note");
  kn.hidden = !(k > 0);
  kn.textContent = k > n(I.revenue) + 1
    ? `Your 1099-K total is ${$(k - n(I.revenue))} more than your money in. The IRS matches these forms, so either add the missing income or keep records of what the gap is: refunds, platform fees, tips, sales tax or personal payments.`
    : "Report all your income, not only what is on the 1099-K. Cash, checks and app payments under the $20,000 form threshold still count.";
  const V = vehicleBuy(I);
  if (V) {
    const s = B.profit > 0 && V.ded > 0 ? B.total - compute(I, { extraExp: Math.min(V.ded, B.profit) }).total : 0;
    el("vehDed").textContent = $(V.ded);
    el("vehSave").textContent = `Saves about ${$(s)} in tax on a ${$(V.price)} purchase. ${V.why}`;
  } else {
    el("vehDed").textContent = "$0";
    el("vehSave").textContent = miles && n(I.vMiles) > 0 ? `Standard mileage: ${$(n(I.vMiles) * R.veh.mileRate)} this year, in the Costs tab.` : "Enter a price to see the write-off.";
  }
  const owe = Math.max(0, B.total - P.wh), monthly = owe / 12;

  // the window's four figures
  el("sTotal").textContent = $(B.total);
  el("sTotalSub").textContent = `${$(B.fed)} federal, ${$(B.state)} state`;
  el("sOwe").textContent = B.total - P.wh < 0 ? $(B.total - P.wh) : $(owe);
  el("sOweSub").textContent = B.total - P.wh < 0 ? "A refund" : `After ${$(P.wh)} withheld`;
  el("sMonth").textContent = $(monthly);
  el("sMonthSub").textContent = "Into a tax savings account";
  el("sQtr").textContent = P.est > 0 ? $(P.qtr) : "$0";
  el("sQtrSub").textContent = P.method;
  const due = [["Apr 15", "2027"], ["Jun 15", "2027"], ["Sep 15", "2027"], ["Jan 18", "2028"]];
  el("paylist").innerHTML = due.map(d => `<li><span class="muted">${d[0]}, ${d[1]}</span><b>${P.est > 0 ? $(P.qtr) : "$0"}</b></li>`).join("");
  const money = S.filter(s => s.save > 0 && !s.unit);
  const top = money[0];
  el("topT").textContent = top ? top.t : "Add business numbers to see your moves";
  el("topS").textContent = top ? $(top.save) : "–";

  // the hero window mirrors the plan
  document.querySelectorAll('[data-h="total"]').forEach(e => e.textContent = $(B.total));
  const STATUS = { single: "Single", mfj: "Married, joint", hoh: "Head of household", mfs: "Married, separate" };
  const H = { rev: $(n(I.revenue)), costs: $(C.total), wages: $(n(I.wages)), budget: $(n(I.budget)), who: `${STATUS[I.status] || "Single"}, ${n(I.stateRate)}% state tax` };
  for (const [k, v] of Object.entries(H)) document.querySelectorAll(`[data-h="${k}"]`).forEach(e => e.textContent = v);
  // the hero's split bar: income tax, self-employment tax, state
  const st = Math.max(0, n(B.state)), se = Math.max(0, n(B.seTax)), inc = Math.max(0, B.total - st - se);
  for (const [k, v] of Object.entries({ inc, se, st, monthly })) document.querySelectorAll(`[data-h="${k}"]`).forEach(e => e.textContent = $(v));
  for (const [k, v] of Object.entries({ inc, se, st })) document.querySelectorAll(`[data-w="${k}"]`).forEach(e => { e.style.flexGrow = B.total > 0 ? v / B.total * 100 : 1; });
  document.querySelectorAll('[data-h="q"]').forEach(e => e.textContent = P.est > 0 ? $(P.qtr) : "$0");
  document.querySelectorAll('[data-h="top"]').forEach(e => e.textContent = top ? top.t : "Add your business numbers");
  document.querySelectorAll('[data-h="topsave"]').forEach(e => e.textContent = top ? $(top.save) : "–");

  // quarters
  el("qgrid").innerHTML = quarters(I, B, P, S, monthly).map(Q => `
    <article class="qcard ui span-3">
      <div class="qcard__head"><span>${Q.range}</span><h3>${Q.name} tax plan</h3></div>
      <div class="qcard__pay"><span class="t-label muted">Federal estimate</span><b>${Q.pay}</b><span class="t-small muted">${Q.payNote}</span></div>
      <ul>${Q.jobs.map(j => `<li><span>${esc(j[0])}</span>${esc(j[1])}</li>`).join("")}</ul>
      <a class="link qcard__link" href="${Q.link[0]}" target="_blank" rel="noopener">${Q.link[1]}</a>
    </article>`).join("");

  // ranked moves
  const maxSave = Math.max(1, ...S.map(s => s.save));
  el("movelist").innerHTML = S.slice(0, 6).map(s => `
    <li><span>${esc(s.t)}</span><b>${s.save > 0 ? $(s.save) + (s.unit ? " " + s.unit : "") : esc(s.unit || "")}</b>
    <span class="bar" aria-hidden="true"><i style="width:${Math.round(100 * Math.max(0, s.save) / maxSave)}%"></i></span>
    <small>${esc(s.when)}</small></li>`).join("");

  // breakdown
  const rows = [
    ["Wages", "W-2", n(I.wages)],
    ["Business profit", `Schedule C: ${$(I.revenue)} in, ${$(C.total)} costs`, B.profit],
    ["Interest, dividends, gains", "Schedule B, D", n(I.interest) + n(I.qdiv) + B.capInc],
    ["Adjustments: half of SE tax, health, HSA", "Schedule 1", -(B.halfSE + B.sehiDed + B.hsaDed)],
    [B.useItem ? "Itemized deductions" : "Standard deduction", B.useItem ? "Schedule A" : "Form 1040", -(B.deduction + B.charityStd + B.senior)],
    ["Business income deduction", "Form 8995", -B.qbiDed],
    ["Taxable income", "Form 1040", B.taxable, 1],
    [`Income tax, top rate ${pct(B.bracket)}`, "Form 1040", B.incomeTax - B.credApplied - B.refundable],
    ["Self-employment tax", "Schedule SE", B.seTax],
    ...(B.addlMed + B.niit ? [["Medicare and investment surtax", "8959, 8960", B.addlMed + B.niit]] : []),
    [`State tax at ${n(I.stateRate)}%`, "State return", B.state],
    ["Total 2027 tax", "", B.total, 1],
  ];
  el("baseline").innerHTML = rows.map(r => `<li${r[3] ? ' class="is-total"' : ""}><span class="rows__name">${esc(r[0])}<small>${esc(r[1])}</small></span><span class="rows__value num">${$(r[2])}</span></li>`).join("");
}

// the file pickers sit in the form too: picking a file is not an edit
for (const t of ["input", "change"]) el("f").addEventListener(t, e => { if (e.target.type === "file") return;
  if (e.target.id === "stateRate") rateAuto = false; else if (e.target.id === "pState") pickState(e.target.value);
  isExample = false; noteOff(); render(); });
el("btnExample").addEventListener("click", () => { const s = snap(); loadExample(); offerUndo(s, "Example loaded over your numbers."); });
el("btnTrade").addEventListener("click", () => {
  const s = snap(), T = tradeCosts(el("trade").value, el("revenue").value);
  for (const [k, v] of Object.entries(T)) { const e = el(k); if (e) e.value = v; }
  isExample = false; render();
  offerUndo(s, "Typical costs filled in over yours.");
  el("tb-cost").click();
});
let summary = "";
el("btnCopy").addEventListener("click", async () => {
  const b = el("btnCopy");
  try { await navigator.clipboard.writeText(summary); b.textContent = "Copied"; } catch (e) { b.textContent = "Copy is blocked here"; }
  setTimeout(() => { b.textContent = "Copy the summary"; }, 1600);
});
el("btnClear").addEventListener("click", () => {
  const s = snap(); startBlank({ bState: GUESS }); stateSet = false; isExample = false; GD = 0; render();
  offerUndo(s, "All numbers cleared.");
});
/* ---------- Import a bank or card statement (CSV), read on this device ---------- */
const TI = window.TaxImport;
const CATS = [["revenue", "Money in (income)"], ...COSTS.map(c => [c.k, c.t]), ["skip", "Skip: personal or transfer"]];
let IMP = { files: [], txns: [], errors: [] };
const say = (m) => { el("toolMsg").textContent = m; };
const fmtDate = d => d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

function openImport() { el("fileCsv").value = ""; el("fileCsv").click(); }
el("btnImport").addEventListener("click", openImport);
el("btnImport2").addEventListener("click", openImport);
el("fileCsv").addEventListener("change", async e => {
  const files = [...e.target.files]; if (!files.length) return;
  IMP.files = await Promise.all(files.map(f => f.text().then(text => ({ name: f.name, text }))));
  el("impFlip").checked = false; el("impShow").value = "all";
  loadImport();
  if (!IMP.txns.length) { say(IMP.errors[0] || "No transactions found in that file."); return; }
  el("imp").showModal();
});
function loadImport() {
  IMP.txns = []; IMP.errors = [];
  for (const f of IMP.files) {
    const R = TI.toTransactions(f.text, el("impFlip").checked);
    if (R.error) { IMP.errors.push(`${f.name}: ${R.error}`); continue; }
    for (const t of R.txns) IMP.txns.push({ ...t, ...TI.categorize(t.desc, t.dir), m: TI.merchant(t.desc), file: f.name });
  }
  IMP.txns.sort((a, b) => a.date - b.date);
  IMP.months = TI.monthsCovered(IMP.txns);
  const lo = IMP.txns[0], hi = IMP.txns[IMP.txns.length - 1];
  el("impMeta").textContent = IMP.txns.length
    ? `${IMP.txns.length} lines from ${IMP.files.length} file${IMP.files.length > 1 ? "s" : ""}, ${fmtDate(lo.date)} to ${fmtDate(hi.date)} (about ${IMP.months} months). Amounts are scaled to a full year. Pick what each line counts as; changing one changes every line from the same place.${IMP.errors.length ? " Skipped: " + IMP.errors.join("; ") : ""}`
    : "";
  drawImport();
}
function drawImport() {
  const show = el("impShow").value;
  el("impRows").innerHTML = IMP.txns.map((t, i) => {
    if (show === "check" && !(t.check || !t.key)) return "";
    if ((show === "in" || show === "out") && t.dir !== show) return "";
    const opts = (t.key ? "" : `<option value="" selected>Pick one (not counted)</option>`) +
      CATS.map(([k, label]) => `<option value="${k}"${k === t.key ? " selected" : ""}>${esc(label)}</option>`).join("");
    return `<tr data-i="${i}"${t.check || !t.key ? ' class="is-check"' : ""}><td>${fmtDate(t.date)}</td><td>${esc(t.desc)}</td><td class="${t.dir}">${t.dir === "in" ? "+" : "−"}${$(t.amt).replace("−", "")}</td><td><select aria-label="${esc(t.desc)} counts as">${opts}</select></td></tr>`;
  }).join("") || `<tr><td colspan="4">Nothing to show here.</td></tr>`;
  sumImport();
}
function sumImport() {
  const S = TI.summarize(IMP.txns, IMP.months);
  const keys = Object.keys(S.monthly).filter(k => S.monthly[k] > 0);
  const costMo = keys.reduce((a, k) => a + S.monthly[k], 0);
  const todo = IMP.txns.filter(t => !t.key).length, look = IMP.txns.filter(t => t.check && t.key && t.key !== "skip").length;
  el("impCheck").textContent = todo ? `${todo} line${todo > 1 ? "s" : ""} need a category. ` + (look ? `${look} more ${look > 1 ? "are" : "is"} often personal: check ${look > 1 ? "them" : "it"}.` : "")
    : look ? `${look} line${look > 1 ? "s are" : " is"} often personal: check ${look > 1 ? "them" : "it"}.` : "Every line is sorted.";
  el("impSum").innerHTML = (S.revenueYear > 0 ? `Adds <b>${$(S.revenueYear)}</b> a year of money in and` : "No money in found, so your income stays as typed. Adds") + ` <b>${$(costMo)}</b> a month of costs across ${keys.length} cost line${keys.length === 1 ? "" : "s"}.` +
    (S.taxPaidYear > 0 ? ` Tax payments found (about ${$(S.taxPaidYear)} a year) are left out.` : "");
  IMP.S = S;
}
el("impRows").addEventListener("change", e => {
  const tr = e.target.closest("tr[data-i]"); if (!tr) return;
  const t = IMP.txns[+tr.dataset.i]; t.key = e.target.value; t.manual = true; t.check = false;
  // the same choice for every other line from the same place, unless picked by hand
  for (const o of IMP.txns) if (o !== t && !o.manual && o.m && o.m === t.m && o.dir === t.dir) { o.key = t.key; o.check = false; }
  drawImport();
});
el("impShow").addEventListener("change", drawImport);
el("impFlip").addEventListener("change", loadImport);
el("impCancel").addEventListener("click", () => el("imp").close());
el("impApply").addEventListener("click", () => {
  const S = IMP.S; if (!S) return;
  const before = snap();
  if (isExample) startBlank(benNow());   // the example's wages and savings are not the user's
  if (S.revenueYear > 0) el("revenue").value = S.revenueYear;
  for (const c of COSTS) {
    if (S.monthly[c.k] > 0) el(c.k).value = S.monthly[c.k];
    else if (el("impReplace").checked) el(c.k).value = "";
  }
  if (S.monthly.cCar > 0 && el("vMethod").value === "miles") { el("vMethod").value = "actual"; }
  el("imp").close();
  isExample = false; render();
  el("tb-cost").click();
  el("planner").scrollIntoView({ behavior: "smooth" });
  offerUndo(before, "Statement added to your plan.");
  say(`Added from your statement: ${$(S.revenueYear)} a year in, costs on ${Object.keys(S.monthly).length} lines. Check the business-use % for phone, car and leases.`);
});

/* ---------- 3-step guide: income, expenses, deductions, then the plan ---------- */
// Every money box has a base (how the planner stores it: "mo" for costs, "yr" for the rest)
// and a unit the user picks. The box shows the amount in their unit and saves it in the base.
const r2 = v => Math.round(v * 100) / 100;
const conv = (v, from, to) => from === to ? v : to === "yr" ? v * 12 : v / 12;
let gdOrder = null, gdBefore = null, gdFill = null;
const GSTEPS = [
  { h: "What do you expect to make in 2027?", lead: "A rough guess is fine. Pick a month or a year, whichever is easier." },
  { h: "Add your business expenses", lead: "Type what you spend. Pick a month or a year on each line. Only the part used for work counts." },
  { h: "Add your deductions", lead: "These cut your tax on top of business expenses. Skip any that don't fit you." },
  { h: "Your 2027 plan", lead: "Here is what you owe and what to set aside. Change anything with Back." },
];
function unitSel(key, base) {
  const u = UNITS[key] || base;
  return `<select data-u="${key}" data-base="${base}" aria-label="per month or per year"><option value="mo"${u === "mo" ? " selected" : ""}>a month</option><option value="yr"${u === "yr" ? " selected" : ""}>a year</option></select>`;
}
function moneyRow(k, label, hint, base, extra = "") {
  const u = UNITS[k] || base, raw = el(k).value, shown = raw === "" ? "" : r2(conv(+raw, base, u));
  return `<div class="gd__row"><label for="g_${k}">${esc(label)}${hint ? `<small>${esc(hint)}</small>` : ""}</label>
    <div class="gd__amt"><input class="num" id="g_${k}" data-k="${k}" data-base="${base}" type="number" inputmode="decimal" min="0" step="any" placeholder="$0" value="${shown}"${el(k).disabled ? " disabled" : ""}>${unitSel(k, base)}</div>${extra || "<span></span>"}</div>`;
}
function plainRow(k, label, hint, attrs = "") {
  const e = el(k);
  const ctl = e.tagName === "SELECT"
    ? `<select id="g_${k}" data-k="${k}">${[...e.options].map(o => `<option value="${esc(o.value)}"${o.value === e.value ? " selected" : ""}>${esc(o.textContent)}</option>`).join("")}</select>`
    : `<input class="num" id="g_${k}" data-k="${k}" type="number" inputmode="decimal" min="0" ${attrs} value="${esc(e.value)}">`;
  return `<div class="gd__row"><label for="g_${k}">${esc(label)}${hint ? `<small>${esc(hint)}</small>` : ""}</label>${ctl}<span></span></div>`;
}
function pctBox(c) {
  if (!c.pctKey) return `<span class="gd__pct" title="Share that counts, set by IRS rules">${Math.round(c.pct * 100)}%</span>`;
  return `<input class="num" id="g_${c.pctKey}" data-k="${c.pctKey}" type="number" inputmode="numeric" min="0" max="100" step="5" placeholder="100%" value="${esc(el(c.pctKey).value)}" aria-label="${esc(c.t)}, % used for work">`;
}
function gdBody() {
  const trade = el("trade").value;
  if (GD === 0) return `
    ${plainRow("trade", "Your kind of work", "Sets typical costs and write-off tips.")}
    ${moneyRow("revenue", "Money in from customers", "All sales and client payments, before any costs.", "yr")}
    ${plainRow("status", "Filing status", "")}
    ${plainRow("bState", "State you live in", "Fills in a typical state tax rate.")}
    ${plainRow("stateRate", "State income tax rate, %", rateHint() || " ", 'max="15" step="0.1"').replace("<small>", "<small data-rate-hint>")}
    <h3>Other income, if any</h3>
    ${moneyRow("wages", "Pay from a W-2 job", "Box 1 of your W-2. Leave blank if none.", "yr")}
    ${moneyRow("withholding", "Tax taken out of that pay", "Box 2 of your W-2.", "yr")}`;
  if (GD === 1) {
    if (!gdOrder) {   // the costs typical for this work first, then any already filled, then the rest
      const mix = (TRADES[trade] || {}).mix || {};
      const rank = c => c.k in mix ? 0 : n(el(c.k).value) > 0 ? 1 : 2;
      gdOrder = COSTS.map((c, i) => [c, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || (mix[b[0].k] || 0) - (mix[a[0].k] || 0) || a[1] - b[1]).map(x => x[0]);
    }
    return `<div class="gd__tools"><button class="btn btn--secondary" type="button" data-gd="fill">Fill typical costs for my work</button>${gdFill ? '<button class="link" type="button" data-gd="unfill">Undo the fill</button>' : ""}<button class="link" type="button" data-gd="import">Import a bank or card statement</button></div>
      <h3>Costs, with the % used for work</h3>` +
      gdOrder.map(c => moneyRow(c.k, c.t, c.k === "cCar" && el("vMethod").value === "miles" ? "Using the mileage rate, set in the Vehicle tab." : `${c.rule}. ${c.line}.`, "mo", pctBox(c))).join("") +
      `<h3>Your own costs</h3>` +
      CUSTOM.map((c, i) => {
        const u = c.unit || "mo", shown = c.mo === "" || c.mo == null ? "" : r2(conv(+c.mo, "mo", u));
        return `<div class="gd__row" data-ci="${i}"><span class="gd__nm"><input data-cf="name" value="${esc(c.name)}" placeholder="Name this cost" aria-label="Cost name"><button class="gd__x" type="button" data-gd="del">Remove</button></span>
          <div class="gd__amt"><input class="num" data-cf="mo" type="number" inputmode="decimal" min="0" step="any" placeholder="$0" value="${shown}" aria-label="${esc(c.name || "Cost")} amount"><select data-cf="unit" aria-label="per month or per year"><option value="mo"${u === "mo" ? " selected" : ""}>a month</option><option value="yr"${u === "yr" ? " selected" : ""}>a year</option></select></div>
          <input class="num" data-cf="pct" type="number" inputmode="numeric" min="0" max="100" step="5" placeholder="100%" value="${esc(c.pct ?? "")}" aria-label="${esc(c.name || "Cost")}, % that counts"></div>`;
      }).join("") +
      `<div class="gd__tools"><button class="link" type="button" data-gd="add">+ Add my own cost</button></div>`;
  }
  if (GD === 2) return `
    <h3>Business deductions</h3>
    ${plainRow("sqft", "Home office, square feet", "Space used only and often for work. $5 a sq ft, up to 300.", 'step="10"')}
    ${moneyRow("sehi", "Health insurance you pay for", "Your own plan, not one through a job.", "yr")}
    ${moneyRow("budget", "Retirement savings you plan", "Solo 401(k), SEP or IRA. The plan picks the best account.", "yr")}
    ${plainRow("hdhp", "On an HSA-eligible health plan?", "")}
    ${moneyRow("hsa", "HSA money you plan to add", "Only with an HSA-eligible plan.", "yr")}
    <h3>Personal deductions</h3>
    ${moneyRow("charity", "Cash gifts to charity", "Counts even if you don't itemize, up to $1,000.", "yr")}
    ${moneyRow("mortgage", "Mortgage interest", "From Form 1098.", "yr")}
    ${moneyRow("salt", "State, local and property taxes", "", "yr")}
    <h3>For safe quarterly payments</h3>
    ${moneyRow("priorTax", "Your 2026 federal tax total", "Form 1040 line 24. Leave blank if you don't know.", "yr")}`;
  const I = read(), B = compute(I), C = bizCosts(I);
  const ded = B.halfSE + B.sehiDed + B.plan + B.hsaDed + B.iraDed + B.deduction + B.qbiDed;
  const k = (label, v, lead) => `<div${lead ? ' class="is-lead"' : ""}><span>${esc(label)}</span><b>${v}</b></div>`;
  return `<div class="gd__kpis">
    ${k("2027 tax, federal and state", el("sTotal").textContent, true)}
    ${k("Set aside each month", el("sMonth").textContent)}
    ${k("Money in", $(n(I.revenue)))}
    ${k("Business expenses that count", $(C.total))}
    ${k("Business profit", $(B.profit))}
    ${k("All deductions, standard one too", $(ded))}
    </div><p class="t-small muted">${esc(el("sQtrSub").textContent ? "Each quarterly payment: " + el("sQtr").textContent + ". " : "")}The full plan shows four payment dates, the moves that cut the bill and every write-off line by line.</p>
    <p class="t-small">Questions about your strategy? Email <a href="mailto:Jimmyvu@gmail.com?subject=Question%20about%20my%202027%20tax%20strategy">Jimmyvu@gmail.com</a> or call <a href="tel:+13466729523">(346) 672-9523</a>.</p>`;
}
function gdSum() {
  const I = read(), C = bizCosts(I);
  el("gdSum").innerHTML = GD === 0 ? (n(I.revenue) ? `Money in: <b>${$(n(I.revenue))}</b> a year, <b>${$(n(I.revenue) / 12)}</b> a month.` : "Type your money in to start.")
    : GD === 1 ? `Expenses that count: <b>${$(C.total)}</b> a year, <b>${$(C.total / 12)}</b> a month.`
    : GD === 2 ? `2027 tax so far: <b>${el("sTotal").textContent}</b>. Set aside <b>${el("sMonth").textContent}</b> a month.`
    : "";
}
function gdDraw(focus) {
  el("gdSteps").querySelectorAll("li").forEach((li, i) => { li.className = i === GD ? "is-on" : i < GD ? "is-done" : ""; if (i === GD) li.setAttribute("aria-current", "step"); else li.removeAttribute("aria-current"); });
  el("gd-h").textContent = GSTEPS[GD].h;
  el("gdLead").textContent = GSTEPS[GD].lead;
  el("gdBody").innerHTML = gdBody();
  el("gdBody").scrollTop = 0;
  el("gdBack").hidden = GD === 0;
  el("gdNext").textContent = GD === 3 ? "See my full plan" : GD === 2 ? "Show my plan" : "Next";
  gdSum();
  if (focus) { const f = el("gdBody").querySelector("input, select"); if (f && GD < 3) f.focus(); else el("gdNext").focus(); }
}
function gdChanged() { isExample = false; gdFill = null; noteOff(); render(); gdSum(); }
function openGuide(e) {
  if (e) e.preventDefault();
  noteOff(); gdBefore = null; gdFill = null;
  if (isExample) { gdBefore = snap(); GD = 0; startBlank(benNow()); isExample = false; render(); }   // start from blank, not the example
  if (GD === 3) GD = 0;   // finished last time; otherwise open at the step they left
  gdOrder = null; gdDraw(); el("gd").showModal(); el("gdBody").querySelector("input, select").focus();
}
el("btnGuide").addEventListener("click", openGuide);
document.querySelectorAll('a.btn[href="#planner"]').forEach(a => a.addEventListener("click", openGuide));
el("gdNext").addEventListener("click", () => {
  if (GD < 3) { GD++; gdDraw(true); save(read()); return; }
  gdLeave(); el("quarters").scrollIntoView({ behavior: "smooth" });
});
el("gdBack").addEventListener("click", () => { if (GD > 0) { GD--; gdDraw(true); save(read()); } });
el("gdClose").addEventListener("click", gdLeave);
// closed (button or Esc) with nothing typed: put the example back, not a $0 plan
function gdLeave() {
  if (el("gd").open) el("gd").close();
  if (gdBefore && isBlank(read())) {
    const st = stateSet && el("bState").value;
    GD = 0; putBack(gdBefore);
    if (st) { pickState(st); render(); }   // the state they picked stays
  }
  gdBefore = null;
}
el("gd").addEventListener("close", () => { if (!el("gd").open) gdLeave(); });   // Esc
el("gdBody").addEventListener("input", e => {
  const t = e.target;
  const row = t.closest("[data-ci]");
  if (row) {
    const c = CUSTOM[+row.dataset.ci], f = t.dataset.cf;
    if (f === "name") c.name = t.value;
    else if (f === "mo") c.mo = t.value === "" ? "" : r2(conv(+t.value, c.unit || "mo", "mo"));
    else if (f === "pct") c.pct = t.value === "" ? "" : +t.value;
    else return;
    renderCustom(); gdChanged(); return;
  }
  const k = t.dataset.k; if (!k || t.tagName === "SELECT") return;
  const base = t.dataset.base;
  if (k === "stateRate") rateAuto = false;
  el(k).value = t.value === "" ? "" : base ? r2(conv(+t.value, UNITS[k] || base, base)) : t.value;
  gdChanged();
});
el("gdBody").addEventListener("change", e => {
  const t = e.target;
  const row = t.closest("[data-ci]");
  if (row && t.dataset.cf === "unit") {   // switch unit: keep the amount, show it the new way
    const c = CUSTOM[+row.dataset.ci]; c.unit = t.value;
    const box = row.querySelector('[data-cf="mo"]'); if (c.mo !== "" && c.mo != null) box.value = r2(conv(+c.mo, "mo", c.unit));
    gdChanged(); return;
  }
  if (t.dataset.u) {
    const k = t.dataset.u; UNITS[k] = t.value;
    const box = el("g_" + k); if (el(k).value !== "") box.value = r2(conv(+el(k).value, t.dataset.base, t.value));
    gdChanged(); return;
  }
  if (t.tagName === "SELECT" && t.dataset.k) {
    el(t.dataset.k).value = t.value;
    if (t.dataset.k === "trade") gdOrder = null;
    if (t.dataset.k === "bState") { pickState(t.value); el("g_stateRate").value = el("stateRate").value; }
    gdChanged();
  }
});
el("gdBody").addEventListener("click", e => {
  const b = e.target.closest("[data-gd]"); if (!b) return;
  const a = b.dataset.gd;
  if (a === "fill") {
    const s = snap(), T = tradeCosts(el("trade").value, el("revenue").value);
    for (const [k, v] of Object.entries(T)) { const x = el(k); if (x) x.value = v; }
    gdChanged(); if (COSTS.some(c => n(s.I[c.k]) > 0)) gdFill = s;
    gdDraw();
  } else if (a === "unfill") { putBack(gdFill); gdFill = null; gdDraw(); } else if (a === "import") { gdLeave(); openImport(); }
  else if (a === "add") {
    CUSTOM.push({ name: "", mo: "", pct: "", unit: "mo" }); renderCustom(); gdChanged(); gdDraw();
    const rows = el("gdBody").querySelectorAll("[data-ci]"); const nm = rows[rows.length - 1].querySelector('[data-cf="name"]');
    nm.scrollIntoView({ block: "nearest" }); nm.focus();
  } else if (a === "del") {
    CUSTOM.splice(+b.closest("[data-ci]").dataset.ci, 1); renderCustom(); gdChanged(); gdDraw();
  }
});

/* ---------- Save and open a plan file ---------- */
el("btnSave").addEventListener("click", () => {
  const I = read(); delete I.expenses;
  const blob = new Blob([JSON.stringify({ app: "taxplan", year: 2027, version: 1, saved: new Date().toISOString(), rateAuto, I }, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); const d = new Date(), ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  a.download = `taxplan-2027-${ymd}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  say("Plan file saved to your downloads. Open it here on any device.");
});
el("btnOpen").addEventListener("click", () => { el("filePlan").value = ""; el("filePlan").click(); });
el("filePlan").addEventListener("change", async e => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const D = JSON.parse(await f.text());
    if (!D || D.app !== "taxplan" || typeof D.I !== "object") throw new Error("not a plan");
    const V = {};
    for (const k of FIELDS) if (k in D.I) V[k] = D.I[k];
    V.custom = Array.isArray(D.I.custom) ? D.I.custom.filter(c => c && typeof c === "object").map(c => ({ name: String(c.name || ""), mo: c.mo ?? "", pct: c.pct ?? "", rule: String(c.rule || ""), ...(c.unit === "yr" ? { unit: "yr" } : {}), ...(c.line ? { line: String(c.line) } : {}) })) : [];
    if (D.I.units) V.units = D.I.units;
    const before = snap();
    write({ ...BLANK, ...V }); stateSet = !!V.bState; if (!V.bState) el("bState").value = GUESS; rateAuto = D.rateAuto === true;
    isExample = false; GD = 0; render();
    offerUndo(before, "Plan file opened over your numbers.");
    say(`Opened ${f.name}${D.saved ? `, saved ${fmtDate(new Date(D.saved))}` : ""}.`);
  } catch (err) { say("That file isn't a Taxplan plan file."); }
});

/* ---------- Print or save as PDF ---------- */
window.addEventListener("beforeprint", () => { el("printDate").textContent = `Printed ${fmtDate(new Date())}`; });
el("btnPrint").addEventListener("click", () => window.print());

let saved = null;
try { saved = JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) {}
if (saved && saved.I && saved.I.cOther === undefined && n(saved.I.expenses) > 0) saved.I.cOther = Math.round(n(saved.I.expenses) / 12);  // older saves had one total
if (saved && saved.I && !saved.isExample && !isBlank({ ...BLANK, ...saved.I }, !!saved.rateAuto)) {
  write({ ...BLANK, ...saved.I }); isExample = false;
  stateSet = saved.stateSet ?? !!saved.I.bState; if (!stateSet && !saved.I.bState) el("bState").value = GUESS;
  rateAuto = !!saved.rateAuto;
  if (saved.at) savedAt = saved.at;
  GD = [1, 2].includes(saved.gd) ? saved.gd : 0;
  render();
  note(`Your numbers are back.${saved.at ? ` Last saved ${ago(Date.now() - saved.at)}.` : ""}`,
    [...(GD ? [["Continue the guide", () => openGuide()]] : []), ["Start over", startOver]]);
} else {
  loadExample();
  if (saved && saved.I) {   // no numbers of their own yet, but keep their benefit answers
    const V = Object.fromEntries(BEN_KEYS.filter(k => saved.I[k]).map(k => [k, saved.I[k]]));
    stateSet = !!saved.stateSet; write({ ...BLANK, ...EXAMPLE, bState: GUESS, ...V }); if (stateSet && V.bState) fillRate(); render();
  }
}
})();
