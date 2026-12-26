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

interface OrderSearchCardProps {
  darkMode?: boolean;
  compact?: boolean;
}

export function OrderSearchCard({ darkMode = true, compact = false }: OrderSearchCardProps) {
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PublicOrderTrackingInfo | null>(null);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) {
      setError('অনুগ্রহ করে আপনার অর্ডার আইডি / UID লিখুন।');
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
      setError('অর্ডার খুঁজতে সমস্যা হয়েছে। অনুগ্রহ করে একটু পর আবার চেষ্টা করুন।');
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
          label: 'অনুমোদিত (কনফার্মড)',
          hint: 'আপনার অর্ডারটি সফলভাবে যাচাই ও অনুমোদন করা হয়েছে।',
          icon: CheckCircle2,
          className: darkMode ? 'text-emerald-400' : 'text-emerald-700',
          boxClass: darkMode
            ? 'border-emerald-800/70 bg-emerald-950/35'
            : 'border-emerald-200 bg-emerald-50/80',
        }
      : result?.status === 'rejected'
      ? {
          label: 'বাতিল হয়েছে',
          hint: 'দুঃখিত, এই অর্ডারটি বাতিল করা হয়েছে। প্রয়োজনে অ্যাডমিনের সাথে যোগাযোগ করুন।',
          icon: XCircle,
          className: darkMode ? 'text-red-400' : 'text-red-600',
          boxClass: darkMode
            ? 'border-red-800/70 bg-red-950/35'
            : 'border-red-200 bg-red-50/80',
        }
      : {
          label: 'অপেক্ষমাণ',
          hint: 'তথ্য যাচাই চলছে, অনুগ্রহ করে অপেক্ষা করুন।',
          icon: Clock,
          className: darkMode ? 'text-amber-400' : 'text-amber-700',
          boxClass: darkMode
            ? 'border-amber-800/70 bg-amber-950/35'
            : 'border-amber-200 bg-amber-50/80',
        };

  const StatusIcon = statusMeta.icon;

  return (
    <section
      aria-label="অর্ডার অনুসন্ধান"
      className={`w-full max-w-md lg:max-w-none mx-auto rounded-2xl border shadow-xl transition-colors ${
        darkMode
          ? 'bg-[#0F1B2E] border-slate-700/70 text-slate-100'
          : 'bg-white border-slate-200 text-slate-900'
      } ${compact ? 'p-4 sm:p-5' : 'p-5 sm:p-6'}`}
    >
      <div className="mb-3.5 text-left">
        <h2 className={`text-sm sm:text-base font-bold ${darkMode ? 'text-white' : 'text-slate-900'}`}>
          স্ট্যাটাস অনুসন্ধান
        </h2>
        <p className={`text-[11px] mt-0.5 ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
          আপনার অর্ডার আইডি বা UID দিয়ে বর্তমান অবস্থা জানুন।
        </p>
      </div>

      <form onSubmit={handleSearch} className="flex items-center gap-2">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              if (error) setError(null);
            }}
            placeholder="যেমন: ORD-2026-XXXXXX"
            className={`w-full h-11 pl-9 pr-8 text-xs sm:text-sm font-mono rounded-xl border focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 ${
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
              className={`p-1 text-slate-400 absolute right-2 top-1/2 -translate-y-1/2 ${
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
          className="h-11 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors disabled:opacity-60"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'খুঁজুন'}
        </button>
      </form>

      {error && (
        <p className={`mt-3 text-xs text-left ${darkMode ? 'text-red-400' : 'text-red-600'}`}>
          {error}
        </p>
      )}

      {searched && !result && !loading && (
        <div
          className={`mt-4 p-3.5 rounded-xl border text-left ${
            darkMode
              ? 'border-slate-700/80 bg-[#1B273A]/70'
              : 'border-slate-200 bg-slate-50'
          }`}
        >
          <p className={`text-xs font-medium ${darkMode ? 'text-slate-100' : 'text-slate-800'}`}>
            এই অর্ডার আইডিতে কোনো তথ্য পাওয়া যায়নি।
          </p>
          <p className={`text-[11px] mt-0.5 ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
            সঠিক অর্ডার আইডি / UID (যেমন: ORD-2026-...) লিখে আবার চেষ্টা করুন।
          </p>
        </div>
      )}

      {result && (
        <div className={`mt-4 p-4 rounded-xl border text-left space-y-2.5 ${statusMeta.boxClass}`}>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className={`text-[11px] ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                অর্ডার আইডি
              </p>
              <p className={`text-sm font-mono font-bold break-all ${darkMode ? 'text-white' : 'text-slate-900'}`}>
                {result.uidValue}
              </p>
            </div>
            <div className={`inline-flex items-center gap-1 text-xs font-bold shrink-0 ${statusMeta.className}`}>
              <StatusIcon className="w-4 h-4" />
              {statusMeta.label}
            </div>
          </div>

          <div
            className={`grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t text-xs ${
              darkMode ? 'border-white/10' : 'border-black/10'
            }`}
          >
            <div className="min-w-0">
              <p className={`text-[10px] ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                ফর্মের নাম
              </p>
              <p className={`font-medium truncate ${darkMode ? 'text-slate-200' : 'text-slate-800'}`}>
                {result.formTitle}
              </p>
            </div>
            <div className="min-w-0">
              <p className={`text-[10px] ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                জমার সময়
              </p>
              <p className={`font-medium tabular-nums ${darkMode ? 'text-slate-200' : 'text-slate-800'}`}>
                {result.displayDateTime}
              </p>
            </div>
          </div>

          <p className={`text-[10px] leading-relaxed pt-0.5 ${darkMode ? 'text-slate-300' : 'text-slate-600'}`}>
            {statusMeta.hint}
          </p>
        </div>
      )}
    </section>
  );
}
