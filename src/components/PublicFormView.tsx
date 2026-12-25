import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  FileText,
  Image as ImageIcon,
  Lock,
  Moon,
  RefreshCw,
  Sun,
  Upload,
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
import { Submit3DModal, type SubmitStage } from './Submit3DModal';
import { Upgrading3DScene } from './Upgrading3DScene';

interface PublicFormViewProps {
  slug: string;
  currentUser: User | null;
  darkMode: boolean;
  onToggleTheme: () => void;
  onSignIn: () => Promise<void>;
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
  const [copiedUid, setCopiedUid] = useState(false);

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

  const handleCopyText = async (txt: string) => {
    try {
      await navigator.clipboard.writeText(txt);
      setCopiedUid(true);
      setTimeout(() => setCopiedUid(false), 1800);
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

      // If form has no explicit auto_id field but UID config is enabled, fetch one (with static fallback)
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

      // Automatically forward submission to Google Sheets via Apps Script (short safe await)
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

      // Keep the 3D spinner popup visible briefly so the submission feedback feels crisp & smooth
      const elapsed = Date.now() - startedAt;
      if (elapsed < 1200) {
        await new Promise((resolve) => window.setTimeout(resolve, 1200 - elapsed));
      }

      setSubmittedReceipt({
        submissionId: saved.id,
        uidValue: finalUidValue || saved.id,
        dateTime: serverCheck.displayDateTime,
        message: form.design.successMessage || 'ধন্যবাদ! আপনার অর্ডারটি কনফার্মেশনের জন্য সফলভাবে গ্রহণ করা হয়েছে।',
      });
    } catch (err: any) {
      console.error('Public submission error:', err);
      const msg = String(err?.message || '').toLowerCase();
      setGlobalError(
        msg.includes('permission')
          ? 'এই ফর্মে বর্তমানে ডাটা জমা দেওয়ার অনুমতি নেই (ফর্মটি বন্ধ বা প্রাইভেট হতে পারে)।'
          : `ফর্ম জমা দিতে সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।`,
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
    setIdempotencyKey(`idk_${Date.now()}_${generateSafeSlug(10)}`);
    if (form) {
      const autoFields = form.fields.filter((f) => f.type === 'auto_id');
      for (const af of autoFields) {
        fetchUidForField(form, af);
      }
    }
  };

  const maxWidthClass =
    form?.design.layoutWidth === 'narrow'
      ? 'max-w-xl'
      : form?.design.layoutWidth === 'wide'
      ? 'max-w-4xl'
      : 'max-w-2xl';

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Minimal Form-Only Header (no admin or dashboard links) */}
      <div className="w-full px-4 sm:px-6 pt-4">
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

      <main className="flex-1 px-4 sm:px-6 py-8 sm:py-12">
        <div className={`mx-auto ${maxWidthClass}`}>
          {loading ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 space-y-4 animate-pulse">
              <div className="h-6 bg-slate-200 dark:bg-slate-800 rounded w-1/2" />
              <div className="h-4 bg-slate-200 dark:bg-slate-800 rounded w-3/4" />
              <div className="h-12 bg-slate-100 dark:bg-slate-800 rounded" />
              <div className="h-12 bg-slate-100 dark:bg-slate-800 rounded" />
            </div>
          ) : reason === 'auth_required' ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-5">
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
          ) : submittedReceipt ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div
                className="h-1.5 w-full"
                style={{ backgroundColor: form.design.primaryColor || '#0F766E' }}
              />
              <div className="p-8 sm:p-10 text-center space-y-6">
                <div className="w-14 h-14 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-8 h-8" />
                </div>
                <div className="space-y-2">
                  <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
                    সফলভাবে জমা হয়েছে!
                  </h1>
                  <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
                    {submittedReceipt.message}
                  </p>
                </div>

                <div className="max-w-sm mx-auto rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-5 space-y-2">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    আপনার ইউনিক আইডি / অর্ডার নম্বর
                  </p>
                  <div className="flex items-center justify-center gap-2">
                    <span className="text-lg font-mono font-semibold text-teal-700 dark:text-teal-300">
                      {submittedReceipt.uidValue}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopyText(submittedReceipt.uidValue)}
                      className="p-1.5 rounded-md border border-slate-200 dark:border-slate-600 text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-700"
                      title="কপি করুন"
                    >
                      {copiedUid ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums pt-1">
                    সময়: {submittedReceipt.dateTime}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleResetForAnother}
                  className="px-5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                >
                  আরেকটি ফর্ম পূরণ করুন
                </button>
              </div>
            </div>
          ) : (
            <form
              onSubmit={handleSubmit}
              noValidate
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
            >
              {(() => {
                const accent = form.design.primaryColor || '#0F766E';
                const hStyle = form.design.headerStyle || 'bar';
                const isCenter = form.design.headerAlign === 'center';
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
                      className={`p-6 sm:p-8 border-b border-slate-100 dark:border-slate-800 space-y-2.5 ${
                        isCenter ? 'text-center' : 'text-left'
                      }`}
                    >
                      {form.design.headerLogoUrl && (
                        <img
                          src={form.design.headerLogoUrl}
                          alt={form.title}
                          className={`h-14 w-auto object-contain rounded-lg ${
                            isCenter ? 'mx-auto' : ''
                          }`}
                        />
                      )}
                      <p
                        className={`text-xs font-medium ${
                          solidBg ? 'text-white/85' : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {form.design.bannerSubtitle || form.category || 'অনলাইন ফর্ম'}
                      </p>
                      <h1
                        className={`text-2xl sm:text-3xl font-bold leading-tight ${
                          solidBg ? 'text-white' : 'text-slate-900 dark:text-white'
                        }`}
                      >
                        {form.title}
                      </h1>
                      {form.description && (
                        <p
                          className={`text-sm leading-relaxed pt-1 ${
                            solidBg ? 'text-white/90' : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {form.description}
                        </p>
                      )}
                    </div>
                  </>
                );
              })()}

              <div className="p-6 sm:p-8 space-y-6">
                {globalError && (
                  <div className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 text-sm text-red-700 dark:text-red-300">
                    {globalError}
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  {form.fields.map((field) => {
                    const err = errors[field.id];
                    const val = values[field.id];
                    const isFileMeta =
                      val && typeof val === 'object' && !Array.isArray(val) && val.__kind === 'file';

                    return (
                      <div
                        key={field.id}
                        className={field.design?.width === 'full' ? 'md:col-span-2' : ''}
                      >
                        {!(field.type === 'checkbox' && (!field.options || field.options.length === 0)) && (
                          <label
                            htmlFor={field.id}
                            className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5"
                          >
                            {field.label}
                            {field.required && <span className="text-red-500 ml-1">*</span>}
                          </label>
                        )}

                        {field.type === 'auto_id' ? (
                          <div className="flex items-center gap-2">
                            <input
                              id={field.id}
                              type="text"
                              readOnly
                              value={typeof val === 'string' ? val : ''}
                              placeholder={uidLoading[field.id] ? 'তৈরি হচ্ছে...' : 'সার্ভার থেকে তৈরি হবে'}
                              className="flex-1 min-w-0 px-3.5 py-2.5 text-sm font-mono font-semibold rounded-lg border border-teal-300 dark:border-teal-700 bg-teal-50/50 dark:bg-teal-950/30 text-teal-900 dark:text-teal-200 focus:outline-none"
                            />
                            {typeof val === 'string' && val && (
                              <button
                                type="button"
                                onClick={() => handleCopyText(val)}
                                title="UID কপি করুন"
                                className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                <Copy className="w-4 h-4" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => fetchUidForField(form, field)}
                              disabled={uidLoading[field.id]}
                              title="নতুন ইউনিক আইডি নিন"
                              className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                            >
                              <RefreshCw
                                className={`w-4 h-4 ${uidLoading[field.id] ? 'animate-spin' : ''}`}
                              />
                            </button>
                          </div>
                        ) : field.type === 'confirm_id' ? (
                          <div className="space-y-1">
                            <input
                              id={field.id}
                              type="text"
                              value={typeof val === 'string' ? val : ''}
                              onChange={(e) => setFieldValue(field.id, e.target.value)}
                              placeholder={field.placeholder || 'উপরের UID পুনরায় লিখুন'}
                              className={`w-full px-3.5 py-2.5 text-sm font-mono rounded-lg border bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 ${
                                err
                                  ? 'border-red-400 focus:ring-red-500/20'
                                  : 'border-slate-200 dark:border-slate-700 focus:border-teal-600 focus:ring-teal-600/20'
                              }`}
                            />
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
                                  <p
                                    className={`text-xs font-medium ${
                                      matched
                                        ? 'text-emerald-700 dark:text-emerald-400'
                                        : 'text-amber-700 dark:text-amber-400'
                                    }`}
                                  >
                                    {matched
                                      ? 'UID সঠিকভাবে মিলেছে'
                                      : 'এখনো উপরের UID-এর সাথে মিলেনি'}
                                  </p>
                                );
                              }
                              return null;
                            })()}
                          </div>
                        ) : field.type === 'textarea' ? (
                          <textarea
                            id={field.id}
                            rows={3}
                            value={typeof val === 'string' ? val : ''}
                            onChange={(e) => setFieldValue(field.id, e.target.value)}
                            placeholder={field.placeholder}
                            className={`w-full px-3.5 py-2.5 text-sm rounded-lg border bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 ${
                              err
                                ? 'border-red-400 focus:ring-red-500/20'
                                : 'border-slate-200 dark:border-slate-700 focus:border-teal-600 focus:ring-teal-600/20'
                            }`}
                          />
                        ) : field.type === 'dropdown' ? (
                          <select
                            id={field.id}
                            value={typeof val === 'string' ? val : ''}
                            onChange={(e) => setFieldValue(field.id, e.target.value)}
                            className={`w-full px-3.5 py-2.5 text-sm rounded-lg border bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 ${
                              err
                                ? 'border-red-400 focus:ring-red-500/20'
                                : 'border-slate-200 dark:border-slate-700 focus:border-teal-600 focus:ring-teal-600/20'
                            }`}
                          >
                            <option value="">{field.placeholder || 'একটি অপশন নির্বাচন করুন'}</option>
                            {(field.options || []).map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        ) : field.type === 'radio' ? (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                            {(field.options || []).map((opt) => (
                              <label
                                key={opt}
                                className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg border cursor-pointer text-sm transition-colors ${
                                  val === opt
                                    ? 'border-teal-600 bg-teal-50/50 dark:bg-teal-950/30 text-teal-900 dark:text-teal-200'
                                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                                }`}
                              >
                                <input
                                  type="radio"
                                  name={field.id}
                                  checked={val === opt}
                                  onChange={() => setFieldValue(field.id, opt)}
                                  className="accent-teal-700"
                                />
                                <span>{opt}</span>
                              </label>
                            ))}
                          </div>
                        ) : field.type === 'checkbox' ? (
                          field.options && field.options.length > 0 ? (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                              {field.options.map((opt) => {
                                const selectedList = Array.isArray(val) ? val : [];
                                const checked = selectedList.includes(opt);
                                return (
                                  <label
                                    key={opt}
                                    className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg border cursor-pointer text-sm transition-colors ${
                                      checked
                                        ? 'border-teal-600 bg-teal-50/50 dark:bg-teal-950/30 text-teal-900 dark:text-teal-200'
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
                                      className="accent-teal-700"
                                    />
                                    <span>{opt}</span>
                                  </label>
                                );
                              })}
                            </div>
                          ) : (
                            <label className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer">
                              <input
                                id={field.id}
                                type="checkbox"
                                checked={val === true}
                                onChange={(e) => setFieldValue(field.id, e.target.checked)}
                                className="mt-0.5 w-4 h-4 accent-teal-700"
                              />
                              <span className="text-sm text-slate-700 dark:text-slate-200">
                                {field.label}
                                {field.required && <span className="text-red-500 ml-1">*</span>}
                              </span>
                            </label>
                          )
                        ) : field.type === 'file' || field.type === 'image' ? (
                          <div className="space-y-2">
                            <label
                              htmlFor={field.id}
                              className={`flex flex-col items-center justify-center gap-2 px-4 py-6 rounded-lg border border-dashed cursor-pointer transition-colors ${
                                err
                                  ? 'border-red-400 bg-red-50/40 dark:bg-red-950/20'
                                  : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/40 hover:border-teal-600'
                              }`}
                            >
                              {field.type === 'image' ? (
                                <ImageIcon className="w-6 h-6 text-slate-400" />
                              ) : (
                                <Upload className="w-6 h-6 text-slate-400" />
                              )}
                              <span className="text-sm font-medium text-slate-700 dark:text-slate-200">
                                {field.type === 'image'
                                  ? 'ছবি নির্বাচন করতে ক্লিক করুন'
                                  : 'ফাইল নির্বাচন করতে ক্লিক করুন'}
                              </span>
                              <span className="text-xs text-slate-500 dark:text-slate-400">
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
                              <div className="flex items-center justify-between gap-3 p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800">
                                <div className="flex items-center gap-2.5 min-w-0">
                                  {val.previewDataUrl ? (
                                    <img
                                      src={val.previewDataUrl}
                                      alt={val.name}
                                      className="w-10 h-10 rounded object-cover shrink-0"
                                    />
                                  ) : (
                                    <FileText className="w-5 h-5 text-teal-600 shrink-0" />
                                  )}
                                  <div className="min-w-0">
                                    <p className="text-xs font-medium text-slate-800 dark:text-slate-100 truncate">
                                      {val.name}
                                    </p>
                                    <p className="text-[11px] text-slate-500 tabular-nums">
                                      {Math.max(1, Math.round(val.size / 1024))} KB
                                    </p>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setFieldValue(field.id, null)}
                                  className="p-1 text-slate-400 hover:text-red-500"
                                  aria-label="ফাইল সরান"
                                >
                                  <X className="w-4 h-4" />
                                </button>
                              </div>
                            )}
                          </div>
                        ) : (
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
                                : field.type === 'password'
                                ? 'password'
                                : 'text'
                            }
                            value={typeof val === 'string' || typeof val === 'number' ? val : ''}
                            onChange={(e) => setFieldValue(field.id, e.target.value)}
                            placeholder={field.placeholder}
                            className={`w-full px-3.5 py-2.5 text-sm rounded-lg border bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 ${
                              err
                                ? 'border-red-400 focus:ring-red-500/20'
                                : 'border-slate-200 dark:border-slate-700 focus:border-teal-600 focus:ring-teal-600/20'
                            }`}
                          />
                        )}

                        {field.design?.helpText && !err && (
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                            {field.design.helpText}
                          </p>
                        )}
                        {err && (
                          <p className="text-xs text-red-600 dark:text-red-400 mt-1 font-medium">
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
                    style={{ backgroundColor: form.design.primaryColor || '#0F766E' }}
                    className="w-full py-3 px-6 rounded-lg text-white text-sm font-semibold transition-opacity hover:opacity-95 disabled:opacity-60"
                  >
                    {submitting ? 'যাচাই ও সংরক্ষণ হচ্ছে...' : form.design.buttonLabel || 'জমা দিন'}
                  </button>
                </div>
              </div>
            </form>
          )}
        </div>
      </main>

      <Submit3DModal open={submitting} stage={submitStage} darkMode={darkMode} />
    </div>
  );
}
