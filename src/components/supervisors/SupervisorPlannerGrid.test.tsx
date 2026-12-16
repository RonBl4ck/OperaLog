import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SupervisorPlannerGrid } from './SupervisorPlannerGrid';
import { buildCustomWeekSegments } from '../../utils/supervisorSchedule';
import { makeEntryKey, type SupervisorProfile } from '../../types/supervisors';

const PROFILES: SupervisorProfile[] = [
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
        onChangeProfileCompanies={vi.fn()}
        onChangeDayGuardia={vi.fn()}
        onEditProfile={vi.fn()}
        onValidationMessage={onValidationMessage}
      />,
    );

    expect(screen.getByText(/TURNO MAÑANA/i)).toBeTruthy();
    expect(screen.getByText(/TURNO TARDE/i)).toBeTruthy();
    expect(screen.queryByText(/PANAMERICANA/i)).toBeNull();
    expect(screen.queryByText(/COLONIAL/i)).toBeNull();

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

  it('hides brush palette and prevents edits when editable is false (VIEW_MONTH mode)', () => {
    const { days, weeks } = buildCustomWeekSegments('2026-11-02', '2026-11-03');
    const onChangeShift = vi.fn();

    render(
      <SupervisorPlannerGrid
        grupo="BT"
        days={days}
        weeks={weeks}
        profiles={PROFILES}
        entriesBySupDate={{}}
        guardiasByDate={{}}
        availableContratas={['ALFACO']}
        editable={false}
        onChangeShift={onChangeShift}
        onChangeProfileCompanies={vi.fn()}
        onChangeDayGuardia={vi.fn()}
        onEditProfile={vi.fn()}
      />,
    );

    expect(screen.queryByText(/Pincel activo:/i)).toBeNull();
    fireEvent.mouseDown(screen.getByTestId('cell-MORNING-sup-anthony-2026-11-02'));
    expect(onChangeShift).not.toHaveBeenCalled();
  });
});
