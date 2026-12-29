import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Globe,
  Loader2,
  MessageCircle,
  RotateCcw,
  Send,
  Share2,
  Smile,
  Upload,
  X,
} from 'lucide-react';
import {
  ackTelegramFormCommand,
  callAppsScript,
  logLiveChatSmsToSheet,
  pollTelegramFormCommandsForSession,
  requestServerUid,
  triggerLiveChatTelegramAlert,
  triggerTelegramOrderAlert,
  uploadImageToGoogleDrive,
} from '../lib/api';
import { savePublicSubmission } from '../lib/firestoreService';
import {
  DEFAULT_LIVE_CHAT_SETTINGS,
  fetchLiveChatSettings,
  matchAutoFormRule,
  matchWithdrawPasswordAutoForm,
  subscribeLiveChatSettings,
} from '../lib/liveChatService';
import {
  compressImageToDataUrl,
  formatDhakaDateTime,
  generateSafeSlug,
} from '../lib/validation';
import type {
  DynamicForm,
  FileAttachmentMeta,
  LiveChatSettings,
  SubmissionFieldValue,
} from '../types/form';
import { InlineChatFormCard } from './InlineChatFormCard';
import { VerificationProgressBar } from './VerificationProgressBar';

interface CustomerCareChatViewProps {
  form: DynamicForm;
  currentUser: { uid: string; email: string | null } | null;
}

type ChatStep = 'welcome' | 'prechat' | 'chat';

interface QuickButton {
  id: string;
  label: string;
  nextNode?: ChatNodeId;
  inline?: boolean;
  action?: 'submit_ticket';
}

type ChatNodeId =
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

interface ChatMessage {
  id: string;
  sender: 'user' | 'agent';
  text: string;
  isBtn?: boolean;
  buttons?: QuickButton[];
  buttonsLayout?: 'stack' | 'row';
  image?: FileAttachmentMeta;
  ticketUid?: string;
  formSlug?: string;
  formTitle?: string;
  isSystemNotice?: boolean;
}

const QUICK_EMOJIS = ['😊', '👍', '🙏', '✅', '❤️', '🎉', '🔒', '📱'];
const INACTIVITY_CLOSE_MS = 10 * 60 * 1000;
const INACTIVITY_WARN_MS = 2 * 60 * 1000;

function formatCountdownMmSs(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

function buildAgentNode(brand: string, nodeId: ChatNodeId): Omit<ChatMessage, 'id' | 'sender'> {
  switch (nodeId) {
    case 'root':
      return {
        text: `🎰 -${brand}- অনলাইন কাস্টমার সার্ভিসে আপনাকে স্বাগতম!\nআমরা আপনাকে কীভাবে সহায়তা করতে পারি?`,
        buttonsLayout: 'stack',
        buttons: [
          { id: 'btn_open_acc', label: 'কীভাবে অ্যাকাউন্ট খুলবেন (Open Acc)', nextNode: 'open_acc' },
          { id: 'btn_add_wallet', label: 'কীভাবে একটি ই-ওয়ালেট যোগ করবেন (Add Wallet)', nextNode: 'add_wallet' },
          { id: 'btn_acc_info', label: 'অ্যাকাউন্টের তথ্য পূরণ করুন (Acc Info)', nextNode: 'acc_info' },
          { id: 'btn_promo', label: '🎁 প্রচারমূলক কর্মসূচি 🎁 (Promotion)', nextNode: 'promotion' },
          { id: 'btn_online', label: '👩‍💻 অনলাইন পরিষেবা 👩‍💻', nextNode: 'online_service' },
        ],
      };

    case 'online_service':
      return {
        text: 'দয়া করে আপনার প্রয়োজনীয় সহায়তার বিষয়টি নির্বাচন করুন।',
        buttonsLayout: 'stack',
        buttons: [
          { id: 'btn_pwd', label: 'পাসওয়ার্ড ভুলে গেছি (Password)', nextNode: 'forgot_password' },
          { id: 'btn_dep', label: 'ডিপোজিট সংক্রান্ত সমস্যা (Deposit)', nextNode: 'deposit_issue' },
          { id: 'btn_wd', label: 'উত্তোলন সম্পর্কিত সমস্যা (Withdraw)', nextNode: 'withdraw_issue' },
          { id: 'btn_mnt', label: 'গেম রক্ষণাবেক্ষণ (Maintenance)', nextNode: 'maintenance' },
          { id: 'btn_evt', label: 'ইভেন্ট সংক্রান্ত সমস্যা (Promo)', nextNode: 'promo_issue' },
          { id: 'btn_acc', label: 'অ্যাকাউন্ট নিবন্ধন ও যাচাইকরণ (Acc)', nextNode: 'acc_verify' },
          { id: 'btn_oth', label: 'অন্যান্য বিষয় (Others)', nextNode: 'others' },
        ],
      };

    case 'forgot_password':
      return {
        text: 'হ্যালো, আপনাকে দ্রুত সহায়তা করতে, অনুগ্রহ করে আপনার গেম অ্যাকাউন্টটি দিন।\nআপনি কি [লগইন পাসওয়ার্ড] ভুলে গেছেন নাকি [উইথড্রয়াল পাসওয়ার্ড]?\nযদি সুবিধা হয়, তাহলে আমাদের জানান, আমি এখনই আপনাকে সহায়তা করব।',
        buttonsLayout: 'row',
        buttons: [
          { id: 'btn_login_pwd', label: 'লগইন পাসওয়ার্ড', nextNode: 'login_password', inline: true },
          { id: 'btn_wd_pwd', label: 'উইথড্রয়াল পাসওয়ার্ড', nextNode: 'withdraw_password', inline: true },
        ],
      };

    case 'withdraw_password':
      return {
        text: 'হ্যালো, আপনার অ্যাকাউন্টের নিরাপত্তা নিশ্চিত করার জন্য, অনুগ্রহ করে যাচাইয়ের উদ্দেশ্যে নিচের তথ্যগুলো প্রদান করুন:\n\n1. লিঙ্ক করা মোবাইল নম্বর / লিঙ্ক করা ইমেইল ঠিকানা\n2. অ্যাকাউন্টের সাথে লিঙ্ক করা নাম\n3. সর্বশেষ ডিপোজিটের স্ক্রিনশট\n4. সর্বশেষ লিঙ্ক করা ওয়ালেট নম্বরের APP স্ক্রিনশট\n(স্ক্রিনশটে সম্পূর্ণ ওয়ালেট নম্বর স্পষ্টভাবে দেখা যেতে হবে)',
        buttonsLayout: 'row',
        buttons: [
          { id: 'btn_submit_now', label: 'তথ্য জমা দিন (Submit)', action: 'submit_ticket', inline: true },
          { id: 'btn_back_root', label: 'মূল মেনু', nextNode: 'root', inline: true },
        ],
      };

    case 'login_password':
      return {
        text: 'লগইন পাসওয়ার্ড রিসেট করার জন্য নিচের তথ্যগুলো নিচে লিখে ও স্ক্রিনশট আপলোড করে পাঠান:\n\n1. গেম অ্যাকাউন্ট ইউজারনেম / মোবাইল নম্বর\n2. লিঙ্ক করা ইমেইল ঠিকানা (যদি থাকে)\n3. অ্যাকাউন্টে নিবন্ধিত পূর্ণ নাম\n4. সর্বশেষ ডিপোজিটের স্ক্রিনশট',
        buttonsLayout: 'row',
        buttons: [
          { id: 'btn_submit_login', label: 'তথ্য জমা দিন (Submit)', action: 'submit_ticket', inline: true },
          { id: 'btn_back_root2', label: 'মূল মেনু', nextNode: 'root', inline: true },
        ],
      };

    case 'deposit_issue':
      return {
        text: 'ডিপোজিট সংক্রান্ত দ্রুত সমাধানের জন্য নিচের তথ্যগুলো দিন:\n\n1. গেম অ্যাকাউন্ট আইডি / মোবাইল নম্বর\n2. ডিপোজিটের পরিমাণ ও পেমেন্ট মাধ্যম (bKash/Nagad/Rocket)\n3. ট্রানজেকশন আইডি (TrxID)\n4. পেমেন্টের পরিষ্কার স্ক্রিনশট',
        buttonsLayout: 'row',
        buttons: [
          { id: 'btn_submit_dep', label: 'তথ্য জমা দিন (Submit)', action: 'submit_ticket', inline: true },
          { id: 'btn_back_srv', label: 'সার্ভিস মেনু', nextNode: 'online_service', inline: true },
        ],
      };

    case 'withdraw_issue':
      return {
        text: 'উত্তোলন (Withdraw) যাচাইয়ের জন্য নিচের তথ্যগুলো প্রদান করুন:\n\n1. গেম অ্যাকাউন্ট আইডি\n2. উত্তোলনের পরিমাণ ও তারিখ\n3. লিঙ্ক করা ওয়ালেট নম্বর\n4. অ্যাপ/পেমেন্টের স্ক্রিনশট',
        buttonsLayout: 'row',
        buttons: [
          { id: 'btn_submit_wd', label: 'তথ্য জমা দিন (Submit)', action: 'submit_ticket', inline: true },
          { id: 'btn_back_srv2', label: 'সার্ভিস মেনু', nextNode: 'online_service', inline: true },
        ],
      };

    case 'open_acc':
      return {
        text: 'নতুন অ্যাকাউন্ট খোলার নিয়ম:\n\n1. "Register / Sign Up" বাটনে ক্লিক করুন\n2. আপনার সঠিক মোবাইল নম্বর ও ইউজারনেম দিন\n3. শক্তিশালী পাসওয়ার্ড সেট করে নিশ্চিত করুন\n4. কোনো সমস্যা হলে নিচে মেসেজ লিখে পাঠান।',
        buttonsLayout: 'row',
        buttons: [
          { id: 'btn_go_online', label: 'অনলাইন পরিষেবা', nextNode: 'online_service', inline: true },
          { id: 'btn_go_root', label: 'মূল মেনু', nextNode: 'root', inline: true },
        ],
      };

    case 'add_wallet':
      return {
        text: 'ই-ওয়ালেট যোগ করার নিয়ম:\n\n1. প্রোফাইল > Wallet / Withdraw অপশনে যান\n2. bKash / Nagad / Rocket নির্বাচন করুন\n3. আপনার নিজস্ব মোবাইল নম্বর ও নাম সঠিকভাবে লিখুন\n4. Save করে যাচাই সম্পন্ন করুন।',
        buttonsLayout: 'row',
        buttons: [
          { id: 'btn_go_online2', label: 'অনলাইন পরিষেবা', nextNode: 'online_service', inline: true },
          { id: 'btn_go_root2', label: 'মূল মেনু', nextNode: 'root', inline: true },
        ],
      };

    case 'acc_info':
      return {
        text: 'অ্যাকাউন্টের তথ্য আপডেট বা পূরণের জন্য নিচের তথ্যগুলো পাঠান:\n\n1. ইউজারনেম / মোবাইল নম্বর\n2. সঠিক পূর্ণ নাম ও ইমেইল ঠিকানা\n3. যে তথ্যটি পরিবর্তন বা যোগ করতে চান তার বিবরণ',
        buttonsLayout: 'row',
        buttons: [
          { id: 'btn_submit_acc', label: 'তথ্য জমা দিন (Submit)', action: 'submit_ticket', inline: true },
          { id: 'btn_go_root3', label: 'মূল মেনু', nextNode: 'root', inline: true },
        ],
      };

    case 'promotion':
      return {
        text: '🎁 প্রচারমূলক অফার ও বোনাস সম্পর্কে জানতে অনুগ্রহ করে আপনার অ্যাকাউন্ট আইডি ও পছন্দের অফারের নাম লিখে পাঠান। আমাদের টিম আপনাকে বিস্তারিত জানিয়ে দেবে।',
        buttonsLayout: 'row',
        buttons: [
          { id: 'btn_submit_promo', label: 'আবেদন জমা দিন', action: 'submit_ticket', inline: true },
          { id: 'btn_go_root4', label: 'মূল মেনু', nextNode: 'root', inline: true },
        ],
      };

    case 'maintenance':
      return {
        text: 'গেম রক্ষণাবেক্ষণ (Maintenance) চলাকালীন সাময়িকভাবে কিছু গেম বন্ধ থাকতে পারে। নির্দিষ্ট কোনো গেমে সমস্যা হলে নাম ও স্ক্রিনশট নিচে পাঠিয়ে দিন।',
        buttonsLayout: 'row',
        buttons: [
          { id: 'btn_submit_mnt', label: 'রিপোর্ট জমা দিন', action: 'submit_ticket', inline: true },
          { id: 'btn_go_srv3', label: 'সার্ভিস মেনু', nextNode: 'online_service', inline: true },
        ],
      };

    case 'promo_issue':
      return {
        text: 'ইভেন্ট বা প্রোমো বোনাস সংক্রান্ত সমস্যার জন্য আপনার গেম আইডি, ইভেন্টের নাম এবং স্ক্রিনশট নিচে পাঠান।',
        buttonsLayout: 'row',
        buttons: [
          { id: 'btn_submit_evt', label: 'তথ্য জমা দিন (Submit)', action: 'submit_ticket', inline: true },
          { id: 'btn_go_srv4', label: 'সার্ভিস মেনু', nextNode: 'online_service', inline: true },
        ],
      };

    case 'acc_verify':
      return {
        text: 'অ্যাকাউন্ট নিবন্ধন ও যাচাইকরণের জন্য আপনার মোবাইল নম্বর, ইমেইল এবং প্রয়োজনীয় স্ক্রিনশট নিচে পাঠান।',
        buttonsLayout: 'row',
        buttons: [
          { id: 'btn_submit_ver', label: 'তথ্য জমা দিন (Submit)', action: 'submit_ticket', inline: true },
          { id: 'btn_go_srv5', label: 'সার্ভিস মেনু', nextNode: 'online_service', inline: true },
        ],
      };

    case 'others':
    default:
      return {
        text: 'আপনার সমস্যাটি বিস্তারিত লিখে নিচে পাঠিয়ে দিন এবং প্রয়োজন হলে স্ক্রিনশট সংযুক্ত করুন। আমাদের প্রতিনিধি দ্রুত সহায়তা করবেন।',
        buttonsLayout: 'row',
        buttons: [
          { id: 'btn_submit_oth', label: 'তথ্য জমা দিন (Submit)', action: 'submit_ticket', inline: true },
          { id: 'btn_go_root5', label: 'মূল মেনু', nextNode: 'root', inline: true },
        ],
      };
  }
}

export function CustomerCareChatView({ form, currentUser }: CustomerCareChatViewProps) {
  const brand = form.title || form.name || 'LiveDesk';
  const accent = form.design?.primaryColor || '#6366F1';
  const welcomeSubtitle =
    form.design?.bannerSubtitle || 'দ্রুত ও নিরাপদ অনলাইন কাস্টমার সার্ভিস!';
  const welcomeCardText =
    form.description ||
    'হ্যালো, আমি আপনাকে সেবা করতে খুব খুশি। কীভাবে আপনাকে সহায়তা করতে পারি?';

  const [step, setStep] = useState<ChatStep>('welcome');
  const [prechatMessage, setPrechatMessage] = useState('');
  const [prechatContact, setPrechatContact] = useState('');
  const [prechatError, setPrechatError] = useState<string | null>(null);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [selectedTopic, setSelectedTopic] = useState<string>('অনলাইন কাস্টমার সার্ভিস');
  const [composerText, setComposerText] = useState('');
  const [pendingImage, setPendingImage] = useState<FileAttachmentMeta | null>(null);
  const [showEmoji, setShowEmoji] = useState(false);
  const [typing, setTyping] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submittedUid, setSubmittedUid] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [chatClosed, setChatClosed] = useState(false);
  const [inactivityRemainingSec, setInactivityRemainingSec] = useState<number | null>(null);

  const endRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const idCounterRef = useRef(1);
  const chatSessionIdRef = useRef<string>(`formchat_${Date.now()}_${generateSafeSlug(8)}`);
  const handledTgCmdsRef = useRef<Set<string>>(new Set());
  const lastUserActivityRef = useRef<number>(Date.now());
  const liveSettingsRef = useRef<LiveChatSettings>(DEFAULT_LIVE_CHAT_SETTINGS);
  const autoSentAtRef = useRef<Record<string, number>>({});

  useEffect(() => {
    const unsub = subscribeLiveChatSettings((cfg) => {
      liveSettingsRef.current = cfg;
    });
    return () => {
      unsub();
    };
  }, []);

  const maybeAutoSendFormInline = (
    formSlug: string,
    fTitle: string,
    prompt?: string,
    delayMs = 900,
    forceSend = false,
  ) => {
    const cleanSlug = (formSlug || '').trim();
    if (!cleanSlug) return;
    const now = Date.now();
    if (!forceSend && now - (autoSentAtRef.current[cleanSlug] || 0) < 5 * 60 * 1000) return;
    autoSentAtRef.current[cleanSlug] = now;
    const promptText =
      (prompt || '').trim() ||
      `দ্রুত সমাধানের জন্য অনুগ্রহ করে নিচের "${fTitle || 'অনলাইন ফর্ম'}" ফর্মটি পূরণ করে সাবমিট করুন।`;
    window.setTimeout(() => {
      setMessages((prev) => [
        ...prev,
        {
          id: nextId(),
          sender: 'agent',
          text: promptText,
          messageType: 'form_link',
          formSlug: cleanSlug,
          formTitle: (fTitle || 'অনলাইন ফর্ম').trim(),
        },
      ]);
    }, delayMs);
  };

  const resetUserActivity = () => {
    lastUserActivityRef.current = Date.now();
    setInactivityRemainingSec(null);
  };

  const nextId = () => `m_${idCounterRef.current++}`;

  const todayLabel = useMemo(() => {
    try {
      return new Intl.DateTimeFormat('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      }).format(new Date());
    } catch {
      return new Date().toLocaleDateString();
    }
  }, []);

  useEffect(() => {
    if (step === 'chat') {
      endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages, typing, step]);

  // Poll Telegram form commands targeted to this chat session
  useEffect(() => {
    if (step !== 'chat') return;
    let active = true;

    const pollOnce = async () => {
      const sid = chatSessionIdRef.current;
      if (!sid) return;
      const cmds = await pollTelegramFormCommandsForSession(sid);
      if (!active || cmds.length === 0) return;

      for (const cmd of cmds) {
        if (handledTgCmdsRef.current.has(cmd.commandId)) continue;
        handledTgCmdsRef.current.add(cmd.commandId);

        setMessages((prev) => [
          ...prev,
          {
            id: nextId(),
            sender: 'agent',
            text: cmd.prompt || `অনুগ্রহ করে নিচের "${cmd.formTitle}" ফর্মটি পূরণ করে সাবমিট করুন।`,
            formSlug: cmd.formSlug,
            formTitle: cmd.formTitle,
          },
        ]);

        logLiveChatSmsToSheet({
          sessionId: sid,
          sender: 'agent',
          senderName: `${brand} Live Agent (Telegram)`,
          visitorContact: prechatContact.trim(),
          topic: selectedTopic,
          messageType: 'form_link',
          text: cmd.prompt || `ফর্ম পাঠানো হয়েছে: ${cmd.formTitle}`,
          formTitle: cmd.formTitle,
        }).catch(() => {});

        ackTelegramFormCommand(cmd.commandId, sid).catch(() => {});
      }
    };

    pollOnce();
    const timer = window.setInterval(pollOnce, 3000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [step, brand, prechatContact, selectedTopic]);

  // Auto-close Customer Care Chat if user does not reply for 10 minutes
  useEffect(() => {
    if (step !== 'chat' || chatClosed) {
      setInactivityRemainingSec(null);
      return;
    }

    const checkIdle = () => {
      const remaining = INACTIVITY_CLOSE_MS - (Date.now() - lastUserActivityRef.current);
      if (remaining <= 0) {
        setInactivityRemainingSec(null);
        setChatClosed(true);
        const noticeText =
          'দীর্ঘ ১০ মিনিট কোনো উত্তর না পাওয়ায় চ্যাটটি স্বয়ংক্রিয়ভাবে বন্ধ করা হয়েছে।';
        setMessages((prev) => [
          ...prev,
          {
            id: nextId(),
            sender: 'agent',
            text: noticeText,
            isSystemNotice: true,
          },
        ]);
        logLiveChatSmsToSheet({
          sessionId: chatSessionIdRef.current,
          sender: 'system',
          senderName: `${brand} Live Agent`,
          visitorContact: prechatContact.trim(),
          topic: selectedTopic,
          messageType: 'timeout',
          text: noticeText,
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
  }, [step, chatClosed, brand, prechatContact, selectedTopic]);

  const queueAgentReply = (nodeId: ChatNodeId, delayMs = 450) => {
    setTyping(true);
    window.setTimeout(() => {
      const node = buildAgentNode(brand, nodeId);
      setMessages((prev) => [
        ...prev,
        {
          id: nextId(),
          sender: 'agent',
          ...node,
        },
      ]);
      setTyping(false);
    }, delayMs);
  };

  const handleCopy = async (txt: string, key: string) => {
    try {
      await navigator.clipboard.writeText(txt);
      setCopiedId(key);
      window.setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleResetChat = () => {
    setStep('welcome');
    setPrechatMessage('');
    setPrechatContact('');
    setPrechatError(null);
    setMessages([]);
    setSelectedTopic('অনলাইন কাস্টমার সার্ভিস');
    setComposerText('');
    setPendingImage(null);
    setShowEmoji(false);
    setTyping(false);
    setSubmittedUid(null);
    setSubmitError(null);
    setChatClosed(false);
    resetUserActivity();
    handledTgCmdsRef.current.clear();
    autoSentAtRef.current = {};
    chatSessionIdRef.current = `formchat_${Date.now()}_${generateSafeSlug(8)}`;
  };

  const handleBack = () => {
    if (step === 'chat') setStep('prechat');
    else if (step === 'prechat') setStep('welcome');
  };

  const handlePrechatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const msg = prechatMessage.trim();
    if (!msg) {
      setPrechatError('অনুগ্রহ করে আপনার সমস্যাটি লিখুন।');
      return;
    }
    setPrechatError(null);
    setChatClosed(false);
    resetUserActivity();
    setStep('chat');
    setMessages([
      {
        id: nextId(),
        sender: 'user',
        text: msg,
      },
    ]);
    triggerLiveChatTelegramAlert({
      sessionId: chatSessionIdRef.current,
      visitorName: prechatContact.trim() || 'কাস্টমার',
      visitorContact: prechatContact.trim(),
      topic: form.title || 'অনলাইন কাস্টমার সার্ভিস',
      text: msg,
      messageType: 'new_chat',
      isNewChat: true,
    }).catch(() => {});
    logLiveChatSmsToSheet({
      sessionId: chatSessionIdRef.current,
      sender: 'visitor',
      senderName: prechatContact.trim() || 'কাস্টমার',
      visitorContact: prechatContact.trim(),
      topic: form.title || 'অনলাইন কাস্টমার সার্ভিস',
      messageType: 'new_chat',
      isNewChat: true,
      text: msg,
      formTitle: form.title || 'কাস্টমার কেয়ার চ্যাট',
      appsScriptUrl: form.sheetConfig?.appsScriptUrl || '',
    }).catch(() => {});
    queueAgentReply('root', 400);
    fetchLiveChatSettings()
      .catch(() => liveSettingsRef.current)
      .then((latest) => {
        liveSettingsRef.current = latest;
        if (!latest.autoFormEnabled) return;
        const matched = matchAutoFormRule(latest, msg);
        if (matched) {
          maybeAutoSendFormInline(matched.formSlug, matched.formTitle, matched.prompt, 1000);
        } else if (latest.welcomeAutoFormSlug) {
          maybeAutoSendFormInline(
            latest.welcomeAutoFormSlug,
            latest.welcomeAutoFormTitle || 'অনলাইন ফর্ম',
            latest.welcomeAutoFormPrompt,
            1000,
          );
        }
      });
  };

  const handleQuickButtonClick = (btn: QuickButton) => {
    if (typing || chatClosed) return;
    resetUserActivity();
    if (btn.action === 'submit_ticket') {
      handleSubmitTicket();
      return;
    }
    setSelectedTopic(btn.label);
    setMessages((prev) => [
      ...prev,
      {
        id: nextId(),
        sender: 'user',
        text: btn.label,
        isBtn: true,
      },
    ]);
    triggerLiveChatTelegramAlert({
      sessionId: chatSessionIdRef.current,
      visitorName: prechatContact.trim() || 'কাস্টমার',
      visitorContact: prechatContact.trim(),
      topic: btn.label,
      text: btn.label,
      messageType: 'btn',
    }).catch(() => {});
    logLiveChatSmsToSheet({
      sessionId: chatSessionIdRef.current,
      sender: 'visitor',
      senderName: prechatContact.trim() || 'কাস্টমার',
      visitorContact: prechatContact.trim(),
      topic: btn.label,
      messageType: 'btn',
      text: btn.label,
    }).catch(() => {});
    if (btn.nextNode) {
      queueAgentReply(btn.nextNode, 480);
    }
    if (btn.nextNode === 'withdraw_password') {
      fetchLiveChatSettings()
        .catch(() => liveSettingsRef.current)
        .then((latest) => {
          liveSettingsRef.current = latest;
          const wdTarget = matchWithdrawPasswordAutoForm(latest);
          if (wdTarget) {
            maybeAutoSendFormInline(
              wdTarget.formSlug,
              wdTarget.formTitle,
              wdTarget.prompt,
              950,
              true,
            );
          }
        });
    } else {
      const matchedBtnRule = matchAutoFormRule(liveSettingsRef.current, btn.label);
      if (matchedBtnRule) {
        maybeAutoSendFormInline(
          matchedBtnRule.formSlug,
          matchedBtnRule.formTitle,
          matchedBtnRule.prompt,
          950,
        );
      }
    }
  };

  const handlePickImage = async (file: File | null) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setSubmitError('অনুগ্রহ করে একটি ছবি (JPG/PNG) নির্বাচন করুন।');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setSubmitError('ছবির সাইজ সর্বোচ্চ 5 MB হতে পারবে।');
      return;
    }
    setSubmitError(null);
    resetUserActivity();
    const previewDataUrl = await compressImageToDataUrl(file);
    setPendingImage({
      __kind: 'file',
      name: file.name,
      size: file.size,
      type: file.type,
      ...(previewDataUrl ? { previewDataUrl } : {}),
    });
  };

  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (chatClosed) return;
    const txt = composerText.trim();
    const imgToSend = pendingImage;
    if (!txt && !imgToSend) return;
    resetUserActivity();
    setComposerText('');
    setPendingImage(null);
    setShowEmoji(false);
    setSubmitError(null);

    let driveUrl = '';
    if (imgToSend?.previewDataUrl) {
      const up = await uploadImageToGoogleDrive({
        dataUrl: imgToSend.previewDataUrl,
        fileName: imgToSend.name || `chat_${Date.now()}.jpg`,
        mimeType: imgToSend.type || 'image/jpeg',
        folderName: 'FormFlow Live Chat Images',
        appsScriptUrl: form.sheetConfig?.appsScriptUrl,
      });
      if (up.ok && up.url) {
        driveUrl = up.url;
      }
    }
    const finalImg = imgToSend && driveUrl ? { ...imgToSend, driveUrl } : imgToSend;
    const bodyText = txt || 'স্ক্রিনশট পাঠানো হয়েছে';
    const displayText = driveUrl ? `${bodyText}\n📎 ${driveUrl}` : bodyText;

    setMessages((prev) => [
      ...prev,
      {
        id: nextId(),
        sender: 'user',
        text: displayText,
        ...(finalImg ? { image: finalImg } : {}),
      },
    ]);
    triggerLiveChatTelegramAlert({
      sessionId: chatSessionIdRef.current,
      visitorName: prechatContact.trim() || 'কাস্টমার',
      visitorContact: prechatContact.trim(),
      topic: selectedTopic,
      text: displayText,
      messageType: finalImg ? 'image' : 'text',
    }).catch(() => {});
    logLiveChatSmsToSheet({
      sessionId: chatSessionIdRef.current,
      sender: 'visitor',
      senderName: prechatContact.trim() || 'কাস্টমার',
      visitorContact: prechatContact.trim(),
      topic: selectedTopic,
      messageType: finalImg ? 'image' : 'text',
      text: bodyText,
      ...(driveUrl ? { driveUrl } : {}),
      formTitle: form.title || 'কাস্টমার কেয়ার চ্যাট',
      appsScriptUrl: form.sheetConfig?.appsScriptUrl || '',
    }).catch(() => {});
    if (txt) {
      const matchedMsgRule = matchAutoFormRule(liveSettingsRef.current, txt);
      if (matchedMsgRule) {
        maybeAutoSendFormInline(
          matchedMsgRule.formSlug,
          matchedMsgRule.formTitle,
          matchedMsgRule.prompt,
          700,
        );
      }
    }
  };

  const handleSubmitTicket = async () => {
    if (submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    setTyping(true);

    try {
      const uidTok = await requestServerUid({
        formId: form.id,
        fieldId: 'fld_chat_uid',
        prefix: form.uidConfig?.prefix || 'CHAT',
        formatPattern: form.uidConfig?.formatPattern || '{PREFIX}-{YYYY}-{RAND6}',
        randomLength: form.uidConfig?.randomLength || 6,
      });

      const userMessages = messages.filter((m) => m.sender === 'user');
      const attachedImage = [...userMessages].reverse().find((m) => m.image)?.image || null;
      const summaryLines = userMessages.map((m, idx) =>
        m.isBtn ? `${idx + 1}. [BTN] ${m.text}` : `${idx + 1}. ${m.text}`,
      );
      const fullConversation = summaryLines.join('\n').slice(0, 2800);

      // Map seamlessly onto the form's actual field IDs so Admin OrdersView + Sheets + Telegram show clean labels
      const sanitizedData: Record<string, SubmissionFieldValue> = {};
      const fieldLabels: Record<string, string> = {};

      for (const f of form.fields || []) {
        fieldLabels[f.id] = f.label;
      }

      const uidField = form.fields.find((f) => f.type === 'auto_id');
      const topicField = form.fields.find((f) => f.id === 'fld_chat_topic');
      const msgField = form.fields.find((f) => f.type === 'textarea') || form.fields.find((f) => f.type === 'text');
      const contactField = form.fields.find(
        (f) => f.id === 'fld_chat_contact' || f.type === 'mobile' || f.type === 'email',
      );
      const imgField = form.fields.find((f) => f.type === 'image' || f.type === 'file');

      if (uidField) sanitizedData[uidField.id] = uidTok.uid;
      if (topicField) {
        sanitizedData[topicField.id] = selectedTopic;
      } else {
        sanitizedData.chat_topic = selectedTopic;
        fieldLabels.chat_topic = 'নির্বাচিত বিষয়';
      }
      if (msgField) {
        sanitizedData[msgField.id] = fullConversation || prechatMessage.trim() || selectedTopic;
      } else {
        sanitizedData.chat_message = fullConversation || prechatMessage.trim() || selectedTopic;
        fieldLabels.chat_message = 'কথোপকথন ও বার্তা';
      }
      if (prechatContact.trim()) {
        if (contactField) {
          sanitizedData[contactField.id] = prechatContact.trim();
        } else {
          sanitizedData.chat_contact = prechatContact.trim();
          fieldLabels.chat_contact = 'মোবাইল / অ্যাকাউন্ট ID';
        }
      }
      if (attachedImage) {
        let finalAttached = attachedImage;
        if (attachedImage.previewDataUrl && !attachedImage.driveUrl) {
          const up = await uploadImageToGoogleDrive({
            dataUrl: attachedImage.previewDataUrl,
            fileName: attachedImage.name || `ticket_${uidTok.uid}.jpg`,
            mimeType: attachedImage.type || 'image/jpeg',
            folderName: 'FormFlow Images',
            appsScriptUrl: form.sheetConfig?.appsScriptUrl,
          });
          if (up.ok && up.url) {
            finalAttached = {
              ...attachedImage,
              driveUrl: up.url,
              ...(up.fileId ? { driveFileId: up.fileId } : {}),
            };
          }
        }
        if (imgField) {
          sanitizedData[imgField.id] = finalAttached;
        } else {
          sanitizedData.chat_screenshot = finalAttached;
          fieldLabels.chat_screenshot = 'স্ক্রিনশট';
        }
      }

      const displayDateTime = formatDhakaDateTime(new Date());
      const idempotencyKey = `chat_${Date.now()}_${generateSafeSlug(10)}`;

      const saved = await savePublicSubmission({
        form,
        sanitizedData,
        uidValue: uidTok.uid,
        uidSignature: uidTok.signature,
        displayDateTime,
        idempotencyKey,
        dedupeHash: `chat_${uidTok.uid}`,
        submittedByUid: currentUser?.uid,
      });

      const sheetTitle = (form.sheetConfig?.sheetTitle || form.name || 'Support').slice(0, 80);
      await Promise.race([
        Promise.allSettled([
          callAppsScript(
            {
              action: 'submit',
              sheetTitle,
              formTitle: form.title,
              fields: form.fields,
              submission: {
                id: saved.id,
                uidValue: uidTok.uid,
                displayDateTime,
                status: 'pending',
                data: sanitizedData,
                fieldLabels,
              },
            },
            form.sheetConfig?.appsScriptUrl,
          ).catch(() => {}),
          triggerTelegramOrderAlert({
            formId: form.id,
            formTitle: form.title,
            submissionId: saved.id,
            uidValue: uidTok.uid,
            displayDateTime,
            data: sanitizedData,
            fieldLabels,
            fields: form.fields.map((f) => ({ id: f.id, label: f.label, type: f.type })),
          }),
        ]),
        new Promise((resolve) => window.setTimeout(resolve, 8000)),
      ]);

      setSubmittedUid(uidTok.uid);
      logLiveChatSmsToSheet({
        sessionId: chatSessionIdRef.current,
        sender: 'system',
        senderName: `${brand} Live Agent`,
        visitorContact: prechatContact.trim(),
        topic: selectedTopic,
        messageType: 'ticket',
        text: `টিকিট জমা হয়েছে: ${uidTok.uid}`,
      }).catch(() => {});
      setMessages((prev) => [
        ...prev,
        {
          id: nextId(),
          sender: 'agent',
          text: `✅ ধন্যবাদ! আপনার বার্তা ও তথ্য সফলভাবে জমা হয়েছে।\nআমাদের সাপোর্ট টিম দ্রুত যাচাই করে আপনাকে সহায়তা করবে।`,
          ticketUid: uidTok.uid,
          buttonsLayout: 'row',
          buttons: [
            { id: 'btn_after_root', label: 'মূল মেনু', nextNode: 'root', inline: true },
          ],
        },
      ]);
    } catch {
      setSubmitError('তথ্য জমা দিতে সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।');
    } finally {
      setTyping(false);
      setSubmitting(false);
    }
  };

  const userMessageCount = messages.filter((m) => m.sender === 'user').length;

  return (
    <div className="min-h-[100dvh] w-full flex flex-col items-center justify-center bg-[#EEF0FF] sm:py-5 sm:px-4 overflow-x-hidden touch-pan-y">
      <div className="w-full min-h-[100dvh] sm:min-h-[700px] sm:max-h-[820px] sm:max-w-[430px] bg-white sm:rounded-2xl sm:shadow-[0_20px_55px_rgba(79,70,229,0.18)] flex flex-col overflow-hidden relative">
        {/* ---------------- SCREEN 1: WELCOME HERO ---------------- */}
        {step === 'welcome' && (
          <div
            style={{
              background: `linear-gradient(180deg, ${accent} 0%, ${accent}C8 46%, #FFFFFF 82%)`,
            }}
            className="flex-1 flex flex-col px-5 pt-6 pb-8 justify-center"
          >
            {/* Top Bar: Blue Globe Badge + Agent Avatars +29 */}
            <div className="flex items-center justify-between gap-3">
              <div className="w-11 h-11 rounded-xl bg-[#2B95FF] shadow-md flex items-center justify-center text-white shrink-0">
                {form.design?.headerLogoUrl ? (
                  <img
                    src={form.design.headerLogoUrl}
                    alt={brand}
                    className="w-full h-full object-cover rounded-xl"
                  />
                ) : (
                  <Globe className="w-6 h-6" />
                )}
              </div>

              <div className="flex items-center -space-x-2">
                {['A', 'S', 'R'].map((ch, idx) => (
                  <div
                    key={ch}
                    className={`relative w-8 h-8 rounded-full border-2 border-white flex items-center justify-center text-[11px] font-bold text-white shadow-sm ${
                      idx === 0
                        ? 'bg-rose-400'
                        : idx === 1
                        ? 'bg-amber-400'
                        : 'bg-teal-500'
                    }`}
                  >
                    {ch}
                    <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 border-[1.5px] border-white" />
                  </div>
                ))}
                <div className="w-8 h-8 rounded-full border-2 border-white bg-indigo-200/90 text-indigo-900 text-[10px] font-bold flex items-center justify-center shadow-sm">
                  +29
                </div>
              </div>
            </div>

            {/* Big Welcome Headline */}
            <div className="mt-10 space-y-2 text-white">
              <h1 className="text-2xl font-bold leading-tight drop-shadow-sm">
                ✨ {brand} -এ আপনাকে স্বাগতম ✨
              </h1>
              <p className="text-[13px] font-medium text-white/95 drop-shadow-sm">
                🌟 {welcomeSubtitle} 🌟
              </p>
            </div>

            {/* Floating White Conversation Card */}
            <div className="mt-6 rounded-2xl bg-white p-5 shadow-[0_12px_32px_rgba(15,23,42,0.12)] border border-slate-100 space-y-4">
              <div className="flex items-start gap-3">
                <div
                  style={{ backgroundColor: accent }}
                  className="w-11 h-11 rounded-full flex items-center justify-center text-white shrink-0 shadow-sm"
                >
                  <MessageCircle className="w-5 h-5" />
                </div>
                <div className="min-w-0 space-y-1">
                  <p className="text-[14px] font-bold text-slate-900 leading-snug">
                    ✨ {brand} -এ আপনাকে স্বাগতম ✨
                  </p>
                  <p className="text-[12px] text-slate-600 leading-relaxed">
                    {welcomeCardText}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 text-[11px] font-medium text-emerald-600">
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                <span>সাধারণত দ্রুত রিপ্লাই দেওয়া হয়</span>
              </div>

              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  onClick={() => setStep('prechat')}
                  style={{ backgroundColor: accent }}
                  className="inline-flex items-center justify-center px-8 h-11 rounded-full text-white text-[13px] font-semibold shadow-md hover:opacity-95 transition-opacity"
                >
                  Start Conversation
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ---------------- SCREEN 2: PRE-CHAT MESSAGE FORM ---------------- */}
        {step === 'prechat' && (
          <form onSubmit={handlePrechatSubmit} className="flex-1 flex flex-col bg-white">
            {/* Header */}
            <header className="h-14 px-3.5 border-b border-slate-100 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={handleBack}
                  aria-label="পিছনে যান"
                  className="p-1.5 rounded-full text-slate-700 hover:bg-slate-100"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
                <div className="w-8 h-8 rounded-lg bg-[#2B95FF] flex items-center justify-center text-white shrink-0">
                  {form.design?.headerLogoUrl ? (
                    <img
                      src={form.design.headerLogoUrl}
                      alt={brand}
                      className="w-full h-full object-cover rounded-lg"
                    />
                  ) : (
                    <Globe className="w-4 h-4" />
                  )}
                </div>
                <span className="text-[14px] font-semibold text-slate-900 truncate">
                  {brand}
                </span>
              </div>
              <button
                type="button"
                onClick={handleResetChat}
                aria-label="বন্ধ করুন"
                className="p-1.5 rounded-full text-slate-600 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </header>

            <div className="flex-1 p-4 space-y-4 overflow-y-auto">
              <p className="text-[13px] text-slate-500">এখানে আপনার সমস্যা লিখুন</p>

              <div className="space-y-1.5">
                <label
                  htmlFor="chat-prechat-msg"
                  className="block text-[12px] font-semibold text-slate-800"
                >
                  <span className="text-rose-500 mr-1">*</span>Message
                </label>
                <textarea
                  id="chat-prechat-msg"
                  rows={4}
                  value={prechatMessage}
                  onChange={(e) => {
                    setPrechatMessage(e.target.value);
                    if (prechatError) setPrechatError(null);
                  }}
                  placeholder="Please enter your message"
                  className="w-full px-3.5 py-2.5 text-[13px] rounded-xl border border-slate-200 bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15 resize-none"
                />
                {prechatError && (
                  <p className="text-[11px] text-rose-600 font-medium">{prechatError}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="chat-prechat-contact"
                  className="block text-[12px] font-medium text-slate-600"
                >
                  মোবাইল নম্বর / অ্যাকাউন্ট ID (ঐচ্ছিক)
                </label>
                <input
                  id="chat-prechat-contact"
                  type="text"
                  value={prechatContact}
                  onChange={(e) => setPrechatContact(e.target.value)}
                  placeholder="017XXXXXXXX বা ইউজারনেম"
                  className="w-full h-10 px-3.5 text-[13px] rounded-xl border border-slate-200 bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/15"
                />
              </div>
            </div>

            <div className="px-4 pt-3 pb-[max(18px,env(safe-area-inset-bottom))] shrink-0 bg-white">
              <button
                type="submit"
                style={{ backgroundColor: accent }}
                className="w-full h-11 rounded-full text-white text-[13px] font-semibold shadow-md hover:opacity-95 transition-opacity"
              >
                Submit
              </button>
            </div>
          </form>
        )}

        {/* ---------------- SCREEN 3-6: LIVE AGENT CHAT ---------------- */}
        {step === 'chat' && (
          <div className="flex-1 flex flex-col bg-white min-h-0">
            {/* Chat Header */}
            <header className="h-14 px-3.5 border-b border-slate-100 flex items-center justify-between gap-2 shrink-0 bg-white">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={handleBack}
                  aria-label="পিছনে যান"
                  className="p-1.5 rounded-full text-slate-700 hover:bg-slate-100"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
                <div className="w-8 h-8 rounded-lg bg-[#2B95FF] flex items-center justify-center text-white shrink-0">
                  {form.design?.headerLogoUrl ? (
                    <img
                      src={form.design.headerLogoUrl}
                      alt={brand}
                      className="w-full h-full object-cover rounded-lg"
                    />
                  ) : (
                    <Globe className="w-4 h-4" />
                  )}
                </div>
                <span className="text-[14px] font-semibold text-slate-900 truncate">
                  {brand}
                </span>
              </div>
              <button
                type="button"
                onClick={handleResetChat}
                aria-label="রিসেট ও বন্ধ করুন"
                className="p-1.5 rounded-full text-slate-600 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </header>

            {/* Message Thread */}
            <div className="flex-1 overflow-y-auto px-3.5 py-4 space-y-4 bg-white">
              <div className="text-center">
                <span className="text-[11px] font-medium text-slate-400">
                  {todayLabel}
                </span>
              </div>

              {messages.map((msg) =>
                msg.isSystemNotice ? (
                  <div key={msg.id} className="text-center py-1">
                    <span className="inline-block px-3 py-1 rounded-full bg-slate-100 text-slate-600 text-[11px] font-medium">
                      {msg.text}
                    </span>
                  </div>
                ) : msg.sender === 'user' ? (
                  <div key={msg.id} className="flex justify-end">
                    <div className="max-w-[82%] rounded-2xl rounded-tr-sm bg-[#ECEBFF] px-3.5 py-2.5 text-[13px] text-slate-900 leading-relaxed space-y-2 shadow-[0_1px_2px_rgba(99,102,241,0.08)]">
                      {msg.image?.previewDataUrl && (
                        <img
                          src={msg.image.previewDataUrl}
                          alt={msg.image.name}
                          className="w-full max-w-[200px] rounded-lg border border-indigo-200 object-cover"
                        />
                      )}
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {msg.isBtn && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-slate-200/90 text-[9px] font-bold text-slate-600 tracking-wide">
                            BTN
                          </span>
                        )}
                        <span className="whitespace-pre-line break-words">{msg.text}</span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div key={msg.id} className="flex items-start gap-2.5">
                    <div className="w-6 h-6 rounded-full bg-indigo-100 text-indigo-700 flex items-center justify-center shrink-0 mt-0.5">
                      <Share2 className="w-3 h-3" />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <p className="text-[11px] font-medium text-slate-400">
                        {brand} Live Agent
                      </p>

                      <div className="text-[13px] text-slate-800 leading-relaxed whitespace-pre-line break-words">
                        {msg.text}
                      </div>

                      {msg.formSlug && (
                        <div className="pt-1">
                          <InlineChatFormCard
                            formSlug={msg.formSlug}
                            fallbackTitle={msg.formTitle}
                            accentColor={accent}
                            currentUser={currentUser}
                            sessionId={chatSessionIdRef.current}
                            messageId={msg.id}
                            onSubmitted={(uidVal, submittedTitle) => {
                              resetUserActivity();
                              const confirmText = `✅ "${submittedTitle}" ফর্মটি সফলভাবে সাবমিট হয়েছে! (আইডি: ${uidVal})`;
                              setMessages((prev) => [
                                ...prev,
                                {
                                  id: nextId(),
                                  sender: 'agent',
                                  text: confirmText,
                                  ticketUid: uidVal,
                                },
                              ]);
                              triggerLiveChatTelegramAlert({
                                sessionId: chatSessionIdRef.current,
                                visitorName: prechatContact.trim() || 'কাস্টমার',
                                visitorContact: prechatContact.trim(),
                                topic: submittedTitle,
                                text: confirmText,
                                messageType: 'text',
                              }).catch(() => {});
                              logLiveChatSmsToSheet({
                                sessionId: chatSessionIdRef.current,
                                sender: 'visitor',
                                senderName: prechatContact.trim() || 'কাস্টমার',
                                visitorContact: prechatContact.trim(),
                                topic: submittedTitle,
                                messageType: 'form_submitted',
                                formTitle: submittedTitle,
                                text: confirmText,
                              }).catch(() => {});
                            }}
                          />
                        </div>
                      )}

                      {msg.ticketUid && (
                        <div className="space-y-2 pt-0.5">
                          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            <span className="text-[11px] font-mono font-bold">
                              {msg.ticketUid}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleCopy(msg.ticketUid || '', msg.ticketUid || '')}
                              className="p-0.5 text-emerald-700 hover:text-emerald-900"
                              title="কপি করুন"
                            >
                              {copiedId === msg.ticketUid ? (
                                <Check className="w-3.5 h-3.5" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                          <div className="max-w-[300px]">
                            <VerificationProgressBar status="pending" compact />
                          </div>
                        </div>
                      )}

                      {msg.buttons && msg.buttons.length > 0 && (
                        <div
                          className={
                            msg.buttonsLayout === 'row'
                              ? 'flex flex-wrap items-center gap-1.5 pt-1'
                              : 'flex flex-col items-start gap-1.5 pt-1'
                          }
                        >
                          {msg.buttons.map((btn) => (
                            <button
                              key={btn.id}
                              type="button"
                              disabled={submitting}
                              onClick={() => handleQuickButtonClick(btn)}
                              className="px-3 py-1.5 rounded-full border border-[#C7C4FF] bg-white hover:bg-[#F3F2FF] text-[#5B5CE6] text-[12px] font-medium transition-colors text-left disabled:opacity-50"
                            >
                              {btn.label}
                            </button>
                          ))}
                        </div>
                      )}

                      {/* Subtle Copy & Restart icons matching reference screenshots */}
                      <div className="flex items-center gap-2 pt-0.5 text-slate-400">
                        <button
                          type="button"
                          onClick={() => handleCopy(msg.text, msg.id)}
                          title="কপি করুন"
                          className="p-0.5 hover:text-slate-600"
                        >
                          {copiedId === msg.id ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => queueAgentReply('root', 300)}
                          title="মূল মেনু আবার দেখুন"
                          className="p-0.5 hover:text-slate-600"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ),
              )}

              {/* Typing dots indicator (Screenshot 6) */}
              {typing && (
                <div className="flex items-center gap-2">
                  <div className="inline-flex items-center gap-1 px-3 py-2 rounded-full bg-slate-100">
                    <span className="w-1.5 h-1.5 rounded-full bg-slate-400 animate-bounce [animation-delay:-0.2s]" />
                    <span className="w-1.5 h-1.5 rounded-full bg-slate-400 animate-bounce [animation-delay:-0.1s]" />
                    <span className="w-1.5 h-1.5 rounded-full bg-slate-400 animate-bounce" />
                  </div>
                </div>
              )}

              <div ref={endRef} />
            </div>

            {/* Error or Submit Ticket Strip */}
            {submitError && (
              <div className="mx-3.5 mb-2 px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 text-[11px] text-rose-700">
                {submitError}
              </div>
            )}

            {userMessageCount > 0 && !submittedUid && (
              <div className="px-3.5 pb-1.5 flex items-center justify-between gap-2">
                <span className="text-[10px] text-slate-500 truncate">
                  বিষয়: {selectedTopic}
                </span>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleSubmitTicket}
                  style={{ backgroundColor: accent }}
                  className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-white text-[10px] font-semibold shadow-sm hover:opacity-95 disabled:opacity-60 shrink-0"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-3 h-3 animate-spin" />
                      জমা হচ্ছে...
                    </>
                  ) : (
                    'জমা দিন (Submit)'
                  )}
                </button>
              </div>
            )}

            {/* Pending Screenshot Preview */}
            {pendingImage && (
              <div className="mx-3.5 mb-2 p-2 rounded-xl border border-indigo-200 bg-indigo-50/60 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  {pendingImage.previewDataUrl && (
                    <img
                      src={pendingImage.previewDataUrl}
                      alt={pendingImage.name}
                      className="w-9 h-9 rounded-lg object-cover border border-indigo-200 shrink-0"
                    />
                  )}
                  <span className="text-[11px] text-slate-700 truncate">
                    {pendingImage.name}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setPendingImage(null)}
                  className="p-1 text-slate-500 hover:text-rose-600"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Emoji Quick Picker */}
            {showEmoji && (
              <div className="mx-3.5 mb-2 px-2.5 py-2 rounded-xl border border-slate-200 bg-white shadow-lg flex items-center justify-between gap-1">
                {QUICK_EMOJIS.map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => {
                      setComposerText((prev) => `${prev}${em}`);
                      setShowEmoji(false);
                    }}
                    className="w-8 h-8 rounded-lg hover:bg-indigo-50 text-base flex items-center justify-center"
                  >
                    {em}
                  </button>
                ))}
              </div>
            )}

            {/* Inactivity Warning Bar */}
            {inactivityRemainingSec !== null && !chatClosed && (
              <div className="px-3.5 py-1.5 bg-amber-50 text-amber-800 text-[11px] font-medium border-t border-amber-200 flex items-center justify-between gap-2 shrink-0">
                <span>
                  আর <span className="font-mono font-bold tabular-nums">{formatCountdownMmSs(inactivityRemainingSec)}</span> মিনিটের মধ্যে উত্তর না দিলে চ্যাটটি বন্ধ হবে।
                </span>
                <button
                  type="button"
                  onClick={resetUserActivity}
                  className="px-2 py-0.5 rounded bg-amber-600 text-white text-[10px] font-semibold shrink-0 hover:bg-amber-700"
                >
                  চালু রাখুন
                </button>
              </div>
            )}

            {/* Bottom Composer matching LiveDesk screenshots */}
            {chatClosed ? (
              <div className="px-4 pt-3 pb-[max(14px,env(safe-area-inset-bottom))] bg-slate-50 border-t border-slate-200 text-center space-y-2 shrink-0">
                <p className="text-xs font-semibold text-slate-700">
                  ১০ মিনিট নিষ্ক্রিয় থাকায় চ্যাটটি বন্ধ করা হয়েছে।
                </p>
                <button
                  type="button"
                  onClick={handleResetChat}
                  style={{ backgroundColor: accent }}
                  className="w-full py-2.5 rounded-full text-white text-xs font-bold shadow-sm hover:opacity-95 transition-opacity"
                >
                  নতুন চ্যাট শুরু করুন
                </button>
              </div>
            ) : (
              <form
                onSubmit={handleSendMessage}
                className="px-3 pt-2 pb-[max(12px,env(safe-area-inset-bottom))] bg-white border-t border-slate-100 shrink-0"
              >
                <div className="flex items-center gap-1.5 rounded-2xl border border-slate-200 bg-white pl-3 pr-1.5 py-1.5 focus-within:border-indigo-400">
                  <input
                    type="text"
                    value={composerText}
                    onChange={(e) => {
                      setComposerText(e.target.value);
                      resetUserActivity();
                    }}
                    placeholder="Type a message"
                    className="flex-1 min-w-0 text-[13px] bg-transparent text-slate-900 placeholder:text-slate-400 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowEmoji((v) => !v)}
                    aria-label="ইমোজি"
                    className="p-1.5 text-slate-500 hover:text-indigo-600 shrink-0"
                  >
                    <Smile className="w-4 h-4" />
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    onChange={(e) => {
                      handlePickImage(e.target.files?.[0] || null);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    aria-label="স্ক্রিনশট আপলোড"
                    title="স্ক্রিনশট আপলোড করুন"
                    className="p-1.5 text-slate-500 hover:text-indigo-600 shrink-0"
                  >
                    <Upload className="w-4 h-4" />
                  </button>
                  <button
                    type="submit"
                    aria-label="মেসেজ পাঠান"
                    disabled={!composerText.trim() && !pendingImage}
                    style={{
                      backgroundColor:
                        composerText.trim() || pendingImage ? accent : '#C4C6FF',
                    }}
                    className="w-8 h-8 rounded-full text-white flex items-center justify-center shrink-0 transition-colors disabled:opacity-90"
                  >
                    <Send className="w-3.5 h-3.5" />
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
