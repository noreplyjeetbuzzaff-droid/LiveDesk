import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  FileText,
  Loader2,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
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
import {
  cleanSubmitButtonLabel,
  compressImageToDataUrl,
  generateSafeSlug,
  validateAllFormFields,
} from '../lib/validation';
import type {
  DynamicForm,
  FileAttachmentMeta,
  FormField,
  SubmissionFieldValue,
  SubmissionStatus,
} from '../types/form';
import { VerificationProgressBar } from './VerificationProgressBar';

interface ChatFormReceipt {
  uidValue: string;
  dateTime: string;
  message: string;
  status: SubmissionStatus;
}

interface InlineChatFormCardProps {
  formSlug: string;
  fallbackTitle?: string;
  promptText?: string;
  accentColor?: string;
  currentUser?: { uid: string; email?: string | null } | null;
  sessionId?: string;
  messageId?: string;
  initialReceipt?: Partial<ChatFormReceipt> & { uidValue: string } | null;
  onSubmitted?: (uidValue: string, formTitle: string) => void;
}

function getReceiptStorageKey(sessionId: string | undefined, messageId: string | undefined, formSlug: string): string {
  const s = (sessionId || 'local').replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 64) || 'local';
  const m = (messageId || formSlug || 'form').replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 64) || 'form';
  return `ff_chat_receipt_${s}_${m}`;
}

function readStoredReceipt(storageKey: string): ChatFormReceipt | null {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ChatFormReceipt>;
    if (!parsed || typeof parsed.uidValue !== 'string' || !parsed.uidValue.trim()) return null;
    return {
      uidValue: parsed.uidValue.trim(),
      dateTime: typeof parsed.dateTime === 'string' ? parsed.dateTime : '',
      message: typeof parsed.message === 'string' && parsed.message.trim()
        ? parsed.message
        : 'আপনার ফর্মটি সফলভাবে সাবমিট হয়েছে!',
      status:
        parsed.status === 'approved' || parsed.status === 'rejected'
          ? parsed.status
          : 'pending',
    };
  } catch {
    return null;
  }
}

function writeStoredReceipt(storageKey: string, receipt: ChatFormReceipt): void {
  try {
    localStorage.setItem(storageKey, JSON.stringify(receipt));
  } catch {
    // ignore storage errors
  }
}

export function InlineChatFormCard({
  formSlug,
  fallbackTitle = 'অনলাইন ফর্ম',
  promptText,
  accentColor = '#6366F1',
  currentUser = null,
  sessionId,
  messageId,
  initialReceipt = null,
  onSubmitted,
}: InlineChatFormCardProps) {
  const storageKey = getReceiptStorageKey(sessionId, messageId, formSlug);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState<DynamicForm | null>(null);
  const [loadReason, setLoadReason] = useState<string>('ok');
  const [values, setValues] = useState<Record<string, SubmissionFieldValue>>({});
  const [uidTokens, setUidTokens] = useState<
    Record<string, { uid: string; signature: string; issuedAt: number }>
  >({});
  const [uidLoading, setUidLoading] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [visiblePasswords, setVisiblePasswords] = useState<Record<string, boolean>>({});
  const [submitting, setSubmitting] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [submittedReceipt, setSubmittedReceipt] = useState<ChatFormReceipt | null>(() => {
    const stored = readStoredReceipt(storageKey);
    if (stored) return stored;
    if (initialReceipt && initialReceipt.uidValue) {
      return {
        uidValue: initialReceipt.uidValue,
        dateTime: initialReceipt.dateTime || '',
        message: initialReceipt.message || 'আপনার ফর্মটি সফলভাবে সাবমিট হয়েছে!',
        status:
          initialReceipt.status === 'approved' || initialReceipt.status === 'rejected'
            ? initialReceipt.status
            : 'pending',
      };
    }
    return null;
  });
  const [copiedUid, setCopiedUid] = useState(false);
  const [idempotencyKey] = useState(() => `idk_${Date.now()}_${generateSafeSlug(10)}`);

  // Hydrate receipt if chat history finishes loading after mount (e.g., after refresh on a new device)
  useEffect(() => {
    if (submittedReceipt) return;
    const stored = readStoredReceipt(storageKey);
    if (stored) {
      setSubmittedReceipt(stored);
      return;
    }
    if (initialReceipt && initialReceipt.uidValue) {
      const next: ChatFormReceipt = {
        uidValue: initialReceipt.uidValue,
        dateTime: initialReceipt.dateTime || '',
        message: initialReceipt.message || 'আপনার ফর্মটি সফলভাবে সাবমিট হয়েছে!',
        status:
          initialReceipt.status === 'approved' || initialReceipt.status === 'rejected'
            ? initialReceipt.status
            : 'pending',
      };
      setSubmittedReceipt(next);
      writeStoredReceipt(storageKey, next);
    }
  }, [storageKey, initialReceipt, submittedReceipt]);

  // Immediately check admin verification status on mount & every 15s while receipt is still pending
  useEffect(() => {
    if (!submittedReceipt || submittedReceipt.status !== 'pending') return;
    let alive = true;
    const checkStatus = async () => {
      try {
        const info = await lookupOrderStatusByUid(submittedReceipt.uidValue);
        if (alive && info && info.status !== submittedReceipt.status) {
          setSubmittedReceipt((prev) => {
            if (!prev) return prev;
            const updated: ChatFormReceipt = { ...prev, status: info.status };
            writeStoredReceipt(storageKey, updated);
            return updated;
          });
        }
      } catch {
        // non-fatal status check
      }
    };
    checkStatus();
    const timer = window.setInterval(checkStatus, 15000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [submittedReceipt?.uidValue, submittedReceipt?.status, storageKey]);

  const fetchUidForField = useCallback(async (targetForm: DynamicForm, field: FormField) => {
    setUidLoading((prev) => ({ ...prev, [field.id]: true }));
    try {
      const payload = await requestServerUid({
        formId: targetForm.id,
        fieldId: field.id,
        prefix: field.autoIdPrefix || targetForm.uidConfig.prefix || 'ORD',
        formatPattern:
          field.autoIdFormat || targetForm.uidConfig.formatPattern || '{PREFIX}-{DATE}-{RANDOM}',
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
    } catch {
      const fallback = `${field.autoIdPrefix || 'ORD'}-${generateSafeSlug(6)}`;
      setValues((prev) => ({ ...prev, [field.id]: fallback }));
    } finally {
      setUidLoading((prev) => ({ ...prev, [field.id]: false }));
    }
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    resolvePublicFormBySlug(formSlug)
      .then((res) => {
        if (!active) return;
        setLoadReason(res.reason);
        if (res.form && res.reason === 'ok') {
          setForm(res.form);
          const initial: Record<string, SubmissionFieldValue> = {};
          for (const f of res.form.fields) {
            if (f.defaultValue) initial[f.id] = f.defaultValue;
          }
          setValues(initial);
          for (const f of res.form.fields) {
            if (f.type === 'auto_id') {
              fetchUidForField(res.form, f);
            }
          }
        }
      })
      .catch(() => {
        if (active) setLoadReason('not_found');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [formSlug, currentUser, fetchUidForField]);

  const setFieldValue = (fieldId: string, val: SubmissionFieldValue) => {
    setValues((prev) => ({ ...prev, [fieldId]: val }));
    setErrors((prev) => {
      if (!prev[fieldId]) return prev;
      const next = { ...prev };
      delete next[fieldId];
      return next;
    });
    setGlobalError(null);
  };

  const handleFileChange = async (field: FormField, file: File | null) => {
    if (!file) {
      setFieldValue(field.id, null);
      return;
    }
    const maxMB = field.validation?.maxFileSizeMB || 5;
    if (file.size > maxMB * 1024 * 1024) {
      setErrors((prev) => ({
        ...prev,
        [field.id]: `ফাইলের সাইজ সর্বোচ্চ ${maxMB} MB হতে পারবে।`,
      }));
      return;
    }
    let previewDataUrl: string | undefined;
    if (file.type.startsWith('image/')) {
      previewDataUrl = await compressImageToDataUrl(file, 640, 0.65);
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form || submitting) return;

    const clientErrors = validateAllFormFields(form, values);
    if (Object.keys(clientErrors).length > 0) {
      setErrors(clientErrors);
      setGlobalError('অনুগ্রহ করে চিহ্নিত তথ্যগুলো সঠিকভাবে পূরণ করুন।');
      return;
    }

    setSubmitting(true);
    setGlobalError(null);
    try {
      const serverCheck = await validateSubmissionOnServer({
        formId: form.id,
        fields: form.fields,
        values,
        uidTokens,
        idempotencyKey,
        preventDuplicates: form.preventDuplicates,
      });
      if (!serverCheck.ok) {
        setErrors(serverCheck.fieldErrors || {});
        setGlobalError(serverCheck.error || 'কিছু তথ্য সঠিক নয়। অনুগ্রহ করে আবার যাচাই করুন।');
        setSubmitting(false);
        return;
      }

      // Upload image attachments to Google Drive (non-fatal if Apps Script isn't upgraded yet)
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
        uidValue: serverCheck.uidValue,
        uidSignature: serverCheck.uidSignature,
        displayDateTime: serverCheck.displayDateTime,
        idempotencyKey,
        dedupeHash: serverCheck.dedupeHash,
        submittedByUid: currentUser?.uid,
      });

      const finalUid = serverCheck.uidValue || saved.id;

      // Build label map for Telegram notification & Google Sheets
      const fieldLabels: Record<string, string> = {};
      for (const f of form.fields) {
        fieldLabels[f.id] = f.label;
      }

      // Wait briefly (up to 8s) so Google Sheets write completes reliably before showing receipt
      await Promise.race([
        Promise.allSettled([
          callAppsScript(
            {
              action: 'submit',
              sheetTitle: (form.sheetConfig?.sheetTitle || form.name || 'Orders').slice(0, 80),
              formTitle: form.title,
              fields: form.fields,
              submission: {
                id: saved.id,
                uidValue: finalUid,
                displayDateTime: saved.displayDateTime,
                status: 'pending',
                data: enrichedData,
                fieldLabels,
              },
            },
            form.sheetConfig?.appsScriptUrl,
          ).catch((err) => {
            console.warn('Inline chat form Apps Script sync skipped:', err);
          }),
          triggerTelegramOrderAlert({
            formId: form.id,
            formTitle: form.title,
            submissionId: saved.id,
            uidValue: finalUid,
            displayDateTime: saved.displayDateTime,
            data: enrichedData,
            fieldLabels,
            fields: form.fields.map((f) => ({ id: f.id, label: f.label, type: f.type })),
          }).catch(() => {}),
        ]),
        new Promise((resolve) => window.setTimeout(resolve, 8000)),
      ]);

      const nextReceipt: ChatFormReceipt = {
        uidValue: finalUid,
        dateTime: saved.displayDateTime,
        message: form.design.successMessage || 'আপনার ফর্মটি সফলভাবে সাবমিট হয়েছে!',
        status: 'pending',
      };
      writeStoredReceipt(storageKey, nextReceipt);
      setSubmittedReceipt(nextReceipt);
      if (onSubmitted) {
        onSubmitted(finalUid, form.title);
      }
    } catch {
      setGlobalError('ফর্ম সাবমিট করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="rounded-xl border border-[#C7D2FE] bg-[#F5F3FF] p-3.5 w-full min-w-[240px] max-w-[310px] space-y-2.5">
        <div className="flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin text-[#6366F1]" />
          <span className="text-xs font-semibold text-slate-700">
            ফর্ম লোড হচ্ছে...
          </span>
        </div>
        <div className="h-7 rounded-lg bg-white/80 animate-pulse" />
        <div className="h-7 rounded-lg bg-white/80 animate-pulse" />
      </div>
    );
  }

  if (!form || loadReason !== 'ok') {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 w-full max-w-[300px] space-y-1.5">
        <p className="text-xs font-bold text-amber-800">{fallbackTitle}</p>
        <p className="text-[11px] text-amber-700">
          {loadReason === 'auth_required'
            ? 'এই ফর্মটি পূরণ করতে সাইন ইন প্রয়োজন।'
            : 'এই ফর্মটি বর্তমানে বন্ধ আছে অথবা পাওয়া যায়নি।'}
        </p>
      </div>
    );
  }

  if (submittedReceipt) {
    return (
      <div className="rounded-xl border border-emerald-200 bg-emerald-50/90 p-3.5 w-full min-w-[240px] max-w-[320px] space-y-2.5">
        <div className="flex items-start gap-2">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <p className="text-xs font-bold text-emerald-900">
              {form.title} — সাবমিট সম্পন্ন
            </p>
            <p className="text-[11px] text-emerald-700 leading-snug mt-0.5">
              {submittedReceipt.message}
            </p>
          </div>
        </div>
        <VerificationProgressBar status={submittedReceipt.status} compact />

        <div className="rounded-lg bg-white border border-emerald-200 px-2.5 py-2 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[10px] text-slate-500">অর্ডার / টিকিট আইডি</p>
            <p className="text-xs font-mono font-bold text-emerald-700 truncate">
              {submittedReceipt.uidValue}
            </p>
          </div>
          <button
            type="button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(submittedReceipt.uidValue);
                setCopiedUid(true);
                window.setTimeout(() => setCopiedUid(false), 1500);
              } catch {
                // ignore
              }
            }}
            className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600 shrink-0"
            title="কপি করুন"
          >
            {copiedUid ? (
              <Check className="w-3.5 h-3.5 text-emerald-600" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>
    );
  }

  const cardAccent = form.design?.primaryColor || accentColor || '#6366F1';

  return (
    <div className="rounded-xl border border-[#C7D2FE] bg-white w-full min-w-[260px] max-w-[330px] overflow-hidden shadow-sm">
      {/* Compact Form Header */}
      <div
        className="px-3 py-2.5 text-white flex items-center justify-between gap-2"
        style={{ backgroundColor: cardAccent }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <FileText className="w-4 h-4 shrink-0" />
          <div className="min-w-0">
            <p className="text-xs font-bold truncate leading-tight">{form.title}</p>
            {promptText && (
              <p className="text-[10px] text-white/85 truncate">{promptText}</p>
            )}
          </div>
        </div>
      </div>

      {/* Interactive Fields Right Inside Chat */}
      <form onSubmit={handleSubmit} className="p-3 space-y-2.5">
        {form.fields.map((field) => {
          const val = values[field.id];
          const err = errors[field.id];
          const inputClass = `w-full px-2.5 py-1.5 rounded-lg border text-xs text-slate-900 bg-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#6366F1]/20 ${
            err ? 'border-red-400 focus:border-red-500' : 'border-slate-200 focus:border-[#6366F1]'
          }`;

          return (
            <div key={field.id} className="space-y-1">
              <label className="block text-[10px] font-semibold text-slate-700 leading-tight">
                {field.label}
                {field.required && <span className="text-red-500 ml-0.5">*</span>}
              </label>

              {field.type === 'auto_id' ? (
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    readOnly
                    value={typeof val === 'string' ? val : ''}
                    className={`${inputClass} bg-slate-50 font-mono font-bold text-[#4F46E5]`}
                  />
                  <button
                    type="button"
                    onClick={() => fetchUidForField(form, field)}
                    className="p-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 shrink-0"
                    title="নতুন আইডি"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${uidLoading[field.id] ? 'animate-spin' : ''}`} />
                  </button>
                </div>
              ) : field.type === 'textarea' ? (
                <textarea
                  rows={2}
                  value={typeof val === 'string' ? val : ''}
                  onChange={(e) => setFieldValue(field.id, e.target.value)}
                  placeholder={field.placeholder || `${field.label} লিখুন`}
                  className={`${inputClass} resize-none`}
                />
              ) : field.type === 'dropdown' ? (
                <select
                  value={typeof val === 'string' ? val : ''}
                  onChange={(e) => setFieldValue(field.id, e.target.value)}
                  className={inputClass}
                >
                  <option value="">নির্বাচন করুন...</option>
                  {(field.options || []).map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              ) : field.type === 'radio' ? (
                <div className="flex flex-wrap gap-1.5">
                  {(field.options || []).map((opt) => (
                    <label
                      key={opt}
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[10px] cursor-pointer ${
                        val === opt
                          ? 'border-[#6366F1] bg-[#EDE9FE] text-[#4338CA] font-semibold'
                          : 'border-slate-200 text-slate-700'
                      }`}
                    >
                      <input
                        type="radio"
                        name={`chat_${field.id}`}
                        checked={val === opt}
                        onChange={() => setFieldValue(field.id, opt)}
                        className="sr-only"
                      />
                      {opt}
                    </label>
                  ))}
                </div>
              ) : field.type === 'checkbox' ? (
                field.options && field.options.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {field.options.map((opt) => {
                      const arr = Array.isArray(val) ? val : [];
                      const checked = arr.includes(opt);
                      return (
                        <label
                          key={opt}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[10px] cursor-pointer ${
                            checked
                              ? 'border-[#6366F1] bg-[#EDE9FE] text-[#4338CA] font-semibold'
                              : 'border-slate-200 text-slate-700'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              const next = checked ? arr.filter((x) => x !== opt) : [...arr, opt];
                              setFieldValue(field.id, next);
                            }}
                            className="sr-only"
                          />
                          {opt}
                        </label>
                      );
                    })}
                  </div>
                ) : (
                  <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={val === true}
                      onChange={(e) => setFieldValue(field.id, e.target.checked)}
                      className="rounded border-slate-300 text-[#6366F1]"
                    />
                    হ্যাঁ, আমি সম্মত
                  </label>
                )
              ) : field.type === 'file' || field.type === 'image' ? (
                <div className="space-y-1">
                  {val && typeof val === 'object' && !Array.isArray(val) && val.__kind === 'file' ? (
                    <div className="flex items-center gap-2 p-1.5 rounded-lg border border-slate-200 bg-slate-50">
                      {val.previewDataUrl && (
                        <img
                          src={val.previewDataUrl}
                          alt={val.name}
                          referrerPolicy="no-referrer"
                          className="w-8 h-8 rounded object-cover shrink-0"
                        />
                      )}
                      <span className="text-[10px] text-slate-700 truncate flex-1">{val.name}</span>
                      <button
                        type="button"
                        onClick={() => setFieldValue(field.id, null)}
                        className="p-0.5 text-slate-400 hover:text-red-500"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <label className="flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-lg border border-dashed border-slate-300 bg-slate-50 hover:bg-slate-100 text-[11px] text-slate-600 cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      <span>{field.type === 'image' ? 'ছবি আপলোড করুন' : 'ফাইল আপলোড করুন'}</span>
                      <input
                        type="file"
                        accept={field.type === 'image' ? 'image/*' : undefined}
                        className="hidden"
                        onChange={(e) => {
                          handleFileChange(field, e.target.files?.[0] || null);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  )}
                </div>
              ) : field.type === 'password' || field.type === 'confirm_password' ? (
                <div className="relative">
                  <input
                    type={visiblePasswords[field.id] ? 'text' : 'password'}
                    value={typeof val === 'string' ? val : ''}
                    onChange={(e) => setFieldValue(field.id, e.target.value)}
                    placeholder={field.placeholder || `${field.label} লিখুন`}
                    className={`${inputClass} pr-8`}
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setVisiblePasswords((p) => ({ ...p, [field.id]: !p[field.id] }))
                    }
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    {visiblePasswords[field.id] ? (
                      <EyeOff className="w-3.5 h-3.5" />
                    ) : (
                      <Eye className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              ) : (
                <input
                  type={
                    field.type === 'number'
                      ? 'number'
                      : field.type === 'email'
                      ? 'email'
                      : field.type === 'date'
                      ? 'date'
                      : field.type === 'mobile'
                      ? 'tel'
                      : 'text'
                  }
                  value={typeof val === 'string' || typeof val === 'number' ? String(val) : ''}
                  onChange={(e) => setFieldValue(field.id, e.target.value)}
                  placeholder={field.placeholder || `${field.label} লিখুন`}
                  className={inputClass}
                />
              )}

              {err && <p className="text-[10px] text-red-600">{err}</p>}
            </div>
          );
        })}

        {globalError && (
          <p className="text-[10px] text-red-600 bg-red-50 border border-red-200 rounded-lg px-2 py-1.5">
            {globalError}
          </p>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="w-full py-2 px-3 rounded-lg text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-sm hover:opacity-95 transition-opacity disabled:opacity-60"
          style={{ backgroundColor: cardAccent }}
        >
          {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          {cleanSubmitButtonLabel(form.design?.buttonLabel)}
        </button>
      </form>
    </div>
  );
}
