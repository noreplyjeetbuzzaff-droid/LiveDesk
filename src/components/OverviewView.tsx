import { useMemo } from 'react';
import {
  ArrowRight,
  Clock,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  LayoutTemplate,
  MessageCircle,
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
  liveChatUnread?: number;
  onCreateNew: () => void;
  onOpenTemplates: () => void;
  onOpenOrders: () => void;
  onOpenSheets: () => void;
  onOpenLiveChat?: () => void;
  onSelectForm: (form: DynamicForm) => void;
}

export function OverviewView({
  forms,
  orders,
  loading,
  liveChatUnread = 0,
  onCreateNew,
  onOpenTemplates,
  onOpenOrders,
  onOpenSheets,
  onOpenLiveChat,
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
        <div className="h-16 rounded-xl bg-white dark:bg-[#0C1526] border border-slate-200 dark:border-slate-800 animate-pulse" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-28 rounded-xl bg-white dark:bg-[#0C1526] border border-slate-200 dark:border-slate-800 animate-pulse"
            />
          ))}
        </div>
        <div className="h-72 rounded-xl bg-white dark:bg-[#0C1526] border border-slate-200 dark:border-slate-800 animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Executive Flat Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
        <div className="space-y-1 min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            ড্যাশবোর্ড ওভারভিউ
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            ফর্ম পারফরম্যান্স, সাম্প্রতিক অর্ডার, লাইভ চ্যাট এবং Google Sheets সিঙ্কের সারসংক্ষেপ।
          </p>
        </div>

        <div className="flex items-center flex-wrap gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenTemplates}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0C1526] hover:bg-slate-50 dark:hover:bg-slate-800 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap"
          >
            <LayoutTemplate className="w-4 h-4 text-slate-500 dark:text-slate-400" />
            টেমপ্লেট (১০)
          </button>
          <button
            type="button"
            onClick={onCreateNew}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            নতুন ফর্ম তৈরি
          </button>
        </div>
      </div>

      {/* KPI Strip — Flat hairline cards with tabular numerals */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
        <button
          type="button"
          onClick={() => forms[0] && onSelectForm(forms[0])}
          className="text-left bg-white dark:bg-[#0C1526] border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 rounded-xl p-4 sm:p-5 transition-colors flex flex-col justify-between"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              মোট ফর্ম
            </span>
            <FileText className="w-4 h-4 text-slate-400 dark:text-slate-500 shrink-0" />
          </div>
          <p className="text-2xl sm:text-[28px] font-bold tracking-tight text-slate-900 dark:text-white mt-3 tabular-nums">
            {stats.totalForms}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 tabular-nums">
            সক্রিয় {stats.activeForms}টি
          </p>
        </button>

        <button
          type="button"
          onClick={onOpenOrders}
          className="text-left bg-white dark:bg-[#0C1526] border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 rounded-xl p-4 sm:p-5 transition-colors flex flex-col justify-between"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              মোট অর্ডার
            </span>
            <ShoppingBag className="w-4 h-4 text-slate-400 dark:text-slate-500 shrink-0" />
          </div>
          <p className="text-2xl sm:text-[28px] font-bold tracking-tight text-slate-900 dark:text-white mt-3 tabular-nums">
            {stats.totalOrders}
          </p>
          <p className="text-xs text-emerald-700 dark:text-emerald-400 mt-1.5 tabular-nums">
            অনুমোদিত {stats.approvedOrders}টি
          </p>
        </button>

        <button
          type="button"
          onClick={onOpenOrders}
          className="text-left bg-white dark:bg-[#0C1526] border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 rounded-xl p-4 sm:p-5 transition-colors flex flex-col justify-between"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              অপেক্ষমাণ অর্ডার
            </span>
            <Clock className="w-4 h-4 text-amber-500 dark:text-amber-400 shrink-0" />
          </div>
          <p className="text-2xl sm:text-[28px] font-bold tracking-tight text-amber-600 dark:text-amber-400 mt-3 tabular-nums">
            {stats.pendingOrders}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
            যাচাই প্রয়োজন
          </p>
        </button>

        <button
          type="button"
          onClick={onOpenSheets}
          className="text-left bg-white dark:bg-[#0C1526] border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 rounded-xl p-4 sm:p-5 transition-colors flex flex-col justify-between"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Sheets সংযোগ
            </span>
            <FileSpreadsheet className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />
          </div>
          <p className="text-2xl sm:text-[28px] font-bold tracking-tight text-slate-900 dark:text-white mt-3 tabular-nums">
            {stats.connectedSheets}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 tabular-nums">
            অসিঙ্কড {stats.unsyncedOrders}টি
          </p>
        </button>
      </div>

      {/* Slim Quick Actions Row */}
      <div className="bg-white dark:bg-[#0C1526] border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
          দ্রুত অ্যাক্সেস
        </span>
        <div className="flex flex-wrap items-center gap-2">
          {onOpenLiveChat && (
            <button
              type="button"
              onClick={onOpenLiveChat}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap"
            >
              <MessageCircle className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
              লাইভ চ্যাট
              {liveChatUnread > 0 && (
                <span className="text-indigo-600 dark:text-indigo-400 font-bold tabular-nums">
                  ({liveChatUnread})
                </span>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={onOpenOrders}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap"
          >
            <ShoppingBag className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
            অর্ডার ব্যবস্থাপনা
          </button>
          <button
            type="button"
            onClick={onOpenSheets}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
            Google Sheets সিঙ্ক
          </button>
        </div>
      </div>

      {/* Main Split: 7-Day Trend + Recent Forms */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-stretch">
        <div className="lg:col-span-7 bg-white dark:bg-[#0C1526] border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col">
          <div className="flex items-center justify-between gap-4 mb-5">
            <div>
              <h2 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-white">
                গত ৭ দিনের অর্ডার প্রবাহ
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                সকল ফর্মে প্রাপ্ত দৈনিক সাবমিশনের সংখ্যা
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenOrders}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 inline-flex items-center gap-1"
            >
              সব দেখুন
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="flex-1 min-h-[240px]">
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={chartData} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.16)" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: '#64748b', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: '#64748b', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: 'rgba(37,99,235,0.06)' }}
                  contentStyle={{
                    borderRadius: 8,
                    border: '1px solid rgba(148,163,184,0.25)',
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="count" name="সাবমিশন" fill="#2563EB" radius={[4, 4, 0, 0]} maxBarSize={38} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-5 bg-white dark:bg-[#0C1526] border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col">
          <div className="flex items-center justify-between gap-4 mb-4">
            <h2 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-white">
              সাম্প্রতিক ফর্মসমূহ
            </h2>
            <button
              type="button"
              onClick={onOpenSheets}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
            >
              Sheets ম্যানেজার
            </button>
          </div>

          {forms.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-8 gap-3">
              <FilePlus2 className="w-7 h-7 text-slate-300 dark:text-slate-600" />
              <div className="space-y-1">
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  এখনো কোনো ফর্ম তৈরি করা হয়নি
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  টেমপ্লেট বা ফাঁকা ফর্ম দিয়ে শুরু করুন।
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenTemplates}
                className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-blue-600 text-white text-xs font-semibold transition-colors"
              >
                টেমপ্লেট থেকে শুরু করুন
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80 flex-1">
              {forms.slice(0, 5).map((form) => (
                <button
                  key={form.id}
                  type="button"
                  onClick={() => onSelectForm(form)}
                  className="w-full py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 -mx-2 px-2 rounded-lg transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: form.design?.primaryColor || '#2563EB' }}
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                        {form.name}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                        <span className="font-mono">/form/{form.slug}</span>
                        <span aria-hidden="true"> · </span>
                        <span className="tabular-nums">{form.fields.length}টি ফিল্ড</span>
                        <span aria-hidden="true"> · </span>
                        <span className={form.isActive ? 'text-emerald-600 dark:text-emerald-400' : ''}>
                          {form.isActive ? 'সক্রিয়' : 'নিষ্ক্রিয়'}
                        </span>
                      </p>
                    </div>
                  </div>
                  <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Recent Orders Table — Zero-pill clean tabular presentation */}
      <div className="bg-white dark:bg-[#0C1526] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-4">
          <h2 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-white">
            সর্বশেষ অর্ডার ও সাবমিশন
          </h2>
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
            এখনো কোনো অর্ডার বা ফর্ম সাবমিশন জমা হয়নি।
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  <th className="text-left px-5 py-3">UID / Order ID</th>
                  <th className="text-left px-4 py-3">ফর্ম</th>
                  <th className="text-left px-4 py-3">সময়</th>
                  <th className="text-left px-4 py-3">অবস্থা</th>
                  <th className="text-left px-5 py-3">Google Sheet</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {orders.slice(0, 6).map((order) => (
                  <tr key={order.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/30 transition-colors">
                    <td className="px-5 py-3 font-mono text-xs font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {order.uidValue || order.id}
                    </td>
                    <td className="px-4 py-3 text-slate-700 dark:text-slate-300 max-w-[240px] truncate">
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
                    <td className="px-5 py-3 text-xs whitespace-nowrap text-slate-500 dark:text-slate-400">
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
