import test from 'node:test';
import assert from 'node:assert/strict';
import { calculatePayouts } from '../src/payout.js';
import { editCustomer, deleteCustomer } from '../src/customer-management.js';

const members = [
  { id: 'co', name: 'Company', role: 'company', parentId: null },
  { id: 'fr', name: 'Franchisee One', role: 'franchisee', parentId: 'co' },
  { id: 'dsa', name: 'DSA One', role: 'dsa', parentId: 'fr' },
  { id: 'c1', name: 'Customer One', role: 'customer', parentId: 'dsa', referralCode: 'CU-001' },
];
const loans = [{ id: 'loan-1', customerId: 'c1', status: 'disbursed', disbursedAmount: 600000 }];

test('Company payout is exactly 3%: ₹6 lakh disbursement yields ₹18,000', () => {
  const result = calculatePayouts({ members, loans });
  assert.equal(result.totalDisbursement, 600000);
  assert.equal(result.totalPayout, 18000);
  assert.equal(result.netAfterPayout, 582000);
  assert.equal(result.totalPayout / result.totalDisbursement * 100, 3);
});

test('Each individual loan receives exactly 3% total payout across all recipients', () => {
  const multiLoans = [
    { id: 'loan-1', customerId: 'c1', status: 'disbursed', disbursedAmount: 100000 },
    { id: 'loan-2', customerId: 'c1', status: 'disbursed', disbursedAmount: 250000 },
  ];
  const result = calculatePayouts({ members, loans: multiLoans });
  assert.equal(result.totalPayout, 10500);
});

test('Customer edit updates name and referral code while keeping role and loan attached', () => {
  const result = editCustomer({ members, loans }, 'c1', { name: 'Updated Customer', referralCode: 'CU-009' });
  const customer = result.members.find(m => m.id === 'c1');
  assert.equal(customer.name, 'Updated Customer');
  assert.equal(customer.referralCode, 'CU-009');
  assert.equal(customer.role, 'customer');
  assert.equal(result.loans.length, 1);
});

test('Customer edit rejects duplicate referral code and invalid upline', () => {
  const second = { id: 'c2', name: 'Customer Two', role: 'customer', parentId: 'dsa', referralCode: 'CU-002' };
  assert.throws(() => editCustomer({ members: [...members, second], loans }, 'c1', { referralCode: 'CU-002' }), /already exists/);
  assert.throws(() => editCustomer({ members, loans }, 'c1', { parentId: 'co' }), /Invalid customer update/);
});

test('Customer delete removes the entry and linked loan records', () => {
  const result = deleteCustomer({ members, loans }, 'c1');
  assert.equal(result.members.some(m => m.id === 'c1'), false);
  assert.equal(result.loans.length, 0);
  assert.deepEqual(result.deletedCustomerIds, ['c1']);
});
