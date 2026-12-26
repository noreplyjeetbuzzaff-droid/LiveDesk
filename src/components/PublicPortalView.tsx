import { Moon, Sun } from 'lucide-react';
import { Upgrading3DScene } from './Upgrading3DScene';

interface PublicPortalViewProps {
  darkMode: boolean;
  onToggleTheme: () => void;
}

export function PublicPortalView({
  darkMode,
  onToggleTheme,
}: PublicPortalViewProps) {
  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#081020] text-slate-900 dark:text-slate-100 flex flex-col overflow-hidden">
      <header className="w-full px-4 sm:px-6 pt-5 relative z-10">
        <div className="max-w-5xl mx-auto flex items-center justify-end">
          <button
            type="button"
            onClick={onToggleTheme}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            {darkMode ? 'লাইট' : 'ডার্ক'}
          </button>
        </div>
      </header>

      <main className="flex-1 flex flex-col items-center justify-center px-6 pb-12 gap-2">
        {/* Unobstructed 3D Viewport */}
        <div className="w-full max-w-2xl h-[340px] sm:h-[400px]">
          <Upgrading3DScene darkMode={darkMode} />
        </div>

        {/* Clean static copy below the 3D object (no backdrop-blur over WebGL) */}
        <div className="max-w-md text-center space-y-2.5">
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white">
            System Upgrading
          </h1>
          <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 leading-relaxed">
            সিস্টেম আপগ্রেড চলছে। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।
          </p>
        </div>
      </main>
    </div>
  );
}
