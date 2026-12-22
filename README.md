# Self-Employed Tax Planner 2027

A free, single-page tax planner for US sole proprietors and single-member LLCs (Schedule C).
Live at **https://taxplan.unijv.com**.

Users enter rough numbers for their business, monthly costs, W-2 job, investments and savings, or import a bank or card statement. The page shows:

- a 3-step guide for first-timers: estimated income, then expenses, then deductions, then the plan; every amount can be typed per month or per year
- estimated 2027 federal + state tax, monthly set-aside, and safe-harbor quarterly payments
- strategies ranked by estimated savings (Solo 401(k)/SEP/IRA, HSA, home office, loss harvesting, 0% gains band, charity bunching, S-corp check)
- a cost list of 21 Schedule C lines, product cost (Part III) included, that applies the rules for them (meals count half, business-use % for phone, car and leases, no commuting)
- a kind-of-work picker (beauty, construction, rideshare, creative, consulting, cleaning, laundromat, restaurant, selling) that fills typical costs and names commonly missed write-offs
- write-off idea chips for each kind of work, plus costs the user names with their own % that counts, and a list of things people claim that don't count
- a write-offs table: spent, % that counts, write-off, tax saved per line and share of money in, with a copy-to-clipboard summary
- a 1099-K check that flags when the forms show more than the income entered
- a vehicle tab: standard mileage vs actual costs, and the year-one write-off for a vehicle bought in 2027 (Section 179 and 100% bonus over 6,000 lb, the §280F cap under it, straight line at 50% business use or less)
- what each $100 of cost saves at the user's bracket, with advice for that bracket
- a line-by-line baseline with IRS form references
- a dated 2027 calendar, assumptions, and questions for a CPA
- statement import: drop in one or more CSV exports from a bank or card (Chase, Amex, Bank of America, Capital One and most others), the page sorts each line into a Schedule C cost line or money in, flags lines that are often personal, and the user checks it before it fills the planner; amounts are scaled to a full year
- a plan file: save the inputs as a JSON file and open it again on any device
- benefits for certain income levels: Medicaid, CHIP, the health insurance credit, SNAP, WIC, school meals, housing vouchers, energy bills, Lifeline, child care and the EITC, each checked against the income in the plan and the household, with a link to the official page
- print or save as PDF, with a clean print layout

> **Educational estimate, not tax advice.** Nothing is filed. Inputs stay in the visitor's browser (`localStorage`) and come back on the next visit; imported statements are read on the device and never uploaded; no server, no tracking, no accounts.

## Project layout

```
index.html          the page: hero, planner, quarterly plan, ranked savings, write-offs, benefits, FAQ, breakdown
js/engine.js        tax math: pure functions, 2027 parameters in `R`
js/benefits.js      federal benefit income limits: pure functions, yearly figures in `P`
js/plan.js          reads the planner, renders the quarters, savings and breakdown; import dialog, plan file, print
js/importer.js      statement import: CSV parsing, column and sign detection, sorting rules, yearly summary
assets/             the design kit files the page loads (system, motion, layout, one moment)
favicon.svg, share.jpg  tab icon and link-preview image
tests/              node:test checks against hand-worked cases
CNAME               custom domain for GitHub Pages
.github/workflows/  test, then deploy to Pages on push to main
```

No build step and no runtime dependencies. Fonts (Familjen Grotesk, IBM Plex Mono) load from Google Fonts.

## Run locally

```bash
npm test     # tax math, statement import and benefit tests (Node 18+)
npm start    # serves http://localhost:8080
```

Or just open `index.html` in a browser.

## Publish on GitHub

1. Create an empty repo on GitHub (for example `taxplan`).
2. In this folder:
   ```bash
   git add .
   git commit -m "Initial tax planner 2027"
   git remote add origin https://github.com/<you>/taxplan.git
   git push -u origin main
   ```
3. On GitHub: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
   The workflow runs the tests and deploys on every push to `main`.

## Point taxplan.unijv.com at it

1. At your DNS provider for `unijv.com`, add a record:
   `CNAME  taxplan  →  <you>.github.io`
2. On GitHub: **Settings → Pages → Custom domain** → `taxplan.unijv.com`, save, wait for the DNS check, then tick **Enforce HTTPS**.

If you'd rather host it inside your existing web app, copy `index.html`, `favicon.svg`, `share.jpg`, `js/` and `assets/` into any static folder served at that host. It needs nothing else.

## Updating for a new tax year

Benefit limits live in the `P` object at the top of `js/benefits.js`: update the poverty guidelines each January, SNAP amounts each October, and the Medicaid state list when a state changes.

All yearly tax figures live in the `R` object at the top of `js/engine.js`. Each autumn:

1. Update brackets, standard deduction, capital-gains bands, QBI thresholds and CTC from the IRS inflation Rev. Proc. (October/November).
2. Update 401(k)/IRA/§415(c) limits (IRS notice, November), HSA limits (Rev. Proc., May) and the Social Security wage base (SSA, October).
3. Update the quarter dates and jobs in `js/plan.js` and the year labels in `index.html`.
4. Update the expected values in `tests/engine.test.js` and run `npm test`.

## Sources (2027)

- IRS Rev. Proc. 2026-35: brackets, standard deduction, capital gains, QBI, CTC
- IRS Notice 2026-66: retirement plan limits
- IRS Rev. Proc. 2026-24: HSA limits
- SSA: 2027 wage base $192,300
- HHS 2026 poverty guidelines, USDA SNAP limits (October 2026 to September 2027), IRS Rev. Proc. 2026-26 (health insurance credit), KFF Medicaid expansion list (November 2026)
- State rates: Tax Foundation, State Individual Income Tax Rates and Brackets 2026, plus changes enacted since (AR, GA, SC, UT for 2026; CO, HI, IN, MS, MT, NC, NE, NY for 2027)
- Public Law 119-21: SALT cap, senior deduction, non-itemizer charity deduction, Saver's Match timing

## Known limits

State tax is a flat rate of AGI. Picking a state fills in a typical rate: that state's tax on a single filer with $60,000 of income, city and county tax left out. The brackets behind it are in `tests/states.test.js`; update them each January. Not modeled in the tax total: AMT, EITC (estimated in the benefits section only), education/energy/child-care credits, tips and overtime deductions, rental income and its depreciation, NOLs, multi-state income.

## License

MIT. See [LICENSE](LICENSE). The design files in `assets/` come from taste-skill, also MIT: see [assets/LICENSE.txt](assets/LICENSE.txt).
