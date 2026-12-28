import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  Check,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  Globe,
  Info,
  Loader2,
  MessageCircle,
  Palette,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Send,
  Settings,
  Smile,
  Trash2,
  Upload,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import { getAgentAvatarForSeed, pickRandomAgentAvatars } from '../lib/agentAvatars';
import {
  ackTelegramFormCommand,
  checkLiveChatTelegramStatus,
  logLiveChatSmsToSheet,
  pollTelegramFormCommandsForAdmin,
  saveTelegramConfigToServer,
  syncLiveChatSheetConfigToServer,
  syncTelegramPublicFormsToServer,
  testLiveChatSheetConnection,
  testTelegramNotification,
  uploadImageToGoogleDrive,
} from '../lib/api';
import { APPS_SCRIPT_DRIVE_SHEETS_CODE } from '../lib/appsScriptTemplate';
import {
  fetchFormTelegramConfig,
  saveFormTelegramConfig,
} from '../lib/firestoreService';
import {
  ADMIN_QUICK_REPLIES,
  closeLiveChatSession,
  DEFAULT_LIVE_CHAT_SETTINGS,
  deleteLiveChatMessage,
  deleteLiveChatSession,
  fetchLiveChatSettings,
  formatChatDateLabel,
  formatChatTimeShort,
  markChatReadByAdmin,
  saveLiveChatSettings,
  sendLiveChatMessage,
  setLiveChatTyping,
  subscribeAdminLiveChats,
  subscribeLiveChatMessages,
  updateLiveChatStatus,
} from '../lib/liveChatService';
import { compressImageToDataUrl } from '../lib/validation';
import type {
  AutoFormRule,
  DynamicForm,
  LiveChatMessage,
  LiveChatSession,
  LiveChatSettings,
  LiveChatStatus,
} from '../types/form';

interface AdminLiveChatViewProps {
  forms: DynamicForm[];
  onNotify: (message: string, tone?: 'success' | 'error' | 'info') => void;
  onOpenStandaloneChat: () => void;
  onUnreadCountChange?: (count: number) => void;
}

const EMOJI_LIST = ['👋', '😊', '🙏', '✅', '👍', '❤️', '🔥', '🎉', '⚠️', '📌', '💬', '📸'];

const STATUS_LABELS: Record<LiveChatStatus, string> = {
  open: 'খোলা',
  pending: 'অপেক্ষমাণ',
  resolved: 'সমাধান',
};

const FILTER_TABS: Array<{ id: 'all' | LiveChatStatus; label: string }> = [
  { id: 'all', label: 'সব' },
  { id: 'open', label: 'খোলা' },
  { id: 'pending', label: 'অপেক্ষমাণ' },
  { id: 'resolved', label: 'সমাধান' },
];

export function AdminLiveChatView({
  forms,
  onNotify,
  onOpenStandaloneChat,
  onUnreadCountChange,
}: AdminLiveChatViewProps) {
  const [sessions, setSessions] = useState<LiveChatSession[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messages, setMessages] = useState<LiveChatMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);

  const [filterStatus, setFilterStatus] = useState<'all' | LiveChatStatus>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileShowChat, setMobileShowChat] = useState(false);

  const [composerText, setComposerText] = useState('');
  const [pendingImageDataUrl, setPendingImageDataUrl] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [showEmoji, setShowEmoji] = useState(false);
  const [showFormPicker, setShowFormPicker] = useState(false);
  const [formSearch, setFormSearch] = useState('');
  const [closingChat, setClosingChat] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [checkedSessionIds, setCheckedSessionIds] = useState<string[]>([]);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [chatPrintMode, setChatPrintMode] = useState<'single' | 'selected'>('selected');
  const [confirmDeleteMsg, setConfirmDeleteMsg] = useState<LiveChatMessage | null>(null);
  const [deletingMsg, setDeletingMsg] = useState(false);

  const [rightPanelTab, setRightPanelTab] = useState<'autoform' | 'design' | 'settings'>('autoform');
  const [showMobileRightPanel, setShowMobileRightPanel] = useState(false);
  const [showInfoPanel, setShowInfoPanel] = useState(false);

  const [settings, setSettings] = useState<LiveChatSettings>(DEFAULT_LIVE_CHAT_SETTINGS);
  const [draftSettings, setDraftSettings] = useState<LiveChatSettings>(DEFAULT_LIVE_CHAT_SETTINGS);
  const [savingSettings, setSavingSettings] = useState(false);
  const [savingAutoForm, setSavingAutoForm] = useState(false);

  const [newRuleKeywords, setNewRuleKeywords] = useState('');
  const [newRuleFormSlug, setNewRuleFormSlug] = useState('');
  const [newRulePrompt, setNewRulePrompt] = useState('');

  // Live Chat Telegram Alerts config (persisted in admin-only /formSecrets/livechat_alerts)
  const [tgEnabled, setTgEnabled] = useState(false);
  const [tgToken, setTgToken] = useState('');
  const [tgChatId, setTgChatId] = useState('');
  const [tgShowToken, setTgShowToken] = useState(false);
  const [tgSaving, setTgSaving] = useState(false);
  const [tgTesting, setTgTesting] = useState(false);
  const [tgEnvActive, setTgEnvActive] = useState(false);
  const [savingSheetCfg, setSavingSheetCfg] = useState(false);
  const [testingSheetCfg, setTestingSheetCfg] = useState(false);
  const previewAvatars = useMemo(() => pickRandomAgentAvatars(3), []);
  const activePublicForms = useMemo(
    () => forms.filter((f) => f.isActive && f.isPublic),
    [forms],
  );

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const typingTimerRef = useRef<number | null>(null);
  const lastTypingSentRef = useRef<boolean>(false);
  const handledTgCmdsRef = useRef<Set<string>>(new Set());

  const standaloneChatUrl = useMemo(() => {
    try {
      return `${window.location.origin}/live-chat`;
    } catch {
      return '/live-chat';
    }
  }, []);

  // Load branding settings & Live Chat Telegram alert config once
  useEffect(() => {
    let active = true;
    fetchLiveChatSettings().then((cfg) => {
      if (!active) return;
      setSettings(cfg);
      setDraftSettings(cfg);
      syncLiveChatSheetConfigToServer({
        enabled: cfg.sheetSyncEnabled !== false,
        sheetTitle: cfg.sheetTitle || 'Live Chat SMS',
        appsScriptUrl: cfg.sheetAppsScriptUrl || '',
      }).catch(() => {});
    });
    fetchFormTelegramConfig('livechat_alerts').then((cfg) => {
      if (!active) return;
      setTgEnabled(cfg.enabled);
      setTgToken(cfg.botToken);
      setTgChatId(cfg.chatId);
      if (cfg.botToken || cfg.chatId || cfg.enabled) {
        saveTelegramConfigToServer({
          formId: 'livechat_alerts',
          enabled: cfg.enabled,
          botToken: cfg.botToken,
          chatId: cfg.chatId,
        }).catch(() => {});
      }
    });
    checkLiveChatTelegramStatus().then((st) => {
      if (active) setTgEnvActive(st.source === 'env');
    });
    return () => {
      active = false;
    };
  }, []);

  // Keep server Telegram inline-button form registry in sync with active public forms
  useEffect(() => {
    const payload = activePublicForms.slice(0, 20).map((f) => ({
      slug: f.slug,
      title: f.title || f.name || f.slug,
    }));
    syncTelegramPublicFormsToServer(payload).catch(() => {});
  }, [activePublicForms]);

  // Poll pending form-send commands triggered from Telegram inline buttons / /send commands
  useEffect(() => {
    let active = true;
    const processPending = async () => {
      const cmds = await pollTelegramFormCommandsForAdmin();
      if (!active || cmds.length === 0) return;
      for (const cmd of cmds) {
        if (!cmd.sessionId || cmd.sessionId.startsWith('formchat_')) continue;
        if (handledTgCmdsRef.current.has(cmd.commandId)) continue;
        handledTgCmdsRef.current.add(cmd.commandId);
        try {
          await sendLiveChatMessage({
            sessionId: cmd.sessionId,
            sender: 'agent',
            senderName: settings.agentLabel || 'Live Agent',
            text: cmd.prompt,
            messageType: 'form_link',
            formSlug: cmd.formSlug,
            formTitle: cmd.formTitle,
          });
          logLiveChatSmsToSheet({
            sessionId: cmd.sessionId,
            sender: 'agent',
            senderName: settings.agentLabel || 'Live Agent',
            topic: 'Telegram থেকে ফর্ম পাঠানো',
            messageType: 'form_link',
            text: cmd.prompt,
            formTitle: cmd.formTitle,
            sheetSyncEnabled: settings.sheetSyncEnabled !== false,
            sheetTitle: settings.sheetTitle || 'Live Chat SMS',
            appsScriptUrl: settings.sheetAppsScriptUrl || '',
          }).catch(() => {});
          await ackTelegramFormCommand(cmd.commandId, cmd.sessionId);
          onNotify(`Telegram থেকে "${cmd.formTitle}" ফর্ম লাইভ চ্যাটে পাঠানো হয়েছে।`, 'success');
        } catch {
          handledTgCmdsRef.current.delete(cmd.commandId);
        }
      }
    };
    processPending();
    const timer = window.setInterval(processPending, 3000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [settings.agentLabel, settings.sheetAppsScriptUrl, settings.sheetSyncEnabled, settings.sheetTitle, onNotify]);

  // Live subscribe to admin inbox sessions
  useEffect(() => {
    const unsub = subscribeAdminLiveChats(
      (list) => {
        setSessions(list);
        setLoadingSessions(false);
        const totalUnread = list.reduce((sum, s) => sum + (Number(s.unreadByAdmin) || 0), 0);
        if (onUnreadCountChange) onUnreadCountChange(totalUnread);
        setSelectedId((prev) => {
          if (prev && list.some((s) => s.id === prev)) return prev;
          return list[0]?.id || null;
        });
      },
      () => {
        setLoadingSessions(false);
        onNotify('লাইভ চ্যাট লোড করতে সমস্যা হয়েছে। অনুগ্রহ করে রিলোড দিন।', 'error');
      },
      50,
    );
    return () => unsub();
  }, [onNotify, onUnreadCountChange]);

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === selectedId) || null,
    [sessions, selectedId],
  );

  // Live subscribe to messages for active session
  useEffect(() => {
    if (!selectedId) {
      setMessages([]);
      return;
    }
    setLoadingMessages(true);
    const unsub = subscribeLiveChatMessages(
      selectedId,
      (list) => {
        setMessages(list);
        setLoadingMessages(false);
      },
      () => {
        setLoadingMessages(false);
      },
      120,
    );
    markChatReadByAdmin(selectedId);
    return () => unsub();
  }, [selectedId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, activeSession?.visitorTyping]);

  // Clear typing status on unmount or session switch
  useEffect(() => {
    return () => {
      if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
      if (selectedId && lastTypingSentRef.current) {
        setLiveChatTyping(selectedId, 'agent', false);
        lastTypingSentRef.current = false;
      }
    };
  }, [selectedId]);

  const filteredSessions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sessions.filter((s) => {
      if (filterStatus !== 'all' && s.status !== filterStatus) return false;
      if (!q) return true;
      return (
        s.visitorName.toLowerCase().includes(q) ||
        (s.visitorContact || '').toLowerCase().includes(q) ||
        (s.topic || '').toLowerCase().includes(q) ||
        s.lastMessage.toLowerCase().includes(q) ||
        s.formTitle.toLowerCase().includes(q)
      );
    });
  }, [sessions, filterStatus, searchQuery]);

  const openCount = useMemo(() => sessions.filter((s) => s.status === 'open').length, [sessions]);
  const unreadTotal = useMemo(
    () => sessions.reduce((acc, s) => acc + (Number(s.unreadByAdmin) || 0), 0),
    [sessions],
  );

  const handleCopy = async (text: string, key: string, notice = 'কপি করা হয়েছে।') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      onNotify(notice, 'success');
      window.setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      onNotify('কপি করা সম্ভব হয়নি।', 'error');
    }
  };

  const handleComposerChange = (val: string) => {
    setComposerText(val);
    if (!activeSession) return;
    if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
    const hasText = val.trim().length > 0;
    if (hasText && !lastTypingSentRef.current) {
      lastTypingSentRef.current = true;
      setLiveChatTyping(activeSession.id, 'agent', true);
    }
    typingTimerRef.current = window.setTimeout(() => {
      if (lastTypingSentRef.current && activeSession) {
        lastTypingSentRef.current = false;
        setLiveChatTyping(activeSession.id, 'agent', false);
      }
    }, 2500);
  };

  const handleSendReply = async (e?: React.FormEvent, override?: { text: string; type: 'text' | 'checklist' }) => {
    if (e) e.preventDefault();
    if (!activeSession || sending) return;
    const text = (override ? override.text : composerText).trim();
    const img = override ? null : pendingImageDataUrl;
    if (!text && !img) return;

    setSending(true);
    setShowEmoji(false);
    try {
      let driveUrl = '';
      if (img) {
        const up = await uploadImageToGoogleDrive({
          dataUrl: img,
          fileName: `agent_${activeSession.id.slice(-8)}_${Date.now()}.jpg`,
          mimeType: 'image/jpeg',
          folderName: 'FormFlow Live Chat Images',
          appsScriptUrl: settings.sheetAppsScriptUrl || '',
        });
        if (up.ok && up.url) driveUrl = up.url;
      }
      const messageBody = text || 'স্ক্রিনশট পাঠানো হয়েছে';
      const displayText = driveUrl ? `${messageBody}\n📎 ${driveUrl}` : messageBody;

      await sendLiveChatMessage({
        sessionId: activeSession.id,
        sender: 'agent',
        senderName: settings.agentLabel || 'Live Agent',
        text: displayText,
        messageType: override ? override.type : img ? 'image' : 'text',
        ...(img ? { imageDataUrl: img } : {}),
      });
      logLiveChatSmsToSheet({
        sessionId: activeSession.id,
        sender: 'agent',
        senderName: settings.agentLabel || 'Live Agent',
        visitorContact: activeSession.visitorContact || '',
        topic: activeSession.topic || 'সাধারণ সাপোর্ট',
        messageType: override ? override.type : img ? 'image' : 'text',
        text: messageBody,
        ...(driveUrl ? { driveUrl } : {}),
        formTitle: activeSession.formTitle || 'লাইভ চ্যাট',
        sheetSyncEnabled: settings.sheetSyncEnabled !== false,
        sheetTitle: settings.sheetTitle || 'Live Chat SMS',
        appsScriptUrl: settings.sheetAppsScriptUrl || '',
      }).catch(() => {});
      if (!override) {
        setComposerText('');
        setPendingImageDataUrl(null);
      }
      lastTypingSentRef.current = false;
    } catch {
      onNotify('মেসেজ পাঠানো যায়নি। আবার চেষ্টা করুন।', 'error');
    } finally {
      setSending(false);
    }
  };

  const handlePickImage = async (file: File | null) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onNotify('অনুগ্রহ করে একটি ছবি (JPG/PNG) নির্বাচন করুন।', 'error');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      onNotify('ছবির সাইজ সর্বোচ্চ 5 MB হতে পারবে।', 'error');
      return;
    }
    const compressed = await compressImageToDataUrl(file, 640, 0.65);
    if (!compressed) {
      onNotify('ছবিটি কমপ্রেস করা যায়নি, ছোট ছবি দিন।', 'error');
      return;
    }
    setPendingImageDataUrl(compressed);
  };

  const handleStatusChange = async (sessionId: string, status: LiveChatStatus) => {
    try {
      await updateLiveChatStatus(sessionId, status);
      onNotify(`চ্যাট স্ট্যাটাস "${STATUS_LABELS[status]}" করা হয়েছে।`, 'success');
    } catch {
      onNotify('স্ট্যাটাস আপডেট করা যায়নি।', 'error');
    }
  };

  const handleDeleteMessageConfirmed = async () => {
    if (!activeSession || !confirmDeleteMsg || deletingMsg) return;
    setDeletingMsg(true);
    try {
      const remaining = messages.filter((m) => m.id !== confirmDeleteMsg.id);
      await deleteLiveChatMessage(activeSession.id, confirmDeleteMsg.id, remaining);
      onNotify('মেসেজটি সফলভাবে ডিলিট করা হয়েছে।', 'success');
    } catch {
      onNotify('মেসেজটি ডিলিট করা যায়নি।', 'error');
    } finally {
      setDeletingMsg(false);
      setConfirmDeleteMsg(null);
    }
  };

  const handleSaveTelegramAlerts = async (e: React.FormEvent) => {
    e.preventDefault();
    if (tgSaving) return;
    setTgSaving(true);
    try {
      const payload = {
        enabled: tgEnabled,
        botToken: tgToken.trim(),
        chatId: tgChatId.trim(),
      };
      await saveFormTelegramConfig('livechat_alerts', payload);
      const okServer = await saveTelegramConfigToServer({
        formId: 'livechat_alerts',
        ...payload,
      });
      if (okServer || !payload.enabled) {
        onNotify('লাইভ চ্যাট Telegram নোটিফিকেশন সেভ হয়েছে।', 'success');
      } else {
        onNotify('Telegram তথ্য যাচাই করুন (সঠিক Bot Token ও Chat ID দিন)।', 'error');
      }
    } catch {
      onNotify('Telegram সেটিংস সেভ করা যায়নি।', 'error');
    } finally {
      setTgSaving(false);
    }
  };

  const handleTestTelegramAlerts = async () => {
    if (tgTesting) return;
    setTgTesting(true);
    try {
      const res = await testTelegramNotification({
        botToken: tgToken.trim(),
        chatId: tgChatId.trim(),
        formTitle: 'লাইভ চ্যাট নোটিফিকেশন',
      });
      if (res.ok) onNotify('টেস্ট নোটিফিকেশন Telegram-এ পাঠানো হয়েছে!', 'success');
      else onNotify(res.error || 'টেস্ট মেসেজ পাঠানো যায়নি।', 'error');
    } finally {
      setTgTesting(false);
    }
  };

  const handleDeleteConfirmed = async () => {
    if (!confirmDeleteId || deleting) return;
    setDeleting(true);
    try {
      await deleteLiveChatSession(confirmDeleteId);
      if (selectedId === confirmDeleteId) {
        setSelectedId(null);
        setMobileShowChat(false);
      }
      onNotify('চ্যাট কনভারসেশন ডিলিট করা হয়েছে।', 'success');
    } catch {
      onNotify('চ্যাট ডিলিট করা যায়নি।', 'error');
    } finally {
      setDeleting(false);
      setConfirmDeleteId(null);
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

  const handleSaveLiveChatSheetSettings = async () => {
    if (savingSheetCfg) return;
    setSavingSheetCfg(true);
    try {
      const payload = buildFullSettingsPayload(draftSettings);
      await saveLiveChatSettings(payload);
      await syncLiveChatSheetConfigToServer({
        enabled: payload.sheetSyncEnabled !== false,
        sheetTitle: payload.sheetTitle || 'Live Chat SMS',
        appsScriptUrl: payload.sheetAppsScriptUrl || '',
      });
      setSettings({ ...draftSettings });
      onNotify('লাইভ চ্যাট Google Sheet সেটিংস সেভ হয়েছে।', 'success');
    } catch {
      onNotify('Google Sheet সেটিংস সেভ করা যায়নি।', 'error');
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
        onNotify(`"${res.sheetTitle || 'Live Chat SMS'}" ট্যাবে টেস্ট সারি পাঠানো হয়েছে!`, 'success');
      } else {
        onNotify(res.error || 'টেস্ট সারি পাঠানো যায়নি।', 'error');
      }
    } finally {
      setTestingSheetCfg(false);
    }
  };

  const handleSaveWidgetSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingSettings) return;
    setSavingSettings(true);
    try {
      await saveLiveChatSettings(buildFullSettingsPayload(draftSettings));
      setSettings({ ...draftSettings });
      onNotify('লাইভ চ্যাট উইজেট ডিজাইন সংরক্ষণ হয়েছে।', 'success');
    } catch {
      onNotify('ডিজাইন সংরক্ষণ করা যায়নি।', 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSaveAutoFormSettings = async () => {
    if (savingAutoForm) return;
    setSavingAutoForm(true);
    try {
      const payload = buildFullSettingsPayload(draftSettings);
      await saveLiveChatSettings(payload);
      setSettings({ ...draftSettings });
      onNotify('অটো ফর্ম সেন্ডার সেটিংস সংরক্ষণ হয়েছে।', 'success');
    } catch {
      onNotify('অটো ফর্ম সেটিংস সেভ করা যায়নি।', 'error');
    } finally {
      setSavingAutoForm(false);
    }
  };

  const persistAutoFormDraft = async (next: LiveChatSettings, okMsg: string) => {
    setDraftSettings(next);
    setSavingAutoForm(true);
    try {
      await saveLiveChatSettings(buildFullSettingsPayload(next));
      setSettings(next);
      onNotify(okMsg, 'success');
    } catch {
      onNotify('অটো ফর্ম সেটিংস সেভ করা যায়নি।', 'error');
    } finally {
      setSavingAutoForm(false);
    }
  };

  const handleAddAutoFormRule = async () => {
    const kw = newRuleKeywords.trim();
    if (!kw) {
      onNotify('অন্তত একটি কীওয়ার্ড লিখুন (যেমন: ডিপোজিট, deposit)।', 'error');
      return;
    }
    const targetForm = activePublicForms.find((f) => f.slug === newRuleFormSlug);
    if (!targetForm) {
      onNotify('একটি সক্রিয় পাবলিক ফর্ম নির্বাচন করুন।', 'error');
      return;
    }
    const existing = draftSettings.autoFormRules || [];
    if (existing.length >= 20) {
      onNotify('সর্বোচ্চ ২০টি অটো ফর্ম রুল যোগ করা যাবে।', 'error');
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
    await persistAutoFormDraft(next, 'নতুন অটো ফর্ম রুল যোগ ও সেভ হয়েছে!');
  };

  const handleToggleAutoFormRule = async (id: string) => {
    const next: LiveChatSettings = {
      ...draftSettings,
      autoFormRules: (draftSettings.autoFormRules || []).map((r) =>
        r.id === id ? { ...r, enabled: !r.enabled } : r,
      ),
    };
    await persistAutoFormDraft(next, 'রুলের অবস্থা আপডেট ও সেভ হয়েছে।');
  };

  const handleDeleteAutoFormRule = async (id: string) => {
    const next: LiveChatSettings = {
      ...draftSettings,
      autoFormRules: (draftSettings.autoFormRules || []).filter((r) => r.id !== id),
    };
    await persistAutoFormDraft(next, 'অটো ফর্ম রুল মুছে সেভ করা হয়েছে।');
  };

  const accent = settings.primaryColor || '#6366F1';
  const telegramActive = tgEnvActive || (tgEnabled && Boolean(tgToken.trim()) && Boolean(tgChatId.trim()));

  const renderRightPanelContent = () => (
    <div className="flex flex-col h-full bg-white dark:bg-[#0C1526]">
      <div className="flex items-center border-b border-slate-200 dark:border-slate-800 px-2 pt-2.5 gap-0.5 shrink-0">
        <button
          type="button"
          onClick={() => setRightPanelTab('autoform')}
          className={`flex-1 inline-flex items-center justify-center gap-1 py-2 text-[11px] font-semibold border-b-2 transition-colors whitespace-nowrap ${
            rightPanelTab === 'autoform'
              ? 'border-[#6366F1] text-[#4F46E5] dark:text-indigo-300'
              : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400'
          }`}
        >
          <Zap className="w-3.5 h-3.5" />
          অটো ফর্ম
        </button>
        <button
          type="button"
          onClick={() => setRightPanelTab('design')}
          className={`flex-1 inline-flex items-center justify-center gap-1 py-2 text-[11px] font-semibold border-b-2 transition-colors whitespace-nowrap ${
            rightPanelTab === 'design'
              ? 'border-[#6366F1] text-[#4F46E5] dark:text-indigo-300'
              : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400'
          }`}
        >
          <Palette className="w-3.5 h-3.5" />
          ডিজাইন
        </button>
        <button
          type="button"
          onClick={() => setRightPanelTab('settings')}
          className={`flex-1 inline-flex items-center justify-center gap-1 py-2 text-[11px] font-semibold border-b-2 transition-colors whitespace-nowrap ${
            rightPanelTab === 'settings'
              ? 'border-[#6366F1] text-[#4F46E5] dark:text-indigo-300'
              : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400'
          }`}
        >
          <Settings className="w-3.5 h-3.5" />
          সেটিংস
        </button>
      </div>

      {rightPanelTab === 'autoform' && (
        <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="min-w-0">
              <p className="text-xs font-bold text-slate-900 dark:text-white">
                অটো ফর্ম সেন্ডার
              </p>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                নতুন চ্যাট বা কীওয়ার্ড মিললে অটোমেটিক ফর্ম চ্যাটে ওপেন হবে।
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                const next = { ...draftSettings, autoFormEnabled: !draftSettings.autoFormEnabled };
                void persistAutoFormDraft(
                  next,
                  next.autoFormEnabled ? 'অটো ফর্ম সেন্ডার চালু ও সেভ হয়েছে!' : 'অটো ফর্ম সেন্ডার বন্ধ ও সেভ হয়েছে।',
                );
              }}
              className={`px-2.5 py-1 rounded-lg text-[10px] font-semibold transition-colors shrink-0 ${
                draftSettings.autoFormEnabled
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
              }`}
            >
              {draftSettings.autoFormEnabled ? 'চালু' : 'বন্ধ'}
            </button>
          </div>

          {/* Welcome Auto-Form */}
          <div className="space-y-2 pb-3 border-b border-slate-100 dark:border-slate-800">
            <p className="text-[11px] font-bold text-slate-800 dark:text-slate-100">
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
                  slug ? 'ওয়েলকাম অটো ফর্ম সেট ও সেভ হয়েছে!' : 'ওয়েলকাম অটো ফর্ম সরানো হয়েছে।',
                );
              }}
              className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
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
                className="w-full px-2.5 py-1.5 text-[11px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
              />
            )}
          </div>

          {/* Keyword Auto-Form Rules */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-bold text-slate-800 dark:text-slate-100">
                ২. কীওয়ার্ড ভিত্তিক অটো ফর্ম ({(draftSettings.autoFormRules || []).length}/20)
              </p>
            </div>

            {(draftSettings.autoFormRules || []).length === 0 ? (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-900/60 border border-dashed border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2.5">
                এখনো কোনো রুল যোগ করা হয়নি। নিচে কীওয়ার্ড ও ফর্ম সিলেক্ট করে যোগ করুন।
              </p>
            ) : (
              <div className="space-y-2">
                {(draftSettings.autoFormRules || []).map((rule) => (
                  <div
                    key={rule.id}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/70 p-2.5 space-y-1.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[11px] font-bold text-slate-900 dark:text-white truncate">
                          {rule.formTitle || rule.formSlug}
                        </p>
                        <p className="text-[10px] text-slate-600 dark:text-slate-400 break-words">
                          কীওয়ার্ড: {rule.keywords}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleToggleAutoFormRule(rule.id)}
                          className={`px-1.5 py-0.5 rounded text-[9px] font-semibold ${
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
                          className="p-1 rounded text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                          title="রুল মুছুন"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                    {rule.prompt && (
                      <p className="text-[10px] text-slate-500 dark:text-slate-400 line-clamp-2">
                        {rule.prompt}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Add New Rule Form */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-2.5 space-y-2 bg-white dark:bg-slate-900">
              <p className="text-[10px] font-bold text-slate-700 dark:text-slate-300">
                নতুন অটো রুল যোগ করুন
              </p>
              <div className="flex flex-wrap gap-1">
                {['ডিপোজিট', 'উইথড্র', 'পাসওয়ার্ড', 'ভেরিফাই'].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() =>
                      setNewRuleKeywords((prev) =>
                        prev.trim() ? `${prev.trim()}, ${preset}` : preset,
                      )
                    }
                    className="px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 text-[10px] font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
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
                className="w-full px-2.5 py-1.5 text-[11px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
              <select
                value={newRuleFormSlug}
                onChange={(e) => setNewRuleFormSlug(e.target.value)}
                className="w-full px-2.5 py-1.5 text-[11px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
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
                className="w-full px-2.5 py-1.5 text-[11px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
              />
              <button
                type="button"
                onClick={handleAddAutoFormRule}
                className="w-full inline-flex items-center justify-center gap-1 py-1.5 px-2.5 rounded-lg border border-indigo-200 dark:border-indigo-800 text-[#4F46E5] dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 text-[11px] font-semibold"
              >
                <Plus className="w-3.5 h-3.5" />
                রুল যোগ করুন
              </button>
            </div>
          </div>

          {activePublicForms.length === 0 && (
            <p className="text-[10px] text-amber-700 dark:text-amber-400 leading-snug">
              কোনো সক্রিয় পাবলিক ফর্ম পাওয়া যায়নি। ফর্ম বিল্ডার থেকে একটি ফর্ম Public ও Active করুন।
            </p>
          )}

          <button
            type="button"
            disabled={savingAutoForm}
            onClick={handleSaveAutoFormSettings}
            className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-white text-xs font-semibold transition-opacity disabled:opacity-60"
            style={{ backgroundColor: draftSettings.primaryColor || '#6366F1' }}
          >
            {savingAutoForm ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
            অটো ফর্ম সেটিংস সেভ করুন
          </button>
        </div>
      )}

      {rightPanelTab === 'design' && (
        <div className="flex-1 overflow-y-auto p-3.5 space-y-3.5">
          {/* Exact LiveDesk Welcome Hero Mini Preview */}
          <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 shadow-sm">
            <div
              className="p-3.5 text-white relative"
              style={{
                background: `linear-gradient(165deg, ${draftSettings.primaryColor || '#6366F1'} 0%, #9E97FF 55%, #EEF0FF 100%)`,
              }}
            >
              <div className="flex items-center justify-between mb-3">
                <div className="w-7 h-7 rounded-lg bg-[#2596FF] flex items-center justify-center shadow-sm">
                  <Globe className="w-4 h-4 text-white" />
                </div>
                <div className="flex items-center -space-x-1.5">
                  {previewAvatars.map((av) => (
                    <img
                      key={av.id}
                      src={av.imageUrl}
                      alt={av.name}
                      referrerPolicy="no-referrer"
                      className="w-5 h-5 rounded-full object-cover border border-white bg-slate-200"
                    />
                  ))}
                  <span className="w-5 h-5 rounded-full bg-white/95 border border-white flex items-center justify-center text-[7px] font-bold text-slate-700 tabular-nums">
                    +{draftSettings.extraAgentsCount}
                  </span>
                </div>
              </div>
              <p className="text-xs font-extrabold leading-snug drop-shadow-sm">
                ✨ {draftSettings.welcomeHeading || 'স্বাগতম'} ✨
              </p>
              {draftSettings.welcomeSubtitle && (
                <p className="text-[10px] text-white/95 mt-0.5 truncate">
                  {draftSettings.welcomeSubtitle}
                </p>
              )}
              <div className="mt-2.5 bg-white rounded-xl p-2.5 text-slate-800 shadow-sm space-y-1.5">
                <div className="flex items-start gap-2">
                  <div
                    className="w-6 h-6 rounded-full flex items-center justify-center text-white shrink-0"
                    style={{ backgroundColor: draftSettings.primaryColor || '#6366F1' }}
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold text-slate-900 truncate">
                      ✨ {draftSettings.brandTitle} - এ স্বাগতম
                    </p>
                    <p className="text-[9px] text-slate-500 line-clamp-2 leading-tight">
                      {draftSettings.welcomeBody}
                    </p>
                  </div>
                </div>
                <p className="text-[9px] text-emerald-600 font-medium flex items-center gap-1">
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      draftSettings.isOnline ? 'bg-emerald-500' : 'bg-slate-400'
                    }`}
                  />
                  {draftSettings.isOnline ? draftSettings.replyHint || 'Online now' : 'Offline — leave a message'}
                </p>
                <div className="flex justify-center pt-0.5">
                  <div
                    className="inline-flex items-center justify-center px-5 py-1.5 rounded-full text-center text-white text-[10px] font-bold"
                    style={{ backgroundColor: draftSettings.primaryColor || '#6366F1' }}
                  >
                    Start Conversation
                  </div>
                </div>
              </div>
            </div>
          </div>

          <form onSubmit={handleSaveWidgetSettings} className="space-y-2.5">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  ব্র্যান্ড নাম
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={draftSettings.brandTitle}
                  onChange={(e) => setDraftSettings((p) => ({ ...p, brandTitle: e.target.value }))}
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  এজেন্ট নাম
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={draftSettings.agentLabel}
                  onChange={(e) => setDraftSettings((p) => ({ ...p, agentLabel: e.target.value }))}
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                ওয়েলকাম হেডিং
              </label>
              <input
                type="text"
                maxLength={140}
                value={draftSettings.welcomeHeading}
                onChange={(e) => setDraftSettings((p) => ({ ...p, welcomeHeading: e.target.value }))}
                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                সাবটাইটেল / অফার লাইন
              </label>
              <input
                type="text"
                maxLength={200}
                value={draftSettings.welcomeSubtitle || ''}
                onChange={(e) => setDraftSettings((p) => ({ ...p, welcomeSubtitle: e.target.value }))}
                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                স্বাগতম বার্তা
              </label>
              <textarea
                rows={2}
                maxLength={300}
                value={draftSettings.welcomeBody || ''}
                onChange={(e) => setDraftSettings((p) => ({ ...p, welcomeBody: e.target.value }))}
                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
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
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  থিম কালার
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="color"
                    value={draftSettings.primaryColor || '#6366F1'}
                    onChange={(e) => setDraftSettings((p) => ({ ...p, primaryColor: e.target.value }))}
                    className="w-8 h-8 rounded border border-slate-200 dark:border-slate-700 cursor-pointer shrink-0"
                  />
                  <input
                    type="text"
                    maxLength={20}
                    value={draftSettings.primaryColor || '#6366F1'}
                    onChange={(e) => setDraftSettings((p) => ({ ...p, primaryColor: e.target.value }))}
                    className="w-full px-2 py-1.5 text-[11px] font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                  />
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between py-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                লাইভ চ্যাট অনলাইন স্ট্যাটাস
              </span>
              <button
                type="button"
                onClick={() => setDraftSettings((p) => ({ ...p, isOnline: !p.isOnline }))}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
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
              disabled={savingSettings}
              className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-white text-xs font-semibold transition-opacity disabled:opacity-60"
              style={{ backgroundColor: draftSettings.primaryColor || '#6366F1' }}
            >
              {savingSettings ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
              ডিজাইন সংরক্ষণ করুন
            </button>
          </form>
        </div>
      )}

      {rightPanelTab === 'settings' && (
        <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
          {/* Live Chat Telegram Notification Card */}
          <form
            onSubmit={handleSaveTelegramAlerts}
            className="space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <Bell className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                  Telegram নোটিফিকেশন
                </span>
              </div>
              <button
                type="button"
                onClick={() => setTgEnabled((v) => !v)}
                className={`px-2 py-0.5 rounded-md text-[10px] font-semibold transition-colors shrink-0 ${
                  tgEnabled
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
                }`}
              >
                {tgEnabled ? 'চালু' : 'বন্ধ'}
              </button>
            </div>
            <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-relaxed">
              {tgEnvActive
                ? 'সার্ভার সিক্রেট থেকে চালু আছে। প্রতিটি মেসেজের বাটন বা /forms কমান্ড দিয়ে সরাসরি ফর্ম পাঠাতে পারবেন।'
                : 'কাস্টমার মেসেজ পাঠালে Telegram-এ অ্যালার্ট যাবে এবং বাটন বা /forms দিয়ে ফর্ম পাঠানো যাবে।'}
            </p>
            <div>
              <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                Telegram Bot Token
              </label>
              <div className="relative">
                <input
                  type={tgShowToken ? 'text' : 'password'}
                  value={tgToken}
                  onChange={(e) => setTgToken(e.target.value)}
                  placeholder="123456:ABC-DEF..."
                  className="w-full pl-2.5 pr-8 py-1.5 text-[11px] font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                />
                <button
                  type="button"
                  onClick={() => setTgShowToken((v) => !v)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  aria-label="টোকেন দেখান"
                >
                  {tgShowToken ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>
            <div>
              <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                Telegram Chat ID
              </label>
              <input
                type="text"
                value={tgChatId}
                onChange={(e) => setTgChatId(e.target.value)}
                placeholder="উদাঃ 123456789"
                className="w-full px-2.5 py-1.5 text-[11px] font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={tgTesting || !tgToken.trim() || !tgChatId.trim()}
                onClick={handleTestTelegramAlerts}
                className="inline-flex items-center justify-center gap-1 py-1.5 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
              >
                {tgTesting ? <Loader2 className="w-3 h-3 animate-spin" /> : <Send className="w-3 h-3" />}
                টেস্ট
              </button>
              <button
                type="submit"
                disabled={tgSaving}
                className="inline-flex items-center justify-center gap-1 py-1.5 px-2.5 rounded-lg bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 text-white text-[11px] font-semibold disabled:opacity-60"
              >
                {tgSaving ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
                সেভ করুন
              </button>
            </div>
          </form>

          {/* Live Chat Google Sheet Auto-Save Card */}
          <div className="pt-3.5 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                  Google Sheet অটো-সেভ
                </span>
              </div>
              <button
                type="button"
                onClick={() =>
                  setDraftSettings((p) => ({
                    ...p,
                    sheetSyncEnabled: p.sheetSyncEnabled === false ? true : false,
                  }))
                }
                className={`px-2 py-0.5 rounded-md text-[10px] font-semibold transition-colors shrink-0 ${
                  draftSettings.sheetSyncEnabled !== false
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
                }`}
              >
                {draftSettings.sheetSyncEnabled !== false ? 'চালু' : 'বন্ধ'}
              </button>
            </div>
            <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-relaxed">
              কাস্টমার ও এজেন্টের প্রতিটি লাইভ চ্যাট SMS স্বয়ংক্রিয়ভাবে নিচের Google Sheet ট্যাবে জমা হবে।
            </p>
            <div>
              <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                ওয়ার্কশিট ট্যাবের নাম
              </label>
              <input
                type="text"
                maxLength={80}
                value={draftSettings.sheetTitle ?? 'Live Chat SMS'}
                onChange={(e) => setDraftSettings((p) => ({ ...p, sheetTitle: e.target.value }))}
                placeholder="Live Chat SMS"
                className="w-full px-2.5 py-1.5 text-[11px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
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
                className="w-full px-2.5 py-1.5 text-[11px] font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={testingSheetCfg}
                onClick={handleTestLiveChatSheet}
                className="inline-flex items-center justify-center gap-1 py-1.5 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
              >
                {testingSheetCfg ? <Loader2 className="w-3 h-3 animate-spin" /> : <Send className="w-3 h-3" />}
                টেস্ট পাঠান
              </button>
              <button
                type="button"
                disabled={savingSheetCfg}
                onClick={handleSaveLiveChatSheetSettings}
                className="inline-flex items-center justify-center gap-1 py-1.5 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold disabled:opacity-60"
              >
                {savingSheetCfg ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
                সেভ করুন
              </button>
            </div>
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(APPS_SCRIPT_DRIVE_SHEETS_CODE);
                  onNotify('Google Drive + Sheets Apps Script কোড কপি হয়েছে! স্ক্রিপ্টে পেস্ট করে New version ডিপ্লয় করুন।', 'success');
                } catch {
                  onNotify('কোড কপি করা যায়নি। সেটিংস থেকে চেষ্টা করুন।', 'error');
                }
              }}
              className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/30 hover:bg-emerald-100/70 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300"
            >
              <Copy className="w-3 h-3" />
              Drive + Sheets Apps Script কোড কপি করুন
            </button>
          </div>
        </div>
      )}
    </div>
  );

  const checkedIdSet = useMemo(() => new Set(checkedSessionIds), [checkedSessionIds]);
  const checkedSessions = useMemo(
    () => sessions.filter((s) => checkedIdSet.has(s.id)),
    [sessions, checkedIdSet],
  );
  const allFilteredChecked =
    filteredSessions.length > 0 && filteredSessions.every((s) => checkedIdSet.has(s.id));

  const toggleCheckedSession = (id: string) => {
    setCheckedSessionIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const toggleCheckAllFiltered = () => {
    if (allFilteredChecked) {
      const fIds = new Set(filteredSessions.map((s) => s.id));
      setCheckedSessionIds((prev) => prev.filter((id) => !fIds.has(id)));
    } else {
      const merged = new Set([...checkedSessionIds, ...filteredSessions.map((s) => s.id)]);
      setCheckedSessionIds(Array.from(merged));
    }
  };

  const handleBulkPrintChats = () => {
    if (checkedSessions.length === 0) return;
    setChatPrintMode('selected');
    window.setTimeout(() => {
      window.print();
    }, 80);
  };

  const handlePrintActiveChat = () => {
    if (!activeSession) return;
    setChatPrintMode('single');
    window.setTimeout(() => {
      window.print();
    }, 80);
  };

  const handleBulkDeleteChatsConfirmed = async () => {
    if (checkedSessions.length === 0 || bulkDeleting) return;
    setBulkDeleting(true);
    try {
      let okCount = 0;
      for (const s of checkedSessions) {
        try {
          await deleteLiveChatSession(s.id);
          okCount += 1;
        } catch {
          // continue deleting remaining selected chats
        }
      }
      if (selectedId && checkedIdSet.has(selectedId)) {
        setSelectedId(null);
        setMessages([]);
        setMobileShowChat(false);
      }
      setCheckedSessionIds([]);
      setConfirmBulkDelete(false);
      onNotify(`${okCount}টি চ্যাট স্থায়ীভাবে ডিলিট করা হয়েছে।`, 'success');
    } catch {
      onNotify('মার্ক করা চ্যাট ডিলিট করা যায়নি।', 'error');
    } finally {
      setBulkDeleting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="print:hidden space-y-4">
      {/* Clean top workspace strip */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-lg font-bold text-slate-900 dark:text-white">
            লাইভ চ্যাট সিস্টেম
          </h1>
          <div className="flex items-center flex-wrap gap-2 text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            <span>মোট চ্যাট: {sessions.length}</span>
            <span aria-hidden="true">·</span>
            <span>খোলা: {openCount}</span>
            <span aria-hidden="true">·</span>
            <span>অপঠিত: {unreadTotal}</span>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => {
                setRightPanelTab('settings');
                setShowMobileRightPanel(true);
              }}
              className={`font-semibold hover:underline ${
                telegramActive
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {telegramActive ? 'Telegram চালু' : 'Telegram বন্ধ'}
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <button
            type="button"
            onClick={() => handleCopy(standaloneChatUrl, 'url', 'লাইভ চ্যাট লিংক কপি হয়েছে।')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0C1526] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            {copiedKey === 'url' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            চ্যাট লিংক কপি
          </button>
          <button
            type="button"
            onClick={onOpenStandaloneChat}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-white text-xs font-semibold shadow-sm transition-opacity hover:opacity-95 whitespace-nowrap"
            style={{ backgroundColor: accent }}
          >
            <ExternalLink className="w-3.5 h-3.5" />
            লাইভ চ্যাট খুলুন
          </button>
          <button
            type="button"
            onClick={() => {
              setRightPanelTab('autoform');
              setShowMobileRightPanel(true);
            }}
            className="lg:hidden inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0C1526] text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap"
          >
            <Zap className="w-3.5 h-3.5" />
            অটো ফর্ম
          </button>
          <button
            type="button"
            onClick={() => {
              setRightPanelTab('design');
              setShowMobileRightPanel(true);
            }}
            className="lg:hidden inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0C1526] text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap"
          >
            <Palette className="w-3.5 h-3.5" />
            ডিজাইন
          </button>
          <button
            type="button"
            onClick={() => {
              setRightPanelTab('settings');
              setShowMobileRightPanel(true);
            }}
            className="lg:hidden inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0C1526] text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap"
          >
            <Settings className="w-3.5 h-3.5" />
            সেটিংস
          </button>
        </div>
      </div>

      {/* Main 3-column LiveDesk Admin Console */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1526] overflow-hidden flex h-[calc(100vh-220px)] min-h-[560px]">
        {/* Left: Conversation Inbox */}
        <aside
          className={`${
            mobileShowChat ? 'hidden md:flex' : 'flex'
          } flex-col w-full md:w-72 lg:w-80 border-r border-slate-200 dark:border-slate-800 shrink-0 min-w-0`}
        >
          <div className="p-3 border-b border-slate-100 dark:border-slate-800 space-y-2.5">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-[#2596FF] flex items-center justify-center shrink-0">
                <Globe className="w-4 h-4 text-white" />
              </div>
              <span className="text-sm font-bold text-slate-900 dark:text-white truncate">
                {settings.brandTitle} ইনবক্স
              </span>
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="নাম, বিষয় বা মেসেজ খুঁজুন..."
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#6366F1]/25"
              />
            </div>

            <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800/80 p-1 rounded-lg">
              {FILTER_TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterStatus(tab.id)}
                  className={`flex-1 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap ${
                    filterStatus === tab.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {filteredSessions.length > 0 && (
              <div className="flex items-center justify-between gap-2 pt-1">
                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={allFilteredChecked}
                    onChange={toggleCheckAllFiltered}
                    className="w-3.5 h-3.5 rounded accent-[#6366F1] cursor-pointer"
                  />
                  {checkedSessions.length > 0
                    ? `${checkedSessions.length}টি মার্ক`
                    : `সব মার্ক (${filteredSessions.length})`}
                </label>
                {checkedSessions.length > 0 && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={handleBulkPrintChats}
                      title="মার্ক করা চ্যাট প্রিন্ট করুন"
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-[10px] font-semibold"
                    >
                      <Printer className="w-3 h-3" />
                      প্রিন্ট
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmBulkDelete(true)}
                      title="মার্ক করা চ্যাট ডিলিট করুন"
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-semibold"
                    >
                      <Trash2 className="w-3 h-3" />
                      ডিলিট
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
            {loadingSessions ? (
              <div className="p-4 space-y-3 animate-pulse">
                {[1, 2, 3].map((k) => (
                  <div key={k} className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-full bg-slate-200 dark:bg-slate-800 shrink-0" />
                    <div className="flex-1 space-y-1.5">
                      <div className="h-3 bg-slate-200 dark:bg-slate-800 rounded w-1/2" />
                      <div className="h-2.5 bg-slate-100 dark:bg-slate-800/60 rounded w-4/5" />
                    </div>
                  </div>
                ))}
              </div>
            ) : filteredSessions.length === 0 ? (
              <div className="p-6 text-center space-y-3">
                <div className="w-11 h-11 rounded-full bg-[#EDE9FE] text-[#4F46E5] flex items-center justify-center mx-auto">
                  <MessageCircle className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <p className="text-xs font-bold text-slate-900 dark:text-white">
                    এখনো কোনো লাইভ চ্যাট নেই
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    কাস্টমাররা লাইভ চ্যাট লিংকে মেসেজ পাঠালেই এখানে রিয়েল-টাইমে দেখা যাবে।
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenStandaloneChat}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-white text-[11px] font-semibold"
                  style={{ backgroundColor: accent }}
                >
                  <ExternalLink className="w-3 h-3" />
                  টেস্ট চ্যাট খুলুন
                </button>
              </div>
            ) : (
              filteredSessions.map((s) => {
                const selected = s.id === selectedId;
                const isChecked = checkedIdSet.has(s.id);
                const unread = Number(s.unreadByAdmin) || 0;
                return (
                  <div
                    key={s.id}
                    className={`w-full px-3 py-3 flex items-start gap-2 transition-colors ${
                      selected
                        ? 'bg-[#EDE9FE]/60 dark:bg-indigo-500/15'
                        : isChecked
                        ? 'bg-blue-50/70 dark:bg-blue-950/30'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => toggleCheckedSession(s.id)}
                      aria-label={`${s.visitorName} মার্ক করুন`}
                      className="mt-2.5 w-3.5 h-3.5 rounded accent-[#6366F1] cursor-pointer shrink-0"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedId(s.id);
                        setMobileShowChat(true);
                        if (unread > 0) markChatReadByAdmin(s.id);
                      }}
                      className="flex-1 min-w-0 text-left flex items-start gap-2.5"
                    >
                      <div className="w-9 h-9 rounded-full bg-[#EDE9FE] text-[#4F46E5] flex items-center justify-center font-bold text-xs shrink-0">
                        {s.visitorName.trim().charAt(0).toUpperCase() || 'V'}
                      </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          {s.visitorName}
                        </span>
                        <span className="text-[10px] text-slate-400 tabular-nums shrink-0">
                          {formatChatTimeShort(s.updatedAt)}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate mt-0.5">
                        {s.lastSender === 'agent' ? 'আপনি: ' : ''}
                        {s.lastMessage || 'নতুন চ্যাট'}
                      </p>
                      <div className="flex items-center justify-between gap-2 mt-1">
                        <span className="text-[10px] text-slate-400 truncate">
                          {STATUS_LABELS[s.status]} · {s.topic || 'সাপোর্ট'}
                        </span>
                        {unread > 0 && (
                          <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#6366F1] text-white text-[10px] font-bold flex items-center justify-center tabular-nums shrink-0">
                            {unread > 99 ? '99+' : unread}
                          </span>
                        )}
                      </div>
                      </div>
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </aside>

        {/* Center: LiveDesk-style Real-Time Chat Window */}
        <section
          className={`${
            mobileShowChat ? 'flex' : 'hidden md:flex'
          } relative flex-1 flex-col min-w-0 bg-white dark:bg-[#0F172A]`}
        >
          {!activeSession ? (
            <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-4">
              <div className="w-14 h-14 rounded-2xl bg-[#2596FF] flex items-center justify-center shadow-sm">
                <Globe className="w-8 h-8 text-white" />
              </div>
              <div className="space-y-1 max-w-sm">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  {settings.brandTitle} লাইভ চ্যাট প্রস্তুত
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  বাম তালিকা থেকে একটি চ্যাট নির্বাচন করুন, অথবা নতুন লাইভ চ্যাট লিংকটি কপি করে কাস্টমারদের সাথে শেয়ার করুন।
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleCopy(standaloneChatUrl, 'empty-url', 'লাইভ চ্যাট লিংক কপি হয়েছে।')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <Copy className="w-3.5 h-3.5" />
                  লিংক কপি করুন
                </button>
                <button
                  type="button"
                  onClick={onOpenStandaloneChat}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-white text-xs font-semibold"
                  style={{ backgroundColor: accent }}
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  লাইভ উইজেট দেখুন
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Exact LiveDesk Header */}
              <div className="h-14 px-3 sm:px-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-white shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => setMobileShowChat(false)}
                    className="md:hidden p-1.5 rounded-lg text-slate-600 hover:bg-slate-100"
                    aria-label="তালিকায় ফিরুন"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <div className="w-8 h-8 rounded-lg bg-[#2596FF] flex items-center justify-center shrink-0">
                    <Globe className="w-5 h-5 text-white" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900 truncate">
                      {activeSession.visitorName}
                    </p>
                    <p className="text-[11px] text-slate-500 truncate">
                      {activeSession.visitorContact || activeSession.topic || settings.agentLabel}
                      {' · '}
                      {STATUS_LABELS[activeSession.status]}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {activeSession.status !== 'resolved' ? (
                    <button
                      type="button"
                      disabled={closingChat}
                      onClick={async () => {
                        setClosingChat(true);
                        try {
                          const av = getAgentAvatarForSeed(activeSession.id);
                          await closeLiveChatSession(activeSession.id, 'admin', settings.agentLabel || av.name);
                          onNotify('চ্যাটটি ক্লোজ করা হয়েছে।', 'success');
                        } catch {
                          onNotify('চ্যাট ক্লোজ করা যায়নি।', 'error');
                        } finally {
                          setClosingChat(false);
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-semibold transition-colors whitespace-nowrap disabled:opacity-60"
                    >
                      {closingChat ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5" />
                      )}
                      চ্যাট ক্লোজ
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleStatusChange(activeSession.id, 'open')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-[11px] font-semibold transition-colors whitespace-nowrap"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      পুনরায় খুলুন
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowInfoPanel((v) => !v)}
                    className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap ${
                      showInfoPanel
                        ? 'bg-[#EDE9FE] text-[#4F46E5]'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                    title="ভিজিটর তথ্য"
                  >
                    <Info className="w-4 h-4" />
                    <span className="hidden sm:inline">তথ্য</span>
                  </button>
                  <button
                    type="button"
                    onClick={handlePrintActiveChat}
                    className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 transition-colors"
                    title="এই চ্যাট প্রিন্ট করুন"
                  >
                    <Printer className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(activeSession.id)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                    title="চ্যাট ডিলিট"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Visitor Info Popover / Drawer opened from Chat Header */}
              {showInfoPanel && (
                <div className="absolute top-14 right-0 left-0 sm:left-auto sm:w-80 z-30 border-b sm:border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1526] shadow-xl rounded-b-xl sm:rounded-bl-xl max-h-[calc(100%-3.5rem)] overflow-y-auto">
                  <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-100 dark:border-slate-800">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                      <Info className="w-3.5 h-3.5 text-[#4F46E5]" />
                      ভিজিটর তথ্য
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowInfoPanel(false)}
                      className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700"
                      aria-label="তথ্য বন্ধ করুন"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="p-4 space-y-4">
                    <div className="flex items-center gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
                      <div className="w-10 h-10 rounded-full bg-[#EDE9FE] text-[#4F46E5] flex items-center justify-center font-bold text-sm shrink-0">
                        {activeSession.visitorName.trim().charAt(0).toUpperCase() || 'V'}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                          {activeSession.visitorName}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {activeSession.visitorContact || 'কোনো নম্বর দেওয়া হয়নি'}
                        </p>
                      </div>
                    </div>

                    <div className="space-y-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-500 dark:text-slate-400">বিষয়</span>
                        <span className="font-medium text-slate-900 dark:text-slate-100 text-right truncate max-w-[170px]">
                          {activeSession.topic || 'সাধারণ সাপোর্ট'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-500 dark:text-slate-400">উৎস</span>
                        <span className="font-medium text-slate-900 dark:text-slate-100 text-right truncate max-w-[170px]">
                          {activeSession.formTitle}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-500 dark:text-slate-400">শুরু</span>
                        <span className="font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                          {formatChatDateLabel(activeSession.createdAt)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-500 dark:text-slate-400">সেশন আইডি</span>
                        <button
                          type="button"
                          onClick={() => handleCopy(activeSession.id, 'sid', 'সেশন আইডি কপি হয়েছে।')}
                          className="inline-flex items-center gap-1 font-mono text-[10px] text-[#4F46E5] dark:text-indigo-300 hover:underline truncate max-w-[160px]"
                        >
                          <span className="truncate">{activeSession.id.slice(0, 14)}…</span>
                          {copiedKey === 'sid' ? <Check className="w-3 h-3 shrink-0" /> : <Copy className="w-3 h-3 shrink-0" />}
                        </button>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                      <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        চ্যাট স্ট্যাটাস পরিবর্তন
                      </p>
                      <div className="grid grid-cols-3 gap-1.5">
                        {(['open', 'pending', 'resolved'] as LiveChatStatus[]).map((st) => (
                          <button
                            key={st}
                            type="button"
                            onClick={() => handleStatusChange(activeSession.id, st)}
                            className={`py-1.5 px-2 rounded-lg text-[11px] font-semibold border transition-colors ${
                              activeSession.status === st
                                ? st === 'resolved'
                                  ? 'bg-emerald-600 text-white border-emerald-600'
                                  : st === 'pending'
                                  ? 'bg-amber-500 text-white border-amber-500'
                                  : 'bg-[#6366F1] text-white border-[#6366F1]'
                                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                            }`}
                          >
                            {STATUS_LABELS[st]}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() => {
                          setShowInfoPanel(false);
                          setConfirmDeleteId(activeSession.id);
                        }}
                        className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 text-xs font-semibold transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        কনভারসেশন ডিলিট করুন
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Exact LiveDesk Light Chat Feed */}
              <div className="flex-1 overflow-y-auto px-3 sm:px-5 py-4 space-y-4 bg-white">
                <div className="text-center">
                  <span className="text-[11px] text-slate-400 font-medium">
                    {formatChatDateLabel(activeSession.createdAt)}
                  </span>
                </div>

                {loadingMessages ? (
                  <div className="flex justify-center py-8">
                    <Loader2 className="w-5 h-5 animate-spin text-[#6366F1]" />
                  </div>
                ) : (
                  messages.map((msg) => {
                    if (msg.sender === 'visitor') {
                      return (
                        <div key={msg.id} className="flex justify-end">
                          <div className="max-w-[82%] sm:max-w-[70%] bg-[#EDE9FE] text-slate-900 rounded-2xl rounded-br-sm px-3.5 py-2.5 text-[13px] leading-relaxed space-y-2 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                            {msg.imageDataUrl && (
                              <button
                                type="button"
                                onClick={() => setLightboxImage(msg.imageDataUrl || null)}
                                className="block rounded-xl overflow-hidden border border-indigo-200/80"
                              >
                                <img
                                  src={msg.imageDataUrl}
                                  alt="ভিজিটরের পাঠানো স্ক্রিনশট"
                                  referrerPolicy="no-referrer"
                                  className="max-h-56 w-auto object-contain bg-white"
                                />
                              </button>
                            )}
                            <div className="flex items-start gap-2">
                              {msg.messageType === 'btn' && (
                                <span className="mt-0.5 inline-flex items-center px-1.5 py-0.5 rounded bg-slate-200/90 text-slate-700 text-[9px] font-bold shrink-0 tracking-wide">
                                  BTN
                                </span>
                              )}
                              <span className="whitespace-pre-wrap break-words">{msg.text}</span>
                            </div>
                            <div className="flex items-center justify-end gap-2">
                              <span className="text-[10px] text-slate-400 tabular-nums">
                                {formatChatTimeShort(msg.createdAt)}
                              </span>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteMsg(msg)}
                                className="text-slate-400 hover:text-rose-600 transition-colors"
                                title="মেসেজ ডিলিট করুন"
                                aria-label="মেসেজ ডিলিট করুন"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    }

                    const agentAvatar = getAgentAvatarForSeed(activeSession.id);
                    const isFormLink = msg.messageType === 'form_link' && msg.formSlug;
                    const formFullUrl = isFormLink
                      ? `${window.location.origin}/form/${msg.formSlug}`
                      : '';

                    if (msg.sender === 'system' && msg.text.includes('ক্লোজ করেছেন')) {
                      return (
                        <div key={msg.id} className="text-center py-1">
                          <span className="inline-block px-3 py-1 rounded-full bg-slate-100 text-slate-600 text-[11px] font-medium">
                            {msg.text}
                          </span>
                        </div>
                      );
                    }

                    return (
                      <div key={msg.id} className="flex items-start gap-2.5">
                        <img
                          src={agentAvatar.imageUrl}
                          alt={agentAvatar.name}
                          referrerPolicy="no-referrer"
                          className="w-7 h-7 rounded-full object-cover border border-indigo-100 bg-slate-100 shrink-0 mt-0.5"
                        />
                        <div className="max-w-[85%] sm:max-w-[74%] space-y-1">
                          <p className="text-[11px] font-medium text-slate-500">
                            {msg.senderName || settings.agentLabel}
                          </p>
                          <div className="text-[13px] text-slate-900 leading-relaxed whitespace-pre-wrap break-words space-y-2">
                            {msg.imageDataUrl && (
                              <button
                                type="button"
                                onClick={() => setLightboxImage(msg.imageDataUrl || null)}
                                className="block rounded-xl overflow-hidden border border-slate-200"
                              >
                                <img
                                  src={msg.imageDataUrl}
                                  alt="এজেন্টের পাঠানো ছবি"
                                  referrerPolicy="no-referrer"
                                  className="max-h-56 w-auto object-contain bg-slate-50"
                                />
                              </button>
                            )}
                            {isFormLink ? (
                              <div className="rounded-xl border border-[#C7D2FE] bg-[#F5F3FF] p-3 space-y-2 max-w-xs">
                                <div className="flex items-start gap-2">
                                  <div className="w-8 h-8 rounded-lg bg-[#6366F1] text-white flex items-center justify-center shrink-0">
                                    <FileText className="w-4 h-4" />
                                  </div>
                                  <div className="min-w-0">
                                    <p className="text-xs font-bold text-slate-900 truncate">
                                      {msg.formTitle || 'অনলাইন ফর্ম'}
                                    </p>
                                    <p className="text-[11px] text-slate-600 leading-snug mt-0.5">
                                      {msg.text}
                                    </p>
                                  </div>
                                </div>
                                <div className="flex items-center justify-between gap-2 pt-1 border-t border-indigo-100">
                                  <span className="text-[10px] font-mono text-[#4F46E5] truncate">
                                    /form/{msg.formSlug}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => handleCopy(formFullUrl, `frm_${msg.id}`, 'ফর্ম লিংক কপি হয়েছে।')}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white border border-indigo-200 text-[10px] font-semibold text-[#4F46E5] hover:bg-indigo-50 shrink-0"
                                  >
                                    {copiedKey === `frm_${msg.id}` ? (
                                      <Check className="w-3 h-3 text-emerald-600" />
                                    ) : (
                                      <Copy className="w-3 h-3" />
                                    )}
                                    কপি
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <p>{msg.text}</p>
                            )}
                          </div>
                          <div className="flex items-center gap-2 text-slate-400">
                            <button
                              type="button"
                              onClick={() => handleCopy(isFormLink ? formFullUrl : msg.text, `msg_${msg.id}`, 'কপি হয়েছে।')}
                              className="hover:text-slate-600 transition-colors"
                              title="কপি"
                            >
                              {copiedKey === `msg_${msg.id}` ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteMsg(msg)}
                              className="hover:text-rose-600 transition-colors"
                              title="ভুল মেসেজ ডিলিট করুন"
                              aria-label="মেসেজ ডিলিট করুন"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                            <span className="text-[10px] tabular-nums">
                              {formatChatTimeShort(msg.createdAt)}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}

                {activeSession.visitorTyping && (
                  <div className="flex justify-end">
                    <div className="bg-[#EDE9FE] px-3.5 py-2.5 rounded-2xl rounded-br-sm inline-flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#6366F1] animate-bounce" />
                      <span className="w-1.5 h-1.5 rounded-full bg-[#6366F1] animate-bounce [animation-delay:120ms]" />
                      <span className="w-1.5 h-1.5 rounded-full bg-[#6366F1] animate-bounce [animation-delay:240ms]" />
                    </div>
                  </div>
                )}

                <div ref={messagesEndRef} />
              </div>

              {/* Ready Quick-Reply Buttons Tray */}
              <div className="px-3 sm:px-4 py-2 border-t border-slate-100 bg-slate-50/70 flex items-center gap-1.5 overflow-x-auto shrink-0">
                {ADMIN_QUICK_REPLIES.map((qr) => (
                  <button
                    key={qr.id}
                    type="button"
                    disabled={sending}
                    onClick={() =>
                      handleSendReply(undefined, {
                        text: qr.text,
                        type: qr.messageType === 'checklist' ? 'checklist' : 'text',
                      })
                    }
                    className="px-2.5 py-1 rounded-full border border-[#C7D2FE] bg-white hover:bg-[#EDE9FE] text-[#4338CA] text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors disabled:opacity-50"
                  >
                    {qr.label}
                  </button>
                ))}
              </div>

              {/* Pending Image Preview */}
              {pendingImageDataUrl && (
                <div className="px-4 py-2 border-t border-slate-100 bg-white flex items-center gap-2 shrink-0">
                  <img
                    src={pendingImageDataUrl}
                    alt="পাঠানোর জন্য নির্বাচিত ছবি"
                    referrerPolicy="no-referrer"
                    className="h-12 w-12 rounded-lg object-cover border border-slate-200"
                  />
                  <span className="text-xs text-slate-600 flex-1">ছবি পাঠানোর জন্য প্রস্তুত</span>
                  <button
                    type="button"
                    onClick={() => setPendingImageDataUrl(null)}
                    className="p-1 rounded-full hover:bg-slate-100 text-slate-500"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Exact LiveDesk Bottom Composer + Send Form Link Picker */}
              {activeSession.status === 'resolved' ? (
                <div className="px-4 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3 shrink-0">
                  <p className="text-xs text-slate-600 font-medium">
                    এই চ্যাটটি ক্লোজ করা হয়েছে। মেসেজ পাঠাতে পুনরায় খুলুন।
                  </p>
                  <button
                    type="button"
                    onClick={() => handleStatusChange(activeSession.id, 'open')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#6366F1] text-white text-xs font-semibold whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    পুনরায় খুলুন
                  </button>
                </div>
              ) : (
                <form
                  onSubmit={handleSendReply}
                  className="relative px-3 sm:px-4 py-2.5 border-t border-slate-200 bg-white shrink-0"
                >
                  {showFormPicker && (
                    <div className="absolute bottom-16 right-3 sm:right-14 w-72 max-w-[90vw] bg-white border border-slate-200 rounded-xl shadow-xl p-2.5 z-30 space-y-2">
                      <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-100">
                        <span className="text-xs font-bold text-slate-900">
                          ফর্ম লিংক পাঠান
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowFormPicker(false)}
                          className="p-0.5 rounded hover:bg-slate-100 text-slate-400"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <input
                        type="text"
                        value={formSearch}
                        onChange={(e) => setFormSearch(e.target.value)}
                        placeholder="ফর্ম খুঁজুন..."
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 text-slate-900 focus:outline-none focus:border-[#6366F1]"
                      />
                      <div className="max-h-52 overflow-y-auto divide-y divide-slate-100">
                        {forms
                          .filter((f) => {
                            if (!f.isActive) return false;
                            const q = formSearch.trim().toLowerCase();
                            if (!q) return true;
                            return (
                              f.title.toLowerCase().includes(q) ||
                              f.name.toLowerCase().includes(q) ||
                              f.slug.toLowerCase().includes(q)
                            );
                          })
                          .map((f) => (
                            <button
                              key={f.id}
                              type="button"
                              disabled={sending}
                              onClick={async () => {
                                setSending(true);
                                setShowFormPicker(false);
                                try {
                                  await sendLiveChatMessage({
                                    sessionId: activeSession.id,
                                    sender: 'agent',
                                    senderName: settings.agentLabel || 'Live Agent',
                                    text: `অনুগ্রহ করে "${f.title}" ফর্মটি পূরণ করে সাবমিট করুন।`,
                                    messageType: 'form_link',
                                    formSlug: f.slug,
                                    formTitle: f.title,
                                  });
                                  logLiveChatSmsToSheet({
                                    sessionId: activeSession.id,
                                    sender: 'agent',
                                    senderName: settings.agentLabel || 'Live Agent',
                                    visitorContact: activeSession.visitorContact || '',
                                    topic: activeSession.topic || 'ফর্ম পাঠানো',
                                    messageType: 'form_link',
                                    text: `অনুগ্রহ করে "${f.title}" ফর্মটি পূরণ করে সাবমিট করুন।`,
                                    formTitle: f.title,
                                    sheetSyncEnabled: settings.sheetSyncEnabled !== false,
                                    sheetTitle: settings.sheetTitle || 'Live Chat SMS',
                                    appsScriptUrl: settings.sheetAppsScriptUrl || '',
                                  }).catch(() => {});
                                  onNotify(`"${f.name}" ফর্ম লিংক পাঠানো হয়েছে।`, 'success');
                                } catch {
                                  onNotify('ফর্ম লিংক পাঠানো যায়নি।', 'error');
                                } finally {
                                  setSending(false);
                                }
                              }}
                              className="w-full text-left py-2 px-1.5 hover:bg-[#F5F3FF] rounded-lg flex items-center justify-between gap-2 transition-colors"
                            >
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-slate-900 truncate">
                                  {f.title}
                                </p>
                                <p className="text-[10px] text-slate-400 font-mono truncate">
                                  /form/{f.slug}
                                </p>
                              </div>
                              <Send className="w-3.5 h-3.5 text-[#6366F1] shrink-0" />
                            </button>
                          ))}
                        {forms.filter((f) => f.isActive).length === 0 && (
                          <p className="text-[11px] text-slate-500 text-center py-4">
                            কোনো অ্যাক্টিভ ফর্ম নেই।
                          </p>
                        )}
                      </div>
                    </div>
                  )}

                  {showEmoji && (
                    <div className="absolute bottom-14 right-16 bg-white border border-slate-200 rounded-xl shadow-lg p-2 grid grid-cols-6 gap-1 z-20">
                      {EMOJI_LIST.map((em) => (
                        <button
                          key={em}
                          type="button"
                          onClick={() => {
                            handleComposerChange(`${composerText}${em}`);
                            setShowEmoji(false);
                          }}
                          className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-base"
                        >
                          {em}
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center gap-1.5 sm:gap-2 rounded-xl border border-slate-200 bg-white px-2.5 sm:px-3 py-1.5 focus-within:border-[#6366F1] focus-within:ring-2 focus-within:ring-[#6366F1]/15">
                    <input
                      type="text"
                      value={composerText}
                      onChange={(e) => handleComposerChange(e.target.value)}
                      placeholder="Type a message"
                      className="flex-1 min-w-0 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none py-1"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setShowFormPicker((v) => !v);
                        setShowEmoji(false);
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#4F46E5] bg-[#EDE9FE] hover:bg-[#DDD6FE] rounded-lg transition-colors whitespace-nowrap shrink-0"
                      title="ফর্ম লিংক পাঠান"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">ফর্ম পাঠান</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowEmoji((v) => !v);
                        setShowFormPicker(false);
                      }}
                      className="p-1.5 text-slate-500 hover:text-slate-800 rounded-lg hover:bg-slate-100 transition-colors"
                      title="ইমোজি"
                    >
                      <Smile className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="p-1.5 text-slate-500 hover:text-slate-800 rounded-lg hover:bg-slate-100 transition-colors"
                      title="ছবি পাঠান"
                    >
                      <Upload className="w-4 h-4" />
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        handlePickImage(e.target.files?.[0] || null);
                        e.target.value = '';
                      }}
                    />
                    <button
                      type="submit"
                      disabled={sending || (!composerText.trim() && !pendingImageDataUrl)}
                      className="w-8 h-8 rounded-full flex items-center justify-center text-white transition-opacity disabled:opacity-45 shrink-0"
                      style={{ backgroundColor: accent }}
                      title="পাঠান"
                    >
                      {sending ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Send className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </form>
              )}
            </>
          )}
        </section>

        {/* Right: Desktop Auto Form, Design & Settings Panel */}
        <aside className="hidden lg:flex flex-col w-[300px] xl:w-[320px] border-l border-slate-200 dark:border-slate-800 shrink-0">
          {renderRightPanelContent()}
        </aside>
      </div>

      {/* Mobile/Tablet Drawer for Auto Form / Design / Settings */}
      {showMobileRightPanel && (
        <div className="fixed inset-0 z-50 lg:hidden flex justify-end">
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={() => setShowMobileRightPanel(false)}
          />
          <div className="relative w-80 max-w-[92vw] h-full bg-white dark:bg-[#0C1526] shadow-2xl flex flex-col z-10">
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
              <span className="text-sm font-bold text-slate-900 dark:text-white">
                {rightPanelTab === 'autoform'
                  ? 'অটো ফর্ম সেন্ডার'
                  : rightPanelTab === 'design'
                  ? 'উইজেট ডিজাইন'
                  : 'সেটিংস'}
              </span>
              <button
                type="button"
                onClick={() => setShowMobileRightPanel(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-hidden">{renderRightPanelContent()}</div>
          </div>
        </div>
      )}

      {/* Single Message Delete Confirmation Modal */}
      {confirmDeleteMsg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/55">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4 shadow-xl">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              মেসেজটি ডিলিট করবেন?
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              ডিলিট করলে এই মেসেজটি অ্যাডমিন প্যানেল এবং কাস্টমারের চ্যাট—দুই জায়গা থেকেই স্থায়ীভাবে মুছে যাবে।
            </p>
            <div className="rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs text-slate-700 dark:text-slate-200 line-clamp-3 break-words">
              {confirmDeleteMsg.text || 'ছবি / ফর্ম মেসেজ'}
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={deletingMsg}
                onClick={() => setConfirmDeleteMsg(null)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                বাতিল
              </button>
              <button
                type="button"
                disabled={deletingMsg}
                onClick={handleDeleteMessageConfirmed}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold disabled:opacity-60"
              >
                {deletingMsg && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                ডিলিট করুন
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {confirmDeleteId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/55">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4 shadow-xl">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              কনভারসেশন ডিলিট করবেন?
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              এই চ্যাটের সকল মেসেজ স্থায়ীভাবে মুছে যাবে। আপনি কি নিশ্চিত?
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirmDeleteId(null)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                বাতিল
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleDeleteConfirmed}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold disabled:opacity-60"
              >
                {deleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                ডিলিট করুন
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Delete Confirmation Modal */}
      {confirmBulkDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/55">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4 shadow-xl">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {checkedSessions.length}টি মার্ক করা চ্যাট ডিলিট করবেন?
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              নির্বাচিত কনভারসেশনগুলোর সকল মেসেজ স্থায়ীভাবে মুছে যাবে। আপনি কি নিশ্চিত?
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={bulkDeleting}
                onClick={() => setConfirmBulkDelete(false)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                বাতিল
              </button>
              <button
                type="button"
                disabled={bulkDeleting}
                onClick={handleBulkDeleteChatsConfirmed}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold disabled:opacity-60"
              >
                {bulkDeleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                সব ডিলিট করুন
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Lightbox Image Viewer */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/85 flex items-center justify-center p-4"
          onClick={() => setLightboxImage(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxImage(null)}
            className="absolute top-4 right-4 p-2 rounded-full bg-white/15 text-white hover:bg-white/25"
            aria-label="বন্ধ করুন"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxImage}
            alt="বড় ছবি"
            referrerPolicy="no-referrer"
            className="max-w-full max-h-[88vh] rounded-xl object-contain"
          />
        </div>
      )}
      </div>

      {/* Print-only View for Marked Chats or Active Conversation */}
      <div className="hidden print:block text-slate-900 bg-white p-6 space-y-4">
        {chatPrintMode === 'single' && activeSession ? (
          <div className="space-y-4">
            <div className="border-b border-slate-300 pb-3 flex items-end justify-between">
              <div>
                <h1 className="text-lg font-bold">লাইভ চ্যাট কথোপকথন — {activeSession.visitorName}</h1>
                <p className="text-xs text-slate-600 mt-0.5">
                  যোগাযোগ: {activeSession.visitorContact || '—'} · বিষয়: {activeSession.topic || 'সাধারণ সাপোর্ট'} · অবস্থা: {STATUS_LABELS[activeSession.status]}
                </p>
              </div>
              <p className="text-[11px] text-slate-500">
                প্রিন্ট: {new Date().toLocaleString('en-GB')}
              </p>
            </div>
            <div className="space-y-2.5">
              {messages.map((m) => (
                <div key={m.id} className="border border-slate-200 rounded-lg p-2.5">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-slate-700 mb-1">
                    <span>{m.sender === 'agent' ? 'এজেন্ট (Admin)' : m.sender === 'system' ? 'সিস্টেম' : activeSession.visitorName}</span>
                    <span className="font-normal text-slate-500">{formatChatTimeShort(m.createdAt)}</span>
                  </div>
                  <p className="text-xs text-slate-900 whitespace-pre-wrap break-words">{m.text}</p>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="border-b border-slate-300 pb-3">
              <h1 className="text-lg font-bold">মার্ক করা লাইভ চ্যাট তালিকা</h1>
              <p className="text-xs text-slate-600 mt-0.5">
                মোট চ্যাট: {checkedSessions.length}টি · প্রিন্ট তারিখ: {new Date().toLocaleString('en-GB')}
              </p>
            </div>
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-400 text-left">
                  <th className="py-2 pr-2">#</th>
                  <th className="py-2 pr-3">নাম</th>
                  <th className="py-2 pr-3">যোগাযোগ</th>
                  <th className="py-2 pr-3">বিষয়</th>
                  <th className="py-2 pr-3">সর্বশেষ বার্তা</th>
                  <th className="py-2">অবস্থা</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {checkedSessions.map((s, idx) => (
                  <tr key={s.id}>
                    <td className="py-2 pr-2 tabular-nums">{idx + 1}</td>
                    <td className="py-2 pr-3 font-semibold">{s.visitorName}</td>
                    <td className="py-2 pr-3">{s.visitorContact || '—'}</td>
                    <td className="py-2 pr-3">{s.topic || 'সাপোর্ট'}</td>
                    <td className="py-2 pr-3">{s.lastMessage || '—'}</td>
                    <td className="py-2 whitespace-nowrap">{STATUS_LABELS[s.status]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
