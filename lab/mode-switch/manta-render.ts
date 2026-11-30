// 用真实渲染器画蝠鲼：作为形状参考（后续要么照它描点，要么直接用它）。
import { AsciiRenderer } from "../../src/renderer";
import { SHARK_NODES, type Shark } from "../../src/world";

function standingManta(length: number, w: number, h: number): Shark {
  const nodes = new Float32Array(SHARK_NODES * 2);
  const headY = h / 2 - length / 2;
  for (let k = 0; k < SHARK_NODES; k++) {
    const s = k / (SHARK_NODES - 1);
    nodes[k * 2] = w / 2;
    nodes[k * 2 + 1] = headY + s * length;
  }
  return {
    id: 1,
    kind: "manta",
    length,
    nodes,
    heading: -Math.PI / 2,
    speed: 60,
    phase: 0.2,
    turn: 0,
    hunger: 0,
    wander: 0,
    orbitDir: 1,
    orbitRadius: 0,
    target: null,
    retargetAt: Number.POSITIVE_INFINITY,
    depth: 1,
    stage: 3,
  };
}

function mount(id: string, w: number, h: number, length: number, cell: number) {
  const canvas = document.getElementById(id) as HTMLCanvasElement | null;
  if (!canvas) return;
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  const r = new AsciiRenderer(canvas, { alpha: true });
  r.resize(w, h, Math.min(2, window.devicePixelRatio || 1), cell);
  r.renderSharks([standingManta(length, w, h)], 0);
}

mount("a", 180, 320, 190, 4);
mount("b", 140, 200, 120, 3);
mount("c", 90, 110, 62, 3);
