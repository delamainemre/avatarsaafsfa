import * as THREE from 'three';

// Tüm element kitlerinin temel sınıfı.
// Bir kit: girdiyi okur, yetenekleri çalıştırır ve oyuncuya kancalar sağlar (çift zıplama, süzülme, iniş).
export class Kit {
  constructor(game, id) {
    this.game = game;
    this.id = id;
    this.cd = {};          // ad → Cooldown (seçili olmasa da işler)
    this._o = new THREE.Vector3();
    this._d = new THREE.Vector3();
  }
  get player() { return this.game.player; }

  // HUD'daki yetenek kutuları: { key, name, cd?, active?() }
  get slots() { return []; }
  // Yardım panelinde gösterilecek ipuçları
  get notes() { return []; }
  // HUD'da ek gösterge: { label, value (0..1), color } ya da null
  get meter() { return null; }

  onEquip() {}
  onUnequip() {}
  update(dt, input) {}
  tickCooldowns(dt) { for (const k in this.cd) this.cd[k].update(dt); }

  onAirJump() { return false; }
  wantsGlide() { return false; }
  onLand() {}
  onReset() {}
  // Seçili olmasa da her kare çalışır (sahnede yaşayan hortum, şimşek, fırlatılan hedef…)
  tick(dt) {}
  // Uçuş gibi hareketi tamamen devralan durumlar: true dönerse oyuncu normal yürüme/yerçekimini atlar
  controlsMovement() { return false; }
}
