// "7 photo logs left today": what's left of an AI allowance, in words

const NOUNS: Record<string, [string, string]> = {
  meal_text: ['typed meal', 'typed meals'],
  meal_image: ['photo log', 'photo logs'],
  meal_match: ['food match', 'food matches'],
  import: ['AI import', 'AI imports'],
  bca: ['report reading', 'report readings'],
  weekly_summary: ['weekly summary', 'weekly summaries'],
}
const WHEN: Record<string, string> = { day: 'today', week: 'this week', month: 'this month' }

export function quotaLabel(action: string, remaining: number, period: string): string {
  const [one, many] = NOUNS[action] ?? ['AI use', 'AI uses']
  const when = WHEN[period] ?? ''
  if (remaining <= 0) return `No ${many} left ${when}`.trim()
  return `${remaining} ${remaining === 1 ? one : many} left ${when}`.trim()
}
