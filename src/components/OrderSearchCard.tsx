import React, { useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Loader2,
  Search,
  X,
  XCircle,
} from 'lucide-react';
import {
  lookupOrderStatusByUid,
  type PublicOrderTrackingInfo,
} from '../lib/firestoreService';
import { VerificationProgressBar } from './VerificationProgressBar';

interface OrderSearchCardProps {
  darkMode?: boolean;
  compact?: boolean;
  /** Compact slim bar integrated right below the form header */
  inlineBar?: boolean;
}

export function OrderSearchCard({
  darkMode = true,
  compact = false,
  inlineBar = false,
}: OrderSearchCardProps) {
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PublicOrderTrackingInfo | null>(null);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) {
      setError('অর্ডার আইডি / UID লিখুন।');
      return;
    }

    setLoading(true);
    setError(null);
    setSearched(false);
    setResult(null);

    try {
      const info = await lookupOrderStatusByUid(trimmed);
      setResult(info);
      setSearched(true);
    } catch {
      setError('খুঁজতে সমস্যা হয়েছে। আবার চেষ্টা করুন।');
    } finally {
      setLoading(false);
    }
  };

  const handleReset = () => {
    setQuery('');
    setResult(null);
    setSearched(false);
    setError(null);
  };

  const statusMeta =
    result?.status === 'approved'
      ? {
          label: 'অনুমোদিত',
          hint: 'আপনার অর্ডারটি যাচাই ও অনুমোদন করা হয়েছে।',
          icon: CheckCircle2,
          className: darkMode ? 'text-emerald-400' : 'text-emerald-700',
          boxClass: darkMode
            ? 'border-emerald-800/70 bg-emerald-950/40'
            : 'border-emerald-200 bg-emerald-50/90',
        }
      : result?.status === 'rejected'
      ? {
          label: 'বাতিল',
          hint: 'এই অর্ডারটি বাতিল করা হয়েছে।',
          icon: XCircle,
          className: darkMode ? 'text-red-400' : 'text-red-600',
          boxClass: darkMode
            ? 'border-red-800/70 bg-red-950/40'
            : 'border-red-200 bg-red-50/90',
        }
      : {
          label: 'অপেক্ষমাণ',
          hint: 'তথ্য যাচাই চলছে, অনুগ্রহ করে অপেক্ষা করুন।',
          icon: Clock,
          className: darkMode ? 'text-amber-400' : 'text-amber-700',
          boxClass: darkMode
            ? 'border-amber-800/70 bg-amber-950/40'
            : 'border-amber-200 bg-amber-50/90',
        };

  const StatusIcon = statusMeta.icon;
  const submittedEntries = Object.entries(result?.displayData || {});

  const resultPanel = (
    <>
      {error && (
        <p className={`mt-2 text-[10px] text-left ${darkMode ? 'text-red-400' : 'text-red-600'}`}>
          {error}
        </p>
      )}

      {searched && !result && !loading && (
        <div
          className={`mt-2.5 px-3 py-2 rounded-lg border text-left flex items-center justify-between gap-2 ${
            darkMode
              ? 'border-slate-700/80 bg-[#1B273A]/70'
              : 'border-slate-200 bg-slate-50'
          }`}
        >
          <div>
            <p className={`text-[10px] font-medium ${darkMode ? 'text-slate-100' : 'text-slate-800'}`}>
              এই অর্ডার আইডিতে কোনো তথ্য পাওয়া যায়নি।
            </p>
            <p className={`text-[10px] ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
              সঠিক অর্ডার আইডি / UID লিখে আবার চেষ্টা করুন।
            </p>
          </div>
          <button
            type="button"
            onClick={handleReset}
            aria-label="বন্ধ করুন"
            className="p-1 text-slate-400 hover:text-slate-200 shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {result && (
        <div className={`mt-2.5 p-3 rounded-xl border text-left space-y-2 ${statusMeta.boxClass}`}>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className={`text-[10px] ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                অর্ডার আইডি
              </p>
              <p className={`text-[10px] font-mono font-bold break-all ${darkMode ? 'text-white' : 'text-slate-900'}`}>
                {result.uidValue}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <span className={`inline-flex items-center gap-1 text-[10px] font-bold ${statusMeta.className}`}>
                <StatusIcon className="w-3.5 h-3.5" />
                {statusMeta.label}
              </span>
              <button
                type="button"
                onClick={handleReset}
                aria-label="ফলাফল বন্ধ করুন"
                className="p-0.5 text-slate-400 hover:text-slate-200"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <VerificationProgressBar
            status={result.status}
            compact
            darkMode={darkMode}
          />

          <div
            className={`grid grid-cols-2 gap-x-3 gap-y-1 pt-1.5 border-t text-[10px] ${
              darkMode ? 'border-white/10' : 'border-black/10'
            }`}
          >
            <div className="min-w-0">
              <p className={`text-[10px] ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>ফর্ম</p>
              <p className={`font-medium truncate ${darkMode ? 'text-slate-200' : 'text-slate-800'}`}>
                {result.formTitle}
              </p>
            </div>
            <div className="min-w-0">
              <p className={`text-[10px] ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>সময়</p>
              <p className={`font-medium tabular-nums truncate ${darkMode ? 'text-slate-200' : 'text-slate-800'}`}>
                {result.displayDateTime}
              </p>
            </div>
          </div>

          {submittedEntries.length > 0 && (
            <div
              className={`pt-2 border-t space-y-1 ${
                darkMode ? 'border-white/10' : 'border-black/10'
              }`}
            >
              <p className={`text-[10px] font-semibold ${darkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                সাবমিট করা তথ্য (অর্ডার হিস্টোরি)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-1">
                {submittedEntries.map(([label, value]) => (
                  <div
                    key={label}
                    className={`flex items-baseline justify-between gap-2 text-[10px] rounded-md px-2 py-1 ${
                      darkMode ? 'bg-black/20' : 'bg-white/70'
                    }`}
                  >
                    <span className={`shrink-0 truncate max-w-[46%] ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                      {label}:
                    </span>
                    <span className={`font-medium text-right break-all ${darkMode ? 'text-white' : 'text-slate-900'}`}>
                      {value}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <p className={`text-[10px] leading-snug ${darkMode ? 'text-slate-300' : 'text-slate-600'}`}>
            {statusMeta.hint}
          </p>
        </div>
      )}
    </>
  );

  if (inlineBar) {
    return (
      <section
        id="form-status-search"
        aria-label="স্ট্যাটাস অনুসন্ধান"
        className={`px-3 sm:px-4 py-2 border-b ${
          darkMode
            ? 'bg-[#0B1628] border-slate-700/70'
            : 'bg-slate-50 border-slate-200'
        }`}
      >
        <form onSubmit={handleSearch} className="flex items-center gap-1.5">
          <div className="relative flex-1 min-w-0">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                if (error) setError(null);
              }}
              placeholder="স্ট্যাটাস / অর্ডার হিস্টোরি খুঁজুন (UID লিখুন)..."
              className={`w-full h-8 pl-8 pr-7 text-[10px] font-mono rounded-lg border focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/30 ${
                darkMode
                  ? 'border-slate-700/80 bg-[#1B273A] text-white placeholder:text-slate-400'
                  : 'border-slate-300 bg-white text-slate-900 placeholder:text-slate-400'
              }`}
            />
            {query && (
              <button
                type="button"
                onClick={handleReset}
                aria-label="মুছে ফেলুন"
                className={`p-0.5 text-slate-400 absolute right-2 top-1/2 -translate-y-1/2 ${
                  darkMode ? 'hover:text-slate-200' : 'hover:text-slate-600'
                }`}
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
          <button
            type="submit"
            disabled={loading}
            className="h-8 px-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[10px] font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap shrink-0 transition-colors disabled:opacity-60"
          >
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'খুঁজুন'}
          </button>
        </form>
        {resultPanel}
      </section>
    );
  }

  return (
    <section
      aria-label="অর্ডার অনুসন্ধান"
      className={`w-full max-w-md lg:max-w-none mx-auto rounded-2xl border shadow-xl transition-colors ${
        darkMode
          ? 'bg-[#0F1B2E] border-slate-700/70 text-slate-100'
          : 'bg-white border-slate-200 text-slate-900'
      } ${compact ? 'p-4' : 'p-5'}`}
    >
      <div className="mb-3 text-left">
        <h2 className={`text-[10px] font-bold ${darkMode ? 'text-white' : 'text-slate-900'}`}>
          স্ট্যাটাস অনুসন্ধান
        </h2>
        <p className={`text-[10px] mt-0.5 ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
          আপনার অর্ডার আইডি বা UID দিয়ে হিস্টোরি ও অবস্থা জানুন।
        </p>
      </div>

      <form onSubmit={handleSearch} className="flex items-center gap-2">
        <div className="relative flex-1 min-w-0">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              if (error) setError(null);
            }}
            placeholder="যেমন: ORD-2026-XXXXXX"
            className={`w-full h-9 pl-9 pr-7 text-[10px] font-mono rounded-lg border focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 ${
              darkMode
                ? 'border-slate-700/80 bg-[#1B273A] text-white placeholder:text-slate-400'
                : 'border-slate-200 bg-slate-50 text-slate-900 placeholder:text-slate-400'
            }`}
          />
          {query && (
            <button
              type="button"
              onClick={handleReset}
              aria-label="মুছে ফেলুন"
              className={`p-0.5 text-slate-400 absolute right-2 top-1/2 -translate-y-1/2 ${
                darkMode ? 'hover:text-slate-200' : 'hover:text-slate-600'
              }`}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <button
          type="submit"
          disabled={loading}
          className="h-9 px-3.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[10px] font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap shrink-0 transition-colors disabled:opacity-60"
        >
          {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'খুঁজুন'}
        </button>
      </form>
      {resultPanel}
    </section>
  );
}
