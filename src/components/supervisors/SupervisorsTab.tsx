import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  Image as ImageIcon,
  KeyRound,
  Loader2,
  Lock,
  RefreshCw,
  Save,
  UserPlus,
  X,
} from 'lucide-react';
import { getTodayIsoDate } from '../../services/gasClient';
import {
  deactivateSupProfile,
  getSupRangeSchedule,
  saveSupProfile,
  saveSupRangeSchedule,
  unlockSupAccess,
} from '../../services/supervisorsClient';
import {
  normalizeGroup,
  type ContrataMeta,
  type OperalogGroup,
  type ToastMessage,
  type UserGroupScope,
  type UserSession,
} from '../../types/operalog';
import {
  COORD_SLOT_IDS,
  createEmptyDayGuardia,
  makeEntryKey,
  type DayGuardia,
  type ScheduleDay,
  type ShiftCode,
  type SupervisorDayEntry,
  type SupervisorProfile,
} from '../../types/supervisors';
import {
  buildCurrentWeekRange,
  buildCustomWeekSegments,
  buildFourWeekRange,
  formatDayGuardiaForWhatsApp,
  isWorkShift,
  resolveDayCoordinators,
  shiftFourWeekAnchor,
} from '../../utils/supervisorSchedule';
import { exportHrMatrixXlsx } from '../../utils/supervisorHrExport';
import { copyScheduleImageToClipboard } from '../../utils/supervisorScheduleImage';
import { SupervisorDayCard } from './SupervisorDayCard';
import { SupervisorPlannerGrid } from './SupervisorPlannerGrid';
import { SupervisorProfileModal } from './SupervisorProfileModal';

export interface SupervisorsTabProps {
  user: UserSession;
  isHistoryUnlocked: boolean;
  activeGroup: UserGroupScope;
  availableGroups: OperalogGroup[];
  contratas: string[];
  contratasMeta?: ContrataMeta[];
  onToast: (toast: Omit<ToastMessage, 'id'>) => void;
}

type DateMode = 'FOUR_WEEKS' | 'CUSTOM';

function getGroupHeaderTitle(grupo: OperalogGroup): string {
  const u = grupo.trim().toUpperCase();
  if (u === 'BT') return 'EMERGENCIA DE BAJA TENSIÓN';
  if (u === 'AP') return 'EMERGENCIA DE ALUMBRADO PÚBLICO';
  if (u === 'MT') return 'EMERGENCIA DE MEDIA TENSIÓN';
  return `PROGRAMACIÓN ${u}`;
}

export function SupervisorsTab({
  user,
  isHistoryUnlocked,
  activeGroup,
  availableGroups,
  contratas,
  contratasMeta,
  onToast,
}: SupervisorsTabProps) {
  const todayIso = useMemo(() => getTodayIsoDate(), []);

  const [localGroup, setLocalGroup] = useState<OperalogGroup>(() => {
    if (activeGroup && activeGroup !== 'ALL') return activeGroup;
    return availableGroups[0] ?? 'BT';
  });

  useEffect(() => {
    if (activeGroup && activeGroup !== 'ALL') {
      setLocalGroup(activeGroup);
    }
  }, [activeGroup]);

  const effectiveGrupo =
    activeGroup && activeGroup !== 'ALL' ? activeGroup : localGroup;

  const effectiveContratas = useMemo(() => {
    if (contratasMeta && contratasMeta.length > 0) {
      const filtered = contratasMeta
        .filter((c) => normalizeGroup(c.grupo, 'BT') === effectiveGrupo)
        .map((c) => c.nombre);
      if (filtered.length > 0) return filtered;
    }
    return contratas;
  }, [contratasMeta, contratas, effectiveGrupo]);

  // Second-level edit lock (only available when isHistoryUnlocked === true)
  const [isPlannerUnlocked, setIsPlannerUnlocked] = useState(false);
  const [plannerPassword, setPlannerPassword] = useState('');
  const [unlockModalOpen, setUnlockModalOpen] = useState(false);
  const [passwordInput, setPasswordInput] = useState('');
  const [unlocking, setUnlocking] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);

  // If master history is re-locked, also lock planner editing
  useEffect(() => {
    if (!isHistoryUnlocked) {
      setIsPlannerUnlocked(false);
      setPlannerPassword('');
      setIsDirty(false);
    }
  }, [isHistoryUnlocked]);

  // Date range controls (used when isHistoryUnlocked === true)
  const [dateMode, setDateMode] = useState<DateMode>('FOUR_WEEKS');
  const [fourWeekAnchor, setFourWeekAnchor] = useState<string>(todayIso);
  const [customStart, setCustomStart] = useState<string>(() => buildFourWeekRange(todayIso).startIso);
  const [customEnd, setCustomEnd] = useState<string>(() => buildFourWeekRange(todayIso).endIso);
  const [showTodayCard, setShowTodayCard] = useState(false);

  const activeRange = useMemo(() => {
    if (!isHistoryUnlocked) {
      return buildCurrentWeekRange(todayIso);
    }
    if (dateMode === 'FOUR_WEEKS') {
      return buildFourWeekRange(fourWeekAnchor);
    }
    return buildCustomWeekSegments(customStart, customEnd);
  }, [isHistoryUnlocked, todayIso, dateMode, fourWeekAnchor, customStart, customEnd]);

  // Data state
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [copyingImage, setCopyingImage] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const [profiles, setProfiles] = useState<SupervisorProfile[]>([]);
  const [entriesBySupDate, setEntriesBySupDate] = useState<Record<string, SupervisorDayEntry>>({});
  const [guardiasByDate, setGuardiasByDate] = useState<Record<string, DayGuardia>>({});

  // Profile modal
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [editingProfile, setEditingProfile] = useState<SupervisorProfile | null>(null);

  const loadRangeData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getSupRangeSchedule(
        activeRange.startIso,
        activeRange.endIso,
        effectiveGrupo,
        plannerPassword,
      );
      setProfiles(res.profiles);
      setEntriesBySupDate(res.entriesBySupDate);
      setGuardiasByDate(res.guardiasByDate);
      setIsDirty(false);
    } catch (err) {
      onToast({
        type: 'error',
        title: 'Error al cargar programación de supervisores',
        description: err instanceof Error ? err.message : 'Intente nuevamente.',
      });
    } finally {
      setLoading(false);
    }
  }, [activeRange.startIso, activeRange.endIso, effectiveGrupo, plannerPassword, onToast]);

  useEffect(() => {
    void loadRangeData();
  }, [loadRangeData]);

  const handleUnlockPlannerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = passwordInput.trim();
    if (!trimmed) {
      setUnlockError('Ingresa la contraseña de edición.');
      return;
    }
    setUnlocking(true);
    setUnlockError(null);
    try {
      const res = await unlockSupAccess(trimmed);
      if (res.level !== 'PLANNER') {
        setUnlockError('Esta clave es solo de lectura. Ingresa la clave de Planificador para editar.');
        return;
      }
      setPlannerPassword(trimmed);
      setIsPlannerUnlocked(true);
      setUnlockModalOpen(false);
      setPasswordInput('');
      onToast({
        type: 'success',
        title: 'Planificador habilitado',
        description: 'Ya puedes editar turnos, contratas por día, guardias diarias y perfiles.',
      });
    } catch (err) {
      setUnlockError(err instanceof Error ? err.message : 'Contraseña incorrecta.');
    } finally {
      setUnlocking(false);
    }
  };

  const handleCopyWhatsApp = async () => {
    const profilesById = Object.fromEntries(profiles.map((p) => [p.id, p]));
    const activeInspectors = profiles
      .filter((p) => p.activo && p.roles.includes('INSPECTOR'))
      .sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre));

    const toRow = (sup: SupervisorProfile) => {
      const entry = entriesBySupDate[makeEntryKey(sup.id, todayIso)];
      const companies = entry?.empresas ?? [];
      return { name: sup.nombre, companies, phone: sup.celular, shift: entry?.shift ?? '' };
    };

    const morningRows = activeInspectors
      .map(toRow)
      .filter((r) => r.shift === 'PE27' || r.shift === 'PE21');
    const afternoonRows = activeInspectors.map(toRow).filter((r) => r.shift === 'PE28');
    const guardiaToday =
      guardiasByDate[todayIso] ?? createEmptyDayGuardia(todayIso, effectiveGrupo);
    const profilesMap = new Map(profiles.map((p) => [p.id, p]));
    const coordinacionRows = resolveDayCoordinators(
      todayIso,
      guardiaToday,
      entriesBySupDate,
      profilesMap,
    )
      .filter((c): c is typeof c & { profile: SupervisorProfile } => Boolean(c.profile))
      .map((c) => ({
        name: c.profile.nombre,
        companies: c.companies,
        phone: c.profile.celular,
      }));

    const text = formatDayGuardiaForWhatsApp(
      todayIso,
      getGroupHeaderTitle(effectiveGrupo),
      guardiaToday,
      morningRows,
      afternoonRows,
      profilesById,
      coordinacionRows,
    );

    try {
      await navigator.clipboard.writeText(text);
      onToast({
        type: 'success',
        title: 'Resumen copiado',
        description: 'Pega el texto directamente en WhatsApp.',
      });
    } catch {
      onToast({
        type: 'error',
        title: 'No se pudo copiar',
        description: 'Tu navegador bloqueó el acceso al portapapeles.',
      });
    }
  };

  const handleChangeShift = (supId: string, dateIso: string, nextShift: ShiftCode) => {
    const key = makeEntryKey(supId, dateIso);
    setEntriesBySupDate((prev) => {
      const existing = prev[key];
      return {
        ...prev,
        [key]: {
          shift: nextShift,
          empresas: isWorkShift(nextShift) ? existing?.empresas : undefined,
        },
      };
    });
    setIsDirty(true);
  };

  const handleChangeEntryCompanies = (
    supId: string,
    dateIso: string,
    nextCompanies: string[],
  ) => {
    const key = makeEntryKey(supId, dateIso);
    setEntriesBySupDate((prev) => {
      const existing = prev[key] ?? { shift: '' as ShiftCode };
      return {
        ...prev,
        [key]: {
          ...existing,
          empresas: nextCompanies.length > 0 ? nextCompanies : undefined,
        },
      };
    });
    setIsDirty(true);
  };

  const handleChangeCoordSlot = (slotIndex: 0 | 1, dateIso: string, coordId: string) => {
    const slotKey = makeEntryKey(COORD_SLOT_IDS[slotIndex], dateIso);
    const otherKey = makeEntryKey(COORD_SLOT_IDS[slotIndex === 0 ? 1 : 0], dateIso);
    setEntriesBySupDate((prev) => {
      const existing = prev[slotKey];
      const nextEntries: Record<string, SupervisorDayEntry> = {
        ...prev,
        [slotKey]: {
          shift: coordId as ShiftCode,
          empresas: coordId ? existing?.empresas : undefined,
        },
      };
      const slot1Id = slotIndex === 0 ? coordId : (prev[otherKey]?.shift ?? '');
      const slot2Id = slotIndex === 1 ? coordId : (prev[otherKey]?.shift ?? '');
      const syncIds = [slot1Id, slot2Id].filter(Boolean);
      setGuardiasByDate((gPrev) => {
        const base = gPrev[dateIso] ?? createEmptyDayGuardia(dateIso, effectiveGrupo);
        return {
          ...gPrev,
          [dateIso]: {
            ...base,
            fecha: dateIso,
            grupo: effectiveGrupo,
            coordinacion_ids: syncIds,
          },
        };
      });
      return nextEntries;
    });
    setIsDirty(true);
  };

  const handleApplyCoordSlotToWeek = (
    slotIndex: 0 | 1,
    weekDays: ScheduleDay[],
    coordId: string,
    horario: string,
  ) => {
    setEntriesBySupDate((prev) => {
      const next = { ...prev };
      for (const d of weekDays) {
        const slotKey = makeEntryKey(COORD_SLOT_IDS[slotIndex], d.iso);
        const existing = next[slotKey];
        next[slotKey] = {
          shift: coordId as ShiftCode,
          empresas: coordId ? existing?.empresas : undefined,
        };
      }
      setGuardiasByDate((gPrev) => {
        const gNext = { ...gPrev };
        for (const d of weekDays) {
          const base = gNext[d.iso] ?? createEmptyDayGuardia(d.iso, effectiveGrupo);
          const otherKey = makeEntryKey(COORD_SLOT_IDS[slotIndex === 0 ? 1 : 0], d.iso);
          const otherId = next[otherKey]?.shift || base.coordinacion_ids[slotIndex === 0 ? 1 : 0] || '';
          const syncIds = (slotIndex === 0 ? [coordId, otherId] : [otherId, coordId]).filter(Boolean);
          gNext[d.iso] = {
            ...base,
            fecha: d.iso,
            grupo: effectiveGrupo,
            coordinacion_horario: horario,
            coordinacion_ids: syncIds,
          };
        }
        return gNext;
      });
      return next;
    });
    setIsDirty(true);
    onToast({
      type: 'info',
      title: `Coordinación ${slotIndex + 1} aplicada a la semana`,
      description: 'Recuerda pulsar Guardar cambios para persistir.',
    });
  };

  const handleChangeDayGuardia = (dateIso: string, patch: Partial<DayGuardia>) => {
    setGuardiasByDate((prev) => {
      const base = prev[dateIso] ?? createEmptyDayGuardia(dateIso, effectiveGrupo);
      return {
        ...prev,
        [dateIso]: { ...base, ...patch, fecha: dateIso, grupo: effectiveGrupo },
      };
    });
    setIsDirty(true);
  };

  const handleApplyGuardiaToWeek = (weekDays: ScheduleDay[], source: DayGuardia) => {
    setGuardiasByDate((prev) => {
      const next = { ...prev };
      for (const d of weekDays) {
        next[d.iso] = {
          ...source,
          fecha: d.iso,
          grupo: effectiveGrupo,
        };
      }
      return next;
    });
    setIsDirty(true);
    onToast({
      type: 'info',
      title: 'Guardia aplicada a la semana',
      description: 'Recuerda pulsar Guardar cambios para persistir.',
    });
  };

  const handleSaveProfile = async (profile: SupervisorProfile) => {
    try {
      const res = await saveSupProfile({
        profile,
        usuario: user.usuario,
        supPassword: plannerPassword,
      });
      setProfiles((prev) => {
        const exists = prev.some((p) => p.id === res.profile.id);
        return exists
          ? prev.map((p) => (p.id === res.profile.id ? res.profile : p))
          : [...prev, res.profile];
      });
      onToast({
        type: 'success',
        title: 'Perfil guardado',
        description: `${res.profile.nombre} actualizado correctamente.`,
      });
    } catch (err) {
      onToast({
        type: 'error',
        title: 'Error al guardar perfil',
        description: err instanceof Error ? err.message : 'Intente nuevamente.',
      });
      throw err;
    }
  };

  const handleDeactivateProfile = async (id: string) => {
    try {
      await deactivateSupProfile({
        id,
        usuario: user.usuario,
        supPassword: plannerPassword,
      });
      setProfiles((prev) => prev.map((p) => (p.id === id ? { ...p, activo: false } : p)));
      onToast({
        type: 'info',
        title: 'Perfil retirado del rol',
        description: 'Se conservó su historial en fechas pasadas.',
      });
    } catch (err) {
      onToast({
        type: 'error',
        title: 'Error al quitar perfil',
        description: err instanceof Error ? err.message : 'Intente nuevamente.',
      });
      throw err;
    }
  };

  const handleSaveSchedule = async () => {
    setSaving(true);
    try {
      await saveSupRangeSchedule({
        grupo: effectiveGrupo,
        entriesBySupDate,
        guardiasByDate,
        usuario: user.usuario,
        supPassword: plannerPassword,
      });
      setIsDirty(false);
      onToast({
        type: 'success',
        title: 'Programación guardada',
        description: `Se actualizaron turnos y guardias del ${activeRange.startIso} al ${activeRange.endIso}.`,
      });
    } catch (err) {
      onToast({
        type: 'error',
        title: 'Error al guardar programación',
        description: err instanceof Error ? err.message : 'Intente nuevamente.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleExportHr = () => {
    exportHrMatrixXlsx(
      profiles,
      entriesBySupDate,
      activeRange.days,
      `${effectiveGrupo}_${activeRange.startIso}_a_${activeRange.endIso}`,
    );
    onToast({
      type: 'success',
      title: 'Matriz RRHH exportada',
      description: `Archivo Excel PHTD generado para ${activeRange.startIso} a ${activeRange.endIso}.`,
    });
  };

  const handleCopyScheduleImage = async () => {
    setCopyingImage(true);
    try {
      const outcome = await copyScheduleImageToClipboard({
        grupo: effectiveGrupo,
        headerTitle: getGroupHeaderTitle(effectiveGrupo),
        days: activeRange.days,
        weeks: activeRange.weeks,
        profiles,
        entriesBySupDate,
        guardiasByDate,
        availableContratas: effectiveContratas,
      });
      onToast({
        type: 'success',
        title: outcome === 'copied' ? 'Imagen copiada' : 'Imagen descargada (.png)',
        description:
          outcome === 'copied'
            ? 'Pega la imagen directamente en WhatsApp, Teams o correo (Ctrl+V).'
            : 'Tu navegador bloqueó copiar imágenes; se descargó el PNG automáticamente.',
      });
    } catch (err) {
      onToast({
        type: 'error',
        title: 'No se pudo generar la imagen',
        description: err instanceof Error ? err.message : 'Intente nuevamente.',
      });
    } finally {
      setCopyingImage(false);
    }
  };

  const guardiaToday =
    guardiasByDate[todayIso] ?? createEmptyDayGuardia(todayIso, effectiveGrupo);

  return (
    <div className="space-y-4">
      {/* Top Action Bar */}
      <div
        className="rounded-xl border bg-white px-4 py-3 flex flex-wrap items-center justify-between gap-3"
        style={{ borderColor: 'var(--pluz-border)' }}
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <div>
            <h1 className="text-sm sm:text-base font-bold" style={{ color: 'var(--pluz-ink)' }}>
              Supervisores PLUZ
            </h1>
            <p className="text-[11px]" style={{ color: 'var(--pluz-muted)' }}>
              {!isHistoryUnlocked && 'Vista semanal actual (solo lectura)'}
              {isHistoryUnlocked && !isPlannerUnlocked && 'Vista mensual y rangos (solo lectura)'}
              {isHistoryUnlocked && isPlannerUnlocked && 'Planificador editable — Turnos, Guardias y Perfiles'}
            </p>
          </div>

          {activeGroup === 'ALL' && availableGroups.length > 1 && (
            <div className="flex items-center gap-1 pl-2 border-l" style={{ borderColor: 'var(--pluz-border)' }}>
              {availableGroups.map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setLocalGroup(g)}
                  className="px-2.5 py-1 rounded-full text-[11px] font-bold border cursor-pointer"
                  style={{
                    backgroundColor: effectiveGrupo === g ? 'var(--pluz-primary)' : '#FFFFFF',
                    color: effectiveGrupo === g ? '#FFFFFF' : 'var(--pluz-muted)',
                    borderColor: effectiveGrupo === g ? 'var(--pluz-primary)' : 'var(--pluz-border)',
                  }}
                >
                  {g}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowTodayCard((prev) => !prev)}
            className="tactile-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer hover:bg-slate-50"
            style={{ borderColor: 'var(--pluz-border)', color: 'var(--pluz-ink)' }}
          >
            <span>{showTodayCard ? 'Ocultar ficha de hoy' : 'Ver ficha de hoy'}</span>
          </button>

          <button
            type="button"
            onClick={() => void loadRangeData()}
            className="tactile-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer hover:bg-slate-50"
            style={{ borderColor: 'var(--pluz-border)', color: 'var(--pluz-muted)' }}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Actualizar</span>
          </button>

          {isHistoryUnlocked && (
            <>
              <button
                type="button"
                disabled={copyingImage || loading}
                onClick={() => void handleCopyScheduleImage()}
                className="tactile-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer hover:bg-slate-50 disabled:opacity-50"
                style={{ borderColor: 'var(--pluz-border)', color: 'var(--pluz-primary)' }}
                title="Copiar tabla del rango como imagen PNG"
              >
                {copyingImage ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ImageIcon className="w-3.5 h-3.5" />
                )}
                <span>Copiar imagen</span>
              </button>

              <button
                type="button"
                onClick={handleExportHr}
                className="tactile-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white cursor-pointer"
                style={{ backgroundColor: 'var(--pluz-success)' }}
                title="Exportar Matriz Consolidada RRHH (PHTD) a Excel"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Exportar RRHH (.xlsx)</span>
              </button>

              {!isPlannerUnlocked ? (
                <button
                  type="button"
                  onClick={() => {
                    setUnlockError(null);
                    setPasswordInput('');
                    setUnlockModalOpen(true);
                  }}
                  className="tactile-btn inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold text-white cursor-pointer"
                  style={{ backgroundColor: 'var(--pluz-primary)' }}
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Editar Planificador</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingProfile(null);
                      setProfileModalOpen(true);
                    }}
                    className="tactile-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer hover:bg-slate-50"
                    style={{ borderColor: 'var(--pluz-border)', color: 'var(--pluz-ink)' }}
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>+ Perfil</span>
                  </button>

                  <button
                    type="button"
                    disabled={saving || !isDirty}
                    onClick={() => void handleSaveSchedule()}
                    className="tactile-btn inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
                    style={{ backgroundColor: 'var(--pluz-primary)' }}
                  >
                    {saving ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Save className="w-3.5 h-3.5" />
                    )}
                    <span>{isDirty ? 'Guardar cambios' : 'Guardado'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsPlannerUnlocked(false);
                      setPlannerPassword('');
                      setIsDirty(false);
                    }}
                    className="tactile-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer hover:bg-slate-50"
                    style={{ borderColor: 'var(--pluz-border)', color: 'var(--pluz-muted)' }}
                  >
                    <Lock className="w-3.5 h-3.5" />
                    <span>Salir de edición</span>
                  </button>
                </>
              )}
            </>
          )}
        </div>
      </div>

      {/* Optional Today Card */}
      {showTodayCard && (
        <SupervisorDayCard
          fecha={todayIso}
          grupo={effectiveGrupo}
          profiles={profiles}
          entriesBySupDate={entriesBySupDate}
          guardia={guardiaToday}
          isAdmin={true}
          onCopyWhatsApp={() => void handleCopyWhatsApp()}
          loading={loading}
        />
      )}

      {/* Date Range Controls (shown when history is unlocked) */}
      {isHistoryUnlocked && (
        <div
          className="rounded-xl border bg-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-3"
          style={{ borderColor: 'var(--pluz-border)' }}
        >
          <div
            className="inline-flex items-center rounded-lg border p-0.5 bg-slate-50"
            style={{ borderColor: 'var(--pluz-border)' }}
          >
            <button
              type="button"
              onClick={() => setDateMode('FOUR_WEEKS')}
              className="px-3 py-1 rounded-md text-xs font-semibold cursor-pointer transition-colors"
              style={{
                backgroundColor: dateMode === 'FOUR_WEEKS' ? '#FFFFFF' : 'transparent',
                color: dateMode === 'FOUR_WEEKS' ? 'var(--pluz-primary)' : 'var(--pluz-muted)',
              }}
            >
              Bloques de 4 semanas
            </button>
            <button
              type="button"
              onClick={() => {
                setCustomStart(activeRange.startIso);
                setCustomEnd(activeRange.endIso);
                setDateMode('CUSTOM');
              }}
              className="px-3 py-1 rounded-md text-xs font-semibold cursor-pointer transition-colors"
              style={{
                backgroundColor: dateMode === 'CUSTOM' ? '#FFFFFF' : 'transparent',
                color: dateMode === 'CUSTOM' ? 'var(--pluz-primary)' : 'var(--pluz-muted)',
              }}
            >
              Rango personalizado
            </button>
          </div>

          {dateMode === 'FOUR_WEEKS' ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setFourWeekAnchor((prev) => shiftFourWeekAnchor(prev, -1))}
                className="tactile-btn inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer hover:bg-slate-50"
                style={{ borderColor: 'var(--pluz-border)', color: 'var(--pluz-ink)' }}
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>4 sem</span>
              </button>
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold bg-slate-100 text-slate-800">
                <Calendar className="w-3.5 h-3.5 text-slate-500" />
                <span>
                  {activeRange.startIso} → {activeRange.endIso} ({activeRange.days.length} días)
                </span>
              </span>
              <button
                type="button"
                onClick={() => setFourWeekAnchor((prev) => shiftFourWeekAnchor(prev, 1))}
                className="tactile-btn inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer hover:bg-slate-50"
                style={{ borderColor: 'var(--pluz-border)', color: 'var(--pluz-ink)' }}
              >
                <span>4 sem</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <label className="inline-flex items-center gap-1.5 font-semibold text-slate-600">
                <span>Desde:</span>
                <input
                  type="date"
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                  className="px-2.5 py-1 rounded-lg border text-xs"
                  style={{ borderColor: 'var(--pluz-border)' }}
                />
              </label>
              <label className="inline-flex items-center gap-1.5 font-semibold text-slate-600">
                <span>Hasta:</span>
                <input
                  type="date"
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                  className="px-2.5 py-1 rounded-lg border text-xs"
                  style={{ borderColor: 'var(--pluz-border)' }}
                />
              </label>
              <span className="text-[11px] font-semibold" style={{ color: 'var(--pluz-muted)' }}>
                ({activeRange.weeks.length} sem · {activeRange.days.length} días)
              </span>
            </div>
          )}
        </div>
      )}

      {/* Main Weekly (locked) or Monthly/Custom (unlocked) Grid */}
      {loading ? (
        <div className="py-16 flex items-center justify-center gap-2 text-sm" style={{ color: 'var(--pluz-muted)' }}>
          <Loader2 className="w-5 h-5 animate-spin" style={{ color: 'var(--pluz-primary)' }} />
          <span>Cargando programación...</span>
        </div>
      ) : (
        <SupervisorPlannerGrid
          grupo={effectiveGrupo}
          days={activeRange.days}
          weeks={activeRange.weeks}
          profiles={profiles}
          entriesBySupDate={entriesBySupDate}
          guardiasByDate={guardiasByDate}
          availableContratas={effectiveContratas}
          editable={isHistoryUnlocked && isPlannerUnlocked}
          onChangeShift={handleChangeShift}
          onChangeEntryCompanies={handleChangeEntryCompanies}
          onChangeCoordSlot={handleChangeCoordSlot}
          onApplyCoordSlotToWeek={handleApplyCoordSlotToWeek}
          onChangeDayGuardia={handleChangeDayGuardia}
          onApplyGuardiaToWeek={handleApplyGuardiaToWeek}
          onEditProfile={(prof) => {
            setEditingProfile(prof);
            setProfileModalOpen(true);
          }}
          onValidationMessage={(msg) =>
            onToast({ type: 'info', title: 'Celda bloqueada', description: msg })
          }
        />
      )}

      {/* Planner Edit Password Modal */}
      {unlockModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45"
          role="dialog"
          aria-modal="true"
          aria-label="Desbloquear edición del planificador"
        >
          <div
            className="modal-surface w-full max-w-sm rounded-2xl bg-white border shadow-2xl overflow-hidden"
            style={{ borderColor: 'var(--pluz-border)' }}
          >
            <div
              className="px-5 py-3.5 border-b flex items-center justify-between"
              style={{ borderColor: 'var(--pluz-border)' }}
            >
              <h3 className="text-sm font-bold" style={{ color: 'var(--pluz-ink)' }}>
                Editar Planificador
              </h3>
              <button
                type="button"
                onClick={() => setUnlockModalOpen(false)}
                className="p-1 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleUnlockPlannerSubmit} className="p-5 space-y-3">
              <p className="text-xs" style={{ color: 'var(--pluz-muted)' }}>
                Ingresa la contraseña de <strong>Planificador</strong> para habilitar la edición de
                turnos, guardias y perfiles.
              </p>
              <input
                type="password"
                autoFocus
                value={passwordInput}
                onChange={(e) => {
                  setPasswordInput(e.target.value);
                  if (unlockError) setUnlockError(null);
                }}
                placeholder="Contraseña de Planificador"
                className="w-full px-3 py-2 text-xs rounded-lg border outline-none focus:ring-2"
                style={{
                  borderColor: unlockError ? 'var(--pluz-danger)' : 'var(--pluz-border)',
                }}
              />
              {unlockError && (
                <p className="text-xs font-semibold" style={{ color: 'var(--pluz-danger)' }}>
                  {unlockError}
                </p>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setUnlockModalOpen(false)}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer"
                  style={{ borderColor: 'var(--pluz-border)', color: 'var(--pluz-muted)' }}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={unlocking}
                  className="tactile-btn px-4 py-1.5 rounded-lg text-xs font-semibold text-white cursor-pointer disabled:opacity-60"
                  style={{ backgroundColor: 'var(--pluz-primary)' }}
                >
                  {unlocking ? 'Validando...' : 'Habilitar edición'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Profile CRUD Modal */}
      <SupervisorProfileModal
        open={profileModalOpen}
        onClose={() => setProfileModalOpen(false)}
        initialProfile={editingProfile}
        defaultGrupo={effectiveGrupo}
        availableGroups={availableGroups}
        onSave={handleSaveProfile}
        onDeactivate={handleDeactivateProfile}
      />
    </div>
  );
}

export default SupervisorsTab;
