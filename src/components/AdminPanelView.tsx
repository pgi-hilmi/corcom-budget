import { useCallback, useEffect, useMemo, useState } from 'react';
import {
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
import { formatDateTimeId } from '../utils/budgetMath';
import type { AdminSessionInfo } from './Sidebar';

export interface VisitLogItem {
  id: string;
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
}

interface AdminPanelViewProps {
  adminSession: AdminSessionInfo | null;
  onOpenAdminLogin: () => void;
  onSessionExpired: () => void;
}

export function AdminPanelView({
  adminSession,
  onOpenAdminLogin,
  onSessionExpired,
}: AdminPanelViewProps) {
  const [visits, setVisits] = useState<VisitLogItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deviceFilter, setDeviceFilter] = useState<
    'ALL' | 'Laptop / Desktop' | 'HP (Mobile)' | 'Tablet'
  >('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);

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
    for (const v of visits) {
      if (v.deviceType === 'Laptop / Desktop') laptopCount += 1;
      else mobileCount += 1;
      if (v.locationConsent === 'GRANTED' && v.latitude !== null && v.longitude !== null) {
        gpsCount += 1;
      }
      if (v.regionLabel) regions.add(v.regionLabel);
    }
    return {
      total: visits.length,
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
      return (
        v.deviceBrand.toLowerCase().includes(q) ||
        v.deviceModel.toLowerCase().includes(q) ||
        v.osName.toLowerCase().includes(q) ||
        v.browserName.toLowerCase().includes(q) ||
        v.regionLabel.toLowerCase().includes(q) ||
        v.timezone.toLowerCase().includes(q) ||
        v.adminUsername.toLowerCase().includes(q)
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
      {/* Header Banner */}
      <div className="bg-white border border-[#DCE3EC] rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#0041C0] uppercase tracking-wide">
            <ShieldCheck className="w-4 h-4" />
            Panel Khusus Admin · ID {adminSession.username}
          </div>
          <h2 className="mt-0.5 font-display text-lg font-extrabold text-[#0F172A]">
            Monitoring Pengunjung, Perangkat &amp; Wilayah Akses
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
            <span>Total Kunjungan</span>
            <Users className="w-4 h-4" />
          </div>
          <div className="mt-1.5 font-display text-2xl font-extrabold text-[#0F172A] tabular-nums">
            {stats.total}
          </div>
          <div className="text-xs text-[#475569] mt-0.5">Sesi akses tercatat</div>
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
                <th className="py-2.5 px-3 text-left whitespace-nowrap">Perangkat</th>
                <th className="py-2.5 px-3 text-left whitespace-nowrap">Brand &amp; Model</th>
                <th className="py-2.5 px-3 text-left whitespace-nowrap">OS / Browser</th>
                <th className="py-2.5 px-3 text-left whitespace-nowrap">Wilayah</th>
                <th className="py-2.5 px-4 text-left whitespace-nowrap">Lokasi Akurat</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF2F7]">
              {filteredVisits.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-sm text-[#64748B]">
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
                  return (
                    <tr key={v.id} className="hover:bg-[#F8FAFC]">
                      <td className="py-2.5 px-4 whitespace-nowrap text-xs font-semibold text-[#334155] tabular-nums">
                        {formatDateTimeId(v.visitedAt)}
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
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0F172A]">
                          <DeviceIcon className="w-4 h-4 text-[#2563EB] shrink-0" />
                          {v.deviceType}
                        </span>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="text-xs font-bold text-[#0F172A]">{v.deviceBrand}</div>
                        <div className="text-[11px] text-[#64748B]">
                          {v.deviceModel} · {v.screenSize}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="text-xs font-semibold text-[#334155]">{v.osName}</div>
                        <div className="text-[11px] text-[#64748B]">{v.browserName}</div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="text-xs font-bold text-[#0F172A]">{v.regionLabel}</div>
                        <div className="text-[11px] text-[#64748B]">{v.timezone}</div>
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        {hasCoords ? (
                          <div className="space-y-0.5">
                            <a
                              href={`https://www.openstreetmap.org/?mlat=${v.latitude}&mlon=${v.longitude}#map=15/${v.latitude}/${v.longitude}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-xs font-bold text-[#0F766E] hover:underline tabular-nums"
                            >
                              <MapPin className="w-3.5 h-3.5 shrink-0" />
                              {v.latitude?.toFixed(5)}, {v.longitude?.toFixed(5)}
                            </a>
                            {v.accuracyMeters !== null && (
                              <div className="text-[11px] text-[#64748B]">
                                Akurasi ±{v.accuracyMeters} m
                              </div>
                            )}
                          </div>
                        ) : v.locationConsent === 'DENIED' ? (
                          <span className="text-xs font-semibold text-[#B45309]">
                            Izin lokasi ditolak
                          </span>
                        ) : (
                          <span className="text-xs text-[#64748B]">
                            Zona waktu saja (belum izin GPS)
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
