import { useEffect, useState, type FormEvent } from 'react';
import { AlertCircle, Eye, EyeOff, KeyRound, Lock, ShieldCheck, X } from 'lucide-react';
import { PanasonicLogo } from './PanasonicLogo';
import type { AdminSessionInfo } from './Sidebar';

interface AdminLoginModalProps {
  open: boolean;
  onClose: () => void;
  onAuthenticated: (session: AdminSessionInfo) => void;
}

interface AdminStatusResponse {
  configured: boolean;
  needsSetup: boolean;
  source: 'env' | 'claimed' | 'none';
}

export function AdminLoginModal({ open, onClose, onAuthenticated }: AdminLoginModalProps) {
  const [statusLoading, setStatusLoading] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setError(null);
    setPassword('');
    setCapsLockOn(false);
    setStatusLoading(true);
    fetch('/api/admin/status', { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) throw new Error('Gagal memeriksa status server Admin.');
        return (await res.json()) as AdminStatusResponse;
      })
      .then((data) => {
        if (!active) return;
        setNeedsSetup(Boolean(data.needsSetup));
      })
      .catch(() => {
        if (!active) return;
        setNeedsSetup(false);
      })
      .finally(() => {
        if (active) setStatusLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open]);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmedUser = username.trim();
    const trimmedPass = password.trim();
    if (!trimmedUser || !trimmedPass) {
      setError('Username dan password Admin wajib diisi.');
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = needsSetup ? '/api/admin/bootstrap' : '/api/admin/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: trimmedUser, password: trimmedPass }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        token?: string;
        username?: string;
        error?: string;
        needsSetup?: boolean;
      };

      if (!res.ok) {
        if (data.needsSetup) setNeedsSetup(true);
        if (data.error) {
          setError(data.error);
        } else if (res.status === 401) {
          setError('Username atau password Admin tidak sesuai. Periksa huruf besar/kecil password Anda.');
        } else {
          setError(
            `Layanan autentikasi server belum merespons dengan benar (HTTP ${res.status}). Silakan muat ulang halaman lalu coba lagi.`
          );
        }
        return;
      }

      if (!data.token || !data.username) {
        setError('Respons server tidak lengkap.');
        return;
      }

      onAuthenticated({ token: data.token, username: data.username });
      setPassword('');
      onClose();
    } catch {
      setError('Tidak dapat terhubung ke server autentikasi Admin.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0F172A]/45 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-login-title"
    >
      <div className="bg-white border border-[#DCE3EC] rounded-2xl w-full max-w-md shadow-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#DCE3EC] bg-[#F8FAFC] flex items-center justify-between gap-3">
          <div>
            <PanasonicLogo compact />
            <h2
              id="admin-login-title"
              className="mt-1 font-display text-base font-extrabold text-[#0F172A]"
            >
              {needsSetup ? 'Aktivasi Akun Admin Pertama Kali' : 'Login Admin Corcom Budget'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog login admin"
            className="p-1.5 text-[#64748B] hover:text-[#0F172A] rounded-lg cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {statusLoading ? (
            <div className="py-6 text-center text-sm text-[#64748B]">
              Memeriksa status autentikasi server...
            </div>
          ) : (
            <>
              <div className="rounded-xl bg-[#EEF4FF] border border-[#C7DCFF] px-3.5 py-2.5 text-xs text-[#1E3A8A] leading-relaxed">
                {needsSetup ? (
                  <>
                    <div className="font-bold flex items-center gap-1.5 mb-0.5">
                      <KeyRound className="w-3.5 h-3.5 shrink-0" />
                      Pengaturan Awal Akun Admin
                    </div>
                    Tentukan Username dan Password Admin untuk mengaktifkan akses edit, upload
                    Excel, dan Panel Admin. Kredensial disimpan terenkripsi (hash) di server. Anda
                    juga dapat mengaturnya melalui variabel environment{' '}
                    <strong>ADMIN_USERNAME</strong> &amp; <strong>ADMIN_PASSWORD</strong>.
                  </>
                ) : (
                  <>
                    <div className="font-bold flex items-center gap-1.5 mb-0.5">
                      <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                      Akses Khusus Admin
                    </div>
                    Masuk sebagai Admin untuk membuka fitur upload Excel, tambah/ubah data, reset,
                    dan melihat Panel Admin. Tanpa login, dashboard tetap bisa dilihat dalam mode
                    Non-Admin.
                  </>
                )}
              </div>

              {error && (
                <div className="rounded-xl bg-[#FFF1F2] border border-[#FECDD3] px-3.5 py-2.5 text-xs font-semibold text-[#BE123C] flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <div className="space-y-3">
                <div>
                  <label
                    htmlFor="admin-username-input"
                    className="block text-xs font-bold text-[#334155] mb-1"
                  >
                    Username Admin
                  </label>
                  <input
                    id="admin-username-input"
                    type="text"
                    autoComplete="off"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    value={username}
                    onChange={(e) => {
                      setUsername(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder="Masukkan ID / username admin"
                    className="w-full px-3.5 py-2.5 text-sm font-medium text-[#0F172A] bg-white border border-[#CBD5E1] focus:border-[#0041C0] focus:ring-2 focus:ring-[#0041C0]/20 rounded-xl outline-none"
                    required
                  />
                </div>

                <div>
                  <label
                    htmlFor="admin-password-input"
                    className="block text-xs font-bold text-[#334155] mb-1"
                  >
                    Password Admin
                  </label>
                  <div className="relative">
                    <input
                      id="admin-password-input"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        if (error) setError(null);
                      }}
                      onKeyUp={(e) => setCapsLockOn(Boolean(e.getModifierState?.('CapsLock')))}
                      onKeyDown={(e) => setCapsLockOn(Boolean(e.getModifierState?.('CapsLock')))}
                      placeholder="Masukkan password admin (huruf kecil/besar berpengaruh)"
                      className="w-full pl-3.5 pr-10 py-2.5 text-sm font-medium text-[#0F172A] bg-white border border-[#CBD5E1] focus:border-[#0041C0] focus:ring-2 focus:ring-[#0041C0]/20 rounded-xl outline-none"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#64748B] hover:text-[#0F172A] rounded-md cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {capsLockOn && (
                    <div className="mt-1.5 text-xs font-semibold text-[#B45309] bg-[#FFFBEB] border border-[#FDE68A] rounded-lg px-2.5 py-1">
                      Caps Lock sedang aktif — password membedakan huruf besar dan huruf kecil.
                    </div>
                  )}
                </div>
              </div>

              <div className="pt-1 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-sm font-semibold text-[#475569] bg-white border border-[#CBD5E1] hover:bg-slate-50 rounded-xl cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-bold text-white bg-[#0041C0] hover:bg-[#003299] disabled:opacity-60 rounded-xl cursor-pointer"
                >
                  <Lock className="w-4 h-4" />
                  {submitting
                    ? 'Memverifikasi...'
                    : needsSetup
                      ? 'Aktifkan & Masuk Admin'
                      : 'Masuk Admin'}
                </button>
              </div>
            </>
          )}
        </form>
      </div>
    </div>
  );
}
