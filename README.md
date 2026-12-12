# Maye Torres Fit · web

Rediseño completo de la web de Maye Torres Fit (el repositorio original `mayetorresfit` queda intacto).
HTML, CSS y JavaScript nativos, sin compilación: se edita desde GitHub en el móvil y se publica en Cloudflare Pages.

## Qué cambia respecto a la web anterior

| Antes | Ahora |
|---|---|
| Tailwind por CDN, Google Fonts y Material Symbols cargados desde terceros | CSS propio y fuentes auto-alojadas (más rápido y sin enviar la IP a Google) |
| Portada con foto | Portada a pantalla completa con vídeo de fondo, cristal (glassmorphism) y formulario en píldora |
| Formulario guardaba en Supabase **desde el navegador** con la clave pública y llamaba a un webhook de n8n | El navegador solo habla con `/api/lead`; el servidor valida, envía el correo con **Resend** y (opcional) guarda en Supabase con la clave secreta |
| reCAPTCHA v2 comprobado solo en el navegador | Cloudflare Turnstile verificado en el servidor + honeypot + trampa de tiempo |
| Inicio de sesión con Google/Apple/contraseña que no hacía nada | Eliminado (pedía contraseñas sin guardarlas en ningún sitio) |
| Formulario de reseñas que se pintaba con `innerHTML` (XSS) y no se guardaba | Eliminado; los testimonios quedan como contenido |
| Enlaces legales vacíos (`#`) | Aviso legal, privacidad (Ley 29733), cookies, términos, accesibilidad y **Libro de Reclamaciones virtual** |
| Imágenes JPG de 70-180 KB con nombres que no coincidían (`maye-npc.jpg` vs `⁠maye-npc.JPG`) | WebP responsive con `srcset` |

## Estructura

```
/
├── index.html                    Portada, sobre mí, método, planes, pasos, testimonios, llamada final
├── inscripcion.html              Ficha → correo a Maye (Resend) → WhatsApp
├── libro-de-reclamaciones.html   Hoja de reclamación → correo a Maye y constancia a la clienta
├── aviso-legal.html · privacidad.html · cookies.html · terminos.html · accesibilidad.html · 404.html
├── _headers                      Cabeceras de seguridad y CSP
├── robots.txt · sitemap.xml · site.webmanifest · favicon.ico · apple-touch-icon.png
├── .env.example                  Variables que hay que crear en Cloudflare (sin valores)
├── data/content.json             Precios, mensajes de WhatsApp y contacto (editable)
├── assets/css/styles.css         Variables de marca al principio
├── assets/js/main.js             Menú, vídeo, animaciones, preselección de plan
├── assets/js/form.js             Envío de formularios y salto a WhatsApp
├── assets/js/content-loader.js   Aplica data/content.json a la página
├── assets/fonts/                 Instrument Serif, Big Shoulders, Inter (OFL)
├── assets/img/ · assets/video/   Fotos WebP, logo, imagen para redes y vídeo de portada
└── functions/
    ├── _shared/util.js           Seguridad, Resend, Supabase y plantilla de correo
    └── api/lead.js · api/reclamo.js
```

## Cómo funciona el envío a Resend + WhatsApp

1. La clienta elige plan y rellena la ficha en `/inscripcion.html` (si viene de la portada, el plan y el correo llegan ya marcados).
2. `form.js` envía la ficha a `/api/lead`.
3. La función comprueba Turnstile, honeypot y tiempo, valida los campos y toma el plan y el precio de `data/content.json` (no se fía del navegador).
4. Envía a `MAIL_TO` un correo con nombre, correo, WhatsApp, plan, objetivo, peso (solo si autorizó datos de salud), comentarios y fecha en hora de Lima, con botón para escribirle por WhatsApp. Responder al correo contesta a la clienta.
5. Si `SEND_CLIENT_COPY=1`, la clienta recibe también una confirmación.
6. Si `SUPABASE_URL` y `SUPABASE_SECRET_KEY` existen, guarda la fila en la tabla `MayeTorresFit` (mismas columnas que antes).
7. Devuelve el enlace `wa.me` con el mensaje del plan y el nombre de la clienta, y el navegador lo abre. Si Resend fallara, igualmente se abre WhatsApp para no perder a la clienta y el error queda en los registros de Cloudflare.

## Publicar en Cloudflare Pages desde el móvil

1. Entra en dash.cloudflare.com → **Workers & Pages → Create → Pages → Connect to Git** y elige `mayetorresfit-web`.
2. Framework preset: **None**. Build command: vacío. Build output directory: `/`.
3. **Settings → Variables and Secrets**: crea las variables de `.env.example` (las marcadas (S) como *Secret*). Vuelve a desplegar.
4. **Custom domains**: añade tu dominio y sustituye `{{DOMINIO}}` en los HTML, `robots.txt`, `sitemap.xml` y `data/content.json` (en GitHub web: abre el archivo → lápiz → editar).
5. Opcional: en **Security → WAF → Rate limiting** limita `/api/*` a unas 10 peticiones por minuto por IP.

### Turnstile (antibots)
Cloudflare → **Turnstile → Add widget** → dominio de la web y `*.pages.dev`. Copia la **site key** en lugar de `{{TURNSTILE_SITE_KEY}}` en `inscripcion.html` y `libro-de-reclamaciones.html`, y la **secret key** como variable secreta `TURNSTILE_SECRET_KEY`. Sin estas claves el formulario no se envía.

### Resend
1. resend.com → **Domains → Add domain** → añade en el DNS los registros SPF, DKIM (y recomendado DMARC) que indica.
2. **API Keys → Create** con permiso *Sending access* → variable secreta `RESEND_API_KEY`.
3. `MAIL_FROM` debe usar el dominio verificado, por ejemplo `Maye Torres Fit <web@tudominio.com>`. `MAIL_TO` es el correo de Maye.
4. Ya no hace falta el flujo de n8n: puedes desactivar el webhook `Clientsupabase`.

### Supabase (opcional)
Si quieres seguir guardando las fichas: Supabase → **Project Settings → API Keys → Secret key** → `SUPABASE_SECRET_KEY`. Activa **Row Level Security** en la tabla `MayeTorresFit` y **elimina cualquier política que permita insertar o leer con la clave pública**: la web ya no la usa.

### Después de publicar
- Envía `https://tudominio/sitemap.xml` en Google Search Console.
- Prueba la ficha con tu propio correo y revisa que llegue el email y se abra WhatsApp.

## Editar contenido sin tocar código
- **Precios y mensajes de WhatsApp**: `data/content.json` → `plans`. La web y el correo los leen de ahí (`{nombre}` se sustituye por el nombre de la clienta). Si cambias un precio, cámbialo también en `terminos.html`.
- **Colores y tipografías**: variables al principio de `assets/css/styles.css`.
- **Vídeo de portada**: el actual se generó a partir de la foto de competición. Para usar un vídeo real, sube `assets/video/hero-720.mp4` y `hero-720.webm` (8-15 s, sin audio, 1280×720, < 2 MB) y `assets/img/hero-poster.webp`.

## Datos pendientes de completar

| Marcador | Dónde | Qué poner |
|---|---|---|
| `{{DOMINIO}}` | HTML, robots, sitemap, content.json | Dominio definitivo, sin `https://` |
| `{{TURNSTILE_SITE_KEY}}` | inscripcion.html, libro-de-reclamaciones.html | Clave de sitio de Turnstile |
| `{{TITULAR_NOMBRE}}` | Legales, libro, content.json | Nombre completo o razón social |
| `{{TITULAR_NIF}}` | Legales, libro, content.json | RUC (o DNI si no tiene RUC) |
| `{{TITULAR_DOMICILIO}}` | Legales, libro, content.json | Domicilio fiscal o comercial |
| `{{TITULAR_EMAIL}}` | Legales, content.json | Correo de contacto |
| `{{MONEDA}}` | terminos.html | Moneda de los precios (p. ej. dólares estadounidenses) |
| `{{POLITICA_REEMBOLSO}}` | terminos.html | Cuándo se devuelve el dinero |
| `{{HORAS_CANCELACION}}` | terminos.html | Antelación para reprogramar sesiones presenciales |
| `{{CIUDAD_TRIBUNALES_EMPRESAS}}` | terminos.html | Ciudad para clientes empresa |

Confirma además que los testimonios son de alumnas reales y que tienes su permiso para publicarlos.

---

## Auditoría Regulatoria, Permisos y Costos Operativos

Precios y límites consultados el 12 de diciembre de 2026.

### 1. Tipografías
| Fuente | Origen | Licencia | Uso comercial | Coste |
|---|---|---|---|---|
| Instrument Serif | Google Fonts vía Fontsource, auto-alojada | SIL OFL 1.1 | Sí | 0 |
| Big Shoulders | Google Fonts vía Fontsource, auto-alojada | SIL OFL 1.1 | Sí | 0 |
| Inter | Google Fonts vía Fontsource, auto-alojada | SIL OFL 1.1 | Sí | 0 |

La fuente "Askan Light" del prompt de referencia es comercial (Commercial Type) y la web que la servía no ofrece licencia, así que se sustituyó por Instrument Serif, de estilo parecido y libre.

### 2. Activos visuales
| Activo | Fuente | Restricciones |
|---|---|---|
| Fotos de Maye y logotipo | Propias | Confirmar derechos del fotógrafo del estudio y del evento NPC |
| Vídeo de portada | Generado a partir de la foto propia | Ninguna |
| Iconos | SVG propios dibujados para la web | Ninguna |

El vídeo del prompt de referencia pertenece a otro proyecto y no se usa.

### 3. Librerías
Ninguna librería de terceros en el navegador. Las plantillas de JavaScript son código propio.

### 4. Pagos
No hay pasarela de pago en la web: el pago se acuerda por WhatsApp. Si en el futuro se cobra online, usar enlaces de pago (Mercado Pago, Izipay, Stripe Payment Links) para que la tarjeta nunca pase por la web.

### 5. Hosting y servicios
| Servicio | Plan | Límite gratuito | Al superarlo | Coste estimado |
|---|---|---|---|---|
| Cloudflare Pages | Free | Archivos estáticos sin límite de ancho de banda | — | 0 |
| Pages Functions | Free | 100 000 peticiones/día compartidas con Workers | Las funciones fallan hasta medianoche UTC | 0 (Workers Paid desde 5 USD/mes) |
| Cloudflare Turnstile | Free | Gratuito | — | 0 |
| Resend | Free | 3000 correos/mes, 100/día | Se bloquean envíos hasta el día/mes siguiente | 0 (Pro 20 USD/mes, 50 000 correos) |
| Supabase (opcional) | Free | Proyecto gratuito; se pausa tras inactividad | Pausa del proyecto | 0 |
| Dominio | — | — | — | Según registrador |

Cada ficha usa 1 correo (2 si `SEND_CLIENT_COPY=1`); cada reclamo usa 2.

### 6. Obligaciones regulatorias detectadas (Perú)
| Norma | Estado |
|---|---|
| Ley 29733 y Reglamento D.S. 016-2024-JUS (vigente desde el 31-03-2025): consentimiento, deber de informar, datos sensibles (peso/salud) con consentimiento expreso separado | Cubierto en la web. **Acción**: inscribir el banco de datos de clientas en el Registro Nacional de Protección de Datos Personales (ANPD) y documentar las medidas de seguridad |
| Flujo transfronterizo (Cloudflare, Resend, Supabase en EE. UU.) | Informado en la política. **Acción**: comunicar el flujo a la ANPD si corresponde |
| Notificación de incidentes de seguridad a la ANPD (48 h, según magnitud) | **Acción** del titular si ocurre |
| Código de Protección y Defensa del Consumidor (Ley 29571): información de precios y condiciones | Cubierto en términos. **Acción**: completar moneda, reembolsos y cancelación |
| Libro de Reclamaciones virtual (D.S. 011-2011-PCM y modificatorias), respuesta en 15 días hábiles | Implementado con constancia por correo. **Acción**: responder cada hoja en plazo y conservarlas. Alternativa gratuita: el generador de Libro de Reclamaciones de INDECOPI |
| Comprobantes de pago (SUNAT) | Fuera de la web. **Acción**: emitir boleta o factura por cada mes cobrado |
| Accesibilidad (WCAG 2.1 AA como buena práctica) | Declaración publicada |

### 7. Coste operativo mensual estimado
- **Escenario base** (hasta ~90 fichas al día y menos de 3000 correos al mes): 0 USD + dominio.
- **Crecimiento** (más de 3000 correos al mes): Resend Pro 20 USD/mes. Cloudflare sigue gratis salvo tráfico muy alto en las funciones.

Los textos legales son una base profesional redactada para el Perú y deben revisarse con un abogado antes de publicar; no garantizan por sí solos el cumplimiento.
