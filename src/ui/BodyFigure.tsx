import type { BodyShape } from '../domain/bodyShape'

type Pt = [number, number]

// A smooth line through the points (Catmull-Rom turned into Bézier curves)
function smooth(pts: Pt[]): string {
  let d = `M${pts[0]![0].toFixed(1)},${pts[0]![1].toFixed(1)}`
  for (let i = 0; i < pts.length - 1; i++) {
    const [p0, p1, p2, p3] = [pts[Math.max(0, i - 1)]!, pts[i]!, pts[i + 1]!, pts[Math.min(pts.length - 1, i + 2)]!]
    const c = (a: number, b: number, e: number) => a + (b - e) / 6
    d += ` C${c(p1[0], p2[0], p0[0]).toFixed(1)},${c(p1[1], p2[1], p0[1]).toFixed(1)} ${c(p2[0], p1[0], p3[0]).toFixed(1)},${c(p2[1], p1[1], p3[1]).toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`
  }
  return d
}

// Heights of the key points, as a share of full height from the top of the head
const Y = { chin: 0.1, neck: 0.145, shoulder: 0.19, chest: 0.27, waist: 0.385, hips: 0.49, crotch: 0.525, thigh: 0.57, knee: 0.725, calf: 0.79, ankle: 0.945, sole: 1, elbow: 0.36, wrist: 0.49 }

function frontPaths({ heightCm: h, front: w }: BodyShape): string[] {
  const y = (k: keyof typeof Y) => Y[k] * h
  const hip = w.hips / 2
  const thighIn = Math.max(0.6, hip - w.thigh)
  const mid = (hip + thighIn) / 2 - 1 // centre line of the leg below the thigh
  const knee = w.calf * 0.95
  const ankle = w.calf * 0.6
  const right: Pt[] = [
    [w.neck / 2, y('chin')], [w.neck / 2, y('neck')], [w.shoulders * 0.42, y('shoulder') - h * 0.012], [w.chest / 2, y('chest')], [w.waist / 2, y('waist')],
    [hip, y('hips')], [hip * 0.985, y('thigh')], [mid + knee / 2, y('knee')], [mid + w.calf / 2, y('calf')], [mid + ankle / 2, y('ankle')], [mid + ankle * 0.9, y('sole')],
    [mid - ankle * 0.5, y('sole')], [mid - ankle / 2, y('ankle')], [mid - w.calf / 2, y('calf')], [mid - knee / 2, y('knee')], [thighIn, y('thigh')], [0.2, y('crotch')],
  ]
  const left = [...right].reverse().map(([a, b]): Pt => [-a, b])
  const arm = (side: 1 | -1) => {
    const top = w.shoulders / 2
    const [ua, fa] = [w.upperArm, w.forearm]
    const elbow = Math.max(top - ua * 0.2, w.waist / 2 + ua * 0.9)
    const wrist = Math.max(elbow + 2, hip + fa * 0.7)
    const pts: Pt[] = [
      [w.shoulders * 0.4, y('shoulder') - h * 0.01], [top, y('shoulder') + h * 0.02], [(top + elbow) / 2 + ua / 2, (y('shoulder') + y('elbow')) / 2 + h * 0.01], [elbow + fa / 2, y('elbow')],
      [wrist + fa * 0.34, y('wrist')], [wrist + fa * 0.3, y('wrist') + h * 0.05], [wrist - fa * 0.2, y('wrist') + h * 0.05], [wrist - fa * 0.34, y('wrist')],
      [elbow - fa / 2, y('elbow')], [(top + elbow) / 2 - ua / 2, (y('shoulder') + y('elbow')) / 2 + h * 0.015], [w.shoulders * 0.36, y('shoulder') + h * 0.04],
    ]
    return `${smooth(pts.map(([a, b]): Pt => [a * side, b]))} Z`
  }
  return [`${smooth([...right, ...left])} Z`, arm(1), arm(-1)]
}

function sidePaths({ heightCm: h, side: d }: BodyShape): string[] {
  const y = (k: keyof typeof Y) => Y[k] * h
  // x to the right is forward: the chest and belly sit forward of the spine, the hips behind it
  const pts: Pt[] = [
    [d.neck * 0.5, y('chin')], [d.neck * 0.5, y('neck')], [d.chest * 0.42, y('shoulder') + h * 0.01], [d.chest * 0.58, y('chest')], [d.waist * 0.56, y('waist')], [d.hips * 0.46, y('hips')],
    [d.thigh * 0.5, y('thigh')], [d.calf * 0.5, y('knee')], [d.calf * 0.4, y('calf')], [d.calf * 0.3, y('ankle')], [d.calf * 1.15, y('sole')],
    [-d.calf * 0.4, y('sole')], [-d.calf * 0.32, y('ankle')], [-d.calf * 0.6, y('calf')], [-d.calf * 0.45, y('knee')], [-d.thigh * 0.5, y('thigh')],
    [-d.hips * 0.54, y('hips')], [-d.waist * 0.44, y('waist')], [-d.chest * 0.44, y('chest')], [-d.chest * 0.38, y('shoulder')], [-d.neck * 0.5, y('neck')], [-d.neck * 0.5, y('chin')],
  ]
  return [`${smooth(pts)} Z`]
}

// Today filled in grey; the projected body as a yellow outline on top
export function BodyFigure({ today, later, view }: { today: BodyShape; later: BodyShape | null; view: 'front' | 'side' }) {
  const h = today.heightCm
  const paths = view === 'front' ? frontPaths : sidePaths
  const half = view === 'front' ? h * 0.27 : h * 0.17
  const headX = view === 'front' ? h * 0.044 : h * 0.054
  return (
    <svg className="figure" viewBox={`${-half} ${-h * 0.01} ${half * 2} ${h * 1.03}`} role="img" aria-label={`Body outline, ${view}`}>
      <g className="figure-now">
        {paths(today).map((d, i) => <path key={i} d={d} />)}
      </g>
      {later && <g className="figure-later">{paths(later).map((d, i) => <path key={i} d={d} />)}</g>}
      <g className="figure-now"><ellipse cx={0} cy={h * 0.066} rx={headX} ry={h * 0.066} /></g>
    </svg>
  )
}
