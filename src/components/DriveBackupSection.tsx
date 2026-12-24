import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CloudUpload,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FolderOpen,
  PencilLine,
  RefreshCw,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  DRIVE_BACKUP_FOLDER_NAME,
  DriveAuthExpiredError,
  downloadDriveFile,
  formatDriveFileSize,
  listDriveUploadHistory,
  renameDriveFile,
  type DriveUploadedFile,
} from '../lib/googleDrive';
import { formatDateTimeId } from '../utils/budgetMath';

interface DriveBackupSectionProps {
  user: User | null;
  driveAccessToken: string | null;
  driveAuthLoading: boolean;
  onConnectDrive: () => Promise<void>;
  onDriveTokenExpired: () => void;
  onBackupCurrentDataToDrive: () => Promise<DriveUploadedFile | null>;
  refreshSignal?: number;
  onNotice?: (type: 'success' | 'error', message: string) => void;
}

export function DriveBackupSection({
  user,
  driveAccessToken,
  driveAuthLoading,
  onConnectDrive,
  onDriveTokenExpired,
  onBackupCurrentDataToDrive,
  refreshSignal = 0,
  onNotice,
}: DriveBackupSectionProps) {
  const [files, setFiles] = useState<DriveUploadedFile[]>([]);
  const [loading, setLoading] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Explicit rename confirmation dialog state (required before mutating Drive files)
  const [renamingFile, setRenamingFile] = useState<DriveUploadedFile | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [renamingBusy, setRenamingBusy] = useState(false);

  const loadFiles = useCallback(async () => {
    if (!driveAccessToken) {
      setFiles([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const list = await listDriveUploadHistory(driveAccessToken);
      setFiles(list);
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) {
        onDriveTokenExpired();
        setError(err.message);
      } else {
        setError(
          err instanceof Error ? err.message : 'Gagal memuat daftar file dari Google Drive.'
        );
      }
    } finally {
      setLoading(false);
    }
  }, [driveAccessToken, onDriveTokenExpired]);

  useEffect(() => {
    void loadFiles();
  }, [loadFiles, refreshSignal]);

  const handleBackupNow = async () => {
    setBackingUp(true);
    setError(null);
    try {
      const uploaded = await onBackupCurrentDataToDrive();
      if (uploaded) {
        await loadFiles();
      }
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) {
        onDriveTokenExpired();
        setError(err.message);
      } else {
        setError(err instanceof Error ? err.message : 'Gagal mencadangkan file ke Google Drive.');
      }
    } finally {
      setBackingUp(false);
    }
  };

  const handleDownload = async (file: DriveUploadedFile) => {
    if (!driveAccessToken) return;
    setDownloadingId(file.id);
    setError(null);
    try {
      await downloadDriveFile(driveAccessToken, file.id, file.name);
      onNotice?.('success', `File "${file.name}" berhasil diunduh dari Google Drive.`);
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) {
        onDriveTokenExpired();
        setError(err.message);
      } else {
        setError(err instanceof Error ? err.message : 'Gagal mengunduh file dari Google Drive.');
      }
    } finally {
      setDownloadingId(null);
    }
  };

  const openRenameDialog = (file: DriveUploadedFile) => {
    setRenamingFile(file);
    setRenameDraft(file.name);
  };

  const handleConfirmRename = async () => {
    if (!renamingFile || !driveAccessToken) return;
    const trimmed = renameDraft.trim();
    if (!trimmed) return;
    setRenamingBusy(true);
    setError(null);
    try {
      const updated = await renameDriveFile(driveAccessToken, renamingFile.id, trimmed);
      setFiles((prev) =>
        prev.map((f) =>
          f.id === updated.id
            ? { ...f, name: updated.name, modifiedTime: updated.modifiedTime }
            : f
        )
      );
      onNotice?.(
        'success',
        `Nama file di Google Drive diubah menjadi "${updated.name}".`
      );
      setRenamingFile(null);
      setRenameDraft('');
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) {
        onDriveTokenExpired();
        setError(err.message);
      } else {
        setError(err instanceof Error ? err.message : 'Gagal mengubah nama file di Google Drive.');
      }
    } finally {
      setRenamingBusy(false);
    }
  };

  // Signed-out / token-not-active connect state (no fake or mocked Drive files)
  if (!driveAccessToken) {
    return (
      <section className="bg-white border border-[#DCE3EC] rounded-2xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-xl bg-[#ECFDF5] border border-[#99F6E4] text-[#0F766E] flex items-center justify-center shrink-0">
              <FolderOpen className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-display text-base font-extrabold text-[#0F172A]">
                Backup &amp; Riwayat Upload Google Drive
              </h3>
              <p className="text-xs sm:text-sm text-[#475569] mt-0.5 max-w-2xl">
                Hubungkan akun Google Anda (<strong>pgi.hilmi@gmail.com</strong>) agar setiap file
                Excel yang diunggah tersimpan otomatis ke folder{' '}
                <strong>{DRIVE_BACKUP_FOLDER_NAME}</strong>, lengkap dengan urutan waktu upload dan
                fitur ganti nama file.
              </p>
              {user && (
                <p className="text-xs font-semibold text-[#B45309] mt-1.5">
                  Akun Google ({user.email}) terdeteksi, namun izin akses sesi Google Drive perlu
                  diaktifkan kembali untuk sesi ini.
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => void onConnectDrive()}
            disabled={driveAuthLoading}
            className="inline-flex items-center justify-center gap-2.5 px-4 py-2.5 text-sm font-bold text-[#1F1F1F] bg-white border border-[#747775] hover:bg-[#F8FAFC] disabled:opacity-60 rounded-xl shadow-xs cursor-pointer whitespace-nowrap shrink-0"
          >
            <svg
              className="w-4 h-4 shrink-0"
              viewBox="0 0 48 48"
              aria-hidden="true"
            >
              <path
                fill="#EA4335"
                d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
              />
              <path
                fill="#4285F4"
                d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
              />
              <path
                fill="#FBBC05"
                d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
              />
              <path
                fill="#34A853"
                d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
              />
            </svg>
            <span>{driveAuthLoading ? 'Menghubungkan...' : 'Sign in with Google'}</span>
          </button>
        </div>

        {error && (
          <div className="rounded-xl bg-[#FFF1F2] border border-[#FECDD3] px-3.5 py-2.5 text-xs font-semibold text-[#BE123C] flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </section>
    );
  }

  const totalCount = files.length;

  return (
    <section className="bg-white border border-[#DCE3EC] rounded-2xl overflow-hidden">
      <div className="px-4 sm:px-5 py-4 border-b border-[#DCE3EC] bg-[#F8FAFC] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#0F766E]">
            <CheckCircle2 className="w-4 h-4" />
            Google Drive Terhubung · {user?.email || 'Akun Google'}
          </div>
          <h3 className="mt-0.5 font-display text-base font-extrabold text-[#0F172A]">
            Riwayat File Upload Google Drive ({DRIVE_BACKUP_FOLDER_NAME})
          </h3>
          <p className="text-xs text-[#64748B] mt-0.5">
            Diurutkan berdasarkan riwayat upload (#1 = upload paling awal, #{Math.max(1, totalCount)}{' '}
            = terbaru). Anda dapat mengunduh kembali atau mengganti nama file langsung di Drive.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleBackupNow()}
            disabled={backingUp}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-[#0D9488] hover:bg-[#0F766E] disabled:opacity-60 rounded-xl cursor-pointer whitespace-nowrap"
          >
            <CloudUpload className="w-3.5 h-3.5" />
            {backingUp ? 'Menyimpan ke Drive...' : 'Backup Data Sekarang ke Drive'}
          </button>
          <button
            type="button"
            onClick={() => void loadFiles()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-[#0041C0] bg-[#EEF4FF] border border-[#B8D0FF] hover:bg-[#DBEAFE] rounded-xl cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Muat Ulang
          </button>
        </div>
      </div>

      {error && (
        <div className="mx-4 mt-3 rounded-xl bg-[#FFF1F2] border border-[#FECDD3] px-3.5 py-2.5 text-xs font-semibold text-[#BE123C] flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-sm border-collapse">
          <thead>
            <tr className="bg-[#F8FAFC] border-b border-[#DCE3EC] text-xs font-bold uppercase tracking-wide text-[#475569]">
              <th className="py-2.5 px-4 text-left whitespace-nowrap">Urutan Upload</th>
              <th className="py-2.5 px-3 text-left">Nama File di Google Drive</th>
              <th className="py-2.5 px-3 text-left whitespace-nowrap">Waktu Upload</th>
              <th className="py-2.5 px-3 text-right whitespace-nowrap">Ukuran</th>
              <th className="py-2.5 px-4 text-right whitespace-nowrap">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EEF2F7]">
            {loading && files.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-8 text-center text-sm text-[#64748B]">
                  Memuat riwayat file dari Google Drive...
                </td>
              </tr>
            ) : files.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-10 text-center text-sm text-[#64748B]">
                  Belum ada file Excel tersimpan di folder{' '}
                  <strong>{DRIVE_BACKUP_FOLDER_NAME}</strong>. Upload file Excel atau klik{' '}
                  <strong>Backup Data Sekarang ke Drive</strong>.
                </td>
              </tr>
            ) : (
              files.map((file) => {
                const isLatest = file.uploadOrder === totalCount;
                const isFirst = file.uploadOrder === 1;
                return (
                  <tr key={file.id} className="hover:bg-[#F8FAFC] transition-colors">
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-md text-xs font-extrabold tabular-nums ${
                            isLatest
                              ? 'bg-[#EEF4FF] text-[#0041C0] border border-[#B8D0FF]'
                              : isFirst
                                ? 'bg-[#ECFDF5] text-[#0F766E] border border-[#99F6E4]'
                                : 'bg-[#F1F5F9] text-[#475569]'
                          }`}
                        >
                          Upload #{file.uploadOrder}
                        </span>
                        {isLatest && (
                          <span className="text-[11px] font-bold text-[#0041C0]">Terbaru</span>
                        )}
                        {!isLatest && isFirst && (
                          <span className="text-[11px] font-bold text-[#0F766E]">Paling Awal</span>
                        )}
                      </div>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="flex items-center gap-2 min-w-0">
                        <FileSpreadsheet className="w-4 h-4 text-[#0D9488] shrink-0" />
                        <span className="font-bold text-[#0F172A] truncate">{file.name}</span>
                      </div>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap text-xs font-semibold text-[#334155] tabular-nums">
                      {file.createdTime ? formatDateTimeId(file.createdTime) : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap text-xs text-[#64748B] tabular-nums">
                      {formatDriveFileSize(file.size)}
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openRenameDialog(file)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-[#334155] bg-white border border-[#CBD5E1] hover:bg-[#F8FAFC] rounded-lg cursor-pointer"
                        >
                          <PencilLine className="w-3.5 h-3.5" />
                          Rename
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDownload(file)}
                          disabled={downloadingId === file.id}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-[#0F766E] bg-[#ECFDF5] border border-[#99F6E4] hover:bg-[#D1FAE5] disabled:opacity-60 rounded-lg cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          {downloadingId === file.id ? '...' : 'Unduh'}
                        </button>
                        <a
                          href={file.webViewLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-bold text-[#0041C0] bg-[#EEF4FF] border border-[#B8D0FF] hover:bg-[#DBEAFE] rounded-lg"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          Drive
                        </a>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Explicit Rename Confirmation Modal (Required before mutating Drive file metadata) */}
      {renamingFile && (
        <div
          className="fixed inset-0 z-50 bg-[#0F172A]/45 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="drive-rename-title"
        >
          <div className="bg-white border border-[#DCE3EC] rounded-2xl w-full max-w-md shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#DCE3EC] bg-[#F8FAFC] flex items-center justify-between gap-2">
              <h4 id="drive-rename-title" className="font-display text-base font-extrabold text-[#0F172A]">
                Konfirmasi Ubah Nama File di Google Drive
              </h4>
              <button
                type="button"
                onClick={() => setRenamingFile(null)}
                disabled={renamingBusy}
                aria-label="Tutup dialog rename"
                className="p-1 text-[#64748B] hover:text-[#0F172A] rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] px-3.5 py-2.5 text-xs text-[#475569]">
                <div>File yang akan diubah di Google Drive:</div>
                <div className="font-bold text-[#0F172A] mt-0.5 break-all">{renamingFile.name}</div>
              </div>
              <div>
                <label
                  htmlFor="drive-rename-input"
                  className="block text-xs font-bold text-[#334155] mb-1"
                >
                  Nama File Baru (.xlsx)
                </label>
                <input
                  id="drive-rename-input"
                  type="text"
                  value={renameDraft}
                  onChange={(e) => setRenameDraft(e.target.value)}
                  placeholder="Contoh: FY2026_Upload_01_Revisi.xlsx"
                  className="w-full px-3.5 py-2 text-sm font-medium text-[#0F172A] bg-white border border-[#CBD5E1] focus:border-[#0041C0] rounded-xl outline-none"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setRenamingFile(null)}
                  disabled={renamingBusy}
                  className="px-4 py-2 text-xs font-bold text-[#475569] bg-white border border-[#CBD5E1] hover:bg-slate-50 rounded-xl cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={() => void handleConfirmRename()}
                  disabled={renamingBusy || !renameDraft.trim()}
                  className="px-4 py-2 text-xs font-bold text-white bg-[#0041C0] hover:bg-[#003299] disabled:opacity-60 rounded-xl cursor-pointer"
                >
                  {renamingBusy ? 'Menyimpan...' : 'Konfirmasi Rename'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
