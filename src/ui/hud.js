import * as THREE from 'three';
import { ELEMENTS } from '../config.js';

const ICONS = {
  air: '<svg viewBox="0 0 24 24"><path d="M3 8h11a3 3 0 1 0-3-3M3 12h15a3 3 0 1 1-3 3M3 16h8" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  earth: '<svg viewBox="0 0 24 24"><path d="M2 20l3.5-8 5-3.5 4 2.5 3-4.5L22 20z" fill="currentColor"/></svg>',
  fire: '<svg viewBox="0 0 24 24"><path d="M12 2c1 4 6 6 6 12a6 6 0 0 1-12 0c0-3 2-5 3-7 0 3 1 4 2 4 0-4-1-6 1-9z" fill="currentColor"/></svg>',
  water: '<svg viewBox="0 0 24 24"><path d="M12 2s7 8 7 13a7 7 0 0 1-14 0c0-5 7-13 7-13z" fill="currentColor"/></svg>',
};

const HELP = [
  ['WASD', 'Hareket'], ['Shift', 'Koş'], ['Space', 'Zıpla'], ['Fare', 'Bak / nişan al'],
  ['1-4 / Tekerlek', 'Element seç (Avatar modu)'], ['V', 'Avatar Durumu (gösterge dolunca)'], ['F', 'Elementin özel yeteneği'], ['R', 'Arenayı sıfırla (dalga 1)'], ['K', 'Düşmanları aç/kapa'], ['G', 'Debug'], ['P', 'Sarsıntı aç/kapa'], ['H', 'Bu paneli gizle'], ['Esc', 'Fareyi bırak'],
];

const _p = new THREE.Vector3();
const el = (tag, cls, parent, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; parent?.appendChild(e); return e; };

// DOM tabanlı arayüz: nişangâh, çi/su çubukları, element yuvaları, yetenek kutuları (soğuma süreli),
// kukla can çubukları, hasar sayıları, bildirimler.
export class HUD {
  constructor(root, game) {
    this.game = game; this.root = root;
    this.world = el('div', 'world', root);
    const ch = el('div', 'crosshair', root, '<i class="h1"></i><i class="h2"></i><i class="v1"></i><i class="v2"></i><i class="dot"></i>');
    this.crosshair = ch;

    const bars = el('div', 'bars', root);
    const bar = (label, color) => {
      const row = el('div', 'row', bars); el('div', 'lbl', row, label);
      const b = el('div', 'bar', row); b.style.setProperty('--c', color);
      return { box: b, fill: el('i', null, b) };
    };
    this.hpBar = bar('CAN', '#ff5a4a');
    this.chiBar = bar('ÇI', '#ffd27a');
    this.waterBar = bar('SU', '#5fb8ec');
    this.meterBar = bar('', '#fff');          // kitin kendi göstergesi (ISI, HIZ…)
    this.avatarBar = bar('AVATAR', '#eaf6ff'); // Avatar modu göstergesi

    this.slotEls = {};
    const row = el('div', 'elements', root);
    ELEMENTS.order.forEach((id, i) => {
      const d = ELEMENTS.defs[id];
      const s = el('div', 'slot', row, `<span class="k">${i + 1}</span>${ICONS[id]}<span class="n">${d.name}</span>`);
      s.style.setProperty('--c', d.color);
      this.slotEls[id] = s;
    });
    this.abRow = el('div', 'abilities', root);
    this.toastBox = el('div', 'toasts', root);
    this.waveEl = el('div', 'wave', root);
    this.hurtEl = el('div', 'hurt', root); this.hurtA = 0;
    this.help = el('div', 'help', root);
    this.hint = el('div', 'hint hidden', root, 'H: kontroller');
    this.debugEl = el('div', 'debug hidden', root);

    this.overlay = el('div', 'overlay', root, `<h1>ELEMENT ARENA</h1><p>Toprağı kopar, rüzgârla uç, ateşten yıldırım çıkar, suyla hapset.</p>
      <div class="modes"><div class="mt">TEK ELEMENT</div><div class="row">${ELEMENTS.order.map((id) => `<button data-el="${id}" style="--c:${ELEMENTS.defs[id].color}">${ICONS[id]}${ELEMENTS.defs[id].name}</button>`).join('')}</div>
      <button class="avatar" data-mode="avatar">AVATAR MODU<small>Dört element birden + Avatar Durumu (V)</small></button></div>
      <button class="enemies" data-toggle="enemies">DÜŞMANLAR: AÇIK</button>
      <p style="font-size:12px;opacity:.6">Esc: duraklat / mod değiştir</p>`);
    this.overlay.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.toggle) { game.waves.setEnabled(!game.waves.enabled); b.textContent = `DÜŞMANLAR: ${game.waves.enabled ? 'AÇIK' : 'KAPALI'}`; return; }
      if (b.dataset.el) game.setMode('single', b.dataset.el); else game.setMode('avatar');
      game.sfx.unlock(); game.input.requestLock();
    });

    this.toasts = []; this.floaters = []; this.hpEls = new Map();
    this.showHelp = true;
  }

  setElement(id) {
    for (const k in this.slotEls) {
      this.slotEls[k].classList.toggle('sel', k === id);
      this.slotEls[k].classList.toggle('locked', this.game.mode === 'single' && k !== id);
    }
    const kit = this.game.kits[id], color = ELEMENTS.defs[id].color;
    this.abRow.innerHTML = '';
    this.abEls = kit.slots.map((s) => {
      const b = el('div', 'ab', this.abRow, `<div class="key">${s.key}</div><div class="nm"></div><div class="cd"></div>`);
      b.style.setProperty('--c', color);
      return { s, b, nm: b.querySelector('.nm'), cd: b.querySelector('.cd') };
    });
    this.help.innerHTML = '<h3>KONTROLLER</h3>' + HELP.map(([k, v]) => `<div><b>${k}</b>${v}</div>`).join('') +
      `<div class="sep"></div><h3>${ELEMENTS.defs[id].name.toUpperCase()}</h3>` +
      kit.slots.map((s) => `<div><b>${s.key}</b>${s.help || (typeof s.name === 'function' ? s.name() : s.name)}</div>`).join('') +
      (kit.notes.length ? '<div class="sep"></div>' + kit.notes.map((n) => `<div style="opacity:.85">• ${n}</div>`).join('') : '');
  }

  setMode(mode) {
    for (const k in this.slotEls) this.slotEls[k].classList.toggle('locked', mode === 'single' && k !== this.game.element);
    this.avatarBar.box.parentElement.style.display = mode === 'avatar' ? '' : 'none';
  }

  hurt(k) { this.hurtA = Math.min(1, this.hurtA + 0.35 + k * 0.6); }

  showOverlay(v) {
    const t = this.overlay.querySelector('.enemies');
    if (t) t.textContent = `DÜŞMANLAR: ${this.game.waves.enabled ? 'AÇIK' : 'KAPALI'}`; this.overlay.classList.toggle('hidden', !v); }

  flash(which) {
    const b = which === 'water' ? this.waterBar.box : this.chiBar.box;
    b.classList.remove('flash'); void b.offsetWidth; b.classList.add('flash');
  }

  toast(text, color = '#fff', dur = 1.6) {
    const e = el('div', 'toast', this.toastBox, text);
    e.style.color = color;
    this.toasts.push({ e, t: dur });
    if (this.toasts.length > 4) { this.toasts[0].e.remove(); this.toasts.shift(); }
  }

  damageNumber(pos, n, color = '#fff', scale = 1) {
    this.floatText(pos, String(Math.round(n)), color, 0.9, (16 + Math.min(20, n * 0.5)) * scale);
  }

  floatText(pos, text, color = '#fff', life = 1.0, size = 18) {
    const e = el('div', 'dmg', this.world, text);
    e.style.color = color; e.style.fontSize = size + 'px';
    this.floaters.push({ e, p: pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.4, 0.3, 0)), t: life, life, vy: 2.2 });
  }

  _project(p) {
    _p.copy(p).project(this.game.camera);
    if (_p.z > 1) return null;
    return [(_p.x * 0.5 + 0.5) * innerWidth, (-_p.y * 0.5 + 0.5) * innerHeight];
  }

  update(dt) {
    const g = this.game, p = g.player;
    this.hpBar.fill.style.width = `${(p.hp / p.maxHp) * 100}%`;
    this.hpBar.box.classList.toggle('low', p.hp < 30);
    this.chiBar.fill.style.width = `${p.chi}%`;
    this.hurtA = Math.max(p.dead ? 0.6 : 0, this.hurtA - dt * 1.6);
    this.hurtEl.style.opacity = Math.max(this.hurtA, p.hp < 30 && !p.dead ? 0.25 + 0.1 * Math.sin(g.time * 6) : 0);
    const W = g.waves;
    const wt = !W.enabled ? '' : W.alive > 0 ? `DALGA ${W.wave} · ${W.alive} düşman` : W.wave === 0 ? `Düşmanlar ${Math.max(0, Math.ceil(W.breakT))} sn içinde geliyor` : `Sonraki dalga: ${Math.max(0, Math.ceil(W.breakT))} sn`;
    if (this.waveEl.textContent !== wt) this.waveEl.textContent = wt;
    this.waterBar.fill.style.width = `${p.water}%`;
    const m = g.kit.meter, mr = this.meterBar.box.parentElement;
    mr.style.display = m ? '' : 'none';
    if (m) {
      this.meterBar.fill.style.width = `${m.value * 100}%`;
      this.meterBar.box.style.setProperty('--c', m.color);
      if (mr.firstChild.textContent !== m.label) mr.firstChild.textContent = m.label;
    }
    const av = g.avatar;
    this.avatarBar.fill.style.width = `${av.ratio * 100}%`;
    this.avatarBar.box.classList.toggle('ready', !av.active && av.gauge >= 100);
    this.avatarBar.box.classList.toggle('active', av.active);
    this.help.classList.toggle('hidden', !this.showHelp);
    this.hint.classList.toggle('hidden', this.showHelp);
    this.crosshair.classList.toggle('hot', g.aim.type === 'dummy');

    for (const a of this.abEls || []) {
      const name = typeof a.s.name === 'function' ? a.s.name() : a.s.name;
      if (a.nm.textContent !== name) a.nm.textContent = name;
      a.cd.style.height = a.s.cd ? `${a.s.cd.ratio * 100}%` : '0';
      a.b.classList.toggle('on', !!a.s.active?.());
    }

    for (const t of this.toasts) { t.t -= dt; t.e.style.opacity = Math.min(1, t.t / 0.3); if (t.t <= 0) t.e.remove(); }
    this.toasts = this.toasts.filter((t) => t.t > 0);

    for (const f of this.floaters) {
      f.t -= dt; f.p.y += f.vy * dt; f.vy *= Math.exp(-2.5 * dt);
      const s = this._project(f.p);
      if (!s || f.t <= 0) { f.e.style.display = 'none'; if (f.t <= 0) f.e.remove(); continue; }
      f.e.style.display = '';
      f.e.style.left = s[0] + 'px'; f.e.style.top = s[1] + 'px';
      f.e.style.opacity = Math.min(1, (f.t / f.life) * 2.5);
    }
    this.floaters = this.floaters.filter((f) => f.t > 0);

    for (const d of g.dummies) {
      let h = this.hpEls.get(d);
      if (!h) {
        const e = el('div', 'hp' + (d.isEnemy ? ' enemy' : ''), this.world, (d.isEnemy ? `<div class="nm" style="color:${ELEMENTS.defs[d.element].color}">${d.title}</div>` : '') + '<div class="b"><i></i></div><div class="st"></div>');
        h = { e, fill: e.querySelector('i'), st: e.querySelector('.st'), last: '' };
        this.hpEls.set(d, h);
      }
      const show = !d.dead && (d.isEnemy || d.hpShow > 0 || d.hp < d.maxHp || d.status.burn > 0 || d.status.wet > 0 || d.status.frozen > 0);
      const s = show && d.center.distanceTo(g.camera.position) < 45 ? this._project(_p.copy(d.pos).setY(d.pos.y + 2.25)) : null;
      if (!s) { h.e.style.display = 'none'; continue; }
      h.e.style.display = '';
      h.e.style.left = s[0] + 'px'; h.e.style.top = s[1] + 'px';
      const r = Math.max(0, d.hp / d.maxHp);
      h.fill.style.width = `${r * 100}%`;
      h.fill.style.background = d.isEnemy ? (r > 0.35 ? '#ff6a4a' : '#ff2a2a') : r > 0.35 ? '#7ed957' : '#ff5a4a';
      const st = (d.status.burn > 0 ? '<span style="color:#ff9a4a">YANIYOR</span>' : '') +
        (d.status.wet > 0 ? '<span style="color:#7fd3ff">ISLAK</span>' : '') +
        (d.status.frozen > 0 ? '<span style="color:#d6f2ff">DONMUŞ</span>' : '') +
        (d.isEnemy && d.ai.windup > 0 ? '<span style="color:#ffe066">SALDIRIYOR!</span>' : '');
      if (st !== h.last) { h.st.innerHTML = st; h.last = st; }
    }

    for (const [d, h] of this.hpEls) if (!g.dummies.includes(d)) { h.e.remove(); this.hpEls.delete(d); }

    this.debugEl.classList.toggle('hidden', !g.debug);
    if (g.debug) {
      const info = g.renderer.info;
      this.debugEl.textContent =
        `FPS ${g.fps.toFixed(0)}  çizim ${info.render.calls}  üçgen ${(info.render.triangles / 1000).toFixed(0)}k\n` +
        `pos ${p.pos.x.toFixed(1)}, ${p.pos.y.toFixed(1)}, ${p.pos.z.toFixed(1)}  hız ${Math.hypot(p.vel.x, p.vel.z).toFixed(1)}\n` +
        `yerde ${p.onGround}  cisim ${g.physics.bodies.length}  parçacık ${g.fx.glow.count + g.fx.soft.count}\n` +
        `nişan ${g.aim.type} ${g.aim.dist.toFixed(1)}m`;
    }
  }
}
