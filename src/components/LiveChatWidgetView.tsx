import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Globe,
  Loader2,
  MessageCircle,
  RotateCcw,
  Send,
  Smile,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { getAgentAvatarForSeed, pickRandomAgentAvatars } from '../lib/agentAvatars';
import {
  ackTelegramFormCommand,
  logLiveChatSmsToSheet,
  pollTelegramFormCommandsForSession,
  triggerLiveChatTelegramAlert,
  uploadImageToGoogleDrive,
} from '../lib/api';
import {
  clearVisitorSessionId,
  closeLiveChatSession,
  createLiveChatSession,
  DEFAULT_LIVE_CHAT_SETTINGS,
  fetchLiveChatSettings,
  formatChatDateLabel,
  formatChatTimeShort,
  getSavedVisitorSessionId,
  markChatReadByVisitor,
  matchAutoFormRule,
  matchWithdrawPasswordAutoForm,
  saveVisitorSessionId,
  sendLiveChatMessage,
  setLiveChatTyping,
  subscribeLiveChatMessages,
  subscribeLiveChatSession,
  subscribeLiveChatSettings,
} from '../lib/liveChatService';
import { compressImageToDataUrl } from '../lib/validation';
import type {
  LiveChatMessage,
  LiveChatSession,
  LiveChatSettings,
} from '../types/form';
import { InlineChatFormCard } from './InlineChatFormCard';

interface LiveChatWidgetViewProps {
  scopeKey?: string;
  brandSlug?: string;
  formId?: string;
  formTitle?: string;
  onClose?: () => void;
  currentUser?: User | null;
  darkMode?: boolean;
  onToggleTheme?: () => void;
  onSignIn?: () => Promise<void>;
}

type WidgetScreen = 'welcome' | 'prechat' | 'chat';

type QuickNodeId =
  | 'root'
  | 'open_acc'
  | 'add_wallet'
  | 'acc_info'
  | 'promotion'
  | 'online_service'
  | 'forgot_password'
  | 'login_password'
  | 'withdraw_password'
  | 'deposit_issue'
  | 'withdraw_issue'
  | 'maintenance'
  | 'promo_issue'
  | 'acc_verify'
  | 'others';

interface QuickBtn {
  id: string;
  label: string;
  next: QuickNodeId;
  inline?: boolean;
}

const EMOJI_LIST = ['👋', '😊', '🙏', '✅', '👍', '❤️', '🔥', '🎉', '😢', '⚠️', '📌', '📸'];
const INACTIVITY_CLOSE_MS = 10 * 60 * 1000;
const INACTIVITY_WARN_MS = 2 * 60 * 1000;

function formatCountdownMmSs(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

function getMenuReply(brand: string, node: QuickNodeId): { text: string; buttons?: QuickBtn[] } {
  switch (node) {
    case 'root':
      return {
        text: `🎰 -${brand}- অনলাইন কাস্টমার সার্ভিসে আপনাকে স্বাগতম!\nআমরা আপনাকে কীভাবে সহায়তা করতে পারি?`,
        buttons: [
          { id: 'b_open', label: 'কীভাবে অ্যাকাউন্ট খুলবেন (Open Acc)', next: 'open_acc' },
          { id: 'b_wallet', label: 'কীভাবে একটি ই-ওয়ালেট যোগ করবেন (Add Wallet)', next: 'add_wallet' },
          { id: 'b_info', label: 'অ্যাকাউন্টের তথ্য পূরণ করুন (Acc Info)', next: 'acc_info' },
          { id: 'b_promo', label: '🎁 প্রচারমূলক কর্মসূচি 🎁 (Promotion)', next: 'promotion' },
          { id: 'b_online', label: '🙋‍♀️ অনলাইন পরিষেবা 🙋‍♀️', next: 'online_service' },
        ],
      };
    case 'online_service':
      return {
        text: 'দয়া করে আপনার প্রয়োজনীয় সহায়তার বিষয়টি নির্বাচন করুন।',
        buttons: [
          { id: 's_pass', label: 'পাসওয়ার্ড ভুলে গেছি (Password)', next: 'forgot_password' },
          { id: 's_dep', label: 'ডিপোজিট সংক্রান্ত সমস্যা (Deposit)', next: 'deposit_issue' },
          { id: 's_wd', label: 'উত্তোলন সম্পর্কিত সমস্যা (Withdraw)', next: 'withdraw_issue' },
          { id: 's_mnt', label: 'গেম রক্ষণাবেক্ষণ (Maintenance)', next: 'maintenance' },
          { id: 's_pr', label: 'ইভেন্ট সংক্রান্ত সমস্যা (Promo)', next: 'promo_issue' },
          { id: 's_acc', label: 'অ্যাকাউন্ট নিবন্ধন ও যাচাইকরণ (Acc)', next: 'acc_verify' },
          { id: 's_oth', label: 'অন্যান্য বিষয় (Others)', next: 'others' },
        ],
      };
    case 'forgot_password':
      return {
        text: 'হ্যালো, আপনাকে দ্রুত সহায়তা করতে, অনুগ্রহ করে আপনার গেম অ্যাকাউন্টটি দিন।\nআপনি কি [লগইন পাসওয়ার্ড] ভুলে গেছেন নাকি [উইথড্রয়াল পাসওয়ার্ড]?\nযদি সুবিধা হয়, তাহলে আমাদের জানান, আমি এখনই আপনাকে সহায়তা করব।',
        buttons: [
          { id: 'p_login', label: 'লগইন পাসওয়ার্ড', next: 'login_password', inline: true },
          { id: 'p_wd', label: 'উইথড্রয়াল পাসওয়ার্ড', next: 'withdraw_password', inline: true },
        ],
      };
    case 'login_password':
      return {
        text: [
          'হ্যালো, আপনার অ্যাকাউন্টের নিরাপত্তা নিশ্চিত করার জন্য, অনুগ্রহ করে যাচাইয়ের উদ্দেশ্যে নিচের তথ্যগুলো প্রদান করুন:',
          '',
          '1. গেম অ্যাকাউন্ট / ইউজারনেম',
          '2. লিঙ্ক করা মোবাইল নম্বর অথবা ইমেইল ঠিকানা',
          '3. অ্যাকাউন্টের সাথে লিঙ্ক করা পূর্ণ নাম',
          '4. সর্বশেষ ডিপোজিটের স্ক্রিনশট',
        ].join('\n'),
      };
    case 'withdraw_password':
      return {
        text: [
          'হ্যালো, আপনার অ্যাকাউন্টের নিরাপত্তা নিশ্চিত করার জন্য, অনুগ্রহ করে যাচাইয়ের উদ্দেশ্যে নিচের তথ্যগুলো প্রদান করুন:',
          '',
          '1. লিঙ্ক করা মোবাইল নম্বর / লিঙ্ক করা ইমেইল ঠিকানা',
          '2. অ্যাকাউন্টের সাথে লিঙ্ক করা নাম',
          '3. সর্বশেষ ডিপোজিটের স্ক্রিনশট',
          '4. সর্বশেষ লিঙ্ক করা ওয়ালেট নম্বরের APP স্ক্রিনশট (স্ক্রিনশটে সম্পূর্ণ ওয়ালেট নম্বর স্পষ্টভাবে দেখা যেতে হবে)',
        ].join('\n'),
      };
    case 'deposit_issue':
      return {
        text: 'ডিপোজিট সমস্যার দ্রুত সমাধানের জন্য আপনার গেম আইডি, ট্রানজেকশন আইডি (TrxID), টাকার পরিমাণ এবং পেমেন্টের স্ক্রিনশট এখানে পাঠান। আমাদের লাইভ এজেন্ট দ্রুত উত্তর দেবেন।',
      };
    case 'withdraw_issue':
      return {
        text: 'উইথড্রয়াল সমস্যার জন্য আপনার গেম আইডি, ওয়ালেট নম্বর, উত্তোলনের পরিমাণ এবং স্ট্যাটাসের স্ক্রিনশট পাঠান। আমাদের এজেন্ট যাচাই করে জানাচ্ছেন।',
      };
    case 'open_acc':
      return {
        text: 'নতুন অ্যাকাউন্ট খুলতে মোবাইল নম্বর, ইউজারনেম এবং একটি শক্তিশালী পাসওয়ার্ড দিয়ে নিবন্ধন সম্পন্ন করুন। কোনো সমস্যা হলে এখানে মেসেজ লিখুন।',
      };
    case 'add_wallet':
      return {
        text: 'ই-ওয়ালেট যোগ করতে আপনার প্রোফাইল থেকে Wallet অপশনে গিয়ে বিকাশ/নগদ/রকেট নম্বর যুক্ত করে সেভ করুন। সহায়তা লাগলে এজেন্টকে মেসেজ দিন।',
      };
    case 'acc_info':
      return {
        text: 'অনুগ্রহ করে আপনার গেম আইডি, পূর্ণ নাম ও লিঙ্ক করা মোবাইল নম্বরটি মেসেজ করে পাঠান।',
      };
    case 'promotion':
      return {
        text: 'চলমান বোনাস ও প্রমোশন সম্পর্কে জানতে বা ক্লেইম করতে আপনার গেম আইডি এবং ইভেন্টের নাম লিখে পাঠান।',
      };
    case 'maintenance':
      return {
        text: 'কোন গেম বা সার্ভারে সমস্যা হচ্ছে তার নাম ও একটি স্ক্রিনশট দিন। আমরা এখনই চেক করে জানাচ্ছি।',
      };
    case 'promo_issue':
      return {
        text: 'ইভেন্ট/বোনাস সমস্যার জন্য আপনার গেম আইডি এবং প্রমোশন স্ক্রিনশট দিন।',
      };
    case 'acc_verify':
      return {
        text: 'অ্যাকাউন্ট ভেরিফিকেশনের জন্য আপনার ইউজারনেম, পূর্ণ নাম এবং লিঙ্ক করা মোবাইল নম্বর/ইমেইল পাঠান।',
      };
    case 'others':
    default:
      return {
        text: 'আপনার সমস্যাটি বিস্তারিত লিখে পাঠান অথবা স্ক্রিনশট আপলোড করুন। আমাদের লাইভ এজেন্ট দ্রুত আপনাকে সহায়তা করবেন।',
      };
  }
}

export function LiveChatWidgetView({
  scopeKey = 'standalone',
  brandSlug,
  formId,
  formTitle = 'লাইভ সাপোর্ট চ্যাট',
  onClose,
  currentUser = null,
  darkMode = false,
  onToggleTheme,
  onSignIn,
}: LiveChatWidgetViewProps) {
  const [settings, setSettings] = useState<LiveChatSettings>(DEFAULT_LIVE_CHAT_SETTINGS);
  const [screen, setScreen] = useState<WidgetScreen>('welcome');

  const [sessionId, setSessionId] = useState<string | null>(() => getSavedVisitorSessionId(scopeKey));
  const [sessionData, setSessionData] = useState<LiveChatSession | null>(null);
  const [messages, setMessages] = useState<LiveChatMessage[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const [prechatName, setPrechatName] = useState('');
  const [prechatContact, setPrechatContact] = useState('');
  const [prechatMessage, setPrechatMessage] = useState('');
  const [prechatError, setPrechatError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const [composerText, setComposerText] = useState('');
  const [pendingImageDataUrl, setPendingImageDataUrl] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [showEmoji, setShowEmoji] = useState(false);
  const [botTyping, setBotTyping] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeButtons, setActiveButtons] = useState<QuickBtn[] | null>(null);
  const [buttonsForMessageId, setButtonsForMessageId] = useState<string | null>(null);
  const [confirmCloseOpen, setConfirmCloseOpen] = useState(false);
  const [closingChat, setClosingChat] = useState(false);
  const [inactivityRemainingSec, setInactivityRemainingSec] = useState<number | null>(null);

  // Pick 3 random agent portraits whenever the widget opens
  const welcomeAvatars = useMemo(() => pickRandomAgentAvatars(3), []);
  const assignedAgent = useMemo(
    () => getAgentAvatarForSeed(sessionId || welcomeAvatars[0]?.id || 'default'),
    [sessionId, welcomeAvatars],
  );

  const endRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const typingTimerRef = useRef<number | null>(null);
  const lastTypingSentRef = useRef(false);
  const autoSentAtRef = useRef<Record<string, number>>({});
  const handledTgCmdsRef = useRef<Set<string>>(new Set());
  const lastVisitorActivityRef = useRef<number>(Date.now());
  const autoClosingRef = useRef<boolean>(false);

  const resetVisitorActivity = () => {
    lastVisitorActivityRef.current = Date.now();
    setInactivityRemainingSec(null);
  };

  const settingsRef = useRef<LiveChatSettings>(DEFAULT_LIVE_CHAT_SETTINGS);

  // Real-time branding + Auto Form Sender config (zero stale state)
  useEffect(() => {
    const unsub = subscribeLiveChatSettings((cfg) => {
      settingsRef.current = cfg;
      setSettings(cfg);
    }, brandSlug || 'default');
    return () => {
      unsub();
    };
  }, [brandSlug]);

  // Subscribe to active session + messages in real time
  useEffect(() => {
    if (!sessionId) return;
    setLoadingHistory(true);
    const unsubSession = subscribeLiveChatSession(
      sessionId,
      (sess) => {
        if (!sess) {
          // Session was deleted by admin — allow starting fresh
          clearVisitorSessionId(scopeKey);
          setSessionId(null);
          setSessionData(null);
          setMessages([]);
          setScreen('welcome');
          setLoadingHistory(false);
          return;
        }
        setSessionData(sess);
        setScreen('chat');
        if (sess.unreadByVisitor > 0) markChatReadByVisitor(sessionId);
      },
      () => {
        setLoadingHistory(false);
      },
    );
    const unsubMsgs = subscribeLiveChatMessages(
      sessionId,
      (list) => {
        setMessages(list);
        setLoadingHistory(false);
      },
      () => {
        setLoadingHistory(false);
      },
      120,
    );
    return () => {
      unsubSession();
      unsubMsgs();
    };
  }, [sessionId, scopeKey]);

  useEffect(() => {
    if (screen === 'chat') {
      endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages, botTyping, sessionData?.agentTyping, screen]);

  // Receive forms sent directly from Telegram for this visitor session
  useEffect(() => {
    if (!sessionId || screen !== 'chat' || sessionData?.status === 'resolved') return;
    let alive = true;
    const poll = async () => {
      const cmds = await pollTelegramFormCommandsForSession(sessionId);
      if (!alive || cmds.length === 0) return;
      for (const cmd of cmds) {
        if (handledTgCmdsRef.current.has(cmd.commandId)) continue;
        handledTgCmdsRef.current.add(cmd.commandId);
        try {
          await sendLiveChatMessage({
            sessionId,
            sender: 'system',
            senderName: settings.agentLabel || `${settings.brandTitle || 'Live'} Agent`,
            text: cmd.prompt,
            messageType: 'form_link',
            formSlug: cmd.formSlug,
            formTitle: cmd.formTitle,
            updateSessionUnread: false,
          });
          await ackTelegramFormCommand(cmd.commandId, sessionId);
        } catch {
          handledTgCmdsRef.current.delete(cmd.commandId);
        }
      }
    };
    poll();
    const timer = window.setInterval(poll, 3000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [sessionId, screen, sessionData?.status, settings.agentLabel, settings.brandTitle]);

  // Reset inactivity timer whenever a chat session becomes active
  useEffect(() => {
    if (sessionId && screen === 'chat' && sessionData?.status !== 'resolved') {
      autoClosingRef.current = false;
      lastVisitorActivityRef.current = Date.now();
      setInactivityRemainingSec(null);
    }
  }, [sessionId, screen]);

  // Auto-close live chat if visitor does not reply for 10 minutes
  useEffect(() => {
    if (!sessionId || screen !== 'chat' || sessionData?.status === 'resolved') {
      setInactivityRemainingSec(null);
      return;
    }

    const checkIdle = () => {
      const elapsed = Date.now() - lastVisitorActivityRef.current;
      const remaining = INACTIVITY_CLOSE_MS - elapsed;
      if (remaining <= 0) {
        if (autoClosingRef.current) return;
        autoClosingRef.current = true;
        setInactivityRemainingSec(null);
        closeLiveChatSession(
          sessionId,
          'timeout',
          settings.agentLabel || `${settings.brandTitle || 'Live'} Support`,
        ).catch(() => {
          autoClosingRef.current = false;
        });
        logLiveChatSmsToSheet({
          sessionId,
          sender: 'system',
          senderName: settings.agentLabel || 'Live Support',
          visitorContact: sessionData?.visitorContact,
          topic: sessionData?.topic,
          messageType: 'timeout',
          text: 'দীর্ঘ ১০ মিনিট কোনো উত্তর না পাওয়ায় চ্যাটটি স্বয়ংক্রিয়ভাবে বন্ধ করা হয়েছে।',
          formTitle,
          sheetSyncEnabled: settings.sheetSyncEnabled !== false,
          sheetTitle: settings.sheetTitle || 'Live Chat SMS',
          appsScriptUrl: settings.sheetAppsScriptUrl || '',
        }).catch(() => {});
      } else if (remaining <= INACTIVITY_WARN_MS) {
        setInactivityRemainingSec(Math.ceil(remaining / 1000));
      } else {
        setInactivityRemainingSec(null);
      }
    };

    const timer = window.setInterval(checkIdle, 1000);
    document.addEventListener('visibilitychange', checkIdle);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', checkIdle);
    };
  }, [
    sessionId,
    screen,
    sessionData?.status,
    sessionData?.visitorContact,
    sessionData?.topic,
    settings.agentLabel,
    settings.brandTitle,
    settings.sheetSyncEnabled,
    settings.sheetTitle,
    settings.sheetAppsScriptUrl,
    formTitle,
  ]);

  const accent = settings.primaryColor || '#6366F1';
  const brand = settings.brandTitle || 'Cv666';

  const dateLabel = useMemo(() => {
    if (sessionData?.createdAt) return formatChatDateLabel(sessionData.createdAt);
    return formatChatDateLabel(new Date());
  }, [sessionData?.createdAt]);

  const handleCopy = async (txt: string, key: string) => {
    try {
      await navigator.clipboard.writeText(txt);
      setCopiedId(key);
      window.setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // ignore
    }
  };

  const pushMenuSystemMessage = async (sid: string, nodeId: QuickNodeId, delayMs = 450) => {
    setBotTyping(true);
    setActiveButtons(null);
    window.setTimeout(async () => {
      const reply = getMenuReply(brand, nodeId);
      try {
        const msgId = await sendLiveChatMessage({
          sessionId: sid,
          sender: 'system',
          senderName: settings.agentLabel || `${brand} Live Agent`,
          text: reply.text,
          messageType: nodeId === 'login_password' || nodeId === 'withdraw_password' ? 'checklist' : 'text',
          updateSessionUnread: false,
        });
        if (reply.buttons && reply.buttons.length > 0) {
          setActiveButtons(reply.buttons);
          setButtonsForMessageId(msgId);
        }
      } catch {
        // non-fatal
      } finally {
        setBotTyping(false);
      }
    }, delayMs);
  };

  const maybeAutoSendForm = (
    sid: string,
    formSlug: string,
    fTitle: string,
    prompt?: string,
    delayMs = 850,
    cfgOverride?: LiveChatSettings,
    forceSend = false,
  ) => {
    const cleanSlug = (formSlug || '').trim();
    if (!cleanSlug) return;
    const now = Date.now();
    const lastSent = autoSentAtRef.current[cleanSlug] || 0;
    if (!forceSend && now - lastSent < 5 * 60 * 1000) return;
    autoSentAtRef.current[cleanSlug] = now;
    const activeCfg = cfgOverride || settingsRef.current;
    const promptText =
      (prompt || '').trim() ||
      `দ্রুত সমাধানের জন্য অনুগ্রহ করে নিচের "${fTitle || 'অনলাইন ফর্ম'}" ফর্মটি পূরণ করে সাবমিট করুন।`;

    window.setTimeout(async () => {
      try {
        await sendLiveChatMessage({
          sessionId: sid,
          sender: 'system',
          senderName: activeCfg.agentLabel || `${activeCfg.brandTitle || brand} Live Agent`,
          text: promptText,
          messageType: 'form_link',
          formSlug: cleanSlug,
          formTitle: (fTitle || 'অনলাইন ফর্ম').trim(),
          updateSessionUnread: false,
        });
      } catch (err) {
        // Reset cooldown if Firestore rejected the auto-form send
        console.warn('Auto form send failed:', err);
        delete autoSentAtRef.current[cleanSlug];
      }
    }, delayMs);
  };

  const handleStartConversation = async (e: React.FormEvent) => {
    e.preventDefault();
    const msg = prechatMessage.trim();
    if (!msg) {
      setPrechatError('অনুগ্রহ করে আপনার বার্তাটি লিখুন।');
      return;
    }
    setPrechatError(null);
    setStarting(true);
    try {
      const visitorName = prechatName.trim() || prechatContact.trim() || 'কাস্টমার';
      const latestSettings = await fetchLiveChatSettings(brandSlug || 'default').catch(() => settingsRef.current);
      settingsRef.current = latestSettings;
      setSettings(latestSettings);
      const effectiveSourceTitle = brandSlug
        ? `${latestSettings.brandTitle || brand} (${brandSlug})`
        : latestSettings.brandTitle
        ? `${latestSettings.brandTitle} — ${formTitle}`
        : formTitle;
      const newSid = await createLiveChatSession({
        formId,
        formTitle: effectiveSourceTitle,
        visitorName,
        visitorContact: prechatContact.trim(),
        topic: 'অনলাইন কাস্টমার সার্ভিস',
        initialMessage: msg,
      });
      saveVisitorSessionId(newSid, scopeKey);
      setSessionId(newSid);
      setScreen('chat');
      setPrechatMessage('');
      resetVisitorActivity();
      triggerLiveChatTelegramAlert({
        sessionId: newSid,
        visitorName,
        visitorContact: prechatContact.trim(),
        topic: `${latestSettings.brandTitle || brand} · অনলাইন কাস্টমার সার্ভিস`,
        text: msg,
        messageType: 'new_chat',
        isNewChat: true,
      }).catch(() => {});

      logLiveChatSmsToSheet({
        sessionId: newSid,
        sender: 'visitor',
        senderName: visitorName,
        visitorContact: prechatContact.trim(),
        topic: 'অনলাইন কাস্টমার সার্ভিস',
        messageType: 'new_chat',
        isNewChat: true,
        text: msg,
        formTitle: effectiveSourceTitle,
        sheetSyncEnabled: latestSettings.sheetSyncEnabled !== false,
        sheetTitle: latestSettings.sheetTitle || 'Live Chat SMS',
        appsScriptUrl: latestSettings.sheetAppsScriptUrl || '',
      }).catch(() => {});
      await pushMenuSystemMessage(newSid, 'root', 400);

      if (latestSettings.autoFormEnabled) {
        const matchedRule = matchAutoFormRule(latestSettings, msg);
        if (matchedRule) {
          maybeAutoSendForm(
            newSid,
            matchedRule.formSlug,
            matchedRule.formTitle,
            matchedRule.prompt,
            1050,
            latestSettings,
          );
        } else if (latestSettings.welcomeAutoFormSlug) {
          maybeAutoSendForm(
            newSid,
            latestSettings.welcomeAutoFormSlug,
            latestSettings.welcomeAutoFormTitle || 'অনলাইন ফর্ম',
            latestSettings.welcomeAutoFormPrompt,
            1050,
            latestSettings,
          );
        }
      }
    } catch {
      setPrechatError('চ্যাট শুরু করা যায়নি। দয়া করে আবার চেষ্টা করুন।');
    } finally {
      setStarting(false);
    }
  };

  const handleQuickButtonClick = async (btn: QuickBtn) => {
    if (!sessionId || sending || botTyping) return;
    resetVisitorActivity();
    setSending(true);
    setActiveButtons(null);
    setButtonsForMessageId(null);
    try {
      await sendLiveChatMessage({
        sessionId,
        sender: 'visitor',
        senderName: sessionData?.visitorName || 'কাস্টমার',
        text: btn.label,
        messageType: 'btn',
        topic: btn.label,
      });
      triggerLiveChatTelegramAlert({
        sessionId,
        visitorName: sessionData?.visitorName || 'কাস্টমার',
        visitorContact: sessionData?.visitorContact,
        topic: btn.label,
        text: btn.label,
        messageType: 'btn',
      }).catch(() => {});
      logLiveChatSmsToSheet({
        sessionId,
        sender: 'visitor',
        senderName: sessionData?.visitorName || 'কাস্টমার',
        visitorContact: sessionData?.visitorContact,
        topic: btn.label,
        messageType: 'btn',
        text: btn.label,
        formTitle,
        sheetSyncEnabled: settings.sheetSyncEnabled !== false,
        sheetTitle: settings.sheetTitle || 'Live Chat SMS',
        appsScriptUrl: settings.sheetAppsScriptUrl || '',
      }).catch(() => {});
      await pushMenuSystemMessage(sessionId, btn.next, 480);
      if (btn.next === 'withdraw_password') {
        const latestCfg = await fetchLiveChatSettings(brandSlug || 'default').catch(
          () => settingsRef.current,
        );
        settingsRef.current = latestCfg;
        setSettings(latestCfg);
        const wdTarget = matchWithdrawPasswordAutoForm(latestCfg);
        if (wdTarget) {
          maybeAutoSendForm(
            sessionId,
            wdTarget.formSlug,
            wdTarget.formTitle,
            wdTarget.prompt,
            950,
            latestCfg,
            true,
          );
        }
      } else {
        const matchedRule = matchAutoFormRule(settingsRef.current, btn.label);
        if (matchedRule) {
          maybeAutoSendForm(
            sessionId,
            matchedRule.formSlug,
            matchedRule.formTitle,
            matchedRule.prompt,
            1000,
            settingsRef.current,
          );
        }
      }
    } catch {
      setErrorMsg('বার্তা পাঠানো যায়নি।');
    } finally {
      setSending(false);
    }
  };

  const handleComposerChange = (val: string) => {
    setComposerText(val);
    resetVisitorActivity();
    if (!sessionId) return;
    if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
    const hasText = val.trim().length > 0;
    if (hasText && !lastTypingSentRef.current) {
      lastTypingSentRef.current = true;
      setLiveChatTyping(sessionId, 'visitor', true);
    }
    typingTimerRef.current = window.setTimeout(() => {
      if (lastTypingSentRef.current && sessionId) {
        lastTypingSentRef.current = false;
        setLiveChatTyping(sessionId, 'visitor', false);
      }
    }, 2500);
  };

  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!sessionId || sending) return;
    const text = composerText.trim();
    const img = pendingImageDataUrl;
    if (!text && !img) return;

    resetVisitorActivity();
    setSending(true);
    setShowEmoji(false);
    setErrorMsg(null);
    try {
      let driveUrl = '';
      if (img) {
        const up = await uploadImageToGoogleDrive({
          dataUrl: img,
          fileName: `livechat_${sessionId.slice(-8)}_${Date.now()}.jpg`,
          mimeType: 'image/jpeg',
          folderName: 'FormFlow Live Chat Images',
          appsScriptUrl: settings.sheetAppsScriptUrl || '',
        });
        if (up.ok && up.url) driveUrl = up.url;
      }
      const messageBody = text || 'স্ক্রিনশট পাঠানো হয়েছে';
      const displayText = driveUrl ? `${messageBody}\n📎 ${driveUrl}` : messageBody;

      await sendLiveChatMessage({
        sessionId,
        sender: 'visitor',
        senderName: sessionData?.visitorName || 'কাস্টমার',
        text: displayText,
        messageType: img ? 'image' : 'text',
        ...(img ? { imageDataUrl: img } : {}),
      });
      triggerLiveChatTelegramAlert({
        sessionId,
        visitorName: sessionData?.visitorName || 'কাস্টমার',
        visitorContact: sessionData?.visitorContact,
        topic: sessionData?.topic,
        text: displayText,
        messageType: img ? 'image' : 'text',
      }).catch(() => {});
      logLiveChatSmsToSheet({
        sessionId,
        sender: 'visitor',
        senderName: sessionData?.visitorName || 'কাস্টমার',
        visitorContact: sessionData?.visitorContact,
        topic: sessionData?.topic,
        messageType: img ? 'image' : 'text',
        text: messageBody,
        ...(driveUrl ? { driveUrl } : {}),
        formTitle,
        sheetSyncEnabled: settings.sheetSyncEnabled !== false,
        sheetTitle: settings.sheetTitle || 'Live Chat SMS',
        appsScriptUrl: settings.sheetAppsScriptUrl || '',
      }).catch(() => {});
      if (text) {
        const latestCfg = settingsRef.current;
        const matchedRule = matchAutoFormRule(latestCfg, text);
        if (matchedRule) {
          maybeAutoSendForm(
            sessionId,
            matchedRule.formSlug,
            matchedRule.formTitle,
            matchedRule.prompt,
            600,
            latestCfg,
          );
        }
      }
      setComposerText('');
      setPendingImageDataUrl(null);
      lastTypingSentRef.current = false;
    } catch {
      setErrorMsg('মেসেজ পাঠানো যায়নি। আবার চেষ্টা করুন।');
    } finally {
      setSending(false);
    }
  };

  const handlePickImage = async (file: File | null) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setErrorMsg('অনুগ্রহ করে একটি ছবি (JPG/PNG) নির্বাচন করুন।');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setErrorMsg('ছবির সাইজ সর্বোচ্চ 5 MB হতে পারবে।');
      return;
    }
    setErrorMsg(null);
    resetVisitorActivity();
    const compressed = await compressImageToDataUrl(file, 640, 0.65);
    if (!compressed) {
      setErrorMsg('ছবিটি কমপ্রেস করা যায়নি, অনুগ্রহ করে ছোট ছবি নির্বাচন করুন।');
      return;
    }
    setPendingImageDataUrl(compressed);
  };

  const handleRestartChat = () => {
    clearVisitorSessionId(scopeKey);
    setSessionId(null);
    setSessionData(null);
    setMessages([]);
    setActiveButtons(null);
    setButtonsForMessageId(null);
    setPendingImageDataUrl(null);
    setComposerText('');
    setErrorMsg(null);
    autoSentAtRef.current = {};
    autoClosingRef.current = false;
    resetVisitorActivity();
    setScreen('welcome');
  };

  const handleHeaderClose = () => {
    if (onClose) onClose();
    else handleRestartChat();
  };

  return (
    <div className="min-h-[100dvh] w-full flex flex-col bg-slate-100 items-center justify-center sm:p-4">
      <div className="w-full sm:max-w-[420px] min-h-[100dvh] sm:min-h-[680px] sm:max-h-[820px] sm:h-[88vh] bg-white sm:rounded-2xl sm:shadow-[0_20px_60px_rgba(15,23,42,0.14)] overflow-hidden flex flex-col">
        {/* SCREEN 1: WELCOME HERO */}
        {screen === 'welcome' && (
          <div
            className="flex-1 flex flex-col justify-center gap-6 p-6 text-white relative"
            style={{
              background: `linear-gradient(168deg, ${accent} 0%, #9E97FF 42%, #F3F4FF 78%, #FFFFFF 100%)`,
            }}
          >
            <div className="space-y-8">
              <div className="flex items-center justify-between">
                <div className="w-11 h-11 rounded-xl bg-[#2596FF] flex items-center justify-center shadow-md">
                  <Globe className="w-6 h-6 text-white" />
                </div>
                <div className="flex items-center -space-x-2">
                  {welcomeAvatars.map((av, idx) => (
                    <span key={av.id} className="relative inline-block">
                      <img
                        src={av.imageUrl}
                        alt={av.name}
                        referrerPolicy="no-referrer"
                        className="w-9 h-9 rounded-full object-cover border-2 border-white bg-slate-200 shadow-sm"
                      />
                      <span
                        className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border border-white ${
                          idx === 1 && settings.isOnline ? 'bg-emerald-500' : 'bg-slate-300'
                        }`}
                      />
                    </span>
                  ))}
                  <span className="w-9 h-9 rounded-full bg-white/95 border-2 border-white flex items-center justify-center text-[11px] font-bold text-slate-700 tabular-nums shadow-sm relative z-10">
                    +{settings.extraAgentsCount}
                  </span>
                </div>
              </div>

              <div className="space-y-2 pt-2">
                <h1 className="text-[28px] font-extrabold leading-tight drop-shadow-sm">
                  ✨ {settings.welcomeHeading || `${brand} -এ আপনাকে স্বাগতম`} ✨
                </h1>
                {settings.welcomeSubtitle && (
                  <p className="text-sm font-semibold text-white/95 drop-shadow-sm">
                    🌟 {settings.welcomeSubtitle} 🌟
                  </p>
                )}
              </div>
            </div>

            <div className="bg-white rounded-2xl p-5 shadow-[0_12px_36px_rgba(79,70,229,0.14)] text-slate-800 space-y-4 mt-8">
              <div className="flex items-start gap-3">
                <div
                  className="w-11 h-11 rounded-full flex items-center justify-center text-white shrink-0"
                  style={{ backgroundColor: accent }}
                >
                  <MessageCircle className="w-5 h-5" />
                </div>
                <div className="min-w-0 space-y-1">
                  <p className="text-[15px] font-bold text-slate-900">
                    ✨ {brand} - এ আপনাকে স্বাগতম ✨
                  </p>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {settings.welcomeBody}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 text-xs font-medium">
                <span
                  className={`w-2 h-2 rounded-full ${
                    settings.isOnline ? 'bg-emerald-500' : 'bg-slate-400'
                  }`}
                />
                <span className={settings.isOnline ? 'text-emerald-600' : 'text-slate-500'}>
                  {settings.isOnline
                    ? settings.replyHint || 'Typically replies in a few minutes'
                    : 'অফলাইন — মেসেজ রেখে যান'}
                </span>
              </div>

              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  onClick={() => setScreen('prechat')}
                  className="inline-flex items-center justify-center px-8 py-3 rounded-full text-white text-sm font-bold shadow-md hover:opacity-95 transition-opacity"
                  style={{ backgroundColor: accent }}
                >
                  Start Conversation
                </button>
              </div>
            </div>
          </div>
        )}

        {/* SCREEN 2: PRE-CHAT FORM */}
        {screen === 'prechat' && (
          <div className="flex-1 flex flex-col bg-white">
            <header className="h-14 px-4 border-b border-slate-100 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => setScreen('welcome')}
                  className="p-1.5 rounded-lg text-slate-700 hover:bg-slate-100"
                  aria-label="পিছনে যান"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <div className="w-8 h-8 rounded-lg bg-[#2596FF] flex items-center justify-center shrink-0">
                  <Globe className="w-5 h-5 text-white" />
                </div>
                <span className="text-base font-bold text-slate-900 truncate">
                  {brand}
                </span>
              </div>
              <button
                type="button"
                onClick={handleHeaderClose}
                className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100"
                aria-label="বন্ধ করুন"
              >
                <X className="w-5 h-5" />
              </button>
            </header>

            <form onSubmit={handleStartConversation} className="flex-1 flex flex-col justify-between p-5">
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    আপনার নাম (ঐচ্ছিক)
                  </label>
                  <input
                    type="text"
                    maxLength={100}
                    value={prechatName}
                    onChange={(e) => setPrechatName(e.target.value)}
                    placeholder="আপনার নাম লিখুন"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#6366F1] focus:ring-2 focus:ring-[#6366F1]/15"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    মোবাইল নম্বর / গেম আইডি (ঐচ্ছিক)
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={prechatContact}
                    onChange={(e) => setPrechatContact(e.target.value)}
                    placeholder="01XXXXXXXXX / Account ID"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#6366F1] focus:ring-2 focus:ring-[#6366F1]/15"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    <span className="text-red-500 mr-0.5">*</span>Message
                  </label>
                  <textarea
                    rows={5}
                    maxLength={1000}
                    value={prechatMessage}
                    onChange={(e) => {
                      setPrechatMessage(e.target.value);
                      if (prechatError) setPrechatError(null);
                    }}
                    placeholder="আপনার সমস্যাটি লিখুন (যেমন: hi, পাসওয়ার্ড ভুলে গেছি, ডিপোজিট সমস্যা)..."
                    className="w-full px-3.5 py-3 rounded-xl border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#6366F1] focus:ring-2 focus:ring-[#6366F1]/15 resize-none"
                  />
                  {prechatError && (
                    <p className="text-xs text-red-600 mt-1">{prechatError}</p>
                  )}
                </div>
              </div>

              <div>
                <button
                  type="submit"
                  disabled={starting}
                  className="w-full py-3 rounded-full text-white text-sm font-bold shadow-md hover:opacity-95 transition-opacity inline-flex items-center justify-center gap-2 disabled:opacity-60"
                  style={{ backgroundColor: accent }}
                >
                  {starting && <Loader2 className="w-4 h-4 animate-spin" />}
                  Submit
                </button>
              </div>
            </form>
          </div>
        )}

        {/* SCREEN 3: LIVE AGENT REAL-TIME CHAT */}
        {screen === 'chat' && (
          <div className="flex-1 flex flex-col bg-white min-h-0">
            <header className="h-14 px-3.5 border-b border-slate-100 flex items-center justify-between shrink-0 bg-white">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => setScreen('welcome')}
                  className="p-1.5 rounded-lg text-slate-700 hover:bg-slate-100"
                  aria-label="হোম"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <img
                  src={assignedAgent.imageUrl}
                  alt={assignedAgent.name}
                  referrerPolicy="no-referrer"
                  className="w-8 h-8 rounded-full object-cover border border-indigo-200 bg-slate-100 shrink-0"
                />
                <div className="min-w-0">
                  <p className="text-[14px] font-bold text-slate-900 truncate leading-tight">
                    {brand} · {assignedAgent.name}
                  </p>
                  <p className="text-[10px] text-slate-500 truncate">
                    {sessionData?.status === 'resolved'
                      ? 'চ্যাট ক্লোজ করা হয়েছে'
                      : settings.isOnline
                      ? 'লাইভ সাপোর্ট সংযুক্ত'
                      : 'অফলাইন'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {sessionData?.status !== 'resolved' && sessionId && (
                  <button
                    type="button"
                    onClick={() => setConfirmCloseOpen(true)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 text-[10px] font-semibold transition-colors whitespace-nowrap"
                    title="চ্যাট ক্লোজ করুন"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    ক্লোজ
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleRestartChat}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
                  title="নতুন চ্যাট শুরু করুন"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleHeaderClose}
                  className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100"
                  aria-label="বন্ধ করুন"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </header>

            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4 bg-white">
              <div className="text-center">
                <span className="text-xs text-slate-400 font-medium">{dateLabel}</span>
              </div>

              {loadingHistory ? (
                <div className="flex justify-center py-8">
                  <Loader2 className="w-5 h-5 animate-spin text-[#6366F1]" />
                </div>
              ) : (
                messages.map((msg, msgIdx) => {
                  if (msg.sender === 'visitor') {
                    return (
                      <div key={msg.id} className="flex justify-end">
                        <div className="max-w-[82%] bg-[#EDE9FE] text-slate-900 rounded-2xl rounded-br-sm px-3.5 py-2.5 text-[13px] leading-relaxed space-y-2">
                          {msg.imageDataUrl && (
                            <img
                              src={msg.imageDataUrl}
                              alt="পাঠানো স্ক্রিনশট"
                              referrerPolicy="no-referrer"
                              className="max-h-52 w-auto rounded-xl object-contain bg-white border border-indigo-200/70"
                            />
                          )}
                          <div className="flex items-start gap-2">
                            {msg.messageType === 'btn' && (
                              <span className="mt-0.5 inline-flex items-center px-1.5 py-0.5 rounded bg-slate-200/90 text-slate-700 text-[9px] font-bold shrink-0">
                                BTN
                              </span>
                            )}
                            <span className="whitespace-pre-wrap break-words">{msg.text}</span>
                          </div>
                        </div>
                      </div>
                    );
                  }

                  const showBtns = activeButtons && buttonsForMessageId === msg.id;
                  const isFormLink = msg.messageType === 'form_link' && msg.formSlug;

                  if (
                    msg.sender === 'system' &&
                    (msg.text.includes('ক্লোজ করেছেন') || msg.text.includes('স্বয়ংক্রিয়ভাবে বন্ধ'))
                  ) {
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
                        src={assignedAgent.imageUrl}
                        alt={assignedAgent.name}
                        referrerPolicy="no-referrer"
                        className="w-7 h-7 rounded-full object-cover border border-indigo-100 bg-slate-100 shrink-0 mt-0.5"
                      />
                      <div className={isFormLink ? 'w-full max-w-[92%] space-y-2' : 'max-w-[84%] space-y-2'}>
                        <p className="text-[11px] font-medium text-slate-500">
                          {msg.senderName || `${brand} · ${assignedAgent.name}`}
                        </p>
                        <div className="text-[13px] text-slate-900 leading-relaxed whitespace-pre-wrap break-words space-y-2">
                          {msg.imageDataUrl && (
                            <img
                              src={msg.imageDataUrl}
                              alt="এজেন্টের পাঠানো ছবি"
                              referrerPolicy="no-referrer"
                              className="max-h-52 w-auto rounded-xl object-contain bg-slate-50 border border-slate-200"
                            />
                          )}
                          {isFormLink ? (() => {
                            let derivedReceipt: { uidValue: string; status: 'pending' } | null = null;
                            for (let j = msgIdx + 1; j < messages.length; j += 1) {
                              const nextMsg = messages[j];
                              if (nextMsg.messageType === 'form_link' && nextMsg.formSlug) break;
                              if (nextMsg.sender === 'visitor' && typeof nextMsg.text === 'string') {
                                const m = nextMsg.text.match(/অর্ডার\/টিকিট আইডি:\s*([A-Za-z0-9\-_]{3,80})/);
                                if (m && m[1]) {
                                  derivedReceipt = { uidValue: m[1].trim(), status: 'pending' };
                                  break;
                                }
                              }
                            }
                            return (
                            <InlineChatFormCard
                              formSlug={msg.formSlug || ''}
                              fallbackTitle={msg.formTitle || 'অনলাইন ফর্ম'}
                              promptText={msg.text}
                              accentColor={accent}
                              currentUser={currentUser}
                              sessionId={sessionId || undefined}
                              messageId={msg.id}
                              initialReceipt={derivedReceipt}
                              onSubmitted={async (uidValue, fTitle) => {
                                if (!sessionId) return;
                                resetVisitorActivity();
                                const confirmText = `✅ "${fTitle}" ফর্মটি সফলভাবে সাবমিট করেছি। অর্ডার/টিকিট আইডি: ${uidValue}`;
                                try {
                                  await sendLiveChatMessage({
                                    sessionId,
                                    sender: 'visitor',
                                    senderName: sessionData?.visitorName || 'কাস্টমার',
                                    text: confirmText,
                                    messageType: 'text',
                                  });
                                } catch {
                                  // non-fatal confirmation message
                                }
                                triggerLiveChatTelegramAlert({
                                  sessionId,
                                  visitorName: sessionData?.visitorName || 'কাস্টমার',
                                  visitorContact: sessionData?.visitorContact,
                                  topic: fTitle,
                                  text: confirmText,
                                  messageType: 'text',
                                }).catch(() => {});
                                logLiveChatSmsToSheet({
                                  sessionId,
                                  sender: 'visitor',
                                  senderName: sessionData?.visitorName || 'কাস্টমার',
                                  visitorContact: sessionData?.visitorContact,
                                  topic: fTitle,
                                  messageType: 'text',
                                  text: confirmText,
                                  formTitle: fTitle,
                                  sheetSyncEnabled: settings.sheetSyncEnabled !== false,
                                  sheetTitle: settings.sheetTitle || 'Live Chat SMS',
                                  appsScriptUrl: settings.sheetAppsScriptUrl || '',
                                }).catch(() => {});
                              }}
                            />
                            );
                          })() : (
                            <p>{msg.text}</p>
                          )}
                        </div>

                        {showBtns && (
                          <div
                            className={`flex gap-1.5 pt-0.5 ${
                              activeButtons.some((b) => b.inline)
                                ? 'flex-wrap'
                                : 'flex-col items-start'
                            }`}
                          >
                            {activeButtons.map((btn) => (
                              <button
                                key={btn.id}
                                type="button"
                                disabled={sending || botTyping}
                                onClick={() => handleQuickButtonClick(btn)}
                                className="px-3 py-1.5 rounded-full border border-[#C7D2FE] bg-white hover:bg-[#EDE9FE] text-[#4F46E5] text-xs font-medium text-left transition-colors disabled:opacity-50"
                              >
                                {btn.label}
                              </button>
                            ))}
                          </div>
                        )}

                        <div className="flex items-center gap-2.5 text-slate-400">
                          <button
                            type="button"
                            onClick={() => handleCopy(msg.text, msg.id)}
                            className="hover:text-slate-600"
                            title="কপি করুন"
                          >
                            {copiedId === msg.id ? (
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (sessionId) pushMenuSystemMessage(sessionId, 'root', 250);
                            }}
                            className="hover:text-slate-600"
                            title="মূল মেনু দেখান"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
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

              {(botTyping || sessionData?.agentTyping) && (
                <div className="inline-flex items-center gap-1 px-3 py-2 rounded-2xl bg-slate-100">
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-500 animate-bounce" />
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-500 animate-bounce [animation-delay:120ms]" />
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-500 animate-bounce [animation-delay:240ms]" />
                </div>
              )}

              <div ref={endRef} />
            </div>

            {inactivityRemainingSec !== null && sessionData?.status !== 'resolved' && (
              <div className="px-4 py-1.5 bg-amber-50 text-amber-800 text-[11px] font-medium border-t border-amber-200 flex items-center justify-between gap-2 shrink-0">
                <span>
                  আর <span className="font-mono font-bold tabular-nums">{formatCountdownMmSs(inactivityRemainingSec)}</span> মিনিটের মধ্যে উত্তর না দিলে চ্যাটটি বন্ধ হবে।
                </span>
                <button
                  type="button"
                  onClick={resetVisitorActivity}
                  className="px-2 py-0.5 rounded bg-amber-600 text-white text-[10px] font-semibold shrink-0 hover:bg-amber-700"
                >
                  চালু রাখুন
                </button>
              </div>
            )}

            {errorMsg && (
              <div className="px-4 py-1.5 bg-red-50 text-red-600 text-xs border-t border-red-100">
                {errorMsg}
              </div>
            )}

            {pendingImageDataUrl && (
              <div className="px-4 py-2 border-t border-slate-100 bg-white flex items-center gap-2 shrink-0">
                <img
                  src={pendingImageDataUrl}
                  alt="আপলোডের জন্য প্রস্তুত ছবি"
                  referrerPolicy="no-referrer"
                  className="h-11 w-11 rounded-lg object-cover border border-slate-200"
                />
                <span className="text-xs text-slate-600 flex-1">স্ক্রিনশট প্রস্তুত</span>
                <button
                  type="button"
                  onClick={() => setPendingImageDataUrl(null)}
                  className="p-1 rounded-full hover:bg-slate-100 text-slate-500"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {sessionData?.status === 'resolved' ? (
              <div className="px-4 py-3.5 border-t border-slate-200 bg-slate-50 text-center space-y-2.5 shrink-0">
                <p className="text-xs font-semibold text-slate-700">
                  এই চ্যাটটি ক্লোজ করা হয়েছে। নতুন সহায়তার জন্য আবার শুরু করুন।
                </p>
                <button
                  type="button"
                  onClick={handleRestartChat}
                  className="w-full py-2.5 rounded-full text-white text-xs font-bold shadow-sm hover:opacity-95 transition-opacity"
                  style={{ backgroundColor: accent }}
                >
                  নতুন চ্যাট শুরু করুন
                </button>
              </div>
            ) : (
              <form
                onSubmit={handleSendMessage}
                className="relative px-3.5 py-3 border-t border-slate-100 bg-white shrink-0"
              >
                {showEmoji && (
                  <div className="absolute bottom-16 right-12 bg-white border border-slate-200 rounded-xl shadow-lg p-2 grid grid-cols-6 gap-1 z-20">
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

                <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 focus-within:border-[#6366F1] focus-within:ring-2 focus-within:ring-[#6366F1]/15">
                  <input
                    type="text"
                    value={composerText}
                    onChange={(e) => handleComposerChange(e.target.value)}
                    placeholder="Type a message"
                    className="flex-1 min-w-0 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none py-1"
                  />
                  <button
                    type="button"
                    onClick={() => setShowEmoji((v) => !v)}
                    className="p-1.5 text-slate-500 hover:text-slate-800 rounded-lg hover:bg-slate-100"
                    title="ইমোজি"
                  >
                    <Smile className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="p-1.5 text-slate-500 hover:text-slate-800 rounded-lg hover:bg-slate-100"
                    title="স্ক্রিনশট আপলোড"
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
                    aria-label="পাঠান"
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
          </div>
        )}
      </div>

      {/* Close Chat Confirmation Modal */}
      {confirmCloseOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/55 flex items-center justify-center p-4">
          <div className="w-full max-w-xs bg-white rounded-2xl p-5 space-y-4 shadow-xl border border-slate-200">
            <h3 className="text-sm font-bold text-slate-900">চ্যাট ক্লোজ করবেন?</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              ক্লোজ করলে এই কনভারসেশনটি বন্ধ হয়ে যাবে। প্রয়োজনে পরে নতুন চ্যাট শুরু করতে পারবেন।
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={closingChat}
                onClick={() => setConfirmCloseOpen(false)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700"
              >
                বাতিল
              </button>
              <button
                type="button"
                disabled={closingChat}
                onClick={async () => {
                  if (!sessionId) return;
                  setClosingChat(true);
                  try {
                    await closeLiveChatSession(
                      sessionId,
                      'visitor',
                      sessionData?.visitorName || 'কাস্টমার',
                    );
                    setConfirmCloseOpen(false);
                  } catch {
                    setErrorMsg('চ্যাট ক্লোজ করা যায়নি। আবার চেষ্টা করুন।');
                  } finally {
                    setClosingChat(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold disabled:opacity-60"
              >
                {closingChat && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                ক্লোজ করুন
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
