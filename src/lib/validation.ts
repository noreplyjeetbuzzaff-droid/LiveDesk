import type { DynamicForm, FormField, SubmissionFieldValue } from '../types/form';

/** Exact regex patterns mirrored from firebase-blueprint.json */
export const ID_PATTERN = /^[a-zA-Z0-9_\-]+$/;
export const SLUG_PATTERN = /^[a-zA-Z0-9_\-]+$/;
export const BD_MOBILE_PATTERN = /^(\+?88)?01[3-9]\d{8}$/;
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export const BLUEPRINT_LIMITS = {
  formNameMax: 120,
  formTitleMax: 180,
  formDescMax: 1000,
  formCategoryMax: 80,
  slugMax: 64,
  fieldsMax: 50,
  uidValueMax: 80,
  notesMax: 1000,
  displayDateMax: 64,
  idempotencyMax: 128,
} as const;

export function sanitizeId(raw: string, fallbackPrefix = 'item'): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 100);
  return cleaned || `${fallbackPrefix}_${Date.now()}`;
}

export function generateSafeSlug(length = 8): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let result = '';
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
    for (let i = 0; i < length; i++) {
      result += chars[bytes[i] % chars.length];
    }
  } else {
    for (let i = 0; i < length; i++) {
      result += chars[Math.floor(Math.random() * chars.length)];
    }
  }
  return result;
}

export function validateDynamicField(
  field: FormField,
  value: SubmissionFieldValue,
  allValues: Record<string, SubmissionFieldValue>,
  fields: FormField[],
): string | null {
  const label = field.label || 'এই ফিল্ড';

  // Confirm UID matching rule
  if (field.type === 'confirm_id') {
    const strVal = typeof value === 'string' ? value.trim() : '';
    if (field.required && !strVal) {
      return `${label} পূরণ করা আবশ্যক।`;
    }
    const targetField = field.matchFieldId
      ? fields.find((f) => f.id === field.matchFieldId)
      : fields.find((f) => f.type === 'auto_id');
    const expected = targetField && typeof allValues[targetField.id] === 'string'
      ? (allValues[targetField.id] as string).trim()
      : '';
    if (strVal && expected && strVal !== expected) {
      return `${label} অবশ্যই ${targetField?.label || 'New UID'}-এর সাথে হুবহু মিলতে হবে।`;
    }
    return null;
  }

  // Confirm Password matching rule
  if (field.type === 'confirm_password') {
    const strVal = typeof value === 'string' ? value.trim() : '';
    if (field.required && !strVal) {
      return `${label} পূরণ করা আবশ্যক।`;
    }
    const targetField = field.matchFieldId
      ? fields.find((f) => f.id === field.matchFieldId)
      : fields.filter((f) => f.type === 'password').slice(-1)[0];
    const expected = targetField && typeof allValues[targetField.id] === 'string'
      ? (allValues[targetField.id] as string).trim()
      : '';
    if (strVal && expected && strVal !== expected) {
      return `${label} অবশ্যই ${targetField?.label || 'নতুন পাসওয়ার্ড'}-এর সাথে হুবহু মিলতে হবে।`;
    }
    return null;
  }

  // Checkbox array or boolean
  if (field.type === 'checkbox') {
    if (field.required) {
      if (field.options && field.options.length > 0) {
        if (!Array.isArray(value) || value.length === 0) {
          return `${label} থেকে অন্তত একটি অপশন নির্বাচন করুন।`;
        }
      } else if (value !== true) {
        return `${label} অনুমোদন করা আবশ্যক।`;
      }
    }
    return null;
  }

  // File / Image
  if (field.type === 'file' || field.type === 'image') {
    if (field.required) {
      if (!value || (typeof value === 'object' && !Array.isArray(value) && !value.name)) {
        return `${label} আপলোড করা আবশ্যক।`;
      }
    }
    return null;
  }

  const strVal =
    typeof value === 'string'
      ? value.trim()
      : typeof value === 'number'
      ? String(value)
      : '';

  if (field.required && !strVal) {
    return `${label} পূরণ করা আবশ্যক।`;
  }

  if (!strVal) return null;

  if (field.type === 'email' && !EMAIL_PATTERN.test(strVal)) {
    return `সঠিক ইমেইল ঠিকানা লিখুন।`;
  }

  if (field.type === 'mobile' && !BD_MOBILE_PATTERN.test(strVal.replace(/[\s\-]/g, ''))) {
    return `সঠিক মোবাইল নম্বর লিখুন (যেমন: 017XXXXXXXX)।`;
  }

  if (field.type === 'number') {
    const num = Number(strVal);
    if (Number.isNaN(num)) {
      return `${label}-এ সঠিক সংখ্যা লিখুন।`;
    }
    if (field.validation?.min !== undefined && num < field.validation.min) {
      return `${label} কমপক্ষে ${field.validation.min} হতে হবে।`;
    }
    if (field.validation?.max !== undefined && num > field.validation.max) {
      return `${label} সর্বোচ্চ ${field.validation.max} হতে পারবে।`;
    }
  }

  if (field.validation?.minLength && strVal.length < field.validation.minLength) {
    return `${label} কমপক্ষে ${field.validation.minLength} অক্ষরের হতে হবে।`;
  }
  if (field.validation?.maxLength && strVal.length > field.validation.maxLength) {
    return `${label} সর্বোচ্চ ${field.validation.maxLength} অক্ষরের হতে পারবে।`;
  }
  if (field.validation?.pattern) {
    try {
      const rx = new RegExp(field.validation.pattern);
      if (!rx.test(strVal)) {
        return field.validation.patternMessage || `${label}-এর ফরম্যাট সঠিক নয়।`;
      }
    } catch {
      // Ignore malformed custom regex
    }
  }

  return null;
}

export function validateAllFormFields(
  form: DynamicForm,
  values: Record<string, SubmissionFieldValue>,
): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const field of form.fields) {
    const err = validateDynamicField(field, values[field.id] ?? '', values, form.fields);
    if (err) errors[field.id] = err;
  }
  return errors;
}

export function formatValueForDisplay(val: SubmissionFieldValue): string {
  if (val === null || val === undefined || val === '') return '—';
  if (typeof val === 'boolean') return val ? 'হ্যাঁ' : 'না';
  if (Array.isArray(val)) return val.length > 0 ? val.join(', ') : '—';
  if (typeof val === 'object' && val.__kind === 'file') {
    const kb = Math.max(1, Math.round(val.size / 1024));
    return `${val.name} (${kb} KB)`;
  }
  return String(val);
}

export function formatValueForSheet(val: SubmissionFieldValue): string {
  if (val === null || val === undefined || val === '') return '';
  if (typeof val === 'boolean') return val ? 'হ্যাঁ' : 'না';
  if (Array.isArray(val)) return val.join(', ');
  if (typeof val === 'object' && val.__kind === 'file') {
    return `${val.name} (${Math.max(1, Math.round(val.size / 1024))} KB)`;
  }
  const s = String(val);
  // Mitigate CSV/Google Sheets formula injection on user-supplied values
  if (/^[=+\-@\t\r]/.test(s)) {
    return `'${s}`;
  }
  return s;
}

export function formatDhakaDateTime(date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Dhaka',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

export function getStatusLabelBn(status: string): string {
  switch (status) {
    case 'approved':
      return 'অনুমোদিত';
    case 'rejected':
      return 'বাতিল';
    default:
      return 'অপেক্ষমাণ';
  }
}

export function compressImageToDataUrl(
  file: File,
  maxDim = 640,
  quality = 0.65,
): Promise<string | undefined> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(undefined);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        resolve(dataUrl.length <= 155000 ? dataUrl : undefined);
      };
      img.onerror = () => resolve(undefined);
      img.src = String(reader.result);
    };
    reader.onerror = () => resolve(undefined);
    reader.readAsDataURL(file);
  });
}

export function cleanSubmitButtonLabel(raw?: string): string {
  const txt = String(raw || '').trim();
  if (!txt) return 'Submit';
  if (/অর্ডার|পেমেন্ট|order|payment/i.test(txt)) return 'Submit';
  return txt;
}

