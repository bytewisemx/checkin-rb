import { useState, useEffect, useRef } from 'react';
import {
  X,
  ShieldCheck,
  RefreshCw,
  CameraOff,
  AlertCircle,
  Check,
} from 'lucide-react';
import {
  loadFaceApiModels,
  detectSingleFaceDescriptor,
  DEFAULT_BIOMETRIC_THRESHOLD,
} from '../../services/facialBiometrics';
import { useCheckinStore } from '../../store/useCheckinStore';

interface FacialEnrollmentModalProps {
  isOpen: boolean;
  onClose: () => void;
  onEnrollmentComplete: (descriptor?: number[]) => void;
  onSkip?: () => void;
  mode?: 'initial' | 'recalibrate';
  endpointTarget?: 'me' | string;
}

export function FacialEnrollmentModal({
  isOpen,
  onClose,
  onEnrollmentComplete,
  onSkip,
  mode = 'initial',
  endpointTarget = 'me',
}: FacialEnrollmentModalProps) {
  const { enrollBiometrics, addToast } = useCheckinStore();

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [isLoadingModels, setIsLoadingModels] = useState(true);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [faceDetected, setFaceDetected] = useState(false);
  const [detectionQuality, setDetectionQuality] = useState(0);
  const [isProcessing, setIsProcessing] = useState(false);

  // Iniciar cámara física y modelos
  useEffect(() => {
    if (!isOpen) return;

    let intervalId: ReturnType<typeof setInterval> | null = null;
    setIsLoadingModels(true);
    setCameraActive(false);
    setCameraError(null);
    setFaceDetected(false);
    setDetectionQuality(0);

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
        }

        intervalId = setInterval(async () => {
          if (!videoRef.current || videoRef.current.paused || videoRef.current.ended) return;
          try {
            const res = await detectSingleFaceDescriptor(videoRef.current);
            if (res) {
              setFaceDetected(true);
              const quality = Math.min(100, Math.round(res.detection.score * 100));
              setDetectionQuality(quality);
            } else {
              setFaceDetected(false);
              setDetectionQuality(0);
            }
          } catch {
            setFaceDetected(false);
            setDetectionQuality(0);
          }
        }, 200);
      } catch (err) {
        console.error('Error al acceder a la cámara:', err);
        setCameraActive(false);
        setCameraError(
          'No se detectó cámara activa o se denegó el permiso para capturar tu rostro.'
        );
      }
    }

    init();

    return () => {
      if (intervalId) clearInterval(intervalId);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
    };
  }, [isOpen]);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
  };

  const handleCaptureAndEnroll = async () => {
    if (!videoRef.current || isProcessing) return;

    setIsProcessing(true);
    try {
      const result = await detectSingleFaceDescriptor(videoRef.current);

      if (!result) {
        addToast(
          'No se detectó un rostro visible. Centra tu rostro frente a la cámara e inténtalo de nuevo.',
          'error'
        );
        setIsProcessing(false);
        return;
      }

      const descriptorArray = Array.from(result.descriptor).map((v) =>
        Number(v.toFixed(6))
      );

      await enrollBiometrics(descriptorArray, endpointTarget, DEFAULT_BIOMETRIC_THRESHOLD);
      stopCamera();
      onEnrollmentComplete(descriptorArray);
    } catch (err) {
      console.error('Error al registrar vector facial:', err);
      addToast('Ocurrió un error al guardar el registro facial.', 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSkip = () => {
    stopCamera();
    if (onSkip) {
      onSkip();
    } else {
      onClose();
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[150] flex items-center justify-center bg-slate-950/60 backdrop-blur-[1px] p-4 animate-fade-in font-sans antialiased">
      <div className="bg-white dark:bg-[#121826] rounded-2xl shadow-2xl w-full max-w-md overflow-hidden flex flex-col max-h-[94vh]">
        {/* Acento superior de 3px */}
        <div className="h-[3px] w-full bg-gradient-to-r from-blue-500 to-indigo-400" />

        {/* Cabecera limpia estilo Studio Board */}
        <div className="px-6 py-4 bg-white dark:bg-[#121826] border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-base font-semibold text-slate-800 dark:text-slate-100">
            {mode === 'recalibrate' ? 'Actualizar registro facial' : 'Registro facial'}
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

        {/* Contenido Visual */}
        <div className="p-5 overflow-y-auto flex flex-col items-center space-y-3.5">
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
                  className="w-full h-full object-cover scale-x-[-1]"
                />

                {/* Óvalo Guía Facial */}
                <div
                  className={`absolute inset-0 flex items-center justify-center pointer-events-none transition-all duration-300 ${
                    faceDetected ? 'opacity-95' : 'opacity-65'
                  }`}
                >
                  <div
                    className={`w-44 h-56 rounded-[50%] border-2 transition-all duration-300 flex flex-col items-center justify-center ${
                      faceDetected
                        ? 'border-emerald-400 bg-emerald-500/10'
                        : 'border-white/75 border-dashed'
                    }`}
                  >
                    {faceDetected && (
                      <span className="text-[11px] font-semibold text-emerald-300 bg-slate-950/75 px-2.5 py-0.5 rounded-full tabular-nums">
                        Rostro visible · {detectionQuality}%
                      </span>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Alerta amarilla compacta sin bordes fuertes */}
          {!cameraError && cameraActive && !faceDetected && (
            <div className="w-full flex items-center gap-2 bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 text-xs rounded-lg px-3.5 py-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-amber-500" />
              <span>Colócate de frente para capturar tu rostro.</span>
            </div>
          )}

          {/* Aviso de privacidad en una sola línea limpia */}
          <div className="w-full flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-900/50 rounded-lg px-3.5 py-2.5">
            <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
            <span>No se almacenan fotos; solo un vector numérico seguro.</span>
          </div>
        </div>

        {/* Pie fijo limpio */}
        <div className="px-6 py-3.5 bg-white dark:bg-[#121826] border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          {onSkip ? (
            <button
              type="button"
              onClick={handleSkip}
              className="text-[11px] font-medium text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 underline-offset-2 hover:underline transition-colors cursor-pointer"
            >
              Omitir
            </button>
          ) : (
            <span />
          )}

          <div className="flex items-center gap-2">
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

            <button
              type="button"
              disabled={!faceDetected || isProcessing || Boolean(cameraError)}
              onClick={handleCaptureAndEnroll}
              className="inline-flex items-center gap-1.5 bg-blue-500 hover:bg-blue-600 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-semibold rounded-lg px-4 py-2 transition-colors cursor-pointer"
            >
              {isProcessing ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>Guardando...</span>
                </>
              ) : (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>Guardar y continuar</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
