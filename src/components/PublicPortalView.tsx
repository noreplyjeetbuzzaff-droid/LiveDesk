import React, { useState } from 'react';
import { ArrowRight, Moon, Sun } from 'lucide-react';

interface PublicPortalViewProps {
  darkMode: boolean;
  onToggleTheme: () => void;
  onOpenFormByCode: (slug: string) => void;
}

export function PublicPortalView({
  darkMode,
  onToggleTheme,
  onOpenFormByCode,
}: PublicPortalViewProps) {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = code
      .trim()
      .replace(/^.*\/form\//i, '')
      .replace(/[^a-zA-Z0-9_\-]/g, '');
    if (!cleaned) {
      setError('সঠিক ফর্ম কোড অথবা লিংক লিখুন।');
      return;
    }
    setError('');
    onOpenFormByCode(cleaned);
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 flex flex-col">
      <header className="w-full px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/90">
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
            <span className="w-8 h-8 rounded-lg bg-teal-700 text-white flex items-center justify-center font-semibold text-sm">
              ফ
            </span>
            <span className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">
              ফর্মফ্লো
            </span>
          </div>

          <button
            type="button"
            onClick={onToggleTheme}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            {darkMode ? 'লাইট' : 'ডার্ক'}
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-16">
        <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 space-y-6">
          <div className="space-y-2 text-center">
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
              অনলাইন ফর্ম পোর্টাল
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              আপনার কাছে যে ফর্ম লিংক বা ফর্ম কোডটি রয়েছে, সেটি নিচে দিয়ে সরাসরি ফর্মটি খুলুন।
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3">
            <div>
              <label
                htmlFor="form-code-input"
                className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5"
              >
                ফর্ম কোড বা লিংক
              </label>
              <input
                id="form-code-input"
                type="text"
                value={code}
                onChange={(e) => {
                  setCode(e.target.value);
                  if (error) setError('');
                }}
                placeholder="যেমন: ABC12345"
                className="w-full px-3.5 py-2.5 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20"
              />
              {error && (
                <p className="text-xs text-red-600 dark:text-red-400 mt-1.5">{error}</p>
              )}
            </div>
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium transition-colors"
            >
              ফর্ম খুলুন
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}
