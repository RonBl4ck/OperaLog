import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SupervisorDayCard } from './SupervisorDayCard';
import {
  createEmptyDayGuardia,
  makeEntryKey,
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

  it('renders contractor view highlighting their assigned inspector and hides admin footer', () => {
    const guardia = {
      ...createEmptyDayGuardia('2026-10-30', 'BT'),
      referible_ids: ['p-jose'],
      coordinacion_ids: ['p-jose'],
    };

    render(
      <SupervisorDayCard
        fecha="2026-10-30"
        grupo="BT"
        profiles={PROFILES}
        entriesBySupDate={{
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
    expect(screen.getByText('Anthony Arcos')).toBeTruthy();
    expect(screen.getByText('Tu inspector')).toBeTruthy();
    expect(screen.getByText('08:00 - 16:00 HRS')).toBeTruthy();
    expect(screen.getByText('16:00 - 24:00 HRS')).toBeTruthy();
    expect(screen.queryByText(/Copiar para WhatsApp/i)).toBeNull();
    expect(screen.queryByText(/Franco \/ Vacaciones hoy/i)).toBeNull();
  });

  it('renders admin footer with off-duty list and WhatsApp copy button', () => {
    const onCopy = vi.fn();
    render(
      <SupervisorDayCard
        fecha="2026-10-30"
        grupo="BT"
        profiles={PROFILES}
        entriesBySupDate={{
          [makeEntryKey('p-anthony', '2026-10-30')]: { shift: 'PE27' },
          [makeEntryKey('p-cesar', '2026-10-30')]: { shift: 'FDSO' },
        }}
        guardia={createEmptyDayGuardia('2026-10-30', 'BT')}
        isAdmin={true}
        onCopyWhatsApp={onCopy}
      />,
    );

    expect(screen.getByText(/Franco \/ Vacaciones hoy/i)).toBeTruthy();
    expect(screen.getByText(/Cesar Ugarte \(Franco\)/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Copiar para WhatsApp/i })).toBeTruthy();
  });

  it('ignores profile.empresas when entry.empresas is not set and falls back to General', () => {
    render(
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

    expect(screen.getByText('General')).toBeTruthy();
    expect(screen.queryByText('Tu inspector')).toBeNull();
  });
});
