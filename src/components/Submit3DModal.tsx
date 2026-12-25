import { Upgrading3DScene } from './Upgrading3DScene';

export type SubmitStage = 'validating' | 'saving' | 'syncing';

interface Submit3DModalProps {
  open: boolean;
  stage: SubmitStage;
  darkMode: boolean;
}

const STAGE_COPY: Record<SubmitStage, { title: string; subtitle: string; progress: string }> = {
  validating: {
    title: 'তথ্য যাচাই করা হচ্ছে',
    subtitle: 'আপনার প্রদত্ত তথ্য ও ইউনিক আইডি নিরাপদভাবে যাচাই চলছে...',
    progress: '35%',
  },
  saving: {
    title: 'অর্ডার সংরক্ষণ করা হচ্ছে',
    subtitle: 'ডাটাবেজে আপনার ফর্মের তথ্য জমা হচ্ছে, অনুগ্রহ করে অপেক্ষা করুন।',
    progress: '72%',
  },
  syncing: {
    title: 'অর্ডার কনফার্ম করা হচ্ছে',
    subtitle: 'আপনার অর্ডারটি নিশ্চিত করা হচ্ছে, অনুগ্রহ করে একটু অপেক্ষা করুন...',
    progress: '94%',
  },
};

export function Submit3DModal({ open, stage, darkMode }: Submit3DModalProps) {
  if (!open) return null;

  const info = STAGE_COPY[stage];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80"
      role="dialog"
      aria-modal="true"
      aria-live="assertive"
      aria-label={info.title}
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
        {/* Top accent bar */}
        <div className="h-1.5 w-full bg-teal-700 dark:bg-teal-500" />

        {/* Unobstructed 3D Spinner Viewport (no backdrop-blur over WebGL canvas) */}
        <div className="w-full h-[230px] bg-slate-50 dark:bg-[#0B1120] border-b border-slate-100 dark:border-slate-800">
          <Upgrading3DScene darkMode={darkMode} />
        </div>

        {/* Status copy & progress bar */}
        <div className="p-6 text-center space-y-4">
          <div className="space-y-1.5">
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">
              {info.title}
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              {info.subtitle}
            </p>
          </div>

          <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full rounded-full bg-teal-600 dark:bg-teal-400 transition-all duration-500 ease-out"
              style={{ width: info.progress }}
            />
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400">
            দয়া করে এই পেজটি বন্ধ করবেন না
          </p>
        </div>
      </div>
    </div>
  );
}
