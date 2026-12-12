/**
 * Cloudflare Pages Function: POST /api/lead
 *
 * Ficha de inscripción → correo con Resend a Maye → enlace de WhatsApp para la clienta.
 *
 * 1. Mismo origen, tamaño máximo, honeypot, trampa de tiempo y Turnstile (functions/_shared/util.js).
 * 2. Valida los campos y toma el plan del catálogo del servidor (data/content.json),
 *    nunca el precio que envía el navegador.
 * 3. Envía a MAIL_TO un correo con los datos de la clienta (responder = correo de la clienta).
 * 4. Opcional: copia de confirmación a la clienta (SEND_CLIENT_COPY=1) y guardado en Supabase.
 * 5. Devuelve { ok, message, redirect } con el enlace de WhatsApp. Si el correo falla,
 *    igualmente se abre WhatsApp para no perder a la clienta, y el fallo queda en los logs.
 *
 * Variables (Settings → Variables and Secrets del proyecto de Pages): ver .env.example.
 */
import {
  clean, oneLine, isYes, respond, guard, sendEmail, recipients,
  emailHTML, emailText, limaNow, saveToSupabase, escapeHTML, EMAIL_RE, PHONE_RE
} from '../_shared/util.js';

const FALLBACK_PLANS = [
  { id: 'online', name: 'Entrenamiento Online', price: '$60', period: '/ mes', whatsappMessage: '¡Hola Maye! Soy {nombre}. Acabo de enviar mi ficha en tu web y quiero comenzar con el plan *Entrenamiento Online ($60/mes)*. ¿Cuáles son los siguientes pasos?' },
  { id: 'integral', name: 'Nutrición + Entrenamiento', price: '$85', period: '/ mes', whatsappMessage: '¡Hola Maye! Soy {nombre}. Acabo de enviar mi ficha en tu web y elegí el plan *Nutrición + Entrenamiento ($85/mes)*. ¿Cómo coordinamos la evaluación inicial?' },
  { id: 'presencial', name: 'Entrenamiento Presencial', price: '$200', period: '/ mes', whatsappMessage: '¡Hola Maye! Soy {nombre}. Acabo de enviar mi ficha en tu web para el plan *Entrenamiento Presencial ($200/mes)*. ¿Qué horarios tienes disponibles?' }
];

const GOALS = [
  'Aumento de masa muscular / glúteos',
  'Pérdida de grasa y definición',
  'Recomposición corporal integral',
  'Fuerza y técnica'
];

async function loadCatalog(context) {
  try {
    const { request, env } = context;
    if (env.ASSETS && typeof env.ASSETS.fetch === 'function') {
      const res = await env.ASSETS.fetch(new URL('/data/content.json', request.url));
      if (res.ok) {
        const data = await res.json();
        const plans = Array.isArray(data.plans) ? data.plans.filter((p) => p && p.id && p.name) : [];
        const wa = data.contact && /^\d{8,15}$/.test(String(data.contact.whatsappNumber || '')) ? String(data.contact.whatsappNumber) : null;
        if (plans.length) {
          return { plans, whatsapp: wa };
        }
      }
    }
  } catch (e) {
    console.warn('lead: catálogo por defecto', e.message);
  }
  return { plans: FALLBACK_PLANS, whatsapp: null };
}

function whatsappLink(number, plan, name) {
  const firstName = name.split(/\s+/)[0] || name;
  const template = plan.whatsappMessage || ('¡Hola Maye! Soy {nombre}. Quiero comenzar con el plan *' + plan.name + '*. ¿Cuáles son los siguientes pasos?');
  const text = String(template).replace(/\{nombre\}/g, firstName);
  return 'https://wa.me/' + number + '?text=' + encodeURIComponent(text);
}

export async function onRequestPost(context) {
  const { request, env } = context;

  const checked = await guard(request, env);
  if (checked.error) {
    return checked.error;
  }

  const catalog = await loadCatalog(context);
  const waNumber = (env.WHATSAPP_NUMBER && /^\d{8,15}$/.test(env.WHATSAPP_NUMBER)) ? env.WHATSAPP_NUMBER : (catalog.whatsapp || '51923659476');
  const f = checked.fields;

  const data = {
    planId: oneLine(f.plan, 20),
    name: oneLine(f.name, 100),
    email: oneLine(f.email, 254),
    phone: oneLine(f.phone, 30),
    goal: oneLine(f.goal, 80),
    weight: oneLine(f.weight, 20),
    message: clean(f.message, 1500),
    privacy: isYes(f.privacy),
    health: isYes(f.health)
  };
  const plan = catalog.plans.find((p) => p.id === data.planId);

  // Un bot que rellenó el honeypot recibe un éxito simulado y no se envía nada.
  if (checked.bot) {
    return respond(request, true, 200, '¡Listo! Te llevamos a WhatsApp…', { redirect: 'https://wa.me/' + waNumber });
  }

  const errors = [];
  if (!plan) errors.push('plan');
  if (data.name.length < 2) errors.push('nombre');
  if (!EMAIL_RE.test(data.email)) errors.push('correo');
  if (!PHONE_RE.test(data.phone)) errors.push('WhatsApp');
  if (!GOALS.includes(data.goal)) errors.push('objetivo');
  if (!data.privacy) errors.push('aceptación de la política de privacidad');
  if (data.weight && !data.health) errors.push('autorización de datos de salud (por el peso)');
  if (errors.length) {
    return respond(request, false, 422, 'Revisa: ' + errors.join(', ') + '.');
  }

  // Sin autorización expresa no se conserva información de salud.
  const weight = data.health ? data.weight : '';
  // Los comentarios son texto libre que la clienta decide enviar; si no autorizó datos de salud, se avisa a Maye.
  const notes = data.message && !data.health ? data.message + '\n(Sin autorización de datos de salud: no conserves información médica de este mensaje.)' : data.message;
  const planLabel = plan.name + ' (' + plan.price + ' ' + (plan.period || '') + ')';
  const when = limaNow();
  const waClient = 'https://wa.me/' + data.phone.replace(/[^\d]/g, '');

  const rows = [
    ['Nombre', data.name],
    ['Correo', data.email],
    ['WhatsApp', data.phone],
    ['Plan', planLabel],
    ['Objetivo', data.goal],
    ['Peso actual', weight],
    ['Comentarios', notes],
    ['Consentimiento privacidad', 'Sí'],
    ['Consentimiento datos de salud', data.health ? 'Sí' : 'No'],
    ['Fecha (Lima)', when]
  ];

  const tasks = [];
  const to = recipients(env);

  if (to.length) {
    tasks.push(sendEmail(env, {
      to,
      replyTo: data.email,
      subject: 'Nueva alumna: ' + data.name + ' · ' + plan.name,
      text: emailText('Nueva ficha de inscripción desde la web', rows, 'Escríbele por WhatsApp: ' + waClient),
      html: emailHTML(
        'Nueva ficha de inscripción',
        data.name + ' acaba de enviar su ficha y se le ha abierto WhatsApp para escribirte.',
        rows,
        '<a href="' + escapeHTML(waClient) + '" style="display:inline-block;background:#fa78a4;color:#0e0b0d;padding:12px 18px;border-radius:999px;text-decoration:none;font-weight:bold">Escribirle por WhatsApp</a>'
      ),
      idempotencyKey: 'lead-' + (f.ts || '') + '-' + data.email
    }).then(() => 'email-ok'));
  } else {
    console.error('lead: falta MAIL_TO; no se envía correo');
  }

  if (isYes(env.SEND_CLIENT_COPY)) {
    const clientRows = [['Plan', planLabel], ['Objetivo', data.goal], ['Fecha', when]];
    tasks.push(sendEmail(env, {
      to: [data.email],
      replyTo: to[0],
      subject: 'Recibí tu ficha, ' + data.name.split(/\s+/)[0] + ' · Maye Torres Fit',
      text: emailText('¡Gracias por tu interés! Recibí tu ficha y te escribo por WhatsApp para coordinar los siguientes pasos.', clientRows, 'Si no pediste esto, ignora este correo.'),
      html: emailHTML(
        '¡Recibí tu ficha!',
        'Gracias por confiar en mí. Te escribo por WhatsApp para coordinar tu evaluación inicial.',
        clientRows,
        'Si no enviaste esta solicitud, ignora este correo. Política de privacidad en la web.'
      ),
      idempotencyKey: 'lead-copy-' + (f.ts || '') + '-' + data.email
    }).then(() => 'copy-ok'));
  }

  if (env.SUPABASE_URL && env.SUPABASE_SECRET_KEY) {
    tasks.push(saveToSupabase(env, env.SUPABASE_TABLE || 'MayeTorresFit', {
      Nombre: data.name,
      Email: data.email,
      Telefono: data.phone,
      'Peso actual': weight || null,
      Objetivo: data.goal,
      Plan: planLabel
    }).then((ok) => (ok ? 'db-ok' : 'db-fail')));
  }

  const results = await Promise.allSettled(tasks);
  results.forEach((r) => {
    if (r.status === 'rejected') {
      console.error('lead:', r.reason && r.reason.message ? r.reason.message : r.reason);
    }
  });

  return respond(request, true, 200, '¡Listo, ' + data.name.split(/\s+/)[0] + '! Te llevamos a WhatsApp…', {
    redirect: whatsappLink(waNumber, plan, data.name)
  });
}

export async function onRequestGet() {
  return new Response('Método no permitido', { status: 405, headers: { Allow: 'POST' } });
}
