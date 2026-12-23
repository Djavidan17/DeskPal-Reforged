// Pet engine: movement, physics, animation playback. No DOM, no Electron: unit-testable.
// (x, y) is always the point on the screen where the feet line / centre of the pose canvas sits.
(function (root) {
  const GRAVITY = 2300, VMAX = 2600, SLEEP_AFTER = 5 * 60e3, URGENT_AFTER = 30e3, SURPRISE_EVERY = 60 * 60e3;
  const lerp = (a, b, k) => a + (b - a) * k;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  class Engine {
    constructor(pack, bbox, opt = {}) {
      this.pack = pack; this.bbox = bbox; // bbox[pose] = {l,t,r,b} as canvas fractions
      this.rand = opt.rand || Math.random;
      this.size = opt.size || 1; this.wander = opt.wander !== false;
      this.displays = opt.displays || [{ x: 0, y: 0, width: 1280, height: 720 }];
      this.now = 0; this.agent = { state: 'idle', since: 0 }; this.queue = []; this.tired = false;
      this.mode = 'ground'; this.vx = 0; this.vy = 0; this.side = 'left'; this.angle = 0;
      this.act = null; this.lastActive = 0; this.lastSurprise = 0; this.asleep = false;
      const d = this.displays[0];
      this.x = d.x + d.width * 0.8; this.y = this.floorOf(d); this.home = d;
      this.nextDecision = 2500; this.play('idle');
    }
    get S() { return (160 / (this.pack.stand_height || 0.76)) * this.size; }
    get floorF() { return this.pack.floor; }
    floorOf(d) { return d.y + d.height; }
    display() { // the screen she is on: containing point, else nearest
      const cy = this.y - this.S * 0.4; let best = null, bd = Infinity;
      for (const d of this.displays) {
        const dx = Math.max(d.x - this.x, 0, this.x - d.x - d.width), dy = Math.max(d.y - cy, 0, cy - d.y - d.height);
        const q = dx * dx + dy * dy; if (q < bd) { bd = q; best = d; }
      }
      return best;
    }
    half() { return this.S * 0.18; }

    // ---- animation playback ----
    play(name, force) {
      if (!this.pack.animations[name]) name = 'idle';
      if (this.anim === name && !force) return;
      const a = this.pack.animations[name];
      this.prevPose = this.pose; this.anim = name; this.a = a; this.fi = 0; this.left = a.repeat || 1;
      if (a.hold) this.fi = Math.floor(this.rand() * a.frames.length);
      this.pose = a.frames[this.fi][0]; this.fT = 0; this.aT = 0; this.done = false; this.frameSeq = (this.frameSeq || 0) + 1;
    }
    stepAnim(ms) {
      this.fT += ms; this.aT += ms;
      while (!this.done && this.fT >= this.a.frames[this.fi][1]) {
        const over = this.fT - this.a.frames[this.fi][1];
        if (this.fi + 1 >= this.a.frames.length && !this.a.loop && --this.left <= 0) { this.done = true; break; }
        this.fi = (this.fi + 1) % this.a.frames.length;
        this.prevPose = this.pose; this.pose = this.a.frames[this.fi][0]; this.fT = over; this.frameSeq++;
      }
    }

    // ---- input from the app ----
    setDisplays(list) {
      if (!list.length) return; this.displays = list;
      if (this.mode === 'drag') return;
      const d = this.display();
      this.x = clamp(this.x, d.x + this.half(), d.x + d.width - this.half());
      if (this.mode === 'ground') this.y = this.floorOf(d); else this.drop();
      if (this.act && this.act.kind === 'walk') this.act = null;
    }
    setSize(s) { this.size = s; this.setDisplays(this.displays); }
    setWander(on) { this.wander = on; if (!on && this.act) this.act = null; if (!on && (this.mode === 'climb' || this.mode === 'ceiling')) this.drop(); }
    setAgent(state) {
      if (state === this.agent.state) return;
      this.agent = { state, since: this.now };
      if (state !== 'idle') this.wake();
      // A reaction that leads back to work makes no sense while she is asking for you.
      if (state === 'attention') this.queue = [];
      if (state !== 'idle' && this.act) { this.act = null; }
      if (state !== 'idle' && (this.mode === 'climb' || this.mode === 'ceiling')) this.drop();
      if (this.mode === 'ground' && !this.landing && !this.shot) this.play(this.base());
      if (state === 'attention' && this.shot) { this.shot = null; if (this.mode === 'ground') this.play(this.base()); }
    }
    pulse(name) { // one-shot reaction
      if (!this.pack.animations[name]) return;
      this.wake();
      if (name === 'celebrating' && this.rand() < 0.03) { name = 'rare_surprise'; this.lastSurprise = this.now; }
      if (name === 'rare_surprise') this.lastSurprise = this.now;
      this.act = null;
      if (this.mode === 'climb' || this.mode === 'ceiling') this.drop();
      this.queue = [name]; // the newest reaction wins
      if (this.mode === 'ground' && !this.landing) this.nextShot();
    }
    wake() { this.lastActive = this.now; if (this.asleep) { this.asleep = false; if (this.mode === 'ground') this.play('idle'); } }
    nextShot() { this.shot = this.queue.shift() || null; if (this.shot) this.play(this.shot, true); else { this.play(this.base()); this.nextDecision = Math.max(this.nextDecision, this.now + 2500); } return !!this.shot; }
    base() {
      switch (this.agent.state) {
        case 'attention': return this.now - this.agent.since >= URGENT_AFTER ? 'attention_urgent' : 'attention';
        case 'working': return 'working';
        case 'thinking': return 'thinking';
      }
      if (this.asleep) return 'sleep';
      if (this.tired) return this.pack.animations.tired ? 'tired' : 'sit';
      return 'idle';
    }
    busy() { return this.agent.state !== 'idle'; }

    grab(cx, cy) {
      this.wake(); this.mode = 'drag'; this.act = null; this.shot = null; this.landing = false; this.hist = [];
      this.dvx = 0; this.play('drag'); this.dragTo(cx, cy);
    }
    dragTo(cx, cy) {
      if (this.mode !== 'drag') return;
      this.hist.push({ t: this.now, x: cx, y: cy }); while (this.hist.length > 2 && this.now - this.hist[0].t > 100) this.hist.shift();
      this.x = cx; const b = this.bbox.drag_hang; this.y = cy + (this.floorF - b.t - 0.02) * this.S;
    }
    release() {
      if (this.mode !== 'drag') return;
      const h = this.hist, a = h[0], b = h[h.length - 1], dt = Math.max(0.016, (b.t - a.t) / 1000);
      const still = this.now - b.t > 90;
      this.vx = still ? 0 : clamp((b.x - a.x) / dt, -VMAX, VMAX); this.vy = still ? 0 : clamp((b.y - a.y) / dt, -VMAX, VMAX);
      this.startFall(Math.hypot(this.vx, this.vy));
    }
    teleport(d) { if (this.mode !== 'ground' || this.busy() || this.shot) return; this.act = null; this.x = d.x + d.width * 0.8; this.y = this.floorOf(d); this.shot = 'compacting'; this.play('compacting', true); }
    drop() { this.vx = 0; this.vy = 0; this.startFall(0); }
    startFall(speed) { this.mode = 'air'; this.act = null; this.fallFrom = this.y; this.throwSpeed = speed; this.jumping = false; this.play('fall'); }
    jump(dir) {
      this.act = null; this.landing = false; this.mode = 'crouch'; this.jumpDir = dir; this.play('jump_launch', true);
    }

    // ---- per-frame ----
    tick(ms) {
      ms = Math.min(ms, 60); this.now += ms; const dt = ms / 1000; this.stepAnim(ms);
      const d = this.display();
      if (this.mode === 'drag') this.tickDrag(dt);
      else if (this.mode === 'air') this.tickAir(dt);
      else if (this.mode === 'crouch') { if (this.done || this.aT > 800) { this.mode = 'air'; this.jumping = true; this.fallFrom = this.y; this.throwSpeed = 0; this.vy = -640; this.vx = this.jumpDir * 210; this.play('jump_air'); } }
      else if (this.mode === 'climb') this.tickClimb(dt, d);
      else if (this.mode === 'ceiling') this.tickCeiling(dt, d);
      else this.tickGround(dt, d);
      if (this.mode !== 'drag') this.angle = lerp(this.angle, 0, Math.min(1, dt * 8));
    }
    tickDrag(dt) {
      const h = this.hist, a = h[0], b = h[h.length - 1];
      const v = this.now - b.t > 90 || b.t === a.t ? 0 : (b.x - a.x) / ((b.t - a.t) / 1000);
      this.dvx = lerp(this.dvx, v, Math.min(1, dt * 10));
      const want = this.dvx < -140 ? 'drag_left' : this.dvx > 140 ? 'drag_right' : Math.abs(this.dvx) < 70 ? 'drag' : this.anim;
      this.play(want);
      this.angle = lerp(this.angle, clamp(this.dvx / 60, -14, 14), Math.min(1, dt * 9));
    }
    tickAir(dt) {
      const o = this.x; this.vy = Math.min(VMAX, this.vy + GRAVITY * dt); this.x += this.vx * dt; this.y += this.vy * dt;
      if (this.vy < 0) this.fallFrom = Math.min(this.fallFrom, this.y);
      const probe = this.y - this.S * 0.4, h = this.half();
      const open = x => this.displays.some(d => x >= d.x && x <= d.x + d.width && probe >= d.y - 4000 && probe <= d.y + d.height);
      const edge = this.x + Math.sign(this.vx) * h;
      if (this.vx && !open(edge)) { // bounce off the outer edge of the desktop
        this.x = o; this.vx *= -0.4;
      }
      const d = this.display(), top = d.y + (this.floorF - 0.1) * this.S;
      this.x = clamp(this.x, Math.min(...this.displays.map(q => q.x)) + h, Math.max(...this.displays.map(q => q.x + q.width)) - h);
      if (this.y < top && !this.displays.some(q => q !== d && this.x >= q.x && this.x <= q.x + q.width && q.y < d.y)) { this.y = top; if (this.vy < 0) this.vy = 0; }
      const fl = this.floorOf(d);
      if (this.vy >= 0 && this.y >= fl) { this.y = fl; this.land(fl - this.fallFrom); }
    }
    land(dist) {
      const s = this.throwSpeed; this.mode = 'ground'; this.vx = this.vy = 0; this.landing = true; this.nextDecision = this.now + 1800;
      this.play(this.jumping ? 'land_good' : s > 1900 ? 'land_flop' : dist > 400 || s > 1000 ? 'land_hard' : 'land_good', true);
      this.jumping = false;
    }
    tickGround(dt, d) {
      this.y = this.floorOf(d);
      if (this.landing) { if (!this.done && this.aT < 4000) return; this.landing = false; this.nextShot(); return; }
      if (this.shot) { if (!this.done && this.aT < 15000) return; this.shot = null; this.nextShot(); return; }
      if (this.queue.length) { this.nextShot(); return; }
      if (this.busy()) { this.act = null; this.lastActive = this.now; this.play(this.base()); return; }
      if (!this.asleep && this.now - this.lastActive > SLEEP_AFTER) { this.asleep = true; this.act = null; }
      if (this.asleep) { this.play(this.base()); return; }
      const a = this.act;
      if (a) {
        if (a.kind === 'walk') {
          const dir = Math.sign(a.to - this.x); this.x += dir * 62 * Math.sqrt(this.size) * dt; this.play(dir < 0 ? 'walk_left' : 'walk_right');
          if ((a.to - this.x) * dir <= 0) { this.x = a.to; this.act = null; if (a.climb) this.startClimb(a.climb, d); else { this.play('idle'); this.nextDecision = this.now + 1500 + this.rand() * 5000; } }
        } else if (a.kind === 'timed' && (this.now >= a.until || (a.once && (this.done || this.aT > 15000)))) { this.act = null; this.play(this.base()); this.nextDecision = this.now + 2000 + this.rand() * 5000; }
        return;
      }
      this.play(this.base());
      if (this.now >= this.nextDecision) this.decide(d);
    }
    decide(d) {
      const r = this.rand();
      this.nextDecision = this.now + 3000 + this.rand() * 5000;
      if (this.tired) return;
      if (this.now - this.lastSurprise > SURPRISE_EVERY && this.rand() < 0.08) { this.pulse0('rare_surprise'); return; }
      if (!this.wander) { if (r < 0.4) this.timed('idle_fidget'); else if (r < 0.6) this.timed('sit', 6000 + this.rand() * 9000); return; }
      const L = d.x + this.half(), R = d.x + d.width - this.half();
      if (r < 0.46) {
        const dist = 120 + this.rand() * 520; let dir = this.rand() < 0.5 ? -1 : 1;
        if (this.x + dir * dist < L || this.x + dir * dist > R) dir = -dir;
        this.act = { kind: 'walk', to: clamp(this.x + dir * dist, L, R) };
      } else if (r < 0.62) this.timed('idle_fidget');
      else if (r < 0.74) this.timed('sit', 6000 + this.rand() * 9000);
      else if (r < 0.84) { let dir = this.rand() < 0.5 ? -1 : 1; if (this.x + dir * 170 < L || this.x + dir * 170 > R) dir = -dir; this.jump(dir); }
      else { const side = this.x - L < R - this.x ? 'left' : 'right'; this.act = { kind: 'walk', to: side === 'left' ? L : R, climb: side }; }
    }
    pulse0(n) { this.lastSurprise = this.now; this.shot = n; this.play(n, true); }
    timed(name, ms) { this.act = { kind: 'timed', until: ms ? this.now + ms : Infinity, once: !ms }; this.play(name, true); }
    wallX(d) { const b = this.bbox.climb_1.l; return this.side === 'left' ? d.x + (0.5 - b) * this.S : d.x + d.width - (0.5 - b) * this.S; }
    ceilY(d) { return d.y + (this.floorF - this.bbox.ceiling_1.t) * this.S; }
    startClimb(side, d) {
      this.side = side; this.mode = 'climb'; this.x = this.wallX(d); this.play('climb');
      const top = this.ceilY(d), bot = this.floorOf(d);
      this.climbTo = this.rand() < 0.6 ? top : lerp(bot, top, 0.3 + this.rand() * 0.6);
    }
    tickClimb(dt, d) {
      this.lastActive = Math.max(this.lastActive, this.now - SLEEP_AFTER + 1);
      this.x = this.wallX(d); this.y -= 46 * Math.sqrt(this.size) * dt;
      if (this.y > this.climbTo) return;
      if (this.climbTo > this.ceilY(d) + 1 || this.rand() < 0.2) { this.x = clamp(this.x, d.x + this.half(), d.x + d.width - this.half()); this.drop(); return; }
      this.mode = 'ceiling'; this.y = this.ceilY(d); this.play('ceiling');
      const dir = this.side === 'left' ? 1 : -1; this.dir = dir;
      this.x = this.side === 'left' ? d.x + this.half() : d.x + d.width - this.half();
      this.ceilTo = clamp(this.x + dir * (150 + this.rand() * d.width * 0.6), d.x + this.half(), d.x + d.width - this.half());
    }
    tickCeiling(dt, d) {
      this.y = this.ceilY(d); this.x += this.dir * 42 * Math.sqrt(this.size) * dt;
      if ((this.ceilTo - this.x) * this.dir <= 0) this.drop();
    }

    // ---- what to draw ----
    view() {
      const a = this.a, fx = a.fx || [], S = this.S, t = this.aT, dur = a.frames[this.fi][1];
      let sx = 1, sy = 1, rot = 0, dx = 0, dy = 0, alpha = 1;
      const anchor = this.pack.poses[this.pose].anchor || 'feet';
      const hopT = Math.min(1, this.fT / 300), wave = Math.sin(Math.PI * hopT);
      for (const f of fx) switch (f) {
        case 'breathe': { const k = Math.sin(t / 3600 * 2 * Math.PI); sy *= 1 + 0.010 * k; sx *= 1 - 0.005 * k; break; }
        case 'breathe_slow': { const k = Math.sin(t / 6000 * 2 * Math.PI); sy *= 1 + 0.012 * k; sx *= 1 - 0.006 * k; break; }
        case 'sway': rot += 1.2 * Math.sin(t / 4200 * 2 * Math.PI); break;
        case 'walk_bob': dy -= 3 * Math.abs(Math.sin(t / 150 * Math.PI / 2)); break;
        case 'type_bob': dy -= 1.5 * Math.abs(Math.sin(t / 130 * Math.PI)); break;
        case 'hop': dy -= 10 * wave; break;
        case 'spin_hop': dy -= t < 500 ? 14 * Math.sin(Math.PI * t / 500) : 0; break;
        case 'pendulum': rot += this.angle + (Math.abs(this.angle) < 2 ? 1.8 * Math.sin(t / 1500 * 2 * Math.PI) : 0); break;
        case 'climb_bob': dy -= 2 * wave; break;
        case 'squash': { const k = Math.min(1, this.fT / dur); sx *= lerp(1, 1.12, k); sy *= lerp(1, 0.86, k); break; }
        case 'stretch': if (this.vy < 0) { const k = clamp(-this.vy / 640, 0, 1); sx *= lerp(1, 0.92, k); sy *= lerp(1, 1.1, k); } break;
        case 'fall_stretch': { const k = clamp(this.vy / 1800, 0, 1) * 0.12; sy *= 1 + k; sx *= 1 - k / 2; break; }
        case 'land_squash': { const k = Math.exp(-t / 110) * Math.cos(t / 60); sx *= 1 + 0.18 * k; sy *= 1 - 0.2 * k; break; }
        case 'shake_once': if (t < 500) dx += 7 * (1 - t / 500) * Math.sin(t / 28); break;
        case 'poof': if (t < 400) { const k = Math.sin(Math.PI * t / 400); sx *= 1 - 0.4 * k; sy *= 1 - 0.4 * k; alpha *= 1 - 0.6 * k; } break;
      }
      const xf = a.xfade || 0, blend = xf && this.prevPose && this.prevPose !== this.pose && this.fT < xf ? this.fT / xf : 1;
      return { x: this.x, y: this.y, S, pose: this.pose, prev: blend < 1 ? this.prevPose : null, blend, anchor, sx, sy, rot, dx, dy, alpha,
        mirror: !!(a.mirror_on_right_wall && this.mode === 'climb' && this.side === 'right' && this.pack.poses[this.pose].mirror),
        particles: a.particles || [], animKey: this.anim, t, mode: this.mode };
    }
    // Slow frame rate is enough when only breathing.
    lively() { return this.mode !== 'ground' || this.shot || this.landing || !!(this.act && this.act.kind === 'walk') || this.busy(); }
  }
  if (typeof module !== 'undefined') module.exports = { Engine }; else root.Engine = Engine;
})(this);
