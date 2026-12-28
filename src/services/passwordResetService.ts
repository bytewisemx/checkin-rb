/**
 * Servicio de Gestión de Solicitudes de Restablecimiento de Contraseña hacia TI
 * Colección Firestore: `password_reset_requests`
 */

import {
  collection,
  doc,
  addDoc,
  updateDoc,
  setDoc,
  serverTimestamp,
  query,
  orderBy,
  onSnapshot,
  where,
  getDocs,
} from 'firebase/firestore';
import { sendPasswordResetEmail } from 'firebase/auth';
import { auth, db, isFirebaseConfigured } from './firebase';
import { logSystemMovement } from './auditLogger';
import { trackFirestoreRead, trackFirestoreWrite } from './firestoreTelemetry';
import { buildLoginUrl } from './n8nWebhookService';

export type EstatusSolicitudRestablecimiento = 'pendiente_ti' | 'atendida' | 'rechazada';

export interface SolicitudRestablecimientoContrasena {
  id: string;
  correo: string;
  tipo: 'restablecimiento_contrasena';
  estatus: EstatusSolicitudRestablecimiento;
  fechaSolicitud?: any;
  fechaSolicitudMs: number;
  atendidoPor: {
    uid: string;
    nombre: string;
    correo?: string;
  } | null;
  fechaAtencion?: any;
  metodoAplicado?: 'correo_firebase' | 'clave_temporal' | 'manual';
  contrasenaTemporal?: string;
  notaTI?: string;
}

const LOCAL_STORAGE_KEY = 'rb_password_reset_requests_local';
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function leerSolicitudesLocales(): SolicitudRestablecimientoContrasena[] {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function guardarSolicitudesLocales(list: SolicitudRestablecimientoContrasena[]): void {
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // Ignorar errores de almacenamiento local
  }
}

function resolverMs(valor: any): number {
  if (!valor) return Date.now();
  if (typeof valor === 'number') return valor;
  if (typeof valor?.toMillis === 'function') return valor.toMillis();
  if (typeof valor?.toDate === 'function') return valor.toDate().getTime();
  if (typeof valor === 'string') {
    const ms = Date.parse(valor);
    return Number.isNaN(ms) ? Date.now() : ms;
  }
  return Date.now();
}

function mapDocToSolicitud(id: string, d: Record<string, any>): SolicitudRestablecimientoContrasena {
  return {
    id,
    correo: String(d.correo || d.email || '').trim().toLowerCase(),
    tipo: 'restablecimiento_contrasena',
    estatus: (d.estatus as EstatusSolicitudRestablecimiento) || 'pendiente_ti',
    fechaSolicitud: d.fechaSolicitud,
    fechaSolicitudMs: resolverMs(d.fechaSolicitud),
    atendidoPor: d.atendidoPor || null,
    fechaAtencion: d.fechaAtencion,
    metodoAplicado: d.metodoAplicado,
    contrasenaTemporal: d.contrasenaTemporal,
    notaTI: d.notaTI,
  };
}

/**
 * Valida formato de correo y registra una solicitud de restablecimiento en `password_reset_requests`.
 * No revela si el correo existe o no en el directorio para evitar enumeración de usuarios.
 */
export async function crearSolicitudRestablecimiento(
  correoRaw: string
): Promise<{ success: boolean; id?: string; error?: string }> {
  const correo = correoRaw.trim().toLowerCase();

  if (!correo || !EMAIL_REGEX.test(correo)) {
    return {
      success: false,
      error: 'Ingresa un correo electrónico corporativo válido.',
    };
  }

  if (!isFirebaseConfigured() || !db) {
    const nueva: SolicitudRestablecimientoContrasena = {
      id: `pwd_req_${Date.now()}`,
      correo,
      tipo: 'restablecimiento_contrasena',
      estatus: 'pendiente_ti',
      fechaSolicitudMs: Date.now(),
      atendidoPor: null,
    };
    const actuales = leerSolicitudesLocales();
    guardarSolicitudesLocales([nueva, ...actuales]);
    return { success: true, id: nueva.id };
  }

  try {
    const payload = {
      correo,
      tipo: 'restablecimiento_contrasena' as const,
      estatus: 'pendiente_ti' as const,
      fechaSolicitud: serverTimestamp(),
      atendidoPor: null,
    };

    const docRef = await addDoc(collection(db, 'password_reset_requests'), payload);
    trackFirestoreWrite(1);
    return { success: true, id: docRef.id };
  } catch (err: any) {
    console.error('[passwordResetService] Error al guardar solicitud de restablecimiento:', err);
    return {
      success: false,
      error:
        'No fue posible enviar tu solicitud en este momento. Intenta de nuevo o contacta al área de TI.',
    };
  }
}

/**
 * Suscripción en tiempo real a `password_reset_requests` para la bandeja de TI.
 */
export function suscribirSolicitudesRestablecimiento(
  callback: (requests: SolicitudRestablecimientoContrasena[]) => void
): () => void {
  if (!isFirebaseConfigured() || !db) {
    callback(leerSolicitudesLocales());
    return () => {};
  }

  const collRef = collection(db, 'password_reset_requests');
  let activeUnsub: (() => void) | null = null;
  let cancelled = false;

  const q = query(collRef, orderBy('fechaSolicitud', 'desc'));
  activeUnsub = onSnapshot(
    q,
    (snapshot) => {
      trackFirestoreRead(snapshot.size);
      const list = snapshot.docs.map((docSnap) =>
        mapDocToSolicitud(docSnap.id, docSnap.data())
      );
      callback(list);
    },
    (err) => {
      console.warn('[passwordResetService] Fallback en snapshot sin orderBy:', err);
      if (cancelled) return;
      activeUnsub = onSnapshot(
        query(collRef),
        (fbSnap) => {
          trackFirestoreRead(fbSnap.size);
          const list = fbSnap.docs
            .map((docSnap) => mapDocToSolicitud(docSnap.id, docSnap.data()))
            .sort((a, b) => b.fechaSolicitudMs - a.fechaSolicitudMs);
          callback(list);
        },
        (fbErr) => {
          console.error('[passwordResetService] Error al suscribir solicitudes:', fbErr);
          callback([]);
        }
      );
    }
  );

  return () => {
    cancelled = true;
    if (activeUnsub) activeUnsub();
  };
}

/**
 * Marca `debeCambiarContrasena: true` y `mustChangePassword: true` en todos los documentos
 * de `users` cuyo correo coincida (sin exponer errores si no existe).
 */
async function marcarCambioObligatorioEnUsuarioPorCorreo(correo: string): Promise<string | null> {
  if (!isFirebaseConfigured() || !db || !correo) return null;

  try {
    const qUser = query(collection(db, 'users'), where('email', '==', correo.toLowerCase()));
    const snap = await getDocs(qUser);
    trackFirestoreRead(Math.max(1, snap.size));

    if (snap.empty) return null;

    let matchedUid: string | null = null;
    for (const userDoc of snap.docs) {
      if (!matchedUid) matchedUid = userDoc.id;
      await setDoc(
        doc(db, 'users', userDoc.id),
        {
          debeCambiarContrasena: true,
          mustChangePassword: true,
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );
      trackFirestoreWrite(1);
    }
    return matchedUid;
  } catch (err) {
    console.warn('[passwordResetService] No se pudo marcar debeCambiarContrasena en users:', err);
    return null;
  }
}

export interface AtenderRestablecimientoInput {
  solicitud: SolicitudRestablecimientoContrasena;
  accion: 'correo_firebase' | 'clave_temporal' | 'manual' | 'rechazar';
  contrasenaTemporal?: string;
  enviarCorreoFirebaseTambien?: boolean;
  notaTI?: string;
  actorTI: {
    uid: string;
    nombre: string;
    correo: string;
    rol: string;
  };
}

/**
 * Procesa una solicitud de restablecimiento desde la consola de TI.
 */
export async function atenderSolicitudRestablecimiento(
  input: AtenderRestablecimientoInput
): Promise<{
  success: boolean;
  firebaseEmailSent?: boolean;
  userFound?: boolean;
  error?: string;
}> {
  const correoLimpio = input.solicitud.correo.trim().toLowerCase();
  let firebaseEmailSent = false;

  // 1. Disparo de correo oficial Firebase Auth si se eligió correo_firebase o acompañamiento
  if (
    (input.accion === 'correo_firebase' || input.enviarCorreoFirebaseTambien) &&
    isFirebaseConfigured() &&
    auth
  ) {
    try {
      await sendPasswordResetEmail(auth, correoLimpio);
      firebaseEmailSent = true;
    } catch (authErr: any) {
      console.warn('[passwordResetService] Error en sendPasswordResetEmail:', authErr);
      if (input.accion === 'correo_firebase') {
        const code = authErr?.code || '';
        const errMsg =
          code === 'auth/user-not-found'
            ? `No existe una cuenta activa en Firebase Auth para ${correoLimpio}.`
            : authErr?.message || 'No se pudo enviar el correo de restablecimiento de Firebase Auth.';
        return { success: false, error: errMsg };
      }
    }
  }

  // 2. Si no es rechazo, intentar marcar debeCambiarContrasena = true en users/{uid}
  let matchedUid: string | null = null;
  if (input.accion !== 'rechazar') {
    matchedUid = await marcarCambioObligatorioEnUsuarioPorCorreo(correoLimpio);
  }

  const nuevoEstatus: EstatusSolicitudRestablecimiento =
    input.accion === 'rechazar' ? 'rechazada' : 'atendida';

  const metodoAplicado =
    input.accion === 'rechazar'
      ? undefined
      : input.accion;

  // 3. Actualizar solicitud en Firestore o almacenamiento local
  if (!isFirebaseConfigured() || !db) {
    const lista = leerSolicitudesLocales().map((item) =>
      item.id === input.solicitud.id
        ? {
            ...item,
            estatus: nuevoEstatus,
            atendidoPor: {
              uid: input.actorTI.uid,
              nombre: input.actorTI.nombre,
              correo: input.actorTI.correo,
            },
            fechaAtencion: new Date().toISOString(),
            metodoAplicado,
            contrasenaTemporal: input.contrasenaTemporal,
            notaTI: input.notaTI,
          }
        : item
    );
    guardarSolicitudesLocales(lista);
  } else {
    try {
      await updateDoc(doc(db, 'password_reset_requests', input.solicitud.id), {
        estatus: nuevoEstatus,
        atendidoPor: {
          uid: input.actorTI.uid,
          nombre: input.actorTI.nombre,
          correo: input.actorTI.correo,
        },
        fechaAtencion: serverTimestamp(),
        ...(metodoAplicado ? { metodoAplicado } : {}),
        ...(input.contrasenaTemporal ? { contrasenaTemporal: input.contrasenaTemporal } : {}),
        ...(input.notaTI ? { notaTI: input.notaTI.trim() } : {}),
      });
      trackFirestoreWrite(1);
    } catch (err: any) {
      console.error('[passwordResetService] Error al actualizar solicitud:', err);
      return {
        success: false,
        error: err?.message || 'Error al actualizar el estado de la solicitud en Firestore.',
      };
    }
  }

  // 4. Registrar auditoría en audit_logs
  const eventType =
    input.accion === 'rechazar' ? 'PASSWORD_RESET_REJECTED' : 'PASSWORD_RESET_HANDLED';
  const detalleAccion =
    input.accion === 'rechazar'
      ? `Solicitud de restablecimiento rechazada para ${correoLimpio}.`
      : input.accion === 'correo_firebase'
        ? `Correo oficial de restablecimiento Firebase Auth enviado a ${correoLimpio} (debeCambiarContrasena activado).`
        : input.accion === 'clave_temporal'
          ? `Clave temporal generada para ${correoLimpio} y cambio obligatorio activado en perfil${firebaseEmailSent ? ' (+ correo Firebase Auth enviado)' : ''}.`
          : `Solicitud de restablecimiento marcada como atendida manualmente por TI para ${correoLimpio}.`;

  await logSystemMovement({
    eventType,
    module: 'Consola TI y Accesos',
    actorId: input.actorTI.uid,
    actorName: input.actorTI.nombre,
    actorEmail: input.actorTI.correo,
    actorRole: input.actorTI.rol,
    targetResource: `Restablecimiento de acceso: ${correoLimpio}`,
    targetUserId: matchedUid || undefined,
    details: input.notaTI ? `${detalleAccion} Nota: ${input.notaTI}` : detalleAccion,
  });

  return {
    success: true,
    firebaseEmailSent,
    userFound: Boolean(matchedUid),
  };
}

/**
 * Construye el mensaje corporativo listo para copiar y enviar al colaborador.
 */
export function buildResetCredentialsMessage(
  correo: string,
  contrasenaTemporal?: string,
  incluirEnlaceCorreo?: boolean
): string {
  const loginUrl = buildLoginUrl();
  if (contrasenaTemporal) {
    return [
      'Hola, tu solicitud de restablecimiento de acceso fue atendida por TI.',
      `• Enlace de ingreso: ${loginUrl}`,
      `• Correo corporativo: ${correo}`,
      `• Contraseña temporal: ${contrasenaTemporal}`,
      incluirEnlaceCorreo
        ? '• También enviamos a tu correo un enlace oficial de recuperación por si necesitas definir tu clave de inmediato.'
        : '• Al iniciar sesión, el sistema te solicitará configurar tu nueva contraseña personal.',
    ].join('\n');
  }
  return [
    'Hola, tu solicitud de restablecimiento de acceso fue atendida por TI.',
    `• Enviamos un correo oficial de recuperación a: ${correo}`,
    `• Revisa tu bandeja de entrada (y correo no deseado) y luego inicia sesión en: ${loginUrl}`,
  ].join('\n');
}
