import {
  Timestamp,
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type {
  BphLineItem,
  BphPphRate,
  BphRecipientType,
  BudgetEntry,
  BudgetRevision,
  BudgetSource,
  BudgetSourceMovement,
  BudgetStatus,
  QuotationItem,
  SourceMovementType,
} from '../types/budget';
import { normalizeSourceCategory } from '../utils/budgetMath';
import { db, handleFirestoreError, OperationType } from './firebase';

const LOCAL_SOURCES_KEY = 'pgi_budget_monitor_v6_sources';
const LOCAL_SOURCE_MOVEMENTS_KEY = 'pgi_budget_monitor_v6_source_movements';
const LOCAL_BUDGETS_KEY = 'pgi_budget_monitor_v6_budgets';
const LOCAL_BPH_ITEMS_KEY = 'pgi_budget_monitor_v6_bph_items';
const LOCAL_QUOTATIONS_KEY = 'pgi_budget_monitor_v6_quotations';
const LOCAL_REVISIONS_KEY = 'pgi_budget_monitor_v6_revisions';

export function generateDocId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

function timestampToIso(value: unknown): string {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (typeof value === 'string') return value;
  return new Date().toISOString();
}

function mapDocToBudgetSource(id: string, data: Record<string, unknown>): BudgetSource {
  const qRaw = Number(data.quarter ?? 1);
  const quarter: 1 | 2 | 3 | 4 =
    qRaw === 1 || qRaw === 2 || qRaw === 3 || qRaw === 4 ? qRaw : 1;
  return {
    id,
    ownerId: String(data.ownerId ?? ''),
    code: String(data.code ?? ''),
    fiscalYear: Number(data.fiscalYear ?? 2026),
    quarter,
    sourceCategory: normalizeSourceCategory(String(data.sourceCategory ?? '')),
    activityName: String(data.activityName ?? ''),
    firstPlanAmount: Number(data.firstPlanAmount ?? 0),
    currentAmount: Number(data.currentAmount ?? 0),
    notes: String(data.notes ?? ''),
    revisionCount: Number(data.revisionCount ?? 0),
    createdAt: timestampToIso(data.createdAt),
    updatedAt: timestampToIso(data.updatedAt),
  };
}

function mapDocToSourceMovement(id: string, data: Record<string, unknown>): BudgetSourceMovement {
  return {
    id,
    ownerId: String(data.ownerId ?? ''),
    sourceId: String(data.sourceId ?? ''),
    fiscalYear: Number(data.fiscalYear ?? 2026),
    movementType: String(data.movementType ?? 'INITIAL') as SourceMovementType,
    amount: Number(data.amount ?? 0),
    oldAmount: Number(data.oldAmount ?? 0),
    newAmount: Number(data.newAmount ?? 0),
    relatedSourceId: String(data.relatedSourceId ?? ''),
    relatedSourceName: String(data.relatedSourceName ?? ''),
    reason: String(data.reason ?? ''),
    changedBy: String(data.changedBy ?? ''),
    source: data.source === 'EXCEL_UPLOAD' ? 'EXCEL_UPLOAD' : 'MANUAL',
    revisionNumber: Number(data.revisionNumber ?? 0),
    changedAt: timestampToIso(data.changedAt),
  };
}

function mapDocToBudget(id: string, data: Record<string, unknown>): BudgetEntry {
  const txDate = String(data.transactionDate ?? '');
  return {
    id,
    ownerId: String(data.ownerId ?? ''),
    entryType: data.entryType === 'BPH' ? 'BPH' : 'STANDARD',
    budgetSourceId: data.budgetSourceId ? String(data.budgetSourceId) : '',
    sourceCategory: normalizeSourceCategory(String(data.sourceCategory ?? '')),
    activityName: String(data.activityName ?? ''),
    category: String(data.category ?? 'Lainnya'),
    vendor: String(data.vendor ?? ''),
    transactionDate: txDate,
    budgetPeriodStart: String(data.budgetPeriodStart ?? txDate),
    budgetPeriodEnd: String(data.budgetPeriodEnd ?? txDate),
    fiscalYear: Number(data.fiscalYear ?? 2026),
    spNumber: String(data.spNumber ?? ''),
    spAmount: Number(data.spAmount ?? 0),
    quotationNumber: String(data.quotationNumber ?? ''),
    quotationAmount: Number(data.quotationAmount ?? 0),
    poNumber: String(data.poNumber ?? ''),
    poAmount: Number(data.poAmount ?? 0),
    eApprovalNumber: String(data.eApprovalNumber ?? ''),
    eApprovalAmount: Number(data.eApprovalAmount ?? 0),
    pphRate: Number(data.pphRate ?? 0) as BudgetEntry['pphRate'],
    pphAmount: Number(data.pphAmount ?? 0),
    cogs: data.cogs !== undefined ? Number(data.cogs) : undefined,
    basicPrice: data.basicPrice !== undefined ? Number(data.basicPrice) : undefined,
    grossUpPph: data.grossUpPph !== undefined ? Number(data.grossUpPph) : undefined,
    ppnAmount: data.ppnAmount !== undefined ? Number(data.ppnAmount) : undefined,
    recipientType:
      data.recipientType === 'PERUSAHAAN_LEMBAGA' || data.recipientType === 'PRIBADI'
        ? data.recipientType
        : undefined,
    recipientName: data.recipientName !== undefined ? String(data.recipientName) : undefined,
    npwp: data.npwp !== undefined ? String(data.npwp) : undefined,
    ktp: data.ktp !== undefined ? String(data.ktp) : undefined,
    address: data.address !== undefined ? String(data.address) : undefined,
    productName: data.productName !== undefined ? String(data.productName) : undefined,
    qty: data.qty !== undefined ? Number(data.qty) : undefined,
    quarterNote: data.quarterNote !== undefined ? String(data.quarterNote) : undefined,
    status: String(data.status ?? 'DRAFT') as BudgetStatus,
    notes: String(data.notes ?? ''),
    revisionCount: Number(data.revisionCount ?? 0),
    createdAt: timestampToIso(data.createdAt),
    updatedAt: timestampToIso(data.updatedAt),
  };
}

function mapDocToBphLineItem(id: string, data: Record<string, unknown>): BphLineItem {
  const rawRate = Number(data.pphRate ?? 5);
  const pphRate: BphPphRate = rawRate === 2 || rawRate === 2.5 || rawRate === 5 ? rawRate : 5;
  return {
    id,
    ownerId: String(data.ownerId ?? ''),
    bphId: String(data.bphId ?? ''),
    fiscalYear: Number(data.fiscalYear ?? 2026),
    recipientType:
      data.recipientType === 'PERUSAHAAN_LEMBAGA' ? 'PERUSAHAAN_LEMBAGA' : ('PRIBADI' as BphRecipientType),
    recipientName: String(data.recipientName ?? ''),
    npwp: String(data.npwp ?? ''),
    ktp: String(data.ktp ?? ''),
    address: String(data.address ?? ''),
    productName: String(data.productName ?? ''),
    qty: Math.max(1, Number(data.qty ?? 1)),
    cogs: Number(data.cogs ?? 0),
    basicPrice: Number(data.basicPrice ?? 0),
    pphRate,
    grossUpPph: Number(data.grossUpPph ?? 0),
    pphAmount: Number(data.pphAmount ?? 0),
    ppnAmount: Number(data.ppnAmount ?? 0),
    createdAt: timestampToIso(data.createdAt),
    updatedAt: timestampToIso(data.updatedAt),
  };
}

function mapDocToQuotation(id: string, data: Record<string, unknown>): QuotationItem {
  const txDate = String(data.transactionDate ?? '');
  return {
    id,
    ownerId: String(data.ownerId ?? ''),
    spId: String(data.spId ?? ''),
    fiscalYear: Number(data.fiscalYear ?? 2026),
    activityName: String(data.activityName ?? ''),
    vendor: String(data.vendor ?? ''),
    transactionDate: txDate,
    budgetPeriodStart: String(data.budgetPeriodStart ?? txDate),
    budgetPeriodEnd: String(data.budgetPeriodEnd ?? txDate),
    quotationNumber: String(data.quotationNumber ?? ''),
    poNumber: String(data.poNumber ?? ''),
    eApprovalNumber: String(data.eApprovalNumber ?? ''),
    amount: Number(data.amount ?? 0),
    status: String(data.status ?? 'QUOTATION') as BudgetStatus,
    notes: String(data.notes ?? ''),
    revisionCount: Number(data.revisionCount ?? 0),
    createdAt: timestampToIso(data.createdAt),
    updatedAt: timestampToIso(data.updatedAt),
  };
}

function mapDocToRevision(id: string, data: Record<string, unknown>): BudgetRevision {
  return {
    id,
    ownerId: String(data.ownerId ?? ''),
    budgetId: String(data.budgetId ?? ''),
    targetType: String(data.targetType ?? 'SP') as BudgetRevision['targetType'],
    targetId: String(data.targetId ?? data.budgetId ?? ''),
    source: data.source === 'EXCEL_UPLOAD' ? 'EXCEL_UPLOAD' : 'MANUAL',
    revisionNumber: Number(data.revisionNumber ?? 1),
    changedBy: String(data.changedBy ?? ''),
    reason: String(data.reason ?? ''),
    syncSummary: String(data.syncSummary ?? ''),
    oldActivityName: String(data.oldActivityName ?? ''),
    newActivityName: String(data.newActivityName ?? ''),
    oldVendor: String(data.oldVendor ?? ''),
    newVendor: String(data.newVendor ?? ''),
    oldPeriodEnd: String(data.oldPeriodEnd ?? ''),
    newPeriodEnd: String(data.newPeriodEnd ?? ''),
    oldSpAmount: Number(data.oldSpAmount ?? 0),
    newSpAmount: Number(data.newSpAmount ?? 0),
    oldActualAmount: Number(data.oldActualAmount ?? 0),
    newActualAmount: Number(data.newActualAmount ?? 0),
    oldPphRate: Number(data.oldPphRate ?? 0) as BudgetRevision['oldPphRate'],
    newPphRate: Number(data.newPphRate ?? 0) as BudgetRevision['newPphRate'],
    oldPphAmount: Number(data.oldPphAmount ?? 0),
    newPphAmount: Number(data.newPphAmount ?? 0),
    oldStatus: String(data.oldStatus ?? 'DRAFT') as BudgetStatus,
    newStatus: String(data.newStatus ?? 'DRAFT') as BudgetStatus,
    changedAt: timestampToIso(data.changedAt),
  };
}

function budgetSourceWritePayload(uid: string, src: BudgetSource, isCreate: boolean) {
  const base = {
    code: src.code,
    quarter: src.quarter,
    sourceCategory: src.sourceCategory,
    activityName: src.activityName,
    currentAmount: src.currentAmount,
    notes: src.notes,
    revisionCount: isCreate ? 0 : src.revisionCount,
    updatedAt: serverTimestamp(),
  };
  if (isCreate) {
    return {
      ...base,
      ownerId: uid,
      fiscalYear: src.fiscalYear,
      firstPlanAmount: src.firstPlanAmount,
      createdAt: serverTimestamp(),
    };
  }
  return base;
}

function sourceMovementWritePayload(uid: string, mov: BudgetSourceMovement) {
  return {
    ownerId: uid,
    sourceId: mov.sourceId,
    fiscalYear: mov.fiscalYear,
    movementType: mov.movementType,
    amount: mov.amount,
    oldAmount: mov.oldAmount,
    newAmount: mov.newAmount,
    relatedSourceId: mov.relatedSourceId,
    relatedSourceName: mov.relatedSourceName,
    reason: mov.reason,
    changedBy: mov.changedBy,
    source: mov.source,
    revisionNumber: mov.revisionNumber,
    changedAt: serverTimestamp(),
  };
}

function budgetWritePayload(uid: string, entry: BudgetEntry, isCreate: boolean) {
  const base: Record<string, unknown> = {
    budgetSourceId: entry.budgetSourceId ?? '',
    sourceCategory: entry.sourceCategory ?? '',
    activityName: entry.activityName,
    category: entry.category,
    vendor: entry.vendor,
    transactionDate: entry.transactionDate,
    budgetPeriodStart: entry.budgetPeriodStart,
    budgetPeriodEnd: entry.budgetPeriodEnd,
    fiscalYear: entry.fiscalYear,
    spNumber: entry.spNumber,
    spAmount: entry.spAmount,
    quotationNumber: entry.quotationNumber,
    quotationAmount: entry.quotationAmount,
    poNumber: entry.poNumber,
    poAmount: entry.poAmount,
    eApprovalNumber: entry.eApprovalNumber,
    eApprovalAmount: entry.eApprovalAmount,
    pphRate: entry.pphRate,
    pphAmount: entry.pphAmount,
    quarterNote: entry.quarterNote ?? '',
    status: entry.status,
    notes: entry.notes,
    revisionCount: isCreate ? 0 : entry.revisionCount,
    updatedAt: serverTimestamp(),
  };
  if (entry.entryType === 'BPH') {
    base.cogs = entry.cogs ?? 0;
    base.basicPrice = entry.basicPrice ?? entry.eApprovalAmount;
    base.grossUpPph = entry.grossUpPph ?? 0;
    base.ppnAmount = entry.ppnAmount ?? 0;
    base.recipientType =
      entry.recipientType ?? (entry.pphRate === 2 ? 'PERUSAHAAN_LEMBAGA' : 'PRIBADI');
    base.recipientName = entry.recipientName ?? entry.vendor;
    base.npwp = entry.npwp ?? '';
    base.ktp = entry.ktp ?? '';
    base.address = entry.address ?? '';
    base.productName = entry.productName ?? '';
    base.qty = entry.qty ?? 0;
  }
  if (isCreate) {
    return {
      ...base,
      ownerId: uid,
      entryType: entry.entryType,
      createdAt: serverTimestamp(),
    };
  }
  return base;
}

function bphLineItemWritePayload(uid: string, item: BphLineItem, isCreate: boolean) {
  const base = {
    fiscalYear: item.fiscalYear,
    recipientType: item.recipientType,
    recipientName: item.recipientName,
    npwp: item.npwp,
    ktp: item.ktp,
    address: item.address,
    productName: item.productName,
    qty: Math.max(1, item.qty),
    cogs: item.cogs,
    basicPrice: item.basicPrice,
    pphRate: item.pphRate,
    grossUpPph: item.grossUpPph,
    pphAmount: item.pphAmount,
    ppnAmount: item.ppnAmount,
    updatedAt: serverTimestamp(),
  };
  if (isCreate) {
    return {
      ...base,
      ownerId: uid,
      bphId: item.bphId,
      createdAt: serverTimestamp(),
    };
  }
  return base;
}

function quotationWritePayload(uid: string, item: QuotationItem, isCreate: boolean) {
  const base = {
    fiscalYear: item.fiscalYear,
    activityName: item.activityName,
    vendor: item.vendor,
    transactionDate: item.transactionDate,
    budgetPeriodStart: item.budgetPeriodStart,
    budgetPeriodEnd: item.budgetPeriodEnd,
    quotationNumber: item.quotationNumber,
    poNumber: item.poNumber,
    eApprovalNumber: item.eApprovalNumber,
    amount: item.amount,
    status: item.status,
    notes: item.notes,
    revisionCount: isCreate ? 0 : item.revisionCount,
    updatedAt: serverTimestamp(),
  };
  if (isCreate) {
    return {
      ...base,
      ownerId: uid,
      spId: item.spId,
      createdAt: serverTimestamp(),
    };
  }
  return base;
}

function revisionWritePayload(uid: string, rev: BudgetRevision) {
  return {
    ownerId: uid,
    budgetId: rev.budgetId,
    targetType: rev.targetType,
    targetId: rev.targetId,
    source: rev.source,
    revisionNumber: rev.revisionNumber,
    changedBy: rev.changedBy,
    reason: rev.reason,
    syncSummary: rev.syncSummary,
    oldActivityName: rev.oldActivityName,
    newActivityName: rev.newActivityName,
    oldVendor: rev.oldVendor,
    newVendor: rev.newVendor,
    oldPeriodEnd: rev.oldPeriodEnd,
    newPeriodEnd: rev.newPeriodEnd,
    oldSpAmount: rev.oldSpAmount,
    newSpAmount: rev.newSpAmount,
    oldActualAmount: rev.oldActualAmount,
    newActualAmount: rev.newActualAmount,
    oldPphRate: rev.oldPphRate,
    newPphRate: rev.newPphRate,
    oldPphAmount: rev.oldPphAmount,
    newPphAmount: rev.newPphAmount,
    oldStatus: rev.oldStatus,
    newStatus: rev.newStatus,
    changedAt: serverTimestamp(),
  };
}

/* --------------------- Local Preview Storage Helpers --------------------- */

export function loadLocalStore(): {
  budgetSources: BudgetSource[];
  sourceMovements: BudgetSourceMovement[];
  budgets: BudgetEntry[];
  bphItems: BphLineItem[];
  quotations: QuotationItem[];
  revisions: BudgetRevision[];
} | null {
  try {
    const rawS = localStorage.getItem(LOCAL_SOURCES_KEY);
    const rawB = localStorage.getItem(LOCAL_BUDGETS_KEY);
    if (!rawB && !rawS) return null;
    const rawM = localStorage.getItem(LOCAL_SOURCE_MOVEMENTS_KEY);
    const rawBI = localStorage.getItem(LOCAL_BPH_ITEMS_KEY);
    const rawQ = localStorage.getItem(LOCAL_QUOTATIONS_KEY);
    const rawR = localStorage.getItem(LOCAL_REVISIONS_KEY);
    return {
      budgetSources: rawS ? (JSON.parse(rawS) as BudgetSource[]) : [],
      sourceMovements: rawM ? (JSON.parse(rawM) as BudgetSourceMovement[]) : [],
      budgets: rawB ? (JSON.parse(rawB) as BudgetEntry[]) : [],
      bphItems: rawBI ? (JSON.parse(rawBI) as BphLineItem[]) : [],
      quotations: rawQ ? (JSON.parse(rawQ) as QuotationItem[]) : [],
      revisions: rawR ? (JSON.parse(rawR) as BudgetRevision[]) : [],
    };
  } catch {
    return null;
  }
}

export function saveLocalStore(
  budgetSources: BudgetSource[],
  sourceMovements: BudgetSourceMovement[],
  budgets: BudgetEntry[],
  bphItems: BphLineItem[],
  quotations: QuotationItem[],
  revisions: BudgetRevision[]
): void {
  try {
    localStorage.setItem(LOCAL_SOURCES_KEY, JSON.stringify(budgetSources));
    localStorage.setItem(LOCAL_SOURCE_MOVEMENTS_KEY, JSON.stringify(sourceMovements));
    localStorage.setItem(LOCAL_BUDGETS_KEY, JSON.stringify(budgets));
    localStorage.setItem(LOCAL_BPH_ITEMS_KEY, JSON.stringify(bphItems));
    localStorage.setItem(LOCAL_QUOTATIONS_KEY, JSON.stringify(quotations));
    localStorage.setItem(LOCAL_REVISIONS_KEY, JSON.stringify(revisions));
  } catch {
    // ignore storage quota errors
  }
}

export function clearLocalStore(): void {
  try {
    localStorage.setItem(LOCAL_SOURCES_KEY, JSON.stringify([]));
    localStorage.setItem(LOCAL_SOURCE_MOVEMENTS_KEY, JSON.stringify([]));
    localStorage.setItem(LOCAL_BUDGETS_KEY, JSON.stringify([]));
    localStorage.setItem(LOCAL_BPH_ITEMS_KEY, JSON.stringify([]));
    localStorage.setItem(LOCAL_QUOTATIONS_KEY, JSON.stringify([]));
    localStorage.setItem(LOCAL_REVISIONS_KEY, JSON.stringify([]));
  } catch {
    // ignore storage quota errors
  }
}

/* ----------------------- Cloud Firestore Operations ---------------------- */

export async function fetchCloudData(uid: string): Promise<{
  budgetSources: BudgetSource[];
  sourceMovements: BudgetSourceMovement[];
  budgets: BudgetEntry[];
  bphItems: BphLineItem[];
  quotations: QuotationItem[];
  revisions: BudgetRevision[];
}> {
  const sourcesPath = `users/${uid}/budgetSources`;
  const movementsPath = `users/${uid}/sourceMovements`;
  const budgetsPath = `users/${uid}/budgets`;
  const bphItemsPath = `users/${uid}/bphItems`;
  const quotationsPath = `users/${uid}/quotations`;
  const revisionsPath = `users/${uid}/revisions`;

  let budgetSources: BudgetSource[] = [];
  let sourceMovements: BudgetSourceMovement[] = [];
  let budgets: BudgetEntry[] = [];
  let bphItems: BphLineItem[] = [];
  let quotations: QuotationItem[] = [];
  let revisions: BudgetRevision[] = [];

  try {
    const snap = await getDocs(
      query(collection(db, sourcesPath), where('ownerId', '==', uid), limit(300))
    );
    budgetSources = snap.docs.map((d) =>
      mapDocToBudgetSource(d.id, d.data() as Record<string, unknown>)
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, sourcesPath);
  }

  try {
    const snap = await getDocs(
      query(
        collection(db, movementsPath),
        where('ownerId', '==', uid),
        orderBy('changedAt', 'desc'),
        limit(500)
      )
    );
    sourceMovements = snap.docs.map((d) =>
      mapDocToSourceMovement(d.id, d.data() as Record<string, unknown>)
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, movementsPath);
  }

  try {
    const snap = await getDocs(
      query(
        collection(db, budgetsPath),
        where('ownerId', '==', uid),
        orderBy('transactionDate', 'desc'),
        limit(300)
      )
    );
    budgets = snap.docs.map((d) => mapDocToBudget(d.id, d.data() as Record<string, unknown>));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, budgetsPath);
  }

  try {
    const snap = await getDocs(
      query(collection(db, bphItemsPath), where('ownerId', '==', uid), limit(800))
    );
    bphItems = snap.docs.map((d) => mapDocToBphLineItem(d.id, d.data() as Record<string, unknown>));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, bphItemsPath);
  }

  try {
    const snap = await getDocs(
      query(
        collection(db, quotationsPath),
        where('ownerId', '==', uid),
        orderBy('transactionDate', 'desc'),
        limit(600)
      )
    );
    quotations = snap.docs.map((d) => mapDocToQuotation(d.id, d.data() as Record<string, unknown>));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, quotationsPath);
  }

  try {
    const snap = await getDocs(
      query(
        collection(db, revisionsPath),
        where('ownerId', '==', uid),
        orderBy('changedAt', 'desc'),
        limit(500)
      )
    );
    revisions = snap.docs.map((d) => mapDocToRevision(d.id, d.data() as Record<string, unknown>));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, revisionsPath);
  }

  return { budgetSources, sourceMovements, budgets, bphItems, quotations, revisions };
}

export async function createCloudBudgetSource(
  uid: string,
  budgetSource: BudgetSource,
  initialMovement: BudgetSourceMovement
): Promise<void> {
  const path = `users/${uid}/budgetSources/${budgetSource.id}`;
  try {
    const batch = writeBatch(db);
    batch.set(
      doc(db, 'users', uid, 'budgetSources', budgetSource.id),
      budgetSourceWritePayload(uid, budgetSource, true)
    );
    batch.set(
      doc(db, 'users', uid, 'sourceMovements', initialMovement.id),
      sourceMovementWritePayload(uid, initialMovement)
    );
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function commitCloudSourceAdjustment(params: {
  uid: string;
  updatedSource: BudgetSource;
  movement: BudgetSourceMovement;
  updatedDestination?: BudgetSource;
  destinationMovement?: BudgetSourceMovement;
}): Promise<void> {
  const { uid, updatedSource, movement, updatedDestination, destinationMovement } = params;
  const path = `users/${uid}/budgetSources/${updatedSource.id}`;
  try {
    const batch = writeBatch(db);
    batch.update(
      doc(db, 'users', uid, 'budgetSources', updatedSource.id),
      budgetSourceWritePayload(uid, updatedSource, false)
    );
    batch.set(
      doc(db, 'users', uid, 'sourceMovements', movement.id),
      sourceMovementWritePayload(uid, movement)
    );
    if (updatedDestination && destinationMovement) {
      batch.update(
        doc(db, 'users', uid, 'budgetSources', updatedDestination.id),
        budgetSourceWritePayload(uid, updatedDestination, false)
      );
      batch.set(
        doc(db, 'users', uid, 'sourceMovements', destinationMovement.id),
        sourceMovementWritePayload(uid, destinationMovement)
      );
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCloudBudgetSource(
  uid: string,
  sourceId: string,
  movementIds: string[]
): Promise<void> {
  const path = `users/${uid}/budgetSources/${sourceId}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'users', uid, 'budgetSources', sourceId));
    for (const mId of movementIds) {
      batch.delete(doc(db, 'users', uid, 'sourceMovements', mId));
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createCloudBudget(uid: string, entry: BudgetEntry): Promise<void> {
  const path = `users/${uid}/budgets/${entry.id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'budgets', entry.id), budgetWritePayload(uid, entry, true));
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function createCloudBphWithItems(
  uid: string,
  entry: BudgetEntry,
  items: BphLineItem[]
): Promise<void> {
  const path = `users/${uid}/budgets/${entry.id}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'users', uid, 'budgets', entry.id), budgetWritePayload(uid, entry, true));
    for (const item of items) {
      batch.set(
        doc(db, 'users', uid, 'bphItems', item.id),
        bphLineItemWritePayload(uid, item, true)
      );
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function createCloudQuotationItem(
  uid: string,
  item: QuotationItem,
  updatedParentSp: BudgetEntry
): Promise<void> {
  const path = `users/${uid}/quotations/${item.id}`;
  try {
    const batch = writeBatch(db);
    batch.set(
      doc(db, 'users', uid, 'quotations', item.id),
      quotationWritePayload(uid, item, true)
    );
    batch.update(doc(db, 'users', uid, 'budgets', updatedParentSp.id), {
      quotationAmount: updatedParentSp.quotationAmount,
      poAmount: updatedParentSp.poAmount,
      eApprovalAmount: updatedParentSp.eApprovalAmount,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function commitCloudRevision(
  uid: string,
  updatedEntry: BudgetEntry,
  revision: BudgetRevision
): Promise<void> {
  const path = `users/${uid}/budgets/${updatedEntry.id}`;
  try {
    const batch = writeBatch(db);
    batch.update(
      doc(db, 'users', uid, 'budgets', updatedEntry.id),
      budgetWritePayload(uid, updatedEntry, false)
    );
    batch.set(doc(db, 'users', uid, 'revisions', revision.id), revisionWritePayload(uid, revision));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function commitCloudBphRevisionWithItems(params: {
  uid: string;
  updatedEntry: BudgetEntry;
  revision: BudgetRevision;
  newItems: BphLineItem[];
  updatedItems: BphLineItem[];
  deletedItemIds: string[];
}): Promise<void> {
  const { uid, updatedEntry, revision, newItems, updatedItems, deletedItemIds } = params;
  const path = `users/${uid}/budgets/${updatedEntry.id}`;
  try {
    const batch = writeBatch(db);
    batch.update(
      doc(db, 'users', uid, 'budgets', updatedEntry.id),
      budgetWritePayload(uid, updatedEntry, false)
    );
    batch.set(doc(db, 'users', uid, 'revisions', revision.id), revisionWritePayload(uid, revision));
    for (const item of newItems) {
      batch.set(
        doc(db, 'users', uid, 'bphItems', item.id),
        bphLineItemWritePayload(uid, item, true)
      );
    }
    for (const item of updatedItems) {
      batch.update(
        doc(db, 'users', uid, 'bphItems', item.id),
        bphLineItemWritePayload(uid, item, false)
      );
    }
    for (const delId of deletedItemIds) {
      batch.delete(doc(db, 'users', uid, 'bphItems', delId));
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function commitCloudQuotationRevision(
  uid: string,
  updatedItem: QuotationItem,
  updatedParentSp: BudgetEntry,
  revision: BudgetRevision
): Promise<void> {
  const path = `users/${uid}/quotations/${updatedItem.id}`;
  try {
    const batch = writeBatch(db);
    batch.update(
      doc(db, 'users', uid, 'quotations', updatedItem.id),
      quotationWritePayload(uid, updatedItem, false)
    );
    batch.update(
      doc(db, 'users', uid, 'budgets', updatedParentSp.id),
      budgetWritePayload(uid, updatedParentSp, false)
    );
    batch.set(doc(db, 'users', uid, 'revisions', revision.id), revisionWritePayload(uid, revision));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateCloudBudgetStatus(
  uid: string,
  budgetId: string,
  status: BudgetStatus
): Promise<void> {
  const path = `users/${uid}/budgets/${budgetId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'budgets', budgetId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateCloudQuotationStatus(
  uid: string,
  quotationId: string,
  status: BudgetStatus
): Promise<void> {
  const path = `users/${uid}/quotations/${quotationId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'quotations', quotationId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCloudQuotationItem(
  uid: string,
  quotationId: string,
  updatedParentSp: BudgetEntry,
  revisionIds: string[]
): Promise<void> {
  const path = `users/${uid}/quotations/${quotationId}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'users', uid, 'quotations', quotationId));
    batch.update(doc(db, 'users', uid, 'budgets', updatedParentSp.id), {
      quotationAmount: updatedParentSp.quotationAmount,
      poAmount: updatedParentSp.poAmount,
      eApprovalAmount: updatedParentSp.eApprovalAmount,
      updatedAt: serverTimestamp(),
    });
    for (const rid of revisionIds) {
      batch.delete(doc(db, 'users', uid, 'revisions', rid));
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteCloudBudget(
  uid: string,
  budgetId: string,
  quotationIds: string[],
  revisionIds: string[],
  bphItemIds: string[] = []
): Promise<void> {
  const path = `users/${uid}/budgets/${budgetId}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'users', uid, 'budgets', budgetId));
    for (const qId of quotationIds) {
      batch.delete(doc(db, 'users', uid, 'quotations', qId));
    }
    for (const bId of bphItemIds) {
      batch.delete(doc(db, 'users', uid, 'bphItems', bId));
    }
    for (const revId of revisionIds) {
      batch.delete(doc(db, 'users', uid, 'revisions', revId));
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Mass deletes all budgetSources, sourceMovements, budgets, bphItems, quotations, and revisions (Reset dari 0).
 */
export async function deleteAllCloudData(
  uid: string,
  sourceIds: string[],
  movementIds: string[],
  budgetIds: string[],
  bphItemIds: string[],
  quotationIds: string[],
  revisionIds: string[]
): Promise<void> {
  const path = `users/${uid}`;
  const refs = [
    ...movementIds.map((id) => doc(db, 'users', uid, 'sourceMovements', id)),
    ...revisionIds.map((id) => doc(db, 'users', uid, 'revisions', id)),
    ...bphItemIds.map((id) => doc(db, 'users', uid, 'bphItems', id)),
    ...quotationIds.map((id) => doc(db, 'users', uid, 'quotations', id)),
    ...budgetIds.map((id) => doc(db, 'users', uid, 'budgets', id)),
    ...sourceIds.map((id) => doc(db, 'users', uid, 'budgetSources', id)),
  ];
  try {
    const CHUNK = 400;
    for (let i = 0; i < refs.length; i += CHUNK) {
      const batch = writeBatch(db);
      for (const ref of refs.slice(i, i + CHUNK)) {
        batch.delete(ref);
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Commits a bulk Excel import safely into Firestore in sequential revision-safe batches.
 */
export async function commitCloudExcelImport(params: {
  uid: string;
  newSources?: BudgetSource[];
  updatedSources?: BudgetSource[];
  newSourceMovements?: BudgetSourceMovement[];
  newBudgets: BudgetEntry[];
  updatedBudgets: BudgetEntry[];
  newBphItems?: BphLineItem[];
  updatedBphItems?: BphLineItem[];
  newQuotations: QuotationItem[];
  updatedQuotations: QuotationItem[];
  newRevisions: BudgetRevision[];
}): Promise<void> {
  const {
    uid,
    newSources = [],
    updatedSources = [],
    newSourceMovements = [],
    newBudgets,
    updatedBudgets,
    newBphItems = [],
    updatedBphItems = [],
    newQuotations,
    updatedQuotations,
    newRevisions,
  } = params;
  const path = `users/${uid}/budgets`;
  try {
    if (newSources.length > 0) {
      const batch = writeBatch(db);
      for (const s of newSources) {
        batch.set(
          doc(db, 'users', uid, 'budgetSources', s.id),
          budgetSourceWritePayload(uid, s, true)
        );
      }
      for (const mov of newSourceMovements.filter((m) => m.revisionNumber === 0)) {
        batch.set(
          doc(db, 'users', uid, 'sourceMovements', mov.id),
          sourceMovementWritePayload(uid, mov)
        );
      }
      await batch.commit();
    }

    const updateMovs = newSourceMovements.filter((m) => m.revisionNumber > 0);
    if (updateMovs.length > 0) {
      const movsByStep = new Map<number, BudgetSourceMovement[]>();
      for (const m of updateMovs) {
        const list = movsByStep.get(m.revisionNumber) ?? [];
        list.push(m);
        movsByStep.set(m.revisionNumber, list);
      }
      const steps = Array.from(movsByStep.keys()).sort((a, b) => a - b);
      for (const step of steps) {
        const stepMovs = movsByStep.get(step) ?? [];
        const batch = writeBatch(db);
        const touched = new Set<string>();
        for (const mov of stepMovs) {
          const src = updatedSources.find((s) => s.id === mov.sourceId);
          if (src && !touched.has(src.id)) {
            touched.add(src.id);
            batch.update(doc(db, 'users', uid, 'budgetSources', src.id), {
              ...budgetSourceWritePayload(uid, src, false),
              currentAmount: mov.newAmount,
              revisionCount: mov.revisionNumber,
            });
          }
          batch.set(
            doc(db, 'users', uid, 'sourceMovements', mov.id),
            sourceMovementWritePayload(uid, mov)
          );
        }
        await batch.commit();
      }
    }

    if (
      newBudgets.length > 0 ||
      newQuotations.length > 0 ||
      newBphItems.length > 0 ||
      updatedBphItems.length > 0
    ) {
      const batch = writeBatch(db);
      for (const b of newBudgets) {
        batch.set(doc(db, 'users', uid, 'budgets', b.id), budgetWritePayload(uid, b, true));
      }
      for (const bi of newBphItems) {
        batch.set(doc(db, 'users', uid, 'bphItems', bi.id), bphLineItemWritePayload(uid, bi, true));
      }
      for (const bi of updatedBphItems) {
        batch.update(
          doc(db, 'users', uid, 'bphItems', bi.id),
          bphLineItemWritePayload(uid, bi, false)
        );
      }
      for (const q of newQuotations) {
        batch.set(doc(db, 'users', uid, 'quotations', q.id), quotationWritePayload(uid, q, true));
      }
      for (const sp of updatedBudgets) {
        const hasRev = newRevisions.some((r) => r.budgetId === sp.id);
        if (!hasRev) {
          if (sp.entryType === 'BPH') {
            batch.update(doc(db, 'users', uid, 'budgets', sp.id), {
              eApprovalAmount: sp.eApprovalAmount,
              cogs: sp.cogs ?? 0,
              basicPrice: sp.basicPrice ?? sp.eApprovalAmount,
              grossUpPph: sp.grossUpPph ?? 0,
              pphRate: sp.pphRate,
              pphAmount: sp.pphAmount,
              ppnAmount: sp.ppnAmount ?? 0,
              qty: sp.qty ?? 0,
              recipientType: sp.recipientType ?? 'PRIBADI',
              recipientName: sp.recipientName ?? '',
              npwp: sp.npwp ?? '',
              ktp: sp.ktp ?? '',
              address: sp.address ?? '',
              productName: sp.productName ?? '',
              updatedAt: serverTimestamp(),
            });
          } else {
            batch.update(doc(db, 'users', uid, 'budgets', sp.id), {
              quotationAmount: sp.quotationAmount,
              poAmount: sp.poAmount,
              eApprovalAmount: sp.eApprovalAmount,
              updatedAt: serverTimestamp(),
            });
          }
        }
      }
      await batch.commit();
    }

    if (newRevisions.length > 0) {
      const revsByStep = new Map<number, BudgetRevision[]>();
      for (const r of newRevisions) {
        const list = revsByStep.get(r.revisionNumber) ?? [];
        list.push(r);
        revsByStep.set(r.revisionNumber, list);
      }
      const steps = Array.from(revsByStep.keys()).sort((a, b) => a - b);
      for (const step of steps) {
        const stepRevs = revsByStep.get(step) ?? [];
        const revBatch = writeBatch(db);
        const touchedBudgets = new Set<string>();
        for (const rev of stepRevs) {
          const parent = updatedBudgets.find((b) => b.id === rev.budgetId);
          if (parent && !touchedBudgets.has(parent.id)) {
            touchedBudgets.add(parent.id);
            revBatch.update(doc(db, 'users', uid, 'budgets', parent.id), {
              ...budgetWritePayload(uid, parent, false),
              revisionCount: rev.revisionNumber,
            });
          }
          if (rev.targetType === 'QUOTATION') {
            const q = updatedQuotations.find((it) => it.id === rev.targetId);
            if (q) {
              revBatch.update(
                doc(db, 'users', uid, 'quotations', q.id),
                quotationWritePayload(uid, q, false)
              );
            }
          }
          revBatch.set(doc(db, 'users', uid, 'revisions', rev.id), revisionWritePayload(uid, rev));
        }
        await revBatch.commit();
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function seedCloudWorkspace(
  uid: string,
  budgetSources: BudgetSource[],
  sourceMovements: BudgetSourceMovement[],
  budgets: BudgetEntry[],
  bphItems: BphLineItem[],
  quotations: QuotationItem[],
  revisions: BudgetRevision[]
): Promise<void> {
  const path = `users/${uid}/budgets`;
  try {
    // 1. Seed budgetSources (rev 0) + initial movements
    if (budgetSources.length > 0) {
      const srcBatch = writeBatch(db);
      for (const src of budgetSources) {
        srcBatch.set(
          doc(db, 'users', uid, 'budgetSources', src.id),
          budgetSourceWritePayload(
            uid,
            { ...src, currentAmount: src.firstPlanAmount, revisionCount: 0 },
            true
          )
        );
      }
      for (const mov of sourceMovements.filter((m) => m.revisionNumber === 0)) {
        srcBatch.set(
          doc(db, 'users', uid, 'sourceMovements', mov.id),
          sourceMovementWritePayload(uid, mov)
        );
      }
      await srcBatch.commit();

      const nonInitMovs = sourceMovements.filter((m) => m.revisionNumber > 0);
      if (nonInitMovs.length > 0) {
        const grouped = new Map<number, BudgetSourceMovement[]>();
        for (const m of nonInitMovs) {
          const arr = grouped.get(m.revisionNumber) ?? [];
          arr.push(m);
          grouped.set(m.revisionNumber, arr);
        }
        for (const step of Array.from(grouped.keys()).sort((a, b) => a - b)) {
          const stepMovs = grouped.get(step) ?? [];
          const mBatch = writeBatch(db);
          for (const mov of stepMovs) {
            const parent = budgetSources.find((s) => s.id === mov.sourceId);
            if (!parent) continue;
            mBatch.update(doc(db, 'users', uid, 'budgetSources', parent.id), {
              currentAmount: mov.newAmount,
              revisionCount: mov.revisionNumber,
              updatedAt: serverTimestamp(),
            });
            mBatch.set(
              doc(db, 'users', uid, 'sourceMovements', mov.id),
              sourceMovementWritePayload(uid, mov)
            );
          }
          await mBatch.commit();
        }
      }
    }

    // 2. Seed budgets + bphItems + quotations
    const batch = writeBatch(db);
    for (const entry of budgets) {
      batch.set(doc(db, 'users', uid, 'budgets', entry.id), budgetWritePayload(uid, entry, true));
    }
    for (const bi of bphItems) {
      batch.set(doc(db, 'users', uid, 'bphItems', bi.id), bphLineItemWritePayload(uid, bi, true));
    }
    for (const item of quotations) {
      batch.set(
        doc(db, 'users', uid, 'quotations', item.id),
        quotationWritePayload(uid, item, true)
      );
    }
    await batch.commit();

    // 3. Seed revisions sequentially
    if (revisions.length > 0) {
      const groupedByStep = new Map<number, BudgetRevision[]>();
      for (const rev of revisions) {
        const list = groupedByStep.get(rev.revisionNumber) ?? [];
        list.push(rev);
        groupedByStep.set(rev.revisionNumber, list);
      }
      const steps = Array.from(groupedByStep.keys()).sort((a, b) => a - b);
      for (const stepNum of steps) {
        const stepRevs = groupedByStep.get(stepNum) ?? [];
        const revBatch = writeBatch(db);
        const touchedBudgets = new Set<string>();
        for (const rev of stepRevs) {
          if (!budgets.some((b) => b.id === rev.budgetId)) continue;
          if (!touchedBudgets.has(rev.budgetId)) {
            touchedBudgets.add(rev.budgetId);
            revBatch.update(doc(db, 'users', uid, 'budgets', rev.budgetId), {
              revisionCount: rev.revisionNumber,
              updatedAt: serverTimestamp(),
            });
          }
          revBatch.set(doc(db, 'users', uid, 'revisions', rev.id), revisionWritePayload(uid, rev));
        }
        await revBatch.commit();
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
