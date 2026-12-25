import type { DynamicForm, FormSubmission } from '../types/form';
import { formatValueForSheet, getStatusLabelBn } from './validation';

function csvEscape(cell: string): string {
  const clean = /^[=+\-@\t\r]/.test(cell) ? `'${cell}` : cell;
  if (/[",\n\r]/.test(clean)) {
    return `"${clean.replace(/"/g, '""')}"`;
  }
  return clean;
}

export function exportOrdersToCsv(
  submissions: FormSubmission[],
  forms: DynamicForm[],
  filename = 'orders-export.csv',
): void {
  const fieldHeaders: string[] = [];
  const seen = new Set<string>();

  for (const sub of submissions) {
    const labels = sub.fieldLabels || {};
    const form = forms.find((f) => f.id === sub.formId);
    if (form) {
      for (const f of form.fields) {
        if (!seen.has(f.label)) {
          seen.add(f.label);
          fieldHeaders.push(f.label);
        }
      }
    }
    for (const label of Object.values(labels)) {
      if (label && !seen.has(label)) {
        seen.add(label);
        fieldHeaders.push(label);
      }
    }
  }

  const headers = [
    'Submission ID',
    'ফর্মের নাম',
    'UID / Order ID',
    'তারিখ ও সময়',
    'অবস্থা',
    'Sheet সিঙ্ক',
    'অ্যাডমিন নোট',
    ...fieldHeaders,
  ];

  const rows = submissions.map((sub) => {
    const form = forms.find((f) => f.id === sub.formId);
    const labelToVal = new Map<string, string>();
    if (form) {
      for (const f of form.fields) {
        labelToVal.set(f.label, formatValueForSheet(sub.data[f.id]));
      }
    }
    if (sub.fieldLabels) {
      for (const [fid, label] of Object.entries(sub.fieldLabels)) {
        if (!labelToVal.has(label)) {
          labelToVal.set(label, formatValueForSheet(sub.data[fid]));
        }
      }
    }

    return [
      sub.id,
      sub.formTitle,
      sub.uidValue || '',
      sub.displayDateTime,
      getStatusLabelBn(sub.status),
      sub.sheetSynced ? 'হ্যাঁ' : 'না',
      sub.notes || '',
      ...fieldHeaders.map((h) => labelToVal.get(h) || ''),
    ];
  });

  // Prepend UTF-8 BOM so Microsoft Excel renders Bengali script properly
  const csvContent =
    '\uFEFF' +
    [headers, ...rows].map((row) => row.map((c) => csvEscape(String(c ?? ''))).join(',')).join('\r\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
