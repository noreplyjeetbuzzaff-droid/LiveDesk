import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import type {
  AutoFormRule,
  LiveChatMessage,
  LiveChatMessageType,
  LiveChatSender,
  LiveChatSession,
  LiveChatSettings,
  LiveChatStatus,
} from '../types/form';
import { db, handleFirestoreError, OperationType } from './firebase';
import { generateSafeSlug, sanitizeId } from './validation';

export const LIVE_CHAT_CONFIG_ID = 'default';

export const DEFAULT_LIVE_CHAT_SETTINGS: LiveChatSettings = {
  id: LIVE_CHAT_CONFIG_ID,
  brandTitle: 'Cv666',
  agentLabel: 'Cv666 Live Agent',
  welcomeHeading: 'Cv666 -এ আপনাকে স্বাগতম',
  welcomeSubtitle: 'CV666-এ শুরু হলো পুরস্কারের ঝড়!',
  welcomeBody: 'হ্যালো, আমি আপনাকে সেবা করতে খুব খুশি। আমি কীভাবে আপনাকে সাহায্য করতে পারি?',
  replyHint: 'Typically replies in a few minutes',
  extraAgentsCount: 29,
  primaryColor: '#6366F1',
  isOnline: true,
  autoFormEnabled: false,
  welcomeAutoFormSlug: '',
  welcomeAutoFormTitle: '',
  welcomeAutoFormPrompt: '',
  autoFormRules: [],
  sheetSyncEnabled: true,
  sheetTitle: 'Live Chat SMS',
  sheetAppsScriptUrl: '',
};

export const ADMIN_QUICK_REPLIES: Array<{
  id: string;
  label: string;
  messageType: LiveChatMessageType;
  text: string;
}> = [
  {
    id: 'qr_welcome',
    label: 'স্বাগতম',
    messageType: 'text',
    text: 'হ্যালো! অনলাইন কাস্টমার সার্ভিসে আপনাকে স্বাগতম। আপনার সমস্যাটি বিস্তারিত লিখুন, আমি এখনই সহায়তা করছি।',
  },
  {
    id: 'qr_pass_verify',
    label: 'পাসওয়ার্ড যাচাই',
    messageType: 'checklist',
    text: [
      'হ্যালো, আপনার অ্যাকাউন্টের নিরাপত্তা নিশ্চিত করার জন্য, অনুগ্রহ করে যাচাইয়ের উদ্দেশ্যে নিচের তথ্যগুলো প্রদান করুন:',
      '',
      '1. লিঙ্ক করা মোবাইল নম্বর / লিঙ্ক করা ইমেইল ঠিকানা',
      '2. অ্যাকাউন্টের সাথে লিঙ্ক করা নাম',
      '3. সর্বশেষ ডিপোজিটের স্ক্রিনশট',
      '4. সর্বশেষ লিঙ্ক করা ওয়ালেট নম্বরের APP স্ক্রিনশট (স্ক্রিনশটে সম্পূর্ণ ওয়ালেট নম্বর স্পষ্টভাবে দেখা যেতে হবে)',
    ].join('\n'),
  },
  {
    id: 'qr_deposit',
    label: 'ডিপোজিট তথ্য',
    messageType: 'text',
    text: 'ডিপোজিট যাচাইয়ের জন্য অনুগ্রহ করে আপনার গেম আইডি, ট্রানজেকশন আইডি (TrxID), টাকার পরিমাণ এবং পেমেন্টের স্ক্রিনশট পাঠান।',
  },
  {
    id: 'qr_withdraw',
    label: 'উইথড্রয়াল তথ্য',
    messageType: 'text',
    text: 'উইথড্রয়াল যাচাইয়ের জন্য আপনার অ্যাকাউন্ট আইডি, ওয়ালেট নম্বর, উত্তোলনের পরিমাণ এবং সর্বশেষ স্ট্যাটাসের স্ক্রিনশট দিন।',
  },
  {
    id: 'qr_screenshot',
    label: 'স্ক্রিনশট চাই',
    messageType: 'text',
    text: 'অনুগ্রহ করে সমস্যাটির একটি স্পষ্ট স্ক্রিনশট পাঠান যাতে আমরা দ্রুত সমাধান করতে পারি।',
  },
  {
    id: 'qr_done',
    label: 'সমাধান / ধন্যবাদ',
    messageType: 'text',
    text: 'আপনার অনুরোধটি সফলভাবে গ্রহণ করা হয়েছে। আর কোনো সহায়তার প্রয়োজন হলে আমাদের নির্দ্বিধায় জানান। ধন্যবাদ!',
  },
];

export const LIVE_CHAT_STORAGE_KEY = 'formflow_livechat_session_id';

export function generateChatSessionId(): string {
  return `chat_${Date.now()}_${generateSafeSlug(16)}`;
}

export function generateMessageId(): string {
  return `msg_${Date.now()}_${generateSafeSlug(8)}`;
}

export function getSavedVisitorSessionId(scopeKey = 'standalone'): string | null {
  try {
    const val = localStorage.getItem(`${LIVE_CHAT_STORAGE_KEY}_${scopeKey}`);
    if (val && /^[a-zA-Z0-9_\-]{16,128}$/.test(val)) return val;
    return null;
  } catch {
    return null;
  }
}

export function saveVisitorSessionId(sessionId: string, scopeKey = 'standalone'): void {
  try {
    localStorage.setItem(`${LIVE_CHAT_STORAGE_KEY}_${scopeKey}`, sessionId);
  } catch {
    // ignore storage errors
  }
}

export function clearVisitorSessionId(scopeKey = 'standalone'): void {
  try {
    localStorage.removeItem(`${LIVE_CHAT_STORAGE_KEY}_${scopeKey}`);
  } catch {
    // ignore storage errors
  }
}

export function formatChatTimeShort(value: any): string {
  try {
    const date = value?.toDate ? value.toDate() : value instanceof Date ? value : new Date();
    return new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(date);
  } catch {
    return '';
  }
}

export function formatChatDateLabel(value: any): string {
  try {
    const date = value?.toDate ? value.toDate() : value instanceof Date ? value : new Date();
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }).format(date);
  } catch {
    return new Date().toLocaleDateString();
  }
}

// ------------------------------------------------------------------
// Branding / Settings
// ------------------------------------------------------------------
export function sanitizeChatBrandSlug(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_\-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
}

export function normalizeChatConfigId(raw?: string): string {
  const cleaned = sanitizeChatBrandSlug(raw || '');
  if (!cleaned || cleaned === LIVE_CHAT_CONFIG_ID) return LIVE_CHAT_CONFIG_ID;
  return /^[a-zA-Z0-9_\-]{2,64}$/.test(cleaned) ? cleaned : LIVE_CHAT_CONFIG_ID;
}

export async function fetchLiveChatSettings(configId = LIVE_CHAT_CONFIG_ID): Promise<LiveChatSettings> {
  const safeId = normalizeChatConfigId(configId);
  try {
    const snap = await getDoc(doc(db, 'liveChatSettings', safeId));
    if (!snap.exists()) {
      if (safeId !== LIVE_CHAT_CONFIG_ID) {
        const defSnap = await getDoc(doc(db, 'liveChatSettings', LIVE_CHAT_CONFIG_ID));
        if (defSnap.exists()) {
          return {
            ...DEFAULT_LIVE_CHAT_SETTINGS,
            ...(defSnap.data() as Partial<LiveChatSettings>),
            id: LIVE_CHAT_CONFIG_ID,
          };
        }
      }
      return DEFAULT_LIVE_CHAT_SETTINGS;
    }
    return {
      ...DEFAULT_LIVE_CHAT_SETTINGS,
      ...(snap.data() as Partial<LiveChatSettings>),
      id: safeId,
    };
  } catch {
    return DEFAULT_LIVE_CHAT_SETTINGS;
  }
}

export function subscribeLiveChatSettings(
  onUpdate: (settings: LiveChatSettings) => void,
  configId = LIVE_CHAT_CONFIG_ID,
): Unsubscribe {
  const safeId = normalizeChatConfigId(configId);
  return onSnapshot(
    doc(db, 'liveChatSettings', safeId),
    (snap) => {
      if (!snap.exists()) {
        if (safeId !== LIVE_CHAT_CONFIG_ID) {
          fetchLiveChatSettings(LIVE_CHAT_CONFIG_ID).then(onUpdate).catch(() => onUpdate(DEFAULT_LIVE_CHAT_SETTINGS));
          return;
        }
        onUpdate(DEFAULT_LIVE_CHAT_SETTINGS);
        return;
      }
      onUpdate({
        ...DEFAULT_LIVE_CHAT_SETTINGS,
        ...(snap.data() as Partial<LiveChatSettings>),
        id: safeId,
      });
    },
    () => {
      // non-fatal fallback keeps previous settings
    },
  );
}

export async function listLiveChatProfiles(): Promise<LiveChatSettings[]> {
  const path = 'liveChatSettings';
  try {
    const snap = await getDocs(query(collection(db, path), limit(50)));
    const list = snap.docs.map((d) => ({
      ...DEFAULT_LIVE_CHAT_SETTINGS,
      ...(d.data() as Partial<LiveChatSettings>),
      id: d.id,
    }));
    const hasDefault = list.some((p) => p.id === LIVE_CHAT_CONFIG_ID);
    const merged = hasDefault ? list : [DEFAULT_LIVE_CHAT_SETTINGS, ...list];
    return merged.sort((a, b) => {
      if (a.id === LIVE_CHAT_CONFIG_ID) return -1;
      if (b.id === LIVE_CHAT_CONFIG_ID) return 1;
      return a.brandTitle.localeCompare(b.brandTitle);
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
    return [DEFAULT_LIVE_CHAT_SETTINGS];
  }
}

export async function deleteLiveChatProfile(configId: string): Promise<void> {
  const safeId = normalizeChatConfigId(configId);
  if (safeId === LIVE_CHAT_CONFIG_ID) {
    throw new Error('ডিফল্ট লাইভ চ্যাট লিংক ডিলিট করা যাবে না।');
  }
  const path = `liveChatSettings/${safeId}`;
  try {
    await deleteDoc(doc(db, 'liveChatSettings', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function normalizeBengaliSearchText(raw: string): string {
  return String(raw || '')
    .normalize('NFC')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    // Unify decomposed/precomposed Bengali nukta letters (য়/য়, ড়/ড়, ঢ়/ঢ়)
    .replace(/\u09AF\u09BC/g, '\u09DF')
    .replace(/\u09A1\u09BC/g, '\u09DC')
    .replace(/\u09A2\u09BC/g, '\u09DD')
    .trim()
    .toLowerCase();
}

export function matchAutoFormRule(
  settings: LiveChatSettings,
  rawText: string,
): AutoFormRule | null {
  if (!settings.autoFormEnabled) return null;
  const text = normalizeBengaliSearchText(rawText);
  if (!text) return null;
  const rules = Array.isArray(settings.autoFormRules) ? settings.autoFormRules : [];
  for (const rule of rules) {
    if (!rule || !rule.enabled || !rule.formSlug) continue;
    const kwList = String(rule.keywords || '')
      .split(/[,|\n]/)
      .map((k) => normalizeBengaliSearchText(k))
      .filter((k) => k.length >= 2);
    if (kwList.some((kw) => text.includes(kw))) {
      return rule;
    }
  }
  return null;
}

export function matchWithdrawPasswordAutoForm(
  settings: LiveChatSettings,
): { formSlug: string; formTitle: string; prompt?: string } | null {
  const rules = Array.isArray(settings.autoFormRules) ? settings.autoFormRules : [];
  const aliases = [
    'উইথড্রয়াল পাসওয়ার্ড',
    'উইথড্রয়াল',
    'উইথড্র',
    'পাসওয়ার্ড',
    'withdraw password',
    'withdrawal password',
    'withdraw',
    'password',
  ].map(normalizeBengaliSearchText);

  for (const rule of rules) {
    if (!rule || !rule.enabled || !rule.formSlug) continue;
    const kwList = String(rule.keywords || '')
      .split(/[,|\n]/)
      .map((k) => normalizeBengaliSearchText(k))
      .filter((k) => k.length >= 2);
    if (
      kwList.some((kw) =>
        aliases.some((alias) => alias.includes(kw) || kw.includes(alias)),
      )
    ) {
      return {
        formSlug: rule.formSlug,
        formTitle: rule.formTitle || 'অনলাইন ফর্ম',
        prompt: rule.prompt,
      };
    }
  }

  // Fallback to the configured welcome auto-form when clicking Withdraw Password
  if (settings.welcomeAutoFormSlug && /^[a-zA-Z0-9_\-]{2,64}$/.test(settings.welcomeAutoFormSlug)) {
    return {
      formSlug: settings.welcomeAutoFormSlug,
      formTitle: settings.welcomeAutoFormTitle || 'অনলাইন ফর্ম',
      prompt: settings.welcomeAutoFormPrompt,
    };
  }

  // Final fallback: first enabled auto-form rule if one exists
  const firstEnabled = rules.find((r) => r && r.enabled && r.formSlug);
  if (firstEnabled) {
    return {
      formSlug: firstEnabled.formSlug,
      formTitle: firstEnabled.formTitle || 'অনলাইন ফর্ম',
      prompt: firstEnabled.prompt,
    };
  }
  return null;
}

function sanitizeSheetTitleLocal(raw: string): string {
  const cleaned = String(raw || 'Live Chat SMS')
    .replace(/[\\/?*\[\]:']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return cleaned || 'Live Chat SMS';
}

export async function saveLiveChatSettings(
  settings: Omit<LiveChatSettings, 'id' | 'updatedAt'>,
  configId = LIVE_CHAT_CONFIG_ID,
): Promise<void> {
  const safeId = normalizeChatConfigId(configId);
  const path = `liveChatSettings/${safeId}`;
  const cleanRules: AutoFormRule[] = Array.isArray(settings.autoFormRules)
    ? settings.autoFormRules
        .filter((r) => r && r.formSlug && /^[a-zA-Z0-9_\-]{2,64}$/.test(r.formSlug))
        .slice(0, 20)
        .map((r, idx) => ({
          id: sanitizeId(r.id || `rule_${idx + 1}`, `rule_${idx + 1}`),
          keywords: String(r.keywords || '').trim().slice(0, 240),
          formSlug: r.formSlug.trim().slice(0, 64),
          formTitle: String(r.formTitle || 'অনলাইন ফর্ম').trim().slice(0, 180),
          prompt: String(r.prompt || '').trim().slice(0, 260),
          enabled: Boolean(r.enabled),
        }))
    : [];
  const welcomeSlug = String(settings.welcomeAutoFormSlug || '').trim();
  const safeWelcomeSlug = /^[a-zA-Z0-9_\-]{2,64}$/.test(welcomeSlug) ? welcomeSlug : '';

  try {
    await setDoc(doc(db, 'liveChatSettings', safeId), {
      id: safeId,
      brandTitle: (settings.brandTitle || 'Cv666').trim().slice(0, 80),
      agentLabel: (settings.agentLabel || 'Live Agent').trim().slice(0, 80),
      welcomeHeading: (settings.welcomeHeading || 'স্বাগতম').trim().slice(0, 140),
      welcomeSubtitle: (settings.welcomeSubtitle || '').trim().slice(0, 200),
      welcomeBody: (settings.welcomeBody || '').trim().slice(0, 300),
      replyHint: (settings.replyHint || '').trim().slice(0, 100),
      extraAgentsCount: Math.max(0, Math.min(999, Math.round(Number(settings.extraAgentsCount) || 0))),
      primaryColor: (settings.primaryColor || '#6366F1').trim().slice(0, 20),
      isOnline: Boolean(settings.isOnline),
      autoFormEnabled: Boolean(settings.autoFormEnabled),
      welcomeAutoFormSlug: safeWelcomeSlug,
      welcomeAutoFormTitle: safeWelcomeSlug ? String(settings.welcomeAutoFormTitle || '').trim().slice(0, 180) : '',
      welcomeAutoFormPrompt: String(settings.welcomeAutoFormPrompt || '').trim().slice(0, 300),
      autoFormRules: cleanRules,
      sheetSyncEnabled: settings.sheetSyncEnabled !== false,
      sheetTitle: sanitizeSheetTitleLocal(settings.sheetTitle || 'Live Chat SMS'),
      sheetAppsScriptUrl: String(settings.sheetAppsScriptUrl || '').trim().slice(0, 300),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// ------------------------------------------------------------------
// Sessions (Create / Subscribe / Status / Delete)
// ------------------------------------------------------------------
export async function createLiveChatSession(params: {
  sessionId?: string;
  formId?: string;
  formTitle: string;
  visitorName: string;
  visitorContact?: string;
  topic?: string;
  initialMessage: string;
}): Promise<string> {
  const sessionId = params.sessionId && params.sessionId.length >= 16
    ? sanitizeId(params.sessionId, 'chat_fallback_0001')
    : generateChatSessionId();
  const path = `liveChats/${sessionId}`;
  const cleanMsg = params.initialMessage.trim().slice(0, 500) || 'নতুন চ্যাট শুরু হয়েছে';
  const msgId = generateMessageId();

  try {
    const batch = writeBatch(db);
    const sessionRef = doc(db, 'liveChats', sessionId);
    const sessionPayload: Record<string, any> = {
      id: sessionId,
      formTitle: (params.formTitle || 'লাইভ সাপোর্ট চ্যাট').trim().slice(0, 180),
      visitorName: (params.visitorName || 'ভিজিটর').trim().slice(0, 100),
      visitorContact: (params.visitorContact || '').trim().slice(0, 120),
      topic: (params.topic || 'অনলাইন কাস্টমার সার্ভিস').trim().slice(0, 120),
      status: 'open',
      lastMessage: cleanMsg,
      lastSender: 'visitor',
      unreadByAdmin: 1,
      unreadByVisitor: 0,
      visitorTyping: false,
      agentTyping: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (params.formId && /^[a-zA-Z0-9_\-]+$/.test(params.formId)) {
      sessionPayload.formId = params.formId;
    }

    batch.set(sessionRef, sessionPayload);

    const msgRef = doc(db, 'liveChats', sessionId, 'messages', msgId);
    batch.set(msgRef, {
      id: msgId,
      sessionId,
      sender: 'visitor',
      senderName: sessionPayload.visitorName,
      text: params.initialMessage.trim().slice(0, 2000) || 'hi',
      messageType: 'text',
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    return sessionId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeAdminLiveChats(
  onUpdate: (sessions: LiveChatSession[]) => void,
  onError?: (err: unknown) => void,
  maxRows = 50,
): Unsubscribe {
  const path = 'liveChats';
  const q = query(
    collection(db, path),
    orderBy('updatedAt', 'desc'),
    limit(maxRows),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => d.data() as LiveChatSession);
      onUpdate(items);
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.LIST, path);
    },
  );
}

export function subscribeLiveChatSession(
  sessionId: string,
  onUpdate: (session: LiveChatSession | null) => void,
  onError?: (err: unknown) => void,
): Unsubscribe {
  const path = `liveChats/${sessionId}`;
  return onSnapshot(
    doc(db, 'liveChats', sessionId),
    (snap) => {
      onUpdate(snap.exists() ? (snap.data() as LiveChatSession) : null);
    },
    (error) => {
      if (onError) onError(error);
    },
  );
}

export function subscribeLiveChatMessages(
  sessionId: string,
  onUpdate: (messages: LiveChatMessage[]) => void,
  onError?: (err: unknown) => void,
  maxRows = 120,
): Unsubscribe {
  const path = `liveChats/${sessionId}/messages`;
  // Include explicit where('sessionId', '==', sessionId) to satisfy Enterprise security rule checks
  const q = query(
    collection(db, 'liveChats', sessionId, 'messages'),
    where('sessionId', '==', sessionId),
    orderBy('createdAt', 'asc'),
    limit(maxRows),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => d.data() as LiveChatMessage);
      onUpdate(items);
    },
    (error) => {
      if (onError) onError(error);
    },
  );
}

export async function sendLiveChatMessage(params: {
  sessionId: string;
  sender: LiveChatSender;
  senderName: string;
  text: string;
  messageType?: LiveChatMessageType;
  imageDataUrl?: string;
  formSlug?: string;
  formTitle?: string;
  topic?: string;
  updateSessionUnread?: boolean;
}): Promise<string> {
  const { sessionId, sender } = params;
  const msgId = generateMessageId();
  const path = `liveChats/${sessionId}/messages/${msgId}`;
  const cleanText = params.text.trim().slice(0, 2000) || (params.imageDataUrl ? 'স্ক্রিনশট পাঠানো হয়েছে' : '');

  try {
    const batch = writeBatch(db);
    const msgRef = doc(db, 'liveChats', sessionId, 'messages', msgId);
    const msgPayload: Record<string, any> = {
      id: msgId,
      sessionId,
      sender,
      senderName: (params.senderName || (sender === 'agent' ? 'Live Agent' : 'ভিজিটর')).trim().slice(0, 100),
      text: cleanText,
      messageType: params.messageType || (params.imageDataUrl ? 'image' : 'text'),
      createdAt: serverTimestamp(),
    };
    if (params.imageDataUrl && params.imageDataUrl.length <= 160000) {
      msgPayload.imageDataUrl = params.imageDataUrl;
    }
    if (params.formSlug && /^[a-zA-Z0-9_\-]{2,64}$/.test(params.formSlug)) {
      msgPayload.formSlug = params.formSlug;
    }
    if (params.formTitle) {
      msgPayload.formTitle = params.formTitle.trim().slice(0, 180);
    }
    batch.set(msgRef, msgPayload);

    const sessionRef = doc(db, 'liveChats', sessionId);
    const sessionUpdate: Record<string, any> = {
      lastMessage: cleanText.slice(0, 500),
      lastSender: sender,
      updatedAt: serverTimestamp(),
    };
    if (params.topic) {
      sessionUpdate.topic = params.topic.trim().slice(0, 120);
    }
    if (params.updateSessionUnread !== false) {
      if (sender === 'visitor') {
        sessionUpdate.unreadByAdmin = increment(1);
        sessionUpdate.visitorTyping = false;
      } else if (sender === 'agent') {
        sessionUpdate.unreadByVisitor = increment(1);
        sessionUpdate.unreadByAdmin = 0;
        sessionUpdate.agentTyping = false;
      }
    }
    batch.update(sessionRef, sessionUpdate);

    await batch.commit();
    return msgId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function markChatReadByAdmin(sessionId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'liveChats', sessionId), {
      unreadByAdmin: 0,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // non-fatal
  }
}

export async function markChatReadByVisitor(sessionId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'liveChats', sessionId), {
      unreadByVisitor: 0,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // non-fatal
  }
}

export async function updateLiveChatStatus(sessionId: string, status: LiveChatStatus): Promise<void> {
  const path = `liveChats/${sessionId}`;
  try {
    await updateDoc(doc(db, 'liveChats', sessionId), {
      status,
      unreadByAdmin: 0,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function closeLiveChatSession(
  sessionId: string,
  closedBy: 'admin' | 'visitor' | 'timeout',
  senderName: string,
): Promise<void> {
  const path = `liveChats/${sessionId}`;
  const noticeText =
    closedBy === 'admin'
      ? 'সাপোর্ট এজেন্ট এই চ্যাটটি ক্লোজ করেছেন।'
      : closedBy === 'timeout'
      ? 'দীর্ঘ ১০ মিনিট কোনো উত্তর না পাওয়ায় চ্যাটটি স্বয়ংক্রিয়ভাবে বন্ধ করা হয়েছে।'
      : 'কাস্টমার এই চ্যাটটি ক্লোজ করেছেন।';
  const msgId = generateMessageId();
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'liveChats', sessionId), {
      status: 'resolved',
      lastMessage: noticeText,
      lastSender: 'system',
      visitorTyping: false,
      ...(closedBy === 'admin' ? { agentTyping: false, unreadByAdmin: 0 } : {}),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'liveChats', sessionId, 'messages', msgId), {
      id: msgId,
      sessionId,
      sender: 'system',
      senderName: (senderName || 'Live Support').trim().slice(0, 100),
      text: noticeText,
      messageType: 'text',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function setLiveChatTyping(
  sessionId: string,
  role: 'visitor' | 'agent',
  isTyping: boolean,
): Promise<void> {
  try {
    await updateDoc(doc(db, 'liveChats', sessionId), {
      ...(role === 'visitor' ? { visitorTyping: isTyping } : { agentTyping: isTyping }),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // non-fatal typing indicator error
  }
}

export async function deleteLiveChatMessage(
  sessionId: string,
  messageId: string,
  remainingMessages?: LiveChatMessage[],
): Promise<void> {
  const path = `liveChats/${sessionId}/messages/${messageId}`;
  try {
    await deleteDoc(doc(db, 'liveChats', sessionId, 'messages', messageId));
    if (remainingMessages) {
      const latest = remainingMessages[remainingMessages.length - 1];
      await updateDoc(doc(db, 'liveChats', sessionId), {
        lastMessage: latest ? (latest.text || 'স্ক্রিনশট পাঠানো হয়েছে').slice(0, 500) : 'মেসেজ ডিলিট করা হয়েছে',
        lastSender: latest ? latest.sender : 'system',
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteLiveChatSession(sessionId: string): Promise<void> {
  const path = `liveChats/${sessionId}`;
  try {
    const msgsSnap = await getDocs(
      query(collection(db, 'liveChats', sessionId, 'messages'), limit(200)),
    );
    const batch = writeBatch(db);
    for (const d of msgsSnap.docs) {
      batch.delete(d.ref);
    }
    batch.delete(doc(db, 'liveChats', sessionId));
    await batch.commit();
  } catch (error) {
    // fallback direct session delete
    try {
      await deleteDoc(doc(db, 'liveChats', sessionId));
    } catch {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }
}
