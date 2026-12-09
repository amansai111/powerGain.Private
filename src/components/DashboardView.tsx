import { useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Award,
  Edit3,
  Handshake,
  Package,
  Receipt,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import type { AppTab, DashboardData, Invoice, UserRole } from '../types/store';
import { apiFetch } from '../utils/api';
import { formatINR } from '../utils/billingMath';

interface DashboardViewProps {
  data: DashboardData | null;
  loading: boolean;
  userRole?: UserRole;
  onNavigate: (tab: AppTab) => void;
  onInspectInvoice: (invoiceId: number) => void;
  onEditInvoice?: (invoiceId: number) => void;
  onRefresh?: () => void;
}

export function DashboardView({
  data,
  loading,
  userRole: _userRole,
  onNavigate,
  onInspectInvoice,
  onEditInvoice,
  onRefresh,
}: DashboardViewProps) {
  const [chartView, setChartView] = useState<'monthly' | 'daily'>('monthly');
  const [chartMetric, setChartMetric] = useState<'sales' | 'profit' | 'expenses'>(
    'sales'
  );
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [hoveredMonthIdx, setHoveredMonthIdx] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [deletingInvoiceId, setDeletingInvoiceId] = useState<number | null>(null);

  async function handleDeleteInvoice(invId: number) {
    setDeletingInvoiceId(invId);
    try {
      await apiFetch(`/api/invoices/${invId}`, { method: 'DELETE' });
      setConfirmDeleteId(null);
      onRefresh?.();
    } catch {
      setConfirmDeleteId(null);
    } finally {
      setDeletingInvoiceId(null);
    }
  }

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div
              key={n}
              className="h-28 rounded-xl bg-[var(--pg-surface)] border border-[var(--pg-border)] animate-pulse"
            />
          ))}
        </div>
        <div className="h-72 rounded-xl bg-[var(--pg-surface)] border border-[var(--pg-border)] animate-pulse" />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="p-8 rounded-xl bg-[var(--pg-surface)] border border-[var(--pg-border)] text-center">
        <p className="text-sm text-[var(--pg-muted)]">Dashboard data could not be loaded.</p>
      </div>
    );
  }

  const {
    kpis,
    chartSeries,
    monthlySeries = [],
    topSellingProducts = [],
    categoryBreakdown,
    recentTransactions,
    lowStockProducts,
    expiryAlertProducts,
  } = data;

  // 14-day chart geometry
  const seriesValues = chartSeries.map((pt) => pt[chartMetric]);
  const maxVal = Math.max(1000, ...seriesValues);
  const chartW = 720;
  const chartH = 220;
  const padX = 20;
  const padY = 20;
  const innerW = chartW - padX * 2;
  const innerH = chartH - padY * 2;

  const coords = chartSeries.map((pt, idx) => {
    const x =
      chartSeries.length > 1
        ? padX + (idx / (chartSeries.length - 1)) * innerW
        : padX + innerW / 2;
    const val = Math.max(0, pt[chartMetric]);
    const y = padY + innerH - (val / maxVal) * innerH;
    return { x, y, pt };
  });

  const linePath = coords
    .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ');
  const areaPath =
    coords.length > 0
      ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(padY + innerH).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(padY + innerH).toFixed(1)} Z`
      : '';

  // Monthly comparison bar geometry
  const maxMonthlyVal = Math.max(
    1000,
    ...monthlySeries.flatMap((m) => [m.sales, m.expenses, Math.max(0, m.profit)])
  );

  const maxCatValue = Math.max(1, ...categoryBreakdown.map((c) => c.stockValue));
  const hoveredPoint = hoveredIdx !== null ? coords[hoveredIdx] : null;
  const hoveredMonth = hoveredMonthIdx !== null ? monthlySeries[hoveredMonthIdx] : null;
  const strokeColor = chartMetric === 'expenses' ? 'var(--pg-danger)' : 'var(--pg-chart)';

  return (
    <div className="space-y-6">
      {/* Top Action Strip */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[var(--pg-text)] tracking-tight">
            Store Overview
          </h1>
          <p className="text-xs text-[var(--pg-muted)] mt-0.5">
            Real-time sales, product profit, stock value, udhaar &amp; 4-partner capital · Narangi, Guwahati
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('partners')}
            className="px-3.5 py-2.5 rounded-lg bg-[var(--pg-surface)] hover:bg-[var(--pg-hover)] border border-[var(--pg-border-strong)] text-[var(--pg-text)] font-medium text-xs sm:text-sm transition-colors flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            <Handshake className="w-4 h-4 text-[var(--pg-accent-text)]" />
            Partners &amp; Setup
          </button>
          <button
            type="button"
            onClick={() => onNavigate('pos')}
            className="px-4 py-2.5 rounded-lg bg-[var(--pg-accent)] hover:bg-[var(--pg-accent-hover)] text-[var(--pg-accent-fg)] font-semibold text-xs sm:text-sm transition-colors flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            Open Smart POS Billing
            <ArrowUpRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Primary 9-Card KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <div className="p-4 rounded-xl bg-[var(--pg-surface)] border border-[var(--pg-border)]">
          <div className="text-xs text-[var(--pg-muted)]">Today&apos;s Sales</div>
          <div className="mt-2 font-mono text-xl font-semibold text-[var(--pg-text)] tabular-nums">
            {formatINR(kpis.todaySales)}
          </div>
          <div className="mt-1.5 text-[11px] text-[var(--pg-accent-text)] font-medium">
            {kpis.totalInvoices} total bills recorded
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[var(--pg-surface)] border border-[var(--pg-border)]">
          <div className="text-xs text-[var(--pg-muted)]">Total Store Sales</div>
          <div className="mt-2 font-mono text-xl font-semibold text-[var(--pg-text)] tabular-nums">
            {formatINR(kpis.totalSales)}
          </div>
          <div className="mt-1.5 text-[11px] text-[var(--pg-muted)]">
            Collected {formatINR(kpis.collectedSales)} · Udhaar {formatINR(kpis.totalCustomerCredit)}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[var(--pg-surface)] border border-[var(--pg-border)]">
          <div className="text-xs text-[var(--pg-muted)]">Gross Product Profit</div>
          <div
            className={`mt-2 font-mono text-xl font-semibold tabular-nums ${
              kpis.grossProfit >= 0 ? 'text-[var(--pg-positive)]' : 'text-[var(--pg-danger)]'
            }`}
          >
            {formatINR(kpis.grossProfit)}
          </div>
          <div className="mt-1.5 text-[11px] text-[var(--pg-muted)]">
            Net revenue (excl. GST) − purchase cost (COGS)
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[var(--pg-surface)] border border-[var(--pg-border)]">
          <div className="text-xs text-[var(--pg-muted)]">Total Daily Expenses</div>
          <div className="mt-2 font-mono text-xl font-semibold text-[var(--pg-warn)] tabular-nums">
            {formatINR(kpis.totalExpenses)}
          </div>
          <div className="mt-1.5 text-[11px] text-[var(--pg-muted)]">
            Cash exp {formatINR(kpis.totalCashExpenses)} · Setup {formatINR(kpis.setupInvestmentTotal)}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[var(--pg-surface)] border border-[var(--pg-border)]">
          <div className="text-xs text-[var(--pg-muted)]">Net Store Profit</div>
          <div
            className={`mt-2 font-mono text-xl font-semibold tabular-nums ${
              kpis.totalProfit >= 0 ? 'text-[var(--pg-positive)]' : 'text-[var(--pg-danger)]'
            }`}
          >
            {formatINR(kpis.totalProfit)}
          </div>
          <div className="mt-1.5 text-[11px] text-[var(--pg-muted)]">
            Gross Profit − Daily Operating Expenses
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[var(--pg-surface)] border border-[var(--pg-border)]">
          <div className="flex items-center justify-between text-xs text-[var(--pg-muted)]">
            <span>Closing Stock Value (at Cost)</span>
            <Package className="w-3.5 h-3.5 text-[var(--pg-muted)]" />
          </div>
          <div className="mt-2 font-mono text-xl font-semibold text-[var(--pg-text)] tabular-nums">
            {formatINR(kpis.closingStockValue)}
          </div>
          <div className="mt-1.5 text-[11px] text-[var(--pg-muted)]">
            {kpis.closingStockUnits}u across {kpis.totalProducts} SKUs · +{kpis.totalPurchasedQty} / −{kpis.totalSoldQty}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[var(--pg-surface)] border border-[var(--pg-border)]">
          <div className="text-xs text-[var(--pg-muted)]">Customer Credit (Udhaar)</div>
          <div
            className={`mt-2 font-mono text-xl font-semibold tabular-nums ${
              kpis.totalCustomerCredit > 0 ? 'text-[var(--pg-warn)]' : 'text-[var(--pg-positive)]'
            }`}
          >
            {formatINR(kpis.totalCustomerCredit)}
          </div>
          <div className="mt-1.5 text-[11px] text-[var(--pg-muted)]">
            {kpis.udhaarCustomersCount} pending account(s) of {kpis.totalCustomers} customers
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[var(--pg-surface)] border border-[var(--pg-border)]">
          <div className="text-xs text-[var(--pg-muted)]">Total Purchase Amount</div>
          <div className="mt-2 font-mono text-xl font-semibold text-[var(--pg-text)] tabular-nums">
            {formatINR(kpis.totalPurchases)}
          </div>
          <div className="mt-1.5 text-[11px] text-[var(--pg-muted)]">
            Paid {formatINR(kpis.totalPurchasesPaid)} · Supplier due {formatINR(kpis.totalSupplierPayable)} · {kpis.totalPurchasedQty}u
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[var(--pg-surface)] border border-[var(--pg-border)]">
          <div className="text-xs text-[var(--pg-muted)]">Available Cash / Bank Balance</div>
          <div
            className={`mt-2 font-mono text-xl font-semibold tabular-nums ${
              kpis.availableBalance >= 0 ? 'text-[var(--pg-positive)]' : 'text-[var(--pg-danger)]'
            }`}
          >
            {formatINR(kpis.availableBalance)}
          </div>
          <div className="mt-1.5 text-[11px] text-[var(--pg-muted)]">
            Collected + Capital ({formatINR(kpis.netCapitalCashIn)}) − Paid ({formatINR(kpis.totalPurchasesPaid)}) − Cash Exp
          </div>
        </div>
      </div>

      {/* Analytics Chart + Category Inventory Distribution */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 p-5 rounded-xl bg-[var(--pg-surface)] border border-[var(--pg-border)]">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-[var(--pg-accent-text)]" />
              <h2 className="font-display text-base font-semibold text-[var(--pg-text)]">
                {chartView === 'monthly'
                  ? 'Monthly Sales vs. Expenses'
                  : '14-Day Store Performance'}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 p-1 bg-[var(--pg-surface-alt)] rounded-lg border border-[var(--pg-border)]">
                <button
                  type="button"
                  onClick={() => setChartView('monthly')}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    chartView === 'monthly'
                      ? 'bg-[var(--pg-accent)] text-[var(--pg-accent-fg)] font-semibold'
                      : 'text-[var(--pg-muted)] hover:text-[var(--pg-text)]'
                  }`}
                >
                  Monthly
                </button>
                <button
                  type="button"
                  onClick={() => setChartView('daily')}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    chartView === 'daily'
                      ? 'bg-[var(--pg-accent)] text-[var(--pg-accent-fg)] font-semibold'
                      : 'text-[var(--pg-muted)] hover:text-[var(--pg-text)]'
                  }`}
                >
                  14-Day
                </button>
              </div>

              {chartView === 'daily' && (
                <div className="flex items-center gap-1 p-1 bg-[var(--pg-surface-alt)] rounded-lg border border-[var(--pg-border)]">
                  {(
                    [
                      { key: 'sales', label: 'Sales' },
                      { key: 'profit', label: 'Profit' },
                      { key: 'expenses', label: 'Expenses' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setChartMetric(opt.key)}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                        chartMetric === opt.key
                          ? 'bg-[var(--pg-accent)] text-[var(--pg-accent-fg)] font-semibold'
                          : 'text-[var(--pg-muted)] hover:text-[var(--pg-text)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {chartView === 'monthly' ? (
            monthlySeries.length === 0 ? (
              <div className="h-56 flex items-center justify-center text-xs text-[var(--pg-muted)]">
                No monthly transaction data available yet.
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-4 text-[11px] text-[var(--pg-muted)]">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-[var(--pg-accent)] inline-block" />
                    Sales
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-[var(--pg-positive)] inline-block" />
                    Gross Profit
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-[var(--pg-danger)] inline-block" />
                    Expenses
                  </span>
                  {hoveredMonth && (
                    <span className="ml-auto font-mono text-[var(--pg-text)]">
                      {hoveredMonth.label}: Sales {formatINR(hoveredMonth.sales)} · Exp{' '}
                      {formatINR(hoveredMonth.expenses)}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3 pt-2">
                  {monthlySeries.map((m, idx) => {
                    const salesH = Math.max(4, Math.round((m.sales / maxMonthlyVal) * 140));
                    const profitH = Math.max(
                      4,
                      Math.round((Math.max(0, m.profit) / maxMonthlyVal) * 140)
                    );
                    const expH = Math.max(4, Math.round((m.expenses / maxMonthlyVal) * 140));
                    return (
                      <div
                        key={m.month}
                        onMouseEnter={() => setHoveredMonthIdx(idx)}
                        onMouseLeave={() => setHoveredMonthIdx(null)}
                        className="p-2.5 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] flex flex-col justify-end"
                      >
                        <div className="h-36 flex items-end justify-center gap-2 pb-2 border-b border-[var(--pg-border)]">
                          <div
                            title={`Sales: ${formatINR(m.sales)}`}
                            className="w-3.5 rounded-t-xs bg-[var(--pg-accent)] transition-all"
                            style={{ height: `${salesH}px` }}
                          />
                          <div
                            title={`Gross Profit: ${formatINR(m.profit)}`}
                            className="w-3.5 rounded-t-xs bg-[var(--pg-positive)] transition-all"
                            style={{ height: `${profitH}px` }}
                          />
                          <div
                            title={`Expenses: ${formatINR(m.expenses)}`}
                            className="w-3.5 rounded-t-xs bg-[var(--pg-danger)] transition-all"
                            style={{ height: `${expH}px` }}
                          />
                        </div>
                        <div className="mt-2 text-center">
                          <div className="text-[11px] font-semibold text-[var(--pg-text)]">
                            {m.label}
                          </div>
                          <div className="text-[10px] font-mono text-[var(--pg-muted)] tabular-nums">
                            {formatINR(m.sales)}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )
          ) : (
            <div className="relative w-full">
              <svg
                viewBox={`0 0 ${chartW} ${chartH}`}
                className="w-full h-56 overflow-visible"
                role="img"
                aria-label="14-day sales and profit trend chart"
              >
                <defs>
                  <linearGradient id="pgAreaGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={strokeColor} stopOpacity="0.25" />
                    <stop offset="100%" stopColor={strokeColor} stopOpacity="0" />
                  </linearGradient>
                </defs>

                {[0.25, 0.5, 0.75, 1].map((frac) => {
                  const gy = padY + innerH * (1 - frac);
                  return (
                    <line
                      key={frac}
                      x1={padX}
                      x2={chartW - padX}
                      y1={gy}
                      y2={gy}
                      stroke="var(--pg-grid)"
                      strokeDasharray="3 3"
                    />
                  );
                })}

                {areaPath && <path d={areaPath} fill="url(#pgAreaGrad)" />}
                {linePath && (
                  <path
                    d={linePath}
                    fill="none"
                    stroke={strokeColor}
                    strokeWidth="2.5"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                )}

                {coords.map((c, idx) => (
                  <g key={c.pt.date}>
                    <circle
                      cx={c.x}
                      cy={c.y}
                      r={hoveredIdx === idx ? 5 : 3}
                      fill={strokeColor}
                      stroke="var(--pg-surface)"
                      strokeWidth="1.5"
                    />
                    <rect
                      x={c.x - innerW / (coords.length * 2)}
                      y={0}
                      width={innerW / Math.max(1, coords.length)}
                      height={chartH}
                      fill="transparent"
                      className="cursor-pointer"
                      onMouseEnter={() => setHoveredIdx(idx)}
                      onMouseLeave={() => setHoveredIdx(null)}
                    />
                  </g>
                ))}
              </svg>

              <div className="flex items-center justify-between text-[11px] font-mono text-[var(--pg-muted)] px-2 mt-1">
                <span>{chartSeries[0]?.date.slice(5)}</span>
                {hoveredPoint ? (
                  <span className="text-[var(--pg-accent-text)] font-medium">
                    {hoveredPoint.pt.date}: {formatINR(hoveredPoint.pt[chartMetric])}
                  </span>
                ) : (
                  <span>Hover points for daily figure</span>
                )}
                <span>{chartSeries[chartSeries.length - 1]?.date.slice(5)}</span>
              </div>
            </div>
          )}
        </div>

        {/* Inventory Valuation by Category */}
        <div className="lg:col-span-4 p-5 rounded-xl bg-[var(--pg-surface)] border border-[var(--pg-border)] flex flex-col justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-[var(--pg-text)] mb-4">
              Stock Value by Category
            </h2>
            {categoryBreakdown.length === 0 ? (
              <div className="py-10 text-center text-xs text-[var(--pg-muted)] leading-relaxed">
                No products added yet. Add supplements manually or import from Excel.
              </div>
            ) : (
              <div className="space-y-3">
                {categoryBreakdown.slice(0, 6).map((cat) => {
                  const pct = Math.max(6, Math.round((cat.stockValue / maxCatValue) * 100));
                  return (
                    <div key={cat.category} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-[var(--pg-text-2)] truncate">{cat.category}</span>
                        <span className="font-mono text-[var(--pg-text)] tabular-nums shrink-0 ml-2">
                          {formatINR(cat.stockValue)} · {cat.units}u
                        </span>
                      </div>
                      <div className="h-1.5 rounded-xs bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] overflow-hidden">
                        <div
                          className="h-full bg-[var(--pg-accent)] rounded-xs"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => onNavigate('products')}
            className="mt-5 w-full py-2 px-3 rounded-lg bg-[var(--pg-surface-alt)] hover:bg-[var(--pg-hover)] border border-[var(--pg-border)] text-xs font-medium text-[var(--pg-text)] transition-colors"
          >
            Manage Full Inventory
          </button>
        </div>
      </div>

      {/* Recent Transactions, Top-Selling Supplements & Stock/Expiry Alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Recent Invoices */}
        <div className="lg:col-span-7 p-5 rounded-xl bg-[var(--pg-surface)] border border-[var(--pg-border)]">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Receipt className="w-4 h-4 text-[var(--pg-accent-text)]" />
              <h2 className="font-display text-base font-semibold text-[var(--pg-text)]">
                Recent Transactions
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="text-xs text-[var(--pg-accent-text)] font-medium hover:underline whitespace-nowrap"
            >
              View Sales Reports
            </button>
          </div>

          {recentTransactions.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--pg-muted)]">
              No sales recorded yet. Create your first invoice in Smart POS.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[var(--pg-border)] text-[var(--pg-muted)]">
                    <th className="py-2 pr-3 font-medium">Invoice</th>
                    <th className="py-2 px-3 font-medium">Customer</th>
                    <th className="py-2 px-3 font-medium">Mode</th>
                    <th className="py-2 px-3 font-medium text-right">Amount</th>
                    <th className="py-2 pl-2 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--pg-border)]">
                  {recentTransactions.map((inv: Invoice) => (
                    <tr
                      key={inv.id}
                      className="hover:bg-[var(--pg-hover)] transition-colors"
                    >
                      <td className="py-2.5 pr-3 font-mono text-[var(--pg-accent-text)]">
                        <button
                          type="button"
                          onClick={() => onInspectInvoice(inv.id)}
                          className="hover:underline text-left font-semibold"
                        >
                          {inv.invoiceNumber}
                        </button>
                      </td>
                      <td className="py-2.5 px-3 text-[var(--pg-text)]">{inv.customerName}</td>
                      <td className="py-2.5 px-3 text-[var(--pg-muted)]">{inv.paymentMethod}</td>
                      <td className="py-2.5 px-3 text-right font-mono font-semibold text-[var(--pg-text)] tabular-nums">
                        {formatINR(inv.totalAmount)}
                      </td>
                      <td className="py-2.5 pl-2 text-right whitespace-nowrap">
                        {confirmDeleteId === inv.id ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={deletingInvoiceId === inv.id}
                              onClick={() => handleDeleteInvoice(inv.id)}
                              className="px-2 py-1 rounded bg-red-600 hover:bg-red-500 text-white text-[11px] font-semibold"
                            >
                              {deletingInvoiceId === inv.id ? '...' : 'Confirm'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-1.5 py-1 rounded bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[11px] text-[var(--pg-muted)]"
                            >
                              No
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            {onEditInvoice && (
                              <button
                                type="button"
                                onClick={() => onEditInvoice(inv.id)}
                                aria-label={`Edit invoice ${inv.invoiceNumber}`}
                                className="p-1.5 rounded-md bg-[var(--pg-surface-alt)] hover:bg-[var(--pg-hover)] border border-[var(--pg-border)] text-[var(--pg-text-2)] hover:text-[var(--pg-text)]"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(inv.id)}
                              aria-label={`Delete invoice ${inv.invoiceNumber}`}
                              className="p-1.5 rounded-md bg-[var(--pg-surface-alt)] hover:bg-[var(--pg-alert-bg)] border border-[var(--pg-border)] text-[var(--pg-muted)] hover:text-[var(--pg-danger)]"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Low Stock & Expiry Alerts */}
        <div className="lg:col-span-5 p-5 rounded-xl bg-[var(--pg-surface)] border border-[var(--pg-border)]">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-[var(--pg-warn)]" />
              <h2 className="font-display text-base font-semibold text-[var(--pg-text)]">
                Stock Alerts ({kpis.lowStockCount} low · {kpis.expiryAlertCount} exp)
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('purchases')}
              className="text-xs text-[var(--pg-accent-text)] font-medium hover:underline whitespace-nowrap"
            >
              Restock via Purchase
            </button>
          </div>

          <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
            {lowStockProducts.length === 0 && expiryAlertProducts.length === 0 ? (
              <div className="py-8 text-center text-xs text-[var(--pg-muted)]">
                No low-stock or expiry alerts at this time.
              </div>
            ) : (
              <>
                {lowStockProducts.map((p) => (
                  <div
                    key={`low-${p.id}`}
                    className="p-3 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[var(--pg-text)] truncate">
                        {p.name}
                      </div>
                      <div className="text-[11px] text-[var(--pg-muted)] mt-0.5">
                        {p.brand ? `${p.brand} · ` : ''}MRP {formatINR(p.mrp)}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div
                        className={`text-xs font-mono font-semibold ${
                          p.quantity === 0 ? 'text-[var(--pg-danger)]' : 'text-[var(--pg-warn)]'
                        }`}
                      >
                        {p.quantity === 0 ? 'Out of Stock' : `${p.quantity} left`}
                      </div>
                      <div className="text-[11px] text-[var(--pg-muted)]">
                        Min {p.lowStockThreshold}
                      </div>
                    </div>
                  </div>
                ))}

                {expiryAlertProducts.map((p) => (
                  <div
                    key={`exp-${p.id}`}
                    className="p-3 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[var(--pg-text)] truncate">
                        {p.name}
                      </div>
                      <div className="text-[11px] text-[var(--pg-muted)] mt-0.5">
                        Exp {p.expiryDate} · Batch {p.batchNumber}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div
                        className={`text-xs font-medium ${
                          p.alerts.isExpired ? 'text-[var(--pg-danger)]' : 'text-[var(--pg-warn)]'
                        }`}
                      >
                        {p.alerts.isExpired ? 'Expired' : `${p.alerts.daysToExpiry}d left`}
                      </div>
                    </div>
                  </div>
                ))}
              </>
            )}
          </div>
        </div>
      </div>

      {/* Top-Selling Supplements */}
      {topSellingProducts.length > 0 && (
        <div className="p-5 rounded-xl bg-[var(--pg-surface)] border border-[var(--pg-border)]">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Award className="w-4 h-4 text-[var(--pg-accent-text)]" />
              <h2 className="font-display text-base font-semibold text-[var(--pg-text)]">
                Top-Selling Supplements
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('products')}
              className="text-xs text-[var(--pg-accent-text)] font-medium hover:underline whitespace-nowrap"
            >
              View Inventory Catalog
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {topSellingProducts.slice(0, 5).map((item, idx) => (
              <div
                key={item.productName}
                className="p-3.5 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] space-y-1.5"
              >
                <div className="flex items-center justify-between text-[11px] text-[var(--pg-muted)]">
                  <span>#{idx + 1} Seller</span>
                  <span className="font-mono font-semibold text-[var(--pg-text)]">
                    {item.unitsSold} sold
                  </span>
                </div>
                <div className="text-xs font-semibold text-[var(--pg-text)] truncate" title={item.productName}>
                  {item.productName}
                </div>
                <div className="flex items-center justify-between text-[11px] font-mono tabular-nums pt-1 border-t border-[var(--pg-border)]">
                  <span className="text-[var(--pg-text-2)]">{formatINR(item.revenue)}</span>
                  <span
                    className={
                      item.profit >= 0 ? 'text-[var(--pg-positive)]' : 'text-[var(--pg-danger)]'
                    }
                  >
                    +{formatINR(item.profit)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
