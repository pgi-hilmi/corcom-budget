import ExcelJS from 'exceljs';
import {
  type BphLineItem,
  type BudgetEntry,
  type BudgetRevision,
  type BudgetSource,
  type FiscalYearSummary,
  type QuotationItem,
} from '../types/budget';
import {
  FISCAL_MONTH_ORDER,
  MONTH_NAMES_SHORT,
  getQuotationItemsForSp,
  normalizeSourceCategory,
  parseIsoDate,
  resolveSpEffectiveQuarter,
} from './budgetMath';

const COLORS = {
  navy: 'FF2B5B8C',
  indigo: 'FF4F4E8C',
  sage: 'FF1F6E5C',
  softBlue: 'FFEBF2F9',
  softIndigo: 'FFEFEFF9',
  softSage: 'FFEAF6F2',
  zebra: 'FFF8FAFC',
  border: 'FFDCE3EC',
  ink: 'FF172033',
  muted: 'FF475569',
};

const RP_FMT = '"Rp "#,##0;-"Rp "#,##0;"-"';

function colLetter(colIdx1Based: number): string {
  let n = colIdx1Based;
  let s = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function applyCellBorder(cell: ExcelJS.Cell, color = COLORS.border) {
  cell.border = {
    top: { style: 'thin', color: { argb: color } },
    bottom: { style: 'thin', color: { argb: color } },
    left: { style: 'thin', color: { argb: color } },
    right: { style: 'thin', color: { argb: color } },
  };
}

function styleBanner(sheet: ExcelJS.Worksheet, range: string, text: string, bgHex: string) {
  sheet.mergeCells(range);
  const startCell = range.split(':')[0];
  const cell = sheet.getCell(startCell);
  cell.value = text;
  cell.font = { name: 'Calibri', size: 13.5, bold: true, color: { argb: COLORS.ink } };
  cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgHex } };
  cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  const rowNum = Number(startCell.replace(/[^\d]/g, ''));
  sheet.getRow(rowNum).height = 30;
}

function styleHeader(row: ExcelJS.Row, bgHex: string) {
  row.height = 28;
  row.eachCell((cell) => {
    cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgHex } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    applyCellBorder(cell);
  });
}

function styleDataRow(row: ExcelJS.Row, isAlt: boolean) {
  row.height = 22;
  row.eachCell({ includeEmpty: true }, (cell) => {
    cell.font = { name: 'Calibri', size: 10.5, color: { argb: COLORS.ink } };
    if (isAlt) {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.zebra } };
    }
    applyCellBorder(cell);
  });
}

function styleTotalRow(row: ExcelJS.Row, bgHex: string) {
  row.height = 26;
  row.eachCell({ includeEmpty: true }, (cell) => {
    cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgHex } };
    applyCellBorder(cell, bgHex);
  });
}

/**
 * Builds the streamlined 3-sheet PGI Budget Report:
 * 1. Budget Source — Budget source yang naik beserta amount-nya
 * 2. SP dari Budget Source — Daftar SP yang naik dari masing-masing Budget Source beserta amount-nya
 * 3. Aktual SP — List activity aktual memanjang ke bawah, bulan (Apr–Mar FY) & amount memanjang ke kanan,
 *                lengkap dengan Category Source Budget dan keterangan Activity (SP)
 */
export async function buildExecutiveReportWorkbook(params: {
  summary: FiscalYearSummary;
  budgetSources?: BudgetSource[];
  entries: BudgetEntry[];
  bphItems?: BphLineItem[];
  quotations: QuotationItem[];
  revisions: BudgetRevision[];
}): Promise<ExcelJS.Workbook> {
  const { summary, budgetSources = [], entries, quotations } = params;
  const fy = summary.fiscalYear;

  const fySources = budgetSources
    .filter((s) => s.fiscalYear === fy)
    .sort(
      (a, b) =>
        a.quarter - b.quarter ||
        normalizeSourceCategory(a.sourceCategory).localeCompare(
          normalizeSourceCategory(b.sourceCategory),
          'id-ID'
        ) ||
        a.activityName.localeCompare(b.activityName, 'id-ID')
    );

  const sourceById = new Map(fySources.map((s) => [s.id, s]));

  const fySps = entries
    .filter((e) => e.entryType === 'STANDARD' && e.fiscalYear === fy)
    .sort((a, b) => {
      const srcA = a.budgetSourceId ? sourceById.get(a.budgetSourceId) : undefined;
      const srcB = b.budgetSourceId ? sourceById.get(b.budgetSourceId) : undefined;
      const qA = srcA?.quarter ?? resolveSpEffectiveQuarter(a).quarter;
      const qB = srcB?.quarter ?? resolveSpEffectiveQuarter(b).quarter;
      if (qA !== qB) return qA - qB;
      const catA = normalizeSourceCategory(srcA?.sourceCategory ?? a.sourceCategory);
      const catB = normalizeSourceCategory(srcB?.sourceCategory ?? b.sourceCategory);
      const catCmp = catA.localeCompare(catB, 'id-ID');
      if (catCmp !== 0) return catCmp;
      const srcNameA = srcA?.activityName ?? 'ZZZ';
      const srcNameB = srcB?.activityName ?? 'ZZZ';
      const srcCmp = srcNameA.localeCompare(srcNameB, 'id-ID');
      if (srcCmp !== 0) return srcCmp;
      return a.transactionDate.localeCompare(b.transactionDate);
    });

  const wb = new ExcelJS.Workbook();
  wb.creator = 'PGI Budget Monitor';

  /* ==================== SHEET 1: Budget Source ==================== */
  const s1 = wb.addWorksheet('Budget Source', {
    views: [{ state: 'frozen', ySplit: 4 }],
  });
  styleBanner(s1, 'A1:F1', `BUDGET SOURCE YANG NAIK — PANASONIC FY${fy}`, COLORS.softSage);
  s1.mergeCells('A2:F2');
  s1.getCell('A2').value = `Periode Fiskal: April ${fy} – Maret ${fy + 1} (Q1: Apr–Jun · Q2: Jul–Sep · Q3: Okt–Des · Q4: Jan–Mar)`;
  s1.getRow(2).font = { name: 'Calibri', size: 10, italic: true, color: { argb: COLORS.muted } };
  s1.getRow(2).height = 20;
  s1.addRow([]);

  const s1Hdr = s1.addRow([
    'No',
    'Quarter',
    'Category Source Budget',
    'Kode Source',
    'Nama Budget Source',
    'Amount (Rp)',
  ]);
  styleHeader(s1Hdr, COLORS.sage);

  const s1StartRow = 5;
  fySources.forEach((src, idx) => {
    const r = s1.addRow([
      idx + 1,
      `Q${src.quarter}`,
      normalizeSourceCategory(src.sourceCategory) || 'Umum',
      src.code,
      src.activityName,
      src.currentAmount,
    ]);
    styleDataRow(r, idx % 2 === 1);
    r.getCell(1).alignment = { vertical: 'middle', horizontal: 'center' };
    r.getCell(2).alignment = { vertical: 'middle', horizontal: 'center' };
    r.getCell(3).alignment = { vertical: 'middle', horizontal: 'left' };
    r.getCell(4).alignment = { vertical: 'middle', horizontal: 'center' };
    r.getCell(5).alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
    r.getCell(6).numFmt = RP_FMT;
    r.getCell(6).alignment = { vertical: 'middle', horizontal: 'right' };
  });

  const s1TotalAmount = fySources.reduce((sum, s) => sum + s.currentAmount, 0);
  const s1LastRow = s1StartRow + fySources.length - 1;
  const s1Tot = s1.addRow([
    '',
    '',
    '',
    '',
    `TOTAL BUDGET SOURCE (${fySources.length})`,
    fySources.length > 0
      ? { formula: `SUM(F${s1StartRow}:F${s1LastRow})`, result: s1TotalAmount }
      : 0,
  ]);
  styleTotalRow(s1Tot, COLORS.sage);
  s1Tot.getCell(5).alignment = { vertical: 'middle', horizontal: 'right' };
  s1Tot.getCell(6).numFmt = RP_FMT;
  s1Tot.getCell(6).alignment = { vertical: 'middle', horizontal: 'right' };

  if (fySources.length > 0) {
    s1.autoFilter = { from: 'A4', to: `F${s1LastRow}` };
  }
  s1.columns = [
    { width: 6 },
    { width: 11 },
    { width: 24 },
    { width: 17 },
    { width: 38 },
    { width: 20 },
  ];

  /* ==================== SHEET 2: SP dari Budget Source ==================== */
  const s2 = wb.addWorksheet('SP dari Budget Source', {
    views: [{ state: 'frozen', ySplit: 4 }],
  });
  styleBanner(s2, 'A1:G1', `DAFTAR SP DARI BUDGET SOURCE — PANASONIC FY${fy}`, COLORS.softBlue);
  s2.mergeCells('A2:G2');
  s2.getCell('A2').value = `Periode Fiskal: April ${fy} – Maret ${fy + 1} · Dikelompokkan per Budget Source`;
  s2.getRow(2).font = { name: 'Calibri', size: 10, italic: true, color: { argb: COLORS.muted } };
  s2.getRow(2).height = 20;
  s2.addRow([]);

  const s2Hdr = s2.addRow([
    'No',
    'Quarter',
    'Category Source Budget',
    'Budget Source',
    'No. SP',
    'Nama Activity (SP)',
    'Amount SP (Rp)',
  ]);
  styleHeader(s2Hdr, COLORS.navy);

  const s2StartRow = 5;
  fySps.forEach((sp, idx) => {
    const src = sp.budgetSourceId ? sourceById.get(sp.budgetSourceId) : undefined;
    const cat = normalizeSourceCategory(src?.sourceCategory ?? sp.sourceCategory) || 'Umum';
    const qLabel = resolveSpEffectiveQuarter(sp).quarterLabel;
    const r = s2.addRow([
      idx + 1,
      qLabel,
      cat,
      src?.activityName ?? '—',
      sp.spNumber,
      sp.activityName,
      sp.spAmount,
    ]);
    styleDataRow(r, idx % 2 === 1);
    r.getCell(1).alignment = { vertical: 'middle', horizontal: 'center' };
    r.getCell(2).alignment = { vertical: 'middle', horizontal: 'center' };
    r.getCell(3).alignment = { vertical: 'middle', horizontal: 'left' };
    r.getCell(4).alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
    r.getCell(5).alignment = { vertical: 'middle', horizontal: 'center' };
    r.getCell(6).alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
    r.getCell(7).numFmt = RP_FMT;
    r.getCell(7).alignment = { vertical: 'middle', horizontal: 'right' };
  });

  const s2TotalAmount = fySps.reduce((sum, sp) => sum + sp.spAmount, 0);
  const s2LastRow = s2StartRow + fySps.length - 1;
  const s2Tot = s2.addRow([
    '',
    '',
    '',
    '',
    '',
    `TOTAL SP (${fySps.length} SP)`,
    fySps.length > 0
      ? { formula: `SUM(G${s2StartRow}:G${s2LastRow})`, result: s2TotalAmount }
      : 0,
  ]);
  styleTotalRow(s2Tot, COLORS.navy);
  s2Tot.getCell(6).alignment = { vertical: 'middle', horizontal: 'right' };
  s2Tot.getCell(7).numFmt = RP_FMT;
  s2Tot.getCell(7).alignment = { vertical: 'middle', horizontal: 'right' };

  if (fySps.length > 0) {
    s2.autoFilter = { from: 'A4', to: `G${s2LastRow}` };
  }
  s2.columns = [
    { width: 6 },
    { width: 11 },
    { width: 24 },
    { width: 32 },
    { width: 18 },
    { width: 38 },
    { width: 20 },
  ];

  /* ==================== SHEET 3: Aktual SP (Matrix Bulanan Horizontal) ==================== */
  const s3 = wb.addWorksheet('Aktual SP', {
    views: [{ state: 'frozen', xSplit: 5, ySplit: 4 }],
  });
  // Columns: A=No, B=Category Source Budget, C=Budget Source, D=Activity (SP), E=Nama Activity (Aktual), F..Q=12 Months (Apr..Mar), R=Total (Rp)
  styleBanner(
    s3,
    'A1:R1',
    `AKTUAL SP PER BULAN — PANASONIC FY${fy} (APR ${fy} – MAR ${fy + 1})`,
    COLORS.softIndigo
  );
  s3.mergeCells('A2:R2');
  s3.getCell('A2').value =
    'Daftar activity aktual memanjang ke bawah · Bulan & nominal memanjang ke kanan · Dilengkapi keterangan Activity (SP) & Category Source Budget';
  s3.getRow(2).font = { name: 'Calibri', size: 10, italic: true, color: { argb: COLORS.muted } };
  s3.getRow(2).height = 20;

  // Row 3: Quarter grouping super-headers above the 12 fiscal month columns
  const qGroupRow = s3.getRow(3);
  qGroupRow.height = 21;
  s3.mergeCells('A3:E3');
  s3.getCell('A3').value = 'INFORMASI ACTIVITY & SOURCE BUDGET';
  s3.getCell('A3').alignment = { vertical: 'middle', horizontal: 'center' };
  s3.getCell('A3').font = { name: 'Calibri', size: 10, bold: true, color: { argb: COLORS.muted } };
  s3.getCell('A3').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.zebra } };

  const quarterGroups: Array<{ range: string; label: string; bg: string }> = [
    { range: 'F3:H3', label: `Q1 (Apr–Jun ${fy})`, bg: COLORS.softBlue },
    { range: 'I3:K3', label: `Q2 (Jul–Sep ${fy})`, bg: COLORS.softIndigo },
    { range: 'L3:N3', label: `Q3 (Okt–Des ${fy})`, bg: COLORS.softSage },
    { range: 'O3:Q3', label: `Q4 (Jan–Mar ${fy + 1})`, bg: COLORS.softBlue },
  ];
  for (const grp of quarterGroups) {
    s3.mergeCells(grp.range);
    const first = grp.range.split(':')[0];
    const cell = s3.getCell(first);
    cell.value = grp.label;
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: COLORS.ink } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: grp.bg } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
  }
  s3.getCell('R3').value = `FY${fy}`;
  s3.getCell('R3').font = { name: 'Calibri', size: 10, bold: true, color: { argb: COLORS.indigo } };
  s3.getCell('R3').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.softIndigo } };
  s3.getCell('R3').alignment = { vertical: 'middle', horizontal: 'center' };
  for (let c = 1; c <= 18; c++) {
    applyCellBorder(qGroupRow.getCell(c));
  }

  // Row 4: Column headers
  const monthHeaders = FISCAL_MONTH_ORDER.map((calMonth) => {
    const calYear = calMonth >= 4 ? fy : fy + 1;
    const shortYr = String(calYear).slice(-2);
    return `${MONTH_NAMES_SHORT[calMonth - 1]} ${shortYr}`;
  });
  const s3Hdr = s3.addRow([
    'No',
    'Category Source Budget',
    'Budget Source',
    'Activity (SP)',
    'Nama Activity (Aktual)',
    ...monthHeaders,
    'Total (Rp)',
  ]);
  styleHeader(s3Hdr, COLORS.indigo);

  interface ActualMatrixRow {
    category: string;
    sourceName: string;
    spActivityLabel: string;
    actualActivityName: string;
    sortDate: string;
    monthIdx: number; // 0..11 in FISCAL_MONTH_ORDER
    amount: number;
  }

  const matrixRows: ActualMatrixRow[] = [];

  for (const sp of fySps) {
    const src = sp.budgetSourceId ? sourceById.get(sp.budgetSourceId) : undefined;
    const category = normalizeSourceCategory(src?.sourceCategory ?? sp.sourceCategory) || 'Umum';
    const sourceName = src?.activityName ?? '—';
    const spActivityLabel = sp.spNumber ? `${sp.activityName} (${sp.spNumber})` : sp.activityName;
    const childItems = getQuotationItemsForSp(sp.id, quotations);

    if (childItems.length > 0) {
      for (const item of childItems) {
        if (item.amount <= 0) continue;
        const { month } = parseIsoDate(item.transactionDate || sp.transactionDate);
        const mIdx = FISCAL_MONTH_ORDER.indexOf(month as (typeof FISCAL_MONTH_ORDER)[number]);
        matrixRows.push({
          category,
          sourceName,
          spActivityLabel,
          actualActivityName: item.activityName,
          sortDate: item.transactionDate || sp.transactionDate,
          monthIdx: mIdx >= 0 ? mIdx : 0,
          amount: item.amount,
        });
      }
    } else if (sp.eApprovalAmount > 0) {
      const { month } = parseIsoDate(sp.transactionDate);
      const mIdx = FISCAL_MONTH_ORDER.indexOf(month as (typeof FISCAL_MONTH_ORDER)[number]);
      matrixRows.push({
        category,
        sourceName,
        spActivityLabel,
        actualActivityName: sp.activityName,
        sortDate: sp.transactionDate,
        monthIdx: mIdx >= 0 ? mIdx : 0,
        amount: sp.eApprovalAmount,
      });
    }
  }

  matrixRows.sort(
    (a, b) =>
      a.category.localeCompare(b.category, 'id-ID') ||
      a.sourceName.localeCompare(b.sourceName, 'id-ID') ||
      a.spActivityLabel.localeCompare(b.spActivityLabel, 'id-ID') ||
      a.sortDate.localeCompare(b.sortDate) ||
      a.actualActivityName.localeCompare(b.actualActivityName, 'id-ID')
  );

  const s3StartRow = 5;
  const monthTotals = new Array<number>(12).fill(0);

  matrixRows.forEach((item, idx) => {
    const rowNum = s3StartRow + idx;
    const monthCells: Array<number | null> = new Array(12).fill(null);
    monthCells[item.monthIdx] = item.amount;
    monthTotals[item.monthIdx] += item.amount;

    const r = s3.addRow([
      idx + 1,
      item.category,
      item.sourceName,
      item.spActivityLabel,
      item.actualActivityName,
      ...monthCells,
      { formula: `SUM(F${rowNum}:Q${rowNum})`, result: item.amount },
    ]);
    styleDataRow(r, idx % 2 === 1);
    r.getCell(1).alignment = { vertical: 'middle', horizontal: 'center' };
    r.getCell(2).alignment = { vertical: 'middle', horizontal: 'left' };
    r.getCell(3).alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
    r.getCell(4).alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
    r.getCell(5).alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
    for (let c = 6; c <= 18; c++) {
      r.getCell(c).numFmt = RP_FMT;
      r.getCell(c).alignment = { vertical: 'middle', horizontal: 'right' };
    }
    r.getCell(18).font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: COLORS.indigo } };
  });

  const s3LastRow = s3StartRow + matrixRows.length - 1;
  const grandActualTotal = monthTotals.reduce((a, b) => a + b, 0);

  const monthTotalCells = monthTotals.map((val, mIdx) => {
    const col = colLetter(6 + mIdx);
    return matrixRows.length > 0
      ? { formula: `SUM(${col}${s3StartRow}:${col}${s3LastRow})`, result: val }
      : 0;
  });

  const s3Tot = s3.addRow([
    '',
    '',
    '',
    '',
    `TOTAL AKTUAL SP (${matrixRows.length} Activity)`,
    ...monthTotalCells,
    matrixRows.length > 0
      ? { formula: `SUM(R${s3StartRow}:R${s3LastRow})`, result: grandActualTotal }
      : 0,
  ]);
  styleTotalRow(s3Tot, COLORS.indigo);
  s3Tot.getCell(5).alignment = { vertical: 'middle', horizontal: 'right' };
  for (let c = 6; c <= 18; c++) {
    s3Tot.getCell(c).numFmt = RP_FMT;
    s3Tot.getCell(c).alignment = { vertical: 'middle', horizontal: 'right' };
  }

  if (matrixRows.length > 0) {
    s3.autoFilter = { from: 'A4', to: `R${s3LastRow}` };
  }
  s3.columns = [
    { width: 6 }, // A: No
    { width: 22 }, // B: Category Source Budget
    { width: 28 }, // C: Budget Source
    { width: 34 }, // D: Activity (SP)
    { width: 38 }, // E: Nama Activity (Aktual)
    ...Array.from({ length: 12 }, () => ({ width: 15 })), // F..Q: 12 months
    { width: 18 }, // R: Total
  ];

  return wb;
}

export async function exportBudgetExcel(params: {
  summary: FiscalYearSummary;
  budgetSources?: BudgetSource[];
  entries: BudgetEntry[];
  bphItems?: BphLineItem[];
  quotations: QuotationItem[];
  revisions: BudgetRevision[];
}): Promise<string> {
  const wb = await buildExecutiveReportWorkbook(params);
  const filename = `Laporan-Summary-PGI-FY${params.summary.fiscalYear}.xlsx`;
  const buffer = await wb.xlsx.writeBuffer();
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
  return filename;
}
