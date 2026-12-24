import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';

const IS_VERCEL = Boolean(process.env.VERCEL);

// Safe confined data directory for runtime persistence (uses /tmp on Vercel serverless)
const DATA_DIR = IS_VERCEL
  ? path.resolve('/tmp', 'corcom-budget-data')
  : path.resolve(process.cwd(), '.data');
const AUTH_FILE = path.resolve(DATA_DIR, 'admin-auth.json');
const VISITS_FILE = path.resolve(DATA_DIR, 'visit-logs.json');

function ensureConfinedPath(targetPath: string): string {
  const resolved = path.resolve(targetPath);
  if (!resolved.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid storage path outside confined data directory.');
  }
  return resolved;
}

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
}

interface StoredAdminCredential {
  username: string;
  salt: string;
  hash: string;
  createdAt: string;
}

export interface VisitPageEvent {
  view: string;
  label: string;
  openedAt: string;
}

export interface VisitLogRecord {
  id: string;
  visitorKey: string;
  visitCount: number;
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
  pagesViewed: VisitPageEvent[];
}

interface StoredVisitRecord extends VisitLogRecord {
  visitTokenHash: string;
}

function getEnvAdminConfig(): { username: string; password: string } | null {
  const envPass = (process.env.ADMIN_PASSWORD || '').trim();
  if (!envPass) return null;
  const envUser = (process.env.ADMIN_USERNAME || 'admin').trim();
  return { username: envUser, password: envPass };
}

// Use explicit ADMIN_SESSION_SECRET when provided, otherwise derive a stable HMAC key
// from env admin credentials so Vercel serverless cold starts validate tokens consistently,
// falling back to ephemeral random bytes when unconfigured.
function resolveSessionSecret(): string {
  const explicit = (process.env.ADMIN_SESSION_SECRET || '').trim();
  if (explicit) return explicit;
  const envCfg = getEnvAdminConfig();
  if (envCfg) {
    return crypto
      .createHash('sha256')
      .update(`corcom-budget-session-v1:${envCfg.username}:${envCfg.password}`)
      .digest('hex');
  }
  return crypto.randomBytes(32).toString('hex');
}

const SESSION_SECRET = resolveSessionSecret();

const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const MAX_STORED_VISITS = 300;
const revokedTokenIds = new Set<string>();

// Simple in-memory rate limiters
const loginAttempts = new Map<string, { count: number; resetAt: number }>();
const visitWrites = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(
  bucket: Map<string, { count: number; resetAt: number }>,
  key: string,
  maxRequests: number,
  windowMs: number
): boolean {
  const now = Date.now();
  const current = bucket.get(key);
  if (!current || current.resetAt <= now) {
    bucket.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (current.count >= maxRequests) return false;
  current.count += 1;
  return true;
}

function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function safeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function loadClaimedAdmin(): StoredAdminCredential | null {
  try {
    const filePath = ensureConfinedPath(AUTH_FILE);
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoredAdminCredential>;
    if (
      typeof parsed.username === 'string' &&
      typeof parsed.salt === 'string' &&
      typeof parsed.hash === 'string' &&
      parsed.username.length > 0 &&
      parsed.hash.length === 128
    ) {
      return {
        username: parsed.username,
        salt: parsed.salt,
        hash: parsed.hash,
        createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : new Date().toISOString(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

function saveClaimedAdmin(cred: StoredAdminCredential): void {
  try {
    ensureDataDir();
    const filePath = ensureConfinedPath(AUTH_FILE);
    fs.writeFileSync(filePath, JSON.stringify(cred, null, 2), { encoding: 'utf8', mode: 0o600 });
  } catch {
    // Keep in-memory credential if filesystem is read-only
  }
}

let cachedClaimedAdmin: StoredAdminCredential | null = loadClaimedAdmin();

function cleanText(raw: unknown, maxLen: number, fallback = ''): string {
  if (typeof raw !== 'string') return fallback;
  return (
    raw
      .replace(/[\u0000-\u001F\u007F]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, maxLen) || fallback
  );
}

function loadVisits(): StoredVisitRecord[] {
  try {
    const filePath = ensureConfinedPath(VISITS_FILE);
    if (!fs.existsSync(filePath)) return [];
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, MAX_STORED_VISITS).map((item: Partial<StoredVisitRecord>) => {
      const visitedAt =
        typeof item.visitedAt === 'string' ? item.visitedAt : new Date().toISOString();
      const pagesViewed: VisitPageEvent[] =
        Array.isArray(item.pagesViewed) && item.pagesViewed.length > 0
          ? item.pagesViewed
              .filter((p) => p && typeof p.view === 'string' && typeof p.label === 'string')
              .slice(0, 40)
              .map((p) => ({
                view: cleanText(p.view, 40, 'overview'),
                label: cleanText(p.label, 80, 'Ringkasan'),
                openedAt: typeof p.openedAt === 'string' ? p.openedAt : visitedAt,
              }))
          : [{ view: 'overview', label: 'Ringkasan', openedAt: visitedAt }];
      return {
        ...(item as StoredVisitRecord),
        visitorKey:
          typeof item.visitorKey === 'string' && item.visitorKey
            ? item.visitorKey
            : item.id || 'legacy',
        visitCount:
          typeof item.visitCount === 'number' && item.visitCount > 0
            ? Math.floor(item.visitCount)
            : 1,
        pagesViewed,
      };
    });
  } catch {
    return [];
  }
}

let visitStore: StoredVisitRecord[] = loadVisits();

function persistVisits(): void {
  try {
    ensureDataDir();
    const filePath = ensureConfinedPath(VISITS_FILE);
    fs.writeFileSync(filePath, JSON.stringify(visitStore.slice(0, MAX_STORED_VISITS), null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });
  } catch {
    // Ignore persistence errors on read-only filesystems; keep in-memory store
  }
}

function stripVisitSecret(rec: StoredVisitRecord): VisitLogRecord {
  const { visitTokenHash: _hidden, ...publicRec } = rec;
  return publicRec;
}

interface SessionPayload {
  jti: string;
  sub: string;
  role: 'admin';
  iat: number;
  exp: number;
}

function issueAdminToken(username: string): { token: string; expiresAt: string } {
  const now = Date.now();
  const payload: SessionPayload = {
    jti: crypto.randomBytes(16).toString('hex'),
    sub: username,
    role: 'admin',
    iat: now,
    exp: now + SESSION_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  return {
    token: `${encoded}.${sig}`,
    expiresAt: new Date(payload.exp).toISOString(),
  };
}

function verifyAdminToken(authHeader: string | undefined): SessionPayload | null {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, providedSig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  if (!safeStringEqual(providedSig, expectedSig)) return null;
  try {
    const payload = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as SessionPayload;
    if (
      !payload ||
      payload.role !== 'admin' ||
      typeof payload.sub !== 'string' ||
      typeof payload.jti !== 'string' ||
      typeof payload.exp !== 'number'
    ) {
      return null;
    }
    if (Date.now() > payload.exp) return null;
    if (revokedTokenIds.has(payload.jti)) return null;
    return payload;
  } catch {
    return null;
  }
}

function parseUserAgentInfo(uaRaw: string): {
  deviceType: 'Laptop / Desktop' | 'HP (Mobile)' | 'Tablet';
  deviceBrand: string;
  deviceModel: string;
  osName: string;
  browserName: string;
} {
  const ua = uaRaw || '';
  const lower = ua.toLowerCase();

  let deviceType: 'Laptop / Desktop' | 'HP (Mobile)' | 'Tablet' = 'Laptop / Desktop';
  if (/ipad|tablet|playbook|silk|sm-t|tab\s/i.test(ua)) {
    deviceType = 'Tablet';
  } else if (/iphone|ipod|android.*mobile|windows phone|blackberry|mobile/i.test(ua)) {
    deviceType = 'HP (Mobile)';
  }

  let osName = 'Tidak diketahui';
  if (/windows nt/i.test(ua)) osName = 'Windows';
  else if (/iphone|ipad|ipod/i.test(ua)) osName = 'iOS / iPadOS';
  else if (/mac os x|macintosh/i.test(ua)) osName = 'macOS';
  else if (/android/i.test(ua)) osName = 'Android';
  else if (/cros/i.test(ua)) osName = 'ChromeOS';
  else if (/linux/i.test(ua)) osName = 'Linux';

  let browserName = 'Browser';
  if (/edg\//i.test(ua)) browserName = 'Microsoft Edge';
  else if (/opr\/|opera/i.test(ua)) browserName = 'Opera';
  else if (/samsungbrowser/i.test(ua)) browserName = 'Samsung Internet';
  else if (/firefox|fxios/i.test(ua)) browserName = 'Firefox';
  else if (/chrome|crios/i.test(ua)) browserName = 'Google Chrome';
  else if (/safari/i.test(ua)) browserName = 'Safari';

  let deviceBrand = 'PC / Laptop';
  let deviceModel = osName;
  if (/iphone/i.test(ua)) {
    deviceBrand = 'Apple';
    deviceModel = 'iPhone';
  } else if (/ipad/i.test(ua)) {
    deviceBrand = 'Apple';
    deviceModel = 'iPad';
  } else if (/macintosh|mac os x/i.test(ua)) {
    deviceBrand = 'Apple';
    deviceModel = 'MacBook / Mac';
  } else if (/samsung|sm-[a-z0-9]+/i.test(ua)) {
    deviceBrand = 'Samsung';
    const match = ua.match(/SM-[A-Z0-9]+/i);
    deviceModel = match ? `Samsung ${match[0].toUpperCase()}` : 'Samsung Galaxy';
  } else if (/xiaomi|redmi|poco|mi\s\d/i.test(ua)) {
    deviceBrand = 'Xiaomi';
    deviceModel = /poco/i.test(ua) ? 'POCO' : /redmi/i.test(ua) ? 'Redmi' : 'Xiaomi';
  } else if (/oppo|cph\d+/i.test(ua)) {
    deviceBrand = 'OPPO';
    deviceModel = 'OPPO Android';
  } else if (/vivo|v2\d{3}/i.test(ua)) {
    deviceBrand = 'vivo';
    deviceModel = 'vivo Android';
  } else if (/realme|rmx\d+/i.test(ua)) {
    deviceBrand = 'realme';
    deviceModel = 'realme Android';
  } else if (/huawei|honor/i.test(ua)) {
    deviceBrand = /honor/i.test(ua) ? 'HONOR' : 'Huawei';
    deviceModel = deviceBrand;
  } else if (/pixel/i.test(ua)) {
    deviceBrand = 'Google';
    deviceModel = 'Google Pixel';
  } else if (/asus|zenfone|rog/i.test(ua)) {
    deviceBrand = 'ASUS';
    deviceModel = deviceType === 'Laptop / Desktop' ? 'ASUS PC' : 'ASUS Phone';
  } else if (/lenovo/i.test(ua)) {
    deviceBrand = 'Lenovo';
    deviceModel = 'Lenovo';
  } else if (lower.includes('windows')) {
    deviceBrand = 'Windows PC / Laptop';
    deviceModel = 'Windows Desktop/Laptop';
  } else if (lower.includes('android')) {
    deviceBrand = 'Android Device';
    deviceModel = 'Android';
  }

  return { deviceType, deviceBrand, deviceModel, osName, browserName };
}

function mapTimezoneToRegion(timezone: string): string {
  const tz = timezone.trim();
  const map: Record<string, string> = {
    'Asia/Jakarta': 'Jakarta / Indonesia Barat (WIB)',
    'Asia/Pontianak': 'Kalimantan Barat (WIB)',
    'Asia/Makassar': 'Indonesia Tengah (WITA)',
    'Asia/Jayapura': 'Indonesia Timur (WIT)',
    'Asia/Singapore': 'Singapura (SGT)',
    'Asia/Tokyo': 'Tokyo, Jepang (JST)',
    'Asia/Kuala_Lumpur': 'Kuala Lumpur, Malaysia',
    'America/Los_Angeles': 'AS Barat (PST/PDT)',
    UTC: 'UTC',
  };
  if (map[tz]) return map[tz];
  if (tz.includes('/')) {
    const [area, city] = tz.split('/');
    return `${city.replace(/_/g, ' ')} (${area})`;
  }
  return tz || 'Wilayah tidak diketahui';
}

interface AuthedRequest extends Request {
  adminSession?: SessionPayload;
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  const session = verifyAdminToken(req.headers.authorization);
  if (!session) {
    res.status(401).json({ error: 'Akses khusus Admin. Silakan login terlebih dahulu.' });
    return;
  }
  req.adminSession = session;
  next();
}

export function createApiApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '64kb' }));

  // Basic security headers for API responses
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });

  // 1. Admin Auth Status (checks if env passcode or first-run claimed hash exists)
  app.get('/api/admin/status', (_req, res) => {
    const envCfg = getEnvAdminConfig();
    const configured = Boolean(envCfg || cachedClaimedAdmin);
    res.json({
      configured,
      needsSetup: !configured,
      source: envCfg ? 'env' : cachedClaimedAdmin ? 'claimed' : 'none',
    });
  });

  // 2. One-time first-run Admin setup/claim (locks itself immediately once claimed or when env is set)
  app.post('/api/admin/bootstrap', (req, res) => {
    const clientKey = req.ip || 'unknown';
    if (!checkRateLimit(loginAttempts, `boot:${clientKey}`, 10, 15 * 60 * 1000)) {
      res.status(429).json({ error: 'Terlalu banyak percobaan. Coba lagi beberapa menit lagi.' });
      return;
    }

    if (getEnvAdminConfig() || cachedClaimedAdmin) {
      res.status(409).json({
        error: 'Akun Admin sudah terdaftar. Gunakan form login Admin.',
      });
      return;
    }

    const username = cleanText(req.body?.username, 64);
    const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';

    if (username.length < 2 || password.length < 3 || password.length > 128) {
      res.status(400).json({
        error: 'Username minimal 2 karakter dan password minimal 3 karakter.',
      });
      return;
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const hash = hashPassword(password, salt);
    const cred: StoredAdminCredential = {
      username,
      salt,
      hash,
      createdAt: new Date().toISOString(),
    };
    cachedClaimedAdmin = cred;
    saveClaimedAdmin(cred);

    const session = issueAdminToken(username);
    res.status(201).json({
      token: session.token,
      username,
      role: 'admin',
      expiresAt: session.expiresAt,
    });
  });

  // 3. Server-verified Admin Login
  app.post('/api/admin/login', (req, res) => {
    const clientKey = req.ip || 'unknown';
    if (!checkRateLimit(loginAttempts, `login:${clientKey}`, 15, 15 * 60 * 1000)) {
      res.status(429).json({ error: 'Terlalu banyak percobaan login. Silakan tunggu sebentar.' });
      return;
    }

    const envCfg = getEnvAdminConfig();
    if (!envCfg && !cachedClaimedAdmin) {
      res.status(409).json({
        error: 'Akun Admin belum diaktifkan. Silakan buat akun Admin pertama kali.',
        needsSetup: true,
      });
      return;
    }

    const username = cleanText(req.body?.username, 64);
    const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
    if (!username || !password) {
      res.status(400).json({ error: 'Username dan password wajib diisi.' });
      return;
    }

    let valid = false;
    if (envCfg) {
      const userOk = safeStringEqual(username.toLowerCase(), envCfg.username.toLowerCase());
      const passOk = safeStringEqual(password, envCfg.password);
      valid = userOk && passOk;
    } else if (cachedClaimedAdmin) {
      const userOk = safeStringEqual(
        username.toLowerCase(),
        cachedClaimedAdmin.username.toLowerCase()
      );
      const candidateHash = hashPassword(password, cachedClaimedAdmin.salt);
      const passOk = safeStringEqual(candidateHash, cachedClaimedAdmin.hash);
      valid = userOk && passOk;
    }

    if (!valid) {
      res.status(401).json({
        error:
          'Username atau password Admin tidak sesuai. Pastikan huruf kecil/besar password tepat (cek ikon mata & Caps Lock).',
      });
      return;
    }

    loginAttempts.delete(`login:${clientKey}`);
    const canonicalUser = envCfg ? envCfg.username : cachedClaimedAdmin!.username;
    const session = issueAdminToken(canonicalUser);
    res.json({
      token: session.token,
      username: canonicalUser,
      role: 'admin',
      expiresAt: session.expiresAt,
    });
  });

  // 4. Verify current Admin session
  app.get('/api/admin/me', requireAdmin, (req: AuthedRequest, res) => {
    res.json({
      authenticated: true,
      username: req.adminSession!.sub,
      role: 'admin',
    });
  });

  // 5. Logout Admin (revoke token server-side)
  app.post('/api/admin/logout', requireAdmin, (req: AuthedRequest, res) => {
    if (req.adminSession?.jti) {
      revokedTokenIds.add(req.adminSession.jti);
    }
    res.json({ ok: true });
  });

  // 6. Log dashboard visitor session (device type, brand, OS, browser, timezone region)
  app.post('/api/visits', (req, res) => {
    const clientKey = req.ip || 'unknown';
    if (!checkRateLimit(visitWrites, `visit:${clientKey}`, 60, 15 * 60 * 1000)) {
      res.status(429).json({ error: 'Terlalu banyak permintaan log.' });
      return;
    }

    const uaHeader = cleanText(req.headers['user-agent'] || '', 300);
    const parsedUa = parseUserAgentInfo(uaHeader);
    const session = verifyAdminToken(req.headers.authorization);

    const clientDeviceType = cleanText(req.body?.deviceType, 30);
    const deviceType: VisitLogRecord['deviceType'] =
      clientDeviceType === 'HP (Mobile)' ||
      clientDeviceType === 'Tablet' ||
      clientDeviceType === 'Laptop / Desktop'
        ? clientDeviceType
        : parsedUa.deviceType;

    const timezone = cleanText(req.body?.timezone, 64, 'Asia/Jakarta');
    const regionLabel = cleanText(req.body?.regionLabel, 120) || mapTimezoneToRegion(timezone);
    const deviceBrand = cleanText(req.body?.deviceBrand, 80) || parsedUa.deviceBrand;
    const deviceModel = cleanText(req.body?.deviceModel, 100) || parsedUa.deviceModel;
    const osName = cleanText(req.body?.osName, 60) || parsedUa.osName;
    const browserName = cleanText(req.body?.browserName, 60) || parsedUa.browserName;
    const screenSize = cleanText(req.body?.screenSize, 32, '—');
    const language = cleanText(req.body?.language, 24, 'id-ID');
    const pagePath = cleanText(req.body?.pagePath, 120, '/');

    const rawVisitorKey = cleanText(req.body?.visitorKey, 64);
    const visitorKey = /^[a-zA-Z0-9_-]{4,64}$/.test(rawVisitorKey)
      ? rawVisitorKey
      : `anon-${crypto.randomBytes(6).toString('hex')}`;
    const prevMaxCount = visitStore.reduce((max, rec) => {
      if (rec.visitorKey !== visitorKey) return max;
      return Math.max(max, rec.visitCount || 1);
    }, 0);
    const visitCount = prevMaxCount + 1;

    const initialView = cleanText(req.body?.initialView, 40, 'overview');
    const initialLabel = cleanText(req.body?.initialLabel, 80, 'Ringkasan');

    const id = `vis-${crypto.randomBytes(6).toString('hex')}`;
    const visitToken = crypto.randomBytes(18).toString('hex');
    const visitTokenHash = crypto.createHash('sha256').update(visitToken).digest('hex');
    const nowIso = new Date().toISOString();

    const record: StoredVisitRecord = {
      id,
      visitorKey,
      visitCount,
      visitedAt: nowIso,
      updatedAt: nowIso,
      role: session ? 'ADMIN' : 'NON_ADMIN',
      adminUsername: session ? session.sub : '',
      deviceType,
      deviceBrand,
      deviceModel,
      osName,
      browserName,
      screenSize,
      timezone,
      regionLabel,
      language,
      locationConsent: 'NOT_REQUESTED',
      latitude: null,
      longitude: null,
      accuracyMeters: null,
      pagePath,
      pagesViewed: [{ view: initialView, label: initialLabel, openedAt: nowIso }],
      visitTokenHash,
    };

    visitStore = [record, ...visitStore].slice(0, MAX_STORED_VISITS);
    persistVisits();

    res.status(201).json({
      visitId: id,
      visitToken,
      visitCount,
    });
  });

  // 7. Update visitor record with explicit opt-in location, role upgrade, or page activity (protected by visitToken)
  app.patch('/api/visits/:id', (req, res) => {
    const visitId = cleanText(req.params.id, 64);
    const visitToken = cleanText(req.body?.visitToken, 128);
    if (!visitId || !visitToken) {
      res.status(400).json({ error: 'ID dan token kunjungan wajib diisi.' });
      return;
    }

    const idx = visitStore.findIndex((v) => v.id === visitId);
    if (idx === -1) {
      res.status(404).json({ error: 'Catatan kunjungan tidak ditemukan.' });
      return;
    }

    const providedHash = crypto.createHash('sha256').update(visitToken).digest('hex');
    if (!safeStringEqual(providedHash, visitStore[idx].visitTokenHash)) {
      res.status(403).json({ error: 'Token kunjungan tidak valid.' });
      return;
    }

    const existing = visitStore[idx];
    const session = verifyAdminToken(req.headers.authorization);
    const consentRaw = cleanText(req.body?.locationConsent, 20);
    const nextConsent: VisitLogRecord['locationConsent'] =
      consentRaw === 'GRANTED' || consentRaw === 'DENIED' || consentRaw === 'NOT_REQUESTED'
        ? consentRaw
        : existing.locationConsent;

    let lat = existing.latitude;
    let lng = existing.longitude;
    let acc = existing.accuracyMeters;
    if (nextConsent === 'GRANTED') {
      const rawLat = Number(req.body?.latitude);
      const rawLng = Number(req.body?.longitude);
      const rawAcc = Number(req.body?.accuracyMeters);
      if (
        Number.isFinite(rawLat) &&
        rawLat >= -90 &&
        rawLat <= 90 &&
        Number.isFinite(rawLng) &&
        rawLng >= -180 &&
        rawLng <= 180
      ) {
        const candidateAcc =
          Number.isFinite(rawAcc) && rawAcc >= 0 ? Math.round(rawAcc * 10) / 10 : null;
        const shouldReplace =
          existing.latitude === null ||
          existing.longitude === null ||
          existing.accuracyMeters === null ||
          (candidateAcc !== null && candidateAcc <= existing.accuracyMeters);
        if (shouldReplace) {
          lat = Number(rawLat.toFixed(7));
          lng = Number(rawLng.toFixed(7));
          acc = candidateAcc;
        }
      }
    }

    const nextRegion = cleanText(req.body?.regionLabel, 120) || existing.regionLabel;

    const nowIso = new Date().toISOString();
    let nextPages = Array.isArray(existing.pagesViewed) ? [...existing.pagesViewed] : [];
    const rawPageEvent = req.body?.pageEvent;
    if (rawPageEvent && typeof rawPageEvent === 'object') {
      const view = cleanText((rawPageEvent as { view?: unknown }).view, 40);
      const label = cleanText((rawPageEvent as { label?: unknown }).label, 80);
      if (view && label) {
        const last = nextPages[nextPages.length - 1];
        const isDuplicateImmediate =
          last &&
          last.view === view &&
          last.label === label &&
          Date.now() - new Date(last.openedAt).getTime() < 2000;
        if (!isDuplicateImmediate) {
          nextPages.push({ view, label, openedAt: nowIso });
          if (nextPages.length > 40) {
            nextPages = nextPages.slice(-40);
          }
        }
      }
    }

    visitStore[idx] = {
      ...existing,
      role: session ? 'ADMIN' : existing.role,
      adminUsername: session ? session.sub : existing.adminUsername,
      locationConsent: nextConsent,
      latitude: lat,
      longitude: lng,
      accuracyMeters: acc,
      regionLabel: nextRegion,
      pagesViewed: nextPages,
      updatedAt: nowIso,
    };
    persistVisits();

    res.json({ ok: true });
  });

  // 8. Admin-only: Fetch visitor access logs
  app.get('/api/admin/visits', requireAdmin, (_req, res) => {
    res.json({
      visits: visitStore.map(stripVisitSecret),
      total: visitStore.length,
    });
  });

  // 9. Admin-only: Clear visitor access logs
  app.delete('/api/admin/visits', requireAdmin, (_req, res) => {
    visitStore = [];
    persistVisits();
    res.json({ ok: true });
  });

  // Return clean JSON 404 for unknown /api/* endpoints
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
  });

  return app;
}

const app = createApiApp();
export default app;
