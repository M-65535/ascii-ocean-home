import { AsciiRenderer, setRendererPalette } from "./renderer";
import { World, type AvoidMode, type SharkSpec } from "./world";
import { pageParams } from "./params";

const STEP = 1 / 60;
const MAX_STEPS = 4;
/**
 * 绘制节拍：模拟仍按 60Hz 定步长跑，背景光栅化按设置出图。
 * ?fps=30|45|60（设置页的「动画帧率」），非法值回退 30。
 * 主线程原本 80–100% 全花在每帧的 ASCII 采样上，30fps 能把它腰斩；
 * 45 / 60 是给想要更顺滑的人留的档位。
 */
const FPS_RAW = Number(pageParams().get("fps"));
const FPS = FPS_RAW === 45 || FPS_RAW === 60 ? FPS_RAW : 30;
const FRAME_MS = 1000 / FPS;

/**
 * Wires World + AsciiRenderer to a canvas: fixed-timestep loop, resize,
 * pointer input, pausing off-screen, and prefers-reduced-motion.
 */
export class OceanEngine {
  private world: World;
  private renderer: AsciiRenderer;
  private raf = 0;
  private last = 0;
  private lastDrawTick = 0;
  private drawAcc = 0;
  private acc = 0;
  /** 首帧画完就加 .is-ready，让画布淡入；之后不再处理。 */
  private firstFrameDone = false;
  private visible = true;
  /** 全屏遮罩（首次引导）打开时暂停出图：遮罩带 backdrop-filter，画一帧就要重算一次模糊。 */
  private paused = false;
  private intersecting = true;
  private reducedMotion: MediaQueryList;
  private resizeObserver: ResizeObserver;
  private intersectionObserver: IntersectionObserver;
  private disposed = false;
  /** 页面载入时的 DPR。Ctrl+滚轮改变的是它；比值就是缩放倍率。 */
  private baseDpr = window.devicePixelRatio || 1;

  constructor(private canvas: HTMLCanvasElement, sharks?: SharkSpec[]) {
    this.world = new World(sharks);
    this.renderer = new AsciiRenderer(canvas);
    this.renderer.setFontFamily(getComputedStyle(canvas).fontFamily);
    this.reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
    this.intersectionObserver = new IntersectionObserver(([entry]) => {
      this.intersecting = entry.isIntersecting;
      this.syncVisibility();
    });
    this.intersectionObserver.observe(canvas);

    // 浏览器通常已经会暂停隐藏标签页的 rAF；显式处理是为了"被遮挡 / 预加载"
    // 这类边缘情况，并让"为什么停了"在代码里看得见。
    document.addEventListener("visibilitychange", this.onVisibilityChange);
    this.reducedMotion.addEventListener("change", this.onMotionPreference);
    window.addEventListener("pointermove", this.onPointerMove, { passive: true });
    window.addEventListener("pointerdown", this.onPointerDown, { passive: true });
    window.addEventListener("pointerup", this.onPointerUp, { passive: true });
    window.addEventListener("pointercancel", this.onPointerUp, { passive: true });
    document.documentElement.addEventListener("pointerleave", this.onPointerLeave);
    window.addEventListener("blur", this.onPointerLeave);

    this.resize();
    // Canvas text can't trigger a webfont load; once the mono face is in, redraw.
    document.fonts?.load(`600 16px ${getComputedStyle(canvas).fontFamily}`).then(() => {
      if (!this.disposed && this.reducedMotion.matches) this.drawStill();
    });
    this.schedule();
  }

  /** 换色系：只改画布底色，世界不动。 */
  setPalette(rgb: [number, number, number] | null) {
    setRendererPalette(rgb);
    this.resize();
    this.renderer.render(this.world, STEP);
  }

  /**
   * 原地切换明暗调色板。只重画，不重建世界——主题切换时海里的鱼不会重来。
   */
  setLight(light: boolean) {
    this.renderer.setLight(light);
    this.resize();                                  // 重建背景层 + 网格
    this.renderer.render(this.world, STEP);
  }

  /** Switch body-overlap avoidance at runtime (0 off, 1 body, 2 body + fins). */
  setAvoidMode(mode: AvoidMode) {
    this.world.setAvoidMode(mode);
  }

  getAvoidMode() {
    return this.world.getAvoidMode();
  }

  /** Rebuild the ocean without reloading the page. */
  /** 传种子复现同一片海；不传就换一颗新的。 */
  reseed(seed?: number) {
    this.world.reseed(seed);
    this.renderer.clearEffects();
  }

  getSeed() {
    return this.world.getSeed();
  }

  destroy() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.resizeObserver.disconnect();
    this.intersectionObserver.disconnect();
    this.reducedMotion.removeEventListener("change", this.onMotionPreference);
    document.removeEventListener("visibilitychange", this.onVisibilityChange);
    window.removeEventListener("pointermove", this.onPointerMove);
    window.removeEventListener("pointerdown", this.onPointerDown);
    window.removeEventListener("pointerup", this.onPointerUp);
    window.removeEventListener("pointercancel", this.onPointerUp);
    document.documentElement.removeEventListener("pointerleave", this.onPointerLeave);
    window.removeEventListener("blur", this.onPointerLeave);
  }

  /** Ctrl+滚轮只做显示缩放：网格始终按载入时的逻辑尺寸铺，不跟着重排。 */
  private zoomFactor() {
    const dpr = window.devicePixelRatio || 1;
    return Math.min(4, Math.max(0.25, dpr / this.baseDpr));
  }

  private resize() {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return;
    const zoom = this.zoomFactor();
    // 逻辑尺寸 × 基础 DPR = 物理像素；画布仍按原分辨率出图，只是被 CSS 放大。
    const dpr = Math.min(this.baseDpr, 2);
    const width = rect.width * zoom;
    const height = rect.height * zoom;
    this.renderer.resize(width, height, dpr);
    this.world.resize(width, height, this.renderer.cellWidth, this.renderer.cellHeight);
    if (this.reducedMotion.matches) this.drawStill();
  }

  private schedule() {
    cancelAnimationFrame(this.raf);
    if (this.disposed || !this.visible || this.paused || this.reducedMotion.matches) return;
    this.last = performance.now();
    // 首帧立刻画一张，不等累加器攒够
    this.lastDrawTick = this.last;
    this.drawAcc = FRAME_MS;
    this.raf = requestAnimationFrame(this.frame);
  }

  private frame = (now: number) => {
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.acc += dt;
    let steps = 0;
    while (this.acc >= STEP && steps < MAX_STEPS) {
      this.world.step(STEP);
      this.acc -= STEP;
      steps++;
    }
    if (steps === MAX_STEPS) this.acc = 0;
    // 固定 60fps 出图。模拟已经是 60Hz 定步长，高刷屏上多出来的帧只是把同
    // 一份状态重新光栅化一遍，纯烧 GPU。这里用累加器而不是「距上次超过 16ms
    // 就画」——后者在 144Hz 上会变成画两帧停一帧（约 48fps 且节奏不稳）。
    // 余数留到下一帧，长期平均正好 60fps。
    this.drawAcc += now - this.lastDrawTick;
    this.lastDrawTick = now;
    if (this.drawAcc >= FRAME_MS - 0.5) {
      const drawDt = Math.min(0.1, this.drawAcc / 1000);
      // 只扣一个帧长；卡顿超过两帧就清零，避免攒出一串补帧。
      this.drawAcc = this.drawAcc >= FRAME_MS * 2 ? 0 : this.drawAcc - FRAME_MS;
      this.renderer.render(this.world, drawDt);
      this.markFirstFrame();
    }
    this.raf = requestAnimationFrame(this.frame);
  };

  /** Reduced motion: let the ecosystem settle, then show a single frame. */
  private markFirstFrame() {
    if (this.firstFrameDone) return;
    this.firstFrameDone = true;
    this.canvas.classList.add("is-ready");
  }

  private drawStill() {
    if (this.world.time < 4) {
      for (let i = 0; i < 240; i++) this.world.step(STEP);
    }
    this.renderer.render(this.world, STEP);
    this.markFirstFrame();
  }

  private onMotionPreference = () => {
    if (this.reducedMotion.matches) {
      cancelAnimationFrame(this.raf);
      this.drawStill();
    } else {
      this.schedule();
    }
  };

  /** 暂停 / 继续出图（world 的模拟也一起停）。 */
  pause() {
    if (this.paused) return;
    this.paused = true;
    cancelAnimationFrame(this.raf);
  }

  resume() {
    if (!this.paused) return;
    this.paused = false;
    this.schedule();
  }

  /** Stop the loop unless the canvas is both on screen and in a visible tab. */
  private syncVisibility() {
    this.visible = this.intersecting && !document.hidden;
    this.schedule();
  }

  private onVisibilityChange = () => {
    this.syncVisibility();
  };

  private toLocal(e: PointerEvent) {
    const rect = this.canvas.getBoundingClientRect();
    const zoom = this.zoomFactor();
    const x = (e.clientX - rect.left) * zoom;
    const y = (e.clientY - rect.top) * zoom;
    const inside = x >= 0 && y >= 0 && x <= rect.width * zoom && y <= rect.height * zoom;
    return { x, y, inside };
  }

  /** Clicks and hovers over the search UI must not disturb the water. */
  private overUi(e: Event) {
    const target = e.target;
    return target instanceof Element && !!target.closest("[data-ui]");
  }

  private onPointerMove = (e: PointerEvent) => {
    const p = this.world.pointer;
    if (this.overUi(e)) {
      p.active = false;
      return;
    }
    const { x, y, inside } = this.toLocal(e);
    p.x = x;
    p.y = y;
    p.active = inside && e.pointerType !== "touch";
    // Dragging leaves one continuous wake; the renderer stamps the path itself.
  };

  private downAt = { x: 0, y: 0, t: 0 };

  private onPointerDown = (e: PointerEvent) => {
    if (this.overUi(e)) return;
    const { x, y, inside } = this.toLocal(e);
    if (!inside) return;
    this.world.pointer.down = true;
    this.downAt = { x, y, t: performance.now() };
    // No splash here: a press that turns into a drag should only paint a trail.
  };

  private onPointerUp = (e: PointerEvent) => {
    const p = this.world.pointer;
    if (this.overUi(e)) {
      p.down = false;
      return;
    }
    if (p.down) {
      const { x, y, inside } = this.toLocal(e);
      const moved = Math.hypot(x - this.downAt.x, y - this.downAt.y);
      const held = performance.now() - this.downAt.t;
      // Tap = splash. Press-and-drag = trail only, no ring at the start.
      if (inside && moved < 8 && held < 500 && !this.reducedMotion.matches) {
        this.world.splash(x, y);
      }
    }
    p.down = false;
  };

  private onPointerLeave = () => {
    this.world.pointer.active = false;
    this.world.pointer.down = false;
  };
}
