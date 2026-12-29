import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Globe,
  Link2,
  Loader2,
  LogOut,
  MessageCircle,
  Moon,
  Palette,
  Plus,
  Save,
  Send,
  Settings,
  Sun,
  Trash2,
  Zap,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { pickRandomAgentAvatars } from '../lib/agentAvatars';
import {
  callAppsScript,
  checkLiveChatTelegramStatus,
  DEFAULT_APPS_SCRIPT_URL,
  isValidAppsScriptUrl,
  saveTelegramConfigToServer,
  syncLiveChatSheetConfigToServer,
  TELEGRAM_CHAT_ID_RE,
  TELEGRAM_TOKEN_RE,
  testLiveChatSheetConnection,
  testTelegramNotification,
} from '../lib/api';
import { APPS_SCRIPT_DRIVE_SHEETS_CODE } from '../lib/appsScriptTemplate';
import { fetchFormTelegramConfig, saveFormTelegramConfig } from '../lib/firestoreService';
import {
  DEFAULT_LIVE_CHAT_SETTINGS,
  deleteLiveChatProfile,
  listLiveChatProfiles,
  LIVE_CHAT_CONFIG_ID,
  sanitizeChatBrandSlug,
  saveLiveChatSettings,
} from '../lib/liveChatService';
import type {
  AppSettings,
  AutoFormRule,
  DynamicForm,
  LiveChatSettings,
} from '../types/form';

interface SettingsViewProps {
  user: User;
  settings: AppSettings | null;
  forms?: DynamicForm[];
  darkMode: boolean;
  onToggleTheme: () => void;
  onSaveSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onOpenLiveChatLink?: (brandSlug?: string) => void;
  onLogout: () => void;
  onNotify?: (message: string, tone?: 'success' | 'error' | 'info') => void;
}

type SettingsTab = 'general' | 'brands' | 'autoform' | 'design' | 'integrations';

const SETTINGS_TABS: Array<{
  id: SettingsTab;
  label: string;
  icon: typeof Settings;
}> = [
  { id: 'general', label: 'সাধারণ', icon: Settings },
  { id: 'brands', label: 'কোম্পানি ও লিংক', icon: Link2 },
  { id: 'autoform', label: 'অটো ফর্ম', icon: Zap },
  { id: 'design', label: 'ডিজাইন', icon: Palette },
  { id: 'integrations', label: 'Telegram ও Sheet', icon: Bell },
];

export function SettingsView({
  user,
  settings,
  forms = [],
  darkMode,
  onToggleTheme,
  onSaveSettings,
  onOpenLiveChatLink,
  onLogout,
  onNotify,
}: SettingsViewProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>('general');

  // General App Settings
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
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Admin Telegram Bot (global instant live chat alerts + fallback for forms)
  const [tgEnabled, setTgEnabled] = useState(true);
  const [tgBotToken, setTgBotToken] = useState('');
  const [tgChatId, setTgChatId] = useState('');
  const [tgShowToken, setTgShowToken] = useState(false);
  const [tgSaving, setTgSaving] = useState(false);
  const [tgTesting, setTgTesting] = useState(false);
  const [tgStatusMsg, setTgStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [tgServerConfigured, setTgServerConfigured] = useState(false);
  const [tgEnvSource, setTgEnvSource] = useState(false);

  // Multi-company Live Chat Profiles (stored in liveChatSettings/{configId})
  const [profiles, setProfiles] = useState<LiveChatSettings[]>([DEFAULT_LIVE_CHAT_SETTINGS]);
  const [loadingProfiles, setLoadingProfiles] = useState(true);
  const [activeProfileId, setActiveProfileId] = useState<string>(LIVE_CHAT_CONFIG_ID);
  const [draftSettings, setDraftSettings] = useState<LiveChatSettings>(DEFAULT_LIVE_CHAT_SETTINGS);
  const [savingDesign, setSavingDesign] = useState(false);
  const [savingAutoForm, setSavingAutoForm] = useState(false);
  const [savingSheetCfg, setSavingSheetCfg] = useState(false);
  const [testingSheetCfg, setTestingSheetCfg] = useState(false);

  // New Company / Multi Live Chat Link Creator
  const [newCompanyName, setNewCompanyName] = useState('');
  const [newCompanySlug, setNewCompanySlug] = useState('');
  const [newCompanyColor, setNewCompanyColor] = useState('#6366F1');
  const [newCompanySubtitle, setNewCompanySubtitle] = useState('');
  const [creatingBrand, setCreatingBrand] = useState(false);
  const [deletingBrandId, setDeletingBrandId] = useState<string | null>(null);
  const [confirmDeleteBrandId, setConfirmDeleteBrandId] = useState<string | null>(null);

  // Auto-Form Rule Drafts
  const [newRuleKeywords, setNewRuleKeywords] = useState('');
  const [newRuleFormSlug, setNewRuleFormSlug] = useState('');
  const [newRulePrompt, setNewRulePrompt] = useState('');

  const previewAvatars = useMemo(() => pickRandomAgentAvatars(3), []);
  const activePublicForms = useMemo(
    () => forms.filter((f) => f.isActive && f.isPublic),
    [forms],
  );

  const buildChatLinkUrl = (configId: string): string => {
    const origin =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin.replace(/\/+$/, '')
        : 'https://livedesk-virid.vercel.app';
    if (!configId || configId === LIVE_CHAT_CONFIG_ID) return `${origin}/live-chat`;
    return `${origin}/live-chat?brand=${encodeURIComponent(configId)}`;
  };

  const handleCopyText = async (text: string, key: string, okMsg: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
      onNotify?.(okMsg, 'success');
    } catch {
      onNotify?.('কপি করা যায়নি। অনুগ্রহ করে ম্যানুয়ালি কপি করুন।', 'error');
    }
  };

  const buildFullSettingsPayload = (src: LiveChatSettings) => ({
    brandTitle: src.brandTitle,
    agentLabel: src.agentLabel,
    welcomeHeading: src.welcomeHeading,
    welcomeSubtitle: src.welcomeSubtitle || '',
    welcomeBody: src.welcomeBody || '',
    replyHint: src.replyHint || '',
    extraAgentsCount: src.extraAgentsCount,
    primaryColor: src.primaryColor || '#6366F1',
    isOnline: src.isOnline,
    autoFormEnabled: Boolean(src.autoFormEnabled),
    welcomeAutoFormSlug: src.welcomeAutoFormSlug || '',
    welcomeAutoFormTitle: src.welcomeAutoFormTitle || '',
    welcomeAutoFormPrompt: src.welcomeAutoFormPrompt || '',
    autoFormRules: src.autoFormRules || [],
    sheetSyncEnabled: src.sheetSyncEnabled !== false,
    sheetTitle: src.sheetTitle || 'Live Chat SMS',
    sheetAppsScriptUrl: src.sheetAppsScriptUrl || '',
  });

  // Initial load: Telegram config + all live chat company profiles
  useEffect(() => {
    let active = true;
    setLoadingProfiles(true);
    listLiveChatProfiles()
      .then((list) => {
        if (!active) return;
        setProfiles(list);
        const def = list.find((p) => p.id === LIVE_CHAT_CONFIG_ID) || list[0] || DEFAULT_LIVE_CHAT_SETTINGS;
        setActiveProfileId(def.id);
        setDraftSettings(def);
      })
      .catch(() => {
        if (active) setProfiles([DEFAULT_LIVE_CHAT_SETTINGS]);
      })
      .finally(() => {
        if (active) setLoadingProfiles(false);
      });

    fetchFormTelegramConfig('livechat_alerts')
      .then((cfg) => {
        if (!active) return;
        if (cfg.botToken || cfg.chatId || cfg.enabled) {
          setTgEnabled(cfg.enabled);
          setTgBotToken(cfg.botToken);
          setTgChatId(cfg.chatId);
          if (cfg.enabled && cfg.botToken && cfg.chatId) {
            saveTelegramConfigToServer({
              formId: 'livechat_alerts',
              enabled: cfg.enabled,
              botToken: cfg.botToken,
              chatId: cfg.chatId,
            })
              .then((ok) => {
                if (active && ok) setTgServerConfigured(true);
              })
              .catch(() => {});
          }
        }
      })
      .catch(() => {});

    checkLiveChatTelegramStatus()
      .then((st) => {
        if (!active) return;
        setTgServerConfigured(st.configured);
        setTgEnvSource(st.source === 'env');
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, []);

  const selectProfile = (id: string) => {
    const found = profiles.find((p) => p.id === id);
    if (!found) return;
    setActiveProfileId(found.id);
    setDraftSettings({ ...found });
  };

  const replaceProfileInState = (updated: LiveChatSettings) => {
    setProfiles((prev) => {
      const exists = prev.some((p) => p.id === updated.id);
      const next = exists ? prev.map((p) => (p.id === updated.id ? updated : p)) : [...prev, updated];
      return next.sort((a, b) => {
        if (a.id === LIVE_CHAT_CONFIG_ID) return -1;
        if (b.id === LIVE_CHAT_CONFIG_ID) return 1;
        return a.brandTitle.localeCompare(b.brandTitle);
      });
    });
  };

  const handleCreateCompanyLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newCompanyName.trim();
    if (!cleanName) {
      onNotify?.('কোম্পানির নাম লিখুন।', 'error');
      return;
    }
    const slug = sanitizeChatBrandSlug(newCompanySlug.trim() || cleanName);
    if (!slug || slug.length < 2 || slug === LIVE_CHAT_CONFIG_ID) {
      onNotify?.('সঠিক ইংলিশ লিংক কোড (কমপক্ষে ২ অক্ষর, যেমন: jeetbuzz) লিখুন।', 'error');
      return;
    }
    if (profiles.some((p) => p.id === slug)) {
      onNotify?.('এই লিংক কোডটি আগে থেকেই আছে। ভিন্ন কোড লিখুন।', 'error');
      return;
    }

    setCreatingBrand(true);
    try {
      const base = profiles.find((p) => p.id === LIVE_CHAT_CONFIG_ID) || DEFAULT_LIVE_CHAT_SETTINGS;
      const created: LiveChatSettings = {
        ...base,
        id: slug,
        brandTitle: cleanName.slice(0, 80),
        agentLabel: `${cleanName} Live Agent`.slice(0, 80),
        welcomeHeading: `${cleanName} -এ আপনাকে স্বাগতম`.slice(0, 140),
        welcomeSubtitle: (newCompanySubtitle.trim() || `${cleanName} ২৪/৭ অনলাইন কাস্টমার সার্ভিস!`).slice(0, 200),
        primaryColor: newCompanyColor || '#6366F1',
      };
      await saveLiveChatSettings(buildFullSettingsPayload(created), slug);
      replaceProfileInState(created);
      setActiveProfileId(slug);
      setDraftSettings(created);
      setNewCompanyName('');
      setNewCompanySlug('');
      setNewCompanySubtitle('');
      onNotify?.(`"${cleanName}" কোম্পানির নতুন লাইভ চ্যাট লিংক তৈরি হয়েছে!`, 'success');
    } catch {
      onNotify?.('নতুন লাইভ চ্যাট লিংক তৈরি করা যায়নি।', 'error');
    } finally {
      setCreatingBrand(false);
    }
  };

  const handleDeleteCompanyLink = async () => {
    if (!confirmDeleteBrandId || deletingBrandId) return;
    setDeletingBrandId(confirmDeleteBrandId);
    try {
      await deleteLiveChatProfile(confirmDeleteBrandId);
      setProfiles((prev) => prev.filter((p) => p.id !== confirmDeleteBrandId));
      if (activeProfileId === confirmDeleteBrandId) {
        const def = profiles.find((p) => p.id === LIVE_CHAT_CONFIG_ID) || DEFAULT_LIVE_CHAT_SETTINGS;
        setActiveProfileId(def.id);
        setDraftSettings(def);
      }
      onNotify?.('লাইভ চ্যাট লিংকটি ডিলিট করা হয়েছে।', 'success');
    } catch {
      onNotify?.('লিংকটি ডিলিট করা যায়নি।', 'error');
    } finally {
      setDeletingBrandId(null);
      setConfirmDeleteBrandId(null);
    }
  };

  const persistAutoFormDraft = async (next: LiveChatSettings, okMsg: string) => {
    setDraftSettings(next);
    setSavingAutoForm(true);
    try {
      await saveLiveChatSettings(buildFullSettingsPayload(next), activeProfileId);
      replaceProfileInState({ ...next, id: activeProfileId });
      onNotify?.(okMsg, 'success');
    } catch {
      onNotify?.('অটো ফর্ম সেটিংস সেভ করা যায়নি।', 'error');
    } finally {
      setSavingAutoForm(false);
    }
  };

  const handleAddAutoFormRule = async () => {
    const kw = newRuleKeywords.trim();
    if (!kw) {
      onNotify?.('অন্তত একটি কীওয়ার্ড লিখুন (যেমন: ডিপোজিট, deposit)।', 'error');
      return;
    }
    const targetForm = activePublicForms.find((f) => f.slug === newRuleFormSlug);
    if (!targetForm) {
      onNotify?.('একটি সক্রিয় পাবলিক ফর্ম নির্বাচন করুন।', 'error');
      return;
    }
    const existing = draftSettings.autoFormRules || [];
    if (existing.length >= 20) {
      onNotify?.('সর্বোচ্চ ২০টি অটো ফর্ম রুল যোগ করা যাবে।', 'error');
      return;
    }
    const newRule: AutoFormRule = {
      id: `rule_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      keywords: kw,
      formSlug: targetForm.slug,
      formTitle: targetForm.title || targetForm.name || targetForm.slug,
      prompt: newRulePrompt.trim(),
      enabled: true,
    };
    const next: LiveChatSettings = {
      ...draftSettings,
      autoFormEnabled: true,
      autoFormRules: [...existing, newRule],
    };
    setNewRuleKeywords('');
    setNewRuleFormSlug('');
    setNewRulePrompt('');
    await persistAutoFormDraft(next, 'নতুন অটো ফর্ম রুল যোগ ও সেভ হয়েছে!');
  };

  const handleToggleAutoFormRule = async (id: string) => {
    const next: LiveChatSettings = {
      ...draftSettings,
      autoFormRules: (draftSettings.autoFormRules || []).map((r) =>
        r.id === id ? { ...r, enabled: !r.enabled } : r,
      ),
    };
    await persistAutoFormDraft(next, 'রুলের অবস্থা আপডেট ও সেভ হয়েছে।');
  };

  const handleDeleteAutoFormRule = async (id: string) => {
    const next: LiveChatSettings = {
      ...draftSettings,
      autoFormRules: (draftSettings.autoFormRules || []).filter((r) => r.id !== id),
    };
    await persistAutoFormDraft(next, 'অটো ফর্ম রুল মুছে সেভ করা হয়েছে।');
  };

  const handleSaveWidgetDesign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingDesign) return;
    setSavingDesign(true);
    try {
      const payload = buildFullSettingsPayload(draftSettings);
      await saveLiveChatSettings(payload, activeProfileId);
      replaceProfileInState({ ...draftSettings, id: activeProfileId });
      onNotify?.(`"${draftSettings.brandTitle}"-এর ডিজাইন ও কোম্পানির নাম সেভ হয়েছে!`, 'success');
    } catch {
      onNotify?.('ডিজাইন সংরক্ষণ করা যায়নি।', 'error');
    } finally {
      setSavingDesign(false);
    }
  };

  const handleSaveLiveChatSheetSettings = async () => {
    if (savingSheetCfg) return;
    setSavingSheetCfg(true);
    try {
      const payload = buildFullSettingsPayload(draftSettings);
      await saveLiveChatSettings(payload, activeProfileId);
      replaceProfileInState({ ...draftSettings, id: activeProfileId });
      if (activeProfileId === LIVE_CHAT_CONFIG_ID) {
        await syncLiveChatSheetConfigToServer({
          enabled: payload.sheetSyncEnabled !== false,
          sheetTitle: payload.sheetTitle || 'Live Chat SMS',
          appsScriptUrl: payload.sheetAppsScriptUrl || '',
        });
      }
      onNotify?.('লাইভ চ্যাট Google Sheet সেটিংস সেভ হয়েছে।', 'success');
    } catch {
      onNotify?.('Google Sheet সেটিংস সেভ করা যায়নি।', 'error');
    } finally {
      setSavingSheetCfg(false);
    }
  };

  const handleTestLiveChatSheet = async () => {
    if (testingSheetCfg) return;
    setTestingSheetCfg(true);
    try {
      const res = await testLiveChatSheetConnection({
        sheetTitle: draftSettings.sheetTitle || 'Live Chat SMS',
        appsScriptUrl: draftSettings.sheetAppsScriptUrl || '',
      });
      if (res.ok) {
        onNotify?.(`"${res.sheetTitle || 'Live Chat SMS'}" ট্যাবে টেস্ট সারি পাঠানো হয়েছে!`, 'success');
      } else {
        onNotify?.(res.error || 'টেস্ট সারি পাঠানো যায়নি।', 'error');
      }
    } finally {
      setTestingSheetCfg(false);
    }
  };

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

  const handleSaveGeneral = async () => {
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

  const renderProfileSelector = () => (
    <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="flex items-center gap-2 min-w-0">
        <Building2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
        <div className="min-w-0">
          <p className="text-xs font-bold text-slate-900 dark:text-white">
            কোন কোম্পানির লাইভ চ্যাট সম্পাদনা করছেন
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate font-mono">
            {buildChatLinkUrl(activeProfileId)}
          </p>
        </div>
      </div>
      <select
        value={activeProfileId}
        onChange={(e) => selectProfile(e.target.value)}
        className="px-3 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white shrink-0"
      >
        {profiles.map((p) => (
          <option key={p.id} value={p.id}>
            {p.brandTitle} {p.id === LIVE_CHAT_CONFIG_ID ? '(ডিফল্ট)' : `(${p.id})`}
          </option>
        ))}
      </select>
    </div>
  );

  return (
    <div className="space-y-5 max-w-4xl">
      <div className="pb-4 border-b border-slate-200 dark:border-slate-800">
        <h2 className="text-2xl font-bold text-slate-900 dark:text-white">অ্যাডমিন সেটিংস</h2>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          কোম্পানির নাম পরিবর্তন, মাল্টি লাইভ চ্যাট লিংক তৈরি, অটো ফর্ম, উইজেট ডিজাইন, Telegram এবং Google Sheet এখান থেকে নিয়ন্ত্রণ করুন।
        </p>
      </div>

      {/* Unified Settings Navigation Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {SETTINGS_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors border ${
                active
                  ? 'bg-[#4F46E5] text-white border-[#4F46E5] shadow-sm'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* ---------------- TAB 1: GENERAL SETTINGS ---------------- */}
      {activeTab === 'general' && (
        <div className="space-y-5">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                প্রতিষ্ঠান / অ্যাডমিন ড্যাশবোর্ডের নাম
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
              onClick={handleSaveGeneral}
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium disabled:opacity-60"
            >
              <Save className="w-4 h-4" />
              {saving ? 'সংরক্ষণ হচ্ছে...' : 'সেটিংস সংরক্ষণ করুন'}
            </button>
          </div>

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
      )}

      {/* ---------------- TAB 2: COMPANY NAME & MULTI LIVE CHAT LINKS ---------------- */}
      {activeTab === 'brands' && (
        <div className="space-y-5">
          {/* Create New Company Live Chat Link */}
          <form
            onSubmit={handleCreateCompanyLink}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
          >
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Plus className="w-4 h-4 text-[#4F46E5]" />
                নতুন কোম্পানি / মাল্টি লাইভ চ্যাট লিংক তৈরি করুন
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                একাধিক কোম্পানির জন্য আলাদা আলাদা নাম, রঙ ও লাইভ চ্যাট লিংক তৈরি করুন। প্রতিটি লিংকের চ্যাট একই অ্যাডমিন ইনবক্সে আলাদা নামসহ আসবে।
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  কোম্পানির নাম *
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={newCompanyName}
                  onChange={(e) => {
                    const val = e.target.value;
                    setNewCompanyName(val);
                    if (!newCompanySlug) {
                      const auto = sanitizeChatBrandSlug(val);
                      if (auto) setNewCompanySlug(auto);
                    }
                  }}
                  placeholder="যেমন: JeetBuzz বা VIP Support"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  লিংক কোড (ইংরেজি অক্ষর) *
                </label>
                <input
                  type="text"
                  maxLength={48}
                  value={newCompanySlug}
                  onChange={(e) => setNewCompanySlug(sanitizeChatBrandSlug(e.target.value))}
                  placeholder="যেমন: jeetbuzz বা vip-support"
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  সাবটাইটেল / অফার লাইন (ঐচ্ছিক)
                </label>
                <input
                  type="text"
                  maxLength={200}
                  value={newCompanySubtitle}
                  onChange={(e) => setNewCompanySubtitle(e.target.value)}
                  placeholder="যেমন: ২৪/৭ দ্রুত ও নিরাপদ কাস্টমার সার্ভিস"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  থিম কালার
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={newCompanyColor}
                    onChange={(e) => setNewCompanyColor(e.target.value)}
                    className="w-10 h-9 rounded border border-slate-200 dark:border-slate-700 cursor-pointer shrink-0"
                  />
                  <input
                    type="text"
                    maxLength={20}
                    value={newCompanyColor}
                    onChange={(e) => setNewCompanyColor(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
              </div>
            </div>

            {newCompanySlug && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                তৈরি হবে: {buildChatLinkUrl(newCompanySlug)}
              </p>
            )}

            <button
              type="submit"
              disabled={creatingBrand}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#4F46E5] hover:bg-[#4338CA] text-white text-xs font-semibold disabled:opacity-60"
            >
              {creatingBrand ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
              নতুন লিংক তৈরি করুন
            </button>
          </form>

          {/* All Company Live Chat Links List */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3.5">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              তৈরি করা সকল লাইভ চ্যাট লিংক ({profiles.length})
            </h3>

            {loadingProfiles ? (
              <div className="py-6 flex justify-center">
                <Loader2 className="w-5 h-5 animate-spin text-[#4F46E5]" />
              </div>
            ) : (
              <div className="space-y-3">
                {profiles.map((p) => {
                  const link = buildChatLinkUrl(p.id);
                  const isDefault = p.id === LIVE_CHAT_CONFIG_ID;
                  const isSelected = activeProfileId === p.id;
                  return (
                    <div
                      key={p.id}
                      className={`rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                        isSelected
                          ? 'border-[#6366F1] bg-indigo-50/40 dark:bg-indigo-950/20'
                          : 'border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/40'
                      }`}
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <div
                          className="w-10 h-10 rounded-xl flex items-center justify-center text-white font-bold text-sm shrink-0 shadow-sm"
                          style={{ backgroundColor: p.primaryColor || '#6366F1' }}
                        >
                          {(p.brandTitle || 'C').charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                              {p.brandTitle}
                            </p>
                            {isDefault && (
                              <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 text-[10px] font-semibold">
                                ডিফল্ট
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                            {link}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {p.isOnline ? 'অনলাইন' : 'অফলাইন'} · অটো ফর্ম: {p.autoFormEnabled ? 'চালু' : 'বন্ধ'}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                        <button
                          type="button"
                          onClick={() => handleCopyText(link, `lnk_${p.id}`, `"${p.brandTitle}" চ্যাট লিংক কপি হয়েছে!`)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50"
                        >
                          {copiedKey === `lnk_${p.id}` ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                          কপি
                        </button>
                        {onOpenLiveChatLink && (
                          <button
                            type="button"
                            onClick={() => onOpenLiveChatLink(isDefault ? undefined : p.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            খুলুন
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            selectProfile(p.id);
                            setActiveTab('design');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#4F46E5] hover:bg-[#4338CA] text-white text-xs font-semibold"
                        >
                          <Palette className="w-3.5 h-3.5" />
                          নাম / ডিজাইন
                        </button>
                        {!isDefault && (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteBrandId(p.id)}
                            className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                            title="লিংক ডিলিট করুন"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ---------------- TAB 3: AUTO FORM SENDER ---------------- */}
      {activeTab === 'autoform' && (
        <div className="space-y-4">
          {renderProfileSelector()}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
            <div className="flex items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  অটো ফর্ম সেন্ডার ({draftSettings.brandTitle})
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  নতুন চ্যাট বা কীওয়ার্ড মিললে স্বয়ংক্রিয়ভাবে ফর্ম চ্যাটে ওপেন হবে।
                </p>
              </div>
              <button
                type="button"
                disabled={savingAutoForm}
                onClick={() => {
                  const next = { ...draftSettings, autoFormEnabled: !draftSettings.autoFormEnabled };
                  void persistAutoFormDraft(
                    next,
                    next.autoFormEnabled ? 'অটো ফর্ম সেন্ডার চালু ও সেভ হয়েছে!' : 'অটো ফর্ম সেন্ডার বন্ধ ও সেভ হয়েছে।',
                  );
                }}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors shrink-0 ${
                  draftSettings.autoFormEnabled
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
                }`}
              >
                {draftSettings.autoFormEnabled ? 'চালু' : 'বন্ধ'}
              </button>
            </div>

            <div className="space-y-2.5 pb-4 border-b border-slate-100 dark:border-slate-800">
              <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                ১. নতুন চ্যাটে ওয়েলকাম অটো ফর্ম
              </p>
              <select
                value={draftSettings.welcomeAutoFormSlug || ''}
                onChange={(e) => {
                  const slug = e.target.value;
                  const picked = activePublicForms.find((f) => f.slug === slug);
                  const next: LiveChatSettings = {
                    ...draftSettings,
                    autoFormEnabled: slug ? true : draftSettings.autoFormEnabled,
                    welcomeAutoFormSlug: slug,
                    welcomeAutoFormTitle: picked ? picked.title || picked.name || picked.slug : '',
                  };
                  void persistAutoFormDraft(
                    next,
                    slug ? 'ওয়েলকাম অটো ফর্ম সেট ও সেভ হয়েছে!' : 'ওয়েলকাম অটো ফর্ম সরানো হয়েছে।',
                  );
                }}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
              >
                <option value="">কোনো ওয়েলকাম ফর্ম নেই</option>
                {activePublicForms.map((f) => (
                  <option key={f.id} value={f.slug}>
                    {f.title || f.name || f.slug}
                  </option>
                ))}
              </select>
              {draftSettings.welcomeAutoFormSlug && (
                <input
                  type="text"
                  maxLength={220}
                  value={draftSettings.welcomeAutoFormPrompt || ''}
                  onChange={(e) =>
                    setDraftSettings((p) => ({ ...p, welcomeAutoFormPrompt: e.target.value }))
                  }
                  placeholder="ঐচ্ছিক নির্দেশনা (যেমন: দ্রুত সমাধানের জন্য ফর্মটি পূরণ করুন)"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                />
              )}
            </div>

            <div className="space-y-3">
              <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                ২. কীওয়ার্ড ভিত্তিক অটো ফর্ম ({(draftSettings.autoFormRules || []).length}/20)
              </p>

              {(draftSettings.autoFormRules || []).length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/60 border border-dashed border-slate-200 dark:border-slate-700 rounded-lg px-4 py-3">
                  এখনো কোনো রুল যোগ করা হয়নি। নিচে কীওয়ার্ড ও ফর্ম নির্বাচন করে যোগ করুন।
                </p>
              ) : (
                <div className="space-y-2.5">
                  {(draftSettings.autoFormRules || []).map((rule) => (
                    <div
                      key={rule.id}
                      className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 p-3 flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          {rule.formTitle || rule.formSlug}
                        </p>
                        <p className="text-[11px] text-slate-600 dark:text-slate-400 break-words">
                          কীওয়ার্ড: {rule.keywords}
                        </p>
                        {rule.prompt && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
                            {rule.prompt}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleToggleAutoFormRule(rule.id)}
                          className={`px-2 py-1 rounded text-[10px] font-semibold ${
                            rule.enabled
                              ? 'bg-emerald-600 text-white'
                              : 'bg-slate-300 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {rule.enabled ? 'চালু' : 'বন্ধ'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteAutoFormRule(rule.id)}
                          className="p-1.5 rounded text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                          title="রুল মুছুন"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-4 space-y-2.5 bg-slate-50/40 dark:bg-slate-800/30">
                <p className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  নতুন অটো রুল যোগ করুন
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {['উইথড্রয়াল পাসওয়ার্ড', 'ডিপোজিট', 'উইথড্র', 'পাসওয়ার্ড', 'ভেরিফাই'].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() =>
                        setNewRuleKeywords((prev) =>
                          prev.trim() ? `${prev.trim()}, ${preset}` : preset,
                        )
                      }
                      className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      + {preset}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  maxLength={200}
                  value={newRuleKeywords}
                  onChange={(e) => setNewRuleKeywords(e.target.value)}
                  placeholder="কীওয়ার্ড (কমা দিয়ে লিখুন: deposit, ডিপোজিট)"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                />
                <select
                  value={newRuleFormSlug}
                  onChange={(e) => setNewRuleFormSlug(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                >
                  <option value="">পাবলিক ফর্ম নির্বাচন করুন...</option>
                  {activePublicForms.map((f) => (
                    <option key={f.id} value={f.slug}>
                      {f.title || f.name || f.slug}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  maxLength={220}
                  value={newRulePrompt}
                  onChange={(e) => setNewRulePrompt(e.target.value)}
                  placeholder="ফর্মের সাথে বার্তা (ঐচ্ছিক)"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                />
                <button
                  type="button"
                  onClick={handleAddAutoFormRule}
                  className="inline-flex items-center gap-1.5 py-2 px-4 rounded-lg border border-indigo-200 dark:border-indigo-800 text-[#4F46E5] dark:text-indigo-300 bg-white dark:bg-slate-900 hover:bg-indigo-50 text-xs font-semibold"
                >
                  <Plus className="w-3.5 h-3.5" />
                  রুল যোগ করুন
                </button>
              </div>
            </div>

            {activePublicForms.length === 0 && (
              <p className="text-xs text-amber-700 dark:text-amber-400">
                কোনো সক্রিয় পাবলিক ফর্ম পাওয়া যায়নি। ফর্ম বিল্ডার থেকে একটি ফর্ম Public ও Active করুন।
              </p>
            )}

            <button
              type="button"
              disabled={savingAutoForm}
              onClick={() =>
                void persistAutoFormDraft(draftSettings, 'অটো ফর্ম সেন্ডার সেটিংস সেভ হয়েছে!')
              }
              className="inline-flex items-center gap-2 py-2.5 px-5 rounded-lg text-white text-xs font-semibold disabled:opacity-60"
              style={{ backgroundColor: draftSettings.primaryColor || '#6366F1' }}
            >
              {savingAutoForm ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
              অটো ফর্ম সেটিংস সেভ করুন
            </button>
          </div>
        </div>
      )}

      {/* ---------------- TAB 4: WIDGET DESIGN & COMPANY NAME ---------------- */}
      {activeTab === 'design' && (
        <div className="space-y-4">
          {renderProfileSelector()}
          <div className="grid grid-cols-1 md:grid-cols-5 gap-5">
            <form
              onSubmit={handleSaveWidgetDesign}
              className="md:col-span-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3.5"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    কোম্পানি / ব্র্যান্ড নাম
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    value={draftSettings.brandTitle}
                    onChange={(e) => setDraftSettings((p) => ({ ...p, brandTitle: e.target.value }))}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    এজেন্ট নাম
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    value={draftSettings.agentLabel}
                    onChange={(e) => setDraftSettings((p) => ({ ...p, agentLabel: e.target.value }))}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  ওয়েলকাম হেডিং
                </label>
                <input
                  type="text"
                  maxLength={140}
                  value={draftSettings.welcomeHeading}
                  onChange={(e) => setDraftSettings((p) => ({ ...p, welcomeHeading: e.target.value }))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  সাবটাইটেল / অফার লাইন
                </label>
                <input
                  type="text"
                  maxLength={200}
                  value={draftSettings.welcomeSubtitle || ''}
                  onChange={(e) => setDraftSettings((p) => ({ ...p, welcomeSubtitle: e.target.value }))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  স্বাগতম বার্তা
                </label>
                <textarea
                  rows={2}
                  maxLength={300}
                  value={draftSettings.welcomeBody || ''}
                  onChange={(e) => setDraftSettings((p) => ({ ...p, welcomeBody: e.target.value }))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    অতিরিক্ত এজেন্ট (+সংখ্যা)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={999}
                    value={draftSettings.extraAgentsCount}
                    onChange={(e) =>
                      setDraftSettings((p) => ({ ...p, extraAgentsCount: Number(e.target.value) || 0 }))
                    }
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    থিম কালার
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={draftSettings.primaryColor || '#6366F1'}
                      onChange={(e) => setDraftSettings((p) => ({ ...p, primaryColor: e.target.value }))}
                      className="w-10 h-9 rounded border border-slate-200 dark:border-slate-700 cursor-pointer shrink-0"
                    />
                    <input
                      type="text"
                      maxLength={20}
                      value={draftSettings.primaryColor || '#6366F1'}
                      onChange={(e) => setDraftSettings((p) => ({ ...p, primaryColor: e.target.value }))}
                      className="w-full px-2.5 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                    />
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between py-1">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  লাইভ চ্যাট অনলাইন স্ট্যাটাস
                </span>
                <button
                  type="button"
                  onClick={() => setDraftSettings((p) => ({ ...p, isOnline: !p.isOnline }))}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors ${
                    draftSettings.isOnline
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {draftSettings.isOnline ? 'অনলাইন' : 'অফলাইন'}
                </button>
              </div>

              <button
                type="submit"
                disabled={savingDesign}
                className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-lg text-white text-xs font-semibold disabled:opacity-60"
                style={{ backgroundColor: draftSettings.primaryColor || '#6366F1' }}
              >
                {savingDesign ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                ডিজাইন ও নাম সংরক্ষণ করুন
              </button>
            </form>

            {/* Live Preview */}
            <div className="md:col-span-2">
              <div className="rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-700 shadow-sm sticky top-20">
                <div
                  className="p-4 text-white relative"
                  style={{
                    background: `linear-gradient(165deg, ${draftSettings.primaryColor || '#6366F1'} 0%, #9E97FF 55%, #EEF0FF 100%)`,
                  }}
                >
                  <div className="flex items-center justify-between mb-4">
                    <div className="w-8 h-8 rounded-lg bg-[#2596FF] flex items-center justify-center shadow-sm">
                      <Globe className="w-4 h-4 text-white" />
                    </div>
                    <div className="flex items-center -space-x-1.5">
                      {previewAvatars.map((av) => (
                        <img
                          key={av.id}
                          src={av.imageUrl}
                          alt={av.name}
                          referrerPolicy="no-referrer"
                          className="w-6 h-6 rounded-full object-cover border border-white bg-slate-200"
                        />
                      ))}
                      <span className="w-6 h-6 rounded-full bg-white/95 border border-white flex items-center justify-center text-[8px] font-bold text-slate-700 tabular-nums">
                        +{draftSettings.extraAgentsCount}
                      </span>
                    </div>
                  </div>
                  <p className="text-sm font-extrabold leading-snug drop-shadow-sm">
                    ✨ {draftSettings.welcomeHeading || 'স্বাগতম'} ✨
                  </p>
                  {draftSettings.welcomeSubtitle && (
                    <p className="text-[11px] text-white/95 mt-0.5 truncate">
                      {draftSettings.welcomeSubtitle}
                    </p>
                  )}
                  <div className="mt-3.5 bg-white rounded-xl p-3 text-slate-800 shadow-sm space-y-2">
                    <div className="flex items-start gap-2">
                      <div
                        className="w-7 h-7 rounded-full flex items-center justify-center text-white shrink-0"
                        style={{ backgroundColor: draftSettings.primaryColor || '#6366F1' }}
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-[11px] font-bold text-slate-900 truncate">
                          ✨ {draftSettings.brandTitle} - এ স্বাগতম
                        </p>
                        <p className="text-[10px] text-slate-500 line-clamp-2 leading-tight">
                          {draftSettings.welcomeBody}
                        </p>
                      </div>
                    </div>
                    <p className="text-[10px] text-emerald-600 font-medium flex items-center gap-1">
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          draftSettings.isOnline ? 'bg-emerald-500' : 'bg-slate-400'
                        }`}
                      />
                      {draftSettings.isOnline
                        ? draftSettings.replyHint || 'Online now'
                        : 'Offline — leave a message'}
                    </p>
                    <div className="flex justify-center pt-1">
                      <div
                        className="inline-flex items-center justify-center px-5 py-1.5 rounded-full text-white text-[11px] font-bold"
                        style={{ backgroundColor: draftSettings.primaryColor || '#6366F1' }}
                      >
                        Start Conversation
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ---------------- TAB 5: TELEGRAM & GOOGLE SHEET ---------------- */}
      {activeTab === 'integrations' && (
        <div className="space-y-5">
          {/* Admin Telegram Bot Settings */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Bell className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                  Telegram Bot নোটিফিকেশন সেটআপ
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  নতুন কাস্টমার চ্যাট শুরু করলেই সাথে সাথে অ্যাডমিন লিংকসহ Telegram-এ নোটিফিকেশন যাবে।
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
              সুরক্ষার জন্য বট টোকেন শুধুমাত্র অ্যাডমিন-প্রোটেক্টেড ডাটাবেজ ও সার্ভারেই সংরক্ষিত থাকে। Vercel-এ লাইভ সাইটের জন্য Project Settings → Environment Variables-এ <span className="font-mono">LIVECHAT_TELEGRAM_BOT_TOKEN</span> ও <span className="font-mono">LIVECHAT_TELEGRAM_CHAT_ID</span> যুক্ত করে Redeploy করুন।
            </p>
          </div>

          {/* Live Chat Google Sheet Auto-Save Card */}
          <div className="space-y-3">
            {renderProfileSelector()}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <h3 className="text-base font-bold text-slate-900 dark:text-white truncate">
                    Google Sheet অটো-সেভ ({draftSettings.brandTitle})
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setDraftSettings((p) => ({
                      ...p,
                      sheetSyncEnabled: p.sheetSyncEnabled === false ? true : false,
                    }))
                  }
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors shrink-0 ${
                    draftSettings.sheetSyncEnabled !== false
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {draftSettings.sheetSyncEnabled !== false ? 'চালু' : 'বন্ধ'}
                </button>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                কাস্টমার ও এজেন্টের প্রতিটি লাইভ চ্যাট SMS স্বয়ংক্রিয়ভাবে নিচের Google Sheet ট্যাবে জমা হবে।
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    ওয়ার্কশিট ট্যাবের নাম
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    value={draftSettings.sheetTitle ?? 'Live Chat SMS'}
                    onChange={(e) => setDraftSettings((p) => ({ ...p, sheetTitle: e.target.value }))}
                    placeholder="Live Chat SMS"
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    কাস্টম Apps Script URL (ঐচ্ছিক)
                  </label>
                  <input
                    type="url"
                    maxLength={300}
                    value={draftSettings.sheetAppsScriptUrl || ''}
                    onChange={(e) =>
                      setDraftSettings((p) => ({ ...p, sheetAppsScriptUrl: e.target.value }))
                    }
                    placeholder="ফাঁকা রাখলে ডিফল্ট শিট ব্যবহার হবে"
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={savingSheetCfg}
                  onClick={handleSaveLiveChatSheetSettings}
                  className="inline-flex items-center gap-1.5 py-2 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-60"
                >
                  {savingSheetCfg ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                  সেভ করুন
                </button>
                <button
                  type="button"
                  disabled={testingSheetCfg}
                  onClick={handleTestLiveChatSheet}
                  className="inline-flex items-center gap-1.5 py-2 px-4 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
                >
                  {testingSheetCfg ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                  টেস্ট পাঠান
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void handleCopyText(
                      APPS_SCRIPT_DRIVE_SHEETS_CODE,
                      'gas_code',
                      'Google Drive + Sheets Apps Script কোড কপি হয়েছে!',
                    )
                  }
                  className="inline-flex items-center gap-1.5 py-2 px-3.5 rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/30 hover:bg-emerald-100/70 text-xs font-semibold text-emerald-700 dark:text-emerald-300"
                >
                  <Copy className="w-3.5 h-3.5" />
                  Drive + Sheets কোড কপি
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Brand Link Confirmation Modal */}
      {confirmDeleteBrandId && (
        <div className="fixed inset-0 z-50 bg-slate-950/55 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4 shadow-xl">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              লাইভ চ্যাট লিংকটি ডিলিট করবেন?
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              এই কোম্পানির কাস্টম লাইভ চ্যাট লিংকটি মুছে যাবে। আগের চ্যাট মেসেজগুলো ইনবক্সে নিরাপদ থাকবে।
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={Boolean(deletingBrandId)}
                onClick={() => setConfirmDeleteBrandId(null)}
                className="px-3.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                বাতিল
              </button>
              <button
                type="button"
                disabled={Boolean(deletingBrandId)}
                onClick={handleDeleteCompanyLink}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold disabled:opacity-60"
              >
                {deletingBrandId && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                ডিলিট করুন
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
