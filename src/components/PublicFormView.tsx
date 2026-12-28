import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  FileText,
  Image as ImageIcon,
  Lock,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  callAppsScript,
  requestServerUid,
  triggerTelegramOrderAlert,
  uploadImageToGoogleDrive,
  validateSubmissionOnServer,
} from '../lib/api';
import {
  lookupOrderStatusByUid,
  resolvePublicFormBySlug,
  savePublicSubmission,
} from '../lib/firestoreService';
import { generateSafeSlug, validateAllFormFields } from '../lib/validation';
import type {
  DynamicForm,
  FileAttachmentMeta,
  FormField,
  SubmissionFieldValue,
  SubmissionStatus,
} from '../types/form';
import { CustomerCareChatView } from './CustomerCareChatView';
import { GoogleSignInButton } from './GoogleSignInButton';
import { OrderSearchCard } from './OrderSearchCard';
import { PortalHeaderBanner } from './PortalHeaderBanner';
import { Submit3DModal, type SubmitStage } from './Submit3DModal';
import { Upgrading3DScene } from './Upgrading3DScene';
import { VerificationProgressBar } from './VerificationProgressBar';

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
    status: SubmissionStatus;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Periodically check admin verification status every 20s while still pending
  useEffect(() => {
    if (!submittedReceipt || submittedReceipt.status !== 'pending') return;
    let alive = true;
    const checkStatus = async () => {
      try {
        const info = await lookupOrderStatusByUid(submittedReceipt.uidValue);
        if (alive && info && info.status !== submittedReceipt.status) {
          setSubmittedReceipt((prev) => (prev ? { ...prev, status: info.status } : prev));
        }
      } catch {
        // non-fatal status check
      }
    };
    const timer = window.setInterval(checkStatus, 20000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [submittedReceipt]);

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

  // Lock form scale against pinch/multi-touch/ctrl-wheel zoom on mobile while keeping vertical scroll smooth
  useEffect(() => {
    const preventPinch = (e: Event) => {
      e.preventDefault();
    };
    const preventMultiTouchZoom = (e: TouchEvent) => {
      if (e.touches.length > 1) {
        e.preventDefault();
      }
    };
    const preventCtrlWheelZoom = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
      }
    };
    document.addEventListener('gesturestart', preventPinch, { passive: false });
    document.addEventListener('gesturechange', preventPinch, { passive: false });
    document.addEventListener('gestureend', preventPinch, { passive: false });
    document.addEventListener('touchmove', preventMultiTouchZoom, { passive: false });
    document.addEventListener('wheel', preventCtrlWheelZoom, { passive: false });
    return () => {
      document.removeEventListener('gesturestart', preventPinch);
      document.removeEventListener('gesturechange', preventPinch);
      document.removeEventListener('gestureend', preventPinch);
      document.removeEventListener('touchmove', preventMultiTouchZoom);
      document.removeEventListener('wheel', preventCtrlWheelZoom);
    };
  }, []);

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
      const enrichedData: Record<string, any> = { ...serverCheck.sanitizedData };
      await Promise.allSettled(
        form.fields
          .filter((f) => f.type === 'image' || f.type === 'file')
          .map(async (f) => {
            const val = enrichedData[f.id];
            if (
              val &&
              typeof val === 'object' &&
              val.__kind === 'file' &&
              typeof val.previewDataUrl === 'string' &&
              val.previewDataUrl.startsWith('data:image/') &&
              !val.driveUrl
            ) {
              const up = await uploadImageToGoogleDrive({
                dataUrl: val.previewDataUrl,
                fileName: `${form.slug || 'form'}_${f.id}_${val.name || 'image.jpg'}`,
                mimeType: val.type || 'image/jpeg',
                folderName: 'FormFlow Images',
                appsScriptUrl: form.sheetConfig?.appsScriptUrl,
              });
              if (up.ok && up.url) {
                enrichedData[f.id] = {
                  ...val,
                  driveUrl: up.url,
                  ...(up.fileId ? { driveFileId: up.fileId } : {}),
                };
              }
            }
          }),
      );

      const saved = await savePublicSubmission({
        form,
        sanitizedData: enrichedData,
        uidValue: finalUidValue,
        uidSignature: finalUidSignature,
        displayDateTime: serverCheck.displayDateTime,
        idempotencyKey,
        dedupeHash: serverCheck.dedupeHash,
        submittedByUid: currentUser?.uid,
      });

      setSubmitStage('syncing');
      const sheetTitle = (form.sheetConfig?.sheetTitle || form.name || 'Orders').slice(0, 80);
      const fieldLabels = form.fields.reduce<Record<string, string>>((acc, f) => {
        acc[f.id] = f.label;
        return acc;
      }, {});
      await Promise.race([
        Promise.allSettled([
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
                data: enrichedData,
                fieldLabels,
              },
            },
            form.sheetConfig?.appsScriptUrl,
          ).catch((err) => {
            console.warn('Apps Script auto-sync skipped:', err);
          }),
          triggerTelegramOrderAlert({
            formId: form.id,
            formTitle: form.title,
            submissionId: saved.id,
            uidValue: finalUidValue || saved.id,
            displayDateTime: serverCheck.displayDateTime,
            data: enrichedData,
            fieldLabels,
            fields: form.fields.map((f) => ({ id: f.id, label: f.label, type: f.type })),
          }),
        ]),
        new Promise((resolve) => window.setTimeout(resolve, 8000)),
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
        status: 'pending',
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

  // Full-screen clean light 2-column portal layout on both mobile and desktop
  const accent = form?.design.primaryColor || '#1D6FD8';

  const inputBaseClass =
    'bg-white text-slate-800 placeholder:text-slate-400 border-slate-200 hover:border-slate-300 focus:border-blue-500 focus:ring-blue-500/15';

  const labelClass =
    'block text-[10px] font-semibold text-slate-700 mb-1 leading-tight truncate';

  return (
    <div className="min-h-[100dvh] w-full max-w-full overflow-x-hidden flex flex-col bg-[#F4F7FB] text-slate-900 touch-pan-y">
      <main className="relative z-10 flex-1 w-full flex flex-col">
        <div className="w-full flex-1 flex flex-col">
          {loading ? (
            <div className="w-full flex-1 flex flex-col bg-white animate-pulse">
              <div className="h-24 sm:h-28 bg-blue-100/80 w-full" />
              <div className="p-4 sm:px-8 lg:px-14 xl:px-20 sm:py-8 grid grid-cols-2 gap-3.5 sm:gap-5">
                <div className="space-y-1.5">
                  <div className="h-2.5 bg-slate-200 rounded w-1/3" />
                  <div className="h-9 sm:h-10 bg-slate-100 rounded-lg" />
                </div>
                <div className="space-y-1.5">
                  <div className="h-2.5 bg-slate-200 rounded w-1/3" />
                  <div className="h-9 sm:h-10 bg-slate-100 rounded-lg" />
                </div>
                <div className="space-y-1.5">
                  <div className="h-2.5 bg-slate-200 rounded w-1/3" />
                  <div className="h-9 sm:h-10 bg-slate-100 rounded-lg" />
                </div>
                <div className="space-y-1.5">
                  <div className="h-2.5 bg-slate-200 rounded w-1/3" />
                  <div className="h-9 sm:h-10 bg-slate-100 rounded-lg" />
                </div>
                <div className="col-span-2 h-10 sm:h-11 bg-blue-200/70 rounded-lg mt-2" />
              </div>
            </div>
          ) : reason === 'auth_required' ? (
            <div className="w-full flex-1 flex items-center justify-center p-6 sm:p-10 bg-[#F4F7FB]">
              <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 text-center space-y-4 shadow-[0_8px_30px_rgba(15,23,42,0.06)]">
                <div className="w-10 h-10 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center mx-auto">
                  <Lock className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h1 className="text-[10px] font-bold text-slate-900">
                    এই ফর্মটি প্রাইভেট
                  </h1>
                  <p className="text-[10px] text-slate-600">
                    ফর্মটি পূরণ করার জন্য অনুগ্রহ করে আপনার Google অ্যাকাউন্ট দিয়ে লগইন করুন।
                  </p>
                </div>
                <GoogleSignInButton onClick={onSignIn} label="Google দিয়ে সাইন ইন করুন" />
              </div>
            </div>
          ) : !form || reason === 'not_found' || reason === 'inactive' ? (
            <div className="w-full flex-1 flex flex-col items-center justify-center text-center space-y-2 p-6 bg-[#F4F7FB]">
              <div className="w-full max-w-lg h-[280px] sm:h-[320px]">
                <Upgrading3DScene darkMode={false} />
              </div>
              <div className="space-y-1.5 max-w-md">
                <h1 className="text-[10px] font-bold text-slate-900">
                  System Upgrading
                </h1>
                <p className="text-[10px] text-slate-600">
                  {reason === 'inactive'
                    ? 'ফর্মটি সাময়িকভাবে আপগ্রেডের জন্য বন্ধ আছে। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।'
                    : 'সিস্টেম আপগ্রেড চলছে। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।'}
                </p>
              </div>
            </div>
          ) : form.design?.headerStyle === 'chat' ? (
            <CustomerCareChatView form={form} currentUser={currentUser} />
          ) : submittedReceipt ? (
            <div className="w-full flex-1 flex flex-col bg-white">
              <PortalHeaderBanner
                subtitle={form.design.bannerSubtitle || form.category || 'Order Confirmation'}
                title={form.title}
                category={form.category}
                primaryColor={accent}
                logoUrl={form.design.headerLogoUrl}
                compact
              />

              <OrderSearchCard inlineBar darkMode={false} />

              <div className="flex-1 flex flex-col items-center justify-center p-6 sm:p-10 text-center space-y-4">
                <div className="w-14 h-14 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto border border-emerald-200">
                  <CheckCircle2 className="w-7 h-7" />
                </div>
                <div className="space-y-1">
                  <h1 className="text-[10px] font-bold text-slate-900">
                    Submit Successful
                  </h1>
                  <p className="text-[10px] max-w-md mx-auto leading-relaxed text-slate-600">
                    {submittedReceipt.message}
                  </p>
                </div>

                <div className="w-full max-w-md mx-auto">
                  <VerificationProgressBar status={submittedReceipt.status} />
                </div>

                <div className="w-full max-w-sm mx-auto rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-1.5">
                  <p className="text-[10px] text-slate-500">
                    আপনার ইউনিক আইডি / অর্ডার নম্বর
                  </p>
                  <div className="flex items-center justify-center gap-2">
                    <span className="text-[10px] font-mono font-bold text-blue-700">
                      {submittedReceipt.uidValue}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopyText(submittedReceipt.uidValue, 'receipt')}
                      className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                      title="কপি করুন"
                    >
                      {copiedKey === 'receipt' ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                  <p className="text-[10px] tabular-nums pt-0.5 text-slate-500">
                    সময়: {submittedReceipt.dateTime}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleResetForAnother}
                  className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 text-[10px] font-semibold transition-colors"
                >
                  আরেকটি ফর্ম পূরণ করুন
                </button>
              </div>
            </div>
          ) : (
            <form
              onSubmit={handleSubmit}
              noValidate
              className="w-full flex-1 flex flex-col bg-white"
            >
              {/* Full-Screen Blue Gradient Banner Header */}
              <PortalHeaderBanner
                subtitle={form.design.bannerSubtitle || form.category || 'Fast Service Portal'}
                title={form.title}
                description={form.description}
                category={form.category}
                primaryColor={accent}
                logoUrl={form.design.headerLogoUrl}
                align={form.design.headerAlign || 'left'}
              />

              {/* Full-Width Header-attached Compact Status / Order History Search */}
              <OrderSearchCard inlineBar darkMode={false} />

              {/* Full-Screen Balanced 2-Column Light Form Body (Zero Blank Space on Mobile) */}
              <div className="flex-1 w-full flex flex-col justify-between bg-white">
                <div className="flex-1 w-full px-3.5 sm:px-8 lg:px-14 xl:px-20 pt-4 pb-3 sm:py-7 flex flex-col gap-3.5 sm:gap-5">
                  {globalError && (
                    <div className="px-3.5 py-2.5 rounded-lg bg-rose-50 border border-rose-200 text-[10px] text-rose-700">
                      {globalError}
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-x-3 gap-y-3.5 sm:gap-x-5 sm:gap-y-4 lg:gap-x-6 content-start">
                  {form.fields.map((field) => {
                    const err = errors[field.id];
                    const val = values[field.id];
                    const isFileMeta =
                      val && typeof val === 'object' && !Array.isArray(val) && val.__kind === 'file';
                    const isSingleCheckbox =
                      field.type === 'checkbox' && (!field.options || field.options.length === 0);
                    const isFullRow =
                      field.design?.width === 'full' ||
                      field.type === 'textarea' ||
                      field.type === 'file' ||
                      field.type === 'image' ||
                      isSingleCheckbox;
                    const isPasswordType =
                      field.type === 'password' || field.type === 'confirm_password';
                    const showPwd = Boolean(visiblePasswords[field.id]);

                    return (
                      <div key={field.id} className={`min-w-0 ${isFullRow ? 'col-span-2' : 'col-span-1'}`}>
                        {!isSingleCheckbox && (
                          <label htmlFor={field.id} className={labelClass}>
                            {field.label}
                            {field.required && <span className="text-rose-500 ml-0.5">*</span>}
                          </label>
                        )}

                        {field.type === 'auto_id' ? (
                          <div className="flex items-center gap-1">
                            <input
                              id={field.id}
                              type="text"
                              readOnly
                              value={typeof val === 'string' ? val : ''}
                              placeholder={uidLoading[field.id] ? 'তৈরি হচ্ছে...' : 'অটো আইডি'}
                              className="w-full min-w-0 h-8 sm:h-9 px-2 sm:px-3 text-[10px] font-mono font-semibold rounded-lg border border-blue-200 bg-blue-50/50 text-blue-700 placeholder:text-slate-400 focus:outline-none"
                            />
                            {typeof val === 'string' && val && (
                              <button
                                type="button"
                                onClick={() => handleCopyText(val, field.id)}
                                title="কপি করুন"
                                className="w-7 h-8 sm:w-8 sm:h-9 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 flex items-center justify-center shrink-0 transition-colors"
                              >
                                {copiedKey === field.id ? (
                                  <Check className="w-3 h-3 text-emerald-600" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => fetchUidForField(form, field)}
                              disabled={uidLoading[field.id]}
                              title="নতুন আইডি তৈরি করুন"
                              className="w-7 h-8 sm:w-8 sm:h-9 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 flex items-center justify-center shrink-0 transition-colors disabled:opacity-50"
                            >
                              <RefreshCw className={`w-3 h-3 ${uidLoading[field.id] ? 'animate-spin' : ''}`} />
                            </button>
                          </div>
                        ) : field.type === 'confirm_id' ? (
                          <div className="space-y-0.5">
                            <input
                              id={field.id}
                              type="text"
                              value={typeof val === 'string' ? val : ''}
                              onChange={(e) => setFieldValue(field.id, e.target.value)}
                              placeholder={field.placeholder || 'উপরের আইডিটি লিখুন'}
                              className={`w-full h-8 sm:h-9 px-2.5 sm:px-3 text-[10px] font-mono rounded-lg border focus:outline-none focus:ring-2 ${
                                err ? 'border-rose-400 focus:ring-rose-500/15 bg-rose-50/30' : inputBaseClass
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
                                  <p className={`text-[10px] font-medium ${matched ? 'text-emerald-600' : 'text-amber-600'}`}>
                                    {matched ? 'আইডি সঠিকভাবে মিলেছে' : 'এখনো উপরের আইডির সাথে মিলেনি'}
                                  </p>
                                );
                              }
                              return null;
                            })()}
                          </div>
                        ) : isPasswordType ? (
                          <div className="space-y-0.5">
                            <div className="relative">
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
                                className={`w-full h-8 sm:h-9 pl-2.5 sm:pl-3 pr-8 text-[10px] rounded-lg border focus:outline-none focus:ring-2 ${
                                  err ? 'border-rose-400 focus:ring-rose-500/15 bg-rose-50/30' : inputBaseClass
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
                                className="absolute right-0.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-md flex items-center justify-center text-slate-400 hover:text-slate-600 transition-colors"
                              >
                                {showPwd ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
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
                                  <p className={`text-[10px] font-medium ${matched ? 'text-emerald-600' : 'text-amber-600'}`}>
                                    {matched ? 'পাসওয়ার্ড সঠিকভাবে মিলেছে' : 'নতুন পাসওয়ার্ডের সাথে এখনো মিলেনি'}
                                  </p>
                                );
                              }
                              return null;
                            })()}
                          </div>
                        ) : field.type === 'textarea' ? (
                          <textarea
                            id={field.id}
                            rows={2}
                            value={typeof val === 'string' ? val : ''}
                            onChange={(e) => setFieldValue(field.id, e.target.value)}
                            placeholder={field.placeholder}
                            className={`w-full px-2.5 sm:px-3 py-1.5 text-[10px] rounded-lg border focus:outline-none focus:ring-2 ${
                              err ? 'border-rose-400 focus:ring-rose-500/15 bg-rose-50/30' : inputBaseClass
                            }`}
                          />
                        ) : field.type === 'dropdown' ? (
                          <select
                            id={field.id}
                            value={typeof val === 'string' ? val : ''}
                            onChange={(e) => setFieldValue(field.id, e.target.value)}
                            className={`w-full h-8 sm:h-9 px-2 sm:px-2.5 text-[10px] rounded-lg border focus:outline-none focus:ring-2 ${
                              err ? 'border-rose-400 focus:ring-rose-500/15 bg-rose-50/30' : inputBaseClass
                            }`}
                          >
                            <option value="">{field.placeholder || 'নির্বাচন করুন'}</option>
                            {(field.options || []).map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        ) : field.type === 'radio' ? (
                          <div className="grid grid-cols-2 gap-1.5">
                            {(field.options || []).map((opt) => (
                              <label
                                key={opt}
                                className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg border cursor-pointer text-[10px] transition-colors ${
                                  val === opt
                                    ? 'border-blue-500 bg-blue-50 text-blue-700'
                                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                <input
                                  type="radio"
                                  name={field.id}
                                  checked={val === opt}
                                  onChange={() => setFieldValue(field.id, opt)}
                                  className="accent-blue-600 shrink-0"
                                />
                                <span className="leading-snug truncate">{opt}</span>
                              </label>
                            ))}
                          </div>
                        ) : field.type === 'checkbox' ? (
                          field.options && field.options.length > 0 ? (
                            <div className="grid grid-cols-2 gap-1.5">
                              {field.options.map((opt) => {
                                const selectedList = Array.isArray(val) ? val : [];
                                const checked = selectedList.includes(opt);
                                return (
                                  <label
                                    key={opt}
                                    className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg border cursor-pointer text-[10px] transition-colors ${
                                      checked
                                        ? 'border-blue-500 bg-blue-50 text-blue-700'
                                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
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
                                      className="accent-blue-600 shrink-0"
                                    />
                                    <span className="truncate">{opt}</span>
                                  </label>
                                );
                              })}
                            </div>
                          ) : (
                            <label className="flex items-start gap-2 px-2.5 py-2 rounded-lg border border-slate-200 bg-slate-50/60 text-slate-700 cursor-pointer">
                              <input
                                id={field.id}
                                type="checkbox"
                                checked={val === true}
                                onChange={(e) => setFieldValue(field.id, e.target.checked)}
                                className="mt-0.5 w-3.5 h-3.5 accent-blue-600 shrink-0"
                              />
                              <span className="text-[10px] leading-snug">
                                {field.label}
                                {field.required && <span className="text-rose-500 ml-0.5">*</span>}
                              </span>
                            </label>
                          )
                        ) : field.type === 'file' || field.type === 'image' ? (
                          <div className="space-y-1.5">
                            <label
                              htmlFor={field.id}
                              className={`flex flex-col items-center justify-center gap-1 px-3 py-2.5 rounded-lg border border-dashed cursor-pointer transition-colors ${
                                err
                                  ? 'border-rose-400 bg-rose-50/40'
                                  : 'border-slate-300 bg-slate-50/70 hover:border-blue-500'
                              }`}
                            >
                              {field.type === 'image' ? (
                                <ImageIcon className="w-4 h-4 text-slate-400" />
                              ) : (
                                <Upload className="w-4 h-4 text-slate-400" />
                              )}
                              <span className="text-[10px] font-medium text-center text-slate-700">
                                {field.type === 'image'
                                  ? 'ছবি নির্বাচন করতে ট্যাপ করুন'
                                  : 'ফাইল নির্বাচন করতে ট্যাপ করুন'}
                              </span>
                              <span className="text-[10px] text-slate-400">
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
                              <div className="flex items-center justify-between gap-2 p-2 rounded-lg border border-slate-200 bg-slate-50">
                                <div className="flex items-center gap-2 min-w-0">
                                  {val.previewDataUrl ? (
                                    <img
                                      src={val.previewDataUrl}
                                      alt={val.name}
                                      className="w-8 h-8 rounded object-cover shrink-0"
                                    />
                                  ) : (
                                    <FileText className="w-4 h-4 text-blue-600 shrink-0" />
                                  )}
                                  <div className="min-w-0">
                                    <p className="text-[10px] font-medium truncate text-slate-800">
                                      {val.name}
                                    </p>
                                    <p className="text-[10px] text-slate-400 tabular-nums">
                                      {Math.max(1, Math.round(val.size / 1024))} KB
                                    </p>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setFieldValue(field.id, null)}
                                  className="p-1 text-slate-400 hover:text-rose-500"
                                  aria-label="ফাইল সরান"
                                >
                                  <X className="w-3.5 h-3.5" />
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
                            className={`w-full h-8 sm:h-9 px-2.5 sm:px-3 text-[10px] rounded-lg border focus:outline-none focus:ring-2 ${
                              err ? 'border-rose-400 focus:ring-rose-500/15 bg-rose-50/30' : inputBaseClass
                            }`}
                          />
                        )}

                        {field.design?.helpText && !err && (
                          <p className="text-[10px] mt-0.5 leading-tight text-slate-500">
                            {field.design.helpText}
                          </p>
                        )}
                        {err && (
                          <p className="text-[10px] text-rose-500 mt-0.5 leading-tight font-medium">
                            {err}
                          </p>
                        )}
                      </div>
                    );
                  })}
                  </div>
                </div>

                {/* Pinned Full-Width Bottom Submit Action Dock */}
                <div className="w-full shrink-0 border-t border-slate-200/80 bg-[#F4F7FB] px-3.5 sm:px-8 lg:px-14 xl:px-20 pt-3.5 pb-[max(16px,env(safe-area-inset-bottom))] space-y-3">
                  <button
                    type="submit"
                    disabled={submitting}
                    style={{ backgroundColor: accent }}
                    className="w-full h-10 sm:h-11 px-4 rounded-lg text-white text-[10px] font-semibold shadow-sm transition-opacity hover:opacity-95 disabled:opacity-60 inline-flex items-center justify-center gap-1.5"
                  >
                    {submitting ? 'অর্ডার যাচাই হচ্ছে...' : form.design.buttonLabel || 'অর্ডার ও পেমেন্ট কনফার্ম করুন'}
                  </button>

                  <p className="text-[13px] text-center font-medium text-slate-700 leading-snug">
                    সব তথ্য সঠিকভাবে পূরণ করে উপরের <span className="font-bold text-slate-900">Submit</span> বাটনে ক্লিক করুন।
                  </p>

                  {/* Guidance & security info moved below submit button at 13px */}
                  <div className="rounded-xl border border-blue-100 bg-blue-50/70 px-3.5 py-3 space-y-1">
                    <p className="text-[13px] font-bold text-blue-900 leading-snug">
                      নির্দেশনা ও নিরাপত্তা তথ্য
                    </p>
                    <p className="text-[13px] text-slate-700 leading-relaxed">
                      লাল চিহ্নিত (*) সব তথ্য সঠিকভাবে পূরণ করে উপরের বাটনে ক্লিক করুন। সাবমিট করার পর প্রাপ্ত ইউনিক আইডি / অর্ডার নম্বর দিয়ে উপরের সার্চ অপশন থেকে যেকোনো সময় অর্ডারের অবস্থা যাচাই করতে পারবেন।
                    </p>
                  </div>

                  <div className="flex items-center justify-center gap-3 text-[10px] text-slate-500">
                    <span>নিরাপদ তথ্য</span>
                    <span className="text-slate-300">•</span>
                    <span>দ্রুত যাচাই</span>
                    <span className="text-slate-300">•</span>
                    <span>তাৎক্ষণিক রসিদ</span>
                  </div>
                </div>
              </div>
            </form>
          )}
        </div>
      </main>

      <Submit3DModal open={submitting} stage={submitStage} darkMode={false} />
    </div>
  );
}
