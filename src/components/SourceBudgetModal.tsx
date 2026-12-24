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
  SOURCE_GROUP_SUGGESTIONS,
  type BudgetSource,
  type BudgetSourceAdjustmentInput,
  type BudgetSourceFormInput,
} from '../types/budget';
import {
  formatRupiah,
  generateBudgetSourceCode,
  normalizeSourceCategory,
  parseRupiahInput,
} from '../utils/budgetMath';

interface SourceBudgetModalProps {
  mode: 'CREATE' | 'ADJUST';
  fiscalYear: number;
  existingSources: BudgetSource[];
  editingSource?: BudgetSource | null;
  defaultChangedBy: string;
  onClose: () => void;
  onCreate: (input: BudgetSourceFormInput) => Promise<void> | void;
  onAdjust: (
    source: BudgetSource,
    input: BudgetSourceAdjustmentInput
  ) => Promise<void> | void;
}

export function SourceBudgetModal({
  mode,
  fiscalYear,
  existingSources,
  editingSource,
  defaultChangedBy,
  onClose,
  onCreate,
  onAdjust,
}: SourceBudgetModalProps) {
  const isAdjust = mode === 'ADJUST' && Boolean(editingSource);

  const [quarter, setQuarter] = useState<1 | 2 | 3 | 4>(editingSource?.quarter ?? 1);
  const [sourceCategory, setSourceCategory] = useState<string>(
    editingSource ? normalizeSourceCategory(editingSource.sourceCategory) : ''
  );
  const [activityName, setActivityName] = useState(editingSource?.activityName ?? '');
  const [code, setCode] = useState(editingSource?.code ?? '');
  const [firstPlanRaw, setFirstPlanRaw] = useState('');
  const [notes, setNotes] = useState(editingSource?.notes ?? '');

  // Adjust fields
  const [movementType, setMovementType] = useState<'TOP_UP' | 'TOP_DOWN' | 'TRANSFER_OUT'>(
    'TOP_UP'
  );
  const [adjustRaw, setAdjustRaw] = useState('');
  const [destinationMode, setDestinationMode] = useState<'INTERNAL' | 'EXTERNAL'>('INTERNAL');
  const [destinationSourceId, setDestinationSourceId] = useState('');
  const [externalTargetLabel, setExternalTargetLabel] = useState('');
  const [reason, setReason] = useState('');

  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const firstPlanAmount = parseRupiahInput(firstPlanRaw);
  const adjustAmount = parseRupiahInput(adjustRaw);

  const autoCodePreview = generateBudgetSourceCode(
    sourceCategory || activityName || 'Umum',
    quarter,
    existingSources,
    fiscalYear
  );

  const sameFyOtherSources = existingSources
    .filter((s) => s.fiscalYear === fiscalYear && s.id !== editingSource?.id)
    .sort((a, b) => a.quarter - b.quarter || a.code.localeCompare(b.code));

  const currentApproved = editingSource?.currentAmount ?? 0;
  const previewFinalAmount =
    movementType === 'TOP_UP'
      ? currentApproved + adjustAmount
      : currentApproved - adjustAmount;
  const isOverBalance = movementType !== 'TOP_UP' && adjustAmount > currentApproved;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');

    const normalizedGroup = normalizeSourceCategory(sourceCategory || activityName || 'Umum');

    if (!isAdjust) {
      if (!activityName.trim()) {
        setError('Nama Budget Approval wajib diisi.');
        return;
      }
      if (firstPlanAmount <= 0) {
        setError('First Plan wajib lebih dari Rp 0.');
        return;
      }
      setSubmitting(true);
      try {
        await onCreate({
          code: code.trim() || undefined,
          fiscalYear,
          quarter,
          sourceCategory: normalizedGroup,
          activityName: activityName.trim(),
          firstPlanAmount,
          notes: notes.trim(),
        });
        onClose();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Gagal menyimpan Budget Approval.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (!editingSource) return;
    if (!activityName.trim()) {
      setError('Nama Budget Approval wajib diisi.');
      return;
    }
    if (adjustAmount <= 0) {
      setError('Masukkan nominal perubahan (lebih dari Rp 0).');
      return;
    }
    if (isOverBalance) {
      setError(`Melebihi saldo Approved (${formatRupiah(currentApproved)}).`);
      return;
    }
    if (movementType === 'TRANSFER_OUT' && destinationMode === 'INTERNAL' && !destinationSourceId) {
      setError('Pilih Budget Approval tujuan.');
      return;
    }
    if (
      movementType === 'TRANSFER_OUT' &&
      destinationMode === 'EXTERNAL' &&
      !externalTargetLabel.trim()
    ) {
      setError('Isi tujuan realokasi eksternal.');
      return;
    }
    if (!reason.trim()) {
      setError('Alasan perubahan wajib diisi.');
      return;
    }

    setSubmitting(true);
    try {
      await onAdjust(editingSource, {
        movementType,
        amount: adjustAmount,
        destinationSourceId:
          movementType === 'TRANSFER_OUT' && destinationMode === 'INTERNAL'
            ? destinationSourceId
            : undefined,
        externalTargetLabel:
          movementType === 'TRANSFER_OUT' && destinationMode === 'EXTERNAL'
            ? externalTargetLabel.trim()
            : undefined,
        reason: reason.trim(),
        changedBy: defaultChangedBy,
        source: 'MANUAL',
        activityName: activityName.trim(),
        sourceCategory: normalizedGroup,
        quarter,
        notes: notes.trim(),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memperbarui Source Budget.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#172033]/35 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="source-budget-modal-title"
    >
      <div className="bg-white border border-[#DCE3EC] rounded-2xl w-full max-w-xl shadow-xl my-auto max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#DCE3EC] bg-[#F4F6FA] flex items-center justify-between shrink-0">
          <div>
            <h2 id="source-budget-modal-title" className="text-lg font-bold text-[#172033]">
              {isAdjust ? 'Mutasi Budget Approval' : `Tambah Budget Approval FY${fiscalYear}`}
            </h2>
            {isAdjust && editingSource && (
              <div className="text-xs font-mono text-[#475569] mt-0.5">
                {editingSource.code} · {editingSource.activityName}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup form Budget Approval"
            className="p-2 text-[#475569] hover:text-[#172033] hover:bg-slate-200/70 rounded-lg cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto px-6 py-5 space-y-4">
          {!isAdjust ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label
                  htmlFor="src-activity"
                  className="block text-sm font-semibold text-[#334155] mb-1.5"
                >
                  Nama Budget Approval *
                </label>
                <input
                  id="src-activity"
                  type="text"
                  required
                  maxLength={FIELD_LIMITS.activityName}
                  value={activityName}
                  onChange={(e) => setActivityName(e.target.value)}
                  placeholder="Contoh: Media Q1, Branding Q1, Kid Witness News"
                  className="w-full px-3.5 py-2.5 text-[15px] border border-[#CBD5E1] rounded-xl focus:outline-none focus:border-[#2B5B8C]"
                />
              </div>

              <div>
                <label
                  htmlFor="src-quarter"
                  className="block text-sm font-semibold text-[#334155] mb-1.5"
                >
                  Quarter *
                </label>
                <select
                  id="src-quarter"
                  value={quarter}
                  onChange={(e) => setQuarter(Number(e.target.value) as 1 | 2 | 3 | 4)}
                  className="w-full px-3.5 py-2.5 text-[15px] border border-[#CBD5E1] rounded-xl bg-white focus:outline-none focus:border-[#2B5B8C]"
                >
                  <option value={1}>Q1 (Apr–Jun {fiscalYear})</option>
                  <option value={2}>Q2 (Jul–Sep {fiscalYear})</option>
                  <option value={3}>Q3 (Okt–Des {fiscalYear})</option>
                  <option value={4}>Q4 (Jan–Mar {fiscalYear + 1})</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="src-code"
                  className="block text-sm font-semibold text-[#334155] mb-1.5"
                >
                  Kode (opsional)
                </label>
                <input
                  id="src-code"
                  type="text"
                  maxLength={FIELD_LIMITS.docNumber}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder={`Auto: ${autoCodePreview}`}
                  className="w-full px-3.5 py-2.5 text-[15px] font-mono border border-[#CBD5E1] rounded-xl focus:outline-none focus:border-[#2B5B8C]"
                />
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="src-group"
                  className="block text-sm font-semibold text-[#334155] mb-1.5"
                >
                  Kelompok / Tag (bebas)
                </label>
                <input
                  id="src-group"
                  type="text"
                  maxLength={FIELD_LIMITS.category}
                  value={sourceCategory}
                  onChange={(e) => setSourceCategory(e.target.value)}
                  placeholder="Contoh: Media, Branding, Sponsorship, CSR, Digital..."
                  className="w-full px-3.5 py-2.5 text-[15px] border border-[#CBD5E1] rounded-xl focus:outline-none focus:border-[#2B5B8C]"
                />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {SOURCE_GROUP_SUGGESTIONS.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => setSourceCategory(tag)}
                      className={`px-2.5 py-1 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                        sourceCategory.toLowerCase() === tag.toLowerCase()
                          ? 'bg-[#EBF2F9] border-[#2B5B8C] text-[#2B5B8C]'
                          : 'bg-[#F4F6FA] border-[#DCE3EC] text-[#475569] hover:text-[#172033]'
                      }`}
                    >
                      {tag}
                    </button>
                  ))}
                </div>
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="src-first-plan"
                  className="block text-sm font-semibold text-[#334155] mb-1.5"
                >
                  First Plan / Budget Approval (Rp) *
                </label>
                <input
                  id="src-first-plan"
                  type="text"
                  inputMode="numeric"
                  required
                  value={
                    firstPlanRaw
                      ? new Intl.NumberFormat('id-ID').format(firstPlanAmount)
                      : ''
                  }
                  onChange={(e) => setFirstPlanRaw(e.target.value)}
                  placeholder="150.000.000"
                  className="w-full px-3.5 py-2.5 text-base font-mono tabular-nums border border-[#CBD5E1] rounded-xl focus:outline-none focus:border-[#2B5B8C]"
                />
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="src-notes"
                  className="block text-sm font-semibold text-[#334155] mb-1.5"
                >
                  Catatan (opsional)
                </label>
                <input
                  id="src-notes"
                  type="text"
                  maxLength={FIELD_LIMITS.notes}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Keterangan singkat..."
                  className="w-full px-3.5 py-2.5 text-[15px] border border-[#CBD5E1] rounded-xl focus:outline-none focus:border-[#2B5B8C]"
                />
              </div>
            </div>
          ) : (
            editingSource && (
              <>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setMovementType('TOP_UP')}
                    className={`flex items-center justify-center gap-1.5 py-2.5 px-3 text-sm font-semibold rounded-xl border-2 transition cursor-pointer ${
                      movementType === 'TOP_UP'
                        ? 'border-[#1F6E5C] bg-[#EAF6F2] text-[#1F6E5C]'
                        : 'border-[#DCE3EC] bg-white text-[#475569] hover:bg-[#F4F6FA]'
                    }`}
                  >
                    <ArrowUpRight className="w-4 h-4 shrink-0" />
                    Tambah (+)
                  </button>
                  <button
                    type="button"
                    onClick={() => setMovementType('TOP_DOWN')}
                    className={`flex items-center justify-center gap-1.5 py-2.5 px-3 text-sm font-semibold rounded-xl border-2 transition cursor-pointer ${
                      movementType === 'TOP_DOWN'
                        ? 'border-[#B83B4A] bg-[#FDEEEF] text-[#B83B4A]'
                        : 'border-[#DCE3EC] bg-white text-[#475569] hover:bg-[#F4F6FA]'
                    }`}
                  >
                    <ArrowDownRight className="w-4 h-4 shrink-0" />
                    Kurangi (−)
                  </button>
                  <button
                    type="button"
                    onClick={() => setMovementType('TRANSFER_OUT')}
                    className={`flex items-center justify-center gap-1.5 py-2.5 px-3 text-sm font-semibold rounded-xl border-2 transition cursor-pointer ${
                      movementType === 'TRANSFER_OUT'
                        ? 'border-[#9A5B1E] bg-[#FEF4E8] text-[#9A5B1E]'
                        : 'border-[#DCE3EC] bg-white text-[#475569] hover:bg-[#F4F6FA]'
                    }`}
                  >
                    <ArrowRightLeft className="w-4 h-4 shrink-0" />
                    Pindah (↗)
                  </button>
                </div>

                <div>
                  <label
                    htmlFor="src-adjust-amount"
                    className="block text-sm font-semibold text-[#334155] mb-1.5"
                  >
                    Nominal (Rp) *
                  </label>
                  <input
                    id="src-adjust-amount"
                    type="text"
                    inputMode="numeric"
                    required
                    value={
                      adjustRaw ? new Intl.NumberFormat('id-ID').format(adjustAmount) : ''
                    }
                    onChange={(e) => setAdjustRaw(e.target.value)}
                    placeholder="20.000.000"
                    className="w-full px-3.5 py-2.5 text-base font-mono tabular-nums border border-[#CBD5E1] rounded-xl focus:outline-none focus:border-[#2B5B8C]"
                  />
                </div>

                {movementType === 'TRANSFER_OUT' && (
                  <div className="rounded-xl border border-[#F0D2AE] bg-[#FEF4E8]/60 p-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-center gap-4 text-xs font-semibold text-[#172033]">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="radio"
                          name="dest-mode"
                          checked={destinationMode === 'INTERNAL'}
                          onChange={() => setDestinationMode('INTERNAL')}
                        />
                        Ke Budget Approval lain
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="radio"
                          name="dest-mode"
                          checked={destinationMode === 'EXTERNAL'}
                          onChange={() => setDestinationMode('EXTERNAL')}
                        />
                        Pos Luar / Divisi lain
                      </label>
                    </div>

                    {destinationMode === 'INTERNAL' ? (
                      <select
                        id="src-dest-select"
                        aria-label="Budget Approval tujuan"
                        value={destinationSourceId}
                        onChange={(e) => setDestinationSourceId(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-[#F0D2AE] rounded-xl bg-white text-[#172033]"
                      >
                        <option value="">-- Pilih Budget Approval Tujuan --</option>
                        {sameFyOtherSources.map((s) => (
                          <option key={s.id} value={s.id}>
                            [Q{s.quarter} · {normalizeSourceCategory(s.sourceCategory)}] {s.activityName} ({formatRupiah(s.currentAmount)})
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        id="src-dest-ext"
                        type="text"
                        maxLength={FIELD_LIMITS.activityName}
                        value={externalTargetLabel}
                        onChange={(e) => setExternalTargetLabel(e.target.value)}
                        placeholder="Nama pos / divisi tujuan..."
                        className="w-full px-3 py-2 text-sm border border-[#F0D2AE] rounded-xl bg-white"
                      />
                    )}
                  </div>
                )}

                <div className="grid grid-cols-3 gap-2.5 rounded-xl bg-[#F4F6FA] border border-[#DCE3EC] p-3.5 text-xs font-mono tabular-nums">
                  <div>
                    <div className="font-sans text-[#475569]">Approved Kini</div>
                    <div className="font-bold text-sm text-[#172033] mt-0.5">
                      {formatRupiah(currentApproved)}
                    </div>
                  </div>
                  <div>
                    <div className="font-sans text-[#475569]">Perubahan</div>
                    <div
                      className={`font-bold text-sm mt-0.5 ${
                        movementType === 'TOP_UP'
                          ? 'text-[#1F6E5C]'
                          : movementType === 'TRANSFER_OUT'
                            ? 'text-[#9A5B1E]'
                            : 'text-[#B83B4A]'
                      }`}
                    >
                      {movementType === 'TOP_UP' ? '+' : '−'}
                      {formatRupiah(adjustAmount)}
                    </div>
                  </div>
                  <div>
                    <div className="font-sans text-[#475569]">Approved Baru</div>
                    <div
                      className={`font-bold text-sm mt-0.5 ${
                        isOverBalance ? 'text-[#B83B4A]' : 'text-[#2B5B8C]'
                      }`}
                    >
                      {formatRupiah(previewFinalAmount)}
                    </div>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="src-reason"
                    className="block text-sm font-semibold text-[#172033] mb-1.5"
                  >
                    Alasan *
                  </label>
                  <input
                    id="src-reason"
                    type="text"
                    required
                    maxLength={FIELD_LIMITS.reason}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Contoh: Realokasi ke event Q2"
                    className="w-full px-3.5 py-2.5 text-[15px] border border-[#CBD5E1] rounded-xl focus:outline-none focus:border-[#2B5B8C]"
                  />
                </div>
              </>
            )
          )}

          {error && (
            <div className="flex items-start gap-2 text-sm text-[#B83B4A] bg-[#FDEEEF] border border-[#F0C3C8] rounded-xl px-4 py-3">
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="pt-4 border-t border-[#DCE3EC] flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2.5 text-sm font-semibold text-[#334155] border border-[#CBD5E1] hover:bg-slate-50 rounded-xl transition-colors cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting || isOverBalance}
              className="px-6 py-2.5 text-sm font-semibold text-white bg-[#2B5B8C] hover:bg-[#224A72] disabled:opacity-50 rounded-xl transition-colors cursor-pointer"
            >
              {submitting ? 'Menyimpan...' : 'Simpan'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
