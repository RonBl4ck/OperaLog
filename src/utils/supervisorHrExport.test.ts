import { describe, expect, it } from 'vitest';
import { buildHrMatrixAoa } from './supervisorHrExport';
import { buildCustomWeekSegments } from './supervisorSchedule';
import type { SupervisorProfile } from '../types/supervisors';

describe('buildHrMatrixAoa', () => {
  it('generates PHTD matrix rows with SAP code, full name, group and shift codes per day', () => {
    const profiles: SupervisorProfile[] = [
      {
        id: 's1',
        nombre: 'Anthony Arcos',
        nombre_completo: 'ARCOS REYES ANTHONY SAUL',
        codigo_sap: '50010078',
        celular: '938181449',
        grupo: 'BT',
        roles: ['INSPECTOR'],
        empresas: ['ALFACO'],
        orden: 1,
        activo: true,
      },
      {
        id: 's2',
        nombre: 'Apoyo Externo',
        nombre_completo: 'EXTERNO APOYO',
        codigo_sap: '',
        celular: '999999999',
        grupo: 'BT',
        roles: ['INSPECTOR'],
        empresas: ['LARI'],
        orden: 2,
        activo: true,
      },
    ];
    const { days } = buildCustomWeekSegments('2026-11-02', '2026-11-04');
    const aoa = buildHrMatrixAoa(
      profiles,
      {
        's1__2026-11-02': { shift: 'PE27' },
        's1__2026-11-03': { shift: 'PE28' },
        's1__2026-11-04': { shift: 'FDSO' },
      },
      days,
    );
    expect(aoa).toHaveLength(2);
    expect(aoa[0]).toEqual([
      'CODIGO_EMPLEADO',
      'APELLIDOS_Y_NOMBRES',
      'GRUPO',
      '2026-11-02 (LU)',
      '2026-11-03 (MA)',
      '2026-11-04 (MI)',
    ]);
    expect(aoa[1]).toEqual([
      '50010078',
      'ARCOS REYES ANTHONY SAUL',
      'BT',
      'PE27',
      'PE28',
      'FDSO',
    ]);
  });

  it('includes profiles without SAP code when includeWithoutSapCode is true', () => {
    const profiles: SupervisorProfile[] = [
      {
        id: 's2',
        nombre: 'Fidel de la Cruz',
        nombre_completo: 'DE LA CRUZ FIDEL',
        codigo_sap: '',
        celular: '976406119',
        grupo: 'BT',
        roles: ['INSPECTOR'],
        empresas: ['LARI', 'PA'],
        orden: 1,
        activo: true,
      },
    ];
    const { days } = buildCustomWeekSegments('2026-11-02', '2026-11-02');
    const aoa = buildHrMatrixAoa(
      profiles,
      { 's2__2026-11-02': { shift: 'VAC' } },
      days,
      { includeWithoutSapCode: true },
    );
    expect(aoa).toHaveLength(2);
    expect(aoa[1]).toEqual(['', 'DE LA CRUZ FIDEL', 'BT', 'VAC']);
  });
});
