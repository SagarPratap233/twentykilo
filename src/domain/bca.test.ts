import { describe, expect, it } from 'vitest'
import { completeReport, currentReport, emptyReport, leanMassG, leanMismatch, reportProblems, reportsFromTable, reportStatus, type BodyReport } from './bca'
import { cleanTable } from './importMapping'

const today = '2026-12-19'
const good = { ...emptyReport('2026-12-01'), weightG: 80_000, fatMassG: 16_000, bodyFatPct: 20, smmG: 36_000 }

describe('checking a report', () => {
  it('accepts numbers that agree', () => expect(reportProblems(good, today)).toEqual([]))
  it('works out the missing one of weight, fat mass and body fat %', () => {
    expect(completeReport({ ...good, bodyFatPct: null }).bodyFatPct).toBe(20)
    expect(completeReport({ ...good, fatMassG: null }).fatMassG).toBe(16_000)
  })
  it('refuses impossible numbers before saving', () => {
    expect(reportProblems({ ...good, bodyFatPct: 35 }, today)[0]!.message).toMatch(/20\.0%/)
    expect(reportProblems({ ...good, weightG: 800_000, fatMassG: null }, today).some((p) => p.blocking)).toBe(true)
    expect(reportProblems({ ...good, smmG: 70_000 }, today)[0]!.message).toMatch(/Muscle mass/)
    expect(reportProblems({ ...good, date: '2027-01-01' }, today)[0]!.message).toMatch(/future/)
    expect(reportProblems(emptyReport(today), today)[0]!.blocking).toBe(true)
    expect(leanMismatch(80_000, 16_000, 64_500)).toBeNull()
    expect(leanMismatch(80_000, 16_000, 60_000)).toMatch(/4\.0 kg/)
  })
  it('works out lean mass, using the trend weight for a bare body-fat reading', () => {
    expect(leanMassG(good as BodyReport)).toBe(64_000)
    expect(leanMassG({ weightG: null, fatMassG: null, bodyFatPct: 20 }, 70_000)).toBe(56_000)
    expect(leanMassG({ weightG: null, fatMassG: null, bodyFatPct: 20 })).toBeNull()
  })
})

describe('what a report means', () => {
  it('depends on sex and age', () => {
    expect(reportStatus({ bodyFatPct: 24, visceralLevel: 5 }, 'male', 30).goal).toBe('cut')
    expect(reportStatus({ bodyFatPct: 24, visceralLevel: 5 }, 'female', 30).goal).toBe('lean_bulk')
    expect(reportStatus({ bodyFatPct: 21, visceralLevel: 5 }, 'male', 45).fat).toBe('healthy')
  })
  it('never suggests a cut to someone already lean, and flags values for a doctor', () => {
    const low = reportStatus({ bodyFatPct: 6, visceralLevel: 3 }, 'male', 30)
    expect(low.goal).toBe('lean_bulk')
    expect(low.doctor).toMatch(/doctor/)
    expect(reportStatus({ bodyFatPct: 18, visceralLevel: 12 }, 'male', 30).doctor).toMatch(/visceral/)
    expect(reportStatus({ bodyFatPct: 18, visceralLevel: 5 }, 'male', 30).doctor).toBeNull()
  })
  it('ignores reports too old to calculate from', () => {
    const r = { ...good, bodyFatPct: 20 } as BodyReport
    expect(currentReport([r], today)).toBe(r)
    expect(currentReport([{ ...r, date: '2026-01-01' }], today)).toBeNull()
  })
})

describe('a scale export with many readings', () => {
  it('finds the columns and keeps the last reading of each day', () => {
    const t = cleanTable(
      ['Time', 'Weight(kg)', 'Body Fat(%)', 'Subcutaneous Fat(%)', 'Visceral Fat', 'Muscle Mass(kg)', 'BMR(kcal)'],
      [
        ['01/12/2026 07:00', '80.0', '20.0', '17', '8', '40', '1750'],
        ['01/12/2026 21:00', '80.4', '20.2', '17', '8', '40', '1755'],
        ['15/12/2026 07:00', '79.0', '19.5', '16', '8', '40', '1745'],
        ['16/12/2026 07:00', '79.0', '--', '16', '8', '40', '1745'],
      ],
    )
    const r = reportsFromTable(t)!
    expect(r.reports.map((x) => [x.date, x.weightG, x.bodyFatPct])).toEqual([['2026-12-01', 80_400, 20.2], ['2026-12-15', 79_000, 19.5]])
    expect(r.reports[0]).toMatchObject({ visceralLevel: 8, bmrKcal: 1755, smmG: 40_000, source: 'file' })
    expect(r.skipped).toBe(1)
  })
  it('reads an InBody app export: dates without separators, device number, arms and legs, level not area', () => {
    const t = cleanTable(
      ['Date', 'Measurement device.', 'Weight(kg)', 'Skeletal Muscle Mass(kg)', 'Soft Lean Mass(kg)', 'Body Fat Mass(kg)', 'Percent Body Fat(%)', 'InBody Score', 'Right Arm Lean Mass(kg)', 'Left Arm Lean Mass(kg)', 'Trunk Lean Mass(kg)', 'Right Leg Lean Mass(kg)', 'Left leg Lean Mass(kg)', 'Right Arm Fat Mass(kg)', 'Visceral Fat Area(cm²)', 'Visceral Fat Level(Level)', 'Total Body Water(L)', 'Leg Lean Mass(kg)'],
      [['20261201093000', '260', '80.0', '36.0', '-', '16.0', '20.0', '75', '3.40', '3.60', '28.0', '9.00', '9.20', '0.8', '-', '7', '46.5', '0']],
    )
    expect(reportsFromTable(t)!.reports).toEqual([expect.objectContaining({
      date: '2026-12-01', device: 'InBody 260', weightG: 80_000, smmG: 36_000, fatMassG: 16_000, bodyFatPct: 20, visceralLevel: 7, tbwG: 46_500, segments: { armKg: 3.5, legKg: 9.1, trunkKg: 28 },
    })])
  })
  it('says when a file is not a body report', () => expect(reportsFromTable(cleanTable(['Date', 'Exercise'], [['2026-01-01', 'Squat']]))).toBeNull())
})
