// Keyboard and mouse for the pilot: stick on WASD/arrows or by dragging the
// mouse, throttle on Shift/Ctrl, +/-, or the wheel. Discrete actions (flaps,
// view, pause...) are reported through a callback so main.js owns the rules.

import { clamp } from './config.js';

const ACTION_KEYS = {
  Space: 'flaps',
  KeyC: 'view',
  KeyP: 'pause',
  Escape: 'pause',
  KeyM: 'mute',
  KeyR: 'restart',
  KeyH: 'help',
  Enter: 'confirm',
  Digit1: 'mission-0',
  Digit2: 'mission-1',
  Digit3: 'mission-2',
};

export class PilotInput {
  constructor(canvas, onAction, onPointer) {
    this.keys = new Set();
    this.dragging = false;
    this.dragPitch = 0;
    this.dragRoll = 0;
    this.wheelThrottle = 0;
    this.mouse = { x: -1, y: -1 };
    this.onAction = onAction;
    this.onPointer = onPointer;

    window.addEventListener('keydown', (event) => {
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.code)) {
        event.preventDefault();
      }
      if (event.repeat) return;
      this.keys.add(event.code);
      const action = ACTION_KEYS[event.code];
      if (action) this.onAction(action);
    });
    window.addEventListener('keyup', (event) => this.keys.delete(event.code));
    window.addEventListener('blur', () => this.keys.clear());

    const toCanvas = (event) => {
      const rect = canvas.getBoundingClientRect();
      return {
        x: ((event.clientX - rect.left) / rect.width) * canvas.width,
        y: ((event.clientY - rect.top) / rect.height) * canvas.height,
      };
    };
    canvas.addEventListener('pointerdown', (event) => {
      const point = toCanvas(event);
      this.mouse = point;
      this.dragging = true;
      this.dragStart = point;
      canvas.setPointerCapture(event.pointerId);
      this.onPointer('down', point);
    });
    canvas.addEventListener('pointermove', (event) => {
      const point = toCanvas(event);
      this.mouse = point;
      if (this.dragging && this.dragStart) {
        this.dragRoll = clamp((point.x - this.dragStart.x) / 190, -1, 1);
        this.dragPitch = clamp((this.dragStart.y - point.y) / 170, -1, 1);
      }
      this.onPointer('move', point);
    });
    const release = (event) => {
      this.dragging = false;
      this.dragPitch = 0;
      this.dragRoll = 0;
      this.onPointer('up', toCanvas(event));
    };
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
    canvas.addEventListener('wheel', (event) => {
      event.preventDefault();
      this.wheelThrottle += clamp(-event.deltaY, -120, 120) / 900;
    }, { passive: false });
  }

  // Continuous controls for one physics step of dt seconds.
  poll(dt) {
    const down = (...codes) => codes.some((code) => this.keys.has(code));
    let pitch = 0;
    let roll = 0;
    if (down('KeyW', 'ArrowUp')) pitch += 1; // W / up arrow: climb
    if (down('KeyS', 'ArrowDown')) pitch -= 1; // S / down arrow: descend
    if (down('KeyA', 'ArrowLeft')) roll -= 1;
    if (down('KeyD', 'ArrowRight')) roll += 1;
    if (this.dragging) {
      pitch = this.dragPitch;
      roll = this.dragRoll;
    }
    let throttleDelta = this.wheelThrottle;
    this.wheelThrottle = 0;
    if (down('ShiftLeft', 'ShiftRight', 'Equal', 'NumpadAdd')) throttleDelta += dt * 0.55;
    if (down('ControlLeft', 'ControlRight', 'Minus', 'NumpadSubtract')) throttleDelta -= dt * 0.55;
    return { pitch, roll, throttleDelta, brake: down('KeyB') };
  }

  get rotateHeld() {
    return this.keys.has('KeyW') || this.keys.has('ArrowUp') || this.keys.has('KeyS') || this.keys.has('ArrowDown');
  }
}
