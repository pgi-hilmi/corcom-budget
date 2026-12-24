import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Layers,
  Minus,
  Upload,
  X,
} from 'lucide-react';
import type {
  BphLineItem,
  BudgetEntry,
  BudgetSource,
  ExcelParsedRow,
  ExcelUploadMode,
  QuotationItem,
  SyncReminderState,
} from '../types/budget';
import {
  calculateBphTaxBreakdown,
  formatRupiah,
  normalizeSourceCategory,
} from '../utils/budgetMath';
import {
  UNIFIED_SHEET_NAMES,
  downloadUnifiedDataExcel,
  parseUnifiedExcelWorkbook,
  type UnifiedExcelParseResult,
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
  lastUploadedFileName?: string;
  driveConnected?: boolean;
  driveEmail?: string | null;
  onConnectDrive?: () => Promise<void>;
  syncReminder?: SyncReminderState | null;
  onDismissReminder?: () => void;
  onClose: () => void;
  onImportUnified: (
    parsed: UnifiedExcelParseResult,
    uploadedMeta?: { fileName: string; rawBuffer: ArrayBuffer }
  ) => Promise<void>;
  onExportReport: () => Promise<void> | void;
  onNotice: (message: string) => void;
}

const SHEET_TABS: {
  mode: ExcelUploadMode;
  step: string;
  label: string;
  sheetName: string;
  accentBg: string;
  accentText: string;
  accentBorder: string;
}[] = [
  {
    mode: 'SOURCE',
    step: 'Sheet 1',
    label: 'Budget Approval',
    sheetName: UNIFIED_SHEET_NAMES.SOURCE,
    accentBg: 'bg-[#ECFDF5]',
    accentText: 'text-[#0F766E]',
    accentBorder: 'border-[#99F6E4]',
  },
  {
    mode: 'SP',
    step: 'Sheet 2',
    label: 'SP (SAP)',
    sheetName: UNIFIED_SHEET_NAMES.SP,
    accentBg: 'bg-[#EFF6FF]',
    accentText: 'text-[#1D4ED8]',
    accentBorder: 'border-[#BFDBFE]',
  },
  {
    mode: 'QUOTATION',
    step: 'Sheet 3',
    label: 'Actual',
    sheetName: UNIFIED_SHEET_NAMES.QUOTATION,
    accentBg: 'bg-[#F5F3FF]',
    accentText: 'text-[#6D28D9]',
    accentBorder: 'border-[#DDD6FE]',
  },
  {
    mode: 'BPH',
    step: 'Sheet 4',
    label: 'BPH (10 Kolom)',
    sheetName: UNIFIED_SHEET_NAMES.BPH,
    accentBg: 'bg-[#FFFBEB]',
    accentText: 'text-[#B45309]',
    accentBorder: 'border-[#FDE68A]',
  },
];

export function ExcelUploadModal({
  open,
  initialMode = 'SOURCE',
  fiscalYear,
  existingSources,
  existingSpEntries,
  existingQuotations,
  existingBphEntries,
  existingBphItems,
  lastUploadedFileName = '',
  driveConnected = false,
  driveEmail = null,
  onConnectDrive,
  syncReminder = null,
  onDismissReminder,
  onClose,
  onImportUnified,
  onExportReport,
  onNotice,
}: ExcelUploadModalProps) {
  const [activeTab, setActiveTab] = useState<ExcelUploadMode>(initialMode);
  const [parsedResult, setParsedResult] = useState<UnifiedExcelParseResult | null>(null);
  const [fileName, setFileName] = useState('');
  const [rawFileBuffer, setRawFileBuffer] = useState<ArrayBuffer | null>(null);
  const [isParsing, setIsParsing] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    if (open) {
      setActiveTab(initialMode);
      setParsedResult(null);
      setFileName('');
      setRawFileBuffer(null);
      setErrorMsg('');
    }
  }, [open, initialMode]);

  React.useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isImporting) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, isImporting, onClose]);

  if (!open) return null;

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

  const existingCounts: Record<ExcelUploadMode, number> = {
    SOURCE: fySourceCount,
    SP: fySpCount,
    QUOTATION: fyQuotationCount,
    BPH: fyBphCount,
  };

  const activeReminder =
    syncReminder && syncReminder.fiscalYear === fiscalYear ? syncReminder : null;

  const handleDownloadUnified = async () => {
    setIsDownloading(true);
    setErrorMsg('');
    try {
      const saved = await downloadUnifiedDataExcel({
        fiscalYear,
        existingSources,
        existingSpEntries,
        existingQuotations,
        existingBphEntries,
        existingBphItems,
        customFileName: lastUploadedFileName || undefined,
      });
      onNotice(
        `File plug & play "${saved}" berhasil diunduh (4 Sheet terupdate: Budget Approval, SP, Actual, BPH).`
      );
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
      setRawFileBuffer(buffer.slice(0));
      const result = await parseUnifiedExcelWorkbook({
        buffer,
        existingSources,
        existingSpEntries,
        existingQuotations,
        existingBphEntries,
        existingBphItems,
        fiscalYear,
      });
      setParsedResult(result);

      const firstFound = SHEET_TABS.find(
        (t) =>
          result.sheets[t.mode].found &&
          (result.sheets[t.mode].createCount > 0 ||
            result.sheets[t.mode].updateCount > 0 ||
            result.sheets[t.mode].errorCount > 0)
      ) ?? SHEET_TABS.find((t) => result.sheets[t.mode].found);

      if (firstFound) {
        setActiveTab(firstFound.mode);
      } else {
        setErrorMsg(
          'Tidak ditemukan sheet Budget Approval, SP, Actual, atau BPH yang valid pada file ini. Gunakan file hasil "Download Data Excel (Plug & Play)".'
        );
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? `Gagal membaca file Excel: ${err.message}`
          : 'Gagal membaca file Excel. Pastikan format file adalah .xlsx.'
      );
      setParsedResult(null);
      setRawFileBuffer(null);
    } finally {
      setIsParsing(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleApplyAll = async () => {
    if (!parsedResult || parsedResult.totalActionable === 0) return;
    setIsImporting(true);
    setErrorMsg('');
    try {
      await onImportUnified(
        parsedResult,
        rawFileBuffer && fileName ? { fileName, rawBuffer: rawFileBuffer } : undefined
      );
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan perubahan dari Excel.');
    } finally {
      setIsImporting(false);
    }
  };

  const activeSheet = parsedResult?.sheets[activeTab] ?? null;
  const activeRows: ExcelParsedRow[] = activeSheet?.rows ?? [];

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0F172A]/45 flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="unified-excel-modal-title"
    >
      <div className="bg-white border border-[#DCE3EC] rounded-2xl w-full max-w-5xl max-h-[90vh] shadow-xl flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-[#DCE3EC] bg-[#F8FAFC] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#EEF4FF] border border-[#C7DCFF] text-[#0041C0] flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="unified-excel-modal-title"
                className="font-display text-base sm:text-lg font-extrabold text-[#0F172A] truncate"
              >
                Upload &amp; Download 1 File Excel (4 Sheet) — FY{fiscalYear}
              </h2>
              <p className="text-xs text-[#64748B]">
                Sheet 1: <strong>Budget Approval</strong> · Sheet 2: <strong>SP</strong> · Sheet 3:{' '}
                <strong>Actual</strong> · Sheet 4: <strong>BPH</strong> (Format upload &amp;
                download 100% sama)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isImporting}
            aria-label="Tutup modal Excel"
            className="p-1.5 text-[#64748B] hover:text-[#0F172A] rounded-lg cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {activeReminder && (activeReminder.checkSp || activeReminder.checkAktual) && (
            <div className="rounded-xl bg-[#FFF7ED] border border-[#FDBA74] px-4 py-3 flex items-center justify-between gap-3 text-xs">
              <div className="flex items-start gap-2.5 text-[#9A3412]">
                <AlertTriangle className="w-4 h-4 text-[#EA580C] shrink-0 mt-0.5" />
                <div>
                  <div className="font-extrabold">Pengingat Sinkronisasi Data</div>
                  <div className="mt-0.5 text-[#7C2D12]">{activeReminder.headline}</div>
                </div>
              </div>
              {onDismissReminder && (
                <button
                  type="button"
                  onClick={onDismissReminder}
                  className="px-2.5 py-1 font-bold text-[#9A3412] bg-white border border-[#FDBA74] rounded-lg cursor-pointer shrink-0"
                >
                  Tutup
                </button>
              )}
            </div>
          )}

          {/* Google Drive Auto-Backup Status Strip */}
          <div
            className={`rounded-xl border px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs ${
              driveConnected
                ? 'bg-[#ECFDF5] border-[#99F6E4] text-[#0F766E]'
                : 'bg-[#F8FAFC] border-[#DCE3EC] text-[#475569]'
            }`}
          >
            <div className="flex items-center gap-2 font-semibold">
              <CheckCircle2
                className={`w-4 h-4 shrink-0 ${
                  driveConnected ? 'text-[#0D9488]' : 'text-[#94A3B8]'
                }`}
              />
              {driveConnected ? (
                <span>
                  Backup Google Drive aktif ({driveEmail || 'Akun Google'}): setiap file yang
                  diupload otomatis tersimpan dengan riwayat urutan upload di Google Drive.
                </span>
              ) : (
                <span>
                  Hubungkan Google Drive (<strong>pgi.hilmi@gmail.com</strong>) agar setiap file
                  yang diupload otomatis ter-backup &amp; tercatat riwayatnya.
                </span>
              )}
            </div>
            {!driveConnected && onConnectDrive && (
              <button
                type="button"
                onClick={() => void onConnectDrive()}
                className="px-3 py-1.5 text-xs font-bold text-[#0041C0] bg-white border border-[#B8D0FF] hover:bg-[#EEF4FF] rounded-lg cursor-pointer whitespace-nowrap"
              >
                Hubungkan Google Drive
              </button>
            )}
          </div>

          {/* Action Cards: Download Plug & Play | Upload 1 File | Download Report */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {/* Option 1: Download 1 File Data (Plug & Play) */}
            <div className="rounded-xl border border-[#C7DCFF] bg-[#EEF4FF]/60 p-4 flex flex-col justify-between gap-3">
              <div>
                <div className="text-xs font-extrabold text-[#0041C0] uppercase tracking-wide">
                  1. Download Data (Plug &amp; Play)
                </div>
                <div className="text-sm font-bold text-[#0F172A] mt-0.5">
                  Format Upload 4 Sheet Terupdate
                </div>
                <p className="text-xs text-[#475569] mt-1">
                  Format &amp; nama file tetap sama
                  {lastUploadedFileName ? (
                    <>
                      {' '}
                      (<strong className="text-[#0F172A]">{lastUploadedFileName}</strong>)
                    </>
                  ) : null}
                  , namun isi data ikut terupdate sesuai perubahan terbaru di dashboard.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleDownloadUnified()}
                disabled={isDownloading}
                className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-bold text-white bg-[#0041C0] hover:bg-[#003299] disabled:opacity-60 rounded-xl cursor-pointer"
              >
                <Download className="w-4 h-4" />
                {isDownloading ? 'Menyiapkan 4 Sheet...' : 'Download Data Excel (Plug & Play)'}
              </button>
            </div>

            {/* Option 2: Upload 1 File (4 Sheet) */}
            <div className="rounded-xl border border-[#99F6E4] bg-[#ECFDF5]/60 p-4 flex flex-col justify-between gap-3">
              <div>
                <div className="text-xs font-extrabold text-[#0F766E] uppercase tracking-wide">
                  2. Upload 1 File Terintegrasi
                </div>
                <div className="text-sm font-bold text-[#0F172A] mt-0.5">
                  Upload File Excel (.xlsx)
                </div>
                <p className="text-xs text-[#475569] mt-1">
                  Membaca <strong>Budget Approval → SP → Actual → BPH</strong> secara otomatis
                  sekaligus mencadangkan ke Google Drive bila terhubung.
                </p>
              </div>
              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx"
                  onChange={handleFileSelected}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isParsing}
                  className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-bold text-white bg-[#0D9488] hover:bg-[#0F766E] disabled:opacity-60 rounded-xl cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  {isParsing
                    ? 'Membaca 4 Sheet...'
                    : fileName
                      ? 'Ganti File Excel (.xlsx)'
                      : 'Pilih File Excel (.xlsx)'}
                </button>
              </div>
            </div>

            {/* Option 3: Download Report */}
            <div className="rounded-xl border border-[#DDD6FE] bg-[#F5F3FF]/60 p-4 flex flex-col justify-between gap-3">
              <div>
                <div className="text-xs font-extrabold text-[#6D28D9] uppercase tracking-wide">
                  3. Download Report Eksekutif
                </div>
                <div className="text-sm font-bold text-[#0F172A] mt-0.5">
                  Report Rekap FY{fiscalYear}
                </div>
                <p className="text-xs text-[#475569] mt-1">
                  Format khusus laporan manajemen (Sheet Budget Approval, Sheet SP, dan Sheet Aktual
                  SP per bulan memanjang ke kanan).
                </p>
              </div>
              <button
                type="button"
                onClick={() => void onExportReport()}
                className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-bold text-[#6D28D9] bg-white border border-[#C4B5FD] hover:bg-[#EDE9FE] rounded-xl cursor-pointer"
              >
                <Layers className="w-4 h-4" />
                Download Report Excel
              </button>
            </div>
          </div>

          {/* 4-Sheet Status Strip / Interactive Preview Tabs */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            {SHEET_TABS.map((tab) => {
              const sheetRes = parsedResult?.sheets[tab.mode];
              const isSelected = activeTab === tab.mode;
              return (
                <button
                  key={tab.mode}
                  type="button"
                  onClick={() => setActiveTab(tab.mode)}
                  className={`text-left rounded-xl border p-3 transition-all cursor-pointer ${
                    isSelected
                      ? `${tab.accentBg} ${tab.accentBorder} ring-2 ring-offset-1 ring-[#0041C0]/25`
                      : 'bg-white border-[#E2E8F0] hover:bg-[#F8FAFC]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className={`text-[11px] font-extrabold uppercase ${tab.accentText}`}>
                      {tab.step}
                    </span>
                    <span className="text-[11px] font-semibold text-[#64748B] tabular-nums">
                      {existingCounts[tab.mode]} di sistem
                    </span>
                  </div>
                  <div className="text-sm font-extrabold text-[#0F172A] mt-0.5 truncate">
                    {tab.label}
                  </div>
                  {sheetRes ? (
                    sheetRes.found ? (
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] font-bold tabular-nums">
                        {sheetRes.createCount > 0 && (
                          <span className="text-[#0F766E]">+{sheetRes.createCount} baru</span>
                        )}
                        {sheetRes.updateCount > 0 && (
                          <span className="text-[#1D4ED8]">{sheetRes.updateCount} ubah</span>
                        )}
                        {sheetRes.errorCount > 0 && (
                          <span className="text-[#E11D48]">{sheetRes.errorCount} error</span>
                        )}
                        {sheetRes.createCount === 0 &&
                          sheetRes.updateCount === 0 &&
                          sheetRes.errorCount === 0 && (
                            <span className="text-[#64748B]">
                              {sheetRes.unchangedCount} sama
                            </span>
                          )}
                      </div>
                    ) : (
                      <div className="mt-1.5 text-[11px] text-[#94A3B8]">
                        Tidak ada di file upload
                      </div>
                    )
                  ) : (
                    <div className="mt-1.5 text-[11px] text-[#64748B]">
                      Sheet: &quot;{tab.sheetName}&quot;
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          {errorMsg && (
            <div className="rounded-xl bg-[#FFF1F2] border border-[#FECDD3] px-4 py-3 text-sm font-semibold text-[#BE123C] flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Cross-Sheet Warnings */}
          {parsedResult && parsedResult.combinedWarnings.length > 0 && (
            <div className="rounded-xl bg-[#FFF7ED] border border-[#FDBA74] p-3.5 space-y-1.5">
              <div className="text-xs font-extrabold text-[#9A3412] flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-[#EA580C]" />
                Catatan Validasi Lintas Sheet ({parsedResult.combinedWarnings.length})
              </div>
              {parsedResult.combinedWarnings.slice(0, 6).map((w, i) => (
                <div key={i} className="text-xs text-[#7C2D12]">
                  <strong>{w.title}:</strong> {w.detail}
                </div>
              ))}
            </div>
          )}

          {/* Preview Table for Selected Sheet */}
          {parsedResult && activeSheet ? (
            <div className="rounded-xl border border-[#DCE3EC] overflow-hidden">
              <div className="px-4 py-2.5 bg-[#F8FAFC] border-b border-[#DCE3EC] flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="font-bold text-[#0F172A]">
                  Pratinjau File: <span className="text-[#0041C0]">{fileName}</span> · Sheet{' '}
                  <strong>{activeSheet.sheetName || UNIFIED_SHEET_NAMES[activeTab]}</strong>
                </div>
                <div className="flex flex-wrap items-center gap-3 font-bold tabular-nums">
                  <span className="text-[#0F766E]">Baru: {activeSheet.createCount}</span>
                  <span className="text-[#1D4ED8]">Ubah: {activeSheet.updateCount}</span>
                  <span className="text-[#64748B]">Sama: {activeSheet.unchangedCount}</span>
                  {activeSheet.errorCount > 0 && (
                    <span className="text-[#E11D48]">Error: {activeSheet.errorCount}</span>
                  )}
                </div>
              </div>

              {!activeSheet.found ? (
                <div className="p-8 text-center text-sm text-[#64748B]">
                  Sheet <strong>{UNIFIED_SHEET_NAMES[activeTab]}</strong> tidak ditemukan di file
                  ini (data di sistem untuk sheet ini tidak diubah).
                </div>
              ) : activeSheet.missingColumns.length > 0 ? (
                <div className="p-5 text-sm text-[#BE123C] bg-[#FFF1F2]/60">
                  Kolom wajib belum ditemukan: {activeSheet.missingColumns.join(', ')}.
                </div>
              ) : activeRows.length === 0 ? (
                <div className="p-8 text-center text-sm text-[#64748B]">
                  Belum ada baris data pada sheet ini.
                </div>
              ) : (
                <div className="overflow-x-auto max-h-72">
                  <table className="w-full text-xs border-collapse">
                    <thead className="sticky top-0 bg-[#F8FAFC] border-b border-[#DCE3EC] text-[#475569] font-bold">
                      <tr>
                        <th className="py-2 px-3 text-left whitespace-nowrap">Baris</th>
                        <th className="py-2 px-3 text-left whitespace-nowrap">Aksi</th>
                        <th className="py-2 px-3 text-left whitespace-nowrap">
                          {activeTab === 'SOURCE'
                            ? 'Kode & Kelompok'
                            : activeTab === 'SP'
                              ? 'No SP & Source'
                              : activeTab === 'QUOTATION'
                                ? 'No SP & Quotation'
                                : 'Event & Tanggal'}
                        </th>
                        <th className="py-2 px-3 text-left">
                          {activeTab === 'BPH' ? 'Penerima & Produk' : 'Nama Activity'}
                        </th>
                        <th className="py-2 px-3 text-right whitespace-nowrap">
                          {activeTab === 'BPH' ? 'Basic / PPh / PPN' : 'Nominal'}
                        </th>
                        <th className="py-2 px-3 text-left">Keterangan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EEF2F7]">
                      {activeRows.map((row) => {
                        const bphTax =
                          activeTab === 'BPH' && row.basicPrice
                            ? calculateBphTaxBreakdown(row.basicPrice, row.pphRate || 5)
                            : null;
                        return (
                          <tr
                            key={`${activeTab}-${row.rowNumber}`}
                            className={
                              row.action === 'ERROR'
                                ? 'bg-[#FFF1F2]/60'
                                : row.action === 'CREATE'
                                  ? 'bg-[#ECFDF5]/40'
                                  : row.action === 'UPDATE'
                                    ? 'bg-[#EFF6FF]/40'
                                    : ''
                            }
                          >
                            <td className="py-2 px-3 font-mono text-[#64748B] whitespace-nowrap">
                              #{row.rowNumber}
                            </td>
                            <td className="py-2 px-3 whitespace-nowrap">
                              {row.action === 'CREATE' && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#ECFDF5] text-[#0F766E] font-bold">
                                  <CheckCircle2 className="w-3 h-3" /> Baru
                                </span>
                              )}
                              {row.action === 'UPDATE' && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#EFF6FF] text-[#1D4ED8] font-bold">
                                  <ArrowRightLeft className="w-3 h-3" /> Ubah
                                </span>
                              )}
                              {row.action === 'UNCHANGED' && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#F1F5F9] text-[#64748B] font-semibold">
                                  <Minus className="w-3 h-3" /> Sama
                                </span>
                              )}
                              {row.action === 'ERROR' && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FFF1F2] text-[#BE123C] font-bold">
                                  <AlertCircle className="w-3 h-3" /> Error
                                </span>
                              )}
                            </td>
                            <td className="py-2 px-3 whitespace-nowrap">
                              {activeTab === 'SOURCE' && (
                                <div>
                                  <div className="font-bold text-[#0F172A]">
                                    {row.budgetSourceCode || '(Auto)'} · Q{row.quarter ?? 1}
                                  </div>
                                  <div className="text-[11px] text-[#64748B]">
                                    {normalizeSourceCategory(row.sourceCategory) || 'Umum'}
                                  </div>
                                </div>
                              )}
                              {activeTab === 'SP' && (
                                <div>
                                  <div className="font-bold text-[#0F172A]">
                                    {row.spNumber || '—'}
                                  </div>
                                  <div className="text-[11px] text-[#64748B]">
                                    {row.budgetSourceCode || row.budgetSourceName || '—'}
                                  </div>
                                </div>
                              )}
                              {activeTab === 'QUOTATION' && (
                                <div>
                                  <div className="font-bold text-[#0F172A]">
                                    {row.spNumber || '—'}
                                  </div>
                                  <div className="text-[11px] text-[#64748B]">
                                    {row.quotationNumber || row.poNumber || '—'}
                                  </div>
                                </div>
                              )}
                              {activeTab === 'BPH' && (
                                <div>
                                  <div className="font-bold text-[#0F172A]">
                                    {row.activityName || '—'}
                                  </div>
                                  <div className="text-[11px] text-[#64748B]">
                                    {row.transactionDate || '—'}
                                  </div>
                                </div>
                              )}
                            </td>
                            <td className="py-2 px-3">
                              {activeTab === 'BPH' ? (
                                <div>
                                  <div className="font-semibold text-[#0F172A]">
                                    {row.recipientName || '—'}
                                  </div>
                                  <div className="text-[11px] text-[#64748B]">
                                    {row.productName || '—'} (Qty {row.qty ?? 1})
                                  </div>
                                </div>
                              ) : (
                                <div className="font-semibold text-[#0F172A]">
                                  {row.activityName || '—'}
                                </div>
                              )}
                            </td>
                            <td className="py-2 px-3 text-right font-bold text-[#0F172A] tabular-nums whitespace-nowrap">
                              {activeTab === 'BPH' && bphTax ? (
                                <div>
                                  <div>{formatRupiah(row.basicPrice ?? 0)}</div>
                                  <div className="text-[11px] font-normal text-[#B45309]">
                                    PPh {row.pphRate}%: {formatRupiah(bphTax.pphAmount)} · PPN:{' '}
                                    {formatRupiah(bphTax.ppnAmount)}
                                  </div>
                                </div>
                              ) : (
                                formatRupiah(row.amount)
                              )}
                            </td>
                            <td className="py-2 px-3 text-[#475569]">
                              {row.action === 'ERROR' ? (
                                <span className="font-semibold text-[#BE123C]">
                                  {row.errorMessage}
                                </span>
                              ) : (
                                row.quarterNote || row.reason || row.notes || 'Siap diproses'
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-6 text-center text-sm text-[#475569]">
              Klik <strong>Download 1 File Excel (4 Sheet)</strong> untuk mengunduh format data
              terintegrasi (<strong>Budget Approval</strong>, <strong>SP</strong>,{' '}
              <strong>Actual</strong>, dan <strong>BPH</strong>), ubah datanya di Excel, lalu unggah
              kembali file yang sama di sini.
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-[#DCE3EC] bg-[#F8FAFC] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-[#475569]">
            {parsedResult ? (
              <span>
                Total siap simpan:{' '}
                <strong className="text-[#0F766E]">{parsedResult.totalCreate} baru</strong> ·{' '}
                <strong className="text-[#1D4ED8]">{parsedResult.totalUpdate} ubah</strong>
                {parsedResult.totalErrors > 0 && (
                  <>
                    {' '}
                    · <strong className="text-[#E11D48]">{parsedResult.totalErrors} error</strong>{' '}
                    (baris error dilewati otomatis)
                  </>
                )}
              </span>
            ) : (
              <span>1 File Excel konsisten · 4 Sheet selalu mengikuti format yang sama</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isImporting}
              className="px-4 py-2 text-sm font-semibold text-[#475569] bg-white border border-[#CBD5E1] hover:bg-slate-50 rounded-xl cursor-pointer"
            >
              Tutup
            </button>
            <button
              type="button"
              onClick={() => void handleApplyAll()}
              disabled={!parsedResult || parsedResult.totalActionable === 0 || isImporting}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-bold text-white bg-[#0041C0] hover:bg-[#003299] disabled:opacity-45 rounded-xl cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              {isImporting
                ? 'Menyimpan 4 Sheet...'
                : `Terapkan Semua Perubahan (${parsedResult?.totalActionable ?? 0} baris)`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
