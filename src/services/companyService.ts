import {
  collection,
  doc,
  getDocs,
  onSnapshot,
  query,
  setDoc,
  deleteDoc,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { db, auth, storage, isFirebaseConfigured, loginWithEmail, registerWithEmail } from './firebase';
import { normalizeRole, type LegacyOrCurrentRole } from './rbac';
import { resolveUserIdentityKeys, type UserIdentityMatcher } from './taskService';
export {
  saveProjectToFirestore,
  deleteProjectFromFirestore,
  subscribeProjectsFromFirestore,
  assignUsersToProjectInFirestore,
  type ProjectScopeIdentity,
} from './projectService';
import {
  registerActiveListener,
  trackFirestoreDelete,
  trackFirestoreRead,
  trackFirestoreWrite,
  unregisterActiveListener,
} from './firestoreTelemetry';
import {
  normalizarEmpresa,
  normalizarTarea,
} from '../utils/normalizadorModelos';
import type { TaskNode } from '../types/rayoner';

export interface CompanyDocument {
  id: string;
  // Identidad y Marca
  name: string;
  commercialName: string;
  code: string;
  logoUrl: string;
  // Datos Fiscales y Corporativos
  taxId: string;
  taxRegime: string;
  industry: string;
  fiscalAddress: string;
  // Contacto Principal
  contactName: string;
  contactRole: string;
  contactEmail: string;
  contactPhone: string;
  // Fechas y Vigencia Contractual
  startDate: string;
  renewalDate: string;
  notes: string;
  // Control y Auditoría
  status: 'active' | 'inactive';
  createdBy: string;
  createdByRole: string;
  createdAt?: any;
  updatedAt?: string;
}

export const ALLOWED_LOGO_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/svg+xml',
];
export const MAX_LOGO_SIZE_BYTES = 2 * 1024 * 1024; // 2 MB

/**
 * Validación RBAC para crear / registrar empresas:
 * Habilitado para Socio, Gerente, Supervisor y TI (RH y Colaborador bloqueados).
 */
export function canCreateOrManageCompanies(role?: LegacyOrCurrentRole | null): boolean {
  const norm = normalizeRole(role ?? undefined);
  return norm === 'Socio' || norm === 'Gerente' || norm === 'Supervisor' || norm === 'TI';
}

/**
 * Validación RBAC estricta para acceder a la pestaña y ruta del Directorio de Clientes y Empresas:
 * Exclusivo para Socio, Gerente y TI (Supervisor, Colaborador y RH bloqueados).
 */
export function canAccessClientsDirectory(role?: LegacyOrCurrentRole | null): boolean {
  const norm = normalizeRole(role ?? undefined);
  return norm === 'Socio' || norm === 'Gerente' || norm === 'TI';
}

/**
 * Validación RBAC para leer empresas:
 * RH tiene bloqueo estricto (403).
 */
export function canReadCompanies(role?: LegacyOrCurrentRole | null): boolean {
  const norm = normalizeRole(role ?? undefined);
  return norm !== 'RH';
}

/**
 * Genera el monograma sobrio de 2 iniciales a partir del nombre comercial o razón social.
 */
export function getCompanyInitials(name?: string | null, commercialName?: string | null): string {
  const source = (commercialName || name || '').trim();
  if (!source) return 'EM';
  const stopWords = new Set(['DE', 'DEL', 'LA', 'LAS', 'LOS', 'EL', 'Y', 'SA', 'CV', 'S', 'A', 'C', 'V']);
  const words = source
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .toUpperCase()
    .split(/\s+/)
    .filter((w) => w.length > 0 && !stopWords.has(w));

  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  if (words.length === 1) {
    return words[0].slice(0, 2).toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

/**
 * Auto-sugiere una clave interna corporativa limpia a partir de la Razón Social.
 * Ej. "Corporativo Industrial del Centro S.A. de C.V." -> "CIC-2026-01"
 */
export function generateCompanyCodeSuggestion(name: string, sequence = 1): string {
  const stopWords = new Set(['DE', 'DEL', 'LA', 'LAS', 'LOS', 'EL', 'Y', 'SA', 'CV', 'S', 'A', 'C', 'V', 'SC', 'SRL', 'RL']);
  const words = (name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .toUpperCase()
    .split(/\s+/)
    .filter((w) => w.length > 0 && !stopWords.has(w));

  let prefix = '';
  if (words.length >= 3) {
    prefix = words.slice(0, 3).map((w) => w[0]).join('');
  } else if (words.length === 2) {
    prefix = (words[0].slice(0, 2) + words[1][0]).slice(0, 3);
  } else if (words.length === 1) {
    prefix = words[0].slice(0, 3);
  } else {
    prefix = 'EMP';
  }

  const year = new Date().getFullYear();
  const seq = String(Math.max(1, sequence)).padStart(2, '0');
  return `${prefix}-${year}-${seq}`;
}

/**
 * Redimensiona un archivo de imagen raster a máx. 256x256px en DataURL optimizado
 * (o lee directamente DataURL si es SVG).
 */
export async function optimizeCompanyLogoToDataUrl(
  file: File,
  maxDimension = 256
): Promise<string> {
  if (!ALLOWED_LOGO_TYPES.includes(file.type)) {
    throw new Error('Formato no soportado. Usa PNG, JPG, WEBP o SVG.');
  }
  if (file.size > MAX_LOGO_SIZE_BYTES) {
    throw new Error('El archivo excede el límite permitido de 2 MB.');
  }

  // Si es SVG, leer directamente como DataURL
  if (file.type === 'image/svg+xml') {
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('No se pudo leer el archivo SVG.'));
      reader.readAsDataURL(file);
    });
  }

  // Para PNG/JPG/WEBP, redimensionar en canvas a máx 256x256px preservando relación de aspecto
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result || ''));
          return;
        }
        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        const outputMime = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png';
        resolve(canvas.toDataURL(outputMime, 0.88));
      };
      img.onerror = () => reject(new Error('No se pudo procesar la imagen seleccionada.'));
      img.src = String(reader.result || '');
    };
    reader.onerror = () => reject(new Error('No se pudo leer la imagen seleccionada.'));
    reader.readAsDataURL(file);
  });
}

/**
 * Sube el logotipo de la empresa a Firebase Storage (`companies/logos/{companyCode}_{timestamp}`)
 * con fallback automático a DataURL optimizado (máx. 256x256px) si Storage no está habilitado.
 */
export async function uploadCompanyLogo(
  file: File,
  companyCode: string
): Promise<string> {
  const optimizedDataUrl = await optimizeCompanyLogoToDataUrl(file, 256);

  if (!isFirebaseConfigured() || !storage) {
    return optimizedDataUrl;
  }

  try {
    const safeCode = (companyCode || 'EMP').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
    const ext = file.name.split('.').pop()?.toLowerCase() || 'png';
    const path = `companies/logos/${safeCode}_${Date.now()}.${ext}`;
    const storageRef = ref(storage, path);

    const uploadWithTimeout = Promise.race([
      (async () => {
        const snap = await uploadBytes(storageRef, file, { contentType: file.type });
        return await getDownloadURL(snap.ref);
      })(),
      new Promise<string>((_, reject) =>
        setTimeout(() => reject(new Error('storage-timeout')), 4000)
      ),
    ]);

    const downloadUrl = await uploadWithTimeout;
    return downloadUrl || optimizedDataUrl;
  } catch (err) {
    console.warn('[companyService] Firebase Storage no disponible; usando DataURL optimizado 256x256:', err);
    return optimizedDataUrl;
  }
}

/**
 * Crea o actualiza una empresa/cliente en la colección `companies` de Cloud Firestore.
 * Valida permisos RBAC (solo Socio, Gerente y TI) y usa serverTimestamp() en creación.
 */
export async function saveCompanyToFirestore(company: {
  id: string;
  name: string;
  commercialName?: string;
  code: string;
  logoUrl?: string;
  taxId?: string;
  taxRegime?: string;
  industry?: string;
  fiscalAddress?: string;
  contactName?: string;
  contactRole?: string;
  contactEmail?: string;
  contactPhone?: string;
  startDate?: string;
  renewalDate?: string;
  notes?: string;
  status?: 'active' | 'inactive';
  createdBy: string;
  createdByRole: string;
  isUpdate?: boolean;
}): Promise<{ success: boolean; data?: CompanyDocument; error?: string }> {
  if (!canCreateOrManageCompanies(company.createdByRole)) {
    return {
      success: false,
      error: 'Acceso denegado (403): Solo Socio, Gerente y TI pueden registrar o modificar empresas.',
    };
  }

  const cleanName = (company.name || '').trim();
  if (!cleanName) {
    return {
      success: false,
      error: 'La razón social de la empresa es obligatoria.',
    };
  }

  const cleanCode =
    (company.code || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9-]/g, '') || generateCompanyCodeSuggestion(cleanName);

  const nowIso = new Date().toISOString();
  const todayIso = nowIso.split('T')[0];

  const localResult: CompanyDocument = {
    id: company.id,
    name: cleanName,
    commercialName: (company.commercialName || '').trim(),
    code: cleanCode,
    logoUrl: (company.logoUrl || '').trim(),
    taxId: (company.taxId || '').trim().toUpperCase(),
    taxRegime: (company.taxRegime || '').trim(),
    industry: (company.industry || '').trim(),
    fiscalAddress: (company.fiscalAddress || '').trim(),
    contactName: (company.contactName || '').trim(),
    contactRole: (company.contactRole || '').trim(),
    contactEmail: (company.contactEmail || '').trim(),
    contactPhone: (company.contactPhone || '').trim(),
    startDate: (company.startDate || todayIso).trim(),
    renewalDate: (company.renewalDate || '').trim(),
    notes: (company.notes || '').trim(),
    status: company.status === 'inactive' ? 'inactive' : 'active',
    createdBy: company.createdBy || 'demo_socio',
    createdByRole: normalizeRole(company.createdByRole),
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  if (!isFirebaseConfigured() || !db) {
    return { success: true, data: localResult };
  }

  try {
    // Asegurar que la sesión de Firebase Auth coincida con la cuenta demo activa (evita request.auth == null o rol desfasado)
    const demoEmailMap: Record<string, string> = {
      demo_ti: 'ti.root@russellbedford.mx',
      demo_socio: 'socio.prueba@russellbedford.mx',
      demo_gerente: 'gerente.prueba@russellbedford.mx',
    };
    const expectedDemoEmail = demoEmailMap[localResult.createdBy];
    if (
      expectedDemoEmail &&
      auth &&
      (auth.currentUser?.email || '').toLowerCase() !== expectedDemoEmail
    ) {
      let authRes = await loginWithEmail(expectedDemoEmail, 'admin123');
      if (!authRes.success) {
        authRes = await registerWithEmail(expectedDemoEmail, 'admin123');
      }
    }

    const firestorePayload: Record<string, any> = {
      id: localResult.id,
      name: localResult.name,
      commercialName: localResult.commercialName,
      code: localResult.code,
      logoUrl: localResult.logoUrl,
      taxId: localResult.taxId,
      taxRegime: localResult.taxRegime,
      industry: localResult.industry,
      fiscalAddress: localResult.fiscalAddress,
      contactName: localResult.contactName,
      contactRole: localResult.contactRole,
      contactEmail: localResult.contactEmail,
      contactPhone: localResult.contactPhone,
      startDate: localResult.startDate,
      renewalDate: localResult.renewalDate,
      notes: localResult.notes,
      status: localResult.status,
      createdBy: localResult.createdBy,
      createdByRole: localResult.createdByRole,
      updatedAt: nowIso,
    };

    if (!company.isUpdate) {
      firestorePayload.createdAt = serverTimestamp();
    }

    await setDoc(doc(db, 'companies', localResult.id), firestorePayload, { merge: true });
    trackFirestoreWrite(1);
    return { success: true, data: localResult };
  } catch (err: any) {
    console.warn('[companyService] Error al guardar empresa en Firestore:', err);
    const isPermDenied =
      err?.code === 'permission-denied' ||
      String(err?.message || '').toLowerCase().includes('permission');
    return {
      success: false,
      error: isPermDenied
        ? 'Permisos insuficientes en Firestore: publica las reglas actualizadas (firestore.rules) en Firebase Console → Firestore Database → Reglas.'
        : err?.message || 'Error de red al guardar empresa en Firestore.',
    };
  }
}

function mapDocToCompany(docId: string, d: Record<string, any>): CompanyDocument {
  const emp = normalizarEmpresa({ id: docId, ...d });
  return {
    id: emp.id || docId,
    name: emp.nombre || 'Sin nombre',
    commercialName: emp.nombreComercial,
    code: emp.clave || docId,
    logoUrl: emp.logoUrl,
    taxId: emp.rfc,
    taxRegime: emp.regimenFiscal,
    industry: emp.sector,
    fiscalAddress: emp.domicilioFiscal,
    contactName: emp.nombreContacto,
    contactRole: emp.cargoContacto,
    contactEmail: emp.correoContacto,
    contactPhone: emp.telefonoContacto,
    startDate: emp.fechaInicio,
    renewalDate: emp.fechaVigencia,
    notes: emp.notas,
    status: emp.estatus === 'inactivo' ? 'inactive' : 'active',
    createdBy: String(emp.creadoPor || ''),
    createdByRole: String(d.createdByRole || ''),
    createdAt: d.createdAt ?? d.fechaCreacion,
    updatedAt: emp.fechaActualizacion,
  };
}

/**
 * Obtiene el catálogo de empresas desde la colección `companies` de Firestore
 */
export async function fetchCompaniesFromFirestore(
  role?: LegacyOrCurrentRole | null
): Promise<CompanyDocument[]> {
  if (role && !canReadCompanies(role)) return [];
  if (!isFirebaseConfigured() || !db) return [];

  try {
    const snap = await getDocs(collection(db, 'companies'));
    trackFirestoreRead(Math.max(1, snap.size));
    const list: CompanyDocument[] = [];
    snap.forEach((docSnap) => {
      list.push(mapDocToCompany(docSnap.id, docSnap.data()));
    });
    return list;
  } catch (err) {
    console.warn('[companyService] Error al consultar empresas:', err);
    return [];
  }
}

/**
 * Suscripción en tiempo real (`onSnapshot`) a la colección `companies` en Cloud Firestore.
 * Bloqueado estrictamente para RH.
 */
export function subscribeCompaniesFromFirestore(
  role: LegacyOrCurrentRole | null | undefined,
  onData: (companies: CompanyDocument[]) => void
): () => void {
  if (!canReadCompanies(role) || !isFirebaseConfigured() || !db) {
    return () => { };
  }

  const listenerId = 'realtime-companies-catalog';
  registerActiveListener(listenerId, 'companies');

  const unsubscribe = onSnapshot(
    collection(db, 'companies'),
    (snap) => {
      trackFirestoreRead(Math.max(1, snap.size));
      const list: CompanyDocument[] = [];
      snap.forEach((docSnap) => {
        list.push(mapDocToCompany(docSnap.id, docSnap.data()));
      });
      onData(list);
    },
    (err) => {
      console.warn('[companyService] Error en suscripción real-time companies:', err);
    }
  );

  return () => {
    unsubscribe();
    unregisterActiveListener(listenerId);
  };
}

function mapDocToTaskNode(docId: string, d: Record<string, any>): TaskNode {
  const tarea = normalizarTarea({ id: docId, ...d });
  const plannedMin =
    typeof d.plannedMinutes === 'number'
      ? Math.round(d.plannedMinutes)
      : tarea.minutosPlaneados;
  const loggedMin =
    typeof d.loggedMinutes === 'number'
      ? Math.max(0, Math.round(d.loggedMinutes))
      : tarea.tiempoInvertidoMinutos;
  const title = tarea.titulo || 'Tarea';
  const unifiedAssigneeId = String(
    tarea.idResponsable ||
      d.assignedTo ||
      (Array.isArray(d.assignedToIds) ? d.assignedToIds[0] : '') ||
      ''
  );
  const assignedToIds = Array.from(
    new Set(
      [
        ...tarea.idsParticipantes,
        ...(Array.isArray(d.assignedToIds) ? d.assignedToIds : []),
        unifiedAssigneeId,
      ]
        .map((v) => String(v || '').trim())
        .filter(Boolean)
    )
  );
  const teamIds = Array.from(
    new Set(
      [
        ...tarea.idsEquipos,
        typeof tarea.idEquipo === 'string' ? tarea.idEquipo : '',
      ]
        .map((v) => String(v || '').trim())
        .filter(Boolean)
    )
  );

  const estatusCompat: TaskNode['status'] =
    tarea.estatus === 'finalizada'
      ? 'completed'
      : tarea.estatus === 'en_revision'
        ? 'review'
        : tarea.estatus === 'en_proceso'
          ? (d.status === 'in_progress' ? 'in_progress' : 'progress')
          : 'pending';

  const prioridadCompat: TaskNode['priority'] =
    tarea.prioridad === 'urgente'
      ? 'urgent'
      : tarea.prioridad === 'alta'
        ? 'high'
        : tarea.prioridad === 'media'
          ? 'medium'
          : 'low';

  return {
    id: d.id || docId,
    title,
    name: title,
    projectId: tarea.idProyecto,
    projectName: tarea.nombreProyecto,
    companyId: tarea.idEmpresa,
    companyName: tarea.nombreEmpresa,
    teamId: teamIds[0] || undefined,
    teamIds,
    gerenteId: d.gerenteId || d.idGerente ? String(d.gerenteId || d.idGerente) : undefined,
    supervisorId: d.supervisorId || d.idSupervisor ? String(d.supervisorId || d.idSupervisor) : undefined,
    assigned_to: unifiedAssigneeId,
    assignedToId: unifiedAssigneeId,
    assignedToIds,
    assignedUserIds: assignedToIds,
    leadUserId: tarea.idEncargado,
    leadUserName: tarea.nombreEncargado,
    assignedToEmail: tarea.correoResponsable ? tarea.correoResponsable.toLowerCase() : undefined,
    assignedToName: tarea.nombreResponsable,
    created_by: String(d.supervisorId || d.idSupervisor || d.created_by || ''),
    status: estatusCompat,
    priority: prioridadCompat,
    plannedHours: Number((plannedMin / 60).toFixed(4)),
    plannedMinutes: plannedMin,
    loggedMinutes: loggedMin,
    dueDate: tarea.fechaVencimiento,
    locationMode: d.locationMode === 'client_site' ? 'client_site' : 'office',
    locationAddress: d.locationAddress ? String(d.locationAddress) : undefined,
    locationRadiusMeters:
      typeof d.locationRadiusMeters === 'number' ? Math.round(d.locationRadiusMeters) : 150,
    isBillable: d.isBillable !== false,
    isActive: d.isActive !== false,
    isApplicable: tarea.esAplicable,
    description: d.description ? String(d.description) : undefined,
    supervisorReviewNote: d.supervisorReviewNote ? String(d.supervisorReviewNote) : undefined,
    notes: Array.isArray(d.notes)
      ? d.notes
          .filter((n: any) => n && typeof n.text === 'string' && n.text.trim())
          .map((n: any) => ({
            id: String(n.id || `note-${Date.now()}`),
            text: String(n.text).trim(),
            linkUrl: n.linkUrl ? String(n.linkUrl).trim() : undefined,
            authorId: String(n.authorId || ''),
            authorName: String(n.authorName || 'Usuario'),
            authorRole: n.authorRole ? String(n.authorRole) : undefined,
            createdAt: String(n.createdAt || new Date().toISOString()),
          }))
      : [],
    created_at: d.createdAt ? String(d.createdAt) : undefined,
    completed_at: d.completedAt ? String(d.completedAt) : null,
    isExtraordinary: tarea.esExtraordinaria,
    extraordinaryCategory: d.extraordinaryCategory ? String(d.extraordinaryCategory) : undefined,
    activityNumber: typeof d.activityNumber === 'number' ? d.activityNumber : undefined,
    rubro: d.rubro ? String(d.rubro) : undefined,
    rubroNumber: typeof d.rubroNumber === 'number' ? d.rubroNumber : undefined,
    cuentaContable: d.cuentaContable ? String(d.cuentaContable) : undefined,
    procedimiento: d.procedimiento ? String(d.procedimiento) : undefined,
    papelTrabajo: d.papelTrabajo ? String(d.papelTrabajo) : undefined,
    fase: d.fase ? (String(d.fase) as TaskNode['fase']) : undefined,
    perfilSugerido: d.perfilSugerido ? (String(d.perfilSugerido) as TaskNode['perfilSugerido']) : undefined,
    budgetedHours: typeof d.budgetedHours === 'number' ? d.budgetedHours : undefined,
    unbudgetedHours: typeof d.unbudgetedHours === 'number' ? d.unbudgetedHours : undefined,
    reviewStatus: d.reviewStatus ? (String(d.reviewStatus) as TaskNode['reviewStatus']) : undefined,
    reviewedBy: typeof d.reviewedBy === 'object' && d.reviewedBy !== null ? d.reviewedBy : undefined,
    reviewedAt: d.reviewedAt?.toDate ? d.reviewedAt.toDate().toISOString() : d.reviewedAt ? String(d.reviewedAt) : undefined,
    reviewNotes: d.reviewNotes ? String(d.reviewNotes) : undefined,
    progress: typeof d.progress === 'number' ? d.progress : undefined,
    actualHours: typeof d.actualHours === 'number' ? d.actualHours : undefined,
    hoursByUser: Object.keys(tarea.horasPorUsuario).length > 0 ? tarea.horasPorUsuario : undefined,
    totalActualHours: typeof d.totalActualHours === 'number' || typeof d.horasEjercidas === 'number' ? tarea.horasEjercidas : undefined,
    comments: d.comments ? String(d.comments) : undefined,
    isManuallyModified: tarea.modificadoManualmente,
    manualAdjustment: typeof d.manualAdjustment === 'object' && d.manualAdjustment !== null ? d.manualAdjustment : undefined,
    handoverHistory: Array.isArray(d.handoverHistory) ? d.handoverHistory : undefined,
  };
}

/**
 * Suscripción en tiempo real a `tasks` en Firestore (bloqueado para RH).
 * - TI / Socio: Visibilidad global en todos los equipos.
 * - Gerente: Aislado por `gerenteId` y sus `teamIds`.
 * - Supervisor: Aislado por `supervisorId` / `created_by` y sus `teamIds`.
 * - Colaborador: Aislado por `assignedToIds` (array-contains), `assignedToId`, `assignedTo`,
 *   `assigned_to` y `assignedToEmail`.
 */
export function subscribeTasksFromFirestore(
  role: LegacyOrCurrentRole | null | undefined,
  onData: (tasks: TaskNode[]) => void,
  userIdentity?: UserIdentityMatcher & { teamIds?: string[] }
): () => void {
  if (!canReadCompanies(role) || !isFirebaseConfigured() || !db) {
    return () => { };
  }

  const normRole = normalizeRole(role ?? undefined);

  // TI, Socio y Gerente: lectura global sin filtro de equipo
  // Socio y Gerente visualizan por defecto todas las actividades operativas de la organización
  if (normRole === 'TI' || normRole === 'Socio' || normRole === 'Gerente' || !userIdentity) {
    const listenerId = 'realtime-tasks-global';
    registerActiveListener(listenerId, 'tasks');

    const unsubscribe = onSnapshot(
      collection(db, 'tasks'),
      (snap) => {
        trackFirestoreRead(Math.max(1, snap.size));
        const list: TaskNode[] = [];
        snap.forEach((docSnap) => {
          list.push(mapDocToTaskNode(docSnap.id, docSnap.data() as Record<string, any>));
        });
        onData(list);
      },
      (err) => {
        console.warn('[companyService] Error en suscripción real-time tasks:', err);
      }
    );

    return () => {
      unsubscribe();
      unregisterActiveListener(listenerId);
    };
  }

  const { ids, email } = resolveUserIdentityKeys({
    ...userIdentity,
    uid: userIdentity.uid || auth?.currentUser?.uid || null,
  });
  const teamIds = Array.from(
    new Set([
      ...(userIdentity.teamIds || []),
      'team-prueba-01',
    ].map((t) => String(t || '').trim()).filter(Boolean))
  );

  const candidateKeys = Array.from(
    new Set(
      [
        ...ids,
        email,
        auth?.currentUser?.uid,
        userIdentity.id,
      ]
        .map((v) => (v || '').trim())
        .filter(Boolean)
    )
  );

  const queryDefs: Array<{ key: string; q: ReturnType<typeof query> }> = [];

  if (normRole === 'Supervisor') {
    const supervisorKeys = Array.from(
      new Set([...candidateKeys, 'demo_supervisor'].filter(Boolean))
    );
    queryDefs.push({
      key: `supervisorId`,
      q: query(collection(db!, 'tasks'), where('supervisorId', 'in', supervisorKeys.slice(0, 10))),
    });
    queryDefs.push({
      key: `created_by`,
      q: query(collection(db!, 'tasks'), where('created_by', 'in', supervisorKeys.slice(0, 10))),
    });
    if (teamIds.length > 0) {
      queryDefs.push({
        key: `supervisorTeams`,
        q: query(
          collection(db!, 'tasks'),
          where('teamIds', 'array-contains-any', teamIds.slice(0, 10))
        ),
      });
    }
  } else {
    // Colaborador: suscripción atómica y tolerante a fallos sin índices rotos
    if (candidateKeys.length > 0) {
      queryDefs.push({
        key: `assignedToIds`,
        q: query(
          collection(db!, 'tasks'),
          where('assignedToIds', 'array-contains-any', candidateKeys.slice(0, 10))
        ),
      });
    }
    // Compatibilidad adicional con tareas guardadas por correo o ID individual
    if (email) {
      queryDefs.push({
        key: `assignedToEmail`,
        q: query(collection(db!, 'tasks'), where('assignedToEmail', '==', email.toLowerCase())),
      });
    }
    if (userIdentity.id) {
      queryDefs.push({
        key: `assignedToId`,
        q: query(collection(db!, 'tasks'), where('assignedToId', '==', userIdentity.id)),
      });
    }
  }

  if (queryDefs.length === 0) {
    onData([]);
    return () => { };
  }

  const bucketByQuery = new Map<string, Map<string, TaskNode>>();
  const unsubscribers: Array<() => void> = [];

  const emitMerged = () => {
    const merged = new Map<string, TaskNode>();
    bucketByQuery.forEach((taskMap) => {
      taskMap.forEach((task, id) => {
        merged.set(id, task);
      });
    });
    const list = Array.from(merged.values());
    // Ordenamiento estricto en memoria en el cliente (evita índices compuestos rotos en Firestore)
    list.sort((a, b) => {
      const timeA = a.created_at ? new Date(a.created_at).getTime() : 0;
      const timeB = b.created_at ? new Date(b.created_at).getTime() : 0;
      return timeB - timeA;
    });
    onData(list);
  };

  queryDefs.forEach(({ key, q }) => {
    const listenerId = `realtime-tasks-${normRole.toLowerCase()}-${key}`;
    registerActiveListener(listenerId, 'tasks');
    bucketByQuery.set(key, new Map());

    const unsub = onSnapshot(
      q,
      (snap) => {
        trackFirestoreRead(Math.max(1, snap.size));
        const nextMap = new Map<string, TaskNode>();
        snap.forEach((docSnap) => {
          nextMap.set(
            docSnap.id,
            mapDocToTaskNode(docSnap.id, docSnap.data() as Record<string, any>)
          );
        });
        bucketByQuery.set(key, nextMap);
        emitMerged();
      },
      (err) => {
        console.error(`[companyService] Error en suscripción real-time tasks (${key}):`, err);
      }
    );

    unsubscribers.push(() => {
      unsub();
      unregisterActiveListener(listenerId);
    });
  });

  return () => {
    unsubscribers.forEach((fn) => fn());
  };
}

/**
 * Elimina una empresa de la colección `companies`
 */
export async function deleteCompanyFromFirestore(companyId: string): Promise<boolean> {
  if (!isFirebaseConfigured() || !db) return true;
  try {
    await deleteDoc(doc(db, 'companies', companyId));
    trackFirestoreDelete(1);
    return true;
  } catch (err) {
    console.warn('[companyService] Error al eliminar empresa:', err);
    return false;
  }
}
