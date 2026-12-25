import type { DynamicForm, FieldType, FormField } from '../types/form';

export interface FieldPaletteItem {
  type: FieldType;
  labelBn: string;
  descriptionBn: string;
  defaultLabel: string;
  defaultPlaceholder: string;
  category: 'basic' | 'choice' | 'media' | 'smart';
}

export const FIELD_PALETTE: FieldPaletteItem[] = [
  {
    type: 'text',
    labelBn: 'টেক্সট ইনপুট',
    descriptionBn: 'নাম, ঠিকানা বা ছোট লেখা',
    defaultLabel: 'পূর্ণ নাম',
    defaultPlaceholder: 'আপনার নাম লিখুন',
    category: 'basic',
  },
  {
    type: 'number',
    labelBn: 'সংখ্যা (Number)',
    descriptionBn: 'পরিমাণ, বয়স বা মূল্য',
    defaultLabel: 'পরিমাণ',
    defaultPlaceholder: 'যেমন: ১',
    category: 'basic',
  },
  {
    type: 'mobile',
    labelBn: 'মোবাইল নম্বর',
    descriptionBn: 'বাংলাদেশি ফোন যাচাইসহ',
    defaultLabel: 'মোবাইল নম্বর',
    defaultPlaceholder: '017XXXXXXXX',
    category: 'basic',
  },
  {
    type: 'email',
    labelBn: 'ইমেইল ঠিকানা',
    descriptionBn: 'স্বয়ংক্রিয় ইমেইল যাচাই',
    defaultLabel: 'ইমেইল ঠিকানা',
    defaultPlaceholder: 'example@mail.com',
    category: 'basic',
  },
  {
    type: 'password',
    labelBn: 'পাসওয়ার্ড',
    descriptionBn: 'সার্ভারে হ্যাশড সংরক্ষণ',
    defaultLabel: 'পাসওয়ার্ড',
    defaultPlaceholder: 'কমপক্ষে ৬ অক্ষর',
    category: 'basic',
  },
  {
    type: 'textarea',
    labelBn: 'বিস্তারিত লেখা',
    descriptionBn: 'ঠিকানা বা মন্তব্যের জন্য',
    defaultLabel: 'বিস্তারিত ঠিকানা / মন্তব্য',
    defaultPlaceholder: 'বিস্তারিত লিখুন...',
    category: 'basic',
  },
  {
    type: 'date',
    labelBn: 'তারিখ (Date Picker)',
    descriptionBn: 'ক্যালেন্ডার থেকে তারিখ',
    defaultLabel: 'পছন্দের তারিখ',
    defaultPlaceholder: '',
    category: 'basic',
  },
  {
    type: 'dropdown',
    labelBn: 'ড্রপডাউন মেনু',
    descriptionBn: 'তালিকা থেকে একটি বাছাই',
    defaultLabel: 'বিভাগ / পণ্য নির্বাচন',
    defaultPlaceholder: 'একটি অপশন নির্বাচন করুন',
    category: 'choice',
  },
  {
    type: 'radio',
    labelBn: 'রেডিও বাটন',
    descriptionBn: 'একাধিক থেকে একটি পছন্দ',
    defaultLabel: 'পেমেন্ট মাধ্যম',
    defaultPlaceholder: '',
    category: 'choice',
  },
  {
    type: 'checkbox',
    labelBn: 'চেকবক্স',
    descriptionBn: 'একাধিক বা শর্তাবলি অনুমোদন',
    defaultLabel: 'আমি সকল শর্তাবলিতে সম্মত',
    defaultPlaceholder: '',
    category: 'choice',
  },
  {
    type: 'file',
    labelBn: 'ফাইল আপলোড',
    descriptionBn: 'PDF, DOC বা ডকুমেন্ট',
    defaultLabel: 'ডকুমেন্ট আপলোড করুন',
    defaultPlaceholder: '',
    category: 'media',
  },
  {
    type: 'image',
    labelBn: 'ছবি আপলোড',
    descriptionBn: 'JPG, PNG স্ক্রিনশট বা ছবি',
    defaultLabel: 'ছবি / পেমেন্ট স্ক্রিনশট',
    defaultPlaceholder: '',
    category: 'media',
  },
  {
    type: 'auto_id',
    labelBn: 'অটো ইউনিক আইডি',
    descriptionBn: 'সার্ভারে তৈরি New UID / Order ID',
    defaultLabel: 'Order ID (স্বয়ংক্রিয়)',
    defaultPlaceholder: 'সার্ভার থেকে স্বয়ংক্রিয়ভাবে তৈরি হবে',
    category: 'smart',
  },
  {
    type: 'confirm_id',
    labelBn: 'Confirm UID যাচাই',
    descriptionBn: 'New UID-এর সাথে হুবহু মিল পরীক্ষা',
    defaultLabel: 'Confirm Order ID',
    defaultPlaceholder: 'উপরের আইডিটি পুনরায় লিখুন',
    category: 'smart',
  },
];

export const FIELD_TYPE_LABEL_MAP: Record<FieldType, string> = FIELD_PALETTE.reduce(
  (acc, item) => {
    acc[item.type] = item.labelBn;
    return acc;
  },
  {} as Record<FieldType, string>,
);

export function createDefaultField(type: FieldType, existingFields: FormField[] = []): FormField {
  const meta = FIELD_PALETTE.find((p) => p.type === type) || FIELD_PALETTE[0];
  const id = `fld_${type}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
  const firstAutoId = existingFields.find((f) => f.type === 'auto_id');

  const base: FormField = {
    id,
    type,
    label: meta.defaultLabel,
    placeholder: meta.defaultPlaceholder,
    required: type === 'auto_id' || type === 'confirm_id' || type === 'mobile' || type === 'text',
    design: {
      width: type === 'textarea' || type === 'file' || type === 'image' || type === 'checkbox' ? 'full' : 'half',
      helpText: '',
    },
  };

  if (type === 'dropdown' || type === 'radio') {
    base.options = ['অপশন ১', 'অপশন ২', 'অপশন ৩'];
  }
  if (type === 'checkbox') {
    base.options = [];
  }
  if (type === 'auto_id') {
    base.autoIdCategory = 'order_id';
    base.autoIdPrefix = 'ORD';
    base.autoIdFormat = '{PREFIX}-{YYYY}-{RAND6}';
    base.autoIdLength = 6;
    base.design = {
      width: 'half',
      helpText: 'এই ইউনিক আইডিটি সার্ভার থেকে নিরাপদে তৈরি হয়।',
    };
  }
  if (type === 'confirm_id') {
    base.matchFieldId = firstAutoId?.id || '';
    base.design = {
      width: 'half',
      helpText: 'নিশ্চিত করার জন্য উপরের আইডিটি হুবহু লিখুন।',
    };
  }
  if (type === 'file') {
    base.validation = { maxFileSizeMB: 5, allowedFileTypes: ['.pdf', '.doc', '.docx'] };
  }
  if (type === 'image') {
    base.validation = { maxFileSizeMB: 5, allowedFileTypes: ['image/png', 'image/jpeg', 'image/webp'] };
  }
  return base;
}

export interface FormTemplate {
  id: string;
  name: string;
  category: string;
  description: string;
  primaryColor: string;
  buttonLabel: string;
  bannerSubtitle: string;
  successMessage: string;
  uidConfig: DynamicForm['uidConfig'];
  fields: FormField[];
}

export const FORM_TEMPLATES: FormTemplate[] = [
  {
    id: 'product-order',
    name: 'পণ্য অর্ডার ফর্ম',
    category: 'ই-কমার্স ও অর্ডার',
    description: 'Order ID, Confirm UID যাচাই, ডেলিভারি ঠিকানা ও পেমেন্ট স্ক্রিনশটসহ সম্পূর্ণ অর্ডার ফর্ম।',
    primaryColor: '#0F766E',
    buttonLabel: 'অর্ডার নিশ্চিত করুন',
    bannerSubtitle: 'নির্ভুল তথ্য দিয়ে দ্রুত অর্ডার সম্পন্ন করুন',
    successMessage: 'আপনার অর্ডারটি সফলভাবে গৃহীত হয়েছে! অর্ডার আইডিটি সংরক্ষণ করুন।',
    uidConfig: {
      enabled: true,
      idType: 'order_id',
      prefix: 'ORD',
      formatPattern: '{PREFIX}-{YYYY}-{RAND6}',
      randomLength: 6,
    },
    fields: [
      {
        id: 'fld_order_uid',
        type: 'auto_id',
        label: 'Order ID (New UID)',
        placeholder: 'স্বয়ংক্রিয়ভাবে তৈরি হবে',
        required: true,
        autoIdCategory: 'order_id',
        autoIdPrefix: 'ORD',
        autoIdFormat: '{PREFIX}-{YYYY}-{RAND6}',
        autoIdLength: 6,
        design: { width: 'half', helpText: 'সার্ভার-সাইড ইউনিক অর্ডার নম্বর' },
      },
      {
        id: 'fld_confirm_uid',
        type: 'confirm_id',
        label: 'Confirm Order ID',
        placeholder: 'উপরের Order ID পুনরায় লিখুন',
        required: true,
        matchFieldId: 'fld_order_uid',
        design: { width: 'half', helpText: 'উপরের আইডির সাথে মিলিয়ে নিন' },
      },
      {
        id: 'fld_customer_name',
        type: 'text',
        label: 'ক্রেতার পূর্ণ নাম',
        placeholder: 'আপনার নাম লিখুন',
        required: true,
        design: { width: 'half' },
      },
      {
        id: 'fld_mobile',
        type: 'mobile',
        label: 'মোবাইল নম্বর',
        placeholder: '017XXXXXXXX',
        required: true,
        design: { width: 'half', helpText: 'ডেলিভারি কনফার্মেশনের জন্য' },
      },
      {
        id: 'fld_product',
        type: 'dropdown',
        label: 'পণ্য নির্বাচন করুন',
        placeholder: 'পণ্য বাছাই করুন',
        required: true,
        options: ['প্রিমিয়াম কটন শার্ট (৳১,২৫০)', 'হ্যান্ডলুম পাঞ্জাবি (৳২,১০০)', 'লেদার ওয়ালেট (৳৮৫০)', 'কম্বো গিফট বক্স (৳৩,৪০০)'],
        design: { width: 'half' },
      },
      {
        id: 'fld_qty',
        type: 'number',
        label: 'পরিমাণ (পিস)',
        placeholder: '১',
        required: true,
        validation: { min: 1, max: 500 },
        design: { width: 'half' },
      },
      {
        id: 'fld_address',
        type: 'textarea',
        label: 'সম্পূর্ণ ডেলিভারি ঠিকানা',
        placeholder: 'বাড়ি/রোড নম্বর, এলাকা, থানা ও জেলা লিখুন',
        required: true,
        design: { width: 'full' },
      },
      {
        id: 'fld_payment_method',
        type: 'radio',
        label: 'পেমেন্ট মাধ্যম',
        required: true,
        options: ['ক্যাশ অন ডেলিভারি', 'বিকাশ (bKash)', 'নগদ (Nagad)', 'রকেট (Rocket)'],
        design: { width: 'full' },
      },
      {
        id: 'fld_payment_img',
        type: 'image',
        label: 'পেমেন্ট স্ক্রিনশট (ঐচ্ছিক)',
        required: false,
        design: { width: 'full', helpText: 'অনলাইন পেমেন্ট করলে স্ক্রিনশট আপলোড করুন' },
      },
    ],
  },
  {
    id: 'customer-registration',
    name: 'গ্রাহক নিবন্ধন ফর্ম',
    category: 'সদস্য ও গ্রাহক',
    description: 'Customer ID, ইমেইল, মোবাইল নম্বর, পাসওয়ার্ড (সার্ভারে হ্যাশড) এবং প্রোফাইল ছবি।',
    primaryColor: '#0369A1',
    buttonLabel: 'নিবন্ধন সম্পন্ন করুন',
    bannerSubtitle: 'নতুন গ্রাহক অ্যাকাউন্ট তৈরি করতে নিচের তথ্য দিন',
    successMessage: 'আপনার নিবন্ধন সফল হয়েছে! আপনার Customer ID সংরক্ষণ করুন।',
    uidConfig: {
      enabled: true,
      idType: 'customer_id',
      prefix: 'CUST',
      formatPattern: '{PREFIX}-{YY}{MM}-{SEQ5}',
      randomLength: 5,
    },
    fields: [
      {
        id: 'fld_cust_uid',
        type: 'auto_id',
        label: 'Customer ID',
        placeholder: 'স্বয়ংক্রিয়ভাবে তৈরি হবে',
        required: true,
        autoIdCategory: 'customer_id',
        autoIdPrefix: 'CUST',
        autoIdFormat: '{PREFIX}-{YY}{MM}-{SEQ5}',
        autoIdLength: 5,
        design: { width: 'full' },
      },
      {
        id: 'fld_full_name',
        type: 'text',
        label: 'পূর্ণ নাম',
        placeholder: 'জাতীয় পরিচয়পত্র অনুযায়ী নাম',
        required: true,
        design: { width: 'half' },
      },
      {
        id: 'fld_email',
        type: 'email',
        label: 'ইমেইল ঠিকানা',
        placeholder: 'name@example.com',
        required: true,
        design: { width: 'half' },
      },
      {
        id: 'fld_phone',
        type: 'mobile',
        label: 'মোবাইল নম্বর',
        placeholder: '018XXXXXXXX',
        required: true,
        design: { width: 'half' },
      },
      {
        id: 'fld_dob',
        type: 'date',
        label: 'জন্ম তারিখ',
        required: true,
        design: { width: 'half' },
      },
      {
        id: 'fld_district',
        type: 'dropdown',
        label: 'জেলা',
        placeholder: 'জেলা নির্বাচন করুন',
        required: true,
        options: ['ঢাকা', 'চট্টগ্রাম', 'সিলেট', 'রাজশাহী', 'খুলনা', 'বরিশাল', 'রংপুর', 'ময়মনসিংহ'],
        design: { width: 'half' },
      },
      {
        id: 'fld_password',
        type: 'password',
        label: 'পাসওয়ার্ড সেট করুন',
        placeholder: 'কমপক্ষে ৬ অক্ষর',
        required: true,
        validation: { minLength: 6 },
        design: { width: 'half', helpText: 'নিরাপত্তার জন্য সার্ভারে এনক্রিপ্টেড থাকে' },
      },
      {
        id: 'fld_terms',
        type: 'checkbox',
        label: 'আমি প্রতিষ্ঠানের সকল নীতিমালা ও শর্তাবলিতে সম্মত',
        required: true,
        options: [],
        design: { width: 'full' },
      },
    ],
  },
  {
    id: 'job-application',
    name: 'চাকরির আবেদন ফর্ম',
    category: 'নিয়োগ ও এইচআর',
    description: 'Application ID, শিক্ষাগত যোগ্যতা, অভিজ্ঞতা এবং সিভি ফাইল আপলোড।',
    primaryColor: '#334155',
    buttonLabel: 'আবেদন জমা দিন',
    bannerSubtitle: 'যোগ্য প্রার্থীরা প্রয়োজনীয় তথ্য ও সিভি সংযুক্ত করে আবেদন করুন',
    successMessage: 'আপনার আবেদন সফলভাবে জমা হয়েছে। Application ID সংরক্ষণ করুন।',
    uidConfig: {
      enabled: true,
      idType: 'application_id',
      prefix: 'APP',
      formatPattern: '{PREFIX}-{YYYY}-{RAND6}',
      randomLength: 6,
    },
    fields: [
      {
        id: 'fld_app_id',
        type: 'auto_id',
        label: 'Application ID',
        required: true,
        autoIdCategory: 'application_id',
        autoIdPrefix: 'APP',
        autoIdFormat: '{PREFIX}-{YYYY}-{RAND6}',
        autoIdLength: 6,
        design: { width: 'half' },
      },
      {
        id: 'fld_app_confirm',
        type: 'confirm_id',
        label: 'Confirm Application ID',
        placeholder: 'Application ID পুনরায় লিখুন',
        required: true,
        matchFieldId: 'fld_app_id',
        design: { width: 'half' },
      },
      {
        id: 'fld_candidate_name',
        type: 'text',
        label: 'আবেদনকারীর নাম',
        placeholder: 'পূর্ণ নাম লিখুন',
        required: true,
        design: { width: 'half' },
      },
      {
        id: 'fld_candidate_email',
        type: 'email',
        label: 'ইমেইল ঠিকানা',
        placeholder: 'you@email.com',
        required: true,
        design: { width: 'half' },
      },
      {
        id: 'fld_candidate_phone',
        type: 'mobile',
        label: 'যোগাযোগ নম্বর',
        placeholder: '019XXXXXXXX',
        required: true,
        design: { width: 'half' },
      },
      {
        id: 'fld_role',
        type: 'dropdown',
        label: 'পদের নাম',
        placeholder: 'পদ নির্বাচন করুন',
        required: true,
        options: ['সফটওয়্যার ইঞ্জিনিয়ার', 'ডিজিটাল মার্কেটিং এক্সিকিউটিভ', 'কাস্টমার সাপোর্ট অফিসার', 'গ্রাফিক ডিজাইনার'],
        design: { width: 'half' },
      },
      {
        id: 'fld_cv',
        type: 'file',
        label: 'সিভি / রিজিউমি আপলোড (PDF/DOC)',
        required: true,
        design: { width: 'full' },
      },
      {
        id: 'fld_cover_note',
        type: 'textarea',
        label: 'কভার নোট / অভিজ্ঞতার সংক্ষিপ্ত বিবরণ',
        placeholder: 'আপনার উল্লেখযোগ্য অভিজ্ঞতা লিখুন...',
        required: false,
        design: { width: 'full' },
      },
    ],
  },
  {
    id: 'service-booking',
    name: 'সার্ভিস বুকিং ফর্ম',
    category: 'সার্ভিস ও সাপোর্ট',
    description: 'বুকিং আইডি, সার্ভিসের ধরন, পছন্দের তারিখ ও বিস্তারিত সমস্যার বিবরণ।',
    primaryColor: '#047857',
    buttonLabel: 'বুকিং নিশ্চিত করুন',
    bannerSubtitle: 'আপনার প্রয়োজনীয় সার্ভিস ও সময় নির্বাচন করুন',
    successMessage: 'আপনার সার্ভিস বুকিং নিশ্চিত হয়েছে! আমাদের টিম শীঘ্রই যোগাযোগ করবে।',
    uidConfig: {
      enabled: true,
      idType: 'custom',
      prefix: 'SRV',
      formatPattern: '{PREFIX}-{YYYY}{MM}-{RAND5}',
      randomLength: 5,
    },
    fields: [
      {
        id: 'fld_srv_id',
        type: 'auto_id',
        label: 'Booking ID',
        required: true,
        autoIdCategory: 'custom',
        autoIdPrefix: 'SRV',
        autoIdFormat: '{PREFIX}-{YYYY}{MM}-{RAND5}',
        autoIdLength: 5,
        design: { width: 'full' },
      },
      { id: 'fld_srv_name', type: 'text', label: 'গ্রাহকের নাম', placeholder: 'নাম লিখুন', required: true, design: { width: 'half' } },
      { id: 'fld_srv_mobile', type: 'mobile', label: 'মোবাইল নম্বর', placeholder: '017XXXXXXXX', required: true, design: { width: 'half' } },
      {
        id: 'fld_srv_type',
        type: 'dropdown',
        label: 'সার্ভিসের ধরন',
        placeholder: 'সার্ভিস বাছাই করুন',
        required: true,
        options: ['হোম ইন্সটলেশন', 'টেকনিক্যাল মেরামত', 'কনসালটেশন', 'বার্ষিক রক্ষণাবেক্ষণ'],
        design: { width: 'half' },
      },
      { id: 'fld_srv_date', type: 'date', label: 'পছন্দের তারিখ', required: true, design: { width: 'half' } },
      { id: 'fld_srv_desc', type: 'textarea', label: 'সমস্যার বিবরণ', placeholder: 'বিস্তারিত লিখুন...', required: true, design: { width: 'full' } },
    ],
  },
  {
    id: 'event-registration',
    name: 'ইভেন্ট রেজিস্ট্রেশন ফর্ম',
    category: 'ইভেন্ট ও সেমিনার',
    description: 'টিকেট আইডি, অংশগ্রহণকারীর তথ্য, সেশন পছন্দ এবং টি-শার্ট সাইজ।',
    primaryColor: '#B45309',
    buttonLabel: 'টিকেট বুক করুন',
    bannerSubtitle: 'আসন্ন কর্মশালা ও সেমিনারে আসন নিশ্চিত করুন',
    successMessage: 'অভিনন্দন! আপনার ইভেন্ট রেজিস্ট্রেশন সম্পন্ন হয়েছে।',
    uidConfig: {
      enabled: true,
      idType: 'new_uid',
      prefix: 'EVT',
      formatPattern: '{PREFIX}-{YY}-{RAND6}',
      randomLength: 6,
    },
    fields: [
      {
        id: 'fld_evt_uid',
        type: 'auto_id',
        label: 'Ticket UID',
        required: true,
        autoIdCategory: 'new_uid',
        autoIdPrefix: 'EVT',
        autoIdFormat: '{PREFIX}-{YY}-{RAND6}',
        autoIdLength: 6,
        design: { width: 'half' },
      },
      { id: 'fld_evt_name', type: 'text', label: 'অংশগ্রহণকারীর নাম', placeholder: 'পূর্ণ নাম', required: true, design: { width: 'half' } },
      { id: 'fld_evt_email', type: 'email', label: 'ইমেইল ঠিকানা', placeholder: 'name@company.com', required: true, design: { width: 'half' } },
      { id: 'fld_evt_phone', type: 'mobile', label: 'মোবাইল নম্বর', placeholder: '016XXXXXXXX', required: true, design: { width: 'half' } },
      {
        id: 'fld_evt_sessions',
        type: 'checkbox',
        label: 'আগ্রহী সেশনসমূহ',
        required: true,
        options: ['সকালের কি-নোট', 'হ্যান্ডস-অন ওয়ার্কশপ', 'নেটওয়ার্কিং লাঞ্চ', 'প্যানেল আলোচনা'],
        design: { width: 'full' },
      },
      {
        id: 'fld_evt_tshirt',
        type: 'radio',
        label: 'টি-শার্ট সাইজ',
        required: true,
        options: ['M', 'L', 'XL', 'XXL'],
        design: { width: 'full' },
      },
    ],
  },
  {
    id: 'feedback-form',
    name: 'গ্রাহক মতামত ফর্ম',
    category: 'ফিডব্যাক ও জরিপ',
    description: 'সেবার মান মূল্যায়ন এবং বিস্তারিত মতামত সংগ্রহের পরিচ্ছন্ন ফর্ম।',
    primaryColor: '#4338CA',
    buttonLabel: 'মতামত পাঠান',
    bannerSubtitle: 'আপনার মূল্যবান মতামত আমাদের সেবা আরও উন্নত করতে সাহায্য করে',
    successMessage: 'আপনার মতামত দেওয়ার জন্য আন্তরিক ধন্যবাদ!',
    uidConfig: {
      enabled: true,
      idType: 'custom',
      prefix: 'FBK',
      formatPattern: '{PREFIX}-{RAND6}',
      randomLength: 6,
    },
    fields: [
      {
        id: 'fld_fbk_id',
        type: 'auto_id',
        label: 'Feedback ID',
        required: true,
        autoIdCategory: 'custom',
        autoIdPrefix: 'FBK',
        autoIdFormat: '{PREFIX}-{RAND6}',
        autoIdLength: 6,
        design: { width: 'half' },
      },
      { id: 'fld_fbk_name', type: 'text', label: 'আপনার নাম', placeholder: 'নাম লিখুন', required: false, design: { width: 'half' } },
      {
        id: 'fld_fbk_rating',
        type: 'radio',
        label: 'আমাদের সেবা কেমন লেগেছে?',
        required: true,
        options: ['অসাধারণ (৫/৫)', 'খুব ভালো (৪/৫)', 'মোটামুটি (৩/৫)', 'উন্নতি প্রয়োজন (২/৫)'],
        design: { width: 'full' },
      },
      { id: 'fld_fbk_comment', type: 'textarea', label: 'আপনার পরামর্শ বা অভিযোগ', placeholder: 'বিস্তারিত লিখুন...', required: true, design: { width: 'full' } },
    ],
  },
];
