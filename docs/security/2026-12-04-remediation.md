# Revalidación de seguridad CRM Zaragoza, 4 diciembre 2026

Base: main `b509ee8629c535f3746c38d389e804ad1b7c2109`, tras fetch. El informe original auditó `c0fc9bc`; PR #1 incorporó posteriormente SEC-002. Se revisaron report.md, findings, revalidation y expedientes auxiliares de la auditoría `20261204T095345Z-cc214848`. No se consultaron producción, buzones, secretos ni datos reales; todo el correo de prueba usa un proveedor simulado.

| SEC-ID | Estado en esta propuesta | Referencia | Pruebas / decisiones |
| --- | --- | --- | --- |
| SEC-001 | Mitigación implementada; pendiente revisión independiente e integración | `server/portal-mail-quota.js`, `test/portal-mail-quota.test.js` | Cuotas móviles 3/h y 10/24h por email normalizado; 100/h global; 40/h para destinatarios con reservas en las últimas 24h. Conserva presupuesto anterior durante actualización. |
| SEC-002 | Corregido en main para tráfico autenticado completado; revalidado | PR #1, commit `08e2b38`; `test/security.test.js`, `test/portal.test.js` | Red compartida, cuota individual, fallos de autenticación y 150 solicitudes en vuelo. Siguen existiendo 429. |
| SEC-003 | Confirmado abierto; no se modificaron reglas | API GitHub, workflow `.github/workflows/check.yml` | Protección 404; rulesets vacíos. Decisiones de abajo pendientes. |

## Política OTP y límites

Las reservas y el reto OTP se escriben en la misma transacción de raíz; la cuota persiste independientemente de verificar, caducar o borrar el reto. Una excepción del proveedor no devuelve capacidad, porque el resultado podría ser ambiguo. Los callbacks transaccionales pueden repetirse; solo se envía tras confirmar, y una última evaluación denegada cancela el envío. El contador legado se conserva sin restablecer gasto existente. La protección nueva solo es completa cuando todos los escritores usan esta versión; procesos antiguos no aplican las cuotas nuevas.

Las ventanas móviles evitan ráfagas dobles alrededor de cambios de hora/día. Los historiales se podan al reservar (24h por destinatario y 1h global); no contienen direcciones en claro ni códigos, aunque las claves hash siguen siendo identificadores sensibles y permanecen en la raíz privada. El máximo nuevo es 100 reservas por hora móvil, adicional al tope legado de ventana fija, que puede denegar antes durante una transición.

Reenvíos de cuentas usadas en las últimas 24h comparten 40 plazas/hora; no pueden consumir las 60 restantes. Una cuenta que vuelve a entrar el mismo día participa en esa cuota de reenvío aunque haya verificado su código anterior. Es una elección conservadora de disponibilidad y gasto: puede demorar accesos legítimos repetidos en picos. No garantiza acceso para todos bajo abuso distribuido de muchas cuentas válidas; 100 destinos nuevos todavía pueden consumir el presupuesto, y los límites HTTP por IP también siguen vigentes. No se aumenta el gasto ni se añade un proveedor externo.

Pruebas con reloj inyectado: ataque original alternando dos destinos cada 31s (solo 6 reservas), tercero legítimo, hora/día y bordes exactos, persistencia tras verificar, reparto 40/60, techo global y migración de contador antiguo, concurrencia, callbacks repetidos o finalmente denegados, fallos de envío y limpieza de históricos. La transacción de memoria serializa reservas; no sustituye una prueba distribuida con Firebase real.

## SEC-002: alcance exacto

Main ya descuenta solicitudes con usuario resuelto al completarse y limita por ID de usuario. Las pruebas existentes cubren empleados y portal detrás de la misma IP, 429 individuales repetidos, cambio de IP/cabeceras y autenticación fallida. Se añade una barrera de autenticación para mantener 150 solicitudes simultáneamente en vuelo: la siguiente devuelve 429; después de completarse, la siguiente alcanza autenticación y recibe el 429 de usuario. El presupuesto previo sigue pudiendo saturarse por concurrencia o fallos de autenticación. Los contadores son por proceso; no se extrapola a todas las instancias ni se certifica `trust proxy=1` sin la topología real.

## SEC-003: decisiones concretas antes de activar protección

Consulta de lectura: repositorio público, permiso actual ADMIN; colaboradores devueltos: únicamente `kike-power`, también autor de PR. El check real es **`validate`**, de GitHub Actions (app ID **15368**), ya exitoso en main; no `Validate` ni nombres de pasos individuales. Ejecuta Node 22, npm ci, check, build, test y npm audit de producción. No despliega.

Las [ramas protegidas](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches) están disponibles para repositorios públicos incluso en GitHub Free; no hace falta asumir un plan de pago aquí. ADMIN permite gestionar reglas. No se consultó facturación ni se infiere que las mismas posibilidades continuarían si se privatiza el repositorio.

Propuesta concreta pendiente de decisión del propietario:

1. Exigir PR y `validate` de app 15368, con rama actualizada antes de fusionar. Esto bloquea pushes directos y fusiones con check pendiente/fallido, y exige actualizar/repetir CI si cambia main.
2. Una aprobación independiente, descartar aprobaciones obsoletas, resolver conversaciones, sin exigir CODEOWNERS inexistente. **Bloquea hoy el flujo con un solo colaborador**: primero designar una segunda persona con permiso suficiente. Una revisión externa del código no es automáticamente una aprobación GitHub válida; el autor no puede aprobar su propio PR. Alternativa transitoria explícita: cero aprobaciones obligatorias, conservando revisión independiente documentada; SEC-003 quedaría parcialmente mitigado.
3. Aplicar también a administradores; prohibir force push y eliminación. Decidir quién puede cambiar reglas en una emergencia y cómo se documentará. Con un solo administrador, exigir aprobación sin preparar revisor ni recuperación puede impedir merges ordinarios. No crear un bypass silencioso.
4. No habilitar merge queue, firmas obligatorias ni restricción de push por equipos: no son necesarios para estos hallazgos y requieren revisar compatibilidad y flujos adicionales. Mantener despliegue manual con autorización separada; este PR no autoriza merge ni deploy.

No se aplicó ninguna regla. Elegir entre preparar revisor y aplicar la propuesta completa, o aplicar explícitamente la etapa transitoria; confirmar además enforcement administrativo y actualización estricta antes de modificar GitHub.

## Evidencia del HTTP 500

El informe y followup-final-review solo conservan la comunicación de un 500 mientras se esperaba una instancia durante escalado. No aportan request ID, log redactado, stack, timestamp exacto o vínculo verificable entre digest y commit. La coincidencia temporal no demuestra causa raíz. No se atribuye al rate limit, Firebase, arranque ni correo. Queda pendiente evidencia redactada del incidente (hora UTC, revisión/digest, ruta sin datos, ID de correlación y logs del intervalo) y autorización separada si requiere consultar producción. Las pruebas sintéticas no explican ese 500 real.

## Validación local

Node 26.14.0: `npm ci --ignore-scripts`, `npm run check`, `npm run build`, `npm test` (95/95) y `npm audit --omit=dev --audit-level=moderate` (0 vulnerabilidades informadas). CI verifica por separado Node 22 con instalación limpia normal. La auditoría npm no certifica ausencia de vulnerabilidades; no se modificó el lockfile ni se enviaron correos reales.
