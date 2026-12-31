/** Canvas overlay that draws in stage units (800 × 500), whatever the displayed size. */
export const STAGE_W = 800;
export const STAGE_H = 500;

export class AnimationManager {
  constructor(canvas, container) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.layers = [];
    this.motionQuery = matchMedia('(prefers-reduced-motion: reduce)'); // read live so a changed setting applies at once
    this.ro = new ResizeObserver(() => { this.resize(); this.render(0); });
    this.ro.observe(container);
    this.resize();
  }

  get reducedMotion() { return this.motionQuery.matches; }

  addLayer(fn) { this.layers.push(fn); return () => { this.layers = this.layers.filter((l) => l !== fn); }; }

  resize() {
    const { width, height } = this.canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.max(1, Math.round(width * dpr));
    this.canvas.height = Math.max(1, Math.round(height * dpr));
    this.scale = (width * dpr) / STAGE_W;
  }

  render(dt) {
    const { ctx } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    for (const layer of this.layers) layer(ctx, STAGE_W, STAGE_H, dt);
  }

  destroy() { this.ro.disconnect(); }
}
