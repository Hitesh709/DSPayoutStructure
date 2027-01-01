import test from 'node:test';
import assert from 'node:assert/strict';
import { calculatePayouts, DEFAULT_RATES } from '../src/payout.js';

const member = (id, name, role, parentId) => ({ id, name, role, parentId });
const company = member('co', 'Company', 'company', null);
const buildChain = (depth = 7) => {
  const members = [company, member('fr', 'Franchisee', 'franchisee', 'co'), member('dsa', 'DSA', 'dsa', 'fr')];
  let parent = 'dsa';
  for (let i = 1; i <= depth; i++) { const id = 'c' + i; members.push(member(id, 'Customer ' + i, 'customer', parent)); parent = id; }
  return members;
};
const loansFor = (n, amount = 100000) => Array.from({ length: n }, (_, i) =>
  ({ id: 'l' + (i + 1), customerId: 'c' + (i + 1), status: 'disbursed', disbursedAmount: amount }));
const allLines = result => [...result.customerResults, ...result.dsaResults, ...result.franchiseeResults].flatMap(row => row.lines);

test('Each disbursed loan uses configured rates without forced 3% scaling', () => {
  const loans = loansFor(7, 1000000);
  const result = calculatePayouts({ members: buildChain(7), loans });
  const expectedByLoan = [25000, 25000, 25000, 25000, 25000, 30000, 35000];
  for (const [index, loan] of loans.entries()) {
    const total = allLines(result).filter(line => line.loanId === loan.id).reduce((sum, line) => sum + line.payout, 0);
    assert.equal(total, expectedByLoan[index]);
  }
  assert.equal(result.totalPayout, 190000);
});

test('Customer payout depth remains limited to five downline customer levels', () => {
  const result = calculatePayouts({ members: buildChain(7), loans: loansFor(7) });
  const c1 = result.customerResults.find(row => row.memberId === 'c1');
  assert.equal(c1.lines.some(line => line.customerId === 'c7'), false);
  const c6 = result.customerResults.find(row => row.memberId === 'c6');
  assert.equal(c6.lines[0].customerId, 'c7');
  assert.equal(c6.lines[0].level, 1);
});

test('Each customer restarts their own referral depth and includes only levels 1 to 5', () => {
  const result = calculatePayouts({ members: buildChain(7), loans: loansFor(7) });
  const c3 = result.customerResults.find(row => row.memberId === 'c3');
  assert.ok(c3.lines.every(line => line.level <= 5));
  assert.equal(c3.lines.some(line => line.customerId === 'c7'), true);
});

test('Unlimited direct referral branches are counted and configured rates are preserved', () => {
  const members = [company, member('fr', 'Franchisee', 'franchisee', 'co'), member('dsa', 'DSA', 'dsa', 'fr'), member('hub', 'Hub', 'customer', 'dsa')];
  const loans = [];
  for (let i = 1; i <= 12; i++) {
    members.push(member('x' + i, 'Branch ' + i, 'customer', 'hub'));
    loans.push({ id: 'loan' + i, customerId: 'x' + i, status: 'disbursed', disbursedAmount: 10000 });
  }
  const result = calculatePayouts({ members, loans });
  const hub = result.customerResults.find(row => row.memberId === 'hub');
  assert.equal(hub.directReferrals, 12);
  assert.equal(hub.referralCustomers, 12);
  for (const loan of loans) assert.equal(allLines(result).filter(line => line.loanId === loan.id).reduce((sum, line) => sum + line.payout, 0), 275);
});

test('Only disbursed loans count; duplicate loan IDs are rejected', () => {
  const members = buildChain(1);
  const loans = [
    { id: 'ok', customerId: 'c1', status: 'disbursed', disbursedAmount: 50000 },
    { id: 'pending', customerId: 'c1', status: 'approved', disbursedAmount: 99999 },
  ];
  assert.equal(calculatePayouts({ members, loans }).totalDisbursement, 50000);
  assert.equal(calculatePayouts({ members, loans }).totalPayout, 1500);
  assert.throws(() => calculatePayouts({ members, loans: [loans[0], loans[0]] }), /duplicate loan id/);
});

test('Configured tier defaults remain available as the relative payout split', () => {
  assert.deepEqual([...DEFAULT_RATES.dsa], [1.25, 1, 0.75, 0.5, 0.25]);
  assert.deepEqual([...DEFAULT_RATES.franchisee], [1.25, 1, 0.75, 0.5, 0.25]);
  assert.equal(DEFAULT_RATES.customer, 0.5);
  assert.equal(DEFAULT_RATES.beyondLevelFive, 0.25);
});
