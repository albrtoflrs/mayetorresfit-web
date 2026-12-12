/*!
 * main.js — Maye Torres Fit
 * - Marca <html class="js"> para los revelados (sin JS todo es visible).
 * - Menú desplegable de cristal: aria-expanded, cierre con Escape, clic fuera y foco gestionado.
 * - Cabecera más opaca al hacer scroll.
 * - Vídeo de portada: no se reproduce con prefers-reduced-motion o Save-Data; botón de pausa.
 * - Revelado al hacer scroll con IntersectionObserver.
 * - Inscripción: preselecciona el plan (?plan=) y el correo (?email=) que llegan en la URL.
 */
(function () {
  'use strict';

  document.documentElement.classList.add('js');

  function ready(fn) {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', fn, { once: true });
    } else {
      fn();
    }
  }

  function initMenu() {
    var toggle = document.querySelector('.menu-toggle');
    var menu = document.getElementById('site-menu');
    if (!toggle || !menu) { return; }

    function isOpen() { return toggle.getAttribute('aria-expanded') === 'true'; }

    function open() {
      menu.hidden = false;
      toggle.setAttribute('aria-expanded', 'true');
      toggle.setAttribute('aria-label', 'Cerrar menú');
      var first = menu.querySelector('a');
      if (first) { first.focus(); }
    }

    function close(returnFocus) {
      menu.hidden = true;
      toggle.setAttribute('aria-expanded', 'false');
      toggle.setAttribute('aria-label', 'Abrir menú');
      if (returnFocus) { toggle.focus(); }
    }

    toggle.addEventListener('click', function () {
      if (isOpen()) { close(false); } else { open(); }
    });

    menu.addEventListener('click', function (e) {
      if (e.target.closest('a')) { close(false); }
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && isOpen()) { close(true); }
    });

    document.addEventListener('click', function (e) {
      if (isOpen() && !menu.contains(e.target) && !toggle.contains(e.target)) { close(false); }
    });
  }

  function initHeaderScroll() {
    var header = document.querySelector('[data-header]');
    if (!header) { return; }
    var ticking = false;
    function update() {
      header.classList.toggle('is-scrolled', window.scrollY > 40);
      ticking = false;
    }
    window.addEventListener('scroll', function () {
      if (!ticking) {
        window.requestAnimationFrame(update);
        ticking = true;
      }
    }, { passive: true });
    update();
  }

  function initHeroVideo() {
    var video = document.querySelector('[data-hero-video]');
    if (!video) { return; }
    var btn = document.querySelector('[data-video-toggle]');
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var saveData = navigator.connection && navigator.connection.saveData;

    if (reduce || saveData) {
      video.removeAttribute('autoplay');
      try { video.pause(); } catch (e) { /* sin vídeo */ }
      video.classList.add('is-off');
      return;
    }

    if (!btn) { return; }
    btn.hidden = false;

    function setState(paused) {
      btn.setAttribute('aria-pressed', paused ? 'true' : 'false');
      btn.setAttribute('aria-label', paused ? 'Reproducir vídeo de fondo' : 'Pausar vídeo de fondo');
      var use = btn.querySelector('use');
      if (use) { use.setAttribute('href', paused ? '#i-play' : '#i-pause'); }
    }

    btn.addEventListener('click', function () {
      if (video.paused) {
        var p = video.play();
        if (p && typeof p.catch === 'function') { p.catch(function () {}); }
        setState(false);
      } else {
        video.pause();
        setState(true);
      }
    });

    // Ahorra batería: pausa el vídeo cuando la portada sale de pantalla.
    if ('IntersectionObserver' in window) {
      var userPaused = false;
      btn.addEventListener('click', function () { userPaused = video.paused; });
      new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            if (!userPaused) {
              var p = video.play();
              if (p && typeof p.catch === 'function') { p.catch(function () {}); }
            }
          } else {
            video.pause();
          }
        });
      }, { threshold: 0.1 }).observe(video);
    }
  }

  function initReveal() {
    var items = document.querySelectorAll('[data-reveal]');
    if (!items.length) { return; }
    if (!('IntersectionObserver' in window)) {
      items.forEach(function (el) { el.classList.add('is-visible'); });
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          io.unobserve(entry.target);
        }
      });
    }, { rootMargin: '0px 0px -10% 0px', threshold: 0.15 });
    items.forEach(function (el) { io.observe(el); });
  }

  function initSignupPrefill() {
    var form = document.querySelector('form[action="/api/lead"]');
    if (!form) { return; }
    var params = new URLSearchParams(window.location.search);
    var plan = params.get('plan');
    if (plan && /^[a-z]{3,20}$/.test(plan)) {
      var radio = form.querySelector('input[name="plan"][value="' + plan + '"]');
      if (radio) { radio.checked = true; }
    }
    var email = params.get('email');
    var emailInput = form.querySelector('input[name="email"]');
    if (email && emailInput && email.length <= 254) {
      emailInput.value = email;
    }

    // Si escribe su peso, recordar la autorización de datos de salud.
    var weight = form.querySelector('input[name="weight"]');
    var health = form.querySelector('input[name="health"]');
    if (weight && health) {
      var sync = function () { health.required = weight.value.trim() !== ''; };
      weight.addEventListener('input', sync);
      sync();
    }
  }

  ready(function () {
    initMenu();
    initHeaderScroll();
    initHeroVideo();
    initReveal();
    initSignupPrefill();
  });
})();
