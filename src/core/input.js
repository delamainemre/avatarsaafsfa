import { clamp } from './utils.js';

// Klavye + fare (pointer lock). Fare hareketi kare başına birikir, endFrame() ile sıfırlanır.
export class Input {
  constructor(dom) {
    this.dom = dom;
    this.keys = new Set();
    this.pressed = new Set();
    this.released = new Set();
    this.buttons = [false, false, false];
    this.clicked = [false, false, false];
    this.unclicked = [false, false, false];
    this.dx = 0; this.dy = 0; this.wheel = 0;
    this.locked = false;   // oyun fareyi alıyor mu (gerçek kilit ya da serbest mod)
    this.free = false;     // serbest mod: tarayıcı fare kilidine izin vermediğinde (ör. gömülü önizleme paneli)
    this.edge = 0;         // serbest modda imlecin ekran kenarına yakınlığı (-1..1): kamerayı döndürür
    this.onLockChange = null;
    document.addEventListener('pointerlockerror', () => this._enterFree());

    addEventListener('keydown', (e) => {
      if (e.code === 'Space' || e.code === 'Tab') e.preventDefault();
      if (e.repeat) return;
      if (e.code === 'Escape' && this.free) { this._exitFree(); return; }
      this.keys.add(e.code);
      this.pressed.add(e.code);
    });
    addEventListener('keyup', (e) => { this.keys.delete(e.code); this.released.add(e.code); });
    addEventListener('blur', () => this.releaseAll());

    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.dom;
      if (!this.locked) this.releaseAll();
      this.onLockChange?.(this.locked);
    });
    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      if (this.free) {
        const x = e.clientX / innerWidth;
        this.edge = x < 0.06 ? -1 : x > 0.94 ? 1 : 0;
      }
      this.dx += clamp(e.movementX, -250, 250);
      this.dy += clamp(e.movementY, -250, 250);
    });
    document.addEventListener('mousedown', (e) => {
      if (!this.locked || e.button > 2) return;
      this.buttons[e.button] = true;
      this.clicked[e.button] = true;
    });
    document.addEventListener('mouseup', (e) => {
      if (e.button > 2) return;
      if (this.buttons[e.button]) this.unclicked[e.button] = true;
      this.buttons[e.button] = false;
    });
    document.addEventListener('wheel', (e) => { if (this.locked) this.wheel += Math.sign(e.deltaY); }, { passive: true });
    document.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  requestLock() {
    try {
      const r = this.dom.requestPointerLock?.();
      if (r && r.catch) r.catch(() => this._enterFree());
      else if (!this.dom.requestPointerLock) this._enterFree();
    } catch { this._enterFree(); }
  }

  _enterFree() {
    if (this.locked) return;
    this.free = true; this.locked = true; this.dom.style.cursor = 'crosshair';
    this.onLockChange?.(true);
  }

  _exitFree() {
    this.free = false; this.locked = false; this.edge = 0; this.dom.style.cursor = '';
    this.releaseAll();
    this.onLockChange?.(false);
  }

  isDown(code) { return this.keys.has(code); }
  wasPressed(code) { return this.pressed.has(code); }
  mouseHeld(b = 0) { return this.buttons[b]; }
  mouseClicked(b = 0) { return this.clicked[b]; }
  mouseReleased(b = 0) { return this.unclicked[b]; }
  consumeWheel() { const w = this.wheel; this.wheel = 0; return w; }

  endFrame() {
    this.pressed.clear(); this.released.clear();
    this.clicked.fill(false); this.unclicked.fill(false);
    this.dx = 0; this.dy = 0;
    if (this.free) this.dx = this.edge * 9;   // kenarda bekleyen imleç kamerayı döndürmeye devam eder
  }

  releaseAll() {
    this.keys.clear();
    for (let i = 0; i < 3; i++) { if (this.buttons[i]) this.unclicked[i] = true; this.buttons[i] = false; }
  }
}
