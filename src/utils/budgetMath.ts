import {
  type BphLineItem,
  type BphLineItemInput,
  type BphPphRate,
  type BudgetEntry,
  type BudgetFormInput,
  type BudgetRevision,
  type BudgetRevisionInput,
  type BudgetSource,
  type BudgetSourceAdjustmentInput,
  type BudgetSourceCategory,
  type BudgetSourceFormInput,
  type BudgetSourceMovement,
  type FiscalMonthInfo,
  type FiscalYearSummary,
  type MonthlySummaryRow,
  type PphBreakdownRow,
  type QuarterSummaryRow,
  type QuotationFormInput,
  type QuotationItem,
  type QuotationRevisionInput,
  FIELD_LIMITS,
  PPH_OPTIONS,
} from '../types/budget';

export function normalizeSourceCategory(raw?: string | null): string {
  const trimmed = (raw ?? '').trim().slice(0, FIELD_LIMITS.category);
  if (!trimmed) return '';
  if (trimmed.toUpperCase() === 'BRANDING') return 'Branding';
  if (trimmed.toUpperCase() === 'SPONSORSHIP') return 'Sponsorship';
  return trimmed;
}

export const MONTH_NAMES_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Ags',
  'Sep',
  'Okt',
  'Nov',
  'Des',
] as const;

export const MONTH_NAMES_FULL = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
] as const;

export const FISCAL_MONTH_ORDER = [4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3] as const;

export function getPphCategoryName(rate: number): string {
  if (rate === 5) return 'PPh hadiah perorang';
  if (rate === 2) return 'PPh perusahaan';
  if (rate === 2.5) return 'PPh perorang';
  return '—';
}

/**
 * Parses YYYY-MM-DD safely without UTC timezone shifting bugs.
 */
export function parseIsoDate(dateStr: string): { year: number; month: number; day: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) {
    throw new Error(`Format tanggal tidak valid: "${dateStr}". Gunakan YYYY-MM-DD.`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    throw new Error(`Tanggal di luar jangkauan kalender: "${dateStr}".`);
  }
  return { year, month, day };
}

export function isValidIsoDate(dateStr: string): boolean {
  try {
    parseIsoDate(dateStr);
    return true;
  } catch {
    return false;
  }
}

/**
 * Parses Indonesian/English month names or date strings into YYYY-MM-DD.
 * e.g. "Mei" in FY2026 => "2026-05-15", "Januari 2027" => "2027-01-15", "2026-04-20" => "2026-04-20"
 */
export function parseFlexibleDateOrMonth(raw: string, fallbackFiscalYear: number): string | null {
  const cleaned = raw.trim();
  if (!cleaned) return null;

  // Exact YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(cleaned)) {
    return isValidIsoDate(cleaned) ? cleaned : null;
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const dmy = /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/.exec(cleaned);
  if (dmy) {
    const day = String(Number(dmy[1])).padStart(2, '0');
    const month = String(Number(dmy[2])).padStart(2, '0');
    const year = dmy[3];
    const iso = `${year}-${month}-${day}`;
    return isValidIsoDate(iso) ? iso : null;
  }

  // YYYY-MM
  const ym = /^(\d{4})[\/\-](\d{1,2})$/.exec(cleaned);
  if (ym) {
    const year = ym[1];
    const month = String(Number(ym[2])).padStart(2, '0');
    const iso = `${year}-${month}-15`;
    return isValidIsoDate(iso) ? iso : null;
  }

  // Month name (with optional year)
  const lower = cleaned.toLowerCase();
  const monthAliases: Record<string, number> = {
    jan: 1, januari: 1, january: 1,
    feb: 2, februari: 2, february: 2,
    mar: 3, maret: 3, march: 3,
    apr: 4, april: 4,
    mei: 5, may: 5,
    jun: 6, juni: 6, june: 6,
    jul: 7, juli: 7, july: 7,
    agu: 8, ags: 8, agt: 8, agustus: 8, aug: 8, august: 8,
    sep: 9, sept: 9, september: 9,
    okt: 10, oktober: 10, oct: 10, october: 10,
    nov: 11, november: 11,
    des: 12, desember: 12, dec: 12, december: 12,
  };

  const parts = lower.split(/[\s\-\/]+/);
  let foundMonth: number | null = null;
  let foundYear: number | null = null;

  for (const part of parts) {
    if (monthAliases[part]) {
      foundMonth = monthAliases[part];
    } else if (/^\d{4}$/.test(part)) {
      foundYear = Number(part);
    } else if (/^\d{2}$/.test(part)) {
      foundYear = 2000 + Number(part);
    }
  }

  if (foundMonth !== null) {
    const resolvedYear =
      foundYear ?? (foundMonth >= 4 ? fallbackFiscalYear : fallbackFiscalYear + 1);
    return `${resolvedYear}-${String(foundMonth).padStart(2, '0')}-15`;
  }

  return null;
}

/**
 * Panasonic Fiscal Year starts in April.
 * e.g. 2026-04-01 .. 2027-03-31 => FY 2026
 *      2027-01-15 => FY 2026 (Q4)
 */
export function getPanasonicFiscalYear(dateStr: string): number {
  const { year, month } = parseIsoDate(dateStr);
  return month >= 4 ? year : year - 1;
}

/**
 * Panasonic Fiscal Quarter (Q1: Apr–Jun, Q2: Jul–Sep, Q3: Oct–Dec, Q4: Jan–Mar).
 */
export function getPanasonicQuarter(calendarMonth: number): 1 | 2 | 3 | 4 {
  if (calendarMonth >= 4 && calendarMonth <= 6) return 1;
  if (calendarMonth >= 7 && calendarMonth <= 9) return 2;
  if (calendarMonth >= 10 && calendarMonth <= 12) return 3;
  return 4;
}

/**
 * Returns 1-based month index in Panasonic FY (1 = April, 12 = March).
 */
export function getFiscalMonthIndex(calendarMonth: number): number {
  return calendarMonth >= 4 ? calendarMonth - 3 : calendarMonth + 9;
}

/**
 * Returns all 12 months of a Panasonic Fiscal Year in order (Apr..Mar).
 */
export function getFiscalYearMonths(fiscalYear: number): FiscalMonthInfo[] {
  return FISCAL_MONTH_ORDER.map((calendarMonth, idx) => {
    const calendarYear = calendarMonth >= 4 ? fiscalYear : fiscalYear + 1;
    const quarter = getPanasonicQuarter(calendarMonth);
    return {
      fiscalMonthIndex: idx + 1,
      calendarMonth,
      calendarYear,
      labelShort: MONTH_NAMES_SHORT[calendarMonth - 1],
      labelFull: `${MONTH_NAMES_FULL[calendarMonth - 1]} ${calendarYear}`,
      quarter,
      quarterLabel: `Q${quarter}` as 'Q1' | 'Q2' | 'Q3' | 'Q4',
    };
  });
}

export function getFiscalYearBounds(fiscalYear: number): { start: string; end: string } {
  return {
    start: `${fiscalYear}-04-01`,
    end: `${fiscalYear + 1}-03-31`,
  };
}

export function getDaysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

export function getWeekOfMonth(day: number): 1 | 2 | 3 | 4 | 5 {
  if (day <= 7) return 1;
  if (day <= 14) return 2;
  if (day <= 21) return 3;
  if (day <= 28) return 4;
  return 5;
}

export function getWeekDateBounds(
  year: number,
  month: number,
  weekOfMonth: 1 | 2 | 3 | 4 | 5
): {
  startDay: number;
  endDay: number;
  startDate: string;
  endDate: string;
} {
  const daysInMonth = getDaysInMonth(year, month);
  const startDay = (weekOfMonth - 1) * 7 + 1;
  const endDay = weekOfMonth === 5 ? daysInMonth : Math.min(weekOfMonth * 7, daysInMonth);
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    startDay,
    endDay,
    startDate: `${year}-${pad(month)}-${pad(startDay)}`,
    endDate: `${year}-${pad(month)}-${pad(endDay)}`,
  };
}

export function getBudgetPeriodStatus(
  periodEnd: string,
  referenceDateIso = new Date().toISOString().slice(0, 10)
): { state: 'ACTIVE' | 'EXPIRING_SOON' | 'EXPIRED'; daysLeft: number; label: string } {
  if (!isValidIsoDate(periodEnd)) {
    return { state: 'ACTIVE', daysLeft: 0, label: 'Belum diatur' };
  }
  const end = parseIsoDate(periodEnd);
  const ref = parseIsoDate(referenceDateIso);
  const endMs = Date.UTC(end.year, end.month - 1, end.day);
  const refMs = Date.UTC(ref.year, ref.month - 1, ref.day);
  const daysLeft = Math.round((endMs - refMs) / 86_400_000);

  if (daysLeft < 0) {
    return { state: 'EXPIRED', daysLeft, label: `Lewat ${Math.abs(daysLeft)} hari` };
  }
  if (daysLeft <= 30) {
    return { state: 'EXPIRING_SOON', daysLeft, label: `Sisa ${daysLeft} hari` };
  }
  return { state: 'ACTIVE', daysLeft, label: `Sisa ${daysLeft} hari` };
}

/**
 * Computes bar start (%) and width (%) within a Panasonic Fiscal Year (Apr 1 .. Mar 31).
 */
export function getTimelineBarMetrics(
  startDate: string,
  endDate: string,
  fiscalYear: number
): { leftPct: number; widthPct: number; clippedStart: boolean; clippedEnd: boolean } {
  const fyStartMs = Date.UTC(fiscalYear, 3, 1); // Apr 1
  const fyEndMs = Date.UTC(fiscalYear + 1, 2, 31); // Mar 31
  const totalSpan = Math.max(fyEndMs - fyStartMs, 86_400_000);

  const s = isValidIsoDate(startDate) ? parseIsoDate(startDate) : { year: fiscalYear, month: 4, day: 1 };
  const e = isValidIsoDate(endDate) ? parseIsoDate(endDate) : s;
  const startMs = Date.UTC(s.year, s.month - 1, s.day);
  const endMs = Math.max(Date.UTC(e.year, e.month - 1, e.day), startMs);

  const clampedStart = Math.max(startMs, fyStartMs);
  const clampedEnd = Math.min(endMs, fyEndMs);

  const leftPct = Math.max(0, Math.min(100, ((clampedStart - fyStartMs) / totalSpan) * 100));
  const rawWidthPct = ((clampedEnd - clampedStart) / totalSpan) * 100;
  const widthPct = Math.max(2.2, Math.min(100 - leftPct, rawWidthPct));

  return {
    leftPct,
    widthPct,
    clippedStart: startMs < fyStartMs,
    clippedEnd: endMs > fyEndMs,
  };
}

/**
 * Detects explicit Q1 / Q2 / Q3 / Q4 token in an SP title (Req M).
 * Example: "Media Coverage Q3" => 3 even if created in September.
 */
export function detectQuarterFromTitle(activityName: string): (1 | 2 | 3 | 4) | null {
  const match = /\bQ\s*([1-4])\b/i.exec(activityName);
  return match ? (Number(match[1]) as 1 | 2 | 3 | 4) : null;
}

export function formatMonthYearShort(isoDate: string): string {
  if (!isValidIsoDate(isoDate)) return isoDate;
  const { year, month } = parseIsoDate(isoDate);
  return `${MONTH_NAMES_SHORT[month - 1] ?? ''} ${year}`.trim();
}

export function buildTopUpPeriodLockNote(params: {
  originalDate: string;
  incomingDate?: string;
  delta: number;
}): string {
  const { originalDate, incomingDate, delta } = params;
  const action = delta >= 0 ? 'Top Up' : 'Top Down';
  const sign = delta >= 0 ? '+' : '-';
  const origLabel = formatMonthYearShort(originalDate);
  const deltaStr = `${sign}${formatRupiahCompact(Math.abs(delta))}`;
  if (incomingDate && incomingDate !== originalDate && isValidIsoDate(incomingDate)) {
    const incLabel = formatMonthYearShort(incomingDate);
    return sanitizeString(
      `${action} (${deltaStr}): tetap di periode create date awal ${origLabel} (${originalDate}), tgl baru ${incLabel} tidak mengubah posisi bulan`,
      FIELD_LIMITS.quarterNote
    );
  }
  return sanitizeString(
    `${action} (${deltaStr}): tetap ditempatkan di periode create date awal ${origLabel} (${originalDate})`,
    FIELD_LIMITS.quarterNote
  );
}

export function extractTopUpLockNote(note?: string): string {
  if (!note) return '';
  const parts = note
    .split(' · ')
    .map((p) => p.trim())
    .filter(Boolean);
  const found = parts.find((p) => p.toLowerCase().includes('create date awal'));
  return found ?? '';
}

export function mergeQuarterAndLockNotes(quarterMoveNote: string, lockNote: string): string {
  const parts: string[] = [];
  if (lockNote.trim()) parts.push(lockNote.trim());
  if (quarterMoveNote.trim() && !lockNote.includes(quarterMoveNote.trim())) {
    parts.push(quarterMoveNote.trim());
  }
  return sanitizeString(parts.join(' · '), FIELD_LIMITS.quarterNote);
}

/**
 * Resolves effective Panasonic Fiscal Quarter for an SP entry, honoring Q1–Q4 in title over creation date.
 */
export function resolveSpEffectiveQuarter(
  entry: Pick<BudgetEntry, 'activityName' | 'transactionDate'>
): {
  quarter: 1 | 2 | 3 | 4;
  quarterLabel: 'Q1' | 'Q2' | 'Q3' | 'Q4';
  dateQuarter: 1 | 2 | 3 | 4;
  wasMovedByTitle: boolean;
  quarterNote: string;
} {
  const { month } = parseIsoDate(entry.transactionDate);
  const dateQuarter = getPanasonicQuarter(month);
  const titleQuarter = detectQuarterFromTitle(entry.activityName);
  if (titleQuarter && titleQuarter !== dateQuarter) {
    const monthLabel = MONTH_NAMES_SHORT[month - 1] ?? '';
    return {
      quarter: titleQuarter,
      quarterLabel: `Q${titleQuarter}` as 'Q1' | 'Q2' | 'Q3' | 'Q4',
      dateQuarter,
      wasMovedByTitle: true,
      quarterNote: `Dipindahkan otomatis dari Q${dateQuarter} (Tgl SP ${monthLabel}) ke Q${titleQuarter} sesuai judul SP`,
    };
  }
  const effectiveQ = titleQuarter ?? dateQuarter;
  return {
    quarter: effectiveQ,
    quarterLabel: `Q${effectiveQ}` as 'Q1' | 'Q2' | 'Q3' | 'Q4',
    dateQuarter,
    wasMovedByTitle: false,
    quarterNote: '',
  };
}

/**
 * Calculates Gross Up PPh base (Req h):
 * - 2% (Perusahaan): basicPrice / 0.98
 * - 2.5% (Perorang): basicPrice / 0.975
 * - 5% (Hadiah Perorang): basicPrice / 0.95
 */
export function calculateBphGrossUpBaseExact(basicPrice: number, pphRate: BphPphRate): number {
  if (!Number.isFinite(basicPrice) || basicPrice <= 0) return 0;
  const divisor = 1 - pphRate / 100;
  if (divisor <= 0) return 0;
  return basicPrice / divisor;
}

export function calculateBphGrossUpBase(basicPrice: number, pphRate: BphPphRate): number {
  return Math.round(calculateBphGrossUpBaseExact(basicPrice, pphRate));
}

/**
 * Calculates exact unrounded PPh amount:
 * rate% × Gross Up PPh  (mathematically identical to (basicPrice / (1 - rate%)) - basicPrice).
 */
export function calculatePphExact(basicPrice: number, pphRate: BphPphRate): number {
  if (!Number.isFinite(basicPrice) || basicPrice <= 0) return 0;
  const grossUp = calculateBphGrossUpBaseExact(basicPrice, pphRate);
  return (pphRate / 100) * grossUp;
}

/**
 * Calculates PPh rounded to nearest Rupiah for integer storage & Firestore validation.
 */
export function calculatePphAmount(basicPrice: number, pphRate: BphPphRate): number {
  return Math.round(calculatePphExact(basicPrice, pphRate));
}

/**
 * Calculates PPN = Basic Price × 11% (Req h).
 */
export function calculateBphPpnExact(basicPrice: number): number {
  if (!Number.isFinite(basicPrice) || basicPrice <= 0) return 0;
  return basicPrice * 0.11;
}

export function calculateBphPpnAmount(basicPrice: number): number {
  return Math.round(calculateBphPpnExact(basicPrice));
}

/**
 * Complete BPH tax breakdown (exact & rounded).
 */
export function calculateBphTaxBreakdown(basicPrice: number, pphRate: BphPphRate) {
  const grossUpExact = calculateBphGrossUpBaseExact(basicPrice, pphRate);
  const pphExact = (pphRate / 100) * grossUpExact;
  const ppnExact = calculateBphPpnExact(basicPrice);
  const grossUpPph = Math.round(grossUpExact);
  const pphAmount = Math.round(pphExact);
  const ppnAmount = Math.round(ppnExact);
  return {
    basicPrice,
    grossUpExact,
    pphExact,
    ppnExact,
    grossUpPph,
    pphAmount,
    ppnAmount,
    totalCost: basicPrice + pphAmount + ppnAmount,
  };
}

/**
 * Returns Total Biaya Gross BPH = Basic Price + PPh (+ optional PPN).
 */
export function calculateBphGrossAmount(
  basicPrice: number,
  pphAmount: number,
  ppnAmount = 0
): number {
  return basicPrice + pphAmount + ppnAmount;
}

/**
 * Formats a number with up to 3 decimals in Indonesian locale (e.g. "Rp 20.408,163").
 */
export function formatRupiahExact(amount: number, maxDecimals = 3): string {
  const isNeg = amount < 0;
  const abs = Math.abs(amount);
  const formatted = new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDecimals,
  }).format(abs);
  return `${isNeg ? '-' : ''}Rp ${formatted}`;
}

export function getSpTopUpHistorySummary(
  spId: string,
  currentSpAmount: number,
  revisions: BudgetRevision[]
): {
  hasAdjustment: boolean;
  previousSpAmount: number;
  lastDelta: number;
  finalSpAmount: number;
  adjustmentCount: number;
} {
  const spChanges = revisions
    .filter((r) => r.budgetId === spId && r.targetType === 'SP' && r.oldSpAmount !== r.newSpAmount)
    .sort((a, b) => b.revisionNumber - a.revisionNumber || b.changedAt.localeCompare(a.changedAt));

  if (spChanges.length === 0) {
    return {
      hasAdjustment: false,
      previousSpAmount: currentSpAmount,
      lastDelta: 0,
      finalSpAmount: currentSpAmount,
      adjustmentCount: 0,
    };
  }

  const latest = spChanges[0];
  return {
    hasAdjustment: true,
    previousSpAmount: latest.oldSpAmount,
    lastDelta: latest.newSpAmount - latest.oldSpAmount,
    finalSpAmount: latest.newSpAmount,
    adjustmentCount: spChanges.length,
  };
}

export function getQuotationItemsForSp(spId: string, quotations: QuotationItem[]): QuotationItem[] {
  return quotations
    .filter((q) => q.spId === spId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export function getSpActualAmount(
  entry: Pick<BudgetEntry, 'id' | 'entryType' | 'eApprovalAmount'>,
  quotations: QuotationItem[]
): number {
  if (entry.entryType === 'BPH') return entry.eApprovalAmount;
  const children = quotations.filter((q) => q.spId === entry.id);
  if (children.length > 0) {
    return children.reduce((sum, q) => sum + q.amount, 0);
  }
  return entry.eApprovalAmount;
}

export function calculateSpareSp(
  entry: Pick<BudgetEntry, 'id' | 'entryType' | 'spAmount' | 'eApprovalAmount'>,
  quotations?: QuotationItem[]
): number {
  if (entry.entryType === 'BPH') return 0;
  const actual = quotations ? getSpActualAmount(entry, quotations) : entry.eApprovalAmount;
  return entry.spAmount - actual;
}

export function isOverBudget(
  entry: Pick<BudgetEntry, 'id' | 'entryType' | 'spAmount' | 'eApprovalAmount'>,
  quotations?: QuotationItem[]
): boolean {
  if (entry.entryType === 'BPH') return false;
  const actual = quotations ? getSpActualAmount(entry, quotations) : entry.eApprovalAmount;
  return actual > entry.spAmount;
}

export function syncParentSpTotalsFromItems(
  sp: BudgetEntry,
  quotations: QuotationItem[],
  updatedAtIso: string
): BudgetEntry {
  if (sp.entryType === 'BPH') return sp;
  const children = quotations.filter((q) => q.spId === sp.id);
  const total = children.reduce((sum, q) => sum + q.amount, 0);
  return {
    ...sp,
    quotationAmount: total,
    poAmount: total,
    eApprovalAmount: total,
    updatedAt: updatedAtIso,
  };
}

export function getBphItemsForEntry(bphId: string, bphItems: BphLineItem[]): BphLineItem[] {
  return bphItems
    .filter((it) => it.bphId === bphId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

export function getEffectiveBphItems(
  entry: BudgetEntry,
  bphItems: BphLineItem[]
): BphLineItem[] {
  const children = getBphItemsForEntry(entry.id, bphItems);
  if (children.length > 0) return children;
  if (entry.entryType !== 'BPH') return [];
  const rate: BphPphRate =
    entry.pphRate === 2 || entry.pphRate === 2.5 || entry.pphRate === 5 ? entry.pphRate : 5;
  const basicPrice = entry.basicPrice ?? entry.eApprovalAmount;
  const tax = calculateBphTaxBreakdown(basicPrice, rate);
  return [
    {
      id: `${entry.id}-legacy`,
      ownerId: entry.ownerId,
      bphId: entry.id,
      fiscalYear: entry.fiscalYear,
      recipientType:
        entry.recipientType ?? (rate === 2 ? 'PERUSAHAAN_LEMBAGA' : 'PRIBADI'),
      recipientName: entry.recipientName || entry.vendor || 'Penerima BPH',
      npwp: entry.npwp ?? '',
      ktp: entry.ktp ?? '',
      address: entry.address ?? '',
      productName: entry.productName || entry.activityName,
      qty: Math.max(1, entry.qty ?? 1),
      cogs: entry.cogs ?? 0,
      basicPrice,
      pphRate: rate,
      grossUpPph: entry.grossUpPph ?? tax.grossUpPph,
      pphAmount: entry.pphAmount ?? tax.pphAmount,
      ppnAmount: entry.ppnAmount ?? tax.ppnAmount,
      createdAt: entry.createdAt,
      updatedAt: entry.updatedAt,
    },
  ];
}

export function buildBphLineItemFromInput(params: {
  id: string;
  ownerId: string;
  bphId: string;
  fiscalYear: number;
  input: BphLineItemInput;
  timestampIso: string;
  createdAtIso?: string;
}): BphLineItem {
  const { id, ownerId, bphId, fiscalYear, input, timestampIso, createdAtIso } = params;
  const pphRate: BphPphRate = [2, 2.5, 5].includes(input.pphRate) ? input.pphRate : 5;
  const basicPrice = sanitizeAmount(input.basicPrice);
  const cogs = sanitizeAmount(input.cogs);
  const qty = Math.max(1, sanitizeAmount(input.qty || 1));
  const tax = calculateBphTaxBreakdown(basicPrice, pphRate);
  const recipientType =
    input.recipientType === 'PERUSAHAAN_LEMBAGA' || input.recipientType === 'PRIBADI'
      ? input.recipientType
      : pphRate === 2
        ? 'PERUSAHAAN_LEMBAGA'
        : 'PRIBADI';
  const recipientName =
    sanitizeString(input.recipientName, FIELD_LIMITS.activityName) || 'Penerima BPH';
  const productName =
    sanitizeString(input.productName, FIELD_LIMITS.productName) || 'Produk Panasonic';

  return {
    id,
    ownerId,
    bphId,
    fiscalYear,
    recipientType,
    recipientName,
    npwp: sanitizeString(input.npwp ?? '', FIELD_LIMITS.npwp),
    ktp: sanitizeString(input.ktp ?? '', FIELD_LIMITS.ktp),
    address: sanitizeString(input.address ?? '', FIELD_LIMITS.address),
    productName,
    qty,
    cogs,
    basicPrice,
    pphRate,
    grossUpPph: tax.grossUpPph,
    pphAmount: tax.pphAmount,
    ppnAmount: tax.ppnAmount,
    createdAt: createdAtIso ?? timestampIso,
    updatedAt: timestampIso,
  };
}

export function summarizeBphItemsRollup(items: BphLineItem[]): {
  cogs: number;
  basicPrice: number;
  grossUpPph: number;
  pphAmount: number;
  ppnAmount: number;
  qty: number;
  pphRate: 0 | BphPphRate;
  recipientType: 'PRIBADI' | 'PERUSAHAAN_LEMBAGA';
  recipientName: string;
  productName: string;
  npwp: string;
  ktp: string;
  address: string;
  uniqueRecipientCount: number;
} {
  if (items.length === 0) {
    return {
      cogs: 0,
      basicPrice: 0,
      grossUpPph: 0,
      pphAmount: 0,
      ppnAmount: 0,
      qty: 0,
      pphRate: 5,
      recipientType: 'PRIBADI',
      recipientName: '',
      productName: '',
      npwp: '',
      ktp: '',
      address: '',
      uniqueRecipientCount: 0,
    };
  }
  const cogs = items.reduce((s, it) => s + it.cogs, 0);
  const basicPrice = items.reduce((s, it) => s + it.basicPrice, 0);
  const grossUpPph = items.reduce((s, it) => s + it.grossUpPph, 0);
  const pphAmount = items.reduce((s, it) => s + it.pphAmount, 0);
  const ppnAmount = items.reduce((s, it) => s + it.ppnAmount, 0);
  const qty = items.reduce((s, it) => s + it.qty, 0);
  const distinctRates = Array.from(new Set(items.map((it) => it.pphRate)));
  const pphRate: 0 | BphPphRate = distinctRates.length === 1 ? distinctRates[0] : 0;

  const uniqueRecipients = Array.from(
    new Set(items.map((it) => it.recipientName.trim()).filter(Boolean))
  );
  const uniqueProducts = Array.from(
    new Set(items.map((it) => it.productName.trim()).filter(Boolean))
  );
  const first = items[0];
  const recipientSummary =
    uniqueRecipients.length <= 1
      ? first.recipientName
      : `${uniqueRecipients[0]} (+${uniqueRecipients.length - 1})`;
  const productSummary =
    uniqueProducts.length <= 1
      ? first.productName
      : `${uniqueProducts[0]} (+${uniqueProducts.length - 1})`;

  return {
    cogs,
    basicPrice,
    grossUpPph,
    pphAmount,
    ppnAmount,
    qty,
    pphRate,
    recipientType: first.recipientType,
    recipientName: sanitizeString(recipientSummary, FIELD_LIMITS.activityName),
    productName: sanitizeString(productSummary, FIELD_LIMITS.productName),
    npwp: items.length === 1 ? first.npwp : '',
    ktp: items.length === 1 ? first.ktp : '',
    address: items.length === 1 ? first.address : '',
    uniqueRecipientCount: uniqueRecipients.length,
  };
}

export function syncParentBphTotalsFromItems(
  parentBph: BudgetEntry,
  items: BphLineItem[],
  updatedAtIso: string
): BudgetEntry {
  if (parentBph.entryType !== 'BPH') return parentBph;
  const rollup = summarizeBphItemsRollup(items);
  return {
    ...parentBph,
    vendor: sanitizeString(rollup.recipientName || parentBph.vendor, FIELD_LIMITS.vendor),
    eApprovalAmount: rollup.basicPrice,
    basicPrice: rollup.basicPrice,
    cogs: rollup.cogs,
    grossUpPph: rollup.grossUpPph,
    pphRate: rollup.pphRate,
    pphAmount: rollup.pphAmount,
    ppnAmount: rollup.ppnAmount,
    qty: rollup.qty,
    recipientType: rollup.recipientType,
    recipientName: rollup.recipientName,
    productName: rollup.productName,
    npwp: rollup.npwp,
    ktp: rollup.ktp,
    address: rollup.address,
    updatedAt: updatedAtIso,
  };
}

function sanitizeString(value: string, maxLength: number): string {
  return value.trim().slice(0, maxLength);
}

function sanitizeAmount(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.min(Math.round(value), FIELD_LIMITS.maxAmount);
}

/**
 * Builds a normalized BudgetEntry payload from form input.
 */
export function buildBudgetEntryFromInput(
  id: string,
  ownerId: string,
  input: BudgetFormInput,
  timestampIso: string
): BudgetEntry {
  const activityName = sanitizeString(input.activityName, FIELD_LIMITS.activityName);
  if (!activityName) {
    throw new Error('Nama activity wajib diisi.');
  }
  const category =
    sanitizeString(input.category, FIELD_LIMITS.category) ||
    (input.entryType === 'BPH' ? 'Sponsor Produk BPH' : 'SP');
  const vendor = sanitizeString(input.vendor, FIELD_LIMITS.vendor);
  const transactionDate = input.transactionDate.trim();
  const fiscalYear = getPanasonicFiscalYear(transactionDate);
  const fyBounds = getFiscalYearBounds(fiscalYear);
  const budgetPeriodStart = isValidIsoDate(input.budgetPeriodStart)
    ? input.budgetPeriodStart.trim()
    : transactionDate;
  const budgetPeriodEnd = isValidIsoDate(input.budgetPeriodEnd)
    ? input.budgetPeriodEnd.trim()
    : fyBounds.end;
  const actualAmount = sanitizeAmount(input.actualAmount);
  const notes = sanitizeString(input.notes, FIELD_LIMITS.notes);
  const eApprovalNumber = sanitizeString(input.eApprovalNumber, FIELD_LIMITS.docNumber);

  if (input.entryType === 'BPH') {
    if (input.bphItems && input.bphItems.length > 0) {
      const builtItems = input.bphItems.map((it, idx) =>
        buildBphLineItemFromInput({
          id: it.id || `${id}-it-${idx + 1}`,
          ownerId,
          bphId: id,
          fiscalYear,
          input: it,
          timestampIso,
        })
      );
      const rollup = summarizeBphItemsRollup(builtItems);
      return {
        id,
        ownerId,
        entryType: 'BPH',
        activityName,
        category,
        vendor: sanitizeString(rollup.recipientName || vendor, FIELD_LIMITS.vendor),
        transactionDate,
        budgetPeriodStart,
        budgetPeriodEnd: isValidIsoDate(input.budgetPeriodEnd)
          ? input.budgetPeriodEnd.trim()
          : transactionDate,
        fiscalYear,
        spNumber: '',
        spAmount: 0,
        quotationNumber: '',
        quotationAmount: 0,
        poNumber: '',
        poAmount: 0,
        eApprovalNumber,
        eApprovalAmount: rollup.basicPrice,
        pphRate: rollup.pphRate,
        pphAmount: rollup.pphAmount,
        cogs: rollup.cogs,
        basicPrice: rollup.basicPrice,
        grossUpPph: rollup.grossUpPph,
        ppnAmount: rollup.ppnAmount,
        recipientType: rollup.recipientType,
        recipientName: rollup.recipientName,
        npwp: rollup.npwp,
        ktp: rollup.ktp,
        address: rollup.address,
        productName: rollup.productName,
        qty: rollup.qty,
        quarterNote: '',
        status: input.status,
        notes,
        revisionCount: 0,
        createdAt: timestampIso,
        updatedAt: timestampIso,
      };
    }

    const pphRate: BphPphRate = [2, 2.5, 5].includes(input.pphRate) ? input.pphRate : 5;
    const basicPrice = sanitizeAmount(input.basicPrice ?? actualAmount);
    const cogs = sanitizeAmount(input.cogs ?? 0);
    const tax = calculateBphTaxBreakdown(basicPrice, pphRate);
    const recipientType =
      input.recipientType === 'PERUSAHAAN_LEMBAGA' || input.recipientType === 'PRIBADI'
        ? input.recipientType
        : pphRate === 2
          ? 'PERUSAHAAN_LEMBAGA'
          : 'PRIBADI';
    const recipientName = sanitizeString(input.recipientName ?? vendor, FIELD_LIMITS.activityName);
    return {
      id,
      ownerId,
      entryType: 'BPH',
      activityName,
      category,
      vendor: vendor || recipientName,
      transactionDate,
      budgetPeriodStart,
      budgetPeriodEnd: isValidIsoDate(input.budgetPeriodEnd) ? input.budgetPeriodEnd.trim() : transactionDate,
      fiscalYear,
      spNumber: '',
      spAmount: 0,
      quotationNumber: '',
      quotationAmount: 0,
      poNumber: '',
      poAmount: 0,
      eApprovalNumber,
      eApprovalAmount: basicPrice,
      pphRate,
      pphAmount: tax.pphAmount,
      cogs,
      basicPrice,
      grossUpPph: tax.grossUpPph,
      ppnAmount: tax.ppnAmount,
      recipientType,
      recipientName,
      npwp: sanitizeString(input.npwp ?? '', FIELD_LIMITS.npwp),
      ktp: sanitizeString(input.ktp ?? '', FIELD_LIMITS.ktp),
      address: sanitizeString(input.address ?? '', FIELD_LIMITS.address),
      productName: sanitizeString(input.productName ?? '', FIELD_LIMITS.productName),
      qty: Math.max(1, sanitizeAmount(input.qty ?? 1)),
      quarterNote: '',
      status: input.status,
      notes,
      revisionCount: 0,
      createdAt: timestampIso,
      updatedAt: timestampIso,
    };
  }

  const spAmount = sanitizeAmount(input.spAmount);
  const qInfo = resolveSpEffectiveQuarter({ activityName, transactionDate });
  const normalizedSourceCategory = normalizeSourceCategory(input.sourceCategory);
  return {
    id,
    ownerId,
    entryType: 'STANDARD',
    budgetSourceId: input.budgetSourceId ? sanitizeString(input.budgetSourceId, FIELD_LIMITS.id) : '',
    sourceCategory: normalizedSourceCategory,
    activityName,
    category,
    vendor,
    transactionDate,
    budgetPeriodStart,
    budgetPeriodEnd,
    fiscalYear,
    spNumber: sanitizeString(input.spNumber, FIELD_LIMITS.docNumber),
    spAmount,
    quotationNumber: sanitizeString(input.quotationNumber, FIELD_LIMITS.docNumber),
    quotationAmount: actualAmount,
    poNumber: sanitizeString(input.poNumber, FIELD_LIMITS.docNumber),
    poAmount: actualAmount,
    eApprovalNumber,
    eApprovalAmount: actualAmount,
    pphRate: 0,
    pphAmount: 0,
    quarterNote: qInfo.quarterNote,
    status: input.status,
    notes,
    revisionCount: 0,
    createdAt: timestampIso,
    updatedAt: timestampIso,
  };
}

export function buildQuotationItemFromInput(
  id: string,
  ownerId: string,
  parentSp: BudgetEntry,
  input: QuotationFormInput,
  timestampIso: string
): QuotationItem {
  const activityName = sanitizeString(input.activityName, FIELD_LIMITS.activityName);
  if (!activityName) {
    throw new Error('Nama perintilan / activity wajib diisi.');
  }
  // Perintilan Quotation selalu mengikuti Tanggal Pembuatan SP & Budget Period dari SP induk
  const transactionDate = parentSp.transactionDate;
  const fiscalYear = parentSp.fiscalYear;
  const budgetPeriodStart = parentSp.budgetPeriodStart;
  const budgetPeriodEnd = parentSp.budgetPeriodEnd;

  return {
    id,
    ownerId,
    spId: parentSp.id,
    fiscalYear,
    activityName,
    vendor: sanitizeString(input.vendor, FIELD_LIMITS.vendor),
    transactionDate,
    budgetPeriodStart,
    budgetPeriodEnd,
    quotationNumber: sanitizeString(input.quotationNumber, FIELD_LIMITS.docNumber),
    poNumber: sanitizeString(input.poNumber, FIELD_LIMITS.docNumber),
    eApprovalNumber: sanitizeString(input.eApprovalNumber, FIELD_LIMITS.docNumber),
    amount: sanitizeAmount(input.amount),
    status: input.status,
    notes: sanitizeString(input.notes, FIELD_LIMITS.notes),
    revisionCount: 0,
    createdAt: timestampIso,
    updatedAt: timestampIso,
  };
}

/**
 * Applies a revision to a parent SP or BPH document and creates an immutable BudgetRevision record.
 */
export function applyBudgetRevision(
  current: BudgetEntry,
  revisionId: string,
  input: BudgetRevisionInput,
  timestampIso: string
): { updatedEntry: BudgetEntry; revision: BudgetRevision } {
  const activityName = sanitizeString(input.activityName, FIELD_LIMITS.activityName);
  if (!activityName) {
    throw new Error('Nama activity wajib diisi.');
  }
  const reason = sanitizeString(input.reason, FIELD_LIMITS.reason);
  if (!reason) {
    throw new Error('Alasan revisi wajib diisi untuk riwayat perubahan.');
  }

  const transactionDate = input.transactionDate.trim();
  const fiscalYear = getPanasonicFiscalYear(transactionDate);
  const newPeriodStart = isValidIsoDate(input.budgetPeriodStart)
    ? input.budgetPeriodStart.trim()
    : current.budgetPeriodStart;
  const newPeriodEnd = isValidIsoDate(input.budgetPeriodEnd)
    ? input.budgetPeriodEnd.trim()
    : current.budgetPeriodEnd;
  const newActual = sanitizeAmount(input.actualAmount);
  const nextRevisionNumber = current.revisionCount + 1;
  const changedBy = sanitizeString(input.changedBy || 'Tim PGI', FIELD_LIMITS.changedBy);
  const newVendor = sanitizeString(input.vendor, FIELD_LIMITS.vendor);

  const changes: string[] = [];
  if (activityName !== current.activityName) changes.push('Nama activity');
  if (newVendor !== current.vendor) changes.push('Vendor');
  if (newPeriodEnd !== current.budgetPeriodEnd) changes.push('Budget Period');

  let updatedEntry: BudgetEntry;
  let newPphRate = current.pphRate;
  let newPphAmount = current.pphAmount;
  let newSpAmount = 0;

  if (current.entryType === 'BPH') {
    if (input.bphItems && input.bphItems.length > 0) {
      const builtItems = input.bphItems.map((it, idx) =>
        buildBphLineItemFromInput({
          id: it.id || `${current.id}-it-${idx + 1}`,
          ownerId: current.ownerId,
          bphId: current.id,
          fiscalYear,
          input: it,
          timestampIso,
        })
      );
      const rollup = summarizeBphItemsRollup(builtItems);
      newPphRate = rollup.pphRate;
      newPphAmount = rollup.pphAmount;
      if (rollup.basicPrice !== current.eApprovalAmount || rollup.pphAmount !== current.pphAmount) {
        changes.push(`Item BPH (${builtItems.length} baris) & pajak diperbarui otomatis`);
      }
      updatedEntry = {
        ...current,
        activityName,
        category: sanitizeString(input.category, FIELD_LIMITS.category) || current.category,
        vendor: sanitizeString(rollup.recipientName || newVendor, FIELD_LIMITS.vendor),
        transactionDate,
        budgetPeriodStart: newPeriodStart,
        budgetPeriodEnd: newPeriodEnd,
        fiscalYear,
        eApprovalNumber: sanitizeString(input.eApprovalNumber, FIELD_LIMITS.docNumber),
        eApprovalAmount: rollup.basicPrice,
        pphRate: rollup.pphRate,
        pphAmount: rollup.pphAmount,
        cogs: rollup.cogs,
        basicPrice: rollup.basicPrice,
        grossUpPph: rollup.grossUpPph,
        ppnAmount: rollup.ppnAmount,
        recipientType: rollup.recipientType,
        recipientName: rollup.recipientName,
        npwp: rollup.npwp,
        ktp: rollup.ktp,
        address: rollup.address,
        productName: rollup.productName,
        qty: rollup.qty,
        status: input.status,
        notes: sanitizeString(input.notes, FIELD_LIMITS.notes),
        revisionCount: nextRevisionNumber,
        updatedAt: timestampIso,
      };
    } else {
      const rate: BphPphRate = [2, 2.5, 5].includes(input.pphRate) ? input.pphRate : 5;
      const basicPrice = sanitizeAmount(input.basicPrice ?? newActual);
      const cogs = sanitizeAmount(input.cogs ?? current.cogs ?? 0);
      const tax = calculateBphTaxBreakdown(basicPrice, rate);
      const recipientType =
        input.recipientType === 'PERUSAHAAN_LEMBAGA' || input.recipientType === 'PRIBADI'
          ? input.recipientType
          : current.recipientType ?? (rate === 2 ? 'PERUSAHAAN_LEMBAGA' : 'PRIBADI');
      const recipientName = sanitizeString(
        input.recipientName ?? newVendor ?? current.recipientName ?? '',
        FIELD_LIMITS.activityName
      );
      newPphRate = rate;
      newPphAmount = tax.pphAmount;
      if (basicPrice !== current.eApprovalAmount) {
        changes.push('Basic Price, Gross Up PPh & PPN diperbarui otomatis');
      } else if (rate !== current.pphRate) {
        changes.push(`Tarif PPh diubah (${formatPphRate(current.pphRate)} ke ${formatPphRate(rate)})`);
      }
      if (cogs !== (current.cogs ?? 0)) changes.push('COGS');
      updatedEntry = {
        ...current,
        activityName,
        category: sanitizeString(input.category, FIELD_LIMITS.category) || current.category,
        vendor: newVendor || recipientName,
        transactionDate,
        budgetPeriodStart: newPeriodStart,
        budgetPeriodEnd: newPeriodEnd,
        fiscalYear,
        eApprovalNumber: sanitizeString(input.eApprovalNumber, FIELD_LIMITS.docNumber),
        eApprovalAmount: basicPrice,
        pphRate: rate,
        pphAmount: tax.pphAmount,
        cogs,
        basicPrice,
        grossUpPph: tax.grossUpPph,
        ppnAmount: tax.ppnAmount,
        recipientType,
        recipientName,
        npwp: sanitizeString(input.npwp ?? current.npwp ?? '', FIELD_LIMITS.npwp),
        ktp: sanitizeString(input.ktp ?? current.ktp ?? '', FIELD_LIMITS.ktp),
        address: sanitizeString(input.address ?? current.address ?? '', FIELD_LIMITS.address),
        productName: sanitizeString(input.productName ?? current.productName ?? '', FIELD_LIMITS.productName),
        qty: Math.max(1, sanitizeAmount(input.qty ?? current.qty ?? 1)),
        status: input.status,
        notes: sanitizeString(input.notes, FIELD_LIMITS.notes),
        revisionCount: nextRevisionNumber,
        updatedAt: timestampIso,
      };
    }
  } else {
    newSpAmount = sanitizeAmount(input.spAmount);
    newPphRate = 0;
    newPphAmount = 0;
    const isTopUpOrTopDown = newSpAmount !== current.spAmount;
    const effectiveDate = isTopUpOrTopDown ? current.transactionDate : transactionDate;
    const effectiveFy = isTopUpOrTopDown
      ? current.fiscalYear
      : getPanasonicFiscalYear(effectiveDate);
    const qInfo = resolveSpEffectiveQuarter({ activityName, transactionDate: effectiveDate });

    let lockNote = extractTopUpLockNote(current.quarterNote);
    if (isTopUpOrTopDown) {
      const delta = newSpAmount - current.spAmount;
      const actionLabel = delta > 0 ? 'Top Up SP' : 'Top Down SP';
      const sign = delta > 0 ? '+' : '';
      lockNote = buildTopUpPeriodLockNote({
        originalDate: current.transactionDate,
        incomingDate: transactionDate,
        delta,
      });
      changes.push(
        `${actionLabel} (${sign}${formatRupiah(delta)}) · Tetap di periode awal ${formatMonthYearShort(current.transactionDate)}`
      );
    }
    if (newActual !== current.eApprovalAmount) {
      changes.push('Aktual (Quotation, PO, & E-Approval) disinkronkan otomatis');
    }
    const mergedQuarterNote = mergeQuarterAndLockNotes(qInfo.quarterNote, lockNote);
    updatedEntry = {
      ...current,
      budgetSourceId:
        input.budgetSourceId !== undefined
          ? sanitizeString(input.budgetSourceId, FIELD_LIMITS.id)
          : current.budgetSourceId ?? '',
      sourceCategory:
        input.sourceCategory !== undefined
          ? normalizeSourceCategory(input.sourceCategory)
          : normalizeSourceCategory(current.sourceCategory),
      activityName,
      category: sanitizeString(input.category, FIELD_LIMITS.category) || current.category,
      vendor: newVendor,
      transactionDate: effectiveDate,
      budgetPeriodStart: newPeriodStart,
      budgetPeriodEnd: newPeriodEnd,
      fiscalYear: effectiveFy,
      spNumber: sanitizeString(input.spNumber, FIELD_LIMITS.docNumber),
      spAmount: newSpAmount,
      quotationNumber: sanitizeString(input.quotationNumber, FIELD_LIMITS.docNumber),
      quotationAmount: newActual,
      poNumber: sanitizeString(input.poNumber, FIELD_LIMITS.docNumber),
      poAmount: newActual,
      eApprovalNumber: sanitizeString(input.eApprovalNumber, FIELD_LIMITS.docNumber),
      eApprovalAmount: newActual,
      pphRate: 0,
      pphAmount: 0,
      quarterNote: mergedQuarterNote,
      status: input.status,
      notes: sanitizeString(input.notes, FIELD_LIMITS.notes),
      revisionCount: nextRevisionNumber,
      updatedAt: timestampIso,
    };
  }

  if (input.status !== current.status) changes.push('Status');

  const syncSummary = sanitizeString(
    changes.length > 0 ? changes.join(' · ') : 'Pembaruan detail dokumen',
    FIELD_LIMITS.syncSummary
  );

  const revision: BudgetRevision = {
    id: revisionId,
    ownerId: current.ownerId,
    budgetId: current.id,
    targetType: current.entryType === 'BPH' ? 'BPH' : 'SP',
    targetId: current.id,
    source: input.source ?? 'MANUAL',
    revisionNumber: nextRevisionNumber,
    changedBy,
    reason,
    syncSummary,
    oldActivityName: current.activityName,
    newActivityName: updatedEntry.activityName,
    oldVendor: current.vendor,
    newVendor: updatedEntry.vendor,
    oldPeriodEnd: current.budgetPeriodEnd,
    newPeriodEnd: updatedEntry.budgetPeriodEnd,
    oldSpAmount: current.spAmount,
    newSpAmount: updatedEntry.spAmount,
    oldActualAmount: current.eApprovalAmount,
    newActualAmount: updatedEntry.eApprovalAmount,
    oldPphRate: current.pphRate,
    newPphRate,
    oldPphAmount: current.pphAmount,
    newPphAmount,
    oldStatus: current.status,
    newStatus: updatedEntry.status,
    changedAt: timestampIso,
  };

  return { updatedEntry, revision };
}

/**
 * Applies a revision to a QuotationItem (perintilan), automatically syncing PO & E-Approval
 * and updating the parent SP's rolled-up actual total + revisionCount.
 */
export function applyQuotationRevision(
  currentItem: QuotationItem,
  parentSp: BudgetEntry,
  allSpItems: QuotationItem[],
  revisionId: string,
  input: QuotationRevisionInput,
  timestampIso: string
): {
  updatedItem: QuotationItem;
  updatedParentSp: BudgetEntry;
  revision: BudgetRevision;
} {
  const activityName = sanitizeString(input.activityName, FIELD_LIMITS.activityName);
  if (!activityName) {
    throw new Error('Nama perintilan / activity wajib diisi.');
  }
  const reason = sanitizeString(input.reason, FIELD_LIMITS.reason);
  if (!reason) {
    throw new Error('Alasan revisi wajib diisi.');
  }

  // Perintilan Quotation selalu mengikuti Tanggal Pembuatan SP & Budget Period dari SP induk
  const transactionDate = parentSp.transactionDate;
  const newPeriodStart = parentSp.budgetPeriodStart;
  const newPeriodEnd = parentSp.budgetPeriodEnd;
  const newVendor = sanitizeString(input.vendor, FIELD_LIMITS.vendor);
  const newAmount = sanitizeAmount(input.amount);
  const nextItemRev = currentItem.revisionCount + 1;
  const nextParentRev = parentSp.revisionCount + 1;

  const updatedItem: QuotationItem = {
    ...currentItem,
    activityName,
    vendor: newVendor,
    transactionDate,
    budgetPeriodStart: newPeriodStart,
    budgetPeriodEnd: newPeriodEnd,
    fiscalYear: parentSp.fiscalYear,
    quotationNumber: sanitizeString(input.quotationNumber, FIELD_LIMITS.docNumber),
    poNumber: sanitizeString(input.poNumber, FIELD_LIMITS.docNumber),
    eApprovalNumber: sanitizeString(input.eApprovalNumber, FIELD_LIMITS.docNumber),
    amount: newAmount,
    status: input.status,
    notes: sanitizeString(input.notes, FIELD_LIMITS.notes),
    revisionCount: nextItemRev,
    updatedAt: timestampIso,
  };

  const mergedItems = allSpItems.map((it) => (it.id === updatedItem.id ? updatedItem : it));
  const totalActual = mergedItems.reduce((sum, it) => sum + it.amount, 0);

  const updatedParentSp: BudgetEntry = {
    ...parentSp,
    quotationAmount: totalActual,
    poAmount: totalActual,
    eApprovalAmount: totalActual,
    revisionCount: nextParentRev,
    updatedAt: timestampIso,
  };

  const changes: string[] = [];
  if (activityName !== currentItem.activityName) changes.push('Nama perintilan');
  if (newVendor !== currentItem.vendor) changes.push('Vendor');
  if (newAmount !== currentItem.amount) {
    changes.push('Quotation, PO, & E-Approval disinkronkan otomatis');
  }
  if (newPeriodEnd !== currentItem.budgetPeriodEnd) changes.push('Budget Period');
  if (input.status !== currentItem.status) changes.push('Status');

  const revision: BudgetRevision = {
    id: revisionId,
    ownerId: parentSp.ownerId,
    budgetId: parentSp.id,
    targetType: 'QUOTATION',
    targetId: updatedItem.id,
    source: input.source ?? 'MANUAL',
    revisionNumber: nextParentRev,
    changedBy: sanitizeString(input.changedBy || 'Tim PGI', FIELD_LIMITS.changedBy),
    reason,
    syncSummary: sanitizeString(
      changes.length > 0 ? changes.join(' · ') : 'Pembaruan detail quotation',
      FIELD_LIMITS.syncSummary
    ),
    oldActivityName: `${parentSp.activityName} — ${currentItem.activityName}`,
    newActivityName: `${parentSp.activityName} — ${updatedItem.activityName}`,
    oldVendor: currentItem.vendor,
    newVendor: updatedItem.vendor,
    oldPeriodEnd: currentItem.budgetPeriodEnd,
    newPeriodEnd: updatedItem.budgetPeriodEnd,
    oldSpAmount: parentSp.spAmount,
    newSpAmount: parentSp.spAmount,
    oldActualAmount: currentItem.amount,
    newActualAmount: updatedItem.amount,
    oldPphRate: 0,
    newPphRate: 0,
    oldPphAmount: 0,
    newPphAmount: 0,
    oldStatus: currentItem.status,
    newStatus: updatedItem.status,
    changedAt: timestampIso,
  };

  return { updatedItem, updatedParentSp, revision };
}

/**
 * Aggregates full Fiscal Year summary (Monthly Apr–Mar, Quarterly Q1–Q4, and PPh BPH breakdown).
 * SP budget is attributed to the SP's transaction month; Actual is attributed to each QuotationItem's
 * month (or the SP's month if it has no child items); BPH is separated in columns AND included in totalUsage.
 */
export function buildFiscalYearSummary(
  entries: BudgetEntry[],
  quotations: QuotationItem[],
  fiscalYear: number,
  bphItems: BphLineItem[] = []
): FiscalYearSummary {
  const fyEntries = entries.filter((e) => e.fiscalYear === fiscalYear);
  const fySpEntries = fyEntries.filter((e) => e.entryType === 'STANDARD');
  const fyBphEntries = fyEntries.filter((e) => e.entryType === 'BPH');
  const spById = new Map<string, BudgetEntry>();
  for (const sp of entries) {
    if (sp.entryType === 'STANDARD') spById.set(sp.id, sp);
  }
  const spIdsWithChildren = new Set<string>();
  const fyQuotations = quotations.filter((q) => {
    spIdsWithChildren.add(q.spId);
    const parent = spById.get(q.spId);
    return (parent ? parent.fiscalYear : q.fiscalYear) === fiscalYear;
  });

  const monthsMeta = getFiscalYearMonths(fiscalYear);
  const monthMap = new Map<string, MonthlySummaryRow>();
  for (const m of monthsMeta) {
    const key = `${m.calendarYear}-${String(m.calendarMonth).padStart(2, '0')}`;
    monthMap.set(key, {
      ...m,
      spBudget: 0,
      actualAmount: 0,
      spareSp: 0,
      bphActual: 0,
      bphPph: 0,
      bphPpn: 0,
      totalUsage: 0,
      utilizationPct: 0,
      spCount: 0,
      quotationCount: 0,
      bphCount: 0,
      totalCount: 0,
    });
  }

  let totalSpBudget = 0;
  let totalActual = 0;
  let totalBphActual = 0;
  let totalBphCogs = 0;
  let totalBphGrossUpPph = 0;
  let totalBphPph = 0;
  let totalBphPpn = 0;
  let overBudgetCount = 0;
  let expiringSoonCount = 0;
  let expiredCount = 0;
  let quarterMovedCount = 0;

  const pphMap = new Map<BphPphRate, PphBreakdownRow>();
  for (const opt of PPH_OPTIONS) {
    pphMap.set(opt.rate, {
      rate: opt.rate,
      label: `PPh ${opt.label}`,
      description: opt.shortDesc,
      entryCount: 0,
      grossAmount: 0,
      pphAmount: 0,
      ppnAmount: 0,
      netAmount: 0,
    });
  }

  // Quarter buckets respecting SP Title Q1–Q4 override (Req M)
  const qBuckets = new Map<
    1 | 2 | 3 | 4,
    {
      spBudget: number;
      actualAmount: number;
      bphActual: number;
      bphPph: number;
      bphPpn: number;
      entryCount: number;
      spCount: number;
      movedByTitleCount: number;
    }
  >();
  for (const q of [1, 2, 3, 4] as const) {
    qBuckets.set(q, {
      spBudget: 0,
      actualAmount: 0,
      bphActual: 0,
      bphPph: 0,
      bphPpn: 0,
      entryCount: 0,
      spCount: 0,
      movedByTitleCount: 0,
    });
  }

  const todayIso = new Date().toISOString().slice(0, 10);

  // 1. SP parent budgets
  for (const sp of fySpEntries) {
    const { year, month } = parseIsoDate(sp.transactionDate);
    const key = `${year}-${String(month).padStart(2, '0')}`;
    const row = monthMap.get(key);
    const qInfo = resolveSpEffectiveQuarter(sp);
    const qBucket = qBuckets.get(qInfo.quarter)!;
    totalSpBudget += sp.spAmount;
    qBucket.spBudget += sp.spAmount;
    qBucket.spCount += 1;
    qBucket.entryCount += 1;
    if (qInfo.wasMovedByTitle) {
      quarterMovedCount += 1;
      qBucket.movedByTitleCount += 1;
    }

    if (isOverBudget(sp, quotations)) overBudgetCount += 1;
    const pStatus = getBudgetPeriodStatus(sp.budgetPeriodEnd, todayIso);
    if (pStatus.state === 'EXPIRED') expiredCount += 1;
    else if (pStatus.state === 'EXPIRING_SOON') expiringSoonCount += 1;

    if (row) {
      row.spBudget += sp.spAmount;
      row.spCount += 1;
    }
    // Fallback for SPs without child quotation line items
    if (!spIdsWithChildren.has(sp.id) && sp.eApprovalAmount > 0) {
      totalActual += sp.eApprovalAmount;
      qBucket.actualAmount += sp.eApprovalAmount;
      if (row) {
        row.actualAmount += sp.eApprovalAmount;
      }
    }
  }

  // 2. Aktual line items (mengikuti Tanggal & Effective Quarter SP induk)
  for (const q of fyQuotations) {
    const parent = spById.get(q.spId);
    const effectiveDate = parent ? parent.transactionDate : q.transactionDate;
    const { year, month } = parseIsoDate(effectiveDate);
    const key = `${year}-${String(month).padStart(2, '0')}`;
    const row = monthMap.get(key);
    const qEff = parent ? resolveSpEffectiveQuarter(parent).quarter : getPanasonicQuarter(month);
    const qBucket = qBuckets.get(qEff)!;
    totalActual += q.amount;
    qBucket.actualAmount += q.amount;
    qBucket.entryCount += 1;
    if (row) {
      row.actualAmount += q.amount;
      row.quotationCount += 1;
    }
  }

  // 3. BPH / Sponsor Produk (multi-item aware, supports mixed PPh rates in 1 BPH process)
  for (const bph of fyBphEntries) {
    const { year, month } = parseIsoDate(bph.transactionDate);
    const key = `${year}-${String(month).padStart(2, '0')}`;
    const row = monthMap.get(key);
    const qBucket = qBuckets.get(getPanasonicQuarter(month))!;
    const effItems = getEffectiveBphItems(bph, bphItems);

    let bphBasic = 0;
    let bphCogs = 0;
    let bphGross = 0;
    let bphPph = 0;
    let bphPpn = 0;

    for (const item of effItems) {
      bphBasic += item.basicPrice;
      bphCogs += item.cogs;
      bphGross += item.grossUpPph;
      bphPph += item.pphAmount;
      bphPpn += item.ppnAmount;

      const pphRow = pphMap.get(item.pphRate);
      if (pphRow) {
        pphRow.entryCount += 1;
        pphRow.netAmount += item.basicPrice;
        pphRow.pphAmount += item.pphAmount;
        pphRow.ppnAmount += item.ppnAmount;
        pphRow.grossAmount += item.grossUpPph;
      }
    }

    totalBphActual += bphBasic;
    totalBphCogs += bphCogs;
    totalBphGrossUpPph += bphGross;
    totalBphPph += bphPph;
    totalBphPpn += bphPpn;
    qBucket.bphActual += bphBasic;
    qBucket.bphPph += bphPph;
    qBucket.bphPpn += bphPpn;
    qBucket.entryCount += 1;

    if (row) {
      row.bphActual += bphBasic;
      row.bphPph += bphPph;
      row.bphPpn += bphPpn;
      row.bphCount += 1;
    }
  }

  const months: MonthlySummaryRow[] = Array.from(monthMap.values()).map((row) => {
    const spareSp = row.spBudget - row.actualAmount;
    const totalUsage = row.actualAmount + row.bphActual; // BPH included in total
    const utilizationPct = row.spBudget > 0 ? (row.actualAmount / row.spBudget) * 100 : 0;
    return {
      ...row,
      spareSp,
      totalUsage,
      utilizationPct,
      totalCount: row.spCount + row.quotationCount + row.bphCount,
    };
  });

  const quarterLabels: Record<1 | 2 | 3 | 4, string> = {
    1: `Apr – Jun ${fiscalYear}`,
    2: `Jul – Sep ${fiscalYear}`,
    3: `Okt – Des ${fiscalYear}`,
    4: `Jan – Mar ${fiscalYear + 1}`,
  };

  const quarters: QuarterSummaryRow[] = ([1, 2, 3, 4] as const).map((q) => {
    const qb = qBuckets.get(q)!;
    return {
      quarter: q,
      quarterLabel: `Q${q}` as 'Q1' | 'Q2' | 'Q3' | 'Q4',
      monthsRangeLabel: quarterLabels[q],
      spBudget: qb.spBudget,
      actualAmount: qb.actualAmount,
      spareSp: qb.spBudget - qb.actualAmount,
      bphActual: qb.bphActual,
      bphPph: qb.bphPph,
      bphPpn: qb.bphPpn,
      totalUsage: qb.actualAmount + qb.bphActual,
      utilizationPct: qb.spBudget > 0 ? (qb.actualAmount / qb.spBudget) * 100 : 0,
      entryCount: qb.entryCount,
      spCount: qb.spCount,
      movedByTitleCount: qb.movedByTitleCount,
    };
  });

  const totalSpareSp = totalSpBudget - totalActual;
  const totalUsage = totalActual + totalBphActual;
  const utilizationPct = totalSpBudget > 0 ? (totalActual / totalSpBudget) * 100 : 0;

  return {
    fiscalYear,
    label: `FY${fiscalYear} (Apr ${fiscalYear} – Mar ${fiscalYear + 1})`,
    totalSpBudget,
    totalActual,
    totalSpareSp,
    totalBphActual,
    totalBphCogs,
    totalBphGrossUpPph,
    totalBphPph,
    totalBphPpn,
    totalUsage,
    utilizationPct,
    spCount: fySpEntries.length,
    quotationCount: fyQuotations.length,
    bphCount: fyBphEntries.length,
    totalCount: fySpEntries.length + fyQuotations.length + fyBphEntries.length,
    overBudgetCount,
    expiringSoonCount,
    expiredCount,
    quarterMovedCount,
    months,
    quarters,
    pphBreakdown: Array.from(pphMap.values()),
  };
}

export function formatRupiah(amount: number): string {
  const isNeg = amount < 0;
  const abs = Math.round(Math.abs(amount));
  const formatted = new Intl.NumberFormat('id-ID').format(abs);
  return `${isNeg ? '-' : ''}Rp ${formatted}`;
}

export function formatRupiahCompact(amount: number): string {
  const isNeg = amount < 0;
  const abs = Math.abs(amount);
  const sign = isNeg ? '-' : '';
  if (abs >= 1_000_000_000) {
    return `${sign}Rp ${(abs / 1_000_000_000).toFixed(2).replace('.', ',')} M`;
  }
  if (abs >= 1_000_000) {
    const val = abs / 1_000_000;
    const str = Number.isInteger(val) ? String(val) : val.toFixed(1).replace('.', ',');
    return `${sign}Rp ${str} jt`;
  }
  if (abs >= 1_000) {
    return `${sign}Rp ${Math.round(abs / 1_000)} rb`;
  }
  return `${sign}Rp ${Math.round(abs)}`;
}

export function formatPphRate(rate: number): string {
  if (!rate) return '—';
  return `${String(rate).replace('.', ',')}%`;
}

export function formatShortDate(dateStr: string): string {
  try {
    const { year, month, day } = parseIsoDate(dateStr);
    return `${day} ${MONTH_NAMES_SHORT[month - 1]} ${year}`;
  } catch {
    return dateStr;
  }
}

export function formatDateRangeShort(startStr: string, endStr: string): string {
  if (!startStr && !endStr) return '—';
  if (!endStr || startStr === endStr) return formatShortDate(startStr || endStr);
  return `${formatShortDate(startStr)} – ${formatShortDate(endStr)}`;
}

export function formatDateTimeId(isoStr: string): string {
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return isoStr;
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

/**
 * Parses user-typed Rupiah string (e.g. "35.000.000", "35000000", "Rp 35,000,000") to integer.
 */
export function parseRupiahInput(raw: string): number {
  const digitsOnly = raw.replace(/[^\d]/g, '');
  if (!digitsOnly) return 0;
  return Math.min(Number(digitsOnly), FIELD_LIMITS.maxAmount);
}

export function getDefaultDateForFiscalYear(fiscalYear: number): string {
  return `${fiscalYear}-04-15`;
}

export function getAvailableFiscalYears(
  entries: BudgetEntry[],
  quotations: QuotationItem[] = [],
  fallbackFY = 2026,
  budgetSources: BudgetSource[] = []
): number[] {
  const set = new Set<number>([2025, 2026, 2027, fallbackFY]);
  for (const e of entries) set.add(e.fiscalYear);
  for (const q of quotations) set.add(q.fiscalYear);
  for (const s of budgetSources) set.add(s.fiscalYear);
  return Array.from(set).sort((a, b) => a - b);
}

/* ========================= Source Budget / Budget Approval ========================= */

export function generateBudgetSourceCode(
  category: BudgetSourceCategory,
  quarter: 1 | 2 | 3 | 4,
  existingSources: BudgetSource[],
  fiscalYear: number
): string {
  const cleanCat = normalizeSourceCategory(category).replace(/[^a-zA-Z]/g, '').toUpperCase();
  const prefix = cleanCat.length >= 2 ? cleanCat.slice(0, 2) : 'SB';
  const sameBucket = existingSources.filter(
    (s) => s.fiscalYear === fiscalYear && s.quarter === quarter
  );
  const usedCodes = new Set(existingSources.map((s) => s.code.trim().toUpperCase()));
  let seq = sameBucket.length + 1;
  while (seq < 999) {
    const candidate = `SRC-${prefix}-Q${quarter}-${String(seq).padStart(2, '0')}`;
    if (!usedCodes.has(candidate)) return candidate;
    seq += 1;
  }
  return `SRC-${prefix}-Q${quarter}-${Date.now().toString().slice(-3)}`;
}

export function buildBudgetSourceFromInput(params: {
  id: string;
  movementId: string;
  ownerId: string;
  input: BudgetSourceFormInput;
  existingSources: BudgetSource[];
  timestampIso: string;
  changedBy: string;
  source?: 'MANUAL' | 'EXCEL_UPLOAD';
}): { budgetSource: BudgetSource; initialMovement: BudgetSourceMovement } {
  const { id, movementId, ownerId, input, existingSources, timestampIso, changedBy, source } = params;
  const activityName = sanitizeString(input.activityName, FIELD_LIMITS.activityName);
  if (!activityName) {
    throw new Error('Nama Source Budget / Activity wajib diisi.');
  }
  const sourceCategory = normalizeSourceCategory(input.sourceCategory);
  const quarter: 1 | 2 | 3 | 4 =
    input.quarter === 1 || input.quarter === 2 || input.quarter === 3 || input.quarter === 4
      ? input.quarter
      : 1;
  const firstPlanAmount = sanitizeAmount(input.firstPlanAmount);
  const code =
    sanitizeString(input.code ?? '', FIELD_LIMITS.docNumber) ||
    generateBudgetSourceCode(sourceCategory, quarter, existingSources, input.fiscalYear);

  const budgetSource: BudgetSource = {
    id,
    ownerId,
    code,
    fiscalYear: input.fiscalYear,
    quarter,
    sourceCategory,
    activityName,
    firstPlanAmount,
    currentAmount: firstPlanAmount,
    notes: sanitizeString(input.notes ?? '', FIELD_LIMITS.notes),
    revisionCount: 0,
    createdAt: timestampIso,
    updatedAt: timestampIso,
  };

  const initialMovement: BudgetSourceMovement = {
    id: movementId,
    ownerId,
    sourceId: id,
    fiscalYear: input.fiscalYear,
    movementType: 'INITIAL',
    amount: firstPlanAmount,
    oldAmount: 0,
    newAmount: firstPlanAmount,
    relatedSourceId: '',
    relatedSourceName: '',
    reason: sourceCategory
      ? `First Plan Q${quarter} · ${sourceCategory}`
      : `First Plan Q${quarter}`,
    changedBy: sanitizeString(changedBy || 'Tim PGI', FIELD_LIMITS.changedBy),
    source: source ?? 'MANUAL',
    revisionNumber: 0,
    changedAt: timestampIso,
  };

  return { budgetSource, initialMovement };
}

export function applyBudgetSourceAdjustment(params: {
  current: BudgetSource;
  destinationSource?: BudgetSource | null;
  movementId: string;
  destinationMovementId?: string;
  input: BudgetSourceAdjustmentInput;
  timestampIso: string;
}): {
  updatedSource: BudgetSource;
  movement: BudgetSourceMovement;
  updatedDestination?: BudgetSource;
  destinationMovement?: BudgetSourceMovement;
} {
  const { current, destinationSource, movementId, destinationMovementId, input, timestampIso } = params;
  const reason = sanitizeString(input.reason, FIELD_LIMITS.reason);
  if (!reason) {
    throw new Error('Alasan perubahan wajib diisi.');
  }
  const amount = sanitizeAmount(input.amount);
  const changedBy = sanitizeString(input.changedBy || 'Tim PGI', FIELD_LIMITS.changedBy);
  const nextActivityName = input.activityName
    ? sanitizeString(input.activityName, FIELD_LIMITS.activityName) || current.activityName
    : current.activityName;
  const nextCategory =
    input.sourceCategory !== undefined
      ? normalizeSourceCategory(input.sourceCategory)
      : normalizeSourceCategory(current.sourceCategory);
  const nextQuarter = input.quarter ?? current.quarter;
  const nextNotes =
    input.notes !== undefined ? sanitizeString(input.notes, FIELD_LIMITS.notes) : current.notes;

  let newAmount = current.currentAmount;
  if (input.movementType === 'TOP_UP') {
    newAmount = sanitizeAmount(current.currentAmount + amount);
  } else {
    if (amount > current.currentAmount) {
      throw new Error(
        `Nominal ${input.movementType === 'TRANSFER_OUT' ? 'pindah keluar' : 'pengurangan'} (${formatRupiah(amount)}) melebihi saldo Approval saat ini (${formatRupiah(current.currentAmount)}).`
      );
    }
    newAmount = Math.max(0, current.currentAmount - amount);
  }

  const nextRevisionNumber = current.revisionCount + 1;
  const updatedSource: BudgetSource = {
    ...current,
    activityName: nextActivityName,
    sourceCategory: nextCategory,
    quarter: nextQuarter,
    currentAmount: newAmount,
    notes: nextNotes,
    revisionCount: nextRevisionNumber,
    updatedAt: timestampIso,
  };

  const hasValidDest =
    input.movementType === 'TRANSFER_OUT' &&
    destinationSource &&
    destinationSource.id !== current.id &&
    amount > 0;

  const relatedName =
    input.movementType === 'TRANSFER_OUT'
      ? hasValidDest
        ? `${destinationSource.code} · ${destinationSource.activityName}`
        : sanitizeString(input.externalTargetLabel || 'Pos Luar', FIELD_LIMITS.activityName)
      : '';

  const movement: BudgetSourceMovement = {
    id: movementId,
    ownerId: current.ownerId,
    sourceId: current.id,
    fiscalYear: current.fiscalYear,
    movementType: input.movementType,
    amount,
    oldAmount: current.currentAmount,
    newAmount,
    relatedSourceId: hasValidDest ? destinationSource.id : '',
    relatedSourceName: relatedName,
    reason,
    changedBy,
    source: input.source ?? 'MANUAL',
    revisionNumber: nextRevisionNumber,
    changedAt: timestampIso,
  };

  if (hasValidDest && destinationMovementId) {
    const destNewAmount = sanitizeAmount(destinationSource.currentAmount + amount);
    const destNextRev = destinationSource.revisionCount + 1;
    const updatedDestination: BudgetSource = {
      ...destinationSource,
      currentAmount: destNewAmount,
      revisionCount: destNextRev,
      updatedAt: timestampIso,
    };
    const destinationMovement: BudgetSourceMovement = {
      id: destinationMovementId,
      ownerId: destinationSource.ownerId,
      sourceId: destinationSource.id,
      fiscalYear: destinationSource.fiscalYear,
      movementType: 'TRANSFER_IN',
      amount,
      oldAmount: destinationSource.currentAmount,
      newAmount: destNewAmount,
      relatedSourceId: current.id,
      relatedSourceName: `${current.code} · ${current.activityName}`,
      reason: `Terima dari ${current.activityName}: ${reason}`.slice(0, FIELD_LIMITS.reason),
      changedBy,
      source: input.source ?? 'MANUAL',
      revisionNumber: destNextRev,
      changedAt: timestampIso,
    };
    return { updatedSource, movement, updatedDestination, destinationMovement };
  }

  return { updatedSource, movement };
}

export function getSpsForBudgetSource(sourceId: string, entries: BudgetEntry[]): BudgetEntry[] {
  return entries
    .filter((e) => e.entryType === 'STANDARD' && e.budgetSourceId === sourceId)
    .sort((a, b) => a.transactionDate.localeCompare(b.transactionDate));
}

export interface SourceBudgetRollup {
  source: BudgetSource;
  linkedSps: BudgetEntry[];
  spCount: number;
  spAllocated: number;
  actualUsed: number;
  remainingApproval: number; // currentAmount - spAllocated
  remainingVsActual: number; // currentAmount - actualUsed
  approvedVsFirstPlanDelta: number; // currentAmount - firstPlanAmount
  actualVsFirstPlanDelta: number; // actualUsed - firstPlanAmount
  actualVsFirstPlanPct: number; // actualUsed / firstPlanAmount * 100
  actualVsApprovalPct: number; // actualUsed / currentAmount * 100
  spAllocationPct: number; // spAllocated / currentAmount * 100
  isOverApproved: boolean; // spAllocated > currentAmount
}

export function buildSourceBudgetRollups(
  sources: BudgetSource[],
  entries: BudgetEntry[],
  quotations: QuotationItem[],
  fiscalYear: number
): SourceBudgetRollup[] {
  return sources
    .filter((s) => s.fiscalYear === fiscalYear)
    .sort((a, b) => a.quarter - b.quarter || a.code.localeCompare(b.code))
    .map((source) => {
      const linkedSps = getSpsForBudgetSource(source.id, entries);
      const spAllocated = linkedSps.reduce((sum, sp) => sum + sp.spAmount, 0);
      const actualUsed = linkedSps.reduce((sum, sp) => sum + getSpActualAmount(sp, quotations), 0);
      const remainingApproval = source.currentAmount - spAllocated;
      const remainingVsActual = source.currentAmount - actualUsed;
      const approvedVsFirstPlanDelta = source.currentAmount - source.firstPlanAmount;
      const actualVsFirstPlanDelta = actualUsed - source.firstPlanAmount;
      const actualVsFirstPlanPct =
        source.firstPlanAmount > 0 ? (actualUsed / source.firstPlanAmount) * 100 : 0;
      const actualVsApprovalPct =
        source.currentAmount > 0 ? (actualUsed / source.currentAmount) * 100 : 0;
      const spAllocationPct =
        source.currentAmount > 0 ? (spAllocated / source.currentAmount) * 100 : 0;

      return {
        source,
        linkedSps,
        spCount: linkedSps.length,
        spAllocated,
        actualUsed,
        remainingApproval,
        remainingVsActual,
        approvedVsFirstPlanDelta,
        actualVsFirstPlanDelta,
        actualVsFirstPlanPct,
        actualVsApprovalPct,
        spAllocationPct,
        isOverApproved: spAllocated > source.currentAmount,
      };
    });
}

export interface SourcePoolSummary {
  count: number;
  firstPlan: number;
  currentApproved: number;
  approvedDelta: number;
  spAllocated: number;
  actualUsed: number;
  remainingApproval: number;
  actualVsFirstPlanPct: number;
  actualVsApprovalPct: number;
}

export function buildSourceCategorySummary(rollups: SourceBudgetRollup[]): {
  all: SourcePoolSummary;
  groups: Array<SourcePoolSummary & { label: string }>;
} {
  const aggregate = (list: SourceBudgetRollup[]): SourcePoolSummary => {
    const firstPlan = list.reduce((s, r) => s + r.source.firstPlanAmount, 0);
    const currentApproved = list.reduce((s, r) => s + r.source.currentAmount, 0);
    const spAllocated = list.reduce((s, r) => s + r.spAllocated, 0);
    const actualUsed = list.reduce((s, r) => s + r.actualUsed, 0);
    return {
      count: list.length,
      firstPlan,
      currentApproved,
      approvedDelta: currentApproved - firstPlan,
      spAllocated,
      actualUsed,
      remainingApproval: currentApproved - spAllocated,
      actualVsFirstPlanPct: firstPlan > 0 ? (actualUsed / firstPlan) * 100 : 0,
      actualVsApprovalPct: currentApproved > 0 ? (actualUsed / currentApproved) * 100 : 0,
    };
  };

  const groupMap = new Map<string, SourceBudgetRollup[]>();
  for (const r of rollups) {
    const label = normalizeSourceCategory(r.source.sourceCategory) || 'Umum';
    const arr = groupMap.get(label) ?? [];
    arr.push(r);
    groupMap.set(label, arr);
  }

  const groups = Array.from(groupMap.entries())
    .map(([label, list]) => ({ label, ...aggregate(list) }))
    .sort((a, b) => b.currentApproved - a.currentApproved);

  return {
    all: aggregate(rollups),
    groups,
  };
}

export interface CombinedActivitySpRow {
  sp: BudgetEntry;
  effectiveQuarter: 'Q1' | 'Q2' | 'Q3' | 'Q4';
  actualItems: QuotationItem[];
  actualTotal: number;
  spareSp: number;
  utilizationPct: number;
  isOverSp: boolean;
}

export interface CombinedActivityRow {
  key: string;
  source: BudgetSource | null;
  quarterLabel: 'Q1' | 'Q2' | 'Q3' | 'Q4';
  sourceCategory: string;
  activityName: string;
  firstPlanAmount: number;
  approvedAmount: number;
  spTotal: number;
  actualTotal: number;
  remainingApproval: number; // approvedAmount - spTotal
  remainingVsApproval: number; // approvedAmount - actualTotal
  remainingSp: number; // spTotal - actualTotal
  spVsApprovalPct: number; // spTotal / approvedAmount * 100
  actualVsApprovalPct: number; // actualTotal / approvedAmount * 100 (or vs spTotal if unlinked)
  actualVsSpPct: number; // actualTotal / spTotal * 100
  actualVsFirstPlanPct: number;
  spRows: CombinedActivitySpRow[];
}

export function buildCombinedActivityRows(
  sources: BudgetSource[],
  entries: BudgetEntry[],
  quotations: QuotationItem[],
  fiscalYear: number
): CombinedActivityRow[] {
  const fySources = sources
    .filter((s) => s.fiscalYear === fiscalYear)
    .sort((a, b) => a.quarter - b.quarter || a.code.localeCompare(b.code));
  const fySps = entries.filter((e) => e.entryType === 'STANDARD' && e.fiscalYear === fiscalYear);
  const linkedSpIds = new Set<string>();

  const rows: CombinedActivityRow[] = fySources.map((src) => {
    const sps = fySps
      .filter((sp) => sp.budgetSourceId === src.id)
      .sort((a, b) => a.transactionDate.localeCompare(b.transactionDate));
    sps.forEach((sp) => linkedSpIds.add(sp.id));

    const spRows: CombinedActivitySpRow[] = sps.map((sp) => {
      const actualItems = getQuotationItemsForSp(sp.id, quotations);
      const actualTotal = getSpActualAmount(sp, quotations);
      return {
        sp,
        effectiveQuarter: resolveSpEffectiveQuarter(sp).quarterLabel,
        actualItems,
        actualTotal,
        spareSp: sp.spAmount - actualTotal,
        utilizationPct: sp.spAmount > 0 ? (actualTotal / sp.spAmount) * 100 : 0,
        isOverSp: actualTotal > sp.spAmount,
      };
    });

    const spTotal = spRows.reduce((s, r) => s + r.sp.spAmount, 0);
    const actualTotal = spRows.reduce((s, r) => s + r.actualTotal, 0);

    return {
      key: src.id,
      source: src,
      quarterLabel: `Q${src.quarter}` as 'Q1' | 'Q2' | 'Q3' | 'Q4',
      sourceCategory: normalizeSourceCategory(src.sourceCategory),
      activityName: src.activityName,
      firstPlanAmount: src.firstPlanAmount,
      approvedAmount: src.currentAmount,
      spTotal,
      actualTotal,
      remainingApproval: src.currentAmount - spTotal,
      remainingVsApproval: src.currentAmount - actualTotal,
      remainingSp: spTotal - actualTotal,
      spVsApprovalPct: src.currentAmount > 0 ? (spTotal / src.currentAmount) * 100 : 0,
      actualVsApprovalPct: src.currentAmount > 0 ? (actualTotal / src.currentAmount) * 100 : 0,
      actualVsSpPct: spTotal > 0 ? (actualTotal / spTotal) * 100 : 0,
      actualVsFirstPlanPct: src.firstPlanAmount > 0 ? (actualTotal / src.firstPlanAmount) * 100 : 0,
      spRows,
    };
  });

  // Include any legacy/unlinked SPs so they remain visible
  const orphanSps = fySps.filter((sp) => !linkedSpIds.has(sp.id));
  for (const sp of orphanSps) {
    const actualItems = getQuotationItemsForSp(sp.id, quotations);
    const actualTotal = getSpActualAmount(sp, quotations);
    const qInfo = resolveSpEffectiveQuarter(sp);
    const spUtil = sp.spAmount > 0 ? (actualTotal / sp.spAmount) * 100 : 0;
    rows.push({
      key: `orphan-${sp.id}`,
      source: null,
      quarterLabel: qInfo.quarterLabel,
      sourceCategory: normalizeSourceCategory(sp.sourceCategory),
      activityName: sp.activityName,
      firstPlanAmount: 0,
      approvedAmount: 0,
      spTotal: sp.spAmount,
      actualTotal,
      remainingApproval: -sp.spAmount,
      remainingVsApproval: sp.spAmount - actualTotal,
      remainingSp: sp.spAmount - actualTotal,
      spVsApprovalPct: 0,
      actualVsApprovalPct: spUtil,
      actualVsSpPct: spUtil,
      actualVsFirstPlanPct: 0,
      spRows: [
        {
          sp,
          effectiveQuarter: qInfo.quarterLabel,
          actualItems,
          actualTotal,
          spareSp: sp.spAmount - actualTotal,
          utilizationPct: spUtil,
          isOverSp: actualTotal > sp.spAmount,
        },
      ],
    });
  }

  return rows;
}

export interface MonthlySpMatrixCell {
  monthKey: string; // 'YYYY-MM'
  spAmount: number;
  actualAmount: number;
  spareSp: number;
  hasValue: boolean;
}

export interface MonthlySpMatrixRow {
  sp: BudgetEntry;
  sourceName: string;
  sourceCategory: string;
  placementMonthKey: string; // 'YYYY-MM' from original SP create date
  placementMonthLabel: string; // e.g. 'Mei 2026'
  effectiveQuarter: 'Q1' | 'Q2' | 'Q3' | 'Q4';
  dateQuarter: 'Q1' | 'Q2' | 'Q3' | 'Q4';
  wasMovedByTitle: boolean;
  autoNote: string;
  hasTopUpLock: boolean;
  cellsByMonth: Record<string, MonthlySpMatrixCell>;
  totalSp: number;
  totalActual: number;
  totalSpare: number;
  isOverSp: boolean;
}

export interface MonthlySpMatrixResult {
  months: (FiscalMonthInfo & { monthKey: string })[];
  rows: MonthlySpMatrixRow[];
  monthlyTotals: Record<string, { spAmount: number; actualAmount: number; spareSp: number }>;
  grandTotal: { spAmount: number; actualAmount: number; spareSp: number };
}

/**
 * Builds the SP-by-Month matrix (rows = SP, columns = Apr..Mar grouped by Q1..Q4)
 * showing Amount SP, Aktual SP, and Sisa (SP - Aktual SP) per month and total FY.
 */
export function buildMonthlySpMatrix(
  entries: BudgetEntry[],
  quotations: QuotationItem[],
  budgetSources: BudgetSource[],
  fiscalYear: number
): MonthlySpMatrixResult {
  const months = getFiscalYearMonths(fiscalYear).map((m) => ({
    ...m,
    monthKey: `${m.calendarYear}-${String(m.calendarMonth).padStart(2, '0')}`,
  }));
  const validMonthSet = new Set(months.map((m) => m.monthKey));
  const sourceById = new Map(budgetSources.map((s) => [s.id, s]));

  const monthlyTotals: Record<string, { spAmount: number; actualAmount: number; spareSp: number }> =
    {};
  for (const m of months) {
    monthlyTotals[m.monthKey] = { spAmount: 0, actualAmount: 0, spareSp: 0 };
  }

  const fySps = entries
    .filter((e) => e.entryType === 'STANDARD' && e.fiscalYear === fiscalYear)
    .sort(
      (a, b) =>
        a.transactionDate.localeCompare(b.transactionDate) ||
        (a.spNumber || '').localeCompare(b.spNumber || '', 'id-ID') ||
        a.activityName.localeCompare(b.activityName, 'id-ID')
    );

  const rows: MonthlySpMatrixRow[] = fySps.map((sp) => {
    const src = sp.budgetSourceId ? sourceById.get(sp.budgetSourceId) : undefined;
    const qInfo = resolveSpEffectiveQuarter(sp);
    const placementMonthKey = isValidIsoDate(sp.transactionDate)
      ? sp.transactionDate.slice(0, 7)
      : months[0].monthKey;
    const effectivePlacementKey = validMonthSet.has(placementMonthKey)
      ? placementMonthKey
      : months[0].monthKey;

    const cellsByMonth: Record<string, MonthlySpMatrixCell> = {};
    for (const m of months) {
      cellsByMonth[m.monthKey] = {
        monthKey: m.monthKey,
        spAmount: 0,
        actualAmount: 0,
        spareSp: 0,
        hasValue: false,
      };
    }

    // Place SP amount on its original create-date month
    cellsByMonth[effectivePlacementKey].spAmount += sp.spAmount;
    cellsByMonth[effectivePlacementKey].hasValue = true;

    // Place Actual SP items on their month (falling back to parent SP placement month)
    const childQtns = quotations.filter((q) => q.spId === sp.id);
    if (childQtns.length > 0) {
      for (const q of childQtns) {
        const qMonthKey = isValidIsoDate(q.transactionDate)
          ? q.transactionDate.slice(0, 7)
          : effectivePlacementKey;
        const targetKey = validMonthSet.has(qMonthKey) ? qMonthKey : effectivePlacementKey;
        cellsByMonth[targetKey].actualAmount += q.amount;
        cellsByMonth[targetKey].hasValue = true;
      }
    } else if (sp.eApprovalAmount > 0) {
      cellsByMonth[effectivePlacementKey].actualAmount += sp.eApprovalAmount;
      cellsByMonth[effectivePlacementKey].hasValue = true;
    }

    let totalSp = 0;
    let totalActual = 0;
    for (const m of months) {
      const cell = cellsByMonth[m.monthKey];
      cell.spareSp = cell.spAmount - cell.actualAmount;
      totalSp += cell.spAmount;
      totalActual += cell.actualAmount;
      monthlyTotals[m.monthKey].spAmount += cell.spAmount;
      monthlyTotals[m.monthKey].actualAmount += cell.actualAmount;
      monthlyTotals[m.monthKey].spareSp += cell.spareSp;
    }

    const totalSpare = totalSp - totalActual;
    const autoNote = sp.quarterNote || qInfo.quarterNote || '';
    const hasTopUpLock = autoNote.toLowerCase().includes('create date awal');

    return {
      sp,
      sourceName: src?.activityName ?? '',
      sourceCategory: normalizeSourceCategory(src?.sourceCategory ?? sp.sourceCategory),
      placementMonthKey: effectivePlacementKey,
      placementMonthLabel: formatMonthYearShort(sp.transactionDate),
      effectiveQuarter: qInfo.quarterLabel,
      dateQuarter: `Q${qInfo.dateQuarter}` as 'Q1' | 'Q2' | 'Q3' | 'Q4',
      wasMovedByTitle: qInfo.wasMovedByTitle,
      autoNote,
      hasTopUpLock,
      cellsByMonth,
      totalSp,
      totalActual,
      totalSpare,
      isOverSp: totalActual > totalSp,
    };
  });

  const grandTotal = {
    spAmount: rows.reduce((s, r) => s + r.totalSp, 0),
    actualAmount: rows.reduce((s, r) => s + r.totalActual, 0),
    spareSp: rows.reduce((s, r) => s + r.totalSpare, 0),
  };

  return { months, rows, monthlyTotals, grandTotal };
}

export interface MonthlySourceMatrixGroup {
  sourceId: string;
  source: BudgetSource | null;
  code: string;
  name: string;
  category: string;
  quarterLabel: 'Q1' | 'Q2' | 'Q3' | 'Q4';
  approvedAmount: number;
  spRows: MonthlySpMatrixRow[];
  cellsByMonth: Record<string, MonthlySpMatrixCell>;
  totalSp: number;
  totalActual: number;
  totalSpare: number;
  isOverSp: boolean;
  isOverSource: boolean;
}

export interface MonthlySourceMatrixResult {
  months: (FiscalMonthInfo & { monthKey: string })[];
  groups: MonthlySourceMatrixGroup[];
  allSpRows: MonthlySpMatrixRow[];
  monthlyTotals: Record<string, { spAmount: number; actualAmount: number; spareSp: number }>;
  grandTotal: { spAmount: number; actualAmount: number; spareSp: number };
}

/**
 * Groups the SP-by-Month matrix under each Budget Source so users can inspect:
 * - Budget Source parent row with monthly subtotal (SP, Aktual SP, Sisa SP)
 * - Indented child SP rows underneath each Budget Source
 */
export function buildMonthlySourceMatrix(
  entries: BudgetEntry[],
  quotations: QuotationItem[],
  budgetSources: BudgetSource[],
  fiscalYear: number
): MonthlySourceMatrixResult {
  const spMatrix = buildMonthlySpMatrix(entries, quotations, budgetSources, fiscalYear);
  const fySources = budgetSources
    .filter((s) => s.fiscalYear === fiscalYear)
    .sort(
      (a, b) =>
        a.quarter - b.quarter ||
        (a.code || '').localeCompare(b.code || '', 'id-ID') ||
        a.activityName.localeCompare(b.activityName, 'id-ID')
    );

  const spRowsBySourceId = new Map<string, MonthlySpMatrixRow[]>();
  const unlinkedRows: MonthlySpMatrixRow[] = [];
  const fySourceIds = new Set(fySources.map((s) => s.id));

  for (const row of spMatrix.rows) {
    const srcId = row.sp.budgetSourceId;
    if (srcId && fySourceIds.has(srcId)) {
      const list = spRowsBySourceId.get(srcId) ?? [];
      list.push(row);
      spRowsBySourceId.set(srcId, list);
    } else {
      unlinkedRows.push(row);
    }
  }

  const buildGroup = (
    source: BudgetSource | null,
    spRows: MonthlySpMatrixRow[]
  ): MonthlySourceMatrixGroup => {
    const cellsByMonth: Record<string, MonthlySpMatrixCell> = {};
    for (const m of spMatrix.months) {
      let spAmount = 0;
      let actualAmount = 0;
      let hasValue = false;
      for (const r of spRows) {
        const c = r.cellsByMonth[m.monthKey];
        if (!c) continue;
        spAmount += c.spAmount;
        actualAmount += c.actualAmount;
        if (c.hasValue) hasValue = true;
      }
      cellsByMonth[m.monthKey] = {
        monthKey: m.monthKey,
        spAmount,
        actualAmount,
        spareSp: spAmount - actualAmount,
        hasValue,
      };
    }

    const totalSp = spRows.reduce((s, r) => s + r.totalSp, 0);
    const totalActual = spRows.reduce((s, r) => s + r.totalActual, 0);
    const totalSpare = totalSp - totalActual;
    const approvedAmount = source?.currentAmount ?? 0;

    return {
      sourceId: source ? source.id : '__UNLINKED__',
      source,
      code: source?.code || '—',
      name: source?.activityName || 'SP Tanpa Budget Source',
      category: source ? normalizeSourceCategory(source.sourceCategory) : 'Umum',
      quarterLabel: source
        ? (`Q${source.quarter}` as 'Q1' | 'Q2' | 'Q3' | 'Q4')
        : (spRows[0]?.effectiveQuarter ?? 'Q1'),
      approvedAmount,
      spRows,
      cellsByMonth,
      totalSp,
      totalActual,
      totalSpare,
      isOverSp: totalActual > totalSp,
      isOverSource: approvedAmount > 0 && totalSp > approvedAmount,
    };
  };

  const groups: MonthlySourceMatrixGroup[] = fySources.map((src) =>
    buildGroup(src, spRowsBySourceId.get(src.id) ?? [])
  );

  if (unlinkedRows.length > 0) {
    groups.push(buildGroup(null, unlinkedRows));
  }

  return {
    months: spMatrix.months,
    groups,
    allSpRows: spMatrix.rows,
    monthlyTotals: spMatrix.monthlyTotals,
    grandTotal: spMatrix.grandTotal,
  };
}

export function makeMatrixCellKey(spId: string, monthKey: string): string {
  return `${spId}::${monthKey}`;
}

export function getSelectableKeysForSpRow(
  row: MonthlySpMatrixRow,
  visibleMonthKeys: string[]
): string[] {
  const keys: string[] = [];
  for (const mk of visibleMonthKeys) {
    if (row.cellsByMonth[mk]?.hasValue) {
      keys.push(makeMatrixCellKey(row.sp.id, mk));
    }
  }
  return keys;
}

export function getSelectableKeysForSourceMonth(
  group: MonthlySourceMatrixGroup,
  monthKey: string
): string[] {
  const keys: string[] = [];
  for (const row of group.spRows) {
    if (row.cellsByMonth[monthKey]?.hasValue) {
      keys.push(makeMatrixCellKey(row.sp.id, monthKey));
    }
  }
  return keys;
}

export function getSelectableKeysForSourceRow(
  group: MonthlySourceMatrixGroup,
  visibleMonthKeys: string[]
): string[] {
  const keys: string[] = [];
  for (const row of group.spRows) {
    for (const mk of visibleMonthKeys) {
      if (row.cellsByMonth[mk]?.hasValue) {
        keys.push(makeMatrixCellKey(row.sp.id, mk));
      }
    }
  }
  return keys;
}

export interface MatrixSelectionSummary {
  selectedCellCount: number;
  uniqueSpCount: number;
  spLabels: string[];
  totalSp: number;
  totalActual: number;
  totalRemain: number;
  isOverSp: boolean;
}

/**
 * Computes deduplicated SP, Aktual SP, and Remain (SP - Aktual) across any arbitrary set
 * of selected `spId::monthKey` matrix cells so users can hold/drag or multi-pick across
 * different quarters/sources (e.g. summing Media Q2 + Media Q3) without double-counting.
 */
export function summarizeSelectedMatrixCells(
  spRows: MonthlySpMatrixRow[],
  selectedCellKeys: Iterable<string>
): MatrixSelectionSummary {
  const rowById = new Map(spRows.map((r) => [r.sp.id, r]));
  const uniqueKeys = Array.from(new Set(selectedCellKeys));
  let selectedCellCount = 0;
  let totalSp = 0;
  let totalActual = 0;
  const uniqueSpNames = new Map<string, string>();

  for (const key of uniqueKeys) {
    const sepIdx = key.indexOf('::');
    if (sepIdx <= 0) continue;
    const spId = key.slice(0, sepIdx);
    const monthKey = key.slice(sepIdx + 2);
    const row = rowById.get(spId);
    if (!row) continue;
    const cell = row.cellsByMonth[monthKey];
    if (!cell || !cell.hasValue) continue;
    selectedCellCount += 1;
    totalSp += cell.spAmount;
    totalActual += cell.actualAmount;
    if (!uniqueSpNames.has(spId)) {
      uniqueSpNames.set(spId, row.sp.activityName);
    }
  }

  const totalRemain = totalSp - totalActual;
  return {
    selectedCellCount,
    uniqueSpCount: uniqueSpNames.size,
    spLabels: Array.from(uniqueSpNames.values()),
    totalSp,
    totalActual,
    totalRemain,
    isOverSp: totalActual > totalSp,
  };
}

export type QuarterKey = 'Q1' | 'Q2' | 'Q3' | 'Q4';

export interface CategoryQuarterBucket {
  quarter: QuarterKey;
  approvedAmount: number;
  spAmount: number;
  actualAmount: number;
  utilizationPct: number;
  spPct: number;
  sourceCount: number;
  hasData: boolean;
}

export interface CategoryQuarterUtilizationRow {
  category: string;
  quarters: Record<QuarterKey, CategoryQuarterBucket>;
  totalApproved: number;
  totalSp: number;
  totalActual: number;
  totalUtilizationPct: number;
  totalSourceCount: number;
}

/**
 * Computes budget utilization per category broken down across Q1, Q2, Q3, and Q4
 * so the dashboard can render per-quarter progress bars for every budget category.
 */
export function buildCategoryQuarterUtilization(
  sources: BudgetSource[],
  entries: BudgetEntry[],
  quotations: QuotationItem[],
  fiscalYear: number
): CategoryQuarterUtilizationRow[] {
  const rollups = buildSourceBudgetRollups(sources, entries, quotations, fiscalYear);
  const categoryMap = new Map<string, Record<QuarterKey, CategoryQuarterBucket>>();

  const makeEmptyQuarters = (): Record<QuarterKey, CategoryQuarterBucket> => ({
    Q1: { quarter: 'Q1', approvedAmount: 0, spAmount: 0, actualAmount: 0, utilizationPct: 0, spPct: 0, sourceCount: 0, hasData: false },
    Q2: { quarter: 'Q2', approvedAmount: 0, spAmount: 0, actualAmount: 0, utilizationPct: 0, spPct: 0, sourceCount: 0, hasData: false },
    Q3: { quarter: 'Q3', approvedAmount: 0, spAmount: 0, actualAmount: 0, utilizationPct: 0, spPct: 0, sourceCount: 0, hasData: false },
    Q4: { quarter: 'Q4', approvedAmount: 0, spAmount: 0, actualAmount: 0, utilizationPct: 0, spPct: 0, sourceCount: 0, hasData: false },
  });

  for (const r of rollups) {
    const label = normalizeSourceCategory(r.source.sourceCategory) || 'Umum';
    const qKey = `Q${r.source.quarter}` as QuarterKey;
    const buckets = categoryMap.get(label) ?? makeEmptyQuarters();
    const bucket = buckets[qKey];
    bucket.approvedAmount += r.source.currentAmount;
    bucket.spAmount += r.spAllocated;
    bucket.actualAmount += r.actualUsed;
    bucket.sourceCount += 1;
    bucket.hasData = true;
    categoryMap.set(label, buckets);
  }

  const rows: CategoryQuarterUtilizationRow[] = [];
  for (const [category, quarters] of categoryMap.entries()) {
    let totalApproved = 0;
    let totalSp = 0;
    let totalActual = 0;
    let totalSourceCount = 0;

    for (const qKey of ['Q1', 'Q2', 'Q3', 'Q4'] as const) {
      const b = quarters[qKey];
      b.utilizationPct =
        b.approvedAmount > 0
          ? (b.actualAmount / b.approvedAmount) * 100
          : b.spAmount > 0
            ? (b.actualAmount / b.spAmount) * 100
            : 0;
      b.spPct = b.approvedAmount > 0 ? (b.spAmount / b.approvedAmount) * 100 : 0;
      b.hasData = b.sourceCount > 0 || b.approvedAmount > 0 || b.spAmount > 0 || b.actualAmount > 0;
      totalApproved += b.approvedAmount;
      totalSp += b.spAmount;
      totalActual += b.actualAmount;
      totalSourceCount += b.sourceCount;
    }

    const totalUtilizationPct =
      totalApproved > 0
        ? (totalActual / totalApproved) * 100
        : totalSp > 0
          ? (totalActual / totalSp) * 100
          : 0;

    rows.push({
      category,
      quarters,
      totalApproved,
      totalSp,
      totalActual,
      totalUtilizationPct,
      totalSourceCount,
    });
  }

  return rows.sort((a, b) => b.totalApproved - a.totalApproved || a.category.localeCompare(b.category, 'id-ID'));
}

export interface BphQuarterSummary {
  quarter: QuarterKey;
  quarterNum: 1 | 2 | 3 | 4;
  bphCount: number;
  itemCount: number;
  totalBasic: number;
  totalCogs: number;
  totalGrossUp: number;
  totalPph: number;
  totalPpn: number;
  totalCost: number;
}

export interface BphTaxBreakdownResult {
  periodLabel: string;
  quarterFilter: 'ALL' | QuarterKey;
  bphCount: number;
  itemCount: number;
  totalBasic: number;
  totalCogs: number;
  totalGrossUp: number;
  totalPph: number;
  totalPpn: number;
  totalCost: number;
  pphBreakdown: PphBreakdownRow[];
  byQuarter: Record<QuarterKey, BphQuarterSummary>;
}

/**
 * Aggregates BPH tax breakdown (PPh 5%, 2%, 2.5%, PPN 11%, Basic Price, COGS)
 * filtered by Yearly ('ALL') or a specific Panasonic Fiscal Quarter ('Q1'–'Q4'),
 * while also returning the full Q1–Q4 summary breakdown for the Fiscal Year.
 */
export function buildBphTaxBreakdown(
  entries: BudgetEntry[],
  bphItems: BphLineItem[],
  fiscalYear: number,
  quarterFilter: 'ALL' | QuarterKey = 'ALL'
): BphTaxBreakdownResult {
  const fyBphEntries = entries.filter(
    (e) => e.entryType === 'BPH' && e.fiscalYear === fiscalYear
  );

  const byQuarter: Record<QuarterKey, BphQuarterSummary> = {
    Q1: { quarter: 'Q1', quarterNum: 1, bphCount: 0, itemCount: 0, totalBasic: 0, totalCogs: 0, totalGrossUp: 0, totalPph: 0, totalPpn: 0, totalCost: 0 },
    Q2: { quarter: 'Q2', quarterNum: 2, bphCount: 0, itemCount: 0, totalBasic: 0, totalCogs: 0, totalGrossUp: 0, totalPph: 0, totalPpn: 0, totalCost: 0 },
    Q3: { quarter: 'Q3', quarterNum: 3, bphCount: 0, itemCount: 0, totalBasic: 0, totalCogs: 0, totalGrossUp: 0, totalPph: 0, totalPpn: 0, totalCost: 0 },
    Q4: { quarter: 'Q4', quarterNum: 4, bphCount: 0, itemCount: 0, totalBasic: 0, totalCogs: 0, totalGrossUp: 0, totalPph: 0, totalPpn: 0, totalCost: 0 },
  };

  const pphMap = new Map<BphPphRate, PphBreakdownRow>();
  for (const opt of PPH_OPTIONS) {
    pphMap.set(opt.rate, {
      rate: opt.rate,
      label: `PPh ${opt.label}`,
      description: opt.shortDesc,
      entryCount: 0,
      grossAmount: 0,
      pphAmount: 0,
      ppnAmount: 0,
      netAmount: 0,
    });
  }

  let bphCount = 0;
  let itemCount = 0;
  let totalBasic = 0;
  let totalCogs = 0;
  let totalGrossUp = 0;
  let totalPph = 0;
  let totalPpn = 0;

  for (const bph of fyBphEntries) {
    const { month } = parseIsoDate(bph.transactionDate);
    const qNum = getPanasonicQuarter(month);
    const qKey = `Q${qNum}` as QuarterKey;
    const effItems = getEffectiveBphItems(bph, bphItems);

    let entryBasic = 0;
    let entryCogs = 0;
    let entryGross = 0;
    let entryPph = 0;
    let entryPpn = 0;

    for (const item of effItems) {
      entryBasic += item.basicPrice;
      entryCogs += item.cogs;
      entryGross += item.grossUpPph;
      entryPph += item.pphAmount;
      entryPpn += item.ppnAmount;
    }

    const qBucket = byQuarter[qKey];
    qBucket.bphCount += 1;
    qBucket.itemCount += effItems.length;
    qBucket.totalBasic += entryBasic;
    qBucket.totalCogs += entryCogs;
    qBucket.totalGrossUp += entryGross;
    qBucket.totalPph += entryPph;
    qBucket.totalPpn += entryPpn;
    qBucket.totalCost += entryBasic + entryPph + entryPpn;

    if (quarterFilter === 'ALL' || quarterFilter === qKey) {
      bphCount += 1;
      itemCount += effItems.length;
      totalBasic += entryBasic;
      totalCogs += entryCogs;
      totalGrossUp += entryGross;
      totalPph += entryPph;
      totalPpn += entryPpn;

      for (const item of effItems) {
        const pphRow = pphMap.get(item.pphRate);
        if (pphRow) {
          pphRow.entryCount += 1;
          pphRow.netAmount += item.basicPrice;
          pphRow.pphAmount += item.pphAmount;
          pphRow.ppnAmount += item.ppnAmount;
          pphRow.grossAmount += item.grossUpPph;
        }
      }
    }
  }

  return {
    periodLabel: quarterFilter === 'ALL' ? `FY${fiscalYear} (Yearly)` : `${quarterFilter} FY${fiscalYear}`,
    quarterFilter,
    bphCount,
    itemCount,
    totalBasic,
    totalCogs,
    totalGrossUp,
    totalPph,
    totalPpn,
    totalCost: totalBasic + totalPph + totalPpn,
    pphBreakdown: Array.from(pphMap.values()),
    byQuarter,
  };
}




