import { useMemo, useState, type FormEvent } from 'react';
import { ArrowRightLeft, Edit3, Handshake, Plus, Trash2, Wallet, Wrench, X } from 'lucide-react';
import type {
  CapitalEntry,
  PartnerLedgerSummary,
  PartnerTransfer,
  StorePartner,
  UserRole,
} from '../types/store';
import { apiFetch } from '../utils/api';
import { formatINR, normalizeStorePartner, STORE_PARTNERS } from '../utils/billingMath';

interface PartnersSetupViewProps {
  partnerLedger: PartnerLedgerSummary | null;
  userRole: UserRole;
  onRefresh: () => void;
}

type SetupFilter = 'All' | StorePartner | 'Security';

export function PartnersSetupView({
  partnerLedger,
  userRole: _userRole,
  onRefresh,
}: PartnersSetupViewProps) {
  const [setupFilter, setSetupFilter] = useState<SetupFilter>('All');
  const [error, setError] = useState<string | null>(null);
  const [confirmDeleteCapId, setConfirmDeleteCapId] = useState<number | null>(null);
  const [confirmDeleteTransferId, setConfirmDeleteTransferId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Cash / Material Contribution Modal (Create or Edit)
  const [showCashModal, setShowCashModal] = useState(false);
  const [editingCashEntry, setEditingCashEntry] = useState<CapitalEntry | null>(null);
  const [cashTitle, setCashTitle] = useState('');
  const [cashPartner, setCashPartner] = useState<StorePartner>('Dharmendra');
  const [cashType, setCashType] = useState<'cash_in' | 'withdrawal'>('cash_in');
  const [cashAmount, setCashAmount] = useState('');
  const [cashDate, setCashDate] = useState(new Date().toISOString().slice(0, 10));
  const [cashNotes, setCashNotes] = useState('');
  const [savingCash, setSavingCash] = useState(false);

  // Partner-to-Partner Transfer Modal (Create or Edit)
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [editingTransfer, setEditingTransfer] = useState<PartnerTransfer | null>(null);
  const [fromPartner, setFromPartner] = useState<StorePartner>('Abhinash');
  const [toPartner, setToPartner] = useState<StorePartner>('Dharmendra');
  const [transferAmount, setTransferAmount] = useState('');
  const [transferDate, setTransferDate] = useState(new Date().toISOString().slice(0, 10));
  const [transferNotes, setTransferNotes] = useState('');
  const [savingTransfer, setSavingTransfer] = useState(false);

  // Itemized Setup Investment Modal (Create or Edit)
  const [showSetupModal, setShowSetupModal] = useState(false);
  const [editingSetupEntry, setEditingSetupEntry] = useState<CapitalEntry | null>(null);
  const [setupTitle, setSetupTitle] = useState('');
  const [setupPartner, setSetupPartner] = useState<string>('Dharmendra');
  const [setupAmount, setSetupAmount] = useState('');
  const [setupDate, setSetupDate] = useState(new Date().toISOString().slice(0, 10));
  const [setupNotes, setSetupNotes] = useState('');
  const [savingSetup, setSavingSetup] = useState(false);

  const filteredSetupEntries = useMemo(() => {
    const entries = partnerLedger?.setupEntries || [];
    if (setupFilter === 'All') return entries;
    return entries.filter((e) => normalizeStorePartner(e.partnerName) === setupFilter);
  }, [partnerLedger, setupFilter]);

  const filteredSetupTotal = useMemo(
    () =>
      filteredSetupEntries.reduce((sum, e) => sum + (parseFloat(e.amount) || 0), 0),
    [filteredSetupEntries]
  );

  function openAddCashModal() {
    setEditingCashEntry(null);
    setCashTitle('');
    setCashPartner('Dharmendra');
    setCashType('cash_in');
    setCashAmount('');
    setCashDate(new Date().toISOString().slice(0, 10));
    setCashNotes('');
    setShowCashModal(true);
  }

  function openEditCashModal(cap: CapitalEntry) {
    setEditingCashEntry(cap);
    setCashTitle(cap.title);
    const norm = normalizeStorePartner(cap.partnerName);
    setCashPartner(norm === 'Security' || norm === 'Other' ? 'Dharmendra' : norm);
    setCashType(cap.entryType === 'withdrawal' ? 'withdrawal' : 'cash_in');
    setCashAmount(String(Number(cap.amount || 0)));
    setCashDate(cap.entryDate || new Date().toISOString().slice(0, 10));
    setCashNotes(cap.notes || '');
    setShowCashModal(true);
  }

  async function handleSaveCashEntry(e: FormEvent) {
    e.preventDefault();
    setSavingCash(true);
    setError(null);
    try {
      const payload = {
        title: cashTitle.trim(),
        partnerName: cashPartner,
        entryType: cashType,
        amount: Number(cashAmount),
        entryDate: cashDate,
        notes: cashNotes.trim(),
      };
      if (editingCashEntry) {
        await apiFetch(`/api/capital/${editingCashEntry.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch('/api/capital', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setShowCashModal(false);
      setEditingCashEntry(null);
      setCashTitle('');
      setCashAmount('');
      setCashNotes('');
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save capital entry.');
    } finally {
      setSavingCash(false);
    }
  }

  function openAddTransferModal() {
    setEditingTransfer(null);
    setFromPartner('Abhinash');
    setToPartner('Dharmendra');
    setTransferAmount('');
    setTransferDate(new Date().toISOString().slice(0, 10));
    setTransferNotes('');
    setShowTransferModal(true);
  }

  function openEditTransferModal(tr: PartnerTransfer) {
    setEditingTransfer(tr);
    const fromNorm = normalizeStorePartner(tr.fromPartner);
    const toNorm = normalizeStorePartner(tr.toPartner);
    setFromPartner(fromNorm === 'Security' || fromNorm === 'Other' ? 'Abhinash' : fromNorm);
    setToPartner(toNorm === 'Security' || toNorm === 'Other' ? 'Dharmendra' : toNorm);
    setTransferAmount(String(Number(tr.amount || 0)));
    setTransferDate(tr.transferDate || new Date().toISOString().slice(0, 10));
    setTransferNotes(tr.notes || '');
    setShowTransferModal(true);
  }

  async function handleSaveTransfer(e: FormEvent) {
    e.preventDefault();
    if (fromPartner === toPartner) {
      setError('From Partner and To Partner must be different.');
      return;
    }
    setSavingTransfer(true);
    setError(null);
    try {
      const payload = {
        fromPartner,
        toPartner,
        amount: Number(transferAmount),
        transferDate,
        notes: transferNotes.trim(),
      };
      if (editingTransfer) {
        await apiFetch(`/api/partner-transfers/${editingTransfer.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch('/api/partner-transfers', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setShowTransferModal(false);
      setEditingTransfer(null);
      setTransferAmount('');
      setTransferNotes('');
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save partner transfer.');
    } finally {
      setSavingTransfer(false);
    }
  }

  function openAddSetupModal() {
    setEditingSetupEntry(null);
    setSetupTitle('');
    setSetupPartner('Dharmendra');
    setSetupAmount('');
    setSetupDate(new Date().toISOString().slice(0, 10));
    setSetupNotes('');
    setShowSetupModal(true);
  }

  function openEditSetupModal(item: CapitalEntry) {
    setEditingSetupEntry(item);
    setSetupTitle(item.title);
    const norm = normalizeStorePartner(item.partnerName);
    setSetupPartner(norm === 'Security' ? 'Security D,A,B,A' : norm);
    setSetupAmount(String(Number(item.amount || 0)));
    setSetupDate(item.entryDate || new Date().toISOString().slice(0, 10));
    setSetupNotes(item.notes || '');
    setShowSetupModal(true);
  }

  async function handleSaveSetupEntry(e: FormEvent) {
    e.preventDefault();
    setSavingSetup(true);
    setError(null);
    try {
      const payload = {
        title: setupTitle.trim(),
        partnerName: setupPartner,
        entryType: 'setup_investment',
        amount: Number(setupAmount),
        entryDate: setupDate,
        notes: setupNotes.trim(),
      };
      if (editingSetupEntry) {
        await apiFetch(`/api/capital/${editingSetupEntry.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch('/api/capital', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setShowSetupModal(false);
      setEditingSetupEntry(null);
      setSetupTitle('');
      setSetupAmount('');
      setSetupNotes('');
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save setup investment entry.');
    } finally {
      setSavingSetup(false);
    }
  }

  async function handleDeleteCapital(id: number) {
    setDeletingId(`cap-${id}`);
    setError(null);
    try {
      await apiFetch(`/api/capital/${id}`, { method: 'DELETE' });
      setConfirmDeleteCapId(null);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete entry.');
      setConfirmDeleteCapId(null);
    } finally {
      setDeletingId(null);
    }
  }

  async function handleDeleteTransfer(id: number) {
    setDeletingId(`tr-${id}`);
    setError(null);
    try {
      await apiFetch(`/api/partner-transfers/${id}`, { method: 'DELETE' });
      setConfirmDeleteTransferId(null);
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete transfer.');
      setConfirmDeleteTransferId(null);
    } finally {
      setDeletingId(null);
    }
  }

  if (!partnerLedger) {
    return (
      <div className="p-8 rounded-xl bg-[var(--pg-surface)] border border-[var(--pg-border)] text-center text-sm text-[var(--pg-muted)]">
        Loading 4-partner investment ledger...
      </div>
    );
  }

  const { rows, totals, cashEntries, transfers, setupEntries } = partnerLedger;

  return (
    <div className="space-y-6">
      {/* Header & Quick Actions */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[var(--pg-text)] tracking-tight">
            Partners Investment &amp; Setup
          </h1>
          <p className="text-xs text-[var(--pg-muted)] mt-0.5">
            4-partner capital reconciliation (₹40,000 target each), internal transfers &amp; store setup ledger
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openAddCashModal}
            className="px-3.5 py-2 rounded-lg bg-[var(--pg-surface)] hover:bg-[var(--pg-hover)] border border-[var(--pg-border-strong)] text-xs font-medium text-[var(--pg-text)] flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Wallet className="w-3.5 h-3.5 text-[var(--pg-accent-text)]" />
            Add Cash / Material
          </button>
          <button
            type="button"
            onClick={openAddTransferModal}
            className="px-3.5 py-2 rounded-lg bg-[var(--pg-surface)] hover:bg-[var(--pg-hover)] border border-[var(--pg-border-strong)] text-xs font-medium text-[var(--pg-text)] flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <ArrowRightLeft className="w-3.5 h-3.5 text-[var(--pg-accent-text)]" />
            Record Transfer
          </button>
          <button
            type="button"
            onClick={openAddSetupModal}
            className="px-4 py-2 rounded-lg bg-[var(--pg-accent)] hover:bg-[var(--pg-accent-hover)] text-[var(--pg-accent-fg)] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Setup Entry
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

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-xl bg-[var(--pg-surface)] border border-[var(--pg-border)]">
          <div className="text-xs text-[var(--pg-muted)]">4-Partner Target Capital</div>
          <div className="mt-2 font-mono text-xl font-semibold text-[var(--pg-text)] tabular-nums">
            {formatINR(totals.targetCapital)}
          </div>
          <div className="mt-1 text-[11px] text-[var(--pg-muted)]">₹40,000 per partner × 4</div>
        </div>

        <div className="p-4 rounded-xl bg-[var(--pg-surface)] border border-[var(--pg-border)]">
          <div className="text-xs text-[var(--pg-muted)]">Total Net Contributed</div>
          <div className="mt-2 font-mono text-xl font-semibold text-[var(--pg-positive)] tabular-nums">
            {formatINR(totals.netContributed)}
          </div>
          <div className="mt-1 text-[11px] text-[var(--pg-muted)]">
            Setup + Security + Cash/Material
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[var(--pg-surface)] border border-[var(--pg-border)]">
          <div className="text-xs text-[var(--pg-muted)]">Pending Partner Capital</div>
          <div
            className={`mt-2 font-mono text-xl font-semibold tabular-nums ${
              totals.pendingPayable > 0 ? 'text-[var(--pg-warn)]' : 'text-[var(--pg-positive)]'
            }`}
          >
            {formatINR(totals.pendingPayable)}
          </div>
          <div className="mt-1 text-[11px] text-[var(--pg-muted)]">
            Remaining to reach ₹1,60,000
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[var(--pg-surface)] border border-[var(--pg-border)]">
          <div className="text-xs text-[var(--pg-muted)]">Setup &amp; Security Ledger</div>
          <div className="mt-2 font-mono text-xl font-semibold text-[var(--pg-text)] tabular-nums">
            {formatINR(totals.setupAndSecurityTotal)}
          </div>
          <div className="mt-1 text-[11px] text-[var(--pg-muted)]">
            {setupEntries.length} itemized setup entries
          </div>
        </div>
      </div>

      {/* Table A — 4-Partner Capital Summary */}
      <div className="rounded-xl bg-[var(--pg-surface)] border border-[var(--pg-border)] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[var(--pg-border)] bg-[var(--pg-sidebar)] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Handshake className="w-4 h-4 text-[var(--pg-accent-text)]" />
            <h2 className="font-display text-sm sm:text-base font-semibold text-[var(--pg-text)]">
              Table A · 4-Partner Capital Summary
            </h2>
          </div>
          <span className="text-[11px] text-[var(--pg-muted)]">
            Security ₹25,000 split 1/4th (₹6,250) each
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[var(--pg-border)] bg-[var(--pg-surface-alt)] text-[var(--pg-muted)]">
                <th className="py-3 px-4 font-medium">Partner Name</th>
                <th className="py-3 px-3 font-medium text-right">Target Capital</th>
                <th className="py-3 px-3 font-medium text-right">1/4th Security</th>
                <th className="py-3 px-3 font-medium text-right">Setup Paid</th>
                <th className="py-3 px-3 font-medium text-right">Cash / Material</th>
                <th className="py-3 px-3 font-medium text-right">Internal Transfer</th>
                <th className="py-3 px-3 font-medium text-right">Net Contributed</th>
                <th className="py-3 px-3 font-medium text-right">Pending Payable</th>
                <th className="py-3 px-4 font-medium">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--pg-border)]">
              {rows.map((r) => (
                <tr key={r.partnerName} className="hover:bg-[var(--pg-hover)]">
                  <td className="py-3 px-4 font-semibold text-[var(--pg-text)] whitespace-nowrap">
                    {r.partnerName}
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-[var(--pg-text-2)] tabular-nums">
                    {formatINR(r.targetCapital)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-[var(--pg-text-2)] tabular-nums">
                    {formatINR(r.securityDepositShare)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-[var(--pg-text)] tabular-nums">
                    {formatINR(r.setupExpensesPaid)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono text-[var(--pg-text)] tabular-nums">
                    {formatINR(r.cashMaterialPaid)}
                  </td>
                  <td
                    className={`py-3 px-3 text-right font-mono tabular-nums ${
                      r.internalTransferNet > 0
                        ? 'text-[var(--pg-positive)]'
                        : r.internalTransferNet < 0
                          ? 'text-[var(--pg-warn)]'
                          : 'text-[var(--pg-muted)]'
                    }`}
                  >
                    {r.internalTransferNet > 0 ? '+' : ''}
                    {formatINR(r.internalTransferNet)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono font-semibold text-[var(--pg-text)] tabular-nums">
                    {formatINR(r.netContributed)}
                  </td>
                  <td
                    className={`py-3 px-3 text-right font-mono font-semibold tabular-nums ${
                      r.pendingPayable > 0 ? 'text-[var(--pg-warn)]' : 'text-[var(--pg-positive)]'
                    }`}
                  >
                    {formatINR(r.pendingPayable)}
                  </td>
                  <td className="py-3 px-4 text-[11px] text-[var(--pg-muted)] whitespace-nowrap">
                    {r.notes}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-[var(--pg-border-strong)] bg-[var(--pg-sidebar)] font-semibold text-[var(--pg-text)]">
                <td className="py-3 px-4">Total (4 Partners)</td>
                <td className="py-3 px-3 text-right font-mono tabular-nums">
                  {formatINR(totals.targetCapital)}
                </td>
                <td className="py-3 px-3 text-right font-mono tabular-nums">
                  {formatINR(totals.securityDepositShare)}
                </td>
                <td className="py-3 px-3 text-right font-mono tabular-nums">
                  {formatINR(totals.setupExpensesPaid)}
                </td>
                <td className="py-3 px-3 text-right font-mono tabular-nums">
                  {formatINR(totals.cashMaterialPaid)}
                </td>
                <td className="py-3 px-3 text-right font-mono tabular-nums">
                  {formatINR(totals.internalTransferNet)}
                </td>
                <td className="py-3 px-3 text-right font-mono text-[var(--pg-positive)] tabular-nums">
                  {formatINR(totals.netContributed)}
                </td>
                <td className="py-3 px-3 text-right font-mono text-[var(--pg-warn)] tabular-nums">
                  {formatINR(totals.pendingPayable)}
                </td>
                <td className="py-3 px-4 text-[11px] text-[var(--pg-muted)]">
                  Reconciled
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* Cash Contributions & Internal Partner Transfers */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Cash / Material Capital Contributions */}
        <div className="lg:col-span-7 rounded-xl bg-[var(--pg-surface)] border border-[var(--pg-border)] overflow-hidden">
          <div className="px-5 py-3 border-b border-[var(--pg-border)] bg-[var(--pg-sidebar)] flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-[var(--pg-text)]">
              Cash / Material Capital Entries ({cashEntries.length})
            </h3>
            <button
              type="button"
              onClick={openAddCashModal}
              className="text-xs font-medium text-[var(--pg-accent-text)] hover:underline"
            >
              + Add Cash Entry
            </button>
          </div>
          <div className="overflow-x-auto max-h-64">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--pg-border)] text-[var(--pg-muted)] bg-[var(--pg-surface-alt)]">
                  <th className="py-2.5 px-4 font-medium">Date</th>
                  <th className="py-2.5 px-3 font-medium">Partner</th>
                  <th className="py-2.5 px-3 font-medium">Description</th>
                  <th className="py-2.5 px-3 font-medium text-right">Amount</th>
                  <th className="py-2.5 px-4 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--pg-border)]">
                {cashEntries.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="py-8 text-center text-[var(--pg-muted)]"
                    >
                      No cash/material capital entries yet.
                    </td>
                  </tr>
                ) : (
                  cashEntries.map((cap) => (
                    <tr key={cap.id} className="hover:bg-[var(--pg-hover)]">
                      <td className="py-2.5 px-4 font-mono text-[var(--pg-text-2)] whitespace-nowrap">
                        {cap.entryDate}
                      </td>
                      <td className="py-2.5 px-3 font-medium text-[var(--pg-text)]">
                        {cap.partnerName}
                      </td>
                      <td className="py-2.5 px-3 text-[var(--pg-text-2)]">
                        <div>{cap.title}</div>
                        {cap.actorName && (
                          <div className="text-[10px] text-[var(--pg-muted)]">
                            By {cap.actorName}
                          </div>
                        )}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono font-semibold tabular-nums ${
                          cap.entryType === 'withdrawal'
                            ? 'text-[var(--pg-danger)]'
                            : 'text-[var(--pg-positive)]'
                        }`}
                      >
                        {cap.entryType === 'withdrawal' ? '-' : ''}
                        {formatINR(cap.amount)}
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        {confirmDeleteCapId === cap.id ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={deletingId === `cap-${cap.id}`}
                              onClick={() => handleDeleteCapital(cap.id)}
                              className="px-2 py-0.5 rounded bg-red-600 text-white text-[11px] font-semibold"
                            >
                              {deletingId === `cap-${cap.id}` ? '...' : 'Confirm'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteCapId(null)}
                              className="px-1.5 py-0.5 rounded bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[11px]"
                            >
                              No
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditCashModal(cap)}
                              aria-label={`Edit capital entry ${cap.title}`}
                              className="p-1 rounded bg-[var(--pg-surface-alt)] hover:bg-[var(--pg-hover)] border border-[var(--pg-border)] text-[var(--pg-text-2)] hover:text-[var(--pg-text)]"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteCapId(cap.id)}
                              aria-label={`Delete capital entry ${cap.title}`}
                              className="p-1 rounded bg-[var(--pg-surface-alt)] hover:bg-[var(--pg-alert-bg)] border border-[var(--pg-border)] text-[var(--pg-muted)] hover:text-[var(--pg-danger)]"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Partner-to-Partner Transfers */}
        <div className="lg:col-span-5 rounded-xl bg-[var(--pg-surface)] border border-[var(--pg-border)] overflow-hidden">
          <div className="px-5 py-3 border-b border-[var(--pg-border)] bg-[var(--pg-sidebar)] flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-[var(--pg-text)]">
              Internal Transfers ({transfers.length})
            </h3>
            <button
              type="button"
              onClick={openAddTransferModal}
              className="text-xs font-medium text-[var(--pg-accent-text)] hover:underline"
            >
              + New Transfer
            </button>
          </div>
          <div className="overflow-x-auto max-h-64">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--pg-border)] text-[var(--pg-muted)] bg-[var(--pg-surface-alt)]">
                  <th className="py-2.5 px-4 font-medium">Date</th>
                  <th className="py-2.5 px-3 font-medium">From → To</th>
                  <th className="py-2.5 px-3 font-medium text-right">Amount</th>
                  <th className="py-2.5 px-4 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--pg-border)]">
                {transfers.length === 0 ? (
                  <tr>
                    <td
                      colSpan={4}
                      className="py-8 text-center text-[var(--pg-muted)]"
                    >
                      No internal partner transfers recorded.
                    </td>
                  </tr>
                ) : (
                  transfers.map((tr) => (
                    <tr key={tr.id} className="hover:bg-[var(--pg-hover)]">
                      <td className="py-2.5 px-4 font-mono text-[var(--pg-text-2)] whitespace-nowrap">
                        {tr.transferDate}
                      </td>
                      <td className="py-2.5 px-3 text-[var(--pg-text)]">
                        <div className="font-medium">
                          {tr.fromPartner} → {tr.toPartner}
                        </div>
                        {tr.notes && (
                          <div className="text-[11px] text-[var(--pg-muted)] truncate max-w-[180px]">
                            {tr.notes}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-semibold text-[var(--pg-accent-text)] tabular-nums">
                        {formatINR(tr.amount)}
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        {confirmDeleteTransferId === tr.id ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={deletingId === `tr-${tr.id}`}
                              onClick={() => handleDeleteTransfer(tr.id)}
                              className="px-2 py-0.5 rounded bg-red-600 text-white text-[11px] font-semibold"
                            >
                              {deletingId === `tr-${tr.id}` ? '...' : 'Confirm'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteTransferId(null)}
                              className="px-1.5 py-0.5 rounded bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[11px]"
                            >
                              No
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditTransferModal(tr)}
                              aria-label={`Edit transfer ${tr.fromPartner} to ${tr.toPartner}`}
                              className="p-1 rounded bg-[var(--pg-surface-alt)] hover:bg-[var(--pg-hover)] border border-[var(--pg-border)] text-[var(--pg-text-2)] hover:text-[var(--pg-text)]"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteTransferId(tr.id)}
                              aria-label={`Delete transfer ${tr.fromPartner} to ${tr.toPartner}`}
                              className="p-1 rounded bg-[var(--pg-surface-alt)] hover:bg-[var(--pg-alert-bg)] border border-[var(--pg-border)] text-[var(--pg-muted)] hover:text-[var(--pg-danger)]"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Table B — Itemized Store Setup & Investment Ledger */}
      <div className="rounded-xl bg-[var(--pg-surface)] border border-[var(--pg-border)] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[var(--pg-border)] bg-[var(--pg-sidebar)] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Wrench className="w-4 h-4 text-[var(--pg-accent-text)]" />
            <h2 className="font-display text-sm sm:text-base font-semibold text-[var(--pg-text)]">
              Table B · Itemized Store Setup &amp; Investment Ledger ({filteredSetupEntries.length} items ·{' '}
              <span className="font-mono text-[var(--pg-accent-text)]">{formatINR(filteredSetupTotal)}</span>)
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { key: 'All', label: 'All' },
                { key: 'Dharmendra', label: 'Dharmendra' },
                { key: 'Aman', label: 'Aman' },
                { key: 'Bicky', label: 'Bicky' },
                { key: 'Abhinash', label: 'Abhinash' },
                { key: 'Security', label: 'Security D,A,B,A' },
              ] as const
            ).map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setSetupFilter(f.key)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  setupFilter === f.key
                    ? 'bg-[var(--pg-accent)] text-[var(--pg-accent-fg)] font-semibold'
                    : 'bg-[var(--pg-surface)] text-[var(--pg-text-2)] hover:text-[var(--pg-text)] border border-[var(--pg-border)]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto max-h-[460px]">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[var(--pg-border)] bg-[var(--pg-surface-alt)] text-[var(--pg-muted)] sticky top-0">
                <th className="py-3 px-4 font-medium">Date</th>
                <th className="py-3 px-3 font-medium">Investment / Setup Head</th>
                <th className="py-3 px-3 font-medium">Paid By Partner</th>
                <th className="py-3 px-3 font-medium">Logged By</th>
                <th className="py-3 px-3 font-medium text-right">Amount</th>
                <th className="py-3 px-4 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--pg-border)]">
              {filteredSetupEntries.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="py-10 text-center text-[var(--pg-muted)]"
                  >
                    No setup investment entries found for this filter.
                  </td>
                </tr>
              ) : (
                filteredSetupEntries.map((item) => (
                  <tr key={item.id} className="hover:bg-[var(--pg-hover)]">
                    <td className="py-2.5 px-4 font-mono text-[var(--pg-text-2)] whitespace-nowrap">
                      {item.entryDate}
                    </td>
                    <td className="py-2.5 px-3 text-[var(--pg-text)] font-medium">
                      <div>{item.title}</div>
                      {item.notes && (
                        <div className="text-[11px] font-normal text-[var(--pg-muted)]">
                          {item.notes}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span className="px-2 py-0.5 rounded bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text-2)] font-medium">
                        {item.partnerName}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-[var(--pg-muted)] whitespace-nowrap">
                      {item.actorName || item.createdByUid}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold text-[var(--pg-text)] tabular-nums whitespace-nowrap">
                      {formatINR(item.amount)}
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      {confirmDeleteCapId === item.id ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={deletingId === `cap-${item.id}`}
                            onClick={() => handleDeleteCapital(item.id)}
                            className="px-2 py-0.5 rounded bg-red-600 text-white text-[11px] font-semibold"
                          >
                            {deletingId === `cap-${item.id}` ? '...' : 'Confirm'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteCapId(null)}
                            className="px-1.5 py-0.5 rounded bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[11px]"
                          >
                            No
                          </button>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditSetupModal(item)}
                            aria-label={`Edit setup entry ${item.title}`}
                            className="p-1.5 rounded-md bg-[var(--pg-surface-alt)] hover:bg-[var(--pg-hover)] border border-[var(--pg-border)] text-[var(--pg-text-2)] hover:text-[var(--pg-text)]"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteCapId(item.id)}
                            aria-label={`Delete setup entry ${item.title}`}
                            className="p-1.5 rounded-md bg-[var(--pg-surface-alt)] hover:bg-[var(--pg-alert-bg)] border border-[var(--pg-border)] text-[var(--pg-muted)] hover:text-[var(--pg-danger)]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal 1: Add / Edit Cash / Material Contribution */}
      {showCashModal && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={editingCashEntry ? 'Edit Cash or Material Contribution' : 'Add Partner Cash or Material Contribution'}
        >
          <form
            onSubmit={handleSaveCashEntry}
            className="w-full max-w-md bg-[var(--pg-surface)] border border-[var(--pg-border)] rounded-xl p-6 space-y-3.5 text-xs shadow-xl"
          >
            <div className="flex items-center justify-between pb-2 border-b border-[var(--pg-border)]">
              <h2 className="font-display text-base font-semibold text-[var(--pg-text)]">
                {editingCashEntry ? 'Edit Cash / Material Capital' : 'Add Cash / Material Capital'}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setShowCashModal(false);
                  setEditingCashEntry(null);
                }}
                aria-label="Close modal"
              >
                <X className="w-4 h-4 text-[var(--pg-muted)]" />
              </button>
            </div>
            <div>
              <label htmlFor="pc-title" className="block text-[var(--pg-text-2)] mb-1">
                Description
              </label>
              <input
                id="pc-title"
                required
                value={cashTitle}
                onChange={(e) => setCashTitle(e.target.value)}
                placeholder="e.g., Store Stock Capital Cash-In"
                className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text)]"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="pc-partner" className="block text-[var(--pg-text-2)] mb-1">
                  Partner
                </label>
                <select
                  id="pc-partner"
                  value={cashPartner}
                  onChange={(e) => setCashPartner(e.target.value as StorePartner)}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text)]"
                >
                  {STORE_PARTNERS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="pc-type" className="block text-[var(--pg-text-2)] mb-1">
                  Type
                </label>
                <select
                  id="pc-type"
                  value={cashType}
                  onChange={(e) =>
                    setCashType(e.target.value as 'cash_in' | 'withdrawal')
                  }
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text)]"
                >
                  <option value="cash_in">Cash / Material In (+)</option>
                  <option value="withdrawal">Partner Withdrawal (-)</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="pc-amt" className="block text-[var(--pg-text-2)] mb-1">
                  Amount (₹)
                </label>
                <input
                  id="pc-amt"
                  type="number"
                  step="0.01"
                  min={1}
                  required
                  value={cashAmount}
                  onChange={(e) => setCashAmount(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] font-mono text-[var(--pg-text)]"
                />
              </div>
              <div>
                <label htmlFor="pc-date" className="block text-[var(--pg-text-2)] mb-1">
                  Date
                </label>
                <input
                  id="pc-date"
                  type="date"
                  required
                  value={cashDate}
                  onChange={(e) => setCashDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] font-mono text-[var(--pg-text)]"
                />
              </div>
            </div>
            <div>
              <label htmlFor="pc-notes" className="block text-[var(--pg-text-2)] mb-1">
                Notes
              </label>
              <input
                id="pc-notes"
                value={cashNotes}
                onChange={(e) => setCashNotes(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text)]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowCashModal(false);
                  setEditingCashEntry(null);
                }}
                className="px-4 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text-2)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingCash}
                className="px-4 py-2 rounded-lg bg-[var(--pg-accent)] hover:bg-[var(--pg-accent-hover)] text-[var(--pg-accent-fg)] font-semibold"
              >
                {savingCash
                  ? 'Saving...'
                  : editingCashEntry
                    ? 'Save Changes'
                    : 'Save Contribution'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal 2: Partner-to-Partner Internal Transfer */}
      {showTransferModal && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={editingTransfer ? 'Edit Partner Internal Transfer' : 'Record Partner Internal Transfer'}
        >
          <form
            onSubmit={handleSaveTransfer}
            className="w-full max-w-md bg-[var(--pg-surface)] border border-[var(--pg-border)] rounded-xl p-6 space-y-3.5 text-xs shadow-xl"
          >
            <div className="flex items-center justify-between pb-2 border-b border-[var(--pg-border)]">
              <h2 className="font-display text-base font-semibold text-[var(--pg-text)]">
                {editingTransfer
                  ? 'Edit Partner-to-Partner Transfer'
                  : 'Record Partner-to-Partner Transfer'}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setShowTransferModal(false);
                  setEditingTransfer(null);
                }}
                aria-label="Close modal"
              >
                <X className="w-4 h-4 text-[var(--pg-muted)]" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="pt-from" className="block text-[var(--pg-text-2)] mb-1">
                  From Partner (+Credit)
                </label>
                <select
                  id="pt-from"
                  value={fromPartner}
                  onChange={(e) => setFromPartner(e.target.value as StorePartner)}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text)]"
                >
                  {STORE_PARTNERS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="pt-to" className="block text-[var(--pg-text-2)] mb-1">
                  To Partner (-Adjust)
                </label>
                <select
                  id="pt-to"
                  value={toPartner}
                  onChange={(e) => setToPartner(e.target.value as StorePartner)}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text)]"
                >
                  {STORE_PARTNERS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="pt-amt" className="block text-[var(--pg-text-2)] mb-1">
                  Amount (₹)
                </label>
                <input
                  id="pt-amt"
                  type="number"
                  step="0.01"
                  min={1}
                  required
                  value={transferAmount}
                  onChange={(e) => setTransferAmount(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] font-mono text-[var(--pg-text)]"
                />
              </div>
              <div>
                <label htmlFor="pt-date" className="block text-[var(--pg-text-2)] mb-1">
                  Transfer Date
                </label>
                <input
                  id="pt-date"
                  type="date"
                  required
                  value={transferDate}
                  onChange={(e) => setTransferDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] font-mono text-[var(--pg-text)]"
                />
              </div>
            </div>
            <div>
              <label htmlFor="pt-notes" className="block text-[var(--pg-text-2)] mb-1">
                Notes
              </label>
              <input
                id="pt-notes"
                value={transferNotes}
                onChange={(e) => setTransferNotes(e.target.value)}
                placeholder="e.g., Partner capital equalization transfer"
                className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text)]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowTransferModal(false);
                  setEditingTransfer(null);
                }}
                className="px-4 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text-2)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingTransfer}
                className="px-4 py-2 rounded-lg bg-[var(--pg-accent)] hover:bg-[var(--pg-accent-hover)] text-[var(--pg-accent-fg)] font-semibold"
              >
                {savingTransfer ? 'Saving...' : editingTransfer ? 'Save Changes' : 'Save Transfer'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal 3: Add / Edit Itemized Setup Investment Entry */}
      {showSetupModal && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={editingSetupEntry ? 'Edit Setup Investment Entry' : 'Add Setup Investment Entry'}
        >
          <form
            onSubmit={handleSaveSetupEntry}
            className="w-full max-w-md bg-[var(--pg-surface)] border border-[var(--pg-border)] rounded-xl p-6 space-y-3.5 text-xs shadow-xl"
          >
            <div className="flex items-center justify-between pb-2 border-b border-[var(--pg-border)]">
              <h2 className="font-display text-base font-semibold text-[var(--pg-text)]">
                {editingSetupEntry
                  ? 'Edit Store Setup Investment Entry'
                  : 'Add Store Setup Investment Entry'}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setShowSetupModal(false);
                  setEditingSetupEntry(null);
                }}
                aria-label="Close modal"
              >
                <X className="w-4 h-4 text-[var(--pg-muted)]" />
              </button>
            </div>
            <div>
              <label htmlFor="se-title" className="block text-[var(--pg-text-2)] mb-1">
                Investment / Setup Head *
              </label>
              <input
                id="se-title"
                required
                value={setupTitle}
                onChange={(e) => setSetupTitle(e.target.value)}
                placeholder="e.g., Rack Fitting / Banner / Glass Counter"
                className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text)]"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="se-partner" className="block text-[var(--pg-text-2)] mb-1">
                  Paid By Partner *
                </label>
                <select
                  id="se-partner"
                  value={setupPartner}
                  onChange={(e) => setSetupPartner(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text)]"
                >
                  {STORE_PARTNERS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                  <option value="Security D,A,B,A">Security D,A,B,A (1/4 Split)</option>
                </select>
              </div>
              <div>
                <label htmlFor="se-amt" className="block text-[var(--pg-text-2)] mb-1">
                  Amount (₹) *
                </label>
                <input
                  id="se-amt"
                  type="number"
                  step="0.01"
                  min={1}
                  required
                  value={setupAmount}
                  onChange={(e) => setSetupAmount(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] font-mono text-[var(--pg-text)]"
                />
              </div>
            </div>
            <div>
              <label htmlFor="se-date" className="block text-[var(--pg-text-2)] mb-1">
                Date *
              </label>
              <input
                id="se-date"
                type="date"
                required
                value={setupDate}
                onChange={(e) => setSetupDate(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] font-mono text-[var(--pg-text)]"
              />
            </div>
            <div>
              <label htmlFor="se-notes" className="block text-[var(--pg-text-2)] mb-1">
                Notes
              </label>
              <input
                id="se-notes"
                value={setupNotes}
                onChange={(e) => setSetupNotes(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text)]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowSetupModal(false);
                  setEditingSetupEntry(null);
                }}
                className="px-4 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text-2)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingSetup}
                className="px-4 py-2 rounded-lg bg-[var(--pg-accent)] hover:bg-[var(--pg-accent-hover)] text-[var(--pg-accent-fg)] font-semibold"
              >
                {savingSetup
                  ? 'Saving...'
                  : editingSetupEntry
                    ? 'Save Changes'
                    : 'Save Setup Entry'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
