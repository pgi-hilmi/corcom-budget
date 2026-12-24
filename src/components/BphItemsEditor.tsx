import { Plus, Trash2 } from 'lucide-react';
import {
  FIELD_LIMITS,
  PPH_OPTIONS,
  type BphLineItemInput,
  type BphPphRate,
  type BphRecipientType,
} from '../types/budget';
import {
  calculateBphTaxBreakdown,
  formatRupiah,
  parseRupiahInput,
} from '../utils/budgetMath';

export interface BphItemDraft {
  id?: string;
  recipientType: BphRecipientType;
  recipientName: string;
  npwp: string;
  ktp: string;
  address: string;
  productName: string;
  qtyRaw: string;
  cogsRaw: string;
  basicPriceRaw: string;
  pphRate: BphPphRate;
}

export function createEmptyBphItemDraft(): BphItemDraft {
  return {
    recipientType: 'PRIBADI',
    recipientName: '',
    npwp: '',
    ktp: '',
    address: '',
    productName: '',
    qtyRaw: '1',
    cogsRaw: '',
    basicPriceRaw: '',
    pphRate: 2.5,
  };
}

export function draftsToBphLineItemInputs(drafts: BphItemDraft[]): BphLineItemInput[] {
  return drafts.map((d) => ({
    id: d.id,
    recipientType: d.recipientType,
    recipientName: d.recipientName.trim(),
    npwp: d.npwp.trim(),
    ktp: d.ktp.trim(),
    address: d.address.trim(),
    productName: d.productName.trim(),
    qty: Math.max(0, Math.round(Number(d.qtyRaw.replace(/[^\d]/g, '')) || 0)),
    cogs: parseRupiahInput(d.cogsRaw),
    basicPrice: parseRupiahInput(d.basicPriceRaw),
    pphRate: d.pphRate,
  }));
}

interface BphItemsEditorProps {
  drafts: BphItemDraft[];
  onChange: (next: BphItemDraft[]) => void;
}

export function BphItemsEditor({ drafts, onChange }: BphItemsEditorProps) {
  const updateItem = (idx: number, patch: Partial<BphItemDraft>) => {
    onChange(drafts.map((item, i) => (i === idx ? { ...item, ...patch } : item)));
  };

  const addItem = () => {
    onChange([...drafts, createEmptyBphItemDraft()]);
  };

  const removeItem = (idx: number) => {
    if (drafts.length <= 1) return;
    onChange(drafts.filter((_, i) => i !== idx));
  };

  const totals = drafts.reduce(
    (acc, d) => {
      const bp = parseRupiahInput(d.basicPriceRaw);
      const cogs = parseRupiahInput(d.cogsRaw);
      const qty = Math.max(0, Math.round(Number(d.qtyRaw.replace(/[^\d]/g, '')) || 0));
      const tax = calculateBphTaxBreakdown(bp, d.pphRate);
      return {
        qty: acc.qty + qty,
        cogs: acc.cogs + cogs,
        basicPrice: acc.basicPrice + bp,
        grossUpPph: acc.grossUpPph + tax.grossUpPph,
        pph: acc.pph + tax.pphAmount,
        ppn: acc.ppn + tax.ppnAmount,
        totalCost: acc.totalCost + tax.totalCost,
      };
    },
    { qty: 0, cogs: 0, basicPrice: 0, grossUpPph: 0, pph: 0, ppn: 0, totalCost: 0 }
  );

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-bold text-[#172033]">
          Daftar Penerima &amp; Produk ({drafts.length} item)
        </span>
        <button
          type="button"
          onClick={addItem}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#9A5B1E] bg-[#FEF4E8] border border-[#F0D2AE] hover:bg-[#FCE8D0] rounded-lg cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          Tambah Penerima / Produk
        </button>
      </div>

      <div className="space-y-3">
        {drafts.map((draft, idx) => {
          const bp = parseRupiahInput(draft.basicPriceRaw);
          const cogs = parseRupiahInput(draft.cogsRaw);
          const tax = calculateBphTaxBreakdown(bp, draft.pphRate);

          return (
            <div
              key={draft.id ?? `draft-${idx}`}
              className="rounded-xl border border-[#DCE3EC] bg-[#FAFBFD] p-3.5 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-bold text-[#9A5B1E]">
                  Item #{idx + 1}
                </span>
                <div className="flex items-center gap-3">
                  <span className="font-mono text-[11px] text-[#475569] tabular-nums">
                    PPh {formatRupiah(tax.pphAmount)} · PPN {formatRupiah(tax.ppnAmount)}
                  </span>
                  {drafts.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeItem(idx)}
                      aria-label={`Hapus item BPH ${idx + 1}`}
                      className="p-1 text-[#64748B] hover:text-[#B83B4A] rounded cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 text-xs">
                <div className="sm:col-span-5">
                  <label className="block font-semibold text-[#334155] mb-1">
                    Nama Penerima *
                  </label>
                  <input
                    type="text"
                    maxLength={FIELD_LIMITS.activityName}
                    value={draft.recipientName}
                    onChange={(e) => updateItem(idx, { recipientName: e.target.value })}
                    placeholder="Nama orang / PT / lembaga"
                    className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-white"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block font-semibold text-[#334155] mb-1">Jenis</label>
                  <select
                    value={draft.recipientType}
                    onChange={(e) =>
                      updateItem(idx, { recipientType: e.target.value as BphRecipientType })
                    }
                    className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-white"
                  >
                    <option value="PRIBADI">Pribadi</option>
                    <option value="PERUSAHAAN_LEMBAGA">Perusahaan</option>
                  </select>
                </div>
                <div className="sm:col-span-4">
                  <label className="block font-semibold text-[#334155] mb-1">Tarif PPh *</label>
                  <select
                    value={draft.pphRate}
                    onChange={(e) => {
                      const nextRate = Number(e.target.value) as BphPphRate;
                      updateItem(idx, {
                        pphRate: nextRate,
                        recipientType: nextRate === 2 ? 'PERUSAHAAN_LEMBAGA' : 'PRIBADI',
                      });
                    }}
                    className="w-full px-2.5 py-2 border border-[#F0D2AE] rounded-lg bg-[#FEF4E8]/60 font-semibold text-[#9A5B1E]"
                  >
                    {PPH_OPTIONS.map((opt) => (
                      <option key={opt.rate} value={opt.rate}>
                        {opt.label} — {opt.shortDesc}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-4">
                  <label className="block font-semibold text-[#334155] mb-1">NPWP</label>
                  <input
                    type="text"
                    maxLength={FIELD_LIMITS.npwp}
                    value={draft.npwp}
                    onChange={(e) => updateItem(idx, { npwp: e.target.value })}
                    placeholder="01.234..."
                    className="w-full px-2.5 py-2 font-mono border border-[#CBD5E1] rounded-lg bg-white"
                  />
                </div>
                <div className="sm:col-span-4">
                  <label className="block font-semibold text-[#334155] mb-1">KTP / NIK</label>
                  <input
                    type="text"
                    maxLength={FIELD_LIMITS.ktp}
                    value={draft.ktp}
                    onChange={(e) => updateItem(idx, { ktp: e.target.value })}
                    placeholder="3174..."
                    className="w-full px-2.5 py-2 font-mono border border-[#CBD5E1] rounded-lg bg-white"
                  />
                </div>
                <div className="sm:col-span-4">
                  <label className="block font-semibold text-[#334155] mb-1">Alamat</label>
                  <input
                    type="text"
                    maxLength={FIELD_LIMITS.address}
                    value={draft.address}
                    onChange={(e) => updateItem(idx, { address: e.target.value })}
                    placeholder="Alamat singkat"
                    className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-white"
                  />
                </div>

                <div className="sm:col-span-4">
                  <label className="block font-semibold text-[#334155] mb-1">
                    Nama Produk *
                  </label>
                  <input
                    type="text"
                    maxLength={FIELD_LIMITS.productName}
                    value={draft.productName}
                    onChange={(e) => updateItem(idx, { productName: e.target.value })}
                    placeholder="AC Split / Microwave / Hair Dryer"
                    className="w-full px-2.5 py-2 border border-[#CBD5E1] rounded-lg bg-white"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-[#334155] mb-1">Qty</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={draft.qtyRaw}
                    onChange={(e) => updateItem(idx, { qtyRaw: e.target.value })}
                    placeholder="1"
                    className="w-full px-2.5 py-2 font-mono border border-[#CBD5E1] rounded-lg bg-white"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block font-semibold text-[#334155] mb-1">COGS (Rp)</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={draft.cogsRaw ? new Intl.NumberFormat('id-ID').format(cogs) : ''}
                    onChange={(e) => updateItem(idx, { cogsRaw: e.target.value })}
                    placeholder="0"
                    className="w-full px-2.5 py-2 font-mono tabular-nums border border-[#CBD5E1] rounded-lg bg-white"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block font-semibold text-[#9A5B1E] mb-1">
                    Basic Price (Rp) *
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={draft.basicPriceRaw ? new Intl.NumberFormat('id-ID').format(bp) : ''}
                    onChange={(e) => updateItem(idx, { basicPriceRaw: e.target.value })}
                    placeholder="1.000.000"
                    className="w-full px-2.5 py-2 font-mono tabular-nums border border-[#F0D2AE] bg-[#FEF4E8]/60 rounded-lg"
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Grand Total Bar */}
      <div className="bg-[#FEF4E8]/80 border border-[#F0D2AE] rounded-xl p-3.5 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono tabular-nums">
        <div>
          <div className="font-sans text-[#475569]">Total Basic ({totals.qty} unit)</div>
          <div className="font-bold text-sm text-[#172033] mt-0.5">
            {formatRupiah(totals.basicPrice)}
          </div>
        </div>
        <div>
          <div className="font-sans text-[#9A5B1E]">Total PPh</div>
          <div className="font-bold text-sm text-[#9A5B1E] mt-0.5">
            {formatRupiah(totals.pph)}
          </div>
        </div>
        <div>
          <div className="font-sans text-[#475569]">Total PPN 11%</div>
          <div className="font-bold text-sm text-[#172033] mt-0.5">
            {formatRupiah(totals.ppn)}
          </div>
        </div>
        <div>
          <div className="font-sans text-[#1F6E5C]">Total Biaya BPH</div>
          <div className="font-bold text-sm text-[#1F6E5C] mt-0.5">
            {formatRupiah(totals.totalCost)}
          </div>
        </div>
      </div>
    </div>
  );
}
