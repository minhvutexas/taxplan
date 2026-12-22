/* Tax engine for tax year 2027. Pure functions, no DOM.
 * Figures: IRS Rev. Proc. 2026-35, Notice 2026-66, Rev. Proc. 2026-24, SSA 2027 wage base.
 * Update R each year. Run "npm test" after any change. */
(function (root) {
"use strict";
/* ---------- 2027 federal parameters ---------- */
const R = {
  std:{single:16600,mfj:33200,mfs:16600,hoh:24925},
  addlStd:{married:1700,unmarried:2100},
  br:{
    single:[[12800,.10],[52025,.12],[109125,.22],[208325,.24],[264550,.32],[661375,.35],[Infinity,.37]],
    mfj:[[25600,.10],[104050,.12],[218250,.22],[416650,.24],[529100,.32],[793650,.35],[Infinity,.37]],
    hoh:[[18250,.10],[69650,.12],[109100,.22],[208300,.24],[264550,.32],[661350,.35],[Infinity,.37]],
    mfs:[[12800,.10],[52025,.12],[109125,.22],[208325,.24],[264550,.32],[396825,.35],[Infinity,.37]]
  },
  cg:{single:[51050,563200],mfj:[102100,633600],mfs:[51050,316800],hoh:[68350,598400]},
  qbiThr:{single:208300,hoh:208300,mfs:208325,mfj:416600}, qbiRange:{single:75000,hoh:75000,mfs:75000,mfj:150000},
  qbiMinQ:1030, qbiMinDed:415,
  ssBase:192300,
  // Vehicles. mileRate: 76¢ is the rate from July 1, 2026 (IRS Announcement 2026-11); 2027's rate is
  // announced in December 2026 — update when out. cap1: first-year §280F caps for cars, light trucks and
  // vans ≤ 6,000 lb, 2026 figures (Rev. Proc. 2026-15) until the 2027 ones come out. suv179: 2027 §179 cap
  // for SUVs over 6,000 lb (Rev. Proc. 2026-35); 100% bonus depreciation (P.L. 119-21) covers the rest.
  veh:{mileRate:0.76, cap1Bonus:20300, cap1NoBonus:12300, suv179:33100, deMinimis:2500},
  medThr:{single:200000,hoh:200000,mfj:250000,mfs:125000},
  ctc:2300, ctcRef:1800, ctcThr:{mfj:400000,single:200000,hoh:200000,mfs:200000}, odc:500,
  k401:25500, catch50:8500, catch6063:11750, dc415:75000, ira:7500, iraCatch:1100,
  hsa:{self:4500,family:9000,catch:1000},
  iraPh:{single:[83000,93000],hoh:[83000,93000],mfj:[133000,153000],mfs:[0,10000]},
  salt:{cap:40804,thr:510050,floor:10000},
  senior:{amt:6000,thr:{single:75000,hoh:75000,mfs:75000,mfj:150000},rate:.06},
  charityStd:{single:1000,hoh:1000,mfs:1000,mfj:2000},
  match:{single:[20500,35500],mfs:[20500,35500],hoh:[30750,53250],mfj:[41000,71000]},
  homeRate:5, homeMax:300
};
const n = v => (isFinite(v) ? +v : 0);

function bracketTax(ti, st){
  let tax=0, lo=0;
  for(const [hi,rate] of R.br[st]){ if(ti>lo){ tax += (Math.min(ti,hi)-lo)*rate; } lo=hi; }
  return tax;
}
function marginalBracket(ti, st){ let lo=0; for(const [hi,rate] of R.br[st]){ if(ti<hi) return rate; lo=hi;} return .37; }

/* Business costs (Schedule C, Part II). Monthly amounts in; what counts per year out.
 * pct: share that counts. pctKey: the user's business-use %, blank = 100. */
const COSTS = [   // Schedule C Part II, most common first. Keys kept stable for saved data.
  {k:'cMarketing', t:'Advertising', line:'Line 8',   pct:1,  rule:'Ads, website, cards'},
  {k:'cCar',       t:'Car and truck',          line:'Line 9',      pctKey:'cCarPct', rule:'Business-miles share'},
  {k:'cPhone',     t:'Phone and internet',     line:'Line 25',     pctKey:'cPhonePct', rule:'Business share only'},
  {k:'cUtilities', t:'Utilities',              line:'Line 25',     pct:1,  rule:'Power, gas, water at a business space'},
  {k:'cSoftware',  t:'Software, subscriptions', line:'Line 27a', pct:1, rule:'Apps, hosting, cloud storage'},
  {k:'cSupplies',  t:'Supplies',               line:'Line 22',     pct:1,  rule:'Used up in the work'},
  {k:'cCogs',      t:'Product cost',           line:'Part III',    pct:1,  rule:'Items you resell or build into jobs'},
  {k:'cEquip',     t:'Equipment and tools',    line:'Line 13',     pct:1,  rule:'Laptop, tools, furniture'},
  {k:'cMeals',     t:'Business meals',         line:'Line 24b',    pct:.5, rule:'Half counts. Note who and why'},
  {k:'cTravel',    t:'Travel away from home',  line:'Line 24a',    pct:1,  rule:'Overnight work trips'},
  {k:'cInsurance', t:'Business insurance',     line:'Line 15',     pct:1,  rule:'Not health insurance'},
  {k:'cLegal',     t:'Legal and accounting',   line:'Line 17',     pct:1,  rule:'Tax prep, bookkeeper, lawyer'},
  {k:'cFees',      t:'Payment fees', line:'Line 10',  pct:1,  rule:'Card processing, marketplace fees'},
  {k:'cContract',  t:'Contract labor',         line:'Line 11',     pct:1,  rule:'Freelancers you pay'},
  {k:'cOffice',    t:'Office expense',         line:'Line 18',     pct:1,  rule:'Postage, ink'},
  {k:'cLease',     t:'Rent and leases',        line:'Lines 20a, 20b', pctKey:'cLeasePct', rule:'Business share only'},
  {k:'cLicenses',  t:'Taxes and licenses',     line:'Line 23',     pct:1,  rule:'Not income tax'},
  {k:'cRepairs',   t:'Repairs and maintenance', line:'Line 21',    pct:1,  rule:'Business equipment, space'},
  {k:'cInterest',  t:'Business loan interest', line:'Line 16b',    pct:1,  rule:'Business loans and cards only'},
  {k:'cWages',     t:'Employee wages',         line:'Line 26',     pct:1,  rule:'Not your own pay'},
  {k:'cOther',     t:'Other business costs',   line:'Line 27a',    pct:1,  rule:'Bank fees, dues, training'},
];
function bizCosts(I){
  const lines = COSTS.map(c => {
    if(c.k==='cCar' && I.vMethod==='miles'){   // standard mileage replaces actual car costs
      const year = n(I.vMiles)*R.veh.mileRate;
      return { ...c, rule:`${Math.round(n(I.vMiles)).toLocaleString('en-US')} miles at ${Math.round(R.veh.mileRate*100)}¢`, monthly:year/12, year, share:1, counts:year, miles:true };
    }
    const raw = c.pctKey ? I[c.pctKey] : '';
    const share = c.pctKey ? (raw===''||raw==null ? 1 : Math.min(1, Math.max(0, n(raw)/100))) : c.pct;
    const monthly = Math.max(0, n(I[c.k])), year = monthly*12;
    return { ...c, monthly, year, share, counts: year*share };
  });
  // costs the user adds by name: monthly amount and the share that counts (0–100)
  (Array.isArray(I.custom)?I.custom:[]).forEach((c,i) => {
    const monthly=Math.max(0,n(c.mo)), year=monthly*12, share=Math.min(1,Math.max(0,(c.pct===''||c.pct==null?100:n(c.pct))/100));
    lines.push({k:'x'+i, t:String(c.name||'Other cost'), line:c.line||'Line 27a', rule:c.rule||'', custom:true, monthly, year, share, counts:year*share});
  });
  return { lines, total: lines.reduce((a,l)=>a+l.counts, 0), spent: lines.reduce((a,l)=>a+l.year, 0) };
}

/* Kinds of work: a typical cost mix as a share of money in (a starting point to edit, not a rule),
 * and the write-offs people in that work most often miss. */
const TRADES = {
  general:      {t:'Other or mixed work', mix:{cMarketing:.01,cPhone:.01,cPhonePct:60,cSoftware:.01,cSupplies:.01,cFees:.02,cLegal:.005,cOther:.01},
    tip:'Often missed: card and bank fees, software, the business share of your phone, accounting fees.'},
  beauty:       {t:'Beauty (hair, nails, lashes, skin)', mix:{cLease:.098,cSupplies:.044,cCogs:.03,cFees:.03,cLicenses:.009,cSoftware:.013,cMarketing:.01,cInsurance:.007,cPhone:.011,cPhonePct:70,cOther:.007},
    tip:'Often missed: booth rent, license renewals and classes, products used on clients, card fees. Retail products you resell go in Product cost.'},
  construction: {t:'Construction and trades', mix:{cCar:.076,cCarPct:85,cEquip:.033,cSupplies:.033,cInsurance:.033,cPhone:.011,cPhonePct:80,cLicenses:.007,cFees:.013,cRepairs:.007,cSoftware:.007},
    tip:'Often missed: miles from home to temporary job sites, safety gear and work boots, permits and dump fees, tools under $2,500 each.'},
  driver:       {t:'Rideshare and delivery', mix:{cPhone:.015,cPhonePct:80,cInsurance:.01,cOther:.005}, miles:.5,
    tip:'Often missed: platform fees and tolls when your 1099-K shows gross fares, phone and mount, car washes, parking. Log every mile.'},
  creative:     {t:'Photo, video, design, writing', mix:{cEquip:.04,cSoftware:.02,cMarketing:.02,cPhone:.01,cPhonePct:60,cTravel:.01,cLegal:.005,cInsurance:.005,cOther:.01},
    tip:'Often missed: cameras and computers, software, portfolio site, props, travel to shoots.'},
  consultant:   {t:'Consulting, coaching, tech', mix:{cSoftware:.015,cMarketing:.015,cLegal:.01,cPhone:.01,cPhonePct:60,cTravel:.015,cMeals:.01,cInsurance:.01,cOffice:.005,cOther:.01},
    tip:'Often missed: home office, courses that keep your skills current, professional dues, accounting fees.'},
  cleaning:     {t:'Cleaning, lawn, handyman', mix:{cSupplies:.06,cCar:.06,cCarPct:80,cEquip:.015,cInsurance:.015,cPhone:.01,cPhonePct:70,cMarketing:.01,cFees:.01},
    tip:'Often missed: supplies, vacuums and mowers, miles between clients, liability insurance and bond.'},
  laundromat:   {t:'Laundromat', mix:{cUtilities:.2,cLease:.15,cWages:.1,cRepairs:.05,cEquip:.05,cSupplies:.03,cInsurance:.02,cFees:.01,cLicenses:.005},
    tip:'Often missed: washers and dryers written off in year one (Section 179), water and sewer, repair parts, card system fees.'},
  restaurant:   {t:'Restaurant and food', mix:{cCogs:.3,cWages:.25,cLease:.08,cUtilities:.04,cSupplies:.03,cFees:.03,cEquip:.02,cRepairs:.01,cMarketing:.01,cInsurance:.01,cLicenses:.005},
    tip:'Often missed: delivery app commissions, smallwares, music licensing, pest control and grease trap. Ask a CPA about the FICA tip credit if staff get tips.'},
  seller:       {t:'Selling products online or in person', mix:{cCogs:.35,cFees:.06,cMarketing:.05,cSupplies:.03,cOther:.03,cSoftware:.01},
    tip:'Often missed: product cost, shipping and packaging, platform and card fees, refunds already counted in your 1099-K.'},
};
/* Write-off ideas: [name, % that counts, rule, existing cost line or none]. A chip either jumps to its
 * line or adds a named cost. NOT lists what people often try to claim and can't. */
const IDEAS = {
  general:[['Gift cards or coupons handed out',100,'To the public: counts as advertising','cMarketing'],
    ['Gifts to clients',100,'Only $25 per person a year counts'],['Sponsorships with your logo',100,'Advertising when you get promotion back','cMarketing'],
    ['Card and payment fees',100,'All counts','cFees'],['Bank fees',100,'All counts'],['Website, domain, hosting',100,'All counts','cSoftware'],
    ['Training and courses',100,'Must keep or improve skills you use now'],['Professional dues',100,'Trade groups, memberships'],
    ['Logo uniforms',100,'Only if not fit for everyday wear'],['Postage and shipping',100,'All counts'],
    ['Trash and waste removal',100,'All counts'],['Cleaning and janitorial',100,'All counts'],['Security system',100,'All counts'],
    ['Startup costs',100,'Up to $5,000 in your first year']],
  beauty:[['Booth or chair rent',100,'All counts','cLease'],['Color, shampoo, polish, gel',100,'Used on clients','cSupplies'],
    ['Retail products to resell',100,'Product cost','cCogs'],['Shears, dryers, lamps, chairs',100,'Equipment','cEquip'],
    ['Towels, capes, linens',100,'All counts'],['Gloves, masks, disposables',100,'All counts','cSupplies'],
    ['Sanitizing supplies',100,'All counts','cSupplies'],['License and renewal',100,'All counts','cLicenses'],
    ['Booking software',100,'All counts','cSoftware'],['Education and trade shows',100,'Must keep skills current']],
  construction:[['Tools and small equipment',100,'Under $2,500 each: expense now','cEquip'],['Job materials',100,'All counts','cSupplies'],
    ['Subcontractors',100,'Get a W-9. 1099-NEC at $2,000 or more','cContract'],['Safety gear and boots',100,'Not fit for everyday wear'],
    ['Licenses, bonding',100,'All counts','cLicenses'],['Dump fees, equipment rental',100,'All counts'],['Estimating software',100,'All counts','cSoftware']],
  driver:[['Tolls and parking',100,'Count on top of standard mileage'],['Car washes',100,'Actual costs, or part of mileage'],
    ['Phone mount, chargers, cables',100,'All counts'],['Water and snacks for riders',100,'Passenger amenities'],
    ['Rideshare insurance add-on',100,'All counts','cInsurance'],['Platform service fees',100,'If your 1099-K shows gross fares','cFees']],
  creative:[['Cameras, lenses, computers',100,'Equipment, business share','cEquip'],['Stock photos, fonts, design tools',100,'All counts','cSoftware'],
    ['Portfolio website',100,'All counts','cSoftware'],['Props and backdrops',100,'All counts','cSupplies'],['Online courses and books',100,'Must relate to your work now']],
  consultant:[['Laptop, phone, monitors',100,'Equipment, business share','cEquip'],['Co-working space',100,'All counts','cLease'],
    ['Online courses and books',100,'Must relate to your work now'],['Paid ads (Google, Meta)',100,'All counts','cMarketing'],
    ['Freelancers you hire',100,'1099-NEC at $2,000 or more','cContract'],['Professional dues',100,'All counts']],
  cleaning:[['Cleaning chemicals',100,'All counts','cSupplies'],['Vacuums and mowers',100,'Equipment','cEquip'],
    ['Uniforms with logo',100,'Not fit for everyday wear'],['Bond and liability insurance',100,'All counts','cInsurance']],
  seller:[['Inventory you buy',100,'Product cost','cCogs'],['Freight and shipping in',100,'Part of product cost','cCogs'],
    ['Shelving and displays',100,'Equipment','cEquip'],['Bags and packaging',100,'All counts','cSupplies'],
    ['POS and card readers',100,'All counts','cFees'],['Inventory software',100,'All counts','cSoftware'],['Damaged or stolen goods',100,'Part of product cost','cCogs']],
  laundromat:[['Washers and dryers',100,'Section 179: year one','cEquip'],['Water and sewer',100,'All counts','cUtilities'],
    ['Gas and electricity',100,'All counts','cUtilities'],['Detergent and vending stock',100,'All counts','cSupplies'],
    ['Card or coin system',100,'Equipment','cEquip'],['Repair parts',100,'All counts','cRepairs'],['Attendant wages',100,'All counts','cWages']],
  restaurant:[['Food and drink bought',100,'Product cost','cCogs'],['Kitchen equipment',100,'Section 179: year one','cEquip'],
    ['Smallwares, dishes',100,'All counts','cSupplies'],['Delivery app commissions',100,'All counts','cFees'],
    ['To-go packaging',100,'All counts','cSupplies'],['Health permit, liquor license',100,'All counts','cLicenses'],
    ['Music licensing',100,'All counts'],['Pest control, grease trap',100,'All counts','cRepairs'],['Staff wages',100,'All counts','cWages']],
};
const NOT_DEDUCTIBLE = [['Entertainment (games, concerts)',0,'Not deductible since 2018'],['Fines and penalties',0,'Never deductible'],
  ['Charity donations',0,'Go on the Deductions tab, not the business'],['Everyday clothes',0,'Not deductible even if worn to work'],
  ['Commuting',0,'Home to a regular work site never counts'],['Your own pay',0,'Profit is your pay; it is not a cost']];
/* What each cost line saves: the whole return run again without it. */
function lineSavings(I, B, C){
  return C.lines.map(l => ({ ...l, save: l.counts>0 ? compute(I,{extraExp:-l.counts}).total - B.total : 0 }));
}

/* Typical monthly costs for a kind of work at this income. */
function tradeCosts(trade, revenue){
  const T=TRADES[trade]||TRADES.general, mo=Math.max(0,n(revenue))/12, out={};
  for(const c of COSTS){ out[c.k] = T.mix[c.k] ? Math.round(T.mix[c.k]*mo/5)*5 : ''; if(c.pctKey) out[c.pctKey] = T.mix[c.pctKey] ?? ''; }
  out.vMethod = T.miles ? 'miles' : 'actual';
  out.vMiles = T.miles ? Math.round(n(revenue)*T.miles/100)*100 : '';
  return out;
}
/* What one more dollar of business cost is worth at this income, and advice for that bracket. */
function bracketTip(I, B){
  if(!(B.profit>0)) return null;
  const per100 = B.total - compute(I,{extraExp:Math.min(100,B.profit)}).total, r=B.bracket;
  const lead = `At your income, each $100 of business cost cuts tax by about ${$(per100)} (${pct(r)} bracket plus self-employment tax).`;
  const tip = r<=0.12
    ? 'Your rate is low: buy only what the work needs, since spending $100 to save tax still costs you the rest. Roth savings may beat pre-tax this year.'
    : r<=0.22
    ? 'Timing helps: buying equipment you need in December puts the deduction in 2027. Pre-tax Solo 401(k) money saves more here.'
    : 'At this rate a work vehicle over 6,000 lb used over 50% for business, and an S-corp check with a CPA, can pay off.';
  return {per100, lead, tip};
}

/* A vehicle bought for the business in 2027: the first-year write-off (Form 4562, Schedule C line 13).
 * Over 50% business use: §179 + 100% bonus. Heavy (over 6,000 lb GVWR) has no §280F cap; an SUV's §179
 * part is capped but bonus covers the rest. Light vehicles hit the first-year cap. 50% or less: straight
 * line over 5 years, half-year rule, so 10% in year one. Standard mileage instead: no depreciation. */
function vehicleBuy(I){
  const price=Math.max(0,n(I.vBuy)); if(!price) return null;
  const raw=I.vUse, use = raw===''||raw==null ? 1 : Math.min(1,Math.max(0,n(raw)/100));
  const heavy = I.vType==='heavy', over50 = use>0.5;
  if(I.vMethod==='miles') return {price, use, heavy, over50, ded:0, why:'Standard mileage already covers wear on the vehicle, so no depreciation is taken.'};
  let ded, why;
  if(!over50){ ded = price*use*0.10; if(!heavy) ded=Math.min(ded, R.veh.cap1NoBonus*use);
    why='At 50% business use or less, no Section 179 or bonus: straight-line over five years, about 10% in year one.'; }
  else if(heavy){ ded = price*use; why='Over 6,000 lb and more than 50% business use: Section 179 plus 100% bonus depreciation can write off the business share in year one.'; }
  else { ded = Math.min(price*use, R.veh.cap1Bonus*use); why=`Cars and light trucks are capped at ${$(R.veh.cap1Bonus)} in year one (times business use), even with bonus.`; }
  return {price, use, heavy, over50, ded, why};
}

/* Core: one full 2027 projection. adj = what a strategy changes. */
function compute(I, adj={}){
  const st=I.status, mfs=st==='mfs', joint=st==='mfj';
  const extraExp = n(adj.extraExp);
  const profit = n(I.revenue) - n(I.expenses) - extraExp;
  // Self-employment tax (Schedule SE)
  let netSE = profit>0 ? profit*0.9235 : 0; if(netSE<400) netSE=0;
  const ssWages = n(I.wages)+n(I.w2k);
  const ssTax = Math.min(netSE, Math.max(0, R.ssBase-ssWages))*0.124;
  const medTax = netSE*0.029;
  const seTax = ssTax+medTax, halfSE = seTax/2;
  const addlMed = 0.009*Math.max(0, ssWages+netSE-R.medThr[st]);
  // Self-employed retirement plan (Solo 401k / SEP), HSA, IRA
  const plan = n(adj.planDefer)+n(adj.planEmployer);
  const sehiDed = Math.min(n(I.sehi), Math.max(0, profit-halfSE-plan));
  const hsaLim = I.hdhp==='none'?0:(R.hsa[I.hdhp]+(n(I.age)>=55?R.hsa.catch:0));
  const hsaDed = Math.min(hsaLim, n(I.hsa)+n(adj.hsaAdd));
  const iraDed = n(adj.iraDed);
  // Capital gains
  const capNet = n(I.ltcg)+n(I.stcg)-n(adj.harvest);
  const capInc = capNet>=0 ? capNet : Math.max(capNet, mfs?-1500:-3000);
  const prefGain = Math.max(0, Math.min(n(I.ltcg), capNet));
  const ordInv = n(I.interest);
  const AGI = n(I.wages)+profit+ordInv+n(I.qdiv)+capInc-halfSE-plan-sehiDed-hsaDed-iraDed;
  // Deductions
  const ppl65 = (n(I.age)>=65?1:0)+(joint&&n(I.spouseAge)>=65?1:0);
  const married = joint||mfs;
  const stdDed = R.std[st] + ppl65*(married?R.addlStd.married:R.addlStd.unmarried);
  const capBase = mfs?R.salt.cap/2:R.salt.cap, thr=mfs?R.salt.thr/2:R.salt.thr, floor=mfs?R.salt.floor/2:R.salt.floor;
  const saltCap = Math.max(floor, capBase-0.3*Math.max(0,AGI-thr));
  const saltAllowed = Math.min(n(I.salt), saltCap);
  const charityItem = Math.max(0, n(I.charity)-0.005*Math.max(0,AGI));
  const itemized = saltAllowed+n(I.mortgage)+charityItem;
  const useItem = itemized>stdDed;
  const deduction = useItem?itemized:stdDed;
  const charityStd = useItem?0:Math.min(n(I.charity), R.charityStd[st]);
  const senior = st==='mfs' ? 0 : Math.max(0, ppl65*R.senior.amt - R.senior.rate*Math.max(0,AGI-R.senior.thr[st]));
  const tiPre = Math.max(0, AGI-deduction-charityStd-senior);
  // QBI (Form 8995): assumes no employees' W-2 wages or business property
  const qbiAmt = profit>0 ? profit-halfSE-sehiDed-plan : 0;
  let qbiDed = 0.2*Math.max(0,qbiAmt);
  const qt=R.qbiThr[st], qr=R.qbiRange[st];
  if(tiPre>qt){ qbiDed *= Math.max(0, 1-(tiPre-qt)/qr); }
  if(qbiAmt>=R.qbiMinQ) qbiDed = Math.max(qbiDed, R.qbiMinDed);
  const prefAll = n(I.qdiv)+prefGain;
  qbiDed = Math.min(qbiDed, 0.2*Math.max(0, tiPre-prefAll));
  const taxable = Math.max(0, tiPre-qbiDed);
  // Income tax with capital-gains bands
  const pref = Math.min(taxable, prefAll), ordinary = taxable-pref;
  const [z,f] = R.cg[st];
  const at0 = Math.min(pref, Math.max(0, z-ordinary));
  const at15 = Math.min(pref-at0, Math.max(0, f-ordinary-at0));
  const at20 = pref-at0-at15;
  const incomeTax = bracketTax(ordinary, st) + at15*0.15 + at20*0.20;
  // NIIT
  const nii = ordInv+n(I.qdiv)+Math.max(0,capNet);
  const niit = 0.038*Math.min(nii, Math.max(0, AGI-R.medThr[st]));
  // Credits
  const kids=n(I.kids), od=n(I.otherDeps);
  const over = Math.max(0, AGI-R.ctcThr[st]);
  const phase = Math.ceil(over/1000)*50;
  const credTotal = Math.max(0, kids*R.ctc+od*R.odc-phase);
  const credApplied = Math.min(credTotal, incomeTax);
  const kidsPart = Math.min(credTotal, kids*R.ctc);
  const earned = n(I.wages)+netSE-halfSE;
  const refundable = Math.min(Math.max(0, kidsPart-credApplied), kids*R.ctcRef, 0.15*Math.max(0, earned-2500));
  const fed = incomeTax-credApplied+seTax+addlMed+niit-refundable;
  const state = n(I.stateRate)/100*Math.max(0, AGI);
  return {profit,netSE,ssTax,medTax,seTax,halfSE,addlMed,plan,sehiDed,hsaDed,iraDed,capInc,AGI,stdDed,itemized,useItem,deduction,charityStd,senior,
    tiPre,qbiAmt,qbiDed,taxable,pref,ordinary,at0,incomeTax,niit,credTotal,credApplied,refundable,fed,state,total:fed+state,
    bracket:marginalBracket(ordinary,st), saltCap};
}

/* Safe harbor & payment plan */
function payPlan(I, B){
  const wh=n(I.withholding);
  const prior = I.priorTax===''||I.priorTax==null ? null : n(I.priorTax);
  const cur90 = 0.9*B.fed;
  const priorReq = prior==null?null:prior*(I.priorHigh?1.1:1);
  let required = priorReq==null?cur90:Math.min(cur90, priorReq);
  let method = priorReq==null?'90% of 2027 tax':(priorReq<cur90?(I.priorHigh?'110% of 2026 tax':'100% of 2026 tax'):'90% of 2027 tax');
  const owedAtFiling = B.fed-wh;
  if(prior===0){ required=0; method='No 2026 tax (exempt if 2026 was a full 12-month year)'; }
  let est = Math.max(0, required-wh);
  if(owedAtFiling<1000){ est=0; method='Under $1,000 due after withholding: no estimates needed'; }
  return {wh, required, method, est, qtr:est/4, owedAtFiling, balanceApr:B.fed-wh-est};
}

/* Strategies: each re-runs compute() with one change */
function strategies(I, B){
  const S=[]; const st=I.status, joint=st==='mfj';
  const save = A => B.total - compute(I, A).total;
  const age=n(I.age);
  const catchK = age>=60&&age<=63?R.catch6063:(age>=50?R.catch50:0);
  const budget=n(I.budget);
  const room = Math.max(0, B.profit-B.halfSE);

  // Retirement
  if(budget>0){
    const maxDefer = Math.max(0, Math.min(R.k401+catchK-n(I.w2k), room));
    const maxEmp = Math.max(0, Math.min(0.2*room, R.dc415-maxDefer));
    const soloMax = Math.min(room, maxDefer+maxEmp);
    const sepMax = Math.min(0.2*room, R.dc415);
    // Traditional IRA deductibility
    const iraLim = R.ira+(age>=50?R.iraCatch:0);
    let iraFrac=1;
    if(I.covered){ const [a,b]=R.iraPh[st]; iraFrac = B.AGI<=a?1:(B.AGI>=b?0:(b-B.AGI)/(b-a)); }
    const iraDedMax = Math.round(iraLim*iraFrac/10)*10;
    let choice, A, amt;
    if(soloMax>0){
      const d=Math.min(budget, maxDefer), e=Math.min(budget-d, maxEmp);
      amt=d+e; A={planDefer:d,planEmployer:e}; choice='Solo 401(k)';
    } else if(iraDedMax>0){ amt=Math.min(budget,iraDedMax); A={iraDed:amt}; choice='Traditional IRA'; }
    if(A){
      const s=save(A), W=compute(I,A);
      const ml=R.match[st]; const mAGI=W.AGI;
      const fr = mAGI<=ml[0]?1:(mAGI>=ml[1]?0:(ml[1]-mAGI)/(ml[1]-ml[0]));
      const matchAmt = 0.5*Math.min(2000, amt)*fr;
      S.push({t:`Put ${$(amt)} into a ${choice}`, save:s, conf:'high',
        what:`Open a ${choice}${choice==='Solo 401(k)'?' (a 401(k) for a one-person business) at a brokerage':''} and contribute ${$(amt)} of your ${$(budget)} budget as pre-tax money. ${choice==='Solo 401(k)'?`Your room this year: up to ${$(maxDefer)} as "employee" deferrals (shared with any 401(k) at your job) plus about ${$(maxEmp)} as the business's 20% contribution, ${$(soloMax)} in total. A SEP-IRA is simpler but allows only about ${$(sepMax)}.`:''} A traditional IRA would allow ${$(iraLim)}${I.covered?`, of which about ${$(iraDedMax)} is deductible at your income`:''}.${matchAmt>0?` You'd also qualify for about ${$(matchAmt)} from the new federal Saver's Match, deposited into your account.`:''}`,
        risk:`Money is locked until 59½ (with exceptions). Pre-tax saving pays off most when your rate today (${pct(B.bracket)} bracket) is higher than in retirement; at 10-12%, a Roth contribution may be better even though it saves nothing now.`,
        when:choice==='Solo 401(k)'?'Open the plan by Dec 31, 2027. Employer part can go in up to the April 2028 filing deadline (October with an extension).':'Contribute by the April 2028 filing deadline.',
        math:`Tax without: ${$(B.total)} · with ${$(amt)} contributed: ${$(W.total)} · difference ${$(s)}`});
    }
  }
  // HSA
  if(I.hdhp!=='none'){
    const lim=R.hsa[I.hdhp]+(age>=55?R.hsa.catch:0); const add=Math.max(0, lim-n(I.hsa));
    if(add>0){ const s=save({hsaAdd:add});
      S.push({t:`Fill your HSA to ${$(lim)}`, save:s, conf:'high',
        what:`Add ${$(add)} more to a Health Savings Account. It's deductible now, grows tax-free, and comes out tax-free for medical costs.`,
        risk:`You must be covered by an HSA-eligible plan for the months you contribute. Some states (CA, NJ) tax HSAs. It doesn't reduce self-employment tax.`,
        when:'By the April 2028 filing deadline (Form 8889).', math:`Tax without: ${$(B.total)} · with ${$(B.total-s)} · saves ${$(s)}`}); }
  }
  // Home office
  if(n(I.sqft)>0 && B.profit>0){
    const ded=Math.min(n(I.sqft),R.homeMax)*R.homeRate; const s=save({extraExp:Math.min(ded,B.profit)});
    S.push({t:`Claim the home office (${$(ded)})`, save:s, conf:'high',
      what:`Use the simplified method: $5 × ${Math.min(n(I.sqft),R.homeMax)} sq ft (300 max). No receipts for rent or utilities needed.`,
      risk:`The space must be used regularly and only for the business. A spare bedroom that doubles as a guest room doesn't qualify.`,
      when:'Claimed on your 2027 Schedule C. Measure and photograph the space in January.', math:`$5 × ${Math.min(n(I.sqft),R.homeMax)} = ${$(ded)} deduction → saves ${$(s)}`});
  }
  // Bookkeeping
  if(B.profit>0){
    const s=save({extraExp:Math.min(1000,B.profit)});
    S.push({t:'Track every business cost', save:s, unit:'per $1,000', conf:'med',
      what:`Each $1,000 of real costs you record and can prove lowers your tax by about ${$(s)}. That covers income tax, self-employment tax and state tax. People new to bookkeeping most often miss the business share of their phone and internet, software subscriptions, mileage, bank and payment fees, and small equipment.`,
      risk:'Only real, ordinary and necessary business costs count, and you need receipts. Personal spending run through the business is the most common audit issue.',
      when:'All year. Do a monthly 15-minute review.', math:`Marginal cost of $1,000 more profit: ${$(s)} (${pct(s/1000)})`});
  }
  // Loss harvesting
  if(n(I.unrealLoss)>0){
    const h=n(I.unrealLoss); const s=save({harvest:h});
    S.push({t:`Sell losing investments (${$(h)} of losses)`, save:s, conf:'med',
      what:`Realized losses cancel out your gains first, then up to $3,000 of other income. Anything left carries forward to later years.`,
      risk:`Wash-sale rule: if you buy the same or a nearly identical investment within 30 days before or after, the loss is disallowed. Reinvest in something similar but not identical.`,
      when:'Trades must settle by Dec 31, 2027.', math:`Tax without: ${$(B.total)} · with: ${$(B.total-s)} · saves ${$(s)}`});
  }
  // 0% capital gains room
  const zr = R.cg[st][0]-B.taxable;
  if((n(I.ltcg)>0||n(I.qdiv)>0||n(I.unrealLoss)>0) && zr>0){
    S.push({t:'Use the 0% capital-gains band', save:0, unit:'later', conf:'med',
      what:`Your taxable income leaves about ${$(zr)} of room in the 0% federal rate for long-term gains. Selling winners held over a year up to that amount, then buying back, resets your cost basis tax-free.`,
      risk:'State tax may still apply. Realizing gains raises AGI, which can shrink credits or the Saver\'s Match.',
      when:'Before Dec 31, 2027, once your income for the year is clearer.', math:`0% band ends at ${$(R.cg[st][0])} taxable income − your ${$(B.taxable)} = ${$(zr)} room`});
  }
  // Charity bunching
  if(n(I.charity)>0 && !B.useItem && B.itemized>0.75*B.stdDed){
    S.push({t:'Bunch charitable giving', save:0, unit:'2-yr plan', conf:'med',
      what:`Your itemized total (${$(B.itemized)}) is close to the standard deduction (${$(B.stdDed)}). Giving two years of donations in one year, for example through a donor-advised fund, can push you over the standard deduction every other year.`,
      risk:'From 2026, gifts are deductible only above 0.5% of AGI for itemizers. A donor-advised fund gift is irrevocable.', when:'Before Dec 31, 2027.', math:`Gap to cover: ${$(B.stdDed-B.itemized)}`});
  }
  // S-corp
  if(B.profit>=50000){
    const salary=0.6*B.profit, admin=2500;
    const ssWages=n(I.wages)+n(I.w2k);
    const fica = Math.min(salary, Math.max(0, R.ssBase-ssWages))*0.124 + salary*0.029;
    const net = B.seTax-fica-admin;
    S.push({t:'Ask about electing S-corp status', save:Math.max(0,net), conf:'low',
      what:`An LLC can elect to be taxed as an S-corp. You pay yourself a reasonable salary and take the rest as distributions without self-employment tax. With a ${$(salary)} salary (60% of profit, an assumption) and about ${$(admin)} a year for payroll and the extra return, the rough net is ${$(net)}.`,
      risk:'More paperwork, a separate return, payroll, and state fees. The salary must be reasonable for your work. It also changes your QBI deduction and future Social Security. Below about $60–80k profit it often doesn\'t pay.',
      when:'Election (Form 2553) by March 15, 2027 to cover all of 2027.', math:`SE tax now ${$(B.seTax)} − payroll tax on salary ${$(fica)} − admin ${$(admin)} = ${$(net)}`});
  }
  // Vehicle: buying one, and mileage vs actual costs
  const V = vehicleBuy(I);
  if(V && V.ded>0 && B.profit>0){
    const s=save({extraExp:Math.min(V.ded, B.profit)});
    S.push({t:`Buy the ${V.heavy?'heavy vehicle':'vehicle'} in 2027, deduct ${$(V.ded)}`, save:s, conf:V.over50?'med':'low', id:'veh',
      what:`Placed in service in 2027 at ${pct(V.use)} business use. ${V.why} Cash out ${$(V.price)}, tax back about ${$(s)}: the write-off lowers the cost, it does not pay for the vehicle.`,
      risk:'If business use drops to 50% or less in the next five years, part of the write-off comes back as income. Keep a mileage log. You cannot switch this vehicle to standard mileage later. Selling it later makes the write-off taxable again.',
      when:'Buy and start using it for work by Dec 31, 2027. Claim on Form 4562.', math:`${$(V.price)} × ${pct(V.use)} business use → ${$(V.ded)} year-one deduction`});
  }
  const carLine = bizCosts(I).lines.find(l=>l.k==='cCar');
  const miles=n(I.vMiles), actualCar = n(I.cCar)*12*(I.cCarPct===''||I.cCarPct==null?1:n(I.cCarPct)/100);
  if(miles>0 && B.profit>0){
    const mileDed = miles*R.veh.mileRate, useMiles = I.vMethod==='miles';
    const other = useMiles ? actualCar : mileDed, now = carLine.counts;
    if(other>now){
      const s=save({extraExp:Math.min(other-now, B.profit)});
      S.push({t:useMiles?`Track actual car costs instead of mileage`:`Use standard mileage: ${$(mileDed)}`, save:s, conf:'med',
        what:`Standard mileage gives ${$(mileDed)} (${miles.toLocaleString('en-US')} miles at ${Math.round(R.veh.mileRate*100)}¢). Actual costs give ${$(actualCar)} for the business share of gas, repairs, insurance and depreciation.`,
        risk:'For a car you own, standard mileage must be chosen in the first year you use it for business. Either way you need a mileage log. Parking and tolls count on top of either.',
        when:'Choose when you file. Log miles from January 1.', math:`${$(other)} − ${$(now)} = ${$(other-now)} more deduction`});
    }
  }
  S.sort((a,b)=>b.save-a.save);
  // Penalty avoidance always at the end of the money list
  S.push({t:'Pay on time with safe harbor', save:0, unit:'avoids penalty', conf:'high', id:'sh',
    what:'Pay the quarterly amounts in the calendar below, or raise the withholding at your job instead (file a new W-4 with an extra amount per paycheck). Withholding counts as if paid evenly through the year, so it can catch you up late in the year.',
    risk:'The IRS charges interest-like penalties on each late quarter. Your state has its own estimate schedule.', when:'April 15, June 15, Sept 15, 2027 and Jan 18, 2028.', math:''});
  return S;
}

/* formatting */
function $(v){ const s=Math.round(Math.abs(n(v))).toLocaleString('en-US'); return (v<-0.5?'−$':'$')+s; }
function pct(v){ return (n(v)*100).toFixed(1).replace(/\.0$/,'')+'%'; }

const api = { R, COSTS, TRADES, IDEAS, NOT_DEDUCTIBLE, lineSavings, tradeCosts, bracketTip, bizCosts, vehicleBuy, compute, payPlan, strategies, bracketTax, fmtMoney: $, fmtPct: pct };
if (typeof module !== "undefined" && module.exports) module.exports = api;
else root.TaxEngine = api;
})(typeof window !== "undefined" ? window : globalThis);
