import { useState } from 'react';
import { CheckCircle2, Copy, LogOut, Moon, Save, Sun } from 'lucide-react';
import type { User } from 'firebase/auth';
import { callAppsScript, DEFAULT_APPS_SCRIPT_URL, isValidAppsScriptUrl } from '../lib/api';
import { APPS_SCRIPT_DRIVE_SHEETS_CODE } from '../lib/appsScriptTemplate';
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
  const [appsScriptUrl, setAppsScriptUrl] = useState(
    settings?.appsScriptUrl || DEFAULT_APPS_SCRIPT_URL,
  );
  const [testingScript, setTestingScript] = useState(false);
  const [scriptStatus, setScriptStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [saving, setSaving] = useState(false);

  const handleTestScript = async () => {
    const cleaned = appsScriptUrl.trim();
    if (!isValidAppsScriptUrl(cleaned)) {
      setScriptStatus({
        ok: false,
        text: 'সঠিক https://script.google.com/macros/s/.../exec লিংক দিন।',
      });
      return;
    }
    setTestingScript(true);
    setScriptStatus(null);
    try {
      const res = await callAppsScript({ action: 'ping' }, cleaned);
      const driveMsg = res.driveSupported
        ? ' · Google Drive আপলোড চালু'
        : ' · Google Drive চালু করতে নিচের কোডটি আপডেট করুন';
      setScriptStatus({
        ok: true,
        text: `সংযুক্ত: "${res.spreadsheetName || 'Google Sheet'}" (${Array.isArray(res.sheets) ? res.sheets.length : 1}টি ট্যাব)${driveMsg}`,
      });
    } catch (err: any) {
      setScriptStatus({
        ok: false,
        text: err?.message || 'সংযোগ যাচাই ব্যর্থ হয়েছে।',
      });
    } finally {
      setTestingScript(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSaveSettings({
        brandName,
        defaultSheetMode,
        defaultUidPrefix,
        defaultUidFormat,
        appsScriptUrl: appsScriptUrl.trim(),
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
          অ্যাপের ব্র্যান্ড নাম, ডিফল্ট ইউনিক আইডি ফরম্যাট, Google Apps Script লিংক এবং থিম পরিচালনা করুন।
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
            <option value="worksheet">Apps Script শিটে ফর্ম অনুযায়ী আলাদা Worksheet ট্যাব</option>
            <option value="spreadsheet">প্রতিটি ফর্মের জন্য আলাদা Google Sheet</option>
          </select>
        </div>

        <div className="space-y-2 pt-3 border-t border-slate-100 dark:border-slate-800">
          <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">
            Google Apps Script Web App URL
          </label>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="url"
              value={appsScriptUrl}
              onChange={(e) => setAppsScriptUrl(e.target.value)}
              placeholder="https://script.google.com/macros/s/.../exec"
              className="flex-1 min-w-0 px-3.5 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
            />
            <button
              type="button"
              onClick={handleTestScript}
              disabled={testingScript}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap disabled:opacity-50"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
              {testingScript ? 'যাচাই হচ্ছে...' : 'সংযোগ পরীক্ষা'}
            </button>
          </div>
          {scriptStatus && (
            <p
              className={`text-xs ${
                scriptStatus.ok
                  ? 'text-teal-700 dark:text-teal-400'
                  : 'text-red-600 dark:text-red-400'
              }`}
            >
              {scriptStatus.text}
            </p>
          )}
          <div className="pt-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Google Sheets + Google Drive ছবি আপলোড চালু করতে এই Apps Script কোডটি পেস্ট করে New version ডিপ্লয় করুন।
            </p>
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(APPS_SCRIPT_DRIVE_SHEETS_CODE);
                  setCopiedCode(true);
                  window.setTimeout(() => setCopiedCode(false), 2000);
                } catch {
                  // ignore clipboard failure
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Copy className="w-3.5 h-3.5" />
              {copiedCode ? 'কোড কপি হয়েছে!' : 'Drive + Sheets কোড কপি করুন'}
            </button>
          </div>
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
