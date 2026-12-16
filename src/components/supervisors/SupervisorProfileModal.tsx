import React, { useEffect, useState } from 'react';
import { X, Plus, Trash2, Check } from 'lucide-react';
import type { OperalogGroup } from '../../types/operalog';
import type { SupervisorProfile, SupervisorRole } from '../../types/supervisors';

export interface SupervisorProfileModalProps {
  open: boolean;
  onClose: () => void;
  initialProfile?: SupervisorProfile | null;
  defaultGrupo: OperalogGroup;
  availableGroups: OperalogGroup[];
  availableContratas: string[];
  onSave: (profile: SupervisorProfile) => Promise<void>;
  onDeactivate?: (id: string) => Promise<void>;
}

const ROLE_OPTIONS: { id: SupervisorRole; label: string }[] = [
  { id: 'INSPECTOR', label: 'Inspector (Mañana / Tarde)' },
  { id: 'COORDINADOR', label: 'Coordinación' },
  { id: 'REFERIBLE', label: 'Referible' },
];

export function SupervisorProfileModal({
  open,
  onClose,
  initialProfile,
  defaultGrupo,
  availableGroups,
  availableContratas,
  onSave,
  onDeactivate,
}: SupervisorProfileModalProps) {
  const [nombre, setNombre] = useState('');
  const [nombreCompleto, setNombreCompleto] = useState('');
  const [codigoSap, setCodigoSap] = useState('');
  const [celular, setCelular] = useState('');
  const [grupo, setGrupo] = useState<OperalogGroup>(defaultGrupo);
  const [roles, setRoles] = useState<SupervisorRole[]>(['INSPECTOR']);
  const [empresas, setEmpresas] = useState<string[]>([]);
  const [customCompany, setCustomCompany] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmDeactivate, setConfirmDeactivate] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (initialProfile) {
      setNombre(initialProfile.nombre);
      setNombreCompleto(initialProfile.nombre_completo);
      setCodigoSap(initialProfile.codigo_sap);
      setCelular(initialProfile.celular);
      setGrupo(initialProfile.grupo);
      setRoles(initialProfile.roles.length > 0 ? initialProfile.roles : ['INSPECTOR']);
      setEmpresas(initialProfile.empresas);
    } else {
      setNombre('');
      setNombreCompleto('');
      setCodigoSap('');
      setCelular('');
      setGrupo(defaultGrupo);
      setRoles(['INSPECTOR']);
      setEmpresas([]);
    }
    setCustomCompany('');
    setConfirmDeactivate(false);
  }, [open, initialProfile, defaultGrupo]);

  if (!open) return null;

  const allCompanyOptions = Array.from(
    new Set([...availableContratas, ...empresas].map((c) => c.trim()).filter(Boolean)),
  ).sort((a, b) => a.localeCompare(b));

  const toggleRole = (role: SupervisorRole) => {
    setRoles((prev) => {
      if (prev.includes(role)) {
        const next = prev.filter((r) => r !== role);
        return next.length > 0 ? next : prev;
      }
      return [...prev, role];
    });
  };

  const toggleCompany = (emp: string) => {
    setEmpresas((prev) =>
      prev.includes(emp) ? prev.filter((c) => c !== emp) : [...prev, emp],
    );
  };

  const addCustomCompany = () => {
    const clean = customCompany.trim().toUpperCase();
    if (!clean) return;
    if (!empresas.includes(clean)) {
      setEmpresas((prev) => [...prev, clean]);
    }
    setCustomCompany('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nombre.trim()) return;
    setSaving(true);
    try {
      await onSave({
        id: initialProfile?.id ?? `sup-${Date.now()}`,
        nombre: nombre.trim(),
        nombre_completo: (nombreCompleto.trim() || nombre.trim()).toUpperCase(),
        codigo_sap: codigoSap.trim(),
        celular: celular.trim(),
        grupo,
        roles,
        empresas,
        orden: initialProfile?.orden ?? 99,
        activo: true,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleDeactivate = async () => {
    if (!initialProfile || !onDeactivate) return;
    setSaving(true);
    try {
      await onDeactivate(initialProfile.id);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sup-profile-modal-title"
    >
      <div
        className="modal-surface w-full max-w-lg rounded-2xl bg-white border shadow-2xl overflow-hidden"
        style={{ borderColor: 'var(--pluz-border)' }}
      >
        <div
          className="px-5 py-3.5 border-b flex items-center justify-between"
          style={{ borderColor: 'var(--pluz-border)' }}
        >
          <h3
            id="sup-profile-modal-title"
            className="text-sm font-bold"
            style={{ color: 'var(--pluz-ink)' }}
          >
            {initialProfile ? `Editar perfil — ${initialProfile.nombre}` : 'Nuevo perfil de supervisor'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
            aria-label="Cerrar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 max-h-[80vh] overflow-y-auto">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1 text-slate-700">
                Nombre corto (visible en rol) *
              </label>
              <input
                type="text"
                required
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
                placeholder="Ej. Anthony Arcos"
                className="w-full px-3 py-2 text-xs rounded-lg border outline-none focus:ring-2"
                style={{ borderColor: 'var(--pluz-border)' }}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1 text-slate-700">
                N° Celular
              </label>
              <input
                type="text"
                value={celular}
                onChange={(e) => setCelular(e.target.value)}
                placeholder="Ej. 938181449"
                className="w-full px-3 py-2 text-xs rounded-lg border outline-none focus:ring-2"
                style={{ borderColor: 'var(--pluz-border)' }}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold mb-1 text-slate-700">
                Nombre completo (Planilla RRHH)
              </label>
              <input
                type="text"
                value={nombreCompleto}
                onChange={(e) => setNombreCompleto(e.target.value)}
                placeholder="Ej. ARCOS REYES ANTHONY SAUL"
                className="w-full px-3 py-2 text-xs rounded-lg border outline-none focus:ring-2"
                style={{ borderColor: 'var(--pluz-border)' }}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1 text-slate-700">
                Código SAP
              </label>
              <input
                type="text"
                value={codigoSap}
                onChange={(e) => setCodigoSap(e.target.value)}
                placeholder="Ej. 50010078"
                className="w-full px-3 py-2 text-xs rounded-lg border outline-none focus:ring-2"
                style={{ borderColor: 'var(--pluz-border)' }}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1 text-slate-700">Grupo</label>
            <select
              value={grupo}
              onChange={(e) => setGrupo(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg border bg-white outline-none focus:ring-2"
              style={{ borderColor: 'var(--pluz-border)' }}
            >
              {availableGroups.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </div>

          <div>
            <span className="block text-xs font-semibold mb-1.5 text-slate-700">
              Roles que puede cubrir
            </span>
            <div className="flex flex-wrap gap-2">
              {ROLE_OPTIONS.map((opt) => {
                const selected = roles.includes(opt.id);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => toggleRole(opt.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer transition-colors"
                    style={{
                      backgroundColor: selected ? 'var(--pluz-primary)' : '#FFFFFF',
                      color: selected ? '#FFFFFF' : '#334155',
                      borderColor: selected ? 'var(--pluz-primary)' : 'var(--pluz-border)',
                    }}
                  >
                    {selected && <Check className="w-3 h-3" />}
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <span className="block text-xs font-semibold mb-1.5 text-slate-700">
              Empresas que supervisa
            </span>
            <div className="flex flex-wrap gap-1.5 mb-2">
              {allCompanyOptions.map((emp) => {
                const selected = empresas.includes(emp);
                return (
                  <button
                    key={emp}
                    type="button"
                    onClick={() => toggleCompany(emp)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-bold border cursor-pointer transition-colors"
                    style={{
                      backgroundColor: selected ? 'rgba(60, 90, 159, 0.12)' : '#F8FAFC',
                      color: selected ? 'var(--pluz-primary)' : '#64748B',
                      borderColor: selected ? 'var(--pluz-primary)' : '#CBD5E1',
                    }}
                  >
                    {selected && <Check className="w-3 h-3" />}
                    <span>{emp}</span>
                  </button>
                );
              })}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={customCompany}
                onChange={(e) => setCustomCompany(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addCustomCompany();
                  }
                }}
                placeholder="Agregar otra empresa (ej. ALFACO, COBRA, LARI...)"
                className="flex-1 px-3 py-1.5 text-xs rounded-lg border outline-none focus:ring-2"
                style={{ borderColor: 'var(--pluz-border)' }}
              />
              <button
                type="button"
                onClick={addCustomCompany}
                className="tactile-btn inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer hover:bg-slate-50"
                style={{ borderColor: 'var(--pluz-border)', color: 'var(--pluz-ink)' }}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Añadir</span>
              </button>
            </div>
          </div>

          <div
            className="pt-4 border-t flex flex-wrap items-center justify-between gap-2"
            style={{ borderColor: 'var(--pluz-border)' }}
          >
            {initialProfile && onDeactivate ? (
              confirmDeactivate ? (
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-red-600">¿Quitar del rol?</span>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleDeactivate}
                    className="tactile-btn px-2.5 py-1.5 rounded-lg text-xs font-semibold text-white cursor-pointer"
                    style={{ backgroundColor: 'var(--pluz-danger)' }}
                  >
                    Sí, quitar
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeactivate(false)}
                    className="px-2 py-1.5 text-xs text-slate-500 hover:text-slate-700 cursor-pointer"
                  >
                    No
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeactivate(true)}
                  className="tactile-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer hover:bg-red-50"
                  style={{ borderColor: 'rgba(230, 57, 70, 0.35)', color: 'var(--pluz-danger)' }}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Quitar perfil</span>
                </button>
              )
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="tactile-btn px-3.5 py-2 rounded-lg text-xs font-semibold border cursor-pointer hover:bg-slate-50"
                style={{ borderColor: 'var(--pluz-border)', color: 'var(--pluz-muted)' }}
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="tactile-btn px-4 py-2 rounded-lg text-xs font-semibold text-white cursor-pointer disabled:opacity-60"
                style={{ backgroundColor: 'var(--pluz-primary)' }}
              >
                {saving ? 'Guardando...' : 'Guardar perfil'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

export default SupervisorProfileModal;
