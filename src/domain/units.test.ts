import { describe, expect, it } from 'vitest'
import {
  floorG, formatHeight, formatWeight, gramsFromInput, incrementForUnit, inUnit, mmFromHeight, parseDecimal,
  roundDownToLoadable, roundToLoadable, weightShort,
} from './units'

describe('parsing what people type', () => {
  it('accepts a decimal point or comma', () => {
    expect(parseDecimal('2.5')).toBe(2.5)
    expect(parseDecimal('2,5')).toBe(2.5)
    expect(parseDecimal(' 60 ')).toBe(60)
  })
  it('rejects anything that is not a number', () => {
    for (const bad of ['', 'abc', '1.2.3', '-5', '5kg']) expect(parseDecimal(bad)).toBeNull()
  })
  it('converts to whole grams in either unit', () => {
    expect(gramsFromInput('2,5', 'kg')).toBe(2500)
    expect(gramsFromInput('45', 'lb')).toBe(20412)
    expect(gramsFromInput('x', 'lb')).toBeNull()
  })
})

describe('display', () => {
  it('never shows 60 kg as 132.28 lb', () => {
    expect(formatWeight(60000, 'lb')).toBe('132.5 lb')
    expect(formatWeight(60000, 'kg')).toBe('60 kg')
  })
  it('round-trips loadable lb weights exactly', () => {
    expect(formatWeight(gramsFromInput('135', 'lb')!, 'lb')).toBe('135 lb')
  })
  it('shows bodyweight as BW', () => {
    expect(weightShort(0, 'lb')).toBe('BW')
    expect(weightShort(72500, 'kg')).toBe('72.5kg')
  })
})

describe('loadable weights', () => {
  it('rounds to plates you can load', () => {
    expect(formatWeight(roundToLoadable(60000, 'lb', 'barbell'), 'lb')).toBe('130 lb') // 132.3 lb → 130
    expect(roundToLoadable(61300, 'kg', 'barbell')).toBe(62500)
    expect(roundToLoadable(61200, 'kg', 'barbell')).toBe(60000)
  })
  it('the barbell floor is 45 lb in lb mode and 20 kg in kg mode', () => {
    expect(formatWeight(floorG('lb', 'barbell'), 'lb')).toBe('45 lb')
    expect(floorG('kg', 'barbell')).toBe(20000)
    expect(floorG('lb', 'dumbbell')).toBe(0)
  })
  it('turns kg increments into sensible lb ones', () => {
    expect(formatWeight(incrementForUnit(2500, 'lb', 'barbell'), 'lb')).toBe('5 lb')
    expect(formatWeight(incrementForUnit(5000, 'lb', 'barbell'), 'lb')).toBe('10 lb')
    expect(incrementForUnit(0, 'lb', 'barbell')).toBe(0)
  })
  it('rounds down for deloads', () => {
    expect(inUnit(roundDownToLoadable(gramsFromInput('121.5', 'lb')!, 'lb', 'barbell'), 'lb')).toBeCloseTo(120)
  })
})

describe('height', () => {
  it('shows cm or feet and inches', () => {
    expect(formatHeight(1780, 'cm')).toBe('178 cm')
    expect(formatHeight(mmFromHeight('ftin', 5, 10), 'ftin')).toBe('5′ 10″')
  })
})
