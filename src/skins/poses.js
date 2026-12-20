// Poses for the skin viewer. Built-in skinview3d animations plus our own.
// Joint directions (skinview3d): arm/leg rotation.x < 0 swings forward; leftArm.z > 0 and rightArm.z < 0 lift sideways.
import { IdleAnimation, WalkingAnimation, RunningAnimation, WaveAnimation, CrouchAnimation, FunctionAnimation } from 'skinview3d';

const ease = (t) => 1 - Math.pow(1 - Math.min(1, t), 3);
const lerp = (a, b, t) => a + (b - a) * t;

/** A held pose that eases in from standing, with a little breathing so it never looks frozen. */
function held(target, { breathe = 0.03, extra } = {}) {
  return () => new FunctionAnimation((p, progress) => {
    const k = ease(progress * 2.2);
    const s = p.skin;
    for (const [part, axes] of Object.entries(target)) {
      const obj = part === 'player' ? p : s[part];
      if (!obj) continue;
      for (const [ax, v] of Object.entries(axes)) {
        if (ax === 'py') obj.position.y = lerp(0, v, k);
        else obj.rotation[ax] = lerp(0, v, k);
      }
    }
    const b = Math.sin(progress * 2.4) * breathe;
    s.leftArm.rotation.z += b; s.rightArm.rotation.z -= b;
    extra?.(p, progress, k);
  });
}

export const POSES = [
  { id: 'idle', label: 'Idle', make: () => new IdleAnimation() },
  { id: 'walk', label: 'Walk', make: () => new WalkingAnimation() },
  { id: 'run', label: 'Run', make: () => new RunningAnimation() },
  { id: 'wave', label: 'Wave', make: () => new WaveAnimation('right') },
  { id: 'crouch', label: 'Crouch', make: () => { const a = new CrouchAnimation(); a.runOnce = true; a.showProgress = true; return a; } },
  { id: 'sit', label: 'Sit', seat: true, make: held({
    rightLeg: { x: -Math.PI / 2, y: 0.12 }, leftLeg: { x: -Math.PI / 2, y: -0.12 },
    rightArm: { x: -0.35, z: -0.08 }, leftArm: { x: -0.35, z: 0.08 }, player: { py: -6 },
  }) },
  { id: 'victory', label: 'Victory', make: () => new FunctionAnimation((p, t) => {
    const k = ease(t * 2.2), bounce = Math.abs(Math.sin(t * 5));
    p.skin.rightArm.rotation.z = lerp(0, -2.6, k) - bounce * 0.15;
    p.skin.leftArm.rotation.z = lerp(0, 2.6, k) + bounce * 0.15;
    p.skin.head.rotation.x = lerp(0, -0.25, k);
    p.position.y = bounce * 1.6 * k;
    p.skin.rightLeg.rotation.x = -bounce * 0.15; p.skin.leftLeg.rotation.x = -bounce * 0.15;
  }) },
  { id: 'dance', label: 'Dance', make: () => new FunctionAnimation((p, t) => {
    const s = Math.sin(t * 6), c = Math.cos(t * 6);
    p.skin.rightArm.rotation.x = s * 0.9; p.skin.leftArm.rotation.x = -s * 0.9;
    p.skin.rightArm.rotation.z = -0.4 - Math.abs(c) * 0.5; p.skin.leftArm.rotation.z = 0.4 + Math.abs(c) * 0.5;
    p.skin.head.rotation.z = s * 0.15; p.skin.head.rotation.y = c * 0.25;
    p.rotation.z = s * 0.06; p.position.y = Math.abs(c) * 0.9;
    p.skin.rightLeg.rotation.z = Math.max(0, s) * 0.25; p.skin.leftLeg.rotation.z = Math.min(0, s) * 0.25;
  }) },
  { id: 'zombie', label: 'Zombie', make: () => new FunctionAnimation((p, t) => {
    const s = Math.sin(t * 3);
    p.skin.rightArm.rotation.x = -Math.PI / 2 + s * 0.08; p.skin.leftArm.rotation.x = -Math.PI / 2 - s * 0.08;
    p.skin.rightLeg.rotation.x = s * 0.35; p.skin.leftLeg.rotation.x = -s * 0.35;
    p.skin.head.rotation.z = Math.sin(t * 1.3) * 0.12; p.skin.head.rotation.x = 0.1;
  }) },
  { id: 'salute', label: 'Salute', make: held({ rightArm: { x: -2.55, z: 0.7 }, head: { x: -0.08 } }, { breathe: 0.01 }) },
  { id: 'point', label: 'Point', make: held({ rightArm: { x: -Math.PI / 2, y: 0.2 }, head: { y: 0.25 } }, { breathe: 0.015 }) },
  { id: 'tpose', label: 'T-pose', make: held({ rightArm: { z: -Math.PI / 2 }, leftArm: { z: Math.PI / 2 } }, { breathe: 0 }) },
];

export function resetPlayer(p) {
  p.resetJoints();
  p.position.set(0, 0, 0);
  p.rotation.set(0, 0, 0);
}
