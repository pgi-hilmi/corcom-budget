import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  CalendarClock,
  CheckCircle2,
  FolderKanban,
} from 'lucide-react';
import type {
  BudgetEntry,
  FiscalYearSummary,
  QuotationItem,
} from '../types/budget';
import {
  formatDateRangeShort,
  formatRupiah,
  formatRupiahCompact,
  formatShortDate,
  getBudgetPeriodStatus,
  getQuotationItemsForSp,
  getSpActualAmount,
  resolveSpEffectiveQuarter,
} from '../utils/budgetMath';

interface BudgetPeriodSummaryViewProps {
  summary: FiscalYearSummary;
  entries: BudgetEntry[];
  quotations: QuotationItem[];
  onSelectSp: (sp: BudgetEntry) => void;
  onJumpToSp: (quarter: 'Q1' | 'Q2' | 'Q3' | 'Q4') => void;
}

export function BudgetPeriodSummaryView({
  summary,
  entries,
  quotations,
  onSelectSp,
  onJumpToSp,
}: BudgetPeriodSummaryViewProps) {
  const [selectedTab, setSelectedTab] = useState<'ALL' | 'Q1' | 'Q2' | 'Q3' | 'Q4'>('ALL');
  const todayIso = new Date().toISOString().slice(0, 10);

  const fySps = entries
    .filter((e) => e.entryType === 'STANDARD' && e.fiscalYear === summary.fiscalYear)
    .sort((a, b) => a.transactionDate.localeCompare(b.transactionDate));

  const visibleQuarters =
    selectedTab === 'ALL'
      ? summary.quarters
      : summary.quarters.filter((q) => q.quarterLabel === selectedTab);

  const fySpare = summary.totalSpBudget - summary.totalActual;

  return (
    <div className="space-y-6">
      {/* Yearly (FY) Budget Card */}
      <section className="bg-white border border-[#DCE3EC] rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#EBF2F9] text-[#2B5B8C] flex items-center justify-center shrink-0">
              <FolderKanban className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-[#172033]">
                Budget Tahunan (Yearly FY{summary.fiscalYear}) &amp; Kuartalan (Q1–Q4)
              </h2>
              <p className="text-sm text-[#475569] mt-0.5">
                Apr {summary.fiscalYear} – Mar {summary.fiscalYear + 1}. Jika judul SP mencantumkan{' '}
                <strong>Q1 / Q2 / Q3 / Q4</strong>, budget otomatis ditempatkan ke quarter judulnya beserta catatan koreksi.
              </p>
            </div>
          </div>

          {summary.quarterMovedCount > 0 && (
            <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#FEF4E8] border border-[#F0D2AE] text-xs font-semibold text-[#9A5B1E] shrink-0">
              <ArrowRightLeft className="w-4 h-4 shrink-0" />
              <span>{summary.quarterMovedCount} SP dipindahkan sesuai judul Q</span>
            </div>
          )}
        </div>

        {/* Yearly Totals Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 font-mono tabular-nums">
          <div className="rounded-xl bg-[#EBF2F9] border border-[#C2D5EA] p-4">
            <div className="font-sans text-xs font-semibold text-[#2B5B8C]">
              Budget Yearly (Total SP)
            </div>
            <div className="text-xl font-bold text-[#172033] mt-1">
              {formatRupiahCompact(summary.totalSpBudget)}
            </div>
            <div className="text-xs text-[#475569] mt-0.5">
              {formatRupiah(summary.totalSpBudget)} · {summary.spCount} SP
            </div>
          </div>
          <div className="rounded-xl bg-[#EFEFF9] border border-[#D0CFE9] p-4">
            <div className="font-sans text-xs font-semibold text-[#4F4E8C]">
              Actual dari SP (FY)
            </div>
            <div className="text-xl font-bold text-[#172033] mt-1">
              {formatRupiahCompact(summary.totalActual)}
            </div>
            <div className="text-xs text-[#475569] mt-0.5">
              {formatRupiah(summary.totalActual)} ({summary.utilizationPct.toFixed(1)}%)
            </div>
          </div>
          <div
            className={`rounded-xl border p-4 ${
              fySpare < 0
                ? 'bg-[#FDEEEF] border-[#F0C3C8]'
                : 'bg-[#EAF6F2] border-[#BCE0D5]'
            }`}
          >
            <div
              className={`font-sans text-xs font-semibold ${
                fySpare < 0 ? 'text-[#B83B4A]' : 'text-[#1F6E5C]'
              }`}
            >
              {fySpare < 0 ? 'Over Budget (FY)' : 'Sisa Budget (FY)'}
            </div>
            <div
              className={`text-xl font-bold mt-1 ${
                fySpare < 0 ? 'text-[#B83B4A]' : 'text-[#1F6E5C]'
              }`}
            >
              {formatRupiahCompact(fySpare)}
            </div>
            <div className="text-xs text-[#475569] mt-0.5">{formatRupiah(fySpare)}</div>
          </div>
          <div className="rounded-xl bg-[#FEF4E8] border border-[#F0D2AE] p-4">
            <div className="font-sans text-xs font-semibold text-[#9A5B1E]">
              Total BPH (Basic Price)
            </div>
            <div className="text-xl font-bold text-[#172033] mt-1">
              {formatRupiahCompact(summary.totalBphActual)}
            </div>
            <div className="text-xs text-[#9A5B1E] mt-0.5">
              Total Usage: {formatRupiahCompact(summary.totalUsage)}
            </div>
          </div>
        </div>

        {/* Quarter Selector Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {summary.quarters.map((q) => {
            const active = selectedTab === q.quarterLabel;
            const over = q.spareSp < 0;
            const pct = q.spBudget > 0 ? Math.min((q.actualAmount / q.spBudget) * 100, 100) : 0;
            return (
              <button
                key={q.quarterLabel}
                type="button"
                onClick={() =>
                  setSelectedTab((prev) => (prev === q.quarterLabel ? 'ALL' : q.quarterLabel))
                }
                className={`text-left rounded-xl border-2 p-4 transition-colors cursor-pointer ${
                  active
                    ? 'border-[#4F4E8C] bg-[#EFEFF9]/60'
                    : 'border-[#DCE3EC] bg-[#FCFDFE] hover:border-[#C2D5EA]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-sm font-bold text-[#2B5B8C]">
                    {q.quarterLabel}
                  </span>
                  <span className="text-xs font-medium text-[#475569]">{q.spCount} SP</span>
                </div>
                <div className="text-xs text-[#64748B] mt-0.5">{q.monthsRangeLabel}</div>
                <div className="mt-2 font-mono text-base font-bold text-[#172033] tabular-nums">
                  {formatRupiahCompact(q.spBudget)}
                </div>
                <div className="mt-1 flex items-center justify-between text-xs font-mono tabular-nums text-[#475569]">
                  <span>Act: {formatRupiahCompact(q.actualAmount)}</span>
                  <span className={over ? 'text-[#B83B4A] font-bold' : 'text-[#1F6E5C] font-bold'}>
                    {q.utilizationPct.toFixed(0)}%
                  </span>
                </div>
                <div className="h-1.5 w-full bg-slate-200/80 rounded-full overflow-hidden mt-2">
                  <div
                    className={`h-full ${over ? 'bg-[#B83B4A]' : 'bg-[#4F4E8C]'}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                {q.movedByTitleCount > 0 && (
                  <div className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-[#9A5B1E]">
                    <ArrowRightLeft className="w-3 h-3 shrink-0" />
                    {q.movedByTitleCount} SP pindah dari judul
                  </div>
                )}
              </button>
            );
          })}
        </div>

        {/* Filter pill strip */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {(['ALL', 'Q1', 'Q2', 'Q3', 'Q4'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setSelectedTab(tab)}
              className={`px-3.5 py-2 text-sm font-semibold rounded-xl border transition-colors cursor-pointer whitespace-nowrap ${
                selectedTab === tab
                  ? 'bg-[#2B5B8C] text-white border-[#2B5B8C]'
                  : 'bg-white text-[#334155] border-[#CBD5E1] hover:bg-[#F4F6FA]'
              }`}
            >
              {tab === 'ALL' ? 'Tampilkan Semua Quarter (Yearly)' : `Fokus ${tab}`}
            </button>
          ))}
        </div>
      </section>

      {/* Quarterly Breakdown Sections with SP List */}
      <div className="space-y-5">
        {visibleQuarters.map((q) => {
          const quarterSps = fySps.filter(
            (sp) => resolveSpEffectiveQuarter(sp).quarter === q.quarter
          );
          const qOver = q.spareSp < 0;

          return (
            <section
              key={q.quarterLabel}
              className="bg-white border border-[#DCE3EC] rounded-2xl overflow-hidden"
            >
              <div className="px-5 py-4 bg-[#F4F6FA] border-b border-[#DCE3EC] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="font-mono text-sm font-bold text-white bg-[#2B5B8C] px-2.5 py-0.5 rounded-lg">
                      {q.quarterLabel}
                    </span>
                    <h3 className="text-base font-bold text-[#172033]">
                      {q.monthsRangeLabel}
                    </h3>
                    <span className="text-xs font-medium text-[#475569]">
                      ({quarterSps.length} SP terdaftar)
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-4 text-xs sm:text-sm font-mono tabular-nums">
                  <span className="text-[#2B5B8C] font-bold">
                    SP: {formatRupiah(q.spBudget)}
                  </span>
                  <span className="text-[#4F4E8C] font-bold">
                    Actual: {formatRupiah(q.actualAmount)}
                  </span>
                  <span className={qOver ? 'text-[#B83B4A] font-bold' : 'text-[#1F6E5C] font-bold'}>
                    {qOver ? 'Over: ' : 'Sisa: '}
                    {formatRupiah(q.spareSp)}
                  </span>
                  <button
                    type="button"
                    onClick={() => onJumpToSp(q.quarterLabel)}
                    className="font-sans text-xs font-semibold text-[#2B5B8C] hover:underline cursor-pointer"
                  >
                    Kelola di SP →
                  </button>
                </div>
              </div>

              {quarterSps.length === 0 ? (
                <div className="px-5 py-8 text-center text-sm text-[#64748B]">
                  Belum ada SP yang masuk ke {q.quarterLabel}.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm border-collapse">
                    <thead>
                      <tr className="bg-[#FCFDFE] border-b border-[#DCE3EC] text-xs font-bold uppercase tracking-wide text-[#475569]">
                        <th className="py-2.5 px-4 text-left whitespace-nowrap">No. SP</th>
                        <th className="py-2.5 px-3 text-left">Nama Activity &amp; Catatan Quarter</th>
                        <th className="py-2.5 px-3 text-left whitespace-nowrap">Tgl SP &amp; Period</th>
                        <th className="py-2.5 px-3 text-right whitespace-nowrap">SP Budget</th>
                        <th className="py-2.5 px-3 text-right whitespace-nowrap">Actual</th>
                        <th className="py-2.5 px-3 text-right whitespace-nowrap">Sisa</th>
                        <th className="py-2.5 px-4 text-right whitespace-nowrap">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8F0]">
                      {quarterSps.map((sp) => {
                        const qInfo = resolveSpEffectiveQuarter(sp);
                        const actual = getSpActualAmount(sp, quotations);
                        const spare = sp.spAmount - actual;
                        const over = spare < 0;
                        const items = getQuotationItemsForSp(sp.id, quotations);
                        const pStatus = getBudgetPeriodStatus(sp.budgetPeriodEnd, todayIso);
                        const note = qInfo.quarterNote || sp.quarterNote || '';

                        return (
                          <tr
                            key={sp.id}
                            onClick={() => onSelectSp(sp)}
                            className="hover:bg-[#EBF2F9]/55 transition-colors cursor-pointer"
                          >
                            <td className="py-3 px-4 font-mono text-xs font-semibold text-[#2B5B8C] whitespace-nowrap align-top">
                              {sp.spNumber || 'SP'}
                            </td>
                            <td className="py-3 px-3 align-top">
                              <div className="font-semibold text-[#172033]">
                                {sp.activityName}
                              </div>
                              <div className="text-xs text-[#64748B] mt-0.5">
                                {items.length} item aktual
                              </div>
                              {note && (
                                <div className="mt-1.5 inline-flex items-start gap-1.5 text-xs font-semibold text-[#9A5B1E] bg-[#FEF4E8] border border-[#F0D2AE] rounded-lg px-2.5 py-1">
                                  <ArrowRightLeft className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                  <span>{note}</span>
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-3 text-xs text-[#475569] whitespace-nowrap align-top">
                              <div>Tgl: {formatShortDate(sp.transactionDate)}</div>
                              <div className="text-[#64748B] mt-0.5">
                                {formatDateRangeShort(sp.budgetPeriodStart, sp.budgetPeriodEnd)}
                              </div>
                            </td>
                            <td className="py-3 px-3 text-right font-mono text-xs font-semibold text-[#172033] tabular-nums whitespace-nowrap align-top">
                              {formatRupiah(sp.spAmount)}
                            </td>
                            <td className="py-3 px-3 text-right font-mono text-xs font-bold text-[#4F4E8C] tabular-nums whitespace-nowrap align-top">
                              {formatRupiah(actual)}
                            </td>
                            <td
                              className={`py-3 px-3 text-right font-mono text-xs font-bold tabular-nums whitespace-nowrap align-top ${
                                over ? 'text-[#B83B4A]' : 'text-[#1F6E5C]'
                              }`}
                            >
                              {formatRupiah(spare)}
                            </td>
                            <td className="py-3 px-4 text-right whitespace-nowrap align-top">
                              <div className="flex flex-col items-end gap-1">
                                {over && (
                                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#B83B4A] bg-[#FDEEEF] border border-[#F0C3C8] px-2 py-0.5 rounded-md">
                                    <AlertTriangle className="w-3 h-3" />
                                    Over Budget
                                  </span>
                                )}
                                <span
                                  className={`inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-md border ${
                                    pStatus.state === 'EXPIRED'
                                      ? 'text-[#B83B4A] bg-[#FDEEEF] border-[#F0C3C8]'
                                      : pStatus.state === 'EXPIRING_SOON'
                                        ? 'text-[#9A5B1E] bg-[#FEF4E8] border-[#F0D2AE]'
                                        : 'text-[#1F6E5C] bg-[#EAF6F2] border-[#BCE0D5]'
                                  }`}
                                >
                                  {pStatus.state === 'EXPIRED' ? (
                                    <AlertTriangle className="w-3 h-3" />
                                  ) : pStatus.state === 'EXPIRING_SOON' ? (
                                    <CalendarClock className="w-3 h-3" />
                                  ) : (
                                    <CheckCircle2 className="w-3 h-3" />
                                  )}
                                  {pStatus.label}
                                </span>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
