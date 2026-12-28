import React from 'react';
import { Check, CheckCircle2, Clock, ShieldCheck, XCircle } from 'lucide-react';
import type { SubmissionStatus } from '../types/form';

interface VerificationProgressBarProps {
  status?: SubmissionStatus;
  compact?: boolean;
  darkMode?: boolean;
}

export function VerificationProgressBar({
  status = 'pending',
  compact = false,
  darkMode = false,
}: VerificationProgressBarProps) {
  const isApproved = status === 'approved';
  const isRejected = status === 'rejected';
  const isPending = !isApproved && !isRejected;

  const progressPercent = isApproved ? 100 : isRejected ? 100 : 58;

  const barColorClass = isApproved
    ? 'bg-emerald-500'
    : isRejected
    ? 'bg-rose-500'
    : 'bg-amber-500';

  const statusBadgeClass = isApproved
    ? darkMode
      ? 'text-emerald-300'
      : 'text-emerald-700'
    : isRejected
    ? darkMode
      ? 'text-rose-300'
      : 'text-rose-700'
    : darkMode
    ? 'text-amber-300'
    : 'text-amber-700';

  const titleText = isApproved
    ? 'অ্যাডমিন যাচাই সম্পন্ন'
    : isRejected
    ? 'অ্যাডমিন যাচাইয়ে বাতিল হয়েছে'
    : 'অ্যাডমিন যাচাই পেন্ডিং';

  const subtitleText = isApproved
    ? 'আপনার তথ্য সফলভাবে যাচাই ও অনুমোদন করা হয়েছে।'
    : isRejected
    ? 'দুঃখিত, এই আবেদনটি যাচাই শেষে বাতিল করা হয়েছে। সহায়তার জন্য সাপোর্টে যোগাযোগ করুন।'
    : 'আপনার ফর্মটি জমা হয়েছে। অ্যাডমিন তথ্য যাচাই করছেন, অনুগ্রহ করে অপেক্ষা করুন।';

  const containerClass = darkMode
    ? 'border-slate-700/80 bg-[#0F1B2E] text-slate-100'
    : isApproved
    ? 'border-emerald-200 bg-emerald-50/70 text-slate-900'
    : isRejected
    ? 'border-rose-200 bg-rose-50/70 text-slate-900'
    : 'border-amber-200 bg-amber-50/70 text-slate-900';

  const trackClass = darkMode ? 'bg-slate-700/80' : 'bg-white border border-slate-200/80';

  const stepCircleBase = compact ? 'w-5 h-5' : 'w-6 h-6';
  const stepIconBase = compact ? 'w-3 h-3' : 'w-3.5 h-3.5';

  return (
    <div
      className={`w-full rounded-xl border text-left ${containerClass} ${
        compact ? 'p-2.5 space-y-2' : 'p-4 space-y-3'
      }`}
      role="status"
      aria-live="polite"
    >
      {/* Top Label Row */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          {isApproved ? (
            <CheckCircle2 className={`${compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} shrink-0 text-emerald-500`} />
          ) : isRejected ? (
            <XCircle className={`${compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} shrink-0 text-rose-500`} />
          ) : (
            <ShieldCheck className={`${compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} shrink-0 text-amber-500`} />
          )}
          <span className={`${compact ? 'text-[10px]' : 'text-xs'} font-bold truncate ${statusBadgeClass}`}>
            {titleText}
          </span>
        </div>
        <span className={`${compact ? 'text-[9px]' : 'text-[11px]'} font-semibold tabular-nums shrink-0 ${statusBadgeClass}`}>
          {isApproved ? '১০০%' : isRejected ? 'বাতিল' : 'যাচাই চলছে...'}
        </span>
      </div>

      {/* Smooth Progress Bar */}
      <div className={`w-full rounded-full overflow-hidden ${trackClass} ${compact ? 'h-2' : 'h-2.5'}`}>
        <div
          className={`h-full rounded-full transition-all duration-700 ease-out ${barColorClass} ${
            isPending ? 'animate-pulse' : ''
          }`}
          style={{ width: `${progressPercent}%` }}
        />
      </div>

      {/* 3-Step Visual Checkpoints */}
      <div className="grid grid-cols-3 gap-1.5 pt-0.5">
        {/* Step 1: Submitted */}
        <div className="flex flex-col items-start gap-1 min-w-0">
          <div className={`${stepCircleBase} rounded-full bg-emerald-500 text-white flex items-center justify-center shrink-0`}>
            <Check className={stepIconBase} />
          </div>
          <span className={`${compact ? 'text-[9px]' : 'text-[10px]'} font-semibold leading-tight ${darkMode ? 'text-slate-200' : 'text-slate-800'}`}>
            ফর্ম জমা হয়েছে
          </span>
        </div>

        {/* Step 2: Admin Verification */}
        <div className="flex flex-col items-center text-center gap-1 min-w-0">
          <div
            className={`${stepCircleBase} rounded-full flex items-center justify-center shrink-0 ${
              isPending
                ? 'bg-amber-500 text-white ring-4 ring-amber-400/25'
                : isApproved
                ? 'bg-emerald-500 text-white'
                : 'bg-rose-500 text-white'
            }`}
          >
            {isPending ? (
              <Clock className={`${stepIconBase} animate-pulse`} />
            ) : isApproved ? (
              <Check className={stepIconBase} />
            ) : (
              <XCircle className={stepIconBase} />
            )}
          </div>
          <span className={`${compact ? 'text-[9px]' : 'text-[10px]'} font-semibold leading-tight ${statusBadgeClass}`}>
            অ্যাডমিন যাচাই
          </span>
        </div>

        {/* Step 3: Final Decision */}
        <div className="flex flex-col items-end text-right gap-1 min-w-0">
          <div
            className={`${stepCircleBase} rounded-full flex items-center justify-center shrink-0 ${
              isApproved
                ? 'bg-emerald-500 text-white'
                : isRejected
                ? 'bg-rose-500 text-white'
                : darkMode
                ? 'bg-slate-700 text-slate-400'
                : 'bg-slate-200 text-slate-500'
            }`}
          >
            {isApproved ? (
              <Check className={stepIconBase} />
            ) : isRejected ? (
              <XCircle className={stepIconBase} />
            ) : (
              <ShieldCheck className={stepIconBase} />
            )}
          </div>
          <span
            className={`${compact ? 'text-[9px]' : 'text-[10px]'} font-semibold leading-tight ${
              isApproved
                ? darkMode
                  ? 'text-emerald-300'
                  : 'text-emerald-700'
                : isRejected
                ? darkMode
                  ? 'text-rose-300'
                  : 'text-rose-700'
                : darkMode
                ? 'text-slate-400'
                : 'text-slate-500'
            }`}
          >
            {isApproved ? 'অনুমোদিত' : isRejected ? 'বাতিল' : 'ফলাফল'}
          </span>
        </div>
      </div>

      {/* Helpful Caption */}
      <p className={`${compact ? 'text-[9px]' : 'text-[11px]'} leading-relaxed ${darkMode ? 'text-slate-300' : 'text-slate-600'}`}>
        {subtitleText}
      </p>
    </div>
  );
}
