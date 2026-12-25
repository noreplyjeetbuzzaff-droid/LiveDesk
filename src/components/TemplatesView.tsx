import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Calendar,
  Check,
  Copy,
  Eye,
  EyeOff,
  Hash,
  KeyRound,
  Layers,
  Lock,
  Mail,
  MapPin,
  Phone,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Type,
  Upload,
  Wallet,
  X,
} from 'lucide-react';
import { FIELD_TYPE_LABEL_MAP, FORM_TEMPLATES, type FormTemplate } from '../lib/templates';
import type { FormField } from '../types/form';
import { PortalHeaderBanner } from './PortalHeaderBanner';

interface TemplatesViewProps {
  onUseTemplate: (template: FormTemplate) => void;
  onCreateBlank: () => void;
}

function getPreviewLeadingIcon(field: FormField) {
  const lbl = (field.label || '').toLowerCase();
  if (field.type === 'mobile') return Phone;
  if (field.type === 'email') return Mail;
  if (field.type === 'auto_id') return KeyRound;
  if (field.type === 'confirm_id' || field.type === 'confirm_password') return ShieldCheck;
  if (field.type === 'password') return Lock;
  if (field.type === 'date') return Calendar;
  if (field.type === 'number') {
    if (lbl.includes('টাকা') || lbl.includes('ব্যালেন্স') || lbl.includes('ফি') || lbl.includes('মূল্য')) {
      return Wallet;
    }
    return Hash;
  }
  if (field.type === 'textarea' && lbl.includes('ঠিকানা')) return MapPin;
  return Type;
}

function PreviewFieldMock({ field }: { field: FormField }) {
  const Icon = getPreviewLeadingIcon(field);
  const typeLabel = FIELD_TYPE_LABEL_MAP[field.type] || field.type;
  const isPwd = field.type === 'password' || field.type === 'confirm_password';

  return (
    <div className={field.design?.width === 'full' ? 'sm:col-span-2' : ''}>
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <span className="text-xs font-medium text-slate-200">
          {field.label}
          {field.required && <span className="text-rose-400 ml-1">*</span>}
        </span>
        <span className="text-[10px] font-medium text-slate-400 shrink-0">
          {typeLabel}
        </span>
      </div>

      {field.type === 'auto_id' ? (
        <div className="flex items-center gap-2">
          <div className="flex-1 min-w-0 h-11 rounded-xl border border-slate-700/80 bg-[#1B273A] px-3 flex items-center gap-2.5">
            <KeyRound className="w-4 h-4 text-slate-400 shrink-0" />
            <span className="text-xs font-mono font-semibold text-emerald-400 truncate">
              {field.autoIdPrefix || 'ORD'}-2026-PPPKU2
            </span>
          </div>
          <span className="w-10 h-11 rounded-xl border border-slate-700/80 bg-[#1B273A] flex items-center justify-center text-slate-300 shrink-0">
            <Copy className="w-4 h-4" />
          </span>
          <span className="w-10 h-11 rounded-xl border border-slate-700/80 bg-[#1B273A] flex items-center justify-center text-slate-300 shrink-0">
            <RefreshCw className="w-4 h-4" />
          </span>
        </div>
      ) : field.type === 'textarea' ? (
        <div className="min-h-[68px] rounded-xl border border-slate-700/80 bg-[#1B273A] px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-slate-400">
          <Icon className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" />
          <span>{field.placeholder || 'বিস্তারিত লিখুন...'}</span>
        </div>
      ) : field.type === 'radio' || (field.type === 'checkbox' && field.options && field.options.length > 0) ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-0.5">
          {(field.options || []).map((opt) => (
            <span
              key={opt}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-700/80 bg-[#1B273A] px-3 py-2 text-xs text-slate-200"
            >
              <span
                className={`w-3.5 h-3.5 border border-slate-500 shrink-0 ${
                  field.type === 'radio' ? 'rounded-full' : 'rounded-sm'
                }`}
              />
              <span className="truncate">{opt}</span>
            </span>
          ))}
        </div>
      ) : field.type === 'checkbox' ? (
        <div className="flex items-center gap-2.5 rounded-xl border border-slate-700/80 bg-[#1B273A] px-3.5 py-2.5 text-xs text-slate-200">
          <Check className="w-4 h-4 text-slate-400 shrink-0" />
          <span>{field.label}</span>
        </div>
      ) : field.type === 'file' || field.type === 'image' ? (
        <div className="rounded-xl border border-dashed border-slate-600 bg-[#1B273A]/70 px-3 py-3.5 flex items-center justify-center gap-2 text-xs text-slate-300">
          <Upload className="w-4 h-4 text-slate-400" />
          <span>{field.type === 'image' ? 'ছবি / স্ক্রিনশট আপলোড (JPG/PNG)' : 'ডকুমেন্ট আপলোড (PDF/DOC)'}</span>
        </div>
      ) : (
        <div className="h-11 rounded-xl border border-slate-700/80 bg-[#1B273A] px-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <Icon className="w-4 h-4 text-slate-400 shrink-0" />
            <span className="text-xs text-slate-400 truncate">
              {field.placeholder || (field.type === 'dropdown' ? 'একটি অপশন নির্বাচন করুন' : field.label)}
            </span>
          </div>
          {isPwd && <EyeOff className="w-4 h-4 text-slate-400 shrink-0" />}
        </div>
      )}

      {field.type === 'dropdown' && field.options && field.options.length > 0 && (
        <p className="text-[11px] text-slate-400 mt-1 truncate">
          অপশন: {field.options.join(', ')}
        </p>
      )}
      {field.design?.helpText && (
        <p className="text-[11px] text-slate-400 mt-1">{field.design.helpText}</p>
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
            প্রতিটি টেমপ্লেট আধুনিক মোবাইল-ফ্রেন্ডলি পোর্টাল ডিজাইনে সাজানো। পরিদর্শন করে এক ক্লিকে ফর্ম তৈরি করুন।
          </p>
        </div>
        <button
          type="button"
          onClick={onCreateBlank}
          className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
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
              className={`px-3.5 py-1.5 rounded-xl text-xs font-medium border transition-colors whitespace-nowrap ${
                active
                  ? 'bg-blue-600 border-blue-600 text-white shadow-sm'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              {cat} ({count})
            </button>
          );
        })}
      </div>

      {/* Template Grid using Portal Card Preview */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
        {filteredTemplates.map((tpl) => (
          <article
            key={tpl.id}
            className="bg-[#0F1B2E] border border-slate-700/70 rounded-2xl overflow-hidden flex flex-col justify-between shadow-sm hover:border-blue-500/60 transition-colors"
          >
            <div>
              <PortalHeaderBanner
                subtitle={tpl.category}
                title={tpl.name}
                category={tpl.category}
                primaryColor={tpl.primaryColor}
                compact
              />

              <div className="p-5 space-y-3.5">
                <p className="text-xs text-slate-300 leading-relaxed min-h-[36px]">
                  {tpl.description}
                </p>

                {/* Mini Field Preview Strips matching the portal screenshot */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span className="inline-flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5" />
                      অন্তর্ভুক্ত ফিল্ড ({tpl.fields.length}টি)
                    </span>
                    <span className="font-mono text-emerald-400">{tpl.uidConfig.prefix}-XXXX</span>
                  </div>
                  <div className="space-y-1.5">
                    {tpl.fields.slice(0, 3).map((f) => {
                      const FIcon = getPreviewLeadingIcon(f);
                      return (
                        <div
                          key={f.id}
                          className="h-9 rounded-lg border border-slate-700/70 bg-[#1B273A] px-2.5 flex items-center justify-between gap-2"
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <FIcon className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span
                              className={`text-[11px] truncate ${
                                f.type === 'auto_id' ? 'font-mono text-emerald-400' : 'text-slate-300'
                              }`}
                            >
                              {f.label}
                            </span>
                          </span>
                          {(f.type === 'password' || f.type === 'confirm_password') && (
                            <EyeOff className="w-3 h-3 text-slate-500 shrink-0" />
                          )}
                        </div>
                      );
                    })}
                    {tpl.fields.length > 3 && (
                      <p className="text-[11px] text-slate-400 pl-1">
                        + আরও {tpl.fields.length - 3}টি ফিল্ড রয়েছে
                      </p>
                    )}
                  </div>
                </div>
              </div>
            </div>

            <div className="px-5 py-3.5 bg-[#0A1322] border-t border-slate-800/80 flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPreviewTemplate(tpl)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl border border-slate-700 bg-[#152238] hover:bg-[#1D2D48] text-slate-200 text-xs font-medium transition-colors whitespace-nowrap"
              >
                <Eye className="w-3.5 h-3.5" />
                পরিদর্শন করুন
              </button>
              <button
                type="button"
                onClick={() => onUseTemplate(tpl)}
                style={{ backgroundColor: tpl.primaryColor }}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl hover:opacity-95 text-white text-xs font-semibold transition-opacity whitespace-nowrap"
              >
                ব্যবহার করুন
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </article>
        ))}
      </div>

      {/* Live Dark-Navy Mobile Portal Inspection Modal */}
      {previewTemplate && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="template-preview-title"
          onClick={() => setPreviewTemplate(null)}
        >
          <div
            className="w-full max-w-lg max-h-[92vh] flex flex-col bg-[#081020] border border-slate-700/80 rounded-2xl shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Top Bar */}
            <div className="px-5 py-3.5 border-b border-slate-800 bg-[#0C1628] flex items-center justify-between gap-4 shrink-0">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[11px] text-blue-400">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>মোবাইল পোর্টাল প্রিভিউ</span>
                </div>
                <h3 id="template-preview-title" className="text-sm font-bold text-white truncate">
                  {previewTemplate.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewTemplate(null)}
                className="p-2 rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white shrink-0"
                aria-label="বন্ধ করুন"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Portal Card Preview */}
            <div className="p-4 overflow-y-auto flex-1">
              <div className="rounded-2xl border border-slate-700/70 bg-[#0F1B2E] overflow-hidden shadow-xl">
                <PortalHeaderBanner
                  subtitle={previewTemplate.bannerSubtitle}
                  title={previewTemplate.name}
                  category={previewTemplate.category}
                  primaryColor={previewTemplate.primaryColor}
                />

                <div className="p-5 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {previewTemplate.fields.map((field) => (
                      <PreviewFieldMock key={field.id} field={field} />
                    ))}
                  </div>

                  <div className="pt-2">
                    <div
                      style={{ backgroundColor: previewTemplate.primaryColor }}
                      className="w-full h-12 rounded-xl flex items-center justify-center gap-2 text-white text-sm font-semibold shadow-lg"
                    >
                      <ShieldCheck className="w-4 h-4" />
                      {previewTemplate.buttonLabel}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="px-5 py-3.5 border-t border-slate-800 bg-[#0C1628] flex items-center justify-between gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setPreviewTemplate(null)}
                className="px-4 py-2 rounded-xl border border-slate-700 text-xs font-medium text-slate-200 hover:bg-slate-800"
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
                style={{ backgroundColor: previewTemplate.primaryColor }}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl hover:opacity-95 text-white text-xs font-semibold transition-opacity"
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
