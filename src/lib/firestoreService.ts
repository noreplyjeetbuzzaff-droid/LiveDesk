import {
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type {
  AppSettings,
  DynamicForm,
  FormSubmission,
  FormTelegramConfig,
  SubmissionStatus,
} from '../types/form';
import { db, handleFirestoreError, OperationType } from './firebase';
import { BLUEPRINT_LIMITS, generateSafeSlug, sanitizeId } from './validation';

// ------------------------------------------------------------------
// Admin bootstrap
// ------------------------------------------------------------------
export async function ensureAdminRecord(user: {
  uid: string;
  email: string | null;
  displayName: string | null;
}): Promise<boolean> {
  if (!user.email) return false;
  const path = `admins/${user.uid}`;
  try {
    const snap = await getDoc(doc(db, 'admins', user.uid));
    if (snap.exists()) return true;
    await setDoc(doc(db, 'admins', user.uid), {
      uid: sanitizeId(user.uid, 'admin'),
      email: user.email.slice(0, 160),
      displayName: (user.displayName || 'Admin').slice(0, 120),
      role: 'super_admin',
      createdAt: serverTimestamp(),
    });
    return true;
  } catch (error) {
    // Non-primary admin will receive permission-denied cleanly
    if (error instanceof Error && error.message.toLowerCase().includes('permission')) {
      return false;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// ------------------------------------------------------------------
// Forms CRUD
// ------------------------------------------------------------------
export async function fetchAllForms(maxRows = 100): Promise<DynamicForm[]> {
  const path = 'forms';
  try {
    const q = query(collection(db, path), orderBy('updatedAt', 'desc'), limit(maxRows));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as DynamicForm);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchFormSubmissionCount(formId: string): Promise<number> {
  const path = `forms/${formId}/submissions`;
  try {
    const snap = await getCountFromServer(collection(db, 'forms', formId, 'submissions'));
    return snap.data().count;
  } catch {
    return 0;
  }
}

function buildSafeFormPayload(form: DynamicForm, isNew: boolean) {
  const safeId = sanitizeId(form.id, 'form');
  const rawSlug = sanitizeId(form.slug, generateSafeSlug(8)).slice(0, BLUEPRINT_LIMITS.slugMax);
  const safeSlug = rawSlug.length >= 2 ? rawSlug : generateSafeSlug(8);
  const safeFields = (form.fields || []).slice(0, BLUEPRINT_LIMITS.fieldsMax).map((f) => ({
    ...f,
    id: sanitizeId(f.id, 'fld'),
    label: String(f.label || 'ফিল্ড').slice(0, 120),
    placeholder: f.placeholder ? String(f.placeholder).slice(0, 180) : '',
    options: Array.isArray(f.options)
      ? f.options.map((o) => String(o).slice(0, 120)).slice(0, 40)
      : undefined,
  }));

  // Strip undefined properties cleanly for Firestore
  const cleanFields = JSON.parse(JSON.stringify(safeFields));

  const payload: Record<string, any> = {
    id: safeId,
    slug: safeSlug,
    name: String(form.name || 'নতুন ফর্ম').trim().slice(0, BLUEPRINT_LIMITS.formNameMax) || 'নতুন ফর্ম',
    title: String(form.title || form.name || 'নতুন ফর্ম').trim().slice(0, BLUEPRINT_LIMITS.formTitleMax) || 'নতুন ফর্ম',
    description: String(form.description || '').slice(0, BLUEPRINT_LIMITS.formDescMax),
    category: String(form.category || 'সাধারণ').slice(0, BLUEPRINT_LIMITS.formCategoryMax),
    isActive: Boolean(form.isActive),
    isPublic: Boolean(form.isPublic),
    preventDuplicates: Boolean(form.preventDuplicates),
    ownerId: sanitizeId(form.ownerId, 'owner'),
    fields: cleanFields,
    design: {
      primaryColor: String(form.design?.primaryColor || '#0F766E').slice(0, 24),
      surfaceStyle: form.design?.surfaceStyle || 'clean',
      layoutWidth: form.design?.layoutWidth || 'standard',
      buttonLabel: String(form.design?.buttonLabel || 'জমা দিন').slice(0, 60),
      bannerSubtitle: String(form.design?.bannerSubtitle || '').slice(0, 180),
      successMessage: String(form.design?.successMessage || 'তথ্য যাচাই চলছে, অনুগ্রহ করে অপেক্ষা করুন।').slice(0, 300),
      showProgressBar: Boolean(form.design?.showProgressBar),
      headerStyle:
        form.design?.headerStyle === 'portal' ||
        form.design?.headerStyle === 'solid' ||
        form.design?.headerStyle === 'soft' ||
        form.design?.headerStyle === 'chat'
          ? form.design.headerStyle
          : 'bar',
      headerAlign: form.design?.headerAlign === 'center' ? 'center' : 'left',
      ...(form.design?.headerLogoUrl
        ? { headerLogoUrl: String(form.design.headerLogoUrl).trim().slice(0, 300) }
        : {}),
    },
    uidConfig: {
      enabled: Boolean(form.uidConfig?.enabled),
      idType: form.uidConfig?.idType || 'order_id',
      prefix: String(form.uidConfig?.prefix || 'ORD').slice(0, 20),
      formatPattern: String(form.uidConfig?.formatPattern || '{PREFIX}-{YYYY}-{RAND6}').slice(0, 64),
      randomLength: Math.min(Math.max(Number(form.uidConfig?.randomLength) || 6, 3), 12),
    },
    sheetConfig: {
      connected: Boolean(form.sheetConfig?.connected),
      mode: form.sheetConfig?.mode === 'worksheet' ? 'worksheet' : 'spreadsheet',
      spreadsheetId: String(form.sheetConfig?.spreadsheetId || '').slice(0, 128),
      spreadsheetUrl: String(form.sheetConfig?.spreadsheetUrl || '').slice(0, 300),
      sheetTitle: String(form.sheetConfig?.sheetTitle || 'Orders').slice(0, 80),
      syncedColumns: Array.isArray(form.sheetConfig?.syncedColumns)
        ? form.sheetConfig.syncedColumns.slice(0, 60)
        : [],
      ...(form.sheetConfig?.sheetId !== undefined ? { sheetId: form.sheetConfig.sheetId } : {}),
      ...(form.sheetConfig?.lastSyncedAt ? { lastSyncedAt: String(form.sheetConfig.lastSyncedAt).slice(0, 64) } : {}),
      ...(form.sheetConfig?.appsScriptUrl ? { appsScriptUrl: String(form.sheetConfig.appsScriptUrl).trim().slice(0, 300) } : {}),
    },
    updatedAt: serverTimestamp(),
  };

  if (isNew) {
    payload.createdAt = serverTimestamp();
  }
  return payload;
}

export async function createOrSaveForm(
  form: DynamicForm,
  isNew: boolean,
  previousSlug?: string,
): Promise<DynamicForm> {
  const safeId = sanitizeId(form.id, 'form');
  const rawSlug = sanitizeId(form.slug, generateSafeSlug(8)).slice(0, BLUEPRINT_LIMITS.slugMax);
  const safeSlug = rawSlug.length >= 2 ? rawSlug : generateSafeSlug(8);
  const path = `forms/${safeId}`;
  try {
    const batch = writeBatch(db);
    const formRef = doc(db, 'forms', safeId);

    if (isNew) {
      const payload = buildSafeFormPayload({ ...form, id: safeId, slug: safeSlug }, true);
      batch.set(formRef, payload);
      batch.set(doc(db, 'formSlugs', safeSlug), {
        slug: safeSlug,
        formId: safeId,
        isActive: Boolean(form.isActive),
        isPublic: Boolean(form.isPublic),
        ownerId: sanitizeId(form.ownerId, 'owner'),
        createdAt: serverTimestamp(),
      });
    } else {
      const payload = buildSafeFormPayload({ ...form, id: safeId, slug: safeSlug }, false);
      // Remove immutable keys on update to satisfy affectedKeys().hasOnly()
      delete payload.id;
      delete payload.ownerId;
      delete payload.createdAt;
      batch.update(formRef, payload);

      if (previousSlug && previousSlug !== safeSlug) {
        const prevRef = doc(db, 'formSlugs', sanitizeId(previousSlug, 'slug'));
        batch.delete(prevRef);
        batch.set(doc(db, 'formSlugs', safeSlug), {
          slug: safeSlug,
          formId: safeId,
          isActive: Boolean(form.isActive),
          isPublic: Boolean(form.isPublic),
          ownerId: sanitizeId(form.ownerId, 'owner'),
          createdAt: serverTimestamp(),
        });
      } else {
        const slugRef = doc(db, 'formSlugs', safeSlug);
        const existingSlug = await getDoc(slugRef);
        if (existingSlug.exists()) {
          // Only update mutable keys allowed by firestore.rules (never overwrite createdAt!)
          batch.update(slugRef, {
            formId: safeId,
            isActive: Boolean(form.isActive),
            isPublic: Boolean(form.isPublic),
          });
        } else {
          batch.set(slugRef, {
            slug: safeSlug,
            formId: safeId,
            isActive: Boolean(form.isActive),
            isPublic: Boolean(form.isPublic),
            ownerId: sanitizeId(form.ownerId, 'owner'),
            createdAt: serverTimestamp(),
          });
        }
      }
    }

    await batch.commit();
    return { ...form, id: safeId, slug: safeSlug };
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function toggleFormFlags(
  form: DynamicForm,
  updates: Partial<Pick<DynamicForm, 'isActive' | 'isPublic'>>,
): Promise<void> {
  const path = `forms/${form.id}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'forms', form.id), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'formSlugs', form.slug), {
      isActive: updates.isActive ?? form.isActive,
      isPublic: updates.isPublic ?? form.isPublic,
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function duplicateExistingForm(
  source: DynamicForm,
  ownerId: string,
): Promise<DynamicForm> {
  const newId = `form_${Date.now().toString(36)}_${generateSafeSlug(4).toLowerCase()}`;
  const newSlug = generateSafeSlug(8);
  const copy: DynamicForm = {
    ...source,
    id: newId,
    slug: newSlug,
    name: `${source.name} (কপি)`.slice(0, BLUEPRINT_LIMITS.formNameMax),
    title: `${source.title} (কপি)`.slice(0, BLUEPRINT_LIMITS.formTitleMax),
    ownerId,
    sheetConfig: {
      connected: false,
      mode: source.sheetConfig?.mode || 'spreadsheet',
      spreadsheetId: '',
      spreadsheetUrl: '',
      sheetTitle: 'Orders',
      syncedColumns: [],
    },
  };
  return createOrSaveForm(copy, true);
}

export async function deleteExistingForm(form: DynamicForm): Promise<void> {
  const path = `forms/${form.id}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'forms', form.id));
    batch.delete(doc(db, 'formSlugs', form.slug));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function updateFormSheetConfig(
  formId: string,
  sheetConfig: DynamicForm['sheetConfig'],
): Promise<void> {
  const path = `forms/${formId}`;
  try {
    await updateDoc(doc(db, 'forms', formId), {
      sheetConfig: JSON.parse(JSON.stringify(sheetConfig)),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ------------------------------------------------------------------
// Admin-Only Per-Form Telegram Secret Config (/formSecrets/{formId})
// ------------------------------------------------------------------
export async function fetchFormTelegramConfig(formId: string): Promise<FormTelegramConfig> {
  const safeId = sanitizeId(formId, 'form');
  try {
    const snap = await getDoc(doc(db, 'formSecrets', safeId));
    if (!snap.exists()) {
      return { enabled: false, botToken: '', chatId: '' };
    }
    const data = snap.data() as Record<string, any>;
    return {
      enabled: Boolean(data.telegramEnabled),
      botToken: String(data.telegramBotToken || ''),
      chatId: String(data.telegramChatId || ''),
    };
  } catch {
    return { enabled: false, botToken: '', chatId: '' };
  }
}

export async function saveFormTelegramConfig(
  formId: string,
  config: FormTelegramConfig,
): Promise<void> {
  const safeId = sanitizeId(formId, 'form');
  const path = `formSecrets/${safeId}`;
  try {
    await setDoc(doc(db, 'formSecrets', safeId), {
      formId: safeId,
      telegramEnabled: Boolean(config.enabled),
      telegramBotToken: String(config.botToken || '').trim().slice(0, 180),
      telegramChatId: String(config.chatId || '').trim().slice(0, 80),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// ------------------------------------------------------------------
// Public Form Resolution by Slug (zero collection scraping!)
// ------------------------------------------------------------------
export async function resolvePublicFormBySlug(
  slug: string,
): Promise<{ form: DynamicForm | null; reason: 'ok' | 'not_found' | 'inactive' | 'auth_required' }> {
  const safeSlug = slug.trim().replace(/[^a-zA-Z0-9_\-]/g, '');
  if (!safeSlug) return { form: null, reason: 'not_found' };

  try {
    const slugSnap = await getDoc(doc(db, 'formSlugs', safeSlug));
    if (!slugSnap.exists()) {
      return { form: null, reason: 'not_found' };
    }
    const slugData = slugSnap.data() as { formId: string; isActive: boolean; isPublic: boolean };
    if (!slugData.isActive) {
      return { form: null, reason: 'inactive' };
    }
    const formSnap = await getDoc(doc(db, 'forms', slugData.formId));
    if (!formSnap.exists()) {
      return { form: null, reason: 'not_found' };
    }
    return { form: formSnap.data() as DynamicForm, reason: 'ok' };
  } catch (error) {
    if (error instanceof Error && error.message.toLowerCase().includes('permission')) {
      return { form: null, reason: 'auth_required' };
    }
    return { form: null, reason: 'not_found' };
  }
}

// ------------------------------------------------------------------
// Submissions & Orders
// ------------------------------------------------------------------
export async function fetchSubmissionsForForm(
  formId: string,
  maxRows = 150,
): Promise<FormSubmission[]> {
  const path = `forms/${formId}/submissions`;
  try {
    const q = query(
      collection(db, 'forms', formId, 'submissions'),
      orderBy('submittedAt', 'desc'),
      limit(maxRows),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as FormSubmission);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchAllOrdersAcrossForms(
  forms: DynamicForm[],
  perFormLimit = 60,
): Promise<FormSubmission[]> {
  const lists = await Promise.all(
    forms.map(async (f) => {
      try {
        return await fetchSubmissionsForForm(f.id, perFormLimit);
      } catch {
        return [] as FormSubmission[];
      }
    }),
  );
  const merged = lists.flat();
  merged.sort((a, b) => {
    const ta = a.submittedAt?.toMillis ? a.submittedAt.toMillis() : 0;
    const tb = b.submittedAt?.toMillis ? b.submittedAt.toMillis() : 0;
    return tb - ta;
  });
  return merged;
}

export async function savePublicSubmission(params: {
  form: DynamicForm;
  sanitizedData: Record<string, any>;
  uidValue: string;
  uidSignature: string;
  displayDateTime: string;
  idempotencyKey: string;
  dedupeHash: string;
  submittedByUid?: string;
}): Promise<FormSubmission> {
  const subId = `sub_${Date.now().toString(36)}_${generateSafeSlug(6).toLowerCase()}`;
  const path = `forms/${params.form.id}/submissions/${subId}`;
  const fieldLabels: Record<string, string> = {};
  for (const f of params.form.fields) {
    fieldLabels[f.id] = f.label.slice(0, 120);
  }

  const docPayload: Record<string, any> = {
    id: subId,
    formId: params.form.id,
    formTitle: (params.form.title || params.form.name || 'ফর্ম').slice(0, BLUEPRINT_LIMITS.formTitleMax),
    formSlug: params.form.slug,
    status: 'pending',
    data: JSON.parse(JSON.stringify(params.sanitizedData || {})),
    fieldLabels,
    displayDateTime: (params.displayDateTime || new Date().toLocaleString('en-GB')).slice(0, BLUEPRINT_LIMITS.displayDateMax),
    idempotencyKey: (params.idempotencyKey && params.idempotencyKey.length >= 8
      ? params.idempotencyKey
      : `idk_${Date.now()}_${generateSafeSlug(8)}`
    ).slice(0, BLUEPRINT_LIMITS.idempotencyMax),
    dedupeHash: (params.dedupeHash || subId).slice(0, 128),
    sheetSynced: false,
    notes: '',
    submittedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (params.uidValue) docPayload.uidValue = params.uidValue.slice(0, BLUEPRINT_LIMITS.uidValueMax);
  if (params.uidSignature) docPayload.uidSignature = params.uidSignature.slice(0, 128);
  if (params.submittedByUid) docPayload.submittedByUid = sanitizeId(params.submittedByUid, 'usr');

  try {
    await setDoc(doc(db, 'forms', params.form.id, 'submissions', subId), docPayload);
    const createdSubmission = {
      ...docPayload,
      submittedAt: new Date(),
      updatedAt: new Date(),
    } as FormSubmission;

    // Mirror non-password order status + submitted data summary for exact-ID order history search
    const trackingRaw = params.uidValue || subId;
    const displayData = buildSafeOrderDisplayData({
      data: docPayload.data,
      fieldLabels,
      fields: params.form.fields,
      uidValue: params.uidValue,
    });
    await syncOrderTrackingDoc({
      uidValue: trackingRaw,
      formTitle: docPayload.formTitle,
      status: 'pending',
      displayDateTime: docPayload.displayDateTime,
      displayData,
    });

    return createdSubmission;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

// ------------------------------------------------------------------
// Public Non-PII Order Tracking (exact ID get only, zero PII!)
// ------------------------------------------------------------------
export interface PublicOrderTrackingInfo {
  trackingId: string;
  uidValue: string;
  formTitle: string;
  status: SubmissionStatus;
  displayDateTime: string;
  displayData?: Record<string, string>;
}

export function buildSafeOrderDisplayData(params: {
  data?: Record<string, any>;
  fieldLabels?: Record<string, string>;
  fields?: Array<{ id: string; label?: string; type?: string }>;
  uidValue?: string;
}): Record<string, string> {
  const result: Record<string, string> = {};
  const entries = Object.entries(params.data || {});
  let count = 0;

  for (const [fid, rawVal] of entries) {
    if (count >= 25) break;
    const meta = params.fields?.find((f) => f.id === fid);
    const label = String(params.fieldLabels?.[fid] || meta?.label || fid).trim().slice(0, 60);
    const lowerLabel = label.toLowerCase();

    // Never expose passwords, confirm passwords, or password hashes in public order tracking
    if (
      meta?.type === 'password' ||
      meta?.type === 'confirm_password' ||
      lowerLabel.includes('পাসওয়ার্ড') ||
      lowerLabel.includes('পাসওয়ার্ড') ||
      lowerLabel.includes('password')
    ) {
      continue;
    }

    let formatted = '';
    if (rawVal === null || rawVal === undefined) {
      continue;
    } else if (typeof rawVal === 'boolean') {
      formatted = rawVal ? 'হ্যাঁ' : 'না';
    } else if (Array.isArray(rawVal)) {
      formatted = rawVal.map((item) => String(item)).join(', ');
    } else if (typeof rawVal === 'object') {
      if (rawVal.__kind === 'file' && rawVal.name) {
        formatted = String(rawVal.name);
      } else {
        continue;
      }
    } else {
      const str = String(rawVal).trim();
      if (!str || str.startsWith('scrypt:') || str.startsWith('sha256:')) continue;
      if (params.uidValue && str === params.uidValue) continue;
      formatted = str;
    }

    if (!formatted) continue;
    const uniqueKey = label in result ? `${label} (${count + 1})` : label;
    result[uniqueKey.slice(0, 60)] = formatted.slice(0, 200);
    count += 1;
  }

  return result;
}

export function sanitizeTrackingId(raw: string): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_\-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 128);
}

export async function syncOrderTrackingDoc(params: {
  uidValue: string;
  formTitle: string;
  status: SubmissionStatus;
  displayDateTime: string;
  displayData?: Record<string, string>;
}): Promise<void> {
  const trackingId = sanitizeTrackingId(params.uidValue);
  if (!trackingId) return;
  try {
    const payload: Record<string, any> = {
      trackingId,
      uidValue: String(params.uidValue || trackingId).trim().slice(0, BLUEPRINT_LIMITS.uidValueMax),
      formTitle: String(params.formTitle || 'অনলাইন ফর্ম').trim().slice(0, BLUEPRINT_LIMITS.formTitleMax),
      status: params.status,
      displayDateTime: String(params.displayDateTime || new Date().toLocaleString('en-GB')).slice(0, BLUEPRINT_LIMITS.displayDateMax),
      updatedAt: serverTimestamp(),
    };
    if (params.displayData && Object.keys(params.displayData).length > 0) {
      payload.displayData = params.displayData;
    }
    await setDoc(doc(db, 'orderTracking', trackingId), payload);
  } catch (err) {
    // Non-blocking so submission/admin actions never fail if doc already exists for public user
    console.warn('Order tracking sync skipped:', err);
  }
}

export async function deleteOrderTrackingDoc(uidValue?: string, fallbackId?: string): Promise<void> {
  const trackingId = sanitizeTrackingId(uidValue || fallbackId || '');
  if (!trackingId) return;
  try {
    await deleteDoc(doc(db, 'orderTracking', trackingId));
  } catch {
    // Ignore if tracking doc was never created
  }
}

export async function lookupOrderStatusByUid(rawUid: string): Promise<PublicOrderTrackingInfo | null> {
  const trackingId = sanitizeTrackingId(rawUid);
  if (!trackingId) return null;
  const path = `orderTracking/${trackingId}`;
  try {
    const snap = await getDoc(doc(db, 'orderTracking', trackingId));
    if (!snap.exists()) return null;
    const data = snap.data() as Record<string, any>;
    const rawDisplay =
      data.displayData && typeof data.displayData === 'object' && !Array.isArray(data.displayData)
        ? (data.displayData as Record<string, any>)
        : {};
    const displayData: Record<string, string> = {};
    for (const [k, v] of Object.entries(rawDisplay)) {
      if (v !== null && v !== undefined && String(v).trim()) {
        displayData[String(k)] = String(v);
      }
    }
    return {
      trackingId: String(data.trackingId || trackingId),
      uidValue: String(data.uidValue || rawUid.trim()),
      formTitle: String(data.formTitle || 'অনলাইন ফর্ম'),
      status:
        data.status === 'approved' || data.status === 'rejected'
          ? data.status
          : 'pending',
      displayDateTime: String(data.displayDateTime || '—'),
      displayData,
    };
  } catch (error) {
    if (error instanceof Error && error.message.toLowerCase().includes('permission')) {
      return null;
    }
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function checkDuplicateSubmissionForAdmin(
  formId: string,
  dedupeHash: string,
): Promise<boolean> {
  try {
    const q = query(
      collection(db, 'forms', formId, 'submissions'),
      where('dedupeHash', '==', dedupeHash),
      limit(1),
    );
    const snap = await getDocs(q);
    return !snap.empty;
  } catch {
    return false;
  }
}

export async function updateOrderStatus(
  formId: string,
  submissionId: string,
  status: SubmissionStatus,
  notes?: string,
): Promise<void> {
  const path = `forms/${formId}/submissions/${submissionId}`;
  try {
    const patch: Record<string, any> = {
      status,
      updatedAt: serverTimestamp(),
    };
    if (notes !== undefined) {
      patch.notes = String(notes).slice(0, BLUEPRINT_LIMITS.notesMax);
    }
    await updateDoc(doc(db, 'forms', formId, 'submissions', submissionId), patch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateOrderData(
  formId: string,
  submissionId: string,
  data: Record<string, any>,
  notes: string,
  status: SubmissionStatus,
): Promise<void> {
  const path = `forms/${formId}/submissions/${submissionId}`;
  try {
    await updateDoc(doc(db, 'forms', formId, 'submissions', submissionId), {
      data: JSON.parse(JSON.stringify(data)),
      notes: String(notes || '').slice(0, BLUEPRINT_LIMITS.notesMax),
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteOrder(formId: string, submissionId: string): Promise<void> {
  const path = `forms/${formId}/submissions/${submissionId}`;
  try {
    await deleteDoc(doc(db, 'forms', formId, 'submissions', submissionId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function markSubmissionsSynced(
  formId: string,
  items: Array<{ id: string; rowNumber: number }>,
): Promise<void> {
  if (items.length === 0) return;
  const path = `forms/${formId}/submissions`;
  try {
    const batch = writeBatch(db);
    for (const item of items) {
      batch.update(doc(db, 'forms', formId, 'submissions', item.id), {
        sheetSynced: true,
        sheetRowNumber: item.rowNumber,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ------------------------------------------------------------------
// Global App Settings
// ------------------------------------------------------------------
export async function fetchAppSettings(): Promise<AppSettings | null> {
  const path = 'settings/app';
  try {
    const snap = await getDoc(doc(db, 'settings', 'app'));
    return snap.exists() ? (snap.data() as AppSettings) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveAppSettings(
  settings: Partial<AppSettings>,
  updatedBy: string,
): Promise<void> {
  const path = 'settings/app';
  try {
    await setDoc(
      doc(db, 'settings', 'app'),
      {
        brandName: String(settings.brandName || 'ফর্মফ্লো').slice(0, 120),
        masterSpreadsheetId: String(settings.masterSpreadsheetId || '').slice(0, 128),
        masterSpreadsheetUrl: String(settings.masterSpreadsheetUrl || '').slice(0, 300),
        masterSpreadsheetTitle: String(settings.masterSpreadsheetTitle || '').slice(0, 160),
        defaultSheetMode: settings.defaultSheetMode === 'worksheet' ? 'worksheet' : 'spreadsheet',
        defaultUidPrefix: String(settings.defaultUidPrefix || 'ORD').slice(0, 20),
        defaultUidFormat: String(settings.defaultUidFormat || '{PREFIX}-{YYYY}-{RAND6}').slice(0, 64),
        ...(settings.appsScriptUrl !== undefined
          ? { appsScriptUrl: String(settings.appsScriptUrl || '').trim().slice(0, 300) }
          : {}),
        updatedBy: sanitizeId(updatedBy, 'admin'),
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
