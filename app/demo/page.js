'use client';

import { useEffect, useMemo, useState } from 'react';

const STORAGE_KEY = 'ds-payout-clean-v1';
const ROOT_MEMBERS = [
  { id: 'company-root', name: 'Company', role: 'company', parentId: null },
  { id: 'franchisee-root', name: 'Main Franchisee', role: 'franchisee', parentId: 'company-root', referralCode: 'FR-001' },
  { id: 'dsa-root', name: 'Main DSA', role: 'dsa', parentId: 'franchisee-root', referralCode: 'DSA-001' },
];
const emptyState = { members: ROOT_MEMBERS, loans: [] };
const money = (value) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(value || 0);

export default function CompanyDashboard() {
  const [members, setMembers] = useState(ROOT_MEMBERS);
  const [loans, setLoans] = useState([]);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [amount, setAmount] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [search, setSearch] = useState('');
  const [notice, setNotice] = useState('');
  const [ready, setReady] = useState(false);
  const [activeTab, setActiveTab] = useState('company');
  const [calculatorAmount, setCalculatorAmount] = useState('600000');

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        setMembers(Array.isArray(parsed.members) ? parsed.members : ROOT_MEMBERS);
        setLoans(Array.isArray(parsed.loans) ? parsed.loans : []);
      }
    } catch { setMembers(ROOT_MEMBERS); setLoans([]); }
    setReady(true);
  }, []);

  useEffect(() => {
    if (ready && typeof window !== 'undefined') localStorage.setItem(STORAGE_KEY, JSON.stringify({ members, loans }));
  }, [members, loans, ready]);

  const franchisees = members.filter(member => member.role === 'franchisee');
  const dsas = members.filter(member => member.role === 'dsa');
  const customers = members.filter(member => member.role === 'customer');
  const disbursedLoans = loans.filter(loan => loan.status === 'disbursed');
  const totalDisbursement = disbursedLoans.reduce((sum, loan) => sum + Number(loan.disbursedAmount || 0), 0);
  const totalPayout = Math.round(totalDisbursement * 0.03 * 100) / 100;
  const filtered = customers.filter(customer => `${customer.name} ${customer.referralCode || ''}`.toLowerCase().includes(search.toLowerCase()));
  const customerStats = useMemo(() => customers.map(customer => {
    const disbursed = loans.filter(loan => loan.customerId === customer.id && loan.status === 'disbursed').reduce((sum, loan) => sum + Number(loan.disbursedAmount || 0), 0);
    return { ...customer, disbursed, payout: Math.round(disbursed * 0.03 * 100) / 100 };
  }), [customers, loans]);

  function resetForm() { setName(''); setCode(''); setAmount(''); setEditingId(null); }
  function saveCustomer(event) {
    event.preventDefault();
    const cleanName = name.trim();
    const cleanCode = code.trim();
    const loanAmount = Number(amount || 0);
    if (!cleanName || !cleanCode || !Number.isFinite(loanAmount) || loanAmount < 0) {
      setNotice('Please enter a valid customer name, referral code and loan amount.'); return;
    }
    if (customers.some(customer => customer.referralCode === cleanCode && customer.id !== editingId)) {
      setNotice('Referral code already exists. Please use a unique code.'); return;
    }
    if (editingId) {
      setMembers(current => current.map(customer => customer.id === editingId ? { ...customer, name: cleanName, referralCode: cleanCode } : customer));
      setLoans(current => {
        const existing = current.find(loan => loan.customerId === editingId && loan.status === 'disbursed');
        if (existing) return current.map(loan => loan.id === existing.id ? { ...loan, disbursedAmount: loanAmount } : loan);
        if (loanAmount > 0) return [...current, { id: `loan-${Date.now()}`, customerId: editingId, status: 'disbursed', disbursedAmount: loanAmount }];
        return current;
      });
      setNotice('Customer updated successfully.');
    } else {
      const id = `customer-${Date.now()}`;
      setMembers(current => [...current, { id, name: cleanName, referralCode: cleanCode, role: 'customer', parentId: 'dsa-root' }]);
      if (loanAmount > 0) setLoans(current => [...current, { id: `loan-${Date.now()}`, customerId: id, status: 'disbursed', disbursedAmount: loanAmount }]);
      setNotice('Customer added. Old demo records are not loaded into this clean dashboard.');
    }
    resetForm();
  }
  function edit(customer) {
    setEditingId(customer.id); setName(customer.name); setCode(customer.referralCode || '');
    const currentLoan = loans.find(loan => loan.customerId === customer.id && loan.status === 'disbursed');
    setAmount(String(currentLoan?.disbursedAmount || 0));
    setNotice(`Editing ${customer.name}`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function remove(customer) {
    if (!window.confirm(`Delete customer ${customer.name} and their linked loan entries?`)) return;
    setMembers(current => current.filter(member => member.id !== customer.id));
    setLoans(current => current.filter(loan => loan.customerId !== customer.id));
    if (editingId === customer.id) resetForm();
    setNotice(`${customer.name} and linked loan entries deleted.`);
  }
  function clearOldDemoData() {
    if (!window.confirm('Clear all customer entries and loan records from this dashboard? This cannot be undone.')) return;
    setMembers(ROOT_MEMBERS); setLoans([]); resetForm(); setSearch('');
    setNotice('All customer and loan demo records cleared.');
  }

  return <main className="shell">
    <aside className="sidebar">
      <div className="brand">PayoutStructure</div>
      <div className="nav-title">Dashboard</div>
      <button type="button" className={`nav nav-button ${activeTab === "company" ? "active" : ""}`} onClick={() => setActiveTab("company")}>Company Dashboard</button>
      <button type="button" className={`nav nav-button ${activeTab === "network" ? "active" : ""}`} onClick={() => setActiveTab("network")}>Franchisee / DSA Dashboard</button>
      <button type="button" className={`nav nav-button ${activeTab === "customer" ? "active" : ""}`} onClick={() => setActiveTab("customer")}>Customer Dashboard</button>
      <button type="button" className={`nav nav-button ${activeTab === "payout" ? "active" : ""}`} onClick={() => setActiveTab("payout")}>Payout Management</button>
      <div className="side-note">Clean dashboard • 3% payout rule</div>
    </aside>
    <section className="main">
      {activeTab === "company" && <><header className="hero" id="company-dashboard"><div className="eyebrow">FINANCE · REFERRALS · PAYOUTS</div><h1>Company Dashboard</h1><p>Company overview: franchisees, DSAs, customers, total disbursement and total payout.</p></header>
      <div className="stats">
        <article className="stat"><span>Total Franchisees</span><strong>{franchisees.length}</strong></article>
        <article className="stat"><span>Total DSAs</span><strong>{dsas.length}</strong></article>
        <article className="stat"><span>Total Customers</span><strong>{customers.length}</strong></article>
        <article className="stat"><span>Total Disbursement</span><strong>{money(totalDisbursement)}</strong></article>
        <article className="stat payout"><span>Total Payout · 3%</span><strong>{money(totalPayout)}</strong><small>{money(totalDisbursement)} × 3%</small></article>
      </div>
      </>}
      {activeTab === "customer" && <><section className="panel" id="customer-form">
        <div className="panel-head"><div><h2>{editingId ? 'Edit Customer' : 'Add Customer'}</h2><p>Customer details and their disbursed loan amount.</p></div>{editingId && <button className="btn secondary" onClick={resetForm}>Cancel edit</button>}</div>
        <form className="customer-form" onSubmit={saveCustomer}>
          <label>Customer name<input value={name} onChange={e => setName(e.target.value)} placeholder="Customer full name" required /></label>
          <label>Referral code<input value={code} onChange={e => setCode(e.target.value)} placeholder="CU-001" required /></label>
          <label>Disbursed loan amount (₹)<input type="number" min="0" step="0.01" value={amount} onChange={e => setAmount(e.target.value)} placeholder="600000" /></label>
          <button className="btn" type="submit">{editingId ? 'Save Customer' : '+ Add Customer'}</button>
        </form>
        {notice && <p className="notice" role="status">{notice}</p>}
      </section>
      <section className="panel" id="customer-dashboard">
        <div className="panel-head"><div><h2>Customer Dashboard</h2><p>Customer details, loan payout, edit and delete actions.</p></div><button className="btn danger-outline" onClick={clearOldDemoData}>Clear all old demo data</button></div>
        <input className="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search by customer name or referral code" />
        <div className="table-wrap"><table><thead><tr><th>Customer</th><th>Referral Code</th><th>Disbursed Loan</th><th>3% Payout</th><th>Actions</th></tr></thead>
          <tbody>{filtered.map(customer => { const stats = customerStats.find(row => row.id === customer.id); return <tr key={customer.id}><td>{customer.name}</td><td>{customer.referralCode}</td><td>{money(stats?.disbursed)}</td><td className="payout-cell">{money(stats?.payout)}</td><td className="actions"><button className="btn small secondary" onClick={() => edit(customer)}>Edit</button><button className="btn small danger" onClick={() => remove(customer)}>Delete</button></td></tr>; })}
          {!filtered.length && <tr><td colSpan="5" className="empty">No customer records yet. Add a customer above. Old demo entries are not preloaded.</td></tr>}</tbody>
        </table></div>
      </section>

      </>}
      {activeTab === "network" && <section className="panel" id="network-dashboard">
        <div className="panel-head"><div><h2>Franchisee &amp; DSA Dashboard</h2><p>Franchisee / DSA member list, referral codes and upline/downline counts.</p></div></div>
        <div className="table-wrap"><table><thead><tr><th>Member</th><th>Referral Code</th><th>Account</th><th>Upline</th><th>Direct Downline</th></tr></thead><tbody>
          {[...franchisees, ...dsas].map(member => { const parent = members.find(item => item.id === member.parentId); const count = members.filter(item => item.parentId === member.id).length; return <tr key={member.id}><td>{member.name}</td><td>{member.referralCode || '—'}</td><td>{member.role === 'franchisee' ? 'Franchisee' : 'DSA'}</td><td>{parent?.name || 'Company'}</td><td>{count}</td></tr>; })}
          {!franchisees.length && !dsas.length && <tr><td colSpan="5" className="empty">No Franchisee / DSA entries yet.</td></tr>}
        </tbody></table></div>
      </section>
      </>}
      {activeTab === "payout" && <section className="panel" id="payout-management">
        <div className="panel-head"><div><h2>Payout Management &amp; Calculator</h2><p>Calculate payout and net amount for any loan at exactly 3%.</p></div></div>
        <div className="calculator"><label>Loan / Disbursement Amount (₹)<input type="number" min="0" step="0.01" value={calculatorAmount} onChange={e => setCalculatorAmount(e.target.value)} placeholder="Enter loan amount" /></label><div className="calc-result"><span>Company Payout · 3%</span><strong>{money(Math.max(0, Number(calculatorAmount || 0)) * 0.03)}</strong></div><div className="calc-result"><span>Net Amount After Payout</span><strong>{money(Math.max(0, Number(calculatorAmount || 0)) * 0.97)}</strong></div></div>
        <div className="payout-summary"><span>Total Disbursement <strong>{money(totalDisbursement)}</strong></span><span>Payout Rate <strong>3%</strong></span><span>Total Payout <strong>{money(totalPayout)}</strong></span></div>
        <div className="table-wrap"><table><thead><tr><th>Loan ID</th><th>Customer</th><th>Disbursement</th><th>Payout 3%</th><th>Net After Payout</th></tr></thead><tbody>
          {disbursedLoans.map(loan => { const customer = members.find(member => member.id === loan.customerId); const payout = Math.round(Number(loan.disbursedAmount || 0) * 0.03 * 100) / 100; return <tr key={loan.id}><td>{loan.id}</td><td>{customer?.name || 'Customer removed'}</td><td>{money(loan.disbursedAmount)}</td><td className="payout-cell">{money(payout)}</td><td>{money(Number(loan.disbursedAmount || 0) - payout)}</td></tr>; })}
          {!disbursedLoans.length && <tr><td colSpan="5" className="empty">No disbursed loans to show.</td></tr>}
        </tbody><tfoot><tr><th colSpan="2">Total</th><th>{money(totalDisbursement)}</th><th className="payout-cell">{money(totalPayout)}</th><th>{money(totalDisbursement - totalPayout)}</th></tr></tfoot></table></div>
      </section>}
      <footer>Demo data is saved in this browser only. Database / multi-user production storage is not connected yet. Payout rule: exactly 3% of each recorded disbursed loan.</footer>
    </section>
  </main>;
}
