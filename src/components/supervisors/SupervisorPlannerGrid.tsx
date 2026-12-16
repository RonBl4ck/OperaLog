import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  Eraser,
  Lock,
  MessageCircle,
  Moon,
  Pencil,
  Search,
  Sun,
  Users,
  X,
} from 'lucide-react';
import {
  COORD_SLOT_IDS,
  createEmptyDayGuardia,
  DEFAULT_COORDINACION_HORARIO,
  makeEntryKey,
  type ActivePlannerTool,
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
  applyCompanyBrushToCoordSlot,
  applyCompanyBrushToEntry,
  formatLongSpanishDate,
  getBlockCellState,
  getContrataColor,
  resolveDayCoordinators,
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
  onChangeEntryCompanies: (supId: string, dateIso: string, nextCompanies: string[]) => void;
  onChangeCoordSlot?: (slotIndex: 0 | 1, dateIso: string, coordId: string) => void;
  onApplyCoordSlotToWeek?: (
    slotIndex: 0 | 1,
    weekDays: ScheduleDay[],
    coordId: string,
    horario: string,
  ) => void;
  onChangeDayGuardia: (dateIso: string, patch: Partial<DayGuardia>) => void;
  onApplyGuardiaToWeek?: (weekDays: ScheduleDay[], source: DayGuardia) => void;
  onEditProfile: (profile: SupervisorProfile) => void;
  onValidationMessage?: (msg: string) => void;
}

const BRUSHES: { id: PlannerBrush; label: string; short: string; swatch: string }[] = [
  { id: 'WORK', label: 'Turno (T)', short: 'T', swatch: '#93C5FD' },
  { id: 'FDSO', label: 'Franco (F)', short: 'F', swatch: '#86EFAC' },
  { id: 'VAC', label: 'Vacaciones (V)', short: 'V', swatch: '#FDE047' },
  { id: 'COMP', label: 'Compensatorio (C)', short: 'C', swatch: '#FDBA74' },
  { id: '', label: 'Borrador', short: '—', swatch: '#E2E8F0' },
];

function shortPersonName(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length <= 1) return name;
  return `${parts[0]} ${parts[1][0]}.`;
}

function formatPhoneDigits(phone: string): string {
  return phone.replace(/\D+/g, '');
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
  onChangeEntryCompanies,
  onChangeCoordSlot,
  onApplyCoordSlotToWeek,
  onChangeDayGuardia,
  onApplyGuardiaToWeek,
  onEditProfile,
  onValidationMessage,
}: SupervisorPlannerGridProps) {
  const [activeTool, setActiveTool] = useState<ActivePlannerTool>({
    kind: 'SHIFT',
    brush: 'WORK',
  });
  const [isPainting, setIsPainting] = useState(false);
  const companyDragModeRef = useRef<'add' | 'remove'>('add');
  const [editingGuardiaDate, setEditingGuardiaDate] = useState<string | null>(null);
  const [editingCoordSlot, setEditingCoordSlot] = useState<{
    slotIndex: 0 | 1;
    dateIso: string;
  } | null>(null);
  const [inspectorDropdownOpen, setInspectorDropdownOpen] = useState(false);
  const [inspectorSearch, setInspectorSearch] = useState('');
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const stopPainting = () => setIsPainting(false);
    window.addEventListener('mouseup', stopPainting);
    return () => window.removeEventListener('mouseup', stopPainting);
  }, []);

  useEffect(() => {
    if (!inspectorDropdownOpen) return;
    const handleOutsideClick = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setInspectorDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [inspectorDropdownOpen]);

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

  const assignedInspectorIdsInRange = useMemo(() => {
    const set = new Set<string>();
    for (const sup of inspectors) {
      if (days.some((d) => (entriesBySupDate[makeEntryKey(sup.id, d.iso)]?.shift ?? '') !== '')) {
        set.add(sup.id);
      }
    }
    return set;
  }, [inspectors, days, entriesBySupDate]);

  const rangeKey = `${grupo}|${days[0]?.iso ?? ''}|${days[days.length - 1]?.iso ?? ''}`;
  const [selectedInspectorIds, setSelectedInspectorIds] = useState<Set<string>>(
    () => new Set(assignedInspectorIdsInRange),
  );
  const lastRangeKeyRef = useRef(rangeKey);
  const prevInspectorIdsRef = useRef<Set<string>>(new Set(inspectors.map((i) => i.id)));

  useEffect(() => {
    if (lastRangeKeyRef.current !== rangeKey) {
      lastRangeKeyRef.current = rangeKey;
      setSelectedInspectorIds(new Set(assignedInspectorIdsInRange));
      prevInspectorIdsRef.current = new Set(inspectors.map((i) => i.id));
      return;
    }
    // Auto-select any newly created inspector profile while editing
    const prevSet = prevInspectorIdsRef.current;
    const newlyAdded = inspectors.filter((i) => !prevSet.has(i.id)).map((i) => i.id);
    prevInspectorIdsRef.current = new Set(inspectors.map((i) => i.id));
    if (newlyAdded.length > 0) {
      setSelectedInspectorIds((prev) => {
        const next = new Set(prev);
        newlyAdded.forEach((id) => next.add(id));
        return next;
      });
    }
  }, [rangeKey, assignedInspectorIdsInRange, inspectors]);

  const visibleInspectorsInEditor = useMemo(
    () =>
      inspectors.filter(
        (sup) => selectedInspectorIds.has(sup.id) || assignedInspectorIdsInRange.has(sup.id),
      ),
    [inspectors, selectedInspectorIds, assignedInspectorIdsInRange],
  );

  const getInspectorsForBlock = (block: ShiftBlock): SupervisorProfile[] => {
    if (editable) return visibleInspectorsInEditor;
    return inspectors.filter((sup) => {
      let hasMorning = false;
      let hasAfternoon = false;
      let hasOff = false;
      for (const d of days) {
        const shift = entriesBySupDate[makeEntryKey(sup.id, d.iso)]?.shift ?? '';
        if (shift === 'PE27' || shift === 'PE21') hasMorning = true;
        else if (shift === 'PE28') hasAfternoon = true;
        else if (shift === 'FDSO' || shift === 'VAC' || shift === 'COMP') hasOff = true;
      }
      if (block === 'MORNING') {
        return hasMorning || (!hasAfternoon && hasOff);
      }
      return hasAfternoon;
    });
  };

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

  const handleCellAction = (
    sup: SupervisorProfile,
    dateIso: string,
    block: ShiftBlock,
    isDrag = false,
    dragCompanyMode?: 'add' | 'remove',
  ) => {
    if (!editable) return;
    const entryKey = makeEntryKey(sup.id, dateIso);
    const entry = entriesBySupDate[entryKey];

    if (activeTool.kind === 'SHIFT') {
      const current = entry?.shift ?? '';
      const res = applyBlockShiftClick(current, block, activeTool.brush);
      if (res.rejectedReason) {
        if (!isDrag) {
          onValidationMessage?.(`${sup.nombre} (${dateIso}): ${res.rejectedReason}`);
        }
        return;
      }
      if (res.next !== current) {
        onChangeShift(sup.id, dateIso, res.next);
      }
      return;
    }

    const mode =
      activeTool.kind === 'CLEAR_COMPANIES'
        ? 'clear'
        : dragCompanyMode ?? companyDragModeRef.current;
    const company = activeTool.kind === 'COMPANY' ? activeTool.company : null;
    const res = applyCompanyBrushToEntry(entry, block, company, mode);
    if (res.rejectedReason) {
      if (!isDrag) {
        onValidationMessage?.(`${sup.nombre} (${dateIso}): ${res.rejectedReason}`);
      }
      return;
    }
    if (res.changed) {
      onChangeEntryCompanies(sup.id, dateIso, res.nextCompanies);
    }
  };

  const handleCoordCellAction = (
    slotIndex: 0 | 1,
    dateIso: string,
    isDrag = false,
    dragCompanyMode?: 'add' | 'remove',
  ) => {
    if (!editable) return;
    if (activeTool.kind === 'SHIFT') {
      if (!isDrag) {
        setEditingCoordSlot({ slotIndex, dateIso });
      }
      return;
    }

    const slotId = COORD_SLOT_IDS[slotIndex];
    const slotKey = makeEntryKey(slotId, dateIso);
    const slotEntry = entriesBySupDate[slotKey];
    const g = guardiasByDate[dateIso];
    const coordId = (slotEntry?.shift || g?.coordinacion_ids[slotIndex] || '').trim();
    const mode =
      activeTool.kind === 'CLEAR_COMPANIES'
        ? 'clear'
        : dragCompanyMode ?? companyDragModeRef.current;
    const company = activeTool.kind === 'COMPANY' ? activeTool.company : null;
    const res = applyCompanyBrushToCoordSlot(slotEntry, coordId, company, mode);
    if (res.rejectedReason) {
      if (!isDrag) {
        onValidationMessage?.(`Coordinación ${slotIndex + 1} (${dateIso}): ${res.rejectedReason}`);
      }
      return;
    }
    if (res.changed) {
      onChangeEntryCompanies(slotId, dateIso, res.nextCompanies);
    }
  };

  const renderBlockRows = (block: ShiftBlock) => {
    const isMorning = block === 'MORNING';
    const coverageMap = isMorning ? validation.coverageMorning : validation.coverageAfternoon;
    const blockTitle = isMorning
      ? 'TURNO MAÑANA — 08:00 a 16:00 HRS (PE27)'
      : 'TURNO TARDE — 16:00 a 24:00 HRS (PE28)';
    const blockInspectors = getInspectorsForBlock(block);

    return (
      <>
        <tr>
          <td
            colSpan={days.length + 1}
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

        {blockInspectors.length === 0 ? (
          <tr>
            <td
              colSpan={days.length + 1}
              className="px-4 py-6 text-center text-xs"
              style={{ color: 'var(--pluz-muted)' }}
            >
              {editable
                ? inspectors.length === 0
                  ? 'No hay inspectores activos en este grupo.'
                  : 'Usa el desplegable «Inspectores» arriba para elegir con quiénes planificar este rango.'
                : 'Sin inspectores asignados en este turno para el rango seleccionado.'}
            </td>
          </tr>
        ) : (
          blockInspectors.map((sup) => (
            <tr key={`${block}-${sup.id}`} className="border-b hover:bg-slate-50/70" style={{ borderColor: 'var(--pluz-border)' }}>
              {/* Sticky Col 1: Supervisor */}
              <td className="sticky left-0 z-10 bg-white px-3 py-2 border-r min-w-[175px]" style={{ borderColor: 'var(--pluz-border)' }}>
                <div className="flex items-center justify-between gap-1.5">
                  <div className="min-w-0">
                    <div className="text-xs font-bold truncate" style={{ color: 'var(--pluz-ink)' }}>
                      {sup.nombre}
                    </div>
                    <div className="text-[10px] truncate flex items-center gap-1" style={{ color: 'var(--pluz-muted)' }}>
                      {!editable && formatPhoneDigits(sup.celular) ? (
                        <a
                          href={`https://wa.me/51${formatPhoneDigits(sup.celular)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-semibold text-emerald-700 hover:underline"
                          title={`Abrir chat de WhatsApp (${sup.celular})`}
                        >
                          <MessageCircle className="w-2.5 h-2.5 shrink-0" />
                          <span className="tabular-nums">{sup.celular}</span>
                        </a>
                      ) : (
                        <span>{sup.celular || 'Sin cel.'}</span>
                      )}
                      {sup.codigo_sap ? <span>· {sup.codigo_sap}</span> : null}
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

              {/* Day cells */}
              {days.map((d) => {
                const entry = entriesBySupDate[makeEntryKey(sup.id, d.iso)];
                const shift = entry?.shift ?? '';
                const cellState = getBlockCellState(shift, block);
                const entryEmpresas = cellState.mark === 'T' ? (entry?.empresas ?? []) : [];
                const isSep = weekStartSet.has(d.iso);
                const hasWarn = validation.cellWarnings.has(makeEntryKey(sup.id, d.iso));
                const activeCompanyHighlighted =
                  editable &&
                  activeTool.kind === 'COMPANY' &&
                  entryEmpresas.includes(activeTool.company);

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
                } else if (cellState.mark === 'C') {
                  bg = '#FFEDD5';
                  fg = '#9A3412';
                }

                const tooltipText = cellState.blocked
                  ? `${sup.nombre} · ${d.iso}: ${cellState.reason}`
                  : entryEmpresas.length > 0
                    ? `${sup.nombre} · ${d.iso}: ${cellState.mark} — ${entryEmpresas.join(', ')}`
                    : `${sup.nombre} · ${d.iso}: ${cellState.mark || 'Sin asignar'}`;

                return (
                  <td
                    key={d.iso}
                    data-testid={`cell-${block}-${sup.id}-${d.iso}`}
                    aria-disabled={cellState.blocked || !editable ? 'true' : 'false'}
                    onMouseDown={(e) => {
                      if (!editable) return;
                      e.preventDefault();
                      setIsPainting(true);
                      let dragMode: 'add' | 'remove' | undefined;
                      if (activeTool.kind === 'COMPANY') {
                        dragMode = entryEmpresas.includes(activeTool.company) ? 'remove' : 'add';
                        companyDragModeRef.current = dragMode;
                      }
                      handleCellAction(sup, d.iso, block, false, dragMode);
                    }}
                    onMouseEnter={() => {
                      if (editable && isPainting) {
                        handleCellAction(sup, d.iso, block, true);
                      }
                    }}
                    title={tooltipText}
                    className={`text-center text-xs font-extrabold select-none h-10 min-w-[36px] border-r transition-colors px-0.5 ${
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
                      boxShadow: hasWarn
                        ? 'inset 0 0 0 2px #E63946'
                        : activeCompanyHighlighted && activeTool.kind === 'COMPANY'
                          ? `inset 0 0 0 2px ${getContrataColor(activeTool.company)}`
                          : undefined,
                    }}
                  >
                    {cellState.blocked ? (
                      <Lock className="w-3 h-3 mx-auto opacity-55" />
                    ) : (
                      <div className="flex flex-col items-center justify-center gap-0.5 leading-none">
                        <span>{cellState.mark || ''}</span>
                        {entryEmpresas.length > 0 && (
                          <div
                            data-testid={`dots-${block}-${sup.id}-${d.iso}`}
                            className="flex flex-wrap items-center justify-center gap-0.5 max-w-[30px]"
                          >
                            {entryEmpresas.map((emp) => (
                              <span
                                key={emp}
                                className="w-2 h-2 rounded-full shrink-0 border border-white/80 shadow-2xs"
                                style={{ backgroundColor: getContrataColor(emp) }}
                                title={emp}
                              />
                            ))}
                          </div>
                        )}
                      </div>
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

  const activeCoordSlotWeek = editingCoordSlot
    ? weeks.find((w) => w.days.some((d) => d.iso === editingCoordSlot.dateIso)) ?? null
    : null;

  const filteredDropdownInspectors = useMemo(() => {
    const q = inspectorSearch.trim().toLowerCase();
    if (!q) return inspectors;
    return inspectors.filter((p) => p.nombre.toLowerCase().includes(q));
  }, [inspectors, inspectorSearch]);

  const isCompactWeekView = days.length <= 7;

  const guardiaContactsInRange = useMemo(() => {
    const map = new Map<
      string,
      { profile: SupervisorProfile; isReferible: boolean; isCoordinador: boolean }
    >();
    const addRole = (profile: SupervisorProfile, role: 'REFERIBLE' | 'COORDINADOR') => {
      const existing = map.get(profile.id) ?? {
        profile,
        isReferible: false,
        isCoordinador: false,
      };
      if (role === 'REFERIBLE') existing.isReferible = true;
      if (role === 'COORDINADOR') existing.isCoordinador = true;
      map.set(profile.id, existing);
    };

    for (const d of days) {
      const g = guardiasByDate[d.iso];
      for (const id of g?.referible_ids ?? []) {
        const p = profilesById.get(id);
        if (p) addRole(p, 'REFERIBLE');
      }
      const coords = resolveDayCoordinators(d.iso, g, entriesBySupDate, profilesById);
      for (const c of coords) {
        if (c.profile) addRole(c.profile, 'COORDINADOR');
      }
    }
    return Array.from(map.values()).sort(
      (a, b) => a.profile.orden - b.profile.orden || a.profile.nombre.localeCompare(b.profile.nombre),
    );
  }, [days, guardiasByDate, entriesBySupDate, profilesById]);

  const allCompanyOptions = useMemo(() => {
    const set = new Set<string>(availableContratas.map((c) => c.trim().toUpperCase()));
    for (const entry of Object.values(entriesBySupDate)) {
      for (const e of entry.empresas ?? []) {
        const clean = e.trim().toUpperCase();
        if (clean) set.add(clean);
      }
    }
    return Array.from(set).filter(Boolean).sort((a, b) => a.localeCompare(b));
  }, [availableContratas, entriesBySupDate]);

  return (
    <div className="space-y-4">
      {/* Brush Palette (only in PLANNER mode) or Read-only Contrata Legend */}
      {editable ? (
        <div
          className="rounded-xl border bg-white px-3.5 py-2.5 space-y-2.5"
          style={{ borderColor: 'var(--pluz-border)' }}
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold mr-1" style={{ color: 'var(--pluz-muted)' }}>
              Pincel activo:
            </span>
            {BRUSHES.map((b) => {
              const selected = activeTool.kind === 'SHIFT' && activeTool.brush === b.id;
              return (
                <button
                  key={b.id || 'clear'}
                  type="button"
                  onClick={() => setActiveTool({ kind: 'SHIFT', brush: b.id })}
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
            {/* Inspector Dropdown Selector */}
            <div className="relative" ref={dropdownRef}>
              <button
                type="button"
                onClick={() => setInspectorDropdownOpen((prev) => !prev)}
                className="tactile-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer hover:bg-slate-50"
                style={{
                  borderColor: inspectorDropdownOpen ? 'var(--pluz-primary)' : 'var(--pluz-border)',
                  color: 'var(--pluz-primary)',
                  backgroundColor: '#F8FAFC',
                }}
              >
                <Users className="w-3.5 h-3.5" />
                <span>
                  Inspectores ({visibleInspectorsInEditor.length} / {inspectors.length})
                </span>
                <ChevronDown className="w-3.5 h-3.5" />
              </button>

              {inspectorDropdownOpen && (
                <div
                  className="absolute left-0 sm:right-0 sm:left-auto mt-1.5 w-72 rounded-xl border bg-white shadow-xl z-40 overflow-hidden"
                  style={{ borderColor: 'var(--pluz-border)' }}
                >
                  <div className="p-2.5 border-b space-y-2" style={{ borderColor: 'var(--pluz-border)' }}>
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={inspectorSearch}
                        onChange={(e) => setInspectorSearch(e.target.value)}
                        placeholder="Buscar inspector..."
                        className="w-full pl-8 pr-2.5 py-1.5 text-xs rounded-lg border outline-none"
                        style={{ borderColor: 'var(--pluz-border)' }}
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setSelectedInspectorIds(new Set(inspectors.map((i) => i.id)))}
                        className="font-semibold hover:underline cursor-pointer"
                        style={{ color: 'var(--pluz-primary)' }}
                      >
                        Todos
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedInspectorIds(new Set(assignedInspectorIdsInRange))}
                        className="font-semibold hover:underline cursor-pointer text-slate-600"
                      >
                        Solo con turnos
                      </button>
                    </div>
                  </div>
                  <div className="max-h-60 overflow-y-auto p-1.5 space-y-0.5">
                    {filteredDropdownInspectors.length === 0 ? (
                      <div className="px-3 py-4 text-center text-xs text-slate-400">
                        Sin coincidencias
                      </div>
                    ) : (
                      filteredDropdownInspectors.map((sup) => {
                        const hasShifts = assignedInspectorIdsInRange.has(sup.id);
                        const checked = selectedInspectorIds.has(sup.id) || hasShifts;
                        return (
                          <button
                            key={sup.id}
                            type="button"
                            disabled={hasShifts}
                            onClick={() => {
                              setSelectedInspectorIds((prev) => {
                                const next = new Set(prev);
                                if (next.has(sup.id)) next.delete(sup.id);
                                else next.add(sup.id);
                                return next;
                              });
                            }}
                            className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs text-left ${
                              hasShifts
                                ? 'opacity-75 cursor-default bg-slate-50'
                                : 'hover:bg-slate-100 cursor-pointer'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className="w-4 h-4 rounded border flex items-center justify-center shrink-0"
                                style={{
                                  backgroundColor: checked ? 'var(--pluz-primary)' : '#FFFFFF',
                                  borderColor: checked ? 'var(--pluz-primary)' : '#CBD5E1',
                                }}
                              >
                                {checked && <Check className="w-3 h-3 text-white" />}
                              </span>
                              <span className="font-semibold truncate text-slate-800">
                                {sup.nombre}
                              </span>
                            </div>
                            {hasShifts && (
                              <span className="text-[10px] font-semibold text-slate-400 shrink-0">
                                Con turnos
                              </span>
                            )}
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>

            <span className="text-[11px] ml-auto hidden md:inline" style={{ color: 'var(--pluz-muted)' }}>
              Haz clic o arrastra sobre las celdas. Si ya está en Tarde, Mañana se bloquea automáticamente.
            </span>
          </div>

          {allCompanyOptions.length > 0 && (
            <div
              className="pt-2 border-t flex flex-wrap items-center gap-2"
              style={{ borderColor: 'var(--pluz-border)' }}
            >
              <span className="text-xs font-bold mr-1" style={{ color: 'var(--pluz-muted)' }}>
                Pincel de contrata:
              </span>
              {allCompanyOptions.map((emp) => {
                const selected = activeTool.kind === 'COMPANY' && activeTool.company === emp;
                const dotColor = getContrataColor(emp);
                return (
                  <button
                    key={emp}
                    type="button"
                    onClick={() => setActiveTool({ kind: 'COMPANY', company: emp })}
                    className="tactile-btn inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold border cursor-pointer"
                    style={{
                      backgroundColor: selected ? dotColor : '#FFFFFF',
                      color: selected ? '#FFFFFF' : 'var(--pluz-ink)',
                      borderColor: selected ? dotColor : 'var(--pluz-border)',
                    }}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0 border"
                      style={{
                        backgroundColor: selected ? '#FFFFFF' : dotColor,
                        borderColor: selected ? 'rgba(255,255,255,0.6)' : 'rgba(0,0,0,0.12)',
                      }}
                    />
                    <span>{emp}</span>
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setActiveTool({ kind: 'CLEAR_COMPANIES' })}
                className="tactile-btn inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border cursor-pointer"
                style={{
                  backgroundColor:
                    activeTool.kind === 'CLEAR_COMPANIES' ? '#334155' : '#FFFFFF',
                  color: activeTool.kind === 'CLEAR_COMPANIES' ? '#FFFFFF' : 'var(--pluz-muted)',
                  borderColor:
                    activeTool.kind === 'CLEAR_COMPANIES' ? '#334155' : 'var(--pluz-border)',
                }}
              >
                <Eraser className="w-3 h-3" />
                <span>Quitar contratas</span>
              </button>
              <span className="text-[11px] ml-auto hidden lg:inline" style={{ color: 'var(--pluz-muted)' }}>
                Haz clic o arrastra sobre celdas con turno (T) para asignar o quitar contratas.
              </span>
            </div>
          )}
        </div>
      ) : (
        allCompanyOptions.length > 0 && (
          <div
            className="rounded-xl border bg-white px-3.5 py-2 flex flex-wrap items-center gap-2.5"
            style={{ borderColor: 'var(--pluz-border)' }}
          >
            <span className="text-xs font-bold" style={{ color: 'var(--pluz-muted)' }}>
              Contratas:
            </span>
            {allCompanyOptions.map((emp) => (
              <span
                key={emp}
                className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-bold border bg-slate-50"
                style={{ borderColor: 'var(--pluz-border)', color: 'var(--pluz-ink)' }}
              >
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: getContrataColor(emp) }}
                />
                <span>{emp}</span>
              </span>
            ))}
          </div>
        )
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
                  const refProfiles = (g?.referible_ids ?? [])
                    .map((id) => profilesById.get(id))
                    .filter((p): p is SupervisorProfile => Boolean(p));
                  const primaryRef = refProfiles[0];
                  const primaryDigits = primaryRef ? formatPhoneDigits(primaryRef.celular) : '';
                  const isSep = weekStartSet.has(d.iso);
                  const tooltip =
                    refProfiles.length > 0
                      ? `Referible ${d.iso}: ${refProfiles
                          .map((p) => (p.celular ? `${p.nombre} (${p.celular})` : p.nombre))
                          .join(', ')}`
                      : `Sin referible el ${d.iso}${editable ? ' (clic para asignar)' : ''}`;

                  const inner = primaryRef ? (
                    <div className="flex flex-col items-center justify-center leading-tight">
                      <span className="truncate max-w-[78px]">{shortPersonName(primaryRef.nombre)}</span>
                      {isCompactWeekView && primaryRef.celular && (
                        <span className="text-[9px] font-semibold opacity-80 tabular-nums">
                          {primaryRef.celular}
                        </span>
                      )}
                    </div>
                  ) : (
                    '—'
                  );

                  return (
                    <td
                      key={d.iso}
                      onClick={() => editable && setEditingGuardiaDate(d.iso)}
                      title={tooltip}
                      className={`px-1 py-1.5 text-center text-[10px] font-bold border-r max-w-[82px] ${
                        isSep ? 'border-l-2 border-l-slate-400' : ''
                      } ${editable ? 'cursor-pointer hover:bg-blue-100' : ''}`}
                      style={{ borderColor: 'var(--pluz-border)', color: '#1E3A8A' }}
                    >
                      {!editable && primaryRef && primaryDigits ? (
                        <a
                          href={`https://wa.me/51${primaryDigits}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex flex-col items-center justify-center hover:underline"
                          title={`Abrir chat de WhatsApp (${primaryRef.celular})`}
                        >
                          {inner}
                        </a>
                      ) : (
                        inner
                      )}
                    </td>
                  );
                })}
              </tr>

              {/* Row 4 & 5: Daily Coordinación 1 & 2 */}
              {([0, 1] as const).map((slotIndex) => (
                <tr
                  key={`coord-row-${slotIndex}`}
                  className="border-b"
                  style={{ borderColor: 'var(--pluz-border)', backgroundColor: '#F0FDF4' }}
                >
                  <th
                    className="sticky left-0 z-20 px-3 py-1.5 text-left text-[11px] font-bold border-r"
                    style={{
                      backgroundColor: '#F0FDF4',
                      color: '#166534',
                      borderColor: 'var(--pluz-border)',
                    }}
                  >
                    Coordinación {slotIndex + 1} (07:00 - 19:00)
                  </th>
                  {days.map((d) => {
                    const resolved = resolveDayCoordinators(
                      d.iso,
                      guardiasByDate[d.iso],
                      entriesBySupDate,
                      profilesById,
                    )[slotIndex];
                    const isSep = weekStartSet.has(d.iso);
                    const activeCompanyHighlighted =
                      editable &&
                      activeTool.kind === 'COMPANY' &&
                      resolved.companies.includes(activeTool.company);
                    const titleText = resolved.profile
                      ? resolved.companies.length > 0
                        ? `Coordinación ${slotIndex + 1} (${d.iso}): ${resolved.profile.nombre}${resolved.profile.celular ? ` (${resolved.profile.celular})` : ''} — ${resolved.companies.join(', ')}`
                        : `Coordinación ${slotIndex + 1} (${d.iso}): ${resolved.profile.nombre}${resolved.profile.celular ? ` (${resolved.profile.celular})` : ''}`
                      : `Sin coordinador ${slotIndex + 1} el ${d.iso}${editable ? ' (clic para asignar)' : ''}`;
                    const coordDigits = resolved.profile
                      ? formatPhoneDigits(resolved.profile.celular)
                      : '';
                    const coordLabelContent = resolved.profile ? (
                      <>
                        <span className="truncate max-w-[78px]">
                          {shortPersonName(resolved.profile.nombre)}
                        </span>
                        {isCompactWeekView && resolved.profile.celular && (
                          <span className="text-[9px] font-semibold opacity-80 tabular-nums">
                            {resolved.profile.celular}
                          </span>
                        )}
                      </>
                    ) : (
                      '—'
                    );

                    return (
                      <td
                        key={d.iso}
                        data-testid={`cell-COORD-${slotIndex}-${d.iso}`}
                        onMouseDown={(e) => {
                          if (!editable) return;
                          e.preventDefault();
                          setIsPainting(true);
                          let dragMode: 'add' | 'remove' | undefined;
                          if (activeTool.kind === 'COMPANY') {
                            dragMode = resolved.companies.includes(activeTool.company)
                              ? 'remove'
                              : 'add';
                            companyDragModeRef.current = dragMode;
                          }
                          handleCoordCellAction(slotIndex, d.iso, false, dragMode);
                        }}
                        onMouseEnter={() => {
                          if (editable && isPainting && activeTool.kind !== 'SHIFT') {
                            handleCoordCellAction(slotIndex, d.iso, true);
                          }
                        }}
                        title={titleText}
                        className={`px-1 py-1 text-center text-[10px] font-bold border-r max-w-[58px] select-none ${
                          isSep ? 'border-l-2 border-l-slate-400' : ''
                        } ${editable ? 'cursor-pointer hover:bg-emerald-100' : ''}`}
                        style={{
                          borderColor: 'var(--pluz-border)',
                          color: '#166534',
                          boxShadow:
                            activeCompanyHighlighted && activeTool.kind === 'COMPANY'
                              ? `inset 0 0 0 2px ${getContrataColor(activeTool.company)}`
                              : undefined,
                        }}
                      >
                        <div className="flex flex-col items-center justify-center gap-0.5 leading-tight">
                          {!editable && resolved.profile && coordDigits ? (
                            <a
                              href={`https://wa.me/51${coordDigits}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex flex-col items-center justify-center leading-tight hover:underline"
                              title={`Abrir chat de WhatsApp (${resolved.profile.celular})`}
                            >
                              {coordLabelContent}
                            </a>
                          ) : (
                            coordLabelContent
                          )}
                          {resolved.companies.length > 0 && (
                            <div
                              data-testid={`dots-COORD-${slotIndex}-${d.iso}`}
                              className="flex flex-wrap items-center justify-center gap-0.5 max-w-[44px]"
                            >
                              {resolved.companies.map((emp) => (
                                <span
                                  key={emp}
                                  className="w-2 h-2 rounded-full shrink-0 border border-white/80"
                                  style={{ backgroundColor: getContrataColor(emp) }}
                                  title={emp}
                                />
                              ))}
                            </div>
                          )}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </thead>

            <tbody>
              {renderBlockRows('MORNING')}
              {renderBlockRows('AFTERNOON')}
            </tbody>
          </table>
        </div>
      </div>

      {/* Guardia Contacts Directory (Referible & Coordinación) in Read-only View */}
      {!editable && guardiaContactsInRange.length > 0 && (
        <div
          className="rounded-xl border bg-white px-4 py-3 space-y-2"
          style={{ borderColor: 'var(--pluz-border)' }}
        >
          <div className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--pluz-ink)' }}>
            Contactos de Guardia (Referible y Coordinación)
          </div>
          <div className="flex flex-wrap gap-2">
            {guardiaContactsInRange.map(({ profile, isReferible, isCoordinador }) => {
              const digits = formatPhoneDigits(profile.celular);
              const roleLabel =
                isReferible && isCoordinador
                  ? 'Ref / Coord'
                  : isReferible
                    ? 'Referible'
                    : 'Coordinación';
              return (
                <div
                  key={profile.id}
                  className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border bg-slate-50 text-xs"
                  style={{ borderColor: 'var(--pluz-border)' }}
                >
                  <span
                    className="px-1.5 py-0.5 rounded text-[10px] font-bold uppercase"
                    style={{
                      backgroundColor: isReferible ? '#DBEAFE' : '#DCFCE7',
                      color: isReferible ? '#1E3A8A' : '#166534',
                    }}
                  >
                    {roleLabel}
                  </span>
                  <span className="font-bold" style={{ color: 'var(--pluz-ink)' }}>
                    {profile.nombre}
                  </span>
                  {digits ? (
                    <a
                      href={`https://wa.me/51${digits}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-bold text-emerald-700 hover:underline tabular-nums"
                      title={`Abrir chat de WhatsApp (${profile.celular})`}
                    >
                      <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{profile.celular}</span>
                    </a>
                  ) : (
                    <span className="text-slate-400">Sin cel.</span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Validation Summary (only in PLANNER mode) */}
      {editable && (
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
      )}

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

      {/* Modal: Edit Coordinator Slot (Dropdown + Apply to Week) */}
      {editable && editingCoordSlot && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45"
          role="dialog"
          aria-modal="true"
          aria-label={`Editar Coordinación ${editingCoordSlot.slotIndex + 1}`}
        >
          {(() => {
            const { slotIndex, dateIso } = editingCoordSlot;
            const resolved = resolveDayCoordinators(
              dateIso,
              guardiasByDate[dateIso],
              entriesBySupDate,
              profilesById,
            )[slotIndex];
            const horario =
              guardiasByDate[dateIso]?.coordinacion_horario ?? DEFAULT_COORDINACION_HORARIO;

            return (
              <div
                className="modal-surface w-full max-w-sm rounded-2xl bg-white border shadow-2xl overflow-hidden"
                style={{ borderColor: 'var(--pluz-border)' }}
              >
                <div
                  className="px-5 py-3.5 border-b flex items-center justify-between"
                  style={{ borderColor: 'var(--pluz-border)' }}
                >
                  <div>
                    <h4 className="text-sm font-bold" style={{ color: 'var(--pluz-ink)' }}>
                      Coordinación {slotIndex + 1}
                    </h4>
                    <p className="text-[11px]" style={{ color: 'var(--pluz-muted)' }}>
                      {formatLongSpanishDate(dateIso)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditingCoordSlot(null)}
                    className="p-1 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="p-5 space-y-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      Coordinador asignado
                    </label>
                    <select
                      value={resolved.id}
                      onChange={(e) => onChangeCoordSlot?.(slotIndex, dateIso, e.target.value)}
                      className="w-full px-3 py-2 text-xs rounded-lg border bg-white outline-none"
                      style={{ borderColor: 'var(--pluz-border)' }}
                      aria-label={`Coordinador ${slotIndex + 1}`}
                    >
                      <option value="">Sin asignar</option>
                      {coordCandidates.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.nombre}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      Horario de coordinación
                    </label>
                    <input
                      type="text"
                      value={horario}
                      onChange={(e) =>
                        onChangeDayGuardia(dateIso, { coordinacion_horario: e.target.value })
                      }
                      className="w-full px-3 py-1.5 text-xs rounded-lg border outline-none"
                      style={{ borderColor: 'var(--pluz-border)' }}
                      aria-label="Horario coordinación"
                    />
                  </div>

                  <p className="text-[11px]" style={{ color: 'var(--pluz-muted)' }}>
                    Para asignar contratas a este coordinador, usa el <strong>Pincel de contrata</strong> directamente sobre su celda.
                  </p>

                  <div
                    className="pt-3 border-t flex items-center justify-between gap-2"
                    style={{ borderColor: 'var(--pluz-border)' }}
                  >
                    {activeCoordSlotWeek && onApplyCoordSlotToWeek ? (
                      <button
                        type="button"
                        onClick={() => {
                          onApplyCoordSlotToWeek(
                            slotIndex,
                            activeCoordSlotWeek.days,
                            resolved.id,
                            horario,
                          );
                          setEditingCoordSlot(null);
                        }}
                        className="tactile-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer hover:bg-slate-50"
                        style={{ borderColor: 'var(--pluz-border)', color: 'var(--pluz-primary)' }}
                      >
                        <Users className="w-3.5 h-3.5" />
                        <span>Aplicar a {activeCoordSlotWeek.label}</span>
                      </button>
                    ) : (
                      <span />
                    )}

                    <button
                      type="button"
                      onClick={() => setEditingCoordSlot(null)}
                      className="tactile-btn px-4 py-1.5 rounded-lg text-xs font-semibold text-white cursor-pointer"
                      style={{ backgroundColor: 'var(--pluz-primary)' }}
                    >
                      Listo
                    </button>
                  </div>
                </div>
              </div>
            );
          })()}
        </div>
      )}
    </div>
  );
}

export default SupervisorPlannerGrid;
