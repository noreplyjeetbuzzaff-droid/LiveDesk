import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FileSpreadsheet,
  FileText,
  LayoutDashboard,
  LayoutTemplate,
  LogOut,
  Menu,
  MessageCircle,
  Moon,
  Plus,
  RefreshCw,
  Settings,
  ShoppingBag,
  Sun,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { AdminLiveChatView } from './components/AdminLiveChatView';
import { ConfirmDialog } from './components/ConfirmDialog';
import { FormBuilderView } from './components/FormBuilderView';
import { FormsListView } from './components/FormsListView';
import { LiveChatWidgetView } from './components/LiveChatWidgetView';
import { OrdersView } from './components/OrdersView';
import { OverviewView } from './components/OverviewView';
import { PublicFormView } from './components/PublicFormView';
import { PublicPortalView } from './components/PublicPortalView';
import { SettingsView } from './components/SettingsView';
import { ShareModal } from './components/ShareModal';
import { SheetsManagerView } from './components/SheetsManagerView';
import { SignedOutScreen } from './components/SignedOutScreen';
import { TemplatesView } from './components/TemplatesView';
import {
  addFormWorksheet,
  callAppsScript,
  createFormSpreadsheet,
  DEFAULT_SPREADSHEET_ID,
  DEFAULT_SPREADSHEET_URL,
  fetchSpreadsheetMetadata,
  resolveAppsScriptUrl,
  syncLiveChatSheetConfigToServer,
  syncSheetHeaders,
  syncSubmissionsBatchToSheet,
  syncTelegramConfigsBulkToServer,
  syncTelegramPublicFormsToServer,
  updateSheetRowStatus,
} from './lib/api';
import {
  consumeRedirectAuthResult,
  formatAuthErrorBn,
  getAccessToken,
  googleSignIn,
  googleSignInRedirect,
  initAuth,
  isInIframe,
  isPrimaryAdmin,
  logout,
  testConnection,
} from './lib/firebase';
import {
  buildSafeOrderDisplayData,
  createOrSaveForm,
  deleteExistingForm,
  deleteOrder,
  deleteOrderTrackingDoc,
  duplicateExistingForm,
  ensureAdminRecord,
  fetchAllForms,
  fetchAllOrdersAcrossForms,
  fetchAppSettings,
  fetchFormTelegramConfig,
  markSubmissionsSynced,
  saveAppSettings,
  syncOrderTrackingDoc,
  toggleFormFlags,
  updateFormSheetConfig,
  updateOrderData,
  updateOrderStatus,
} from './lib/firestoreService';
import type { FormTemplate } from './lib/templates';
import { fetchLiveChatSettings, subscribeAdminLiveChats } from './lib/liveChatService';
import { generateSafeSlug } from './lib/validation';
import type {
  AdminNavSection,
  AppSettings,
  DynamicForm,
  FormSubmission,
  SubmissionStatus,
} from './types/form';

function parsePublicSlugFromLocation(): string | null {
  const pathMatch = window.location.pathname.match(/^\/form\/([a-zA-Z0-9_\-]+)\/?$/);
  if (pathMatch) return pathMatch[1];
  const hashMatch = window.location.hash.match(/^#\/?form\/([a-zA-Z0-9_\-]+)\/?$/);
  if (hashMatch) return hashMatch[1];
  const params = new URLSearchParams(window.location.search);
  const qForm = params.get('form');
  if (qForm && /^[a-zA-Z0-9_\-]+$/.test(qForm)) return qForm;
  return null;
}

function isAdminRouteFromLocation(): boolean {
  const path = window.location.pathname.replace(/\/+$/, '');
  const hash = window.location.hash.replace(/\/+$/, '').replace(/^#\/?/, '/');
  return path === '/admin24' || path.endsWith('/admin24') || hash === '/admin24';
}

function parseLiveChatBrandFromLocation(): string | null {
  const pathMatch = window.location.pathname.match(/^\/live-chat\/([a-zA-Z0-9_\-]+)\/?$/);
  if (pathMatch) return pathMatch[1].toLowerCase();
  const hashMatch = window.location.hash.match(/^#\/?live-chat\/([a-zA-Z0-9_\-]+)\/?$/);
  if (hashMatch) return hashMatch[1].toLowerCase();
  const params = new URLSearchParams(window.location.search);
  const qBrand = params.get('brand');
  if (qBrand && /^[a-zA-Z0-9_\-]{2,64}$/.test(qBrand)) return qBrand.toLowerCase();
  return null;
}

function isLiveChatRouteFromLocation(): boolean {
  const path = window.location.pathname.replace(/\/+$/, '');
  const hash = window.location.hash.replace(/\/+$/, '').replace(/^#\/?/, '/');
  const params = new URLSearchParams(window.location.search);
  return (
    path === '/live-chat' ||
    path.endsWith('/live-chat') ||
    path.includes('/live-chat/') ||
    hash === '/live-chat' ||
    hash.startsWith('/live-chat/') ||
    params.get('chat') === '1'
  );
}

const NAV_ITEMS: Array<{
  id: AdminNavSection;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'overview', label: 'ওভারভিউ', icon: LayoutDashboard },
  { id: 'forms', label: 'সকল ফর্ম', icon: FileText },
  { id: 'orders', label: 'অর্ডার সমূহ', icon: ShoppingBag },
  { id: 'livechat', label: 'লাইভ চ্যাট', icon: MessageCircle },
  { id: 'templates', label: 'টেমপ্লেট', icon: LayoutTemplate },
  { id: 'sheets', label: 'Google Sheets', icon: FileSpreadsheet },
  { id: 'settings', label: 'সেটিংস', icon: Settings },
];

const ADMIN_IDLE_TIMEOUT_MS = 20 * 60 * 1000;
const ADMIN_IDLE_WARN_MS = 2 * 60 * 1000;
const ADMIN_LAST_ACTIVE_KEY = 'formflow_admin_last_active';

function formatCountdownMmSs(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

function readAdminLastActive(): number | null {
  try {
    const raw = localStorage.getItem(ADMIN_LAST_ACTIVE_KEY);
    if (!raw) return null;
    const num = Number(raw);
    return Number.isFinite(num) && num > 0 ? num : null;
  } catch {
    return null;
  }
}

function writeAdminLastActive(ts: number): void {
  try {
    localStorage.setItem(ADMIN_LAST_ACTIVE_KEY, String(ts));
  } catch {
    // ignore storage errors
  }
}

function clearAdminLastActive(): void {
  try {
    localStorage.removeItem(ADMIN_LAST_ACTIVE_KEY);
  } catch {
    // ignore storage errors
  }
}

export default function App() {
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('formflow_theme') === 'dark';
    } catch {
      return false;
    }
  });
  const [publicSlug, setPublicSlug] = useState<string | null>(() => parsePublicSlugFromLocation());
  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(() => isAdminRouteFromLocation());
  const [isLiveChatRoute, setIsLiveChatRoute] = useState<boolean>(() => isLiveChatRouteFromLocation());
  const [liveChatBrand, setLiveChatBrand] = useState<string | null>(() => parseLiveChatBrandFromLocation());
  const [liveChatUnread, setLiveChatUnread] = useState<number>(0);

  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [hasGoogleToken, setHasGoogleToken] = useState(false);
  const [isAdminUser, setIsAdminUser] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [showRedirectOption, setShowRedirectOption] = useState<boolean>(false);
  const [sessionRemainingSec, setSessionRemainingSec] = useState<number | null>(null);
  const lastActiveRef = useRef<number>(Date.now());
  const lastActiveWriteRef = useRef<number>(0);
  const autoLoggingOutRef = useRef<boolean>(false);

  const [nav, setNav] = useState<AdminNavSection>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [forms, setForms] = useState<DynamicForm[]>([]);
  const [orders, setOrders] = useState<FormSubmission[]>([]);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [dataLoading, setDataLoading] = useState(false);
  const [ordersAutoRefresh, setOrdersAutoRefresh] = useState(true);
  const [autoRefreshCountdown, setAutoRefreshCountdown] = useState(5);
  const [ordersRefreshing, setOrdersRefreshing] = useState(false);
  const isRefreshingOrdersRef = useRef(false);
  const formsRef = useRef<DynamicForm[]>([]);
  const [savingForm, setSavingForm] = useState(false);
  const [syncingSheets, setSyncingSheets] = useState(false);

  useEffect(() => {
    formsRef.current = forms;
  }, [forms]);

  const [builderForm, setBuilderForm] = useState<{ form: DynamicForm; isNew: boolean; prevSlug?: string } | null>(null);
  const [ordersInitialForm, setOrdersInitialForm] = useState<string>('all');
  const [shareForm, setShareForm] = useState<DynamicForm | null>(null);

  const [toast, setToast] = useState<{ message: string; tone: 'success' | 'error' | 'info' } | null>(null);
  const [confirmState, setConfirmState] = useState<{
    open: boolean;
    title: string;
    description: string;
    confirmLabel: string;
    destructive: boolean;
    loading: boolean;
    action: () => Promise<void>;
  } | null>(null);

  const notify = useCallback(
    (message: string, tone: 'success' | 'error' | 'info' = 'info') => {
      setToast({ message, tone });
    },
    [],
  );

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Sync Tailwind v4 `.dark` class
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem('formflow_theme', darkMode ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [darkMode]);

  // Sync browser navigation (pathname + hash fallback)
  useEffect(() => {
    const syncRoute = () => {
      setPublicSlug(parsePublicSlugFromLocation());
      setIsAdminRoute(isAdminRouteFromLocation());
      setIsLiveChatRoute(isLiveChatRouteFromLocation());
      setLiveChatBrand(parseLiveChatBrandFromLocation());
    };
    window.addEventListener('popstate', syncRoute);
    window.addEventListener('hashchange', syncRoute);
    return () => {
      window.removeEventListener('popstate', syncRoute);
      window.removeEventListener('hashchange', syncRoute);
    };
  }, []);

  const navigateToPublicForm = (slug: string) => {
    window.history.pushState({}, '', `/form/${slug}`);
    setPublicSlug(slug);
    setIsAdminRoute(false);
    setIsLiveChatRoute(false);
  };

  const navigateToLiveChat = (brandSlug?: string) => {
    const clean = brandSlug && brandSlug !== 'default' ? brandSlug.trim().toLowerCase() : '';
    const targetUrl = clean ? `/live-chat?brand=${encodeURIComponent(clean)}` : '/live-chat';
    window.history.pushState({}, '', targetUrl);
    setLiveChatBrand(clean || null);
    setIsLiveChatRoute(true);
    setPublicSlug(null);
    setIsAdminRoute(false);
  };

  // Boot Firestore connectivity check
  useEffect(() => {
    testConnection();
  }, []);

  const loadWorkspaceData = useCallback(async () => {
    setDataLoading(true);
    try {
      const [loadedForms, loadedSettings] = await Promise.all([
        fetchAllForms(100),
        fetchAppSettings().catch(() => null),
      ]);
      setForms(loadedForms);
      setSettings(loadedSettings);
      // Sync active public forms so Telegram inline buttons & /send commands work immediately
      const activePublic = loadedForms
        .filter((f) => f.isActive && f.isPublic && f.slug)
        .slice(0, 20)
        .map((f) => ({ slug: f.slug, title: f.title || f.name || f.slug }));
      syncTelegramPublicFormsToServer(activePublic).catch(() => {});
      fetchLiveChatSettings()
        .then((lc) =>
          syncLiveChatSheetConfigToServer({
            enabled: lc.sheetSyncEnabled !== false,
            sheetTitle: lc.sheetTitle || 'Live Chat SMS',
            appsScriptUrl: lc.sheetAppsScriptUrl || loadedSettings?.appsScriptUrl || '',
          }),
        )
        .catch(() => {});
      if (loadedForms.length > 0) {
        const loadedOrders = await fetchAllOrdersAcrossForms(loadedForms, 80);
        setOrders(loadedOrders);
        // Non-blocking sync of every form's + live chat's saved Telegram setup so notifications fire reliably after server restarts
        Promise.allSettled([
          ...loadedForms.map(async (f) => {
            const cfg = await fetchFormTelegramConfig(f.id);
            return { formId: f.id, ...cfg };
          }),
          fetchFormTelegramConfig('livechat_alerts').then((cfg) => ({
            formId: 'livechat_alerts',
            ...cfg,
          })),
        ])
          .then((results) => {
            const validConfigs = results
              .filter(
                (
                  r,
                ): r is PromiseFulfilledResult<{
                  formId: string;
                  enabled: boolean;
                  botToken: string;
                  chatId: string;
                }> => r.status === 'fulfilled',
              )
              .map((r) => r.value)
              .filter((c) => c.enabled || c.botToken || c.chatId);
            if (validConfigs.length > 0) {
              return syncTelegramConfigsBulkToServer(validConfigs);
            }
            return 0;
          })
          .catch(() => {});
      } else {
        setOrders([]);
        fetchFormTelegramConfig('livechat_alerts')
          .then((cfg) => {
            if (cfg.enabled || cfg.botToken || cfg.chatId) {
              return syncTelegramConfigsBulkToServer([{ formId: 'livechat_alerts', ...cfg }]);
            }
            return 0;
          })
          .catch(() => {});
      }
    } catch (err: any) {
      notify('ডাটা লোড করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।', 'error');
      console.error(err);
    } finally {
      setDataLoading(false);
    }
  }, [notify]);

  const refreshOrdersSilently = useCallback(async () => {
    if (isRefreshingOrdersRef.current) return;
    isRefreshingOrdersRef.current = true;
    setOrdersRefreshing(true);
    try {
      const latestForms = await fetchAllForms(100);
      setForms(latestForms);
      if (latestForms.length > 0) {
        const latestOrders = await fetchAllOrdersAcrossForms(latestForms, 80);
        setOrders(latestOrders);
      }
    } catch (err) {
      console.warn('Admin auto-refresh skipped:', err);
    } finally {
      isRefreshingOrdersRef.current = false;
      setOrdersRefreshing(false);
    }
  }, []);

  // Auto-refresh Admin Panel every 5 seconds with live countdown (paused on builder tab)
  useEffect(() => {
    if (!isAdminRoute || !isAdminUser || !user || !ordersAutoRefresh || nav === 'builder') {
      return;
    }
    let remaining = 5;
    setAutoRefreshCountdown(5);
    const countdownId = window.setInterval(() => {
      if (document.hidden) return;
      remaining -= 1;
      if (remaining <= 0) {
        remaining = 5;
        setAutoRefreshCountdown(5);
        refreshOrdersSilently();
      } else {
        setAutoRefreshCountdown(remaining);
      }
    }, 1000);
    const onVisibilityChange = () => {
      if (!document.hidden) {
        remaining = 5;
        setAutoRefreshCountdown(5);
        refreshOrdersSilently();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.clearInterval(countdownId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [isAdminRoute, isAdminUser, user, nav, ordersAutoRefresh, refreshOrdersSilently]);

  useEffect(() => {
    consumeRedirectAuthResult()
      .then((res) => {
        if (res?.accessToken) {
          setHasGoogleToken(true);
          notify('Google অ্যাকাউন্ট ও Sheets সফলভাবে সংযুক্ত হয়েছে।', 'success');
        }
      })
      .catch((err) => {
        console.error('Redirect Sign-In Error:', err);
        const mapped = formatAuthErrorBn(err);
        setAuthNotice(mapped.message);
        setShowRedirectOption(mapped.canTryRedirect);
      });

    const unsubscribe = initAuth(async (signedInUser, token) => {
      setUser(signedInUser);
      setHasGoogleToken(Boolean(token));
      if (!signedInUser) {
        setIsAdminUser(false);
        setForms([]);
        setOrders([]);
        setSettings(null);
        setIsCheckingAuth(false);
        return;
      }

      if (!isAdminRouteFromLocation()) {
        setIsAdminUser(isPrimaryAdmin(signedInUser));
        setIsCheckingAuth(false);
        return;
      }

      if (isPrimaryAdmin(signedInUser)) {
        setIsAdminUser(true);
        setIsCheckingAuth(false);
        await ensureAdminRecord({
          uid: signedInUser.uid,
          email: signedInUser.email,
          displayName: signedInUser.displayName,
        }).catch(() => false);
        loadWorkspaceData();
      } else {
        const allowed = await ensureAdminRecord({
          uid: signedInUser.uid,
          email: signedInUser.email,
          displayName: signedInUser.displayName,
        }).catch(() => false);
        setIsAdminUser(allowed);
        setIsCheckingAuth(false);
        if (allowed) {
          loadWorkspaceData();
        }
      }
    });
    return unsubscribe;
  }, [loadWorkspaceData]);

  // Keep live chat unread badge fresh even when viewing other admin tabs
  useEffect(() => {
    if (!isAdminRoute || !isAdminUser || !user || nav === 'livechat') return;
    const unsub = subscribeAdminLiveChats(
      (list) => {
        const total = list.reduce((sum, s) => sum + (Number(s.unreadByAdmin) || 0), 0);
        setLiveChatUnread(total);
      },
      () => {
        // ignore silent background badge errors
      },
      30,
    );
    return () => unsub();
  }, [isAdminRoute, isAdminUser, user, nav]);

  const handleGoogleSignIn = async () => {
    setIsSigningIn(true);
    setAuthNotice(null);
    setShowRedirectOption(false);
    try {
      const res = await googleSignIn();
      writeAdminLastActive(Date.now());
      lastActiveRef.current = Date.now();
      autoLoggingOutRef.current = false;
      setSessionRemainingSec(null);
      setUser(res.user);
      setHasGoogleToken(Boolean(res.accessToken));
      if (res.accessToken) {
        notify('Google অ্যাকাউন্ট ও Sheets সফলভাবে সংযুক্ত হয়েছে।', 'success');
      }
    } catch (err) {
      console.error('Google Sign-In Error:', err);
      const mapped = formatAuthErrorBn(err);
      setAuthNotice(mapped.message);
      setShowRedirectOption(mapped.canTryRedirect && !isInIframe());
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleGoogleSignInRedirect = async () => {
    if (isInIframe()) {
      setAuthNotice('প্রিভিউ ফ্রেমের ভেতরে রিডাইরেক্ট লগইন কাজ করে না। অ্যাপটি নতুন ট্যাবে খুলে লগইন করুন।');
      return;
    }
    setIsSigningIn(true);
    setAuthNotice(null);
    try {
      await googleSignInRedirect();
    } catch (err) {
      console.error('Google Redirect Sign-In Error:', err);
      const mapped = formatAuthErrorBn(err);
      setAuthNotice(mapped.message);
      setIsSigningIn(false);
    }
  };

  const handleLogout = useCallback(async (reasonNotice?: string) => {
    clearAdminLastActive();
    setSessionRemainingSec(null);
    await logout();
    setUser(null);
    setHasGoogleToken(false);
    setIsAdminUser(false);
    setBuilderForm(null);
    setNav('overview');
    if (reasonNotice) {
      setAuthNotice(reasonNotice);
    }
  }, []);

  const keepAdminSessionAlive = useCallback(() => {
    const now = Date.now();
    lastActiveRef.current = now;
    lastActiveWriteRef.current = now;
    writeAdminLastActive(now);
    setSessionRemainingSec(null);
  }, []);

  // Auto-logout Admin if inactive for 20 minutes (persisted across reloads & tabs)
  useEffect(() => {
    if (!isAdminRoute || !isAdminUser || !user) {
      setSessionRemainingSec(null);
      return;
    }

    autoLoggingOutRef.current = false;
    const stored = readAdminLastActive();
    if (stored && Date.now() - stored >= ADMIN_IDLE_TIMEOUT_MS) {
      autoLoggingOutRef.current = true;
      handleLogout('নিরাপত্তার কারণে ২০ মিনিট নিষ্ক্রিয় থাকায় আপনাকে স্বয়ংক্রিয়ভাবে লগআউট করা হয়েছে।');
      return;
    }

    const seedTs = stored || Date.now();
    lastActiveRef.current = seedTs;
    if (!stored) writeAdminLastActive(seedTs);

    const recordActivity = () => {
      if (autoLoggingOutRef.current) return;
      const now = Date.now();
      lastActiveRef.current = now;
      setSessionRemainingSec((prev) => (prev !== null ? null : prev));
      if (now - lastActiveWriteRef.current >= 10000) {
        lastActiveWriteRef.current = now;
        writeAdminLastActive(now);
      }
    };

    const checkTimeout = () => {
      if (autoLoggingOutRef.current) return;
      const latestStored = readAdminLastActive();
      const effectiveLast = latestStored
        ? Math.max(lastActiveRef.current, latestStored)
        : lastActiveRef.current;
      const remaining = ADMIN_IDLE_TIMEOUT_MS - (Date.now() - effectiveLast);
      if (remaining <= 0) {
        autoLoggingOutRef.current = true;
        handleLogout('নিরাপত্তার কারণে ২০ মিনিট নিষ্ক্রিয় থাকায় আপনাকে স্বয়ংক্রিয়ভাবে লগআউট করা হয়েছে।');
      } else if (remaining <= ADMIN_IDLE_WARN_MS) {
        setSessionRemainingSec(Math.ceil(remaining / 1000));
      } else {
        setSessionRemainingSec((prev) => (prev !== null ? null : prev));
      }
    };

    const onStorage = (e: StorageEvent) => {
      if (e.key === ADMIN_LAST_ACTIVE_KEY && e.newValue) {
        const parsed = Number(e.newValue);
        if (Number.isFinite(parsed) && parsed > lastActiveRef.current) {
          lastActiveRef.current = parsed;
          setSessionRemainingSec(null);
        }
      }
    };

    const events: Array<keyof WindowEventMap> = [
      'pointerdown',
      'keydown',
      'mousemove',
      'scroll',
      'touchstart',
      'click',
    ];
    for (const ev of events) {
      window.addEventListener(ev, recordActivity, { passive: true });
    }
    window.addEventListener('storage', onStorage);
    document.addEventListener('visibilitychange', checkTimeout);
    const timer = window.setInterval(checkTimeout, 1000);

    return () => {
      for (const ev of events) {
        window.removeEventListener(ev, recordActivity);
      }
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', checkTimeout);
      window.clearInterval(timer);
    };
  }, [isAdminRoute, isAdminUser, user, handleLogout]);

  const orderCountsByForm = useMemo(() => {
    const map: Record<string, number> = {};
    for (const o of orders) {
      map[o.formId] = (map[o.formId] || 0) + 1;
    }
    return map;
  }, [orders]);

  // ------------------------------------------------------------------
  // Form Builder Actions
  // ------------------------------------------------------------------
  const startBlankForm = () => {
    if (!user) return;
    const id = `form_${Date.now().toString(36)}_${generateSafeSlug(4).toLowerCase()}`;
    const slug = generateSafeSlug(8);
    const blank: DynamicForm = {
      id,
      slug,
      name: 'নতুন ফর্ম',
      title: 'নতুন অনলাইন ফর্ম',
      description: 'প্রয়োজনীয় তথ্য দিয়ে নিচের ফর্মটি পূরণ করুন।',
      category: 'সাধারণ',
      isActive: true,
      isPublic: true,
      preventDuplicates: true,
      ownerId: user.uid,
      fields: [],
      design: {
        primaryColor: '#1D6FD8',
        surfaceStyle: 'clean',
        layoutWidth: 'narrow',
        buttonLabel: 'জমা দিন',
        bannerSubtitle: 'Fast Service Portal',
        successMessage: 'তথ্য যাচাই চলছে, অনুগ্রহ করে অপেক্ষা করুন।',
        showProgressBar: false,
        headerStyle: 'portal',
        headerAlign: 'left',
      },
      uidConfig: {
        enabled: true,
        idType: 'order_id',
        prefix: settings?.defaultUidPrefix || 'ORD',
        formatPattern: settings?.defaultUidFormat || '{PREFIX}-{YYYY}-{RAND6}',
        randomLength: 6,
      },
      sheetConfig: {
        connected: false,
        mode: settings?.defaultSheetMode || 'spreadsheet',
        spreadsheetId: '',
        spreadsheetUrl: '',
        sheetTitle: 'Orders',
        syncedColumns: [],
      },
    };
    setBuilderForm({ form: blank, isNew: true });
    setNav('builder');
  };

  const startFromTemplate = (tpl: FormTemplate) => {
    if (!user) return;
    const id = `form_${Date.now().toString(36)}_${generateSafeSlug(4).toLowerCase()}`;
    const slug = generateSafeSlug(8);
    const draft: DynamicForm = {
      id,
      slug,
      name: tpl.name,
      title: tpl.name,
      description: tpl.description,
      category: tpl.category,
      isActive: true,
      isPublic: true,
      preventDuplicates: true,
      ownerId: user.uid,
      fields: JSON.parse(JSON.stringify(tpl.fields)),
      design: {
        primaryColor: tpl.primaryColor || '#1D6FD8',
        surfaceStyle: 'clean',
        layoutWidth: 'narrow',
        buttonLabel: tpl.buttonLabel,
        bannerSubtitle: tpl.bannerSubtitle,
        successMessage: tpl.successMessage,
        showProgressBar: false,
        headerStyle: tpl.headerStyle || 'portal',
        headerAlign: 'left',
      },
      uidConfig: { ...tpl.uidConfig },
      sheetConfig: {
        connected: false,
        mode: settings?.defaultSheetMode || 'spreadsheet',
        spreadsheetId: '',
        spreadsheetUrl: '',
        sheetTitle: tpl.name.slice(0, 40),
        syncedColumns: [],
      },
    };
    setBuilderForm({ form: draft, isNew: true });
    setNav('builder');
  };

  const handleSaveForm = async (formToSave: DynamicForm, isNew: boolean) => {
    setSavingForm(true);
    try {
      const saved = await createOrSaveForm(formToSave, isNew, builderForm?.prevSlug);
      setForms((prev) => {
        const exists = prev.some((f) => f.id === saved.id);
        return exists
          ? prev.map((f) => (f.id === saved.id ? saved : f))
          : [saved, ...prev];
      });
      setBuilderForm({ form: saved, isNew: false, prevSlug: saved.slug });

      // Automatically sync newly added column headers via Apps Script or OAuth Sheet API
      if (saved.sheetConfig?.connected) {
        try {
          const scriptUrl = resolveAppsScriptUrl(
            saved.sheetConfig.appsScriptUrl || settings?.appsScriptUrl,
          );
          let addedColumns = 0;
          let headers: string[] = saved.sheetConfig.syncedColumns || [];
          if (saved.sheetConfig.appsScriptUrl || !getAccessToken()) {
            const syncRes = await callAppsScript(
              {
                action: 'sync_headers',
                sheetTitle: saved.sheetConfig.sheetTitle || saved.name.slice(0, 40) || 'Orders',
                fields: saved.fields,
              },
              scriptUrl,
            );
            addedColumns = Number(syncRes.addedColumns || 0);
            headers = Array.isArray(syncRes.headers) ? syncRes.headers : headers;
          } else if (saved.sheetConfig.spreadsheetId) {
            const syncRes = await syncSheetHeaders({
              spreadsheetId: saved.sheetConfig.spreadsheetId,
              sheetTitle: saved.sheetConfig.sheetTitle || 'Orders',
              fields: saved.fields,
            });
            addedColumns = syncRes.addedColumns;
            headers = syncRes.headers;
          }
          if (addedColumns > 0) {
            const nextSheetConfig = {
              ...saved.sheetConfig,
              syncedColumns: headers,
              lastSyncedAt: new Date().toISOString(),
            };
            await updateFormSheetConfig(saved.id, nextSheetConfig);
            setForms((prev) =>
              prev.map((f) => (f.id === saved.id ? { ...f, sheetConfig: nextSheetConfig } : f)),
            );
            notify(`ফর্ম সংরক্ষিত হয়েছে ও Google Sheets-এ ${addedColumns}টি নতুন কলাম যুক্ত হয়েছে!`, 'success');
            return;
          }
        } catch {
          // Non-fatal; user can manually sync later
        }
      }

      notify(isNew ? 'নতুন ফর্ম সফলভাবে তৈরি হয়েছে!' : 'ফর্ম সফলভাবে আপডেট হয়েছে!', 'success');
    } catch (err: any) {
      console.error('Form save error:', err);
      const rawMsg = String(err?.message || '');
      let detail = rawMsg;
      try {
        const parsed = JSON.parse(rawMsg);
        if (parsed?.error) detail = String(parsed.error);
      } catch {
        // non-JSON message
      }
      if (detail.toLowerCase().includes('permission')) {
        notify('ফর্ম সংরক্ষণের অনুমতি নেই (permission-denied)। অনুগ্রহ করে লগআউট করে noreply.jeetbuzzaff@gmail.com দিয়ে আবার লগইন করুন।', 'error');
      } else {
        notify(`ফর্ম সংরক্ষণ করতে সমস্যা হয়েছে: ${detail.slice(0, 140) || 'আবার চেষ্টা করুন।'}`, 'error');
      }
    } finally {
      setSavingForm(false);
    }
  };

  const handleDuplicateForm = async (form: DynamicForm) => {
    if (!user) return;
    try {
      const copy = await duplicateExistingForm(form, user.uid);
      setForms((prev) => [copy, ...prev]);
      notify('ফর্ম সফলভাবে ডুপ্লিকেট করা হয়েছে।', 'success');
    } catch {
      notify('ফর্ম কপি করা যায়নি।', 'error');
    }
  };

  const confirmDeleteForm = (form: DynamicForm) => {
    setConfirmState({
      open: true,
      title: 'ফর্মটি মুছে ফেলবেন?',
      description: `"${form.name}" ফর্মটি স্থায়ীভাবে মুছে ফেলা হবে। এর পাবলিক লিংক (/form/${form.slug}) আর কাজ করবে না।`,
      confirmLabel: 'হ্যাঁ, মুছে ফেলুন',
      destructive: true,
      loading: false,
      action: async () => {
        await deleteExistingForm(form);
        setForms((prev) => prev.filter((f) => f.id !== form.id));
        setOrders((prev) => prev.filter((o) => o.formId !== form.id));
        notify('ফর্মটি মুছে ফেলা হয়েছে।', 'success');
      },
    });
  };

  const handleToggleFormActive = async (form: DynamicForm) => {
    try {
      await toggleFormFlags(form, { isActive: !form.isActive });
      setForms((prev) =>
        prev.map((f) => (f.id === form.id ? { ...f, isActive: !form.isActive } : f)),
      );
      notify(!form.isActive ? 'ফর্মটি সক্রিয় করা হয়েছে।' : 'ফর্মটি নিষ্ক্রিয় করা হয়েছে।', 'success');
    } catch {
      notify('স্ট্যাটাস পরিবর্তন করা যায়নি।', 'error');
    }
  };

  const handleToggleFormPublic = async (form: DynamicForm) => {
    try {
      await toggleFormFlags(form, { isPublic: !form.isPublic });
      setForms((prev) =>
        prev.map((f) => (f.id === form.id ? { ...f, isPublic: !form.isPublic } : f)),
      );
      notify(
        !form.isPublic ? 'এখন যে কেউ লগইন ছাড়াই ফর্মটি পূরণ করতে পারবেন।' : 'ফর্মটি প্রাইভেট করা হয়েছে।',
        'success',
      );
    } catch {
      notify('অ্যাক্সেস পরিবর্তন করা যায়নি।', 'error');
    }
  };

  // ------------------------------------------------------------------
  // Order Management Actions
  // ------------------------------------------------------------------
  const handleUpdateOrderStatus = async (
    order: FormSubmission,
    status: SubmissionStatus,
    notes?: string,
  ) => {
    try {
      await updateOrderStatus(order.formId, order.id, status, notes);
      const parentFormForTrack = forms.find((f) => f.id === order.formId);
      await syncOrderTrackingDoc({
        uidValue: order.uidValue || order.id,
        formTitle: order.formTitle,
        status,
        displayDateTime: order.displayDateTime,
        displayData: buildSafeOrderDisplayData({
          data: order.data,
          fieldLabels: order.fieldLabels,
          fields: parentFormForTrack?.fields,
          uidValue: order.uidValue,
        }),
      });
      setOrders((prev) =>
        prev.map((o) =>
          o.id === order.id ? { ...o, status, ...(notes !== undefined ? { notes } : {}) } : o,
        ),
      );
      notify('অর্ডারের অবস্থা আপডেট হয়েছে।', 'success');

      // Sync status to Google Sheet via Apps Script or OAuth Sheet API
      const parentForm = forms.find((f) => f.id === order.formId);
      const sheetTitle = parentForm?.sheetConfig?.sheetTitle || parentForm?.name?.slice(0, 40) || 'Orders';
      try {
        if (parentForm?.sheetConfig?.appsScriptUrl || !getAccessToken()) {
          await callAppsScript(
            {
              action: 'update_status',
              sheetTitle,
              submissionId: order.id,
              uidValue: order.uidValue || '',
              status,
            },
            parentForm?.sheetConfig?.appsScriptUrl || settings?.appsScriptUrl,
          );
        } else if (order.sheetSynced && parentForm?.sheetConfig?.connected) {
          await updateSheetRowStatus({
            spreadsheetId: parentForm.sheetConfig.spreadsheetId,
            sheetTitle,
            submissionId: order.id,
            status,
          });
        }
      } catch {
        // silent non-blocking if row was manually moved
      }
    } catch {
      notify('স্ট্যাটাস আপডেট করা যায়নি।', 'error');
    }
  };

  const handleUpdateOrderData = async (
    order: FormSubmission,
    data: Record<string, any>,
    notes: string,
    status: SubmissionStatus,
  ) => {
    try {
      await updateOrderData(order.formId, order.id, data, notes, status);
      const parentFormForTrack = forms.find((f) => f.id === order.formId);
      await syncOrderTrackingDoc({
        uidValue: order.uidValue || order.id,
        formTitle: order.formTitle,
        status,
        displayDateTime: order.displayDateTime,
        displayData: buildSafeOrderDisplayData({
          data,
          fieldLabels: order.fieldLabels,
          fields: parentFormForTrack?.fields,
          uidValue: order.uidValue,
        }),
      });
      setOrders((prev) =>
        prev.map((o) => (o.id === order.id ? { ...o, data, notes, status } : o)),
      );
      notify('অর্ডারের তথ্য সফলভাবে সংরক্ষিত হয়েছে।', 'success');
    } catch {
      notify('তথ্য আপডেট করা যায়নি।', 'error');
    }
  };

  const confirmDeleteOrder = (order: FormSubmission) => {
    setConfirmState({
      open: true,
      title: 'অর্ডারটি মুছে ফেলবেন?',
      description: `অর্ডার আইডি "${order.uidValue || order.id}" স্থায়ীভাবে মুছে ফেলা হবে।`,
      confirmLabel: 'মুছে ফেলুন',
      destructive: true,
      loading: false,
      action: async () => {
        await deleteOrder(order.formId, order.id);
        await deleteOrderTrackingDoc(order.uidValue, order.id);
        setOrders((prev) => prev.filter((o) => o.id !== order.id));
        notify('অর্ডারটি মুছে ফেলা হয়েছে।', 'success');
      },
    });
  };

  const confirmDeleteOrdersBulk = (targetOrders: FormSubmission[], onDone?: () => void) => {
    if (targetOrders.length === 0) return;
    setConfirmState({
      open: true,
      title: `${targetOrders.length}টি অর্ডার মুছে ফেলবেন?`,
      description: `মার্ক করা ${targetOrders.length}টি অর্ডার স্থায়ীভাবে মুছে ফেলা হবে। এটি আর ফিরিয়ে আনা যাবে না।`,
      confirmLabel: `${targetOrders.length}টি মুছে ফেলুন`,
      destructive: true,
      loading: false,
      action: async () => {
        const results = await Promise.allSettled(
          targetOrders.map(async (order) => {
            await deleteOrder(order.formId, order.id);
            await deleteOrderTrackingDoc(order.uidValue, order.id);
            return order.id;
          }),
        );
        const deletedIds = new Set<string>();
        let failedCount = 0;
        for (const r of results) {
          if (r.status === 'fulfilled') deletedIds.add(r.value);
          else failedCount++;
        }
        if (deletedIds.size > 0) {
          setOrders((prev) => prev.filter((o) => !deletedIds.has(o.id)));
        }
        onDone?.();
        if (failedCount === 0) {
          notify(`${deletedIds.size}টি অর্ডার সফলভাবে মুছে ফেলা হয়েছে।`, 'success');
        } else {
          notify(
            `${deletedIds.size}টি মুছে ফেলা হয়েছে, ${failedCount}টি মুছতে সমস্যা হয়েছে।`,
            'error',
          );
        }
      },
    });
  };

  // ------------------------------------------------------------------
  // Google Sheets Actions (with explicit confirmation for mutations!)
  // ------------------------------------------------------------------
  const handleTokenError = (err: any) => {
    if (err?.status === 401 || String(err?.message).toLowerCase().includes('401')) {
      setHasGoogleToken(false);
      notify('Google সেশনের মেয়াদ শেষ হয়েছে। অনুগ্রহ করে পুনরায় সংযুক্ত করুন।', 'error');
    } else {
      notify(err?.message || 'Google Sheets অপারেশন ব্যর্থ হয়েছে।', 'error');
    }
  };

  const handleConnectViaAppsScript = async (form: DynamicForm) => {
    try {
      const scriptUrl = resolveAppsScriptUrl(settings?.appsScriptUrl);
      const sheetTitle = form.sheetConfig?.sheetTitle || form.name.slice(0, 40) || 'Orders';
      const res = await callAppsScript(
        {
          action: 'sync_headers',
          sheetTitle,
          fields: form.fields,
        },
        scriptUrl,
      );
      const nextConfig: DynamicForm['sheetConfig'] = {
        connected: true,
        mode: 'worksheet',
        spreadsheetId: settings?.masterSpreadsheetId || DEFAULT_SPREADSHEET_ID,
        spreadsheetUrl: res.spreadsheetUrl || settings?.masterSpreadsheetUrl || DEFAULT_SPREADSHEET_URL,
        sheetTitle: res.sheetTitle || sheetTitle,
        syncedColumns: Array.isArray(res.headers) ? res.headers : [],
        lastSyncedAt: new Date().toISOString(),
        appsScriptUrl: scriptUrl,
      };
      await updateFormSheetConfig(form.id, nextConfig);
      setForms((prev) =>
        prev.map((f) => (f.id === form.id ? { ...f, sheetConfig: nextConfig } : f)),
      );
      notify(`"${nextConfig.sheetTitle}" ট্যাব Apps Script-এর মাধ্যমে সংযুক্ত হয়েছে!`, 'success');
    } catch (err: any) {
      notify(err?.message || 'Apps Script ট্যাব সংযুক্ত করা যায়নি।', 'error');
    }
  };

  const handleCreateDedicatedSheet = async (form: DynamicForm) => {
    try {
      const res = await createFormSpreadsheet({
        title: `ফর্মফ্লো — ${form.name}`,
        sheetTitle: form.name.slice(0, 40) || 'Orders',
        fields: form.fields,
      });
      const nextConfig: DynamicForm['sheetConfig'] = {
        connected: true,
        mode: 'spreadsheet',
        spreadsheetId: res.spreadsheetId,
        spreadsheetUrl: res.spreadsheetUrl,
        sheetTitle: res.sheetTitle,
        sheetId: res.sheetId,
        syncedColumns: res.headers,
        lastSyncedAt: new Date().toISOString(),
      };
      await updateFormSheetConfig(form.id, nextConfig);
      setForms((prev) =>
        prev.map((f) => (f.id === form.id ? { ...f, sheetConfig: nextConfig } : f)),
      );
      notify(`"${form.name}"-এর জন্য নতুন Google Sheet তৈরি ও সংযুক্ত হয়েছে!`, 'success');
    } catch (err) {
      handleTokenError(err);
    }
  };

  const handleAddWorksheetToMaster = async (form: DynamicForm, masterId: string) => {
    setConfirmState({
      open: true,
      title: 'মাস্টার শিটে নতুন ট্যাব যোগ করবেন?',
      description: `আপনার সংযুক্ত Google Spreadsheet-এ "${form.name.slice(0, 40)}" নামে একটি নতুন Worksheet ট্যাব তৈরি ও কলাম হেডার সেট করা হবে।`,
      confirmLabel: 'ট্যাব তৈরি করুন',
      destructive: false,
      loading: false,
      action: async () => {
        try {
          const res = await addFormWorksheet({
            spreadsheetId: masterId,
            sheetTitle: form.name.slice(0, 40) || 'Orders',
            fields: form.fields,
          });
          const nextConfig: DynamicForm['sheetConfig'] = {
            connected: true,
            mode: 'worksheet',
            spreadsheetId: res.spreadsheetId,
            spreadsheetUrl: res.spreadsheetUrl,
            sheetTitle: res.sheetTitle,
            sheetId: res.sheetId,
            syncedColumns: res.headers,
            lastSyncedAt: new Date().toISOString(),
          };
          await updateFormSheetConfig(form.id, nextConfig);
          setForms((prev) =>
            prev.map((f) => (f.id === form.id ? { ...f, sheetConfig: nextConfig } : f)),
          );
          notify(`"${res.sheetTitle}" ট্যাবটি মাস্টার ফাইলে যুক্ত হয়েছে!`, 'success');
        } catch (err) {
          handleTokenError(err);
        }
      },
    });
  };

  const handleSyncHeadersForForm = async (form: DynamicForm) => {
    setConfirmState({
      open: true,
      title: 'Google Sheets কলাম আপডেট করবেন?',
      description: `"${form.sheetConfig.sheetTitle}" ট্যাবের প্রথম সারিতে নতুন যুক্ত হওয়া ফিল্ডগুলোর কলাম হেডার যোগ করা হবে (আগের ডাটা অক্ষত থাকবে)।`,
      confirmLabel: 'কলাম আপডেট করুন',
      destructive: false,
      loading: false,
      action: async () => {
        try {
          let headers: string[] = [];
          let addedColumns = 0;
          if (form.sheetConfig?.appsScriptUrl || !getAccessToken()) {
            const res = await callAppsScript(
              {
                action: 'sync_headers',
                sheetTitle: form.sheetConfig.sheetTitle || form.name.slice(0, 40) || 'Orders',
                fields: form.fields,
              },
              form.sheetConfig?.appsScriptUrl || settings?.appsScriptUrl,
            );
            headers = Array.isArray(res.headers) ? res.headers : [];
            addedColumns = Number(res.addedColumns || 0);
          } else {
            const res = await syncSheetHeaders({
              spreadsheetId: form.sheetConfig.spreadsheetId,
              sheetTitle: form.sheetConfig.sheetTitle || 'Orders',
              fields: form.fields,
            });
            headers = res.headers;
            addedColumns = res.addedColumns;
          }
          const nextConfig = {
            ...form.sheetConfig,
            syncedColumns: headers,
            lastSyncedAt: new Date().toISOString(),
          };
          await updateFormSheetConfig(form.id, nextConfig);
          setForms((prev) =>
            prev.map((f) => (f.id === form.id ? { ...f, sheetConfig: nextConfig } : f)),
          );
          notify(
            addedColumns > 0
              ? `${addedColumns}টি নতুন কলাম Google Sheet-এ যুক্ত হয়েছে।`
              : 'সব কলাম ইতিমধ্যে আপডেট আছে।',
            'success',
          );
        } catch (err) {
          handleTokenError(err);
        }
      },
    });
  };

  const handleSyncOrdersForForm = async (form: DynamicForm) => {
    const formOrders = orders.filter((o) => o.formId === form.id && !o.sheetSynced);
    if (formOrders.length === 0) {
      notify('এই ফর্মের সব অর্ডার ইতিমধ্যে Google Sheet-এ সিঙ্ক আছে।', 'info');
      return;
    }
    setConfirmState({
      open: true,
      title: `${formOrders.length}টি অর্ডার Google Sheet-এ পাঠাবেন?`,
      description: `"${form.name}" ফর্মের অসিঙ্কড অর্ডারগুলো "${form.sheetConfig.sheetTitle}" ট্যাবে যোগ করা হবে। ডুপ্লিকেট ID স্বয়ংক্রিয়ভাবে বাদ দেওয়া হবে।`,
      confirmLabel: 'এখনই সিঙ্ক করুন',
      destructive: false,
      loading: false,
      action: async () => {
        setSyncingSheets(true);
        try {
          let syncedItems: Array<{ id: string; rowNumber: number }> = [];
          let appendedCount = 0;
          let skipped = 0;
          if (form.sheetConfig?.appsScriptUrl || !getAccessToken()) {
            const res = await callAppsScript(
              {
                action: 'sync_batch',
                sheetTitle: form.sheetConfig.sheetTitle || form.name.slice(0, 40) || 'Orders',
                fields: form.fields,
                submissions: formOrders,
              },
              form.sheetConfig?.appsScriptUrl || settings?.appsScriptUrl,
            );
            const ids: string[] = Array.isArray(res.synced) ? res.synced : [];
            syncedItems = ids.map((id, idx) => ({ id, rowNumber: idx + 2 }));
            appendedCount = ids.length;
            skipped = Number(res.skipped || 0);
          } else {
            const res = await syncSubmissionsBatchToSheet({
              spreadsheetId: form.sheetConfig.spreadsheetId,
              sheetTitle: form.sheetConfig.sheetTitle || 'Orders',
              fields: form.fields,
              submissions: formOrders,
            });
            syncedItems = res.synced.map((s) => ({ id: s.id, rowNumber: s.rowNumber }));
            appendedCount = res.appendedCount;
            skipped = res.skipped;
          }
          await markSubmissionsSynced(form.id, syncedItems);
          const syncedSet = new Set(syncedItems.map((s) => s.id));
          setOrders((prev) =>
            prev.map((o) => (syncedSet.has(o.id) ? { ...o, sheetSynced: true } : o)),
          );
          notify(
            `${appendedCount}টি নতুন অর্ডার Google Sheets-এ সিঙ্ক হয়েছে${
              skipped > 0 ? ` (${skipped}টি ডুপ্লিকেট এড়ানো হয়েছে)` : ''
            }।`,
            'success',
          );
        } catch (err) {
          handleTokenError(err);
        } finally {
          setSyncingSheets(false);
        }
      },
    });
  };

  const handleSyncUnsyncedAll = (onlyFormId?: string) => {
    const targetForms = forms.filter(
      (f) =>
        f.sheetConfig?.connected &&
        (!onlyFormId || f.id === onlyFormId) &&
        orders.some((o) => o.formId === f.id && !o.sheetSynced),
    );
    if (targetForms.length === 0) {
      notify('সিঙ্ক করার মতো নতুন কোনো অর্ডার নেই।', 'info');
      return;
    }
    handleSyncOrdersForForm(targetForms[0]);
  };

  const handleSaveMasterSheet = async (spreadsheetId: string) => {
    if (!user) return;
    try {
      const meta = await fetchSpreadsheetMetadata(spreadsheetId);
      const patch: Partial<AppSettings> = {
        brandName: settings?.brandName || 'ফর্মফ্লো',
        defaultSheetMode: 'worksheet',
        masterSpreadsheetId: meta.spreadsheetId,
        masterSpreadsheetUrl: meta.spreadsheetUrl,
        masterSpreadsheetTitle: meta.properties?.title || 'Master Spreadsheet',
      };
      await saveAppSettings(patch, user.uid);
      setSettings((prev) => ({ ...(prev || { brandName: 'ফর্মফ্লো', defaultSheetMode: 'worksheet' }), ...patch }));
      notify(`মাস্টার Spreadsheet "${meta.properties?.title}" সংযুক্ত হয়েছে!`, 'success');
    } catch (err) {
      handleTokenError(err);
    }
  };

  const handleSaveSettings = async (patch: Partial<AppSettings>) => {
    if (!user) return;
    try {
      await saveAppSettings({ ...(settings || {}), ...patch }, user.uid);
      setSettings((prev) => ({
        ...(prev || { brandName: 'ফর্মফ্লো', defaultSheetMode: 'spreadsheet' }),
        ...patch,
      }));
      notify('সেটিংস সফলভাবে সংরক্ষিত হয়েছে।', 'success');
    } catch {
      notify('সেটিংস সংরক্ষণ করা যায়নি।', 'error');
    }
  };

  // ------------------------------------------------------------------
  // Standalone Real-Time Live Chat Route (/live-chat)
  // ------------------------------------------------------------------
  if (isLiveChatRoute) {
    return (
      <LiveChatWidgetView
        scopeKey={liveChatBrand ? `brand_${liveChatBrand}` : 'standalone'}
        brandSlug={liveChatBrand || undefined}
        formTitle="লাইভ সাপোর্ট চ্যাট"
        currentUser={user}
        darkMode={darkMode}
        onToggleTheme={() => setDarkMode((v) => !v)}
        onSignIn={handleGoogleSignIn}
      />
    );
  }

  // ------------------------------------------------------------------
  // Public Form Route (Only the form is shown — zero admin links)
  // ------------------------------------------------------------------
  if (publicSlug) {
    return (
      <PublicFormView
        slug={publicSlug}
        currentUser={user}
        darkMode={darkMode}
        onToggleTheme={() => setDarkMode((v) => !v)}
        onSignIn={handleGoogleSignIn}
      />
    );
  }

  // ------------------------------------------------------------------
  // Root Public Portal (Admin panel only opens at /admin24)
  // ------------------------------------------------------------------
  if (!isAdminRoute) {
    return (
      <PublicPortalView
        darkMode={darkMode}
        onToggleTheme={() => setDarkMode((v) => !v)}
      />
    );
  }

  // ------------------------------------------------------------------
  // Auth Loading Gate
  // ------------------------------------------------------------------
  if (isCheckingAuth) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-[#0B1120]">
        <div className="flex flex-col items-center gap-3">
          <div className="w-9 h-9 rounded-full border-2 border-teal-700 border-t-transparent animate-spin" />
          <p className="text-sm text-slate-600 dark:text-slate-400">লোড হচ্ছে...</p>
        </div>
      </div>
    );
  }

  // ------------------------------------------------------------------
  // Signed-Out Landing / Admin Connect Screen
  // ------------------------------------------------------------------
  if (!user) {
    return (
      <SignedOutScreen
        onSignIn={handleGoogleSignIn}
        onSignInRedirect={handleGoogleSignInRedirect}
        showRedirectOption={showRedirectOption}
        isSigningIn={isSigningIn}
        notice={authNotice}
        darkMode={darkMode}
        onToggleTheme={() => setDarkMode((v) => !v)}
      />
    );
  }

  // ------------------------------------------------------------------
  // Non-Admin Access Gate
  // ------------------------------------------------------------------
  if (!isAdminUser) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-[#0B1120] p-6">
        <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center space-y-4">
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            অ্যাডমিন অনুমতি নেই
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            আপনি <span className="font-mono text-xs">{user.email}</span> অ্যাকাউন্ট দিয়ে সাইন ইন করেছেন, তবে অ্যাডমিন প্যানেলে প্রবেশের জন্য <span className="font-mono text-xs text-slate-900 dark:text-slate-100">noreply.jeetbuzzaff@gmail.com</span> দিয়ে লগইন করুন।
          </p>
          <button
            type="button"
            onClick={() => handleLogout()}
            className="px-5 py-2.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-sm font-medium"
          >
            লগআউট করুন
          </button>
        </div>
      </div>
    );
  }

  const brandName = settings?.brandName || 'ফর্মফ্লো';
  const currentBreadcrumb =
    nav === 'builder'
      ? builderForm?.isNew
        ? 'নতুন ফর্ম বিল্ডার'
        : `এডিট: ${builderForm?.form.name || ''}`
      : NAV_ITEMS.find((n) => n.id === nav)?.label || 'ড্যাশবোর্ড';

  const pendingOrdersCount = orders.filter((o) => o.status === 'pending').length;
  const primaryNav = NAV_ITEMS.filter((n) => n.id === 'overview' || n.id === 'forms' || n.id === 'orders');
  const supportNav = NAV_ITEMS.filter((n) => n.id === 'livechat');
  const secondaryNav = NAV_ITEMS.filter((n) => n.id === 'templates' || n.id === 'sheets' || n.id === 'settings');
  const adminInitial = (user.displayName || user.email || 'A').trim().charAt(0).toUpperCase();

  const renderNavButton = (item: (typeof NAV_ITEMS)[number], compact = false) => {
    const Icon = item.icon;
    const active = nav === item.id || (nav === 'builder' && item.id === 'forms');
    const countLabel =
      item.id === 'forms' && forms.length > 0
        ? String(forms.length)
        : item.id === 'orders' && pendingOrdersCount > 0
        ? String(pendingOrdersCount)
        : item.id === 'livechat' && liveChatUnread > 0
        ? String(liveChatUnread)
        : item.id === 'templates'
        ? '10'
        : null;

    return (
      <button
        key={item.id}
        type="button"
        onClick={() => {
          setNav(item.id);
          if (item.id !== 'orders') setOrdersInitialForm('all');
          if (compact) setMobileMenuOpen(false);
        }}
        className={`group w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg text-[13px] font-medium transition-colors whitespace-nowrap ${
          active
            ? 'bg-slate-900 text-white dark:bg-blue-600/20 dark:text-blue-200'
            : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-white'
        }`}
      >
        <span className="flex items-center gap-2.5 min-w-0">
          <Icon className="w-4 h-4 shrink-0" />
          <span className="truncate">{item.label}</span>
        </span>
        {countLabel && (
          <span
            className={`text-[11px] font-semibold tabular-nums shrink-0 ${
              active
                ? 'text-slate-200 dark:text-blue-200'
                : item.id === 'orders' && pendingOrdersCount > 0
                ? 'text-amber-600 dark:text-amber-400'
                : item.id === 'livechat' && liveChatUnread > 0
                ? 'text-indigo-600 dark:text-indigo-400'
                : 'text-slate-400 dark:text-slate-500'
            }`}
          >
            {countLabel}
          </span>
        )}
      </button>
    );
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#081020] text-slate-900 dark:text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="print:hidden hidden lg:flex lg:flex-col w-64 shrink-0 border-r border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0C1526] fixed inset-y-0 left-0 z-30">
        <div className="px-5 h-16 border-b border-slate-100 dark:border-slate-800/80 flex items-center gap-3">
          <span
            style={{ background: 'linear-gradient(135deg, #1D6FD8 0%, #0F4C9C 100%)' }}
            className="w-9 h-9 rounded-xl text-white flex items-center justify-center font-bold text-sm shadow-sm shrink-0"
          >
            ফ
          </span>
          <div className="min-w-0">
            <p className="text-sm font-bold tracking-tight text-slate-900 dark:text-white truncate">
              {brandName}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              অ্যাডমিন প্যানেল
            </p>
          </div>
        </div>

        <nav className="flex-1 px-3 py-5 space-y-5 overflow-y-auto">
          <div className="space-y-1">
            <p className="px-3 pb-1 text-[11px] font-semibold text-slate-400 dark:text-slate-500">
              মূল ব্যবস্থাপনা
            </p>
            {primaryNav.map((item) => renderNavButton(item))}
          </div>

          <div className="space-y-1">
            <p className="px-3 pb-1 text-[11px] font-semibold text-slate-400 dark:text-slate-500">
              কাস্টমার সাপোর্ট
            </p>
            {supportNav.map((item) => renderNavButton(item))}
          </div>

          <div className="space-y-1">
            <p className="px-3 pb-1 text-[11px] font-semibold text-slate-400 dark:text-slate-500">
              ইন্টিগ্রেশন ও সেটিংস
            </p>
            {secondaryNav.map((item) => renderNavButton(item))}
          </div>
        </nav>

        <div className="p-4 border-t border-slate-100 dark:border-slate-800/80 space-y-3 bg-slate-50/50 dark:bg-[#0A1120]/60">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-full bg-blue-600/15 text-blue-700 dark:text-blue-300 border border-blue-600/20 flex items-center justify-center text-xs font-bold shrink-0">
              {adminInitial}
            </span>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                {user.displayName || 'অ্যাডমিন'}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {user.email}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => handleLogout()}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            লগআউট
          </button>
        </div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-72 max-w-[82vw] bg-white dark:bg-[#0C1526] border-r border-slate-200 dark:border-slate-800 flex flex-col z-10 shadow-2xl">
            <div className="px-5 h-16 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  style={{ background: 'linear-gradient(135deg, #1D6FD8 0%, #0F4C9C 100%)' }}
                  className="w-8 h-8 rounded-lg text-white flex items-center justify-center font-bold text-xs shrink-0"
                >
                  ফ
                </span>
                <span className="text-base font-bold text-slate-900 dark:text-white truncate">{brandName}</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="বন্ধ করুন"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-5 overflow-y-auto">
              <div className="space-y-1">
                <p className="px-3 pb-1 text-[11px] font-semibold text-slate-400 dark:text-slate-500">
                  মূল ব্যবস্থাপনা
                </p>
                {primaryNav.map((item) => renderNavButton(item, true))}
              </div>
              <div className="space-y-1">
                <p className="px-3 pb-1 text-[11px] font-semibold text-slate-400 dark:text-slate-500">
                  কাস্টমার সাপোর্ট
                </p>
                {supportNav.map((item) => renderNavButton(item, true))}
              </div>
              <div className="space-y-1">
                <p className="px-3 pb-1 text-[11px] font-semibold text-slate-400 dark:text-slate-500">
                  ইন্টিগ্রেশন ও সেটিংস
                </p>
                {secondaryNav.map((item) => renderNavButton(item, true))}
              </div>
            </nav>
            <div className="p-4 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  handleLogout();
                }}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                <LogOut className="w-3.5 h-3.5" />
                লগআউট
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 print:pl-0 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="print:hidden sticky top-0 z-20 h-16 px-4 sm:px-6 border-b border-slate-200 dark:border-slate-800/90 bg-white/95 dark:bg-[#0C1526]/95 backdrop-blur-sm flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="মেনু খুলুন"
              className="lg:hidden p-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <p className="text-[11px] text-slate-400 dark:text-slate-500 hidden sm:block truncate">
                {brandName} অ্যাডমিন
              </p>
              <p className="text-sm sm:text-[15px] font-bold text-slate-900 dark:text-white truncate">
                {currentBreadcrumb}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {nav !== 'livechat' && (
              <button
                type="button"
                onClick={() => setNav('livechat')}
                title="লাইভ চ্যাট খুলুন"
                className="relative p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <MessageCircle className="w-4 h-4" />
                {liveChatUnread > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-indigo-600 text-white text-[9px] font-bold flex items-center justify-center tabular-nums">
                    {liveChatUnread > 9 ? '9+' : liveChatUnread}
                  </span>
                )}
              </button>
            )}
            {nav !== 'builder' && (
              <button
                type="button"
                onClick={() => setOrdersAutoRefresh((v) => !v)}
                title={ordersAutoRefresh ? 'অটো-রিফ্রেশ বন্ধ করুন (৫ সেকেন্ড)' : 'অটো-রিফ্রেশ চালু করুন (৫ সেকেন্ড)'}
                className={`inline-flex items-center gap-1.5 h-9 px-2.5 rounded-lg border text-[11px] font-semibold transition-colors whitespace-nowrap tabular-nums ${
                  ordersAutoRefresh
                    ? 'border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-950/70'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${
                    ordersAutoRefresh && (ordersRefreshing || dataLoading) ? 'animate-spin' : ''
                  }`}
                />
                <span>{ordersAutoRefresh ? `${autoRefreshCountdown}s` : 'বন্ধ'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setAutoRefreshCountdown(5);
                loadWorkspaceData();
              }}
              disabled={dataLoading}
              title="ডাটা রিফ্রেশ করুন"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <RefreshCw className={`w-4 h-4 ${dataLoading || ordersRefreshing ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => setDarkMode((v) => !v)}
              aria-label="থিম পরিবর্তন"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            {nav !== 'builder' && (
              <button
                type="button"
                onClick={startBlankForm}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span className="hidden sm:inline">নতুন ফর্ম</span>
              </button>
            )}
          </div>
        </header>

        {/* Active View Content */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 pb-24 lg:pb-8 print:p-0 max-w-[1440px] w-full mx-auto">
          {sessionRemainingSec !== null && (
            <div
              role="alert"
              className="print:hidden mb-4 px-4 py-2.5 rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/40 dark:border-amber-700/70 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-200"
            >
              <span className="font-medium">
                নিরাপত্তা সতর্কতা: আর{' '}
                <span className="font-mono font-bold tabular-nums">
                  {formatCountdownMmSs(sessionRemainingSec)}
                </span>{' '}
                মিনিটের মধ্যে কোনো কাজ না করলে অ্যাডমিন সেশন স্বয়ংক্রিয়ভাবে লগআউট হয়ে যাবে।
              </span>
              <button
                type="button"
                onClick={keepAdminSessionAlive}
                className="px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold shrink-0"
              >
                সেশন সচল রাখুন
              </button>
            </div>
          )}

          {nav === 'overview' && (
            <OverviewView
              forms={forms}
              orders={orders}
              loading={dataLoading}
              liveChatUnread={liveChatUnread}
              onCreateNew={startBlankForm}
              onOpenTemplates={() => setNav('templates')}
              onOpenOrders={() => setNav('orders')}
              onOpenSheets={() => setNav('sheets')}
              onOpenLiveChat={() => setNav('livechat')}
              onSelectForm={(f) => {
                setBuilderForm({ form: f, isNew: false, prevSlug: f.slug });
                setNav('builder');
              }}
            />
          )}

          {nav === 'forms' && (
            <FormsListView
              forms={forms}
              orderCounts={orderCountsByForm}
              onCreateNew={startBlankForm}
              onOpenTemplates={() => setNav('templates')}
              onEdit={(f) => {
                setBuilderForm({ form: f, isNew: false, prevSlug: f.slug });
                setNav('builder');
              }}
              onDuplicate={handleDuplicateForm}
              onDelete={confirmDeleteForm}
              onToggleActive={handleToggleFormActive}
              onTogglePublic={handleToggleFormPublic}
              onShare={(f) => setShareForm(f)}
              onOpenPublic={navigateToPublicForm}
              onViewOrders={(fid) => {
                setOrdersInitialForm(fid);
                setNav('orders');
              }}
              onOpenSheets={() => setNav('sheets')}
            />
          )}

          {nav === 'builder' && builderForm && (
            <FormBuilderView
              key={builderForm.form.id}
              initialForm={builderForm.form}
              isNew={builderForm.isNew}
              saving={savingForm}
              onSave={handleSaveForm}
              onCancel={() => setNav('forms')}
              onShare={(f) => setShareForm(f)}
              onNotify={notify}
            />
          )}

          {nav === 'orders' && (
            <OrdersView
              forms={forms}
              orders={orders}
              initialFormFilter={ordersInitialForm}
              loading={dataLoading}
              refreshingOrders={ordersRefreshing}
              autoRefreshEnabled={ordersAutoRefresh}
              onToggleAutoRefresh={() => setOrdersAutoRefresh((v) => !v)}
              onRefreshOrders={refreshOrdersSilently}
              syncingAll={syncingSheets}
              onUpdateStatus={handleUpdateOrderStatus}
              onUpdateOrder={handleUpdateOrderData}
              onDeleteOrder={confirmDeleteOrder}
              onDeleteOrdersBulk={confirmDeleteOrdersBulk}
              onSyncUnsynced={handleSyncUnsyncedAll}
            />
          )}

          {nav === 'livechat' && (
            <AdminLiveChatView
              forms={forms}
              onNotify={notify}
              onOpenStandaloneChat={navigateToLiveChat}
              onUnreadCountChange={setLiveChatUnread}
            />
          )}

          {nav === 'templates' && (
            <TemplatesView
              onUseTemplate={startFromTemplate}
              onCreateBlank={startBlankForm}
            />
          )}

          {nav === 'sheets' && (
            <SheetsManagerView
              forms={forms}
              orders={orders}
              settings={settings}
              hasGoogleToken={hasGoogleToken}
              onReconnectGoogle={handleGoogleSignIn}
              onConnectViaAppsScript={handleConnectViaAppsScript}
              onCreateDedicatedSheet={handleCreateDedicatedSheet}
              onAddWorksheetToMaster={handleAddWorksheetToMaster}
              onSyncHeaders={handleSyncHeadersForForm}
              onSyncOrders={handleSyncOrdersForForm}
              onSaveMasterSheet={handleSaveMasterSheet}
            />
          )}

          {nav === 'settings' && (
            <SettingsView
              user={user}
              settings={settings}
              forms={forms}
              darkMode={darkMode}
              onToggleTheme={() => setDarkMode((v) => !v)}
              onSaveSettings={handleSaveSettings}
              onOpenLiveChatLink={navigateToLiveChat}
              onLogout={() => handleLogout()}
              onNotify={notify}
            />
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="মোবাইল অ্যাডমিন নেভিগেশন"
        className="print:hidden lg:hidden fixed bottom-0 inset-x-0 z-30 h-16 border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#0C1526]/95 backdrop-blur-sm grid grid-cols-5 px-1"
      >
        {(
          [
            { id: 'overview', label: 'ওভারভিউ', icon: LayoutDashboard },
            { id: 'forms', label: 'ফর্ম', icon: FileText },
            { id: 'orders', label: 'অর্ডার', icon: ShoppingBag },
            { id: 'livechat', label: 'লাইভ চ্যাট', icon: MessageCircle },
            { id: 'settings', label: 'সেটিংস', icon: Settings },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = nav === tab.id || (nav === 'builder' && tab.id === 'forms');
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setNav(tab.id);
                if (tab.id !== 'orders') setOrdersInitialForm('all');
              }}
              className={`relative flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
                active
                  ? 'text-blue-600 dark:text-blue-400'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="truncate">{tab.label}</span>
              {tab.id === 'orders' && pendingOrdersCount > 0 && (
                <span className="absolute top-1.5 right-3.5 w-4 h-4 rounded-full bg-amber-500 text-white text-[9px] font-bold flex items-center justify-center tabular-nums">
                  {pendingOrdersCount > 9 ? '9+' : pendingOrdersCount}
                </span>
              )}
              {tab.id === 'livechat' && liveChatUnread > 0 && (
                <span className="absolute top-1.5 right-3.5 w-4 h-4 rounded-full bg-[#6366F1] text-white text-[9px] font-bold flex items-center justify-center tabular-nums">
                  {liveChatUnread > 9 ? '9+' : liveChatUnread}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Share Modal */}
      <ShareModal
        form={shareForm}
        onClose={() => setShareForm(null)}
        onOpenPublic={navigateToPublicForm}
      />

      {/* Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(confirmState?.open)}
        title={confirmState?.title || ''}
        description={confirmState?.description || ''}
        confirmLabel={confirmState?.confirmLabel}
        destructive={confirmState?.destructive}
        loading={confirmState?.loading}
        onCancel={() => setConfirmState(null)}
        onConfirm={async () => {
          if (!confirmState) return;
          setConfirmState((prev) => (prev ? { ...prev, loading: true } : null));
          try {
            await confirmState.action();
          } finally {
            setConfirmState(null);
          }
        }}
      />

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-20 lg:bottom-5 right-4 lg:right-5 left-4 sm:left-auto z-50 sm:max-w-sm px-4 py-3 rounded-xl shadow-lg border text-sm font-medium ${
            toast.tone === 'success'
              ? 'bg-emerald-900 text-white border-emerald-700'
              : toast.tone === 'error'
              ? 'bg-red-900 text-white border-red-700'
              : 'bg-slate-900 text-white border-slate-700'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}
