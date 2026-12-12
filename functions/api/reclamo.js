/**
 * Cloudflare Pages Function: POST /api/reclamo
 *
 * Libro de Reclamaciones virtual (Perú, D.S. N.º 011-2011-PCM y modificatorias).
 * - Mismas capas de seguridad que /api/lead.
 * - Genera un código de hoja (LR-AAAAMMDD-XXXXXX) y envía la hoja completa:
 *     · a MAIL_TO (o RECLAMOS_TO si existe), para registrarla y responder;
 *     · a la persona consumidora, como constancia en soporte duradero.
 * - Opcional: guarda la hoja en Supabase (SUPABASE_RECLAMOS_TABLE).
 * Si ninguno de los dos correos sale, responde con error para que la persona
 * pueda reintentar o usar otro canal: una hoja sin constancia no sirve.
 */
import {
  clean, oneLine, isYes, respond, guard, sendEmail, recipients,
  emailHTML, emailText, limaNow, saveToSupabase, EMAIL_RE, PHONE_RE
} from '../_shared/util.js';

const DOC_TYPES = ['DNI', 'Carné de extranjería', 'Pasaporte', 'RUC'];
const SERVICES = ['Entrenamiento Online', 'Nutrición + Entrenamiento', 'Entrenamiento Presencial', 'Otro / atención'];
const TYPES = ['Reclamo', 'Queja'];

function sheetCode() {
  const now = new Date();
  const lima = new Date(now.getTime() - 5 * 60 * 60 * 1000);
  const ymd = lima.toISOString().slice(0, 10).replace(/-/g, '');
  const rand = Array.from(crypto.getRandomValues(new Uint8Array(3))).map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  return 'LR-' + ymd + '-' + rand;
}

export async function onRequestPost(context) {
  const { request, env } = context;

  const checked = await guard(request, env);
  if (checked.error) {
    return checked.error;
  }
  if (checked.bot) {
    return respond(request, true, 200, 'Hoja registrada.');
  }
  const f = checked.fields;

  const d = {
    name: oneLine(f.name, 120),
    docType: oneLine(f.doc_type, 30),
    docNumber: oneLine(f.doc_number, 20),
    address: oneLine(f.address, 200),
    email: oneLine(f.email, 254),
    phone: oneLine(f.phone, 30),
    guardian: oneLine(f.guardian, 120),
    service: oneLine(f.service, 60),
    amount: oneLine(f.amount, 30),
    type: oneLine(f.type, 10),
    detail: clean(f.detail, 3000),
    request: clean(f.request, 2000),
    privacy: isYes(f.privacy)
  };

  const errors = [];
  if (d.name.length < 2) errors.push('nombre');
  if (!DOC_TYPES.includes(d.docType)) errors.push('tipo de documento');
  if (!/^[A-Za-z0-9-]{5,20}$/.test(d.docNumber)) errors.push('número de documento');
  if (d.address.length < 5) errors.push('domicilio');
  if (!EMAIL_RE.test(d.email)) errors.push('correo');
  if (!PHONE_RE.test(d.phone)) errors.push('teléfono');
  if (!SERVICES.includes(d.service)) errors.push('servicio');
  if (!TYPES.includes(d.type)) errors.push('tipo de reclamación');
  if (d.detail.length < 10) errors.push('detalle');
  if (d.request.length < 5) errors.push('pedido');
  if (!d.privacy) errors.push('declaración y autorización de datos');
  if (errors.length) {
    return respond(request, false, 422, 'Revisa: ' + errors.join(', ') + '.');
  }

  const code = sheetCode();
  const when = limaNow();
  const provider = env.PROVIDER_LEGAL_NAME || 'Maye Torres Fit';
  const providerId = env.PROVIDER_RUC || '';
  const providerAddress = env.PROVIDER_ADDRESS || '';

  const rows = [
    ['N.º de hoja', code],
    ['Fecha (Lima)', when],
    ['Proveedor', provider + (providerId ? ' · RUC ' + providerId : '')],
    ['Domicilio del proveedor', providerAddress],
    ['Consumidor/a', d.name],
    ['Documento', d.docType + ' ' + d.docNumber],
    ['Domicilio', d.address],
    ['Correo', d.email],
    ['Teléfono', d.phone],
    ['Madre, padre o apoderado', d.guardian],
    ['Servicio contratado', d.service],
    ['Monto reclamado', d.amount],
    ['Tipo', d.type],
    ['Detalle', d.detail],
    ['Pedido', d.request]
  ];
  const legalNote = 'El proveedor deberá dar respuesta al reclamo o queja en un plazo no mayor a quince (15) días hábiles improrrogables. ' +
    'La formulación del reclamo no impide acudir a otras vías de solución de controversias ni es requisito previo para interponer una denuncia ante el INDECOPI.';

  const internal = String(env.RECLAMOS_TO || '').trim() ? String(env.RECLAMOS_TO).split(',').map((s) => s.trim()).filter((s) => EMAIL_RE.test(s)) : recipients(env);

  const sends = [];
  if (internal.length) {
    sends.push(sendEmail(env, {
      to: internal,
      replyTo: d.email,
      subject: '[Libro de Reclamaciones] ' + d.type + ' ' + code + ' · ' + d.name,
      text: emailText('Nueva hoja del Libro de Reclamaciones', rows, legalNote),
      html: emailHTML('Nueva hoja del Libro de Reclamaciones', 'Responde a la persona consumidora en un plazo máximo de 15 días hábiles.', rows, legalNote),
      idempotencyKey: 'lr-int-' + code
    }));
  }
  sends.push(sendEmail(env, {
    to: [d.email],
    replyTo: internal[0],
    subject: 'Constancia de tu hoja de reclamación ' + code + ' · ' + provider,
    text: emailText('Hemos registrado tu hoja de reclamación', rows, legalNote),
    html: emailHTML('Hemos registrado tu hoja de reclamación', 'Guarda este correo como constancia. Te responderemos a esta dirección.', rows, legalNote),
    idempotencyKey: 'lr-copy-' + code
  }));

  const results = await Promise.allSettled(sends);
  const delivered = results.filter((r) => r.status === 'fulfilled').length;
  results.forEach((r) => {
    if (r.status === 'rejected') {
      console.error('reclamo:', r.reason && r.reason.message ? r.reason.message : r.reason);
    }
  });

  if (env.SUPABASE_RECLAMOS_TABLE) {
    await saveToSupabase(env, env.SUPABASE_RECLAMOS_TABLE, {
      codigo: code,
      tipo: d.type,
      nombre: d.name,
      documento: d.docType + ' ' + d.docNumber,
      domicilio: d.address,
      email: d.email,
      telefono: d.phone,
      apoderado: d.guardian || null,
      servicio: d.service,
      monto: d.amount || null,
      detalle: d.detail,
      pedido: d.request
    });
  }

  if (delivered === 0) {
    return respond(request, false, 502, 'No pudimos registrar la hoja en este momento. Inténtalo de nuevo o escríbenos por WhatsApp al +51 923 659 476.');
  }

  return respond(request, true, 200, 'Hoja registrada con el número ' + code + '. Te enviamos una copia a tu correo.');
}

export async function onRequestGet() {
  return new Response('Método no permitido', { status: 405, headers: { Allow: 'POST' } });
}
