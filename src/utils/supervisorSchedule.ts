import {
  COORD_SLOT_IDS,
  makeEntryKey,
  type DayGuardia,
  type PlannerBrush,
  type ScheduleDay,
  type ScheduleValidationResult,
  type ShiftBlock,
  type ShiftCode,
  type SupervisorDayEntry,
  type SupervisorProfile,
  type ValidationAlert,
  type WeekSegment,
} from '../types/supervisors';

const DAY_NAMES: ScheduleDay['dow'][] = ['DO', 'LU', 'MA', 'MI', 'JU', 'VI', 'SA'];

export const CONTRATA_COLOR_MAP: Record<string, string> = {
  ALFACO: '#EF4444',
  COBRA: '#2563EB',
  INMEL: '#16A34A',
  LARI: '#F59E0B',
  DOMINION: '#9333EA',
  PA: '#06B6D4',
  'ALFACO AP': '#EF4444',
  'COBRA AP': '#2563EB',
  'LARI AP': '#16A34A',
  LUMINA: '#F59E0B',
  ALFA: '#E11D48',
  BETA: '#0891B2',
};

export const CONTRATA_FALLBACK_PALETTE: string[] = [
  '#E11D48',
  '#0284C7',
  '#059669',
  '#7C3AED',
  '#EA580C',
  '#0D9488',
  '#4F46E5',
  '#CA8A04',
  '#DB2777',
  '#475569',
];

export function getContrataColor(name: string): string {
  const key = name.trim().toUpperCase();
  if (CONTRATA_COLOR_MAP[key]) {
    return CONTRATA_COLOR_MAP[key];
  }
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return CONTRATA_FALLBACK_PALETTE[hash % CONTRATA_FALLBACK_PALETTE.length];
}

export function isWorkShift(shift: ShiftCode): boolean {
  return shift === 'PE27' || shift === 'PE28' || shift === 'PE21';
}
const LONG_DAY_NAMES = [
  'domingo',
  'lunes',
  'martes',
  'miércoles',
  'jueves',
  'viernes',
  'sábado',
];
const LONG_MONTH_NAMES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

export function parseIsoDateLocal(iso: string): Date {
  const [y, m, d] = iso.split('-').map((n) => Number(n));
  return new Date(y, (m || 1) - 1, d || 1);
}

export function formatDateToIso(d: Date): string {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function formatLongSpanishDate(iso: string): string {
  const d = parseIsoDateLocal(iso);
  const dow = LONG_DAY_NAMES[d.getDay()] ?? '';
  const month = LONG_MONTH_NAMES[d.getMonth()] ?? '';
  return `${dow}, ${d.getDate()} de ${month} de ${d.getFullYear()}`;
}

export function getMondayOfWeek(d: Date): Date {
  const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const day = copy.getDay(); // 0=Sun, 1=Mon, ..., 6=Sat
  const diff = day === 0 ? -6 : 1 - day;
  copy.setDate(copy.getDate() + diff);
  return copy;
}

export function getIsoWeekNumber(d: Date): number {
  const utc = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  return Math.ceil(((utc.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}

function buildScheduleDaysAndWeeks(startDate: Date, endDate: Date): {
  startIso: string;
  endIso: string;
  days: ScheduleDay[];
  weeks: WeekSegment[];
} {
  const days: ScheduleDay[] = [];
  const weekMap = new Map<string, WeekSegment>();

  const cur = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());
  const end = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate());

  // Cap at 62 days to prevent accidental huge grids
  let guard = 0;
  while (cur <= end && guard < 62) {
    const monday = getMondayOfWeek(cur);
    const weekKey = formatDateToIso(monday);
    const isoWeek = getIsoWeekNumber(cur);
    const dayObj: ScheduleDay = {
      iso: formatDateToIso(cur),
      dayNum: cur.getDate(),
      monthNum: cur.getMonth() + 1,
      dow: DAY_NAMES[cur.getDay()],
      isWeekend: cur.getDay() === 0 || cur.getDay() === 6,
      weekKey,
    };
    days.push(dayObj);

    let seg = weekMap.get(weekKey);
    if (!seg) {
      seg = {
        key: weekKey,
        label: `SEMANA ${isoWeek}`,
        isoWeek,
        days: [],
      };
      weekMap.set(weekKey, seg);
    }
    seg.days.push(dayObj);

    cur.setDate(cur.getDate() + 1);
    guard++;
  }

  return {
    startIso: days[0]?.iso ?? formatDateToIso(startDate),
    endIso: days[days.length - 1]?.iso ?? formatDateToIso(endDate),
    days,
    weeks: Array.from(weekMap.values()),
  };
}

export function buildCurrentWeekRange(anchorIsoDate: string): {
  startIso: string;
  endIso: string;
  days: ScheduleDay[];
  weeks: WeekSegment[];
} {
  const anchor = parseIsoDateLocal(anchorIsoDate);
  const monday = getMondayOfWeek(anchor);
  const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
  return buildScheduleDaysAndWeeks(monday, sunday);
}

export function buildFourWeekRange(anchorIsoDate: string): {
  startIso: string;
  endIso: string;
  days: ScheduleDay[];
  weeks: WeekSegment[];
} {
  const anchor = parseIsoDateLocal(anchorIsoDate);
  const monday = getMondayOfWeek(anchor);
  const end = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 27);
  return buildScheduleDaysAndWeeks(monday, end);
}

export function shiftFourWeekAnchor(anchorIsoDate: string, deltaBlocks: number): string {
  const monday = getMondayOfWeek(parseIsoDateLocal(anchorIsoDate));
  monday.setDate(monday.getDate() + deltaBlocks * 28);
  return formatDateToIso(monday);
}

export function buildCustomWeekSegments(
  startIso: string,
  endIso: string,
): {
  startIso: string;
  endIso: string;
  days: ScheduleDay[];
  weeks: WeekSegment[];
} {
  const s = parseIsoDateLocal(startIso);
  const e = parseIsoDateLocal(endIso);
  if (e < s) {
    return buildScheduleDaysAndWeeks(e, s);
  }
  return buildScheduleDaysAndWeeks(s, e);
}

export function getBlockCellState(
  shift: ShiftCode,
  block: ShiftBlock,
): { mark: '' | 'T' | 'F' | 'V' | 'C'; blocked: boolean; reason?: string } {
  if (shift === 'FDSO') return { mark: 'F', blocked: false };
  if (shift === 'VAC') return { mark: 'V', blocked: false };
  if (shift === 'COMP') return { mark: 'C', blocked: false };

  if (block === 'MORNING') {
    if (shift === 'PE27' || shift === 'PE21') return { mark: 'T', blocked: false };
    if (shift === 'PE28') {
      return {
        mark: '',
        blocked: true,
        reason: 'Ya está asignado en Turno Tarde (16:00 - 24:00)',
      };
    }
    return { mark: '', blocked: false };
  }

  // AFTERNOON
  if (shift === 'PE28') return { mark: 'T', blocked: false };
  if (shift === 'PE27' || shift === 'PE21') {
    return {
      mark: '',
      blocked: true,
      reason: 'Ya está asignado en Turno Mañana (08:00 - 16:00)',
    };
  }
  return { mark: '', blocked: false };
}

export function applyBlockShiftClick(
  current: ShiftCode,
  block: ShiftBlock,
  brush: PlannerBrush,
): { next: ShiftCode; rejectedReason?: string } {
  const state = getBlockCellState(current, block);

  if (state.blocked) {
    return {
      next: current,
      rejectedReason: state.reason ?? 'Bloqueado por asignación en el turno opuesto.',
    };
  }

  if (brush === '') return { next: '' };
  if (brush === 'FDSO') return { next: 'FDSO' };
  if (brush === 'VAC') return { next: 'VAC' };
  if (brush === 'COMP') return { next: 'COMP' };

  // brush === 'WORK'
  const target: ShiftCode = block === 'MORNING' ? 'PE27' : 'PE28';
  return { next: target };
}

export interface ResolvedDayCoordinator {
  slotIndex: 0 | 1;
  slotId: string;
  id: string;
  profile?: SupervisorProfile;
  companies: string[];
}

export function resolveDayCoordinators(
  dateIso: string,
  guardia: DayGuardia | undefined,
  entriesBySupDate: Record<string, SupervisorDayEntry>,
  profilesById: Map<string, SupervisorProfile>,
): ResolvedDayCoordinator[] {
  return ([0, 1] as const).map((slotIndex) => {
    const slotId = COORD_SLOT_IDS[slotIndex];
    const slotEntry = entriesBySupDate[makeEntryKey(slotId, dateIso)];
    const coordId = (slotEntry?.shift || guardia?.coordinacion_ids[slotIndex] || '').trim();
    const profile = coordId ? profilesById.get(coordId) : undefined;
    const companies = slotEntry?.empresas ?? [];
    return {
      slotIndex,
      slotId,
      id: coordId,
      profile,
      companies,
    };
  });
}

export function applyCompanyBrushToCoordSlot(
  entry: SupervisorDayEntry | undefined,
  coordId: string,
  company: string | null,
  mode: 'add' | 'remove' | 'clear',
): { nextCompanies: string[]; changed: boolean; rejectedReason?: string } {
  const cur = entry?.empresas ?? [];
  if (!coordId) {
    return {
      nextCompanies: cur,
      changed: false,
      rejectedReason: 'Asigna primero un coordinador antes de marcar una contrata.',
    };
  }
  if (mode === 'clear') {
    return { nextCompanies: [], changed: cur.length > 0 };
  }
  if (mode === 'add' && company) {
    if (cur.includes(company)) return { nextCompanies: cur, changed: false };
    return { nextCompanies: [...cur, company], changed: true };
  }
  if (mode === 'remove' && company) {
    if (!cur.includes(company)) return { nextCompanies: cur, changed: false };
    return { nextCompanies: cur.filter((c) => c !== company), changed: true };
  }
  return { nextCompanies: cur, changed: false };
}

export function applyCompanyBrushToEntry(
  entry: SupervisorDayEntry | undefined,
  block: ShiftBlock,
  company: string | null,
  mode: 'add' | 'remove' | 'clear',
): { nextCompanies: string[]; changed: boolean; rejectedReason?: string } {
  const state = getBlockCellState(entry?.shift ?? '', block);
  const cur = entry?.empresas ?? [];

  if (state.blocked) {
    return {
      nextCompanies: cur,
      changed: false,
      rejectedReason: state.reason ?? 'Bloqueado por asignación en el turno opuesto.',
    };
  }

  if (state.mark !== 'T') {
    return {
      nextCompanies: cur,
      changed: false,
      rejectedReason: 'Asigna primero un turno (T) antes de marcar una contrata.',
    };
  }

  if (mode === 'clear') {
    return { nextCompanies: [], changed: cur.length > 0 };
  }

  if (mode === 'add' && company) {
    if (cur.includes(company)) {
      return { nextCompanies: cur, changed: false };
    }
    return { nextCompanies: [...cur, company], changed: true };
  }

  if (mode === 'remove' && company) {
    if (!cur.includes(company)) {
      return { nextCompanies: cur, changed: false };
    }
    return { nextCompanies: cur.filter((c) => c !== company), changed: true };
  }

  return { nextCompanies: cur, changed: false };
}

export function validateSupervisorSchedule(
  profiles: SupervisorProfile[],
  entriesBySupDate: Record<string, SupervisorDayEntry>,
  days: ScheduleDay[],
): ScheduleValidationResult {
  const alerts: ValidationAlert[] = [];
  const cellWarnings = new Set<string>();
  const coverageMorning: Record<string, number> = {};
  const coverageAfternoon: Record<string, number> = {};

  const inspectors = profiles.filter((p) => p.activo && p.roles.includes('INSPECTOR'));

  for (const sup of inspectors) {
    let streak = 0;
    for (let i = 0; i < days.length; i++) {
      const day = days[i];
      const cur = entriesBySupDate[makeEntryKey(sup.id, day.iso)]?.shift ?? '';
      const prev =
        i > 0 ? (entriesBySupDate[makeEntryKey(sup.id, days[i - 1].iso)]?.shift ?? '') : '';

      if (prev === 'PE28' && (cur === 'PE27' || cur === 'PE21')) {
        cellWarnings.add(makeEntryKey(sup.id, day.iso));
        alerts.push({
          level: 'danger',
          title: `Descanso corto (<12h) — ${sup.nombre}`,
          detail: `Pasa de Tarde el ${days[i - 1].dow} ${days[i - 1].dayNum} a Mañana el ${day.dow} ${day.dayNum}.`,
        });
      }

      if (cur === 'PE27' || cur === 'PE28' || cur === 'PE21') {
        streak++;
        if (streak > 6) {
          cellWarnings.add(makeEntryKey(sup.id, day.iso));
          if (streak === 7) {
            alerts.push({
              level: 'warn',
              title: `Más de 6 días seguidos — ${sup.nombre}`,
              detail: `Acumula ${streak}+ días continuos sin franco alrededor del ${day.dow} ${day.dayNum}.`,
            });
          }
        }
      } else {
        streak = 0;
      }
    }
  }

  const uncoveredSlots: string[] = [];
  for (const day of days) {
    let mCount = 0;
    let tCount = 0;
    for (const sup of inspectors) {
      const shift = entriesBySupDate[makeEntryKey(sup.id, day.iso)]?.shift ?? '';
      if (shift === 'PE27' || shift === 'PE21') mCount++;
      if (shift === 'PE28') tCount++;
    }
    coverageMorning[day.iso] = mCount;
    coverageAfternoon[day.iso] = tCount;
    if (mCount === 0) uncoveredSlots.push(`Mañana (${day.dow} ${day.dayNum})`);
    if (tCount === 0) uncoveredSlots.push(`Tarde (${day.dow} ${day.dayNum})`);
  }

  if (inspectors.length > 0 && uncoveredSlots.length > 0) {
    alerts.unshift({
      level: 'danger',
      title: `${uncoveredSlots.length} bloques sin cobertura de inspectores`,
      detail:
        uncoveredSlots.slice(0, 5).join(', ') +
        (uncoveredSlots.length > 5 ? ` y ${uncoveredSlots.length - 5} más.` : '.'),
    });
  }

  return { alerts, cellWarnings, coverageMorning, coverageAfternoon };
}

export function formatDayGuardiaForWhatsApp(
  dateIso: string,
  groupLabel: string,
  guardia: DayGuardia,
  morningRows: Array<{ name: string; companies: string[]; phone: string }>,
  afternoonRows: Array<{ name: string; companies: string[]; phone: string }>,
  profilesById: Record<string, SupervisorProfile>,
  coordinacionRows?: Array<{ name: string; companies: string[]; phone: string }>,
): string {
  const lines: string[] = [];
  lines.push(`*PLUZ — ${groupLabel}*`);
  lines.push(`📅 ${formatLongSpanishDate(dateIso)}`);
  lines.push('');

  lines.push(`*REFERIBLE (${guardia.referible_horario})*`);
  if (guardia.referible_ids.length === 0) {
    lines.push('• Sin asignar');
  } else {
    for (const id of guardia.referible_ids) {
      const p = profilesById[id];
      if (p) lines.push(`• ${p.nombre} — ${p.celular || 'Sin teléfono'}`);
    }
  }

  lines.push('');
  lines.push(`*COORDINACIÓN (${guardia.coordinacion_horario})*`);
  if (coordinacionRows && coordinacionRows.length > 0) {
    for (const row of coordinacionRows) {
      const emps = row.companies.length > 0 ? ` (${row.companies.join(' / ')})` : '';
      lines.push(`• ${row.name}${emps} — ${row.phone || 'Sin teléfono'}`);
    }
  } else if (guardia.coordinacion_ids.length === 0) {
    lines.push('• Sin asignar');
  } else {
    for (const id of guardia.coordinacion_ids) {
      const p = profilesById[id];
      if (p) lines.push(`• ${p.nombre} — ${p.celular || 'Sin teléfono'}`);
    }
  }

  lines.push('');
  lines.push('*TURNO MAÑANA (08:00 - 16:00 HRS)*');
  if (morningRows.length === 0) {
    lines.push('• Sin inspectores asignados');
  } else {
    for (const row of morningRows) {
      const emps = row.companies.length > 0 ? row.companies.join(' / ') : 'General';
      lines.push(`• ${row.name} (${emps}) — ${row.phone || 'Sin teléfono'}`);
    }
  }

  lines.push('');
  lines.push('*TURNO TARDE (16:00 - 24:00 HRS)*');
  if (afternoonRows.length === 0) {
    lines.push('• Sin inspectores asignados');
  } else {
    for (const row of afternoonRows) {
      const emps = row.companies.length > 0 ? row.companies.join(' / ') : 'General';
      lines.push(`• ${row.name} (${emps}) — ${row.phone || 'Sin teléfono'}`);
    }
  }

  return lines.join('\n');
}
