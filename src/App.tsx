import { useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  CloudUpload,
  Database,
  Download,
  Eye,
  FileSpreadsheet,
  Lock,
  MapPin,
  Menu,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { AdminLoginModal } from './components/AdminLoginModal';
import { AdminPanelView } from './components/AdminPanelView';
import { BphView } from './components/BphView';
import { EntryFormModal } from './components/EntryFormModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ExcelUploadModal } from './components/ExcelUploadModal';
import { HistoryDrawer } from './components/HistoryDrawer';
import {
  IntegratedBudgetWorkspace,
  type WorkspaceDisplayMode,
} from './components/IntegratedBudgetWorkspace';
import { MonthlyView } from './components/MonthlyView';
import { OverviewView } from './components/OverviewView';
import { PanasonicLogo } from './components/PanasonicLogo';
import { QuotationModal } from './components/QuotationModal';
import { RevisionLogView } from './components/RevisionLogView';
import { RevisionModal } from './components/RevisionModal';
import { Sidebar, type AdminSessionInfo, type AppView } from './components/Sidebar';
import { SourceBudgetModal } from './components/SourceBudgetModal';
import { SummaryDetailDrawer } from './components/SummaryDetailDrawer';
import { TimelineView } from './components/TimelineView';
import {
  clearLocalStore,
  commitCloudBphRevisionWithItems,
  commitCloudExcelImport,
  commitCloudQuotationRevision,
  commitCloudRevision,
  commitCloudSourceAdjustment,
  createCloudBphWithItems,
  createCloudBudget,
  createCloudBudgetSource,
  createCloudQuotationItem,
  deleteAllCloudData,
  deleteCloudBudget,
  deleteCloudBudgetSource,
  deleteCloudQuotationItem,
  fetchCloudData,
  generateDocId,
  loadLocalStore,
  saveLocalStore,
  seedCloudWorkspace,
} from './lib/budgetRepository';
import {
  auth,
  clearDriveAccessToken,
  getDriveAccessToken,
  signInWithGoogleDrive,
  testFirestoreConnection,
} from './lib/firebase';
import {
  DriveAuthExpiredError,
  uploadExcelToGoogleDrive,
  type DriveUploadedFile,
} from './lib/googleDrive';
import type {
  BphLineItem,
  BphPphRate,
  BudgetEntry,
  BudgetFormInput,
  BudgetRevision,
  BudgetRevisionInput,
  BudgetSource,
  BudgetSourceAdjustmentInput,
  BudgetSourceFormInput,
  BudgetSourceMovement,
  EntryType,
  ExcelUploadMode,
  QuotationFormInput,
  QuotationItem,
  QuotationRevisionInput,
  SummaryDrilldownPayload,
  SyncReminderState,
} from './types/budget';
import {
  applyBudgetRevision,
  applyBudgetSourceAdjustment,
  applyQuotationRevision,
  buildBphLineItemFromInput,
  buildBudgetEntryFromInput,
  buildBudgetSourceFromInput,
  buildFiscalYearSummary,
  buildQuotationItemFromInput,
  getAvailableFiscalYears,
  getQuotationItemsForSp,
  getSpActualAmount,
  normalizeSourceCategory,
  resolveSpEffectiveQuarter,
  syncParentBphTotalsFromItems,
  syncParentSpTotalsFromItems,
} from './utils/budgetMath';
import {
  buildUnifiedDataWorkbookBuffer,
  downloadUnifiedDataExcel,
  resolveStatusFromLabel,
  type UnifiedExcelParseResult,
} from './utils/excelUpload';
import { collectClientDeviceMetadata } from './utils/deviceInfo';
import { exportBudgetExcel } from './utils/exportExcel';
import { createSeedData } from './utils/seedData';

const VIEW_TITLES: Record<AppView, string> = {
  overview: 'Ringkasan Fiscal Year',
  workspace: 'SP Activity Details',
  bph: 'BPH / PPh',
  schedule: 'SP Monitoring',
  revisions: 'Riwayat Perubahan',
  admin: 'Panel Admin & Pengunjung',
};

const VISITOR_KEY_STORAGE = 'corcom-visitor-id';
const LAST_UPLOADED_FILE_STORAGE = 'corcom-last-uploaded-file-by-fy';

function buildTimestampedDriveFileName(baseFileName: string): string {
  const cleanBase = baseFileName.trim().replace(/[\\/:*?"<>|]+/g, '_') || 'Corcom-Budget.xlsx';
  const ensuredExt = /\.xlsx$/i.test(cleanBase) ? cleanBase : `${cleanBase}.xlsx`;
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  // Avoid duplicating stamp if already prefixed
  const stripped = ensuredExt.replace(/^\d{8}-\d{6}_/, '');
  return `${stamp}_${stripped}`;
}

function getOrCreateVisitorKey(): string {
  try {
    const existing = window.localStorage.getItem(VISITOR_KEY_STORAGE);
    if (existing && /^[a-zA-Z0-9_-]{4,64}$/.test(existing)) return existing;
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `v-${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`
        : `v-${Math.random().toString(36).slice(2, 14)}${Date.now().toString(36)}`;
    window.localStorage.setItem(VISITOR_KEY_STORAGE, generated);
    return generated;
  } catch {
    return `v-${Date.now().toString(36)}`;
  }
}

interface ToastState {
  type: 'success' | 'error';
  message: string;
}

function BudgetMonitorApp() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [cloudLoading, setCloudLoading] = useState(false);
  const [seedingCloud, setSeedingCloud] = useState(false);

  const [budgetSources, setBudgetSources] = useState<BudgetSource[]>([]);
  const [sourceMovements, setSourceMovements] = useState<BudgetSourceMovement[]>([]);
  const [budgets, setBudgets] = useState<BudgetEntry[]>([]);
  const [bphItems, setBphItems] = useState<BphLineItem[]>([]);
  const [quotations, setQuotations] = useState<QuotationItem[]>([]);
  const [revisions, setRevisions] = useState<BudgetRevision[]>([]);
  const [activeView, setActiveView] = useState<AppView>('overview');
  const [fiscalYear, setFiscalYear] = useState<number>(2026);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Cross-view filters & sub-modes
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceDisplayMode>('hierarchy');
  const [spQuarterFilter, setSpQuarterFilter] = useState<'ALL' | 'Q1' | 'Q2' | 'Q3' | 'Q4'>('ALL');
  const [scheduleSubTab, setScheduleSubTab] = useState<'monthly' | 'timeline'>('monthly');

  // Modals / Drawers
  const [addModalType, setAddModalType] = useState<EntryType | null>(null);
  const [addModalSourceId, setAddModalSourceId] = useState<string | undefined>(undefined);
  const [sourceModalState, setSourceModalState] = useState<{
    mode: 'CREATE' | 'ADJUST';
    editingSource: BudgetSource | null;
  } | null>(null);
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [uploadInitialMode, setUploadInitialMode] = useState<ExcelUploadMode>('SOURCE');
  const [showResetModal, setShowResetModal] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState('');
  const [resettingAll, setResettingAll] = useState(false);

  // Admin session & Google Drive OAuth access token (strictly in React memory — never localStorage/sessionStorage)
  const [adminSession, setAdminSession] = useState<AdminSessionInfo | null>(null);
  const [showAdminLoginModal, setShowAdminLoginModal] = useState(false);
  const [driveAccessToken, setDriveAccessToken] = useState<string | null>(() =>
    getDriveAccessToken()
  );
  const [driveRefreshSignal, setDriveRefreshSignal] = useState(0);
  const [lastUploadedFileNameByFy, setLastUploadedFileNameByFy] = useState<Record<number, string>>(
    () => {
      try {
        const raw = window.localStorage.getItem(LAST_UPLOADED_FILE_STORAGE);
        if (!raw) return {};
        const parsed = JSON.parse(raw) as Record<string, string>;
        const out: Record<number, string> = {};
        for (const [k, v] of Object.entries(parsed)) {
          const fy = Number(k);
          if (Number.isFinite(fy) && typeof v === 'string' && v.trim()) {
            out[fy] = v.trim();
          }
        }
        return out;
      } catch {
        return {};
      }
    }
  );
  const visitInfoRef = useRef<{ visitId: string; visitToken: string } | null>(null);
  const visitLoggedRef = useRef(false);
  const pendingPageEventsRef = useRef<Array<{ view: string; label: string }>>([]);
  const hasTrackedFirstViewRef = useRef(false);
  const geoWatchIdRef = useRef<number | null>(null);
  const geoStopTimerRef = useRef<number | null>(null);
  const [locationOptInState, setLocationOptInState] = useState<
    'idle' | 'requesting' | 'granted' | 'denied' | 'dismissed'
  >('idle');
  const [locationAccuracy, setLocationAccuracy] = useState<number | null>(null);

  const isAdmin = Boolean(adminSession || user);
  const readOnly = !isAdmin;

  const rememberUploadedFileName = (fy: number, fileName: string) => {
    const clean = fileName.trim();
    if (!clean) return;
    setLastUploadedFileNameByFy((prev) => {
      const next = { ...prev, [fy]: clean };
      try {
        window.localStorage.setItem(LAST_UPLOADED_FILE_STORAGE, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  };

  useEffect(() => {
    return () => {
      if (geoWatchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.clearWatch(geoWatchIdRef.current);
        geoWatchIdRef.current = null;
      }
      if (geoStopTimerRef.current !== null) {
        window.clearTimeout(geoStopTimerRef.current);
        geoStopTimerRef.current = null;
      }
    };
  }, []);

  const [revisingEntry, setRevisingEntry] = useState<BudgetEntry | null>(null);
  const [quotationModalState, setQuotationModalState] = useState<{
    parentSp: BudgetEntry;
    editingItem: QuotationItem | null;
  } | null>(null);
  const [historyEntry, setHistoryEntry] = useState<BudgetEntry | null>(null);
  const [drilldown, setDrilldown] = useState<SummaryDrilldownPayload | null>(null);
  const [exporting, setExporting] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [syncReminder, setSyncReminder] = useState<SyncReminderState | null>(() => {
    try {
      const raw = localStorage.getItem('pgi-budget-sync-reminder');
      if (!raw) return null;
      return JSON.parse(raw) as SyncReminderState;
    } catch {
      return null;
    }
  });

  const updateSyncReminder = (next: SyncReminderState | null) => {
    setSyncReminder(next);
    try {
      if (next) {
        localStorage.setItem('pgi-budget-sync-reminder', JSON.stringify(next));
      } else {
        localStorage.removeItem('pgi-budget-sync-reminder');
      }
    } catch {
      // Ignore storage quota errors in private mode
    }
  };

  const showToast = (type: ToastState['type'], message: string) => {
    setToast({ type, message });
    window.setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 4500);
  };

  useEffect(() => {
    testFirestoreConnection();
  }, []);

  const sendPageEvent = (view: string, label: string, tokenOverride?: string) => {
    const info = visitInfoRef.current;
    if (!info) {
      pendingPageEventsRef.current.push({ view, label });
      if (pendingPageEventsRef.current.length > 15) {
        pendingPageEventsRef.current = pendingPageEventsRef.current.slice(-15);
      }
      return;
    }
    const bearer = tokenOverride || adminSession?.token;
    void fetch(`/api/visits/${encodeURIComponent(info.visitId)}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
      },
      body: JSON.stringify({
        visitToken: info.visitToken,
        pageEvent: { view, label },
      }),
    }).catch(() => {});
  };

  // Log standard visit metadata once per page load (device type, brand/model, OS, browser, timezone region, visit count)
  useEffect(() => {
    if (visitLoggedRef.current) return;
    visitLoggedRef.current = true;

    let cancelled = false;
    (async () => {
      try {
        const meta = await collectClientDeviceMetadata();
        const visitorKey = getOrCreateVisitorKey();
        const res = await fetch('/api/visits', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...meta,
            visitorKey,
            initialView: 'overview',
            initialLabel: 'Ringkasan',
            pagePath: window.location.pathname || '/',
          }),
        });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as { visitId?: string; visitToken?: string };
        if (data.visitId && data.visitToken) {
          visitInfoRef.current = { visitId: data.visitId, visitToken: data.visitToken };
          // Flush any navigation events that occurred before POST /api/visits completed
          const queued = pendingPageEventsRef.current.splice(0);
          for (const ev of queued) {
            await fetch(`/api/visits/${encodeURIComponent(data.visitId)}`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                visitToken: data.visitToken,
                pageEvent: ev,
              }),
            }).catch(() => {});
          }
        }
      } catch {
        // Non-blocking visitor telemetry failure
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  // Track which tabs/pages the visitor opens during this session & close any open drilldown drawer
  useEffect(() => {
    setDrilldown(null);
    if (!hasTrackedFirstViewRef.current) {
      hasTrackedFirstViewRef.current = true;
      return;
    }
    const labelMap: Record<AppView, string> = {
      overview: 'Ringkasan',
      workspace: 'SP Activity Details',
      bph: 'BPH / PPh',
      schedule: 'SP Monitoring',
      revisions: 'Riwayat',
      admin: 'Panel Admin',
    };
    sendPageEvent(activeView, labelMap[activeView]);
  }, [activeView]);

  // Upgrade current visit record when user authenticates as Admin
  useEffect(() => {
    if (!adminSession?.token || !visitInfoRef.current) return;
    const { visitId, visitToken } = visitInfoRef.current;
    void fetch(`/api/visits/${encodeURIComponent(visitId)}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminSession.token}`,
      },
      body: JSON.stringify({ visitToken }),
    }).catch(() => {});
  }, [adminSession]);

  // Leave Admin Panel cleanly if admin session ends
  useEffect(() => {
    if (!isAdmin && activeView === 'admin') {
      setActiveView('overview');
    }
  }, [isAdmin, activeView]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (nextUser) {
        setCloudLoading(true);
        try {
          const data = await fetchCloudData(nextUser.uid);
          setBudgetSources(data.budgetSources);
          setSourceMovements(data.sourceMovements);
          setBudgets(data.budgets);
          setBphItems(data.bphItems);
          setQuotations(data.quotations);
          setRevisions(data.revisions);
        } catch (err) {
          console.error(err);
          showToast('error', 'Gagal memuat data cloud Firestore. Silakan muat ulang.');
        } finally {
          setCloudLoading(false);
          setAuthReady(true);
        }
      } else {
        clearDriveAccessToken();
        setDriveAccessToken(null);
        const local = loadLocalStore();
        // Use local !== null so an intentional "Reset Data dari 0" stays empty after reload.
        if (local !== null) {
          setBudgetSources(local.budgetSources);
          setSourceMovements(local.sourceMovements);
          setBudgets(local.budgets);
          setBphItems(local.bphItems);
          setQuotations(local.quotations);
          setRevisions(local.revisions);
        } else {
          const seed = createSeedData('local-preview');
          setBudgetSources(seed.budgetSources);
          setSourceMovements(seed.sourceMovements);
          setBudgets(seed.budgets);
          setBphItems(seed.bphItems);
          setQuotations(seed.quotations);
          setRevisions(seed.revisions);
          saveLocalStore(
            seed.budgetSources,
            seed.sourceMovements,
            seed.budgets,
            seed.bphItems,
            seed.quotations,
            seed.revisions
          );
        }
        setAuthReady(true);
      }
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!authReady || user) return;
    saveLocalStore(budgetSources, sourceMovements, budgets, bphItems, quotations, revisions);
  }, [authReady, user, budgetSources, sourceMovements, budgets, bphItems, quotations, revisions]);

  const availableFYs = useMemo(
    () => getAvailableFiscalYears(budgets, quotations, 2026, budgetSources),
    [budgets, quotations, budgetSources]
  );

  const summary = useMemo(
    () => buildFiscalYearSummary(budgets, quotations, fiscalYear, bphItems),
    [budgets, quotations, fiscalYear, bphItems]
  );

  const fySourceCount = useMemo(
    () => budgetSources.filter((s) => s.fiscalYear === fiscalYear).length,
    [budgetSources, fiscalYear]
  );

  const fyRevisionCount = useMemo(() => {
    const ids = new Set(budgets.filter((b) => b.fiscalYear === fiscalYear).map((b) => b.id));
    return revisions.filter((r) => ids.has(r.budgetId)).length;
  }, [budgets, revisions, fiscalYear]);

  const fyBphCount = useMemo(
    () => budgets.filter((b) => b.fiscalYear === fiscalYear && b.entryType === 'BPH').length,
    [budgets, fiscalYear]
  );

  const warningCount = useMemo(
    () => summary.overBudgetCount + summary.expiredCount + summary.expiringSoonCount,
    [summary]
  );

  const existingSpEntries = useMemo(
    () => budgets.filter((b) => b.entryType === 'STANDARD'),
    [budgets]
  );

  const existingBphEntries = useMemo(
    () => budgets.filter((b) => b.entryType === 'BPH'),
    [budgets]
  );

  const defaultChangedBy =
    (adminSession ? `Admin ${adminSession.username}` : '') ||
    user?.displayName ||
    user?.email ||
    'Tim Marketing PGI';

  const openUploadHub = (mode: ExcelUploadMode = 'SOURCE') => {
    if (!isAdmin) {
      setShowAdminLoginModal(true);
      return;
    }
    setUploadInitialMode(mode);
    setShowUploadModal(true);
  };

  const handleAdminLogout = async () => {
    const token = adminSession?.token;
    setAdminSession(null);
    if (activeView === 'admin') {
      setActiveView('overview');
    }
    if (token) {
      await fetch('/api/admin/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    }
    showToast('success', 'Keluar dari Mode Admin. Beralih ke Mode Lihat (Non-Admin).');
  };

  const stopGeoWatch = () => {
    if (geoWatchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(geoWatchIdRef.current);
      geoWatchIdRef.current = null;
    }
    if (geoStopTimerRef.current !== null) {
      window.clearTimeout(geoStopTimerRef.current);
      geoStopTimerRef.current = null;
    }
  };

  const handleRequestAccurateLocation = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setLocationOptInState('denied');
      return;
    }
    stopGeoWatch();
    setLocationOptInState('requesting');
    setLocationAccuracy(null);

    let bestAcc = Number.POSITIVE_INFINITY;
    let receivedAnyFix = false;

    const submitCoords = async (lat: number, lng: number, acc: number) => {
      const info = visitInfoRef.current;
      if (!info) return;
      try {
        await fetch(`/api/visits/${encodeURIComponent(info.visitId)}`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            ...(adminSession?.token ? { Authorization: `Bearer ${adminSession.token}` } : {}),
          },
          body: JSON.stringify({
            visitToken: info.visitToken,
            locationConsent: 'GRANTED',
            latitude: lat,
            longitude: lng,
            accuracyMeters: acc,
          }),
        });
      } catch {
        // Ignore network error
      }
    };

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const acc = Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : 9999;
        receivedAnyFix = true;
        setLocationOptInState('granted');
        if (acc <= bestAcc) {
          bestAcc = acc;
          setLocationAccuracy(Math.round(acc * 10) / 10);
          void submitCoords(pos.coords.latitude, pos.coords.longitude, acc);
        }
        // Target precision achieved (<= 5m) — stop GPS sampling immediately
        if (acc <= 5) {
          stopGeoWatch();
        }
      },
      async () => {
        stopGeoWatch();
        if (receivedAnyFix) return;
        setLocationOptInState('denied');
        const info = visitInfoRef.current;
        if (!info) return;
        try {
          await fetch(`/api/visits/${encodeURIComponent(info.visitId)}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              visitToken: info.visitToken,
              locationConsent: 'DENIED',
            }),
          });
        } catch {
          // Ignore network error
        }
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }
    );

    geoWatchIdRef.current = watchId;
    // Cap active GPS refinement window to 18s to conserve battery while allowing GPS lock
    geoStopTimerRef.current = window.setTimeout(() => {
      stopGeoWatch();
    }, 18000);
  };

  const handleSignIn = async () => {
    setAuthLoading(true);
    try {
      const result = await signInWithGoogleDrive();
      if (result.accessToken) {
        setDriveAccessToken(result.accessToken);
        setDriveRefreshSignal((n) => n + 1);
      }
      showToast(
        'success',
        result.accessToken
          ? `Terhubung ke Google & Google Drive (${result.user.email || 'akun Google'}).`
          : `Berhasil masuk dengan akun Google (${result.user.email || 'Google'}).`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (!msg.includes('popup-closed-by-user')) {
        showToast('error', 'Gagal masuk dengan Google. Pastikan popup diizinkan.');
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    try {
      clearDriveAccessToken();
      setDriveAccessToken(null);
      await signOut(auth);
      showToast('success', 'Anda keluar dari akun Google. Beralih ke Mode Pratinjau Lokal.');
    } catch {
      showToast('error', 'Gagal keluar dari akun.');
    }
  };

  const handleSeedCloud = async (source: 'template' | 'local') => {
    if (!user) return;
    setSeedingCloud(true);
    try {
      const local = source === 'local' ? loadLocalStore() : null;
      const raw =
        local && (local.budgets.length > 0 || local.budgetSources.length > 0)
          ? local
          : createSeedData(user.uid);
      const sourceIdMap = new Map<string, string>();
      const preparedSources = raw.budgetSources.map((s) => {
        const newId = generateDocId('src');
        sourceIdMap.set(s.id, newId);
        return { ...s, id: newId, ownerId: user.uid };
      });
      const preparedMovements = raw.sourceMovements
        .filter((m) => sourceIdMap.has(m.sourceId))
        .map((m) => ({
          ...m,
          id: generateDocId('smv'),
          sourceId: sourceIdMap.get(m.sourceId)!,
          relatedSourceId: m.relatedSourceId ? (sourceIdMap.get(m.relatedSourceId) ?? '') : '',
          ownerId: user.uid,
        }));
      const budgetIdMap = new Map<string, string>();
      const preparedBudgets = raw.budgets.map((b) => {
        const newId = generateDocId('bgt');
        budgetIdMap.set(b.id, newId);
        return {
          ...b,
          id: newId,
          budgetSourceId: b.budgetSourceId ? (sourceIdMap.get(b.budgetSourceId) ?? '') : '',
          ownerId: user.uid,
        };
      });
      const preparedBphItems = (raw.bphItems ?? [])
        .filter((it) => budgetIdMap.has(it.bphId))
        .map((it) => ({
          ...it,
          id: generateDocId('bpi'),
          bphId: budgetIdMap.get(it.bphId)!,
          ownerId: user.uid,
        }));
      const qtnIdMap = new Map<string, string>();
      const preparedQuotations = raw.quotations
        .filter((q) => budgetIdMap.has(q.spId))
        .map((q) => {
          const newId = generateDocId('qtn');
          qtnIdMap.set(q.id, newId);
          return {
            ...q,
            id: newId,
            spId: budgetIdMap.get(q.spId)!,
            ownerId: user.uid,
          };
        });
      const preparedRevs = raw.revisions
        .filter((r) => budgetIdMap.has(r.budgetId))
        .map((r) => {
          const newBudgetId = budgetIdMap.get(r.budgetId)!;
          const newTargetId =
            r.targetType === 'QUOTATION' ? qtnIdMap.get(r.targetId) ?? newBudgetId : newBudgetId;
          return {
            ...r,
            id: generateDocId('rev'),
            budgetId: newBudgetId,
            targetId: newTargetId,
            ownerId: user.uid,
          };
        });

      await seedCloudWorkspace(
        user.uid,
        preparedSources,
        preparedMovements,
        preparedBudgets,
        preparedBphItems,
        preparedQuotations,
        preparedRevs
      );
      const refreshed = await fetchCloudData(user.uid);
      setBudgetSources(refreshed.budgetSources);
      setSourceMovements(refreshed.sourceMovements);
      setBudgets(refreshed.budgets);
      setBphItems(refreshed.bphItems);
      setQuotations(refreshed.quotations);
      setRevisions(refreshed.revisions);
      showToast(
        'success',
        `Data contoh FY2026 tersimpan ke cloud (${preparedSources.length} Source, ${preparedBudgets.length} SP/BPH).`
      );
    } catch (err) {
      console.error(err);
      showToast('error', 'Gagal mengimpor data contoh ke cloud.');
    } finally {
      setSeedingCloud(false);
    }
  };

  const handleResetAllData = async () => {
    if (resetConfirmText.trim().toUpperCase() !== 'HAPUS') return;
    setResettingAll(true);
    try {
      if (user) {
        await deleteAllCloudData(
          user.uid,
          budgetSources.map((s) => s.id),
          sourceMovements.map((m) => m.id),
          budgets.map((b) => b.id),
          bphItems.map((it) => it.id),
          quotations.map((q) => q.id),
          revisions.map((r) => r.id)
        );
      }
      clearLocalStore();
      setBudgetSources([]);
      setSourceMovements([]);
      setBudgets([]);
      setBphItems([]);
      setQuotations([]);
      setRevisions([]);
      setHistoryEntry(null);
      setDrilldown(null);
      setRevisingEntry(null);
      setQuotationModalState(null);
      setSourceModalState(null);
      setSpQuarterFilter('ALL');
      updateSyncReminder(null);
      setShowResetModal(false);
      setResetConfirmText('');
      showToast('success', 'Seluruh data berhasil dihapus.');
    } catch (err) {
      console.error(err);
      showToast('error', 'Gagal menghapus seluruh data.');
    } finally {
      setResettingAll(false);
    }
  };

  const handleLoadLocalSeed = () => {
    const seed = createSeedData('local-preview');
    setBudgetSources(seed.budgetSources);
    setSourceMovements(seed.sourceMovements);
    setBudgets(seed.budgets);
    setBphItems(seed.bphItems);
    setQuotations(seed.quotations);
    setRevisions(seed.revisions);
    saveLocalStore(
      seed.budgetSources,
      seed.sourceMovements,
      seed.budgets,
      seed.bphItems,
      seed.quotations,
      seed.revisions
    );
    showToast(
      'success',
      `Data contoh FY2026 dimuat (${seed.budgetSources.length} Source & ${seed.budgets.length} SP/BPH).`
    );
  };

  const handleCreateBudgetSource = async (input: BudgetSourceFormInput) => {
    const ownerId = user?.uid ?? 'local-preview';
    const nowIso = new Date().toISOString();
    const { budgetSource, initialMovement } = buildBudgetSourceFromInput({
      id: generateDocId('src'),
      movementId: generateDocId('smv'),
      ownerId,
      input,
      existingSources: budgetSources,
      timestampIso: nowIso,
      changedBy: defaultChangedBy,
      source: 'MANUAL',
    });

    if (user) {
      await createCloudBudgetSource(user.uid, budgetSource, initialMovement);
    }

    setBudgetSources((prev) => [...prev, budgetSource]);
    setSourceMovements((prev) => [initialMovement, ...prev]);
    if (budgetSource.fiscalYear !== fiscalYear) {
      setFiscalYear(budgetSource.fiscalYear);
    }
    showToast(
      'success',
      `Budget Approval "${budgetSource.activityName}" (${budgetSource.code}) berhasil ditambahkan.`
    );
  };

  const handleAdjustBudgetSource = async (
    targetSource: BudgetSource,
    input: BudgetSourceAdjustmentInput
  ) => {
    const nowIso = new Date().toISOString();
    const destination =
      input.movementType === 'TRANSFER_OUT' && input.destinationSourceId
        ? budgetSources.find((s) => s.id === input.destinationSourceId) ?? null
        : null;

    const result = applyBudgetSourceAdjustment({
      current: targetSource,
      destinationSource: destination,
      movementId: generateDocId('smv'),
      destinationMovementId: destination ? generateDocId('smv') : undefined,
      input,
      timestampIso: nowIso,
    });

    if (user) {
      await commitCloudSourceAdjustment({
        uid: user.uid,
        updatedSource: result.updatedSource,
        movement: result.movement,
        updatedDestination: result.updatedDestination,
        destinationMovement: result.destinationMovement,
      });
    }

    setBudgetSources((prev) =>
      prev.map((s) => {
        if (s.id === result.updatedSource.id) return result.updatedSource;
        if (result.updatedDestination && s.id === result.updatedDestination.id) {
          return result.updatedDestination;
        }
        return s;
      })
    );
    const addedMovs = [
      result.movement,
      ...(result.destinationMovement ? [result.destinationMovement] : []),
    ];
    setSourceMovements((prev) => [...addedMovs, ...prev]);

    const affectedIds = new Set<string>([
      targetSource.id,
      ...(result.updatedDestination ? [result.updatedDestination.id] : []),
    ]);
    const linkedSpCount = budgets.filter(
      (b) => b.entryType === 'STANDARD' && b.budgetSourceId && affectedIds.has(b.budgetSourceId)
    ).length;
    if (linkedSpCount > 0) {
      updateSyncReminder({
        fiscalYear: targetSource.fiscalYear,
        checkSp: true,
        checkAktual: true,
        sourceLabel: 'Perubahan Budget Approval',
        headline: `"${targetSource.activityName}" berubah — cek ${linkedSpCount} SP & Aktual SP terkait.`,
        details: [
          `Budget Approval "${targetSource.activityName}" disesuaikan.`,
          `Periksa kembali ${linkedSpCount} SP dan file Aktual SP agar tetap sesuai pagu.`,
        ],
        updatedAt: nowIso,
      });
    }

    showToast(
      'success',
      result.updatedDestination
        ? `Realokasi dari "${targetSource.activityName}" ke "${result.updatedDestination.activityName}" berhasil dicatat.`
        : `Perubahan Budget Approval "${targetSource.activityName}" tersimpan di riwayat.`
    );
  };

  const handleDeleteBudgetSource = async (source: BudgetSource) => {
    const movIds = sourceMovements.filter((m) => m.sourceId === source.id).map((m) => m.id);
    if (user) {
      try {
        await deleteCloudBudgetSource(user.uid, source.id, movIds);
      } catch (err) {
        console.error(err);
        showToast('error', 'Gagal menghapus Budget Approval dari cloud.');
        return;
      }
    }
    setBudgetSources((prev) => prev.filter((s) => s.id !== source.id));
    setSourceMovements((prev) => prev.filter((m) => m.sourceId !== source.id));
    showToast('success', `Budget Approval "${source.activityName}" dihapus.`);
  };

  const handleAddEntry = async (input: BudgetFormInput) => {
    const ownerId = user?.uid ?? 'local-preview';
    const newId = generateDocId('bgt');
    const nowIso = new Date().toISOString();
    let entry = buildBudgetEntryFromInput(newId, ownerId, input, nowIso);
    let createdItems: BphLineItem[] = [];

    if (entry.entryType === 'BPH') {
      const rawItems =
        input.bphItems && input.bphItems.length > 0
          ? input.bphItems
          : [
              {
                recipientType: input.recipientType ?? (input.pphRate === 2 ? 'PERUSAHAAN_LEMBAGA' : 'PRIBADI'),
                recipientName: input.recipientName ?? input.vendor,
                npwp: input.npwp ?? '',
                ktp: input.ktp ?? '',
                address: input.address ?? '',
                productName: input.productName ?? '',
                qty: input.qty ?? 1,
                cogs: input.cogs ?? 0,
                basicPrice: input.basicPrice ?? input.actualAmount,
                pphRate: input.pphRate,
              },
            ];
      createdItems = rawItems.map((it) =>
        buildBphLineItemFromInput({
          id: generateDocId('bpi'),
          ownerId,
          bphId: entry.id,
          fiscalYear: entry.fiscalYear,
          input: it,
          timestampIso: nowIso,
        })
      );
      entry = syncParentBphTotalsFromItems(entry, createdItems, nowIso);
      if (user) {
        await createCloudBphWithItems(user.uid, entry, createdItems);
      }
      setBphItems((prev) => [...prev, ...createdItems]);
    } else if (user) {
      await createCloudBudget(user.uid, entry);
    }

    setBudgets((prev) => [entry, ...prev]);
    if (entry.fiscalYear !== fiscalYear) {
      setFiscalYear(entry.fiscalYear);
    }
    showToast(
      'success',
      entry.entryType === 'BPH'
        ? `BPH "${entry.activityName}" (${createdItems.length} penerima) ditambahkan.`
        : `SP "${entry.activityName}" ditambahkan.`
    );
  };

  const handleReviseEntry = async (input: BudgetRevisionInput) => {
    if (!revisingEntry) return;
    const revId = generateDocId('rev');
    const nowIso = new Date().toISOString();

    if (revisingEntry.entryType === 'BPH' && input.bphItems && input.bphItems.length > 0) {
      const ownerId = user?.uid ?? 'local-preview';
      const existingForParent = bphItems.filter((it) => it.bphId === revisingEntry.id);
      const existingById = new Map(existingForParent.map((it) => [it.id, it]));

      const baseRevised = applyBudgetRevision(revisingEntry, revId, input, nowIso);
      const nextParentShell: BudgetEntry = {
        ...baseRevised.updatedEntry,
        activityName: input.activityName.trim(),
        transactionDate: input.transactionDate,
        eApprovalNumber: input.eApprovalNumber.trim(),
        status: input.status,
        notes: input.notes.trim(),
      };

      const newItems: BphLineItem[] = [];
      const updatedItems: BphLineItem[] = [];
      const keptIds = new Set<string>();

      for (const raw of input.bphItems) {
        const matched = raw.id ? existingById.get(raw.id) : undefined;
        if (matched) {
          keptIds.add(matched.id);
          const rebuilt = buildBphLineItemFromInput({
            id: matched.id,
            ownerId,
            bphId: nextParentShell.id,
            fiscalYear: nextParentShell.fiscalYear,
            input: raw,
            timestampIso: nowIso,
            createdAtIso: matched.createdAt,
          });
          updatedItems.push(rebuilt);
        } else {
          const created = buildBphLineItemFromInput({
            id: generateDocId('bpi'),
            ownerId,
            bphId: nextParentShell.id,
            fiscalYear: nextParentShell.fiscalYear,
            input: raw,
            timestampIso: nowIso,
          });
          newItems.push(created);
        }
      }

      const deletedItemIds = existingForParent
        .filter((it) => !keptIds.has(it.id))
        .map((it) => it.id);

      const finalParentItems = [...updatedItems, ...newItems];
      const finalParent = syncParentBphTotalsFromItems(nextParentShell, finalParentItems, nowIso);
      const revision: BudgetRevision = {
        ...baseRevised.revision,
        newActivityName: finalParent.activityName,
        newVendor: finalParent.vendor,
        newActualAmount: finalParent.eApprovalAmount,
        newPphRate: finalParent.pphRate,
        newPphAmount: finalParent.pphAmount,
        syncSummary: `Revisi BPH (${finalParentItems.length} penerima/produk) · Pajak diperbarui`,
      };

      if (user) {
        await commitCloudBphRevisionWithItems({
          uid: user.uid,
          updatedEntry: finalParent,
          newItems,
          updatedItems,
          deletedItemIds,
          revision,
        });
      }

      setBphItems((prev) => [
        ...prev.filter((it) => it.bphId !== finalParent.id),
        ...finalParentItems,
      ]);
      setBudgets((prev) => prev.map((b) => (b.id === finalParent.id ? finalParent : b)));
      setRevisions((prev) => [revision, ...prev]);
      if (historyEntry?.id === finalParent.id) {
        setHistoryEntry(finalParent);
      }
      showToast('success', `Revisi BPH v${revision.revisionNumber} tersimpan.`);
      return;
    }

    const { updatedEntry, revision } = applyBudgetRevision(
      revisingEntry,
      revId,
      input,
      nowIso
    );

    if (user) {
      await commitCloudRevision(user.uid, updatedEntry, revision);
    }

    setBudgets((prev) => prev.map((b) => (b.id === updatedEntry.id ? updatedEntry : b)));
    setRevisions((prev) => [revision, ...prev]);
    if (historyEntry?.id === updatedEntry.id) {
      setHistoryEntry(updatedEntry);
    }
    showToast('success', `Revisi v${revision.revisionNumber} tersimpan.`);
  };

  const handleCreateQuotation = async (input: QuotationFormInput) => {
    const parentSp = budgets.find((b) => b.id === input.spId);
    if (!parentSp) throw new Error('SP induk tidak ditemukan.');

    const ownerId = user?.uid ?? 'local-preview';
    const newId = generateDocId('qtn');
    const nowIso = new Date().toISOString();
    const newItem = buildQuotationItemFromInput(newId, ownerId, parentSp, input, nowIso);
    const nextQuotations = [...quotations, newItem];
    const updatedParentSp = syncParentSpTotalsFromItems(parentSp, nextQuotations, nowIso);

    if (user) {
      await createCloudQuotationItem(user.uid, newItem, updatedParentSp);
    }

    setQuotations(nextQuotations);
    setBudgets((prev) => prev.map((b) => (b.id === updatedParentSp.id ? updatedParentSp : b)));
    if (historyEntry?.id === updatedParentSp.id) {
      setHistoryEntry(updatedParentSp);
    }
    showToast(
      'success',
      `Perintilan "${newItem.activityName}" ditambahkan ke ${parentSp.spNumber || parentSp.activityName}.`
    );
  };

  const handleReviseQuotation = async (
    item: QuotationItem,
    input: QuotationRevisionInput
  ) => {
    const parentSp = budgets.find((b) => b.id === item.spId);
    if (!parentSp) throw new Error('SP induk tidak ditemukan.');

    const revId = generateDocId('rev');
    const nowIso = new Date().toISOString();
    const spItems = quotations.filter((q) => q.spId === parentSp.id);
    const { updatedItem, updatedParentSp, revision } = applyQuotationRevision(
      item,
      parentSp,
      spItems,
      revId,
      input,
      nowIso
    );

    if (user) {
      await commitCloudQuotationRevision(user.uid, updatedItem, updatedParentSp, revision);
    }

    setQuotations((prev) => prev.map((q) => (q.id === updatedItem.id ? updatedItem : q)));
    setBudgets((prev) => prev.map((b) => (b.id === updatedParentSp.id ? updatedParentSp : b)));
    setRevisions((prev) => [revision, ...prev]);
    if (historyEntry?.id === updatedParentSp.id) {
      setHistoryEntry(updatedParentSp);
    }
    showToast(
      'success',
      `Revisi Aktual tersimpan — PO & E-Approval ikut diperbarui otomatis.`
    );
  };

  const handleDeleteEntry = async (entry: BudgetEntry) => {
    const childQtnIds = quotations.filter((q) => q.spId === entry.id).map((q) => q.id);
    const childRevIds = revisions.filter((r) => r.budgetId === entry.id).map((r) => r.id);
    const childBphIds = bphItems.filter((it) => it.bphId === entry.id).map((it) => it.id);
    if (user) {
      try {
        await deleteCloudBudget(user.uid, entry.id, childQtnIds, childRevIds, childBphIds);
      } catch (err) {
        console.error(err);
        showToast('error', 'Gagal menghapus data dari cloud.');
        return;
      }
    }
    setBudgets((prev) => prev.filter((b) => b.id !== entry.id));
    setBphItems((prev) => prev.filter((it) => it.bphId !== entry.id));
    setQuotations((prev) => prev.filter((q) => q.spId !== entry.id));
    setRevisions((prev) => prev.filter((r) => r.budgetId !== entry.id));
    if (historyEntry?.id === entry.id) setHistoryEntry(null);
    showToast('success', `"${entry.activityName}" dihapus.`);
  };

  const handleDeleteQuotation = async (item: QuotationItem, sp: BudgetEntry) => {
    const remainingQuotations = quotations.filter((q) => q.id !== item.id);
    const updatedParentSp = syncParentSpTotalsFromItems(
      sp,
      remainingQuotations,
      new Date().toISOString()
    );
    const childRevIds = revisions
      .filter((r) => r.targetType === 'QUOTATION' && r.targetId === item.id)
      .map((r) => r.id);

    if (user) {
      try {
        await deleteCloudQuotationItem(user.uid, item.id, updatedParentSp, childRevIds);
      } catch (err) {
        console.error(err);
        showToast('error', 'Gagal menghapus perintilan dari cloud.');
        return;
      }
    }
    setQuotations(remainingQuotations);
    setBudgets((prev) => prev.map((b) => (b.id === updatedParentSp.id ? updatedParentSp : b)));
    setRevisions((prev) =>
      prev.filter((r) => !(r.targetType === 'QUOTATION' && r.targetId === item.id))
    );
    if (historyEntry?.id === updatedParentSp.id) {
      setHistoryEntry(updatedParentSp);
    }
    showToast('success', `Perintilan "${item.activityName}" dihapus & total SP disesuaikan.`);
  };

  const handleUnifiedExcelImport = async (
    parsed: UnifiedExcelParseResult,
    uploadedMeta?: { fileName: string; rawBuffer: ArrayBuffer }
  ) => {
    if (!isAdmin) {
      setShowAdminLoginModal(true);
      return;
    }
    const ownerId = user?.uid ?? 'local-preview';
    const nowIso = new Date().toISOString();

    const nextSourcesMap = new Map(budgetSources.map((s) => [s.id, { ...s }]));
    const nextBudgetsMap = new Map(budgets.map((b) => [b.id, { ...b }]));
    const nextQuotationsMap = new Map(quotations.map((q) => [q.id, { ...q }]));
    const nextBphItemsMap = new Map(bphItems.map((it) => [it.id, { ...it }]));

    const newSources: BudgetSource[] = [];
    const updatedSourceIds = new Set<string>();
    const newMovs: BudgetSourceMovement[] = [];
    const newBudgets: BudgetEntry[] = [];
    const updatedBudgetIds = new Set<string>();
    const newQuotations: QuotationItem[] = [];
    const updatedQuotationIds = new Set<string>();
    const newBphItems: BphLineItem[] = [];
    const updatedBphItemIds = new Set<string>();
    const newRevisions: BudgetRevision[] = [];

    // Temp ID remap tables for brand-new parents created earlier in the SAME 4-sheet workbook
    const tempSourceIdMap = new Map<string, string>();
    const tempSpIdMap = new Map<string, string>();

    /* ---------- 1. SHEET 1: BUDGET APPROVAL (SOURCE) ---------- */
    const srcRows = parsed.sheets.SOURCE.rows.filter(
      (r) => r.action === 'CREATE' || r.action === 'UPDATE'
    );
    for (const row of srcRows) {
      if (row.action === 'CREATE') {
        const allCurrent = Array.from(nextSourcesMap.values());
        const realId = generateDocId('src');
        const { budgetSource, initialMovement } = buildBudgetSourceFromInput({
          id: realId,
          movementId: generateDocId('smv'),
          ownerId,
          input: {
            code: row.budgetSourceCode || undefined,
            fiscalYear,
            quarter: row.quarter ?? 1,
            sourceCategory: normalizeSourceCategory(row.sourceCategory ?? row.activityName),
            activityName: row.activityName,
            firstPlanAmount: row.firstPlanAmount ?? row.amount,
            notes: row.notes,
          },
          existingSources: allCurrent,
          timestampIso: nowIso,
          changedBy: defaultChangedBy,
          source: 'EXCEL_UPLOAD',
        });
        tempSourceIdMap.set(`__new_src_${row.rowNumber}`, realId);
        newSources.push(budgetSource);
        nextSourcesMap.set(budgetSource.id, budgetSource);
        newMovs.push(initialMovement);
      } else if (row.action === 'UPDATE' && row.matchedId) {
        let current = nextSourcesMap.get(row.matchedId);
        if (!current) continue;

        const addVal = row.sourceAdd ?? 0;
        const reduceVal = row.sourceReduce ?? 0;
        const transferVal = row.sourceTransferOut ?? 0;

        const applyStep = (
          movementType: 'TOP_UP' | 'TOP_DOWN' | 'TRANSFER_OUT',
          stepAmount: number,
          stepReason: string,
          targetLabel?: string
        ) => {
          if (!current) return;
          let dest: BudgetSource | null = null;
          if (movementType === 'TRANSFER_OUT' && targetLabel) {
            const lowerTarget = targetLabel.trim().toLowerCase();
            dest =
              Array.from(nextSourcesMap.values()).find(
                (cand) =>
                  cand.id !== current!.id &&
                  cand.fiscalYear === current!.fiscalYear &&
                  (cand.code.trim().toLowerCase() === lowerTarget ||
                    cand.activityName.trim().toLowerCase() === lowerTarget ||
                    lowerTarget.includes(cand.code.trim().toLowerCase()))
              ) ?? null;
          }
          const res = applyBudgetSourceAdjustment({
            current,
            destinationSource: dest,
            movementId: generateDocId('smv'),
            destinationMovementId: dest ? generateDocId('smv') : undefined,
            input: {
              movementType,
              amount: stepAmount,
              destinationSourceId: dest?.id,
              externalTargetLabel: !dest ? targetLabel : undefined,
              reason: stepReason,
              changedBy: defaultChangedBy,
              source: 'EXCEL_UPLOAD',
              activityName: row.activityName || current.activityName,
              sourceCategory: row.sourceCategory ?? current.sourceCategory,
              quarter: row.quarter ?? current.quarter,
              notes: row.notes,
            },
            timestampIso: nowIso,
          });
          current = res.updatedSource;
          nextSourcesMap.set(current.id, current);
          updatedSourceIds.add(current.id);
          newMovs.push(res.movement);
          if (res.updatedDestination && res.destinationMovement) {
            nextSourcesMap.set(res.updatedDestination.id, res.updatedDestination);
            updatedSourceIds.add(res.updatedDestination.id);
            newMovs.push(res.destinationMovement);
          }
        };

        if (addVal > 0 || reduceVal > 0 || transferVal > 0) {
          if (addVal > 0) {
            applyStep('TOP_UP', addVal, row.reason || 'Tambah budget via Upload Excel');
          }
          if (reduceVal > 0) {
            applyStep('TOP_DOWN', reduceVal, row.reason || 'Kurangi budget via Upload Excel');
          }
          if (transferVal > 0) {
            applyStep(
              'TRANSFER_OUT',
              transferVal,
              row.reason || 'Pindah keluar budget via Upload Excel',
              row.transferTargetName || 'Pos Luar / Realokasi Eksternal'
            );
          }
        } else {
          const directDelta = row.amount - current.currentAmount;
          if (directDelta > 0) {
            applyStep('TOP_UP', directDelta, row.reason || 'Penyesuaian Budget Approval via Excel');
          } else if (directDelta < 0) {
            applyStep(
              'TOP_DOWN',
              Math.abs(directDelta),
              row.reason || 'Penyesuaian Budget Approval via Excel'
            );
          } else {
            applyStep('TOP_UP', 0, row.reason || 'Pembaruan detail Budget Approval via Excel');
          }
        }
      }
    }

    /* ---------- 2. SHEET 2: SP ---------- */
    const spRows = parsed.sheets.SP.rows.filter(
      (r) => r.action === 'CREATE' || r.action === 'UPDATE'
    );
    let movedCount = 0;
    for (const row of spRows) {
      const resolvedSourceId = row.matchedSourceId
        ? (tempSourceIdMap.get(row.matchedSourceId) ?? row.matchedSourceId)
        : '';
      const matchedSource = resolvedSourceId ? nextSourcesMap.get(resolvedSourceId) : undefined;

      if (row.action === 'CREATE') {
        const realSpId = generateDocId('bgt');
        const entry = buildBudgetEntryFromInput(
          realSpId,
          ownerId,
          {
            entryType: 'STANDARD',
            budgetSourceId: matchedSource?.id ?? resolvedSourceId,
            sourceCategory: matchedSource?.sourceCategory ?? row.sourceCategory,
            activityName: row.activityName,
            category: 'SP',
            vendor: 'Multi Vendor',
            transactionDate: row.transactionDate,
            budgetPeriodStart: row.budgetPeriodStart,
            budgetPeriodEnd: row.budgetPeriodEnd,
            spNumber: row.spNumber,
            spAmount: row.amount,
            quotationNumber: '',
            poNumber: '',
            eApprovalNumber: '',
            actualAmount: 0,
            pphRate: 5,
            status: 'DRAFT',
            notes: row.notes,
          },
          nowIso
        );
        if (entry.quarterNote) movedCount += 1;
        tempSpIdMap.set(`__new_sp_${row.rowNumber}`, realSpId);
        newBudgets.push(entry);
        nextBudgetsMap.set(entry.id, entry);
      } else if (row.action === 'UPDATE' && row.matchedId) {
        const current = nextBudgetsMap.get(row.matchedId);
        if (!current) continue;
        const { updatedEntry, revision } = applyBudgetRevision(
          current,
          generateDocId('rev'),
          {
            budgetSourceId: (matchedSource?.id ?? resolvedSourceId) || current.budgetSourceId,
            sourceCategory:
              matchedSource?.sourceCategory ?? row.sourceCategory ?? current.sourceCategory,
            activityName: row.activityName || current.activityName,
            category: current.category || 'SP',
            vendor: current.vendor || 'Multi Vendor',
            transactionDate: row.transactionDate || current.transactionDate,
            budgetPeriodStart: row.budgetPeriodStart || current.budgetPeriodStart,
            budgetPeriodEnd: row.budgetPeriodEnd || current.budgetPeriodEnd,
            spNumber: row.spNumber || current.spNumber,
            spAmount: row.amount > 0 ? row.amount : current.spAmount,
            quotationNumber: current.quotationNumber,
            poNumber: current.poNumber,
            eApprovalNumber: current.eApprovalNumber,
            actualAmount: current.eApprovalAmount,
            pphRate: 5,
            status: current.status,
            notes: row.notes,
            reason: row.reason || 'Top Up / Top Down SP via Upload Excel',
            changedBy: defaultChangedBy,
            source: 'EXCEL_UPLOAD',
          },
          nowIso
        );
        const withNote: BudgetEntry = {
          ...updatedEntry,
          quarterNote: updatedEntry.quarterNote || row.quarterNote || '',
        };
        if (resolveSpEffectiveQuarter(withNote).wasMovedByTitle) movedCount += 1;
        nextBudgetsMap.set(withNote.id, withNote);
        updatedBudgetIds.add(withNote.id);
        newRevisions.push(revision);
      }
    }

    /* ---------- 3. SHEET 3: ACTUAL (QUOTATION) ---------- */
    const qtnRows = parsed.sheets.QUOTATION.rows.filter(
      (r) => r.action === 'CREATE' || r.action === 'UPDATE'
    );
    const touchedSpParentIds = new Set<string>();
    for (const row of qtnRows) {
      const resolvedParentSpId = row.matchedParentSpId
        ? (tempSpIdMap.get(row.matchedParentSpId) ?? row.matchedParentSpId)
        : '';
      if (!resolvedParentSpId) continue;
      const parentSp = nextBudgetsMap.get(resolvedParentSpId);
      if (!parentSp) continue;

      if (row.action === 'CREATE') {
        const item = buildQuotationItemFromInput(
          generateDocId('qtn'),
          ownerId,
          parentSp,
          {
            spId: parentSp.id,
            activityName: row.activityName,
            vendor: row.vendor,
            transactionDate: parentSp.transactionDate,
            budgetPeriodStart: parentSp.budgetPeriodStart,
            budgetPeriodEnd: parentSp.budgetPeriodEnd,
            quotationNumber: row.quotationNumber,
            poNumber: row.poNumber,
            eApprovalNumber: row.eApprovalNumber,
            amount: row.amount,
            status: resolveStatusFromLabel(row.statusLabel),
            notes: row.notes,
          },
          nowIso
        );
        newQuotations.push(item);
        nextQuotationsMap.set(item.id, item);
        touchedSpParentIds.add(parentSp.id);
      } else if (row.action === 'UPDATE' && row.matchedId) {
        const currentItem = nextQuotationsMap.get(row.matchedId);
        if (!currentItem) continue;
        const spItems = Array.from(nextQuotationsMap.values()).filter(
          (q) => q.spId === parentSp.id
        );
        const nextStatus = row.statusLabel
          ? resolveStatusFromLabel(row.statusLabel)
          : currentItem.status;
        const { updatedItem, updatedParentSp, revision } = applyQuotationRevision(
          currentItem,
          parentSp,
          spItems,
          generateDocId('rev'),
          {
            activityName: row.activityName || currentItem.activityName,
            vendor: row.vendor || currentItem.vendor,
            transactionDate: parentSp.transactionDate,
            budgetPeriodStart: parentSp.budgetPeriodStart,
            budgetPeriodEnd: parentSp.budgetPeriodEnd,
            quotationNumber: row.quotationNumber || currentItem.quotationNumber,
            poNumber: row.poNumber || currentItem.poNumber,
            eApprovalNumber: row.eApprovalNumber || currentItem.eApprovalNumber,
            amount: row.amount > 0 ? row.amount : currentItem.amount,
            status: nextStatus,
            notes: row.notes,
            reason: row.reason || 'Revisi Aktual via Upload Excel',
            changedBy: defaultChangedBy,
            source: 'EXCEL_UPLOAD',
          },
          nowIso
        );
        nextQuotationsMap.set(updatedItem.id, updatedItem);
        updatedQuotationIds.add(updatedItem.id);
        nextBudgetsMap.set(updatedParentSp.id, updatedParentSp);
        if (!newBudgets.some((b) => b.id === updatedParentSp.id)) {
          updatedBudgetIds.add(updatedParentSp.id);
        } else {
          const idx = newBudgets.findIndex((b) => b.id === updatedParentSp.id);
          if (idx >= 0) newBudgets[idx] = updatedParentSp;
        }
        newRevisions.push(revision);
      }
    }

    if (touchedSpParentIds.size > 0) {
      const allNextQtns = Array.from(nextQuotationsMap.values());
      for (const spId of touchedSpParentIds) {
        const parentSp = nextBudgetsMap.get(spId);
        if (!parentSp) continue;
        const synced = syncParentSpTotalsFromItems(parentSp, allNextQtns, nowIso);
        nextBudgetsMap.set(spId, synced);
        const newIdx = newBudgets.findIndex((b) => b.id === spId);
        if (newIdx >= 0) {
          newBudgets[newIdx] = synced;
        } else {
          updatedBudgetIds.add(spId);
        }
      }
    }

    /* ---------- 4. SHEET 4: BPH ---------- */
    const bphRows = parsed.sheets.BPH.rows.filter(
      (r) => r.action === 'CREATE' || r.action === 'UPDATE'
    );
    const touchedBphParentIds = new Set<string>();
    const createdBphParentByKey = new Map<string, BudgetEntry>();
    const oldBphSnapshots = new Map<string, BudgetEntry>();

    for (const row of bphRows) {
      const rate: BphPphRate =
        row.pphRate === 2 || row.pphRate === 2.5 || row.pphRate === 5 ? row.pphRate : 5;
      const basicPrice = row.basicPrice ?? row.amount;
      const cogs = row.cogs ?? 0;
      const recipientType = row.recipientType ?? (rate === 2 ? 'PERUSAHAAN_LEMBAGA' : 'PRIBADI');
      const recipientName = row.recipientName || row.vendor;

      if (row.action === 'CREATE') {
        let parent: BudgetEntry | undefined = row.matchedParentBphId
          ? nextBudgetsMap.get(row.matchedParentBphId)
          : undefined;
        const groupKey = `${row.activityName.trim().toLowerCase()}|${row.transactionDate}`;
        if (!parent) parent = createdBphParentByKey.get(groupKey);

        if (!parent) {
          parent = buildBudgetEntryFromInput(
            generateDocId('bgt'),
            ownerId,
            {
              entryType: 'BPH',
              activityName: row.activityName,
              category: 'Sponsor Produk BPH',
              vendor: recipientName,
              transactionDate: row.transactionDate,
              budgetPeriodStart: row.transactionDate,
              budgetPeriodEnd: row.transactionDate,
              spNumber: '',
              spAmount: 0,
              quotationNumber: '',
              poNumber: '',
              eApprovalNumber: row.eApprovalNumber,
              actualAmount: basicPrice,
              pphRate: rate,
              cogs,
              basicPrice,
              recipientType,
              recipientName,
              npwp: row.npwp ?? '',
              ktp: row.ktp ?? '',
              address: row.address ?? '',
              productName: row.productName ?? '',
              qty: row.qty ?? 1,
              status: resolveStatusFromLabel(row.statusLabel),
              notes: row.notes,
            },
            nowIso
          );
          newBudgets.push(parent);
          nextBudgetsMap.set(parent.id, parent);
          createdBphParentByKey.set(groupKey, parent);
        } else if (
          !oldBphSnapshots.has(parent.id) &&
          !newBudgets.some((b) => b.id === parent!.id)
        ) {
          oldBphSnapshots.set(parent.id, { ...parent });
        }

        const newItem = buildBphLineItemFromInput({
          id: generateDocId('bpi'),
          ownerId,
          bphId: parent.id,
          fiscalYear: parent.fiscalYear,
          input: {
            recipientType,
            recipientName,
            npwp: row.npwp ?? '',
            ktp: row.ktp ?? '',
            address: row.address ?? '',
            productName: row.productName ?? '',
            qty: row.qty ?? 1,
            cogs,
            basicPrice,
            pphRate: rate,
          },
          timestampIso: nowIso,
        });
        newBphItems.push(newItem);
        nextBphItemsMap.set(newItem.id, newItem);
        touchedBphParentIds.add(parent.id);
      } else if (row.action === 'UPDATE' && row.matchedParentBphId) {
        const parent = nextBudgetsMap.get(row.matchedParentBphId);
        if (!parent) continue;
        if (!oldBphSnapshots.has(parent.id)) oldBphSnapshots.set(parent.id, { ...parent });

        const existingItemId = row.matchedBphItemId;
        const existingItem =
          existingItemId && !existingItemId.endsWith('-legacy')
            ? nextBphItemsMap.get(existingItemId)
            : undefined;

        if (existingItem) {
          const rebuilt = buildBphLineItemFromInput({
            id: existingItem.id,
            ownerId,
            bphId: parent.id,
            fiscalYear: parent.fiscalYear,
            input: {
              recipientType,
              recipientName: recipientName || existingItem.recipientName,
              npwp: row.npwp ?? existingItem.npwp,
              ktp: row.ktp ?? existingItem.ktp,
              address: row.address ?? existingItem.address,
              productName: row.productName ?? existingItem.productName,
              qty: row.qty ?? existingItem.qty,
              cogs: row.cogs ?? existingItem.cogs,
              basicPrice: basicPrice > 0 ? basicPrice : existingItem.basicPrice,
              pphRate: rate,
            },
            timestampIso: nowIso,
            createdAtIso: existingItem.createdAt,
          });
          nextBphItemsMap.set(rebuilt.id, rebuilt);
          updatedBphItemIds.add(rebuilt.id);
        } else {
          const migrated = buildBphLineItemFromInput({
            id: generateDocId('bpi'),
            ownerId,
            bphId: parent.id,
            fiscalYear: parent.fiscalYear,
            input: {
              recipientType,
              recipientName,
              npwp: row.npwp ?? '',
              ktp: row.ktp ?? '',
              address: row.address ?? '',
              productName: row.productName ?? '',
              qty: row.qty ?? 1,
              cogs,
              basicPrice,
              pphRate: rate,
            },
            timestampIso: nowIso,
          });
          newBphItems.push(migrated);
          nextBphItemsMap.set(migrated.id, migrated);
        }
        touchedBphParentIds.add(parent.id);
      }
    }

    const allNextBphItems = Array.from(nextBphItemsMap.values());
    for (const parentId of touchedBphParentIds) {
      const parent = nextBudgetsMap.get(parentId);
      if (!parent) continue;
      const parentItems = allNextBphItems.filter((it) => it.bphId === parentId);
      const synced = syncParentBphTotalsFromItems(parent, parentItems, nowIso);
      const newIdx = newBudgets.findIndex((b) => b.id === parentId);
      if (newIdx >= 0) {
        newBudgets[newIdx] = synced;
        nextBudgetsMap.set(parentId, synced);
      } else {
        const snap = oldBphSnapshots.get(parentId) ?? parent;
        const nextRevNum = snap.revisionCount + 1;
        const finalSynced: BudgetEntry = { ...synced, revisionCount: nextRevNum };
        nextBudgetsMap.set(parentId, finalSynced);
        updatedBudgetIds.add(parentId);
        newRevisions.push({
          id: generateDocId('rev'),
          ownerId,
          budgetId: parentId,
          targetType: 'BPH',
          targetId: parentId,
          revisionNumber: nextRevNum,
          oldActivityName: snap.activityName,
          newActivityName: finalSynced.activityName,
          oldVendor: snap.vendor,
          newVendor: finalSynced.vendor,
          oldSpAmount: 0,
          newSpAmount: 0,
          oldActualAmount: snap.eApprovalAmount,
          newActualAmount: finalSynced.eApprovalAmount,
          oldPphRate: snap.pphRate,
          newPphRate: finalSynced.pphRate,
          oldPphAmount: snap.pphAmount,
          newPphAmount: finalSynced.pphAmount,
          oldPeriodEnd: snap.budgetPeriodEnd,
          newPeriodEnd: finalSynced.budgetPeriodEnd,
          oldStatus: snap.status,
          newStatus: finalSynced.status,
          reason: 'Pembaruan BPH via Upload Excel 4 Sheet',
          syncSummary: `Upload Excel BPH (${parentItems.length} penerima/produk)`,
          source: 'EXCEL_UPLOAD',
          changedBy: defaultChangedBy,
          changedAt: nowIso,
        });
      }
    }

    const updatedSources = Array.from(updatedSourceIds)
      .map((id) => nextSourcesMap.get(id))
      .filter((x): x is BudgetSource => Boolean(x));
    const updatedBudgets = Array.from(updatedBudgetIds)
      .map((id) => nextBudgetsMap.get(id))
      .filter((x): x is BudgetEntry => Boolean(x));
    const updatedQuotations = Array.from(updatedQuotationIds)
      .map((id) => nextQuotationsMap.get(id))
      .filter((x): x is QuotationItem => Boolean(x));
    const updatedBphItems = Array.from(updatedBphItemIds)
      .map((id) => nextBphItemsMap.get(id))
      .filter((x): x is BphLineItem => Boolean(x));

    if (user) {
      await commitCloudExcelImport({
        uid: user.uid,
        newSources,
        updatedSources,
        newSourceMovements: newMovs,
        newBudgets,
        updatedBudgets,
        newBphItems,
        updatedBphItems,
        newQuotations,
        updatedQuotations,
        newRevisions,
      });
    }

    setBudgetSources(Array.from(nextSourcesMap.values()));
    if (newMovs.length > 0) setSourceMovements((prev) => [...newMovs, ...prev]);
    setBudgets(Array.from(nextBudgetsMap.values()));
    setQuotations(Array.from(nextQuotationsMap.values()));
    setBphItems(allNextBphItems);
    if (newRevisions.length > 0) setRevisions((prev) => [...newRevisions, ...prev]);

    updateSyncReminder(null);

    const summaryParts: string[] = [];
    if (newSources.length + updatedSources.length > 0) {
      summaryParts.push(`${newSources.length + updatedSources.length} Budget Approval`);
    }
    const spChangedTotal = spRows.length;
    if (spChangedTotal > 0) summaryParts.push(`${spChangedTotal} SP`);
    if (newQuotations.length + updatedQuotations.length > 0) {
      summaryParts.push(`${newQuotations.length + updatedQuotations.length} Actual`);
    }
    if (newBphItems.length + updatedBphItems.length > 0) {
      summaryParts.push(`${newBphItems.length + updatedBphItems.length} BPH`);
    }
    if (movedCount > 0) summaryParts.push(`${movedCount} pindah Q otomatis`);

    if (uploadedMeta?.fileName) {
      rememberUploadedFileName(fiscalYear, uploadedMeta.fileName);
    }

    let driveBackupSuffix = '';
    if (uploadedMeta?.rawBuffer && driveAccessToken) {
      try {
        const driveFileName = buildTimestampedDriveFileName(
          uploadedMeta.fileName || `Corcom-Budget-FY${fiscalYear}-AllInOne.xlsx`
        );
        await uploadExcelToGoogleDrive(driveAccessToken, {
          fileName: driveFileName,
          buffer: uploadedMeta.rawBuffer,
          description: `Upload otomatis Corcom Budget Monitor FY${fiscalYear} oleh ${defaultChangedBy}`,
        });
        setDriveRefreshSignal((n) => n + 1);
        driveBackupSuffix = ' · Tersimpan ke Google Drive';
      } catch (err) {
        if (err instanceof DriveAuthExpiredError) {
          clearDriveAccessToken();
          setDriveAccessToken(null);
          driveBackupSuffix = ' · Sesi Google Drive kedaluwarsa (hubungkan ulang di Panel Admin)';
        } else {
          driveBackupSuffix = ' · Gagal auto-backup ke Google Drive';
        }
      }
    }

    showToast(
      'success',
      summaryParts.length > 0
        ? `1 File Excel (4 Sheet) berhasil diterapkan: ${summaryParts.join(' · ')}.${driveBackupSuffix}`
        : `File Excel dibaca tanpa perubahan baru.${driveBackupSuffix}`
    );
  };

  const handleBackupCurrentDataToDrive = async (): Promise<DriveUploadedFile | null> => {
    if (!isAdmin) {
      setShowAdminLoginModal(true);
      return null;
    }
    if (!driveAccessToken) {
      showToast('error', 'Hubungkan akun Google Drive terlebih dahulu.');
      return null;
    }
    try {
      const { filename, buffer } = await buildUnifiedDataWorkbookBuffer({
        fiscalYear,
        existingSources: budgetSources,
        existingSpEntries,
        existingQuotations: quotations,
        existingBphEntries,
        existingBphItems: bphItems,
        customFileName: lastUploadedFileNameByFy[fiscalYear],
      });
      const bytes = new Uint8Array(buffer);
      const arrayBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      const driveFileName = buildTimestampedDriveFileName(filename);
      const uploaded = await uploadExcelToGoogleDrive(driveAccessToken, {
        fileName: driveFileName,
        buffer: arrayBuffer,
        description: `Backup manual Corcom Budget Monitor FY${fiscalYear} oleh ${defaultChangedBy}`,
      });
      setDriveRefreshSignal((n) => n + 1);
      showToast('success', `Data FY${fiscalYear} berhasil dibackup ke Google Drive: ${uploaded.name}`);
      return uploaded;
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) {
        clearDriveAccessToken();
        setDriveAccessToken(null);
        showToast('error', 'Sesi Google Drive kedaluwarsa. Silakan hubungkan ulang.');
        return null;
      }
      showToast(
        'error',
        err instanceof Error ? err.message : 'Gagal mencadangkan data ke Google Drive.'
      );
      return null;
    }
  };

  const handleDownloadPlugAndPlayExcel = async () => {
    if (!isAdmin) {
      setShowAdminLoginModal(true);
      return;
    }
    try {
      const savedName = lastUploadedFileNameByFy[fiscalYear];
      const downloadedName = await downloadUnifiedDataExcel({
        fiscalYear,
        existingSources: budgetSources,
        existingSpEntries,
        existingQuotations: quotations,
        existingBphEntries,
        existingBphItems: bphItems,
        customFileName: savedName,
      });
      showToast('success', `Data Excel Plug & Play berhasil diunduh: ${downloadedName}`);
    } catch (err) {
      console.error(err);
      showToast('error', 'Gagal mengunduh Data Excel.');
    }
  };

  const handleExportExcel = async () => {
    if (!isAdmin) {
      setShowAdminLoginModal(true);
      return;
    }
    setExporting(true);
    try {
      const filename = await exportBudgetExcel({
        summary,
        budgetSources,
        entries: budgets,
        bphItems,
        quotations,
        revisions,
      });
      showToast('success', `Report Excel berhasil diunduh: ${filename}`);
    } catch (err) {
      console.error(err);
      showToast('error', 'Gagal mengekspor Report Excel. Silakan coba kembali.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="min-h-screen flex bg-[#F4F6FA] text-[#172033]">
      <Sidebar
        activeView={activeView}
        onSelectView={setActiveView}
        fiscalYear={fiscalYear}
        sourceCount={fySourceCount}
        spCount={summary.spCount}
        revisionTotalCount={fyRevisionCount}
        bphCount={fyBphCount}
        warningCount={warningCount}
        isAdmin={isAdmin}
        adminSession={adminSession}
        onOpenAdminLogin={() => setShowAdminLoginModal(true)}
        onAdminLogout={() => void handleAdminLogout()}
        user={user}
        authLoading={authLoading}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Compact Top Bar */}
        <header className="h-16 bg-white border-b border-[#DCE3EC] px-4 sm:px-5 flex items-center justify-between gap-3 sticky top-0 z-30 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Buka menu navigasi"
              className="lg:hidden p-1.5 -ml-1.5 text-[#475569] hover:text-[#0F172A] rounded-lg"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="lg:hidden shrink-0">
              <PanasonicLogo compact />
            </div>
            <div className="min-w-0 flex items-baseline gap-2.5">
              <h1 className="font-display text-base sm:text-lg font-extrabold text-[#0F172A] tracking-tight truncate">
                {VIEW_TITLES[activeView]}
              </h1>
              <span className="text-xs font-semibold text-[#64748B] truncate hidden md:inline">
                Apr {fiscalYear} – Mar {fiscalYear + 1}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div
              className="inline-flex items-center p-0.5 bg-[#F1F5F9] border border-[#DCE3EC] rounded-lg"
              role="group"
              aria-label="Pilih Fiscal Year Panasonic"
            >
              {availableFYs.map((fy) => (
                <button
                  key={fy}
                  type="button"
                  onClick={() => {
                    setFiscalYear(fy);
                    setSpQuarterFilter('ALL');
                  }}
                  className={`h-8 px-2.5 text-xs font-extrabold tabular-nums rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    fiscalYear === fy
                      ? 'bg-[#0041C0] text-white shadow-xs'
                      : 'text-[#475569] hover:text-[#0F172A]'
                  }`}
                >
                  FY{fy}
                </button>
              ))}
            </div>

            {isAdmin ? (
              <>
                <button
                  type="button"
                  onClick={() =>
                    openUploadHub(activeView === 'bph' ? 'BPH' : 'SOURCE')
                  }
                  className="inline-flex items-center gap-1.5 h-9 px-3 text-sm font-bold text-[#0F766E] bg-[#ECFDF5] border border-[#99F6E4] hover:bg-[#D1FAE5] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Upload className="w-4 h-4 shrink-0" />
                  <span className="hidden lg:inline">Upload Excel</span>
                </button>

                <button
                  type="button"
                  onClick={handleDownloadPlugAndPlayExcel}
                  title={
                    lastUploadedFileNameByFy[fiscalYear]
                      ? `Download Data Excel Plug & Play (${lastUploadedFileNameByFy[fiscalYear]})`
                      : 'Download Data Excel 4 Sheet (Plug & Play)'
                  }
                  className="inline-flex items-center gap-1.5 h-9 px-3 text-sm font-semibold text-[#1D4ED8] bg-[#EFF6FF] border border-[#BFDBFE] hover:bg-[#DBEAFE] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <FileSpreadsheet className="w-4 h-4 shrink-0" />
                  <span className="hidden xl:inline">Data Excel</span>
                </button>

                <button
                  type="button"
                  onClick={handleExportExcel}
                  disabled={exporting}
                  className="inline-flex items-center gap-1.5 h-9 px-3 text-sm font-semibold text-[#1E293B] bg-white border border-[#CBD5E1] hover:bg-[#F8FAFC] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Download className="w-4 h-4 shrink-0" />
                  <span className="hidden lg:inline">
                    {exporting ? 'Menyiapkan...' : 'Report Excel'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setResetConfirmText('');
                    setShowResetModal(true);
                  }}
                  title="Hapus massal / Reset data dari 0"
                  aria-label="Reset data dari 0"
                  className="inline-flex items-center gap-1.5 h-9 px-2.5 text-sm font-semibold text-[#BE123C] bg-[#FFF1F2] border border-[#FECDD3] hover:bg-[#FFE4E6] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4 shrink-0" />
                  <span className="hidden xl:inline">Reset</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (activeView === 'bph') {
                      setAddModalSourceId(undefined);
                      setAddModalType('BPH');
                    } else if (activeView === 'workspace') {
                      setSourceModalState({ mode: 'CREATE', editingSource: null });
                    } else {
                      setAddModalSourceId(undefined);
                      setAddModalType('STANDARD');
                    }
                  }}
                  className="inline-flex items-center gap-1.5 h-9 px-3.5 text-sm font-bold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-xs"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span className="hidden sm:inline">
                    {activeView === 'bph'
                      ? 'Tambah BPH'
                      : activeView === 'workspace'
                        ? 'Budget Approval'
                        : 'Tambah SP'}
                  </span>
                  <span className="sm:hidden">Tambah</span>
                </button>
              </>
            ) : (
              <div className="flex items-center gap-2">
                <span className="hidden md:inline-flex items-center gap-1.5 h-9 px-2.5 text-xs font-bold text-[#475569] bg-[#F8FAFC] border border-[#DCE3EC] rounded-lg whitespace-nowrap">
                  <Eye className="w-3.5 h-3.5 text-[#64748B]" />
                  Non-Admin
                </span>
                <button
                  type="button"
                  onClick={() => setShowAdminLoginModal(true)}
                  className="inline-flex items-center gap-1.5 h-9 px-3.5 text-sm font-bold text-white bg-[#0041C0] hover:bg-[#003299] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-xs"
                >
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                  <span>Login Admin</span>
                </button>
              </div>
            )}
          </div>
        </header>

        {/* Main Workspace Viewport */}
        <main className="flex-1 p-3.5 sm:p-4 max-w-[1440px] w-full mx-auto space-y-3.5">
          {isAdmin && !cloudLoading && budgets.length === 0 && budgetSources.length === 0 && (
            <div className="bg-white border border-[#DCE3EC] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="space-y-0.5">
                <div className="text-sm font-bold text-[#172033]">
                  {user ? 'Ruang Kerja Cloud Anda Masih Kosong' : 'Data Masih Kosong (Mulai dari 0)'}
                </div>
                <p className="text-xs text-[#475569]">
                  {user
                    ? 'Mulai dengan mengunggah 1 File Excel (4 Sheet), tambah manual, atau muat contoh FY2026 ke cloud.'
                    : 'Tambah Budget Approval, unggah 1 File Excel (4 Sheet), atau muat contoh data FY2026.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => openUploadHub('SOURCE')}
                  className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-semibold text-[#1F6E5C] bg-[#EAF6F2] border border-[#BCE0D5] hover:bg-[#DDF0E9] rounded-lg cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Upload Excel (4 Sheet)
                </button>
                {user ? (
                  <>
                    <button
                      type="button"
                      disabled={seedingCloud}
                      onClick={() => handleSeedCloud('local')}
                      className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-semibold text-[#172033] border border-[#CBD5E1] hover:bg-[#F4F6FA] rounded-lg cursor-pointer"
                    >
                      <CloudUpload className="w-3.5 h-3.5" />
                      Impor Lokal
                    </button>
                    <button
                      type="button"
                      disabled={seedingCloud}
                      onClick={() => handleSeedCloud('template')}
                      className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-semibold text-white bg-[#2B5B8C] hover:bg-[#234A72] rounded-lg cursor-pointer"
                    >
                      <Database className="w-3.5 h-3.5" />
                      {seedingCloud ? 'Memuat...' : 'Muat Contoh FY2026'}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={handleLoadLocalSeed}
                    className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-semibold text-white bg-[#2B5B8C] hover:bg-[#234A72] rounded-lg cursor-pointer"
                  >
                    <Database className="w-3.5 h-3.5" />
                    Muat Contoh FY2026
                  </button>
                )}
              </div>
            </div>
          )}

          {!authReady || cloudLoading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
              {[1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className="h-24 bg-white border border-[#E2E8F0] rounded-xl animate-pulse"
                />
              ))}
            </div>
          ) : activeView === 'overview' ? (
            <OverviewView
              summary={summary}
              budgetSources={budgetSources}
              entries={budgets}
              quotations={quotations}
              bphItems={bphItems}
              revisions={revisions}
              readOnly={readOnly}
              syncReminder={syncReminder}
              onDismissSyncReminder={() => updateSyncReminder(null)}
              onOpenUploadStep={(mode) => openUploadHub(mode)}
              onOpenDrilldown={(payload) => {
                setDrilldown(payload);
                sendPageEvent('drilldown', `Detail: ${payload.title}`);
              }}
              onJumpToWorkspace={(mode = 'hierarchy', quarter = 'ALL') => {
                setWorkspaceMode(mode);
                setSpQuarterFilter(quarter);
                setActiveView('workspace');
              }}
              onJumpToBph={() => setActiveView('bph')}
              onJumpToSchedule={(subTab = 'timeline') => {
                setScheduleSubTab(subTab);
                setActiveView('schedule');
              }}
              onOpenHistory={(entry) => setHistoryEntry(entry)}
              onOpenRevisionsTab={() => setActiveView('revisions')}
            />
          ) : activeView === 'workspace' ? (
            <IntegratedBudgetWorkspace
              fiscalYear={fiscalYear}
              budgetSources={budgetSources}
              sourceMovements={sourceMovements}
              entries={budgets}
              quotations={quotations}
              revisions={revisions}
              readOnly={readOnly}
              initialMode={workspaceMode}
              initialQuarterFilter={spQuarterFilter}
              syncReminder={syncReminder}
              onDismissSyncReminder={() => updateSyncReminder(null)}
              onOpenCreateSource={() =>
                setSourceModalState({ mode: 'CREATE', editingSource: null })
              }
              onOpenAdjustSource={(src) =>
                setSourceModalState({ mode: 'ADJUST', editingSource: src })
              }
              onDeleteSource={handleDeleteBudgetSource}
              onOpenAddSpForSource={(src) => {
                setAddModalSourceId(src?.id);
                setAddModalType('STANDARD');
              }}
              onOpenAddQuotation={(sp) =>
                setQuotationModalState({ parentSp: sp, editingItem: null })
              }
              onOpenReviseSp={(sp) => setRevisingEntry(sp)}
              onOpenReviseQuotation={(item, sp) =>
                setQuotationModalState({ parentSp: sp, editingItem: item })
              }
              onOpenSpHistory={(sp) => setHistoryEntry(sp)}
              onDeleteSp={handleDeleteEntry}
              onDeleteQuotation={handleDeleteQuotation}
              onOpenUploadHub={(mode) => openUploadHub(mode)}
            />
          ) : activeView === 'bph' ? (
            <BphView
              entries={budgets}
              bphItems={bphItems}
              summary={summary}
              readOnly={readOnly}
              onOpenAddBph={() => {
                setAddModalSourceId(undefined);
                setAddModalType('BPH');
              }}
              onOpenUploadBph={() => openUploadHub('BPH')}
              onOpenRevise={(entry) => setRevisingEntry(entry)}
              onOpenHistory={(entry) => setHistoryEntry(entry)}
              onDelete={handleDeleteEntry}
            />
          ) : activeView === 'schedule' ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div
                  className="inline-flex items-center p-1 bg-white border border-[#DCE3EC] rounded-xl shadow-xs"
                  role="tablist"
                  aria-label="Mode Bulanan atau Timeline"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={scheduleSubTab === 'monthly'}
                    onClick={() => setScheduleSubTab('monthly')}
                    className={`px-3.5 py-1.5 text-sm font-bold rounded-lg cursor-pointer transition-colors ${
                      scheduleSubTab === 'monthly'
                        ? 'bg-[#7C3AED] text-white shadow-xs'
                        : 'text-[#475569] hover:text-[#0F172A]'
                    }`}
                  >
                    Monitoring Bulanan (Approval &amp; SP)
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={scheduleSubTab === 'timeline'}
                    onClick={() => setScheduleSubTab('timeline')}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-sm font-bold rounded-lg cursor-pointer transition-colors ${
                      scheduleSubTab === 'timeline'
                        ? 'bg-[#2563EB] text-white shadow-xs'
                        : 'text-[#475569] hover:text-[#0F172A]'
                    }`}
                  >
                    <span>Timeline &amp; Warning</span>
                    {warningCount > 0 && (
                      <span
                        className={`text-xs font-extrabold tabular-nums ${
                          scheduleSubTab === 'timeline' ? 'text-white/95' : 'text-[#E11D48]'
                        }`}
                      >
                        ({warningCount})
                      </span>
                    )}
                  </button>
                </div>
              </div>

              {scheduleSubTab === 'monthly' ? (
                <MonthlyView
                  summary={summary}
                  entries={budgets}
                  quotations={quotations}
                  budgetSources={budgetSources}
                  onOpenDrilldown={(payload) => setDrilldown(payload)}
                  onSelectSp={(sp) => setHistoryEntry(sp)}
                />
              ) : (
                <TimelineView
                  entries={budgets}
                  quotations={quotations}
                  revisions={revisions}
                  summary={summary}
                  onSelectSp={(sp) => setHistoryEntry(sp)}
                />
              )}
            </div>
          ) : activeView === 'admin' && isAdmin ? (
            <AdminPanelView
              adminSession={adminSession}
              onOpenAdminLogin={() => setShowAdminLoginModal(true)}
              onSessionExpired={() => setAdminSession(null)}
              user={user}
              driveAccessToken={driveAccessToken}
              driveAuthLoading={authLoading}
              onConnectDrive={handleSignIn}
              onDriveTokenExpired={() => {
                clearDriveAccessToken();
                setDriveAccessToken(null);
              }}
              onBackupCurrentDataToDrive={handleBackupCurrentDataToDrive}
              driveRefreshSignal={driveRefreshSignal}
              onNotice={showToast}
            />
          ) : (
            <RevisionLogView
              entries={budgets}
              revisions={revisions}
              fiscalYear={fiscalYear}
              onOpenHistory={(entry) => setHistoryEntry(entry)}
            />
          )}

          {/* Transparent, Optional High-Accuracy GPS Location Permission Notice */}
          {(locationOptInState === 'idle' ||
            locationOptInState === 'requesting' ||
            locationOptInState === 'granted') && (
            <div className="pt-2">
              <div className="rounded-xl border border-[#DCE3EC] bg-white px-4 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs text-[#475569]">
                <div className="flex items-center gap-2">
                  <MapPin
                    className={`w-4 h-4 shrink-0 ${
                      locationOptInState === 'granted' ? 'text-[#0D9488]' : 'text-[#0041C0]'
                    }`}
                  />
                  {locationOptInState === 'requesting' ? (
                    <span className="font-medium text-[#1D4ED8]">
                      Menyempurnakan akurasi GPS (target 2–5 meter jika perangkat mendukung)...
                    </span>
                  ) : locationOptInState === 'granted' ? (
                    <span className="font-medium text-[#0F766E]">
                      Lokasi GPS aktif
                      {locationAccuracy !== null ? ` (akurasi ±${locationAccuracy} m)` : ''} · Tercatat untuk statistik Panel Admin.
                    </span>
                  ) : (
                    <span>
                      Opsional: Bagikan lokasi GPS akurat (latitude/longitude) untuk statistik kunjungan Panel Admin.
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {locationOptInState === 'idle' && (
                    <>
                      <button
                        type="button"
                        onClick={handleRequestAccurateLocation}
                        className="px-3 py-1.5 font-bold text-[#0041C0] bg-[#EEF4FF] border border-[#B8D0FF] hover:bg-[#DBEAFE] rounded-lg cursor-pointer whitespace-nowrap"
                      >
                        Izinkan GPS Akurat
                      </button>
                      <button
                        type="button"
                        onClick={() => setLocationOptInState('dismissed')}
                        className="px-2.5 py-1.5 font-semibold text-[#64748B] hover:text-[#0F172A] rounded-lg cursor-pointer whitespace-nowrap"
                      >
                        Lewati
                      </button>
                    </>
                  )}
                  {locationOptInState === 'granted' && (
                    <button
                      type="button"
                      onClick={() => setLocationOptInState('dismissed')}
                      className="px-2.5 py-1 font-semibold text-[#64748B] hover:text-[#0F172A] rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      Tutup
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Admin Login Modal */}
      <AdminLoginModal
        open={showAdminLoginModal}
        onClose={() => setShowAdminLoginModal(false)}
        onAuthenticated={(session) => {
          setAdminSession(session);
          showToast('success', `Berhasil masuk sebagai Admin (${session.username}).`);
        }}
      />

      {/* Add / Adjust Source Budget Modal (Admin Only) */}
      {isAdmin && sourceModalState && (
        <SourceBudgetModal
          mode={sourceModalState.mode}
          fiscalYear={fiscalYear}
          existingSources={budgetSources}
          editingSource={sourceModalState.editingSource}
          defaultChangedBy={defaultChangedBy}
          onClose={() => setSourceModalState(null)}
          onCreate={handleCreateBudgetSource}
          onAdjust={handleAdjustBudgetSource}
        />
      )}

      {/* Add SP / BPH Modal (Admin Only) */}
      {isAdmin && addModalType && (
        <EntryFormModal
          fiscalYear={fiscalYear}
          budgetSources={budgetSources}
          existingEntries={budgets}
          initialBudgetSourceId={addModalSourceId}
          defaultEntryType={addModalType}
          onClose={() => {
            setAddModalType(null);
            setAddModalSourceId(undefined);
          }}
          onOpenCreateSource={() =>
            setSourceModalState({ mode: 'CREATE', editingSource: null })
          }
          onSubmit={handleAddEntry}
        />
      )}

      {/* Unified 1-File 4-Sheet Excel Upload / Download Modal (Admin Only) */}
      {isAdmin && (
        <ExcelUploadModal
          open={showUploadModal}
          initialMode={uploadInitialMode}
          fiscalYear={fiscalYear}
          existingSources={budgetSources}
          existingSpEntries={existingSpEntries}
          existingQuotations={quotations}
          existingBphEntries={existingBphEntries}
          existingBphItems={bphItems}
          lastUploadedFileName={lastUploadedFileNameByFy[fiscalYear]}
          driveConnected={Boolean(driveAccessToken)}
          driveEmail={user?.email ?? null}
          onConnectDrive={handleSignIn}
          syncReminder={syncReminder}
          onDismissReminder={() => updateSyncReminder(null)}
          onClose={() => setShowUploadModal(false)}
          onImportUnified={handleUnifiedExcelImport}
          onExportReport={handleExportExcel}
          onNotice={(msg) => showToast('success', msg)}
        />
      )}

      {/* Reset All Data Confirmation Modal (Admin Only) */}
      {isAdmin && showResetModal && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-modal-title"
        >
          <div
            className="fixed inset-0 bg-[#172033]/45 backdrop-blur-[1px]"
            onClick={() => !resettingAll && setShowResetModal(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 w-full max-w-md bg-white border border-[#E8B8BE] rounded-2xl shadow-2xl overflow-hidden">
            <div className="px-6 py-4 bg-[#FDEEEF] border-b border-[#E8B8BE] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-[#B83B4A]">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <h2 id="reset-modal-title" className="text-base font-bold">
                  Hapus Massal / Reset Data dari 0
                </h2>
              </div>
              <button
                type="button"
                disabled={resettingAll}
                onClick={() => setShowResetModal(false)}
                aria-label="Tutup dialog reset"
                className="p-1 text-[#B83B4A] hover:bg-[#FADCE0] rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4 text-sm text-[#334155]">
              <p className="leading-relaxed">
                Tindakan ini akan menghapus <strong>seluruh data</strong> di{' '}
                {user ? 'akun Cloud Firestore Anda' : 'penyimpanan lokal browser ini'}:
              </p>
              <div className="grid grid-cols-4 gap-2 font-mono text-center">
                <div className="p-2.5 rounded-lg bg-[#EAF6F2] border border-[#BCE0D5]">
                  <div className="text-lg font-bold text-[#1F6E5C]">{budgetSources.length}</div>
                  <div className="font-sans text-[11px] text-[#475569]">Approval</div>
                </div>
                <div className="p-2.5 rounded-lg bg-[#EBF2F9] border border-[#C6DAF0]">
                  <div className="text-lg font-bold text-[#2B5B8C]">{existingSpEntries.length}</div>
                  <div className="font-sans text-[11px] text-[#475569]">SP</div>
                </div>
                <div className="p-2.5 rounded-lg bg-[#EFEFF9] border border-[#D4D3EC]">
                  <div className="text-lg font-bold text-[#4F4E8C]">{quotations.length}</div>
                  <div className="font-sans text-[11px] text-[#475569]">Aktual</div>
                </div>
                <div className="p-2.5 rounded-lg bg-[#FEF4E8] border border-[#F0D3AF]">
                  <div className="text-lg font-bold text-[#9A5B1E]">{existingBphEntries.length}</div>
                  <div className="font-sans text-[11px] text-[#475569]">BPH</div>
                </div>
              </div>
              <p className="text-xs text-[#64748B]">
                Disarankan untuk mengunduh <strong>Laporan Summary</strong> atau data Excel terlebih dahulu sebagai cadangan.
              </p>
              <div className="space-y-1.5">
                <label htmlFor="reset-confirm-input" className="block text-sm font-semibold text-[#172033]">
                  Ketik <span className="font-mono text-[#B83B4A]">HAPUS</span> untuk konfirmasi:
                </label>
                <input
                  id="reset-confirm-input"
                  type="text"
                  value={resetConfirmText}
                  onChange={(e) => setResetConfirmText(e.target.value)}
                  placeholder="HAPUS"
                  autoComplete="off"
                  className="w-full px-3.5 py-2.5 text-sm font-mono border border-[#CBD5E1] rounded-lg focus:outline-none focus:border-[#B83B4A]"
                />
              </div>
            </div>
            <div className="px-6 py-4 bg-[#F4F6FA] border-t border-[#DCE3EC] flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={resettingAll}
                onClick={() => setShowResetModal(false)}
                className="px-4 py-2 text-sm font-semibold text-[#334155] bg-white border border-[#CBD5E1] hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={resettingAll || resetConfirmText.trim().toUpperCase() !== 'HAPUS'}
                onClick={handleResetAllData}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#B83B4A] hover:bg-[#9D2E3C] disabled:opacity-45 rounded-lg cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                {resettingAll ? 'Menghapus...' : 'Hapus Semua Data'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add / Revise Perintilan Quotation Modal (Admin Only) */}
      {isAdmin && quotationModalState && (
        <QuotationModal
          parentSp={quotationModalState.parentSp}
          parentSource={
            quotationModalState.parentSp.budgetSourceId
              ? budgetSources.find((s) => s.id === quotationModalState.parentSp.budgetSourceId) ??
                null
              : null
          }
          existingActualTotal={getSpActualAmount(quotationModalState.parentSp, quotations)}
          editingItem={quotationModalState.editingItem}
          defaultChangedBy={defaultChangedBy}
          onClose={() => setQuotationModalState(null)}
          onCreate={handleCreateQuotation}
          onRevise={handleReviseQuotation}
        />
      )}

      {/* SP / BPH Revision Modal (Admin Only) */}
      {isAdmin && revisingEntry && (
        <RevisionModal
          entry={revisingEntry}
          budgetSources={budgetSources}
          bphItems={bphItems}
          hasChildQuotations={
            revisingEntry.entryType === 'STANDARD' &&
            getQuotationItemsForSp(revisingEntry.id, quotations).length > 0
          }
          defaultChangedBy={defaultChangedBy}
          onClose={() => setRevisingEntry(null)}
          onSubmit={handleReviseEntry}
        />
      )}

      {/* Summary Drilldown Drawer */}
      {drilldown && (
        <SummaryDetailDrawer
          drilldown={drilldown}
          entries={budgets}
          bphItems={bphItems}
          quotations={quotations}
          fiscalYear={fiscalYear}
          readOnly={readOnly}
          onClose={() => setDrilldown(null)}
          onOpenSpHistory={(sp) => {
            setDrilldown(null);
            setHistoryEntry(sp);
          }}
          onOpenReviseQuotation={(item, sp) => {
            setDrilldown(null);
            setQuotationModalState({ parentSp: sp, editingItem: item });
          }}
        />
      )}

      {/* History Slide-Over Drawer (with nested perintilan for SP & multi-item BPH) */}
      {historyEntry && (
        <HistoryDrawer
          entry={historyEntry}
          bphItems={bphItems}
          quotations={quotations}
          revisions={revisions}
          readOnly={readOnly}
          onClose={() => setHistoryEntry(null)}
          onOpenRevise={(entry) => setRevisingEntry(entry)}
          onAddQuotation={(sp) =>
            setQuotationModalState({ parentSp: sp, editingItem: null })
          }
          onReviseQuotation={(item, sp) =>
            setQuotationModalState({ parentSp: sp, editingItem: item })
          }
        />
      )}

      {/* Toast Feedback */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 right-5 z-[80] max-w-md flex items-start gap-2.5 px-4 py-3 rounded-xl border shadow-lg text-sm font-medium ${
            toast.type === 'success'
              ? 'bg-white border-[#B8DFD3] text-[#1F6E5C]'
              : 'bg-white border-[#E8B8BE] text-[#B83B4A]'
          }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="w-4.5 h-4.5 shrink-0 text-[#1F6E5C]" />
          ) : (
            <AlertCircle className="w-4.5 h-4.5 shrink-0 text-[#B83B4A]" />
          )}
          <span className="leading-snug flex-1">{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Tutup notifikasi"
            className="text-[#64748B] hover:text-[#172033] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <BudgetMonitorApp />
    </ErrorBoundary>
  );
}
