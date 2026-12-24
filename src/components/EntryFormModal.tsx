import { useState, type FormEvent } from 'react';
import { AlertCircle, ArrowRightLeft, X } from 'lucide-react';
import {
  FIELD_LIMITS,
  STATUS_LABELS,
  type BudgetFormInput,
  type BudgetSource,
  type BudgetStatus,
  type EntryType,
} from '../types/budget';
import {
  formatRupiah,
  getDefaultDateForFiscalYear,
  getFiscalYearBounds,
  getPanasonicFiscalYear,
  getPanasonicQuarter,
  MONTH_NAMES_FULL,
  normalizeSourceCategory,
  parseIsoDate,
  parseRupiahInput,
  resolveSpEffectiveQuarter,
} from '../utils/budgetMath';
import {
  BphItemsEditor,
  createEmptyBphItemDraft,
  draftsToBphLineItemInputs,
  type BphItemDraft,
} from './BphItemsEditor';

interface EntryFormModalProps {
  fiscalYear: number;
  budgetSources?: BudgetSource[];
  existingEntries?: import('../types/budget').BudgetEntry[];
  initialBudgetSourceId?: string;
  defaultEntryType?: EntryType;
  onClose: () => void;
  onOpenCreateSource?: () => void;
  onSubmit: (input: BudgetFormInput) => Promise<void> | void;
}

export function EntryFormModal({
  fiscalYear,
  budgetSources = [],
  existingEntries = [],
  initialBudgetSourceId,
  defaultEntryType = 'STANDARD',
  onClose,
  onOpenCreateSource,
  onSubmit,
}: EntryFormModalProps) {
  const defaultDate = getDefaultDateForFiscalYear(fiscalYear);
  const fyBounds = getFiscalYearBounds(fiscalYear);
  const fySources = budgetSources
    .filter((s) => s.fiscalYear === fiscalYear)
    .sort((a, b) => a.quarter - b.quarter || a.code.localeCompare(b.code));

  const initialSrc =
    (initialBudgetSourceId && fySources.find((s) => s.id === initialBudgetSourceId)) ||
    fySources[0];

  const [entryType, setEntryType] = useState<EntryType>(defaultEntryType);
  const [budgetSourceId, setBudgetSourceId] = useState<string>(initialSrc?.id ?? '');
  const [activityName, setActivityName] = useState('');
  const [transactionDate, setTransactionDate] = useState(defaultDate);
  const [budgetPeriodStart, setBudgetPeriodStart] = useState(defaultDate);
  const [budgetPeriodEnd, setBudgetPeriodEnd] = useState(
    defaultEntryType === 'BPH' ? defaultDate : fyBounds.end
  );
  const [spNumber, setSpNumber] = useState('');
  const [spRaw, setSpRaw] = useState('');
  const [quotationNumber, setQuotationNumber] = useState('');
  const [poNumber, setPoNumber] = useState('');
  const [eApprovalNumber, setEApprovalNumber] = useState('');
  const [actualRaw, setActualRaw] = useState('');

  // Multi-item BPH repeater
  const [bphDrafts, setBphDrafts] = useState<BphItemDraft[]>([createEmptyBphItemDraft()]);

  const [status, setStatus] = useState<BudgetStatus>(
    defaultEntryType === 'BPH' ? 'E_APPROVAL' : 'DRAFT'
  );
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const spAmount = parseRupiahInput(spRaw);
  const basicOrActual = parseRupiahInput(actualRaw);

  let fyPreview = '';
  let quarterMoveNote = '';
  try {
    const parsed = parseIsoDate(transactionDate);
    const fy = getPanasonicFiscalYear(transactionDate);
    const q = getPanasonicQuarter(parsed.month);
    fyPreview = `FY${fy} · Q${q} · ${MONTH_NAMES_FULL[parsed.month - 1]} ${parsed.year}`;
    if (entryType === 'STANDARD' && activityName.trim()) {
      const qInfo = resolveSpEffectiveQuarter({ activityName, transactionDate });
      if (qInfo.wasMovedByTitle) quarterMoveNote = qInfo.quarterNote;
    }
  } catch {
    fyPreview = 'Tanggal belum valid';
  }

  const handleSwitchType = (next: EntryType) => {
    setEntryType(next);
    if (next === 'BPH') {
      setStatus('E_APPROVAL');
      setBudgetPeriodEnd(transactionDate);
    } else {
      setStatus('DRAFT');
      setBudgetPeriodEnd(fyBounds.end);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');

    if (entryType === 'STANDARD' && fySources.length === 0) {
      setError('Buat Source Budget terlebih dahulu sebelum membuat SP.');
      return;
    }
    if (entryType === 'STANDARD' && !budgetSourceId) {
      setError('Pilih Source Budget untuk SP ini.');
      return;
    }
    if (!activityName.trim()) {
      setError(entryType === 'BPH' ? 'Nama event BPH wajib diisi.' : 'Nama activity wajib diisi.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(transactionDate)) {
      setError('Tanggal wajib diisi dengan format valid.');
      return;
    }
    if (entryType === 'STANDARD' && spAmount <= 0 && basicOrActual <= 0) {
      setError('Isi nominal SP Budget.');
      return;
    }
    if (entryType === 'STANDARD' && budgetPeriodEnd < budgetPeriodStart) {
      setError('Tanggal Budget Period akhir tidak boleh sebelum tanggal mulai.');
      return;
    }

    const parsedBphItems = entryType === 'BPH' ? draftsToBphLineItemInputs(bphDrafts) : [];
    if (entryType === 'BPH') {
      if (parsedBphItems.length === 0) {
        setError('Tambahkan minimal 1 penerima & produk BPH.');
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

    const selectedSource = fySources.find((s) => s.id === budgetSourceId);
    const firstBph = parsedBphItems[0];

    setSubmitting(true);
    try {
      await onSubmit({
        entryType,
        budgetSourceId: entryType === 'STANDARD' ? selectedSource?.id : undefined,
        sourceCategory: entryType === 'STANDARD' ? selectedSource?.sourceCategory : undefined,
        activityName,
        category: entryType === 'BPH' ? 'Sponsor Produk BPH' : 'SP',
        vendor: entryType === 'BPH' ? (firstBph?.recipientName ?? '') : 'Multi Vendor',
        transactionDate,
        budgetPeriodStart,
        budgetPeriodEnd,
        spNumber,
        spAmount,
        quotationNumber,
        poNumber,
        eApprovalNumber,
        actualAmount:
          entryType === 'BPH'
            ? parsedBphItems.reduce((s, it) => s + it.basicPrice, 0)
            : basicOrActual,
        pphRate: firstBph?.pphRate ?? 5,
        cogs:
          entryType === 'BPH'
            ? parsedBphItems.reduce((s, it) => s + it.cogs, 0)
            : undefined,
        basicPrice:
          entryType === 'BPH'
            ? parsedBphItems.reduce((s, it) => s + it.basicPrice, 0)
            : undefined,
        recipientType: firstBph?.recipientType,
        recipientName: firstBph?.recipientName,
        npwp: firstBph?.npwp,
        ktp: firstBph?.ktp,
        address: firstBph?.address,
        productName: firstBph?.productName,
        qty:
          entryType === 'BPH'
            ? parsedBphItems.reduce((s, it) => s + it.qty, 0)
            : undefined,
        bphItems: entryType === 'BPH' ? parsedBphItems : undefined,
        status,
        notes,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan data.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#172033]/35 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="entry-modal-title"
    >
      <div className="bg-white border border-[#DCE3EC] rounded-2xl w-full max-w-3xl shadow-xl my-auto max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#DCE3EC] bg-[#F4F6FA] flex items-center justify-between shrink-0">
          <h2 id="entry-modal-title" className="text-lg font-bold text-[#172033]">
            {entryType === 'BPH' ? 'Tambah Proses BPH' : 'Tambah SP Budget'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup form tambah"
            className="p-2 text-[#475569] hover:text-[#172033] hover:bg-slate-200/70 rounded-lg cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto px-6 py-5 space-y-4">
          {/* Type Switch */}
          <div className="grid grid-cols-2 gap-2 p-1 bg-[#F4F6FA] rounded-xl">
            <button
              type="button"
              onClick={() => handleSwitchType('STANDARD')}
              className={`py-2 px-3 text-sm font-semibold rounded-lg transition-colors cursor-pointer ${
                entryType === 'STANDARD'
                  ? 'bg-white text-[#2B5B8C] shadow-xs border border-[#C2D5EA]'
                  : 'text-[#475569] hover:text-[#172033]'
              }`}
            >
              SP (SAP)
            </button>
            <button
              type="button"
              onClick={() => handleSwitchType('BPH')}
              className={`py-2 px-3 text-sm font-semibold rounded-lg transition-colors cursor-pointer ${
                entryType === 'BPH'
                  ? 'bg-white text-[#9A5B1E] shadow-xs border border-[#F0D2AE]'
                  : 'text-[#475569] hover:text-[#172033]'
              }`}
            >
              BPH / Sponsor Produk
            </button>
          </div>

          {/* Source Budget Selector with Live Remaining Balance */}
          {entryType === 'STANDARD' && (() => {
            const pickedSrc = fySources.find((s) => s.id === budgetSourceId);
            const alreadyAllocated = pickedSrc
              ? existingEntries
                  .filter(
                    (e) =>
                      e.entryType === 'STANDARD' &&
                      e.fiscalYear === fiscalYear &&
                      e.budgetSourceId === pickedSrc.id
                  )
                  .reduce((s, e) => s + e.spAmount, 0)
              : 0;
            const remainingBefore = pickedSrc ? pickedSrc.currentAmount - alreadyAllocated : 0;
            const remainingAfter = remainingBefore - spAmount;

            return (
              <div className="rounded-xl border border-[#C2D5EA] bg-[#EBF2F9]/55 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="add-source-budget"
                    className="block text-xs font-bold text-[#2B5B8C]"
                  >
                    Budget Approval (Source Budget) *
                  </label>
                  {onOpenCreateSource && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenCreateSource();
                      }}
                      className="text-xs font-semibold text-[#1F6E5C] hover:underline cursor-pointer"
                    >
                      + Buat Approval Baru
                    </button>
                  )}
                </div>

                {fySources.length === 0 ? (
                  <div className="flex items-center gap-2 rounded-lg border border-[#F0D2AE] bg-[#FEF4E8] px-3 py-2 text-xs text-[#9A5B1E]">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>Buat Budget Approval terlebih dahulu sebelum membuat SP.</span>
                  </div>
                ) : (
                  <>
                    <select
                      id="add-source-budget"
                      required
                      value={budgetSourceId}
                      onChange={(e) => {
                        const nextId = e.target.value;
                        setBudgetSourceId(nextId);
                        const picked = fySources.find((s) => s.id === nextId);
                        if (picked && !activityName.trim()) {
                          setActivityName(picked.activityName);
                        }
                      }}
                      className="w-full px-3 py-2 text-xs font-medium border border-[#C2D5EA] rounded-lg bg-white text-[#172033]"
                    >
                      <option value="">-- Pilih Budget Approval --</option>
                      {fySources.map((s) => (
                        <option key={s.id} value={s.id}>
                          [Q{s.quarter} · {normalizeSourceCategory(s.sourceCategory)}] {s.activityName} ({formatRupiah(s.currentAmount)})
                        </option>
                      ))}
                    </select>
                    {pickedSrc && (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums text-[#475569] px-0.5">
                        <span>
                          Approval: <strong className="text-[#172033]">{formatRupiah(pickedSrc.currentAmount)}</strong> · Terpakai SP: <strong className="text-[#2B5B8C]">{formatRupiah(alreadyAllocated)}</strong>
                        </span>
                        <span
                          className={`font-semibold ${
                            remainingAfter < 0 ? 'text-[#B83B4A]' : 'text-[#1F6E5C]'
                          }`}
                        >
                          Sisa setelah SP ini: {formatRupiah(remainingAfter)}
                        </span>
                      </div>
                    )}
                  </>
                )}
              </div>
            );
          })()}

          {/* Header Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="sm:col-span-2">
              <label htmlFor="add-activity" className="block text-sm font-semibold text-[#334155] mb-1">
                {entryType === 'BPH' ? 'Nama Event BPH *' : 'Nama Activity SP *'}
              </label>
              <input
                id="add-activity"
                type="text"
                required
                maxLength={FIELD_LIMITS.activityName}
                value={activityName}
                onChange={(e) => setActivityName(e.target.value)}
                placeholder={
                  entryType === 'BPH'
                    ? 'Contoh: Event Gathering Komunitas Q1'
                    : 'Contoh: Media Q1 atau Print Roll Banner'
                }
                className="w-full px-3.5 py-2.5 text-sm border border-[#CBD5E1] rounded-xl focus:outline-none focus:border-[#2B5B8C]"
              />
              {quarterMoveNote && (
                <div className="mt-1.5 flex items-center gap-1.5 rounded-lg bg-[#FEF4E8] border border-[#F0D2AE] px-3 py-1.5 text-xs font-semibold text-[#9A5B1E]">
                  <ArrowRightLeft className="w-3.5 h-3.5 shrink-0" />
                  <span>{quarterMoveNote}</span>
                </div>
              )}
            </div>

            <div>
              <label htmlFor="add-date" className="block text-sm font-semibold text-[#334155] mb-1">
                {entryType === 'BPH' ? 'Tanggal Event *' : 'Tanggal SP *'}
              </label>
              <input
                id="add-date"
                type="date"
                required
                value={transactionDate}
                onChange={(e) => {
                  const next = e.target.value;
                  setTransactionDate(next);
                  if (!budgetPeriodStart || budgetPeriodStart === transactionDate) {
                    setBudgetPeriodStart(next);
                  }
                }}
                className="w-full px-3 py-2 text-sm border border-[#CBD5E1] rounded-xl"
              />
              <div className="mt-1 font-mono text-[11px] text-[#2B5B8C]">{fyPreview}</div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="add-status" className="block text-sm font-semibold text-[#334155] mb-1">
                  Status
                </label>
                <select
                  id="add-status"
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
              {entryType === 'BPH' && (
                <div>
                  <label htmlFor="add-bph-ea" className="block text-sm font-semibold text-[#334155] mb-1">
                    No. E-Approval
                  </label>
                  <input
                    id="add-bph-ea"
                    type="text"
                    maxLength={FIELD_LIMITS.docNumber}
                    value={eApprovalNumber}
                    onChange={(e) => setEApprovalNumber(e.target.value)}
                    placeholder="EA-BPH-..."
                    className="w-full px-3 py-2 text-sm font-mono border border-[#CBD5E1] rounded-xl"
                  />
                </div>
              )}
            </div>

            {entryType === 'STANDARD' && (
              <>
                <div>
                  <label htmlFor="add-period-start" className="block text-sm font-semibold text-[#334155] mb-1">
                    Period Mulai *
                  </label>
                  <input
                    id="add-period-start"
                    type="date"
                    required
                    value={budgetPeriodStart}
                    onChange={(e) => setBudgetPeriodStart(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#CBD5E1] rounded-xl"
                  />
                </div>
                <div>
                  <label htmlFor="add-period-end" className="block text-sm font-semibold text-[#334155] mb-1">
                    Period Sampai *
                  </label>
                  <input
                    id="add-period-end"
                    type="date"
                    required
                    value={budgetPeriodEnd}
                    onChange={(e) => setBudgetPeriodEnd(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#CBD5E1] rounded-xl"
                  />
                </div>
              </>
            )}
          </div>

          {entryType === 'STANDARD' ? (
            <div className="border-t border-[#DCE3EC] pt-4 space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label htmlFor="add-sp-num" className="block text-sm font-semibold text-[#334155] mb-1">
                    No. SP (SAP)
                  </label>
                  <input
                    id="add-sp-num"
                    type="text"
                    maxLength={FIELD_LIMITS.docNumber}
                    value={spNumber}
                    onChange={(e) => setSpNumber(e.target.value)}
                    placeholder="SP-2604-0012"
                    className="w-full px-3 py-2 text-sm font-mono border border-[#CBD5E1] rounded-xl"
                  />
                </div>
                <div>
                  <label htmlFor="add-sp-amount" className="block text-sm font-semibold text-[#334155] mb-1">
                    Nominal SP (Rp) *
                  </label>
                  <input
                    id="add-sp-amount"
                    type="text"
                    inputMode="numeric"
                    value={spRaw ? new Intl.NumberFormat('id-ID').format(spAmount) : ''}
                    onChange={(e) => setSpRaw(e.target.value)}
                    placeholder="120.000.000"
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-[#CBD5E1] rounded-xl"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                <div>
                  <label htmlFor="add-actual-amount" className="block text-xs font-semibold text-[#475569] mb-1">
                    Actual Awal (opsional)
                  </label>
                  <input
                    id="add-actual-amount"
                    type="text"
                    inputMode="numeric"
                    value={actualRaw ? new Intl.NumberFormat('id-ID').format(basicOrActual) : ''}
                    onChange={(e) => setActualRaw(e.target.value)}
                    placeholder="0"
                    className="w-full px-2.5 py-2 text-xs font-mono tabular-nums border border-[#CBD5E1] rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="add-qtn-num" className="block text-xs font-semibold text-[#475569] mb-1">
                    No. QTN
                  </label>
                  <input
                    id="add-qtn-num"
                    type="text"
                    maxLength={FIELD_LIMITS.docNumber}
                    value={quotationNumber}
                    onChange={(e) => setQuotationNumber(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs font-mono border border-[#CBD5E1] rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="add-po-num" className="block text-xs font-semibold text-[#475569] mb-1">
                    No. PO
                  </label>
                  <input
                    id="add-po-num"
                    type="text"
                    maxLength={FIELD_LIMITS.docNumber}
                    value={poNumber}
                    onChange={(e) => setPoNumber(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs font-mono border border-[#CBD5E1] rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="add-ea-num" className="block text-xs font-semibold text-[#475569] mb-1">
                    No. E-App
                  </label>
                  <input
                    id="add-ea-num"
                    type="text"
                    maxLength={FIELD_LIMITS.docNumber}
                    value={eApprovalNumber}
                    onChange={(e) => setEApprovalNumber(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs font-mono border border-[#CBD5E1] rounded-lg"
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="border-t border-[#DCE3EC] pt-4">
              <BphItemsEditor drafts={bphDrafts} onChange={setBphDrafts} />
            </div>
          )}

          <div>
            <label htmlFor="add-notes" className="block text-sm font-semibold text-[#334155] mb-1">
              Catatan (opsional)
            </label>
            <input
              id="add-notes"
              type="text"
              maxLength={FIELD_LIMITS.notes}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Catatan singkat..."
              className="w-full px-3.5 py-2 text-sm border border-[#CBD5E1] rounded-xl"
            />
          </div>

          {error && (
            <div className="flex items-center gap-2 text-sm text-[#B83B4A] bg-[#FDEEEF] border border-[#F0C3C8] rounded-xl px-4 py-2.5">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="pt-4 border-t border-[#DCE3EC] flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2 text-sm font-semibold text-[#334155] border border-[#CBD5E1] hover:bg-slate-50 rounded-xl cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting || (entryType === 'STANDARD' && fySources.length === 0)}
              className={`px-6 py-2 text-sm font-semibold text-white disabled:opacity-60 rounded-xl cursor-pointer ${
                entryType === 'BPH'
                  ? 'bg-[#9A5B1E] hover:bg-[#7F4A17]'
                  : 'bg-[#2B5B8C] hover:bg-[#224A72]'
              }`}
            >
              {submitting ? 'Menyimpan...' : entryType === 'BPH' ? 'Simpan BPH' : 'Simpan SP'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
