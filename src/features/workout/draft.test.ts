import { describe, expect, it } from 'vitest'
import type { ExerciseKind, PreviousSet, Workout } from '../../types/db'
import {
  addSet,
  adjustCountdown,
  clearDuration,
  durationSeconds,
  maxDurationSeconds,
  moveStart,
  setDuration,
  startProblem,
  toLocalInput,
  completedVolume,
  draftFromWorkout,
  startCountdown,
  applySuggestions,
  replaceExercise,
  tooLargeCompletedSets,
  tooLargeField,
  describeImprovement,
  emptySet,
  improvementOver,
  newDraft,
  parseNumber,
  toSavePayload,
  toggleSetComplete,
  updateSet,
  type WorkoutDraft,
} from './draft'

const bench = { id: 'ex-bench', name: 'Bench Press', kind: 'weight_reps' as const }
const plank = { id: 'ex-plank', name: 'Plank', kind: 'duration' as const }
const pullUp = { id: 'ex-pullup', name: 'Pull Up', kind: 'bodyweight_reps' as const }

function draftWith(...exercises: { id: string; name: string; kind: ExerciseKind }[]): WorkoutDraft {
  return newDraft(
    {
      name: 'Push',
      exercises: exercises.map((exercise) => ({ exercise, sets: 2, restSeconds: 120 })),
    },
    new Date('2026-01-01T10:00:00Z'),
  )
}

describe('parseNumber', () => {
  it('accepts a comma as decimal separator', () => {
    expect(parseNumber('62,5')).toBe(62.5)
    expect(parseNumber(' 80 ')).toBe(80)
  })

  it('returns null for empty, invalid or negative input', () => {
    expect(parseNumber('')).toBeNull()
    expect(parseNumber('abc')).toBeNull()
    expect(parseNumber('-5')).toBeNull()
  })
})

describe('addSet', () => {
  it('copies the numbers of the last set but not its completion', () => {
    let d = draftWith(bench)
    const ex = d.exercises[0]
    d = updateSet(d, ex.id, ex.sets[1].id, { weight: '100', reps: '5', completed: true })
    d = addSet(d, ex.id)
    const added = d.exercises[0].sets[2]
    expect(added).toMatchObject({ weight: '100', reps: '5', completed: false, setType: 'normal' })
  })
})

describe('toggleSetComplete', () => {
  it('fills empty fields from the previous workout and starts the rest timer', () => {
    const d = draftWith(bench)
    const ex = d.exercises[0]
    const previous = {
      exercise_id: 'ex-bench',
      position: 0,
      set_type: 'normal' as const,
      weight_kg: 90,
      reps: 8,
      duration_s: null,
      rpe: null,
    }
    const next = toggleSetComplete(d, ex.id, ex.sets[0].id, previous, 1_000)
    expect(next.exercises[0].sets[0]).toMatchObject({ completed: true, weight: '90', reps: '8' })
    expect(next.restEndsAt).toBe(1_000 + 120_000)
  })

  it('keeps values the user already typed', () => {
    let d = draftWith(bench)
    const ex = d.exercises[0]
    d = updateSet(d, ex.id, ex.sets[0].id, { weight: '95' })
    const previous = {
      exercise_id: 'ex-bench',
      position: 0,
      set_type: 'normal' as const,
      weight_kg: 90,
      reps: 8,
      duration_s: null,
      rpe: null,
    }
    const next = toggleSetComplete(d, ex.id, ex.sets[0].id, previous)
    expect(next.exercises[0].sets[0]).toMatchObject({ weight: '95', reps: '8' })
  })

  it('un-ticks without touching the rest timer', () => {
    let d = draftWith(bench)
    const ex = d.exercises[0]
    d = updateSet(d, ex.id, ex.sets[0].id, { reps: '5' })
    d = toggleSetComplete(d, ex.id, ex.sets[0].id, undefined, 1_000)
    d = toggleSetComplete(d, ex.id, ex.sets[0].id, undefined, 5_000)
    expect(d.exercises[0].sets[0].completed).toBe(false)
    expect(d.restEndsAt).toBe(121_000)
  })

  it('refuses to tick a set with no reps and nothing to fill from', () => {
    const d = draftWith(pullUp)
    const ex = d.exercises[0]
    const next = toggleSetComplete(d, ex.id, ex.sets[0].id, undefined)
    expect(next).toBe(d) // unchanged: no tick, no rest timer
  })

  it('refuses zero reps, including a bad "0 reps" previous set', () => {
    let d = draftWith(pullUp)
    const ex = d.exercises[0]
    const badPrev = {
      exercise_id: 'ex-pullup',
      position: 0,
      set_type: 'normal' as const,
      weight_kg: null,
      reps: 0,
      duration_s: null,
      rpe: null,
    }
    expect(toggleSetComplete(d, ex.id, ex.sets[0].id, badPrev)).toBe(d)
    d = updateSet(d, ex.id, ex.sets[0].id, { reps: '0' })
    expect(toggleSetComplete(d, ex.id, ex.sets[0].id, undefined)).toBe(d)
  })

  it('ticks when reps come from the previous workout', () => {
    const d = draftWith(pullUp)
    const ex = d.exercises[0]
    const prev = {
      exercise_id: 'ex-pullup',
      position: 0,
      set_type: 'normal' as const,
      weight_kg: null,
      reps: 8,
      duration_s: null,
      rpe: null,
    }
    expect(toggleSetComplete(d, ex.id, ex.sets[0].id, prev).exercises[0].sets[0]).toMatchObject({
      completed: true,
      reps: '8',
    })
  })

  it('requires a duration (not reps) for timed exercises; weight is never required', () => {
    let d = draftWith(plank)
    const ex = d.exercises[0]
    d = updateSet(d, ex.id, ex.sets[0].id, { reps: '10', weight: '5' })
    expect(toggleSetComplete(d, ex.id, ex.sets[0].id, undefined)).toBe(d)
    d = updateSet(d, ex.id, ex.sets[0].id, { duration: '45', weight: '' })
    expect(
      toggleSetComplete(d, ex.id, ex.sets[0].id, undefined).exercises[0].sets[0].completed,
    ).toBe(true)
  })
})

describe('toSavePayload', () => {
  it('keeps only completed sets and drops exercises without any', () => {
    let d = draftWith(bench, plank)
    const [b] = d.exercises
    d = updateSet(d, b.id, b.sets[0].id, { weight: '100', reps: '5', completed: true })
    d = updateSet(d, b.id, b.sets[1].id, { weight: '100', reps: '5' }) // not completed

    const p = toSavePayload(d, new Date('2026-01-01T11:00:00Z'))
    expect(p.exercises).toHaveLength(1)
    expect(p.exercises[0]).toEqual({
      exercise_id: 'ex-bench',
      notes: null,
      sets: [{ set_type: 'normal', weight_kg: 100, reps: 5, duration_s: null, rpe: null }],
    })
    expect(p.ended_at).toBe('2026-01-01T11:00:00.000Z')
  })

  it('stores duration and added weight for duration exercises, but not reps', () => {
    let d = draftWith(plank)
    const [pl] = d.exercises
    d = updateSet(d, pl.id, pl.sets[0].id, {
      duration: '60',
      weight: '10',
      reps: '3',
      completed: true,
    })
    expect(toSavePayload(d).exercises[0].sets[0]).toMatchObject({
      duration_s: 60,
      weight_kg: 10,
      reps: null,
    })
  })

  it('stores added weight for bodyweight exercises, null when left empty', () => {
    let d = draftWith(pullUp)
    const [p] = d.exercises
    d = updateSet(d, p.id, p.sets[0].id, { weight: '10', reps: '6', completed: true })
    d = updateSet(d, p.id, p.sets[1].id, { weight: '', reps: '8', completed: true })
    expect(toSavePayload(d).exercises[0].sets).toMatchObject([
      { weight_kg: 10, reps: 6 },
      { weight_kg: null, reps: 8 },
    ])
  })

  it('drops an out-of-range RPE instead of failing the save', () => {
    let d = draftWith(bench)
    const [b] = d.exercises
    d = updateSet(d, b.id, b.sets[0].id, { weight: '100', reps: '5', rpe: '15', completed: true })
    expect(toSavePayload(d).exercises[0].sets[0].rpe).toBeNull()
  })

  it('keeps the original end time when editing a saved workout', () => {
    const d = { ...draftWith(bench), mode: 'edit' as const, endedAt: '2026-01-01T10:45:00.000Z' }
    expect(toSavePayload(d, new Date('2026-03-01')).ended_at).toBe('2026-01-01T10:45:00.000Z')
  })
})

describe('improvementOver', () => {
  const prev = (p: Partial<PreviousSet>): PreviousSet => ({
    exercise_id: 'x',
    position: 0,
    set_type: 'normal',
    weight_kg: null,
    reps: null,
    duration_s: null,
    rpe: null,
    ...p,
  })
  const set = (weight: string, reps: string, setType: PreviousSet['set_type'] = 'normal') => ({
    ...emptySet(),
    setType,
    weight,
    reps,
    completed: true,
  })

  it('reports more kg, more reps, or both', () => {
    expect(improvementOver(set('82,5', '8'), prev({ weight_kg: 80, reps: 8 }), 'kg')).toEqual({
      weight: 2.5,
      reps: 0,
      seconds: 0,
    })
    expect(improvementOver(set('80', '10'), prev({ weight_kg: 80, reps: 8 }), 'kg')).toEqual({
      weight: 0,
      reps: 2,
      seconds: 0,
    })
    expect(improvementOver(set('85', '9'), prev({ weight_kg: 80, reps: 8 }), 'kg')).toEqual({
      weight: 5,
      reps: 1,
      seconds: 0,
    })
  })

  it('counts heavier with fewer reps as progress, as specified', () => {
    expect(improvementOver(set('90', '5'), prev({ weight_kg: 80, reps: 8 }), 'kg')?.weight).toBe(10)
  })

  it('returns null when equal or worse', () => {
    expect(improvementOver(set('80', '8'), prev({ weight_kg: 80, reps: 8 }), 'kg')).toBeNull()
    expect(improvementOver(set('75', '6'), prev({ weight_kg: 80, reps: 8 }), 'kg')).toBeNull()
  })

  it('treats empty weight as bodyweight (0 kg added)', () => {
    expect(improvementOver(set('', '10'), prev({ reps: 8 }), 'kg')).toEqual({
      weight: 0,
      reps: 2,
      seconds: 0,
    })
    expect(improvementOver(set('5', '8'), prev({ reps: 8 }), 'kg')?.weight).toBe(5)
  })

  it('ignores warm-ups and sets with no previous', () => {
    expect(
      improvementOver(set('100', '10', 'warmup'), prev({ weight_kg: 60, reps: 5 }), 'kg'),
    ).toBeNull()
    expect(
      improvementOver(set('100', '10'), prev({ weight_kg: 60, reps: 5, set_type: 'warmup' }), 'kg'),
    ).toBeNull()
    expect(improvementOver(set('100', '10'), undefined, 'kg')).toBeNull()
  })

  it('avoids floating point noise in the kg difference', () => {
    expect(
      improvementOver(set('80,3', '8'), prev({ weight_kg: 80.1, reps: 8 }), 'kg')?.weight,
    ).toBe(0.2)
  })
})

describe('describeImprovement', () => {
  it('lists only what improved', () => {
    expect(describeImprovement({ weight: 2.5, reps: 1, seconds: 0 }, 'kg')).toBe('+2.5 kg · +1 rep')
    expect(describeImprovement({ weight: 0, reps: 3, seconds: 0 }, 'kg')).toBe('+3 reps')
  })
})

describe('toSavePayload with an old draft', () => {
  it('drops ticked sets that have no reps (drafts saved before ticking was validated)', () => {
    let d = draftWith(pullUp)
    const [p] = d.exercises
    // Bypasses toggleSetComplete on purpose: this is what an old localStorage draft can hold.
    d = updateSet(d, p.id, p.sets[0].id, { reps: '', completed: true })
    d = updateSet(d, p.id, p.sets[1].id, { reps: '6', completed: true })
    expect(toSavePayload(d).exercises[0].sets).toHaveLength(1)
    expect(toSavePayload(d).exercises[0].sets[0].reps).toBe(6)
  })
})

describe('applySuggestions', () => {
  it('fills empty fields of unticked sets by position, keeping what was typed', () => {
    let d = draftWith(bench)
    const ex = d.exercises[0]
    d = addSet(d, ex.id)
    const [s1, s2, s3] = d.exercises[0].sets
    d = updateSet(d, ex.id, s1.id, { weight: '80', reps: '8', completed: true })
    d = updateSet(d, ex.id, s2.id, { weight: '85' })

    const t = { weight: 82.5, reps: 9, duration: null }
    const sets = applySuggestions(d, ex.id, [t, t, null]).exercises[0].sets

    expect(sets[0]).toMatchObject({ weight: '80', reps: '8' }) // ticked: untouched
    expect(sets[1]).toMatchObject({ weight: '85', reps: '9' }) // typed weight kept
    expect(sets[2]).toMatchObject({ id: s3.id, weight: '', reps: '' }) // no suggestion for it
  })
})

describe('replaceExercise', () => {
  it('keeps slot, set count, set types and rest; clears numbers, ticks and notes', () => {
    let d = draftWith(bench, pullUp)
    const slot = d.exercises[0]
    const [s1, s2] = slot.sets
    d = updateSet(d, slot.id, s1.id, {
      weight: '80',
      reps: '8',
      completed: true,
      setType: 'warmup',
    })
    d = updateSet(d, slot.id, s2.id, { weight: '90', rpe: '8' })
    d = { ...d, exercises: [{ ...d.exercises[0], notes: 'old' }, d.exercises[1]] }

    const next = replaceExercise(d, slot.id, { ...plank, image_path: 'plank.webp' })
    const ex = next.exercises[0]
    expect(ex).toMatchObject({
      id: slot.id,
      exerciseId: plank.id,
      name: 'Plank',
      kind: 'duration',
      imagePath: 'plank.webp',
      restSeconds: 120,
      notes: '',
    })
    expect(ex.sets.map((s) => [s.id, s.setType])).toEqual([
      [s1.id, 'warmup'],
      [s2.id, 'normal'],
    ])
    expect(ex.sets.every((s) => !s.completed && !s.weight && !s.reps && !s.rpe)).toBe(true)
    expect(next.exercises[1]).toBe(d.exercises[1]) // others untouched
  })
})

describe('too large values', () => {
  it('flags kg or reps above 1000, accepting 1000 and comma decimals', () => {
    expect(tooLargeField({ weight: '1000', reps: '8' }, 'kg')).toBeNull()
    expect(tooLargeField({ weight: '1000,5', reps: '8' }, 'kg')).toBe('weight')
    expect(tooLargeField({ weight: '80', reps: '1200' }, 'kg')).toBe('reps')
    expect(tooLargeField({ weight: '', reps: '' }, 'kg')).toBeNull()
  })

  it('refuses to tick a set with an impossible number', () => {
    let d = draftWith(bench)
    const ex = d.exercises[0]
    d = updateSet(d, ex.id, ex.sets[0].id, { weight: '8000', reps: '8' })
    expect(toggleSetComplete(d, ex.id, ex.sets[0].id, undefined)).toBe(d)
  })

  it('counts ticked sets that were edited above the limit afterwards', () => {
    let d = draftWith(bench)
    const ex = d.exercises[0]
    d = updateSet(d, ex.id, ex.sets[0].id, { weight: '8000', reps: '8', completed: true })
    expect(tooLargeCompletedSets(d)).toBe(1)
  })
})

describe('countdown and volume', () => {
  it('ticking a set starts the rest countdown with its total', () => {
    const d = draftWith(bench)
    const ex = d.exercises[0]
    const filled = updateSet(d, ex.id, ex.sets[0].id, { weight: '80', reps: '8' })
    const next = toggleSetComplete(filled, ex.id, ex.sets[0].id, undefined, 1_000)
    expect(next.restEndsAt).toBe(1_000 + 120_000)
    expect(next.restTotalMs).toBe(120_000)
  })

  it('startCountdown replaces the timer; 0 clears it', () => {
    const d = startCountdown(draftWith(bench), 60, 5_000)
    expect(d).toMatchObject({ restEndsAt: 65_000, restTotalMs: 60_000 })
    expect(startCountdown(d, 0)).toMatchObject({ restEndsAt: null, restTotalMs: undefined })
  })

  it('±15 moves the end and the total together', () => {
    const d = startCountdown(draftWith(bench), 60, 0)
    expect(adjustCountdown(d, 15)).toMatchObject({ restEndsAt: 75_000, restTotalMs: 75_000 })
    expect(adjustCountdown(d, -15)).toMatchObject({ restEndsAt: 45_000, restTotalMs: 45_000 })
  })

  it('volume counts ticked working sets only', () => {
    let d = draftWith(bench)
    const ex = d.exercises[0]
    const [a, b] = ex.sets
    d = updateSet(d, ex.id, a.id, { weight: '80', reps: '8', completed: true })
    d = updateSet(d, ex.id, b.id, { weight: '40', reps: '10', completed: true, setType: 'warmup' })
    d = addSet(d, ex.id) // copies 40 × 10 but is not ticked
    expect(completedVolume(d)).toBe(640)
  })
})

describe('a draft typed in lb', () => {
  const lbDraft = (): WorkoutDraft => ({ ...draftWith(bench), unit: 'lb' })
  const prevKg = (weight_kg: number, reps: number): PreviousSet => ({
    exercise_id: bench.id,
    position: 0,
    set_type: 'normal',
    weight_kg,
    reps,
    duration_s: null,
    rpe: null,
  })

  it('saves kg, the only unit the database knows', () => {
    let d = lbDraft()
    const ex = d.exercises[0]
    d = updateSet(d, ex.id, ex.sets[0].id, { weight: '135', reps: '5', completed: true })
    expect(toSavePayload(d).exercises[0].sets[0].weight_kg).toBe(61.25)
  })

  it('a ✓ on an empty set fills last time in lb, and beating it is measured in lb', () => {
    let d = lbDraft()
    const ex = d.exercises[0]
    d = toggleSetComplete(d, ex.id, ex.sets[0].id, prevKg(61.25, 5))
    expect(d.exercises[0].sets[0]).toMatchObject({ weight: '135', reps: '5', completed: true })

    const heavier = { ...d.exercises[0].sets[0], weight: '140' }
    expect(improvementOver(heavier, prevKg(61.25, 5), 'lb')).toEqual({
      weight: 5,
      reps: 0,
      seconds: 0,
    })
    expect(describeImprovement({ weight: 5, reps: 0, seconds: 0 }, 'lb')).toBe('+5 lb')
  })

  it('volume is in lb as typed, not rounded through kg', () => {
    let d = lbDraft()
    const ex = d.exercises[0]
    d = updateSet(d, ex.id, ex.sets[0].id, { weight: '140', reps: '8', completed: true })
    expect(completedVolume(d)).toBe(1120) // via kg it would read 1,119.9
  })

  it('allows heavier numbers in lb before calling them a typo', () => {
    expect(tooLargeField({ weight: '1500', reps: '3' }, 'lb')).toBeNull()
    expect(tooLargeField({ weight: '1500', reps: '3' }, 'kg')).toBe('weight')
  })

  it('reopens a saved workout in the unit it is edited in', () => {
    const w = {
      id: 'w1',
      routine_id: null,
      name: 'Push',
      started_at: '2026-01-01T10:00:00Z',
      ended_at: '2026-01-01T11:00:00Z',
      notes: null,
      workout_exercises: [
        {
          id: 'we1',
          exercise_id: bench.id,
          position: 0,
          notes: null,
          exercise: { ...bench, user_id: null, muscle_group: 'chest', equipment: 'barbell' },
          sets: [
            {
              id: 's1',
              position: 0,
              set_type: 'normal',
              weight_kg: 61.25,
              reps: 5,
              duration_s: null,
              rpe: null,
            },
          ],
        },
      ],
    } as unknown as Workout
    const d = draftFromWorkout(w, 'lb')
    expect(d.unit).toBe('lb')
    expect(d.exercises[0].sets[0].weight).toBe('135')
    expect(toSavePayload(d).exercises[0].sets[0].weight_kg).toBe(61.25) // unchanged on save
  })

  it('old drafts without a unit are kg', () => {
    const { unit: _unit, ...old } = draftWith(bench)
    void _unit
    expect(toSavePayload(old as WorkoutDraft).exercises).toEqual([])
    let d = old as WorkoutDraft
    const ex = d.exercises[0]
    d = updateSet(d, ex.id, ex.sets[0].id, { weight: '100', reps: '5', completed: true })
    expect(toSavePayload(d).exercises[0].sets[0].weight_kg).toBe(100)
  })
})

describe('duration set by hand', () => {
  const start = new Date('2026-11-18T07:00:00Z')
  const at = (h: number, m = 0) => Date.parse('2026-11-18T07:00:00Z') + (h * 60 + m) * 60_000
  const running = () => newDraft({ name: 'Push' }, start)

  it('runs until set, then stays at the set value and ends the workout there', () => {
    const d = running()
    expect(durationSeconds(d, at(3))).toBe(3 * 3600)
    const set = setDuration(d, 70 * 60)
    expect(durationSeconds(set, at(5))).toBe(70 * 60) // no longer follows the clock
    expect(set.startedAt).toBe(d.startedAt)
    expect(toSavePayload(set, new Date(at(5))).ended_at).toBe('2026-11-18T08:10:00.000Z')
  })

  it('back to the live clock for a new workout, never for an edited one', () => {
    const set = setDuration(running(), 600)
    expect(clearDuration(set).endedAt).toBeNull()
    const edited = { ...set, mode: 'edit' as const }
    expect(clearDuration(edited)).toBe(edited)
  })

  it('at most the time since the start, and never over 24 h', () => {
    expect(maxDurationSeconds(running(), at(0, 45))).toBe(45 * 60)
    expect(maxDurationSeconds(running(), at(30))).toBe(24 * 3600)
  })
})

describe('moving the start of a saved workout', () => {
  const saved = (): WorkoutDraft => ({
    ...draftWith(bench),
    mode: 'edit',
    startedAt: '2026-01-01T10:00:20.000Z',
    endedAt: '2026-01-01T11:30:20.000Z',
  })
  const now = Date.parse('2026-01-10T12:00:00Z')

  it('moves the end along, so the duration stays', () => {
    const moved = moveStart(saved(), toLocalInput('2025-12-30T18:15:00.000Z'))
    expect(moved.startedAt).toBe('2025-12-30T18:15:00.000Z')
    expect(moved.endedAt).toBe('2025-12-30T19:45:00.000Z')
    expect(durationSeconds(moved, now)).toBe(90 * 60)
  })

  it('reads and writes the input in local time, to the minute', () => {
    const local = new Date(2026, 2, 5, 7, 4, 30)
    expect(toLocalInput(local.toISOString())).toBe('2026-03-05T07:04')
    expect(moveStart(saved(), '2026-03-05T07:04').startedAt).toBe(
      new Date(2026, 2, 5, 7, 4).toISOString(),
    )
  })

  it('refuses an empty or half-typed date', () => {
    expect(startProblem(saved(), '', now)).toMatch(/Pick a date/)
    expect(startProblem(saved(), '0002-01-01T10:00', now)).toMatch(/Pick a date/)
  })

  it('refuses a start that would put the end in the future', () => {
    const at = (iso: string) => startProblem(saved(), toLocalInput(iso), now)
    expect(at('2026-01-10T10:30:00Z')).toBeNull() // ends exactly now
    expect(at('2026-01-10T10:31:00Z')).toMatch(/future/)
  })
})
