export type EntryType = 'STANDARD' | 'BPH';

export type BudgetStatus = 'DRAFT' | 'QUOTATION' | 'PO_ISSUED' | 'E_APPROVAL' | 'PAID';

export type PphRate = 0 | 2 | 2.5 | 5;

export type BphPphRate = 2 | 2.5 | 5;

export type BphRecipientType = 'PRIBADI' | 'PERUSAHAAN_LEMBAGA';

export type BudgetSourceCategory = string;

export type SourceMovementType =
  | 'INITIAL'
  | 'TOP_UP'
  | 'TOP_DOWN'
  | 'TRANSFER_OUT'
  | 'TRANSFER_IN';

export type RevisionTargetType = 'SP' | 'QUOTATION' | 'BPH';

export type RevisionSource = 'MANUAL' | 'EXCEL_UPLOAD';

export type ExcelUploadMode = 'SOURCE' | 'SP' | 'QUOTATION' | 'BPH';

export interface BudgetSource {
  id: string;
  ownerId: string;
  code: string; // e.g. SRC-Q1-01
  fiscalYear: number;
  quarter: 1 | 2 | 3 | 4;
  sourceCategory: BudgetSourceCategory; // Opsional / bebas (misal: Branding, Sponsorship, Media, Event, Digital, dll.)
  activityName: string;
  firstPlanAmount: number; // First plan awal (baseline pembanding Actual vs First Plan)
  currentAmount: number; // Budget Approval terkini setelah tambah / kurangi / pindah keluar
  notes: string;
  revisionCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface BudgetSourceMovement {
  id: string;
  ownerId: string;
  sourceId: string;
  fiscalYear: number;
  movementType: SourceMovementType;
  amount: number; // Nilai perubahan (positif)
  oldAmount: number;
  newAmount: number;
  relatedSourceId: string;
  relatedSourceName: string;
  reason: string;
  changedBy: string;
  source: RevisionSource;
  revisionNumber: number;
  changedAt: string;
}

export interface BudgetSourceFormInput {
  code?: string;
  fiscalYear: number;
  quarter: 1 | 2 | 3 | 4;
  sourceCategory: BudgetSourceCategory;
  activityName: string;
  firstPlanAmount: number;
  notes: string;
}

export interface BudgetSourceAdjustmentInput {
  movementType: 'TOP_UP' | 'TOP_DOWN' | 'TRANSFER_OUT';
  amount: number;
  destinationSourceId?: string;
  externalTargetLabel?: string;
  reason: string;
  changedBy: string;
  source?: RevisionSource;
  activityName?: string;
  sourceCategory?: BudgetSourceCategory;
  quarter?: 1 | 2 | 3 | 4;
  notes?: string;
}

export interface BudgetEntry {
  id: string;
  ownerId: string;
  entryType: EntryType; // 'STANDARD' = SP (induk untuk Aktual), 'BPH' = 1 proses BPH / Sponsor Produk
  budgetSourceId?: string; // ID Source Budget / Budget Approval induk (wajib untuk SP baru)
  sourceCategory?: BudgetSourceCategory; // Tag kelompok bebas (opsional)
  activityName: string;
  category: string;
  vendor: string;
  transactionDate: string; // YYYY-MM-DD (Tanggal Pembuatan SP / Tanggal Event BPH)
  budgetPeriodStart: string; // YYYY-MM-DD
  budgetPeriodEnd: string; // YYYY-MM-DD (budget period sampai kapan)
  fiscalYear: number; // e.g. 2026 => Apr 2026 - Mar 2027
  spNumber: string;
  spAmount: number;
  quotationNumber: string;
  quotationAmount: number; // Selalu sinkron dengan PO & E-Approval (= total perintilan Aktual bila ada)
  poNumber: string;
  poAmount: number;
  eApprovalNumber: string;
  eApprovalAmount: number; // Untuk BPH = Total Basic Price semua item penerima/produk
  pphRate: PphRate; // Untuk BPH: 2/2.5/5 jika seragam, 0 jika campuran multi-tarif
  pphAmount: number; // Untuk BPH = Total PPh semua item
  // Extended BPH rollup fields
  cogs?: number; // Total COGS
  basicPrice?: number; // Total Basic Price (sinkron dengan eApprovalAmount pada BPH)
  grossUpPph?: number; // Total Gross Up PPh
  ppnAmount?: number; // Total PPN 11%
  recipientType?: BphRecipientType;
  recipientName?: string; // Ringkasan penerima
  npwp?: string;
  ktp?: string;
  address?: string;
  productName?: string; // Ringkasan produk
  qty?: number; // Total Qty
  // Auto quarter override note (Req M)
  quarterNote?: string;
  status: BudgetStatus;
  notes: string;
  revisionCount: number;
  createdAt: string; // ISO string for UI / localStorage
  updatedAt: string; // ISO string for UI / localStorage
}

export interface BphLineItem {
  id: string;
  ownerId: string;
  bphId: string; // ID induk BPH (BudgetEntry dengan entryType === 'BPH')
  fiscalYear: number;
  recipientType: BphRecipientType;
  recipientName: string;
  npwp: string;
  ktp: string;
  address: string;
  productName: string;
  qty: number;
  cogs: number;
  basicPrice: number;
  pphRate: BphPphRate; // 2 | 2.5 | 5
  grossUpPph: number; // Basic Price / (1 - rate%)
  pphAmount: number; // rate% × Gross Up PPh
  ppnAmount: number; // Basic Price × 11%
  createdAt: string;
  updatedAt: string;
}

export interface BphLineItemInput {
  id?: string;
  recipientType: BphRecipientType;
  recipientName: string;
  npwp: string;
  ktp: string;
  address: string;
  productName: string;
  qty: number;
  cogs: number;
  basicPrice: number;
  pphRate: BphPphRate;
}

export interface QuotationItem {
  id: string;
  ownerId: string;
  spId: string; // ID parent SP (BudgetEntry dengan entryType === 'STANDARD')
  fiscalYear: number;
  activityName: string; // Deskripsi perintilan / aktual
  vendor: string;
  transactionDate: string; // YYYY-MM-DD (mengikuti SP induk)
  budgetPeriodStart: string; // YYYY-MM-DD (mengikuti SP induk)
  budgetPeriodEnd: string; // YYYY-MM-DD (mengikuti SP induk)
  quotationNumber: string;
  poNumber: string;
  eApprovalNumber: string;
  amount: number; // Selalu sama untuk Quotation = PO = E-Approval
  status: BudgetStatus;
  notes: string;
  revisionCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface BudgetRevision {
  id: string;
  ownerId: string;
  budgetId: string; // ID parent SP / BPH
  targetType: RevisionTargetType;
  targetId: string; // ID SP, QuotationItem, atau BPH
  source: RevisionSource;
  revisionNumber: number;
  changedBy: string;
  reason: string;
  syncSummary: string;
  oldActivityName: string;
  newActivityName: string;
  oldVendor: string;
  newVendor: string;
  oldPeriodEnd: string;
  newPeriodEnd: string;
  oldSpAmount: number;
  newSpAmount: number;
  oldActualAmount: number;
  newActualAmount: number;
  oldPphRate: PphRate;
  newPphRate: PphRate;
  oldPphAmount: number;
  newPphAmount: number;
  oldStatus: BudgetStatus;
  newStatus: BudgetStatus;
  changedAt: string; // ISO string
}

export interface BudgetFormInput {
  entryType: EntryType;
  budgetSourceId?: string;
  sourceCategory?: BudgetSourceCategory;
  activityName: string;
  category: string;
  vendor: string;
  transactionDate: string;
  budgetPeriodStart: string;
  budgetPeriodEnd: string;
  spNumber: string;
  spAmount: number;
  quotationNumber: string;
  poNumber: string;
  eApprovalNumber: string;
  actualAmount: number;
  pphRate: BphPphRate;
  // Extended BPH fields
  cogs?: number;
  basicPrice?: number;
  recipientType?: BphRecipientType;
  recipientName?: string;
  npwp?: string;
  ktp?: string;
  address?: string;
  productName?: string;
  qty?: number;
  bphItems?: BphLineItemInput[];
  status: BudgetStatus;
  notes: string;
}

export interface QuotationFormInput {
  spId: string;
  activityName: string;
  vendor: string;
  transactionDate: string;
  budgetPeriodStart: string;
  budgetPeriodEnd: string;
  quotationNumber: string;
  poNumber: string;
  eApprovalNumber: string;
  amount: number;
  status: BudgetStatus;
  notes: string;
}

export interface BudgetRevisionInput {
  budgetSourceId?: string;
  sourceCategory?: BudgetSourceCategory;
  activityName: string;
  category: string;
  vendor: string;
  transactionDate: string;
  budgetPeriodStart: string;
  budgetPeriodEnd: string;
  spNumber: string;
  spAmount: number;
  quotationNumber: string;
  poNumber: string;
  eApprovalNumber: string;
  actualAmount: number;
  pphRate: BphPphRate;
  // Extended BPH fields
  cogs?: number;
  basicPrice?: number;
  recipientType?: BphRecipientType;
  recipientName?: string;
  npwp?: string;
  ktp?: string;
  address?: string;
  productName?: string;
  qty?: number;
  bphItems?: BphLineItemInput[];
  status: BudgetStatus;
  notes: string;
  reason: string;
  changedBy: string;
  source?: RevisionSource;
}

export interface QuotationRevisionInput {
  activityName: string;
  vendor: string;
  transactionDate: string;
  budgetPeriodStart: string;
  budgetPeriodEnd: string;
  quotationNumber: string;
  poNumber: string;
  eApprovalNumber: string;
  amount: number;
  status: BudgetStatus;
  notes: string;
  reason: string;
  changedBy: string;
  source?: RevisionSource;
}

export interface FiscalMonthInfo {
  fiscalMonthIndex: number; // 1 (Apr) .. 12 (Mar)
  calendarMonth: number; // 1..12
  calendarYear: number;
  labelShort: string; // 'Apr', 'Mei', ...
  labelFull: string; // 'April 2026', ...
  quarter: 1 | 2 | 3 | 4; // Q1=Apr-Jun, Q2=Jul-Sep, Q3=Oct-Dec, Q4=Jan-Mar
  quarterLabel: 'Q1' | 'Q2' | 'Q3' | 'Q4';
}

export interface MonthlySummaryRow extends FiscalMonthInfo {
  spBudget: number;
  actualAmount: number; // Realisasi dari Aktual SP (bukan BPH)
  spareSp: number;
  bphActual: number; // Basic Price BPH
  bphPph: number;
  bphPpn: number;
  totalUsage: number; // actualAmount + bphActual (BPH dimasukkan ke total)
  utilizationPct: number; // actualAmount / spBudget * 100
  spCount: number;
  quotationCount: number;
  bphCount: number;
  totalCount: number;
}

export interface QuarterSummaryRow {
  quarter: 1 | 2 | 3 | 4;
  quarterLabel: 'Q1' | 'Q2' | 'Q3' | 'Q4';
  monthsRangeLabel: string; // 'Apr – Jun 2026'
  spBudget: number;
  actualAmount: number;
  spareSp: number;
  bphActual: number;
  bphPph: number;
  bphPpn: number;
  totalUsage: number; // actualAmount + bphActual
  utilizationPct: number;
  entryCount: number;
  spCount: number;
  movedByTitleCount: number;
}

export interface PphBreakdownRow {
  rate: BphPphRate;
  label: string;
  description: string;
  entryCount: number;
  grossAmount: number; // Gross Up PPh = Basic Price / (1 - rate%)
  pphAmount: number; // rate% × Gross Up PPh
  ppnAmount: number; // 11% × Basic Price
  netAmount: number; // Basic Price
}

export interface FiscalYearSummary {
  fiscalYear: number;
  label: string; // 'FY2026 (Apr 2026 – Mar 2027)'
  totalSpBudget: number;
  totalActual: number; // Realisasi dari Aktual SP (Quotation/PO/E-Approval)
  totalSpareSp: number;
  totalBphActual: number; // Total Basic Price BPH
  totalBphCogs: number;
  totalBphGrossUpPph: number;
  totalBphPph: number;
  totalBphPpn: number;
  totalUsage: number; // totalActual + totalBphActual
  utilizationPct: number; // totalActual / totalSpBudget * 100
  spCount: number;
  quotationCount: number;
  bphCount: number;
  totalCount: number;
  overBudgetCount: number;
  expiringSoonCount: number;
  expiredCount: number;
  quarterMovedCount: number;
  months: MonthlySummaryRow[];
  quarters: QuarterSummaryRow[];
  pphBreakdown: PphBreakdownRow[];
}

export interface SummaryDrilldownPayload {
  title: string;
  subtitle: string;
  monthFilter?: string; // 'YYYY-MM'
  quarterFilter?: 'Q1' | 'Q2' | 'Q3' | 'Q4';
  scope?: 'ALL' | 'SP' | 'SPARE_SP' | 'ACTUAL' | 'ACTUAL_WITH_BPH' | 'BPH';
}

export interface ExcelParsedRow {
  rowNumber: number;
  action: 'CREATE' | 'UPDATE' | 'UNCHANGED' | 'ERROR';
  errorMessage?: string;
  matchedId?: string;
  matchedParentSpId?: string;
  matchedParentSpName?: string;
  matchedParentBphId?: string;
  matchedBphItemId?: string;
  // Source Budget fields (Mode SOURCE & link on Mode SP)
  matchedSourceId?: string;
  budgetSourceCode?: string;
  budgetSourceName?: string;
  sourceCategory?: BudgetSourceCategory;
  quarter?: 1 | 2 | 3 | 4;
  firstPlanAmount?: number;
  sourceAdd?: number;
  sourceReduce?: number;
  sourceTransferOut?: number;
  transferTargetName?: string;
  monthRaw: string;
  transactionDate: string; // YYYY-MM-DD (Tanggal Pembuatan SP / Tanggal BPH)
  budgetPeriodStart: string;
  budgetPeriodEnd: string;
  spNumber: string;
  activityName: string;
  category: string;
  vendor: string;
  spBaseAmount?: number; // Nominal SP Awal
  spTopUp?: number; // Top Up (+) terpisah (Req g)
  spTopDown?: number; // Top Down (-) terpisah (Req g)
  spAdjustment?: number; // Net Top Up - Top Down
  quarterNote?: string; // Note jika pindah Q otomatis dari judul SP (Req M)
  amount: number; // SP Final / Actual Amount / BPH Basic Price
  oldAmount?: number;
  previousAmount?: number;
  oldActivityName?: string;
  quotationNumber: string;
  poNumber: string;
  eApprovalNumber: string;
  // BPH fields (Req h)
  cogs?: number;
  basicPrice?: number;
  pphRate?: BphPphRate;
  recipientType?: BphRecipientType;
  recipientName?: string;
  npwp?: string;
  ktp?: string;
  address?: string;
  productName?: string;
  qty?: number;
  statusLabel?: string;
  notes: string;
  reason: string;
}

export interface UploadImpactWarning {
  severity: 'warning' | 'danger' | 'info';
  title: string;
  detail: string;
}

export interface UploadImpactReport {
  mode: ExcelUploadMode;
  changedCount: number;
  createdCount: number;
  affectedSpCount: number;
  affectedQuotationCount: number;
  overLimitCount: number;
  missingExistingCount: number;
  requiresCheckSp: boolean;
  requiresCheckAktual: boolean;
  headline: string;
  warnings: UploadImpactWarning[];
}

export interface SyncReminderState {
  fiscalYear: number;
  checkSp: boolean;
  checkAktual: boolean;
  sourceLabel: string; // e.g. "Upload Budget Source" or "Revisi Budget Source"
  headline: string;
  details: string[];
  updatedAt: string;
}

export const FIELD_LIMITS = {
  id: 128,
  activityName: 160,
  category: 60,
  vendor: 120,
  docNumber: 60,
  npwp: 40,
  ktp: 40,
  address: 300,
  productName: 160,
  quarterNote: 240,
  notes: 500,
  reason: 300,
  syncSummary: 200,
  changedBy: 120,
  maxAmount: 1_000_000_000_000,
} as const;

export const BUDGET_CATEGORIES = [
  'Event & Exhibition',
  'CSR & Pendidikan',
  'Digital Marketing',
  'POSM & Branding',
  'Production & Creative',
  'KOL & Media',
  'Sponsor Produk BPH',
  'Sales Promotion',
  'Lainnya',
] as const;

export const STATUS_LABELS: Record<BudgetStatus, string> = {
  DRAFT: 'Draft SP',
  QUOTATION: 'Quotation',
  PO_ISSUED: 'PO Terbit',
  E_APPROVAL: 'E-Approval PGI',
  PAID: 'Lunas / Paid',
};

export const RECIPIENT_TYPE_LABELS: Record<BphRecipientType, string> = {
  PRIBADI: 'Pribadi',
  PERUSAHAAN_LEMBAGA: 'Perusahaan / Lembaga',
};

export const PPH_OPTIONS: {
  rate: BphPphRate;
  label: string;
  shortDesc: string;
  detailDesc: string;
}[] = [
  {
    rate: 5,
    label: '5%',
    shortDesc: 'PPh hadiah perorang',
    detailDesc: 'PPh 5% — PPh hadiah perorang',
  },
  {
    rate: 2,
    label: '2%',
    shortDesc: 'PPh perusahaan',
    detailDesc: 'PPh 2% — PPh perusahaan',
  },
  {
    rate: 2.5,
    label: '2,5%',
    shortDesc: 'PPh perorang',
    detailDesc: 'PPh 2,5% — PPh perorang',
  },
];

export const SOURCE_GROUP_SUGGESTIONS = [
  'Branding',
  'Sponsorship',
  'Media',
  'Event',
  'Digital',
  'CSR',
  'Trade Promo',
] as const;

export const SOURCE_MOVEMENT_LABELS: Record<SourceMovementType, string> = {
  INITIAL: 'First Plan',
  TOP_UP: 'Tambah (+)',
  TOP_DOWN: 'Kurangi (−)',
  TRANSFER_OUT: 'Pindah Keluar',
  TRANSFER_IN: 'Pindah Masuk',
};

export const EXCEL_MODE_LABELS: Record<
  ExcelUploadMode,
  { title: string; shortTitle: string; desc: string }
> = {
  SOURCE: {
    title: 'Source Budget (Approval)',
    shortTitle: '1. Approval',
    desc: 'Approval awal per kuartal (First Plan, tambah, kurangi, pindah keluar).',
  },
  SP: {
    title: 'File SP (Approval by System)',
    shortTitle: '2. SP',
    desc: 'SP per Source Budget, lengkap dengan Top Up (+) & Top Down (−).',
  },
  QUOTATION: {
    title: 'File Aktual (Quotation / PO / E-Approval)',
    shortTitle: '3. Aktual',
    desc: 'Realisasi per SP induk (daftar SP sudah otomatis ada di template).',
  },
  BPH: {
    title: 'File BPH (10 Kolom)',
    shortTitle: '4. BPH',
    desc: '1 event bisa banyak baris produk & penerima berbeda; pajak dihitung otomatis.',
  },
};
