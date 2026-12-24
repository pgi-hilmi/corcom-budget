import { useEffect } from 'react';
import { ArrowRightLeft, X } from 'lucide-react';
import {
  type BphLineItem,
  type BudgetEntry,
  type QuotationItem,
  type SummaryDrilldownPayload,
  STATUS_LABELS,
} from '../types/budget';
import {
  formatDateRangeShort,
  formatRupiah,
  formatShortDate,
  getEffectiveBphItems,
  getPanasonicQuarter,
  getSpActualAmount,
  parseIsoDate,
  resolveSpEffectiveQuarter,
} from '../utils/budgetMath';

interface SummaryDetailDrawerProps {
  drilldown: SummaryDrilldownPayload;
  entries: BudgetEntry[];
  bphItems?: BphLineItem[];
  quotations: QuotationItem[];
  fiscalYear: number;
  readOnly?: boolean;
  onClose: () => void;
  onOpenSpHistory: (sp: BudgetEntry) => void;
  onOpenReviseQuotation: (item: QuotationItem, sp: BudgetEntry) => void;
}

export function SummaryDetailDrawer({
  drilldown,
  entries,
  bphItems: allBphLineItems = [],
  quotations,
  fiscalYear,
  readOnly = false,
  onClose,
  onOpenSpHistory,
  onOpenReviseQuotation,
}: SummaryDetailDrawerProps) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const spMap = new Map(
    entries.filter((e) => e.entryType === 'STANDARD').map((e) => [e.id, e])
  );

  const matchesDateOrQuarter = (dateStr: string, effectiveQuarterLabel?: string) => {
    if (drilldown.monthFilter) {
      return dateStr.startsWith(drilldown.monthFilter);
    }
    if (drilldown.quarterFilter) {
      if (effectiveQuarterLabel) return effectiveQuarterLabel === drilldown.quarterFilter;
      const { month } = parseIsoDate(dateStr);
      return `Q${getPanasonicQuarter(month)}` === drilldown.quarterFilter;
    }
    return true;
  };

  const scope = drilldown.scope ?? 'ALL';

  const includeSp = scope === 'ALL' || scope === 'SP';
  const includeSpareSp = scope === 'SPARE_SP';
  const includeActual = scope === 'ALL' || scope === 'ACTUAL' || scope === 'ACTUAL_WITH_BPH';
  const includeBph = scope === 'ALL' || scope === 'ACTUAL_WITH_BPH' || scope === 'BPH';

  const spItems =
    includeSp || includeSpareSp
      ? entries
          .filter((e) => e.entryType === 'STANDARD' && e.fiscalYear === fiscalYear)
          .filter((e) =>
            matchesDateOrQuarter(e.transactionDate, resolveSpEffectiveQuarter(e).quarterLabel)
          )
          .sort((a, b) => a.transactionDate.localeCompare(b.transactionDate))
      : [];

  const qtnItems = includeActual
    ? quotations
        .filter((q) => {
          const parent = spMap.get(q.spId);
          return (parent ? parent.fiscalYear : q.fiscalYear) === fiscalYear;
        })
        .filter((q) => {
          const parent = spMap.get(q.spId);
          const effQ = parent ? resolveSpEffectiveQuarter(parent).quarterLabel : undefined;
          return matchesDateOrQuarter(parent ? parent.transactionDate : q.transactionDate, effQ);
        })
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    : [];

  const bphItems = includeBph
    ? entries
        .filter((e) => e.entryType === 'BPH' && e.fiscalYear === fiscalYear)
        .filter((e) => matchesDateOrQuarter(e.transactionDate))
        .sort((a, b) => a.transactionDate.localeCompare(b.transactionDate))
    : [];

  const sumSp = spItems.reduce((s, e) => s + e.spAmount, 0);
  const sumSpareSp = spItems.reduce((s, e) => s + (e.spAmount - getSpActualAmount(e, quotations)), 0);
  const sumActual = qtnItems.reduce((s, q) => s + q.amount, 0);
  const sumBph = bphItems.reduce((s, b) => s + (b.basicPrice ?? b.eApprovalAmount), 0);
  const sumPph = bphItems.reduce((s, b) => s + b.pphAmount, 0);
  const sumPpn = bphItems.reduce((s, b) => s + (b.ppnAmount ?? 0), 0);

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby="summary-detail-title"
    >
      <div
        className="fixed inset-0 bg-[#172033]/35 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside className="relative z-10 w-full max-w-2xl bg-white h-full border-l border-[#DCE3EC] shadow-2xl flex flex-col">
        {/* Header */}
        <div className="px-6 py-5 border-b border-[#DCE3EC] bg-[#F4F6FA] flex items-start justify-between gap-4 shrink-0">
          <div>
            <h2 id="summary-detail-title" className="text-lg font-bold text-[#172033]">
              {drilldown.title}
            </h2>
            <p className="text-sm text-[#475569] mt-0.5">{drilldown.subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup rincian ringkasan"
            className="p-2 text-[#475569] hover:text-[#172033] hover:bg-slate-200/70 rounded-lg cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Dynamic Totals Bar strictly matching active scope */}
        <div className="px-6 py-3.5 bg-[#FCFDFE] border-b border-[#DCE3EC] flex flex-wrap items-center gap-6 text-sm font-mono tabular-nums shrink-0">
          {includeSp && (
            <div>
              <div className="font-sans text-xs font-medium text-[#475569]">
                Total SP ({spItems.length})
              </div>
              <div className="font-bold text-[#1D4ED8] mt-0.5">{formatRupiah(sumSp)}</div>
            </div>
          )}
          {includeSpareSp && (
            <div>
              <div className="font-sans text-xs font-medium text-[#475569]">
                Total Sisa SP ({spItems.length} SP)
              </div>
              <div
                className={`font-bold mt-0.5 ${
                  sumSpareSp < 0 ? 'text-[#E11D48]' : 'text-[#0F766E]'
                }`}
              >
                {formatRupiah(sumSpareSp)}
              </div>
            </div>
          )}
          {includeActual && (
            <div>
              <div className="font-sans text-xs font-medium text-[#475569]">
                Total Aktual SP ({qtnItems.length})
              </div>
              <div className="font-bold text-[#6D28D9] mt-0.5">{formatRupiah(sumActual)}</div>
            </div>
          )}
          {includeBph && (
            <>
              <div>
                <div className="font-sans text-xs font-medium text-[#475569]">
                  BPH Basic ({bphItems.length})
                </div>
                <div className="font-bold text-[#B45309] mt-0.5">{formatRupiah(sumBph)}</div>
              </div>
              <div>
                <div className="font-sans text-xs font-medium text-[#475569]">PPh</div>
                <div className="font-bold text-[#92400E] mt-0.5">{formatRupiah(sumPph)}</div>
              </div>
              <div>
                <div className="font-sans text-xs font-medium text-[#475569]">PPN 11%</div>
                <div className="font-bold text-[#475569] mt-0.5">{formatRupiah(sumPpn)}</div>
              </div>
            </>
          )}
          {includeActual && includeBph && (
            <div className="ml-auto">
              <div className="font-sans text-xs font-medium text-[#475569]">
                Total (Actual + BPH)
              </div>
              <div className="font-bold text-[#172033] mt-0.5">
                {formatRupiah(sumActual + sumBph)}
              </div>
            </div>
          )}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {includeSp && spItems.length > 0 && (
            <section className="space-y-2.5">
              <h3 className="text-base font-bold text-[#1D4ED8]">
                Daftar SP Budget ({spItems.length})
              </h3>
              <div className="divide-y divide-[#E2E8F0] border border-[#BFDBFE] rounded-xl overflow-hidden">
                {spItems.map((sp) => {
                  const act = getSpActualAmount(sp, quotations);
                  const qInfo = resolveSpEffectiveQuarter(sp);
                  return (
                    <button
                      key={sp.id}
                      type="button"
                      onClick={() => onOpenSpHistory(sp)}
                      className="w-full p-4 text-left bg-white hover:bg-[#EFF6FF]/60 flex items-start justify-between gap-3 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="font-mono text-xs text-[#1D4ED8] font-semibold">
                          {sp.spNumber || 'SP'} · {qInfo.quarterLabel} · Tgl SP:{' '}
                          {formatShortDate(sp.transactionDate)}
                        </div>
                        <div className="text-[15px] font-bold text-[#172033] mt-0.5">
                          {sp.activityName}
                        </div>
                        <div className="text-sm text-[#475569] mt-0.5">
                          Period: {formatDateRangeShort(sp.budgetPeriodStart, sp.budgetPeriodEnd)} ·{' '}
                          {STATUS_LABELS[sp.status]}
                        </div>
                        {qInfo.quarterNote && (
                          <div className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-[#9A5B1E] bg-[#FEF4E8] border border-[#F0D2AE] rounded-md px-2 py-0.5">
                            <ArrowRightLeft className="w-3 h-3 shrink-0" />
                            {qInfo.quarterNote}
                          </div>
                        )}
                      </div>
                      <div className="text-right font-mono text-sm tabular-nums shrink-0">
                        <div className="font-bold text-[#172033]">{formatRupiah(sp.spAmount)}</div>
                        {scope === 'ALL' && (
                          <div className="text-xs text-[#6D28D9] mt-0.5">
                            Actual: {formatRupiah(act)}
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {includeSpareSp && spItems.length > 0 && (
            <section className="space-y-2.5">
              <h3 className="text-base font-bold text-[#0F766E]">
                Rincian Sisa SP per Activity ({spItems.length})
              </h3>
              <div className="divide-y divide-[#E2E8F0] border border-[#99F6E4] rounded-xl overflow-hidden">
                {spItems.map((sp) => {
                  const act = getSpActualAmount(sp, quotations);
                  const spare = sp.spAmount - act;
                  const qInfo = resolveSpEffectiveQuarter(sp);
                  return (
                    <button
                      key={sp.id}
                      type="button"
                      onClick={() => onOpenSpHistory(sp)}
                      className="w-full p-4 text-left bg-white hover:bg-[#ECFDF5]/60 flex items-start justify-between gap-3 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="font-mono text-xs text-[#0F766E] font-semibold">
                          {sp.spNumber || 'SP'} · {qInfo.quarterLabel} · Tgl SP:{' '}
                          {formatShortDate(sp.transactionDate)}
                        </div>
                        <div className="text-[15px] font-bold text-[#172033] mt-0.5">
                          {sp.activityName}
                        </div>
                        <div className="text-xs text-[#475569] mt-1 font-mono tabular-nums">
                          SP {formatRupiah(sp.spAmount)} − Aktual {formatRupiah(act)}
                        </div>
                      </div>
                      <div className="text-right font-mono tabular-nums shrink-0">
                        <div className="text-[11px] font-sans font-bold uppercase text-[#64748B]">
                          {spare < 0 ? 'Over SP' : 'Sisa SP'}
                        </div>
                        <div
                          className={`text-sm font-extrabold mt-0.5 ${
                            spare < 0 ? 'text-[#E11D48]' : 'text-[#0F766E]'
                          }`}
                        >
                          {formatRupiah(spare)}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {qtnItems.length > 0 && (
            <section className="space-y-2.5">
              <h3 className="text-base font-bold text-[#4F4E8C]">
                Rincian Actual dari SP — Quotation / PO / E-Approval ({qtnItems.length})
              </h3>
              <div className="divide-y divide-[#E2E8F0] border border-[#D0CFE9] rounded-xl overflow-hidden">
                {qtnItems.map((item) => {
                  const parentSp = spMap.get(item.spId);
                  return (
                    <div
                      key={item.id}
                      className="p-4 bg-white flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-xs text-[#4F4E8C] font-mono font-semibold">
                          {parentSp?.spNumber || 'SP'} — {parentSp?.activityName || 'Induk'}
                        </div>
                        <div className="text-[15px] font-bold text-[#172033] mt-0.5">
                          {item.activityName}
                        </div>
                        <div className="text-sm text-[#475569] mt-0.5">
                          Vendor: {item.vendor || '—'} · {STATUS_LABELS[item.status]}
                        </div>
                      </div>
                      <div className="text-right shrink-0 space-y-1">
                        <div className="font-mono text-sm font-bold text-[#4F4E8C] tabular-nums">
                          {formatRupiah(item.amount)}
                        </div>
                        {!readOnly && parentSp && (
                          <button
                            type="button"
                            onClick={() => onOpenReviseQuotation(item, parentSp)}
                            className="text-sm font-semibold text-[#4F4E8C] hover:underline cursor-pointer"
                          >
                            Revisi
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {bphItems.length > 0 && (
            <section className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-bold text-[#9A5B1E]">
                  Section Khusus BPH / Sponsor Produk ({bphItems.length})
                </h3>
                <span className="font-mono text-xs font-semibold text-[#9A5B1E]">
                  PPh {formatRupiah(sumPph)} · PPN {formatRupiah(sumPpn)}
                </span>
              </div>
              <div className="divide-y divide-[#E2E8F0] border border-[#F0D2AE] rounded-xl overflow-hidden">
                {bphItems.map((bph) => {
                  const childLines = getEffectiveBphItems(bph, allBphLineItems);
                  const basicPrice = bph.basicPrice ?? bph.eApprovalAmount;
                  const ppn = bph.ppnAmount ?? 0;
                  const totalQty = childLines.reduce((s, it) => s + it.qty, 0);
                  return (
                    <button
                      key={bph.id}
                      type="button"
                      onClick={() => onOpenSpHistory(bph)}
                      className="w-full p-4 text-left bg-white hover:bg-[#FEF4E8]/55 flex items-start justify-between gap-3 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="font-mono text-xs text-[#9A5B1E] font-semibold">
                          BPH · {bph.eApprovalNumber || 'E-Approval'} ·{' '}
                          {formatShortDate(bph.transactionDate)}
                        </div>
                        <div className="text-[15px] font-bold text-[#172033] mt-0.5">
                          {bph.activityName}
                        </div>
                        <div className="text-xs text-[#475569] mt-0.5">
                          {childLines.length} penerima · {totalQty} unit
                        </div>
                      </div>
                      <div className="text-right font-mono text-xs tabular-nums shrink-0 space-y-0.5">
                        <div className="text-sm font-bold text-[#172033]">
                          {formatRupiah(basicPrice)}
                        </div>
                        <div className="text-[#9A5B1E]">PPh: {formatRupiah(bph.pphAmount)}</div>
                        <div className="text-[#475569]">PPN: {formatRupiah(ppn)}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {spItems.length === 0 && qtnItems.length === 0 && bphItems.length === 0 && (
            <div className="py-12 text-center text-base text-[#475569]">
              Belum ada rincian transaksi pada periode ini.
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-[#DCE3EC] bg-[#FCFDFE] flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 text-[15px] font-semibold text-[#334155] border border-[#CBD5E1] bg-white hover:bg-slate-50 rounded-xl cursor-pointer"
          >
            Tutup Detail
          </button>
        </div>
      </aside>
    </div>
  );
}
