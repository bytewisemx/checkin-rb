import React from 'react';

/**
 * Renderiza texto con sintaxis inline (`código` y **negrita**) sin mostrar backticks literales.
 */
export function RichWikiText({ text }: { text: string }) {
  if (!text) return null;

  // Dividir primero por código inline `...` y luego por negritas **...**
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

interface ParsedFieldRow {
  field: string;
  type: string;
  description: string;
}

function inferFieldType(fieldName: string, hint?: string): string {
  const h = (hint || '').toLowerCase();
  if (h.includes('boolean')) return 'boolean';
  if (h.includes('number') || h.includes('cost') || h.includes('minutes') || h.includes('hours') || h.includes('points')) return 'number';
  if (h.includes('[]') || h.includes('array')) return 'array';
  if (h.includes('record<') || h.includes('{')) return 'object';
  if (h.includes('timestamp')) return 'timestamp';

  const f = fieldName.toLowerCase();
  if (f.endsWith('[]') || f.endsWith('ids') || f === 'pauses' || f === 'notes' || f === 'rubros' || f === 'activities' || f === 'handoverhistory' || f === 'assignedteams') {
    return 'array';
  }
  if (f.startsWith('is') || f.startsWith('has') || f.startsWith('must') || f.startsWith('requires')) {
    return 'boolean';
  }
  if (f.includes('hours') || f.includes('minutes') || f.includes('seconds') || f.includes('cost') || f.includes('score') || f.includes('points') || f.endsWith('ms')) {
    return 'number';
  }
  if (f.endsWith('at') || f === 'date') {
    return 'timestamp';
  }
  if (f === 'modules' || f === 'granularpermissions' || f === 'requestedby' || f === 'checkin' || f === 'checkout' || f === 'hoursbyuser' || f === 'supervisedbymap' || f === 'manualadjustment' || f === 'performedby') {
    return 'object';
  }
  return 'string';
}

function getTypePillClass(type: string): string {
  switch (type) {
    case 'number':
      return 'bg-blue-50 text-blue-700';
    case 'boolean':
      return 'bg-amber-50 text-amber-700';
    case 'array':
      return 'bg-indigo-50 text-indigo-700';
    case 'object':
      return 'bg-emerald-50 text-emerald-700';
    case 'timestamp':
      return 'bg-rose-50 text-rose-700';
    default:
      return 'bg-slate-100 text-slate-600';
  }
}

/**
 * Parsea una línea de diccionario tipo "`users/{uid}`: Campos `uid`, `name` (string)..."
 * en una ficha estructurada con tabla Wiki limpia.
 */
function parseCollectionItem(rawItem: string): {
  collectionLabel: string;
  fields: ParsedFieldRow[];
  rawFallback: string;
} {
  const colonIdx = rawItem.indexOf(':');
  if (colonIdx === -1) {
    return { collectionLabel: 'Colección', fields: [], rawFallback: rawItem };
  }

  const head = rawItem.slice(0, colonIdx).replace(/`/g, '').trim();
  const body = rawItem.slice(colonIdx + 1).trim();

  // Extraer tokens entre backticks seguidos opcionalmente por "(...)"
  const fieldMatches = Array.from(body.matchAll(/`([^`]+)`(?:\s*\(([^)]+)\))?/g));
  const fields: ParsedFieldRow[] = [];
  const seen = new Set<string>();

  fieldMatches.forEach((m) => {
    const token = m[1].trim();
    const paren = (m[2] || '').trim();
    // Ignorar valores enum largos o tipos compuestos que no son nombres de campo
    if (token.includes('|') && !token.includes('{')) return;
    if (token.startsWith('Record<') || token.startsWith('{')) return;
    if (seen.has(token)) return;
    seen.add(token);

    const cleanField = token.replace(/\[\]$/, '');
    const inferredType = inferFieldType(token, paren);
    fields.push({
      field: cleanField,
      type: inferredType,
      description: paren || (token.endsWith('[]') ? 'Lista de elementos vinculados' : 'Campo persistido en Firestore'),
    });
  });

  return {
    collectionLabel: head,
    fields,
    rawFallback: body,
  };
}

export function FirestoreDictionaryList({ items }: { items: string[] }) {
  return (
    <div className="space-y-4">
      {items.map((item, idx) => {
        const parsed = parseCollectionItem(item);
        return (
          <div
            key={idx}
            className="bg-slate-50/70 border border-slate-200/80 rounded-xl overflow-hidden"
          >
            <div className="px-4 py-2.5 bg-white border-b border-slate-200/70 flex flex-wrap items-center justify-between gap-2">
              <code className="font-mono text-xs font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded">
                {parsed.collectionLabel}
              </code>
              {parsed.fields.length > 0 && (
                <span className="text-[11px] font-medium text-slate-400 tabular-nums">
                  {parsed.fields.length} campos documentados
                </span>
              )}
            </div>

            {parsed.fields.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200/70 text-[10px] font-semibold uppercase tracking-wider text-slate-400 bg-slate-50/80">
                      <th className="py-2 px-4 w-48">Campo</th>
                      <th className="py-2 px-3 w-28">Tipo de Dato</th>
                      <th className="py-2 px-4">Descripción / Reglas</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/60 bg-white">
                    {parsed.fields.map((f) => (
                      <tr key={f.field} className="hover:bg-slate-50/60 transition-colors">
                        <td className="py-2 px-4">
                          <code className="font-mono text-[11px] bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded">
                            {f.field}
                          </code>
                        </td>
                        <td className="py-2 px-3">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold ${getTypePillClass(
                              f.type
                            )}`}
                          >
                            {f.type}
                          </span>
                        </td>
                        <td className="py-2 px-4 text-slate-600">
                          <RichWikiText text={f.description} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="p-4 text-xs text-slate-600 leading-relaxed bg-white">
                <RichWikiText text={parsed.rawFallback} />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/**
 * Diagrama SVG responsivo de Arquitectura y Flujo de Datos.
 */
export function ArchitectureFlowSvg() {
  return (
    <div className="bg-slate-50/70 border border-slate-200/70 rounded-xl p-5 overflow-x-auto space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-700">
          Diagrama de Arquitectura y Flujo de Datos
        </span>
        <span className="text-[11px] text-slate-400">
          Cliente React 19 ↔ Servicios Cloud
        </span>
      </div>

      <svg
        viewBox="0 0 820 340"
        className="w-full h-auto min-w-[640px]"
        role="img"
        aria-label="Diagrama de Arquitectura y Flujo de Datos"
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

        {/* Nodo Central: Frontend SPA */}
        <g transform="translate(20, 110)">
          <rect width="210" height="118" rx="10" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1.5" />
          <path d="M 0 6 Q 0 0 6 0 L 204 0 Q 210 0 210 6 L 210 6 L 0 6 Z" fill="#3b82f6" />
          <text x="16" y="28" fontSize="12" fontWeight="700" fill="#1e293b" fontFamily="Inter, sans-serif">
            Cliente SPA (React 19)
          </text>
          <text x="16" y="48" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            Vite 8 + TypeScript + Tailwind v4
          </text>
          <rect x="16" y="62" width="178" height="20" rx="5" fill="#f8fafc" stroke="#e2e8f0" />
          <text x="24" y="76" fontSize="10" fill="#334155" fontFamily="Inter, sans-serif">
            Zustand + BroadcastChannel
          </text>
          <rect x="16" y="88" width="178" height="20" rx="5" fill="#f8fafc" stroke="#e2e8f0" />
          <text x="24" y="102" fontSize="10" fill="#334155" fontFamily="Inter, sans-serif">
            useImmutableTimer (23:59 / 12h)
          </text>
        </g>

        {/* Flechas desde Frontend hacia capas */}
        <line x1="230" y1="130" x2="315" y2="48" stroke="#94a3b8" strokeWidth="1.6" markerEnd="url(#wiki-arrow)" />
        <line x1="230" y1="155" x2="315" y2="128" stroke="#94a3b8" strokeWidth="1.6" markerEnd="url(#wiki-arrow)" />
        <line x1="230" y1="180" x2="315" y2="210" stroke="#94a3b8" strokeWidth="1.6" markerEnd="url(#wiki-arrow)" />
        <line x1="230" y1="205" x2="315" y2="290" stroke="#94a3b8" strokeWidth="1.6" markerEnd="url(#wiki-arrow)" />

        {/* Nodo 1: Biometría */}
        <g transform="translate(320, 14)">
          <rect width="230" height="66" rx="10" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1.5" />
          <path d="M 0 6 Q 0 0 6 0 L 224 0 Q 230 0 230 6 L 230 6 L 0 6 Z" fill="#10b981" />
          <text x="14" y="27" fontSize="11.5" fontWeight="700" fill="#1e293b" fontFamily="Inter, sans-serif">
            Biometría Facial en Cliente
          </text>
          <text x="14" y="45" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            @vladmandic/face-api · Vectores 128D
          </text>
        </g>

        {/* Nodo 2: Firebase Auth */}
        <g transform="translate(320, 96)">
          <rect width="230" height="66" rx="10" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1.5" />
          <path d="M 0 6 Q 0 0 6 0 L 224 0 Q 230 0 230 6 L 230 6 L 0 6 Z" fill="#f59e0b" />
          <text x="14" y="27" fontSize="11.5" fontWeight="700" fill="#1e293b" fontFamily="Inter, sans-serif">
            Firebase Auth Multi-Instancia
          </text>
          <text x="14" y="45" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            Sesión Primaria + SecondaryAuth (TI)
          </text>
        </g>

        {/* Nodo 3: Cloud Firestore */}
        <g transform="translate(320, 178)">
          <rect width="230" height="66" rx="10" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1.5" />
          <path d="M 0 6 Q 0 0 6 0 L 224 0 Q 230 0 230 6 L 230 6 L 0 6 Z" fill="#3b82f6" />
          <text x="14" y="27" fontSize="11.5" fontWeight="700" fill="#1e293b" fontFamily="Inter, sans-serif">
            Cloud Firestore Tiempo Real
          </text>
          <text x="14" y="45" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            onSnapshot + writeBatch atómico
          </text>
        </g>

        {/* Nodo 4: n8n Webhook */}
        <g transform="translate(320, 260)">
          <rect width="230" height="66" rx="10" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1.5" />
          <path d="M 0 6 Q 0 0 6 0 L 224 0 Q 230 0 230 6 L 230 6 L 0 6 Z" fill="#6366f1" />
          <text x="14" y="27" fontSize="11.5" fontWeight="700" fill="#1e293b" fontFamily="Inter, sans-serif">
            Webhooks n8n (HTTP POST)
          </text>
          <text x="14" y="45" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            Credenciales de alta y notificaciones
          </text>
        </g>

        {/* Flechas hacia capa derecha */}
        <line x1="550" y1="210" x2="610" y2="120" stroke="#94a3b8" strokeWidth="1.6" markerEnd="url(#wiki-arrow)" />
        <line x1="550" y1="210" x2="610" y2="235" stroke="#94a3b8" strokeWidth="1.6" markerEnd="url(#wiki-arrow)" />

        {/* Capa Derecha: Reglas + Auditoría */}
        <g transform="translate(615, 76)">
          <rect width="185" height="84" rx="10" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1.5" />
          <path d="M 0 6 Q 0 0 6 0 L 179 0 Q 185 0 185 6 L 185 6 L 0 6 Z" fill="#ec4899" />
          <text x="14" y="27" fontSize="11.5" fontWeight="700" fill="#1e293b" fontFamily="Inter, sans-serif">
            Seguridad RBAC
          </text>
          <text x="14" y="45" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            firestore.rules (6 roles)
          </text>
          <text x="14" y="61" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            Cero imágenes biométricas
          </text>
        </g>

        <g transform="translate(615, 192)">
          <rect width="185" height="84" rx="10" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1.5" />
          <path d="M 0 6 Q 0 0 6 0 L 179 0 Q 185 0 185 6 L 185 6 L 0 6 Z" fill="#10b981" />
          <text x="14" y="27" fontSize="11.5" fontWeight="700" fill="#1e293b" fontFamily="Inter, sans-serif">
            Trazabilidad Inmutable
          </text>
          <text x="14" y="45" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            audit_logs + time_logs
          </text>
          <text x="14" y="61" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            handovers + active_timers
          </text>
        </g>
      </svg>

      <p className="text-[11px] text-slate-500">
        Leyenda: El cliente sincroniza estado en vivo con Cloud Firestore mediante listeners onSnapshot, ejecuta biometría 128D localmente y delega el aprovisionamiento de cuentas a SecondaryAuth y n8n.
      </p>
    </div>
  );
}

/**
 * Diagrama SVG responsivo de Relaciones entre Colecciones Firestore.
 */
export function FirestoreRelationsSvg() {
  return (
    <div className="bg-slate-50/70 border border-slate-200/70 rounded-xl p-5 overflow-x-auto space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-700">
          Diagrama de Relaciones de Colecciones en Firestore
        </span>
        <span className="text-[11px] text-slate-400">
          Llaves de cruce: uid · teamId · companyId · projectId
        </span>
      </div>

      <svg
        viewBox="0 0 820 260"
        className="w-full h-auto min-w-[640px]"
        role="img"
        aria-label="Diagrama de Relaciones de Colecciones en Firestore"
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

        {/* teams */}
        <g transform="translate(20, 20)">
          <rect width="165" height="82" rx="10" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1.5" />
          <path d="M 0 6 Q 0 0 6 0 L 159 0 Q 165 0 165 6 L 165 6 L 0 6 Z" fill="#10b981" />
          <text x="12" y="26" fontSize="11.5" fontWeight="700" fill="#1e293b" fontFamily="monospace">
            teams/{'{teamId}'}
          </text>
          <text x="12" y="46" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            leaderId · memberIds[]
          </text>
          <text x="12" y="62" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            team-prueba-01
          </text>
        </g>

        {/* users */}
        <g transform="translate(20, 145)">
          <rect width="165" height="92" rx="10" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1.5" />
          <path d="M 0 6 Q 0 0 6 0 L 159 0 Q 165 0 165 6 L 165 6 L 0 6 Z" fill="#3b82f6" />
          <text x="12" y="26" fontSize="11.5" fontWeight="700" fill="#1e293b" fontFamily="monospace">
            users/{'{uid}'}
          </text>
          <text x="12" y="46" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            role · teamId · hourlyCost
          </text>
          <text x="12" y="62" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            faceDescriptor[128]
          </text>
          <text x="12" y="78" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            currentRank · monthlyPoints
          </text>
        </g>

        {/* companies */}
        <g transform="translate(235, 20)">
          <rect width="175" height="82" rx="10" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1.5" />
          <path d="M 0 6 Q 0 0 6 0 L 169 0 Q 175 0 175 6 L 175 6 L 0 6 Z" fill="#10b981" />
          <text x="12" y="26" fontSize="11.5" fontWeight="700" fill="#1e293b" fontFamily="monospace">
            companies/{'{id}'}
          </text>
          <text x="12" y="46" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            name · taxId · industry
          </text>
          <text x="12" y="62" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            status: active | inactive
          </text>
        </g>

        {/* projects */}
        <g transform="translate(235, 145)">
          <rect width="175" height="92" rx="10" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1.5" />
          <path d="M 0 6 Q 0 0 6 0 L 169 0 Q 175 0 175 6 L 175 6 L 0 6 Z" fill="#f59e0b" />
          <text x="12" y="26" fontSize="11.5" fontWeight="700" fill="#1e293b" fontFamily="monospace">
            projects/{'{projectId}'}
          </text>
          <text x="12" y="46" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            companyId · teamId
          </text>
          <text x="12" y="62" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            serviceLeadIds[] · handovers/
          </text>
          <text x="12" y="78" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            totalBudgetHours
          </text>
        </g>

        {/* tasks */}
        <g transform="translate(460, 145)">
          <rect width="170" height="92" rx="10" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1.5" />
          <path d="M 0 6 Q 0 0 6 0 L 164 0 Q 170 0 170 6 L 170 6 L 0 6 Z" fill="#3b82f6" />
          <text x="12" y="26" fontSize="11.5" fontWeight="700" fill="#1e293b" fontFamily="monospace">
            tasks/{'{taskId}'}
          </text>
          <text x="12" y="46" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            projectId · assignedUserIds[]
          </text>
          <text x="12" y="62" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            hoursByUser · isApplicable
          </text>
          <text x="12" y="78" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            status · reviewStatus
          </text>
        </g>

        {/* attendance + audit_logs */}
        <g transform="translate(460, 20)">
          <rect width="170" height="82" rx="10" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1.5" />
          <path d="M 0 6 Q 0 0 6 0 L 164 0 Q 170 0 170 6 L 170 6 L 0 6 Z" fill="#ec4899" />
          <text x="12" y="26" fontSize="11.5" fontWeight="700" fill="#1e293b" fontFamily="monospace">
            attendance/{'{id}'}
          </text>
          <text x="12" y="46" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            userId · date · totalMinutes
          </text>
          <text x="12" y="62" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            checkIn · checkOut · cutoffType
          </text>
        </g>

        <g transform="translate(660, 82)">
          <rect width="145" height="90" rx="10" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1.5" />
          <path d="M 0 6 Q 0 0 6 0 L 139 0 Q 145 0 145 6 L 145 6 L 0 6 Z" fill="#6366f1" />
          <text x="12" y="26" fontSize="11.5" fontWeight="700" fill="#1e293b" fontFamily="monospace">
            audit_logs
          </text>
          <text x="12" y="46" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            actionType · module
          </text>
          <text x="12" y="62" fontSize="10" fill="#64748b" fontFamily="Inter, sans-serif">
            performedBy · createdAt
          </text>
        </g>

        {/* Conectores */}
        <line x1="102" y1="145" x2="102" y2="106" stroke="#94a3b8" strokeWidth="1.5" markerEnd="url(#wiki-rel-arrow)" />
        <line x1="322" y1="102" x2="322" y2="141" stroke="#94a3b8" strokeWidth="1.5" markerEnd="url(#wiki-rel-arrow)" />
        <line x1="185" y1="191" x2="231" y2="191" stroke="#94a3b8" strokeWidth="1.5" markerEnd="url(#wiki-rel-arrow)" />
        <line x1="410" y1="191" x2="456" y2="191" stroke="#94a3b8" strokeWidth="1.5" markerEnd="url(#wiki-rel-arrow)" />
        <line x1="545" y1="102" x2="545" y2="141" stroke="#94a3b8" strokeWidth="1.5" markerEnd="url(#wiki-rel-arrow)" />
        <line x1="630" y1="182" x2="656" y2="140" stroke="#94a3b8" strokeWidth="1.5" markerEnd="url(#wiki-rel-arrow)" />
      </svg>

      <p className="text-[11px] text-slate-500">
        Leyenda: Cada documento operativo cruza por llaves determinísticas (uid, teamId, companyId, projectId) y registra eventos de auditoría en audit_logs.
      </p>
    </div>
  );
}
