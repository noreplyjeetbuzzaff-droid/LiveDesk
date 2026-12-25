import { useMemo } from 'react';
import {
  ArrowRight,
  FilePlus2,
  FileSpreadsheet,
  LayoutTemplate,
  Plus,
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
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 dark:text-white">
            ড্যাশবোর্ড ওভারভিউ
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            আপনার সকল ফর্ম, অর্ডার সাবমিশন এবং Google Sheets সিঙ্কের সাম্প্রতিক সারসংক্ষেপ।
          </p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onOpenTemplates}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            <LayoutTemplate className="w-4 h-4" />
            টেমপ্লেট
          </button>
          <button
            type="button"
            onClick={onCreateNew}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            নতুন ফর্ম তৈরি
          </button>
        </div>
      </div>

      {/* KPI Strip — flat single-elevation hairline blocks */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">মোট ফর্ম</p>
          <p className="text-3xl font-bold text-slate-900 dark:text-white mt-1.5 tabular-nums">
            {stats.totalForms}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">
            সক্রিয়: <span className="tabular-nums font-medium text-slate-700 dark:text-slate-200">{stats.activeForms}</span>
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">মোট অর্ডার ও সাবমিশন</p>
          <p className="text-3xl font-bold text-slate-900 dark:text-white mt-1.5 tabular-nums">
            {stats.totalOrders}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">
            অনুমোদিত: <span className="tabular-nums font-medium text-emerald-700 dark:text-emerald-400">{stats.approvedOrders}</span>
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">অপেক্ষমাণ অর্ডার</p>
          <p className="text-3xl font-bold text-amber-600 dark:text-amber-400 mt-1.5 tabular-nums">
            {stats.pendingOrders}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">
            যাচাই প্রয়োজন
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Google Sheets সংযোগ</p>
          <p className="text-3xl font-bold text-teal-700 dark:text-teal-400 mt-1.5 tabular-nums">
            {stats.connectedSheets}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">
            অসিঙ্কড: <span className="tabular-nums font-medium text-slate-700 dark:text-slate-200">{stats.unsyncedOrders}</span>
          </p>
        </div>
      </div>

      {/* Main Split: Chart + Active Forms */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col">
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
              className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap shrink-0 inline-flex items-center gap-1"
            >
              সব অর্ডার দেখুন
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="flex-1 min-h-[240px]">
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={chartData} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" vertical={false} />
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
                  cursor={{ fill: 'rgba(13,148,136,0.08)' }}
                  contentStyle={{
                    borderRadius: 8,
                    border: '1px solid #e2e8f0',
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="count" name="সাবমিশন" fill="#0f766e" radius={[4, 4, 0, 0]} maxBarSize={42} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col">
          <div className="flex items-center justify-between gap-4 mb-4">
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              সাম্প্রতিক ফর্মসমূহ
            </h3>
            <button
              type="button"
              onClick={onOpenSheets}
              className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap shrink-0 inline-flex items-center gap-1"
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
                className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium transition-colors"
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
                  className="w-full py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 -mx-2 px-2 rounded-lg transition-colors"
                >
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
                  <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Recent Orders Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-4">
          <h3 className="text-base font-semibold text-slate-900 dark:text-white">
            সর্বশেষ অর্ডার ও সাবমিশন
          </h3>
          {orders.length > 0 && (
            <button
              type="button"
              onClick={onOpenOrders}
              className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap shrink-0"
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
