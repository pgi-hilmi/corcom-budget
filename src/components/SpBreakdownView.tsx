import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRightLeft,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  History,
  PencilLine,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  type BudgetEntry,
  type BudgetRevision,
  type BudgetSource,
  type BudgetStatus,
  type FiscalYearSummary,
  type QuotationItem,
  STATUS_LABELS,
} from '../types/budget';
import {
  formatDateRangeShort,
  formatRupiah,
  formatShortDate,
  getBudgetPeriodStatus,
  getQuotationItemsForSp,
  getSpActualAmount,
  getSpTopUpHistorySummary,
  normalizeSourceCategory,
  resolveSpEffectiveQuarter,
} from '../utils/budgetMath';

interface SpBreakdownViewProps {
  budgetSources?: BudgetSource[];
  entries: BudgetEntry[];
  quotations: QuotationItem[];
  revisions: BudgetRevision[];
  summary: FiscalYearSummary;
  quarterFilter: 'ALL' | 'Q1' | 'Q2' | 'Q3' | 'Q4';
  monthFilter: string;
  onChangeQuarterFilter: (val: 'ALL' | 'Q1' | 'Q2' | 'Q3' | 'Q4') => void;
  onChangeMonthFilter: (val: string) => void;
  onOpenAddSp: () => void;
  onOpenUploadExcel: () => void;
  onOpenAddQuotation: (sp: BudgetEntry) => void;
  onOpenReviseSp: (sp: BudgetEntry) => void;
  onOpenReviseQuotation: (item: QuotationItem, sp: BudgetEntry) => void;
  onOpenHistory: (sp: BudgetEntry) => void;
  onQuickSpStatus: (sp: BudgetEntry, status: BudgetStatus) => void;
  onQuickQuotationStatus: (item: QuotationItem, status: BudgetStatus) => void;
  onDeleteSp: (sp: BudgetEntry) => void;
  onDeleteQuotation: (item: QuotationItem, sp: BudgetEntry) => void;
}

export function SpBreakdownView({
  budgetSources = [],
  entries,
  quotations,
  revisions,
  summary,
  quarterFilter,
  monthFilter,
  onChangeQuarterFilter,
  onChangeMonthFilter,
  onOpenAddSp,
  onOpenUploadExcel,
  onOpenAddQuotation,
  onOpenReviseSp,
  onOpenReviseQuotation,
  onOpenHistory,
  onQuickSpStatus,
  onQuickQuotationStatus,
  onDeleteSp,
  onDeleteQuotation,
}: SpBreakdownViewProps) {
  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState<string>('ALL');
  const [expandedSpIds, setExpandedSpIds] = useState<Set<string>>(() => new Set());
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const sourceById = new Map(budgetSources.map((s) => [s.id, s]));

  const groupOptions = useMemo(() => {
    const set = new Set<string>();
    for (const e of entries) {
      if (e.entryType !== 'STANDARD' || e.fiscalYear !== summary.fiscalYear) continue;
      const linked = e.budgetSourceId ? sourceById.get(e.budgetSourceId) : undefined;
      const raw = linked?.sourceCategory ?? e.sourceCategory;
      if (raw) set.add(normalizeSourceCategory(raw));
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [entries, budgetSources, summary.fiscalYear]);

  const toggleExpand = (id: string) => {
    setExpandedSpIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const spList = entries
    .filter((e) => e.entryType === 'STANDARD' && e.fiscalYear === summary.fiscalYear)
    .filter((e) => {
      if (quarterFilter === 'ALL') return true;
      return resolveSpEffectiveQuarter(e).quarterLabel === quarterFilter;
    })
    .filter((e) => {
      if (monthFilter === 'ALL') return true;
      return e.transactionDate.startsWith(monthFilter);
    })
    .filter((e) => {
      if (sourceFilter === 'ALL') return true;
      const linked = e.budgetSourceId ? sourceById.get(e.budgetSourceId) : undefined;
      const cat = linked?.sourceCategory ?? e.sourceCategory;
      return cat ? normalizeSourceCategory(cat) === sourceFilter : false;
    })
    .filter((e) => {
      const q = search.trim().toLowerCase();
      if (!q) return true;
      const children = getQuotationItemsForSp(e.id, quotations);
      return (
        e.activityName.toLowerCase().includes(q) ||
        e.spNumber.toLowerCase().includes(q) ||
        children.some(
          (c) =>
            c.activityName.toLowerCase().includes(q) ||
            c.vendor.toLowerCase().includes(q) ||
            c.quotationNumber.toLowerCase().includes(q) ||
            c.poNumber.toLowerCase().includes(q) ||
            c.eApprovalNumber.toLowerCase().includes(q)
        )
      );
    })
    .sort((a, b) => a.transactionDate.localeCompare(b.transactionDate));

  const expandAll = () => setExpandedSpIds(new Set(spList.map((s) => s.id)));
  const collapseAll = () => setExpandedSpIds(new Set());

  const totalSp = spList.reduce((s, sp) => s + sp.spAmount, 0);
  const totalActual = spList.reduce((s, sp) => s + getSpActualAmount(sp, quotations), 0);
  const totalSpare = totalSp - totalActual;

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="bg-white border border-[#DCE3EC] rounded-2xl p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-col lg:flex-row lg:items-center gap-3">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari SP, Kid Witness News, perintilan aktual, vendor, Quotation, PO..."
              aria-label="Cari SP atau aktual"
              className="w-full pl-10 pr-3.5 py-2.5 text-[15px] bg-white border border-[#CBD5E1] rounded-xl text-[#172033] placeholder:text-slate-400 focus:outline-none focus:border-[#2B5B8C]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onOpenUploadExcel}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-[#2B5B8C] bg-[#EBF2F9] border border-[#C2D5EA] hover:bg-[#DFEBF8] rounded-xl transition-colors cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-4 h-4" />
              Upload / Download Data
            </button>
            <button
              type="button"
              onClick={onOpenAddSp}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#2B5B8C] hover:bg-[#224A72] rounded-xl transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Tambah SP
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-sm">
          <select
            aria-label="Filter Quarter SP"
            value={quarterFilter}
            onChange={(e) => {
              onChangeQuarterFilter(e.target.value as 'ALL' | 'Q1' | 'Q2' | 'Q3' | 'Q4');
              onChangeMonthFilter('ALL');
            }}
            className="border border-[#CBD5E1] rounded-xl px-3 py-2 bg-white text-[#172033] focus:outline-none focus:border-[#2B5B8C]"
          >
            <option value="ALL">Semua Quarter (Efektif)</option>
            <option value="Q1">Q1 (Apr–Jun)</option>
            <option value="Q2">Q2 (Jul–Sep)</option>
            <option value="Q3">Q3 (Okt–Des)</option>
            <option value="Q4">Q4 (Jan–Mar)</option>
          </select>

          <select
            aria-label="Filter Bulan SP"
            value={monthFilter}
            onChange={(e) => {
              onChangeMonthFilter(e.target.value);
              if (e.target.value !== 'ALL') onChangeQuarterFilter('ALL');
            }}
            className="border border-[#CBD5E1] rounded-xl px-3 py-2 bg-white text-[#172033] focus:outline-none focus:border-[#2B5B8C]"
          >
            <option value="ALL">Semua Bulan Pembuatan SP</option>
            {summary.months.map((m) => {
              const ym = `${m.calendarYear}-${String(m.calendarMonth).padStart(2, '0')}`;
              return (
                <option key={ym} value={ym}>
                  {m.quarterLabel} · {m.labelFull}
                </option>
              );
            })}
          </select>

          <select
            aria-label="Filter Kelompok Source Budget SP"
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            className="border border-[#CBD5E1] rounded-xl px-3 py-2 bg-white text-[#172033] focus:outline-none focus:border-[#2B5B8C]"
          >
            <option value="ALL">Semua Kelompok</option>
            {groupOptions.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={expandAll}
            className="text-[#2B5B8C] hover:underline font-semibold cursor-pointer"
          >
            Buka semua
          </button>
          <span className="text-slate-300" aria-hidden="true">|</span>
          <button
            type="button"
            onClick={collapseAll}
            className="text-[#475569] hover:text-[#172033] hover:underline font-medium cursor-pointer"
          >
            Tutup semua
          </button>

          <div className="ml-auto font-mono text-sm text-[#334155] tabular-nums">
            {spList.length} SP · Final {formatRupiah(totalSp)} · Actual{' '}
            <span className="text-[#4F4E8C] font-bold">{formatRupiah(totalActual)}</span> · Sisa{' '}
            <span
              className={
                totalSpare < 0 ? 'text-[#B83B4A] font-bold' : 'text-[#1F6E5C] font-bold'
              }
            >
              {formatRupiah(totalSpare)}
            </span>
          </div>
        </div>
      </div>

      {/* SP Cards */}
      {spList.length === 0 ? (
        <div className="bg-white border border-[#DCE3EC] rounded-2xl px-6 py-12 text-center space-y-3">
          <p className="text-base font-semibold text-[#172033]">
            Belum ada data SP yang sesuai dengan filter.
          </p>
          <p className="text-sm text-[#475569]">
            Upload <strong>File SP</strong> atau tambahkan SP baru secara manual terlebih dahulu sebelum mengunggah File Aktual.
          </p>
          <div className="flex items-center justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={onOpenUploadExcel}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-[#2B5B8C] bg-[#EBF2F9] hover:bg-[#DFEBF8] rounded-xl cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              Upload Excel
            </button>
            <button
              type="button"
              onClick={onOpenAddSp}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#2B5B8C] hover:bg-[#224A72] rounded-xl cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Tambah SP
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {spList.map((sp) => {
            const items = getQuotationItemsForSp(sp.id, quotations);
            const actual = getSpActualAmount(sp, quotations);
            const spare = sp.spAmount - actual;
            const over = spare < 0;
            const pct = sp.spAmount > 0 ? Math.min((actual / sp.spAmount) * 100, 100) : 0;
            const rawPct = sp.spAmount > 0 ? (actual / sp.spAmount) * 100 : 0;
            const expanded = expandedSpIds.has(sp.id);
            const periodInfo = getBudgetPeriodStatus(sp.budgetPeriodEnd);
            const qInfo = resolveSpEffectiveQuarter(sp);
            const topUp = getSpTopUpHistorySummary(sp.id, sp.spAmount, revisions);
            const linkedSource = sp.budgetSourceId ? sourceById.get(sp.budgetSourceId) : undefined;
            const effectiveCategory = linkedSource?.sourceCategory ?? sp.sourceCategory;
            const spDelKey = `sp:${sp.id}`;

            return (
              <section
                key={sp.id}
                className="bg-white border border-[#DCE3EC] rounded-2xl overflow-hidden shadow-xs"
              >
                {/* Parent SP Header Row — balanced 2-row layout prevents narrow text wrapping */}
                <div className="p-5 space-y-3.5">
                  <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3">
                    <div className="flex items-start gap-3 flex-1 min-w-0">
                      <button
                        type="button"
                        onClick={() => toggleExpand(sp.id)}
                        aria-expanded={expanded}
                        aria-label={`${expanded ? 'Tutup' : 'Buka'} perintilan ${sp.activityName}`}
                        className="mt-0.5 p-1.5 text-[#334155] hover:text-[#172033] hover:bg-slate-100 rounded-lg cursor-pointer shrink-0"
                      >
                        {expanded ? (
                          <ChevronDown className="w-5 h-5" />
                        ) : (
                          <ChevronRight className="w-5 h-5" />
                        )}
                      </button>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                          {(effectiveCategory || linkedSource) && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-bold border whitespace-nowrap bg-[#EAF6F2] text-[#1F6E5C] border-[#BCE0D5]">
                              {effectiveCategory ? normalizeSourceCategory(effectiveCategory) : 'Source'}
                              {linkedSource ? ` · ${linkedSource.activityName}` : ''}
                            </span>
                          )}
                          <span className="font-mono text-sm font-bold text-[#2B5B8C] whitespace-nowrap">
                            {sp.spNumber || 'SP'}
                          </span>
                          <span className="text-slate-300" aria-hidden="true">·</span>
                          <span className="text-sm font-medium text-[#475569] whitespace-nowrap">
                            <strong className="font-mono text-[#2B5B8C]">{qInfo.quarterLabel}</strong> · Tgl Pembuatan SP:{' '}
                            <strong className="text-[#172033]">{formatShortDate(sp.transactionDate)}</strong>
                          </span>
                          {over && (
                            <span className="inline-flex items-center gap-1 text-xs font-bold text-[#B83B4A] bg-[#FDEEEF] border border-[#F0C3C8] px-2 py-0.5 rounded-md whitespace-nowrap">
                              <AlertTriangle className="w-3 h-3" />
                              Over Budget
                            </span>
                          )}
                          {sp.revisionCount > 0 && (
                            <button
                              type="button"
                              onClick={() => onOpenHistory(sp)}
                              className="font-mono text-xs font-semibold text-[#2B5B8C] hover:underline cursor-pointer whitespace-nowrap"
                            >
                              {sp.revisionCount}x perubahan
                            </button>
                          )}
                        </div>

                        <h3 className="text-lg font-bold text-[#172033] mt-1 leading-snug">
                          {sp.activityName}
                        </h3>

                        <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-[#475569]">
                          <span className="whitespace-nowrap">
                            Budget Period:{' '}
                            <strong className="font-semibold text-[#172033]">
                              {formatDateRangeShort(sp.budgetPeriodStart, sp.budgetPeriodEnd)}
                            </strong>
                          </span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={`font-semibold whitespace-nowrap ${
                              periodInfo.state === 'EXPIRED'
                                ? 'text-[#B83B4A]'
                                : periodInfo.state === 'EXPIRING_SOON'
                                  ? 'text-[#9A5B1E]'
                                  : 'text-[#1F6E5C]'
                            }`}
                          >
                            {periodInfo.label}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="whitespace-nowrap">{items.length} item aktual</span>
                        </div>
                      </div>
                    </div>

                    {/* Actions */}
                    <div className="flex flex-wrap items-center gap-2 shrink-0 pl-10 lg:pl-0">
                    <select
                      aria-label={`Ubah status SP ${sp.activityName}`}
                      value={sp.status}
                      onChange={(e) => onQuickSpStatus(sp, e.target.value as BudgetStatus)}
                      className="text-sm font-medium border border-[#CBD5E1] rounded-xl px-2.5 py-2 bg-white text-[#172033] cursor-pointer"
                    >
                      {(Object.keys(STATUS_LABELS) as BudgetStatus[]).map((st) => (
                        <option key={st} value={st}>
                          {STATUS_LABELS[st]}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => onOpenReviseSp(sp)}
                      aria-label={`Top Up atau Revisi SP ${sp.activityName}`}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-semibold text-[#2B5B8C] bg-[#EBF2F9] border border-[#C2D5EA] hover:bg-[#DFEBF8] rounded-xl cursor-pointer whitespace-nowrap"
                    >
                      <PencilLine className="w-4 h-4" />
                      Top Up / Revisi
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenHistory(sp)}
                      aria-label={`Riwayat ${sp.activityName}`}
                      title="Riwayat perubahan"
                      className="p-2 text-[#334155] border border-[#CBD5E1] hover:bg-slate-50 rounded-xl cursor-pointer"
                    >
                      <History className="w-4 h-4" />
                    </button>
                    {confirmDeleteKey === spDelKey ? (
                      <button
                        type="button"
                        onClick={() => {
                          onDeleteSp(sp);
                          setConfirmDeleteKey(null);
                        }}
                        className="px-3 py-2 text-sm font-semibold text-white bg-[#B83B4A] rounded-xl cursor-pointer"
                      >
                        Ya, Hapus
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteKey(spDelKey)}
                        aria-label={`Hapus SP ${sp.activityName}`}
                        className="p-2 text-[#64748B] hover:text-[#B83B4A] hover:bg-rose-50 rounded-xl cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                    </div>
                  </div>

                  {/* Row 2: SP Final vs Actual vs Spare */}
                  <div className="pl-10 grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-5 pt-3 border-t border-[#E8EDF4] font-mono tabular-nums">
                    <div className="flex items-baseline justify-between sm:block">
                      <span className="font-sans text-xs font-medium text-[#475569]">SP Final (SAP)</span>
                      <div className="text-base font-bold text-[#2B5B8C] sm:mt-0.5">
                        {formatRupiah(sp.spAmount)}
                      </div>
                    </div>
                    <div className="flex items-baseline justify-between sm:block">
                      <span className="font-sans text-xs font-medium text-[#475569]">
                        Actual ({rawPct.toFixed(0)}%)
                      </span>
                      <div className="text-base font-bold text-[#4F4E8C] sm:mt-0.5">
                        {formatRupiah(actual)}
                      </div>
                    </div>
                    <div className="flex items-baseline justify-between sm:block">
                      <span className="font-sans text-xs font-medium text-[#475569]">
                        {over ? 'Over Budget SP' : 'Sisa / Spare SP'}
                      </span>
                      <div
                        className={`text-base font-bold sm:mt-0.5 ${
                          over ? 'text-[#B83B4A]' : 'text-[#1F6E5C]'
                        }`}
                      >
                        {formatRupiah(spare)}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Full-width Auto Quarter Move Note Strip (Req M) */}
                {qInfo.quarterNote && (
                  <div className="w-full px-5 py-2 border-t border-[#F0D2AE] bg-[#FEF4E8] text-xs font-semibold text-[#9A5B1E] flex items-center gap-2">
                    <ArrowRightLeft className="w-3.5 h-3.5 shrink-0" />
                    <span>{qInfo.quarterNote}</span>
                  </div>
                )}

                {/* Full-width SP Top Up / Top Down History Strip */}
                {topUp.hasAdjustment && (
                  <button
                    type="button"
                    onClick={() => onOpenHistory(sp)}
                    className={`w-full px-5 py-2 border-t flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-left cursor-pointer transition-colors ${
                      topUp.lastDelta >= 0
                        ? 'bg-[#EAF6F2] text-[#1F6E5C] border-[#BCE0D5] hover:bg-[#DDF0E9]'
                        : 'bg-[#FDEEEF] text-[#B83B4A] border-[#F0C3C8] hover:bg-[#FADEE0]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      {topUp.lastDelta >= 0 ? (
                        <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <ArrowDownRight className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span>
                        {topUp.lastDelta >= 0 ? 'Riwayat Top Up SP' : 'Riwayat Top Down SP'}: Sebelumnya{' '}
                        <span className="font-mono">{formatRupiah(topUp.previousSpAmount)}</span>{' '}
                        ({topUp.lastDelta >= 0 ? '+' : ''}
                        <span className="font-mono">{formatRupiah(topUp.lastDelta)}</span>) → Final{' '}
                        <span className="font-mono font-bold">{formatRupiah(topUp.finalSpAmount)}</span>
                      </span>
                    </span>
                    <span className="underline underline-offset-2 font-medium shrink-0">
                      Lihat detail riwayat
                    </span>
                  </button>
                )}

                {/* Progress Bar */}
                <div className="h-1.5 w-full bg-slate-100">
                  <div
                    className={`h-full transition-all duration-300 ${
                      over ? 'bg-[#B83B4A]' : 'bg-[#4F4E8C]'
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>

                {/* Nested Perintilan Aktual Table */}
                {expanded && (
                  <div className="bg-[#F4F6FA] border-t border-[#DCE3EC]">
                    <div className="px-5 py-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE3EC]">
                      <div className="text-sm font-semibold text-[#334155]">
                        Perintilan Actual — Quotation = PO = E-Approval ({items.length} item · mengikuti SP induk)
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenAddQuotation(sp)}
                        className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#4F4E8C] hover:underline cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                        Tambah Aktual
                      </button>
                    </div>

                    {items.length === 0 ? (
                      <div className="px-5 py-6 text-center text-sm text-[#475569]">
                        Belum ada perintilan Aktual untuk SP ini. Klik <strong>Tambah Aktual</strong> atau upload <strong>File Aktual</strong>.
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-sm border-collapse">
                          <thead>
                            <tr className="text-xs font-bold uppercase tracking-wide text-[#475569] border-b border-[#DCE3EC] bg-[#EEF2F7]">
                              <th className="py-2.5 px-5 text-left">Isi Perintilan / Activity</th>
                              <th className="py-2.5 px-3 text-left">Vendor</th>
                              <th className="py-2.5 px-3 text-left whitespace-nowrap">No. QTN / PO / E-App</th>
                              <th className="py-2.5 px-3 text-right whitespace-nowrap">Amount (Sinkron)</th>
                              <th className="py-2.5 px-3 text-left whitespace-nowrap">Status</th>
                              <th className="py-2.5 px-5 text-right whitespace-nowrap">Aksi</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#E2E8F0] bg-white">
                            {items.map((item) => {
                              const qDelKey = `q:${item.id}`;
                              return (
                                <tr key={item.id} className="hover:bg-[#EFEFF9]/50">
                                  <td className="py-3 px-5 font-semibold text-[#172033]">
                                    {item.activityName}
                                    {item.revisionCount > 0 && (
                                      <span className="ml-2 font-mono text-xs text-[#4F4E8C] font-normal">
                                        (rev {item.revisionCount})
                                      </span>
                                    )}
                                  </td>
                                  <td className="py-3 px-3 text-[#334155]">
                                    {item.vendor || '—'}
                                  </td>
                                  <td className="py-3 px-3 font-mono text-xs text-[#475569] whitespace-nowrap">
                                    {item.quotationNumber || '—'} · {item.poNumber || '—'} · {item.eApprovalNumber || '—'}
                                  </td>
                                  <td className="py-3 px-3 text-right font-mono font-bold text-[#4F4E8C] tabular-nums whitespace-nowrap">
                                    {formatRupiah(item.amount)}
                                  </td>
                                  <td className="py-3 px-3 whitespace-nowrap">
                                    <select
                                      aria-label={`Status perintilan ${item.activityName}`}
                                      value={item.status}
                                      onChange={(e) =>
                                        onQuickQuotationStatus(item, e.target.value as BudgetStatus)
                                      }
                                      className="text-xs font-medium border border-[#CBD5E1] rounded-lg px-2 py-1.5 bg-white text-[#172033] cursor-pointer"
                                    >
                                      {(Object.keys(STATUS_LABELS) as BudgetStatus[]).map((st) => (
                                        <option key={st} value={st}>
                                          {STATUS_LABELS[st]}
                                        </option>
                                      ))}
                                    </select>
                                  </td>
                                  <td className="py-3 px-5 text-right whitespace-nowrap">
                                    <div className="inline-flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => onOpenReviseQuotation(item, sp)}
                                        aria-label={`Revisi aktual ${item.activityName}`}
                                        className="px-3 py-1.5 text-xs font-semibold text-[#4F4E8C] bg-[#EFEFF9] border border-[#D0CFE9] hover:bg-[#E2E1F5] rounded-lg cursor-pointer"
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
                                          className="px-2 py-1.5 text-xs font-semibold text-white bg-[#B83B4A] rounded-lg cursor-pointer"
                                        >
                                          Ya
                                        </button>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() => setConfirmDeleteKey(qDelKey)}
                                          aria-label={`Hapus perintilan ${item.activityName}`}
                                          className="p-1.5 text-[#64748B] hover:text-[#B83B4A] rounded-lg cursor-pointer"
                                        >
                                          <Trash2 className="w-4 h-4" />
                                        </button>
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                          <tfoot>
                            <tr className="bg-[#EBF2F9] border-t border-[#CBD5E1] font-bold text-[#172033]">
                              <td className="py-3 px-5" colSpan={3}>
                                Total Actual SP {sp.spNumber} (QTN = PO = E-Approval)
                              </td>
                              <td className="py-3 px-3 text-right font-mono text-[#4F4E8C] tabular-nums whitespace-nowrap">
                                {formatRupiah(actual)}
                              </td>
                              <td className="py-3 px-5 text-right font-mono tabular-nums whitespace-nowrap" colSpan={2}>
                                <span className={over ? 'text-[#B83B4A]' : 'text-[#1F6E5C]'}>
                                  {over ? 'Over SP: ' : 'Sisa SP: '}
                                  {formatRupiah(spare)}
                                </span>
                              </td>
                            </tr>
                          </tfoot>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
