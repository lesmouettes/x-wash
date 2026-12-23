/* Comportements communs aux deux versions : lavage du haut de page, comparateurs, vidéos, menu, formulaire. */
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var calme = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var tactile = matchMedia('(hover: none)').matches;

  /* ---------- lavage ---------- */
  var scene = $('[data-lavage]');
  if (scene) {
    var toile = $('canvas', scene), jauge = $$('[data-jauge]'), pct = $$('[data-pct]'), doc = document.documentElement;
    if (tactile) $$('[data-consigne]').forEach(function (e) { e.textContent = 'Glissez le doigt sur la benne pour la laver'; });
    var s = document.createElement('script');
    s.src = 'commun/' + (innerWidth < 760 ? 'benne-textures-m.js' : 'benne-textures.js');
    s.onload = function () {
      var foyer = (scene.dataset.foyer || '.5 .1').split(' ').map(Number);
      var etroit = scene.clientWidth < scene.clientHeight * 1.1;
      var l = new window.Lavage(toile, {
        photos: window.XW_BENNE, zone: scene, foyer: etroit ? [.42, .3] : foyer,
        repos: (etroit ? '.52 .34' : scene.dataset.repos || '.66 .42').split(' ').map(Number), voile: +scene.dataset.voile || 0,
        surArrose: function (oui) { scene.classList.toggle('arrose', oui); },
        rayon: +scene.dataset.rayon || .062, basUtile: +scene.dataset.basUtile || 1, seuil: .78,
        // démonstration : la lance fait un premier passage toute seule, puis laisse la main
        auto: {
          duree: 4.2, chemin: function (k) {
            var e = k * k * (3 - 2 * k), x0 = etroit ? .22 : .16, x1 = etroit ? .66 : .74;
            return [x0 + (x1 - x0) * e, (etroit ? .24 : .25) + .06 * e + .045 * Math.sin(k * 15)];
          }
        },
        surPret: function () { scene.classList.add('pret'); },
        surProgres: function (p) {
          var n = Math.round(p * 100); doc.style.setProperty('--propre', p.toFixed(3));
          pct.forEach(function (e) { e.textContent = n; });
          scene.classList.toggle('commence', p > .3);
          jauge.forEach(function (e) { e.style.transform = 'scaleX(' + Math.min(1, p).toFixed(3) + ')'; });
        },
        surPropre: function () { doc.classList.add('tout-propre'); },
        surPerte: function () { scene.classList.remove('pret'); scene.classList.add('sans-gl'); }
      });
      if (l.echec) { scene.classList.add('sans-gl'); return; }
      l.pret.catch(function () { scene.classList.add('sans-gl'); });
      $$('[data-resalir]').forEach(function (b) { b.addEventListener('click', function () { doc.classList.remove('tout-propre'); l.resalir(); }); });
      $$('[data-rincer]').forEach(function (b) { b.addEventListener('click', function () { l.fini = true; l.rincer(); }); });
      window.__lavage = l;
    };
    s.onerror = function () { scene.classList.add('sans-gl'); };
    document.head.appendChild(s);
  }

  /* ---------- comparateur avant / après à tirer ---------- */
  $$('[data-comp]').forEach(function (c) {
    var r = $('input[type=range]', c); if (!r) return;
    var maj = function () { c.style.setProperty('--x', r.value + '%'); };
    r.addEventListener('input', maj); maj();
  });

  /* Une image entièrement masquée par clip-path n'est jamais chargée par loading="lazy" (Edge, Chrome) :
     on lève le chargement différé dès que son bloc approche. */
  var cach = $$('[data-essuie],[data-defile],[data-comp]');
  var leve = function (b) { $$('img[loading=lazy]', b).forEach(function (i) { i.loading = 'eager'; }); };
  if (!('IntersectionObserver' in window)) cach.forEach(leve);
  else {
    var ia = new IntersectionObserver(function (l) {
      l.forEach(function (e) { if (e.isIntersecting) { leve(e.target); ia.unobserve(e.target); } });
    }, { rootMargin: '150% 0px' });
    cach.forEach(function (e) { ia.observe(e); });
  }

  /* ---------- essuyage à l'arrivée dans l'écran ---------- */
  var es = $$('[data-essuie]');
  if (calme || !('IntersectionObserver' in window)) es.forEach(function (e) { e.classList.add('propre'); });
  else {
    var io = new IntersectionObserver(function (l) {
      l.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('propre'); io.unobserve(e.target); } });
    }, { threshold: .45 });
    es.forEach(function (e) { io.observe(e); });
  }

  /* ---------- essuyage piloté par le défilement ---------- */
  var df = $$('[data-defile]');
  if (df.length) {
    // c'est la personne qui avance l'essuyage en défilant : on le garde aussi quand les animations sont réduites.
    // Un temps d'arrêt au début (tout sale) et à la fin (tout propre), pour bien voir les deux états.
    var att = false, calc = function () {
      att = false;
      df.forEach(function (e) {
        var r = e.getBoundingClientRect(), c = r.height - innerHeight;
        var p = c > 40 ? -r.top / c : (innerHeight - r.top) / (innerHeight + r.height);
        e.style.setProperty('--p', Math.max(0, Math.min(1, (p - .14) / .62)).toFixed(4));
      });
    };
    var dem = function () { if (!att) { att = true; requestAnimationFrame(calc); } };
    addEventListener('scroll', dem, { passive: true }); addEventListener('resize', dem); calc();
  }

  /* ---------- boucles vidéo : lues seulement à l'écran ---------- */
  $$('video[data-boucle]').forEach(function (v) {
    if (calme) { v.controls = true; return; }
    v.muted = true;
    new IntersectionObserver(function (l) {
      if (l[0].isIntersecting) { v.preload = 'auto'; var p = v.play(); if (p) p.catch(function () { v.controls = true; }); } else v.pause();
    }, { threshold: .2 }).observe(v);
  });

  /* ---------- onglets (version B) ---------- */
  $$('[data-onglets]').forEach(function (g) {
    var b = $$('[role=tab]', g), p = b.map(function (x) { return document.getElementById(x.getAttribute('aria-controls')); });
    function va(i, f) {
      b.forEach(function (x, k) { x.setAttribute('aria-selected', k === i); x.tabIndex = k === i ? 0 : -1; p[k].hidden = k !== i; });
      if (f) b[i].focus();
    }
    b.forEach(function (x, i) {
      x.addEventListener('click', function () { va(i); });
      x.addEventListener('keydown', function (e) {
        var d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (d) { e.preventDefault(); va((i + d + b.length) % b.length, true); }
      });
    });
  });

  /* ---------- menu mobile ---------- */
  var mb = $('[data-menu]'), nav = $('#menu');
  if (mb && nav) {
    var ouvre = function (o) { document.documentElement.classList.toggle('menu-ouvert', o); mb.setAttribute('aria-expanded', o); mb.textContent = o ? 'Fermer' : 'Menu'; };
    mb.addEventListener('click', function () { ouvre(mb.getAttribute('aria-expanded') !== 'true'); });
    nav.addEventListener('click', function (e) { if (e.target.closest('a')) ouvre(false); });
    addEventListener('keydown', function (e) { if (e.key === 'Escape') ouvre(false); });
  }

  /* ---------- formulaire : prépare un e-mail, que la personne relit avant de l'envoyer ---------- */
  var f = $('#form');
  if (f) f.addEventListener('submit', function (e) {
    e.preventDefault();
    var bad = null;
    [['nom', function (v) { return v.trim().length > 1; }], ['telephone', function (v) { return v.replace(/\D/g, '').length >= 9; }]].forEach(function (t) {
      var i = f.elements[t[0]], ok = t[1](i.value), er = document.getElementById('e-' + t[0]);
      i.setAttribute('aria-invalid', !ok); er.hidden = ok; if (!ok && !bad) bad = i;
    });
    if (bad) { bad.focus(); return; }
    var v = function (n) { return f.elements[n].value.trim(); };
    var L = ['Bonjour Xavier,', '', 'Je souhaite faire laver : ' + v('type').toLowerCase() + '.', 'Fréquence : ' + v('frequence').toLowerCase() + '.'];
    if (v('commune')) L.push('Commune du dépôt : ' + v('commune') + '.');
    if (v('precisions')) L.push('', v('precisions'));
    L.push('', v('nom') + (v('entreprise') ? ', ' + v('entreprise') : ''), v('telephone'));
    var txt = L.join('\n'), r = $('#recap');
    $('pre', r).textContent = txt;
    $('[data-envoyer]', r).href = 'mailto:x-wash@skynet.be?subject=' + encodeURIComponent('Demande de passage') + '&body=' + encodeURIComponent(txt.replace(/\n/g, '\r\n'));
    f.hidden = true; r.hidden = false; r.focus();
  });
  var ret = $('[data-modifier]');
  if (ret) ret.addEventListener('click', function () { $('#recap').hidden = true; f.hidden = false; f.elements.nom.focus(); });
  var cop = $('[data-copier]');
  if (cop) cop.addEventListener('click', function () {
    var t = 'À : x-wash@skynet.be\nObjet : Demande de passage\n\n' + $('#recap pre').textContent;
    if (navigator.clipboard) navigator.clipboard.writeText(t).then(function () { cop.textContent = 'Message copié'; setTimeout(function () { cop.textContent = 'Copier le message'; }, 2400); }, function () { });
  });
})();
