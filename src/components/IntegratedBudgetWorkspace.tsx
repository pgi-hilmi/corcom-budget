import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  ChevronDown,
  ChevronRight,
  History,
  Link2,
  PencilLine,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  SOURCE_MOVEMENT_LABELS,
  STATUS_LABELS,
  type BudgetEntry,
  type BudgetRevision,
  type BudgetSource,
  type BudgetSourceMovement,
  type BudgetStatus,
  type QuotationItem,
  type SyncReminderState,
} from '../types/budget';
import {
  buildCombinedActivityRows,
  buildSourceBudgetRollups,
  formatDateRangeShort,
  formatDateTimeId,
  formatRupiah,
  formatRupiahCompact,
  getBudgetPeriodStatus,
  getSpTopUpHistorySummary,
  normalizeSourceCategory,
  resolveSpEffectiveQuarter,
} from '../utils/budgetMath';

export type WorkspaceDisplayMode = 'hierarchy' | 'utilization';

interface IntegratedBudgetWorkspaceProps {
  fiscalYear: number;
  budgetSources: BudgetSource[];
  sourceMovements: BudgetSourceMovement[];
  entries: BudgetEntry[];
  quotations: QuotationItem[];
  revisions: BudgetRevision[];
  initialMode?: WorkspaceDisplayMode;
  initialQuarterFilter?: 'ALL' | 'Q1' | 'Q2' | 'Q3' | 'Q4';
  onOpenCreateSource: () => void;
  onOpenAdjustSource: (source: BudgetSource) => void;
  onDeleteSource: (source: BudgetSource) => void;
  onOpenAddSpForSource: (source?: BudgetSource) => void;
  onOpenAddQuotation: (sp: BudgetEntry) => void;
  onOpenReviseSp: (sp: BudgetEntry) => void;
  onOpenReviseQuotation: (item: QuotationItem, sp: BudgetEntry) => void;
  onOpenSpHistory: (sp: BudgetEntry) => void;
  onQuickSpStatus: (sp: BudgetEntry, status: BudgetStatus) => void;
  onQuickQuotationStatus: (item: QuotationItem, status: BudgetStatus) => void;
  onDeleteSp: (sp: BudgetEntry) => void;
  onDeleteQuotation: (item: QuotationItem, sp: BudgetEntry) => void;
  onOpenUploadHub: (mode: 'SOURCE' | 'SP' | 'QUOTATION') => void;
  syncReminder?: SyncReminderState | null;
  onDismissSyncReminder?: () => void;
  readOnly?: boolean;
}

export function IntegratedBudgetWorkspace({
  fiscalYear,
  budgetSources,
  sourceMovements,
  entries,
  quotations,
  revisions,
  initialMode = 'hierarchy',
  initialQuarterFilter = 'ALL',
  onOpenCreateSource,
  onOpenAdjustSource,
  onDeleteSource,
  onOpenAddSpForSource,
  onOpenAddQuotation,
  onOpenReviseSp,
  onOpenReviseQuotation,
  onOpenSpHistory,
  onQuickSpStatus,
  onQuickQuotationStatus,
  onDeleteSp,
  onDeleteQuotation,
  onOpenUploadHub,
  syncReminder,
  onDismissSyncReminder,
  readOnly = false,
}: IntegratedBudgetWorkspaceProps) {
  const [mode, setMode] = useState<WorkspaceDisplayMode>(initialMode);
  const [quarterFilter, setQuarterFilter] = useState<'ALL' | 'Q1' | 'Q2' | 'Q3' | 'Q4'>(
    initialQuarterFilter
  );
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');

  // Tree expansion states — always collapsed by default; click any Budget Source or SP to open
  const [expandedSourceKeys, setExpandedSourceKeys] = useState<Set<string>>(() => new Set());
  const [expandedSpIds, setExpandedSpIds] = useState<Set<string>>(() => new Set());

  // Slide-over drawer for Source Detail + Movement History + SP/Actual summary
  const [detailKey, setDetailKey] = useState<string | null>(null);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [blockedMsg, setBlockedMsg] = useState('');

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    setQuarterFilter(initialQuarterFilter);
  }, [initialQuarterFilter]);

  const allRows = useMemo(
    () => buildCombinedActivityRows(budgetSources, entries, quotations, fiscalYear),
    [budgetSources, entries, quotations, fiscalYear]
  );

  const sourceRollupsById = useMemo(() => {
    const rollups = buildSourceBudgetRollups(budgetSources, entries, quotations, fiscalYear);
    return new Map(rollups.map((r) => [r.source.id, r]));
  }, [budgetSources, entries, quotations, fiscalYear]);

  useEffect(() => {
    if (!detailKey) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDetailKey(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [detailKey]);

  const categoryOptions = useMemo(() => {
    const set = new Set<string>();
    for (const r of allRows) {
      if (r.sourceCategory) set.add(normalizeSourceCategory(r.sourceCategory));
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id-ID'));
  }, [allRows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allRows.filter((row) => {
      if (quarterFilter !== 'ALL' && row.quarterLabel !== quarterFilter) return false;
      if (categoryFilter !== 'ALL') {
        const cat = row.sourceCategory ? normalizeSourceCategory(row.sourceCategory) : '';
        if (cat !== categoryFilter) return false;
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
                item.vendor.toLowerCase().includes(q) ||
                item.quotationNumber.toLowerCase().includes(q) ||
                item.poNumber.toLowerCase().includes(q)
            )
        )
      );
    });
  }, [allRows, quarterFilter, categoryFilter, search]);

  const linkedRows = useMemo(() => filteredRows.filter((r) => r.source !== null), [filteredRows]);
  const orphanRows = useMemo(() => filteredRows.filter((r) => r.source === null), [filteredRows]);

  const totals = useMemo(() => {
    const approved = filteredRows.reduce((s, r) => s + r.approvedAmount, 0);
    const spTotal = filteredRows.reduce((s, r) => s + r.spTotal, 0);
    const actualTotal = filteredRows.reduce((s, r) => s + r.actualTotal, 0);
    const spCount = filteredRows.reduce((s, r) => s + r.spRows.length, 0);
    const actualCount = filteredRows.reduce(
      (s, r) => s + r.spRows.reduce((a, sr) => a + sr.actualItems.length, 0),
      0
    );
    const base = approved > 0 ? approved : spTotal;
    const utilPct = base > 0 ? (actualTotal / base) * 100 : 0;
    const spPct = approved > 0 ? (spTotal / approved) * 100 : 0;
    return { approved, spTotal, actualTotal, spCount, actualCount, utilPct, spPct };
  }, [filteredRows]);

  const detailRow = useMemo(
    () => allRows.find((r) => r.key === detailKey) ?? null,
    [allRows, detailKey]
  );

  const detailMovements = useMemo(() => {
    if (!detailRow?.source) return [];
    return sourceMovements
      .filter((m) => m.sourceId === detailRow.source!.id)
      .sort(
        (a, b) =>
          b.revisionNumber - a.revisionNumber || b.changedAt.localeCompare(a.changedAt)
      );
  }, [sourceMovements, detailRow]);

  const toggleSource = (key: string) => {
    setExpandedSourceKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleSp = (spId: string) => {
    setExpandedSpIds((prev) => {
      const next = new Set(prev);
      if (next.has(spId)) next.delete(spId);
      else next.add(spId);
      return next;
    });
  };

  const expandAll = () => {
    setExpandedSourceKeys(new Set(filteredRows.map((r) => r.key)));
    const allSpIds = filteredRows.flatMap((r) => r.spRows.map((sr) => sr.sp.id));
    setExpandedSpIds(new Set(allSpIds));
  };

  const collapseAll = () => {
    setExpandedSourceKeys(new Set());
    setExpandedSpIds(new Set());
  };

  const getUtilTone = (pct: number) => {
    if (pct > 100) return { text: 'text-[#E11D48]', bar: 'bg-[#E11D48]' };
    if (pct >= 85) return { text: 'text-[#D97706]', bar: 'bg-[#F59E0B]' };
    return { text: 'text-[#0D9488]', bar: 'bg-[#2563EB]' };
  };

  const activeReminder =
    syncReminder &&
    syncReminder.fiscalYear === fiscalYear &&
    (syncReminder.checkSp || syncReminder.checkAktual)
      ? syncReminder
      : null;

  return (
    <div className="space-y-3.5">
      {/* Cross-Document Sync Reminder Banner (Admin Only) */}
      {!readOnly && activeReminder && (
        <div
          role="alert"
          className="rounded-xl border border-[#FDBA74] bg-gradient-to-r from-[#FFF7ED] via-[#FFFBEB] to-[#FEF3C7] px-4 py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3 shadow-xs"
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertTriangle className="w-5 h-5 text-[#EA580C] shrink-0 mt-0.5" />
            <div className="min-w-0">
              <div className="text-sm font-bold text-[#9A3412]">
                {activeReminder.sourceLabel}: {activeReminder.headline}
              </div>
              <p className="text-xs text-[#9A3412]/90 mt-0.5">
                Karena dokumen sebelumnya berubah, silakan cek &amp; sesuaikan file turunannya agar sinkron.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {activeReminder.checkSp && (
              <button
                type="button"
                onClick={() => onOpenUploadHub('SP')}
                className="h-8 px-3 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                Cek File SP
              </button>
            )}
            {activeReminder.checkAktual && (
              <button
                type="button"
                onClick={() => onOpenUploadHub('QUOTATION')}
                className="h-8 px-3 rounded-lg bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                Cek File Aktual SP
              </button>
            )}
            {onDismissSyncReminder && (
              <button
                type="button"
                onClick={onDismissSyncReminder}
                className="h-8 px-2.5 rounded-lg border border-[#FDBA74] bg-white hover:bg-[#FFEDD5] text-[#9A3412] text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                Sudah Dicek
              </button>
            )}
          </div>
        </div>
      )}

      {/* Unified Compact Colorful KPI Strip */}
      <div className="bg-white border border-[#DCE3EC] rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[#E8EDF4] overflow-hidden shadow-xs">
        <div className="px-4 py-3 bg-[#ECFDF5]/60">
          <div className="text-xs font-bold text-[#0F766E]">1. Budget Source</div>
          <div className="mt-0.5 text-xl font-extrabold text-[#0F172A] tabular-nums tracking-tight">
            {formatRupiahCompact(totals.approved)}
          </div>
          <div className="text-xs text-[#475569] tabular-nums mt-0.5">
            {linkedRows.length} source · sisa {formatRupiahCompact(totals.approved - totals.spTotal)}
          </div>
        </div>

        <div className="px-4 py-3 bg-[#EFF6FF]/60">
          <div className="text-xs font-bold text-[#1D4ED8]">2. Total SP (SAP)</div>
          <div className="mt-0.5 text-xl font-extrabold text-[#1D4ED8] tabular-nums tracking-tight">
            {formatRupiahCompact(totals.spTotal)}
          </div>
          <div className="text-xs text-[#475569] tabular-nums mt-0.5">
            {totals.spCount} SP · {totals.spPct.toFixed(0)}% dari Source
          </div>
        </div>

        <div className="px-4 py-3 bg-[#F5F3FF]/60">
          <div className="text-xs font-bold text-[#6D28D9]">3. Aktual SP</div>
          <div className="mt-0.5 text-xl font-extrabold text-[#6D28D9] tabular-nums tracking-tight">
            {formatRupiahCompact(totals.actualTotal)}
          </div>
          <div className="text-xs text-[#475569] tabular-nums mt-0.5">
            {totals.actualCount} activity · sisa SP {formatRupiahCompact(totals.spTotal - totals.actualTotal)}
          </div>
        </div>

        <div className="px-4 py-3 bg-[#FFFBEB]/65">
          <div className="flex items-center justify-between text-xs font-bold text-[#B45309]">
            <span>Utilisasi Actual</span>
            <span className="tabular-nums text-[#475569] font-semibold">
              Sisa {formatRupiahCompact(totals.approved - totals.actualTotal)}
            </span>
          </div>
          <div
            className={`mt-0.5 text-xl font-extrabold tabular-nums tracking-tight ${
              totals.utilPct > 100 ? 'text-[#E11D48]' : 'text-[#0F172A]'
            }`}
          >
            {totals.utilPct.toFixed(1)}%
          </div>
          <div className="mt-1.5 h-2 w-full bg-[#E2E8F0] rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${
                totals.utilPct > 100 ? 'bg-[#E11D48]' : 'bg-[#0D9488]'
              }`}
              style={{ width: `${Math.min(Math.max(totals.utilPct, 0), 100)}%` }}
            />
          </div>
        </div>
      </div>

      {/* Compact Colorful Toolbar (Zero Dropdowns — Click to Filter & Open) */}
      <div className="bg-white border border-[#DCE3EC] rounded-xl p-3 space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          {/* View Mode Switch */}
          <div
            className="inline-flex items-center p-1 bg-[#F1F5F9] rounded-lg shrink-0"
            role="group"
            aria-label="Mode tampilan"
          >
            <button
              type="button"
              onClick={() => setMode('hierarchy')}
              className={`px-3 py-1.5 text-xs font-bold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                mode === 'hierarchy'
                  ? 'bg-[#0D9488] text-white shadow-xs'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              Hirarki (Klik Buka)
            </button>
            <button
              type="button"
              onClick={() => setMode('utilization')}
              className={`px-3 py-1.5 text-xs font-bold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                mode === 'utilization'
                  ? 'bg-[#2563EB] text-white shadow-xs'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              Utilisasi %
            </button>
          </div>

          {/* Color-Coded Quarter Filter */}
          <div
            className="inline-flex items-center p-1 bg-[#F1F5F9] rounded-lg shrink-0"
            role="group"
            aria-label="Filter Quarter"
          >
            {(['ALL', 'Q1', 'Q2', 'Q3', 'Q4'] as const).map((q) => {
              const active = quarterFilter === q;
              const activeCls =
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
                  onClick={() => setQuarterFilter(q)}
                  className={`px-2.5 py-1.5 text-xs font-bold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    active ? `${activeCls} shadow-xs` : 'text-[#475569] hover:text-[#0F172A]'
                  }`}
                >
                  {q === 'ALL' ? 'Semua' : q}
                </button>
              );
            })}
          </div>

          {/* Search */}
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari budget source, SP, activity, atau vendor..."
              aria-label="Cari budget source, SP, atau activity"
              className="w-full h-9 pl-9 pr-3 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#2563EB]"
            />
          </div>

          {/* Expand/Collapse (Hirarki mode) */}
          {mode === 'hierarchy' && filteredRows.length > 0 && (
            <div className="flex items-center gap-1.5 text-xs text-[#64748B] px-1">
              <button
                type="button"
                onClick={expandAll}
                className="font-bold text-[#2563EB] hover:underline cursor-pointer whitespace-nowrap"
              >
                Buka semua
              </button>
              <span aria-hidden="true">/</span>
              <button
                type="button"
                onClick={collapseAll}
                className="font-semibold hover:text-[#0F172A] hover:underline cursor-pointer whitespace-nowrap"
              >
                Tutup semua
              </button>
            </div>
          )}

          {/* Quick Actions (Admin Only) */}
          {!readOnly && (
            <div className="flex items-center gap-1.5 shrink-0 ml-auto">
              <button
                type="button"
                onClick={() => onOpenUploadHub('SOURCE')}
                className="h-9 inline-flex items-center gap-1.5 px-3 text-xs font-bold text-[#0F766E] bg-[#ECFDF5] border border-[#99F6E4] hover:bg-[#D1FAE5] rounded-lg cursor-pointer whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                Excel
              </button>
              <button
                type="button"
                onClick={onOpenCreateSource}
                className="h-9 inline-flex items-center gap-1.5 px-3.5 text-xs font-bold text-white bg-[#0D9488] hover:bg-[#0F766E] rounded-lg cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                Budget Source
              </button>
            </div>
          )}
        </div>

        {/* Clickable Category Filter Strip (Replaces Dropdown) */}
        {categoryOptions.length > 0 && (
          <div
            className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#EEF2F7]"
            role="group"
            aria-label="Filter Category Source Budget"
          >
            <span className="text-xs font-bold text-[#64748B] mr-1">Kategori:</span>
            <button
              type="button"
              onClick={() => setCategoryFilter('ALL')}
              className={`px-2.5 py-1 text-xs font-bold rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                categoryFilter === 'ALL'
                  ? 'bg-[#0F172A] text-white border-[#0F172A]'
                  : 'bg-[#F8FAFC] text-[#475569] border-[#E2E8F0] hover:bg-white hover:text-[#0F172A]'
              }`}
            >
              Semua ({allRows.length})
            </button>
            {categoryOptions.map((cat) => {
              const active = categoryFilter === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(active ? 'ALL' : cat)}
                  className={`px-2.5 py-1 text-xs font-bold rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#0D9488] text-white border-[#0D9488]'
                      : 'bg-[#F8FAFC] text-[#334155] border-[#E2E8F0] hover:border-[#99F6E4] hover:bg-[#F0FDFA]'
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {blockedMsg && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-[#FECDD3] bg-[#FFF1F2] px-3.5 py-2.5 text-sm font-medium text-[#BE123C]">
          <span className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            {blockedMsg}
          </span>
          <button
            type="button"
            onClick={() => setBlockedMsg('')}
            aria-label="Tutup pesan"
            className="p-0.5 hover:bg-rose-100 rounded cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main Content */}
      {filteredRows.length === 0 ? (
        <div className="bg-white border border-[#DCE3EC] rounded-xl px-6 py-10 text-center space-y-3">
          <p className="text-sm font-semibold text-[#334155]">
            Belum ada data pada filter ini.
          </p>
          {!readOnly && (
            <div className="flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => onOpenUploadHub('SOURCE')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-bold text-[#0F766E] bg-[#ECFDF5] border border-[#99F6E4] rounded-lg cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                Upload Excel
              </button>
              <button
                type="button"
                onClick={onOpenCreateSource}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-bold text-white bg-[#0D9488] rounded-lg cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Tambah Budget Source
              </button>
            </div>
          )}
        </div>
      ) : mode === 'utilization' ? (
        /* ==================== MODE 2: COMPACT UTILISASI LIST ==================== */
        <div className="bg-white border border-[#DCE3EC] rounded-xl overflow-hidden divide-y divide-[#EEF2F6]">
          {filteredRows.map((row) => {
            const hasApproval = row.approvedAmount > 0;
            const utilPct = hasApproval ? row.actualVsApprovalPct : row.actualVsSpPct;
            const spPct = hasApproval ? row.spVsApprovalPct : 100;
            const tone = getUtilTone(utilPct);
            const barWidth = Math.min(Math.max(utilPct, 0), 100);
            const spMarker = Math.min(Math.max(spPct, 0), 100);
            const isOver = utilPct > 100 || (hasApproval && row.remainingApproval < 0);
            const cat = row.sourceCategory ? normalizeSourceCategory(row.sourceCategory) : 'Umum';

            return (
              <button
                key={row.key}
                type="button"
                onClick={() => setDetailKey(row.key)}
                className="w-full text-left px-4 py-2.5 hover:bg-[#F8FAFC] transition-colors cursor-pointer grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-center"
              >
                <div className="lg:col-span-4 min-w-0">
                  <div className="flex items-center gap-1.5 text-xs text-[#64748B]">
                    <span className="font-bold text-[#0F766E]">{row.quarterLabel}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-medium text-[#334155]">{cat}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{row.spRows.length} SP</span>
                    {isOver && (
                      <AlertTriangle
                        className="w-3.5 h-3.5 text-[#E11D48] shrink-0"
                        aria-label="Over budget"
                      />
                    )}
                  </div>
                  <div className="font-bold text-sm text-[#0F172A] truncate mt-0.5">
                    {row.activityName}
                  </div>
                </div>

                <div className="lg:col-span-5 flex items-center gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="relative h-2.5 w-full bg-[#E8EDF4] rounded-full overflow-hidden">
                      {hasApproval && spMarker > 0 && (
                        <div
                          className="absolute inset-y-0 left-0 bg-[#BFDBFE] rounded-full"
                          style={{ width: `${spMarker}%` }}
                        />
                      )}
                      <div
                        className={`relative h-full rounded-full ${tone.bar}`}
                        style={{ width: `${barWidth}%` }}
                      />
                    </div>
                    <div className="mt-1 flex items-center justify-between text-xs text-[#64748B] tabular-nums">
                      <span>Actual {utilPct.toFixed(0)}%</span>
                      <span>SP {spPct.toFixed(0)}%</span>
                    </div>
                  </div>
                  <div
                    className={`w-16 text-right text-sm font-extrabold tabular-nums shrink-0 ${tone.text}`}
                  >
                    {utilPct.toFixed(1)}%
                  </div>
                </div>

                <div className="lg:col-span-3 flex items-center justify-between lg:justify-end gap-2.5">
                  <div className="lg:text-right tabular-nums">
                    <div className="text-sm font-bold text-[#0F172A] whitespace-nowrap">
                      {formatRupiahCompact(row.actualTotal)}{' '}
                      <span className="font-normal text-[#64748B]">
                        / {formatRupiahCompact(hasApproval ? row.approvedAmount : row.spTotal)}
                      </span>
                    </div>
                    <div
                      className={`text-xs font-semibold whitespace-nowrap ${
                        row.remainingVsApproval < 0 ? 'text-[#E11D48]' : 'text-[#0D9488]'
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
      ) : (
        /* ==================== MODE 1: INTEGRATED 3-LEVEL HIRARKI ==================== */
        <div className="space-y-3">
          {/* Linked Budget Sources -> SP -> Activity */}
          <div className="bg-white border border-[#DCE3EC] rounded-xl overflow-hidden divide-y divide-[#DCE3EC]">
            {/* Compact Column Header (Desktop) */}
            <div className="hidden lg:grid grid-cols-12 gap-2 px-4 py-2.5 bg-[#F8FAFC] text-xs font-bold text-[#475569]">
              <div className="col-span-4 pl-6">1. Budget Source → 2. SP → 3. Aktual</div>
              <div className="col-span-2 text-right text-[#0F766E]">Source</div>
              <div className="col-span-1 text-right text-[#1D4ED8]">SP</div>
              <div className="col-span-1 text-right text-[#6D28D9]">Actual</div>
              <div className="col-span-2 pl-2">Utilisasi</div>
              <div className="col-span-2 text-right">Aksi</div>
            </div>

            {linkedRows.map((row) => {
              const source = row.source!;
              const isExpanded = expandedSourceKeys.has(row.key);
              const cat = normalizeSourceCategory(source.sourceCategory) || 'Umum';
              const utilPct = row.actualVsApprovalPct;
              const spPct = row.spVsApprovalPct;
              const tone = getUtilTone(utilPct);
              const barWidth = Math.min(Math.max(utilPct, 0), 100);
              const spMarker = Math.min(Math.max(spPct, 0), 100);
              const rollup = sourceRollupsById.get(source.id);
              const isOverApproved = rollup?.isOverApproved ?? false;
              const srcDelKey = `src:${source.id}`;

              return (
                <div key={row.key}>
                  {/* LEVEL 1: BUDGET SOURCE ROW */}
                  <div className="px-4 py-3 hover:bg-[#F8FAFC] transition-colors grid grid-cols-1 lg:grid-cols-12 gap-2 items-center">
                    {/* Expand + Title */}
                    <div className="lg:col-span-4 flex items-center gap-2 min-w-0">
                      <button
                        type="button"
                        onClick={() => toggleSource(row.key)}
                        aria-expanded={isExpanded}
                        aria-label={`${isExpanded ? 'Tutup' : 'Buka'} daftar SP ${source.activityName}`}
                        className="p-1 text-[#0F766E] hover:bg-[#ECFDF5] rounded cursor-pointer shrink-0"
                      >
                        {isExpanded ? (
                          <ChevronDown className="w-4 h-4" />
                        ) : (
                          <ChevronRight className="w-4 h-4" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleSource(row.key)}
                        className="text-left min-w-0 flex-1 cursor-pointer"
                      >
                        <div className="flex items-center gap-1.5 text-xs text-[#64748B] truncate">
                          <span className="font-bold text-[#0F766E]">{row.quarterLabel}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-[#334155]">{cat}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-xs text-[#64748B]">
                            {source.code}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums font-medium">{row.spRows.length} SP</span>
                          {isOverApproved && (
                            <AlertTriangle
                              className="w-3.5 h-3.5 text-[#E11D48] shrink-0"
                              aria-label="SP melebihi Budget Source"
                            />
                          )}
                        </div>
                        <div className="font-bold text-sm text-[#0F172A] truncate mt-0.5">
                          {source.activityName}
                        </div>
                      </button>
                    </div>

                    {/* Source / SP / Actual numbers */}
                    <div className="lg:col-span-2 lg:text-right pl-7 lg:pl-0 flex lg:block justify-between text-sm tabular-nums">
                      <span className="lg:hidden text-[#64748B]">Source</span>
                      <div className="font-bold text-[#0F172A] whitespace-nowrap">
                        {formatRupiahCompact(row.approvedAmount)}
                      </div>
                      <div className="hidden lg:block text-xs text-[#64748B] whitespace-nowrap">
                        Sisa {formatRupiahCompact(row.remainingApproval)}
                      </div>
                    </div>

                    <div className="lg:col-span-1 lg:text-right pl-7 lg:pl-0 flex lg:block justify-between text-sm tabular-nums">
                      <span className="lg:hidden text-[#64748B]">SP</span>
                      <span className="font-bold text-[#1D4ED8] whitespace-nowrap">
                        {formatRupiahCompact(row.spTotal)}
                      </span>
                    </div>

                    <div className="lg:col-span-1 lg:text-right pl-7 lg:pl-0 flex lg:block justify-between text-sm tabular-nums">
                      <span className="lg:hidden text-[#64748B]">Actual</span>
                      <span className="font-bold text-[#6D28D9] whitespace-nowrap">
                        {formatRupiahCompact(row.actualTotal)}
                      </span>
                    </div>

                    {/* Inline Utilization Bar */}
                    <div className="lg:col-span-2 pl-7 lg:pl-2 flex items-center gap-2">
                      <div className="relative flex-1 h-2 bg-[#E8EDF4] rounded-full overflow-hidden">
                        {spMarker > 0 && (
                          <div
                            className="absolute inset-y-0 left-0 bg-[#BFDBFE] rounded-full"
                            style={{ width: `${spMarker}%` }}
                          />
                        )}
                        <div
                          className={`relative h-full rounded-full ${tone.bar}`}
                          style={{ width: `${barWidth}%` }}
                        />
                      </div>
                      <span
                        className={`text-xs font-extrabold tabular-nums w-12 text-right shrink-0 ${tone.text}`}
                      >
                        {utilPct.toFixed(0)}%
                      </span>
                    </div>

                    {/* Direct Integrated Actions */}
                    <div className="lg:col-span-2 pl-7 lg:pl-0 flex items-center justify-end gap-1">
                      {!readOnly && (
                        <>
                          <button
                            type="button"
                            onClick={() => onOpenAddSpForSource(source)}
                            title={`Tambah SP di bawah ${source.activityName}`}
                            className="h-8 inline-flex items-center gap-1 px-2.5 text-xs font-bold text-[#1D4ED8] bg-[#EFF6FF] border border-[#BFDBFE] hover:bg-[#DBEAFE] rounded-lg cursor-pointer whitespace-nowrap"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            SP
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenAdjustSource(source)}
                            title="Top Up / Top Down / Transfer Budget Source"
                            className="h-8 inline-flex items-center gap-1 px-2.5 text-xs font-semibold text-[#334155] border border-[#DCE3EC] bg-white hover:bg-[#F4F6FA] rounded-lg cursor-pointer whitespace-nowrap"
                          >
                            <ArrowRightLeft className="w-3.5 h-3.5" />
                            Mutasi
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => setDetailKey(row.key)}
                        aria-label={`Detail & riwayat ${source.activityName}`}
                        title="Detail & riwayat mutasi"
                        className="h-8 w-8 inline-flex items-center justify-center text-[#64748B] hover:text-[#0F172A] hover:bg-[#EEF2F6] rounded-lg cursor-pointer"
                      >
                        <History className="w-4 h-4" />
                      </button>
                      {!readOnly &&
                        (confirmDeleteKey === srcDelKey ? (
                          <button
                            type="button"
                            onClick={() => {
                              if (row.spRows.length > 0) {
                                setBlockedMsg(
                                  `"${source.activityName}" masih memiliki ${row.spRows.length} SP terhubung.`
                                );
                                setConfirmDeleteKey(null);
                                return;
                              }
                              onDeleteSource(source);
                              setConfirmDeleteKey(null);
                            }}
                            className="h-8 px-2.5 text-xs font-bold text-white bg-[#E11D48] rounded-lg cursor-pointer"
                          >
                            Ya
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              if (row.spRows.length > 0) {
                                setBlockedMsg(
                                  `"${source.activityName}" masih memiliki ${row.spRows.length} SP terhubung.`
                                );
                                return;
                              }
                              setConfirmDeleteKey(srcDelKey);
                            }}
                            aria-label={`Hapus ${source.activityName}`}
                            className="h-8 w-8 inline-flex items-center justify-center text-[#94A3B8] hover:text-[#E11D48] hover:bg-rose-50 rounded-lg cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        ))}
                    </div>
                  </div>

                  {/* LEVEL 2: LIST SP UNDER THIS BUDGET APPROVAL */}
                  {isExpanded && (
                    <div className="bg-[#FAFBFD] border-t border-[#E8EDF4] pl-6 sm:pl-9 pr-3.5 py-2 space-y-1.5">
                      {row.spRows.length === 0 ? (
                        <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-dashed border-[#CBD5E1] bg-white text-xs text-[#64748B]">
                          <span>Belum ada SP yang naik dari Budget Approval ini.</span>
                          {!readOnly && (
                            <button
                              type="button"
                              onClick={() => onOpenAddSpForSource(source)}
                              className="inline-flex items-center gap-1 font-semibold text-[#2B5B8C] hover:underline cursor-pointer whitespace-nowrap"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              Tambah SP
                            </button>
                          )}
                        </div>
                      ) : (
                        row.spRows.map((sr) => {
                          const sp = sr.sp;
                          const spExpanded = expandedSpIds.has(sp.id);
                          const periodInfo = getBudgetPeriodStatus(sp.budgetPeriodEnd);
                          const qInfo = resolveSpEffectiveQuarter(sp);
                          const topUp = getSpTopUpHistorySummary(sp.id, sp.spAmount, revisions);
                          const spDelKey = `sp:${sp.id}`;

                          return (
                            <div
                              key={sp.id}
                              className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden"
                            >
                              {/* SP Row */}
                              <div className="px-3 py-2 hover:bg-[#F8FAFC] transition-colors flex flex-col xl:flex-row xl:items-center gap-2">
                                <div className="flex items-center gap-2 flex-1 min-w-0">
                                  <button
                                    type="button"
                                    onClick={() => toggleSp(sp.id)}
                                    aria-expanded={spExpanded}
                                    aria-label={`${spExpanded ? 'Tutup' : 'Buka'} activity SP ${sp.activityName}`}
                                    className="p-0.5 text-[#64748B] hover:text-[#172033] hover:bg-[#EEF2F6] rounded cursor-pointer shrink-0"
                                  >
                                    {spExpanded ? (
                                      <ChevronDown className="w-3.5 h-3.5" />
                                    ) : (
                                      <ChevronRight className="w-3.5 h-3.5" />
                                    )}
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => toggleSp(sp.id)}
                                    className="text-left min-w-0 flex-1 cursor-pointer"
                                  >
                                    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-[#64748B]">
                                      <span className="font-mono font-bold text-[#1D4ED8]">
                                        {sp.spNumber || 'SP'}
                                      </span>
                                      <span aria-hidden="true">·</span>
                                      <span className="font-semibold text-[#334155]">
                                        {qInfo.quarterLabel}
                                      </span>
                                      <span aria-hidden="true">·</span>
                                      <span>
                                        {formatDateRangeShort(
                                          sp.budgetPeriodStart,
                                          sp.budgetPeriodEnd
                                        )}
                                      </span>
                                      <span aria-hidden="true">·</span>
                                      <span
                                        className={
                                          periodInfo.state === 'EXPIRED'
                                            ? 'text-[#E11D48] font-bold'
                                            : periodInfo.state === 'EXPIRING_SOON'
                                              ? 'text-[#D97706] font-bold'
                                              : 'text-[#0D9488] font-medium'
                                        }
                                      >
                                        {periodInfo.label}
                                      </span>
                                      <span aria-hidden="true">·</span>
                                      <span className="tabular-nums">
                                        {sr.actualItems.length} activity
                                      </span>
                                      {sr.isOverSp && (
                                        <span className="text-[#E11D48] font-bold">
                                          · Over SP
                                        </span>
                                      )}
                                      {topUp.hasAdjustment && (
                                        <span className="text-[#0D9488] font-semibold">
                                          · {topUp.lastDelta >= 0 ? 'Top Up' : 'Top Down'}
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-sm font-bold text-[#0F172A] truncate mt-0.5">
                                      {sp.activityName}
                                    </div>
                                    {(sp.quarterNote || qInfo.quarterNote) && (
                                      <div className="mt-1 text-xs font-medium text-[#0F766E] bg-[#ECFDF5] border border-[#99F6E4] rounded-md px-2 py-0.5 inline-block max-w-full truncate">
                                        {sp.quarterNote || qInfo.quarterNote}
                                      </div>
                                    )}
                                  </button>
                                </div>

                                {/* SP Figures */}
                                <div className="flex items-center gap-4 pl-6 xl:pl-0 text-sm tabular-nums shrink-0">
                                  <div className="text-right">
                                    <div className="text-xs text-[#64748B]">SP Final</div>
                                    <div className="font-bold text-[#1D4ED8] whitespace-nowrap">
                                      {formatRupiahCompact(sp.spAmount)}
                                    </div>
                                  </div>
                                  <div className="text-right">
                                    <div className="text-xs text-[#64748B]">
                                      Actual ({sr.utilizationPct.toFixed(0)}%)
                                    </div>
                                    <div className="font-bold text-[#6D28D9] whitespace-nowrap">
                                      {formatRupiahCompact(sr.actualTotal)}
                                    </div>
                                  </div>
                                  <div className="text-right">
                                    <div className="text-xs text-[#64748B]">Sisa SP</div>
                                    <div
                                      className={`font-bold whitespace-nowrap ${
                                        sr.isOverSp ? 'text-[#E11D48]' : 'text-[#0D9488]'
                                      }`}
                                    >
                                      {formatRupiahCompact(sr.spareSp)}
                                    </div>
                                  </div>
                                </div>

                                {/* SP Actions */}
                                <div className="flex flex-wrap items-center justify-end gap-1.5 pl-6 xl:pl-0 shrink-0">
                                  {readOnly ? (
                                    <span className="h-8 inline-flex items-center px-2.5 text-xs font-semibold text-[#475569] bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg whitespace-nowrap">
                                      {STATUS_LABELS[sp.status]}
                                    </span>
                                  ) : (
                                    <>
                                      <select
                                        aria-label={`Status SP ${sp.activityName}`}
                                        value={sp.status}
                                        onChange={(e) =>
                                          onQuickSpStatus(sp, e.target.value as BudgetStatus)
                                        }
                                        className="h-8 text-xs font-semibold border border-[#DCE3EC] rounded-lg px-2 bg-white text-[#0F172A] cursor-pointer"
                                      >
                                        {(Object.keys(STATUS_LABELS) as BudgetStatus[]).map((st) => (
                                          <option key={st} value={st}>
                                            {STATUS_LABELS[st]}
                                          </option>
                                        ))}
                                      </select>
                                      <button
                                        type="button"
                                        onClick={() => onOpenAddQuotation(sp)}
                                        title={`Tambah Activity (Aktual) di dalam ${sp.activityName}`}
                                        className="h-8 inline-flex items-center gap-1 px-2.5 text-xs font-bold text-[#6D28D9] bg-[#F5F3FF] border border-[#DDD6FE] hover:bg-[#EDE9FE] rounded-lg cursor-pointer whitespace-nowrap"
                                      >
                                        <Plus className="w-3.5 h-3.5" />
                                        Activity
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => onOpenReviseSp(sp)}
                                        title="Revisi / Top Up / Top Down SP"
                                        aria-label={`Revisi SP ${sp.activityName}`}
                                        className="h-8 w-8 inline-flex items-center justify-center text-[#475569] hover:text-[#1D4ED8] hover:bg-[#EFF6FF] rounded-lg cursor-pointer"
                                      >
                                        <PencilLine className="w-4 h-4" />
                                      </button>
                                    </>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => onOpenSpHistory(sp)}
                                    title="Riwayat SP"
                                    aria-label={`Riwayat SP ${sp.activityName}`}
                                    className="h-8 w-8 inline-flex items-center justify-center text-[#64748B] hover:text-[#0F172A] hover:bg-[#EEF2F6] rounded-lg cursor-pointer"
                                  >
                                    <History className="w-4 h-4" />
                                  </button>
                                  {!readOnly &&
                                    (confirmDeleteKey === spDelKey ? (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          onDeleteSp(sp);
                                          setConfirmDeleteKey(null);
                                        }}
                                        className="h-8 px-2.5 text-xs font-bold text-white bg-[#E11D48] rounded-lg cursor-pointer"
                                      >
                                        Ya
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteKey(spDelKey)}
                                        aria-label={`Hapus SP ${sp.activityName}`}
                                        className="h-8 w-8 inline-flex items-center justify-center text-[#94A3B8] hover:text-[#E11D48] hover:bg-rose-50 rounded-lg cursor-pointer"
                                      >
                                        <Trash2 className="w-4 h-4" />
                                      </button>
                                    ))}
                                </div>
                              </div>

                              {/* LEVEL 3: LIST ACTIVITY (AKTUAL) INSIDE THIS SP */}
                              {spExpanded && (
                                <div className="border-t border-[#E8EDF4] bg-[#FCFDFE]">
                                  {sr.actualItems.length === 0 ? (
                                    <div className="px-4 py-3 flex items-center justify-between gap-2 text-xs text-[#64748B]">
                                      <span>Belum ada activity aktual pada SP ini.</span>
                                      {!readOnly && (
                                        <button
                                          type="button"
                                          onClick={() => onOpenAddQuotation(sp)}
                                          className="inline-flex items-center gap-1 font-bold text-[#6D28D9] hover:underline cursor-pointer"
                                        >
                                          <Plus className="w-3.5 h-3.5" />
                                          Tambah Activity
                                        </button>
                                      )}
                                    </div>
                                  ) : (
                                    <div className="overflow-x-auto">
                                      <table className="w-full text-sm border-collapse">
                                        <thead>
                                          <tr className="bg-[#F5F3FF]/60 border-b border-[#E8EDF4] text-xs font-bold text-[#5B21B6]">
                                            <th className="py-2 px-3.5 text-left">
                                              Activity Aktual (QTN = PO = E-App)
                                            </th>
                                            <th className="py-2 px-2.5 text-left">Vendor</th>
                                            <th className="py-2 px-2.5 text-left whitespace-nowrap">
                                              Dokumen
                                            </th>
                                            <th className="py-2 px-2.5 text-right whitespace-nowrap">
                                              Amount
                                            </th>
                                            <th className="py-2 px-2.5 text-left whitespace-nowrap">
                                              Status
                                            </th>
                                            {!readOnly && (
                                              <th className="py-2 px-3.5 text-right whitespace-nowrap">
                                                Aksi
                                              </th>
                                            )}
                                          </tr>
                                        </thead>
                                        <tbody className="divide-y divide-[#EEF2F6]">
                                          {sr.actualItems.map((item) => {
                                            const qDelKey = `q:${item.id}`;
                                            return (
                                              <tr key={item.id} className="hover:bg-[#F8FAFC]">
                                                <td className="py-2.5 px-3.5 font-semibold text-[#0F172A]">
                                                  {item.activityName}
                                                  {item.revisionCount > 0 && (
                                                    <span className="ml-1.5 text-xs font-bold text-[#6D28D9]">
                                                      v{item.revisionCount}
                                                    </span>
                                                  )}
                                                </td>
                                                <td className="py-2.5 px-2.5 text-[#475569]">
                                                  {item.vendor || '—'}
                                                </td>
                                                <td className="py-2.5 px-2.5 font-mono text-xs text-[#64748B] whitespace-nowrap">
                                                  {item.quotationNumber || '—'} ·{' '}
                                                  {item.poNumber || '—'}
                                                </td>
                                                <td className="py-2.5 px-2.5 text-right font-bold text-[#6D28D9] tabular-nums whitespace-nowrap">
                                                  {formatRupiah(item.amount)}
                                                </td>
                                                <td className="py-2.5 px-2.5 whitespace-nowrap">
                                                  {readOnly ? (
                                                    <span className="text-xs font-semibold text-[#475569]">
                                                      {STATUS_LABELS[item.status]}
                                                    </span>
                                                  ) : (
                                                    <select
                                                      aria-label={`Status activity ${item.activityName}`}
                                                      value={item.status}
                                                      onChange={(e) =>
                                                        onQuickQuotationStatus(
                                                          item,
                                                          e.target.value as BudgetStatus
                                                        )
                                                      }
                                                      className="h-7 text-xs font-medium border border-[#DCE3EC] rounded-md px-2 bg-white text-[#0F172A] cursor-pointer"
                                                    >
                                                      {(
                                                        Object.keys(STATUS_LABELS) as BudgetStatus[]
                                                      ).map((st) => (
                                                        <option key={st} value={st}>
                                                          {STATUS_LABELS[st]}
                                                        </option>
                                                      ))}
                                                    </select>
                                                  )}
                                                </td>
                                                {!readOnly && (
                                                  <td className="py-2.5 px-3.5 text-right whitespace-nowrap">
                                                    <div className="inline-flex items-center gap-1">
                                                      <button
                                                        type="button"
                                                        onClick={() =>
                                                          onOpenReviseQuotation(item, sp)
                                                        }
                                                        className="px-2.5 py-1 text-xs font-bold text-[#6D28D9] hover:bg-[#F5F3FF] rounded-md cursor-pointer"
                                                      >
                                                        Revisi
                                                      </button>
                                                      {confirmDeleteKey === qDelKey ? (
                                                        <button
                                                          type="button"
                                                          onClick={() => {
                                                            onDeleteQuotation(item, sp);
                                                            setConfirmDeleteKey(null);
                                                          }}
                                                          className="px-2 py-1 text-xs font-bold text-white bg-[#E11D48] rounded-md cursor-pointer"
                                                        >
                                                          Ya
                                                        </button>
                                                      ) : (
                                                        <button
                                                          type="button"
                                                          onClick={() =>
                                                            setConfirmDeleteKey(qDelKey)
                                                          }
                                                          aria-label={`Hapus activity ${item.activityName}`}
                                                          className="p-1 text-[#94A3B8] hover:text-[#E11D48] rounded cursor-pointer"
                                                        >
                                                          <Trash2 className="w-3.5 h-3.5" />
                                                        </button>
                                                      )}
                                                    </div>
                                                  </td>
                                                )}
                                              </tr>
                                            );
                                          })}
                                        </tbody>
                                      </table>
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Unlinked / Legacy SPs Guard Section */}
          {orphanRows.length > 0 && (
            <div className="bg-white border border-[#F0D2AE] rounded-xl overflow-hidden">
              <div className="px-3.5 py-2 bg-[#FEF4E8] border-b border-[#F0D2AE] flex items-center justify-between gap-2 text-xs font-semibold text-[#9A5B1E]">
                <span className="flex items-center gap-1.5">
                  <Link2 className="w-3.5 h-3.5" />
                  SP Belum Terhubung ke Budget Approval ({orphanRows.length})
                </span>
              </div>
              <div className="divide-y divide-[#EEF2F6]">
                {orphanRows.map((row) => {
                  const sr = row.spRows[0];
                  if (!sr) return null;
                  return (
                    <div
                      key={row.key}
                      className="px-3.5 py-2 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-mono font-semibold text-[#2B5B8C] mr-2">
                          {sr.sp.spNumber || 'SP'}
                        </span>
                        <span className="font-semibold text-[#172033]">
                          {sr.sp.activityName}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 shrink-0 tabular-nums">
                        <span className="font-semibold text-[#2B5B8C]">
                          {formatRupiahCompact(sr.sp.spAmount)}
                        </span>
                        {!readOnly && (
                          <button
                            type="button"
                            onClick={() => onOpenReviseSp(sr.sp)}
                            className="px-2.5 py-1 text-[11px] font-semibold text-[#9A5B1E] bg-[#FEF4E8] border border-[#F0D2AE] hover:bg-[#FCE8D0] rounded-md cursor-pointer"
                          >
                            Hubungkan
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Slide-Over Detail Drawer (Click from Utilisasi mode or History icon) */}
      {detailRow && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-[#172033]/35 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-label={`Detail ${detailRow.activityName}`}
        >
          <div
            className="fixed inset-0"
            onClick={() => setDetailKey(null)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-full max-w-xl bg-white h-full shadow-2xl border-l border-[#DCE3EC] flex flex-col">
            <div className="px-5 py-3.5 bg-[#F8FAFC] border-b border-[#DCE3EC] flex items-start justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs text-[#64748B]">
                  <span className="font-bold text-[#0F766E]">{detailRow.quarterLabel}</span>
                  {detailRow.source && (
                    <>
                      <span>·</span>
                      <span className="font-mono">{detailRow.source.code}</span>
                    </>
                  )}
                  {detailRow.sourceCategory && (
                    <>
                      <span>·</span>
                      <span>{normalizeSourceCategory(detailRow.sourceCategory)}</span>
                    </>
                  )}
                </div>
                <h3 className="text-lg font-extrabold text-[#0F172A] mt-0.5 truncate">
                  {detailRow.activityName}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDetailKey(null)}
                aria-label="Tutup detail"
                className="p-1.5 text-[#64748B] hover:text-[#0F172A] hover:bg-slate-200/60 rounded-lg cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {/* 4 Compact Metric Tiles */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 tabular-nums">
                <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                  <div className="text-xs text-[#64748B]">First Plan</div>
                  <div className="text-sm font-bold text-[#334155] mt-0.5">
                    {formatRupiahCompact(detailRow.firstPlanAmount)}
                  </div>
                </div>
                <div className="rounded-lg border border-[#99F6E4] bg-[#ECFDF5] p-3">
                  <div className="text-xs font-semibold text-[#0F766E]">Source</div>
                  <div className="text-sm font-bold text-[#0F766E] mt-0.5">
                    {formatRupiahCompact(detailRow.approvedAmount)}
                  </div>
                </div>
                <div className="rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] p-3">
                  <div className="text-xs font-semibold text-[#1D4ED8]">
                    SP ({detailRow.spVsApprovalPct.toFixed(0)}%)
                  </div>
                  <div className="text-sm font-bold text-[#1D4ED8] mt-0.5">
                    {formatRupiahCompact(detailRow.spTotal)}
                  </div>
                </div>
                <div className="rounded-lg border border-[#DDD6FE] bg-[#F5F3FF] p-3">
                  <div className="text-xs font-semibold text-[#6D28D9]">
                    Actual ({detailRow.actualVsApprovalPct.toFixed(1)}%)
                  </div>
                  <div className="text-sm font-bold text-[#6D28D9] mt-0.5">
                    {formatRupiahCompact(detailRow.actualTotal)}
                  </div>
                </div>
              </div>

              {/* Linked SPs & Activities */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <div className="text-sm font-bold text-[#334155]">
                    Daftar SP &amp; Activity ({detailRow.spRows.length} SP)
                  </div>
                  {!readOnly && detailRow.source && (
                    <button
                      type="button"
                      onClick={() => {
                        const src = detailRow.source!;
                        setDetailKey(null);
                        onOpenAddSpForSource(src);
                      }}
                      className="text-xs font-bold text-[#1D4ED8] hover:underline cursor-pointer"
                    >
                      + Tambah SP
                    </button>
                  )}
                </div>

                {detailRow.spRows.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-[#CBD5E1] py-6 text-center text-sm text-[#64748B]">
                    Belum ada SP terdaftar.
                  </div>
                ) : (
                  detailRow.spRows.map((sr) => (
                    <div
                      key={sr.sp.id}
                      className="rounded-lg border border-[#DCE3EC] overflow-hidden bg-white"
                    >
                      <div className="px-3.5 py-2.5 bg-[#FAFBFD] border-b border-[#EEF2F6] flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-xs">
                            <span className="font-mono font-bold text-[#1D4ED8]">
                              {sr.sp.spNumber || 'SP'}
                            </span>
                            <span className="text-[#94A3B8]">·</span>
                            <span className="text-[#64748B]">{sr.effectiveQuarter}</span>
                            <span className="text-[#94A3B8]">·</span>
                            <span
                              className={`font-bold tabular-nums ${
                                sr.isOverSp ? 'text-[#E11D48]' : 'text-[#0D9488]'
                              }`}
                            >
                              {sr.utilizationPct.toFixed(0)}%
                            </span>
                          </div>
                          <div className="text-sm font-bold text-[#0F172A] truncate mt-0.5">
                            {sr.sp.activityName}
                          </div>
                        </div>
                        <div className="flex items-center gap-2.5 shrink-0">
                          <div className="text-right text-sm tabular-nums">
                            <div className="font-bold text-[#6D28D9]">
                              {formatRupiah(sr.actualTotal)}
                            </div>
                            <div className="text-xs text-[#64748B]">
                              dari {formatRupiah(sr.sp.spAmount)}
                            </div>
                          </div>
                          {!readOnly && (
                            <button
                              type="button"
                              onClick={() => {
                                setDetailKey(null);
                                onOpenAddQuotation(sr.sp);
                              }}
                              className="px-2.5 py-1.5 text-xs font-bold text-[#6D28D9] bg-[#F5F3FF] hover:bg-[#EDE9FE] rounded-md cursor-pointer"
                            >
                              + Activity
                            </button>
                          )}
                        </div>
                      </div>
                      {sr.actualItems.length > 0 && (
                        <div className="divide-y divide-[#F1F5F9]">
                          {sr.actualItems.map((item) => (
                            <div
                              key={item.id}
                              className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-sm"
                            >
                              <div className="min-w-0">
                                <div className="font-semibold text-[#0F172A] truncate">
                                  {item.activityName}
                                </div>
                                <div className="text-xs text-[#64748B] truncate">
                                  {item.vendor || '—'} · {STATUS_LABELS[item.status]}
                                </div>
                              </div>
                              <div className="font-bold text-[#6D28D9] tabular-nums shrink-0">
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

              {/* Movement History (if Budget Source exists) */}
              {detailRow.source && detailMovements.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="text-sm font-bold text-[#334155]">
                      Riwayat Mutasi Source ({detailMovements.length})
                    </div>
                    {!readOnly && (
                      <button
                        type="button"
                        onClick={() => {
                          const src = detailRow.source!;
                          setDetailKey(null);
                          onOpenAdjustSource(src);
                        }}
                        className="text-xs font-bold text-[#0D9488] hover:underline cursor-pointer"
                      >
                        + Mutasi Baru
                      </button>
                    )}
                  </div>
                  <div className="space-y-2">
                    {detailMovements.map((mov) => {
                      const isPositive =
                        mov.movementType === 'TOP_UP' || mov.movementType === 'TRANSFER_IN';
                      const isInitial = mov.movementType === 'INITIAL';
                      return (
                        <div
                          key={mov.id}
                          className="rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-sm space-y-0.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-[#0F172A]">
                              {SOURCE_MOVEMENT_LABELS[mov.movementType]}
                            </span>
                            <span className="text-xs text-[#64748B]">
                              {formatDateTimeId(mov.changedAt)}
                            </span>
                          </div>
                          <div className="flex items-baseline justify-between gap-2 tabular-nums">
                            {isInitial ? (
                              <span className="font-bold text-[#1D4ED8]">
                                {formatRupiah(mov.newAmount)}
                              </span>
                            ) : (
                              <>
                                <span
                                  className={`font-bold ${
                                    isPositive ? 'text-[#0D9488]' : 'text-[#E11D48]'
                                  }`}
                                >
                                  {isPositive ? '+' : '−'}
                                  {formatRupiah(mov.amount)}
                                </span>
                                <span className="text-xs text-[#64748B]">
                                  {formatRupiah(mov.oldAmount)} → {formatRupiah(mov.newAmount)}
                                </span>
                              </>
                            )}
                          </div>
                          <div className="text-xs text-[#64748B]">{mov.reason}</div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
