// Every table that holds a user's rows ("Download my data" exports each one).
// A database test checks this against the migrations, so a new table can't be forgotten.
export const OWNED_TABLES = [
  'profiles', 'consents', 'user_settings', 'programs', 'slot_state', 'exercise_state',
  'workouts', 'workout_sets', 'workout_exercises', 'ai_usage', 'imports', 'saved_mappings',
  'body_weights', 'measurements', 'targets', 'food_entries', 'recipes', 'recipe_items',
  'household_measures', 'saved_meals', 'food_favourites', 'body_reports', 'reminder_settings', 'push_subscriptions', 'feedback',
] as const
