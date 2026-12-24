import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyBudgetRevision,
  applyBudgetSourceAdjustment,
  applyQuotationRevision,
  buildBphLineItemFromInput,
  buildBphTaxBreakdown,
  buildBudgetEntryFromInput,
  buildBudgetSourceFromInput,
  buildCategoryQuarterUtilization,
  buildCombinedActivityRows,
  buildFiscalYearSummary,
  buildMonthlySourceMatrix,
  buildMonthlySpMatrix,
  buildQuotationItemFromInput,
  buildSourceBudgetRollups,
  buildSourceCategorySummary,
  calculateBphGrossAmount,
  calculateBphTaxBreakdown,
  calculatePphAmount,
  calculatePphExact,
  detectQuarterFromTitle,
  getEffectiveBphItems,
  getPanasonicFiscalYear,
  getPanasonicQuarter,
  getPphCategoryName,
  getSelectableKeysForSourceMonth,
  getSelectableKeysForSourceRow,
  getSpActualAmount,
  getSpTopUpHistorySummary,
  getTimelineBarMetrics,
  makeMatrixCellKey,
  normalizeSourceCategory,
  parseFlexibleDateOrMonth,
  resolveSpEffectiveQuarter,
  summarizeSelectedMatrixCells,
  syncParentBphTotalsFromItems,
} from './budgetMath';
import {
  BPH_UPLOAD_HEADERS,
  UNIFIED_SHEET_NAMES,
  analyzeUploadImpact,
  buildRoundTripBphWorkbook,
  buildRoundTripQuotationWorkbook,
  buildRoundTripSourceWorkbook,
  buildRoundTripSpWorkbook,
  buildUnifiedDataWorkbook,
  parseExcelUploadFile,
  parseRawUploadMatrix,
  parseUnifiedExcelWorkbook,
} from './excelUpload';
import { buildExecutiveReportWorkbook } from './exportExcel';
import { createSeedData } from './seedData';

test('Panasonic fiscal year starts in April (Q1 = Apr–Jun)', () => {
  assert.equal(getPanasonicFiscalYear('2026-04-01'), 2026);
  assert.equal(getPanasonicFiscalYear('2027-01-15'), 2026);
  assert.equal(getPanasonicFiscalYear('2027-03-31'), 2026);
  assert.equal(getPanasonicFiscalYear('2027-04-01'), 2027);
  assert.equal(getPanasonicQuarter(4), 1);
  assert.equal(getPanasonicQuarter(6), 1);
  assert.equal(getPanasonicQuarter(7), 2);
  assert.equal(getPanasonicQuarter(10), 3);
  assert.equal(getPanasonicQuarter(1), 4);
});

test('Auto-detect Quarter from SP title overrides creation date with clear note (Req M)', () => {
  assert.equal(detectQuarterFromTitle('Media Coverage Q3 Nasional'), 3);
  assert.equal(detectQuarterFromTitle('Campaign q1 Launch'), 1);
  assert.equal(detectQuarterFromTitle('Kid Witness News'), null);

  const moved = resolveSpEffectiveQuarter({
    activityName: 'Media Coverage Q3 Nasional',
    transactionDate: '2026-09-25', // Sep is Q2 by calendar
  });
  assert.equal(moved.dateQuarter, 2);
  assert.equal(moved.quarter, 3);
  assert.equal(moved.quarterLabel, 'Q3');
  assert.equal(moved.wasMovedByTitle, true);
  assert.ok(moved.quarterNote.includes('Q2'));
  assert.ok(moved.quarterNote.includes('Q3'));

  const same = resolveSpEffectiveQuarter({
    activityName: 'Event Q2 Jakarta',
    transactionDate: '2026-08-10',
  });
  assert.equal(same.wasMovedByTitle, false);
  assert.equal(same.quarterNote, '');
});

test('BPH COGS, Basic Price, Gross Up PPh, PPh, and PPN 11% formulas match exactly (Req h)', () => {
  assert.equal(getPphCategoryName(5), 'PPh hadiah perorang');
  assert.equal(getPphCategoryName(2), 'PPh perusahaan');
  assert.equal(getPphCategoryName(2.5), 'PPh perorang');

  // 2% Perusahaan: Gross Up = basicPrice / 0.98, PPh = 2% * Gross Up, PPN = 11% * basicPrice
  const tax2 = calculateBphTaxBreakdown(1_000_000, 2);
  assert.equal(tax2.grossUpPph, 1_020_408);
  assert.equal(tax2.pphAmount, 20_408);
  assert.equal(tax2.ppnAmount, 110_000);
  assert.equal(tax2.totalCost, 1_000_000 + 20_408 + 110_000);

  // 2.5% Perorang
  const tax25 = calculateBphTaxBreakdown(1_000_000, 2.5);
  assert.equal(tax25.grossUpPph, 1_025_641);
  assert.equal(tax25.pphAmount, 25_641);
  assert.equal(tax25.ppnAmount, 110_000);

  // 5% Hadiah Perorang
  const tax5 = calculateBphTaxBreakdown(1_000_000, 5);
  assert.equal(tax5.grossUpPph, 1_052_632);
  assert.equal(tax5.pphAmount, 52_632);
  assert.equal(tax5.ppnAmount, 110_000);

  // Back-compat helpers
  const exact2 = calculatePphExact(1_000_000, 2);
  assert.ok(Math.abs(exact2 - 20_408.1632653) < 0.001);
  assert.equal(calculatePphAmount(1_000_000, 2), 20_408);
  assert.equal(calculateBphGrossAmount(1_000_000, 20_408, 110_000), 1_130_408);
});

test('Quotation perintilan inherits parent SP dates and period, and syncs QTN = PO = E-Approval', () => {
  const sp = buildBudgetEntryFromInput(
    'sp-kwn',
    'u1',
    {
      entryType: 'STANDARD',
      activityName: 'Kid Witness News',
      category: 'SP',
      vendor: 'Multi Vendor',
      transactionDate: '2026-04-01',
      budgetPeriodStart: '2026-04-01',
      budgetPeriodEnd: '2026-11-30',
      spNumber: 'SP-KWN-01',
      spAmount: 110_000_000,
      quotationNumber: '',
      poNumber: '',
      eApprovalNumber: '',
      actualAmount: 0,
      pphRate: 5,
      status: 'DRAFT',
      notes: '',
    },
    '2026-04-01T00:00:00.000Z'
  );

  // Top Up SP +10jt -> 120jt
  const { updatedEntry: spTopUp, revision: spRev } = applyBudgetRevision(
    sp,
    'rev-sp-1',
    {
      activityName: sp.activityName,
      category: 'SP',
      vendor: 'Multi Vendor',
      transactionDate: sp.transactionDate,
      budgetPeriodStart: sp.budgetPeriodStart,
      budgetPeriodEnd: sp.budgetPeriodEnd,
      spNumber: sp.spNumber,
      spAmount: 120_000_000,
      quotationNumber: '',
      poNumber: '',
      eApprovalNumber: '',
      actualAmount: 0,
      pphRate: 5,
      status: 'DRAFT',
      notes: '',
      reason: 'Tambahan kuota sekolah',
      changedBy: 'Tim PGI',
    },
    '2026-04-05T00:00:00.000Z'
  );

  const topUpSummary = getSpTopUpHistorySummary(spTopUp.id, spTopUp.spAmount, [spRev]);
  assert.equal(topUpSummary.previousSpAmount, 110_000_000);
  assert.equal(topUpSummary.lastDelta, 10_000_000);
  assert.equal(topUpSummary.finalSpAmount, 120_000_000);
  assert.equal(topUpSummary.adjustmentCount, 1);

  const q1 = buildQuotationItemFromInput(
    'q1',
    'u1',
    spTopUp,
    {
      spId: spTopUp.id,
      activityName: 'Modul Sekolah',
      vendor: 'PT Edukasi',
      transactionDate: spTopUp.transactionDate,
      budgetPeriodStart: spTopUp.budgetPeriodStart,
      budgetPeriodEnd: spTopUp.budgetPeriodEnd,
      quotationNumber: 'QTN-1',
      poNumber: 'PO-1',
      eApprovalNumber: 'EA-1',
      amount: 28_000_000,
      status: 'PAID',
      notes: '',
    },
    '2026-04-15T00:00:00.000Z'
  );

  assert.equal(q1.transactionDate, spTopUp.transactionDate);
  assert.equal(q1.budgetPeriodStart, spTopUp.budgetPeriodStart);
  assert.equal(q1.budgetPeriodEnd, spTopUp.budgetPeriodEnd);
  assert.equal(getSpActualAmount(spTopUp, [q1]), 28_000_000);

  const { updatedItem, updatedParentSp, revision } = applyQuotationRevision(
    q1,
    spTopUp,
    [q1],
    'rev-1',
    {
      activityName: 'Modul Sekolah Revisi',
      vendor: 'PT Edukasi Nusantara',
      transactionDate: spTopUp.transactionDate,
      budgetPeriodStart: spTopUp.budgetPeriodStart,
      budgetPeriodEnd: spTopUp.budgetPeriodEnd,
      quotationNumber: 'QTN-1',
      poNumber: 'PO-1',
      eApprovalNumber: 'EA-1',
      amount: 35_000_000,
      status: 'E_APPROVAL',
      notes: '',
      reason: 'Tambahan cetak modul',
      changedBy: 'Tim PGI',
    },
    '2026-04-20T00:00:00.000Z'
  );

  assert.equal(updatedItem.amount, 35_000_000);
  assert.equal(updatedParentSp.quotationAmount, 35_000_000);
  assert.equal(updatedParentSp.poAmount, 35_000_000);
  assert.equal(updatedParentSp.eApprovalAmount, 35_000_000);
  assert.equal(revision.targetType, 'QUOTATION');
  assert.equal(revision.oldActualAmount, 28_000_000);
  assert.equal(revision.newActualAmount, 35_000_000);
});

test('Total summary includes BPH, tracks PPN/GrossUp/warnings, and honors Q-title override', () => {
  const { budgets, quotations } = createSeedData('u1');
  const summary = buildFiscalYearSummary(budgets, quotations, 2026);

  assert.ok(summary.totalSpBudget > 0);
  assert.ok(summary.totalActual > 0);
  assert.ok(summary.totalBphActual > 0);
  assert.ok(summary.totalBphPpn > 0);
  assert.ok(summary.totalBphGrossUpPph >= summary.totalBphActual);
  assert.equal(summary.totalUsage, summary.totalActual + summary.totalBphActual);
  assert.ok(summary.quarterMovedCount >= 1);

  const q3 = summary.quarters.find((q) => q.quarterLabel === 'Q3');
  assert.ok(q3 && q3.movedByTitleCount >= 1, 'Media Coverage Q3 should route to Q3');

  assert.equal(summary.pphBreakdown.length, 3);
  assert.equal(summary.pphBreakdown[0].description, 'PPh hadiah perorang');
  assert.equal(summary.pphBreakdown[1].description, 'PPh perusahaan');
  assert.equal(summary.pphBreakdown[2].description, 'PPh perorang');
});

test('4-file Excel round-trip (Source Budget, SP, Aktual, 10-col BPH) produces zero phantom changes untouched', async () => {
  const { budgetSources, budgets, quotations } = createSeedData('u1');
  const bphEntries = budgets.filter((b) => b.entryType === 'BPH');

  // 0. Budget Approval (Source Budget) round-trip
  const srcWb = await buildRoundTripSourceWorkbook({
    fiscalYear: 2026,
    existingSources: budgetSources,
  });
  const srcBuffer = (await srcWb.xlsx.writeBuffer()) as ArrayBuffer;
  const srcParsed = await parseExcelUploadFile({
    buffer: srcBuffer,
    mode: 'SOURCE',
    existingSources: budgetSources,
    existingSpEntries: budgets,
    existingQuotations: quotations,
    existingBphEntries: bphEntries,
    fiscalYear: 2026,
  });
  assert.ok(srcParsed.rows.length > 0);
  assert.equal(
    srcParsed.rows.filter((r) => r.action !== 'UNCHANGED').length,
    0,
    'Re-uploading untouched Budget Approval must produce 0 changes'
  );

  // 1. SP round-trip (+ verify Sheet 2 Daftar Source Budget exists)
  const spWb = await buildRoundTripSpWorkbook({
    fiscalYear: 2026,
    existingSources: budgetSources,
    existingSpEntries: budgets,
  });
  assert.ok(
    spWb.worksheets.some((ws) => ws.name.includes('Daftar Source Budget')),
    'File SP must include Daftar Source Budget reference sheet'
  );
  const spBuffer = (await spWb.xlsx.writeBuffer()) as ArrayBuffer;
  const spParsed = await parseExcelUploadFile({
    buffer: spBuffer,
    mode: 'SP',
    existingSources: budgetSources,
    existingSpEntries: budgets,
    existingQuotations: quotations,
    existingBphEntries: bphEntries,
    fiscalYear: 2026,
  });
  assert.ok(spParsed.rows.length > 0);
  assert.equal(
    spParsed.rows.filter((r) => r.action !== 'UNCHANGED').length,
    0,
    'Re-uploading untouched Data SP must produce 0 changes'
  );

  // 2. Aktual round-trip (+ verify Sheet 2 Daftar SP Aktif exists)
  const qtnWb = await buildRoundTripQuotationWorkbook({
    fiscalYear: 2026,
    existingSpEntries: budgets,
    existingQuotations: quotations,
  });
  assert.ok(
    qtnWb.worksheets.some((ws) => ws.name.includes('Daftar SP')),
    'File Aktual must include Daftar SP Aktif reference sheet'
  );
  const qtnBuffer = (await qtnWb.xlsx.writeBuffer()) as ArrayBuffer;
  const qtnParsed = await parseExcelUploadFile({
    buffer: qtnBuffer,
    mode: 'QUOTATION',
    existingSources: budgetSources,
    existingSpEntries: budgets,
    existingQuotations: quotations,
    existingBphEntries: bphEntries,
    fiscalYear: 2026,
  });
  assert.ok(qtnParsed.rows.length > 0);
  assert.equal(
    qtnParsed.rows.filter((r) => r.action !== 'UNCHANGED').length,
    0,
    'Re-uploading untouched Data Aktual must produce 0 changes'
  );

  // 3. BPH round-trip (+ verify EXACTLY 10 input columns with NO computed tax columns)
  const bphWb = await buildRoundTripBphWorkbook({
    fiscalYear: 2026,
    existingBphEntries: bphEntries,
  });
  const bphSheet = bphWb.worksheets[0];
  const headerCells: string[] = [];
  bphSheet.getRow(4).eachCell((cell) => {
    headerCells.push(String(cell.value ?? '').trim());
  });
  assert.equal(
    headerCells.length,
    10,
    `File BPH upload/download must have exactly 10 columns, got ${headerCells.length}: ${headerCells.join(', ')}`
  );
  assert.deepEqual(headerCells, [...BPH_UPLOAD_HEADERS]);

  const bphBuffer = (await bphWb.xlsx.writeBuffer()) as ArrayBuffer;
  const bphParsed = await parseExcelUploadFile({
    buffer: bphBuffer,
    mode: 'BPH',
    existingSources: budgetSources,
    existingSpEntries: budgets,
    existingQuotations: quotations,
    existingBphEntries: bphEntries,
    fiscalYear: 2026,
  });
  assert.ok(bphParsed.rows.length > 0);
  assert.equal(
    bphParsed.rows.filter((r) => r.action !== 'UNCHANGED').length,
    0,
    'Re-uploading untouched 10-column Data BPH must produce 0 changes'
  );
});

test('Separate Top Up (+) / Top Down (−) columns and Aktual SP guard parse correctly (Req a, g, M)', () => {
  assert.equal(parseFlexibleDateOrMonth('Mei', 2026), '2026-05-15');
  assert.equal(parseFlexibleDateOrMonth('Januari', 2026), '2027-01-15');
  assert.equal(parseFlexibleDateOrMonth('2026-11-30', 2026), '2026-11-30');
  assert.equal(parseFlexibleDateOrMonth('30/11/2026', 2026), '2026-11-30');

  const { budgetSources, budgets, quotations } = createSeedData('u1');
  const firstSource = budgetSources[0];

  const spMatrix = parseRawUploadMatrix({
    mode: 'SP',
    headerRow: [
      'No',
      'Kode Source',
      'Nama Source Budget',
      'No SP',
      'Tanggal Pembuatan SP',
      'Nama Activity',
      'Budget Period Mulai',
      'Budget Period Sampai',
      'Nominal SP Awal',
      'Top Up (+)',
      'Top Down (-)',
      'SP Final',
      'Alasan Top Up / Top Down',
    ],
    dataRows: [
      {
        rowNumber: 5,
        values: [
          1,
          'SRC-SP-Q1-01',
          'Kid Witness News',
          'SP-2604-0001',
          '2026-04-01',
          'Kid Witness News',
          '2026-04-01',
          '2026-11-30',
          120_000_000,
          10_000_000,
          0,
          130_000_000,
          'Top up tambahan kamera',
        ],
      },
      {
        rowNumber: 6,
        values: [
          2,
          'SRC-BR-Q1-01',
          'Digital Campaign Inverter AC',
          'SP-2605-0024',
          '2026-05-04',
          'Digital Campaign Inverter AC',
          '2026-05-04',
          '2026-09-30',
          85_000_000,
          0,
          5_000_000,
          80_000_000,
          'Efisiensi media buy',
        ],
      },
      {
        rowNumber: 7,
        values: [
          3,
          firstSource.code,
          firstSource.activityName,
          'SP-2609-8888',
          '2026-09-20',
          'PR Gathering Q3',
          '2026-09-20',
          '2026-12-31',
          50_000_000,
          0,
          0,
          50_000_000,
          'Pengajuan baru',
        ],
      },
      {
        rowNumber: 8,
        values: [
          4,
          'SRC-TIDAK-ADA',
          'Source Tidak Terdaftar',
          'SP-2609-9999',
          '2026-09-20',
          'SP Tanpa Source',
          '2026-09-20',
          '2026-12-31',
          25_000_000,
          0,
          0,
          25_000_000,
          'Harus ditolak',
        ],
      },
    ],
    existingSources: budgetSources,
    existingSpEntries: budgets,
    existingQuotations: quotations,
    fiscalYear: 2026,
  });

  assert.equal(spMatrix.rows[0].action, 'UPDATE');
  assert.equal(spMatrix.rows[0].spTopUp, 10_000_000);
  assert.equal(spMatrix.rows[0].spTopDown, 0);
  assert.equal(spMatrix.rows[0].amount, 130_000_000);
  assert.equal(spMatrix.rows[1].action, 'UPDATE');
  assert.equal(spMatrix.rows[1].spTopDown, 5_000_000);
  assert.equal(spMatrix.rows[1].spAdjustment, -5_000_000);
  assert.equal(spMatrix.rows[2].action, 'CREATE');
  assert.equal(spMatrix.rows[2].matchedSourceId, firstSource.id);
  assert.ok(spMatrix.rows[2].quarterNote?.includes('Q3'));
  assert.equal(
    spMatrix.rows[3].action,
    'ERROR',
    'Creating new SP without an existing Source Budget must be rejected'
  );

  // File Aktual must reject rows with non-existent SP
  const qtnMatrix = parseRawUploadMatrix({
    mode: 'QUOTATION',
    headerRow: [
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
    ],
    dataRows: [
      {
        rowNumber: 5,
        values: [
          1,
          'SP-TIDAK-ADA',
          'Kosong',
          'QTN-ERR',
          '',
          '',
          'Gagal',
          'Vendor X',
          0,
          1_000_000,
          'Quotation',
          '',
        ],
      },
    ],
    existingSpEntries: budgets,
    existingQuotations: quotations,
    fiscalYear: 2026,
  });
  assert.equal(qtnMatrix.rows[0].action, 'ERROR');
});

test('Summary report workbook contains exactly 3 sheets: Budget Source, SP dari Budget Source, and Aktual SP (horizontal months matrix)', async () => {
  const { budgetSources, budgets, quotations, revisions } = createSeedData('u1');
  const summary = buildFiscalYearSummary(budgets, quotations, 2026);
  const wb = await buildExecutiveReportWorkbook({
    summary,
    budgetSources,
    entries: budgets,
    quotations,
    revisions,
  });

  const names = wb.worksheets.map((ws) => ws.name);
  assert.deepEqual(names, ['Budget Source', 'SP dari Budget Source', 'Aktual SP']);

  // Sheet 1: Budget Source yang naik & amount-nya
  const s1 = wb.getWorksheet('Budget Source')!;
  const s1Header = [
    s1.getRow(4).getCell(1).value,
    s1.getRow(4).getCell(2).value,
    s1.getRow(4).getCell(3).value,
    s1.getRow(4).getCell(4).value,
    s1.getRow(4).getCell(5).value,
    s1.getRow(4).getCell(6).value,
  ];
  assert.deepEqual(s1Header, [
    'No',
    'Quarter',
    'Category Source Budget',
    'Kode Source',
    'Nama Budget Source',
    'Amount (Rp)',
  ]);
  const s1TotalCell = s1.getRow(4 + budgetSources.length + 1).getCell(6).value as {
    formula?: string;
    result?: number;
  };
  assert.ok(s1TotalCell?.formula?.startsWith('SUM('));
  assert.equal(
    s1TotalCell.result,
    budgetSources.reduce((s, b) => s + b.currentAmount, 0)
  );

  // Sheet 2: SP yang naik dari Budget Source & amount-nya
  const s2 = wb.getWorksheet('SP dari Budget Source')!;
  const fySps = budgets.filter((b) => b.entryType === 'STANDARD' && b.fiscalYear === 2026);
  const s2Header = [
    s2.getRow(4).getCell(3).value,
    s2.getRow(4).getCell(4).value,
    s2.getRow(4).getCell(5).value,
    s2.getRow(4).getCell(6).value,
    s2.getRow(4).getCell(7).value,
  ];
  assert.deepEqual(s2Header, [
    'Category Source Budget',
    'Budget Source',
    'No. SP',
    'Nama Activity (SP)',
    'Amount SP (Rp)',
  ]);
  const s2TotalCell = s2.getRow(4 + fySps.length + 1).getCell(7).value as {
    formula?: string;
    result?: number;
  };
  assert.ok(s2TotalCell?.formula?.startsWith('SUM('));
  assert.equal(
    s2TotalCell.result,
    fySps.reduce((s, b) => s + b.spAmount, 0)
  );

  // Sheet 3: Aktual SP — activity panjang ke bawah, bulan & amount memanjang ke kanan, ada Activity (SP) & Category Source Budget
  const s3 = wb.getWorksheet('Aktual SP')!;
  assert.equal(s3.getRow(4).getCell(2).value, 'Category Source Budget');
  assert.equal(s3.getRow(4).getCell(3).value, 'Budget Source');
  assert.equal(s3.getRow(4).getCell(4).value, 'Activity (SP)');
  assert.equal(s3.getRow(4).getCell(5).value, 'Nama Activity (Aktual)');
  assert.equal(s3.getRow(4).getCell(6).value, 'Apr 26');
  assert.equal(s3.getRow(4).getCell(17).value, 'Mar 27');
  assert.equal(s3.getRow(4).getCell(18).value, 'Total (Rp)');

  let foundKwnWithCategoryAndMonth = false;
  s3.eachRow((row, rowNum) => {
    if (rowNum <= 4) return;
    const cat = String(row.getCell(2).value ?? '');
    const spAct = String(row.getCell(4).value ?? '');
    const actualAct = String(row.getCell(5).value ?? '');
    if (spAct.includes('Kid Witness News') && actualAct.includes('Produksi Modul')) {
      assert.equal(cat, 'CSR');
      // Must have an amount placed in one of the 12 horizontal month columns (F..Q)
      let monthSum = 0;
      for (let c = 6; c <= 17; c++) {
        const v = row.getCell(c).value;
        if (typeof v === 'number') monthSum += v;
      }
      assert.ok(monthSum > 0, 'Aktual activity row must place its amount in the corresponding month column');
      foundKwnWithCategoryAndMonth = true;
    }
  });
  assert.ok(
    foundKwnWithCategoryAndMonth,
    'Aktual SP sheet must list actual activities vertically with Category Source Budget, Activity (SP), and horizontal monthly amounts'
  );

  // Grand total in column R must match total actual SP in FY2026
  const s3TotalRow = s3.getRow(s3.rowCount);
  const grandTotalCell = s3TotalRow.getCell(18).value as { formula?: string; result?: number };
  assert.ok(grandTotalCell?.formula?.startsWith('SUM('));
  assert.equal(grandTotalCell.result, summary.totalActual);
});

test('Timeline bar metrics stay bounded', () => {
  const kwnBar = getTimelineBarMetrics('2026-04-01', '2026-11-30', 2026);
  assert.ok(kwnBar.leftPct >= 0 && kwnBar.leftPct < 5);
  assert.ok(kwnBar.widthPct > 60 && kwnBar.widthPct < 75);
});

test('BPH revision updates COGS, Basic Price, Gross Up PPh, and PPN 11% automatically', () => {
  const bph = buildBudgetEntryFromInput(
    'bph-1',
    'u1',
    {
      entryType: 'BPH',
      activityName: 'Sponsor Unit Blender',
      category: 'Sponsor Produk BPH',
      vendor: 'Andi',
      transactionDate: '2026-05-01',
      budgetPeriodStart: '2026-05-01',
      budgetPeriodEnd: '2026-05-01',
      spNumber: '',
      spAmount: 0,
      quotationNumber: '',
      poNumber: '',
      eApprovalNumber: 'EA-BPH-1',
      actualAmount: 10_000_000,
      cogs: 7_500_000,
      basicPrice: 10_000_000,
      pphRate: 5,
      recipientType: 'PRIBADI',
      recipientName: 'Andi',
      npwp: '09.123.456.7-012.000',
      ktp: '3174010101900001',
      address: 'Jakarta',
      productName: 'Blender MX-V300',
      qty: 5,
      status: 'E_APPROVAL',
      notes: '',
    },
    '2026-05-01T00:00:00.000Z'
  );
  assert.equal(bph.pphAmount, 526_316);
  assert.equal(bph.ppnAmount, 1_100_000);
  assert.equal(bph.grossUpPph, 10_526_316);
  assert.equal(bph.cogs, 7_500_000);

  const { updatedEntry } = applyBudgetRevision(
    bph,
    'rev-bph',
    {
      activityName: 'Sponsor Unit Blender Revisi',
      category: 'Sponsor Produk BPH',
      vendor: 'PT Andi Jaya',
      transactionDate: '2026-05-01',
      budgetPeriodStart: '2026-05-01',
      budgetPeriodEnd: '2026-05-01',
      spNumber: '',
      spAmount: 0,
      quotationNumber: '',
      poNumber: '',
      eApprovalNumber: 'EA-BPH-1',
      actualAmount: 20_000_000,
      cogs: 15_000_000,
      basicPrice: 20_000_000,
      pphRate: 2,
      recipientType: 'PERUSAHAAN_LEMBAGA',
      recipientName: 'PT Andi Jaya',
      npwp: '02.999.888.7-012.000',
      ktp: '',
      address: 'Jakarta Selatan',
      productName: 'Blender MX-V300',
      qty: 10,
      status: 'PAID',
      notes: '',
      reason: 'Ganti penerima badan usaha',
      changedBy: 'Tim PGI',
    },
    '2026-05-02T00:00:00.000Z'
  );
  assert.equal(updatedEntry.spAmount, 0);
  assert.equal(updatedEntry.pphRate, 2);
  assert.equal(updatedEntry.pphAmount, 408_163);
  assert.equal(updatedEntry.ppnAmount, 2_200_000);
  assert.equal(updatedEntry.grossUpPph, 20_408_163);
  assert.equal(updatedEntry.qty, 10);
});

test('Source Budget creation, paired Transfer Out/In, overdraft guard, rollups, and Combined Activity rows', () => {
  const { budgetSource: brandingSrc, initialMovement: m1 } = buildBudgetSourceFromInput({
    id: 'src-1',
    movementId: 'mov-1',
    ownerId: 'u1',
    input: {
      fiscalYear: 2026,
      quarter: 1,
      sourceCategory: 'BRANDING',
      activityName: 'Print Roll Banner & Iklan Radio Cabang',
      firstPlanAmount: 100_000_000,
      notes: 'Branding cabang',
    },
    existingSources: [],
    timestampIso: '2026-04-01T00:00:00.000Z',
    changedBy: 'Tim PGI',
  });

  const { budgetSource: sponsorSrc } = buildBudgetSourceFromInput({
    id: 'src-2',
    movementId: 'mov-2',
    ownerId: 'u1',
    input: {
      fiscalYear: 2026,
      quarter: 1,
      sourceCategory: 'SPONSORSHIP',
      activityName: 'Booth Pameran Nasional',
      firstPlanAmount: 200_000_000,
      notes: 'Sponsor booth',
    },
    existingSources: [brandingSrc],
    timestampIso: '2026-04-01T00:00:00.000Z',
    changedBy: 'Tim PGI',
  });

  assert.equal(brandingSrc.code, 'SRC-BR-Q1-01');
  assert.equal(sponsorSrc.code, 'SRC-SP-Q1-02');
  assert.equal(m1.movementType, 'INITIAL');
  assert.equal(m1.newAmount, 100_000_000);

  // Paired transfer 25jt from Branding -> Sponsorship
  const transfer = applyBudgetSourceAdjustment({
    current: brandingSrc,
    destinationSource: sponsorSrc,
    movementId: 'mov-out',
    destinationMovementId: 'mov-in',
    input: {
      movementType: 'TRANSFER_OUT',
      amount: 25_000_000,
      destinationSourceId: sponsorSrc.id,
      reason: 'Realokasi dana ke booth pameran',
      changedBy: 'Tim PGI',
    },
    timestampIso: '2026-04-10T00:00:00.000Z',
  });

  assert.equal(transfer.updatedSource.firstPlanAmount, 100_000_000);
  assert.equal(transfer.updatedSource.currentAmount, 75_000_000);
  assert.equal(transfer.movement.movementType, 'TRANSFER_OUT');
  assert.equal(transfer.updatedDestination?.currentAmount, 225_000_000);
  assert.equal(transfer.destinationMovement?.movementType, 'TRANSFER_IN');

  // Overdraft guard
  assert.throws(() => {
    applyBudgetSourceAdjustment({
      current: transfer.updatedSource,
      movementId: 'mov-err',
      input: {
        movementType: 'TOP_DOWN',
        amount: 80_000_000,
        reason: 'Terlalu besar',
        changedBy: 'Tim PGI',
      },
      timestampIso: '2026-04-11T00:00:00.000Z',
    });
  });

  // Seed rollups & Combined Activity view (dynamic free-text groups)
  const seed = createSeedData('u1');
  const rollups = buildSourceBudgetRollups(seed.budgetSources, seed.budgets, seed.quotations, 2026);
  const pools = buildSourceCategorySummary(rollups);
  assert.ok(pools.groups.length >= 5);
  const totalGroupCount = pools.groups.reduce((s, g) => s + g.count, 0);
  assert.equal(pools.all.count, totalGroupCount);

  const combined = buildCombinedActivityRows(seed.budgetSources, seed.budgets, seed.quotations, 2026);
  assert.ok(combined.length >= seed.budgetSources.length);
  const kwnCombined = combined.find((r) => r.activityName.includes('Kid Witness News'));
  assert.ok(kwnCombined);
  assert.equal(kwnCombined.sourceCategory, 'CSR');
  assert.ok(kwnCombined.spRows.length >= 1);
  assert.ok(kwnCombined.actualTotal > 0);
  assert.ok(kwnCombined.actualVsApprovalPct > 0);
  assert.ok(kwnCombined.spVsApprovalPct > 0);
});

test('10-column BPH upload parses cleanly and auto-calculates Gross Up PPh, PPh, and PPN 11%', () => {
  const bphMatrix = parseRawUploadMatrix({
    mode: 'BPH',
    headerRow: [...BPH_UPLOAD_HEADERS],
    dataRows: [
      {
        rowNumber: 5,
        values: [
          'Event Roadshow Surabaya',
          '2026-07-20',
          'PT Media Nusantara',
          '01.234.567.8-901.000',
          'Jl. Basuki Rahmat No. 10, Surabaya',
          'Air Purifier F-PXJ30A',
          4,
          12_000_000,
          16_000_000,
          '2%',
        ],
      },
    ],
    existingSpEntries: [],
    existingQuotations: [],
    existingBphEntries: [],
    fiscalYear: 2026,
  });

  assert.equal(bphMatrix.missingColumns.length, 0);
  assert.equal(bphMatrix.rows.length, 1);
  const row = bphMatrix.rows[0];
  assert.equal(row.action, 'CREATE');
  assert.equal(row.activityName, 'Event Roadshow Surabaya');
  assert.equal(row.recipientName, 'PT Media Nusantara');
  assert.equal(row.npwp, '01.234.567.8-901.000');
  assert.equal(row.qty, 4);
  assert.equal(row.cogs, 12_000_000);
  assert.equal(row.basicPrice, 16_000_000);
  assert.equal(row.pphRate, 2);

  const built = buildBudgetEntryFromInput(
    'bph-new',
    'u1',
    {
      entryType: 'BPH',
      activityName: row.activityName,
      category: 'Sponsor Produk BPH',
      vendor: row.recipientName ?? '',
      transactionDate: row.transactionDate,
      budgetPeriodStart: row.transactionDate,
      budgetPeriodEnd: row.transactionDate,
      spNumber: '',
      spAmount: 0,
      quotationNumber: '',
      poNumber: '',
      eApprovalNumber: '',
      actualAmount: row.basicPrice ?? 0,
      pphRate: row.pphRate ?? 2,
      cogs: row.cogs,
      basicPrice: row.basicPrice,
      recipientType: row.recipientType,
      recipientName: row.recipientName,
      npwp: row.npwp,
      ktp: row.ktp,
      address: row.address,
      productName: row.productName,
      qty: row.qty,
      status: 'E_APPROVAL',
      notes: '',
    },
    '2026-07-20T00:00:00.000Z'
  );
  assert.equal(built.grossUpPph, Math.round(16_000_000 / 0.98));
  assert.equal(built.pphAmount, Math.round((16_000_000 / 0.98) * 0.02));
  assert.equal(built.ppnAmount, Math.round(16_000_000 * 0.11));
});

test('Flexible free-text Source Budgets support 1-to-1 and 1-to-many SP mapping and utilization percentages', () => {
  assert.equal(normalizeSourceCategory('BRANDING'), 'Branding');
  assert.equal(normalizeSourceCategory('SPONSORSHIP'), 'Sponsorship');
  assert.equal(normalizeSourceCategory('  Media Nasional  '), 'Media Nasional');

  const { budgetSource: mediaSrc } = buildBudgetSourceFromInput({
    id: 'src-media-1',
    movementId: 'mov-m1',
    ownerId: 'u1',
    input: {
      fiscalYear: 2026,
      quarter: 1,
      sourceCategory: 'Media',
      activityName: 'Media Q1',
      firstPlanAmount: 150_000_000,
      notes: '1-to-1 approval',
    },
    existingSources: [],
    timestampIso: '2026-04-01T00:00:00.000Z',
    changedBy: 'Tim PGI',
  });

  const { budgetSource: brandingSrc } = buildBudgetSourceFromInput({
    id: 'src-brand-1',
    movementId: 'mov-b1',
    ownerId: 'u1',
    input: {
      fiscalYear: 2026,
      quarter: 1,
      sourceCategory: 'Branding',
      activityName: 'Branding Q1',
      firstPlanAmount: 200_000_000,
      notes: 'Dipecah jadi 2 SP',
    },
    existingSources: [mediaSrc],
    timestampIso: '2026-04-01T00:00:00.000Z',
    changedBy: 'Tim PGI',
  });

  const spMedia = buildBudgetEntryFromInput(
    'sp-media',
    'u1',
    {
      entryType: 'STANDARD',
      budgetSourceId: mediaSrc.id,
      sourceCategory: mediaSrc.sourceCategory,
      activityName: 'Media Q1',
      category: 'Media',
      vendor: 'PT Media Utama',
      transactionDate: '2026-04-10',
      budgetPeriodStart: '2026-04-01',
      budgetPeriodEnd: '2026-06-30',
      spNumber: 'SP-MED-01',
      spAmount: 150_000_000,
      quotationNumber: '',
      poNumber: '',
      eApprovalNumber: '',
      actualAmount: 0,
      pphRate: 5,
      status: 'E_APPROVAL',
      notes: '',
    },
    '2026-04-10T00:00:00.000Z'
  );

  const spBrand1 = buildBudgetEntryFromInput(
    'sp-brand-1',
    'u1',
    {
      entryType: 'STANDARD',
      budgetSourceId: brandingSrc.id,
      sourceCategory: brandingSrc.sourceCategory,
      activityName: 'Roll Banner Cabang',
      category: 'Branding',
      vendor: 'CV Print Nusantara',
      transactionDate: '2026-04-12',
      budgetPeriodStart: '2026-04-01',
      budgetPeriodEnd: '2026-06-30',
      spNumber: 'SP-BR-01',
      spAmount: 80_000_000,
      quotationNumber: '',
      poNumber: '',
      eApprovalNumber: '',
      actualAmount: 0,
      pphRate: 5,
      status: 'E_APPROVAL',
      notes: '',
    },
    '2026-04-12T00:00:00.000Z'
  );

  const spBrand2 = buildBudgetEntryFromInput(
    'sp-brand-2',
    'u1',
    {
      entryType: 'STANDARD',
      budgetSourceId: brandingSrc.id,
      sourceCategory: brandingSrc.sourceCategory,
      activityName: 'Iklan Radio Wilayah',
      category: 'Branding',
      vendor: 'PT Radio Daerah',
      transactionDate: '2026-05-05',
      budgetPeriodStart: '2026-04-01',
      budgetPeriodEnd: '2026-06-30',
      spNumber: 'SP-BR-02',
      spAmount: 70_000_000,
      quotationNumber: '',
      poNumber: '',
      eApprovalNumber: '',
      actualAmount: 0,
      pphRate: 5,
      status: 'E_APPROVAL',
      notes: '',
    },
    '2026-05-05T00:00:00.000Z'
  );

  const qMedia = buildQuotationItemFromInput(
    'q-med-1',
    'u1',
    spMedia,
    {
      spId: spMedia.id,
      activityName: 'Placement Media Q1',
      vendor: 'PT Media Utama',
      transactionDate: '2026-04-20',
      budgetPeriodStart: spMedia.budgetPeriodStart,
      budgetPeriodEnd: spMedia.budgetPeriodEnd,
      quotationNumber: 'QT-MED-01',
      poNumber: 'PO-MED-01',
      eApprovalNumber: 'EA-MED-01',
      amount: 90_000_000,
      status: 'PAID',
      notes: '',
    },
    '2026-04-20T00:00:00.000Z'
  );

  const qBrand = buildQuotationItemFromInput(
    'q-br-1',
    'u1',
    spBrand1,
    {
      spId: spBrand1.id,
      activityName: 'Cetak Banner Batch 1',
      vendor: 'CV Print Nusantara',
      transactionDate: '2026-04-25',
      budgetPeriodStart: spBrand1.budgetPeriodStart,
      budgetPeriodEnd: spBrand1.budgetPeriodEnd,
      quotationNumber: 'QT-BR-01',
      poNumber: 'PO-BR-01',
      eApprovalNumber: 'EA-BR-01',
      amount: 50_000_000,
      status: 'PAID',
      notes: '',
    },
    '2026-04-25T00:00:00.000Z'
  );

  const combined = buildCombinedActivityRows(
    [mediaSrc, brandingSrc],
    [spMedia, spBrand1, spBrand2],
    [qMedia, qBrand],
    2026
  );
  assert.equal(combined.length, 2);

  const mediaRow = combined.find((r) => r.activityName === 'Media Q1')!;
  assert.equal(mediaRow.spRows.length, 1);
  assert.equal(mediaRow.spVsApprovalPct, 100);
  assert.equal(mediaRow.actualVsApprovalPct, 60); // 90 / 150

  const brandRow = combined.find((r) => r.activityName === 'Branding Q1')!;
  assert.equal(brandRow.spRows.length, 2);
  assert.equal(brandRow.spTotal, 150_000_000);
  assert.equal(brandRow.spVsApprovalPct, 75); // 150 / 200
  assert.equal(brandRow.actualVsApprovalPct, 25); // 50 / 200
});

test('Multi-item BPH process rolls up mixed PPh rates accurately and round-trips 10-column Excel with 0 phantom changes', async () => {
  const parentBase = buildBudgetEntryFromInput(
    'bph-multi-1',
    'u1',
    {
      entryType: 'BPH',
      activityName: 'Event Gathering & Komunitas Q1',
      category: 'Sponsor Produk BPH',
      vendor: 'Multi Penerima',
      transactionDate: '2026-05-15',
      budgetPeriodStart: '2026-05-15',
      budgetPeriodEnd: '2026-05-15',
      spNumber: '',
      spAmount: 0,
      quotationNumber: '',
      poNumber: '',
      eApprovalNumber: 'EA-BPH-MULTI-01',
      actualAmount: 0,
      pphRate: 5,
      status: 'E_APPROVAL',
      notes: '1 proses BPH dengan 3 penerima',
    },
    '2026-05-15T00:00:00.000Z'
  );

  const items = [
    buildBphLineItemFromInput({
      id: 'item-1',
      ownerId: 'u1',
      bphId: parentBase.id,
      fiscalYear: 2026,
      input: {
        recipientType: 'PRIBADI',
        recipientName: 'Budi Santoso',
        npwp: '',
        ktp: '3174011203890001',
        address: 'Jakarta Selatan',
        productName: 'AC Inverter CS-PU9XKJ',
        qty: 2,
        cogs: 8_000_000,
        basicPrice: 10_000_000,
        pphRate: 5,
      },
      timestampIso: '2026-05-15T00:00:00.000Z',
    }),
    buildBphLineItemFromInput({
      id: 'item-2',
      ownerId: 'u1',
      bphId: parentBase.id,
      fiscalYear: 2026,
      input: {
        recipientType: 'PRIBADI',
        recipientName: 'Rina Kusuma',
        npwp: '09.888.777.6-012.000',
        ktp: '3273014502920002',
        address: 'Bandung',
        productName: 'Hair Dryer Nanoe EH-NA98',
        qty: 3,
        cogs: 5_000_000,
        basicPrice: 8_000_000,
        pphRate: 2.5,
      },
      timestampIso: '2026-05-15T00:00:00.000Z',
    }),
    buildBphLineItemFromInput({
      id: 'item-3',
      ownerId: 'u1',
      bphId: parentBase.id,
      fiscalYear: 2026,
      input: {
        recipientType: 'PERUSAHAAN_LEMBAGA',
        recipientName: 'PT Komunitas Kreatif',
        npwp: '01.234.567.8-099.000',
        ktp: '',
        address: 'Surabaya',
        productName: 'Air Purifier F-PXJ30A',
        qty: 5,
        cogs: 15_000_000,
        basicPrice: 20_000_000,
        pphRate: 2,
      },
      timestampIso: '2026-05-15T00:00:00.000Z',
    }),
  ];

  const syncedParent = syncParentBphTotalsFromItems(parentBase, items, '2026-05-15T00:00:00.000Z');
  assert.equal(syncedParent.basicPrice, 38_000_000);
  assert.equal(syncedParent.cogs, 28_000_000);
  assert.equal(syncedParent.qty, 10);
  assert.equal(syncedParent.pphRate, 0); // mixed rates across items
  assert.equal(syncedParent.pphAmount, items.reduce((s, it) => s + it.pphAmount, 0));
  assert.equal(syncedParent.ppnAmount, items.reduce((s, it) => s + it.ppnAmount, 0));
  assert.equal(getEffectiveBphItems(syncedParent, items).length, 3);

  // Fiscal year summary should break down mixed PPh rates accurately per item
  const fySummary = buildFiscalYearSummary([syncedParent], [], 2026, items);
  assert.equal(fySummary.totalBphActual, 38_000_000);
  const pph5 = fySummary.pphBreakdown.find((r) => r.rate === 5)!;
  const pph25 = fySummary.pphBreakdown.find((r) => r.rate === 2.5)!;
  const pph2 = fySummary.pphBreakdown.find((r) => r.rate === 2)!;
  assert.equal(pph5.entryCount, 1);
  assert.equal(pph5.pphAmount, items[0].pphAmount);
  assert.equal(pph25.entryCount, 1);
  assert.equal(pph25.pphAmount, items[1].pphAmount);
  assert.equal(pph2.entryCount, 1);
  assert.equal(pph2.pphAmount, items[2].pphAmount);

  // Round-trip 10-column BPH Excel export -> re-parse should produce 0 phantom changes
  const wb = await buildRoundTripBphWorkbook({
    fiscalYear: 2026,
    existingBphEntries: [syncedParent],
    existingBphItems: items,
  });
  const sheet = wb.getWorksheet('Data BPH')!;
  const headerRow: string[] = [];
  sheet.getRow(4).eachCell({ includeEmpty: true }, (cell, colIdx) => {
    headerRow[colIdx - 1] = String(cell.value ?? '');
  });
  const dataRows: Array<{ rowNumber: number; values: unknown[] }> = [];
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber <= 4) return;
    const vals: unknown[] = [];
    for (let c = 1; c <= BPH_UPLOAD_HEADERS.length; c++) {
      vals.push(row.getCell(c).value);
    }
    if (vals.some((v) => v !== null && v !== undefined && String(v).trim() !== '')) {
      dataRows.push({ rowNumber, values: vals });
    }
  });
  assert.equal(dataRows.length, 3);

  const reparsed = parseRawUploadMatrix({
    mode: 'BPH',
    headerRow,
    dataRows,
    existingSpEntries: [],
    existingQuotations: [],
    existingBphEntries: [syncedParent],
    existingBphItems: items,
    fiscalYear: 2026,
  });
  assert.equal(reparsed.missingColumns.length, 0);
  assert.equal(reparsed.rows.length, 3);
  assert.equal(
    reparsed.rows.filter((r) => r.action === 'UNCHANGED').length,
    3,
    'Re-uploading downloaded multi-item BPH template must yield 0 phantom diffs'
  );
});

test('Cross-document analyzeUploadImpact warns when Budget Source or SP changes affect downstream files', () => {
  const { budgetSources, budgets, quotations } = createSeedData('u1');
  const brandingSrc = budgetSources.find((s) => s.code === 'SRC-BR-Q1-01')!;

  // 1. Reduce Branding Q1 Budget Source from 120M down to 80M (2 linked SPs total 115M -> over limit!)
  const parsedSource = parseRawUploadMatrix({
    mode: 'SOURCE',
    headerRow: [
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
    ],
    dataRows: [
      {
        rowNumber: 5,
        values: [
          1,
          brandingSrc.code,
          'Q1',
          'Branding',
          brandingSrc.activityName,
          brandingSrc.firstPlanAmount,
          brandingSrc.currentAmount,
          0,
          40_000_000,
          0,
          80_000_000,
          'Efisiensi Q1',
          brandingSrc.notes,
        ],
      },
    ],
    existingSources: budgetSources,
    existingSpEntries: budgets,
    existingQuotations: quotations,
    fiscalYear: 2026,
  });

  const srcImpact = analyzeUploadImpact({
    mode: 'SOURCE',
    rows: parsedSource.rows,
    existingSources: budgetSources,
    existingSpEntries: budgets,
    existingQuotations: quotations,
    fiscalYear: 2026,
  });
  assert.equal(srcImpact.requiresCheckSp, true);
  assert.equal(srcImpact.requiresCheckAktual, true);
  assert.equal(srcImpact.overLimitCount, 1);
  assert.ok(srcImpact.affectedSpCount >= 2);
  assert.ok(srcImpact.affectedQuotationCount >= 2);
  assert.ok(srcImpact.missingExistingCount >= 1);

  // 2. Reduce an SP below its existing Aktual total -> flags overLimitCount and requiresCheckAktual
  const radioSp = budgets.find((b) => b.spNumber === 'SP-2605-0038')!;
  const parsedSp = parseRawUploadMatrix({
    mode: 'SP',
    headerRow: [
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
    ],
    dataRows: [
      {
        rowNumber: 5,
        values: [
          1,
          radioSp.spNumber,
          brandingSrc.code,
          brandingSrc.activityName,
          radioSp.transactionDate,
          radioSp.activityName,
          radioSp.budgetPeriodStart,
          radioSp.budgetPeriodEnd,
          radioSp.spAmount,
          0,
          30_000_000,
          20_000_000,
        ],
      },
    ],
    existingSources: budgetSources,
    existingSpEntries: budgets,
    existingQuotations: quotations,
    fiscalYear: 2026,
  });
  const spImpact = analyzeUploadImpact({
    mode: 'SP',
    rows: parsedSp.rows,
    existingSources: budgetSources,
    existingSpEntries: budgets,
    existingQuotations: quotations,
    fiscalYear: 2026,
  });
  assert.equal(spImpact.requiresCheckAktual, true);
  assert.equal(spImpact.overLimitCount, 1);
  assert.ok(spImpact.affectedQuotationCount >= 1);
});

test('Downloaded SP and Aktual Excel templates embed live Data Validation dropdowns linked to upstream sheets', async () => {
  const { budgetSources, budgets, quotations } = createSeedData('u1');
  const spWb = await buildRoundTripSpWorkbook({
    fiscalYear: 2026,
    existingSources: budgetSources,
    existingSpEntries: budgets,
  });
  const spSheet = spWb.getWorksheet('Data SP')!;
  const srcCodeVal = spSheet.getCell('C5').dataValidation;
  assert.equal(srcCodeVal?.type, 'list');
  assert.ok(String(srcCodeVal?.formulae?.[0] ?? '').includes('Daftar Source Budget'));

  const qtnWb = await buildRoundTripQuotationWorkbook({
    fiscalYear: 2026,
    existingSources: budgetSources,
    existingSpEntries: budgets,
    existingQuotations: quotations,
  });
  const qtnSheet = qtnWb.getWorksheet('Data Aktual')!;
  const spNumVal = qtnSheet.getCell('B5').dataValidation;
  assert.equal(spNumVal?.type, 'list');
  assert.ok(String(spNumVal?.formulae?.[0] ?? '').includes('Daftar SP Aktif'));

  const spRefSheet = qtnWb.getWorksheet('Daftar SP Aktif')!;
  assert.equal(spRefSheet.getRow(3).getCell(4).value, 'Source Budget');
});

test('SP Top Up / Top Down locks original create date & fiscal year and writes automatic period-lock note (manual & Excel)', () => {
  const { budgetSources, budgets, quotations } = createSeedData('u1');
  const brandingSrc = budgetSources[0];
  const originalSp = buildBudgetEntryFromInput(
    'sp-lock-test',
    'u1',
    {
      entryType: 'STANDARD',
      budgetSourceId: brandingSrc.id,
      sourceCategory: brandingSrc.sourceCategory,
      activityName: 'Aktivasi Cabang Mei',
      category: 'SP',
      vendor: 'PT Vendor Awal',
      transactionDate: '2026-05-15',
      budgetPeriodStart: '2026-05-01',
      budgetPeriodEnd: '2026-08-31',
      spNumber: 'SP-LOCK-01',
      spAmount: 50_000_000,
      quotationNumber: '',
      poNumber: '',
      eApprovalNumber: '',
      actualAmount: 0,
      pphRate: 5,
      status: 'DRAFT',
      notes: 'Submit awal',
    },
    '2026-05-15T08:00:00.000Z'
  );

  // 1) Manual Top Up via RevisionModal passing a newer August date — must stay locked on Mei 2026
  const { updatedEntry, revision } = applyBudgetRevision(
    originalSp,
    'rev-lock-1',
    {
      budgetSourceId: originalSp.budgetSourceId,
      sourceCategory: originalSp.sourceCategory,
      activityName: originalSp.activityName,
      category: originalSp.category,
      vendor: originalSp.vendor,
      transactionDate: '2026-08-20',
      budgetPeriodStart: originalSp.budgetPeriodStart,
      budgetPeriodEnd: originalSp.budgetPeriodEnd,
      spNumber: originalSp.spNumber,
      spAmount: 75_000_000,
      quotationNumber: '',
      poNumber: '',
      eApprovalNumber: '',
      actualAmount: 0,
      pphRate: 5,
      status: 'DRAFT',
      notes: originalSp.notes,
      reason: 'Tambahan scope event',
      changedBy: 'Test User',
    },
    '2026-08-20T09:00:00.000Z'
  );

  assert.equal(updatedEntry.transactionDate, '2026-05-15');
  assert.equal(updatedEntry.fiscalYear, 2026);
  assert.equal(updatedEntry.spAmount, 75_000_000);
  assert.ok(updatedEntry.quarterNote?.toLowerCase().includes('create date awal'));
  assert.ok(updatedEntry.quarterNote?.includes('Mei 2026'));
  assert.ok(revision.syncSummary.includes('Tetap di periode awal Mei 2026'));

  // 2) Subsequent non-amount edit should preserve the Top Up period lock note
  const { updatedEntry: afterNotesEdit } = applyBudgetRevision(
    updatedEntry,
    'rev-lock-2',
    {
      budgetSourceId: updatedEntry.budgetSourceId,
      sourceCategory: updatedEntry.sourceCategory,
      activityName: updatedEntry.activityName,
      category: updatedEntry.category,
      vendor: 'PT Vendor Update',
      transactionDate: '2026-05-15',
      budgetPeriodStart: updatedEntry.budgetPeriodStart,
      budgetPeriodEnd: updatedEntry.budgetPeriodEnd,
      spNumber: updatedEntry.spNumber,
      spAmount: 75_000_000,
      quotationNumber: '',
      poNumber: '',
      eApprovalNumber: '',
      actualAmount: 0,
      pphRate: 5,
      status: 'DRAFT',
      notes: 'Update nama vendor saja',
      reason: 'Koreksi vendor',
      changedBy: 'Test User',
    },
    '2026-08-21T09:00:00.000Z'
  );
  assert.ok(afterNotesEdit.quarterNote?.toLowerCase().includes('create date awal'));

  // 3) Excel SP upload Top Down with a shifted date (2026-10-10) must also lock to 2026-05-15
  const parsedTopDown = parseRawUploadMatrix({
    mode: 'SP',
    headerRow: [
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
    ],
    dataRows: [
      {
        rowNumber: 5,
        values: [
          1,
          updatedEntry.spNumber,
          brandingSrc.code,
          brandingSrc.activityName,
          '2026-10-10',
          updatedEntry.activityName,
          updatedEntry.budgetPeriodStart,
          updatedEntry.budgetPeriodEnd,
          updatedEntry.spAmount,
          0,
          10_000_000,
          65_000_000,
        ],
      },
    ],
    existingSources: budgetSources,
    existingSpEntries: [...budgets, updatedEntry],
    existingQuotations: quotations,
    fiscalYear: 2026,
  });

  assert.equal(parsedTopDown.missingColumns.length, 0);
  const parsedRow = parsedTopDown.rows[0];
  assert.equal(parsedRow.errorMessage, undefined);
  assert.equal(parsedRow.action, 'UPDATE');
  assert.equal(parsedRow.transactionDate, '2026-05-15');
  assert.equal(parsedRow.amount, 65_000_000);
  assert.ok(parsedRow.quarterNote?.toLowerCase().includes('create date awal'));
  assert.ok(parsedRow.quarterNote?.includes('Mei 2026'));
});

test('buildMonthlySpMatrix builds 12 FY months (Q1-Q4) with exact SP, Aktual, and Sisa per SP row', () => {
  const { budgetSources, budgets, quotations } = createSeedData('u1');
  const targetSp = budgets.find((b) => b.entryType === 'STANDARD')!;
  const { updatedEntry: lockedSp } = applyBudgetRevision(
    targetSp,
    'rev-matrix-lock',
    {
      budgetSourceId: targetSp.budgetSourceId,
      sourceCategory: targetSp.sourceCategory,
      activityName: targetSp.activityName,
      category: targetSp.category,
      vendor: targetSp.vendor,
      transactionDate: '2026-11-15',
      budgetPeriodStart: targetSp.budgetPeriodStart,
      budgetPeriodEnd: targetSp.budgetPeriodEnd,
      spNumber: targetSp.spNumber,
      spAmount: targetSp.spAmount + 10_000_000,
      quotationNumber: targetSp.quotationNumber,
      poNumber: targetSp.poNumber,
      eApprovalNumber: targetSp.eApprovalNumber,
      actualAmount: targetSp.eApprovalAmount,
      pphRate: 5,
      status: targetSp.status,
      notes: targetSp.notes,
      reason: 'Top Up test matrix',
      changedBy: 'Test User',
    },
    '2026-11-15T10:00:00.000Z'
  );
  const nextBudgets = budgets.map((b) => (b.id === targetSp.id ? lockedSp : b));

  const matrix = buildMonthlySpMatrix(nextBudgets, quotations, budgetSources, 2026);
  assert.equal(matrix.months.length, 12);
  assert.equal(matrix.months[0].monthKey, '2026-04');
  assert.equal(matrix.months[0].quarter, 1);
  assert.equal(matrix.months[11].monthKey, '2027-03');
  assert.equal(matrix.months[11].quarter, 4);

  const lockedRow = matrix.rows.find((r) => r.sp.id === targetSp.id)!;
  assert.equal(lockedRow.placementMonthKey, targetSp.transactionDate.slice(0, 7));
  assert.equal(lockedRow.hasTopUpLock, true);
  assert.equal(lockedRow.cellsByMonth[targetSp.transactionDate.slice(0, 7)].spAmount, lockedSp.spAmount);
  assert.equal(lockedRow.cellsByMonth['2026-11'].spAmount, 0);

  for (const row of matrix.rows) {
    assert.equal(row.totalSpare, row.totalSp - row.totalActual);
    let sumSp = 0;
    let sumAct = 0;
    for (const m of matrix.months) {
      const c = row.cellsByMonth[m.monthKey];
      assert.equal(c.spareSp, c.spAmount - c.actualAmount);
      sumSp += c.spAmount;
      sumAct += c.actualAmount;
    }
    assert.equal(sumSp, row.totalSp);
    assert.equal(sumAct, row.totalActual);
  }

  const totalSpFromMonths = matrix.months.reduce(
    (s, m) => s + matrix.monthlyTotals[m.monthKey].spAmount,
    0
  );
  const totalActFromMonths = matrix.months.reduce(
    (s, m) => s + matrix.monthlyTotals[m.monthKey].actualAmount,
    0
  );
  assert.equal(totalSpFromMonths, matrix.grandTotal.spAmount);
  assert.equal(totalActFromMonths, matrix.grandTotal.actualAmount);
  assert.equal(
    matrix.grandTotal.spareSp,
    matrix.grandTotal.spAmount - matrix.grandTotal.actualAmount
  );
});

test('buildMonthlySourceMatrix groups SPs under each Budget Source with accurate monthly subtotals', () => {
  const { budgetSources, budgets, quotations } = createSeedData('u1');
  const sourceMatrix = buildMonthlySourceMatrix(budgets, quotations, budgetSources, 2026);

  // Branding Q1 has 2 child SPs (Mei 2026: 50jt, Jun 2026: 65jt -> total 115jt)
  const brandingGroup = sourceMatrix.groups.find((g) => g.category === 'Branding');
  assert.ok(brandingGroup, 'Branding source group should exist');
  assert.equal(brandingGroup.spRows.length, 2);
  assert.equal(brandingGroup.cellsByMonth['2026-05'].spAmount, 50_000_000);
  assert.equal(brandingGroup.cellsByMonth['2026-06'].spAmount, 65_000_000);
  assert.equal(brandingGroup.totalSp, 115_000_000);
  assert.equal(
    brandingGroup.totalSpare,
    brandingGroup.totalSp - brandingGroup.totalActual
  );

  // Sum across all source groups must equal grandTotal
  const sumGroupSp = sourceMatrix.groups.reduce((s, g) => s + g.totalSp, 0);
  const sumGroupAct = sourceMatrix.groups.reduce((s, g) => s + g.totalActual, 0);
  assert.equal(sumGroupSp, sourceMatrix.grandTotal.spAmount);
  assert.equal(sumGroupAct, sourceMatrix.grandTotal.actualAmount);
});

test('summarizeSelectedMatrixCells sums arbitrary cross-quarter selections (e.g. Media Q2 + Media Q3) without double-counting', () => {
  const { budgetSources, budgets, quotations } = createSeedData('u1');
  const sourceMatrix = buildMonthlySourceMatrix(budgets, quotations, budgetSources, 2026);

  const mediaRows = sourceMatrix.allSpRows.filter((r) => r.sourceCategory === 'Media');
  assert.ok(mediaRows.length >= 2, 'Expected at least 2 Media SPs across different quarters');

  // Pick active month cells from Media Q2 and Media Q3
  const mediaKeys: string[] = [];
  for (const r of mediaRows) {
    mediaKeys.push(makeMatrixCellKey(r.sp.id, r.placementMonthKey));
  }

  const mediaSum = summarizeSelectedMatrixCells(sourceMatrix.allSpRows, mediaKeys);
  const expectedSp = mediaRows.reduce((s, r) => s + r.cellsByMonth[r.placementMonthKey].spAmount, 0);
  const expectedAct = mediaRows.reduce(
    (s, r) => s + r.cellsByMonth[r.placementMonthKey].actualAmount,
    0
  );
  assert.equal(mediaSum.selectedCellCount, mediaRows.length);
  assert.equal(mediaSum.uniqueSpCount, mediaRows.length);
  assert.equal(mediaSum.totalSp, expectedSp);
  assert.equal(mediaSum.totalActual, expectedAct);
  assert.equal(mediaSum.totalRemain, expectedSp - expectedAct);

  // Selecting both a Budget Source subtotal AND its child SP cell must deduplicate cleanly (zero double-count)
  const brandingGroup = sourceMatrix.groups.find((g) => g.category === 'Branding')!;
  const visibleMonthKeys = sourceMatrix.months.map((m) => m.monthKey);
  const sourceRowKeys = getSelectableKeysForSourceRow(brandingGroup, visibleMonthKeys);
  const sourceMeiKeys = getSelectableKeysForSourceMonth(brandingGroup, '2026-05');
  const combinedWithDuplicates = [...sourceRowKeys, ...sourceMeiKeys];
  const deduped = summarizeSelectedMatrixCells(sourceMatrix.allSpRows, combinedWithDuplicates);
  assert.equal(deduped.totalSp, brandingGroup.totalSp);
  assert.equal(deduped.totalActual, brandingGroup.totalActual);
  assert.equal(deduped.totalRemain, brandingGroup.totalSpare);
});

test('buildCategoryQuarterUtilization breaks down each budget category into Q1–Q4 progress lines and accurate FY totals', () => {
  const { budgetSources, budgets, quotations } = createSeedData('u1');
  const rows = buildCategoryQuarterUtilization(budgetSources, budgets, quotations, 2026);

  assert.ok(rows.length >= 4, 'Should build category rows for FY2026');
  const quarterKeys = ['Q1', 'Q2', 'Q3', 'Q4'] as const;

  for (const row of rows) {
    const qList = quarterKeys.map((k) => row.quarters[k]);
    assert.equal(qList.length, 4);
    assert.deepEqual(
      qList.map((q) => q.quarter),
      ['Q1', 'Q2', 'Q3', 'Q4']
    );

    const sumApproved = qList.reduce((s, q) => s + q.approvedAmount, 0);
    const sumSp = qList.reduce((s, q) => s + q.spAmount, 0);
    const sumActual = qList.reduce((s, q) => s + q.actualAmount, 0);

    assert.equal(row.totalApproved, sumApproved);
    assert.equal(row.totalSp, sumSp);
    assert.equal(row.totalActual, sumActual);

    for (const q of qList) {
      const denom = q.approvedAmount > 0 ? q.approvedAmount : q.spAmount;
      const expectedPct = denom > 0 ? (q.actualAmount / denom) * 100 : 0;
      assert.ok(Math.abs(q.utilizationPct - expectedPct) < 0.001);
    }
  }

  // Media Q3 source/SP should land in Media Q3 bucket
  const mediaRow = rows.find((r) => r.category === 'Media');
  assert.ok(mediaRow, 'Media category row should exist');
  const mediaQ3 = mediaRow.quarters.Q3;
  assert.ok(mediaQ3.spAmount > 0 || mediaQ3.approvedAmount > 0, 'Media Q3 should reflect Media Q3 budget');
});

test('Unified 1-file 4-sheet Excel workbook round-trips untouched with 0 phantom changes and resolves new cross-sheet links', async () => {
  const { budgetSources, budgets, quotations, bphItems } = createSeedData('u1');
  const bphEntries = budgets.filter((b) => b.entryType === 'BPH');

  // 1) Round-trip untouched workbook
  const wb = await buildUnifiedDataWorkbook({
    fiscalYear: 2026,
    existingSources: budgetSources,
    existingSpEntries: budgets,
    existingQuotations: quotations,
    existingBphEntries: bphEntries,
    existingBphItems: bphItems,
  });

  assert.deepEqual(
    wb.worksheets.map((ws) => ws.name),
    [
      UNIFIED_SHEET_NAMES.SOURCE,
      UNIFIED_SHEET_NAMES.SP,
      UNIFIED_SHEET_NAMES.QUOTATION,
      UNIFIED_SHEET_NAMES.BPH,
    ]
  );

  // Verify live cross-sheet Data Validations exist on SP and Actual sheets
  const spWs = wb.getWorksheet(UNIFIED_SHEET_NAMES.SP)!;
  assert.equal(spWs.getCell('C5').dataValidation?.type, 'list');
  assert.ok(String(spWs.getCell('C5').dataValidation?.formulae?.[0] ?? '').includes('Budget Approval'));

  const actWs = wb.getWorksheet(UNIFIED_SHEET_NAMES.QUOTATION)!;
  assert.equal(actWs.getCell('B5').dataValidation?.type, 'list');
  assert.ok(String(actWs.getCell('B5').dataValidation?.formulae?.[0] ?? '').includes("'SP'"));

  const buf = (await wb.xlsx.writeBuffer()) as ArrayBuffer;
  const parsedUntouched = await parseUnifiedExcelWorkbook({
    buffer: buf,
    existingSources: budgetSources,
    existingSpEntries: budgets,
    existingQuotations: quotations,
    existingBphEntries: bphEntries,
    existingBphItems: bphItems,
    fiscalYear: 2026,
  });

  assert.equal(parsedUntouched.totalErrors, 0);
  assert.equal(parsedUntouched.totalActionable, 0, 'Untouched 4-sheet workbook must produce 0 phantom diffs');
  assert.equal(parsedUntouched.detectedSheetNames.length, 4);

  // 2) Add brand-new chain across all 4 sheets (new Source -> new SP -> new Actual + new BPH)
  const srcWs = wb.getWorksheet(UNIFIED_SHEET_NAMES.SOURCE)!;
  srcWs.addRow([
    99,
    'SRC-NEW-Q4-99',
    'Q4',
    'Digital',
    'Kampanye Akhir Tahun Q4',
    100_000_000,
    100_000_000,
    0,
    0,
    0,
    100_000_000,
    '',
    'Source baru lintas sheet',
  ]);

  spWs.addRow([
    99,
    'SP-2701-9999',
    'SRC-NEW-Q4-99',
    'Kampanye Akhir Tahun Q4',
    '2027-01-10',
    'Kampanye Akhir Tahun Q4',
    '2027-01-01',
    '2027-03-31',
    80_000_000,
    0,
    0,
    80_000_000,
    'SP baru dari Source sheet 1',
  ]);

  actWs.addRow([
    99,
    'SP-2701-9999',
    'Kampanye Akhir Tahun Q4',
    'QTN-9999',
    'PO-9999',
    'EA-9999',
    'Placement Media Digital Jan',
    'PT Digital Media',
    0,
    45_000_000,
    'E-Approval',
    'Aktual baru dari SP sheet 2',
  ]);

  const bphWs = wb.getWorksheet(UNIFIED_SHEET_NAMES.BPH)!;
  bphWs.addRow([
    'Event Tahun Baru Q4',
    '2027-01-18',
    'PT Mitra Sejahtera',
    '01.999.888.7-012.000',
    'Jl. Sudirman Jakarta',
    'Rice Cooker SR-CEZ18',
    5,
    6_000_000,
    8_000_000,
    '2%',
  ]);

  const bufWithAdds = (await wb.xlsx.writeBuffer()) as ArrayBuffer;
  const parsedWithAdds = await parseUnifiedExcelWorkbook({
    buffer: bufWithAdds,
    existingSources: budgetSources,
    existingSpEntries: budgets,
    existingQuotations: quotations,
    existingBphEntries: bphEntries,
    existingBphItems: bphItems,
    fiscalYear: 2026,
  });

  assert.equal(parsedWithAdds.totalErrors, 0, 'Cross-sheet chain must validate with 0 errors');
  assert.equal(parsedWithAdds.totalActionable, 4, 'Should detect 1 CREATE per sheet (4 total)');

  const newSrc = parsedWithAdds.sheets.SOURCE.rows.find((r) => r.budgetSourceCode === 'SRC-NEW-Q4-99');
  const newSp = parsedWithAdds.sheets.SP.rows.find((r) => r.spNumber === 'SP-2701-9999');
  const newAct = parsedWithAdds.sheets.QUOTATION.rows.find((r) => r.quotationNumber === 'QTN-9999');
  const newBph = parsedWithAdds.sheets.BPH.rows.find((r) => r.activityName === 'Event Tahun Baru Q4');

  assert.equal(newSrc?.action, 'CREATE');
  assert.equal(newSp?.action, 'CREATE');
  assert.ok(newSp?.matchedSourceId?.startsWith('__new_src_'), 'SP must link to newly added Source temp ID');
  assert.equal(newAct?.action, 'CREATE');
  assert.ok(newAct?.matchedParentSpId?.startsWith('__new_sp_'), 'Actual must link to newly added SP temp ID');
  assert.equal(newBph?.action, 'CREATE');
  assert.equal(newBph?.pphRate, 2);
});

test('buildBphTaxBreakdown aggregates Yearly and per-Quarter (Q1–Q4) PPh/PPN breakdowns consistently', () => {
  const { budgets, quotations, bphItems } = createSeedData('u-bph-q');
  const summary = buildFiscalYearSummary(budgets, quotations, 2026, bphItems);

  const yearly = buildBphTaxBreakdown(budgets, bphItems, 2026, 'ALL');
  assert.equal(yearly.totalBasic, summary.totalBphActual);
  assert.equal(yearly.totalPph, summary.totalBphPph);
  assert.equal(yearly.totalPpn, summary.totalBphPpn);
  assert.equal(yearly.bphCount, summary.bphCount);

  const q1 = buildBphTaxBreakdown(budgets, bphItems, 2026, 'Q1');
  const q2 = buildBphTaxBreakdown(budgets, bphItems, 2026, 'Q2');
  const q3 = buildBphTaxBreakdown(budgets, bphItems, 2026, 'Q3');
  const q4 = buildBphTaxBreakdown(budgets, bphItems, 2026, 'Q4');

  assert.equal(
    q1.totalBasic + q2.totalBasic + q3.totalBasic + q4.totalBasic,
    yearly.totalBasic,
    'Sum of Q1–Q4 BPH Basic must equal Yearly BPH Basic'
  );
  assert.equal(
    q1.totalPph + q2.totalPph + q3.totalPph + q4.totalPph,
    yearly.totalPph,
    'Sum of Q1–Q4 BPH PPh must equal Yearly BPH PPh'
  );
  assert.equal(
    q1.totalPpn + q2.totalPpn + q3.totalPpn + q4.totalPpn,
    yearly.totalPpn,
    'Sum of Q1–Q4 BPH PPN must equal Yearly BPH PPN'
  );

  // Per-rate PPh sums across quarters must match yearly breakdown per rate
  for (const rate of [5, 2, 2.5] as const) {
    const yRow = yearly.pphBreakdown.find((r) => r.rate === rate)!;
    const sumQ = [q1, q2, q3, q4].reduce(
      (s, q) => s + (q.pphBreakdown.find((r) => r.rate === rate)?.pphAmount ?? 0),
      0
    );
    assert.equal(sumQ, yRow.pphAmount, `Rate ${rate}% quarterly sum must match yearly`);
  }

  // byQuarter map inside yearly must match individual quarter calls
  assert.equal(yearly.byQuarter.Q1.totalBasic, q1.totalBasic);
  assert.equal(yearly.byQuarter.Q2.totalBasic, q2.totalBasic);
  assert.equal(yearly.byQuarter.Q3.totalBasic, q3.totalBasic);
  assert.equal(yearly.byQuarter.Q4.totalBasic, q4.totalBasic);
});






