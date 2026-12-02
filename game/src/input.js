// input.js — keyboard and mouse, kept in one place.
// One job: remember which keys are down and where the mouse clicked, so
// the game loop and the menus read one shared state object.

export class Input {
  constructor(canvas) {
    this.keys = new Set();
    this.mouseX = 0;
    this.mouseY = 0;
    this.clicked = false;      // true for one frame after a mouse press
    this.clickX = 0;
    this.clickY = 0;
    this.anyKeyPressed = false; // true for one frame after any keydown
    this.pressedKey = null;

    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) {
        e.preventDefault(); // stop the page scrolling while driving
      }
      if (!e.repeat) {
        this.anyKeyPressed = true;
        this.pressedKey = e.key;
      }
      this.keys.add(e.key.length === 1 ? e.key.toLowerCase() : e.key);
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key);
    });
    window.addEventListener('blur', () => this.keys.clear());

    canvas.addEventListener('mousemove', (e) => {
      const rect = canvas.getBoundingClientRect();
      this.mouseX = (e.clientX - rect.left) * (canvas.width / rect.width);
      this.mouseY = (e.clientY - rect.top) * (canvas.height / rect.height);
    });
    canvas.addEventListener('mousedown', (e) => {
      const rect = canvas.getBoundingClientRect();
      this.clickX = (e.clientX - rect.left) * (canvas.width / rect.width);
      this.clickY = (e.clientY - rect.top) * (canvas.height / rect.height);
      this.clicked = true;
    });
  }

  /** Call at the end of each frame: one-frame flags expire. */
  endFrame() {
    this.clicked = false;
    this.anyKeyPressed = false;
    this.pressedKey = null;
  }

  isDown(...names) {
    return names.some((n) => this.keys.has(n));
  }

  /** Driving input for the player car: throttle, brake, steer, handbrake. */
  driveInput() {
    const up = this.isDown('ArrowUp', 'w');
    const down = this.isDown('ArrowDown', 's');
    const left = this.isDown('ArrowLeft', 'a');
    const right = this.isDown('ArrowRight', 'd');
    return {
      throttle: up ? 1 : 0,
      brake: down ? 1 : 0,
      steer: (left ? -1 : 0) + (right ? 1 : 0),
      handbrake: this.isDown(' '),
    };
  }

  /** True while the mouse hovers the rectangle (canvas coordinates). */
  hover(x, y, w, h) {
    return this.mouseX >= x && this.mouseX <= x + w && this.mouseY >= y && this.mouseY <= y + h;
  }

  /** True on the frame the mouse is pressed inside the rectangle. */
  clickedIn(x, y, w, h) {
    return this.clicked && this.clickX >= x && this.clickX <= x + w && this.clickY >= y && this.clickY <= y + h;
  }
}
