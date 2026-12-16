import { describe, expect, it, vi } from 'vitest';
// @ts-expect-error Node built-ins are available at Vitest runtime without @types/node
import fs from 'node:fs';
// @ts-expect-error Node built-ins are available at Vitest runtime without @types/node
import path from 'node:path';
// @ts-expect-error Node built-ins are available at Vitest runtime without @types/node
import vm from 'node:vm';

interface ClearContentCall {
  row: number;
  col: number;
  numRows: number;
  numCols: number;
}

interface NumberFormatCall {
  row: number;
  col: number;
  numRows: number;
  numCols: number;
  format: string;
}

class MockSheet {
  grid: unknown[][];
  clearContentsCalls = 0;
  clearContentCalls: ClearContentCall[] = [];
  numberFormats: NumberFormatCall[] = [];

  constructor(initialRows: unknown[][]) {
    this.grid = initialRows.map((row) => [...row]);
  }

  private trimTrailingEmptyRows() {
    while (
      this.grid.length > 0 &&
      this.grid[this.grid.length - 1].every((cell) => cell === '' || cell === null || cell === undefined)
    ) {
      this.grid.pop();
    }
  }

  getDataRange() {
    return {
      getValues: () => this.grid.map((row) => [...row]),
    };
  }

  clearContents() {
    this.clearContentsCalls += 1;
    this.grid = [];
  }

  appendRow(row: unknown[]) {
    this.grid.push([...row]);
  }

  getRange(row: number, col: number, numRows = 1, numCols = 1) {
    return {
      setValues: (values: unknown[][]) => {
        for (let r = 0; r < numRows; r++) {
          const targetRowIdx = row - 1 + r;
          while (this.grid.length <= targetRowIdx) {
            this.grid.push([]);
          }
          for (let c = 0; c < numCols; c++) {
            const targetColIdx = col - 1 + c;
            while (this.grid[targetRowIdx].length <= targetColIdx) {
              this.grid[targetRowIdx].push('');
            }
            this.grid[targetRowIdx][targetColIdx] = values[r][c];
          }
        }
      },
      clearContent: () => {
        this.clearContentCalls.push({ row, col, numRows, numCols });
        for (let r = 0; r < numRows; r++) {
          const targetRowIdx = row - 1 + r;
          if (!this.grid[targetRowIdx]) continue;
          for (let c = 0; c < numCols; c++) {
            const targetColIdx = col - 1 + c;
            if (targetColIdx < this.grid[targetRowIdx].length) {
              this.grid[targetRowIdx][targetColIdx] = '';
            }
          }
        }
        this.trimTrailingEmptyRows();
      },
      setNumberFormat: (format: string) => {
        this.numberFormats.push({ row, col, numRows, numCols, format });
      },
    };
  }
}

const GAS_CODE_PATH = path.resolve('backend-gas', 'Code.gs');
const GAS_CODE = fs.readFileSync(GAS_CODE_PATH, 'utf8');

const TURN_HEADERS = [
  'id',
  'fecha',
  'contratista',
  'frente',
  'nombres',
  'usuario_ssam',
  'celular',
  'actividad',
  'skill',
  'horario',
  'updated_at',
  'updated_by',
  'grupo',
  'admin_edited_fields',
];

const USER_HEADERS = ['usuario', 'pin', 'rol', 'contratista', 'nombre_mostrar', 'activo', 'grupo', 'ver_historico'];
const AUDIT_HEADERS = ['timestamp', 'usuario', 'contratista', 'fecha', 'accion', 'detalle'];

function formatDateIso(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getFutureDateIso(): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + 2);
  return formatDateIso(d);
}

function getOffsetDateIso(offsetDays: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offsetDays);
  return formatDateIso(d);
}

function createGasHarness(options?: {
  turnHeaders?: string[];
  turnRows?: unknown[][];
  archiveHeaders?: string[];
  archiveRows?: unknown[][];
  userRows?: unknown[][];
  auditRows?: unknown[][];
  catalogRows?: unknown[][];
  tryLockResult?: boolean;
  spreadsheetTimeZone?: string;
  scriptTimeZone?: string;
  formatDateImpl?: (date: Date, timeZone: string, format: string) => string;
}) {
  const turnosSheet = new MockSheet([options?.turnHeaders ?? TURN_HEADERS, ...(options?.turnRows ?? [])]);
  const usuariosSheet = new MockSheet([
    USER_HEADERS,
    ...(options?.userRows ?? [
      ['contrata1', '1234', 'CONTRATA', 'ACME', 'ACME Contrata', 'TRUE', 'BT', 'FALSE'],
      ['admin1', '9999', 'ADMIN', 'ALL', 'Admin', 'TRUE', 'ALL', 'TRUE'],
    ]),
  ]);
  const auditoriaSheet = new MockSheet([AUDIT_HEADERS, ...(options?.auditRows ?? [])]);
  const catalogosSheet = new MockSheet([
    ['tipo', 'frente', 'valor', 'orden', 'activo', 'grupo'],
    ...(options?.catalogRows ?? []),
  ]);

  const sheets: Record<string, MockSheet> = {
    Turnos_Capacidad: turnosSheet,
    Usuarios_Contratas: usuariosSheet,
    Auditoria_Cambios: auditoriaSheet,
    Catalogos: catalogosSheet,
  };

  if (options?.archiveRows || options?.archiveHeaders) {
    sheets.Turnos_Historico = new MockSheet([
      options?.archiveHeaders ?? [
        'fecha',
        'contratista',
        'grupo',
        'total_filas',
        'headers_json',
        'archived_at',
        'payload_json',
        'payload_json_2',
      ],
      ...(options?.archiveRows ?? []),
    ]);
  }

  const lock = {
    waitLock: vi.fn(),
    tryLock: vi.fn(() => options?.tryLockResult ?? true),
    releaseLock: vi.fn(),
  };

  const flush = vi.fn();
  const triggers: Array<{ handler: string }> = [];

  const context: Record<string, unknown> = {
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ({
        getSheetByName: (name: string) => sheets[name] ?? null,
        insertSheet: (name: string) => {
          const created = new MockSheet([]);
          sheets[name] = created;
          return created;
        },
        getSpreadsheetTimeZone: () => options?.spreadsheetTimeZone ?? 'UTC',
      }),
      flush,
    },
    LockService: {
      getScriptLock: () => lock,
    },
    ScriptApp: {
      getProjectTriggers: () =>
        triggers.map((t) => ({
          getHandlerFunction: () => t.handler,
          _ref: t,
        })),
      deleteTrigger: (trigger: { _ref: { handler: string } }) => {
        const idx = triggers.indexOf(trigger._ref);
        if (idx !== -1) triggers.splice(idx, 1);
      },
      newTrigger: (handler: string) => ({
        timeBased: () => ({
          everyDays: () => ({
            atHour: () => ({
              create: () => {
                triggers.push({ handler });
              },
            }),
          }),
        }),
      }),
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: (text: string) => ({
        _text: text,
        setMimeType() {
          return this;
        },
        getContent() {
          return this._text;
        },
      }),
    },
    Utilities: {
      formatDate: (date: Date, tz: string, fmt: string) =>
        options?.formatDateImpl ? options.formatDateImpl(date, tz, fmt) : formatDateIso(date),
    },
    Session: {
      getScriptTimeZone: () => options?.scriptTimeZone ?? 'UTC',
    },
    Date,
    console,
  };

  vm.createContext(context);
  vm.runInContext(GAS_CODE, context);

  const callPost = (payload: Record<string, unknown>) => {
    const fn = context.doPost as (e: { postData: { contents: string } }) => { getContent: () => string };
    const res = fn({ postData: { contents: JSON.stringify(payload) } });
    return JSON.parse(res.getContent()) as Record<string, unknown>;
  };

  const callGet = (params: Record<string, string>) => {
    const fn = context.doGet as (e: { parameter: Record<string, string> }) => { getContent: () => string };
    const res = fn({ parameter: params });
    return JSON.parse(res.getContent()) as Record<string, unknown>;
  };

  const callArchive = (retentionDays?: number, chunkSizeOverride?: number) => {
    const fn = context.archiveOldTurns as (days?: number, chunkSize?: number) => Record<string, unknown>;
    return fn(retentionDays, chunkSizeOverride);
  };

  const callRestore = (fecha: string) => {
    const fn = context.restoreArchivedDate as (f: string) => Record<string, unknown>;
    return fn(fecha);
  };

  const callSetupTrigger = () => {
    const fn = context.setupArchiveTrigger as () => Record<string, unknown>;
    return fn();
  };

  return {
    turnosSheet,
    catalogosSheet,
    auditoriaSheet,
    getSheet: (name: string) => sheets[name] ?? null,
    triggers,
    lock,
    flush,
    callPost,
    callGet,
    callArchive,
    callRestore,
    callSetupTrigger,
  };
}

describe('GAS Backend (backend-gas/Code.gs) concurrency & persistence', () => {
  it('merges only modifiedFronts, preserves untouched fronts, and returns merged rows', () => {
    const fecha = getFutureDateIso();
    const t0 = '2026-12-08T10:00:00.000Z';

    const harness = createGasHarness({
      turnRows: [
        ['r1', fecha, 'ACME', 'RECLAMOS', 'Juan', 'u1', '999', 'ACT1', 'SK1', '07-15', t0, 'contrata1', 'BT', ''],
        ['t1', fecha, 'ACME', 'TEKO', 'Ana', 'u2', '888', 'ACT2', 'SK2', '07-15', t0, 'contrata1', 'BT', ''],
        ['p1', fecha, 'ACME', 'REPARACIONES', 'Luis', 'u3', '777', 'ACT3', 'SK3', '07-15', t0, 'contrata1', 'BT', ''],
      ],
    });

    const res = harness.callPost({
      action: 'saveTurn',
      usuario: 'contrata1',
      rol: 'CONTRATA',
      contratista: 'ACME',
      fecha,
      modifiedFronts: ['RECLAMOS'],
      expectedFrontVersions: { RECLAMOS: t0, TEKO: t0, REPARACIONES: t0 },
      rows: [
        { id: 'r1', frente: 'RECLAMOS', nombres: 'Juan Updated', usuario_ssam: 'u1', celular: '999', actividad: 'ACT1', skill: 'SK1', horario: '07-15' },
        { id: 'r2', frente: 'RECLAMOS', nombres: 'Pedro New', usuario_ssam: 'u4', celular: '666', actividad: 'ACT1', skill: 'SK1', horario: '07-15' },
        // Defensive guard: even if an out-of-scope front row is included, it must not overwrite TEKO
        { id: 't99', frente: 'TEKO', nombres: 'Should Be Ignored', usuario_ssam: 'u9', celular: '000', actividad: 'ACT2', skill: 'SK2', horario: '07-15' },
      ],
    });

    expect(res.ok).toBe(true);
    expect(res.savedCount).toBe(2);
    expect(res.totalCount).toBe(4);
    expect(typeof res.updatedAt).toBe('string');

    const returnedRows = res.rows as Array<Record<string, unknown>>;
    expect(returnedRows).toHaveLength(4);
    expect(returnedRows.filter((r) => r.frente === 'TEKO').map((r) => r.nombres)).toEqual(['Ana']);
    expect(returnedRows.filter((r) => r.frente === 'REPARACIONES').map((r) => r.nombres)).toEqual(['Luis']);
    expect(returnedRows.filter((r) => r.frente === 'RECLAMOS').map((r) => r.nombres)).toEqual([
      'Juan Updated',
      'Pedro New',
    ]);
    expect(harness.lock.waitLock).toHaveBeenCalledWith(30000);
  });

  it('returns CONFLICT with conflictingFronts and serverRows on version mismatch without modifying sheet, and succeeds with forceOverwrite', () => {
    const fecha = getFutureDateIso();
    const tOld = '2026-12-08T09:00:00.000Z';
    const tNew = '2026-12-08T10:30:00.000Z';

    const harness = createGasHarness({
      turnRows: [
        ['r1', fecha, 'ACME', 'RECLAMOS', 'Server Juan', 'u1', '999', 'ACT1', 'SK1', '07-15', tNew, 'otherUser', 'BT', ''],
        ['t1', fecha, 'ACME', 'TEKO', 'Server Ana', 'u2', '888', 'ACT2', 'SK2', '07-15', tOld, 'contrata1', 'BT', ''],
      ],
    });

    const snapshotBefore = JSON.stringify(harness.turnosSheet.grid);

    const conflictRes = harness.callPost({
      action: 'saveTurn',
      usuario: 'contrata1',
      rol: 'CONTRATA',
      contratista: 'ACME',
      fecha,
      modifiedFronts: ['RECLAMOS'],
      expectedFrontVersions: { RECLAMOS: tOld },
      rows: [
        { id: 'r1', frente: 'RECLAMOS', nombres: 'Stale Edit', usuario_ssam: 'u1', celular: '999', actividad: 'ACT1', skill: 'SK1', horario: '07-15' },
      ],
    });

    expect(conflictRes.ok).toBe(false);
    expect(conflictRes.code).toBe('CONFLICT');
    expect(conflictRes.conflictingFronts).toEqual(['RECLAMOS']);
    expect(Array.isArray(conflictRes.serverRows)).toBe(true);
    expect((conflictRes.serverRows as Array<Record<string, unknown>>)).toHaveLength(2);
    expect(JSON.stringify(harness.turnosSheet.grid)).toBe(snapshotBefore);

    const forcedRes = harness.callPost({
      action: 'saveTurn',
      usuario: 'contrata1',
      rol: 'CONTRATA',
      contratista: 'ACME',
      fecha,
      modifiedFronts: ['RECLAMOS'],
      expectedFrontVersions: { RECLAMOS: tOld },
      forceOverwrite: true,
      rows: [
        { id: 'r1', frente: 'RECLAMOS', nombres: 'Forced Edit', usuario_ssam: 'u1', celular: '999', actividad: 'ACT1', skill: 'SK1', horario: '07-15' },
      ],
    });

    expect(forcedRes.ok).toBe(true);
    const forcedRows = forcedRes.rows as Array<Record<string, unknown>>;
    expect(forcedRows.find((r) => r.frente === 'RECLAMOS')?.nombres).toBe('Forced Edit');
    expect(forcedRows.find((r) => r.frente === 'TEKO')?.nombres).toBe('Server Ana');
  });

  it('allows emptying a front when included in modifiedFronts with 0 rows without affecting other fronts', () => {
    const fecha = getFutureDateIso();
    const t0 = '2026-12-08T10:00:00.000Z';

    const harness = createGasHarness({
      turnRows: [
        ['r1', fecha, 'ACME', 'RECLAMOS', 'Juan', 'u1', '999', 'ACT1', 'SK1', '07-15', t0, 'contrata1', 'BT', ''],
        ['t1', fecha, 'ACME', 'TEKO', 'Ana', 'u2', '888', 'ACT2', 'SK2', '07-15', t0, 'contrata1', 'BT', ''],
      ],
    });

    const res = harness.callPost({
      action: 'saveTurn',
      usuario: 'contrata1',
      rol: 'CONTRATA',
      contratista: 'ACME',
      fecha,
      modifiedFronts: ['RECLAMOS'],
      expectedFrontVersions: { RECLAMOS: t0 },
      rows: [],
    });

    expect(res.ok).toBe(true);
    expect(res.savedCount).toBe(0);
    expect(res.totalCount).toBe(1);
    const returnedRows = res.rows as Array<Record<string, unknown>>;
    expect(returnedRows).toHaveLength(1);
    expect(returnedRows[0].frente).toBe('TEKO');
    expect(returnedRows[0].nombres).toBe('Ana');
  });

  it('never calls sheet.clearContents() in saveTurn, clears only trailing rows with clearContent(), and calls SpreadsheetApp.flush()', () => {
    const fecha = getFutureDateIso();
    const t0 = '2026-12-08T10:00:00.000Z';

    const harness = createGasHarness({
      turnRows: [
        ['r1', fecha, 'ACME', 'RECLAMOS', 'Juan', 'u1', '999', 'ACT1', 'SK1', '07-15', t0, 'contrata1', 'BT', ''],
        ['r2', fecha, 'ACME', 'RECLAMOS', 'Pedro', 'u2', '888', 'ACT1', 'SK1', '07-15', t0, 'contrata1', 'BT', ''],
        ['r3', fecha, 'ACME', 'RECLAMOS', 'Carlos', 'u3', '777', 'ACT1', 'SK1', '07-15', t0, 'contrata1', 'BT', ''],
      ],
    });

    const res = harness.callPost({
      action: 'saveTurn',
      usuario: 'contrata1',
      rol: 'CONTRATA',
      contratista: 'ACME',
      fecha,
      modifiedFronts: ['RECLAMOS'],
      expectedFrontVersions: { RECLAMOS: t0 },
      rows: [
        { id: 'r1', frente: 'RECLAMOS', nombres: 'Juan Only', usuario_ssam: 'u1', celular: '999', actividad: 'ACT1', skill: 'SK1', horario: '07-15' },
      ],
    });

    expect(res.ok).toBe(true);
    expect(harness.turnosSheet.clearContentsCalls).toBe(0);
    expect(harness.turnosSheet.clearContentCalls).toEqual([
      { row: 3, col: 1, numRows: 2, numCols: TURN_HEADERS.length },
    ]);
    expect(harness.flush).toHaveBeenCalledTimes(1);
    expect(harness.turnosSheet.grid).toHaveLength(2); // header + 1 row
  });

  it('normalizes fecha, preserves admin_edited_fields on untouched rows and matching IDs, logs front breakdown in Auditoria_Cambios, and uses tryLock in doGet', () => {
    const fecha = getFutureDateIso();
    const t0 = '2026-12-08T10:00:00.000Z';

    const harness = createGasHarness({
      turnRows: [
        ['r1', fecha, 'ACME', 'RECLAMOS', 'Juan', 'u1', '999', 'ACT1', 'SK1', '07-15', t0, 'contrata1', 'BT', 'celular,horario'],
        ['t1', fecha, 'ACME', 'TEKO', 'Ana', 'u2', '888', 'ACT2', 'SK2', '07-15', t0, 'contrata1', 'BT', 'nombres'],
      ],
    });

    const saveRes = harness.callPost({
      action: 'saveTurn',
      usuario: 'contrata1',
      rol: 'CONTRATA',
      contratista: 'ACME',
      fecha: `  ${fecha}  `,
      modifiedFronts: ['reclamos'],
      expectedFrontVersions: { RECLAMOS: t0 },
      rows: [
        { id: 'r1', frente: 'RECLAMOS', nombres: 'Juan Updated', usuario_ssam: 'u1', celular: '999', actividad: 'ACT1', skill: 'SK1', horario: '07-15' },
        { id: 'r2', frente: 'RECLAMOS', nombres: 'Luis', usuario_ssam: 'u3', celular: '777', actividad: 'ACT1', skill: 'SK1', horario: '07-15' },
      ],
    });

    expect(saveRes.ok).toBe(true);
    const savedRows = saveRes.rows as Array<Record<string, unknown>>;
    expect(savedRows.every((r) => r.fecha === fecha)).toBe(true);
    expect(savedRows.find((r) => r.id === 'r1')?.admin_edited_fields).toEqual(['celular', 'horario']);
    expect(savedRows.find((r) => r.id === 't1')?.admin_edited_fields).toEqual(['nombres']);

    // Audit log check
    const auditRow = harness.auditoriaSheet.grid[1];
    expect(auditRow[3]).toBe(fecha);
    expect(auditRow[4]).toBe('SAVE_TURN');
    expect(auditRow[5]).toBe('3 (RECLAMOS:2, TEKO:1)');

    // doGet tryLock check for Turnos_Capacidad reads
    const getRes = harness.callGet({
      action: 'getTurn',
      fecha,
      contratista: 'ACME',
      rol: 'CONTRATA',
    });
    expect(getRes.ok).toBe(true);
    expect(harness.lock.tryLock).toHaveBeenCalledWith(5000);
    expect(harness.lock.releaseLock).toHaveBeenCalled();
  });

  it('appends AP columns on Turnos_Capacidad without corrupting existing BT rows and supports AP admin edits', () => {
    const today = formatDateIso(new Date());
    const t0 = '2026-12-08T10:00:00.000Z';

    const harness = createGasHarness({
      userRows: [
        ['contrata1', '1234', 'CONTRATA', 'ACME', 'ACME Contrata', 'TRUE', 'BT', 'FALSE'],
        ['contrata.appa', '5678', 'CONTRATA', 'APPA', 'Contrata APPA', 'TRUE', 'AP', 'FALSE'],
        ['admin.ap', '9999', 'ADMIN', 'ALL', 'Admin AP', 'TRUE', 'AP', 'TRUE'],
      ],
      turnRows: [
        ['bt-1', today, 'ACME', 'RECLAMOS', 'Juan BT', 'u1', '999', 'RECLAMISTA', 'TOMA', '07:00 - 23:00', t0, 'contrata1', 'BT', ''],
      ],
    });

    const saveRes = harness.callPost({
      action: 'saveTurn',
      usuario: 'contrata.appa',
      rol: 'CONTRATA',
      contratista: 'APPA',
      grupo: 'AP',
      fecha: today,
      rows: [
        {
          id: 'ap-1',
          frente: 'AP_CUADRILLAS',
          nombres: 'CAJAYCUCHO TORRES IVAN',
          usuario_ssam: '',
          celular: '954 951 033',
          actividad: 'LÁMPARAS RECLAMOS',
          skill: '',
          horario: '07:00 - 23:00',
          dni: '09547945',
          cargo: 'JEFE DE CUADRILLA',
          unidad: 'BUB-795',
          turno: 'DIA',
          observacion: 'OK',
          cuadrilla_id: 'C1',
        },
      ],
    });

    expect(saveRes.ok).toBe(true);
    const savedRows = saveRes.rows as Array<Record<string, unknown>>;
    expect(savedRows).toHaveLength(1);
    expect(savedRows[0].dni).toBe('09547945');
    expect(savedRows[0].cargo).toBe('JEFE DE CUADRILLA');
    expect(savedRows[0].unidad).toBe('BUB-795');
    expect(savedRows[0].turno).toBe('DIA');
    expect(savedRows[0].observacion).toBe('OK');
    expect(savedRows[0].cuadrilla_id).toBe('C1');

    // BT row must remain intact
    const btGet = harness.callGet({
      action: 'getTurn',
      fecha: today,
      contratista: 'ACME',
      rol: 'CONTRATA',
    });
    const btRows = btGet.rows as Array<Record<string, unknown>>;
    expect(btRows).toHaveLength(1);
    expect(btRows[0].nombres).toBe('Juan BT');
    expect(btRows[0].usuario_ssam).toBe('u1');

    // Admin AP can edit AP fields on today's row
    const editRes = harness.callPost({
      action: 'updateTurnRow',
      usuario: 'admin.ap',
      rol: 'ADMIN',
      id: 'ap-1',
      contratista: 'APPA',
      fecha: today,
      changes: {
        unidad: 'CAI-870',
        observacion: 'Cambio unidad',
      },
    });
    expect(editRes.ok).toBe(true);
    expect(editRes.changedFields).toEqual(['unidad', 'observacion']);
    const editedRow = editRes.row as Record<string, unknown>;
    expect(editedRow.unidad).toBe('CAI-870');
    expect(editedRow.observacion).toBe('Cambio unidad');
    expect(editedRow.admin_edited_fields).toEqual(['unidad', 'observacion']);
  });

  it('maps columns by header name in saveTurn even when sheet columns are reordered and formats fecha as text', () => {
    const reorderedHeaders = [
      'id', 'grupo', 'fecha', 'contratista', 'frente', 'dni', 'nombres',
      'usuario_ssam', 'celular', 'actividad', 'skill', 'horario', 'updated_at', 'updated_by',
    ];
    const harness = createGasHarness({
      turnHeaders: reorderedHeaders,
      userRows: [
        ['contrata.appa', '1234', 'CONTRATA', 'APPA', 'APPA Contrata', 'TRUE', 'AP', 'FALSE'],
      ],
    });
    const futureDate = getFutureDateIso();
    const res = harness.callPost({
      action: 'saveTurn',
      usuario: 'contrata.appa',
      rol: 'CONTRATA',
      contratista: 'APPA',
      grupo: 'AP',
      fecha: futureDate,
      rows: [
        {
          id: 'row-ap-1',
          frente: 'AP_CUADRILLAS',
          dni: '01234567',
          nombres: 'Juan Pérez',
          celular: '987654321',
          actividad: 'LÁMPARAS RECLAMOS',
          horario: '07:00 - 17:00',
        },
      ],
    });

    expect(res.ok).toBe(true);
    const fetched = harness.callGet({
      action: 'getTurn',
      fecha: futureDate,
      contratista: 'APPA',
      rol: 'CONTRATA',
    });
    const rows = fetched.rows as Array<Record<string, unknown>>;
    expect(rows).toHaveLength(1);
    expect(rows[0].dni).toBe('01234567');
    expect(rows[0].nombres).toBe('Juan Pérez');
    expect(rows[0].grupo).toBe('AP');
    // fecha is column 3 (1-based) in reorderedHeaders
    expect(harness.turnosSheet.numberFormats.some((f) => f.col === 3 && f.format === '@')).toBe(true);
  });

  it('uses spreadsheetTimeZone instead of scriptTimeZone to avoid -1 day date shift', () => {
    const sheetDateObj = new Date('2026-12-11T05:00:00.000Z'); // midnight in America/Lima (UTC-5)
    const harness = createGasHarness({
      spreadsheetTimeZone: 'America/Lima',
      scriptTimeZone: 'America/Los_Angeles', // UTC-8: 2026-12-10 21:00 -> would shift to -1 day!
      formatDateImpl: (date: Date, tz: string) => {
        // Format date in the given IANA timezone as yyyy-MM-dd
        const parts = new Intl.DateTimeFormat('en-CA', {
          timeZone: tz,
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).format(date);
        return parts;
      },
      turnRows: [
        ['r1', sheetDateObj, 'ACME', 'RECLAMOS', 'Juan', 'u1', '999', 'RECLAMISTA', 'TOMA', '06:00 - 22:00', '2026-12-11T10:00:00.000Z', 'contrata1', 'BT', ''],
      ],
    });

    const fetched = harness.callGet({
      action: 'getTurn',
      fecha: '2026-12-11',
      contratista: 'ACME',
      rol: 'CONTRATA',
    });
    const rows = fetched.rows as Array<Record<string, unknown>>;
    expect(rows).toHaveLength(1);
    expect(rows[0].fecha).toBe('2026-12-11');
  });

  it('supports multi-group filtering in getTurn and getTurnsRange via matchesGroup', () => {
    const fecha = getFutureDateIso();
    const harness = createGasHarness({
      turnRows: [
        ['r-bt', fecha, 'ACME', 'RECLAMOS', 'Juan BT', 'u1', '999', 'RECLAMISTA', 'TOMA', '06:00 - 22:00', '2026-12-11T10:00:00.000Z', 'contrata1', 'BT', ''],
        ['r-mt', fecha, 'REDES MT', 'RECLAMOS', 'Luis MT', 'u2', '888', 'RECLAMISTA', 'SUBESTACION MT', '06:00 - 22:00', '2026-12-11T10:00:00.000Z', 'contrata.mt', 'MT', ''],
        ['r-ap', fecha, 'APPA', 'AP_CUADRILLAS', 'Ana AP', '', '777', 'LÁMPARAS RECLAMOS', '', '07:00 - 17:00', '2026-12-11T10:00:00.000Z', 'contrata.appa', 'AP', ''],
      ],
    });

    const fetched = harness.callGet({
      action: 'getTurn',
      fecha,
      contratista: 'ALL',
      rol: 'ADMIN',
      grupo: 'BT,MT',
    });
    const rows = fetched.rows as Array<Record<string, unknown>>;
    expect(rows.map((r) => r.id)).toEqual(['r-bt', 'r-mt']);
  });

  it('saveCatalog with scoped group does not duplicate ALL items and returns full merged catalog', () => {
    const harness = createGasHarness({
      catalogRows: [
        ['HORARIO', 'ALL', '06:00 - 22:00', 1, 'TRUE', 'ALL'],
        ['SKILL', 'RECLAMOS', 'TOMA', 1, 'TRUE', 'BT'],
        ['CARGO', 'AP_CUADRILLAS', 'OPERARIO', 1, 'TRUE', 'AP'],
      ],
    });

    const payload = {
      action: 'saveCatalog',
      rol: 'ADMIN',
      usuario: 'admin1',
      grupo: 'BT',
      items: [
        { tipo: 'HORARIO', frente: 'ALL', valor: '06:00 - 22:00', orden: 1, activo: true, grupo: 'ALL' },
        { tipo: 'SKILL', frente: 'RECLAMOS', valor: 'TOMA', orden: 1, activo: true, grupo: 'BT' },
        { tipo: 'SKILL', frente: 'RECLAMOS', valor: 'NUEVA SKILL', orden: 2, activo: true, grupo: 'BT' },
      ],
    };

    const res1 = harness.callPost(payload);
    expect(res1.ok).toBe(true);
    const res2 = harness.callPost(payload);
    expect(res2.ok).toBe(true);

    const sheetData = harness.catalogosSheet.getDataRange().getValues().slice(1);
    const allHorarios = sheetData.filter((r) => r[0] === 'HORARIO' && r[2] === '06:00 - 22:00');
    const apItems = sheetData.filter((r) => r[5] === 'AP');

    expect(allHorarios).toHaveLength(1);
    expect(apItems).toHaveLength(1);
    expect((res2.items as Array<{ grupo: string }>).some((i) => i.grupo === 'AP')).toBe(true);
  });

  it('archiveOldTurns(7) archives rows older than 7 days by (fecha, contratista), keeps recent rows, and is idempotent', () => {
    const oldDate1 = getOffsetDateIso(-10);
    const oldDate2 = getOffsetDateIso(-8);
    const recentDate = getOffsetDateIso(-2);
    const t0 = '2026-12-01T10:00:00.000Z';

    const harness = createGasHarness({
      turnRows: [
        ['r1', oldDate1, 'ACME', 'RECLAMOS', 'Juan Old', 'u1', '999111222', 'RECLAMISTA', 'TOMA', '06:00 - 22:00', t0, 'contrata1', 'BT', 'nombres'],
        ['r2', oldDate1, 'ACME', 'TEKO', 'Ana Old', 'u2', '999111333', 'TEKO', 'CNX AEREA', '07:00 - 23:00', t0, 'contrata1', 'BT', ''],
        ['r3', oldDate2, 'BETA', 'REPARACIONES', 'Luis Old', 'u3', '999111444', 'REPARACIONES', 'RED', '07:00 - 23:00', t0, 'contrata2', 'BT', ''],
        ['r4', recentDate, 'ACME', 'RECLAMOS', 'Pedro Recent', 'u4', '999111555', 'RECLAMISTA', 'TOMA', '06:00 - 22:00', t0, 'contrata1', 'BT', ''],
      ],
    });

    const res = harness.callArchive(7);
    expect(res.ok).toBe(true);
    expect(res.archivedGroups).toBe(2);
    expect(res.archivedRows).toBe(3);
    expect(res.remainingRows).toBe(1);

    const archiveSheet = harness.getSheet('Turnos_Historico');
    expect(archiveSheet).not.toBeNull();
    const archiveGrid = archiveSheet!.getDataRange().getValues();
    expect(archiveGrid).toHaveLength(3); // 1 header + 2 (fecha, contratista) rows

    const turnosGrid = harness.turnosSheet.getDataRange().getValues();
    expect(turnosGrid).toHaveLength(2); // 1 header + 1 recent row
    expect(turnosGrid[1][0]).toBe('r4');

    // Audit log recorded ARCHIVE_TURNS
    const auditGrid = harness.auditoriaSheet.getDataRange().getValues();
    expect(auditGrid.some((r) => r[4] === 'ARCHIVE_TURNS')).toBe(true);

    // Idempotent second run
    const res2 = harness.callArchive(7);
    expect(res2.ok).toBe(true);
    expect(res2.archivedGroups).toBe(0);
    expect(res2.archivedRows).toBe(0);
    expect(archiveSheet!.getDataRange().getValues()).toHaveLength(3);
  });

  it('getTurn transparently reads archived rows including AP extra columns and admin_edited_fields', () => {
    const oldDate = getOffsetDateIso(-12);
    const apHeaders = [...TURN_HEADERS, 'dni', 'cargo', 'unidad', 'turno', 'observacion', 'cuadrilla_id'];
    const harness = createGasHarness({
      turnHeaders: apHeaders,
      turnRows: [
        ['ap1', oldDate, 'APPA', 'AP_CUADRILLAS', 'Carlos AP', '', '987654321', 'POSTES', '', '07:00 - 17:00', '2026-11-28T10:00:00.000Z', 'contrata.appa', 'AP', 'nombres,celular', '44556677', 'JEFE DE CUADRILLA', 'UNI-01', 'DIA', 'Obs test', 'SQ-1'],
      ],
    });

    harness.callArchive(7);
    expect(harness.turnosSheet.getDataRange().getValues()).toHaveLength(1); // only headers left

    const fetched = harness.callGet({
      action: 'getTurn',
      fecha: oldDate,
      contratista: 'APPA',
      rol: 'CONTRATA',
    });
    expect(fetched.ok).toBe(true);
    const rows = fetched.rows as Array<Record<string, unknown>>;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: 'ap1',
      fecha: oldDate,
      contratista: 'APPA',
      grupo: 'AP',
      nombres: 'Carlos AP',
      celular: '987654321',
      dni: '44556677',
      cargo: 'JEFE DE CUADRILLA',
      unidad: 'UNI-01',
      turno: 'DIA',
      observacion: 'Obs test',
      cuadrilla_id: 'SQ-1',
      admin_edited_fields: ['nombres', 'celular'],
    });
  });

  it('getTurnsRange seamlessly combines archived and active rows across the 7-day boundary', () => {
    const oldDate = getOffsetDateIso(-14);
    const recentDate = getOffsetDateIso(-1);
    const t0 = '2026-12-01T10:00:00.000Z';

    const harness = createGasHarness({
      turnRows: [
        ['old-bt', oldDate, 'ACME', 'RECLAMOS', 'Juan Old', 'u1', '999', 'RECLAMISTA', 'TOMA', '06:00 - 22:00', t0, 'contrata1', 'BT', ''],
        ['old-mt', oldDate, 'REDES MT', 'RECLAMOS', 'Luis Old MT', 'u2', '888', 'RECLAMISTA', 'SUBESTACION MT', '06:00 - 22:00', t0, 'contrata.mt', 'MT', ''],
        ['new-bt', recentDate, 'ACME', 'RECLAMOS', 'Pedro New', 'u3', '777', 'RECLAMISTA', 'TOMA', '06:00 - 22:00', t0, 'contrata1', 'BT', ''],
      ],
    });

    harness.callArchive(7);

    const allInRange = harness.callGet({
      action: 'getTurnsRange',
      fechaInicio: oldDate,
      fechaFin: recentDate,
      contratista: 'ALL',
      rol: 'ADMIN',
      grupo: 'BT',
    });
    expect(allInRange.ok).toBe(true);
    const btRows = allInRange.rows as Array<Record<string, unknown>>;
    expect(btRows.map((r) => r.id)).toEqual(['old-bt', 'new-bt']);
  });

  it('getLastTurn falls back to Turnos_Historico when contrata has no recent rows', () => {
    const oldDate = getOffsetDateIso(-15);
    const today = getOffsetDateIso(0);
    const harness = createGasHarness({
      turnRows: [
        ['old-1', oldDate, 'ACME', 'RECLAMOS', 'Juan Last', 'u1', '999', 'RECLAMISTA', 'TOMA', '06:00 - 22:00', '2026-11-25T10:00:00.000Z', 'contrata1', 'BT', ''],
      ],
    });

    harness.callArchive(7);
    const res = harness.callGet({
      action: 'getLastTurn',
      fecha: today,
      contratista: 'ACME',
    });
    expect(res.ok).toBe(true);
    expect(res.sourceDate).toBe(oldDate);
    const rows = res.rows as Array<Record<string, unknown>>;
    expect(rows).toHaveLength(1);
    expect(rows[0].nombres).toBe('Juan Last');
  });

  it('splits large payloads across multiple payload_json_N columns and reassembles losslessly', () => {
    const oldDate = getOffsetDateIso(-10);
    const t0 = '2026-12-01T10:00:00.000Z';
    const turnRows = Array.from({ length: 6 }, (_, i) => [
      `id-${i + 1}`,
      oldDate,
      'ACME',
      'RECLAMOS',
      `Trabajador Largo Numero ${i + 1} Con Apellidos`,
      `USER${i + 1}`,
      `99900000${i + 1}`,
      'RECLAMISTA',
      'TOMA + CNX AEREA',
      '06:00 - 22:00',
      t0,
      'contrata1',
      'BT',
      '',
    ]);

    const harness = createGasHarness({ turnRows });
    // Force small chunk size (200 chars) to exercise payload_json, payload_json_2, payload_json_3+
    const res = harness.callArchive(7, 200);
    expect(res.ok).toBe(true);

    const archiveSheet = harness.getSheet('Turnos_Historico')!;
    const archiveHeaders = archiveSheet.getDataRange().getValues()[0] as string[];
    expect(archiveHeaders).toContain('payload_json_3');

    const fetched = harness.callGet({
      action: 'getTurn',
      fecha: oldDate,
      contratista: 'ACME',
      rol: 'CONTRATA',
    });
    const rows = fetched.rows as Array<Record<string, unknown>>;
    expect(rows).toHaveLength(6);
    expect(rows.map((r) => r.id)).toEqual(['id-1', 'id-2', 'id-3', 'id-4', 'id-5', 'id-6']);
  });

  it('restoreArchivedDate moves an archived date back to Turnos_Capacidad and removes it from Turnos_Historico', () => {
    const oldDate = getOffsetDateIso(-10);
    const t0 = '2026-12-01T10:00:00.000Z';
    const harness = createGasHarness({
      turnRows: [
        ['r1', oldDate, 'ACME', 'RECLAMOS', 'Juan', 'u1', '999', 'RECLAMISTA', 'TOMA', '06:00 - 22:00', t0, 'contrata1', 'BT', 'nombres'],
      ],
    });

    harness.callArchive(7);
    expect(harness.turnosSheet.getDataRange().getValues()).toHaveLength(1);
    expect(harness.getSheet('Turnos_Historico')!.getDataRange().getValues()).toHaveLength(2);

    const restoreRes = harness.callRestore(oldDate);
    expect(restoreRes.ok).toBe(true);
    expect(restoreRes.restoredGroups).toBe(1);
    expect(restoreRes.restoredRows).toBe(1);

    expect(harness.turnosSheet.getDataRange().getValues()).toHaveLength(2);
    expect(harness.getSheet('Turnos_Historico')!.getDataRange().getValues()).toHaveLength(1);

    const triggerRes = harness.callSetupTrigger();
    expect(triggerRes.ok).toBe(true);
    expect(harness.triggers).toHaveLength(1);
    expect(harness.triggers[0].handler).toBe('archiveOldTurns');
  });
});
