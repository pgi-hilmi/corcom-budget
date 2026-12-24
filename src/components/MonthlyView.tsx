import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  ArrowRightLeft,
  Calculator,
  Check,
  ChevronDown,
  ChevronRight,
  Lock,
  Search,
  X,
} from 'lucide-react';
import type {
  BudgetEntry,
  BudgetSource,
  FiscalYearSummary,
  QuotationItem,
  SummaryDrilldownPayload,
} from '../types/budget';
import {
  buildMonthlySourceMatrix,
  formatRupiah,
  formatRupiahCompact,
  getSelectableKeysForSourceRow,
  getSelectableKeysForSpRow,
  makeMatrixCellKey,
  summarizeSelectedMatrixCells,
  type MonthlySourceMatrixGroup,
  type MonthlySpMatrixCell,
  type MonthlySpMatrixRow,
} from '../utils/budgetMath';

interface MonthlyViewProps {
  summary: FiscalYearSummary;
  entries: BudgetEntry[];
  quotations?: QuotationItem[];
  budgetSources?: BudgetSource[];
  onOpenDrilldown: (payload: SummaryDrilldownPayload) => void;
  onSelectSp?: (sp: BudgetEntry) => void;
}

type QuarterFilter = 'ALL' | 'Q1' | 'Q2' | 'Q3' | 'Q4';
type MatrixGroupMode = 'SOURCE' | 'SP';

const QUARTER_STYLES: Record<
  'Q1' | 'Q2' | 'Q3' | 'Q4',
  {
    headerBg: string;
    headerText: string;
    subBg: string;
    textAccent: string;
    activeBtn: string;
    monthsDesc: string;
  }
> = {
  Q1: {
    headerBg: 'bg-[#ECFDF5]',
    headerText: 'text-[#0F766E]',
    subBg: 'bg-[#F0FDF9]',
    textAccent: 'text-[#0F766E]',
    activeBtn: 'bg-[#0D9488] text-white',
    monthsDesc: 'Apr – Jun',
  },
  Q2: {
    headerBg: 'bg-[#EFF6FF]',
    headerText: 'text-[#1D4ED8]',
    subBg: 'bg-[#F5F9FF]',
    textAccent: 'text-[#1D4ED8]',
    activeBtn: 'bg-[#2563EB] text-white',
    monthsDesc: 'Jul – Sep',
  },
  Q3: {
    headerBg: 'bg-[#F5F3FF]',
    headerText: 'text-[#6D28D9]',
    subBg: 'bg-[#FAF8FF]',
    textAccent: 'text-[#6D28D9]',
    activeBtn: 'bg-[#7C3AED] text-white',
    monthsDesc: 'Okt – Des',
  },
  Q4: {
    headerBg: 'bg-[#FFFBEB]',
    headerText: 'text-[#B45309]',
    subBg: 'bg-[#FFFDF2]',
    textAccent: 'text-[#B45309]',
    activeBtn: 'bg-[#D97706] text-white',
    monthsDesc: 'Jan – Mar',
  },
};

export function MonthlyView({
  summary,
  entries,
  quotations = [],
  budgetSources = [],
  onOpenDrilldown,
  onSelectSp,
}: MonthlyViewProps) {
  const [groupMode, setGroupMode] = useState<MatrixGroupMode>('SOURCE');
  const [quarterFilter, setQuarterFilter] = useState<QuarterFilter>('ALL');
  const [search, setSearch] = useState('');
  const [expandedSourceIds, setExpandedSourceIds] = useState<Set<string>>(() => new Set());
  const [selectedCellKeys, setSelectedCellKeys] = useState<Set<string>>(() => new Set());
  const dragModeRef = useRef<'add' | 'remove' | null>(null);

  const sourceMatrix = useMemo(
    () => buildMonthlySourceMatrix(entries, quotations, budgetSources, summary.fiscalYear),
    [entries, quotations, budgetSources, summary.fiscalYear]
  );

  // Clear selection when fiscal year changes
  useEffect(() => {
    setSelectedCellKeys(new Set());
  }, [summary.fiscalYear]);

  // End pointer drag globally on pointerup/cancel & clear selection on Escape
  useEffect(() => {
    const endDrag = () => {
      dragModeRef.current = null;
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedCellKeys(new Set());
      }
    };
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerup', endDrag);
      window.removeEventListener('pointercancel', endDrag);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const visibleMonths = useMemo(() => {
    if (quarterFilter === 'ALL') return sourceMatrix.months;
    return sourceMatrix.months.filter((m) => m.quarterLabel === quarterFilter);
  }, [sourceMatrix.months, quarterFilter]);

  const visibleMonthKeys = useMemo(
    () => visibleMonths.map((m) => m.monthKey),
    [visibleMonths]
  );

  const quarterGroups = useMemo(() => {
    const groups: {
      quarterLabel: 'Q1' | 'Q2' | 'Q3' | 'Q4';
      months: typeof visibleMonths;
    }[] = [];
    for (const m of visibleMonths) {
      const existing = groups.find((g) => g.quarterLabel === m.quarterLabel);
      if (existing) existing.months.push(m);
      else groups.push({ quarterLabel: m.quarterLabel, months: [m] });
    }
    return groups;
  }, [visibleMonths]);

  const filteredSpRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sourceMatrix.allSpRows.filter((row) => {
      if (quarterFilter !== 'ALL') {
        const hasVisibleMonthValue = visibleMonths.some(
          (m) => row.cellsByMonth[m.monthKey]?.hasValue
        );
        if (!hasVisibleMonthValue && row.effectiveQuarter !== quarterFilter) return false;
      }
      if (!q) return true;
      return (
        row.sp.activityName.toLowerCase().includes(q) ||
        row.sp.spNumber.toLowerCase().includes(q) ||
        row.sourceName.toLowerCase().includes(q) ||
        row.sourceCategory.toLowerCase().includes(q)
      );
    });
  }, [sourceMatrix.allSpRows, quarterFilter, visibleMonths, search]);

  const filteredSourceGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    const out: MonthlySourceMatrixGroup[] = [];

    for (const group of sourceMatrix.groups) {
      const sourceMatchesSearch =
        !q ||
        group.name.toLowerCase().includes(q) ||
        group.code.toLowerCase().includes(q) ||
        group.category.toLowerCase().includes(q);

      const matchingSpRows = group.spRows.filter((row) => {
        if (quarterFilter !== 'ALL') {
          const hasVisibleMonthValue = visibleMonths.some(
            (m) => row.cellsByMonth[m.monthKey]?.hasValue
          );
          if (!hasVisibleMonthValue && row.effectiveQuarter !== quarterFilter) return false;
        }
        if (sourceMatchesSearch) return true;
        return (
          row.sp.activityName.toLowerCase().includes(q) ||
          row.sp.spNumber.toLowerCase().includes(q)
        );
      });

      const matchesQuarterWhenEmpty =
        group.spRows.length === 0 &&
        sourceMatchesSearch &&
        (quarterFilter === 'ALL' || group.quarterLabel === quarterFilter);

      if (matchingSpRows.length === 0 && !matchesQuarterWhenEmpty) continue;

      // Recalculate group month cells from matchingSpRows so filtered totals match visible rows
      const cellsByMonth: Record<string, MonthlySpMatrixCell> = {};
      for (const m of sourceMatrix.months) {
        let spAmount = 0;
        let actualAmount = 0;
        let hasValue = false;
        for (const r of matchingSpRows) {
          const c = r.cellsByMonth[m.monthKey];
          if (!c) continue;
          spAmount += c.spAmount;
          actualAmount += c.actualAmount;
          if (c.hasValue) hasValue = true;
        }
        cellsByMonth[m.monthKey] = {
          monthKey: m.monthKey,
          spAmount,
          actualAmount,
          spareSp: spAmount - actualAmount,
          hasValue,
        };
      }

      const totalSp = matchingSpRows.reduce((s, r) => s + r.totalSp, 0);
      const totalActual = matchingSpRows.reduce((s, r) => s + r.totalActual, 0);

      out.push({
        ...group,
        spRows: matchingSpRows,
        cellsByMonth,
        totalSp,
        totalActual,
        totalSpare: totalSp - totalActual,
        isOverSp: totalActual > totalSp,
        isOverSource: group.approvedAmount > 0 && totalSp > group.approvedAmount,
      });
    }

    return out;
  }, [sourceMatrix.groups, sourceMatrix.months, quarterFilter, visibleMonths, search]);

  const activeRowsForFooter = useMemo(() => {
    if (groupMode === 'SP') return filteredSpRows;
    return filteredSourceGroups.flatMap((g) => g.spRows);
  }, [groupMode, filteredSpRows, filteredSourceGroups]);

  const filteredTotals = useMemo(() => {
    const byMonth: Record<string, { spAmount: number; actualAmount: number; spareSp: number }> = {};
    for (const m of visibleMonths) {
      byMonth[m.monthKey] = { spAmount: 0, actualAmount: 0, spareSp: 0 };
    }
    let totalSp = 0;
    let totalActual = 0;
    for (const row of activeRowsForFooter) {
      for (const m of visibleMonths) {
        const cell = row.cellsByMonth[m.monthKey];
        if (!cell) continue;
        byMonth[m.monthKey].spAmount += cell.spAmount;
        byMonth[m.monthKey].actualAmount += cell.actualAmount;
        byMonth[m.monthKey].spareSp += cell.spareSp;
        totalSp += cell.spAmount;
        totalActual += cell.actualAmount;
      }
    }
    const totalApproved = filteredSourceGroups.reduce((s, g) => s + g.approvedAmount, 0);
    return {
      byMonth,
      totalSp,
      totalActual,
      totalSpare: totalSp - totalActual,
      totalApproved,
      totalApprovalRemaining: totalApproved - totalSp,
    };
  }, [activeRowsForFooter, visibleMonths, filteredSourceGroups]);

  // Selection summary across all selected spId::monthKey leaf cells (deduplicated)
  const selectionSummary = useMemo(
    () => summarizeSelectedMatrixCells(sourceMatrix.allSpRows, selectedCellKeys),
    [sourceMatrix.allSpRows, selectedCellKeys]
  );

  const applyKeysToSelection = useCallback((keys: string[], mode: 'add' | 'remove') => {
    if (keys.length === 0) return;
    setSelectedCellKeys((prev) => {
      const next = new Set(prev);
      for (const k of keys) {
        if (mode === 'add') next.add(k);
        else next.delete(k);
      }
      return next;
    });
  }, []);

  const handleCellPointerDown = useCallback(
    (keys: string[], e: React.PointerEvent) => {
      if (e.button !== 0 || keys.length === 0) return;
      e.preventDefault();
      e.stopPropagation();
      const allAlreadySelected = keys.every((k) => selectedCellKeys.has(k));
      const mode: 'add' | 'remove' = allAlreadySelected ? 'remove' : 'add';
      dragModeRef.current = mode;
      applyKeysToSelection(keys, mode);
    },
    [selectedCellKeys, applyKeysToSelection]
  );

  const handleCellPointerEnter = useCallback(
    (keys: string[], e: React.PointerEvent) => {
      if (!dragModeRef.current || keys.length === 0) return;
      // Ensure primary mouse button is still pressed
      if ((e.buttons & 1) === 0) {
        dragModeRef.current = null;
        return;
      }
      applyKeysToSelection(keys, dragModeRef.current);
    },
    [applyKeysToSelection]
  );

  const toggleSourceExpand = useCallback((sourceId: string) => {
    setExpandedSourceIds((prev) => {
      const next = new Set(prev);
      if (next.has(sourceId)) next.delete(sourceId);
      else next.add(sourceId);
      return next;
    });
  }, []);

  const expandAllSources = useCallback(() => {
    setExpandedSourceIds(new Set(filteredSourceGroups.map((g) => g.sourceId)));
  }, [filteredSourceGroups]);

  const collapseAllSources = useCallback(() => {
    setExpandedSourceIds(new Set());
  }, []);

  const chartData = useMemo(() => {
    const allowedMonths =
      quarterFilter === 'ALL'
        ? summary.months
        : summary.months.filter((m) => m.quarterLabel === quarterFilter);
    return allowedMonths.map((m) => ({
      name: `${m.labelShort} (${m.quarterLabel})`,
      monthKey: `${m.calendarYear}-${String(m.calendarMonth).padStart(2, '0')}`,
      labelFull: m.labelFull,
      quarterLabel: m.quarterLabel,
      'SP Budget': m.spBudget,
      'Aktual SP': m.actualAmount,
      BPH: m.bphActual,
    }));
  }, [summary.months, quarterFilter]);

  const getSelectionState = (keys: string[]): 'none' | 'partial' | 'full' => {
    if (keys.length === 0) return 'none';
    let count = 0;
    for (const k of keys) {
      if (selectedCellKeys.has(k)) count += 1;
    }
    if (count === 0) return 'none';
    return count === keys.length ? 'full' : 'partial';
  };

  const renderMetricCell = (params: {
    keyId: string;
    spAmount: number;
    actualAmount: number;
    spareSp: number;
    hasValue: boolean;
    selectableKeys: string[];
    isSourceSubtotal?: boolean;
    isRowTotal?: boolean;
  }) => {
    const {
      keyId,
      spAmount,
      actualAmount,
      spareSp,
      hasValue,
      selectableKeys,
      isSourceSubtotal = false,
      isRowTotal = false,
    } = params;

    if (!hasValue && !isRowTotal) {
      return (
        <td
          key={keyId}
          className={`py-2.5 px-2 text-center border-r border-[#EEF2F6] text-[#CBD5E1] align-middle select-none ${
            isSourceSubtotal ? 'bg-[#F1F5F9]/75' : ''
          }`}
        >
          —
        </td>
      );
    }

    const selState = getSelectionState(selectableKeys);
    const isOverCell = spareSp < 0;
    const canSelect = selectableKeys.length > 0;

    let bgClass = isRowTotal
      ? isSourceSubtotal
        ? 'bg-[#E2E8F0]/70'
        : 'bg-[#F8FAFC]'
      : isSourceSubtotal
        ? isOverCell
          ? 'bg-[#FFE4E6]/65'
          : 'bg-[#EFF6FF]/65'
        : isOverCell
          ? 'bg-[#FFF1F2]/70'
          : 'bg-[#F8FAFF]/55';

    let ringClass = '';
    if (selState === 'full') {
      bgClass = 'bg-[#DBEAFE]';
      ringClass = 'ring-2 ring-inset ring-[#2563EB]';
    } else if (selState === 'partial') {
      bgClass = 'bg-[#EFF6FF]';
      ringClass = 'ring-1 ring-inset ring-[#60A5FA]';
    }

    return (
      <td
        key={keyId}
        onPointerDown={(e) => handleCellPointerDown(selectableKeys, e)}
        onPointerEnter={(e) => handleCellPointerEnter(selectableKeys, e)}
        data-selectable-cell={canSelect ? 'true' : undefined}
        data-selected={selState !== 'none' ? selState : undefined}
        title={`${isSourceSubtotal ? 'Total Budget Approval' : 'Nominal SP'}\nSP: ${formatRupiah(spAmount)}\nAktual SP: ${formatRupiah(actualAmount)}\nSisa SP: ${formatRupiah(spareSp)}${
          canSelect ? '\nKlik atau tahan & geser untuk hitung total pilihan' : ''
        }`}
        className={`relative py-2 ${isRowTotal ? 'px-3.5 border-l border-[#CBD5E1]' : 'px-2.5 border-r border-[#E2E8F0]'} align-top tabular-nums whitespace-nowrap select-none transition-colors ${bgClass} ${ringClass} ${
          canSelect ? 'cursor-cell hover:bg-[#DBEAFE]/60' : ''
        }`}
      >
        {selState === 'full' && (
          <span
            aria-hidden="true"
            className="absolute top-1 right-1 w-3.5 h-3.5 rounded-full bg-[#2563EB] text-white inline-flex items-center justify-center"
          >
            <Check className="w-2.5 h-2.5 stroke-[3]" />
          </span>
        )}
        <div className={`space-y-0.5 ${selState === 'full' ? 'pr-3' : ''}`}>
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className={`${isSourceSubtotal ? 'text-[#334155] font-semibold' : 'text-[#64748B] font-medium'}`}>
              SP
            </span>
            <span className={`${isSourceSubtotal ? 'font-extrabold' : 'font-bold'} text-[#1D4ED8]`}>
              {formatRupiahCompact(spAmount)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className={`${isSourceSubtotal ? 'text-[#334155] font-semibold' : 'text-[#64748B] font-medium'}`}>
              Akt
            </span>
            <span className={`${isSourceSubtotal ? 'font-extrabold' : 'font-bold'} text-[#6D28D9]`}>
              {formatRupiahCompact(actualAmount)}
            </span>
          </div>
          <div className={`flex items-center justify-between gap-2 text-xs pt-0.5 border-t ${isSourceSubtotal ? 'border-[#CBD5E1]' : 'border-[#E2E8F0]'}`}>
            <span className={`${isSourceSubtotal ? 'text-[#334155] font-semibold' : 'text-[#64748B] font-medium'}`}>
              Sisa
            </span>
            <span
              className={`font-extrabold ${
                isOverCell ? 'text-[#E11D48]' : 'text-[#0F766E]'
              }`}
            >
              {formatRupiahCompact(spareSp)}
            </span>
          </div>
        </div>
      </td>
    );
  };

  const renderSpRow = (row: MonthlySpMatrixRow, indented: boolean) => {
    const qStyle = QUARTER_STYLES[row.effectiveQuarter];
    const rowVisibleTotals = visibleMonths.reduce(
      (acc, m) => {
        const c = row.cellsByMonth[m.monthKey];
        if (!c) return acc;
        return {
          sp: acc.sp + c.spAmount,
          actual: acc.actual + c.actualAmount,
        };
      },
      { sp: 0, actual: 0 }
    );
    const rowVisibleSpare = rowVisibleTotals.sp - rowVisibleTotals.actual;
    const rowSelectableKeys = getSelectableKeysForSpRow(row, visibleMonthKeys);

    return (
      <tr key={row.sp.id} className="group hover:bg-[#F8FAFC] transition-colors">
        {/* Sticky SP Info Column — click opens SP History Drawer */}
        <td
          className={`sticky left-0 z-10 bg-white group-hover:bg-[#F8FAFC] border-r border-[#CBD5E1] py-2.5 ${
            indented ? 'pl-8 pr-4' : 'px-4'
          } align-top min-w-[270px] max-w-[320px]`}
        >
          <div className={indented ? 'border-l border-[#CBD5E1] pl-3' : ''}>
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className={`font-extrabold ${qStyle.textAccent}`}>{row.effectiveQuarter}</span>
              <span className="text-[#CBD5E1]" aria-hidden="true">·</span>
              <span className="font-mono font-bold text-[#1D4ED8]">
                {row.sp.spNumber || 'SP'}
              </span>
              {!indented && row.sourceCategory && (
                <>
                  <span className="text-[#CBD5E1]" aria-hidden="true">·</span>
                  <span className="font-medium text-[#64748B] truncate max-w-[115px]">
                    {row.sourceCategory}
                  </span>
                </>
              )}
            </div>
            <button
              type="button"
              onClick={() => onSelectSp?.(row.sp)}
              className="mt-0.5 text-left text-sm font-bold text-[#0F172A] hover:text-[#2563EB] hover:underline leading-snug cursor-pointer"
              title="Klik untuk membuka riwayat & rincian SP"
            >
              {row.sp.activityName}
            </button>
            <div className="text-xs text-[#64748B] mt-0.5">
              Periode awal:{' '}
              <span className="font-semibold text-[#334155]">{row.placementMonthLabel}</span>
            </div>
            {row.autoNote && (
              <div
                title={row.autoNote}
                className={`mt-1.5 flex items-start gap-1 rounded-md px-2 py-1 text-[11px] font-semibold leading-snug border ${
                  row.hasTopUpLock
                    ? 'bg-[#ECFDF5] border-[#99F6E4] text-[#0F766E]'
                    : 'bg-[#FFFBEB] border-[#FDE68A] text-[#B45309]'
                }`}
              >
                {row.hasTopUpLock ? (
                  <Lock className="w-3 h-3 shrink-0 mt-0.5" />
                ) : (
                  <ArrowRightLeft className="w-3 h-3 shrink-0 mt-0.5" />
                )}
                <span className="line-clamp-2">{row.autoNote}</span>
              </div>
            )}
          </div>
        </td>

        {/* Month Cells */}
        {visibleMonths.map((m) => {
          const cell = row.cellsByMonth[m.monthKey];
          const cellKey = makeMatrixCellKey(row.sp.id, m.monthKey);
          return renderMetricCell({
            keyId: m.monthKey,
            spAmount: cell?.spAmount ?? 0,
            actualAmount: cell?.actualAmount ?? 0,
            spareSp: cell?.spareSp ?? 0,
            hasValue: Boolean(cell?.hasValue),
            selectableKeys: cell?.hasValue ? [cellKey] : [],
          });
        })}

        {/* Row Total Cell */}
        {renderMetricCell({
          keyId: `${row.sp.id}-total`,
          spAmount: rowVisibleTotals.sp,
          actualAmount: rowVisibleTotals.actual,
          spareSp: rowVisibleSpare,
          hasValue: rowVisibleTotals.sp > 0 || rowVisibleTotals.actual > 0,
          selectableKeys: rowSelectableKeys,
          isRowTotal: true,
        })}

        {/* Rightmost Budget Approval Column */}
        <td className="py-2.5 px-3 border-l border-[#E2E8F0] bg-[#F8FAFC]/50 text-right align-middle text-xs text-[#94A3B8] whitespace-nowrap">
          {indented ? (
            '—'
          ) : (
            <span className="font-medium text-[#475569] truncate inline-block max-w-[140px]" title={row.sourceName}>
              {row.sourceName || '—'}
            </span>
          )}
        </td>
      </tr>
    );
  };

  const isEmpty =
    groupMode === 'SOURCE' ? filteredSourceGroups.length === 0 : filteredSpRows.length === 0;

  return (
    <div className="space-y-4">
      {/* Main Monthly Matrix (Budget Source grouped OR flat SP view) */}
      <section className="bg-white border border-[#DCE3EC] rounded-2xl overflow-hidden shadow-xs">
        {/* Matrix Header & Controls */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-[#DCE3EC] bg-gradient-to-r from-[#F8FAFC] to-white flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-extrabold text-[#0F172A] tracking-tight">
              SP Monitoring {groupMode === 'SOURCE' ? 'per Budget Approval & SP' : 'per SP'} · FY
              {summary.fiscalYear}
            </h2>
            <p className="text-xs sm:text-sm text-[#475569] mt-0.5">
              Klik atau tahan &amp; geser pada sel nominal SP untuk hitung cepat{' '}
              <span className="font-bold text-[#1D4ED8]">Total SP</span>,{' '}
              <span className="font-bold text-[#6D28D9]">Aktual SP</span>, dan{' '}
              <span className="font-bold text-[#0F766E]">Remain (Sisa)</span> lintas bulan/quarter.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {/* Group Mode Toggle: Per Budget Approval | Per SP */}
            <div
              className="inline-flex items-center p-1 bg-[#EEF2FF] rounded-xl"
              role="group"
              aria-label="Mode tampilan SP Monitoring"
            >
              <button
                type="button"
                onClick={() => setGroupMode('SOURCE')}
                className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  groupMode === 'SOURCE'
                    ? 'bg-[#2563EB] text-white shadow-xs'
                    : 'text-[#334155] hover:text-[#0F172A]'
                }`}
              >
                Per Budget Approval
              </button>
              <button
                type="button"
                onClick={() => setGroupMode('SP')}
                className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  groupMode === 'SP'
                    ? 'bg-[#2563EB] text-white shadow-xs'
                    : 'text-[#334155] hover:text-[#0F172A]'
                }`}
              >
                Per SP
              </button>
            </div>

            {/* Quarter Filter */}
            <div
              className="inline-flex items-center p-1 bg-[#F1F5F9] rounded-xl"
              role="group"
              aria-label="Filter Quarter SP Monitoring"
            >
              {(['ALL', 'Q1', 'Q2', 'Q3', 'Q4'] as const).map((q) => {
                const active = quarterFilter === q;
                const activeCls =
                  q === 'ALL' ? 'bg-[#0F172A] text-white' : QUARTER_STYLES[q].activeBtn;
                return (
                  <button
                    key={q}
                    type="button"
                    onClick={() => setQuarterFilter(q)}
                    className={`px-2.5 py-1.5 text-xs font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      active ? `${activeCls} shadow-xs` : 'text-[#475569] hover:text-[#0F172A]'
                    }`}
                  >
                    {q === 'ALL' ? 'Semua FY' : q}
                  </button>
                );
              })}
            </div>

            {/* Search */}
            <div className="relative min-w-[200px] sm:min-w-[225px]">
              <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari Budget Approval / SP..."
                aria-label="Cari Budget Approval atau SP pada SP Monitoring"
                className="w-full h-9 pl-9 pr-3 text-sm bg-white border border-[#CBD5E1] rounded-xl text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#2563EB]"
              />
            </div>
          </div>
        </div>

        {/* Scrollable Matrix Table */}
        {isEmpty ? (
          <div className="px-6 py-10 text-center text-sm font-medium text-[#64748B]">
            Belum ada data Budget Approval / SP untuk filter periode ini.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                {/* Row 1: Quarter Group Headers */}
                <tr className="border-b border-[#DCE3EC]">
                  <th
                    rowSpan={2}
                    className="sticky left-0 z-20 bg-[#F8FAFC] border-r border-[#CBD5E1] py-3 px-4 text-left align-bottom min-w-[270px] max-w-[320px]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold tracking-wide text-[#0F172A]">
                        {groupMode === 'SOURCE' ? 'Budget Approval & Daftar SP' : 'Nama SP & Quarter'}
                      </span>
                      {groupMode === 'SOURCE' && filteredSourceGroups.length > 0 && (
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold">
                          <button
                            type="button"
                            onClick={expandAllSources}
                            className="text-[#2563EB] hover:underline cursor-pointer whitespace-nowrap"
                          >
                            Buka
                          </button>
                          <span className="text-[#CBD5E1]">/</span>
                          <button
                            type="button"
                            onClick={collapseAllSources}
                            className="text-[#64748B] hover:text-[#0F172A] hover:underline cursor-pointer whitespace-nowrap"
                          >
                            Tutup
                          </button>
                        </div>
                      )}
                    </div>
                    <div className="text-[11px] font-medium text-[#64748B] mt-0.5">
                      {groupMode === 'SOURCE'
                        ? `${filteredSourceGroups.length} Approval · ${activeRowsForFooter.length} SP · klik baris untuk buka SP`
                        : `${filteredSpRows.length} SP · klik nama SP untuk riwayat`}
                    </div>
                  </th>

                  {quarterGroups.map((grp) => {
                    const style = QUARTER_STYLES[grp.quarterLabel];
                    return (
                      <th
                        key={grp.quarterLabel}
                        colSpan={grp.months.length}
                        className={`py-2 px-2 text-center border-r border-[#CBD5E1] ${style.headerBg} ${style.headerText}`}
                      >
                        <div className="text-xs font-extrabold tracking-wide">
                          {grp.quarterLabel}{' '}
                          <span className="font-semibold opacity-85">({style.monthsDesc})</span>
                        </div>
                      </th>
                    );
                  })}

                  <th
                    rowSpan={2}
                    className="bg-[#EEF2F6] py-3 px-3.5 text-right align-bottom min-w-[144px] border-l border-[#CBD5E1]"
                  >
                    <div className="text-xs font-extrabold tracking-wide text-[#0F172A]">
                      Total {quarterFilter === 'ALL' ? `FY${summary.fiscalYear}` : quarterFilter}
                    </div>
                    <div className="text-[11px] font-medium text-[#64748B] mt-0.5">
                      SP · Aktual · Sisa
                    </div>
                  </th>

                  <th
                    rowSpan={2}
                    className="bg-[#ECFDF5] py-3 px-3.5 text-right align-bottom min-w-[156px] border-l border-[#99F6E4]"
                  >
                    <div className="text-xs font-extrabold tracking-wide text-[#0F766E]">
                      Budget Approval
                    </div>
                    <div className="text-[11px] font-medium text-[#0F766E]/80 mt-0.5">
                      Approval · Sisa
                    </div>
                  </th>
                </tr>

                {/* Row 2: Month Sub-Headers */}
                <tr className="border-b-2 border-[#CBD5E1]">
                  {visibleMonths.map((m) => {
                    const style = QUARTER_STYLES[m.quarterLabel];
                    return (
                      <th
                        key={m.monthKey}
                        className={`py-2 px-2 text-center border-r border-[#E2E8F0] min-w-[118px] ${style.subBg}`}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            onOpenDrilldown({
                              title: `Detail ${m.labelFull} (${m.quarterLabel})`,
                              subtitle: 'Rincian SP, Aktual SP, dan BPH pada bulan ini',
                              monthFilter: m.monthKey,
                              scope: 'ALL',
                            })
                          }
                          className="w-full text-center cursor-pointer hover:underline"
                          title={`Klik untuk detail bulan ${m.labelFull}`}
                        >
                          <div className={`text-xs font-extrabold ${style.headerText}`}>
                            {m.labelShort} {String(m.calendarYear).slice(-2)}
                          </div>
                          <div className="text-[11px] font-semibold text-[#64748B]">
                            {m.quarterLabel}
                          </div>
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>

              <tbody className="divide-y divide-[#E2E8F0]">
                {groupMode === 'SP'
                  ? filteredSpRows.map((row) => renderSpRow(row, false))
                  : filteredSourceGroups.map((group) => {
                      const isCollapsed = !expandedSourceIds.has(group.sourceId);
                      const qStyle = QUARTER_STYLES[group.quarterLabel];
                      const groupVisibleTotals = visibleMonths.reduce(
                        (acc, m) => {
                          const c = group.cellsByMonth[m.monthKey];
                          if (!c) return acc;
                          return {
                            sp: acc.sp + c.spAmount,
                            actual: acc.actual + c.actualAmount,
                          };
                        },
                        { sp: 0, actual: 0 }
                      );
                      const groupVisibleSpare =
                        groupVisibleTotals.sp - groupVisibleTotals.actual;
                      const groupRowSelectableKeys = getSelectableKeysForSourceRow(
                        group,
                        visibleMonthKeys
                      );

                      return [
                        <tr
                          key={`src-${group.sourceId}`}
                          className="bg-[#F1F5F9]/80 hover:bg-[#E2E8F0]/60 transition-colors"
                        >
                          {/* Sticky Budget Approval Header Column */}
                          <td className="sticky left-0 z-10 bg-[#F1F5F9] border-r border-[#CBD5E1] py-2.5 px-3 align-top min-w-[270px] max-w-[320px]">
                            <div className="flex items-start gap-2">
                              <button
                                type="button"
                                onClick={() => toggleSourceExpand(group.sourceId)}
                                aria-expanded={!isCollapsed}
                                aria-label={`${isCollapsed ? 'Buka' : 'Tutup'} daftar SP untuk ${group.name}`}
                                className="mt-0.5 p-1 rounded-md text-[#334155] hover:bg-white hover:text-[#0F172A] cursor-pointer shrink-0"
                              >
                                {isCollapsed ? (
                                  <ChevronRight className="w-4 h-4" />
                                ) : (
                                  <ChevronDown className="w-4 h-4" />
                                )}
                              </button>
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                                  <span className={`font-extrabold ${qStyle.textAccent}`}>
                                    {group.quarterLabel}
                                  </span>
                                  <span className="text-[#CBD5E1]" aria-hidden="true">·</span>
                                  <span className="font-mono font-bold text-[#334155]">
                                    {group.code}
                                  </span>
                                  <span className="text-[#CBD5E1]" aria-hidden="true">·</span>
                                  <span className="font-semibold text-[#475569] truncate">
                                    {group.category}
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => toggleSourceExpand(group.sourceId)}
                                  className="mt-0.5 text-left text-sm font-extrabold text-[#0F172A] hover:text-[#2563EB] leading-snug cursor-pointer"
                                >
                                  {group.name}
                                </button>
                                <div className="text-xs text-[#475569] mt-0.5 tabular-nums flex flex-wrap items-center gap-1.5">
                                  <span className="font-semibold text-[#1D4ED8]">
                                    {group.spRows.length} SP
                                  </span>
                                  <span className="text-[#94A3B8]" aria-hidden="true">·</span>
                                  <span className="text-[#64748B]">
                                    {isCollapsed ? 'Klik untuk lihat SP' : 'SP terbuka'}
                                  </span>
                                  {group.isOverSource && (
                                    <span className="font-bold text-[#E11D48]">
                                      · Over Approval
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                          </td>

                          {/* Monthly Cells on Budget Approval Header: clean (no duplicate SP/Akt/Sisa numbers outside SP rows) */}
                          {visibleMonths.map((m) => {
                            const cell = group.cellsByMonth[m.monthKey];
                            const hasActivity = Boolean(cell?.hasValue);
                            return (
                              <td
                                key={`src-${group.sourceId}-${m.monthKey}`}
                                onClick={() => toggleSourceExpand(group.sourceId)}
                                title={
                                  hasActivity
                                    ? `Ada SP aktif pada ${m.labelShort}. Klik untuk buka rincian SP.`
                                    : undefined
                                }
                                className="py-2.5 px-2 text-center border-r border-[#E2E8F0] bg-[#F8FAFC]/80 align-middle cursor-pointer select-none"
                              >
                                {hasActivity ? (
                                  <span
                                    aria-label={`Ada SP di ${m.labelShort}`}
                                    className="inline-block w-2 h-2 rounded-full bg-[#3B82F6]/60"
                                  />
                                ) : (
                                  <span className="text-[#CBD5E1]">—</span>
                                )}
                              </td>
                            );
                          })}

                          {/* Total SP / Aktual / Sisa Column for this Budget Approval */}
                          {renderMetricCell({
                            keyId: `src-${group.sourceId}-total`,
                            spAmount: groupVisibleTotals.sp,
                            actualAmount: groupVisibleTotals.actual,
                            spareSp: groupVisibleSpare,
                            hasValue: groupVisibleTotals.sp > 0 || groupVisibleTotals.actual > 0,
                            selectableKeys: groupRowSelectableKeys,
                            isSourceSubtotal: true,
                            isRowTotal: true,
                          })}

                          {/* Dedicated Rightmost Budget Approval Column */}
                          <td className="py-2 px-3.5 border-l border-[#99F6E4] bg-[#ECFDF5]/75 align-top tabular-nums whitespace-nowrap">
                            {group.approvedAmount > 0 ? (
                              <div className="space-y-0.5">
                                <div className="flex items-center justify-between gap-2 text-xs">
                                  <span className="text-[#0F766E] font-semibold">Approval</span>
                                  <span className="font-extrabold text-[#0F172A]">
                                    {formatRupiahCompact(group.approvedAmount)}
                                  </span>
                                </div>
                                <div className="flex items-center justify-between gap-2 text-xs pt-0.5 border-t border-[#A7F3D0]">
                                  <span className="text-[#0F766E] font-semibold">Sisa</span>
                                  <span
                                    className={`font-extrabold ${
                                      group.approvedAmount - groupVisibleTotals.sp < 0
                                        ? 'text-[#E11D48]'
                                        : 'text-[#0F766E]'
                                    }`}
                                  >
                                    {formatRupiahCompact(
                                      group.approvedAmount - groupVisibleTotals.sp
                                    )}
                                  </span>
                                </div>
                              </div>
                            ) : (
                              <div className="text-center text-[#94A3B8] py-1">—</div>
                            )}
                          </td>
                        </tr>,
                        ...(!isCollapsed
                          ? group.spRows.length > 0
                            ? group.spRows.map((spRow) => renderSpRow(spRow, true))
                            : [
                                <tr key={`empty-${group.sourceId}`} className="bg-white">
                                  <td
                                    colSpan={visibleMonths.length + 3}
                                    className="py-2 pl-12 pr-4 text-xs text-[#94A3B8] italic"
                                  >
                                    Belum ada SP yang naik dari Budget Approval ini.
                                  </td>
                                </tr>,
                              ]
                          : []),
                      ];
                    })}
              </tbody>

              {/* Monthly Totals Footer */}
              <tfoot>
                <tr className="bg-[#EEF2F6] border-t-2 border-[#CBD5E1]">
                  <td className="sticky left-0 z-10 bg-[#EEF2F6] border-r border-[#CBD5E1] py-3 px-4 font-extrabold text-sm text-[#0F172A]">
                    Total per Bulan ({activeRowsForFooter.length} SP)
                  </td>

                  {visibleMonths.map((m) => {
                    const tot = filteredTotals.byMonth[m.monthKey] ?? {
                      spAmount: 0,
                      actualAmount: 0,
                      spareSp: 0,
                    };
                    const hasAny = tot.spAmount > 0 || tot.actualAmount > 0;
                    if (!hasAny) {
                      return (
                        <td
                          key={m.monthKey}
                          className="py-2.5 px-2 text-center border-r border-[#DCE3EC] text-[#94A3B8]"
                        >
                          —
                        </td>
                      );
                    }
                    return (
                      <td
                        key={m.monthKey}
                        className="py-2 px-2.5 border-r border-[#DCE3EC] tabular-nums whitespace-nowrap"
                      >
                        <div className="space-y-0.5">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="text-[#475569] font-semibold">SP</span>
                            <span className="font-extrabold text-[#1D4ED8]">
                              {formatRupiahCompact(tot.spAmount)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="text-[#475569] font-semibold">Akt</span>
                            <span className="font-extrabold text-[#6D28D9]">
                              {formatRupiahCompact(tot.actualAmount)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 text-xs pt-0.5 border-t border-[#CBD5E1]">
                            <span className="text-[#475569] font-semibold">Sisa</span>
                            <span
                              className={`font-extrabold ${
                                tot.spareSp < 0 ? 'text-[#E11D48]' : 'text-[#0F766E]'
                              }`}
                            >
                              {formatRupiahCompact(tot.spareSp)}
                            </span>
                          </div>
                        </div>
                      </td>
                    );
                  })}

                  <td className="py-2 px-3.5 border-l border-[#CBD5E1] bg-[#E2E8F0]/70 tabular-nums whitespace-nowrap">
                    <div className="space-y-0.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-[#334155] font-bold">SP</span>
                        <span className="font-extrabold text-[#1D4ED8]">
                          {formatRupiahCompact(filteredTotals.totalSp)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-[#334155] font-bold">Akt</span>
                        <span className="font-extrabold text-[#6D28D9]">
                          {formatRupiahCompact(filteredTotals.totalActual)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-xs pt-0.5 border-t border-[#94A3B8]">
                        <span className="text-[#334155] font-bold">Sisa</span>
                        <span
                          className={`font-extrabold ${
                            filteredTotals.totalSpare < 0 ? 'text-[#E11D48]' : 'text-[#0F766E]'
                          }`}
                        >
                          {formatRupiahCompact(filteredTotals.totalSpare)}
                        </span>
                      </div>
                    </div>
                  </td>

                  {/* Rightmost Footer: Total Budget Approval & Sisa */}
                  <td className="py-2 px-3.5 border-l border-[#99F6E4] bg-[#D1FAE5]/70 tabular-nums whitespace-nowrap">
                    <div className="space-y-0.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-[#0F766E] font-bold">Approval</span>
                        <span className="font-extrabold text-[#0F172A]">
                          {formatRupiahCompact(filteredTotals.totalApproved)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-xs pt-0.5 border-t border-[#6EE7B7]">
                        <span className="text-[#0F766E] font-bold">Sisa</span>
                        <span
                          className={`font-extrabold ${
                            filteredTotals.totalApprovalRemaining < 0
                              ? 'text-[#E11D48]'
                              : 'text-[#0F766E]'
                          }`}
                        >
                          {formatRupiahCompact(filteredTotals.totalApprovalRemaining)}
                        </span>
                      </div>
                    </div>
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>

      {/* Sticky Live Quick-Sum Bar when user selects / holds & drags cells */}
      {selectionSummary.selectedCellCount > 0 && (
        <div
          role="status"
          aria-live="polite"
          className="sticky bottom-3 z-30 bg-[#0F172A] text-white border border-[#334155] rounded-2xl px-4 sm:px-5 py-3 shadow-xl flex flex-wrap items-center justify-between gap-4"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#2563EB] flex items-center justify-center shrink-0">
              <Calculator className="w-4 h-4 text-white" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-[#93C5FD]">
                Hitung Pilihan · {selectionSummary.selectedCellCount} sel ({selectionSummary.uniqueSpCount} SP)
              </div>
              <div className="text-xs text-[#CBD5E1] truncate max-w-[260px] sm:max-w-[380px]">
                {selectionSummary.spLabels.slice(0, 3).join(', ')}
                {selectionSummary.spLabels.length > 3
                  ? ` +${selectionSummary.spLabels.length - 3} lainnya`
                  : ''}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 sm:gap-6 tabular-nums">
            <div>
              <div className="text-[11px] font-medium text-[#94A3B8]">Total SP</div>
              <div className="text-sm sm:text-base font-extrabold text-[#93C5FD]">
                {formatRupiah(selectionSummary.totalSp)}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-medium text-[#94A3B8]">Total Aktual SP</div>
              <div className="text-sm sm:text-base font-extrabold text-[#DDD6FE]">
                {formatRupiah(selectionSummary.totalActual)}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-medium text-[#94A3B8]">Total Remain (Sisa)</div>
              <div
                className={`text-sm sm:text-base font-extrabold ${
                  selectionSummary.isOverSp ? 'text-[#FDA4AF]' : 'text-[#6EE7B7]'
                }`}
              >
                {formatRupiah(selectionSummary.totalRemain)}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setSelectedCellKeys(new Set())}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold bg-[#1E293B] hover:bg-[#334155] text-white border border-[#475569] rounded-xl cursor-pointer whitespace-nowrap shrink-0"
              title="Bersihkan pilihan hitung (Esc)"
            >
              <X className="w-3.5 h-3.5" />
              Reset
            </button>
          </div>
        </div>
      )}

      {/* Compact Colorful Monthly Trend Chart */}
      <section className="bg-white border border-[#DCE3EC] rounded-2xl p-4 sm:p-5 shadow-xs">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h3 className="text-base font-extrabold text-[#0F172A]">
              Grafik Tren Bulanan (
              {quarterFilter === 'ALL'
                ? `FY${summary.fiscalYear}`
                : `${quarterFilter} FY${summary.fiscalYear}`}
              )
            </h3>
            <p className="text-xs text-[#64748B] mt-0.5">
              Klik batang bulan untuk membuka rincian SP, Aktual SP, dan BPH bulan tersebut
            </p>
          </div>
        </div>
        <div className="h-56 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={chartData}
              margin={{ top: 6, right: 10, left: 4, bottom: 2 }}
              onClick={(state) => {
                const label = state?.activeLabel != null ? String(state.activeLabel) : '';
                const clicked = chartData.find((d) => d.name === label);
                if (clicked?.monthKey) {
                  onOpenDrilldown({
                    title: `Detail ${clicked.labelFull} (${clicked.quarterLabel})`,
                    subtitle: 'Rincian SP, Aktual SP, dan BPH pada bulan ini',
                    monthFilter: clicked.monthKey,
                    scope: 'ALL',
                  });
                }
              }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
              <XAxis
                dataKey="name"
                tick={{ fill: '#334155', fontSize: 12, fontWeight: 600 }}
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
                tick={{ fill: '#475569', fontSize: 12 }}
                axisLine={false}
                tickLine={false}
                width={52}
              />
              <Tooltip
                formatter={(value: unknown) => formatRupiah(Number(value ?? 0))}
                contentStyle={{
                  backgroundColor: '#FFFFFF',
                  borderColor: '#CBD5E1',
                  borderRadius: '12px',
                  fontSize: '13px',
                  color: '#0F172A',
                  boxShadow: '0 8px 20px rgba(15,23,42,0.08)',
                }}
              />
              <Legend
                wrapperStyle={{ fontSize: '13px', paddingTop: '6px' }}
                formatter={(value: string) => (
                  <span style={{ color: '#334155', fontWeight: 700 }}>{value}</span>
                )}
              />
              <Bar dataKey="SP Budget" fill="#2563EB" radius={[5, 5, 0, 0]} maxBarSize={22} />
              <Bar dataKey="Aktual SP" fill="#7C3AED" radius={[5, 5, 0, 0]} maxBarSize={22} />
              <Bar dataKey="BPH" fill="#F59E0B" radius={[5, 5, 0, 0]} maxBarSize={22} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>
    </div>
  );
}
