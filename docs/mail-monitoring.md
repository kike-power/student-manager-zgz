# Monitor de autorización del correo

## Estado de esta entrega (4 de diciembre de 2026)

Solución publicada y activa desde el **4 de diciembre de 2026**, sin fusionar
[PR #3](https://github.com/kike-power/student-manager-zgz/pull/3) y con una prueba de aviso autorizada posteriormente.
Destinatario confirmado: **mar.esteban@thepower.education**. El canal y las seis políticas
están habilitados; Scheduler está habilitado para los lunes a las 09:00 Europe/Madrid.

## Evidencia de publicación y activación

- Código publicado: commit `8c41da613c0f54fa06ca622ad1dc4ef09b6ea8c5`, con las dos ejecuciones
  CI correctas, 92 pruebas y auditoría sin vulnerabilidades antes de publicar.
- Cloud Build `b3e24f7e-79f5-49fd-ac91-8e6305378cd9`: `SUCCESS`.
- Imagen inmutable:
  `europe-west1-docker.pkg.dev/gestion-alumnos-fp-zgz/student-manager/app@sha256:22dbb5c1bf7643efb0b0a64fb3bed7647fda01f02803d86dc9c34f7d6443adfe`.
- CRM: revisión `student-manager-zgz-mail8c41da6`, lista y con el 100 % del tráfico.
- Portal: revisión `student-manager-portal-mail8c41da6`, lista y con el 100 % del tráfico.
- Se compararon las especificaciones e IAM antes y después: solo cambió la imagen del
  runtime; se conservaron variables, referencias a secretos, cuentas, recursos, probes,
  permisos e IAP. Las revisiones primero se publicaron sin tráfico.
- Job `student-manager-mail-health`, ejecución `student-manager-mail-health-6d4mr`:
  `Completed=True`, una tarea correcta, finalizada el 4 de diciembre a las 11:00:40 UTC.
  La ejecución se solicitó mediante Scheduler, verificando OAuth y `roles/run.invoker`.
- Logs `mail_health` y `mail_probe_completed`: `healthy`, a las 11:00:36 UTC.
  `/mailHealth` confirma el estado persistido `healthy`, fuente `probe`.
  La renovación real ocurrió dentro del job con su cuenta dedicada; no se extrajo ni
  mostró el token, no se cambió la versión del secreto y no se llamó a messages/send.
- La consulta PromQL de ausencia pasó de un resultado de ausencia antes de la ejecución
  a resultado vacío después de ingerirse la métrica. Solo entonces se activó esa política.
- Scheduler: `ENABLED`, último intento correcto; próxima fecha prevista 7 de diciembre
  de 2026 a las 08:00 UTC (09:00 en Madrid). Un intento manual con la programación pausada
  fue rechazado sin ejecutar; se reanudó antes de invocar la ejecución comprobada.
- Comprobaciones HTTP sin sesión: CRM redirige a IAP (302); portal `/` y `/auth-config`
  responden 200, `/api/mail/status` responde 401 y `/healthz/` devuelve `{"ok":true}`.
  `/healthz` sin barra devuelve 404 en el frontal de Google; no se usó como evidencia
  de fallo de la aplicación ni como señal de la vigilancia de correo.

## Recursos activos

Recursos en `gestion-alumnos-fp-zgz`, región `europe-west1` cuando corresponde:

| Recurso | Identificador / estado |
| --- | --- |
| Canal email Mar | `12835623088466978231`, habilitado |
| Fallo de correo | política `14895246214089865893`, habilitada |
| Recuperación | política `3577249395468614738`, habilitada |
| Fallo interno del monitor | política `12584359088925215959`, habilitada |
| Ocho días sin ejecuciones | política `12584359088925213891`, habilitada |
| Ejecución fallida | política `14895246214089864550`, habilitada |
| Error de Scheduler | política `515443343941511236`, habilitada |
| Programación | `student-manager-mail-health-weekly`, habilitada |
| Cuenta del job | `student-manager-mail-check@gestion-alumnos-fp-zgz.iam.gserviceaccount.com` |
| Cuenta invocadora | `student-manager-mail-scheduler@gestion-alumnos-fp-zgz.iam.gserviceaccount.com` |

La cuenta del job tiene `roles/firebasedatabase.admin` en este proyecto dedicado y
`roles/secretmanager.secretAccessor` solo en `student-manager-mail-oauth` y
`student-manager-mail-token`. No tiene claves JSON, escritura de secretos ni permisos
de adjuntos. La cuenta invocadora tiene `roles/run.invoker` únicamente sobre este job.

La API aceptó las seis políticas; para una ventana PromQL de ocho días exigió evaluación
cada hora. La lectura posterior verificó los filtros, textos y canal contra las definiciones
locales (normalizando el umbral cero omitido por protobuf); al activarlas se cambió `enabled`.
La generación local mantiene `enabled=false` por seguridad para instalaciones nuevas:
no volver a aplicar esas plantillas completas sobre los recursos activos sin revisar ese campo.

## Canal y límites de verificación

El canal devuelve `enabled=true`, `type=email` y la dirección exacta de Mar; la API omite
`verificationStatus`, no lo marca `UNVERIFIED` ni solicita un código. No hay un paso de
verificación pendiente indicado por Google en este canal. No se llamó a
`sendVerificationCode`, a pruebas de canal ni a Gmail messages/send.

**La recepción en el buzón no está comprobada.** Se autorizó y generó una prueba
posterior, detallada al final de este documento. Mar debe confirmar recepción o revisar
spam y el remitente `alerting-noreply@google.com`. Activación del canal y renovación correcta no prueban entrega.
La prueba autorizada utilizó un log aislado y no provocó una revocación real. La primera
comprobación natural del lunes todavía no ha ocurrido; su misma ruta de Scheduler sí
se ejecutó manualmente con éxito.

## Diseño

El adaptador se instala tanto en el CRM como en el portal: un fallo real de Gmail registra
un evento JSON saneado y el último estado en `/mailHealth`, privado y compartido en RTDB.
`invalid_grant` (también HTTP 400) y `admin_policy_enforced` piden reconexión;
`invalid_client`, `unauthorized_client` y `deleted_client` requieren administración.
401 pide reconexión; 403 genérico se clasifica como permiso, **no como revocación probada**;
429, red y 5xx son fallos transitorios. No se registran errores crudos, tokens ni destinatarios.

Cloud Monitoring convierte los eventos en correos mediante su **canal email nativo**:
no usa Gmail API, el refresh token, el remitente ni los permisos del buzón averiado.
No hace falta introducir una clave de SendGrid/Resend/SMTP ni otra autorización Gmail.
La entrega al buzón receptor sigue dependiendo de su disponibilidad; valorar un segundo
canal operativo si se necesita cubrir una caída global del correo corporativo.

Los logs repetidos se conservan para no perder la señal si falla RTDB. Una sola política
abarca ambos servicios y el job, sin etiquetas extraídas por instancia; Monitoring limita
los avisos de cada política a uno por hora. Este es el punto de deduplicación, también
tras reinicios y escalado. No se promete entrega exactamente una vez ni recordatorios si
no hay nuevos eventos. Una recaída dentro de esa hora puede quedar limitada; el log y
el estado siguen disponibles. Revisar la frecuencia con el equipo si genera demasiado ruido.

La recuperación genera `mail_recovered` al pasar de fallo a éxito por reconexión, envío
aceptado o renovación. Una política separada la notifica; el autocierre a siete días de
una alerta de logs **no significa recuperación**. El estado persiste y las observaciones
más antiguas que otra operación ya registrada no la sobrescriben. El monitor no reintenta
mensajes académicos ni cambia su resultado: un fallo de persistencia del monitor no
convierte un envío aceptado en un error susceptible de duplicación.

`GET /api/mail/status`, solo dirección, añade el estado y fecha de la última observación.
`connected` sigue indicando presencia/configuración del token, no una prueba en vivo;
la interfaz muestra separadamente el resultado observado. Una conexión sin comprobar no
se debe interpretar como saludable. No se añade un endpoint público de monitorización.

## Comprobación semanal sin mensajes

`node server/mail-health-job.js` carga los mismos secretos con ADC y utiliza un cliente
OAuth nuevo sin access token en caché: `getAccessToken()` fuerza la renovación y no llama
a Gmail messages/send ni solicita lectura del buzón. Funciona incluso con `MAIL_ENABLED=false`;
suspender envíos no suspende la vigilancia de la autorización. Finaliza 0 si se renueva,
1 si falla, y emite `mail_probe_completed` (o `mail_monitor_error` si no puede arrancar).
Los permisos/API de envío no se verifican por completo con la renovación: también se
vigilan los envíos reales. No ejecutar este comando localmente con credenciales reales
como parte de las pruebas de esta entrega.

Procedimiento de instalación o futura repetición controlada (ya completado en este proyecto):

1. Revisar el canal ya creado y comprobar `labels.email_address`, `type=email` y
   `enabled=true` en este proyecto activo. No duplicarlo. La API puede omitir el estado de verificación para
   tipos que no lo requieren; no confundirlo con una confirmación de recepción.
   Si exige verificación, coordinarla con Mar. La prueba de entrega necesita autorización
   explícita y sigue pendiente: no usar incidentes sintéticos en producción para forzarla.
2. Generar los documentos de las seis políticas localmente:
   `node scripts/mail-alert-policies.js projects/gestion-alumnos-fp-zgz/notificationChannels/ID`
   El resultado es un array de políticas listo para revisar; las seis políticas ya existen,
   por lo que las siguientes actualizaciones deben usar sus IDs y no duplicarlas. El script no accede a la red.
   Las políticas salen desactivadas; generar JSON no las instala ni envía correos.
3. Desplegar la imagen revisada en ambos servicios, con su configuración y cuentas
   existentes. No cambiar el canal de correo académico ni los controles IAP.
4. Crear un Cloud Run Job `student-manager-mail-health` con la misma imagen revisada,
   comando `node`, argumento `server/mail-health-job.js`, región `europe-west1`,
   una tarea, paralelismo 1, timeout 60 s y máximo 2 reintentos (solo renueva, no envía).
   Usar la cuenta dedicada ya creada: lectura exclusivamente de los dos secretos de correo y
   acceso a RTDB de este proyecto dedicado; no necesita escribir Secret Manager,
   leer adjuntos ni acceder al secreto del portal. Firebase Admin necesita los permisos
   de base documentados en el README; validar IAM en la prueba de integración.
   Variables: `GOOGLE_CLOUD_PROJECT`, `FIREBASE_DATABASE_URL`, `PUBLIC_ORIGIN` del CRM
   de empleados y `MAIL_SENDER`, con los valores documentados en `.env.example`.
5. La API Cloud Scheduler está habilitada y la tarea semanal está activa: `0 9 * * 1`, zona `Europe/Madrid`,
   HTTP POST a
   `https://run.googleapis.com/v2/projects/gestion-alumnos-fp-zgz/locations/europe-west1/jobs/student-manager-mail-health:run`,
   body `{}`, OAuth con una cuenta de invocación dedicada y alcance cloud-platform.
   Conceder `roles/run.invoker` sobre ese job a la cuenta de Scheduler; no usar OIDC para
   llamar a la API de Google. No usar la URL IAP del CRM. No hacen falta claves JSON.
6. Las tres políticas de supervisión cubren fallos del job, errores de Scheduler y
   ausencia de ejecuciones completadas durante ocho días. La última usa PromQL sobre
   la métrica nativa `run.googleapis.com/job/completed_execution_count`: detecta tanto
   ausencia de series como recuento cero y evalúa cada hora. No depende de un heartbeat
   escrito por la aplicación ni necesita otro watchdog. La política de ejecución fallida
   cubre timeout/arranque aunque no se emita JSON. Mantener sin exclusiones los logs del
   monitor. El HTTP 2xx de Scheduler solo confirma la solicitud, no su resultado.

### Orden de puesta en marcha después de PR y validaciones

1. Publicar una imagen con el código validado y registrar su digest; actualizar CRM y
   portal conservando sus cuentas, variables, secretos, IAP y permisos actuales.
2. Crear el job con ese digest y la cuenta/configuración descritos arriba. Dar invocación
   a la cuenta de Scheduler únicamente sobre ese job:
   ```sh
   gcloud run jobs add-iam-policy-binding student-manager-mail-health \
     --project=gestion-alumnos-fp-zgz --region=europe-west1 \
     --member=serviceAccount:student-manager-mail-scheduler@gestion-alumnos-fp-zgz.iam.gserviceaccount.com \
     --role=roles/run.invoker
   ```
3. Con canal/políticas aún desactivados, ejecutar la comprobación real una vez y revisar
   finalización, `mail_probe_completed`, `/mailHealth` y métrica nativa de ejecución.
   Esa comprobación renueva el token, pero no envía mensajes. No simular revocaciones
   ni emitir logs sintéticos en producción. Si falla, resolver la causa o registrar el
   incidente real antes de activar alertas; una ejecución correcta no prueba entrega.
4. Confirmar por lectura que cada política apunta al canal de Mar, habilitar canal y
   políticas, y reanudar `student-manager-mail-health-weekly`. Activar ausencia solo tras
   la primera ejecución para evitar una falsa alarma de instalación. El aviso por fallos
   reales está autorizado; una prueba de correo no lo está.
5. Revisar la primera ejecución programada y registrar su resultado. Para verificar la
   llegada al buzón, solicitar autorización explícita para un único correo de prueba y
   confirmación de Mar; hasta entonces declarar entrega no comprobada.

Pausar Scheduler y deshabilitar canal/políticas permite
suspender el sistema sin tocar el correo académico ni revocar sus credenciales.

La detección al fallar queda operativa al desplegar los dos servicios y las políticas;
la detección sin actividad requiere además el job y Scheduler. Costes de Scheduler,
Logging/Monitoring y job, e IAM, deben revisarse en la activación. No hay temporizadores
en el proceso web: Cloud Run puede escalar a cero y no garantiza ejecución de fondo.

## Pruebas y recuperación operativa

`npm test` usa un almacén en memoria, errores OAuth ficticios y clientes que prohíben el
envío. Cubre revocación HTTP 400, cuotas/403/5xx, renovación sin enviar, recuperación,
reinicio, resultados retrasados, fallos de RTDB y preservación de la incertidumbre de envío.
Las plantillas comprueban canal explícito, alcance de ambos servicios e instrucciones.

Antes de activar: probar filtros y estados con logs sintéticos en un entorno de prueba,
simular fallo/recuperación y ausencia del job en ese entorno. IAM real, renovación,
invocación de Scheduler y aceptación de las políticas por la API ya están verificados;
la entrega autorizada a Mar sigue sin comprobarse. No revocar el token de producción
para probar. No se afirma haber verificado la entrega externa ni una revocación real.

El correo de incidente incluye el enlace del CRM de empleados, Configuración → Correo,
la cuenta exacta `thepowerfpzaragoza@thepower.education`, aceptación del permiso de envío,
y ayuda de Workspace si Mar no puede acceder a ese buzón. Tras recuperar, no reenviar
automáticamente resultados inciertos: revisar los enviados antes. Los códigos de portal
pueden solicitarse de nuevo; la dirección usa IAP y no depende de esos códigos.

Fuentes oficiales consultadas:
- https://developers.google.com/identity/protocols/oauth2#expiration
- https://developers.google.com/identity/protocols/oauth2/web-server
- https://cloud.google.com/logging/docs/alerting/monitoring-logs

Fuentes adicionales:
- https://docs.cloud.google.com/monitoring/alerts/using-channels-api
- https://docs.cloud.google.com/monitoring/alerts/concepts-indepth
- https://docs.cloud.google.com/run/docs/execute/jobs-on-schedule

## Reversión

Ante una regresión del CRM/portal, las revisiones anteriores conservadas son
`student-manager-zgz-00012-tgq` y `student-manager-portal-00007-w8c`; se puede volver a
asignarles el tráfico sin alterar secretos o datos. La imagen anterior era
`sha256:855ad5ab8a17831912ac451e38853c68f77b201fc9b3d91bfccb47fbbd27f3b5`.
Si se suspende el monitor, pausar Scheduler y deshabilitar la política de ausencia para
evitar un aviso esperado ocho días después; deshabilitar también canal/políticas si se
quieren suspender todas las notificaciones. No borrar el token ni los datos académicos.

## Prueba autorizada del canal — 4 de diciembre de 2026

El usuario autorizó un único aviso de prueba a Mar. Se creó una política temporal
`17079769982601495289`, dirigida solo al canal existente de Mar, con asunto
**PRUEBA autorizada - CRM Zaragoza - Sin revocación real**, documentación indicando que
no debía reconectar ni cambiar credenciales, y notificaciones únicamente de apertura,
sin recordatorios ni aviso de cierre, limitadas a una por día.

La primera señal de log a las 11:06:52 UTC no abrió un incidente durante la propagación
de la política nueva. Se reemitió el mismo test lógico a las 11:12:05 UTC manteniendo
la limitación de una notificación; Monitoring abrió **un único incidente** a las
11:12:59 UTC (12:12:59 en Madrid), observado en la consola:
`0.oftay3sr3d7f`, referencia `crm-mail-test-20261204-task36e880df`.
La política temporal se deshabilitó y eliminó después de comprobar el incidente;
quedan solo las seis políticas operativas. Los logs de prueba se conservan como evidencia
pasiva; no pueden volver a activar ninguna política existente.

Esto demuestra generación del aviso configurado para el canal de Mar, **no entrega
confirmada ni lectura**. La consulta de `notification_channel_events` no devolvió eventos
ni errores; no existe un recibo SMTP o ID de mensaje disponible en estas herramientas.
No se accedió a su buzón, no se envió desde Gmail ni se leyó, renovó o alteró el token real
durante esta prueba. La confirmación de Mar sigue pendiente y no se debe repetir el correo.

### Hallazgo y corrección de la alerta inicial de ausencia

Al revisar el historial se detectó un incidente ajeno a la prueba:
`0.oftaryvidyz4`, abierto a las 11:05:31 UTC por la política de ausencia. No era revocación.
La consulta de las 11:00 UTC precedía a la primera ejecución válida de las
11:00:37 UTC y devolvía ausencia aunque la consulta actual no. Esto es compatible
con un desfase de la evaluación horaria inicial; la validación en tiempo real antes
de activar no bastó para evitar esa falsa alarma.
No se dispone de confirmación de recepción de ese posible aviso adicional a Mar.

Se corrigió la política desplegada y su generador con una condición de arranque
`and on() (vector(time()) >= 1796385660)`, dejando un intervalo horario completo
y margen de ingestión desde la primera comprobación válida, hasta las 12:01 UTC. La regla sigue habilitada; se añadió una pausa temporal exclusiva
para ella hasta el **4 de diciembre a las 12:01 UTC (13:01 Madrid)**, que termina sola
cuando la siguiente evaluación horaria ya contiene la ejecución. ID de pausa:
`107340885507406902418623468487851196610`. Las otras cinco políticas, el canal y Scheduler
permanecen habilitados. El cierre manual del incidente no fue admitido mientras su estado
evaluado seguía activo; la pausa solicita su cierre según el comportamiento de Monitoring.
No se envió un segundo correo de corrección: solo estaba autorizada una prueba.
