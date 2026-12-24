import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Clock,
  ExternalLink,
  Eye,
  FolderOpen,
  Globe2,
  Laptop,
  Lock,
  MapPin,
  RefreshCw,
  Search,
  ShieldCheck,
  Smartphone,
  Tablet,
  Trash2,
  Users,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type { DriveUploadedFile } from '../lib/googleDrive';
import { formatDateTimeId } from '../utils/budgetMath';
import { DriveBackupSection } from './DriveBackupSection';
import type { AdminSessionInfo } from './Sidebar';

export interface VisitPageEventItem {
  view: string;
  label: string;
  openedAt: string;
}

export interface VisitLogItem {
  id: string;
  visitorKey?: string;
  visitCount?: number;
  visitedAt: string;
  updatedAt: string;
  role: 'NON_ADMIN' | 'ADMIN';
  adminUsername: string;
  deviceType: 'Laptop / Desktop' | 'HP (Mobile)' | 'Tablet';
  deviceBrand: string;
  deviceModel: string;
  osName: string;
  browserName: string;
  screenSize: string;
  timezone: string;
  regionLabel: string;
  language: string;
  locationConsent: 'NOT_REQUESTED' | 'GRANTED' | 'DENIED';
  latitude: number | null;
  longitude: number | null;
  accuracyMeters: number | null;
  pagePath: string;
  pagesViewed?: VisitPageEventItem[];
}

interface AdminPanelViewProps {
  adminSession: AdminSessionInfo | null;
  onOpenAdminLogin: () => void;
  onSessionExpired: () => void;
  user: User | null;
  driveAccessToken: string | null;
  driveAuthLoading: boolean;
  onConnectDrive: () => Promise<void>;
  onDriveTokenExpired: () => void;
  onBackupCurrentDataToDrive: () => Promise<DriveUploadedFile | null>;
  driveRefreshSignal?: number;
  onNotice?: (type: 'success' | 'error', message: string) => void;
}

export function AdminPanelView({
  adminSession,
  onOpenAdminLogin,
  onSessionExpired,
  user,
  driveAccessToken,
  driveAuthLoading,
  onConnectDrive,
  onDriveTokenExpired,
  onBackupCurrentDataToDrive,
  driveRefreshSignal = 0,
  onNotice,
}: AdminPanelViewProps) {
  const [adminSubTab, setAdminSubTab] = useState<'visitors' | 'drive'>('visitors');
  const [visits, setVisits] = useState<VisitLogItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deviceFilter, setDeviceFilter] = useState<
    'ALL' | 'Laptop / Desktop' | 'HP (Mobile)' | 'Tablet'
  >('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [expandedVisitIds, setExpandedVisitIds] = useState<Set<string>>(() => new Set());

  const toggleExpandVisit = (visitId: string) => {
    setExpandedVisitIds((prev) => {
      const next = new Set(prev);
      if (next.has(visitId)) next.delete(visitId);
      else next.add(visitId);
      return next;
    });
  };

  const fetchVisits = useCallback(async () => {
    if (!adminSession?.token) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/visits', {
        headers: { Authorization: `Bearer ${adminSession.token}` },
        cache: 'no-store',
      });
      if (res.status === 401) {
        onSessionExpired();
        setError('Sesi Admin telah berakhir. Silakan login kembali.');
        return;
      }
      if (!res.ok) {
        throw new Error('Gagal memuat log akses pengunjung.');
      }
      const data = (await res.json()) as { visits?: VisitLogItem[] };
      setVisits(Array.isArray(data.visits) ? data.visits : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data pengunjung.');
    } finally {
      setLoading(false);
    }
  }, [adminSession?.token, onSessionExpired]);

  useEffect(() => {
    if (adminSession?.token) {
      void fetchVisits();
    }
  }, [adminSession?.token, fetchVisits]);

  const handleClearVisits = async () => {
    if (!adminSession?.token) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/visits', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminSession.token}` },
      });
      if (res.status === 401) {
        onSessionExpired();
        return;
      }
      if (!res.ok) throw new Error('Gagal menghapus log akses.');
      setVisits([]);
      setConfirmClear(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membersihkan log.');
    } finally {
      setLoading(false);
    }
  };

  const stats = useMemo(() => {
    let laptopCount = 0;
    let mobileCount = 0;
    let gpsCount = 0;
    const regions = new Set<string>();
    const uniqueVisitors = new Set<string>();
    for (const v of visits) {
      if (v.deviceType === 'Laptop / Desktop') laptopCount += 1;
      else mobileCount += 1;
      if (v.locationConsent === 'GRANTED' && v.latitude !== null && v.longitude !== null) {
        gpsCount += 1;
      }
      if (v.regionLabel) regions.add(v.regionLabel);
      uniqueVisitors.add(v.visitorKey || v.id);
    }
    return {
      total: visits.length,
      uniqueCount: uniqueVisitors.size,
      laptopCount,
      mobileCount,
      gpsCount,
      regionCount: regions.size,
    };
  }, [visits]);

  const filteredVisits = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return visits.filter((v) => {
      if (deviceFilter !== 'ALL' && v.deviceType !== deviceFilter) return false;
      if (!q) return true;
      const pagesText = (v.pagesViewed || []).map((p) => p.label.toLowerCase()).join(' ');
      return (
        v.deviceBrand.toLowerCase().includes(q) ||
        v.deviceModel.toLowerCase().includes(q) ||
        v.osName.toLowerCase().includes(q) ||
        v.browserName.toLowerCase().includes(q) ||
        v.regionLabel.toLowerCase().includes(q) ||
        v.timezone.toLowerCase().includes(q) ||
        v.adminUsername.toLowerCase().includes(q) ||
        pagesText.includes(q)
      );
    });
  }, [visits, deviceFilter, searchQuery]);

  if (!adminSession) {
    return (
      <div className="bg-white border border-[#DCE3EC] rounded-2xl p-8 text-center max-w-lg mx-auto">
        <div className="w-12 h-12 rounded-2xl bg-[#EEF4FF] text-[#0041C0] flex items-center justify-center mx-auto mb-3">
          <Lock className="w-6 h-6" />
        </div>
        <h2 className="font-display text-lg font-extrabold text-[#0F172A]">
          Verifikasi Login Admin Diperlukan
        </h2>
        <p className="text-sm text-[#475569] mt-1.5">
          Untuk membuka log pengunjung, perangkat, wilayah, dan koordinat lokasi akurat pada Panel
          Admin, silakan masuk menggunakan akun Admin server.
        </p>
        <button
          type="button"
          onClick={onOpenAdminLogin}
          className="mt-4 inline-flex items-center gap-2 px-4 py-2.5 text-sm font-bold text-white bg-[#0041C0] hover:bg-[#003299] rounded-xl cursor-pointer"
        >
          <ShieldCheck className="w-4 h-4" />
          Login Admin Server
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Sub-Tab Switcher: Pengunjung & GPS vs Google Drive Backup */}
      <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-white border border-[#DCE3EC] rounded-xl shadow-xs">
        <button
          type="button"
          onClick={() => setAdminSubTab('visitors')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-extrabold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
            adminSubTab === 'visitors'
              ? 'bg-[#0041C0] text-white shadow-xs'
              : 'text-[#475569] hover:text-[#0F172A]'
          }`}
        >
          <MapPin className="w-3.5 h-3.5" />
          Pengunjung &amp; Lokasi GPS
        </button>
        <button
          type="button"
          onClick={() => setAdminSubTab('drive')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-extrabold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
            adminSubTab === 'drive'
              ? 'bg-[#0D9488] text-white shadow-xs'
              : 'text-[#475569] hover:text-[#0F172A]'
          }`}
        >
          <FolderOpen className="w-3.5 h-3.5" />
          Google Drive Backup &amp; Riwayat Upload
        </button>
      </div>

      {adminSubTab === 'drive' ? (
        <DriveBackupSection
          user={user}
          driveAccessToken={driveAccessToken}
          driveAuthLoading={driveAuthLoading}
          onConnectDrive={onConnectDrive}
          onDriveTokenExpired={onDriveTokenExpired}
          onBackupCurrentDataToDrive={onBackupCurrentDataToDrive}
          refreshSignal={driveRefreshSignal}
          onNotice={onNotice}
        />
      ) : (
        <>
          {/* Header Banner */}
          <div className="bg-white border border-[#DCE3EC] rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div>
              <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#0041C0] uppercase tracking-wide">
                <ShieldCheck className="w-4 h-4" />
                Panel Khusus Admin · ID {adminSession.username}
              </div>
              <h2 className="mt-0.5 font-display text-lg font-extrabold text-[#0F172A]">
                Monitoring Pengunjung, Perangkat &amp; Lokasi GPS Akurat
              </h2>
          <p className="text-xs text-[#64748B] mt-0.5">
            Tipe perangkat, brand/OS, browser, dan wilayah zona waktu tercatat otomatis saat website
            dibuka. Koordinat GPS akurat tercatat bila pengunjung memberikan izin lokasi browser.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void fetchVisits()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-[#0041C0] bg-[#EEF4FF] border border-[#B8D0FF] hover:bg-[#DBEAFE] rounded-xl cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Muat Ulang
          </button>
          {confirmClear ? (
            <div className="inline-flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleClearVisits()}
                disabled={loading}
                className="px-3 py-2 text-xs font-bold text-white bg-[#E11D48] hover:bg-[#BE123C] rounded-xl cursor-pointer whitespace-nowrap"
              >
                Konfirmasi Hapus Semua
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="px-3 py-2 text-xs font-semibold text-[#475569] bg-white border border-[#CBD5E1] rounded-xl cursor-pointer whitespace-nowrap"
              >
                Batal
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              disabled={visits.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-[#BE123C] bg-[#FFF1F2] border border-[#FECDD3] hover:bg-rose-100 disabled:opacity-45 rounded-xl cursor-pointer whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Bersihkan Log
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-xl bg-[#FFF1F2] border border-[#FECDD3] px-4 py-3 text-sm font-semibold text-[#BE123C]">
          {error}
        </div>
      )}

      {/* 4 Compact Visitor KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        <div className="bg-[#EEF4FF] border border-[#C7DCFF] rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs font-extrabold text-[#0041C0]">
            <span>Total Akses &amp; Pengunjung</span>
            <Users className="w-4 h-4" />
          </div>
          <div className="mt-1.5 font-display text-2xl font-extrabold text-[#0F172A] tabular-nums">
            {stats.total}
          </div>
          <div className="text-xs text-[#475569] mt-0.5">
            {stats.uniqueCount} perangkat/pengunjung unik
          </div>
        </div>

        <div className="bg-[#ECFDF5] border border-[#99F6E4] rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs font-extrabold text-[#0F766E]">
            <span>Laptop vs HP / Tablet</span>
            <Laptop className="w-4 h-4" />
          </div>
          <div className="mt-1.5 font-display text-2xl font-extrabold text-[#0F172A] tabular-nums">
            {stats.laptopCount} / {stats.mobileCount}
          </div>
          <div className="text-xs text-[#0F766E] mt-0.5">
            {stats.laptopCount} Laptop · {stats.mobileCount} HP/Tablet
          </div>
        </div>

        <div className="bg-[#F5F3FF] border border-[#DDD6FE] rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs font-extrabold text-[#6D28D9]">
            <span>Wilayah Terdeteksi</span>
            <Globe2 className="w-4 h-4" />
          </div>
          <div className="mt-1.5 font-display text-2xl font-extrabold text-[#0F172A] tabular-nums">
            {stats.regionCount}
          </div>
          <div className="text-xs text-[#6D28D9] mt-0.5">Zona waktu / wilayah unik</div>
        </div>

        <div className="bg-[#FFFBEB] border border-[#FDE68A] rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs font-extrabold text-[#B45309]">
            <span>Lokasi Akurat (GPS)</span>
            <MapPin className="w-4 h-4" />
          </div>
          <div className="mt-1.5 font-display text-2xl font-extrabold text-[#0F172A] tabular-nums">
            {stats.gpsCount}
          </div>
          <div className="text-xs text-[#B45309] mt-0.5">Pengunjung mengizinkan GPS</div>
        </div>
      </div>

      {/* Filter Bar + Visitor Table */}
      <section className="bg-white border border-[#DCE3EC] rounded-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-[#DCE3EC] bg-[#F8FAFC] flex flex-col md:flex-row md:items-center md:justify-between gap-2.5">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#E2E8F0]/60 rounded-xl">
            {(['ALL', 'Laptop / Desktop', 'HP (Mobile)', 'Tablet'] as const).map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => setDeviceFilter(type)}
                className={`px-3 py-1 text-xs font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                  deviceFilter === type
                    ? 'bg-[#0041C0] text-white'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                {type === 'ALL' ? 'Semua Perangkat' : type}
              </button>
            ))}
          </div>

          <div className="relative w-full md:w-72">
            <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari brand, wilayah, OS, browser..."
              className="w-full pl-9 pr-3 py-1.5 text-xs font-medium text-[#0F172A] bg-white border border-[#CBD5E1] focus:border-[#0041C0] rounded-xl outline-none"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="bg-[#F8FAFC] border-b border-[#DCE3EC] text-xs font-bold uppercase tracking-wide text-[#475569]">
                <th className="py-2.5 px-4 text-left whitespace-nowrap">Waktu Akses</th>
                <th className="py-2.5 px-3 text-left whitespace-nowrap">Peran</th>
                <th className="py-2.5 px-3 text-center whitespace-nowrap">Akses ke-</th>
                <th className="py-2.5 px-3 text-left whitespace-nowrap">Perangkat &amp; Brand</th>
                <th className="py-2.5 px-3 text-left whitespace-nowrap">Wilayah &amp; GPS</th>
                <th className="py-2.5 px-4 text-left whitespace-nowrap">Halaman Dibuka (Klik detail)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF2F7]">
              {filteredVisits.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-sm text-[#64748B]">
                    {loading ? 'Memuat log akses...' : 'Belum ada data kunjungan yang sesuai.'}
                  </td>
                </tr>
              ) : (
                filteredVisits.map((v) => {
                  const DeviceIcon =
                    v.deviceType === 'HP (Mobile)'
                      ? Smartphone
                      : v.deviceType === 'Tablet'
                        ? Tablet
                        : Laptop;
                  const hasCoords =
                    v.locationConsent === 'GRANTED' &&
                    v.latitude !== null &&
                    v.longitude !== null;
                  const pages = v.pagesViewed && v.pagesViewed.length > 0
                    ? v.pagesViewed
                    : [{ view: 'overview', label: 'Ringkasan', openedAt: v.visitedAt }];
                  const uniqueLabels = Array.from(new Set(pages.map((p) => p.label)));
                  const isExpanded = expandedVisitIds.has(v.id);
                  const accessNum = v.visitCount && v.visitCount > 0 ? v.visitCount : 1;

                  return (
                    <Fragment key={v.id}>
                      <tr className="hover:bg-[#F8FAFC] transition-colors">
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <div className="text-xs font-bold text-[#0F172A] tabular-nums">
                            {formatDateTimeId(v.visitedAt)}
                          </div>
                          <div className="text-[11px] text-[#64748B]">
                            {v.osName} · {v.browserName}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          {v.role === 'ADMIN' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#EEF4FF] text-[#0041C0] text-xs font-bold">
                              Admin {v.adminUsername ? `(${v.adminUsername})` : ''}
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#F1F5F9] text-[#475569] text-xs font-semibold">
                              Non-Admin
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-center whitespace-nowrap">
                          <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-md bg-[#ECFDF5] border border-[#A7F3D0] text-[#0F766E] text-xs font-extrabold tabular-nums">
                            {accessNum}x akses
                          </span>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0F172A]">
                            <DeviceIcon className="w-4 h-4 text-[#2563EB] shrink-0" />
                            <span>{v.deviceType}</span>
                            <span className="text-[#94A3B8]">·</span>
                            <span className="text-[#1E40AF]">{v.deviceBrand}</span>
                          </div>
                          <div className="text-[11px] text-[#64748B]">
                            {v.deviceModel} · {v.screenSize}
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="text-xs font-bold text-[#0F172A]">{v.regionLabel}</div>
                          {hasCoords && v.latitude !== null && v.longitude !== null ? (
                            <div className="mt-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono font-bold text-[#0F172A] tabular-nums">
                                <span>
                                  {v.latitude.toFixed(6)}, {v.longitude.toFixed(6)}
                                </span>
                                {v.accuracyMeters !== null && (
                                  <span
                                    className={`font-sans px-1.5 py-0.5 rounded font-extrabold text-[10px] ${
                                      v.accuracyMeters <= 5
                                        ? 'bg-[#ECFDF5] text-[#0F766E] border border-[#99F6E4]'
                                        : v.accuracyMeters <= 25
                                          ? 'bg-[#EFF6FF] text-[#1D4ED8] border border-[#BFDBFE]'
                                          : 'bg-[#FFFBEB] text-[#B45309] border border-[#FDE68A]'
                                    }`}
                                  >
                                    ±{v.accuracyMeters}m
                                  </span>
                                )}
                              </div>
                              <a
                                href={`https://www.google.com/maps?q=${encodeURIComponent(
                                  `${v.latitude},${v.longitude}`
                                )}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#EEF4FF] border border-[#B8D0FF] text-[11px] font-bold text-[#0041C0] hover:bg-[#DBEAFE] transition-colors"
                              >
                                <MapPin className="w-3 h-3 shrink-0" />
                                Buka Google Maps
                                <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                              </a>
                            </div>
                          ) : (
                            <div className="text-[11px] text-[#64748B]">
                              {v.timezone}
                              {v.locationConsent === 'DENIED' ? ' · GPS ditolak' : ''}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-4">
                          <button
                            type="button"
                            onClick={() => toggleExpandVisit(v.id)}
                            aria-expanded={isExpanded}
                            className="w-full text-left inline-flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#F8FAFC] hover:bg-[#EEF4FF] border border-[#E2E8F0] transition-colors cursor-pointer"
                          >
                            <span className="flex items-center gap-1.5 min-w-0">
                              <Eye className="w-3.5 h-3.5 text-[#7C3AED] shrink-0" />
                              <span className="text-xs font-bold text-[#1E293B] truncate">
                                {uniqueLabels.slice(0, 2).join(', ')}
                                {uniqueLabels.length > 2 ? ` +${uniqueLabels.length - 2}` : ''}
                              </span>
                            </span>
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0041C0] shrink-0">
                              <span>{pages.length} log</span>
                              {isExpanded ? (
                                <ChevronDown className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5" />
                              )}
                            </span>
                          </button>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr className="bg-[#F8FAFC]">
                          <td colSpan={6} className="px-5 py-3 border-t border-[#E2E8F0]">
                            <div className="flex items-center justify-between gap-2 mb-2">
                              <span className="text-xs font-extrabold text-[#334155]">
                                Jejak Menu &amp; Halaman Dibuka ({pages.length} aktivitas)
                              </span>
                              <span className="text-[11px] text-[#64748B]">
                                Terakhir aktif: {formatDateTimeId(v.updatedAt)}
                              </span>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {pages.map((ev, idx) => (
                                <div
                                  key={`${v.id}-ev-${idx}`}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-[#DCE3EC] text-xs"
                                >
                                  <span className="font-extrabold text-[#0041C0] tabular-nums">
                                    #{idx + 1}
                                  </span>
                                  <span className="font-bold text-[#0F172A]">{ev.label}</span>
                                  <span className="inline-flex items-center gap-0.5 text-[11px] text-[#64748B] tabular-nums">
                                    <Clock className="w-3 h-3" />
                                    {new Date(ev.openedAt).toLocaleTimeString('id-ID', {
                                      hour: '2-digit',
                                      minute: '2-digit',
                                      second: '2-digit',
                                    })}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
        </>
      )}
    </div>
  );
}
