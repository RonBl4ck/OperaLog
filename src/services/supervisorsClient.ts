import { isDemoMode, getTodayIsoDate } from './gasClient';
import { normalizeGroup, type OperalogGroup, type UserGroupScope } from '../types/operalog';
import {
  COORD_SLOT_1_ID,
  COORD_SLOT_2_ID,
  COORD_SLOT_IDS,
  createEmptyDayGuardia,
  DEFAULT_COORDINACION_HORARIO,
  DEFAULT_REFERIBLE_HORARIO,
  makeEntryKey,
  type DayGuardia,
  type ShiftCode,
  type SupervisorAccessLevel,
  type SupervisorDayEntry,
  type SupervisorProfile,
} from '../types/supervisors';
import { buildFourWeekRange } from '../utils/supervisorSchedule';

const GAS_URL =
  ((import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_GAS_URL ?? '').trim();

const DEMO_VIEW_PASSWORD =
  ((import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_SUP_VIEW_PASSWORD ?? 'ver2026').trim();

const DEMO_PLANNER_PASSWORD =
  ((import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_SUP_PLANNER_PASSWORD ?? 'plan2026').trim();

const STORAGE_KEYS = {
  PROFILES: 'operalog_demo_sup_profiles_v1',
  ENTRIES: 'operalog_demo_sup_entries_v1',
  GUARDIAS: 'operalog_demo_sup_guardias_v1',
} as const;

interface DemoStoreState {
  profiles: SupervisorProfile[];
  entriesBySupDate: Record<string, SupervisorDayEntry>;
  guardiasByDateKey: Record<string, DayGuardia>; // key: `${grupo}__${fecha}`
}

function buildSeededProfiles(): SupervisorProfile[] {
  return [
    {
      id: 'sup-jose',
      nombre: 'Jose Rodriguez',
      nombre_completo: 'RODRIGUEZ JOSE',
      codigo_sap: '50001101',
      celular: '949026969',
      grupo: 'BT',
      roles: ['REFERIBLE', 'COORDINADOR'],
      empresas: [],
      orden: 1,
      activo: true,
    },
    {
      id: 'sup-marco',
      nombre: 'Marco Huaraquispe',
      nombre_completo: 'HUARAQUISPE MARCO',
      codigo_sap: '50001102',
      celular: '985639528',
      grupo: 'BT',
      roles: ['REFERIBLE', 'COORDINADOR'],
      empresas: [],
      orden: 2,
      activo: true,
    },
    {
      id: 'sup-carlos',
      nombre: 'Carlos Remigio',
      nombre_completo: 'REMIGIO CARLOS',
      codigo_sap: '50001103',
      celular: '920463791',
      grupo: 'BT',
      roles: ['REFERIBLE', 'COORDINADOR'],
      empresas: [],
      orden: 3,
      activo: true,
    },
    {
      id: 'sup-anthony',
      nombre: 'Anthony Arcos',
      nombre_completo: 'ARCOS REYES ANTHONY SAUL',
      codigo_sap: '50010078',
      celular: '938181449',
      grupo: 'BT',
      roles: ['INSPECTOR'],
      empresas: [],
      orden: 4,
      activo: true,
    },
    {
      id: 'sup-fidel',
      nombre: 'Fidel de la Cruz',
      nombre_completo: 'DE LA CRUZ FIDEL',
      codigo_sap: '',
      celular: '976406119',
      grupo: 'BT',
      roles: ['INSPECTOR'],
      empresas: [],
      orden: 5,
      activo: true,
    },
    {
      id: 'sup-cesar',
      nombre: 'Cesar Ugarte',
      nombre_completo: 'UGARTE CASTRO CESAR DOMINGO',
      codigo_sap: '50002749',
      celular: '985547801',
      grupo: 'BT',
      roles: ['INSPECTOR'],
      empresas: [],
      orden: 6,
      activo: true,
    },
    {
      id: 'sup-abdias',
      nombre: 'Abdias Alquizar',
      nombre_completo: 'ALQUIZAR SUAREZ ABDIAS MAGDIEL',
      codigo_sap: '50001575',
      celular: '985594496',
      grupo: 'BT',
      roles: ['INSPECTOR'],
      empresas: [],
      orden: 7,
      activo: true,
    },
    {
      id: 'sup-paula',
      nombre: 'Paula Rivera',
      nombre_completo: 'RIVERA PAULA',
      codigo_sap: '50009011',
      celular: '975785679',
      grupo: 'AP',
      roles: ['INSPECTOR', 'REFERIBLE'],
      empresas: [],
      orden: 1,
      activo: true,
    },
    {
      id: 'sup-walter',
      nombre: 'Walter Zarria',
      nombre_completo: 'ZARRIA WALTER',
      codigo_sap: '50009012',
      celular: '980368432',
      grupo: 'AP',
      roles: ['INSPECTOR', 'COORDINADOR'],
      empresas: [],
      orden: 2,
      activo: true,
    },
  ];
}

function buildSeededDemoState(): DemoStoreState {
  const profiles = buildSeededProfiles();
  const entriesBySupDate: Record<string, SupervisorDayEntry> = {};
  const guardiasByDateKey: Record<string, DayGuardia> = {};

  const today = getTodayIsoDate();
  const { days } = buildFourWeekRange(today);

  days.forEach((d, idx) => {
    const weekNum = Math.floor(idx / 7);
    const isSunday = d.dow === 'DO';
    const isSaturday = d.dow === 'SA';

    // Rotate Morning / Afternoon every week for BT inspectors
    const evenWeek = weekNum % 2 === 0;
    entriesBySupDate[makeEntryKey('sup-anthony', d.iso)] = isSunday
      ? { shift: 'FDSO' }
      : { shift: evenWeek ? 'PE27' : 'PE28', empresas: ['ALFACO', 'COBRA', 'DOMINION', 'ALFA'] };
    entriesBySupDate[makeEntryKey('sup-fidel', d.iso)] = isSaturday
      ? { shift: 'FDSO' }
      : { shift: evenWeek ? 'PE27' : 'PE28', empresas: ['LARI', 'PA', 'BETA'] };
    entriesBySupDate[makeEntryKey('sup-cesar', d.iso)] = isSunday
      ? { shift: 'FDSO' }
      : { shift: evenWeek ? 'PE28' : 'PE27', empresas: ['ALFACO', 'COBRA'] };
    entriesBySupDate[makeEntryKey('sup-abdias', d.iso)] = isSaturday
      ? { shift: 'FDSO' }
      : { shift: evenWeek ? 'PE28' : 'PE27', empresas: ['DOMINION', 'LARI'] };

    // AP inspectors
    entriesBySupDate[makeEntryKey('sup-paula', d.iso)] = isSunday
      ? { shift: 'FDSO' }
      : { shift: 'PE27', empresas: ['LUMINA'] };
    entriesBySupDate[makeEntryKey('sup-walter', d.iso)] = isSunday
      ? { shift: 'FDSO' }
      : { shift: 'PE28', empresas: ['LUMINA'] };

    const refId = weekNum % 2 === 0 ? 'sup-jose' : 'sup-marco';
    guardiasByDateKey[`BT__${d.iso}`] = {
      fecha: d.iso,
      grupo: 'BT',
      referible_ids: [refId],
      referible_horario: DEFAULT_REFERIBLE_HORARIO,
      coordinacion_ids: ['sup-jose', 'sup-marco'],
      coordinacion_horario: DEFAULT_COORDINACION_HORARIO,
    };

    entriesBySupDate[makeEntryKey(COORD_SLOT_1_ID, d.iso)] = {
      shift: 'sup-jose' as ShiftCode,
      empresas: ['ALFACO', 'COBRA', 'ALFA'],
    };
    entriesBySupDate[makeEntryKey(COORD_SLOT_2_ID, d.iso)] = {
      shift: 'sup-marco' as ShiftCode,
      empresas: ['LARI', 'PA', 'BETA'],
    };

    guardiasByDateKey[`AP__${d.iso}`] = {
      fecha: d.iso,
      grupo: 'AP',
      referible_ids: ['sup-paula'],
      referible_horario: DEFAULT_REFERIBLE_HORARIO,
      coordinacion_ids: ['sup-walter'],
      coordinacion_horario: DEFAULT_COORDINACION_HORARIO,
    };
  });

  return { profiles, entriesBySupDate, guardiasByDateKey };
}

function readDemoStore(): DemoStoreState {
  try {
    const rawProfiles = localStorage.getItem(STORAGE_KEYS.PROFILES);
    const rawEntries = localStorage.getItem(STORAGE_KEYS.ENTRIES);
    const rawGuardias = localStorage.getItem(STORAGE_KEYS.GUARDIAS);
    if (rawProfiles && rawEntries && rawGuardias) {
      return {
        profiles: JSON.parse(rawProfiles) as SupervisorProfile[],
        entriesBySupDate: JSON.parse(rawEntries) as Record<string, SupervisorDayEntry>,
        guardiasByDateKey: JSON.parse(rawGuardias) as Record<string, DayGuardia>,
      };
    }
  } catch {
    // Ignore storage parse error
  }
  const seeded = buildSeededDemoState();
  writeDemoStore(seeded);
  return seeded;
}

function writeDemoStore(store: DemoStoreState): void {
  try {
    localStorage.setItem(STORAGE_KEYS.PROFILES, JSON.stringify(store.profiles));
    localStorage.setItem(STORAGE_KEYS.ENTRIES, JSON.stringify(store.entriesBySupDate));
    localStorage.setItem(STORAGE_KEYS.GUARDIAS, JSON.stringify(store.guardiasByDateKey));
  } catch {
    // Ignore storage quota errors
  }
}

async function gasGetSup<T>(action: string, params: Record<string, string> = {}): Promise<T> {
  const url = new URL(GAS_URL);
  url.searchParams.set('action', action);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  url.searchParams.set('_t', String(Date.now()));
  const res = await fetch(url.toString(), { method: 'GET', cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`Error HTTP ${res.status} al consultar GAS (${action})`);
  }
  const data = (await res.json()) as { ok?: boolean; error?: string } & T;
  if (data && typeof data === 'object' && data.error) {
    if (String(data.error).includes('no soportada')) {
      throw new Error(
        'El backend de Google Apps Script aún no tiene el código actualizado de Supervisores PLUZ. Publica una nueva versión de Code.gs.',
      );
    }
    throw new Error(data.error);
  }
  if (data && typeof data === 'object' && data.ok === false) {
    throw new Error('La operación en Google Apps Script no fue exitosa');
  }
  return data;
}

async function gasPostSup<T>(action: string, payload: Record<string, unknown>): Promise<T> {
  const res = await fetch(GAS_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action, ...payload }),
  });
  if (!res.ok) {
    throw new Error(`Error HTTP ${res.status} al enviar datos a GAS (${action})`);
  }
  const data = (await res.json()) as { ok?: boolean; error?: string } & T;
  if (data && typeof data === 'object' && data.error) {
    if (String(data.error).includes('no soportada')) {
      throw new Error(
        'El backend de Google Apps Script aún no tiene el código actualizado de Supervisores PLUZ. Publica una nueva versión de Code.gs.',
      );
    }
    throw new Error(data.error);
  }
  if (data && typeof data === 'object' && data.ok === false) {
    throw new Error('La operación en Google Apps Script falló');
  }
  return data;
}

function resolveDemoAccessLevel(password: string): Exclude<SupervisorAccessLevel, 'DAY'> | null {
  const clean = password.trim();
  if (!clean) return null;
  if (DEMO_PLANNER_PASSWORD && clean === DEMO_PLANNER_PASSWORD) return 'PLANNER';
  if (DEMO_VIEW_PASSWORD && clean === DEMO_VIEW_PASSWORD) return 'VIEW_MONTH';
  return null;
}

export async function unlockSupAccess(
  password: string,
): Promise<{ level: Exclude<SupervisorAccessLevel, 'DAY'> }> {
  if (isDemoMode()) {
    const level = resolveDemoAccessLevel(password);
    if (!level) {
      throw new Error('Contraseña incorrecta.');
    }
    return { level };
  }
  const res = await gasPostSup<{ level: Exclude<SupervisorAccessLevel, 'DAY'> }>('unlockSupAccess', {
    password: password.trim(),
  });
  return { level: res.level };
}

export interface SupDayScheduleResponse {
  profiles: SupervisorProfile[];
  entriesBySupDate: Record<string, SupervisorDayEntry>;
  guardia: DayGuardia;
}

export async function getSupDaySchedule(
  fecha: string,
  grupo: UserGroupScope = 'BT',
): Promise<SupDayScheduleResponse> {
  const normalizedGrupo = normalizeGroup(grupo, 'BT');
  const effectiveGrupo = normalizedGrupo === 'ALL' ? 'BT' : normalizedGrupo;

  if (isDemoMode()) {
    const store = readDemoStore();
    const profiles = store.profiles
      .filter((p) => p.grupo === effectiveGrupo)
      .sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre));
    const entriesBySupDate: Record<string, SupervisorDayEntry> = {};
    const coordSlotSet = new Set<string>(COORD_SLOT_IDS);
    for (const p of profiles) {
      const k = makeEntryKey(p.id, fecha);
      if (store.entriesBySupDate[k]) {
        entriesBySupDate[k] = store.entriesBySupDate[k];
      }
    }
    for (const slotId of coordSlotSet) {
      const k = makeEntryKey(slotId, fecha);
      if (store.entriesBySupDate[k]) {
        entriesBySupDate[k] = store.entriesBySupDate[k];
      }
    }
    const guardia =
      store.guardiasByDateKey[`${effectiveGrupo}__${fecha}`] ??
      createEmptyDayGuardia(fecha, effectiveGrupo);
    return { profiles, entriesBySupDate, guardia };
  }

  const res = await gasGetSup<SupDayScheduleResponse>('getSupDaySchedule', {
    fecha,
    grupo: effectiveGrupo,
  });
  return {
    profiles: res.profiles ?? [],
    entriesBySupDate: res.entriesBySupDate ?? {},
    guardia: res.guardia ?? createEmptyDayGuardia(fecha, effectiveGrupo),
  };
}

export interface SupRangeScheduleResponse {
  profiles: SupervisorProfile[];
  entriesBySupDate: Record<string, SupervisorDayEntry>;
  guardiasByDate: Record<string, DayGuardia>;
}

export async function getSupRangeSchedule(
  fechaInicio: string,
  fechaFin: string,
  grupo: UserGroupScope,
  supPassword = '',
): Promise<SupRangeScheduleResponse> {
  const normalizedGrupo = normalizeGroup(grupo, 'BT');
  const effectiveGrupo = normalizedGrupo === 'ALL' ? 'BT' : normalizedGrupo;

  if (isDemoMode()) {
    const store = readDemoStore();
    const profiles = store.profiles
      .filter((p) => p.grupo === effectiveGrupo)
      .sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre));
    const profileIds = new Set(profiles.map((p) => p.id));

    const entriesBySupDate: Record<string, SupervisorDayEntry> = {};
    const coordSlotSet = new Set<string>(COORD_SLOT_IDS);
    for (const [k, val] of Object.entries(store.entriesBySupDate)) {
      const [supId, dateIso] = k.split('__');
      if ((profileIds.has(supId) || coordSlotSet.has(supId)) && dateIso >= fechaInicio && dateIso <= fechaFin) {
        entriesBySupDate[k] = val;
      }
    }

    const guardiasByDate: Record<string, DayGuardia> = {};
    const prefix = `${effectiveGrupo}__`;
    for (const [k, val] of Object.entries(store.guardiasByDateKey)) {
      if (!k.startsWith(prefix)) continue;
      const dateIso = k.slice(prefix.length);
      if (dateIso >= fechaInicio && dateIso <= fechaFin) {
        guardiasByDate[dateIso] = val;
      }
    }

    return { profiles, entriesBySupDate, guardiasByDate };
  }

  const params: Record<string, string> = {
    fechaInicio,
    fechaFin,
    grupo: effectiveGrupo,
    rol: 'ADMIN',
  };
  if (supPassword.trim()) {
    params.supPassword = supPassword.trim();
  }
  const res = await gasGetSup<SupRangeScheduleResponse>('getSupRangeSchedule', params);
  return {
    profiles: res.profiles ?? [],
    entriesBySupDate: res.entriesBySupDate ?? {},
    guardiasByDate: res.guardiasByDate ?? {},
  };
}

export async function saveSupRangeSchedule(payload: {
  grupo: OperalogGroup;
  entriesBySupDate: Record<string, SupervisorDayEntry>;
  guardiasByDate: Record<string, DayGuardia>;
  usuario: string;
  supPassword: string;
}): Promise<{ ok: boolean }> {
  const effectiveGrupo = normalizeGroup(payload.grupo, 'BT');

  if (isDemoMode()) {
    if (resolveDemoAccessLevel(payload.supPassword) !== 'PLANNER') {
      throw new Error('Se requiere clave de Planificador para guardar la programación.');
    }
    const store = readDemoStore();
    const nextEntries = { ...store.entriesBySupDate };
    for (const [k, val] of Object.entries(payload.entriesBySupDate)) {
      if (!val || (!val.shift && (!val.empresas || val.empresas.length === 0))) {
        delete nextEntries[k];
      } else {
        nextEntries[k] = val;
      }
    }
    const nextGuardias = { ...store.guardiasByDateKey };
    for (const [dateIso, g] of Object.entries(payload.guardiasByDate)) {
      nextGuardias[`${effectiveGrupo}__${dateIso}`] = {
        ...g,
        fecha: dateIso,
        grupo: effectiveGrupo,
        updated_at: new Date().toISOString(),
        updated_by: payload.usuario,
      };
    }
    writeDemoStore({
      ...store,
      entriesBySupDate: nextEntries,
      guardiasByDateKey: nextGuardias,
    });
    return { ok: true };
  }

  await gasPostSup<{ ok: boolean }>('saveSupRangeSchedule', {
    grupo: effectiveGrupo,
    entriesBySupDate: payload.entriesBySupDate,
    guardiasByDate: payload.guardiasByDate,
    usuario: payload.usuario,
    supPassword: payload.supPassword.trim(),
  });
  return { ok: true };
}

export async function saveSupProfile(payload: {
  profile: SupervisorProfile;
  usuario: string;
  supPassword: string;
}): Promise<{ ok: boolean; profile: SupervisorProfile }> {
  if (isDemoMode()) {
    if (resolveDemoAccessLevel(payload.supPassword) !== 'PLANNER') {
      throw new Error('Se requiere clave de Planificador para gestionar perfiles.');
    }
    const store = readDemoStore();
    const normalized: SupervisorProfile = {
      ...payload.profile,
      id: payload.profile.id || `sup-${Date.now()}`,
      nombre: payload.profile.nombre.trim(),
      nombre_completo: (payload.profile.nombre_completo || payload.profile.nombre).trim(),
      codigo_sap: payload.profile.codigo_sap.trim(),
      celular: payload.profile.celular.trim(),
      grupo: normalizeGroup(payload.profile.grupo, 'BT'),
      roles: payload.profile.roles.length > 0 ? payload.profile.roles : ['INSPECTOR'],
      empresas: Array.from(new Set(payload.profile.empresas.map((e) => e.trim()).filter(Boolean))),
      updated_at: new Date().toISOString(),
    };
    const idx = store.profiles.findIndex((p) => p.id === normalized.id);
    const nextProfiles = [...store.profiles];
    if (idx >= 0) nextProfiles[idx] = normalized;
    else nextProfiles.push(normalized);
    writeDemoStore({ ...store, profiles: nextProfiles });
    return { ok: true, profile: normalized };
  }

  const res = await gasPostSup<{ ok: boolean; profile: SupervisorProfile }>('saveSupProfile', {
    profile: payload.profile,
    usuario: payload.usuario,
    supPassword: payload.supPassword.trim(),
  });
  return { ok: true, profile: res.profile };
}

export async function deactivateSupProfile(payload: {
  id: string;
  usuario: string;
  supPassword: string;
}): Promise<{ ok: boolean }> {
  if (isDemoMode()) {
    if (resolveDemoAccessLevel(payload.supPassword) !== 'PLANNER') {
      throw new Error('Se requiere clave de Planificador para quitar perfiles.');
    }
    const store = readDemoStore();
    const nextProfiles = store.profiles.map((p) =>
      p.id === payload.id ? { ...p, activo: false, updated_at: new Date().toISOString() } : p,
    );
    writeDemoStore({ ...store, profiles: nextProfiles });
    return { ok: true };
  }

  await gasPostSup<{ ok: boolean }>('deactivateSupProfile', {
    id: payload.id,
    usuario: payload.usuario,
    supPassword: payload.supPassword.trim(),
  });
  return { ok: true };
}
