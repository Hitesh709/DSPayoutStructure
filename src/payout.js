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
const money = (n) => Number(n.toFixed(2));

function validateRates(rates) {
  const errors = [];
  if (!rates || typeof rates !== "object") return ["Rates must be an object"];
  for (const key of ["customer", "beyondLevelFive"]) {
    if (!Number.isFinite(Number(rates[key])) || Number(rates[key]) < 0) {
      errors.push(`Invalid ${key} payout rate`);
    }
  }
  for (const role of ["dsa", "franchisee"]) {
    if (!Array.isArray(rates[role]) || rates[role].length !== 5 ||
        rates[role].some(rate => !Number.isFinite(Number(rate)) || Number(rate) < 0)) {
      errors.push(`Invalid ${role} payout rates: expected five non-negative finite rates`);
    }
  }
  return errors;
}

export function validateNetwork(members, loans = []) {
  const errors = [];
  if (!Array.isArray(members) || members.length === 0) return ["Network members must be a non-empty array"];
  if (!Array.isArray(loans)) return ["Loans must be an array"];

  const byId = new Map();
  for (const m of members) {
    if (!m || typeof m !== "object") { errors.push("Invalid member record"); continue; }
    if (typeof m.id !== "string" || !m.id.trim() || byId.has(m.id)) errors.push(`Missing or duplicate member id: ${m.id ?? ""}`);
    else byId.set(m.id, m);
    if (!ROLES.has(m.role)) errors.push(`Invalid role for ${m.id}: ${m.role}`);
    if (!String(m.name ?? "").trim()) errors.push(`Member ${m.id} has no name`);
  }

  const companies = members.filter(m => m?.role === "company");
  if (companies.length !== 1) errors.push("Network must contain exactly one company root");

  for (const m of members) {
    if (!m || typeof m !== "object") continue;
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

  // Detect cycles across every connected component, not just descendants later traversed.
  const state = new Map();
  function visit(id) {
    if (state.get(id) === 1) { errors.push(`Cycle detected at member ${id}`); return; }
    if (state.get(id) === 2) return;
    state.set(id, 1);
    const parentId = byId.get(id)?.parentId;
    if (parentId != null && byId.has(parentId)) visit(parentId);
    state.set(id, 2);
  }
  for (const id of byId.keys()) visit(id);

  const seenLoans = new Set();
  for (const loan of loans) {
    if (!loan || typeof loan !== "object") { errors.push("Invalid loan record"); continue; }
    if (typeof loan.id !== "string" || !loan.id.trim() || seenLoans.has(loan.id)) errors.push(`Missing or duplicate loan id: ${loan.id ?? ""}`);
    else seenLoans.add(loan.id);
    if (!byId.has(loan.customerId) || byId.get(loan.customerId)?.role !== "customer") errors.push(`Loan ${loan.id} must belong to a customer`);
    if (loan.status === "disbursed" &&
        (!Number.isFinite(Number(loan.disbursedAmount)) || Number(loan.disbursedAmount) <= 0)) {
      errors.push(`Invalid disbursed amount for loan ${loan.id}`);
    }
  }
  return errors;
}

function descendantsWithDepth(children, rootId) {
  const result = [];
  const stack = (children.get(rootId) || []).map(member => ({ member, depth: 1 }));
  while (stack.length) {
    const item = stack.pop();
    result.push(item);
    for (const child of children.get(item.member.id) || []) stack.push({ member: child, depth: item.depth + 1 });
  }
  return result;
}

// DSA/Franchisee customer level ignores the intermediate DSA node.
function customerDepthDescendants(children, rootId) {
  const result = [];
  const stack = (children.get(rootId) || []).map(member => ({ member, depth: member.role === "customer" ? 1 : 0 }));
  while (stack.length) {
    const item = stack.pop();
    if (item.member.role === "customer") result.push(item);
    for (const child of children.get(item.member.id) || []) {
      stack.push({ member: child, depth: item.depth + (child.role === "customer" ? 1 : 0) });
    }
  }
  return result;
}

function rateAt(depth, rates) {
  return depth <= 5 ? Number(rates[depth - 1]) : Number(DEFAULT_RATES.beyondLevelFive);
}

function sumMoney(lines, field) {
  return money(lines.reduce((sum, line) => sum + line[field], 0));
}

/** Calculate customer, DSA and Franchisee payouts with loan-level audit lines. */
export function calculatePayouts({ members, loans, rates = DEFAULT_RATES }) {
  const errors = [...validateNetwork(members, loans), ...validateRates(rates)];
  if (errors.length) throw new Error(`Invalid payout input:\n${errors.join("\n")}`);

  const children = new Map();
  for (const member of members) {
    if (!children.has(member.parentId)) children.set(member.parentId, []);
    children.get(member.parentId).push(member);
  }
  const loansByCustomer = new Map();
  for (const loan of loans) {
    if (loan.status !== "disbursed") continue;
    if (!loansByCustomer.has(loan.customerId)) loansByCustomer.set(loan.customerId, []);
    loansByCustomer.get(loan.customerId).push(loan);
  }
  const eligibleLoans = loans.filter(loan => loan.status === "disbursed");
  const customerResults = [];
  const dsaResults = [];
  const franchiseeResults = [];

  for (const member of members.filter(m => m.role === "customer")) {
    const allDescendants = descendantsWithDepth(children, member.id);
    const included = allDescendants.filter(x => x.member.role === "customer" && x.depth <= 5);
    const lines = included.flatMap(({ member: downline, depth }) => (loansByCustomer.get(downline.id) || [])
      .map(loan => ({
        loanId: loan.id, customerId: downline.id, customerName: downline.name,
        level: depth, disbursedAmount: Number(loan.disbursedAmount), rate: Number(rates.customer),
        payout: money(Number(loan.disbursedAmount) * Number(rates.customer) / 100),
      })));
    customerResults.push({
      memberId: member.id, memberName: member.name,
      directReferrals: (children.get(member.id) || []).filter(m => m.role === "customer").length,
      referralCustomers: allDescendants.filter(x => x.member.role === "customer").length,
      eligibleLoanVolume: sumMoney(lines, "disbursedAmount"),
      payout: sumMoney(lines, "payout"), lines,
    });
  }

  for (const role of ["dsa", "franchisee"]) {
    for (const member of members.filter(m => m.role === role)) {
      const descendants = customerDepthDescendants(children, member.id);
      const lines = descendants.flatMap(({ member: downline, depth }) => (loansByCustomer.get(downline.id) || [])
        .map(loan => {
          const rate = rateAt(depth, rates[role]);
          return {
            loanId: loan.id, customerId: downline.id, customerName: downline.name,
            level: depth, disbursedAmount: Number(loan.disbursedAmount), rate,
            payout: money(Number(loan.disbursedAmount) * rate / 100),
          };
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
        directCustomers: (children.get(member.id) || []).filter(m => m.role === "customer").length,
        referralCustomers: descendants.length,
        eligibleLoanVolume: sumMoney(lines, "disbursedAmount"),
        payout: sumMoney(lines, "payout"),
        byDepth: [...depthSummary.values()].sort((a, b) => a.level - b.level), lines,
      };
      (role === "dsa" ? dsaResults : franchiseeResults).push(result);
    }
  }

  const totalDisbursement = money(eligibleLoans.reduce((sum, loan) => sum + Number(loan.disbursedAmount), 0));
  const customerPayout = sumMoney(customerResults, "payout");
  const dsaPayout = sumMoney(dsaResults, "payout");
  const franchiseePayout = sumMoney(franchiseeResults, "payout");
  return {
    totalDisbursement, customerPayout, dsaPayout, franchiseePayout,
    totalPayout: money(customerPayout + dsaPayout + franchiseePayout),
    netAfterPayout: money(totalDisbursement - customerPayout - dsaPayout - franchiseePayout),
    customerResults, dsaResults, franchiseeResults,
    uniqueDisbursedLoanCount: eligibleLoans.length,
  };
}
