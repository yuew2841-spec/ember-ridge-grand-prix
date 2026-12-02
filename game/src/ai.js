// ai.js — the rival drivers: how each AI car steers, brakes and overtakes.
// One job: turn a car's position on the track into throttle / brake /
// steer inputs that keep the field close for a whole race.

import { PHYSICS } from './config.js';
import { sampleAt, curvatureAhead, shortestAngleDelta, TRACK } from './track.js';

/**
 * Per-car AI state: a racing-line offset that drifts slowly (so rivals do
 * not all stack on the centreline) and a target speed the car chases.
 */
export class AiDriver {
  constructor(car) {
    this.car = car;
    this.lineOffset = (Math.random() * 2 - 1) * 26; // px off the centreline
    this.offsetTimer = 0;
    this.targetSpeed = 0;
  }

  /**
   * Compute this frame's input for the car. `rivals` are the other cars
   * (for overtaking), `playerProgress` lets the field rubber-band gently
   * so the race stays close instead of spreading out.
   */
  computeInput(dt, rivals, playerProgress) {
    const car = this.car;
    const fwd = Math.max(0, car.forwardSpeed);

    // The racing line wanders slowly; aggression decides how far a driver
    // will swing off it to pass the car ahead.
    this.offsetTimer -= dt;
    if (this.offsetTimer <= 0) {
      this.offsetTimer = 1.6 + Math.random() * 2.2;
      this.lineOffset = (Math.random() * 2 - 1) * 30 * (0.5 + car.aggression);
    }

    // Look ahead further the faster we go, and aim at that point on the line.
    const lookAhead = 110 + fwd * 0.55;
    const aim = sampleAt(car.along + lookAhead);
    const nx = -Math.sin(aim.angle);
    const ny = Math.cos(aim.angle);
    const tx = aim.x + nx * this.lineOffset;
    const ty = aim.y + ny * this.lineOffset;

    // Overtaking: if a rival is close ahead and slower, swing to the side
    // with more room and aim past them.
    let overtakeSide = 0;
    for (const other of rivals) {
      if (other === car) continue;
      const gap = other.progress - car.progress;
      if (gap > 0 && gap < 130) {
        const lateralGap = (other.x - car.x) * nx + (other.y - car.y) * ny;
        if (Math.abs(lateralGap) < 46) {
          overtakeSide = lateralGap > 0 ? -1 : 1;
          break;
        }
      }
    }
    const aimX = tx + nx * overtakeSide * 34;
    const aimY = ty + ny * overtakeSide * 34;

    const desiredAngle = Math.atan2(aimY - car.y, aimX - car.x);
    const angleError = shortestAngleDelta(car.angle, desiredAngle);
    const steer = Math.max(-1, Math.min(1, angleError * 2.4));

    // Corner speed: the sharper the bend ahead, the slower the target.
    // skill scales how late (and how fast) a driver takes each corner.
    const curve = Math.abs(curvatureAhead(car.along, lookAhead * 0.8));
    let cornerSpeed = PHYSICS.maxForwardSpeed * car.topSpeedMul;
    if (curve > 0.0004) {
      // v = sqrt(lateral grip / curvature): a hairpin (R ~ 150 px) wants
      // ~350 px/s, a sweeper (R ~ 500 px) lets the car run flat out.
      cornerSpeed = Math.min(cornerSpeed, Math.sqrt(800 / curve) * car.skill);
    }
    // Rubber band: a car far behind the player gets a little extra pace,
    // a car far ahead eases off, so the field stays in one fight.
    const gapToPlayer = playerProgress - car.progress;
    const band = Math.max(-0.06, Math.min(0.07, gapToPlayer * 0.00012));
    this.targetSpeed = cornerSpeed * (1 + band);

    // If we are pointed badly wrong (spun, or pushed wide), lift off.
    const pointingWrong = Math.abs(angleError) > 0.9;
    const throttle = pointingWrong ? 0 : (fwd < this.targetSpeed ? 1 : 0.25);
    const brake = fwd > this.targetSpeed + 30 ? 1 : 0;

    return { throttle, brake, steer, handbrake: false };
  }
}
