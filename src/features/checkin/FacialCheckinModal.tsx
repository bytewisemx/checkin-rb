import { useState, useEffect, useRef } from 'react';
import {
  X,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  CameraOff,
} from 'lucide-react';
import {
  loadFaceApiModels,
  detectSingleFaceDescriptor,
  compareFaceDescriptors,
  DEFAULT_BIOMETRIC_THRESHOLD,
} from '../../services/facialBiometrics';
import { useCheckinStore } from '../../store/useCheckinStore';

interface FacialCheckinModalProps {
  isOpen: boolean;
  onClose: () => void;
  onVerificationSuccess: (matchScore: number, distance: number) => void;
  onOpenReEnrollment: () => void;
  onBypassContingency: () => void;
}

export function FacialCheckinModal({
  isOpen,
  onClose,
  onVerificationSuccess,
  onOpenReEnrollment,
  onBypassContingency,
}: FacialCheckinModalProps) {
  const { user } = useCheckinStore();
  const configuredThreshold = user?.biometricThreshold || DEFAULT_BIOMETRIC_THRESHOLD;

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [isLoadingModels, setIsLoadingModels] = useState(true);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [faceDetected, setFaceDetected] = useState(false);
  const [matchScore, setMatchScore] = useState<number>(0);
  const [verificationSuccess, setVerificationSuccess] = useState(false);
  const [statusMessage, setStatusMessage] = useState('Iniciando cámara...');

  const intervalIdRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const autoAcceptTriggeredRef = useRef(false);

  const stopCamera = () => {
    if (intervalIdRef.current) {
      clearInterval(intervalIdRef.current);
      intervalIdRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  const playSuccessChime = () => {
    try {
      const AudioContextClass =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const audioCtx = new AudioContextClass();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, audioCtx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(880, audioCtx.currentTime + 0.15);
      gain.gain.setValueAtTime(0.12, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.35);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.35);
    } catch {
      // Ignorar si el navegador bloquea audio
    }
  };

  const completeVerification = (score: number, distanceVal: number) => {
    if (autoAcceptTriggeredRef.current) return;
    autoAcceptTriggeredRef.current = true;

    stopCamera();
    setVerificationSuccess(true);
    setStatusMessage(`Identidad verificada (${score}%). Iniciando jornada...`);
    playSuccessChime();

    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate([40, 30, 60]);
      } catch {
        // Ignorar
      }
    }

    setTimeout(() => {
      onVerificationSuccess(score, distanceVal);
    }, 250);
  };

  useEffect(() => {
    if (!isOpen) return;

    autoAcceptTriggeredRef.current = false;
    setVerificationSuccess(false);
    setFaceDetected(false);
    setCameraActive(false);
    setCameraError(null);
    setMatchScore(0);
    setIsLoadingModels(true);
    setStatusMessage('Preparando cámara...');

    async function init() {
      const modelsOk = await loadFaceApiModels();
      setIsLoadingModels(false);
      if (!modelsOk) {
        setCameraError('No se pudo inicializar el detector facial.');
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            width: { ideal: 640 },
            height: { ideal: 480 },
            facingMode: 'user',
          },
          audio: false,
        });

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
          setCameraActive(true);
          setStatusMessage('Mírate de frente para verificar tu entrada.');
        }
      } catch (err) {
        console.error('Error al acceder a la cámara:', err);
        setCameraActive(false);
        setCameraError(
          'No se detectó cámara web activa o se denegaron los permisos.'
        );
        setStatusMessage('Cámara no disponible.');
        return;
      }

      const enrolledVector =
        (user as any)?.descriptorFacial ||
        user?.biometrics?.faceDescriptor ||
        user?.faceDescriptor ||
        [];

      if (!enrolledVector || enrolledVector.length === 0) {
        setStatusMessage('No tienes un registro facial previo. Actualiza tu rostro abajo.');
      }

      intervalIdRef.current = setInterval(async () => {
        if (autoAcceptTriggeredRef.current) return;
        if (!videoRef.current || videoRef.current.paused || videoRef.current.ended) return;

        try {
          const liveResult = await detectSingleFaceDescriptor(videoRef.current);

          if (!liveResult) {
            setFaceDetected(false);
            setMatchScore(0);
            setStatusMessage('Centra tu rostro frente a la cámara.');
            return;
          }

          setFaceDetected(true);

          if (enrolledVector.length > 0) {
            const comp = compareFaceDescriptors(
              liveResult.descriptor,
              enrolledVector,
              configuredThreshold
            );

            setMatchScore(comp.similarity);

            if (comp.similarity >= 70 || comp.isMatch) {
              completeVerification(comp.similarity, comp.distance);
              return;
            } else {
              setStatusMessage(`Coincidencia ${comp.similarity}%. Mírate de frente.`);
            }
          } else {
            setMatchScore(0);
          }
        } catch (err) {
          console.error('Error al verificar rostro:', err);
        }
      }, 180);
    }

    init();

    return () => {
      stopCamera();
    };
  }, [isOpen, user, configuredThreshold]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[150] flex items-center justify-center bg-slate-950/60 backdrop-blur-[1px] p-4 animate-fade-in font-sans antialiased">
      <div className="bg-white dark:bg-[#121826] rounded-2xl shadow-2xl w-full max-w-md overflow-hidden flex flex-col">
        {/* Acento superior de 3px */}
        <div className="h-[3px] w-full bg-gradient-to-r from-blue-500 to-indigo-400" />

        {/* Cabecera limpia */}
        <div className="px-6 py-4 bg-white dark:bg-[#121826] border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-base font-semibold text-slate-800 dark:text-slate-100">
            Verificación facial
          </h3>

          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="w-8 h-8 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 inline-flex items-center justify-center transition-colors cursor-pointer"
            title="Cerrar"
            aria-label="Cerrar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Visor de Video en Vivo */}
        <div className="p-5 flex flex-col items-center space-y-3.5">
          <div className="relative w-full aspect-4/3 bg-slate-900 rounded-xl overflow-hidden border border-slate-200/80 dark:border-slate-700 flex items-center justify-center">
            {cameraError ? (
              <div className="p-6 text-center text-slate-300 space-y-2.5">
                <CameraOff className="w-9 h-9 mx-auto text-slate-400" />
                <p className="text-xs font-medium">{cameraError}</p>
              </div>
            ) : isLoadingModels ? (
              <div className="flex flex-col items-center text-slate-300 space-y-2.5">
                <RefreshCw className="w-7 h-7 animate-spin text-blue-400" />
                <span className="text-xs font-medium">Preparando cámara...</span>
              </div>
            ) : (
              <>
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className={`w-full h-full object-cover scale-x-[-1] transition-opacity duration-300 ${
                    verificationSuccess ? 'opacity-90' : 'opacity-100'
                  }`}
                />

                {/* Marco Ovalado */}
                <div
                  className={`absolute inset-0 flex items-center justify-center pointer-events-none transition-all duration-300 ${
                    verificationSuccess ? 'bg-emerald-500/20' : ''
                  }`}
                >
                  <div
                    className={`w-44 h-56 rounded-[50%] border-2 transition-all duration-300 flex flex-col items-center justify-center ${
                      verificationSuccess
                        ? 'border-emerald-400 scale-105'
                        : faceDetected && matchScore >= 70
                          ? 'border-emerald-400'
                          : faceDetected
                            ? 'border-blue-400'
                            : 'border-white/70 border-dashed'
                    }`}
                  >
                    {verificationSuccess && (
                      <div className="bg-slate-950/80 text-emerald-300 px-3 py-1 rounded-full flex items-center gap-1.5 text-xs font-semibold tabular-nums">
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Verificado · {matchScore}%</span>
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Barra de Progreso y Estado */}
          <div className="w-full space-y-2">
            <div className="flex items-center justify-between text-xs gap-2">
              <span className="font-medium text-slate-600 dark:text-slate-300 truncate">
                {statusMessage}
              </span>
              <span
                className={`text-xs font-semibold tabular-nums shrink-0 ${
                  matchScore >= 70 && faceDetected
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-blue-600 dark:text-blue-400'
                }`}
              >
                {faceDetected ? `${matchScore}%` : '0%'}
              </span>
            </div>

            <div className="w-full bg-slate-100 dark:bg-slate-800 h-1.5 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-200 ${
                  matchScore >= 70 && faceDetected ? 'bg-emerald-500' : 'bg-blue-500'
                }`}
                style={{
                  width: `${faceDetected ? Math.min(100, Math.max(matchScore, 5)) : 0}%`,
                }}
              />
            </div>
          </div>

          {/* Alerta amarilla compacta sin bordes fuertes */}
          {!cameraError && cameraActive && !faceDetected && (
            <div className="w-full flex items-center gap-2 bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 text-xs rounded-lg px-3.5 py-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-amber-500" />
              <span>Colócate de frente para verificar tu rostro.</span>
            </div>
          )}

          {/* Privacidad en una línea limpia */}
          <div className="w-full flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-900/50 rounded-lg px-3.5 py-2.5">
            <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
            <span>No se almacenan fotos; solo un vector numérico seguro.</span>
          </div>
        </div>

        {/* Pie fijo limpio con botón discreto Omitir */}
        <div className="px-6 py-3.5 bg-white dark:bg-[#121826] border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                stopCamera();
                onBypassContingency();
              }}
              className="text-[11px] font-medium text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 underline-offset-2 hover:underline transition-colors cursor-pointer"
            >
              Omitir
            </button>
            <button
              type="button"
              onClick={() => {
                stopCamera();
                onOpenReEnrollment();
              }}
              className="text-[11px] font-medium text-blue-600 hover:underline transition-colors cursor-pointer"
            >
              Actualizar rostro
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="px-3.5 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
          >
            Cancelar
          </button>
        </div>
      </div>
    </div>
  );
}
