import { describe, expect, it } from 'vitest';
import {
  AP_FRONT_ID,
  getGroupSchema,
  groupApRowsByCuadrilla,
  inferTurnoFromHorario,
  parseAdminEditedFields,
  type TurnRow,
} from './operalog';

describe('parseAdminEditedFields', () => {
  it('parses comma-separated strings and filters invalid field names', () => {
    expect(parseAdminEditedFields('celular, horario , invalid_col, CELULAR')).toEqual([
      'celular',
      'horario',
    ]);
  });

  it('normalizes array inputs and handles null/undefined/empty values', () => {
    expect(parseAdminEditedFields(['nombres', 'celular', 'nombres'])).toEqual([
      'nombres',
      'celular',
    ]);
    expect(parseAdminEditedFields(null)).toEqual([]);
    expect(parseAdminEditedFields('')).toEqual([]);
  });

  it('recognizes AP editable fields (dni, cargo, unidad, turno, observacion)', () => {
    expect(parseAdminEditedFields('dni,cargo,unidad,turno,observacion')).toEqual([
      'dni',
      'cargo',
      'unidad',
      'turno',
      'observacion',
    ]);
  });
});

describe('AP group schema helpers', () => {
  it('resolves AP schema only for AP group', () => {
    expect(getGroupSchema('AP')).toBe('AP');
    expect(getGroupSchema(' ap ')).toBe('AP');
    expect(getGroupSchema('BT')).toBe('STANDARD');
    expect(getGroupSchema('MT')).toBe('STANDARD');
    expect(getGroupSchema('ALL')).toBe('STANDARD');
    expect(getGroupSchema(undefined)).toBe('STANDARD');
  });

  it('infers DIA or NOCHE from horario start time', () => {
    expect(inferTurnoFromHorario('07:00 - 23:00')).toBe('DIA');
    expect(inferTurnoFromHorario('07:00 - 17:00')).toBe('DIA');
    expect(inferTurnoFromHorario('08:00 - 17:00')).toBe('DIA');
    expect(inferTurnoFromHorario('19:00 - 03:00')).toBe('NOCHE');
    expect(inferTurnoFromHorario('23:00 - 07:00')).toBe('NOCHE');
    expect(inferTurnoFromHorario('02:00 - 10:00')).toBe('NOCHE');
    expect(inferTurnoFromHorario('')).toBe('');
  });

  it('groups AP rows by cuadrilla_id keeping leader first and individual rows standalone', () => {
    const base = {
      fecha: '2026-12-08',
      contratista: 'APPA',
      grupo: 'AP',
      frente: AP_FRONT_ID,
      usuario_ssam: '',
      skill: '',
    };
    const rows: TurnRow[] = [
      {
        ...base,
        id: '1',
        dni: '45471758',
        nombres: 'CAJAYCUCHO TORRES IVAN',
        cargo: 'JEFE DE CUADRILLA',
        celular: '954 951 033',
        unidad: 'BUB-795',
        actividad: 'LÁMPARAS RECLAMOS',
        horario: '07:00 - 23:00',
        turno: 'DIA',
        observacion: '',
        cuadrilla_id: 'C1',
      },
      {
        ...base,
        id: '2',
        dni: '76030536',
        nombres: 'AGÜERO SANTOS CHRISTIAN GIOVANNI',
        cargo: 'OPERARIO',
        celular: '954 951 033',
        unidad: 'BUB-795',
        actividad: 'LÁMPARAS RECLAMOS',
        horario: '07:00 - 23:00',
        turno: 'DIA',
        observacion: '',
        cuadrilla_id: 'C1',
      },
      {
        ...base,
        id: '3',
        dni: '72875875',
        nombres: 'TAPIA ZEVALLOS KEVIN VICTOR',
        cargo: 'CHOFER AYUDANTE',
        celular: '954 951 033',
        unidad: 'BUB-795',
        actividad: 'LÁMPARAS RECLAMOS',
        horario: '07:00 - 23:00',
        turno: 'DIA',
        observacion: '',
        cuadrilla_id: 'C1',
      },
      {
        ...base,
        id: '4',
        dni: '70979925',
        nombres: 'PACHECO ZANABRIA JORGE ENRIQUE',
        cargo: 'SUPERVISOR',
        celular: '980139187',
        unidad: 'BXT757',
        actividad: 'SUPERVISOR CAPA',
        horario: '08:00 - 17:00',
        turno: 'DIA',
        observacion: '',
        cuadrilla_id: '',
      },
    ];

    const groups = groupApRowsByCuadrilla(rows);
    expect(groups).toHaveLength(2);
    expect(groups[0].cuadrillaId).toBe('C1');
    expect(groups[0].leader.id).toBe('1');
    expect(groups[0].members.map((m) => m.id)).toEqual(['2', '3']);
    expect(groups[0].allRows.map((r) => r.id)).toEqual(['1', '2', '3']);

    expect(groups[1].cuadrillaId).toBeNull();
    expect(groups[1].leader.id).toBe('4');
    expect(groups[1].members).toEqual([]);
  });
});
