import { describe, expect, it } from 'vitest'
import { quotaLabel } from './aiQuota'
import { fitWithin } from './imageSize'

describe('AI allowance label', () => {
  it('reads like a sentence', () => {
    expect(quotaLabel('meal_image', 7, 'day')).toBe('7 photo logs left today')
    expect(quotaLabel('meal_image', 1, 'day')).toBe('1 photo log left today')
    expect(quotaLabel('import', 0, 'month')).toBe('No AI imports left this month')
  })
})

describe('photo resizing', () => {
  it('shrinks the long edge to 1568 px and keeps the shape', () => {
    expect(fitWithin(4032, 3024, 1568)).toEqual({ width: 1568, height: 1176 })
    expect(fitWithin(3024, 4032, 1568)).toEqual({ width: 1176, height: 1568 })
  })
  it('never enlarges a small image', () => {
    expect(fitWithin(800, 600, 1568)).toEqual({ width: 800, height: 600 })
  })
})
