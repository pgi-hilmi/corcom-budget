import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  ArrowRightLeft,
  CalendarClock,
  CheckCircle2,
  History,
  Upload,
} from 'lucide-react';
import type {
  BphLineItem,
  BudgetEntry,
  BudgetRevision,
  BudgetSource,
  ExcelUploadMode,
  FiscalYearSummary,
  QuotationItem,
  SummaryDrilldownPayload,
  SyncReminderState,
} from '../types/budget';
import {
  buildBphTaxBreakdown,
  buildSourceBudgetRollups,
  buildSourceCategorySummary,
  formatDateTimeId,
  formatRupiah,
  formatRupiahCompact,
} from '../utils/budgetMath';
import type { WorkspaceDisplayMode } from './IntegratedBudgetWorkspace';

interface OverviewViewProps {
  summary: FiscalYearSummary;
  budgetSources?: BudgetSource[];
  entries: BudgetEntry[];
  quotations?: QuotationItem[];
  bphItems?: BphLineItem[];
  revisions: BudgetRevision[];
  readOnly?: boolean;
  syncReminder?: SyncReminderState | null;
  onDismissSyncReminder?: () => void;
  onOpenUploadStep?: (mode: ExcelUploadMode) => void;
  onOpenDrilldown: (payload: SummaryDrilldownPayload) => void;
  onJumpToWorkspace: (
    mode?: WorkspaceDisplayMode,
    quarter?: 'ALL' | 'Q1' | 'Q2' | 'Q3' | 'Q4'
  ) => void;
  onJumpToBph: () => void;
  onJumpToSchedule: (subTab?: 'monthly' | 'timeline') => void;
  onOpenHistory: (entry: BudgetEntry) => void;
  onOpenRevisionsTab: () => void;
}

const CATEGORY_COLORS = [
  { bar: 'bg-[#0D9488]', text: 'text-[#0F766E]', track: 'bg-[#CCFBF1]', badge: 'bg-[#F0FDFA] border-[#99F6E4]' },
  { bar: 'bg-[#2563EB]', text: 'text-[#1D4ED8]', track: 'bg-[#DBEAFE]', badge: 'bg-[#EFF6FF] border-[#BFDBFE]' },
  { bar: 'bg-[#7C3AED]', text: 'text-[#6D28D9]', track: 'bg-[#EDE9FE]', badge: 'bg-[#F5F3FF] border-[#DDD6FE]' },
  { bar: 'bg-[#D97706]', text: 'text-[#B45309]', track: 'bg-[#FEF3C7]', badge: 'bg-[#FFFBEB] border-[#FDE68A]' },
  { bar: 'bg-[#E11D48]', text: 'text-[#BE123C]', track: 'bg-[#FFE4E6]', badge: 'bg-[#FFF1F2] border-[#FECDD3]' },
  { bar: 'bg-[#0891B2]', text: 'text-[#0E7490]', track: 'bg-[#CFFAFE]', badge: 'bg-[#ECFEFF] border-[#A5F3FC]' },
];

export function OverviewView({
  summary,
  budgetSources = [],
  entries,
  quotations = [],
  bphItems = [],
  revisions,
  readOnly = false,
  syncReminder = null,
  onDismissSyncReminder,
  onOpenUploadStep,
  onOpenDrilldown,
  onJumpToWorkspace,
  onJumpToBph,
  onJumpToSchedule,
  onOpenHistory,
  onOpenRevisionsTab,
}: OverviewViewProps) {
  const [selectedQuarter, setSelectedQuarter] = useState<'ALL' | 'Q1' | 'Q2' | 'Q3' | 'Q4'>('ALL');
  const [bottomTab, setBottomTab] = useState<'bph' | 'revisions'>('bph');

  const sourceRollups = useMemo(
    () => buildSourceBudgetRollups(budgetSources, entries, quotations, summary.fiscalYear),
    [budgetSources, entries, quotations, summary.fiscalYear]
  );

  const filteredRollups = useMemo(() => {
    if (selectedQuarter === 'ALL') return sourceRollups;
    const qNum = Number(selectedQuarter.replace('Q', ''));
    return sourceRollups.filter((r) => r.source.quarter === qNum);
  }, [sourceRollups, selectedQuarter]);

  const sourcePools = useMemo(
    () => buildSourceCategorySummary(filteredRollups),
    [filteredRollups]
  );

  const periodBphTax = useMemo(
    () => buildBphTaxBreakdown(entries, bphItems, summary.fiscalYear, selectedQuarter),
    [entries, bphItems, summary.fiscalYear, selectedQuarter]
  );

  // Quarter-aware KPI numbers so clicking Q1/Q2/Q3/Q4 dynamically updates the entire dashboard!
  const activeMetrics = useMemo(() => {
    if (selectedQuarter === 'ALL') {
      return {
        label: `FY${summary.fiscalYear}`,
        sourceApproved: sourcePools.all.currentApproved,
        sourceCount: sourcePools.all.count,
        spBudget: summary.totalSpBudget,
        actual: summary.totalActual,
        spareSp: summary.totalSpareSp,
        bphActual: summary.totalBphActual,
        bphPph: summary.totalBphPph,
        bphPpn: summary.totalBphPpn,
        utilizationPct: summary.utilizationPct,
        spCount: summary.spCount,
        bphCount: summary.bphCount,
      };
    }
    const qRow = summary.quarters.find((q) => q.quarterLabel === selectedQuarter);
    return {
      label: `${selectedQuarter} FY${summary.fiscalYear}`,
      sourceApproved: sourcePools.all.currentApproved,
      sourceCount: sourcePools.all.count,
      spBudget: qRow?.spBudget ?? 0,
      actual: qRow?.actualAmount ?? 0,
      spareSp: qRow?.spareSp ?? 0,
      bphActual: qRow?.bphActual ?? 0,
      bphPph: qRow?.bphPph ?? 0,
      bphPpn: qRow?.bphPpn ?? 0,
      utilizationPct: qRow?.utilizationPct ?? 0,
      spCount: qRow?.spCount ?? 0,
      bphCount: summary.months
        .filter((m) => m.quarterLabel === selectedQuarter)
        .reduce((s, m) => s + m.bphCount, 0),
    };
  }, [selectedQuarter, summary, sourcePools]);

  const chartData = useMemo(() => {
    const months =
      selectedQuarter === 'ALL'
        ? summary.months
        : summary.months.filter((m) => m.quarterLabel === selectedQuarter);
    return months.map((m) => ({
      name: m.labelShort,
      labelFull: m.labelFull,
      quarter: m.quarterLabel,
      monthKey: `${m.calendarYear}-${String(m.calendarMonth).padStart(2, '0')}`,
      'SP Budget': m.spBudget,
      Actual: m.actualAmount,
      BPH: m.bphActual,
    }));
  }, [summary.months, selectedQuarter]);

  const fyEntryMap = useMemo(
    () =>
      new Map(
        entries.filter((e) => e.fiscalYear === summary.fiscalYear).map((e) => [e.id, e])
      ),
    [entries, summary.fiscalYear]
  );

  const recentRevisions = useMemo(
    () => revisions.filter((r) => fyEntryMap.has(r.budgetId)).slice(0, 5),
    [revisions, fyEntryMap]
  );

  const clampedUtil = Math.min(Math.max(activeMetrics.utilizationPct, 0), 100);
  const isSpareNegative = activeMetrics.spareSp < 0;
  const hasAnyWarning =
    summary.overBudgetCount > 0 ||
    summary.expiredCount > 0 ||
    summary.expiringSoonCount > 0;
  const activeReminder =
    syncReminder && syncReminder.fiscalYear === summary.fiscalYear ? syncReminder : null;

  const spOfSourcePct =
    activeMetrics.sourceApproved > 0
      ? Math.min(999, (activeMetrics.spBudget / activeMetrics.sourceApproved) * 100)
      : 0;

  return (
    <div className="space-y-4">
      {/* Persistent Cross-Document Change Reminder Banner (Admin Only) */}
      {!readOnly && activeReminder && (activeReminder.checkSp || activeReminder.checkAktual) && (
        <div className="rounded-2xl border border-[#FDBA74] bg-[#FFF7ED] px-4 py-3.5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-[#EA580C] shrink-0 mt-0.5" />
            <div className="text-sm">
              <div className="font-extrabold text-[#9A3412]">
                Perubahan Terdeteksi ({activeReminder.sourceLabel}) — Cek Dokumen Lanjutan!
              </div>
              <p className="text-[#7C2D12] mt-0.5">{activeReminder.headline}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onOpenUploadStep && (
              <button
                type="button"
                onClick={() => onOpenUploadStep(activeReminder.checkSp ? 'SP' : 'QUOTATION')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-xl cursor-pointer whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                Cek File Data (4 Sheet)
              </button>
            )}
            {onDismissSyncReminder && (
              <button
                type="button"
                onClick={onDismissSyncReminder}
                className="inline-flex items-center gap-1 px-3 py-2 text-xs font-bold text-[#9A3412] bg-white border border-[#FDBA74] hover:bg-[#FFEDD5] rounded-xl cursor-pointer whitespace-nowrap"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Sudah Dicek
              </button>
            )}
          </div>
        </div>
      )}

      {/* Interactive Quarter Selector + 3-Step Upload Flow Shortcuts */}
      <div className="bg-white border border-[#DCE3EC] rounded-2xl px-4 py-3 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-bold text-[#334155] mr-1">Filter Periode:</span>
          <div
            className="inline-flex items-center p-1 bg-[#F1F5F9] rounded-xl"
            role="group"
            aria-label="Filter Quarter Dashboard"
          >
            {(['ALL', 'Q1', 'Q2', 'Q3', 'Q4'] as const).map((q) => {
              const active = selectedQuarter === q;
              const activeBg =
                q === 'Q1'
                  ? 'bg-[#0D9488] text-white'
                  : q === 'Q2'
                    ? 'bg-[#2563EB] text-white'
                    : q === 'Q3'
                      ? 'bg-[#7C3AED] text-white'
                      : q === 'Q4'
                        ? 'bg-[#D97706] text-white'
                        : 'bg-[#0F172A] text-white';
              return (
                <button
                  key={q}
                  type="button"
                  onClick={() => setSelectedQuarter(q)}
                  className={`px-3.5 py-1.5 text-sm font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                    active ? `${activeBg} shadow-xs` : 'text-[#475569] hover:text-[#0F172A]'
                  }`}
                >
                  {q === 'ALL' ? `Semua FY${summary.fiscalYear}` : q}
                </button>
              );
            })}
          </div>
        </div>

        {/* Direct 1-File Excel Upload Shortcut (Admin Only) */}
        {!readOnly && onOpenUploadStep && (
          <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
            <span className="text-[#64748B] font-semibold">1 File Data (4 Sheet):</span>
            <button
              type="button"
              onClick={() => onOpenUploadStep('SOURCE')}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#EEF4FF] text-[#0041C0] border border-[#B8D0FF] hover:bg-[#DBEAFE] cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              Upload / Download Excel (Approval · SP · Actual · BPH)
            </button>
          </div>
        )}
      </div>

      {/* Compact Warning Strip (only when warnings exist) */}
      {(hasAnyWarning || summary.quarterMovedCount > 0) && (
        <div
          className={`rounded-xl border px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-sm ${
            summary.overBudgetCount > 0 || summary.expiredCount > 0
              ? 'bg-[#FFF1F2] border-[#FECDD3]'
              : 'bg-[#FFFBEB] border-[#FDE68A]'
          }`}
        >
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span
              className={`inline-flex items-center gap-1.5 font-bold ${
                summary.overBudgetCount > 0 || summary.expiredCount > 0
                  ? 'text-[#BE123C]'
                  : 'text-[#B45309]'
              }`}
            >
              <AlertTriangle className="w-4 h-4 shrink-0" />
              Perhatian:
            </span>
            {summary.overBudgetCount > 0 && (
              <span className="font-semibold text-[#BE123C]">
                {summary.overBudgetCount} SP over budget
              </span>
            )}
            {summary.expiredCount > 0 && (
              <span className="font-semibold text-[#BE123C]">
                {summary.expiredCount} SP expired
              </span>
            )}
            {summary.expiringSoonCount > 0 && (
              <span className="inline-flex items-center gap-1 font-semibold text-[#B45309]">
                <CalendarClock className="w-4 h-4" />
                {summary.expiringSoonCount} segera berakhir
              </span>
            )}
            {summary.quarterMovedCount > 0 && (
              <span className="inline-flex items-center gap-1 font-semibold text-[#6D28D9]">
                <ArrowRightLeft className="w-4 h-4" />
                {summary.quarterMovedCount} SP pindah Q
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => onJumpToSchedule('timeline')}
            className="px-3 py-1 text-xs font-bold text-[#BE123C] bg-white border border-[#FECDD3] hover:bg-rose-50 rounded-lg cursor-pointer whitespace-nowrap"
          >
            Cek Timeline →
          </button>
        </div>
      )}

      {/* 4 Vibrant, Color-Coded, Readable KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        {/* Card 1: Budget Approval (Teal / Emerald) */}
        <button
          type="button"
          onClick={() => onJumpToWorkspace('hierarchy', selectedQuarter)}
          className="text-left bg-[#ECFDF5] border border-[#99F6E4] hover:border-[#0D9488] rounded-2xl p-4 transition-all cursor-pointer group"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-extrabold text-[#0F766E]">1. Budget Approval</span>
            <span className="text-xs font-bold text-[#0D9488] group-hover:translate-x-0.5 transition-transform">
              {readOnly ? 'Lihat →' : 'Kelola →'}
            </span>
          </div>
          <div className="mt-2 font-display text-2xl font-extrabold text-[#0F172A] tabular-nums tracking-tight">
            {formatRupiahCompact(activeMetrics.sourceApproved)}
          </div>
          <div className="mt-1.5 text-sm font-medium text-[#0F766E] tabular-nums">
            {activeMetrics.sourceCount} approval · {spOfSourcePct.toFixed(0)}% jadi SP
          </div>
        </button>

        {/* Card 2: Total SP (SAP) — Separate Clicks for SP vs Sisa SP */}
        <div className="bg-[#EFF6FF] border border-[#BFDBFE] hover:border-[#2563EB] rounded-2xl p-4 transition-all flex flex-col justify-between">
          <button
            type="button"
            onClick={() =>
              onOpenDrilldown({
                title: `Rincian SP Budget ${activeMetrics.label}`,
                subtitle: `Khusus daftar ${activeMetrics.spCount} SP aktif (tanpa Aktual/BPH)`,
                quarterFilter: selectedQuarter === 'ALL' ? undefined : selectedQuarter,
                scope: 'SP',
              })
            }
            className="text-left w-full cursor-pointer group"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-extrabold text-[#1D4ED8]">2. Total SP (SAP)</span>
              <span className="text-xs font-bold text-[#2563EB] group-hover:translate-x-0.5 transition-transform">
                Detail SP →
              </span>
            </div>
            <div className="mt-2 font-display text-2xl font-extrabold text-[#0F172A] tabular-nums tracking-tight">
              {formatRupiahCompact(activeMetrics.spBudget)}
            </div>
          </button>

          <div className="mt-2 pt-1.5 border-t border-[#DBEAFE] flex items-center justify-between gap-2 text-xs font-bold tabular-nums">
            <span className="text-[#475569]">{activeMetrics.spCount} SP</span>
            <button
              type="button"
              onClick={() =>
                onOpenDrilldown({
                  title: `Rincian Sisa SP ${activeMetrics.label}`,
                  subtitle: 'Khusus sisa budget masing-masing SP (SP Final dikurangi Aktual)',
                  quarterFilter: selectedQuarter === 'ALL' ? undefined : selectedQuarter,
                  scope: 'SPARE_SP',
                })
              }
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border transition-colors cursor-pointer ${
                isSpareNegative
                  ? 'text-[#BE123C] bg-[#FFF1F2] border-[#FECDD3] hover:bg-[#FFE4E6]'
                  : 'text-[#0F766E] bg-white border-[#99F6E4] hover:bg-[#ECFDF5]'
              }`}
            >
              {isSpareNegative ? (
                <>
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  Over {formatRupiahCompact(Math.abs(activeMetrics.spareSp))}
                </>
              ) : (
                <>Sisa {formatRupiahCompact(activeMetrics.spareSp)} →</>
              )}
            </button>
          </div>
        </div>

        {/* Card 3: Aktual SP (Vivid Violet) — Strictly Actual Only */}
        <button
          type="button"
          onClick={() =>
            onOpenDrilldown({
              title: `Rincian Aktual SP ${activeMetrics.label}`,
              subtitle: 'Khusus realisasi Aktual SP (Quotation / PO / E-Approval)',
              quarterFilter: selectedQuarter === 'ALL' ? undefined : selectedQuarter,
              scope: 'ACTUAL',
            })
          }
          className="text-left bg-[#F5F3FF] border border-[#DDD6FE] hover:border-[#7C3AED] rounded-2xl p-4 transition-all cursor-pointer group"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-extrabold text-[#6D28D9]">3. Aktual SP</span>
            <span className="text-sm font-extrabold text-[#7C3AED] tabular-nums">
              {activeMetrics.utilizationPct.toFixed(1)}%
            </span>
          </div>
          <div className="mt-2 font-display text-2xl font-extrabold text-[#0F172A] tabular-nums tracking-tight">
            {formatRupiahCompact(activeMetrics.actual)}
          </div>
          <div className="mt-2 h-2 w-full bg-white rounded-full overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${
                activeMetrics.utilizationPct > 100 ? 'bg-[#E11D48]' : 'bg-[#7C3AED]'
              }`}
              style={{ width: `${clampedUtil}%` }}
            />
          </div>
        </button>

        {/* Card 4: BPH & Pajak (Warm Amber) — Strictly BPH Only */}
        <button
          type="button"
          onClick={() =>
            onOpenDrilldown({
              title: `Rincian BPH & Pajak ${activeMetrics.label}`,
              subtitle: 'Khusus BPH / Sponsor Produk: Basic Price, Gross Up PPh, dan PPN 11%',
              quarterFilter: selectedQuarter === 'ALL' ? undefined : selectedQuarter,
              scope: 'BPH',
            })
          }
          className="text-left bg-[#FFFBEB] border border-[#FDE68A] hover:border-[#D97706] rounded-2xl p-4 transition-all cursor-pointer group"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-extrabold text-[#B45309]">BPH / Sponsor Produk</span>
            <span className="text-xs font-bold text-[#D97706] group-hover:translate-x-0.5 transition-transform">
              {periodBphTax.bphCount} proses →
            </span>
          </div>
          <div className="mt-2 font-display text-2xl font-extrabold text-[#0F172A] tabular-nums tracking-tight">
            {formatRupiahCompact(periodBphTax.totalBasic)}
          </div>
          <div className="mt-1.5 text-sm font-semibold text-[#B45309] tabular-nums">
            PPh {formatRupiahCompact(periodBphTax.totalPph)} · PPN{' '}
            {formatRupiahCompact(periodBphTax.totalPpn)}
          </div>
        </button>
      </div>

      {/* Compact Interactive Main Split: Colorful Monthly Chart + Category Utilization */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        {/* Left: Interactive Bar Chart */}
        <section className="xl:col-span-7 bg-white border border-[#DCE3EC] rounded-2xl p-4 sm:p-5 flex flex-col">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-extrabold text-[#0F172A]">
                Grafik SP vs Aktual vs BPH ({activeMetrics.label})
              </h2>
              <p className="text-xs text-[#64748B]">
                Klik batang bulan untuk membuka rincian transaksi bulan tersebut
              </p>
            </div>
            <button
              type="button"
              onClick={() => onJumpToSchedule('monthly')}
              className="text-sm font-bold text-[#2563EB] hover:underline cursor-pointer"
            >
              SP Monitoring →
            </button>
          </div>
          <div className="h-64 w-full flex-1">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={chartData}
                margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
                onClick={(state) => {
                  const label = state?.activeLabel != null ? String(state.activeLabel) : '';
                  const clicked = chartData.find((d) => d.name === label);
                  if (clicked?.monthKey) {
                    onOpenDrilldown({
                      title: `Rincian Bulan ${clicked.labelFull}`,
                      subtitle: 'Klik item di bawah untuk melihat detail SP, Aktual, dan BPH',
                      monthFilter: clicked.monthKey,
                      scope: 'ALL',
                    });
                  }
                }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey="name"
                  tick={{ fill: '#334155', fontSize: 13, fontWeight: 600 }}
                  axisLine={{ stroke: '#CBD5E1' }}
                  tickLine={false}
                />
                <YAxis
                  tickFormatter={(v: number) =>
                    v === 0
                      ? '0'
                      : v >= 1_000_000
                        ? `${Math.round(v / 1_000_000)}jt`
                        : `${Math.round(v / 1_000)}rb`
                  }
                  tick={{ fill: '#475569', fontSize: 12.5 }}
                  axisLine={false}
                  tickLine={false}
                  width={52}
                />
                <Tooltip
                  formatter={(value: unknown) => formatRupiah(Number(value ?? 0))}
                  labelFormatter={(label: unknown, payload) => {
                    const q = payload?.[0]?.payload?.quarter ?? '';
                    return `${String(label)} · ${q} FY${summary.fiscalYear}`;
                  }}
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    borderColor: '#CBD5E1',
                    borderRadius: '12px',
                    fontSize: '13px',
                    boxShadow: '0 8px 20px rgba(15,23,42,0.1)',
                  }}
                />
                <Legend
                  wrapperStyle={{ fontSize: '13px', paddingTop: '8px' }}
                  formatter={(value: string) => (
                    <span style={{ color: '#0F172A', fontWeight: 700 }}>{value}</span>
                  )}
                />
                <Bar
                  dataKey="SP Budget"
                  fill="#2563EB"
                  radius={[5, 5, 0, 0]}
                  maxBarSize={26}
                  className="cursor-pointer"
                />
                <Bar
                  dataKey="Actual"
                  fill="#7C3AED"
                  radius={[5, 5, 0, 0]}
                  maxBarSize={26}
                  className="cursor-pointer"
                />
                <Bar
                  dataKey="BPH"
                  fill="#F59E0B"
                  radius={[5, 5, 0, 0]}
                  maxBarSize={26}
                  className="cursor-pointer"
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Right: Restored Single-Bar Category Utilization (Synced with Selected Period) */}
        <section className="xl:col-span-5 bg-white border border-[#DCE3EC] rounded-2xl p-4 sm:p-5 flex flex-col">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-extrabold text-[#0F172A]">
                Utilisasi per Kategori Budget ({activeMetrics.label})
              </h2>
              <p className="text-xs text-[#64748B]">
                Realisasi Aktual terhadap Budget Approval · Klik kategori untuk lihat detail
              </p>
            </div>
            <button
              type="button"
              onClick={() => onJumpToWorkspace('utilization', selectedQuarter)}
              className="text-sm font-bold text-[#0D9488] hover:underline cursor-pointer whitespace-nowrap"
            >
              Semua % →
            </button>
          </div>

          {sourcePools.groups.length === 0 ? (
            <div className="flex-1 flex items-center justify-center text-sm text-[#64748B] py-8">
              Belum ada Budget Approval pada periode {activeMetrics.label}.
            </div>
          ) : (
            <div className="space-y-3 flex-1 overflow-y-auto max-h-[300px] pr-1">
              {sourcePools.groups.map((cat, idx) => {
                const palette = CATEGORY_COLORS[idx % CATEGORY_COLORS.length];
                const pct =
                  cat.currentApproved > 0
                    ? (cat.actualUsed / cat.currentApproved) * 100
                    : cat.spAllocated > 0
                      ? (cat.actualUsed / cat.spAllocated) * 100
                      : 0;
                const clamped = Math.min(Math.max(pct, 0), 100);
                const isOver = pct > 100;
                return (
                  <button
                    key={cat.label}
                    type="button"
                    onClick={() => onJumpToWorkspace('hierarchy', selectedQuarter)}
                    className="w-full text-left rounded-xl border border-[#E2E8F0] hover:border-[#94A3B8] bg-[#FAFCFF] hover:bg-white p-3 transition-all cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <span className={`text-sm font-extrabold ${palette.text} truncate`}>
                        {cat.label}
                      </span>
                      <span
                        className={`text-sm font-extrabold tabular-nums shrink-0 ${
                          isOver ? 'text-[#E11D48]' : palette.text
                        }`}
                      >
                        {pct.toFixed(1)}%
                      </span>
                    </div>
                    <div className={`h-2.5 w-full rounded-full overflow-hidden ${palette.track}`}>
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          isOver ? 'bg-[#E11D48]' : palette.bar
                        }`}
                        style={{ width: `${clamped}%` }}
                      />
                    </div>
                    <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-[#475569] tabular-nums">
                      <span>
                        Aktual{' '}
                        <strong className="text-[#0F172A]">
                          {formatRupiahCompact(cat.actualUsed)}
                        </strong>
                      </span>
                      <span>
                        SP {formatRupiahCompact(cat.spAllocated)} · Approval{' '}
                        <strong className="text-[#334155]">
                          {formatRupiahCompact(cat.currentApproved)}
                        </strong>
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Compact Bottom Split: Quarter Summary Table + Tabbed BPH/Revisions */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        {/* Quarter Summary Table — Every Metric Cell Opens ONLY That Metric */}
        <section className="xl:col-span-7 bg-white border border-[#DCE3EC] rounded-2xl overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-[#DCE3EC] bg-[#F8FAFC] flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-extrabold text-[#0F172A]">
                Ringkasan Quarter FY{summary.fiscalYear}
              </h2>
              <p className="text-xs text-[#64748B]">
                Klik angka SP, Aktual, Sisa SP, atau BPH untuk membuka detail khusus kolom tersebut
              </p>
            </div>
            <button
              type="button"
              onClick={() => onJumpToWorkspace('hierarchy')}
              className="text-sm font-bold text-[#2563EB] hover:underline cursor-pointer whitespace-nowrap"
            >
              SP Activity Details →
            </button>
          </div>
          <div className="overflow-x-auto flex-1">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="bg-[#F8FAFC] border-b border-[#DCE3EC] text-xs font-bold uppercase tracking-wide text-[#475569]">
                  <th className="py-2.5 px-4 text-left whitespace-nowrap">Quarter</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">SP</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Aktual</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Sisa SP</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">BPH</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Utilisasi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F7]">
                {summary.quarters.map((q) => {
                  const qColor =
                    q.quarterLabel === 'Q1'
                      ? 'text-[#0D9488]'
                      : q.quarterLabel === 'Q2'
                        ? 'text-[#2563EB]'
                        : q.quarterLabel === 'Q3'
                          ? 'text-[#7C3AED]'
                          : 'text-[#D97706]';
                  const isHighlighted = selectedQuarter === q.quarterLabel;
                  return (
                    <tr
                      key={q.quarterLabel}
                      className={`hover:bg-[#F8FAFC] transition-colors ${
                        isHighlighted ? 'bg-[#EFF6FF]/65' : ''
                      }`}
                    >
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() =>
                            onOpenDrilldown({
                              title: `Ringkasan Lengkap ${q.quarterLabel} FY${summary.fiscalYear}`,
                              subtitle: `Periode ${q.monthsRangeLabel}`,
                              quarterFilter: q.quarterLabel,
                              scope: 'ALL',
                            })
                          }
                          className="text-left hover:underline cursor-pointer"
                        >
                          <span className={`font-extrabold mr-2 ${qColor}`}>{q.quarterLabel}</span>
                          <span className="text-xs text-[#64748B]">{q.monthsRangeLabel}</span>
                        </button>
                      </td>
                      <td className="py-2.5 px-2 text-right tabular-nums whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() =>
                            onOpenDrilldown({
                              title: `Daftar SP ${q.quarterLabel} FY${summary.fiscalYear}`,
                              subtitle: `Khusus SP pada ${q.monthsRangeLabel}`,
                              quarterFilter: q.quarterLabel,
                              scope: 'SP',
                            })
                          }
                          className="px-2 py-1 rounded-lg font-bold text-[#1D4ED8] hover:bg-[#EFF6FF] transition-colors cursor-pointer"
                        >
                          {formatRupiahCompact(q.spBudget)}
                        </button>
                      </td>
                      <td className="py-2.5 px-2 text-right tabular-nums whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() =>
                            onOpenDrilldown({
                              title: `Aktual SP ${q.quarterLabel} FY${summary.fiscalYear}`,
                              subtitle: `Khusus realisasi Aktual SP pada ${q.monthsRangeLabel}`,
                              quarterFilter: q.quarterLabel,
                              scope: 'ACTUAL',
                            })
                          }
                          className="px-2 py-1 rounded-lg font-bold text-[#6D28D9] hover:bg-[#F5F3FF] transition-colors cursor-pointer"
                        >
                          {formatRupiahCompact(q.actualAmount)}
                        </button>
                      </td>
                      <td className="py-2.5 px-2 text-right tabular-nums whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() =>
                            onOpenDrilldown({
                              title: `Sisa SP ${q.quarterLabel} FY${summary.fiscalYear}`,
                              subtitle: `Khusus sisa budget SP pada ${q.monthsRangeLabel}`,
                              quarterFilter: q.quarterLabel,
                              scope: 'SPARE_SP',
                            })
                          }
                          className={`px-2 py-1 rounded-lg font-bold transition-colors cursor-pointer ${
                            q.spareSp < 0
                              ? 'text-[#E11D48] hover:bg-[#FFF1F2]'
                              : 'text-[#0F766E] hover:bg-[#ECFDF5]'
                          }`}
                        >
                          {formatRupiahCompact(q.spareSp)}
                        </button>
                      </td>
                      <td className="py-2.5 px-2 text-right tabular-nums whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() =>
                            onOpenDrilldown({
                              title: `BPH / Sponsor Produk ${q.quarterLabel} FY${summary.fiscalYear}`,
                              subtitle: `Khusus BPH pada ${q.monthsRangeLabel}`,
                              quarterFilter: q.quarterLabel,
                              scope: 'BPH',
                            })
                          }
                          className="px-2 py-1 rounded-lg font-bold text-[#B45309] hover:bg-[#FFFBEB] transition-colors cursor-pointer"
                        >
                          {formatRupiahCompact(q.bphActual)}
                        </button>
                      </td>
                      <td className="py-2.5 px-4 text-right font-extrabold text-[#334155] tabular-nums whitespace-nowrap">
                        {q.spBudget > 0 ? `${q.utilizationPct.toFixed(1)}%` : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-[#EFF6FF] border-t border-[#BFDBFE] font-extrabold text-sm text-[#0F172A]">
                  <td className="py-2.5 px-4 whitespace-nowrap">Total FY{summary.fiscalYear}</td>
                  <td className="py-2.5 px-2 text-right tabular-nums whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() =>
                        onOpenDrilldown({
                          title: `Daftar SP FY${summary.fiscalYear}`,
                          subtitle: `Khusus seluruh SP pada FY${summary.fiscalYear}`,
                          scope: 'SP',
                        })
                      }
                      className="px-2 py-1 rounded-lg text-[#1D4ED8] hover:bg-white transition-colors cursor-pointer"
                    >
                      {formatRupiahCompact(summary.totalSpBudget)}
                    </button>
                  </td>
                  <td className="py-2.5 px-2 text-right tabular-nums whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() =>
                        onOpenDrilldown({
                          title: `Aktual SP FY${summary.fiscalYear}`,
                          subtitle: `Khusus seluruh realisasi Aktual SP FY${summary.fiscalYear}`,
                          scope: 'ACTUAL',
                        })
                      }
                      className="px-2 py-1 rounded-lg text-[#6D28D9] hover:bg-white transition-colors cursor-pointer"
                    >
                      {formatRupiahCompact(summary.totalActual)}
                    </button>
                  </td>
                  <td className="py-2.5 px-2 text-right tabular-nums whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() =>
                        onOpenDrilldown({
                          title: `Sisa SP FY${summary.fiscalYear}`,
                          subtitle: `Khusus sisa budget seluruh SP FY${summary.fiscalYear}`,
                          scope: 'SPARE_SP',
                        })
                      }
                      className={`px-2 py-1 rounded-lg hover:bg-white transition-colors cursor-pointer ${
                        summary.totalSpareSp < 0 ? 'text-[#E11D48]' : 'text-[#0F766E]'
                      }`}
                    >
                      {formatRupiahCompact(summary.totalSpareSp)}
                    </button>
                  </td>
                  <td className="py-2.5 px-2 text-right tabular-nums whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() =>
                        onOpenDrilldown({
                          title: `BPH / Sponsor Produk FY${summary.fiscalYear}`,
                          subtitle: `Khusus seluruh transaksi BPH FY${summary.fiscalYear}`,
                          scope: 'BPH',
                        })
                      }
                      className="px-2 py-1 rounded-lg text-[#B45309] hover:bg-white transition-colors cursor-pointer"
                    >
                      {formatRupiahCompact(summary.totalBphActual)}
                    </button>
                  </td>
                  <td className="py-2.5 px-4 text-right tabular-nums whitespace-nowrap">
                    {summary.totalSpBudget > 0 ? `${summary.utilizationPct.toFixed(1)}%` : '—'}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>

        {/* Compact Interactive Tabbed Card: Rekap Pajak BPH (Period-Synced) | Riwayat Terbaru */}
        <section className="xl:col-span-5 bg-white border border-[#DCE3EC] rounded-2xl overflow-hidden flex flex-col">
          <div className="px-4 py-2.5 border-b border-[#DCE3EC] bg-[#F8FAFC] flex items-center justify-between gap-2">
            <div className="inline-flex items-center p-0.5 bg-[#E2E8F0]/70 rounded-lg" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={bottomTab === 'bph'}
                onClick={() => setBottomTab('bph')}
                className={`px-3 py-1.5 text-xs font-bold rounded-md cursor-pointer transition-colors ${
                  bottomTab === 'bph'
                    ? 'bg-white text-[#B45309] shadow-xs'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                Rekap Pajak BPH ({selectedQuarter === 'ALL' ? 'Yearly' : selectedQuarter})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={bottomTab === 'revisions'}
                onClick={() => setBottomTab('revisions')}
                className={`inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold rounded-md cursor-pointer transition-colors ${
                  bottomTab === 'revisions'
                    ? 'bg-white text-[#2563EB] shadow-xs'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                <History className="w-3.5 h-3.5" />
                Riwayat ({recentRevisions.length})
              </button>
            </div>

            <button
              type="button"
              onClick={bottomTab === 'bph' ? onJumpToBph : onOpenRevisionsTab}
              className="inline-flex items-center gap-1 text-xs font-bold text-[#2563EB] hover:underline cursor-pointer whitespace-nowrap"
            >
              Semua
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {bottomTab === 'bph' ? (
            <div className="overflow-x-auto flex-1">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="bg-[#FFFBEB]/70 border-b border-[#FDE68A] text-xs font-bold text-[#92400E]">
                    <th className="py-2.5 px-4 text-left whitespace-nowrap">
                      Tarif PPh · {periodBphTax.periodLabel}
                    </th>
                    <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Basic</th>
                    <th className="py-2.5 px-2.5 text-right whitespace-nowrap">PPh</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">PPN 11%</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF2F7]">
                  {periodBphTax.pphBreakdown.map((row) => (
                    <tr
                      key={row.rate}
                      onClick={() =>
                        onOpenDrilldown({
                          title: `Detail BPH ${activeMetrics.label} — ${row.label}`,
                          subtitle: `Khusus transaksi BPH (${row.description})`,
                          quarterFilter: selectedQuarter === 'ALL' ? undefined : selectedQuarter,
                          scope: 'BPH',
                        })
                      }
                      className="hover:bg-[#FFFBEB]/60 cursor-pointer"
                    >
                      <td className="py-2.5 px-4">
                        <div className="font-bold text-[#0F172A]">
                          {row.label}{' '}
                          <span className="text-xs font-semibold text-[#64748B]">
                            ({row.entryCount})
                          </span>
                        </div>
                        <div className="text-xs text-[#64748B]">{row.description}</div>
                      </td>
                      <td className="py-2.5 px-2.5 text-right text-[#0F172A] tabular-nums whitespace-nowrap">
                        {formatRupiahCompact(row.netAmount)}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-bold text-[#B45309] tabular-nums whitespace-nowrap">
                        {formatRupiahCompact(row.pphAmount)}
                      </td>
                      <td className="py-2.5 px-4 text-right text-[#475569] tabular-nums whitespace-nowrap">
                        {formatRupiahCompact(row.ppnAmount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-[#FFFBEB] border-t border-[#FDE68A] font-extrabold text-sm text-[#0F172A]">
                    <td className="py-2.5 px-4">
                      Total ({periodBphTax.bphCount} proses)
                    </td>
                    <td className="py-2.5 px-2.5 text-right tabular-nums whitespace-nowrap">
                      {formatRupiahCompact(periodBphTax.totalBasic)}
                    </td>
                    <td className="py-2.5 px-2.5 text-right text-[#B45309] tabular-nums whitespace-nowrap">
                      {formatRupiahCompact(periodBphTax.totalPph)}
                    </td>
                    <td className="py-2.5 px-4 text-right text-[#475569] tabular-nums whitespace-nowrap">
                      {formatRupiahCompact(periodBphTax.totalPpn)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          ) : recentRevisions.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-[#64748B]">
              Belum ada perubahan tercatat pada FY{summary.fiscalYear}.
            </div>
          ) : (
            <div className="divide-y divide-[#EEF2F7] flex-1">
              {recentRevisions.map((rev) => {
                const parent = fyEntryMap.get(rev.budgetId);
                const spChanged = rev.targetType === 'SP' && rev.oldSpAmount !== rev.newSpAmount;
                const amountChanged = rev.oldActualAmount !== rev.newActualAmount;
                return (
                  <button
                    key={rev.id}
                    type="button"
                    onClick={() => parent && onOpenHistory(parent)}
                    className="w-full px-4 py-2.5 text-left hover:bg-[#EFF6FF]/60 transition-colors flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-extrabold text-[#2563EB] shrink-0">
                          {rev.targetType === 'QUOTATION'
                            ? 'AKT'
                            : rev.targetType === 'BPH'
                              ? 'BPH'
                              : 'SP'}{' '}
                          v{rev.revisionNumber}
                        </span>
                        <span className="text-sm font-bold text-[#0F172A] truncate">
                          {rev.newActivityName}
                        </span>
                      </div>
                      <div className="text-xs text-[#64748B] truncate mt-0.5">{rev.reason}</div>
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      <div className="text-xs font-bold text-[#6D28D9] whitespace-nowrap">
                        {formatRupiahCompact(
                          spChanged
                            ? rev.newSpAmount
                            : amountChanged
                              ? rev.newActualAmount
                              : rev.newActualAmount || rev.newSpAmount
                        )}
                      </div>
                      <div className="text-xs text-[#94A3B8] whitespace-nowrap">
                        {formatDateTimeId(rev.changedAt).split(',')[0]}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
