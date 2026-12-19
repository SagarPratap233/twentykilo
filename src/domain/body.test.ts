import { describe, expect, it } from 'vitest'
import { bodyShape, circumferences, type ShapeInput } from './bodyShape'
import { nextTarget, projectBody, projectionAt, projectLift, type ProjectionInput } from './bodyProjection'
import { addDays } from './trend'

const man: ShapeInput = { sex: 'male', heightCm: 175, leanKg: 62, fatKg: 14 }

describe('body shape', () => {
  it('two people with different reports get visibly different bodies', () => {
    const lean = bodyShape(man)
    const heavy = bodyShape({ ...man, fatKg: 32 })
    expect(heavy.front.waist - lean.front.waist).toBeGreaterThan(5)
    expect(heavy.side.waist).toBeGreaterThan(lean.side.waist)
    expect(heavy.front.waist - lean.front.waist).toBeGreaterThan(heavy.front.calf - lean.front.calf) // fat shows at the waist first
  })
  it('muscle widens shoulders and arms more than the waist', () => {
    const a = circumferences(man)
    const b = circumferences({ ...man, leanKg: 72 })
    expect(b.upperArm / a.upperArm).toBeGreaterThan(b.waist / a.waist)
  })
  it('uses tape measurements, and keeps them as the starting point for later weeks', () => {
    const taped = { ...man, tape: { waist: 100 } }
    const today = bodyShape(taped)
    expect(today.front.waist).toBeCloseTo((2 * 100) / (Math.PI * 1.75), 5)
    expect(bodyShape(taped, { leanKg: 62, fatKg: 10 }).front.waist).toBeLessThan(today.front.waist)
  })
  it('uses arm lean mass from a report', () => expect(bodyShape({ ...man, segments: { armKg: 4.2 } }).front.upperArm).toBeGreaterThan(bodyShape(man).front.upperArm))
})

const base: ProjectionInput = { sex: 'male', ageYears: 30, experience: '1_3y', leanKg: 64, fatKg: 16, weeklyChangeKg: 0.1, sessionsPerWeek: 4, proteinShare: 1 }

describe('body projection', () => {
  it('can be redone by hand', () => {
    const p = projectBody(base)
    expect(p.effort).toBe(1)
    // 0.25–0.75% of 80 kg a month = 0.2–0.6 kg; ÷ 4.345 weeks
    expect(p.leanPerWeek.likely).toBeCloseTo(0.4 / 4.345, 6)
    expect(p.fatPerWeek.likely).toBeCloseTo(0.1 - 0.4 / 4.345, 6)
    expect(p.weeks).toHaveLength(13)
    expect(p.weeks[12]!.leanKg.likely).toBeCloseTo(64 + (12 * 0.4) / 4.345, 6)
  })
  it('never builds muscle faster than the range allows, however much you train', () => {
    expect(projectBody({ ...base, sessionsPerWeek: 9, proteinShare: 3 }, 'train4').leanPerWeek.high).toBeCloseTo(0.6 / 4.345, 6)
  })
  it('never goes under a healthy body-fat floor', () => {
    const p = projectBody({ ...base, fatKg: 7, weeklyChangeKg: -0.6 })
    const end = p.weeks[12]!
    expect(p.atFloor).toBe(true)
    expect(end.fatKg.likely / (end.fatKg.likely + end.leanKg.likely)).toBeGreaterThanOrEqual(0.0799)
    const below = projectBody({ ...base, fatKg: 4, weeklyChangeKg: -0.5 })
    expect(below.weeks[12]!.fatKg.likely).toBe(4)
  })
  it('training and protein make a difference; no training while losing costs muscle', () => {
    const lazy = { ...base, sessionsPerWeek: 2, proteinShare: 0.3 }
    expect(projectBody(lazy, 'protein').leanPerWeek.likely).toBeGreaterThan(projectBody(lazy).leanPerWeek.likely)
    expect(projectBody(lazy, 'train4').leanPerWeek.likely).toBeGreaterThan(projectBody(lazy).leanPerWeek.likely)
    expect(projectBody({ ...base, sessionsPerWeek: 0, weeklyChangeKg: -0.5 }).leanPerWeek.likely).toBeCloseTo(-0.125, 6)
  })
  it('slides smoothly between weeks', () => {
    const p = projectBody(base)
    expect(projectionAt(p, 0).leanKg.likely).toBe(64)
    expect(projectionAt(p, 6.5).leanKg.likely).toBeCloseTo((p.weeks[6]!.leanKg.likely + p.weeks[7]!.leanKg.likely) / 2, 6)
  })
})

describe('lift projection', () => {
  const today = '2026-12-19'
  const up = Array.from({ length: 9 }, (_, i) => ({ date: addDays(today, (i - 8) * 7), weightG: 80_000 + i * 1250 }))
  it('gives a range of weeks from your own rate', () => {
    // 1.25 kg a week, 10 kg to go: 8 weeks, ±25% rate → 6 to 11
    expect(projectLift(up, 100_000, today)).toEqual({ perWeekG: 1250, weeksFast: 6, weeksSlow: 11, sessions: 9 })
  })
  it('says nothing when a lift is flat, falling or new', () => {
    expect(projectLift(up.map((p) => ({ ...p, weightG: 80_000 })), 100_000, today)).toBeNull()
    expect(projectLift(up.slice(-3), 100_000, today)).toBeNull()
  })
  it('picks the next round number', () => {
    expect(nextTarget(105_000, 10_000)).toBe(110_000)
    expect(nextTarget(110_000, 10_000)).toBe(120_000)
  })
})
