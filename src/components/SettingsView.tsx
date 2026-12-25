import { useState } from 'react';
import { LogOut, Moon, Save, Sun } from 'lucide-react';
import type { User } from 'firebase/auth';
import type { AppSettings } from '../types/form';

interface SettingsViewProps {
  user: User;
  settings: AppSettings | null;
  darkMode: boolean;
  onToggleTheme: () => void;
  onSaveSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onLogout: () => void;
}

export function SettingsView({
  user,
  settings,
  darkMode,
  onToggleTheme,
  onSaveSettings,
  onLogout,
}: SettingsViewProps) {
  const [brandName, setBrandName] = useState(settings?.brandName || 'ফর্মফ্লো');
  const [defaultSheetMode, setDefaultSheetMode] = useState<'spreadsheet' | 'worksheet'>(
    settings?.defaultSheetMode || 'spreadsheet',
  );
  const [defaultUidPrefix, setDefaultUidPrefix] = useState(settings?.defaultUidPrefix || 'ORD');
  const [defaultUidFormat, setDefaultUidFormat] = useState(
    settings?.defaultUidFormat || '{PREFIX}-{YYYY}-{RAND6}',
  );
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSaveSettings({
        brandName,
        defaultSheetMode,
        defaultUidPrefix,
        defaultUidFormat,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 max-w-2xl">
      <div className="pb-5 border-b border-slate-200 dark:border-slate-800">
        <h2 className="text-2xl font-bold text-slate-900 dark:text-white">সেটিংস</h2>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          অ্যাপের ব্র্যান্ড নাম, ডিফল্ট ইউনিক আইডি ফরম্যাট, Google Sheets মোড এবং থিম পরিচালনা করুন।
        </p>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div>
          <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
            প্রতিষ্ঠান / ড্যাশবোর্ডের নাম
          </label>
          <input
            type="text"
            value={brandName}
            onChange={(e) => setBrandName(e.target.value)}
            className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              ডিফল্ট UID Prefix
            </label>
            <input
              type="text"
              value={defaultUidPrefix}
              onChange={(e) => setDefaultUidPrefix(e.target.value.toUpperCase().slice(0, 16))}
              className="w-full px-3.5 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              ডিফল্ট UID Format
            </label>
            <input
              type="text"
              value={defaultUidFormat}
              onChange={(e) => setDefaultUidFormat(e.target.value)}
              className="w-full px-3.5 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
            />
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
            ডিফল্ট Google Sheets সংরক্ষণ মোড
          </label>
          <select
            value={defaultSheetMode}
            onChange={(e) => setDefaultSheetMode(e.target.value as 'spreadsheet' | 'worksheet')}
            className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
          >
            <option value="spreadsheet">প্রতিটি ফর্মের জন্য আলাদা Google Sheet</option>
            <option value="worksheet">মাস্টার ফাইলে ফর্ম অনুযায়ী আলাদা Worksheet ট্যাব</option>
          </select>
        </div>

        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-slate-800 dark:text-slate-200">ডিসপ্লে থিম</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {darkMode ? 'বর্তমানে ডার্ক মোড চালু আছে' : 'বর্তমানে লাইট মোড চালু আছে'}
            </p>
          </div>
          <button
            type="button"
            onClick={onToggleTheme}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            {darkMode ? 'লাইট মোড' : 'ডার্ক মোড'}
          </button>
        </div>

        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium disabled:opacity-60"
        >
          <Save className="w-4 h-4" />
          {saving ? 'সংরক্ষণ হচ্ছে...' : 'সেটিংস সংরক্ষণ করুন'}
        </button>
      </div>

      {/* Account Block */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-0.5 min-w-0">
          <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
            {user.displayName || 'অ্যাডমিন'}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{user.email}</p>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-red-200 dark:border-red-900 text-sm font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 whitespace-nowrap"
        >
          <LogOut className="w-4 h-4" />
          লগআউট
        </button>
      </div>
    </div>
  );
}
