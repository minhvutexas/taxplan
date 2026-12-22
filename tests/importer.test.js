// Statement import: column detection, money direction, sorting and the yearly summary.
const test = require("node:test");
const assert = require("node:assert/strict");
const T = require("../js/importer.js");

const CHASE_CHECKING = `Details,Posting Date,Description,Amount,Type,Balance,Check or Slip #
CREDIT,01/05/2026,"SQUARE INC 260105 L2X9 Square Inc",2450.00,ACH_CREDIT,5450.00,,
DEBIT,01/07/2026,"VERIZON WIRELESS PAYMENTS",-85.20,ACH_DEBIT,5364.80,,
DEBIT,01/09/2026,"SHELL OIL 57444",-48.10,DEBIT_CARD,5316.70,,
DEBIT,01/15/2026,"IRS USATAXPYMT",-1200.00,ACH_DEBIT,4116.70,,
DEBIT,01/20/2026,"Online Transfer to SAV ...1234",-500.00,ACCT_XFER,3616.70,,
CREDIT,03/28/2026,"STRIPE TRANSFER ST-X1Y2",1800.00,ACH_CREDIT,5416.70,,
DEBIT,03/30/2026,"SALLY BEAUTY #1234",-130.55,DEBIT_CARD,5286.15,,
`;
// Chase and most card exports: purchases negative, payments positive.
const CHASE_CARD = `Transaction Date,Post Date,Description,Category,Type,Amount,Memo
02/01/2026,02/02/2026,ADOBE *CREATIVE CLD,Shopping,Sale,-59.99,
02/03/2026,02/04/2026,STARBUCKS STORE 1234,Food & Drink,Sale,-6.45,
02/10/2026,02/11/2026,Payment Thank You-Mobile,,Payment,500.00,
02/12/2026,02/13/2026,AMZN Mktp US*2K4,Shopping,Sale,-42.10,
02/20/2026,02/21/2026,UBER EATS,Food & Drink,Sale,-23.00,
`;
// Amex: charges positive, payments negative.
const AMEX = `Date,Description,Amount
03/02/2026,FACEBK *ADS 8899,150.00
03/05/2026,HOME DEPOT #4410,212.30
03/09/2026,AUTOPAY PAYMENT - THANK YOU,-400.00
03/15/2026,MYSTERY MERCHANT LLC,75.00
`;
// Bank of America: a summary block above the header.
const BOFA = `Description,,Summary Amt.
Beginning balance as of 01/01/2026,,"1,000.00"

Date,Description,Amount,Running Bal.
01/03/2026,"DEPOSIT FROM CLIENT","3,000.00","4,000.00"
01/04/2026,"PG&E WEB ONLINE","-120.00","3,880.00"
`;
// Capital One: separate Debit and Credit columns.
const CAPONE = `Transaction Date,Posted Date,Card No.,Description,Category,Debit,Credit
2026-04-01,2026-04-02,1234,DELTA AIR LINES,Airfare,320.00,
2026-04-05,2026-04-06,1234,CAPITAL ONE AUTOPAY PYMT,Payment/Credit,,320.00
2026-04-09,2026-04-10,1234,NEXT INSURANCE,Insurance,45.00,
`;

const sorted = csv => T.toTransactions(csv).txns.map(t => ({ ...t, ...T.categorize(t.desc, t.dir) }));
const key = (rows, re) => rows.find(r => re.test(r.desc)).key;

test("Chase checking: deposits are money in, transfers and tax payments are skipped", () => {
  const R = sorted(CHASE_CHECKING);
  assert.equal(R.length, 7);
  assert.equal(key(R, /SQUARE/), "revenue");
  assert.equal(key(R, /STRIPE/), "revenue");
  assert.equal(key(R, /VERIZON/), "cPhone");
  assert.equal(key(R, /SHELL/), "cCar");
  assert.equal(key(R, /IRS/), "skip");
  assert.equal(key(R, /Transfer/), "skip");
  assert.equal(key(R, /SALLY/), "cSupplies");
});

test("card files: purchases are money out whichever sign the bank uses", () => {
  const C = sorted(CHASE_CARD);
  assert.equal(C.find(r => /ADOBE/.test(r.desc)).dir, "out");
  assert.equal(key(C, /ADOBE/), "cSoftware");
  assert.equal(key(C, /Payment Thank/), "skip");
  assert.equal(key(C, /UBER EATS/), "cMeals");
  assert.ok(C.find(r => /AMZN/.test(r.desc)).check);          // often personal: flagged
  const A = sorted(AMEX);
  assert.equal(A.find(r => /FACEBK/.test(r.desc)).dir, "out");
  assert.equal(key(A, /FACEBK/), "cMarketing");
  assert.equal(key(A, /HOME DEPOT/), "cSupplies");
  assert.equal(key(A, /MYSTERY/), "");                          // unknown: user picks
  const flipped = T.toTransactions(AMEX, true).txns;
  assert.equal(flipped.find(r => /FACEBK/.test(r.desc)).dir, "in");
});

test("header below a summary block, thousands separators, debit/credit columns", () => {
  const B = sorted(BOFA);
  assert.equal(B.length, 2);
  assert.equal(B[0].amt, 3000);
  assert.equal(key(B, /DEPOSIT/), "revenue");
  assert.equal(key(B, /PG&E/), "cUtilities");
  const C = sorted(CAPONE);
  assert.equal(C.find(r => /DELTA/.test(r.desc)).dir, "out");
  assert.equal(key(C, /DELTA/), "cTravel");
  assert.equal(key(C, /AUTOPAY/), "skip");
  assert.equal(key(C, /NEXT INS/), "cInsurance");
});

test("summary turns a few months into a year of money in and monthly costs", () => {
  const R = sorted(CHASE_CHECKING);
  const m = T.monthsCovered(R);
  assert.ok(m > 2.5 && m < 3.0);                                // Jan 5 to Mar 30
  const S = T.summarize(R, 3);
  assert.equal(S.revenueYear, Math.round((2450 + 1800) / 3 * 12));
  assert.equal(S.monthly.cPhone, Math.round(85.2 / 3));
  assert.equal(S.monthly.cSupplies, Math.round(130.55 / 3));
  assert.equal(S.taxPaidYear, Math.round(1200 / 3 * 12));
  assert.equal(S.monthly.skip, undefined);
});

test("a file without the needed columns says so", () => {
  assert.ok(T.toTransactions("foo,bar\n1,2\n").error);
});

test("merchant names group lines from the same place", () => {
  assert.equal(T.merchant("SHELL OIL 57444"), T.merchant("SHELL OIL 12001"));
  assert.equal(T.merchant("SQ *BLUE BOTTLE 123"), "blue bottle");
});
