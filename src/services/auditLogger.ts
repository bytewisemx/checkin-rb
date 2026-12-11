import {
  collection,
  addDoc,
  serverTimestamp,
  query,
  orderBy,
  limit,
  getDocs,
  onSnapshot,
} from 'firebase/firestore';
import { db, isFirebaseConfigured } from './firebase';
import { useAuditStore, type AuditEventType } from '../store/useAuditStore';
import { trackFirestoreRead, trackFirestoreWrite, registerActiveListener, unregisterActiveListener } from './firestoreTelemetry';

export interface SystemMovementData {
  eventType: AuditEventType | string;
  actionType?: string;
  module?: string;
  actorId: string;
  actorName: string;
  actorEmail: string;
  actorRole: string;
  targetResource: string;
  targetUserId?: string;
  targetUserName?: string;
  format?: 'PDF' | 'Excel';
  details: string;
  previousValue?: string | number;
  newValue?: string | number;
  metadata?: Record<string, any>;
}

export interface FirestoreAuditLogRecord {
  id: string;
  eventType: string;
  module: string;
  actorId: string;
  actorName: string;
  actorEmail: string;
  actorRole: string;
  targetResource: string;
  targetUserId?: string;
  targetUserName?: string;
  format?: 'PDF' | 'Excel';
  details: string;
  previousValue?: string;
  newValue?: string;
  metadata?: Record<string, any>;
  timestampMs: number;
  source: 'firestore' | 'local';
}

export function inferModuleFromEventType(eventType: string, explicitModule?: string): string {
  if (explicitModule && explicitModule.trim()) return explicitModule.trim();
  const t = (eventType || '').toUpperCase();
  if (
    t.includes('RBAC') ||
    t.includes('ROLE') ||
    t.includes('PROVISIONED') ||
    t.includes('ACCOUNT_REQUEST') ||
    t.includes('PASSWORD') ||
    t.includes('INVITATION')
  ) {
    return 'Consola TI y Accesos';
  }
  if (t.includes('MANUAL_TIME') || t.includes('TASK_REVIEW') || t.includes('TIME_EDIT')) {
    return 'Mis Tareas y Tiempos';
  }
  if (t.includes('SERVICE_SCOPE') || t.includes('PROJECT_') || t.includes('HANDOVER')) {
    return 'Proyectos y Servicios';
  }
  if (t.includes('ATTENDANCE')) {
    return 'Asistencia y RH';
  }
  if (t.includes('REPORT')) {
    return 'Informes Ejecutivos';
  }
  if (t.includes('HOURLY_COST')) {
    return 'Costos y Finanzas';
  }
  return 'Sistema General';
}

function resolveTimestampMs(d: Record<string, any>): number {
  const candidate = d.createdAt || d.timestamp;
  if (candidate && typeof candidate.toMillis === 'function') {
    return candidate.toMillis();
  }
  if (candidate && typeof candidate.toDate === 'function') {
    return candidate.toDate().getTime();
  }
  if (typeof candidate === 'number' && Number.isFinite(candidate)) {
    return candidate;
  }
  if (typeof candidate === 'string') {
    const parsed = new Date(candidate).getTime();
    if (!Number.isNaN(parsed)) return parsed;
  }
  return Date.now();
}

function mapAuditDoc(docId: string, d: Record<string, any>): FirestoreAuditLogRecord {
  const eventType = String(d.eventType || d.actionType || 'STATUS_CHANGED');
  const performedBy = typeof d.performedBy === 'object' && d.performedBy !== null ? d.performedBy : null;
  const actorId = String(d.actorId || performedBy?.uid || '');
  const actorName = String(d.actorName || performedBy?.name || 'Sistema');
  const actorEmail = String(d.actorEmail || performedBy?.email || '');
  const actorRole = String(d.actorRole || performedBy?.role || 'Usuario');
  const targetResource = String(d.targetResource || d.targetEntity || 'Recurso del Sistema');
  const details = String(d.details || d.description || '');

  return {
    id: docId,
    eventType,
    module: inferModuleFromEventType(eventType, d.module ? String(d.module) : undefined),
    actorId,
    actorName,
    actorEmail,
    actorRole,
    targetResource,
    targetUserId: d.targetUserId ? String(d.targetUserId) : undefined,
    targetUserName: d.targetUserName ? String(d.targetUserName) : undefined,
    format: d.format === 'PDF' || d.format === 'Excel' ? d.format : undefined,
    details,
    previousValue:
      d.previousValue !== undefined && d.previousValue !== null ? String(d.previousValue) : undefined,
    newValue: d.newValue !== undefined && d.newValue !== null ? String(d.newValue) : undefined,
    metadata: typeof d.metadata === 'object' && d.metadata !== null ? d.metadata : undefined,
    timestampMs: resolveTimestampMs(d),
    source: 'firestore',
  };
}

/**
 * Combina registros de Firestore con el caché local sin duplicar eventos recientes.
 */
function mergeAuditSources(remote: FirestoreAuditLogRecord[]): FirestoreAuditLogRecord[] {
  const localLogs = useAuditStore.getState().logs || [];
  const merged = new Map<string, FirestoreAuditLogRecord>();

  remote.forEach((item) => merged.set(item.id, item));

  localLogs.forEach((loc) => {
    const duplicate = remote.some(
      (r) =>
        r.eventType === loc.eventType &&
        r.actorId === loc.actorId &&
        r.targetResource === loc.targetResource &&
        Math.abs(r.timestampMs - loc.timestamp) < 5000
    );
    if (!duplicate) {
      merged.set(loc.id, {
        id: loc.id,
        eventType: String(loc.eventType),
        module: inferModuleFromEventType(String(loc.eventType)),
        actorId: loc.actorId,
        actorName: loc.actorName,
        actorEmail: loc.actorEmail,
        actorRole: loc.actorRole,
        targetResource: loc.targetResource,
        targetUserId: loc.targetUserId,
        targetUserName: loc.targetUserName,
        format: loc.format,
        details: loc.details,
        previousValue:
          loc.previousValue !== undefined ? String(loc.previousValue) : undefined,
        newValue: loc.newValue !== undefined ? String(loc.newValue) : undefined,
        timestampMs: loc.timestamp,
        source: 'local',
      });
    }
  });

  return Array.from(merged.values()).sort((a, b) => b.timestampMs - a.timestampMs);
}

/**
 * Consulta directa a `audit_logs` en Firestore ordenada cronológicamente (descendente).
 */
export async function fetchAuditLogsFromFirestore(
  maxResults = 200
): Promise<FirestoreAuditLogRecord[]> {
  if (!isFirebaseConfigured() || !db) {
    return mergeAuditSources([]);
  }

  try {
    const q = query(
      collection(db, 'audit_logs'),
      orderBy('createdAt', 'desc'),
      limit(maxResults)
    );
    const snap = await getDocs(q);
    trackFirestoreRead(Math.max(1, snap.size));

    const list: FirestoreAuditLogRecord[] = [];
    snap.forEach((docSnap) => {
      list.push(mapAuditDoc(docSnap.id, docSnap.data() as Record<string, any>));
    });
    return mergeAuditSources(list);
  } catch (err) {
    console.warn('[auditLogger] Error al consultar audit_logs en Firestore:', err);
    return mergeAuditSources([]);
  }
}

/**
 * Suscripción en tiempo real a `audit_logs` de Firestore (ordenada descendente por createdAt).
 */
export function subscribeAuditLogsFromFirestore(
  onData: (logs: FirestoreAuditLogRecord[]) => void,
  maxResults = 200
): () => void {
  if (!isFirebaseConfigured() || !db) {
    onData(mergeAuditSources([]));
    return () => {};
  }

  const listenerId = 'ti-audit-logs-timeline';
  registerActiveListener(listenerId, 'audit_logs');

  const q = query(
    collection(db, 'audit_logs'),
    orderBy('createdAt', 'desc'),
    limit(maxResults)
  );

  const unsubscribe = onSnapshot(
    q,
    (snap) => {
      trackFirestoreRead(Math.max(1, snap.size));
      const list: FirestoreAuditLogRecord[] = [];
      snap.forEach((docSnap) => {
        list.push(mapAuditDoc(docSnap.id, docSnap.data() as Record<string, any>));
      });
      onData(mergeAuditSources(list));
    },
    (err) => {
      console.warn('[auditLogger] Fallback local en snapshot audit_logs:', err);
      onData(mergeAuditSources([]));
    }
  );

  return () => {
    unsubscribe();
    unregisterActiveListener(listenerId);
  };
}

/**
 * Servicio Centralizado para Registrar Movimientos en Firestore (audit_logs) y Zustand
 */
export async function logSystemMovement(eventData: SystemMovementData): Promise<{ success: boolean; id?: string }> {
  // 1. Actualizar el store de Zustand para reflejo visual inmediato en UI
  try {
    useAuditStore.getState().logAuditEvent({
      eventType: eventData.eventType as AuditEventType,
      actorId: eventData.actorId,
      actorName: eventData.actorName,
      actorEmail: eventData.actorEmail,
      actorRole: eventData.actorRole,
      targetResource: eventData.targetResource,
      targetUserId: eventData.targetUserId,
      targetUserName: eventData.targetUserName,
      format: eventData.format,
      details: eventData.details,
      previousValue: eventData.previousValue,
      newValue: eventData.newValue,
    });
  } catch (err) {
    console.warn('[auditLogger] Error al actualizar store local:', err);
  }

  // 2. Persistir permanentemente en Firestore collection `audit_logs`
  if (!isFirebaseConfigured() || !db) {
    return { success: true };
  }

  try {
    const resolvedModule = inferModuleFromEventType(eventData.eventType, eventData.module);
    const payload = {
      eventType: eventData.eventType,
      actionType: eventData.actionType || eventData.eventType,
      module: resolvedModule,
      actorId: eventData.actorId,
      actorName: eventData.actorName,
      actorEmail: eventData.actorEmail,
      actorRole: eventData.actorRole,
      performedBy: {
        uid: eventData.actorId,
        name: eventData.actorName,
        email: eventData.actorEmail,
        role: eventData.actorRole,
      },
      targetResource: eventData.targetResource,
      targetEntity: eventData.targetResource,
      targetUserId: eventData.targetUserId || null,
      targetUserName: eventData.targetUserName || null,
      format: eventData.format || null,
      details: eventData.details,
      description: eventData.details,
      previousValue: eventData.previousValue !== undefined ? String(eventData.previousValue) : null,
      newValue: eventData.newValue !== undefined ? String(eventData.newValue) : null,
      metadata: eventData.metadata || {},
      timestamp: serverTimestamp(),
      createdAt: serverTimestamp(),
    };

    const docRef = await addDoc(collection(db, 'audit_logs'), payload);
    trackFirestoreWrite(1);
    return { success: true, id: docRef.id };
  } catch (err: any) {
    console.error('[auditLogger] Error al escribir en audit_logs de Firestore:', err);
    return { success: false };
  }
}
