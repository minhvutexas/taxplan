/* Bank and card statement import. Pure functions, no DOM: the file is read in the browser and never sent anywhere.
 * toTransactions(csvText) reads most US bank and card exports (one signed Amount column, or Debit/Credit columns).
 * categorize(desc, dir) sorts a line into a planner cost key by keywords. summarize(txns) turns the chosen
 * categories into yearly money in and monthly costs. */
(function (root) {
"use strict";

/* ---------- CSV ---------- */
function parseCSV(text) {
  const rows = []; let row = [], cell = "", q = false;
  text = String(text).replace(/^\uFEFF/, "");
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some(v => v.trim() !== "")) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some(v => v.trim() !== "")) rows.push(row);
  return rows;
}

const money = v => {
  if (v == null) return NaN;
  let s = String(v).trim(); if (!s) return NaN;
  const neg = /^\(.*\)$/.test(s) || /^-/.test(s) || /-$/.test(s) || /\bDR\b/i.test(s);
  s = s.replace(/[^0-9.]/g, "");
  if (!s) return NaN;
  const x = parseFloat(s);
  return neg ? -x : x;
};

function parseDate(v) {
  const s = String(v || "").trim(); let m;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return new Date(+m[1], +m[2] - 1, +m[3]);
  if ((m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})/))) { let y = +m[3]; if (y < 100) y += 2000; return new Date(y, +m[1] - 1, +m[2]); }
  const d = new Date(s); return isNaN(d) ? null : d;
}

/* Find the header row and the columns that matter. */
function detectColumns(rows) {
  for (let h = 0; h < Math.min(rows.length, 12); h++) {
    const H = rows[h].map(x => x.trim().toLowerCase());
    const find = re => H.findIndex(x => re.test(x));
    const date = find(/^(transaction |trans\.? |posting |posted |post )?date$|^date\b/);
    const firstOf = (...res) => { for (const re of res) { const i = find(re); if (i >= 0) return i; } return -1; };
    const desc = firstOf(/description/, /payee|merchant/, /^name$|narrative/, /memo/, /details/);
    const amount = find(/^amount|^transaction amount|^amt$/);
    const debit = find(/debit|withdrawal|money out|charges?$/);
    const credit = find(/credit|deposit|money in|payments?$/);
    if (date >= 0 && desc >= 0 && (amount >= 0 || (debit >= 0 && credit >= 0)))
      return { header: h, date, desc, amount, debit, credit, type: find(/^type$|^transaction type$|^details$/) };
  }
  return null;
}

/* Every row as {date, desc, amt, dir}: amt is always positive; dir is "in" (money to you) or "out".
 * With one signed Amount column, the sign that most rows carry is spending (true for bank and card exports
 * alike); flip=true reverses that for the rare file where it guesses wrong. */
function toTransactions(text, flip = false) {
  const rows = parseCSV(text), C = detectColumns(rows);
  if (!C) return { txns: [], error: "Could not find Date, Description and Amount columns in this file." };
  const raw = [];
  for (const r of rows.slice(C.header + 1)) {
    const date = parseDate(r[C.date]); const desc = String(r[C.desc] || "").replace(/\s+/g, " ").trim();
    if (!date || !desc) continue;
    let v;
    if (C.amount >= 0) v = money(r[C.amount]);
    else { const d = Math.abs(money(r[C.debit])) || 0, c = Math.abs(money(r[C.credit])) || 0; v = c - d; }
    if (!isFinite(v) || v === 0) continue;
    raw.push({ date, desc, v, split: C.amount < 0 });
  }
  const neg = raw.filter(t => t.v < 0).length, pos = raw.length - neg;
  let outSign = raw.length && raw[0].split ? -1 : (neg >= pos ? -1 : 1);   // debit/credit columns: out is negative
  if (flip) outSign = -outSign;
  const txns = raw.map(t => ({ date: t.date, desc: t.desc, amt: Math.abs(t.v), dir: Math.sign(t.v) === outSign ? "out" : "in" }));
  return { txns, outSign };
}

/* ---------- Sorting rules ----------
 * [pattern, key for money out, check]. check: true means "often personal, look at it". Key "skip" leaves a
 * line out (transfers, card payments, tax payments). Money in is income unless a skip rule matches. */
const OUT = [
  [/payment.{0,10}thank|autopay|auto pay|online transfer|transfer to|xfer|credit card payment|card payment|epay|ach pmt|loan pmt/i, "skip"],
  [/\birs\b|usataxpymt|eftps|dept of revenue|franchise tax bd|state tax|treas tax/i, "skip", "tax"],
  [/atm withdrawal|cash withdrawal/i, "skip"],
  [/square fee|stripe fee|paypal fee|processing fee|merchant fee|clover fee|shopify payments? fee|toast fee/i, "cFees"],
  [/sysco|restaurant depot|us foods|wholesale|alibaba|aliexpress|faire\b|cosmoprof|salon centric|saloncentric/i, "cCogs"],
  [/gusto|adp\b|paychex|payroll/i, "cWages"],
  [/upwork|fiverr|contractor/i, "cContract"],
  [/google \*ads|facebk|facebook ads|meta ads|meta platforms|google ads|adwords|yelp|nextdoor|vistaprint|tiktok ads|linkedin ads|thumbtack|angi\b|homeadvisor|moo\.com/i, "cMarketing"],
  [/adobe|gsuite|google workspace|google \*|microsoft|msft|dropbox|canva|zoom\.us|zoom video|slack|notion|github|quickbooks|intuit|wix|squarespace|godaddy|namecheap|shopify|mailchimp|openai|chatgpt|figma|vagaro|booksy|glossgenius|calendly|amazon web services|aws\b|netlify|heroku|apple\.com\/bill|icloud|hubspot|docusign|jobber|housecall/i, "cSoftware"],
  [/verizon|at&t|att\*|\batt\b|t-mobile|tmobile|sprint|comcast|xfinity|spectrum|cox comm|mint mobile|google fi|cricket|boost mobile|visible/i, "cPhone"],
  [/electric|pg&e|con ed|duke energy|edison|water dept|water util|utility|utilities|natural gas|gas co\b/i, "cUtilities"],
  [/shell|chevron|exxon|mobil\b|\bbp\b|arco|valero|sunoco|speedway|marathon petro|circle k|wawa|sheetz|quiktrip|qt \d|costco gas|jiffy lube|valvoline|autozone|o'?reilly auto|pep boys|firestone|discount tire|car wash|parking|parkmobile|toll|e-?z ?pass|fastrak|sunpass|geico|progressive/i, "cCar"],
  [/airline|delta air|united air|american air|southwest|jetblue|alaska air|spirit air|frontier air|marriott|hilton|hyatt|holiday inn|airbnb|expedia|booking\.com|hotels?\b|amtrak|greyhound/i, "cTravel"],
  [/uber(?! ?eats)|lyft/i, "cTravel", true],
  [/next insurance|hiscox|hartford|insureon|thimble|biberk|liability ins/i, "cInsurance"],
  [/state farm|allstate|farmers ins|nationwide|liberty mutual/i, "cInsurance", true],
  [/\bcpa\b|accounting|bookkeep|legalzoom|law office|attorney|h&r block|turbotax|tax prep/i, "cLegal"],
  [/regus|wework|salon suites|sola salon|booth rent|\brent\b|lease|storage|public storage|extra space/i, "cLease"],
  [/license|permit|\bdmv\b|secretary of state|state board|licensing/i, "cLicenses"],
  [/repair|plumb|hvac|maintenance|handyman/i, "cRepairs"],
  [/interest charge|finance charge|loan interest/i, "cInterest", true],
  [/usps|\bups\b|fedex|stamps\.com|pirate ship|shippo|postage|office depot|officemax|staples/i, "cOffice"],
  [/best buy|apple store|b&h photo|adorama|harbor freight|dell\b|lenovo|micro center/i, "cEquip"],
  [/home depot|lowe'?s|menards|uline|sally beauty|ace hardware/i, "cSupplies"],
  [/amazon|amzn|walmart|target|costco|sam'?s club|ebay/i, "cSupplies", true],
  [/restaurant|cafe|coffee|starbucks|dunkin|doordash|grubhub|uber eats|chipotle|mcdonald|panera|subway|pizza|grill|taco|sushi|diner|bistro|kitchen|bar &|brewing|chick-fil-a/i, "cMeals", true],
  [/udemy|coursera|skillshare|masterclass|linkedin learning|bank fee|service fee|monthly fee|maintenance fee|overdraft|wire fee/i, "cOther"],
];
const IN_SKIP = [
  [/transfer from|online transfer|xfer|from savings|from checking/i, "skip"],
  [/payment.{0,10}thank|autopay|auto pay|payment received|credit card payment|card payment|\bpymt\b|mobile payment/i, "skip"],
  [/refund|return|reversal|credit adj|cashback|cash back|reward/i, "skip"],
  [/interest paid|interest earned|dividend/i, "skip"],
  [/irs|tax ref|treas 310/i, "skip"],
];

function categorize(desc, dir) {
  if (dir === "in") {
    for (const [re, key] of IN_SKIP) if (re.test(desc)) return { key, check: false };
    return { key: "revenue", check: false };
  }
  for (const [re, key, check] of OUT) if (re.test(desc)) return { key, check: check === true, tax: check === "tax" };
  return { key: "", check: true };   // unknown: the user picks
}

/* A short merchant name, so one choice can be applied to every line from the same place. */
function merchant(desc) {
  return String(desc).toLowerCase().replace(/^(pos|debit|purchase|card|recurring|ach|sq \*|tst\*|pp\*|paypal \*)\s*/g, "")
    .replace(/[#*]?\d[\d\-/#*]*/g, " ").replace(/[^a-z& ]/g, " ").replace(/\s+/g, " ").trim().split(" ").slice(0, 2).join(" ");
}

/* Months the statements cover (at least 1), from the first to the last date. */
function monthsCovered(txns) {
  if (!txns.length) return 1;
  let lo = Infinity, hi = -Infinity;
  for (const t of txns) { const x = +t.date; if (x < lo) lo = x; if (x > hi) hi = x; }
  return Math.max(1, Math.round((hi - lo) / (1000 * 60 * 60 * 24 * 30.44) * 10) / 10);
}

/* Chosen categories → yearly money in and monthly cost per key. */
function summarize(txns, months) {
  months = months || monthsCovered(txns);
  const by = {}; let rev = 0, taxPaid = 0;
  for (const t of txns) {
    if (!t.key || t.key === "skip") { if (t.tax) taxPaid += t.amt; continue; }
    if (t.key === "revenue") { rev += t.dir === "in" ? t.amt : -t.amt; continue; }
    by[t.key] = (by[t.key] || 0) + (t.dir === "out" ? t.amt : -t.amt);
  }
  const monthly = {};
  for (const k in by) monthly[k] = Math.max(0, Math.round(by[k] / months));
  return { months, revenueYear: Math.max(0, Math.round(rev / months * 12)), monthly, taxPaidYear: Math.round(taxPaid / months * 12) };
}

const api = { parseCSV, detectColumns, toTransactions, categorize, merchant, monthsCovered, summarize };
if (typeof module !== "undefined" && module.exports) module.exports = api;
else root.TaxImport = api;
})(typeof window !== "undefined" ? window : globalThis);
