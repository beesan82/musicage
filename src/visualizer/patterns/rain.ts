import type { VisualizerPresence } from '../discipline';
import { clamp01, flashAt } from '../follow';
import {
  RIPPLE_LIFE_MS, RIPPLE_MAX_RINGS, RIPPLE_SPEED_MIN,
  rippleBirth, rippleLook, rippleOpacity, rippleRadius,
} from './ripple';

type Area = { left: number; top: number; right: number; bottom: number };
const FALL_MS = 120;
const FALL_HEIGHT = 18;
const DROP_RADIUS = 2;

// Avalanche adjacent drop indices before mapping them to independent coordinates.
export function scatter(seed: number, index: number): number {
  'worklet';
  let value = seed ^ Math.imul(index + 1, 0x9e3779b9);
  value = Math.imul(value ^ (value >>> 16), 0x85ebca6b);
  value = Math.imul(value ^ (value >>> 13), 0xc2b2ae35);
  return ((value ^ (value >>> 16)) >>> 0) / 0x100000000;
}

export function rainPoint(seed: number, index: number, area: Area) {
  'worklet';
  return {
    x: area.left + scatter(seed, index * 2) * (area.right - area.left),
    y: area.top + scatter(seed, index * 2 + 1) * (area.bottom - area.top),
  };
}

export function rainBirth(rings: number[], now: number, seed: number, index: number, reading: number, area: Area) {
  'worklet';
  const count = 1 + Math.min(2, Math.floor(3 * clamp01(reading)));
  for (let i = 0; i < count; i++) {
    const point = rainPoint(seed, index + i, area);
    rings = rippleBirth(rings, now, point.x, point.y, RIPPLE_SPEED_MIN);
  }
  return { rings, nextIndex: index + count };
}

export function rainShape(age: number) {
  'worklet';
  const falling = age >= 0 && age < FALL_MS;
  const landed = age >= FALL_MS && age < RIPPLE_LIFE_MS;
  return {
    lift: falling ? FALL_HEIGHT * (1 - age / FALL_MS) : 0,
    drop: falling ? flashAt(age) : 0,
    radius: rippleRadius(age - FALL_MS, RIPPLE_SPEED_MIN),
    ring: landed ? rippleOpacity(age, 1) : 0,
  };
}

export function rainLook(presence?: VisualizerPresence) {
  const look = rippleLook(presence);
  return { stroke: look.stroke, opacity: look.opacity / RIPPLE_MAX_RINGS, dropRadius: DROP_RADIUS };
}

export function rainBudget(presence?: VisualizerPresence) {
  const look = rainLook(presence);
  // Bound every slot at the largest radius and full opacity simultaneously.
  const circumference = 2 * Math.PI * rainShape(RIPPLE_LIFE_MS).radius;
  const flashArea = RIPPLE_MAX_RINGS * Math.PI * DROP_RADIUS ** 2;
  return {
    steadyInk: RIPPLE_MAX_RINGS * circumference * look.stroke * look.opacity,
    flashArea,
    flashInk: flashArea * look.opacity,
  };
}
