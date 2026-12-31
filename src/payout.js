/**
 * Referral payout engine.
 * Customer: 0.50% on eligible customer loan disbursements up to 5 referral edges.
 * DSA / Franchisee: depth 1..5 editable rates; depth 6+ always 0.25%.
 * Only actual disbursed loans are included. Loan IDs must be unique.
 */
export const DEFAULT_RATES = Object.freeze({
  customer: 0.5,
  dsa: Object.freeze([1.25, 1, 0.75, 0.5, 0.25]),
  franchisee: Object.freeze([1.25, 1, 0.75, 0.5, 0.25]),
  beyondLevelFive: 0.25,
});

const ROLES = new Set(["company", "franchisee", "dsa", "customer"]);
const money = (n) => Number((Number(n) || 0).toFixed(2));
export const MAX_TOTAL_PAYOUT_RATE_PER_LOAN = 3;

export function validateNetwork(members, loans = []) {
  const errors = [];
  const byId = new Map();
  for (const m of members) {
    if (!m?.id || byId.has(m.id)) errors.push(`Missing or duplicate member id: ${m?.id ?? ""}`);
    else byId.set(m.id, m);
    if (!ROLES.has(m?.role)) errors.push(`Invalid role for ${m?.id}: ${m?.role}`);
    if (!String(m?.name ?? "").trim()) errors.push(`Member ${m?.id} has no name`);
  }
  const companies = members.filter(m => m.role === "company");
  if (companies.length !== 1) errors.push("Network must contain exactly one company root");
  for (const m of members) {
    if (m.role === "company") {
      if (m.parentId != null) errors.push(`Company ${m.id} cannot have a parent`);
      continue;
    }
    const p = byId.get(m.parentId);
    if (!p) { errors.push(`Missing parent ${m.parentId} for ${m.id}`); continue; }
    const allowed = p.role === "company" ? m.role === "franchisee" :
      p.role === "franchisee" ? m.role === "dsa" :
      p.role === "dsa" ? m.role === "customer" :
      p.role === "customer" ? m.role === "customer" : false;
    if (!allowed) errors.push(`Invalid hierarchy edge ${p.role} -> ${m.role} (${p.id} -> ${m.id})`);
  }
  const seenLoans = new Set();
  for (const loan of loans) {
    if (!loan?.id || seenLoans.has(loan.id)) errors.push(`Missing or duplicate loan id: ${loan?.id ?? ""}`);
    else seenLoans.add(loan.id);
    if (!byId.has(loan.customerId) || byId.get(loan.customerId).role !== "customer") errors.push(`Loan ${loan.id} must belong to a customer`);
    if (loan.status === "disbursed" && (!Number.isFinite(Number(loan.disbursedAmount)) || Number(loan.disbursedAmount) < 0)) errors.push(`Invalid disbursed amount for loan ${loan.id}`);
  }
  return errors;
}

function descendantsWithDepth(members, rootId) {
  const children = new Map();
  for (const m of members) {
    if (!children.has(m.parentId)) children.set(m.parentId, []);
    children.get(m.parentId).push(m);
  }
  const result = [];
  const stack = (children.get(rootId) || []).map(member => ({ member, depth: 1 }));
  const visited = new Set([rootId]);
  while (stack.length) {
    const item = stack.pop();
    if (visited.has(item.member.id)) throw new Error(`Cycle detected at member ${item.member.id}`);
    visited.add(item.member.id);
    result.push(item);
    for (const child of children.get(item.member.id) || []) stack.push({ member: child, depth: item.depth + 1 });
  }
  return result;
}

// DSA/Franchisee customer level ignores the intermediate DSA node.
// Their Level 1 is the first customer beneath their DSA network.
function customerDepthDescendants(members, rootId) {
  const children = new Map();
  for (const m of members) {
    if (!children.has(m.parentId)) children.set(m.parentId, []);
    children.get(m.parentId).push(m);
  }
  const result = [];
  const stack = (children.get(rootId) || []).map(member => ({ member, depth: member.role === "customer" ? 1 : 0 }));
  const visited = new Set([rootId]);
  while (stack.length) {
    const item = stack.pop();
    if (visited.has(item.member.id)) throw new Error(`Cycle detected at member ${item.member.id}`);
    visited.add(item.member.id);
    if (item.member.role === "customer") result.push(item);
    for (const child of children.get(item.member.id) || []) {
      stack.push({ member: child, depth: item.depth + (child.role === "customer" ? 1 : 0) });
    }
  }
  return result;
}

function rateAt(depth, rates) {
  return depth <= 5 ? Number(rates[depth - 1] ?? 0) : DEFAULT_RATES.beyondLevelFive;
}

/** Calculate customer, DSA and Franchisee payouts with loan-level audit lines. */
export function calculatePayouts({ members, loans, rates = DEFAULT_RATES }) {
  const errors = validateNetwork(members, loans);
  if (errors.length) throw new Error(`Invalid referral network:\n${errors.join("\n")}`);
  const eligibleLoans = loans.filter(l => l.status === "disbursed");
  const customerResults = [];
  const dsaResults = [];
  const franchiseeResults = [];

  for (const member of members.filter(m => m.role === "customer")) {
    const included = descendantsWithDepth(members, member.id)
      .filter(x => x.member.role === "customer" && x.depth <= 5);
    const lines = included.flatMap(({ member: downline, depth }) => eligibleLoans
      .filter(l => l.customerId === downline.id)
      .map(l => ({ loanId: l.id, customerId: downline.id, customerName: downline.name,
        level: depth, disbursedAmount: Number(l.disbursedAmount), rate: Number(rates.customer),
        payout: money(Number(l.disbursedAmount) * Number(rates.customer) / 100) })));
    customerResults.push({
      memberId: member.id, memberName: member.name,
      directReferrals: members.filter(m => m.parentId === member.id && m.role === "customer").length,
      referralCustomers: descendantsWithDepth(members, member.id).filter(x => x.member.role === "customer").length,
      eligibleLoanVolume: money(lines.reduce((s, x) => s + x.disbursedAmount, 0)),
      payout: money(lines.reduce((s, x) => s + x.payout, 0)), lines,
    });
  }

  for (const role of ["dsa", "franchisee"]) {
    for (const member of members.filter(m => m.role === role)) {
      const descendants = customerDepthDescendants(members, member.id);
      const lines = descendants.flatMap(({ member: downline, depth }) => eligibleLoans
        .filter(l => l.customerId === downline.id)
        .map(l => {
          const rate = rateAt(depth, rates[role]);
          return { loanId: l.id, customerId: downline.id, customerName: downline.name,
            level: depth, disbursedAmount: Number(l.disbursedAmount), rate,
            payout: money(Number(l.disbursedAmount) * rate / 100) };
        }));
      const depthSummary = new Map();
      for (const line of lines) {
        const current = depthSummary.get(line.level) || { level: line.level, loanVolume: 0, payout: 0, rate: line.rate };
        current.loanVolume = money(current.loanVolume + line.disbursedAmount);
        current.payout = money(current.payout + line.payout);
        depthSummary.set(line.level, current);
      }
      const result = {
        memberId: member.id, memberName: member.name,
        directCustomers: members.filter(m => m.parentId === member.id && m.role === "customer").length,
        referralCustomers: descendants.length,
        eligibleLoanVolume: money(lines.reduce((s, x) => s + x.disbursedAmount, 0)),
        payout: money(lines.reduce((s, x) => s + x.payout, 0)),
        byDepth: [...depthSummary.values()].sort((a, b) => a.level - b.level), lines,
      };
      (role === "dsa" ? dsaResults : franchiseeResults).push(result);
    }
  }
  // Cap the aggregate payout across all recipients at 3% for each individual disbursed loan.
  // If tier rules exceed the cap, scale each payout line proportionally to preserve shares.
  const payoutLines = [...customerResults, ...dsaResults, ...franchiseeResults].flatMap(r => r.lines);
  const byLoan = new Map();
  for (const line of payoutLines) {
    if (!byLoan.has(line.loanId)) byLoan.set(line.loanId, []);
    byLoan.get(line.loanId).push(line);
  }
  for (const lines of byLoan.values()) {
    const amount = Number(lines[0].disbursedAmount);
    const gross = lines.reduce((sum, line) => sum + line.payout, 0);
    const cap = money(amount * MAX_TOTAL_PAYOUT_RATE_PER_LOAN / 100);
    if (gross > 0) { // scale up or down to exactly 3% of each loan
      const factor = cap / gross;
      let assigned = 0;
      lines.forEach((line, index) => {
        line.payout = index === lines.length - 1 ? money(cap - assigned) : money(line.payout * factor);
        assigned = money(assigned + line.payout);
        line.rate = money(line.payout / amount * 100);
      });
    }
  }
  // Recalculate displayed totals from the capped audit lines.
  for (const result of [...customerResults, ...dsaResults, ...franchiseeResults]) {
    result.payout = money(result.lines.reduce((sum, line) => sum + line.payout, 0));
    result.eligibleLoanVolume = money(result.lines.reduce((sum, line) => sum + line.disbursedAmount, 0));
    if (result.byDepth) {
      const summary = new Map();
      for (const line of result.lines) {
        const current = summary.get(line.level) || { level: line.level, loanVolume: 0, payout: 0, rate: line.rate };
        current.loanVolume = money(current.loanVolume + line.disbursedAmount);
        current.payout = money(current.payout + line.payout);
        current.rate = line.rate;
        summary.set(line.level, current);
      }
      result.byDepth = [...summary.values()].sort((a, b) => a.level - b.level);
    }
  }
  const totalDisbursement = money(eligibleLoans.reduce((s, l) => s + Number(l.disbursedAmount), 0));
  const customerPayout = money(customerResults.reduce((s, r) => s + r.payout, 0));
  const dsaPayout = money(dsaResults.reduce((s, r) => s + r.payout, 0));
  const franchiseePayout = money(franchiseeResults.reduce((s, r) => s + r.payout, 0));
  return {
    totalDisbursement, customerPayout, dsaPayout, franchiseePayout,
    totalPayout: money(customerPayout + dsaPayout + franchiseePayout),
    netAfterPayout: money(totalDisbursement - customerPayout - dsaPayout - franchiseePayout),
    customerResults, dsaResults, franchiseeResults,
    uniqueDisbursedLoanCount: eligibleLoans.length,
  };
}
