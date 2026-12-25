import { useMemo } from 'react';
import {
  ArrowRight,
  Clock,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  LayoutTemplate,
  Plus,
  ShoppingBag,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { DynamicForm, FormSubmission } from '../types/form';
import { getStatusLabelBn } from '../lib/validation';

interface OverviewViewProps {
  forms: DynamicForm[];
  orders: FormSubmission[];
  loading: boolean;
  onCreateNew: () => void;
  onOpenTemplates: () => void;
  onOpenOrders: () => void;
  onOpenSheets: () => void;
  onSelectForm: (form: DynamicForm) => void;
}

export function OverviewView({
  forms,
  orders,
  loading,
  onCreateNew,
  onOpenTemplates,
  onOpenOrders,
  onOpenSheets,
  onSelectForm,
}: OverviewViewProps) {
  const stats = useMemo(() => {
    const activeForms = forms.filter((f) => f.isActive).length;
    const connectedSheets = forms.filter((f) => f.sheetConfig?.connected).length;
    const pendingOrders = orders.filter((o) => o.status === 'pending').length;
    const approvedOrders = orders.filter((o) => o.status === 'approved').length;
    const unsyncedOrders = orders.filter((o) => !o.sheetSynced).length;
    return {
      totalForms: forms.length,
      activeForms,
      connectedSheets,
      totalOrders: orders.length,
      pendingOrders,
      approvedOrders,
      unsyncedOrders,
    };
  }, [forms, orders]);

  const chartData = useMemo(() => {
    const buckets: Array<{ dateKey: string; label: string; count: number }> = [];
    const now = new Date();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const label = d.toLocaleDateString('bn-BD', { day: 'numeric', month: 'short' });
      buckets.push({ dateKey: key, label, count: 0 });
    }
    const bucketMap = new Map(buckets.map((b) => [b.dateKey, b]));
    for (const o of orders) {
      const ms = o.submittedAt?.toMillis
        ? o.submittedAt.toMillis()
        : o.submittedAt instanceof Date
        ? o.submittedAt.getTime()
        : null;
      if (!ms) continue;
      const d = new Date(ms);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const bucket = bucketMap.get(key);
      if (bucket) bucket.count += 1;
    }
    return buckets;
  }, [orders]);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-24 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse"
            />
          ))}
        </div>
        <div className="h-72 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Welcome Banner Header */}
      <div
        style={{ background: 'linear-gradient(135deg, #0F2347 0%, #1D6FD8 100%)' }}
        className="rounded-2xl p-6 sm:p-7 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4 relative overflow-hidden"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-8 -top-12 w-56 h-56 rotate-[24deg] bg-white/[0.06]"
        />
        <div className="relative z-10 space-y-1">
          <p className="text-xs font-medium text-blue-100/90">
            অ্যাডমিন কন্ট্রোল সেন্টার
          </p>
          <h2 className="text-2xl sm:text-[26px] font-bold tracking-tight">
            ড্যাশবোর্ড ওভারভিউ
          </h2>
          <p className="text-xs sm:text-sm text-blue-100/85 max-w-xl">
            আপনার সকল ফর্ম, নতুন অর্ডার সাবমিশন এবং Google Sheets সিঙ্কের সারসংক্ষেপ এক নজরে দেখুন।
          </p>
        </div>
        <div className="relative z-10 flex items-center flex-wrap gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onOpenTemplates}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-sm font-medium text-white transition-colors whitespace-nowrap"
          >
            <LayoutTemplate className="w-4 h-4" />
            টেমপ্লেট (১০)
          </button>
          <button
            type="button"
            onClick={onCreateNew}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white hover:bg-blue-50 text-blue-900 text-sm font-semibold shadow-sm transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            নতুন ফর্ম তৈরি
          </button>
        </div>
      </div>

      {/* KPI Strip — clean rounded icon blocks */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
        <div className="bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">মোট ফর্ম</p>
            <span className="w-8 h-8 rounded-xl bg-blue-50 dark:bg-blue-500/15 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4" />
            </span>
          </div>
          <p className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-2.5 tabular-nums">
            {stats.totalForms}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
            সক্রিয়: <span className="tabular-nums font-semibold text-slate-700 dark:text-slate-200">{stats.activeForms}</span>
          </p>
        </div>

        <div className="bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">মোট অর্ডার</p>
            <span className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <ShoppingBag className="w-4 h-4" />
            </span>
          </div>
          <p className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-2.5 tabular-nums">
            {stats.totalOrders}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
            অনুমোদিত: <span className="tabular-nums font-semibold text-emerald-600 dark:text-emerald-400">{stats.approvedOrders}</span>
          </p>
        </div>

        <div className="bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">অপেক্ষমাণ</p>
            <span className="w-8 h-8 rounded-xl bg-amber-50 dark:bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <Clock className="w-4 h-4" />
            </span>
          </div>
          <p className="text-2xl sm:text-3xl font-bold text-amber-600 dark:text-amber-400 mt-2.5 tabular-nums">
            {stats.pendingOrders}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
            যাচাই প্রয়োজন
          </p>
        </div>

        <div className="bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Sheets সংযোগ</p>
            <span className="w-8 h-8 rounded-xl bg-teal-50 dark:bg-teal-500/15 text-teal-600 dark:text-teal-400 flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-4 h-4" />
            </span>
          </div>
          <p className="text-2xl sm:text-3xl font-bold text-teal-700 dark:text-teal-400 mt-2.5 tabular-nums">
            {stats.connectedSheets}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
            অসিঙ্কড: <span className="tabular-nums font-semibold text-slate-700 dark:text-slate-200">{stats.unsyncedOrders}</span>
          </p>
        </div>
      </div>

      {/* Main Split: Chart + Active Forms */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className="lg:col-span-7 bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 flex flex-col">
          <div className="flex items-center justify-between gap-4 mb-5">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                গত ৭ দিনের অর্ডার প্রবাহ
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                সকল ফর্মে প্রাপ্ত মোট সাবমিশনের দৈনিক হিসাব
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenOrders}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 inline-flex items-center gap-1"
            >
              সব অর্ডার দেখুন
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="flex-1 min-h-[240px]">
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={chartData} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: '#64748b', fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: '#64748b', fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: 'rgba(37,99,235,0.08)' }}
                  contentStyle={{
                    borderRadius: 10,
                    border: '1px solid rgba(148,163,184,0.25)',
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="count" name="সাবমিশন" fill="#2563EB" radius={[6, 6, 0, 0]} maxBarSize={42} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-5 bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 flex flex-col">
          <div className="flex items-center justify-between gap-4 mb-4">
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              সাম্প্রতিক ফর্মসমূহ
            </h3>
            <button
              type="button"
              onClick={onOpenSheets}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 inline-flex items-center gap-1"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Sheets ম্যানেজার
            </button>
          </div>

          {forms.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-8 gap-3">
              <FilePlus2 className="w-8 h-8 text-slate-300 dark:text-slate-600" />
              <div className="space-y-1">
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  এখনো কোনো ফর্ম তৈরি করা হয়নি
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  টেমপ্লেট বা ফাঁকা ফর্ম দিয়ে প্রথম ফর্মটি শুরু করুন।
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenTemplates}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium transition-colors"
              >
                টেমপ্লেট থেকে শুরু করুন
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 flex-1">
              {forms.slice(0, 5).map((form) => (
                <button
                  key={form.id}
                  type="button"
                  onClick={() => onSelectForm(form)}
                  className="w-full py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 -mx-2 px-2 rounded-xl transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: form.design?.primaryColor || '#1D6FD8' }}
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                        {form.name}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                        <span className="font-mono">/form/{form.slug}</span>
                        <span aria-hidden="true"> · </span>
                        <span className="tabular-nums">{form.fields.length}টি ফিল্ড</span>
                        <span aria-hidden="true"> · </span>
                        <span>{form.isActive ? 'সক্রিয়' : 'নিষ্ক্রিয়'}</span>
                      </p>
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Recent Orders Table */}
      <div className="bg-white dark:bg-[#0F1B2E] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
        <div className="px-5 sm:px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-4">
          <h3 className="text-base font-semibold text-slate-900 dark:text-white">
            সর্বশেষ অর্ডার ও সাবমিশন
          </h3>
          {orders.length > 0 && (
            <button
              type="button"
              onClick={onOpenOrders}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
            >
              সম্পূর্ণ তালিকা
            </button>
          )}
        </div>
        {orders.length === 0 ? (
          <div className="px-6 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
            এখনো কোনো অর্ডার বা ফর্ম সাবমিশন জমা হয়নি। ফর্ম তৈরি করে পাবলিক লিংক শেয়ার করুন।
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="text-left px-6 py-3">UID / Order ID</th>
                  <th className="text-left px-4 py-3">ফর্ম</th>
                  <th className="text-left px-4 py-3">সময়</th>
                  <th className="text-left px-4 py-3">অবস্থা</th>
                  <th className="text-left px-6 py-3">Google Sheet</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {orders.slice(0, 6).map((order) => (
                  <tr key={order.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-6 py-3 font-mono text-xs font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {order.uidValue || order.id}
                    </td>
                    <td className="px-4 py-3 text-slate-700 dark:text-slate-300 max-w-[220px] truncate">
                      {order.formTitle}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                      {order.displayDateTime}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-xs font-medium">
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
                    <td className="px-6 py-3 text-xs whitespace-nowrap text-slate-600 dark:text-slate-400">
                      {order.sheetSynced ? 'সিঙ্ক হয়েছে' : 'অপেক্ষমাণ'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
