import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AdminTurnsView } from './AdminTurnsView';
import type { OperalogGroup, TurnRow } from '../types/operalog';

const downloadAdminTurnsExcelMock = vi.fn().mockResolvedValue(undefined);
vi.mock('../utils/excelTemplate', () => ({
  downloadAdminTurnsExcel: (...args: unknown[]) => downloadAdminTurnsExcelMock(...args),
}));

const sampleRows: TurnRow[] = [
  {
    id: '1',
    fecha: '2026-11-13',
    contratista: 'ALFA',
    frente: 'DESPACHADORES',
    nombres: 'Carlos Zapata',
    usuario_ssam: 'CZAPATA',
    celular: '999111222',
    actividad: 'DESPACHO',
    skill: 'BT',
    horario: '07:00 - 15:00',
  },
  {
    id: '2',
    fecha: '2026-11-13',
    contratista: 'BETA',
    frente: 'RECLAMOS',
    nombres: 'Ana Alvarez',
    usuario_ssam: 'AALVAREZ',
    celular: '999333444',
    actividad: 'RECLAMISTA',
    skill: 'MT',
    horario: '15:00 - 23:00',
  },
  {
    id: '3',
    fecha: '2026-11-13',
    contratista: 'GAMMA',
    frente: 'TEKO',
    nombres: 'Bruno Mendez',
    usuario_ssam: 'BMENDEZ',
    celular: '999555666',
    actividad: 'TEKO',
    skill: 'GENERAL',
    horario: '07:00 - 15:00',
  },
];

function renderAdminView(selectedContrata = 'ALL') {
  const onSelectedContrataChange = vi.fn();
  render(
    <AdminTurnsView
      fecha="2026-11-13"
      onFechaChange={vi.fn()}
      contratas={['ALFA', 'BETA', 'GAMMA']}
      rows={sampleRows}
      loading={false}
      onRefresh={vi.fn()}
      selectedContrata={selectedContrata}
      onSelectedContrataChange={onSelectedContrataChange}
      onToast={vi.fn()}
    />,
  );
  return { onSelectedContrataChange };
}

describe('AdminTurnsView multi-select filters and table sorting', () => {
  it('filters by multiple contratistas and multiple frentes', () => {
    renderAdminView();

    expect(screen.getByText('Carlos Zapata')).toBeTruthy();
    expect(screen.getByText('Ana Alvarez')).toBeTruthy();
    expect(screen.getByText('Bruno Mendez')).toBeTruthy();

    // Open Contratista multi-select and select ALFA and GAMMA
    fireEvent.click(screen.getByRole('button', { name: 'Filtrar por Contratista' }));
    const contrataListbox = screen.getByRole('listbox', { name: 'Opciones de Contratista' });
    fireEvent.click(within(contrataListbox).getByRole('option', { name: 'ALFA' }));
    fireEvent.click(within(contrataListbox).getByRole('option', { name: 'GAMMA' }));

    expect(screen.getByText('Carlos Zapata')).toBeTruthy();
    expect(screen.queryByText('Ana Alvarez')).toBeNull();
    expect(screen.getByText('Bruno Mendez')).toBeTruthy();

    // Open Frente multi-select and select Despachadores and Reclamos
    fireEvent.click(screen.getByRole('button', { name: 'Filtrar por Frente' }));
    const frenteListbox = screen.getByRole('listbox', { name: 'Opciones de Frente' });
    fireEvent.click(within(frenteListbox).getByRole('option', { name: 'Despachadores' }));
    fireEvent.click(within(frenteListbox).getByRole('option', { name: 'Reclamos' }));

    // Intersection: ALFA/GAMMA + Despachadores/Reclamos => only Carlos Zapata
    expect(screen.getByText('Carlos Zapata')).toBeTruthy();
    expect(screen.queryByText('Ana Alvarez')).toBeNull();
    expect(screen.queryByText('Bruno Mendez')).toBeNull();

    // Reset Frente to all
    fireEvent.click(within(frenteListbox).getByRole('button', { name: 'Todos los frentes' }));
    expect(screen.getByText('Bruno Mendez')).toBeTruthy();
  });

  it('sorts table rows ascending, descending, and back to default on header click', () => {
    renderAdminView();

    const getBodyNames = () => {
      const tbody = screen.getByRole('table').querySelector('tbody')!;
      return Array.from(tbody.querySelectorAll('tr')).map(
        (tr) => tr.querySelectorAll('td')[3].textContent,
      );
    };

    // Initial order
    expect(getBodyNames()).toEqual(['Carlos Zapata', 'Ana Alvarez', 'Bruno Mendez']);

    const nombresBtn = screen.getByRole('button', { name: 'Nombres' });

    // Click 1 -> Ascending
    fireEvent.click(nombresBtn);
    expect(getBodyNames()).toEqual(['Ana Alvarez', 'Bruno Mendez', 'Carlos Zapata']);
    expect(nombresBtn.closest('th')?.getAttribute('aria-sort')).toBe('ascending');

    // Click 2 -> Descending
    fireEvent.click(nombresBtn);
    expect(getBodyNames()).toEqual(['Carlos Zapata', 'Bruno Mendez', 'Ana Alvarez']);
    expect(nombresBtn.closest('th')?.getAttribute('aria-sort')).toBe('descending');

    // Click 3 -> Reset to original order
    fireEvent.click(nombresBtn);
    expect(getBodyNames()).toEqual(['Carlos Zapata', 'Ana Alvarez', 'Bruno Mendez']);
    expect(nombresBtn.closest('th')?.getAttribute('aria-sort')).toBe('none');
  });

  it('displays Grupo column and exports native Excel .xlsx via downloadAdminTurnsExcel', async () => {
    downloadAdminTurnsExcelMock.mockClear();
    const contrataGroupMap = new Map<string, OperalogGroup>([
      ['ALFA', 'BT'],
      ['BETA', 'BT'],
      ['GAMMA', 'MT'],
    ]);

    render(
      <AdminTurnsView
        fecha="2026-11-13"
        onFechaChange={vi.fn()}
        contratas={['ALFA', 'BETA', 'GAMMA']}
        rows={sampleRows}
        loading={false}
        onRefresh={vi.fn()}
        selectedContrata="ALL"
        onSelectedContrataChange={vi.fn()}
        onToast={vi.fn()}
        contrataGroupMap={contrataGroupMap}
        activeGroup="BT"
      />,
    );

    expect(screen.getByRole('button', { name: 'Grupo' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Exportar CSV/i })).toBeNull();

    const exportBtn = screen.getByRole('button', { name: /Exportar Excel/i });
    fireEvent.click(exportBtn);

    await vi.waitFor(() => {
      expect(downloadAdminTurnsExcelMock).toHaveBeenCalledTimes(1);
    });

    const [exportedRows, filename, frontLabelMap, passedMap] =
      downloadAdminTurnsExcelMock.mock.calls[0];
    expect(exportedRows).toHaveLength(3);
    expect(filename).toBe('OperaLog_2026-11-13_BT_ALL.xlsx');
    expect(frontLabelMap).toBeInstanceOf(Map);
    expect(passedMap).toBe(contrataGroupMap);
  });
});

describe('AdminTurnsView inline cell editing and yellow highlight', () => {
  it('allows single-click inline edit on editable cells today and saves on Enter', async () => {
    const onUpdateCell = vi.fn().mockResolvedValue(undefined);
    render(
      <AdminTurnsView
        fecha="2026-11-19"
        onFechaChange={vi.fn()}
        contratas={['ALFA', 'BETA', 'GAMMA']}
        rows={sampleRows}
        loading={false}
        onRefresh={vi.fn()}
        selectedContrata="ALL"
        onSelectedContrataChange={vi.fn()}
        onToast={vi.fn()}
        canEditToday={true}
        onUpdateCell={onUpdateCell}
      />,
    );

    // Contratista and Grupo are NOT editable
    fireEvent.click(screen.getByText('ALFA'));
    expect(screen.queryByRole('textbox', { name: /Editar/i })).toBeNull();

    // Click celular cell of Carlos Zapata -> opens input
    fireEvent.click(screen.getByText('999111222'));
    const input = screen.getByRole('textbox', { name: /Editar Celular/i }) as HTMLInputElement;
    expect(input.value).toBe('999111222');

    // Escape cancels without saving
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByRole('textbox', { name: /Editar Celular/i })).toBeNull();
    expect(onUpdateCell).not.toHaveBeenCalled();

    // Re-open, edit, and press Enter -> calls onUpdateCell
    fireEvent.click(screen.getByText('999111222'));
    const editInput = screen.getByRole('textbox', { name: /Editar Celular/i });
    fireEvent.change(editInput, { target: { value: '999888777' } });
    fireEvent.keyDown(editInput, { key: 'Enter' });

    await vi.waitFor(() => {
      expect(onUpdateCell).toHaveBeenCalledWith(sampleRows[0], { celular: '999888777' });
      expect(screen.queryByRole('textbox', { name: /Editar Celular/i })).toBeNull();
    });
  });

  it('highlights admin-edited cells in yellow ONLY when canEditToday is true', () => {
    const rowsWithEdit: TurnRow[] = [
      {
        ...sampleRows[0],
        updated_by: 'admin.bt',
        admin_edited_fields: ['celular'],
      },
    ];

    const { rerender } = render(
      <AdminTurnsView
        fecha="2026-11-19"
        onFechaChange={vi.fn()}
        contratas={['ALFA']}
        rows={rowsWithEdit}
        loading={false}
        onRefresh={vi.fn()}
        selectedContrata="ALL"
        onSelectedContrataChange={vi.fn()}
        onToast={vi.fn()}
        canEditToday={true}
        onUpdateCell={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    const celularTd = screen.getByText('999111222').closest('td');
    const nombresTd = screen.getByText('Carlos Zapata').closest('td');
    expect(celularTd?.getAttribute('data-admin-edited')).toBe('true');
    expect(nombresTd?.getAttribute('data-admin-edited')).toBeNull();

    // Past date (canEditToday=false) -> no yellow highlight and no inline editor on click
    rerender(
      <AdminTurnsView
        fecha="2026-11-13"
        onFechaChange={vi.fn()}
        contratas={['ALFA']}
        rows={rowsWithEdit}
        loading={false}
        onRefresh={vi.fn()}
        selectedContrata="ALL"
        onSelectedContrataChange={vi.fn()}
        onToast={vi.fn()}
        canEditToday={false}
        onUpdateCell={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    const pastCelularTd = screen.getByText('999111222').closest('td');
    expect(pastCelularTd?.getAttribute('data-admin-edited')).toBeNull();
    fireEvent.click(screen.getByText('999111222'));
    expect(screen.queryByRole('textbox', { name: /Editar Celular/i })).toBeNull();
  });

  it('renders AdminApTurnsTable grouped by cuadrillas when activeGroup is AP and separates BT/AP tabs when activeGroup is ALL', async () => {
    const apRows: TurnRow[] = [
      {
        id: 'ap-1',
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
        id: 'ap-2',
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

    const onUpdateCell = vi.fn().mockResolvedValue(undefined);
    const { rerender } = render(
      <AdminTurnsView
        fecha="2026-12-08"
        onFechaChange={vi.fn()}
        contratas={['APPA']}
        rows={apRows}
        loading={false}
        onRefresh={vi.fn()}
        selectedContrata="ALL"
        onSelectedContrataChange={vi.fn()}
        onToast={vi.fn()}
        activeGroup="AP"
        canEditToday={true}
        onUpdateCell={onUpdateCell}
      />,
    );

    expect(screen.getByText('DNI')).toBeTruthy();
    expect(screen.getByText('Unidad')).toBeTruthy();
    expect(screen.getByText('BUB-795')).toBeTruthy();
    expect(screen.getByText('C1')).toBeTruthy();

    // Inline edit unidad on AP table
    fireEvent.click(screen.getByText('BUB-795'));
    const unidadInput = screen.getByRole('textbox', { name: /Editar Unidad/i });
    fireEvent.change(unidadInput, { target: { value: 'CAI-870' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar Unidad/i }));
    await waitFor(() => {
      expect(onUpdateCell).toHaveBeenCalledWith(apRows[0], { unidad: 'CAI-870' });
      expect(onUpdateCell).toHaveBeenCalledWith(apRows[1], { unidad: 'CAI-870' });
    });

    // Mixed ALL view with both BT and AP rows must show separate schema tabs
    rerender(
      <AdminTurnsView
        fecha="2026-12-08"
        onFechaChange={vi.fn()}
        contratas={['ALFA', 'APPA']}
        rows={[sampleRows[0], ...apRows]}
        loading={false}
        onRefresh={vi.fn()}
        selectedContrata="ALL"
        onSelectedContrataChange={vi.fn()}
        onToast={vi.fn()}
        activeGroup="ALL"
        contrataGroupMap={new Map([['ALFA', 'BT'], ['APPA', 'AP']])}
      />,
    );

    const stdTab = screen.getByRole('tab', { name: /Estándar BT \/ MT \(1\)/i });
    const apTab = screen.getByRole('tab', { name: /Cuadrillas AP \(2\)/i });
    expect(stdTab).toBeTruthy();
    expect(apTab).toBeTruthy();

    // Initially shows BT row, not AP row
    expect(screen.getByText('Carlos Zapata')).toBeTruthy();
    expect(screen.queryByText('CAJAYCUCHO TORRES IVAN')).toBeNull();

    // Switch to AP tab -> shows AP cuadrillas table
    fireEvent.click(apTab);
    expect(screen.getByText('CAJAYCUCHO TORRES IVAN')).toBeTruthy();
    expect(screen.queryByText('Carlos Zapata')).toBeNull();
  });

  it('counts AP rows with DNI (even if nombres is blank) in compliance pills', () => {
    const dniOnlyRow: TurnRow = {
      id: 'ap-dni-1',
      fecha: '2026-12-08',
      contratista: 'APPA',
      grupo: 'AP',
      frente: 'AP_CUADRILLAS',
      dni: '12345678',
      nombres: '',
      cargo: 'OPERARIO',
      usuario_ssam: '',
      celular: '954951033',
      unidad: 'BUB-795',
      actividad: 'LÁMPARAS RECLAMOS',
      skill: '',
      horario: '07:00 - 23:00',
      turno: 'DIA',
      observacion: '',
      cuadrilla_id: 'C1',
    };

    render(
      <AdminTurnsView
        fecha="2026-12-08"
        onFechaChange={vi.fn()}
        contratas={['APPA']}
        rows={[dniOnlyRow]}
        loading={false}
        onRefresh={vi.fn()}
        selectedContrata="ALL"
        onSelectedContrataChange={vi.fn()}
        onToast={vi.fn()}
        activeGroup="AP"
      />,
    );

    expect(screen.getByText('APPA: 1 reg.')).toBeTruthy();
  });

  it('shows DNI column right after Nombres only when ALFACO is present or selected', () => {
    const { rerender } = render(
      <AdminTurnsView
        fecha="2026-11-13"
        onFechaChange={vi.fn()}
        contratas={['ALFA', 'BETA', 'ALFACO']}
        rows={sampleRows}
        loading={false}
        onRefresh={vi.fn()}
        selectedContrata="ALL"
        onSelectedContrataChange={vi.fn()}
        onToast={vi.fn()}
      />,
    );

    expect(screen.queryByRole('button', { name: 'DNI' })).toBeNull();

    const rowsWithAlfaco: TurnRow[] = [
      ...sampleRows,
      {
        id: 'alf-1',
        fecha: '2026-11-13',
        contratista: 'ALFACO',
        frente: 'RECLAMOS',
        nombres: 'Diego Alfaco',
        dni: '01234567',
        usuario_ssam: 'DALFACO',
        celular: '999777666',
        actividad: 'RECLAMISTA',
        skill: 'TOMA',
        horario: '07:00 - 15:00',
      },
    ];

    rerender(
      <AdminTurnsView
        fecha="2026-11-13"
        onFechaChange={vi.fn()}
        contratas={['ALFA', 'BETA', 'ALFACO']}
        rows={rowsWithAlfaco}
        loading={false}
        onRefresh={vi.fn()}
        selectedContrata="ALL"
        onSelectedContrataChange={vi.fn()}
        onToast={vi.fn()}
      />,
    );

    const headers = Array.from(screen.getByRole('table').querySelectorAll('thead th')).map((th) =>
      th.textContent?.trim(),
    );
    const nombresIdx = headers.indexOf('Nombres');
    expect(nombresIdx).toBeGreaterThanOrEqual(0);
    expect(headers[nombresIdx + 1]).toBe('DNI');
    expect(screen.getByText('01234567')).toBeTruthy();
  });
});
