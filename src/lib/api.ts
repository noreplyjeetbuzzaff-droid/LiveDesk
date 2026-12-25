import type { DynamicForm, GeneratedUidPayload } from '../types/form';
import { getAccessToken } from './firebase';

function getAuthHeaders(): Record<string, string> {
  const token = getAccessToken();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

export async function requestServerUid(params: {
  formId: string;
  fieldId: string;
  formatPattern?: string;
  prefix?: string;
  randomLength?: number;
}): Promise<GeneratedUidPayload> {
  const res = await fetch('/api/uid/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || 'ইউনিক আইডি তৈরি করতে ব্যর্থ হয়েছে।');
  }
  return data as GeneratedUidPayload;
}

export async function validateSubmissionOnServer(params: {
  formId: string;
  fields: DynamicForm['fields'];
  values: Record<string, any>;
  uidTokens: Record<string, { uid: string; signature: string; issuedAt: number }>;
  idempotencyKey: string;
  preventDuplicates?: boolean;
}): Promise<{
  ok: boolean;
  sanitizedData: Record<string, any>;
  uidValue: string;
  uidSignature: string;
  dedupeHash: string;
  displayDateTime: string;
  fieldErrors?: Record<string, string>;
  error?: string;
}> {
  const res = await fetch('/api/submissions/validate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (!res.ok) {
    return {
      ok: false,
      sanitizedData: {},
      uidValue: '',
      uidSignature: '',
      dedupeHash: '',
      displayDateTime: '',
      fieldErrors: data?.fieldErrors,
      error: data?.error || 'তথ্য যাচাইকরণে সমস্যা হয়েছে।',
    };
  }
  return data;
}

export async function createFormSpreadsheet(params: {
  title: string;
  sheetTitle: string;
  fields: DynamicForm['fields'];
}): Promise<{
  spreadsheetId: string;
  spreadsheetUrl: string;
  sheetTitle: string;
  sheetId: number;
  headers: string[];
}> {
  const res = await fetch('/api/sheets/create-spreadsheet', {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (!res.ok) {
    const err = new Error(data?.error || 'নতুন Google Sheet তৈরি করা যায়নি।');
    (err as any).status = res.status;
    throw err;
  }
  return data;
}

export async function addFormWorksheet(params: {
  spreadsheetId: string;
  sheetTitle: string;
  fields: DynamicForm['fields'];
}): Promise<{
  spreadsheetId: string;
  spreadsheetUrl: string;
  sheetTitle: string;
  sheetId: number;
  headers: string[];
}> {
  const res = await fetch('/api/sheets/add-worksheet', {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (!res.ok) {
    const err = new Error(data?.error || 'নতুন Worksheet তৈরি করা যায়নি।');
    (err as any).status = res.status;
    throw err;
  }
  return data;
}

export async function fetchSpreadsheetMetadata(spreadsheetId: string): Promise<{
  spreadsheetId: string;
  spreadsheetUrl: string;
  properties: { title: string };
  sheets: Array<{ properties: { sheetId: number; title: string } }>;
}> {
  const res = await fetch(
    `/api/sheets/metadata?spreadsheetId=${encodeURIComponent(spreadsheetId)}`,
    { headers: getAuthHeaders() },
  );
  const data = await res.json();
  if (!res.ok) {
    const err = new Error(data?.error || 'Spreadsheet তথ্য আনা যায়নি।');
    (err as any).status = res.status;
    throw err;
  }
  return data;
}

export async function syncSheetHeaders(params: {
  spreadsheetId: string;
  sheetTitle: string;
  fields: DynamicForm['fields'];
}): Promise<{ headers: string[]; addedColumns: number }> {
  const res = await fetch('/api/sheets/sync-headers', {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (!res.ok) {
    const err = new Error(data?.error || 'Google Sheets কলাম আপডেট করা যায়নি।');
    (err as any).status = res.status;
    throw err;
  }
  return data;
}

export async function syncSubmissionsBatchToSheet(params: {
  spreadsheetId: string;
  sheetTitle: string;
  fields: DynamicForm['fields'];
  submissions: Array<{
    id: string;
    uidValue?: string;
    displayDateTime: string;
    status: string;
    data: Record<string, any>;
    fieldLabels?: Record<string, string>;
  }>;
}): Promise<{
  synced: Array<{ id: string; rowNumber: number; alreadyExists: boolean }>;
  appendedCount: number;
  skipped: number;
  headers: string[];
}> {
  const res = await fetch('/api/sheets/sync-batch', {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (!res.ok) {
    const err = new Error(data?.error || 'Google Sheets-এ অর্ডার সিঙ্ক করা যায়নি।');
    (err as any).status = res.status;
    throw err;
  }
  return data;
}

export async function updateSheetRowStatus(params: {
  spreadsheetId: string;
  sheetTitle: string;
  submissionId: string;
  status: string;
}): Promise<{ ok: boolean; rowNumber: number; statusLabel: string }> {
  const res = await fetch('/api/sheets/update-status', {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (!res.ok) {
    const err = new Error(data?.error || 'Google Sheet-এ স্ট্যাটাস আপডেট করা যায়নি।');
    (err as any).status = res.status;
    throw err;
  }
  return data;
}
