import { Submit3DScene } from './Submit3DScene';

export type SubmitStage = 'validating' | 'saving' | 'syncing';

interface Submit3DModalProps {
  open: boolean;
  stage: SubmitStage;
  darkMode: boolean;
}

const STAGE_COPY: Record<
  SubmitStage,
  { title: string; subtitle: string; progress: string; stepIndex: number }
> = {
  validating: {
    title: 'তথ্য যাচাই করা হচ্ছে',
    subtitle: 'আপনার প্রদত্ত তথ্য ও ইউনিক আইডি নিরাপদভাবে যাচাই চলছে...',
    progress: '35%',
    stepIndex: 0,
  },
  saving: {
    title: 'অর্ডার সংরক্ষণ করা হচ্ছে',
    subtitle: 'ডাটাবেজে আপনার ফর্মের তথ্য জমা হচ্ছে, অনুগ্রহ করে অপেক্ষা করুন।',
    progress: '70%',
    stepIndex: 1,
  },
  syncing: {
    title: 'নোটিফিকেশন ও তথ্য পাঠানো হচ্ছে',
    subtitle: 'তথ্য যাচাই চলছে এবং অ্যাডমিন নোটিফিকেশন পাঠানো হচ্ছে...',
    progress: '94%',
    stepIndex: 2,
  },
};

const STEP_LABELS = ['যাচাই', 'সংরক্ষণ', 'বার্তা পাঠানো'];

export function Submit3DModal({ open, stage, darkMode }: Submit3DModalProps) {
  if (!open) return null;

  const info = STAGE_COPY[stage];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60"
      role="dialog"
      aria-modal="true"
      aria-live="assertive"
      aria-label={info.title}
    >
      <div className="w-full max-w-[360px] rounded-2xl border border-slate-200/90 bg-white shadow-[0_20px_50px_rgba(15,23,42,0.22)] overflow-hidden">
        {/* Top blue brand strip */}
        <div className="h-1 w-full bg-gradient-to-r from-[#1D6FD8] via-[#3B82F6] to-[#0EA5E9]" />

        {/* Brand-new 3D Order Dispatch Vault viewport */}
        <div className="relative w-full h-[210px] bg-gradient-to-b from-[#EFF6FF] via-[#F8FAFC] to-white border-b border-slate-100">
          <Submit3DScene stage={stage} darkMode={darkMode} />
        </div>

        {/* Status copy, stage dots & progress bar (strictly 10px text) */}
        <div className="px-5 py-4 text-center space-y-3">
          <div className="space-y-1">
            <h3 className="text-[10px] font-bold text-slate-900">
              {info.title}
            </h3>
            <p className="text-[10px] text-slate-600 leading-relaxed">
              {info.subtitle}
            </p>
          </div>

          <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#1D6FD8] to-[#0EA5E9] transition-all duration-500 ease-out"
              style={{ width: info.progress }}
            />
          </div>

          <div className="flex items-center justify-center gap-3 pt-0.5">
            {STEP_LABELS.map((label, idx) => {
              const active = idx === info.stepIndex;
              const done = idx < info.stepIndex;
              return (
                <div key={label} className="inline-flex items-center gap-1">
                  <span
                    className={`w-1.5 h-1.5 rounded-full transition-colors ${
                      done
                        ? 'bg-emerald-500'
                        : active
                        ? 'bg-[#1D6FD8]'
                        : 'bg-slate-200'
                    }`}
                  />
                  <span
                    className={`text-[10px] ${
                      done
                        ? 'text-emerald-700 font-semibold'
                        : active
                        ? 'text-[#1D6FD8] font-bold'
                        : 'text-slate-400'
                    }`}
                  >
                    {label}
                  </span>
                </div>
              );
            })}
          </div>

          <p className="text-[10px] text-slate-400">
            দয়া করে এই পেজটি বন্ধ করবেন না
          </p>
        </div>
      </div>
    </div>
  );
}
