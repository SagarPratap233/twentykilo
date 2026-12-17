import { describe, expect, it } from 'vitest'
import { blockers, labelPer100, newDraftItem, resolveItem } from './mealDraft'
import type { Food, Measure } from './nutrition'

const food = (id: number, name: string, kcal: number, proteinG: number): Food => ({ id, name, synonyms: [], source: 'Test DB', kcal, proteinG, carbsG: 10, fatG: 5, fibreG: 1 })
const roti = food(1, 'Roti / chapati', 300, 9)
const dal = food(2, 'Dal tadka', 130, 6.5)
const paneerBhurji = food(3, 'Paneer bhurji', 250, 14)
const measures: Measure[] = [
  { foodId: 1, unit: 'roti', grams: 40, mine: false },
  { foodId: null, unit: 'katori', grams: 150, mine: false },
]

describe('a meal before saving', () => {
  it('"2 rotis, 1 katori dal, 150 g paneer bhurji" adds up from the database', () => {
    const items = [
      newDraftItem('roti', 2, 'roti', { food: roti, confidence: 0.95 }),
      newDraftItem('dal', 1, 'katori', { food: dal, confidence: 0.9 }),
      newDraftItem('paneer bhurji', 150, 'g', { food: paneerBhurji, confidence: 0.9 }),
    ]
    const r = items.map((d) => resolveItem(d, measures))
    expect(r.map((x) => ('item' in x ? x.item.grams : 0))).toEqual([80, 150, 150])
    expect(r.map((x) => ('item' in x ? x.item.nutrients.proteinG : 0))).toEqual([7.2, 9.8, 21])
    expect('why' in r[0]! && r[0].why).toBe('2 × roti = 40 g')
  })

  it('never invents a food: an unmatched item blocks saving until the user picks', () => {
    const items = [newDraftItem('mystery curry', 1, 'bowl', { confidence: 0.5 })]
    expect(blockers(items, measures)[0]).toMatch(/Pick the matching food/)
  })

  it('protein-heavy AI items need their grams confirmed', () => {
    const d = newDraftItem('paneer bhurji', 1, 'katori', { food: paneerBhurji, confidence: 0.8 })
    expect(blockers([d], measures)[0]).toMatch(/confirm the grams/)
    expect(blockers([{ ...d, gramsConfirmed: true }], measures)).toEqual([])
    // Logged by hand from search: the user chose the amount, so no extra check
    expect(blockers([{ ...d, confidence: null }], measures)).toEqual([])
  })

  it('printed label values beat the database', () => {
    const per100 = labelPer100({
      serving_size_g: 30,
      per_serving: { kcal: 120, protein_g: 24, carbs_g: 3, fat_g: 1.5, fibre_g: null },
      per_100g: { kcal: null, protein_g: null, carbs_g: null, fat_g: null, fibre_g: null },
    })!
    expect(per100.proteinG).toBe(80)
    const d = newDraftItem('whey', 1, 'scoop', { food: food(9, 'Whey', 400, 78), label: { name: 'Brand whey', per100 }, gramsOverride: 30 })
    const r = resolveItem(d, measures)
    expect('item' in r && r.item.nutrients.proteinG).toBe(24)
    expect('item' in r && r.item.source).toBe('Nutrition label')
  })
})

describe('explaining grams', () => {
  it('says "150 g", not "150 × 150 g", for an amount in grams', () => {
    const r = resolveItem(newDraftItem('paneer', 150, 'g', { food: food(3, 'Paneer', 265, 18.3) }), [])
    expect('why' in r && r.why).toBe('150 g')
  })
})

describe('foods not in the database', () => {
  const estimate = { grams: 300, nutrients: { kcal: 220, proteinG: 25, carbsG: 15, fatG: 6, fibreG: 0 } }
  it('uses the AI estimate, labelled, and needs the user to check it', () => {
    const d = newDraftItem('banana protein shake', 1, 'glass', { confidence: 0.7, estimate })
    const r = resolveItem(d, [])
    expect('item' in r && r.item.source).toBe('AI estimate')
    expect('item' in r && r.item.nutrients.proteinG).toBe(25)
    expect(blockers([d], [])[0]).toMatch(/check the AI estimate/)
    expect(blockers([{ ...d, gramsConfirmed: true }], [])).toEqual([])
  })
  it('scales the estimate when the amount changes', () => {
    const r = resolveItem(newDraftItem('shake', 1, 'glass', { estimate, gramsOverride: 450 }), [])
    expect('item' in r && r.item.nutrients.proteinG).toBe(37.5)
  })
  it('prefers the database when it has the food', () => {
    const r = resolveItem(newDraftItem('roti', 2, 'roti', { food: roti, estimate }), measures)
    expect('item' in r && r.item.source).toBe('Test DB')
  })
  it("the user's own numbers always win", () => {
    const own = { kcal: 300, proteinG: 30, carbsG: 20, fatG: 8, fibreG: 0 }
    const d = newDraftItem('shake', 1, 'glass', { food: roti, estimate, nutrientsOverride: own })
    const r = resolveItem(d, measures)
    expect('item' in r && r.item.nutrients).toEqual(own)
    expect('item' in r && r.item.source).toBe('Entered by you')
    expect(blockers([d], measures)).toEqual([])
  })
})
