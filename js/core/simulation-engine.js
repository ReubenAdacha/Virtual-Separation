/** Clock and lifecycle for an experiment. A technique plugs in via attach({ update, reset }). */
export class SimulationEngine {
  constructor({ store, animation, onTick }) {
    this.store = store;
    this.animation = animation;
    this.onTick = onTick;
    this.time = 0;
    this.plugin = null;
    this.raf = 0;
    this.last = 0;
    this.autoPaused = false;
    document.addEventListener('visibilitychange', () => {
      const { status } = this.store.get();
      if (document.hidden && status === 'running') { this.autoPaused = true; this.pause(); }
      else if (!document.hidden && this.autoPaused) { this.autoPaused = false; this.resume(); }
    });
  }

  attach(plugin) { this.plugin = plugin; }

  start() { if (this.store.get().status === 'setup') this.#run(); }
  resume() { if (this.store.get().status === 'paused') this.#run(); }

  pause() {
    if (this.store.get().status !== 'running') return;
    cancelAnimationFrame(this.raf);
    this.store.set({ status: 'paused' });
  }

  complete() {
    cancelAnimationFrame(this.raf);
    this.store.set({ status: 'complete' });
    this.animation.render(0);
    this.onTick();
  }

  reset() {
    cancelAnimationFrame(this.raf);
    this.time = 0;
    this.autoPaused = false;
    this.plugin?.reset?.();
    this.store.set({ status: 'setup' });
    this.animation.render(0);
    this.onTick();
  }

  #run() {
    this.store.set({ status: 'running' });
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.#frame);
  }

  #frame = (now) => {
    const dt = Math.min((now - this.last) / 1000, 0.1);
    this.last = now;
    this.time += dt;
    this.plugin?.update?.(dt, this.store.get());
    this.animation.render(dt);
    this.onTick();
    if (this.store.get().status === 'running') this.raf = requestAnimationFrame(this.#frame);
  };
}
