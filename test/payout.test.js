import test from "node:test";
import assert from "node:assert/strict";
import { calculatePayouts, DEFAULT_RATES } from "../src/payout.js";

const member = (id, name, role, parentId) => ({ id, name, role, parentId });
const company = member("co", "Company", "company", null);
const buildChain = (depth = 7) => {
  const members = [company, member("fr", "Franchisee", "franchisee", "co"), member("dsa", "DSA", "dsa", "fr")];
  let parent = "dsa";
  for (let i = 1; i <= depth; i++) { const id = "c" + i; members.push(member(id, "Customer " + i, "customer", parent)); parent = id; }
  return members;
};
const loansFor = (n, amount = 100000) => Array.from({ length: n }, (_, i) =>
  ({ id: "l" + (i + 1), customerId: "c" + (i + 1), status: "disbursed", disbursedAmount: amount }));

test("Customer payout excludes level 6+; DSA and Franchisee continue at 0.25%", () => {
  const members = buildChain(7), loans = loansFor(7), r = calculatePayouts({ members, loans });
  const c1 = r.customerResults.find(x => x.memberId === "c1");
  assert.equal(c1.eligibleLoanVolume, 500000);
  assert.equal(c1.payout, 2500);
  assert.equal(r.dsaResults[0].payout, 4250);
  assert.equal(r.franchiseeResults[0].payout, 4250);
});

test("A level-6 customer earns on their own level 1-5 downline, but is excluded from the earlier upline's 5 levels", () => {
  const r = calculatePayouts({ members: buildChain(7), loans: loansFor(7) });
  const c1 = r.customerResults.find(x => x.memberId === "c1");
  const c6 = r.customerResults.find(x => x.memberId === "c6");
  // c7 is level 6 below c1 (not eligible for c1), but level 1 below c6 (eligible for c6).
  assert.equal(c1.lines.some(x => x.customerId === "c7"), false);
  assert.equal(c6.eligibleLoanVolume, 100000);
  assert.equal(c6.payout, 500);
  assert.equal(c6.lines[0].customerId, "c7");
});

test("Each customer restarts its own 5-level referral depth", () => {
  const r = calculatePayouts({ members: buildChain(7), loans: loansFor(7) });
  const c3 = r.customerResults.find(x => x.memberId === "c3");
  assert.equal(c3.eligibleLoanVolume, 400000);
  assert.equal(c3.payout, 2000);
});

test("Unlimited direct referral branches are included up to 5 levels", () => {
  const members = [company, member("fr", "Franchisee", "franchisee", "co"), member("dsa", "DSA", "dsa", "fr"), member("hub", "Hub", "customer", "dsa")];
  const loans = [];
  for (let i = 1; i <= 12; i++) {
    members.push(member("x" + i, "Branch " + i, "customer", "hub"));
    loans.push({ id: "loan" + i, customerId: "x" + i, status: "disbursed", disbursedAmount: 10000 });
  }
  const r = calculatePayouts({ members, loans });
  const hub = r.customerResults.find(x => x.memberId === "hub");
  assert.equal(hub.directReferrals, 12);
  assert.equal(hub.eligibleLoanVolume, 120000);
  assert.equal(hub.payout, 600);
});

test("Only disbursed loans count and duplicate loan IDs are rejected", () => {
  const members = buildChain(1);
  const loans = [
    { id: "ok", customerId: "c1", status: "disbursed", disbursedAmount: 50000 },
    { id: "pending", customerId: "c1", status: "approved", disbursedAmount: 99999 },
  ];
  assert.equal(calculatePayouts({ members, loans }).totalDisbursement, 50000);
  assert.throws(() => calculatePayouts({ members, loans: [loans[0], loans[0]] }), /duplicate loan id/);
});

test("Excel rates are applied; level 6 onward uses 0.25%", () => {
  assert.deepEqual([...DEFAULT_RATES.dsa], [1.25, 1, 0.75, 0.5, 0.25]);
  assert.equal(DEFAULT_RATES.beyondLevelFive, 0.25);
  const r = calculatePayouts({ members: buildChain(6), loans: loansFor(6, 500000) });
  assert.equal(r.dsaResults[0].byDepth.find(x => x.level === 6).rate, 0.25);
});

test("Total payout to all recipients on any one loan is capped at 3%", () => {
  const members = buildChain(7);
  const loans = loansFor(7, 1000000);
  const r = calculatePayouts({ members, loans });
  const loanId = "l7";
  const lines = [...r.customerResults, ...r.dsaResults, ...r.franchiseeResults]
    .flatMap(result => result.lines)
    .filter(line => line.loanId === loanId);
  const totalForLoan = lines.reduce((sum, line) => sum + line.payout, 0);
  assert.ok(totalForLoan <= 30000.01, "aggregate recipient payout must not exceed 3% of 1,000,000");
  assert.equal(totalForLoan, 30000);
  assert.ok(lines.every(line => line.rate >= 0));
});
