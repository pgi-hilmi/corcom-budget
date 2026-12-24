import { useState, type FormEvent } from 'react';
import { AlertCircle, ArrowRight, Link2, X } from 'lucide-react';
import {
  FIELD_LIMITS,
  STATUS_LABELS,
  type BudgetEntry,
  type BudgetStatus,
  type QuotationFormInput,
  type QuotationItem,
  type QuotationRevisionInput,
} from '../types/budget';
import {
  formatDateRangeShort,
  formatRupiah,
  formatShortDate,
  parseRupiahInput,
} from '../utils/budgetMath';

interface QuotationModalProps {
  parentSp: BudgetEntry;
  parentSource?: import('../types/budget').BudgetSource | null;
  existingActualTotal?: number;
  editingItem?: QuotationItem | null;
  defaultChangedBy: string;
  onClose: () => void;
  onCreate: (input: QuotationFormInput) => Promise<void> | void;
  onRevise: (item: QuotationItem, input: QuotationRevisionInput) => Promise<void> | void;
}

export function QuotationModal({
  parentSp,
  parentSource,
  existingActualTotal = 0,
  editingItem,
  defaultChangedBy,
  onClose,
  onCreate,
  onRevise,
}: QuotationModalProps) {
  const isRevise = Boolean(editingItem);

  const [activityName, setActivityName] = useState(editingItem?.activityName ?? '');
  const [vendor, setVendor] = useState(editingItem?.vendor ?? '');
  const [quotationNumber, setQuotationNumber] = useState(editingItem?.quotationNumber ?? '');
  const [poNumber, setPoNumber] = useState(editingItem?.poNumber ?? '');
  const [eApprovalNumber, setEApprovalNumber] = useState(editingItem?.eApprovalNumber ?? '');
  const [amountRaw, setAmountRaw] = useState(
    editingItem && editingItem.amount > 0 ? String(editingItem.amount) : ''
  );
  const [status, setStatus] = useState<BudgetStatus>(editingItem?.status ?? 'QUOTATION');
  const [notes, setNotes] = useState(editingItem?.notes ?? '');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const amount = parseRupiahInput(amountRaw);
  const amountChanged = isRevise && editingItem && amount !== editingItem.amount;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!activityName.trim()) {
      setError('Isi perintilan / nama activity wajib diisi.');
      return;
    }
    if (amount <= 0) {
      setError('Amount Quotation / PO / E-Approval wajib lebih dari Rp 0.');
      return;
    }
    if (isRevise && !reason.trim()) {
      setError('Alasan revisi wajib diisi untuk riwayat perubahan.');
      return;
    }

    setSubmitting(true);
    try {
      if (isRevise && editingItem) {
        await onRevise(editingItem, {
          activityName,
          vendor,
          transactionDate: parentSp.transactionDate,
          budgetPeriodStart: parentSp.budgetPeriodStart,
          budgetPeriodEnd: parentSp.budgetPeriodEnd,
          quotationNumber,
          poNumber,
          eApprovalNumber,
          amount,
          status,
          notes,
          reason,
          changedBy: defaultChangedBy,
          source: 'MANUAL',
        });
      } else {
        await onCreate({
          spId: parentSp.id,
          activityName,
          vendor,
          transactionDate: parentSp.transactionDate,
          budgetPeriodStart: parentSp.budgetPeriodStart,
          budgetPeriodEnd: parentSp.budgetPeriodEnd,
          quotationNumber,
          poNumber,
          eApprovalNumber,
          amount,
          status,
          notes,
        });
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan perintilan Quotation.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/35 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="quotation-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-xl shadow-xl my-auto max-h-[92vh] flex flex-col overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 bg-[#F5F4FB] flex items-center justify-between shrink-0">
          <div className="min-w-0">
            <h2 id="quotation-modal-title" className="text-base font-bold text-[#172033]">
              {isRevise ? 'Revisi Activity Aktual' : 'Tambah Activity Aktual (QTN / PO / E-App)'}
            </h2>
            <div className="text-xs text-[#475569] mt-0.5 truncate">
              {parentSource && (
                <>
                  <span className="font-semibold text-[#1F6E5C]">{parentSource.activityName}</span>
                  <span className="mx-1.5 text-[#94A3B8]">→</span>
                </>
              )}
              <span className="font-mono font-semibold text-[#2B5B8C]">{parentSp.spNumber}</span>{' '}
              · {parentSp.activityName}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup form activity"
            className="p-1.5 text-[#475569] hover:text-[#172033] hover:bg-slate-200/70 rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto px-5 py-4 space-y-3.5">
          <div className="rounded-lg bg-[#F5F9FE] border border-[#C9DCF0] px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#334155] tabular-nums">
            <span>
              Tgl SP <strong>{formatShortDate(parentSp.transactionDate)}</strong> · Period{' '}
              {formatDateRangeShort(parentSp.budgetPeriodStart, parentSp.budgetPeriodEnd)}
            </span>
            <span>
              Sisa SP:{' '}
              <strong
                className={
                  parentSp.spAmount - existingActualTotal < 0
                    ? 'text-[#B83B4A]'
                    : 'text-[#1F6E5C]'
                }
              >
                {formatRupiah(parentSp.spAmount - existingActualTotal)}
              </strong>
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="qtn-activity" className="block text-sm font-semibold text-[#334155] mb-1.5">
                Isi Perintilan / Nama Activity *
              </label>
              <input
                id="qtn-activity"
                type="text"
                required
                maxLength={FIELD_LIMITS.activityName}
                value={activityName}
                onChange={(e) => setActivityName(e.target.value)}
                placeholder="Contoh: Sewa Venue & Dokumentasi Kick-Off Event"
                className="w-full px-3.5 py-2.5 text-[15px] border border-slate-300 rounded-xl focus:outline-none focus:border-[#5B5F97]"
              />
            </div>

            <div>
              <label htmlFor="qtn-vendor" className="block text-sm font-semibold text-[#334155] mb-1.5">
                Vendor
              </label>
              <input
                id="qtn-vendor"
                type="text"
                maxLength={FIELD_LIMITS.vendor}
                value={vendor}
                onChange={(e) => setVendor(e.target.value)}
                placeholder="PT Sinar Visual Produksi"
                className="w-full px-3.5 py-2.5 text-[15px] border border-slate-300 rounded-xl focus:outline-none focus:border-[#5B5F97]"
              />
            </div>

            <div>
              <label htmlFor="qtn-status" className="block text-sm font-semibold text-[#334155] mb-1.5">
                Status
              </label>
              <select
                id="qtn-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as BudgetStatus)}
                className="w-full px-3.5 py-2.5 text-[15px] border border-slate-300 rounded-xl bg-white focus:outline-none focus:border-[#5B5F97]"
              >
                {(Object.keys(STATUS_LABELS) as BudgetStatus[]).map((st) => (
                  <option key={st} value={st}>
                    {STATUS_LABELS[st]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="qtn-amount" className="block text-sm font-semibold text-[#4A4E82] mb-1.5">
              {isRevise
                ? 'Amount Revisi Baru (Quotation = PO = E-Approval) — Rp *'
                : 'Amount Quotation (Quotation = PO = E-Approval) — Rp *'}
            </label>
            <input
              id="qtn-amount"
              type="text"
              inputMode="numeric"
              value={amountRaw ? new Intl.NumberFormat('id-ID').format(amount) : ''}
              onChange={(e) => setAmountRaw(e.target.value)}
              placeholder="28.000.000"
              className="w-full px-3.5 py-2.5 text-base font-mono tabular-nums border-2 border-[#C6C3E6] bg-[#F7F6FC] rounded-xl focus:outline-none focus:border-[#5B5F97]"
            />
          </div>

          {/* Sync Preview */}
          <div className="bg-[#F7F6FC] border border-[#D7D5EE] rounded-xl p-4 space-y-2">
            <div className="flex items-center gap-1.5 text-sm font-semibold text-[#4A4E82]">
              <Link2 className="w-4 h-4" />
              Sinkronisasi Otomatis: Quotation = PO = E-Approval
            </div>
            <div className="grid grid-cols-3 gap-2 text-sm font-mono tabular-nums">
              {(['Quotation', 'PO', 'E-Approval'] as const).map((lbl) => (
                <div key={lbl} className="bg-white border border-slate-200 rounded-lg p-2.5">
                  <div className="font-sans text-xs text-[#475569]">{lbl}</div>
                  {amountChanged && editingItem && (
                    <div className="text-xs line-through text-slate-400">
                      {formatRupiah(editingItem.amount)}
                    </div>
                  )}
                  <div className="font-bold text-[#1E293B]">{formatRupiah(amount)}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="qtn-num" className="block text-xs font-semibold text-[#475569] mb-1">
                No. Quotation
              </label>
              <input
                id="qtn-num"
                type="text"
                maxLength={FIELD_LIMITS.docNumber}
                value={quotationNumber}
                onChange={(e) => setQuotationNumber(e.target.value)}
                placeholder="QTN-001"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-xl"
              />
            </div>
            <div>
              <label htmlFor="qtn-po-num" className="block text-xs font-semibold text-[#475569] mb-1">
                No. PO
              </label>
              <input
                id="qtn-po-num"
                type="text"
                maxLength={FIELD_LIMITS.docNumber}
                value={poNumber}
                onChange={(e) => setPoNumber(e.target.value)}
                placeholder="PO-4500..."
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-xl"
              />
            </div>
            <div>
              <label htmlFor="qtn-ea-num" className="block text-xs font-semibold text-[#475569] mb-1">
                No. E-Approval
              </label>
              <input
                id="qtn-ea-num"
                type="text"
                maxLength={FIELD_LIMITS.docNumber}
                value={eApprovalNumber}
                onChange={(e) => setEApprovalNumber(e.target.value)}
                placeholder="EA-PGI-..."
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-xl"
              />
            </div>
          </div>

          {isRevise && (
            <div>
              <label htmlFor="qtn-reason" className="block text-sm font-semibold text-[#1E293B] mb-1.5">
                Alasan Revisi *
              </label>
              <input
                id="qtn-reason"
                type="text"
                required
                maxLength={FIELD_LIMITS.reason}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Contoh: Tambahan unit kamera & revisi harga vendor"
                className="w-full px-3.5 py-2.5 text-[15px] border border-slate-300 rounded-xl"
              />
              {editingItem && activityName.trim() !== editingItem.activityName && (
                <div className="mt-1 text-sm text-[#4A4E82] flex items-center gap-1 flex-wrap">
                  <span className="line-through text-slate-400">{editingItem.activityName}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                  <span className="font-semibold">{activityName.trim()}</span>
                </div>
              )}
            </div>
          )}

          <div>
            <label htmlFor="qtn-notes" className="block text-sm font-semibold text-[#334155] mb-1.5">
              Catatan (opsional)
            </label>
            <textarea
              id="qtn-notes"
              rows={2}
              maxLength={FIELD_LIMITS.notes}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3.5 py-2.5 text-[15px] border border-slate-300 rounded-xl"
            />
          </div>

          {error && (
            <div className="flex items-center gap-2 text-sm text-[#9F2D3A] bg-rose-50 border border-rose-200 rounded-xl px-4 py-3">
              <AlertCircle className="w-5 h-5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2.5 text-[15px] font-semibold text-[#334155] border border-slate-300 hover:bg-slate-50 rounded-xl cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-6 py-2.5 text-[15px] font-semibold text-white bg-[#5B5F97] hover:bg-[#4B4E80] disabled:opacity-60 rounded-xl cursor-pointer"
            >
              {submitting
                ? 'Menyimpan...'
                : isRevise
                  ? 'Simpan Revisi & Catat Riwayat'
                  : 'Simpan Perintilan'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
