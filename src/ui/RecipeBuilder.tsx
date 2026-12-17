import { useEffect, useState } from 'react'
import { deleteRecipe, loadRecipes, saveRecipe, searchFoods, type Recipe } from '../data/food'
import { nutrientsFor, rankFoods, recipePortion, sum, type Food } from '../domain/nutrition'
import { Icon } from './kit'
import { useApp } from './appContext'
import { errorMessage } from './errorMessage'

const blank = (): Recipe => ({ id: crypto.randomUUID(), name: '', servings: 4, cookedWeightG: null, items: [] })

// Whole-pot recipes: raw ingredients by weight, then servings or the cooked weight
export function RecipeBuilder({ onClose }: { onClose: () => void }) {
  const app = useApp()
  const [recipes, setRecipes] = useState<Recipe[] | null>(null)
  const [editing, setEditing] = useState<Recipe | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let cancelled = false
    loadRecipes().then((r) => { if (!cancelled) setRecipes(r) }).catch((err: unknown) => { if (!cancelled) setError(errorMessage(err)) })
    return () => { cancelled = true }
  }, [version])

  async function save(r: Recipe) {
    setError(null)
    if (!r.name.trim()) return setError('Give the recipe a name.')
    if (r.items.length === 0) return setError('Add at least one ingredient.')
    if (!r.servings && !r.cookedWeightG) return setError('Enter the number of servings or the cooked weight.')
    try {
      await saveRecipe(app.userId, r)
      setEditing(null)
      setVersion((v) => v + 1)
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  async function remove(r: Recipe) {
    if (!window.confirm(`Delete the recipe “${r.name}”? Meals already logged keep their numbers.`)) return
    try {
      await deleteRecipe(r.id)
      setEditing(null)
      setVersion((v) => v + 1)
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  if (editing) return <RecipeEditor recipe={editing} error={error} onSave={(r) => void save(r)} onDelete={() => void remove(editing)} onCancel={() => { setEditing(null); setError(null) }} />

  return (
    <>
      <header className="page-head">
        <button className="icon-btn" onClick={onClose} aria-label="Back"><Icon name="back" /></button>
        <h1 className="title-lg grow">Recipes</h1>
        <button className="ghost small pill-btn" onClick={() => setEditing(blank())}>+ New</button>
      </header>
      {error && <p className="error">{error}</p>}
      {recipes && recipes.length === 0 && (
        <div className="card empty">
          <p>Weigh the raw ingredients for a whole pot of dal, sabzi or curry once. Then log it by the serving or by the gram.</p>
          <button className="primary" onClick={() => setEditing(blank())}>Create a recipe</button>
        </div>
      )}
      {recipes && recipes.length > 0 && (
        <ul className="list card-list">
          {recipes.map((r) => {
            const per = recipePortion(r.items.map((i) => ({ food: i.food, grams: i.grams })), r, r.servings ? { servings: 1 } : { grams: 100 })
            return (
              <li className="list-row" key={r.id}>
                <button className="row-button" onClick={() => setEditing(r)}>
                  <span className="grow">
                    <span className="row-title">{r.name}</span>
                    {per && <span className="row-hint">{per.kcal} kcal · {per.proteinG} g protein per {r.servings ? 'serving' : '100 g'}</span>}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}

function RecipeEditor({ recipe, error, onSave, onDelete, onCancel }: { recipe: Recipe; error: string | null; onSave: (r: Recipe) => void; onDelete: () => void; onCancel: () => void }) {
  const [r, setR] = useState(recipe)
  const [q, setQ] = useState('')
  const [results, setResults] = useState<Food[]>([])

  useEffect(() => {
    if (q.trim().length < 2) return
    let cancelled = false
    const t = setTimeout(() => { void searchFoods(q).then((x) => { if (!cancelled) setResults(rankFoods(q, x)) }).catch(() => undefined) }, 250)
    return () => { cancelled = true; clearTimeout(t) }
  }, [q])

  const pot = sum(r.items.map((i) => nutrientsFor(i.food, i.grams)))
  const perServing = r.servings ? recipePortion(r.items.map((i) => ({ food: i.food, grams: i.grams })), r, { servings: 1 }) : null

  return (
    <>
      <header className="sticky-head">
        <button className="icon-btn" onClick={onCancel} aria-label="Back"><Icon name="back" /></button>
        <span className="row-title grow truncate-line">{r.name || 'New recipe'}</span>
        <button className="primary small pill-btn" onClick={() => onSave(r)}>Save</button>
      </header>
      {error && <p className="error">{error}</p>}
      <section className="card">
        <label className="field">
          Name
          <input type="text" maxLength={80} placeholder="Dal tadka (home)" value={r.name} onChange={(e) => setR({ ...r, name: e.target.value })} />
        </label>
        <div className="grid2">
          <label className="field">
            Servings
            <input type="text" inputMode="decimal" value={r.servings ?? ''} onChange={(e) => { const v = Number(e.target.value.replace(',', '.')); setR({ ...r, servings: e.target.value.trim() && v > 0 ? v : null }) }} />
          </label>
          <label className="field">
            Cooked weight (g, optional)
            <input type="text" inputMode="numeric" value={r.cookedWeightG ?? ''} onChange={(e) => { const v = Number(e.target.value); setR({ ...r, cookedWeightG: e.target.value.trim() && Number.isInteger(v) && v > 0 ? v : null }) }} />
          </label>
        </div>
        <p className="muted small">Weigh the finished pot (minus the pot itself) to log by the gram later.</p>
      </section>

      <h2 className="section-title">Raw ingredients</h2>
      <ul className="list card-list">
        {r.items.map((i, idx) => (
          <li className="list-row" key={`${i.food.id}-${idx}`}>
            <span className="grow">
              <span className="row-title">{i.food.name}</span>
              <span className="row-hint">{nutrientsFor(i.food, i.grams).proteinG} g protein</span>
            </span>
            <input className="narrow grams-input" type="text" inputMode="decimal" aria-label={`Grams of ${i.food.name}`} value={i.grams}
              onChange={(e) => { const v = Number(e.target.value.replace(',', '.')); if (Number.isFinite(v) && v >= 0) setR({ ...r, items: r.items.map((x, j) => (j === idx ? { ...x, grams: v } : x)) }) }} />
            <span className="muted">g</span>
            <button className="link danger-text small-link" onClick={() => setR({ ...r, items: r.items.filter((_, j) => j !== idx) })}>Remove</button>
          </li>
        ))}
        <li className="list-row stacked">
          <input type="search" placeholder="Add an ingredient: toor dal raw, ghee, onion…" aria-label="Add ingredient" value={q} onChange={(e) => setQ(e.target.value)} />
          {q.trim().length >= 2 && (
            <div className="picker-list">
              {results.slice(0, 8).map((f) => (
                <button key={f.id} className="picker-item" onClick={() => { setR({ ...r, items: [...r.items, { food: f, grams: 100 }] }); setQ(''); setResults([]) }}>
                  <span className="row-title">{f.name}</span>
                  <span className="row-hint">{f.kcal} kcal · {f.proteinG} g protein per 100 g</span>
                </button>
              ))}
            </div>
          )}
        </li>
      </ul>

      <section className="card">
        <p className="row-title">Whole pot: {pot.kcal} kcal · {pot.proteinG} g protein</p>
        {perServing && <p className="muted">Per serving: {perServing.kcal} kcal · {perServing.proteinG} g protein · {perServing.carbsG} g carbs · {perServing.fatG} g fat</p>}
      </section>
      {recipe.name && <button className="link danger-text" onClick={onDelete}>Delete recipe</button>}
    </>
  )
}
