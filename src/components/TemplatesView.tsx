import { useMemo, useState } from 'react';
import { ArrowRight, Check, Eye, Layers, Sparkles, X } from 'lucide-react';
import { FIELD_TYPE_LABEL_MAP, FORM_TEMPLATES, type FormTemplate } from '../lib/templates';
import type { FormField } from '../types/form';

interface TemplatesViewProps {
  onUseTemplate: (template: FormTemplate) => void;
  onCreateBlank: () => void;
}

function PreviewFieldMock({ field }: { field: FormField }) {
  const typeLabel = FIELD_TYPE_LABEL_MAP[field.type] || field.type;
  return (
    <div className={field.design?.width === 'full' ? 'sm:col-span-2' : ''}>
      <div className="flex items-center justify-between gap-2 mb-1">
        <span className="text-xs font-medium text-slate-800 dark:text-slate-200">
          {field.label}
          {field.required && <span className="text-rose-500 ml-0.5">*</span>}
        </span>
        <span className="text-[10px] font-medium text-slate-400 dark:text-slate-500 shrink-0">
          {typeLabel}
        </span>
      </div>

      {field.type === 'textarea' ? (
        <div className="min-h-[60px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-400">
          {field.placeholder || 'বিস্তারিত লিখুন...'}
        </div>
      ) : field.type === 'radio' || (field.type === 'checkbox' && field.options && field.options.length > 0) ? (
        <div className="flex flex-wrap gap-2 pt-0.5">
          {(field.options || []).map((opt) => (
            <span
              key={opt}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-600 dark:text-slate-300"
            >
              <span
                className={`w-3 h-3 border border-slate-400 dark:border-slate-600 shrink-0 ${
                  field.type === 'radio' ? 'rounded-full' : 'rounded-sm'
                }`}
              />
              {opt}
            </span>
          ))}
        </div>
      ) : field.type === 'checkbox' ? (
        <div className="flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-600 dark:text-slate-300">
          <Check className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <span>{field.label}</span>
        </div>
      ) : field.type === 'file' || field.type === 'image' ? (
        <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-3 text-center text-xs text-slate-500 dark:text-slate-400">
          {field.type === 'image' ? 'ছবি / স্ক্রিনশট আপলোড বক্স (JPG/PNG)' : 'ডকুমেন্ট আপলোড বক্স (PDF/DOC)'}
        </div>
      ) : (
        <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-400 truncate">
          {field.type === 'auto_id'
            ? `${field.autoIdFormat || `${field.autoIdPrefix || 'ID'}-XXXX`} (স্বয়ংক্রিয় তৈরি হবে)`
            : field.type === 'password'
              ? '•••••••• (অ্যাডমিন যাচাইয়ের জন্য সুরক্ষিত)'
              : field.placeholder || (field.type === 'dropdown' ? 'তালিকা থেকে বাছাই করুন ▾' : 'ইনপুট ফিল্ড')}
        </div>
      )}

      {field.type === 'dropdown' && field.options && field.options.length > 0 && (
        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 truncate">
          অপশন: {field.options.join(', ')}
        </p>
      )}
      {field.design?.helpText && (
        <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">{field.design.helpText}</p>
      )}
    </div>
  );
}

export function TemplatesView({ onUseTemplate, onCreateBlank }: TemplatesViewProps) {
  const [selectedCategory, setSelectedCategory] = useState<string>('সব');
  const [previewTemplate, setPreviewTemplate] = useState<FormTemplate | null>(null);

  const categories = useMemo(() => {
    const unique = Array.from(new Set(FORM_TEMPLATES.map((t) => t.category)));
    return ['সব', ...unique];
  }, []);

  const filteredTemplates = useMemo(() => {
    if (selectedCategory === 'সব') return FORM_TEMPLATES;
    return FORM_TEMPLATES.filter((t) => t.category === selectedCategory);
  }, [selectedCategory]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-2xl font-bold text-slate-900 dark:text-white">
            প্রফেশনাল ফর্ম টেমপ্লেট ({FORM_TEMPLATES.length}টি)
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            যেকোনো টেমপ্লেট আগে পরিদর্শন করুন, তারপর এক ক্লিকে নতুন ফর্ম তৈরি করে হেডার ও ফিল্ড নিজের মতো পরিবর্তন করুন।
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

      {/* Category Filter */}
      <div className="flex items-center flex-wrap gap-2">
        {categories.map((cat) => {
          const active = selectedCategory === cat;
          const count = cat === 'সব' ? FORM_TEMPLATES.length : FORM_TEMPLATES.filter((t) => t.category === cat).length;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                active
                  ? 'bg-teal-700 border-teal-700 text-white'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              {cat} ({count})
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
        {filteredTemplates.map((tpl) => (
          <article
            key={tpl.id}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col justify-between hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
          >
            <div>
              <div className="h-1.5 w-full" style={{ backgroundColor: tpl.primaryColor }} />
              <div className="p-6 space-y-3">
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
            </div>

            <div className="px-6 py-4 bg-slate-50/70 dark:bg-slate-950/50 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
              <span className="text-xs font-mono text-slate-500 dark:text-slate-400 shrink-0">
                {tpl.uidConfig.prefix}-XXXX
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPreviewTemplate(tpl)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium transition-colors whitespace-nowrap"
                >
                  <Eye className="w-3.5 h-3.5" />
                  পরিদর্শন করুন
                </button>
                <button
                  type="button"
                  onClick={() => onUseTemplate(tpl)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium transition-colors whitespace-nowrap"
                >
                  ব্যবহার করুন
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </article>
        ))}
      </div>

      {/* Live Template Inspection Modal */}
      {previewTemplate && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="template-preview-title"
          onClick={() => setPreviewTemplate(null)}
        >
          <div
            className="w-full max-w-2xl max-h-[90vh] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Top Bar */}
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <Sparkles className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                  <span>টেমপ্লেট পরিদর্শন</span>
                  <span>·</span>
                  <span>{previewTemplate.category}</span>
                </div>
                <h3 id="template-preview-title" className="text-lg font-bold text-slate-900 dark:text-white truncate mt-0.5">
                  {previewTemplate.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewTemplate(null)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
                aria-label="বন্ধ করুন"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Preview Body */}
            <div className="p-6 overflow-y-auto space-y-5 flex-1">
              {/* Mock Form Header */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-white dark:bg-slate-950">
                <div className="h-2 w-full" style={{ backgroundColor: previewTemplate.primaryColor }} />
                <div className="p-5 space-y-1.5">
                  <p className="text-xs font-medium" style={{ color: previewTemplate.primaryColor }}>
                    {previewTemplate.bannerSubtitle}
                  </p>
                  <h4 className="text-xl font-bold text-slate-900 dark:text-white">
                    {previewTemplate.name}
                  </h4>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {previewTemplate.description}
                  </p>
                </div>
              </div>

              {/* Meta Bar */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">UID ফরম্যাট</span>
                  <span className="font-mono font-medium text-slate-800 dark:text-slate-200">
                    {previewTemplate.uidConfig.formatPattern}
                  </span>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">মোট ফিল্ড</span>
                  <span className="font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                    {previewTemplate.fields.length}টি
                  </span>
                </div>
              </div>

              {/* Fields Layout */}
              <div className="space-y-3">
                <h5 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  ফর্মের ফিল্ড লেআউট
                </h5>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {previewTemplate.fields.map((field) => (
                    <PreviewFieldMock key={field.id} field={field} />
                  ))}
                </div>
              </div>

              {/* Submit Button & Success Message Preview */}
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs text-slate-500 dark:text-slate-400">সাবমিট বাটনের লেখা:</span>
                  <span
                    className="px-4 py-1.5 rounded-lg text-xs font-medium text-white"
                    style={{ backgroundColor: previewTemplate.primaryColor }}
                  >
                    {previewTemplate.buttonLabel}
                  </span>
                </div>
                <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 px-3.5 py-2.5 text-xs text-emerald-800 dark:text-emerald-300">
                  <strong>সফল বার্তা:</strong> {previewTemplate.successMessage}
                </div>
              </div>
            </div>

            {/* Modal Footer Actions */}
            <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex items-center justify-end gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setPreviewTemplate(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                বন্ধ করুন
              </button>
              <button
                type="button"
                onClick={() => {
                  const chosen = previewTemplate;
                  setPreviewTemplate(null);
                  onUseTemplate(chosen);
                }}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium transition-colors"
              >
                এই টেমপ্লেট ব্যবহার করুন
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
