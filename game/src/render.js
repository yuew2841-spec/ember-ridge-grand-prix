// render.js — everything the player sees: camera, cars, skid marks, dust,
// speed lines, HUD, minimap, countdown, menus and the results screen.
// One job: turn the race state into one canvas frame, and nothing else.

import { COLORS, CAR_LENGTH, CAR_WIDTH, LAP_COUNT, TRACK_NAME, GAME_TITLE } from './config.js';
import { drawTrack, drawMinimap, TRACK } from './track.js';

const TAU = Math.PI * 2;

/** Format seconds as M:SS.mmm for lap times. */
export function formatTime(seconds) {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return '--:--.---';
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, '0')}`;
}

/** Ordinal for race position: 1 -> 1st, 2 -> 2nd, 3 -> 3rd ... */
export function ordinal(n) {
  if (n === 1) return '1st';
  if (n === 2) return '2nd';
  if (n === 3) return '3rd';
  return `${n}th`;
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.cameraX = 0;
    this.cameraY = 0;
    this.zoom = 0.85;
    this.skidMarks = []; // {x1,y1,x2,y2,alpha} fading tyre-mark segments
    this.particles = []; // {x,y,vx,vy,life,maxLife,size,color}
    this.shake = 0;      // camera shake amount, decays every frame
    this.lastSkid = new WeakMap(); // car -> [{x,y},{x,y}] last wheel positions
  }

  resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.viewW = w;
    this.viewH = h;
  }

  /** Camera follows the player with a speed lookahead; zoom opens up as the car goes faster. */
  updateCamera(player, dt) {
    const speed01 = Math.min(1, Math.abs(player.forwardSpeed) / 700);
    const targetZoom = 0.92 - speed01 * 0.22;
    this.zoom += (targetZoom - this.zoom) * Math.min(1, dt * 2.5);
    const lookX = Math.cos(player.angle) * 70 * speed01;
    const lookY = Math.sin(player.angle) * 70 * speed01;
    const tx = player.x + lookX;
    const ty = player.y + lookY;
    const k = Math.min(1, dt * 5);
    this.cameraX += (tx - this.cameraX) * k;
    this.cameraY += (ty - this.cameraY) * k;
    this.shake = Math.max(0, this.shake - dt * 22);
  }

  snapCameraTo(player) {
    this.cameraX = player.x;
    this.cameraY = player.y;
  }

  /** Leave a skid mark and dust where a drifting or scraping car was. */
  addSkid(car, dt) {
    const rearX = car.x - Math.cos(car.angle) * (CAR_LENGTH / 2 - 4);
    const rearY = car.y - Math.sin(car.angle) * (CAR_LENGTH / 2 - 4);
    const nx = -Math.sin(car.angle);
    const ny = Math.cos(car.angle);
    const prev = this.lastSkid.get(car) || [null, null];
    const next = [null, null];
    for (const side of [-1, 1]) {
      const wx = rearX + nx * side * (CAR_WIDTH / 2 - 2);
      const wy = rearY + ny * side * (CAR_WIDTH / 2 - 2);
      const idx = side === -1 ? 0 : 1;
      const p = prev[idx];
      if (p && Math.hypot(wx - p.x, wy - p.y) < 40) {
        this.skidMarks.push({ x1: p.x, y1: p.y, x2: wx, y2: wy, alpha: 0.55 });
      }
      next[idx] = { x: wx, y: wy };
    }
    this.lastSkid.set(car, next);
    if (this.skidMarks.length > 900) this.skidMarks.splice(0, this.skidMarks.length - 900);
    if (car.offTrack || car.drifting) {
      this.particles.push({
        x: rearX, y: rearY,
        vx: (Math.random() - 0.5) * 60, vy: (Math.random() - 0.5) * 60,
        life: 0.6, maxLife: 0.6, size: 5 + Math.random() * 7,
        color: car.offTrack ? '190,170,120' : '200,200,200',
      });
    }
    if (car.scraping) {
      this.shake = Math.max(this.shake, 5);
      for (let i = 0; i < 3; i++) {
        this.particles.push({
          x: car.x, y: car.y,
          vx: (Math.random() - 0.5) * 260, vy: (Math.random() - 0.5) * 260,
          life: 0.3, maxLife: 0.3, size: 2 + Math.random() * 2,
          color: '255,210,60',
        });
      }
    }
  }

  updateParticles(dt) {
    for (const p of this.particles) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    for (const m of this.skidMarks) m.alpha -= dt * 0.05;
    this.skidMarks = this.skidMarks.filter((m) => m.alpha > 0.03);
  }

  /**
   * Paint grass under everything the camera can see, including past the
   * world's edge: without this the corners of the screen go black when the
   * camera follows a car near the edge of the map.
   */
  fillBeyondWorld(scale = this.zoom) {
    const ctx = this.ctx;
    const halfW = this.viewW / 2 / scale + 60;
    const halfH = this.viewH / 2 / scale + 60;
    ctx.fillStyle = COLORS.grassDark;
    ctx.fillRect(this.cameraX - halfW, this.cameraY - halfH, halfW * 2, halfH * 2);
  }

  /** Draw one car from above. Nose, spoiler and roof differ per car def. */
  drawCar(car) {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(car.x, car.y);
    ctx.rotate(car.angle);
    // Soft shadow.
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.roundRect(-CAR_LENGTH / 2 + 3, -CAR_WIDTH / 2 + 3, CAR_LENGTH, CAR_WIDTH, 7);
    ctx.fill();
    // Wheels (four black blocks, the front pair turns with steering).
    ctx.fillStyle = '#15161a';
    const steerVis = car.isPlayer ? car.steer * 0.35 : 0;
    this.drawWheel(-CAR_LENGTH / 2 + 9, -CAR_WIDTH / 2 - 2, steerVis);
    this.drawWheel(-CAR_LENGTH / 2 + 9, CAR_WIDTH / 2 - 3, steerVis);
    this.drawWheel(CAR_LENGTH / 2 - 12, -CAR_WIDTH / 2 - 2, 0);
    this.drawWheel(CAR_LENGTH / 2 - 12, CAR_WIDTH / 2 - 3, 0);
    // Body: nose shape differs per car.
    ctx.fillStyle = car.color;
    ctx.beginPath();
    const L = CAR_LENGTH / 2;
    const W = CAR_WIDTH / 2;
    if (car.nose === 'long') {
      ctx.moveTo(L + 4, -W * 0.55);
      ctx.lineTo(L - 6, -W);
      ctx.lineTo(-L + 4, -W);
      ctx.lineTo(-L, -W * 0.7);
      ctx.lineTo(-L, W * 0.7);
      ctx.lineTo(-L + 4, W);
      ctx.lineTo(L - 6, W);
      ctx.lineTo(L + 4, W * 0.55);
    } else if (car.nose === 'square') {
      ctx.roundRect(-L, -W, CAR_LENGTH, CAR_WIDTH, 5);
    } else {
      ctx.moveTo(L + 2, -W * 0.4);
      ctx.lineTo(L - 10, -W);
      ctx.lineTo(-L + 2, -W);
      ctx.lineTo(-L, -W * 0.6);
      ctx.lineTo(-L, W * 0.6);
      ctx.lineTo(-L + 2, W);
      ctx.lineTo(L - 10, W);
      ctx.lineTo(L + 2, W * 0.4);
    }
    ctx.closePath();
    ctx.fill();
    // Accent stripe down the centre.
    ctx.fillStyle = car.accent;
    ctx.fillRect(-L + 8, -2.5, CAR_LENGTH - 14, 5);
    // Cockpit.
    ctx.fillStyle = '#1b2430';
    ctx.beginPath();
    ctx.roundRect(-6, -W * 0.55, 16, W * 1.1, 4);
    ctx.fill();
    ctx.fillStyle = 'rgba(180,220,255,0.5)';
    ctx.beginPath();
    ctx.roundRect(2, -W * 0.45, 6, W * 0.9, 3);
    ctx.fill();
    // Spoiler: shape differs per car.
    ctx.fillStyle = '#20222a';
    if (car.spoiler === 'high') {
      ctx.fillRect(-L - 3, -W - 3, 5, CAR_WIDTH + 6);
      ctx.fillStyle = car.color;
      ctx.fillRect(-L - 3, -W - 3, 5, 3);
      ctx.fillRect(-L - 3, W, 5, 3);
    } else if (car.spoiler === 'wide') {
      ctx.fillRect(-L - 5, -W - 5, 6, CAR_WIDTH + 10);
    } else {
      ctx.fillRect(-L - 2, -W + 2, 4, CAR_WIDTH - 4);
    }
    // Race number on the roof, readable from above.
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(car.number), -L + 15, 0);
    // Player marker: a small gold triangle above the car.
    if (car.isPlayer) {
      ctx.fillStyle = '#ffd23e';
      ctx.beginPath();
      ctx.moveTo(0, -W - 14);
      ctx.lineTo(-6, -W - 24);
      ctx.lineTo(6, -W - 24);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  drawWheel(x, y, steerAngle) {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(steerAngle);
    ctx.fillRect(-4, 0, 9, 5);
    ctx.restore();
  }

  /** The race view: track, marks, particles, cars, speed lines. */
  drawRace(state) {
    const ctx = this.ctx;
    const { viewW, viewH } = this;
    const shakeX = this.shake > 0 ? (Math.random() - 0.5) * this.shake : 0;
    const shakeY = this.shake > 0 ? (Math.random() - 0.5) * this.shake : 0;
    ctx.clearRect(0, 0, viewW, viewH);
    ctx.save();
    ctx.translate(viewW / 2 + shakeX, viewH / 2 + shakeY);
    ctx.scale(this.zoom, this.zoom);
    ctx.translate(-this.cameraX, -this.cameraY);
    this.fillBeyondWorld();
    drawTrack(ctx);
    // Skid marks.
    ctx.lineCap = 'round';
    for (const m of this.skidMarks) {
      ctx.strokeStyle = `rgba(20,20,24,${m.alpha.toFixed(3)})`;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(m.x1, m.y1);
      ctx.lineTo(m.x2, m.y2);
      ctx.stroke();
    }
    // Particles (dust, sparks).
    for (const p of this.particles) {
      ctx.fillStyle = `rgba(${p.color},${(p.life / p.maxLife * 0.7).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (p.life / p.maxLife), 0, TAU);
      ctx.fill();
    }
    // Cars, furthest first so the leader never hides behind a rival.
    const cars = [...state.cars].sort((a, b) => a.progress - b.progress);
    for (const car of cars) this.drawCar(car);
    ctx.restore();

    // Speed lines at high speed: streaks at the screen edges.
    const speed01 = Math.min(1, Math.abs(state.player.forwardSpeed) / 700);
    if (speed01 > 0.55) {
      ctx.save();
      ctx.globalAlpha = (speed01 - 0.55) * 1.4;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      const cx = viewW / 2;
      const cy = viewH / 2;
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * TAU + state.raceTime * 0.4;
        const r0 = Math.min(viewW, viewH) * 0.42;
        const r1 = r0 + 26 + Math.random() * 30;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
        ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  /** Shared panel helper for HUD blocks. */
  panel(x, y, w, h) {
    const ctx = this.ctx;
    ctx.fillStyle = COLORS.hudPanel;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 10);
    ctx.fill();
  }

  /** HUD during the race: lap, position, speed, lap times, minimap. */
  drawHud(state) {
    const ctx = this.ctx;
    const { viewW, viewH } = this;
    const player = state.player;
    ctx.textBaseline = 'alphabetic';

    // Top-left: lap counter + track name.
    this.panel(14, 12, 210, 64);
    ctx.fillStyle = COLORS.hudText;
    ctx.font = 'bold 26px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`LAP ${Math.min(player.lap, LAP_COUNT)}/${LAP_COUNT}`, 28, 42);
    ctx.fillStyle = COLORS.hudDim;
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillText(TRACK_NAME, 28, 62);

    // Top-centre: race position, big.
    const pos = state.position;
    ctx.textAlign = 'center';
    ctx.fillStyle = COLORS.hudAccent;
    ctx.font = 'bold 40px system-ui, sans-serif';
    ctx.fillText(ordinal(pos), viewW / 2, 52);
    ctx.fillStyle = COLORS.hudDim;
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillText(`of ${state.cars.length}`, viewW / 2, 70);

    // Top-right: speed + boost hint.
    this.panel(viewW - 184, 12, 170, 64);
    ctx.textAlign = 'right';
    ctx.fillStyle = COLORS.hudText;
    ctx.font = 'bold 34px system-ui, sans-serif';
    ctx.fillText(`${player.speedKmh}`, viewW - 66, 48);
    ctx.font = '14px system-ui, sans-serif';
    ctx.fillStyle = COLORS.hudDim;
    ctx.fillText('km/h', viewW - 28, 48);
    if (player.onBoost) {
      ctx.fillStyle = '#29d3e8';
      ctx.font = 'bold 13px system-ui, sans-serif';
      ctx.fillText('BOOST!', viewW - 28, 66);
    } else if (player.offTrack) {
      ctx.fillStyle = '#ffb02e';
      ctx.font = 'bold 13px system-ui, sans-serif';
      ctx.fillText('OFF TRACK', viewW - 28, 66);
    } else if (player.drifting) {
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 13px system-ui, sans-serif';
      ctx.fillText('DRIFT!', viewW - 28, 66);
    }

    // Bottom-left: lap times.
    this.panel(14, viewH - 108, 250, 94);
    ctx.textAlign = 'left';
    ctx.fillStyle = COLORS.hudDim;
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillText('LAST LAP', 28, viewH - 80);
    ctx.fillText('BEST LAP', 28, viewH - 56);
    ctx.fillText('CLEAN CORNERS', 28, viewH - 32);
    ctx.fillStyle = COLORS.hudText;
    ctx.font = 'bold 15px system-ui, sans-serif';
    const lastLap = player.lapTimes.length ? player.lapTimes[player.lapTimes.length - 1] : null;
    ctx.fillText(formatTime(lastLap), 170, viewH - 80);
    ctx.fillText(formatTime(player.bestLap), 170, viewH - 56);
    ctx.fillText(`+${player.cleanCorners * 50} pts`, 170, viewH - 32);

    // Bottom-right: minimap + race clock.
    drawMinimap(ctx, viewW - 226, viewH - 176, 200, 134, state.cars);
    ctx.textAlign = 'right';
    ctx.fillStyle = COLORS.hudText;
    ctx.font = 'bold 16px system-ui, sans-serif';
    ctx.fillText(formatTime(state.raceTime), viewW - 20, viewH - 186);

    // Countdown or GO, above the cars so the grid stays visible.
    if (state.phase === 'countdown') {
      const n = state.countdownValue;
      ctx.textAlign = 'center';
      ctx.fillStyle = n === 'GO!' ? '#7CFC00' : COLORS.hudAccent;
      ctx.font = 'bold 110px system-ui, sans-serif';
      ctx.fillText(n, viewW / 2, viewH / 2 - 110);
      ctx.fillStyle = COLORS.hudText;
      ctx.font = '20px system-ui, sans-serif';
      ctx.fillText('Hold UP / W to launch — brake late, drift the hairpin', viewW / 2, viewH / 2 - 60);
    }

    // Pause overlay.
    if (state.phase === 'paused') {
      ctx.fillStyle = 'rgba(8,10,14,0.6)';
      ctx.fillRect(0, 0, viewW, viewH);
      ctx.fillStyle = COLORS.hudText;
      ctx.textAlign = 'center';
      ctx.font = 'bold 44px system-ui, sans-serif';
      ctx.fillText('PAUSED', viewW / 2, viewH / 2 - 10);
      ctx.font = '18px system-ui, sans-serif';
      ctx.fillStyle = COLORS.hudDim;
      ctx.fillText('P to resume · R to restart · M to mute', viewW / 2, viewH / 2 + 30);
    }

    // "Wrong way" warning when the player drives backwards.
    if (state.phase === 'racing' && state.wrongWay) {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ff5a4e';
      ctx.font = 'bold 30px system-ui, sans-serif';
      ctx.fillText('WRONG WAY!', viewW / 2, 116);
    }

    // Lap flash message (e.g. "LAP 2" / "FINAL LAP").
    if (state.flashMessage && state.flashTimer > 0) {
      ctx.textAlign = 'center';
      ctx.globalAlpha = Math.min(1, state.flashTimer);
      ctx.fillStyle = COLORS.hudAccent;
      ctx.font = 'bold 36px system-ui, sans-serif';
      ctx.fillText(state.flashMessage, viewW / 2, viewH / 2 - 120);
      ctx.globalAlpha = 1;
    }
  }

  /** Title menu: game name, car picker, start button, controls. */
  drawMenu(state, input, carIndex) {
    const ctx = this.ctx;
    const { viewW, viewH } = this;
    // Backdrop: the track from above, slowly panning.
    ctx.clearRect(0, 0, viewW, viewH);
    ctx.save();
    ctx.translate(viewW / 2, viewH / 2);
    ctx.scale(0.42, 0.42);
    ctx.translate(-this.cameraX, -this.cameraY);
    this.fillBeyondWorld(0.42);
    drawTrack(ctx);
    ctx.restore();
    ctx.fillStyle = 'rgba(8, 12, 16, 0.55)';
    ctx.fillRect(0, 0, viewW, viewH);

    ctx.textAlign = 'center';
    ctx.fillStyle = COLORS.hudAccent;
    ctx.font = 'bold 54px system-ui, sans-serif';
    ctx.fillText(GAME_TITLE, viewW / 2, 108);
    ctx.fillStyle = COLORS.hudText;
    ctx.font = '20px system-ui, sans-serif';
    ctx.fillText(`${TRACK_NAME}  ·  ${LAP_COUNT} laps  ·  6 cars  ·  brake late, drift the hairpin`, viewW / 2, 146);

    // Car cards.
    const cards = state.carChoices;
    const cardW = 250;
    const cardH = 200;
    const gap = 24;
    const totalW = cards.length * cardW + (cards.length - 1) * gap;
    const startX = (viewW - totalW) / 2;
    const cardY = 190;
    cards.forEach((car, i) => {
      const x = startX + i * (cardW + gap);
      const selected = i === carIndex;
      const hovered = input.hover(x, cardY, cardW, cardH);
      ctx.fillStyle = selected ? 'rgba(255, 210, 62, 0.22)' : 'rgba(12, 16, 22, 0.78)';
      ctx.beginPath();
      ctx.roundRect(x, cardY, cardW, cardH, 12);
      ctx.fill();
      ctx.strokeStyle = selected ? COLORS.hudAccent : (hovered ? '#ffffff' : 'rgba(255,255,255,0.25)');
      ctx.lineWidth = selected ? 3 : 1.5;
      ctx.stroke();
      // Car preview, drawn big.
      ctx.save();
      ctx.translate(x + cardW / 2, cardY + 78);
      ctx.scale(1.7, 1.7);
      ctx.rotate(0);
      const preview = { ...car, x: 0, y: 0, angle: 0, steer: 0, isPlayer: false };
      this.drawCar(preview);
      ctx.restore();
      ctx.fillStyle = COLORS.hudText;
      ctx.font = 'bold 22px system-ui, sans-serif';
      ctx.fillText(`${car.name}  #${car.number}`, x + cardW / 2, cardY + 132);
      ctx.fillStyle = COLORS.hudDim;
      ctx.font = '14px system-ui, sans-serif';
      ctx.fillText(car.team, x + cardW / 2, cardY + 156);
      ctx.fillText(car.blurb, x + cardW / 2, cardY + 178);
    });

    // Start button.
    const btnW = 300;
    const btnH = 58;
    const btnX = viewW / 2 - btnW / 2;
    const btnY = cardY + cardH + 34;
    const btnHover = input.hover(btnX, btnY, btnW, btnH);
    ctx.fillStyle = btnHover ? '#ffd23e' : '#e8b90a';
    ctx.beginPath();
    ctx.roundRect(btnX, btnY, btnW, btnH, 12);
    ctx.fill();
    ctx.fillStyle = '#1a1a1a';
    ctx.font = 'bold 24px system-ui, sans-serif';
    ctx.fillText('START RACE', viewW / 2, btnY + 38);

    ctx.fillStyle = COLORS.hudDim;
    ctx.font = '15px system-ui, sans-serif';
    ctx.fillText('W / ↑ accelerate · S / ↓ brake & reverse · A D / ← → steer · SPACE handbrake drift', viewW / 2, btnY + 96);
    ctx.fillText('Click a car to pick it · Enter starts · P pauses · R restarts · M mutes', viewW / 2, btnY + 122);
    ctx.fillText('Cyan chevrons are boost pads. Red/white curbs mark the sharp corners.', viewW / 2, btnY + 148);
    state.menuStartButton = { x: btnX, y: btnY, w: btnW, h: btnH };
    state.menuCardRects = cards.map((_, i) => ({
      x: startX + i * (cardW + gap), y: cardY, w: cardW, h: cardH, index: i,
    }));
  }

  /** Results screen after the player crosses the line. */
  drawResults(state) {
    const ctx = this.ctx;
    const { viewW, viewH } = this;
    ctx.fillStyle = 'rgba(8, 12, 16, 0.72)';
    ctx.fillRect(0, 0, viewW, viewH);
    const player = state.player;
    const pos = state.finalPosition;
    ctx.textAlign = 'center';
    ctx.fillStyle = COLORS.hudAccent;
    ctx.font = 'bold 52px system-ui, sans-serif';
    ctx.fillText(pos === 1 ? 'YOU WIN!' : `FINISHED ${ordinal(pos).toUpperCase()}`, viewW / 2, 120);
    ctx.fillStyle = COLORS.hudText;
    ctx.font = '20px system-ui, sans-serif';
    ctx.fillText(`${TRACK_NAME} · ${LAP_COUNT} laps · ${player.name} #${player.number}`, viewW / 2, 158);

    // Standings table.
    const rows = state.finalStandings;
    const tableX = viewW / 2 - 260;
    let y = 210;
    ctx.font = 'bold 18px system-ui, sans-serif';
    rows.forEach((row, i) => {
      const isPlayer = row.car === player;
      ctx.fillStyle = isPlayer ? 'rgba(255, 210, 62, 0.18)' : 'rgba(255,255,255,0.05)';
      ctx.beginPath();
      ctx.roundRect(tableX, y - 24, 520, 34, 8);
      ctx.fill();
      ctx.fillStyle = isPlayer ? COLORS.hudAccent : COLORS.hudText;
      ctx.textAlign = 'left';
      ctx.fillText(`${i + 1}.`, tableX + 16, y);
      ctx.fillText(`${row.car.name}  #${row.car.number} — ${row.car.team}`, tableX + 52, y);
      ctx.textAlign = 'right';
      ctx.fillText(row.timeText, tableX + 504, y);
      y += 42;
    });

    // Player stats.
    y += 16;
    ctx.fillStyle = COLORS.hudDim;
    ctx.font = '17px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`Total time  ${formatTime(player.finishTime)}      Best lap  ${formatTime(player.bestLap)}      Clean corners  ${player.cleanCorners}  (+${player.cleanCorners * 50} pts)`, viewW / 2, y);
    y += 34;
    ctx.fillText(`Lap times:  ${player.lapTimes.map(formatTime).join('   ·   ')}`, viewW / 2, y);

    // Restart button.
    const btnW = 300;
    const btnH = 56;
    const btnX = viewW / 2 - btnW / 2;
    const btnY = y + 34;
    ctx.fillStyle = '#e8b90a';
    ctx.beginPath();
    ctx.roundRect(btnX, btnY, btnW, btnH, 12);
    ctx.fill();
    ctx.fillStyle = '#1a1a1a';
    ctx.font = 'bold 22px system-ui, sans-serif';
    ctx.fillText('RACE AGAIN  (R)', viewW / 2, btnY + 37);
    state.resultsButton = { x: btnX, y: btnY, w: btnW, h: btnH };
  }
}
