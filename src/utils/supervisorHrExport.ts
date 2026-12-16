import * as XLSX from 'xlsx';
import {
  makeEntryKey,
  type ScheduleDay,
  type SupervisorDayEntry,
  type SupervisorProfile,
} from '../types/supervisors';

export interface HrExportOptions {
  includeWithoutSapCode?: boolean;
}

export function buildHrMatrixAoa(
  profiles: SupervisorProfile[],
  entriesBySupDate: Record<string, SupervisorDayEntry>,
  days: ScheduleDay[],
  options: HrExportOptions = {},
): (string | number)[][] {
  const { includeWithoutSapCode = false } = options;

  const filtered = profiles
    .filter((p) => p.activo && (includeWithoutSapCode || p.codigo_sap.trim().length > 0))
    .sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre));

  const header: string[] = [
    'CODIGO_EMPLEADO',
    'APELLIDOS_Y_NOMBRES',
    'GRUPO',
    ...days.map((d) => `${d.iso} (${d.dow})`),
  ];

  const body = filtered.map((sup) => [
    sup.codigo_sap.trim(),
    (sup.nombre_completo || sup.nombre).trim(),
    sup.grupo,
    ...days.map((d) => entriesBySupDate[makeEntryKey(sup.id, d.iso)]?.shift ?? ''),
  ]);

  return [header, ...body];
}

export function exportHrMatrixXlsx(
  profiles: SupervisorProfile[],
  entriesBySupDate: Record<string, SupervisorDayEntry>,
  days: ScheduleDay[],
  filenameLabel: string,
  options: HrExportOptions = {},
): void {
  const aoa = buildHrMatrixAoa(profiles, entriesBySupDate, days, options);
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [
    { wch: 16 },
    { wch: 32 },
    { wch: 8 },
    ...days.map(() => ({ wch: 14 })),
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'RRHH_PHTD');
  const safeLabel = filenameLabel.replace(/[^a-zA-Z0-9_-]+/g, '_');
  XLSX.writeFile(wb, `Matriz_RRHH_PLUZ_${safeLabel}.xlsx`);
}
