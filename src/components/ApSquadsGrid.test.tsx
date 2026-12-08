import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ApSquadsGrid } from './ApSquadsGrid';
import type { CatalogItem, TurnRow } from '../types/operalog';

const AP_CATALOGS: CatalogItem[] = [
  { tipo: 'CARGO', frente: 'AP_CUADRILLAS', valor: 'JEFE DE CUADRILLA', orden: 1, activo: true, grupo: 'AP' },
  { tipo: 'CARGO', frente: 'AP_CUADRILLAS', valor: 'OPERARIO', orden: 2, activo: true, grupo: 'AP' },
  { tipo: 'CARGO', frente: 'AP_CUADRILLAS', valor: 'CHOFER AYUDANTE', orden: 3, activo: true, grupo: 'AP' },
  { tipo: 'CARGO', frente: 'AP_CUADRILLAS', valor: 'SUPERVISOR', orden: 4, activo: true, grupo: 'AP' },
  { tipo: 'ACTIVIDAD', frente: 'AP_CUADRILLAS', valor: 'LÁMPARAS RECLAMOS', orden: 1, activo: true, grupo: 'AP' },
  { tipo: 'ACTIVIDAD', frente: 'AP_CUADRILLAS', valor: 'POSTES', orden: 2, activo: true, grupo: 'AP' },
  { tipo: 'HORARIO', frente: 'ALL', valor: '07:00 - 23:00', orden: 1, activo: true, grupo: 'ALL' },
  { tipo: 'HORARIO', frente: 'ALL', valor: '19:00 - 03:00', orden: 2, activo: true, grupo: 'AP' },
];

describe('ApSquadsGrid', () => {
  it('creates a new cuadrilla with 1 leader and 2 members sharing cuadrilla_id', () => {
    const onChangeRows = vi.fn();
    render(
      <ApSquadsGrid
        rows={[]}
        fecha="2026-12-08"
        contratista="APPA"
        catalogs={AP_CATALOGS}
        onChangeRows={onChangeRows}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /cuadrilla/i }));
    expect(onChangeRows).toHaveBeenCalledTimes(1);
    const created: TurnRow[] = onChangeRows.mock.calls[0][0];
    expect(created).toHaveLength(3);
    expect(created[0].cargo).toBe('JEFE DE CUADRILLA');
    expect(created[0].cuadrilla_id).toBeTruthy();
    expect(created[1].cuadrilla_id).toBe(created[0].cuadrilla_id);
    expect(created[2].cuadrilla_id).toBe(created[0].cuadrilla_id);
  });

  it('creates an individual row with empty cuadrilla_id', () => {
    const onChangeRows = vi.fn();
    render(
      <ApSquadsGrid
        rows={[]}
        fecha="2026-12-08"
        contratista="APPA"
        catalogs={AP_CATALOGS}
        onChangeRows={onChangeRows}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /individual/i }));
    expect(onChangeRows).toHaveBeenCalledTimes(1);
    const created: TurnRow[] = onChangeRows.mock.calls[0][0];
    expect(created).toHaveLength(1);
    expect(created[0].cuadrilla_id).toBe('');
  });

  it('propagates shared fields (unidad, horario -> turno) from leader to all cuadrilla members', () => {
    const rows: TurnRow[] = [
      {
        id: 'l1',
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
        id: 'm1',
        fecha: '2026-12-08',
        contratista: 'APPA',
        grupo: 'AP',
        frente: 'AP_CUADRILLAS',
        dni: '76030536',
        nombres: 'AGÜERO SANTOS CHRISTIAN',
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
    ];

    const onChangeRows = vi.fn();
    render(
      <ApSquadsGrid
        rows={rows}
        fecha="2026-12-08"
        contratista="APPA"
        catalogs={AP_CATALOGS}
        onChangeRows={onChangeRows}
      />,
    );

    const unidadInput = screen.getByDisplayValue('BUB-795');
    fireEvent.change(unidadInput, { target: { value: 'CAI-870' } });
    const afterUnidad: TurnRow[] = onChangeRows.mock.calls[0][0];
    expect(afterUnidad[0].unidad).toBe('CAI-870');
    expect(afterUnidad[1].unidad).toBe('CAI-870');

    const horarioSelect = screen.getByDisplayValue('07:00 - 23:00');
    fireEvent.change(horarioSelect, { target: { value: '19:00 - 03:00' } });
    const afterHorario: TurnRow[] = onChangeRows.mock.calls[1][0];
    expect(afterHorario[0].horario).toBe('19:00 - 03:00');
    expect(afterHorario[0].turno).toBe('NOCHE');
    expect(afterHorario[1].horario).toBe('19:00 - 03:00');
    expect(afterHorario[1].turno).toBe('NOCHE');
  });
});
