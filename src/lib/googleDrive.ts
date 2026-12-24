export interface DriveUploadedFile {
  id: string;
  name: string;
  createdTime: string;
  modifiedTime: string;
  size: number;
  webViewLink: string;
  uploadOrder: number; // 1 = earliest uploaded file, N = latest uploaded file
}

export const DRIVE_BACKUP_FOLDER_NAME = 'Corcom Budget Monitor Uploads';
const EXCEL_MIME =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export class DriveAuthExpiredError extends Error {
  constructor(message = 'Sesi Google Drive berakhir. Silakan hubungkan ulang Google Drive.') {
    super(message);
    this.name = 'DriveAuthExpiredError';
  }
}

function sanitizeDriveFileName(raw: string): string {
  const cleaned = raw
    .replace(/[\\/:*?"<>|\u0000-\u001F]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  const base = cleaned || 'Corcom-Budget-Upload';
  return base.toLowerCase().endsWith('.xlsx') ? base : `${base}.xlsx`;
}

export function formatDriveFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

async function driveFetch(url: string, accessToken: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.headers ?? {}),
    },
  });
  if (res.status === 401) {
    throw new DriveAuthExpiredError();
  }
  return res;
}

export async function ensureCorcomDriveFolder(accessToken: string): Promise<string> {
  const escapedName = DRIVE_BACKUP_FOLDER_NAME.replace(/'/g, "\\'");
  const q = encodeURIComponent(
    `name = '${escapedName}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
  );
  const searchRes = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&orderBy=createdTime%20asc`,
    accessToken
  );
  if (!searchRes.ok) {
    throw new Error(`Gagal memeriksa folder Google Drive (HTTP ${searchRes.status}).`);
  }
  const searchData = (await searchRes.json()) as { files?: { id: string; name: string }[] };
  if (searchData.files && searchData.files.length > 0) {
    return searchData.files[0].id;
  }

  const createRes = await driveFetch(
    'https://www.googleapis.com/drive/v3/files?fields=id,name',
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: DRIVE_BACKUP_FOLDER_NAME,
        mimeType: 'application/vnd.google-apps.folder',
      }),
    }
  );
  if (!createRes.ok) {
    throw new Error(`Gagal membuat folder backup di Google Drive (HTTP ${createRes.status}).`);
  }
  const created = (await createRes.json()) as { id: string };
  return created.id;
}

export async function uploadExcelToGoogleDrive(
  accessToken: string,
  params: {
    fileName: string;
    buffer: ArrayBuffer | Uint8Array;
    description?: string;
  }
): Promise<DriveUploadedFile> {
  const folderId = await ensureCorcomDriveFolder(accessToken);
  const safeName = sanitizeDriveFileName(params.fileName);

  const metadata = {
    name: safeName,
    parents: [folderId],
    mimeType: EXCEL_MIME,
    description: params.description || 'Backup data Excel Corcom Budget Monitor',
  };

  const form = new FormData();
  form.append(
    'metadata',
    new Blob([JSON.stringify(metadata)], { type: 'application/json; charset=UTF-8' })
  );
  const binaryPart: BlobPart =
    params.buffer instanceof Uint8Array
      ? new Uint8Array(params.buffer)
      : new Uint8Array(params.buffer);
  form.append('file', new Blob([binaryPart], { type: EXCEL_MIME }), safeName);

  const res = await driveFetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,createdTime,modifiedTime,size,webViewLink',
    accessToken,
    {
      method: 'POST',
      body: form,
    }
  );

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(
      `Gagal menyimpan file ke Google Drive (HTTP ${res.status})${errText ? `: ${errText.slice(0, 120)}` : ''}`
    );
  }

  const raw = (await res.json()) as {
    id: string;
    name: string;
    createdTime?: string;
    modifiedTime?: string;
    size?: string;
    webViewLink?: string;
  };
  return {
    id: raw.id,
    name: raw.name,
    createdTime: raw.createdTime || new Date().toISOString(),
    modifiedTime: raw.modifiedTime || raw.createdTime || new Date().toISOString(),
    size: Number(raw.size || 0),
    webViewLink: raw.webViewLink || `https://drive.google.com/file/d/${raw.id}/view`,
    uploadOrder: 1,
  };
}

export async function listDriveUploadHistory(accessToken: string): Promise<DriveUploadedFile[]> {
  const folderId = await ensureCorcomDriveFolder(accessToken);
  const q = encodeURIComponent(`'${folderId}' in parents and trashed = false`);
  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=createdTime%20asc&pageSize=100&fields=files(id,name,createdTime,modifiedTime,size,webViewLink)`,
    accessToken
  );
  if (!res.ok) {
    throw new Error(`Gagal memuat riwayat file Google Drive (HTTP ${res.status}).`);
  }
  const data = (await res.json()) as {
    files?: {
      id: string;
      name: string;
      createdTime?: string;
      modifiedTime?: string;
      size?: string;
      webViewLink?: string;
    }[];
  };

  const chronological = (data.files ?? []).map((f, index) => ({
    id: f.id,
    name: f.name,
    createdTime: f.createdTime || '',
    modifiedTime: f.modifiedTime || f.createdTime || '',
    size: Number(f.size || 0),
    webViewLink: f.webViewLink || `https://drive.google.com/file/d/${f.id}/view`,
    uploadOrder: index + 1,
  }));

  // Return newest first while preserving chronological uploadOrder (#1 = earliest, #N = latest)
  return chronological.reverse();
}

export async function renameDriveFile(
  accessToken: string,
  fileId: string,
  newName: string
): Promise<DriveUploadedFile> {
  const safeName = sanitizeDriveFileName(newName);
  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,name,createdTime,modifiedTime,size,webViewLink`,
    accessToken,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: safeName }),
    }
  );
  if (!res.ok) {
    throw new Error(`Gagal mengubah nama file di Google Drive (HTTP ${res.status}).`);
  }
  const raw = (await res.json()) as {
    id: string;
    name: string;
    createdTime?: string;
    modifiedTime?: string;
    size?: string;
    webViewLink?: string;
  };
  return {
    id: raw.id,
    name: raw.name,
    createdTime: raw.createdTime || '',
    modifiedTime: raw.modifiedTime || new Date().toISOString(),
    size: Number(raw.size || 0),
    webViewLink: raw.webViewLink || `https://drive.google.com/file/d/${raw.id}/view`,
    uploadOrder: 1,
  };
}

export async function downloadDriveFile(
  accessToken: string,
  fileId: string,
  fileName: string
): Promise<void> {
  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
    accessToken
  );
  if (!res.ok) {
    throw new Error(`Gagal mengunduh file dari Google Drive (HTTP ${res.status}).`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = sanitizeDriveFileName(fileName);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
