import { AlertCircle, CheckCircle2, ClipboardCheck } from 'lucide-react';
import { getGroupSchema, type OperalogGroup, type UserGroupScope } from '../types/operalog';
import type { ComplianceStats } from '../utils/capacityStats';

export interface ComplianceStatusPanelProps {
  compliance: ComplianceStats;
  activeGroup: UserGroupScope;
  onDrillDownContrata?: (contratista: string) => void;
}

const GROUP_BADGE_STYLES: Record<OperalogGroup, { bg: string; color: string; border: string }> = {
  BT: { bg: 'rgba(60, 90, 159, 0.1)', color: '#3C5A9F', border: 'rgba(60, 90, 159, 0.25)' },
  AP: { bg: 'rgba(245, 158, 11, 0.15)', color: '#B45309', border: 'rgba(245, 158, 11, 0.35)' },
  MT: { bg: 'rgba(124, 58, 237, 0.12)', color: '#6D28D9', border: 'rgba(124, 58, 237, 0.3)' },
};

export function ComplianceStatusPanel({
  compliance,
  activeGroup,
  onDrillDownContrata,
}: ComplianceStatusPanelProps) {
  if (compliance.totalCount === 0) return null;

  const showGroupBadges = activeGroup === 'ALL' && compliance.byGroup.length > 1;
  const sortedItems = [...compliance.items].sort((a, b) => {
    const gCmp = a.grupo.localeCompare(b.grupo);
    if (gCmp !== 0) return gCmp;
    return a.contratista.localeCompare(b.contratista);
  });

  return (
    <div
      className="rounded-xl border p-4 shadow-2xs space-y-3"
      style={{
        backgroundColor: 'var(--pluz-surface)',
        borderColor: 'var(--pluz-border)',
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <span
            className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
            style={{ backgroundColor: 'rgba(60, 90, 159, 0.1)' }}
          >
            <ClipboardCheck className="w-4 h-4" style={{ color: 'var(--pluz-primary)' }} />
          </span>
          <div>
            <h3 className="text-sm font-bold" style={{ color: 'var(--pluz-ink)' }}>
              Estado de Reporte Operativo
            </h3>
            <p className="text-[11px]" style={{ color: 'var(--pluz-muted)' }}>
              {onDrillDownContrata
                ? 'Haz clic en una contratista para abrir su detalle en Consulta de Turnos'
                : 'Seguimiento de cumplimiento por contratista en el rango seleccionado'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {showGroupBadges &&
            compliance.byGroup.map((g) => {
              const style = GROUP_BADGE_STYLES[g.grupo] ?? {
                bg: 'rgba(60, 90, 159, 0.1)',
                color: '#3C5A9F',
                border: 'rgba(60, 90, 159, 0.25)',
              };
              return (
                <span
                  key={g.grupo}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold border"
                  style={{
                    backgroundColor: style.bg,
                    color: style.color,
                    borderColor: style.border,
                  }}
                >
                  <span>{g.grupo}:</span>
                  <span className="tabular-nums">
                    {g.reportedCount}/{g.totalCount}
                  </span>
                </span>
              );
            })}

          <span
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold tabular-nums border"
            style={{
              backgroundColor:
                compliance.percentage === 100
                  ? 'rgba(108, 171, 94, 0.14)'
                  : 'rgba(60, 90, 159, 0.08)',
              borderColor:
                compliance.percentage === 100
                  ? 'rgba(108, 171, 94, 0.35)'
                  : 'rgba(60, 90, 159, 0.25)',
              color:
                compliance.percentage === 100
                  ? 'var(--pluz-success)'
                  : 'var(--pluz-primary)',
            }}
          >
            {compliance.reportedCount}/{compliance.totalCount} contratas · {compliance.percentage}%
          </span>
        </div>
      </div>

      {/* Progress bar */}
      <div className="h-1.5 w-full rounded-full overflow-hidden bg-slate-100">
        <div
          className="h-full rounded-full transition-all duration-300"
          style={{
            width: `${compliance.percentage}%`,
            backgroundColor: compliance.percentage === 100 ? '#6CAB5E' : '#3C5A9F',
          }}
        />
      </div>

      {/* Interactive Contractor Pills */}
      <div className="flex flex-wrap items-center gap-2">
        {sortedItems.map((item) => {
          const isAp = getGroupSchema(item.grupo) === 'AP';
          const metricLabel = item.reported
            ? isAp
              ? `${item.cuadrillasCount} cuadr. · ${item.rowCount} pers.`
              : `${item.cuadrillasCount} cuadr. · ${item.rowCount} reg.`
            : 'Pendiente';
          const accessibleLabel = `${item.contratista} (${item.grupo}): ${metricLabel}`;
          const groupStyle = GROUP_BADGE_STYLES[item.grupo] ?? {
            bg: 'rgba(60, 90, 159, 0.1)',
            color: '#3C5A9F',
            border: 'rgba(60, 90, 159, 0.25)',
          };

          return (
            <button
              key={item.contratista}
              type="button"
              aria-label={accessibleLabel}
              title={
                onDrillDownContrata
                  ? `Clic para ver ${item.contratista} en Consulta de Turnos`
                  : accessibleLabel
              }
              onClick={() => onDrillDownContrata?.(item.contratista)}
              className={`tactile-btn inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border transition-colors ${
                onDrillDownContrata ? 'cursor-pointer hover:brightness-95' : 'cursor-default'
              }`}
              style={{
                backgroundColor: item.reported
                  ? 'rgba(108, 171, 94, 0.12)'
                  : 'rgba(230, 57, 70, 0.08)',
                borderColor: item.reported
                  ? 'rgba(108, 171, 94, 0.35)'
                  : 'rgba(230, 57, 70, 0.3)',
                color: item.reported ? 'var(--pluz-success)' : 'var(--pluz-danger)',
              }}
            >
              {item.reported ? (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              )}
              {showGroupBadges && (
                <span
                  className="px-1.5 py-0.2 rounded text-[10px] font-bold uppercase"
                  style={{
                    backgroundColor: groupStyle.bg,
                    color: groupStyle.color,
                  }}
                >
                  {item.grupo}
                </span>
              )}
              <span>{item.contratista}:</span>
              <span className="tabular-nums font-bold">{metricLabel}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default ComplianceStatusPanel;
