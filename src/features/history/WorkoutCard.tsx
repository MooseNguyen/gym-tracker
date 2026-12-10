import { useState } from 'react'
import { Link } from 'react-router'
import { Dialog } from '../../shared/ui/Dialog'
import { Disclosure } from '../../shared/ui/Disclosure'
import { ExerciseThumb } from '../../shared/ui/ExerciseThumb'
import { formatAmount } from '../../shared/units'
import type { Workout } from '../../types/db'
import { useUnit } from '../settings/api'
import { useEditWorkout } from '../workout/useEditWorkout'
import { formatDate, formatSetValues, formatTime } from './format'
import { PrBadge } from './PrBadge'
import { exerciseSummary, groupsTrained, workoutStats } from './summary'
import { useRemoveWorkout } from './useRemoveWorkout'

/** Exercises listed on a card; the rest collapse into "+N more". */
const SHOWN_EXERCISES = 3

interface Props {
  workout: Workout
  prs: number
  open: boolean
  onOpenChange: (open: boolean) => void
}

/**
 * A workout on History. The name's link is stretched over the whole card by
 * CSS, with the fold and menu buttons above it: buttons can't nest in a link.
 */
export function WorkoutCard({ workout: w, prs, open, onOpenChange }: Props) {
  const [menuOpen, setMenuOpen] = useState(false)
  const edit = useEditWorkout()
  const removal = useRemoveWorkout()
  const unit = useUnit()
  const stats = workoutStats(w, unit)
  const groups = groupsTrained(w)
  const hidden = w.workout_exercises.length - SHOWN_EXERCISES

  return (
    <div className="card history-card">
      <Disclosure
        open={open}
        onOpenChange={onOpenChange}
        summary={<span className="sr-only">Summary of {w.name}</span>}
        actions={
          <>
            <div className="history-heading">
              <Link to={`/history/${w.id}`} className="history-name">
                {w.name}
              </Link>
              <small className="muted">
                {formatDate(w.started_at)} · {formatTime(w.started_at)}
              </small>
            </div>
            <button
              type="button"
              className="icon-btn"
              aria-label={`More actions for ${w.name}`}
              aria-haspopup="dialog"
              disabled={removal.isPending}
              onClick={() => setMenuOpen(true)}
            >
              <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                <circle cx="5" cy="12" r="2" fill="currentColor" />
                <circle cx="12" cy="12" r="2" fill="currentColor" />
                <circle cx="19" cy="12" r="2" fill="currentColor" />
              </svg>
            </button>
          </>
        }
      >
        <div className="stack history-body">
          {prs > 0 && <PrBadge count={prs} />}

          <dl className="history-stats">
            <div>
              <dt>Time</dt>
              <dd>{stats.minutes} min</dd>
            </div>
            <div>
              <dt>Sets</dt>
              <dd>{stats.workingSets}</dd>
            </div>
            <div>
              <dt>Volume</dt>
              <dd>{formatAmount(stats.volume, unit)}</dd>
            </div>
          </dl>

          <ul className="history-exercises">
            {w.workout_exercises.slice(0, SHOWN_EXERCISES).map((we) => {
              const s = exerciseSummary(we.exercise.kind, we.sets)
              return (
                <li key={we.id}>
                  <ExerciseThumb
                    imagePath={we.exercise.image_path}
                    name={we.exercise.name}
                    size={32}
                    decorative
                  />
                  <span className="grow">
                    {s.workingSets} × {we.exercise.name}
                  </span>
                  {s.best && (
                    <small className="muted">
                      best {formatSetValues(we.exercise.kind, s.best, unit)}
                    </small>
                  )}
                </li>
              )
            })}
            {hidden > 0 && <li className="muted">+{hidden} more</li>}
          </ul>

          {groups.length > 0 && (
            <ul className="tag-list" aria-label="Muscles trained">
              {groups.map((g) => (
                <li key={g} className="badge">
                  {g}
                </li>
              ))}
            </ul>
          )}
          {w.notes && <p className="muted clamp-1">{w.notes}</p>}
        </div>
      </Disclosure>
      {removal.error && (
        <p role="alert" className="error">
          {removal.error.message}
        </p>
      )}

      <Dialog open={menuOpen} onClose={() => setMenuOpen(false)} title={w.name}>
        {/* The menu closes first: both actions may open a confirm of their own. */}
        <div className="stack action-sheet">
          <button
            type="button"
            className="btn block"
            onClick={() => {
              setMenuOpen(false)
              void edit(w)
            }}
          >
            Edit workout
          </button>
          <button
            type="button"
            className="btn block danger"
            onClick={() => {
              setMenuOpen(false)
              void removal.remove(w.id)
            }}
          >
            Delete workout
          </button>
        </div>
      </Dialog>
    </div>
  )
}
