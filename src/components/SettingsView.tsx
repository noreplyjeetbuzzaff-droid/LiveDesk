import { useEffect, useState } from 'react';
import { Bell, CheckCircle2, Copy, Eye, EyeOff, LogOut, Moon, Save, Send, Sun } from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  callAppsScript,
  checkLiveChatTelegramStatus,
  DEFAULT_APPS_SCRIPT_URL,
  isValidAppsScriptUrl,
  saveTelegramConfigToServer,
  TELEGRAM_CHAT_ID_RE,
  TELEGRAM_TOKEN_RE,
  testTelegramNotification,
} from '../lib/api';
import { APPS_SCRIPT_DRIVE_SHEETS_CODE } from '../lib/appsScriptTemplate';
import { fetchFormTelegramConfig, saveFormTelegramConfig } from '../lib/firestoreService';
import type { AppSettings } from '../types/form';

interface SettingsViewProps {
  user: User;
  settings: AppSettings | null;
  darkMode: boolean;
  onToggleTheme: () => void;
  onSaveSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onLogout: () => void;
  onNotify?: (message: string, tone?: 'success' | 'error' | 'info') => void;
}

export function SettingsView({
  user,
  settings,
  darkMode,
  onToggleTheme,
  onSaveSettings,
  onLogout,
  onNotify,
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

  // Admin Telegram Bot (used for instant new live chat alerts + fallback for forms)
  const [tgEnabled, setTgEnabled] = useState(true);
  const [tgBotToken, setTgBotToken] = useState('');
  const [tgChatId, setTgChatId] = useState('');
  const [tgShowToken, setTgShowToken] = useState(false);
  const [tgSaving, setTgSaving] = useState(false);
  const [tgTesting, setTgTesting] = useState(false);
  const [tgStatusMsg, setTgStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [tgServerConfigured, setTgServerConfigured] = useState(false);
  const [tgEnvSource, setTgEnvSource] = useState(false);

  useEffect(() => {
    let active = true;
    fetchFormTelegramConfig('livechat_alerts').then((cfg) => {
      if (!active) return;
      if (cfg.botToken || cfg.chatId || cfg.enabled) {
        setTgEnabled(cfg.enabled);
        setTgBotToken(cfg.botToken);
        setTgChatId(cfg.chatId);
        // Keep backend synced automatically after server restarts
        if (cfg.enabled && cfg.botToken && cfg.chatId) {
          saveTelegramConfigToServer({
            formId: 'livechat_alerts',
            enabled: cfg.enabled,
            botToken: cfg.botToken,
            chatId: cfg.chatId,
          }).then((ok) => {
            if (active && ok) setTgServerConfigured(true);
          }).catch(() => {});
        }
      }
    }).catch(() => {});

    checkLiveChatTelegramStatus().then((st) => {
      if (!active) return;
      setTgServerConfigured(st.configured);
      setTgEnvSource(st.source === 'env');
    }).catch(() => {});

    return () => {
      active = false;
    };
  }, []);

  const handleSaveTelegram = async () => {
    const cleanToken = tgBotToken.trim();
    const cleanChatId = tgChatId.trim();
    if (tgEnabled || cleanToken) {
      if (!TELEGRAM_TOKEN_RE.test(cleanToken)) {
        const msg = 'সঠিক Telegram Bot Token লিখুন (যেমন: 123456789:AA...)।';
        setTgStatusMsg({ ok: false, text: msg });
        onNotify?.(msg, 'error');
        return;
      }
    }
    if (tgEnabled || cleanChatId) {
      if (!TELEGRAM_CHAT_ID_RE.test(cleanChatId)) {
        const msg = 'সঠিক Telegram Chat ID লিখুন (যেমন: 6081054558 বা @channel)।';
        setTgStatusMsg({ ok: false, text: msg });
        onNotify?.(msg, 'error');
        return;
      }
    }
    setTgSaving(true);
    setTgStatusMsg(null);
    try {
      const payload = {
        enabled: tgEnabled,
        botToken: cleanToken,
        chatId: cleanChatId,
      };
      await saveFormTelegramConfig('livechat_alerts', payload);
      const serverOk = await saveTelegramConfigToServer({
        formId: 'livechat_alerts',
        ...payload,
      });
      if (serverOk || !tgEnabled) {
        setTgServerConfigured(Boolean(tgEnabled && cleanToken && cleanChatId));
        const okText = tgEnabled
          ? 'Telegram Bot ও Chat ID সেভ এবং সক্রিয় হয়েছে!'
          : 'Telegram নোটিফিকেশন বন্ধ করে সেভ করা হয়েছে।';
        setTgStatusMsg({ ok: true, text: okText });
        onNotify?.(okText, 'success');
      } else {
        const errText = 'সার্ভারে Telegram তথ্য সিঙ্ক করা যায়নি। আবার চেষ্টা করুন।';
        setTgStatusMsg({ ok: false, text: errText });
        onNotify?.(errText, 'error');
      }
    } catch {
      const errText = 'Telegram সেটিংস সেভ করা যায়নি।';
      setTgStatusMsg({ ok: false, text: errText });
      onNotify?.(errText, 'error');
    } finally {
      setTgSaving(false);
    }
  };

  const handleTestTelegram = async () => {
    const cleanToken = tgBotToken.trim();
    const cleanChatId = tgChatId.trim();
    setTgTesting(true);
    setTgStatusMsg(null);
    try {
      const res = await testTelegramNotification({
        botToken: cleanToken,
        chatId: cleanChatId,
        formTitle: `${brandName || 'ফর্মফ্লো'} — অ্যাডমিন ও লাইভ চ্যাট`,
      });
      if (res.ok) {
        const okText = 'টেস্ট মেসেজ সফলভাবে আপনার Telegram-এ পাঠানো হয়েছে!';
        setTgStatusMsg({ ok: true, text: okText });
        onNotify?.(okText, 'success');
      } else {
        const errText = res.error || 'টেস্ট মেসেজ পাঠানো যায়নি।';
        setTgStatusMsg({ ok: false, text: errText });
        onNotify?.(errText, 'error');
      }
    } finally {
      setTgTesting(false);
    }
  };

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

      {/* Admin Telegram Bot Settings */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Bell className="w-4 h-4 text-sky-600 dark:text-sky-400" />
              Telegram Bot নোটিফিকেশন সেটআপ
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              নতুন কাস্টমার চ্যাট শুরু করলেই সাথে সাথে Telegram-এ নোটিফিকেশন আসবে এবং ফর্মে আলাদা বট না থাকলে এখানে সেভ করা বট ব্যবহার হবে।
            </p>
          </div>
          <span
            className={`text-[11px] font-semibold px-2.5 py-1 rounded-full whitespace-nowrap ${
              tgEnvSource || (tgServerConfigured && tgEnabled)
                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
            }`}
          >
            {tgEnvSource
              ? 'সার্ভার থেকে সক্রিয়'
              : tgServerConfigured && tgEnabled
              ? 'চালু আছে'
              : 'সেটআপ করুন'}
          </span>
        </div>

        <label className="flex items-center gap-2.5 text-sm font-medium text-slate-800 dark:text-slate-200 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={tgEnabled}
            onChange={(e) => setTgEnabled(e.target.checked)}
            className="w-4 h-4 rounded accent-teal-700"
          />
          নতুন লাইভ চ্যাট ও মেসেজে Instant Telegram নোটিফিকেশন চালু রাখুন
        </label>

        <div className="grid grid-cols-1 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Telegram Bot Token
            </label>
            <div className="relative">
              <input
                type={tgShowToken ? 'text' : 'password'}
                value={tgBotToken}
                onChange={(e) => setTgBotToken(e.target.value)}
                placeholder="123456789:AA..."
                autoComplete="off"
                className="w-full pl-3.5 pr-10 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
              />
              <button
                type="button"
                onClick={() => setTgShowToken((v) => !v)}
                aria-label={tgShowToken ? 'টোকেন লুকান' : 'টোকেন দেখুন'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                {tgShowToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Telegram Chat ID
            </label>
            <input
              type="text"
              value={tgChatId}
              onChange={(e) => setTgChatId(e.target.value)}
              placeholder="যেমন: 6081054558 অথবা @your_channel"
              autoComplete="off"
              className="w-full px-3.5 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
            />
          </div>
        </div>

        {tgStatusMsg && (
          <p
            className={`text-xs ${
              tgStatusMsg.ok
                ? 'text-teal-700 dark:text-teal-400'
                : 'text-red-600 dark:text-red-400'
            }`}
          >
            {tgStatusMsg.text}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={handleSaveTelegram}
            disabled={tgSaving}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold disabled:opacity-60"
          >
            <Save className="w-3.5 h-3.5" />
            {tgSaving ? 'সেভ হচ্ছে...' : 'Telegram সেভ করুন'}
          </button>
          <button
            type="button"
            onClick={handleTestTelegram}
            disabled={tgTesting || !tgBotToken.trim() || !tgChatId.trim()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
            {tgTesting ? 'পাঠানো হচ্ছে...' : 'টেস্ট মেসেজ পাঠান'}
          </button>
        </div>
        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
          সুরক্ষার জন্য বট টোকেন শুধুমাত্র অ্যাডমিন-প্রোটেক্টেড ডাটাবেজ ও সার্ভারেই সংরক্ষিত থাকে — ভিজিটররা এটি কখনো দেখতে পারবে না। Vercel-এ লাইভ সাইটের জন্য Project Settings → Environment Variables-এ <span className="font-mono">LIVECHAT_TELEGRAM_BOT_TOKEN</span> ও <span className="font-mono">LIVECHAT_TELEGRAM_CHAT_ID</span> যুক্ত করে Redeploy করুন।
        </p>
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
