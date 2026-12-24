import './style.css';
import { Game } from './game';

const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
const hud = document.querySelector<HTMLElement>('#hud')!;

try {
  const game = new Game(canvas, hud);
  // A handle for scripted checks: open the page with ?debug.
  if (new URLSearchParams(location.search).has('debug')) Object.assign(window, { touge: game });
} catch (error) {
  console.error(error);
  hud.innerHTML =
    '<div class="card"><h2>The game could not start</h2><p>It needs WebGL 2. Turn on hardware acceleration in your browser settings, or try a recent version of Chrome, Edge, Firefox or Safari.</p></div>';
}
