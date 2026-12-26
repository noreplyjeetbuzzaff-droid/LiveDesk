import React, { useCallback, useEffect, useState } from 'react';
import {
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  FileText,
  Hash,
  Image as ImageIcon,
  KeyRound,
  Lock,
  Mail,
  MapPin,
  Moon,
  Phone,
  RefreshCw,
  Search,
  ShieldCheck,
  Sun,
  Type,
  Upload,
  User as UserIcon,
  Wallet,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  callAppsScript,
  requestServerUid,
  validateSubmissionOnServer,
} from '../lib/api';
import {
  resolvePublicFormBySlug,
  savePublicSubmission,
} from '../lib/firestoreService';
import { generateSafeSlug, validateAllFormFields } from '../lib/validation';
import type {
  DynamicForm,
  FileAttachmentMeta,
  FormField,
  SubmissionFieldValue,
} from '../types/form';
import { GoogleSignInButton } from './GoogleSignInButton';
import { OrderSearchCard } from './OrderSearchCard';
import { PortalHeaderBanner } from './PortalHeaderBanner';
import { Submit3DModal, type SubmitStage } from './Submit3DModal';
import { Upgrading3DScene } from './Upgrading3DScene';

interface PublicFormViewProps {
  slug: string;
  currentUser: User | null;
  darkMode: boolean;
  onToggleTheme: () => void;
  onSignIn: () => Promise<void>;
}

function getFieldLeadingIcon(field: FormField) {
  const lbl = (field.label || '').toLowerCase();
  if (field.type === 'mobile') return Phone;
  if (field.type === 'email') return Mail;
  if (field.type === 'auto_id') return KeyRound;
  if (field.type === 'confirm_id' || field.type === 'confirm_password') return ShieldCheck;
  if (field.type === 'password') return Lock;
  if (field.type === 'date') return Calendar;
  if (field.type === 'number') {
    if (lbl.includes('টাকা') || lbl.includes('ব্যালেন্স') || lbl.includes('ফি') || lbl.includes('মূল্য') || lbl.includes('amount')) {
      return Wallet;
    }
    return Hash;
  }
  if (field.type === 'text' && (lbl.includes('নাম') || lbl.includes('name'))) return UserIcon;
  if (field.type === 'textarea' && lbl.includes('ঠিকানা')) return MapPin;
  return Type;
}

function compressImageToDataUrl(file: File, maxDim = 640, quality = 0.65): Promise<string | undefined> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(undefined);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        resolve(dataUrl.length <= 155000 ? dataUrl : undefined);
      };
      img.onerror = () => resolve(undefined);
      img.src = String(reader.result);
    };
    reader.onerror = () => resolve(undefined);
    reader.readAsDataURL(file);
  });
}

export function PublicFormView({
  slug,
  currentUser,
  darkMode,
  onToggleTheme,
  onSignIn,
}: PublicFormViewProps) {
  const [form, setForm] = useState<DynamicForm | null>(null);
  const [loading, setLoading] = useState(true);
  const [reason, setReason] = useState<'ok' | 'not_found' | 'inactive' | 'auth_required'>('ok');
  const [values, setValues] = useState<Record<string, SubmissionFieldValue>>({});
  const [uidTokens, setUidTokens] = useState<
    Record<string, { uid: string; signature: string; issuedAt: number }>
  >({});
  const [uidLoading, setUidLoading] = useState<Record<string, boolean>>({});
  const [visiblePasswords, setVisiblePasswords] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitStage, setSubmitStage] = useState<SubmitStage>('validating');
  const [idempotencyKey, setIdempotencyKey] = useState(() => `idk_${Date.now()}_${generateSafeSlug(10)}`);
  const [submittedReceipt, setSubmittedReceipt] = useState<{
    submissionId: string;
    uidValue: string;
    dateTime: string;
    message: string;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const fetchUidForField = useCallback(async (targetForm: DynamicForm, field: FormField) => {
    setUidLoading((prev) => ({ ...prev, [field.id]: true }));
    try {
      const payload = await requestServerUid({
        formId: targetForm.id,
        fieldId: field.id,
        prefix: field.autoIdPrefix || targetForm.uidConfig.prefix || 'UID',
        formatPattern: field.autoIdFormat || targetForm.uidConfig.formatPattern || '{PREFIX}-{YYYY}-{RAND6}',
        randomLength: field.autoIdLength || targetForm.uidConfig.randomLength || 6,
      });
      setValues((prev) => ({ ...prev, [field.id]: payload.uid }));
      setUidTokens((prev) => ({
        ...prev,
        [field.id]: {
          uid: payload.uid,
          signature: payload.signature,
          issuedAt: payload.issuedAt,
        },
      }));
      setErrors((prev) => {
        const next = { ...prev };
        delete next[field.id];
        return next;
      });
    } catch {
      setErrors((prev) => ({
        ...prev,
        [field.id]: 'সার্ভার থেকে ইউনিক আইডি তৈরি করা যায়নি। পুনরায় চেষ্টা করুন।',
      }));
    } finally {
      setUidLoading((prev) => ({ ...prev, [field.id]: false }));
    }
  }, []);

  const loadForm = useCallback(async () => {
    setLoading(true);
    setGlobalError(null);
    const res = await resolvePublicFormBySlug(slug);
    setForm(res.form);
    setReason(res.reason);
    setLoading(false);

    if (res.form) {
      const autoFields = res.form.fields.filter((f) => f.type === 'auto_id');
      for (const af of autoFields) {
        fetchUidForField(res.form, af);
      }
    }
  }, [slug, fetchUidForField]);

  useEffect(() => {
    loadForm();
  }, [loadForm, currentUser?.uid]);

  const setFieldValue = (fieldId: string, val: SubmissionFieldValue) => {
    setValues((prev) => ({ ...prev, [fieldId]: val }));
    setErrors((prev) => {
      if (!prev[fieldId]) return prev;
      const next = { ...prev };
      delete next[fieldId];
      return next;
    });
  };

  const handleFilePick = async (field: FormField, file: File | null) => {
    if (!file) {
      setFieldValue(field.id, null);
      return;
    }
    const maxMB = field.validation?.maxFileSizeMB || 5;
    if (file.size > maxMB * 1024 * 1024) {
      setErrors((prev) => ({
        ...prev,
        [field.id]: `ফাইলের আকার সর্বোচ্চ ${maxMB} MB হতে পারবে।`,
      }));
      return;
    }
    let previewDataUrl: string | undefined;
    if (field.type === 'image' && file.type.startsWith('image/')) {
      previewDataUrl = await compressImageToDataUrl(file);
    }
    const meta: FileAttachmentMeta = {
      __kind: 'file',
      name: file.name,
      size: file.size,
      type: file.type || 'application/octet-stream',
      ...(previewDataUrl ? { previewDataUrl } : {}),
    };
    setFieldValue(field.id, meta);
  };

  const handleCopyText = async (txt: string, key = 'receipt') => {
    try {
      await navigator.clipboard.writeText(txt);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // silent fallback
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setGlobalError(null);

    const clientErrors = validateAllFormFields(form, values);
    if (Object.keys(clientErrors).length > 0) {
      setErrors(clientErrors);
      setGlobalError('অনুগ্রহ করে লাল চিহ্নিত ফিল্ডগুলো সঠিকভাবে পূরণ করুন।');
      return;
    }

    setSubmitting(true);
    setSubmitStage('validating');
    const startedAt = Date.now();
    try {
      const serverCheck = await validateSubmissionOnServer({
        formId: form.id,
        fields: form.fields,
        values,
        uidTokens,
        idempotencyKey,
        preventDuplicates: Boolean(form.preventDuplicates),
      });

      if (!serverCheck.ok) {
        if (serverCheck.fieldErrors) setErrors(serverCheck.fieldErrors);
        setGlobalError(serverCheck.error || 'তথ্য যাচাইকরণে সমস্যা হয়েছে।');
        setSubmitting(false);
        return;
      }

      let finalUidValue = serverCheck.uidValue;
      let finalUidSignature = serverCheck.uidSignature;
      if (!finalUidValue && form.uidConfig?.enabled) {
        const autoTok = await requestServerUid({
          formId: form.id,
          fieldId: 'auto_meta',
          prefix: form.uidConfig.prefix || 'ORD',
          formatPattern: form.uidConfig.formatPattern || '{PREFIX}-{YYYY}-{RAND6}',
          randomLength: form.uidConfig.randomLength || 6,
        });
        finalUidValue = autoTok.uid;
        finalUidSignature = autoTok.signature;
      }

      setSubmitStage('saving');
      const saved = await savePublicSubmission({
        form,
        sanitizedData: serverCheck.sanitizedData,
        uidValue: finalUidValue,
        uidSignature: finalUidSignature,
        displayDateTime: serverCheck.displayDateTime,
        idempotencyKey,
        dedupeHash: serverCheck.dedupeHash,
        submittedByUid: currentUser?.uid,
      });

      setSubmitStage('syncing');
      const sheetTitle = (form.sheetConfig?.sheetTitle || form.name || 'Orders').slice(0, 80);
      await Promise.race([
        callAppsScript(
          {
            action: 'submit',
            sheetTitle,
            formTitle: form.title,
            fields: form.fields,
            submission: {
              id: saved.id,
              uidValue: finalUidValue || saved.id,
              displayDateTime: serverCheck.displayDateTime,
              status: 'pending',
              data: serverCheck.sanitizedData,
              fieldLabels: form.fields.reduce<Record<string, string>>((acc, f) => {
                acc[f.id] = f.label;
                return acc;
              }, {}),
            },
          },
          form.sheetConfig?.appsScriptUrl,
        ).catch((err) => {
          console.warn('Apps Script auto-sync skipped:', err);
        }),
        new Promise((resolve) => window.setTimeout(resolve, 4500)),
      ]);

      const elapsed = Date.now() - startedAt;
      if (elapsed < 1200) {
        await new Promise((resolve) => window.setTimeout(resolve, 1200 - elapsed));
      }

      const rawMsg = (form.design.successMessage || '').trim();
      const isLegacyCopy =
        !rawMsg ||
        rawMsg.includes('কনফার্মেশনের জন্য সফলভাবে গ্রহণ') ||
        rawMsg.includes('অর্ডারটি কনফার্মেশনের জন্য');

      setSubmittedReceipt({
        submissionId: saved.id,
        uidValue: finalUidValue || saved.id,
        dateTime: serverCheck.displayDateTime,
        message: isLegacyCopy ? 'তথ্য যাচাই চলছে, অনুগ্রহ করে অপেক্ষা করুন।' : rawMsg,
      });
    } catch (err: any) {
      console.error('Public submission error:', err);
      const msg = String(err?.message || '').toLowerCase();
      setGlobalError(
        msg.includes('permission')
          ? 'এই ফর্মে বর্তমানে ডাটা জমা দেওয়ার অনুমতি নেই (ফর্মটি বন্ধ বা প্রাইভেট হতে পারে)।'
          : 'ফর্ম জমা দিতে সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetForAnother = () => {
    setSubmittedReceipt(null);
    setValues({});
    setUidTokens({});
    setErrors({});
    setGlobalError(null);
    setVisiblePasswords({});
    setIdempotencyKey(`idk_${Date.now()}_${generateSafeSlug(10)}`);
    if (form) {
      const autoFields = form.fields.filter((f) => f.type === 'auto_id');
      for (const af of autoFields) {
        fetchUidForField(form, af);
      }
    }
  };

  // Default to the sleek portal look matching the user's reference screenshot
  const isPortal = (form?.design.headerStyle || 'portal') === 'portal';
  const accent = form?.design.primaryColor || '#1D6FD8';
  const maxWidthClass = isPortal
    ? form?.design.layoutWidth === 'wide'
      ? 'max-w-2xl'
      : 'max-w-md sm:max-w-lg'
    : form?.design.layoutWidth === 'narrow'
    ? 'max-w-xl'
    : form?.design.layoutWidth === 'wide'
    ? 'max-w-4xl'
    : 'max-w-2xl';

  const inputBaseClass = isPortal
    ? 'bg-[#1B273A] text-white placeholder:text-slate-400 border-slate-700/80 focus:border-blue-500 focus:ring-blue-500/20'
    : 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white placeholder:text-slate-400 border-slate-200 dark:border-slate-700 focus:border-blue-600 focus:ring-blue-600/20';

  const labelClass = isPortal
    ? 'block text-[13px] font-medium text-slate-100 mb-1.5'
    : 'block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5';

  const iconTintClass = isPortal ? 'text-slate-400' : 'text-slate-400 dark:text-slate-500';

  return (
    <div
      className={`min-h-screen overflow-x-hidden flex flex-col ${
        isPortal
          ? 'bg-[#081020] text-slate-100'
          : 'bg-slate-50 dark:bg-[#0B1120] text-slate-900 dark:text-slate-100'
      }`}
    >
      {/* Subtle ambient glow on portal theme */}
      {isPortal && (
        <div
          aria-hidden="true"
          style={{
            background: `radial-gradient(ellipse 65% 40% at 50% 0%, ${accent}26, transparent 70%)`,
          }}
          className="pointer-events-none fixed inset-x-0 top-0 h-80 z-0"
        />
      )}

      {/* Minimal Theme Switch only when not locked to dark portal card */}
      {!isPortal && !loading && form && (
        <div className="w-full px-4 sm:px-6 pt-4 relative z-10">
          <div className={`mx-auto ${maxWidthClass} flex items-center justify-end`}>
            <button
              type="button"
              onClick={onToggleTheme}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              {darkMode ? 'লাইট' : 'ডার্ক'}
            </button>
          </div>
        </div>
      )}

      <main className="relative z-10 flex-1 px-3 sm:px-6 py-4 sm:py-10 flex flex-col justify-start sm:justify-center">
        <div
          className={`mx-auto w-full ${
            form && reason === 'ok'
              ? 'max-w-5xl'
              : maxWidthClass
          }`}
        >
          {loading ? (
            <div className="bg-[#0F1B2E] border border-slate-800 rounded-2xl overflow-hidden shadow-2xl animate-pulse max-w-lg mx-auto">
              <div className="h-28 bg-slate-800/80" />
              <div className="p-6 space-y-4">
                <div className="h-4 bg-slate-800 rounded w-1/3" />
                <div className="h-12 bg-slate-800/80 rounded-xl" />
                <div className="h-4 bg-slate-800 rounded w-1/3" />
                <div className="h-12 bg-slate-800/80 rounded-xl" />
                <div className="h-12 bg-blue-900/50 rounded-xl mt-6" />
              </div>
            </div>
          ) : reason === 'auth_required' ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 sm:p-10 text-center space-y-5">
              <div className="w-12 h-12 rounded-full bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto">
                <Lock className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <h1 className="text-xl font-bold text-slate-900 dark:text-white">
                  এই ফর্মটি প্রাইভেট
                </h1>
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  ফর্মটি পূরণ করার জন্য অনুগ্রহ করে আপনার Google অ্যাকাউন্ট দিয়ে লগইন করুন।
                </p>
              </div>
              <GoogleSignInButton onClick={onSignIn} label="Google দিয়ে সাইন ইন করুন" />
            </div>
          ) : !form || reason === 'not_found' || reason === 'inactive' ? (
            <div className="flex flex-col items-center text-center space-y-2 py-4">
              <div className="w-full max-w-lg h-[280px] sm:h-[320px]">
                <Upgrading3DScene darkMode={darkMode} />
              </div>
              <div className="space-y-1.5 max-w-md">
                <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
                  System Upgrading
                </h1>
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  {reason === 'inactive'
                    ? 'ফর্মটি সাময়িকভাবে আপগ্রেডের জন্য বন্ধ আছে। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।'
                    : 'সিস্টেম আপগ্রেড চলছে। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।'}
                </p>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] gap-6 items-start">
              <div className={`w-full mx-auto ${maxWidthClass} lg:max-w-none`}>
                {submittedReceipt ? (
            <div
              className={`rounded-2xl overflow-hidden border shadow-2xl ${
                isPortal
                  ? 'bg-[#0F1B2E] border-slate-700/70'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
              }`}
            >
              {isPortal ? (
                <PortalHeaderBanner
                  subtitle={form.design.bannerSubtitle || form.category || 'Order Confirmation'}
                  title={form.title}
                  category={form.category}
                  primaryColor={accent}
                  logoUrl={form.design.headerLogoUrl}
                  compact
                />
              ) : (
                <div className="h-1.5 w-full" style={{ backgroundColor: accent }} />
              )}

              <div className="p-6 sm:p-10 text-center space-y-6">
                <div className="w-16 h-16 rounded-full bg-emerald-500/15 text-emerald-400 flex items-center justify-center mx-auto border border-emerald-500/30">
                  <CheckCircle2 className="w-9 h-9" />
                </div>
                <div className="space-y-1.5">
                  <h1 className={`text-2xl font-bold ${isPortal ? 'text-white' : 'text-slate-900 dark:text-white'}`}>
                    Submit Successful
                  </h1>
                  <p className={`text-[10px] max-w-md mx-auto leading-relaxed ${isPortal ? 'text-slate-300' : 'text-slate-600 dark:text-slate-400'}`}>
                    {submittedReceipt.message}
                  </p>
                </div>

                <div
                  className={`max-w-sm mx-auto rounded-xl border p-5 space-y-2 ${
                    isPortal
                      ? 'bg-[#1B273A] border-slate-700/80'
                      : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <p className={`text-xs ${isPortal ? 'text-slate-400' : 'text-slate-500 dark:text-slate-400'}`}>
                    আপনার ইউনিক আইডি / অর্ডার নম্বর
                  </p>
                  <div className="flex items-center justify-center gap-2">
                    <span className={`text-lg font-mono font-semibold ${isPortal ? 'text-emerald-400' : 'text-teal-700 dark:text-teal-300'}`}>
                      {submittedReceipt.uidValue}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopyText(submittedReceipt.uidValue, 'receipt')}
                      className={`p-1.5 rounded-lg border ${
                        isPortal
                          ? 'border-slate-600 text-slate-200 hover:bg-slate-700'
                          : 'border-slate-200 dark:border-slate-600 text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-700'
                      }`}
                      title="কপি করুন"
                    >
                      {copiedKey === 'receipt' ? (
                        <Check className="w-4 h-4 text-emerald-400" />
                      ) : (
                        <Copy className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                  <p className={`text-xs tabular-nums pt-1 ${isPortal ? 'text-slate-400' : 'text-slate-500 dark:text-slate-400'}`}>
                    সময়: {submittedReceipt.dateTime}
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      document
                        .getElementById('form-status-search')
                        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    }}
                    className={`w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl text-xs sm:text-sm font-semibold text-white transition-colors ${
                      isPortal ? 'bg-blue-600 hover:bg-blue-700' : 'bg-teal-700 hover:bg-teal-800'
                    }`}
                  >
                    <Search className="w-4 h-4" />
                    স্ট্যাটাস অনুসন্ধান
                  </button>
                  <button
                    type="button"
                    onClick={handleResetForAnother}
                    className={`w-full sm:w-auto px-5 py-2.5 rounded-xl border text-xs sm:text-sm font-medium transition-colors ${
                      isPortal
                        ? 'border-slate-600 text-slate-200 hover:bg-slate-800'
                        : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    আরেকটি ফর্ম পূরণ করুন
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <form
              onSubmit={handleSubmit}
              noValidate
              className={`rounded-2xl overflow-hidden border shadow-2xl ${
                isPortal
                  ? 'bg-[#0F1B2E] border-slate-700/70'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
              }`}
            >
              {/* Customizable Header */}
              {(() => {
                const hStyle = form.design.headerStyle || 'portal';
                const isCenter = form.design.headerAlign === 'center';
                if (hStyle === 'portal') {
                  return (
                    <PortalHeaderBanner
                      subtitle={form.design.bannerSubtitle || form.category || 'Fast Service Portal'}
                      title={form.title}
                      description={form.description}
                      category={form.category}
                      primaryColor={accent}
                      logoUrl={form.design.headerLogoUrl}
                      align={form.design.headerAlign || 'left'}
                    />
                  );
                }
                const solidBg = hStyle === 'solid';
                const softBg = hStyle === 'soft';
                return (
                  <>
                    {hStyle === 'bar' && (
                      <div className="h-1.5 w-full" style={{ backgroundColor: accent }} />
                    )}
                    <div
                      style={
                        solidBg
                          ? { backgroundColor: accent }
                          : softBg
                          ? { backgroundColor: `${accent}14` }
                          : undefined
                      }
                      className={`p-5 sm:p-7 border-b border-slate-100 dark:border-slate-800 space-y-2 ${
                        isCenter ? 'text-center' : 'text-left'
                      }`}
                    >
                      {form.design.headerLogoUrl && (
                        <img
                          src={form.design.headerLogoUrl}
                          alt={form.title}
                          className={`h-14 w-auto object-contain rounded-lg ${isCenter ? 'mx-auto' : ''}`}
                        />
                      )}
                      <p className={`text-xs font-medium ${solidBg ? 'text-white/85' : 'text-slate-500 dark:text-slate-400'}`}>
                        {form.design.bannerSubtitle || form.category || 'অনলাইন ফর্ম'}
                      </p>
                      <h1 className={`text-xl sm:text-2xl font-bold leading-tight ${solidBg ? 'text-white' : 'text-slate-900 dark:text-white'}`}>
                        {form.title}
                      </h1>
                      {form.description && (
                        <p className={`text-xs sm:text-sm leading-relaxed pt-0.5 ${solidBg ? 'text-white/90' : 'text-slate-600 dark:text-slate-400'}`}>
                          {form.description}
                        </p>
                      )}
                    </div>
                  </>
                );
              })()}

              {/* Form Body */}
              <div className="p-5 sm:p-7 space-y-5">
                {globalError && (
                  <div className="p-3.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs sm:text-sm text-rose-200 dark:text-rose-200">
                    {globalError}
                  </div>
                )}

                <div className={`grid grid-cols-1 ${isPortal ? 'sm:grid-cols-2' : 'md:grid-cols-2'} gap-4 sm:gap-5`}>
                  {form.fields.map((field) => {
                    const err = errors[field.id];
                    const val = values[field.id];
                    const isFileMeta =
                      val && typeof val === 'object' && !Array.isArray(val) && val.__kind === 'file';
                    const LeadingIcon = getFieldLeadingIcon(field);
                    const isWide = isPortal || field.design?.width === 'full';
                    const isPasswordType = field.type === 'password' || field.type === 'confirm_password';
                    const showPwd = Boolean(visiblePasswords[field.id]);

                    return (
                      <div key={field.id} className={isWide ? 'sm:col-span-2' : ''}>
                        {!(field.type === 'checkbox' && (!field.options || field.options.length === 0)) && (
                          <label htmlFor={field.id} className={labelClass}>
                            {field.label}
                            {field.required && <span className="text-rose-400 ml-1">*</span>}
                          </label>
                        )}

                        {field.type === 'auto_id' ? (
                          <div className="flex items-center gap-2">
                            <div className="relative flex-1 min-w-0">
                              <KeyRound className={`w-4 h-4 ${iconTintClass} absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none`} />
                              <input
                                id={field.id}
                                type="text"
                                readOnly
                                value={typeof val === 'string' ? val : ''}
                                placeholder={uidLoading[field.id] ? 'তৈরি হচ্ছে...' : 'সার্ভার থেকে তৈরি হবে'}
                                className={`w-full h-12 pl-10 pr-3 text-[15px] sm:text-sm font-mono font-semibold rounded-xl border focus:outline-none ${
                                  isPortal
                                    ? 'bg-[#1B273A] border-slate-700/80 text-emerald-400 placeholder:text-slate-400'
                                    : 'bg-teal-50/50 dark:bg-teal-950/30 border-teal-300 dark:border-teal-700 text-teal-900 dark:text-teal-200'
                                }`}
                              />
                            </div>
                            {typeof val === 'string' && val && (
                              <button
                                type="button"
                                onClick={() => handleCopyText(val, field.id)}
                                title="কপি করুন"
                                className={`w-11 h-12 rounded-xl border flex items-center justify-center shrink-0 transition-colors ${
                                  isPortal
                                    ? 'bg-[#1B273A] border-slate-700/80 text-slate-200 hover:bg-slate-700/70'
                                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                                }`}
                              >
                                {copiedKey === field.id ? (
                                  <Check className="w-4 h-4 text-emerald-400" />
                                ) : (
                                  <Copy className="w-4 h-4" />
                                )}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => fetchUidForField(form, field)}
                              disabled={uidLoading[field.id]}
                              title="নতুন আইডি তৈরি করুন"
                              className={`w-11 h-12 rounded-xl border flex items-center justify-center shrink-0 transition-colors disabled:opacity-50 ${
                                isPortal
                                  ? 'bg-[#1B273A] border-slate-700/80 text-slate-200 hover:bg-slate-700/70'
                                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                              }`}
                            >
                              <RefreshCw className={`w-4 h-4 ${uidLoading[field.id] ? 'animate-spin' : ''}`} />
                            </button>
                          </div>
                        ) : field.type === 'confirm_id' ? (
                          <div className="space-y-1">
                            <div className="relative">
                              <ShieldCheck className={`w-4 h-4 ${iconTintClass} absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none`} />
                              <input
                                id={field.id}
                                type="text"
                                value={typeof val === 'string' ? val : ''}
                                onChange={(e) => setFieldValue(field.id, e.target.value)}
                                placeholder={field.placeholder || 'উপরের আইডিটি পুনরায় লিখুন'}
                                className={`w-full h-12 pl-10 pr-4 text-[15px] sm:text-sm font-mono rounded-xl border focus:outline-none focus:ring-2 ${
                                  err ? 'border-rose-500 focus:ring-rose-500/20' : inputBaseClass
                                }`}
                              />
                            </div>
                            {(() => {
                              const target = field.matchFieldId
                                ? form.fields.find((f) => f.id === field.matchFieldId)
                                : form.fields.find((f) => f.type === 'auto_id');
                              const expected = target && typeof values[target.id] === 'string'
                                ? (values[target.id] as string).trim()
                                : '';
                              if (typeof val === 'string' && val.trim() && expected) {
                                const matched = val.trim() === expected;
                                return (
                                  <p className={`text-xs font-medium ${matched ? 'text-emerald-400' : 'text-amber-400'}`}>
                                    {matched ? 'আইডি সঠিকভাবে মিলেছে' : 'এখনো উপরের আইডির সাথে মিলেনি'}
                                  </p>
                                );
                              }
                              return null;
                            })()}
                          </div>
                        ) : isPasswordType ? (
                          <div className="space-y-1">
                            <div className="relative">
                              <LeadingIcon className={`w-4 h-4 ${iconTintClass} absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none`} />
                              <input
                                id={field.id}
                                type={showPwd ? 'text' : 'password'}
                                value={typeof val === 'string' ? val : ''}
                                onChange={(e) => setFieldValue(field.id, e.target.value)}
                                placeholder={
                                  field.placeholder ||
                                  (field.type === 'confirm_password'
                                    ? 'পাসওয়ার্ডটি পুনরায় লিখুন'
                                    : 'কমপক্ষে ৬ অক্ষর')
                                }
                                autoComplete="new-password"
                                className={`w-full h-12 pl-10 pr-12 text-[15px] sm:text-sm rounded-xl border focus:outline-none focus:ring-2 ${
                                  err ? 'border-rose-500 focus:ring-rose-500/20' : inputBaseClass
                                }`}
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  setVisiblePasswords((prev) => ({
                                    ...prev,
                                    [field.id]: !prev[field.id],
                                  }))
                                }
                                aria-label={showPwd ? 'পাসওয়ার্ড লুকান' : 'পাসওয়ার্ড দেখুন'}
                                className="absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-200 transition-colors"
                              >
                                {showPwd ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                              </button>
                            </div>
                            {field.type === 'confirm_password' && (() => {
                              const target = field.matchFieldId
                                ? form.fields.find((f) => f.id === field.matchFieldId)
                                : form.fields.filter((f) => f.type === 'password').slice(-1)[0];
                              const expected = target && typeof values[target.id] === 'string'
                                ? (values[target.id] as string).trim()
                                : '';
                              if (typeof val === 'string' && val.trim() && expected) {
                                const matched = val.trim() === expected;
                                return (
                                  <p className={`text-xs font-medium ${matched ? 'text-emerald-400' : 'text-amber-400'}`}>
                                    {matched ? 'পাসওয়ার্ড সঠিকভাবে মিলেছে' : 'নতুন পাসওয়ার্ডের সাথে এখনো মিলেনি'}
                                  </p>
                                );
                              }
                              return null;
                            })()}
                          </div>
                        ) : field.type === 'textarea' ? (
                          <div className="relative">
                            <LeadingIcon className={`w-4 h-4 ${iconTintClass} absolute left-3.5 top-3.5 pointer-events-none`} />
                            <textarea
                              id={field.id}
                              rows={3}
                              value={typeof val === 'string' ? val : ''}
                              onChange={(e) => setFieldValue(field.id, e.target.value)}
                              placeholder={field.placeholder}
                              className={`w-full pl-10 pr-4 py-3 text-[15px] sm:text-sm rounded-xl border focus:outline-none focus:ring-2 ${
                                err ? 'border-rose-500 focus:ring-rose-500/20' : inputBaseClass
                              }`}
                            />
                          </div>
                        ) : field.type === 'dropdown' ? (
                          <div className="relative">
                            <LeadingIcon className={`w-4 h-4 ${iconTintClass} absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none`} />
                            <select
                              id={field.id}
                              value={typeof val === 'string' ? val : ''}
                              onChange={(e) => setFieldValue(field.id, e.target.value)}
                              className={`w-full h-12 pl-10 pr-4 text-[15px] sm:text-sm rounded-xl border focus:outline-none focus:ring-2 ${
                                err ? 'border-rose-500 focus:ring-rose-500/20' : inputBaseClass
                              }`}
                            >
                              <option value="">{field.placeholder || 'একটি অপশন নির্বাচন করুন'}</option>
                              {(field.options || []).map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </select>
                          </div>
                        ) : field.type === 'radio' ? (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-0.5">
                            {(field.options || []).map((opt) => (
                              <label
                                key={opt}
                                className={`flex items-center gap-2.5 px-3.5 py-3 rounded-xl border cursor-pointer text-sm transition-colors ${
                                  val === opt
                                    ? isPortal
                                      ? 'border-blue-500 bg-blue-500/15 text-white'
                                      : 'border-teal-600 bg-teal-50/50 dark:bg-teal-950/30 text-teal-900 dark:text-teal-200'
                                    : isPortal
                                    ? 'border-slate-700/80 bg-[#1B273A] text-slate-200 hover:border-slate-600'
                                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                                }`}
                              >
                                <input
                                  type="radio"
                                  name={field.id}
                                  checked={val === opt}
                                  onChange={() => setFieldValue(field.id, opt)}
                                  className="accent-blue-500 shrink-0"
                                />
                                <span className="leading-snug">{opt}</span>
                              </label>
                            ))}
                          </div>
                        ) : field.type === 'checkbox' ? (
                          field.options && field.options.length > 0 ? (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-0.5">
                              {field.options.map((opt) => {
                                const selectedList = Array.isArray(val) ? val : [];
                                const checked = selectedList.includes(opt);
                                return (
                                  <label
                                    key={opt}
                                    className={`flex items-center gap-2.5 px-3.5 py-3 rounded-xl border cursor-pointer text-sm transition-colors ${
                                      checked
                                        ? isPortal
                                          ? 'border-blue-500 bg-blue-500/15 text-white'
                                          : 'border-teal-600 bg-teal-50/50 dark:bg-teal-950/30 text-teal-900 dark:text-teal-200'
                                        : isPortal
                                        ? 'border-slate-700/80 bg-[#1B273A] text-slate-200 hover:border-slate-600'
                                        : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                                    }`}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={(e) => {
                                        const next = e.target.checked
                                          ? [...selectedList, opt]
                                          : selectedList.filter((item) => item !== opt);
                                        setFieldValue(field.id, next);
                                      }}
                                      className="accent-blue-500 shrink-0"
                                    />
                                    <span>{opt}</span>
                                  </label>
                                );
                              })}
                            </div>
                          ) : (
                            <label
                              className={`flex items-start gap-3 p-3.5 rounded-xl border cursor-pointer ${
                                isPortal
                                  ? 'border-slate-700/80 bg-[#1B273A] text-slate-200'
                                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                              }`}
                            >
                              <input
                                id={field.id}
                                type="checkbox"
                                checked={val === true}
                                onChange={(e) => setFieldValue(field.id, e.target.checked)}
                                className="mt-0.5 w-4 h-4 accent-blue-500 shrink-0"
                              />
                              <span className="text-sm leading-snug">
                                {field.label}
                                {field.required && <span className="text-rose-400 ml-1">*</span>}
                              </span>
                            </label>
                          )
                        ) : field.type === 'file' || field.type === 'image' ? (
                          <div className="space-y-2">
                            <label
                              htmlFor={field.id}
                              className={`flex flex-col items-center justify-center gap-2 px-4 py-6 rounded-xl border border-dashed cursor-pointer transition-colors ${
                                err
                                  ? 'border-rose-500 bg-rose-500/10'
                                  : isPortal
                                  ? 'border-slate-600 bg-[#1B273A]/70 hover:border-blue-500'
                                  : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/40 hover:border-teal-600'
                              }`}
                            >
                              {field.type === 'image' ? (
                                <ImageIcon className="w-6 h-6 text-slate-400" />
                              ) : (
                                <Upload className="w-6 h-6 text-slate-400" />
                              )}
                              <span className={`text-sm font-medium text-center ${isPortal ? 'text-slate-200' : 'text-slate-700 dark:text-slate-200'}`}>
                                {field.type === 'image'
                                  ? 'ছবি নির্বাচন করতে ট্যাপ করুন'
                                  : 'ফাইল নির্বাচন করতে ট্যাপ করুন'}
                              </span>
                              <span className="text-xs text-slate-400">
                                সর্বোচ্চ আকার {field.validation?.maxFileSizeMB || 5} MB
                              </span>
                              <input
                                id={field.id}
                                type="file"
                                className="sr-only"
                                accept={field.type === 'image' ? 'image/*' : '.pdf,.doc,.docx,.txt,.png,.jpg,.jpeg'}
                                onChange={(e) => handleFilePick(field, e.target.files?.[0] || null)}
                              />
                            </label>
                            {isFileMeta && (
                              <div
                                className={`flex items-center justify-between gap-3 p-2.5 rounded-xl border ${
                                  isPortal
                                    ? 'border-slate-700 bg-[#1B273A]'
                                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800'
                                }`}
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  {val.previewDataUrl ? (
                                    <img
                                      src={val.previewDataUrl}
                                      alt={val.name}
                                      className="w-10 h-10 rounded-lg object-cover shrink-0"
                                    />
                                  ) : (
                                    <FileText className="w-5 h-5 text-blue-400 shrink-0" />
                                  )}
                                  <div className="min-w-0">
                                    <p className={`text-xs font-medium truncate ${isPortal ? 'text-white' : 'text-slate-800 dark:text-slate-100'}`}>
                                      {val.name}
                                    </p>
                                    <p className="text-[11px] text-slate-400 tabular-nums">
                                      {Math.max(1, Math.round(val.size / 1024))} KB
                                    </p>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setFieldValue(field.id, null)}
                                  className="p-1.5 text-slate-400 hover:text-rose-400"
                                  aria-label="ফাইল সরান"
                                >
                                  <X className="w-4 h-4" />
                                </button>
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="relative">
                            <LeadingIcon className={`w-4 h-4 ${iconTintClass} absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none`} />
                            <input
                              id={field.id}
                              type={
                                field.type === 'mobile'
                                  ? 'tel'
                                  : field.type === 'number'
                                  ? 'number'
                                  : field.type === 'date'
                                  ? 'date'
                                  : field.type === 'email'
                                  ? 'email'
                                  : 'text'
                              }
                              inputMode={
                                field.type === 'mobile'
                                  ? 'tel'
                                  : field.type === 'number'
                                  ? 'decimal'
                                  : undefined
                              }
                              value={typeof val === 'string' || typeof val === 'number' ? val : ''}
                              onChange={(e) => setFieldValue(field.id, e.target.value)}
                              placeholder={field.placeholder}
                              className={`w-full h-12 pl-10 pr-4 text-[15px] sm:text-sm rounded-xl border focus:outline-none focus:ring-2 ${
                                err ? 'border-rose-500 focus:ring-rose-500/20' : inputBaseClass
                              }`}
                            />
                          </div>
                        )}

                        {field.design?.helpText && !err && (
                          <p className={`text-xs mt-1.5 ${isPortal ? 'text-slate-400' : 'text-slate-500 dark:text-slate-400'}`}>
                            {field.design.helpText}
                          </p>
                        )}
                        {err && (
                          <p className="text-xs text-rose-400 mt-1.5 font-medium">
                            {err}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="pt-2">
                  <button
                    type="submit"
                    disabled={submitting}
                    style={{ backgroundColor: accent }}
                    className="w-full h-12 px-6 rounded-xl text-white text-sm font-semibold shadow-lg transition-opacity hover:opacity-95 disabled:opacity-60 inline-flex items-center justify-center gap-2"
                  >
                    <ShieldCheck className="w-4 h-4 shrink-0" />
                    {submitting ? 'অর্ডার যাচাই হচ্ছে...' : form.design.buttonLabel || 'জমা দিন'}
                  </button>
                </div>
              </div>
            </form>
                )}
              </div>

              <aside
                id="form-status-search"
                className="w-full lg:sticky lg:top-6"
              >
                <OrderSearchCard darkMode={isPortal || darkMode} compact />
              </aside>
            </div>
          )}
        </div>
      </main>

      <Submit3DModal open={submitting} stage={submitStage} darkMode={isPortal || darkMode} />
    </div>
  );
}
