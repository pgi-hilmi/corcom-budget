import { useMemo, useState } from 'react';
import {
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
  type BphLineItem,
  type BudgetEntry,
  type BudgetStatus,
  type FiscalYearSummary,
  RECIPIENT_TYPE_LABELS,
  STATUS_LABELS,
} from '../types/budget';
import {
  buildBphTaxBreakdown,
  formatPphRate,
  formatRupiah,
  formatRupiahCompact,
  formatShortDate,
  getEffectiveBphItems,
  getPanasonicQuarter,
  parseIsoDate,
  type QuarterKey,
} from '../utils/budgetMath';

interface BphViewProps {
  entries: BudgetEntry[];
  bphItems: BphLineItem[];
  summary: FiscalYearSummary;
  readOnly?: boolean;
  onOpenAddBph: () => void;
  onOpenUploadBph: () => void;
  onOpenRevise: (entry: BudgetEntry) => void;
  onOpenHistory: (entry: BudgetEntry) => void;
  onQuickStatusChange: (entry: BudgetEntry, status: BudgetStatus) => void;
  onDelete: (entry: BudgetEntry) => void;
}

export function BphView({
  entries,
  bphItems,
  summary,
  readOnly = false,
  onOpenAddBph,
  onOpenUploadBph,
  onOpenRevise,
  onOpenHistory,
  onQuickStatusChange,
  onDelete,
}: BphViewProps) {
  const [search, setSearch] = useState('');
  const [quarterFilter, setQuarterFilter] = useState<'ALL' | QuarterKey>('ALL');
  const [rateFilter, setRateFilter] = useState<'ALL' | '5' | '2' | '2.5'>('ALL');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const bphTax = useMemo(
    () => buildBphTaxBreakdown(entries, bphItems, summary.fiscalYear, quarterFilter),
    [entries, bphItems, summary.fiscalYear, quarterFilter]
  );

  const bphProcesses = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries
      .filter((e) => e.entryType === 'BPH' && e.fiscalYear === summary.fiscalYear)
      .filter((entry) => {
        if (quarterFilter === 'ALL') return true;
        const { month } = parseIsoDate(entry.transactionDate);
        return `Q${getPanasonicQuarter(month)}` === quarterFilter;
      })
      .map((entry) => {
        const items = getEffectiveBphItems(entry, bphItems);
        return { entry, items };
      })
      .filter(({ items }) =>
        rateFilter === 'ALL'
          ? true
          : items.some((it) => String(it.pphRate) === rateFilter)
      )
      .filter(({ entry, items }) => {
        if (!q) return true;
        return (
          entry.activityName.toLowerCase().includes(q) ||
          entry.eApprovalNumber.toLowerCase().includes(q) ||
          items.some(
            (it) =>
              it.recipientName.toLowerCase().includes(q) ||
              it.productName.toLowerCase().includes(q) ||
              it.npwp.toLowerCase().includes(q) ||
              it.ktp.toLowerCase().includes(q)
          )
        );
      })
      .sort((a, b) => b.entry.transactionDate.localeCompare(a.entry.transactionDate));
  }, [entries, bphItems, summary.fiscalYear, quarterFilter, rateFilter, search]);

  const totals = useMemo(() => {
    return bphProcesses.reduce(
      (acc, { items }) => {
        for (const it of items) {
          if (rateFilter !== 'ALL' && String(it.pphRate) !== rateFilter) continue;
          acc.itemCount += 1;
          acc.qty += it.qty;
          acc.cogs += it.cogs;
          acc.basicPrice += it.basicPrice;
          acc.grossUpPph += it.grossUpPph;
          acc.pph += it.pphAmount;
          acc.ppn += it.ppnAmount;
          acc.totalCost += it.basicPrice + it.pphAmount + it.ppnAmount;
        }
        return acc;
      },
      {
        itemCount: 0,
        qty: 0,
        cogs: 0,
        basicPrice: 0,
        grossUpPph: 0,
        pph: 0,
        ppn: 0,
        totalCost: 0,
      }
    );
  }, [bphProcesses, rateFilter]);

  const quarterCards: {
    key: QuarterKey;
    range: string;
    bg: string;
    activeBorder: string;
    accent: string;
  }[] = [
    { key: 'Q1', range: 'Apr–Jun', bg: 'bg-[#ECFDF5]/80', activeBorder: 'border-[#0D9488] ring-2 ring-[#0D9488]/20', accent: 'text-[#0F766E]' },
    { key: 'Q2', range: 'Jul–Sep', bg: 'bg-[#EFF6FF]/80', activeBorder: 'border-[#2563EB] ring-2 ring-[#2563EB]/20', accent: 'text-[#1D4ED8]' },
    { key: 'Q3', range: 'Okt–Des', bg: 'bg-[#F5F3FF]/80', activeBorder: 'border-[#7C3AED] ring-2 ring-[#7C3AED]/20', accent: 'text-[#6D28D9]' },
    { key: 'Q4', range: 'Jan–Mar', bg: 'bg-[#FFFBEB]/80', activeBorder: 'border-[#D97706] ring-2 ring-[#D97706]/20', accent: 'text-[#B45309]' },
  ];

  return (
    <div className="space-y-3.5">
      {/* Per-Quarter BPH Summary Cards (Click to Filter by Quarter) */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
        {quarterCards.map((qc) => {
          const qData = bphTax.byQuarter[qc.key];
          const active = quarterFilter === qc.key;
          return (
            <button
              key={qc.key}
              type="button"
              onClick={() => setQuarterFilter((prev) => (prev === qc.key ? 'ALL' : qc.key))}
              className={`text-left rounded-xl border p-3.5 transition-all cursor-pointer ${qc.bg} ${
                active ? qc.activeBorder : 'border-[#DCE3EC] hover:border-[#94A3B8]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className={`text-sm font-extrabold ${qc.accent}`}>
                  {qc.key}{' '}
                  <span className="text-xs font-semibold text-[#64748B]">({qc.range})</span>
                </span>
                <span className="text-xs font-bold text-[#475569] tabular-nums">
                  {qData.bphCount} proses
                </span>
              </div>
              <div className="mt-1.5 font-display text-lg font-extrabold text-[#0F172A] tabular-nums">
                {formatRupiahCompact(qData.totalBasic)}
              </div>
              <div className="mt-1 flex items-center justify-between gap-2 text-xs tabular-nums">
                <span className="font-bold text-[#B45309]">
                  PPh {formatRupiahCompact(qData.totalPph)}
                </span>
                <span className="text-[#475569]">
                  PPN {formatRupiahCompact(qData.totalPpn)}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Compact PPh Rate Summary Filter Strip (Dynamically Synced to Quarter / Yearly) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {bphTax.pphBreakdown.map((row) => {
          const active = rateFilter === String(row.rate);
          return (
            <button
              key={row.rate}
              type="button"
              onClick={() =>
                setRateFilter((prev) =>
                  prev === String(row.rate) ? 'ALL' : (String(row.rate) as '5' | '2' | '2.5')
                )
              }
              className={`text-left bg-white border rounded-xl p-3 transition-colors cursor-pointer ${
                active
                  ? 'border-[#D97706] bg-[#FFFBEB] ring-1 ring-[#D97706]/25'
                  : 'border-[#DCE3EC] hover:border-[#FDE68A]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-[#B45309]">
                  {row.label} · {quarterFilter === 'ALL' ? `FY${summary.fiscalYear}` : quarterFilter}
                </span>
                <span className="text-xs font-semibold text-[#64748B] tabular-nums">
                  {row.entryCount} item
                </span>
              </div>
              <div className="text-[13.5px] font-bold text-[#0F172A] mt-0.5">{row.description}</div>
              <div className="mt-1.5 flex items-center justify-between text-xs tabular-nums">
                <span className="text-[#475569]">Basic {formatRupiahCompact(row.netAmount)}</span>
                <span className="font-bold text-[#B45309]">PPh {formatRupiahCompact(row.pphAmount)}</span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Compact Toolbar — Zero Dropdowns */}
      <div className="bg-white border border-[#DCE3EC] rounded-xl p-2.5 flex flex-wrap items-center gap-2">
        {/* Quarter Filter Buttons */}
        <div
          className="inline-flex items-center p-0.5 bg-[#F1F5F9] rounded-lg shrink-0"
          role="group"
          aria-label="Filter Quarter BPH"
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
                className={`px-2.5 py-1 text-xs font-bold rounded-md cursor-pointer whitespace-nowrap transition-colors ${
                  active ? `${activeCls} shadow-xs` : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                {q === 'ALL' ? 'Semua FY' : q}
              </button>
            );
          })}
        </div>

        {/* PPh Rate Buttons */}
        <div
          className="inline-flex items-center p-0.5 bg-[#F1F5F9] rounded-lg shrink-0"
          role="group"
          aria-label="Filter tarif PPh"
        >
          {(
            [
              { id: 'ALL', label: 'Semua PPh' },
              { id: '5', label: '5%' },
              { id: '2', label: '2%' },
              { id: '2.5', label: '2,5%' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setRateFilter(opt.id)}
              className={`px-2.5 py-1 text-xs font-bold rounded-md cursor-pointer whitespace-nowrap ${
                rateFilter === opt.id
                  ? 'bg-white text-[#B45309] shadow-xs'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari event BPH, penerima, KTP/NPWP, atau produk..."
            aria-label="Cari transaksi BPH"
            className="w-full h-8 pl-8 pr-3 text-xs bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A] focus:outline-none focus:border-[#D97706]"
          />
        </div>

        {!readOnly && (
          <div className="flex items-center gap-1.5 shrink-0 ml-auto">
            <button
              type="button"
              onClick={onOpenUploadBph}
              className="inline-flex items-center gap-1.5 h-8 px-2.5 text-xs font-bold text-[#B45309] bg-[#FFFBEB] border border-[#FDE68A] hover:bg-[#FEF3C7] rounded-lg cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              Excel BPH
            </button>
            <button
              type="button"
              onClick={onOpenAddBph}
              className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-bold text-white bg-[#D97706] hover:bg-[#B45309] rounded-lg cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Tambah BPH
            </button>
          </div>
        )}
      </div>

      {/* Multi-Item BPH Process List (Click Row to Expand Recipients & Products) */}
      <section className="bg-white border border-[#DCE3EC] rounded-xl overflow-hidden">
        {bphProcesses.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#64748B]">
            Belum ada proses BPH pada filter ini.
          </div>
        ) : (
          <div className="divide-y divide-[#E6ECF3]">
            {bphProcesses.map(({ entry, items }) => {
              const { month } = parseIsoDate(entry.transactionDate);
              const q = `Q${getPanasonicQuarter(month)}`;
              const visibleItems =
                rateFilter === 'ALL'
                  ? items
                  : items.filter((it) => String(it.pphRate) === rateFilter);
              const totalQty = visibleItems.reduce((s, it) => s + it.qty, 0);
              const totalBasic = visibleItems.reduce((s, it) => s + it.basicPrice, 0);
              const totalPph = visibleItems.reduce((s, it) => s + it.pphAmount, 0);
              const totalPpn = visibleItems.reduce((s, it) => s + it.ppnAmount, 0);
              const totalCost = totalBasic + totalPph + totalPpn;
              const distinctRates = Array.from(new Set(visibleItems.map((it) => it.pphRate)));
              const expanded = expandedIds.has(entry.id);
              const confirming = confirmDeleteId === entry.id;

              return (
                <div key={entry.id}>
                  {/* Process Summary Row */}
                  <div className="px-4 py-3 hover:bg-[#FEF4E8]/30 transition-colors flex flex-col xl:flex-row xl:items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => toggleExpand(entry.id)}
                      aria-expanded={expanded}
                      className="flex-1 min-w-0 flex items-start gap-2 text-left cursor-pointer"
                    >
                      <span className="mt-0.5 text-[#9A5B1E] shrink-0">
                        {expanded ? (
                          <ChevronDown className="w-4 h-4" />
                        ) : (
                          <ChevronRight className="w-4 h-4" />
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-[#64748B] tabular-nums">
                          <span className="font-bold text-[#9A5B1E]">{q}</span>
                          <span>·</span>
                          <span>{formatShortDate(entry.transactionDate)}</span>
                          {entry.eApprovalNumber && (
                            <>
                              <span>·</span>
                              <span className="font-mono text-[#475569]">{entry.eApprovalNumber}</span>
                            </>
                          )}
                          <span>·</span>
                          <span className="font-semibold text-[#334155]">
                            {visibleItems.length} penerima · {totalQty} unit
                          </span>
                          <span>·</span>
                          <span className="font-semibold text-[#9A5B1E]">
                            PPh {distinctRates.map((r) => formatPphRate(r)).join(', ')}
                          </span>
                        </div>
                        <div className="mt-0.5 font-bold text-[13.5px] text-[#172033] truncate">
                          {entry.activityName}
                        </div>
                      </div>
                    </button>

                    {/* Totals + Actions */}
                    <div className="flex flex-wrap items-center justify-between xl:justify-end gap-4 pl-6 xl:pl-0 shrink-0">
                      <div className="grid grid-cols-3 gap-4 text-xs tabular-nums text-right">
                        <div>
                          <div className="text-[10px] text-[#64748B]">Basic</div>
                          <div className="font-bold text-[#172033]">
                            {formatRupiahCompact(totalBasic)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[#9A5B1E]">PPh</div>
                          <div className="font-bold text-[#9A5B1E]">
                            {formatRupiahCompact(totalPph)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[#1F6E5C]">Total (+PPN)</div>
                          <div className="font-bold text-[#1F6E5C]">
                            {formatRupiahCompact(totalCost)}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1">
                        {readOnly ? (
                          <span className="h-7 inline-flex items-center px-2 text-[11px] font-semibold text-[#475569] bg-[#F8FAFC] border border-[#E2E8F0] rounded-md whitespace-nowrap">
                            {STATUS_LABELS[entry.status]}
                          </span>
                        ) : (
                          <>
                            <select
                              aria-label={`Status BPH ${entry.activityName}`}
                              value={entry.status}
                              onChange={(e) =>
                                onQuickStatusChange(entry, e.target.value as BudgetStatus)
                              }
                              className="h-7 text-[11px] font-medium border border-[#CBD5E1] rounded-md px-1.5 bg-white cursor-pointer"
                            >
                              {(Object.keys(STATUS_LABELS) as BudgetStatus[]).map((st) => (
                                <option key={st} value={st}>
                                  {STATUS_LABELS[st]}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              onClick={() => onOpenRevise(entry)}
                              aria-label={`Edit BPH ${entry.activityName}`}
                              className="inline-flex items-center gap-1 h-7 px-2 text-[11px] font-semibold text-[#9A5B1E] bg-[#FEF4E8] border border-[#F0D2AE] hover:bg-[#FCE8D0] rounded-md cursor-pointer"
                            >
                              <PencilLine className="w-3 h-3" />
                              Edit
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => onOpenHistory(entry)}
                          aria-label={`Riwayat BPH ${entry.activityName}`}
                          className="h-7 w-7 inline-flex items-center justify-center text-[#334155] border border-[#CBD5E1] hover:bg-slate-50 rounded-md cursor-pointer"
                        >
                          <History className="w-3.5 h-3.5" />
                        </button>
                        {!readOnly &&
                          (confirming ? (
                            <button
                              type="button"
                              onClick={() => {
                                onDelete(entry);
                                setConfirmDeleteId(null);
                              }}
                              className="h-7 px-2 text-[11px] font-semibold text-white bg-[#B83B4A] rounded-md cursor-pointer"
                            >
                              Ya
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(entry.id)}
                              aria-label={`Hapus BPH ${entry.activityName}`}
                              className="h-7 w-7 inline-flex items-center justify-center text-[#64748B] hover:text-[#B83B4A] rounded-md cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          ))}
                      </div>
                    </div>
                  </div>

                  {/* Expanded Multi-Recipient / Multi-Product Sub-Table */}
                  {expanded && (
                    <div className="bg-[#FAFBFD] border-t border-[#E8EDF4] overflow-x-auto">
                      <table className="w-full text-xs border-collapse">
                        <thead>
                          <tr className="bg-[#F4F6FA] border-b border-[#DCE3EC] text-[10.5px] font-bold uppercase tracking-wider text-[#64748B]">
                            <th className="py-2 px-4 text-left">Penerima &amp; Identitas</th>
                            <th className="py-2 px-3 text-left">Produk / Qty</th>
                            <th className="py-2 px-3 text-right whitespace-nowrap">COGS / Basic</th>
                            <th className="py-2 px-3 text-right whitespace-nowrap">Tarif &amp; Gross Up</th>
                            <th className="py-2 px-3 text-right whitespace-nowrap">PPh</th>
                            <th className="py-2 px-4 text-right whitespace-nowrap">PPN 11%</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E8EDF4]">
                          {visibleItems.map((item) => (
                            <tr key={item.id} className="bg-white align-top">
                              <td className="py-2 px-4 max-w-[260px]">
                                <div className="font-semibold text-[#172033]">
                                  {item.recipientName || '—'}
                                </div>
                                <div className="text-[11px] text-[#9A5B1E] font-medium">
                                  {RECIPIENT_TYPE_LABELS[item.recipientType]}
                                </div>
                                {(item.npwp || item.ktp) && (
                                  <div className="font-mono text-[10.5px] text-[#475569] mt-0.5">
                                    {item.npwp ? `NPWP: ${item.npwp}` : ''}
                                    {item.npwp && item.ktp ? ' · ' : ''}
                                    {item.ktp ? `KTP: ${item.ktp}` : ''}
                                  </div>
                                )}
                                {item.address && (
                                  <div className="text-[11px] text-[#64748B] truncate" title={item.address}>
                                    {item.address}
                                  </div>
                                )}
                              </td>
                              <td className="py-2 px-3">
                                <div className="font-semibold text-[#172033]">
                                  {item.productName || '—'}
                                </div>
                                <div className="text-[#64748B] tabular-nums mt-0.5">
                                  {item.qty} unit
                                </div>
                              </td>
                              <td className="py-2 px-3 text-right tabular-nums whitespace-nowrap">
                                <div className="text-[#64748B]">{formatRupiah(item.cogs)}</div>
                                <div className="font-semibold text-[#172033]">
                                  {formatRupiah(item.basicPrice)}
                                </div>
                              </td>
                              <td className="py-2 px-3 text-right tabular-nums whitespace-nowrap">
                                <div className="text-[#9A5B1E] font-bold">
                                  {formatPphRate(item.pphRate)}
                                </div>
                                <div className="text-[#475569]">
                                  {formatRupiah(item.grossUpPph)}
                                </div>
                              </td>
                              <td className="py-2 px-3 text-right font-bold text-[#9A5B1E] tabular-nums whitespace-nowrap">
                                {formatRupiah(item.pphAmount)}
                              </td>
                              <td className="py-2 px-4 text-right text-[#334155] tabular-nums whitespace-nowrap">
                                {formatRupiah(item.ppnAmount)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })}

            {/* Compact Footer Total */}
            <div className="px-4 py-2.5 bg-[#F1F6FC] flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-[#172033]">
              <span>
                Total: {bphProcesses.length} proses BPH · {totals.itemCount} item · {totals.qty} unit
              </span>
              <div className="flex flex-wrap items-center gap-4 tabular-nums">
                <span>Basic {formatRupiah(totals.basicPrice)}</span>
                <span className="text-[#9A5B1E]">PPh {formatRupiah(totals.pph)}</span>
                <span>PPN {formatRupiah(totals.ppn)}</span>
                <span className="text-[#1F6E5C]">Total {formatRupiah(totals.totalCost)}</span>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
