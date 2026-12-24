import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  ChevronRight,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  SOURCE_MOVEMENT_LABELS,
  type BudgetEntry,
  type BudgetSource,
  type BudgetSourceMovement,
  type QuotationItem,
} from '../types/budget';
import {
  buildSourceBudgetRollups,
  buildSourceCategorySummary,
  formatDateTimeId,
  formatRupiah,
  formatRupiahCompact,
  normalizeSourceCategory,
} from '../utils/budgetMath';

interface SourceBudgetViewProps {
  fiscalYear: number;
  budgetSources: BudgetSource[];
  sourceMovements: BudgetSourceMovement[];
  entries: BudgetEntry[];
  quotations: QuotationItem[];
  onOpenCreateSource: () => void;
  onOpenAdjustSource: (source: BudgetSource) => void;
  onOpenUploadSource: () => void;
  onDeleteSource: (source: BudgetSource) => void;
  onJumpToCombined: () => void;
}

export function SourceBudgetView({
  fiscalYear,
  budgetSources,
  sourceMovements,
  entries,
  quotations,
  onOpenCreateSource,
  onOpenAdjustSource,
  onOpenUploadSource,
  onDeleteSource,
  onJumpToCombined,
}: SourceBudgetViewProps) {
  const [search, setSearch] = useState('');
  const [quarterFilter, setQuarterFilter] = useState<'ALL' | 1 | 2 | 3 | 4>('ALL');
  const [groupFilter, setGroupFilter] = useState<string>('ALL');
  const [detailSourceId, setDetailSourceId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [blockedDeleteMsg, setBlockedDeleteMsg] = useState<string>('');

  useEffect(() => {
    if (!detailSourceId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDetailSourceId(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [detailSourceId]);

  const allRollups = useMemo(
    () => buildSourceBudgetRollups(budgetSources, entries, quotations, fiscalYear),
    [budgetSources, entries, quotations, fiscalYear]
  );

  const poolSummary = useMemo(
    () => buildSourceCategorySummary(allRollups),
    [allRollups]
  );

  const filteredRollups = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allRollups.filter((r) => {
      if (quarterFilter !== 'ALL' && r.source.quarter !== quarterFilter) return false;
      if (groupFilter !== 'ALL') {
        if (normalizeSourceCategory(r.source.sourceCategory) !== groupFilter) return false;
      }
      if (!q) return true;
      return (
        r.source.activityName.toLowerCase().includes(q) ||
        r.source.code.toLowerCase().includes(q) ||
        r.source.sourceCategory.toLowerCase().includes(q) ||
        r.linkedSps.some(
          (sp) =>
            sp.activityName.toLowerCase().includes(q) ||
            sp.spNumber.toLowerCase().includes(q)
        )
      );
    });
  }, [allRollups, quarterFilter, groupFilter, search]);

  const detailRollup = useMemo(
    () => allRollups.find((r) => r.source.id === detailSourceId) ?? null,
    [allRollups, detailSourceId]
  );

  const detailMovements = useMemo(() => {
    if (!detailSourceId) return [];
    return sourceMovements
      .filter((m) => m.sourceId === detailSourceId)
      .sort(
        (a, b) =>
          b.revisionNumber - a.revisionNumber || b.changedAt.localeCompare(a.changedAt)
      );
  }, [sourceMovements, detailSourceId]);

  const totalActualPct =
    poolSummary.all.currentApproved > 0
      ? (poolSummary.all.actualUsed / poolSummary.all.currentApproved) * 100
      : 0;

  return (
    <div className="space-y-4">
      {/* Compact KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white border border-[#DCE3EC] rounded-2xl p-4">
          <div className="text-xs font-bold uppercase tracking-wide text-[#475569]">
            First Plan
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-[#172033] tabular-nums">
            {formatRupiahCompact(poolSummary.all.firstPlan)}
          </div>
          <div className="mt-0.5 font-mono text-xs text-[#64748B]">
            {poolSummary.all.count} source budget
          </div>
        </div>

        <div className="bg-[#EAF6F2] border border-[#BCE0D5] rounded-2xl p-4">
          <div className="text-xs font-bold uppercase tracking-wide text-[#1F6E5C]">
            Approved Terkini
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-[#1F6E5C] tabular-nums">
            {formatRupiahCompact(poolSummary.all.currentApproved)}
          </div>
          <div className="mt-0.5 font-mono text-xs text-[#334155] tabular-nums">
            {poolSummary.all.approvedDelta >= 0 ? '+' : ''}
            {formatRupiahCompact(poolSummary.all.approvedDelta)} vs Plan
          </div>
        </div>

        <div className="bg-white border border-[#DCE3EC] rounded-2xl p-4">
          <div className="text-xs font-bold uppercase tracking-wide text-[#2B5B8C]">
            Dialokasikan ke SP
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-[#2B5B8C] tabular-nums">
            {formatRupiahCompact(poolSummary.all.spAllocated)}
          </div>
          <div className="mt-0.5 font-mono text-xs text-[#64748B] tabular-nums">
            Sisa {formatRupiahCompact(poolSummary.all.remainingApproval)}
          </div>
        </div>

        <div className="bg-white border border-[#DCE3EC] rounded-2xl p-4">
          <div className="text-xs font-bold uppercase tracking-wide text-[#4F4E8C]">
            Actual ({totalActualPct.toFixed(1)}%)
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-[#4F4E8C] tabular-nums">
            {formatRupiahCompact(poolSummary.all.actualUsed)}
          </div>
          <div className="mt-0.5 font-mono text-xs text-[#64748B] tabular-nums">
            {poolSummary.all.actualVsFirstPlanPct.toFixed(1)}% vs Plan
          </div>
        </div>
      </div>

      {/* Compact Toolbar */}
      <div className="bg-white border border-[#DCE3EC] rounded-2xl p-3.5 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center gap-3">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari Source Budget, kode, kelompok, atau SP..."
              aria-label="Cari Source Budget"
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-xl text-[#172033] placeholder:text-slate-400 focus:outline-none focus:border-[#2B5B8C]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <select
              aria-label="Filter Quarter"
              value={quarterFilter}
              onChange={(e) =>
                setQuarterFilter(
                  e.target.value === 'ALL' ? 'ALL' : (Number(e.target.value) as 1 | 2 | 3 | 4)
                )
              }
              className="border border-[#CBD5E1] rounded-xl px-3 py-2 text-sm bg-white text-[#172033]"
            >
              <option value="ALL">Semua Q</option>
              <option value={1}>Q1</option>
              <option value={2}>Q2</option>
              <option value={3}>Q3</option>
              <option value={4}>Q4</option>
            </select>

            <select
              aria-label="Filter Kelompok"
              value={groupFilter}
              onChange={(e) => setGroupFilter(e.target.value)}
              className="border border-[#CBD5E1] rounded-xl px-3 py-2 text-sm bg-white text-[#172033]"
            >
              <option value="ALL">Semua Kelompok</option>
              {poolSummary.groups.map((g) => (
                <option key={g.label} value={g.label}>
                  {g.label} ({g.count})
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={onOpenUploadSource}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-semibold text-[#1F6E5C] bg-[#EAF6F2] border border-[#BCE0D5] hover:bg-[#DDF0E9] rounded-xl cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-4 h-4" />
              Excel
            </button>

            <button
              type="button"
              onClick={onOpenCreateSource}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-semibold text-white bg-[#2B5B8C] hover:bg-[#224A72] rounded-xl cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Tambah Source
            </button>
          </div>
        </div>

        {blockedDeleteMsg && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-[#F0C3C8] bg-[#FDEEEF] px-3.5 py-2 text-xs font-medium text-[#B83B4A]">
            <span className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              {blockedDeleteMsg}
            </span>
            <button
              type="button"
              onClick={() => setBlockedDeleteMsg('')}
              className="p-1 hover:bg-rose-100 rounded-lg cursor-pointer"
              aria-label="Tutup pesan"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Compact Scannable Source List (Click Row for Detail & History Drawer) */}
      {filteredRollups.length === 0 ? (
        <div className="bg-white border border-[#DCE3EC] rounded-2xl px-6 py-12 text-center space-y-3">
          <p className="text-sm font-semibold text-[#475569]">
            Belum ada Source Budget pada filter ini.
          </p>
          <div className="flex items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={onOpenUploadSource}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-[#1F6E5C] bg-[#EAF6F2] rounded-xl cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              Upload Excel
            </button>
            <button
              type="button"
              onClick={onOpenCreateSource}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-[#2B5B8C] rounded-xl cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Tambah Source
            </button>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-[#DCE3EC] rounded-2xl overflow-hidden divide-y divide-[#E8EDF4]">
          {filteredRollups.map((r) => {
            const { source } = r;
            const groupLabel = normalizeSourceCategory(source.sourceCategory);
            const barWidth = Math.min(Math.max(r.actualVsApprovalPct, 0), 100);

            return (
              <div
                key={source.id}
                className="px-5 py-3.5 hover:bg-[#F4F6FA]/70 transition-colors grid grid-cols-1 lg:grid-cols-12 gap-3 items-center"
              >
                {/* Clickable Identity + Utilization */}
                <button
                  type="button"
                  onClick={() => setDetailSourceId(source.id)}
                  className="lg:col-span-9 text-left grid grid-cols-1 sm:grid-cols-12 gap-3 items-center cursor-pointer min-w-0"
                >
                  <div className="sm:col-span-5 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-xs font-bold text-[#1F6E5C] bg-[#EAF6F2] px-2 py-0.5 rounded">
                        Q{source.quarter}
                      </span>
                      <span className="text-[11px] font-semibold text-[#475569] bg-[#F4F6FA] border border-[#DCE3EC] px-2 py-0.5 rounded">
                        {groupLabel}
                      </span>
                      <span className="font-mono text-[11px] text-[#64748B]">
                        {r.spCount} SP
                      </span>
                      {r.isOverApproved && (
                        <AlertTriangle
                          className="w-3.5 h-3.5 text-[#B83B4A]"
                          aria-label="SP melebihi Approval"
                        />
                      )}
                    </div>
                    <div className="mt-1 font-bold text-[15px] text-[#172033] truncate">
                      {source.activityName}
                    </div>
                  </div>

                  <div className="sm:col-span-4 grid grid-cols-3 gap-2 font-mono text-xs tabular-nums">
                    <div>
                      <div className="font-sans text-[10px] text-[#64748B]">Approval</div>
                      <div className="font-bold text-[#172033]">
                        {formatRupiahCompact(source.currentAmount)}
                      </div>
                    </div>
                    <div>
                      <div className="font-sans text-[10px] text-[#64748B]">SP</div>
                      <div className="font-bold text-[#2B5B8C]">
                        {formatRupiahCompact(r.spAllocated)}
                      </div>
                    </div>
                    <div>
                      <div className="font-sans text-[10px] text-[#64748B]">Actual</div>
                      <div className="font-bold text-[#4F4E8C]">
                        {formatRupiahCompact(r.actualUsed)}
                      </div>
                    </div>
                  </div>

                  <div className="sm:col-span-3 flex items-center gap-2.5">
                    <div className="flex-1 h-2 bg-[#E8EDF4] rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          r.actualVsApprovalPct > 100 ? 'bg-[#B83B4A]' : 'bg-[#1F6E5C]'
                        }`}
                        style={{ width: `${barWidth}%` }}
                      />
                    </div>
                    <span
                      className={`font-mono text-xs font-bold tabular-nums w-12 text-right ${
                        r.actualVsApprovalPct > 100 ? 'text-[#B83B4A]' : 'text-[#1F6E5C]'
                      }`}
                    >
                      {r.actualVsApprovalPct.toFixed(0)}%
                    </span>
                  </div>
                </button>

                {/* Quick Actions */}
                <div className="lg:col-span-3 flex items-center justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => onOpenAdjustSource(source)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#2B5B8C] bg-[#EBF2F9] border border-[#C2D5EA] hover:bg-[#DFEBF8] rounded-lg cursor-pointer whitespace-nowrap"
                  >
                    <ArrowRightLeft className="w-3.5 h-3.5" />
                    Mutasi
                  </button>
                  {confirmDeleteId === source.id ? (
                    <button
                      type="button"
                      onClick={() => {
                        if (r.spCount > 0) {
                          setBlockedDeleteMsg(
                            `"${source.activityName}" masih dipakai oleh ${r.spCount} SP.`
                          );
                          setConfirmDeleteId(null);
                          return;
                        }
                        onDeleteSource(source);
                        setConfirmDeleteId(null);
                      }}
                      className="px-2.5 py-1.5 text-xs font-semibold text-white bg-[#B83B4A] rounded-lg cursor-pointer"
                    >
                      Ya
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        if (r.spCount > 0) {
                          setBlockedDeleteMsg(
                            `"${source.activityName}" masih dipakai oleh ${r.spCount} SP.`
                          );
                          return;
                        }
                        setConfirmDeleteId(source.id);
                      }}
                      aria-label={`Hapus ${source.activityName}`}
                      className="p-1.5 text-[#64748B] hover:text-[#B83B4A] hover:bg-rose-50 rounded-lg cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setDetailSourceId(source.id)}
                    aria-label={`Detail ${source.activityName}`}
                    className="p-1 text-[#94A3B8] hover:text-[#172033] cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Compact Link to Utilisasi Activity */}
      <div className="flex justify-end">
        <button
          type="button"
          onClick={onJumpToCombined}
          className="text-xs font-semibold text-[#2B5B8C] hover:underline cursor-pointer"
        >
          Lihat Utilisasi per Activity →
        </button>
      </div>

      {/* Click-for-Detail Drawer: Linked SPs + Movement History */}
      {detailRollup && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-[#172033]/35 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-label={`Detail ${detailRollup.source.activityName}`}
        >
          <div
            className="fixed inset-0"
            onClick={() => setDetailSourceId(null)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-full max-w-xl bg-white h-full shadow-2xl border-l border-[#DCE3EC] flex flex-col">
            <div className="px-6 py-4 bg-[#F4F6FA] border-b border-[#DCE3EC] flex items-start justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs font-mono font-bold text-[#1F6E5C]">
                  <span>Q{detailRollup.source.quarter}</span>
                  <span>·</span>
                  <span>{detailRollup.source.code}</span>
                  <span>·</span>
                  <span>{normalizeSourceCategory(detailRollup.source.sourceCategory)}</span>
                </div>
                <h3 className="text-lg font-bold text-[#172033] mt-0.5 truncate">
                  {detailRollup.source.activityName}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDetailSourceId(null)}
                aria-label="Tutup detail Source Budget"
                className="p-2 text-[#475569] hover:text-[#172033] hover:bg-slate-200/70 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              {/* Summary Grid */}
              <div className="grid grid-cols-2 gap-3 font-mono tabular-nums text-sm">
                <div className="bg-[#F4F6FA] rounded-xl p-3 border border-[#DCE3EC]">
                  <div className="font-sans text-xs text-[#475569]">First Plan</div>
                  <div className="font-bold text-[#172033] mt-0.5">
                    {formatRupiah(detailRollup.source.firstPlanAmount)}
                  </div>
                </div>
                <div className="bg-[#EAF6F2] rounded-xl p-3 border border-[#BCE0D5]">
                  <div className="font-sans text-xs text-[#1F6E5C]">Approved Terkini</div>
                  <div className="font-bold text-[#1F6E5C] mt-0.5">
                    {formatRupiah(detailRollup.source.currentAmount)}
                  </div>
                </div>
                <div className="bg-white rounded-xl p-3 border border-[#DCE3EC]">
                  <div className="font-sans text-xs text-[#475569]">
                    Total SP ({detailRollup.spCount})
                  </div>
                  <div className="font-bold text-[#2B5B8C] mt-0.5">
                    {formatRupiah(detailRollup.spAllocated)}
                  </div>
                </div>
                <div className="bg-[#EFEFF9] rounded-xl p-3 border border-[#D0CFE9]">
                  <div className="font-sans text-xs text-[#4F4E8C]">
                    Actual ({detailRollup.actualVsApprovalPct.toFixed(1)}%)
                  </div>
                  <div className="font-bold text-[#4F4E8C] mt-0.5">
                    {formatRupiah(detailRollup.actualUsed)}
                  </div>
                </div>
              </div>

              {/* Linked SPs */}
              {detailRollup.linkedSps.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-bold uppercase tracking-wide text-[#475569]">
                    SP Terhubung ({detailRollup.linkedSps.length})
                  </div>
                  <div className="divide-y divide-[#EEF2F7] border border-[#DCE3EC] rounded-xl overflow-hidden">
                    {detailRollup.linkedSps.map((sp) => (
                      <div
                        key={sp.id}
                        className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs bg-white"
                      >
                        <div className="min-w-0">
                          <div className="font-mono text-[11px] font-bold text-[#2B5B8C]">
                            {sp.spNumber || 'SP'}
                          </div>
                          <div className="font-semibold text-[#172033] truncate">
                            {sp.activityName}
                          </div>
                        </div>
                        <div className="font-mono font-bold text-[#172033] tabular-nums shrink-0">
                          {formatRupiah(sp.spAmount)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Movement History */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-bold uppercase tracking-wide text-[#475569]">
                    Riwayat Mutasi ({detailMovements.length})
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const target = detailRollup.source;
                      setDetailSourceId(null);
                      onOpenAdjustSource(target);
                    }}
                    className="text-xs font-semibold text-[#2B5B8C] hover:underline cursor-pointer"
                  >
                    + Mutasi Baru
                  </button>
                </div>

                <div className="space-y-2.5">
                  {detailMovements.map((mov) => {
                    const isPositive =
                      mov.movementType === 'TOP_UP' || mov.movementType === 'TRANSFER_IN';
                    const isInitial = mov.movementType === 'INITIAL';
                    return (
                      <div
                        key={mov.id}
                        className="rounded-xl border border-[#DCE3EC] bg-white p-3.5 space-y-1.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-[#172033]">
                            {SOURCE_MOVEMENT_LABELS[mov.movementType]}
                          </span>
                          <span className="text-[#64748B]">{formatDateTimeId(mov.changedAt)}</span>
                        </div>
                        <div className="font-mono tabular-nums flex items-baseline justify-between gap-2">
                          {isInitial ? (
                            <span className="font-bold text-[#2B5B8C]">
                              {formatRupiah(mov.newAmount)}
                            </span>
                          ) : (
                            <>
                              <span
                                className={`font-bold ${
                                  isPositive ? 'text-[#1F6E5C]' : 'text-[#B83B4A]'
                                }`}
                              >
                                {isPositive ? '+' : '−'}
                                {formatRupiah(mov.amount)}
                              </span>
                              <span className="text-[#64748B]">
                                {formatRupiah(mov.oldAmount)} → {formatRupiah(mov.newAmount)}
                              </span>
                            </>
                          )}
                        </div>
                        {mov.relatedSourceName && (
                          <div className="text-[#9A5B1E] font-semibold">
                            {mov.movementType === 'TRANSFER_IN' ? 'Dari: ' : 'Ke: '}
                            {mov.relatedSourceName}
                          </div>
                        )}
                        <div className="text-[#475569]">{mov.reason}</div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
