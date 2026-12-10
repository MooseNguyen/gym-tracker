import { expect, test, type Page } from '@playwright/test'
import { bench, fakeLogin, mockSupabase } from './mockSupabase'

const workout = (id: string, name: string, started: string, ended: string) => ({
  id,
  routine_id: null,
  name,
  started_at: started,
  ended_at: ended,
  notes: 'Felt strong',
  workout_exercises: [
    {
      id: `we-${id}`,
      exercise_id: bench.id,
      position: 0,
      notes: null,
      exercise: bench,
      sets: [
        {
          id: `s-${id}`,
          position: 0,
          set_type: 'normal',
          weight_kg: 60,
          reps: 8,
          duration_s: null,
          rpe: 8,
        },
      ],
    },
  ],
})

const evening = workout(
  '00000000-0000-0000-0000-0000000000a1',
  'Evening',
  '2026-11-16T18:00:00.000Z',
  '2026-11-16T19:30:00.000Z',
)
const morning = workout(
  '00000000-0000-0000-0000-0000000000a2',
  'Morning',
  '2026-11-14T06:00:00.000Z',
  '2026-11-14T07:00:00.000Z',
)

test.use({ timezoneId: 'Asia/Ho_Chi_Minh' }) // UTC+7, so a missed conversion shows

test.beforeEach(async ({ page }) => {
  await fakeLogin(page)
})

const card = (page: Page, name: string) => page.locator('.history-card').filter({ hasText: name })

async function openHistory(page: Page) {
  const api = await mockSupabase(page, { workouts: [evening, morning] })
  await page.goto('/history')
  await expect(card(page, 'Evening')).toBeVisible()
  return api
}

async function editFromMenu(page: Page, name: string) {
  await page.getByRole('button', { name: `More actions for ${name}` }).click()
  await page.getByRole('button', { name: 'Edit workout' }).click()
}

test.describe('folding the cards', () => {
  test('one card folds to its name and date, without opening the workout', async ({ page }) => {
    await openHistory(page)
    const toggle = page.getByRole('button', { name: 'Summary of Evening' })
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await expect(page).toHaveURL(/\/history$/)
    await expect(card(page, 'Evening').locator('.history-stats')).toBeHidden()
    await expect(card(page, 'Morning').locator('.history-stats')).toBeVisible()

    // Folded or not, the rest of the card opens the workout.
    await card(page, 'Evening').click()
    await expect(page).toHaveURL(new RegExp(`/history/${evening.id}$`))
  })

  test('Collapse all is remembered after a reload', async ({ page }) => {
    await openHistory(page)
    await page.getByRole('button', { name: 'Collapse all' }).click()
    await expect(page.locator('.history-stats').first()).toBeHidden()

    await page.reload()
    await expect(card(page, 'Evening')).toBeVisible()
    await expect(card(page, 'Evening').locator('.history-stats')).toBeHidden()

    // Opening every card by hand turns the button around.
    await page.getByRole('button', { name: 'Summary of Evening' }).click()
    await expect(card(page, 'Evening').locator('.history-stats')).toBeVisible()
    await page.getByRole('button', { name: 'Collapse all' }).click()
    await page.getByRole('button', { name: 'Expand all' }).click()
    await expect(card(page, 'Morning').locator('.history-stats')).toBeVisible()
  })
})

test.describe('editing a saved workout', () => {
  test('a new date moves the end too, and the rest is kept', async ({ page }) => {
    const api = await openHistory(page)
    await editFromMenu(page, 'Evening')
    await expect(page).toHaveURL(/\/workout$/)

    const started = page.getByLabel('Started')
    await expect(started).toHaveValue('2026-11-17T01:00')
    await started.fill('2026-11-15T20:15')
    await page.getByRole('button', { name: 'Save changes' }).click()
    await expect(page).toHaveURL(new RegExp(`/history/${evening.id}$`))

    expect(api.saved[0]).toMatchObject({
      id: evening.id,
      started_at: '2026-11-15T13:15:00.000Z',
      ended_at: '2026-11-15T14:45:00.000Z',
      notes: 'Felt strong',
    })
    expect(api.saved[0].exercises[0].sets[0]).toMatchObject({ weight_kg: 60, reps: 8, rpe: 8 })
  })

  test('an empty or future date says why and is not saved', async ({ page }) => {
    const api = await openHistory(page)
    await editFromMenu(page, 'Evening')
    const started = page.getByLabel('Started')

    await started.fill('2099-01-01T10:00')
    await expect(page.getByRole('alert')).toContainText('in the future')
    await page.getByRole('button', { name: 'Save changes' }).click()
    await expect(started).toBeFocused()
    await expect(page).toHaveURL(/\/workout$/)

    await started.fill('')
    await expect(page.getByRole('alert')).toContainText('Pick a date and time')
    await page.getByRole('button', { name: 'Save changes' }).click()
    expect(api.saved).toHaveLength(0)

    await started.fill('2026-11-15T20:15')
    await expect(page.getByRole('alert')).toHaveCount(0)
    await page.getByRole('button', { name: 'Save changes' }).click()
    await expect(page).toHaveURL(new RegExp(`/history/${evening.id}$`))
  })

  test('a workout in progress is never replaced', async ({ page }) => {
    await mockSupabase(page, { workouts: [evening, morning] })
    await page.goto('/')
    await page.getByRole('button', { name: 'Start empty workout' }).click()
    await page.getByLabel('Workout name').fill('Today')
    // The start of a running workout is not editable.
    await expect(page.getByLabel('Started')).toHaveCount(0)

    await page.getByRole('link', { name: 'History' }).click()
    await editFromMenu(page, 'Evening')
    const dialog = page.getByRole('dialog', { name: 'Finish your workout first' })
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(page).toHaveURL(/\/history$/)

    // The same on the detail page.
    await page.getByRole('link', { name: 'Evening' }).click()
    await page.getByRole('button', { name: 'Edit', exact: true }).click()
    await dialog.getByRole('button', { name: 'Back to workout' }).click()
    await expect(page.getByLabel('Workout name')).toHaveValue('Today')
  })

  test('Edit again carries on; editing another one asks first', async ({ page }) => {
    await openHistory(page)
    await editFromMenu(page, 'Evening')
    await page.getByLabel('Workout name').fill('Evening push')

    await page.getByRole('link', { name: 'History' }).click()
    await editFromMenu(page, 'Evening')
    await expect(page.getByLabel('Workout name')).toHaveValue('Evening push')

    await page.getByRole('link', { name: 'History' }).click()
    await editFromMenu(page, 'Morning')
    await page
      .getByRole('dialog', { name: 'Discard your changes to "Evening push"?' })
      .getByRole('button', { name: 'Discard and edit' })
      .click()
    await expect(page.getByLabel('Workout name')).toHaveValue('Morning')
  })
})

test('Delete in the menu asks first', async ({ page }) => {
  await openHistory(page)
  const deleted: string[] = []
  page.on('request', (r) => {
    if (r.method() === 'DELETE') deleted.push(new URL(r.url()).searchParams.get('id') ?? '')
  })
  const ask = async () => {
    await page.getByRole('button', { name: 'More actions for Morning' }).click()
    await page.getByRole('button', { name: 'Delete workout' }).click()
    return page.getByRole('dialog', { name: 'Delete this workout?' })
  }
  await (await ask()).getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(deleted).toEqual([])

  await (await ask()).getByRole('button', { name: 'Delete' }).click()
  await expect.poll(() => deleted).toEqual([`eq.${morning.id}`])
})
