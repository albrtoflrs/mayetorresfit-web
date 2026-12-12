/*!
 * content-loader.js — Aplica /data/content.json a la página sin innerHTML inseguro.
 *
 * Marcado admitido en el HTML:
 *   data-content="hero.title"
 *       Sustituye el texto del elemento (textContent).
 *   data-content-attr="href:contact.phoneHref;aria-label:contact.phoneLabel"
 *       Asigna atributos. Los atributos de URL (href, src, action, poster, srcset,
 *       content en og:url/og:image) solo aceptan https:, mailto:, tel: o rutas del mismo sitio.
 *   data-content-list="services"
 *       Repite la <template> hija por cada elemento de la lista. Dentro de la plantilla:
 *         data-item="title"                       texto del campo del elemento
 *         data-item-attr="src:image;alt:imageAlt" atributos del elemento
 *       Si el elemento de la lista es un texto simple, usa data-item="." para el propio valor.
 *       Los hijos estáticos (contenido para SEO) se sustituyen al cargar el JSON.
 *
 * El HTML lleva siempre un contenido por defecto escrito a mano: si el JSON no carga,
 * la página sigue completa y legible.
 *
 * API: window.AWContent = { ready: Promise, data, get(path), escapeHTML(str), safeUrl(url) }
 * Evento: document 'aw:content' con detail = datos cargados.
 */
(function () {
  'use strict';

  var SOURCE = '/data/content.json';
  var URL_ATTRS = ['href', 'src', 'action', 'poster', 'srcset', 'data-src', 'formaction', 'cite'];

  function escapeHTML(value) {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#x27;');
  }

  function safeUrl(value) {
    if (typeof value !== 'string') { return null; }
    var v = value.trim();
    if (!v) { return null; }
    if (v.charAt(0) === '#') { return v; }
    try {
      var u = new URL(v, window.location.origin);
      var local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
      if (u.protocol === 'https:' || u.protocol === 'mailto:' || u.protocol === 'tel:') { return v; }
      if (u.protocol === 'http:' && (local || u.origin === window.location.origin)) { return v; }
      return null;
    } catch (e) {
      return null;
    }
  }

  function get(obj, path) {
    if (path === '.' || path === '') { return obj; }
    var parts = String(path).split('.');
    var cur = obj;
    for (var i = 0; i < parts.length; i++) {
      if (cur === null || cur === undefined) { return undefined; }
      cur = cur[parts[i]];
    }
    return cur;
  }

  function isUrlAttr(el, attr) {
    if (URL_ATTRS.indexOf(attr) !== -1) { return true; }
    if (attr === 'content' && el.tagName === 'META') {
      var prop = (el.getAttribute('property') || el.getAttribute('name') || '').toLowerCase();
      return /(:url|:image|image)$/.test(prop);
    }
    return false;
  }

  function parsePairs(spec) {
    return String(spec).split(';').map(function (pair) {
      var idx = pair.indexOf(':');
      if (idx === -1) { return null; }
      return { attr: pair.slice(0, idx).trim().toLowerCase(), path: pair.slice(idx + 1).trim() };
    }).filter(function (p) {
      return p && p.attr && p.path && p.attr.indexOf('on') !== 0 && p.attr !== 'style' && p.attr !== 'srcdoc';
    });
  }

  function setAttrSafely(el, attr, value) {
    if (value === undefined || value === null) { return; }
    var str = String(value);
    if (isUrlAttr(el, attr)) {
      if (attr === 'srcset') {
        var ok = str.split(',').every(function (part) { return safeUrl(part.trim().split(/\s+/)[0]) !== null; });
        if (!ok) { return; }
      } else if (safeUrl(str) === null) {
        if (window.console) { window.console.warn('[content] URL rechazada para ' + attr + ':', str); }
        return;
      }
    }
    el.setAttribute(attr, str);
  }

  function setText(el, value) {
    if (value === undefined || value === null) { return; }
    if (typeof value === 'object') { return; }
    el.textContent = String(value);
  }

  function applyText(root, data) {
    root.querySelectorAll('[data-content]').forEach(function (el) {
      setText(el, get(data, el.getAttribute('data-content')));
    });
  }

  function applyAttrs(root, data) {
    root.querySelectorAll('[data-content-attr]').forEach(function (el) {
      parsePairs(el.getAttribute('data-content-attr')).forEach(function (p) {
        setAttrSafely(el, p.attr, get(data, p.path));
      });
    });
  }

  function fillItem(fragment, item) {
    var nodes = [];
    fragment.childNodes.forEach(function (n) { if (n.nodeType === 1) { nodes.push(n); } });
    nodes.forEach(function (top) {
      var textEls = [top].concat(Array.prototype.slice.call(top.querySelectorAll('[data-item]')));
      textEls.forEach(function (el) {
        if (!el.hasAttribute || !el.hasAttribute('data-item')) { return; }
        setText(el, get(item, el.getAttribute('data-item')));
      });
      var attrEls = [top].concat(Array.prototype.slice.call(top.querySelectorAll('[data-item-attr]')));
      attrEls.forEach(function (el) {
        if (!el.hasAttribute || !el.hasAttribute('data-item-attr')) { return; }
        parsePairs(el.getAttribute('data-item-attr')).forEach(function (p) {
          setAttrSafely(el, p.attr, get(item, p.path));
        });
      });
    });
  }

  function applyLists(root, data) {
    root.querySelectorAll('[data-content-list]').forEach(function (container) {
      var list = get(data, container.getAttribute('data-content-list'));
      var tpl = container.querySelector(':scope > template');
      if (!Array.isArray(list) || !tpl) { return; }
      Array.prototype.slice.call(container.childNodes).forEach(function (n) {
        if (n !== tpl) { container.removeChild(n); }
      });
      list.forEach(function (item) {
        var frag = tpl.content.cloneNode(true);
        fillItem(frag, item);
        container.appendChild(frag);
      });
    });
  }

  function applyAll(data) {
    applyLists(document, data);
    applyText(document, data);
    applyAttrs(document, data);
  }

  var api = {
    data: null,
    get: function (path) { return get(api.data, path); },
    escapeHTML: escapeHTML,
    safeUrl: safeUrl,
    ready: null
  };

  api.ready = fetch(SOURCE, { cache: 'no-cache', credentials: 'same-origin', headers: { Accept: 'application/json' } })
    .then(function (res) {
      if (!res.ok) { throw new Error('HTTP ' + res.status); }
      return res.json();
    })
    .then(function (data) {
      api.data = data;
      var run = function () {
        applyAll(data);
        document.dispatchEvent(new CustomEvent('aw:content', { detail: data }));
      };
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', run, { once: true });
      } else {
        run();
      }
      return data;
    })
    .catch(function (err) {
      if (window.console) { window.console.warn('[content] Se mantiene el contenido estático:', err.message); }
      return null;
    });

  window.AWContent = api;
})();
