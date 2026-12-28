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
// The setting's `bold`: a harder rain. More drops at once and on every beat,
// larger, falling from higher, with wider and thicker rings.
export const RAIN_BOLD_SLOTS = 6;
export const RAIN_BOLD_SPEED = 95;
const BOLD_FALL_HEIGHT = 36;
const BOLD_DROP_RADIUS = 3.2;

/** The most drops out at once. */
export function rainSlots(bold?: boolean): number {
  'worklet';
  return bold === true ? RAIN_BOLD_SLOTS : RIPPLE_MAX_RINGS;
}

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

export function rainBirth(
  rings: number[], now: number, seed: number, index: number, reading: number, area: Area, bold?: boolean,
) {
  'worklet';
  const least = bold === true ? 2 : 1;
  const speed = bold === true ? RAIN_BOLD_SPEED : RIPPLE_SPEED_MIN;
  const count = least + Math.min(2, Math.floor(3 * clamp01(reading)));
  for (let i = 0; i < count; i++) {
    const point = rainPoint(seed, index + i, area);
    rings = rippleBirth(rings, now, point.x, point.y, speed, rainSlots(bold));
  }
  return { rings, nextIndex: index + count };
}

export function rainShape(age: number, bold?: boolean) {
  'worklet';
  const height = bold === true ? BOLD_FALL_HEIGHT : FALL_HEIGHT;
  const speed = bold === true ? RAIN_BOLD_SPEED : RIPPLE_SPEED_MIN;
  const falling = age >= 0 && age < FALL_MS;
  const landed = age >= FALL_MS && age < RIPPLE_LIFE_MS;
  return {
    lift: falling ? height * (1 - age / FALL_MS) : 0,
    drop: falling ? flashAt(age) : 0,
    radius: rippleRadius(age - FALL_MS, speed),
    ring: landed ? rippleOpacity(age, 1) : 0,
  };
}

export function rainLook(presence?: VisualizerPresence, bold?: boolean) {
  const look = rippleLook(presence);
  if (bold === true) {
    return { stroke: look.stroke * 1.5, opacity: look.opacity / RAIN_BOLD_SLOTS, dropRadius: BOLD_DROP_RADIUS };
  }
  return { stroke: look.stroke, opacity: look.opacity / RIPPLE_MAX_RINGS, dropRadius: DROP_RADIUS };
}

export function rainBudget(presence?: VisualizerPresence, bold?: boolean) {
  const look = rainLook(presence, bold);
  const slots = rainSlots(bold);
  // Bound every slot at the largest radius and full opacity simultaneously.
  const circumference = 2 * Math.PI * rainShape(RIPPLE_LIFE_MS, bold).radius;
  const flashArea = slots * Math.PI * look.dropRadius ** 2;
  return {
    steadyInk: slots * circumference * look.stroke * look.opacity,
    flashArea,
    flashInk: flashArea * look.opacity,
  };
}
