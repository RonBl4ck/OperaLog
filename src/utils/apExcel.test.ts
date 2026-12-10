import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import type { CatalogItem, TurnRow } from '../types/operalog';
import {
  buildAdminApTurnsExcelWorkbook,
  buildApTemplateWorkbook,
  parseApExcelWorkbook,
  sanitizeApDni,
  sanitizeApPhone,
} from './apExcel';

const AP_CATALOGS: CatalogItem[] = [
  { tipo: 'CARGO', frente: 'AP_CUADRILLAS', valor: 'JEFE DE CUADRILLA', orden: 1, activo: true, grupo: 'AP' },
  { tipo: 'CARGO', frente: 'AP_CUADRILLAS', valor: 'OPERARIO', orden: 2, activo: true, grupo: 'AP' },
  { tipo: 'CARGO', frente: 'AP_CUADRILLAS', valor: 'AYUDANTE', orden: 3, activo: true, grupo: 'AP' },
  { tipo: 'CARGO', frente: 'AP_CUADRILLAS', valor: 'CHOFER AYUDANTE', orden: 4, activo: true, grupo: 'AP' },
  { tipo: 'CARGO', frente: 'AP_CUADRILLAS', valor: 'SUPERVISOR', orden: 5, activo: true, grupo: 'AP' },
  { tipo: 'CARGO', frente: 'AP_CUADRILLAS', valor: 'COORDINADOR', orden: 6, activo: true, grupo: 'AP' },
  { tipo: 'CARGO', frente: 'AP_CUADRILLAS', valor: 'DESPACHO', orden: 7, activo: true, grupo: 'AP' },
  { tipo: 'ACTIVIDAD', frente: 'AP_CUADRILLAS', valor: 'LÁMPARAS RECLAMOS', orden: 1, activo: true, grupo: 'AP' },
  { tipo: 'ACTIVIDAD', frente: 'AP_CUADRILLAS', valor: 'POSTES', orden: 2, activo: true, grupo: 'AP' },
  { tipo: 'ACTIVIDAD', frente: 'AP_CUADRILLAS', valor: 'SUPERVISOR CAPA', orden: 3, activo: true, grupo: 'AP' },
  { tipo: 'ACTIVIDAD', frente: 'AP_CUADRILLAS', valor: 'COORDINADOR', orden: 4, activo: true, grupo: 'AP' },
  { tipo: 'ACTIVIDAD', frente: 'AP_CUADRILLAS', valor: 'DESPACHO', orden: 5, activo: true, grupo: 'AP' },
  { tipo: 'HORARIO', frente: 'ALL', valor: '07:00 - 23:00', orden: 1, activo: true, grupo: 'ALL' },
  { tipo: 'HORARIO', frente: 'ALL', valor: '08:00 - 17:00', orden: 2, activo: true, grupo: 'AP' },
  { tipo: 'HORARIO', frente: 'ALL', valor: '19:00 - 03:00', orden: 3, activo: true, grupo: 'AP' },
];

function makeWorkbookBuffer(rows: unknown[][]): ArrayBuffer {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, 'APPA');
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return out;
}

describe('apExcel sanitizers', () => {
  it('sanitizes DNI preserving leading zeros and stripping .0', () => {
    expect(sanitizeApDni('45471758.0')).toBe('45471758');
    expect(sanitizeApDni(8674922.0)).toBe('08674922');
    expect(sanitizeApDni('09547945')).toBe('09547945');
    expect(sanitizeApDni('')).toBe('');
    expect(sanitizeApDni(null)).toBe('');
  });

  it('sanitizes phone numbers stripping .0 and normalizing spaces', () => {
    expect(sanitizeApPhone('945774514.0')).toBe('945774514');
    expect(sanitizeApPhone('954  951  033')).toBe('954 951 033');
    expect(sanitizeApPhone('')).toBe('');
  });
});

describe('parseApExcelWorkbook', () => {
  it('fills down merged cuadrilla fields and keeps individual roles ungrouped', () => {
    const buffer = makeWorkbookBuffer([
      ['ÍTEM', 'DNI', 'APELLIDOS Y NOMBRES', 'CARGO', 'CELULAR', 'UNIDAD', 'ACTIVIDAD', 'HORARIO', 'TURNO', 'OBSERVACION'],
      [1, 45471758.0, 'CAJAYCUCHO TORRES IVAN', 'JEFE DE CUADRILLA ', '954 951 033', 'BUB-795', 'LÁMPARAS RECLAMOS', '07:00 - 23:00', 'DIA', ''],
      [2, 76030536.0, 'AGÜERO SANTOS CHRISTIAN GIOVANNI', 'OPERARIO', '', '', '', '', '', ''],
      [3, 8674922.0, 'CHAMORRO CACEDA JORGE ANTONIO', 'CHOFER AYUDANTE', '', '', '', '', '', ''],
      [4, 80649733.0, 'HANCCO QUISPE JULIO CESAR', 'JEFE DE CUADRILLA', 958842568.0, 'BWZ-947 / BVA-874', 'POSTES', '19:00 - 03:00', '', 'Doble unidad'],
      [5, 9745666.0, 'TOLEDO ROQUE GUSTAVO', 'OPERARIO', '', '', '', '', '', ''],
      [6, 70979925.0, 'PACHECO ZANABRIA JORGE ENRIQUE', 'SUPERVISOR', 980139187.0, 'BXT757', 'SUPERVISOR CAPA', '08:00 - 17:00', 'DIA', ''],
      [7, '', 'JULIO CESAR BRAVO', 'COORDINADOR', 937780681.0, '-', 'COORDINADOR', '07:00 - 17:00', 'DIA', ''],
      [8, 70584662.0, 'EDINSON GOMEZ CASTILLO', 'DESPACHO', 965674285.0, '', 'DESPACHO', '07:00 - 23:00', 'DIA', ''],
    ]);

    const parsed = parseApExcelWorkbook(
      buffer,
      { fecha: '2026-12-08', contratista: 'APPA' },
      AP_CATALOGS,
    );

    expect(parsed).toHaveLength(8);

    // Squad 1 (3 members)
    expect(parsed[0].cargo).toBe('JEFE DE CUADRILLA');
    expect(parsed[0].cuadrilla_id).toBe('C1');
    expect(parsed[1].cuadrilla_id).toBe('C1');
    expect(parsed[1].unidad).toBe('BUB-795');
    expect(parsed[1].actividad).toBe('LÁMPARAS RECLAMOS');
    expect(parsed[1].horario).toBe('07:00 - 23:00');
    expect(parsed[1].turno).toBe('DIA');
    expect(parsed[2].dni).toBe('08674922');
    expect(parsed[2].cuadrilla_id).toBe('C1');

    // Squad 2 (2 members, double plate, inferred NOCHE)
    expect(parsed[3].cuadrilla_id).toBe('C2');
    expect(parsed[3].unidad).toBe('BWZ-947 / BVA-874');
    expect(parsed[3].turno).toBe('NOCHE');
    expect(parsed[3].celular).toBe('958842568');
    expect(parsed[4].cuadrilla_id).toBe('C2');
    expect(parsed[4].unidad).toBe('BWZ-947 / BVA-874');
    expect(parsed[4].turno).toBe('NOCHE');

    // Individual roles must NOT inherit squad 2
    expect(parsed[5].cuadrilla_id).toBe('');
    expect(parsed[5].cargo).toBe('SUPERVISOR');
    expect(parsed[5].unidad).toBe('BXT757');

    expect(parsed[6].cuadrilla_id).toBe('');
    expect(parsed[6].dni).toBe('');
    expect(parsed[6].cargo).toBe('COORDINADOR');

    expect(parsed[7].cuadrilla_id).toBe('');
    expect(parsed[7].cargo).toBe('DESPACHO');
    expect(parsed[7].unidad).toBe('');
  });
});

describe('AP Excel template & export workbooks', () => {
  it('builds AP template with 10 exact headers, anonymized sample rows, merged squads, and catalog validations', async () => {
    const wb = buildApTemplateWorkbook(AP_CATALOGS);
    const sheet = wb.getWorksheet('Personal AP');
    expect(sheet).toBeDefined();
    const headerRow = sheet!.getRow(1);
    const headers: string[] = [];
    for (let i = 1; i <= 10; i++) {
      headers.push(String(headerRow.getCell(i).value ?? ''));
    }
    expect(headers).toEqual([
      'ÍTEM',
      'DNI',
      'APELLIDOS Y NOMBRES',
      'CARGO',
      'CELULAR',
      'UNIDAD',
      'ACTIVIDAD',
      'HORARIO',
      'TURNO',
      'OBSERVACION',
    ]);
    expect(wb.getWorksheet('Catalogos')).toBeDefined();

    // Verify 44 anonymized example rows (rows 2..45; rows 46..200 only hold data validations)
    expect(sheet!.getRow(45).getCell(1).value).toBe(44);
    expect(sheet!.getRow(46).getCell(1).value).toBeNull();
    expect(sheet!.getRow(2).getCell(2).value).toBe('99999999');
    expect(sheet!.getRow(2).getCell(3).value).toBe('JUAN');
    expect(sheet!.getRow(2).getCell(5).value).toBe('999 999 999');
    expect(sheet!.getRow(2).getCell(6).value).toBe('XXX-999');
    expect(sheet!.getCell('E2').isMerged).toBe(true);
    expect(sheet!.getCell('E30').isMerged).toBe(true);
    expect(sheet!.getCell('E36').isMerged).toBe(true);

    // Round-trip: uploading the generated template parses cleanly into 44 rows (10 squads + 4 individuals)
    const buffer = (await wb.xlsx.writeBuffer()) as ArrayBuffer;
    const parsed = parseApExcelWorkbook(
      buffer,
      { fecha: '2026-12-10', contratista: 'APPA' },
      AP_CATALOGS,
    );
    expect(parsed).toHaveLength(44);
    const squadIds = new Set(parsed.map((r) => r.cuadrilla_id).filter(Boolean));
    expect(squadIds.size).toBe(10);
    expect(parsed.filter((r) => !r.cuadrilla_id)).toHaveLength(4);
    expect(parsed.every((r) => r.dni === '99999999' && r.nombres === 'JUAN')).toBe(true);
  });

  it('exports AP admin workbook with merged cuadrilla cells when mergeCuadrillas is true', () => {
    const rows: TurnRow[] = [
      {
        id: '1',
        fecha: '2026-12-08',
        contratista: 'APPA',
        grupo: 'AP',
        frente: 'AP_CUADRILLAS',
        dni: '45471758',
        nombres: 'CAJAYCUCHO TORRES IVAN',
        cargo: 'JEFE DE CUADRILLA',
        usuario_ssam: '',
        celular: '954 951 033',
        unidad: 'BUB-795',
        actividad: 'LÁMPARAS RECLAMOS',
        skill: '',
        horario: '07:00 - 23:00',
        turno: 'DIA',
        observacion: '',
        cuadrilla_id: 'C1',
      },
      {
        id: '2',
        fecha: '2026-12-08',
        contratista: 'APPA',
        grupo: 'AP',
        frente: 'AP_CUADRILLAS',
        dni: '76030536',
        nombres: 'AGÜERO SANTOS CHRISTIAN GIOVANNI',
        cargo: 'OPERARIO',
        usuario_ssam: '',
        celular: '954 951 033',
        unidad: 'BUB-795',
        actividad: 'LÁMPARAS RECLAMOS',
        skill: '',
        horario: '07:00 - 23:00',
        turno: 'DIA',
        observacion: '',
        cuadrilla_id: 'C1',
      },
      {
        id: '3',
        fecha: '2026-12-08',
        contratista: 'APPA',
        grupo: 'AP',
        frente: 'AP_CUADRILLAS',
        dni: '70979925',
        nombres: 'PACHECO ZANABRIA JORGE ENRIQUE',
        cargo: 'SUPERVISOR',
        usuario_ssam: '',
        celular: '980139187',
        unidad: 'BXT757',
        actividad: 'SUPERVISOR CAPA',
        skill: '',
        horario: '08:00 - 17:00',
        turno: 'DIA',
        observacion: '',
        cuadrilla_id: '',
      },
    ];

    const wb = buildAdminApTurnsExcelWorkbook(rows, { includeContrata: false, mergeCuadrillas: true });
    const sheet = wb.getWorksheet('Turnos AP');
    expect(sheet).toBeDefined();
    // Rows 2..3 belong to C1, so columns 5..9 (E..I: CELULAR, UNIDAD, ACTIVIDAD, HORARIO, TURNO) are merged
    const merges = (sheet as unknown as { model?: { merges?: string[] } }).model?.merges ?? [];
    expect(merges).toContain('E2:E3');
    expect(merges).toContain('F2:F3');
    expect(merges).toContain('G2:G3');
    expect(merges).toContain('H2:H3');
    expect(merges).toContain('I2:I3');
    // Row 4 (individual) is not merged
    expect(merges.some((m) => m.includes('4'))).toBe(false);
  });
});
