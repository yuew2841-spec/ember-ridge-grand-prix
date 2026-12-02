// car.js — one race car: its arcade physics, its drift and its scrapes.
// One job: turn throttle / brake / steer / handbrake into motion on the
// track, including grass slowdown, boost pads and wall scrapes.

import { PHYSICS, CAR_LENGTH, CAR_WIDTH } from './config.js';
import { nearestOnTrack, boostPadAt, sampleAt, TRACK } from './track.js';

/**
 * A car on the track. Position is the centre of the car; `angle` is the
 * heading; velocity is a true 2D vector so the car can slide sideways
 * while it points somewhere else — that slide is what drifting is.
 */
export class Car {
  constructor(def, isPlayer = false) {
    this.name = def.name;
    this.team = def.team;
    this.color = def.color;
    this.accent = def.accent;
    this.number = def.number;
    this.nose = def.nose;
    this.spoiler = def.spoiler;
    this.isPlayer = isPlayer;
    // Car-specific multipliers on the base physics (see config.js).
    this.topSpeedMul = def.topSpeed;
    this.accelMul = def.accel;
    this.gripMul = def.grip;
    this.skill = def.skill ?? 1;
    this.aggression = def.aggression ?? 0.5;
    this.x = 0;
    this.y = 0;
    this.angle = 0;
    this.vx = 0;
    this.vy = 0;
    this.steer = 0;          // smoothed steering input, -1..1
    this.drifting = false;   // handbrake held while moving fast
    this.offTrack = false;   // on grass right now
    this.onBoost = false;    // on a boost pad right now
    this.scraping = false;   // touching the wall this frame
    this.nearestIndex = 0;   // centreline sample closest to the car
    this.along = 0;          // distance along the track of that sample
    this.lateral = 0;        // signed distance from the centreline
    this.progress = 0;       // total distance travelled along the track
    this.lastAlong = 0;
    this.lap = 1;
    this.finished = false;
    this.finishTime = null;
    this.lapTimes = [];
    this.lapStartTime = 0;
    this.bestLap = null;
    this.cleanCorners = 0;   // corners taken without leaving the road
    this.cornerBraked = false; // braked before the corner we are in now
    this.wasOffTrackInCorner = false;
  }

  /** Place the car on the grid: `row` back from the line, `slot` 0/1 (L/R). */
  placeOnGrid(row, slot) {
    const back = 70 + row * 78;
    const side = slot === 0 ? -30 : 30;
    // Sample the centreline itself `back` px before the line, so the grid
    // follows the road's curve instead of a straight tangent off it.
    const spot = sampleAt(-back);
    const nx = -Math.sin(spot.angle);
    const ny = Math.cos(spot.angle);
    this.x = spot.x + nx * side;
    this.y = spot.y + ny * side;
    this.angle = spot.angle;
    this.vx = 0;
    this.vy = 0;
    this.nearestIndex = 0;
    const near = nearestOnTrack(this.x, this.y, 0);
    this.nearestIndex = near.index;
    this.along = near.along;
    this.lastAlong = near.along;
    this.progress = near.along - TRACK.length; // behind the line: negative
  }

  /** Forward speed along the heading, px/s. Negative means reversing. */
  get forwardSpeed() {
    return this.vx * Math.cos(this.angle) + this.vy * Math.sin(this.angle);
  }

  /** Speed in km/h for the HUD (1 px ~ 0.11 m at this scale). */
  get speedKmh() {
    return Math.round(Math.abs(this.forwardSpeed) * 0.32);
  }

  /**
   * One physics step. `input` is { throttle 0..1, brake 0..1, steer -1..1,
   * handbrake bool }. `dt` is seconds. `raceTime` is seconds since GO.
   */
  update(dt, input, raceTime) {
    const near = nearestOnTrack(this.x, this.y, this.nearestIndex);
    this.nearestIndex = near.index;
    this.along = near.along;
    this.lateral = near.lateral;
    this.offTrack = Math.abs(near.lateral) > TRACK.roadHalfWidth - 4;
    this.onBoost = boostPadAt(near.along) !== null && !this.offTrack;

    // Progress along the loop, wrapped so crossing the line adds up.
    let dAlong = near.along - this.lastAlong;
    if (dAlong < -TRACK.length / 2) dAlong += TRACK.length;
    if (dAlong > TRACK.length / 2) dAlong -= TRACK.length;
    // Ignore teleports / wild jumps: a real car moves < 40 px a frame.
    if (Math.abs(dAlong) < 60) this.progress += dAlong;
    this.lastAlong = near.along;

    const fwdX = Math.cos(this.angle);
    const fwdY = Math.sin(this.angle);
    const rightX = -fwdY;
    const rightY = fwdX;
    let vFwd = this.vx * fwdX + this.vy * fwdY;
    let vLat = this.vx * rightX + this.vy * rightY;

    // --- longitudinal forces ---
    const maxFwd = PHYSICS.maxForwardSpeed * this.topSpeedMul * (this.onBoost ? PHYSICS.boostMaxSpeed / PHYSICS.maxForwardSpeed : 1);
    const grass = this.offTrack;
    if (input.throttle > 0 && vFwd < maxFwd) {
      let a = PHYSICS.engineAccel * this.accelMul * input.throttle;
      if (grass) a *= PHYSICS.grassAccelFactor;
      if (this.onBoost) a += PHYSICS.boostAccel;
      vFwd += a * dt;
    }
    if (input.brake > 0) {
      if (vFwd > 12) vFwd -= PHYSICS.brakeAccel * input.brake * dt;
      else vFwd -= PHYSICS.reverseAccel * input.brake * dt; // creep backwards
    }
    if (this.onBoost && vFwd < PHYSICS.boostMaxSpeed * this.topSpeedMul) {
      vFwd += PHYSICS.boostAccel * dt * 0.6;
    }
    // Air drag, plus the grass speed cap.
    vFwd -= vFwd * PHYSICS.drag * dt;
    if (grass && vFwd > PHYSICS.grassMaxSpeed) vFwd = Math.max(PHYSICS.grassMaxSpeed, vFwd - 700 * dt);
    if (vFwd > maxFwd) vFwd = Math.max(maxFwd, vFwd - 500 * dt);
    if (vFwd < -PHYSICS.maxReverseSpeed) vFwd = -PHYSICS.maxReverseSpeed;
    // No throttle and no brake: gentle rolling stop.
    if (input.throttle === 0 && input.brake === 0 && Math.abs(vFwd) < 8) vFwd = 0;

    // --- steering ---
    const speedFactor = 1 / (1 + Math.max(0, Math.abs(vFwd) - 120) / PHYSICS.steerSpeedFalloff);
    const targetSteer = input.steer;
    this.steer += (targetSteer - this.steer) * Math.min(1, dt * 10);
    const reversing = vFwd < -5;
    const yawRate = this.steer * PHYSICS.steerRate * speedFactor * (reversing ? -1 : 1)
      * Math.min(1, Math.abs(vFwd) / 90);
    this.angle += yawRate * dt * (input.handbrake ? 1.45 : 1);

    // --- lateral slide: grip kills it, the handbrake lets it live ---
    this.drifting = input.handbrake && Math.abs(vFwd) > 170;
    const grip = (this.drifting ? PHYSICS.driftGrip : PHYSICS.grip)
      * this.gripMul * (grass ? PHYSICS.grassGrip / PHYSICS.grip : 1);
    vLat *= Math.exp(-grip * dt);
    if (this.drifting) vLat += this.steer * 260 * dt; // the tail steps out

    // Rebuild the velocity vector from the (rotated) frame.
    const naFwdX = Math.cos(this.angle);
    const naFwdY = Math.sin(this.angle);
    const naRightX = -naFwdY;
    const naRightY = naFwdX;
    this.vx = naFwdX * vFwd + naRightX * vLat;
    this.vy = naFwdY * vFwd + naRightY * vLat;

    this.x += this.vx * dt;
    this.y += this.vy * dt;

    // --- wall: the road edge pushes the car back in, with a scrape ---
    const after = nearestOnTrack(this.x, this.y, this.nearestIndex);
    this.nearestIndex = after.index;
    this.scraping = false;
    const limit = TRACK.roadHalfWidth + CAR_WIDTH * 0.45;
    if (Math.abs(after.lateral) > limit) {
      const over = Math.abs(after.lateral) - limit;
      const side = Math.sign(after.lateral);
      const sample = TRACK.samples[after.index];
      const nx = -Math.sin(sample.angle) * side;
      const ny = Math.cos(sample.angle) * side;
      this.x -= nx * over;
      this.y -= ny * over;
      // Kill the outward velocity, keep most of the forward speed: the
      // scrape costs speed over time (dt-scaled), it never stops the car dead.
      const vn = this.vx * nx + this.vy * ny;
      if (vn * side > 0) {
        this.vx -= nx * vn * (1 - PHYSICS.wallBounce);
        this.vy -= ny * vn * (1 - PHYSICS.wallBounce);
      }
      const scrapeDamp = Math.exp(-2.2 * dt);
      this.vx *= scrapeDamp;
      this.vy *= scrapeDamp;
      this.scraping = true;
      this.wasOffTrackInCorner = true;
    }

    // --- clean-corner bonus: braked before a sharp corner, stayed on road ---
    const curvatureHere = TRACK.samples[after.index].curvature;
    if (Math.abs(curvatureHere) > 0.0016) {
      if (input.brake > 0.4 && vFwd > 200) this.cornerBraked = true;
      if (this.offTrack) this.wasOffTrackInCorner = true;
    } else if (this.cornerBraked) {
      if (!this.wasOffTrackInCorner) this.cleanCorners += 1;
      this.cornerBraked = false;
      this.wasOffTrackInCorner = false;
    }
  }
}
