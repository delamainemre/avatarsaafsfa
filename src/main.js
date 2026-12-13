import { Game } from './game.js';

const game = new Game(document.getElementById('app'), document.getElementById('hud'));
window.game = game; // konsoldan denemek için: game.player, game.kits.earth, ...
game.start();
document.getElementById('boot')?.remove();
