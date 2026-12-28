/**
 * Servicio de Gestión de Solicitudes de Alta y Aprovisionamiento por TI con n8n
 * Russell Bedford Time & Checkin Suite
 */

import {
  collection,
  doc,
  addDoc,
  setDoc,
  updateDoc,
  arrayUnion,
  serverTimestamp,
  query,
  where,
  onSnapshot,
  orderBy,
} from 'firebase/firestore';
import { initializeApp, deleteApp } from 'firebase/app';
import { getAuth, createUserWithEmailAndPassword, signOut } from 'firebase/auth';
import { db, firebaseConfig, isFirebaseConfigured } from './firebase';
import { logSystemMovement } from './auditLogger';
import { dispatchAccountReadyWebhook, buildLoginUrl } from './n8nWebhookService';
import { normalizeRole, getDefaultModulesForRole } from './rbac';
import { trackFirestoreRead, trackFirestoreWrite } from './firestoreTelemetry';
import { syncUsersDirectoryFromFirestore } from './userService';

export interface AccountRequest {
  id: string;
  firstName: string;
  lastName: string;
  fullName: string;
  email: string;
  requestedRole: 'colaborador' | 'supervisor' | 'gerente' | 'socio' | string;
  teamId: string;
  teamName: string;
  status: 'pending_it' | 'completed' | 'rejected';
  requestedBy: {
    uid: string;
    name: string;
    role: string;
  };
  createdAt?: any;
  completedAt?: any;
  completedByItUid?: string;
  temporaryPassword?: string;
  rejectionReason?: string;
}

export interface CreateAccountRequestInput {
  firstName: string;
  lastName: string;
  email: string;
  requestedRole: 'colaborador' | 'supervisor' | 'gerente' | 'socio';
  teamId: string;
  teamName: string;
  requestedBy: {
    uid: string;
    name: string;
    role: string;
  };
}

export interface ProvisionAccountInput {
  requestId: string;
  firstName: string;
  lastName: string;
  email: string;
  role: 'colaborador' | 'supervisor' | 'gerente' | 'socio' | string;
  teamId: string;
  teamName: string;
  temporaryPassword: string;
  hourlyCost?: number;
  itUser: {
    id: string;
    name: string;
    email: string;
    role: string;
  };
}

export interface CreateDirectUserInput {
  nombre: string;
  apellido: string;
  correo: string;
  rol: 'TI' | 'Socio' | 'Gerente' | 'RH' | 'Supervisor' | 'Colaborador' | string;
  idEquipo?: string | null;
  nombreEquipo?: string;
  equiposAsignados?: string[];
  idSupervisor?: string | null;
  nombreSupervisor?: string | null;
  idGerente?: string | null;
  costoPorHora?: number;
  contrasenaTemporal: string;
  notificarPorCorreo?: boolean;
  actorTI: {
    id: string;
    nombre: string;
    correo: string;
    rol: string;
  };
}

function getHierarchyLevelForRole(role: string): 0 | 1 | 2 | 3 | 4 {
  const norm = normalizeRole(role);
  if (norm === 'TI') return 0;
  if (norm === 'Socio') return 1;
  if (norm === 'Gerente' || norm === 'RH') return 2;
  if (norm === 'Supervisor') return 3;
  return 4;
}

/**
 * Crea una cuenta en Firebase Authentication usando una app secundaria efímera
 * para jamás cerrar la sesión activa del administrador de TI.
 */
async function createFirebaseAuthUserWithoutSessionLoss(
  cleanEmail: string,
  temporaryPassword: string
): Promise<{ success: boolean; uid?: string; error?: string }> {
  if (!isFirebaseConfigured()) {
    return { success: true, uid: 'simulated_' + Date.now() };
  }

  const secondaryAppName = `SecondaryAuth_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  let secondaryApp: any = null;

  try {
    secondaryApp = initializeApp(firebaseConfig, secondaryAppName);
    const secondaryAuth = getAuth(secondaryApp);

    const userCredential = await createUserWithEmailAndPassword(
      secondaryAuth,
      cleanEmail,
      temporaryPassword
    );
    const newUid = userCredential.user.uid;

    await signOut(secondaryAuth);
    await deleteApp(secondaryApp);
    secondaryApp = null;

    return { success: true, uid: newUid };
  } catch (authErr: any) {
    if (secondaryApp) {
      try {
        await deleteApp(secondaryApp);
      } catch {
        // Ignorar fallo de limpieza
      }
    }
    console.error('[accountRequestService] Error en Firebase Auth Secondary:', authErr);
    const code = authErr?.code || '';
    if (code === 'auth/email-already-in-use') {
      return {
        success: false,
        error: `El correo ${cleanEmail} ya se encuentra registrado en el sistema.`,
      };
    }
    if (code === 'auth/weak-password') {
      return {
        success: false,
        error: 'La contraseña temporal debe tener al menos 6 caracteres.',
      };
    }
    if (code === 'auth/invalid-email') {
      return {
        success: false,
        error: 'El formato del correo electrónico corporativo no es válido.',
      };
    }
    return {
      success: false,
      error: authErr?.message || 'Error al crear credenciales de autenticación.',
    };
  }
}

/**
 * Generador de contraseñas temporales seguras (ej. RB-2026#X9mK)
 */
export function generateTemporaryPassword(): string {
  const charsUpper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const charsLower = 'abcdefghijkmnopqrstuvwxyz';
  const charsNums = '23456789';
  const randomChar = (str: string) => str.charAt(Math.floor(Math.random() * str.length));

  const part =
    randomChar(charsUpper) +
    randomChar(charsNums) +
    randomChar(charsLower) +
    randomChar(charsUpper);

  return `RB-2026#${part}`;
}

/**
 * Crea una nueva solicitud de alta en `account_requests` y registra auditoría
 */
export async function createAccountRequest(
  input: CreateAccountRequestInput
): Promise<{ success: boolean; id?: string; error?: string }> {
  const cleanEmail = input.email.trim().toLowerCase();
  const cleanFirst = input.firstName.trim();
  const cleanLast = input.lastName.trim();
  const fullName = `${cleanFirst} ${cleanLast}`.trim();

  if (!cleanEmail || !cleanFirst || !cleanLast) {
    return { success: false, error: 'Todos los campos obligatorios deben ser completados.' };
  }

  // 1. Guardar en Firestore
  if (!isFirebaseConfigured() || !db) {
    return {
      success: true,
      id: 'local_req_' + Date.now(),
    };
  }

  try {
    const payload = {
      firstName: cleanFirst,
      lastName: cleanLast,
      fullName,
      email: cleanEmail,
      requestedRole: input.requestedRole,
      teamId: input.teamId,
      teamName: input.teamName,
      status: 'pending_it',
      requestedBy: {
        uid: input.requestedBy.uid,
        name: input.requestedBy.name,
        role: input.requestedBy.role,
      },
      createdAt: serverTimestamp(),
    };

    const docRef = await addDoc(collection(db, 'account_requests'), payload);
    trackFirestoreWrite(1);

    // 2. Registrar evento en audit_logs
    await logSystemMovement({
      eventType: 'ACCOUNT_REQUEST_CREATED',
      actorId: input.requestedBy.uid,
      actorName: input.requestedBy.name,
      actorEmail: cleanEmail,
      actorRole: input.requestedBy.role,
      targetResource: `Solicitud de Alta: ${fullName} (${cleanEmail})`,
      targetUserName: fullName,
      details: `Solicitud de alta enviada a TI para ${fullName} como ${input.requestedRole} en el equipo ${input.teamName}. Estado: Pendiente de Alta por TI.`,
    });

    return { success: true, id: docRef.id };
  } catch (err: any) {
    console.error('[accountRequestService] Error al crear solicitud de cuenta:', err);
    return { success: false, error: err?.message || 'Error al guardar la solicitud en Firestore.' };
  }
}

/**
 * Suscribe a las solicitudes de cuenta en tiempo real para la consola de TI
 */
export function subscribePendingAccountRequests(
  callback: (requests: AccountRequest[]) => void
): () => void {
  if (!isFirebaseConfigured() || !db) {
    callback([]);
    return () => {};
  }

  try {
    const collRef = collection(db, 'account_requests');
    const q = query(collRef, orderBy('createdAt', 'desc'));

    return onSnapshot(
      q,
      (snapshot) => {
        trackFirestoreRead(snapshot.size);
        const list: AccountRequest[] = snapshot.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            id: docSnap.id,
            firstName: d.firstName || '',
            lastName: d.lastName || '',
            fullName: d.fullName || `${d.firstName || ''} ${d.lastName || ''}`.trim(),
            email: d.email || '',
            requestedRole: d.requestedRole || 'colaborador',
            teamId: d.teamId || '',
            teamName: d.teamName || '',
            status: d.status || 'pending_it',
            requestedBy: d.requestedBy || { uid: '', name: '', role: '' },
            createdAt: d.createdAt,
            completedAt: d.completedAt,
            completedByItUid: d.completedByItUid,
            temporaryPassword: d.temporaryPassword,
            rejectionReason: d.rejectionReason,
          };
        });
        callback(list);
      },
      (err) => {
        console.warn('[accountRequestService] Fallback en snapshot ordenado, intentando query sin orderBy:', err);
        // Fallback sin orderBy por si falta índice compuesto en Firestore
        const fbQuery = query(collRef);
        onSnapshot(fbQuery, (fbSnap) => {
          trackFirestoreRead(fbSnap.size);
          const list: AccountRequest[] = fbSnap.docs.map((docSnap) => {
            const d = docSnap.data();
            return {
              id: docSnap.id,
              firstName: d.firstName || '',
              lastName: d.lastName || '',
              fullName: d.fullName || `${d.firstName || ''} ${d.lastName || ''}`.trim(),
              email: d.email || '',
              requestedRole: d.requestedRole || 'colaborador',
              teamId: d.teamId || '',
              teamName: d.teamName || '',
              status: d.status || 'pending_it',
              requestedBy: d.requestedBy || { uid: '', name: '', role: '' },
              createdAt: d.createdAt,
              completedAt: d.completedAt,
              completedByItUid: d.completedByItUid,
              temporaryPassword: d.temporaryPassword,
              rejectionReason: d.rejectionReason,
            };
          });
          callback(list);
        });
      }
    );
  } catch (err) {
    console.error('[accountRequestService] Error en subscribePendingAccountRequests:', err);
    callback([]);
    return () => {};
  }
}

/**
 * Suscribe a las solicitudes creadas por un usuario (Gerente o Socio)
 */
export function subscribeUserAccountRequests(
  userUid: string,
  callback: (requests: AccountRequest[]) => void
): () => void {
  if (!isFirebaseConfigured() || !db || !userUid) {
    callback([]);
    return () => {};
  }

  try {
    const collRef = collection(db, 'account_requests');
    const q = query(collRef, where('requestedBy.uid', '==', userUid));

    return onSnapshot(
      q,
      (snapshot) => {
        trackFirestoreRead(snapshot.size);
        const list: AccountRequest[] = snapshot.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            id: docSnap.id,
            firstName: d.firstName || '',
            lastName: d.lastName || '',
            fullName: d.fullName || `${d.firstName || ''} ${d.lastName || ''}`.trim(),
            email: d.email || '',
            requestedRole: d.requestedRole || 'colaborador',
            teamId: d.teamId || '',
            teamName: d.teamName || '',
            status: d.status || 'pending_it',
            requestedBy: d.requestedBy || { uid: '', name: '', role: '' },
            createdAt: d.createdAt,
            completedAt: d.completedAt,
            completedByItUid: d.completedByItUid,
            temporaryPassword: d.temporaryPassword,
            rejectionReason: d.rejectionReason,
          };
        });
        callback(list);
      },
      (err) => {
        console.warn('[accountRequestService] Error en subscribeUserAccountRequests:', err);
        callback([]);
      }
    );
  } catch (err) {
    console.error('[accountRequestService] Error al suscribir solicitudes de usuario:', err);
    callback([]);
    return () => {};
  }
}

/**
 * Procesa el aprovisionamiento de cuenta por TI:
 * 1. Crea cuenta en Firebase Authentication sin desconectar a TI (usando SecondaryAuth).
 * 2. Guarda el perfil completo en users/{newUid} con mustChangePassword = true.
 * 3. Dispara el webhook a n8n con las credenciales y enlace de login.
 * 4. Actualiza account_requests/{requestId} a 'completed'.
 * 5. Registra el movimiento en audit_logs (USER_PROVISIONED_BY_IT).
 */
export async function provisionUserByIT(
  input: ProvisionAccountInput
): Promise<{ success: boolean; error?: string; webhookStatus?: boolean }> {
  const cleanEmail = input.email.trim().toLowerCase();
  const cleanFirst = input.firstName.trim();
  const cleanLast = input.lastName.trim();
  const fullName = `${cleanFirst} ${cleanLast}`.trim();
  const normRole = normalizeRole(input.role);

  if (!cleanEmail || !input.temporaryPassword) {
    return { success: false, error: 'Correo y contraseña temporal son obligatorios.' };
  }

  // 1. Crear en Firebase Authentication usando instancia secundaria sin desconectar a TI
  const authResult = await createFirebaseAuthUserWithoutSessionLoss(
    cleanEmail,
    input.temporaryPassword
  );
  if (!authResult.success || !authResult.uid) {
    return {
      success: false,
      error: authResult.error || 'Error al crear credenciales de autenticación.',
    };
  }
  const newUid = authResult.uid;

  // 2. Guardar perfil completo en users/{newUid}
  if (isFirebaseConfigured() && db && newUid) {
    try {
      const userPayload = {
        uid: newUid,
        authUid: newUid,
        firstName: cleanFirst,
        lastName: cleanLast,
        name: fullName,
        email: cleanEmail,
        role: normRole,
        hierarchyLevel: getHierarchyLevelForRole(normRole),
        teamId: input.teamId || null,
        teamIds: input.teamId ? [input.teamId] : [],
        teamName: input.teamName || 'Equipo Prueba',
        team: input.teamName || 'Equipo Prueba',
        assignedTeams: input.teamId ? [input.teamId] : [],
        status: 'active',
        isActive: true,
        mustChangePassword: true,
        debeCambiarContrasena: true,
        createdByItUid: input.itUser.id,
        isProfileComplete: true,
        ...(typeof input.hourlyCost === 'number' && Number.isFinite(input.hourlyCost) && input.hourlyCost >= 0
          ? { hourlyCost: Number(input.hourlyCost.toFixed(2)) }
          : {}),
        modules: getDefaultModulesForRole(normRole),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      await setDoc(doc(db, 'users', newUid), userPayload, { merge: true });
      trackFirestoreWrite(1);

      if (input.teamId && normRole !== 'TI' && normRole !== 'RH') {
        await updateDoc(doc(db, 'teams', input.teamId), {
          memberIds: arrayUnion(newUid),
          updatedAt: new Date().toISOString(),
        }).catch(() => {});
      }
      await syncUsersDirectoryFromFirestore();
    } catch (dbErr: any) {
      console.error('[accountRequestService] Error al crear users doc en Firestore:', dbErr);
      return { success: false, error: 'No se pudo guardar el documento de usuario en la base de datos.' };
    }
  }

  // 3. Invocar Webhook de n8n
  const loginUrl = buildLoginUrl();
  const webhookRes = await dispatchAccountReadyWebhook({
    event: 'account_ready_credentials',
    toEmail: cleanEmail,
    fullName,
    role: normRole,
    teamName: input.teamName,
    temporaryPassword: input.temporaryPassword,
    loginUrl,
    subject: 'Tu cuenta ya está lista — Credenciales de acceso',
  });

  // 4. Actualizar solicitud en account_requests/{requestId}
  if (isFirebaseConfigured() && db && input.requestId) {
    try {
      await updateDoc(doc(db, 'account_requests', input.requestId), {
        status: 'completed',
        completedAt: serverTimestamp(),
        completedByItUid: input.itUser.id,
        temporaryPassword: input.temporaryPassword, // Preservada para trazabilidad de TI
        assignedUid: newUid,
      });
      trackFirestoreWrite(1);
    } catch (updErr) {
      console.warn('[accountRequestService] Error al marcar solicitud como completada:', updErr);
    }
  }

  // 5. Registrar movimiento en audit_logs
  await logSystemMovement({
    eventType: 'USER_PROVISIONED_BY_IT',
    actorId: input.itUser.id,
    actorName: input.itUser.name,
    actorEmail: input.itUser.email,
    actorRole: input.itUser.role,
    targetResource: `Usuario Aprovisionado: ${fullName} (${cleanEmail})`,
    targetUserId: newUid,
    targetUserName: fullName,
    details: `Usuario ${fullName} (${cleanEmail}) aprovisionado exitosamente en Firebase Auth con rol ${normRole} y equipo ${input.teamName}. Webhook n8n disparado. Contraseña temporal asignada con cambio obligatorio.`,
    metadata: {
      webhookSuccess: webhookRes.success,
      webhookStatusCode: webhookRes.statusCode,
      requestId: input.requestId,
    },
  });

  return {
    success: true,
    webhookStatus: webhookRes.success,
  };
}

/**
 * Creación directa de cuenta por el rol TI (sin solicitud previa de Gerente o Socio).
 * Crea credenciales en Firebase Auth mediante instancia secundaria para conservar la sesión activa de TI,
 * crea el perfil en `users/{uid}` con `debeCambiarContrasena: true` / `mustChangePassword: true`
 * y registra el movimiento en `audit_logs` con origen "Alta directa por TI".
 */
export async function createDirectUserByIT(
  input: CreateDirectUserInput
): Promise<{
  success: boolean;
  uid?: string;
  correo?: string;
  contrasenaTemporal?: string;
  webhookStatus?: boolean;
  error?: string;
}> {
  const cleanEmail = input.correo.trim().toLowerCase();
  const cleanFirst = input.nombre.trim();
  const cleanLast = input.apellido.trim();
  const fullName = `${cleanFirst} ${cleanLast}`.trim();
  const normRole = normalizeRole(input.rol);

  if (!cleanFirst || !cleanLast || !cleanEmail || !input.contrasenaTemporal) {
    return {
      success: false,
      error: 'Nombre, apellidos, correo corporativo y contraseña temporal son obligatorios.',
    };
  }

  // 1. Crear cuenta en Firebase Auth sin desconectar al administrador TI
  const authResult = await createFirebaseAuthUserWithoutSessionLoss(
    cleanEmail,
    input.contrasenaTemporal
  );
  if (!authResult.success || !authResult.uid) {
    return {
      success: false,
      error: authResult.error || 'No se pudo registrar la cuenta en Firebase Authentication.',
    };
  }
  const newUid = authResult.uid;

  const isTiRole = normRole === 'TI';
  const isRhRole = normRole === 'RH';
  const resolvedTeamId = isTiRole || isRhRole ? null : input.idEquipo || null;
  const resolvedTeamName = isTiRole
    ? 'Acceso Global TI'
    : isRhRole
      ? (input.equiposAsignados && input.equiposAsignados.length > 0
          ? input.equiposAsignados.join(', ')
          : input.nombreEquipo || 'Sin equipo asignado')
      : input.nombreEquipo || 'Sin equipo asignado';
  const resolvedAssignedTeams = isTiRole
    ? []
    : isRhRole
      ? input.equiposAsignados || []
      : resolvedTeamId
        ? [resolvedTeamId]
        : [];

  // 2. Guardar documento en `users/{uid}` con llaves compatibles y cambio obligatorio de contraseña
  if (isFirebaseConfigured() && db) {
    try {
      const userPayload: Record<string, any> = {
        uid: newUid,
        authUid: newUid,
        firstName: cleanFirst,
        lastName: cleanLast,
        name: fullName,
        email: cleanEmail,
        role: normRole,
        hierarchyLevel: getHierarchyLevelForRole(normRole),
        teamId: resolvedTeamId,
        teamIds: resolvedTeamId ? [resolvedTeamId] : [],
        team: isTiRole ? null : resolvedTeamName,
        teamName: isTiRole ? null : resolvedTeamName,
        assignedTeams: resolvedAssignedTeams,
        supervisorId: input.idSupervisor || null,
        supervisor_id: input.idSupervisor || null,
        supervisorName: input.nombreSupervisor || null,
        gerenteId: input.idGerente || null,
        managerId: input.idGerente || null,
        reportsTo: input.idSupervisor || input.idGerente || null,
        status: 'active',
        isActive: true,
        debeCambiarContrasena: true,
        mustChangePassword: true,
        createdByItUid: input.actorTI.id,
        createdOrigin: 'Alta directa por TI',
        isProfileComplete: true,
        modules: getDefaultModulesForRole(normRole),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      if (
        typeof input.costoPorHora === 'number' &&
        Number.isFinite(input.costoPorHora) &&
        input.costoPorHora >= 0
      ) {
        userPayload.hourlyCost = Number(input.costoPorHora.toFixed(2));
      }

      await setDoc(doc(db, 'users', newUid), userPayload, { merge: true });
      trackFirestoreWrite(1);

      if (resolvedTeamId) {
        await updateDoc(doc(db, 'teams', resolvedTeamId), {
          memberIds: arrayUnion(newUid),
          updatedAt: new Date().toISOString(),
        }).catch(() => {});
      }

      await syncUsersDirectoryFromFirestore();
    } catch (dbErr: any) {
      console.error('[accountRequestService] Error en alta directa de users doc:', dbErr);
      return {
        success: false,
        error: 'Se creó el acceso en Auth pero falló el guardado del perfil en Firestore.',
      };
    }
  }

  // 3. Notificación opcional vía n8n
  let webhookStatus: boolean | undefined;
  if (input.notificarPorCorreo) {
    const webhookRes = await dispatchAccountReadyWebhook({
      event: 'account_ready_credentials',
      toEmail: cleanEmail,
      fullName,
      role: normRole,
      teamName: resolvedTeamName,
      temporaryPassword: input.contrasenaTemporal,
      loginUrl: buildLoginUrl(),
      subject: 'Tu cuenta corporativa ya está activa — Credenciales de acceso',
    });
    webhookStatus = webhookRes.success;
  }

  // 4. Registrar en bitácora operativa marcando origen: "Alta directa por TI"
  await logSystemMovement({
    eventType: 'USER_PROVISIONED_BY_IT',
    module: 'Consola TI y Accesos',
    actorId: input.actorTI.id,
    actorName: input.actorTI.nombre,
    actorEmail: input.actorTI.correo,
    actorRole: input.actorTI.rol,
    targetResource: `Alta directa por TI: ${fullName} (${cleanEmail})`,
    targetUserId: newUid,
    targetUserName: fullName,
    details: `Alta directa por TI: Usuario ${fullName} (${cleanEmail}) creado con rol ${normRole} en ${resolvedTeamName}. Cambio obligatorio de contraseña activado.`,
    metadata: {
      origen: 'Alta directa por TI',
      role: normRole,
      teamId: resolvedTeamId,
      teamName: resolvedTeamName,
      debeCambiarContrasena: true,
    },
  });

  return {
    success: true,
    uid: newUid,
    correo: cleanEmail,
    contrasenaTemporal: input.contrasenaTemporal,
    webhookStatus,
  };
}
