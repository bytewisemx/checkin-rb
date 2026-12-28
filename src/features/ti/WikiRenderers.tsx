import React from 'react';
import {
  DICCIONARIO_EQUIVALENCIAS,
  type EntradaDiccionarioAtributo,
  type TipoDatoNatural,
} from '../../utils/diccionarioAtributos';

/**
 * Renderiza texto con sintaxis inline (`código` y **negrita**) sin mostrar backticks literales.
 */
export function RichWikiText({ text }: { text: string }) {
  if (!text) return null;

  const segments = text.split(/(`[^`]+`)/g);

  return (
    <>
      {segments.map((seg, i) => {
        if (seg.startsWith('`') && seg.endsWith('`') && seg.length >= 2) {
          const code = seg.slice(1, -1);
          return (
            <code
              key={i}
              className="font-mono text-[11px] bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded mx-0.5"
            >
              {code}
            </code>
          );
        }

        const boldParts = seg.split(/(\*\*[^*]+\*\*)/g);
        return (
          <React.Fragment key={i}>
            {boldParts.map((bp, j) => {
              if (bp.startsWith('**') && bp.endsWith('**') && bp.length >= 4) {
                return (
                  <strong key={j} className="font-semibold text-slate-800">
                    {bp.slice(2, -2)}
                  </strong>
                );
              }
              return <React.Fragment key={j}>{bp}</React.Fragment>;
            })}
          </React.Fragment>
        );
      })}
    </>
  );
}

function obtenerEstiloTipoDato(tipo: TipoDatoNatural): string {
  switch (tipo) {
    case 'numero':
      return 'bg-blue-50 text-blue-700';
    case 'booleano':
      return 'bg-amber-50 text-amber-700';
    case 'lista':
      return 'bg-indigo-50 text-indigo-700';
    case 'objeto':
      return 'bg-emerald-50 text-emerald-700';
    case 'marcaTiempo':
      return 'bg-rose-50 text-rose-700';
    case 'texto':
    default:
      return 'bg-slate-100 text-slate-600';
  }
}

/**
 * Renderiza el Diccionario de Equivalencias y Esquema de Base de Datos (Capítulo 02)
 * con las 3 columnas solicitadas:
 * 1. Atributo en Código (Español)
 * 2. Llave en Firestore (Compatibilidad)
 * 3. Tipo y Descripción en Lenguaje Natural
 */
export function DiccionarioEquivalenciasWiki({ filtro = '' }: { filtro?: string }) {
  const consulta = filtro.trim().toLowerCase();

  const entradasFiltradas = DICCIONARIO_EQUIVALENCIAS.filter((entrada) => {
    if (!consulta) return true;
    const texto = `${entrada.modulo} ${entrada.coleccion} ${entrada.coleccionEspanol} ${entrada.atributoEspanol} ${entrada.llaveFirestore} ${entrada.etiquetaInterfaz} ${entrada.descripcion}`.toLowerCase();
    return texto.includes(consulta);
  });

  const grupos = entradasFiltradas.reduce<Record<string, EntradaDiccionarioAtributo[]>>(
    (acc, item) => {
      if (!acc[item.modulo]) acc[item.modulo] = [];
      acc[item.modulo].push(item);
      return acc;
    },
    {}
  );

  const nombresModulos = Object.keys(grupos);

  if (nombresModulos.length === 0) {
    return (
      <div className="bg-slate-50/70 border border-slate-200/80 rounded-xl p-6 text-center text-xs text-slate-400">
        No se encontraron atributos en el diccionario para "{filtro}".
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {nombresModulos.map((modulo) => {
        const filas = grupos[modulo];
        return (
          <div
            key={modulo}
            className="bg-slate-50/70 border border-slate-200/80 rounded-xl overflow-hidden"
          >
            <div className="px-4 py-2.5 bg-white border-b border-slate-200/70 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full">
                {modulo}
              </span>
              <span className="text-[11px] font-medium text-slate-400 tabular-nums">
                {filas.length} atributos estandarizados
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200/70 text-[10px] font-semibold uppercase tracking-wider text-slate-400 bg-slate-50/80">
                    <th className="py-2.5 px-4 w-56">Atributo en Código (Español)</th>
                    <th className="py-2.5 px-4 w-52">Llave en Firestore (Compatibilidad)</th>
                    <th className="py-2.5 px-4">Tipo y Descripción en Lenguaje Natural</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/60 bg-white">
                  {filas.map((fila) => {
                    const difiere = fila.atributoEspanol !== fila.llaveFirestore;
                    return (
                      <tr
                        key={`${fila.coleccion}_${fila.atributoEspanol}`}
                        className="hover:bg-slate-50/60 transition-colors align-top"
                      >
                        <td className="py-2.5 px-4">
                          <code className="font-mono text-[11px] bg-blue-50 text-blue-700 px-1.5 py-0.5 rounded font-medium">
                            {fila.atributoEspanol}
                          </code>
                          <div className="text-[10px] text-slate-400 mt-1">
                            {fila.etiquetaInterfaz} · {fila.coleccionEspanol}
                          </div>
                        </td>

                        <td className="py-2.5 px-4">
                          {difiere ? (
                            <div className="space-y-1">
                              <code className="font-mono text-[11px] bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded">
                                {fila.llaveFirestore}
                              </code>
                              <div className="font-mono text-[10px] text-slate-400">
                                {fila.coleccion}
                              </div>
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-400">Idéntica</span>
                          )}
                        </td>

                        <td className="py-2.5 px-4 text-slate-600 leading-relaxed">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold mr-2 ${obtenerEstiloTipoDato(
                              fila.tipoDato
                            )}`}
                          >
                            {fila.tipoDato}
                          </span>
                          <span>{fila.descripcion}</span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Diagrama SVG responsivo de Arquitectura y Flujo de Datos en español natural.
 */
export function ArchitectureFlowSvg() {
  return (
    <div className="bg-slate-50/70 border border-slate-200/70 rounded-xl p-5 overflow-x-auto space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-700">
          Diagrama de Arquitectura, Normalización y Flujo de Datos
        </span>
        <span className="text-[11px] text-slate-400">
          Interfaz en Español Natural ↔ Capa de Compatibilidad ↔ Nube
        </span>
      </div>

      <svg
        viewBox="0 0 840 350"
        className="w-full h-auto min-w-[660px]"
        role="img"
        aria-label="Diagrama de Arquitectura, Normalización y Flujo de Datos"
      >
        <defs>
          <marker
            id="wiki-arrow"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#94a3b8" />
          </marker>
        </defs>

        {/* Nodo Central: Cliente SPA */}
        <g transform="translate(20, 105)">
          <rect width="225" height="134" rx="10" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1.5" />
          <path d="M 0 6 Q 0 0 6 0 L 219 0 Q 225 0 225 6 L 225 6 L 0 6 Z" fill="#3b82f6" />
          <text x="16" y="28" fontSize="12" fontWeight="700" fill="#1e293b" fontFamily="Inter, sans-serif">
            Aplicación Web (React 19)
          </text>
          <text x="16" y="47" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            Diseño Studio Board · Tipografía Inter
          </text>
          <rect x="14" y="60" width="197" height="20" rx="5" fill="#eff6ff" stroke="#bfdbfe" />
          <text x="22" y="74" fontSize="10" fill="#1d4ed8" fontFamily="Inter, sans-serif">
            normalizadorModelos (Español)
          </text>
          <rect x="14" y="85" width="197" height="20" rx="5" fill="#f8fafc" stroke="#e2e8f0" />
          <text x="22" y="99" fontSize="10" fill="#334155" fontFamily="Inter, sans-serif">
            Cronómetro Inmutable (23:59 / 12h)
          </text>
          <rect x="14" y="110" width="197" height="18" rx="5" fill="#f8fafc" stroke="#e2e8f0" />
          <text x="22" y="123" fontSize="9.5" fill="#475569" fontFamily="Inter, sans-serif">
            Sincronización entre pestañas locales
          </text>
        </g>

        {/* Flechas desde Frontend hacia capas */}
        <line x1="245" y1="130" x2="325" y2="48" stroke="#94a3b8" strokeWidth="1.6" markerEnd="url(#wiki-arrow)" />
        <line x1="245" y1="158" x2="325" y2="130" stroke="#94a3b8" strokeWidth="1.6" markerEnd="url(#wiki-arrow)" />
        <line x1="245" y1="184" x2="325" y2="212" stroke="#94a3b8" strokeWidth="1.6" markerEnd="url(#wiki-arrow)" />
        <line x1="245" y1="210" x2="325" y2="294" stroke="#94a3b8" strokeWidth="1.6" markerEnd="url(#wiki-arrow)" />

        {/* Nodo 1: Biometría */}
        <g transform="translate(330, 14)">
          <rect width="235" height="68" rx="10" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1.5" />
          <path d="M 0 6 Q 0 0 6 0 L 229 0 Q 235 0 235 6 L 235 6 L 0 6 Z" fill="#10b981" />
          <text x="14" y="27" fontSize="11.5" fontWeight="700" fill="#1e293b" fontFamily="Inter, sans-serif">
            Biometría Facial Local
          </text>
          <text x="14" y="45" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            descriptorFacial (128 valores · sin fotos)
          </text>
        </g>

        {/* Nodo 2: Autenticación */}
        <g transform="translate(330, 96)">
          <rect width="235" height="68" rx="10" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1.5" />
          <path d="M 0 6 Q 0 0 6 0 L 229 0 Q 235 0 235 6 L 235 6 L 0 6 Z" fill="#f59e0b" />
          <text x="14" y="27" fontSize="11.5" fontWeight="700" fill="#1e293b" fontFamily="Inter, sans-serif">
            Autenticación Multi-Instancia
          </text>
          <text x="14" y="45" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            Sesión Principal + Alta Aislada por TI
          </text>
        </g>

        {/* Nodo 3: Base de Datos */}
        <g transform="translate(330, 178)">
          <rect width="235" height="68" rx="10" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1.5" />
          <path d="M 0 6 Q 0 0 6 0 L 229 0 Q 235 0 235 6 L 235 6 L 0 6 Z" fill="#3b82f6" />
          <text x="14" y="27" fontSize="11.5" fontWeight="700" fill="#1e293b" fontFamily="Inter, sans-serif">
            Base de Datos en Tiempo Real
          </text>
          <text x="14" y="45" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            Cloud Firestore · Lectura Dual y Lotes
          </text>
        </g>

        {/* Nodo 4: Notificaciones n8n */}
        <g transform="translate(330, 260)">
          <rect width="235" height="68" rx="10" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1.5" />
          <path d="M 0 6 Q 0 0 6 0 L 229 0 Q 235 0 235 6 L 235 6 L 0 6 Z" fill="#6366f1" />
          <text x="14" y="27" fontSize="11.5" fontWeight="700" fill="#1e293b" fontFamily="Inter, sans-serif">
            Flujos de Correo vía n8n
          </text>
          <text x="14" y="45" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            Envío de clave temporal y avisos
          </text>
        </g>

        {/* Flechas hacia capa derecha */}
        <line x1="565" y1="210" x2="625" y2="120" stroke="#94a3b8" strokeWidth="1.6" markerEnd="url(#wiki-arrow)" />
        <line x1="565" y1="210" x2="625" y2="235" stroke="#94a3b8" strokeWidth="1.6" markerEnd="url(#wiki-arrow)" />

        {/* Capa Derecha: Seguridad + Bitácora */}
        <g transform="translate(630, 76)">
          <rect width="190" height="86" rx="10" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1.5" />
          <path d="M 0 6 Q 0 0 6 0 L 184 0 Q 190 0 190 6 L 190 6 L 0 6 Z" fill="#ec4899" />
          <text x="14" y="27" fontSize="11.5" fontWeight="700" fill="#1e293b" fontFamily="Inter, sans-serif">
            Seguridad por Roles
          </text>
          <text x="14" y="45" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            6 Perfiles + Rol Encargado
          </text>
          <text x="14" y="61" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            Reglas en firestore.rules
          </text>
        </g>

        <g transform="translate(630, 192)">
          <rect width="190" height="86" rx="10" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1.5" />
          <path d="M 0 6 Q 0 0 6 0 L 184 0 Q 190 0 190 6 L 190 6 L 0 6 Z" fill="#10b981" />
          <text x="14" y="27" fontSize="11.5" fontWeight="700" fill="#1e293b" fontFamily="Inter, sans-serif">
            Bitácora de Movimientos
          </text>
          <text x="14" y="45" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            Auditoría inmutable y relevos
          </text>
          <text x="14" y="61" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            Registros de tiempo y costos
          </text>
        </g>
      </svg>

      <p className="text-[11px] text-slate-500">
        Leyenda: La capa normalizadorModelos convierte las llaves históricas de Cloud Firestore al estándar en español natural sin modificar la persistencia existente ni las reglas de seguridad.
      </p>
    </div>
  );
}

/**
 * Diagrama SVG responsivo de Relaciones entre Colecciones en Español Natural.
 */
export function FirestoreRelationsSvg() {
  return (
    <div className="bg-slate-50/70 border border-slate-200/70 rounded-xl p-5 overflow-x-auto space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-700">
          Diagrama de Relaciones entre Entidades (Modelo Estandarizado)
        </span>
        <span className="text-[11px] text-slate-400">
          Llaves de cruce: idUsuario · idEquipo · idEmpresa · idProyecto
        </span>
      </div>

      <svg
        viewBox="0 0 840 270"
        className="w-full h-auto min-w-[660px]"
        role="img"
        aria-label="Diagrama de Relaciones entre Entidades"
      >
        <defs>
          <marker
            id="wiki-rel-arrow"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#94a3b8" />
          </marker>
        </defs>

        {/* Equipos */}
        <g transform="translate(20, 20)">
          <rect width="170" height="84" rx="10" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1.5" />
          <path d="M 0 6 Q 0 0 6 0 L 164 0 Q 170 0 170 6 L 170 6 L 0 6 Z" fill="#10b981" />
          <text x="12" y="26" fontSize="11.5" fontWeight="700" fill="#1e293b" fontFamily="Inter, sans-serif">
            Equipos (teams)
          </text>
          <text x="12" y="46" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            idLider · idsMiembros
          </text>
          <text x="12" y="62" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            estatus · clave
          </text>
        </g>

        {/* Usuarios */}
        <g transform="translate(20, 148)">
          <rect width="170" height="96" rx="10" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1.5" />
          <path d="M 0 6 Q 0 0 6 0 L 164 0 Q 170 0 170 6 L 170 6 L 0 6 Z" fill="#3b82f6" />
          <text x="12" y="26" fontSize="11.5" fontWeight="700" fill="#1e293b" fontFamily="Inter, sans-serif">
            Usuarios (users)
          </text>
          <text x="12" y="46" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            rol · idEquipo · costoPorHora
          </text>
          <text x="12" y="62" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            descriptorFacial[128]
          </text>
          <text x="12" y="78" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            rangoActual · puntosMensuales
          </text>
        </g>

        {/* Empresas */}
        <g transform="translate(240, 20)">
          <rect width="180" height="84" rx="10" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1.5" />
          <path d="M 0 6 Q 0 0 6 0 L 174 0 Q 180 0 180 6 L 180 6 L 0 6 Z" fill="#10b981" />
          <text x="12" y="26" fontSize="11.5" fontWeight="700" fill="#1e293b" fontFamily="Inter, sans-serif">
            Empresas (companies)
          </text>
          <text x="12" y="46" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            nombreComercial · rfc · sector
          </text>
          <text x="12" y="62" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            domicilioFiscal · estatus
          </text>
        </g>

        {/* Proyectos */}
        <g transform="translate(240, 148)">
          <rect width="180" height="96" rx="10" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1.5" />
          <path d="M 0 6 Q 0 0 6 0 L 174 0 Q 180 0 180 6 L 180 6 L 0 6 Z" fill="#f59e0b" />
          <text x="12" y="26" fontSize="11.5" fontWeight="700" fill="#1e293b" fontFamily="Inter, sans-serif">
            Proyectos (projects)
          </text>
          <text x="12" y="46" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            idEmpresa · idEquipo
          </text>
          <text x="12" y="62" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            idsEncargadosServicio · relevos
          </text>
          <text x="12" y="78" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            horasPresupuestadas
          </text>
        </g>

        {/* Tareas */}
        <g transform="translate(470, 148)">
          <rect width="175" height="96" rx="10" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1.5" />
          <path d="M 0 6 Q 0 0 6 0 L 169 0 Q 175 0 175 6 L 175 6 L 0 6 Z" fill="#3b82f6" />
          <text x="12" y="26" fontSize="11.5" fontWeight="700" fill="#1e293b" fontFamily="Inter, sans-serif">
            Tareas (tasks)
          </text>
          <text x="12" y="46" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            idProyecto · estatus · prioridad
          </text>
          <text x="12" y="62" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            horasPorUsuario · esAplicable
          </text>
          <text x="12" y="78" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            fechaVencimiento · ordenManual
          </text>
        </g>

        {/* Asistencia */}
        <g transform="translate(470, 20)">
          <rect width="175" height="84" rx="10" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1.5" />
          <path d="M 0 6 Q 0 0 6 0 L 169 0 Q 175 0 175 6 L 175 6 L 0 6 Z" fill="#ec4899" />
          <text x="12" y="26" fontSize="11.5" fontWeight="700" fill="#1e293b" fontFamily="Inter, sans-serif">
            Asistencia (attendance)
          </text>
          <text x="12" y="46" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            horaEntrada · horaSalida
          </text>
          <text x="12" y="62" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            tiempoInvertidoMinutos
          </text>
        </g>

        {/* Bitácora */}
        <g transform="translate(675, 84)">
          <rect width="145" height="90" rx="10" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1.5" />
          <path d="M 0 6 Q 0 0 6 0 L 139 0 Q 145 0 145 6 L 145 6 L 0 6 Z" fill="#6366f1" />
          <text x="12" y="26" fontSize="11.5" fontWeight="700" fill="#1e293b" fontFamily="Inter, sans-serif">
            Bitácora (audit_logs)
          </text>
          <text x="12" y="46" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            tipoEvento · modulo
          </text>
          <text x="12" y="62" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            valorAnterior · valorNuevo
          </text>
        </g>

        {/* Conectores */}
        <line x1="105" y1="148" x2="105" y2="108" stroke="#94a3b8" strokeWidth="1.5" markerEnd="url(#wiki-rel-arrow)" />
        <line x1="330" y1="104" x2="330" y2="144" stroke="#94a3b8" strokeWidth="1.5" markerEnd="url(#wiki-rel-arrow)" />
        <line x1="190" y1="196" x2="236" y2="196" stroke="#94a3b8" strokeWidth="1.5" markerEnd="url(#wiki-rel-arrow)" />
        <line x1="420" y1="196" x2="466" y2="196" stroke="#94a3b8" strokeWidth="1.5" markerEnd="url(#wiki-rel-arrow)" />
        <line x1="558" y1="104" x2="558" y2="144" stroke="#94a3b8" strokeWidth="1.5" markerEnd="url(#wiki-rel-arrow)" />
        <line x1="645" y1="184" x2="671" y2="142" stroke="#94a3b8" strokeWidth="1.5" markerEnd="url(#wiki-rel-arrow)" />
      </svg>

      <p className="text-[11px] text-slate-500">
        Leyenda: Las colecciones conservan compatibilidad en Firestore mientras el código de interfaz opera con atributos estandarizados en español natural.
      </p>
    </div>
  );
}
