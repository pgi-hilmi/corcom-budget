import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  ArrowRightLeft,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Lock,
  Minus,
  Upload,
  X,
} from 'lucide-react';
import {
  type BphLineItem,
  type BudgetEntry,
  type BudgetSource,
  type ExcelParsedRow,
  type ExcelUploadMode,
  type QuotationItem,
  type SyncReminderState,
  type UploadImpactReport,
  EXCEL_MODE_LABELS,
} from '../types/budget';
import {
  calculateBphTaxBreakdown,
  formatRupiah,
  normalizeSourceCategory,
} from '../utils/budgetMath';
import {
  BPH_UPLOAD_HEADERS,
  analyzeUploadImpact,
  downloadRoundTripBphExcel,
  downloadRoundTripQuotationExcel,
  downloadRoundTripSourceExcel,
  downloadRoundTripSpExcel,
  parseExcelUploadFile,
} from '../utils/excelUpload';

interface ExcelUploadModalProps {
  open: boolean;
  initialMode?: ExcelUploadMode;
  fiscalYear: number;
  existingSources: BudgetSource[];
  existingSpEntries: BudgetEntry[];
  existingQuotations: QuotationItem[];
  existingBphEntries: BudgetEntry[];
  existingBphItems: BphLineItem[];
  syncReminder?: SyncReminderState | null;
  onDismissReminder?: () => void;
  onClose: () => void;
  onImport: (
    mode: ExcelUploadMode,
    rows: ExcelParsedRow[],
    impact: UploadImpactReport
  ) => Promise<void>;
  onExportReport: () => Promise<void> | void;
  onNotice: (message: string) => void;
}

export function ExcelUploadModal({
  open,
  initialMode = 'SOURCE',
  fiscalYear,
  existingSources,
  existingSpEntries,
  existingQuotations,
  existingBphEntries,
  existingBphItems,
  syncReminder = null,
  onDismissReminder,
  onClose,
  onImport,
  onExportReport,
  onNotice,
}: ExcelUploadModalProps) {
  const [mode, setMode] = useState<ExcelUploadMode>(initialMode);
  const [rows, setRows] = useState<ExcelParsedRow[]>([]);
  const [missingColumns, setMissingColumns] = useState<string[]>([]);
  const [fileName, setFileName] = useState<string>('');
  const [isParsing, setIsParsing] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    if (open) {
      setMode(initialMode);
      setRows([]);
      setMissingColumns([]);
      setFileName('');
      setErrorMsg('');
    }
  }, [open, initialMode]);

  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isImporting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, isImporting, onClose]);

  const counts = useMemo(() => {
    const createCount = rows.filter((r) => r.action === 'CREATE').length;
    const updateCount = rows.filter((r) => r.action === 'UPDATE').length;
    const unchangedCount = rows.filter((r) => r.action === 'UNCHANGED').length;
    const errorCount = rows.filter((r) => r.action === 'ERROR').length;
    return {
      createCount,
      updateCount,
      unchangedCount,
      errorCount,
      actionableCount: createCount + updateCount,
    };
  }, [rows]);

  const impactReport = useMemo<UploadImpactReport | null>(() => {
    if (rows.length === 0) return null;
    return analyzeUploadImpact({
      mode,
      rows,
      existingSources,
      existingSpEntries,
      existingQuotations,
      fiscalYear,
    });
  }, [mode, rows, existingSources, existingSpEntries, existingQuotations, fiscalYear]);

  if (!open) return null;

  const isSource = mode === 'SOURCE';
  const isSp = mode === 'SP';
  const isBph = mode === 'BPH';

  const fySourceCount = existingSources.filter((s) => s.fiscalYear === fiscalYear).length;
  const fySpCount = existingSpEntries.filter(
    (e) => e.entryType === 'STANDARD' && e.fiscalYear === fiscalYear
  ).length;
  const fySpIds = new Set(
    existingSpEntries
      .filter((e) => e.entryType === 'STANDARD' && e.fiscalYear === fiscalYear)
      .map((e) => e.id)
  );
  const fyQuotationCount = existingQuotations.filter(
    (q) => fySpIds.has(q.spId) || q.fiscalYear === fiscalYear
  ).length;
  const fyBphCount = existingBphEntries.filter(
    (e) => e.entryType === 'BPH' && e.fiscalYear === fiscalYear
  ).length;

  const hasAnySource = fySourceCount > 0;
  const hasAnySp = fySpCount > 0;
  const activeReminder =
    syncReminder && syncReminder.fiscalYear === fiscalYear ? syncReminder : null;

  const handleModeChange = (next: ExcelUploadMode) => {
    setMode(next);
    setRows([]);
    setMissingColumns([]);
    setFileName('');
    setErrorMsg('');
  };

  const handleDownloadCurrent = async () => {
    setIsDownloading(true);
    try {
      const saved =
        mode === 'SOURCE'
          ? await downloadRoundTripSourceExcel({ fiscalYear, existingSources })
          : mode === 'SP'
            ? await downloadRoundTripSpExcel({
                fiscalYear,
                existingSources,
                existingSpEntries,
              })
            : mode === 'QUOTATION'
              ? await downloadRoundTripQuotationExcel({
                  fiscalYear,
                  existingSources,
                  existingSpEntries,
                  existingQuotations,
                })
              : await downloadRoundTripBphExcel({
                  fiscalYear,
                  existingBphEntries,
                  existingBphItems,
                });
      onNotice(`File ${saved} berhasil diunduh (sudah terhubung dengan data acuan).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuat file Excel.');
    } finally {
      setIsDownloading(false);
    }
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    setIsParsing(true);
    setFileName(file.name);
    try {
      const buffer = await file.arrayBuffer();
      const parsed = await parseExcelUploadFile({
        buffer,
        mode,
        existingSources,
        existingSpEntries,
        existingQuotations,
        existingBphEntries,
        existingBphItems,
        fiscalYear,
      });
      setRows(parsed.rows);
      setMissingColumns(parsed.missingColumns);
      if (parsed.rows.length === 0 && parsed.missingColumns.length === 0) {
        setErrorMsg('File berhasil dibaca, tetapi belum ada baris data di bawah judul kolom.');
      }
    } catch {
      setErrorMsg('Gagal membaca file Excel. Pastikan format file adalah .xlsx yang valid.');
      setRows([]);
    } finally {
      setIsParsing(false);
      e.target.value = '';
    }
  };

  const handleConfirmImport = async () => {
    const actionable = rows.filter((r) => r.action === 'CREATE' || r.action === 'UPDATE');
    if (actionable.length === 0 || !impactReport) return;
    setIsImporting(true);
    setErrorMsg('');
    try {
      await onImport(mode, actionable, impactReport);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan hasil upload.');
    } finally {
      setIsImporting(false);
    }
  };

  const modeInfo = EXCEL_MODE_LABELS[mode];
  const uploadBlocked =
    (mode === 'SP' && !hasAnySource) || (mode === 'QUOTATION' && !hasAnySp);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/45 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Upload dan Download Data Excel Terintegrasi"
    >
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-[#DCE3EC] bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 border-b border-[#DCE3EC] bg-[#F8FAFC] px-6 py-4">
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#2563EB] text-white">
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-lg font-extrabold text-[#0F172A]">
                Upload &amp; Download Excel Terintegrasi
              </h2>
              <p className="text-sm text-[#475569]">
                Urutan wajib: <strong>1. Budget Source</strong> → <strong>2. SP</strong> →{' '}
                <strong>3. Aktual SP</strong> (format upload &amp; download sama persis)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-2 text-[#475569] transition hover:bg-slate-200/70 hover:text-[#0F172A] cursor-pointer"
            aria-label="Tutup jendela Excel"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
          {/* Active Sync Reminder Banner (When upstream Budget Source or SP changed) */}
          {activeReminder && (activeReminder.checkSp || activeReminder.checkAktual) && (
            <div className="rounded-xl border border-[#FDBA74] bg-[#FFF7ED] px-4 py-3.5 text-sm text-[#9A3412]">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 flex-1 min-w-0">
                  <AlertTriangle className="h-5 w-5 shrink-0 text-[#EA580C] mt-0.5" />
                  <div className="space-y-1">
                    <div className="font-bold text-[#9A3412]">
                      Pengingat Sinkronisasi Dokumen ({activeReminder.sourceLabel})
                    </div>
                    <p className="text-sm text-[#7C2D12] leading-snug">{activeReminder.headline}</p>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {activeReminder.checkSp && (
                        <button
                          type="button"
                          onClick={() => handleModeChange('SP')}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#1D4ED8] cursor-pointer"
                        >
                          Cek Tahap 2: File SP
                          <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {activeReminder.checkAktual && (
                        <button
                          type="button"
                          onClick={() => handleModeChange('QUOTATION')}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#7C3AED] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#6D28D9] cursor-pointer"
                        >
                          Cek Tahap 3: File Aktual SP
                          <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {onDismissReminder && (
                        <button
                          type="button"
                          onClick={onDismissReminder}
                          className="rounded-lg border border-[#FDBA74] bg-white px-3 py-1.5 text-xs font-semibold text-[#9A3412] hover:bg-[#FFEDD5] cursor-pointer"
                        >
                          Tandai Sudah Dicek
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Colorful 3-Step Integrated Pipeline + BPH Selector */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {/* Step 1: Budget Source */}
            <button
              type="button"
              onClick={() => handleModeChange('SOURCE')}
              className={`flex flex-col items-start rounded-xl border-2 px-4 py-3 text-left transition cursor-pointer ${
                mode === 'SOURCE'
                  ? 'border-[#0D9488] bg-[#ECFDF5] shadow-xs'
                  : 'border-[#DCE3EC] bg-white hover:border-[#99F6E4] hover:bg-[#F0FDFA]/50'
              }`}
            >
              <div className="w-full flex items-center justify-between gap-2">
                <span className="text-sm font-extrabold text-[#0F766E]">1. Budget Source</span>
                <span className="text-xs font-bold text-[#0F766E] tabular-nums">
                  {fySourceCount} data
                </span>
              </div>
              <span className="mt-1 text-xs text-[#475569]">
                Langkah pertama · Acuan File SP
              </span>
            </button>

            {/* Step 2: File SP */}
            <button
              type="button"
              onClick={() => handleModeChange('SP')}
              className={`flex flex-col items-start rounded-xl border-2 px-4 py-3 text-left transition cursor-pointer ${
                mode === 'SP'
                  ? 'border-[#2563EB] bg-[#EFF6FF] shadow-xs'
                  : !hasAnySource
                    ? 'border-[#E2E8F0] bg-[#F8FAFC] opacity-80 hover:opacity-100'
                    : 'border-[#DCE3EC] bg-white hover:border-[#BFDBFE] hover:bg-[#EFF6FF]/40'
              }`}
            >
              <div className="w-full flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-sm font-extrabold text-[#1D4ED8]">
                  {!hasAnySource && <Lock className="h-3.5 w-3.5 text-[#94A3B8]" />}
                  2. File SP
                </span>
                <span className="text-xs font-bold text-[#1D4ED8] tabular-nums">
                  {fySpCount} SP
                </span>
              </div>
              <span className="mt-1 text-xs text-[#475569]">
                {activeReminder?.checkSp ? (
                  <strong className="text-[#EA580C]">Perlu cek ulang (Source berubah)</strong>
                ) : hasAnySource ? (
                  `Acuan: ${fySourceCount} Budget Source`
                ) : (
                  'Isi Budget Source dulu'
                )}
              </span>
            </button>

            {/* Step 3: File Aktual SP */}
            <button
              type="button"
              onClick={() => handleModeChange('QUOTATION')}
              className={`flex flex-col items-start rounded-xl border-2 px-4 py-3 text-left transition cursor-pointer ${
                mode === 'QUOTATION'
                  ? 'border-[#7C3AED] bg-[#F5F3FF] shadow-xs'
                  : !hasAnySp
                    ? 'border-[#E2E8F0] bg-[#F8FAFC] opacity-80 hover:opacity-100'
                    : 'border-[#DCE3EC] bg-white hover:border-[#DDD6FE] hover:bg-[#F5F3FF]/40'
              }`}
            >
              <div className="w-full flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-sm font-extrabold text-[#6D28D9]">
                  {!hasAnySp && <Lock className="h-3.5 w-3.5 text-[#94A3B8]" />}
                  3. File Aktual SP
                </span>
                <span className="text-xs font-bold text-[#6D28D9] tabular-nums">
                  {fyQuotationCount} item
                </span>
              </div>
              <span className="mt-1 text-xs text-[#475569]">
                {activeReminder?.checkAktual ? (
                  <strong className="text-[#EA580C]">Perlu cek ulang (Source/SP berubah)</strong>
                ) : hasAnySp ? (
                  `Acuan: ${fySpCount} SP aktif`
                ) : (
                  'Isi File SP dulu'
                )}
              </span>
            </button>

            {/* Step 4: File BPH (Separate) */}
            <button
              type="button"
              onClick={() => handleModeChange('BPH')}
              className={`flex flex-col items-start rounded-xl border-2 px-4 py-3 text-left transition cursor-pointer ${
                mode === 'BPH'
                  ? 'border-[#D97706] bg-[#FFFBEB] shadow-xs'
                  : 'border-[#DCE3EC] bg-white hover:border-[#FDE68A] hover:bg-[#FFFBEB]/40'
              }`}
            >
              <div className="w-full flex items-center justify-between gap-2">
                <span className="text-sm font-extrabold text-[#B45309]">4. File BPH</span>
                <span className="text-xs font-bold text-[#B45309] tabular-nums">
                  {fyBphCount} proses
                </span>
              </div>
              <span className="mt-1 text-xs text-[#475569]">
                Terpisah · 10 kolom, pajak otomatis
              </span>
            </button>
          </div>

          {/* Step-by-step Action Box */}
          <div
            className={`rounded-2xl border p-5 ${
              isSource
                ? 'border-[#99F6E4] bg-[#ECFDF5]/65'
                : isSp
                  ? 'border-[#BFDBFE] bg-[#EFF6FF]/65'
                  : isBph
                    ? 'border-[#FDE68A] bg-[#FFFBEB]/65'
                    : 'border-[#DDD6FE] bg-[#F5F3FF]/65'
            }`}
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="font-display text-base font-extrabold text-[#0F172A]">
                  {modeInfo.title}
                </h3>
                <p className="mt-1 text-sm leading-relaxed text-[#334155]">
                  {isSource
                    ? 'Mulai dari sini! Semua Budget Source yang Anda upload akan otomatis muncul sebagai dropdown pilihan di template File SP.'
                    : isSp
                      ? `Template Excel SP sudah otomatis berisi daftar ${fySourceCount} Budget Source di sheet referensi & dropdown pilihan. Jika Budget Source berubah, silakan cek ulang file ini.`
                      : isBph
                        ? 'Khusus sponsor produk Panasonic (tanpa SP/PO). Cukup isi 10 kolom, perhitungan Gross Up PPh & PPN 11% otomatis.'
                        : `Template Excel Aktual sudah otomatis berisi daftar ${fySpCount} SP aktif & Source Budget-nya di sheet referensi & dropdown pilihan.`}
                </p>
              </div>
            </div>

            {isBph && (
              <div className="mt-3 rounded-xl border border-[#FDE68A] bg-white px-4 py-3 text-xs sm:text-sm text-[#92400E]">
                <strong>10 Kolom File BPH:</strong> {BPH_UPLOAD_HEADERS.join(' · ')}
              </div>
            )}

            {mode === 'SP' && !hasAnySource && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-4 py-3 text-sm text-[#BE123C]">
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" />
                  <span>
                    Wajib mengisi <strong>Tahap 1 (Budget Source)</strong> terlebih dahulu agar daftar Budget Source tersedia sebagai acuan File SP.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleModeChange('SOURCE')}
                  className="rounded-lg bg-[#0D9488] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#0F766E] cursor-pointer whitespace-nowrap"
                >
                  Ke Tahap 1: Budget Source →
                </button>
              </div>
            )}

            {mode === 'QUOTATION' && !hasAnySp && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-4 py-3 text-sm text-[#BE123C]">
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" />
                  <span>
                    Wajib mengisi <strong>Tahap 2 (File SP)</strong> terlebih dahulu agar daftar SP aktif tersedia sebagai acuan File Aktual SP.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleModeChange('SP')}
                  className="rounded-lg bg-[#2563EB] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#1D4ED8] cursor-pointer whitespace-nowrap"
                >
                  Ke Tahap 2: File SP →
                </button>
              </div>
            )}

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={handleDownloadCurrent}
                disabled={isDownloading || uploadBlocked}
                className="flex items-center justify-center gap-2 rounded-xl border border-[#CBD5E1] bg-white px-5 py-3 text-sm sm:text-[15px] font-bold text-[#0F172A] shadow-xs transition hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                <Download className="h-5 w-5 text-[#2563EB]" />
                {isDownloading
                  ? 'Menyiapkan File...'
                  : isSource
                    ? `Download Data Budget Source (FY${fiscalYear})`
                    : isSp
                      ? `Download Data SP + Acuan Source`
                      : isBph
                        ? `Download Data BPH (FY${fiscalYear})`
                        : `Download Data Aktual + Acuan SP`}
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isParsing || uploadBlocked}
                className={`flex items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm sm:text-[15px] font-bold text-white shadow-xs transition disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${
                  isSource
                    ? 'bg-[#0D9488] hover:bg-[#0F766E]'
                    : isSp
                      ? 'bg-[#2563EB] hover:bg-[#1D4ED8]'
                      : isBph
                        ? 'bg-[#D97706] hover:bg-[#B45309]'
                        : 'bg-[#7C3AED] hover:bg-[#6D28D9]'
                }`}
              >
                <Upload className="h-5 w-5" />
                {isParsing
                  ? 'Membaca File...'
                  : isSource
                    ? 'Upload File Budget Source (.xlsx)'
                    : isSp
                      ? 'Upload File SP (.xlsx)'
                      : isBph
                        ? 'Upload File BPH (.xlsx)'
                        : 'Upload File Aktual SP (.xlsx)'}
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx"
                className="hidden"
                onChange={handleFileSelected}
              />
            </div>

            <div className="mt-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 rounded-xl bg-white/90 px-4 py-3 text-sm text-[#334155]">
              <span>
                Butuh file laporan untuk presentasi? (3 sheet: Budget Source, SP, Aktual SP bulanan)
              </span>
              <button
                type="button"
                onClick={onExportReport}
                className="inline-flex items-center gap-1.5 font-bold text-[#2563EB] hover:underline whitespace-nowrap cursor-pointer"
              >
                <Download className="h-4 w-4" />
                Download Laporan Summary
              </button>
            </div>
          </div>

          {/* Live Cross-Document Impact Analysis (Before Applying!) */}
          {impactReport && (impactReport.warnings.length > 0 || impactReport.requiresCheckSp || impactReport.requiresCheckAktual) && (
            <div
              className={`rounded-xl border p-4 space-y-2.5 ${
                impactReport.overLimitCount > 0
                  ? 'border-[#FDA4AF] bg-[#FFF1F2] text-[#9F1239]'
                  : 'border-[#FDBA74] bg-[#FFF7ED] text-[#9A3412]'
              }`}
            >
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="text-sm font-extrabold">
                    Dampak Terhadap Dokumen Terkait
                  </div>
                  <p className="text-sm leading-snug">{impactReport.headline}</p>
                </div>
              </div>
              {impactReport.warnings.length > 0 && (
                <ul className="space-y-1.5 pl-7 text-sm">
                  {impactReport.warnings.slice(0, 6).map((w, i) => (
                    <li key={i} className="leading-snug">
                      <span className="font-bold">{w.title}:</span> {w.detail}
                    </li>
                  ))}
                  {impactReport.warnings.length > 6 && (
                    <li className="text-xs font-semibold">
                      ...dan {impactReport.warnings.length - 6} catatan dampak lainnya.
                    </li>
                  )}
                </ul>
              )}
            </div>
          )}

          {fileName && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DCE3EC] bg-[#F8FAFC] px-4 py-3 text-sm">
              <span className="font-medium text-[#0F172A]">
                File dipilih: <strong>{fileName}</strong> ({rows.length} baris terbaca)
              </span>
              <div className="flex flex-wrap items-center gap-3.5 tabular-nums">
                <span className="font-bold text-[#0F766E]">{counts.createCount} baru</span>
                <span className="font-bold text-[#2563EB]">{counts.updateCount} berubah</span>
                <span className="font-medium text-[#64748B]">{counts.unchangedCount} sama</span>
                {counts.errorCount > 0 && (
                  <span className="font-bold text-[#E11D48]">
                    {counts.errorCount} perlu dicek
                  </span>
                )}
              </div>
            </div>
          )}

          {missingColumns.length > 0 && (
            <div className="flex items-start gap-3 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-4 py-3.5 text-sm text-[#BE123C]">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
              <div>
                <strong>Kolom wajib belum ditemukan:</strong> {missingColumns.join(', ')}. Gunakan file hasil tombol <em>Download</em> di atas agar susunan kolomnya cocok.
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="flex items-start gap-3 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-4 py-3.5 text-sm text-[#BE123C]">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Preview table */}
          {rows.length > 0 && (
            <div className="overflow-hidden rounded-xl border border-[#DCE3EC]">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[780px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-[#DCE3EC] bg-[#F8FAFC] text-xs font-bold uppercase tracking-wide text-[#475569]">
                      <th className="px-3 py-3 text-center w-10">No</th>
                      <th className="px-3 py-3">Status</th>
                      <th className="px-3 py-3">
                        {isSource
                          ? 'Kode & Pool'
                          : isSp
                            ? 'No. SP & Source'
                            : isBph
                              ? 'Tanggal Event'
                              : 'No. SP'}
                      </th>
                      <th className="px-3 py-3">
                        {isSource
                          ? 'Nama Activity (Quarter)'
                          : isSp
                            ? 'Nama Activity & Koreksi Q'
                            : isBph
                              ? 'Nama Event, Penerima & Produk'
                              : 'Isi Perintilan & Vendor'}
                      </th>
                      {isSource ? (
                        <>
                          <th className="px-3 py-3 text-right">First Plan</th>
                          <th className="px-3 py-3 text-right">+ / − / Pindah</th>
                          <th className="px-3 py-3 text-right">Approved Final</th>
                        </>
                      ) : isSp ? (
                        <>
                          <th className="px-3 py-3 text-right">SP Awal</th>
                          <th className="px-3 py-3 text-right">Top Up (+)</th>
                          <th className="px-3 py-3 text-right">Top Down (−)</th>
                          <th className="px-3 py-3 text-right">SP Final</th>
                        </>
                      ) : isBph ? (
                        <>
                          <th className="px-3 py-3 text-right">COGS</th>
                          <th className="px-3 py-3 text-right">Basic Price</th>
                          <th className="px-3 py-3 text-right">Hitungan Otomatis</th>
                        </>
                      ) : (
                        <>
                          <th className="px-3 py-3 text-right">Sebelumnya</th>
                          <th className="px-3 py-3 text-right">Amount Baru</th>
                        </>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0] bg-white">
                    {rows.map((row, idx) => {
                      const isErr = row.action === 'ERROR';
                      const isCreate = row.action === 'CREATE';
                      const isUnchanged = row.action === 'UNCHANGED';
                      const tax = isBph
                        ? calculateBphTaxBreakdown(
                            row.basicPrice ?? row.amount,
                            row.pphRate ?? 5
                          )
                        : null;

                      return (
                        <tr
                          key={`${row.rowNumber}-${row.spNumber}-${row.budgetSourceCode ?? ''}-${row.activityName}-${idx}`}
                          className={
                            isErr
                              ? 'bg-[#FFF1F2]'
                              : isUnchanged
                                ? 'bg-slate-50/50 text-[#64748B]'
                                : 'bg-white'
                          }
                        >
                          <td className="px-3 py-3 text-center text-sm text-[#64748B] tabular-nums align-top">
                            {idx + 1}
                          </td>
                          <td className="px-3 py-3 align-top">
                            {isErr ? (
                              <div className="flex items-start gap-1.5 font-bold text-[#E11D48]">
                                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                                <div>
                                  <span>Perlu Cek</span>
                                  <p className="mt-0.5 text-xs font-normal leading-snug">
                                    {row.errorMessage}
                                  </p>
                                </div>
                              </div>
                            ) : isUnchanged ? (
                              <span className="inline-flex items-center gap-1 font-medium text-[#64748B]">
                                <Minus className="h-4 w-4" />
                                Sama
                              </span>
                            ) : isCreate ? (
                              <span className="inline-flex items-center gap-1 font-bold text-[#0F766E]">
                                <CheckCircle2 className="h-4 w-4" />
                                Baru
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 font-bold text-[#2563EB]">
                                <CheckCircle2 className="h-4 w-4" />
                                Berubah
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-3 align-top font-mono text-xs text-[#0F172A]">
                            {isSource ? (
                              <div>
                                <div className="font-bold text-[#0F766E]">
                                  {row.budgetSourceCode || 'Otomatis'}
                                </div>
                                <div className="font-sans text-xs text-[#475569]">
                                  {normalizeSourceCategory(row.sourceCategory)}
                                </div>
                              </div>
                            ) : isSp ? (
                              <div>
                                <div>{row.spNumber || '—'}</div>
                                {row.budgetSourceCode && (
                                  <div className="text-xs text-[#0F766E]">
                                    {row.budgetSourceCode}
                                  </div>
                                )}
                              </div>
                            ) : isBph ? (
                              <div>{row.transactionDate || '—'}</div>
                            ) : (
                              <div>{row.spNumber || '—'}</div>
                            )}
                          </td>
                          <td className="px-3 py-3 align-top">
                            <div className="font-bold text-[#0F172A]">
                              {row.activityName || '—'}
                            </div>
                            <div className="mt-0.5 text-xs text-[#475569]">
                              {isSource
                                ? `Q${row.quarter ?? 1}${row.transferTargetName ? ` · Pindah ke: ${row.transferTargetName}` : ''}`
                                : isSp
                                  ? `Tgl SP: ${row.transactionDate} · Period s/d ${row.budgetPeriodEnd}${row.budgetSourceName ? ` · Source: ${row.budgetSourceName}` : ''}`
                                  : isBph
                                    ? `${row.recipientName || row.vendor || '—'} · ${row.productName || '—'} (${row.qty ?? 0} unit)`
                                    : `Vendor: ${row.vendor || '—'} · SP: ${row.matchedParentSpName || '—'}`}
                            </div>
                            {isSp && row.quarterNote && (
                              <div className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-[#B45309]">
                                <ArrowRightLeft className="h-3.5 w-3.5 shrink-0" />
                                {row.quarterNote}
                              </div>
                            )}
                          </td>
                          {isSource ? (
                            <>
                              <td className="px-3 py-3 text-right align-top tabular-nums text-[#334155]">
                                {formatRupiah(row.firstPlanAmount ?? row.amount)}
                              </td>
                              <td className="px-3 py-3 text-right align-top tabular-nums text-xs">
                                {(row.sourceAdd ?? 0) > 0 && (
                                  <div className="text-[#0F766E] font-bold">
                                    +{formatRupiah(row.sourceAdd ?? 0)}
                                  </div>
                                )}
                                {(row.sourceReduce ?? 0) > 0 && (
                                  <div className="text-[#E11D48] font-bold">
                                    −{formatRupiah(row.sourceReduce ?? 0)}
                                  </div>
                                )}
                                {(row.sourceTransferOut ?? 0) > 0 && (
                                  <div className="text-[#D97706] font-bold">
                                    ↗ {formatRupiah(row.sourceTransferOut ?? 0)}
                                  </div>
                                )}
                                {(row.sourceAdd ?? 0) === 0 &&
                                  (row.sourceReduce ?? 0) === 0 &&
                                  (row.sourceTransferOut ?? 0) === 0 && (
                                    <span className="text-[#94A3B8]">0</span>
                                  )}
                              </td>
                              <td className="px-3 py-3 text-right align-top tabular-nums font-bold text-[#0F172A]">
                                {formatRupiah(row.amount)}
                              </td>
                            </>
                          ) : isSp ? (
                            <>
                              <td className="px-3 py-3 text-right align-top tabular-nums text-[#334155]">
                                {formatRupiah(row.spBaseAmount ?? row.oldAmount ?? 0)}
                              </td>
                              <td className="px-3 py-3 text-right align-top tabular-nums font-semibold text-[#0F766E]">
                                {(row.spTopUp ?? 0) > 0 ? `+${formatRupiah(row.spTopUp ?? 0)}` : '0'}
                              </td>
                              <td className="px-3 py-3 text-right align-top tabular-nums font-semibold text-[#E11D48]">
                                {(row.spTopDown ?? 0) > 0 ? `-${formatRupiah(row.spTopDown ?? 0)}` : '0'}
                              </td>
                              <td className="px-3 py-3 text-right align-top tabular-nums font-bold text-[#0F172A]">
                                {formatRupiah(row.amount)}
                              </td>
                            </>
                          ) : isBph && tax ? (
                            <>
                              <td className="px-3 py-3 text-right align-top tabular-nums text-[#475569]">
                                {formatRupiah(row.cogs ?? 0)}
                              </td>
                              <td className="px-3 py-3 text-right align-top tabular-nums font-bold text-[#0F172A]">
                                {formatRupiah(row.basicPrice ?? row.amount)}
                              </td>
                              <td className="px-3 py-3 text-right align-top tabular-nums text-xs">
                                <div className="text-[#475569]">
                                  Gross Up: {formatRupiah(tax.grossUpPph)}
                                </div>
                                <div className="text-[#B45309] font-bold">
                                  PPh ({String(row.pphRate ?? 5).replace('.', ',')}%):{' '}
                                  {formatRupiah(tax.pphAmount)}
                                </div>
                                <div className="text-[#475569]">
                                  PPN 11%: {formatRupiah(tax.ppnAmount)}
                                </div>
                              </td>
                            </>
                          ) : (
                            <>
                              <td className="px-3 py-3 text-right align-top tabular-nums text-[#334155]">
                                {formatRupiah(row.previousAmount ?? 0)}
                              </td>
                              <td className="px-3 py-3 text-right align-top tabular-nums font-bold text-[#0F172A]">
                                {formatRupiah(row.amount)}
                              </td>
                            </>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#DCE3EC] bg-[#F8FAFC] px-6 py-4">
          <div className="text-sm text-[#475569]">
            {rows.length > 0 ? (
              counts.actionableCount > 0 ? (
                <>
                  Siap menyimpan{' '}
                  <strong className="text-[#0F172A]">{counts.actionableCount} baris</strong>{' '}
                  perubahan ke dashboard.
                </>
              ) : (
                <>Semua baris sudah sama persis dengan data di dashboard.</>
              )
            ) : (
              'Pilih file .xlsx untuk melihat pratinjau & dampak perubahan sebelum disimpan.'
            )}
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-[#CBD5E1] bg-white px-5 py-2.5 text-sm font-bold text-[#334155] transition hover:bg-slate-50 cursor-pointer"
            >
              Tutup
            </button>
            <button
              type="button"
              onClick={handleConfirmImport}
              disabled={counts.actionableCount === 0 || isImporting}
              className={`rounded-xl px-6 py-2.5 text-sm font-bold text-white shadow-xs transition disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer ${
                isSource
                  ? 'bg-[#0D9488] hover:bg-[#0F766E]'
                  : isSp
                    ? 'bg-[#2563EB] hover:bg-[#1D4ED8]'
                    : isBph
                      ? 'bg-[#D97706] hover:bg-[#B45309]'
                      : 'bg-[#7C3AED] hover:bg-[#6D28D9]'
              }`}
            >
              {isImporting
                ? 'Menyimpan...'
                : `Terapkan ${counts.actionableCount} Perubahan`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
