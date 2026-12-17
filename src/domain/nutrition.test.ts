import { describe, expect, it } from 'vitest'
import { confidentMatch, dayFor, gramsFor, needsGramCheck, nutrientsFor, rankFoods, recipePortion, status, sum, type Measure } from './nutrition'

const roti = { kcal: 300, proteinG: 9, carbsG: 50, fatG: 7, fibreG: 5 }
const dal = { kcal: 116, proteinG: 6.8, carbsG: 15, fatG: 3, fibreG: 3 }

describe('macros', () => {
  it('scales per-100 g values by grams', () => {
    expect(nutrientsFor(roti, 40)).toEqual({ kcal: 120, proteinG: 3.6, carbsG: 20, fatG: 2.8, fibreG: 2 })
  })
  it('adds up a meal', () => {
    expect(sum([nutrientsFor(roti, 80), nutrientsFor(dal, 150)]).proteinG).toBe(17.4)
  })
})

describe('household measures', () => {
  const measures: Measure[] = [
    { foodId: null, unit: 'katori', grams: 150, mine: false },
    { foodId: 7, unit: 'piece', grams: 50, mine: false },
    { foodId: null, unit: 'katori', grams: 180, mine: true },
  ]
  it('uses your own measure before the default', () => {
    expect(gramsFor(1, 'katori', 3, measures)).toEqual({ grams: 180, why: '1 katori = 180 g (yours)' })
    expect(gramsFor(1, 'katori', 3, measures.slice(0, 2))).toEqual({ grams: 150, why: '1 katori = 150 g' })
  })
  it('uses a food-specific measure, and grams as they are', () => {
    expect(gramsFor(2, 'piece', 7, measures)?.grams).toBe(100)
    expect(gramsFor(2, 'piece', 8, measures)).toBeNull()
    expect(gramsFor(150, 'g', null, [])?.grams).toBe(150)
  })
})

describe('recipes', () => {
  // Dal for 4: 200 g raw toor dal (22.3 g protein/100 g) + 20 g ghee + 100 g onion (1.1 g/100 g)
  const ingredients = [
    { food: { kcal: 343, proteinG: 22.3, carbsG: 57.6, fatG: 1.5, fibreG: 15 }, grams: 200 },
    { food: { kcal: 900, proteinG: 0, carbsG: 0, fatG: 100, fibreG: 0 }, grams: 20 },
    { food: { kcal: 40, proteinG: 1.1, carbsG: 9.3, fatG: 0.1, fibreG: 1.7 }, grams: 100 },
  ]
  it('gives the right protein per serving (check by hand: (44.6 + 0 + 1.1) ÷ 4 = 11.4 g)', () => {
    expect(recipePortion(ingredients, { servings: 4, cookedWeightG: null }, { servings: 1 })?.proteinG).toBe(11.4)
  })
  it('logs by cooked grams when the pot was weighed', () => {
    expect(recipePortion(ingredients, { servings: null, cookedWeightG: 1200 }, { grams: 300 })?.proteinG).toBe(11.4)
    expect(recipePortion(ingredients, { servings: null, cookedWeightG: null }, { grams: 300 })).toBeNull()
  })
})

describe('which day a meal counts for', () => {
  it('a 1 AM snack counts toward the previous day when the day starts at 3 AM', () => {
    expect(dayFor(new Date(2026, 11, 17, 1, 0), 3)).toBe('2026-12-16')
    expect(dayFor(new Date(2026, 11, 17, 3, 0), 3)).toBe('2026-12-17')
    expect(dayFor(new Date(2026, 11, 17, 1, 0), 0)).toBe('2026-12-17')
  })
})

describe('target status', () => {
  it('is on target within 5%', () => {
    expect(status(1900, 2000)).toBe('on')
    expect(status(1880, 2000)).toBe('under')
    expect(status(2110, 2000)).toBe('over')
  })
})

describe('food search', () => {
  const foods = [
    { name: 'Chapati / roti (wheat)', synonyms: ['roti', 'chapati', 'phulka'] },
    { name: 'Rumali roti', synonyms: [] },
    { name: 'Curd (dahi), whole milk', synonyms: ['dahi', 'curd', 'yogurt'] },
  ]
  it('finds foods by everyday names', () => {
    expect(rankFoods('phulka', foods)[0]?.name).toMatch(/Chapati/)
    expect(rankFoods('dahi', foods)[0]?.name).toMatch(/Curd/)
  })
  it('only auto-picks when one food is clearly right', () => {
    expect(confidentMatch('roti', foods)?.name).toMatch(/Chapati/)
    expect(confidentMatch('paratha', foods)).toBeNull()
  })
  it('asks for grams on protein-heavy foods', () => {
    expect(needsGramCheck('Paneer bhurji')).toBe(true)
    expect(needsGramCheck('Boiled egg')).toBe(true)
    expect(needsGramCheck('Roti')).toBe(false)
  })
})
