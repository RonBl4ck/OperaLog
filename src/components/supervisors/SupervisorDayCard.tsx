import { Copy, MessageCircle, Zap, ShieldCheck, Clock, Sun, Moon } from 'lucide-react';
import { getGroupLabel, type OperalogGroup } from '../../types/operalog';
import {
  makeEntryKey,
  type DayGuardia,
  type SupervisorDayEntry,
  type SupervisorProfile,
} from '../../types/supervisors';
import { formatLongSpanishDate, resolveDayCoordinators } from '../../utils/supervisorSchedule';

export interface SupervisorDayCardProps {
  fecha: string;
  grupo: OperalogGroup;
  profiles: SupervisorProfile[];
  entriesBySupDate: Record<string, SupervisorDayEntry>;
  guardia: DayGuardia;
  highlightContrata?: string;
  isAdmin: boolean;
  onCopyWhatsApp?: () => void;
  loading?: boolean;
}

function getHeaderTitle(grupo: OperalogGroup): string {
  const upper = grupo.trim().toUpperCase();
  if (upper === 'BT') return 'EMERGENCIA DE BAJA TENSIÓN';
  if (upper === 'AP') return 'EMERGENCIA DE ALUMBRADO PÚBLICO';
  if (upper === 'MT') return 'EMERGENCIA DE MEDIA TENSIÓN';
  return `PROGRAMACIÓN ${getGroupLabel(upper).toUpperCase()}`;
}

function getInspectorColumnLabel(grupo: OperalogGroup): string {
  const upper = grupo.trim().toUpperCase();
  if (upper === 'BT') return 'INSPECTOR EBT';
  if (upper === 'AP') return 'INSPECTOR EAP';
  return `INSPECTOR ${upper}`;
}

function formatPhoneDigits(phone: string): string {
  return phone.replace(/\D+/g, '');
}

export function SupervisorDayCard({
  fecha,
  grupo,
  profiles,
  entriesBySupDate,
  guardia,
  highlightContrata,
  isAdmin,
  onCopyWhatsApp,
  loading = false,
}: SupervisorDayCardProps) {
  const profilesById = new Map(profiles.map((p) => [p.id, p]));
  const normalizedHighlight = (highlightContrata ?? '').trim().toUpperCase();

  const referibles = guardia.referible_ids
    .map((id) => profilesById.get(id))
    .filter((p): p is SupervisorProfile => Boolean(p));

  const resolvedCoordinators = resolveDayCoordinators(fecha, guardia, entriesBySupDate, profilesById)
    .filter((c): c is typeof c & { profile: SupervisorProfile } => Boolean(c.profile))
    .map((c) => ({
      id: `${c.slotId}-${c.profile.id}`,
      name: c.profile.nombre,
      companies: c.companies,
      phone: c.profile.celular,
    }));

  const activeInspectors = profiles
    .filter((p) => p.activo && p.roles.includes('INSPECTOR'))
    .sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre));

  const resolveRow = (sup: SupervisorProfile) => {
    const entry = entriesBySupDate[makeEntryKey(sup.id, fecha)];
    const companies = entry?.empresas ?? [];
    return {
      id: sup.id,
      name: sup.nombre,
      companies,
      phone: sup.celular,
      shift: entry?.shift ?? '',
    };
  };

  const matchesHighlight = (companies: string[]) =>
    normalizedHighlight.length > 0 &&
    companies.some((c) => c.trim().toUpperCase() === normalizedHighlight);

  const isContrataScoped = !isAdmin && normalizedHighlight.length > 0;

  const visibleCoordinators = isContrataScoped
    ? resolvedCoordinators.filter((c) => matchesHighlight(c.companies))
    : resolvedCoordinators;

  const allMorningRows = activeInspectors
    .map(resolveRow)
    .filter((r) => r.shift === 'PE27' || r.shift === 'PE21');

  const allAfternoonRows = activeInspectors
    .map(resolveRow)
    .filter((r) => r.shift === 'PE28');

  const morningRows = isContrataScoped
    ? allMorningRows.filter((r) => matchesHighlight(r.companies))
    : allMorningRows;

  const afternoonRows = isContrataScoped
    ? allAfternoonRows.filter((r) => matchesHighlight(r.companies))
    : allAfternoonRows;

  const offRows = activeInspectors
    .map(resolveRow)
    .filter((r) => r.shift === 'FDSO' || r.shift === 'VAC' || r.shift === 'COMP');

  const getVisibleCompanies = (companies: string[]) =>
    isContrataScoped
      ? companies.filter((c) => c.trim().toUpperCase() === normalizedHighlight)
      : companies;

  const renderContactCell = (phone: string) => {
    const digits = formatPhoneDigits(phone);
    if (!digits) {
      return <span className="text-xs text-slate-400">Sin contacto</span>;
    }
    return (
      <a
        href={`https://wa.me/51${digits}`}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center justify-end gap-2 group"
        title={`Abrir chat de WhatsApp (${phone})`}
        aria-label={`WhatsApp ${phone}`}
      >
        <span className="font-bold text-sm tabular-nums group-hover:underline" style={{ color: '#1E3A8A' }}>
          {phone}
        </span>
        <span
          className="inline-flex items-center justify-center w-6 h-6 rounded-full border transition-colors group-hover:bg-emerald-50"
          style={{
            borderColor: 'rgba(108, 171, 94, 0.45)',
            color: '#15803D',
          }}
        >
          <MessageCircle className="w-3.5 h-3.5" />
        </span>
      </a>
    );
  };

  const renderShiftTable = (
    title: string,
    hoursLabel: string,
    rows: ReturnType<typeof resolveRow>[],
    accentBg: string,
    accentColor: string,
    Icon: typeof Sun,
  ) => (
    <div className="rounded-xl overflow-hidden border" style={{ borderColor: 'var(--pluz-border)' }}>
      {/* Shift Banner */}
      <div className="grid grid-cols-12 items-center border-b" style={{ borderColor: 'var(--pluz-border)' }}>
        <div
          className="col-span-5 sm:col-span-4 px-4 py-2.5 flex items-center justify-center gap-2 font-extrabold text-xs sm:text-sm tracking-wide uppercase"
          style={{ backgroundColor: accentBg, color: accentColor }}
        >
          <Icon className="w-4 h-4 shrink-0" />
          <span>{title}</span>
        </div>
        <div
          className="col-span-7 sm:col-span-8 px-4 py-2.5 flex items-center justify-center gap-1.5 font-extrabold text-xs sm:text-sm tracking-wide"
          style={{ backgroundColor: '#EEF3FB', color: '#1E3A8A' }}
        >
          <Clock className="w-3.5 h-3.5 shrink-0 opacity-80" />
          <span>{hoursLabel}</span>
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-sm border-collapse">
          <thead>
            <tr style={{ backgroundColor: '#2B4D9B', color: '#FFFFFF' }}>
              <th
                className={`px-4 py-2.5 text-left font-bold text-xs tracking-wider uppercase ${
                  isAdmin ? 'w-[34%]' : 'w-[42%]'
                }`}
              >
                {getInspectorColumnLabel(grupo)}
              </th>
              {isAdmin ? (
                <th className="px-4 py-2.5 text-center font-bold text-xs tracking-wider uppercase w-[42%]">
                  EMPRESAS
                </th>
              ) : (
                <th className="px-4 py-2.5 text-center font-bold text-xs tracking-wider uppercase w-[30%]">
                  HORARIO
                </th>
              )}
              <th
                className={`px-4 py-2.5 text-right font-bold text-xs tracking-wider uppercase ${
                  isAdmin ? 'w-[24%]' : 'w-[28%]'
                }`}
              >
                CONTACTO
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td
                  colSpan={3}
                  className="px-4 py-5 text-center text-xs"
                  style={{ color: 'var(--pluz-muted)', backgroundColor: '#FFFFFF' }}
                >
                  Sin inspectores asignados en este turno.
                </td>
              </tr>
            ) : (
              rows.map((row, idx) => {
                const isMine = matchesHighlight(row.companies);
                return (
                  <tr
                    key={row.id}
                    className="border-t transition-colors"
                    style={{
                      borderColor: 'var(--pluz-border)',
                      backgroundColor: isMine
                        ? 'rgba(108, 171, 94, 0.12)'
                        : idx % 2 === 1
                          ? '#F8FAFC'
                          : '#FFFFFF',
                    }}
                  >
                    <td className="px-4 py-3 font-semibold" style={{ color: 'var(--pluz-ink)' }}>
                      <div className="flex flex-wrap items-center gap-2">
                        <span>{row.name}</span>
                        {isMine && (
                          <span
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide"
                            style={{
                              backgroundColor: 'var(--pluz-success)',
                              color: '#FFFFFF',
                            }}
                          >
                            <ShieldCheck className="w-3 h-3" />
                            Tu inspector
                          </span>
                        )}
                      </div>
                    </td>
                    {isAdmin ? (
                      <td className="px-4 py-3 text-center">
                        {getVisibleCompanies(row.companies).length === 0 ? (
                          <span className="text-xs text-slate-400">General</span>
                        ) : (
                          <div className="inline-flex flex-wrap items-center justify-center gap-1.5">
                            {getVisibleCompanies(row.companies).map((emp) => {
                              const empHit =
                                normalizedHighlight.length > 0 &&
                                emp.trim().toUpperCase() === normalizedHighlight;
                              return (
                                <span
                                  key={emp}
                                  className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-bold border"
                                  style={{
                                    backgroundColor: empHit
                                      ? 'var(--pluz-primary)'
                                      : '#F1F5F9',
                                    color: empHit ? '#FFFFFF' : '#1E293B',
                                    borderColor: empHit
                                      ? 'var(--pluz-primary)'
                                      : '#CBD5E1',
                                  }}
                                >
                                  {emp}
                                </span>
                              );
                            })}
                          </div>
                        )}
                      </td>
                    ) : (
                      <td className="px-4 py-3 text-center font-medium text-slate-700">
                        {hoursLabel}
                      </td>
                    )}
                    <td className="px-4 py-3 text-right">{renderContactCell(row.phone)}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );

  return (
    <div
      className="max-w-4xl mx-auto rounded-2xl border bg-white shadow-sm overflow-hidden"
      style={{ borderColor: 'var(--pluz-border)' }}
    >
      {/* Corporate Header matching PLUZ reference image */}
      <div className="grid grid-cols-12 items-stretch">
        <div className="col-span-4 sm:col-span-4 bg-white px-4 py-3.5 flex items-center justify-center gap-2 border-b" style={{ borderColor: 'var(--pluz-border)' }}>
          <div
            className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
            style={{ backgroundColor: 'var(--pluz-primary)' }}
          >
            <Zap className="w-4 h-4" style={{ color: 'var(--pluz-accent)' }} fill="currentColor" />
          </div>
          <span
            className="text-xl sm:text-2xl font-black tracking-tight"
            style={{ color: '#2B4D9B' }}
          >
            PLUZ
          </span>
        </div>
        <div
          className="col-span-8 sm:col-span-8 px-4 py-3.5 flex items-center justify-center text-center"
          style={{ backgroundColor: '#2B4D9B', color: '#FFFFFF' }}
        >
          <h2 className="text-sm sm:text-xl font-extrabold tracking-wide uppercase">
            {getHeaderTitle(grupo)}
          </h2>
        </div>
      </div>

      {/* Date Bar + Bicolor Yellow/Green Stripe */}
      <div
        className="px-4 py-2.5 text-center font-bold text-sm sm:text-base"
        style={{ backgroundColor: '#EEF3FB', color: '#1E3A8A' }}
      >
        {formatLongSpanishDate(fecha)}
      </div>
      <div className="h-1.5 w-full grid grid-cols-12">
        <div className="col-span-5" style={{ backgroundColor: 'var(--pluz-accent)' }} />
        <div className="col-span-7" style={{ backgroundColor: 'var(--pluz-success)' }} />
      </div>

      {loading ? (
        <div className="py-16 text-center text-sm" style={{ color: 'var(--pluz-muted)' }}>
          Cargando programación del día...
        </div>
      ) : (
        <div className="p-4 sm:p-6 space-y-5">
          {/* REFERIBLE */}
          <div className="rounded-xl overflow-hidden border" style={{ borderColor: 'var(--pluz-border)' }}>
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr style={{ backgroundColor: '#2B4D9B', color: '#FFFFFF' }}>
                  <th className="px-4 py-2.5 text-left font-bold text-xs tracking-wider uppercase w-[42%]">
                    REFERIBLE
                  </th>
                  <th className="px-4 py-2.5 text-center font-bold text-xs tracking-wider uppercase w-[30%]">
                    HORARIO
                  </th>
                  <th className="px-4 py-2.5 text-right font-bold text-xs tracking-wider uppercase w-[28%]">
                    CONTACTO
                  </th>
                </tr>
              </thead>
              <tbody>
                {referibles.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="px-4 py-3.5 text-center text-xs text-slate-400">
                      Sin referible asignado para hoy.
                    </td>
                  </tr>
                ) : (
                  referibles.map((p) => (
                    <tr key={p.id} className="border-t" style={{ borderColor: 'var(--pluz-border)' }}>
                      <td className="px-4 py-3 font-semibold" style={{ color: 'var(--pluz-ink)' }}>
                        {p.nombre}
                      </td>
                      <td className="px-4 py-3 text-center font-medium text-slate-700">
                        {guardia.referible_horario}
                      </td>
                      <td className="px-4 py-3 text-right">{renderContactCell(p.celular)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* COORDINACIÓN */}
          <div className="rounded-xl overflow-hidden border" style={{ borderColor: 'var(--pluz-border)' }}>
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr style={{ backgroundColor: '#2B4D9B', color: '#FFFFFF' }}>
                  <th
                    className={`px-4 py-2.5 text-left font-bold text-xs tracking-wider uppercase ${
                      isAdmin ? 'w-[30%]' : 'w-[42%]'
                    }`}
                  >
                    COORDINACIÓN
                  </th>
                  {isAdmin && (
                    <th className="px-4 py-2.5 text-center font-bold text-xs tracking-wider uppercase w-[28%]">
                      EMPRESAS
                    </th>
                  )}
                  <th
                    className={`px-4 py-2.5 text-center font-bold text-xs tracking-wider uppercase ${
                      isAdmin ? 'w-[18%]' : 'w-[30%]'
                    }`}
                  >
                    HORARIO
                  </th>
                  <th
                    className={`px-4 py-2.5 text-right font-bold text-xs tracking-wider uppercase ${
                      isAdmin ? 'w-[24%]' : 'w-[28%]'
                    }`}
                  >
                    CONTACTO
                  </th>
                </tr>
              </thead>
              <tbody>
                {visibleCoordinators.length === 0 ? (
                  <tr>
                    <td
                      colSpan={isAdmin ? 4 : 3}
                      className="px-4 py-3.5 text-center text-xs text-slate-400"
                    >
                      {isContrataScoped
                        ? 'Sin coordinación asignada para tu contrata hoy.'
                        : 'Sin coordinación asignada para hoy.'}
                    </td>
                  </tr>
                ) : (
                  visibleCoordinators.map((coord, idx) => {
                    const isMine = matchesHighlight(coord.companies);
                    const shownCompanies = getVisibleCompanies(coord.companies);
                    return (
                      <tr
                        key={coord.id}
                        className="border-t"
                        style={{
                          borderColor: 'var(--pluz-border)',
                          backgroundColor: isMine
                            ? 'rgba(108, 171, 94, 0.12)'
                            : idx % 2 === 1
                              ? '#F8FAFC'
                              : '#FFFFFF',
                        }}
                      >
                        <td className="px-4 py-3 font-semibold" style={{ color: 'var(--pluz-ink)' }}>
                          {coord.name}
                        </td>
                        {isAdmin && (
                          <td className="px-4 py-3 text-center">
                            {shownCompanies.length === 0 ? (
                              <span className="text-xs text-slate-400">General</span>
                            ) : (
                              <div className="inline-flex flex-wrap items-center justify-center gap-1.5">
                                {shownCompanies.map((emp) => {
                                  const empHit =
                                    normalizedHighlight.length > 0 &&
                                    emp.trim().toUpperCase() === normalizedHighlight;
                                  return (
                                    <span
                                      key={emp}
                                      className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-bold border"
                                      style={{
                                        backgroundColor: empHit
                                          ? 'var(--pluz-primary)'
                                          : '#F1F5F9',
                                        color: empHit ? '#FFFFFF' : '#1E293B',
                                        borderColor: empHit
                                          ? 'var(--pluz-primary)'
                                          : '#CBD5E1',
                                      }}
                                    >
                                      {emp}
                                    </span>
                                  );
                                })}
                              </div>
                            )}
                          </td>
                        )}
                        <td className="px-4 py-3 text-center font-medium text-slate-700">
                          {guardia.coordinacion_horario}
                        </td>
                        <td className="px-4 py-3 text-right">{renderContactCell(coord.phone)}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* TURNO MAÑANA */}
          {renderShiftTable(
            'TURNO MAÑANA',
            '08:00 - 16:00 HRS',
            morningRows,
            'var(--pluz-accent)',
            '#1E293B',
            Sun,
          )}

          {/* TURNO TARDE */}
          {renderShiftTable(
            'TURNO TARDE',
            '16:00 - 24:00 HRS',
            afternoonRows,
            '#DBEAFE',
            '#1E3A8A',
            Moon,
          )}

          {/* Admin-only Footer: Francos/Vacaciones + Copy WhatsApp */}
          {isAdmin && (
            <div
              className="pt-3 border-t flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              style={{ borderColor: 'var(--pluz-border)' }}
            >
              <div className="text-xs" style={{ color: 'var(--pluz-muted)' }}>
                {offRows.length > 0 ? (
                  <span>
                    <strong className="text-slate-700">Franco / Vacaciones / Compensatorio hoy:</strong>{' '}
                    {offRows
                      .map((r) => {
                        const lbl =
                          r.shift === 'VAC'
                            ? 'Vacaciones'
                            : r.shift === 'COMP'
                              ? 'Compensatorio'
                              : 'Franco';
                        return `${r.name} (${lbl})`;
                      })
                      .join(' · ')}
                  </span>
                ) : (
                  <span>Todo el personal operativo en turno hoy.</span>
                )}
              </div>

              {onCopyWhatsApp && (
                <button
                  type="button"
                  onClick={onCopyWhatsApp}
                  className="tactile-btn inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border cursor-pointer hover:bg-slate-50 shrink-0"
                  style={{
                    borderColor: 'var(--pluz-border)',
                    color: 'var(--pluz-primary)',
                  }}
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copiar para WhatsApp</span>
                </button>
              )}
            </div>
          )}

          {!isAdmin && (
            <div className="flex items-center justify-center gap-1.5 text-[11px] pt-1" style={{ color: 'var(--pluz-muted)' }}>
              <MessageCircle className="w-3 h-3" style={{ color: '#15803D' }} />
              <span>Haz clic en el número o en el ícono verde para abrir el chat de WhatsApp.</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default SupervisorDayCard;
