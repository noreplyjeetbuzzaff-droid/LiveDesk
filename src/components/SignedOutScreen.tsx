import { FileSpreadsheet, KeyRound, LayoutTemplate, Moon, ShieldCheck, Sun } from 'lucide-react';
import { GoogleSignInButton } from './GoogleSignInButton';

interface SignedOutScreenProps {
  onSignIn: () => void;
  onSignInRedirect?: () => void;
  showRedirectOption?: boolean;
  isSigningIn: boolean;
  notice: string | null;
  darkMode: boolean;
  onToggleTheme: () => void;
}

export function SignedOutScreen({
  onSignIn,
  onSignInRedirect,
  showRedirectOption = false,
  isSigningIn,
  notice,
  darkMode,
  onToggleTheme,
}: SignedOutScreenProps) {
  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Top Bar Contract: Brand — Quiet spacer — Theme toggle */}
      <header className="w-full border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/90 px-6 py-4">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-8">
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
            className="inline-flex items-center gap-2 px-3 py-2 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            {darkMode ? 'লাইট মোড' : 'ডার্ক মোড'}
          </button>
        </div>
      </header>

      {/* Main Split Content */}
      <main className="flex-1 flex items-center justify-center px-6 py-12">
        <div className="max-w-5xl w-full grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
          <div className="lg:col-span-7 space-y-6">
            <p className="text-sm font-medium text-teal-700 dark:text-teal-400">
              বাংলা ডাইনামিক ফর্ম ও অর্ডার ম্যানেজমেন্ট প্ল্যাটফর্ম
            </p>
            <h1 className="text-3xl sm:text-4xl lg:text-[42px] font-bold leading-[1.2] tracking-tight text-slate-900 dark:text-white">
              নিজের মতো ফর্ম তৈরি করুন, ইউনিক আইডি দিন এবং সরাসরি Google Sheets-এ অর্ডার নিন
            </h1>
            <p className="text-base text-slate-600 dark:text-slate-400 leading-relaxed max-w-xl">
              ড্র্যাগ অ্যান্ড ড্রপ ফর্ম বিল্ডার, সার্ভার-সাইড ইউনিক আইডি ও Confirm UID যাচাই, প্রতিটি ফর্মের আলাদা পাবলিক লিংক এবং স্বয়ংক্রিয় Google Sheets ইন্টিগ্রেশন—সবকিছু একই ড্যাশবোর্ডে।
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-4 border-t border-slate-200 dark:border-slate-800">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  <LayoutTemplate className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                  <span>১৪ ধরনের ডাইনামিক ফিল্ড</span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  টেক্সট, মোবাইল, ইমেইল, ফাইল/ছবি আপলোড, ড্রপডাউন, রেডিও এবং প্রস্তুত বাংলা টেমপ্লেট।
                </p>
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  <KeyRound className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                  <span>সার্ভার-সাইড ইউনিক আইডি</span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Order ID, New UID ও Confirm UID যাচাই—কোনো ডুপ্লিকেট বা ব্রাউজার স্পুফিং ছাড়া।
                </p>
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  <FileSpreadsheet className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                  <span>Google Sheets ইন্টিগ্রেশন</span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  প্রতিটি ফর্মের আলাদা শিট বা ট্যাব, নতুন ফিল্ডে স্বয়ংক্রিয় কলাম আপডেট এবং ডুপ্লিকেট প্রতিরোধ।
                </p>
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  <ShieldCheck className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                  <span>নিরাপদ অর্ডার ম্যানেজমেন্ট</span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Pending, Approved ও Rejected স্ট্যাটাস, সার্চ, ফিল্টার ও বাংলা Excel/CSV এক্সপোর্ট।
                </p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 space-y-6">
              <div className="space-y-2">
                <h2 className="text-xl font-semibold text-slate-900 dark:text-white">
                  অ্যাডমিন ড্যাশবোর্ডে প্রবেশ করুন
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  ফর্ম তৈরি, অর্ডার পরিচালনা এবং আপনার অনুমতি সাপেক্ষে Google Sheets-এর সাথে সংযুক্ত হতে Google অ্যাকাউন্ট দিয়ে সাইন ইন করুন।
                </p>
              </div>

              {notice && (
                <div className="p-3.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-sm text-amber-800 dark:text-amber-200">
                  {notice}
                </div>
              )}

              <GoogleSignInButton
                onClick={onSignIn}
                disabled={isSigningIn}
                label="Google দিয়ে অ্যাডমিন লগইন করুন"
                className="w-full"
              />

              {showRedirectOption && onSignInRedirect && (
                <button
                  type="button"
                  onClick={onSignInRedirect}
                  disabled={isSigningIn}
                  className="w-full px-4 py-2.5 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors disabled:opacity-50"
                >
                  পপ-আপ ছাড়া (রিডাইরেক্ট) দিয়ে লগইন করুন
                </button>
              )}

              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                <p>
                  • অনুমোদিত অ্যাডমিন:{' '}
                  <span className="font-mono text-slate-700 dark:text-slate-300">
                    noreply.jeetbuzzaff@gmail.com
                  </span>
                </p>
                <p>• পাবলিক ফর্ম লিংক (<span className="font-mono">/form/CODE</span>) লগইন ছাড়াই ভিজিটররা পূরণ করতে পারবেন।</p>
                <p>• Google Sheets অ্যাক্সেস টোকেন শুধুমাত্র বর্তমান সেশনে মেমোরিতে নিরাপদে রাখা হয়।</p>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
