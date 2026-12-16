import type { OperalogGroup } from './operalog';

export type ShiftCode = '' | 'PE27' | 'PE28' | 'FDSO' | 'VAC' | 'COMP' | 'PE21';

export type SupervisorRole = 'INSPECTOR' | 'COORDINADOR' | 'REFERIBLE';

export type SupervisorAccessLevel = 'DAY' | 'VIEW_MONTH' | 'PLANNER';

export type PlannerBrush = 'WORK' | 'FDSO' | 'VAC' | 'COMP' | '';

export type ActivePlannerTool =
  | { kind: 'SHIFT'; brush: PlannerBrush }
  | { kind: 'COMPANY'; company: string }
  | { kind: 'CLEAR_COMPANIES' };

export type ShiftBlock = 'MORNING' | 'AFTERNOON';

export interface SupervisorProfile {
  id: string;
  nombre: string;
  nombre_completo: string;
  codigo_sap: string;
  celular: string;
  grupo: OperalogGroup;
  roles: SupervisorRole[];
  empresas: string[];
  orden: number;
  activo: boolean;
  updated_at?: string;
}

export interface SupervisorDayEntry {
  shift: ShiftCode;
  /** Si se define, sobreescribe las empresas predeterminadas del perfil para esa fecha */
  empresas?: string[];
}

export interface DayGuardia {
  fecha: string;
  grupo: OperalogGroup;
  referible_ids: string[];
  referible_horario: string;
  coordinacion_ids: string[];
  coordinacion_horario: string;
  updated_at?: string;
  updated_by?: string;
}

export interface ScheduleDay {
  iso: string;
  dayNum: number;
  monthNum: number;
  dow: 'DO' | 'LU' | 'MA' | 'MI' | 'JU' | 'VI' | 'SA';
  isWeekend: boolean;
  weekKey: string;
}

export interface WeekSegment {
  key: string;
  label: string;
  isoWeek: number;
  days: ScheduleDay[];
}

export interface ValidationAlert {
  level: 'danger' | 'warn';
  title: string;
  detail: string;
}

export interface ScheduleValidationResult {
  alerts: ValidationAlert[];
  cellWarnings: Set<string>;
  coverageMorning: Record<string, number>;
  coverageAfternoon: Record<string, number>;
}

export const DEFAULT_REFERIBLE_HORARIO = '19:00 - 07:00';
export const DEFAULT_COORDINACION_HORARIO = '07:00 - 19:00';

export const COORD_SLOT_1_ID = 'coord-slot-1';
export const COORD_SLOT_2_ID = 'coord-slot-2';
export const COORD_SLOT_IDS = [COORD_SLOT_1_ID, COORD_SLOT_2_ID] as const;

export function makeEntryKey(supId: string, dateIso: string): string {
  return `${supId}__${dateIso}`;
}

export function createEmptyDayGuardia(fecha: string, grupo: OperalogGroup): DayGuardia {
  return {
    fecha,
    grupo,
    referible_ids: [],
    referible_horario: DEFAULT_REFERIBLE_HORARIO,
    coordinacion_ids: [],
    coordinacion_horario: DEFAULT_COORDINACION_HORARIO,
  };
}
