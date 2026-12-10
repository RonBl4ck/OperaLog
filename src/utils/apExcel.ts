import ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import {
  AP_FRONT_ID,
  AP_INDIVIDUAL_CARGOS,
  groupApRowsByCuadrilla,
  inferTurnoFromHorario,
  isApLeaderCargo,
  matchesGroupCatalog,
  type CatalogItem,
  type TurnRow,
} from '../types/operalog';
import { generateRowId } from './pasteParser';

export type ApFieldKey =
  | 'item'
  | 'dni'
  | 'nombres'
  | 'cargo'
  | 'celular'
  | 'unidad'
  | 'actividad'
  | 'horario'
  | 'turno'
  | 'observacion';

interface ApColumnDef {
  key: ApFieldKey;
  header: string;
  width: number;
}

export const AP_EXCEL_COLUMNS: ApColumnDef[] = [
  { key: 'item', header: 'ÍTEM', width: 8 },
  { key: 'dni', header: 'DNI', width: 13 },
  { key: 'nombres', header: 'APELLIDOS Y NOMBRES', width: 34 },
  { key: 'cargo', header: 'CARGO', width: 20 },
  { key: 'celular', header: 'CELULAR', width: 16 },
  { key: 'unidad', header: 'UNIDAD', width: 20 },
  { key: 'actividad', header: 'ACTIVIDAD', width: 22 },
  { key: 'horario', header: 'HORARIO', width: 16 },
  { key: 'turno', header: 'TURNO', width: 10 },
  { key: 'observacion', header: 'OBSERVACION', width: 24 },
];

const AP_HEADER_ALIASES: Record<string, ApFieldKey> = {
  item: 'item',
  nro: 'item',
  numero: 'item',
  dni: 'dni',
  documento: 'dni',
  apellidosynombres: 'nombres',
  nombresyapellidos: 'nombres',
  nombres: 'nombres',
  nombre: 'nombres',
  cargo: 'cargo',
  puesto: 'cargo',
  rol: 'cargo',
  celular: 'celular',
  telefono: 'celular',
  unidad: 'unidad',
  placa: 'unidad',
  vehiculo: 'unidad',
  actividad: 'actividad',
  horario: 'horario',
  turno: 'turno',
  observacion: 'observacion',
  observaciones: 'observacion',
};

const VALIDATION_ROW_LIMIT = 200;

function normalizeToken(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function getColumnLetter(colNumber: number): string {
  let dividend = colNumber;
  let columnName = '';
  while (dividend > 0) {
    const modulo = (dividend - 1) % 26;
    columnName = String.fromCharCode(65 + modulo) + columnName;
    dividend = Math.floor((dividend - modulo) / 26);
  }
  return columnName;
}

function getActiveApCatalogValues(
  catalogs: CatalogItem[],
  tipo: CatalogItem['tipo'],
): string[] {
  return catalogs
    .filter(
      (c) =>
        c.activo &&
        c.tipo === tipo &&
        matchesGroupCatalog(c.grupo, 'AP'),
    )
    .sort((a, b) => a.orden - b.orden)
    .map((c) => c.valor);
}

function matchCatalogValue(rawValue: string, options: string[]): string {
  const trimmed = rawValue.trim();
  if (!trimmed || options.length === 0) return trimmed;

  const exact = options.find((opt) => opt === trimmed);
  if (exact) return exact;

  const target = normalizeToken(trimmed);
  const matched = options.find((opt) => normalizeToken(opt) === target);
  return matched ?? trimmed;
}

function isIndividualCargo(cargo: string): boolean {
  const normalized = cargo
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase();
  return AP_INDIVIDUAL_CARGOS.some((c) => normalized === c || normalized.startsWith(`${c} `));
}

export function sanitizeApDni(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  let text = String(raw).trim();
  if (!text) return '';
  if (/^\d+\.0+$/.test(text)) {
    text = text.replace(/\.0+$/, '');
  }
  if (/^\d{7}$/.test(text)) {
    return `0${text}`;
  }
  return text;
}

export function sanitizeApPhone(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  let text = String(raw).trim();
  if (!text) return '';
  if (/^\d+\.0+$/.test(text)) {
    text = text.replace(/\.0+$/, '');
  }
  return text.replace(/\s+/g, ' ');
}

interface ActiveSquadState {
  cuadrillaId: string;
  celular: string;
  unidad: string;
  actividad: string;
  horario: string;
  turno: string;
}

export function parseApExcelWorkbook(
  data: ArrayBuffer,
  meta: { fecha: string; contratista: string },
  catalogs: CatalogItem[],
): TurnRow[] {
  const wb = XLSX.read(data, { type: 'array' });
  const firstSheetName = wb.SheetNames[0];
  if (!firstSheetName) return [];

  const sheet = wb.Sheets[firstSheetName];
  const rawRows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: '',
  });
  if (rawRows.length === 0) return [];

  let headerRowIdx = -1;
  let detectedMapping: Array<ApFieldKey | null> = [];

  for (let i = 0; i < Math.min(rawRows.length, 10); i += 1) {
    const candidate = rawRows[i].map(
      (cell) => AP_HEADER_ALIASES[normalizeToken(String(cell ?? ''))] ?? null,
    );
    const matchCount = candidate.filter((k) => k !== null).length;
    if (matchCount >= 3) {
      headerRowIdx = i;
      detectedMapping = candidate;
      break;
    }
  }

  const columnKeys: Array<ApFieldKey | null> =
    headerRowIdx >= 0 ? detectedMapping : AP_EXCEL_COLUMNS.map((c) => c.key);
  const dataRows = headerRowIdx >= 0 ? rawRows.slice(headerRowIdx + 1) : rawRows;

  const cargoOptions = getActiveApCatalogValues(catalogs, 'CARGO');
  const actividadOptions = getActiveApCatalogValues(catalogs, 'ACTIVIDAD');
  const horarioOptions = getActiveApCatalogValues(catalogs, 'HORARIO');

  const parsed: TurnRow[] = [];
  let squadCounter = 0;
  let activeSquad: ActiveSquadState | null = null;

  for (const rowCells of dataRows) {
    const rawValues: Record<ApFieldKey, unknown> = {
      item: '',
      dni: '',
      nombres: '',
      cargo: '',
      celular: '',
      unidad: '',
      actividad: '',
      horario: '',
      turno: '',
      observacion: '',
    };

    for (let i = 0; i < columnKeys.length; i += 1) {
      const key = columnKeys[i];
      if (!key) continue;
      rawValues[key] = rowCells[i] ?? '';
    }

    const dni = sanitizeApDni(rawValues.dni);
    const nombres = String(rawValues.nombres ?? '').trim();
    const cargoRaw = String(rawValues.cargo ?? '').trim().replace(/\s+/g, ' ');
    const cargo = matchCatalogValue(cargoRaw, cargoOptions);
    const celularRaw = sanitizeApPhone(rawValues.celular);
    const unidadRaw = String(rawValues.unidad ?? '').trim();
    const actividadRaw = matchCatalogValue(String(rawValues.actividad ?? '').trim(), actividadOptions);
    const horarioRaw = matchCatalogValue(String(rawValues.horario ?? '').trim(), horarioOptions);
    const turnoRaw = String(rawValues.turno ?? '').trim().toUpperCase();
    const observacion = String(rawValues.observacion ?? '').trim();

    if (!nombres && !dni && !cargo) continue;

    let cuadrillaId = '';
    let celular = celularRaw;
    let unidad = unidadRaw;
    let actividad = actividadRaw;
    let horario = horarioRaw;
    let turno = turnoRaw || inferTurnoFromHorario(horarioRaw);

    if (isIndividualCargo(cargo)) {
      activeSquad = null;
      cuadrillaId = '';
    } else if (isApLeaderCargo(cargo)) {
      squadCounter += 1;
      cuadrillaId = `C${squadCounter}`;
      activeSquad = {
        cuadrillaId,
        celular,
        unidad,
        actividad,
        horario,
        turno,
      };
    } else if (activeSquad && !unidadRaw && !actividadRaw && !horarioRaw) {
      cuadrillaId = activeSquad.cuadrillaId;
      celular = celularRaw || activeSquad.celular;
      unidad = activeSquad.unidad;
      actividad = activeSquad.actividad;
      horario = activeSquad.horario;
      turno = turnoRaw || activeSquad.turno;
    } else if (unidadRaw || actividadRaw || horarioRaw) {
      activeSquad = null;
      cuadrillaId = '';
    }

    parsed.push({
      id: generateRowId(),
      fecha: meta.fecha,
      contratista: meta.contratista,
      grupo: 'AP',
      frente: AP_FRONT_ID,
      dni,
      nombres,
      cargo,
      usuario_ssam: '',
      celular,
      unidad,
      actividad,
      skill: '',
      horario,
      turno,
      observacion,
      cuadrilla_id: cuadrillaId,
    });
  }

  return parsed;
}

async function triggerWorkbookDownload(
  wb: ExcelJS.Workbook,
  filename: string,
): Promise<void> {
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

interface ApTemplateBlock {
  cargos: string[];
  celular: string;
  unidad: string;
  actividad: string;
  horario: string;
  turno: 'DIA' | 'NOCHE';
  observacion?: string;
  mergeShared?: boolean;
}

const AP_TEMPLATE_PLACEHOLDER_DNI = '99999999';
const AP_TEMPLATE_PLACEHOLDER_NOMBRE = 'JUAN';

const AP_TEMPLATE_SAMPLE_BLOCKS: ApTemplateBlock[] = [
  {
    cargos: ['JEFE DE CUADRILLA', 'OPERARIO', 'CHOFER AYUDANTE'],
    celular: '999 999 999',
    unidad: 'XXX-999',
    actividad: 'LÁMPARAS RECLAMOS',
    horario: '07:00 - 23:00',
    turno: 'DIA',
    mergeShared: true,
  },
  {
    cargos: ['JEFE DE CUADRILLA', 'OPERARIO', 'CHOFER AYUDANTE'],
    celular: '999 999 999',
    unidad: 'XXX-999',
    actividad: 'LÁMPARAS RECLAMOS',
    horario: '07:00 - 17:00',
    turno: 'DIA',
    mergeShared: true,
  },
  {
    cargos: ['JEFE DE CUADRILLA', 'OPERARIO', 'CHOFER AYUDANTE'],
    celular: '999 999 999',
    unidad: 'XXX-999',
    actividad: 'TABLEROS RECLAMOS',
    horario: '07:00 - 23:00',
    turno: 'DIA',
    mergeShared: true,
  },
  {
    cargos: ['JEFE DE CUADRILLA', 'OPERARIO', 'CHOFER AYUDANTE'],
    celular: '999 999 999',
    unidad: 'XXX-999',
    actividad: 'LÁMPARAS RECLAMOS',
    horario: '19:00 - 03:00',
    turno: 'NOCHE',
    mergeShared: true,
  },
  {
    cargos: ['JEFE DE CUADRILLA', 'OPERARIO', 'CHOFER AYUDANTE'],
    celular: '999 999 999',
    unidad: 'XXX-999',
    actividad: 'LÁMPARAS RECLAMOS',
    horario: '19:00 - 03:00',
    turno: 'NOCHE',
    mergeShared: true,
  },
  {
    cargos: ['JEFE DE CUADRILLA', 'OPERARIO', 'OPERARIO', 'AYUDANTE', 'CHOFER AYUDANTE'],
    celular: '999 999 999',
    unidad: 'XXX-999',
    actividad: 'RED SUBT.',
    horario: '07:00 - 23:00',
    turno: 'DIA',
    mergeShared: true,
  },
  {
    cargos: ['JEFE DE CUADRILLA', 'OPERARIO', 'CHOFER AYUDANTE'],
    celular: '999 999 999',
    unidad: 'XXX-999',
    actividad: 'TABLEROS RECLAMOS',
    horario: '07:00 - 23:00',
    turno: 'DIA',
    mergeShared: true,
  },
  {
    cargos: ['JEFE DE CUADRILLA', 'OPERARIO', 'OPERARIO', 'OPERARIO', 'CHOFER AYUDANTE'],
    celular: '999 999 999',
    unidad: 'XXX-999',
    actividad: 'RED SUBT.',
    horario: '07:00 - 17:00',
    turno: 'DIA',
    mergeShared: true,
  },
  {
    cargos: [
      'JEFE DE CUADRILLA',
      'OPERARIO',
      'AYUDANTE',
      'OPERARIO',
      'OPERARIO',
      'CHOFER AYUDANTE',
      'CHOFER AYUDANTE',
    ],
    celular: '999 999 999',
    unidad: 'XXX-999 / XXX-999',
    actividad: 'POSTES',
    horario: '07:00 - 23:00',
    turno: 'DIA',
    mergeShared: true,
  },
  {
    cargos: ['JEFE DE CUADRILLA', 'OPERARIO', 'OPERARIO', 'AYUDANTE', 'CHOFER AYUDANTE'],
    celular: '999 999 999',
    unidad: 'XXX-999',
    actividad: 'RED SUBT.',
    horario: '07:00 - 23:00',
    turno: 'DIA',
    mergeShared: true,
  },
  {
    cargos: ['SUPERVISOR'],
    celular: '999 999 999',
    unidad: 'XXX-999',
    actividad: 'SUPERVISOR CAPA',
    horario: '08:00 - 17:00',
    turno: 'DIA',
  },
  {
    cargos: ['COORDINADOR'],
    celular: '999 999 999',
    unidad: '-',
    actividad: 'COORDINADOR',
    horario: '07:00 - 17:00',
    turno: 'DIA',
  },
  {
    cargos: ['DESPACHO'],
    celular: '999 999 999',
    unidad: '',
    actividad: 'DESPACHO',
    horario: '07:00 - 23:00',
    turno: 'DIA',
  },
  {
    cargos: ['DESPACHO'],
    celular: '999 999 999',
    unidad: '',
    actividad: 'DESPACHO',
    horario: '07:00 - 23:00',
    turno: 'DIA',
  },
];

export function buildApTemplateWorkbook(catalogs: CatalogItem[]): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet('Personal AP', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  sheet.columns = AP_EXCEL_COLUMNS.map((c) => ({
    header: c.header,
    key: c.key,
    width: c.width,
  }));

  const thinBorder: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  };

  const headerRow = sheet.getRow(1);
  headerRow.height = 24;
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF3C5A9F' },
    };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = thinBorder;
  });

  // Pre-populate anonymized example squads and individual roles (matching Plantilla_Rol_de_turno)
  const mergeColIndices = [5, 6, 7, 8, 9, 10];
  let itemCounter = 0;
  let currentRow = 2;

  for (const block of AP_TEMPLATE_SAMPLE_BLOCKS) {
    const startRow = currentRow;
    block.cargos.forEach((cargo, idx) => {
      itemCounter += 1;
      const isMergedMember = Boolean(block.mergeShared) && idx > 0;
      const added = sheet.addRow([
        itemCounter,
        AP_TEMPLATE_PLACEHOLDER_DNI,
        AP_TEMPLATE_PLACEHOLDER_NOMBRE,
        cargo,
        isMergedMember ? '' : block.celular,
        isMergedMember ? '' : block.unidad,
        isMergedMember ? '' : block.actividad,
        isMergedMember ? '' : block.horario,
        isMergedMember ? '' : block.turno,
        isMergedMember ? '' : (block.observacion ?? ''),
      ]);

      added.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        cell.border = thinBorder;
        const isCentered =
          colNumber === 1 ||
          colNumber === 2 ||
          colNumber === 5 ||
          colNumber === 6 ||
          colNumber === 8 ||
          colNumber === 9;
        cell.alignment = {
          vertical: 'middle',
          horizontal: isCentered ? 'center' : 'left',
        };
      });

      currentRow += 1;
    });

    const endRow = currentRow - 1;
    if (block.mergeShared && endRow > startRow) {
      for (const colIdx of mergeColIndices) {
        sheet.mergeCells(startRow, colIdx, endRow, colIdx);
      }
    }
  }

  // Format DNI and CELULAR as text
  sheet.getColumn(2).numFmt = '@';
  sheet.getColumn(5).numFmt = '@';

  const catalogSheet = wb.addWorksheet('Catalogos');
  const catalogLists: Array<{ title: string; colKey: ApFieldKey; values: string[] }> = [
    { title: 'AP - Cargo', colKey: 'cargo', values: getActiveApCatalogValues(catalogs, 'CARGO') },
    { title: 'AP - Actividad', colKey: 'actividad', values: getActiveApCatalogValues(catalogs, 'ACTIVIDAD') },
    { title: 'AP - Horario', colKey: 'horario', values: getActiveApCatalogValues(catalogs, 'HORARIO') },
    { title: 'AP - Turno', colKey: 'turno', values: ['DIA', 'NOCHE'] },
  ];

  catalogLists.forEach((list, idx) => {
    const colIndex = idx + 1;
    const headerCell = catalogSheet.getCell(1, colIndex);
    headerCell.value = list.title;
    headerCell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    headerCell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF475569' },
    };
    catalogSheet.getColumn(colIndex).width = 24;

    list.values.forEach((val, rIdx) => {
      catalogSheet.getCell(rIdx + 2, colIndex).value = val;
    });

    if (list.values.length > 0) {
      const targetColIdx = AP_EXCEL_COLUMNS.findIndex((c) => c.key === list.colKey) + 1;
      const letter = getColumnLetter(colIndex);
      const formula = `Catalogos!$${letter}$2:$${letter}$${list.values.length + 1}`;
      if (targetColIdx > 0) {
        for (let rowNum = 2; rowNum <= VALIDATION_ROW_LIMIT; rowNum += 1) {
          sheet.getCell(rowNum, targetColIdx).dataValidation = {
            type: 'list',
            allowBlank: true,
            formulae: [formula],
            showErrorMessage: true,
            errorStyle: 'warning',
            errorTitle: 'Valor no listado',
            error: 'Seleccione una opción válida de la lista desplegable.',
          };
        }
      }
    }
  });

  return wb;
}

export async function downloadApExcelTemplate(catalogs: CatalogItem[]): Promise<void> {
  const wb = buildApTemplateWorkbook(catalogs);
  await triggerWorkbookDownload(wb, 'Plantilla_OperaLog_AP.xlsx');
}

export interface AdminApExportOptions {
  includeContrata?: boolean;
  mergeCuadrillas?: boolean;
}

export function buildAdminApTurnsExcelWorkbook(
  rows: TurnRow[],
  options: AdminApExportOptions = {},
): ExcelJS.Workbook {
  const includeContrata = options.includeContrata ?? true;
  const mergeCuadrillas = options.mergeCuadrillas ?? true;

  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet('Turnos AP', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  const prefixCols = includeContrata
    ? [
        { header: 'FECHA', width: 12 },
        { header: 'CONTRATISTA', width: 16 },
      ]
    : [];

  const allCols = [
    ...prefixCols,
    ...AP_EXCEL_COLUMNS.map((c) => ({ header: c.header, width: c.width })),
  ];

  sheet.columns = allCols.map((c) => ({ header: c.header, width: c.width }));

  const thinBorder: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  };

  const headerRow = sheet.getRow(1);
  headerRow.height = 24;
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF3C5A9F' },
    };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = thinBorder;
  });

  const colOffset = includeContrata ? 2 : 0;
  // Shared cuadrilla columns: CELULAR (5), UNIDAD (6), ACTIVIDAD (7), HORARIO (8), TURNO (9)
  const mergeColIndices = [5, 6, 7, 8, 9].map((c) => c + colOffset);

  // Group rows by contrata + fecha so squads don't merge across different contractors/dates
  const rowsByScope = new Map<string, TurnRow[]>();
  for (const row of rows) {
    const scopeKey = `${row.fecha}__${row.contratista}`;
    let bucket = rowsByScope.get(scopeKey);
    if (!bucket) {
      bucket = [];
      rowsByScope.set(scopeKey, bucket);
    }
    bucket.push(row);
  }

  let itemCounter = 0;
  let currentExcelRow = 2;

  for (const scopeRows of rowsByScope.values()) {
    const groups = groupApRowsByCuadrilla(scopeRows);

    for (const group of groups) {
      const startRow = currentExcelRow;
      group.allRows.forEach((row, idx) => {
        itemCounter += 1;
        const isMergedMember = mergeCuadrillas && group.cuadrillaId !== null && idx > 0;
        const prefixValues = includeContrata ? [row.fecha || '', row.contratista || ''] : [];
        const values = [
          ...prefixValues,
          itemCounter,
          row.dni || '',
          row.nombres || '',
          row.cargo || '',
          isMergedMember ? '' : (row.celular || ''),
          isMergedMember ? '' : (row.unidad || ''),
          isMergedMember ? '' : (row.actividad || ''),
          isMergedMember ? '' : (row.horario || ''),
          isMergedMember ? '' : (row.turno || inferTurnoFromHorario(row.horario || '')),
          row.observacion || '',
        ];

        const added = sheet.addRow(values);
        added.eachCell({ includeEmpty: true }, (cell, colNumber) => {
          cell.border = thinBorder;
          const isCentered =
            colNumber === 1 + colOffset ||
            colNumber === 2 + colOffset ||
            colNumber === 8 + colOffset ||
            colNumber === 9 + colOffset;
          cell.alignment = {
            vertical: 'middle',
            horizontal: isCentered ? 'center' : 'left',
          };
        });
        currentExcelRow += 1;
      });

      const endRow = currentExcelRow - 1;
      if (mergeCuadrillas && group.cuadrillaId !== null && endRow > startRow) {
        for (const colIdx of mergeColIndices) {
          sheet.mergeCells(startRow, colIdx, endRow, colIdx);
        }
      }
    }
  }

  // Text formatting for fecha, DNI and celular
  if (includeContrata) {
    sheet.getColumn(1).numFmt = '@';
  }
  sheet.getColumn(2 + colOffset).numFmt = '@';
  sheet.getColumn(5 + colOffset).numFmt = '@';

  return wb;
}

export async function downloadAdminApTurnsExcel(
  rows: TurnRow[],
  filename: string,
  options: AdminApExportOptions = {},
): Promise<void> {
  const wb = buildAdminApTurnsExcelWorkbook(rows, options);
  await triggerWorkbookDownload(wb, filename);
}
