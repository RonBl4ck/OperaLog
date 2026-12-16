import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SupervisorPlannerGrid } from './SupervisorPlannerGrid';
import { buildCustomWeekSegments } from '../../utils/supervisorSchedule';
import {
  COORD_SLOT_1_ID,
  createEmptyDayGuardia,
  makeEntryKey,
  type ShiftCode,
  type SupervisorProfile,
} from '../../types/supervisors';

const PROFILES: SupervisorProfile[] = [
  {
    id: 'sup-jose',
    nombre: 'Jose Rodriguez',
    nombre_completo: 'RODRIGUEZ JOSE',
    codigo_sap: '50001101',
    celular: '949026969',
    grupo: 'BT',
    roles: ['REFERIBLE', 'COORDINADOR'],
    empresas: [],
    orden: 0,
    activo: true,
  },
  {
    id: 'sup-anthony',
    nombre: 'Anthony Arcos',
    nombre_completo: 'ARCOS REYES ANTHONY',
    codigo_sap: '50010078',
    celular: '938181449',
    grupo: 'BT',
    roles: ['INSPECTOR'],
    empresas: ['ALFACO', 'COBRA'],
    orden: 1,
    activo: true,
  },
  {
    id: 'sup-fidel',
    nombre: 'Fidel de la Cruz',
    nombre_completo: 'DE LA CRUZ FIDEL',
    codigo_sap: '50010079',
    celular: '976406119',
    grupo: 'BT',
    roles: ['INSPECTOR'],
    empresas: [],
    orden: 2,
    activo: true,
  },
];

describe('SupervisorPlannerGrid', () => {
  afterEach(() => cleanup());

  it('renders Morning and Afternoon blocks without Panamericana/Colonial and blocks morning when assigned to afternoon', () => {
    const { days, weeks } = buildCustomWeekSegments('2026-11-02', '2026-11-04');
    const onChangeShift = vi.fn();
    const onValidationMessage = vi.fn();

    render(
      <SupervisorPlannerGrid
        grupo="BT"
        days={days}
        weeks={weeks}
        profiles={PROFILES}
        entriesBySupDate={{
          [makeEntryKey('sup-anthony', '2026-11-02')]: { shift: 'PE28' },
        }}
        guardiasByDate={{}}
        availableContratas={['ALFACO', 'COBRA', 'LARI']}
        editable={true}
        onChangeShift={onChangeShift}
        onChangeEntryCompanies={vi.fn()}
        onChangeDayGuardia={vi.fn()}
        onEditProfile={vi.fn()}
        onValidationMessage={onValidationMessage}
      />,
    );

    expect(screen.getByText(/TURNO MAÑANA/i)).toBeTruthy();
    expect(screen.getByText(/TURNO TARDE/i)).toBeTruthy();
    expect(screen.getByText(/Validación de cobertura y descansos/i)).toBeTruthy();
    expect(screen.queryByText(/PANAMERICANA/i)).toBeNull();
    expect(screen.queryByText(/COLONIAL/i)).toBeNull();
    expect(screen.queryByRole('columnheader', { name: /Empresas/i })).toBeNull();

    // Morning cell on 2026-11-02 should be blocked because supervisor is on PE28
    const blockedCell = screen.getByTestId('cell-MORNING-sup-anthony-2026-11-02');
    expect(blockedCell.getAttribute('aria-disabled')).toBe('true');

    fireEvent.mouseDown(blockedCell);
    expect(onChangeShift).not.toHaveBeenCalled();
    expect(onValidationMessage).toHaveBeenCalledTimes(1);

    // Empty morning cell on 2026-11-03 can be painted with PE27
    const openCell = screen.getByTestId('cell-MORNING-sup-anthony-2026-11-03');
    fireEvent.mouseDown(openCell);
    expect(onChangeShift).toHaveBeenCalledWith('sup-anthony', '2026-11-03', 'PE27');
  });

  it('paints multiple contratas per day, toggles/clears them, renders dots, and rejects empty cells', () => {
    const { days, weeks } = buildCustomWeekSegments('2026-11-02', '2026-11-03');
    const onChangeEntryCompanies = vi.fn();
    const onValidationMessage = vi.fn();

    render(
      <SupervisorPlannerGrid
        grupo="BT"
        days={days}
        weeks={weeks}
        profiles={PROFILES}
        entriesBySupDate={{
          [makeEntryKey('sup-anthony', '2026-11-02')]: {
            shift: 'PE27',
            empresas: ['ALFACO'],
          },
        }}
        guardiasByDate={{}}
        availableContratas={['ALFACO', 'COBRA']}
        editable={true}
        onChangeShift={vi.fn()}
        onChangeEntryCompanies={onChangeEntryCompanies}
        onChangeDayGuardia={vi.fn()}
        onEditProfile={vi.fn()}
        onValidationMessage={onValidationMessage}
      />,
    );

    // Existing ALFACO dot is rendered
    const dots = screen.getByTestId('dots-MORNING-sup-anthony-2026-11-02');
    expect(dots.children).toHaveLength(1);

    // Select COBRA brush and add it to 2026-11-02 (already has ALFACO)
    fireEvent.click(screen.getByRole('button', { name: 'COBRA' }));
    fireEvent.mouseDown(screen.getByTestId('cell-MORNING-sup-anthony-2026-11-02'));
    expect(onChangeEntryCompanies).toHaveBeenCalledWith('sup-anthony', '2026-11-02', [
      'ALFACO',
      'COBRA',
    ]);

    // Clicking an empty cell (2026-11-03) with a contrata brush is rejected
    fireEvent.mouseDown(screen.getByTestId('cell-MORNING-sup-anthony-2026-11-03'));
    expect(onValidationMessage).toHaveBeenCalledTimes(1);

    // Select ALFACO brush and click 2026-11-02 -> toggles ALFACO off
    fireEvent.click(screen.getByRole('button', { name: 'ALFACO' }));
    fireEvent.mouseDown(screen.getByTestId('cell-MORNING-sup-anthony-2026-11-02'));
    expect(onChangeEntryCompanies).toHaveBeenCalledWith('sup-anthony', '2026-11-02', []);

    // Select Quitar contratas and click 2026-11-02 -> clears
    fireEvent.click(screen.getByRole('button', { name: /Quitar contratas/i }));
    fireEvent.mouseDown(screen.getByTestId('cell-MORNING-sup-anthony-2026-11-02'));
    expect(onChangeEntryCompanies).toHaveBeenCalledWith('sup-anthony', '2026-11-02', []);
  });

  it('supports Compensatorio brush, inspector dropdown in empty range, and 2 Coordinación rows with contrata dots', () => {
    const { days, weeks } = buildCustomWeekSegments('2026-11-02', '2026-11-03');
    const onChangeShift = vi.fn();
    const onChangeEntryCompanies = vi.fn();
    const onChangeCoordSlot = vi.fn();

    render(
      <SupervisorPlannerGrid
        grupo="BT"
        days={days}
        weeks={weeks}
        profiles={PROFILES}
        entriesBySupDate={{
          [makeEntryKey(COORD_SLOT_1_ID, '2026-11-02')]: {
            shift: 'sup-jose' as ShiftCode,
          },
        }}
        guardiasByDate={{}}
        availableContratas={['ALFACO', 'COBRA']}
        editable={true}
        onChangeShift={onChangeShift}
        onChangeEntryCompanies={onChangeEntryCompanies}
        onChangeCoordSlot={onChangeCoordSlot}
        onChangeDayGuardia={vi.fn()}
        onEditProfile={vi.fn()}
      />,
    );

    // 2 Coordinación rows are rendered
    expect(screen.getByText(/Coordinación 1 \(07:00 - 19:00\)/i)).toBeTruthy();
    expect(screen.getByText(/Coordinación 2 \(07:00 - 19:00\)/i)).toBeTruthy();

    // Editor starts with 0 inspectors when range has no inspector assignments
    expect(screen.queryByTestId('cell-MORNING-sup-anthony-2026-11-02')).toBeNull();
    expect(screen.getByText(/Inspectores \(0 \/ 2\)/i)).toBeTruthy();

    // Open dropdown and select Anthony Arcos
    fireEvent.click(screen.getByRole('button', { name: /Inspectores \(0 \/ 2\)/i }));
    fireEvent.click(screen.getByText('Anthony Arcos'));

    // Paint Compensatorio (C) on Anthony's morning cell
    fireEvent.click(screen.getByRole('button', { name: /Compensatorio \(C\)/i }));
    fireEvent.mouseDown(screen.getByTestId('cell-MORNING-sup-anthony-2026-11-02'));
    expect(onChangeShift).toHaveBeenCalledWith('sup-anthony', '2026-11-02', 'COMP');

    // Paint ALFACO onto Coordinación 1 cell
    fireEvent.click(screen.getByRole('button', { name: 'ALFACO' }));
    fireEvent.mouseDown(screen.getByTestId('cell-COORD-0-2026-11-02'));
    expect(onChangeEntryCompanies).toHaveBeenCalledWith(COORD_SLOT_1_ID, '2026-11-02', ['ALFACO']);
  });

  it('hides unassigned inspectors and shows Referible/Coordinator/Inspector WhatsApp phones in read-only mode', () => {
    const { days, weeks } = buildCustomWeekSegments('2026-11-02', '2026-11-03');
    const onChangeShift = vi.fn();

    const { container } = render(
      <SupervisorPlannerGrid
        grupo="BT"
        days={days}
        weeks={weeks}
        profiles={PROFILES}
        entriesBySupDate={{
          [makeEntryKey('sup-anthony', '2026-11-02')]: { shift: 'PE27' },
          [makeEntryKey(COORD_SLOT_1_ID, '2026-11-02')]: { shift: 'sup-jose' as ShiftCode },
        }}
        guardiasByDate={{
          '2026-11-02': {
            ...createEmptyDayGuardia('2026-11-02', 'BT'),
            referible_ids: ['sup-jose'],
            coordinacion_ids: ['sup-jose'],
          },
        }}
        availableContratas={['ALFACO']}
        editable={false}
        onChangeShift={onChangeShift}
        onChangeEntryCompanies={vi.fn()}
        onChangeDayGuardia={vi.fn()}
        onEditProfile={vi.fn()}
      />,
    );

    expect(screen.queryByText(/Pincel activo:/i)).toBeNull();
    expect(screen.queryByText(/Validación de cobertura y descansos/i)).toBeNull();
    expect(screen.getByText(/Contratas:/i)).toBeTruthy();

    // Referible/Coordinator/Inspector phones and Guardia Contacts directory are rendered with WhatsApp links
    expect(screen.getByText(/Contactos de Guardia \(Referible y Coordinación\)/i)).toBeTruthy();
    expect(screen.getAllByText('949026969').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('938181449')).toBeTruthy();
    expect(container.querySelectorAll('a[href^="tel:"]')).toHaveLength(0);
    expect(container.querySelectorAll('a[href="https://wa.me/51949026969"]').length).toBeGreaterThanOrEqual(2);
    expect(container.querySelectorAll('a[href="https://wa.me/51938181449"]').length).toBeGreaterThanOrEqual(1);

    // Anthony only worked Morning -> shown in Morning, hidden in Afternoon
    expect(screen.getByTestId('cell-MORNING-sup-anthony-2026-11-02')).toBeTruthy();
    expect(screen.queryByTestId('cell-AFTERNOON-sup-anthony-2026-11-02')).toBeNull();

    // Fidel has 0 assignments -> hidden from both blocks
    expect(screen.queryByTestId('cell-MORNING-sup-fidel-2026-11-02')).toBeNull();
    expect(screen.queryByTestId('cell-AFTERNOON-sup-fidel-2026-11-02')).toBeNull();

    fireEvent.mouseDown(screen.getByTestId('cell-MORNING-sup-anthony-2026-11-02'));
    expect(onChangeShift).not.toHaveBeenCalled();
  });
});
