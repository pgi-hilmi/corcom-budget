import ExcelJS from 'exceljs';
import {
  type BphLineItem,
  type BphPphRate,
  type BphRecipientType,
  type BudgetEntry,
  type BudgetSource,
  type BudgetSourceCategory,
  type BudgetStatus,
  type ExcelParsedRow,
  type ExcelUploadMode,
  type QuotationItem,
  type UploadImpactReport,
  type UploadImpactWarning,
  STATUS_LABELS,
} from '../types/budget';
import {
  buildTopUpPeriodLockNote,
  formatRupiah,
  getEffectiveBphItems,
  getFiscalYearBounds,
  getSpActualAmount,
  getSpsForBudgetSource,
  isValidIsoDate,
  mergeQuarterAndLockNotes,
  normalizeSourceCategory,
  parseFlexibleDateOrMonth,
  resolveSpEffectiveQuarter,
} from './budgetMath';

function normalizeHeader(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9\s\+\-\%]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cellToString(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    const y = val.getFullYear();
    const m = String(val.getMonth() + 1).padStart(2, '0');
    const d = String(val.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if ('result' in obj && obj.result !== undefined) return cellToString(obj.result);
    if ('text' in obj && obj.text !== undefined) return String(obj.text).trim();
    if (Array.isArray(obj.richText)) {
      return obj.richText
        .map((part) => String((part as { text?: string }).text ?? ''))
        .join('')
        .trim();
    }
  }
  return String(val).trim();
}

function parseNumberRaw(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw;
  }
  if (
    typeof raw === 'object' &&
    raw !== null &&
    'result' in (raw as Record<string, unknown>)
  ) {
    return parseNumberRaw((raw as Record<string, unknown>).result);
  }
  const str = cellToString(raw);
  if (!str) return 0;
  const isNeg = /^\(.*\)$/.test(str.trim()) || /^\s*-/.test(str) || /-\s*rp/i.test(str);
  const cleaned = str.replace(/[^\d.,]/g, '');
  if (!cleaned) return 0;
  let normalized = cleaned;
  if (/,\d{1,2}$/.test(cleaned) && !/\.\d{1,2}$/.test(cleaned)) {
    normalized = cleaned.replace(/\./g, '').replace(',', '.');
  } else if (/\.\d{1,2}$/.test(cleaned) && (cleaned.match(/,/g) ?? []).length > 0) {
    normalized = cleaned.replace(/,/g, '');
  } else {
    normalized = cleaned.replace(/[.,]/g, '');
  }
  const num = Number(normalized);
  if (!Number.isFinite(num)) return 0;
  return isNeg ? -num : num;
}

function parsePositiveAmount(raw: unknown): number {
  return Math.max(0, Math.round(parseNumberRaw(raw)));
}

function parsePphRateCell(raw: unknown): BphPphRate {
  const str = cellToString(raw).toLowerCase().replace(',', '.').replace('%', '').trim();
  if (str) {
    const parsed = Number(str);
    if (Number.isFinite(parsed)) {
      const pct = parsed > 0 && parsed < 1 ? parsed * 100 : parsed;
      if (Math.abs(pct - 2.5) < 0.1) return 2.5;
      if (Math.abs(pct - 2) < 0.1) return 2;
      if (Math.abs(pct - 5) < 0.1) return 5;
    }
  }
  const num = parseNumberRaw(raw);
  const pct = num > 0 && num < 1 ? num * 100 : num;
  if (Math.abs(pct - 2.5) < 0.1) return 2.5;
  if (Math.abs(pct - 2) < 0.1) return 2;
  if (Math.abs(pct - 5) < 0.1) return 5;
  if (str.includes('2.5')) return 2.5;
  if (str.includes('2')) return 2;
  return 5;
}

function parseSourceCategoryCell(raw: string): BudgetSourceCategory {
  return normalizeSourceCategory(raw);
}

function parseQuarterCell(raw: unknown): 1 | 2 | 3 | 4 {
  const str = cellToString(raw).trim().toUpperCase();
  const match = /([1-4])/.exec(str);
  if (match) return Number(match[1]) as 1 | 2 | 3 | 4;
  return 1;
}

function parseRecipientType(raw: string, rate: BphPphRate): BphRecipientType {
  const lower = raw.toLowerCase();
  if (
    lower.includes('perusahaan') ||
    lower.includes('lembaga') ||
    lower.includes('badan') ||
    lower.includes('pt')
  ) {
    return 'PERUSAHAAN_LEMBAGA';
  }
  if (lower.includes('pribadi') || lower.includes('perorangan') || lower.includes('orang')) {
    return 'PRIBADI';
  }
  return rate === 2 ? 'PERUSAHAAN_LEMBAGA' : 'PRIBADI';
}

export function formatBphIdentityId(
  entry: Pick<BudgetEntry, 'recipientType' | 'npwp' | 'ktp' | 'pphRate'> | Pick<BphLineItem, 'recipientType' | 'npwp' | 'ktp' | 'pphRate'>
): string {
  const isCompany =
    entry.recipientType === 'PERUSAHAAN_LEMBAGA' ||
    (!entry.recipientType && entry.pphRate === 2);
  if (isCompany) {
    return (entry.npwp || entry.ktp || '').trim();
  }
  return (entry.ktp || entry.npwp || '').trim();
}

function splitIdentityId(
  rawId: string,
  rate: BphPphRate
): { npwp: string; ktp: string } {
  const val = rawId.trim();
  if (!val) return { npwp: '', ktp: '' };
  const looksLikeNpwp = /[.\-]/.test(val) || rate === 2;
  if (looksLikeNpwp) {
    return { npwp: val, ktp: '' };
  }
  return { npwp: '', ktp: val };
}

function parseStatusLabel(raw: string): BudgetStatus | undefined {
  const lower = raw.trim().toLowerCase();
  if (!lower) return undefined;
  if (lower.includes('draft')) return 'DRAFT';
  if (lower.includes('paid') || lower.includes('lunas')) return 'PAID';
  if (lower.includes('e-app') || lower.includes('eapp') || lower.includes('approval')) {
    return 'E_APPROVAL';
  }
  if (lower.includes('po')) return 'PO_ISSUED';
  if (lower.includes('quot') || lower.includes('qtn')) return 'QUOTATION';
  return undefined;
}

export function resolveStatusFromLabel(raw?: string): BudgetStatus {
  if (!raw) return 'QUOTATION';
  return parseStatusLabel(raw) ?? 'QUOTATION';
}

type CanonicalField =
  | 'rowNo'
  | 'sourceCode'
  | 'sourceNameRef'
  | 'sourceCategory'
  | 'quarter'
  | 'firstPlanAmount'
  | 'approvedCurrentAmount'
  | 'sourceAdd'
  | 'sourceReduce'
  | 'sourceTransferOut'
  | 'approvedFinalAmount'
  | 'spNumber'
  | 'spNameRef'
  | 'spDate'
  | 'activityName'
  | 'vendor'
  | 'periodStart'
  | 'periodEnd'
  | 'spBaseAmount'
  | 'spTopUp'
  | 'spTopDown'
  | 'spFinalAmount'
  | 'quotationNumber'
  | 'poNumber'
  | 'eApprovalNumber'
  | 'previousAmount'
  | 'revisedAmount'
  | 'cogs'
  | 'basicPrice'
  | 'pphRate'
  | 'recipientType'
  | 'recipientName'
  | 'identityId'
  | 'npwp'
  | 'ktp'
  | 'address'
  | 'productName'
  | 'qty'
  | 'status'
  | 'reason'
  | 'notes';

const HEADER_MATCHERS: Array<{ field: CanonicalField; aliases: string[] }> = [
  { field: 'rowNo', aliases: ['no', 'no urut', 'nomor'] },
  {
    field: 'sourceCode',
    aliases: ['kode source', 'kode source budget', 'source code', 'kode approval', 'no source'],
  },
  {
    field: 'sourceNameRef',
    aliases: ['nama source budget', 'source budget induk', 'nama budget approval', 'induk source'],
  },
  {
    field: 'sourceCategory',
    aliases: [
      'kelompok',
      'kelompok opsional',
      'kelompok (opsional)',
      'source group',
      'group',
      'tag',
      'source budget',
      'kategori source',
      'jenis source',
      'source budget branding sponsorship',
      'branding sponsorship',
      'kategori budget',
    ],
  },
  { field: 'quarter', aliases: ['quarter', 'kuartal', 'q', 'periode quarter'] },
  {
    field: 'firstPlanAmount',
    aliases: ['first plan', 'budget first plan', 'rencana awal', 'plan awal', 'first plan budget'],
  },
  {
    field: 'approvedCurrentAmount',
    aliases: [
      'approved saat ini',
      'budget approval saat ini',
      'budget saat ini',
      'approval awal',
      'nominal approval',
    ],
  },
  { field: 'sourceAdd', aliases: ['tambah +', 'tambah (+)', 'tambah', 'penambahan', 'tambah budget'] },
  { field: 'sourceReduce', aliases: ['kurangi -', 'kurangi (-)', 'kurangi', 'pengurangan'] },
  {
    field: 'sourceTransferOut',
    aliases: ['pindah keluar -', 'pindah keluar (-)', 'pindah keluar', 'realokasi keluar', 'transfer out'],
  },
  {
    field: 'approvedFinalAmount',
    aliases: ['approved final', 'budget approval final', 'final approval', 'budget final'],
  },
  { field: 'spNumber', aliases: ['no sp', 'nomor sp', 'sp number', 'kode sp', 'no sp induk'] },
  { field: 'spNameRef', aliases: ['nama sp', 'nama sp induk', 'sp name', 'induk sp'] },
  {
    field: 'spDate',
    aliases: [
      'tanggal event',
      'tgl event',
      'tanggal pembuatan sp',
      'tgl pembuatan sp',
      'tanggal sp',
      'tgl sp',
      'tanggal bph',
      'tgl bph',
      'tanggal',
      'tgl',
      'date',
      'tanggal transaksi',
    ],
  },
  {
    field: 'activityName',
    aliases: [
      'nama event',
      'event',
      'nama activity',
      'nama aktivitas',
      'activity',
      'aktivitas',
      'isi perintilan activity',
      'isi perintilan / activity',
      'isi perintilan',
      'perintilan',
      'deskripsi',
      'nama item',
      'program',
    ],
  },
  { field: 'vendor', aliases: ['vendor', 'nama vendor', 'supplier', 'rekanan'] },
  {
    field: 'periodStart',
    aliases: ['budget period mulai', 'period mulai', 'periode mulai', 'start date', 'mulai'],
  },
  {
    field: 'periodEnd',
    aliases: [
      'budget period sampai',
      'budget period',
      'period sampai',
      'periode sampai',
      'sampai kapan',
      'end date',
    ],
  },
  {
    field: 'spBaseAmount',
    aliases: ['nominal sp awal', 'sp awal', 'amount sp awal', 'nominal sp', 'sp budget'],
  },
  {
    field: 'spTopUp',
    aliases: ['top up +', 'top up (+)', 'top up', 'topup', 'penambahan sp', 'tambahan sp'],
  },
  {
    field: 'spTopDown',
    aliases: ['top down -', 'top down (-)', 'top down', 'topdown', 'pengurangan sp', 'potongan sp'],
  },
  { field: 'spFinalAmount', aliases: ['sp final', 'nominal sp final', 'final sp', 'total sp final'] },
  { field: 'quotationNumber', aliases: ['no quotation', 'nomor quotation', 'quotation', 'qtn', 'no qtn'] },
  { field: 'poNumber', aliases: ['no po', 'nomor po', 'po', 'po number'] },
  {
    field: 'eApprovalNumber',
    aliases: ['no e approval', 'no e-approval', 'no eapproval', 'nomor e approval', 'e approval', 'no ea'],
  },
  {
    field: 'previousAmount',
    aliases: ['amount sebelumnya', 'nominal sebelumnya', 'amount awal', 'nilai sebelumnya', 'amount'],
  },
  {
    field: 'revisedAmount',
    aliases: ['amount revisi baru', 'amount revisi (baru)', 'amount revisi', 'nominal revisi baru', 'amount baru'],
  },
  { field: 'cogs', aliases: ['cogs', 'hpp', 'harga pokok'] },
  { field: 'basicPrice', aliases: ['basic price', 'harga dasar', 'basic', 'nilai basic price'] },
  {
    field: 'pphRate',
    aliases: [
      'tarif pph %',
      'tarif pph (%)',
      'tarif pph',
      'pph rate',
      'pph %',
      'persen pph',
      'berapa persen',
      'persen',
      'pph',
      '%',
    ],
  },
  {
    field: 'recipientType',
    aliases: ['jenis penerima', 'tipe penerima', 'kategori penerima', 'pribadi perusahaan'],
  },
  {
    field: 'recipientName',
    aliases: ['nama penerima', 'penerima', 'nama penerima pribadi perusahaan lembaga'],
  },
  {
    field: 'identityId',
    aliases: [
      'no ktp npwp penerima',
      'no ktp / npwp penerima',
      'no ktp npwp',
      'ktp npwp penerima',
      'ktp npwp',
      'ktp / npwp',
      'npwp ktp',
    ],
  },
  { field: 'npwp', aliases: ['npwp', 'no npwp', 'nomor npwp'] },
  { field: 'ktp', aliases: ['ktp', 'no ktp', 'nomor ktp', 'nik'] },
  { field: 'address', aliases: ['alamat', 'alamat penerima', 'address'] },
  { field: 'productName', aliases: ['nama produk', 'produk', 'product', 'tipe produk', 'unit'] },
  { field: 'qty', aliases: ['qty', 'jumlah unit', 'kuantitas', 'quantity'] },
  { field: 'status', aliases: ['status', 'tahap', 'progress'] },
  {
    field: 'reason',
    aliases: [
      'tujuan pindah alasan perubahan',
      'tujuan pindah / alasan perubahan',
      'alasan perubahan',
      'alasan top up top down',
      'alasan top up / top down',
      'alasan revisi',
      'alasan',
      'reason',
    ],
  },
  { field: 'notes', aliases: ['catatan', 'notes', 'note', 'keterangan'] },
];

function mapHeaderColumns(headerRow: string[], mode: ExcelUploadMode): Map<CanonicalField, number> {
  const map = new Map<CanonicalField, number>();
  headerRow.forEach((raw, idx) => {
    const norm = normalizeHeader(raw);
    if (!norm) return;
    if (norm === 'amount' || norm === 'nominal') {
      if (mode === 'SOURCE' && !map.has('firstPlanAmount')) {
        map.set('firstPlanAmount', idx);
        return;
      }
      if (mode === 'SP' && !map.has('spBaseAmount')) {
        map.set('spBaseAmount', idx);
        return;
      }
      if (mode === 'QUOTATION' && !map.has('previousAmount')) {
        map.set('previousAmount', idx);
        return;
      }
      if (mode === 'BPH' && !map.has('basicPrice')) {
        map.set('basicPrice', idx);
        return;
      }
    }
    for (const matcher of HEADER_MATCHERS) {
      if (map.has(matcher.field)) continue;
      if (matcher.aliases.some((alias) => normalizeHeader(alias) === norm)) {
        map.set(matcher.field, idx);
        break;
      }
    }
  });
  return map;
}

/**
 * Pure row parser & matcher for the 4-file round-trip workflow:
 * 1. SOURCE (Budget Approval / Source Budget: Branding & Sponsorship)
 * 2. SP (Requires existing Source Budget)
 * 3. QUOTATION / Aktual (Requires existing SP)
 * 4. BPH (Simplified 10-column input file; taxes auto-calculated in dashboard)
 */
export function parseRawUploadMatrix(params: {
  mode: ExcelUploadMode;
  headerRow: string[];
  dataRows: Array<{ rowNumber: number; values: unknown[] }>;
  existingSources?: BudgetSource[];
  existingSpEntries: BudgetEntry[];
  existingQuotations: QuotationItem[];
  existingBphEntries?: BudgetEntry[];
  existingBphItems?: BphLineItem[];
  fiscalYear: number;
}): { rows: ExcelParsedRow[]; missingColumns: string[] } {
  const {
    mode,
    headerRow,
    dataRows,
    existingSources = [],
    existingSpEntries,
    existingQuotations,
    existingBphEntries = [],
    existingBphItems = [],
    fiscalYear,
  } = params;
  const colMap = mapHeaderColumns(headerRow, mode);
  const fyBounds = getFiscalYearBounds(fiscalYear);

  const missingColumns: string[] = [];
  if (mode === 'SOURCE') {
    if (!colMap.has('activityName')) {
      missingColumns.push('Nama Activity');
    }
    if (!colMap.has('firstPlanAmount') && !colMap.has('approvedCurrentAmount') && !colMap.has('approvedFinalAmount')) {
      missingColumns.push('First Plan / Approved Saat Ini');
    }
  } else if (mode === 'SP') {
    if (!colMap.has('activityName') && !colMap.has('spNumber')) {
      missingColumns.push('No SP / Nama Activity');
    }
    if (!colMap.has('spBaseAmount') && !colMap.has('spFinalAmount')) {
      missingColumns.push('Nominal SP Awal');
    }
  } else if (mode === 'QUOTATION') {
    if (!colMap.has('spNumber') && !colMap.has('spNameRef')) {
      missingColumns.push('No SP');
    }
    if (!colMap.has('activityName')) {
      missingColumns.push('Isi Perintilan / Activity');
    }
    if (!colMap.has('previousAmount') && !colMap.has('revisedAmount')) {
      missingColumns.push('Amount Sebelumnya / Amount Revisi (Baru)');
    }
  } else {
    if (!colMap.has('activityName')) {
      missingColumns.push('Nama Event');
    }
    if (!colMap.has('basicPrice')) {
      missingColumns.push('Basic Price');
    }
  }

  const sourceByCode = new Map<string, BudgetSource>();
  const sourceByName = new Map<string, BudgetSource>();
  for (const src of existingSources) {
    if (src.code.trim()) sourceByCode.set(src.code.trim().toLowerCase(), src);
    if (src.activityName.trim()) sourceByName.set(src.activityName.trim().toLowerCase(), src);
  }

  const spByNum = new Map<string, BudgetEntry>();
  const spByName = new Map<string, BudgetEntry>();
  for (const sp of existingSpEntries.filter((e) => e.entryType === 'STANDARD')) {
    if (sp.spNumber.trim()) spByNum.set(sp.spNumber.trim().toLowerCase(), sp);
    if (sp.activityName.trim()) spByName.set(sp.activityName.trim().toLowerCase(), sp);
  }

  const qtnByNum = new Map<string, QuotationItem>();
  for (const q of existingQuotations) {
    if (q.quotationNumber.trim()) qtnByNum.set(q.quotationNumber.trim().toLowerCase(), q);
  }

  const bphByEa = new Map<string, BudgetEntry>();
  const bphByNameDate = new Map<string, BudgetEntry>();
  const bphByName = new Map<string, BudgetEntry>();
  for (const b of existingBphEntries.filter((e) => e.entryType === 'BPH')) {
    if (b.eApprovalNumber.trim()) bphByEa.set(b.eApprovalNumber.trim().toLowerCase(), b);
    if (b.activityName.trim()) {
      const nameKey = b.activityName.trim().toLowerCase();
      bphByName.set(nameKey, b);
      bphByNameDate.set(`${nameKey}|${b.transactionDate}`, b);
    }
  }
  const usedBphItemIds = new Set<string>();

  const getStr = (values: unknown[], field: CanonicalField): string => {
    const idx = colMap.get(field);
    if (idx === undefined) return '';
    return cellToString(values[idx]);
  };
  const getRaw = (values: unknown[], field: CanonicalField): unknown => {
    const idx = colMap.get(field);
    if (idx === undefined) return undefined;
    return values[idx];
  };

  const rows: ExcelParsedRow[] = [];

  for (const rawRow of dataRows) {
    const values = rawRow.values;
    if (values.every((v) => cellToString(v) === '')) continue;

    /* ==================== MODE 1: SOURCE BUDGET (BUDGET APPROVAL) ==================== */
    if (mode === 'SOURCE') {
      const sourceCode = getStr(values, 'sourceCode');
      const quarterRaw = getRaw(values, 'quarter');
      const sourceCatRaw = getStr(values, 'sourceCategory');
      const activityName = getStr(values, 'activityName');
      const firstPlanRaw = getRaw(values, 'firstPlanAmount');
      const approvedCurrRaw = getRaw(values, 'approvedCurrentAmount');
      const sourceAddRaw = getRaw(values, 'sourceAdd');
      const sourceReduceRaw = getRaw(values, 'sourceReduce');
      const sourceTransferRaw = getRaw(values, 'sourceTransferOut');
      const approvedFinalRaw = getRaw(values, 'approvedFinalAmount');
      const reason = getStr(values, 'reason');
      const notes = getStr(values, 'notes');

      if (
        sourceCode.toUpperCase() === 'TOTAL' ||
        activityName.toUpperCase().startsWith('TOTAL ')
      ) {
        continue;
      }

      const quarter = parseQuarterCell(quarterRaw);
      const sourceCategory = parseSourceCategoryCell(sourceCatRaw);
      const firstPlanAmount = parsePositiveAmount(firstPlanRaw);
      const approvedCurr = parsePositiveAmount(approvedCurrRaw);
      const sourceAdd = parsePositiveAmount(sourceAddRaw);
      const sourceReduce = parsePositiveAmount(sourceReduceRaw);
      const sourceTransferOut = parsePositiveAmount(sourceTransferRaw);
      const approvedFinalCell = parsePositiveAmount(approvedFinalRaw);

      const hasCurr = cellToString(approvedCurrRaw) !== '';
      const baseAmount = hasCurr ? approvedCurr : firstPlanAmount;
      const computedFinal =
        hasCurr || sourceAdd > 0 || sourceReduce > 0 || sourceTransferOut > 0
          ? Math.max(0, baseAmount + sourceAdd - sourceReduce - sourceTransferOut)
          : approvedFinalCell || firstPlanAmount;

      const matched =
        (sourceCode ? sourceByCode.get(sourceCode.toLowerCase()) : undefined) ??
        (activityName ? sourceByName.get(activityName.toLowerCase()) : undefined);

      if (matched) {
        const nextActivity = activityName || matched.activityName;
        const nextQuarter = cellToString(quarterRaw) ? quarter : matched.quarter;
        const nextCat = colMap.has('sourceCategory') ? sourceCategory : matched.sourceCategory;
        const nextNotes = colMap.has('notes') ? notes : matched.notes;

        // Validate transfer/reduce doesn't exceed current
        if (sourceReduce + sourceTransferOut > matched.currentAmount + sourceAdd) {
          rows.push({
            rowNumber: rawRow.rowNumber,
            action: 'ERROR',
            errorMessage: `Pengurangan / pindah keluar melebihi saldo Approved saat ini (${matched.currentAmount.toLocaleString('id-ID')}).`,
            matchedId: matched.id,
            budgetSourceCode: sourceCode || matched.code,
            sourceCategory: nextCat,
            quarter: nextQuarter,
            firstPlanAmount: matched.firstPlanAmount,
            sourceAdd,
            sourceReduce,
            sourceTransferOut,
            monthRaw: `Q${nextQuarter}`,
            transactionDate: `${fiscalYear}-04-15`,
            budgetPeriodStart: fyBounds.start,
            budgetPeriodEnd: fyBounds.end,
            spNumber: '',
            activityName: nextActivity,
            category: nextCat || 'Umum',
            vendor: '',
            amount: computedFinal,
            oldAmount: matched.currentAmount,
            quotationNumber: '',
            poNumber: '',
            eApprovalNumber: '',
            notes: nextNotes,
            reason,
          });
          continue;
        }

        const isChanged =
          computedFinal !== matched.currentAmount ||
          sourceAdd > 0 ||
          sourceReduce > 0 ||
          sourceTransferOut > 0 ||
          nextActivity !== matched.activityName ||
          nextQuarter !== matched.quarter ||
          nextCat !== matched.sourceCategory ||
          nextNotes !== matched.notes;

        const defaultReason =
          sourceTransferOut > 0
            ? 'Pindah keluar Source Budget via Upload Excel'
            : sourceAdd > 0
              ? 'Tambah Source Budget via Upload Excel'
              : sourceReduce > 0
                ? 'Kurangi Source Budget via Upload Excel'
                : 'Pembaruan Budget Approval via Upload Excel';

        rows.push({
          rowNumber: rawRow.rowNumber,
          action: isChanged ? 'UPDATE' : 'UNCHANGED',
          matchedId: matched.id,
          budgetSourceCode: sourceCode || matched.code,
          budgetSourceName: nextActivity,
          sourceCategory: nextCat,
          quarter: nextQuarter,
          firstPlanAmount: matched.firstPlanAmount,
          sourceAdd,
          sourceReduce,
          sourceTransferOut,
          transferTargetName: sourceTransferOut > 0 ? reason || 'Pos Luar' : '',
          monthRaw: `Q${nextQuarter}`,
          transactionDate: `${fiscalYear}-04-15`,
          budgetPeriodStart: fyBounds.start,
          budgetPeriodEnd: fyBounds.end,
          spNumber: '',
          activityName: nextActivity,
          category: nextCat || 'Umum',
          vendor: '',
          amount: computedFinal,
          oldAmount: matched.currentAmount,
          oldActivityName: matched.activityName,
          quotationNumber: '',
          poNumber: '',
          eApprovalNumber: '',
          notes: nextNotes,
          reason: reason || defaultReason,
        });
        continue;
      }

      // CREATE new Source Budget
      const newPlan = firstPlanAmount > 0 ? firstPlanAmount : computedFinal;
      if (!activityName) {
        rows.push({
          rowNumber: rawRow.rowNumber,
          action: 'ERROR',
          errorMessage: 'Nama Activity Source Budget wajib diisi.',
          budgetSourceCode: sourceCode,
          sourceCategory,
          quarter,
          firstPlanAmount: newPlan,
          monthRaw: `Q${quarter}`,
          transactionDate: `${fiscalYear}-04-15`,
          budgetPeriodStart: fyBounds.start,
          budgetPeriodEnd: fyBounds.end,
          spNumber: '',
          activityName: '',
          category: sourceCategory || 'Umum',
          vendor: '',
          amount: newPlan,
          quotationNumber: '',
          poNumber: '',
          eApprovalNumber: '',
          notes,
          reason: reason || 'Input Budget Approval baru via Upload Excel',
        });
        continue;
      }
      if (newPlan <= 0) {
        rows.push({
          rowNumber: rawRow.rowNumber,
          action: 'ERROR',
          errorMessage: 'Nominal First Plan / Budget Approval harus lebih dari Rp 0.',
          budgetSourceCode: sourceCode,
          sourceCategory,
          quarter,
          firstPlanAmount: 0,
          monthRaw: `Q${quarter}`,
          transactionDate: `${fiscalYear}-04-15`,
          budgetPeriodStart: fyBounds.start,
          budgetPeriodEnd: fyBounds.end,
          spNumber: '',
          activityName,
          category: sourceCategory || 'Umum',
          vendor: '',
          amount: 0,
          quotationNumber: '',
          poNumber: '',
          eApprovalNumber: '',
          notes,
          reason: reason || 'Input Budget Approval baru via Upload Excel',
        });
        continue;
      }

      rows.push({
        rowNumber: rawRow.rowNumber,
        action: 'CREATE',
        budgetSourceCode: sourceCode,
        budgetSourceName: activityName,
        sourceCategory,
        quarter,
        firstPlanAmount: newPlan,
        sourceAdd,
        sourceReduce,
        sourceTransferOut,
        monthRaw: `Q${quarter}`,
        transactionDate: `${fiscalYear}-04-15`,
        budgetPeriodStart: fyBounds.start,
        budgetPeriodEnd: fyBounds.end,
        spNumber: '',
        activityName,
        category: sourceCategory || 'Umum',
        vendor: '',
        amount: computedFinal > 0 ? computedFinal : newPlan,
        quotationNumber: '',
        poNumber: '',
        eApprovalNumber: '',
        notes,
        reason: reason || 'Input Budget Approval baru via Upload Excel',
      });
      continue;
    }

    /* ========================== MODE 2: SP (REQUIRES SOURCE BUDGET) ========================== */
    if (mode === 'SP') {
      const spNumber = getStr(values, 'spNumber');
      const sourceCodeRef = getStr(values, 'sourceCode');
      const sourceNameRef = getStr(values, 'sourceNameRef');
      const spDateRaw = getStr(values, 'spDate');
      const activityName = getStr(values, 'activityName');
      const periodStartRaw = getStr(values, 'periodStart');
      const periodEndRaw = getStr(values, 'periodEnd');
      const spBaseRaw = getRaw(values, 'spBaseAmount');
      const spTopUpRaw = getRaw(values, 'spTopUp');
      const spTopDownRaw = getRaw(values, 'spTopDown');
      const spFinalRaw = getRaw(values, 'spFinalAmount');
      const reason = getStr(values, 'reason');
      const notes = getStr(values, 'notes');

      if (
        spNumber.toUpperCase() === 'TOTAL' ||
        activityName.toUpperCase().startsWith('TOTAL ')
      ) {
        continue;
      }

      const spBaseAmount = parsePositiveAmount(spBaseRaw);
      const spTopUp = parsePositiveAmount(spTopUpRaw);
      const spTopDown = parsePositiveAmount(spTopDownRaw);
      const netDelta = spTopUp - spTopDown;
      const spFinalCell = parsePositiveAmount(spFinalRaw);
      const hasBase = cellToString(spBaseRaw) !== '';

      const computedFinal =
        hasBase || spTopUp > 0 || spTopDown > 0
          ? Math.max(0, spBaseAmount + spTopUp - spTopDown)
          : spFinalCell;

      const parsedDate =
        parseFlexibleDateOrMonth(spDateRaw, fiscalYear) ??
        (isValidIsoDate(periodStartRaw) ? periodStartRaw : `${fiscalYear}-04-15`);
      const periodStart = parseFlexibleDateOrMonth(periodStartRaw, fiscalYear) ?? parsedDate;
      const periodEnd = parseFlexibleDateOrMonth(periodEndRaw, fiscalYear) ?? fyBounds.end;

      const matched =
        (spNumber ? spByNum.get(spNumber.toLowerCase()) : undefined) ??
        (activityName ? spByName.get(activityName.toLowerCase()) : undefined);

      // Resolve Source Budget: match by Kode Source -> Nama Source Budget -> exact SP Activity Name
      let matchedSource: BudgetSource | undefined =
        (sourceCodeRef ? sourceByCode.get(sourceCodeRef.toLowerCase()) : undefined) ??
        (sourceNameRef ? sourceByName.get(sourceNameRef.toLowerCase()) : undefined) ??
        (sourceCodeRef ? sourceByName.get(sourceCodeRef.toLowerCase()) : undefined) ??
        (activityName ? sourceByName.get(activityName.toLowerCase()) : undefined);

      if (!matchedSource && matched?.budgetSourceId) {
        matchedSource = existingSources.find((s) => s.id === matched.budgetSourceId);
      }

      const qInfo = resolveSpEffectiveQuarter({
        activityName: activityName || matched?.activityName || '',
        transactionDate: spDateRaw ? parsedDate : (matched?.transactionDate ?? parsedDate),
      });

      if (matched) {
        const nextActivity = activityName || matched.activityName;
        const incomingDate = spDateRaw ? parsedDate : matched.transactionDate;
        const nextPeriodStart = periodStartRaw ? periodStart : matched.budgetPeriodStart;
        const nextPeriodEnd = periodEndRaw ? periodEnd : matched.budgetPeriodEnd;
        const nextNotes = colMap.has('notes') ? notes : matched.notes;
        const nextSourceId = matchedSource?.id ?? matched.budgetSourceId ?? '';
        const nextSourceCat = matchedSource?.sourceCategory ?? matched.sourceCategory;
        const finalSp =
          hasBase || spTopUp > 0 || spTopDown > 0 || spFinalCell > 0
            ? computedFinal
            : matched.spAmount;
        const delta = finalSp - matched.spAmount;
        const isTopUpOrTopDown = delta !== 0;

        // Lock SP placement to original create date when Top Up / Top Down occurs
        const effectiveDate = isTopUpOrTopDown ? matched.transactionDate : incomingDate;
        const effectiveQInfo = resolveSpEffectiveQuarter({
          activityName: nextActivity,
          transactionDate: effectiveDate,
        });
        const lockNote = isTopUpOrTopDown
          ? buildTopUpPeriodLockNote({
              originalDate: matched.transactionDate,
              incomingDate,
              delta,
            })
          : '';
        const combinedQuarterNote = mergeQuarterAndLockNotes(
          effectiveQInfo.quarterNote,
          lockNote
        );

        const isChanged =
          finalSp !== matched.spAmount ||
          nextActivity !== matched.activityName ||
          effectiveDate !== matched.transactionDate ||
          nextPeriodStart !== matched.budgetPeriodStart ||
          nextPeriodEnd !== matched.budgetPeriodEnd ||
          nextNotes !== matched.notes ||
          nextSourceId !== (matched.budgetSourceId ?? '');

        const defaultReason =
          delta > 0
            ? 'Top Up SP via Upload Excel'
            : delta < 0
              ? 'Top Down SP via Upload Excel'
              : 'Pembaruan data SP via Upload Excel';

        rows.push({
          rowNumber: rawRow.rowNumber,
          action: isChanged ? 'UPDATE' : 'UNCHANGED',
          matchedId: matched.id,
          matchedSourceId: nextSourceId,
          budgetSourceCode: matchedSource?.code ?? sourceCodeRef,
          budgetSourceName: matchedSource?.activityName ?? sourceNameRef,
          sourceCategory: nextSourceCat,
          monthRaw: effectiveDate,
          transactionDate: effectiveDate,
          budgetPeriodStart: nextPeriodStart,
          budgetPeriodEnd: nextPeriodEnd,
          spNumber: spNumber || matched.spNumber,
          activityName: nextActivity,
          category: 'SP',
          vendor: matched.vendor || 'Multi Vendor',
          spBaseAmount: spBaseAmount || matched.spAmount,
          spTopUp,
          spTopDown,
          spAdjustment: delta,
          quarterNote: combinedQuarterNote,
          amount: finalSp,
          oldAmount: matched.spAmount,
          oldActivityName: matched.activityName,
          quotationNumber: '',
          poNumber: '',
          eApprovalNumber: '',
          notes: nextNotes,
          reason: reason || defaultReason,
        });
        continue;
      }

      // Enforce Source Budget prerequisite for new SP!
      if (!matchedSource) {
        rows.push({
          rowNumber: rawRow.rowNumber,
          action: 'ERROR',
          errorMessage: `Wajib ada Source Budget terlebih dahulu! Source "${sourceCodeRef || sourceNameRef || activityName || '(kosong)'}" tidak ditemukan di daftar Budget Approval.`,
          budgetSourceCode: sourceCodeRef,
          budgetSourceName: sourceNameRef,
          monthRaw: parsedDate,
          transactionDate: parsedDate,
          budgetPeriodStart: periodStart,
          budgetPeriodEnd: periodEnd,
          spNumber,
          activityName,
          category: 'SP',
          vendor: 'Multi Vendor',
          spBaseAmount,
          spTopUp,
          spTopDown,
          spAdjustment: netDelta,
          quarterNote: qInfo.quarterNote,
          amount: computedFinal,
          quotationNumber: '',
          poNumber: '',
          eApprovalNumber: '',
          notes,
          reason: reason || 'Input SP baru via Upload Excel',
        });
        continue;
      }

      if (!activityName) {
        rows.push({
          rowNumber: rawRow.rowNumber,
          action: 'ERROR',
          errorMessage: 'Nama Activity SP wajib diisi untuk SP baru.',
          matchedSourceId: matchedSource.id,
          budgetSourceCode: matchedSource.code,
          budgetSourceName: matchedSource.activityName,
          sourceCategory: matchedSource.sourceCategory,
          monthRaw: parsedDate,
          transactionDate: parsedDate,
          budgetPeriodStart: periodStart,
          budgetPeriodEnd: periodEnd,
          spNumber,
          activityName: '',
          category: 'SP',
          vendor: 'Multi Vendor',
          spBaseAmount,
          spTopUp,
          spTopDown,
          spAdjustment: netDelta,
          quarterNote: qInfo.quarterNote,
          amount: computedFinal,
          quotationNumber: '',
          poNumber: '',
          eApprovalNumber: '',
          notes,
          reason: reason || 'Input SP baru via Upload Excel',
        });
        continue;
      }
      if (computedFinal <= 0) {
        rows.push({
          rowNumber: rawRow.rowNumber,
          action: 'ERROR',
          errorMessage: 'Nominal SP Final harus lebih dari Rp 0.',
          matchedSourceId: matchedSource.id,
          budgetSourceCode: matchedSource.code,
          budgetSourceName: matchedSource.activityName,
          sourceCategory: matchedSource.sourceCategory,
          monthRaw: parsedDate,
          transactionDate: parsedDate,
          budgetPeriodStart: periodStart,
          budgetPeriodEnd: periodEnd,
          spNumber,
          activityName,
          category: 'SP',
          vendor: 'Multi Vendor',
          spBaseAmount,
          spTopUp,
          spTopDown,
          spAdjustment: netDelta,
          quarterNote: qInfo.quarterNote,
          amount: 0,
          quotationNumber: '',
          poNumber: '',
          eApprovalNumber: '',
          notes,
          reason: reason || 'Input SP baru via Upload Excel',
        });
        continue;
      }

      rows.push({
        rowNumber: rawRow.rowNumber,
        action: 'CREATE',
        matchedSourceId: matchedSource.id,
        budgetSourceCode: matchedSource.code,
        budgetSourceName: matchedSource.activityName,
        sourceCategory: matchedSource.sourceCategory,
        monthRaw: parsedDate,
        transactionDate: parsedDate,
        budgetPeriodStart: periodStart,
        budgetPeriodEnd: periodEnd,
        spNumber,
        activityName,
        category: 'SP',
        vendor: 'Multi Vendor',
        spBaseAmount,
        spTopUp,
        spTopDown,
        spAdjustment: netDelta,
        quarterNote: qInfo.quarterNote,
        amount: computedFinal,
        quotationNumber: '',
        poNumber: '',
        eApprovalNumber: '',
        notes,
        reason: reason || 'Input SP baru via Upload Excel',
      });
      continue;
    }

    /* ======================= MODE 3: AKTUAL (QTN/PO/EA) ======================= */
    if (mode === 'QUOTATION') {
      const spNumber = getStr(values, 'spNumber');
      const spNameRef = getStr(values, 'spNameRef');
      const quotationNumber = getStr(values, 'quotationNumber');
      const poNumber = getStr(values, 'poNumber');
      const eApprovalNumber = getStr(values, 'eApprovalNumber');
      const activityName = getStr(values, 'activityName');
      const vendor = getStr(values, 'vendor');
      const prevAmtRaw = getRaw(values, 'previousAmount');
      const revAmtRaw = getRaw(values, 'revisedAmount');
      const statusLabel = getStr(values, 'status');
      const reason = getStr(values, 'reason');
      const notes = getStr(values, 'notes');

      if (spNumber.toUpperCase() === 'TOTAL') continue;

      const prevAmount = parsePositiveAmount(prevAmtRaw);
      const hasRevisedCell = cellToString(revAmtRaw) !== '';
      const revisedAmount = parsePositiveAmount(revAmtRaw);

      const parentSp =
        (spNumber ? spByNum.get(spNumber.toLowerCase()) : undefined) ??
        (spNameRef ? spByName.get(spNameRef.toLowerCase()) : undefined) ??
        (spNumber ? spByName.get(spNumber.toLowerCase()) : undefined);

      let matchedQtn = quotationNumber ? qtnByNum.get(quotationNumber.toLowerCase()) : undefined;
      if (!matchedQtn && activityName) {
        matchedQtn = existingQuotations.find(
          (q) =>
            q.activityName.toLowerCase() === activityName.toLowerCase() &&
            (!parentSp || q.spId === parentSp.id)
        );
      }

      if (matchedQtn) {
        const ownerSp = existingSpEntries.find((e) => e.id === matchedQtn!.spId) ?? parentSp;
        const effectiveAmount =
          hasRevisedCell && revisedAmount > 0
            ? revisedAmount
            : prevAmount > 0 && prevAmount !== matchedQtn.amount
              ? prevAmount
              : matchedQtn.amount;

        const nextActivity = activityName || matchedQtn.activityName;
        const nextVendor = vendor || matchedQtn.vendor;
        const nextQtnNum = quotationNumber || matchedQtn.quotationNumber;
        const nextPoNum = poNumber || matchedQtn.poNumber;
        const nextEaNum = eApprovalNumber || matchedQtn.eApprovalNumber;
        const nextNotes = colMap.has('notes') ? notes : matchedQtn.notes;
        const parsedStatus = parseStatusLabel(statusLabel);
        const nextStatus = parsedStatus ?? matchedQtn.status;

        const isChanged =
          effectiveAmount !== matchedQtn.amount ||
          nextActivity !== matchedQtn.activityName ||
          nextVendor !== matchedQtn.vendor ||
          nextPoNum !== matchedQtn.poNumber ||
          nextEaNum !== matchedQtn.eApprovalNumber ||
          nextStatus !== matchedQtn.status ||
          nextNotes !== matchedQtn.notes;

        rows.push({
          rowNumber: rawRow.rowNumber,
          action: isChanged ? 'UPDATE' : 'UNCHANGED',
          matchedId: matchedQtn.id,
          matchedParentSpId: matchedQtn.spId,
          matchedParentSpName: ownerSp?.activityName ?? spNameRef ?? 'SP',
          monthRaw: ownerSp?.transactionDate ?? matchedQtn.transactionDate,
          transactionDate: ownerSp?.transactionDate ?? matchedQtn.transactionDate,
          budgetPeriodStart: ownerSp?.budgetPeriodStart ?? matchedQtn.budgetPeriodStart,
          budgetPeriodEnd: ownerSp?.budgetPeriodEnd ?? matchedQtn.budgetPeriodEnd,
          spNumber: ownerSp?.spNumber ?? spNumber,
          activityName: nextActivity,
          category: 'SP',
          vendor: nextVendor,
          previousAmount: matchedQtn.amount,
          oldAmount: matchedQtn.amount,
          oldActivityName: matchedQtn.activityName,
          amount: effectiveAmount,
          quotationNumber: nextQtnNum,
          poNumber: nextPoNum,
          eApprovalNumber: nextEaNum,
          statusLabel: STATUS_LABELS[nextStatus],
          notes: nextNotes,
          reason:
            reason ||
            (effectiveAmount !== matchedQtn.amount
              ? 'Revisi nominal Aktual via Upload Excel (QTN/PO/E-App ikut sinkron)'
              : 'Pembaruan detail Aktual via Upload Excel'),
        });
        continue;
      }

      const newAmount = hasRevisedCell && revisedAmount > 0 ? revisedAmount : prevAmount;
      if (!parentSp) {
        rows.push({
          rowNumber: rawRow.rowNumber,
          action: 'ERROR',
          errorMessage: `Wajib ada SP terlebih dahulu! SP "${spNumber || spNameRef || '(kosong)'}" tidak ditemukan.`,
          monthRaw: '',
          transactionDate: `${fiscalYear}-04-15`,
          budgetPeriodStart: `${fiscalYear}-04-15`,
          budgetPeriodEnd: fyBounds.end,
          spNumber,
          activityName,
          category: 'SP',
          vendor,
          previousAmount: prevAmount,
          amount: newAmount,
          quotationNumber,
          poNumber,
          eApprovalNumber,
          statusLabel,
          notes,
          reason: reason || 'Tambah Aktual baru via Upload Excel',
        });
        continue;
      }
      if (!activityName || newAmount <= 0) {
        rows.push({
          rowNumber: rawRow.rowNumber,
          action: 'ERROR',
          errorMessage: !activityName
            ? 'Isi Perintilan / Activity wajib diisi.'
            : 'Isi nominal Aktual lebih dari Rp 0.',
          monthRaw: parentSp.transactionDate,
          transactionDate: parentSp.transactionDate,
          budgetPeriodStart: parentSp.budgetPeriodStart,
          budgetPeriodEnd: parentSp.budgetPeriodEnd,
          spNumber: parentSp.spNumber,
          activityName,
          category: 'SP',
          vendor,
          previousAmount: prevAmount,
          amount: newAmount,
          quotationNumber,
          poNumber,
          eApprovalNumber,
          statusLabel,
          notes,
          reason: reason || 'Tambah Aktual baru via Upload Excel',
        });
        continue;
      }

      const parsedStatus = parseStatusLabel(statusLabel) ?? 'QUOTATION';
      rows.push({
        rowNumber: rawRow.rowNumber,
        action: 'CREATE',
        matchedParentSpId: parentSp.id,
        matchedParentSpName: parentSp.activityName,
        monthRaw: parentSp.transactionDate,
        transactionDate: parentSp.transactionDate,
        budgetPeriodStart: parentSp.budgetPeriodStart,
        budgetPeriodEnd: parentSp.budgetPeriodEnd,
        spNumber: parentSp.spNumber,
        activityName,
        category: 'SP',
        vendor,
        previousAmount: 0,
        amount: newAmount,
        quotationNumber,
        poNumber,
        eApprovalNumber,
        statusLabel: STATUS_LABELS[parsedStatus],
        notes,
        reason: reason || 'Tambah Aktual baru via Upload Excel',
      });
      continue;
    }

    /* ================= MODE 4: BPH (MULTI-ITEM 10-COLUMN INPUT) ================= */
    const eApprovalNumber = getStr(values, 'eApprovalNumber');
    const bphDateRaw = getStr(values, 'spDate');
    const activityName = getStr(values, 'activityName');
    const recipientTypeRaw = getStr(values, 'recipientType');
    const recipientName = getStr(values, 'recipientName');
    const identityId = getStr(values, 'identityId');
    const npwpLegacy = getStr(values, 'npwp');
    const ktpLegacy = getStr(values, 'ktp');
    const address = getStr(values, 'address');
    const productName = getStr(values, 'productName');
    const qty = parsePositiveAmount(getRaw(values, 'qty'));
    const cogs = parsePositiveAmount(getRaw(values, 'cogs'));
    const basicPrice = parsePositiveAmount(getRaw(values, 'basicPrice'));
    const pphRate = parsePphRateCell(getRaw(values, 'pphRate'));
    const recipientType = parseRecipientType(recipientTypeRaw, pphRate);
    const statusLabel = getStr(values, 'status');
    const reason = getStr(values, 'reason');
    const notes = getStr(values, 'notes');

    if (
      eApprovalNumber.toUpperCase() === 'TOTAL' ||
      activityName.toUpperCase() === 'TOTAL' ||
      activityName.toUpperCase().startsWith('TOTAL ')
    ) {
      continue;
    }

    const parsedDate = parseFlexibleDateOrMonth(bphDateRaw, fiscalYear) ?? `${fiscalYear}-04-15`;
    const nameKey = activityName.trim().toLowerCase();
    const matchedBph =
      (eApprovalNumber ? bphByEa.get(eApprovalNumber.toLowerCase()) : undefined) ??
      (nameKey ? bphByNameDate.get(`${nameKey}|${parsedDate}`) : undefined) ??
      (nameKey ? bphByName.get(nameKey) : undefined);

    if (matchedBph) {
      const parentItems = getEffectiveBphItems(matchedBph, existingBphItems);
      const recKey = recipientName.trim().toLowerCase();
      const prodKey = productName.trim().toLowerCase();
      const matchedItem =
        parentItems.find(
          (it) =>
            !usedBphItemIds.has(it.id) &&
            it.recipientName.trim().toLowerCase() === recKey &&
            it.productName.trim().toLowerCase() === prodKey
        ) ??
        parentItems.find(
          (it) =>
            !usedBphItemIds.has(it.id) &&
            recKey !== '' &&
            it.recipientName.trim().toLowerCase() === recKey
        ) ??
        (parentItems.length === 1 && !usedBphItemIds.has(parentItems[0].id)
          ? parentItems[0]
          : undefined);

      if (matchedItem) {
        usedBphItemIds.add(matchedItem.id);
        const nextActivity = activityName || matchedBph.activityName;
        const nextDate = bphDateRaw ? parsedDate : matchedBph.transactionDate;
        const nextBasic = basicPrice > 0 ? basicPrice : matchedItem.basicPrice;
        const nextCogs = colMap.has('cogs') ? cogs : matchedItem.cogs;
        const nextRate = colMap.has('pphRate') ? pphRate : matchedItem.pphRate;
        const nextRecipientType = colMap.has('recipientType')
          ? recipientType
          : colMap.has('pphRate') && nextRate !== matchedItem.pphRate
            ? nextRate === 2
              ? 'PERUSAHAAN_LEMBAGA'
              : 'PRIBADI'
            : matchedItem.recipientType;
        const nextRecipientName = recipientName || matchedItem.recipientName;

        let nextNpwp = matchedItem.npwp;
        let nextKtp = matchedItem.ktp;
        let identityChanged = false;
        if (colMap.has('identityId')) {
          const existingId = formatBphIdentityId(matchedItem);
          if (identityId !== existingId) {
            identityChanged = true;
            const split = splitIdentityId(identityId, nextRate);
            nextNpwp = split.npwp;
            nextKtp = split.ktp;
          }
        } else {
          if (colMap.has('npwp')) {
            if (npwpLegacy !== nextNpwp) identityChanged = true;
            nextNpwp = npwpLegacy;
          }
          if (colMap.has('ktp')) {
            if (ktpLegacy !== nextKtp) identityChanged = true;
            nextKtp = ktpLegacy;
          }
        }

        const nextAddress = colMap.has('address') ? address : matchedItem.address;
        const nextProduct = colMap.has('productName') ? productName : matchedItem.productName;
        const nextQty = colMap.has('qty') ? Math.max(1, qty || matchedItem.qty) : matchedItem.qty;
        const nextNotes = colMap.has('notes') ? notes : matchedBph.notes;
        const parsedStatus = parseStatusLabel(statusLabel);
        const nextStatus = parsedStatus ?? matchedBph.status;

        const isChanged =
          nextActivity !== matchedBph.activityName ||
          nextDate !== matchedBph.transactionDate ||
          nextBasic !== matchedItem.basicPrice ||
          nextCogs !== matchedItem.cogs ||
          nextRate !== matchedItem.pphRate ||
          nextRecipientName !== matchedItem.recipientName ||
          identityChanged ||
          nextAddress !== matchedItem.address ||
          nextProduct !== matchedItem.productName ||
          nextQty !== matchedItem.qty ||
          (colMap.has('status') && nextStatus !== matchedBph.status) ||
          (colMap.has('notes') && nextNotes !== matchedBph.notes);

        rows.push({
          rowNumber: rawRow.rowNumber,
          action: isChanged ? 'UPDATE' : 'UNCHANGED',
          matchedId: matchedBph.id,
          matchedParentBphId: matchedBph.id,
          matchedBphItemId: matchedItem.id,
          monthRaw: nextDate,
          transactionDate: nextDate,
          budgetPeriodStart: nextDate,
          budgetPeriodEnd: nextDate,
          spNumber: '',
          activityName: nextActivity,
          category: 'Sponsor Produk BPH',
          vendor: nextRecipientName,
          amount: nextBasic,
          oldAmount: matchedItem.basicPrice,
          oldActivityName: matchedBph.activityName,
          quotationNumber: '',
          poNumber: '',
          eApprovalNumber: eApprovalNumber || matchedBph.eApprovalNumber,
          cogs: nextCogs,
          basicPrice: nextBasic,
          pphRate: nextRate,
          recipientType: nextRecipientType,
          recipientName: nextRecipientName,
          npwp: nextNpwp,
          ktp: nextKtp,
          address: nextAddress,
          productName: nextProduct,
          qty: nextQty,
          statusLabel: STATUS_LABELS[nextStatus],
          notes: nextNotes,
          reason: reason || 'Pembaruan item BPH via Upload Excel',
        });
        continue;
      }

      // Parent BPH exists, but this row is a NEW recipient/product line item inside the same BPH process
      const splitForParent = colMap.has('identityId')
        ? splitIdentityId(identityId, pphRate)
        : { npwp: npwpLegacy, ktp: ktpLegacy };
      if (!activityName || basicPrice <= 0) {
        rows.push({
          rowNumber: rawRow.rowNumber,
          action: 'ERROR',
          errorMessage: !activityName
            ? 'Nama Event BPH wajib diisi.'
            : 'Basic Price BPH harus lebih dari Rp 0.',
          matchedParentBphId: matchedBph.id,
          monthRaw: parsedDate,
          transactionDate: parsedDate,
          budgetPeriodStart: parsedDate,
          budgetPeriodEnd: parsedDate,
          spNumber: '',
          activityName,
          category: 'Sponsor Produk BPH',
          vendor: recipientName,
          amount: basicPrice,
          quotationNumber: '',
          poNumber: '',
          eApprovalNumber: eApprovalNumber || matchedBph.eApprovalNumber,
          cogs,
          basicPrice,
          pphRate,
          recipientType,
          recipientName,
          npwp: splitForParent.npwp,
          ktp: splitForParent.ktp,
          address,
          productName,
          qty: Math.max(1, qty || 1),
          statusLabel,
          notes,
          reason: reason || 'Tambah penerima/produk BPH via Upload Excel',
        });
        continue;
      }

      rows.push({
        rowNumber: rawRow.rowNumber,
        action: 'CREATE',
        matchedParentBphId: matchedBph.id,
        monthRaw: matchedBph.transactionDate,
        transactionDate: matchedBph.transactionDate,
        budgetPeriodStart: matchedBph.transactionDate,
        budgetPeriodEnd: matchedBph.transactionDate,
        spNumber: '',
        activityName: matchedBph.activityName,
        category: 'Sponsor Produk BPH',
        vendor: recipientName || 'Penerima BPH',
        amount: basicPrice,
        quotationNumber: '',
        poNumber: '',
        eApprovalNumber: eApprovalNumber || matchedBph.eApprovalNumber,
        cogs,
        basicPrice,
        pphRate,
        recipientType,
        recipientName: recipientName || 'Penerima BPH',
        npwp: splitForParent.npwp,
        ktp: splitForParent.ktp,
        address,
        productName: productName || 'Produk Panasonic',
        qty: Math.max(1, qty || 1),
        statusLabel: STATUS_LABELS[matchedBph.status],
        notes: matchedBph.notes,
        reason: reason || 'Tambah item penerima/produk ke proses BPH via Upload Excel',
      });
      continue;
    }

    const splitNew = colMap.has('identityId')
      ? splitIdentityId(identityId, pphRate)
      : { npwp: npwpLegacy, ktp: ktpLegacy };

    if (!activityName || basicPrice <= 0) {
      rows.push({
        rowNumber: rawRow.rowNumber,
        action: 'ERROR',
        errorMessage: !activityName
          ? 'Nama Event BPH wajib diisi.'
          : 'Basic Price BPH harus lebih dari Rp 0.',
        monthRaw: parsedDate,
        transactionDate: parsedDate,
        budgetPeriodStart: parsedDate,
        budgetPeriodEnd: parsedDate,
        spNumber: '',
        activityName,
        category: 'Sponsor Produk BPH',
        vendor: recipientName,
        amount: basicPrice,
        quotationNumber: '',
        poNumber: '',
        eApprovalNumber,
        cogs,
        basicPrice,
        pphRate,
        recipientType,
        recipientName,
        npwp: splitNew.npwp,
        ktp: splitNew.ktp,
        address,
        productName,
        qty,
        statusLabel,
        notes,
        reason: reason || 'Input BPH baru via Upload Excel',
      });
      continue;
    }

    const parsedStatus = parseStatusLabel(statusLabel) ?? 'E_APPROVAL';
    rows.push({
      rowNumber: rawRow.rowNumber,
      action: 'CREATE',
      monthRaw: parsedDate,
      transactionDate: parsedDate,
      budgetPeriodStart: parsedDate,
      budgetPeriodEnd: parsedDate,
      spNumber: '',
      activityName,
      category: 'Sponsor Produk BPH',
      vendor: recipientName || 'Penerima BPH',
      amount: basicPrice,
      quotationNumber: '',
      poNumber: '',
      eApprovalNumber,
      cogs,
      basicPrice,
      pphRate,
      recipientType,
      recipientName: recipientName || 'Penerima BPH',
      npwp: splitNew.npwp,
      ktp: splitNew.ktp,
      address,
      productName: productName || 'Produk Panasonic',
      qty: Math.max(1, qty || 1),
      statusLabel: STATUS_LABELS[parsedStatus],
      notes,
      reason: reason || 'Input BPH baru via Upload Excel',
    });
  }

  return { rows, missingColumns };
}

export async function parseExcelUploadFile(params: {
  buffer: ArrayBuffer;
  mode: ExcelUploadMode;
  existingSources?: BudgetSource[];
  existingSpEntries: BudgetEntry[];
  existingQuotations: QuotationItem[];
  existingBphEntries?: BudgetEntry[];
  existingBphItems?: BphLineItem[];
  fiscalYear: number;
}): Promise<{ rows: ExcelParsedRow[]; missingColumns: string[]; sheetName: string }> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(params.buffer);
  const sheet = workbook.worksheets[0];
  if (!sheet) {
    return { rows: [], missingColumns: ['Sheet Excel tidak ditemukan'], sheetName: '' };
  }

  let headerRowIdx = 1;
  let headerRow: string[] = [];
  for (let r = 1; r <= Math.min(sheet.rowCount, 8); r++) {
    const row = sheet.getRow(r);
    const values: string[] = [];
    for (let c = 1; c <= row.cellCount; c++) {
      values.push(cellToString(row.getCell(c).value));
    }
    const distinctNonEmpty = new Set(values.filter(Boolean)).size;
    if (distinctNonEmpty >= 3) {
      headerRowIdx = r;
      headerRow = values;
      break;
    }
  }

  const dataRows: Array<{ rowNumber: number; values: unknown[] }> = [];
  for (let r = headerRowIdx + 1; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r);
    const values: unknown[] = [];
    for (let c = 1; c <= headerRow.length; c++) {
      values.push(row.getCell(c).value);
    }
    dataRows.push({ rowNumber: r, values });
  }

  const parsed = parseRawUploadMatrix({
    mode: params.mode,
    headerRow,
    dataRows,
    existingSources: params.existingSources,
    existingSpEntries: params.existingSpEntries,
    existingQuotations: params.existingQuotations,
    existingBphEntries: params.existingBphEntries,
    existingBphItems: params.existingBphItems,
    fiscalYear: params.fiscalYear,
  });

  return { ...parsed, sheetName: sheet.name };
}

/**
 * Pure cross-document dependency & impact analyzer:
 * - When Budget Source changes (or file is swapped), flags affected SP & Aktual SP and warns if SP > new Approved.
 * - When SP changes, flags affected Aktual SP and warns if SP > Budget Source or Aktual > new SP Final.
 * - When Aktual SP changes, warns if total Aktual for any SP will exceed SP Final.
 */
export function analyzeUploadImpact(params: {
  mode: ExcelUploadMode;
  rows: ExcelParsedRow[];
  existingSources: BudgetSource[];
  existingSpEntries: BudgetEntry[];
  existingQuotations: QuotationItem[];
  fiscalYear: number;
}): UploadImpactReport {
  const { mode, rows, existingSources, existingSpEntries, existingQuotations, fiscalYear } = params;
  const createdCount = rows.filter((r) => r.action === 'CREATE').length;
  const changedCount = rows.filter((r) => r.action === 'UPDATE').length;
  const warnings: UploadImpactWarning[] = [];

  const fySources = existingSources.filter((s) => s.fiscalYear === fiscalYear);
  const fySps = existingSpEntries.filter(
    (e) => e.entryType === 'STANDARD' && e.fiscalYear === fiscalYear
  );

  let affectedSpCount = 0;
  let affectedQuotationCount = 0;
  let overLimitCount = 0;
  let missingExistingCount = 0;
  let requiresCheckSp = false;
  let requiresCheckAktual = false;

  if (mode === 'SOURCE') {
    const updatedSourceRows = rows.filter((r) => r.action === 'UPDATE' && r.matchedId);
    const seenSourceIds = new Set(
      rows
        .filter((r) => r.matchedId && r.action !== 'ERROR')
        .map((r) => r.matchedId as string)
    );
    const missingSources = fySources.filter((s) => !seenSourceIds.has(s.id));
    missingExistingCount = missingSources.length;

    const affectedSpIds = new Set<string>();
    const affectedQtnIds = new Set<string>();

    for (const row of updatedSourceRows) {
      const src = fySources.find((s) => s.id === row.matchedId);
      if (!src) continue;
      const linkedSps = getSpsForBudgetSource(src.id, fySps);
      for (const sp of linkedSps) {
        affectedSpIds.add(sp.id);
        for (const q of existingQuotations.filter((item) => item.spId === sp.id)) {
          affectedQtnIds.add(q.id);
        }
      }
      const totalSpAmount = linkedSps.reduce((sum, sp) => sum + sp.spAmount, 0);
      if (linkedSps.length > 0 && totalSpAmount > row.amount) {
        overLimitCount += 1;
        warnings.push({
          severity: 'danger',
          title: `SP melebihi Budget Source "${row.activityName}"`,
          detail: `Approved baru ${formatRupiah(row.amount)}, tetapi total ${linkedSps.length} SP terkait sudah ${formatRupiah(totalSpAmount)}. Wajib cek ulang File SP & Aktual SP.`,
        });
      } else if (linkedSps.length > 0) {
        warnings.push({
          severity: 'warning',
          title: `Perubahan Budget Source "${row.activityName}" memengaruhi ${linkedSps.length} SP`,
          detail: `Approved berubah dari ${formatRupiah(src.currentAmount)} menjadi ${formatRupiah(row.amount)}. Cek kembali kesesuaian daftar SP dan Aktual SP terkait.`,
        });
      }
    }

    if (missingSources.length > 0 && rows.length > 0) {
      const missingWithSp = missingSources.filter(
        (s) => getSpsForBudgetSource(s.id, fySps).length > 0
      );
      for (const s of missingWithSp) {
        const linkedSps = getSpsForBudgetSource(s.id, fySps);
        for (const sp of linkedSps) {
          affectedSpIds.add(sp.id);
          for (const q of existingQuotations.filter((item) => item.spId === sp.id)) {
            affectedQtnIds.add(q.id);
          }
        }
      }
      warnings.push({
        severity: missingWithSp.length > 0 ? 'warning' : 'info',
        title: `${missingSources.length} Budget Source lama tidak ada di file ini`,
        detail:
          missingWithSp.length > 0
            ? `${missingWithSp.length} di antaranya sudah terhubung ke SP aktif (${missingWithSp.map((s) => s.activityName).slice(0, 3).join(', ')}). Data lama tidak dihapus otomatis—pastikan file Budget Source dan SP sudah sinkron.`
            : 'Data lama tetap tersimpan aman di sistem. Jika ingin mengganti total dari 0, gunakan tombol Reset terlebih dahulu.',
      });
    }

    affectedSpCount = affectedSpIds.size;
    affectedQuotationCount = affectedQtnIds.size;

    if (changedCount > 0 || (createdCount > 0 && fySps.length > 0) || affectedSpCount > 0) {
      requiresCheckSp = changedCount > 0 || affectedSpCount > 0;
      requiresCheckAktual = affectedQuotationCount > 0 || (changedCount > 0 && fySps.length > 0);
    }

    const headline =
      overLimitCount > 0
        ? `Perhatian! Perubahan Budget Source membuat ${overLimitCount} pos SP melebihi batas Approval. Cek ulang File SP dan File Aktual SP!`
        : requiresCheckSp
          ? `Ada perubahan pada Budget Source (${changedCount} diubah, ${affectedSpCount} SP & ${affectedQuotationCount} Aktual terdampak). Cek kembali isi SP dan Aktual SP setelah disimpan.`
          : createdCount > 0
            ? `${createdCount} Budget Source baru siap disimpan dan otomatis menjadi acuan dropdown pada File SP.`
            : 'Tidak ada perubahan berdampak pada SP atau Aktual SP.';

    return {
      mode,
      changedCount,
      createdCount,
      affectedSpCount,
      affectedQuotationCount,
      overLimitCount,
      missingExistingCount,
      requiresCheckSp,
      requiresCheckAktual,
      headline,
      warnings,
    };
  }

  if (mode === 'SP') {
    const projectedSpById = new Map<string, { spAmount: number; sourceId: string; name: string }>();
    for (const sp of fySps) {
      projectedSpById.set(sp.id, {
        spAmount: sp.spAmount,
        sourceId: sp.budgetSourceId ?? '',
        name: sp.activityName,
      });
    }

    const updatedSpRows = rows.filter((r) => r.action === 'UPDATE' && r.matchedId);
    const createdSpRows = rows.filter((r) => r.action === 'CREATE');
    const seenSpIds = new Set(
      rows
        .filter((r) => r.matchedId && r.action !== 'ERROR')
        .map((r) => r.matchedId as string)
    );
    missingExistingCount = fySps.filter((sp) => !seenSpIds.has(sp.id)).length;

    const affectedQtnIds = new Set<string>();

    for (const row of updatedSpRows) {
      const existingSp = fySps.find((s) => s.id === row.matchedId);
      if (!existingSp) continue;
      projectedSpById.set(existingSp.id, {
        spAmount: row.amount,
        sourceId: row.matchedSourceId ?? existingSp.budgetSourceId ?? '',
        name: row.activityName,
      });

      const childQtns = existingQuotations.filter((q) => q.spId === existingSp.id);
      for (const q of childQtns) affectedQtnIds.add(q.id);

      const actualSum = getSpActualAmount(existingSp, existingQuotations);
      if (childQtns.length > 0 && actualSum > row.amount) {
        overLimitCount += 1;
        warnings.push({
          severity: 'danger',
          title: `Aktual melebihi SP Final baru "${row.activityName}"`,
          detail: `SP Final menjadi ${formatRupiah(row.amount)}, sedangkan total ${childQtns.length} Aktual SP sudah ${formatRupiah(actualSum)}. Wajib cek ulang File Aktual SP.`,
        });
      } else if (childQtns.length > 0 && row.amount !== existingSp.spAmount) {
        warnings.push({
          severity: 'warning',
          title: `Perubahan SP "${row.activityName}" memengaruhi ${childQtns.length} Aktual SP`,
          detail: `SP Final berubah dari ${formatRupiah(existingSp.spAmount)} menjadi ${formatRupiah(row.amount)}. Cek kembali rincian Aktual SP di bawah SP ini.`,
        });
      }
    }

    // Check projected SP total vs parent Budget Source Approved limit
    const spSumBySource = new Map<string, number>();
    for (const entry of projectedSpById.values()) {
      if (!entry.sourceId) continue;
      spSumBySource.set(entry.sourceId, (spSumBySource.get(entry.sourceId) ?? 0) + entry.spAmount);
    }
    for (const row of createdSpRows) {
      if (!row.matchedSourceId) continue;
      spSumBySource.set(
        row.matchedSourceId,
        (spSumBySource.get(row.matchedSourceId) ?? 0) + row.amount
      );
    }
    for (const [srcId, totalSp] of spSumBySource.entries()) {
      const src = fySources.find((s) => s.id === srcId);
      if (!src) continue;
      const touched = rows.some(
        (r) => (r.action === 'CREATE' || r.action === 'UPDATE') && r.matchedSourceId === srcId
      );
      if (touched && totalSp > src.currentAmount) {
        overLimitCount += 1;
        warnings.push({
          severity: 'danger',
          title: `Total SP melebihi Budget Source "${src.activityName}"`,
          detail: `Total SP akan menjadi ${formatRupiah(totalSp)}, melebihi Budget Approval ${formatRupiah(src.currentAmount)}.`,
        });
      }
    }

    affectedSpCount = createdSpRows.length + updatedSpRows.length;
    affectedQuotationCount = affectedQtnIds.size;
    requiresCheckAktual = updatedSpRows.length > 0 && affectedQuotationCount > 0;

    const headline =
      overLimitCount > 0
        ? `Perhatian! Terdapat ${overLimitCount} batas budget yang terlampaui. Periksa Budget Source & File Aktual SP terkait.`
        : requiresCheckAktual
          ? `Ada perubahan pada ${updatedSpRows.length} SP yang sudah punya ${affectedQuotationCount} item Aktual. Cek kembali File Aktual SP setelah disimpan.`
          : affectedSpCount > 0
            ? `${affectedSpCount} data SP siap disimpan dan otomatis menjadi acuan dropdown pada File Aktual SP.`
            : 'Tidak ada perubahan baru pada File SP.';

    return {
      mode,
      changedCount,
      createdCount,
      affectedSpCount,
      affectedQuotationCount,
      overLimitCount,
      missingExistingCount,
      requiresCheckSp: false,
      requiresCheckAktual,
      headline,
      warnings,
    };
  }

  if (mode === 'QUOTATION') {
    const actionable = rows.filter((r) => r.action === 'CREATE' || r.action === 'UPDATE');
    const touchedSpIds = new Set(
      actionable.map((r) => r.matchedParentSpId).filter((id): id is string => Boolean(id))
    );

    for (const spId of touchedSpIds) {
      const sp = fySps.find((s) => s.id === spId);
      if (!sp) continue;
      const existingForSp = existingQuotations.filter((q) => q.spId === spId);
      const updatedMap = new Map<string, number>(existingForSp.map((q) => [q.id, q.amount]));
      let addedTotal = 0;

      for (const row of actionable) {
        if (row.matchedParentSpId !== spId) continue;
        if (row.action === 'UPDATE' && row.matchedId) {
          updatedMap.set(row.matchedId, row.amount);
        } else if (row.action === 'CREATE') {
          addedTotal += row.amount;
        }
      }

      const projectedActual =
        Array.from(updatedMap.values()).reduce((sum, val) => sum + val, 0) + addedTotal;
      if (projectedActual > sp.spAmount) {
        overLimitCount += 1;
        warnings.push({
          severity: 'danger',
          title: `Total Aktual melebihi SP "${sp.activityName}"`,
          detail: `Total Aktual akan menjadi ${formatRupiah(projectedActual)}, melebihi SP Final ${formatRupiah(sp.spAmount)} (selisih ${formatRupiah(projectedActual - sp.spAmount)}).`,
        });
      }
    }

    affectedSpCount = touchedSpIds.size;
    affectedQuotationCount = actionable.length;

    const headline =
      overLimitCount > 0
        ? `Perhatian! ${overLimitCount} SP akan mengalami Over Budget setelah Aktual disimpan. Anda tetap bisa menyimpan atau menaikkan SP (Top Up) dulu.`
        : actionable.length > 0
          ? `${actionable.length} item Aktual siap disimpan dan otomatis sinkron (Quotation = PO = E-Approval).`
          : 'Semua item Aktual sudah sama persis dengan data di dashboard.';

    return {
      mode,
      changedCount,
      createdCount,
      affectedSpCount,
      affectedQuotationCount,
      overLimitCount,
      missingExistingCount: 0,
      requiresCheckSp: false,
      requiresCheckAktual: false,
      headline,
      warnings,
    };
  }

  return {
    mode,
    changedCount,
    createdCount,
    affectedSpCount: 0,
    affectedQuotationCount: 0,
    overLimitCount: 0,
    missingExistingCount: 0,
    requiresCheckSp: false,
    requiresCheckAktual: false,
    headline:
      createdCount + changedCount > 0
        ? `${createdCount + changedCount} baris BPH siap disimpan (Gross Up PPh & PPN 11% dihitung otomatis).`
        : 'Semua baris BPH sudah sama persis dengan data di dashboard.',
    warnings,
  };
}

function triggerExcelDownload(buffer: ExcelJS.Buffer, filename: string) {
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function styleHeaderRow(row: ExcelJS.Row, bgHex: string) {
  row.height = 30;
  row.eachCell((cell) => {
    cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgHex } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    };
  });
}

function styleBodyRow(row: ExcelJS.Row, isAlt: boolean) {
  row.height = 22;
  row.eachCell((cell) => {
    cell.font = { name: 'Calibri', size: 10.5, color: { argb: 'FF172033' } };
    if (isAlt) {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF5F7FB' } };
    }
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    };
    cell.alignment = { vertical: 'middle' };
  });
}

/* --------------------- 1. Round-Trip File Budget Approval / Source Budget (Req A & C) --------------------- */

export async function buildRoundTripSourceWorkbook(params: {
  fiscalYear: number;
  existingSources: BudgetSource[];
}): Promise<ExcelJS.Workbook> {
  const { fiscalYear, existingSources } = params;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'PGI Budget Monitor';
  const sheet = wb.addWorksheet('Budget Approval', {
    views: [{ state: 'frozen', ySplit: 4 }],
  });

  sheet.mergeCells('A1:M1');
  const title = sheet.getCell('A1');
  title.value = `SOURCE BUDGET / BUDGET APPROVAL — FY${fiscalYear}`;
  title.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF172033' } };
  title.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEAF6F2' } };
  title.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  sheet.getRow(1).height = 28;

  sheet.mergeCells('A2:M2');
  const guide = sheet.getCell('A2');
  guide.value =
    'Petunjuk: Input Source Budget (approval awal) per Quarter (Q1–Q4). Kolom Kelompok bersifat bebas/opsional (misal: Branding, Sponsorship, Media, Digital, CSR, dll.).';
  guide.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF334155' } };
  guide.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF4F6FA' } };
  guide.alignment = { vertical: 'middle', horizontal: 'left', indent: 1, wrapText: true };
  sheet.getRow(2).height = 24;
  sheet.addRow([]);

  const headerRow = sheet.addRow([
    'No',
    'Kode Source',
    'Quarter',
    'Kelompok (Opsional)',
    'Nama Activity',
    'First Plan',
    'Approved Saat Ini',
    'Tambah (+)',
    'Kurangi (-)',
    'Pindah Keluar (-)',
    'Approved Final',
    'Tujuan Pindah / Alasan Perubahan',
    'Catatan',
  ]);
  styleHeaderRow(headerRow, 'FF1F6E5C');

  const fySources = existingSources
    .filter((s) => s.fiscalYear === fiscalYear)
    .sort((a, b) => a.quarter - b.quarter || a.code.localeCompare(b.code));

  fySources.forEach((src, idx) => {
    const rowNum = 5 + idx;
    const r = sheet.addRow([
      idx + 1,
      src.code,
      `Q${src.quarter}`,
      normalizeSourceCategory(src.sourceCategory),
      src.activityName,
      src.firstPlanAmount,
      src.currentAmount,
      0,
      0,
      0,
      { formula: `G${rowNum}+H${rowNum}-I${rowNum}-J${rowNum}`, result: src.currentAmount },
      '',
      src.notes,
    ]);
    styleBodyRow(r, idx % 2 === 1);
    r.getCell(1).alignment = { vertical: 'middle', horizontal: 'center' };
    r.getCell(3).alignment = { vertical: 'middle', horizontal: 'center' };
    r.getCell(4).alignment = { vertical: 'middle', horizontal: 'center' };
    r.getCell(8).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEAF6F2' } };
    r.getCell(9).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFDEEEF' } };
    r.getCell(10).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF4E8' } };
    r.getCell(11).font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FF172033' } };
    for (const c of [6, 7, 8, 9, 10, 11]) {
      r.getCell(c).numFmt = '"Rp "#,##0;-"Rp "#,##0;"0"';
      r.getCell(c).alignment = { vertical: 'middle', horizontal: 'right' };
    }
  });

  if (fySources.length > 0) {
    const endRow = 4 + fySources.length;
    const totalRow = sheet.addRow([
      '',
      'TOTAL',
      '',
      '',
      `Total ${fySources.length} Source Budget`,
      { formula: `SUM(F5:F${endRow})` },
      { formula: `SUM(G5:G${endRow})` },
      { formula: `SUM(H5:H${endRow})` },
      { formula: `SUM(I5:I${endRow})` },
      { formula: `SUM(J5:J${endRow})` },
      { formula: `SUM(K5:K${endRow})` },
      '',
      '',
    ]);
    totalRow.height = 24;
    totalRow.eachCell((c) => {
      c.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF172033' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEAF6F2' } };
    });
    for (const c of [6, 7, 8, 9, 10, 11]) {
      totalRow.getCell(c).numFmt = '"Rp "#,##0;-"Rp "#,##0;"0"';
      totalRow.getCell(c).alignment = { vertical: 'middle', horizontal: 'right' };
    }
  }

  sheet.columns = [
    { width: 6 },
    { width: 16 },
    { width: 10 },
    { width: 16 },
    { width: 34 },
    { width: 18 },
    { width: 18 },
    { width: 16 },
    { width: 16 },
    { width: 18 },
    { width: 18 },
    { width: 32 },
    { width: 28 },
  ];

  // Add Quarter dropdown validation for easy input in Excel
  const maxValRow = Math.max(60, 5 + fySources.length + 25);
  for (let r = 5; r <= maxValRow; r++) {
    sheet.getCell(`C${r}`).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: ['"Q1,Q2,Q3,Q4"'],
    };
  }

  return wb;
}

/* --------------------- 2. Round-Trip File SP (Requires Source Budget) --------------------- */

export async function buildRoundTripSpWorkbook(params: {
  fiscalYear: number;
  existingSources?: BudgetSource[];
  existingSpEntries: BudgetEntry[];
}): Promise<ExcelJS.Workbook> {
  const { fiscalYear, existingSources = [], existingSpEntries } = params;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'PGI Budget Monitor';
  const sheet = wb.addWorksheet('Data SP', {
    views: [{ state: 'frozen', ySplit: 4 }],
  });

  const sourceMap = new Map(existingSources.map((s) => [s.id, s]));

  sheet.mergeCells('A1:P1');
  const title = sheet.getCell('A1');
  title.value = `DATA SP — PGI BUDGET MONITOR (FY${fiscalYear})`;
  title.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF172033' } };
  title.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEBF2F9' } };
  title.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  sheet.getRow(1).height = 28;

  sheet.mergeCells('A2:P2');
  const guide = sheet.getCell('A2');
  guide.value =
    'Petunjuk: Wajib menggunakan Kode Source / Nama Source Budget yang sudah terdaftar (lihat sheet "Daftar Source Budget"). Kolom Top Up (+) untuk penambahan dan Top Down (-) untuk pengurangan. Judul SP dengan Q1–Q4 otomatis masuk quarter judulnya.';
  guide.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF334155' } };
  guide.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF4F6FA' } };
  guide.alignment = { vertical: 'middle', horizontal: 'left', indent: 1, wrapText: true };
  sheet.getRow(2).height = 26;
  sheet.addRow([]);

  const headerRow = sheet.addRow([
    'No',
    'No SP',
    'Kode Source',
    'Nama Source Budget',
    'Tanggal Pembuatan SP',
    'Nama Activity',
    'Budget Period Mulai',
    'Budget Period Sampai',
    'Nominal SP Awal',
    'Top Up (+)',
    'Top Down (-)',
    'SP Final',
    'Quarter Efektif',
    'Catatan Koreksi Quarter',
    'Alasan Top Up / Top Down',
    'Catatan',
  ]);
  styleHeaderRow(headerRow, 'FF2B5B8C');

  const fySp = existingSpEntries
    .filter((e) => e.entryType === 'STANDARD' && e.fiscalYear === fiscalYear)
    .sort((a, b) => a.transactionDate.localeCompare(b.transactionDate));

  fySp.forEach((sp, idx) => {
    const rowNum = 5 + idx;
    const qInfo = resolveSpEffectiveQuarter(sp);
    const src = sp.budgetSourceId ? sourceMap.get(sp.budgetSourceId) : undefined;
    const r = sheet.addRow([
      idx + 1,
      sp.spNumber,
      src?.code ?? '',
      src?.activityName ?? '',
      sp.transactionDate,
      sp.activityName,
      sp.budgetPeriodStart,
      sp.budgetPeriodEnd,
      sp.spAmount,
      0,
      0,
      { formula: `I${rowNum}+J${rowNum}-K${rowNum}`, result: sp.spAmount },
      qInfo.quarterLabel,
      qInfo.quarterNote || '',
      '',
      sp.notes,
    ]);
    styleBodyRow(r, idx % 2 === 1);
    r.getCell(1).alignment = { vertical: 'middle', horizontal: 'center' };
    r.getCell(5).alignment = { vertical: 'middle', horizontal: 'center' };
    r.getCell(7).alignment = { vertical: 'middle', horizontal: 'center' };
    r.getCell(8).alignment = { vertical: 'middle', horizontal: 'center' };
    r.getCell(10).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEAF6F2' } };
    r.getCell(11).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFDEEEF' } };
    r.getCell(12).font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FF172033' } };
    r.getCell(13).alignment = { vertical: 'middle', horizontal: 'center' };
    if (qInfo.wasMovedByTitle) {
      r.getCell(14).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF4E8' } };
      r.getCell(14).font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF9A5B1E' } };
    }
    for (const c of [9, 10, 11, 12]) {
      r.getCell(c).numFmt = '"Rp "#,##0;-"Rp "#,##0;"0"';
      r.getCell(c).alignment = { vertical: 'middle', horizontal: 'right' };
    }
  });

  if (fySp.length > 0) {
    const endRow = 4 + fySp.length;
    const totalRow = sheet.addRow([
      '',
      'TOTAL',
      '',
      '',
      '',
      `Total ${fySp.length} SP`,
      '',
      '',
      { formula: `SUM(I5:I${endRow})` },
      { formula: `SUM(J5:J${endRow})` },
      { formula: `SUM(K5:K${endRow})` },
      { formula: `SUM(L5:L${endRow})` },
      '',
      '',
      '',
      '',
    ]);
    totalRow.height = 24;
    totalRow.eachCell((c) => {
      c.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF172033' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEBF2F9' } };
    });
    for (const c of [9, 10, 11, 12]) {
      totalRow.getCell(c).numFmt = '"Rp "#,##0;-"Rp "#,##0;"0"';
      totalRow.getCell(c).alignment = { vertical: 'middle', horizontal: 'right' };
    }
  }

  sheet.columns = [
    { width: 6 },
    { width: 16 },
    { width: 15 },
    { width: 30 },
    { width: 19 },
    { width: 34 },
    { width: 18 },
    { width: 18 },
    { width: 18 },
    { width: 16 },
    { width: 16 },
    { width: 18 },
    { width: 14 },
    { width: 38 },
    { width: 26 },
    { width: 28 },
  ];

  // Sheet 2: Daftar Source Budget (Referensi pengisian SP)
  const srcSheet = wb.addWorksheet('Daftar Source Budget', {
    views: [{ state: 'frozen', ySplit: 3 }],
  });
  srcSheet.mergeCells('A1:I1');
  const st = srcSheet.getCell('A1');
  st.value = `DAFTAR SOURCE BUDGET (BUDGET APPROVAL) FY${fiscalYear} — REFERENSI PENGISIAN FILE SP`;
  st.font = { name: 'Calibri', size: 13, bold: true, color: { argb: 'FF172033' } };
  st.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEAF6F2' } };
  st.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  srcSheet.getRow(1).height = 26;
  srcSheet.addRow([]);

  const srcHdr = srcSheet.addRow([
    'No',
    'Kode Source',
    'Quarter',
    'Source Budget',
    'Nama Activity',
    'First Plan',
    'Approved Saat Ini',
    'Terpakai SP',
    'Sisa Approval',
  ]);
  styleHeaderRow(srcHdr, 'FF1F6E5C');

  const fySources = existingSources
    .filter((s) => s.fiscalYear === fiscalYear)
    .sort((a, b) => a.quarter - b.quarter || a.code.localeCompare(b.code));

  fySources.forEach((src, idx) => {
    const linkedSps = getSpsForBudgetSource(src.id, existingSpEntries);
    const spUsed = linkedSps.reduce((s, sp) => s + sp.spAmount, 0);
    const r = srcSheet.addRow([
      idx + 1,
      src.code,
      `Q${src.quarter}`,
      normalizeSourceCategory(src.sourceCategory),
      src.activityName,
      src.firstPlanAmount,
      src.currentAmount,
      spUsed,
      src.currentAmount - spUsed,
    ]);
    styleBodyRow(r, idx % 2 === 1);
    r.getCell(1).alignment = { vertical: 'middle', horizontal: 'center' };
    r.getCell(3).alignment = { vertical: 'middle', horizontal: 'center' };
    r.getCell(4).alignment = { vertical: 'middle', horizontal: 'center' };
    for (const c of [6, 7, 8, 9]) {
      r.getCell(c).numFmt = '"Rp "#,##0;-"Rp "#,##0;"0"';
      r.getCell(c).alignment = { vertical: 'middle', horizontal: 'right' };
    }
  });

  srcSheet.columns = [
    { width: 6 },
    { width: 16 },
    { width: 10 },
    { width: 16 },
    { width: 34 },
    { width: 18 },
    { width: 18 },
    { width: 18 },
    { width: 18 },
  ];

  // Live Excel dropdowns on Data SP linking directly to uploaded Daftar Source Budget
  if (fySources.length > 0) {
    const lastSrcRow = 3 + fySources.length;
    const maxSpRow = Math.max(60, 5 + fySp.length + 25);
    for (let r = 5; r <= maxSpRow; r++) {
      sheet.getCell(`C${r}`).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: [`'Daftar Source Budget'!$B$4:$B$${lastSrcRow}`],
        promptTitle: 'Pilih Kode Source',
        prompt: 'Pilih Kode Source dari daftar Budget Approval yang sudah diupload.',
      };
      sheet.getCell(`D${r}`).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: [`'Daftar Source Budget'!$E$4:$E$${lastSrcRow}`],
        promptTitle: 'Pilih Nama Source Budget',
        prompt: 'Pilih Nama Source Budget dari daftar Budget Approval yang sudah diupload.',
      };
    }
  }

  return wb;
}

/* --------------------- 3. Round-Trip File Aktual (Req a, c, d) --------------------- */

export async function buildRoundTripQuotationWorkbook(params: {
  fiscalYear: number;
  existingSources?: BudgetSource[];
  existingSpEntries: BudgetEntry[];
  existingQuotations: QuotationItem[];
}): Promise<ExcelJS.Workbook> {
  const { fiscalYear, existingSources = [], existingSpEntries, existingQuotations } = params;
  const sourceById = new Map(existingSources.map((s) => [s.id, s]));
  const wb = new ExcelJS.Workbook();
  wb.creator = 'PGI Budget Monitor';
  const sheet = wb.addWorksheet('Data Aktual', {
    views: [{ state: 'frozen', ySplit: 4 }],
  });

  sheet.mergeCells('A1:M1');
  const title = sheet.getCell('A1');
  title.value = `DATA AKTUAL (QUOTATION / PO / INVOICE) — PGI BUDGET MONITOR (FY${fiscalYear})`;
  title.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF172033' } };
  title.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEFEFF9' } };
  title.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  sheet.getRow(1).height = 28;

  sheet.mergeCells('A2:M2');
  const guide = sheet.getCell('A2');
  guide.value =
    'Petunjuk: Wajib pilih No SP / Nama SP dari dropdown yang mengacu pada sheet "Daftar SP Aktif" (hasil upload Tahap 2). Isi "Amount Revisi (Baru)" hanya jika nominal berubah.';
  guide.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF334155' } };
  guide.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF4F6FA' } };
  guide.alignment = { vertical: 'middle', horizontal: 'left', indent: 1, wrapText: true };
  sheet.getRow(2).height = 22;
  sheet.addRow([]);

  const headerRow = sheet.addRow([
    'No',
    'No SP',
    'Nama SP',
    'No Quotation',
    'No PO',
    'No E-Approval',
    'Isi Perintilan / Activity',
    'Vendor',
    'Amount Sebelumnya',
    'Amount Revisi (Baru)',
    'Status',
    'Alasan Revisi',
    'Catatan',
  ]);
  styleHeaderRow(headerRow, 'FF4F4E8C');

  const fySp = existingSpEntries
    .filter((e) => e.entryType === 'STANDARD' && e.fiscalYear === fiscalYear)
    .sort((a, b) => a.transactionDate.localeCompare(b.transactionDate));
  const spMap = new Map(existingSpEntries.map((s) => [s.id, s]));
  const fyQtn = existingQuotations
    .filter((q) => (spMap.get(q.spId)?.fiscalYear ?? q.fiscalYear) === fiscalYear)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  fyQtn.forEach((q, idx) => {
    const sp = spMap.get(q.spId);
    const r = sheet.addRow([
      idx + 1,
      sp?.spNumber ?? '',
      sp?.activityName ?? '',
      q.quotationNumber,
      q.poNumber,
      q.eApprovalNumber,
      q.activityName,
      q.vendor,
      q.amount,
      null,
      STATUS_LABELS[q.status],
      '',
      q.notes,
    ]);
    styleBodyRow(r, idx % 2 === 1);
    r.getCell(1).alignment = { vertical: 'middle', horizontal: 'center' };
    r.getCell(10).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF4E8' } };
    r.getCell(9).numFmt = '"Rp "#,##0;-"Rp "#,##0;"0"';
    r.getCell(10).numFmt = '"Rp "#,##0;-"Rp "#,##0;"0"';
    r.getCell(9).alignment = { vertical: 'middle', horizontal: 'right' };
    r.getCell(10).alignment = { vertical: 'middle', horizontal: 'right' };
    r.getCell(11).alignment = { vertical: 'middle', horizontal: 'center' };
  });

  sheet.columns = [
    { width: 6 },
    { width: 16 },
    { width: 26 },
    { width: 15 },
    { width: 16 },
    { width: 18 },
    { width: 32 },
    { width: 24 },
    { width: 18 },
    { width: 19 },
    { width: 15 },
    { width: 24 },
    { width: 26 },
  ];

  // Sheet 2: Daftar SP Aktif & Nominalnya (linked to Source Budget)
  const spSheet = wb.addWorksheet('Daftar SP Aktif', {
    views: [{ state: 'frozen', ySplit: 3 }],
  });
  spSheet.mergeCells('A1:H1');
  const st = spSheet.getCell('A1');
  st.value = `DAFTAR SP AKTIF FY${fiscalYear} — REFERENSI PENGISIAN FILE AKTUAL`;
  st.font = { name: 'Calibri', size: 13, bold: true, color: { argb: 'FF172033' } };
  st.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEBF2F9' } };
  st.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  spSheet.getRow(1).height = 26;
  spSheet.addRow([]);

  const spHdr = spSheet.addRow([
    'No',
    'No SP',
    'Nama SP',
    'Source Budget',
    'Quarter Efektif',
    'SP Final',
    'Actual Saat Ini',
    'Sisa SP',
  ]);
  styleHeaderRow(spHdr, 'FF2B5B8C');

  fySp.forEach((sp, idx) => {
    const actual = getSpActualAmount(sp, existingQuotations);
    const qInfo = resolveSpEffectiveQuarter(sp);
    const parentSrc = sp.budgetSourceId ? sourceById.get(sp.budgetSourceId) : undefined;
    const row = spSheet.addRow([
      idx + 1,
      sp.spNumber,
      sp.activityName,
      parentSrc ? `${parentSrc.code} — ${parentSrc.activityName}` : '—',
      qInfo.quarterLabel,
      sp.spAmount,
      actual,
      sp.spAmount - actual,
    ]);
    styleBodyRow(row, idx % 2 === 1);
    row.getCell(1).alignment = { vertical: 'middle', horizontal: 'center' };
    row.getCell(5).alignment = { vertical: 'middle', horizontal: 'center' };
    for (const c of [6, 7, 8]) {
      row.getCell(c).numFmt = '"Rp "#,##0;-"Rp "#,##0;"0"';
      row.getCell(c).alignment = { vertical: 'middle', horizontal: 'right' };
    }
  });
  spSheet.columns = [
    { width: 6 },
    { width: 17 },
    { width: 32 },
    { width: 30 },
    { width: 16 },
    { width: 19 },
    { width: 19 },
    { width: 19 },
  ];

  // Live Excel dropdowns on Data Aktual referencing Daftar SP Aktif
  const maxQtnRow = Math.max(60, 5 + fyQtn.length + 25);
  const statusList = `"${Object.values(STATUS_LABELS).join(',')}"`;
  for (let r = 5; r <= maxQtnRow; r++) {
    if (fySp.length > 0) {
      const lastSpRow = 3 + fySp.length;
      sheet.getCell(`B${r}`).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: [`'Daftar SP Aktif'!$B$4:$B$${lastSpRow}`],
        promptTitle: 'Pilih No SP',
        prompt: 'Pilih No SP dari Daftar SP Aktif (Tahap 2).',
      };
      sheet.getCell(`C${r}`).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: [`'Daftar SP Aktif'!$C$4:$C$${lastSpRow}`],
        promptTitle: 'Pilih Nama SP',
        prompt: 'Pilih Nama SP dari Daftar SP Aktif (Tahap 2).',
      };
    }
    sheet.getCell(`K${r}`).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: [statusList],
    };
  }

  return wb;
}

/* --------------------- 4. Round-Trip File BPH (EXACT 10 INPUT COLUMNS — Req D) --------------------- */

export const BPH_UPLOAD_HEADERS = [
  'Nama Event',
  'Tanggal Event',
  'Nama Penerima',
  'No KTP/NPWP Penerima',
  'Alamat',
  'Nama Produk',
  'Qty',
  'COGS',
  'Basic Price',
  'Tarif PPh (%)',
] as const;

export async function buildRoundTripBphWorkbook(params: {
  fiscalYear: number;
  existingBphEntries: BudgetEntry[];
  existingBphItems?: BphLineItem[];
}): Promise<ExcelJS.Workbook> {
  const { fiscalYear, existingBphEntries, existingBphItems = [] } = params;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'PGI Budget Monitor';
  const sheet = wb.addWorksheet('Data BPH', {
    views: [{ state: 'frozen', ySplit: 4 }],
  });

  sheet.mergeCells('A1:J1');
  const title = sheet.getCell('A1');
  title.value = `DATA BPH (10 KOLOM · MULTI PRODUK & PENERIMA) — FY${fiscalYear}`;
  title.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF172033' } };
  title.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF4E8' } };
  title.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  sheet.getRow(1).height = 28;

  sheet.mergeCells('A2:J2');
  const guide = sheet.getCell('A2');
  guide.value =
    'Petunjuk: Isi 10 kolom. 1 proses BPH boleh terdiri dari beberapa baris dengan Nama Event & Tanggal Event yang sama untuk produk/penerima berbeda. Tarif PPh: 2 / 2.5 / 5.';
  guide.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF334155' } };
  guide.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF4F6FA' } };
  guide.alignment = { vertical: 'middle', horizontal: 'left', indent: 1, wrapText: true };
  sheet.getRow(2).height = 24;
  sheet.addRow([]);

  const headerRow = sheet.addRow([...BPH_UPLOAD_HEADERS]);
  styleHeaderRow(headerRow, 'FF9A5B1E');

  const fyBph = existingBphEntries
    .filter((e) => e.entryType === 'BPH' && e.fiscalYear === fiscalYear)
    .sort((a, b) => a.transactionDate.localeCompare(b.transactionDate));

  let rowIdx = 0;
  for (const b of fyBph) {
    const items = getEffectiveBphItems(b, existingBphItems);
    for (const item of items) {
      const r = sheet.addRow([
        b.activityName,
        b.transactionDate,
        item.recipientName,
        formatBphIdentityId(item),
        item.address,
        item.productName,
        item.qty,
        item.cogs,
        item.basicPrice,
        item.pphRate,
      ]);
      styleBodyRow(r, rowIdx % 2 === 1);
      r.getCell(2).alignment = { vertical: 'middle', horizontal: 'center' };
      r.getCell(7).alignment = { vertical: 'middle', horizontal: 'center' };
      r.getCell(10).alignment = { vertical: 'middle', horizontal: 'center' };
      for (const c of [8, 9]) {
        r.getCell(c).numFmt = '"Rp "#,##0;-"Rp "#,##0;"0"';
        r.getCell(c).alignment = { vertical: 'middle', horizontal: 'right' };
      }
      rowIdx += 1;
    }
  }

  sheet.columns = [
    { width: 34 },
    { width: 15 },
    { width: 24 },
    { width: 24 },
    { width: 34 },
    { width: 26 },
    { width: 8 },
    { width: 18 },
    { width: 18 },
    { width: 15 },
  ];

  return wb;
}

export async function downloadRoundTripSourceExcel(params: {
  fiscalYear: number;
  existingSources: BudgetSource[];
}): Promise<string> {
  const wb = await buildRoundTripSourceWorkbook(params);
  const filename = `Data-Budget-Approval-PGI-FY${params.fiscalYear}.xlsx`;
  const buffer = await wb.xlsx.writeBuffer();
  triggerExcelDownload(buffer, filename);
  return filename;
}

export async function downloadRoundTripSpExcel(params: {
  fiscalYear: number;
  existingSources?: BudgetSource[];
  existingSpEntries: BudgetEntry[];
}): Promise<string> {
  const wb = await buildRoundTripSpWorkbook(params);
  const filename = `Data-SP-PGI-FY${params.fiscalYear}.xlsx`;
  const buffer = await wb.xlsx.writeBuffer();
  triggerExcelDownload(buffer, filename);
  return filename;
}

export async function downloadRoundTripQuotationExcel(params: {
  fiscalYear: number;
  existingSources?: BudgetSource[];
  existingSpEntries: BudgetEntry[];
  existingQuotations: QuotationItem[];
}): Promise<string> {
  const wb = await buildRoundTripQuotationWorkbook(params);
  const filename = `Data-Aktual-PGI-FY${params.fiscalYear}.xlsx`;
  const buffer = await wb.xlsx.writeBuffer();
  triggerExcelDownload(buffer, filename);
  return filename;
}

export async function downloadRoundTripBphExcel(params: {
  fiscalYear: number;
  existingBphEntries: BudgetEntry[];
  existingBphItems?: BphLineItem[];
}): Promise<string> {
  const wb = await buildRoundTripBphWorkbook(params);
  const filename = `Data-BPH-PGI-FY${params.fiscalYear}.xlsx`;
  const buffer = await wb.xlsx.writeBuffer();
  triggerExcelDownload(buffer, filename);
  return filename;
}

/* --------------------- 5. UNIFIED 1-FILE 4-SHEET WORKBOOK (Budget Approval + SP + Actual + BPH) --------------------- */

export const UNIFIED_SHEET_NAMES = {
  SOURCE: 'Budget Approval',
  SP: 'SP',
  QUOTATION: 'Actual',
  BPH: 'BPH',
} as const;

export interface UnifiedSheetParseResult {
  mode: ExcelUploadMode;
  sheetName: string;
  found: boolean;
  rows: ExcelParsedRow[];
  missingColumns: string[];
  createCount: number;
  updateCount: number;
  unchangedCount: number;
  errorCount: number;
  impact: UploadImpactReport | null;
}

export interface UnifiedExcelParseResult {
  detectedSheetNames: string[];
  sheets: Record<ExcelUploadMode, UnifiedSheetParseResult>;
  totalCreate: number;
  totalUpdate: number;
  totalUnchanged: number;
  totalErrors: number;
  totalActionable: number;
  combinedWarnings: UploadImpactWarning[];
  requiresCheckSp: boolean;
  requiresCheckAktual: boolean;
}

function extractSheetHeaderAndRows(sheet: ExcelJS.Worksheet): {
  headerRow: string[];
  dataRows: Array<{ rowNumber: number; values: unknown[] }>;
} {
  let headerRowIdx = 1;
  let headerRow: string[] = [];
  for (let r = 1; r <= Math.min(sheet.rowCount, 8); r++) {
    const row = sheet.getRow(r);
    const values: string[] = [];
    for (let c = 1; c <= row.cellCount; c++) {
      values.push(cellToString(row.getCell(c).value));
    }
    const distinctNonEmpty = new Set(values.filter(Boolean)).size;
    if (distinctNonEmpty >= 3) {
      headerRowIdx = r;
      headerRow = values;
      break;
    }
  }

  const dataRows: Array<{ rowNumber: number; values: unknown[] }> = [];
  for (let r = headerRowIdx + 1; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r);
    const values: unknown[] = [];
    for (let c = 1; c <= headerRow.length; c++) {
      values.push(row.getCell(c).value);
    }
    dataRows.push({ rowNumber: r, values });
  }
  return { headerRow, dataRows };
}

function classifySheetModeByName(name: string): ExcelUploadMode | null {
  const norm = name.trim().toLowerCase().replace(/[\s_-]+/g, ' ');
  if (!norm) return null;
  if (norm.startsWith('daftar ')) return null; // ignore helper reference tabs from legacy templates
  if (
    norm === 'budget approval' ||
    norm === 'budget source' ||
    norm === 'source budget' ||
    norm === 'source' ||
    norm.includes('budget approval') ||
    norm.includes('budget source') ||
    norm.includes('source budget')
  ) {
    return 'SOURCE';
  }
  if (norm === 'sp' || norm === 'data sp' || norm === 'daftar sp') {
    return 'SP';
  }
  if (
    norm === 'actual' ||
    norm === 'aktual' ||
    norm === 'data actual' ||
    norm === 'data aktual' ||
    norm === 'aktual sp' ||
    norm === 'quotation'
  ) {
    return 'QUOTATION';
  }
  if (norm === 'bph' || norm === 'data bph' || norm.includes('bph')) {
    return 'BPH';
  }
  return null;
}

function classifySheetModeByHeaders(headerRow: string[]): ExcelUploadMode | null {
  const normSet = new Set(headerRow.map((h) => h.trim().toLowerCase()));
  const joined = Array.from(normSet).join(' | ');
  if (joined.includes('basic price') || joined.includes('tarif pph') || joined.includes('cogs')) {
    return 'BPH';
  }
  if (joined.includes('no quotation') || joined.includes('isi perintilan') || joined.includes('amount sebelumnya')) {
    return 'QUOTATION';
  }
  if (joined.includes('first plan') || joined.includes('approved saat ini') || joined.includes('pindah keluar')) {
    return 'SOURCE';
  }
  if (joined.includes('no sp') && (joined.includes('nominal sp') || joined.includes('sp final') || joined.includes('top up'))) {
    return 'SP';
  }
  return null;
}

/**
 * Builds 1 unified Excel workbook containing all 4 round-trip data sheets:
 * 1. Budget Approval
 * 2. SP (dropdown linked directly to Budget Approval)
 * 3. Actual (dropdown linked directly to SP)
 * 4. BPH (10-column multi-recipient/product format)
 *
 * The exact same file can be downloaded, edited freely, and re-uploaded cleanly.
 */
export async function buildUnifiedDataWorkbook(params: {
  fiscalYear: number;
  existingSources: BudgetSource[];
  existingSpEntries: BudgetEntry[];
  existingQuotations: QuotationItem[];
  existingBphEntries: BudgetEntry[];
  existingBphItems?: BphLineItem[];
}): Promise<ExcelJS.Workbook> {
  const {
    fiscalYear,
    existingSources,
    existingSpEntries,
    existingQuotations,
    existingBphEntries,
    existingBphItems = [],
  } = params;

  const wb = new ExcelJS.Workbook();
  wb.creator = 'PGI Budget Monitor';
  wb.created = new Date();

  const sourceById = new Map(existingSources.map((s) => [s.id, s]));
  const spById = new Map(existingSpEntries.map((s) => [s.id, s]));

  const fySources = existingSources
    .filter((s) => s.fiscalYear === fiscalYear)
    .sort((a, b) => a.quarter - b.quarter || a.code.localeCompare(b.code));
  const fySp = existingSpEntries
    .filter((e) => e.entryType === 'STANDARD' && e.fiscalYear === fiscalYear)
    .sort((a, b) => a.transactionDate.localeCompare(b.transactionDate));
  const fyQtn = existingQuotations
    .filter((q) => (spById.get(q.spId)?.fiscalYear ?? q.fiscalYear) === fiscalYear)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const fyBph = existingBphEntries
    .filter((e) => e.entryType === 'BPH' && e.fiscalYear === fiscalYear)
    .sort((a, b) => a.transactionDate.localeCompare(b.transactionDate));

  /* ---------- SHEET 1: Budget Approval ---------- */
  const srcSheet = wb.addWorksheet(UNIFIED_SHEET_NAMES.SOURCE, {
    views: [{ state: 'frozen', ySplit: 4 }],
  });
  srcSheet.mergeCells('A1:M1');
  const srcTitle = srcSheet.getCell('A1');
  srcTitle.value = `SHEET 1 · BUDGET APPROVAL / SOURCE BUDGET — FY${fiscalYear}`;
  srcTitle.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF172033' } };
  srcTitle.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEAF6F2' } };
  srcTitle.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  srcSheet.getRow(1).height = 28;

  srcSheet.mergeCells('A2:M2');
  const srcGuide = srcSheet.getCell('A2');
  srcGuide.value =
    'Isi daftar Budget Approval per Quarter (Q1–Q4). Sheet SP otomatis membaca Kode Source & Nama Activity dari sheet ini. Format upload dan download 100% sama.';
  srcGuide.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF334155' } };
  srcGuide.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF4F6FA' } };
  srcGuide.alignment = { vertical: 'middle', horizontal: 'left', indent: 1, wrapText: true };
  srcSheet.getRow(2).height = 24;
  srcSheet.addRow([]);

  const srcHdr = srcSheet.addRow([
    'No',
    'Kode Source',
    'Quarter',
    'Kelompok (Opsional)',
    'Nama Activity',
    'First Plan',
    'Approved Saat Ini',
    'Tambah (+)',
    'Kurangi (-)',
    'Pindah Keluar (-)',
    'Approved Final',
    'Tujuan Pindah / Alasan Perubahan',
    'Catatan',
  ]);
  styleHeaderRow(srcHdr, 'FF0F766E');

  fySources.forEach((src, idx) => {
    const rowNum = 5 + idx;
    const r = srcSheet.addRow([
      idx + 1,
      src.code,
      `Q${src.quarter}`,
      normalizeSourceCategory(src.sourceCategory),
      src.activityName,
      src.firstPlanAmount,
      src.currentAmount,
      0,
      0,
      0,
      { formula: `G${rowNum}+H${rowNum}-I${rowNum}-J${rowNum}`, result: src.currentAmount },
      '',
      src.notes,
    ]);
    styleBodyRow(r, idx % 2 === 1);
    r.getCell(1).alignment = { vertical: 'middle', horizontal: 'center' };
    r.getCell(3).alignment = { vertical: 'middle', horizontal: 'center' };
    r.getCell(4).alignment = { vertical: 'middle', horizontal: 'center' };
    r.getCell(8).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEAF6F2' } };
    r.getCell(9).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFDEEEF' } };
    r.getCell(10).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF4E8' } };
    r.getCell(11).font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FF172033' } };
    for (const c of [6, 7, 8, 9, 10, 11]) {
      r.getCell(c).numFmt = '"Rp "#,##0;-"Rp "#,##0;"0"';
      r.getCell(c).alignment = { vertical: 'middle', horizontal: 'right' };
    }
  });

  srcSheet.columns = [
    { width: 6 },
    { width: 16 },
    { width: 10 },
    { width: 18 },
    { width: 34 },
    { width: 18 },
    { width: 18 },
    { width: 15 },
    { width: 15 },
    { width: 17 },
    { width: 18 },
    { width: 30 },
    { width: 26 },
  ];

  const maxSrcValRow = Math.max(80, 5 + fySources.length + 30);
  for (let r = 5; r <= maxSrcValRow; r++) {
    srcSheet.getCell(`C${r}`).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: ['"Q1,Q2,Q3,Q4"'],
    };
  }

  /* ---------- SHEET 2: SP ---------- */
  const spSheet = wb.addWorksheet(UNIFIED_SHEET_NAMES.SP, {
    views: [{ state: 'frozen', ySplit: 4 }],
  });
  spSheet.mergeCells('A1:P1');
  const spTitle = spSheet.getCell('A1');
  spTitle.value = `SHEET 2 · DATA SP (SAP) — FY${fiscalYear}`;
  spTitle.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF172033' } };
  spTitle.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEBF2F9' } };
  spTitle.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  spSheet.getRow(1).height = 28;

  spSheet.mergeCells('A2:P2');
  const spGuide = spSheet.getCell('A2');
  spGuide.value =
    'Wajib memilih Kode Source / Nama Source Budget dari sheet "Budget Approval". Kolom Top Up (+) & Top Down (-) terpisah; jika nominal SP berubah, posisi bulan create date awal otomatis dipertahankan.';
  spGuide.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF334155' } };
  spGuide.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF4F6FA' } };
  spGuide.alignment = { vertical: 'middle', horizontal: 'left', indent: 1, wrapText: true };
  spSheet.getRow(2).height = 26;
  spSheet.addRow([]);

  const spHdr = spSheet.addRow([
    'No',
    'No SP',
    'Kode Source',
    'Nama Source Budget',
    'Tanggal Pembuatan SP',
    'Nama Activity',
    'Budget Period Mulai',
    'Budget Period Sampai',
    'Nominal SP Awal',
    'Top Up (+)',
    'Top Down (-)',
    'SP Final',
    'Quarter Efektif',
    'Catatan Koreksi Quarter',
    'Alasan Top Up / Top Down',
    'Catatan',
  ]);
  styleHeaderRow(spHdr, 'FF1D4ED8');

  fySp.forEach((sp, idx) => {
    const rowNum = 5 + idx;
    const qInfo = resolveSpEffectiveQuarter(sp);
    const src = sp.budgetSourceId ? sourceById.get(sp.budgetSourceId) : undefined;
    const r = spSheet.addRow([
      idx + 1,
      sp.spNumber,
      src?.code ?? '',
      src?.activityName ?? '',
      sp.transactionDate,
      sp.activityName,
      sp.budgetPeriodStart,
      sp.budgetPeriodEnd,
      sp.spAmount,
      0,
      0,
      { formula: `I${rowNum}+J${rowNum}-K${rowNum}`, result: sp.spAmount },
      qInfo.quarterLabel,
      sp.quarterNote || qInfo.quarterNote || '',
      '',
      sp.notes,
    ]);
    styleBodyRow(r, idx % 2 === 1);
    r.getCell(1).alignment = { vertical: 'middle', horizontal: 'center' };
    r.getCell(5).alignment = { vertical: 'middle', horizontal: 'center' };
    r.getCell(7).alignment = { vertical: 'middle', horizontal: 'center' };
    r.getCell(8).alignment = { vertical: 'middle', horizontal: 'center' };
    r.getCell(10).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEAF6F2' } };
    r.getCell(11).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFDEEEF' } };
    r.getCell(12).font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FF172033' } };
    r.getCell(13).alignment = { vertical: 'middle', horizontal: 'center' };
    for (const c of [9, 10, 11, 12]) {
      r.getCell(c).numFmt = '"Rp "#,##0;-"Rp "#,##0;"0"';
      r.getCell(c).alignment = { vertical: 'middle', horizontal: 'right' };
    }
  });

  spSheet.columns = [
    { width: 6 },
    { width: 16 },
    { width: 15 },
    { width: 30 },
    { width: 19 },
    { width: 34 },
    { width: 18 },
    { width: 18 },
    { width: 18 },
    { width: 16 },
    { width: 16 },
    { width: 18 },
    { width: 14 },
    { width: 38 },
    { width: 26 },
    { width: 28 },
  ];

  const maxSpValRow = Math.max(80, 5 + fySp.length + 30);
  const srcRefEnd = Math.max(50, 5 + fySources.length + 30);
  for (let r = 5; r <= maxSpValRow; r++) {
    spSheet.getCell(`C${r}`).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: [`'${UNIFIED_SHEET_NAMES.SOURCE}'!$B$5:$B$${srcRefEnd}`],
    };
    spSheet.getCell(`D${r}`).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: [`'${UNIFIED_SHEET_NAMES.SOURCE}'!$E$5:$E$${srcRefEnd}`],
    };
  }

  /* ---------- SHEET 3: Actual ---------- */
  const actSheet = wb.addWorksheet(UNIFIED_SHEET_NAMES.QUOTATION, {
    views: [{ state: 'frozen', ySplit: 4 }],
  });
  actSheet.mergeCells('A1:M1');
  const actTitle = actSheet.getCell('A1');
  actTitle.value = `SHEET 3 · DATA ACTUAL (QUOTATION / PO / INVOICE) — FY${fiscalYear}`;
  actTitle.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF172033' } };
  actTitle.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3EEFF' } };
  actTitle.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  actSheet.getRow(1).height = 28;

  actSheet.mergeCells('A2:M2');
  const actGuide = actSheet.getCell('A2');
  actGuide.value =
    'Wajib memilih No SP / Nama SP dari sheet "SP". Isi "Amount Revisi (Baru)" hanya jika nominal berubah. Format upload dan download 100% sama.';
  actGuide.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF334155' } };
  actGuide.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF4F6FA' } };
  actGuide.alignment = { vertical: 'middle', horizontal: 'left', indent: 1, wrapText: true };
  actSheet.getRow(2).height = 22;
  actSheet.addRow([]);

  const actHdr = actSheet.addRow([
    'No',
    'No SP',
    'Nama SP',
    'No Quotation',
    'No PO',
    'No E-Approval',
    'Isi Perintilan / Activity',
    'Vendor',
    'Amount Sebelumnya',
    'Amount Revisi (Baru)',
    'Status',
    'Alasan Revisi',
    'Catatan',
  ]);
  styleHeaderRow(actHdr, 'FF6D28D9');

  fyQtn.forEach((q, idx) => {
    const sp = spById.get(q.spId);
    const r = actSheet.addRow([
      idx + 1,
      sp?.spNumber ?? '',
      sp?.activityName ?? '',
      q.quotationNumber,
      q.poNumber,
      q.eApprovalNumber,
      q.activityName,
      q.vendor,
      q.amount,
      null,
      STATUS_LABELS[q.status],
      '',
      q.notes,
    ]);
    styleBodyRow(r, idx % 2 === 1);
    r.getCell(1).alignment = { vertical: 'middle', horizontal: 'center' };
    r.getCell(10).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF4E8' } };
    r.getCell(9).numFmt = '"Rp "#,##0;-"Rp "#,##0;"0"';
    r.getCell(10).numFmt = '"Rp "#,##0;-"Rp "#,##0;"0"';
    r.getCell(9).alignment = { vertical: 'middle', horizontal: 'right' };
    r.getCell(10).alignment = { vertical: 'middle', horizontal: 'right' };
    r.getCell(11).alignment = { vertical: 'middle', horizontal: 'center' };
  });

  actSheet.columns = [
    { width: 6 },
    { width: 16 },
    { width: 26 },
    { width: 15 },
    { width: 16 },
    { width: 18 },
    { width: 32 },
    { width: 24 },
    { width: 18 },
    { width: 19 },
    { width: 15 },
    { width: 24 },
    { width: 26 },
  ];

  const maxActValRow = Math.max(80, 5 + fyQtn.length + 30);
  const spRefEnd = Math.max(50, 5 + fySp.length + 30);
  const statusList = `"${Object.values(STATUS_LABELS).join(',')}"`;
  for (let r = 5; r <= maxActValRow; r++) {
    actSheet.getCell(`B${r}`).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: [`'${UNIFIED_SHEET_NAMES.SP}'!$B$5:$B$${spRefEnd}`],
    };
    actSheet.getCell(`C${r}`).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: [`'${UNIFIED_SHEET_NAMES.SP}'!$F$5:$F$${spRefEnd}`],
    };
    actSheet.getCell(`K${r}`).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: [statusList],
    };
  }

  /* ---------- SHEET 4: BPH (Exact 10 Input Columns) ---------- */
  const bphSheet = wb.addWorksheet(UNIFIED_SHEET_NAMES.BPH, {
    views: [{ state: 'frozen', ySplit: 4 }],
  });
  bphSheet.mergeCells('A1:J1');
  const bphTitle = bphSheet.getCell('A1');
  bphTitle.value = `SHEET 4 · DATA BPH (10 KOLOM · MULTI PRODUK & PENERIMA) — FY${fiscalYear}`;
  bphTitle.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF172033' } };
  bphTitle.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF4E8' } };
  bphTitle.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  bphSheet.getRow(1).height = 28;

  bphSheet.mergeCells('A2:J2');
  const bphGuide = bphSheet.getCell('A2');
  bphGuide.value =
    'Isi 10 kolom input BPH. 1 proses BPH bisa memiliki banyak baris produk & penerima berbeda dengan Nama Event & Tanggal Event yang sama. Gross Up PPh, PPh, dan PPN 11% dihitung otomatis oleh sistem.';
  bphGuide.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF334155' } };
  bphGuide.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF4F6FA' } };
  bphGuide.alignment = { vertical: 'middle', horizontal: 'left', indent: 1, wrapText: true };
  bphSheet.getRow(2).height = 24;
  bphSheet.addRow([]);

  const bphHdr = bphSheet.addRow([...BPH_UPLOAD_HEADERS]);
  styleHeaderRow(bphHdr, 'FFB45309');

  let bphRowIdx = 0;
  for (const b of fyBph) {
    const items = getEffectiveBphItems(b, existingBphItems);
    for (const item of items) {
      const r = bphSheet.addRow([
        b.activityName,
        b.transactionDate,
        item.recipientName,
        formatBphIdentityId(item),
        item.address,
        item.productName,
        item.qty,
        item.cogs,
        item.basicPrice,
        item.pphRate,
      ]);
      styleBodyRow(r, bphRowIdx % 2 === 1);
      r.getCell(2).alignment = { vertical: 'middle', horizontal: 'center' };
      r.getCell(7).alignment = { vertical: 'middle', horizontal: 'center' };
      r.getCell(10).alignment = { vertical: 'middle', horizontal: 'center' };
      for (const c of [8, 9]) {
        r.getCell(c).numFmt = '"Rp "#,##0;-"Rp "#,##0;"0"';
        r.getCell(c).alignment = { vertical: 'middle', horizontal: 'right' };
      }
      bphRowIdx += 1;
    }
  }

  bphSheet.columns = [
    { width: 34 },
    { width: 15 },
    { width: 24 },
    { width: 24 },
    { width: 34 },
    { width: 26 },
    { width: 8 },
    { width: 18 },
    { width: 18 },
    { width: 15 },
  ];

  return wb;
}

export async function buildUnifiedDataWorkbookBuffer(params: {
  fiscalYear: number;
  existingSources: BudgetSource[];
  existingSpEntries: BudgetEntry[];
  existingQuotations: QuotationItem[];
  existingBphEntries: BudgetEntry[];
  existingBphItems?: BphLineItem[];
  customFileName?: string;
}): Promise<{ buffer: ExcelJS.Buffer; filename: string }> {
  const wb = await buildUnifiedDataWorkbook(params);
  const rawName = (params.customFileName || '').trim();
  const safeBase = rawName
    ? rawName.replace(/[\\/:*?"<>|\u0000-\u001F]/g, '_').trim()
    : `Corcom-Budget-FY${params.fiscalYear}-AllInOne.xlsx`;
  const filename = safeBase.toLowerCase().endsWith('.xlsx') ? safeBase : `${safeBase}.xlsx`;
  const buffer = await wb.xlsx.writeBuffer();
  return { buffer, filename };
}

export async function downloadUnifiedDataExcel(params: {
  fiscalYear: number;
  existingSources: BudgetSource[];
  existingSpEntries: BudgetEntry[];
  existingQuotations: QuotationItem[];
  existingBphEntries: BudgetEntry[];
  existingBphItems?: BphLineItem[];
  customFileName?: string;
}): Promise<string> {
  const { buffer, filename } = await buildUnifiedDataWorkbookBuffer(params);
  triggerExcelDownload(buffer, filename);
  return filename;
}

/**
 * Parses a unified 4-sheet Excel workbook (Budget Approval -> SP -> Actual -> BPH)
 * in strict sequential dependency order so newly added Budget Approvals in Sheet 1
 * immediately validate SPs in Sheet 2, and newly added SPs in Sheet 2 immediately
 * validate Actuals in Sheet 3. Also auto-detects legacy single-sheet files.
 */
export async function parseUnifiedExcelWorkbook(params: {
  buffer: ArrayBuffer;
  existingSources: BudgetSource[];
  existingSpEntries: BudgetEntry[];
  existingQuotations: QuotationItem[];
  existingBphEntries: BudgetEntry[];
  existingBphItems?: BphLineItem[];
  fiscalYear: number;
}): Promise<UnifiedExcelParseResult> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(params.buffer);

  const sheetByMode = new Map<ExcelUploadMode, ExcelJS.Worksheet>();
  const detectedSheetNames: string[] = [];

  for (const ws of wb.worksheets) {
    detectedSheetNames.push(ws.name);
    let mode = classifySheetModeByName(ws.name);
    if (!mode) {
      const { headerRow } = extractSheetHeaderAndRows(ws);
      mode = classifySheetModeByHeaders(headerRow);
    }
    if (mode && !sheetByMode.has(mode)) {
      sheetByMode.set(mode, ws);
    }
  }

  const makeEmpty = (mode: ExcelUploadMode): UnifiedSheetParseResult => ({
    mode,
    sheetName: '',
    found: false,
    rows: [],
    missingColumns: [],
    createCount: 0,
    updateCount: 0,
    unchangedCount: 0,
    errorCount: 0,
    impact: null,
  });

  const sheets: Record<ExcelUploadMode, UnifiedSheetParseResult> = {
    SOURCE: makeEmpty('SOURCE'),
    SP: makeEmpty('SP'),
    QUOTATION: makeEmpty('QUOTATION'),
    BPH: makeEmpty('BPH'),
  };

  // 1. Parse Budget Approval (SOURCE) & project newly created/updated sources
  let projectedSources: BudgetSource[] = [...params.existingSources];
  const srcWs = sheetByMode.get('SOURCE');
  if (srcWs) {
    const { headerRow, dataRows } = extractSheetHeaderAndRows(srcWs);
    const parsed = parseRawUploadMatrix({
      mode: 'SOURCE',
      headerRow,
      dataRows,
      existingSources: params.existingSources,
      existingSpEntries: params.existingSpEntries,
      existingQuotations: params.existingQuotations,
      fiscalYear: params.fiscalYear,
    });
    const impact = analyzeUploadImpact({
      mode: 'SOURCE',
      rows: parsed.rows,
      existingSources: params.existingSources,
      existingSpEntries: params.existingSpEntries,
      existingQuotations: params.existingQuotations,
      fiscalYear: params.fiscalYear,
    });
    sheets.SOURCE = {
      mode: 'SOURCE',
      sheetName: srcWs.name,
      found: true,
      rows: parsed.rows,
      missingColumns: parsed.missingColumns,
      createCount: parsed.rows.filter((r) => r.action === 'CREATE').length,
      updateCount: parsed.rows.filter((r) => r.action === 'UPDATE').length,
      unchangedCount: parsed.rows.filter((r) => r.action === 'UNCHANGED').length,
      errorCount: parsed.rows.filter((r) => r.action === 'ERROR').length,
      impact,
    };

    // Project created/updated Budget Sources so Sheet 2 (SP) validates seamlessly
    const nowIso = new Date().toISOString();
    for (const row of parsed.rows) {
      if (row.action === 'UPDATE' && row.matchedId) {
        projectedSources = projectedSources.map((s) =>
          s.id === row.matchedId
            ? {
                ...s,
                activityName: row.activityName || s.activityName,
                sourceCategory: row.sourceCategory ?? s.sourceCategory,
                quarter: row.quarter ?? s.quarter,
                currentAmount: row.amount,
              }
            : s
        );
      } else if (row.action === 'CREATE') {
        const tempId = `__new_src_${row.rowNumber}`;
        const code =
          row.budgetSourceCode ||
          `SRC-${String(row.rowNumber).padStart(2, '0')}`;
        projectedSources.push({
          id: tempId,
          ownerId: 'preview',
          code,
          fiscalYear: params.fiscalYear,
          quarter: row.quarter ?? 1,
          sourceCategory: row.sourceCategory ?? '',
          activityName: row.activityName,
          firstPlanAmount: row.firstPlanAmount ?? row.amount,
          currentAmount: row.amount,
          notes: row.notes,
          revisionCount: 0,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }
    }
  }

  // 2. Parse SP against projectedSources & project newly created/updated SPs
  let projectedSpEntries: BudgetEntry[] = [...params.existingSpEntries];
  const spWs = sheetByMode.get('SP');
  if (spWs) {
    const { headerRow, dataRows } = extractSheetHeaderAndRows(spWs);
    const parsed = parseRawUploadMatrix({
      mode: 'SP',
      headerRow,
      dataRows,
      existingSources: projectedSources,
      existingSpEntries: params.existingSpEntries,
      existingQuotations: params.existingQuotations,
      fiscalYear: params.fiscalYear,
    });
    const impact = analyzeUploadImpact({
      mode: 'SP',
      rows: parsed.rows,
      existingSources: projectedSources,
      existingSpEntries: params.existingSpEntries,
      existingQuotations: params.existingQuotations,
      fiscalYear: params.fiscalYear,
    });
    sheets.SP = {
      mode: 'SP',
      sheetName: spWs.name,
      found: true,
      rows: parsed.rows,
      missingColumns: parsed.missingColumns,
      createCount: parsed.rows.filter((r) => r.action === 'CREATE').length,
      updateCount: parsed.rows.filter((r) => r.action === 'UPDATE').length,
      unchangedCount: parsed.rows.filter((r) => r.action === 'UNCHANGED').length,
      errorCount: parsed.rows.filter((r) => r.action === 'ERROR').length,
      impact,
    };

    const nowIso = new Date().toISOString();
    for (const row of parsed.rows) {
      if (row.action === 'UPDATE' && row.matchedId) {
        projectedSpEntries = projectedSpEntries.map((sp) =>
          sp.id === row.matchedId
            ? {
                ...sp,
                spNumber: row.spNumber || sp.spNumber,
                activityName: row.activityName || sp.activityName,
                spAmount: row.amount,
                budgetSourceId: row.matchedSourceId ?? sp.budgetSourceId,
              }
            : sp
        );
      } else if (row.action === 'CREATE') {
        const tempSpId = `__new_sp_${row.rowNumber}`;
        projectedSpEntries.push({
          id: tempSpId,
          ownerId: 'preview',
          entryType: 'STANDARD',
          budgetSourceId: row.matchedSourceId ?? '',
          sourceCategory: row.sourceCategory ?? '',
          activityName: row.activityName,
          category: row.category || 'SP',
          vendor: row.vendor,
          transactionDate: row.transactionDate,
          budgetPeriodStart: row.budgetPeriodStart,
          budgetPeriodEnd: row.budgetPeriodEnd,
          fiscalYear: params.fiscalYear,
          spNumber: row.spNumber,
          spAmount: row.amount,
          quotationNumber: '',
          quotationAmount: 0,
          poNumber: '',
          poAmount: 0,
          eApprovalNumber: '',
          eApprovalAmount: 0,
          pphRate: 0,
          pphAmount: 0,
          quarterNote: row.quarterNote ?? '',
          status: 'DRAFT',
          notes: row.notes,
          revisionCount: 0,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      }
    }
  }

  // 3. Parse Actual (QUOTATION) against projectedSpEntries
  const actWs = sheetByMode.get('QUOTATION');
  if (actWs) {
    const { headerRow, dataRows } = extractSheetHeaderAndRows(actWs);
    const parsed = parseRawUploadMatrix({
      mode: 'QUOTATION',
      headerRow,
      dataRows,
      existingSources: projectedSources,
      existingSpEntries: projectedSpEntries,
      existingQuotations: params.existingQuotations,
      fiscalYear: params.fiscalYear,
    });
    const impact = analyzeUploadImpact({
      mode: 'QUOTATION',
      rows: parsed.rows,
      existingSources: projectedSources,
      existingSpEntries: projectedSpEntries,
      existingQuotations: params.existingQuotations,
      fiscalYear: params.fiscalYear,
    });
    sheets.QUOTATION = {
      mode: 'QUOTATION',
      sheetName: actWs.name,
      found: true,
      rows: parsed.rows,
      missingColumns: parsed.missingColumns,
      createCount: parsed.rows.filter((r) => r.action === 'CREATE').length,
      updateCount: parsed.rows.filter((r) => r.action === 'UPDATE').length,
      unchangedCount: parsed.rows.filter((r) => r.action === 'UNCHANGED').length,
      errorCount: parsed.rows.filter((r) => r.action === 'ERROR').length,
      impact,
    };
  }

  // 4. Parse BPH
  const bphWs = sheetByMode.get('BPH');
  if (bphWs) {
    const { headerRow, dataRows } = extractSheetHeaderAndRows(bphWs);
    const parsed = parseRawUploadMatrix({
      mode: 'BPH',
      headerRow,
      dataRows,
      existingSources: projectedSources,
      existingSpEntries: projectedSpEntries,
      existingQuotations: params.existingQuotations,
      existingBphEntries: params.existingBphEntries,
      existingBphItems: params.existingBphItems,
      fiscalYear: params.fiscalYear,
    });
    sheets.BPH = {
      mode: 'BPH',
      sheetName: bphWs.name,
      found: true,
      rows: parsed.rows,
      missingColumns: parsed.missingColumns,
      createCount: parsed.rows.filter((r) => r.action === 'CREATE').length,
      updateCount: parsed.rows.filter((r) => r.action === 'UPDATE').length,
      unchangedCount: parsed.rows.filter((r) => r.action === 'UNCHANGED').length,
      errorCount: parsed.rows.filter((r) => r.action === 'ERROR').length,
      impact: null,
    };
  }

  const allList = [sheets.SOURCE, sheets.SP, sheets.QUOTATION, sheets.BPH];
  const totalCreate = allList.reduce((s, x) => s + x.createCount, 0);
  const totalUpdate = allList.reduce((s, x) => s + x.updateCount, 0);
  const totalUnchanged = allList.reduce((s, x) => s + x.unchangedCount, 0);
  const totalErrors = allList.reduce((s, x) => s + x.errorCount, 0);
  const combinedWarnings: UploadImpactWarning[] = [];
  for (const s of allList) {
    if (s.impact?.warnings?.length) {
      combinedWarnings.push(...s.impact.warnings);
    }
  }

  return {
    detectedSheetNames,
    sheets,
    totalCreate,
    totalUpdate,
    totalUnchanged,
    totalErrors,
    totalActionable: totalCreate + totalUpdate,
    combinedWarnings,
    requiresCheckSp: Boolean(sheets.SOURCE.impact?.requiresCheckSp),
    requiresCheckAktual: Boolean(
      sheets.SOURCE.impact?.requiresCheckAktual || sheets.SP.impact?.requiresCheckAktual
    ),
  };
}

