# Study plan: production ("Make"), using Carbon as the reference

**Date**: 2026-12-24
**Status**: Draft. A plan for research only. It approves no code, no migration and no dependency.
**Reference product**: Carbon, `github.com/crbnos/carbon` at commit `dcaefd2c4bbc318df9bf4c0d0cb15919ad38d1f1` (2026-12-24)
**Produces**: the Make blueprint, `.ai/specs/make/`. The feature spec is written from the blueprint, with `om-spec-writing`.

## 1. Goal

Produce a blueprint so exact that an engineer or agent who has **never seen Carbon** can build production in Flexmatica and get the same results.

"The same" means the same **behavior and numbers**: statuses, transitions, quantities, costs, stock, refusals and reversals. It does not mean the same screens, wording, table layout or code. Where Flexmatica should differ, the blueprint says so and why (section 9).

### Done means

| # | Test | Pass |
|---|---|---|
| G1 | Every rule has an ID, evidence and at least one test vector | 100% |
| G2 | Open questions in the part being delivered | 0 |
| G3 | Vectors replayed in Carbon give the recorded result, or the difference is a listed decision | 100% |
| G4 | **Blind build**: a fresh session, given only the blueprint, writes the pure rules (quantities, costs, transitions) and runs the vectors | 100% pass, with no question that the blueprint should have answered |
| G5 | Every rule names the Flexmatica command, record and event that carries it | 100% |
| G6 | Similarity check: no Carbon code, SQL, table definitions, help text or screenshots in the blueprint | 0 findings |

G4 is the real exam. If the blind build has to guess, the blueprint is not finished.

## 2. Licence rules

Carbon is AGPLv3, and its files state that ports stay under it. `packages/ee` and `*.ee.*` files need a commercial licence even to run. So the work is split in two roles. A lawyer should confirm this approach before anything is sold.

| | Study role | Build role |
|---|---|---|
| Uses the docs and a running Carbon | Yes | No |
| Reads AGPL source | Only for a question that docs and observation leave open | **Never** |
| Opens or runs `packages/ee`, `*.ee.*` | **Never** | **Never** |
| Writes | Facts in our own words: rules, formulas, state tables, vectors | Code, from the blueprint only |

- The build role is a **new session** without the Carbon clone, these notes or this conversation. The session that wrote this plan has read Carbon's docs and a few source files, so it must not be the builder.
- Run Carbon with `CARBON_EDITION="community"` only. `.env.example` already sets this. Check it before the first boot. A screen that asks for an upgrade is out of scope and is not worked around.
- Our data model is designed from the rules and Open Mercato conventions, not from Carbon's tables.
- Raw captures and screenshots stay outside this repository.

## 3. Evidence

| Grade | Meaning | Enough on its own? |
|---|---|---|
| **O** Observed | Seen in a running Carbon, with inputs and results written down | Yes |
| **D** Documented | Stated in Carbon's docs | For wording and intent. Numbers and refusals also need O |
| **R** Read | Learned from AGPL source, described in our words | Only with an O that agrees |
| **I** Inferred | Our conclusion | No. It stays an open question |

When sources disagree, O wins and the conflict is logged. Docs and code change daily, so everything refers to the commit above. Moving to a newer commit means replaying all vectors.

### Rule card

Every rule is recorded in this form. This one is an example, still open:

```text
ID          MK-SCR-002
Rule        A scrapped unit never counts toward the target of the job.
Given       Job of 50. 48 good and 2 scrapped are reported.
Then        The operation is not finished. 2 more good units are needed.
Formula     remaining = target - good            (scrap is not in it)
Refusals    Scrap without a reason is refused.
Reversal    Undoing the scrap: see MK-SCR-006.
Evidence    D: reference/scrap.  O: pending, vector V05.
Flexmatica  command make.jobs.report, record make_job_reports
Status      OPEN until V05 has run
```

## 4. What Flexmatica already decides

Checked in our code on `main` today. These are the places where production would go wrong if built without care, so the blueprint must answer each one.

| ID | Fact | Where | The blueprint must decide |
|---|---|---|---|
| F1 | **The ledger would book production wrongly.** Any stock movement that does not come from `stock_shipping` or `purchasing` gets a `stock` entry. A `receipt` goes against **opening balances**, an `adjust` against **inventory adjustments** | `accounting/lib/documents.ts` (`DOCUMENTS`), `accounting/lib/drafts.ts` (`stock`) | A `make` movement source, its own posting kinds, and what counts as one document |
| F2 | There is no work-in-process role in the chart of accounts | `accounting/lib/chart.ts` | A WIP role, or parts straight to finished goods while a job is open. Also how existing companies get the new account |
| F3 | A cost step is only `receipt` or `set` | `purchasing/data/entities.ts` (`CostKind`), `purchasing/lib/average.ts` | A `production` step that joins the average and can be voided |
| F4 | Voiding a step recalculates all later averages of that product | `averagesOf`, `recalculate` | What happens to jobs that already used a part whose average then changes: freeze or replay |
| F5 | Cost is a moving average per variant and company. No FIFO layers | `purchasing/lib/costs.ts` | Compare with Carbon on **Average** costing only |
| F6 | Stock commands cannot be undone. The ledger only grows, and a reversal is a counter-movement | `wms/commands/inventory-actions.ts`, header | A counter-movement for every production action, with the original cost |
| F7 | `wms.inventory.adjust` can join an open transaction, but `wms.inventory.receive` opens its own | same file | How 20 parts out and 1 product in succeed or fail together, and safe retries |
| F8 | Reservations accept `order`, `transfer`, `manual`, `checkout`. Movements accept `po`, `so`, `transfer`, `manual`, `qc`, `rma`. Neither knows a job | `wms/data/validators.ts` | `manual` plus metadata, or an upstream change |
| F9 | Received goods go straight to confirmed sales orders that wait, oldest first | `stock_shipping/subscribers/hold-after-*` | Finished goods for a make-to-order job, and parts that a job and a sales order both want |
| F10 | Stock quantities have 4 decimals. Costs are exact decimals | `wms/data/entities.ts` | Rounding of fractional parts, and where the remainder goes |
| F11 | Products already have units and conversions | `catalog/data/entities.ts` | Parts used in one unit and stocked in another |
| F12 | Staff, time entries, resources and availability exist | `staff`, `resources`, `planner` | Reuse for workers, time and work stations, or own records |

F6 to F8, F10 and F11 were read in Open Mercato 0.12.0. This app pins **0.11.0**. Recheck them in the installed version first (step 0.4).

## 5. Steps

Each step ends with a gate. No step starts before the gate before it has passed.

### Step 0. Set up the lab

1. Clone Carbon at the pinned commit in a scratch folder outside this repository.
2. Confirm the community edition. Start it with its own `scripts/cloud-dev.sh`, which is made for containers like this one. It needs Node 26.14, Docker and a random local `SESSION_SECRET`.
3. Create an **empty** company with Average costing and accounting set up. Demo data is only for looking around, because its history would disturb the numbers.
4. Install this app's packages and recheck F6 to F8, F10 and F11 in 0.11.0.
5. Write a recorder: for one action it saves the inputs, then stock, average cost, journal totals and statuses before and after, in our own field names.

**Gate 0**: V01 can be entered, run and recorded twice, with the same result.
**If it will not start here**: use Carbon's hosted 30-day trial. That needs an account from the owner, and may include paid features, which are then left alone.

### Step 1. Turn the docs into claims

Read the pages in section 6 and split them into single claims with a draft rule ID, grade D. Then list what the docs do not say.

**Gate 1**: every page is either claimed or marked out of scope, and every open question names the vector that will answer it.

### Step 2. Observe

Run the vectors of section 7, then the edge cases of each unit. Change one thing at a time. For every action, also try it twice, with too little stock, with two users at once, without permission, and undo it.

**Gate 2**: every rule in the part has grade O, or is on the short list for step 3.

### Step 3. Read source, only for what is left

One question at a time. Write down the question, the file and the answer in our words, then confirm the answer with a new observation.

**Gate 3**: no open question in the part.

### Step 4. Map to Flexmatica

For each rule: owner module, command, record, event, permission, posting and reversal. Answer F1 to F12. List the differences we choose.

**Gate 4**: G5 holds, and the owner has decided section 9.

### Step 5. Write and test the blueprint

Write the part, run the blind build (G4) in a fresh session, repair what it could not answer, and repeat until it passes. Then run the similarity check (G6).

**Gate 5**: G1 to G6 pass. Then `om-spec-writing` starts.

## 6. What to study

Sources are pages under `docs/content/docs/reference/` unless marked *guide* (`docs/content/guides/`). The questions are the ones the docs leave open.

### Part A. Make: parts lists, jobs, floor, stock, cost

| Unit | Sources | Questions to settle | Vectors |
|---|---|---|---|
| **A1 Parts lists** | methods, items, *guide* build | One active version or more? What does activating do to open jobs? Quantity per unit or per batch? Planned waste? Loops through several levels? | V01, V11, V12 |
| **A2 Operations and stations** | routings, work-centers | Is a job without operations allowed? How do setup and per-unit times add up? Which rate counts when it changes halfway? | V04 |
| **A3 Job lifecycle** | jobs, *guide* order | Full transition table: from, to, who, conditions, effects. What stays editable in each status? Can quantity change after work started? | V01, V08, V09 |
| **A4 The job's own copy** | methods, jobs | At which moment is it copied, creation or release? Can parts be swapped on one job? What does a refresh overwrite? | V11 |
| **A5 Using parts** | strict-backflush, jobs, *guide* floor | Taken per report, per operation or at completion? From which shelf first? Order of shelves when one is short? What if a part was partly issued by hand? | V01, V02, V03 |
| **A6 Worker screen** | mes, *guide* floor | Timer rules: two timers, forgotten timers, two workers on one job, end of shift. Can more than the target be reported? | V04, V07, V10 |
| **A7 Scrap** | scrap | **Does the cost of a scrapped unit go to an expense or into the good units?** The docs describe both a scrap account and WIP. Scrap halfway: which parts are used? | V05, V06 |
| **A8 Complete, reopen, cancel, close** | *guide* job-finish-close, production-record | Partial completion, then more. Reopen after the goods were shipped. Cancel with parts used: back to stock or written off? | V08, V09, V13 |
| **A9 Cost** | *guide* job-costing, accounting | Which moment sets the cost of a part? Late time entries. Rounding remainder. Parts without a known cost. Negative stock that is filled later at another price | V01, V03, V04, V14 |
| **A10 Lots, serials, expiry** | traceability, shelf-life, inventory | Does the product's expiry follow its oldest part? Splitting a lot. Which part went into which product, both ways | V15 |

### Part B. Guide: instructions, sub-parts, training

| Unit | Sources | Questions to settle |
|---|---|---|
| **B1 Sub-parts and kits** | methods, planning, *guide* build | When does a sub-part get its own job? How does its cost climb? Order of completion |
| **B2 Instructions and recorded steps** | assembly-instructions, jobs (procedures) | Step types, required steps, versions during a running job, what a skipped step blocks |
| **B3 Training** | training, permissions | Groups, periods, renewal, proof. The **training lock** has no reference that we found, so we design it: who may override, and what happens to a running timer when training expires |

### Part C. Plan: shortages, picking, planning, scheduling

| Unit | Sources | Questions to settle |
|---|---|---|
| **C1 Picking** | picking | When does a pick count as used? Leftovers. Partial picks |
| **C2 Planning** | planning, reordering, *guide* plan | Netting order, lead times, lot sizes, several levels, when suggestions change or disappear |
| **C3 Scheduling** | scheduling, work-centers | Finite or infinite capacity, priority, overlap, what a late job moves |

### Part D. Control: quality, rework, larger floors

| Unit | Sources | Questions to settle |
|---|---|---|
| **D1 Inspection and holds** | quality, inspections, issues | What a hold blocks, partial release, sampling |
| **D2 Rework** | mes, jobs | Returning to an earlier operation: quantities, extra parts, cost |
| **D3 Batches and kanban** | batching, kanban | Sharing time and cost between jobs in one batch |

**Across all parts**: permissions, audit history, notifications, numbering, file import, empty and error states, phone and tablet, five languages.

**Out of scope**: 3D assembly viewer, machine sensors, demand forecasting, console mode, outside processing, government contracting. The first is large and the next three have paid parts. A shared tablet with a PIN is still wanted, and is designed by us without looking at theirs.

Order: A is studied and delivered first. B, C and D get the claims pass (step 1) early, so that A does not block them, and the rest when their turn comes.

## 7. Test vectors

One product, few parts, numbers that can be checked by hand. **The expected results are our prediction.** A different result in Carbon is a finding, not a mistake.

**Table** = 4 legs at 5.00 + 1 top at 30.00 + 12 screws at 0.10 = **51.20** in parts.
**Start**: 300 legs, 60 tops, 1,000 screws, no tables. No labor unless stated.

| ID | Situation | Prediction |
|---|---|---|
| V01 | Make 50 | Parts used 200 / 50 / 600. Left 100 / 10 / 400. Job cost 2,560.00. 50 tables at 51.20 |
| V02 | Only 40 tops in stock, job of 50 | 10 tops short. Result depends on the negative stock setting: run both |
| V03 | 25 made. Then 200 legs arrive at 7.00, so legs average 6.00. Then 25 made | Legs cost 500.00 + 600.00. Job cost 2,660.00. 53.20 per table |
| V04 | V01 plus 10 hours at 20.00 | Job cost 2,760.00. 55.20 per table |
| V05 | 2 finished tables scrapped, 50 good ones made | Parts used 208 / 52 / 624. Left 92 / 8 / 376. Total 2,662.40. **Either** 53.248 per good table, **or** 51.20 and 102.40 as scrap expense |
| V06 | V05, then the scrap is undone | Exactly the state without the scrap, to the last decimal |
| V07 | Two workers report 30 each at the same moment, 50 wanted | Never silently 60. Record which one is refused or warned |
| V08 | 30 of 50 made, job ended | Parts for 30 used, cost 1,536.00. The rest of the hold is released |
| V09 | 20 made, then canceled | Record what happens to the 20 tables and to unfinished parts |
| V10 | The same report sent twice, as after a lost connection | Counted once |
| V11 | Parts list changes to 5 legs while a job runs | The running job keeps 4. The next job uses 5 |
| V12 | Fractions: one board makes 3 tables, make 3 | Record whether 1 board or 0.9999 is used, and where the rest goes |
| V13 | 50 made, 20 shipped, then reopened | Record what is refused. Stock never goes below zero without a warning |
| V14 | 10 tables in stock at 48.00, then V01 | 60 tables, average 50.666667, value 3,040.00 |
| V15 | Screws from two lots with different expiry dates | Each table can be traced to its lots, and each lot to its tables |

**Invariants**, checked after every vector:

- `INV-1` Quantity: start + in - used - scrapped = end, for each product and shelf.
- `INV-2` Value: parts out + labor = goods in + scrap + work in process + variance.
- `INV-3` The value of the stock equals the inventory account.
- `INV-4` A finished or closed job leaves nothing in work in process.
- `INV-5` Doing something and undoing it gives the state before, in quantity and value.

Vectors are kept as JSON with inputs, steps, expected and observed results, so the same file tests Carbon, the blind build and later Flexmatica itself.

## 8. The blueprint

```text
.ai/specs/make/
  00-overview.md         vocabulary, scope, how to read a rule card
  01-rules.md            all rule cards, by unit
  02-lifecycles.md       transition tables: job, operation, timer, parts list version
  03-quantities-costs.md formulas, rounding, order of steps, worked examples
  04-reversals.md        every action x how it is reversed x what blocks it
  05-data-model.md       our own records, constraints, indexes, scope
  06-commands-api.md     input, checks, effects, events, errors, permissions, retries
  07-ledger.md           posting for each event, with debit and credit
  08-screens.md          each screen: purpose, data, actions, all states. Our own design
  09-decisions.md        differences from the reference, and why
  10-evidence.md         coverage: rule, grade, vector, result
  vectors/*.json
```

For each command, `06` states preconditions, the exact order of effects, what happens in one transaction, the lock it takes, and what a second identical call does. "Validates the input" or "updates stock" is not precise enough.

## 9. Decisions for the owner

Not needed to start. They come up at gate 4, with the evidence. These are the starting proposals.

| # | Question | Proposal |
|---|---|---|
| Q1 | Cost of scrap | Show it separately, so owners see what waste costs |
| Q2 | Labor in the product cost | Off at first, can be switched on per company |
| Q3 | Parts run out | Warn and allow per company, refuse by default |
| Q4 | Job stages | Draft, Ready, In progress, Done, Canceled. Reopen instead of a separate Close, if INV-4 allows it |
| Q5 | A sales order and a job want the same parts | The first to reserve keeps them, and the shortage is shown on both |

## 10. Risks

| Risk | Answer |
|---|---|
| Carbon will not start here, or Node 26 can't be downloaded | Hosted trial, or run it on another computer |
| The study grows without end | Only part A goes deep. Every question must name a vector |
| We copy too much complexity | Gate 4 asks of every rule: would a shop of 10 people miss it? If not, it is listed and left out |
| Carbon has a mistake | Record it, and follow the invariants instead |
| We drift from the licence rules | Two roles, separate sessions, G6 |
| Nobody wants it | One real assembly shop looks at part A's screens before the build starts |

## Changelog

- 2026-12-24: first draft.
