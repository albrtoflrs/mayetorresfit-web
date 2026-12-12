/**
 * Utilidades compartidas por las Pages Functions (/api/lead y /api/reclamo).
 * Este módulo no exporta manejadores onRequest*, así que no crea ninguna ruta.
 */

export const MAX_BODY_BYTES = 16 * 1024;
export const MIN_FILL_MS = 3000;
export const MAX_FILL_MS = 24 * 60 * 60 * 1000;
export const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[A-Za-z]{2,}$/;
export const PHONE_RE = /^[+()\d\s.-]{6,30}$/;
const YES = ['on', 'true', '1', 'yes', 'si', 'sí'];

export function clean(value, max) {
  return String(value == null ? '' : value)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, max);
}

export function oneLine(value, max) {
  return clean(value, max).replace(/[\r\n]+/g, ' ');
}

export function isYes(value) {
  return YES.includes(String(value || '').toLowerCase());
}

export function escapeHTML(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;');
}

export function wantsJson(request) {
  return (request.headers.get('Accept') || '').includes('application/json');
}

/**
 * Respuesta JSON para fetch o redirección 303 para envíos sin JavaScript.
 * extra.redirect: destino tras el éxito (p. ej. WhatsApp).
 */
export function respond(request, ok, status, message, extra) {
  const data = Object.assign({ ok, message }, extra || {});
  if (wantsJson(request)) {
    return new Response(JSON.stringify(data), {
      status,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
    });
  }
  const fallback = ok ? '/?enviado=1' : '/?error=1';
  const target = ok && data.redirect ? data.redirect : fallback;
  return Response.redirect(new URL(target, request.url).toString(), 303);
}

export async function readForm(request) {
  const type = (request.headers.get('Content-Type') || '').toLowerCase();
  const raw = await request.arrayBuffer();
  if (raw.byteLength > MAX_BODY_BYTES) {
    return { tooLarge: true };
  }
  if (type.includes('application/json')) {
    const data = JSON.parse(new TextDecoder().decode(raw));
    return { fields: data && typeof data === 'object' ? data : {} };
  }
  const rebuilt = new Request(request.url, { method: 'POST', headers: { 'Content-Type': type }, body: raw });
  const form = await rebuilt.formData();
  const fields = {};
  for (const [k, v] of form.entries()) {
    if (typeof v === 'string') {
      fields[k] = v;
    }
  }
  return { fields };
}

/** Comprueba origen, tamaño, honeypot, trampa de tiempo y Turnstile. */
export async function guard(request, env) {
  const url = new URL(request.url);
  const origin = request.headers.get('Origin');
  if (origin && origin !== url.origin) {
    return { error: respond(request, false, 403, 'Origen no permitido.') };
  }

  let parsed;
  try {
    parsed = await readForm(request);
  } catch (e) {
    return { error: respond(request, false, 400, 'Formulario no válido.') };
  }
  if (parsed.tooLarge) {
    return { error: respond(request, false, 413, 'El mensaje es demasiado largo.') };
  }
  const f = parsed.fields;

  if (clean(f.website, 200) !== '') {
    return { bot: true, fields: f };
  }

  const ts = Number(f.ts);
  const elapsed = Date.now() - ts;
  if (!Number.isFinite(ts) || elapsed < MIN_FILL_MS || elapsed > MAX_FILL_MS) {
    return { error: respond(request, false, 400, 'No se pudo validar el envío. Recarga la página e inténtalo de nuevo.') };
  }

  const ip = request.headers.get('CF-Connecting-IP') || '';
  let captcha;
  try {
    captcha = await verifyTurnstile(clean(f['cf-turnstile-response'], 2048), ip, env);
  } catch (e) {
    captcha = { ok: false, reason: 'network' };
  }
  if (!captcha.ok) {
    console.warn('turnstile:', captcha.reason);
    return { error: respond(request, false, 400, 'No se pudo verificar que eres una persona. Inténtalo de nuevo.') };
  }
  return { fields: f };
}

export async function verifyTurnstile(token, ip, env) {
  if (!env.TURNSTILE_SECRET_KEY) {
    return { ok: false, reason: 'missing-secret' };
  }
  if (!token) {
    return { ok: false, reason: 'missing-token' };
  }
  const body = new FormData();
  body.append('secret', env.TURNSTILE_SECRET_KEY);
  body.append('response', token);
  if (ip) {
    body.append('remoteip', ip);
  }
  body.append('idempotency_key', crypto.randomUUID());
  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body });
  const outcome = await res.json();
  if (!outcome.success) {
    return { ok: false, reason: (outcome['error-codes'] || []).join(',') || 'failed' };
  }
  if (env.ALLOWED_HOSTNAME && outcome.hostname !== env.ALLOWED_HOSTNAME) {
    return { ok: false, reason: 'hostname-mismatch' };
  }
  return { ok: true };
}

/**
 * Envía un correo con la API de Resend.
 * msg: { to: string[], subject, text, html, replyTo?, idempotencyKey? }
 */
export async function sendEmail(env, msg) {
  if (!env.RESEND_API_KEY || !env.MAIL_FROM) {
    throw new Error('Faltan RESEND_API_KEY o MAIL_FROM');
  }
  const headers = {
    Authorization: 'Bearer ' + env.RESEND_API_KEY,
    'Content-Type': 'application/json'
  };
  if (msg.idempotencyKey) {
    headers['Idempotency-Key'] = msg.idempotencyKey;
  }
  const payload = {
    from: env.MAIL_FROM,
    to: msg.to,
    subject: msg.subject,
    text: msg.text,
    html: msg.html
  };
  if (msg.replyTo) {
    payload.reply_to = msg.replyTo;
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload)
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error('Resend respondió ' + res.status + ' ' + detail.slice(0, 200));
  }
  return res.json().catch(() => ({}));
}

/** Lista de destinatarios desde MAIL_TO ("a@x.com, b@y.com"). */
export function recipients(env) {
  return String(env.MAIL_TO || '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => EMAIL_RE.test(s));
}

/** Plantilla HTML sencilla y compatible con clientes de correo: tabla de pares etiqueta/valor. */
export function emailHTML(title, intro, rows, footer) {
  const trs = rows
    .map(([k, v]) => (
      '<tr><td style="padding:10px 12px;border-bottom:1px solid #eee;color:#5a4c53;font-size:13px;width:38%;vertical-align:top">' +
      escapeHTML(k) +
      '</td><td style="padding:10px 12px;border-bottom:1px solid #eee;color:#1b1418;font-size:15px;vertical-align:top;white-space:pre-wrap">' +
      escapeHTML(v || '—') +
      '</td></tr>'
    ))
    .join('');
  return (
    '<!doctype html><html lang="es"><body style="margin:0;background:#f5f0eb;font-family:Arial,Helvetica,sans-serif">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f0eb;padding:24px 0"><tr><td align="center">' +
    '<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:14px;overflow:hidden">' +
    '<tr><td style="background:#0e0b0d;padding:22px 24px;color:#ffffff;font-size:20px;font-family:Georgia,serif">Maye Torres <span style="color:#fa78a4;font-style:italic">Fit</span></td></tr>' +
    '<tr><td style="padding:24px 24px 8px"><h1 style="margin:0 0 8px;font-size:22px;color:#1b1418;font-family:Georgia,serif;font-weight:normal">' + escapeHTML(title) + '</h1>' +
    '<p style="margin:0;color:#5a4c53;font-size:14px;line-height:1.5">' + escapeHTML(intro) + '</p></td></tr>' +
    '<tr><td style="padding:8px 12px 16px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">' + trs + '</table></td></tr>' +
    (footer ? '<tr><td style="padding:0 24px 24px;color:#5a4c53;font-size:13px;line-height:1.5">' + footer + '</td></tr>' : '') +
    '</table></td></tr></table></body></html>'
  );
}

export function emailText(title, rows, footerText) {
  return [title, ''].concat(rows.map(([k, v]) => k + ': ' + (v || '—'))).concat(footerText ? ['', footerText] : []).join('\n');
}

/** Fecha legible en hora de Lima. */
export function limaNow() {
  return new Intl.DateTimeFormat('es-PE', {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: 'America/Lima'
  }).format(new Date());
}

/**
 * Inserta una fila en una tabla de Supabase (opcional). Solo se ejecuta si existen
 * SUPABASE_URL y SUPABASE_SECRET_KEY. Devuelve true/false sin lanzar errores.
 */
export async function saveToSupabase(env, table, row) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY || !table) {
    return false;
  }
  try {
    const base = env.SUPABASE_URL.replace(/\/+$/, '').replace(/\/rest\/v1$/, '');
    const headers = {
      apikey: env.SUPABASE_SECRET_KEY,
      'Content-Type': 'application/json',
      Prefer: 'return=minimal'
    };
    // Las claves nuevas (sb_secret_…) van solo en "apikey"; las antiguas (JWT) también como Bearer.
    if (!env.SUPABASE_SECRET_KEY.startsWith('sb_')) {
      headers.Authorization = 'Bearer ' + env.SUPABASE_SECRET_KEY;
    }
    const res = await fetch(base + '/rest/v1/' + encodeURIComponent(table), {
      method: 'POST',
      headers,
      body: JSON.stringify(row)
    });
    if (!res.ok) {
      console.error('supabase:', res.status, (await res.text().catch(() => '')).slice(0, 200));
      return false;
    }
    return true;
  } catch (e) {
    console.error('supabase:', e.message);
    return false;
  }
}
