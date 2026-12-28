export type FieldType =
  | 'text'
  | 'number'
  | 'mobile'
  | 'email'
  | 'password'
  | 'dropdown'
  | 'radio'
  | 'checkbox'
  | 'date'
  | 'file'
  | 'image'
  | 'textarea'
  | 'auto_id'
  | 'confirm_id'
  | 'confirm_password';

export type AutoIdCategory =
  | 'new_uid'
  | 'order_id'
  | 'customer_id'
  | 'application_id'
  | 'custom';

export type SubmissionStatus = 'pending' | 'approved' | 'rejected';

export interface FieldValidation {
  minLength?: number;
  maxLength?: number;
  min?: number;
  max?: number;
  pattern?: string;
  patternMessage?: string;
  allowedFileTypes?: string[];
  maxFileSizeMB?: number;
}

export interface FieldDesign {
  width: 'full' | 'half';
  helpText?: string;
  align?: 'left' | 'center';
}

export interface FormField {
  id: string;
  type: FieldType;
  label: string;
  placeholder?: string;
  required: boolean;
  options?: string[];
  defaultValue?: string;
  validation?: FieldValidation;
  design?: FieldDesign;
  /** For auto_id fields: custom format config */
  autoIdCategory?: AutoIdCategory;
  autoIdPrefix?: string;
  autoIdFormat?: string;
  autoIdLength?: number;
  /** For confirm_id fields: which auto_id field ID it must match */
  matchFieldId?: string;
  /** Sheet column header override */
  sheetColumnName?: string;
}

export interface FormDesign {
  primaryColor: string;
  surfaceStyle: 'clean' | 'bordered' | 'soft';
  layoutWidth: 'narrow' | 'standard' | 'wide';
  buttonLabel: string;
  bannerSubtitle: string;
  successMessage: string;
  showProgressBar: boolean;
  headerStyle?: 'portal' | 'bar' | 'solid' | 'soft' | 'chat';
  headerAlign?: 'left' | 'center';
  headerLogoUrl?: string;
}

export interface FormUidConfig {
  enabled: boolean;
  idType: AutoIdCategory;
  prefix: string;
  formatPattern: string;
  randomLength: number;
}

export interface FormSheetConfig {
  connected: boolean;
  mode: 'spreadsheet' | 'worksheet';
  spreadsheetId: string;
  spreadsheetUrl: string;
  sheetTitle: string;
  sheetId?: number;
  syncedColumns: string[];
  lastSyncedAt?: string;
  appsScriptUrl?: string;
}

export interface FormTelegramConfig {
  enabled: boolean;
  botToken: string;
  chatId: string;
}

export interface DynamicForm {
  id: string;
  slug: string;
  name: string;
  title: string;
  description?: string;
  category?: string;
  isActive: boolean;
  isPublic: boolean;
  preventDuplicates?: boolean;
  ownerId: string;
  fields: FormField[];
  design: FormDesign;
  uidConfig: FormUidConfig;
  sheetConfig: FormSheetConfig;
  createdAt?: any;
  updatedAt?: any;
}

export interface FormSlugDoc {
  slug: string;
  formId: string;
  isActive: boolean;
  isPublic: boolean;
  ownerId: string;
  createdAt?: any;
}

export interface FileAttachmentMeta {
  __kind: 'file';
  name: string;
  size: number;
  type: string;
  previewDataUrl?: string;
  driveUrl?: string;
  driveFileId?: string;
}

export type SubmissionFieldValue =
  | string
  | number
  | boolean
  | string[]
  | FileAttachmentMeta
  | null;

export interface FormSubmission {
  id: string;
  formId: string;
  formTitle: string;
  formSlug: string;
  uidValue?: string;
  uidSignature?: string;
  status: SubmissionStatus;
  data: Record<string, SubmissionFieldValue>;
  fieldLabels?: Record<string, string>;
  displayDateTime: string;
  idempotencyKey: string;
  dedupeHash?: string;
  sheetSynced: boolean;
  sheetRowNumber?: number;
  notes?: string;
  submittedByUid?: string;
  submittedAt?: any;
  updatedAt?: any;
}

export interface AppSettings {
  brandName: string;
  masterSpreadsheetId?: string;
  masterSpreadsheetUrl?: string;
  masterSpreadsheetTitle?: string;
  defaultSheetMode: 'spreadsheet' | 'worksheet';
  defaultUidPrefix?: string;
  defaultUidFormat?: string;
  appsScriptUrl?: string;
  updatedBy?: string;
  updatedAt?: any;
}

export interface GeneratedUidPayload {
  uid: string;
  signature: string;
  issuedAt: number;
  formatUsed: string;
}

export type AdminNavSection =
  | 'overview'
  | 'forms'
  | 'builder'
  | 'orders'
  | 'livechat'
  | 'sheets'
  | 'templates'
  | 'settings';

export type LiveChatStatus = 'open' | 'pending' | 'resolved';
export type LiveChatSender = 'visitor' | 'agent' | 'system';
export type LiveChatMessageType = 'text' | 'btn' | 'image' | 'checklist' | 'form_link';

export interface LiveChatSession {
  id: string;
  formId?: string;
  formTitle: string;
  visitorName: string;
  visitorContact?: string;
  topic?: string;
  status: LiveChatStatus;
  lastMessage: string;
  lastSender: LiveChatSender;
  unreadByAdmin: number;
  unreadByVisitor: number;
  visitorTyping?: boolean;
  agentTyping?: boolean;
  createdAt?: any;
  updatedAt?: any;
}

export interface LiveChatMessage {
  id: string;
  sessionId: string;
  sender: LiveChatSender;
  senderName: string;
  text: string;
  messageType: LiveChatMessageType;
  imageDataUrl?: string;
  formSlug?: string;
  formTitle?: string;
  createdAt?: any;
}

export interface AutoFormRule {
  id: string;
  keywords: string;
  formSlug: string;
  formTitle: string;
  prompt?: string;
  enabled: boolean;
}

export interface LiveChatSettings {
  id: string;
  brandTitle: string;
  agentLabel: string;
  welcomeHeading: string;
  welcomeSubtitle?: string;
  welcomeBody?: string;
  replyHint?: string;
  extraAgentsCount: number;
  primaryColor: string;
  isOnline: boolean;
  autoFormEnabled?: boolean;
  welcomeAutoFormSlug?: string;
  welcomeAutoFormTitle?: string;
  welcomeAutoFormPrompt?: string;
  autoFormRules?: AutoFormRule[];
  sheetSyncEnabled?: boolean;
  sheetTitle?: string;
  sheetAppsScriptUrl?: string;
  updatedAt?: any;
}
