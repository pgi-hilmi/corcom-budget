import {
  ArrowLeftRight,
  ArrowRight,
  FileSpreadsheet,
  History,
  PencilLine,
  Plus,
  X,
} from 'lucide-react';
import {
  type BphLineItem,
  type BudgetEntry,
  type BudgetRevision,
  type QuotationItem,
  RECIPIENT_TYPE_LABELS,
  STATUS_LABELS,
} from '../types/budget';
import {
  calculateSpareSp,
  formatDateRangeShort,
  formatDateTimeId,
  formatPphRate,
  formatRupiah,
  formatShortDate,
  getEffectiveBphItems,
  getQuotationItemsForSp,
  getSpActualAmount,
  getSpTopUpHistorySummary,
  isOverBudget,
  resolveSpEffectiveQuarter,
} from '../utils/budgetMath';

interface HistoryDrawerProps {
  entry: BudgetEntry;
  bphItems?: BphLineItem[];
  quotations: QuotationItem[];
  revisions: BudgetRevision[];
  readOnly?: boolean;
  onClose: () => void;
  onOpenRevise: (entry: BudgetEntry) => void;
  onAddQuotation?: (sp: BudgetEntry) => void;
  onReviseQuotation?: (item: QuotationItem, sp: BudgetEntry) => void;
}

export function HistoryDrawer({
  entry,
  bphItems = [],
  quotations,
  revisions,
  readOnly = false,
  onClose,
  onOpenRevise,
  onAddQuotation,
  onReviseQuotation,
}: HistoryDrawerProps) {
  const isBph = entry.entryType === 'BPH';
  const childItems = isBph ? [] : getQuotationItemsForSp(entry.id, quotations);
  const effectiveBphItems = isBph ? getEffectiveBphItems(entry, bphItems) : [];
  const actualAmount = getSpActualAmount(entry, quotations);
  const spare = calculateSpareSp(entry, quotations);
  const over = isOverBudget(entry, quotations);
  const topUp = !isBph ? getSpTopUpHistorySummary(entry.id, entry.spAmount, revisions) : null;
  const qInfo = !isBph
    ? resolveSpEffectiveQuarter({
        activityName: entry.activityName,
        transactionDate: entry.transactionDate,
      })
    : null;
  const effectiveQuarterNote = entry.quarterNote || qInfo?.quarterNote || '';

  const itemRevisions = revisions
    .filter((r) => r.budgetId === entry.id)
    .sort((a, b) => b.revisionNumber - a.revisionNumber);

  const bphTotals = effectiveBphItems.reduce(
    (acc, it) => ({
      qty: acc.qty + it.qty,
      cogs: acc.cogs + it.cogs,
      basic: acc.basic + it.basicPrice,
      grossUp: acc.grossUp + it.grossUpPph,
      pph: acc.pph + it.pphAmount,
      ppn: acc.ppn + it.ppnAmount,
    }),
    { qty: 0, cogs: 0, basic: 0, grossUp: 0, pph: 0, ppn: 0 }
  );

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby="history-drawer-title"
    >
      <div
        className="fixed inset-0 bg-[#172033]/35 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside className="relative z-10 w-full max-w-xl bg-white h-full border-l border-[#DCE3EC] shadow-2xl flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#DCE3EC] bg-[#F4F6FA] flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <div className="text-xs font-mono font-bold text-[#2B5B8C]">
              {isBph ? `BPH · ${entry.eApprovalNumber || 'E-App'}` : entry.spNumber || 'SP'} · FY
              {entry.fiscalYear}
              {!isBph && qInfo ? ` · ${qInfo.quarterLabel}` : ''}
            </div>
            <h2
              id="history-drawer-title"
              className="text-lg font-bold text-[#172033] mt-0.5 leading-snug"
            >
              {entry.activityName}
            </h2>
            <div className="text-xs text-[#475569] mt-0.5">
              {formatShortDate(entry.transactionDate)} · {STATUS_LABELS[entry.status]}
              {!isBph &&
                ` · Period ${formatDateRangeShort(entry.budgetPeriodStart, entry.budgetPeriodEnd)}`}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup panel detail"
            className="p-2 text-[#475569] hover:text-[#172033] hover:bg-slate-200/70 rounded-lg cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {!isBph ? (
            <>
              {effectiveQuarterNote && (
                <div className="flex items-start gap-2 px-3.5 py-2.5 rounded-xl border border-[#F0D3AF] bg-[#FEF4E8] text-xs font-semibold text-[#9A5B1E]">
                  <ArrowLeftRight className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{effectiveQuarterNote}</span>
                </div>
              )}

              <div className="grid grid-cols-3 gap-3 font-mono tabular-nums text-xs">
                <div className="p-3 border border-[#C6DAF0] rounded-xl bg-[#EBF2F9]">
                  <div className="font-sans text-[#2B5B8C] font-semibold">SP Final</div>
                  <div className="text-sm font-bold text-[#172033] mt-1">
                    {formatRupiah(entry.spAmount)}
                  </div>
                  {topUp?.hasAdjustment && (
                    <div className="text-[11px] text-[#475569] mt-0.5">
                      {topUp.lastDelta >= 0 ? '+' : ''}
                      {formatRupiah(topUp.lastDelta)}
                    </div>
                  )}
                </div>
                <div className="p-3 border border-[#D4D3EC] rounded-xl bg-[#EFEFF9]">
                  <div className="font-sans text-[#4F4E8C] font-semibold">Actual</div>
                  <div className="text-sm font-bold text-[#172033] mt-1">
                    {formatRupiah(actualAmount)}
                  </div>
                </div>
                <div
                  className={`p-3 border rounded-xl ${
                    over
                      ? 'border-[#E8B8BE] bg-[#FDEEEF] text-[#B83B4A]'
                      : 'border-[#B8DFD3] bg-[#EAF6F2] text-[#1F6E5C]'
                  }`}
                >
                  <div className="font-sans font-semibold">{over ? 'Over' : 'Sisa'}</div>
                  <div className="text-sm font-bold mt-1">{formatRupiah(spare)}</div>
                </div>
              </div>

              <section className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-[#475569]">
                    Item Actual ({childItems.length})
                  </h3>
                  {!readOnly && onAddQuotation && (
                    <button
                      type="button"
                      onClick={() => onAddQuotation(entry)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#4F4E8C] hover:underline cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Tambah Aktual
                    </button>
                  )}
                </div>

                {childItems.length === 0 ? (
                  <div className="text-xs text-[#64748B] border border-dashed border-slate-300 rounded-xl p-4 text-center">
                    Belum ada item Aktual.
                  </div>
                ) : (
                  <div className="divide-y divide-[#E8EDF4] border border-[#DCE3EC] rounded-xl overflow-hidden">
                    {childItems.map((q) => (
                      <div
                        key={q.id}
                        className="p-3.5 bg-white flex items-start justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-[#172033]">{q.activityName}</div>
                          <div className="text-[#64748B] mt-0.5">
                            {q.vendor || '—'} · {STATUS_LABELS[q.status]}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-mono font-bold text-[#4F4E8C] tabular-nums">
                            {formatRupiah(q.amount)}
                          </div>
                          {!readOnly && onReviseQuotation && (
                            <button
                              type="button"
                              onClick={() => onReviseQuotation(q, entry)}
                              className="mt-0.5 text-xs font-semibold text-[#4F4E8C] hover:underline cursor-pointer"
                            >
                              Revisi
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 font-mono tabular-nums text-xs">
                <div className="p-3 border border-[#DCE3EC] rounded-xl bg-[#F4F6FA]">
                  <div className="font-sans text-[#475569]">Basic ({bphTotals.qty} unit)</div>
                  <div className="font-bold text-sm text-[#172033] mt-0.5">
                    {formatRupiah(bphTotals.basic)}
                  </div>
                </div>
                <div className="p-3 border border-[#F0D3AF] rounded-xl bg-[#FEF4E8]">
                  <div className="font-sans text-[#9A5B1E]">PPh</div>
                  <div className="font-bold text-sm text-[#9A5B1E] mt-0.5">
                    {formatRupiah(bphTotals.pph)}
                  </div>
                </div>
                <div className="p-3 border border-[#C6DAF0] rounded-xl bg-[#EBF2F9]">
                  <div className="font-sans text-[#2B5B8C]">PPN 11%</div>
                  <div className="font-bold text-sm text-[#2B5B8C] mt-0.5">
                    {formatRupiah(bphTotals.ppn)}
                  </div>
                </div>
                <div className="p-3 border border-[#B8DFD3] rounded-xl bg-[#EAF6F2]">
                  <div className="font-sans text-[#1F6E5C]">Total Biaya</div>
                  <div className="font-bold text-sm text-[#1F6E5C] mt-0.5">
                    {formatRupiah(bphTotals.basic + bphTotals.pph + bphTotals.ppn)}
                  </div>
                </div>
              </div>

              <section className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wide text-[#475569]">
                  Penerima &amp; Produk ({effectiveBphItems.length})
                </h3>
                <div className="divide-y divide-[#E8EDF4] border border-[#DCE3EC] rounded-xl overflow-hidden">
                  {effectiveBphItems.map((it) => (
                    <div key={it.id} className="p-3.5 bg-white text-xs space-y-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-bold text-[#172033]">
                            {it.recipientName || '—'}{' '}
                            <span className="font-normal text-[#9A5B1E]">
                              ({RECIPIENT_TYPE_LABELS[it.recipientType]})
                            </span>
                          </div>
                          <div className="text-[#475569]">
                            {it.productName || '—'} · {it.qty} unit · {formatPphRate(it.pphRate)}
                          </div>
                          {(it.npwp || it.ktp) && (
                            <div className="font-mono text-[11px] text-[#64748B]">
                              {it.npwp ? `NPWP: ${it.npwp}` : ''}
                              {it.npwp && it.ktp ? ' · ' : ''}
                              {it.ktp ? `KTP: ${it.ktp}` : ''}
                            </div>
                          )}
                        </div>
                        <div className="text-right font-mono tabular-nums shrink-0">
                          <div className="font-bold text-[#172033]">
                            {formatRupiah(it.basicPrice)}
                          </div>
                          <div className="text-[#9A5B1E]">PPh {formatRupiah(it.pphAmount)}</div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}

          {entry.notes && (
            <div className="text-xs text-[#334155] bg-[#F4F6FA] border border-[#DCE3EC] rounded-xl p-3.5">
              <strong className="text-[#172033]">Catatan:</strong> {entry.notes}
            </div>
          )}

          {/* Revision Timeline */}
          <section className="space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[#475569]">
              <History className="w-4 h-4 text-[#2B5B8C]" />
              Riwayat ({itemRevisions.length})
            </div>

            {itemRevisions.length === 0 ? (
              <div className="text-xs text-[#64748B] border border-dashed border-slate-300 rounded-xl p-4 text-center">
                Belum ada revisi.
              </div>
            ) : (
              <div className="space-y-2.5">
                {itemRevisions.map((rev) => {
                  const nameChanged = rev.oldActivityName !== rev.newActivityName;
                  const spChanged = rev.oldSpAmount !== rev.newSpAmount;
                  const spDelta = rev.newSpAmount - rev.oldSpAmount;
                  const actualChanged = rev.oldActualAmount !== rev.newActualAmount;

                  return (
                    <article
                      key={rev.id}
                      className="border border-[#DCE3EC] rounded-xl p-3.5 space-y-2 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-bold text-[#2B5B8C]">
                            v{rev.revisionNumber}
                          </span>
                          <span className="font-semibold px-1.5 py-0.5 bg-[#F4F6FA] text-[#334155] rounded">
                            {rev.targetType === 'QUOTATION' ? 'Aktual' : rev.targetType}
                          </span>
                          {rev.source === 'EXCEL_UPLOAD' && (
                            <span className="inline-flex items-center gap-1 font-semibold px-1.5 py-0.5 bg-[#EAF6F2] text-[#1F6E5C] rounded">
                              <FileSpreadsheet className="w-3 h-3" />
                              Excel
                            </span>
                          )}
                        </div>
                        <span className="text-[#64748B]">{formatDateTimeId(rev.changedAt)}</span>
                      </div>

                      {(nameChanged || spChanged || actualChanged) && (
                        <div className="bg-[#F4F6FA] rounded-lg p-2.5 space-y-1 font-mono tabular-nums">
                          {nameChanged && (
                            <div className="font-sans flex items-center gap-1 flex-wrap">
                              <span className="line-through text-slate-400">
                                {rev.oldActivityName}
                              </span>
                              <ArrowRight className="w-3 h-3 text-slate-500" />
                              <span className="font-semibold text-[#172033]">
                                {rev.newActivityName}
                              </span>
                            </div>
                          )}
                          {spChanged && (
                            <div className="flex items-center gap-1 flex-wrap">
                              <span className="line-through text-slate-400">
                                {formatRupiah(rev.oldSpAmount)}
                              </span>
                              <ArrowRight className="w-3 h-3 text-slate-500" />
                              <span
                                className={`font-bold ${
                                  spDelta > 0 ? 'text-[#1F6E5C]' : 'text-[#B83B4A]'
                                }`}
                              >
                                {formatRupiah(rev.newSpAmount)}
                              </span>
                            </div>
                          )}
                          {actualChanged && (
                            <div className="flex items-center gap-1 flex-wrap">
                              <span className="line-through text-slate-400">
                                {formatRupiah(rev.oldActualAmount)}
                              </span>
                              <ArrowRight className="w-3 h-3 text-slate-500" />
                              <span className="font-bold text-[#4F4E8C]">
                                {formatRupiah(rev.newActualAmount)}
                              </span>
                            </div>
                          )}
                        </div>
                      )}

                      <div className="text-[#475569]">{rev.reason}</div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Footer CTA */}
        <div className="px-6 py-3.5 border-t border-[#DCE3EC] bg-[#F4F6FA] flex items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-semibold text-[#334155] border border-slate-300 bg-white hover:bg-slate-50 rounded-xl cursor-pointer"
          >
            Tutup
          </button>
          {!readOnly && (
            <button
              type="button"
              onClick={() => onOpenRevise(entry)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-[#2B5B8C] hover:bg-[#234A72] rounded-xl cursor-pointer"
            >
              <PencilLine className="w-4 h-4" />
              {isBph ? 'Edit BPH' : 'Revisi SP'}
            </button>
          )}
        </div>
      </aside>
    </div>
  );
}
