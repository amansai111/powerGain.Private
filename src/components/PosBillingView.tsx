import { useMemo, useState, type FormEvent } from 'react';
import {
  Edit3,
  Minus,
  Plus,
  Receipt,
  Search,
  ShoppingCart,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  Customer,
  CustomerType,
  Invoice,
  ItemTag,
  Product,
  UserRole,
} from '../types/store';
import { apiFetch } from '../utils/api';
import {
  calculateCartTotals,
  formatINR,
  PAYMENT_METHODS,
  PRODUCT_CATEGORIES,
  type CartLineInput,
  type GstType,
} from '../utils/billingMath';

interface PosBillingViewProps {
  products: Product[];
  customers: Customer[];
  invoices?: Invoice[];
  userRole?: UserRole;
  onInvoiceCreated: (invoice: Invoice) => void;
  onCustomerCreated: (customer: Customer) => void;
  onInspectInvoice?: (invoiceId: number) => void;
  onEditInvoice?: (invoiceId: number) => void;
  onRefresh?: () => void;
}

const ITEM_TAGS: Array<{ key: ItemTag; label: string }> = [
  { key: 'normal', label: 'Normal Sale' },
  { key: 'foc', label: 'FOC (₹0)' },
  { key: 'return', label: 'Customer Return' },
  { key: 'damage', label: 'Damage / Write-off' },
];

export function PosBillingView({
  products,
  customers,
  invoices = [],
  userRole: _userRole,
  onInvoiceCreated,
  onCustomerCreated,
  onInspectInvoice,
  onEditInvoice,
  onRefresh,
}: PosBillingViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [cart, setCart] = useState<CartLineInput[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('walkin');
  const [walkinName, setWalkinName] = useState('Walk-in Customer');
  const [walkinMobile, setWalkinMobile] = useState('');
  const [customerType, setCustomerType] = useState<CustomerType>('Retail');
  const [sendToAddress, setSendToAddress] = useState(false);
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [recentSearch, setRecentSearch] = useState('');
  const [gstType, setGstType] = useState<GstType>('CGST_SGST');
  const [nonGstBill, setNonGstBill] = useState(false);
  const [applyRoundOff, setApplyRoundOff] = useState(true);
  const [discountMode, setDiscountMode] = useState<'percent' | 'flat'>('percent');
  const [discountInput, setDiscountInput] = useState<string>('0');
  const [paymentMethod, setPaymentMethod] = useState<string>('UPI');
  const [customPaid, setCustomPaid] = useState<string>('');
  const [splitCash, setSplitCash] = useState<string>('');
  const [splitUpi, setSplitUpi] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [priceInputs, setPriceInputs] = useState<Record<number, string>>({});
  const [invoiceDate, setInvoiceDate] = useState<string>(() =>
    new Date().toLocaleDateString('en-CA')
  );

  // Quick Add Customer Modal
  const [showNewCustomer, setShowNewCustomer] = useState(false);
  const [newCustName, setNewCustName] = useState('');
  const [newCustMobile, setNewCustMobile] = useState('');
  const [newCustAddress, setNewCustAddress] = useState('');
  const [newCustType, setNewCustType] = useState<CustomerType>('Retail');
  const [savingCustomer, setSavingCustomer] = useState(false);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      if (selectedCategory !== 'All' && p.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.brand.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q)
      );
    });
  }, [products, searchQuery, selectedCategory]);

  const productStockMap = useMemo(() => {
    const map = new Map<number, number>();
    for (const p of products) map.set(p.id, p.quantity);
    return map;
  }, [products]);

  const effectiveCart = useMemo(() => {
    if (!nonGstBill) return cart;
    return cart.map((item) => ({ ...item, gstRate: 0 }));
  }, [cart, nonGstBill]);

  const totals = useMemo(() => {
    const discVal = parseFloat(discountInput) || 0;
    return calculateCartTotals(
      effectiveCart,
      discVal,
      discountMode,
      gstType,
      applyRoundOff
    );
  }, [effectiveCart, discountInput, discountMode, gstType, applyRoundOff]);

  const filteredRecentInvoices = useMemo(() => {
    const q = recentSearch.trim().toLowerCase();
    if (!q) return invoices.slice(0, 20);
    return invoices
      .filter(
        (inv) =>
          inv.invoiceNumber.toLowerCase().includes(q) ||
          inv.customerName.toLowerCase().includes(q) ||
          inv.customerMobile.toLowerCase().includes(q) ||
          (inv.customerAddress || '').toLowerCase().includes(q)
      )
      .slice(0, 25);
  }, [invoices, recentSearch]);

  function addToCart(product: Product, tag: ItemTag = 'normal') {
    setError(null);
    if (tag !== 'return' && product.quantity <= 0) {
      setError(`"${product.name}" is out of stock.`);
      return;
    }
    setCart((prev) => {
      const existing = prev.find((c) => c.productId === product.id);
      if (existing) {
        if (existing.itemTag !== 'return' && existing.quantity >= product.quantity) {
          setError(`Only ${product.quantity} unit(s) available for "${product.name}".`);
          return prev;
        }
        return prev.map((c) =>
          c.productId === product.id ? { ...c, quantity: c.quantity + 1 } : c
        );
      }
      const initialPrice =
        tag === 'foc' || tag === 'damage'
          ? 0
          : parseFloat(product.sellingPrice) || 0;
      setPriceInputs((p) => ({
        ...p,
        [product.id]: initialPrice > 0 ? String(initialPrice) : '',
      }));
      return [
        ...prev,
        {
          productId: product.id,
          productName: product.name,
          barcode: product.barcode,
          quantity: 1,
          unitPrice: initialPrice,
          purchasePrice: parseFloat(product.purchasePrice) || 0,
          gstRate: parseFloat(product.gstRate) || 0,
          itemTag: tag,
        },
      ];
    });
  }

  function handleBarcodeEnter(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const q = searchQuery.trim().toLowerCase();
    if (!q) return;
    const exact = products.find((p) => p.barcode && p.barcode.toLowerCase() === q);
    if (exact) {
      addToCart(exact);
      setSearchQuery('');
    } else if (filteredProducts.length === 1) {
      addToCart(filteredProducts[0]);
      setSearchQuery('');
    }
  }

  function updateQty(productId: number, delta: number) {
    setError(null);
    const maxAvail = productStockMap.get(productId) ?? 0;
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.productId !== productId) return item;
          const nextQty = item.quantity + delta;
          if ((item.itemTag || 'normal') !== 'return' && nextQty > maxAvail) {
            setError(`Maximum available stock is ${maxAvail} unit(s).`);
            return item;
          }
          return { ...item, quantity: nextQty };
        })
        .filter((item) => item.quantity > 0)
    );
  }

  function updateUnitPrice(productId: number, rawValue: string) {
    setPriceInputs((prev) => ({ ...prev, [productId]: rawValue }));
    const parsed = rawValue.trim() === '' ? 0 : parseFloat(rawValue);
    const safePrice = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
    setCart((prev) =>
      prev.map((item) =>
        item.productId === productId ? { ...item, unitPrice: safePrice } : item
      )
    );
  }

  function updateItemTag(productId: number, nextTag: ItemTag) {
    setError(null);
    const maxAvail = productStockMap.get(productId) ?? 0;
    const prod = products.find((p) => p.id === productId);
    setCart((prev) =>
      prev.map((item) => {
        if (item.productId !== productId) return item;
        if (nextTag !== 'return' && item.quantity > maxAvail) {
          setError(`Stock limit is ${maxAvail} unit(s) for non-return items.`);
          return item;
        }
        const defaultSell = prod ? parseFloat(prod.sellingPrice) || 0 : item.unitPrice;
        const nextPrice =
          nextTag === 'foc' || nextTag === 'damage'
            ? 0
            : item.unitPrice > 0
              ? item.unitPrice
              : defaultSell;
        setPriceInputs((p) => ({
          ...p,
          [productId]: nextPrice > 0 ? String(nextPrice) : '',
        }));
        return { ...item, itemTag: nextTag, unitPrice: nextPrice };
      })
    );
  }

  async function handleDeleteRecentInvoice(invId: number) {
    setDeletingId(invId);
    setError(null);
    try {
      await apiFetch(`/api/invoices/${invId}`, { method: 'DELETE' });
      setConfirmDeleteId(null);
      onRefresh?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete invoice.');
      setConfirmDeleteId(null);
    } finally {
      setDeletingId(null);
    }
  }

  async function handleCheckout() {
    if (cart.length === 0) {
      setError('Add at least one product to generate a bill.');
      return;
    }
    if (sendToAddress && !deliveryAddress.trim()) {
      setError('Enter the customer delivery address or uncheck "Send to Customer Address".');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const selectedCust =
        selectedCustomerId !== 'walkin'
          ? customers.find((c) => String(c.id) === selectedCustomerId)
          : null;

      const splitCashNum = Math.max(0, parseFloat(splitCash) || 0);
      const splitUpiNum = Math.max(0, parseFloat(splitUpi) || 0);

      const paidVal =
        paymentMethod === 'Split'
          ? splitCashNum + splitUpiNum
          : customPaid.trim() !== ''
            ? parseFloat(customPaid)
            : paymentMethod === 'Credit'
              ? 0
              : totals.totalAmount;

      const created = await apiFetch<Invoice>('/api/invoices', {
        method: 'POST',
        body: JSON.stringify({
          customerId: selectedCust ? selectedCust.id : null,
          customerName: selectedCust ? selectedCust.name : walkinName || 'Walk-in Customer',
          customerMobile: selectedCust ? selectedCust.mobile : walkinMobile,
          customerAddress: sendToAddress ? deliveryAddress.trim() : '',
          customerType,
          gstType,
          nonGst: nonGstBill,
          applyRoundOff,
          discountInput: parseFloat(discountInput) || 0,
          discountMode,
          paymentMethod,
          paidAmount: Number.isFinite(paidVal) ? paidVal : totals.totalAmount,
          splitCashAmount: paymentMethod === 'Split' ? splitCashNum : undefined,
          splitUpiAmount: paymentMethod === 'Split' ? splitUpiNum : undefined,
          invoiceDate: invoiceDate || undefined,
          items: cart.map((c) => ({
            productId: c.productId,
            quantity: c.quantity,
            unitPrice: c.unitPrice,
            itemTag: c.itemTag || 'normal',
          })),
        }),
      });

      setCart([]);
      setPriceInputs({});
      setDiscountInput('0');
      setCustomPaid('');
      setSplitCash('');
      setSplitUpi('');
      setSendToAddress(false);
      setDeliveryAddress('');
      setInvoiceDate(new Date().toLocaleDateString('en-CA'));
      onInvoiceCreated(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate invoice.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleQuickCreateCustomer(e: FormEvent) {
    e.preventDefault();
    setSavingCustomer(true);
    try {
      const created = await apiFetch<Customer>('/api/customers', {
        method: 'POST',
        body: JSON.stringify({
          name: newCustName,
          mobile: newCustMobile,
          address: newCustAddress,
          customerType: newCustType,
        }),
      });
      onCustomerCreated(created);
      setSelectedCustomerId(String(created.id));
      setCustomerType((created.customerType as CustomerType) || 'Retail');
      if (created.address) {
        setDeliveryAddress(created.address);
      }
      setShowNewCustomer(false);
      setNewCustName('');
      setNewCustMobile('');
      setNewCustAddress('');
      setNewCustType('Retail');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add customer.');
    } finally {
      setSavingCustomer(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-[var(--pg-text)] tracking-tight">
            Smart POS Billing
          </h1>
          <p className="text-xs text-[var(--pg-muted)] mt-0.5">
            Fast product search · GST / Non-GST · FOC, Return &amp; Damage tags · Split payment
          </p>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="px-4 py-2.5 rounded-lg bg-[var(--pg-alert-bg)] border border-[var(--pg-alert-border)] text-[var(--pg-alert-text)] text-xs flex items-center justify-between"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Dismiss billing alert"
            className="hover:opacity-75 ml-3"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Product Catalog & Barcode Scanner */}
        <div className="lg:col-span-7 space-y-4">
          <div className="p-4 rounded-xl bg-[var(--pg-surface)] border border-[var(--pg-border)] space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 text-[var(--pg-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <label htmlFor="pos-search" className="sr-only">
                Search product by name, brand, or scan barcode
              </label>
              <input
                id="pos-search"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={handleBarcodeEnter}
                placeholder="Search by product name, brand, or scan barcode (Press Enter to add)..."
                className="w-full pl-10 pr-4 py-2.5 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-sm text-[var(--pg-text)] placeholder:text-[var(--pg-muted)] focus:outline-none focus:border-[var(--pg-accent)]"
              />
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {['All', ...PRODUCT_CATEGORIES].map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    selectedCategory === cat
                      ? 'bg-[var(--pg-accent)] text-[var(--pg-accent-fg)] font-semibold'
                      : 'bg-[var(--pg-surface-alt)] text-[var(--pg-text-2)] hover:text-[var(--pg-text)] border border-[var(--pg-border)]'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[640px] overflow-y-auto pr-1">
            {filteredProducts.length === 0 ? (
              <div className="col-span-full p-10 rounded-xl bg-[var(--pg-surface)] border border-[var(--pg-border)] text-center text-xs text-[var(--pg-muted)]">
                No matching products found. Add products in Inventory first.
              </div>
            ) : (
              filteredProducts.map((p) => {
                const disabled = p.quantity <= 0;
                const isLow = p.quantity > 0 && (p.quantity <= 2 || p.alerts.isLowStock);
                return (
                  <div
                    key={p.id}
                    className={`p-3.5 rounded-xl border transition-colors ${
                      disabled
                        ? 'bg-[var(--pg-surface)]/70 border-[var(--pg-border)]'
                        : 'bg-[var(--pg-surface)] border-[var(--pg-border)] hover:border-[var(--pg-accent)] hover:bg-[var(--pg-hover)]'
                    }`}
                  >
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => addToCart(p, 'normal')}
                      aria-label={`Add ${p.name} to bill`}
                      className={`w-full text-left ${disabled ? 'opacity-60 cursor-not-allowed' : ''}`}
                    >
                      <div className="text-sm font-semibold text-[var(--pg-text)] truncate">
                        {p.name}
                      </div>
                      <div className="text-[11px] text-[var(--pg-muted)] mt-0.5 truncate">
                        {p.brand ? `${p.brand} · ` : ''}
                        {p.category} · Cost {formatINR(p.purchasePrice)} · MRP {formatINR(p.mrp)}
                      </div>
                      <div className="mt-2 flex items-center justify-between gap-2">
                        <span className="font-mono text-sm font-semibold text-[var(--pg-accent-text)] tabular-nums">
                          {Number(p.sellingPrice) > 0 ? formatINR(p.sellingPrice) : 'Flexible Price'}
                        </span>
                        <span
                          className={`font-mono text-[11px] font-semibold tabular-nums ${
                            p.quantity === 0
                              ? 'text-[var(--pg-danger)]'
                              : isLow
                                ? 'text-[var(--pg-warn)]'
                                : 'text-[var(--pg-positive)]'
                          }`}
                        >
                          {p.quantity === 0 ? 'Out of stock' : `${p.quantity} in stock`}
                        </span>
                      </div>
                    </button>
                    {disabled && (
                      <div className="mt-2 pt-2 border-t border-[var(--pg-border)] flex justify-end">
                        <button
                          type="button"
                          onClick={() => addToCart(p, 'return')}
                          className="text-[11px] font-medium text-[var(--pg-accent-text)] hover:underline"
                        >
                          + Add as Customer Return
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Active Invoice Cart & Payment */}
        <div className="lg:col-span-5 p-5 rounded-xl bg-[var(--pg-surface)] border border-[var(--pg-border)] space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-[var(--pg-border)]">
            <div className="flex items-center gap-2">
              <ShoppingCart className="w-4 h-4 text-[var(--pg-accent-text)]" />
              <h2 className="font-display text-base font-semibold text-[var(--pg-text)]">
                Current Bill ({cart.reduce((s, i) => s + i.quantity, 0)} items)
              </h2>
            </div>
            {cart.length > 0 && (
              <button
                type="button"
                onClick={() => setCart([])}
                className="text-xs text-[var(--pg-muted)] hover:text-[var(--pg-danger)]"
              >
                Clear Cart
              </button>
            )}
          </div>

          <div className="flex items-center justify-between gap-3">
            <label
              htmlFor="pos-bill-date"
              className="text-xs font-medium text-[var(--pg-text-2)] whitespace-nowrap"
            >
              Bill Date (For Previous Entry)
            </label>
            <input
              id="pos-bill-date"
              type="date"
              value={invoiceDate}
              onChange={(e) => setInvoiceDate(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-xs font-mono text-[var(--pg-text)] focus:outline-none focus:border-[var(--pg-accent)]"
            />
          </div>

          {/* Customer Selection & Category */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <label
                htmlFor="pos-customer"
                className="text-xs font-medium text-[var(--pg-text-2)]"
              >
                Customer
              </label>
              <button
                type="button"
                onClick={() => setShowNewCustomer(true)}
                className="text-xs text-[var(--pg-accent-text)] font-medium hover:underline flex items-center gap-1"
              >
                <UserPlus className="w-3.5 h-3.5" />
                New Customer
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <select
                id="pos-customer"
                value={selectedCustomerId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setSelectedCustomerId(nextId);
                  if (nextId === 'walkin') {
                    setDeliveryAddress('');
                    setCustomerType('Retail');
                  } else {
                    const found = customers.find((c) => String(c.id) === nextId);
                    setDeliveryAddress(found?.address?.trim() || '');
                    setCustomerType(
                      found?.customerType === 'Gym Trainer' ? 'Gym Trainer' : 'Retail'
                    );
                  }
                }}
                className="sm:col-span-2 px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-xs sm:text-sm text-[var(--pg-text)] focus:outline-none focus:border-[var(--pg-accent)]"
              >
                <option value="walkin">Walk-in Counter Customer</option>
                {customers.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.name} ({c.mobile})
                  </option>
                ))}
              </select>
              <select
                aria-label="Customer Category"
                value={customerType}
                onChange={(e) => setCustomerType(e.target.value as CustomerType)}
                className="px-2.5 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-xs text-[var(--pg-text)] focus:outline-none focus:border-[var(--pg-accent)]"
              >
                <option value="Retail">Retail Customer</option>
                <option value="Gym Trainer">Gym Trainer</option>
              </select>
            </div>

            {selectedCustomerId === 'walkin' && (
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  aria-label="Walk-in customer name"
                  value={walkinName}
                  onChange={(e) => setWalkinName(e.target.value)}
                  placeholder="Customer name"
                  className="px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-xs text-[var(--pg-text)] placeholder:text-[var(--pg-muted)] focus:outline-none focus:border-[var(--pg-accent)]"
                />
                <input
                  type="text"
                  aria-label="Walk-in customer mobile"
                  value={walkinMobile}
                  onChange={(e) => setWalkinMobile(e.target.value)}
                  placeholder="WhatsApp / Mobile"
                  className="px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-xs text-[var(--pg-text)] placeholder:text-[var(--pg-muted)] focus:outline-none focus:border-[var(--pg-accent)]"
                />
              </div>
            )}

            <label
              htmlFor="pos-send-address"
              className="flex items-center gap-2 pt-0.5 text-xs text-[var(--pg-text-2)] cursor-pointer select-none"
            >
              <input
                id="pos-send-address"
                type="checkbox"
                checked={sendToAddress}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setSendToAddress(checked);
                  if (checked && !deliveryAddress.trim() && selectedCustomerId !== 'walkin') {
                    const found = customers.find((c) => String(c.id) === selectedCustomerId);
                    if (found?.address?.trim()) {
                      setDeliveryAddress(found.address.trim());
                    }
                  }
                }}
                className="rounded border-[var(--pg-border-strong)] accent-[var(--pg-accent)]"
              />
              <span>Send / Deliver to Customer Address (Print on Bill)</span>
            </label>

            {sendToAddress && (
              <div>
                <label htmlFor="pos-delivery-address" className="sr-only">
                  Delivery Address
                </label>
                <textarea
                  id="pos-delivery-address"
                  rows={2}
                  value={deliveryAddress}
                  onChange={(e) => setDeliveryAddress(e.target.value)}
                  placeholder="Enter delivery address (house/street, area, Guwahati PIN)..."
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-xs text-[var(--pg-text)] placeholder:text-[var(--pg-muted)] focus:outline-none focus:border-[var(--pg-accent)] resize-none"
                />
              </div>
            )}
          </div>

          {/* Cart Items */}
          <div className="divide-y divide-[var(--pg-border)] max-h-72 overflow-y-auto border-y border-[var(--pg-border)]">
            {cart.length === 0 ? (
              <div className="py-8 text-center text-xs text-[var(--pg-muted)]">
                Select products on the left or scan a barcode to start billing.
              </div>
            ) : (
              totals.items.map((item) => (
                <div key={item.productId} className="py-2.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium text-[var(--pg-text)] truncate">
                        {item.productName}
                      </div>
                    </div>
                    <div className="w-20 text-right font-mono text-xs font-semibold text-[var(--pg-text)] tabular-nums shrink-0">
                      {formatINR(item.lineTotal)}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setCart((prev) =>
                          prev.filter((c) => c.productId !== item.productId)
                        )
                      }
                      aria-label={`Remove ${item.productName}`}
                      className="p-1 text-[var(--pg-muted)] hover:text-[var(--pg-danger)]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-[11px] text-[var(--pg-muted)]">
                      <span>₹</span>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        disabled={item.itemTag === 'foc' || item.itemTag === 'damage'}
                        aria-label={`Selling price for ${item.productName}`}
                        value={
                          item.itemTag === 'foc' || item.itemTag === 'damage'
                            ? '0'
                            : priceInputs[item.productId] ?? String(item.unitPrice)
                        }
                        placeholder="0"
                        onChange={(e) => updateUnitPrice(item.productId, e.target.value)}
                        className="w-20 px-1.5 py-0.5 rounded bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] font-mono text-xs text-[var(--pg-text)] disabled:opacity-50 focus:outline-none focus:border-[var(--pg-accent)]"
                      />
                      <select
                        aria-label={`Tag for ${item.productName}`}
                        value={item.itemTag}
                        onChange={(e) =>
                          updateItemTag(item.productId, e.target.value as ItemTag)
                        }
                        className="px-1.5 py-0.5 rounded bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[11px] text-[var(--pg-text-2)] focus:outline-none focus:border-[var(--pg-accent)]"
                      >
                        {ITEM_TAGS.map((t) => (
                          <option key={t.key} value={t.key}>
                            {t.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => updateQty(item.productId, -1)}
                        aria-label={`Decrease quantity of ${item.productName}`}
                        className="w-6 h-6 rounded bg-[var(--pg-surface-alt)] hover:bg-[var(--pg-hover)] border border-[var(--pg-border-strong)] flex items-center justify-center text-[var(--pg-text)]"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="w-5 text-center font-mono text-xs font-semibold text-[var(--pg-text)] tabular-nums">
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() => updateQty(item.productId, 1)}
                        aria-label={`Increase quantity of ${item.productName}`}
                        className="w-6 h-6 rounded bg-[var(--pg-surface-alt)] hover:bg-[var(--pg-hover)] border border-[var(--pg-border-strong)] flex items-center justify-center text-[var(--pg-text)]"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* GST Mode, Non-GST Toggle & Discount */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <label className="flex items-center gap-2 text-[var(--pg-text-2)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={nonGstBill}
                  onChange={(e) => setNonGstBill(e.target.checked)}
                  className="rounded border-[var(--pg-border-strong)] accent-[var(--pg-accent)]"
                />
                <span>Non-GST Retail Bill (0% GST)</span>
              </label>

              <label className="flex items-center gap-2 text-[var(--pg-text-2)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={applyRoundOff}
                  onChange={(e) => setApplyRoundOff(e.target.checked)}
                  className="rounded border-[var(--pg-border-strong)] accent-[var(--pg-accent)]"
                />
                <span>Round Off</span>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="pos-gst-type"
                  className="block text-[11px] font-medium text-[var(--pg-muted)] mb-1"
                >
                  GST Type
                </label>
                <select
                  id="pos-gst-type"
                  disabled={nonGstBill}
                  value={gstType}
                  onChange={(e) => setGstType(e.target.value as GstType)}
                  className="w-full px-2.5 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-xs text-[var(--pg-text)] disabled:opacity-50 focus:outline-none focus:border-[var(--pg-accent)]"
                >
                  <option value="CGST_SGST">CGST + SGST (Intra-State)</option>
                  <option value="IGST">IGST (Inter-State)</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="pos-discount"
                  className="block text-[11px] font-medium text-[var(--pg-muted)] mb-1"
                >
                  Discount ({discountMode === 'percent' ? '%' : '₹'})
                </label>
                <div className="flex">
                  <input
                    id="pos-discount"
                    type="number"
                    min={0}
                    step="0.01"
                    value={discountInput}
                    onChange={(e) => setDiscountInput(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-l-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-xs font-mono text-[var(--pg-text)] focus:outline-none focus:border-[var(--pg-accent)]"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setDiscountMode((m) => (m === 'percent' ? 'flat' : 'percent'))
                    }
                    className="px-2.5 py-2 rounded-r-lg bg-[var(--pg-sidebar)] border border-l-0 border-[var(--pg-border)] text-xs font-mono font-semibold text-[var(--pg-accent-text)] hover:bg-[var(--pg-hover)]"
                  >
                    {discountMode === 'percent' ? '%' : '₹'}
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Payment Method & Split / Partial Paid Amount */}
          <div className="space-y-2">
            <div className="text-[11px] font-medium text-[var(--pg-muted)]">
              Payment Method
            </div>
            <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5">
              {PAYMENT_METHODS.map((pm) => (
                <button
                  key={pm}
                  type="button"
                  onClick={() => setPaymentMethod(pm)}
                  className={`py-2 px-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                    paymentMethod === pm
                      ? 'bg-[var(--pg-accent)] text-[var(--pg-accent-fg)] font-semibold'
                      : 'bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-[var(--pg-text-2)] hover:text-[var(--pg-text)]'
                  }`}
                >
                  {pm}
                </button>
              ))}
            </div>

            {paymentMethod === 'Split' && (
              <div className="grid grid-cols-2 gap-2 pt-1">
                <div>
                  <label htmlFor="split-cash" className="block text-[11px] text-[var(--pg-muted)] mb-1">
                    Cash Part (₹)
                  </label>
                  <input
                    id="split-cash"
                    type="number"
                    min={0}
                    step="0.01"
                    value={splitCash}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSplitCash(val);
                      const cashNum = parseFloat(val) || 0;
                      const rem = Math.max(0, totals.totalAmount - cashNum);
                      setSplitUpi(rem > 0 ? String(Math.round(rem * 100) / 100) : '0');
                    }}
                    placeholder="0"
                    className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-xs font-mono text-[var(--pg-text)]"
                  />
                </div>
                <div>
                  <label htmlFor="split-upi" className="block text-[11px] text-[var(--pg-muted)] mb-1">
                    UPI Part (₹)
                  </label>
                  <input
                    id="split-upi"
                    type="number"
                    min={0}
                    step="0.01"
                    value={splitUpi}
                    onChange={(e) => setSplitUpi(e.target.value)}
                    placeholder={String(totals.totalAmount)}
                    className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-xs font-mono text-[var(--pg-text)]"
                  />
                </div>
              </div>
            )}

            {paymentMethod !== 'Split' &&
              paymentMethod !== 'FOC' &&
              paymentMethod !== 'Damage' &&
              (paymentMethod === 'Credit' || selectedCustomerId !== 'walkin') && (
                <div>
                  <label
                    htmlFor="pos-paid-amount"
                    className="block text-[11px] text-[var(--pg-muted)] mb-1"
                  >
                    Paid Now (leave blank for full payment)
                  </label>
                  <input
                    id="pos-paid-amount"
                    type="number"
                    min={0}
                    step="0.01"
                    value={customPaid}
                    onChange={(e) => setCustomPaid(e.target.value)}
                    placeholder={String(totals.totalAmount)}
                    className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-xs font-mono text-[var(--pg-text)] focus:outline-none focus:border-[var(--pg-accent)]"
                  />
                </div>
              )}
          </div>

          {/* Summary Breakdown */}
          <div className="pt-3 border-t border-[var(--pg-border)] space-y-1.5 text-xs font-mono tabular-nums">
            <div className="flex justify-between text-[var(--pg-muted)]">
              <span className="font-sans">Taxable Subtotal</span>
              <span>{formatINR(totals.taxableSubtotal)}</span>
            </div>
            {!nonGstBill && (
              gstType === 'IGST' ? (
                <div className="flex justify-between text-[var(--pg-muted)]">
                  <span className="font-sans">IGST</span>
                  <span>{formatINR(totals.igstAmount)}</span>
                </div>
              ) : (
                <>
                  <div className="flex justify-between text-[var(--pg-muted)]">
                    <span className="font-sans">CGST</span>
                    <span>{formatINR(totals.cgstAmount)}</span>
                  </div>
                  <div className="flex justify-between text-[var(--pg-muted)]">
                    <span className="font-sans">SGST</span>
                    <span>{formatINR(totals.sgstAmount)}</span>
                  </div>
                </>
              )
            )}
            {totals.discountAmount > 0 && (
              <div className="flex justify-between text-[var(--pg-accent-text)]">
                <span className="font-sans">Discount</span>
                <span>-{formatINR(totals.discountAmount)}</span>
              </div>
            )}
            {totals.roundOffAmount !== 0 && (
              <div className="flex justify-between text-[var(--pg-muted)]">
                <span className="font-sans">Round Off</span>
                <span>{formatINR(totals.roundOffAmount)}</span>
              </div>
            )}
            <div className="flex justify-between text-[var(--pg-positive)]">
              <span className="font-sans">Est. Item Profit</span>
              <span
                className={
                  totals.estimatedProfit >= 0
                    ? 'text-[var(--pg-positive)]'
                    : 'text-[var(--pg-danger)]'
                }
              >
                {formatINR(totals.estimatedProfit)}
              </span>
            </div>
            <div className="flex justify-between items-baseline pt-2 border-t border-[var(--pg-border)]">
              <span className="font-sans text-sm font-semibold text-[var(--pg-text)]">
                Final Payable
              </span>
              <span className="text-lg font-bold text-[var(--pg-accent-text)]">
                {formatINR(totals.totalAmount)}
              </span>
            </div>
          </div>

          <button
            type="button"
            disabled={submitting || cart.length === 0}
            onClick={handleCheckout}
            className="w-full py-3 px-4 rounded-lg bg-[var(--pg-accent)] hover:bg-[var(--pg-accent-hover)] disabled:opacity-50 text-[var(--pg-accent-fg)] font-semibold text-sm transition-colors"
          >
            {submitting ? 'Generating Invoice...' : 'Generate Bill & Save'}
          </button>
        </div>
      </div>

      {/* Recent Bills List (Search, View, Reprint, or Admin Delete) */}
      {invoices.length > 0 && (
        <div className="p-5 rounded-xl bg-[var(--pg-surface)] border border-[var(--pg-border)] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Receipt className="w-4 h-4 text-[var(--pg-accent-text)]" />
              <h2 className="font-display text-base font-semibold text-[var(--pg-text)]">
                Recent Bills ({invoices.length})
              </h2>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-[var(--pg-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                aria-label="Search recent bills"
                value={recentSearch}
                onChange={(e) => setRecentSearch(e.target.value)}
                placeholder="Search invoice # or customer..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-xs text-[var(--pg-text)] placeholder:text-[var(--pg-muted)] focus:outline-none focus:border-[var(--pg-accent)]"
              />
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--pg-border)] text-[var(--pg-muted)]">
                  <th className="py-2 pr-3 font-medium">Invoice #</th>
                  <th className="py-2 px-3 font-medium">Customer</th>
                  <th className="py-2 px-3 font-medium">Date</th>
                  <th className="py-2 px-3 font-medium">Mode / By</th>
                  <th className="py-2 px-3 font-medium text-right">Total</th>
                  <th className="py-2 pl-3 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--pg-border)]">
                {filteredRecentInvoices.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="py-6 text-center text-[var(--pg-muted)]"
                    >
                      No bills match &ldquo;{recentSearch}&rdquo;.
                    </td>
                  </tr>
                ) : (
                  filteredRecentInvoices.map((inv) => (
                    <tr key={inv.id} className="hover:bg-[var(--pg-hover)]">
                      <td className="py-2.5 pr-3 font-mono font-semibold text-[var(--pg-accent-text)]">
                        <button
                          type="button"
                          onClick={() => onInspectInvoice?.(inv.id)}
                          className="hover:underline text-left"
                        >
                          {inv.invoiceNumber}
                        </button>
                      </td>
                      <td className="py-2.5 px-3 text-[var(--pg-text)]">
                        <div>
                          {inv.customerName}
                          {inv.customerType === 'Gym Trainer' && (
                            <span className="ml-1.5 px-1.5 py-0.5 rounded bg-[var(--pg-accent-soft)] text-[var(--pg-accent-text)] text-[10px] font-medium">
                              Trainer
                            </span>
                          )}
                        </div>
                        {inv.customerAddress && inv.customerAddress.trim() !== '' && (
                          <div className="text-[11px] text-[var(--pg-muted)] truncate max-w-[220px]">
                            Delivery: {inv.customerAddress}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[var(--pg-muted)]">
                        {new Date(inv.createdAt).toLocaleDateString('en-IN')}
                      </td>
                      <td className="py-2.5 px-3 text-[var(--pg-text-2)]">
                        <div>{inv.paymentMethod}</div>
                        {inv.actorName && (
                          <div className="text-[10px] text-[var(--pg-muted)]">
                            By {inv.actorName}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-semibold text-[var(--pg-text)] tabular-nums">
                        {formatINR(inv.totalAmount)}
                      </td>
                      <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                        {confirmDeleteId === inv.id ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={deletingId === inv.id}
                              onClick={() => handleDeleteRecentInvoice(inv.id)}
                              className="px-2 py-1 rounded bg-red-600 hover:bg-red-500 text-white text-[11px] font-semibold"
                            >
                              {deletingId === inv.id ? '...' : 'Confirm'}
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
                          <div className="inline-flex items-center gap-1.5">
                            {onEditInvoice && (
                              <button
                                type="button"
                                onClick={() => onEditInvoice(inv.id)}
                                aria-label={`Edit invoice ${inv.invoiceNumber}`}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[var(--pg-surface-alt)] hover:bg-[var(--pg-hover)] border border-[var(--pg-border)] text-[11px] text-[var(--pg-text-2)] font-medium"
                              >
                                <Edit3 className="w-3 h-3" />
                                Edit
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(inv.id)}
                              aria-label={`Delete invoice ${inv.invoiceNumber}`}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[var(--pg-surface-alt)] hover:bg-[var(--pg-alert-bg)] border border-[var(--pg-border)] text-[11px] text-[var(--pg-danger)] font-medium"
                            >
                              <Trash2 className="w-3 h-3" />
                              Delete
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
      )}

      {/* Quick Add Customer Modal */}
      {showNewCustomer && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Add New Customer"
        >
          <form
            onSubmit={handleQuickCreateCustomer}
            className="w-full max-w-md bg-[var(--pg-surface)] border border-[var(--pg-border)] rounded-xl p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-[var(--pg-text)]">
                Add Store Customer
              </h3>
              <button
                type="button"
                onClick={() => setShowNewCustomer(false)}
                aria-label="Close new customer dialog"
                className="text-[var(--pg-muted)] hover:text-[var(--pg-text)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label htmlFor="qc-name" className="block text-xs text-[var(--pg-text-2)] mb-1">
                Full Name
              </label>
              <input
                id="qc-name"
                required
                value={newCustName}
                onChange={(e) => setNewCustName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-sm text-[var(--pg-text)] focus:outline-none focus:border-[var(--pg-accent)]"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="qc-mobile" className="block text-xs text-[var(--pg-text-2)] mb-1">
                  Mobile Number
                </label>
                <input
                  id="qc-mobile"
                  required
                  value={newCustMobile}
                  onChange={(e) => setNewCustMobile(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-sm text-[var(--pg-text)] focus:outline-none focus:border-[var(--pg-accent)]"
                />
              </div>
              <div>
                <label htmlFor="qc-type" className="block text-xs text-[var(--pg-text-2)] mb-1">
                  Category
                </label>
                <select
                  id="qc-type"
                  value={newCustType}
                  onChange={(e) => setNewCustType(e.target.value as CustomerType)}
                  className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-sm text-[var(--pg-text)] focus:outline-none focus:border-[var(--pg-accent)]"
                >
                  <option value="Retail">Retail Customer</option>
                  <option value="Gym Trainer">Gym Trainer</option>
                </select>
              </div>
            </div>
            <div>
              <label htmlFor="qc-addr" className="block text-xs text-[var(--pg-text-2)] mb-1">
                Address (Guwahati)
              </label>
              <input
                id="qc-addr"
                value={newCustAddress}
                onChange={(e) => setNewCustAddress(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-sm text-[var(--pg-text)] focus:outline-none focus:border-[var(--pg-accent)]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowNewCustomer(false)}
                className="px-4 py-2 rounded-lg bg-[var(--pg-surface-alt)] border border-[var(--pg-border)] text-xs text-[var(--pg-text-2)] hover:text-[var(--pg-text)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingCustomer}
                className="px-4 py-2 rounded-lg bg-[var(--pg-accent)] hover:bg-[var(--pg-accent-hover)] text-[var(--pg-accent-fg)] text-xs font-semibold"
              >
                {savingCustomer ? 'Saving...' : 'Save Customer'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
