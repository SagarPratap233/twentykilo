# v1 audit (v2 Step 1)

Screens audited: Today, SessionView, Programs, ProgramEditor, History, Progress, Settings, Auth, at 360, 390 and 430 px, keyboard open and closed. Severity: **High** = broken or unusable, **Medium** = wrong or confusing, **Low** = polish.

| # | Severity | Where | Finding | Fix | Status |
|---|---|---|---|---|---|
| 1 | High | `src/ui/ProgramEditor.tsx` (SlotEditor, "Show warm-up sets") | Raw checkbox: label wraps one word per line, wrong colour, overlaps helper text; on iOS renders as two overlapping yellow shapes | Replaced with `ToggleRow` from `kit.tsx` (no raw checkboxes remain) | Fixed |
| 2 | High | `src/ui/ProgramEditor.tsx` (`KgField`) | Weight keypad had no decimal point on some phones; "2,5" was not accepted | `inputMode="decimal"`, `type="text"`, accepts "2.5" and "2,5", plain hint "Enter a number like 2.5" for anything else. Integer fields keep `inputMode="numeric"` | Fixed |
| 3 | High | `src/App.tsx` (tab bar) | Floating tab bar covered form fields when the keyboard was open | Tab bar hidden while ProgramEditor or a workout is open, and whenever a text field has focus (`focusin`/`focusout`) | Fixed |
| 4 | High | `src/index.css`, `index.html` | Editor content scrolled under the iOS status bar | Solid strip behind the status bar (`body::before`), sticky solid editor header (`.sticky-head`) with Back, title and Save; status-bar meta tags | Fixed |
| 5 | Medium | `src/ui/errorMessage.ts` | Raw Supabase/network text could reach the screen ("new row violates row-level security policy", "Failed to fetch") | Mapped to plain-English sentences; anything technical becomes "Something went wrong. Please try again." Tested | Fixed |
| 6 | Medium | `src/index.css` (`.small`, `.link`, `.chip`, `.segmented button`, `.pill-select`, `.small-link`) | Tap targets 34–40 px | All at least 44 px | Fixed |
| 7 | Medium | `src/index.css` (`.row-title`, `.exercise-name`, `.pill`, `.program-title h2`) | 40-character names pushed values off screen at 360 px | Names wrap (`overflow-wrap: anywhere`), values capped at 60 % width, pills truncate with an ellipsis | Fixed |
| 8 | Medium | `src/ui/ProgramEditor.tsx` (ExercisePicker search) | Search box had a placeholder but no label for VoiceOver/TalkBack | `aria-label` and `type="search"` | Fixed |
| 9 | Medium | `src/ui/AuthScreen.tsx` | No way to recover a forgotten password | "Forgot password?" → `resetPasswordForEmail` → `SetPasswordScreen` on return (`PASSWORD_RECOVERY`) | Fixed |
| 10 | Medium | `src/ui/HistoryScreen.tsx` | Loaded a fixed 200 workouts; older ones unreachable | Pages of 50 with "Load older workouts"; deleting no longer reloads the list | Fixed |
| 11 | Medium | `src/ui/WorkoutScreen.tsx` | No way to add a set mid-workout | "+" after each exercise's sets; extra sets are saved but never affect progression; an untouched extra set is dropped | Fixed |
| 12 | Medium | `tsconfig.app.json` | `noUncheckedIndexedAccess` sat outside `compilerOptions`, so it was never on | Moved inside; no new errors | Fixed |
| 13 | Low | `src/index.css` | Two hard-coded colours (`#fff` behind demo images, switch thumb) | Now tokens `--image-bg`, `--switch-thumb` | Fixed |
| 14 | Low | `vite.config.ts`, `index.html` | Manifest/theme colour didn't match the page background | Both `#08080a` | Fixed |
| 15 | Low | Settings | Android users had no in-app way to install; iPhone users no hint | "Install TwentyKilo" row from Chrome's `beforeinstallprompt`; Add-to-Home-Screen hint on iPhone | Fixed |
| 16 | Low | `src/ui/*` (`window.confirm`) | Confirmations use the browser dialog: works on both platforms but looks native-plain | Leave for now; replace with an in-app sheet if testers find it jarring | Open (low) |
| 17 | Low | Bundle | Main JS just over Vite's 500 kB warning (~150 kB gzipped) | Lazy-load import parsers and other heavy, rarely used code (done for v2 features) | Open (low) |

Checked and fine: every text colour comes from a token; all promise chains have error handling; empty states exist on every list screen; 3-digit weights (e.g. 102.5 kg) fit the weight row at 360 px.

Android (Chrome) notes: wake lock, vibration and the rest timer use standard web APIs that Chrome supports; install uses `beforeinstallprompt`. These still need a hand test on a real Android phone (see the Step 1 "Done when" list).
