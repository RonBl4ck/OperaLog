# Napkin Runbook

## 📌 Reglas de Curación
- Mantener solo lecciones de alto valor recurrente.
- Máximo 10 ítems por categoría (prioridad descendente).
- Cada ítem debe incluir fecha y acción concreta ("Do instead").

## 1. ⚙️ Entorno y Ejecución (Máxima Prioridad)
- **[2026-12-16] `npx` se cuelga en esta PC corporativa (proxy/antivirus al resolver binarios)**
  Do instead: Ejecutar binarios locales directamente con `node .\node_modules\vitest\vitest.mjs run <archivos>` o usar scripts de `npm run ...`.
- **[2026-12-16] Correr la suite completa de Vitest en paralelo provoca timeouts en `App.test.tsx` (carga diferida de `ChartsTab`/`recharts` bajo escaneo de antivirus)**
  Do instead: Validar cambios ejecutando solo los tests del módulo afectado (`node .\node_modules\vitest\vitest.mjs run <archivos>`) + `npm run build`, salvo que el usuario pida explícitamente correr toda la suite completa.

## 2. 📊 Datos, Negocio y Modelos
- **[2026-12-16] Supervisores PLUZ: las contratas no son fijas por perfil, sino por día/turno (`SupervisorDayEntry.empresas`)**
  Do instead: Asignar y leer contratas siempre desde `entriesBySupDate` (incluidos los 2 slots fijos `coord-slot-1` y `coord-slot-2` para Coordinación, sin usar `__` en el ID para compatibilidad con `Code.gs`).
- **[2026-12-16] Visibilidad de ficha para contratas (`!isAdmin`)**
  Do instead: Mostrar todos los Referibles, pero filtrar Coordinación e Inspectores solo a su contrata y ocultar la columna `EMPRESAS` (mostrando `HORARIO` en su lugar).

## 3. 🎨 Preferencias de Código y Arquitectura
- **[2026-12-16] Contactos telefónicos solo por WhatsApp**
  Do instead: No usar enlaces `tel:`; vincular número e ícono verde directamente a `https://wa.me/51<digitos>`.
- **[2026-12-16] Exportación de rol como imagen sin `html2canvas`**
  Do instead: Usar Canvas 2D nativo (`src/utils/supervisorScheduleImage.ts`) a 2x para evitar fallos con Tailwind v4 (`oklch`) y cortes por scroll horizontal.
