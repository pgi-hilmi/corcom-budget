import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowDownRight,
  ArrowRightLeft,
  ArrowUpRight,
  X,
} from 'lucide-react';
import {
  FIELD_LIMITS,
  STATUS_LABELS,
  type BphLineItem,
  type BudgetEntry,
  type BudgetRevisionInput,
  type BudgetSource,
  type BudgetStatus,
} from '../types/budget';
import {
  buildTopUpPeriodLockNote,
  formatMonthYearShort,
  formatRupiah,
  getEffectiveBphItems,
  normalizeSourceCategory,
  parseRupiahInput,
  resolveSpEffectiveQuarter,
} from '../utils/budgetMath';
import {
  BphItemsEditor,
  createEmptyBphItemDraft,
  draftsToBphLineItemInputs,
  type BphItemDraft,
} from './BphItemsEditor';

interface RevisionModalProps {
  entry: BudgetEntry;
  budgetSources?: BudgetSource[];
  bphItems?: BphLineItem[];
  hasChildQuotations?: boolean;
  defaultChangedBy: string;
  onClose: () => void;
  onSubmit: (input: BudgetRevisionInput) => Promise<void> | void;
}

export function RevisionModal({
  entry,
  budgetSources = [],
  bphItems = [],
  hasChildQuotations = false,
  defaultChangedBy,
  onClose,
  onSubmit,
}: RevisionModalProps) {
  const isBph = entry.entryType === 'BPH';
  const fySources = budgetSources
    .filter((s) => s.fiscalYear === entry.fiscalYear)
    .sort((a, b) => a.quarter - b.quarter || a.code.localeCompare(b.code));

  const [budgetSourceId, setBudgetSourceId] = useState(entry.budgetSourceId ?? '');
  const [activityName, setActivityName] = useState(entry.activityName);
  const [transactionDate, setTransactionDate] = useState(entry.transactionDate);
  const [budgetPeriodStart, setBudgetPeriodStart] = useState(
    entry.budgetPeriodStart || entry.transactionDate
  );
  const [budgetPeriodEnd, setBudgetPeriodEnd] = useState(
    entry.budgetPeriodEnd || entry.transactionDate
  );
  const [spNumber, setSpNumber] = useState(entry.spNumber);

  // SP Top Up / Top Down
  const [spAdjustMode, setSpAdjustMode] = useState<'NONE' | 'TOP_UP' | 'TOP_DOWN'>('NONE');
  const [spAdjustRaw, setSpAdjustRaw] = useState('');

  const [quotationNumber, setQuotationNumber] = useState(entry.quotationNumber);
  const [poNumber, setPoNumber] = useState(entry.poNumber);
  const [eApprovalNumber, setEApprovalNumber] = useState(entry.eApprovalNumber);
  const [actualRaw, setActualRaw] = useState(
    entry.eApprovalAmount > 0 ? String(entry.eApprovalAmount) : ''
  );

  // Multi-item BPH repeater pre-populated from effective line items
  const [bphDrafts, setBphDrafts] = useState<BphItemDraft[]>(() => {
    if (!isBph) return [createEmptyBphItemDraft()];
    const existing = getEffectiveBphItems(entry, bphItems);
    if (existing.length === 0) return [createEmptyBphItemDraft()];
    return existing.map((it) => ({
      id: it.id.endsWith('-legacy') ? undefined : it.id,
      recipientType: it.recipientType,
      recipientName: it.recipientName,
      npwp: it.npwp,
      ktp: it.ktp,
      address: it.address,
      productName: it.productName,
      qtyRaw: String(it.qty || 1),
      cogsRaw: it.cogs > 0 ? String(it.cogs) : '',
      basicPriceRaw: it.basicPrice > 0 ? String(it.basicPrice) : '',
      pphRate: it.pphRate,
    }));
  });

  const [status, setStatus] = useState<BudgetStatus>(entry.status);
  const [notes, setNotes] = useState(entry.notes);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const adjustMagnitude = parseRupiahInput(spAdjustRaw);
  const spDelta =
    spAdjustMode === 'TOP_UP'
      ? adjustMagnitude
      : spAdjustMode === 'TOP_DOWN'
        ? -adjustMagnitude
        : 0;
  const newSpAmount = isBph ? 0 : Math.max(0, entry.spAmount + spDelta);
  const newActual = !isBph && hasChildQuotations ? entry.eApprovalAmount : parseRupiahInput(actualRaw);

  const isTopUpOrTopDown = !isBph && spDelta !== 0;
  const effectivePreviewDate = isTopUpOrTopDown ? entry.transactionDate : transactionDate;
  const topUpLockPreviewNote = isTopUpOrTopDown
    ? buildTopUpPeriodLockNote({
        originalDate: entry.transactionDate,
        incomingDate: transactionDate,
        delta: spDelta,
      })
    : '';

  let quarterMoveNote = '';
  if (!isBph && activityName.trim() && /^\d{4}-\d{2}-\d{2}$/.test(effectivePreviewDate)) {
    try {
      const qInfo = resolveSpEffectiveQuarter({
        activityName,
        transactionDate: effectivePreviewDate,
      });
      if (qInfo.wasMovedByTitle) quarterMoveNote = qInfo.quarterNote;
    } catch {
      // ignore invalid date preview
    }
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');

    if (!activityName.trim()) {
      setError('Nama activity wajib diisi.');
      return;
    }
    if (!isBph && budgetPeriodEnd < budgetPeriodStart) {
      setError('Budget Period akhir tidak boleh sebelum tanggal mulai.');
      return;
    }
    if (!reason.trim()) {
      setError('Alasan perubahan wajib diisi.');
      return;
    }

    const parsedBphItems = isBph ? draftsToBphLineItemInputs(bphDrafts) : [];
    if (isBph) {
      if (parsedBphItems.length === 0) {
        setError('Minimal 1 penerima & produk BPH.');
        return;
      }
      const badIdx = parsedBphItems.findIndex(
        (it) => !it.recipientName || it.basicPrice <= 0
      );
      if (badIdx >= 0) {
        setError(`Item #${badIdx + 1}: isi Nama Penerima dan Basic Price > Rp 0.`);
        return;
      }
    }

    const pickedSource = fySources.find((s) => s.id === budgetSourceId);
    const firstBph = parsedBphItems[0];

    setSubmitting(true);
    try {
      await onSubmit({
        budgetSourceId: !isBph ? (pickedSource?.id ?? budgetSourceId) : undefined,
        sourceCategory: !isBph ? (pickedSource?.sourceCategory ?? entry.sourceCategory) : undefined,
        activityName,
        category: isBph ? entry.category || 'Sponsor Produk BPH' : 'SP',
        vendor: isBph ? (firstBph?.recipientName ?? entry.vendor) : entry.vendor || 'Multi Vendor',
        transactionDate,
        budgetPeriodStart,
        budgetPeriodEnd,
        spNumber,
        spAmount: newSpAmount,
        quotationNumber,
        poNumber,
        eApprovalNumber,
        actualAmount: isBph
          ? parsedBphItems.reduce((s, it) => s + it.basicPrice, 0)
          : newActual,
        pphRate: firstBph?.pphRate ?? 5,
        cogs: isBph ? parsedBphItems.reduce((s, it) => s + it.cogs, 0) : undefined,
        basicPrice: isBph ? parsedBphItems.reduce((s, it) => s + it.basicPrice, 0) : undefined,
        recipientType: firstBph?.recipientType,
        recipientName: firstBph?.recipientName,
        npwp: firstBph?.npwp,
        ktp: firstBph?.ktp,
        address: firstBph?.address,
        productName: firstBph?.productName,
        qty: isBph ? parsedBphItems.reduce((s, it) => s + it.qty, 0) : undefined,
        bphItems: isBph ? parsedBphItems : undefined,
        status,
        notes,
        reason,
        changedBy: defaultChangedBy,
        source: 'MANUAL',
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan perubahan.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#172033]/35 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="revision-modal-title"
    >
      <div className="bg-white border border-[#DCE3EC] rounded-2xl w-full max-w-3xl shadow-xl my-auto max-h-[92vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-[#DCE3EC] bg-[#F4F6FA] flex items-center justify-between shrink-0">
          <div>
            <h2 id="revision-modal-title" className="text-lg font-bold text-[#172033]">
              {isBph ? 'Edit / Revisi Proses BPH' : 'Revisi / Top Up / Top Down SP'}
            </h2>
            <div className="text-xs font-mono text-[#64748B] mt-0.5">
              Revisi v{entry.revisionCount + 1}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup form revisi"
            className="p-2 text-[#475569] hover:text-[#172033] hover:bg-slate-200/70 rounded-lg cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto px-6 pt-4 pb-0 space-y-3.5">
          {!isBph && (
            <div className="rounded-xl border border-[#C2D5EA] bg-[#EBF2F9]/60 p-4 space-y-3">
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSpAdjustMode('NONE');
                    setSpAdjustRaw('');
                  }}
                  className={`py-2 px-3 text-xs font-bold rounded-lg border-2 cursor-pointer ${
                    spAdjustMode === 'NONE'
                      ? 'border-[#2B5B8C] bg-white text-[#172033]'
                      : 'border-[#DCE3EC] bg-white/60 text-[#475569]'
                  }`}
                >
                  Tetap
                </button>
                <button
                  type="button"
                  onClick={() => setSpAdjustMode('TOP_UP')}
                  className={`inline-flex items-center justify-center gap-1 py-2 px-3 text-xs font-bold rounded-lg border-2 cursor-pointer ${
                    spAdjustMode === 'TOP_UP'
                      ? 'border-[#1F6E5C] bg-[#EAF6F2] text-[#1F6E5C]'
                      : 'border-[#DCE3EC] bg-white/60 text-[#475569]'
                  }`}
                >
                  <ArrowUpRight className="w-3.5 h-3.5" />
                  Top Up (+)
                </button>
                <button
                  type="button"
                  onClick={() => setSpAdjustMode('TOP_DOWN')}
                  className={`inline-flex items-center justify-center gap-1 py-2 px-3 text-xs font-bold rounded-lg border-2 cursor-pointer ${
                    spAdjustMode === 'TOP_DOWN'
                      ? 'border-[#B83B4A] bg-[#FDEEEF] text-[#B83B4A]'
                      : 'border-[#DCE3EC] bg-white/60 text-[#475569]'
                  }`}
                >
                  <ArrowDownRight className="w-3.5 h-3.5" />
                  Top Down (−)
                </button>
              </div>

              {spAdjustMode !== 'NONE' && (
                <input
                  id="rev-sp-delta"
                  type="text"
                  inputMode="numeric"
                  value={spAdjustRaw ? new Intl.NumberFormat('id-ID').format(adjustMagnitude) : ''}
                  onChange={(e) => setSpAdjustRaw(e.target.value)}
                  placeholder="Nominal Top Up / Top Down (Rp)"
                  className="w-full px-3.5 py-2 text-sm font-mono tabular-nums bg-white border border-[#CBD5E1] rounded-xl"
                />
              )}

              <div className="grid grid-cols-3 gap-2 rounded-lg bg-white border border-[#DCE3EC] p-2.5 text-xs font-mono tabular-nums">
                <div>
                  <div className="font-sans text-[#64748B]">SP Awal</div>
                  <div className="font-bold text-[#334155]">{formatRupiah(entry.spAmount)}</div>
                </div>
                <div>
                  <div className="font-sans text-[#64748B]">Selisih</div>
                  <div
                    className={`font-bold ${
                      spDelta > 0
                        ? 'text-[#1F6E5C]'
                        : spDelta < 0
                          ? 'text-[#B83B4A]'
                          : 'text-[#64748B]'
                    }`}
                  >
                    {spDelta > 0 ? `+${formatRupiah(spDelta)}` : formatRupiah(spDelta)}
                  </div>
                </div>
                <div>
                  <div className="font-sans text-[#64748B]">SP Final</div>
                  <div className="font-bold text-[#2B5B8C]">{formatRupiah(newSpAmount)}</div>
                </div>
              </div>

              {spAdjustMode !== 'NONE' && (
                <div className="rounded-lg border border-[#99F6E4] bg-[#ECFDF5] px-3 py-2 text-xs text-[#0F766E] leading-relaxed">
                  <span className="font-bold">Posisi Bulan SP Tetap Terkunci:</span>{' '}
                  {topUpLockPreviewNote ||
                    `Saat Top Up / Top Down, SP tetap ditempatkan di periode create date awal ${formatMonthYearShort(entry.transactionDate)} (${entry.transactionDate}) dan catatan otomatis akan disimpan.`}
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {!isBph && fySources.length > 0 && (
              <div className="sm:col-span-2">
                <label htmlFor="rev-source-budget" className="block text-sm font-semibold text-[#334155] mb-1">
                  Budget Approval
                </label>
                <select
                  id="rev-source-budget"
                  value={budgetSourceId}
                  onChange={(e) => setBudgetSourceId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#CBD5E1] rounded-xl bg-white"
                >
                  <option value="">-- Belum ditautkan --</option>
                  {fySources.map((s) => (
                    <option key={s.id} value={s.id}>
                      [Q{s.quarter} · {normalizeSourceCategory(s.sourceCategory)}] {s.activityName} ({formatRupiah(s.currentAmount)})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="sm:col-span-2">
              <label htmlFor="rev-activity" className="block text-sm font-semibold text-[#334155] mb-1">
                {isBph ? 'Nama Event BPH *' : 'Nama Activity *'}
              </label>
              <input
                id="rev-activity"
                type="text"
                required
                maxLength={FIELD_LIMITS.activityName}
                value={activityName}
                onChange={(e) => setActivityName(e.target.value)}
                className="w-full px-3.5 py-2 text-sm border border-[#CBD5E1] rounded-xl"
              />
              {quarterMoveNote && (
                <div className="mt-1.5 flex items-center gap-1.5 rounded-lg bg-[#FEF4E8] border border-[#F0D2AE] px-3 py-1.5 text-xs font-semibold text-[#9A5B1E]">
                  <ArrowRightLeft className="w-3.5 h-3.5 shrink-0" />
                  <span>{quarterMoveNote}</span>
                </div>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label htmlFor="rev-date" className="block text-sm font-semibold text-[#334155]">
                  {isBph ? 'Tanggal Event *' : 'Tanggal SP (Create Date Awal) *'}
                </label>
                {!isBph && spAdjustMode !== 'NONE' && (
                  <span className="text-[11px] font-bold text-[#0F766E] bg-[#ECFDF5] border border-[#99F6E4] px-2 py-0.5 rounded-md">
                    Tetap di {formatMonthYearShort(entry.transactionDate)}
                  </span>
                )}
              </div>
              <input
                id="rev-date"
                type="date"
                required
                value={transactionDate}
                onChange={(e) => setTransactionDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#CBD5E1] rounded-xl"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="rev-status" className="block text-sm font-semibold text-[#334155] mb-1">
                  Status
                </label>
                <select
                  id="rev-status"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as BudgetStatus)}
                  className="w-full px-3 py-2 text-sm border border-[#CBD5E1] rounded-xl bg-white"
                >
                  {(Object.keys(STATUS_LABELS) as BudgetStatus[]).map((st) => (
                    <option key={st} value={st}>
                      {STATUS_LABELS[st]}
                    </option>
                  ))}
                </select>
              </div>
              {isBph && (
                <div>
                  <label htmlFor="rev-bph-ea" className="block text-sm font-semibold text-[#334155] mb-1">
                    No. E-App
                  </label>
                  <input
                    id="rev-bph-ea"
                    type="text"
                    maxLength={FIELD_LIMITS.docNumber}
                    value={eApprovalNumber}
                    onChange={(e) => setEApprovalNumber(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-[#CBD5E1] rounded-xl"
                  />
                </div>
              )}
            </div>

            {!isBph && (
              <>
                <div>
                  <label htmlFor="rev-period-start" className="block text-sm font-semibold text-[#334155] mb-1">
                    Period Mulai *
                  </label>
                  <input
                    id="rev-period-start"
                    type="date"
                    required
                    value={budgetPeriodStart}
                    onChange={(e) => setBudgetPeriodStart(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#CBD5E1] rounded-xl"
                  />
                </div>
                <div>
                  <label htmlFor="rev-period-end" className="block text-sm font-semibold text-[#334155] mb-1">
                    Period Sampai *
                  </label>
                  <input
                    id="rev-period-end"
                    type="date"
                    required
                    value={budgetPeriodEnd}
                    onChange={(e) => setBudgetPeriodEnd(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#CBD5E1] rounded-xl"
                  />
                </div>
                <div>
                  <label htmlFor="rev-sp-num" className="block text-xs font-semibold text-[#475569] mb-1">
                    No. SP
                  </label>
                  <input
                    id="rev-sp-num"
                    type="text"
                    maxLength={FIELD_LIMITS.docNumber}
                    value={spNumber}
                    onChange={(e) => setSpNumber(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-[#CBD5E1] rounded-xl"
                  />
                </div>
                {!hasChildQuotations && (
                  <div>
                    <label htmlFor="rev-actual-amount" className="block text-xs font-semibold text-[#475569] mb-1">
                      Actual (QTN = PO = E-App)
                    </label>
                    <input
                      id="rev-actual-amount"
                      type="text"
                      inputMode="numeric"
                      value={actualRaw ? new Intl.NumberFormat('id-ID').format(newActual) : ''}
                      onChange={(e) => setActualRaw(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-[#CBD5E1] rounded-xl"
                    />
                  </div>
                )}
              </>
            )}
          </div>

          {isBph && (
            <div className="border-t border-[#DCE3EC] pt-4">
              <BphItemsEditor drafts={bphDrafts} onChange={setBphDrafts} />
            </div>
          )}

          {!isBph && !hasChildQuotations && (
            <div className="grid grid-cols-3 gap-2.5">
              <input
                type="text"
                aria-label="No. Quotation"
                placeholder="No. QTN"
                value={quotationNumber}
                onChange={(e) => setQuotationNumber(e.target.value)}
                className="px-2.5 py-2 text-xs font-mono border border-[#CBD5E1] rounded-lg"
              />
              <input
                type="text"
                aria-label="No. PO"
                placeholder="No. PO"
                value={poNumber}
                onChange={(e) => setPoNumber(e.target.value)}
                className="px-2.5 py-2 text-xs font-mono border border-[#CBD5E1] rounded-lg"
              />
              <input
                type="text"
                aria-label="No. E-Approval"
                placeholder="No. E-App"
                value={eApprovalNumber}
                onChange={(e) => setEApprovalNumber(e.target.value)}
                className="px-2.5 py-2 text-xs font-mono border border-[#CBD5E1] rounded-lg"
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-[#DCE3EC] pt-4">
            <div>
              <label htmlFor="rev-reason" className="block text-sm font-semibold text-[#172033] mb-1">
                Alasan Perubahan *
              </label>
              <input
                id="rev-reason"
                type="text"
                required
                maxLength={FIELD_LIMITS.reason}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Contoh: Tambah penerima / revisi nominal"
                className="w-full px-3 py-2 text-sm border border-[#CBD5E1] rounded-xl"
              />
            </div>
            <div>
              <label htmlFor="rev-notes" className="block text-sm font-semibold text-[#334155] mb-1">
                Catatan
              </label>
              <input
                id="rev-notes"
                type="text"
                maxLength={FIELD_LIMITS.notes}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#CBD5E1] rounded-xl"
              />
            </div>
          </div>

          {error && (
            <div className="flex items-center gap-2 text-sm text-[#B83B4A] bg-[#FDEEEF] border border-[#F0C3C8] rounded-xl px-4 py-2.5">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="sticky bottom-0 bg-white -mx-6 px-6 py-3.5 border-t border-[#DCE3EC] flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2 text-sm font-semibold text-[#334155] border border-[#CBD5E1] hover:bg-slate-50 rounded-xl cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-6 py-2 text-sm font-semibold text-white bg-[#2B5B8C] hover:bg-[#224A72] disabled:opacity-60 rounded-xl cursor-pointer"
            >
              {submitting ? 'Menyimpan...' : 'Simpan'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
