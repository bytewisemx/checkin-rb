import { useState, useEffect, useMemo, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { X } from 'lucide-react';
import type { RHAttendanceRecord } from '../../services/rbac';
import { formatHoursToSexagesimal } from '../../utils/timeFormat';

export interface UserAttendanceDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  collaboratorEmail: string | null;
  allRecords: RHAttendanceRecord[];
  initialRecordId?: string | null;
}

type DrawerPeriodFilter = 'week' | 'fortnight' | 'month' | 'all';

const MONTHS_ES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

function formatReadableDateEs(isoString?: string | null): string {
  if (!isoString) return '—';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return isoString;
  const day = String(d.getDate()).padStart(2, '0');
  const month = MONTHS_ES[d.getMonth()] || '';
  const year = d.getFullYear();
  return `${day} ${month} ${year}`;
}

function formatTimeHHMM(isoString?: string | null): string {
  if (!isoString) return 'En turno';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return isoString;
  const hours = String(d.getHours()).padStart(2, '0');
  const minutes = String(d.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

function getInitials(name: string): string {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'C';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function formatCoordinateString(lat: number, lng: number): string {
  const latDir = lat >= 0 ? 'N' : 'S';
  const lngDir = lng >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(4)}° ${latDir}, -${Math.abs(lng).toFixed(4)}° ${lngDir}`;
}

export function UserAttendanceDrawer({
  isOpen,
  onClose,
  collaboratorEmail,
  allRecords,
  initialRecordId,
}: UserAttendanceDrawerProps) {
  const [periodFilter, setPeriodFilter] = useState<DrawerPeriodFilter>('month');
  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(initialRecordId || null);
  const [pinType, setPinType] = useState<'checkIn' | 'checkOut'>('checkIn');

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const circleRef = useRef<L.Circle | null>(null);

  // Filtrar todas las checadas de este colaborador ordenadas de más reciente a más antigua
  const userRecords = useMemo(() => {
    if (!collaboratorEmail) return [];
    return allRecords
      .filter((r) => r.userEmail.toLowerCase() === collaboratorEmail.toLowerCase())
      .sort(
        (a, b) => new Date(b.checkIn.timestamp).getTime() - new Date(a.checkIn.timestamp).getTime()
      );
  }, [allRecords, collaboratorEmail]);

  // Aplicar filtro de periodo (semana actual, quincena, mes o todo)
  const filteredUserRecords = useMemo(() => {
    if (periodFilter === 'all') return userRecords;
    const referenceMs =
      userRecords.length > 0
        ? new Date(userRecords[0].checkIn.timestamp).getTime()
        : Date.now();

    const daysMap: Record<Exclude<DrawerPeriodFilter, 'all'>, number> = {
      week: 7,
      fortnight: 15,
      month: 31,
    };
    const cutoffMs = referenceMs - daysMap[periodFilter] * 24 * 60 * 60 * 1000;

    return userRecords.filter((r) => new Date(r.checkIn.timestamp).getTime() >= cutoffMs);
  }, [userRecords, periodFilter]);

  // Sincronizar el registro activo cuando se abre el drawer o cambia de colaborador
  useEffect(() => {
    if (initialRecordId && userRecords.some((r) => r.id === initialRecordId)) {
      setSelectedRecordId(initialRecordId);
    } else if (userRecords.length > 0) {
      setSelectedRecordId(userRecords[0].id);
    } else {
      setSelectedRecordId(null);
    }
    setPinType('checkIn');
  }, [initialRecordId, collaboratorEmail, userRecords]);

  const activeRecord = useMemo(() => {
    if (!userRecords.length) return null;
    return userRecords.find((r) => r.id === selectedRecordId) || userRecords[0];
  }, [userRecords, selectedRecordId]);

  const activePinData = useMemo(() => {
    if (!activeRecord) {
      return {
        latitude: null as number | null,
        longitude: null as number | null,
        label: 'Sin registros de asistencia',
        timestamp: null as string | null,
      };
    }
    if (pinType === 'checkOut' && activeRecord.checkOut) {
      const lat = activeRecord.checkOut.location.latitude;
      const lng = activeRecord.checkOut.location.longitude;
      const valid = typeof lat === 'number' && typeof lng === 'number' && (lat !== 0 || lng !== 0);
      return {
        latitude: valid ? lat : null,
        longitude: valid ? lng : null,
        label: activeRecord.checkOut.location.label,
        timestamp: activeRecord.checkOut.timestamp,
      };
    }
    const lat = activeRecord.checkIn.location.latitude;
    const lng = activeRecord.checkIn.location.longitude;
    const valid = typeof lat === 'number' && typeof lng === 'number' && (lat !== 0 || lng !== 0);
    return {
      latitude: valid ? lat : null,
      longitude: valid ? lng : null,
      label: activeRecord.checkIn.location.label,
      timestamp: activeRecord.checkIn.timestamp,
    };
  }, [activeRecord, pinType]);

  const hasValidCoordinates =
    activePinData.latitude !== null && activePinData.longitude !== null;

  // Inicializar y actualizar el mapa Leaflet SOLO cuando existe una coordenada real (lat, lng)
  useEffect(() => {
    if (!isOpen || !mapContainerRef.current || !hasValidCoordinates) {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
        markerRef.current = null;
        circleRef.current = null;
      }
      return;
    }

    const latitude = activePinData.latitude as number;
    const longitude = activePinData.longitude as number;
    const label = activePinData.label;

    const customPinIcon = L.divIcon({
      className: 'custom-corporate-map-pin',
      html: `
        <div style="position: relative; width: 24px; height: 24px; display: flex; align-items: center; justify-content: center;">
          <span style="position: absolute; width: 22px; height: 22px; border-radius: 9999px; background: rgba(56, 189, 248, 0.25); border: 1px solid rgba(56, 189, 248, 0.6);"></span>
          <span style="position: relative; width: 10px; height: 10px; border-radius: 9999px; background: #38BDF8; border: 2px solid #090E17; box-shadow: 0 0 8px rgba(56,189,248,0.8);"></span>
        </div>
      `,
      iconSize: [24, 24],
      iconAnchor: [12, 12],
    });

    if (!mapInstanceRef.current) {
      mapContainerRef.current.classList.add('corporate-dark-map');

      const map = L.map(mapContainerRef.current, {
        center: [latitude, longitude],
        zoom: 16,
        zoomControl: false,
        attributionControl: false,
      });

      const fallbackTileDataUri =
        'data:image/svg+xml;utf8,' +
        encodeURIComponent(
          '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256"><rect width="256" height="256" fill="#f1f5f9"/><path d="M0 64h256M0 128h256M0 192h256M64 0v256M128 0v256M192 0v256" stroke="#cbd5e1" stroke-width="1"/></svg>'
        );

      const tileLayer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        errorTileUrl: fallbackTileDataUri,
      });

      tileLayer.addTo(map);

      const geocenceCircle = L.circle([latitude, longitude], {
        radius: 65,
        color: '#38BDF8',
        weight: 1,
        fillColor: '#1D4ED8',
        fillOpacity: 0.14,
      }).addTo(map);

      const marker = L.marker([latitude, longitude], { icon: customPinIcon })
        .addTo(map)
        .bindTooltip(label, {
          direction: 'top',
          offset: [0, -10],
          opacity: 0.92,
        });

      mapInstanceRef.current = map;
      markerRef.current = marker;
      circleRef.current = geocenceCircle;

      setTimeout(() => {
        map.invalidateSize();
      }, 150);
    } else {
      const map = mapInstanceRef.current;
      map.invalidateSize();
      map.setView([latitude, longitude], 16, { animate: true });

      if (markerRef.current) {
        markerRef.current.setLatLng([latitude, longitude]);
        markerRef.current.setTooltipContent(label);
      }
      if (circleRef.current) {
        circleRef.current.setLatLng([latitude, longitude]);
      }
    }
  }, [isOpen, activePinData, hasValidCoordinates]);

  // Limpiar instancia de Leaflet al cerrar el Drawer o actualizar módulo
  useEffect(() => {
    if (!isOpen && mapInstanceRef.current) {
      mapInstanceRef.current.remove();
      mapInstanceRef.current = null;
      markerRef.current = null;
      circleRef.current = null;
    }
    return () => {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
        markerRef.current = null;
        circleRef.current = null;
      }
    };
  }, [isOpen]);

  if (!isOpen || !collaboratorEmail) return null;

  const primaryProfile = userRecords[0];
  const collaboratorName = primaryProfile?.userName || 'Colaborador';
  const teamName = primaryProfile?.teamName || 'Equipo Operaciones';

  const totalHoursInPeriod = Number(
    filteredUserRecords.reduce((acc, r) => acc + (r.totalHours || 0), 0).toFixed(1)
  );
  const facialVerifiedRate =
    filteredUserRecords.length > 0
      ? Math.round(
          (filteredUserRecords.filter((r) => r.checkIn.facialMatch).length /
            filteredUserRecords.length) *
            100
        )
      : null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end font-sans antialiased">
      {/* Fondo atenuado */}
      <div
        className="fixed inset-0 bg-slate-900/45 backdrop-blur-[1px] transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Drawer Lateral de Detalle con Mapa e Historial */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Expediente de asistencia de ${collaboratorName}`}
        className="relative fixed inset-y-0 right-0 bg-[#F4F6FA] dark:bg-[#0B0F17] w-full max-w-xl h-full flex flex-col shadow-2xl border-l border-slate-200/80 dark:border-slate-800 z-50 text-slate-900 dark:text-slate-100 animate-fade-in"
      >
        {/* Cabecera fija limpia */}
        <div className="bg-white dark:bg-[#121826] border-b border-slate-100 dark:border-slate-800 px-5 py-4 flex items-center justify-between flex-shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-semibold text-xs ring-2 ring-white dark:ring-slate-800 flex items-center justify-center shrink-0">
              {getInitials(collaboratorName)}
            </div>
            <div className="min-w-0">
              <h3 className="text-[15px] font-semibold text-slate-800 dark:text-slate-100 truncate">
                {collaboratorName}
              </h3>
              <p className="text-xs text-slate-400 truncate mt-0.5">
                {collaboratorEmail} · {teamName}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar detalle de colaborador"
            className="w-8 h-8 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 inline-flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Cuerpo Desplazable */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* 3 Tarjetas KPI Superiores con barra superior de 3px */}
          <div className="grid grid-cols-3 gap-3">
            <div className="bg-white dark:bg-[#121826] rounded-lg shadow-[0_2px_8px_rgba(15,23,42,0.04)] overflow-hidden">
              <div className="h-[3px] w-full bg-gradient-to-r from-blue-500 to-indigo-400" />
              <div className="p-3.5">
                <span className="text-[11px] font-semibold text-slate-400 block">
                  Horas del Periodo
                </span>
                <span className="text-lg font-semibold text-slate-800 dark:text-slate-100 tabular-nums mt-1 block">
                  {totalHoursInPeriod} hrs
                </span>
              </div>
            </div>

            <div className="bg-white dark:bg-[#121826] rounded-lg shadow-[0_2px_8px_rgba(15,23,42,0.04)] overflow-hidden">
              <div className="h-[3px] w-full bg-gradient-to-r from-orange-400 to-amber-400" />
              <div className="p-3.5">
                <span className="text-[11px] font-semibold text-slate-400 block">
                  Jornadas Auditadas
                </span>
                <span className="text-lg font-semibold text-slate-800 dark:text-slate-100 tabular-nums mt-1 block">
                  {filteredUserRecords.length} registros
                </span>
              </div>
            </div>

            <div className="bg-white dark:bg-[#121826] rounded-lg shadow-[0_2px_8px_rgba(15,23,42,0.04)] overflow-hidden">
              <div className="h-[3px] w-full bg-gradient-to-r from-emerald-400 to-teal-400" />
              <div className="p-3.5">
                <span className="text-[11px] font-semibold text-slate-400 block">
                  Tasa Biométrica
                </span>
                <span className="text-lg font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums mt-1 block">
                  {facialVerifiedRate !== null ? `${facialVerifiedRate}% Validado` : '—'}
                </span>
              </div>
            </div>
          </div>

          {/* Tarjeta del Mapa y Pines de Marcación */}
          <div className="bg-white dark:bg-[#121826] rounded-lg shadow-[0_2px_8px_rgba(15,23,42,0.04)] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
                Ubicación de marcación · {formatReadableDateEs(activePinData.timestamp)}
              </span>

              {activeRecord && (
                <div className="bg-slate-100 dark:bg-slate-800/80 p-1 rounded-lg inline-flex gap-1">
                  <button
                    type="button"
                    onClick={() => setPinType('checkIn')}
                    className={`cursor-pointer transition-all rounded-md tabular-nums ${
                      pinType === 'checkIn'
                        ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm font-semibold text-[11px] px-2.5 py-1'
                        : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 text-[11px] px-2.5 py-1'
                    }`}
                  >
                    Entrada · {formatTimeHHMM(activeRecord.checkIn.timestamp)}
                  </button>
                  {activeRecord.checkOut && (
                    <button
                      type="button"
                      onClick={() => setPinType('checkOut')}
                      className={`cursor-pointer transition-all rounded-md tabular-nums ${
                        pinType === 'checkOut'
                          ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm font-semibold text-[11px] px-2.5 py-1'
                          : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 text-[11px] px-2.5 py-1'
                      }`}
                    >
                      Salida · {formatTimeHHMM(activeRecord.checkOut.timestamp)}
                    </button>
                  )}
                </div>
              )}
            </div>

            <div
              id="attendanceMapContainer"
              className="w-full h-56 bg-slate-100 dark:bg-[#090E17] border border-slate-200/70 dark:border-slate-800 rounded-lg overflow-hidden relative flex items-center justify-center"
            >
              {hasValidCoordinates ? (
                <>
                  {/* Contenedor de Leaflet */}
                  <div ref={mapContainerRef} className="w-full h-full z-10" />

                  {/* Pill discreto de coordenadas */}
                  <div className="absolute bottom-2.5 left-2.5 z-20 bg-slate-900/75 backdrop-blur-sm text-slate-100 text-[11px] font-medium px-2.5 py-1 rounded-md tabular-nums">
                    {formatCoordinateString(
                      activePinData.latitude as number,
                      activePinData.longitude as number
                    )}{' '}
                    · {activePinData.label.split(',')[0]}
                  </div>
                </>
              ) : (
                <div className="text-center px-6 space-y-1">
                  <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Mapa en estado neutro · Sin pines registrados
                  </p>
                  <p className="text-[11px] text-slate-400">
                    Las coordenadas reales aparecerán cuando exista un check-in o check-out en Firestore.
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Registro de Jornadas como Filas-Tarjeta */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Registro de jornadas
              </span>

              <select
                value={periodFilter}
                onChange={(e) => setPeriodFilter(e.target.value as DrawerPeriodFilter)}
                className="bg-white dark:bg-[#121826] border border-slate-200/80 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-600 dark:text-slate-300 shadow-sm outline-none focus:border-blue-500 cursor-pointer"
              >
                <option value="week">Semana actual</option>
                <option value="fortnight">Última quincena</option>
                <option value="month">Mes completo</option>
                <option value="all">Todo el historial</option>
              </select>
            </div>

            {/* Encabezados sutiles */}
            <div className="grid grid-cols-12 gap-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400 px-3.5 pb-0.5">
              <div className="col-span-3">Fecha</div>
              <div className="col-span-2">Entrada</div>
              <div className="col-span-3">Salida</div>
              <div className="col-span-2 text-center">Biometría</div>
              <div className="col-span-2 text-right">Total</div>
            </div>

            {filteredUserRecords.length === 0 ? (
              <div className="bg-white dark:bg-[#121826] rounded-lg shadow-[0_1px_3px_rgba(15,23,42,0.05)] py-8 px-4 text-center text-xs text-slate-400">
                Sin marcaciones registradas para este colaborador
              </div>
            ) : (
              <div className="space-y-2">
                {filteredUserRecords.map((rec) => {
                  const isSelected = activeRecord?.id === rec.id;
                  const scorePct = rec.checkIn.confidenceScore
                    ? Math.round(
                        rec.checkIn.confidenceScore <= 1
                          ? rec.checkIn.confidenceScore * 100
                          : rec.checkIn.confidenceScore
                      )
                    : 0;

                  const bioPillClass =
                    scorePct >= 80
                      ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400'
                      : scorePct >= 50
                        ? 'bg-amber-50 text-amber-600 dark:bg-amber-950/40 dark:text-amber-400'
                        : 'bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-400';

                  return (
                    <div
                      key={rec.id}
                      onClick={() => {
                        setSelectedRecordId(rec.id);
                        setPinType('checkIn');
                      }}
                      className={`rounded-lg shadow-[0_1px_3px_rgba(15,23,42,0.05)] hover:shadow-md transition-all px-3.5 py-2.5 grid grid-cols-12 gap-2 items-center cursor-pointer ${
                        isSelected
                          ? 'border-l-[3px] border-l-blue-500 bg-blue-50/40 dark:bg-blue-950/30'
                          : 'bg-white dark:bg-[#121826]'
                      }`}
                    >
                      <div className="col-span-3 text-xs font-medium text-slate-700 dark:text-slate-200 tabular-nums">
                        {formatReadableDateEs(rec.checkIn.timestamp)}
                      </div>

                      <div className="col-span-2 text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                        {formatTimeHHMM(rec.checkIn.timestamp)}
                      </div>

                      <div className="col-span-3 text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                        {rec.checkOut ? (
                          formatTimeHHMM(rec.checkOut.timestamp)
                        ) : (
                          <span className="bg-blue-50 text-blue-600 dark:bg-blue-950/50 dark:text-blue-400 text-[10px] font-semibold px-2 py-0.5 rounded-full inline-block">
                            En turno
                          </span>
                        )}
                      </div>

                      <div className="col-span-2 flex justify-center">
                        {rec.checkIn.facialMatch ? (
                          <span
                            className={`${bioPillClass} text-[10px] font-semibold px-2 py-0.5 rounded-full tabular-nums`}
                          >
                            {scorePct}% Validado
                          </span>
                        ) : (
                          <span className="bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400 text-[10px] font-semibold px-2 py-0.5 rounded-full">
                            Manual
                          </span>
                        )}
                      </div>

                      <div className="col-span-2 text-xs font-semibold text-slate-800 dark:text-slate-100 tabular-nums text-right">
                        {formatHoursToSexagesimal(rec.totalHours)}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

