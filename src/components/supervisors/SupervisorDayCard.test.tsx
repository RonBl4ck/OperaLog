import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SupervisorDayCard } from './SupervisorDayCard';
import {
  COORD_SLOT_1_ID,
  COORD_SLOT_2_ID,
  createEmptyDayGuardia,
  makeEntryKey,
  type ShiftCode,
  type SupervisorProfile,
} from '../../types/supervisors';

const PROFILES: SupervisorProfile[] = [
  {
    id: 'p-jose',
    nombre: 'Jose Rodriguez',
    nombre_completo: 'RODRIGUEZ JOSE',
    codigo_sap: '50001101',
    celular: '949026969',
    grupo: 'BT',
    roles: ['REFERIBLE', 'COORDINADOR'],
    empresas: [],
    orden: 1,
    activo: true,
  },
  {
    id: 'p-anthony',
    nombre: 'Anthony Arcos',
    nombre_completo: 'ARCOS REYES ANTHONY',
    codigo_sap: '50010078',
    celular: '938181449',
    grupo: 'BT',
    roles: ['INSPECTOR'],
    empresas: ['ALFACO', 'COBRA', 'DOMINION'],
    orden: 2,
    activo: true,
  },
  {
    id: 'p-fidel',
    nombre: 'Fidel de la Cruz',
    nombre_completo: 'DE LA CRUZ FIDEL',
    codigo_sap: '',
    celular: '976406119',
    grupo: 'BT',
    roles: ['INSPECTOR'],
    empresas: ['LARI', 'PA'],
    orden: 3,
    activo: true,
  },
  {
    id: 'p-cesar',
    nombre: 'Cesar Ugarte',
    nombre_completo: 'UGARTE CESAR',
    codigo_sap: '50002749',
    celular: '985547801',
    grupo: 'BT',
    roles: ['INSPECTOR'],
    empresas: ['ALFACO'],
    orden: 4,
    activo: true,
  },
];

describe('SupervisorDayCard', () => {
  afterEach(() => cleanup());

  it('renders contractor view showing Referible, only their coordinator and inspectors, and WhatsApp-only links', () => {
    const guardia = {
      ...createEmptyDayGuardia('2026-10-30', 'BT'),
      referible_ids: ['p-jose'],
      coordinacion_ids: ['p-jose', 'p-cesar'],
    };

    const { container } = render(
      <SupervisorDayCard
        fecha="2026-10-30"
        grupo="BT"
        profiles={PROFILES}
        entriesBySupDate={{
          [makeEntryKey(COORD_SLOT_1_ID, '2026-10-30')]: {
            shift: 'p-jose' as ShiftCode,
            empresas: ['ALFACO', 'COBRA'],
          },
          [makeEntryKey(COORD_SLOT_2_ID, '2026-10-30')]: {
            shift: 'p-cesar' as ShiftCode,
            empresas: ['LARI'],
          },
          [makeEntryKey('p-anthony', '2026-10-30')]: {
            shift: 'PE27',
            empresas: ['ALFACO', 'COBRA', 'DOMINION'],
          },
          [makeEntryKey('p-fidel', '2026-10-30')]: {
            shift: 'PE28',
            empresas: ['LARI', 'PA'],
          },
          [makeEntryKey('p-cesar', '2026-10-30')]: { shift: 'FDSO' },
        }}
        guardia={guardia}
        highlightContrata="COBRA"
        isAdmin={false}
      />,
    );

    expect(screen.getByText('EMERGENCIA DE BAJA TENSIÓN')).toBeTruthy();
    // Referible is visible to all contratas
    expect(screen.getAllByText('Jose Rodriguez').length).toBeGreaterThanOrEqual(2);
    // Only COBRA's inspector (Anthony) is shown; LARI's inspector (Fidel) and LARI's coordinator (Cesar) are hidden
    expect(screen.getByText('Anthony Arcos')).toBeTruthy();
    expect(screen.queryByText('Fidel de la Cruz')).toBeNull();
    expect(screen.queryByText('Cesar Ugarte')).toBeNull();
    expect(screen.queryByText('ALFACO')).toBeNull();
    expect(screen.queryByRole('columnheader', { name: /EMPRESAS/i })).toBeNull();
    expect(screen.getAllByRole('columnheader', { name: /HORARIO/i }).length).toBeGreaterThanOrEqual(3);
    expect(screen.queryByText('COBRA')).toBeNull();
    expect(screen.getByText('Tu inspector')).toBeTruthy();
    expect(screen.getAllByText('08:00 - 16:00 HRS').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('16:00 - 24:00 HRS')).toBeTruthy();
    expect(screen.queryByText(/Copiar para WhatsApp/i)).toBeNull();
    expect(screen.queryByText(/Franco \/ Vacaciones/i)).toBeNull();

    // No tel: links, only WhatsApp links
    expect(container.querySelectorAll('a[href^="tel:"]')).toHaveLength(0);
    expect(container.querySelectorAll('a[href^="https://wa.me/51"]').length).toBeGreaterThan(0);
  });

  it('renders admin footer with off-duty list including Compensatorio and WhatsApp copy button', () => {
    const onCopy = vi.fn();
    render(
      <SupervisorDayCard
        fecha="2026-10-30"
        grupo="BT"
        profiles={PROFILES}
        entriesBySupDate={{
          [makeEntryKey('p-anthony', '2026-10-30')]: { shift: 'PE27' },
          [makeEntryKey('p-fidel', '2026-10-30')]: { shift: 'COMP' },
          [makeEntryKey('p-cesar', '2026-10-30')]: { shift: 'FDSO' },
        }}
        guardia={createEmptyDayGuardia('2026-10-30', 'BT')}
        isAdmin={true}
        onCopyWhatsApp={onCopy}
      />,
    );

    expect(screen.getByText(/Franco \/ Vacaciones \/ Compensatorio hoy/i)).toBeTruthy();
    expect(screen.getByText(/Fidel de la Cruz \(Compensatorio\)/i)).toBeTruthy();
    expect(screen.getByText(/Cesar Ugarte \(Franco\)/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Copiar para WhatsApp/i })).toBeTruthy();
  });

  it('ignores profile.empresas when entry.empresas is not set', () => {
    const { rerender } = render(
      <SupervisorDayCard
        fecha="2026-10-30"
        grupo="BT"
        profiles={PROFILES}
        entriesBySupDate={{
          [makeEntryKey('p-anthony', '2026-10-30')]: { shift: 'PE27' },
        }}
        guardia={createEmptyDayGuardia('2026-10-30', 'BT')}
        highlightContrata="ALFACO"
        isAdmin={false}
      />,
    );

    expect(screen.queryByText('Anthony Arcos')).toBeNull();
    expect(screen.queryByText('Tu inspector')).toBeNull();

    rerender(
      <SupervisorDayCard
        fecha="2026-10-30"
        grupo="BT"
        profiles={PROFILES}
        entriesBySupDate={{
          [makeEntryKey('p-anthony', '2026-10-30')]: { shift: 'PE27' },
        }}
        guardia={createEmptyDayGuardia('2026-10-30', 'BT')}
        isAdmin={true}
      />,
    );

    expect(screen.getByText('Anthony Arcos')).toBeTruthy();
    expect(screen.getByText('General')).toBeTruthy();
  });
});
