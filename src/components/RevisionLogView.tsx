import { useState } from 'react';
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  FileSpreadsheet,
  History,
  Search,
} from 'lucide-react';
import {
  type BudgetEntry,
  type BudgetRevision,
  type RevisionTargetType,
  STATUS_LABELS,
} from '../types/budget';
import {
  formatDateTimeId,
  formatPphRate,
  formatRupiah,
  formatShortDate,
  getPphCategoryName,
} from '../utils/budgetMath';

interface RevisionLogViewProps {
  entries: BudgetEntry[];
  revisions: BudgetRevision[];
  fiscalYear: number;
  onOpenHistory: (entry: BudgetEntry) => void;
}

const TARGET_LABELS: Record<RevisionTargetType, string> = {
  SP: 'SP (Top Up / Down)',
  QUOTATION: 'QTN / PO / E-App',
  BPH: 'BPH',
};

export function RevisionLogView({
  entries,
  revisions,
  fiscalYear,
  onOpenHistory,
}: RevisionLogViewProps) {
  const [search, setSearch] = useState('');
  const [targetFilter, setTargetFilter] = useState<'ALL' | RevisionTargetType>('ALL');
  const [sourceFilter, setSourceFilter] = useState<'ALL' | 'MANUAL' | 'EXCEL_UPLOAD'>('ALL');

  const fyEntryMap = new Map(
    entries.filter((e) => e.fiscalYear === fiscalYear).map((e) => [e.id, e])
  );

  const filteredRevisions = revisions
    .filter((r) => fyEntryMap.has(r.budgetId))
    .filter((r) => (targetFilter === 'ALL' ? true : r.targetType === targetFilter))
    .filter((r) => (sourceFilter === 'ALL' ? true : r.source === sourceFilter))
    .filter((r) => {
      const q = search.trim().toLowerCase();
      if (!q) return true;
      return (
        r.oldActivityName.toLowerCase().includes(q) ||
        r.newActivityName.toLowerCase().includes(q) ||
        r.oldVendor.toLowerCase().includes(q) ||
        r.newVendor.toLowerCase().includes(q) ||
        r.reason.toLowerCase().includes(q) ||
        r.changedBy.toLowerCase().includes(q) ||
        r.syncSummary.toLowerCase().includes(q)
      );
    })
    .sort((a, b) => b.changedAt.localeCompare(a.changedAt));

  return (
    <div className="space-y-4">
      <div className="bg-white border border-[#DCE3EC] rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-[#1E293B]">
              Riwayat Revisi Anggaran FY{fiscalYear}
            </h2>
            <p className="text-sm text-[#475569] mt-0.5">
              Catatan lengkap Top Up / Top Down SP, revisi Quotation/PO/E-Approval, vendor, serta tarif PPh BPH.
            </p>
          </div>
          <div className="relative w-full sm:w-80">
            <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari activity, vendor, atau alasan..."
              aria-label="Cari riwayat revisi"
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#1E293B] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#3B6698]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 pt-3 border-t border-[#E2E8F0]">
          <div className="flex items-center gap-1 p-1 bg-[#F1F5F9] rounded-lg">
            {(
              [
                ['ALL', 'Semua Tipe'],
                ['SP', 'SP'],
                ['QUOTATION', 'Quotation'],
                ['BPH', 'BPH'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setTargetFilter(val)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer transition-colors ${
                  targetFilter === val
                    ? 'bg-white text-[#1E293B] shadow-xs'
                    : 'text-[#475569] hover:text-[#1E293B]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <select
            aria-label="Filter sumber revisi"
            value={sourceFilter}
            onChange={(e) =>
              setSourceFilter(e.target.value as 'ALL' | 'MANUAL' | 'EXCEL_UPLOAD')
            }
            className="text-sm bg-white border border-[#CBD5E1] rounded-lg px-3 py-1.5 text-[#1E293B] cursor-pointer"
          >
            <option value="ALL">Semua Sumber</option>
            <option value="MANUAL">Input Manual</option>
            <option value="EXCEL_UPLOAD">Upload Excel</option>
          </select>

          <span className="ml-auto text-sm text-[#475569] font-medium">
            {filteredRevisions.length} catatan
          </span>
        </div>
      </div>

      <section className="bg-white border border-[#DCE3EC] rounded-xl overflow-hidden">
        {filteredRevisions.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <History className="w-8 h-8 text-[#94A3B8] mx-auto mb-2.5" />
            <p className="text-base font-medium text-[#1E293B]">
              Belum ada riwayat revisi ditemukan pada FY{fiscalYear}.
            </p>
            <p className="text-sm text-[#475569] mt-1">
              Setiap kali Anda melakukan Top Up / Top Down SP, revisi Quotation/PO/E-Approval, atau BPH, perubahannya otomatis tercatat di sini.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#E2E8F0]">
            {filteredRevisions.map((rev) => {
              const parent = fyEntryMap.get(rev.budgetId);
              const nameChanged = rev.oldActivityName !== rev.newActivityName;
              const vendorChanged = rev.oldVendor !== rev.newVendor;
              const periodChanged = rev.oldPeriodEnd !== rev.newPeriodEnd;
              const spChanged = rev.oldSpAmount !== rev.newSpAmount;
              const spDelta = rev.newSpAmount - rev.oldSpAmount;
              const actualChanged = rev.oldActualAmount !== rev.newActualAmount;
              const pphChanged =
                rev.oldPphAmount !== rev.newPphAmount || rev.oldPphRate !== rev.newPphRate;

              const targetTone =
                rev.targetType === 'BPH'
                  ? 'bg-[#FEF6EC] text-[#9A632C] border-[#EBD2B5]'
                  : rev.targetType === 'QUOTATION'
                  ? 'bg-[#F1F0FA] text-[#5B5F97] border-[#D4D2EC]'
                  : 'bg-[#EEF4FB] text-[#3B6698] border-[#CADCED]';

              return (
                <div key={rev.id} className="p-5 hover:bg-[#F8FAFC] transition-colors">
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-xs font-semibold text-[#3B6698]">
                          v{rev.revisionNumber}
                        </span>
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 text-xs font-medium border rounded-md ${targetTone}`}
                        >
                          {TARGET_LABELS[rev.targetType]}
                        </span>
                        {rev.targetType === 'SP' && spChanged && (
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-semibold border rounded-md ${
                              spDelta > 0
                                ? 'bg-[#EFF8F5] text-[#2E7D6B] border-[#C6E4DA]'
                                : 'bg-[#FCF1F2] text-[#B93845] border-[#E8B8BE]'
                            }`}
                          >
                            {spDelta > 0 ? (
                              <ArrowUpRight className="w-3.5 h-3.5" />
                            ) : (
                              <ArrowDownRight className="w-3.5 h-3.5" />
                            )}
                            {spDelta > 0 ? 'Top Up' : 'Top Down'}
                          </span>
                        )}
                        {rev.source === 'EXCEL_UPLOAD' ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-medium bg-[#EFF8F5] text-[#2E7D6B] border border-[#C6E4DA] rounded-md">
                            <FileSpreadsheet className="w-3.5 h-3.5" />
                            Upload Excel
                          </span>
                        ) : (
                          <span className="text-xs text-[#64748B]">Manual</span>
                        )}
                        <span className="text-base font-semibold text-[#1E293B]">
                          {rev.newActivityName}
                        </span>
                      </div>
                      <div className="text-sm text-[#475569] mt-1">{rev.syncSummary}</div>
                    </div>
                    <div className="shrink-0 sm:text-right text-xs text-[#64748B]">
                      <div>
                        {rev.changedBy} · {formatDateTimeId(rev.changedAt)}
                      </div>
                      {parent && (
                        <button
                          type="button"
                          onClick={() => onOpenHistory(parent)}
                          className="mt-1.5 text-sm text-[#3B6698] font-medium hover:underline cursor-pointer"
                        >
                          Buka riwayat {parent.entryType === 'BPH' ? 'BPH' : 'SP'}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Diff Grid */}
                  <div className="mt-3 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5 text-sm bg-[#F5F7FA] border border-[#DCE3EC] rounded-lg p-4">
                    {nameChanged && (
                      <div className="md:col-span-2 lg:col-span-3">
                        <div className="text-xs text-[#475569] font-medium mb-1">Nama Activity</div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="line-through text-[#64748B]">{rev.oldActivityName}</span>
                          <ArrowRight className="w-3.5 h-3.5 text-[#64748B] shrink-0" />
                          <span className="font-semibold text-[#1E293B]">{rev.newActivityName}</span>
                        </div>
                      </div>
                    )}

                    {spChanged && (
                      <div className="md:col-span-2">
                        <div className="text-xs text-[#475569] font-medium mb-1">
                          Perubahan SP ({spDelta > 0 ? 'Top Up' : 'Top Down'})
                        </div>
                        <div className="font-mono tabular-nums flex items-center gap-2 flex-wrap">
                          <span className="text-[#475569]">{formatRupiah(rev.oldSpAmount)}</span>
                          <ArrowRight className="w-3.5 h-3.5 text-[#64748B]" />
                          <span
                            className={`px-2 py-0.5 rounded font-semibold text-xs ${
                              spDelta > 0
                                ? 'bg-[#EFF8F5] text-[#2E7D6B]'
                                : 'bg-[#FCF1F2] text-[#B93845]'
                            }`}
                          >
                            {spDelta > 0 ? '+' : ''}
                            {formatRupiah(spDelta)}
                          </span>
                          <ArrowRight className="w-3.5 h-3.5 text-[#64748B]" />
                          <span className="font-semibold text-[#1E293B]">
                            Final {formatRupiah(rev.newSpAmount)}
                          </span>
                        </div>
                      </div>
                    )}

                    {vendorChanged && (
                      <div>
                        <div className="text-xs text-[#475569] font-medium mb-1">
                          Vendor / Penerima
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="line-through text-[#64748B]">{rev.oldVendor || '—'}</span>
                          <ArrowRight className="w-3.5 h-3.5 text-[#64748B] shrink-0" />
                          <span className="font-semibold text-[#1E293B]">{rev.newVendor || '—'}</span>
                        </div>
                      </div>
                    )}

                    {periodChanged && (
                      <div>
                        <div className="text-xs text-[#475569] font-medium mb-1">
                          Budget Period Sampai
                        </div>
                        <div className="font-mono flex flex-wrap items-center gap-2">
                          <span className="line-through text-[#64748B]">
                            {rev.oldPeriodEnd ? formatShortDate(rev.oldPeriodEnd) : '—'}
                          </span>
                          <ArrowRight className="w-3.5 h-3.5 text-[#64748B] shrink-0" />
                          <span className="font-semibold text-[#1E293B]">
                            {rev.newPeriodEnd ? formatShortDate(rev.newPeriodEnd) : '—'}
                          </span>
                        </div>
                      </div>
                    )}

                    {actualChanged && (
                      <div>
                        <div className="text-xs text-[#475569] font-medium mb-1">
                          {rev.targetType === 'BPH'
                            ? 'Nilai E-Approval BPH'
                            : 'Quotation = PO = E-Approval'}
                        </div>
                        <div className="font-mono tabular-nums flex items-center gap-2 flex-wrap">
                          <span className="line-through text-[#64748B]">
                            {formatRupiah(rev.oldActualAmount)}
                          </span>
                          <ArrowRight className="w-3.5 h-3.5 text-[#64748B]" />
                          <span className="font-semibold text-[#5B5F97]">
                            {formatRupiah(rev.newActualAmount)}
                          </span>
                        </div>
                      </div>
                    )}

                    {pphChanged && (
                      <div>
                        <div className="text-xs text-[#475569] font-medium mb-1">
                          PPh BPH (Gross-Up)
                        </div>
                        <div className="font-mono tabular-nums flex items-center gap-2 flex-wrap">
                          <span className="line-through text-[#64748B]">
                            {formatPphRate(rev.oldPphRate)} ({formatRupiah(rev.oldPphAmount)})
                          </span>
                          <ArrowRight className="w-3.5 h-3.5 text-[#64748B]" />
                          <span className="font-semibold text-[#9A632C]">
                            {formatPphRate(rev.newPphRate)} {getPphCategoryName(rev.newPphRate)} (
                            {formatRupiah(rev.newPphAmount)})
                          </span>
                        </div>
                      </div>
                    )}

                    {rev.oldStatus !== rev.newStatus && (
                      <div>
                        <div className="text-xs text-[#475569] font-medium mb-1">Status</div>
                        <div className="flex items-center gap-2">
                          <span className="text-[#64748B]">{STATUS_LABELS[rev.oldStatus]}</span>
                          <ArrowRight className="w-3.5 h-3.5 text-[#64748B]" />
                          <span className="font-semibold text-[#1E293B]">
                            {STATUS_LABELS[rev.newStatus]}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="mt-3 text-sm text-[#334155]">
                    <span className="font-medium text-[#64748B]">Alasan:</span> {rev.reason}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
