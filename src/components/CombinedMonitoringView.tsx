import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronRight,
  Search,
  X,
} from 'lucide-react';
import {
  STATUS_LABELS,
  type BudgetEntry,
  type BudgetSource,
  type QuotationItem,
} from '../types/budget';
import {
  buildCombinedActivityRows,
  formatRupiah,
  formatRupiahCompact,
  normalizeSourceCategory,
} from '../utils/budgetMath';

interface CombinedMonitoringViewProps {
  fiscalYear: number;
  budgetSources: BudgetSource[];
  entries: BudgetEntry[];
  quotations: QuotationItem[];
  onOpenSpHistory: (sp: BudgetEntry) => void;
  onJumpToSources: () => void;
}

export function CombinedMonitoringView({
  fiscalYear,
  budgetSources,
  entries,
  quotations,
  onOpenSpHistory,
  onJumpToSources,
}: CombinedMonitoringViewProps) {
  const [search, setSearch] = useState('');
  const [quarterFilter, setQuarterFilter] = useState<'ALL' | 'Q1' | 'Q2' | 'Q3' | 'Q4'>('ALL');
  const [groupFilter, setGroupFilter] = useState<string>('ALL');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const allRows = useMemo(
    () => buildCombinedActivityRows(budgetSources, entries, quotations, fiscalYear),
    [budgetSources, entries, quotations, fiscalYear]
  );

  const groupOptions = useMemo(() => {
    const set = new Set<string>();
    for (const r of allRows) {
      if (r.sourceCategory) {
        set.add(normalizeSourceCategory(r.sourceCategory));
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [allRows]);

  useEffect(() => {
    if (!selectedKey) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedKey(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedKey]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allRows.filter((row) => {
      if (quarterFilter !== 'ALL' && row.quarterLabel !== quarterFilter) return false;
      if (groupFilter !== 'ALL') {
        const label = row.sourceCategory ? normalizeSourceCategory(row.sourceCategory) : '';
        if (label !== groupFilter) return false;
      }
      if (!q) return true;
      return (
        row.activityName.toLowerCase().includes(q) ||
        (row.source?.code.toLowerCase().includes(q) ?? false) ||
        (row.sourceCategory?.toLowerCase().includes(q) ?? false) ||
        row.spRows.some(
          (sr) =>
            sr.sp.activityName.toLowerCase().includes(q) ||
            sr.sp.spNumber.toLowerCase().includes(q) ||
            sr.actualItems.some(
              (item) =>
                item.activityName.toLowerCase().includes(q) ||
                item.vendor.toLowerCase().includes(q)
            )
        )
      );
    });
  }, [allRows, quarterFilter, groupFilter, search]);

  const selectedRow = useMemo(
    () => allRows.find((r) => r.key === selectedKey) ?? null,
    [allRows, selectedKey]
  );

  const totals = useMemo(() => {
    const approved = filteredRows.reduce((s, r) => s + r.approvedAmount, 0);
    const spTotal = filteredRows.reduce((s, r) => s + r.spTotal, 0);
    const actualTotal = filteredRows.reduce((s, r) => s + r.actualTotal, 0);
    const base = approved > 0 ? approved : spTotal;
    const utilPct = base > 0 ? (actualTotal / base) * 100 : 0;
    const spPct = approved > 0 ? (spTotal / approved) * 100 : 0;
    return { approved, spTotal, actualTotal, utilPct, spPct };
  }, [filteredRows]);

  const getUtilTone = (pct: number) => {
    if (pct > 100) {
      return {
        text: 'text-[#B83B4A]',
        bar: 'bg-[#B83B4A]',
        bg: 'bg-[#FDEEEF] border-[#F0C3C8]',
      };
    }
    if (pct >= 85) {
      return {
        text: 'text-[#9A5B1E]',
        bar: 'bg-[#C98642]',
        bg: 'bg-[#FEF4E8] border-[#F0D2AE]',
      };
    }
    return {
      text: 'text-[#1F6E5C]',
      bar: 'bg-[#2B5B8C]',
      bg: 'bg-[#EAF6F2] border-[#BCE0D5]',
    };
  };

  return (
    <div className="space-y-4">
      {/* Compact 4-Tile KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white border border-[#DCE3EC] rounded-2xl p-4">
          <div className="text-xs font-bold uppercase tracking-wide text-[#475569]">
            Budget Approval
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-[#172033] tabular-nums">
            {formatRupiahCompact(totals.approved)}
          </div>
          <div className="mt-0.5 font-mono text-xs text-[#64748B] tabular-nums">
            {filteredRows.length} activity
          </div>
        </div>

        <div className="bg-white border border-[#DCE3EC] rounded-2xl p-4">
          <div className="text-xs font-bold uppercase tracking-wide text-[#2B5B8C]">
            Total SP (SAP)
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-[#2B5B8C] tabular-nums">
            {formatRupiahCompact(totals.spTotal)}
          </div>
          <div className="mt-0.5 font-mono text-xs text-[#64748B] tabular-nums">
            {totals.spPct.toFixed(0)}% dari Approval
          </div>
        </div>

        <div className="bg-white border border-[#DCE3EC] rounded-2xl p-4">
          <div className="text-xs font-bold uppercase tracking-wide text-[#4F4E8C]">
            Total Actual
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-[#4F4E8C] tabular-nums">
            {formatRupiahCompact(totals.actualTotal)}
          </div>
          <div className="mt-0.5 font-mono text-xs text-[#64748B] tabular-nums">
            Sisa {formatRupiahCompact(totals.approved - totals.actualTotal)}
          </div>
        </div>

        <div className="bg-[#EBF2F9] border border-[#C2D5EA] rounded-2xl p-4">
          <div className="text-xs font-bold uppercase tracking-wide text-[#2B5B8C]">
            Utilisasi Actual
          </div>
          <div
            className={`mt-1.5 font-mono text-2xl font-bold tabular-nums ${
              totals.utilPct > 100 ? 'text-[#B83B4A]' : 'text-[#172033]'
            }`}
          >
            {totals.utilPct.toFixed(1)}%
          </div>
          <div className="mt-2 h-1.5 w-full bg-white/80 rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${
                totals.utilPct > 100 ? 'bg-[#B83B4A]' : 'bg-[#2B5B8C]'
              }`}
              style={{ width: `${Math.min(Math.max(totals.utilPct, 0), 100)}%` }}
            />
          </div>
        </div>
      </div>

      {/* Compact Filter Bar */}
      <div className="bg-white border border-[#DCE3EC] rounded-2xl p-3.5 flex flex-col lg:flex-row lg:items-center gap-3">
        <div
          className="inline-flex items-center p-1 bg-[#F4F6FA] rounded-xl shrink-0"
          role="group"
          aria-label="Filter Quarter"
        >
          {(['ALL', 'Q1', 'Q2', 'Q3', 'Q4'] as const).map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => setQuarterFilter(q)}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                quarterFilter === q
                  ? 'bg-white text-[#2B5B8C] shadow-xs'
                  : 'text-[#475569] hover:text-[#172033]'
              }`}
            >
              {q === 'ALL' ? 'Semua' : q}
            </button>
          ))}
        </div>

        <select
          aria-label="Filter Kelompok"
          value={groupFilter}
          onChange={(e) => setGroupFilter(e.target.value)}
          className="border border-[#CBD5E1] rounded-xl px-3 py-2 text-sm bg-white text-[#172033] shrink-0 focus:outline-none focus:border-[#2B5B8C]"
        >
          <option value="ALL">Semua Kelompok</option>
          {groupOptions.map((g) => (
            <option key={g} value={g}>
              {g}
            </option>
          ))}
        </select>

        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari activity, SP, atau vendor..."
            aria-label="Cari activity utilisasi"
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-xl text-[#172033] placeholder:text-slate-400 focus:outline-none focus:border-[#2B5B8C]"
          />
        </div>
      </div>

      {/* Activity Utilization List (Click for Detail Drawer) */}
      {filteredRows.length === 0 ? (
        <div className="bg-white border border-[#DCE3EC] rounded-2xl px-6 py-12 text-center space-y-3">
          <p className="text-sm font-semibold text-[#475569]">
            Belum ada activity untuk filter ini.
          </p>
          <button
            type="button"
            onClick={onJumpToSources}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#2B5B8C] hover:bg-[#224A72] rounded-xl cursor-pointer"
          >
            Kelola Source Budget
          </button>
        </div>
      ) : (
        <div className="bg-white border border-[#DCE3EC] rounded-2xl overflow-hidden divide-y divide-[#E8EDF4]">
          {filteredRows.map((row) => {
            const hasApproval = row.approvedAmount > 0;
            const utilPct = hasApproval ? row.actualVsApprovalPct : row.actualVsSpPct;
            const spPct = hasApproval ? row.spVsApprovalPct : 100;
            const tone = getUtilTone(utilPct);
            const barWidth = Math.min(Math.max(utilPct, 0), 100);
            const spMarker = Math.min(Math.max(spPct, 0), 100);
            const isOver = utilPct > 100 || (hasApproval && row.remainingApproval < 0);
            const groupLabel = row.sourceCategory
              ? normalizeSourceCategory(row.sourceCategory)
              : '';

            return (
              <button
                key={row.key}
                type="button"
                onClick={() => setSelectedKey(row.key)}
                className="w-full text-left px-5 py-4 hover:bg-[#F4F6FA]/80 transition-colors cursor-pointer grid grid-cols-1 lg:grid-cols-12 gap-3 lg:gap-4 items-center"
              >
                {/* Activity Identity */}
                <div className="lg:col-span-4 min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-xs font-bold text-[#2B5B8C] bg-[#EBF2F9] px-2 py-0.5 rounded">
                      {row.quarterLabel}
                    </span>
                    {groupLabel && (
                      <span className="text-[11px] font-semibold text-[#475569] bg-[#F4F6FA] border border-[#DCE3EC] px-2 py-0.5 rounded">
                        {groupLabel}
                      </span>
                    )}
                    <span className="font-mono text-[11px] text-[#64748B]">
                      {row.spRows.length} SP
                    </span>
                    {isOver && (
                      <AlertTriangle
                        className="w-3.5 h-3.5 text-[#B83B4A] shrink-0"
                        aria-label="Over budget"
                      />
                    )}
                  </div>
                  <div className="mt-1 font-bold text-[15px] text-[#172033] truncate">
                    {row.activityName}
                  </div>
                </div>

                {/* Utilization Bar + Bold Percentage */}
                <div className="lg:col-span-5 flex items-center gap-3.5">
                  <div className="flex-1 min-w-0">
                    <div className="relative h-2.5 w-full bg-[#E8EDF4] rounded-full overflow-hidden">
                      {/* SP Allocation Backdrop */}
                      {hasApproval && spMarker > 0 && (
                        <div
                          className="absolute inset-y-0 left-0 bg-[#C2D5EA]/80 rounded-full"
                          style={{ width: `${spMarker}%` }}
                        />
                      )}
                      {/* Actual Utilization Bar */}
                      <div
                        className={`relative h-full rounded-full transition-all duration-300 ${tone.bar}`}
                        style={{ width: `${barWidth}%` }}
                      />
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[11px] font-mono text-[#64748B] tabular-nums">
                      <span>Actual {utilPct.toFixed(0)}%</span>
                      <span>SP {spPct.toFixed(0)}%</span>
                    </div>
                  </div>
                  <div
                    className={`w-[74px] text-right font-mono text-base font-bold tabular-nums shrink-0 ${tone.text}`}
                  >
                    {utilPct.toFixed(1)}%
                  </div>
                </div>

                {/* Compact Figures + Drilldown Arrow */}
                <div className="lg:col-span-3 flex items-center justify-between lg:justify-end gap-3">
                  <div className="lg:text-right font-mono tabular-nums">
                    <div className="text-sm font-bold text-[#172033] whitespace-nowrap">
                      {formatRupiahCompact(row.actualTotal)}{' '}
                      <span className="font-normal text-[#64748B]">
                        / {formatRupiahCompact(hasApproval ? row.approvedAmount : row.spTotal)}
                      </span>
                    </div>
                    <div
                      className={`text-[11px] font-semibold whitespace-nowrap ${
                        row.remainingVsApproval < 0 ? 'text-[#B83B4A]' : 'text-[#1F6E5C]'
                      }`}
                    >
                      Sisa {formatRupiahCompact(hasApproval ? row.remainingVsApproval : row.remainingSp)}
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[#94A3B8] shrink-0" />
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Click-for-Detail Slide-Over Drawer */}
      {selectedRow && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-[#172033]/35 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-label={`Detail utilisasi ${selectedRow.activityName}`}
        >
          <div
            className="fixed inset-0"
            onClick={() => setSelectedKey(null)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-full max-w-2xl bg-white h-full shadow-2xl border-l border-[#DCE3EC] flex flex-col">
            {/* Drawer Header */}
            <div className="px-6 py-4 bg-[#F4F6FA] border-b border-[#DCE3EC] flex items-start justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs font-mono font-bold text-[#2B5B8C]">
                  <span>{selectedRow.quarterLabel}</span>
                  {selectedRow.source && (
                    <>
                      <span>·</span>
                      <span>{selectedRow.source.code}</span>
                    </>
                  )}
                  {selectedRow.sourceCategory && (
                    <>
                      <span>·</span>
                      <span>{normalizeSourceCategory(selectedRow.sourceCategory)}</span>
                    </>
                  )}
                </div>
                <h3 className="text-lg font-bold text-[#172033] mt-0.5 leading-snug">
                  {selectedRow.activityName}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedKey(null)}
                aria-label="Tutup detail utilisasi"
                className="p-2 text-[#475569] hover:text-[#172033] hover:bg-slate-200/70 rounded-lg cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Drawer Body */}
            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              {/* 4 Compact Summary Boxes */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono tabular-nums">
                <div className="rounded-xl border border-[#DCE3EC] bg-[#F4F6FA] p-3">
                  <div className="font-sans text-[11px] font-semibold text-[#475569]">First Plan</div>
                  <div className="text-sm font-bold text-[#334155] mt-1">
                    {formatRupiahCompact(selectedRow.firstPlanAmount)}
                  </div>
                </div>
                <div className="rounded-xl border border-[#C2D5EA] bg-[#EBF2F9] p-3">
                  <div className="font-sans text-[11px] font-semibold text-[#2B5B8C]">Approval</div>
                  <div className="text-sm font-bold text-[#2B5B8C] mt-1">
                    {formatRupiahCompact(selectedRow.approvedAmount)}
                  </div>
                </div>
                <div className="rounded-xl border border-[#DCE3EC] bg-white p-3">
                  <div className="font-sans text-[11px] font-semibold text-[#475569]">
                    SP ({selectedRow.spVsApprovalPct.toFixed(0)}%)
                  </div>
                  <div className="text-sm font-bold text-[#172033] mt-1">
                    {formatRupiahCompact(selectedRow.spTotal)}
                  </div>
                </div>
                <div className="rounded-xl border border-[#D0CFE9] bg-[#EFEFF9] p-3">
                  <div className="font-sans text-[11px] font-semibold text-[#4F4E8C]">
                    Actual ({selectedRow.actualVsApprovalPct.toFixed(1)}%)
                  </div>
                  <div className="text-sm font-bold text-[#4F4E8C] mt-1">
                    {formatRupiahCompact(selectedRow.actualTotal)}
                  </div>
                </div>
              </div>

              {/* Linked SPs & Actuals */}
              <div className="space-y-3">
                <div className="text-xs font-bold uppercase tracking-wide text-[#475569]">
                  Rincian SP &amp; Actual ({selectedRow.spRows.length} SP)
                </div>

                {selectedRow.spRows.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[#CBD5E1] py-8 text-center text-sm text-[#64748B]">
                    Belum ada SP terdaftar.
                  </div>
                ) : (
                  selectedRow.spRows.map((sr) => (
                    <div
                      key={sr.sp.id}
                      className="rounded-xl border border-[#DCE3EC] overflow-hidden bg-white"
                    >
                      <div className="px-4 py-3 bg-[#FCFDFE] border-b border-[#E8EDF4] flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-bold text-[#2B5B8C] bg-[#EBF2F9] px-2 py-0.5 rounded">
                              {sr.sp.spNumber || 'SP'}
                            </span>
                            <span className="font-mono text-xs text-[#64748B]">
                              {sr.effectiveQuarter}
                            </span>
                            <span
                              className={`font-mono text-xs font-bold ${
                                sr.isOverSp ? 'text-[#B83B4A]' : 'text-[#1F6E5C]'
                              }`}
                            >
                              {sr.utilizationPct.toFixed(0)}%
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedKey(null);
                              onOpenSpHistory(sr.sp);
                            }}
                            className="text-sm font-bold text-[#172033] hover:text-[#2B5B8C] hover:underline mt-1 text-left cursor-pointer"
                          >
                            {sr.sp.activityName}
                          </button>
                        </div>

                        <div className="font-mono text-xs tabular-nums text-right">
                          <div className="text-[#4F4E8C] font-bold">
                            {formatRupiah(sr.actualTotal)}
                          </div>
                          <div className="text-[#64748B]">
                            dari SP {formatRupiah(sr.sp.spAmount)}
                          </div>
                        </div>
                      </div>

                      {sr.actualItems.length > 0 && (
                        <div className="divide-y divide-[#EEF2F7]">
                          {sr.actualItems.map((item) => (
                            <div
                              key={item.id}
                              className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs"
                            >
                              <div className="min-w-0">
                                <div className="font-semibold text-[#172033] truncate">
                                  {item.activityName}
                                </div>
                                <div className="text-[#64748B] truncate">
                                  {item.vendor || '—'} · {STATUS_LABELS[item.status]}
                                </div>
                              </div>
                              <div className="font-mono font-bold text-[#4F4E8C] tabular-nums shrink-0">
                                {formatRupiah(item.amount)}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
