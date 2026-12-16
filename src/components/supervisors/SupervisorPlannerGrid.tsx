import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Check,
  CheckCircle2,
  Eraser,
  Lock,
  Moon,
  Pencil,
  Sun,
  Users,
  X,
} from 'lucide-react';
import {
  createEmptyDayGuardia,
  makeEntryKey,
  type DayGuardia,
  type PlannerBrush,
  type ScheduleDay,
  type ShiftBlock,
  type ShiftCode,
  type SupervisorDayEntry,
  type SupervisorProfile,
  type WeekSegment,
} from '../../types/supervisors';
import {
  applyBlockShiftClick,
  formatLongSpanishDate,
  getBlockCellState,
  validateSupervisorSchedule,
} from '../../utils/supervisorSchedule';

export interface SupervisorPlannerGridProps {
  grupo: string;
  days: ScheduleDay[];
  weeks: WeekSegment[];
  profiles: SupervisorProfile[];
  entriesBySupDate: Record<string, SupervisorDayEntry>;
  guardiasByDate: Record<string, DayGuardia>;
  availableContratas: string[];
  editable: boolean;
  onChangeShift: (supId: string, dateIso: string, nextShift: ShiftCode) => void;
  onChangeProfileCompanies: (supId: string, companies: string[]) => void;
  onChangeDayGuardia: (dateIso: string, patch: Partial<DayGuardia>) => void;
  onApplyGuardiaToWeek?: (weekDays: ScheduleDay[], source: DayGuardia) => void;
  onEditProfile: (profile: SupervisorProfile) => void;
  onValidationMessage?: (msg: string) => void;
}

const BRUSHES: { id: PlannerBrush; label: string; short: string; swatch: string }[] = [
  { id: 'WORK', label: 'Turno (T)', short: 'T', swatch: '#93C5FD' },
  { id: 'FDSO', label: 'Franco (F)', short: 'F', swatch: '#86EFAC' },
  { id: 'VAC', label: 'Vacaciones (V)', short: 'V', swatch: '#FDE047' },
  { id: '', label: 'Borrador', short: '—', swatch: '#E2E8F0' },
];

function shortPersonName(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length <= 1) return name;
  return `${parts[0]} ${parts[1][0]}.`;
}

export function SupervisorPlannerGrid({
  grupo,
  days,
  weeks,
  profiles,
  entriesBySupDate,
  guardiasByDate,
  availableContratas,
  editable,
  onChangeShift,
  onChangeProfileCompanies,
  onChangeDayGuardia,
  onApplyGuardiaToWeek,
  onEditProfile,
  onValidationMessage,
}: SupervisorPlannerGridProps) {
  const [activeBrush, setActiveBrush] = useState<PlannerBrush>('WORK');
  const [isPainting, setIsPainting] = useState(false);
  const [editingGuardiaDate, setEditingGuardiaDate] = useState<string | null>(null);
  const [editingCompaniesSupId, setEditingCompaniesSupId] = useState<string | null>(null);
  const [customCompanyInput, setCustomCompanyInput] = useState('');

  useEffect(() => {
    const stopPainting = () => setIsPainting(false);
    window.addEventListener('mouseup', stopPainting);
    return () => window.removeEventListener('mouseup', stopPainting);
  }, []);

  const activeProfiles = useMemo(
    () =>
      profiles
        .filter((p) => p.activo)
        .sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre)),
    [profiles],
  );

  const inspectors = useMemo(
    () => activeProfiles.filter((p) => p.roles.includes('INSPECTOR')),
    [activeProfiles],
  );

  const referibleCandidates = useMemo(
    () => activeProfiles.filter((p) => p.roles.includes('REFERIBLE') || p.roles.includes('COORDINADOR')),
    [activeProfiles],
  );

  const coordCandidates = useMemo(
    () => activeProfiles.filter((p) => p.roles.includes('COORDINADOR') || p.roles.includes('REFERIBLE')),
    [activeProfiles],
  );

  const profilesById = useMemo(
    () => new Map(profiles.map((p) => [p.id, p])),
    [profiles],
  );

  const validation = useMemo(
    () => validateSupervisorSchedule(profiles, entriesBySupDate, days),
    [profiles, entriesBySupDate, days],
  );

  const weekStartSet = useMemo(() => {
    const set = new Set<string>();
    weeks.forEach((w, idx) => {
      if (idx > 0 && w.days[0]) set.add(w.days[0].iso);
    });
    return set;
  }, [weeks]);

  const handleCellAction = (sup: SupervisorProfile, dateIso: string, block: ShiftBlock) => {
    if (!editable) return;
    const current = entriesBySupDate[makeEntryKey(sup.id, dateIso)]?.shift ?? '';
    const res = applyBlockShiftClick(current, block, activeBrush);
    if (res.rejectedReason) {
      onValidationMessage?.(`${sup.nombre} (${dateIso}): ${res.rejectedReason}`);
      return;
    }
    if (res.next !== current) {
      onChangeShift(sup.id, dateIso, res.next);
    }
  };

  const renderBlockRows = (block: ShiftBlock) => {
    const isMorning = block === 'MORNING';
    const coverageMap = isMorning ? validation.coverageMorning : validation.coverageAfternoon;
    const blockTitle = isMorning
      ? 'TURNO MAÑANA — 08:00 a 16:00 HRS (PE27)'
      : 'TURNO TARDE — 16:00 a 24:00 HRS (PE28)';

    return (
      <>
        <tr>
          <td
            colSpan={days.length + 2}
            className="px-3 py-2 text-xs font-extrabold tracking-wide uppercase border-y"
            style={{
              backgroundColor: isMorning ? 'rgba(251, 193, 64, 0.22)' : 'rgba(60, 90, 159, 0.12)',
              color: isMorning ? '#78350F' : '#1E3A8A',
              borderColor: 'var(--pluz-border)',
            }}
          >
            <div className="inline-flex items-center gap-2">
              {isMorning ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              <span>{blockTitle}</span>
            </div>
          </td>
        </tr>

        {inspectors.length === 0 ? (
          <tr>
            <td
              colSpan={days.length + 2}
              className="px-4 py-6 text-center text-xs"
              style={{ color: 'var(--pluz-muted)' }}
            >
              No hay inspectores activos en este grupo.
            </td>
          </tr>
        ) : (
          inspectors.map((sup) => (
            <tr key={`${block}-${sup.id}`} className="border-b hover:bg-slate-50/70" style={{ borderColor: 'var(--pluz-border)' }}>
              {/* Sticky Col 1: Supervisor */}
              <td className="sticky left-0 z-10 bg-white px-3 py-2 border-r min-w-[175px]" style={{ borderColor: 'var(--pluz-border)' }}>
                <div className="flex items-center justify-between gap-1.5">
                  <div className="min-w-0">
                    <div className="text-xs font-bold truncate" style={{ color: 'var(--pluz-ink)' }}>
                      {sup.nombre}
                    </div>
                    <div className="text-[10px] truncate" style={{ color: 'var(--pluz-muted)' }}>
                      {sup.celular || 'Sin cel.'}
                      {sup.codigo_sap ? ` · ${sup.codigo_sap}` : ''}
                    </div>
                  </div>
                  {editable && (
                    <button
                      type="button"
                      onClick={() => onEditProfile(sup)}
                      className="p-1 rounded hover:bg-slate-100 text-slate-400 hover:text-slate-700 cursor-pointer shrink-0"
                      title={`Editar o quitar perfil de ${sup.nombre}`}
                      aria-label={`Editar ${sup.nombre}`}
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </td>

              {/* Sticky Col 2: Empresas */}
              <td
                className="sticky left-[175px] z-10 bg-white px-2.5 py-2 border-r min-w-[155px] max-w-[190px]"
                style={{ borderColor: 'var(--pluz-border)' }}
              >
                <div className="flex flex-wrap items-center gap-1">
                  {sup.empresas.length === 0 ? (
                    <span className="text-[10px] text-slate-400">Sin empresas</span>
                  ) : (
                    sup.empresas.map((emp) => (
                      <span
                        key={emp}
                        className="px-1.5 py-0.5 rounded text-[10px] font-bold border"
                        style={{
                          backgroundColor: '#F1F5F9',
                          color: '#334155',
                          borderColor: '#CBD5E1',
                        }}
                      >
                        {emp}
                      </span>
                    ))
                  )}
                  {editable && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingCompaniesSupId(sup.id);
                        setCustomCompanyInput('');
                      }}
                      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-semibold border hover:bg-blue-50 cursor-pointer"
                      style={{
                        borderColor: 'rgba(60, 90, 159, 0.35)',
                        color: 'var(--pluz-primary)',
                      }}
                      title="Asignar empresas"
                      aria-label={`Asignar empresas a ${sup.nombre}`}
                    >
                      <Building2 className="w-2.5 h-2.5" />
                      <span>Editar</span>
                    </button>
                  )}
                </div>
              </td>

              {/* Day cells */}
              {days.map((d) => {
                const shift = entriesBySupDate[makeEntryKey(sup.id, d.iso)]?.shift ?? '';
                const cellState = getBlockCellState(shift, block);
                const isSep = weekStartSet.has(d.iso);
                const hasWarn = validation.cellWarnings.has(makeEntryKey(sup.id, d.iso));

                let bg = '#FFFFFF';
                let fg = '#94A3B8';
                if (cellState.blocked) {
                  bg = 'repeating-linear-gradient(135deg, #F1F5F9, #F1F5F9 4px, #E2E8F0 4px, #E2E8F0 8px)';
                  fg = '#94A3B8';
                } else if (cellState.mark === 'T') {
                  bg = isMorning ? '#DBEAFE' : '#EDE9FE';
                  fg = isMorning ? '#1E40AF' : '#5B21B6';
                } else if (cellState.mark === 'F') {
                  bg = '#DCFCE7';
                  fg = '#166534';
                } else if (cellState.mark === 'V') {
                  bg = '#FEF08A';
                  fg = '#854D0E';
                }

                return (
                  <td
                    key={d.iso}
                    data-testid={`cell-${block}-${sup.id}-${d.iso}`}
                    aria-disabled={cellState.blocked || !editable ? 'true' : 'false'}
                    onMouseDown={(e) => {
                      if (!editable) return;
                      e.preventDefault();
                      setIsPainting(true);
                      handleCellAction(sup, d.iso, block);
                    }}
                    onMouseEnter={() => {
                      if (editable && isPainting) {
                        handleCellAction(sup, d.iso, block);
                      }
                    }}
                    title={
                      cellState.blocked
                        ? `${sup.nombre} · ${d.iso}: ${cellState.reason}`
                        : `${sup.nombre} · ${d.iso}: ${cellState.mark || 'Sin asignar'}`
                    }
                    className={`text-center text-xs font-extrabold select-none h-9 min-w-[34px] border-r transition-colors ${
                      isSep ? 'border-l-2 border-l-slate-400' : ''
                    } ${
                      editable
                        ? cellState.blocked
                          ? 'cursor-not-allowed'
                          : 'cursor-pointer hover:brightness-95'
                        : 'cursor-default'
                    }`}
                    style={{
                      background: bg,
                      color: fg,
                      borderColor: 'var(--pluz-border)',
                      boxShadow: hasWarn ? 'inset 0 0 0 2px #E63946' : undefined,
                    }}
                  >
                    {cellState.blocked ? (
                      <Lock className="w-3 h-3 mx-auto opacity-55" />
                    ) : (
                      cellState.mark || ''
                    )}
                  </td>
                );
              })}
            </tr>
          ))
        )}

        {/* Coverage Row */}
        <tr className="border-b bg-slate-50" style={{ borderColor: 'var(--pluz-border)' }}>
          <td
            colSpan={2}
            className="sticky left-0 z-10 bg-slate-50 px-3 py-1.5 text-[11px] font-bold border-r"
            style={{ color: 'var(--pluz-muted)', borderColor: 'var(--pluz-border)' }}
          >
            Cobertura {isMorning ? 'Mañana' : 'Tarde'}
          </td>
          {days.map((d) => {
            const count = coverageMap[d.iso] ?? 0;
            const isSep = weekStartSet.has(d.iso);
            return (
              <td
                key={d.iso}
                className={`text-center text-[11px] font-extrabold py-1 border-r ${
                  isSep ? 'border-l-2 border-l-slate-400' : ''
                }`}
                style={{
                  borderColor: 'var(--pluz-border)',
                  backgroundColor: count === 0 ? '#FEE2E2' : '#ECFDF5',
                  color: count === 0 ? '#B91C1C' : '#15803D',
                }}
              >
                {count}
              </td>
            );
          })}
        </tr>
      </>
    );
  };

  const activeGuardiaDay = editingGuardiaDate
    ? guardiasByDate[editingGuardiaDate] ?? createEmptyDayGuardia(editingGuardiaDate, grupo)
    : null;

  const activeGuardiaWeek = editingGuardiaDate
    ? weeks.find((w) => w.days.some((d) => d.iso === editingGuardiaDate)) ?? null
    : null;

  const editingCompaniesSup = editingCompaniesSupId
    ? profilesById.get(editingCompaniesSupId) ?? null
    : null;

  const allCompanyOptions = useMemo(() => {
    const set = new Set<string>(availableContratas);
    for (const p of profiles) {
      for (const e of p.empresas) set.add(e);
    }
    return Array.from(set).filter(Boolean).sort((a, b) => a.localeCompare(b));
  }, [availableContratas, profiles]);

  return (
    <div className="space-y-4">
      {/* Brush Palette (only in PLANNER mode) */}
      {editable && (
        <div
          className="rounded-xl border bg-white px-3.5 py-2.5 flex flex-wrap items-center gap-2"
          style={{ borderColor: 'var(--pluz-border)' }}
        >
          <span className="text-xs font-bold mr-1" style={{ color: 'var(--pluz-muted)' }}>
            Pincel activo:
          </span>
          {BRUSHES.map((b) => {
            const selected = activeBrush === b.id;
            return (
              <button
                key={b.id || 'clear'}
                type="button"
                onClick={() => setActiveBrush(b.id)}
                className="tactile-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer"
                style={{
                  backgroundColor: selected ? 'var(--pluz-primary)' : '#FFFFFF',
                  color: selected ? '#FFFFFF' : 'var(--pluz-ink)',
                  borderColor: selected ? 'var(--pluz-primary)' : 'var(--pluz-border)',
                }}
              >
                {b.id === '' ? (
                  <Eraser className="w-3.5 h-3.5" />
                ) : (
                  <span
                    className="w-3 h-3 rounded-sm border border-black/15"
                    style={{ backgroundColor: b.swatch }}
                  />
                )}
                <span>{b.label}</span>
              </button>
            );
          })}
          <span className="text-[11px] ml-auto hidden md:inline" style={{ color: 'var(--pluz-muted)' }}>
            Haz clic o arrastra sobre las celdas. Si ya está en Tarde, Mañana se bloquea automáticamente.
          </span>
        </div>
      )}

      {/* Main Grid Table */}
      <div
        className="rounded-xl border bg-white shadow-xs overflow-hidden"
        style={{ borderColor: 'var(--pluz-border)' }}
      >
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead>
              {/* Row 1: Weeks */}
              <tr style={{ backgroundColor: '#2B4D9B', color: '#FFFFFF' }}>
                <th
                  className="sticky left-0 z-20 px-3 py-2 text-left font-bold border-r"
                  style={{ backgroundColor: '#2B4D9B', borderColor: 'rgba(255,255,255,0.2)' }}
                >
                  Supervisor
                </th>
                <th
                  className="sticky left-[175px] z-20 px-2.5 py-2 text-left font-bold border-r"
                  style={{ backgroundColor: '#2B4D9B', borderColor: 'rgba(255,255,255,0.2)' }}
                >
                  Empresas
                </th>
                {weeks.map((w, wi) => (
                  <th
                    key={w.key}
                    colSpan={w.days.length}
                    className={`px-2 py-2 text-center font-bold tracking-wider uppercase ${
                      wi > 0 ? 'border-l-2 border-l-white/50' : ''
                    }`}
                  >
                    {w.label}
                  </th>
                ))}
              </tr>

              {/* Row 2: Days */}
              <tr className="border-b bg-slate-50" style={{ borderColor: 'var(--pluz-border)' }}>
                <th
                  className="sticky left-0 z-20 bg-slate-50 px-3 py-1.5 text-left text-[11px] font-semibold border-r"
                  style={{ color: 'var(--pluz-muted)', borderColor: 'var(--pluz-border)' }}
                >
                  Inspector / Cel.
                </th>
                <th
                  className="sticky left-[175px] z-20 bg-slate-50 px-2.5 py-1.5 text-left text-[11px] font-semibold border-r"
                  style={{ color: 'var(--pluz-muted)', borderColor: 'var(--pluz-border)' }}
                >
                  Asignación
                </th>
                {days.map((d) => {
                  const isSep = weekStartSet.has(d.iso);
                  return (
                    <th
                      key={d.iso}
                      className={`px-1 py-1.5 text-center border-r min-w-[34px] ${
                        isSep ? 'border-l-2 border-l-slate-400' : ''
                      }`}
                      style={{
                        borderColor: 'var(--pluz-border)',
                        backgroundColor: d.isWeekend ? '#FEF3C7' : '#F8FAFC',
                        color: d.isWeekend ? '#92400E' : '#334155',
                      }}
                    >
                      <div className="font-extrabold leading-tight">{d.dayNum}</div>
                      <div className="text-[10px] font-semibold opacity-80">{d.dow}</div>
                    </th>
                  );
                })}
              </tr>

              {/* Row 3: Daily Referible */}
              <tr className="border-b" style={{ borderColor: 'var(--pluz-border)', backgroundColor: '#EEF3FB' }}>
                <th
                  colSpan={2}
                  className="sticky left-0 z-20 px-3 py-1.5 text-left text-[11px] font-bold border-r"
                  style={{
                    backgroundColor: '#EEF3FB',
                    color: '#1E3A8A',
                    borderColor: 'var(--pluz-border)',
                  }}
                >
                  Referible (19:00 - 07:00)
                </th>
                {days.map((d) => {
                  const g = guardiasByDate[d.iso];
                  const names = (g?.referible_ids ?? [])
                    .map((id) => profilesById.get(id)?.nombre)
                    .filter((n): n is string => Boolean(n));
                  const isSep = weekStartSet.has(d.iso);
                  return (
                    <td
                      key={d.iso}
                      onClick={() => editable && setEditingGuardiaDate(d.iso)}
                      title={
                        names.length > 0
                          ? `Referible ${d.iso}: ${names.join(', ')}`
                          : `Sin referible el ${d.iso}${editable ? ' (clic para asignar)' : ''}`
                      }
                      className={`px-1 py-1.5 text-center text-[10px] font-bold border-r truncate max-w-[54px] ${
                        isSep ? 'border-l-2 border-l-slate-400' : ''
                      } ${editable ? 'cursor-pointer hover:bg-blue-100' : ''}`}
                      style={{ borderColor: 'var(--pluz-border)', color: '#1E3A8A' }}
                    >
                      {names.length > 0 ? shortPersonName(names[0]) : '—'}
                    </td>
                  );
                })}
              </tr>

              {/* Row 4: Daily Coordinación */}
              <tr className="border-b" style={{ borderColor: 'var(--pluz-border)', backgroundColor: '#F0FDF4' }}>
                <th
                  colSpan={2}
                  className="sticky left-0 z-20 px-3 py-1.5 text-left text-[11px] font-bold border-r"
                  style={{
                    backgroundColor: '#F0FDF4',
                    color: '#166534',
                    borderColor: 'var(--pluz-border)',
                  }}
                >
                  Coordinación (07:00 - 19:00)
                </th>
                {days.map((d) => {
                  const g = guardiasByDate[d.iso];
                  const names = (g?.coordinacion_ids ?? [])
                    .map((id) => profilesById.get(id)?.nombre)
                    .filter((n): n is string => Boolean(n));
                  const isSep = weekStartSet.has(d.iso);
                  return (
                    <td
                      key={d.iso}
                      onClick={() => editable && setEditingGuardiaDate(d.iso)}
                      title={
                        names.length > 0
                          ? `Coordinación ${d.iso}: ${names.join(', ')}`
                          : `Sin coordinación el ${d.iso}${editable ? ' (clic para asignar)' : ''}`
                      }
                      className={`px-1 py-1.5 text-center text-[10px] font-bold border-r truncate max-w-[54px] ${
                        isSep ? 'border-l-2 border-l-slate-400' : ''
                      } ${editable ? 'cursor-pointer hover:bg-emerald-100' : ''}`}
                      style={{ borderColor: 'var(--pluz-border)', color: '#166534' }}
                    >
                      {names.length > 0
                        ? names.length === 1
                          ? shortPersonName(names[0])
                          : `${shortPersonName(names[0])} +${names.length - 1}`
                        : '—'}
                    </td>
                  );
                })}
              </tr>
            </thead>

            <tbody>
              {renderBlockRows('MORNING')}
              {renderBlockRows('AFTERNOON')}
            </tbody>
          </table>
        </div>
      </div>

      {/* Validation Summary */}
      <div
        className="rounded-xl border bg-white p-4"
        style={{ borderColor: 'var(--pluz-border)' }}
      >
        <div className="flex items-center gap-2 mb-2.5">
          {validation.alerts.length === 0 ? (
            <CheckCircle2 className="w-4 h-4" style={{ color: 'var(--pluz-success)' }} />
          ) : (
            <AlertTriangle className="w-4 h-4" style={{ color: 'var(--pluz-danger)' }} />
          )}
          <h3 className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--pluz-ink)' }}>
            Validación de cobertura y descansos ({validation.alerts.length})
          </h3>
        </div>
        {validation.alerts.length === 0 ? (
          <p className="text-xs" style={{ color: 'var(--pluz-muted)' }}>
            Sin conflictos detectados: cobertura completa en Mañana y Tarde, y sin descansos menores a 12h.
          </p>
        ) : (
          <div className="space-y-1.5">
            {validation.alerts.slice(0, 6).map((a, idx) => (
              <div
                key={idx}
                className="px-3 py-2 rounded-lg text-xs border"
                style={{
                  backgroundColor: a.level === 'danger' ? '#FEF2F2' : '#FFFBEB',
                  borderColor: a.level === 'danger' ? '#FECACA' : '#FDE68A',
                  color: a.level === 'danger' ? '#991B1B' : '#92400E',
                }}
              >
                <strong>{a.title}:</strong> {a.detail}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Modal: Edit Daily Referible & Coordinación */}
      {editable && editingGuardiaDate && activeGuardiaDay && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45"
          role="dialog"
          aria-modal="true"
          aria-label="Editar Referible y Coordinación del día"
        >
          <div
            className="modal-surface w-full max-w-md rounded-2xl bg-white border shadow-2xl overflow-hidden"
            style={{ borderColor: 'var(--pluz-border)' }}
          >
            <div
              className="px-5 py-3.5 border-b flex items-center justify-between"
              style={{ borderColor: 'var(--pluz-border)' }}
            >
              <div>
                <h4 className="text-sm font-bold" style={{ color: 'var(--pluz-ink)' }}>
                  Guardia del día
                </h4>
                <p className="text-[11px]" style={{ color: 'var(--pluz-muted)' }}>
                  {formatLongSpanishDate(editingGuardiaDate)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingGuardiaDate(null)}
                className="p-1 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {/* Referible */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-bold text-slate-700">Referible</span>
                  <input
                    type="text"
                    value={activeGuardiaDay.referible_horario}
                    onChange={(e) =>
                      onChangeDayGuardia(editingGuardiaDate, { referible_horario: e.target.value })
                    }
                    className="w-28 px-2 py-1 text-[11px] rounded border text-center"
                    style={{ borderColor: 'var(--pluz-border)' }}
                    aria-label="Horario referible"
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {referibleCandidates.map((p) => {
                    const selected = activeGuardiaDay.referible_ids.includes(p.id);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          const next = selected
                            ? activeGuardiaDay.referible_ids.filter((id) => id !== p.id)
                            : [...activeGuardiaDay.referible_ids, p.id];
                          onChangeDayGuardia(editingGuardiaDate, { referible_ids: next });
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold border cursor-pointer"
                        style={{
                          backgroundColor: selected ? 'var(--pluz-primary)' : '#FFFFFF',
                          color: selected ? '#FFFFFF' : '#334155',
                          borderColor: selected ? 'var(--pluz-primary)' : 'var(--pluz-border)',
                        }}
                      >
                        {selected && <Check className="w-3 h-3" />}
                        <span>{p.nombre}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Coordinación */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-bold text-slate-700">Coordinación</span>
                  <input
                    type="text"
                    value={activeGuardiaDay.coordinacion_horario}
                    onChange={(e) =>
                      onChangeDayGuardia(editingGuardiaDate, {
                        coordinacion_horario: e.target.value,
                      })
                    }
                    className="w-28 px-2 py-1 text-[11px] rounded border text-center"
                    style={{ borderColor: 'var(--pluz-border)' }}
                    aria-label="Horario coordinación"
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {coordCandidates.map((p) => {
                    const selected = activeGuardiaDay.coordinacion_ids.includes(p.id);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          const next = selected
                            ? activeGuardiaDay.coordinacion_ids.filter((id) => id !== p.id)
                            : [...activeGuardiaDay.coordinacion_ids, p.id];
                          onChangeDayGuardia(editingGuardiaDate, { coordinacion_ids: next });
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold border cursor-pointer"
                        style={{
                          backgroundColor: selected ? 'var(--pluz-success)' : '#FFFFFF',
                          color: selected ? '#FFFFFF' : '#334155',
                          borderColor: selected ? 'var(--pluz-success)' : 'var(--pluz-border)',
                        }}
                      >
                        {selected && <Check className="w-3 h-3" />}
                        <span>{p.nombre}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div
                className="pt-3 border-t flex items-center justify-between gap-2"
                style={{ borderColor: 'var(--pluz-border)' }}
              >
                {activeGuardiaWeek && onApplyGuardiaToWeek ? (
                  <button
                    type="button"
                    onClick={() => {
                      onApplyGuardiaToWeek(activeGuardiaWeek.days, activeGuardiaDay);
                      setEditingGuardiaDate(null);
                    }}
                    className="tactile-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer hover:bg-slate-50"
                    style={{ borderColor: 'var(--pluz-border)', color: 'var(--pluz-primary)' }}
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>Aplicar a {activeGuardiaWeek.label}</span>
                  </button>
                ) : (
                  <span />
                )}

                <button
                  type="button"
                  onClick={() => setEditingGuardiaDate(null)}
                  className="tactile-btn px-4 py-1.5 rounded-lg text-xs font-semibold text-white cursor-pointer"
                  style={{ backgroundColor: 'var(--pluz-primary)' }}
                >
                  Listo
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Quick Edit Companies for a Supervisor */}
      {editable && editingCompaniesSup && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45"
          role="dialog"
          aria-modal="true"
          aria-label={`Empresas supervisadas por ${editingCompaniesSup.nombre}`}
        >
          <div
            className="modal-surface w-full max-w-md rounded-2xl bg-white border shadow-2xl overflow-hidden"
            style={{ borderColor: 'var(--pluz-border)' }}
          >
            <div
              className="px-5 py-3.5 border-b flex items-center justify-between"
              style={{ borderColor: 'var(--pluz-border)' }}
            >
              <h4 className="text-sm font-bold" style={{ color: 'var(--pluz-ink)' }}>
                Empresas — {editingCompaniesSup.nombre}
              </h4>
              <button
                type="button"
                onClick={() => setEditingCompaniesSupId(null)}
                className="p-1 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="flex flex-wrap gap-1.5">
                {allCompanyOptions.map((emp) => {
                  const selected = editingCompaniesSup.empresas.includes(emp);
                  return (
                    <button
                      key={emp}
                      type="button"
                      onClick={() => {
                        const next = selected
                          ? editingCompaniesSup.empresas.filter((c) => c !== emp)
                          : [...editingCompaniesSup.empresas, emp];
                        onChangeProfileCompanies(editingCompaniesSup.id, next);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-bold border cursor-pointer"
                      style={{
                        backgroundColor: selected ? 'var(--pluz-primary)' : '#F8FAFC',
                        color: selected ? '#FFFFFF' : '#475569',
                        borderColor: selected ? 'var(--pluz-primary)' : '#CBD5E1',
                      }}
                    >
                      {selected && <Check className="w-3 h-3" />}
                      <span>{emp}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={customCompanyInput}
                  onChange={(e) => setCustomCompanyInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      const clean = customCompanyInput.trim().toUpperCase();
                      if (clean && !editingCompaniesSup.empresas.includes(clean)) {
                        onChangeProfileCompanies(editingCompaniesSup.id, [
                          ...editingCompaniesSup.empresas,
                          clean,
                        ]);
                      }
                      setCustomCompanyInput('');
                    }
                  }}
                  placeholder="Agregar otra empresa..."
                  className="flex-1 px-3 py-1.5 text-xs rounded-lg border outline-none"
                  style={{ borderColor: 'var(--pluz-border)' }}
                />
                <button
                  type="button"
                  onClick={() => {
                    const clean = customCompanyInput.trim().toUpperCase();
                    if (clean && !editingCompaniesSup.empresas.includes(clean)) {
                      onChangeProfileCompanies(editingCompaniesSup.id, [
                        ...editingCompaniesSup.empresas,
                        clean,
                      ]);
                    }
                    setCustomCompanyInput('');
                  }}
                  className="tactile-btn px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer"
                  style={{ borderColor: 'var(--pluz-border)', color: 'var(--pluz-ink)' }}
                >
                  Añadir
                </button>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setEditingCompaniesSupId(null)}
                  className="tactile-btn px-4 py-1.5 rounded-lg text-xs font-semibold text-white cursor-pointer"
                  style={{ backgroundColor: 'var(--pluz-primary)' }}
                >
                  Listo
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default SupervisorPlannerGrid;
