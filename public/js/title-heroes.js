/* Acornvale title heroes (Art) v1.0.0 - draws the four new heroes idling over the dragon key-art video.
 * Classic script, no dependencies. Defines window.TitleHeroes.
 *
 *   TitleHeroes.load({ base: "/img/title-heroes/" })  -> Promise<boolean>   (sprites.json + layout-*.json + 4 strips)
 *   TitleHeroes.draw(ctx, videoEl, rootRect, nowMs, { reduced, fireTint })   -> true if it drew
 *
 * ctx      : the title canvas context, already scaled so 1 unit = 1 CSS px (setTransform(dpr,...)).
 * videoEl  : the <video> (or the still <img>) the key art is shown in. Its getBoundingClientRect() includes the
 *            breathe transform, so the heroes stay glued to the grass while the art drifts / zooms.
 * rootRect : root.getBoundingClientRect() of the canvas' parent (to turn the video rect into canvas coords).
 * Orientation is picked from the video box (wider than tall = wide layout), same as the live keyArtUrls().
 */
(function (root) {
  "use strict";
  var S = { ready: false, spr: null, lay: {}, img: {} };
  function getJSON(u) { return fetch(u).then(function (r) { if (!r.ok) throw new Error(u); return r.json(); }); }
  function getImg(u) {
    return new Promise(function (res, rej) { var i = new Image(); i.decoding = "async"; i.onload = function () { res(i); }; i.onerror = function () { rej(new Error(u)); }; i.src = u; });
  }
  function load(opts) {
    var base = (opts && opts.base) || "/img/title-heroes/";
    if (S.promise) return S.promise;
    S.promise = Promise.all([getJSON(base + "sprites.json"), getJSON(base + "layout-portrait.json"), getJSON(base + "layout-wide.json")])
      .then(function (r) {
        S.spr = r[0]; S.lay.portrait = r[1]; S.lay.wide = r[2];
        var names = Object.keys(S.spr.classes);
        return Promise.all(names.map(function (n) { return getImg(base + S.spr.classes[n].strip).then(function (im) { S.img[n] = im; }); }));
      })
      .then(function () { S.ready = true; return true; })
      .catch(function (e) { if (root.console) console.warn("[TitleHeroes] not loaded", e); S.ready = false; return false; });
    return S.promise;
  }
  function draw(ctx, videoEl, rootRect, nowMs, o) {
    if (!S.ready || !videoEl) return false;
    o = o || {};
    var r = videoEl.getBoundingClientRect();
    if (!r.width || !r.height) return false;
    var L = r.width >= r.height ? S.lay.wide : S.lay.portrait;
    var VW = L.video_size[0], VH = L.video_size[1];
    var k = r.width / VW;                                    // video px -> css px
    var ox = r.left - (rootRect ? rootRect.left : 0), oy = r.top - (rootRect ? rootRect.top : 0);
    var playing = videoEl.tagName === "VIDEO" && !videoEl.paused && videoEl.readyState >= 2;
    var n = o.videoFrame != null ? o.videoFrame % L.frames : playing ? Math.floor(videoEl.currentTime * L.fps) % L.frames : 0;
    var cam = L.camera.track[n] || [1, 0, 0];
    var fire = (playing || o.videoFrame != null) && L.fire ? (L.fire.curve[n] || 0) : 0;
    var K = S.spr.scale_from_canvas;
    var t = o.reduced ? 0 : nowMs / S.spr.loop_ms;
    var tint = o.fireTint !== false && fire > 0.05 && "filter" in ctx;
    for (var i = 0; i < L.heroes.length; i++) {
      var h = L.heroes[i], c = S.spr.classes[h.cls], im = S.img[h.cls];
      if (!c || !im) continue;
      var fr = c.frames, nf = fr.length;
      var f = fr[Math.floor(((t + h.phase) % 1) * nf) % nf];   // [cell, a, b, tx, c, d, ty]
      var a = f[1], b = f[2], tx = f[3], cc = f[4], d = f[5], ty = f[6];
      var fc = c.foot_canvas;
      var sc = h.scale * K * k * cam[0];                     // canvas px -> css px  (scale is sprite px -> video px)
      var fxv = h.x * VW * cam[0] + cam[1], fyv = h.y * VH * cam[0] + cam[2];
      var fx = ox + fxv * k, fy = oy + fyv * k;
      var F = h.flip ? -1 : 1;
      // feet stay planted: offset = sc*F*(L*fc + t - fc)
      var dx = sc * F * (a * fc[0] + b * fc[1] + tx - fc[0]);
      var dy = sc * (cc * fc[0] + d * fc[1] + ty - fc[1]);
      var s2 = sc / K;
      ctx.save();
      if (tint) ctx.filter = "brightness(" + (1 + 0.14 * fire).toFixed(3) + ") sepia(" + (0.18 * fire).toFixed(3) + ")";
      ctx.setTransform(ctx.getTransform().multiply(new DOMMatrix([F * a * s2, cc * s2, F * b * s2, d * s2, fx + dx, fy + dy])));
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
      ctx.drawImage(im, f[0] * c.cell[0], 0, c.cell[0], c.cell[1], -c.foot[0], -c.foot[1], c.cell[0], c.cell[1]);
      ctx.restore();
    }
    return true;
  }
  root.TitleHeroes = { version: "1.0.0", load: load, draw: draw, isReady: function () { return S.ready; } };
})(typeof window !== "undefined" ? window : this);
