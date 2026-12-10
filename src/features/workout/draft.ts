// The workout in progress lives only on the device until "Finish".
// Everything here is pure so it can be unit tested; the store is in draftStore.ts.
import type { Exercise, ExerciseKind, PreviousSet, SetType, Workout } from '../../types/db'
import { reorder } from '../../shared/reorder'
import { fromKgOrNull, MAX_WEIGHT, toKg, type Unit } from '../../shared/units'
import type { Stopwatch } from './timers'

/** What a draft needs to know about an exercise. Tests can omit the image. */
export type ExerciseRef = Pick<Exercise, 'id' | 'name' | 'kind'> & {
  image_path?: string | null
  image_path_end?: string | null
  user_id?: string | null
  equipment?: string
}

export interface DraftSet {
  id: string
  setType: SetType
  // Inputs are kept as strings: parsing on every keystroke would turn "62." into 62
  // and make it impossible to type a decimal.
  weight: string
  reps: string
  duration: string
  rpe: string
  completed: boolean
}

export interface DraftExercise {
  id: string
  exerciseId: string
  name: string
  kind: ExerciseKind
  /** Optional: drafts saved before images existed do not have it. */
  imagePath?: string | null
  /** End-of-movement photo for the How-to animation; missing in old drafts. */
  imagePathEnd?: string | null
  /** User-created exercise: has no built-in instructions. Missing in old drafts = built-in. */
  custom?: boolean
  /** For load suggestions (plate steps). Missing in old drafts: a 2.5 kg step is assumed. */
  equipment?: string
  restSeconds: number
  notes: string
  sets: DraftSet[]
}

export interface WorkoutDraft {
  id: string
  mode: 'new' | 'edit'
  routineId: string | null
  name: string
  notes: string
  startedAt: string
  /**
   * Set when editing a saved workout (its end), or when the duration was set
   * by hand (setDuration); null = the workout ends when Finish is pressed.
   */
  endedAt: string | null
  exercises: DraftExercise[]
  /** Epoch ms. A timestamp, not a counter: it stays correct after the app is backgrounded. */
  restEndsAt: number | null
  /** Length of the running countdown in ms, for its progress bar. Missing in old drafts. */
  restTotalMs?: number
  /** Free stopwatch from the ⏱ sheet. Missing in old drafts = stopped at 0. */
  stopwatch?: Stopwatch
  /**
   * Unit the weights in this draft are typed in, fixed when it starts: switching
   * the setting mid-workout must not reinterpret what was already typed.
   * Converted to kg on save. Missing in old drafts = kg.
   */
  unit?: Unit
}

export const draftUnit = (d: Pick<WorkoutDraft, 'unit'>): Unit => d.unit ?? 'kg'

const DEFAULT_REST = 90
const uid = () => crypto.randomUUID()

export function emptySet(from?: DraftSet): DraftSet {
  return {
    id: uid(),
    setType: from?.setType === 'warmup' ? 'warmup' : 'normal',
    weight: from?.weight ?? '',
    reps: from?.reps ?? '',
    duration: from?.duration ?? '',
    rpe: '',
    completed: false,
  }
}

export function draftExercise(
  exercise: ExerciseRef,
  sets = 1,
  restSeconds = DEFAULT_REST,
): DraftExercise {
  return {
    id: uid(),
    exerciseId: exercise.id,
    name: exercise.name,
    kind: exercise.kind,
    imagePath: exercise.image_path ?? null,
    imagePathEnd: exercise.image_path_end ?? null,
    custom: !!exercise.user_id,
    equipment: exercise.equipment,
    restSeconds,
    notes: '',
    sets: Array.from({ length: Math.max(1, sets) }, () => emptySet()),
  }
}

export function newDraft(
  input: {
    name: string
    unit?: Unit
    routineId?: string | null
    exercises?: {
      exercise: ExerciseRef
      sets: number
      restSeconds: number
    }[]
  },
  now = new Date(),
): WorkoutDraft {
  return {
    id: uid(),
    mode: 'new',
    routineId: input.routineId ?? null,
    name: input.name,
    notes: '',
    startedAt: now.toISOString(),
    endedAt: null,
    exercises: (input.exercises ?? []).map((e) => draftExercise(e.exercise, e.sets, e.restSeconds)),
    restEndsAt: null,
    unit: input.unit ?? 'kg',
  }
}

/** Loads a saved workout back into the editor. All its sets were completed when saved. */
export function draftFromWorkout(w: Workout, unit: Unit = 'kg'): WorkoutDraft {
  const str = (n: number | null) => (n == null ? '' : String(n))
  return {
    id: w.id,
    mode: 'edit',
    routineId: w.routine_id,
    name: w.name,
    notes: w.notes ?? '',
    startedAt: w.started_at,
    endedAt: w.ended_at,
    restEndsAt: null,
    unit,
    exercises: w.workout_exercises.map((we) => ({
      id: uid(),
      exerciseId: we.exercise_id,
      name: we.exercise.name,
      kind: we.exercise.kind,
      imagePath: we.exercise.image_path,
      imagePathEnd: we.exercise.image_path_end ?? null,
      custom: !!we.exercise.user_id,
      equipment: we.exercise.equipment,
      restSeconds: DEFAULT_REST,
      notes: we.notes ?? '',
      sets: we.sets.map((s) => ({
        id: uid(),
        setType: s.set_type,
        weight: str(fromKgOrNull(s.weight_kg, unit)),
        reps: str(s.reps),
        duration: str(s.duration_s),
        rpe: str(s.rpe),
        completed: true,
      })),
    })),
  }
}

// ---------------------------------------------------------------------------
// Updates. Each returns a new draft (immutable), so React re-renders correctly.
// ---------------------------------------------------------------------------

function mapExercise(
  d: WorkoutDraft,
  exId: string,
  fn: (e: DraftExercise) => DraftExercise,
): WorkoutDraft {
  return { ...d, exercises: d.exercises.map((e) => (e.id === exId ? fn(e) : e)) }
}

export function addExercises(d: WorkoutDraft, exercises: ExerciseRef[]): WorkoutDraft {
  return { ...d, exercises: [...d.exercises, ...exercises.map((e) => draftExercise(e))] }
}

export function removeExercise(d: WorkoutDraft, exId: string): WorkoutDraft {
  return { ...d, exercises: d.exercises.filter((e) => e.id !== exId) }
}

/**
 * Swaps the exercise in a slot for another one. Keeps the number of sets,
 * their types and the rest time; clears numbers, ticks and notes, which
 * belonged to the old exercise. The slot keeps its id and position.
 */
export function replaceExercise(
  d: WorkoutDraft,
  exId: string,
  exercise: ExerciseRef,
): WorkoutDraft {
  return mapExercise(d, exId, (e) => {
    const fresh = draftExercise(exercise)
    return {
      ...fresh,
      id: e.id,
      restSeconds: e.restSeconds,
      sets: e.sets.map((s) => ({ ...emptySet(), id: s.id, setType: s.setType })),
    }
  })
}

export function reorderExercises(d: WorkoutDraft, fromId: string, toId: string): WorkoutDraft {
  return { ...d, exercises: reorder(d.exercises, fromId, toId) }
}

/** New set copies the previous set's numbers: you usually repeat the same weight. */
export function addSet(d: WorkoutDraft, exId: string): WorkoutDraft {
  return mapExercise(d, exId, (e) => ({ ...e, sets: [...e.sets, emptySet(e.sets.at(-1))] }))
}

export function removeSet(d: WorkoutDraft, exId: string, setId: string): WorkoutDraft {
  return mapExercise(d, exId, (e) => ({ ...e, sets: e.sets.filter((s) => s.id !== setId) }))
}

export function updateSet(
  d: WorkoutDraft,
  exId: string,
  setId: string,
  patch: Partial<DraftSet>,
): WorkoutDraft {
  return mapExercise(d, exId, (e) => ({
    ...e,
    sets: e.sets.map((s) => (s.id === setId ? { ...s, ...patch } : s)),
  }))
}

/**
 * Fills the suggested targets into the sets of one exercise, by position.
 * Only empty fields of unticked sets: anything typed or logged is kept.
 */
export function applySuggestions(
  d: WorkoutDraft,
  exId: string,
  suggestions: ({ weight: number | null; reps: number | null; duration: number | null } | null)[],
): WorkoutDraft {
  const str = (n: number | null) => (n == null ? '' : String(n))
  return mapExercise(d, exId, (e) => ({
    ...e,
    sets: e.sets.map((s, i) => {
      const t = suggestions[i]
      if (!t || s.completed) return s
      return {
        ...s,
        weight: s.weight || str(t.weight),
        reps: s.reps || str(t.reps),
        duration: s.duration || str(t.duration),
      }
    }),
  }))
}

export function updateExercise(
  d: WorkoutDraft,
  exId: string,
  patch: Partial<Pick<DraftExercise, 'notes' | 'restSeconds'>>,
): WorkoutDraft {
  return mapExercise(d, exId, (e) => ({ ...e, ...patch }))
}

/** The value a set cannot be logged without: reps, or seconds for timed exercises. */
export function requiredField(kind: ExerciseKind): 'reps' | 'duration' {
  return kind === 'duration' ? 'duration' : 'reps'
}

/** Upper bound for reps: anything above is a typo (an extra 0). Weights: MAX_WEIGHT per unit. */
export const MAX_REPS = 1000

/** The first of weight / reps above its bound, or null when both are fine. */
export function tooLargeField(
  set: Pick<DraftSet, 'weight' | 'reps'>,
  unit: Unit,
): 'weight' | 'reps' | null {
  const weight = parseNumber(set.weight)
  if (weight != null && weight > MAX_WEIGHT[unit]) return 'weight'
  const reps = parseNumber(set.reps)
  if (reps != null && reps > MAX_REPS) return 'reps'
  return null
}

/** Completed sets that would be saved with an impossible number. */
export function tooLargeCompletedSets(d: WorkoutDraft): number {
  return d.exercises.reduce(
    (n, e) => n + e.sets.filter((s) => s.completed && tooLargeField(s, draftUnit(d))).length,
    0,
  )
}

/** A set is loggable only with a positive rep count (or duration). Weight is optional. */
export function hasRequiredValue(kind: ExerciseKind, set: DraftSet): boolean {
  const n = parseNumber(set[requiredField(kind)])
  return n != null && n > 0
}

/**
 * Ticks a set on or off. Completing a set fills empty fields from last time
 * (tap ✓ to "repeat what I did last week") and starts the rest timer.
 *
 * Refuses to complete a set that still has no reps (or duration) after that
 * fill, or has a number above its bound, and returns the draft unchanged: an empty ticked set used to be saved
 * and then shown as "BW × 0" in Previous. The caller detects the refusal
 * (the set is still not completed) and points the user at the empty field.
 */
export function toggleSetComplete(
  d: WorkoutDraft,
  exId: string,
  setId: string,
  previous: PreviousSet | undefined,
  now = Date.now(),
): WorkoutDraft {
  const ex = d.exercises.find((e) => e.id === exId)
  const set = ex?.sets.find((s) => s.id === setId)
  if (!ex || !set) return d

  if (set.completed) return updateSet(d, exId, setId, { completed: false })

  const unit = draftUnit(d)
  const str = (n: number | null | undefined) => (n == null ? '' : String(n))
  const filled: DraftSet = {
    ...set,
    completed: true,
    weight: set.weight || str(fromKgOrNull(previous?.weight_kg ?? null, unit)),
    reps: set.reps || str(previous?.reps),
    duration: set.duration || str(previous?.duration_s),
  }
  if (!hasRequiredValue(ex.kind, filled) || tooLargeField(filled, unit)) return d

  const next = updateSet(d, exId, setId, filled)
  return startCountdown(next, ex.restSeconds, now)
}

/** Starts (or replaces) the floating countdown; 0 seconds clears it. */
export function startCountdown(d: WorkoutDraft, seconds: number, now = Date.now()): WorkoutDraft {
  if (seconds <= 0) return { ...d, restEndsAt: null, restTotalMs: undefined }
  return { ...d, restEndsAt: now + seconds * 1000, restTotalMs: seconds * 1000 }
}

/** −15 / +15 on the running countdown; the total moves too, so the bar stays honest. */
export function adjustCountdown(d: WorkoutDraft, deltaSeconds: number): WorkoutDraft {
  if (!d.restEndsAt) return d
  const delta = deltaSeconds * 1000
  return {
    ...d,
    restEndsAt: d.restEndsAt + delta,
    restTotalMs: d.restTotalMs != null ? Math.max(1000, d.restTotalMs + delta) : undefined,
  }
}

/** Weight × reps over ticked working sets (warm-ups excluded), as typed so far, in the draft's unit. */
export function completedVolume(d: WorkoutDraft): number {
  let volume = 0
  for (const e of d.exercises) {
    for (const s of e.sets) {
      if (!s.completed || s.setType === 'warmup') continue
      volume += (parseNumber(s.weight) ?? 0) * (parseNumber(s.reps) ?? 0)
    }
  }
  return Math.round(volume * 10) / 10
}

export interface Improvement {
  /** In the draft's unit. */
  weight: number
  reps: number
  seconds: number
}

const round2 = (n: number) => Math.round(n * 100) / 100

/**
 * How a completed set beats the set at the same position last time, or null if
 * it does not. "Beats" = more kg OR more reps (OR more seconds for timed sets),
 * as asked: fewer reps at a heavier weight still counts as progress.
 * Warm-ups never count, and without a previous set there is nothing to beat.
 */
export function improvementOver(
  set: DraftSet,
  prev: PreviousSet | undefined,
  unit: Unit,
): Improvement | null {
  if (!prev || set.setType === 'warmup' || prev.set_type === 'warmup') return null
  const gain = (now: number | null, before: number | null) =>
    now != null && before != null ? Math.max(0, round2(now - before)) : 0

  // Missing weight means bodyweight only, i.e. 0 kg added: going from BW to +5 kg is progress.
  const weight = gain(parseNumber(set.weight) ?? 0, fromKgOrNull(prev.weight_kg, unit) ?? 0)
  const reps = gain(parseNumber(set.reps), prev.reps)
  const seconds = gain(parseNumber(set.duration), prev.duration_s)
  return weight > 0 || reps > 0 || seconds > 0 ? { weight, reps, seconds } : null
}

export function describeImprovement(i: Improvement, unit: Unit): string {
  const parts = [
    i.weight > 0 && `+${i.weight} ${unit}`,
    i.reps > 0 && `+${i.reps} rep${i.reps === 1 ? '' : 's'}`,
    i.seconds > 0 && `+${i.seconds}s`,
  ].filter(Boolean)
  return parts.join(' · ')
}

// ---------------------------------------------------------------------------
// Saving
// ---------------------------------------------------------------------------

/** Accepts "62,5" too: the iOS decimal keypad shows a comma in many locales (vi-VN included). */
export function parseNumber(value: string): number | null {
  const trimmed = value.trim().replace(',', '.')
  if (trimmed === '') return null
  const n = Number(trimmed)
  return Number.isFinite(n) && n >= 0 ? n : null
}

// A type, not an interface: only type aliases fit the generated Json type of the RPC argument.
export type SaveWorkoutPayload = {
  id: string
  routine_id: string | null
  name: string
  notes: string | null
  started_at: string
  ended_at: string
  exercises: {
    exercise_id: string
    notes: string | null
    sets: {
      set_type: SetType
      weight_kg: number | null
      reps: number | null
      duration_s: number | null
      rpe: number | null
    }[]
  }[]
}

// ---------------------------------------------------------------------------
// Duration set by hand (forgot to press Finish, or fixing a saved workout).
// The start stays; the end becomes start + duration.
// ---------------------------------------------------------------------------

export const MIN_DURATION_S = 60
export const MAX_DURATION_S = 24 * 3600

/** Seconds from the start to the set end, or to `now` while it runs. */
export function durationSeconds(d: WorkoutDraft, now: number): number {
  const end = d.endedAt ? Date.parse(d.endedAt) : now
  return Math.max(0, Math.floor((end - Date.parse(d.startedAt)) / 1000))
}

/** Longest duration allowed: 24 h, and the end never after `now`. */
export function maxDurationSeconds(d: WorkoutDraft, now: number): number {
  return Math.min(MAX_DURATION_S, Math.floor((now - Date.parse(d.startedAt)) / 1000))
}

export function setDuration(d: WorkoutDraft, seconds: number): WorkoutDraft {
  return { ...d, endedAt: new Date(Date.parse(d.startedAt) + seconds * 1000).toISOString() }
}

/** Back to a running clock: the workout ends when Finish is pressed. New workouts only. */
export function clearDuration(d: WorkoutDraft): WorkoutDraft {
  return d.mode === 'new' ? { ...d, endedAt: null } : d
}

// ---------------------------------------------------------------------------
// Start of a saved workout, edited through an <input type="datetime-local">.
// ---------------------------------------------------------------------------

/** An instant as the input's value: local time, to the minute ("2026-03-05T07:04"). */
export function toLocalInput(iso: string): string {
  const d = new Date(iso)
  const pad = (n: number, length = 2) => String(n).padStart(length, '0')
  const date = `${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
  return `${date}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** Earliest start accepted: typing a year digit by digit passes through "0002". */
export const MIN_START = '2000-01-01T00:00'

/** Why the input's value can't be the start, or null when it can. */
export function startProblem(d: WorkoutDraft, value: string, now: number): string | null {
  const start = Date.parse(value)
  if (Number.isNaN(start) || start < Date.parse(MIN_START)) return 'Pick a date and time.'
  if (start + durationSeconds(d, now) * 1000 > now)
    return 'Pick an earlier time: the workout would end in the future.'
  return null
}

/** Moves a saved workout to a new start (an input value); the end follows, so the duration stays. */
export function moveStart(d: WorkoutDraft, value: string): WorkoutDraft {
  const start = Date.parse(value)
  const delta = start - Date.parse(d.startedAt)
  return {
    ...d,
    startedAt: new Date(start).toISOString(),
    endedAt: d.endedAt && new Date(Date.parse(d.endedAt) + delta).toISOString(),
  }
}

export function completedSetCount(d: WorkoutDraft): number {
  return d.exercises.reduce((n, e) => n + e.sets.filter((s) => s.completed).length, 0)
}

/**
 * Whether Finish saves this set: ticked, with its required value. Second check
 * on top of the tick: a draft saved before ticking was validated (or edited
 * afterwards) can still hold a ticked set with no reps. Never save it.
 */
export function isSavedSet(kind: ExerciseKind, set: DraftSet): boolean {
  return set.completed && hasRequiredValue(kind, set)
}

/** Only completed sets are saved; exercises left with no completed sets are dropped. */
export function toSavePayload(d: WorkoutDraft, now = new Date()): SaveWorkoutPayload {
  const unit = draftUnit(d)
  const kg = (v: string) => {
    const n = parseNumber(v)
    return n == null ? null : toKg(n, unit)
  }
  const rpe = (v: string) => {
    const n = parseNumber(v)
    return n != null && n >= 1 && n <= 10 ? n : null
  }
  const int = (v: string) => {
    const n = parseNumber(v)
    return n == null ? null : Math.round(n)
  }
  return {
    id: d.id,
    routine_id: d.routineId,
    name: d.name.trim() || 'Workout',
    notes: d.notes.trim() || null,
    started_at: d.startedAt,
    ended_at: d.endedAt ?? now.toISOString(),
    exercises: d.exercises
      .map((e) => ({
        exercise_id: e.exerciseId,
        notes: e.notes.trim() || null,
        sets: e.sets
          .filter((s) => isSavedSet(e.kind, s))
          .map((s) => ({
            set_type: s.setType,
            // Every kind can carry weight: a weighted pull-up, a plate on a plank.
            // For bodyweight exercises it is the added weight; empty = bodyweight only.
            weight_kg: kg(s.weight),
            reps: e.kind === 'duration' ? null : int(s.reps),
            duration_s: e.kind === 'duration' ? int(s.duration) : null,
            rpe: rpe(s.rpe),
          })),
      }))
      .filter((e) => e.sets.length > 0),
  }
}
