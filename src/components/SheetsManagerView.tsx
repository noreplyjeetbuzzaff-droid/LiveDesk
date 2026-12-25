import { useState } from 'react';
import { ExternalLink, FileSpreadsheet, Plus, RefreshCw, ShieldAlert } from 'lucide-react';
import type { AppSettings, DynamicForm, FormSubmission } from '../types/form';

import { DEFAULT_APPS_SCRIPT_URL, DEFAULT_SPREADSHEET_URL, resolveAppsScriptUrl } from '../lib/api';

interface SheetsManagerViewProps {
  forms: DynamicForm[];
  orders: FormSubmission[];
  settings: AppSettings | null;
  hasGoogleToken: boolean;
  onReconnectGoogle: () => void;
  onConnectViaAppsScript: (form: DynamicForm) => Promise<void>;
  onCreateDedicatedSheet: (form: DynamicForm) => Promise<void>;
  onAddWorksheetToMaster: (form: DynamicForm, masterId: string) => Promise<void>;
  onSyncHeaders: (form: DynamicForm) => Promise<void>;
  onSyncOrders: (form: DynamicForm) => Promise<void>;
  onSaveMasterSheet: (spreadsheetIdOrUrl: string) => Promise<void>;
}

function extractSpreadsheetId(input: string): string {
  const trimmed = input.trim();
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9_\-]+)/);
  return match ? match[1] : trimmed;
}

export function SheetsManagerView({
  forms,
  orders,
  settings,
  hasGoogleToken,
  onReconnectGoogle,
  onConnectViaAppsScript,
  onCreateDedicatedSheet,
  onAddWorksheetToMaster,
  onSyncHeaders,
  onSyncOrders,
  onSaveMasterSheet,
}: SheetsManagerViewProps) {
  const activeScriptUrl = resolveAppsScriptUrl(settings?.appsScriptUrl || DEFAULT_APPS_SCRIPT_URL);
  const [masterInput, setMasterInput] = useState(settings?.masterSpreadsheetId || '');
  const [busyFormId, setBusyFormId] = useState<string | null>(null);
  const [savingMaster, setSavingMaster] = useState(false);

  const handleSaveMaster = async () => {
    const id = extractSpreadsheetId(masterInput);
    if (!id) return;
    setSavingMaster(true);
    try {
      await onSaveMasterSheet(id);
    } finally {
      setSavingMaster(false);
    }
  };

  const runAction = async (formId: string, fn: () => Promise<void>) => {
    setBusyFormId(formId);
    try {
      await fn();
    } finally {
      setBusyFormId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="pb-5 border-b border-slate-200 dark:border-slate-800">
        <h2 className="text-2xl font-bold text-slate-900 dark:text-white">
          Google Sheets ইন্টিগ্রেশন
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          প্রতিটি ফর্মের জন্য আলাদা Google Sheet অথবা একটি মাস্টার ফাইলে আলাদা Worksheet ট্যাব যুক্ত করুন।
        </p>
      </div>

      {/* Apps Script Active Integration Block */}
      <div className="bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <p className="text-sm font-semibold text-emerald-900 dark:text-emerald-200">
            Google Apps Script সংযুক্ত আছে (OAuth পপ-আপ ছাড়াই স্বয়ংক্রিয় সিঙ্ক)
          </p>
          <p className="text-xs text-emerald-800/90 dark:text-emerald-300/90 font-mono truncate">
            {activeScriptUrl}
          </p>
        </div>
        <a
          href={settings?.masterSpreadsheetUrl || DEFAULT_SPREADSHEET_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-medium whitespace-nowrap shrink-0"
        >
          Google Sheet খুলুন <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </div>

      {!hasGoogleToken && (
        <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
            <p className="text-xs text-amber-900 dark:text-amber-200">
              ঐচ্ছিক: প্রতিটি ফর্মের জন্য আলাদা Google Sheet ফাইল বানাতে চাইলে Google OAuth পুনরায় সংযুক্ত করুন। Apps Script দিয়ে সব ফর্মের ট্যাব ও অর্ডার সরাসরি সিঙ্ক হবে।
            </p>
          </div>
          <button
            type="button"
            onClick={onReconnectGoogle}
            className="px-3.5 py-1.5 rounded-lg border border-amber-400 dark:border-amber-700 text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/40 text-xs font-medium whitespace-nowrap shrink-0"
          >
            OAuth সংযুক্ত করুন
          </button>
        </div>
      )}

      {/* Master Spreadsheet Setup (for Worksheet-per-form mode) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div>
          <h3 className="text-base font-semibold text-slate-900 dark:text-white">
            মাস্টার Google Spreadsheet (ঐচ্ছিক — Worksheet মোডের জন্য)
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            একটি নির্দিষ্ট Spreadsheet-এ প্রতিটি ফর্মের জন্য আলাদা ট্যাব (Worksheet) রাখতে চাইলে তার URL বা ID দিন।
          </p>
        </div>
        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={masterInput}
            onChange={(e) => setMasterInput(e.target.value)}
            placeholder="https://docs.google.com/spreadsheets/d/... অথবা Spreadsheet ID"
            className="flex-1 min-w-0 px-3.5 py-2.5 text-sm font-mono bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white"
          />
          <button
            type="button"
            onClick={handleSaveMaster}
            disabled={savingMaster || !hasGoogleToken || !masterInput.trim()}
            className="px-4 py-2.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium whitespace-nowrap disabled:opacity-50"
          >
            {savingMaster ? 'যাচাই হচ্ছে...' : 'মাস্টার শিট সংযুক্ত করুন'}
          </button>
        </div>
        {settings?.masterSpreadsheetId && (
          <div className="text-xs text-emerald-700 dark:text-emerald-400 flex items-center gap-2 flex-wrap">
            <span>সংযুক্ত ফাইল: {settings.masterSpreadsheetTitle || settings.masterSpreadsheetId}</span>
            {settings.masterSpreadsheetUrl && (
              <a
                href={settings.masterSpreadsheetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 underline"
              >
                ওপেন করুন <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>
        )}
      </div>

      {/* Per-Form Sheet Cards */}
      <div className="space-y-3">
        <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-300">
          ফর্ম অনুযায়ী Google Sheets ম্যাপিং
        </h3>

        {forms.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center text-sm text-slate-500 dark:text-slate-400">
            প্রথমে অন্তত একটি ফর্ম তৈরি করুন, তারপর এখানে Google Sheet যুক্ত করতে পারবেন।
          </div>
        ) : (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
            {forms.map((form) => {
              const formOrders = orders.filter((o) => o.formId === form.id);
              const unsynced = formOrders.filter((o) => !o.sheetSynced).length;
              const isBusy = busyFormId === form.id;
              return (
                <div
                  key={form.id}
                  className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <FileSpreadsheet
                        className={`w-4 h-4 shrink-0 ${
                          form.sheetConfig?.connected
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-slate-400'
                        }`}
                      />
                      <span className="text-sm font-semibold text-slate-900 dark:text-white">
                        {form.name}
                      </span>
                      <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        · {formOrders.length}টি অর্ডার
                        {unsynced > 0 ? ` (${unsynced}টি অসিঙ্কড)` : ''}
                      </span>
                    </div>

                    {form.sheetConfig?.connected ? (
                      <p className="text-xs text-slate-600 dark:text-slate-400 flex items-center gap-2 flex-wrap">
                        <span>
                          ট্যাব: <strong className="text-slate-800 dark:text-slate-200">{form.sheetConfig.sheetTitle}</strong>
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{form.sheetConfig.mode === 'worksheet' ? 'Worksheet মোড' : 'আলাদা Google Sheet'}</span>
                        {form.sheetConfig.spreadsheetUrl && (
                          <>
                            <span aria-hidden="true">·</span>
                            <a
                              href={form.sheetConfig.spreadsheetUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-400 hover:underline"
                            >
                              Sheet খুলুন <ExternalLink className="w-3 h-3" />
                            </a>
                          </>
                        )}
                      </p>
                    ) : (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        এখনো কোনো Google Sheet সংযুক্ত নেই।
                      </p>
                    )}
                  </div>

                  <div className="flex items-center flex-wrap gap-2 shrink-0">
                    {!form.sheetConfig?.connected ? (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => runAction(form.id, () => onConnectViaAppsScript(form))}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium disabled:opacity-50 whitespace-nowrap"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          {isBusy ? 'সংযুক্ত হচ্ছে...' : 'Apps Script ট্যাব যুক্ত করুন'}
                        </button>
                        {hasGoogleToken && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => runAction(form.id, () => onCreateDedicatedSheet(form))}
                            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                          >
                            আলাদা Sheet তৈরি
                          </button>
                        )}
                        {hasGoogleToken && settings?.masterSpreadsheetId && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              runAction(form.id, () =>
                                onAddWorksheetToMaster(form, settings.masterSpreadsheetId!),
                              )
                            }
                            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                          >
                            মাস্টারে ট্যাব যোগ
                          </button>
                        )}
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => runAction(form.id, () => onSyncHeaders(form))}
                          className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                        >
                          কলাম আপডেট
                        </button>
                        <button
                          type="button"
                          disabled={isBusy || formOrders.length === 0}
                          onClick={() => runAction(form.id, () => onSyncOrders(form))}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium disabled:opacity-50 whitespace-nowrap"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${isBusy ? 'animate-spin' : ''}`} />
                          {isBusy ? 'সিঙ্ক হচ্ছে...' : unsynced > 0 ? `অর্ডার সিঙ্ক (${unsynced})` : 'পুনরায় সিঙ্ক'}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
