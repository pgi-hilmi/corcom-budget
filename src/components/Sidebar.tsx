import {
  BarChart3,
  CalendarDays,
  Cloud,
  FileSpreadsheet,
  Gift,
  History,
  Layers,
  LogIn,
  LogOut,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';

export type AppView = 'overview' | 'workspace' | 'bph' | 'schedule' | 'revisions';

interface SidebarProps {
  activeView: AppView;
  onSelectView: (view: AppView) => void;
  fiscalYear: number;
  sourceCount?: number;
  spCount?: number;
  revisionTotalCount: number;
  bphCount: number;
  warningCount: number;
  user: User | null;
  authLoading: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: {
  id: AppView;
  label: string;
  icon: typeof BarChart3;
  activeClass: string;
  iconColor: string;
}[] = [
  {
    id: 'overview',
    label: 'Ringkasan',
    icon: BarChart3,
    activeClass: 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]',
    iconColor: 'text-[#2563EB]',
  },
  {
    id: 'workspace',
    label: 'Budget & SP',
    icon: Layers,
    activeClass: 'bg-[#ECFDF5] text-[#0F766E] border-[#99F6E4]',
    iconColor: 'text-[#0D9488]',
  },
  {
    id: 'bph',
    label: 'BPH / PPh',
    icon: Gift,
    activeClass: 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]',
    iconColor: 'text-[#D97706]',
  },
  {
    id: 'schedule',
    label: 'Jadwal & Bulan',
    icon: CalendarDays,
    activeClass: 'bg-[#F5F3FF] text-[#6D28D9] border-[#DDD6FE]',
    iconColor: 'text-[#7C3AED]',
  },
  {
    id: 'revisions',
    label: 'Riwayat',
    icon: History,
    activeClass: 'bg-[#FFF1F2] text-[#BE123C] border-[#FECDD3]',
    iconColor: 'text-[#E11D48]',
  },
];

export function Sidebar({
  activeView,
  onSelectView,
  fiscalYear,
  sourceCount = 0,
  spCount = 0,
  revisionTotalCount,
  bphCount,
  warningCount,
  user,
  authLoading,
  onSignIn,
  onSignOut,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const sidebarContent = (
    <div className="flex flex-col h-full bg-white border-r border-[#DCE3EC]">
      {/* Brand Header */}
      <div className="h-16 px-4 flex items-center justify-between border-b border-[#DCE3EC] shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#2563EB] to-[#0D9488] flex items-center justify-center shrink-0 shadow-xs">
            <FileSpreadsheet className="w-5 h-5 text-white" />
          </div>
          <div className="min-w-0 leading-tight">
            <div className="font-display text-[15px] font-extrabold tracking-tight text-[#0F172A] whitespace-nowrap truncate">
              PGI Budget
            </div>
            <div className="text-xs font-semibold text-[#64748B]">
              FY{fiscalYear} Panasonic
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Tutup menu navigasi"
          className="lg:hidden p-1.5 text-[#475569] hover:text-[#0F172A] rounded-lg cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Color-Coded 5-Item Navigation */}
      <nav aria-label="Navigasi utama" className="flex-1 px-3 py-3 space-y-1 overflow-y-auto">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeView === item.id;

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectView(item.id);
                onCloseMobile();
              }}
              aria-current={isActive ? 'page' : undefined}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 text-sm font-bold rounded-xl border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isActive
                  ? item.activeClass
                  : 'text-[#334155] border-transparent hover:bg-[#F8FAFC] hover:text-[#0F172A]'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon className={`w-4.5 h-4.5 shrink-0 ${item.iconColor}`} />
                <span className="truncate">{item.label}</span>
              </span>

              {item.id === 'workspace' && (sourceCount > 0 || spCount > 0) && (
                <span className="text-xs font-bold tabular-nums text-[#0F766E] shrink-0">
                  {sourceCount}/{spCount}
                </span>
              )}
              {item.id === 'bph' && bphCount > 0 && (
                <span className="text-xs font-bold tabular-nums text-[#B45309] shrink-0">
                  {bphCount}
                </span>
              )}
              {item.id === 'schedule' && warningCount > 0 && (
                <span
                  title={`${warningCount} SP perlu perhatian`}
                  className="text-xs font-extrabold tabular-nums text-[#E11D48] shrink-0"
                >
                  {warningCount}!
                </span>
              )}
              {item.id === 'revisions' && revisionTotalCount > 0 && (
                <span className="text-xs font-bold tabular-nums text-[#64748B] shrink-0">
                  {revisionTotalCount}
                </span>
              )}
            </button>
          );
        })}

        {/* Readable Fiscal Quarter Reference */}
        <div className="pt-4 mt-4 border-t border-[#E6ECF3] px-2.5 space-y-1.5">
          <div className="text-xs font-bold text-[#64748B]">
            Kalender FY{fiscalYear}
          </div>
          <div className="space-y-1 text-xs text-[#475569] tabular-nums">
            <div className="flex justify-between">
              <span className="font-bold text-[#0D9488]">Q1</span>
              <span>Apr – Jun {fiscalYear}</span>
            </div>
            <div className="flex justify-between">
              <span className="font-bold text-[#2563EB]">Q2</span>
              <span>Jul – Sep {fiscalYear}</span>
            </div>
            <div className="flex justify-between">
              <span className="font-bold text-[#7C3AED]">Q3</span>
              <span>Okt – Des {fiscalYear}</span>
            </div>
            <div className="flex justify-between">
              <span className="font-bold text-[#D97706]">Q4</span>
              <span>Jan – Mar {fiscalYear + 1}</span>
            </div>
          </div>
        </div>
      </nav>

      {/* Account Footer */}
      <div className="p-3.5 border-t border-[#DCE3EC] bg-[#F8FAFC] shrink-0">
        {user ? (
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-xs text-[#0F766E] font-bold">
              <Cloud className="w-4 h-4 shrink-0" />
              <span className="truncate">{user.displayName || user.email}</span>
            </div>
            <button
              type="button"
              onClick={onSignOut}
              className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-bold text-[#334155] bg-white border border-[#CBD5E1] hover:bg-slate-50 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-4 h-4" />
              Keluar Akun
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="text-xs font-semibold text-[#64748B]">Penyimpanan Lokal</div>
            <button
              type="button"
              onClick={onSignIn}
              disabled={authLoading}
              className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-sm font-bold text-white bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
            >
              <LogIn className="w-4 h-4" />
              {authLoading ? 'Menghubungkan...' : 'Masuk Google'}
            </button>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block w-60 shrink-0 h-screen sticky top-0">{sidebarContent}</aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#0F172A]/40"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-64 max-w-[85vw] h-full shadow-xl">{sidebarContent}</aside>
        </div>
      )}
    </>
  );
}
