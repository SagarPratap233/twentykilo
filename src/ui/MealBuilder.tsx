import { useEffect, useMemo, useState } from 'react'
import {
  loadFavourites, loadFoodsById, loadMeasures, loadRecentFoodIds, loadRecipes, loadSavedMeals, readTextQueue, saveEntry, saveMeal,
  saveMyMeasure, searchFoods, setFavourite, writeTextQueue, type FoodEntry, type Recipe, type SavedMeal,
} from '../data/food'
import { callAi, AiError } from '../data/ai'
import { blockers, labelPer100, needsConfirmation, newDraftItem, resolveItem, type DraftItem } from '../domain/mealDraft'
import { confidentMatch, MEAL_LABELS, MEALS, rankFoods, recipePortion, sum, type EntryItem, type Food, type Meal, type Measure } from '../domain/nutrition'
import { addDays } from '../domain/trend'
import { PhotoPicker } from './PhotoPicker'
import { Icon } from './kit'
import { useApp } from './appContext'
import { useAiQuota } from './useAiQuota'
import { errorMessage } from './errorMessage'

type Panel = 'search' | 'text' | 'photo' | 'label' | null
type AiItems = { items: { name: string; quantity: number; unit: string; preparation: string | null; confidence: number; estimate?: { grams: number; kcal: number; protein_g: number; carbs_g: number; fat_g: number } }[] }
type AiLabel = {
  product_name: string | null
  serving_size_g: number | null
  per_serving: Record<'kcal' | 'protein_g' | 'carbs_g' | 'fat_g' | 'fibre_g', number | null>
  per_100g: Record<'kcal' | 'protein_g' | 'carbs_g' | 'fat_g' | 'fibre_g', number | null>
  readable: boolean
}

type Props = { day: string; dayStart: number; meal: Meal; start?: Panel; repeat?: FoodEntry[]; onClose: () => void }

export function MealBuilder({ day, dayStart, meal: initialMeal, start = 'search', repeat, onClose }: Props) {
  const app = useApp()
  const quota = useAiQuota()
  const [meal, setMeal] = useState<Meal>(initialMeal)
  const [panel, setPanel] = useState<Panel>(repeat ? null : start)
  const [items, setItems] = useState<DraftItem[]>([])
  const [fixed, setFixed] = useState<EntryItem[]>(() => repeat?.flatMap((e) => e.items) ?? []) // repeats, saved meals, recipes
  const [measures, setMeasures] = useState<Measure[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [source, setSource] = useState<FoodEntry['source']>(repeat ? 'repeat' : 'manual')
  const [saveAs, setSaveAs] = useState<string | null>(null)
  const [remember, setRemember] = useState<Record<string, boolean>>({})
  const [describeText, setDescribeText] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    loadMeasures().then((m) => { if (!cancelled) setMeasures(m) }).catch((err: unknown) => { if (!cancelled) setError(errorMessage(err)) })
    return () => { cancelled = true }
  }, [])

  const resolved = useMemo(() => items.map((d) => ({ d, r: resolveItem(d, measures) })), [items, measures])
  const totals = sum([...fixed.map((i) => i.nutrients), ...resolved.flatMap(({ r }) => ('item' in r ? [r.item.nutrients] : []))])
  const blocked = blockers(items, measures)
  const empty = items.length === 0 && fixed.length === 0

  const update = (key: string, patch: Partial<DraftItem>) => setItems((list) => list.map((d) => (d.key === key ? { ...d, ...patch } : d)))
  const removeItem = (key: string) => setItems((list) => list.filter((d) => d.key !== key))

  function addFood(food: Food) {
    // Start from the food's own household unit ("1 roti", "1 piece") when it has one, else 100 g
    const own = measures.find((m) => m.foodId === food.id && m.unit !== 'g')
    setItems((list) => [...list, newDraftItem(food.name, own ? 1 : 100, own ? own.unit : 'g', { food })])
    setPanel(null)
  }

  // AI named the foods; the database supplies the numbers. Unclear matches go to a cheap second call,
  // and anything still unmatched waits for the user to pick: the app never invents a food.
  async function matchItems(ai: AiItems['items']): Promise<DraftItem[]> {
    const drafts = await Promise.all(
      ai.map(async (i) => {
        const candidates = rankFoods(i.name, await searchFoods(i.name, 15)).slice(0, 5)
        return newDraftItem(i.name, i.quantity, i.unit.toLowerCase(), {
          preparation: i.preparation, confidence: i.confidence, candidates, food: confidentMatch(i.name, candidates),
          // An older deployment of ai-parse sends no estimate: then only database matches give numbers
          estimate: i.estimate ? { grams: i.estimate.grams, nutrients: { kcal: Math.round(i.estimate.kcal), proteinG: i.estimate.protein_g, carbsG: i.estimate.carbs_g, fatG: i.estimate.fat_g, fibreG: 0 } } : null,
        })
      }),
    )
    const unclear = drafts.map((d, index) => ({ d, index })).filter(({ d }) => d.food === null && d.candidates.length > 0)
    if (unclear.length > 0) {
      try {
        const { data } = await callAi<{ matches: { index: number; food_id: number | null }[] }>('meal_match', {
          items: unclear.map(({ d }) => ({ name: d.said, preparation: d.preparation, candidates: d.candidates.map((c) => ({ id: c.id, name: c.name })) })),
        })
        for (const m of data.matches) {
          const target = unclear[m.index]
          const pick = target?.d.candidates.find((c) => c.id === m.food_id)
          if (target && pick) drafts[target.index] = { ...target.d, food: pick }
        }
      } catch {
        // Matching help failed: the user picks from the candidates instead
      }
    }
    return drafts
  }

  async function readText(text: string) {
    if (!navigator.onLine) {
      writeTextQueue([...readTextQueue(), { id: crypto.randomUUID(), text, meal, eatenAt: new Date().toISOString() }])
      setError("You're offline. The meal is saved on this phone; it'll be read when you're back online.")
      return
    }
    setBusy('Reading your meal…')
    setError(null)
    try {
      const { data } = await callAi<AiItems>('meal_text', { text })
      if (data.items.length === 0) throw new AiError('TK_AI_EMPTY', "Couldn't find any food in that. Try naming the dishes, or search instead.")
      setItems([...items, ...(await matchItems(data.items))])
      setSource('ai_text')
      setPanel(null)
      writeTextQueue(readTextQueue().filter((q) => q.text !== text))
    } catch (err) {
      setError(err instanceof AiError ? err.message : errorMessage(err))
    } finally {
      setBusy(null)
      quota.refresh()
    }
  }

  async function readPhoto(jpeg: string, kind: 'photo' | 'label') {
    setBusy(kind === 'label' ? 'Reading the label…' : 'Looking at your meal…')
    setError(null)
    try {
      const image = { media_type: 'image/jpeg', data: jpeg }
      if (kind === 'label') {
        const { data } = await callAi<AiLabel>('meal_label', { image, note: null })
        const per100 = data.readable ? labelPer100(data) : null
        if (!per100) throw new AiError('TK_AI_UNREADABLE', "Couldn't read calories and protein on that label. Try a sharper photo, or search instead.")
        const name = data.product_name ?? 'Packaged food'
        setItems([...items, newDraftItem(name, data.serving_size_g ?? 100, 'g', { label: { name, per100 }, gramsOverride: data.serving_size_g ?? 100 })])
        setSource('label')
      } else {
        const { data } = await callAi<AiItems>('meal_image', { image, note: null })
        if (data.items.length === 0) throw new AiError('TK_AI_EMPTY', "Couldn't see any food in that photo. Try again, or search instead.")
        setItems([...items, ...(await matchItems(data.items))])
        setSource('ai_photo')
      }
      setPanel(null)
    } catch (err) {
      setError(err instanceof AiError ? err.message : errorMessage(err))
    } finally {
      setBusy(null)
      quota.refresh()
    }
  }

  async function save() {
    if (blocked.length > 0 || empty) return
    setBusy('Saving…')
    setError(null)
    try {
      const drafts = resolved.flatMap(({ r }) => ('item' in r ? [r.item] : []))
      const all = [...fixed, ...drafts]
      // Logging a past day: count it at midday that day, so it lands on the right day
      const now = new Date()
      const eatenAt = day === dayForNow(dayStart) ? now : new Date(`${day}T12:00:00`)
      await saveEntry({ id: crypto.randomUUID(), eatenAt: eatenAt.toISOString(), day, meal, items: all, totals: sum(all.map((i) => i.nutrients)), source })
      // Corrections teach the app your portions: "my katori = 180 g"
      for (const { d } of resolved) {
        if (d.gramsOverride !== null && d.unit !== 'g' && d.quantity > 0 && remember[d.key] !== false && !d.label) {
          await saveMyMeasure(app.userId, d.unit, Math.round(d.gramsOverride / d.quantity), d.food?.id ?? null).catch(() => undefined)
        }
      }
      if (saveAs?.trim()) await saveMeal(app.userId, saveAs.trim(), all).catch(() => undefined)
      onClose()
    } catch (err) {
      setError(errorMessage(err))
      setBusy(null)
    }
  }

  return (
    <div className="session">
      <header className="sticky-head">
        <button className="icon-btn" onClick={onClose} aria-label="Cancel"><Icon name="back" /></button>
        <select className="pill-select grow" value={meal} aria-label="Meal" onChange={(e) => setMeal(e.target.value as Meal)}>
          {MEALS.map((m) => <option key={m} value={m}>{MEAL_LABELS[m]}</option>)}
        </select>
        <button className="primary small pill-btn" disabled={blocked.length > 0 || empty || busy !== null} onClick={() => void save()}>Save meal</button>
      </header>

      {!empty && (
        <p className="muted center meal-total">
          {totals.kcal} kcal · {totals.proteinG} g protein · {totals.carbsG} g carbs · {totals.fatG} g fat
        </p>
      )}
      {busy && <p className="notice" role="status">{busy}</p>}
      {error && <p className="error" role="alert">{error}</p>}

      {fixed.map((item, i) => (
        <section className="card review-card" key={`fixed-${i}`}>
          <div className="card-head">
            <h2>{item.name}</h2>
            <button className="link danger-text small-link" onClick={() => setFixed(fixed.filter((_, j) => j !== i))}>Remove</button>
          </div>
          <p className="muted">{item.unit === 'g' ? `${item.grams} g` : `${item.quantity} ${item.unit}${item.grams > 0 ? ` · ${item.grams} g` : ''}`} · {item.source}</p>
          <Macros n={item.nutrients} />
        </section>
      ))}

      {resolved.map(({ d, r }) => (
        <ReviewCard
          key={d.key}
          d={d}
          resolved={r}
          measures={measures}
          remember={remember[d.key] !== false}
          onRemember={(v) => setRemember({ ...remember, [d.key]: v })}
          onChange={(patch) => update(d.key, patch)}
          onRemove={() => removeItem(d.key)}
        />
      ))}

      {blocked.length > 0 && !empty && <p className="muted small-note">To save: {blocked.join(' · ')}</p>}

      {panel === null && (
        <div className="grid2">
          {quota.enabled && <button className="ghost" onClick={() => { setDescribeText(null); setPanel('text') }}>+ Describe</button>}
          <button className="ghost" onClick={() => setPanel('search')}>+ Search food</button>
          {quota.enabled && <button className="ghost" onClick={() => setPanel('photo')}>+ Photo</button>}
          {quota.enabled && <button className="ghost" onClick={() => setPanel('label')}>+ Label</button>}
        </div>
      )}

      {panel === 'search' && (
        <SearchPanel
          ai={quota.enabled}
          onPick={addFood}
          onSaved={(m) => { setFixed([...fixed, ...m.items]); setSource('repeat'); setPanel(null) }}
          onRecipe={(item) => { setFixed([...fixed, item]); setSource('recipe'); setPanel(null) }}
          onDescribe={(q) => { setDescribeText(q); setPanel('text') }}
          onOwnNumbers={(q) => {
            setItems([...items, newDraftItem(q, 1, 'serving', { nutrientsOverride: { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0, fibreG: 0 } })])
            setPanel(null)
          }}
          onClose={() => setPanel(null)}
        />
      )}
      {panel === 'text' && <TextPanel key={describeText ?? ''} initial={describeText} busy={busy !== null} label={quota.label('meal_text')} onRead={(t) => void readText(t)} onClose={() => setPanel(null)} />}
      {panel === 'photo' && (
        <>
          <PhotoPicker label="Photo of your meal" hint="A plate from above, or a Swiggy/Zomato order screenshot." busy={busy !== null} onSend={(j) => void readPhoto(j, 'photo')} onCancel={() => setPanel(null)} />
          {quota.label('meal_image') && <p className="muted small-note">{quota.label('meal_image')}</p>}
        </>
      )}
      {panel === 'label' && (
        <PhotoPicker label="Nutrition label" hint="The nutrition table on the pack, straight on and in focus." busy={busy !== null} onSend={(j) => void readPhoto(j, 'label')} onCancel={() => setPanel(null)} />
      )}

      {!empty && (
        <label className="check save-as">
          <input type="checkbox" checked={saveAs !== null} onChange={(e) => setSaveAs(e.target.checked ? MEAL_LABELS[meal] : null)} />
          Save as a meal I eat often
        </label>
      )}
      {saveAs !== null && <input type="text" aria-label="Saved meal name" value={saveAs} maxLength={60} onChange={(e) => setSaveAs(e.target.value)} />}
    </div>
  )
}

function dayForNow(dayStart: number): string {
  const shifted = new Date(Date.now() - dayStart * 3_600_000)
  return `${shifted.getFullYear()}-${String(shifted.getMonth() + 1).padStart(2, '0')}-${String(shifted.getDate()).padStart(2, '0')}`
}

function Macros({ n }: { n: EntryItem['nutrients'] }) {
  return (
    <div className="macro-grid small">
      <div><span className="stat">{n.kcal}</span><span className="row-hint">kcal</span></div>
      <div><span className="stat">{n.proteinG}<small>g</small></span><span className="row-hint">Protein</span></div>
      <div><span className="stat">{n.carbsG}<small>g</small></span><span className="row-hint">Carbs</span></div>
      <div><span className="stat">{n.fatG}<small>g</small></span><span className="row-hint">Fat</span></div>
    </div>
  )
}

const BASE_UNITS = ['g', 'katori', 'bowl', 'piece', 'roti', 'ladle', 'glass', 'cup', 'tbsp', 'tsp', 'scoop', 'slice', 'plate', 'serving']

// One food: where its numbers come from, how many grams and why, the four numbers; everything editable before saving
function ReviewCard({ d, resolved, measures, remember, onRemember, onChange, onRemove }: {
  d: DraftItem
  resolved: ReturnType<typeof resolveItem>
  measures: Measure[]
  remember: boolean
  onRemember: (v: boolean) => void
  onChange: (patch: Partial<DraftItem>) => void
  onRemove: () => void
}) {
  // Open the database search only when there's nothing to show yet
  const [picking, setPicking] = useState(d.food === null && !d.label && !d.estimate && !d.nutrientsOverride)
  const [editing, setEditing] = useState(d.nutrientsOverride !== null && d.nutrientsOverride.kcal === 0)
  const [gramsText, setGramsText] = useState('')
  const units = [...new Set([...BASE_UNITS, d.unit, ...measures.filter((m) => m.foodId === d.food?.id).map((m) => m.unit)])]
  const confirm = needsConfirmation(d)
  const ok = 'item' in resolved ? resolved : null
  const fromEstimate = ok?.item.source === 'AI estimate'
  const origin = d.nutrientsOverride ? 'Your numbers' : d.label ? 'From the printed label' : d.food ? d.food.source : d.estimate ? 'AI estimate, not in the food database' : 'Not matched yet'

  function startEditing() {
    // Start from the numbers shown now, so a small correction is a small edit
    if (!d.nutrientsOverride && ok) onChange({ nutrientsOverride: { ...ok.item.nutrients } })
    setEditing(true)
  }
  const setNumber = (key: 'kcal' | 'proteinG' | 'carbsG' | 'fatG', text: string) => {
    const v = Number(text.replace(',', '.'))
    const current = d.nutrientsOverride ?? { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0, fibreG: 0 }
    onChange({ nutrientsOverride: { ...current, [key]: text.trim() === '' || !Number.isFinite(v) || v < 0 ? 0 : key === 'kcal' ? Math.round(v) : v } })
  }

  return (
    <section className={confirm ? 'card review-card attention' : 'card review-card'}>
      <div className="card-head">
        <div className="grow">
          <h2>{d.label?.name ?? d.food?.name ?? d.said}</h2>
          <p className="row-hint">
            {origin}
            {d.confidence !== null && !d.nutrientsOverride && ` · AI ${Math.round(d.confidence * 100)}% sure`}
            {d.food && d.food.name.toLowerCase() !== d.said.toLowerCase() && !d.label && ` · you said “${d.said}”`}
          </p>
        </div>
        <button className="link danger-text small-link" onClick={onRemove}>Remove</button>
      </div>

      {!d.label && picking && (
        <FoodPicker initial={d.said} candidates={d.candidates} onPick={(food) => { onChange({ food, nutrientsOverride: null }); setPicking(false); setEditing(false) }} />
      )}
      {!d.label && !picking && !d.nutrientsOverride && (
        <button className="link small-link" onClick={() => setPicking(true)}>{d.food ? 'Change food' : 'Find it in the food database'}</button>
      )}

      <div className="grid2">
        <label className="field">
          Amount
          <input type="text" inputMode="decimal" value={d.gramsOverride !== null ? '' : String(d.quantity)} placeholder={d.gramsOverride !== null ? '—' : ''}
            onChange={(e) => { const v = Number(e.target.value.replace(',', '.')); if (Number.isFinite(v) && v >= 0) onChange({ quantity: v, gramsOverride: null }) }} />
        </label>
        <label className="field">
          Unit
          <select value={d.unit} onChange={(e) => onChange({ unit: e.target.value, gramsOverride: null })}>
            {units.map((u) => <option key={u} value={u}>{u}</option>)}
          </select>
        </label>
      </div>

      {ok ? <p className="muted">{ok.grams > 0 && !ok.why.includes(`${ok.grams} g`) ? `${ok.grams} g · ` : ''}{ok.why}</p> : <p className="error">{'problem' in resolved ? resolved.problem : ''}</p>}

      <input type="text" inputMode="decimal" aria-label="Exact grams" placeholder="Exact grams (optional)" value={gramsText}
        onChange={(e) => { setGramsText(e.target.value); const v = Number(e.target.value.replace(',', '.')); onChange({ gramsOverride: e.target.value.trim() && Number.isFinite(v) && v > 0 ? v : null }) }} />

      {editing ? (
        <div className="macro-edit">
          {([['kcal', 'kcal'], ['proteinG', 'Protein g'], ['carbsG', 'Carbs g'], ['fatG', 'Fat g']] as const).map(([key, label]) => (
            <label className="field" key={key}>
              {label}
              <input type="text" inputMode="decimal" defaultValue={String(d.nutrientsOverride?.[key] ?? '')} onChange={(e) => setNumber(key, e.target.value)} />
            </label>
          ))}
        </div>
      ) : (
        ok && <Macros n={ok.item.nutrients} />
      )}

      {fromEstimate && confirm && <p className="warn small">This is AI's estimate. Check it, or correct the numbers.</p>}
      {!fromEstimate && confirm && <p className="warn small">Protein-rich food: check the amount, it moves your protein total a lot.</p>}

      <div className="row">
        {confirm && ok && (
          <button className="primary small" onClick={() => onChange({ gramsConfirmed: true })}>
            {fromEstimate ? 'Looks right' : `Confirm ${ok.grams} g`}
          </button>
        )}
        {editing ? (
          <button className="link small-link" onClick={() => { onChange({ nutrientsOverride: null }); setEditing(false) }}>Undo my numbers</button>
        ) : (
          ok && <button className="link small-link" onClick={startEditing}>Edit numbers</button>
        )}
      </div>

      {d.gramsOverride !== null && d.unit !== 'g' && !d.label && !d.nutrientsOverride && d.food && (
        <label className="check small">
          <input type="checkbox" checked={remember} onChange={(e) => onRemember(e.target.checked)} />
          Remember: my {d.unit} = {Math.round(d.gramsOverride / (d.quantity || 1))} g
        </label>
      )}
    </section>
  )
}

// Choose the matching food: the AI's candidates first, or search the database
function FoodPicker({ initial, candidates, onPick }: { initial: string; candidates: Food[]; onPick: (f: Food) => void }) {
  const [q, setQ] = useState(initial)
  const [results, setResults] = useState<Food[]>(candidates)
  useEffect(() => {
    if (q.trim().length < 2 || q === initial) return
    let cancelled = false
    const t = setTimeout(() => { void searchFoods(q).then((r) => { if (!cancelled) setResults(rankFoods(q, r)) }).catch(() => undefined) }, 250)
    return () => { cancelled = true; clearTimeout(t) }
  }, [q, initial])
  return (
    <div className="picker">
      <input type="search" aria-label="Search for the food" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="picker-list">
        {results.length === 0 && <p className="muted">No match in the food database. Try another name.</p>}
        {results.slice(0, 8).map((f) => (
          <button key={f.id} className="picker-item" onClick={() => onPick(f)}>
            <span className="row-title">{f.name}</span>
            <span className="row-hint">{f.kcal} kcal · {f.proteinG} g protein per 100 g · {f.source}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

function SearchPanel({ ai, onPick, onSaved, onRecipe, onDescribe, onOwnNumbers, onClose }: {
  ai: boolean
  onPick: (f: Food) => void
  onSaved: (m: SavedMeal) => void
  onRecipe: (i: EntryItem) => void
  onDescribe: (query: string) => void
  onOwnNumbers: (query: string) => void
  onClose: () => void
}) {
  const app = useApp()
  const [q, setQ] = useState('')
  const [results, setResults] = useState<Food[]>([])
  const [quick, setQuick] = useState<{ favourites: Food[]; recent: Food[]; meals: SavedMeal[]; recipes: Recipe[] } | null>(null)
  const [favIds, setFavIds] = useState<number[]>([])
  const [recipe, setRecipe] = useState<Recipe | null>(null)

  useEffect(() => {
    let cancelled = false
    Promise.all([loadFavourites(), loadRecentFoodIds(addDays(new Date().toISOString().slice(0, 10), -14)), loadSavedMeals(), loadRecipes()])
      .then(async ([fav, recent, meals, recipes]) => {
        const foods = await loadFoodsById([...new Set([...fav, ...recent])])
        if (cancelled) return
        const byId = (id: number) => foods.find((f) => f.id === id)
        setFavIds(fav)
        setQuick({
          favourites: fav.map(byId).filter((f): f is Food => !!f),
          recent: recent.filter((id) => !fav.includes(id)).map(byId).filter((f): f is Food => !!f),
          meals,
          recipes,
        })
      })
      .catch(() => { if (!cancelled) setQuick({ favourites: [], recent: [], meals: [], recipes: [] }) })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    if (q.trim().length < 2) return
    let cancelled = false
    const t = setTimeout(() => { void searchFoods(q).then((r) => { if (!cancelled) setResults(rankFoods(q, r)) }).catch(() => undefined) }, 250)
    return () => { cancelled = true; clearTimeout(t) }
  }, [q])

  async function toggleFav(f: Food) {
    const on = !favIds.includes(f.id)
    setFavIds(on ? [...favIds, f.id] : favIds.filter((x) => x !== f.id))
    await setFavourite(app.userId, f.id, on).catch(() => undefined)
  }

  const row = (f: Food) => (
    <li className="list-row" key={f.id}>
      <button className="row-button" onClick={() => onPick(f)}>
        <span className="grow">
          <span className="row-title">{f.name}</span>
          <span className="row-hint">{f.kcal} kcal · {f.proteinG} g protein per 100 g</span>
        </span>
      </button>
      <button className={favIds.includes(f.id) ? 'star on' : 'star'} aria-label={favIds.includes(f.id) ? 'Remove favourite' : 'Add favourite'} onClick={() => void toggleFav(f)}>★</button>
    </li>
  )

  if (recipe) return <RecipePortion recipe={recipe} onAdd={(i) => { onRecipe(i); setRecipe(null) }} onCancel={() => setRecipe(null)} />

  return (
    <section className="card">
      <label className="search">
        <Icon name="search" className="icon-sm" />
        <input type="search" autoFocus placeholder="Search: roti, dal, paneer…" aria-label="Search foods" value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      {q.trim().length >= 2 ? (
        <>
          <ul className="list">{results.length === 0 ? <li className="list-row muted">“{q.trim()}” isn't in the food database yet.</li> : results.slice(0, 15).map(row)}</ul>
          <div className="grid2">
            {ai && <button className="ghost small" onClick={() => onDescribe(q.trim())}>Describe it with AI</button>}
            <button className="ghost small" onClick={() => onOwnNumbers(q.trim())}>Enter numbers myself</button>
          </div>
        </>
      ) : quick && (
        <>
          {quick.meals.length > 0 && <h3 className="section-title flat">Saved meals</h3>}
          <ul className="list">
            {quick.meals.map((m) => (
              <li className="list-row" key={m.id}>
                <button className="row-button" onClick={() => onSaved(m)}>
                  <span className="grow"><span className="row-title">{m.name}</span><span className="row-hint">{m.items.map((i) => i.name).join(', ')}</span></span>
                </button>
              </li>
            ))}
          </ul>
          {quick.recipes.length > 0 && <h3 className="section-title flat">Recipes</h3>}
          <ul className="list">
            {quick.recipes.map((r) => (
              <li className="list-row" key={r.id}>
                <button className="row-button" onClick={() => setRecipe(r)}><span className="row-title grow">{r.name}</span></button>
              </li>
            ))}
          </ul>
          {quick.favourites.length > 0 && <h3 className="section-title flat">Favourites</h3>}
          <ul className="list">{quick.favourites.map(row)}</ul>
          {quick.recent.length > 0 && <h3 className="section-title flat">Recent</h3>}
          <ul className="list">{quick.recent.map(row)}</ul>
        </>
      )}
      <button className="link" onClick={onClose}>Close</button>
    </section>
  )
}

function RecipePortion({ recipe, onAdd, onCancel }: { recipe: Recipe; onAdd: (i: EntryItem) => void; onCancel: () => void }) {
  const [by, setBy] = useState<'servings' | 'grams'>(recipe.servings ? 'servings' : 'grams')
  const [amount, setAmount] = useState(by === 'servings' ? 1 : 250)
  const n = recipePortion(recipe.items.map((i) => ({ food: i.food, grams: i.grams })), recipe, by === 'servings' ? { servings: amount } : { grams: amount })
  return (
    <section className="card">
      <h2>{recipe.name}</h2>
      <div className="grid2">
        <label className="field">
          Amount
          <input type="text" inputMode="decimal" value={amount} onChange={(e) => { const v = Number(e.target.value.replace(',', '.')); if (Number.isFinite(v) && v >= 0) setAmount(v) }} />
        </label>
        <label className="field">
          By
          <select value={by} onChange={(e) => { const v = e.target.value as 'servings' | 'grams'; setBy(v); setAmount(v === 'servings' ? 1 : 250) }}>
            {recipe.servings && <option value="servings">Servings (of {recipe.servings})</option>}
            {recipe.cookedWeightG && <option value="grams">Grams (pot: {recipe.cookedWeightG} g)</option>}
          </select>
        </label>
      </div>
      {n && <Macros n={n} />}
      <div className="row">
        <button className="primary small grow" disabled={!n || amount <= 0}
          onClick={() => n && onAdd({
            foodId: null, recipeId: recipe.id, name: recipe.name,
            grams: by === 'grams' ? amount : Math.round(((recipe.cookedWeightG ?? recipe.items.reduce((a, i) => a + i.grams, 0)) / (recipe.servings ?? 1)) * amount),
            quantity: amount, unit: by === 'grams' ? 'g' : 'serving', nutrients: n, source: 'Recipe',
            assumptions: [by === 'servings' ? `${amount} of ${recipe.servings} servings` : `${amount} g of a ${recipe.cookedWeightG} g pot`],
          })}>
          Add
        </button>
        <button className="link" onClick={onCancel}>Back</button>
      </div>
    </section>
  )
}

function TextPanel({ initial, busy, label, onRead, onClose }: { initial: string | null; busy: boolean; label: string | null; onRead: (t: string) => void; onClose: () => void }) {
  const [text, setText] = useState(() => initial ?? readTextQueue()[0]?.text ?? '')
  return (
    <section className="card">
      <label className="field">
        What did you eat?
        <textarea rows={3} maxLength={1000} placeholder="2 rotis, 1 katori dal, 150 g paneer bhurji" value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      <button className="primary" disabled={busy || text.trim().length < 2} onClick={() => onRead(text.trim())}>{busy ? 'Reading…' : 'Read with AI'}</button>
      <p className="muted small-note">AI works out the foods and amounts. Calories and protein come from the food database where it has the food, otherwise from an AI estimate. You check and can correct everything before it saves.{label ? ` ${label}.` : ''}</p>
      <button className="link" onClick={onClose}>Close</button>
    </section>
  )
}
