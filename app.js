'use strict';
const $ = id => document.getElementById(id);
const audio = $('audio');
const fmt = t => { t = Math.max(0, t || 0); return Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0'); };
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

let INDEX = [], cur = null, timing = null, dibEls = [], wordEls = [], lastD = -1, lastW = null;
// a chapter can be split into several audio files ("parts", e.g. two voices); times in timing are chapter-global
let parts = [], partI = 0, jumped = false;
const now = () => parts[partI].start + audio.currentTime;
function partAt(t) { let k = 0; parts.forEach((p, i) => { if (p.start <= t) k = i; }); return k; }
function seekTo(t, play) {
  t = Math.max(0, Math.min(timing.duration - 0.05, t));
  const k = partAt(t), go = () => { audio.currentTime = t - parts[k].start; if (play) audio.play(); };
  if (k !== partI || !audio.getAttribute('src')) {
    partI = k; audio.src = 'audio/' + parts[k].src; audio.playbackRate = +$('speed').value;
    audio.addEventListener('loadedmetadata', go, { once: true }); audio.load();
  } else if (audio.readyState >= 1) go();
  else { audio.addEventListener('loadedmetadata', go, { once: true }); audio.load(); }
}

async function getJSON(url) { const r = await fetch(url); if (!r.ok) throw new Error(url); return r.json(); }

function fillSelects(bookN, chapterN) {
  const b = INDEX.find(x => x.n === bookN);
  $('sel-book').innerHTML = INDEX.map(x => `<option value="${x.n}" ${x.n === bookN ? 'selected' : ''}>ספר ${x.book}</option>`).join('');
  $('sel-chapter').innerHTML = b.chapters.map(c => `<option value="${c.id}" ${c.n === chapterN ? 'selected' : ''}>פרק ${c.heb}</option>`).join('');
  let pi = 0; b.parshiot.forEach((p, i) => { if (p.first <= chapterN) pi = i; });
  $('sel-parsha').innerHTML = b.parshiot.map((p, i) => `<option value="${p.first}" ${i === pi ? 'selected' : ''}>${esc(p.name)}</option>`).join('');
}

function allChapters() { return INDEX.flatMap(b => b.chapters.map(c => c.id)); }

function render(data) {
  dibEls = []; wordEls = [];
  let h = '';
  data.verses.forEach(v => {
    h += `<div class="verse"><span class="vnum">פסוק ${v.v}</span><div class="text">`;
    v.dibburim.forEach(d => {
      const di = dibEls.length; dibEls.push(null); let wi = 0;
      const word = t => {
        if (!t.s) return esc(t.t);
        return `<span class="w" data-d="${di}" data-i="${wi++}">${esc(t.t)}</span>`;
      };
      h += `<span class="dib" data-d="${di}"><span class="dh" data-d="${di}" title="השמעה מכאן">${d.dh.map(word).join(' ')}</span> - `;
      let out = '';
      d.parts.forEach(p => {
        let piece;
        if (p.k === 'br') { out += '<br>'; return; }
        if (p.k === 'cite') piece = `<span class="cite">${esc(p.t)}</span>`;
        else if (p.k === 'laaz') piece = `<span class="laaz" title="${esc(p.tr || '')}">${esc(p.t)}</span>`;
        else piece = word(p);
        const glue = p.k === 'w' && /^[.,:;!?\]]+$/.test(p.t);
        out += (out && !glue && !out.endsWith('<br>') ? ' ' : '') + piece;
      });
      h += out + '</span> ';
    });
    h += '</div></div>';
  });
  $('content').innerHTML = h;
  document.querySelectorAll('.dib').forEach(el => { dibEls[+el.dataset.d] = el; });
  document.querySelectorAll('.w').forEach(el => {
    const d = +el.dataset.d; (wordEls[d] = wordEls[d] || [])[+el.dataset.i] = el;
  });
  document.querySelectorAll('.dh').forEach(el => el.addEventListener('click', () => playFrom(+el.dataset.d)));
}

async function load(id, autoplay) {
  const data = await getJSON(`data/${id}.json`);
  cur = data; lastD = -1; lastW = null;
  const [bookN, chN] = id.split('-').map(Number);
  fillSelects(bookN, chN);
  $('chapter-title').textContent = `${data.book} · פרק ${data.chapter}`;
  document.title = `רש"י בקול · ${data.book} ${data.chapter}`;
  render(data);
  const ids = allChapters(), k = ids.indexOf(id);
  $('prev-ch').disabled = k <= 0; $('next-ch').disabled = k >= ids.length - 1;
  if (location.hash.slice(1) !== id) history.replaceState(null, '', '#' + id);
  audio.pause();
  try {
    timing = await getJSON(`audio/${id}.json`);
    parts = timing.parts || [{ src: `${id}.mp3`, start: 0 }]; partI = 0;
    audio.src = 'audio/' + parts[0].src;
    audio.playbackRate = +$('speed').value;
    $('play').disabled = $('back').disabled = $('fwd').disabled = false; $('hint').style.visibility = 'visible';
    $('lbl').textContent = `${data.book} ${data.chapter} · קול: ${timing.voice}`;
    $('t-dur').textContent = fmt(timing.duration);
    if (autoplay) audio.play();
  } catch (e) {
    timing = null; audio.removeAttribute('src');
    $('play').disabled = $('back').disabled = $('fwd').disabled = true; $('hint').style.visibility = 'hidden';
    $('lbl').textContent = 'ההקראה לפרק זה תתווסף בקרוב';
    $('t-dur').textContent = '0:00';
  }
  $('fill').style.width = '0'; $('t-cur').textContent = '0:00'; setPlayIcon();
  window.scrollTo({ top: 0 });
}

function playFrom(d) {
  if (!timing) return;
  seekTo(timing.dibburim[d].start + 0.01, true);
}

function findDib(t) {
  const D = timing.dibburim; let lo = 0, hi = D.length - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (D[m].start <= t) lo = m; else hi = m - 1; }
  return lo;
}

function sync() {
  if (!timing) return;
  const t = now(), d = findDib(t), ws = timing.dibburim[d].words;
  let w = 0; for (let i = 0; i < ws.length; i++) if (ws[i] <= t) w = i;
  if (d !== lastD) {
    if (dibEls[lastD]) dibEls[lastD].classList.remove('now');
    dibEls[d] && dibEls[d].classList.add('now');
    if (dibEls[d] && !audio.paused) {
      const r = dibEls[d].getBoundingClientRect();
      if (r.top < 80 || r.bottom > innerHeight - 140) dibEls[d].scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    lastD = d;
  }
  const el = wordEls[d] && wordEls[d][w];
  if (el !== lastW || jumped) {
    lastW && lastW.classList.remove('now'); el && el.classList.add('now'); lastW = el;
    paint(d, el);
    if (el && jumped) el.scrollIntoView({ behavior: 'smooth', block: 'center' });  // after a jump, show where we landed
  }
  jumped = false;
  $('fill').style.width = (100 * t / timing.duration) + '%';
  $('t-cur').textContent = fmt(t);
}

function paint(d, end) {  // fill from the start of the dibbur up to the current word
  if (window.CSS && CSS.highlights && window.Highlight) {
    if (!end || !dibEls[d]) { CSS.highlights.delete('read'); return; }
    const r = new Range(); r.setStartBefore(dibEls[d]); r.setEndAfter(end);
    CSS.highlights.set('read', new Highlight(r));
  } else {  // older browsers: color the words only
    document.querySelectorAll('.w.read').forEach(x => x.classList.remove('read'));
    (wordEls[d] || []).some(x => { x.classList.add('read'); return x === end; });
  }
}
function loop() { sync(); if (!audio.paused) requestAnimationFrame(loop); }
function setPlayIcon() { $('play').textContent = audio.paused ? '▶' : '❚❚'; }

audio.addEventListener('play', () => { setPlayIcon(); requestAnimationFrame(loop); });
audio.addEventListener('pause', setPlayIcon);
audio.addEventListener('seeked', () => { jumped = true; sync(); });
audio.addEventListener('ended', () => {
  if (partI < parts.length - 1) { seekTo(parts[partI + 1].start + 0.001, true); return; }  // next part of this chapter
  setPlayIcon();
  const ids = allChapters(), k = ids.indexOf(cur.id);
  if (k < ids.length - 1) load(ids[k + 1], true);
});
$('back').addEventListener('click', () => timing && seekTo(now() - 10, !audio.paused));
$('fwd').addEventListener('click', () => timing && seekTo(now() + 10, !audio.paused));
$('play').addEventListener('click', () => audio.paused ? audio.play() : audio.pause());
$('speed').addEventListener('change', e => { audio.playbackRate = +e.target.value; });
$('track').addEventListener('click', e => {
  if (!timing) return;
  const r = e.currentTarget.getBoundingClientRect();
  seekTo(timing.duration * (r.right - e.clientX) / r.width, !audio.paused); // RTL: starts at the right
});
$('sel-book').addEventListener('change', e => { const b = INDEX.find(x => x.n === +e.target.value); b.chapters[0] && load(b.chapters[0].id); });
$('sel-chapter').addEventListener('change', e => load(e.target.value));
$('sel-parsha').addEventListener('change', e => {
  const b = INDEX.find(x => x.n === +$('sel-book').value), c = b.chapters.find(c => c.n >= +e.target.value);
  c && load(c.id);
});
$('prev-ch').addEventListener('click', () => { const ids = allChapters(); load(ids[ids.indexOf(cur.id) - 1]); });
$('next-ch').addEventListener('click', () => { const ids = allChapters(); load(ids[ids.indexOf(cur.id) + 1]); });
document.addEventListener('keydown', e => {
  if (e.code === 'Space' && e.target === document.body && timing) { e.preventDefault(); audio.paused ? audio.play() : audio.pause(); }
});
window.addEventListener('hashchange', () => { const id = location.hash.slice(1); if (cur && id !== cur.id && allChapters().includes(id)) load(id); });

async function start() {
  INDEX = (await getJSON('data/index.json')).filter(b => b.chapters.length);
  const want = location.hash.slice(1);
  load(allChapters().includes(want) ? want : allChapters()[0]);
}

// access code screen (a light lock: keeps casual visitors out; the code is checked by its SHA-256 hash)
const CODE_HASH = '9a82df261f048ce88222133bc2f018befdd82107588a033343c40b84bca32e71';
// one-time guest codes: each works once in a browser; remove the hash from this list to cancel the code everywhere
const GUEST_HASHES = ['a15d07e87a6c949e20a60e791cb64088cdb518f39c914a699c6d8e4fa219896f'];
function guestUsed(h) { try { return localStorage.getItem('used-' + h) === '1'; } catch (e) { return false; } }
function markGuestUsed(h) { try { localStorage.setItem('used-' + h, '1'); } catch (e) {} }
async function sha256(s) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
}
{  // asked again on every visit and every refresh (nothing is remembered)
  document.body.classList.add('locked');
  $('gate-form').addEventListener('submit', async e => {
    e.preventDefault();
    const h = await sha256($('gate-code').value.trim());
    const guest = GUEST_HASHES.includes(h);
    if (guest && guestUsed(h)) { $('gate-err').textContent = 'קוד האורח הזה כבר נוצל'; $('gate-code').select(); return; }
    if (h === CODE_HASH || guest) {
      if (guest) markGuestUsed(h);
      $('gate').remove(); document.body.classList.remove('locked'); start();
    } else { $('gate-err').textContent = 'הקוד שגוי, נסו שוב'; $('gate-code').select(); }
  });
  $('gate-code').focus();
}
