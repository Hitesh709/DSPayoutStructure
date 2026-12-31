import { validateNetwork } from './payout.js';

/** Edit customer name, referral code or upline; reject invalid hierarchy changes. */
export function editCustomer({ members, loans = [] }, customerId, updates = {}) {
  const current = members.find(m => m.id === customerId);
  if (!current || current.role !== 'customer') throw new Error('Customer not found');
  const allowed = new Set(['name', 'referralCode', 'parentId']);
  const clean = Object.fromEntries(Object.entries(updates).filter(([key]) => allowed.has(key)));
  if ('name' in clean) {
    clean.name = String(clean.name ?? '').trim();
    if (!clean.name) throw new Error('Customer name is required');
  }
  if ('referralCode' in clean) {
    clean.referralCode = String(clean.referralCode ?? '').trim();
    if (members.some(m => m.id !== customerId && m.referralCode && m.referralCode === clean.referralCode)) {
      throw new Error('Referral code already exists');
    }
  }
  const nextMembers = members.map(m => m.id === customerId ? { ...m, ...clean, role: 'customer' } : m);
  const errors = validateNetwork(nextMembers, loans);
  if (errors.length) throw new Error('Invalid customer update:\n' + errors.join('\n'));
  return { members: nextMembers, loans };
}

/** Delete customer, all customer descendants and their associated loan entries. */
export function deleteCustomer({ members, loans = [] }, customerId) {
  const target = members.find(m => m.id === customerId);
  if (!target || target.role !== 'customer') throw new Error('Customer not found');
  const removed = new Set([customerId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const m of members) {
      if (m.role === 'customer' && removed.has(m.parentId) && !removed.has(m.id)) {
        removed.add(m.id);
        changed = true;
      }
    }
  }
  return {
    members: members.filter(m => !removed.has(m.id)),
    loans: loans.filter(loan => !removed.has(loan.customerId)),
    deletedCustomerIds: [...removed],
  };
}
