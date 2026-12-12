/*!
 * form.js — Envío progresivo de formularios con data-aw-form.
 * - Rellena el campo oculto "ts" (trampa de tiempo) al cargar.
 * - Envía por fetch con Accept: application/json y muestra el resultado en [data-form-status].
 * - Si la respuesta trae "redirect" (enlace de WhatsApp), lleva a la clienta allí tras el envío.
 * - Sin JavaScript, el formulario se envía normalmente y la función responde con redirección.
 */
(function () {
  'use strict';

  function setStatus(form, msg, ok) {
    var out = form.querySelector('[data-form-status]');
    if (!out) { return; }
    out.textContent = msg;
    out.setAttribute('data-state', ok ? 'ok' : 'error');
  }

  function markInvalid(form) {
    var firstInvalid = null;
    form.querySelectorAll('input, textarea, select').forEach(function (field) {
      if (field.name === 'website' || field.type === 'hidden' || field.name === 'cf-turnstile-response') { return; }
      var valid = field.checkValidity();
      field.setAttribute('aria-invalid', valid ? 'false' : 'true');
      if (!valid && !firstInvalid) { firstInvalid = field; }
    });
    return firstInvalid;
  }

  function resetCaptcha(form) {
    var widget = form.querySelector('.cf-turnstile');
    if (widget && window.turnstile && typeof window.turnstile.reset === 'function') {
      try { window.turnstile.reset(widget); } catch (e) { window.turnstile.reset(); }
    }
  }

  function isSafeRedirect(url) {
    if (typeof url !== 'string') { return false; }
    return /^https:\/\/(wa\.me|api\.whatsapp\.com)\//.test(url) || /^\/(?!\/)/.test(url);
  }

  function bind(form) {
    var ts = form.querySelector('input[name="ts"]');
    if (ts) { ts.value = String(Date.now()); }
    var submit = form.querySelector('[type="submit"]');
    var submitNodes = submit ? Array.prototype.map.call(submit.childNodes, function (n) { return n.cloneNode(true); }) : [];
    function restoreSubmit() {
      if (!submit) { return; }
      submit.disabled = false;
      submit.replaceChildren.apply(submit, submitNodes.map(function (n) { return n.cloneNode(true); }));
    }

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var invalid = markInvalid(form);
      if (invalid) {
        setStatus(form, 'Revisa los campos marcados.', false);
        invalid.focus();
        return;
      }
      var token = form.querySelector('input[name="cf-turnstile-response"]');
      if (form.querySelector('.cf-turnstile') && (!token || !token.value)) {
        setStatus(form, 'Completa la verificación de seguridad antes de enviar.', false);
        return;
      }
      var hp = form.querySelector('input[name="website"]');
      if (hp && hp.value) {
        setStatus(form, 'Enviado.', true);
        form.reset();
        return;
      }
      if (submit) {
        submit.disabled = true;
        submit.textContent = 'Enviando…';
      }
      setStatus(form, 'Enviando…', true);

      fetch(form.action, {
        method: 'POST',
        body: new FormData(form),
        headers: { Accept: 'application/json' },
        credentials: 'same-origin'
      }).then(function (res) {
        return res.json().catch(function () { return { ok: false, message: 'Respuesta no válida del servidor.' }; });
      }).then(function (data) {
        setStatus(form, data.message || (data.ok ? 'Enviado.' : 'No se pudo enviar.'), !!data.ok);
        if (data.ok && isSafeRedirect(data.redirect)) {
          if (submit) { submit.textContent = 'Abriendo WhatsApp…'; }
          window.setTimeout(function () { window.location.assign(data.redirect); }, 700);
          return;
        }
        if (data.ok) {
          form.reset();
          if (ts) { ts.value = String(Date.now()); }
        }
        resetCaptcha(form);
        restoreSubmit();
      }).catch(function () {
        setStatus(form, 'Sin conexión. Inténtalo de nuevo en un momento.', false);
        resetCaptcha(form);
        restoreSubmit();
      });
    });
  }

  function init() {
    document.querySelectorAll('form[data-aw-form]').forEach(bind);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
