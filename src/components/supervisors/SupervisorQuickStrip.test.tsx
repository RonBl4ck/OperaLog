import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as gasClient from '../../services/gasClient';
import { SupervisorQuickStrip } from './SupervisorQuickStrip';
import type { UserSession } from '../../types/operalog';

const CONTRATA_USER: UserSession = {
  usuario: 'contrata.alfa',
  rol: 'CONTRATA',
  contratista: 'ALFA',
  nombre_mostrar: 'Contrata ALFA',
  grupo: 'BT',
};

const ADMIN_USER: UserSession = {
  usuario: 'admin.pluz',
  rol: 'ADMIN',
  contratista: 'ALL',
  nombre_mostrar: 'Admin PLUZ',
  grupo: 'ALL',
};

describe('SupervisorQuickStrip', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.spyOn(gasClient, 'isDemoMode').mockReturnValue(true);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('shows today PLUZ supervision strip for contractor and opens full day card modal', async () => {
    render(<SupervisorQuickStrip user={CONTRATA_USER} activeGroup="BT" />);

    await waitFor(() => {
      expect(screen.getByText(/Supervisión PLUZ · BT/i)).toBeTruthy();
    });

    const openBtn = screen.getByRole('button', { name: /Ver ficha del día/i });
    fireEvent.click(openBtn);

    expect(screen.getByRole('dialog', { name: /Ficha de Supervisión PLUZ del día/i })).toBeTruthy();
    expect(screen.getByText('EMERGENCIA DE BAJA TENSIÓN')).toBeTruthy();
  });

  it('shows weekly toggle for ADMIN and expands 7-day table', async () => {
    render(<SupervisorQuickStrip user={ADMIN_USER} activeGroup="BT" />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Ver semana/i })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /Ver semana/i }));
    expect(screen.getByText(/Programación de la semana/i)).toBeTruthy();
  });
});
