import { useState, useEffect, useRef } from 'react';
import { useCheckinStore } from '../../store/useCheckinStore';
import { useNavigate } from 'react-router-dom';
import { 
  loginWithEmail, 
  loginWithGoogle, 
  registerWithEmail,
  logoutFirebase,
  isFirebaseConfigured 
} from '../../services/firebase';
import { processLoginAccess } from '../../services/userService';
import { crearSolicitudRestablecimiento } from '../../services/passwordResetService';
import { ArrowDown, ChevronUp, X, Mail, CheckCircle2, RefreshCw } from 'lucide-react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import './AuthPage.css';

// Registrar ScrollTrigger con GSAP
gsap.registerPlugin(ScrollTrigger);

// 100 cajas para cubrir 100vh exactos (1.2vh con margin-bottom -0.2vh = 1.0vh por caja)
const BOX_COUNT = 100;
const BOX_ARRAY = Array.from({ length: BOX_COUNT }, (_, i) => i);

export const DEMO_PROFILES = [
  {
    label: 'Colaborador',
    email: 'colaborador.prueba@russellbedford.mx',
    title: 'Colaborador Operativo (Prueba)',
  },
  {
    label: 'Supervisor',
    email: 'supervisor.prueba@russellbedford.mx',
    title: 'Supervisor Líder (Prueba)',
  },
  {
    label: 'Gerente',
    email: 'gerente.prueba@russellbedford.mx',
    title: 'Gerente de Área (Prueba)',
  },
  {
    label: 'Socio',
    email: 'socio.prueba@russellbedford.mx',
    title: 'Socio / Jefatura (Prueba)',
  },
  {
    label: 'RH',
    email: 'rh.prueba@russellbedford.mx',
    title: 'Recursos Humanos (Prueba)',
  },
  {
    label: 'TI Root',
    email: 'ti.root@russellbedford.mx',
    title: 'Administrador TI (Prueba)',
  },
];

interface AuthPageProps {
  initialForgotPasswordOpen?: boolean;
}

export function AuthPage({ initialForgotPasswordOpen = false }: AuthPageProps = {}) {
  const { login, addToast, isAuthenticated, user } = useCheckinStore();
  const navigate = useNavigate();

  // Si ya tiene sesión activa con perfil completo, redirigir automáticamente a su dashboard
  const isProfileComplete = Boolean(user?.isProfileComplete || (user?.name && user?.role));
  useEffect(() => {
    if (isAuthenticated && isProfileComplete) {
      navigate('/', { replace: true });
    }
  }, [isAuthenticated, isProfileComplete, navigate]);

  
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [showDemoProfiles, setShowDemoProfiles] = useState(false);

  // Modal de Recuperar acceso ("¿Olvidaste tu contraseña?")
  const [isForgotModalOpen, setIsForgotModalOpen] = useState(initialForgotPasswordOpen);
  const [resetEmail, setResetEmail] = useState('');
  const [resetErrorMsg, setResetErrorMsg] = useState('');
  const [isSubmittingReset, setIsSubmittingReset] = useState(false);
  const [resetSubmitted, setResetSubmitted] = useState(false);

  const triggerRef = useRef<HTMLDivElement>(null);
  const introRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);

  const firebaseReady = isFirebaseConfigured();

  // Animación de GSAP con ScrollTrigger para la transición de hoja
  useEffect(() => {
    const triggerEl = triggerRef.current;
    if (!triggerEl) return;

    const ctx = gsap.context(() => {
      const tl = gsap.timeline({
        scrollTrigger: {
          trigger: triggerEl,
          scrub: 0.5,
          pin: true,
          start: 'top top',
          end: '+=150%'
        }
      });

      // 1. Transición de las 100 cajas volteándose hacia la derecha
      tl.to('.box', {
        force3D: true,
        duration: 1,
        xPercent: 100,
        ease: 'power1.inOut',
        stagger: { amount: 1 }
      })
      .to('.box', { 
        ease: 'power1.out', 
        duration: 1, 
        rotation: '45deg', 
        stagger: { amount: 1 } 
      }, 0)
      .to('.box', { 
        ease: 'power1.in', 
        duration: 1, 
        rotation: '0deg', 
        stagger: { amount: 1 } 
      }, 1);

      // 2. Desvanecer suavemente el panel de bienvenida de la derecha al scrollear
      if (introRef.current) {
        tl.to(introRef.current, {
          autoAlpha: 0,
          y: -25,
          duration: 0.7,
          ease: 'power1.out'
        }, 0.2);
      }

      // 3. Revelar el formulario de acceso en la mitad izquierda
      if (formRef.current) {
        tl.fromTo(formRef.current,
          { autoAlpha: 0, scale: 0.96, y: 15 },
          { autoAlpha: 1, scale: 1, y: 0, duration: 0.8, ease: 'power2.out' },
          0.35
        );
      }

      // 4. Panel artístico corporativo visible al asentarse las cajas en el lado derecho
      if (backdropRef.current) {
        tl.fromTo(backdropRef.current,
          { autoAlpha: 0 },
          { autoAlpha: 1, duration: 0.8, ease: 'power2.out' },
          1.2
        );
      }
    }, triggerRef);

    return () => {
      ctx.revert();
    };
  }, []);

  // Función para avanzar suavemente al formulario mediante clic
  const handleScrollToForm = () => {
    const scrollTarget = window.innerHeight * 1.5;
    window.scrollTo({
      top: scrollTarget,
      behavior: 'smooth'
    });
  };

  // Función para regresar suavemente a la portada inicial
  const handleScrollToTop = () => {
    window.scrollTo({
      top: 0,
      behavior: 'smooth'
    });
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setIsLoading(true);

    try {
      // 1. Cuentas de prueba preconfiguradas con clave demo ('admin123')
      if (password === 'admin123' && email.toLowerCase().includes('russellbedford.mx')) {
        const success = login(email, password);
        if (success) {
          const lower = email.toLowerCase();
          const roleLabel = lower.includes('ti')
            ? 'TI Root (Nivel Más Alto)'
            : lower.includes('socio')
            ? 'Socio / Jefatura'
            : lower.includes('gerente')
            ? 'Gerente'
            : lower.includes('rh')
            ? 'RH Prueba'
            : lower.includes('supervisor')
            ? 'Supervisor'
            : 'Colaborador';

          // Sincronizar sesión real de Firebase Auth para que request.auth coincida con el rol en Firestore
          if (firebaseReady) {
            const cleanDemoEmail = lower.trim();
            void (async () => {
              try {
                let authRes = await loginWithEmail(cleanDemoEmail, password);
                if (!authRes.success) {
                  const regRes = await registerWithEmail(cleanDemoEmail, password);
                  if (regRes.success) authRes = regRes;
                }
                if (authRes.success && authRes.user) {
                  await processLoginAccess(authRes.user);
                }
              } catch {
                // ignore background sync
              }
            })();
          }

          addToast(`Bienvenido: ${roleLabel}`, 'success');
          navigate('/');
          return;
        }
      }

      // 2. Si hay Firebase configurado, validar siguiendo el orden estricto (Paso 1: users -> Paso 2: invitations)
      if (firebaseReady) {
        const res = await loginWithEmail(email, password);
        if (res.success && res.user) {
          const access = await processLoginAccess(res.user);

          // Si el usuario ya existe y está activo en users -> Acceso Inmediato
          if (access.allowed) {
            addToast(access.message || '¡Bienvenido! Sesión iniciada con éxito.', 'success');
            navigate('/');
            return;
          }

          // Si NO existe en users pero tiene invitación válida pendiente -> Redirigir a activación
          if (access.action === 'redirect_activate') {
            addToast(access.message || 'Invitación corporativa validada.', 'info');
            navigate(
              `/activar-cuenta?token=${encodeURIComponent(access.invitation.token)}&email=${encodeURIComponent(res.user.email || email)}`
            );
            return;
          }

          // Bloqueado (cuenta inactiva o sin invitación en lista blanca)
          await logoutFirebase();
          setErrorMsg(access.message);
          return;
        } else {
          // Fallback a demo local si no hubo éxito en Firebase
          const localSuccess = login(email, password);
          if (localSuccess) {
            navigate('/');
            return;
          }
          setErrorMsg(res.error || 'Credenciales inválidas.');
          return;
        }
      } else {
        // 3. Fallback general sin Firebase
        const success = login(email, password);
        if (success) {
          navigate('/');
        } else {
          setErrorMsg('Contraseña o correo demo incorrecto. (Usa admin123)');
        }
      }
    } catch (err: unknown) {
      const error = err as { message?: string };
      setErrorMsg(error.message || 'Error al iniciar sesión.');
    } finally {
      setIsLoading(false);
    }
  };

  /**
   * Autenticación Directa para Perfiles de Prueba Oficiales
   * Autentica de forma instantánea en el cliente y sincroniza transparentemente en segundo plano
   */
  const handleQuickDemoLogin = (demoEmail: string, roleLabel: string) => {
    setErrorMsg('');
    setEmail(demoEmail);
    setPassword('admin123');

    // 1. Acceso ultra-rápido instantáneo (0ms de espera)
    const localSuccess = login(demoEmail, 'admin123');
    if (localSuccess) {
      addToast(`Bienvenido: ${roleLabel}`, 'success');
      navigate('/');
    } else {
      setErrorMsg('Error al conectar con la cuenta demo.');
      return;
    }

    // 2. Sincronización en segundo plano con Firebase (no bloqueante)
    if (firebaseReady) {
      setTimeout(async () => {
        try {
          let authRes = await loginWithEmail(demoEmail, 'admin123');
          if (!authRes.success) {
            const errStr = String(authRes.error || '').toLowerCase();
            if (
              errStr.includes('no existe') ||
              errStr.includes('user-not-found') ||
              errStr.includes('invalid-credential') ||
              errStr.includes('incorrectos')
            ) {
              const regRes = await registerWithEmail(demoEmail, 'admin123');
              if (regRes.success) {
                authRes = regRes;
              }
            }
          }
          if (authRes.success && authRes.user) {
            await processLoginAccess(authRes.user);
          }
        } catch (bgErr) {
          console.debug('[AuthPage] Sincronización background de cuenta demo omitida:', bgErr);
        }
      }, 0);
    }
  };

  const handleGoogleSignIn = async () => {
    setErrorMsg('');
    setIsGoogleLoading(true);

    try {
      if (firebaseReady) {
        const res = await loginWithGoogle();
        if (res.success && res.user) {
          // Validación en Orden Estricto:
          // 1. users (Acceso inmediato si existe y está activo; vincula UID y photoURL)
          // 2. invitations (Redirige a activación solo si no existe en users)
          const access = await processLoginAccess(res.user);

          if (access.allowed) {
            addToast(access.message || `¡Bienvenido! Conectado con ${res.user.email}`, 'success');
            navigate('/');
            return;
          }

          if (access.action === 'redirect_activate') {
            addToast(access.message || 'Invitación corporativa validada.', 'info');
            navigate(
              `/activar-cuenta?token=${encodeURIComponent(access.invitation.token)}&email=${encodeURIComponent(res.user.email || '')}`
            );
            return;
          }

          // Bloqueado (cuenta inactiva o sin invitación en lista blanca)
          await logoutFirebase();
          setErrorMsg(access.message);
          return;
        } else {
          setErrorMsg(res.error || 'No se pudo iniciar con Google.');
        }
      } else {
        setErrorMsg(
          'Para habilitar Google Sign-In con cuentas reales, agrega tus credenciales de Firebase en el archivo .env (ver .env.example).'
        );
      }
    } catch (err: unknown) {
      const error = err as { message?: string };
      setErrorMsg(error.message || 'Error al conectar con Google.');
    } finally {
      setIsGoogleLoading(false);
    }
  };

  return (
    <div className="auth-page-root">
      {/* Contenedor fijado durante el scroll */}
      <section className="trigger" ref={triggerRef}>

        {/* 1. MITAD IZQUIERDA: FORMULARIO DE ACCESO (REVELADO AL PASAR LA HOJA) */}
        <div className="auth-login-panel">
          <div className="auth-login-card" ref={formRef}>
            <div className="flex items-center justify-between mb-2">
              <div className="inline-flex items-center space-x-2 text-xs font-bold text-[#0D5C75]">
                <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
                  <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/>
                </svg>
                <span>RUSSELL BEDFORD</span>
              </div>
              <button
                type="button"
                onClick={handleScrollToTop}
                title="Volver a la portada"
                className="text-[11px] font-semibold text-slate-400 hover:text-[#0D5C75] inline-flex items-center space-x-1 cursor-pointer transition-colors"
              >
                <ChevronUp className="w-3.5 h-3.5" />
                <span>Volver</span>
              </button>
            </div>

            <div className="auth-card-header">
              <h1 className="auth-card-title">¡Bienvenido!</h1>
              <p className="auth-card-subtitle">Inicia sesión con tu cuenta para acceder a la plataforma.</p>
            </div>

            {errorMsg && (
              <div className="mb-4 py-2 border-b border-slate-300 text-[#0F172A] text-xs font-semibold">
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Botón de Inicio con Google */}
            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={isGoogleLoading}
              className="w-full mb-4 py-2.5 px-4 bg-white hover:bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold text-slate-700 flex items-center justify-center space-x-2.5 shadow-2xs transition-all active:scale-95 cursor-pointer disabled:opacity-60"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24">
                <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/>
                <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/>
              </svg>
              <span>{isGoogleLoading ? 'Conectando con Google...' : 'Continuar con Google'}</span>
            </button>

            <div className="relative flex py-2 items-center mb-4">
              <div className="flex-grow border-t border-slate-200"></div>
              <span className="flex-shrink mx-3 text-[10px] font-bold text-slate-400 uppercase tracking-wider">o con correo</span>
              <div className="flex-grow border-t border-slate-200"></div>
            </div>

            <form onSubmit={handleLogin}>
              <div className="auth-input-group">
                <label htmlFor="email" className="auth-input-label">Correo Electrónico</label>
                <input 
                  type="email" 
                  name="email" 
                  id="email" 
                  placeholder="ejemplo@russellbedford.mx"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="auth-input-field"
                  required
                />
              </div>

              <div className="auth-input-group">
                <label htmlFor="password" className="auth-input-label">Contraseña</label>
                <input 
                  type="password" 
                  name="password" 
                  id="password" 
                  placeholder="Tu contraseña"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="auth-input-field"
                  required
                />
              </div>

              {/* Accesos Rápidos de Prueba de los 6 Niveles RBAC (Ocultos por defecto con botón sutil) */}
              <div className="mb-4 pt-1 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowDemoProfiles(!showDemoProfiles)}
                  className="inline-flex items-center space-x-1.5 text-[11px] font-semibold text-slate-400 hover:text-[#0D5C75] transition-colors cursor-pointer select-none py-1"
                >
                  <span>{showDemoProfiles ? '▾ Ocultar perfiles de prueba' : '▸ Perfiles de Prueba (Acceso directo)'}</span>
                </button>

                {showDemoProfiles && (
                  <div className="mt-2 space-y-2 animate-fade-in">
                    <span className="font-medium text-slate-500 text-[10px] block">
                      Cuentas Demo • Haz clic para acceder directamente:
                    </span>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {DEMO_PROFILES.map((p) => (
                        <button
                          key={p.email}
                          type="button"
                          disabled={isLoading}
                          onClick={() => handleQuickDemoLogin(p.email, p.label)}
                          className="text-xs font-semibold py-2 px-3 rounded-lg border border-blue-200 bg-blue-50/60 text-blue-900 hover:bg-blue-700 hover:text-white hover:border-blue-700 transition-colors text-center cursor-pointer disabled:opacity-50"
                          title={`${p.title} (${p.email})`}
                        >
                          <span>{p.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between mb-4">
                <button
                  type="button"
                  onClick={() => {
                    setResetEmail(email.trim().toLowerCase());
                    setResetErrorMsg('');
                    setResetSubmitted(false);
                    setIsForgotModalOpen(true);
                  }}
                  className="text-xs text-[#1E40AF] hover:underline font-medium cursor-pointer"
                >
                  ¿Olvidaste tu contraseña?
                </button>
                <button type="submit" className="auth-submit-btn !w-auto !py-2 !px-5" disabled={isLoading}>
                  {isLoading ? 'Iniciando...' : 'Iniciar Sesión'}
                </button>
              </div>
            </form>

            <div className="mt-2 pt-3 border-t border-slate-100 flex items-center justify-center text-slate-400 text-[10px] uppercase tracking-widest font-heading">
              <span>Acceso no público</span>
            </div>
          </div>
        </div>

        {/* 2. MITAD DERECHA INICIAL: TEXTO "RUSSELL BEDFORD - DESLICE PARA CONTINUAR" */}
        <div 
          className="auth-intro-panel" 
          ref={introRef}
          onClick={handleScrollToForm}
          role="button"
          tabIndex={0}
          title="Haz clic o desliza hacia abajo para continuar"
        >
          <div className="auth-intro-content">
            <div className="auth-brand-badge">
              <span>Plataforma Corporativa</span>
            </div>

            {/* Palomita Azul Limpia (Sin recuadro ni círculo contenedor) */}
            <div className="mb-3">
              <svg className="w-14 h-14" viewBox="0 0 64 64" fill="none">
                <defs>
                  <linearGradient id="checkmarkGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#00E5FF" />
                    <stop offset="50%" stopColor="#0D5C75" />
                    <stop offset="100%" stopColor="#002538" />
                  </linearGradient>
                </defs>
                <path 
                  d="M14 33L26 45L50 19" 
                  stroke="url(#checkmarkGrad)" 
                  strokeWidth="6.5" 
                  strokeLinecap="round" 
                  strokeLinejoin="round" 
                />
              </svg>
            </div>

            <h1 className="auth-intro-title">
              Russell<br />Bedford
            </h1>

            <div className="auth-intro-action">
              <span>Deslice para continuar</span>
              <ArrowDown className="w-5 h-5 auth-scroll-arrow text-[#0D5C75]" />
            </div>

            <p className="auth-intro-desc">
              Control integral de asistencia, gestión inteligente de tareas y registro biométrico seguro.
            </p>

            <div className="auth-scroll-prompt">
              <div className="auth-mouse-pill">
                <div className="auth-mouse-wheel"></div>
              </div>
            </div>
          </div>
        </div>

        {/* 3. CAPA DE 100 CAJAS (HOJA QUE SE VOLTEA CON SCROLLTRIGGER) */}
        <div className="auth-boxes-layer" aria-hidden="true">
          {BOX_ARRAY.map((i) => (
            <div key={i} className="box" />
          ))}
        </div>

        {/* 4. MITAD DERECHA POSTERIOR: ARTE CORPORATIVO REVELADO AL VOLTEAR LA HOJA */}
        <div className="auth-right-backdrop" ref={backdropRef}>
          <div className="auth-backdrop-decoration"></div>
          <div className="auth-backdrop-brand">
            <svg className="w-14 h-14 mx-auto mb-4" viewBox="0 0 64 64" fill="none">
              <path 
                d="M14 33L26 45L50 19" 
                stroke="#00E5FF" 
                strokeWidth="6" 
                strokeLinecap="round" 
                strokeLinejoin="round" 
              />
            </svg>
            <h2 className="auth-backdrop-title">Russell Bedford</h2>
            <p className="auth-backdrop-tagline">
              Sistema corporativo de control de tiempo, presencia y productividad.
            </p>
          </div>
        </div>

      </section>

      {/* Modal minimalista Studio Board: Recuperar acceso ("¿Olvidaste tu contraseña?") */}
      {isForgotModalOpen && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-950/60 backdrop-blur-[1px] p-4 font-sans antialiased animate-fade-in">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full overflow-hidden flex flex-col">
            <div className="h-[3px] w-full bg-gradient-to-r from-blue-500 to-indigo-400" />

            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-[15px] font-semibold text-slate-800">
                  Recuperar acceso
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Ingresa tu correo corporativo asignado para enviar una solicitud de restablecimiento al área de TI.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsForgotModalOpen(false)}
                aria-label="Cerrar"
                className="w-8 h-8 rounded-full hover:bg-slate-100 text-slate-400 hover:text-slate-600 inline-flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {resetSubmitted ? (
              <div className="p-6 space-y-5">
                <div className="bg-emerald-50/70 rounded-xl p-4 flex items-start gap-3 text-emerald-900">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                  <p className="text-xs leading-relaxed font-medium">
                    Si el correo está registrado, se ha enviado la solicitud al área de TI para restablecer tu contraseña.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setIsForgotModalOpen(false);
                    setResetSubmitted(false);
                  }}
                  className="w-full py-2.5 px-4 bg-blue-500 hover:bg-blue-600 text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer"
                >
                  Volver al inicio de sesión
                </button>
              </div>
            ) : (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setResetErrorMsg('');
                  setIsSubmittingReset(true);
                  try {
                    const res = await crearSolicitudRestablecimiento(resetEmail);
                    if (!res.success) {
                      setResetErrorMsg(res.error || 'Ingresa un correo electrónico válido.');
                      return;
                    }
                    setResetSubmitted(true);
                  } finally {
                    setIsSubmittingReset(false);
                  }
                }}
                className="p-6 space-y-4"
              >
                {resetErrorMsg && (
                  <div className="bg-rose-50 text-rose-700 border border-rose-200/80 rounded-lg px-3.5 py-2 text-xs font-medium">
                    {resetErrorMsg}
                  </div>
                )}

                <div>
                  <label
                    htmlFor="reset-email-input"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Correo corporativo *
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                    <input
                      id="reset-email-input"
                      type="email"
                      required
                      autoFocus
                      value={resetEmail}
                      onChange={(e) => setResetEmail(e.target.value)}
                      placeholder="usuario@empresa.com"
                      className="w-full h-9.5 pl-9 pr-3 bg-slate-50/80 border border-slate-200/80 focus:bg-white focus:border-blue-400 focus:outline-none rounded-lg text-xs text-slate-800 placeholder-slate-400"
                    />
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row-reverse items-stretch sm:items-center gap-2 pt-2">
                  <button
                    type="submit"
                    disabled={isSubmittingReset}
                    className="bg-blue-500 hover:bg-blue-600 disabled:opacity-50 text-white rounded-lg text-xs font-semibold px-4 py-2 inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    {isSubmittingReset ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        <span>Enviando...</span>
                      </>
                    ) : (
                      <span>Enviar solicitud a TI</span>
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={isSubmittingReset}
                    onClick={() => setIsForgotModalOpen(false)}
                    className="px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                  >
                    Volver al inicio de sesión
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
