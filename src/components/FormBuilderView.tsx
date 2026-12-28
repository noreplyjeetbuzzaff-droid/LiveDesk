import { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  Eye,
  EyeOff,
  FileSpreadsheet,
  GripVertical,
  KeyRound,
  Plus,
  RefreshCw,
  Save,
  Send,
  Share2,
  Trash2,
} from 'lucide-react';
import {
  createDefaultField,
  FIELD_PALETTE,
  FIELD_TYPE_LABEL_MAP,
} from '../lib/templates';
import {
  callAppsScript,
  checkTelegramServerStatus,
  DEFAULT_SPREADSHEET_ID,
  DEFAULT_SPREADSHEET_URL,
  requestServerUid,
  resolveAppsScriptUrl,
  saveTelegramConfigToServer,
  syncSheetHeaders,
  TELEGRAM_CHAT_ID_RE,
  TELEGRAM_TOKEN_RE,
  testTelegramNotification,
} from '../lib/api';
import { getAccessToken } from '../lib/firebase';
import {
  fetchFormTelegramConfig,
  saveFormTelegramConfig,
} from '../lib/firestoreService';
import { cleanSubmitButtonLabel, generateSafeSlug } from '../lib/validation';
import type {
  AutoIdCategory,
  DynamicForm,
  FieldType,
  FormField,
  FormTelegramConfig,
} from '../types/form';
import { PortalHeaderBanner } from './PortalHeaderBanner';

interface FormBuilderViewProps {
  initialForm: DynamicForm;
  isNew: boolean;
  saving: boolean;
  onSave: (form: DynamicForm, isNew: boolean) => Promise<void>;
  onCancel: () => void;
  onShare: (form: DynamicForm) => void;
  onNotify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

const ACCENT_PRESETS = [
  { label: 'পোর্টাল নীল (ডিফল্ট)', color: '#1D6FD8' },
  { label: 'টিল', color: '#0F766E' },
  { label: 'আকাশি', color: '#0284C7' },
  { label: 'রয়্যাল ব্লু', color: '#1E40AF' },
  { label: 'ইন্ডিগো', color: '#4F46E5' },
  { label: 'সবুজ', color: '#0D9488' },
];

export function FormBuilderView({
  initialForm,
  isNew,
  saving,
  onSave,
  onCancel,
  onShare,
  onNotify,
}: FormBuilderViewProps) {
  const [form, setForm] = useState<DynamicForm>(initialForm);
  const [selectedFieldId, setSelectedFieldId] = useState<string | null>(
    initialForm.fields[0]?.id || null,
  );
  const [inspectorTab, setInspectorTab] = useState<'field' | 'design' | 'uid'>('field');
  const [canvasMode, setCanvasMode] = useState<'build' | 'preview'>('build');
  const [draggingFieldIdx, setDraggingFieldIdx] = useState<number | null>(null);
  const [draggingPaletteType, setDraggingPaletteType] = useState<FieldType | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const [sampleUid, setSampleUid] = useState<string>('');
  const [testingUid, setTestingUid] = useState(false);
  const [syncingHeaders, setSyncingHeaders] = useState(false);
  const [telegramConfig, setTelegramConfig] = useState<FormTelegramConfig>({
    enabled: false,
    botToken: '',
    chatId: '',
  });
  const [showBotToken, setShowBotToken] = useState(false);
  const [loadingTelegram, setLoadingTelegram] = useState(false);
  const [savingTelegram, setSavingTelegram] = useState(false);
  const [testingTelegram, setTestingTelegram] = useState(false);
  const [telegramServerActive, setTelegramServerActive] = useState(false);

  useEffect(() => {
    let active = true;
    if (isNew || !initialForm.id) {
      setTelegramConfig({ enabled: false, botToken: '', chatId: '' });
      setTelegramServerActive(false);
      return;
    }
    setLoadingTelegram(true);
    fetchFormTelegramConfig(initialForm.id)
      .then(async (cfg) => {
        if (!active) return;
        setTelegramConfig(cfg);
        if (
          cfg.enabled &&
          TELEGRAM_TOKEN_RE.test(cfg.botToken.trim()) &&
          TELEGRAM_CHAT_ID_RE.test(cfg.chatId.trim())
        ) {
          const synced = await saveTelegramConfigToServer({
            formId: initialForm.id,
            enabled: cfg.enabled,
            botToken: cfg.botToken.trim(),
            chatId: cfg.chatId.trim(),
          });
          if (active) setTelegramServerActive(synced);
        } else {
          const status = await checkTelegramServerStatus(initialForm.id);
          if (active) setTelegramServerActive(status.enabled);
        }
      })
      .finally(() => {
        if (active) setLoadingTelegram(false);
      });
    return () => {
      active = false;
    };
  }, [initialForm.id, isNew]);

  const selectedField = form.fields.find((f) => f.id === selectedFieldId) || null;
  const autoIdFields = form.fields.filter((f) => f.type === 'auto_id');
  const passwordFields = form.fields.filter((f) => f.type === 'password');

  const addField = (type: FieldType, insertAt?: number) => {
    if (form.fields.length >= 50) {
      onNotify('একটি ফর্মে সর্বোচ্চ ৫০টি ফিল্ড যোগ করা যাবে।', 'error');
      return;
    }
    const newField = createDefaultField(type, form.fields);
    setForm((prev) => {
      const next = [...prev.fields];
      if (insertAt !== undefined && insertAt >= 0 && insertAt <= next.length) {
        next.splice(insertAt, 0, newField);
      } else {
        next.push(newField);
      }
      return { ...prev, fields: next };
    });
    setSelectedFieldId(newField.id);
    setInspectorTab('field');
    setCanvasMode('build');
  };

  const updateField = (id: string, patch: Partial<FormField>) => {
    setForm((prev) => ({
      ...prev,
      fields: prev.fields.map((f) => (f.id === id ? { ...f, ...patch } : f)),
    }));
  };

  const removeField = (id: string) => {
    setForm((prev) => {
      const next = prev.fields.filter((f) => f.id !== id);
      if (selectedFieldId === id) {
        setSelectedFieldId(next[0]?.id || null);
      }
      return { ...prev, fields: next };
    });
  };

  const duplicateField = (field: FormField) => {
    if (form.fields.length >= 50) return;
    const idx = form.fields.findIndex((f) => f.id === field.id);
    const copy: FormField = {
      ...JSON.parse(JSON.stringify(field)),
      id: `fld_${field.type}_${Date.now().toString(36)}`,
      label: `${field.label} (কপি)`,
    };
    setForm((prev) => {
      const next = [...prev.fields];
      next.splice(idx + 1, 0, copy);
      return { ...prev, fields: next };
    });
    setSelectedFieldId(copy.id);
  };

  const moveField = (fromIdx: number, toIdx: number) => {
    if (toIdx < 0 || toIdx >= form.fields.length || fromIdx === toIdx) return;
    setForm((prev) => {
      const next = [...prev.fields];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return { ...prev, fields: next };
    });
  };

  const handleCanvasDrop = (targetIdx?: number) => {
    if (draggingPaletteType) {
      addField(draggingPaletteType, targetIdx);
    } else if (draggingFieldIdx !== null) {
      const dest = targetIdx !== undefined ? targetIdx : form.fields.length - 1;
      moveField(draggingFieldIdx, dest > draggingFieldIdx ? dest - 1 : dest);
    }
    setDraggingPaletteType(null);
    setDraggingFieldIdx(null);
    setDropIndex(null);
  };

  const handleTestServerUid = async (field?: FormField) => {
    setTestingUid(true);
    try {
      const payload = await requestServerUid({
        formId: form.id,
        fieldId: field?.id || 'preview_uid',
        prefix: field?.autoIdPrefix || form.uidConfig.prefix,
        formatPattern: field?.autoIdFormat || form.uidConfig.formatPattern,
        randomLength: field?.autoIdLength || form.uidConfig.randomLength,
      });
      setSampleUid(payload.uid);
      onNotify(`সার্ভার থেকে টেস্ট UID তৈরি হয়েছে: ${payload.uid}`, 'success');
    } catch (err: any) {
      onNotify(err.message || 'টেস্ট UID তৈরি হয়নি।', 'error');
    } finally {
      setTestingUid(false);
    }
  };

  const handleSyncColumnsNow = async () => {
    setSyncingHeaders(true);
    try {
      let headers: string[] = [];
      let addedColumns = 0;
      let nextSheetTitle = form.sheetConfig?.sheetTitle || form.name.slice(0, 40) || 'Orders';
      let nextSpreadsheetUrl = form.sheetConfig?.spreadsheetUrl || DEFAULT_SPREADSHEET_URL;
      let nextSpreadsheetId = form.sheetConfig?.spreadsheetId || DEFAULT_SPREADSHEET_ID;
      let appsScriptUrl = form.sheetConfig?.appsScriptUrl;

      if (form.sheetConfig?.appsScriptUrl || !getAccessToken()) {
        const scriptUrl = resolveAppsScriptUrl(form.sheetConfig?.appsScriptUrl);
        const res = await callAppsScript(
          {
            action: 'sync_headers',
            sheetTitle: nextSheetTitle,
            fields: form.fields,
          },
          scriptUrl,
        );
        headers = Array.isArray(res.headers) ? res.headers : [];
        addedColumns = Number(res.addedColumns || 0);
        nextSheetTitle = res.sheetTitle || nextSheetTitle;
        nextSpreadsheetUrl = res.spreadsheetUrl || nextSpreadsheetUrl;
        appsScriptUrl = scriptUrl;
      } else {
        const res = await syncSheetHeaders({
          spreadsheetId: form.sheetConfig.spreadsheetId,
          sheetTitle: nextSheetTitle,
          fields: form.fields,
        });
        headers = res.headers;
        addedColumns = res.addedColumns;
      }

      setForm((prev) => ({
        ...prev,
        sheetConfig: {
          ...prev.sheetConfig,
          connected: true,
          mode: appsScriptUrl ? 'worksheet' : prev.sheetConfig.mode,
          spreadsheetId: nextSpreadsheetId,
          spreadsheetUrl: nextSpreadsheetUrl,
          sheetTitle: nextSheetTitle,
          syncedColumns: headers,
          lastSyncedAt: new Date().toISOString(),
          ...(appsScriptUrl ? { appsScriptUrl } : {}),
        },
      }));
      onNotify(
        addedColumns > 0
          ? `Google Sheets-এ ${addedColumns}টি নতুন কলাম স্বয়ংক্রিয়ভাবে যুক্ত হয়েছে।`
          : 'Google Sheets-এর সকল কলাম ইতিমধ্যে আপডেট আছে।',
        'success',
      );
    } catch (err: any) {
      onNotify(err.message || 'কলাম আপডেট করা যায়নি।', 'error');
    } finally {
      setSyncingHeaders(false);
    }
  };

  const persistTelegramSettings = async (targetFormId: string, silent = false): Promise<boolean> => {
    const clean: FormTelegramConfig = {
      enabled: Boolean(telegramConfig.enabled),
      botToken: telegramConfig.botToken.trim(),
      chatId: telegramConfig.chatId.trim(),
    };

    if (clean.enabled) {
      if (!TELEGRAM_TOKEN_RE.test(clean.botToken)) {
        if (!silent) onNotify('সঠিক Telegram Bot Token লিখুন।', 'error');
        return false;
      }
      if (!TELEGRAM_CHAT_ID_RE.test(clean.chatId)) {
        if (!silent) onNotify('সঠিক Telegram Chat ID লিখুন।', 'error');
        return false;
      }
    }

    await saveFormTelegramConfig(targetFormId, clean);
    const serverOk = await saveTelegramConfigToServer({
      formId: targetFormId,
      enabled: clean.enabled,
      botToken: clean.botToken,
      chatId: clean.chatId,
    });
    setTelegramServerActive(Boolean(serverOk && clean.enabled));
    if (!serverOk && !silent) {
      onNotify(
        'Firestore-এ সংরক্ষিত হয়েছে, কিন্তু সার্ভারে সিঙ্ক করা যায়নি। আবার চেষ্টা করুন।',
        'error',
      );
      return false;
    }
    return true;
  };

  const handleSaveTelegramClick = async () => {
    if (!form.id) {
      onNotify('প্রথমে ফর্মটি সংরক্ষণ করুন।', 'error');
      return;
    }
    setSavingTelegram(true);
    try {
      const ok = await persistTelegramSettings(form.id, false);
      if (ok) {
        onNotify('Telegram সেটিংস নিরাপদভাবে সংরক্ষিত হয়েছে।', 'success');
      }
    } catch (err: any) {
      onNotify(err?.message || 'Telegram সেটিংস সংরক্ষণ করা যায়নি।', 'error');
    } finally {
      setSavingTelegram(false);
    }
  };

  const handleTestTelegramClick = async () => {
    setTestingTelegram(true);
    try {
      const res = await testTelegramNotification({
        botToken: telegramConfig.botToken,
        chatId: telegramConfig.chatId,
        formTitle: form.title.trim() || form.name.trim() || 'ফর্ম',
      });
      if (res.ok) {
        onNotify('Telegram-এ টেস্ট মেসেজ সফলভাবে পাঠানো হয়েছে!', 'success');
      } else {
        onNotify(res.error || 'টেস্ট মেসেজ পাঠানো যায়নি।', 'error');
      }
    } finally {
      setTestingTelegram(false);
    }
  };

  const handleSaveClick = async () => {
    const cleanName = form.name.trim();
    if (!cleanName) {
      onNotify('ফর্মের নাম লিখুন।', 'error');
      return;
    }
    const cleanSlug = form.slug.trim().replace(/[^a-zA-Z0-9_\-]/g, '');
    if (cleanSlug.length < 2) {
      onNotify('ফর্মের ইউনিক URL কোডে কমপক্ষে ২টি ইংরেজি অক্ষর বা সংখ্যা দিন (যেমন: order1)।', 'error');
      return;
    }
    if (telegramConfig.enabled) {
      if (!TELEGRAM_TOKEN_RE.test(telegramConfig.botToken.trim())) {
        setInspectorTab('uid');
        onNotify('Telegram চালু রাখতে সঠিক Bot Token দিন।', 'error');
        return;
      }
      if (!TELEGRAM_CHAT_ID_RE.test(telegramConfig.chatId.trim())) {
        setInspectorTab('uid');
        onNotify('Telegram চালু রাখতে সঠিক Chat ID দিন।', 'error');
        return;
      }
    }
    await onSave(
      {
        ...form,
        name: cleanName,
        title: form.title.trim() || cleanName,
        slug: cleanSlug,
      },
      isNew,
    );
    if (
      telegramConfig.enabled ||
      telegramConfig.botToken.trim() ||
      telegramConfig.chatId.trim()
    ) {
      try {
        await persistTelegramSettings(form.id, true);
      } catch (err) {
        console.warn('Telegram secret save skipped:', err);
      }
    }
  };

  const handlePaletteGroup = (category: 'basic' | 'choice' | 'media' | 'smart', title: string) => {
    const items = FIELD_PALETTE.filter((p) => p.category === category);
    return (
      <div key={category} className="space-y-1.5">
        <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 px-1 pt-2">
          {title}
        </p>
        <div className="space-y-1">
          {items.map((item) => (
            <button
              key={item.type}
              type="button"
              draggable
              onDragStart={() => setDraggingPaletteType(item.type)}
              onDragEnd={() => {
                setDraggingPaletteType(null);
                setDropIndex(null);
              }}
              onClick={() => addField(item.type)}
              className="w-full text-left px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-teal-600 dark:hover:border-teal-500 hover:bg-teal-50/40 dark:hover:bg-teal-950/30 transition-colors cursor-grab active:cursor-grabbing group"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-800 dark:text-slate-100">
                  {item.labelBn}
                </span>
                <Plus className="w-3.5 h-3.5 text-slate-400 group-hover:text-teal-700 dark:group-hover:text-teal-400 shrink-0" />
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                {item.descriptionBn}
              </p>
            </button>
          ))}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Builder Toolbar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onCancel}
            className="text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 whitespace-nowrap shrink-0"
          >
            ← ফিরে যান
          </button>
          <input
            type="text"
            value={form.name}
            onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
            aria-label="ফর্মের নাম"
            placeholder="ফর্মের নাম লিখুন..."
            className="min-w-0 flex-1 text-base font-semibold bg-transparent border-b border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:border-teal-600 focus:outline-none text-slate-900 dark:text-white py-1"
          />
        </div>

        <div className="flex items-center flex-wrap gap-2 shrink-0">
          <div className="flex items-center gap-0.5 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => setCanvasMode('build')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                canvasMode === 'build'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              বিল্ডার
            </button>
            <button
              type="button"
              onClick={() => setCanvasMode('preview')}
              className={`inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                canvasMode === 'preview'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              প্রিভিউ
            </button>
          </div>

          {!isNew && (
            <button
              type="button"
              onClick={() => onShare(form)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <Share2 className="w-3.5 h-3.5" />
              লিংক
            </button>
          )}

          {form.sheetConfig?.connected && (
            <button
              type="button"
              onClick={handleSyncColumnsNow}
              disabled={syncingHeaders}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-emerald-200 dark:border-emerald-800 text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition-colors whitespace-nowrap disabled:opacity-60"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              {syncingHeaders ? 'সিঙ্ক হচ্ছে...' : 'কলাম আপডেট'}
            </button>
          )}

          <button
            type="button"
            onClick={handleSaveClick}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-60"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'সংরক্ষণ হচ্ছে...' : 'ফর্ম সংরক্ষণ করুন'}
          </button>
        </div>
      </div>

      {/* 3-Column Builder Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Left: Field Palette */}
        <aside className="xl:col-span-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2 max-h-[calc(100vh-12rem)] overflow-y-auto">
          <div className="pb-2 border-b border-slate-100 dark:border-slate-800">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              ফিল্ড তালিকা
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              ক্লিক করুন অথবা ক্যানভাসে টেনে আনুন
            </p>
          </div>
          {handlePaletteGroup('smart', 'স্মার্ট ইউনিক আইডি')}
          {handlePaletteGroup('basic', 'মৌলিক ইনপুট')}
          {handlePaletteGroup('choice', 'নির্বাচন ও মতামত')}
          {handlePaletteGroup('media', 'ফাইল ও ছবি')}
        </aside>

        {/* Center: Drag & Drop Canvas OR Live Preview */}
        <section
          className="xl:col-span-6 bg-slate-100/70 dark:bg-slate-950/60 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-4 sm:p-6 min-h-[540px]"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            handleCanvasDrop(dropIndex ?? undefined);
          }}
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            {/* Customizable Form Header */}
            {(() => {
              const accent = form.design.primaryColor || '#1D6FD8';
              const hStyle = form.design.headerStyle || 'portal';
              const isCenter = form.design.headerAlign === 'center';
              if (hStyle === 'portal') {
                return (
                  <PortalHeaderBanner
                    subtitle={form.design.bannerSubtitle || form.category || 'Fast Service Portal'}
                    title={form.title || 'ফর্মের শিরোনাম'}
                    description={form.description}
                    category={form.category}
                    primaryColor={accent}
                    logoUrl={form.design.headerLogoUrl}
                    align={form.design.headerAlign || 'left'}
                  />
                );
              }
              const solidBg = hStyle === 'solid';
              const softBg = hStyle === 'soft';
              return (
                <>
                  {hStyle === 'bar' && (
                    <div className="h-1.5 w-full" style={{ backgroundColor: accent }} />
                  )}
                  <div
                    style={
                      solidBg
                        ? { backgroundColor: accent }
                        : softBg
                        ? { backgroundColor: `${accent}14` }
                        : undefined
                    }
                    className={`p-6 border-b border-slate-100 dark:border-slate-800 space-y-2 ${
                      isCenter ? 'text-center' : 'text-left'
                    }`}
                  >
                    {form.design.headerLogoUrl && (
                      <img
                        src={form.design.headerLogoUrl}
                        alt="ফর্ম লোগো"
                        className={`h-12 w-auto object-contain rounded-md ${
                          isCenter ? 'mx-auto' : ''
                        }`}
                      />
                    )}
                    <p
                      className={`text-[10px] font-medium ${
                        solidBg ? 'text-white/85' : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {form.design.bannerSubtitle || form.category || 'অনলাইন ফর্ম'}
                    </p>
                    <h2
                      className={`text-[10px] font-bold ${
                        solidBg ? 'text-white' : 'text-slate-900 dark:text-white'
                      }`}
                    >
                      {form.title || 'ফর্মের শিরোনাম'}
                    </h2>
                    {form.description && (
                      <p
                        className={`text-[10px] leading-relaxed ${
                          solidBg ? 'text-white/90' : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {form.description}
                      </p>
                    )}
                  </div>
                </>
              );
            })()}

            {canvasMode === 'preview' ? (
              <div className="p-4 sm:p-5 space-y-3 bg-white">
                <div className="grid grid-cols-2 gap-x-2.5 gap-y-2.5 sm:gap-x-4 sm:gap-y-3">
                  {form.fields.map((field) => {
                    const isFull =
                      field.design?.width === 'full' ||
                      field.type === 'textarea' ||
                      field.type === 'file' ||
                      field.type === 'image';
                    return (
                      <div key={field.id} className={`min-w-0 ${isFull ? 'col-span-2' : 'col-span-1'}`}>
                        <label className="block text-[10px] font-semibold text-slate-700 mb-1 truncate">
                          {field.label}
                          {field.required && <span className="text-rose-500 ml-0.5">*</span>}
                        </label>
                        {field.type === 'textarea' ? (
                          <textarea
                            disabled
                            rows={2}
                            placeholder={field.placeholder}
                            className="w-full px-2.5 py-1.5 text-[10px] rounded-lg border border-slate-200 bg-white text-slate-700 placeholder:text-slate-400"
                          />
                        ) : field.type === 'dropdown' ? (
                          <select
                            disabled
                            className="w-full h-8 sm:h-9 px-2 text-[10px] rounded-lg border border-slate-200 bg-white text-slate-700"
                          >
                            <option>{field.placeholder || 'নির্বাচন করুন'}</option>
                            {(field.options || []).map((opt) => (
                              <option key={opt}>{opt}</option>
                            ))}
                          </select>
                        ) : field.type === 'radio' ? (
                          <div className="grid grid-cols-2 gap-1.5">
                            {(field.options || ['অপশন ১']).map((opt) => (
                              <label key={opt} className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-[10px] text-slate-700">
                                <input type="radio" disabled name={field.id} />
                                <span className="truncate">{opt}</span>
                              </label>
                            ))}
                          </div>
                        ) : field.type === 'checkbox' ? (
                          <div className="grid grid-cols-2 gap-1.5">
                            {field.options && field.options.length > 0 ? (
                              field.options.map((opt) => (
                                <label key={opt} className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-[10px] text-slate-700">
                                  <input type="checkbox" disabled />
                                  <span className="truncate">{opt}</span>
                                </label>
                              ))
                            ) : (
                              <label className="col-span-2 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-[10px] text-slate-700">
                                <input type="checkbox" disabled />
                                {field.label}
                              </label>
                            )}
                          </div>
                        ) : field.type === 'auto_id' ? (
                          <div className="h-8 sm:h-9 px-2.5 flex items-center text-[10px] font-mono rounded-lg border border-blue-200 bg-blue-50/50 text-blue-700 truncate">
                            {sampleUid || `${field.autoIdPrefix || 'ORD'}-2026-XXXXXX`}
                          </div>
                        ) : field.type === 'file' || field.type === 'image' ? (
                          <div className="px-3 py-3 text-center text-[10px] text-slate-500 rounded-lg border border-dashed border-slate-300 bg-slate-50/70">
                            {field.type === 'image' ? 'ছবি আপলোড করুন (JPG, PNG)' : 'ফাইল আপলোড করুন (PDF, DOC)'}
                          </div>
                        ) : (
                          <input
                            disabled
                            type={
                              field.type === 'mobile'
                                ? 'tel'
                                : field.type === 'confirm_id'
                                ? 'text'
                                : field.type === 'confirm_password'
                                ? 'password'
                                : field.type
                            }
                            placeholder={field.placeholder}
                            className="w-full h-8 sm:h-9 px-2.5 text-[10px] rounded-lg border border-slate-200 bg-white text-slate-700 placeholder:text-slate-400"
                          />
                        )}
                        {field.design?.helpText && (
                          <p className="text-[10px] text-slate-500 mt-0.5 leading-tight">
                            {field.design.helpText}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
                <button
                  type="button"
                  disabled
                  style={{ backgroundColor: form.design.primaryColor || '#1D6FD8' }}
                  className="w-full h-9 sm:h-10 rounded-lg text-white text-[10px] font-semibold opacity-95"
                >
                  {cleanSubmitButtonLabel(form.design.buttonLabel)}
                </button>
              </div>
            ) : (
              <div className="p-4 sm:p-5 space-y-2.5">
                {form.fields.length === 0 ? (
                  <div className="py-16 text-center space-y-2 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
                    <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                      এখানে এখনো কোনো ফিল্ড নেই
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      বাম পাশের ফিল্ড তালিকায় ক্লিক করুন অথবা এখানে টেনে ছেড়ে দিন।
                    </p>
                  </div>
                ) : (
                  form.fields.map((field, idx) => {
                    const isSelected = field.id === selectedFieldId;
                    return (
                      <div
                        key={field.id}
                        draggable
                        onDragStart={() => {
                          setDraggingFieldIdx(idx);
                          setDraggingPaletteType(null);
                        }}
                        onDragOver={(e) => {
                          e.preventDefault();
                          setDropIndex(idx);
                        }}
                        onDragEnd={() => {
                          setDraggingFieldIdx(null);
                          setDropIndex(null);
                        }}
                        onClick={() => {
                          setSelectedFieldId(field.id);
                          setInspectorTab('field');
                        }}
                        className={`rounded-lg border p-3.5 transition-colors cursor-pointer ${
                          dropIndex === idx ? 'border-teal-500 bg-teal-50/40 dark:bg-teal-950/30' : ''
                        } ${
                          isSelected
                            ? 'border-teal-600 dark:border-teal-500 bg-teal-50/30 dark:bg-teal-950/20'
                            : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2 min-w-0">
                            <GripVertical className="w-4 h-4 text-slate-400 mt-0.5 shrink-0 cursor-grab" />
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                                {field.label}
                                {field.required && <span className="text-red-500 ml-1">*</span>}
                              </p>
                              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                {FIELD_TYPE_LABEL_MAP[field.type]}
                                <span aria-hidden="true"> · </span>
                                {field.design?.width === 'full' ? 'পূর্ণ প্রস্থ' : 'অর্ধেক প্রস্থ'}
                                {field.type === 'auto_id' && (
                                  <>
                                    <span aria-hidden="true"> · </span>
                                    <span className="font-mono">{field.autoIdPrefix || 'ORD'}-XXXX</span>
                                  </>
                                )}
                              </p>
                            </div>
                          </div>

                          <div
                            className="flex items-center gap-0.5 shrink-0"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              onClick={() => moveField(idx, idx - 1)}
                              disabled={idx === 0}
                              aria-label="উপরে নিন"
                              className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 disabled:opacity-30"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => moveField(idx, idx + 1)}
                              disabled={idx === form.fields.length - 1}
                              aria-label="নিচে নিন"
                              className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 disabled:opacity-30"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => duplicateField(field)}
                              aria-label="কপি করুন"
                              className="p-1 text-slate-400 hover:text-teal-700 dark:hover:text-teal-400"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => removeField(field.id)}
                              aria-label="মুছে ফেলুন"
                              className="p-1 text-slate-400 hover:text-red-600 dark:hover:text-red-400"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>
        </section>

        {/* Right: Inspector Tabs */}
        <aside className="xl:col-span-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden max-h-[calc(100vh-12rem)] flex flex-col">
          <div className="grid grid-cols-3 border-b border-slate-200 dark:border-slate-800 text-xs font-medium shrink-0">
            {(
              [
                { id: 'field', label: 'ফিল্ড' },
                { id: 'design', label: 'ডিজাইন' },
                { id: 'uid', label: 'UID/TG' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setInspectorTab(t.id)}
                className={`py-3 text-center transition-colors border-b-2 ${
                  inspectorTab === t.id
                    ? 'border-teal-700 text-teal-700 dark:text-teal-400 dark:border-teal-400'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="p-4 space-y-4 overflow-y-auto text-sm">
            {inspectorTab === 'field' && (
              <>
                {!selectedField ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400 py-8 text-center">
                    সেটিংস পরিবর্তন করতে ক্যানভাস থেকে যেকোনো একটি ফিল্ড নির্বাচন করুন।
                  </p>
                ) : (
                  <div className="space-y-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        ফিল্ডের নাম (Label)
                      </label>
                      <input
                        type="text"
                        value={selectedField.label}
                        onChange={(e) => updateField(selectedField.id, { label: e.target.value })}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:border-teal-600"
                      />
                    </div>

                    {selectedField.type !== 'checkbox' &&
                      selectedField.type !== 'radio' &&
                      selectedField.type !== 'file' &&
                      selectedField.type !== 'image' && (
                        <div>
                          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                            Placeholder লেখা
                          </label>
                          <input
                            type="text"
                            value={selectedField.placeholder || ''}
                            onChange={(e) =>
                              updateField(selectedField.id, { placeholder: e.target.value })
                            }
                            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:border-teal-600"
                          />
                        </div>
                      )}

                    <label className="flex items-center justify-between gap-2 py-2 border-y border-slate-100 dark:border-slate-800 cursor-pointer">
                      <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                        আবশ্যক ফিল্ড (Required)
                      </span>
                      <input
                        type="checkbox"
                        checked={selectedField.required}
                        onChange={(e) =>
                          updateField(selectedField.id, { required: e.target.checked })
                        }
                        className="w-4 h-4 accent-teal-700"
                      />
                    </label>

                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        প্রস্থ (Layout Width)
                      </label>
                      <div className="grid grid-cols-2 gap-1.5">
                        {(
                          [
                            { id: 'half', label: 'অর্ধেক (১/২)' },
                            { id: 'full', label: 'পূর্ণ প্রস্থ' },
                          ] as const
                        ).map((w) => (
                          <button
                            key={w.id}
                            type="button"
                            onClick={() =>
                              updateField(selectedField.id, {
                                design: { ...selectedField.design, width: w.id },
                              })
                            }
                            className={`py-1.5 text-xs font-medium rounded-md border transition-colors ${
                              (selectedField.design?.width || 'half') === w.id
                                ? 'border-teal-700 bg-teal-50 text-teal-800 dark:bg-teal-950/40 dark:text-teal-300 dark:border-teal-500'
                                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            {w.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        সহায়ক লেখা (Help Text)
                      </label>
                      <input
                        type="text"
                        value={selectedField.design?.helpText || ''}
                        onChange={(e) =>
                          updateField(selectedField.id, {
                            design: {
                              width: selectedField.design?.width || 'half',
                              helpText: e.target.value,
                            },
                          })
                        }
                        className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:border-teal-600"
                      />
                    </div>

                    {(selectedField.type === 'dropdown' ||
                      selectedField.type === 'radio' ||
                      selectedField.type === 'checkbox') && (
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                          অপশন তালিকা (প্রতি লাইনে একটি)
                        </label>
                        <textarea
                          rows={4}
                          value={(selectedField.options || []).join('\n')}
                          onChange={(e) =>
                            updateField(selectedField.id, {
                              options: e.target.value
                                .split('\n')
                                .map((s) => s.trim())
                                .filter(Boolean),
                            })
                          }
                          placeholder="অপশন ১&#10;অপশন ২&#10;অপশন ৩"
                          className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:border-teal-600"
                        />
                        {selectedField.type === 'checkbox' && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                            খালি রাখলে একক অনুমোদন চেকবক্স হিসেবে কাজ করবে।
                          </p>
                        )}
                      </div>
                    )}

                    {selectedField.type === 'auto_id' && (
                      <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-teal-700 dark:text-teal-400">
                          <KeyRound className="w-3.5 h-3.5" />
                          <span>অটো আইডি ফরম্যাট</span>
                        </div>
                        <div>
                          <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                            আইডির ধরন
                          </label>
                          <select
                            value={selectedField.autoIdCategory || 'order_id'}
                            onChange={(e) => {
                              const cat = e.target.value as AutoIdCategory;
                              const defaultPrefix =
                                cat === 'order_id'
                                  ? 'ORD'
                                  : cat === 'customer_id'
                                  ? 'CUST'
                                  : cat === 'application_id'
                                  ? 'APP'
                                  : cat === 'new_uid'
                                  ? 'UID'
                                  : selectedField.autoIdPrefix || 'ID';
                              updateField(selectedField.id, {
                                autoIdCategory: cat,
                                autoIdPrefix: defaultPrefix,
                              });
                            }}
                            className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                          >
                            <option value="new_uid">New UID</option>
                            <option value="order_id">Order ID</option>
                            <option value="customer_id">Customer ID</option>
                            <option value="application_id">Application ID</option>
                            <option value="custom">কাস্টম আইডি</option>
                          </select>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                              Prefix
                            </label>
                            <input
                              type="text"
                              value={selectedField.autoIdPrefix || 'ORD'}
                              onChange={(e) =>
                                updateField(selectedField.id, {
                                  autoIdPrefix: e.target.value.toUpperCase().slice(0, 12),
                                })
                              }
                              className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                            />
                          </div>
                          <div>
                            <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                              র‍্যান্ডম দৈর্ঘ্য
                            </label>
                            <input
                              type="number"
                              min={3}
                              max={12}
                              value={selectedField.autoIdLength || 6}
                              onChange={(e) =>
                                updateField(selectedField.id, {
                                  autoIdLength: Number(e.target.value) || 6,
                                })
                              }
                              className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                            Format Pattern
                          </label>
                          <input
                            type="text"
                            value={selectedField.autoIdFormat || '{PREFIX}-{YYYY}-{RAND6}'}
                            onChange={(e) =>
                              updateField(selectedField.id, { autoIdFormat: e.target.value })
                            }
                            className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                          />
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                            টোকেন: <span className="font-mono">{'{PREFIX}'}</span>,{' '}
                            <span className="font-mono">{'{YYYY}'}</span>,{' '}
                            <span className="font-mono">{'{MM}'}</span>,{' '}
                            <span className="font-mono">{'{RAND6}'}</span>,{' '}
                            <span className="font-mono">{'{SEQ5}'}</span>
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleTestServerUid(selectedField)}
                          disabled={testingUid}
                          className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-lg border border-teal-600 text-teal-700 dark:text-teal-400 text-xs font-medium hover:bg-teal-50 dark:hover:bg-teal-950/30 transition-colors"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${testingUid ? 'animate-spin' : ''}`} />
                          সার্ভার টেস্ট UID তৈরি করুন
                        </button>
                      </div>
                    )}

                    {selectedField.type === 'confirm_id' && (
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                          কোন Auto ID ফিল্ডের সাথে মিলাবে?
                        </label>
                        <select
                          value={selectedField.matchFieldId || autoIdFields[0]?.id || ''}
                          onChange={(e) =>
                            updateField(selectedField.id, { matchFieldId: e.target.value })
                          }
                          className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                        >
                          {autoIdFields.length === 0 ? (
                            <option value="">প্রথমে একটি Auto ID ফিল্ড যোগ করুন</option>
                          ) : (
                            autoIdFields.map((af) => (
                              <option key={af.id} value={af.id}>
                                {af.label}
                              </option>
                            ))
                          )}
                        </select>
                      </div>
                    )}

                    {selectedField.type === 'confirm_password' && (
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                          কোন পাসওয়ার্ড ফিল্ডের সাথে মিলাবে?
                        </label>
                        <select
                          value={selectedField.matchFieldId || passwordFields[0]?.id || ''}
                          onChange={(e) =>
                            updateField(selectedField.id, { matchFieldId: e.target.value })
                          }
                          className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                        >
                          {passwordFields.length === 0 ? (
                            <option value="">প্রথমে একটি নতুন পাসওয়ার্ড ফিল্ড যোগ করুন</option>
                          ) : (
                            passwordFields.map((pf) => (
                              <option key={pf.id} value={pf.id}>
                                {pf.label}
                              </option>
                            ))
                          )}
                        </select>
                      </div>
                    )}

                    {(selectedField.type === 'text' ||
                      selectedField.type === 'textarea' ||
                      selectedField.type === 'number') && (
                      <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                        <p className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                          ভ্যালিডেশন সীমা
                        </p>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[11px] text-slate-500 mb-1">
                              {selectedField.type === 'number' ? 'সর্বনিম্ন মান' : 'সর্বনিম্ন দৈর্ঘ্য'}
                            </label>
                            <input
                              type="number"
                              value={
                                selectedField.type === 'number'
                                  ? selectedField.validation?.min ?? ''
                                  : selectedField.validation?.minLength ?? ''
                              }
                              onChange={(e) => {
                                const val = e.target.value === '' ? undefined : Number(e.target.value);
                                updateField(selectedField.id, {
                                  validation: {
                                    ...selectedField.validation,
                                    ...(selectedField.type === 'number'
                                      ? { min: val }
                                      : { minLength: val }),
                                  },
                                });
                              }}
                              className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-slate-500 mb-1">
                              {selectedField.type === 'number' ? 'সর্বোচ্চ মান' : 'সর্বোচ্চ দৈর্ঘ্য'}
                            </label>
                            <input
                              type="number"
                              value={
                                selectedField.type === 'number'
                                  ? selectedField.validation?.max ?? ''
                                  : selectedField.validation?.maxLength ?? ''
                              }
                              onChange={(e) => {
                                const val = e.target.value === '' ? undefined : Number(e.target.value);
                                updateField(selectedField.id, {
                                  validation: {
                                    ...selectedField.validation,
                                    ...(selectedField.type === 'number'
                                      ? { max: val }
                                      : { maxLength: val }),
                                  },
                                });
                              }}
                              className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                            />
                          </div>
                        </div>
                      </div>
                    )}

                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        Google Sheet কলাম নাম (ঐচ্ছিক)
                      </label>
                      <input
                        type="text"
                        value={selectedField.sheetColumnName || ''}
                        placeholder={selectedField.label}
                        onChange={(e) =>
                          updateField(selectedField.id, { sheetColumnName: e.target.value })
                        }
                        className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                      />
                    </div>
                  </div>
                )}
              </>
            )}

            {inspectorTab === 'design' && (
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    হেডার সাব-টাইটেল / ট্যাগলাইন
                  </label>
                  <input
                    type="text"
                    value={form.design.bannerSubtitle}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        design: { ...prev.design, bannerSubtitle: e.target.value },
                      }))
                    }
                    placeholder="যেমন: দ্রুত অর্ডার ফর্ম"
                    className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    ফর্মের শিরোনাম (পাবলিক হেডিং)
                  </label>
                  <input
                    type="text"
                    value={form.title}
                    onChange={(e) => setForm((prev) => ({ ...prev, title: e.target.value }))}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    বিবরণ
                  </label>
                  <textarea
                    rows={3}
                    value={form.description || ''}
                    onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      হেডার স্টাইল
                    </label>
                    <select
                      value={form.design.headerStyle || 'portal'}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          design: {
                            ...prev.design,
                            headerStyle: e.target.value as 'portal' | 'bar' | 'solid' | 'soft' | 'chat',
                          },
                        }))
                      }
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                    >
                      <option value="portal">পোর্টাল ডার্ক কার্ড (রেফারেন্স ডিজাইন)</option>
                      <option value="bar">সাদা হেডার + কালার বার</option>
                      <option value="solid">রঙিন ব্যানার হেডার</option>
                      <option value="soft">হালকা টিন্ট হেডার</option>
                      <option value="chat">কাস্টমার কেয়ার চ্যাট উইজেট (LiveDesk স্টাইল)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      অ্যালাইনমেন্ট
                    </label>
                    <select
                      value={form.design.headerAlign || 'left'}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          design: {
                            ...prev.design,
                            headerAlign: e.target.value as 'left' | 'center',
                          },
                        }))
                      }
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                    >
                      <option value="left">বামে</option>
                      <option value="center">মাঝে (Center)</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    হেডার লোগো / ব্যানার ইমেজ URL (ঐচ্ছিক)
                  </label>
                  <input
                    type="url"
                    value={form.design.headerLogoUrl || ''}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        design: { ...prev.design, headerLogoUrl: e.target.value },
                      }))
                    }
                    placeholder="https://example.com/logo.png"
                    className="w-full px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    ইউনিক URL কোড (/form/CODE)
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={form.slug}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          slug: e.target.value.replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 48),
                        }))
                      }
                      className="flex-1 min-w-0 px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={() => setForm((prev) => ({ ...prev, slug: generateSafeSlug(8) }))}
                      className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                      title="নতুন কোড তৈরি করুন"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">
                    প্রাইমারি কালার থিম
                  </label>
                  <div className="flex items-center flex-wrap gap-2">
                    {ACCENT_PRESETS.map((preset) => (
                      <button
                        key={preset.color}
                        type="button"
                        onClick={() =>
                          setForm((prev) => ({
                            ...prev,
                            design: { ...prev.design, primaryColor: preset.color },
                          }))
                        }
                        title={preset.label}
                        style={{ backgroundColor: preset.color }}
                        className="w-7 h-7 rounded-full flex items-center justify-center text-white ring-offset-2 dark:ring-offset-slate-900 focus-visible:ring-2"
                      >
                        {form.design.primaryColor === preset.color && (
                          <Check className="w-3.5 h-3.5" />
                        )}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    সাবমিট বাটনের লেখা
                  </label>
                  <input
                    type="text"
                    value={form.design.buttonLabel}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        design: { ...prev.design, buttonLabel: e.target.value },
                      }))
                    }
                    className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    সফল সাবমিশনের বার্তা
                  </label>
                  <textarea
                    rows={2}
                    value={form.design.successMessage}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        design: { ...prev.design, successMessage: e.target.value },
                      }))
                    }
                    className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
                <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <label className="flex items-center justify-between gap-2 cursor-pointer">
                    <span className="text-xs text-slate-700 dark:text-slate-300">ফর্ম সক্রিয় রাখুন</span>
                    <input
                      type="checkbox"
                      checked={form.isActive}
                      onChange={(e) => setForm((prev) => ({ ...prev, isActive: e.target.checked }))}
                      className="w-4 h-4 accent-teal-700"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 cursor-pointer">
                    <span className="text-xs text-slate-700 dark:text-slate-300">
                      লগইন ছাড়াই পাবলিক অ্যাক্সেস
                    </span>
                    <input
                      type="checkbox"
                      checked={form.isPublic}
                      onChange={(e) => setForm((prev) => ({ ...prev, isPublic: e.target.checked }))}
                      className="w-4 h-4 accent-teal-700"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 cursor-pointer">
                    <span className="text-xs text-slate-700 dark:text-slate-300">
                      Duplicate Submission প্রতিরোধ
                    </span>
                    <input
                      type="checkbox"
                      checked={Boolean(form.preventDuplicates)}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, preventDuplicates: e.target.checked }))
                      }
                      className="w-4 h-4 accent-teal-700"
                    />
                  </label>
                </div>
              </div>
            )}

            {inspectorTab === 'uid' && (
              <div className="space-y-4">
                <div className="space-y-2.5">
                  <h4 className="text-xs font-semibold text-slate-900 dark:text-white">
                    সার্ভার-সাইড ইউনিক আইডি সেটিংস
                  </h4>
                  <label className="flex items-center justify-between gap-2 cursor-pointer">
                    <span className="text-xs text-slate-700 dark:text-slate-300">
                      ডিফল্ট UID সক্রিয়
                    </span>
                    <input
                      type="checkbox"
                      checked={form.uidConfig.enabled}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          uidConfig: { ...prev.uidConfig, enabled: e.target.checked },
                        }))
                      }
                      className="w-4 h-4 accent-teal-700"
                    />
                  </label>
                  <div>
                    <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                      Prefix
                    </label>
                    <input
                      type="text"
                      value={form.uidConfig.prefix}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          uidConfig: { ...prev.uidConfig, prefix: e.target.value.toUpperCase() },
                        }))
                      }
                      className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                      Format Pattern
                    </label>
                    <input
                      type="text"
                      value={form.uidConfig.formatPattern}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          uidConfig: { ...prev.uidConfig, formatPattern: e.target.value },
                        }))
                      }
                      className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => handleTestServerUid()}
                    disabled={testingUid}
                    className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-lg border border-teal-600 text-teal-700 dark:text-teal-400 text-xs font-medium hover:bg-teal-50 dark:hover:bg-teal-950/30"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${testingUid ? 'animate-spin' : ''}`} />
                    স্যাম্পল UID পরীক্ষা করুন
                  </button>
                  {sampleUid && (
                    <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800 text-xs font-mono text-center text-teal-700 dark:text-teal-300">
                      {sampleUid}
                    </div>
                  )}
                </div>

                <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                  <h4 className="text-xs font-semibold text-slate-900 dark:text-white">
                    Google Sheets ম্যাপিং
                  </h4>
                  {form.sheetConfig?.connected ? (
                    <div className="space-y-2 text-xs text-slate-600 dark:text-slate-400">
                      <p>
                        সংযুক্ত ট্যাব:{' '}
                        <span className="font-medium text-slate-900 dark:text-white">
                          {form.sheetConfig.sheetTitle}
                        </span>
                      </p>
                      <a
                        href={form.sheetConfig.spreadsheetUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-400 hover:underline"
                      >
                        Google Sheet খুলুন ↗
                      </a>
                      <button
                        type="button"
                        onClick={handleSyncColumnsNow}
                        disabled={syncingHeaders}
                        className="w-full py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-medium"
                      >
                        {syncingHeaders ? 'আপডেট হচ্ছে...' : 'নতুন কলাম Sheet-এ সিঙ্ক করুন'}
                      </button>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      ফর্মটি সংরক্ষণ করার পর বাম মেনুর <strong>Google Sheets</strong> পাতা থেকে আলাদা Sheet বা Worksheet যুক্ত করতে পারবেন।
                    </p>
                  )}
                </div>

                {/* Per-Form Telegram Bot Notification Setup */}
                <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <Send className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                      Telegram নোটিফিকেশন সেটআপ
                    </h4>
                    {loadingTelegram ? (
                      <span className="text-[10px] text-slate-400">লোড হচ্ছে...</span>
                    ) : telegramServerActive ? (
                      <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                        সার্ভারে সক্রিয়
                      </span>
                    ) : telegramConfig.enabled ? (
                      <span className="text-[10px] font-semibold text-amber-700 dark:text-amber-400">
                        সংরক্ষণ প্রয়োজন
                      </span>
                    ) : null}
                  </div>

                  <label className="flex items-center justify-between gap-2 cursor-pointer">
                    <span className="text-xs text-slate-700 dark:text-slate-300">
                      Telegram অ্যালার্ট চালু করুন
                    </span>
                    <input
                      type="checkbox"
                      checked={telegramConfig.enabled}
                      onChange={(e) =>
                        setTelegramConfig((prev) => ({ ...prev, enabled: e.target.checked }))
                      }
                      className="w-4 h-4 accent-sky-600"
                    />
                  </label>

                  <div>
                    <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                      Telegram Bot Token
                    </label>
                    <div className="relative">
                      <input
                        type={showBotToken ? 'text' : 'password'}
                        value={telegramConfig.botToken}
                        onChange={(e) =>
                          setTelegramConfig((prev) => ({ ...prev, botToken: e.target.value }))
                        }
                        placeholder="123456789:AAH..."
                        autoComplete="off"
                        className="w-full pl-2.5 pr-9 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:border-sky-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowBotToken((v) => !v)}
                        aria-label={showBotToken ? 'টোকেন লুকান' : 'টোকেন দেখুন'}
                        className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 absolute right-1.5 top-1/2 -translate-y-1/2"
                      >
                        {showBotToken ? (
                          <Eye className="w-3.5 h-3.5" />
                        ) : (
                          <EyeOff className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                      Telegram Chat ID
                    </label>
                    <input
                      type="text"
                      value={telegramConfig.chatId}
                      onChange={(e) =>
                        setTelegramConfig((prev) => ({ ...prev, chatId: e.target.value }))
                      }
                      placeholder="-1001234567890 বা 123456789"
                      autoComplete="off"
                      className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:border-sky-500"
                    />
                  </div>

                  <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    @BotFather থেকে Bot Token ও @userinfobot থেকে Chat ID নিন। টোকেনটি কেবল অ্যাডমিনের জন্য নিরাপদভাবে সংরক্ষিত থাকে এবং ইউজারদের কাছে কখনো দেখানো হয় না। পাসওয়ার্ড ফিল্ড অ্যালার্টে গোপন থাকবে।
                  </p>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={handleTestTelegramClick}
                      disabled={testingTelegram || !telegramConfig.botToken.trim() || !telegramConfig.chatId.trim()}
                      className="inline-flex items-center justify-center gap-1 py-2 px-2 rounded-lg border border-sky-600 text-sky-700 dark:text-sky-400 text-[11px] font-medium hover:bg-sky-50 dark:hover:bg-sky-950/30 transition-colors disabled:opacity-50"
                    >
                      <Send className="w-3 h-3 shrink-0" />
                      {testingTelegram ? 'পাঠানো হচ্ছে...' : 'টেস্ট মেসেজ পাঠান'}
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveTelegramClick}
                      disabled={savingTelegram || isNew}
                      title={isNew ? 'আগে ফর্মটি সংরক্ষণ করুন' : 'Telegram সেটিংস সংরক্ষণ করুন'}
                      className="inline-flex items-center justify-center gap-1 py-2 px-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-[11px] font-semibold transition-colors disabled:opacity-50"
                    >
                      <Save className="w-3 h-3 shrink-0" />
                      {savingTelegram ? 'সংরক্ষণ হচ্ছে...' : 'Telegram সংরক্ষণ'}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
