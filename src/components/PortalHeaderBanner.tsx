import {
  Briefcase,
  CalendarCheck,
  GraduationCap,
  Headphones,
  MessageSquareHeart,
  ShieldCheck,
  ShoppingBag,
  Stethoscope,
  Store,
  UserPlus,
  Wrench,
} from 'lucide-react';

export function getPortalIcon(category?: string, title?: string) {
  const txt = `${category || ''} ${title || ''}`.toLowerCase();
  if (txt.includes('অর্ডার') || txt.includes('পণ্য') || txt.includes('order')) return ShoppingBag;
  if (txt.includes('পেমেন্ট') || txt.includes('যাচাই') || txt.includes('পাসওয়ার্ড') || txt.includes('payment')) return ShieldCheck;
  if (txt.includes('নিবন্ধন') || txt.includes('গ্রাহক') || txt.includes('customer')) return UserPlus;
  if (txt.includes('চাকরি') || txt.includes('নিয়োগ') || txt.includes('job')) return Briefcase;
  if (txt.includes('ডাক্তার') || txt.includes('স্বাস্থ্য') || txt.includes('চিকিৎসা') || txt.includes('appointment')) return Stethoscope;
  if (txt.includes('কোর্স') || txt.includes('শিক্ষা') || txt.includes('ভর্তি') || txt.includes('course')) return GraduationCap;
  if (txt.includes('ডিলার') || txt.includes('এজেন্ট') || txt.includes('পার্টনার') || txt.includes('dealer')) return Store;
  if (txt.includes('ইভেন্ট') || txt.includes('সেমিনার') || txt.includes('event')) return CalendarCheck;
  if (txt.includes('মতামত') || txt.includes('ফিডব্যাক') || txt.includes('feedback')) return MessageSquareHeart;
  if (txt.includes('সার্ভিস') || txt.includes('বুকিং') || txt.includes('service')) return Wrench;
  return Headphones;
}

interface PortalHeaderBannerProps {
  subtitle?: string;
  title: string;
  description?: string;
  category?: string;
  primaryColor?: string;
  logoUrl?: string;
  align?: 'left' | 'center';
  compact?: boolean;
}

export function PortalHeaderBanner({
  subtitle,
  title,
  description,
  category,
  primaryColor = '#1D6FD8',
  logoUrl,
  align = 'left',
  compact = false,
}: PortalHeaderBannerProps) {
  const Icon = getPortalIcon(category, title);
  const isCenter = align === 'center';

  return (
    <div
      style={{
        background: `linear-gradient(135deg, ${primaryColor} 0%, ${primaryColor}CC 48%, #0C2348 100%)`,
      }}
      className={`relative overflow-hidden text-white ${
        compact ? 'px-3.5 py-3' : 'px-4 py-3.5 sm:px-6 sm:py-4'
      }`}
    >
      {/* Subtle diagonal glass streaks matching the reference portal header */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-10 -top-12 w-48 h-64 rotate-[28deg] bg-white/[0.06]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/3 -bottom-16 w-40 h-52 rotate-[28deg] bg-white/[0.04]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-white/15"
      />

      <div
        className={`relative z-10 flex items-center gap-3 ${
          isCenter ? 'flex-col text-center justify-center' : 'justify-between text-left'
        }`}
      >
        <div className={`min-w-0 space-y-0.5 ${isCenter ? 'order-2' : 'flex-1'}`}>
          <p className="text-[11px] font-medium text-white/85 truncate">
            {subtitle || category || 'Fast Service Portal'}
          </p>
          <h2
            className={`font-bold tracking-tight text-white leading-tight ${
              compact ? 'text-base' : 'text-lg sm:text-xl'
            }`}
          >
            {title}
          </h2>
          {description && !compact && (
            <p className="text-[11px] text-white/80 leading-snug line-clamp-1">
              {description}
            </p>
          )}
        </div>

        <div
          className={`shrink-0 flex items-center justify-center rounded-full border-2 border-white/25 bg-white/10 shadow-inner ${
            isCenter ? 'order-1' : ''
          } ${compact ? 'w-10 h-10' : 'w-11 h-11 sm:w-12 sm:h-12'}`}
        >
          {logoUrl ? (
            <img
              src={logoUrl}
              alt={title}
              className="w-full h-full object-cover rounded-full"
            />
          ) : (
            <Icon className={compact ? 'w-5 h-5 text-white' : 'w-5 h-5 sm:w-6 sm:h-6 text-white'} />
          )}
        </div>
      </div>
    </div>
  );
}
