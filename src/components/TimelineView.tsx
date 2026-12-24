import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  CalendarClock,
  CheckCircle2,
} from 'lucide-react';
import type {
  BudgetEntry,
  BudgetRevision,
  FiscalYearSummary,
  QuotationItem,
} from '../types/budget';
import {
  formatDateRangeShort,
  formatRupiahCompact,
  formatShortDate,
  getBudgetPeriodStatus,
  getQuotationItemsForSp,
  getSpActualAmount,
  getSpTopUpHistorySummary,
  getTimelineBarMetrics,
  resolveSpEffectiveQuarter,
} from '../utils/budgetMath';

interface TimelineViewProps {
  entries: BudgetEntry[];
  quotations: QuotationItem[];
  revisions: BudgetRevision[];
  summary: FiscalYearSummary;
  onSelectSp: (sp: BudgetEntry) => void;
}

type PeriodFilter = 'ALL' | 'EXPIRED' | 'EXPIRING_SOON' | 'ON_GOING' | 'OVER_BUDGET';
type SortMode = 'DEADLINE' | 'WARNING' | 'START';

export function TimelineView({
  entries,
  quotations,
  revisions,
  summary,
  onSelectSp,
}: TimelineViewProps) {
  const [filter, setFilter] = useState<PeriodFilter>('ALL');
  const [sortMode, setSortMode] = useState<SortMode>('WARNING');

  const todayIso = new Date().toISOString().slice(0, 10);
  const fyStart = `${summary.fiscalYear}-04-01`;
  const fyEnd = `${summary.fiscalYear + 1}-03-31`;
  const showTodayLine = todayIso >= fyStart && todayIso <= fyEnd;
  const todayPos = showTodayLine
    ? getTimelineBarMetrics(todayIso, todayIso, summary.fiscalYear).leftPct
    : 0;

  const enriched = entries
    .filter((e) => e.entryType === 'STANDARD' && e.fiscalYear === summary.fiscalYear)
    .map((sp) => {
      const items = getQuotationItemsForSp(sp.id, quotations);
      const actual = getSpActualAmount(sp, quotations);
      const over = actual > sp.spAmount;
      const periodStatus = getBudgetPeriodStatus(sp.budgetPeriodEnd, todayIso);
      const qInfo = resolveSpEffectiveQuarter(sp);
      const priority =
        periodStatus.state === 'EXPIRED'
          ? 0
          : over
            ? 1
            : periodStatus.state === 'EXPIRING_SOON'
              ? 2
              : 3;
      return { sp, items, actual, over, periodStatus, qInfo, priority };
    });

  const expiredCount = enriched.filter((x) => x.periodStatus.state === 'EXPIRED').length;
  const expiringCount = enriched.filter((x) => x.periodStatus.state === 'EXPIRING_SOON').length;
  const onGoingCount = enriched.filter((x) => x.periodStatus.state === 'ACTIVE').length;
  const overBudgetCount = enriched.filter((x) => x.over).length;

  const filtered = enriched
    .filter((x) => {
      if (filter === 'EXPIRED') return x.periodStatus.state === 'EXPIRED';
      if (filter === 'EXPIRING_SOON') return x.periodStatus.state === 'EXPIRING_SOON';
      if (filter === 'ON_GOING') return x.periodStatus.state === 'ACTIVE';
      if (filter === 'OVER_BUDGET') return x.over;
      return true;
    })
    .sort((a, b) => {
      if (sortMode === 'WARNING') {
        if (a.priority !== b.priority) return a.priority - b.priority;
        return a.sp.budgetPeriodEnd.localeCompare(b.sp.budgetPeriodEnd);
      }
      if (sortMode === 'DEADLINE') {
        return a.sp.budgetPeriodEnd.localeCompare(b.sp.budgetPeriodEnd);
      }
      return a.sp.budgetPeriodStart.localeCompare(b.sp.budgetPeriodStart);
    });

  return (
    <div className="space-y-5">
      {/* Warning summary banner (Req J & Req L) */}
      {(expiredCount > 0 || expiringCount > 0 || overBudgetCount > 0) && (
        <div
          className={`rounded-2xl border p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 ${
            expiredCount > 0 || overBudgetCount > 0
              ? 'bg-[#FDEEEF] border-[#F0C3C8]'
              : 'bg-[#FEF4E8] border-[#F0D2AE]'
          }`}
        >
          <div className="flex items-start gap-3">
            <AlertTriangle
              className={`w-5 h-5 shrink-0 mt-0.5 ${
                expiredCount > 0 || overBudgetCount > 0 ? 'text-[#B83B4A]' : 'text-[#9A5B1E]'
              }`}
            />
            <div className="text-sm">
              <div className="font-bold text-[#172033]">
                Peringatan Masa Berlaku &amp; Batas Budget SP
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 mt-1 text-[#334155]">
                {expiredCount > 0 && (
                  <span className="font-semibold text-[#B83B4A]">
                    • {expiredCount} SP Expired
                  </span>
                )}
                {expiringCount > 0 && (
                  <span className="font-semibold text-[#9A5B1E]">
                    • {expiringCount} SP Mau Expired (≤30 hari)
                  </span>
                )}
                {overBudgetCount > 0 && (
                  <span className="font-semibold text-[#B83B4A]">
                    • {overBudgetCount} SP Over Budget
                  </span>
                )}
              </div>
            </div>
          </div>
          <span className="text-xs font-medium text-[#475569]">
            Klik tombol filter di bawah untuk menyaring SP.
          </span>
        </div>
      )}

      {/* Header + Filters + Sort */}
      <div className="bg-white border border-[#DCE3EC] rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[#172033]">
              Timeline Budget Period — FY{summary.fiscalYear}
            </h2>
            <p className="text-sm text-[#475569] mt-0.5">
              Masa aktif setiap SP (April {summary.fiscalYear} – Maret {summary.fiscalYear + 1}). Klik baris SP untuk melihat rincian.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs sm:text-sm text-[#334155] shrink-0">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-2.5 rounded-sm bg-[#2B5B8C]" />
              On Going
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-2.5 rounded-sm bg-[#C98642]" />
              Mau Expired
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-2.5 rounded-sm bg-[#B83B4A]" />
              Expired / Over
            </span>
          </div>
        </div>

        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5 pt-1">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter status budget period">
            {(
              [
                { id: 'ALL', label: `Semua (${enriched.length})`, activeCls: 'bg-[#2563EB] text-white border-[#2563EB]' },
                { id: 'EXPIRED', label: `Expired (${expiredCount})`, activeCls: 'bg-[#E11D48] text-white border-[#E11D48]' },
                { id: 'EXPIRING_SOON', label: `Mau Expired (${expiringCount})`, activeCls: 'bg-[#D97706] text-white border-[#D97706]' },
                { id: 'ON_GOING', label: `On Going (${onGoingCount})`, activeCls: 'bg-[#0D9488] text-white border-[#0D9488]' },
                { id: 'OVER_BUDGET', label: `Over Budget (${overBudgetCount})`, activeCls: 'bg-[#BE123C] text-white border-[#BE123C]' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilter(opt.id)}
                className={`px-3 py-1.5 text-xs font-bold rounded-xl border transition-colors cursor-pointer whitespace-nowrap ${
                  filter === opt.id
                    ? opt.activeCls
                    : 'bg-white text-[#334155] border-[#CBD5E1] hover:bg-[#F8FAFC]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <span className="text-xs font-bold text-[#64748B] whitespace-nowrap">Urutkan:</span>
            <div
              className="inline-flex items-center p-0.5 bg-[#F1F5F9] rounded-lg"
              role="group"
              aria-label="Urutkan timeline"
            >
              {(
                [
                  { id: 'WARNING', label: 'Warning' },
                  { id: 'DEADLINE', label: 'Deadline' },
                  { id: 'START', label: 'Mulai' },
                ] as const
              ).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSortMode(s.id)}
                  className={`px-2.5 py-1 text-xs font-bold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    sortMode === s.id
                      ? 'bg-[#0F172A] text-white shadow-xs'
                      : 'text-[#475569] hover:text-[#0F172A]'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Gantt Table */}
      <section className="bg-white border border-[#DCE3EC] rounded-2xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#475569]">
            Tidak ada SP dengan status filter ini di FY{summary.fiscalYear}.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <div className="min-w-[960px]">
              {/* Calendar Header */}
              <div className="grid grid-cols-12 border-b border-[#DCE3EC] bg-[#F4F6FA]">
                <div className="col-span-4 px-5 py-3.5 text-sm font-bold text-[#334155] border-r border-[#DCE3EC]">
                  SP &amp; Budget Period
                </div>
                <div className="col-span-8 flex flex-col">
                  <div className="grid grid-cols-4 border-b border-[#DCE3EC] text-xs font-extrabold">
                    <div className="py-1.5 text-center border-r border-[#DCE3EC] bg-[#ECFDF5] text-[#0F766E]">Q1 (Apr–Jun)</div>
                    <div className="py-1.5 text-center border-r border-[#DCE3EC] bg-[#EFF6FF] text-[#1D4ED8]">Q2 (Jul–Sep)</div>
                    <div className="py-1.5 text-center border-r border-[#DCE3EC] bg-[#F5F3FF] text-[#6D28D9]">Q3 (Okt–Des)</div>
                    <div className="py-1.5 text-center bg-[#FFFBEB] text-[#B45309]">Q4 (Jan–Mar)</div>
                  </div>
                  <div className="grid grid-cols-12 text-xs text-[#475569] font-medium">
                    {summary.months.map((m, idx) => (
                      <div
                        key={m.fiscalMonthIndex}
                        className={`py-2 text-center ${
                          idx < 11 ? 'border-r border-[#E2E8F0]' : ''
                        }`}
                      >
                        {m.labelShort}
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Rows */}
              <div className="divide-y divide-[#E2E8F0]">
                {filtered.map(({ sp, items, actual, over, periodStatus, qInfo }) => {
                  const topUp = getSpTopUpHistorySummary(sp.id, sp.spAmount, revisions);
                  const realUtilPct = sp.spAmount > 0 ? (actual / sp.spAmount) * 100 : 0;
                  const utilFillPct = Math.min(Math.max(realUtilPct, 0), 100);
                  const bar = getTimelineBarMetrics(
                    sp.budgetPeriodStart,
                    sp.budgetPeriodEnd,
                    summary.fiscalYear
                  );
                  const isNarrowBar = bar.widthPct < 28;

                  const fillColor =
                    over || periodStatus.state === 'EXPIRED'
                      ? 'bg-[#B83B4A]'
                      : periodStatus.state === 'EXPIRING_SOON'
                        ? 'bg-[#C98642]'
                        : 'bg-[#2B5B8C]';

                  const trackColor =
                    over || periodStatus.state === 'EXPIRED'
                      ? 'bg-[#FDEEEF] border-[#F0C3C8]'
                      : periodStatus.state === 'EXPIRING_SOON'
                        ? 'bg-[#FEF4E8] border-[#F0D2AE]'
                        : 'bg-[#EBF2F9] border-[#C2D5EA]';

                  return (
                    <button
                      key={sp.id}
                      type="button"
                      onClick={() => onSelectSp(sp)}
                      className="w-full grid grid-cols-12 text-left hover:bg-[#F4F6FA] transition-colors cursor-pointer"
                    >
                      {/* SP Meta Column */}
                      <div className="col-span-4 px-4 py-3 border-r border-[#E2E8F0] min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-xs font-bold text-[#2B5B8C]">
                            {sp.spNumber || 'SP'} · {qInfo.quarterLabel}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 text-xs font-bold ${
                              periodStatus.state === 'EXPIRED'
                                ? 'text-[#B83B4A]'
                                : periodStatus.state === 'EXPIRING_SOON'
                                  ? 'text-[#9A5B1E]'
                                  : 'text-[#1F6E5C]'
                            }`}
                          >
                            {periodStatus.state === 'EXPIRED' ? (
                              <AlertTriangle className="w-3.5 h-3.5" />
                            ) : periodStatus.state === 'EXPIRING_SOON' ? (
                              <CalendarClock className="w-3.5 h-3.5" />
                            ) : (
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            )}
                            {periodStatus.label}
                          </span>
                        </div>
                        <div className="text-sm font-bold text-[#172033] truncate mt-1">
                          {sp.activityName}
                        </div>
                        <div className="text-xs text-[#475569] mt-1 tabular-nums">
                          {formatDateRangeShort(sp.budgetPeriodStart, sp.budgetPeriodEnd)} ·{' '}
                          {items.length} item aktual
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#64748B] mt-0.5 tabular-nums">
                          <span>Tgl SP: {formatShortDate(sp.transactionDate)}</span>
                          {over && (
                            <span className="font-bold text-[#B83B4A]">• Over Budget</span>
                          )}
                          {topUp.adjustmentCount > 0 && (
                            <span
                              className={`font-semibold ${
                                topUp.lastDelta >= 0 ? 'text-[#1F6E5C]' : 'text-[#B83B4A]'
                              }`}
                            >
                              • {topUp.lastDelta >= 0 ? 'Top Up +' : 'Top Down '}
                              {formatRupiahCompact(Math.abs(topUp.lastDelta))}
                            </span>
                          )}
                        </div>
                        {qInfo.quarterNote && (
                          <div className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-[#9A5B1E]">
                            <ArrowRightLeft className="w-3 h-3 shrink-0" />
                            <span>{qInfo.quarterNote}</span>
                          </div>
                        )}
                      </div>

                      {/* Gantt Track Column */}
                      <div className="col-span-8 relative flex items-center px-0 py-3">
                        <div className="absolute inset-0 grid grid-cols-12 pointer-events-none">
                          {summary.months.map((m, idx) => (
                            <div
                              key={m.fiscalMonthIndex}
                              className={idx < 11 ? 'border-r border-[#E2E8F0]/70' : ''}
                            />
                          ))}
                        </div>

                        {showTodayLine && (
                          <div
                            className="absolute top-0 bottom-0 w-px bg-[#B83B4A]/70 z-10 pointer-events-none"
                            style={{ left: `${todayPos}%` }}
                          />
                        )}

                        <div
                          className={`relative z-[5] h-9 rounded-lg border overflow-hidden flex items-center ${trackColor}`}
                          style={{
                            marginLeft: `${bar.leftPct}%`,
                            width: `${bar.widthPct}%`,
                          }}
                          title={`${sp.activityName}: Actual ${formatRupiahCompact(actual)} / SP Final ${formatRupiahCompact(
                            sp.spAmount
                          )} (${realUtilPct.toFixed(0)}%) · ${formatDateRangeShort(
                            sp.budgetPeriodStart,
                            sp.budgetPeriodEnd
                          )}`}
                        >
                          <div
                            className={`absolute inset-y-0 left-0 opacity-30 ${fillColor}`}
                            style={{ width: `${utilFillPct}%` }}
                          />
                          <div className="relative z-10 px-2.5 w-full flex items-center justify-between gap-2 text-xs font-mono tabular-nums text-[#172033]">
                            {isNarrowBar ? (
                              <span className="font-bold mx-auto">
                                {realUtilPct.toFixed(0)}%
                              </span>
                            ) : (
                              <>
                                <span className="font-bold whitespace-nowrap">
                                  {formatRupiahCompact(actual)} / {formatRupiahCompact(sp.spAmount)}
                                </span>
                                <span
                                  className={`shrink-0 hidden sm:inline font-bold ${
                                    over ? 'text-[#B83B4A]' : 'text-[#334155]'
                                  }`}
                                >
                                  {realUtilPct.toFixed(0)}%
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
