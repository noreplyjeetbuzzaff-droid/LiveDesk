import { useMemo, useState } from 'react';
import {
  Copy,
  Edit3,
  ExternalLink,
  FileSpreadsheet,
  Globe,
  Lock,
  Plus,
  Search,
  Share2,
  Trash2,
} from 'lucide-react';
import type { DynamicForm } from '../types/form';

interface FormsListViewProps {
  forms: DynamicForm[];
  orderCounts: Record<string, number>;
  onCreateNew: () => void;
  onOpenTemplates: () => void;
  onEdit: (form: DynamicForm) => void;
  onDuplicate: (form: DynamicForm) => void;
  onDelete: (form: DynamicForm) => void;
  onToggleActive: (form: DynamicForm) => void;
  onTogglePublic: (form: DynamicForm) => void;
  onShare: (form: DynamicForm) => void;
  onOpenPublic?: (slug: string) => void;
  onViewOrders: (formId: string) => void;
  onOpenSheets: (formId: string) => void;
}

export function FormsListView({
  forms,
  orderCounts,
  onCreateNew,
  onOpenTemplates,
  onEdit,
  onDuplicate,
  onDelete,
  onToggleActive,
  onTogglePublic,
  onShare,
  onViewOrders,
  onOpenSheets,
}: FormsListViewProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [filter, setFilter] = useState<'all' | 'active' | 'inactive'>('all');

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return forms.filter((f) => {
      if (filter === 'active' && !f.isActive) return false;
      if (filter === 'inactive' && f.isActive) return false;
      if (!q) return true;
      return (
        f.name.toLowerCase().includes(q) ||
        f.title.toLowerCase().includes(q) ||
        f.slug.toLowerCase().includes(q) ||
        (f.category || '').toLowerCase().includes(q)
      );
    });
  }, [forms, searchTerm, filter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 dark:text-white">সকল ফর্ম</h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            ফর্ম Edit, Duplicate, Active/Inactive, পাবলিক অ্যাক্সেস এবং ইউনিক URL এখান থেকে পরিচালনা করুন।
          </p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onOpenTemplates}
            className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            টেমপ্লেট গ্যালারি
          </button>
          <button
            type="button"
            onClick={onCreateNew}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            নতুন ফর্ম
          </button>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="ফর্মের নাম বা URL কোড দিয়ে খুঁজুন..."
            className="w-full pl-9 pr-4 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
          />
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg self-start">
          {(
            [
              { id: 'all', label: 'সব ফর্ম' },
              { id: 'active', label: 'সক্রিয়' },
              { id: 'inactive', label: 'নিষ্ক্রিয়' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                filter === tab.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Forms Grid */}
      {filtered.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-12 text-center space-y-4">
          <p className="text-base font-medium text-slate-800 dark:text-slate-200">
            {forms.length === 0
              ? 'এখনো কোনো ফর্ম তৈরি করা হয়নি'
              : 'খোঁজার শর্তে কোনো ফর্ম পাওয়া যায়নি'}
          </p>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {forms.length === 0
              ? 'নতুন ডাইনামিক ফর্ম তৈরি করুন অথবা প্রস্তুত বাংলা টেমপ্লেট থেকে শুরু করুন।'
              : 'অন্য কীওয়ার্ড বা ফিল্টার দিয়ে আবার চেষ্টা করুন।'}
          </p>
          {forms.length === 0 && (
            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={onCreateNew}
                className="px-4 py-2.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium transition-colors"
              >
                নতুন ফর্ম তৈরি করুন
              </button>
              <button
                type="button"
                onClick={onOpenTemplates}
                className="px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                টেমপ্লেট দেখুন
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
          {filtered.map((form) => {
            const count = orderCounts[form.id] ?? 0;
            return (
              <div
                key={form.id}
                className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
              >
                <div className="min-w-0 space-y-1.5">
                  <div className="flex items-center flex-wrap gap-x-2.5 gap-y-1">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: form.design?.primaryColor || '#1D6FD8' }}
                    />
                    <h3 className="text-base font-semibold text-slate-900 dark:text-white truncate">
                      {form.name}
                    </h3>
                    <span
                      className={`text-xs font-medium ${
                        form.isActive
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      · {form.isActive ? 'সক্রিয়' : 'নিষ্ক্রিয়'}
                    </span>
                    <span className="text-xs text-slate-500 dark:text-slate-400 inline-flex items-center gap-1">
                      ·{' '}
                      {form.isPublic ? (
                        <>
                          <Globe className="w-3 h-3" /> পাবলিক
                        </>
                      ) : (
                        <>
                          <Lock className="w-3 h-3" /> প্রাইভেট
                        </>
                      )}
                    </span>
                  </div>

                  <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center flex-wrap gap-x-2 gap-y-1">
                    <span className="font-mono text-teal-700 dark:text-teal-400">
                      /form/{form.slug}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{form.fields.length}টি ফিল্ড</span>
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={() => onViewOrders(form.id)}
                      className="hover:underline text-slate-700 dark:text-slate-300 font-medium tabular-nums"
                    >
                      {count}টি অর্ডার
                    </button>
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={() => onOpenSheets(form.id)}
                      className={`inline-flex items-center gap-1 hover:underline ${
                        form.sheetConfig?.connected
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      <FileSpreadsheet className="w-3 h-3" />
                      {form.sheetConfig?.connected
                        ? `Sheet: ${form.sheetConfig.sheetTitle}`
                        : 'Sheet যুক্ত নয়'}
                    </button>
                  </p>
                </div>

                {/* Actions */}
                <div className="flex items-center flex-wrap gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onToggleActive(form)}
                    className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                  >
                    {form.isActive ? 'নিষ্ক্রিয় করুন' : 'সক্রিয় করুন'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onTogglePublic(form)}
                    className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                  >
                    {form.isPublic ? 'প্রাইভেট করুন' : 'পাবলিক করুন'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onShare(form)}
                    title="লিংক শেয়ার করুন"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-teal-700 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/40 transition-colors whitespace-nowrap"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    লিংক
                  </button>
                  <a
                    href={`/form/${form.slug}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="পাবলিক ফর্ম খুলুন"
                    className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors inline-flex items-center justify-center"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                  <button
                    type="button"
                    onClick={() => onEdit(form)}
                    title="ফর্ম এডিট করুন"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white transition-colors whitespace-nowrap"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    এডিট
                  </button>
                  <button
                    type="button"
                    onClick={() => onDuplicate(form)}
                    title="ফর্ম কপি (Duplicate) করুন"
                    className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(form)}
                    title="ফর্ম মুছে ফেলুন"
                    className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
