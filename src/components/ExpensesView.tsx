import { useMemo, useState, type FormEvent } from 'react';
import { Edit3, Plus, Trash2, Wallet, X } from 'lucide-react';
import type { CapitalEntry, Expense, Invoice, UserRole } from '../types/store';
import { apiFetch } from '../utils/api';
import {
  calculateProfitSummary,
  EXPENSE_CATEGORIES,
  formatINR,
  PARTNER_ACTORS,
} from '../utils/billingMath';

interface ExpensesViewProps {
  expenses: Expense[];
  capitalEntries?: CapitalEntry[];
  invoices: Invoice[];
  userRole: UserRole;
  onRefresh: () => void;
}

export function ExpensesView({
  expenses,
  capitalEntries = [],
  invoices,
  userRole: _userRole,
  onRefresh,
}: ExpensesViewProps) {
  const [subTab, setSubTab] = useState<'expenses' | 'capital' | 'setup'>('expenses');
  const [catFilter, setCatFilter] = useState('All');
  const [showAdd, setShowAdd] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<string>(EXPENSE_CATEGORIES[0]);
  const [amount, setAmount] = useState('');
  const [expenseDate, setExpenseDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [paymentMethod, setPaymentMethod] = useState('Cash');
  const [paidBy, setPaidBy] = useState('Store');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Add / Edit Capital / Partner Entry modal
  const [showCapitalModal, setShowCapitalModal] = useState(false);
  const [editingCapital, setEditingCapital] = useState<CapitalEntry | null>(null);
  const [capTitle, setCapTitle] = useState('');
  const [capPartner, setCapPartner] = useState('');
  const [capType, setCapType] = useState<'cash_in' | 'withdrawal' | 'setup_investment'>('cash_in');
  const [capAmount, setCapAmount] = useState('');
  const [capDate, setCapDate] = useState(new Date().toISOString().slice(0, 10));
  const [capNotes, setCapNotes] = useState('');
  const [savingCap, setSavingCap] = useState(false);

  const profitWindows = useMemo(() => {
    const now = new Date();
    const todayStr = now.toISOString().slice(0, 10);
    const weekAgo = new Date(now.getTime() - 6 * 86400000)
      .toISOString()
      .slice(0, 10);

    const calcWindow = (predicate: (dateStr: string) => boolean) => {
      let grossSales = 0;
      let taxCollected = 0;
      let costOfGoods = 0;
      let operatingExpenses = 0;

      for (const inv of invoices) {
        const d = inv.createdAt.slice(0, 10);
        if (predicate(d)) {
          grossSales += parseFloat(inv.totalAmount);
          taxCollected += parseFloat(inv.totalTax);
          costOfGoods += parseFloat(inv.totalCost);
        }
      }
      for (const exp of expenses) {
        if (predicate(exp.expenseDate)) {
          operatingExpenses += parseFloat(exp.amount);
        }
      }

      return calculateProfitSummary({
        grossSales,
        taxCollected,
        costOfGoods,
        operatingExpenses,
      });
    };

    return {
      daily: calcWindow((d) => d === todayStr),
      weekly: calcWindow((d) => d >= weekAgo && d <= todayStr),
      overall: calcWindow(() => true),
    };
  }, [invoices, expenses]);

  const filteredExpenses = useMemo(() => {
    if (catFilter === 'All') return expenses;
    return expenses.filter((e) => e.category === catFilter);
  }, [expenses, catFilter]);

  const workingCapitalRows = useMemo(
    () => capitalEntries.filter((c) => c.entryType !== 'setup_investment'),
    [capitalEntries]
  );

  const setupRows = useMemo(
    () => capitalEntries.filter((c) => c.entryType === 'setup_investment'),
    [capitalEntries]
  );

  const workingCapitalNet = useMemo(
    () =>
      workingCapitalRows.reduce(
        (sum, c) =>
          sum + (c.entryType === 'withdrawal' ? -parseFloat(c.amount) : parseFloat(c.amount)),
        0
      ),
    [workingCapitalRows]
  );

  const setupTotal = useMemo(
    () => setupRows.reduce((sum, c) => sum + parseFloat(c.amount), 0),
    [setupRows]
  );

  function openAddExpenseModal() {
    setEditingExpense(null);
    setTitle('');
    setCategory(EXPENSE_CATEGORIES[0]);
    setAmount('');
    setExpenseDate(new Date().toISOString().slice(0, 10));
    setPaymentMethod('Cash');
    setPaidBy('Store');
    setNotes('');
    setShowAdd(true);
  }

  function openEditExpenseModal(exp: Expense) {
    setEditingExpense(exp);
    setTitle(exp.title);
    setCategory(exp.category || EXPENSE_CATEGORIES[0]);
    setAmount(String(Number(exp.amount || 0)));
    setExpenseDate(exp.expenseDate || new Date().toISOString().slice(0, 10));
    setPaymentMethod(exp.paymentMethod || 'Cash');
    setPaidBy(exp.paidBy || 'Store');
    setNotes(exp.notes || '');
    setShowAdd(true);
  }

  async function handleSaveExpense(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const payload = {
        title,
        category,
        amount: Number(amount),
        expenseDate,
        paymentMethod,
        paidBy,
        notes,
      };
      if (editingExpense) {
        await apiFetch(`/api/expenses/${editingExpense.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch('/api/expenses', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setShowAdd(false);
      setEditingExpense(null);
      setTitle('');
      setAmount('');
      setPaidBy('Store');
      setNotes('');
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save expense.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteExpense(id: number) {
    setError(null);
    try {
      await apiFetch(`/api/expenses/${id}`, { method: 'DELETE' });
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete expense.');
    }
  }

  function openAddCapitalModal() {
    setEditingCapital(null);
    setCapTitle('');
    setCapPartner('');
    setCapType(subTab === 'setup' ? 'setup_investment' : 'cash_in');
    setCapAmount('');
    setCapDate(new Date().toISOString().slice(0, 10));
    setCapNotes('');
    setShowCapitalModal(true);
  }

  function openEditCapitalModal(cap: CapitalEntry) {
    setEditingCapital(cap);
    setCapTitle(cap.title);
    setCapPartner(cap.partnerName || '');
    setCapType(
      cap.entryType === 'withdrawal'
        ? 'withdrawal'
        : cap.entryType === 'setup_investment'
          ? 'setup_investment'
          : 'cash_in'
    );
    setCapAmount(String(Number(cap.amount || 0)));
    setCapDate(cap.entryDate || new Date().toISOString().slice(0, 10));
    setCapNotes(cap.notes || '');
    setShowCapitalModal(true);
  }

  async function handleSaveCapital(e: FormEvent) {
    e.preventDefault();
    setSavingCap(true);
    setError(null);
    try {
      const payload = {
        title: capTitle,
        partnerName: capPartner || 'Store Capital',
        entryType: capType,
        amount: Number(capAmount),
        entryDate: capDate,
        notes: capNotes,
      };
      if (editingCapital) {
        await apiFetch(`/api/capital/${editingCapital.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch('/api/capital', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setShowCapitalModal(false);
      setEditingCapital(null);
      setCapTitle('');
      setCapPartner('');
      setCapAmount('');
      setCapNotes('');
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save capital entry.');
    } finally {
      setSavingCap(false);
    }
  }

  async function handleDeleteCapital(id: number) {
    setError(null);
    try {
      await apiFetch(`/api/capital/${id}`, { method: 'DELETE' });
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete capital entry.');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[var(--pg-text)] tracking-tight">
            Expenses, Capital &amp; Profit
          </h1>
          <p className="text-xs text-[var(--pg-muted)] mt-0.5">
            Track daily store expenses, partner capital cash-in &amp; setup investment
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={openAddCapitalModal}
            className="px-3.5 py-2.5 rounded-lg bg-[var(--pg-surface)] hover:bg-[var(--pg-hover)] border border-[var(--pg-border-strong)] text-xs sm:text-sm font-medium text-[var(--pg-text)] flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            <Wallet className="w-4 h-4 text-[var(--pg-accent-text)]" />
            Add Capital / Cash-In
          </button>
          <button
            type="button"
            onClick={openAddExpenseModal}
            className="px-4 py-2.5 rounded-lg bg-[var(--pg-accent)] hover:bg-[var(--pg-accent-hover)] text-[var(--pg-accent-fg)] text-xs sm:text-sm font-semibold flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Record Expense
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="px-4 py-2.5 rounded-lg bg-[var(--pg-alert-bg)] border border-[var(--pg-alert-border)] text-[var(--pg-alert-text)] text-xs flex items-center justify-between"
        >
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} aria-label="Dismiss error">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Daily, Weekly, Overall Profit Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {(
          [
            { label: "Today's Profit Report", data: profitWindows.daily },
            { label: 'Last 7 Days Profit Report', data: profitWindows.weekly },
            { label: 'Overall Profit Report (Continuous)', data: profitWindows.overall },
          ] as const
        ).map((card) => (
          <div
            key={card.label}
            className="p-5 rounded-xl bg-[var(--pg-surface)] border border-[var(--pg-border)] space-y-3"
          >
            <div className="text-xs font-medium text-[var(--pg-muted)]">{card.label}</div>
            <div
              className={`font-mono text-2xl font-bold tabular-nums ${
                card.data.netProfit >= 0 ? 'text-[var(--pg-positive)]' : 'text-[var(--pg-danger)]'
              }`}
            >
              {formatINR(card.data.netProfit)}
            </div>
            <div className="pt-2 border-t border-[var(--pg-border)] space-y-1 text-xs font-mono tabular-nums">
              <div className="flex justify-between text-[var(--pg-muted)]">
                <span className="font-sans">Net Revenue (Excl. GST)</span>
                <span className="text-[var(--pg-text)]">{formatINR(card.data.netRevenue)}</span>
              </div>
              <div className="flex justify-between text-[var(--pg-muted)]">
                <span className="font-sans">Cost of Goods (COGS)</span>
                <span className="text-[var(--pg-text-2)]">-{formatINR(card.data.costOfGoods)}</span>
              </div>
              <div className="flex justify-between text-[var(--pg-muted)]">
                <span className="font-sans">Operating Expenses</span>
                <span className="text-[var(--pg-warn)]">
                  -{formatINR(card.data.operatingExpenses)}
                </span>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Sub-navigation tabs */}
      <div className="inline-flex items-center gap-1 p-1 bg-[var(--pg-surface)] rounded-lg border border-[var(--pg-border)]">
        <button
          type="button"
          onClick={() => setSubTab('expenses')}
          className={`px-4 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
            subTab === 'expenses'
              ? 'bg-[var(--pg-accent)] text-[var(--pg-accent-fg)] font-semibold'
              : 'text-[var(--pg-muted)] hover:text-[var(--pg-text)]'
          }`}
        >
          Daily Expenses ({expenses.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('capital')}
          className={`px-4 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
            subTab === 'capital'
              ? 'bg-[var(--pg-accent)] text-[var(--pg-accent-fg)] font-semibold'
              : 'text-[var(--pg-muted)] hover:text-[var(--pg-text)]'
          }`}
        >
          Partner Capital &amp; Cash-In ({formatINR(workingCapitalNet)})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('setup')}
          className={`px-4 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
            subTab === 'setup'
              ? 'bg-[var(--pg-accent)] text-[var(--pg-accent-fg)] font-semibold'
              : 'text-[var(--pg-muted)] hover:text-[var(--pg-text)]'
          }`}
        >
          Setup Investment ({formatINR(setupTotal)})
        </button>
      </div>

      {subTab === 'expenses' ? (
        <>
          {/* Category Filter */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {['All', ...EXPENSE_CATEGORIES].map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCatFilter(cat)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  catFilter === cat
                    ? 'bg-[var(--pg-accent)] text-[var(--pg-accent-fg)] font-semibold'
                    : 'bg-[var(--pg-surface)] text-[var(--pg-text-2)] hover:text-[var(--pg-text)] border border-[var(--pg-border)]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {/* Expenses Table */}
          <div className="rounded-xl bg-[var(--pg-surface)] border border-[var(--pg-border)] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[var(--pg-border)] bg-[var(--pg-sidebar)] text-[var(--pg-muted)]">
                    <th className="py-3 px-4 font-medium">Date</th>
                    <th className="py-3 px-3 font-medium">Expense Title</th>
                    <th className="py-3 px-3 font-medium">Category</th>
                    <th className="py-3 px-3 font-medium">Method / Paid By</th>
                    <th className="py-3 px-3 font-medium text-right">Amount</th>
                    <th className="py-3 px-4 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--pg-border)]">
                  {filteredExpenses.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="py-12 text-center text-[var(--pg-muted)]"
                      >
                        No expenses recorded for this category.
                      </td>
                    </tr>
                  ) : (
                    filteredExpenses.map((exp) => (
                      <tr key={exp.id} className="hover:bg-[var(--pg-hover)]">
                        <td className="py-3 px-4 font-mono text-[var(--pg-text-2)]">
                          {exp.expenseDate}
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-medium text-[var(--pg-text)]">{exp.title}</div>
                          {exp.notes && (
                            <div className="text-[11px] text-[var(--pg-muted)]">{exp.notes}</div>
                          )}
                        </td>
                        <td className="py-3 px-3 text-[var(--pg-text-2)]">{exp.category}</td>
                        <td className="py-3 px-3 text-[var(--pg-muted)]">
                          <div>{exp.paymentMethod}</div>
                          <div className="text-[10px]">
                            {exp.paidBy || 'Store'}
                            {exp.actorName ? ` · Logged: ${exp.actorName}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right font-mono font-semibold text-[var(--pg-warn)] tabular-nums">
                          {formatINR(exp.amount)}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditExpenseModal(exp)}
                              aria-label={`Edit expense ${exp.title}`}
                              className="p-1.5 rounded-md bg-[var(--pg-surface-alt)] hover:bg-[var(--pg-hover)] border border-[var(--pg-border)] text-[var(--pg-text-2)] hover:text-[var(--pg-text)]"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteExpense(exp.id)}
                              aria-label={`Delete expense ${exp.title}`}
                              className="p-1.5 rounded-md bg-[var(--pg-surface-alt)] hover:bg-[var(--pg-alert-bg)] border border-[var(--pg-border)] text-[var(--pg-muted)] hover:text-[var(--pg-danger)]"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        <div className="rounded-xl bg-[var(--pg-surface)] border border-[var(--pg-border)] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--pg-border)] bg-[var(--pg-sidebar)] text-[var(--pg-muted)]">
                  <th className="py-3 px-4 font-medium">Date</th>
                  <th className="py-3 px-3 font-medium">Description</th>
                  <th className="py-3 px-3 font-medium">Partner</th>
                  <th className="py-3 px-3 font-medium">Type</th>
                  <th className="py-3 px-3 font-medium text-right">Amount</th>
                  <th className="py-3 px-4 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--pg-border)]">
                {(subTab === 'capital' ? workingCapitalRows : setupRows).length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="py-12 text-center text-[var(--pg-muted)]"
                    >
                      No records in this section yet.
                    </td>
                  </tr>
                ) : (
                  (subTab === 'capital' ? workingCapitalRows : setupRows).map((cap) => (
                    <tr key={cap.id} className="hover:bg-[var(--pg-hover)]">
                      <td className="py-3 px-4 font-mono text-[var(--pg-text-2)]">
                        {cap.entryDate}
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-medium text-[var(--pg-text)]">{cap.title}</div>
                        {cap.notes && (
                          <div className="text-[11px] text-[var(--pg-muted)]">{cap.notes}</div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-[var(--pg-text-2)]">{cap.partnerName}</td>
                      <td className="py-3 px-3 text-[var(--pg-muted)]">
                        {cap.entryType === 'cash_in'
                          ? 'Cash In'
                          : cap.entryType === 'withdrawal'
                            ? 'Withdrawal'
                            : 'Setup CapEx'}
                      </td>
                      <td
                        className={`py-3 px-3 text-right font-mono font-semibold tabular-nums ${
                          cap.entryType === 'withdrawal'
                            ? 'text-[var(--pg-danger)]'
                            : cap.entryType === 'cash_in'
                              ? 'text-[var(--pg-positive)]'
                              : 'text-[var(--pg-text)]'
                        }`}
                      >
                        {cap.entryType === 'withdrawal' ? '-' : ''}
                        {formatINR(cap.amount)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditCapitalModal(cap)}
                            aria-label={`Edit capital entry ${cap.title}`}
                            className="p-1.5 rounded-md bg-[var(--pg-surface-alt)] hover:bg-[var(--pg-hover)] border border-[var(--pg-border)] text-[var(--pg-text-2)] hover:text-[var(--pg-text)]"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteCapital(cap.id)}
                            aria-label={`Delete capital entry ${cap.title}`}
                            className="p-1.5 rounded-md bg-[var(--pg-surface-alt)] hover:bg-[var(--pg-alert-bg)] border border-[var(--pg-border)] text-[var(--pg-muted)] hover:text-[var(--pg-danger)]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add / Edit Expense Modal */}
      {showAdd && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={editingExpense ? 'Edit Expense' : 'Record Expense'}
        >
          <form
            onSubmit={handleSaveExpense}
            className="w-full max-w-md bg-[var(--pg-surface)] border border-[var(--pg-border)] rounded-xl p-6 space-y-3.5 text-xs shadow-xl"
          >
            <div className="flex items-center justify-between pb-2 border-b border-[var(--pg-border)]">
              <h2 className="font-display text-base font-semibold text-[var(--pg-text)]">
                {editingExpense ? 'Edit Store Expense' : 'Record Store Expense'}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setShowAdd(false);
                  setEditingExpense(null);
                }}
                aria-label="Close expense modal"
              >
                <X className="w-4 h-4 text-[var(--pg-muted)] hover:text-[var(--pg-text)]" />
              </button>
            </div>
            <div>
              <label htmlFor="ex-title" className="block text-[var(--pg-text-2)] mb-1">
                Title / Description
              </label>
              <input
                id="ex-title"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Shop Rent or Electricity Bill"
                className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text)] placeholder:text-[var(--pg-muted)]"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="ex-cat" className="block text-[var(--pg-text-2)] mb-1">
                  Category
                </label>
                <select
                  id="ex-cat"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text)]"
                >
                  {EXPENSE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="ex-amt" className="block text-[var(--pg-text-2)] mb-1">
                  Amount (₹)
                </label>
                <input
                  id="ex-amt"
                  type="number"
                  step="0.01"
                  min={1}
                  required
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] font-mono text-[var(--pg-text)]"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="ex-date" className="block text-[var(--pg-text-2)] mb-1">
                  Date
                </label>
                <input
                  id="ex-date"
                  type="date"
                  required
                  value={expenseDate}
                  onChange={(e) => setExpenseDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] font-mono text-[var(--pg-text)]"
                />
              </div>
              <div>
                <label htmlFor="ex-mode" className="block text-[var(--pg-text-2)] mb-1">
                  Payment Method
                </label>
                <select
                  id="ex-mode"
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text)]"
                >
                  <option value="Cash">Cash</option>
                  <option value="UPI">UPI</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="Card">Card</option>
                  <option value="Partner">Partner (Personal)</option>
                </select>
              </div>
            </div>
            <div>
              <label htmlFor="ex-paid-by" className="block text-[var(--pg-text-2)] mb-1">
                Paid By Partner / Store
              </label>
              <select
                id="ex-paid-by"
                value={paidBy}
                onChange={(e) => setPaidBy(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text)]"
              >
                <option value="Store">Store Counter / Bank</option>
                {PARTNER_ACTORS.map((actor) => (
                  <option key={actor} value={actor}>
                    {actor}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="ex-notes" className="block text-[var(--pg-text-2)] mb-1">
                Notes
              </label>
              <input
                id="ex-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text)]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowAdd(false);
                  setEditingExpense(null);
                }}
                className="px-4 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text-2)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-lg bg-[var(--pg-accent)] hover:bg-[var(--pg-accent-hover)] text-[var(--pg-accent-fg)] font-semibold"
              >
                {saving ? 'Saving...' : editingExpense ? 'Save Changes' : 'Save Expense'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add / Edit Capital / Partner Entry Modal */}
      {showCapitalModal && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={editingCapital ? 'Edit Capital Entry' : 'Add Capital Entry'}
        >
          <form
            onSubmit={handleSaveCapital}
            className="w-full max-w-md bg-[var(--pg-surface)] border border-[var(--pg-border)] rounded-xl p-6 space-y-3.5 text-xs shadow-xl"
          >
            <div className="flex items-center justify-between pb-2 border-b border-[var(--pg-border)]">
              <h2 className="font-display text-base font-semibold text-[var(--pg-text)]">
                {editingCapital ? 'Edit Capital / Setup Entry' : 'Add Partner Capital / Cash-In'}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setShowCapitalModal(false);
                  setEditingCapital(null);
                }}
                aria-label="Close capital modal"
              >
                <X className="w-4 h-4 text-[var(--pg-muted)] hover:text-[var(--pg-text)]" />
              </button>
            </div>
            <div>
              <label htmlFor="cap-title" className="block text-[var(--pg-text-2)] mb-1">
                Title / Description
              </label>
              <input
                id="cap-title"
                required
                value={capTitle}
                onChange={(e) => setCapTitle(e.target.value)}
                placeholder="e.g., Bicky Working Capital Cash-In"
                className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text)] placeholder:text-[var(--pg-muted)]"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="cap-partner" className="block text-[var(--pg-text-2)] mb-1">
                  Partner Name
                </label>
                <input
                  id="cap-partner"
                  value={capPartner}
                  onChange={(e) => setCapPartner(e.target.value)}
                  placeholder="e.g., Bicky / Aman"
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text)]"
                />
              </div>
              <div>
                <label htmlFor="cap-type" className="block text-[var(--pg-text-2)] mb-1">
                  Entry Type
                </label>
                <select
                  id="cap-type"
                  value={capType}
                  onChange={(e) =>
                    setCapType(
                      e.target.value as 'cash_in' | 'withdrawal' | 'setup_investment'
                    )
                  }
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text)]"
                >
                  <option value="cash_in">Store Cash-In (+Balance)</option>
                  <option value="withdrawal">Partner Withdrawal (-Balance)</option>
                  <option value="setup_investment">Setup Investment (CapEx)</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="cap-amt" className="block text-[var(--pg-text-2)] mb-1">
                  Amount (₹)
                </label>
                <input
                  id="cap-amt"
                  type="number"
                  step="0.01"
                  min={1}
                  required
                  value={capAmount}
                  onChange={(e) => setCapAmount(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] font-mono text-[var(--pg-text)]"
                />
              </div>
              <div>
                <label htmlFor="cap-date" className="block text-[var(--pg-text-2)] mb-1">
                  Date
                </label>
                <input
                  id="cap-date"
                  type="date"
                  required
                  value={capDate}
                  onChange={(e) => setCapDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] font-mono text-[var(--pg-text)]"
                />
              </div>
            </div>
            <div>
              <label htmlFor="cap-notes" className="block text-[var(--pg-text-2)] mb-1">
                Notes
              </label>
              <input
                id="cap-notes"
                value={capNotes}
                onChange={(e) => setCapNotes(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text)]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowCapitalModal(false);
                  setEditingCapital(null);
                }}
                className="px-4 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text-2)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingCap}
                className="px-4 py-2 rounded-lg bg-[var(--pg-accent)] hover:bg-[var(--pg-accent-hover)] text-[var(--pg-accent-fg)] font-semibold"
              >
                {savingCap ? 'Saving...' : editingCapital ? 'Save Changes' : 'Save Entry'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
