import { useEffect, useMemo, useState } from 'react';
import {
  CalendarDays,
  ChevronDown,
  ChevronUp,
  Eye,
  MessageCircle,
  Moon,
  ShieldCheck,
  Sun,
  X,
  Zap,
} from 'lucide-react';
import { getTodayIsoDate } from '../../services/gasClient';
import { getSupDaySchedule, getSupRangeSchedule } from '../../services/supervisorsClient';
import {
  normalizeGroup,
  type OperalogGroup,
  type UserGroupScope,
  type UserSession,
} from '../../types/operalog';
import {
  createEmptyDayGuardia,
  makeEntryKey,
  type DayGuardia,
  type SupervisorDayEntry,
  type SupervisorProfile,
} from '../../types/supervisors';
import { buildCurrentWeekRange, getContrataColor, isWorkShift } from '../../utils/supervisorSchedule';
import { SupervisorDayCard } from './SupervisorDayCard';

export interface SupervisorQuickStripProps {
  user: UserSession;
  activeGroup: UserGroupScope;
  onOpenSupervisorsTab?: () => void;
}

function formatDigits(phone: string): string {
  return phone.replace(/\D+/g, '');
}

export function SupervisorQuickStrip({
  user,
  activeGroup,
  onOpenSupervisorsTab,
}: SupervisorQuickStripProps) {
  const isAdmin = user.rol === 'ADMIN';
  const todayIso = useMemo(() => getTodayIsoDate(), []);
  const currentWeek = useMemo(() => buildCurrentWeekRange(todayIso), [todayIso]);

  const effectiveGrupo: OperalogGroup = useMemo(() => {
    if (!isAdmin) return normalizeGroup(user.grupo, 'BT');
    if (activeGroup && activeGroup !== 'ALL') return activeGroup;
    return 'BT';
  }, [isAdmin, user.grupo, activeGroup]);

  const [profiles, setProfiles] = useState<SupervisorProfile[]>([]);
  const [entriesBySupDate, setEntriesBySupDate] = useState<Record<string, SupervisorDayEntry>>({});
  const [guardiaToday, setGuardiaToday] = useState<DayGuardia>(() =>
    createEmptyDayGuardia(todayIso, effectiveGrupo),
  );
  const [guardiasByDate, setGuardiasByDate] = useState<Record<string, DayGuardia>>({});
  const [loaded, setLoaded] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [weekExpanded, setWeekExpanded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setUnavailable(false);

    const load = async () => {
      try {
        if (isAdmin) {
          const res = await getSupRangeSchedule(
            currentWeek.startIso,
            currentWeek.endIso,
            effectiveGrupo,
          );
          if (cancelled) return;
          setProfiles(res.profiles);
          setEntriesBySupDate(res.entriesBySupDate);
          setGuardiasByDate(res.guardiasByDate);
          setGuardiaToday(
            res.guardiasByDate[todayIso] ?? createEmptyDayGuardia(todayIso, effectiveGrupo),
          );
          setLoaded(true);
        } else {
          const res = await getSupDaySchedule(todayIso, effectiveGrupo);
          if (cancelled) return;
          setProfiles(res.profiles);
          setEntriesBySupDate(res.entriesBySupDate);
          setGuardiaToday(res.guardia);
          setLoaded(true);
        }
      } catch {
        if (!cancelled) {
          // Silencioso si el GAS aún no fue actualizado para no interrumpir Registro Operativo
          setUnavailable(true);
          setLoaded(true);
        }
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [isAdmin, effectiveGrupo, todayIso, currentWeek.startIso, currentWeek.endIso]);

  const profilesById = useMemo(
    () => new Map(profiles.map((p) => [p.id, p])),
    [profiles],
  );

  const normalizedContrata = !isAdmin ? user.contratista.trim().toUpperCase() : '';

  const activeInspectors = useMemo(
    () =>
      profiles
        .filter((p) => p.activo && p.roles.includes('INSPECTOR'))
        .sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre)),
    [profiles],
  );

  const todayRows = useMemo(() => {
    const mapRow = (sup: SupervisorProfile) => {
      const entry = entriesBySupDate[makeEntryKey(sup.id, todayIso)];
      const companies = entry?.empresas ?? [];
      const isMine =
        normalizedContrata.length > 0 &&
        companies.some((c) => c.trim().toUpperCase() === normalizedContrata);
      return {
        id: sup.id,
        name: sup.nombre,
        phone: sup.celular,
        companies,
        shift: entry?.shift ?? '',
        isMine,
      };
    };

    const all = activeInspectors.map(mapRow);
    const sortMineFirst = (a: ReturnType<typeof mapRow>, b: ReturnType<typeof mapRow>) =>
      Number(b.isMine) - Number(a.isMine);

    const morning = all
      .filter((r) => r.shift === 'PE27' || r.shift === 'PE21')
      .sort(sortMineFirst);
    const afternoon = all.filter((r) => r.shift === 'PE28').sort(sortMineFirst);
    return { morning, afternoon };
  }, [activeInspectors, entriesBySupDate, todayIso, normalizedContrata]);

  const referiblesToday = useMemo(
    () =>
      guardiaToday.referible_ids
        .map((id) => profilesById.get(id))
        .filter((p): p is SupervisorProfile => Boolean(p)),
    [guardiaToday.referible_ids, profilesById],
  );

  if (!loaded || unavailable) return null;

  const renderPersonChip = (
    name: string,
    phone: string,
    highlight = false,
  ) => {
    const digits = formatDigits(phone);
    return (
      <span
        key={`${name}-${phone}`}
        className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-xs font-semibold border"
        style={{
          backgroundColor: highlight ? 'rgba(108, 171, 94, 0.14)' : '#F8FAFC',
          borderColor: highlight ? 'rgba(108, 171, 94, 0.5)' : 'var(--pluz-border)',
          color: 'var(--pluz-ink)',
        }}
      >
        {highlight && <ShieldCheck className="w-3 h-3 shrink-0" style={{ color: 'var(--pluz-success)' }} />}
        <span className="truncate max-w-[140px]">{name}</span>
        {digits && (
          <a
            href={`https://wa.me/51${digits}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-0.5 text-[11px] font-bold hover:underline"
            style={{ color: '#15803D' }}
            title={`WhatsApp ${phone}`}
          >
            <MessageCircle className="w-3 h-3" />
            <span className="hidden xl:inline">{phone}</span>
          </a>
        )}
      </span>
    );
  };

  // For contractor, show only their matched inspector(s) in the strip
  const stripMorning = !isAdmin
    ? todayRows.morning.filter((r) => r.isMine)
    : todayRows.morning;
  const stripAfternoon = !isAdmin
    ? todayRows.afternoon.filter((r) => r.isMine)
    : todayRows.afternoon;

  return (
    <div className="mb-4">
      <div
        className="rounded-xl border bg-white shadow-2xs overflow-hidden"
        style={{ borderColor: 'var(--pluz-border)' }}
      >
        {/* Top bicolor accent hairline */}
        <div className="h-1 w-full grid grid-cols-12">
          <div className="col-span-5" style={{ backgroundColor: 'var(--pluz-accent)' }} />
          <div className="col-span-7" style={{ backgroundColor: 'var(--pluz-success)' }} />
        </div>

        <div className="px-3.5 py-2 flex flex-wrap items-center justify-between gap-2.5">
          {/* Left: Badge + Shifts summary */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 min-w-0">
            <div className="inline-flex items-center gap-1.5 shrink-0">
              <span
                className="w-5 h-5 rounded-md flex items-center justify-center"
                style={{ backgroundColor: 'var(--pluz-primary)' }}
              >
                <Zap className="w-3 h-3" style={{ color: 'var(--pluz-accent)' }} fill="currentColor" />
              </span>
              <span className="text-xs font-extrabold tracking-tight" style={{ color: 'var(--pluz-primary)' }}>
                Supervisión PLUZ · {effectiveGrupo}
              </span>
            </div>

            {/* Referible */}
            {referiblesToday.length > 0 && (
              <div className="inline-flex items-center gap-1.5 text-xs">
                <span className="text-[11px] font-bold uppercase text-slate-500">Ref:</span>
                {referiblesToday.map((p) => renderPersonChip(p.nombre, p.celular))}
              </div>
            )}

            {/* Mañana */}
            <div className="inline-flex items-center gap-1.5 text-xs">
              <span
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-extrabold uppercase"
                style={{ backgroundColor: 'rgba(251, 193, 64, 0.25)', color: '#78350F' }}
              >
                <Sun className="w-3 h-3" />
                08-16h
              </span>
              {stripMorning.length === 0 ? (
                <span className="text-[11px] text-slate-400">Sin asignar</span>
              ) : (
                stripMorning.map((r) => renderPersonChip(r.name, r.phone, r.isMine))
              )}
            </div>

            {/* Tarde */}
            <div className="inline-flex items-center gap-1.5 text-xs">
              <span
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-extrabold uppercase"
                style={{ backgroundColor: '#DBEAFE', color: '#1E3A8A' }}
              >
                <Moon className="w-3 h-3" />
                16-24h
              </span>
              {stripAfternoon.length === 0 ? (
                <span className="text-[11px] text-slate-400">Sin asignar</span>
              ) : (
                stripAfternoon.map((r) => renderPersonChip(r.name, r.phone, r.isMine))
              )}
            </div>
          </div>

          {/* Right: Actions */}
          <div className="flex items-center gap-2 shrink-0 ml-auto">
            {isAdmin ? (
              <>
                <button
                  type="button"
                  onClick={() => setWeekExpanded((prev) => !prev)}
                  className="tactile-btn inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold border cursor-pointer hover:bg-slate-50"
                  style={{ borderColor: 'var(--pluz-border)', color: 'var(--pluz-primary)' }}
                >
                  <CalendarDays className="w-3.5 h-3.5" />
                  <span>{weekExpanded ? 'Ocultar semana' : 'Ver semana'}</span>
                  {weekExpanded ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>
                {onOpenSupervisorsTab && (
                  <button
                    type="button"
                    onClick={onOpenSupervisorsTab}
                    className="tactile-btn inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold text-white cursor-pointer"
                    style={{ backgroundColor: 'var(--pluz-primary)' }}
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Abrir rol</span>
                  </button>
                )}
              </>
            ) : (
              <button
                type="button"
                onClick={() => setModalOpen(true)}
                className="tactile-btn inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold border cursor-pointer hover:bg-slate-50"
                style={{ borderColor: 'var(--pluz-primary)', color: 'var(--pluz-primary)' }}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Ver ficha del día</span>
              </button>
            )}
          </div>
        </div>

        {/* Expanded Weekly Mini-Table for ADMIN */}
        {isAdmin && weekExpanded && (
          <div className="border-t px-3.5 py-3 bg-slate-50/70 overflow-x-auto" style={{ borderColor: 'var(--pluz-border)' }}>
            <div className="text-[11px] font-bold uppercase tracking-wider mb-2" style={{ color: 'var(--pluz-primary)' }}>
              Programación de la semana ({currentWeek.startIso} → {currentWeek.endIso})
            </div>
            <table className="w-full text-[11px] border-collapse bg-white rounded-lg overflow-hidden border" style={{ borderColor: 'var(--pluz-border)' }}>
              <thead>
                <tr style={{ backgroundColor: '#2B4D9B', color: '#FFFFFF' }}>
                  <th className="px-2.5 py-1.5 text-left font-bold">Bloque / Inspector</th>
                  {currentWeek.days.map((d) => (
                    <th
                      key={d.iso}
                      className="px-2 py-1.5 text-center font-bold"
                      style={{
                        backgroundColor: d.iso === todayIso ? 'var(--pluz-accent)' : undefined,
                        color: d.iso === todayIso ? '#1E293B' : undefined,
                      }}
                    >
                      {d.dow} {d.dayNum}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr className="border-t bg-blue-50/50" style={{ borderColor: 'var(--pluz-border)' }}>
                  <td className="px-2.5 py-1.5 font-bold text-blue-900">Referible</td>
                  {currentWeek.days.map((d) => {
                    const g = guardiasByDate[d.iso];
                    const name = (g?.referible_ids ?? [])
                      .map((id) => profilesById.get(id)?.nombre)
                      .filter(Boolean)
                      .join(', ');
                    return (
                      <td key={d.iso} className="px-2 py-1.5 text-center text-blue-900 font-semibold truncate max-w-[95px]">
                        {name || '—'}
                      </td>
                    );
                  })}
                </tr>
                <tr className="border-t bg-emerald-50/50" style={{ borderColor: 'var(--pluz-border)' }}>
                  <td className="px-2.5 py-1.5 font-bold text-emerald-900">Coordinación</td>
                  {currentWeek.days.map((d) => {
                    const g = guardiasByDate[d.iso];
                    const names = (g?.coordinacion_ids ?? [])
                      .map((id) => profilesById.get(id)?.nombre)
                      .filter(Boolean);
                    return (
                      <td key={d.iso} className="px-2 py-1.5 text-center text-emerald-900 font-semibold truncate max-w-[95px]" title={names.join(', ')}>
                        {names.length > 0 ? names[0] + (names.length > 1 ? ` +${names.length - 1}` : '') : '—'}
                      </td>
                    );
                  })}
                </tr>
                {activeInspectors
                  .filter((sup) =>
                    currentWeek.days.some(
                      (d) => (entriesBySupDate[makeEntryKey(sup.id, d.iso)]?.shift ?? '') !== '',
                    ),
                  )
                  .map((sup) => (
                  <tr key={sup.id} className="border-t" style={{ borderColor: 'var(--pluz-border)' }}>
                    <td className="px-2.5 py-1.5 font-semibold text-slate-800">
                      {sup.nombre}
                    </td>
                    {currentWeek.days.map((d) => {
                      const entry = entriesBySupDate[makeEntryKey(sup.id, d.iso)];
                      const shift = entry?.shift ?? '';
                      const entryEmpresas = isWorkShift(shift) ? (entry?.empresas ?? []) : [];
                      let label = '—';
                      let bg = '#FFFFFF';
                      let fg = '#94A3B8';
                      if (shift === 'PE27' || shift === 'PE21') {
                        label = 'Mañana';
                        bg = '#DBEAFE';
                        fg = '#1E40AF';
                      } else if (shift === 'PE28') {
                        label = 'Tarde';
                        bg = '#EDE9FE';
                        fg = '#5B21B6';
                      } else if (shift === 'FDSO') {
                        label = 'Franco';
                        bg = '#DCFCE7';
                        fg = '#166534';
                      } else if (shift === 'VAC') {
                        label = 'Vac.';
                        bg = '#FEF08A';
                        fg = '#854D0E';
                      } else if (shift === 'COMP') {
                        label = 'Comp.';
                        bg = '#FFEDD5';
                        fg = '#9A3412';
                      }
                      return (
                        <td
                          key={d.iso}
                          className="px-2 py-1.5 text-center font-bold"
                          style={{ backgroundColor: bg, color: fg }}
                          title={
                            entryEmpresas.length > 0
                              ? `${label} — ${entryEmpresas.join(', ')}`
                              : label
                          }
                        >
                          <div className="flex flex-col items-center gap-0.5">
                            <span>{label}</span>
                            {entryEmpresas.length > 0 && (
                              <div className="flex flex-wrap items-center justify-center gap-0.5">
                                {entryEmpresas.map((emp) => (
                                  <span
                                    key={emp}
                                    className="w-1.5 h-1.5 rounded-full"
                                    style={{ backgroundColor: getContrataColor(emp) }}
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
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Contractor Full Day Card Modal */}
      {!isAdmin && modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-label="Ficha de Supervisión PLUZ del día"
        >
          <div className="modal-surface relative w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-2xl">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="absolute right-3 top-3 z-10 p-1.5 rounded-full bg-white/90 hover:bg-white shadow border text-slate-600 cursor-pointer"
              aria-label="Cerrar ficha"
            >
              <X className="w-4 h-4" />
            </button>
            <SupervisorDayCard
              fecha={todayIso}
              grupo={effectiveGrupo}
              profiles={profiles}
              entriesBySupDate={entriesBySupDate}
              guardia={guardiaToday}
              highlightContrata={user.contratista}
              isAdmin={false}
            />
          </div>
        </div>
      )}
    </div>
  );
}

export default SupervisorQuickStrip;
