import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  KeyRound,
  LayoutGrid,
  List,
  Printer,
  RefreshCw,
  Search,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { exportOrdersToCsv } from '../lib/csvExport';
import { formatValueForDisplay, getStatusLabelBn } from '../lib/validation';
import type { DynamicForm, FormSubmission, SubmissionStatus } from '../types/form';

interface OrdersViewProps {
  forms: DynamicForm[];
  orders: FormSubmission[];
  initialFormFilter?: string;
  loading: boolean;
  refreshingOrders?: boolean;
  autoRefreshEnabled?: boolean;
  onToggleAutoRefresh?: () => void;
  onRefreshOrders?: () => void;
  syncingAll: boolean;
  onUpdateStatus: (order: FormSubmission, status: SubmissionStatus, notes?: string) => Promise<void>;
  onUpdateOrder: (
    order: FormSubmission,
    data: Record<string, any>,
    notes: string,
    status: SubmissionStatus,
  ) => Promise<void>;
  onDeleteOrder: (order: FormSubmission) => void;
  onDeleteOrdersBulk?: (orders: FormSubmission[], onDone?: () => void) => void;
  onSyncUnsynced: (formId?: string) => void;
}

export function OrdersView({
  forms,
  orders,
  initialFormFilter = 'all',
  loading,
  refreshingOrders = false,
  autoRefreshEnabled = true,
  onToggleAutoRefresh,
  onRefreshOrders,
  syncingAll,
  onUpdateStatus,
  onUpdateOrder,
  onDeleteOrder,
  onDeleteOrdersBulk,
  onSyncUnsynced,
}: OrdersViewProps) {
  const [formFilter, setFormFilter] = useState(initialFormFilter);
  const [statusFilter, setStatusFilter] = useState<'all' | SubmissionStatus>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedOrder, setSelectedOrder] = useState<FormSubmission | null>(null);
  const [editMode, setEditMode] = useState(false);
  const [draftData, setDraftData] = useState<Record<string, any>>({});
  const [draftNotes, setDraftNotes] = useState('');
  const [draftStatus, setDraftStatus] = useState<SubmissionStatus>('pending');
  const [savingDetail, setSavingDetail] = useState(false);
  const [revealedPasswords, setRevealedPasswords] = useState<Record<string, boolean>>({});
  const [expectedPassword, setExpectedPassword] = useState('');
  const [verifyFeedback, setVerifyFeedback] = useState<{ matched: boolean; text: string } | null>(null);
  const [viewMode, setViewMode] = useState<'table' | 'cards'>('table');
  const [printOrder, setPrintOrder] = useState<FormSubmission | null>(null);
  const [printMode, setPrintMode] = useState<'single' | 'selected' | 'all'>('all');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const selectAllRef = useRef<HTMLInputElement | null>(null);

  const handlePrintAll = () => {
    setPrintOrder(null);
    setPrintMode('all');
    window.setTimeout(() => {
      window.print();
    }, 80);
  };

  const handlePrintSelected = () => {
    if (selectedOrders.length === 0) return;
    setPrintOrder(null);
    setPrintMode('selected');
    window.setTimeout(() => {
      window.print();
    }, 80);
  };

  const handlePrintSingleOrder = (order: FormSubmission) => {
    setPrintOrder(order);
    setPrintMode('single');
    window.setTimeout(() => {
      window.print();
    }, 80);
  };

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return orders.filter((order) => {
      if (formFilter !== 'all' && order.formId !== formFilter) return false;
      if (statusFilter !== 'all' && order.status !== statusFilter) return false;
      if (!q) return true;
      const inValues = Object.values(order.data || {}).some((v) =>
        formatValueForDisplay(v).toLowerCase().includes(q),
      );
      return (
        order.id.toLowerCase().includes(q) ||
        (order.uidValue || '').toLowerCase().includes(q) ||
        order.formTitle.toLowerCase().includes(q) ||
        inValues
      );
    });
  }, [orders, formFilter, statusFilter, searchTerm]);

  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedOrders = useMemo(
    () => orders.filter((o) => selectedIdSet.has(o.id)),
    [orders, selectedIdSet],
  );
  const allFilteredSelected =
    filtered.length > 0 && filtered.every((o) => selectedIdSet.has(o.id));
  const someFilteredSelected =
    filtered.some((o) => selectedIdSet.has(o.id)) && !allFilteredSelected;

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someFilteredSelected;
    }
  }, [someFilteredSelected]);

  const toggleSelectOrder = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      const filteredIdSet = new Set(filtered.map((o) => o.id));
      setSelectedIds((prev) => prev.filter((id) => !filteredIdSet.has(id)));
    } else {
      const merged = new Set([...selectedIds, ...filtered.map((o) => o.id)]);
      setSelectedIds(Array.from(merged));
    }
  };

  const handleBulkDeleteClick = () => {
    if (selectedOrders.length === 0) return;
    if (onDeleteOrdersBulk) {
      onDeleteOrdersBulk(selectedOrders, () => setSelectedIds([]));
    } else if (selectedOrders[0]) {
      onDeleteOrder(selectedOrders[0]);
    }
  };

  const unsyncedCount = useMemo(
    () =>
      filtered.filter((o) => {
        const parent = forms.find((f) => f.id === o.formId);
        return !o.sheetSynced && parent?.sheetConfig?.connected;
      }).length,
    [filtered, forms],
  );

  const openDetails = (order: FormSubmission) => {
    setSelectedOrder(order);
    setDraftData(JSON.parse(JSON.stringify(order.data || {})));
    setDraftNotes(order.notes || '');
    setDraftStatus(order.status);
    setEditMode(false);
    setRevealedPasswords({});
    setExpectedPassword('');
    setVerifyFeedback(null);
  };

  const isPasswordField = (order: FormSubmission, fid: string, val: any): boolean => {
    const parent = forms.find((f) => f.id === order.formId);
    const meta = parent?.fields.find((f) => f.id === fid);
    if (meta?.type === 'password' || meta?.type === 'confirm_password') return true;
    const lbl = String(order.fieldLabels?.[fid] || '').toLowerCase();
    if (lbl.includes('পাসওয়ার্ড') || lbl.includes('পাসওয়ার্ড') || lbl.includes('password')) return true;
    if (typeof val === 'string' && (val.startsWith('scrypt:') || val.startsWith('sha256:'))) return true;
    return false;
  };

  const handleVerifyPasswordMatch = async (order: FormSubmission, passwordFieldId: string, storedVal: any) => {
    const candidate = expectedPassword.trim();
    if (!candidate) {
      setVerifyFeedback({ matched: false, text: 'যাচাই করতে প্রত্যাশিত পাসওয়ার্ডটি লিখুন।' });
      return;
    }
    const storedStr = String(storedVal ?? '');
    if (storedStr.startsWith('scrypt:')) {
      setVerifyFeedback({
        matched: false,
        text: 'এটি পুরোনো এনক্রিপ্টেড পাসওয়ার্ড; সরাসরি মিলানো যাবে না।',
      });
      return;
    }
    if (storedStr.startsWith('sha256:')) {
      try {
        const buf = new TextEncoder().encode(candidate);
        const digest = await crypto.subtle.digest('SHA-256', buf);
        const hex = Array.from(new Uint8Array(digest))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('');
        const ok = storedStr === `sha256:${hex.slice(0, 48)}`;
        setVerifyFeedback({
          matched: ok,
          text: ok
            ? 'পাসওয়ার্ড মিলেছে! এখন অর্ডার কনফার্ম করতে পারেন।'
            : 'পাসওয়ার্ড মিলেনি। আবার পরীক্ষা করুন।',
        });
      } catch {
        setVerifyFeedback({ matched: false, text: 'যাচাই করতে সমস্যা হয়েছে।' });
      }
      return;
    }
    const ok = storedStr === candidate;
    setVerifyFeedback({
      matched: ok,
      text: ok
        ? 'পাসওয়ার্ড মিলেছে! এখন অর্ডার কনফার্ম করতে পারেন।'
        : `পাসওয়ার্ড মিলেনি। (গ্রাহকের দেওয়া মান: ${revealedPasswords[passwordFieldId] ? storedStr : 'লুকানো আছে'})`,
    });
  };

  const handleSaveDetails = async () => {
    if (!selectedOrder) return;
    setSavingDetail(true);
    try {
      await onUpdateOrder(selectedOrder, draftData, draftNotes, draftStatus);
      setSelectedOrder((prev) =>
        prev ? { ...prev, data: draftData, notes: draftNotes, status: draftStatus } : null,
      );
      setEditMode(false);
    } finally {
      setSavingDetail(false);
    }
  };

  const getPrimarySummary = (order: FormSubmission) => {
    const entries = Object.entries(order.data || {});
    for (const [key, val] of entries) {
      if (isPasswordField(order, key, val)) continue;
      if (
        typeof val === 'string' &&
        val.trim() &&
        val !== order.uidValue &&
        !val.startsWith('scrypt:') &&
        !val.startsWith('sha256:')
      ) {
        return val.trim();
      }
    }
    return '—';
  };

  const getMobileSummary = (order: FormSubmission) => {
    const values = Object.values(order.data || {});
    for (const v of values) {
      if (typeof v === 'string' && /^(\+?88)?01[3-9]\d{8}$/.test(v.replace(/[\s\-]/g, ''))) {
        return v;
      }
    }
    return '—';
  };

  return (
    <div className="space-y-6">
      {/* Screen-only Header */}
      <div className="print:hidden flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-[10px] font-bold text-slate-900 dark:text-white">
            অর্ডার ও সাবমিশন ম্যানেজমেন্ট
          </h2>
          <p className="text-[10px] text-slate-600 dark:text-slate-400 mt-0.5">
            সব অর্ডার দেখুন, সার্চ ও ফিল্টার করুন, অনুমোদন/বাতিল করুন এবং Excel/CSV বা Google Sheets-এ সিঙ্ক করুন।
          </p>
        </div>

        <div className="flex items-center flex-wrap gap-2 shrink-0">
          {onToggleAutoRefresh && (
            <button
              type="button"
              onClick={onToggleAutoRefresh}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-[10px] font-semibold transition-colors whitespace-nowrap ${
                autoRefreshEnabled
                  ? 'border-blue-300 dark:border-blue-700 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                  : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400'
              }`}
            >
              অটো-রিফ্রেশ (৫ সে.): {autoRefreshEnabled ? 'চালু' : 'বন্ধ'}
            </button>
          )}
          {onRefreshOrders && (
            <button
              type="button"
              onClick={onRefreshOrders}
              disabled={refreshingOrders}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-[10px] font-medium transition-colors whitespace-nowrap disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshingOrders ? 'animate-spin' : ''}`} />
              রিফ্রেশ
            </button>
          )}
          {unsyncedCount > 0 && (
            <button
              type="button"
              onClick={() => onSyncUnsynced(formFilter !== 'all' ? formFilter : undefined)}
              disabled={syncingAll}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-300 dark:border-emerald-800 text-[10px] font-medium text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 whitespace-nowrap disabled:opacity-60"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              {syncingAll ? 'সিঙ্ক হচ্ছে...' : `Sheets সিঙ্ক (${unsyncedCount})`}
            </button>
          )}
          <button
            type="button"
            onClick={handlePrintAll}
            disabled={filtered.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-[10px] font-medium transition-colors whitespace-nowrap disabled:opacity-50"
          >
            <Printer className="w-3.5 h-3.5" />
            প্রিন্ট
          </button>
          <button
            type="button"
            onClick={() => exportOrdersToCsv(filtered, forms, `orders-${new Date().toISOString().slice(0, 10)}.csv`)}
            disabled={filtered.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[10px] font-medium transition-colors whitespace-nowrap disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            Excel / CSV এক্সপোর্ট
          </button>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="print:hidden flex flex-col lg:flex-row items-stretch lg:items-center gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="UID, নাম, মোবাইল বা ইমেইল দিয়ে খুঁজুন..."
            className="w-full pl-9 pr-4 py-2 text-[10px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-teal-600"
          />
        </div>

        <select
          value={formFilter}
          onChange={(e) => setFormFilter(e.target.value)}
          aria-label="ফর্ম নির্বাচন"
          className="px-3 py-2 text-[10px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-800 dark:text-slate-100"
        >
          <option value="all">সকল ফর্ম ({orders.length})</option>
          {forms.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>

        <div className="flex items-center justify-between lg:justify-end gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg">
            {(
              [
                { id: 'all', label: 'সব' },
                { id: 'pending', label: 'অপেক্ষমাণ' },
                { id: 'approved', label: 'অনুমোদিত' },
                { id: 'rejected', label: 'বাতিল' },
              ] as const
            ).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setStatusFilter(s.id)}
                className={`px-3 py-1.5 text-[10px] font-medium rounded-md transition-colors whitespace-nowrap ${
                  statusFilter === s.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          <div
            className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg shrink-0"
            role="group"
            aria-label="ভিউ মোড পরিবর্তন"
          >
            <button
              type="button"
              onClick={() => setViewMode('table')}
              title="টেবিল ভিউ"
              aria-label="টেবিল ভিউ"
              className={`p-1.5 rounded-md transition-colors ${
                viewMode === 'table'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <List className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              title="ছোট কার্ড ভিউ"
              aria-label="ছোট কার্ড ভিউ"
              className={`p-1.5 rounded-md transition-colors ${
                viewMode === 'cards'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <LayoutGrid className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Contextual Bulk Selection Action Bar */}
      {(selectedOrders.length > 0 || (viewMode === 'cards' && filtered.length > 0)) && (
        <div className="print:hidden flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl border border-blue-200 dark:border-blue-800/70 bg-blue-50/80 dark:bg-blue-950/30">
          <div className="flex items-center gap-2.5">
            <label className="inline-flex items-center gap-2 cursor-pointer text-[10px] font-semibold text-slate-800 dark:text-slate-100">
              <input
                type="checkbox"
                checked={allFilteredSelected}
                onChange={toggleSelectAllFiltered}
                className="w-3.5 h-3.5 rounded accent-blue-600 cursor-pointer"
              />
              {selectedOrders.length > 0
                ? `${selectedOrders.length}টি অর্ডার মার্ক করা হয়েছে`
                : `সবগুলো মার্ক করুন (${filtered.length})`}
            </label>
          </div>

          {selectedOrders.length > 0 && (
            <div className="flex items-center flex-wrap gap-1.5">
              <button
                type="button"
                onClick={handlePrintSelected}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[10px] font-semibold transition-colors whitespace-nowrap"
              >
                <Printer className="w-3 h-3" />
                মার্ক করা লিস্ট প্রিন্ট ({selectedOrders.length})
              </button>
              <button
                type="button"
                onClick={handleBulkDeleteClick}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[10px] font-semibold transition-colors whitespace-nowrap"
              >
                <Trash2 className="w-3 h-3" />
                মার্ক করা ডিলিট ({selectedOrders.length})
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-[10px] font-medium transition-colors"
              >
                <X className="w-3 h-3" />
                বাতিল
              </button>
            </div>
          )}
        </div>
      )}

      {/* Table or Small View Cards */}
      <div className="print:hidden bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 space-y-3 animate-pulse">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-10 bg-slate-100 dark:bg-slate-800 rounded" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center text-[10px] text-slate-500 dark:text-slate-400">
            কোনো অর্ডার বা সাবমিশন পাওয়া যায়নি।
          </div>
        ) : viewMode === 'cards' ? (
          <div className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5 bg-slate-50/60 dark:bg-[#0B1424]/60">
            {filtered.map((order) => {
              const isSelected = selectedIdSet.has(order.id);
              return (
              <article
                key={order.id}
                className={`rounded-xl border p-3.5 flex flex-col justify-between gap-3 transition-colors ${
                  isSelected
                    ? 'border-blue-500 ring-1 ring-blue-500/30 bg-blue-50/50 dark:bg-blue-950/25'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1B2E] hover:border-blue-400/60 dark:hover:border-blue-500/60'
                }`}
              >
                <div className="space-y-2 min-w-0">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelectOrder(order.id)}
                        aria-label={`অর্ডার মার্ক করুন ${order.uidValue || order.id}`}
                        className="w-3.5 h-3.5 rounded accent-blue-600 shrink-0 cursor-pointer"
                      />
                      <button
                        type="button"
                        onClick={() => openDetails(order)}
                        className="font-mono text-[10px] font-bold text-blue-600 dark:text-blue-400 hover:underline truncate text-left"
                      >
                        {order.uidValue || order.id}
                      </button>
                    </div>
                    <span
                      className={`text-[10px] font-bold whitespace-nowrap shrink-0 ${
                        order.status === 'approved'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : order.status === 'rejected'
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {getStatusLabelBn(order.status)}
                    </span>
                  </div>

                  <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                    {order.formTitle}
                  </p>

                  <div className="space-y-1 pt-1.5 border-t border-slate-100 dark:border-slate-800/80">
                    {Object.entries(order.data || {})
                      .filter(([fid, val]) => !isPasswordField(order, fid, val) && val !== order.uidValue)
                      .slice(0, 4)
                      .map(([fid, val]) => (
                        <div key={fid} className="flex items-baseline justify-between gap-2 text-[10px]">
                          <span className="text-slate-400 truncate max-w-[44%] shrink-0">
                            {order.fieldLabels?.[fid] || fid}:
                          </span>
                          <span className="font-medium text-slate-900 dark:text-slate-100 truncate text-right">
                            {formatValueForDisplay(val)}
                          </span>
                        </div>
                      ))}
                    <p className="text-[10px] text-slate-400 tabular-nums pt-0.5">
                      {order.displayDateTime}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-1 pt-2 border-t border-slate-100 dark:border-slate-800/80">
                  <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                    Sheet: {order.sheetSynced ? 'সিঙ্কড' : 'বাকি'}
                  </span>
                  <div className="flex items-center gap-0.5">
                    {order.status !== 'approved' && (
                      <button
                        type="button"
                        onClick={() => onUpdateStatus(order, 'approved')}
                        title="অনুমোদন করুন"
                        className="p-1.5 rounded-md text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {order.status !== 'rejected' && (
                      <button
                        type="button"
                        onClick={() => onUpdateStatus(order, 'rejected')}
                        title="বাতিল করুন"
                        className="p-1.5 rounded-md text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handlePrintSingleOrder(order)}
                      title="রসিদ প্রিন্ট করুন"
                      className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <Printer className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openDetails(order)}
                      title="বিস্তারিত দেখুন"
                      className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <Eye className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteOrder(order)}
                      title="মুছে ফেলুন"
                      className="p-1.5 rounded-md text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </article>
              );
            })}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[10px]">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 text-[10px] font-medium text-slate-500 dark:text-slate-400">
                  <th className="w-10 px-4 py-3 text-left">
                    <input
                      ref={selectAllRef}
                      type="checkbox"
                      checked={allFilteredSelected}
                      onChange={toggleSelectAllFiltered}
                      aria-label="সব অর্ডার মার্ক করুন"
                      className="w-3.5 h-3.5 rounded accent-blue-600 cursor-pointer"
                    />
                  </th>
                  <th className="text-left px-3 py-3">UID / Order ID</th>
                  <th className="text-left px-4 py-3">ফর্ম</th>
                  <th className="text-left px-4 py-3">নাম / তথ্য</th>
                  <th className="text-left px-4 py-3">মোবাইল</th>
                  <th className="text-left px-4 py-3">তারিখ ও সময়</th>
                  <th className="text-left px-4 py-3">অবস্থা</th>
                  <th className="text-left px-4 py-3">Sheet</th>
                  <th className="text-right px-5 py-3">অ্যাকশন</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filtered.map((order) => {
                  const isSelected = selectedIdSet.has(order.id);
                  return (
                  <tr
                    key={order.id}
                    className={`transition-colors ${
                      isSelected
                        ? 'bg-blue-50/70 dark:bg-blue-950/30'
                        : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <td className="px-4 py-3">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelectOrder(order.id)}
                        aria-label={`অর্ডার মার্ক করুন ${order.uidValue || order.id}`}
                        className="w-3.5 h-3.5 rounded accent-blue-600 cursor-pointer"
                      />
                    </td>
                    <td className="px-3 py-3 font-mono text-[10px] font-semibold text-teal-700 dark:text-teal-400 whitespace-nowrap">
                      {order.uidValue || order.id}
                    </td>
                    <td className="px-4 py-3 text-[10px] text-slate-700 dark:text-slate-300 max-w-[160px] truncate">
                      {order.formTitle}
                    </td>
                    <td className="px-4 py-3 text-[10px] text-slate-900 dark:text-slate-100 max-w-[180px] truncate">
                      {getPrimarySummary(order)}
                    </td>
                    <td className="px-4 py-3 font-mono text-[10px] text-slate-600 dark:text-slate-400 whitespace-nowrap tabular-nums">
                      {getMobileSummary(order)}
                    </td>
                    <td className="px-4 py-3 text-[10px] text-slate-500 dark:text-slate-400 whitespace-nowrap tabular-nums">
                      {order.displayDateTime}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-[10px] font-semibold">
                      <span
                        className={
                          order.status === 'approved'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : order.status === 'rejected'
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }
                      >
                        {getStatusLabelBn(order.status)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-[10px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {order.sheetSynced ? 'সিঙ্কড' : 'বাকি'}
                    </td>
                    <td className="px-5 py-3 whitespace-nowrap">
                      <div className="flex items-center justify-end gap-1">
                        {order.status !== 'approved' && (
                          <button
                            type="button"
                            onClick={() => onUpdateStatus(order, 'approved')}
                            title="অনুমোদন করুন"
                            className="p-1.5 rounded-md text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                          </button>
                        )}
                        {order.status !== 'rejected' && (
                          <button
                            type="button"
                            onClick={() => onUpdateStatus(order, 'rejected')}
                            title="বাতিল করুন"
                            className="p-1.5 rounded-md text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                          >
                            <XCircle className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handlePrintSingleOrder(order)}
                          title="রসিদ প্রিন্ট করুন"
                          className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Printer className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openDetails(order)}
                          title="বিস্তারিত দেখুন ও এডিট করুন"
                          className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteOrder(order)}
                          title="মুছে ফেলুন"
                          className="p-1.5 rounded-md text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Order Details Modal */}
      {selectedOrder && (
        <div
          className="print:hidden fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-2xl max-h-[90vh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <h3 className="text-[10px] font-semibold text-slate-900 dark:text-white truncate">
                  অর্ডার বিস্তারিত —{' '}
                  <span className="font-mono text-teal-700 dark:text-teal-400">
                    {selectedOrder.uidValue || selectedOrder.id}
                  </span>
                </h3>
                <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                  {selectedOrder.formTitle} · {selectedOrder.displayDateTime}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-md"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-5 overflow-y-auto flex-1">
              {/* Status Selector */}
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-1.5">
                  {(['pending', 'approved', 'rejected'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => {
                        setDraftStatus(st);
                        if (!editMode) {
                          onUpdateStatus(selectedOrder, st, draftNotes);
                          setSelectedOrder((prev) => (prev ? { ...prev, status: st } : null));
                        }
                      }}
                      className={`px-3 py-1.5 rounded-md text-[10px] font-medium border transition-colors ${
                        draftStatus === st
                          ? st === 'approved'
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : st === 'rejected'
                            ? 'bg-red-600 text-white border-red-600'
                            : 'bg-amber-500 text-white border-amber-500'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {getStatusLabelBn(st)}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setEditMode((v) => !v)}
                  className="text-[10px] font-medium text-teal-700 dark:text-teal-400 hover:underline"
                >
                  {editMode ? 'এডিট বাতিল' : 'তথ্য এডিট করুন'}
                </button>
              </div>

              {/* Submitted Fields */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {Object.entries(draftData).map(([fid, val]) => {
                  const label = selectedOrder.fieldLabels?.[fid] || fid;
                  const isPwd = isPasswordField(selectedOrder, fid, val);
                  const isLegacyHash =
                    typeof val === 'string' && (val.startsWith('scrypt:') || val.startsWith('sha256:'));
                  const isRevealed = Boolean(revealedPasswords[fid]);
                  const isFile =
                    val && typeof val === 'object' && !Array.isArray(val) && val.__kind === 'file';
                  return (
                    <div
                      key={fid}
                      className={isFile || isPwd ? 'sm:col-span-2' : ''}
                    >
                      <p className="text-[10px] text-slate-500 dark:text-slate-400 mb-1">{label}</p>
                      {isFile ? (
                        <div className="flex items-center gap-3 p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50">
                          {val.previewDataUrl && (
                            <img
                              src={val.previewDataUrl}
                              alt={val.name}
                              className="w-20 h-20 rounded-md object-cover border border-slate-200 dark:border-slate-700"
                            />
                          )}
                          <div className="text-[10px] space-y-0.5 min-w-0">
                            <p className="font-medium text-slate-800 dark:text-slate-100 truncate">
                              {val.name}
                            </p>
                            <p className="text-slate-500 tabular-nums">
                              {Math.max(1, Math.round(val.size / 1024))} KB · {val.type}
                            </p>
                            {val.driveUrl && (
                              <a
                                href={val.driveUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 font-semibold hover:underline pt-0.5"
                              >
                                Google Drive-এ খুলুন
                              </a>
                            )}
                          </div>
                        </div>
                      ) : isPwd ? (
                        <div className="p-3.5 rounded-lg border border-amber-200 dark:border-amber-800/60 bg-amber-50/60 dark:bg-amber-950/30 space-y-3">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-2 min-w-0">
                              <KeyRound className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0" />
                              <span className="text-[10px] font-mono font-semibold text-slate-900 dark:text-white break-all">
                                {isLegacyHash
                                  ? 'পুরোনো হ্যাশড পাসওয়ার্ড'
                                  : isRevealed
                                  ? String(val ?? '') || '—'
                                  : '••••••••'}
                              </span>
                            </div>
                            {!isLegacyHash && (
                              <button
                                type="button"
                                onClick={() =>
                                  setRevealedPasswords((prev) => ({
                                    ...prev,
                                    [fid]: !prev[fid],
                                  }))
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 text-[10px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
                              >
                                {isRevealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                                {isRevealed ? 'লুকান' : 'দেখুন'}
                              </button>
                            )}
                          </div>

                          <div className="flex flex-col sm:flex-row gap-2">
                            <input
                              type="text"
                              value={expectedPassword}
                              onChange={(e) => {
                                setExpectedPassword(e.target.value);
                                setVerifyFeedback(null);
                              }}
                              placeholder="সঠিক পাসওয়ার্ড লিখে মিলিয়ে দেখুন..."
                              className="flex-1 min-w-0 px-3 py-1.5 text-[10px] font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                            />
                            <button
                              type="button"
                              onClick={() => handleVerifyPasswordMatch(selectedOrder, fid, val)}
                              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 dark:bg-slate-700 dark:hover:bg-slate-600 text-white text-[10px] font-medium whitespace-nowrap"
                            >
                              পাসওয়ার্ড যাচাই
                            </button>
                          </div>

                          {verifyFeedback && (
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
                              <p
                                className={`text-[10px] font-semibold ${
                                  verifyFeedback.matched
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : 'text-red-600 dark:text-red-400'
                                }`}
                              >
                                {verifyFeedback.text}
                              </p>
                              {verifyFeedback.matched && selectedOrder.status !== 'approved' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const confirmNote = draftNotes
                                      ? `${draftNotes} | পাসওয়ার্ড যাচাই সফল — অর্ডার কনফার্মড`
                                      : 'পাসওয়ার্ড যাচাই সফল — অর্ডার কনফার্মড';
                                    setDraftStatus('approved');
                                    setDraftNotes(confirmNote);
                                    onUpdateStatus(selectedOrder, 'approved', confirmNote);
                                    setSelectedOrder((prev) =>
                                      prev ? { ...prev, status: 'approved', notes: confirmNote } : null,
                                    );
                                  }}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[10px] font-semibold whitespace-nowrap"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  অর্ডার কনফার্ম করুন
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      ) : editMode && typeof val !== 'object' ? (
                        <input
                          type="text"
                          value={String(val ?? '')}
                          onChange={(e) =>
                            setDraftData((prev) => ({ ...prev, [fid]: e.target.value }))
                          }
                          className="w-full px-3 py-1.5 text-[10px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                        />
                      ) : (
                        <p className="text-[10px] font-medium text-slate-900 dark:text-slate-100 break-words">
                          {formatValueForDisplay(val)}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Admin Notes */}
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
                <label className="block text-[10px] font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                  অ্যাডমিন নোট
                </label>
                <textarea
                  rows={2}
                  value={draftNotes}
                  onChange={(e) => setDraftNotes(e.target.value)}
                  placeholder="ডেলিভারি বা যাচাই সংক্রান্ত নোট লিখুন..."
                  className="w-full px-3 py-2 text-[10px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                />
              </div>
            </div>

            <div className="px-6 py-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
              <button
                type="button"
                onClick={() => handlePrintSingleOrder(selectedOrder)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-[10px] font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Printer className="w-3.5 h-3.5" />
                রসিদ প্রিন্ট
              </button>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setSelectedOrder(null)}
                  className="px-4 py-2 text-[10px] font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                >
                  বন্ধ করুন
                </button>
                <button
                  type="button"
                  onClick={handleSaveDetails}
                  disabled={savingDetail}
                  className="px-4 py-2 text-[10px] font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-60"
                >
                  {savingDetail ? 'সংরক্ষণ হচ্ছে...' : 'পরিবর্তন সংরক্ষণ করুন'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Print-only View (No window.open needed) */}
      <div className="hidden print:block text-slate-900 bg-white p-6 space-y-5">
        {printMode === 'single' && printOrder ? (
          <div className="max-w-2xl mx-auto border border-slate-300 rounded-xl p-6 space-y-5">
            <div className="flex items-start justify-between gap-4 border-b border-slate-300 pb-4">
              <div>
                <h1 className="text-[10px] font-bold text-slate-900">অর্ডার রসিদ</h1>
                <p className="text-[10px] text-slate-600 mt-1">{printOrder.formTitle}</p>
              </div>
              <div className="text-right text-[10px] space-y-0.5">
                <p className="font-mono font-bold text-[10px]">{printOrder.uidValue || printOrder.id}</p>
                <p className="text-slate-600">{printOrder.displayDateTime}</p>
                <p className="font-semibold">অবস্থা: {getStatusLabelBn(printOrder.status)}</p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 text-[10px]">
              {Object.entries(printOrder.data || {}).map(([fid, val]) => {
                const label = printOrder.fieldLabels?.[fid] || fid;
                const isPwd = isPasswordField(printOrder, fid, val);
                return (
                  <div key={fid} className="border-b border-slate-200 pb-2">
                    <p className="text-[10px] text-slate-500">{label}</p>
                    <p className="font-medium text-slate-900 break-words">
                      {isPwd ? '••••••••' : formatValueForDisplay(val)}
                    </p>
                  </div>
                );
              })}
            </div>

            {printOrder.notes && (
              <div className="pt-2 text-[10px]">
                <p className="text-slate-500 font-semibold">অ্যাডমিন নোট:</p>
                <p className="text-slate-800 mt-0.5">{printOrder.notes}</p>
              </div>
            )}

            <p className="text-[10px] text-slate-400 text-center pt-4 border-t border-slate-200">
              প্রিন্ট তারিখ: {new Date().toLocaleString('en-GB')}
            </p>
          </div>
        ) : (
          (() => {
            const listToPrint = printMode === 'selected' ? selectedOrders : filtered;
            return (
              <div className="space-y-4">
                <div className="flex items-end justify-between border-b border-slate-300 pb-3">
                  <div>
                    <h1 className="text-[10px] font-bold text-slate-900">
                      {printMode === 'selected'
                        ? 'মার্ক করা অর্ডার তালিকা'
                        : 'অর্ডার ও সাবমিশন রিপোর্ট'}
                    </h1>
                    <p className="text-[10px] text-slate-600 mt-0.5">
                      মোট অর্ডার: {listToPrint.length}টি · প্রিন্ট তারিখ: {new Date().toLocaleString('en-GB')}
                    </p>
                  </div>
                </div>

                <table className="w-full text-[10px] border-collapse">
                  <thead>
                    <tr className="border-b border-slate-400 text-left">
                      <th className="py-2 pr-2">#</th>
                      <th className="py-2 pr-3">UID</th>
                      <th className="py-2 pr-3">ফর্ম</th>
                      <th className="py-2 pr-3">নাম / তথ্য</th>
                      <th className="py-2 pr-3">মোবাইল</th>
                      <th className="py-2 pr-3">তারিখ ও সময়</th>
                      <th className="py-2 pr-3">অবস্থা</th>
                      <th className="py-2">Sheet</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {listToPrint.map((order, idx) => (
                      <tr key={order.id}>
                        <td className="py-2 pr-2 tabular-nums">{idx + 1}</td>
                        <td className="py-2 pr-3 font-mono font-semibold whitespace-nowrap">
                          {order.uidValue || order.id}
                        </td>
                        <td className="py-2 pr-3">{order.formTitle}</td>
                        <td className="py-2 pr-3">{getPrimarySummary(order)}</td>
                        <td className="py-2 pr-3 font-mono whitespace-nowrap">{getMobileSummary(order)}</td>
                        <td className="py-2 pr-3 whitespace-nowrap">{order.displayDateTime}</td>
                        <td className="py-2 pr-3 font-semibold whitespace-nowrap">
                          {getStatusLabelBn(order.status)}
                        </td>
                        <td className="py-2 whitespace-nowrap">{order.sheetSynced ? 'সিঙ্কড' : 'বাকি'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          })()
        )}
      </div>
    </div>
  );
}
