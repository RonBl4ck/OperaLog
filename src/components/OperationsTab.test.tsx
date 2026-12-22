import { StrictMode } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OperationsTab, clearOperationsCache } from './OperationsTab';
import * as gasClient from '../services/gasClient';
import { buildGeneralExcelTemplateWorkbook } from '../utils/excelTemplate';
import type { CatalogItem, TurnRow, UserSession } from '../types/operalog';

const cobraUser: UserSession = {
  usuario: 'cobra.user',
  rol: 'CONTRATA',
  contratista: 'COBRA',
  nombre_mostrar: 'COBRA Operador',
};

const todayIso = gasClient.getTodayIsoDate();

function getPastIsoDate(daysAgo = 1): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

const sampleRow: TurnRow = {
  id: 'row-1',
  fecha: todayIso,
  contratista: 'COBRA',
  frente: 'COORDINADORES',
  nombres: 'Juan Perez',
  usuario_ssam: 'JPEREZ',
  celular: '999888777',
  actividad: 'COORDINACION',
  skill: 'GENERAL',
  horario: '07:00 - 15:00',
};

describe('OperationsTab cache persistence across tab switches', () => {
  beforeEach(() => {
    clearOperationsCache();
    vi.restoreAllMocks();
  });

  it('preserves loaded rows after unmount and remount under StrictMode', async () => {
    const getTurnSpy = vi.spyOn(gasClient, 'getTurn').mockResolvedValue([sampleRow]);
    const onToast = vi.fn();
    const onRowsChange = vi.fn();

    const { unmount } = render(
      <StrictMode>
        <OperationsTab
          user={cobraUser}
          catalogs={[]}
          initialFecha={todayIso}
          onToast={onToast}
          onRowsChange={onRowsChange}
        />
      </StrictMode>,
    );

    await waitFor(() => {
      expect(screen.getByDisplayValue('Juan Perez')).toBeTruthy();
    });

    // Simulate switching to Gráficos (unmounting OperationsTab)
    unmount();

    // Simulate switching back to Registro Operativo (remounting OperationsTab)
    render(
      <StrictMode>
        <OperationsTab
          user={cobraUser}
          catalogs={[]}
          initialFecha={todayIso}
          onToast={onToast}
          onRowsChange={onRowsChange}
        />
      </StrictMode>,
    );

    await waitFor(() => {
      expect(screen.getByDisplayValue('Juan Perez')).toBeTruthy();
    });

    // Should serve from cache on remount without refetching
    expect(getTurnSpy).toHaveBeenCalledTimes(2); // StrictMode runs initial mount effect twice before cache populates
  });

  it('shows Plantilla and Cargar Excel buttons only for Despachadores, Reclamos, Teko, and Reparaciones', async () => {
    vi.spyOn(gasClient, 'getTurn').mockResolvedValue([]);

    render(
      <OperationsTab
        user={cobraUser}
        catalogs={[]}
        initialFecha={todayIso}
        onToast={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /Plantilla/i })).toHaveLength(5);
      expect(screen.getAllByRole('button', { name: /Cargar Excel/i })).toHaveLength(5);
    });

    for (const label of ['Despachadores', 'Reclamos', 'Teko', 'Reparaciones']) {
      expect(
        screen.getByTitle(`Descargar plantilla Excel para ${label}`),
      ).toBeTruthy();
      expect(
        screen.getByTitle(`Cargar Excel para llenar ${label}`),
      ).toBeTruthy();
    }

    for (const label of ['Coordinadores', 'Supervisores CAPA', 'Localizadores']) {
      expect(
        screen.queryByTitle(`Descargar plantilla Excel para ${label}`),
      ).toBeNull();
      expect(
        screen.queryByTitle(`Cargar Excel para llenar ${label}`),
      ).toBeNull();
    }
  });

  it('replaces only non-empty sheets when uploading the general Excel template', async () => {
    const existingDespachador: TurnRow = {
      ...sampleRow,
      id: 'desp-1',
      frente: 'DESPACHADORES',
      nombres: 'Maria Existing',
      actividad: 'DESPACHO',
    };
    const existingReclamo: TurnRow = {
      ...sampleRow,
      id: 'rec-1',
      frente: 'RECLAMOS',
      nombres: 'Old Reclamo',
      actividad: 'RECLAMISTA',
    };

    vi.spyOn(gasClient, 'getTurn').mockResolvedValue([
      existingDespachador,
      existingReclamo,
    ]);
    const onToast = vi.fn();

    render(
      <OperationsTab
        user={cobraUser}
        catalogs={[]}
        initialFecha={todayIso}
        onToast={onToast}
      />,
    );

    await waitFor(() => {
      expect(screen.getByDisplayValue('Maria Existing')).toBeTruthy();
      expect(screen.getByDisplayValue('Old Reclamo')).toBeTruthy();
    });

    const wb = buildGeneralExcelTemplateWorkbook([]);
    wb.getWorksheet('Reclamos')!.addRow([
      'Nuevo Reclamista',
      'NREC',
      '999000111',
      '',
      '07:00 - 15:00',
    ]);
    const buffer = (await wb.xlsx.writeBuffer()) as ArrayBuffer;
    const file = new File([buffer], 'Plantilla_OperaLog.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    Object.defineProperty(file, 'arrayBuffer', {
      value: async () => buffer,
    });

    const input = screen.getByLabelText('Cargar plantilla Excel general');
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() => {
      expect(screen.getByDisplayValue('Nuevo Reclamista')).toBeTruthy();
    });

    // Reclamos was replaced, while Despachadores (empty sheet) was preserved
    expect(screen.queryByDisplayValue('Old Reclamo')).toBeNull();
    expect(screen.getByDisplayValue('Maria Existing')).toBeTruthy();
  });

  it('locks editing, importing, cloning, and saving for previous days', async () => {
    const yesterdayIso = getPastIsoDate(1);
    const pastRow: TurnRow = {
      ...sampleRow,
      fecha: yesterdayIso,
    };
    vi.spyOn(gasClient, 'getTurn').mockResolvedValue([pastRow]);

    render(
      <OperationsTab
        user={cobraUser}
        catalogs={[]}
        initialFecha={yesterdayIso}
        onToast={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByDisplayValue('Juan Perez')).toBeTruthy();
    });

    expect(screen.getByRole('status').textContent).toContain('Registro bloqueado (solo lectura)');

    const nombreInput = screen.getByDisplayValue('Juan Perez') as HTMLInputElement;
    expect(nombreInput.disabled).toBe(true);

    const deleteBtn = screen.getByLabelText('Eliminar fila 1 de Coordinadores') as HTMLButtonElement;
    expect(deleteBtn.disabled).toBe(true);

    const saveBtn = screen.getByRole('button', { name: /Guardar Turno/i }) as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(true);

    const cloneBtn = screen.getByRole('button', { name: /Clonar último turno/i }) as HTMLButtonElement;
    expect(cloneBtn.disabled).toBe(true);

    for (const btn of screen.getAllByRole('button', { name: /Cargar Excel/i })) {
      expect((btn as HTMLButtonElement).disabled).toBe(true);
    }

    for (const btn of screen.getAllByRole('button', { name: /^Fila$/i })) {
      expect((btn as HTMLButtonElement).disabled).toBe(true);
    }
  });

  it('rejects saveTurn in gasClient when fecha is in the past', async () => {
    const yesterdayIso = getPastIsoDate(1);
    await expect(
      gasClient.saveTurn({
        fecha: yesterdayIso,
        contratista: 'COBRA',
        rows: [{ ...sampleRow, fecha: yesterdayIso }],
        usuario: 'cobra.user',
      }),
    ).rejects.toThrow(/días anteriores/i);
  });

  it('allows saving a SSAM-enabled front row without usuario_ssam', async () => {
    const reclamoWithoutSsam: TurnRow = {
      ...sampleRow,
      id: 'rec-no-ssam',
      frente: 'RECLAMOS',
      nombres: 'Ana Sin Ssam',
      usuario_ssam: '',
      actividad: 'RECLAMISTA',
    };
    vi.spyOn(gasClient, 'getTurn').mockResolvedValue([reclamoWithoutSsam]);
    const saveTurnSpy = vi
      .spyOn(gasClient, 'saveTurn')
      .mockResolvedValue({ ok: true, savedCount: 1 });
    const onToast = vi.fn();

    render(
      <OperationsTab
        user={cobraUser}
        catalogs={[]}
        initialFecha={todayIso}
        onToast={onToast}
      />,
    );

    await waitFor(() => {
      expect(screen.getByDisplayValue('Ana Sin Ssam')).toBeTruthy();
    });

    const ssamInput = screen.getByPlaceholderText('Usuario SSAM') as HTMLInputElement;
    expect(ssamInput.getAttribute('aria-invalid')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Guardar Turno/i }));

    await waitFor(() => {
      expect(saveTurnSpy).toHaveBeenCalledTimes(1);
    });
    expect(onToast).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'success' }),
    );
  });

  it('filters active fronts and dropdown options by user grupo for MT users', async () => {
    const mtUser: UserSession = {
      usuario: 'mt.user',
      rol: 'CONTRATA',
      contratista: 'MT_CONTRATA',
      nombre_mostrar: 'MT Operador',
      grupo: 'MT',
    };

    const groupedCatalogs: CatalogItem[] = [
      { tipo: 'HORARIO', frente: 'ALL', valor: '07:00 - 15:00', orden: 1, activo: true, grupo: 'ALL' },
      { tipo: 'SKILL', frente: 'RECLAMOS', valor: 'SUBESTACION MT', orden: 1, activo: true, grupo: 'MT' },
      { tipo: 'SKILL', frente: 'RECLAMOS', valor: 'TOMA BT', orden: 1, activo: true, grupo: 'BT' },
      { tipo: 'FRENTE', frente: 'ALL', valor: 'COORDINADORES', orden: 1, activo: false, grupo: 'MT' },
      { tipo: 'FRENTE', frente: 'ALL', valor: 'SUPERVISORES CAPA', orden: 2, activo: false, grupo: 'MT' },
      { tipo: 'FRENTE', frente: 'ALL', valor: 'LOCALIZADORES', orden: 3, activo: false, grupo: 'MT' },
      { tipo: 'FRENTE', frente: 'ALL', valor: 'DESPACHADORES', orden: 4, activo: false, grupo: 'MT' },
      { tipo: 'FRENTE', frente: 'ALL', valor: 'RECLAMOS', orden: 5, activo: true, grupo: 'MT' },
      { tipo: 'FRENTE', frente: 'ALL', valor: 'TEKO', orden: 6, activo: false, grupo: 'MT' },
      { tipo: 'FRENTE', frente: 'ALL', valor: 'REPARACIONES', orden: 7, activo: true, grupo: 'MT' },
    ];

    const mtRow: TurnRow = {
      ...sampleRow,
      id: 'mt-rec-1',
      contratista: 'MT_CONTRATA',
      frente: 'RECLAMOS',
      nombres: 'Carlos MT',
      actividad: 'RECLAMISTA',
      skill: 'SUBESTACION MT',
      horario: '07:00 - 15:00',
    };

    vi.spyOn(gasClient, 'getTurn').mockResolvedValue([mtRow]);
    const saveTurnSpy = vi
      .spyOn(gasClient, 'saveTurn')
      .mockResolvedValue({ ok: true, savedCount: 1 });

    render(
      <OperationsTab
        user={mtUser}
        catalogs={groupedCatalogs}
        initialFecha={todayIso}
        onToast={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByDisplayValue('Carlos MT')).toBeTruthy();
    });

    // Only active MT fronts (Reclamos and Reparaciones) should render
    expect(screen.getByText('Reclamos')).toBeTruthy();
    expect(screen.getByText('Reparaciones')).toBeTruthy();
    expect(screen.queryByText('Coordinadores')).toBeNull();
    expect(screen.queryByText('Teko')).toBeNull();
    expect(screen.queryByText('Despachadores')).toBeNull();

    // Skill dropdown should contain MT skill and exclude BT skill
    expect(screen.getByRole('option', { name: 'SUBESTACION MT' })).toBeTruthy();
    expect(screen.queryByRole('option', { name: 'TOMA BT' })).toBeNull();

    // Saving should include grupo: 'MT'
    fireEvent.click(screen.getByRole('button', { name: /Guardar Turno/i }));
    await waitFor(() => {
      expect(saveTurnSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          contratista: 'MT_CONTRATA',
          grupo: 'MT',
        }),
      );
    });
  });

  it('renders ApSquadsGrid instead of BT fronts for AP group contractors (e.g. APPA)', async () => {
    const apUser: UserSession = {
      usuario: 'contrata.appa',
      rol: 'CONTRATA',
      contratista: 'APPA',
      nombre_mostrar: 'Contrata APPA',
      grupo: 'AP',
    };

    const apCatalogs: CatalogItem[] = [
      { tipo: 'HORARIO', frente: 'ALL', valor: '07:00 - 23:00', orden: 1, activo: true, grupo: 'ALL' },
      { tipo: 'CARGO', frente: 'AP_CUADRILLAS', valor: 'JEFE DE CUADRILLA', orden: 1, activo: true, grupo: 'AP' },
      { tipo: 'ACTIVIDAD', frente: 'AP_CUADRILLAS', valor: 'LÁMPARAS RECLAMOS', orden: 1, activo: true, grupo: 'AP' },
    ];

    const apRow: TurnRow = {
      ...sampleRow,
      id: 'ap-1',
      contratista: 'APPA',
      grupo: 'AP',
      frente: 'AP_CUADRILLAS',
      dni: '45471758',
      nombres: 'CAJAYCUCHO TORRES IVAN',
      cargo: 'JEFE DE CUADRILLA',
      celular: '954 951 033',
      unidad: 'BUB-795',
      actividad: 'LÁMPARAS RECLAMOS',
      horario: '07:00 - 23:00',
      turno: 'DIA',
      cuadrilla_id: 'C1',
    };

    vi.spyOn(gasClient, 'getTurn').mockResolvedValue([apRow]);
    const saveTurnSpy = vi
      .spyOn(gasClient, 'saveTurn')
      .mockResolvedValue({ ok: true, savedCount: 1 });

    render(
      <OperationsTab
        user={apUser}
        catalogs={apCatalogs}
        initialFecha={todayIso}
        onToast={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByDisplayValue('CAJAYCUCHO TORRES IVAN')).toBeTruthy();
    });

    expect(screen.getByText('Personal y Cuadrillas AP')).toBeTruthy();
    expect(screen.queryByText('Reclamos')).toBeNull();
    expect(screen.queryByText('Teko')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Guardar Turno/i }));
    await waitFor(() => {
      expect(saveTurnSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          contratista: 'APPA',
          grupo: 'AP',
        }),
      );
    });
  });

  it('tracks dirty fronts and sends only modifiedFronts and expectedFrontVersions on save, hydrating merged rows from server', async () => {
    const coordRow: TurnRow = {
      ...sampleRow,
      id: 'coord-1',
      frente: 'COORDINADORES',
      nombres: 'Juan Coord',
      updated_at: '2026-04-16T08:00:00.000Z',
    };
    const tekoRow: TurnRow = {
      ...sampleRow,
      id: 'teko-1',
      frente: 'TEKO',
      nombres: 'Luis Teko',
      actividad: 'TEKO',
      skill: 'CNX AEREA + RED AEREA',
      horario: '07:00 - 15:00',
      updated_at: '2026-04-16T09:00:00.000Z',
    };
    const mergedCoordFromServer: TurnRow = {
      ...coordRow,
      nombres: 'Juan Actualizado En Servidor',
      updated_at: '2026-04-16T09:30:00.000Z',
    };
    const savedTekoFromServer: TurnRow = {
      ...tekoRow,
      nombres: 'Luis Teko Editado',
      updated_at: '2026-04-16T10:00:00.000Z',
    };

    vi.spyOn(gasClient, 'getTurn').mockResolvedValue([coordRow, tekoRow]);
    const saveTurnSpy = vi.spyOn(gasClient, 'saveTurn').mockResolvedValue({
      ok: true,
      savedCount: 1,
      rows: [mergedCoordFromServer, savedTekoFromServer],
      updatedAt: '2026-04-16T10:00:00.000Z',
    });

    render(
      <OperationsTab
        user={cobraUser}
        catalogs={[]}
        initialFecha={todayIso}
        onToast={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByDisplayValue('Luis Teko')).toBeTruthy();
    });

    expect(screen.queryByText('Sin guardar')).toBeNull();

    const tekoInput = screen.getByDisplayValue('Luis Teko');
    fireEvent.change(tekoInput, { target: { value: 'Luis Teko Editado' } });

    expect(screen.getByText('Sin guardar')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toMatch(/Cambios sin guardar en:.*Teko/i);

    fireEvent.click(screen.getByRole('button', { name: /Guardar Turno/i }));

    await waitFor(() => {
      expect(saveTurnSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          fecha: todayIso,
          contratista: 'COBRA',
          modifiedFronts: ['TEKO'],
          expectedFrontVersions: { TEKO: '2026-04-16T09:00:00.000Z' },
          rows: [
            expect.objectContaining({
              id: 'teko-1',
              frente: 'TEKO',
              nombres: 'Luis Teko Editado',
            }),
          ],
        }),
      );
    });

    await waitFor(() => {
      expect(screen.getByDisplayValue('Juan Actualizado En Servidor')).toBeTruthy();
    });
    expect(screen.queryByText('Sin guardar')).toBeNull();
  });

  it('shows persistent alert banner when saveTurn fails or Horario is missing and allows dismissing it', async () => {
    const rowMissingHorario: TurnRow = {
      ...sampleRow,
      id: 'row-no-horario',
      nombres: 'Tecnico Sin Horario',
      horario: '',
    };
    const horarioCatalog: CatalogItem[] = [
      { tipo: 'HORARIO', frente: 'ALL', valor: '07:00 - 15:00', orden: 1, activo: true, grupo: 'ALL' },
    ];

    vi.spyOn(gasClient, 'getTurn').mockResolvedValue([rowMissingHorario]);
    const saveTurnSpy = vi
      .spyOn(gasClient, 'saveTurn')
      .mockRejectedValue(new Error('Fallo de red GAS'));
    const onToast = vi.fn();

    render(
      <OperationsTab
        user={cobraUser}
        catalogs={horarioCatalog}
        initialFecha={todayIso}
        onToast={onToast}
      />,
    );

    await waitFor(() => {
      expect(screen.getByDisplayValue('Tecnico Sin Horario')).toBeTruthy();
    });

    // 1. Missing Horario validation error
    fireEvent.click(screen.getByRole('button', { name: /Guardar Turno/i }));

    const validationAlert = await screen.findByRole('alert');
    expect(validationAlert.textContent).toContain('Horario');
    expect(validationAlert.textContent).toContain('Tecnico Sin Horario');
    expect(saveTurnSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByLabelText('Cerrar alerta de error'));
    expect(screen.queryByRole('alert')).toBeNull();

    // 2. Non-conflict saveTurn error
    const rowEl = document.querySelector('tr[data-row-id="row-no-horario"]');
    expect(rowEl).not.toBeNull();
    const horarioSelect = rowEl!.querySelector('select[aria-invalid="true"]') as HTMLSelectElement;
    fireEvent.change(horarioSelect, { target: { value: '07:00 - 15:00' } });

    fireEvent.click(screen.getByRole('button', { name: /Guardar Turno/i }));

    const networkAlert = await screen.findByRole('alert');
    expect(networkAlert.textContent).toContain('Fallo de red GAS');

    fireEvent.click(screen.getByLabelText('Cerrar alerta de error'));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows conflict banner on SaveTurnConflictError with reload-from-server and force-overwrite actions', async () => {
    const tekoRow: TurnRow = {
      ...sampleRow,
      id: 'teko-1',
      frente: 'TEKO',
      nombres: 'Luis Teko',
      actividad: 'TEKO',
      horario: '07:00 - 15:00',
      updated_at: '2026-04-16T09:00:00.000Z',
    };
    const serverTekoRow: TurnRow = {
      ...tekoRow,
      nombres: 'Teko Del Servidor',
      updated_at: '2026-04-16T09:30:00.000Z',
    };
    const forcedTekoRow: TurnRow = {
      ...tekoRow,
      nombres: 'Luis Teko Local',
      updated_at: '2026-04-16T09:35:00.000Z',
    };

    vi.spyOn(gasClient, 'getTurn').mockResolvedValue([tekoRow]);
    const saveTurnSpy = vi
      .spyOn(gasClient, 'saveTurn')
      .mockRejectedValueOnce(
        new gasClient.SaveTurnConflictError(
          'Otro usuario modificó TEKO después de tu última carga.',
          ['TEKO'],
          [serverTekoRow],
        ),
      )
      .mockResolvedValueOnce({
        ok: true,
        savedCount: 1,
        rows: [forcedTekoRow],
        updatedAt: '2026-04-16T09:35:00.000Z',
      })
      .mockRejectedValueOnce(
        new gasClient.SaveTurnConflictError(
          'Otro usuario modificó TEKO después de tu última carga.',
          ['TEKO'],
          [serverTekoRow],
        ),
      );

    render(
      <OperationsTab
        user={cobraUser}
        catalogs={[]}
        initialFecha={todayIso}
        onToast={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByDisplayValue('Luis Teko')).toBeTruthy();
    });

    fireEvent.change(screen.getByDisplayValue('Luis Teko'), {
      target: { value: 'Luis Teko Local' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Guardar Turno/i }));

    const conflictAlert = await screen.findByRole('alert');
    expect(conflictAlert.textContent).toContain('Teko');
    expect(screen.getByRole('button', { name: /Cargar cambios del servidor/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Forzar mi guardado/i })).toBeTruthy();

    // Test "Forzar mi guardado"
    fireEvent.click(screen.getByRole('button', { name: /Forzar mi guardado/i }));

    await waitFor(() => {
      expect(saveTurnSpy).toHaveBeenCalledTimes(2);
    });
    expect(saveTurnSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        forceOverwrite: true,
        modifiedFronts: ['TEKO'],
      }),
    );
    await waitFor(() => {
      expect(screen.queryByRole('alert')).toBeNull();
    });

    // Trigger conflict again and test "Cargar cambios del servidor"
    fireEvent.change(screen.getByDisplayValue('Luis Teko Local'), {
      target: { value: 'Luis Teko Otro Intento' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Guardar Turno/i }));

    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: /Cargar cambios del servidor/i }));

    await waitFor(() => {
      expect(screen.getByDisplayValue('Teko Del Servidor')).toBeTruthy();
    });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText('Sin guardar')).toBeNull();
  });

  it('registers beforeunload guard only when there are unsaved changes', async () => {
    vi.spyOn(gasClient, 'getTurn').mockResolvedValue([sampleRow]);
    vi.spyOn(gasClient, 'saveTurn').mockResolvedValue({
      ok: true,
      savedCount: 1,
      rows: [{ ...sampleRow, nombres: 'Juan Modificado' }],
    });

    render(
      <OperationsTab
        user={cobraUser}
        catalogs={[]}
        initialFecha={todayIso}
        onToast={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByDisplayValue('Juan Perez')).toBeTruthy();
    });

    const cleanEvent = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(cleanEvent);
    expect(cleanEvent.defaultPrevented).toBe(false);

    fireEvent.change(screen.getByDisplayValue('Juan Perez'), {
      target: { value: 'Juan Modificado' },
    });

    const dirtyEvent = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(dirtyEvent);
    expect(dirtyEvent.defaultPrevented).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: /Guardar Turno/i }));

    await waitFor(() => {
      const afterSaveEvent = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(afterSaveEvent);
      expect(afterSaveEvent.defaultPrevented).toBe(false);
    });
  });

  it('requires DNI (8-12 chars) for ALFACO on the 6 fronts, excludes Supervisores CAPA, and blocks saving until valid', async () => {
    const alfacoUser: UserSession = {
      usuario: 'alfaco.user',
      rol: 'CONTRATA',
      contratista: 'ALFACO',
      nombre_mostrar: 'ALFACO Operador',
      grupo: 'BT',
    };
    const initialRows: TurnRow[] = [
      {
        id: 'alf-coord-1',
        fecha: todayIso,
        contratista: 'ALFACO',
        frente: 'COORDINADORES',
        nombres: 'Ana Coord',
        dni: '',
        usuario_ssam: '',
        celular: '999000111',
        actividad: '',
        skill: '',
        horario: '07:00 - 15:00',
      },
      {
        id: 'alf-capa-1',
        fecha: todayIso,
        contratista: 'ALFACO',
        frente: 'SUPERVISORES CAPA',
        nombres: 'Luis Capa',
        usuario_ssam: '',
        celular: '999000222',
        actividad: '',
        skill: '',
        horario: '07:00 - 15:00',
      },
    ];

    vi.spyOn(gasClient, 'getTurn').mockResolvedValue(initialRows);
    const saveTurnSpy = vi.spyOn(gasClient, 'saveTurn').mockResolvedValue({
      ok: true,
      savedCount: 2,
      rows: initialRows.map((r) =>
        r.id === 'alf-coord-1' ? { ...r, dni: '12345678' } : r,
      ),
    });
    const onToast = vi.fn();

    render(
      <OperationsTab
        user={alfacoUser}
        catalogs={[]}
        initialFecha={todayIso}
        onToast={onToast}
      />,
    );

    await waitFor(() => {
      expect(screen.getByDisplayValue('Ana Coord')).toBeTruthy();
    });

    // DNI input shown for Coordinadores, NOT for Supervisores CAPA
    const dniInput = screen.getByLabelText('DNI fila 1 de Coordinadores') as HTMLInputElement;
    expect(dniInput).toBeTruthy();
    expect(screen.queryByLabelText('DNI fila 1 de Supervisores CAPA')).toBeNull();

    // 1. Empty DNI blocks save
    fireEvent.click(screen.getByRole('button', { name: /Guardar Turno/i }));
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('Falta ingresar DNI en Coordinadores');
    });
    expect(saveTurnSpy).not.toHaveBeenCalled();

    // 2. Short DNI (< 8 chars) blocks save
    fireEvent.change(dniInput, { target: { value: '1234567' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar Turno/i }));
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('debe tener entre 8 y 12 caracteres');
    });
    expect(saveTurnSpy).not.toHaveBeenCalled();

    // 3. Valid DNI (8 chars) allows save
    fireEvent.change(dniInput, { target: { value: '12345678' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar Turno/i }));
    await waitFor(() => {
      expect(saveTurnSpy).toHaveBeenCalledTimes(1);
    });
  });

  it('auto-populates read-only Usuario SSAM from staff directory for ALFACO across fronts and shows "No encontrado en SAP" when missing', async () => {
    const alfacoUser: UserSession = {
      usuario: 'alfaco.user',
      rol: 'CONTRATA',
      contratista: 'ALFACO',
      nombre_mostrar: 'ALFACO Operador',
      grupo: 'BT',
    };
    const initialRows: TurnRow[] = [
      {
        id: 'alf-rec-1',
        fecha: todayIso,
        contratista: 'ALFACO',
        frente: 'RECLAMOS',
        nombres: 'Raul Manzaneda',
        dni: '40610898',
        usuario_ssam: '',
        celular: '907797686',
        actividad: 'RECLAMISTA',
        skill: 'TOMA',
        horario: '07:00 - 15:00',
      },
      {
        id: 'alf-coord-2',
        fecha: todayIso,
        contratista: 'ALFACO',
        frente: 'COORDINADORES',
        nombres: 'Edgar Vasquez',
        dni: '',
        usuario_ssam: '',
        celular: '907886594',
        actividad: '',
        skill: '',
        horario: '07:00 - 15:00',
      },
    ];

    vi.spyOn(gasClient, 'getTurn').mockResolvedValue(initialRows);
    vi.spyOn(gasClient, 'getStaffDirectory').mockResolvedValue({
      '40610898': 'C406108982',
      '43978981': 'C439789812',
    });
    const saveTurnSpy = vi.spyOn(gasClient, 'saveTurn').mockResolvedValue({
      ok: true,
      savedCount: 2,
      rows: initialRows,
    });

    render(
      <OperationsTab
        user={alfacoUser}
        catalogs={[]}
        initialFecha={todayIso}
        onToast={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('auto-ssam-value').textContent).toBe('C406108982');
    });

    // Editable SSAM input must NOT exist for ALFACO
    expect(screen.queryByPlaceholderText('Usuario SSAM')).toBeNull();

    // Unknown DNI shows "No encontrado en SAP" and still allows saving
    const recDniInput = screen.getByLabelText('DNI fila 1 de Reclamos');
    fireEvent.change(recDniInput, { target: { value: '99998888' } });
    await waitFor(() => {
      expect(screen.getByText('No encontrado en SAP')).toBeTruthy();
    });

    // Match on Coordinadores populates usuario_ssam even without visible SSAM column
    const coordDniInput = screen.getByLabelText('DNI fila 1 de Coordinadores');
    fireEvent.change(coordDniInput, { target: { value: '43978981' } });

    fireEvent.click(screen.getByRole('button', { name: /Guardar Turno/i }));
    await waitFor(() => {
      expect(saveTurnSpy).toHaveBeenCalledTimes(1);
    });
    const sentRows = saveTurnSpy.mock.calls[0][0].rows;
    expect(sentRows.find((r) => r.id === 'alf-rec-1')?.usuario_ssam).toBe('');
    expect(sentRows.find((r) => r.id === 'alf-coord-2')?.usuario_ssam).toBe('C439789812');
  });
});
