import { useNavigate } from 'react-router'
import { useConfirm } from '../../shared/ui/confirmContext'
import type { Workout } from '../../types/db'
import { useUnit } from '../settings/api'
import { draftFromWorkout } from './draft'
import { getDraft, setDraft } from './draftStore'

/**
 * Opens a saved workout in the workout screen. There is only one draft, so a
 * workout in progress is never replaced: its logged sets exist nowhere else.
 */
export function useEditWorkout() {
  const navigate = useNavigate()
  const confirm = useConfirm()
  const unit = useUnit()

  return async (w: Workout) => {
    const draft = getDraft()
    if (draft?.mode === 'new') {
      const back = await confirm({
        title: 'Finish your workout first',
        message: `"${draft.name}" is still in progress. Finish or discard it, then edit this one.`,
        confirmLabel: 'Back to workout',
      })
      if (back) navigate('/workout')
      return
    }
    // Already editing this one: carry on with those changes.
    if (draft?.id !== w.id) {
      if (
        draft &&
        !(await confirm({
          title: `Discard your changes to "${draft.name}"?`,
          message: 'You were editing it. The saved workout stays as it was.',
          confirmLabel: 'Discard and edit',
          danger: true,
        }))
      )
        return
      setDraft(draftFromWorkout(w, unit))
    }
    navigate('/workout')
  }
}
