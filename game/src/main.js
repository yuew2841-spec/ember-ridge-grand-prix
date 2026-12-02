// main.js — the game loop and the race itself: menu, countdown, racing,
// laps, positions, pause, results. One job: own the state machine and
// step every car once per fixed tick.

import { LAP_COUNT, PLAYER_CARS, AI_DRIVERS, GAME_TITLE } from './config.js';
import { TRACK, wrapDistance } from './track.js';
import { Car } from './car.js';
import { AiDriver } from './ai.js';
import { Input } from './input.js';
import { AudioEngine } from './audio.js';
import { Renderer, formatTime } from './render.js';

const canvas = document.getElementById('game');
const statusLine = document.getElementById('status');
const FIXED_DT = 1 / 60;

class Race {
  constructor() {
    this.renderer = new Renderer(canvas);
    this.input = new Input(canvas);
    this.audio = new AudioEngine();
    this.phase = 'menu'; // menu | countdown | racing | paused | finished
    this.carIndex = 0;
    this.carChoices = PLAYER_CARS;
    this.cars = [];
    this.aiDrivers = new Map();
    this.player = null;
    this.raceTime = 0;
    this.countdown = 0;
    this.countdownValue = '3';
    this.lastCount = 4;
    this.position = 6;
    this.wrongWay = false;
    this.wrongWayTimer = 0;
    this.flashMessage = '';
    this.flashTimer = 0;
    this.finalPosition = 6;
    this.finalStandings = [];
    this.menuStartButton = null;
    this.menuCardRects = [];
    this.resultsButton = null;
    this.menuPan = 0;
    this.accumulator = 0;
    this.lastTimestamp = 0;
    this.autopilot = false; // playtest only: AI drives the player car
    this.testInput = null;  // playtest only: overrides the keyboard
    this.debug = null;
  }

  /** Build the grid: the player's pick at the back, five rivals ahead. */
  buildGrid() {
    this.cars = [];
    this.aiDrivers = new Map();
    const playerDef = PLAYER_CARS[this.carIndex];
    this.player = new Car(playerDef, true);
    const grid = [this.player];
    for (const def of AI_DRIVERS) grid.push(new Car(def, false));
    // Shuffle the AI grid order; the player always starts last.
    const aiCars = grid.slice(1);
    for (let i = aiCars.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [aiCars[i], aiCars[j]] = [aiCars[j], aiCars[i]];
    }
    const ordered = [...aiCars, this.player];
    ordered.forEach((car, i) => {
      const row = Math.floor(i / 2);
      const slot = i % 2;
      car.placeOnGrid(row, slot);
      car.lap = 1;
      car.lapStartTime = 0;
      car.lapTimes = [];
      car.bestLap = null;
      car.progress = car.progress; // set by placeOnGrid (behind the line)
      car.finished = false;
      car.finishTime = null;
      if (!car.isPlayer) this.aiDrivers.set(car, new AiDriver(car));
    });
    // The player gets an AI driver too, used only when the maker's own
    // playtest script turns autopilot on; real play always uses the keys.
    this.aiDrivers.set(this.player, new AiDriver(this.player));
    this.cars = ordered;
    this.raceTime = 0;
    this.position = this.cars.length;
    this.finalStandings = [];
    this.renderer.skidMarks = [];
    this.renderer.particles = [];
    this.renderer.snapCameraTo(this.player);
  }

  startCountdown() {
    this.buildGrid();
    this.phase = 'countdown';
    this.countdown = 3.6;
    this.lastCount = 4;
    this.countdownValue = '3';
    this.audio.init();
  }

  /** Crossed the start line: open the lap that is now running. */
  openLap(car, now) {
    car.lap += 1;
    car.lapStartTime = now;
    if (car.isPlayer) {
      if (car.lap === LAP_COUNT) this.flash('FINAL LAP', 2.2);
      else this.flash(`LAP ${car.lap}`, 1.6);
    }
  }

  /** Close the lap that just ended and record its time. */
  closeLap(car, now) {
    const t = now - car.lapStartTime;
    if (t > 5) { // ignore junk laps from a reset or a teleport
      car.lapTimes.push(t);
      if (car.bestLap === null || t < car.bestLap) car.bestLap = t;
    }
  }

  flash(message, seconds) {
    this.flashMessage = message;
    this.flashTimer = seconds;
  }

  /** Race positions by progress; finished cars keep their finish order. */
  computePositions() {
    const sorted = [...this.cars].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.progress - a.progress;
    });
    this.position = sorted.indexOf(this.player) + 1;
    return sorted;
  }

  /** One fixed step of the race. */
  step(dt) {
    if (this.phase === 'countdown') {
      this.countdown -= dt;
      const n = Math.ceil(this.countdown);
      if (n !== this.lastCount && n > 0) {
        this.lastCount = n;
        this.countdownValue = String(n);
        this.audio.countdownTick(false);
      }
      if (this.countdown <= 0.6 && this.countdownValue !== 'GO!') {
        this.countdownValue = 'GO!';
        this.audio.countdownTick(true);
        this.flash('GO!', 0.9);
      }
      if (this.countdown <= 0) {
        this.phase = 'racing';
        for (const car of this.cars) car.lapStartTime = 0;
      }
      return;
    }
    if (this.phase !== 'racing') return;

    this.raceTime += dt;
    const playerProgress = this.player.progress;

    for (const car of this.cars) {
      if (car.finished) continue;
      let input;
      if (car.isPlayer) {
        if (this.testInput) input = this.testInput;
        else if (this.autopilot) input = this.aiDrivers.get(car).computeInput(dt, this.cars, playerProgress);
        else input = this.input.driveInput();
      } else {
        input = this.aiDrivers.get(car).computeInput(dt, this.cars, playerProgress);
      }
      const beforeLap = car.lap;
      car.update(dt, input, this.raceTime);
      // Lap bookkeeping: progress crossing a whole loop closes a lap.
      const lapNow = Math.floor(car.progress / TRACK.length) + 1;
      if (lapNow > beforeLap) {
        this.closeLap(car, this.raceTime);
        if (lapNow <= LAP_COUNT) this.openLap(car, this.raceTime);
        else {
          car.finished = true;
          car.finishTime = this.raceTime;
          if (car.isPlayer) this.finishRace();
        }
      }
      // Skid marks and dust while drifting, scraping or off track.
      if (car.drifting || car.scraping || car.offTrack) {
        this.renderer.addSkid(car, dt);
      }
    }
    this.renderer.updateParticles(dt);
    this.computePositions();

    // Wrong way: the player's progress is shrinking while moving.
    if (this.player.forwardSpeed > 60 && this.player.progress < playerProgress - 1) {
      this.wrongWayTimer += dt;
    } else {
      this.wrongWayTimer = 0;
    }
    this.wrongWay = this.wrongWayTimer > 1.2;

    // Engine sound follows the player's speed.
    const speed01 = Math.min(1, Math.abs(this.player.forwardSpeed) / 700);
    this.audio.update(speed01, this.player.drifting, this.player.scraping, true);

    if (this.flashTimer > 0) this.flashTimer -= dt;
  }

  /** The player crossed the line: freeze the standings and show them. */
  finishRace() {
    const sorted = this.computePositions();
    // Any rival that has not finished yet is behind the player; show their
    // gap in seconds, estimated from the distance still to cover.
    this.finalPosition = sorted.indexOf(this.player) + 1;
    this.finalStandings = sorted.map((car) => {
      if (car.finished) return { car, timeText: formatTime(car.finishTime) };
      const gap = this.player.finishTime !== null
        ? Math.max(0.1, (this.player.progress - car.progress) / 500)
        : 0;
      return { car, timeText: car === this.player ? formatTime(car.finishTime) : `+${gap.toFixed(1)}s` };
    });
    this.phase = 'finished';
    this.flashTimer = 0;
    this.audio.fanfare();
    this.audio.update(0, false, false, false);
  }

  /** Menu input: pick a car, start with a click or Enter. */
  updateMenu() {
    this.menuPan += 0.0004;
    this.renderer.cameraX = 1300 + Math.cos(this.menuPan) * 300;
    this.renderer.cameraY = 875 + Math.sin(this.menuPan * 1.3) * 200;
    for (const rect of this.menuCardRects) {
      if (this.input.clickedIn(rect.x, rect.y, rect.w, rect.h)) {
        this.carIndex = rect.index;
        this.audio.init();
        this.audio.beep(660, 0.08);
      }
    }
    if (this.menuStartButton && this.input.clickedIn(
      this.menuStartButton.x, this.menuStartButton.y,
      this.menuStartButton.w, this.menuStartButton.h,
    )) {
      this.startCountdown();
      return;
    }
    if (this.input.anyKeyPressed && (this.input.pressedKey === 'Enter' || this.input.pressedKey === ' ')) {
      this.startCountdown();
      return;
    }
    if (this.input.anyKeyPressed && (this.input.pressedKey === 'ArrowLeft' || this.input.pressedKey === 'a')) {
      this.carIndex = (this.carIndex + this.carChoices.length - 1) % this.carChoices.length;
    }
    if (this.input.anyKeyPressed && (this.input.pressedKey === 'ArrowRight' || this.input.pressedKey === 'd')) {
      this.carIndex = (this.carIndex + 1) % this.carChoices.length;
    }
  }

  updateFinished() {
    if (this.resultsButton && this.input.clickedIn(
      this.resultsButton.x, this.resultsButton.y,
      this.resultsButton.w, this.resultsButton.h,
    )) {
      this.phase = 'menu';
      return;
    }
    if (this.input.anyKeyPressed && (this.input.pressedKey === 'r' || this.input.pressedKey === 'R' || this.input.pressedKey === 'Enter')) {
      this.phase = 'menu';
    }
  }

  /** Global keys: pause, restart, mute. */
  handleGlobalKeys() {
    if (!this.input.anyKeyPressed) return;
    const k = this.input.pressedKey;
    if (k === 'p' || k === 'P') {
      if (this.phase === 'racing') { this.phase = 'paused'; this.audio.update(0, false, false, false); }
      else if (this.phase === 'paused') this.phase = 'racing';
    }
    if (k === 'r' || k === 'R') {
      if (this.phase === 'racing' || this.phase === 'paused' || this.phase === 'finished') {
        this.startCountdown();
      }
    }
    if (k === 'm' || k === 'M') this.audio.toggleMute();
    if (k === 'Escape' && this.phase === 'finished') this.phase = 'menu';
  }

  frame(timestamp) {
    const dtMs = this.lastTimestamp ? timestamp - this.lastTimestamp : 16;
    this.lastTimestamp = timestamp;
    const dt = Math.min(0.1, dtMs / 1000);

    this.handleGlobalKeys();

    if (this.phase === 'menu') this.updateMenu();
    else if (this.phase === 'finished') this.updateFinished();

    if (this.phase === 'countdown' || this.phase === 'racing') {
      this.accumulator += dt;
      let guard = 0;
      while (this.accumulator >= FIXED_DT && guard < 5) {
        this.step(FIXED_DT);
        this.accumulator -= FIXED_DT;
        guard++;
      }
      if (guard === 5) this.accumulator = 0;
    }

    if (this.phase === 'racing' || this.phase === 'countdown' || this.phase === 'paused') {
      this.renderer.updateCamera(this.player, dt);
    }

    // Draw.
    if (this.phase === 'menu') {
      this.renderer.drawMenu(this, this.input, this.carIndex);
    } else {
      this.renderer.drawRace(this);
      this.renderer.drawHud(this);
      if (this.phase === 'finished') this.renderer.drawResults(this);
    }

    // Screen-reader status line.
    const status = this.phase === 'racing'
      ? `${GAME_TITLE}: lap ${Math.min(this.player.lap, LAP_COUNT)} of ${LAP_COUNT}, ${this.position} of ${this.cars.length}, ${this.player.speedKmh} km/h`
      : `${GAME_TITLE}: ${this.phase}`;
    if (statusLine.textContent !== status) statusLine.textContent = status;

    this.input.endFrame();
    requestAnimationFrame((t) => this.frame(t));
  }

  start() {
    this.renderer.resize();
    window.addEventListener('resize', () => this.renderer.resize());
    this.buildGrid();
    this.phase = 'menu';
    this.renderer.snapCameraTo(this.player);

    // Debug hooks used by the maker's own playtest script (not part of play):
    // jump the player to just before the finish line to check the results
    // screen, and read the live race state from the console.
    window.__racingGame = {
      race: this,
      state: () => ({
        phase: this.phase,
        lap: this.player?.lap,
        position: this.position,
        progress: this.player?.progress,
        along: this.player?.along,
        x: this.player?.x,
        y: this.player?.y,
        trackLength: TRACK.length,
        curvature: this.player ? TRACK.samples[this.player.nearestIndex].curvature : 0,
        speedKmh: this.player?.speedKmh,
        offTrack: this.player?.offTrack,
        drifting: this.player?.drifting,
        scraping: this.player?.scraping,
        raceTime: this.raceTime,
        countdownValue: this.countdownValue,
        cars: this.cars.map((c) => ({ name: c.name, lap: c.lap, progress: Math.round(c.progress), finished: c.finished })),
      }),
      autopilot: (on) => { this.autopilot = !!on; return this.autopilot; },
      setTestInput: (input) => { this.testInput = input; return true; },
      clearTestInput: () => { this.testInput = null; return true; },
      skipToFinish: () => {
        if (this.phase !== 'racing') return false;
        const p = this.player;
        p.progress = TRACK.length * LAP_COUNT - 120;
        p.lap = LAP_COUNT;
        // Plausible, self-consistent lap times for the results screen:
        // lap 3 opens at 26.34s, so the two laps behind it must add to that,
        // and the total then equals the finish time by construction.
        this.raceTime = 39.3;
        p.lapTimes = [13.41, 12.93];
        p.bestLap = 12.93;
        p.lapStartTime = 26.34;
        p.cleanCorners = 4;
        // Place the player on the track near the line, moving forward.
        const s = TRACK.samples[0];
        p.x = s.x - Math.cos(s.angle) * 150;
        p.y = s.y - Math.sin(s.angle) * 150;
        p.angle = s.angle;
        p.vx = Math.cos(s.angle) * 500;
        p.vy = Math.sin(s.angle) * 500;
        p.nearestIndex = TRACK.count - 8;
        p.lastAlong = wrapDistance(p.progress);
        return true;
      },
    };
    requestAnimationFrame((t) => this.frame(t));
  }
}

const race = new Race();
race.start();
