import { ArrowRight, Layers } from 'lucide-react';
import { FORM_TEMPLATES, type FormTemplate } from '../lib/templates';

interface TemplatesViewProps {
  onUseTemplate: (template: FormTemplate) => void;
  onCreateBlank: () => void;
}

export function TemplatesView({ onUseTemplate, onCreateBlank }: TemplatesViewProps) {
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 dark:text-white">
            প্রফেশনাল ফর্ম টেমপ্লেট
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            প্রস্তুত বাংলা টেমপ্লেট বেছে নিয়ে এক ক্লিকে নতুন ফর্ম তৈরি করুন এবং প্রয়োজনমতো পরিবর্তন করুন।
          </p>
        </div>
        <button
          type="button"
          onClick={onCreateBlank}
          className="px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
        >
          ফাঁকা ফর্ম দিয়ে শুরু করুন
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
        {FORM_TEMPLATES.map((tpl) => (
          <article
            key={tpl.id}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col justify-between gap-5 hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
          >
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span>{tpl.category}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{tpl.fields.length}টি ফিল্ড</span>
              </div>

              <h3 className="text-lg font-semibold text-slate-900 dark:text-white">
                {tpl.name}
              </h3>

              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                {tpl.description}
              </p>

              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <Layers className="w-3.5 h-3.5" />
                  <span>অন্তর্ভুক্ত ফিল্ডসমূহ</span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {tpl.fields.slice(0, 6).map((f) => f.label).join(' · ')}
                  {tpl.fields.length > 6 ? ` · + আরও ${tpl.fields.length - 6}টি` : ''}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
              <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                {tpl.uidConfig.prefix}-XXXX
              </span>
              <button
                type="button"
                onClick={() => onUseTemplate(tpl)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0"
              >
                ব্যবহার করুন
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
